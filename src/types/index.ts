export type EnvironmentMode = 'demo' | 'production';
export type LanguageCode = 'pt' | 'en';
export type ThemeMode = 'light' | 'dark';

export type FiatCode = string; // ISO 4217 code (e.g. AOA, USD, EUR, GBP, BRL, MZN, ...)
export type CryptoCode = 'USDT' | 'USDC' | 'BTC' | 'ETH' | 'SOL' | 'BNB' | 'TRX' | 'XRP';
export type WalletCurrency = string; // 'AOA' | 'EUR' | 'USD' | 'GBP' | any ISO 4217 | CryptoCode

export type PaymentMethod = 'visa' | 'mastercard' | 'apple_pay' | 'bank_transfer' | 'sepa' | 'crypto';
export type BankSubMethod = 'national' | 'international' | 'sepa';
export type WalletProvider = 'Binance' | 'RedotPay' | 'Bybit' | 'Epay Wallet' | 'Outra';
export type IntegrationState = 'available' | 'pending_integration' | 'demo' | 'unavailable';

export type IntegrationConnectionState =
  | 'not_configured'
  | 'pending_integration'
  | 'connected'
  | 'error'
  | 'disabled';

export type IntegrationId =
  | 'bitgo'
  | 'fireblocks'
  | 'chain_btc'
  | 'chain_eth'
  | 'chain_bsc'
  | 'chain_trx'
  | 'chain_sol'
  | 'chain_xrp'
  | 'acquirer_cards'
  | 'sepa_rails'
  | 'bank_rails'
  | 'card_issuing'
  | 'apple_pay'
  | 'custody_crypto'
  | 'kyc_aml'
  | 'regulatory';

export interface IntegrationRecord {
  id: IntegrationId;
  title: string;
  category: 'payments' | 'banking' | 'cards' | 'crypto' | 'compliance' | 'custody' | 'blockchain';
  description: string;
  providerName: string;
  apiBaseUrl: string;
  publicKeyOrClientId: string;
  webhookUrl: string;
  webhookStatus?: 'not_configured' | 'awaiting_secret' | 'active' | 'error';
  supportedNetworks?: string[];
  secretEnvVarName: string;
  secretConfigured: boolean;
  environment: 'sandbox' | 'production';
  enabled: boolean;
  connectionState: IntegrationConnectionState;
  lastTestedAt?: unknown;
  lastSyncAt?: unknown;
  lastTestMessage: string;
  lastError: string;
  updatedBy: string;
  updatedAt?: unknown;
}

export interface IntegrationLogRecord {
  id: string;
  integrationId: string;
  action: 'configure' | 'test_connection' | 'enable' | 'disable' | 'error';
  status: 'ok' | 'warning' | 'error';
  message: string;
  actorUid: string;
  actorEmail: string;
  createdAt?: unknown;
}

export interface BlockchainWalletRecord {
  id: string;
  asset: CryptoCode;
  networkCode: string;
  networkName: string;
  depositAddress: string;
  memoTag?: string;
  minDeposit: number;
  confirmationsRequired: number;
  networkFee: number;
  enabled: boolean;
  monitorMode: 'manual_verification' | 'custody_webhook' | 'rpc_indexer';
  monitorStatus: 'not_configured' | 'awaiting_provider' | 'active' | 'error';
  instructions: string;
  updatedBy: string;
  updatedAt?: unknown;
}

export type BlockchainEventStatus =
  | 'detected'
  | 'confirming'
  | 'confirmed_credited'
  | 'wrong_network'
  | 'duplicate_blocked'
  | 'unmatched';

