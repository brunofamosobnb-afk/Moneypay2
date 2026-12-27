import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  getTimestampMs,
  normalizeNotificationRecord,
  normalizeTransactionRecord,
} from '../lib/safeRecords';
import {
  User,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  updateProfile,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  AdminMemberRecord,
  AppNotification,
  AuditLogEntry,
  BankDetailsConfig,
  BankSubMethod,
  BlockchainDepositEvent,
  BlockchainEventStatus,
  BlockchainWalletRecord,
  BlockedAddressRecord,
  CardStatus,
  CryptoCode,
  CustodyTransferRequest,
  CustodyWalletVault,
  CustomerDepositAddress,
  EnvironmentMode,
  ExchangeConfig,
  IntegrationLogRecord,
  IntegrationRecord,
  KycStatus,
  LanguageCode,
  LedgerEntry,
  LedgerEntryType,
  LifestyleCategory,
  LifestyleCurrency,
  LifestyleOrder,
  NetworkConfig,
  OperationType,
  P2PAsset,
  P2PFiatCurrency,
  P2PMessage,
  CryptoLoan,
  EarnAsset,
  EarnPlanType,
  EarnSubscription,
  LoanCollateralAsset,
  P2POffer,
  P2POrder,
  P2PPaymentMethodItem,
  PayDirectoryEntry,
  PaymentMethod,
  PlatformEarnConfig,
  PlatformFeesConfig,
  PlatformRatesConfig,
  PlatformWalletsConfig,
  RateHistoryEntry,
  ReferralRecord,
  RefundRequest,
  RefundStatus,
  SavedWallet,
  StaffMemberRecord,
  StaffPermission,
  StaffRole,
  StaffStatus,
  SupportTicket,
  ThemeMode,
  TicketCategory,
  TicketStatus,
  ToastMessage,
  TransactionRecord,
  TransactionStatus,
  TransactionType,
  TreasuryWithdrawal,
  UserProfile,
  UserSession,
  WalletCurrency,
  WalletProvider,
} from '../types';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  auth,
  db,
  firebaseConfig,
  googleProvider,
  handleFirestoreError,
} from '../lib/firebase';
import {
  DEFAULT_BANK_DETAILS,
  DEFAULT_BLOCKCHAIN_WALLETS,
  DEFAULT_CUSTODY_VAULTS,
  DEFAULT_EXCHANGE_CONFIG,
  DEFAULT_INTEGRATIONS,
  DEFAULT_NETWORKS,
  STAFF_PERMISSIONS,
  STAFF_ROLES,
  WALLET_PROVIDERS,
} from '../lib/constants';
import {
  calculatePurchaseBreakdown,
  generatePayId,
  getAssetUsdValue,
  getCryptoPriceInFiat,
  getCryptoUsdPrice,
  getPurchaseLimits,
  makePaymentReference,
  makeSafeId,
  maskPersonName,
  toDate,
  validateCryptoAddress,
  validateIbanFormat,
} from '../lib/format';
import { findCurrency } from '../lib/isoCurrencies';
import { COPY } from '../lib/i18n';

function walletFieldNames(currency: WalletCurrency): {
  avail: keyof UserProfile;
  res: keyof UserProfile;
} | null {
  switch (currency.toUpperCase()) {
    case 'AOA':
      return { avail: 'balanceAoa', res: 'reservedAoa' };
    case 'EUR':
      return { avail: 'balanceEur', res: 'reservedEur' };
    case 'USD':
      return { avail: 'balanceUsd', res: 'reservedUsd' };
    case 'GBP':
      return { avail: 'balanceGbp', res: 'reservedGbp' };
    case 'USDT':
      return { avail: 'balanceUsdt', res: 'reservedUsdt' };
    case 'USDC':
      return { avail: 'balanceUsdc', res: 'reservedUsdc' };
    case 'BTC':
      return { avail: 'balanceBtc', res: 'reservedBtc' };
    case 'ETH':
      return { avail: 'balanceEth', res: 'reservedEth' };
    default:
      return null;
  }
}

export function getWalletBalance(profile: UserProfile | null, currency: WalletCurrency): number {
  if (!profile) return 0;
  const code = currency.toUpperCase();
  const fields = walletFieldNames(code);
  if (fields) return Number(profile[fields.avail] ?? 0);
  return Number(profile.extraBalances?.[code] ?? 0);
}

export function getWalletReserved(profile: UserProfile | null, currency: WalletCurrency): number {
  if (!profile) return 0;
  const code = currency.toUpperCase();
  const fields = walletFieldNames(code);
  if (fields) return Number(profile[fields.res] ?? 0);
  return Number(profile.extraReserved?.[code] ?? 0);
}

export function getWalletLocked(profile: UserProfile | null, currency: WalletCurrency): number {
  if (!profile) return 0;
  const code = currency.toUpperCase();
  const lockedExplicit = Number(profile.lockedBalances?.[code] ?? 0);
  return lockedExplicit + getWalletReserved(profile, code);
}

function walletDecimals(currency: string): number {
  const code = currency.toUpperCase();
  if (code === 'BTC' || code === 'ETH') return 6;
  if (code === 'SOL' || code === 'BNB') return 4;
  return 2;
}

function buildWalletUpdate(
  profile: UserProfile,
  currency: WalletCurrency,
  deltaAvail: number,
  deltaReserved: number,
): Record<string, unknown> {
  const code = currency.toUpperCase();
  const digits = walletDecimals(code);
  const fields = walletFieldNames(code);
  if (fields) {
    const nextAvail = Number(Math.max(0, Number(profile[fields.avail] ?? 0) + deltaAvail).toFixed(digits));
    const nextRes = Number(Math.max(0, Number(profile[fields.res] ?? 0) + deltaReserved).toFixed(digits));
    const patch: Record<string, unknown> = {};
    if (deltaAvail !== 0) patch[fields.avail as string] = nextAvail;
    if (deltaReserved !== 0) patch[fields.res as string] = nextRes;
    return patch;
  }
  const extraBalances = { ...(profile.extraBalances || {}) };
  const extraReserved = { ...(profile.extraReserved || {}) };
  const patch: Record<string, unknown> = {};
  if (deltaAvail !== 0) {
    extraBalances[code] = Number(Math.max(0, Number(extraBalances[code] ?? 0) + deltaAvail).toFixed(digits));
    patch.extraBalances = extraBalances;
  }
  if (deltaReserved !== 0) {
    extraReserved[code] = Number(Math.max(0, Number(extraReserved[code] ?? 0) + deltaReserved).toFixed(digits));
    patch.extraReserved = extraReserved;
  }
  return patch;
}

const ALL_PERMS: StaffPermission[] = STAFF_PERMISSIONS.map((p) => p.id);

interface AppContextValue {
  authReady: boolean;
  user: User | null;
  profile: UserProfile | null;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  isActiveStaff: boolean;
  staffRole: StaffRole | null;
  staffPermissions: StaffPermission[];
  hasPermission: (perm: StaffPermission) => boolean;
  staffList: StaffMemberRecord[];
  theme: ThemeMode;
  toggleTheme: () => void;
  lang: LanguageCode;
  setLang: (lang: LanguageCode) => void;
  t: (key: string) => string;
  environment: EnvironmentMode;
  setEnvironment: (env: EnvironmentMode) => void;
  exchangeConfig: ExchangeConfig;
  platformRates: PlatformRatesConfig;
  platformWallets: PlatformWalletsConfig;
  platformFees: PlatformFeesConfig;
  platformEarn: PlatformEarnConfig;
  networks: NetworkConfig[];
  integrations: IntegrationRecord[];
  integrationLogs: IntegrationLogRecord[];
  blockchainWallets: BlockchainWalletRecord[];
  blockchainEvents: BlockchainDepositEvent[];
  custodyWallets: CustodyWalletVault[];
  custodyTransfers: CustodyTransferRequest[];
  depositAddresses: CustomerDepositAddress[];
  ledgerEntries: LedgerEntry[];
  userLedgerEntries: LedgerEntry[];
  blockedAddresses: BlockedAddressRecord[];
  bankDetails: BankDetailsConfig;
  transactions: TransactionRecord[];
  allTransactions: TransactionRecord[];
  savedWallets: SavedWallet[];
  sessions: UserSession[];
  notifications: AppNotification[];
  selectedNotificationId: string | null;
  setSelectedNotificationId: (id: string | null) => void;
  refunds: RefundRequest[];
  allRefunds: RefundRequest[];
  tickets: SupportTicket[];
  allTickets: SupportTicket[];
  allUsers: UserProfile[];
  rateHistory: RateHistoryEntry[];
  treasuryWithdrawals: TreasuryWithdrawal[];
  auditLogs: AuditLogEntry[];
  toasts: ToastMessage[];
  pushToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;
  // Auth
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (fullName: string, phone: string, email: string, password: string) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  logout: () => Promise<void>;
  // Customer Financial Actions
  createDeposit: (params: {
    method: PaymentMethod;
    bankSubMethod?: BankSubMethod;
    currency: string;
    amount: number;
    cardBrandLabel?: string;
    cardLast4?: string;
    proofNote?: string;
    proofUrl?: string;
  }) => Promise<TransactionRecord | null>;
  registerCryptoDepositIntent: (params: {
    asset: CryptoCode;
    networkCode: string;
    expectedAmount: number;
    proofNote?: string;
  }) => Promise<TransactionRecord | null>;
  buyCryptoOrder: (params: {
    fiatCode: string;
    fiatAmount: number;
    cryptoCode: CryptoCode;
    method: PaymentMethod;
    bankSubMethod?: BankSubMethod;
    lockedUnitPrice: number;
    cardLast4?: string;
    cardBrandLabel?: string;
    proofNote?: string;
  }) => Promise<TransactionRecord | null>;
  sellCryptoOrder: (params: {
    cryptoCode: CryptoCode;
    cryptoAmount: number;
    fiatCode: WalletCurrency;
    lockedUnitPrice: number;
  }) => Promise<TransactionRecord | null>;
  executeUniversalConvert: (params: {
    fromCurrency: WalletCurrency;
    toCurrency: WalletCurrency;
    amountFrom: number;
    lockedRate: number;
  }) => Promise<TransactionRecord | null>;
  sendCryptoWithdrawal: (params: {
    asset: CryptoCode;
    provider: WalletProvider;
    networkCode: string;
    address: string;
    amount: number;
  }) => Promise<TransactionRecord | null>;
  requestEurSepaWithdrawal: (params: {
    beneficiaryName: string;
    iban: string;
    bankName: string;
    country: string;
    amountEur: number;
  }) => Promise<TransactionRecord | null>;
  updateCardAction: (action: 'freeze' | 'unfreeze' | 'request_issuance' | 'request_replacement') => Promise<void>;
  updateCardLimits: (dailyLimitUsd: number, perTxLimitUsd: number) => Promise<boolean>;
  updateCardPaymentPriority: (priority: string[]) => Promise<boolean>;
  simulateCardPayment: (params: {
    amountUsd: number;
    merchantName: string;
    category?: string;
    idempotencyKey?: string;
  }) => Promise<{ ok: boolean; tx?: TransactionRecord; reason?: string }>;
  addSavedWallet: (params: {
    label: string;
    provider: WalletProvider;
    asset: CryptoCode;
    networkCode: string;
    address: string;
  }) => Promise<boolean>;
  removeSavedWallet: (walletId: string) => Promise<void>;
  revokeSession: (sessionId: string) => Promise<void>;
  updateAccountProfile: (params: {
    fullName: string;
    phone: string;
    dateOfBirth?: string;
    country?: string;
    twoFactorEnabled: boolean;
    preferredLang: LanguageCode;
  }) => Promise<void>;
  submitKyc: (params: {
    fullName: string;
    dateOfBirth: string;
    country: string;
    docType: string;
    docNumber: string;
    frontFile?: File | null;
    backFile?: File | null;
    selfieFile?: File | null;
    selfieConfirmed: boolean;
    onProgress?: (stage: string) => void;
  }) => Promise<void>;
  lookupPayRecipient: (queryStr: string) => Promise<{ ok: boolean; recipient?: PayDirectoryEntry; error?: string }>;
  sendPayTransfer: (params: {
    recipientUid: string;
    recipientPayId: string;
    recipientMaskedName: string;
    currency: 'USDT' | 'USDC' | 'EUR' | 'USD' | 'AOA';
    amount: number;
    note?: string;
    idempotencyKey?: string;
  }) => Promise<{ ok: boolean; txId?: string; reference?: string; error?: string }>;
  markNotificationRead: (notifId: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  createSupportTicket: (params: {
    subject: string;
    category: TicketCategory;
    message: string;
  }) => Promise<string | null>;
  replyToSupportTicket: (ticketId: string, replyText: string) => Promise<boolean>;
  requestRefundForTx: (tx: TransactionRecord, reason: string) => Promise<void>;
  // Admin Actions
  refreshAdminData: () => Promise<void>;
  updateExchangeConfig: (next: Partial<ExchangeConfig>, reason: string) => Promise<void>;
  updatePlatformRates: (spreadPercent: number, active?: boolean) => Promise<void>;
  updateNetworkConfig: (network: NetworkConfig) => Promise<void>;
  updateBankDetails: (details: BankDetailsConfig) => Promise<void>;
  adminUpdateTransactionStatus: (
    tx: TransactionRecord,
    nextStatus: TransactionStatus,
    options?: { txid?: string; notes?: string },
  ) => Promise<void>;
  adminUpdateRefundStatus: (
    refund: RefundRequest,
    nextStatus: RefundStatus,
    adminNote: string,
  ) => Promise<void>;
  adminUpdateTicket: (ticketId: string, status: TicketStatus, adminReply: string) => Promise<void>;
  adminUpdateUserKyc: (targetUid: string, status: KycStatus) => Promise<void>;
  adminUpdateUserCard: (
    targetUid: string,
    cardStatus: CardStatus,
    options?: { last4?: string; expiry?: string; issuerAuthorized?: boolean },
  ) => Promise<void>;
  adminToggleAccountFreeze: (
    targetUid: string,
    freeze: boolean,
    reason: string,
  ) => Promise<{ ok: boolean; note: string }>;
  adminFraudBalanceAction: (params: {
    targetUid: string;
    currency: 'USD' | 'AOA' | 'USDT' | 'USDC' | 'EUR' | 'BTC';
    amount: number;
    mode: 'hold' | 'release';
    reason: string;
  }) => Promise<{ ok: boolean; note: string }>;
  adminFraudSeizureAction: (params: {
    targetUid: string;
    currency: 'USD' | 'AOA' | 'USDT' | 'USDC' | 'EUR' | 'BTC';
    amount: number;
    reason: string;
  }) => Promise<{ ok: boolean; note: string }>;
  adminAdjustUserBalance: (params: {
    targetUid: string;
    currency: WalletCurrency;
    amount: number;
    reason: string;
  }) => Promise<{ ok: boolean; note: string }>;
  adminRequestTreasuryWithdrawal: (params: {
    amountAoa: number;
    bankName: string;
    iban: string;
    reason: string;
    maxOwnFundsAvailable: number;
  }) => Promise<boolean>;
  adminUpdateTreasuryStatus: (
    withdrawalId: string,
    status: 'processing' | 'completed' | 'cancelled',
  ) => Promise<void>;
  createStaffMember: (params: {
    fullName: string;
    email: string;
    phone: string;
    role: StaffRole;
    permissions: StaffPermission[];
    tempPassword?: string;
    status: StaffStatus;
  }) => Promise<{ ok: boolean; note: string }>;
  updateStaffMember: (
    staffId: string,
    patch: {
      fullName?: string;
      phone?: string;
      role?: StaffRole;
      permissions?: StaffPermission[];
      status?: StaffStatus;
    },
  ) => Promise<void>;
  linkStaffUid: (staffId: string, targetUid: string) => Promise<void>;
  deleteStaffMember: (staffId: string) => Promise<void>;
  sendStaffPasswordReset: (email: string) => Promise<void>;
  saveIntegrationConfig: (
    id: IntegrationRecord['id'],
    patch: Partial<Pick<
      IntegrationRecord,
      'providerName' | 'apiBaseUrl' | 'publicKeyOrClientId' | 'webhookUrl' | 'secretEnvVarName' | 'secretConfigured' | 'environment'
    >>,
  ) => Promise<void>;
  testIntegrationConnection: (id: IntegrationRecord['id']) => Promise<void>;
  toggleIntegrationEnabled: (id: IntegrationRecord['id'], enabled: boolean) => Promise<void>;
  saveBlockchainWallet: (wallet: Omit<BlockchainWalletRecord, 'updatedBy' | 'updatedAt'>) => Promise<boolean>;
  toggleBlockchainWallet: (walletId: string, enabled: boolean) => Promise<void>;
  deleteBlockchainWallet: (walletId: string) => Promise<void>;
  recordBlockchainDepositEvent: (params: {
    txHash: string;
    asset: CryptoCode;
    networkCode: string;
    toAddress: string;
    amount: number;
    confirmations: number;
    matchedUserEmail?: string;
    notes?: string;
  }) => Promise<BlockchainDepositEvent | null>;
  confirmAndCreditBlockchainEvent: (eventId: string, targetUserId?: string) => Promise<boolean>;
  requestCustomerDepositAddress: (
    asset: CryptoCode,
    networkCode: string,
    provider?: 'bitgo' | 'fireblocks',
  ) => Promise<{ ok: boolean; address?: CustomerDepositAddress; error?: string }>;
  saveCustodyWalletVault: (vault: Omit<CustodyWalletVault, 'updatedBy' | 'updatedAt'>) => Promise<boolean>;
  requestCustodyTransfer: (params: {
    fromVaultId: string;
    toVaultId: string;
    amount: number;
    reason: string;
  }) => Promise<boolean>;
  decideCustodyTransfer: (transferId: string, decision: 'approve' | 'reject') => Promise<void>;
  addBlockedAddress: (params: { address: string; networkCode: string; reason: string }) => Promise<boolean>;
  removeBlockedAddress: (id: string) => Promise<void>;
  recordLedgerEntry: (entry: {
    operationId: string;
    entryType: LedgerEntryType;
    debitAccount: string;
    creditAccount: string;
    asset: string;
    amount: number;
    reference: string;
    ownerId?: string;
    description: string;
    envOverride?: EnvironmentMode;
  }) => Promise<void>;
  // Mercado P2P (Firestore + Atomic Escrow)
  p2pOffers: P2POffer[];
  userP2POrders: P2POrder[];
  allP2POrders: P2POrder[];
  createP2POffer: (data: {
    type: 'buy' | 'sell';
    asset: P2PAsset;
    fiatCurrency: P2PFiatCurrency;
    price: number;
    totalAmount: number;
    minLimit: number;
    maxLimit: number;
    paymentMethods: P2PPaymentMethodItem[];
    paymentDetails: string;
    terms?: string;
  }) => Promise<{ ok: boolean; offer?: P2POffer; error?: string }>;
  updateP2POfferStatus: (offerId: string, status: 'active' | 'paused' | 'cancelled') => Promise<{ ok: boolean; error?: string }>;
  openP2POrder: (params: {
    offerId: string;
    amountCrypto: number;
    paymentMethodIndex?: number;
    idempotencyKey?: string;
  }) => Promise<{ ok: boolean; order?: P2POrder; error?: string }>;
  markP2POrderPaid: (orderId: string, proofRef?: string) => Promise<{ ok: boolean; error?: string }>;
  releaseP2POrderEscrow: (orderId: string, idempotencyKey?: string) => Promise<{ ok: boolean; error?: string }>;
  cancelP2POrder: (orderId: string, reason?: string) => Promise<{ ok: boolean; error?: string }>;
  disputeP2POrder: (orderId: string, reason: string) => Promise<{ ok: boolean; error?: string }>;
  resolveP2PDispute: (orderId: string, resolution: 'release_to_buyer' | 'refund_to_seller', reason: string) => Promise<{ ok: boolean; error?: string }>;
  sendP2POrderMessage: (orderId: string, text: string, isProof?: boolean) => Promise<{ ok: boolean; error?: string }>;
  // Loja Lifestyle (Gift Cards & eSIM)
  lifestyleOrders: LifestyleOrder[];
  allLifestyleOrders: LifestyleOrder[];
  purchaseLifestyleItem: (params: {
    itemId: string;
    itemTitle: string;
    brand: string;
    region: string;
    category: LifestyleCategory;
    tierLabel: string;
    currency: LifestyleCurrency;
    priceAmount: number;
    usdEquivalent: number;
    idempotencyKey?: string;
  }) => Promise<{ ok: boolean; order?: LifestyleOrder; error?: string }>;
  adminDeliverLifestyleOrder: (orderId: string, deliveryCode: string, deliveryNotes?: string) => Promise<boolean>;
  // Simple Earn, Crédito Cripto, PIN 6 dígitos, Afiliados & Platform Settings
  earnSubscriptions: EarnSubscription[];
  cryptoLoans: CryptoLoan[];
  referrals: ReferralRecord[];
  savePlatformWalletsConfig: (cfg: Omit<PlatformWalletsConfig, 'updatedBy' | 'updatedAt'>) => Promise<boolean>;
  saveNetworkDepositAddress: (network: NetworkConfig, address: string) => Promise<{ ok: boolean; error?: string }>;
  savePlatformFeesConfig: (cfg: Omit<PlatformFeesConfig, 'updatedBy' | 'updatedAt'>) => Promise<boolean>;
  savePlatformEarnConfig: (cfg: Omit<PlatformEarnConfig, 'updatedBy' | 'updatedAt'>) => Promise<boolean>;
  uploadReceiptToCloudinary: (file: File, label?: string) => Promise<string>;
  setTransactionPin: (pin6: string) => Promise<{ ok: boolean; error?: string }>;
  verifyTransactionPin: (pin6: string) => Promise<boolean>;
  subscribeEarn: (params: {
    asset: EarnAsset;
    planType: EarnPlanType;
    amount: number;
  }) => Promise<{ ok: boolean; error?: string }>;
  redeemEarn: (subId: string) => Promise<{ ok: boolean; error?: string }>;
  takeCryptoLoan: (params: {
    collateralAsset: LoanCollateralAsset;
    collateralAmount: number;
    ltvPct: number;
  }) => Promise<{ ok: boolean; error?: string }>;
  repayCryptoLoan: (loanId: string) => Promise<{ ok: boolean; error?: string }>;
  seedInitialConfigIfMissing: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

function detectDeviceLabel(): { device: string; browser: string } {
  if (typeof navigator === 'undefined') return { device: 'Web', browser: 'Browser' };
  const ua = navigator.userAgent;
  const device = /iPhone/i.test(ua)
    ? 'iPhone'
    : /iPad/i.test(ua)
    ? 'iPad'
    : /Android/i.test(ua)
    ? 'Android'
    : /Mac/i.test(ua)
    ? 'Mac'
    : /Win/i.test(ua)
    ? 'Windows PC'
    : 'Dispositivo Web';
  const browser = /Edg/i.test(ua)
    ? 'Edge'
    : /Chrome/i.test(ua)
    ? 'Chrome'
    : /Safari/i.test(ua)
    ? 'Safari'
    : /Firefox/i.test(ua)
    ? 'Firefox'
    : 'Navegador';
  return { device, browser };
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [isActiveStaff, setIsActiveStaff] = useState(false);
  const [staffRole, setStaffRole] = useState<StaffRole | null>(null);
  const [staffPermissions, setStaffPermissions] = useState<StaffPermission[]>([]);
  const isAdmin = isActiveStaff;

  const hasPermission = useCallback(
    (perm: StaffPermission): boolean => {
      if (isSuperAdmin) return true;
      return isActiveStaff && staffPermissions.includes(perm);
    },
    [isSuperAdmin, isActiveStaff, staffPermissions],
  );

  const [theme, setTheme] = useState<ThemeMode>(() => {
    if (typeof window === 'undefined') return 'dark';
    return window.localStorage.getItem('mp_theme') === 'light' ? 'light' : 'dark';
  });
  const [lang, setLangState] = useState<LanguageCode>(() => {
    if (typeof window === 'undefined') return 'pt';
    return window.localStorage.getItem('mp_lang') === 'en' ? 'en' : 'pt';
  });

  const [environment, setEnvironmentState] = useState<EnvironmentMode>('production');
  const [exchangeConfig, setExchangeConfig] = useState<ExchangeConfig>(DEFAULT_EXCHANGE_CONFIG);
  const [networks, setNetworks] = useState<NetworkConfig[]>(DEFAULT_NETWORKS);
  const [integrations, setIntegrations] = useState<IntegrationRecord[]>(DEFAULT_INTEGRATIONS);
  const [integrationLogs, setIntegrationLogs] = useState<IntegrationLogRecord[]>([]);
  const [blockchainWallets, setBlockchainWallets] = useState<BlockchainWalletRecord[]>(DEFAULT_BLOCKCHAIN_WALLETS);
  const [blockchainEvents, setBlockchainEvents] = useState<BlockchainDepositEvent[]>([]);
  const [custodyWallets, setCustodyWallets] = useState<CustodyWalletVault[]>(DEFAULT_CUSTODY_VAULTS);
  const [custodyTransfers, setCustodyTransfers] = useState<CustodyTransferRequest[]>([]);
  const [depositAddresses, setDepositAddresses] = useState<CustomerDepositAddress[]>([]);
  const [ledgerEntries, setLedgerEntries] = useState<LedgerEntry[]>([]);
  const [userLedgerEntries, setUserLedgerEntries] = useState<LedgerEntry[]>([]);
  const [blockedAddresses, setBlockedAddresses] = useState<BlockedAddressRecord[]>([]);
  const [bankDetails, setBankDetails] = useState<BankDetailsConfig>(DEFAULT_BANK_DETAILS);
  const [platformRates, setPlatformRates] = useState<PlatformRatesConfig>({
    spreadPercent: 1.2,
    active: true,
    updatedBy: 'system',
  });
  const [platformWallets, setPlatformWallets] = useState<PlatformWalletsConfig>({
    visaCheckoutUrl: '',
    visaInstructions: '',
    bankNameAoa: '',
    accountHolderAoa: '',
    ibanAoa: '',
    multicaixaExpress: '',
    aoAccountHolder: '',
    aoIban: '',
    aoMulticaixaExpress: '',
    bankNameEur: '',
    accountHolderEur: '',
    ibanEur: '',
    bicEur: '',
    euAccountHolder: '',
    euIban: '',
    euBicSwift: '',
    euBankName: '',
    trc20Address: '',
    bep20Address: '',
    erc20Address: '',
    solanaAddress: '',
    networkAddresses: {},
    cryptoAddresses: {
      TRC20: '',
      BEP20: '',
      ERC20: '',
      Solana: '',
    },
  });
  const [platformFees, setPlatformFees] = useState<PlatformFeesConfig>({
    withdrawFeeTrc20: 1.0,
    withdrawFeeBep20: 0.5,
    withdrawFeeErc20: 4.5,
    withdrawFeeSolana: 0.8,
    withdrawFeeFiatPercent: 0.5,
    cardQuarantineEnabled: true,
    cardQuarantineThresholdUsd: 50,
    cardQuarantineHours: 24,
  });
  const [platformEarn, setPlatformEarn] = useState<PlatformEarnConfig>({
    usdtFlexibleApy: 4.5,
    usdtLocked30dApy: 8.2,
    usdcFlexibleApy: 4.2,
    usdcLocked30dApy: 7.8,
    minSubscribeAmount: 10,
    loanMinLtvPct: 50,
    loanMaxLtvPct: 65,
    loanInterestAprPct: 6.5,
  });

  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [savedWallets, setSavedWallets] = useState<SavedWallet[]>([]);
  const [sessions, setSessions] = useState<UserSession[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [selectedNotificationId, setSelectedNotificationId] = useState<string | null>(null);
  const [refunds, setRefunds] = useState<RefundRequest[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);

  const [allTransactions, setAllTransactions] = useState<TransactionRecord[]>([]);
  const [allRefunds, setAllRefunds] = useState<RefundRequest[]>([]);
  const [allTickets, setAllTickets] = useState<SupportTicket[]>([]);
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [staffList, setStaffList] = useState<StaffMemberRecord[]>([]);
  const [rateHistory, setRateHistory] = useState<RateHistoryEntry[]>([]);
  const [treasuryWithdrawals, setTreasuryWithdrawals] = useState<TreasuryWithdrawal[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [p2pOffers, setP2POffers] = useState<P2POffer[]>([]);
  const [userP2POrders, setUserP2POrders] = useState<P2POrder[]>([]);
  const [allP2POrders, setAllP2POrders] = useState<P2POrder[]>([]);
  const [lifestyleOrders, setLifestyleOrders] = useState<LifestyleOrder[]>([]);
  const [allLifestyleOrders, setAllLifestyleOrders] = useState<LifestyleOrder[]>([]);
  const [earnSubscriptions, setEarnSubscriptions] = useState<EarnSubscription[]>([]);
  const [cryptoLoans, setCryptoLoans] = useState<CryptoLoan[]>([]);
  const [referrals, setReferrals] = useState<ReferralRecord[]>([]);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const sessionLoggedRef = useRef<string | null>(null);

  const pushToast = useCallback((toast: Omit<ToastMessage, 'id'>) => {
    const id = makeSafeId('toast');
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 5200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    window.localStorage.setItem('mp_theme', theme);
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const setLang = useCallback((next: LanguageCode) => {
    setLangState(next);
    window.localStorage.setItem('mp_lang', next);
  }, []);

  const setEnvironment = useCallback(
    (env: EnvironmentMode) => {
      setEnvironmentState(env);
      pushToast({
        type: env === 'demo' ? 'info' : 'warning',
        title: env === 'demo' ? 'Modo Demonstração ativo' : 'Modo Produção (Preparação)',
        description:
          env === 'demo'
            ? 'Saldos, compras, vendas e TXIDs simulados para testes seguros.'
            : 'Nenhuma movimentação financeira real ocorre sem integração e credenciais ativas.',
      });
    },
    [pushToast],
  );

  const t = useCallback((key: string) => COPY[lang][key] || key, [lang]);

  const createNotification = useCallback(
    async (
      ownerId: string,
      title: string,
      message: string,
      category: AppNotification['category'],
    ) => {
      const id = makeSafeId('ntf');
      try {
        await setDoc(doc(db, 'notifications', id), {
          id,
          ownerId,
          title: title.slice(0, 100),
          message: message.slice(0, 320),
          category,
          read: false,
          createdAt: serverTimestamp(),
        });
      } catch (error) {
        console.warn('Notification write skipped:', error);
      }
    },
    [],
  );

  const writeAuditLog = useCallback(async (action: string, resource: string, details: string) => {
    const actor = auth.currentUser;
    if (!actor || !actor.emailVerified) return;
    const id = makeSafeId('aud');
    try {
      await setDoc(doc(db, 'auditLogs', id), {
        id,
        actorUid: actor.uid,
        actorEmail: (actor.email || 'user@moneypay').slice(0, 160),
        action: action.slice(0, 80),
        resource: resource.slice(0, 120),
        details: details.slice(0, 400),
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      console.warn('Audit log write skipped:', error);
    }
  }, []);

  // Public exchange & enabled networks fetch
  useEffect(() => {
    let active = true;
    const loadPublic = async () => {
      try {
        const snap = await getDoc(doc(db, 'config', 'exchange'));
        if (active && snap.exists()) {
          setExchangeConfig({ ...DEFAULT_EXCHANGE_CONFIG, ...(snap.data() as Partial<ExchangeConfig>) });
        }
      } catch {
        // default fallback
      }
      try {
        const q = query(collection(db, 'networks'), where('enabled', '==', true), limit(20));
        const netSnap = await getDocs(q);
        if (active && !netSnap.empty) {
          const remote = netSnap.docs.map((d) => d.data() as NetworkConfig);
          const merged = DEFAULT_NETWORKS.map((def) => {
            const match = remote.find((r) => r.id === def.id);
            return match ? { ...def, ...match } : def;
          });
          setNetworks(merged);
        }
      } catch {
        // default fallback
      }
      try {
        const intSnap = await getDocs(query(collection(db, 'integrations'), limit(30)));
        if (active && !intSnap.empty) {
          const remote = intSnap.docs.map((d) => d.data() as IntegrationRecord);
          const merged = DEFAULT_INTEGRATIONS.map((def) => {
            const match = remote.find((r) => r.id === def.id);
            return match ? { ...def, ...match } : def;
          });
          setIntegrations(merged);
        }
      } catch {
        // default fallback
      }
      try {
        const bwSnap = await getDocs(query(collection(db, 'blockchainWallets'), limit(60)));
        if (active && !bwSnap.empty) {
          const remote = bwSnap.docs.map((d) => d.data() as BlockchainWalletRecord);
          const mergedMap = new Map<string, BlockchainWalletRecord>();
          DEFAULT_BLOCKCHAIN_WALLETS.forEach((w) => mergedMap.set(w.id, w));
          remote.forEach((w) => mergedMap.set(w.id, w));
          setBlockchainWallets(Array.from(mergedMap.values()));
        }
      } catch {
        // default fallback
      }
    };
    void loadPublic();
    return () => {
      active = false;
    };
  }, []);

  // Auth listener (preserves existing profiles intact)
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (firebaseUser) {
        setEnvironmentState('production');
      }
      if (!firebaseUser) {
        setProfile(null);
        setIsSuperAdmin(false);
        setIsActiveStaff(false);
        setStaffRole(null);
        setStaffPermissions([]);
        setTransactions([]);
        setSavedWallets([]);
        setSessions([]);
        setNotifications([]);
        setRefunds([]);
        setTickets([]);
        setUserLedgerEntries([]);
        setAllTransactions([]);
        setAllRefunds([]);
        setAllTickets([]);
        setAllUsers([]);
        setStaffList([]);
        setRateHistory([]);
        setTreasuryWithdrawals([]);
        setAuditLogs([]);
        setIntegrationLogs([]);
        setBlockchainEvents([]);
        setP2POffers([]);
        setUserP2POrders([]);
        setAllP2POrders([]);
        setLifestyleOrders([]);
        setAllLifestyleOrders([]);
        setEarnSubscriptions([]);
        setCryptoLoans([]);
        setReferrals([]);
        sessionLoggedRef.current = null;
        setAuthReady(true);
        return;
      }

      let resolvedIsMasterAdmin = false;
      if (firebaseUser.emailVerified) {
        try {
          const idToken = await firebaseUser.getIdToken();
          const rbacRes = await fetch('/api/admin/rbac/me', {
            headers: { Authorization: `Bearer ${idToken}` },
          });
          if (rbacRes.ok) {
            const rbac = (await rbacRes.json()) as {
              ok?: boolean;
              isMasterAdmin?: boolean;
              isActiveAdminOrStaff?: boolean;
              role?: StaffRole | 'master_admin' | 'ops_admin' | 'customer';
              permissions?: StaffPermission[];
            };
            if (rbac.ok && rbac.isMasterAdmin) {
              resolvedIsMasterAdmin = true;
              setIsSuperAdmin(true);
              setIsActiveStaff(true);
              setStaffRole('super_admin');
              setStaffPermissions(ALL_PERMS);
            } else if (rbac.ok && rbac.isActiveAdminOrStaff && rbac.role && rbac.role !== 'customer') {
              const safeRole: StaffRole =
                rbac.role === 'master_admin' || rbac.role === 'super_admin' || rbac.role === 'ops_admin'
                  ? 'admin'
                  : (rbac.role as StaffRole);
              const safePerms = (Array.isArray(rbac.permissions) ? rbac.permissions : []).filter(
                (p) => p !== 'manage_staff',
              );
              setIsSuperAdmin(false);
              setIsActiveStaff(true);
              setStaffRole(safeRole);
              setStaffPermissions(safePerms);
            } else {
              setIsSuperAdmin(false);
              setIsActiveStaff(false);
              setStaffRole(null);
              setStaffPermissions([]);
            }
          } else {
            // Fallback read-only check against protected admins/{uid} (never grants Master Admin via email).
            const adminDoc = await getDoc(doc(db, 'admins', firebaseUser.uid));
            if (adminDoc.exists()) {
              const data = adminDoc.data() as AdminMemberRecord & { status?: string };
              const statusLower = String(data.status || '').toLowerCase();
              const active =
                data.active !== false &&
                !['disabled', 'blocked', 'suspended', 'revoked', 'inactive'].includes(statusLower);
              const role: StaffRole =
                data.role === 'finance_manager' ||
                data.role === 'support_agent' ||
                data.role === 'auditor' ||
                data.role === 'kyc_verifier'
                  ? data.role
                  : 'admin';
              const perms = (
                Array.isArray(data.permissions) && data.permissions.length > 0
                  ? data.permissions
                  : STAFF_ROLES.find((r) => r.id === role)?.defaultPermissions || []
              ).filter((p) => p !== 'manage_staff');
              setIsSuperAdmin(false);
              setIsActiveStaff(active);
              setStaffRole(active ? role : null);
              setStaffPermissions(active ? perms : []);
            } else {
              setIsSuperAdmin(false);
              setIsActiveStaff(false);
              setStaffRole(null);
              setStaffPermissions([]);
            }
          }
        } catch {
          setIsSuperAdmin(false);
          setIsActiveStaff(false);
          setStaffRole(null);
          setStaffPermissions([]);
        }
      } else {
        setIsSuperAdmin(false);
        setIsActiveStaff(false);
        setStaffRole(null);
        setStaffPermissions([]);
      }
      const bootstrapped = resolvedIsMasterAdmin;

      if (firebaseUser.emailVerified) {
        try {
          const profileRef = doc(db, 'users', firebaseUser.uid);
          let profileSnap;
          try {
            profileSnap = await getDocFromServer(profileRef);
          } catch {
            profileSnap = await getDoc(profileRef);
          }
          const allocateUniquePayId = async (): Promise<string> => {
            for (let attempt = 0; attempt < 4; attempt++) {
              const candidate = generatePayId();
              try {
                const dup = await getDocs(query(collection(db, 'payDirectory'), where('payId', '==', candidate), limit(1)));
                if (dup.empty) return candidate;
              } catch {
                return candidate;
              }
            }
            return generatePayId();
          };

          if (!profileSnap.exists()) {
            const bootstrapEmail = (
              firebaseUser.email ||
              firebaseUser.providerData?.find((p) => p.email)?.email ||
              ''
            )
              .trim()
              .slice(0, 160);
            if (bootstrapEmail.length >= 3) {
              const assignedPayId = await allocateUniquePayId();
              const resolvedFullName = (
                firebaseUser.displayName?.trim() ||
                bootstrapEmail.split('@')[0]?.trim() ||
                'Cliente MONEY PAY'
              ).slice(0, 120);
              const assignedRefCode = `MP-${firebaseUser.uid.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase()}`;
              const storedRef =
                typeof window !== 'undefined'
                  ? (window.localStorage.getItem('mp_ref_code') || '').trim().toUpperCase()
                  : '';
              const newProfile: UserProfile = {
                uid: firebaseUser.uid,
                payId: assignedPayId,
                referralCode: assignedRefCode,
                ...(storedRef && storedRef !== assignedRefCode ? { referredBy: storedRef.slice(0, 32) } : {}),
                fullName: resolvedFullName,
                email: bootstrapEmail,
                phone: '',
                preferredLang: lang === 'en' ? 'en' : 'pt',
                kycStatus: 'unverified',
                cardStatus: 'not_issued',
                twoFactorEnabled: false,
                phoneVerified: false,
                emailVerified: Boolean(firebaseUser.emailVerified),
                role: bootstrapped ? 'super_admin' : 'customer',
                balanceAoa: 0,
                reservedAoa: 0,
                balanceEur: 0,
                reservedEur: 0,
                balanceUsd: 0,
                reservedUsd: 0,
                balanceGbp: 0,
                reservedGbp: 0,
                balanceUsdt: 0,
                reservedUsdt: 0,
                balanceUsdc: 0,
                reservedUsdc: 0,
                balanceBtc: 0,
                reservedBtc: 0,
                balanceEth: 0,
                reservedEth: 0,
                cardDailyLimitUsd: 2000,
                cardPerTxLimitUsd: 1000,
                cardPaymentPriority: ['USDT', 'USDC', 'EUR', 'BTC'],
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              };
              await setDoc(profileRef, newProfile);
              if (storedRef && storedRef !== assignedRefCode) {
                const refDocId = makeSafeId('ref');
                const [localPart, domainPart] = bootstrapEmail.split('@');
                const maskedEmail = `${(localPart || '').slice(0, 2)}***@${domainPart || '***'}`;
                await setDoc(doc(db, 'referrals', refDocId), {
                  id: refDocId,
                  referrerCode: storedRef.slice(0, 32),
                  referredUid: firebaseUser.uid,
                  referredMaskedName: maskPersonName(resolvedFullName),
                  referredEmailMasked: maskedEmail,
                  status: 'registered',
                  rewardUsd: 0,
                  createdAt: serverTimestamp(),
                }).catch(() => undefined);
                window.localStorage.removeItem('mp_ref_code');
              }
              await setDoc(
                doc(db, 'payDirectory', firebaseUser.uid),
                {
                  uid: firebaseUser.uid,
                  payId: assignedPayId,
                  emailLower: bootstrapEmail.toLowerCase(),
                  maskedName: maskPersonName(resolvedFullName),
                  updatedAt: serverTimestamp(),
                },
                { merge: true },
              ).catch(() => undefined);
            }
          } else {
            const existingData = profileSnap.data() as UserProfile;
            let resolvedPayId = existingData.payId && /^[0-9]{8}$/.test(existingData.payId) ? existingData.payId : '';
            const patchNeeded: Record<string, unknown> = {};
            if (!resolvedPayId) {
              resolvedPayId = await allocateUniquePayId();
              patchNeeded.payId = resolvedPayId;
            }
            if (!existingData.referralCode) {
              patchNeeded.referralCode = `MP-${firebaseUser.uid.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase()}`;
            }
            if (Object.keys(patchNeeded).length > 0) {
              await updateDoc(profileRef, {
                ...patchNeeded,
                updatedAt: serverTimestamp(),
              }).catch(() => undefined);
            }
            const resolvedEmail = (
              existingData.email ||
              firebaseUser.email ||
              ''
            )
              .trim()
              .slice(0, 160);
            if (resolvedPayId && resolvedEmail.length >= 3) {
              await setDoc(
                doc(db, 'payDirectory', firebaseUser.uid),
                {
                  uid: firebaseUser.uid,
                  payId: resolvedPayId,
                  emailLower: resolvedEmail.toLowerCase(),
                  maskedName: maskPersonName(existingData.fullName || firebaseUser.displayName || resolvedEmail),
                  updatedAt: serverTimestamp(),
                },
                { merge: true },
              ).catch(() => undefined);
            }
          }

          if (sessionLoggedRef.current !== firebaseUser.uid) {
            sessionLoggedRef.current = firebaseUser.uid;
            const { device, browser } = detectDeviceLabel();
            const sessionId = makeSafeId('ses');
            await setDoc(doc(db, 'users', firebaseUser.uid, 'sessions', sessionId), {
              id: sessionId,
              ownerId: firebaseUser.uid,
              device,
              browser,
              environment: 'demo',
              createdAt: serverTimestamp(),
              lastActiveAt: serverTimestamp(),
            });
          }

          const bankSnap = await getDoc(doc(db, 'config', 'bankDetails'));
          if (bankSnap.exists()) {
            setBankDetails({ ...DEFAULT_BANK_DETAILS, ...(bankSnap.data() as Partial<BankDetailsConfig>) });
          }
        } catch (err) {
          console.error('Bootstrap profile error:', {
            projectId: firebaseConfig.projectId,
            uid: firebaseUser.uid,
            emailVerified: firebaseUser.emailVerified,
            error: err,
          });
        }
      }
      setAuthReady(true);
    });
    return () => unsub();
  }, [lang]);

  // Scoped live listeners
  const uid = user?.uid;
  const emailVerified = Boolean(user?.emailVerified);
  useEffect(() => {
    if (!authReady || !uid || !emailVerified) return;
    const unsubs: (() => void)[] = [];

    unsubs.push(
      onSnapshot(
        doc(db, 'users', uid),
        (snap) => {
          if (snap.exists()) setProfile(snap.data() as UserProfile);
        },
        (err) => console.error('Profile listener error:', err),
      ),
    );
    unsubs.push(
      onSnapshot(
        query(collection(db, 'transactions'), where('ownerId', '==', uid), limit(100)),
        (snap) => {
          const list = snap.docs
            .map((d) => normalizeTransactionRecord(d.id, d.data() as Record<string, unknown>))
            .sort((a, b) => getTimestampMs(b.createdAt) - getTimestampMs(a.createdAt));
          setTransactions(list);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'transactions'),
      ),
    );
    unsubs.push(
      onSnapshot(
        query(collection(db, 'notifications'), where('ownerId', '==', uid), limit(100)),
        (snap) => {
          const list = snap.docs
            .map((d) => normalizeNotificationRecord(d.id, d.data() as Record<string, unknown>, uid))
            .sort((a, b) => getTimestampMs(b.createdAt) - getTimestampMs(a.createdAt));
          setNotifications(list);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'notifications'),
      ),
    );
    unsubs.push(
      onSnapshot(
        query(collection(db, 'users', uid, 'savedWallets'), limit(30)),
        (snap) => setSavedWallets(snap.docs.map((d) => d.data() as SavedWallet)),
        (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/savedWallets`),
      ),
    );
    unsubs.push(
      onSnapshot(
        query(collection(db, 'users', uid, 'sessions'), limit(20)),
        (snap) => setSessions(snap.docs.map((d) => d.data() as UserSession)),
        (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/sessions`),
      ),
    );
    unsubs.push(
      onSnapshot(
        query(collection(db, 'refunds'), where('ownerId', '==', uid), limit(30)),
        (snap) => setRefunds(snap.docs.map((d) => d.data() as RefundRequest)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'refunds'),
      ),
    );
    unsubs.push(
      onSnapshot(
        query(collection(db, 'supportTickets'), where('ownerId', '==', uid), limit(30)),
        (snap) => {
          const list = snap.docs
            .map((d) => d.data() as SupportTicket)
            .sort((a, b) => {
              const ta = (a.updatedAt as { toMillis?: () => number })?.toMillis?.() ?? (a.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
              const tb = (b.updatedAt as { toMillis?: () => number })?.toMillis?.() ?? (b.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
              return tb - ta;
            });
          setTickets(list);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'supportTickets'),
      ),
    );
    unsubs.push(
      onSnapshot(
        query(collection(db, 'ledgerEntries'), where('ownerId', '==', uid), limit(80)),
        (snap) => {
          const list = snap.docs
            .map((d) => d.data() as LedgerEntry)
            .sort((a, b) => {
              const ta = (a.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
              const tb = (b.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
              return tb - ta;
            });
          setUserLedgerEntries(list);
        },
        () => {},
      ),
    );
    unsubs.push(
      onSnapshot(
        doc(db, 'config', 'exchange'),
        (snap) => {
          if (snap.exists()) {
            setExchangeConfig({ ...DEFAULT_EXCHANGE_CONFIG, ...(snap.data() as Partial<ExchangeConfig>) });
          }
        },
        () => {},
      ),
    );
    unsubs.push(
      onSnapshot(
        doc(db, 'platformSettings', 'rates'),
        (snap) => {
          if (snap.exists()) {
            const data = snap.data() as Partial<PlatformRatesConfig>;
            setPlatformRates({
              id: snap.id,
              spreadPercent: typeof data.spreadPercent === 'number' ? data.spreadPercent : 1.2,
              active: data.active !== false,
              rates: data.rates,
              updatedBy: data.updatedBy || 'admin',
              updatedAt: data.updatedAt,
            });
          }
        },
        () => {},
      ),
    );
    unsubs.push(
      onSnapshot(
        query(collection(db, 'p2pOffers'), where('status', '==', 'active'), limit(120)),
        (snap) => {
          const list = snap.docs
            .map((d) => d.data() as P2POffer)
            .sort((a, b) => {
              const ta = (a.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
              const tb = (b.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
              return tb - ta;
            });
          setP2POffers(list);
        },
        () => {},
      ),
    );

    let buyerOrdersCache: P2POrder[] = [];
    let sellerOrdersCache: P2POrder[] = [];
    const syncMergedOrders = () => {
      const merged = new Map<string, P2POrder>();
      buyerOrdersCache.forEach((o) => merged.set(o.id, o));
      sellerOrdersCache.forEach((o) => merged.set(o.id, o));
      const sorted = Array.from(merged.values()).sort((a, b) => {
        const ta = (a.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
        const tb = (b.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
        return tb - ta;
      });
      setUserP2POrders(sorted);
    };

    unsubs.push(
      onSnapshot(
        query(collection(db, 'p2pOrders'), where('buyerId', '==', uid), limit(60)),
        (snap) => {
          buyerOrdersCache = snap.docs.map((d) => d.data() as P2POrder);
          syncMergedOrders();
        },
        () => {},
      ),
    );
    unsubs.push(
      onSnapshot(
        query(collection(db, 'p2pOrders'), where('sellerId', '==', uid), limit(60)),
        (snap) => {
          sellerOrdersCache = snap.docs.map((d) => d.data() as P2POrder);
          syncMergedOrders();
        },
        () => {},
      ),
    );
    unsubs.push(
      onSnapshot(
        query(collection(db, 'lifestyleOrders'), where('ownerId', '==', uid), limit(60)),
        (snap) => {
          const list = snap.docs
            .map((d) => d.data() as LifestyleOrder)
            .sort((a, b) => {
              const ta = (a.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
              const tb = (b.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
              return tb - ta;
            });
          setLifestyleOrders(list);
        },
        () => {},
      ),
    );
    unsubs.push(
      onSnapshot(
        doc(db, 'platformSettings', 'wallets'),
        (snap) => {
          if (snap.exists()) {
            const d = snap.data() as Partial<PlatformWalletsConfig>;
            const aoHolder = d.aoAccountHolder ?? d.accountHolderAoa ?? '';
            const aoIban = d.aoIban ?? d.ibanAoa ?? '';
            const aoMcx = d.aoMulticaixaExpress ?? d.multicaixaExpress ?? '';
            const euHolder = d.euAccountHolder ?? d.accountHolderEur ?? '';
            const euIban = d.euIban ?? d.ibanEur ?? '';
            const euBic = d.euBicSwift ?? d.bicEur ?? '';
            const euBank = d.euBankName ?? d.bankNameEur ?? '';
            const netMap: Record<string, string> = { ...(d.networkAddresses || {}) };
            const trc20 = d.trc20Address ?? d.cryptoAddresses?.TRC20 ?? netMap.TRC20 ?? netMap.trc20 ?? '';
            const bep20 = d.bep20Address ?? d.cryptoAddresses?.BEP20 ?? netMap.BEP20 ?? netMap.bep20 ?? '';
            const erc20 = d.erc20Address ?? d.cryptoAddresses?.ERC20 ?? netMap.ERC20 ?? netMap.erc20 ?? '';
            const solana = d.solanaAddress ?? d.cryptoAddresses?.Solana ?? netMap.SPL ?? netMap.sol ?? netMap.Solana ?? '';
            if (trc20) {
              netMap.trc20 = netMap.trc20 ?? trc20;
              netMap.TRC20 = netMap.TRC20 ?? trc20;
            }
            if (bep20) {
              netMap.bep20 = netMap.bep20 ?? bep20;
              netMap.BEP20 = netMap.BEP20 ?? bep20;
            }
            if (erc20) {
              netMap.erc20 = netMap.erc20 ?? erc20;
              netMap.ERC20 = netMap.ERC20 ?? erc20;
            }
            if (solana) {
              netMap.sol = netMap.sol ?? solana;
              netMap.SPL = netMap.SPL ?? solana;
              netMap.Solana = netMap.Solana ?? solana;
            }
            setPlatformWallets({
              id: snap.id,
              visaCheckoutUrl: d.visaCheckoutUrl || '',
              visaInstructions: d.visaInstructions || '',
              bankNameAoa: d.bankNameAoa || '',
              accountHolderAoa: aoHolder,
              ibanAoa: aoIban,
              multicaixaExpress: aoMcx,
              aoAccountHolder: aoHolder,
              aoIban,
              aoMulticaixaExpress: aoMcx,
              bankNameEur: euBank,
              accountHolderEur: euHolder,
              ibanEur: euIban,
              bicEur: euBic,
              euAccountHolder: euHolder,
              euIban,
              euBicSwift: euBic,
              euBankName: euBank,
              trc20Address: trc20,
              bep20Address: bep20,
              erc20Address: erc20,
              solanaAddress: solana,
              networkAddresses: netMap,
              cryptoAddresses: {
                TRC20: trc20,
                BEP20: bep20,
                ERC20: erc20,
                Solana: solana,
              },
              updatedBy: d.updatedBy,
              updatedAt: d.updatedAt,
            });
            setNetworks((prev) =>
              prev.map((n) => {
                const persisted = netMap[n.id] ?? netMap[n.code];
                return persisted !== undefined ? { ...n, depositAddress: persisted } : n;
              }),
            );
          }
        },
        () => {},
      ),
    );
    unsubs.push(
      onSnapshot(
        doc(db, 'platformSettings', 'fees'),
        (snap) => {
          if (snap.exists()) {
            const d = snap.data() as Partial<PlatformFeesConfig>;
            setPlatformFees({
              id: snap.id,
              withdrawFeeTrc20: typeof d.withdrawFeeTrc20 === 'number' ? d.withdrawFeeTrc20 : 1.0,
              withdrawFeeBep20: typeof d.withdrawFeeBep20 === 'number' ? d.withdrawFeeBep20 : 0.5,
              withdrawFeeErc20: typeof d.withdrawFeeErc20 === 'number' ? d.withdrawFeeErc20 : 4.5,
              withdrawFeeSolana: typeof d.withdrawFeeSolana === 'number' ? d.withdrawFeeSolana : 0.8,
              withdrawFeeFiatPercent: typeof d.withdrawFeeFiatPercent === 'number' ? d.withdrawFeeFiatPercent : 0.5,
              cardQuarantineEnabled: typeof d.cardQuarantineEnabled === 'boolean' ? d.cardQuarantineEnabled : true,
              cardQuarantineThresholdUsd:
                typeof d.cardQuarantineThresholdUsd === 'number' ? d.cardQuarantineThresholdUsd : 50,
              cardQuarantineHours: typeof d.cardQuarantineHours === 'number' ? d.cardQuarantineHours : 24,
              updatedBy: d.updatedBy,
              updatedAt: d.updatedAt,
            });
          }
        },
        () => {},
      ),
    );
    unsubs.push(
      onSnapshot(
        doc(db, 'platformSettings', 'earn'),
        (snap) => {
          if (snap.exists()) {
            const d = snap.data() as Partial<PlatformEarnConfig>;
            setPlatformEarn({
              id: snap.id,
              usdtFlexibleApy: typeof d.usdtFlexibleApy === 'number' ? d.usdtFlexibleApy : 4.5,
              usdtLocked30dApy: typeof d.usdtLocked30dApy === 'number' ? d.usdtLocked30dApy : 8.2,
              usdcFlexibleApy: typeof d.usdcFlexibleApy === 'number' ? d.usdcFlexibleApy : 4.2,
              usdcLocked30dApy: typeof d.usdcLocked30dApy === 'number' ? d.usdcLocked30dApy : 7.8,
              minSubscribeAmount: typeof d.minSubscribeAmount === 'number' ? d.minSubscribeAmount : 10,
              loanMinLtvPct: typeof d.loanMinLtvPct === 'number' ? d.loanMinLtvPct : 50,
              loanMaxLtvPct: typeof d.loanMaxLtvPct === 'number' ? d.loanMaxLtvPct : 65,
              loanInterestAprPct: typeof d.loanInterestAprPct === 'number' ? d.loanInterestAprPct : 6.5,
              updatedBy: d.updatedBy,
              updatedAt: d.updatedAt,
            });
          }
        },
        () => {},
      ),
    );
    unsubs.push(
      onSnapshot(
        query(collection(db, 'earnSubscriptions'), where('ownerId', '==', uid), limit(60)),
        (snap) => {
          const list = snap.docs
            .map((d) => d.data() as EarnSubscription)
            .sort((a, b) => (b.startedAtMs || 0) - (a.startedAtMs || 0));
          setEarnSubscriptions(list);
        },
        () => {},
      ),
    );
    unsubs.push(
      onSnapshot(
        query(collection(db, 'cryptoLoans'), where('ownerId', '==', uid), limit(60)),
        (snap) => {
          const list = snap.docs
            .map((d) => d.data() as CryptoLoan)
            .sort((a, b) => {
              const ta = (a.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
              const tb = (b.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
              return tb - ta;
            });
          setCryptoLoans(list);
        },
        () => {},
      ),
    );
    return () => unsubs.forEach((fn) => fn());
  }, [authReady, uid, emailVerified]);

  // Listen to referrals for user's own referralCode
  useEffect(() => {
    if (!authReady || !uid || !emailVerified || !profile?.referralCode) return;
    const unsub = onSnapshot(
      query(collection(db, 'referrals'), where('referrerCode', '==', profile.referralCode), limit(60)),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as ReferralRecord)
          .sort((a, b) => {
            const ta = (a.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
            const tb = (b.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
            return tb - ta;
          });
        setReferrals(list);
      },
      () => {},
    );
    return () => unsub();
  }, [authReady, uid, emailVerified, profile?.referralCode]);

  // Capture ?ref=CODE parameter in URL for affiliates
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const refParam = params.get('ref');
    if (refParam && refParam.trim().length >= 4 && refParam.trim().length <= 32) {
      window.localStorage.setItem('mp_ref_code', refParam.trim().toUpperCase());
    }
  }, []);

  // Real-time Support Tickets, P2P Disputes, & Lifestyle Orders streams for Admin/Support staff
  useEffect(() => {
    if (!authReady || !uid || !emailVerified || !isActiveStaff) return;
    const unsubs: (() => void)[] = [];
    if (isSuperAdmin || staffPermissions.includes('manage_support')) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'supportTickets'), limit(120)),
          (snap) => {
            const list = snap.docs
              .map((d) => d.data() as SupportTicket)
              .sort((a, b) => {
                const ta = (a.updatedAt as { toMillis?: () => number })?.toMillis?.() ?? (a.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
                const tb = (b.updatedAt as { toMillis?: () => number })?.toMillis?.() ?? (b.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
                return tb - ta;
              });
            setAllTickets(list);
          },
          () => {},
        ),
      );
    }
    unsubs.push(
      onSnapshot(
        query(collection(db, 'p2pOrders'), limit(150)),
        (snap) => {
          const list = snap.docs
            .map((d) => d.data() as P2POrder)
            .sort((a, b) => {
              const ta = (a.updatedAt as { toMillis?: () => number })?.toMillis?.() ?? (a.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
              const tb = (b.updatedAt as { toMillis?: () => number })?.toMillis?.() ?? (b.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
              return tb - ta;
            });
          setAllP2POrders(list);
        },
        () => {},
      ),
    );
    unsubs.push(
      onSnapshot(
        query(collection(db, 'lifestyleOrders'), limit(150)),
        (snap) => {
          const list = snap.docs
            .map((d) => d.data() as LifestyleOrder)
            .sort((a, b) => {
              const ta = (a.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
              const tb = (b.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
              return tb - ta;
            });
          setAllLifestyleOrders(list);
        },
        () => {},
      ),
    );
    return () => unsubs.forEach((fn) => fn());
  }, [authReady, uid, emailVerified, isActiveStaff, isSuperAdmin, staffPermissions]);

  const seedInitialConfigIfMissing = useCallback(async () => {
    if (!user) return;
    try {
      if (hasPermission('manage_rates') || isSuperAdmin) {
        const exRef = doc(db, 'config', 'exchange');
        if (!(await getDoc(exRef)).exists()) {
          await setDoc(exRef, {
            ...DEFAULT_EXCHANGE_CONFIG,
            updatedBy: user.email || user.uid,
            updatedAt: serverTimestamp(),
          });
        }
        const batch = writeBatch(db);
        let wrote = false;
        for (const net of DEFAULT_NETWORKS) {
          const netRef = doc(db, 'networks', net.id);
          if (!(await getDoc(netRef)).exists()) {
            batch.set(netRef, { ...net, updatedAt: serverTimestamp() });
            wrote = true;
          }
        }
        if (wrote) await batch.commit();
      }
      if (hasPermission('manage_banks') || isSuperAdmin) {
        const bankRef = doc(db, 'config', 'bankDetails');
        if (!(await getDoc(bankRef)).exists()) {
          await setDoc(bankRef, { ...DEFAULT_BANK_DETAILS, updatedAt: serverTimestamp() });
        }
      }
      if (hasPermission('manage_integrations') || isSuperAdmin) {
        const intBatch = writeBatch(db);
        let wroteInt = false;
        for (const intDef of DEFAULT_INTEGRATIONS) {
          const ref = doc(db, 'integrations', intDef.id);
          if (!(await getDoc(ref)).exists()) {
            intBatch.set(ref, { ...intDef, updatedBy: user.email || user.uid, updatedAt: serverTimestamp() });
            wroteInt = true;
          }
        }
        if (wroteInt) await intBatch.commit();
      }
      if (hasPermission('manage_wallets') || hasPermission('manage_rates') || isSuperAdmin) {
        const bwBatch = writeBatch(db);
        let wroteBw = false;
        for (const bwDef of DEFAULT_BLOCKCHAIN_WALLETS) {
          const ref = doc(db, 'blockchainWallets', bwDef.id);
          if (!(await getDoc(ref)).exists()) {
            bwBatch.set(ref, { ...bwDef, updatedBy: user.email || user.uid, updatedAt: serverTimestamp() });
            wroteBw = true;
          }
        }
        if (wroteBw) await bwBatch.commit();
      }
      if (hasPermission('manage_custody') || isSuperAdmin) {
        const cvBatch = writeBatch(db);
        let wroteCv = false;
        for (const cvDef of DEFAULT_CUSTODY_VAULTS) {
          const ref = doc(db, 'custodyWallets', cvDef.id);
          if (!(await getDoc(ref)).exists()) {
            cvBatch.set(ref, { ...cvDef, updatedBy: user.email || user.uid, updatedAt: serverTimestamp() });
            wroteCv = true;
          }
        }
        if (wroteCv) await cvBatch.commit();
      }
    } catch (error) {
      console.warn('Initial seed note:', error);
    }
  }, [hasPermission, isSuperAdmin, user]);

  const refreshAdminData = useCallback(async () => {
    if (!isActiveStaff || !user) return;
    const safeFetch = async <T,>(enabled: boolean, fn: () => Promise<T>, fallback: T): Promise<T> => {
      if (!enabled) return fallback;
      try {
        return await fn();
      } catch (err) {
        console.warn('Scoped admin fetch skipped:', err);
        return fallback;
      }
    };

    const canTx =
      hasPermission('view_deposits') ||
      hasPermission('view_withdrawals') ||
      hasPermission('view_reports') ||
      hasPermission('manage_support');
    const canUsers =
      hasPermission('view_users') ||
      hasPermission('manage_kyc') ||
      hasPermission('view_reports') ||
      isSuperAdmin;
    const canRefunds = hasPermission('view_reports') || hasPermission('manage_deposits');
    const canTickets = hasPermission('manage_support');
    const canRates = hasPermission('view_reports') || hasPermission('manage_rates');
    const canTreasury = hasPermission('view_reports') || isSuperAdmin;
    const canAudit = hasPermission('view_audit') || isSuperAdmin;
    const canStaff = hasPermission('manage_staff') || isSuperAdmin;
    const canIntegrations = hasPermission('manage_integrations') || hasPermission('view_audit') || isSuperAdmin;
    const canWallets = hasPermission('manage_wallets') || hasPermission('manage_deposits') || hasPermission('manage_rates') || isSuperAdmin;
    const canCustody = hasPermission('manage_custody') || hasPermission('view_ledger') || hasPermission('view_audit') || isSuperAdmin;
    const canLedger = hasPermission('view_ledger') || hasPermission('view_reports') || hasPermission('view_audit') || isSuperAdmin;

    const [
      txList,
      refList,
      tktList,
      usrList,
      rateList,
      twList,
      audList,
      staffDocs,
      netDocs,
      bankData,
      intDocs,
      intLogDocs,
      bwDocs,
      bwEvtDocs,
      cvDocs,
      ctDocs,
      ldgDocs,
      blkDocs,
    ] = await Promise.all([
      safeFetch(
        canTx,
        async () => {
          const s = await getDocs(query(collection(db, 'transactions'), orderBy('createdAt', 'desc'), limit(150)));
          return s.docs.map((d) => normalizeTransactionRecord(d.id, d.data() as Record<string, unknown>));
        },
        [],
      ),
      safeFetch(
        canRefunds,
        async () => (await getDocs(query(collection(db, 'refunds'), limit(80)))).docs.map((d) => d.data() as RefundRequest),
        [],
      ),
      safeFetch(
        canTickets,
        async () => (await getDocs(query(collection(db, 'supportTickets'), limit(80)))).docs.map((d) => d.data() as SupportTicket),
        [],
      ),
      safeFetch(
        canUsers,
        async () => (await getDocs(query(collection(db, 'users'), limit(120)))).docs.map((d) => d.data() as UserProfile),
        [],
      ),
      safeFetch(
        canRates,
        async () => (await getDocs(query(collection(db, 'rateHistory'), orderBy('createdAt', 'desc'), limit(60)))).docs.map((d) => d.data() as RateHistoryEntry),
        [],
      ),
      safeFetch(
        canTreasury,
        async () => (await getDocs(query(collection(db, 'treasuryWithdrawals'), limit(60)))).docs.map((d) => d.data() as TreasuryWithdrawal),
        [],
      ),
      safeFetch(
        canAudit,
        async () => (await getDocs(query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc'), limit(80)))).docs.map((d) => d.data() as AuditLogEntry),
        [],
      ),
      safeFetch(
        canStaff,
        async () => (await getDocs(query(collection(db, 'staff'), limit(80)))).docs.map((d) => d.data() as StaffMemberRecord),
        [],
      ),
      safeFetch(
        true,
        async () => (await getDocs(query(collection(db, 'networks'), limit(20)))).docs.map((d) => d.data() as NetworkConfig),
        [],
      ),
      safeFetch(
        true,
        async () => {
          const snap = await getDoc(doc(db, 'config', 'bankDetails'));
          return snap.exists() ? (snap.data() as Partial<BankDetailsConfig>) : null;
        },
        null,
      ),
      safeFetch(
        true,
        async () => (await getDocs(query(collection(db, 'integrations'), limit(40)))).docs.map((d) => d.data() as IntegrationRecord),
        [],
      ),
      safeFetch(
        canIntegrations,
        async () => (await getDocs(query(collection(db, 'integrationLogs'), orderBy('createdAt', 'desc'), limit(80)))).docs.map((d) => d.data() as IntegrationLogRecord),
        [],
      ),
      safeFetch(
        true,
        async () => (await getDocs(query(collection(db, 'blockchainWallets'), limit(60)))).docs.map((d) => d.data() as BlockchainWalletRecord),
        [],
      ),
      safeFetch(
        canWallets,
        async () => (await getDocs(query(collection(db, 'blockchainEvents'), orderBy('createdAt', 'desc'), limit(100)))).docs.map((d) => d.data() as BlockchainDepositEvent),
        [],
      ),
      safeFetch(
        canCustody,
        async () => (await getDocs(query(collection(db, 'custodyWallets'), limit(40)))).docs.map((d) => d.data() as CustodyWalletVault),
        [],
      ),
      safeFetch(
        canCustody,
        async () => (await getDocs(query(collection(db, 'custodyTransfers'), orderBy('createdAt', 'desc'), limit(80)))).docs.map((d) => d.data() as CustodyTransferRequest),
        [],
      ),
      safeFetch(
        canLedger,
        async () => (await getDocs(query(collection(db, 'ledgerEntries'), orderBy('createdAt', 'desc'), limit(120)))).docs.map((d) => d.data() as LedgerEntry),
        [],
      ),
      safeFetch(
        true,
        async () => (await getDocs(query(collection(db, 'blockedAddresses'), limit(100)))).docs.map((d) => d.data() as BlockedAddressRecord),
        [],
      ),
    ]);

    setAllTransactions(txList);
    setAllRefunds(refList);
    setAllTickets(tktList);
    setAllUsers(usrList);
    setRateHistory(rateList);
    setTreasuryWithdrawals(twList);
    setAuditLogs(audList);
    setStaffList(staffDocs);
    if (netDocs.length > 0) {
      setNetworks(DEFAULT_NETWORKS.map((def) => ({ ...def, ...(netDocs.find((r) => r.id === def.id) || {}) })));
    }
    if (bankData) {
      setBankDetails({ ...DEFAULT_BANK_DETAILS, ...bankData });
    }
    if (intDocs.length > 0) {
      setIntegrations(DEFAULT_INTEGRATIONS.map((def) => ({ ...def, ...(intDocs.find((r) => r.id === def.id) || {}) })));
    }
    setIntegrationLogs(intLogDocs);
    if (bwDocs.length > 0) {
      const mergedMap = new Map<string, BlockchainWalletRecord>();
      DEFAULT_BLOCKCHAIN_WALLETS.forEach((w) => mergedMap.set(w.id, w));
      bwDocs.forEach((w) => mergedMap.set(w.id, w));
      setBlockchainWallets(Array.from(mergedMap.values()));
    }
    setBlockchainEvents(bwEvtDocs);
    if (cvDocs.length > 0) {
      const cvMap = new Map<string, CustodyWalletVault>();
      DEFAULT_CUSTODY_VAULTS.forEach((v) => cvMap.set(v.id, v));
      cvDocs.forEach((v) => cvMap.set(v.id, v));
      setCustodyWallets(Array.from(cvMap.values()));
    }
    setCustodyTransfers(ctDocs);
    setLedgerEntries(ldgDocs);
    setBlockedAddresses(blkDocs);
  }, [isActiveStaff, isSuperAdmin, hasPermission, user]);

  useEffect(() => {
    if (isActiveStaff && user) {
      void seedInitialConfigIfMissing().then(() => refreshAdminData());
    }
  }, [isActiveStaff, user, seedInitialConfigIfMissing, refreshAdminData]);

  // --- Auth Methods ---
  const signInWithGoogle = useCallback(async () => {
    await signInWithPopup(auth, googleProvider);
    pushToast({ type: 'success', title: 'Sessão iniciada', description: 'Bem-vindo à MONEY PAY.' });
  }, [pushToast]);

  const signInWithEmail = useCallback(
    async (email: string, password: string) => {
      await signInWithEmailAndPassword(auth, email.trim(), password);
      pushToast({ type: 'success', title: 'Sessão iniciada' });
    },
    [pushToast],
  );

  const registerWithEmail = useCallback(
    async (fullName: string, phone: string, email: string, password: string) => {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      await updateProfile(cred.user, { displayName: fullName.trim() });
      await sendEmailVerification(cred.user);
      if (phone.trim()) {
        try {
          window.sessionStorage.setItem('mp_pending_phone', phone.trim());
        } catch {
          // ignore
        }
      }
      pushToast({
        type: 'info',
        title: 'Conta criada',
        description: 'Confirma a ligação enviada para o teu email para ativar todas as carteiras.',
      });
    },
    [pushToast],
  );

  const resetPassword = useCallback(
    async (email: string) => {
      await sendPasswordResetEmail(auth, email.trim());
      pushToast({ type: 'success', title: 'Email de recuperação enviado.' });
    },
    [pushToast],
  );

  const logout = useCallback(async () => {
    await firebaseSignOut(auth);
    pushToast({ type: 'info', title: 'Sessão terminada.' });
  }, [pushToast]);

  // --- Deposit / Unified Purchase (Fixed 3% purchase fee + EUR/USD/AOA limits; NEVER auto-credits) ---
  const createDeposit = useCallback(
    async ({
      method,
      bankSubMethod,
      currency,
      amount,
      cardBrandLabel,
      cardLast4,
      proofNote,
      proofUrl,
    }: {
      method: PaymentMethod;
      bankSubMethod?: BankSubMethod;
      currency: string;
      amount: number;
      cardBrandLabel?: string;
      cardLast4?: string;
      proofNote?: string;
      proofUrl?: string;
    }): Promise<TransactionRecord | null> => {
      if (!user || !profile) return null;
      if (method === 'apple_pay') {
        pushToast({
          type: 'warning',
          title: 'Apple Pay pendente de integração',
          description: 'Disponibilizado apenas após certificação e suporte real pelo prestador.',
        });
        return null;
      }
      const targetWallet = currency.toUpperCase();
      const limits = getPurchaseLimits(targetWallet, exchangeConfig);
      if (amount < limits.min || amount > limits.max) {
        pushToast({
          type: 'error',
          title: `Limites para ${targetWallet}`,
          description: `Permitido entre ${limits.label} por operação.`,
        });
        return null;
      }

      const purchaseFeePct = exchangeConfig.feePurchasePct ?? 3;
      const breakdown = calculatePurchaseBreakdown(amount, purchaseFeePct, walletDecimals(targetWallet));
      const isBankOrSepa = method === 'bank_transfer' || method === 'sepa';

      const prefix = isBankOrSepa
        ? bankSubMethod === 'sepa' || method === 'sepa'
          ? 'SEPA'
          : 'TRF'
        : method === 'paypal'
        ? 'PP'
        : method === 'visa'
        ? 'VISA'
        : 'MC';

      const txId = makeSafeId('dep');
      const reference = makePaymentReference(prefix);
      const rateToAoa =
        targetWallet === 'AOA' ? 1 : findCurrency('AOA').refPerUsd / (findCurrency(targetWallet).refPerUsd || 1);

      const record: TransactionRecord = {
        id: txId,
        ownerId: user.uid,
        ownerName: profile.fullName,
        ownerEmail: profile.email,
        environment,
        type: 'deposit',
        method: bankSubMethod === 'sepa' ? 'sepa' : method,
        reference,
        fromCurrency: targetWallet,
        toCurrency: targetWallet,
        amountFrom: breakdown.purchaseAmount,
        amountTo: breakdown.finalCredited,
        amountAoa: Number((breakdown.purchaseAmount * rateToAoa).toFixed(2)),
        amountUsdt: targetWallet === 'USDT' ? breakdown.finalCredited : 0,
        grossUsdt: targetWallet === 'USDT' ? breakdown.finalCredited : 0,
        rateApplied: Number(rateToAoa.toFixed(4)),
        feePctApplied: breakdown.feePct,
        feeAoa: Number((breakdown.feeAmount * rateToAoa).toFixed(2)),
        feeUsdt: targetWallet === 'USDT' ? breakdown.feeAmount : 0,
        totalCharged: breakdown.totalToPay,
        netAmount: breakdown.finalCredited,
        proofNote: (
          proofNote ||
          (cardLast4 ? `${cardBrandLabel || method.toUpperCase()} •••• ${cardLast4} (validado no navegador; sem armazenamento)` : '')
        ).slice(0, 300),
        ...(proofUrl ? { proofUrl: proofUrl.trim().slice(0, 600) } : {}),
        status: 'pending',
        idempotencyKey: makeSafeId('idem'),
        notes: isBankOrSepa
          ? 'Aguarda confirmação bancária/SEPA real ou validação pela equipa financeira.'
          : 'Pedido registado como pendente. Aguarda confirmação real do gateway de pagamento com 3D Secure.',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      try {
        await runTransaction(db, async (trx) => {
          const ledgerRef = doc(db, 'ledgerEntries', record.idempotencyKey);
          const ledgerSnap = await trx.get(ledgerRef);
          if (ledgerSnap.exists()) throw new Error('Operação duplicada (idempotência).');

          const userRef = doc(db, 'users', user.uid);
          const snap = await trx.get(userRef);
          if (!snap.exists()) throw new Error('Perfil não encontrado.');
          const cur = snap.data() as UserProfile;
          const walletPatch = buildWalletUpdate(cur, targetWallet, 0, breakdown.finalCredited);

          trx.set(doc(db, 'transactions', txId), record);
          trx.set(ledgerRef, {
            id: record.idempotencyKey,
            operationId: txId,
            entryType: 'deposit',
            debitAccount: `external:gateway:${method}`,
            creditAccount: `customer:${user.uid}:reserved:${targetWallet}`,
            asset: targetWallet,
            amount: breakdown.finalCredited,
            environment,
            reference,
            ownerId: user.uid,
            description: `Reserva de depósito ${breakdown.finalCredited} ${targetWallet} via ${method}`,
            actorUid: user.uid,
            actorEmail: (user.email || profile.email).slice(0, 160),
            createdAt: serverTimestamp(),
          });
          trx.update(userRef, {
            ...walletPatch,
            updatedAt: serverTimestamp(),
          });
        });

        await createNotification(
          user.uid,
          'Pedido de fundos registado',
          `${reference} — ${breakdown.finalCredited} ${targetWallet} (taxa ${breakdown.feePct}%: ${breakdown.feeAmount} ${targetWallet}).`,
          'deposit',
        );
        await writeAuditLog(
          'CREATE_DEPOSIT',
          `transactions/${txId}`,
          `${method} ${breakdown.purchaseAmount} ${targetWallet} (total ${breakdown.totalToPay}, fee ${breakdown.feePct}%)`,
        );
        pushToast({
          type: 'info',
          title: 'Pedido pendente de confirmação',
          description: `Total: ${breakdown.totalToPay} ${targetWallet} (inclui taxa de serviço ${breakdown.feePct}%).`,
        });
        return record;
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `transactions/${txId}`);
      }
    },
    [user, profile, environment, exchangeConfig, createNotification, writeAuditLog, pushToast],
  );

  // --- Register Crypto On-Chain Deposit Intent (resolves from platformWallets, blockchainWallets, and networks) ---
  const registerCryptoDepositIntent = useCallback(
    async ({
      asset,
      networkCode,
      expectedAmount,
      proofNote,
    }: {
      asset: CryptoCode;
      networkCode: string;
      expectedAmount: number;
      proofNote?: string;
    }): Promise<TransactionRecord | null> => {
      if (!user || !profile) return null;
      const rawCode = networkCode.trim();
      const normalizedCode = rawCode.toUpperCase() === 'SOLANA' ? 'SPL' : rawCode.toUpperCase();
      const bw = blockchainWallets.find(
        (w) =>
          w.asset === asset &&
          (w.networkCode.toUpperCase() === normalizedCode || w.networkCode.toUpperCase() === rawCode.toUpperCase()) &&
          w.enabled &&
          w.depositAddress,
      );
      const net = networks.find(
        (n) => (n.code.toUpperCase() === normalizedCode || n.code.toUpperCase() === rawCode.toUpperCase()) && n.enabled,
      );
      const platformAddr =
        normalizedCode === 'TRC20'
          ? platformWallets.trc20Address || platformWallets.cryptoAddresses?.TRC20 || ''
          : normalizedCode === 'BEP20'
          ? platformWallets.bep20Address || platformWallets.cryptoAddresses?.BEP20 || ''
          : normalizedCode === 'ERC20'
          ? platformWallets.erc20Address || platformWallets.cryptoAddresses?.ERC20 || ''
          : normalizedCode === 'SPL'
          ? platformWallets.solanaAddress || platformWallets.cryptoAddresses?.Solana || ''
          : '';
      const resolvedAddress = (bw?.depositAddress || platformAddr || net?.depositAddress || '').trim();
      if (!bw && !net && !platformAddr) {
        pushToast({ type: 'error', title: 'Rede não disponível.' });
        return null;
      }
      if (!expectedAmount || !Number.isFinite(expectedAmount) || expectedAmount <= 0) {
        pushToast({ type: 'error', title: 'Introduz um montante válido.' });
        return null;
      }
      const cleanProof = (proofNote || '').trim();
      if (cleanProof.length >= 16) {
        const dupLocal = transactions.some(
          (t) =>
            t.method.startsWith('crypto_') &&
            (t.txid === cleanProof || (t.proofNote && t.proofNote.includes(cleanProof))),
        );
        if (dupLocal) {
          pushToast({
            type: 'warning',
            title: 'TXID já submetido',
            description: 'Este hash de transação já existe no teu histórico e foi bloqueado contra duplicação.',
          });
          return null;
        }
      }
      const txId = makeSafeId('cdep');
      const reference = makePaymentReference(`DEP-${asset}`);
      const digits = walletDecimals(asset);
      const safeAmt = Number(expectedAmount.toFixed(digits));

      const record: TransactionRecord = {
        id: txId,
        ownerId: user.uid,
        ownerName: profile.fullName,
        ownerEmail: profile.email,
        environment,
        type: 'deposit',
        method: `crypto_${normalizedCode.toLowerCase()}`,
        reference,
        fromCurrency: asset,
        toCurrency: asset,
        amountFrom: safeAmt,
        amountTo: safeAmt,
        amountAoa: 0,
        amountUsdt: asset === 'USDT' ? safeAmt : 0,
        grossUsdt: asset === 'USDT' ? safeAmt : 0,
        rateApplied: getCryptoPriceInFiat(asset, 'USD', exchangeConfig, 'buy'),
        feePctApplied: 0,
        feeAoa: 0,
        feeUsdt: 0,
        totalCharged: safeAmt,
        netAmount: safeAmt,
        networkCode: normalizedCode,
        destinationAddress: resolvedAddress,
        txid: cleanProof.length >= 24 ? cleanProof.slice(0, 128) : '',
        proofNote: (cleanProof || 'Aguarda confirmação na rede blockchain.').slice(0, 300),
        status: 'pending',
        idempotencyKey: makeSafeId('idem'),
        notes: resolvedAddress
          ? `Depósito ${asset} via ${normalizedCode}. Saldo creditado após confirmação.`
          : `Depósito ${asset} (${normalizedCode}) registado para validação administrativa.`,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      try {
        await runTransaction(db, async (trx) => {
          const ledgerRef = doc(db, 'ledgerEntries', record.idempotencyKey);
          if ((await trx.get(ledgerRef)).exists()) {
            throw new Error('Operação duplicada (idempotência).');
          }
          const userRef = doc(db, 'users', user.uid);
          const snap = await trx.get(userRef);
          if (!snap.exists()) throw new Error('Perfil não encontrado.');
          const cur = snap.data() as UserProfile;
          const walletPatch = buildWalletUpdate(cur, asset, 0, safeAmt);
          trx.set(doc(db, 'transactions', txId), record);
          trx.set(ledgerRef, {
            id: record.idempotencyKey,
            operationId: txId,
            entryType: 'deposit',
            debitAccount: `external:onchain:${normalizedCode}`,
            creditAccount: `customer:${user.uid}:reserved:${asset}`,
            asset,
            amount: safeAmt,
            environment,
            reference,
            ownerId: user.uid,
            description: `Reserva de depósito cripto ${safeAmt} ${asset} (${normalizedCode})`.slice(0, 300),
            actorUid: user.uid,
            actorEmail: (user.email || profile.email).slice(0, 160),
            createdAt: serverTimestamp(),
          });
          trx.update(userRef, {
            ...walletPatch,
            updatedAt: serverTimestamp(),
          });
        });

        await createNotification(
          user.uid,
          `Depósito ${asset} (${normalizedCode}) registado`,
          `${reference} — ${safeAmt} ${asset} em aguardo de confirmação.`,
          'deposit',
        );
        await writeAuditLog('CREATE_CRYPTO_DEPOSIT', `transactions/${txId}`, `${safeAmt} ${asset} (${normalizedCode})`);
        pushToast({
          type: 'info',
          title: 'Depósito cripto registado',
          description: `Ref. ${reference} — pendente de confirmação.`,
        });
        return record;
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Erro ao registar depósito cripto.';
        pushToast({ type: 'error', title: 'Falha no depósito cripto', description: msg });
        handleFirestoreError(error, OperationType.WRITE, `transactions/${txId}`);
      }
    },
    [user, profile, blockchainWallets, platformWallets, networks, transactions, environment, exchangeConfig, createNotification, writeAuditLog, pushToast],
  );

  // --- Buy Crypto (Fixed 3% purchase fee, NO double charging, mandatory limits, ALWAYS pending until real confirmation) ---
  const buyCryptoOrder = useCallback(
    async ({
      fiatCode,
      fiatAmount,
      cryptoCode,
      method,
      bankSubMethod,
      lockedUnitPrice,
      cardLast4,
      cardBrandLabel,
      proofNote,
    }: {
      fiatCode: string;
      fiatAmount: number;
      cryptoCode: CryptoCode;
      method: PaymentMethod;
      bankSubMethod?: BankSubMethod;
      lockedUnitPrice: number;
      cardLast4?: string;
      cardBrandLabel?: string;
      proofNote?: string;
    }): Promise<TransactionRecord | null> => {
      if (!user || !profile) return null;
      if (!exchangeConfig.isActive) {
        pushToast({ type: 'warning', title: 'Operações temporariamente pausadas.' });
        return null;
      }
      if (method === 'apple_pay') {
        pushToast({ type: 'warning', title: 'Apple Pay pendente de integração com prestador real.' });
        return null;
      }
      const fiat = findCurrency(fiatCode);
      const limits = getPurchaseLimits(fiat.code, exchangeConfig);
      if (fiatAmount < limits.min || fiatAmount > limits.max) {
        pushToast({
          type: 'error',
          title: `Limites para ${fiat.code}`,
          description: `Permitido entre ${limits.label} por operação.`,
        });
        return null;
      }
      if (lockedUnitPrice <= 0) {
        pushToast({ type: 'error', title: 'Cotação inválida.' });
        return null;
      }

      // Single uniform 3% purchase fee (never double charged!)
      const feePct = exchangeConfig.feePurchasePct ?? 3;
      const breakdown = calculatePurchaseBreakdown(fiatAmount, feePct, 2);
      const cryptoDigits = walletDecimals(cryptoCode);
      const cryptoToReceive = Number((breakdown.purchaseAmount / lockedUnitPrice).toFixed(cryptoDigits));
      const aoaPerFiat = fiat.code === 'AOA' ? 1 : findCurrency('AOA').refPerUsd / (fiat.refPerUsd || 1);

      const txId = makeSafeId('buy');
      const reference = makePaymentReference('BUY');

      const record: TransactionRecord = {
        id: txId,
        ownerId: user.uid,
        ownerName: profile.fullName,
        ownerEmail: profile.email,
        environment,
        type: 'buy_crypto',
        method: bankSubMethod === 'sepa' ? 'sepa' : method,
        reference,
        fromCurrency: fiat.code,
        toCurrency: cryptoCode,
        amountFrom: breakdown.purchaseAmount,
        amountTo: cryptoToReceive,
        amountAoa: Number((breakdown.purchaseAmount * aoaPerFiat).toFixed(2)),
        amountUsdt: cryptoCode === 'USDT' ? cryptoToReceive : Number((breakdown.purchaseAmount / (fiat.refPerUsd || 1)).toFixed(2)),
        grossUsdt: cryptoToReceive,
        rateApplied: lockedUnitPrice,
        feePctApplied: breakdown.feePct,
        feeAoa: Number((breakdown.feeAmount * aoaPerFiat).toFixed(2)),
        feeUsdt: Number(((breakdown.feeAmount / lockedUnitPrice)).toFixed(cryptoDigits)),
        totalCharged: breakdown.totalToPay,
        netAmount: cryptoToReceive,
        proofNote: (
          proofNote ||
          (cardLast4 ? `${cardBrandLabel || method.toUpperCase()} •••• ${cardLast4} (sem armazenamento de dados)` : '')
        ).slice(0, 300),
        status: 'pending',
        idempotencyKey: makeSafeId('idem'),
        notes: `Ordem de compra pendente (${breakdown.purchaseAmount} ${fiat.code} + taxa ${breakdown.feePct}% = ${breakdown.totalToPay} ${fiat.code} → ${cryptoToReceive} ${cryptoCode}).`,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      try {
        await runTransaction(db, async (trx) => {
          const ledgerRef = doc(db, 'ledgerEntries', record.idempotencyKey);
          const ledgerSnap = await trx.get(ledgerRef);
          if (ledgerSnap.exists()) throw new Error('Operação duplicada (idempotência).');

          const userRef = doc(db, 'users', user.uid);
          const snap = await trx.get(userRef);
          if (!snap.exists()) throw new Error('Perfil não encontrado.');
          const cur = snap.data() as UserProfile;
          const walletPatch = buildWalletUpdate(cur, cryptoCode, 0, cryptoToReceive);

          trx.set(doc(db, 'transactions', txId), record);
          trx.set(ledgerRef, {
            id: record.idempotencyKey,
            operationId: txId,
            entryType: 'buy',
            debitAccount: `external:fiat:${fiat.code}`,
            creditAccount: `customer:${user.uid}:reserved:${cryptoCode}`,
            asset: cryptoCode,
            amount: cryptoToReceive,
            environment,
            reference,
            ownerId: user.uid,
            description: `Ordem de compra ${cryptoToReceive} ${cryptoCode} (${breakdown.totalToPay} ${fiat.code})`,
            actorUid: user.uid,
            actorEmail: (user.email || profile.email).slice(0, 160),
            createdAt: serverTimestamp(),
          });
          trx.update(userRef, {
            ...walletPatch,
            updatedAt: serverTimestamp(),
          });
        });

        await createNotification(
          user.uid,
          `Ordem de compra ${cryptoCode} pendente`,
          `${reference} — Total ${breakdown.totalToPay} ${fiat.code} → ${cryptoToReceive} ${cryptoCode}.`,
          'conversion',
        );
        await writeAuditLog(
          'BUY_CRYPTO',
          `transactions/${txId}`,
          `${breakdown.purchaseAmount} ${fiat.code} (fee ${breakdown.feePct}%) -> ${cryptoToReceive} ${cryptoCode}`,
        );
        pushToast({
          type: 'info',
          title: 'Ordem registada para confirmação',
          description: `Ref. ${reference} — Total a pagar: ${breakdown.totalToPay} ${fiat.code}.`,
        });
        return record;
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `transactions/${txId}`);
      }
    },
    [user, profile, exchangeConfig, environment, createNotification, writeAuditLog, pushToast],
  );

  // --- Sell Crypto -> Fiat Wallet (3% purchase fee NOT applied to sell!) ---
  const sellCryptoOrder = useCallback(
    async ({
      cryptoCode,
      cryptoAmount,
      fiatCode,
      lockedUnitPrice,
    }: {
      cryptoCode: CryptoCode;
      cryptoAmount: number;
      fiatCode: WalletCurrency;
      lockedUnitPrice: number;
    }): Promise<TransactionRecord | null> => {
      if (!user || !profile) return null;
      if (environment === 'production') {
        pushToast({
          type: 'warning',
          title: 'Modo Produção em preparação',
          description: 'Vendas reais exigem liquidação cripto e liquidez fiduciária contratada.',
        });
        return null;
      }
      const upperFiat = fiatCode.toUpperCase();
      // Sell uses only conversionFeePct (NOT the 3% purchase fee!)
      const feePct = exchangeConfig.conversionFeePct;
      const grossFiat = cryptoAmount * lockedUnitPrice;
      const netFiat = Number((grossFiat * (1 - feePct / 100)).toFixed(2));
      const txId = makeSafeId('sell');
      const reference = makePaymentReference('SELL');
      const aoaPerFiat = upperFiat === 'AOA' ? 1 : findCurrency('AOA').refPerUsd / (findCurrency(upperFiat).refPerUsd || 1);

      const record: TransactionRecord = {
        id: txId,
        ownerId: user.uid,
        ownerName: profile.fullName,
        ownerEmail: profile.email,
        environment: 'demo',
        type: 'sell_crypto',
        method: `wallet_${cryptoCode.toLowerCase()}`,
        reference,
        fromCurrency: cryptoCode,
        toCurrency: upperFiat,
        amountFrom: cryptoAmount,
        amountTo: netFiat,
        amountAoa: Number((netFiat * aoaPerFiat).toFixed(2)),
        amountUsdt: cryptoCode === 'USDT' ? cryptoAmount : 0,
        grossUsdt: cryptoAmount,
        rateApplied: lockedUnitPrice,
        feePctApplied: feePct,
        feeAoa: Number(((grossFiat - netFiat) * aoaPerFiat).toFixed(2)),
        feeUsdt: Number(((cryptoAmount * feePct) / 100).toFixed(cryptoCode === 'ETH' ? 6 : 2)),
        netAmount: netFiat,
        status: 'completed',
        idempotencyKey: makeSafeId('idem'),
        notes: `Venda ${cryptoCode} → ${netFiat} ${upperFiat} (taxa de compra 3% não aplicada).`,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      try {
        await runTransaction(db, async (trx) => {
          const ledgerRef = doc(db, 'ledgerEntries', record.idempotencyKey);
          const ledgerSnap = await trx.get(ledgerRef);
          if (ledgerSnap.exists()) throw new Error('Operação duplicada (idempotência).');

          const userRef = doc(db, 'users', user.uid);
          const snap = await trx.get(userRef);
          if (!snap.exists()) throw new Error('Perfil não encontrado.');
          const cur = snap.data() as UserProfile;
          const availSrc = getWalletBalance(cur, cryptoCode);
          if (availSrc < cryptoAmount) {
            throw new Error(`Saldo ${cryptoCode} insuficiente.`);
          }
          const srcPatch = buildWalletUpdate(cur, cryptoCode, -cryptoAmount, 0);
          const mergedAfterSrc = { ...cur, ...srcPatch } as UserProfile;
          const dstPatch = buildWalletUpdate(mergedAfterSrc, upperFiat, netFiat, 0);

          trx.update(userRef, {
            ...srcPatch,
            ...dstPatch,
            updatedAt: serverTimestamp(),
          });
          trx.set(doc(db, 'transactions', txId), record);
          trx.set(ledgerRef, {
            id: record.idempotencyKey,
            operationId: txId,
            entryType: 'sell',
            debitAccount: `customer:${user.uid}:available:${cryptoCode}`,
            creditAccount: `customer:${user.uid}:available:${upperFiat}`,
            asset: cryptoCode,
            amount: cryptoAmount,
            environment,
            reference,
            ownerId: user.uid,
            description: `Venda ${cryptoAmount} ${cryptoCode} → ${netFiat.toFixed(2)} ${upperFiat}`,
            actorUid: user.uid,
            actorEmail: (user.email || profile.email).slice(0, 160),
            createdAt: serverTimestamp(),
          });
        });

        await createNotification(
          user.uid,
          'Venda concluída (Demo)',
          `${cryptoAmount} ${cryptoCode} vendidos por ${netFiat.toFixed(2)} ${upperFiat}.`,
          'conversion',
        );
        await writeAuditLog('SELL_CRYPTO', `transactions/${txId}`, `${cryptoAmount} ${cryptoCode} -> ${netFiat} ${upperFiat}`);
        pushToast({ type: 'success', title: 'Venda concluída (Demo)', description: `+${netFiat.toFixed(2)} ${upperFiat}.` });
        return record;
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Erro na venda.';
        if (msg.includes('insuficiente')) {
          pushToast({ type: 'error', title: 'Saldo insuficiente', description: msg });
          return null;
        }
        handleFirestoreError(error, OperationType.WRITE, `transactions/${txId}`);
      }
    },
    [user, profile, environment, exchangeConfig.conversionFeePct, createNotification, writeAuditLog, pushToast],
  );

  // --- Independent Multi-Asset Converter (ALL ISO 4217 + Crypto) ---
  const executeUniversalConvert = useCallback(
    async ({
      fromCurrency,
      toCurrency,
      amountFrom,
      lockedRate,
    }: {
      fromCurrency: WalletCurrency;
      toCurrency: WalletCurrency;
      amountFrom: number;
      lockedRate: number;
    }): Promise<TransactionRecord | null> => {
      const from = fromCurrency.toUpperCase();
      const to = toCurrency.toUpperCase();
      if (!user || !profile || from === to) return null;
      if (environment === 'production') {
        pushToast({ type: 'warning', title: 'Conversão real indisponível em Produção sem liquidez ativa.' });
        return null;
      }
      const feePct = exchangeConfig.conversionFeePct;
      const toDigits = to === 'ETH' ? 6 : 2;
      const fromDigits = from === 'ETH' ? 6 : 2;
      const grossTo = amountFrom * lockedRate;
      const netTo = Number((grossTo * (1 - feePct / 100)).toFixed(toDigits));

      const txId = makeSafeId('cv');
      const reference = makePaymentReference('CNV');
      const record: TransactionRecord = {
        id: txId,
        ownerId: user.uid,
        ownerName: profile.fullName,
        ownerEmail: profile.email,
        environment: 'demo',
        type: 'conversion',
        method: `${from}_${to}`,
        reference,
        fromCurrency: from,
        toCurrency: to,
        amountFrom,
        amountTo: netTo,
        amountAoa: from === 'AOA' ? amountFrom : to === 'AOA' ? netTo : 0,
        amountUsdt: to === 'USDT' ? netTo : from === 'USDT' ? amountFrom : 0,
        grossUsdt: Number(grossTo.toFixed(toDigits)),
        rateApplied: lockedRate,
        feePctApplied: feePct,
        feeAoa: 0,
        feeUsdt: Number(((amountFrom * feePct) / 100).toFixed(fromDigits)),
        netAmount: netTo,
        status: 'completed',
        idempotencyKey: makeSafeId('idem'),
        notes: `Conversão ${from} → ${to} (Demo).`,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      try {
        await runTransaction(db, async (trx) => {
          const ledgerRef = doc(db, 'ledgerEntries', record.idempotencyKey);
          const ledgerSnap = await trx.get(ledgerRef);
          if (ledgerSnap.exists()) throw new Error('Operação duplicada (idempotência).');

          const userRef = doc(db, 'users', user.uid);
          const snap = await trx.get(userRef);
          if (!snap.exists()) throw new Error('Perfil não encontrado.');
          const cur = snap.data() as UserProfile;
          const availSrc = getWalletBalance(cur, from);
          if (availSrc < amountFrom) throw new Error(`Saldo ${from} insuficiente.`);

          const srcPatch = buildWalletUpdate(cur, from, -amountFrom, 0);
          const mergedAfterSrc = { ...cur, ...srcPatch } as UserProfile;
          const dstPatch = buildWalletUpdate(mergedAfterSrc, to, netTo, 0);

          trx.update(userRef, {
            ...srcPatch,
            ...dstPatch,
            updatedAt: serverTimestamp(),
          });
          trx.set(doc(db, 'transactions', txId), record);
          trx.set(ledgerRef, {
            id: record.idempotencyKey,
            operationId: txId,
            entryType: 'conversion',
            debitAccount: `customer:${user.uid}:available:${from}`,
            creditAccount: `customer:${user.uid}:available:${to}`,
            asset: from,
            amount: amountFrom,
            environment: 'demo',
            reference,
            ownerId: user.uid,
            description: `Conversão ${amountFrom} ${from} → ${netTo} ${to}`,
            actorUid: user.uid,
            actorEmail: (user.email || profile.email).slice(0, 160),
            createdAt: serverTimestamp(),
          });
        });

        await createNotification(
          user.uid,
          'Conversão concluída (Demo)',
          `${amountFrom} ${from} → ${netTo} ${to}.`,
          'conversion',
        );
        pushToast({ type: 'success', title: 'Conversão efetuada (Demo)', description: `+${netTo} ${to}.` });
        return record;
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Erro ao converter.';
        if (msg.includes('insuficiente')) {
          pushToast({ type: 'error', title: 'Saldo insuficiente', description: msg });
          return null;
        }
        handleFirestoreError(error, OperationType.WRITE, `transactions/${txId}`);
      }
    },
    [user, profile, environment, exchangeConfig.conversionFeePct, createNotification, pushToast],
  );

  // --- Crypto Withdrawals (USDT / USDC / ETH independently) ---
  const sendCryptoWithdrawal = useCallback(
    async ({
      asset,
      provider,
      networkCode,
      address,
      amount,
    }: {
      asset: CryptoCode;
      provider: WalletProvider;
      networkCode: string;
      address: string;
      amount: number;
    }): Promise<TransactionRecord | null> => {
      if (!user || !profile) return null;
      if (profile.accountFrozen === true) {
        pushToast({
          type: 'error',
          title: 'Conta congelada por segurança',
          description: 'Levantamentos estão bloqueados. Contacte o Suporte IA ou Humano.',
        });
        return null;
      }

      if (asset === 'USDT') {
        const min = exchangeConfig.minWithdrawUsdt ?? 8;
        const max = exchangeConfig.maxWithdrawUsdt ?? 15000;
        if (amount < min || amount > max) {
          pushToast({ type: 'error', title: 'Limites USDT', description: `Permitido entre ${min} e ${max.toLocaleString('pt-PT')} USDT por operação.` });
          return null;
        }
      } else if (asset === 'USDC') {
        const min = exchangeConfig.minWithdrawUsdc ?? 8;
        const max = exchangeConfig.maxWithdrawUsdc ?? 15000;
        if (amount < min || amount > max) {
          pushToast({ type: 'error', title: 'Limites USDC', description: `Permitido entre ${min} e ${max.toLocaleString('pt-PT')} USDC por operação.` });
          return null;
        }
      } else if (amount <= 0) {
        pushToast({ type: 'error', title: `Montante ${asset} inválido.` });
        return null;
      }

      const providerDef = WALLET_PROVIDERS.find((p) => p.id === provider);
      if (!providerDef || !providerDef.networks.includes(networkCode)) {
        pushToast({ type: 'error', title: `Rede ${networkCode} incompatível com ${provider}.` });
        return null;
      }

      const net = networks.find((n) => n.code === networkCode && n.enabled);
      if (!net) {
        pushToast({ type: 'error', title: 'Rede temporariamente desativada.' });
        return null;
      }
      if (net.supportedAssets && !net.supportedAssets.includes(asset)) {
        pushToast({ type: 'error', title: `${asset} não suportado na rede ${networkCode}.` });
        return null;
      }

      const check = validateCryptoAddress(address, networkCode);
      if (!check.valid) {
        pushToast({ type: 'error', title: 'Endereço inválido', description: check.message });
        return null;
      }

      // Antifraud & sanctions blocklist check
      const isBlockedAddr = blockedAddresses.some(
        (b) => b.address.trim().toLowerCase() === address.trim().toLowerCase(),
      );
      if (isBlockedAddr) {
        pushToast({
          type: 'error',
          title: 'Endereço bloqueado',
          description: 'Este endereço de destino consta na lista antifraude / bloqueada pela equipa de segurança.',
        });
        return null;
      }

      const bwMatch = blockchainWallets.find((w) => w.asset === asset && w.networkCode === networkCode);
      const upperNet = networkCode.toUpperCase();
      const configuredNetFee =
        upperNet === 'TRC20'
          ? platformFees.withdrawFeeTrc20
          : upperNet === 'BEP20'
          ? platformFees.withdrawFeeBep20
          : upperNet === 'ERC20'
          ? platformFees.withdrawFeeErc20
          : upperNet === 'SPL' || upperNet === 'SOLANA'
          ? platformFees.withdrawFeeSolana
          : undefined;
      const fee =
        configuredNetFee !== undefined && Number.isFinite(configuredNetFee) && configuredNetFee >= 0 && (asset === 'USDT' || asset === 'USDC')
          ? configuredNetFee
          : bwMatch?.networkFee !== undefined
          ? bwMatch.networkFee
          : asset === 'USDT'
          ? net.feeUsdt
          : asset === 'USDC'
          ? (net.feeUsdc ?? net.feeUsdt)
          : asset === 'ETH'
          ? (net.feeEth ?? 0.0005)
          : asset === 'BTC'
          ? 0.00015
          : asset === 'SOL'
          ? 0.01
          : asset === 'BNB'
          ? 0.0008
          : asset === 'TRX'
          ? 1.0
          : 0.25;
      if (amount <= fee) {
        pushToast({ type: 'error', title: `Montante deve superar a taxa de rede (${fee} ${asset}).` });
        return null;
      }

      const approxUsd = amount * getCryptoUsdPrice(asset, exchangeConfig);
      const highRisk = approxUsd >= 5000;

      const digits = walletDecimals(asset);
      const netOut = Number((amount - fee).toFixed(digits));
      const txId = makeSafeId('wd');
      const reference = makePaymentReference(asset);
      const txType = `withdrawal_${asset.toLowerCase()}` as TransactionType;

      const record: TransactionRecord = {
        id: txId,
        ownerId: user.uid,
        ownerName: profile.fullName,
        ownerEmail: profile.email,
        environment,
        type: txType,
        method: networkCode,
        reference,
        fromCurrency: asset,
        toCurrency: asset,
        amountFrom: amount,
        amountTo: netOut,
        amountAoa: 0,
        amountUsdt: asset === 'USDT' ? amount : 0,
        grossUsdt: amount,
        rateApplied: getCryptoPriceInFiat(asset, 'USD', exchangeConfig, 'sell'),
        feeAoa: 0,
        feeUsdt: fee,
        netAmount: netOut,
        networkCode,
        walletProvider: provider,
        destinationAddress: address.trim(),
        txid: '',
        status: highRisk ? 'under_review' : 'pending',
        idempotencyKey: makeSafeId('idem'),
        notes: highRisk
          ? 'Risco elevado (≥ 5.000 USD eq.): exige aprovação adicional antes de transmissão.'
          : 'Aguarda autorização e envio real via fornecedor de custódia.',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      try {
        await runTransaction(db, async (trx) => {
          const userRef = doc(db, 'users', user.uid);
          const snap = await trx.get(userRef);
          if (!snap.exists()) throw new Error('Perfil não encontrado.');
          const cur = snap.data() as UserProfile;
          const curAvail = getWalletBalance(cur, asset);
          if (curAvail < amount) throw new Error(`Saldo ${asset} insuficiente.`);

          const patch = buildWalletUpdate(cur, asset, -amount, amount);
          trx.update(userRef, {
            ...patch,
            updatedAt: serverTimestamp(),
          });
          trx.set(doc(db, 'transactions', txId), record);

          // Immutable double-entry ledger reservation lines
          const ldgMainId = makeSafeId('ldg');
          trx.set(doc(db, 'ledgerEntries', ldgMainId), {
            id: ldgMainId,
            operationId: txId,
            entryType: 'withdrawal',
            debitAccount: `customer:${user.uid}:available:${asset}`,
            creditAccount: `customer:${user.uid}:reserved:${asset}`,
            asset,
            amount: netOut,
            environment,
            reference,
            ownerId: user.uid,
            description: `Reserva de levantamento ${netOut} ${asset} (${networkCode})`,
            actorUid: user.uid,
            actorEmail: (user.email || profile.email).slice(0, 160),
            createdAt: serverTimestamp(),
          });
          if (fee > 0) {
            const ldgFeeId = makeSafeId('ldgf');
            trx.set(doc(db, 'ledgerEntries', ldgFeeId), {
              id: ldgFeeId,
              operationId: txId,
              entryType: 'network_fee',
              debitAccount: `customer:${user.uid}:available:${asset}`,
              creditAccount: `platform:network_fee_reserve:${asset}`,
              asset,
              amount: fee,
              environment,
              reference,
              ownerId: user.uid,
              description: `Reserva taxa de rede ${fee} ${asset} (${networkCode})`,
              actorUid: user.uid,
              actorEmail: (user.email || profile.email).slice(0, 160),
              createdAt: serverTimestamp(),
            });
          }
        });

        await createNotification(
          user.uid,
          highRisk ? `Levantamento ${asset} em análise` : `Levantamento ${asset} solicitado`,
          `${netOut} ${asset} via ${networkCode} (${provider}) — ${highRisk ? 'requer aprovação adicional.' : 'pendente de processamento.'}`,
          'withdrawal',
        );
        await writeAuditLog('WITHDRAW_CRYPTO', `transactions/${txId}`, `${amount} ${asset} via ${networkCode} risk=${highRisk ? 'high' : 'normal'}`);
        pushToast({
          type: highRisk ? 'warning' : 'info',
          title: highRisk ? 'Pedido em análise adicional' : `Pedido ${asset} registado`,
          description: `Ref. ${reference} — registado no Ledger e pendente de custódia.`,
        });
        return record;
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Erro no levantamento.';
        if (msg.includes('insuficiente')) {
          pushToast({ type: 'error', title: 'Saldo insuficiente', description: msg });
          return null;
        }
        handleFirestoreError(error, OperationType.WRITE, `transactions/${txId}`);
      }
    },
    [user, profile, networks, blockchainWallets, blockedAddresses, platformFees, environment, exchangeConfig, createNotification, writeAuditLog, pushToast],
  );

  // --- EUR SEPA Withdrawal (8 to 15.000 EUR) ---
  const requestEurSepaWithdrawal = useCallback(
    async ({
      beneficiaryName,
      iban,
      bankName,
      country,
      amountEur,
    }: {
      beneficiaryName: string;
      iban: string;
      bankName: string;
      country: string;
      amountEur: number;
    }): Promise<TransactionRecord | null> => {
      if (!user || !profile) return null;
      if (profile.accountFrozen === true) {
        pushToast({
          type: 'error',
          title: 'Conta congelada por segurança',
          description: 'Levantamentos SEPA estão bloqueados. Contacte o Suporte IA ou Humano.',
        });
        return null;
      }
      const min = exchangeConfig.minWithdrawEur ?? 8;
      const max = exchangeConfig.maxWithdrawEur ?? 15000;
      if (amountEur < min || amountEur > max) {
        pushToast({ type: 'error', title: 'Limites EUR (SEPA)', description: `Permitido entre ${min} EUR e ${max.toLocaleString('pt-PT')} EUR por operação.` });
        return null;
      }
      if (!validateIbanFormat(iban)) {
        pushToast({ type: 'error', title: 'IBAN inválido', description: 'Introduz um IBAN europeu/SEPA válido (ex.: PT50...).' });
        return null;
      }

      const feePct =
        typeof platformFees.withdrawFeeFiatPercent === 'number' && Number.isFinite(platformFees.withdrawFeeFiatPercent) && platformFees.withdrawFeeFiatPercent >= 0
          ? platformFees.withdrawFeeFiatPercent
          : exchangeConfig.feeSepaPct ?? 0.5;
      const feeEur = Number(((amountEur * feePct) / 100).toFixed(2));
      const netEur = Number((amountEur - feeEur).toFixed(2));
      const txId = makeSafeId('sepa');
      const reference = makePaymentReference('SEPA');

      const record: TransactionRecord = {
        id: txId,
        ownerId: user.uid,
        ownerName: profile.fullName,
        ownerEmail: profile.email,
        environment,
        type: 'withdrawal_eur',
        method: 'sepa',
        reference,
        fromCurrency: 'EUR',
        toCurrency: 'EUR',
        amountFrom: amountEur,
        amountTo: netEur,
        amountAoa: Number((amountEur * (findCurrency('AOA').refPerUsd / findCurrency('EUR').refPerUsd)).toFixed(2)),
        amountUsdt: 0,
        grossUsdt: 0,
        rateApplied: 1,
        feeAoa: 0,
        feeUsdt: feeEur,
        netAmount: netEur,
        beneficiaryName: beneficiaryName.trim().slice(0, 120),
        iban: iban.replace(/\s+/g, '').toUpperCase().slice(0, 64),
        bankName: bankName.trim().slice(0, 120),
        country: country.trim().slice(0, 80),
        status: 'pending',
        idempotencyKey: makeSafeId('idem'),
        notes:
          environment === 'production'
            ? 'Aguarda liquidação bancária SEPA real pelo prestador.'
            : 'Levantamento SEPA em análise (Modo Demonstração — nunca concluído sem confirmação).',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      try {
        await runTransaction(db, async (trx) => {
          const ledgerRef = doc(db, 'ledgerEntries', record.idempotencyKey);
          const ledgerSnap = await trx.get(ledgerRef);
          if (ledgerSnap.exists()) throw new Error('Operação duplicada (idempotência).');

          const userRef = doc(db, 'users', user.uid);
          const snap = await trx.get(userRef);
          if (!snap.exists()) throw new Error('Perfil não encontrado.');
          const cur = snap.data() as UserProfile;
          const availEur = Number(cur.balanceEur ?? 0);
          if (availEur < amountEur) throw new Error('Saldo em EUR insuficiente.');

          trx.update(userRef, {
            balanceEur: Number((availEur - amountEur).toFixed(2)),
            reservedEur: Number((Number(cur.reservedEur ?? 0) + amountEur).toFixed(2)),
            updatedAt: serverTimestamp(),
          });
          trx.set(doc(db, 'transactions', txId), record);
          trx.set(ledgerRef, {
            id: record.idempotencyKey,
            operationId: txId,
            entryType: 'withdrawal',
            debitAccount: `customer:${user.uid}:available:EUR`,
            creditAccount: `customer:${user.uid}:reserved:EUR`,
            asset: 'EUR',
            amount: amountEur,
            environment,
            reference,
            ownerId: user.uid,
            description: `Reserva levantamento SEPA ${netEur.toFixed(2)} EUR (${iban.slice(0, 10)}...)`,
            actorUid: user.uid,
            actorEmail: (user.email || profile.email).slice(0, 160),
            createdAt: serverTimestamp(),
          });
        });

        await createNotification(
          user.uid,
          'Levantamento EUR (SEPA) solicitado',
          `${reference} — ${netEur.toFixed(2)} EUR líquidos para ${beneficiaryName}.`,
          'withdrawal',
        );
        await writeAuditLog('WITHDRAW_EUR_SEPA', `transactions/${txId}`, `${amountEur} EUR`);
        pushToast({ type: 'success', title: 'Pedido SEPA registado', description: `Referência ${reference}.` });
        return record;
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Erro SEPA.';
        if (msg.includes('insuficiente')) {
          pushToast({ type: 'error', title: 'Saldo EUR insuficiente', description: msg });
          return null;
        }
        handleFirestoreError(error, OperationType.WRITE, `transactions/${txId}`);
      }
    },
    [user, profile, platformFees, environment, exchangeConfig, createNotification, writeAuditLog, pushToast],
  );

  // --- Digital Card actions (never generates fake real-issuer numbers without admin authorization) ---
  const updateCardAction = useCallback(
    async (action: 'freeze' | 'unfreeze' | 'request_issuance' | 'request_replacement') => {
      if (!user || !profile) return;
      if (profile.kycStatus !== 'verified' && profile.kycStatus !== 'approved') {
        pushToast({
          type: 'warning',
          title: 'KYC necessário',
          description: 'Conclui a verificação de identidade antes de gerir o cartão digital MONEY PAY.',
        });
        return;
      }
      const nextStatus: CardStatus =
        action === 'freeze'
          ? 'frozen'
          : action === 'unfreeze'
          ? 'active'
          : action === 'request_issuance'
          ? 'pending_issuance'
          : 'replacement_requested';
      try {
        await updateDoc(doc(db, 'users', user.uid), {
          cardStatus: nextStatus,
          cardFrozen: nextStatus === 'frozen',
          updatedAt: serverTimestamp(),
        });
        await createNotification(
          user.uid,
          action === 'freeze' ? 'Cartão congelado' : action === 'unfreeze' ? 'Cartão descongelado' : 'Pedido de cartão registado',
          action === 'request_issuance'
            ? 'O teu pedido de emissão real aguarda ativação pelo administrador.'
            : action === 'request_replacement'
            ? 'Pedido de substituição do cartão registado para revisão.'
            : 'Estado do cartão digital atualizado.',
          'card',
        );
        pushToast({ type: 'success', title: 'Estado do cartão atualizado.' });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}`);
      }
    },
    [user, profile, createNotification, pushToast],
  );

  const updateCardLimits = useCallback(
    async (dailyLimitUsd: number, perTxLimitUsd: number): Promise<boolean> => {
      if (!user || !profile) return false;
      const safeDaily = Math.max(50, Math.min(50000, Number(dailyLimitUsd) || 2000));
      const safePerTx = Math.max(10, Math.min(safeDaily, Number(perTxLimitUsd) || 1000));
      try {
        await updateDoc(doc(db, 'users', user.uid), {
          cardDailyLimitUsd: safeDaily,
          cardPerTxLimitUsd: safePerTx,
          updatedAt: serverTimestamp(),
        });
        await writeAuditLog('CARD_LIMITS', `users/${user.uid}`, `daily=${safeDaily} USD perTx=${safePerTx} USD`);
        pushToast({ type: 'success', title: 'Limites do cartão atualizados', description: `Diário: $${safeDaily} · Por transação: $${safePerTx}` });
        return true;
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}`);
      }
    },
    [user, profile, writeAuditLog, pushToast],
  );

  const updateCardPaymentPriority = useCallback(
    async (priority: string[]): Promise<boolean> => {
      if (!user || !profile) return false;
      const allowed = ['USDT', 'USDC', 'EUR', 'BTC'];
      const cleaned = Array.from(new Set(priority.map((c) => c.toUpperCase()).filter((c) => allowed.includes(c))));
      if (cleaned.length === 0) return false;
      try {
        await updateDoc(doc(db, 'users', user.uid), {
          cardPaymentPriority: cleaned,
          updatedAt: serverTimestamp(),
        });
        await writeAuditLog('CARD_PRIORITY', `users/${user.uid}`, cleaned.join(' > '));
        pushToast({ type: 'success', title: 'Prioridade de pagamento salva', description: cleaned.join(' → ') });
        return true;
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}`);
      }
    },
    [user, profile, writeAuditLog, pushToast],
  );

  const simulateCardPayment = useCallback(
    async ({
      amountUsd,
      merchantName,
      category = 'Compra Online',
      idempotencyKey,
    }: {
      amountUsd: number;
      merchantName: string;
      category?: string;
      idempotencyKey?: string;
    }): Promise<{ ok: boolean; tx?: TransactionRecord; reason?: string }> => {
      if (!user || !profile) return { ok: false, reason: 'Sessão inválida.' };
      if (profile.accountFrozen === true) {
        const msg = 'A sua conta está congelada por segurança. Gastos no cartão bloqueados — contacte o Suporte IA ou Humano.';
        pushToast({ type: 'error', title: 'Conta congelada', description: msg });
        return { ok: false, reason: msg };
      }
      const safeUsd = Number(Number(amountUsd).toFixed(2));
      const cleanMerchant = merchantName.trim().slice(0, 60) || 'Comerciante VISA';
      if (!Number.isFinite(safeUsd) || safeUsd <= 0) {
        return { ok: false, reason: 'Montante inválido.' };
      }

      const idem = (idempotencyKey || makeSafeId('idem')).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
      const txId = makeSafeId('card');
      const reference = makePaymentReference('CARD');
      const aoaPerUsd = exchangeConfig.sellRateAoa || 1000;

      const recordDeclinedTx = async (reason: string) => {
        const declined: TransactionRecord = {
          id: txId,
          ownerId: user.uid,
          ownerName: profile.fullName,
          ownerEmail: profile.email,
          environment,
          type: 'card_purchase',
          method: 'visa',
          reference,
          fromCurrency: 'USD',
          toCurrency: 'USD',
          amountFrom: safeUsd,
          amountTo: safeUsd,
          amountAoa: Number((safeUsd * aoaPerUsd).toFixed(2)),
          amountUsdt: safeUsd,
          grossUsdt: safeUsd,
          rateApplied: 1,
          feePctApplied: platformRates.spreadPercent,
          feeAoa: 0,
          feeUsdt: 0,
          totalCharged: safeUsd,
          netAmount: safeUsd,
          proofNote: `${cleanMerchant} (${category})`,
          status: 'rejected',
          idempotencyKey: idem,
          notes: `Recusada: ${reason}`,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        try {
          await setDoc(doc(db, 'transactions', txId), declined);
        } catch {
          // ignore secondary write errors on decline audit
        }
        pushToast({ type: 'error', title: 'Pagamento recusado', description: reason });
        return { ok: false, tx: declined, reason };
      };

      if (profile.kycStatus !== 'verified' && profile.kycStatus !== 'approved') {
        return recordDeclinedTx('KYC pendente ou não verificado.');
      }
      if (profile.cardStatus === 'frozen' || profile.cardFrozen) {
        return recordDeclinedTx('Cartão congelado pelo titular.');
      }
      if (profile.cardStatus !== 'active') {
        return recordDeclinedTx('Cartão ainda não está ativo.');
      }

      const perTxLimit = Number(profile.cardPerTxLimitUsd ?? 1000);
      const dailyLimit = Number(profile.cardDailyLimitUsd ?? 2000);
      if (safeUsd > perTxLimit) {
        return recordDeclinedTx(`Excede o limite por transação ($${perTxLimit.toFixed(2)} USD).`);
      }

      const startOfDay = new Date();
      startOfDay.setHours(0, 0, 0, 0);
      const spentToday = transactions
        .filter((t) => {
          if (t.type !== 'card_purchase' || t.status !== 'completed') return false;
          const dt = toDate(t.createdAt);
          return dt ? dt >= startOfDay : false;
        })
        .reduce((acc, t) => acc + Number(t.amountUsdt || t.amountFrom || 0), 0);

      if (spentToday + safeUsd > dailyLimit) {
        return recordDeclinedTx(`Excede o limite diário ($${dailyLimit.toFixed(2)} USD; já gasto hoje: $${spentToday.toFixed(2)}).`);
      }

      const priority =
        Array.isArray(profile.cardPaymentPriority) && profile.cardPaymentPriority.length > 0
          ? profile.cardPaymentPriority
          : ['USDT', 'USDC', 'EUR', 'BTC'];

      const spreadPct = Math.max(0, Number(platformRates.spreadPercent ?? 1.2));

      try {
        let debitedBreakdown: { asset: string; amountAsset: number; usdCovered: number; spreadChargedUsd: number }[] = [];

        await runTransaction(db, async (trx) => {
          const ledgerRef = doc(db, 'ledgerEntries', idem);
          const ledgerSnap = await trx.get(ledgerRef);
          if (ledgerSnap.exists()) {
            throw new Error('DUPLICATE_IDEMPOTENCY');
          }

          const userRef = doc(db, 'users', user.uid);
          const snap = await trx.get(userRef);
          if (!snap.exists()) throw new Error('Perfil não encontrado.');
          const cur = snap.data() as UserProfile;

          if (cur.accountFrozen === true) {
            throw new Error('DECLINED:Conta congelada por segurança. Contacte o Suporte IA ou Humano.');
          }
          if (cur.cardStatus === 'frozen' || cur.cardFrozen) {
            throw new Error('DECLINED:Cartão congelado pelo titular.');
          }
          if (cur.cardStatus !== 'active') {
            throw new Error('DECLINED:Cartão não está ativo.');
          }

          let remainingUsd = safeUsd;
          let workingProfile = { ...cur } as UserProfile;
          const cumulativePatch: Record<string, unknown> = {};
          const legs: { asset: string; amountAsset: number; usdCovered: number; spreadChargedUsd: number }[] = [];

          for (const assetCode of priority) {
            if (remainingUsd <= 0.0001) break;
            const upper = assetCode.toUpperCase();
            const avail = getWalletBalance(workingProfile, upper);
            if (avail <= 0) continue;

            const assetUsdPrice = getAssetUsdValue(upper, exchangeConfig);
            const isStableUsd = upper === 'USDT' || upper === 'USDC' || upper === 'USD';
            // Apply configured spread when converting non-USD assets (e.g. EUR, BTC)
            const effectiveUsdPerUnit = isStableUsd ? assetUsdPrice : assetUsdPrice / (1 + spreadPct / 100);
            const maxUsdFromAsset = avail * effectiveUsdPerUnit;

            if (maxUsdFromAsset <= 0) continue;
            const usdToCover = Math.min(remainingUsd, maxUsdFromAsset);
            const digits = walletDecimals(upper);
            const rawAssetDebit = usdToCover / effectiveUsdPerUnit;
            const assetDebit = Math.min(avail, Number(rawAssetDebit.toFixed(digits)));
            if (assetDebit <= 0) continue;

            const patch = buildWalletUpdate(workingProfile, upper, -assetDebit, 0);
            Object.assign(cumulativePatch, patch);
            workingProfile = { ...workingProfile, ...patch } as UserProfile;

            const spreadUsd = isStableUsd ? 0 : Number((usdToCover * (spreadPct / 100)).toFixed(4));
            legs.push({
              asset: upper,
              amountAsset: assetDebit,
              usdCovered: Number(usdToCover.toFixed(2)),
              spreadChargedUsd: spreadUsd,
            });
            remainingUsd = Number(Math.max(0, remainingUsd - usdToCover).toFixed(2));
          }

          if (remainingUsd > 0.02 || legs.length === 0) {
            throw new Error(
              `DECLINED:Saldo insuficiente na sequência (${priority.join(' → ')}). Necessário: $${safeUsd.toFixed(2)} USD.`,
            );
          }

          debitedBreakdown = legs;
          const primaryLeg = legs[0];
          const totalSpreadUsd = Number(legs.reduce((s, l) => s + l.spreadChargedUsd, 0).toFixed(2));
          const summaryStr = legs.map((l) => `${l.amountAsset} ${l.asset}`).join(' + ');

          const cardTx: TransactionRecord = {
            id: txId,
            ownerId: user.uid,
            ownerName: cur.fullName,
            ownerEmail: cur.email,
            environment,
            type: 'card_purchase',
            method: 'visa',
            reference,
            fromCurrency: primaryLeg.asset,
            toCurrency: 'USD',
            amountFrom: primaryLeg.amountAsset,
            amountTo: safeUsd,
            amountAoa: Number((safeUsd * aoaPerUsd).toFixed(2)),
            amountUsdt: safeUsd,
            grossUsdt: safeUsd,
            rateApplied: getAssetUsdValue(primaryLeg.asset, exchangeConfig),
            feePctApplied: primaryLeg.spreadChargedUsd > 0 ? spreadPct : 0,
            feeAoa: Number((totalSpreadUsd * aoaPerUsd).toFixed(2)),
            feeUsdt: totalSpreadUsd,
            totalCharged: safeUsd,
            netAmount: safeUsd,
            proofNote: `${cleanMerchant} · ${category} · Pago com: ${summaryStr}`.slice(0, 300),
            status: 'completed',
            idempotencyKey: idem,
            notes: `Autorizada via prioridade (${summaryStr})${totalSpreadUsd > 0 ? ` · Spread ${spreadPct}%` : ''}.`,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };

          trx.update(userRef, {
            ...cumulativePatch,
            updatedAt: serverTimestamp(),
          });
          trx.set(doc(db, 'transactions', txId), cardTx);

          legs.forEach((leg, idx) => {
            const entryId = idx === 0 ? idem : `${idem}_leg_${idx}`;
            trx.set(doc(db, 'ledgerEntries', entryId), {
              id: entryId,
              operationId: txId,
              entryType: 'card_purchase',
              debitAccount: `customer:${user.uid}:available:${leg.asset}`,
              creditAccount: `merchant:visa:${cleanMerchant.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40)}`,
              asset: leg.asset,
              amount: leg.amountAsset,
              environment,
              reference,
              ownerId: user.uid,
              description: `Compra cartão $${safeUsd.toFixed(2)} USD em ${cleanMerchant} (débito ${leg.amountAsset} ${leg.asset})`,
              actorUid: user.uid,
              actorEmail: (user.email || cur.email).slice(0, 160),
              createdAt: serverTimestamp(),
            });
          });
        });

        const summary = debitedBreakdown.map((l) => `${l.amountAsset} ${l.asset}`).join(' + ');
        await createNotification(
          user.uid,
          `Compra no Cartão aprovada ($${safeUsd.toFixed(2)})`,
          `${cleanMerchant} — Debitado: ${summary}. Ref: ${reference}`,
          'card',
        );
        await writeAuditLog('CARD_PURCHASE', `transactions/${txId}`, `${cleanMerchant} $${safeUsd} via ${summary}`);
        pushToast({
          type: 'success',
          title: `Pagamento aprovado: $${safeUsd.toFixed(2)}`,
          description: `${cleanMerchant} · Debitado em ${summary}`,
        });
        return { ok: true };
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Erro no pagamento.';
        if (msg === 'DUPLICATE_IDEMPOTENCY') {
          pushToast({ type: 'warning', title: 'Transação duplicada bloqueada', description: 'Idempotência: pagamento já processado.' });
          return { ok: false, reason: 'Duplicado bloqueado por idempotência.' };
        }
        if (msg.startsWith('DECLINED:')) {
          return recordDeclinedTx(msg.replace('DECLINED:', ''));
        }
        handleFirestoreError(error, OperationType.WRITE, `transactions/${txId}`);
      }
    },
    [user, profile, environment, exchangeConfig, platformRates.spreadPercent, transactions, createNotification, writeAuditLog, pushToast],
  );

  // --- MONEY PAY Pay (Zero-Fee Instant Internal Transfer) ---
  const lookupPayRecipient = useCallback(
    async (queryStr: string): Promise<{ ok: boolean; recipient?: PayDirectoryEntry; error?: string }> => {
      if (!user) return { ok: false, error: 'Sessão inválida.' };
      const clean = queryStr.trim();
      if (!clean) return { ok: false, error: 'Introduz o Pay ID de 8 dígitos ou o e-mail do destinatário.' };

      try {
        const isNumericPayId = /^[0-9]{8}$/.test(clean);
        const dirCol = collection(db, 'payDirectory');
        const dirSnap = await getDocs(
          isNumericPayId
            ? query(dirCol, where('payId', '==', clean), limit(1))
            : query(dirCol, where('emailLower', '==', clean.toLowerCase()), limit(1)),
        );

        if (!dirSnap.empty) {
          const entry = dirSnap.docs[0].data() as PayDirectoryEntry;
          if (entry.uid === user.uid) {
            return { ok: false, error: 'Não podes enviar fundos para a tua própria conta.' };
          }
          return { ok: true, recipient: entry };
        }

        // Staff/Super Admin fallback if target user hasn't synced payDirectory yet
        if (isActiveStaff || isSuperAdmin) {
          const usrCol = collection(db, 'users');
          const usrSnap = await getDocs(
            isNumericPayId
              ? query(usrCol, where('payId', '==', clean), limit(1))
              : query(usrCol, where('email', '==', clean), limit(1)),
          );
          if (!usrSnap.empty) {
            const target = usrSnap.docs[0].data() as UserProfile;
            if (target.uid === user.uid) {
              return { ok: false, error: 'Não podes enviar fundos para a tua própria conta.' };
            }
            const entry: PayDirectoryEntry = {
              uid: target.uid,
              payId: target.payId || generatePayId(),
              emailLower: (target.email || '').toLowerCase(),
              maskedName: maskPersonName(target.fullName || target.email),
            };
            return { ok: true, recipient: entry };
          }
        }

        return { ok: false, error: 'Nenhum utilizador encontrado com esse Pay ID ou e-mail.' };
      } catch (err) {
        console.error('lookupPayRecipient error:', err);
        return { ok: false, error: 'Não foi possível pesquisar o destinatário.' };
      }
    },
    [user, isActiveStaff, isSuperAdmin],
  );

  const sendPayTransfer = useCallback(
    async ({
      recipientUid,
      recipientPayId,
      recipientMaskedName,
      currency,
      amount,
      note = '',
      idempotencyKey,
    }: {
      recipientUid: string;
      recipientPayId: string;
      recipientMaskedName: string;
      currency: 'USDT' | 'USDC' | 'EUR' | 'USD' | 'AOA';
      amount: number;
      note?: string;
      idempotencyKey?: string;
    }): Promise<{ ok: boolean; txId?: string; reference?: string; error?: string }> => {
      if (!user || !profile) return { ok: false, error: 'Sessão inválida.' };
      if (profile.accountFrozen === true) {
        const msg = 'A sua conta está congelada por segurança. Envios MONEY PAY Pay estão bloqueados — contacte o Suporte IA ou Humano.';
        pushToast({ type: 'error', title: 'Conta congelada', description: msg });
        return { ok: false, error: msg };
      }
      const allowedCurrencies = ['USDT', 'USDC', 'EUR', 'USD', 'AOA'];
      const upper = currency.toUpperCase() as 'USDT' | 'USDC' | 'EUR' | 'USD' | 'AOA';
      if (!allowedCurrencies.includes(upper)) {
        return { ok: false, error: 'Moeda não suportada no MONEY PAY Pay.' };
      }
      if (!recipientUid || recipientUid === user.uid) {
        return { ok: false, error: 'Destinatário inválido.' };
      }
      const digits = walletDecimals(upper);
      const safeAmount = Number(Number(amount).toFixed(digits));
      if (!Number.isFinite(safeAmount) || safeAmount <= 0) {
        return { ok: false, error: 'Montante inválido para transferência.' };
      }

      const idemKey = (idempotencyKey || makeSafeId('payidem')).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 88);
      const txId = makeSafeId('pay');
      const reference = makePaymentReference('PAY');
      const cleanNote = note.trim().slice(0, 140);
      const aoaPerUsd = exchangeConfig.sellRateAoa || 1000;
      const usdVal = Number((safeAmount * getAssetUsdValue(upper, exchangeConfig)).toFixed(2));
      const aoaVal = upper === 'AOA' ? safeAmount : Number((usdVal * aoaPerUsd).toFixed(2));

      try {
        await runTransaction(db, async (trx) => {
          const debitLedgerRef = doc(db, 'ledgerEntries', idemKey);
          const creditLedgerRef = doc(db, 'ledgerEntries', `${idemKey}_credit`);
          const existingDebit = await trx.get(debitLedgerRef);
          if (existingDebit.exists()) {
            throw new Error('DUPLICATE_IDEMPOTENCY');
          }

          const senderRef = doc(db, 'users', user.uid);
          const senderSnap = await trx.get(senderRef);
          if (!senderSnap.exists()) throw new Error('Perfil do remetente não encontrado.');
          const curSender = senderSnap.data() as UserProfile;
          if (curSender.accountFrozen === true) {
            throw new Error('A sua conta está congelada por segurança. Contacte o Suporte IA ou Humano.');
          }

          const senderAvail = getWalletBalance(curSender, upper);
          if (senderAvail < safeAmount) {
            throw new Error(`Saldo insuficiente em ${upper}. Disponível: ${senderAvail}.`);
          }

          const senderPatch = buildWalletUpdate(curSender, upper, -safeAmount, 0);
          const recipientField = walletFieldNames(upper)?.avail as string;
          if (!recipientField) throw new Error('Campo de carteira inválido.');

          const recipientRef = doc(db, 'users', recipientUid);

          // 1. Atomic Sender Debit
          trx.update(senderRef, {
            ...senderPatch,
            updatedAt: serverTimestamp(),
          });

          // 2. Atomic Recipient Credit (increment avoids reading recipient PII doc)
          trx.update(recipientRef, {
            [recipientField]: increment(safeAmount),
            updatedAt: serverTimestamp(),
          });

          const txRecord: TransactionRecord = {
            id: txId,
            ownerId: user.uid,
            ownerName: curSender.fullName,
            ownerEmail: curSender.email,
            environment,
            type: 'pay_transfer',
            method: 'moneypay_pay',
            reference,
            fromCurrency: upper,
            toCurrency: upper,
            amountFrom: safeAmount,
            amountTo: safeAmount,
            amountAoa: aoaVal,
            amountUsdt: usdVal,
            grossUsdt: usdVal,
            rateApplied: 1,
            feePctApplied: 0,
            feeAoa: 0,
            feeUsdt: 0,
            totalCharged: safeAmount,
            netAmount: safeAmount,
            beneficiaryName: `${recipientMaskedName} (Pay ID: ${recipientPayId})`,
            proofNote: cleanNote || `Transferência instantânea MONEY PAY Pay (0% taxa)`,
            status: 'completed',
            idempotencyKey: idemKey,
            notes: `Destinatário Pay ID: ${recipientPayId}${cleanNote ? ` · ${cleanNote}` : ''}`.slice(0, 300),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          trx.set(doc(db, 'transactions', txId), txRecord);

          const senderMasked = maskPersonName(curSender.fullName || curSender.email);
          const senderPay = curSender.payId || 'MONEYPAY';

          // 3. Immutable Double-Entry Ledger: DEBIT (Sender)
          trx.set(debitLedgerRef, {
            id: idemKey,
            operationId: txId,
            entryType: 'pay_transfer',
            direction: 'DEBIT',
            channel: 'PAY',
            debitAccount: `customer:${user.uid}:available:${upper}`,
            creditAccount: `customer:${recipientUid}:available:${upper}`,
            asset: upper,
            amount: safeAmount,
            environment,
            reference,
            ownerId: user.uid,
            description: `Envio MONEY PAY Pay para ${recipientMaskedName} (${recipientPayId})${cleanNote ? ` · ${cleanNote}` : ''}`.slice(0, 300),
            actorUid: user.uid,
            actorEmail: (user.email || curSender.email).slice(0, 160),
            createdAt: serverTimestamp(),
          });

          // 4. Immutable Double-Entry Ledger: CREDIT (Recipient)
          trx.set(creditLedgerRef, {
            id: `${idemKey}_credit`,
            operationId: txId,
            entryType: 'pay_transfer',
            direction: 'CREDIT',
            channel: 'PAY',
            debitAccount: `customer:${user.uid}:available:${upper}`,
            creditAccount: `customer:${recipientUid}:available:${upper}`,
            asset: upper,
            amount: safeAmount,
            environment,
            reference,
            ownerId: recipientUid,
            description: `Recebido via MONEY PAY Pay de ${senderMasked} (${senderPay})${cleanNote ? ` · ${cleanNote}` : ''}`.slice(0, 300),
            actorUid: user.uid,
            actorEmail: (user.email || curSender.email).slice(0, 160),
            createdAt: serverTimestamp(),
          });
        });

        await Promise.all([
          createNotification(
            user.uid,
            'Envio MONEY PAY Pay concluído',
            `Enviaste ${safeAmount} ${upper} para ${recipientMaskedName} (${recipientPayId}) com taxa 0%. Ref: ${reference}`,
            'withdrawal',
          ),
          createNotification(
            recipientUid,
            'Recebeste via MONEY PAY Pay',
            `Entrada instantânea de ${safeAmount} ${upper} na tua carteira. Ref: ${reference}`,
            'deposit',
          ),
        ]);
        await writeAuditLog('PAY_TRANSFER', `transactions/${txId}`, `${safeAmount} ${upper} -> ${recipientUid}`);
        pushToast({
          type: 'success',
          title: 'Transferência enviada na hora',
          description: `${safeAmount} ${upper} enviados para ${recipientMaskedName} sem taxas.`,
        });
        return { ok: true, txId, reference };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro ao processar transferência.';
        if (msg === 'DUPLICATE_IDEMPOTENCY') {
          return { ok: false, error: 'Transferência duplicada bloqueada por idempotência.' };
        }
        return { ok: false, error: msg };
      }
    },
    [user, profile, environment, exchangeConfig, createNotification, writeAuditLog, pushToast],
  );

  const addSavedWallet = useCallback(
    async ({
      label,
      provider,
      asset,
      networkCode,
      address,
    }: {
      label: string;
      provider: WalletProvider;
      asset: CryptoCode;
      networkCode: string;
      address: string;
    }): Promise<boolean> => {
      if (!user) return false;
      const check = validateCryptoAddress(address, networkCode);
      if (!check.valid) {
        pushToast({ type: 'error', title: 'Endereço inválido', description: check.message });
        return false;
      }
      const id = makeSafeId('wlt');
      try {
        await setDoc(doc(db, 'users', user.uid, 'savedWallets', id), {
          id,
          ownerId: user.uid,
          label: label.trim().slice(0, 64),
          provider,
          asset,
          networkCode,
          address: address.trim().slice(0, 140),
          createdAt: serverTimestamp(),
        });
        pushToast({ type: 'success', title: 'Carteira favorita guardada.' });
        return true;
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `users/${user.uid}/savedWallets/${id}`);
      }
    },
    [user, pushToast],
  );

  const removeSavedWallet = useCallback(
    async (walletId: string) => {
      if (!user) return;
      try {
        await deleteDoc(doc(db, 'users', user.uid, 'savedWallets', walletId));
        pushToast({ type: 'info', title: 'Endereço removido.' });
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `users/${user.uid}/savedWallets/${walletId}`);
      }
    },
    [user, pushToast],
  );

  const revokeSession = useCallback(
    async (sessionId: string) => {
      if (!user) return;
      try {
        await deleteDoc(doc(db, 'users', user.uid, 'sessions', sessionId));
        pushToast({ type: 'info', title: 'Sessão encerrada.' });
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `users/${user.uid}/sessions/${sessionId}`);
      }
    },
    [user, pushToast],
  );

  const updateAccountProfile = useCallback(
    async ({
      fullName,
      phone,
      dateOfBirth,
      country,
      twoFactorEnabled,
      preferredLang,
    }: {
      fullName: string;
      phone: string;
      dateOfBirth?: string;
      country?: string;
      twoFactorEnabled: boolean;
      preferredLang: LanguageCode;
    }) => {
      if (!user) return;
      try {
        await updateDoc(doc(db, 'users', user.uid), {
          fullName: fullName.trim().slice(0, 120),
          phone: phone.trim().slice(0, 32),
          ...(dateOfBirth !== undefined ? { dateOfBirth: dateOfBirth.slice(0, 32) } : {}),
          ...(country !== undefined ? { country: country.slice(0, 80) } : {}),
          twoFactorEnabled,
          preferredLang,
          updatedAt: serverTimestamp(),
        });
        if (profile?.payId && profile?.email) {
          await setDoc(
            doc(db, 'payDirectory', user.uid),
            {
              uid: user.uid,
              payId: profile.payId,
              emailLower: profile.email.toLowerCase(),
              maskedName: maskPersonName(fullName.trim() || profile.email),
              updatedAt: serverTimestamp(),
            },
            { merge: true },
          ).catch(() => undefined);
        }
        setLang(preferredLang);
        pushToast({ type: 'success', title: 'Perfil atualizado.' });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}`);
      }
    },
    [user, profile, setLang, pushToast],
  );

  const submitKyc = useCallback(
    async ({
      fullName,
      dateOfBirth,
      country,
      docType,
      docNumber,
      frontFile,
      backFile,
      selfieFile,
      selfieConfirmed,
      onProgress,
    }: {
      fullName: string;
      dateOfBirth: string;
      country: string;
      docType: string;
      docNumber: string;
      frontFile?: File | null;
      backFile?: File | null;
      selfieFile?: File | null;
      selfieConfirmed: boolean;
      onProgress?: (stage: string) => void;
    }) => {
      const cloudinaryCloudName =
        import.meta.env.VITE_CLOUDINARY_CLOUD_NAME?.trim() || 'vq0qmpyp';
      const cloudinaryUploadPreset =
        import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET?.trim() || 'moneypay_kyc';

      const withTimeout = async <T,>(
        promise: Promise<T>,
        ms: number,
        timeoutMsg: string,
      ): Promise<T> => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          return await Promise.race([
            promise,
            new Promise<never>((_, reject) => {
              timer = setTimeout(() => reject(new Error(timeoutMsg)), ms);
            }),
          ]);
        } finally {
          if (timer) clearTimeout(timer);
        }
      };

      const uploadToCloudinary = async (file: File, label: string): Promise<string> => {
        if (!file.type.startsWith('image/')) {
          throw new Error(`O ficheiro de "${label}" deve ser uma imagem válida (JPG, PNG ou WEBP).`);
        }
        if (file.size > 10 * 1024 * 1024) {
          throw new Error(`A fotografia "${label}" excede o limite de 10 MB. Reduz o tamanho e tenta novamente.`);
        }

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 45_000);
        try {
          const data = new FormData();
          data.append('file', file);
          data.append('upload_preset', cloudinaryUploadPreset);

          const res = await fetch(
            `https://api.cloudinary.com/v1_1/${cloudinaryCloudName}/image/upload`,
            {
              method: 'POST',
              body: data,
              signal: controller.signal,
            },
          );

          const rawText = await res.text();
          let json: { secure_url?: string; error?: { message?: string } } | null = null;
          try {
            json = rawText ? (JSON.parse(rawText) as { secure_url?: string; error?: { message?: string } }) : null;
          } catch {
            json = null;
          }

          if (!res.ok || !json?.secure_url) {
            const cldError = json?.error?.message;
            throw new Error(
              cldError
                ? `Cloudinary (${label}): ${cldError}`
                : `Falha no upload de "${label}" para o Cloudinary (HTTP ${res.status}).`,
            );
          }

          return json.secure_url;
        } catch (err: unknown) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            throw new Error(
              `Tempo esgotado (45s) ao enviar "${label}" para o Cloudinary. Verifica a tua ligação e tenta novamente.`,
            );
          }
          if (err instanceof Error) throw err;
          throw new Error(`Erro inesperado ao enviar "${label}" para o Cloudinary.`);
        } finally {
          clearTimeout(timeoutId);
        }
      };

      try {
        const activeUser = auth.currentUser ?? user;
        if (!activeUser) {
          throw new Error('Sessão não autenticada. Inicia sessão novamente para submeter o KYC.');
        }
        if (!activeUser.emailVerified) {
          await activeUser.reload().catch(() => undefined);
        }
        if (!activeUser.emailVerified) {
          throw new Error(
            'O teu e-mail ainda não foi verificado. Confirma o link de verificação no teu e-mail antes de submeter o KYC.',
          );
        }
        // Guarantee a fresh Firebase Auth ID token so request.auth.token.email_verified == true in Firestore Rules
        await activeUser.getIdToken(true);

        const resolvedEmail = (
          activeUser.email ||
          activeUser.providerData?.find((p) => p.email)?.email ||
          profile?.email ||
          ''
        )
          .trim()
          .slice(0, 160);
        if (resolvedEmail.length < 3) {
          throw new Error('A conta autenticada não possui um e-mail válido para registo no Firestore.');
        }

        const safeFullName = fullName.trim().slice(0, 120);
        const safeCountry = country.trim().slice(0, 80);
        const safeDocNumber = docNumber.trim().slice(0, 64);
        if (!safeDocNumber || !safeFullName || !safeCountry) {
          throw new Error('Preenche todos os campos obrigatórios do KYC.');
        }
        if (!selfieConfirmed) {
          throw new Error('Confirma a caixa de declaração de autenticidade das fotografias.');
        }

        let frontUrl = '';
        let backUrl = '';
        let selfieUrl = '';

        if (frontFile) {
          onProgress?.('A enviar foto 1/3 (Frente do documento) para o Cloudinary...');
          frontUrl = await uploadToCloudinary(frontFile, 'Frente do documento');
        }
        if (backFile) {
          onProgress?.('A enviar foto 2/3 (Verso do documento) para o Cloudinary...');
          backUrl = await uploadToCloudinary(backFile, 'Verso do documento');
        }
        if (selfieFile) {
          onProgress?.('A enviar foto 3/3 (Selfie com documento) para o Cloudinary...');
          selfieUrl = await uploadToCloudinary(selfieFile, 'Selfie com documento');
        }

        onProgress?.('A guardar verificação KYC no Firestore...');
        const userRef = doc(db, 'users', activeUser.uid);
        const bootstrapped = isSuperAdmin;
        const safeLang: LanguageCode =
          profile?.preferredLang === 'en' ? 'en' : lang === 'en' ? 'en' : 'pt';
        const safeDob = (dateOfBirth || '').trim().slice(0, 32);
        const safeDocType = (docType || 'Bilhete de Identidade (BI)').trim().slice(0, 60);
        const safeDocFileName = (frontFile?.name || profile?.kycDocumentFileName || '')
          .trim()
          .slice(0, 240);
        const safePhone = (profile?.phone || '').trim().slice(0, 32);
        const confirmedBool = selfieConfirmed === true;

        const kycPayload: {
          fullName: string;
          dateOfBirth: string;
          country: string;
          kycStatus: 'pending';
          kycDocumentType: string;
          kycDocumentNumber: string;
          kycDocumentFileName: string;
          kycFrontUrl?: string;
          kycBackUrl?: string;
          kycSelfieUrl?: string;
          kycSelfieConfirmed: boolean;
          updatedAt: ReturnType<typeof serverTimestamp>;
        } = {
          fullName: safeFullName,
          dateOfBirth: safeDob,
          country: safeCountry,
          kycStatus: 'pending',
          kycDocumentType: safeDocType,
          kycDocumentNumber: safeDocNumber,
          kycDocumentFileName: safeDocFileName,
          ...(frontUrl ? { kycFrontUrl: frontUrl.trim().slice(0, 500) } : {}),
          ...(backUrl ? { kycBackUrl: backUrl.trim().slice(0, 500) } : {}),
          ...(selfieUrl ? { kycSelfieUrl: selfieUrl.trim().slice(0, 500) } : {}),
          kycSelfieConfirmed: confirmedBool,
          updatedAt: serverTimestamp(),
        };

        let currentOp = `getDocFromServer(users/${activeUser.uid})`;
        let sentKeys: string[] = [];
        let docDiagnostic = '';

        try {
          const existingSnap = await withTimeout(
            getDocFromServer(userRef).catch((readErr: unknown) => {
              const readCode =
                typeof readErr === 'object' && readErr !== null && 'code' in readErr
                  ? String((readErr as { code?: unknown }).code)
                  : '';
              if (readCode === 'unavailable' || readCode === 'failed-precondition') {
                return getDoc(userRef);
              }
              throw readErr;
            }),
            15_000,
            'Tempo esgotado (15s) ao verificar o perfil no Firestore.',
          );

          if (!existingSnap.exists()) {
            const createRole = bootstrapped ? ('super_admin' as const) : ('customer' as const);
            const generatedPay = profile?.payId || generatePayId();
            const createPayload = {
              uid: activeUser.uid,
              payId: generatedPay,
              fullName: safeFullName,
              email: resolvedEmail,
              phone: safePhone,
              dateOfBirth: safeDob,
              country: safeCountry,
              preferredLang: safeLang,
              kycStatus: 'pending' as const,
              kycDocumentType: safeDocType,
              kycDocumentNumber: safeDocNumber,
              kycDocumentFileName: safeDocFileName,
              ...(frontUrl ? { kycFrontUrl: frontUrl.trim().slice(0, 500) } : {}),
              ...(backUrl ? { kycBackUrl: backUrl.trim().slice(0, 500) } : {}),
              ...(selfieUrl ? { kycSelfieUrl: selfieUrl.trim().slice(0, 500) } : {}),
              kycSelfieConfirmed: confirmedBool,
              cardStatus: 'not_issued' as const,
              twoFactorEnabled: Boolean(profile?.twoFactorEnabled),
              phoneVerified: Boolean(profile?.phoneVerified),
              emailVerified: Boolean(activeUser.emailVerified),
              role: createRole,
              balanceAoa: 0,
              reservedAoa: 0,
              balanceEur: 0,
              reservedEur: 0,
              balanceUsd: 0,
              reservedUsd: 0,
              balanceGbp: 0,
              reservedGbp: 0,
              balanceUsdt: 0,
              reservedUsdt: 0,
              balanceUsdc: 0,
              reservedUsdc: 0,
              balanceEth: 0,
              reservedEth: 0,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            };
            currentOp = `setDoc(users/${activeUser.uid})`;
            sentKeys = Object.keys(createPayload);
            docDiagnostic = ` [Projeto: ${firebaseConfig.projectId}, role=${createRole}, emailVerified=${String(activeUser.emailVerified)}, kycSelfieConfirmed=${typeof createPayload.kycSelfieConfirmed}:${String(createPayload.kycSelfieConfirmed)}, createdAt=serverTimestamp(), updatedAt=serverTimestamp()]`;
            await withTimeout(
              setDoc(userRef, createPayload),
              20_000,
              'Tempo esgotado (20s) ao criar o perfil KYC no Firestore.',
            );
          } else {
            const existingData = existingSnap.data() as Record<string, unknown>;
            const requiredUserKeys = [
              'uid', 'fullName', 'email', 'phone', 'preferredLang', 'kycStatus',
              'twoFactorEnabled', 'phoneVerified', 'emailVerified', 'role',
              'balanceAoa', 'reservedAoa', 'balanceUsdt', 'reservedUsdt', 'createdAt', 'updatedAt',
            ];
            const missingRequired = requiredUserKeys.filter((k) => !(k in existingData));
            const allowedProfileKeys = new Set([
              'uid', 'fullName', 'email', 'phone', 'dateOfBirth', 'country',
              'preferredLang', 'kycStatus', 'kycDocumentType', 'kycDocumentNumber',
              'kycDocumentFileName', 'kycFrontUrl', 'kycBackUrl', 'kycSelfieUrl', 'kycSelfieConfirmed',
              'cardStatus', 'cardLast4', 'cardExpiry', 'cardIssuerAuthorized',
              'twoFactorEnabled', 'phoneVerified', 'emailVerified', 'role',
              'balanceAoa', 'reservedAoa', 'balanceEur', 'reservedEur',
              'balanceUsd', 'reservedUsd', 'balanceGbp', 'reservedGbp',
              'balanceUsdt', 'reservedUsdt', 'balanceUsdc', 'reservedUsdc',
              'balanceEth', 'reservedEth', 'extraBalances', 'extraReserved',
              'createdAt', 'updatedAt',
            ]);
            const extraKeys = Object.keys(existingData).filter((k) => !allowedProfileKeys.has(k));
            if (missingRequired.length > 0 || extraKeys.length > 0) {
              docDiagnostic = ` [Doc existente: em falta=(${missingRequired.join(', ') || 'nenhum'}), extras=(${extraKeys.join(', ') || 'nenhum'})]`;
            }

            const updatePayload: Record<string, unknown> = { ...kycPayload };

            if (bootstrapped) {
              if (typeof existingData.uid !== 'string') updatePayload.uid = activeUser.uid;
              if (typeof existingData.email !== 'string' || existingData.email.length < 3) {
                updatePayload.email = resolvedEmail;
              }
              if (typeof existingData.phone !== 'string') updatePayload.phone = '';
              if (existingData.preferredLang !== 'pt' && existingData.preferredLang !== 'en') {
                updatePayload.preferredLang = safeLang;
              }
              if (typeof existingData.twoFactorEnabled !== 'boolean') {
                updatePayload.twoFactorEnabled = false;
              }
              if (typeof existingData.phoneVerified !== 'boolean') {
                updatePayload.phoneVerified = false;
              }
              if (typeof existingData.emailVerified !== 'boolean') {
                updatePayload.emailVerified = Boolean(activeUser.emailVerified);
              }
              if (
                existingData.role !== 'customer' &&
                existingData.role !== 'super_admin' &&
                existingData.role !== 'staff'
              ) {
                updatePayload.role = 'super_admin';
              }
              if (typeof existingData.balanceAoa !== 'number') updatePayload.balanceAoa = 0;
              if (typeof existingData.reservedAoa !== 'number') updatePayload.reservedAoa = 0;
              if (typeof existingData.balanceUsdt !== 'number') updatePayload.balanceUsdt = 0;
              if (typeof existingData.reservedUsdt !== 'number') updatePayload.reservedUsdt = 0;
            }

            currentOp = `updateDoc(users/${activeUser.uid})`;
            sentKeys = Object.keys(updatePayload);
            await withTimeout(
              updateDoc(userRef, updatePayload),
              20_000,
              'Tempo esgotado (20s) ao gravar os dados no Firestore. Verifica a ligação e se a base Firestore está ativa no projeto Firebase.',
            );
          }

          const notifId = makeSafeId('ntf');
          const notifPayload = {
            id: notifId,
            ownerId: activeUser.uid,
            title: 'KYC submetido para análise'.slice(0, 100),
            message: 'A equipa de conformidade irá analisar a tua identidade e fotografias.'.slice(0, 320),
            category: 'security' as const,
            read: false,
            createdAt: serverTimestamp(),
          };
          currentOp = `setDoc(notifications/${notifId})`;
          sentKeys = Object.keys(notifPayload);
          try {
            await withTimeout(
              setDoc(doc(db, 'notifications', notifId), notifPayload),
              10_000,
              'Tempo esgotado ao registar notificação.',
            );
          } catch (notifErr: unknown) {
            const notifCode =
              typeof notifErr === 'object' && notifErr !== null && 'code' in notifErr
                ? String((notifErr as { code?: unknown }).code)
                : '';
            console.warn('Notification write warning after KYC save:', {
              op: currentOp,
              code: notifCode,
              error: notifErr,
            });
          }
        } catch (fsErr: unknown) {
          const fsCode =
            typeof fsErr === 'object' && fsErr !== null && 'code' in fsErr
              ? String((fsErr as { code?: unknown }).code)
              : '';
          if (fsCode === 'permission-denied') {
            console.error('KYC Firestore permission-denied:', {
              op: currentOp,
              projectId: firebaseConfig.projectId,
              sentKeys,
              uid: activeUser.uid,
              email: resolvedEmail,
              emailVerified: activeUser.emailVerified,
              docDiagnostic,
              error: fsErr,
            });
            throw new Error(
              `Permissão negada em ${currentOp} (chaves: ${sentKeys.join(', ')}).${docDiagnostic} Verifica se o firestore.rules atualizado do projeto ${firebaseConfig.projectId} foi publicado no Firebase Console.`,
            );
          } else if (fsCode === 'unavailable') {
            throw new Error(
              `Não foi possível ligar ao Firestore durante ${currentOp}. Verifica a tua ligação à internet e tenta novamente.`,
            );
          } else {
            const errText = fsErr instanceof Error ? fsErr.message : String(fsErr);
            throw new Error(`Falha em ${currentOp}: ${errText}`);
          }
        }

        pushToast({ type: 'success', title: 'KYC submetido com sucesso.' });
      } catch (error: unknown) {
        const msg =
          error instanceof Error && error.message
            ? error.message
            : 'Erro ao processar submissão KYC.';
        pushToast({
          type: 'error',
          title: 'Falha no envio KYC',
          description: msg,
        });
        throw new Error(msg);
      }
    },
    [user, profile, lang, pushToast],
  );

  const markNotificationRead = useCallback(async (notifId: string) => {
    const cleanId = String(notifId || '').trim();
    if (!cleanId) return;
    // Optimistically reflect read state while Firestore commits.
    setNotifications((prev) => prev.map((n) => (n.id === cleanId ? { ...n, read: true } : n)));
    try {
      await updateDoc(doc(db, 'notifications', cleanId), { read: true });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `notifications/${cleanId}`);
    }
  }, []);

  const markAllNotificationsRead = useCallback(async () => {
    const unread = notifications.filter((n) => !n.read && n.id);
    if (unread.length === 0) return;
    setNotifications((prev) => prev.map((n) => (n.read ? n : { ...n, read: true })));
    try {
      // Chunk batches safely below Firestore's 500-op limit.
      for (let i = 0; i < unread.length; i += 400) {
        const chunk = unread.slice(i, i + 400);
        const batch = writeBatch(db);
        chunk.forEach((n) => batch.update(doc(db, 'notifications', n.id), { read: true }));
        await batch.commit();
      }
    } catch {
      // Fallback per-doc so a single legacy malformed notification never blocks the rest.
      const results = await Promise.allSettled(
        unread.map((n) => updateDoc(doc(db, 'notifications', n.id), { read: true })),
      );
      const firstRejected = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
      if (firstRejected) {
        handleFirestoreError(firstRejected.reason, OperationType.UPDATE, 'notifications');
      }
    }
  }, [notifications]);

  const createSupportTicket = useCallback(
    async ({
      subject,
      category,
      message,
    }: {
      subject: string;
      category: TicketCategory;
      message: string;
    }): Promise<string | null> => {
      if (!user || !profile) return null;
      const id = makeSafeId('tkt');
      const firstMsgId = makeSafeId('msg');
      const cleanMessage = message.trim().slice(0, 1000);
      try {
        await setDoc(doc(db, 'supportTickets', id), {
          id,
          ownerId: user.uid,
          userId: user.uid,
          ownerName: profile.fullName,
          ownerEmail: profile.email,
          userEmail: profile.email,
          subject: subject.trim().slice(0, 120),
          category,
          message: cleanMessage,
          status: 'open',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await setDoc(doc(db, 'supportTickets', id, 'messages', firstMsgId), {
          id: firstMsgId,
          sender: 'user',
          text: cleanMessage,
          timestamp: serverTimestamp(),
        });
        pushToast({ type: 'success', title: 'Atendimento iniciado com sucesso.' });
        return id;
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `supportTickets/${id}`);
        return null;
      }
    },
    [user, profile, pushToast],
  );

  const replyToSupportTicket = useCallback(
    async (ticketId: string, replyText: string): Promise<boolean> => {
      if (!user) return false;
      const clean = replyText.trim().slice(0, 1500);
      if (!clean) return false;
      const existing = tickets.find((t) => t.id === ticketId);
      if (!existing) return false;

      const msgId = makeSafeId('msg');
      try {
        await setDoc(doc(db, 'supportTickets', ticketId, 'messages', msgId), {
          id: msgId,
          sender: 'user',
          text: clean,
          timestamp: serverTimestamp(),
        });
        await updateDoc(doc(db, 'supportTickets', ticketId), {
          ...(existing.status === 'closed' || existing.status === 'resolved' ? { status: 'open' as TicketStatus } : {}),
          updatedAt: serverTimestamp(),
        });
        return true;
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `supportTickets/${ticketId}`);
        return false;
      }
    },
    [user, tickets],
  );

  const requestRefundForTx = useCallback(
    async (tx: TransactionRecord, reason: string) => {
      if (!user || !profile) return;
      const id = makeSafeId('rfd');
      try {
        await setDoc(doc(db, 'refunds', id), {
          id,
          transactionId: tx.id,
          ownerId: user.uid,
          ownerName: profile.fullName,
          amountAoa: Math.max(1, tx.amountAoa || tx.amountFrom || tx.amountUsdt * exchangeConfig.sellRateAoa),
          currency: tx.fromCurrency || 'AOA',
          reason: reason.trim().slice(0, 400) || 'Pedido de reembolso submetido pelo cliente.',
          status: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await createNotification(user.uid, 'Pedido de reembolso aberto', `Operação ${tx.reference} em revisão.`, 'refund');
        pushToast({ type: 'info', title: 'Pedido de reembolso submetido.' });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `refunds/${id}`);
      }
    },
    [user, profile, exchangeConfig.sellRateAoa, createNotification, pushToast],
  );

  // --- Admin Methods ---
  const updateExchangeConfig = useCallback(
    async (next: Partial<ExchangeConfig>, reason: string) => {
      if (!isAdmin || !user) return;
      const merged: ExchangeConfig = {
        ...DEFAULT_EXCHANGE_CONFIG,
        ...exchangeConfig,
        ...next,
        updatedBy: (user.email || user.uid).slice(0, 128),
        lastReason: reason.trim().slice(0, 300) || 'Atualização administrativa',
        updatedAt: serverTimestamp(),
      };
      try {
        await setDoc(doc(db, 'config', 'exchange'), merged, { merge: true });
        const tracked: (keyof ExchangeConfig)[] = [
          'buyRateAoa',
          'sellRateAoa',
          'conversionFeePct',
          'feePurchasePct',
          'feeVisaPct',
          'feeMastercardPct',
          'feeBankTransferPct',
          'feeSepaPct',
          'btcPriceUsd',
          'ethPriceUsd',
          'solPriceUsd',
          'bnbPriceUsd',
          'trxPriceUsd',
          'xrpPriceUsd',
          'isActive',
        ];
        const historyBatch = writeBatch(db);
        let hasHistory = false;
        tracked.forEach((key) => {
          if (next[key] !== undefined && String(next[key]) !== String(exchangeConfig[key])) {
            const logId = makeSafeId('rh');
            historyBatch.set(doc(db, 'rateHistory', logId), {
              id: logId,
              field: String(key),
              previousValue: String(exchangeConfig[key]),
              newValue: String(next[key]),
              reason: merged.lastReason,
              changedBy: user.uid,
              changedByEmail: (user.email || 'admin@moneypay').slice(0, 160),
              createdAt: serverTimestamp(),
            });
            hasHistory = true;
          }
        });
        if (hasHistory) {
          await historyBatch.commit();
        }
        setExchangeConfig(merged);
        await writeAuditLog('UPDATE_EXCHANGE', 'config/exchange', merged.lastReason);
        await refreshAdminData();
        pushToast({ type: 'success', title: 'Câmbios, taxas e limites atualizados.' });
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, 'config/exchange');
      }
    },
    [isAdmin, user, exchangeConfig, writeAuditLog, refreshAdminData, pushToast],
  );

  const updatePlatformRates = useCallback(
    async (spreadPercent: number, active = true) => {
      if (!isSuperAdmin || !user) {
        pushToast({ type: 'error', title: 'Acesso restrito ao Super Administrador.' });
        return;
      }
      const safeSpread = Math.max(0, Math.min(20, Number(spreadPercent) || 0));
      try {
        const payload: PlatformRatesConfig = {
          spreadPercent: safeSpread,
          active,
          updatedBy: user.email || user.uid,
          updatedAt: serverTimestamp(),
        };
        await setDoc(doc(db, 'platformSettings', 'rates'), payload, { merge: true });
        setPlatformRates((prev) => ({ ...prev, ...payload }));
        await writeAuditLog('UPDATE_PLATFORM_RATES', 'platformSettings/rates', `spreadPercent=${safeSpread}%`);
        pushToast({ type: 'success', title: `Spread do motor de cartão atualizado (${safeSpread}%).` });
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, 'platformSettings/rates');
      }
    },
    [isSuperAdmin, user, writeAuditLog, pushToast],
  );

  const updateNetworkConfig = useCallback(
    async (network: NetworkConfig) => {
      if (!hasPermission('manage_rates')) return;
      try {
        await setDoc(doc(db, 'networks', network.id), { ...network, updatedAt: serverTimestamp() });
        setNetworks((prev) => prev.map((n) => (n.id === network.id ? network : n)));
        await writeAuditLog('UPDATE_NETWORK', `networks/${network.id}`, `enabled=${network.enabled}`);
        pushToast({ type: 'success', title: `Rede ${network.code} atualizada.` });
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `networks/${network.id}`);
      }
    },
    [hasPermission, writeAuditLog, pushToast],
  );

  const updateBankDetails = useCallback(
    async (details: BankDetailsConfig) => {
      if (!hasPermission('manage_banks')) return;
      try {
        await setDoc(doc(db, 'config', 'bankDetails'), { ...details, updatedAt: serverTimestamp() });
        setBankDetails(details);
        await writeAuditLog('UPDATE_BANK_DETAILS', 'config/bankDetails', details.bankName);
        pushToast({ type: 'success', title: 'Dados bancários e SEPA atualizados.' });
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, 'config/bankDetails');
      }
    },
    [hasPermission, writeAuditLog, pushToast],
  );

  const triggerAdminNotificationEmail = useCallback(
    async (payload: Record<string, unknown>) => {
      try {
        const currentUser = auth.currentUser;
        if (!currentUser) {
          console.error('[ADMIN EMAIL] Sessão Firebase Auth indisponível para envio de e-mail administrativo.');
          return;
        }
        const idToken = await currentUser.getIdToken();
        if (!idToken) {
          console.error('[ADMIN EMAIL] Falha ao obter Firebase ID Token para notificação administrativa.');
          return;
        }
        const res = await fetch('/api/notifications/send-admin-email', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify(payload),
        });
        const responseData = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        if (!res.ok) {
          console.error('[ADMIN EMAIL] Erro retornado por /api/notifications/send-admin-email:', {
            status: res.status,
            response: responseData,
          });
          return;
        }
        if (responseData.sent === false) {
          console.warn('[ADMIN EMAIL] E-mail administrativo não enviado:', responseData);
        }
      } catch (err) {
        console.error('[ADMIN EMAIL] Erro de rede ao chamar /api/notifications/send-admin-email:', err);
      }
    },
    [],
  );

  const adminUpdateTransactionStatus = useCallback(
    async (
      tx: TransactionRecord,
      nextStatus: TransactionStatus,
      options?: { txid?: string; notes?: string },
    ) => {
      if (!hasPermission('manage_deposits') && !hasPermission('manage_withdrawals')) {
        pushToast({ type: 'error', title: 'Sem permissão para gerir esta operação.' });
        return;
      }
      let quarantinedInfo: { amount: number; currency: string; hours: number } | null = null;
      let emailPayload: Record<string, unknown> | null = null;
      try {
        await runTransaction(db, async (trx) => {
          const txRef = doc(db, 'transactions', tx.id);
          const txSnap = await trx.get(txRef);
          if (!txSnap.exists()) throw new Error('Transação não encontrada.');
          const liveTx = txSnap.data() as TransactionRecord;
          if (liveTx.status === 'completed' && nextStatus === 'completed') {
            throw new Error('Esta transação já foi concluída anteriormente.');
          }
          if (['rejected', 'cancelled', 'returned'].includes(liveTx.status) && nextStatus !== liveTx.status) {
            throw new Error(`Transação já encerrada com estado "${liveTx.status}".`);
          }

          const userRef = doc(db, 'users', liveTx.ownerId);
          const userSnap = await trx.get(userRef);
          if (!userSnap.exists()) throw new Error('Cliente não encontrado.');
          const cur = userSnap.data() as UserProfile;

          const targetCurr = (liveTx.toCurrency || (liveTx.type === 'deposit' ? 'AOA' : 'USDT')).toUpperCase();
          const isExternalCardDeposit =
            (liveTx.type === 'deposit' || liveTx.type === 'buy_crypto') &&
            (liveTx.method === 'visa' || liveTx.method === 'mastercard');
          const quarantineEnabled = platformFees.cardQuarantineEnabled !== false;
          const quarantineThresholdUsd = Math.max(0, Number(platformFees.cardQuarantineThresholdUsd ?? 50));
          const quarantineHours = Math.max(1, Number(platformFees.cardQuarantineHours ?? 24));
          const usdEq = Number(liveTx.netAmount) * getAssetUsdValue(targetCurr, exchangeConfig);
          const shouldQuarantine =
            nextStatus === 'completed' &&
            liveTx.status !== 'completed' &&
            isExternalCardDeposit &&
            quarantineEnabled &&
            usdEq >= quarantineThresholdUsd;

          trx.update(txRef, {
            status: nextStatus,
            reviewedBy: (user?.email || user?.uid || 'admin').slice(0, 160),
            ...(options?.txid !== undefined ? { txid: options.txid.slice(0, 128) } : {}),
            ...(options?.notes !== undefined
              ? { notes: options.notes.slice(0, 300) }
              : shouldQuarantine
              ? { notes: `Em análise de segurança (Cartão · Quarentena ${quarantineHours}h)`.slice(0, 300) }
              : {}),
            updatedAt: serverTimestamp(),
          });

          if (liveTx.type === 'deposit' || liveTx.type === 'buy_crypto') {
            if (nextStatus === 'completed' && liveTx.status !== 'completed') {
              if (shouldQuarantine) {
                const patch = buildWalletUpdate(cur, targetCurr, 0, -liveTx.netAmount);
                const digits = targetCurr === 'BTC' ? 8 : walletDecimals(targetCurr);
                const nextLockedMap = { ...(cur.lockedBalances || {}) };
                nextLockedMap[targetCurr] = Number(
                  (Number(nextLockedMap[targetCurr] ?? 0) + liveTx.netAmount).toFixed(digits),
                );
                const nextQuarantineAmounts = { ...(cur.cardQuarantineAmounts || {}) };
                nextQuarantineAmounts[targetCurr] = Number(
                  (Number(nextQuarantineAmounts[targetCurr] ?? 0) + liveTx.netAmount).toFixed(digits),
                );
                const nextQuarantineUntil = { ...(cur.cardQuarantineUntil || {}) };
                nextQuarantineUntil[targetCurr] = new Date(
                  Date.now() + quarantineHours * 3600 * 1000,
                ).toISOString();

                trx.update(userRef, {
                  ...patch,
                  lockedBalances: nextLockedMap,
                  cardQuarantineAmounts: nextQuarantineAmounts,
                  cardQuarantineUntil: nextQuarantineUntil,
                  updatedAt: serverTimestamp(),
                });

                const ledgerId = makeSafeId('ldg_quar');
                trx.set(doc(db, 'ledgerEntries', ledgerId), {
                  id: ledgerId,
                  operationId: `quar_${liveTx.id}`.slice(0, 128),
                  entryType: 'authorized_adjustment',
                  direction: 'LOCK',
                  channel: 'CARD_QUARANTINE',
                  debitAccount: `card_clearing:${targetCurr}`,
                  creditAccount: `user:${liveTx.ownerId}:${targetCurr}:locked`,
                  asset: targetCurr.slice(0, 12),
                  amount: Number(liveTx.netAmount),
                  environment: liveTx.environment || environment,
                  reference: `QUAR-${liveTx.reference}`.slice(0, 80),
                  ownerId: liveTx.ownerId,
                  description: `Quarentena automática de cartão (${liveTx.method.toUpperCase()} · ${quarantineHours}h) >= $${quarantineThresholdUsd} USD`.slice(0, 300),
                  actorUid: user?.uid || 'admin',
                  actorEmail: (user?.email || 'admin@moneypay').slice(0, 160),
                  createdAt: serverTimestamp(),
                });
                quarantinedInfo = { amount: liveTx.netAmount, currency: targetCurr, hours: quarantineHours };
              } else {
                const patch = buildWalletUpdate(cur, targetCurr, liveTx.netAmount, -liveTx.netAmount);
                trx.update(userRef, { ...patch, updatedAt: serverTimestamp() });

                const ledgerId = makeSafeId('ldg_dep');
                trx.set(doc(db, 'ledgerEntries', ledgerId), {
                  id: ledgerId,
                  operationId: liveTx.id.slice(0, 128),
                  entryType: 'deposit',
                  direction: 'CREDIT',
                  channel: (liveTx.method || 'DEPOSIT').toUpperCase().slice(0, 24),
                  debitAccount: `customer:${liveTx.ownerId}:reserved:${targetCurr}`.slice(0, 120),
                  creditAccount: `customer:${liveTx.ownerId}:available:${targetCurr}`.slice(0, 120),
                  asset: targetCurr.slice(0, 12),
                  amount: Number(liveTx.netAmount),
                  environment: liveTx.environment || environment,
                  reference: (liveTx.reference || liveTx.id).slice(0, 80),
                  ownerId: liveTx.ownerId,
                  description: `Depósito aprovado (${liveTx.method}) · ${liveTx.netAmount} ${targetCurr}`.slice(0, 300),
                  actorUid: user?.uid || 'admin',
                  actorEmail: (user?.email || 'admin@moneypay').slice(0, 160),
                  createdAt: serverTimestamp(),
                });
              }
            } else if (
              (nextStatus === 'rejected' || nextStatus === 'failed' || nextStatus === 'cancelled') &&
              liveTx.status !== 'completed'
            ) {
              const patch = buildWalletUpdate(cur, targetCurr, 0, -liveTx.netAmount);
              trx.update(userRef, { ...patch, updatedAt: serverTimestamp() });
            }
          } else if (liveTx.type.startsWith('withdrawal_')) {
            const asset: WalletCurrency = liveTx.type.replace('withdrawal_', '').toUpperCase();
            const amt = liveTx.amountFrom || liveTx.amountUsdt || liveTx.netAmount;
            if (nextStatus === 'completed' && liveTx.status !== 'completed') {
              const patch = buildWalletUpdate(cur, asset, 0, -amt);
              trx.update(userRef, { ...patch, updatedAt: serverTimestamp() });

              const ledgerId = makeSafeId('ldg_wd');
              trx.set(doc(db, 'ledgerEntries', ledgerId), {
                id: ledgerId,
                operationId: liveTx.id.slice(0, 128),
                entryType: 'withdrawal',
                direction: 'DEBIT',
                channel: (liveTx.method || 'WITHDRAWAL').toUpperCase().slice(0, 24),
                debitAccount: `customer:${liveTx.ownerId}:reserved:${asset}`.slice(0, 120),
                creditAccount: `external:payout:${liveTx.method || asset}`.slice(0, 120),
                asset: asset.slice(0, 12),
                amount: Number(amt),
                environment: liveTx.environment || environment,
                reference: (liveTx.reference || liveTx.id).slice(0, 80),
                ownerId: liveTx.ownerId,
                description: `Levantamento liquidado (${liveTx.method}) · ${amt} ${asset}`.slice(0, 300),
                actorUid: user?.uid || 'admin',
                actorEmail: (user?.email || 'admin@moneypay').slice(0, 160),
                createdAt: serverTimestamp(),
              });
            } else if (
              (nextStatus === 'rejected' || nextStatus === 'failed' || nextStatus === 'returned' || nextStatus === 'cancelled') &&
              liveTx.status !== 'completed'
            ) {
              const patch = buildWalletUpdate(cur, asset, amt, -amt);
              trx.update(userRef, { ...patch, updatedAt: serverTimestamp() });
            }
          }
        });

        if (nextStatus === 'completed' && tx.status !== 'completed') {
          if (tx.type.startsWith('withdrawal_')) {
            const wdCurrency = tx.type.replace('withdrawal_', '').toUpperCase();
            const wdAmount = Number(tx.amountFrom || tx.amountUsdt || tx.netAmount || 0);
            const wdDestination =
              tx.destinationAddress ||
              tx.iban ||
              tx.beneficiaryName ||
              tx.bankName ||
              tx.proofNote ||
              tx.reference ||
              'Conta / Carteira de destino';
            if (wdAmount > 0 && wdCurrency) {
              emailPayload = {
                type: 'withdrawal_completed',
                targetUid: tx.ownerId,
                amount: wdAmount,
                currency: wdCurrency,
                destination: wdDestination,
                txHash: options?.txid || tx.txid || tx.reference || tx.id,
              };
            }
          } else if (tx.type === 'deposit' || tx.type === 'buy_crypto') {
            const depCurrency = (tx.toCurrency || (tx.type === 'deposit' ? 'AOA' : 'USDT')).toUpperCase();
            if (quarantinedInfo) {
              const qInfo = quarantinedInfo as { amount: number; currency: string; hours: number };
              emailPayload = {
                type: 'quarantine_alert',
                targetUid: tx.ownerId,
                amount: qInfo.amount,
                currency: qInfo.currency,
                reason: `Depósito via cartão sujeito a verificação preventiva de segurança (${qInfo.hours}h).`,
              };
            } else if (Number(tx.netAmount) > 0) {
              emailPayload = {
                type: 'deposit_confirmed',
                targetUid: tx.ownerId,
                amount: Number(tx.netAmount),
                currency: depCurrency,
                txId: tx.reference || tx.id,
              };
            }
          }
        }

        if (emailPayload) {
          void triggerAdminNotificationEmail(emailPayload);
        }

        await createNotification(
          tx.ownerId,
          quarantinedInfo
            ? `Em análise de segurança: ${tx.reference}`
            : `Estado atualizado: ${tx.reference}`,
          quarantinedInfo
            ? `Depósito via cartão de ${(quarantinedInfo as { amount: number; currency: string; hours: number }).amount} ${(quarantinedInfo as { amount: number; currency: string; hours: number }).currency} creditado em saldo bloqueado para revisão (${(quarantinedInfo as { amount: number; currency: string; hours: number }).hours}h).`
            : `A operação passou para "${nextStatus}".`,
          tx.type.startsWith('withdrawal') ? 'withdrawal' : 'deposit',
        );
        await writeAuditLog(
          'ADMIN_TX_STATUS',
          `transactions/${tx.id}`,
          quarantinedInfo ? `${tx.status} -> ${nextStatus} (CARD_QUARANTINE)` : `${tx.status} -> ${nextStatus}`,
        );
        await refreshAdminData();
        pushToast({
          type: quarantinedInfo ? 'warning' : 'success',
          title: quarantinedInfo
            ? `Operação ${tx.reference} aprovada em Quarentena de Cartão.`
            : `Operação ${tx.reference} atualizada com sucesso.`,
        });
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Erro ao atualizar operação.';
        pushToast({ type: 'error', title: 'Falha ao atualizar operação', description: msg });
        handleFirestoreError(error, OperationType.UPDATE, `transactions/${tx.id}`);
      }
    },
    [hasPermission, user, platformFees, exchangeConfig, environment, createNotification, writeAuditLog, refreshAdminData, pushToast, triggerAdminNotificationEmail],
  );

  const adminUpdateRefundStatus = useCallback(
    async (refund: RefundRequest, nextStatus: RefundStatus, adminNote: string) => {
      if (!isAdmin || !user) return;
      try {
        await updateDoc(doc(db, 'refunds', refund.id), {
          status: nextStatus,
          adminNote: adminNote.trim().slice(0, 400),
          reviewedBy: (user.email || user.uid).slice(0, 160),
          updatedAt: serverTimestamp(),
        });
        await createNotification(refund.ownerId, 'Atualização de reembolso', `${refund.id}: ${nextStatus}`, 'refund');
        await writeAuditLog('ADMIN_REFUND', `refunds/${refund.id}`, nextStatus);
        await refreshAdminData();
        pushToast({ type: 'success', title: 'Reembolso atualizado.' });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `refunds/${refund.id}`);
      }
    },
    [isAdmin, user, createNotification, writeAuditLog, refreshAdminData, pushToast],
  );

  const adminUpdateTicket = useCallback(
    async (ticketId: string, status: TicketStatus, adminReply: string) => {
      if (!isAdmin) return;
      try {
        const ticketRef = doc(db, 'supportTickets', ticketId);
        const snap = await getDoc(ticketRef);
        const existing = snap.data() as SupportTicket | undefined;
        const cleanReply = adminReply.trim().slice(0, 1500);

        if (cleanReply) {
          const msgId = makeSafeId('msg');
          await setDoc(doc(db, 'supportTickets', ticketId, 'messages', msgId), {
            id: msgId,
            sender: 'admin',
            text: cleanReply,
            timestamp: serverTimestamp(),
          });
        }

        await updateDoc(ticketRef, {
          status,
          ...(cleanReply ? { adminReply: cleanReply.slice(0, 1000) } : {}),
          updatedAt: serverTimestamp(),
        });
        if (existing?.ownerId && cleanReply) {
          await createNotification(
            existing.ownerId,
            'Resposta do Suporte MONEY PAY',
            `Nova resposta em "${existing.subject.slice(0, 35)}": ${cleanReply.slice(0, 90)}`,
            'system',
          );
        }
        await writeAuditLog('ADMIN_TICKET', `supportTickets/${ticketId}`, status);
        await refreshAdminData();
        pushToast({
          type: 'success',
          title: cleanReply ? 'Resposta enviada em tempo real.' : 'Estado do atendimento atualizado.',
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `supportTickets/${ticketId}`);
      }
    },
    [isAdmin, writeAuditLog, refreshAdminData, createNotification, pushToast],
  );

  const adminUpdateUserKyc = useCallback(
    async (targetUid: string, status: KycStatus) => {
      if (!isAdmin) return;
      try {
        const isApproved = status === 'verified' || status === 'approved';
        const updatePayload: Record<string, unknown> = {
          kycStatus: status,
          updatedAt: serverTimestamp(),
        };
        if (isApproved) {
          updatePayload.cardStatus = 'pending_issuance';
        }
        await updateDoc(doc(db, 'users', targetUid), updatePayload);
        if (isApproved || status === 'rejected') {
          void triggerAdminNotificationEmail({
            type: 'kyc_status',
            targetUid,
            status: isApproved ? 'approved' : 'rejected',
            ...(status === 'rejected'
              ? {
                  reason:
                    'Os documentos submetidos não puderam ser validados. Verifica a legibilidade e validade do documento no teu perfil.',
                }
              : {}),
          });
        }
        await createNotification(
          targetUid,
          isApproved ? 'KYC aprovado' : 'Atualização KYC',
          isApproved
            ? 'Identidade aprovada! O teu cartão digital MONEY PAY já está disponível no painel.'
            : `Estado do teu KYC: ${status}.`,
          'security',
        );
        await writeAuditLog('ADMIN_KYC', `users/${targetUid}`, status);
        await refreshAdminData();
        pushToast({ type: 'success', title: `KYC atualizado: ${status}.` });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `users/${targetUid}`);
      }
    },
    [isAdmin, createNotification, writeAuditLog, refreshAdminData, pushToast, triggerAdminNotificationEmail],
  );

  const adminUpdateUserCard = useCallback(
    async (
      targetUid: string,
      cardStatus: CardStatus,
      options?: { last4?: string; expiry?: string; issuerAuthorized?: boolean },
    ) => {
      if (!isAdmin) return;
      try {
        const cleanLast4 = options?.last4 ? options.last4.replace(/\D/g, '').slice(-4) : undefined;
        await updateDoc(doc(db, 'users', targetUid), {
          cardStatus,
          cardFrozen: cardStatus === 'frozen',
          ...(cleanLast4 !== undefined ? { cardLast4: cleanLast4 } : {}),
          ...(options?.expiry !== undefined ? { cardExpiry: options.expiry.slice(0, 10) } : {}),
          ...(options?.issuerAuthorized !== undefined ? { cardIssuerAuthorized: options.issuerAuthorized } : {}),
          updatedAt: serverTimestamp(),
        });
        await createNotification(targetUid, 'Atualização do cartão digital', `Estado do cartão: ${cardStatus}.`, 'card');
        await writeAuditLog('ADMIN_CARD', `users/${targetUid}`, cardStatus);
        await refreshAdminData();
        pushToast({ type: 'success', title: 'Estado do cartão atualizado.' });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `users/${targetUid}`);
      }
    },
    [isAdmin, createNotification, writeAuditLog, refreshAdminData, pushToast],
  );

  const adminToggleAccountFreeze = useCallback(
    async (
      targetUid: string,
      freeze: boolean,
      reason: string,
    ): Promise<{ ok: boolean; note: string }> => {
      if (!isAdmin || !user) {
        return { ok: false, note: 'Apenas administradores podem congelar/descongelar contas.' };
      }
      const cleanReason = reason.trim().slice(0, 260);
      if (freeze && !cleanReason) {
        return { ok: false, note: 'Indique o motivo obrigatório para congelar a conta.' };
      }
      const staffEmail = (user.email || user.uid).slice(0, 160);
      try {
        await updateDoc(doc(db, 'users', targetUid), {
          accountFrozen: freeze,
          freezeReason: freeze ? cleanReason : '',
          frozenAt: freeze ? serverTimestamp() : null,
          frozenBy: freeze ? staffEmail : '',
          updatedAt: serverTimestamp(),
        });
        await writeAuditLog(
          freeze ? 'ACCOUNT_FROZEN' : 'ACCOUNT_UNFROZEN',
          `users/${targetUid}`,
          freeze ? cleanReason : `Descongelada por ${staffEmail}`,
        );
        await createNotification(
          targetUid,
          freeze ? 'Conta congelada por segurança' : 'Conta descongelada',
          freeze
            ? `A sua conta foi temporariamente congelada (${cleanReason}). Contacte o Suporte IA ou Humano.`
            : 'A sua conta foi reativada e todas as operações estão novamente disponíveis.',
          'security',
        );
        await refreshAdminData();
        const note = freeze
          ? 'Conta congelada com sucesso. Todas as saídas de fundos foram bloqueadas.'
          : 'Conta descongelada com sucesso.';
        pushToast({ type: freeze ? 'warning' : 'success', title: note });
        return { ok: true, note };
      } catch (err) {
        const code = (err as { code?: string })?.code ? ` (${(err as { code?: string }).code})` : '';
        const msg = err instanceof Error ? err.message : String(err);
        const note = `Erro Firestore${code}: ${msg}`;
        pushToast({ type: 'error', title: 'Falha ao atualizar estado da conta', description: note });
        return { ok: false, note };
      }
    },
    [isAdmin, user, writeAuditLog, createNotification, refreshAdminData, pushToast],
  );

  const adminFraudBalanceAction = useCallback(
    async ({
      targetUid,
      currency,
      amount,
      mode,
      reason,
    }: {
      targetUid: string;
      currency: 'USD' | 'AOA' | 'USDT' | 'USDC' | 'EUR' | 'BTC';
      amount: number;
      mode: 'hold' | 'release';
      reason: string;
    }): Promise<{ ok: boolean; note: string }> => {
      if (!isAdmin || !user) {
        return { ok: false, note: 'Apenas administradores podem bloquear ou libertar saldos.' };
      }
      const cleanReason = reason.trim().slice(0, 220);
      if (!cleanReason) {
        return { ok: false, note: 'O motivo é obrigatório para registar no ledger imutável.' };
      }
      const digits = currency === 'BTC' ? 8 : 2;
      const safeAmount = Number(Number(amount).toFixed(digits));
      if (!Number.isFinite(safeAmount) || safeAmount <= 0) {
        return { ok: false, note: 'Insira um montante válido superior a zero.' };
      }

      const staffEmail = (user.email || user.uid).slice(0, 160);
      const fraudType = mode === 'hold' ? 'FRAUD_HOLD' : 'FRAUD_RELEASE';
      const ledgerId = makeSafeId(mode === 'hold' ? 'fhold' : 'frel');
      const refCode = `${mode === 'hold' ? 'FHOLD' : 'FREL'}-${Date.now().toString(36).toUpperCase()}`.slice(0, 80);

      try {
        await runTransaction(db, async (trx) => {
          const userRef = doc(db, 'users', targetUid);
          const userSnap = await trx.get(userRef);
          if (!userSnap.exists()) throw new Error('Utilizador não encontrado.');
          const cur = userSnap.data() as UserProfile;

          const curAvail = getWalletBalance(cur, currency);
          const curLockedMap = { ...(cur.lockedBalances || {}) };
          const curLocked = Number(curLockedMap[currency] ?? 0);
          const fields = walletFieldNames(currency);
          if (!fields) throw new Error(`Moeda ${currency} não suportada.`);

          const userPatch: Record<string, unknown> = { updatedAt: serverTimestamp() };

          if (mode === 'hold') {
            if (curAvail < safeAmount) {
              throw new Error(`Saldo disponível insuficiente em ${currency} (${curAvail.toFixed(digits)}).`);
            }
            userPatch[fields.avail as string] = Number(Math.max(0, curAvail - safeAmount).toFixed(digits));
            curLockedMap[currency] = Number((curLocked + safeAmount).toFixed(digits));
            userPatch.lockedBalances = curLockedMap;
          } else {
            if (curLocked < safeAmount) {
              throw new Error(`Saldo bloqueado insuficiente em ${currency} (${curLocked.toFixed(digits)}).`);
            }
            userPatch[fields.avail as string] = Number((curAvail + safeAmount).toFixed(digits));
            curLockedMap[currency] = Number(Math.max(0, curLocked - safeAmount).toFixed(digits));
            userPatch.lockedBalances = curLockedMap;

            if (cur.cardQuarantineAmounts && Number(cur.cardQuarantineAmounts[currency] ?? 0) > 0) {
              const nextQuar = { ...cur.cardQuarantineAmounts };
              const nextVal = Number(Math.max(0, Number(nextQuar[currency] ?? 0) - safeAmount).toFixed(digits));
              nextQuar[currency] = nextVal;
              userPatch.cardQuarantineAmounts = nextQuar;
              if (nextVal <= 0 && cur.cardQuarantineUntil) {
                const nextUntil = { ...cur.cardQuarantineUntil };
                delete nextUntil[currency];
                userPatch.cardQuarantineUntil = nextUntil;
              }
            }
          }

          trx.update(userRef, userPatch);
          trx.set(doc(db, 'ledgerEntries', ledgerId), {
            id: ledgerId,
            operationId: `fraud_${ledgerId}`.slice(0, 128),
            entryType: 'authorized_adjustment',
            direction: mode === 'hold' ? 'LOCK' : 'UNLOCK',
            channel: fraudType,
            debitAccount:
              mode === 'hold'
                ? `user:${targetUid}:${currency}:available`
                : `user:${targetUid}:${currency}:locked`,
            creditAccount:
              mode === 'hold'
                ? `user:${targetUid}:${currency}:locked`
                : `user:${targetUid}:${currency}:available`,
            asset: currency,
            amount: safeAmount,
            environment,
            reference: refCode,
            ownerId: targetUid,
            description: `[${fraudType}] ${cleanReason} (por ${staffEmail})`.slice(0, 300),
            actorUid: user.uid,
            actorEmail: staffEmail,
            createdAt: serverTimestamp(),
          });
        });

        await writeAuditLog(
          fraudType,
          `users/${targetUid}`,
          `${currency} ${safeAmount.toFixed(digits)} · ${cleanReason} (${staffEmail})`,
        );
        await createNotification(
          targetUid,
          mode === 'hold' ? `Saldo bloqueado (${currency})` : `Saldo libertado (${currency})`,
          mode === 'hold'
            ? `${safeAmount.toFixed(digits)} ${currency} foram movidos para saldo bloqueado em análise de segurança. Motivo: ${cleanReason}.`
            : `${safeAmount.toFixed(digits)} ${currency} foram libertados para o seu saldo disponível. Motivo: ${cleanReason}.`,
          'security',
        );
        await refreshAdminData();
        const note =
          mode === 'hold'
            ? `${safeAmount.toFixed(digits)} ${currency} bloqueados com sucesso (FRAUD_HOLD registado no ledger).`
            : `${safeAmount.toFixed(digits)} ${currency} libertados com sucesso (FRAUD_RELEASE registado no ledger).`;
        pushToast({ type: mode === 'hold' ? 'warning' : 'success', title: note });
        return { ok: true, note };
      } catch (err) {
        const code = (err as { code?: string })?.code ? ` (${(err as { code?: string }).code})` : '';
        const msg = err instanceof Error ? err.message : String(err);
        const note = `Erro Firestore${code}: ${msg}`;
        pushToast({ type: 'error', title: 'Falha na operação anti-fraude', description: note });
        return { ok: false, note };
      }
    },
    [isAdmin, user, environment, writeAuditLog, createNotification, refreshAdminData, pushToast],
  );

  const adminFraudSeizureAction = useCallback(
    async ({
      targetUid,
      currency,
      amount,
      reason,
    }: {
      targetUid: string;
      currency: 'USD' | 'AOA' | 'USDT' | 'USDC' | 'EUR' | 'BTC';
      amount: number;
      reason: string;
    }): Promise<{ ok: boolean; note: string }> => {
      if (!isSuperAdmin || !user) {
        return {
          ok: false,
          note: 'Apenas o Master Admin autenticado pode executar apreensão de saldo (FRAUD_SEIZURE).',
        };
      }
      const cleanReason = reason.trim().slice(0, 180);
      if (!cleanReason) {
        return {
          ok: false,
          note: 'O motivo obrigatório deve ser indicado para registar no ledger imutável.',
        };
      }
      const digits = currency === 'BTC' ? 8 : 2;
      const safeAmount = Number(Number(amount).toFixed(digits));
      if (!Number.isFinite(safeAmount) || safeAmount <= 0) {
        return { ok: false, note: 'Insira um montante válido superior a zero.' };
      }

      const staffEmail = (user.email || user.uid).slice(0, 160);
      const ledgerId = makeSafeId('fseiz');
      const refCode = `FSEIZ-${Date.now().toString(36).toUpperCase()}`.slice(0, 80);

      try {
        const masterAdminUid = user.uid;
        const MASTER_ADMIN_EMAIL = staffEmail;
        if (!masterAdminUid) {
          return {
            ok: false,
            note: 'UID do Master Admin não disponível na sessão atual.',
          };
        }
        if (targetUid === masterAdminUid) {
          return {
            ok: false,
            note: 'Não é permitido transferir saldo bloqueado da conta mestra para ela própria.',
          };
        }

        await runTransaction(db, async (trx) => {
          const suspectRef = doc(db, 'users', targetUid);
          const masterRef = doc(db, 'users', masterAdminUid);
          const suspectSnap = await trx.get(suspectRef);
          const masterSnap = await trx.get(masterRef);

          if (!suspectSnap.exists()) throw new Error('Utilizador suspeito não encontrado.');
          if (!masterSnap.exists()) {
            throw new Error('Conta do Master Admin não encontrada no Firestore.');
          }

          const suspect = suspectSnap.data() as UserProfile;
          const master = masterSnap.data() as UserProfile;
          const fields = walletFieldNames(currency);
          if (!fields) throw new Error(`Moeda ${currency} não suportada.`);

          const curLockedMap = { ...(suspect.lockedBalances || {}) };
          const curLocked = Number(curLockedMap[currency] ?? 0);
          if (curLocked < safeAmount) {
            throw new Error(
              `Saldo bloqueado insuficiente em ${currency} (bloqueado: ${curLocked.toFixed(digits)}).`,
            );
          }

          const masterAvail = getWalletBalance(master, currency);
          const suspectPatch: Record<string, unknown> = {
            updatedAt: serverTimestamp(),
          };
          curLockedMap[currency] = Number(Math.max(0, curLocked - safeAmount).toFixed(digits));
          suspectPatch.lockedBalances = curLockedMap;

          if (suspect.cardQuarantineAmounts && Number(suspect.cardQuarantineAmounts[currency] ?? 0) > 0) {
            const nextQuar = { ...suspect.cardQuarantineAmounts };
            const nextVal = Number(Math.max(0, Number(nextQuar[currency] ?? 0) - safeAmount).toFixed(digits));
            nextQuar[currency] = nextVal;
            suspectPatch.cardQuarantineAmounts = nextQuar;
            if (nextVal <= 0 && suspect.cardQuarantineUntil) {
              const nextUntil = { ...suspect.cardQuarantineUntil };
              delete nextUntil[currency];
              suspectPatch.cardQuarantineUntil = nextUntil;
            }
          }

          const masterPatch: Record<string, unknown> = {
            [fields.avail as string]: Number((masterAvail + safeAmount).toFixed(digits)),
            updatedAt: serverTimestamp(),
          };

          trx.update(suspectRef, suspectPatch);
          trx.update(masterRef, masterPatch);
          trx.set(doc(db, 'ledgerEntries', ledgerId), {
            id: ledgerId,
            operationId: `seizure_${ledgerId}`.slice(0, 128),
            entryType: 'authorized_adjustment',
            direction: 'DEBIT',
            channel: 'FRAUD_SEIZURE',
            debitAccount: `user:${targetUid}:${currency}:locked`.slice(0, 120),
            creditAccount: `admin:${MASTER_ADMIN_EMAIL}:${currency}:avail`.slice(0, 120),
            asset: currency,
            amount: safeAmount,
            environment,
            reference: refCode,
            ownerId: targetUid,
            description: `[FRAUD_SEIZURE] fromUid=${targetUid} toAdminEmail=${MASTER_ADMIN_EMAIL} | ${cleanReason}`.slice(0, 300),
            actorUid: user.uid,
            actorEmail: staffEmail,
            createdAt: serverTimestamp(),
          });
        });

        await writeAuditLog(
          'FRAUD_SEIZURE',
          `users/${targetUid}`,
          `${currency} ${safeAmount.toFixed(digits)} -> ${MASTER_ADMIN_EMAIL} · ${cleanReason} (${staffEmail})`,
        );
        await createNotification(
          targetUid,
          'Análise de segurança encerrada',
          `A análise de segurança da sua conta foi encerrada. O montante bloqueado de ${safeAmount.toFixed(digits)} ${currency} foi transferido para tesouraria/cobertura de estorno. Motivo: ${cleanReason}.`,
          'security',
        );
        await refreshAdminData();
        const note = `${safeAmount.toFixed(digits)} ${currency} transferidos do saldo bloqueado para ${MASTER_ADMIN_EMAIL} (FRAUD_SEIZURE registado no ledger).`;
        pushToast({ type: 'warning', title: note });
        return { ok: true, note };
      } catch (err) {
        const code = (err as { code?: string })?.code ? ` (${(err as { code?: string }).code})` : '';
        const msg = err instanceof Error ? err.message : String(err);
        const note = `Erro Firestore${code}: ${msg}`;
        pushToast({ type: 'error', title: 'Falha na transferência FRAUD_SEIZURE', description: note });
        return { ok: false, note };
      }
    },
    [isSuperAdmin, user, allUsers, environment, writeAuditLog, createNotification, refreshAdminData, pushToast],
  );

  const adminAdjustUserBalance = useCallback(
    async ({
      targetUid,
      currency,
      amount,
      reason,
    }: {
      targetUid: string;
      currency: WalletCurrency;
      amount: number;
      reason: string;
    }): Promise<{ ok: boolean; note: string }> => {
      if ((!isSuperAdmin && !hasPermission('manage_deposits') && !hasPermission('manage_withdrawals')) || !user) {
        return { ok: false, note: 'Sem permissão para creditar ou ajustar saldos.' };
      }
      const cleanReason = reason.trim().slice(0, 220);
      if (!cleanReason) {
        return { ok: false, note: 'O motivo obrigatório deve ser indicado.' };
      }
      const upperCurr = currency.trim().toUpperCase() as WalletCurrency;
      const digits = walletDecimals(upperCurr);
      const safeAmount = Number(Number(amount).toFixed(digits));
      if (!Number.isFinite(safeAmount) || safeAmount === 0) {
        return { ok: false, note: 'Insira um montante válido diferente de zero.' };
      }

      const isCredit = safeAmount > 0;
      const absAmount = Math.abs(safeAmount);
      const staffEmail = (user.email || user.uid).slice(0, 160);
      const ledgerId = makeSafeId('adj');
      const refCode = `ADJ-${Date.now().toString(36).toUpperCase()}`.slice(0, 80);

      try {
        await runTransaction(db, async (trx) => {
          const userRef = doc(db, 'users', targetUid);
          const userSnap = await trx.get(userRef);
          if (!userSnap.exists()) throw new Error('Utilizador não encontrado.');
          const cur = userSnap.data() as UserProfile;

          const curAvail = getWalletBalance(cur, upperCurr);
          if (!isCredit && curAvail < absAmount) {
            throw new Error(`Saldo insuficiente em ${upperCurr} (${curAvail.toFixed(digits)}).`);
          }

          const walletPatch = buildWalletUpdate(cur, upperCurr, safeAmount, 0);
          trx.update(userRef, {
            ...walletPatch,
            updatedAt: serverTimestamp(),
          });

          trx.set(doc(db, 'ledgerEntries', ledgerId), {
            id: ledgerId,
            operationId: `adj_${ledgerId}`.slice(0, 128),
            entryType: 'authorized_adjustment',
            direction: isCredit ? 'CREDIT' : 'DEBIT',
            channel: 'ADMIN_ADJUSTMENT',
            debitAccount: isCredit
              ? `admin:treasury:${upperCurr}`.slice(0, 120)
              : `customer:${targetUid}:available:${upperCurr}`.slice(0, 120),
            creditAccount: isCredit
              ? `customer:${targetUid}:available:${upperCurr}`.slice(0, 120)
              : `admin:treasury:${upperCurr}`.slice(0, 120),
            asset: upperCurr.slice(0, 12),
            amount: absAmount,
            environment,
            reference: refCode,
            ownerId: targetUid,
            description: `[ADMIN_ADJUSTMENT] ${isCredit ? '+' : '-'}${absAmount.toFixed(digits)} ${upperCurr} · ${cleanReason} (por ${staffEmail})`.slice(0, 300),
            actorUid: user.uid,
            actorEmail: staffEmail,
            createdAt: serverTimestamp(),
          });
        });

        await writeAuditLog(
          'ADMIN_BALANCE_ADJUSTMENT',
          `users/${targetUid}`,
          `${isCredit ? '+' : '-'}${absAmount.toFixed(digits)} ${upperCurr} · ${cleanReason} (${staffEmail})`,
        );
        await createNotification(
          targetUid,
          isCredit ? `Crédito de saldo (${upperCurr})` : `Ajuste de saldo (${upperCurr})`,
          isCredit
            ? `Foram creditados ${absAmount.toFixed(digits)} ${upperCurr} na sua carteira. Motivo: ${cleanReason}.`
            : `Foi efetuado um débito administrativo de ${absAmount.toFixed(digits)} ${upperCurr}. Motivo: ${cleanReason}.`,
          isCredit ? 'deposit' : 'system',
        );
        await refreshAdminData();
        const note = `${isCredit ? '+' : '-'}${absAmount.toFixed(digits)} ${upperCurr} aplicados com sucesso e registados no Ledger.`;
        pushToast({ type: 'success', title: 'Saldo ajustado com sucesso', description: note });
        return { ok: true, note };
      } catch (err) {
        const code = (err as { code?: string })?.code ? ` (${(err as { code?: string }).code})` : '';
        const msg = err instanceof Error ? err.message : String(err);
        const note = `Erro Firestore${code}: ${msg}`;
        pushToast({ type: 'error', title: 'Falha ao ajustar saldo', description: note });
        return { ok: false, note };
      }
    },
    [isSuperAdmin, hasPermission, user, environment, writeAuditLog, createNotification, refreshAdminData, pushToast],
  );

  const adminRequestTreasuryWithdrawal = useCallback(
    async ({
      amountAoa,
      bankName,
      iban,
      reason,
      maxOwnFundsAvailable,
    }: {
      amountAoa: number;
      bankName: string;
      iban: string;
      reason: string;
      maxOwnFundsAvailable: number;
    }): Promise<boolean> => {
      if (!isAdmin || !user) return false;
      if (amountAoa <= 0 || amountAoa > maxOwnFundsAvailable) {
        pushToast({
          type: 'error',
          title: 'Excede fundos próprios disponíveis',
          description: 'Nunca é permitido movimentar fundos de clientes ou reservados.',
        });
        return false;
      }
      const id = makeSafeId('tw');
      try {
        await setDoc(doc(db, 'treasuryWithdrawals', id), {
          id,
          adminUid: user.uid,
          adminEmail: (user.email || 'admin@moneypay').slice(0, 160),
          amountAoa,
          bankName: bankName.trim().slice(0, 100),
          iban: iban.trim().slice(0, 64),
          status: 'pending',
          reason: reason.trim().slice(0, 300),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await writeAuditLog('TREASURY_WITHDRAWAL', `treasuryWithdrawals/${id}`, `${amountAoa} AOA`);
        await refreshAdminData();
        pushToast({ type: 'success', title: 'Levantamento empresarial registado.' });
        return true;
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `treasuryWithdrawals/${id}`);
      }
    },
    [isAdmin, user, writeAuditLog, refreshAdminData, pushToast],
  );

  const adminUpdateTreasuryStatus = useCallback(
    async (withdrawalId: string, status: 'processing' | 'completed' | 'cancelled') => {
      if (!isAdmin) return;
      try {
        await updateDoc(doc(db, 'treasuryWithdrawals', withdrawalId), {
          status,
          updatedAt: serverTimestamp(),
        });
        await writeAuditLog('TREASURY_STATUS', `treasuryWithdrawals/${withdrawalId}`, status);
        await refreshAdminData();
        pushToast({ type: 'success', title: 'Levantamento atualizado.' });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `treasuryWithdrawals/${withdrawalId}`);
      }
    },
    [isAdmin, writeAuditLog, refreshAdminData, pushToast],
  );

  // --- Staff Management (Super Admin only; NEVER stores plaintext passwords in Firestore) ---
  const createStaffMember = useCallback(
    async ({
      fullName,
      email,
      phone,
      role,
      permissions,
      status,
    }: {
      fullName: string;
      email: string;
      phone: string;
      role: StaffRole;
      permissions: StaffPermission[];
      tempPassword?: string;
      status: StaffStatus;
    }): Promise<{ ok: boolean; note: string }> => {
      const currentUser = auth.currentUser || user;
      if (!isSuperAdmin || !currentUser) {
        return { ok: false, note: 'Apenas o Master Admin pode adicionar funcionários.' };
      }
      if (role === 'super_admin') {
        return { ok: false, note: 'Não é permitido atribuir a função de Master Admin / Super Admin a outra conta.' };
      }
      const cleanName = fullName.trim().slice(0, 120);
      const cleanEmail = email.trim().toLowerCase().slice(0, 160);
      const cleanPhone = phone.trim().slice(0, 32);
      if (!cleanEmail || !cleanName) {
        return { ok: false, note: 'Preenche o nome completo e o email.' };
      }
      const memberId = `stf_${cleanEmail.replace(/[^a-z0-9]/g, '_').slice(0, 80)}`;
      const isActive = status !== 'blocked';
      const safePerms = permissions.filter((p) => p !== 'manage_staff');

      try {
        const payload: Record<string, unknown> = {
          name: cleanName,
          email: cleanEmail,
          role,
          permissions: safePerms,
          active: isActive,
          createdAt: serverTimestamp(),
          createdBy: (currentUser.email || currentUser.uid).slice(0, 160),
          updatedAt: serverTimestamp(),
        };
        if (cleanPhone) {
          payload.phone = cleanPhone;
        }
        await setDoc(doc(db, 'staffMembers', memberId), payload, { merge: true });
        await writeAuditLog('CREATE_STAFF', `staffMembers/${memberId}`, `${cleanEmail} (${role})`);
        const note = `Funcionário ${cleanName} (${cleanEmail}) registado com sucesso em staffMembers. As permissões serão aplicadas automaticamente no login.`;
        pushToast({ type: 'success', title: 'Funcionário registado com sucesso', description: cleanEmail });
        return { ok: true, note };
      } catch (error) {
        const maybeErr = error as { code?: string; message?: string };
        const code = maybeErr?.code ? ` (${maybeErr.code})` : '';
        const msg = error instanceof Error ? error.message : String(error);
        const note = `Erro Firestore${code}: ${msg}`;
        pushToast({ type: 'error', title: 'Erro ao registar funcionário', description: note });
        return { ok: false, note };
      }
    },
    [isSuperAdmin, user, writeAuditLog, pushToast],
  );

  const updateStaffMember = useCallback(
    async (
      staffId: string,
      patch: {
        fullName?: string;
        phone?: string;
        role?: StaffRole;
        permissions?: StaffPermission[];
        status?: StaffStatus;
      },
    ) => {
      if (!isSuperAdmin || !user) return;
      const target = staffList.find((s) => s.id === staffId);
      if (!target) return;
      if (patch.role === 'super_admin') {
        pushToast({ type: 'error', title: 'Não é permitido promover outra conta para Master Admin / Super Admin.' });
        return;
      }
      if (target.role === 'super_admin' || target.linkedUid === user.uid) {
        pushToast({ type: 'error', title: 'Não é permitido alterar ou suspender o Master Admin.' });
        return;
      }
      try {
        await updateDoc(doc(db, 'staff', staffId), {
          ...(patch.fullName !== undefined ? { fullName: patch.fullName.trim().slice(0, 120) } : {}),
          ...(patch.phone !== undefined ? { phone: patch.phone.trim().slice(0, 32) } : {}),
          ...(patch.role !== undefined ? { role: patch.role } : {}),
          ...(patch.permissions !== undefined ? { permissions: patch.permissions } : {}),
          ...(patch.status !== undefined ? { status: patch.status } : {}),
          updatedAt: serverTimestamp(),
        });
        if (target.linkedUid && target.linkedUid !== user.uid) {
          const adminRef = doc(db, 'admins', target.linkedUid);
          const snap = await getDoc(adminRef);
          if (snap.exists()) {
            await updateDoc(adminRef, {
              ...(patch.fullName !== undefined ? { fullName: patch.fullName.trim().slice(0, 120) } : {}),
              ...(patch.phone !== undefined ? { phone: patch.phone.trim().slice(0, 32) } : {}),
              ...(patch.role !== undefined ? { role: patch.role } : {}),
              ...(patch.permissions !== undefined ? { permissions: patch.permissions } : {}),
              ...(patch.status !== undefined ? { active: patch.status === 'active' } : {}),
              updatedAt: serverTimestamp(),
            });
          }
        }
        await writeAuditLog('UPDATE_STAFF', `staff/${staffId}`, JSON.stringify({ role: patch.role, status: patch.status }));
        await refreshAdminData();
        pushToast({ type: 'success', title: 'Funcionário atualizado.' });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `staff/${staffId}`);
      }
    },
    [isSuperAdmin, user, staffList, writeAuditLog, refreshAdminData, pushToast],
  );

  const linkStaffUid = useCallback(
    async (staffId: string, targetUid: string) => {
      if (!isSuperAdmin || !user) return;
      const target = staffList.find((s) => s.id === staffId);
      const cleanUid = targetUid.trim();
      if (!target || !cleanUid) return;
      if (target.role === 'super_admin' || cleanUid === user.uid) {
        pushToast({ type: 'error', title: 'Não é permitido sobrescrever o acesso do Master Admin.' });
        return;
      }
      try {
        await updateDoc(doc(db, 'staff', staffId), {
          linkedUid: cleanUid,
          status: 'active',
          updatedAt: serverTimestamp(),
        });
        await setDoc(doc(db, 'admins', cleanUid), {
          uid: cleanUid,
          fullName: target.fullName,
          email: target.email,
          phone: target.phone || '',
          role: target.role,
          permissions: target.permissions,
          active: true,
          createdBy: (user.email || user.uid).slice(0, 160),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await writeAuditLog('LINK_STAFF_UID', `staff/${staffId}`, `uid=${cleanUid}`);
        await refreshAdminData();
        pushToast({ type: 'success', title: 'Acesso ativado com sucesso.' });
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `admins/${cleanUid}`);
      }
    },
    [isSuperAdmin, user, staffList, writeAuditLog, refreshAdminData, pushToast],
  );

  const deleteStaffMember = useCallback(
    async (staffId: string) => {
      if (!isSuperAdmin || !user) return;
      const target = staffList.find((s) => s.id === staffId);
      if (!target) return;
      if (target.linkedUid === user.uid || target.role === 'super_admin') {
        pushToast({ type: 'error', title: 'Não é possível remover o Master Admin principal.' });
        return;
      }
      try {
        await deleteDoc(doc(db, 'staff', staffId));
        if (target.linkedUid) {
          await deleteDoc(doc(db, 'admins', target.linkedUid));
        }
        await writeAuditLog('DELETE_STAFF', `staff/${staffId}`, target.email);
        await refreshAdminData();
        pushToast({ type: 'info', title: 'Funcionário removido da equipa.' });
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `staff/${staffId}`);
      }
    },
    [isSuperAdmin, user, staffList, writeAuditLog, refreshAdminData, pushToast],
  );

  const sendStaffPasswordReset = useCallback(
    async (email: string) => {
      try {
        await sendPasswordResetEmail(auth, email.trim());
        pushToast({ type: 'success', title: 'Email de redefinição enviado.', description: email });
      } catch {
        pushToast({ type: 'warning', title: 'Não foi possível enviar email de redefinição.' });
      }
    },
    [pushToast],
  );

  // --- Integration Logs Helper ---
  const appendIntegrationLog = useCallback(
    async (
      integrationId: string,
      action: IntegrationLogRecord['action'],
      status: IntegrationLogRecord['status'],
      message: string,
    ) => {
      if (!user) return;
      const logId = makeSafeId('ilog');
      try {
        await setDoc(doc(db, 'integrationLogs', logId), {
          id: logId,
          integrationId,
          action,
          status,
          message: message.slice(0, 400),
          actorUid: user.uid,
          actorEmail: (user.email || 'admin@moneypay').slice(0, 160),
          createdAt: serverTimestamp(),
        });
      } catch {
        // ignore log write failure on restricted roles
      }
    },
    [user],
  );

  // --- Integrations Management (NO raw API secrets ever stored in Firestore) ---
  const saveIntegrationConfig = useCallback(
    async (
      id: IntegrationRecord['id'],
      patch: Partial<
        Pick<
          IntegrationRecord,
          | 'providerName'
          | 'apiBaseUrl'
          | 'publicKeyOrClientId'
          | 'webhookUrl'
          | 'secretEnvVarName'
          | 'secretConfigured'
          | 'environment'
        >
      >,
    ) => {
      if ((!hasPermission('manage_integrations') && !isSuperAdmin) || !user) return;
      const existing = integrations.find((i) => i.id === id) || DEFAULT_INTEGRATIONS.find((i) => i.id === id);
      if (!existing) return;

      const apiUrl = (patch.apiBaseUrl ?? existing.apiBaseUrl).trim();
      const whUrl = (patch.webhookUrl ?? existing.webhookUrl).trim();
      if (apiUrl && !/^https:\/\//i.test(apiUrl)) {
        pushToast({ type: 'error', title: 'URL inválida', description: 'O endpoint da API deve começar obrigatoriamente por https://.' });
        return;
      }
      if (whUrl && !/^https:\/\//i.test(whUrl)) {
        pushToast({ type: 'error', title: 'Webhook inválido', description: 'O URL do webhook deve começar obrigatoriamente por https://.' });
        return;
      }

      const nextProvider = (patch.providerName ?? existing.providerName).trim().slice(0, 120);
      const nextPubKey = (patch.publicKeyOrClientId ?? existing.publicKeyOrClientId).trim().slice(0, 180);
      const nextSecretFlag = Boolean(patch.secretConfigured ?? existing.secretConfigured);
      const clientIdOptional = id === 'bitgo' || id === 'chain_sol';
      const hasBasicConfig = Boolean(nextProvider && apiUrl && (clientIdOptional || nextPubKey));
      const nextConnectionState =
        hasBasicConfig && nextSecretFlag
          ? 'pending_integration'
          : clientIdOptional && nextProvider && apiUrl
          ? 'pending_integration'
          : 'not_configured';

      const updated: IntegrationRecord = {
        ...existing,
        providerName: nextProvider,
        apiBaseUrl: apiUrl.slice(0, 260),
        publicKeyOrClientId: nextPubKey,
        webhookUrl: whUrl.slice(0, 260),
        secretEnvVarName: (patch.secretEnvVarName ?? existing.secretEnvVarName).trim().slice(0, 80),
        secretConfigured: nextSecretFlag,
        environment: patch.environment ?? existing.environment,
        // Never allow stale 'connected' or 'enabled' when credentials change
        enabled: false,
        connectionState: nextConnectionState,
        lastError: '',
        lastTestMessage: hasBasicConfig
          ? clientIdOptional
            ? 'Configuração não sensível guardada. Executa «Testar conexão» para validar credenciais, redes e webhook no servidor.'
            : 'Configuração guardada. Executa «Testar conexão» (validação estrutural; handshake real exige backend servidor).'
          : clientIdOptional
          ? 'Configuração incompleta. Confirma prestador e endpoint HTTPS.'
          : 'Configuração incompleta. Indica prestador, endpoint HTTPS e chave pública/client ID.',
        updatedBy: (user.email || user.uid).slice(0, 160),
        updatedAt: serverTimestamp(),
      };

      try {
        await setDoc(doc(db, 'integrations', id), updated);
        setIntegrations((prev) => prev.map((i) => (i.id === id ? updated : i)));
        await appendIntegrationLog(id, 'configure', 'ok', `Prestador: ${nextProvider || 'vazio'} (${updated.environment})`);
        await writeAuditLog('UPDATE_INTEGRATION', `integrations/${id}`, `${nextProvider} env=${updated.environment}`);
        await refreshAdminData();
        pushToast({ type: 'success', title: 'Configuração de integração guardada.', description: 'Nenhuma chave secreta foi armazenada na base de dados.' });
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `integrations/${id}`);
      }
    },
    [hasPermission, isSuperAdmin, user, integrations, appendIntegrationLog, writeAuditLog, refreshAdminData, pushToast],
  );

  const testIntegrationConnection = useCallback(
    async (id: IntegrationRecord['id']) => {
      if ((!hasPermission('manage_integrations') && !isSuperAdmin) || !user) return;
      const existing = integrations.find((i) => i.id === id);
      if (!existing) return;

      let nextState: IntegrationRecord['connectionState'] = 'pending_integration';
      let message = '';
      let errMsg = '';
      let logStatus: IntegrationLogRecord['status'] = 'warning';

      const isCustodyOrChain =
        id === 'bitgo' ||
        id === 'fireblocks' ||
        id.startsWith('chain_');

      let nextWebhookStatus = existing.webhookStatus;
      let nextProviderName = existing.providerName;
      let nextSecretEnvVarName = existing.secretEnvVarName;
      let nextSecretConfigured = existing.secretConfigured;
      let nextApiBaseUrl = existing.apiBaseUrl;
      let nextWebhookUrl = existing.webhookUrl;

      if (isCustodyOrChain) {
        try {
          const token = await user.getIdToken();
          const res = await fetch('/api/custody/integrations/test', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ provider: id, environment: existing.environment }),
          });
          const data = (await res.json()) as {
            ok?: boolean;
            connectionState?: IntegrationRecord['connectionState'];
            message?: string;
            error?: string;
            realApiChecked?: boolean;
            bitgoReport?: {
              apiBaseUrl?: string;
              webhooks?: { normal?: { secretConfigured?: boolean; endpointPath?: string } };
            };
            solanaReport?: {
              apiBaseUrl?: string;
              webhooks?: { walletWebhookState?: 'configured' | 'not_configured' | 'error' };
            };
          };
          nextState = data.connectionState || (data.ok ? 'connected' : 'not_configured');
          message = data.message || 'Resposta recebida do servidor de custódia.';
          errMsg = data.error || '';
          logStatus = data.ok ? 'ok' : nextState === 'error' ? 'error' : 'warning';
          if (id === 'bitgo' && data.bitgoReport) {
            nextProviderName = 'BitGo';
            nextSecretEnvVarName = 'BITGO_WEBHOOK_SECRET';
            nextApiBaseUrl = data.bitgoReport.apiBaseUrl || 'https://app.bitgo-test.com/api/v2';
            const whSet = Boolean(data.bitgoReport.webhooks?.normal?.secretConfigured);
            nextSecretConfigured = whSet;
            nextWebhookStatus = whSet ? 'active' : 'awaiting_secret';
            if (typeof window !== 'undefined' && /^https:\/\//i.test(window.location.origin)) {
              nextWebhookUrl = `${window.location.origin}/api/custody/webhooks/bitgo`;
            }
          }
          if (id === 'chain_sol') {
            nextProviderName = 'BitGo';
            nextSecretEnvVarName = 'BITGO_WALLET_ID_USDT_SPL';
            nextApiBaseUrl = data.solanaReport?.apiBaseUrl || 'https://app.bitgo-test.com/api/v2';
            const ws = data.solanaReport?.webhooks?.walletWebhookState;
            nextWebhookStatus = ws === 'configured' ? 'active' : ws === 'error' ? 'error' : 'not_configured';
          }
        } catch {
          nextState = 'error';
          message = 'Não foi possível contactar o servidor backend (/api/custody/integrations/test).';
          errMsg = 'Verifique se o servidor Node/Express está ativo.';
          logStatus = 'error';
        }
      } else {
        const missing: string[] = [];
        if (!existing.providerName.trim()) missing.push('Nome do prestador');
        if (!existing.apiBaseUrl.trim() || !/^https:\/\//i.test(existing.apiBaseUrl.trim())) missing.push('Endpoint HTTPS válido');
        if (!existing.publicKeyOrClientId.trim()) missing.push('Chave pública / Client ID');
        if (!existing.secretConfigured) missing.push(`Segredo no servidor (${existing.secretEnvVarName || 'ENV'})`);

        if (missing.length > 0) {
          nextState = 'error';
          errMsg = `Faltam requisitos: ${missing.join(', ')}.`;
          message = 'Teste falhado: completa os requisitos antes de testar novamente.';
          logStatus = 'error';
        } else {
          nextState = 'pending_integration';
          errMsg = 'Validação real (autenticação server-side e webhook assinado) requer backend ativo com a variável de ambiente configurada.';
          message = `Estrutura validada (${existing.providerName}). Estado mantido como Pendente de integração até handshake real no servidor.`;
          logStatus = 'warning';
        }
      }

      try {
        await setDoc(
          doc(db, 'integrations', id),
          {
            ...existing,
            providerName: nextProviderName,
            apiBaseUrl: nextApiBaseUrl,
            webhookUrl: nextWebhookUrl,
            secretEnvVarName: nextSecretEnvVarName,
            secretConfigured: nextSecretConfigured,
            ...(nextWebhookStatus ? { webhookStatus: nextWebhookStatus } : {}),
            connectionState: nextState,
            enabled: nextState === 'connected' ? existing.enabled : false,
            lastError: errMsg.slice(0, 300),
            lastTestMessage: message.slice(0, 300),
            lastTestedAt: serverTimestamp(),
            updatedBy: (user.email || user.uid).slice(0, 160),
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        );
        await appendIntegrationLog(id, 'test_connection', logStatus, (errMsg || message).slice(0, 360));
        await writeAuditLog('TEST_INTEGRATION', `integrations/${id}`, `${nextState}: ${(errMsg || message).slice(0, 200)}`);
        await refreshAdminData();
        pushToast({
          type: logStatus === 'ok' ? 'success' : logStatus === 'error' ? 'error' : 'warning',
          title: logStatus === 'ok' ? 'Ligação confirmada' : logStatus === 'error' ? 'Teste falhado' : 'Aguarda ligação real',
          description: errMsg || message,
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `integrations/${id}`);
      }
    },
    [hasPermission, isSuperAdmin, user, integrations, appendIntegrationLog, writeAuditLog, refreshAdminData, pushToast],
  );

  const toggleIntegrationEnabled = useCallback(
    async (id: IntegrationRecord['id'], enabled: boolean) => {
      if ((!hasPermission('manage_integrations') && !isSuperAdmin) || !user) return;
      const existing = integrations.find((i) => i.id === id);
      if (!existing) return;

      if (enabled && existing.connectionState !== 'connected') {
        pushToast({
          type: 'warning',
          title: 'Não é possível ativar este serviço',
          description: 'O serviço permanece desativado até existir integração real e teste confirmado («Ativo e ligado»).',
        });
        await appendIntegrationLog(id, 'error', 'warning', 'Tentativa de ativar serviço sem ligação real confirmada.');
        return;
      }

      try {
        await updateDoc(doc(db, 'integrations', id), {
          enabled,
          connectionState: enabled ? 'connected' : 'disabled',
          updatedBy: (user.email || user.uid).slice(0, 160),
          updatedAt: serverTimestamp(),
        });
        await appendIntegrationLog(id, enabled ? 'enable' : 'disable', 'ok', enabled ? 'Serviço ativado.' : 'Serviço desativado pelo administrador.');
        await writeAuditLog('TOGGLE_INTEGRATION', `integrations/${id}`, `enabled=${enabled}`);
        await refreshAdminData();
        pushToast({ type: 'info', title: enabled ? 'Serviço ativado.' : 'Serviço desativado.' });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `integrations/${id}`);
      }
    },
    [hasPermission, isSuperAdmin, user, integrations, appendIntegrationLog, writeAuditLog, refreshAdminData, pushToast],
  );

  // --- Blockchain Wallet Management ---
  const saveBlockchainWallet = useCallback(
    async (wallet: Omit<BlockchainWalletRecord, 'updatedBy' | 'updatedAt'>): Promise<boolean> => {
      if ((!hasPermission('manage_wallets') && !hasPermission('manage_rates') && !isSuperAdmin) || !user) return false;
      const cleanAddr = wallet.depositAddress.trim();
      if (cleanAddr) {
        const check = validateCryptoAddress(cleanAddr, wallet.networkCode);
        if (!check.valid) {
          pushToast({ type: 'error', title: 'Endereço público inválido', description: check.message });
          return false;
        }
      }
      if (wallet.enabled && !cleanAddr) {
        pushToast({
          type: 'error',
          title: 'Endereço obrigatório',
          description: 'Insere um endereço público válido antes de ativar esta carteira.',
        });
        return false;
      }

      const id = wallet.id.replace(/[^a-zA-Z0-9_-]/g, '_').toLowerCase();
      const monitorStatus: BlockchainWalletRecord['monitorStatus'] = !cleanAddr
        ? 'not_configured'
        : wallet.monitorMode === 'manual_verification'
        ? 'active'
        : 'awaiting_provider';

      const payload: BlockchainWalletRecord = {
        ...wallet,
        id,
        depositAddress: cleanAddr,
        memoTag: (wallet.memoTag || '').trim().slice(0, 64),
        instructions: wallet.instructions.trim().slice(0, 400),
        monitorStatus,
        updatedBy: (user.email || user.uid).slice(0, 160),
        updatedAt: serverTimestamp(),
      };

      try {
        await setDoc(doc(db, 'blockchainWallets', id), payload);
        setBlockchainWallets((prev) => {
          const exists = prev.some((w) => w.id === id);
          return exists ? prev.map((w) => (w.id === id ? payload : w)) : [...prev, payload];
        });
        await writeAuditLog('SAVE_BLOCKCHAIN_WALLET', `blockchainWallets/${id}`, `${wallet.asset}/${wallet.networkCode} enabled=${wallet.enabled}`);
        await refreshAdminData();
        pushToast({
          type: 'success',
          title: `Carteira ${wallet.asset} (${wallet.networkCode}) guardada.`,
          description: cleanAddr ? 'Pronta para exibição com QR Code quando ativa.' : 'Marcada como Não configurado.',
        });
        return true;
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `blockchainWallets/${id}`);
      }
    },
    [hasPermission, isSuperAdmin, user, writeAuditLog, refreshAdminData, pushToast],
  );

  const toggleBlockchainWallet = useCallback(
    async (walletId: string, enabled: boolean) => {
      if ((!hasPermission('manage_wallets') && !hasPermission('manage_rates') && !isSuperAdmin) || !user) return;
      const target = blockchainWallets.find((w) => w.id === walletId);
      if (!target) return;
      if (enabled) {
        const cleanAddr = target.depositAddress.trim();
        if (!cleanAddr) {
          pushToast({
            type: 'warning',
            title: 'Carteira não configurada',
            description: `Insere um endereço público válido para ${target.asset} (${target.networkCode}) antes de ativar.`,
          });
          return;
        }
        const check = validateCryptoAddress(cleanAddr, target.networkCode);
        if (!check.valid) {
          pushToast({ type: 'error', title: 'Endereço inválido', description: check.message });
          return;
        }
      }
      await saveBlockchainWallet({ ...target, enabled });
    },
    [hasPermission, isSuperAdmin, user, blockchainWallets, saveBlockchainWallet, pushToast],
  );

  const deleteBlockchainWallet = useCallback(
    async (walletId: string) => {
      if ((!hasPermission('manage_wallets') && !isSuperAdmin) || !user) return;
      try {
        await deleteDoc(doc(db, 'blockchainWallets', walletId));
        setBlockchainWallets((prev) => prev.filter((w) => w.id !== walletId));
        await writeAuditLog('DELETE_BLOCKCHAIN_WALLET', `blockchainWallets/${walletId}`, 'Carteira removida');
        pushToast({ type: 'info', title: 'Carteira blockchain removida.' });
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `blockchainWallets/${walletId}`);
      }
    },
    [hasPermission, isSuperAdmin, user, writeAuditLog, pushToast],
  );

  // --- On-Chain Deposit Monitoring Ledger (Deduplication + Wrong Network Guard + Atomic Credit) ---
  const recordBlockchainDepositEvent = useCallback(
    async ({
      txHash,
      asset,
      networkCode,
      toAddress,
      amount,
      confirmations,
      matchedUserEmail,
      notes,
    }: {
      txHash: string;
      asset: CryptoCode;
      networkCode: string;
      toAddress: string;
      amount: number;
      confirmations: number;
      matchedUserEmail?: string;
      notes?: string;
    }): Promise<BlockchainDepositEvent | null> => {
      if ((!hasPermission('manage_wallets') && !hasPermission('manage_deposits') && !isSuperAdmin) || !user) return null;
      const cleanHash = txHash.trim();
      const cleanTo = toAddress.trim();
      if (!cleanHash || cleanHash.length < 16 || amount <= 0) {
        pushToast({ type: 'error', title: 'Dados inválidos', description: 'Indica um TX Hash válido e montante positivo.' });
        return null;
      }

      const duplicate = blockchainEvents.some(
        (ev) => ev.txHash.toLowerCase() === cleanHash.toLowerCase() && ev.networkCode === networkCode,
      );
      const configuredWallet = blockchainWallets.find((w) => w.asset === asset && w.networkCode === networkCode);
      const reqConf = configuredWallet?.confirmationsRequired ?? 15;

      let status: BlockchainEventStatus = confirmations >= reqConf ? 'detected' : 'confirming';
      let autoNote = notes || '';
      if (duplicate) {
        status = 'duplicate_blocked';
        autoNote = 'Bloqueado automaticamente: TX Hash já registado nesta rede (prevenção de duplo crédito).';
      } else if (
        configuredWallet?.depositAddress &&
        cleanTo &&
        cleanTo.toLowerCase() !== configuredWallet.depositAddress.toLowerCase()
      ) {
        status = 'wrong_network';
        autoNote = `Endereço/rede não corresponde à carteira oficial ${asset} (${networkCode}).`;
      }

      const matchedUser = matchedUserEmail
        ? allUsers.find((u) => u.email.toLowerCase() === matchedUserEmail.trim().toLowerCase())
        : undefined;
      if (!matchedUser && status !== 'duplicate_blocked' && status !== 'wrong_network') {
        status = 'unmatched';
      }

      const eventId = makeSafeId('bwevt');
      const record: BlockchainDepositEvent = {
        id: eventId,
        txHash: cleanHash.slice(0, 128),
        asset,
        networkCode,
        toAddress: (cleanTo || configuredWallet?.depositAddress || '').slice(0, 140),
        amount: Number(amount.toFixed(walletDecimals(asset))),
        confirmations: Math.max(0, Math.floor(confirmations)),
        requiredConfirmations: reqConf,
        ...(matchedUser ? { matchedUserId: matchedUser.uid, matchedUserEmail: matchedUser.email } : {}),
        status,
        notes: autoNote.slice(0, 300),
        createdBy: (user.email || user.uid).slice(0, 160),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      try {
        await setDoc(doc(db, 'blockchainEvents', eventId), record);
        setBlockchainEvents((prev) => [record, ...prev]);
        await writeAuditLog('RECORD_BC_EVENT', `blockchainEvents/${eventId}`, `${asset}/${networkCode} ${amount} status=${status}`);
        pushToast({
          type: duplicate ? 'warning' : status === 'wrong_network' ? 'error' : 'info',
          title: duplicate
            ? 'Depósito duplicado bloqueado'
            : status === 'wrong_network'
            ? 'Alerta de rede/endereço incorreto'
            : 'Evento blockchain registado',
          description: `TX ${cleanHash.slice(0, 14)}… — ${asset} (${networkCode}).`,
        });
        return record;
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `blockchainEvents/${eventId}`);
      }
    },
    [hasPermission, isSuperAdmin, user, blockchainEvents, blockchainWallets, allUsers, writeAuditLog, pushToast],
  );

  const confirmAndCreditBlockchainEvent = useCallback(
    async (eventId: string, targetUserId?: string): Promise<boolean> => {
      if ((!hasPermission('manage_deposits') && !hasPermission('manage_wallets') && !isSuperAdmin) || !user) return false;
      const evt = blockchainEvents.find((e) => e.id === eventId);
      if (!evt) return false;
      if (evt.status === 'confirmed_credited') {
        pushToast({ type: 'warning', title: 'Este depósito já foi creditado.' });
        return false;
      }
      if (evt.status === 'duplicate_blocked' || evt.status === 'wrong_network') {
        pushToast({ type: 'error', title: 'Bloqueado por segurança', description: 'Não é permitido creditar eventos duplicados ou de rede incorreta.' });
        return false;
      }
      const uidToCredit = targetUserId || evt.matchedUserId;
      if (!uidToCredit) {
        pushToast({ type: 'error', title: 'Associa um cliente antes de creditar.' });
        return false;
      }

      const txId = makeSafeId('bcdep');
      const reference = makePaymentReference(`ONCHAIN-${evt.asset}`);

      try {
        await runTransaction(db, async (trx) => {
          const evtRef = doc(db, 'blockchainEvents', eventId);
          const evtSnap = await trx.get(evtRef);
          if (!evtSnap.exists()) throw new Error('Evento não encontrado.');
          const latestEvt = evtSnap.data() as BlockchainDepositEvent;
          if (latestEvt.status === 'confirmed_credited') {
            throw new Error('Já creditado anteriormente.');
          }

          const userRef = doc(db, 'users', uidToCredit);
          const userSnap = await trx.get(userRef);
          if (!userSnap.exists()) throw new Error('Cliente não encontrado.');
          const cur = userSnap.data() as UserProfile;

          const patch = buildWalletUpdate(cur, latestEvt.asset, latestEvt.amount, 0);
          trx.update(userRef, { ...patch, updatedAt: serverTimestamp() });
          trx.update(evtRef, {
            status: 'confirmed_credited',
            matchedUserId: uidToCredit,
            matchedUserEmail: cur.email,
            matchedTxId: txId,
            confirmations: Math.max(latestEvt.confirmations, latestEvt.requiredConfirmations),
            updatedAt: serverTimestamp(),
          });
          trx.set(doc(db, 'transactions', txId), {
            id: txId,
            ownerId: uidToCredit,
            ownerName: cur.fullName,
            ownerEmail: cur.email,
            environment: 'production',
            type: 'deposit',
            method: `crypto_${latestEvt.networkCode.toLowerCase()}`,
            reference,
            fromCurrency: latestEvt.asset,
            toCurrency: latestEvt.asset,
            amountFrom: latestEvt.amount,
            amountTo: latestEvt.amount,
            amountAoa: 0,
            amountUsdt: latestEvt.asset === 'USDT' ? latestEvt.amount : 0,
            grossUsdt: latestEvt.asset === 'USDT' ? latestEvt.amount : 0,
            rateApplied: getCryptoPriceInFiat(latestEvt.asset, 'USD', exchangeConfig, 'buy'),
            feePctApplied: 0,
            feeAoa: 0,
            feeUsdt: 0,
            netAmount: latestEvt.amount,
            networkCode: latestEvt.networkCode,
            destinationAddress: latestEvt.toAddress,
            txid: latestEvt.txHash,
            status: 'completed',
            idempotencyKey: `bwevt_${eventId}`,
            reviewedBy: (user.email || user.uid).slice(0, 160),
            notes: `Depósito on-chain confirmado (${latestEvt.networkCode}). Sem duplo crédito.`,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          const ldgId = makeSafeId('ldg');
          trx.set(doc(db, 'ledgerEntries', ldgId), {
            id: ldgId,
            operationId: txId,
            entryType: 'deposit',
            debitAccount: `custody:hot:${latestEvt.asset}:${latestEvt.networkCode}`,
            creditAccount: `customer:${uidToCredit}:available:${latestEvt.asset}`,
            asset: latestEvt.asset,
            amount: latestEvt.amount,
            environment: 'production',
            reference,
            ownerId: uidToCredit,
            description: `Crédito depósito on-chain TX ${latestEvt.txHash.slice(0, 16)} (${latestEvt.networkCode})`,
            actorUid: user.uid,
            actorEmail: (user.email || user.uid).slice(0, 160),
            createdAt: serverTimestamp(),
          });
        });

        await createNotification(
          uidToCredit,
          `Depósito ${evt.asset} confirmado`,
          `${evt.amount} ${evt.asset} creditados via ${evt.networkCode} (TX ${evt.txHash.slice(0, 12)}…).`,
          'deposit',
        );
        await writeAuditLog('CREDIT_BC_EVENT', `blockchainEvents/${eventId}`, `${evt.amount} ${evt.asset} -> ${uidToCredit}`);
        await refreshAdminData();
        pushToast({ type: 'success', title: 'Depósito confirmado e creditado', description: `${evt.amount} ${evt.asset} adicionados à carteira e ao Ledger.` });
        return true;
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Erro ao creditar.';
        if (msg.includes('creditado') || msg.includes('encontrado')) {
          pushToast({ type: 'warning', title: msg });
          return false;
        }
        handleFirestoreError(error, OperationType.WRITE, `blockchainEvents/${eventId}`);
      }
    },
    [hasPermission, isSuperAdmin, user, blockchainEvents, exchangeConfig, createNotification, writeAuditLog, refreshAdminData, pushToast],
  );

  // --- Immutable Central Ledger Helper ---
  const recordLedgerEntry = useCallback(
    async (entry: {
      operationId: string;
      entryType: LedgerEntryType;
      debitAccount: string;
      creditAccount: string;
      asset: string;
      amount: number;
      reference: string;
      ownerId?: string;
      description: string;
      envOverride?: EnvironmentMode;
    }) => {
      if (!user || entry.amount <= 0) return;
      const id = makeSafeId('ldg');
      try {
        await setDoc(doc(db, 'ledgerEntries', id), {
          id,
          operationId: entry.operationId.slice(0, 128),
          entryType: entry.entryType,
          debitAccount: entry.debitAccount.slice(0, 120),
          creditAccount: entry.creditAccount.slice(0, 120),
          asset: entry.asset.toUpperCase().slice(0, 12),
          amount: Number(entry.amount.toFixed(8)),
          environment: entry.envOverride || environment,
          reference: entry.reference.slice(0, 80),
          ...(entry.ownerId ? { ownerId: entry.ownerId.slice(0, 128) } : {}),
          description: entry.description.slice(0, 300),
          actorUid: user.uid,
          actorEmail: (user.email || user.uid).slice(0, 160),
          createdAt: serverTimestamp(),
        });
      } catch (error) {
        console.warn('Ledger entry write skipped:', error);
      }
    },
    [user, environment],
  );

  // --- Request REAL per-customer Deposit Address via Custody Backend ---
  const requestCustomerDepositAddress = useCallback(
    async (
      asset: CryptoCode,
      networkCode: string,
      provider?: 'bitgo' | 'fireblocks',
    ): Promise<{ ok: boolean; address?: CustomerDepositAddress; error?: string }> => {
      if (!user) return { ok: false, error: 'Sessão não iniciada.' };
      const env = environment === 'production' ? 'production' : 'sandbox';
      const existing = depositAddresses.find(
        (d) =>
          d.ownerId === user.uid &&
          d.asset === asset &&
          d.networkCode === networkCode &&
          d.environment === env &&
          d.status === 'active',
      );
      if (existing) return { ok: true, address: existing };

      try {
        const token = await user.getIdToken();
        const res = await fetch('/api/custody/addresses/request', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ asset, networkCode, environment: env, provider }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          address?: string;
          memoTag?: string;
          provider?: 'bitgo' | 'fireblocks';
          providerAddressId?: string;
          error?: string;
        };

        if (!res.ok || !data.ok || !data.address) {
          return {
            ok: false,
            error: data.error || 'Fornecedor de custódia indisponível. Nenhum endereço fictício foi gerado.',
          };
        }

        const netInfo = networks.find((n) => n.code === networkCode);
        const docId = `${user.uid.slice(0, 16)}_${asset.toLowerCase()}_${networkCode.toLowerCase()}_${env}`;
        const saved: CustomerDepositAddress = {
          id: docId,
          ownerId: user.uid,
          asset,
          networkCode,
          networkName: netInfo?.name || networkCode,
          provider: data.provider || 'bitgo',
          environment: env,
          address: data.address,
          memoTag: data.memoTag || '',
          providerAddressId: data.providerAddressId || '',
          status: 'active',
        };
        await setDoc(doc(db, 'depositAddresses', docId), {
          ...saved,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setDepositAddresses((prev) => [saved, ...prev.filter((x) => x.id !== docId)]);
        return { ok: true, address: saved };
      } catch {
        return {
          ok: false,
          error: 'Não foi possível contactar o servidor de custódia. Nenhum endereço fictício foi gerado.',
        };
      }
    },
    [user, environment, depositAddresses, networks],
  );

  // --- Load current user's depositAddresses & blockedAddresses ---
  useEffect(() => {
    if (!authReady || !uid || !emailVerified) {
      setDepositAddresses([]);
      return;
    }
    const qAddr = query(collection(db, 'depositAddresses'), where('ownerId', '==', uid), limit(40));
    const unsub = onSnapshot(
      qAddr,
      (snap) => {
        setDepositAddresses(snap.docs.map((d) => d.data() as CustomerDepositAddress));
      },
      (err) => console.warn('depositAddresses listener skipped:', err),
    );
    void getDocs(query(collection(db, 'blockedAddresses'), limit(100)))
      .then((snap) => setBlockedAddresses(snap.docs.map((d) => d.data() as BlockedAddressRecord)))
      .catch(() => {});
    return () => unsub();
  }, [authReady, uid, emailVerified]);

  // --- Hot / Warm / Cold Custody Vaults Management ---
  const saveCustodyWalletVault = useCallback(
    async (vault: Omit<CustodyWalletVault, 'updatedBy' | 'updatedAt'>): Promise<boolean> => {
      if ((!hasPermission('manage_custody') && !isSuperAdmin) || !user) return false;
      const safeId = vault.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
      try {
        await setDoc(
          doc(db, 'custodyWallets', safeId),
          {
            ...vault,
            id: safeId,
            active: Boolean(vault.active && vault.publicAddress.trim() && vault.externalWalletId.trim()),
            updatedBy: (user.email || user.uid).slice(0, 160),
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        );
        await writeAuditLog('SAVE_CUSTODY_VAULT', `custodyWallets/${safeId}`, `${vault.tier.toUpperCase()} ${vault.asset} (${vault.networkCode})`);
        await refreshAdminData();
        pushToast({ type: 'success', title: 'Cofre de custódia guardado.' });
        return true;
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `custodyWallets/${safeId}`);
      }
    },
    [hasPermission, isSuperAdmin, user, writeAuditLog, refreshAdminData, pushToast],
  );

  const requestCustodyTransfer = useCallback(
    async ({
      fromVaultId,
      toVaultId,
      amount,
      reason,
    }: {
      fromVaultId: string;
      toVaultId: string;
      amount: number;
      reason: string;
    }): Promise<boolean> => {
      if ((!hasPermission('manage_custody') && !isSuperAdmin) || !user) return false;
      const fromV = custodyWallets.find((v) => v.id === fromVaultId);
      const toV = custodyWallets.find((v) => v.id === toVaultId);
      if (!fromV || !toV || fromV.id === toV.id || amount <= 0) {
        pushToast({ type: 'error', title: 'Parâmetros de transferência inválidos.' });
        return false;
      }
      if (fromV.asset !== toV.asset) {
        pushToast({ type: 'error', title: 'Os cofres de origem e destino têm de usar o mesmo ativo.' });
        return false;
      }
      const reqApprovals = Math.max(fromV.requiredApprovals, toV.requiredApprovals, 1);
      const id = makeSafeId('ctrf');
      const actorEmail = (user.email || user.uid).slice(0, 160);
      const providerReady = fromV.active && toV.active && Boolean(fromV.externalWalletId && toV.externalWalletId);

      try {
        await setDoc(doc(db, 'custodyTransfers', id), {
          id,
          fromVaultId: fromV.id,
          fromTier: fromV.tier,
          toVaultId: toV.id,
          toTier: toV.tier,
          asset: fromV.asset,
          networkCode: fromV.networkCode,
          amount,
          reason: reason.trim().slice(0, 300),
          environment: fromV.environment,
          status: providerReady ? 'pending_approval' : 'blocked_no_provider',
          requestedByUid: user.uid,
          requestedByEmail: actorEmail,
          approvalsCount: 0,
          requiredApprovals: reqApprovals,
          approvedByEmails: [],
          notes: providerReady
            ? `Aguarda ${reqApprovals} aprovação(ões) para transmissão.`
            : 'Bloqueada: configure e ligue ambos os cofres ao fornecedor de custódia real (BitGo / Fireblocks).',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await writeAuditLog('REQ_CUSTODY_TRANSFER', `custodyTransfers/${id}`, `${fromV.tier}->${toV.tier} ${amount} ${fromV.asset}`);
        await refreshAdminData();
        pushToast({
          type: providerReady ? 'info' : 'warning',
          title: providerReady ? 'Pedido de movimentação registado' : 'Movimentação bloqueada (sem custódia ativa)',
          description: providerReady ? `Exige ${reqApprovals} aprovações.` : 'Nenhuma transferência real foi enviada.',
        });
        return true;
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `custodyTransfers/${id}`);
      }
    },
    [hasPermission, isSuperAdmin, user, custodyWallets, writeAuditLog, refreshAdminData, pushToast],
  );

  const decideCustodyTransfer = useCallback(
    async (transferId: string, decision: 'approve' | 'reject') => {
      if ((!hasPermission('manage_custody') && !isSuperAdmin) || !user) return;
      const existing = custodyTransfers.find((t) => t.id === transferId);
      if (!existing) return;
      const actorEmail = (user.email || user.uid).slice(0, 160);
      try {
        if (decision === 'reject') {
          await updateDoc(doc(db, 'custodyTransfers', transferId), {
            status: 'rejected',
            notes: `Recusada por ${actorEmail}.`,
            updatedAt: serverTimestamp(),
          });
        } else {
          if (existing.approvedByEmails.includes(actorEmail)) {
            pushToast({ type: 'warning', title: 'Já aprovas-te esta movimentação.' });
            return;
          }
          const nextApprovals = [...existing.approvedByEmails, actorEmail];
          const nextCount = nextApprovals.length;
          const reached = nextCount >= existing.requiredApprovals;
          await updateDoc(doc(db, 'custodyTransfers', transferId), {
            approvedByEmails: nextApprovals,
            approvalsCount: nextCount,
            status: reached ? 'approved' : 'pending_approval',
            notes: reached
              ? 'Aprovada internamente; aguarda assinatura MPC/HSM no fornecedor de custódia.'
              : `${nextCount}/${existing.requiredApprovals} aprovações registadas.`,
            updatedAt: serverTimestamp(),
          });
        }
        await writeAuditLog('DECIDE_CUSTODY_TRANSFER', `custodyTransfers/${transferId}`, decision);
        await refreshAdminData();
        pushToast({ type: 'success', title: decision === 'approve' ? 'Aprovação registada.' : 'Pedido recusado.' });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `custodyTransfers/${transferId}`);
      }
    },
    [hasPermission, isSuperAdmin, user, custodyTransfers, writeAuditLog, refreshAdminData, pushToast],
  );

  // --- Antifraud Blocked Addresses ---
  const addBlockedAddress = useCallback(
    async ({ address, networkCode, reason }: { address: string; networkCode: string; reason: string }): Promise<boolean> => {
      if ((!hasPermission('manage_custody') && !hasPermission('manage_withdrawals') && !isSuperAdmin) || !user) return false;
      const clean = address.trim();
      if (clean.length < 10) {
        pushToast({ type: 'error', title: 'Endereço demasiado curto.' });
        return false;
      }
      const id = makeSafeId('blk');
      try {
        await setDoc(doc(db, 'blockedAddresses', id), {
          id,
          address: clean.slice(0, 140),
          networkCode: networkCode.trim().toUpperCase().slice(0, 20),
          reason: reason.trim().slice(0, 240) || 'Bloqueado pela equipa de segurança',
          addedByEmail: (user.email || user.uid).slice(0, 160),
          createdAt: serverTimestamp(),
        });
        await writeAuditLog('BLOCK_ADDRESS', `blockedAddresses/${id}`, `${networkCode}: ${clean.slice(0, 24)}`);
        await refreshAdminData();
        pushToast({ type: 'success', title: 'Endereço adicionado à lista bloqueada.' });
        return true;
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `blockedAddresses/${id}`);
      }
    },
    [hasPermission, isSuperAdmin, user, writeAuditLog, refreshAdminData, pushToast],
  );

  const removeBlockedAddress = useCallback(
    async (id: string) => {
      if ((!hasPermission('manage_custody') && !hasPermission('manage_withdrawals') && !isSuperAdmin) || !user) return;
      try {
        await deleteDoc(doc(db, 'blockedAddresses', id));
        await writeAuditLog('UNBLOCK_ADDRESS', `blockedAddresses/${id}`, 'Removido da lista');
        await refreshAdminData();
        pushToast({ type: 'info', title: 'Endereço removido da lista bloqueada.' });
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `blockedAddresses/${id}`);
      }
    },
    [hasPermission, isSuperAdmin, user, writeAuditLog, refreshAdminData, pushToast],
  );

  // --- Mercado P2P Operations (Firestore + Atomic Escrow runTransaction) ---
  const createP2POffer = useCallback(
    async (data: {
      type: 'buy' | 'sell';
      asset: P2PAsset;
      fiatCurrency: P2PFiatCurrency;
      price: number;
      totalAmount: number;
      minLimit: number;
      maxLimit: number;
      paymentMethods: P2PPaymentMethodItem[];
      paymentDetails: string;
      terms?: string;
    }): Promise<{ ok: boolean; offer?: P2POffer; error?: string }> => {
      if (!user || !profile) return { ok: false, error: 'Inicie sessão para publicar anúncios.' };
      if (profile.accountFrozen === true) {
        const err = 'A sua conta está congelada por segurança. Anúncios P2P estão bloqueados — contacte o Suporte IA ou Humano.';
        pushToast({ type: 'error', title: 'Conta congelada', description: err });
        return { ok: false, error: err };
      }
      if (profile.kycStatus !== 'approved' && profile.kycStatus !== 'verified') {
        const err = 'Apenas utilizadores com KYC aprovado podem publicar anúncios no Mercado P2P.';
        pushToast({ type: 'warning', title: 'KYC necessário', description: err });
        return { ok: false, error: err };
      }
      const safePrice = Number(Number(data.price).toFixed(2));
      const safeTotal = Number(Number(data.totalAmount).toFixed(2));
      const safeMin = Number(Number(data.minLimit).toFixed(2));
      const safeMax = Number(Number(data.maxLimit).toFixed(2));
      if (safePrice <= 0 || safeTotal <= 0 || safeMin <= 0 || safeMax < safeMin) {
        return { ok: false, error: 'Preços ou limites inválidos.' };
      }
      if (data.type === 'sell') {
        const avail = getWalletBalance(profile, data.asset);
        if (avail < safeTotal) {
          const err = `Saldo insuficiente em ${data.asset} (${avail} disponíveis) para garantir ${safeTotal} ${data.asset}.`;
          pushToast({ type: 'error', title: 'Saldo insuficiente', description: err });
          return { ok: false, error: err };
        }
      }

      const offerId = makeSafeId('p2poff');
      const offerDoc: P2POffer = {
        id: offerId,
        creatorId: user.uid,
        creatorName: (profile.fullName || user.email?.split('@')[0] || 'Comerciante').slice(0, 120),
        creatorEmail: (profile.email || user.email || '').slice(0, 160),
        type: data.type,
        asset: data.asset,
        fiatCurrency: data.fiatCurrency,
        price: safePrice,
        totalAmount: safeTotal,
        availableAmount: safeTotal,
        minLimit: safeMin,
        maxLimit: safeMax,
        paymentMethods: data.paymentMethods.slice(0, 4),
        paymentDetails: data.paymentDetails.trim().slice(0, 500),
        paymentTimeLimitMin: 15,
        ...(data.terms?.trim() ? { terms: data.terms.trim().slice(0, 400) } : {}),
        status: 'active',
        environment,
        tradesCount: 0,
        completionRate: 100,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      try {
        await setDoc(doc(db, 'p2pOffers', offerId), offerDoc);
        pushToast({
          type: 'success',
          title: 'Anúncio P2P publicado',
          description: `${safeTotal} ${data.asset} a ${safePrice} ${data.fiatCurrency}.`,
        });
        return { ok: true, offer: offerDoc };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro ao publicar anúncio P2P.';
        pushToast({ type: 'error', title: 'Erro ao publicar', description: msg });
        return { ok: false, error: msg };
      }
    },
    [user, profile, environment, pushToast],
  );

  const updateP2POfferStatus = useCallback(
    async (offerId: string, status: 'active' | 'paused' | 'cancelled'): Promise<{ ok: boolean; error?: string }> => {
      if (!user) return { ok: false, error: 'Sessão necessária.' };
      try {
        await updateDoc(doc(db, 'p2pOffers', offerId), {
          status,
          updatedAt: serverTimestamp(),
        });
        pushToast({ type: 'info', title: 'Estado do anúncio atualizado.' });
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Falha ao atualizar anúncio.';
        return { ok: false, error: msg };
      }
    },
    [user, pushToast],
  );

  const openP2POrder = useCallback(
    async ({
      offerId,
      amountCrypto,
      paymentMethodIndex = 0,
      idempotencyKey,
    }: {
      offerId: string;
      amountCrypto: number;
      paymentMethodIndex?: number;
      idempotencyKey?: string;
    }): Promise<{ ok: boolean; order?: P2POrder; error?: string }> => {
      if (!user || !profile) return { ok: false, error: 'Inicie sessão para negociar.' };
      if (profile.accountFrozen === true) {
        const err = 'A sua conta está congelada por segurança. Ordens P2P estão bloqueadas — contacte o Suporte IA ou Humano.';
        pushToast({ type: 'error', title: 'Conta congelada', description: err });
        return { ok: false, error: err };
      }
      const safeCrypto = Number(Number(amountCrypto).toFixed(2));
      if (!Number.isFinite(safeCrypto) || safeCrypto <= 0) {
        return { ok: false, error: 'Quantidade de criptomoeda inválida.' };
      }

      const idemKey = (idempotencyKey || makeSafeId('p2p_hold')).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 88);
      const orderId = makeSafeId('p2pord');
      const welcomeMsgId = makeSafeId('p2pmsg');
      const expiresAtMs = Date.now() + 15 * 60 * 1000;
      const expiresAt = new Date(expiresAtMs).toISOString();

      let createdOrder: P2POrder | null = null;

      try {
        await runTransaction(db, async (trx) => {
          const ledgerRef = doc(db, 'ledgerEntries', idemKey);
          if ((await trx.get(ledgerRef)).exists()) {
            throw new Error('DUPLICATE_IDEMPOTENCY');
          }

          const offerRef = doc(db, 'p2pOffers', offerId);
          const offerSnap = await trx.get(offerRef);
          if (!offerSnap.exists()) throw new Error('Anúncio não encontrado.');
          const offer = offerSnap.data() as P2POffer;

          if (offer.status !== 'active') throw new Error('Este anúncio já não está ativo.');
          if (offer.creatorId === user.uid) throw new Error('Não pode negociar o seu próprio anúncio.');
          if (safeCrypto > offer.availableAmount) {
            throw new Error(`Quantidade disponível insuficiente (${offer.availableAmount} ${offer.asset}).`);
          }

          const fiatAmount = Number((safeCrypto * offer.price).toFixed(2));
          if (fiatAmount < offer.minLimit || fiatAmount > offer.maxLimit) {
            throw new Error(
              `O montante (${fiatAmount} ${offer.fiatCurrency}) deve estar entre ${offer.minLimit} e ${offer.maxLimit} ${offer.fiatCurrency}.`,
            );
          }

          const takerIsBuying = offer.type === 'sell';
          const buyerId = takerIsBuying ? user.uid : offer.creatorId;
          const buyerName = takerIsBuying
            ? (profile.fullName || user.email?.split('@')[0] || 'Comprador').slice(0, 120)
            : offer.creatorName;
          const sellerId = takerIsBuying ? offer.creatorId : user.uid;
          const sellerName = takerIsBuying
            ? offer.creatorName
            : (profile.fullName || user.email?.split('@')[0] || 'Vendedor').slice(0, 120);

          const balField = offer.asset === 'USDC' ? 'balanceUsdc' : 'balanceUsdt';
          const sellerRef = doc(db, 'users', sellerId);

          if (sellerId === user.uid) {
            const sellerSnap = await trx.get(sellerRef);
            if (!sellerSnap.exists()) throw new Error('Carteira do vendedor não encontrada.');
            const sellerData = sellerSnap.data() as UserProfile;
            const curAvail = getWalletBalance(sellerData, offer.asset);
            if (curAvail < safeCrypto) {
              throw new Error(`Saldo disponível insuficiente (${curAvail} ${offer.asset}) para bloquear no Escrow.`);
            }
            const curLockedMap = { ...(sellerData.lockedBalances || {}) };
            const curLocked = Number(curLockedMap[offer.asset] ?? 0);
            curLockedMap[offer.asset] = Number((curLocked + safeCrypto).toFixed(2));
            trx.update(sellerRef, {
              [balField]: Number((curAvail - safeCrypto).toFixed(2)),
              lockedBalances: curLockedMap,
              lastP2pOrderId: orderId,
              updatedAt: serverTimestamp(),
            });
          } else {
            trx.update(sellerRef, {
              [balField]: increment(-safeCrypto),
              [`lockedBalances.${offer.asset}`]: increment(safeCrypto),
              lastP2pOrderId: orderId,
              updatedAt: serverTimestamp(),
            });
          }

          const nextAvailable = Number(Math.max(0, offer.availableAmount - safeCrypto).toFixed(2));
          trx.update(offerRef, {
            availableAmount: nextAvailable,
            tradesCount: (offer.tradesCount || 0) + 1,
            ...(nextAvailable <= 0 ? { status: 'completed' } : {}),
            updatedAt: serverTimestamp(),
          });

          const chosenPm = offer.paymentMethods[paymentMethodIndex] || offer.paymentMethods[0];
          const orderDoc: P2POrder = {
            id: orderId,
            offerId: offer.id,
            orderType: takerIsBuying ? 'buy' : 'sell',
            asset: offer.asset,
            fiatCurrency: offer.fiatCurrency,
            cryptoAmount: safeCrypto,
            price: offer.price,
            fiatAmount,
            buyerId,
            buyerName,
            sellerId,
            sellerName,
            paymentMethod: chosenPm,
            paymentDetails: offer.paymentDetails || `${chosenPm.bankName} · ${chosenPm.accountHolder}`,
            status: 'AWAITING_PAYMENT',
            expiresAtMs,
            expiresAt,
            idempotencyKey: idemKey,
            escrowHoldLedgerId: idemKey,
            environment: offer.environment || environment,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          createdOrder = orderDoc;
          trx.set(doc(db, 'p2pOrders', orderId), orderDoc);

          // Immutable Ledger LOCK entry (channel: 'P2P')
          trx.set(ledgerRef, {
            id: idemKey,
            operationId: orderId,
            entryType: 'p2p_escrow_hold',
            direction: 'LOCK',
            channel: 'P2P',
            debitAccount: `customer:${sellerId}:available:${offer.asset}`,
            creditAccount: `customer:${sellerId}:locked:${offer.asset}`,
            asset: offer.asset,
            amount: safeCrypto,
            environment: offer.environment || environment,
            reference: orderId,
            ownerId: sellerId,
            description: `Bloqueio Escrow P2P de ${safeCrypto} ${offer.asset} (Ordem ${orderId})`.slice(0, 300),
            actorUid: user.uid,
            actorEmail: (user.email || profile.email).slice(0, 160),
            createdAt: serverTimestamp(),
          });

          // Initial system message in p2pOrders/{orderId}/messages
          trx.set(doc(db, 'p2pOrders', orderId, 'messages', welcomeMsgId), {
            id: welcomeMsgId,
            orderId,
            senderId: 'system',
            senderName: 'Escrow MONEY PAY',
            isSystem: true,
            text: `Ordem aberta (${safeCrypto} ${offer.asset} por ${fiatAmount} ${offer.fiatCurrency}). Os fundos do vendedor foram bloqueados no Escrow. O comprador tem 15 minutos para efetuar o pagamento via ${chosenPm.code} e clicar em "Já Paguei".`,
            createdAt: serverTimestamp(),
          });
        });

        const counterpartyId = createdOrder ? (createdOrder as P2POrder).sellerId === user.uid ? (createdOrder as P2POrder).buyerId : (createdOrder as P2POrder).sellerId : '';
        if (counterpartyId) {
          await createNotification(
            counterpartyId,
            'Nova ordem P2P aberta',
            `Ordem ${orderId}: ${safeCrypto} cripto bloqueados no Escrow por 15 min.`,
            'system',
          );
        }
        pushToast({
          type: 'success',
          title: 'Ordem P2P aberta com Escrow',
          description: 'Cripto bloqueada automaticamente. Cronómetro de 15 minutos iniciado.',
        });
        return { ok: true, order: createdOrder || undefined };
      } catch (err) {
        const raw = err instanceof Error ? err.message : 'Erro ao abrir ordem P2P.';
        const friendly =
          raw === 'DUPLICATE_IDEMPOTENCY'
            ? 'Ordem já processada anteriormente (idempotência).'
            : raw.includes('permission-denied') || raw.includes('Missing or insufficient permissions')
            ? 'O vendedor não possui saldo disponível suficiente ou o anúncio expirou.'
            : raw;
        pushToast({ type: 'error', title: 'Não foi possível abrir ordem', description: friendly });
        return { ok: false, error: friendly };
      }
    },
    [user, profile, environment, createNotification, pushToast],
  );

  const markP2POrderPaid = useCallback(
    async (orderId: string, proofRef = ''): Promise<{ ok: boolean; error?: string }> => {
      if (!user || !profile) return { ok: false, error: 'Sessão necessária.' };
      const cleanProof = proofRef.trim().slice(0, 200);
      try {
        const orderRef = doc(db, 'p2pOrders', orderId);
        const snap = await getDoc(orderRef);
        if (!snap.exists()) return { ok: false, error: 'Ordem não encontrada.' };
        const ord = snap.data() as P2POrder;
        if (ord.buyerId !== user.uid) return { ok: false, error: 'Apenas o comprador pode marcar como pago.' };
        if (ord.status !== 'AWAITING_PAYMENT') return { ok: false, error: 'Estado da ordem inválido para confirmar pagamento.' };

        await updateDoc(orderRef, {
          status: 'PAID_CONFIRMED',
          ...(cleanProof ? { paymentProofRef: cleanProof } : {}),
          paidAt: new Date().toISOString(),
          updatedAt: serverTimestamp(),
        });

        const msgId = makeSafeId('p2pmsg');
        await setDoc(doc(db, 'p2pOrders', orderId, 'messages', msgId), {
          id: msgId,
          orderId,
          senderId: 'system',
          senderName: 'Escrow MONEY PAY',
          isSystem: true,
          isProof: Boolean(cleanProof),
          text: cleanProof
            ? `O comprador marcou "Já Paguei" (Ref.: ${cleanProof}). O vendedor deve conferir o recebimento e clicar em "Liberar Cripto".`
            : 'O comprador marcou "Já Paguei". O vendedor deve conferir o recebimento e clicar em "Liberar Cripto".',
          createdAt: serverTimestamp(),
        });

        await createNotification(
          ord.sellerId,
          'Pagamento P2P notificado',
          `O comprador marcou a ordem ${orderId} como paga. Confere o extrato antes de libertar.`,
          'deposit',
        );
        pushToast({ type: 'success', title: 'Pagamento confirmado', description: 'Vendedor notificado para libertar a cripto.' });
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro ao confirmar pagamento.';
        pushToast({ type: 'error', title: 'Erro', description: msg });
        return { ok: false, error: msg };
      }
    },
    [user, profile, createNotification, pushToast],
  );

  const releaseP2POrderEscrow = useCallback(
    async (orderId: string, idempotencyKey?: string): Promise<{ ok: boolean; error?: string }> => {
      if (!user || !profile) return { ok: false, error: 'Sessão necessária.' };
      const idemKey = (idempotencyKey || `p2p_rel_${orderId}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);

      try {
        let ordData: P2POrder | null = null;
        await runTransaction(db, async (trx) => {
          const debitRef = doc(db, 'ledgerEntries', `${idemKey}_debit`);
          const creditRef = doc(db, 'ledgerEntries', `${idemKey}_credit`);
          if ((await trx.get(debitRef)).exists()) throw new Error('DUPLICATE_IDEMPOTENCY');

          const orderRef = doc(db, 'p2pOrders', orderId);
          const orderSnap = await trx.get(orderRef);
          if (!orderSnap.exists()) throw new Error('Ordem não encontrada.');
          const ord = orderSnap.data() as P2POrder;
          ordData = ord;

          if (ord.sellerId !== user.uid) throw new Error('Apenas o vendedor pode libertar o Escrow.');
          if (ord.status !== 'AWAITING_PAYMENT' && ord.status !== 'PAID_CONFIRMED') {
            throw new Error('Esta ordem já foi encerrada ou está em disputa.');
          }

          const sellerRef = doc(db, 'users', ord.sellerId);
          const sellerSnap = await trx.get(sellerRef);
          if (!sellerSnap.exists()) throw new Error('Perfil do vendedor não encontrado.');
          const sellerData = sellerSnap.data() as UserProfile;

          const lockedMap = { ...(sellerData.lockedBalances || {}) };
          const curLocked = Number(lockedMap[ord.asset] ?? 0);
          if (curLocked + 0.0001 < ord.cryptoAmount) {
            throw new Error('Saldo bloqueado insuficiente para libertação.');
          }
          lockedMap[ord.asset] = Number(Math.max(0, curLocked - ord.cryptoAmount).toFixed(2));

          const buyerRef = doc(db, 'users', ord.buyerId);
          const balField = ord.asset === 'USDC' ? 'balanceUsdc' : 'balanceUsdt';

          // 1. Deduct from Seller lockedBalances
          trx.update(sellerRef, {
            lockedBalances: lockedMap,
            lastP2pOrderId: orderId,
            updatedAt: serverTimestamp(),
          });

          // 2. Credit Buyer available balance
          trx.update(buyerRef, {
            [balField]: increment(ord.cryptoAmount),
            updatedAt: serverTimestamp(),
          });

          // 3. Mark order RELEASED
          trx.update(orderRef, {
            status: 'RELEASED',
            releasedAt: new Date().toISOString(),
            updatedAt: serverTimestamp(),
          });

          // 4. Immutable DEBIT (Seller) & CREDIT (Buyer) in ledgerEntries
          trx.set(debitRef, {
            id: `${idemKey}_debit`,
            operationId: orderId,
            entryType: 'p2p_escrow_release',
            direction: 'DEBIT',
            channel: 'P2P',
            debitAccount: `customer:${ord.sellerId}:locked:${ord.asset}`,
            creditAccount: `customer:${ord.buyerId}:available:${ord.asset}`,
            asset: ord.asset,
            amount: ord.cryptoAmount,
            environment: ord.environment,
            reference: orderId,
            ownerId: ord.sellerId,
            description: `Libertação Escrow P2P enviada para ${ord.buyerName} (Ordem ${orderId})`.slice(0, 300),
            actorUid: user.uid,
            actorEmail: (user.email || profile.email).slice(0, 160),
            createdAt: serverTimestamp(),
          });

          trx.set(creditRef, {
            id: `${idemKey}_credit`,
            operationId: orderId,
            entryType: 'p2p_escrow_release',
            direction: 'CREDIT',
            channel: 'P2P',
            debitAccount: `customer:${ord.sellerId}:locked:${ord.asset}`,
            creditAccount: `customer:${ord.buyerId}:available:${ord.asset}`,
            asset: ord.asset,
            amount: ord.cryptoAmount,
            environment: ord.environment,
            reference: orderId,
            ownerId: ord.buyerId,
            description: `Cripto recebida via Escrow P2P de ${ord.sellerName} (Ordem ${orderId})`.slice(0, 300),
            actorUid: user.uid,
            actorEmail: (user.email || profile.email).slice(0, 160),
            createdAt: serverTimestamp(),
          });

          const msgId = makeSafeId('p2pmsg');
          trx.set(doc(db, 'p2pOrders', orderId, 'messages', msgId), {
            id: msgId,
            orderId,
            senderId: 'system',
            senderName: 'Escrow MONEY PAY',
            isSystem: true,
            text: `Escrow libertado! ${ord.cryptoAmount} ${ord.asset} creditados na carteira do comprador.`,
            createdAt: serverTimestamp(),
          });
        });

        if (ordData) {
          await createNotification(
            (ordData as P2POrder).buyerId,
            'Cripto P2P recebida!',
            `${(ordData as P2POrder).cryptoAmount} ${(ordData as P2POrder).asset} foram libertados para a tua carteira.`,
            'deposit',
          );
        }
        pushToast({ type: 'success', title: 'Cripto libertada com sucesso', description: 'Registo gravado no Ledger imutável.' });
        return { ok: true };
      } catch (err) {
        const raw = err instanceof Error ? err.message : 'Erro ao libertar fundos.';
        const friendly = raw === 'DUPLICATE_IDEMPOTENCY' ? 'Escrow já libertado anteriormente.' : raw;
        pushToast({ type: 'error', title: 'Falha ao libertar Escrow', description: friendly });
        return { ok: false, error: friendly };
      }
    },
    [user, profile, createNotification, pushToast],
  );

  const cancelP2POrder = useCallback(
    async (orderId: string, reason = 'Cancelada pelo comprador.'): Promise<{ ok: boolean; error?: string }> => {
      if (!user || !profile) return { ok: false, error: 'Sessão necessária.' };
      const idemKey = `p2p_cnc_${orderId}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);

      try {
        await runTransaction(db, async (trx) => {
          const unlockRef = doc(db, 'ledgerEntries', `${idemKey}_unlock`);
          if ((await trx.get(unlockRef)).exists()) throw new Error('DUPLICATE_IDEMPOTENCY');

          const orderRef = doc(db, 'p2pOrders', orderId);
          const orderSnap = await trx.get(orderRef);
          if (!orderSnap.exists()) throw new Error('Ordem não encontrada.');
          const ord = orderSnap.data() as P2POrder;

          if (ord.buyerId !== user.uid) throw new Error('Apenas o comprador pode cancelar antes de pagar.');
          if (ord.status !== 'AWAITING_PAYMENT') throw new Error('Só é possível cancelar antes do pagamento.');

          const offerRef = doc(db, 'p2pOffers', ord.offerId);
          const offerSnap = await trx.get(offerRef);

          const balField = ord.asset === 'USDC' ? 'balanceUsdc' : 'balanceUsdt';
          trx.update(doc(db, 'users', ord.sellerId), {
            [balField]: increment(ord.cryptoAmount),
            [`lockedBalances.${ord.asset}`]: increment(-ord.cryptoAmount),
            lastP2pOrderId: orderId,
            updatedAt: serverTimestamp(),
          });

          if (offerSnap.exists()) {
            const off = offerSnap.data() as P2POffer;
            trx.update(offerRef, {
              availableAmount: Math.min(off.totalAmount, Number((off.availableAmount + ord.cryptoAmount).toFixed(2))),
              status: 'active',
              updatedAt: serverTimestamp(),
            });
          }

          trx.update(orderRef, {
            status: 'CANCELLED',
            cancelledAt: new Date().toISOString(),
            cancelledReason: reason.trim().slice(0, 300),
            updatedAt: serverTimestamp(),
          });

          trx.set(unlockRef, {
            id: `${idemKey}_unlock`,
            operationId: orderId,
            entryType: 'p2p_escrow_cancel',
            direction: 'UNLOCK',
            channel: 'P2P',
            debitAccount: `customer:${ord.sellerId}:locked:${ord.asset}`,
            creditAccount: `customer:${ord.sellerId}:available:${ord.asset}`,
            asset: ord.asset,
            amount: ord.cryptoAmount,
            environment: ord.environment,
            reference: orderId,
            ownerId: ord.sellerId,
            description: `Devolução Escrow P2P por cancelamento da ordem ${orderId}`.slice(0, 300),
            actorUid: user.uid,
            actorEmail: (user.email || profile.email).slice(0, 160),
            createdAt: serverTimestamp(),
          });

          const msgId = makeSafeId('p2pmsg');
          trx.set(doc(db, 'p2pOrders', orderId, 'messages', msgId), {
            id: msgId,
            orderId,
            senderId: 'system',
            senderName: 'Escrow MONEY PAY',
            isSystem: true,
            text: `Ordem cancelada. Os ${ord.cryptoAmount} ${ord.asset} foram devolvidos ao saldo disponível do vendedor.`,
            createdAt: serverTimestamp(),
          });
        });

        pushToast({ type: 'info', title: 'Ordem cancelada', description: 'Garantia devolvida ao vendedor.' });
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro ao cancelar ordem.';
        pushToast({ type: 'error', title: 'Erro ao cancelar', description: msg });
        return { ok: false, error: msg };
      }
    },
    [user, profile, pushToast],
  );

  const disputeP2POrder = useCallback(
    async (orderId: string, reason: string): Promise<{ ok: boolean; error?: string }> => {
      if (!user || !profile) return { ok: false, error: 'Sessão necessária.' };
      const cleanReason = reason.trim().slice(0, 500);
      if (!cleanReason) return { ok: false, error: 'Descreva o motivo da disputa.' };
      try {
        const orderRef = doc(db, 'p2pOrders', orderId);
        const snap = await getDoc(orderRef);
        if (!snap.exists()) return { ok: false, error: 'Ordem não encontrada.' };
        const ord = snap.data() as P2POrder;
        if (ord.buyerId !== user.uid && ord.sellerId !== user.uid) {
          return { ok: false, error: 'Sem permissão nesta ordem.' };
        }
        if (ord.status !== 'AWAITING_PAYMENT' && ord.status !== 'PAID_CONFIRMED') {
          return { ok: false, error: 'Esta ordem já não permite abrir disputa.' };
        }

        await updateDoc(orderRef, {
          status: 'DISPUTED',
          disputedAt: new Date().toISOString(),
          disputedBy: user.uid,
          disputeReason: cleanReason,
          updatedAt: serverTimestamp(),
        });

        const msgId = makeSafeId('p2pmsg');
        await setDoc(doc(db, 'p2pOrders', orderId, 'messages', msgId), {
          id: msgId,
          orderId,
          senderId: 'system',
          senderName: 'Compliance MONEY PAY',
          isSystem: true,
          text: `Disputa aberta (${cleanReason}). A ordem foi encaminhada para o Painel Master Admin para decisão.`,
          createdAt: serverTimestamp(),
        });

        const otherParty = ord.buyerId === user.uid ? ord.sellerId : ord.buyerId;
        await createNotification(
          otherParty,
          'Disputa aberta em ordem P2P',
          `A ordem ${orderId} entrou em disputa para mediação administrativa.`,
          'security',
        );
        pushToast({ type: 'warning', title: 'Disputa aberta', description: 'Enviada para análise do Administrador.' });
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro ao abrir disputa.';
        pushToast({ type: 'error', title: 'Erro', description: msg });
        return { ok: false, error: msg };
      }
    },
    [user, profile, createNotification, pushToast],
  );

  const resolveP2PDispute = useCallback(
    async (
      orderId: string,
      resolution: 'release_to_buyer' | 'refund_to_seller',
      reason: string,
    ): Promise<{ ok: boolean; error?: string }> => {
      if ((!isSuperAdmin && !isActiveStaff) || !user) {
        return { ok: false, error: 'Apenas o Administrador pode resolver disputas.' };
      }
      const idemKey = `p2p_dsp_${orderId}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
      const adminEmail = (user.email || user.uid).slice(0, 160);

      try {
        let ordData: P2POrder | null = null;
        await runTransaction(db, async (trx) => {
          const checkRef = doc(db, 'ledgerEntries', `${idemKey}_${resolution === 'release_to_buyer' ? 'debit' : 'unlock'}`);
          if ((await trx.get(checkRef)).exists()) throw new Error('DUPLICATE_IDEMPOTENCY');

          const orderRef = doc(db, 'p2pOrders', orderId);
          const orderSnap = await trx.get(orderRef);
          if (!orderSnap.exists()) throw new Error('Ordem não encontrada.');
          const ord = orderSnap.data() as P2POrder;
          ordData = ord;
          if (ord.status !== 'DISPUTED') throw new Error('Apenas ordens em disputa podem ser resolvidas aqui.');

          const sellerRef = doc(db, 'users', ord.sellerId);
          const sellerSnap = await trx.get(sellerRef);
          if (!sellerSnap.exists()) throw new Error('Perfil do vendedor não encontrado.');
          const sellerData = sellerSnap.data() as UserProfile;

          const lockedMap = { ...(sellerData.lockedBalances || {}) };
          const curLocked = Number(lockedMap[ord.asset] ?? 0);
          const moveAmt = Math.min(ord.cryptoAmount, curLocked > 0 ? curLocked : ord.cryptoAmount);
          lockedMap[ord.asset] = Number(Math.max(0, curLocked - moveAmt).toFixed(2));
          const balField = ord.asset === 'USDC' ? 'balanceUsdc' : 'balanceUsdt';

          if (resolution === 'release_to_buyer') {
            trx.update(sellerRef, {
              lockedBalances: lockedMap,
              lastP2pOrderId: orderId,
              updatedAt: serverTimestamp(),
            });
            trx.update(doc(db, 'users', ord.buyerId), {
              [balField]: increment(ord.cryptoAmount),
              updatedAt: serverTimestamp(),
            });
            trx.update(orderRef, {
              status: 'RELEASED',
              releasedAt: new Date().toISOString(),
              disputeResolution: 'release_to_buyer',
              disputeResolvedBy: adminEmail,
              updatedAt: serverTimestamp(),
            });

            trx.set(doc(db, 'ledgerEntries', `${idemKey}_debit`), {
              id: `${idemKey}_debit`,
              operationId: orderId,
              entryType: 'p2p_escrow_release',
              direction: 'DEBIT',
              channel: 'P2P',
              debitAccount: `customer:${ord.sellerId}:locked:${ord.asset}`,
              creditAccount: `customer:${ord.buyerId}:available:${ord.asset}`,
              asset: ord.asset,
              amount: ord.cryptoAmount,
              environment: ord.environment,
              reference: orderId,
              ownerId: ord.sellerId,
              description: `Resolução de disputa Admin: libertado para ${ord.buyerName}`.slice(0, 300),
              actorUid: user.uid,
              actorEmail: adminEmail,
              createdAt: serverTimestamp(),
            });
            trx.set(doc(db, 'ledgerEntries', `${idemKey}_credit`), {
              id: `${idemKey}_credit`,
              operationId: orderId,
              entryType: 'p2p_escrow_release',
              direction: 'CREDIT',
              channel: 'P2P',
              debitAccount: `customer:${ord.sellerId}:locked:${ord.asset}`,
              creditAccount: `customer:${ord.buyerId}:available:${ord.asset}`,
              asset: ord.asset,
              amount: ord.cryptoAmount,
              environment: ord.environment,
              reference: orderId,
              ownerId: ord.buyerId,
              description: `Resolução de disputa Admin: crédito ${ord.cryptoAmount} ${ord.asset}`.slice(0, 300),
              actorUid: user.uid,
              actorEmail: adminEmail,
              createdAt: serverTimestamp(),
            });
          } else {
            const curAvail = getWalletBalance(sellerData, ord.asset);
            trx.update(sellerRef, {
              [balField]: Number((curAvail + moveAmt).toFixed(2)),
              lockedBalances: lockedMap,
              lastP2pOrderId: orderId,
              updatedAt: serverTimestamp(),
            });
            const offerRef = doc(db, 'p2pOffers', ord.offerId);
            const offerSnap = await trx.get(offerRef);
            if (offerSnap.exists()) {
              const off = offerSnap.data() as P2POffer;
              trx.update(offerRef, {
                availableAmount: Math.min(off.totalAmount, Number((off.availableAmount + ord.cryptoAmount).toFixed(2))),
                status: 'active',
                updatedAt: serverTimestamp(),
              });
            }
            trx.update(orderRef, {
              status: 'CANCELLED',
              cancelledAt: new Date().toISOString(),
              cancelledReason: reason.trim().slice(0, 300) || 'Devolvido ao vendedor por decisão Admin.',
              disputeResolution: 'refund_to_seller',
              disputeResolvedBy: adminEmail,
              updatedAt: serverTimestamp(),
            });

            trx.set(doc(db, 'ledgerEntries', `${idemKey}_unlock`), {
              id: `${idemKey}_unlock`,
              operationId: orderId,
              entryType: 'p2p_escrow_cancel',
              direction: 'UNLOCK',
              channel: 'P2P',
              debitAccount: `customer:${ord.sellerId}:locked:${ord.asset}`,
              creditAccount: `customer:${ord.sellerId}:available:${ord.asset}`,
              asset: ord.asset,
              amount: ord.cryptoAmount,
              environment: ord.environment,
              reference: orderId,
              ownerId: ord.sellerId,
              description: `Resolução de disputa Admin: devolvido ao vendedor ${ord.sellerName}`.slice(0, 300),
              actorUid: user.uid,
              actorEmail: adminEmail,
              createdAt: serverTimestamp(),
            });
          }

          const msgId = makeSafeId('p2pmsg');
          trx.set(doc(db, 'p2pOrders', orderId, 'messages', msgId), {
            id: msgId,
            orderId,
            senderId: 'admin',
            senderName: 'Admin MONEY PAY',
            isSystem: true,
            text:
              resolution === 'release_to_buyer'
                ? `Disputa resolvida pelo Admin: ${ord.cryptoAmount} ${ord.asset} libertados para o comprador. (${reason || 'Comprovativo validado'})`
                : `Disputa resolvida pelo Admin: ${ord.cryptoAmount} ${ord.asset} devolvidos ao vendedor. (${reason || 'Sem pagamento confirmado'})`,
            createdAt: serverTimestamp(),
          });
        });

        if (ordData) {
          const o = ordData as P2POrder;
          await Promise.all([
            createNotification(
              o.buyerId,
              'Disputa P2P resolvida',
              resolution === 'release_to_buyer'
                ? `Ordem ${orderId}: ${o.cryptoAmount} ${o.asset} libertados para a tua carteira.`
                : `Ordem ${orderId}: devolvida ao vendedor após análise.`,
              'security',
            ),
            createNotification(
              o.sellerId,
              'Disputa P2P resolvida',
              resolution === 'refund_to_seller'
                ? `Ordem ${orderId}: ${o.cryptoAmount} ${o.asset} devolvidos ao teu saldo disponível.`
                : `Ordem ${orderId}: fundos libertados para o comprador.`,
              'security',
            ),
          ]);
        }
        await writeAuditLog('RESOLVE_P2P_DISPUTE', `p2pOrders/${orderId}`, `${resolution}: ${reason}`);
        pushToast({ type: 'success', title: 'Disputa P2P resolvida', description: 'Saldo e Ledger atualizados.' });
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro ao resolver disputa.';
        pushToast({ type: 'error', title: 'Erro na resolução', description: msg });
        return { ok: false, error: msg };
      }
    },
    [isSuperAdmin, isActiveStaff, user, createNotification, writeAuditLog, pushToast],
  );

  const sendP2POrderMessage = useCallback(
    async (orderId: string, text: string, isProof = false): Promise<{ ok: boolean; error?: string }> => {
      if (!user || !profile) return { ok: false, error: 'Sessão necessária.' };
      const clean = text.trim().slice(0, 1500);
      if (!clean) return { ok: false, error: 'Escreva uma mensagem.' };
      const msgId = makeSafeId('p2pmsg');
      try {
        await setDoc(doc(db, 'p2pOrders', orderId, 'messages', msgId), {
          id: msgId,
          orderId,
          senderId: user.uid,
          senderName: (profile.fullName || user.email?.split('@')[0] || 'Utilizador').slice(0, 120),
          text: clean,
          isProof,
          createdAt: serverTimestamp(),
        });
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro ao enviar mensagem.';
        return { ok: false, error: msg };
      }
    },
    [user, profile],
  );

  // --- Loja Lifestyle (Gift Cards & eSIM Internacional) ---
  const purchaseLifestyleItem = useCallback(
    async ({
      itemId,
      itemTitle,
      brand,
      region,
      category,
      tierLabel,
      currency,
      priceAmount,
      usdEquivalent,
      idempotencyKey,
    }: {
      itemId: string;
      itemTitle: string;
      brand: string;
      region: string;
      category: LifestyleCategory;
      tierLabel: string;
      currency: LifestyleCurrency;
      priceAmount: number;
      usdEquivalent: number;
      idempotencyKey?: string;
    }): Promise<{ ok: boolean; order?: LifestyleOrder; error?: string }> => {
      if (!user || !profile) return { ok: false, error: 'Sessão necessária.' };
      const allowed: LifestyleCurrency[] = ['USDT', 'USDC', 'EUR', 'AOA'];
      if (!allowed.includes(currency)) return { ok: false, error: 'Moeda não suportada.' };
      const safePrice = Number(Number(priceAmount).toFixed(2));
      if (!Number.isFinite(safePrice) || safePrice <= 0) return { ok: false, error: 'Preço inválido.' };

      const idemKey = (idempotencyKey || makeSafeId('life_idem')).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 88);
      const orderId = makeSafeId('life');
      let created: LifestyleOrder | null = null;

      try {
        await runTransaction(db, async (trx) => {
          const ledgerRef = doc(db, 'ledgerEntries', idemKey);
          if ((await trx.get(ledgerRef)).exists()) throw new Error('DUPLICATE_IDEMPOTENCY');

          const userRef = doc(db, 'users', user.uid);
          const userSnap = await trx.get(userRef);
          if (!userSnap.exists()) throw new Error('Perfil não encontrado.');
          const curUser = userSnap.data() as UserProfile;

          const curAvail = getWalletBalance(curUser, currency);
          if (curAvail < safePrice) {
            throw new Error(`Saldo insuficiente em ${currency}. Disponível: ${curAvail}.`);
          }

          const patch = buildWalletUpdate(curUser, currency, -safePrice, 0);
          trx.update(userRef, {
            ...patch,
            updatedAt: serverTimestamp(),
          });

          const orderDoc: LifestyleOrder = {
            id: orderId,
            ownerId: user.uid,
            ownerName: (curUser.fullName || profile.fullName).slice(0, 120),
            ownerEmail: (curUser.email || profile.email).slice(0, 160),
            itemId,
            itemTitle: itemTitle.slice(0, 120),
            brand: brand.slice(0, 60),
            region: region.slice(0, 60),
            category,
            tierLabel: tierLabel.slice(0, 60),
            currency,
            priceAmount: safePrice,
            usdEquivalent: Number(Number(usdEquivalent).toFixed(2)),
            status: 'PROCESSING',
            idempotencyKey: idemKey,
            environment,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          created = orderDoc;
          trx.set(doc(db, 'lifestyleOrders', orderId), orderDoc);

          // Immutable Ledger DEBIT entry (channel: 'LIFESTYLE')
          trx.set(ledgerRef, {
            id: idemKey,
            operationId: orderId,
            entryType: 'lifestyle_purchase',
            direction: 'DEBIT',
            channel: 'LIFESTYLE',
            debitAccount: `customer:${user.uid}:available:${currency}`,
            creditAccount: `platform:lifestyle_revenue:${currency}`,
            asset: currency,
            amount: safePrice,
            environment,
            reference: orderId,
            ownerId: user.uid,
            description: `Compra Lifestyle: ${itemTitle} (${tierLabel})`.slice(0, 300),
            actorUid: user.uid,
            actorEmail: (user.email || curUser.email).slice(0, 160),
            createdAt: serverTimestamp(),
          });
        });

        await createNotification(
          user.uid,
          'Pedido Lifestyle registado',
          `${itemTitle} (${tierLabel}) pago com ${safePrice} ${currency}. Em processamento para entrega.`,
          'system',
        );
        pushToast({
          type: 'success',
          title: 'Compra efetuada na Loja Lifestyle!',
          description: 'O pedido está em processamento e o código/eSIM aparecerá no histórico.',
        });
        return { ok: true, order: created || undefined };
      } catch (err) {
        const raw = err instanceof Error ? err.message : 'Erro ao processar compra.';
        const friendly = raw === 'DUPLICATE_IDEMPOTENCY' ? 'Compra já registada (idempotência).' : raw;
        pushToast({ type: 'error', title: 'Erro na compra', description: friendly });
        return { ok: false, error: friendly };
      }
    },
    [user, profile, environment, createNotification, pushToast],
  );

  const adminDeliverLifestyleOrder = useCallback(
    async (orderId: string, deliveryCode: string, deliveryNotes = ''): Promise<boolean> => {
      if ((!isSuperAdmin && !isActiveStaff) || !user) return false;
      const cleanCode = deliveryCode.trim().slice(0, 500);
      if (!cleanCode) {
        pushToast({ type: 'error', title: 'Insira o código do voucher ou link de ativação eSIM.' });
        return false;
      }
      try {
        const orderRef = doc(db, 'lifestyleOrders', orderId);
        const snap = await getDoc(orderRef);
        if (!snap.exists()) return false;
        const ord = snap.data() as LifestyleOrder;

        await updateDoc(orderRef, {
          status: 'DELIVERED',
          deliveryCode: cleanCode,
          deliveryNotes: deliveryNotes.trim().slice(0, 600),
          deliveredBy: (user.email || user.uid).slice(0, 160),
          deliveredAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        await createNotification(
          ord.ownerId,
          `${ord.itemTitle} entregue!`,
          `O teu pedido (${ord.tierLabel}) já tem o código/ativação disponível na Loja Lifestyle.`,
          'deposit',
        );
        await writeAuditLog('DELIVER_LIFESTYLE_ORDER', `lifestyleOrders/${orderId}`, `${ord.brand} ${ord.tierLabel}`);
        pushToast({ type: 'success', title: 'Pedido Lifestyle entregue', description: 'Código disponibilizado ao cliente.' });
        return true;
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `lifestyleOrders/${orderId}`);
        return false;
      }
    },
    [isSuperAdmin, isActiveStaff, user, createNotification, writeAuditLog, pushToast],
  );

  // --- Upload receipt/image to Cloudinary (unsigned preset moneypay_kyc / vq0qmpyp) ---
  const uploadReceiptToCloudinary = useCallback(async (file: File, label = 'Comprovativo'): Promise<string> => {
    const cloudName = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME?.trim() || 'vq0qmpyp';
    const uploadPreset = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET?.trim() || 'moneypay_kyc';
    if (!file.type.startsWith('image/')) {
      throw new Error(`O ficheiro de "${label}" deve ser uma imagem (JPG, PNG ou WEBP).`);
    }
    if (file.size > 10 * 1024 * 1024) {
      throw new Error(`A imagem "${label}" excede o limite de 10 MB.`);
    }
    const formData = new FormData();
    formData.append('file', file);
    formData.append('upload_preset', uploadPreset);
    const res = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, {
      method: 'POST',
      body: formData,
    });
    const json = (await res.json().catch(() => null)) as { secure_url?: string; error?: { message?: string } } | null;
    if (!res.ok || !json?.secure_url) {
      throw new Error(json?.error?.message || `Falha ao enviar "${label}" para o servidor de imagens.`);
    }
    return json.secure_url;
  }, []);

  // --- Platform Settings: Wallets & Earn Config (Admin) ---
  const savePlatformWalletsConfig = useCallback(
    async (cfg: Omit<PlatformWalletsConfig, 'updatedBy' | 'updatedAt'>): Promise<boolean> => {
      if ((!isSuperAdmin && !isActiveStaff) || !user) return false;
      const aoHolder = (cfg.aoAccountHolder ?? cfg.accountHolderAoa ?? '').trim();
      const aoIban = (cfg.aoIban ?? cfg.ibanAoa ?? '').trim();
      const aoMcx = (cfg.aoMulticaixaExpress ?? cfg.multicaixaExpress ?? '').trim();
      const euHolder = (cfg.euAccountHolder ?? cfg.accountHolderEur ?? '').trim();
      const euIban = (cfg.euIban ?? cfg.ibanEur ?? '').trim();
      const euBic = (cfg.euBicSwift ?? cfg.bicEur ?? '').trim();
      const euBank = (cfg.euBankName ?? cfg.bankNameEur ?? '').trim();
      const trc20 = (cfg.trc20Address ?? cfg.cryptoAddresses?.TRC20 ?? '').trim();
      const bep20 = (cfg.bep20Address ?? cfg.cryptoAddresses?.BEP20 ?? '').trim();
      const erc20 = (cfg.erc20Address ?? cfg.cryptoAddresses?.ERC20 ?? '').trim();
      const solana = (cfg.solanaAddress ?? cfg.cryptoAddresses?.Solana ?? '').trim();
      try {
        await setDoc(
          doc(db, 'platformSettings', 'wallets'),
          {
            id: 'wallets',
            visaCheckoutUrl: (cfg.visaCheckoutUrl || '').trim(),
            visaInstructions: (cfg.visaInstructions || '').trim(),
            bankNameAoa: (cfg.bankNameAoa || '').trim(),
            accountHolderAoa: aoHolder,
            ibanAoa: aoIban,
            multicaixaExpress: aoMcx,
            aoAccountHolder: aoHolder,
            aoIban,
            aoMulticaixaExpress: aoMcx,
            bankNameEur: euBank,
            accountHolderEur: euHolder,
            ibanEur: euIban,
            bicEur: euBic,
            euAccountHolder: euHolder,
            euIban,
            euBicSwift: euBic,
            euBankName: euBank,
            trc20Address: trc20,
            bep20Address: bep20,
            erc20Address: erc20,
            solanaAddress: solana,
            networkAddresses: {
              ...(platformWallets.networkAddresses || {}),
              ...(cfg.networkAddresses || {}),
              trc20,
              TRC20: trc20,
              bep20,
              BEP20: bep20,
              erc20,
              ERC20: erc20,
              sol: solana,
              SPL: solana,
              Solana: solana,
            },
            cryptoAddresses: {
              TRC20: trc20,
              BEP20: bep20,
              ERC20: erc20,
              Solana: solana,
            },
            updatedBy: (user.email || user.uid).slice(0, 160),
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        );
        await writeAuditLog('UPDATE_PLATFORM_WALLETS', 'platformSettings/wallets', 'Atualizado Checkout/IBAN/MCX/Redes Cripto');
        pushToast({ type: 'success', title: 'Carteiras, bancos e checkout guardados.' });
        return true;
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'platformSettings/wallets');
        return false;
      }
    },
    [isSuperAdmin, isActiveStaff, user, platformWallets.networkAddresses, writeAuditLog, pushToast],
  );

  const saveNetworkDepositAddress = useCallback(
    async (network: NetworkConfig, address: string): Promise<{ ok: boolean; error?: string }> => {
      if (!user || (!isSuperAdmin && !isActiveStaff && !hasPermission('manage_rates') && !hasPermission('manage_wallets'))) {
        const msg = 'Sem permissão para guardar endereços de depósito.';
        pushToast({ type: 'error', title: 'Acesso negado', description: msg });
        return { ok: false, error: msg };
      }
      const cleanAddr = address.trim();
      const codeUpper = network.code.toUpperCase();
      const nextNetworkAddresses: Record<string, string> = {
        ...(platformWallets.networkAddresses || {}),
        [network.id]: cleanAddr,
        [network.code]: cleanAddr,
      };
      const nextCryptoAddresses = {
        TRC20: codeUpper === 'TRC20' ? cleanAddr : (platformWallets.cryptoAddresses?.TRC20 ?? platformWallets.trc20Address ?? ''),
        BEP20: codeUpper === 'BEP20' ? cleanAddr : (platformWallets.cryptoAddresses?.BEP20 ?? platformWallets.bep20Address ?? ''),
        ERC20: codeUpper === 'ERC20' ? cleanAddr : (platformWallets.cryptoAddresses?.ERC20 ?? platformWallets.erc20Address ?? ''),
        Solana:
          codeUpper === 'SPL' || codeUpper === 'SOLANA'
            ? cleanAddr
            : (platformWallets.cryptoAddresses?.Solana ?? platformWallets.solanaAddress ?? ''),
      };
      try {
        await setDoc(
          doc(db, 'platformSettings', 'wallets'),
          {
            id: 'wallets',
            networkAddresses: nextNetworkAddresses,
            cryptoAddresses: nextCryptoAddresses,
            trc20Address: nextCryptoAddresses.TRC20,
            bep20Address: nextCryptoAddresses.BEP20,
            erc20Address: nextCryptoAddresses.ERC20,
            solanaAddress: nextCryptoAddresses.Solana,
            updatedBy: (user.email || user.uid).slice(0, 160),
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        );

        try {
          await setDoc(
            doc(db, 'networks', network.id),
            { ...network, depositAddress: cleanAddr, updatedAt: serverTimestamp() },
            { merge: true },
          );
        } catch {
          // platformSettings/wallets remains authoritative
        }

        setPlatformWallets((prev) => ({
          ...prev,
          trc20Address: nextCryptoAddresses.TRC20,
          bep20Address: nextCryptoAddresses.BEP20,
          erc20Address: nextCryptoAddresses.ERC20,
          solanaAddress: nextCryptoAddresses.Solana,
          networkAddresses: nextNetworkAddresses,
          cryptoAddresses: nextCryptoAddresses,
        }));
        setNetworks((prev) =>
          prev.map((n) => (n.id === network.id ? { ...n, depositAddress: cleanAddr } : n)),
        );
        void writeAuditLog('UPDATE_NETWORK_ADDRESS', 'platformSettings/wallets', `${network.code}=${cleanAddr || '(vazio)'}`);
        pushToast({
          type: 'success',
          title: 'Endereço guardado com sucesso!',
          description: `${network.name} (${network.code}) atualizado de forma persistente.`,
        });
        return { ok: true };
      } catch (err) {
        const code = (err as { code?: string })?.code ? ` (${(err as { code?: string }).code})` : '';
        const msg = err instanceof Error ? `${err.message}${code}` : 'Falha ao gravar endereço no Firestore.';
        pushToast({
          type: 'error',
          title: 'Erro ao guardar endereço',
          description: msg,
        });
        return { ok: false, error: msg };
      }
    },
    [user, isSuperAdmin, isActiveStaff, hasPermission, platformWallets, writeAuditLog, pushToast],
  );

  const savePlatformFeesConfig = useCallback(
    async (cfg: Omit<PlatformFeesConfig, 'updatedBy' | 'updatedAt'>): Promise<boolean> => {
      if ((!isSuperAdmin && !isActiveStaff) || !user) return false;
      try {
        const sanitized = {
          id: 'fees',
          withdrawFeeTrc20: Math.max(0, Number(cfg.withdrawFeeTrc20) || 0),
          withdrawFeeBep20: Math.max(0, Number(cfg.withdrawFeeBep20) || 0),
          withdrawFeeErc20: Math.max(0, Number(cfg.withdrawFeeErc20) || 0),
          withdrawFeeSolana: Math.max(0, Number(cfg.withdrawFeeSolana) || 0),
          withdrawFeeFiatPercent: Math.max(0, Math.min(25, Number(cfg.withdrawFeeFiatPercent) || 0)),
          cardQuarantineEnabled: typeof cfg.cardQuarantineEnabled === 'boolean' ? cfg.cardQuarantineEnabled : true,
          cardQuarantineThresholdUsd: Math.max(0, Number(cfg.cardQuarantineThresholdUsd ?? 50) || 0),
          cardQuarantineHours: Math.max(1, Number(cfg.cardQuarantineHours ?? 24) || 24),
          updatedBy: (user.email || user.uid).slice(0, 160),
          updatedAt: serverTimestamp(),
        };
        await setDoc(doc(db, 'platformSettings', 'fees'), sanitized, { merge: true });
        await writeAuditLog(
          'UPDATE_PLATFORM_FEES',
          'platformSettings/fees',
          `TRC20=${sanitized.withdrawFeeTrc20} BEP20=${sanitized.withdrawFeeBep20} ERC20=${sanitized.withdrawFeeErc20} SOL=${sanitized.withdrawFeeSolana} FIAT=${sanitized.withdrawFeeFiatPercent}% QUAR=${sanitized.cardQuarantineEnabled}/${sanitized.cardQuarantineThresholdUsd}USD/${sanitized.cardQuarantineHours}h`,
        );
        pushToast({ type: 'success', title: 'Taxas e regras de quarentena guardadas.' });
        return true;
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'platformSettings/fees');
        return false;
      }
    },
    [isSuperAdmin, isActiveStaff, user, writeAuditLog, pushToast],
  );

  const savePlatformEarnConfig = useCallback(
    async (cfg: Omit<PlatformEarnConfig, 'updatedBy' | 'updatedAt'>): Promise<boolean> => {
      if ((!isSuperAdmin && !isActiveStaff) || !user) return false;
      try {
        await setDoc(
          doc(db, 'platformSettings', 'earn'),
          {
            ...cfg,
            id: 'earn',
            updatedBy: (user.email || user.uid).slice(0, 160),
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        );
        await writeAuditLog('UPDATE_PLATFORM_EARN', 'platformSettings/earn', `USDT Flex ${cfg.usdtFlexibleApy}% / Lock ${cfg.usdtLocked30dApy}%`);
        pushToast({ type: 'success', title: 'Taxas Earn & Crédito atualizadas.' });
        return true;
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'platformSettings/earn');
        return false;
      }
    },
    [isSuperAdmin, isActiveStaff, user, writeAuditLog, pushToast],
  );

  // --- 6-Digit Transaction Security PIN (SHA-256 salted with uid) ---
  const computePinHash = useCallback(async (pin6: string, ownerUid: string): Promise<string> => {
    const encoded = new TextEncoder().encode(`${pin6}:${ownerUid}:mp_v1`);
    const digest = await crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }, []);

  const setTransactionPin = useCallback(
    async (pin6: string): Promise<{ ok: boolean; error?: string }> => {
      if (!user) return { ok: false, error: 'Sessão inválida.' };
      if (!/^[0-9]{6}$/.test(pin6)) {
        return { ok: false, error: 'O PIN deve conter exatamente 6 dígitos numéricos.' };
      }
      try {
        const pinHash = await computePinHash(pin6, user.uid);
        await updateDoc(doc(db, 'users', user.uid), {
          pinHash,
          updatedAt: serverTimestamp(),
        });
        pushToast({ type: 'success', title: 'PIN de segurança de 6 dígitos ativado.' });
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro ao guardar PIN.';
        return { ok: false, error: msg };
      }
    },
    [user, computePinHash, pushToast],
  );

  const verifyTransactionPin = useCallback(
    async (pin6: string): Promise<boolean> => {
      if (!user || !profile?.pinHash) return false;
      if (!/^[0-9]{6}$/.test(pin6)) return false;
      const hash = await computePinHash(pin6, user.uid);
      return hash === profile.pinHash;
    },
    [user, profile?.pinHash, computePinHash],
  );

  // --- Simple Earn (Atomic runTransaction) ---
  const subscribeEarn = useCallback(
    async ({
      asset,
      planType,
      amount,
    }: {
      asset: EarnAsset;
      planType: EarnPlanType;
      amount: number;
    }): Promise<{ ok: boolean; error?: string }> => {
      if (!user || !profile) return { ok: false, error: 'Sessão expirada.' };
      const cleanAmt = Number(Number(amount).toFixed(2));
      const minAmt = platformEarn.minSubscribeAmount || 10;
      if (!Number.isFinite(cleanAmt) || cleanAmt < minAmt) {
        return { ok: false, error: `O valor mínimo para subscrição é ${minAmt} ${asset}.` };
      }
      const apyPct =
        asset === 'USDT'
          ? planType === 'flexible'
            ? platformEarn.usdtFlexibleApy
            : platformEarn.usdtLocked30dApy
          : planType === 'flexible'
          ? platformEarn.usdcFlexibleApy
          : platformEarn.usdcLocked30dApy;

      const subId = makeSafeId('earn');
      const idemKey = makeSafeId('earn_idem');
      const nowMs = Date.now();
      const maturesAtMs = planType === 'locked_30d' ? nowMs + 30 * 24 * 60 * 60 * 1000 : null;

      try {
        await runTransaction(db, async (trx) => {
          const userRef = doc(db, 'users', user.uid);
          const ledgerRef = doc(db, 'ledgerEntries', idemKey);
          const [uSnap, lSnap] = await Promise.all([trx.get(userRef), trx.get(ledgerRef)]);
          if (lSnap.exists()) throw new Error('Subscrição duplicada.');
          if (!uSnap.exists()) throw new Error('Perfil não encontrado.');
          const cur = uSnap.data() as UserProfile;
          const avail = getWalletBalance(cur, asset);
          if (avail < cleanAmt) {
            throw new Error(`Saldo disponível insuficiente em ${asset} (${avail.toFixed(2)} ${asset}).`);
          }
          const field = asset === 'USDT' ? 'balanceUsdt' : 'balanceUsdc';
          const lockedMap = { ...(cur.lockedBalances || {}) };
          lockedMap[asset] = Number((Number(lockedMap[asset] || 0) + cleanAmt).toFixed(2));

          trx.update(userRef, {
            [field]: Number((avail - cleanAmt).toFixed(2)),
            lockedBalances: lockedMap,
            updatedAt: serverTimestamp(),
          });
          trx.set(doc(db, 'earnSubscriptions', subId), {
            id: subId,
            ownerId: user.uid,
            ownerEmail: (profile.email || user.email || '').slice(0, 160),
            asset,
            planType,
            principal: cleanAmt,
            apyPct,
            startedAtMs: nowMs,
            maturesAtMs,
            status: 'ACTIVE',
            idempotencyKey: idemKey,
            environment,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          trx.set(ledgerRef, {
            id: idemKey,
            operationId: subId,
            entryType: 'earn_subscribe',
            direction: 'LOCK',
            channel: 'EARN',
            debitAccount: `customer:${user.uid}:wallet:${asset}`,
            creditAccount: `customer:${user.uid}:earn:${asset}`,
            asset,
            amount: cleanAmt,
            environment,
            reference: subId.toUpperCase(),
            ownerId: user.uid,
            description: `Subscrição Simple Earn ${planType === 'flexible' ? 'Flexível' : 'Bloqueado 30d'} (${apyPct}% APY)`,
            actorUid: user.uid,
            actorEmail: (user.email || profile.email).slice(0, 160),
            createdAt: serverTimestamp(),
          });
        });
        pushToast({
          type: 'success',
          title: 'Subscrição Simple Earn confirmada!',
          description: `${cleanAmt.toFixed(2)} ${asset} a render ${apyPct}% APY.`,
        });
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro ao subscrever Earn.';
        pushToast({ type: 'error', title: 'Falha na subscrição', description: msg });
        return { ok: false, error: msg };
      }
    },
    [user, profile, platformEarn, environment, pushToast],
  );

  const redeemEarn = useCallback(
    async (subId: string): Promise<{ ok: boolean; error?: string }> => {
      if (!user || !profile) return { ok: false, error: 'Sessão expirada.' };
      const idemKey = makeSafeId('earn_red');
      try {
        await runTransaction(db, async (trx) => {
          const subRef = doc(db, 'earnSubscriptions', subId);
          const userRef = doc(db, 'users', user.uid);
          const ledgerRef = doc(db, 'ledgerEntries', idemKey);
          const [subSnap, uSnap, lSnap] = await Promise.all([trx.get(subRef), trx.get(userRef), trx.get(ledgerRef)]);
          if (lSnap.exists()) throw new Error('Resgate duplicado.');
          if (!subSnap.exists()) throw new Error('Subscrição não encontrada.');
          if (!uSnap.exists()) throw new Error('Perfil não encontrado.');
          const sub = subSnap.data() as EarnSubscription;
          if (sub.ownerId !== user.uid) throw new Error('Sem permissão.');
          if (sub.status !== 'ACTIVE') throw new Error('Esta subscrição já foi resgatada.');
          const nowMs = Date.now();
          if (sub.planType === 'locked_30d' && sub.maturesAtMs && nowMs < sub.maturesAtMs) {
            throw new Error('O plano bloqueado de 30 dias ainda não atingiu a data de vencimento.');
          }
          const daysElapsed = Math.max(0, (nowMs - (sub.startedAtMs || nowMs)) / (1000 * 60 * 60 * 24));
          const yieldEarned = Number(((sub.principal * (sub.apyPct / 100) * daysElapsed) / 365).toFixed(4));
          const totalReturn = Number((sub.principal + yieldEarned).toFixed(2));

          const cur = uSnap.data() as UserProfile;
          const field = sub.asset === 'USDT' ? 'balanceUsdt' : 'balanceUsdc';
          const avail = getWalletBalance(cur, sub.asset);
          const lockedMap = { ...(cur.lockedBalances || {}) };
          lockedMap[sub.asset] = Number(Math.max(0, Number(lockedMap[sub.asset] || 0) - sub.principal).toFixed(2));

          trx.update(userRef, {
            [field]: Number((avail + totalReturn).toFixed(2)),
            lockedBalances: lockedMap,
            updatedAt: serverTimestamp(),
          });
          trx.update(subRef, {
            status: 'REDEEMED',
            redeemedAmount: totalReturn,
            yieldEarned,
            redeemedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          trx.set(ledgerRef, {
            id: idemKey,
            operationId: subId,
            entryType: 'earn_redeem',
            direction: 'CREDIT',
            channel: 'EARN',
            debitAccount: `customer:${user.uid}:earn:${sub.asset}`,
            creditAccount: `customer:${user.uid}:wallet:${sub.asset}`,
            asset: sub.asset,
            amount: totalReturn,
            environment,
            reference: subId.toUpperCase(),
            ownerId: user.uid,
            description: `Resgate Simple Earn (${sub.principal.toFixed(2)} + ${yieldEarned.toFixed(4)} juros)`,
            actorUid: user.uid,
            actorEmail: (user.email || profile.email).slice(0, 160),
            createdAt: serverTimestamp(),
          });
        });
        pushToast({ type: 'success', title: 'Resgate Earn creditado na carteira!' });
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro ao resgatar Earn.';
        pushToast({ type: 'error', title: 'Falha no resgate', description: msg });
        return { ok: false, error: msg };
      }
    },
    [user, profile, environment, pushToast],
  );

  // --- Crédito Cripto (Collateralized Loan: Lock BTC/ETH -> Release USDT) ---
  const takeCryptoLoan = useCallback(
    async ({
      collateralAsset,
      collateralAmount,
      ltvPct,
    }: {
      collateralAsset: LoanCollateralAsset;
      collateralAmount: number;
      ltvPct: number;
    }): Promise<{ ok: boolean; error?: string }> => {
      if (!user || !profile) return { ok: false, error: 'Sessão expirada.' };
      const cleanCol = Number(Number(collateralAmount).toFixed(6));
      const cleanLtv = Math.min(65, Math.max(50, Math.round(ltvPct)));
      if (!Number.isFinite(cleanCol) || cleanCol <= 0) {
        return { ok: false, error: 'Introduz uma quantidade válida de garantia.' };
      }
      const priceUsd =
        collateralAsset === 'BTC'
          ? exchangeConfig.btcPriceUsd || 92000
          : exchangeConfig.ethPriceUsd || 3200;
      const collateralValueUsd = Number((cleanCol * priceUsd).toFixed(2));
      const principalUsdt = Number(((collateralValueUsd * cleanLtv) / 100).toFixed(2));
      const apr = platformEarn.loanInterestAprPct || 6.5;
      // 30-day cycle estimated interest
      const totalRepayUsdt = Number((principalUsdt * (1 + apr / 100 / 12)).toFixed(2));

      const loanId = makeSafeId('loan');
      const lockLedgerId = makeSafeId('loan_lock');
      const disbLedgerId = makeSafeId('loan_disb');

      try {
        await runTransaction(db, async (trx) => {
          const userRef = doc(db, 'users', user.uid);
          const lockRef = doc(db, 'ledgerEntries', lockLedgerId);
          const disbRef = doc(db, 'ledgerEntries', disbLedgerId);
          const [uSnap, lSnap] = await Promise.all([trx.get(userRef), trx.get(lockRef)]);
          if (lSnap.exists()) throw new Error('Empréstimo duplicado.');
          if (!uSnap.exists()) throw new Error('Perfil não encontrado.');
          const cur = uSnap.data() as UserProfile;
          const availCol = getWalletBalance(cur, collateralAsset);
          if (availCol < cleanCol) {
            throw new Error(`Saldo insuficiente em ${collateralAsset} (${availCol} ${collateralAsset}).`);
          }
          const colField = collateralAsset === 'BTC' ? 'balanceBtc' : 'balanceEth';
          const availUsdt = getWalletBalance(cur, 'USDT');
          const lockedMap = { ...(cur.lockedBalances || {}) };
          lockedMap[collateralAsset] = Number((Number(lockedMap[collateralAsset] || 0) + cleanCol).toFixed(6));

          trx.update(userRef, {
            [colField]: Number((availCol - cleanCol).toFixed(6)),
            balanceUsdt: Number((availUsdt + principalUsdt).toFixed(2)),
            lockedBalances: lockedMap,
            updatedAt: serverTimestamp(),
          });
          trx.set(doc(db, 'cryptoLoans', loanId), {
            id: loanId,
            ownerId: user.uid,
            ownerEmail: (profile.email || user.email || '').slice(0, 160),
            collateralAsset,
            collateralAmount: cleanCol,
            collateralPriceUsd: priceUsd,
            collateralValueUsd,
            ltvPct: cleanLtv,
            loanAsset: 'USDT',
            principalUsdt,
            interestAprPct: apr,
            totalRepayUsdt,
            status: 'ACTIVE',
            idempotencyKey: lockLedgerId,
            environment,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          trx.set(lockRef, {
            id: lockLedgerId,
            operationId: loanId,
            entryType: 'loan_collateral_lock',
            direction: 'LOCK',
            channel: 'CREDIT',
            debitAccount: `customer:${user.uid}:wallet:${collateralAsset}`,
            creditAccount: `customer:${user.uid}:collateral:${collateralAsset}`,
            asset: collateralAsset,
            amount: cleanCol,
            environment,
            reference: loanId.toUpperCase(),
            ownerId: user.uid,
            description: `Garantia bloqueada Crédito Cripto (${cleanLtv}% LTV)`,
            actorUid: user.uid,
            actorEmail: (user.email || profile.email).slice(0, 160),
            createdAt: serverTimestamp(),
          });
          trx.set(disbRef, {
            id: disbLedgerId,
            operationId: loanId,
            entryType: 'loan_disburse',
            direction: 'CREDIT',
            channel: 'CREDIT',
            debitAccount: `platform:credit_pool:USDT`,
            creditAccount: `customer:${user.uid}:wallet:USDT`,
            asset: 'USDT',
            amount: principalUsdt,
            environment,
            reference: loanId.toUpperCase(),
            ownerId: user.uid,
            description: `Liquidez libertada Crédito Cripto (${cleanCol} ${collateralAsset} em colateral)`,
            actorUid: user.uid,
            actorEmail: (user.email || profile.email).slice(0, 160),
            createdAt: serverTimestamp(),
          });
        });
        pushToast({
          type: 'success',
          title: 'Crédito Cripto libertado!',
          description: `${principalUsdt.toFixed(2)} USDT creditados na tua carteira.`,
        });
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro ao solicitar Crédito Cripto.';
        pushToast({ type: 'error', title: 'Falha no crédito', description: msg });
        return { ok: false, error: msg };
      }
    },
    [user, profile, exchangeConfig.btcPriceUsd, exchangeConfig.ethPriceUsd, platformEarn.loanInterestAprPct, environment, pushToast],
  );

  const repayCryptoLoan = useCallback(
    async (loanId: string): Promise<{ ok: boolean; error?: string }> => {
      if (!user || !profile) return { ok: false, error: 'Sessão expirada.' };
      const idemKey = makeSafeId('loan_repay');
      try {
        await runTransaction(db, async (trx) => {
          const loanRef = doc(db, 'cryptoLoans', loanId);
          const userRef = doc(db, 'users', user.uid);
          const ledgerRef = doc(db, 'ledgerEntries', idemKey);
          const [loanSnap, uSnap, lSnap] = await Promise.all([trx.get(loanRef), trx.get(userRef), trx.get(ledgerRef)]);
          if (lSnap.exists()) throw new Error('Liquidação duplicada.');
          if (!loanSnap.exists()) throw new Error('Empréstimo não encontrado.');
          if (!uSnap.exists()) throw new Error('Perfil não encontrado.');
          const loan = loanSnap.data() as CryptoLoan;
          if (loan.ownerId !== user.uid) throw new Error('Sem permissão.');
          if (loan.status !== 'ACTIVE') throw new Error('Este empréstimo já foi liquidado.');
          const cur = uSnap.data() as UserProfile;
          const availUsdt = getWalletBalance(cur, 'USDT');
          if (availUsdt < loan.totalRepayUsdt) {
            throw new Error(`Saldo USDT insuficiente para liquidar (${loan.totalRepayUsdt.toFixed(2)} USDT necessários).`);
          }
          const colField = loan.collateralAsset === 'BTC' ? 'balanceBtc' : 'balanceEth';
          const availCol = getWalletBalance(cur, loan.collateralAsset);
          const lockedMap = { ...(cur.lockedBalances || {}) };
          lockedMap[loan.collateralAsset] = Number(
            Math.max(0, Number(lockedMap[loan.collateralAsset] || 0) - loan.collateralAmount).toFixed(6),
          );

          trx.update(userRef, {
            balanceUsdt: Number((availUsdt - loan.totalRepayUsdt).toFixed(2)),
            [colField]: Number((availCol + loan.collateralAmount).toFixed(6)),
            lockedBalances: lockedMap,
            updatedAt: serverTimestamp(),
          });
          trx.update(loanRef, {
            status: 'REPAID',
            repaidAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          trx.set(ledgerRef, {
            id: idemKey,
            operationId: loanId,
            entryType: 'loan_repay',
            direction: 'DEBIT',
            channel: 'CREDIT',
            debitAccount: `customer:${user.uid}:wallet:USDT`,
            creditAccount: `platform:credit_pool:USDT`,
            asset: 'USDT',
            amount: loan.totalRepayUsdt,
            environment,
            reference: loanId.toUpperCase(),
            ownerId: user.uid,
            description: `Reembolso Crédito Cripto + desbloqueio de ${loan.collateralAmount} ${loan.collateralAsset}`,
            actorUid: user.uid,
            actorEmail: (user.email || profile.email).slice(0, 160),
            createdAt: serverTimestamp(),
          });
        });
        pushToast({ type: 'success', title: 'Empréstimo liquidado e garantia desbloqueada!' });
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro ao reembolsar empréstimo.';
        pushToast({ type: 'error', title: 'Falha no reembolso', description: msg });
        return { ok: false, error: msg };
      }
    },
    [user, profile, environment, pushToast],
  );

  const value = useMemo<AppContextValue>(
    () => ({
      authReady, user, profile, isAdmin, isSuperAdmin, isActiveStaff, staffRole, staffPermissions, hasPermission,
      staffList, theme, toggleTheme, lang, setLang, t,
      environment, setEnvironment, exchangeConfig, platformRates, platformWallets, platformFees, platformEarn, networks, integrations, integrationLogs,
      blockchainWallets, blockchainEvents, custodyWallets, custodyTransfers, depositAddresses,
      ledgerEntries, userLedgerEntries, blockedAddresses, bankDetails,
      transactions, allTransactions, savedWallets, sessions, notifications, selectedNotificationId, setSelectedNotificationId,
      refunds, allRefunds, tickets, allTickets, allUsers, rateHistory,
      treasuryWithdrawals, auditLogs, toasts, pushToast, dismissToast,
      signInWithGoogle, signInWithEmail, registerWithEmail, resetPassword, logout,
      createDeposit, registerCryptoDepositIntent, buyCryptoOrder, sellCryptoOrder, executeUniversalConvert,
      sendCryptoWithdrawal, requestEurSepaWithdrawal, updateCardAction, updateCardLimits, updateCardPaymentPriority, simulateCardPayment,
      lookupPayRecipient, sendPayTransfer,
      addSavedWallet, removeSavedWallet, revokeSession, updateAccountProfile, submitKyc,
      markNotificationRead, markAllNotificationsRead, createSupportTicket, replyToSupportTicket, requestRefundForTx,
      refreshAdminData, updateExchangeConfig, updatePlatformRates, updateNetworkConfig, updateBankDetails,
      adminUpdateTransactionStatus, adminUpdateRefundStatus, adminUpdateTicket,
      adminUpdateUserKyc, adminUpdateUserCard, adminToggleAccountFreeze, adminFraudBalanceAction, adminFraudSeizureAction, adminAdjustUserBalance, adminRequestTreasuryWithdrawal,
      adminUpdateTreasuryStatus, createStaffMember, updateStaffMember, linkStaffUid,
      deleteStaffMember, sendStaffPasswordReset,
      saveIntegrationConfig, testIntegrationConnection, toggleIntegrationEnabled,
      saveBlockchainWallet, toggleBlockchainWallet, deleteBlockchainWallet,
      recordBlockchainDepositEvent, confirmAndCreditBlockchainEvent,
      requestCustomerDepositAddress, saveCustodyWalletVault, requestCustodyTransfer,
      decideCustodyTransfer, addBlockedAddress, removeBlockedAddress, recordLedgerEntry,
      p2pOffers, userP2POrders, allP2POrders, createP2POffer, updateP2POfferStatus,
      openP2POrder, markP2POrderPaid, releaseP2POrderEscrow, cancelP2POrder,
      disputeP2POrder, resolveP2PDispute, sendP2POrderMessage,
      lifestyleOrders, allLifestyleOrders, purchaseLifestyleItem, adminDeliverLifestyleOrder,
      earnSubscriptions, cryptoLoans, referrals,
      savePlatformWalletsConfig, saveNetworkDepositAddress, savePlatformFeesConfig, savePlatformEarnConfig, uploadReceiptToCloudinary,
      setTransactionPin, verifyTransactionPin,
      subscribeEarn, redeemEarn, takeCryptoLoan, repayCryptoLoan,
      seedInitialConfigIfMissing,
    }),
    [
      authReady, user, profile, isAdmin, isSuperAdmin, isActiveStaff, staffRole, staffPermissions, hasPermission,
      staffList, theme, toggleTheme, lang, setLang, t,
      environment, setEnvironment, exchangeConfig, platformRates, platformWallets, platformFees, platformEarn, networks, integrations, integrationLogs,
      blockchainWallets, blockchainEvents, custodyWallets, custodyTransfers, depositAddresses,
      ledgerEntries, userLedgerEntries, blockedAddresses, bankDetails,
      transactions, allTransactions, savedWallets, sessions, notifications, selectedNotificationId, setSelectedNotificationId,
      refunds, allRefunds, tickets, allTickets, allUsers, rateHistory,
      treasuryWithdrawals, auditLogs, toasts, pushToast, dismissToast,
      signInWithGoogle, signInWithEmail, registerWithEmail, resetPassword, logout,
      createDeposit, registerCryptoDepositIntent, buyCryptoOrder, sellCryptoOrder, executeUniversalConvert,
      sendCryptoWithdrawal, requestEurSepaWithdrawal, updateCardAction, updateCardLimits, updateCardPaymentPriority, simulateCardPayment,
      lookupPayRecipient, sendPayTransfer,
      addSavedWallet, removeSavedWallet, revokeSession, updateAccountProfile, submitKyc,
      markNotificationRead, markAllNotificationsRead, createSupportTicket, replyToSupportTicket, requestRefundForTx,
      refreshAdminData, updateExchangeConfig, updatePlatformRates, updateNetworkConfig, updateBankDetails,
      adminUpdateTransactionStatus, adminUpdateRefundStatus, adminUpdateTicket,
      adminUpdateUserKyc, adminUpdateUserCard, adminToggleAccountFreeze, adminFraudBalanceAction, adminFraudSeizureAction, adminAdjustUserBalance, adminRequestTreasuryWithdrawal,
      adminUpdateTreasuryStatus, createStaffMember, updateStaffMember, linkStaffUid,
      deleteStaffMember, sendStaffPasswordReset,
      saveIntegrationConfig, testIntegrationConnection, toggleIntegrationEnabled,
      saveBlockchainWallet, toggleBlockchainWallet, deleteBlockchainWallet,
      recordBlockchainDepositEvent, confirmAndCreditBlockchainEvent,
      requestCustomerDepositAddress, saveCustodyWalletVault, requestCustodyTransfer,
      decideCustodyTransfer, addBlockedAddress, removeBlockedAddress, recordLedgerEntry,
      p2pOffers, userP2POrders, allP2POrders, createP2POffer, updateP2POfferStatus,
      openP2POrder, markP2POrderPaid, releaseP2POrderEscrow, cancelP2POrder,
      disputeP2POrder, resolveP2PDispute, sendP2POrderMessage,
      lifestyleOrders, allLifestyleOrders, purchaseLifestyleItem, adminDeliverLifestyleOrder,
      earnSubscriptions, cryptoLoans, referrals,
      savePlatformWalletsConfig, saveNetworkDepositAddress, savePlatformFeesConfig, savePlatformEarnConfig, uploadReceiptToCloudinary,
      setTransactionPin, verifyTransactionPin,
      subscribeEarn, redeemEarn, takeCryptoLoan, repayCryptoLoan,
      seedInitialConfigIfMissing,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