export interface BlockchainDepositEvent {
  id: string;
  txHash: string;
  asset: CryptoCode;
  networkCode: string;
  toAddress: string;
  amount: number;
  confirmations: number;
  requiredConfirmations: number;
  matchedUserId?: string;
  matchedUserEmail?: string;
  matchedTxId?: string;
  status: BlockchainEventStatus;
  notes?: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type CustodyProviderId = 'bitgo' | 'fireblocks' | 'none';
export type CustodyTier = 'hot' | 'warm' | 'cold';

export interface CustodyWalletVault {
  id: string;
  name: string;
  tier: CustodyTier;
  provider: CustodyProviderId;
  asset: CryptoCode;
  networkCode: string;
  environment: 'sandbox' | 'production';
  externalWalletId: string;
  publicAddress: string;
  operationalLimit: number;
  alertThresholdMin: number;
  alertThresholdMax: number;
  requiredApprovals: number;
  transferPolicy: string;
  autoReplenishEnabled: boolean;
  active: boolean;
  updatedBy: string;
  updatedAt?: unknown;
}

export type CustodyTransferStatus =
  | 'pending_approval'
  | 'approved'
  | 'rejected'
  | 'blocked_no_provider'
  | 'executed';

export interface CustodyTransferRequest {
  id: string;
  fromVaultId: string;
  fromTier: CustodyTier;
  toVaultId: string;
  toTier: CustodyTier;
  asset: CryptoCode;
  networkCode: string;
  amount: number;
  reason: string;
  environment: 'sandbox' | 'production';
  status: CustodyTransferStatus;
  requestedByUid: string;
  requestedByEmail: string;
  approvalsCount: number;
  requiredApprovals: number;
  approvedByEmails: string[];
  notes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CustomerDepositAddress {
  id: string;
  ownerId: string;
  asset: CryptoCode;
  networkCode: string;
  networkName: string;
  provider: CustodyProviderId;
  environment: 'sandbox' | 'production';
  address: string;
  memoTag?: string;
  providerAddressId?: string;
  status: 'active' | 'disabled';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type LedgerEntryType =
  | 'deposit'
  | 'withdrawal'
  | 'conversion'
  | 'buy'
  | 'sell'
  | 'commission'
  | 'network_fee'
  | 'refund'
  | 'authorized_adjustment'
  | 'internal_transfer'
  | 'p2p_escrow_hold'
  | 'p2p_escrow_release'
  | 'p2p_escrow_cancel'
  | 'p2p_fee';

export interface LedgerEntry {
  id: string;
  operationId: string;
  entryType: LedgerEntryType;
  debitAccount: string;
  creditAccount: string;
  asset: string;
  amount: number;
  environment: 'demo' | 'production';
  reference: string;
  ownerId?: string;
  description: string;
  actorUid: string;
  actorEmail: string;
  createdAt?: unknown;
}

export interface BlockedAddressRecord {
  id: string;
  address: string;
  networkCode: string;
  reason: string;
  addedByEmail: string;
  createdAt?: unknown;
}

export type StaffRole =
  | 'super_admin'
  | 'admin'
  | 'finance_manager'
  | 'support_agent'
  | 'auditor'
  | 'kyc_verifier';

export type StaffPermission =
  | 'view_users'
  | 'view_deposits'
  | 'manage_deposits'
  | 'view_withdrawals'
  | 'manage_withdrawals'
  | 'view_reports'
  | 'manage_rates'
  | 'manage_kyc'
  | 'manage_support'
  | 'manage_staff'
  | 'manage_banks'
  | 'manage_integrations'
  | 'manage_wallets'
  | 'manage_custody'
  | 'view_ledger'
  | 'view_audit';

export type StaffStatus = 'active' | 'blocked' | 'invited';

export interface StaffMemberRecord {
  id: string;
  linkedUid?: string;
  fullName: string;
  email: string;
  phone?: string;
  role: StaffRole;
  permissions: StaffPermission[];
  status: StaffStatus;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AdminMemberRecord {
  uid: string;
  fullName?: string;
  email: string;
  phone?: string;
  role: StaffRole | 'ops_admin';
  permissions?: StaffPermission[];
  active?: boolean;
  createdBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type TransactionType =
  | 'deposit'
  | 'buy_crypto'
  | 'sell_crypto'
  | 'conversion'
  | 'withdrawal_usdt'
  | 'withdrawal_usdc'
  | 'withdrawal_btc'
  | 'withdrawal_eth'
  | 'withdrawal_sol'
  | 'withdrawal_bnb'
  | 'withdrawal_trx'
  | 'withdrawal_xrp'
  | 'withdrawal_eur'
  | 'refund';

export type TransactionStatus =
  | 'pending'
  | 'under_review'
  | 'approved'
  | 'processing'
  | 'completed'
  | 'failed'
  | 'rejected'
  | 'returned'
  | 'refunded'
  | 'cancelled';

export type RefundStatus = 'pending' | 'under_review' | 'info_requested' | 'approved' | 'rejected';
export type KycStatus = 'unverified' | 'pending' | 'verified' | 'rejected' | 'additional_docs';
export type CardStatus = 'not_issued' | 'pending_issuance' | 'active' | 'frozen' | 'replacement_requested';
export type TicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed';
export type TicketCategory = 'pagamento' | 'conversao' | 'envio_usdt' | 'reembolso' | 'kyc' | 'outro';
export type NotificationCategory = 'deposit' | 'conversion' | 'withdrawal' | 'refund' | 'security' | 'system' | 'card';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface IsoCurrency {
  code: string;
  name: string;
  flag: string;
  regions: string;
  symbol?: string;
  /** Approximate reference units per 1 USD (used only as Demo quote baseline) */
  refPerUsd: number;
  /** Whether payment/liquidity rails exist in demo mode */
  supportedInDemo: boolean;
  /** Production integration readiness */
  integrationState: IntegrationState;
}

export interface ExchangeConfig {
  buyRateAoa: number;
  sellRateAoa: number;
  marginType: 'fixed' | 'percent';
  fixedMarginAoa: number;
  percentMargin: number;
  conversionFeePct: number;
  feePurchasePct: number;
  operationalCostAoa: number;
  feeVisaPct: number;
  feeMastercardPct: number;
  feeBankTransferPct: number;
  feeSepaPct: number;
  feeApplePayPct: number;
  usdcPriceUsd: number;
  btcPriceUsd?: number;
  ethPriceUsd: number;
  solPriceUsd?: number;
  bnbPriceUsd?: number;
  trxPriceUsd?: number;
  xrpPriceUsd?: number;
  eurPerUsd: number;
  gbpPerUsd: number;
  minDepositAoa: number;
  maxDepositAoa: number;
  minPurchaseEur: number;
  maxPurchaseEur: number;
  minPurchaseUsd: number;
  maxPurchaseUsd: number;
  minConversionAoa: number;
  maxConversionAoa: number;
  minWithdrawUsdt: number;
  maxWithdrawUsdt: number;
  minWithdrawUsdc: number;
  maxWithdrawUsdc: number;
  minWithdrawEur: number;
  maxWithdrawEur: number;
  quoteLockSeconds: number;
  isActive: boolean;
  scheduledRate?: number;
  scheduledAt?: string;
  updatedBy: string;
  lastReason: string;
  updatedAt: unknown;
}

export interface NetworkConfig {
  id: string;
  name: string;
  code: string;
  standard: string;
  feeUsdt: number;
  feeUsdc?: number;
  feeEth?: number;
  depositAddress?: string;
  supportedAssets?: CryptoCode[];
  estimatedTime: string;
  addressHint: string;
  enabled: boolean;
  updatedAt?: unknown;
}

export interface BankDetailsConfig {
  bankName: string;
  accountHolder: string;
  iban: string;
  accountNumber: string;
  swift: string;
  sepaBankName?: string;
  sepaAccountHolder?: string;
  sepaIban?: string;
  sepaBic?: string;
  sepaConfigured?: boolean;
  instructions: string;
  updatedAt?: unknown;
}

export interface UserProfile {
  uid: string;
  fullName: string;
  email: string;
  phone: string;
  dateOfBirth?: string;
  country?: string;
  preferredLang: LanguageCode;
  kycStatus: KycStatus;
  kycDocumentType?: string;
  kycDocumentNumber?: string;
  kycDocumentFileName?: string;
  kycFrontUrl?: string;
  kycBackUrl?: string;
  kycSelfieUrl?: string;
  kycSelfieConfirmed?: boolean;
  cardStatus?: CardStatus;
  cardLast4?: string;
  cardExpiry?: string;
  cardIssuerAuthorized?: boolean;
  twoFactorEnabled: boolean;
  phoneVerified: boolean;
  emailVerified: boolean;
  role: 'customer' | 'super_admin' | 'staff';
  // Segregated internal wallets
  balanceAoa: number;
  reservedAoa: number;
  balanceEur?: number;
  reservedEur?: number;
  balanceUsd?: number;
  reservedUsd?: number;
  balanceGbp?: number;
  reservedGbp?: number;
  balanceUsdt: number;
  reservedUsdt: number;
  balanceUsdc?: number;
  reservedUsdc?: number;
  balanceEth?: number;
  reservedEth?: number;
  extraBalances?: Record<string, number>;
  extraReserved?: Record<string, number>;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SavedWallet {
  id: string;
  ownerId: string;
  label: string;
  provider: WalletProvider;
  asset?: CryptoCode;
  networkCode: string;
  address: string;
  createdAt?: unknown;
}

export interface UserSession {
  id: string;
  ownerId: string;
  device: string;
  browser: string;
  environment: EnvironmentMode;
  createdAt?: unknown;
  lastActiveAt?: unknown;
}

export interface TransactionRecord {
  id: string;
  ownerId: string;
  ownerName: string;
  ownerEmail: string;
  environment: EnvironmentMode;
  type: TransactionType;
  method: string;
  reference: string;
  fromCurrency?: string;
  toCurrency?: string;
  amountFrom?: number;
  amountTo?: number;
  amountAoa: number;
  amountUsdt: number;
  grossUsdt: number;
  rateApplied: number;
  feePctApplied?: number;
  feeAoa: number;
  feeUsdt: number;
  totalCharged?: number;
  netAmount: number;
  networkCode?: string;
  walletProvider?: string;
  destinationAddress?: string;
  iban?: string;
  beneficiaryName?: string;
  bankName?: string;
  country?: string;
  txid?: string;
  proofNote?: string;
  reviewedBy?: string;
  status: TransactionStatus;
  idempotencyKey: string;
  notes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RefundRequest {
  id: string;
  transactionId: string;
  ownerId: string;
  ownerName: string;
  amountAoa: number;
  currency?: string;
  reason: string;
  adminNote?: string;
  status: RefundStatus;
  reviewedBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RateHistoryEntry {
  id: string;
  field: string;
  previousValue: string;
  newValue: string;
  reason: string;
  changedBy: string;
  changedByEmail: string;
  createdAt?: unknown;
}

export interface TreasuryWithdrawal {
  id: string;
  adminUid: string;
  adminEmail: string;
  amountAoa: number;
  bankName: string;
  iban: string;
  status: 'pending' | 'processing' | 'completed' | 'cancelled';
  reason: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AppNotification {
  id: string;
  ownerId: string;
  title: string;
  message: string;
  category: NotificationCategory;
  read: boolean;
  createdAt?: unknown;
}

export interface SupportTicket {
  id: string;
  ownerId: string;
  ownerName: string;
  ownerEmail: string;
  subject: string;
  category: TicketCategory;
  message: string;
  status: TicketStatus;
  adminReply?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AuditLogEntry {
  id: string;
  actorUid: string;
  actorEmail: string;
  action: string;
  resource: string;
  details: string;
  createdAt?: unknown;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info' | 'warning';
  title: string;
  description?: string;
}

export type AppView =
  | 'overview'
  | 'p2p'
  | 'buy'
  | 'sell'
  | 'deposit'
  | 'converter'
  | 'wallets'
  | 'withdraw'
  | 'card'
  | 'history'
  | 'notifications'
  | 'profile'
  | 'security'
  | 'support'
  | 'admin';

// --- Mercado P2P (Peer-to-Peer com Escrow) Types ---

export type P2POfferType = 'buy' | 'sell';

export type P2POrderStatus =
  | 'awaiting_payment'
  | 'paid'
  | 'released'
  | 'cancelled'
  | 'disputed';

export type P2PAngolaBankCode =
  | 'BAI'
  | 'BFA'
  | 'BIC'
  | 'Banco Atlântico'
  | 'Banco Sol'
  | 'Standard Bank'
  | 'Multicaixa Express'
  | 'Outro Banco';

export interface P2PPaymentMethodItem {
  code: P2PAngolaBankCode;
  bankName: string;
  accountHolder: string;
  iban?: string;
  mcxPhone?: string;
}

export interface P2POffer {
  id: string;
  creatorId: string;
  creatorName: string;
  creatorEmail: string;
  type: P2POfferType; // 'buy' = anunciante quer comprar cripto e paga AOA; 'sell' = anunciante vende cripto e recebe AOA
  asset: CryptoCode; // 'USDT' | 'USD' | 'BTC' | etc.
  priceAoa: number; // Ex: 1020 Kz por 1 USDT
  totalAmount: number;
  availableAmount: number;
  minAoa: number;
  maxAoa: number;
  paymentMethods: P2PPaymentMethodItem[];
  paymentTimeLimitMin: number; // default 20 minutos
  terms?: string;
  status: 'active' | 'paused' | 'completed' | 'cancelled';
  environment: 'demo' | 'production';
  tradesCount: number;
  completionRate: number; // ex: 99.4%
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface P2POrder {
  id: string;
  offerId: string;
  orderType: P2POfferType; // 'buy' = o utilizador que abriu a ordem está a comprar cripto; 'sell' = a vender
  asset: CryptoCode;
  cryptoAmount: number;
  priceAoa: number;
  fiatAmountAoa: number;
  feeAmount: number; // Comissão de plataforma (ex: 0.5% em crypto)
  buyerId: string;
  buyerName: string;
  sellerId: string; // Vendedor cujos fundos estão retidos no Escrow
  sellerName: string;
  paymentMethod: P2PPaymentMethodItem;
  status: P2POrderStatus;
  paymentProofRef?: string;
  paymentProofUrl?: string;
  expiresAt: string; // ISO string (now + 20min)
  paidAt?: string | null;
  releasedAt?: string | null;
  cancelledAt?: string | null;
  cancelledReason?: string | null;
  disputedAt?: string | null;
  disputeReason?: string | null;
  disputeResolution?: 'released_to_buyer' | 'refunded_to_seller' | null;
  disputeResolvedBy?: string | null;
  idempotencyKey: string;
  escrowHoldLedgerId?: string;
  environment: 'demo' | 'production';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface P2PMessage {
  id: string;
  orderId: string;
  senderId: string; // user uid or 'system' or 'admin'
  senderName: string;
  text: string;
  attachmentUrl?: string;
  isProof?: boolean;
  createdAt?: unknown;
}
