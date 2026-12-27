import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowLeft,
  Check,
  Download,
  ExternalLink,
  Gift,
  KeyRound,
  Landmark,
  LifeBuoy,
  Loader2,
  Lock,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
  User,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { getWalletBalance, useApp } from '../../contexts/AppContext';
import { db } from '../../lib/firebase';
import { AdminCopilotPanel } from '../AdminCopilotPanel';
import {
  BankDetailsConfig,
  CardStatus,
  CryptoCode,
  KycStatus,
  NetworkConfig,
  P2PMessage,
  PlatformEarnConfig,
  PlatformFeesConfig,
  PlatformWalletsConfig,
  RefundStatus,
  StaffDirectoryMember,
  StaffMemberRecord,
  StaffPermission,
  StaffRole,
  StaffStatus,
  SupportChatMessage,
  TicketStatus,
  TransactionRecord,
  TransactionStatus,
  WalletCurrency,
} from '../../types';
import { STAFF_PERMISSIONS, STAFF_ROLES } from '../../lib/constants';
import { AdminIntegrationsTab } from './AdminIntegrationsTab';
import { AdminWalletsTab } from './AdminWalletsTab';
import { AdminCustodyTab } from './AdminCustodyTab';
import {
  downloadTransactionReceipt,
  formatAOA,
  formatCrypto,
  formatDateTime,
  formatFiat,
  formatRate,
  formatUSDT,
  statusLabelPt,
  txTypeLabelPt,
} from '../../lib/format';

type AdminTab =
  | 'summary'
  | 'rates'
  | 'transactions'
  | 'wallets'
  | 'custody'
  | 'integrations'
  | 'refunds'
  | 'treasury'
  | 'compliance'
  | 'support'
  | 'p2p_disputes'
  | 'lifestyle_orders'
  | 'platform_settings'
  | 'staff'
  | 'copilot';

export const AdminView: React.FC<{ onBack?: () => void }> = ({ onBack }) => {
  const {
    user,
    isAdmin,
    isSuperAdmin,
    staffRole,
    hasPermission,
    exchangeConfig,
    platformRates,
    platformWallets,
    platformFees,
    platformEarn,
    networks,
    integrations,
    bankDetails,
    allTransactions,
    allRefunds,
    allTickets,
    allUsers,
    allP2POrders,
    allLifestyleOrders,
    staffList,
    rateHistory,
    treasuryWithdrawals,
    auditLogs,
    refreshAdminData,
    updateExchangeConfig,
    updatePlatformRates,
    savePlatformWalletsConfig,
    saveNetworkDepositAddress,
    savePlatformFeesConfig,
    savePlatformEarnConfig,
    updateNetworkConfig,
    updateBankDetails,
    adminUpdateTransactionStatus,
    adminUpdateRefundStatus,
    adminUpdateTicket,
    adminUpdateUserKyc,
    adminUpdateUserCard,
    adminToggleAccountFreeze,
    adminFraudBalanceAction,
    adminFraudSeizureAction,
    adminAdjustUserBalance,
    adminRequestTreasuryWithdrawal,
    adminUpdateTreasuryStatus,
    resolveP2PDispute,
    adminDeliverLifestyleOrder,
    createStaffMember,
    updateStaffMember,
    linkStaffUid,
    deleteStaffMember,
    sendStaffPasswordReset,
  } = useApp();

  const [tab, setTab] = useState<AdminTab>('summary');
  const [period, setPeriod] = useState<'daily' | 'weekly' | 'monthly'>('weekly');
  const [txFilter, setTxFilter] = useState('');
  const [txStatusFilter, setTxStatusFilter] = useState('all');
  const [txDateFilter, setTxDateFilter] = useState('');
  const [userSearch, setUserSearch] = useState('');
  const [cardSpreadInput, setCardSpreadInput] = useState<number>(platformRates.spreadPercent ?? 1.2);

  // Exchange Rate editor state
  const [rateForm, setRateForm] = useState({
    buyRateAoa: exchangeConfig.buyRateAoa,
    sellRateAoa: exchangeConfig.sellRateAoa,
    marginType: exchangeConfig.marginType,
    fixedMarginAoa: exchangeConfig.fixedMarginAoa,
    percentMargin: exchangeConfig.percentMargin,
    conversionFeePct: exchangeConfig.conversionFeePct,
    feePurchasePct: exchangeConfig.feePurchasePct ?? 3.0,
    operationalCostAoa: exchangeConfig.operationalCostAoa,
    feeVisaPct: exchangeConfig.feeVisaPct,
    feeMastercardPct: exchangeConfig.feeMastercardPct,
    feeBankTransferPct: exchangeConfig.feeBankTransferPct,
    feeSepaPct: exchangeConfig.feeSepaPct ?? 0.5,
    feeApplePayPct: exchangeConfig.feeApplePayPct ?? 3.0,
    usdcPriceUsd: exchangeConfig.usdcPriceUsd ?? 1.0,
    btcPriceUsd: exchangeConfig.btcPriceUsd ?? 95000,
    ethPriceUsd: exchangeConfig.ethPriceUsd ?? 3250,
    solPriceUsd: exchangeConfig.solPriceUsd ?? 195,
    bnbPriceUsd: exchangeConfig.bnbPriceUsd ?? 680,
    trxPriceUsd: exchangeConfig.trxPriceUsd ?? 0.25,
    xrpPriceUsd: exchangeConfig.xrpPriceUsd ?? 2.35,
    eurPerUsd: exchangeConfig.eurPerUsd ?? 0.92,
    gbpPerUsd: exchangeConfig.gbpPerUsd ?? 0.79,
    minDepositAoa: exchangeConfig.minDepositAoa ?? 8000,
    maxDepositAoa: exchangeConfig.maxDepositAoa ?? 15000000,
    minPurchaseEur: exchangeConfig.minPurchaseEur ?? 8,
    maxPurchaseEur: exchangeConfig.maxPurchaseEur ?? 15000,
    minPurchaseUsd: exchangeConfig.minPurchaseUsd ?? 8,
    maxPurchaseUsd: exchangeConfig.maxPurchaseUsd ?? 15000,
    minConversionAoa: exchangeConfig.minConversionAoa,
    maxConversionAoa: exchangeConfig.maxConversionAoa,
    minWithdrawUsdt: exchangeConfig.minWithdrawUsdt ?? 8,
    maxWithdrawUsdt: exchangeConfig.maxWithdrawUsdt ?? 15000,
    minWithdrawUsdc: exchangeConfig.minWithdrawUsdc ?? 8,
    maxWithdrawUsdc: exchangeConfig.maxWithdrawUsdc ?? 15000,
    minWithdrawEur: exchangeConfig.minWithdrawEur ?? 8,
    maxWithdrawEur: exchangeConfig.maxWithdrawEur ?? 15000,
    quoteLockSeconds: exchangeConfig.quoteLockSeconds,
    isActive: exchangeConfig.isActive,
    scheduledRate: exchangeConfig.scheduledRate ?? exchangeConfig.sellRateAoa,
    scheduledAt: exchangeConfig.scheduledAt ?? '',
  });
  const [rateReason, setRateReason] = useState('');
  const [simAmountAoa, setSimAmountAoa] = useState(100000);

  // Bank & SEPA Details state (no fake IBANs)
  const [bankForm, setBankForm] = useState<BankDetailsConfig>(bankDetails);
  const [networkAddrDraft, setNetworkAddrDraft] = useState<Record<string, string>>({});
  const [savingNetId, setSavingNetId] = useState<string | null>(null);
  const [netFeedback, setNetFeedback] = useState<Record<string, { ok: boolean; msg: string }>>({});

  // Platform Wallets, Fees & Earn Config state (platformSettings/wallets, fees, earn)
  const [walletsForm, setWalletsForm] = useState<PlatformWalletsConfig>(platformWallets);
  const [feesForm, setFeesForm] = useState<PlatformFeesConfig>(platformFees);
  const [earnForm, setEarnForm] = useState<PlatformEarnConfig>(platformEarn);
  const [savingWallets, setSavingWallets] = useState(false);
  const [savingFees, setSavingFees] = useState(false);
  const [savingEarn, setSavingEarn] = useState(false);

  // Treasury Withdrawal form (no fake IBAN default)
  const [twAmount, setTwAmount] = useState('');
  const [twBank, setTwBank] = useState('');
  const [twIban, setTwIban] = useState('');
  const [twReason, setTwReason] = useState('');

  // Staff management state
  const [showAddStaff, setShowAddStaff] = useState(false);
  const [staffFullName, setStaffFullName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPhone, setStaffPhone] = useState('');
  const [staffFormRole, setStaffFormRole] = useState<StaffRole>('support_agent');
  const [staffFormPerms, setStaffFormPerms] = useState<StaffPermission[]>(
    STAFF_ROLES.find((r) => r.id === 'support_agent')?.defaultPermissions || [],
  );
  const [staffFormStatus, setStaffFormStatus] = useState<StaffStatus>('active');
  const [staffFeedback, setStaffFeedback] = useState<{ ok: boolean; note: string } | null>(null);
  const [staffSubmitting, setStaffSubmitting] = useState(false);
  const [staffMembers, setStaffMembers] = useState<StaffDirectoryMember[]>([]);
  const [staffMembersError, setStaffMembersError] = useState<string | null>(null);
  const [togglingMemberId, setTogglingMemberId] = useState<string | null>(null);
  const [confirmDeleteMemberId, setConfirmDeleteMemberId] = useState<string | null>(null);
  const [editingStaffId, setEditingStaffId] = useState<string | null>(null);
  const [editStaffRole, setEditStaffRole] = useState<StaffRole>('support_agent');
  const [editStaffPerms, setEditStaffPerms] = useState<StaffPermission[]>([]);
  const [editStaffName, setEditStaffName] = useState('');
  const [editStaffPhone, setEditStaffPhone] = useState('');
  const [linkUidDraft, setLinkUidDraft] = useState<Record<string, string>>({});
  const [confirmDeleteStaffId, setConfirmDeleteStaffId] = useState<string | null>(null);

  // Drafts
  const [txidDraft, setTxidDraft] = useState<Record<string, string>>({});
  const [refundNoteDraft, setRefundNoteDraft] = useState<Record<string, string>>({});
  const [ticketReplyDraft, setTicketReplyDraft] = useState<Record<string, string>>({});
  const [ticketFilter, setTicketFilter] = useState<'pending' | 'all' | 'resolved'>('pending');
  const [selectedSupportTicketId, setSelectedSupportTicketId] = useState<string | null>(null);
  const [supportChatMsgs, setSupportChatMsgs] = useState<SupportChatMessage[]>([]);
  const [adminChatText, setAdminChatText] = useState('');
  const [adminSendingChat, setAdminSendingChat] = useState(false);
  const adminChatEndRef = useRef<HTMLDivElement>(null);
  const [cardLast4Draft, setCardLast4Draft] = useState<Record<string, string>>({});
  const [cardExpiryDraft, setCardExpiryDraft] = useState<Record<string, string>>({});
  const [fraudExpandedUid, setFraudExpandedUid] = useState<string | null>(null);
  const [freezeReasonDraft, setFreezeReasonDraft] = useState<Record<string, string>>({});
  const [fraudCurrencyDraft, setFraudCurrencyDraft] = useState<
    Record<string, 'USD' | 'AOA' | 'USDT' | 'USDC' | 'EUR' | 'BTC'>
  >({});
  const [fraudAmountDraft, setFraudAmountDraft] = useState<Record<string, string>>({});
  const [fraudReasonDraft, setFraudReasonDraft] = useState<Record<string, string>>({});
  const [fraudBusyUid, setFraudBusyUid] = useState<string | null>(null);
  const [fraudFeedback, setFraudFeedback] = useState<Record<string, { ok: boolean; note: string }>>({});
  const [savingQuarantine, setSavingQuarantine] = useState(false);
  const [quarantineFeedback, setQuarantineFeedback] = useState<{ ok: boolean; note: string } | null>(null);
  const [fraudSeizureConfirm, setFraudSeizureConfirm] = useState(false);

  // Admin Balance Adjustment ("Creditar / Ajustar Saldo") modal state
  const [adjustBalanceUid, setAdjustBalanceUid] = useState<string | null>(null);
  const [adjustCurrencyDraft, setAdjustCurrencyDraft] = useState<WalletCurrency>('USDT');
  const [adjustModeDraft, setAdjustModeDraft] = useState<'credit' | 'debit'>('credit');
  const [adjustAmountDraft, setAdjustAmountDraft] = useState<string>('');
  const [adjustReasonDraft, setAdjustReasonDraft] = useState<string>('');
  const [adjustBusy, setAdjustBusy] = useState<boolean>(false);
  const [adjustFeedback, setAdjustFeedback] = useState<{ ok: boolean; note: string } | null>(null);

  // P2P Disputes & Lifestyle Admin state
  const [selectedDisputeOrderId, setSelectedDisputeOrderId] = useState<string | null>(null);
  const [disputeMessages, setDisputeMessages] = useState<P2PMessage[]>([]);
  const [disputeReasonDraft, setDisputeReasonDraft] = useState<Record<string, string>>({});
  const [resolvingDisputeId, setResolvingDisputeId] = useState<string | null>(null);
  const [p2pAdminFilter, setP2pAdminFilter] = useState<'disputed' | 'all'>('disputed');
  const [lifestyleCodeDraft, setLifestyleCodeDraft] = useState<Record<string, string>>({});
  const [lifestyleNotesDraft, setLifestyleNotesDraft] = useState<Record<string, string>>({});
  const [deliveringOrderId, setDeliveringOrderId] = useState<string | null>(null);
  const [lifestyleAdminFilter, setLifestyleAdminFilter] = useState<'processing' | 'all'>('processing');

  // Transak reconciliation state
  const [transakReconcileLoading, setTransakReconcileLoading] = useState(false);
  const [transakReconcileAutoSettle, setTransakReconcileAutoSettle] = useState(false);
  const [transakReconcileError, setTransakReconcileError] = useState<string | null>(null);
  const [transakReconcileReport, setTransakReconcileReport] = useState<{
    ok: boolean;
    generatedAt: string;
    environment: string;
    summary: {
      totalCardPurchases: number;
      totalCardVolumeUsd: number;
      totalUsdt: number;
      totalUsdc: number;
      totalBtc: number;
      completedOrders: number;
      pendingOrders: number;
      rejectedOrders: number;
      confirmationFailures: number;
      accountingDivergences: number;
    };
    paidWithoutCredit: string[];
    creditWithoutPayment: string[];
    pendingOrderIds: string[];
    rejectedOrderIds: string[];
    confirmationFailureIds: string[];
    autoSettledOrderIds: string[];
    divergences: Array<{
      orderId: string;
      kind: string;
      details: string;
      transakStatus?: string;
      localStatus?: string;
      transakAmount?: number;
      localAmount?: number;
      transakAsset?: string;
      localAsset?: string;
    }>;
    errors: string[];
  } | null>(null);

  useEffect(() => {
    if (allTickets.length > 0 && !selectedSupportTicketId) {
      const firstOpen = allTickets.find((t) => t.status === 'open' || t.status === 'in_progress') || allTickets[0];
      setSelectedSupportTicketId(firstOpen.id);
    }
  }, [allTickets, selectedSupportTicketId]);

  useEffect(() => {
    if (!selectedSupportTicketId) {
      setSupportChatMsgs([]);
      return;
    }
    const q = query(
      collection(db, 'supportTickets', selectedSupportTicketId, 'messages'),
      orderBy('timestamp', 'asc'),
    );
    const unsub = onSnapshot(
      q,
      (snap) => setSupportChatMsgs(snap.docs.map((d) => d.data() as SupportChatMessage)),
      () => setSupportChatMsgs([]),
    );
    return () => unsub();
  }, [selectedSupportTicketId]);

  useEffect(() => {
    if (!selectedDisputeOrderId) {
      setDisputeMessages([]);
      return;
    }
    const q = query(
      collection(db, 'p2pOrders', selectedDisputeOrderId, 'messages'),
      orderBy('createdAt', 'asc'),
    );
    const unsub = onSnapshot(
      q,
      (snap) => setDisputeMessages(snap.docs.map((d) => ({ ...(d.data() as P2PMessage), id: d.id }))),
      () => setDisputeMessages([]),
    );
    return () => unsub();
  }, [selectedDisputeOrderId]);

  useEffect(() => {
    adminChatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [supportChatMsgs]);

  useEffect(() => {
    setWalletsForm(platformWallets);
  }, [platformWallets]);

  useEffect(() => {
    setBankForm(bankDetails);
  }, [bankDetails]);

  useEffect(() => {
    setFeesForm(platformFees);
  }, [platformFees]);

  useEffect(() => {
    setEarnForm(platformEarn);
  }, [platformEarn]);

  const canManageStaffList = isSuperAdmin || hasPermission('manage_staff');

  useEffect(() => {
    if (!canManageStaffList) {
      setStaffMembers([]);
      return;
    }
    setStaffMembersError(null);
    const q = query(collection(db, 'staffMembers'), limit(100));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => {
          const data = d.data() as Partial<StaffDirectoryMember>;
          return {
            id: d.id,
            name: String(data.name || ''),
            email: String(data.email || ''),
            phone: data.phone ? String(data.phone) : undefined,
            role: (data.role || 'support_agent') as StaffRole,
            permissions: Array.isArray(data.permissions) ? data.permissions : [],
            active: data.active === true,
            createdBy: String(data.createdBy || ''),
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
          };
        });
        list.sort((a, b) => {
          const toMs = (v: unknown) => {
            if (!v) return 0;
            if (typeof v === 'object' && 'toMillis' in v && typeof (v as { toMillis: () => number }).toMillis === 'function') {
              return (v as { toMillis: () => number }).toMillis();
            }
            return 0;
          };
          return toMs(b.createdAt) - toMs(a.createdAt);
        });
        setStaffMembers(list);
      },
      (err) => {
        const code = (err as { code?: string })?.code ? ` (${(err as { code?: string }).code})` : '';
        setStaffMembersError(`Erro ao ler staffMembers${code}: ${err.message}`);
      },
    );
    return () => unsub();
  }, [canManageStaffList]);

  // Segregated Treasury & Multi-Currency Metrics
  const metrics = useMemo(() => {
    const completedInflows = allTransactions.filter(
      (t) => (t.type === 'deposit' || t.type === 'buy_crypto') && t.status === 'completed',
    );
    const totalPaymentsAoa = completedInflows.reduce((s, t) => s + (t.amountAoa || 0), 0);
    const depositFeesAoa = completedInflows.reduce((s, t) => s + (t.feeAoa || 0), 0);

    const conversions = allTransactions.filter(
      (t) => (t.type === 'conversion' || t.type === 'buy_crypto' || t.type === 'sell_crypto') && t.status === 'completed',
    );
    const totalConvertedUsdt = conversions.reduce((s, t) => s + (t.amountUsdt || 0), 0);
    const conversionFeesAoa = allTransactions
      .filter((t) => (t.type === 'conversion' || t.type === 'sell_crypto') && t.status === 'completed')
      .reduce((s, t) => s + (t.feeAoa || 0), 0);
    const spreadProfitAoa = conversions.reduce((s, t) => {
      if (t.fromCurrency === 'AOA' || t.type === 'conversion') {
        const marginPerUsdt = Math.max(0, t.rateApplied - exchangeConfig.buyRateAoa);
        return s + (t.grossUsdt || 0) * marginPerUsdt;
      }
      return s;
    }, 0);

    const totalUsdtSent = allTransactions
      .filter((t) => t.type === 'withdrawal_usdt' && (t.status === 'completed' || t.status === 'processing'))
      .reduce((s, t) => s + (t.amountUsdt || 0), 0);
    const totalUsdcSent = allTransactions
      .filter((t) => t.type === 'withdrawal_usdc' && (t.status === 'completed' || t.status === 'processing'))
      .reduce((s, t) => s + (t.amountFrom ?? t.netAmount ?? 0), 0);
    const totalEurSent = allTransactions
      .filter((t) => t.type === 'withdrawal_eur' && (t.status === 'completed' || t.status === 'processing'))
      .reduce((s, t) => s + (t.amountFrom ?? t.netAmount ?? 0), 0);

    const totalCommissionsAoa = depositFeesAoa + conversionFeesAoa;
    const operationalCostsAoa = conversions.reduce((s, t) => s + (t.amountUsdt || 0) * exchangeConfig.operationalCostAoa, 0);
    const estimatedProfitAoa = Math.max(0, totalCommissionsAoa + spreadProfitAoa - operationalCostsAoa);

    const clientFundsAoa = allUsers.reduce((s, u) => s + (u.balanceAoa || 0), 0);
    const clientReservedAoa = allUsers.reduce((s, u) => s + (u.reservedAoa || 0), 0);
    // Rejected refunds remain tracked as liabilities for review
    const pendingRefundsAoa = allRefunds
      .filter((r) => r.status !== 'approved')
      .reduce((s, r) => s + (r.amountAoa || 0), 0);
    const withdrawnOwnFundsAoa = treasuryWithdrawals
      .filter((w) => w.status !== 'cancelled')
      .reduce((s, w) => s + (w.amountAoa || 0), 0);

    const ownFundsAvailableAoa = Math.max(0, estimatedProfitAoa - withdrawnOwnFundsAoa);

    return {
      totalPaymentsAoa,
      totalConvertedUsdt,
      totalUsdtSent,
      totalUsdcSent,
      totalEurSent,
      totalCommissionsAoa,
      operationalCostsAoa,
      estimatedProfitAoa,
      ownFundsAvailableAoa,
      clientFundsAoa,
      clientReservedAoa,
      pendingRefundsAoa,
      completedCount: allTransactions.filter((t) => t.status === 'completed').length,
      rejectedCount: allTransactions.filter((t) => t.status === 'rejected' || t.status === 'failed' || t.status === 'returned').length,
      processingCount: allTransactions.filter((t) => t.status === 'processing' || t.status === 'pending' || t.status === 'under_review').length,
      registeredUsers: allUsers.length,
      verifiedUsers: allUsers.filter((u) => u.kycStatus === 'verified' || u.kycStatus === 'approved').length,
    };
  }, [allTransactions, allUsers, allRefunds, treasuryWithdrawals, exchangeConfig.buyRateAoa, exchangeConfig.operationalCostAoa]);

  const localTransakSummary = useMemo(() => {
    const transakTxs = allTransactions.filter((t) => {
      const rec = t as TransactionRecord & {
        provider?: string;
        channel?: string;
        externalOrderId?: string;
        confirmationError?: boolean;
        asset?: string;
        amount?: number;
      };
      return (
        String(rec.provider || '').toUpperCase() === 'TRANSAK' ||
        String(rec.channel || '').toUpperCase() === 'TRANSAK_CARD' ||
        Boolean(rec.externalOrderId && String(t.id || '').startsWith('transak_'))
      );
    });

    let totalUsdt = 0;
    let totalUsdc = 0;
    let totalBtc = 0;
    let totalCardVolumeUsd = 0;
    let completedOrders = 0;
    let pendingOrders = 0;
    let rejectedOrders = 0;
    let confirmationFailures = 0;

    for (const t of transakTxs) {
      const rec = t as TransactionRecord & {
        asset?: string;
        amount?: number;
        fiatAmountUsd?: number;
        confirmationError?: boolean;
      };
      const st = String(t.status || '').toLowerCase();
      const asset = String(rec.asset || t.toCurrency || '').toUpperCase();
      const amt = Number(rec.amount ?? t.netAmount ?? 0);
      const isCompleted = st === 'completed' || st === 'quarantined';
      const isPending = st === 'pending' || st === 'processing' || st === 'under_review';
      const isRejected = st === 'rejected' || st === 'failed' || st === 'cancelled' || st === 'returned';

      if (rec.confirmationError) confirmationFailures += 1;
      if (isCompleted) {
        completedOrders += 1;
        totalCardVolumeUsd += Number(rec.fiatAmountUsd || 0);
        if (asset === 'USDT') totalUsdt += amt;
        else if (asset === 'USDC') totalUsdc += amt;
        else if (asset === 'BTC') totalBtc += amt;
      } else if (isPending) {
        pendingOrders += 1;
      } else if (isRejected) {
        rejectedOrders += 1;
      }
    }

    return {
      totalCardPurchases: transakTxs.length,
      totalCardVolumeUsd: Number(totalCardVolumeUsd.toFixed(2)),
      totalUsdt: Number(totalUsdt.toFixed(6)),
      totalUsdc: Number(totalUsdc.toFixed(6)),
      totalBtc: Number(totalBtc.toFixed(8)),
      completedOrders,
      pendingOrders,
      rejectedOrders,
      confirmationFailures,
      accountingDivergences: 0,
    };
  }, [allTransactions]);

  const handleRunTransakReconciliation = async () => {
    setTransakReconcileLoading(true);
    setTransakReconcileError(null);
    try {
      if (!user) throw new Error('Sessão expirada. Inicie sessão novamente.');
      const idToken = await user.getIdToken(true);
      const resp = await fetch('/api/transak/reconcile', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ autoSettle: transakReconcileAutoSettle }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.ok) {
        throw new Error(data?.error || `Falha na reconciliação Transak (HTTP ${resp.status}).`);
      }
      setTransakReconcileReport(data);
    } catch (err) {
      setTransakReconcileError(
        err instanceof Error ? err.message : 'Erro inesperado ao executar reconciliação Transak.',
      );
    } finally {
      setTransakReconcileLoading(false);
    }
  };

  const chartSeries = useMemo(() => {
    const base = Math.max(metrics.totalPaymentsAoa, 250000);
    if (period === 'daily') {
      return [
        { label: '08h', volume: Math.round(base * 0.12) },
        { label: '12h', volume: Math.round(base * 0.25) },
        { label: '16h', volume: Math.round(base * 0.34) },
        { label: '20h', volume: Math.round(base * 0.29) },
      ];
    }
    if (period === 'monthly') {
      return [
        { label: 'Sem 1', volume: Math.round(base * 0.21) },
        { label: 'Sem 2', volume: Math.round(base * 0.27) },
        { label: 'Sem 3', volume: Math.round(base * 0.24) },
        { label: 'Sem 4', volume: Math.round(base * 0.28) },
      ];
    }
    return [
      { label: 'Seg', volume: Math.round(base * 0.14) },
      { label: 'Ter', volume: Math.round(base * 0.17) },
      { label: 'Qua', volume: Math.round(base * 0.11) },
      { label: 'Qui', volume: Math.round(base * 0.19) },
      { label: 'Sex', volume: Math.round(base * 0.22) },
      { label: 'Sáb', volume: Math.round(base * 0.1) },
      { label: 'Dom', volume: Math.round(base * 0.07) },
    ];
  }, [period, metrics.totalPaymentsAoa]);

  const sim = useMemo(() => {
    const effectiveSell =
      rateForm.marginType === 'fixed'
        ? rateForm.buyRateAoa + rateForm.fixedMarginAoa
        : Number((rateForm.buyRateAoa * (1 + rateForm.percentMargin / 100)).toFixed(2));
    const grossUsdt = effectiveSell > 0 ? simAmountAoa / effectiveSell : 0;
    const acquisitionCostAoa = grossUsdt * rateForm.buyRateAoa;
    const opsCostAoa = grossUsdt * rateForm.operationalCostAoa;
    const commissionAoa = (simAmountAoa * rateForm.conversionFeePct) / 100;
    const grossProfitAoa = simAmountAoa - acquisitionCostAoa + commissionAoa;
    const netProfitAoa = grossProfitAoa - opsCostAoa;
    return { effectiveSell, acquisitionCostAoa, opsCostAoa, commissionAoa, grossProfitAoa, netProfitAoa };
  }, [rateForm, simAmountAoa]);

  const filteredAllTx = useMemo(() => {
    return allTransactions.filter((tx) => {
      if (txStatusFilter !== 'all' && tx.status !== txStatusFilter) return false;
      if (txDateFilter) {
        const d = tx.createdAt && typeof tx.createdAt === 'object' && 'toDate' in tx.createdAt
          ? (tx.createdAt as { toDate: () => Date }).toDate()
          : null;
        if (!d || d.toISOString().slice(0, 10) !== txDateFilter) return false;
      }
      if (txFilter.trim()) {
        const q = txFilter.toLowerCase();
        return (
          String(tx.id || '').toLowerCase().includes(q) ||
          String(tx.reference || '').toLowerCase().includes(q) ||
          String(tx.ownerEmail || '').toLowerCase().includes(q) ||
          String(tx.ownerName || '').toLowerCase().includes(q) ||
          String(tx.txid || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [allTransactions, txFilter, txStatusFilter, txDateFilter]);

  const filteredUsers = useMemo(() => {
    if (!userSearch.trim()) return allUsers;
    const q = userSearch.toLowerCase();
    return allUsers.filter(
      (u) =>
        u.fullName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.phone || '').toLowerCase().includes(q) ||
        u.uid.toLowerCase().includes(q),
    );
  }, [allUsers, userSearch]);

  const exportCsv = () => {
    const header = ['ID', 'Referencia', 'Cliente', 'Email', 'Tipo', 'Metodo', 'De', 'Para', 'Montante', 'Estado', 'TXID', 'Ambiente'];
    const rows = filteredAllTx.map((tx) => [
      tx.id || '',
      tx.reference || tx.id || '',
      tx.ownerName || '',
      tx.ownerEmail || '',
      tx.type,
      tx.method,
      tx.fromCurrency || '',
      tx.toCurrency || '',
      String(tx.amountFrom ?? tx.amountAoa ?? 0),
      tx.status,
      tx.txid || '',
      tx.environment,
    ]);
    const csv = [header, ...rows]
      .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `moneypay_transacoes_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const staffAuditLogs = useMemo(
    () =>
      auditLogs.filter(
        (l) =>
          /staff|admin|rbac|role|permission|funcionar|funcionario/i.test(l.action) ||
          /staff|funcionário|funcionario|cargo|permiss/i.test(l.details),
      ),
    [auditLogs],
  );

  if (!isAdmin) {
    return (
      <div className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-10 text-center">
        <ShieldAlert className="w-8 h-8 mx-auto text-amber-600" />
        <h1 className="mt-3 font-display text-lg font-bold">Acesso restrito</h1>
        <p className="mt-1 text-sm text-slate-500">
          O Painel Master Admin está reservado exclusivamente para administradores autorizados.
        </p>
      </div>
    );
  }

  const canManageTx = isSuperAdmin || hasPermission('manage_deposits') || hasPermission('manage_withdrawals');
  const canManageRates = isSuperAdmin || hasPermission('manage_rates');
  const canManageBanks = isSuperAdmin || hasPermission('manage_banks');
  const canManageKyc = isSuperAdmin || hasPermission('manage_kyc');
  const canManageSupport = isSuperAdmin || hasPermission('manage_support');
  const canViewUsers = isSuperAdmin || hasPermission('view_users') || hasPermission('manage_kyc') || hasPermission('view_reports');
  const canViewAudit = isSuperAdmin || hasPermission('view_audit');

  const disputedP2PCount = allP2POrders.filter((o) => o.status === 'DISPUTED').length;
  const pendingLifestyleCount = allLifestyleOrders.filter((o) => o.status === 'PROCESSING').length;

  const tabs: { id: AdminTab; label: string; allowed: boolean }[] = [
    {
      id: 'summary',
      label: 'Resumo',
      allowed: isSuperAdmin || hasPermission('view_reports') || hasPermission('view_deposits') || hasPermission('view_withdrawals'),
    },
    {
      id: 'rates',
      label: 'Câmbios e Limites',
      allowed: isSuperAdmin || hasPermission('manage_rates') || hasPermission('view_reports'),
    },
    {
      id: 'transactions',
      label: 'Transações, Redes e Bancos',
      allowed:
        isSuperAdmin ||
        hasPermission('view_deposits') ||
        hasPermission('view_withdrawals') ||
        hasPermission('manage_deposits') ||
        hasPermission('manage_withdrawals') ||
        hasPermission('manage_banks') ||
        hasPermission('manage_rates'),
    },
    {
      id: 'wallets',
      label: 'Gestão de Carteiras Blockchain',
      allowed: isSuperAdmin || hasPermission('manage_wallets') || hasPermission('manage_deposits') || hasPermission('manage_rates'),
    },
    {
      id: 'integrations',
      label: 'Integrações',
      allowed: isSuperAdmin || hasPermission('manage_integrations') || hasPermission('view_audit'),
    },
    {
      id: 'custody',
      label: 'Custódia & Ledger',
      allowed: isSuperAdmin || hasPermission('manage_custody') || hasPermission('view_ledger'),
    },
    {
      id: 'refunds',
      label: 'Reembolsos',
      allowed: isSuperAdmin || hasPermission('manage_deposits') || hasPermission('view_reports'),
    },
    {
      id: 'treasury',
      label: 'Tesouraria',
      allowed: isSuperAdmin || hasPermission('view_reports'),
    },
    {
      id: 'compliance',
      label: 'Clientes, Cartões e KYC',
      allowed: canViewUsers || canManageSupport || canViewAudit,
    },
    {
      id: 'support',
      label: 'Suporte / Tickets',
      allowed: canManageSupport,
    },
    {
      id: 'p2p_disputes',
      label: disputedP2PCount > 0 ? `Disputas P2P (${disputedP2PCount})` : 'Disputas P2P',
      allowed: isSuperAdmin || hasPermission('manage_support') || hasPermission('manage_deposits'),
    },
    {
      id: 'lifestyle_orders',
      label: pendingLifestyleCount > 0 ? `Pedidos Lifestyle (${pendingLifestyleCount})` : 'Pedidos Lifestyle',
      allowed: isSuperAdmin || hasPermission('manage_support') || hasPermission('manage_deposits'),
    },
    {
      id: 'platform_settings',
      label: 'Carteiras, Bancos & Taxas',
      allowed: isSuperAdmin || hasPermission('manage_wallets') || hasPermission('manage_rates') || hasPermission('manage_banks'),
    },
    {
      id: 'staff',
      label: 'Gestão de Funcionários',
      allowed: isSuperAdmin || hasPermission('manage_staff'),
    },
    {
      id: 'copilot',
      label: 'Copiloto IA Admin',
      allowed: isSuperAdmin,
    },
  ];
  const visibleTabs = tabs.filter((t) => t.allowed);
  const activeTab: AdminTab = visibleTabs.some((t) => t.id === tab)
    ? tab
    : visibleTabs[0]?.id ?? 'summary';

  const roleLabelPt = (role: string) =>
    STAFF_ROLES.find((r) => r.id === role)?.label || role;

  const togglePerm = (list: StaffPermission[], perm: StaffPermission): StaffPermission[] =>
    list.includes(perm) ? list.filter((p) => p !== perm) : [...list, perm];

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setStaffSubmitting(true);
    setStaffFeedback(null);
    try {
      const res = await createStaffMember({
        fullName: staffFullName.trim(),
        email: staffEmail.trim().toLowerCase(),
        phone: staffPhone.trim(),
        role: staffFormRole,
        permissions: staffFormPerms,
        status: staffFormStatus,
      });
      setStaffFeedback(res);
      if (res.ok) {
        setStaffFullName('');
        setStaffEmail('');
        setStaffPhone('');
        setStaffFormStatus('active');
      }
    } finally {
      setStaffSubmitting(false);
    }
  };

  const handleToggleStaffMember = async (member: StaffDirectoryMember) => {
    if (!isSuperAdmin) return;
    setTogglingMemberId(member.id);
    setStaffFeedback(null);
    try {
      await updateDoc(doc(db, 'staffMembers', member.id), {
        active: !member.active,
        updatedAt: serverTimestamp(),
      });
      setStaffFeedback({
        ok: true,
        note: `Funcionário ${member.name} (${member.email}) ${!member.active ? 'ativado' : 'desativado'} com sucesso.`,
      });
    } catch (err) {
      const code = (err as { code?: string })?.code ? ` (${(err as { code?: string }).code})` : '';
      const msg = err instanceof Error ? err.message : String(err);
      setStaffFeedback({ ok: false, note: `Erro Firestore${code}: ${msg}` });
    } finally {
      setTogglingMemberId(null);
    }
  };

  const handleDeleteStaffMember = async (member: StaffDirectoryMember) => {
    if (!isSuperAdmin) return;
    setStaffFeedback(null);
    try {
      await deleteDoc(doc(db, 'staffMembers', member.id));
      setConfirmDeleteMemberId(null);
      setStaffFeedback({
        ok: true,
        note: `Funcionário ${member.name} (${member.email}) removido de staffMembers.`,
      });
    } catch (err) {
      const code = (err as { code?: string })?.code ? ` (${(err as { code?: string }).code})` : '';
      const msg = err instanceof Error ? err.message : String(err);
      setStaffFeedback({ ok: false, note: `Erro Firestore${code}: ${msg}` });
    }
  };

  const startEditStaff = (member: StaffMemberRecord) => {
    setEditingStaffId(member.id);
    setEditStaffName(member.fullName);
    setEditStaffPhone(member.phone || '');
    setEditStaffRole(member.role);
    setEditStaffPerms(member.permissions || []);
  };

  const saveEditStaff = async (member: StaffMemberRecord) => {
    await updateStaffMember(member.id, {
      fullName: editStaffName.trim() || member.fullName,
      phone: editStaffPhone.trim(),
      role: editStaffRole,
      permissions: editStaffPerms,
    });
    setEditingStaffId(null);
  };

  const handleSaveRates = async (e: React.FormEvent) => {
    e.preventDefault();
    const computedSell =
      rateForm.marginType === 'fixed'
        ? rateForm.buyRateAoa + rateForm.fixedMarginAoa
        : Number((rateForm.buyRateAoa * (1 + rateForm.percentMargin / 100)).toFixed(2));
    await updateExchangeConfig(
      {
        ...rateForm,
        sellRateAoa: rateForm.sellRateAoa > 0 ? rateForm.sellRateAoa : computedSell,
      },
      rateReason || 'Ajuste operacional de câmbio, ativos e limites',
    );
    if (isSuperAdmin) {
      await updatePlatformRates(cardSpreadInput, true);
    }
    setRateReason('');
  };

  const handleTreasurySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await adminRequestTreasuryWithdrawal({
      amountAoa: Number(twAmount) || 0,
      bankName: twBank,
      iban: twIban,
      reason: twReason || 'Levantamento de fundos próprios disponíveis',
      maxOwnFundsAvailable: metrics.ownFundsAvailableAoa,
    });
    if (ok) {
      setTwAmount('');
      setTwReason('');
    }
  };

  const handleTxAction = (tx: TransactionRecord, nextStatus: TransactionStatus) => {
    void adminUpdateTransactionStatus(tx, nextStatus, {
      txid: txidDraft[tx.id] ?? tx.txid,
      notes: `Ação administrativa (${nextStatus})`,
    });
  };

  const handleSavePlatformWallets = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingWallets(true);
    try {
      await savePlatformWalletsConfig(walletsForm);
    } finally {
      setSavingWallets(false);
    }
  };

  const handleSavePlatformFees = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingFees(true);
    try {
      await savePlatformFeesConfig(feesForm);
    } finally {
      setSavingFees(false);
    }
  };

  const handleSaveQuarantine = async () => {
    setSavingQuarantine(true);
    setQuarantineFeedback(null);
    try {
      const payload = {
        id: 'fees',
        cardQuarantineEnabled: feesForm.cardQuarantineEnabled !== false,
        cardQuarantineThresholdUsd: Math.max(0, Number(feesForm.cardQuarantineThresholdUsd ?? 50) || 0),
        cardQuarantineHours: Math.max(1, Number(feesForm.cardQuarantineHours ?? 24) || 24),
        updatedBy: (user?.email || user?.uid || 'admin').slice(0, 160),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'platformSettings', 'fees'), payload, { merge: true });
      setQuarantineFeedback({
        ok: true,
        note: `Quarentena guardada em platformSettings/fees (${payload.cardQuarantineEnabled ? `Ativa · mín. $${payload.cardQuarantineThresholdUsd} · ${payload.cardQuarantineHours}h` : 'Desativada'}).`,
      });
    } catch (err) {
      const code = (err as { code?: string })?.code ? ` (${(err as { code?: string }).code})` : '';
      const msg = err instanceof Error ? err.message : String(err);
      setQuarantineFeedback({
        ok: false,
        note: `Erro Firestore${code}: ${msg}`,
      });
    } finally {
      setSavingQuarantine(false);
    }
  };

  const handleSavePlatformEarn = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingEarn(true);
    try {
      await savePlatformEarnConfig(earnForm);
    } finally {
      setSavingEarn(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="mt-0.5 w-9 h-9 rounded-full bg-[#141414] hover:bg-[#1E1E1E] border border-[#2A2A2A] flex items-center justify-center text-zinc-200 transition shrink-0"
              aria-label="Voltar"
              title="Voltar"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <div>
            <h1 className="font-display text-2xl font-bold text-[#0A192F] dark:text-white">
              Painel Master Admin
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {isSuperAdmin
                ? 'Super Administrador · Controlo total de câmbios, clientes, KYC, bancos, redes e equipa.'
                : `Acesso de equipa: ${staffRole ? roleLabelPt(staffRole) : 'Funcionário'} · Apenas áreas autorizadas são exibidas.`}
            </p>
          </div>
        </div>
        <button
          onClick={() => void refreshAdminData()}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 transition whitespace-nowrap self-start"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Atualizar dados
        </button>
      </div>

      <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 overflow-x-auto">
        {visibleTabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition whitespace-nowrap shrink-0 ${
              activeTab === t.id
                ? 'bg-white dark:bg-emerald-600 text-[#0A192F] dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {t.id === 'copilot' && <Sparkles className="w-3.5 h-3.5 inline-block mr-1 -mt-0.5" />}
            {t.label}
          </button>
        ))}
      </div>

      {/* COPILOTO IA ADMIN (exclusivo super_admin) */}
      {activeTab === 'copilot' && isSuperAdmin && (
        <AdminCopilotPanel
          isSuperAdmin={isSuperAdmin}
          userEmail={user?.email || ''}
          metrics={{
            totalUsers: allUsers.length,
            pendingKyc: allUsers.filter((u) => u.kycStatus === 'pending').length,
            pendingDeposits: allTransactions.filter(
              (tx) =>
                tx.type === 'deposit' &&
                (tx.status === 'pending' || tx.status === 'processing' || tx.status === 'under_review'),
            ).length,
            pendingWithdrawals: allTransactions.filter(
              (tx) =>
                tx.type.startsWith('withdrawal_') &&
                (tx.status === 'pending' || tx.status === 'processing' || tx.status === 'under_review'),
            ).length,
            disputedP2P: disputedP2PCount,
            openTickets: allTickets.filter((tk) => tk.status !== 'resolved' && tk.status !== 'closed').length,
            pendingLifestyle: pendingLifestyleCount,
          }}
          exchangeConfig={exchangeConfig}
          platformRates={platformRates}
          platformEarn={platformEarn}
          platformFees={platformFees}
          onApplied={async (applied) => {
            if (applied.spreadPercent !== undefined) {
              setCardSpreadInput(applied.spreadPercent);
            }
            if (applied.earn) {
              setEarnForm(applied.earn);
            }
            if (applied.fees) {
              setFeesForm(applied.fees);
            }
            await refreshAdminData();
          }}
        />
      )}

      {/* SUMMARY */}
      {activeTab === 'summary' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: 'Entradas confirmadas (AOA eq.)', value: formatAOA(metrics.totalPaymentsAoa) },
              { label: 'Volume cripto convertido', value: formatUSDT(metrics.totalConvertedUsdt) },
              { label: 'USDT levantados', value: formatUSDT(metrics.totalUsdtSent) },
              { label: 'USDC levantados', value: formatCrypto(metrics.totalUsdcSent, 'USDC') },
              { label: 'EUR SEPA levantados', value: formatFiat(metrics.totalEurSent, 'EUR') },
              { label: 'Comissões acumuladas', value: formatAOA(metrics.totalCommissionsAoa) },
              { label: 'Fundos próprios disponíveis', value: formatAOA(metrics.ownFundsAvailableAoa) },
              { label: 'Obrigações de reembolso', value: formatAOA(metrics.pendingRefundsAoa) },
            ].map((kpi) => (
              <div key={kpi.label} className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-5">
                <p className="text-xs text-slate-500 dark:text-slate-400">{kpi.label}</p>
                <p className="mt-2 font-mono text-lg font-semibold text-[#0A192F] dark:text-white tabular-nums">
                  {kpi.value}
                </p>
              </div>
            ))}
          </div>

          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display text-base font-semibold">Volume de entradas (AOA eq.)</h2>
                <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#07111F]">
                  {(['daily', 'weekly', 'monthly'] as const).map((p) => (
                    <button
                      key={p}
                      onClick={() => setPeriod(p)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition ${
                        period === p ? 'bg-white dark:bg-[#112645] shadow-xs text-[#0A192F] dark:text-white' : 'text-slate-500'
                      }`}
                    >
                      {p === 'daily' ? 'Diário' : p === 'weekly' ? 'Semanal' : 'Mensal'}
                    </button>
                  ))}
                </div>
              </div>
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartSeries}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} width={68} />
                    <Tooltip
                      formatter={(v: unknown) => [formatAOA(Number(v)), 'Volume']}
                      contentStyle={{ backgroundColor: '#0A192F', border: '1px solid #1E293B', borderRadius: '8px', color: '#fff', fontSize: '12px' }}
                    />
                    <Bar dataKey="volume" fill="#10B981" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="lg:col-span-4 rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6 space-y-3 text-sm">
              <h2 className="font-display text-base font-semibold">Resumo operacional</h2>
              <div className="flex justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                <span className="text-slate-500">Concluídas</span>
                <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">{metrics.completedCount}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Pendentes / Análise</span>
                <span className="font-mono font-semibold text-amber-600">{metrics.processingCount}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Recusadas / Devolvidas</span>
                <span className="font-mono font-semibold text-red-600">{metrics.rejectedCount}</span>
              </div>
              <div className="flex justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                <span className="text-slate-500">Clientes registados</span>
                <span className="font-mono font-semibold">{metrics.registeredUsers}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">KYC aprovados</span>
                <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">{metrics.verifiedUsers}</span>
              </div>
            </div>
          </div>

          {/* TRANSAK CARD DEPOSITS & RECONCILIATION */}
          {(() => {
            const activeSummary = transakReconcileReport?.summary ?? localTransakSummary;
            const isLiveReport = Boolean(transakReconcileReport);
            return (
              <div className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6 space-y-5">
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                  <div>
                    <h2 className="font-display text-base font-semibold text-[#0A192F] dark:text-white">
                      Compras por Cartão (Transak) &amp; Reconciliação Contabilística
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {isLiveReport
                        ? `Última reconciliação API Transak (${transakReconcileReport?.environment.toUpperCase()}): ${new Date(transakReconcileReport!.generatedAt).toLocaleString('pt-PT')}`
                        : 'A mostrar apenas contagens locais do Firestore. Execute a reconciliação para cruzar com a API oficial da Transak.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={transakReconcileAutoSettle}
                        onChange={(e) => setTransakReconcileAutoSettle(e.target.checked)}
                        className="rounded border-slate-300 dark:border-slate-700"
                      />
                      Liquidar ordens COMPLETED em falta
                    </label>
                    <button
                      type="button"
                      onClick={() => void handleRunTransakReconciliation()}
                      disabled={transakReconcileLoading}
                      className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#0A192F] dark:bg-emerald-600 text-white hover:opacity-90 disabled:opacity-50 transition"
                    >
                      {transakReconcileLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" />
                      )}
                      Executar reconciliação
                    </button>
                  </div>
                </div>

                {transakReconcileError && (
                  <div className="rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800/60 px-4 py-3 text-xs text-red-700 dark:text-red-300">
                    {transakReconcileError}
                  </div>
                )}

                {transakReconcileReport && transakReconcileReport.errors.length > 0 && (
                  <div className="rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 px-4 py-3 text-xs text-amber-800 dark:text-amber-300 space-y-1">
                    <p className="font-semibold">Avisos durante a reconciliação:</p>
                    {transakReconcileReport.errors.map((errMsg, idx) => (
                      <p key={idx} className="font-mono text-[11px]">{errMsg}</p>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  {[
                    { label: 'Total de compras por cartão', value: String(activeSummary.totalCardPurchases), tone: 'default' },
                    { label: 'Total USDT', value: formatUSDT(activeSummary.totalUsdt), tone: 'emerald' },
                    { label: 'Total USDC', value: formatCrypto(activeSummary.totalUsdc, 'USDC'), tone: 'sky' },
                    { label: 'Ordens concluídas', value: String(activeSummary.completedOrders), tone: 'emerald' },
                    { label: 'Ordens pendentes', value: String(activeSummary.pendingOrders), tone: 'amber' },
                    { label: 'Ordens rejeitadas', value: String(activeSummary.rejectedOrders), tone: 'red' },
                    { label: 'Falhas de confirmação', value: String(activeSummary.confirmationFailures), tone: 'red' },
                    {
                      label: 'Divergências contabilísticas',
                      value: isLiveReport ? String(activeSummary.accountingDivergences) : 'Reconciliar',
                      tone: isLiveReport && activeSummary.accountingDivergences > 0 ? 'red' : 'default',
                    },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200/80 dark:border-slate-800 p-4"
                    >
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">{item.label}</p>
                      <p
                        className={`mt-1.5 font-mono text-base font-semibold tabular-nums ${
                          item.tone === 'emerald'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : item.tone === 'sky'
                            ? 'text-sky-700 dark:text-sky-400'
                            : item.tone === 'amber'
                            ? 'text-amber-600 dark:text-amber-400'
                            : item.tone === 'red'
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-[#0A192F] dark:text-white'
                        }`}
                      >
                        {item.value}
                      </p>
                    </div>
                  ))}
                </div>

                {transakReconcileReport && transakReconcileReport.autoSettledOrderIds.length > 0 && (
                  <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-300">
                    Ordens liquidadas automaticamente nesta execução:{' '}
                    <span className="font-mono">{transakReconcileReport.autoSettledOrderIds.join(', ')}</span>
                  </div>
                )}

                {transakReconcileReport && transakReconcileReport.divergences.length > 0 && (
                  <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-[#07111F] text-slate-500 uppercase text-[10px]">
                        <tr>
                          <th className="px-3 py-2">Ordem</th>
                          <th className="px-3 py-2">Tipo de divergência</th>
                          <th className="px-3 py-2">Detalhes</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {transakReconcileReport.divergences.map((d, idx) => (
                          <tr key={`${d.orderId}-${d.kind}-${idx}`}>
                            <td className="px-3 py-2 font-mono text-[11px]">{d.orderId}</td>
                            <td className="px-3 py-2 font-mono text-[11px] text-red-600 dark:text-red-400">{d.kind}</td>
                            <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{d.details}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {transakReconcileReport &&
                  transakReconcileReport.divergences.length === 0 &&
                  transakReconcileReport.errors.length === 0 && (
                    <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                      Sem divergências contabilísticas detetadas na reconciliação atual.
                    </p>
                  )}
              </div>
            );
          })()}
        </div>
      )}

      {/* RATES & LIMITS */}
      {activeTab === 'rates' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <form onSubmit={(e) => void handleSaveRates(e)} className="lg:col-span-7 rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6 space-y-5">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-lg font-semibold">Gestão de Câmbios, Taxas e Limites</h2>
                <p className="text-xs text-slate-500">Reflete instantaneamente em Adicionar fundos, Converter, Vender e Levantar.</p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={rateForm.isActive}
                  onChange={(e) => setRateForm({ ...rateForm, isActive: e.target.checked })}
                  className="accent-emerald-600"
                />
                Cotações ativas
              </label>
            </div>

            <div className="grid sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs text-slate-500 mb-1">Compra USDT (Custo Kz)</label>
                <input type="number" value={rateForm.buyRateAoa} onChange={(e) => setRateForm({ ...rateForm, buyRateAoa: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-sm" />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Venda USDT (Cliente Kz)</label>
                <input type="number" value={rateForm.sellRateAoa} onChange={(e) => setRateForm({ ...rateForm, sellRateAoa: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-sm" />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Comissão conversão (%)</label>
                <input type="number" step="0.1" value={rateForm.conversionFeePct} onChange={(e) => setRateForm({ ...rateForm, conversionFeePct: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-sm" />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs text-slate-500 mb-1">USDC / USD</label>
                <input type="number" step="0.001" value={rateForm.usdcPriceUsd} onChange={(e) => setRateForm({ ...rateForm, usdcPriceUsd: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-sm" />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">BTC / USD</label>
                <input type="number" step="10" value={rateForm.btcPriceUsd} onChange={(e) => setRateForm({ ...rateForm, btcPriceUsd: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-sm" />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">ETH / USD</label>
                <input type="number" step="1" value={rateForm.ethPriceUsd} onChange={(e) => setRateForm({ ...rateForm, ethPriceUsd: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-sm" />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">SOL / USD</label>
                <input type="number" step="0.5" value={rateForm.solPriceUsd} onChange={(e) => setRateForm({ ...rateForm, solPriceUsd: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-sm" />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">BNB / USD</label>
                <input type="number" step="1" value={rateForm.bnbPriceUsd} onChange={(e) => setRateForm({ ...rateForm, bnbPriceUsd: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-sm" />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">TRX / USD</label>
                <input type="number" step="0.005" value={rateForm.trxPriceUsd} onChange={(e) => setRateForm({ ...rateForm, trxPriceUsd: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-sm" />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">XRP / USD</label>
                <input type="number" step="0.01" value={rateForm.xrpPriceUsd} onChange={(e) => setRateForm({ ...rateForm, xrpPriceUsd: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-sm" />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">EUR / GBP por USD</label>
                <div className="flex gap-1.5">
                  <input type="number" step="0.01" value={rateForm.eurPerUsd} onChange={(e) => setRateForm({ ...rateForm, eurPerUsd: Number(e.target.value) })} className="w-1/2 px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-xs" />
                  <input type="number" step="0.01" value={rateForm.gbpPerUsd} onChange={(e) => setRateForm({ ...rateForm, gbpPerUsd: Number(e.target.value) })} className="w-1/2 px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-xs" />
                </div>
              </div>
            </div>

            <div className="rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 p-3.5 grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-emerald-900 dark:text-emerald-300 mb-1">
                  Taxa única de compra (%) — Global
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={rateForm.feePurchasePct}
                  onChange={(e) => setRateForm({ ...rateForm, feePurchasePct: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-[#07111F] font-mono text-sm"
                />
              </div>
              {isSuperAdmin ? (
                <div>
                  <label className="block text-xs font-semibold text-emerald-900 dark:text-emerald-300 mb-1">
                    Spread Cartão Cripto (%) — platformSettings/rates
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="15"
                    value={cardSpreadInput}
                    onChange={(e) => setCardSpreadInput(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-[#07111F] font-mono text-sm"
                  />
                </div>
              ) : (
                <p className="text-[11px] text-emerald-800 dark:text-emerald-300 self-end">
                  Aplicada uma única vez nas compras e depósitos de moedas (não incide sobre vendas).
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs text-slate-500 mb-1">Visa (%)</label>
                <input type="number" step="0.1" value={rateForm.feeVisaPct} onChange={(e) => setRateForm({ ...rateForm, feeVisaPct: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-sm" />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Mastercard (%)</label>
                <input type="number" step="0.1" value={rateForm.feeMastercardPct} onChange={(e) => setRateForm({ ...rateForm, feeMastercardPct: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-sm" />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Transf. (%)</label>
                <input type="number" step="0.1" value={rateForm.feeBankTransferPct} onChange={(e) => setRateForm({ ...rateForm, feeBankTransferPct: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-sm" />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">SEPA (%)</label>
                <input type="number" step="0.1" value={rateForm.feeSepaPct} onChange={(e) => setRateForm({ ...rateForm, feeSepaPct: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-sm" />
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-[#0A192F] dark:text-white">Limites obrigatórios de compra / depósito</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">AOA (mín–máx Kz)</label>
                  <div className="flex gap-1.5">
                    <input type="number" value={rateForm.minDepositAoa} onChange={(e) => setRateForm({ ...rateForm, minDepositAoa: Number(e.target.value) })} className="w-1/2 px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-xs" />
                    <input type="number" value={rateForm.maxDepositAoa} onChange={(e) => setRateForm({ ...rateForm, maxDepositAoa: Number(e.target.value) })} className="w-1/2 px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-xs" />
                  </div>
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">EUR (mín–máx €)</label>
                  <div className="flex gap-1.5">
                    <input type="number" value={rateForm.minPurchaseEur} onChange={(e) => setRateForm({ ...rateForm, minPurchaseEur: Number(e.target.value) })} className="w-1/2 px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-xs" />
                    <input type="number" value={rateForm.maxPurchaseEur} onChange={(e) => setRateForm({ ...rateForm, maxPurchaseEur: Number(e.target.value) })} className="w-1/2 px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-xs" />
                  </div>
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">USD (mín–máx $)</label>
                  <div className="flex gap-1.5">
                    <input type="number" value={rateForm.minPurchaseUsd} onChange={(e) => setRateForm({ ...rateForm, minPurchaseUsd: Number(e.target.value) })} className="w-1/2 px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-xs" />
                    <input type="number" value={rateForm.maxPurchaseUsd} onChange={(e) => setRateForm({ ...rateForm, maxPurchaseUsd: Number(e.target.value) })} className="w-1/2 px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-xs" />
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs text-slate-500 mb-1">USDT lev. (mín–máx)</label>
                <div className="flex gap-1.5">
                  <input type="number" value={rateForm.minWithdrawUsdt} onChange={(e) => setRateForm({ ...rateForm, minWithdrawUsdt: Number(e.target.value) })} className="w-1/2 px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-xs" />
                  <input type="number" value={rateForm.maxWithdrawUsdt} onChange={(e) => setRateForm({ ...rateForm, maxWithdrawUsdt: Number(e.target.value) })} className="w-1/2 px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-xs" />
                </div>
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">USDC lev. (mín–máx)</label>
                <div className="flex gap-1.5">
                  <input type="number" value={rateForm.minWithdrawUsdc} onChange={(e) => setRateForm({ ...rateForm, minWithdrawUsdc: Number(e.target.value) })} className="w-1/2 px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-xs" />
                  <input type="number" value={rateForm.maxWithdrawUsdc} onChange={(e) => setRateForm({ ...rateForm, maxWithdrawUsdc: Number(e.target.value) })} className="w-1/2 px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-xs" />
                </div>
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">EUR SEPA (mín–máx)</label>
                <div className="flex gap-1.5">
                  <input type="number" value={rateForm.minWithdrawEur} onChange={(e) => setRateForm({ ...rateForm, minWithdrawEur: Number(e.target.value) })} className="w-1/2 px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-xs" />
                  <input type="number" value={rateForm.maxWithdrawEur} onChange={(e) => setRateForm({ ...rateForm, maxWithdrawEur: Number(e.target.value) })} className="w-1/2 px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-xs" />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-500 mb-1">Motivo da alteração (auditável)</label>
              <input required type="text" value={rateReason} onChange={(e) => setRateReason(e.target.value)} placeholder="Ex.: Ajuste semanal de liquidez" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] text-sm" />
            </div>

            {canManageRates ? (
              <button
                type="submit"
                className="px-6 py-2.5 rounded-lg bg-[#0A192F] dark:bg-emerald-600 text-white text-sm font-semibold hover:opacity-90 transition"
              >
                Guardar câmbios e limites
              </button>
            ) : (
              <p className="text-xs text-amber-600">Modo leitura — requer permissão «Gerir câmbios, taxas e redes».</p>
            )}
          </form>

          <div className="lg:col-span-5 space-y-6">
            <div className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6 space-y-4">
              <h2 className="font-display text-base font-semibold">Simulador de margem (AOA/USDT)</h2>
              <input type="number" value={simAmountAoa} onChange={(e) => setSimAmountAoa(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-sm" />
              <div className="space-y-2 text-xs">
                <div className="flex justify-between"><span className="text-slate-500">Venda calculada</span><span className="font-mono">{formatRate(sim.effectiveSell)}</span></div>
                <div className="flex justify-between"><span className="text-slate-500">Custo aquisição</span><span className="font-mono">{formatAOA(sim.acquisitionCostAoa)}</span></div>
                <div className="flex justify-between"><span className="text-slate-500">Comissões</span><span className="font-mono">{formatAOA(sim.commissionAoa)}</span></div>
                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex justify-between text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                  <span>Lucro líquido estimado</span>
                  <span className="font-mono">{formatAOA(sim.netProfitAoa)}</span>
                </div>
              </div>
            </div>

            <div className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6">
              <h2 className="font-display text-base font-semibold mb-3">Histórico de alterações</h2>
              <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {rateHistory.length === 0 ? (
                  <p className="text-slate-500">Sem alterações registadas ainda.</p>
                ) : (
                  rateHistory.map((h) => (
                    <div key={h.id} className="py-2.5">
                      <p className="font-medium text-[#0A192F] dark:text-white">
                        {h.field}: <span className="font-mono text-slate-400">{h.previousValue}</span> → <span className="font-mono text-emerald-600">{h.newValue}</span>
                      </p>
                      <p className="text-slate-500">{h.reason}</p>
                      <p className="text-slate-400">{h.changedByEmail} · {formatDateTime(h.createdAt)}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TRANSACTIONS, NETWORKS & BANK/SEPA CONFIG */}
      {activeTab === 'transactions' && (
        <div className="space-y-6">
          <div className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h2 className="font-display text-base font-semibold">Todas as transações</h2>
              <div className="flex flex-wrap gap-2 items-center">
                <input
                  type="text"
                  value={txFilter}
                  onChange={(e) => setTxFilter(e.target.value)}
                  placeholder="Nome, email, ID, ref ou TXID..."
                  className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] text-xs"
                />
                <input
                  type="date"
                  value={txDateFilter}
                  onChange={(e) => setTxDateFilter(e.target.value)}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] text-xs"
                />
                <select
                  value={txStatusFilter}
                  onChange={(e) => setTxStatusFilter(e.target.value)}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] text-xs"
                >
                  <option value="all">Todos os estados</option>
                  <option value="pending">Pendente</option>
                  <option value="under_review">Em análise</option>
                  <option value="approved">Aprovado</option>
                  <option value="processing">Em processamento</option>
                  <option value="completed">Concluída</option>
                  <option value="rejected">Recusada</option>
                  <option value="returned">Devolvida</option>
                  <option value="cancelled">Cancelada</option>
                  <option value="expired">Expirada</option>
                  <option value="refunded">Reembolsada</option>
                  <option value="failed">Falhada</option>
                </select>
                <button
                  type="button"
                  onClick={exportCsv}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0A192F] dark:bg-emerald-600 text-white text-xs font-semibold"
                >
                  <Download className="w-3.5 h-3.5" />
                  Exportar CSV
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2.5 pr-3">Cliente / Ref</th>
                    <th className="py-2.5 px-3">Tipo / Método</th>
                    <th className="py-2.5 px-3">Montante</th>
                    <th className="py-2.5 px-3">TXID / Prova</th>
                    <th className="py-2.5 px-3">Estado</th>
                    <th className="py-2.5 pl-3 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredAllTx.map((tx) => {
                    const curr = tx.toCurrency || (tx.type === 'deposit' ? 'AOA' : 'USDT');
                    const displayAmt =
                      ['USDT', 'USDC', 'BTC', 'ETH', 'SOL', 'BNB', 'TRX', 'XRP'].includes(curr)
                        ? formatCrypto(tx.amountTo ?? tx.netAmount ?? tx.amountUsdt, curr as CryptoCode)
                        : formatFiat(tx.amountTo ?? tx.netAmount ?? tx.amountAoa, curr);
                    return (
                      <tr key={tx.id}>
                        <td className="py-3 pr-3">
                          <p className="font-semibold text-[#0A192F] dark:text-white">{tx.ownerName || 'Cliente'}</p>
                          <p className="font-mono text-slate-500">{tx.reference || tx.externalOrderId || tx.id || '—'}</p>
                        </td>
                        <td className="py-3 px-3">
                          <p>{txTypeLabelPt(tx.type)}</p>
                          <p className="text-slate-500 uppercase">{tx.method} · {tx.environment}</p>
                        </td>
                        <td className="py-3 px-3 font-mono tabular-nums whitespace-nowrap">{displayAmt}</td>
                        <td className="py-3 px-3">
                          <div className="space-y-1">
                            <input
                              type="text"
                              value={txidDraft[tx.id] ?? tx.txid ?? ''}
                              onChange={(e) => setTxidDraft({ ...txidDraft, [tx.id]: e.target.value })}
                              placeholder={tx.proofNote || tx.iban || 'TXID'}
                              className="w-36 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-[11px]"
                            />
                            {(tx.proofNote || tx.destinationAddress || tx.iban || tx.beneficiaryName) && (
                              <p className="text-[10px] text-slate-500 max-w-[220px] break-words">
                                {[tx.proofNote, tx.beneficiaryName, tx.iban, tx.destinationAddress].filter(Boolean).join(' · ')}
                              </p>
                            )}
                            {tx.proofUrl && (
                              <a
                                href={tx.proofUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
                              >
                                <ExternalLink className="w-3 h-3" />
                                <span>Ver comprovativo</span>
                              </a>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-3 font-medium whitespace-nowrap">{statusLabelPt(tx.status)}</td>
                        <td className="py-3 pl-3 text-right space-x-2 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => downloadTransactionReceipt(tx)}
                            className="text-slate-600 dark:text-slate-300 font-medium hover:underline"
                          >
                            Recibo
                          </button>
                          {canManageTx &&
                            tx.status !== 'completed' &&
                            tx.status !== 'cancelled' &&
                            tx.status !== 'expired' &&
                            tx.status !== 'refunded' &&
                            tx.status !== 'failed' &&
                            tx.status !== 'rejected' &&
                            !String(tx.reference || '').startsWith('transak_') &&
                            !String(tx.id || '').startsWith('transak_') &&
                            tx.provider !== 'TRANSAK' && (
                            <button onClick={() => handleTxAction(tx, 'completed')} className="text-emerald-700 dark:text-emerald-400 font-semibold hover:underline">
                              {tx.type === 'deposit' || tx.type === 'buy_crypto'
                                ? 'Aprovar Depósito'
                                : tx.type.startsWith('withdrawal_')
                                ? 'Confirmar Saque'
                                : 'Concluir'}
                            </button>
                          )}
                          {canManageTx && (tx.status === 'pending' || tx.status === 'under_review' || tx.status === 'processing') && (
                            <>
                              <button onClick={() => handleTxAction(tx, 'under_review')} className="text-blue-600 font-semibold hover:underline">
                                Analisar
                              </button>
                              <button onClick={() => handleTxAction(tx, 'rejected')} className="text-red-600 font-semibold hover:underline">
                                Recusar
                              </button>
                              <button onClick={() => handleTxAction(tx, 'returned')} className="text-amber-600 font-semibold hover:underline">
                                Devolver
                              </button>
                              <button onClick={() => handleTxAction(tx, 'cancelled')} className="text-slate-500 font-semibold hover:underline">
                                Cancelar
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid lg:grid-cols-2 gap-6">
            <div className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6">
              <h2 className="font-display text-base font-semibold mb-1">Redes Blockchain e Endereços de Depósito</h2>
              <p className="text-xs text-slate-500 mb-4">
                Deixar vazio até integrar custódia real. Quando preenchido, gera o QR Code oficial em Compre criptomoedas / Adicionar fundos.
              </p>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {networks.map((n: NetworkConfig) => {
                  const codeUpper = n.code.toUpperCase();
                  const savedAddr =
                    platformWallets.networkAddresses?.[n.id] ??
                    platformWallets.networkAddresses?.[n.code] ??
                    (codeUpper === 'TRC20'
                      ? platformWallets.trc20Address || platformWallets.cryptoAddresses?.TRC20
                      : codeUpper === 'BEP20'
                      ? platformWallets.bep20Address || platformWallets.cryptoAddresses?.BEP20
                      : codeUpper === 'ERC20'
                      ? platformWallets.erc20Address || platformWallets.cryptoAddresses?.ERC20
                      : codeUpper === 'SPL' || codeUpper === 'SOLANA'
                      ? platformWallets.solanaAddress || platformWallets.cryptoAddresses?.Solana
                      : undefined) ??
                    n.depositAddress ??
                    '';
                  const currentInputValue = networkAddrDraft[n.id] ?? savedAddr;
                  const canEditAddresses = canManageRates || hasPermission('manage_wallets') || isSuperAdmin || isAdmin;
                  const isSavingThis = savingNetId === n.id;
                  const feedback = netFeedback[n.id];

                  return (
                    <div key={n.id} className="py-3 space-y-2">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <p className="font-semibold text-sm text-[#0A192F] dark:text-white">{n.name} ({n.code})</p>
                          <p className="text-slate-500">
                            Ativos: {(n.supportedAssets || ['USDT']).join(', ')} · {n.estimatedTime}
                          </p>
                        </div>
                        <button
                          disabled={!canEditAddresses}
                          onClick={() => void updateNetworkConfig({ ...n, enabled: !n.enabled })}
                          className={`px-3 py-1.5 rounded-lg font-medium transition disabled:opacity-50 ${
                            n.enabled
                              ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300'
                              : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {n.enabled ? 'Ativa' : 'Desativada'}
                        </button>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={currentInputValue}
                          onChange={(e) => {
                            const val = e.target.value;
                            setNetworkAddrDraft((prev) => ({ ...prev, [n.id]: val }));
                            if (netFeedback[n.id]) {
                              setNetFeedback((prev) => {
                                const next = { ...prev };
                                delete next[n.id];
                                return next;
                              });
                            }
                          }}
                          placeholder={`Endereço real ${n.code} (vazio se não configurado)`}
                          disabled={!canEditAddresses || isSavingThis}
                          className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-[11px] disabled:opacity-60"
                        />
                        {canEditAddresses && (
                          <button
                            type="button"
                            disabled={isSavingThis}
                            onClick={async () => {
                              const trimmed = currentInputValue.trim();
                              setSavingNetId(n.id);
                              setNetFeedback((prev) => {
                                const next = { ...prev };
                                delete next[n.id];
                                return next;
                              });
                              try {
                                const res = await saveNetworkDepositAddress(n, trimmed);
                                if (res.ok) {
                                  setNetworkAddrDraft((prev) => ({ ...prev, [n.id]: trimmed }));
                                  setNetFeedback((prev) => ({
                                    ...prev,
                                    [n.id]: { ok: true, msg: 'Endereço guardado com sucesso!' },
                                  }));
                                } else {
                                  setNetFeedback((prev) => ({
                                    ...prev,
                                    [n.id]: { ok: false, msg: res.error || 'Erro ao guardar endereço.' },
                                  }));
                                }
                              } finally {
                                setSavingNetId(null);
                              }
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0A192F] dark:bg-emerald-600 hover:opacity-90 text-white font-semibold whitespace-nowrap disabled:opacity-60 transition"
                          >
                            {isSavingThis ? (
                              <>
                                <Loader2 className="w-3 h-3 animate-spin" />
                                <span>A guardar...</span>
                              </>
                            ) : (
                              <span>Guardar endereço</span>
                            )}
                          </button>
                        )}
                      </div>
                      {feedback && (
                        <p className={`text-[11px] font-medium ${feedback.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'}`}>
                          {feedback.msg}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6 space-y-3">
              <h2 className="font-display text-base font-semibold">Contas Bancárias & SEPA (Oficiais)</h2>
              <input type="text" value={bankForm.bankName} onChange={(e) => setBankForm({ ...bankForm, bankName: e.target.value })} placeholder="Banco Nacional / Internacional" disabled={!canManageBanks} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] text-xs disabled:opacity-60" />
              <input type="text" value={bankForm.accountHolder} onChange={(e) => setBankForm({ ...bankForm, accountHolder: e.target.value })} placeholder="Titular" disabled={!canManageBanks} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] text-xs disabled:opacity-60" />
              <input type="text" value={bankForm.iban} onChange={(e) => setBankForm({ ...bankForm, iban: e.target.value })} placeholder="IBAN real (deixar vazio se não configurado)" disabled={!canManageBanks} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-xs disabled:opacity-60" />

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                <label className="flex items-center gap-2 text-xs font-semibold">
                  <input type="checkbox" checked={Boolean(bankForm.sepaConfigured)} onChange={(e) => setBankForm({ ...bankForm, sepaConfigured: e.target.checked })} disabled={!canManageBanks} className="accent-emerald-600" />
                  Conta SEPA (EUR) configurada e ativa
                </label>
                <input type="text" value={bankForm.sepaBankName || ''} onChange={(e) => setBankForm({ ...bankForm, sepaBankName: e.target.value })} placeholder="Banco SEPA" disabled={!canManageBanks} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] text-xs disabled:opacity-60" />
                <input type="text" value={bankForm.sepaAccountHolder || ''} onChange={(e) => setBankForm({ ...bankForm, sepaAccountHolder: e.target.value })} placeholder="Beneficiário SEPA" disabled={!canManageBanks} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] text-xs disabled:opacity-60" />
                <input type="text" value={bankForm.sepaIban || ''} onChange={(e) => setBankForm({ ...bankForm, sepaIban: e.target.value })} placeholder="IBAN SEPA real" disabled={!canManageBanks} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-xs disabled:opacity-60" />
                <input type="text" value={bankForm.sepaBic || ''} onChange={(e) => setBankForm({ ...bankForm, sepaBic: e.target.value })} placeholder="BIC / SWIFT SEPA" disabled={!canManageBanks} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-xs disabled:opacity-60" />
              </div>

              {canManageBanks ? (
                <button
                  onClick={() => void updateBankDetails(bankForm)}
                  className="px-4 py-2 rounded-lg bg-[#0A192F] dark:bg-emerald-600 text-white text-xs font-semibold"
                >
                  Guardar dados bancários
                </button>
              ) : (
                <p className="text-xs text-amber-600">Modo leitura — requer permissão «Gerir contas bancárias».</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* BLOCKCHAIN WALLETS MANAGEMENT & DEPOSIT MONITORING */}
      {activeTab === 'wallets' && <AdminWalletsTab />}

      {/* CUSTODY VAULTS, TRANSFERS, IMMUTABLE LEDGER & BLOCKLIST */}
      {activeTab === 'custody' && <AdminCustodyTab />}

      {/* INTEGRATIONS MANAGEMENT */}
      {activeTab === 'integrations' && <AdminIntegrationsTab />}

      {/* REFUNDS */}
      {activeTab === 'refunds' && (
        <div className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6 space-y-4">
          <div>
            <h2 className="font-display text-lg font-semibold">Gestão de Reembolsos</h2>
            <p className="text-xs text-slate-500 mt-1">
              Pedidos recusados permanecem contabilizados como passivo para revisão e nunca se convertem automaticamente em receita.
            </p>
          </div>
          {allRefunds.length === 0 ? (
            <p className="text-xs text-slate-500 py-6">Sem pedidos de reembolso registados.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {allRefunds.map((r) => (
                <div key={r.id} className="py-4 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-[#0A192F] dark:text-white">
                      {r.ownerName} · {formatAOA(r.amountAoa)}
                    </p>
                    <span className="font-medium text-amber-700 dark:text-amber-400">
                      {statusLabelPt(r.status)}
                    </span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-300">{r.reason}</p>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={refundNoteDraft[r.id] ?? r.adminNote ?? ''}
                      onChange={(e) => setRefundNoteDraft({ ...refundNoteDraft, [r.id]: e.target.value })}
                      placeholder="Nota administrativa"
                      className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F]"
                    />
                    {(['under_review', 'info_requested', 'approved', 'rejected'] as RefundStatus[]).map((st) => (
                      <button
                        key={st}
                        onClick={() => void adminUpdateRefundStatus(r, st, refundNoteDraft[r.id] || '')}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium"
                      >
                        {statusLabelPt(st)}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TREASURY */}
      {activeTab === 'treasury' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6 space-y-3 text-sm">
            <h2 className="font-display text-lg font-semibold mb-2">Segregação de Tesouraria</h2>
            <div className="flex justify-between py-2 border-b border-slate-100 dark:border-slate-800">
              <span className="text-slate-500">Saldos de clientes (AOA)</span>
              <span className="font-mono font-semibold">{formatAOA(metrics.clientFundsAoa)}</span>
            </div>
            <div className="flex justify-between py-2 border-b border-slate-100 dark:border-slate-800">
              <span className="text-slate-500">Reservado de clientes (AOA)</span>
              <span className="font-mono font-semibold">{formatAOA(metrics.clientReservedAoa)}</span>
            </div>
            <div className="flex justify-between py-2 border-b border-slate-100 dark:border-slate-800">
              <span className="text-slate-500">Passivo de reembolsos</span>
              <span className="font-mono font-semibold text-amber-600">{formatAOA(metrics.pendingRefundsAoa)}</span>
            </div>
            <div className="flex justify-between py-2 border-b border-slate-100 dark:border-slate-800">
              <span className="text-slate-500">Comissões acumuladas</span>
              <span className="font-mono font-semibold">{formatAOA(metrics.totalCommissionsAoa)}</span>
            </div>
            <div className="flex justify-between py-2 text-base font-bold text-emerald-700 dark:text-emerald-400">
              <span>Fundos próprios disponíveis</span>
              <span className="font-mono">{formatAOA(metrics.ownFundsAvailableAoa)}</span>
            </div>
          </div>

          <div className="lg:col-span-6 space-y-6">
            <form onSubmit={(e) => void handleTreasurySubmit(e)} className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6 space-y-3">
              <h2 className="font-display text-lg font-semibold">Levantamento de Fundos Próprios</h2>
              <p className="text-xs text-slate-500">
                Limite bloqueado aos fundos próprios ({formatAOA(metrics.ownFundsAvailableAoa)}). Nunca utiliza dinheiro de clientes.
              </p>
              <input required type="number" step="100" value={twAmount} onChange={(e) => setTwAmount(e.target.value)} placeholder="Montante em Kz" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-sm" />
              <input required type="text" value={twBank} onChange={(e) => setTwBank(e.target.value)} placeholder="Banco empresarial" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] text-sm" />
              <input required type="text" value={twIban} onChange={(e) => setTwIban(e.target.value)} placeholder="IBAN empresarial real" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-sm" />
              <input required type="text" value={twReason} onChange={(e) => setTwReason(e.target.value)} placeholder="Motivo" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] text-sm" />
              <button type="submit" className="w-full py-2.5 rounded-lg bg-[#0A192F] dark:bg-emerald-600 text-white text-sm font-semibold">
                Solicitar levantamento
              </button>
            </form>

            <div className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6">
              <h3 className="font-display text-sm font-semibold mb-3">Histórico</h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {treasuryWithdrawals.length === 0 ? (
                  <p className="text-slate-500">Sem levantamentos registados.</p>
                ) : (
                  treasuryWithdrawals.map((tw) => (
                    <div key={tw.id} className="py-2.5 flex items-center justify-between gap-2">
                      <div>
                        <p className="font-mono font-semibold">{formatAOA(tw.amountAoa)}</p>
                        <p className="text-slate-500">{tw.bankName} · {statusLabelPt(tw.status)}</p>
                      </div>
                      {tw.status === 'pending' && (
                        <button onClick={() => void adminUpdateTreasuryStatus(tw.id, 'completed')} className="text-emerald-700 dark:text-emerald-400 font-semibold hover:underline">
                          Concluir
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* COMPLIANCE, USERS, DIGITAL CARDS, TICKETS & AUDIT */}
      {activeTab === 'compliance' && (
        <div className="space-y-6">
          {/* Live Integration Status Matrix */}
          <div className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6">
            <div className="flex items-center justify-between gap-3 mb-4">
              <h2 className="font-display text-base font-semibold">Estado real das integrações</h2>
              <button
                type="button"
                onClick={() => setTab('integrations')}
                className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
              >
                Gerir integrações
              </button>
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {integrations.map((svc) => (
                <div key={svc.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 text-xs space-y-1">
                  <p className="font-semibold text-[#0A192F] dark:text-white">{svc.title}</p>
                  <p className="text-slate-500 leading-relaxed">{svc.lastTestMessage}</p>
                  <p className={`font-semibold pt-1 ${svc.connectionState === 'connected' ? 'text-emerald-600' : svc.connectionState === 'error' ? 'text-red-600' : 'text-amber-600 dark:text-amber-400'}`}>
                    {statusLabelPt(svc.connectionState)}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Clients, KYC & Digital Card Issuance */}
          {canViewUsers && (
            <div className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-display text-base font-semibold">Clientes, KYC e Cartão Digital</h2>
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Pesquisar nome, email, telefone ou ID..."
                  className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] text-xs"
                />
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {filteredUsers.map((u) => (
                  <div key={u.uid} className="py-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="font-semibold text-sm text-[#0A192F] dark:text-white">
                          {u.fullName} <span className="font-normal text-slate-500">({u.email})</span>
                        </p>
                        <p className="font-mono text-slate-500 mt-0.5">
                          AOA: {getWalletBalance(u, 'AOA').toFixed(0)} · EUR: {getWalletBalance(u, 'EUR').toFixed(2)} · USD: {getWalletBalance(u, 'USD').toFixed(2)} · USDT: {getWalletBalance(u, 'USDT').toFixed(2)} · USDC: {getWalletBalance(u, 'USDC').toFixed(2)} · ETH: {getWalletBalance(u, 'ETH').toFixed(4)}
                        </p>
                      </div>
                      <select
                        value={u.kycStatus}
                        disabled={!canManageKyc}
                        onChange={(e) => void adminUpdateUserKyc(u.uid, e.target.value as KycStatus)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-medium disabled:opacity-60"
                      >
                        <option value="unverified">KYC: Não verificado</option>
                        <option value="pending">KYC: Pendente</option>
                        <option value="additional_docs">KYC: Doc. adicional</option>
                        <option value="verified">KYC: Verificado</option>
                        <option value="approved">KYC: Aprovado</option>
                        <option value="rejected">KYC: Recusado</option>
                      </select>
                    </div>

                    {(u.kycFrontUrl || u.kycBackUrl || u.kycSelfieUrl) && (
                      <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                        <span className="text-slate-400">Fotografias KYC:</span>
                        {u.kycFrontUrl ? (
                          <a
                            href={u.kycFrontUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 font-semibold hover:underline"
                          >
                            Ver Frente
                          </a>
                        ) : (
                          <span className="text-slate-400 italic">Sem Frente</span>
                        )}
                        {u.kycBackUrl ? (
                          <a
                            href={u.kycBackUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 font-semibold hover:underline"
                          >
                            Ver Verso
                          </a>
                        ) : (
                          <span className="text-slate-400 italic">Sem Verso</span>
                        )}
                        {u.kycSelfieUrl ? (
                          <a
                            href={u.kycSelfieUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 font-semibold hover:underline"
                          >
                            Ver Selfie c/ Doc
                          </a>
                        ) : (
                          <span className="text-slate-400 italic">Sem Selfie</span>
                        )}
                      </div>
                    )}

                    {isSuperAdmin && (
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          maxLength={4}
                          placeholder="Últ. 4"
                          value={cardLast4Draft[u.uid] ?? u.cardLast4 ?? ''}
                          onChange={(e) => setCardLast4Draft({ ...cardLast4Draft, [u.uid]: e.target.value.replace(/\D/g, '').slice(0, 4) })}
                          className="w-20 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono"
                        />
                        <input
                          type="text"
                          maxLength={5}
                          placeholder="MM/AA"
                          value={cardExpiryDraft[u.uid] ?? u.cardExpiry ?? ''}
                          onChange={(e) => setCardExpiryDraft({ ...cardExpiryDraft, [u.uid]: e.target.value })}
                          className="w-20 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono"
                        />
                        {(['active', 'frozen', 'pending_issuance', 'not_issued'] as CardStatus[]).map((cs) => (
                          <button
                            key={cs}
                            type="button"
                            onClick={() =>
                              void adminUpdateUserCard(u.uid, cs, {
                                last4: cardLast4Draft[u.uid] ?? u.cardLast4,
                                expiry: cardExpiryDraft[u.uid] ?? u.cardExpiry,
                                issuerAuthorized: u.cardIssuerAuthorized,
                              })
                            }
                            className={`px-2 py-1 rounded border text-[11px] font-medium ${
                              u.cardStatus === cs
                                ? 'bg-emerald-600 text-white border-emerald-600'
                                : 'border-slate-300 dark:border-slate-700'
                            }`}
                          >
                            Cartão: {cs === 'active' ? 'Ativo' : cs === 'frozen' ? 'Bloqueado' : cs === 'pending_issuance' ? 'Em emissão' : 'Não emitido'}
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Segurança & Anti-Fraude (visível em cada cliente — abre modal) */}
                    {(() => {
                      const lockedEntries = Object.entries(u.lockedBalances || {}).filter(
                        ([, val]) => Number(val) > 0,
                      );
                      const quarEntries = Object.entries(u.cardQuarantineAmounts || {}).filter(
                        ([, val]) => Number(val) > 0,
                      );

                      return (
                        <div className="pt-2 flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setFraudSeizureConfirm(false);
                              setFraudExpandedUid(u.uid);
                            }}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold transition ${
                              u.accountFrozen
                                ? 'bg-red-600 hover:bg-red-500 text-white border-red-600'
                                : 'bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:hover:bg-amber-950/70 text-amber-800 dark:text-amber-200 border-amber-300 dark:border-amber-700'
                            }`}
                          >
                            <ShieldAlert className={`w-3.5 h-3.5 ${u.accountFrozen ? 'text-white' : 'text-amber-600 dark:text-amber-400'}`} />
                            <span>Segurança &amp; Anti-Fraude</span>
                          </button>

                          {(isSuperAdmin || canManageTx) && (
                            <button
                              type="button"
                              onClick={() => {
                                setAdjustBalanceUid(u.uid);
                                setAdjustCurrencyDraft('USDT');
                                setAdjustModeDraft('credit');
                                setAdjustAmountDraft('');
                                setAdjustReasonDraft('');
                                setAdjustFeedback(null);
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-950/70 text-emerald-800 dark:text-emerald-200 text-xs font-bold transition"
                            >
                              <Wallet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                              <span>Creditar / Ajustar Saldo</span>
                            </button>
                          )}

                          {u.accountFrozen && (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900">
                              CONTA CONGELADA{u.freezeReason ? `: ${u.freezeReason}` : ''}
                            </span>
                          )}

                          {lockedEntries.length > 0 && (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300">
                              Bloqueado: {lockedEntries.map(([c, v]) => `${Number(v).toFixed(c === 'BTC' ? 6 : 2)} ${c}`).join(' · ')}
                            </span>
                          )}

                          {quarEntries.length > 0 && (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                              Em análise de segurança (Cartão)
                            </span>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Support Tickets & Audit Logs */}
          <div className="grid lg:grid-cols-2 gap-6">
            {canManageSupport && (
              <div className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6 flex flex-col">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                  <div className="flex items-center gap-2">
                    <LifeBuoy className="w-5 h-5 text-emerald-600" />
                    <h2 className="font-display text-base font-semibold">Tickets de Suporte</h2>
                    <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 font-semibold text-slate-600 dark:text-slate-300">
                      {allTickets.length}
                    </span>
                  </div>

                  <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-[#07111F] text-xs">
                    <button
                      type="button"
                      onClick={() => setTicketFilter('pending')}
                      className={`px-2.5 py-1 rounded-md font-medium transition ${
                        ticketFilter === 'pending'
                          ? 'bg-white dark:bg-emerald-600 text-[#0A192F] dark:text-white shadow-xs'
                          : 'text-slate-500'
                      }`}
                    >
                      Pendentes ({allTickets.filter((t) => t.status !== 'resolved' && t.status !== 'closed').length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setTicketFilter('all')}
                      className={`px-2.5 py-1 rounded-md font-medium transition ${
                        ticketFilter === 'all'
                          ? 'bg-white dark:bg-emerald-600 text-[#0A192F] dark:text-white shadow-xs'
                          : 'text-slate-500'
                      }`}
                    >
                      Todos
                    </button>
                    <button
                      type="button"
                      onClick={() => setTicketFilter('resolved')}
                      className={`px-2.5 py-1 rounded-md font-medium transition ${
                        ticketFilter === 'resolved'
                          ? 'bg-white dark:bg-emerald-600 text-[#0A192F] dark:text-white shadow-xs'
                          : 'text-slate-500'
                      }`}
                    >
                      Resolvidos ({allTickets.filter((t) => t.status === 'resolved' || t.status === 'closed').length})
                    </button>
                  </div>
                </div>

                {allTickets.length === 0 ? (
                  <p className="text-xs text-slate-500 py-6 text-center">Nenhum pedido de suporte registado.</p>
                ) : (
                  <div className="space-y-4 max-h-96 overflow-y-auto pr-1">
                    {allTickets
                      .filter((t) => {
                        if (ticketFilter === 'pending') return t.status !== 'resolved' && t.status !== 'closed';
                        if (ticketFilter === 'resolved') return t.status === 'resolved' || t.status === 'closed';
                        return true;
                      })
                      .map((tkt) => {
                        const isResolved = tkt.status === 'resolved' || tkt.status === 'closed';
                        const draft = ticketReplyDraft[tkt.id] ?? '';
                        return (
                          <div
                            key={tkt.id}
                            className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07111F]/70 space-y-3 text-xs"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-200 dark:border-slate-800/80 pb-2.5">
                              <div>
                                <p className="font-bold text-sm text-[#0A192F] dark:text-white">
                                  {tkt.subject}
                                </p>
                                <p className="text-[11px] text-slate-500 mt-0.5">
                                  {tkt.ownerName} ({tkt.ownerEmail}) · Categoria:{' '}
                                  <span className="capitalize font-medium text-slate-700 dark:text-slate-300">
                                    {tkt.category}
                                  </span>
                                </p>
                              </div>
                              <div className="flex items-center gap-2">
                                <span
                                  className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                                    isResolved
                                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                                      : tkt.status === 'in_progress'
                                      ? 'bg-blue-100 text-blue-800 dark:bg-blue-950/50 dark:text-blue-300'
                                      : 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                                  }`}
                                >
                                  {tkt.status === 'resolved'
                                    ? 'Resolvido'
                                    : tkt.status === 'in_progress'
                                    ? 'Em Análise'
                                    : 'Aberto'}
                                </span>
                              </div>
                            </div>

                            {/* Thread representation */}
                            <div className="space-y-2">
                              {/* Customer Message */}
                              <div className="p-3 rounded-lg bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800">
                                <p className="font-semibold text-[10px] text-slate-400 mb-1">
                                  Mensagem do Cliente ({formatDateTime(tkt.createdAt)}):
                                </p>
                                <p className="text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                                  {tkt.message}
                                </p>
                              </div>

                              {/* Admin Previous Reply */}
                              {tkt.adminReply && (
                                <div className="p-3 rounded-lg bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200/60 dark:border-emerald-900/40">
                                  <p className="font-semibold text-[10px] text-emerald-700 dark:text-emerald-400 mb-1">
                                    Resposta da Equipa MONEY PAY ({formatDateTime(tkt.updatedAt)}):
                                  </p>
                                  <p className="text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                                    {tkt.adminReply}
                                  </p>
                                </div>
                              )}
                            </div>

                            {/* Reply input */}
                            <div className="pt-1 space-y-2">
                              <textarea
                                rows={2}
                                value={draft}
                                onChange={(e) =>
                                  setTicketReplyDraft({ ...ticketReplyDraft, [tkt.id]: e.target.value })
                                }
                                placeholder="Digita uma resposta direta para o cliente..."
                                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] text-xs focus:ring-1 focus:ring-emerald-500"
                              />

                              <div className="flex flex-wrap items-center justify-end gap-2">
                                <button
                                  type="button"
                                  disabled={!draft.trim()}
                                  onClick={async () => {
                                    await adminUpdateTicket(tkt.id, 'in_progress', draft);
                                    setTicketReplyDraft((prev) => ({ ...prev, [tkt.id]: '' }));
                                  }}
                                  className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 transition disabled:opacity-40"
                                >
                                  Responder (Em Análise)
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await adminUpdateTicket(
                                      tkt.id,
                                      'resolved',
                                      draft.trim() || 'Atendimento resolvido com sucesso pela equipa.',
                                    );
                                    setTicketReplyDraft((prev) => ({ ...prev, [tkt.id]: '' }));
                                  }}
                                  className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-xs transition"
                                >
                                  Responder e Resolver
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>
            )}

            {canViewAudit && (
              <div className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6">
                <h2 className="font-display text-base font-semibold mb-3">Registos de Auditoria</h2>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto text-xs">
                  {auditLogs.map((log) => (
                    <div key={log.id} className="py-2">
                      <p className="font-mono font-semibold text-[#0A192F] dark:text-white">{log.action}</p>
                      <p className="text-slate-500">{log.details}</p>
                      <p className="text-slate-400">{log.actorEmail} · {formatDateTime(log.createdAt)}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* DEDICATED SUPPORT / TICKETS REAL-TIME DESK */}
      {activeTab === 'support' && canManageSupport && (() => {
        const filteredAdminTickets = allTickets.filter((t) => {
          if (ticketFilter === 'pending') return t.status !== 'resolved' && t.status !== 'closed';
          if (ticketFilter === 'resolved') return t.status === 'resolved' || t.status === 'closed';
          return true;
        });
        const currentSupportTicket =
          allTickets.find((t) => t.id === selectedSupportTicketId) || filteredAdminTickets[0] || null;

        return (
          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <LifeBuoy className="w-5 h-5 text-emerald-600" />
                  <h2 className="font-display text-base font-bold text-[#0A192F] dark:text-white">
                    Suporte / Tickets ({allTickets.length})
                  </h2>
                </div>
                <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-[#07111F] text-xs">
                  <button
                    type="button"
                    onClick={() => setTicketFilter('pending')}
                    className={`px-2.5 py-1 rounded-md font-medium transition ${
                      ticketFilter === 'pending'
                        ? 'bg-white dark:bg-emerald-600 text-[#0A192F] dark:text-white shadow-xs'
                        : 'text-slate-500'
                    }`}
                  >
                    Abertos ({allTickets.filter((t) => t.status !== 'resolved' && t.status !== 'closed').length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setTicketFilter('resolved')}
                    className={`px-2.5 py-1 rounded-md font-medium transition ${
                      ticketFilter === 'resolved'
                        ? 'bg-white dark:bg-emerald-600 text-[#0A192F] dark:text-white shadow-xs'
                        : 'text-slate-500'
                    }`}
                  >
                    Fechados ({allTickets.filter((t) => t.status === 'resolved' || t.status === 'closed').length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setTicketFilter('all')}
                    className={`px-2.5 py-1 rounded-md font-medium transition ${
                      ticketFilter === 'all'
                        ? 'bg-white dark:bg-emerald-600 text-[#0A192F] dark:text-white shadow-xs'
                        : 'text-slate-500'
                    }`}
                  >
                    Todos
                  </button>
                </div>
              </div>

              <div className="space-y-2 max-h-[560px] overflow-y-auto pr-1">
                {filteredAdminTickets.length === 0 ? (
                  <p className="text-xs text-slate-500 py-8 text-center">Nenhum ticket nesta categoria.</p>
                ) : (
                  filteredAdminTickets.map((tkt) => {
                    const isSelected = currentSupportTicket?.id === tkt.id;
                    const isClosed = tkt.status === 'closed' || tkt.status === 'resolved';
                    return (
                      <button
                        key={tkt.id}
                        type="button"
                        onClick={() => setSelectedSupportTicketId(tkt.id)}
                        className={`w-full text-left p-3.5 rounded-xl border transition space-y-1.5 ${
                          isSelected
                            ? 'bg-emerald-500/10 border-emerald-500/40'
                            : 'bg-slate-50 dark:bg-[#07111F] border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-xs font-bold text-[#0A192F] dark:text-white line-clamp-1">
                            {tkt.subject}
                          </p>
                          <span
                            className={`text-[10px] font-semibold px-2 py-0.5 rounded shrink-0 ${
                              isClosed
                                ? 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            }`}
                          >
                            {statusLabelPt(tkt.status)}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 truncate">
                          {tkt.ownerName} · {tkt.userEmail || tkt.ownerEmail}
                        </p>
                        <div className="flex items-center justify-between text-[10px] text-slate-400">
                          <span className="capitalize">{tkt.category}</span>
                          <span>{formatDateTime(tkt.updatedAt || tkt.createdAt)}</span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            <div className="lg:col-span-7 rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 flex flex-col h-[640px] overflow-hidden">
              {!currentSupportTicket ? (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-500 space-y-2">
                  <MessageSquare className="w-8 h-8 text-slate-400" />
                  <p className="text-sm font-medium">Seleciona um ticket à esquerda para responder em tempo real.</p>
                </div>
              ) : (
                <>
                  <div className="p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07111F]/60 flex flex-wrap items-center justify-between gap-3 shrink-0">
                    <div className="min-w-0">
                      <h3 className="font-display text-sm font-bold text-[#0A192F] dark:text-white truncate">
                        {currentSupportTicket.subject}
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        {currentSupportTicket.ownerName} ({currentSupportTicket.userEmail || currentSupportTicket.ownerEmail}) · {statusLabelPt(currentSupportTicket.status)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {currentSupportTicket.status === 'closed' || currentSupportTicket.status === 'resolved' ? (
                        <button
                          type="button"
                          onClick={() => void adminUpdateTicket(currentSupportTicket.id, 'open', '')}
                          className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                        >
                          Reabrir ticket
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void adminUpdateTicket(currentSupportTicket.id, 'closed', '')}
                          className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                        >
                          Fechar ticket
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex-1 p-4 overflow-y-auto space-y-3 bg-slate-50/50 dark:bg-[#07111F]/30">
                    {supportChatMsgs.length > 0 ? (
                      supportChatMsgs.map((m) => {
                        const isAdm = m.sender === 'admin';
                        return (
                          <div
                            key={m.id}
                            className={`flex gap-2.5 max-w-[85%] ${isAdm ? 'ml-auto flex-row-reverse' : 'mr-auto'}`}
                          >
                            <div
                              className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-xs font-bold ${
                                isAdm
                                  ? 'bg-[#0A192F] text-emerald-400 border border-emerald-500/30'
                                  : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                              }`}
                            >
                              {isAdm ? <ShieldCheck className="w-3.5 h-3.5" /> : <User className="w-3.5 h-3.5" />}
                            </div>
                            <div className="space-y-1">
                              <div
                                className={`p-3 rounded-2xl text-xs leading-relaxed whitespace-pre-wrap ${
                                  isAdm
                                    ? 'bg-emerald-600 text-white rounded-tr-none'
                                    : 'bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 rounded-tl-none'
                                }`}
                              >
                                <p className="font-semibold text-[10px] opacity-75 mb-0.5">
                                  {isAdm ? 'Suporte Admin' : currentSupportTicket.ownerName}
                                </p>
                                <p>{m.text}</p>
                              </div>
                              {Boolean(m.timestamp) && (
                                <p className={`text-[9px] text-slate-400 px-1 ${isAdm ? 'text-right' : 'text-left'}`}>
                                  {formatDateTime(m.timestamp)}
                                </p>
                              )}
                            </div>
                          </div>
                        );
                      })
                    ) : (
                      <div className="space-y-2">
                        <div className="p-3 rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 text-xs">
                          <p className="font-semibold text-[10px] text-slate-400 mb-1">
                            {currentSupportTicket.ownerName}:
                          </p>
                          <p className="whitespace-pre-wrap">{currentSupportTicket.message}</p>
                        </div>
                        {currentSupportTicket.adminReply && (
                          <div className="p-3 rounded-xl bg-emerald-600 text-white text-xs ml-auto max-w-[85%]">
                            <p className="font-semibold text-[10px] opacity-75 mb-1">Suporte Admin:</p>
                            <p className="whitespace-pre-wrap">{currentSupportTicket.adminReply}</p>
                          </div>
                        )}
                      </div>
                    )}
                    <div ref={adminChatEndRef} />
                  </div>

                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!adminChatText.trim()) return;
                      setAdminSendingChat(true);
                      try {
                        await adminUpdateTicket(currentSupportTicket.id, 'open', adminChatText.trim());
                        setAdminChatText('');
                      } finally {
                        setAdminSendingChat(false);
                      }
                    }}
                    className="p-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A192F] shrink-0"
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={adminChatText}
                        onChange={(e) => setAdminChatText(e.target.value)}
                        placeholder="Escreve a resposta em tempo real como Suporte Admin..."
                        className="flex-1 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] text-xs focus:outline-none focus:ring-1 focus:ring-emerald-500"
                      />
                      <button
                        type="submit"
                        disabled={adminSendingChat || !adminChatText.trim()}
                        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition disabled:opacity-50 flex items-center gap-1.5 shrink-0"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>{adminSendingChat ? 'A enviar...' : 'Enviar'}</span>
                      </button>
                    </div>
                  </form>
                </>
              )}
            </div>
          </div>
        );
      })()}

      {/* STAFF MANAGEMENT (RBAC) */}
      {activeTab === 'staff' && (
        <div className="space-y-6">
          <div className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-lg font-semibold flex items-center gap-2">
                  <Users className="w-5 h-5 text-emerald-600" />
                  Gestão de Funcionários e Permissões (RBAC)
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  Controlo de acesso validado no servidor via regras de segurança Firestore. Nenhuma palavra-passe é guardada na base de dados.
                </p>
              </div>
              {isSuperAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setShowAddStaff((v) => !v);
                    setStaffFeedback(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0A192F] dark:bg-emerald-600 text-white text-xs font-semibold hover:opacity-90 transition"
                >
                  <Plus className="w-4 h-4" />
                  Adicionar funcionário
                </button>
              )}
            </div>

            {staffFeedback && (
              <div
                className={`rounded-lg p-3 text-xs border ${
                  staffFeedback.ok
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
                    : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-300'
                }`}
              >
                {staffFeedback.note}
              </div>
            )}

            {showAddStaff && isSuperAdmin && (
              <form
                onSubmit={(e) => void handleCreateStaff(e)}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] p-5 space-y-4"
              >
                <h3 className="font-display text-sm font-semibold">Novo membro da equipa</h3>
                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                  <div>
                    <label className="block text-slate-500 mb-1">Nome completo</label>
                    <input
                      required
                      type="text"
                      value={staffFullName}
                      onChange={(e) => setStaffFullName(e.target.value)}
                      placeholder="Ex.: Ana Silva"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0A192F]"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-1">Email corporativo</label>
                    <input
                      required
                      type="email"
                      value={staffEmail}
                      onChange={(e) => setStaffEmail(e.target.value)}
                      placeholder="ana@moneypay.ao"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0A192F]"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-1">Telefone</label>
                    <input
                      type="text"
                      value={staffPhone}
                      onChange={(e) => setStaffPhone(e.target.value)}
                      placeholder="+244 9xx xxx xxx"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0A192F]"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-1">Estado inicial</label>
                    <select
                      value={staffFormStatus}
                      onChange={(e) => setStaffFormStatus(e.target.value as StaffStatus)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0A192F]"
                    >
                      <option value="active">Ativo</option>
                      <option value="blocked">Bloqueado</option>
                    </select>
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block text-slate-500 mb-1">Cargo</label>
                    <select
                      value={staffFormRole}
                      onChange={(e) => {
                        const nextRole = e.target.value as StaffRole;
                        setStaffFormRole(nextRole);
                        const found = STAFF_ROLES.find((r) => r.id === nextRole);
                        if (found) setStaffFormPerms(found.defaultPermissions);
                      }}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0A192F]"
                    >
                      {STAFF_ROLES.filter((r) => r.id !== 'super_admin').map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                    <p className="text-[11px] text-slate-500 mt-1">
                      {STAFF_ROLES.find((r) => r.id === staffFormRole)?.description}
                    </p>
                  </div>
                  <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/20 p-3 flex flex-col justify-center">
                    <p className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                      Sessão do Super Admin protegida
                    </p>
                    <p className="text-[11px] text-emerald-700/90 dark:text-emerald-400/90 mt-0.5">
                      O funcionário é gravado diretamente em <span className="font-mono">staffMembers</span> sem criar conta Auth aqui. Quando entrar com este email, as permissões serão ativadas automaticamente.
                    </p>
                  </div>
                </div>

                <div>
                  <p className="text-xs font-semibold text-[#0A192F] dark:text-white mb-2">
                    Permissões granulares ({staffFormPerms.length}/{STAFF_PERMISSIONS.length})
                  </p>
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {STAFF_PERMISSIONS.map((perm) => (
                      <label
                        key={perm.id}
                        className="flex items-start gap-2 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A192F] cursor-pointer text-xs"
                      >
                        <input
                          type="checkbox"
                          checked={staffFormPerms.includes(perm.id)}
                          onChange={() => setStaffFormPerms((prev) => togglePerm(prev, perm.id))}
                          className="mt-0.5 accent-emerald-600"
                        />
                        <span>
                          <span className="font-semibold block">{perm.label}</span>
                          <span className="text-[11px] text-slate-500">{perm.description}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={staffSubmitting}
                    className="px-5 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {staffSubmitting ? 'A criar...' : 'Registar funcionário'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAddStaff(false)}
                    className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
                  >
                    Cancelar
                  </button>
                </div>
              </form>
            )}

            {/* Real-time staffMembers list */}
            <div className="space-y-2 pt-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-sm font-semibold text-[#0A192F] dark:text-white">
                  Membros registados (<span className="font-mono">{staffMembers.length}</span>)
                </h3>
                <span className="text-[11px] text-slate-500">Atualização em tempo real · staffMembers</span>
              </div>

              {staffMembersError && (
                <div className="rounded-lg p-3 text-xs border bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300">
                  {staffMembersError}
                </div>
              )}

              {staffMembers.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center rounded-lg border border-dashed border-slate-200 dark:border-slate-800">
                  Ainda não existem funcionários registados em <span className="font-mono">staffMembers</span>.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 px-4">
                  {staffMembers.map((member) => {
                    const isProtectedRoot = member.role === 'super_admin';
                    return (
                      <div key={member.id} className="py-4 flex flex-wrap items-start justify-between gap-3 text-xs">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-semibold text-[#0A192F] dark:text-white">
                              {member.name}
                            </p>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                member.active
                                  ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300'
                                  : 'bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300'
                              }`}
                            >
                              {member.active ? 'Ativo' : 'Inativo'}
                            </span>
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                              {roleLabelPt(member.role)}
                            </span>
                          </div>
                          <p className="text-slate-500 break-all">
                            {member.email} {member.phone ? `· ${member.phone}` : ''}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            Permissões: <span className="font-mono font-semibold">{member.permissions.length}</span>
                            {member.createdBy ? ` · Registado por ${member.createdBy}` : ''}
                          </p>
                        </div>

                        {isSuperAdmin && !isProtectedRoot && (
                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={togglingMemberId === member.id}
                              onClick={() => void handleToggleStaffMember(member)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-medium hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                            >
                              {member.active ? (
                                <>
                                  <Lock className="w-3 h-3 text-amber-600" /> Desativar
                                </>
                              ) : (
                                <>
                                  <Unlock className="w-3 h-3 text-emerald-600" /> Ativar
                                </>
                              )}
                            </button>

                            {confirmDeleteMemberId === member.id ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteStaffMember(member)}
                                  className="px-2.5 py-1.5 rounded-lg bg-red-600 text-white font-semibold"
                                >
                                  Confirmar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteMemberId(null)}
                                  className="px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700"
                                >
                                  Não
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteMemberId(member.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 dark:border-red-900 text-red-600 font-medium hover:bg-red-50 dark:hover:bg-red-950/30"
                              >
                                <Trash2 className="w-3 h-3" /> Remover
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Legacy staff List (only shown if legacy records exist) */}
            {staffList.length > 0 && (
              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2">
                <p className="text-[11px] font-semibold text-slate-500">Registos anteriores (staff)</p>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {staffList.map((member) => {
                  const isSelf = Boolean(user && (member.linkedUid === user.uid || member.email.toLowerCase() === (user.email || '').toLowerCase()));
                  const isProtectedRoot = member.role === 'super_admin' || Boolean(user && member.linkedUid === user.uid);
                  const isEditing = editingStaffId === member.id;
                  return (
                    <div key={member.id} className="py-4 space-y-3 text-xs">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-semibold text-[#0A192F] dark:text-white">
                              {member.fullName}
                            </p>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                member.status === 'active'
                                  ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300'
                                  : member.status === 'blocked'
                                  ? 'bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300'
                                  : 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
                              }`}
                            >
                              {member.status === 'active' ? 'Ativo' : member.status === 'blocked' ? 'Bloqueado' : 'Convidado'}
                            </span>
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                              {roleLabelPt(member.role)}
                            </span>
                          </div>
                          <p className="text-slate-500">
                            {member.email} {member.phone ? `· ${member.phone}` : ''}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            Permissões: <span className="font-mono font-semibold">{member.permissions?.length ?? 0}</span> ·{' '}
                            {member.linkedUid ? (
                              <span className="text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                                <UserCheck className="w-3 h-3" /> UID vinculado: <span className="font-mono">{member.linkedUid.slice(0, 10)}…</span>
                              </span>
                            ) : (
                              <span className="text-amber-600">UID ainda não vinculado</span>
                            )}
                          </p>
                        </div>

                        {isSuperAdmin && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => (isEditing ? setEditingStaffId(null) : startEditStaff(member))}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              {isEditing ? 'Fechar' : 'Editar permissões'}
                            </button>
                            {!isSelf && !isProtectedRoot && (
                              <button
                                type="button"
                                onClick={() =>
                                  void updateStaffMember(member.id, {
                                    status: member.status === 'active' ? 'blocked' : 'active',
                                  })
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                {member.status === 'active' ? (
                                  <>
                                    <Lock className="w-3 h-3 text-amber-600" /> Bloquear
                                  </>
                                ) : (
                                  <>
                                    <Unlock className="w-3 h-3 text-emerald-600" /> Ativar
                                  </>
                                )}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void sendStaffPasswordReset(member.email)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <KeyRound className="w-3 h-3" /> Reset password
                            </button>
                            {!isSelf && !isProtectedRoot && (
                              confirmDeleteStaffId === member.id ? (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      void deleteStaffMember(member.id);
                                      setConfirmDeleteStaffId(null);
                                    }}
                                    className="px-2.5 py-1.5 rounded-lg bg-red-600 text-white font-semibold"
                                  >
                                    Confirmar
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteStaffId(null)}
                                    className="px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700"
                                  >
                                    Não
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteStaffId(member.id)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 dark:border-red-900 text-red-600 font-medium hover:bg-red-50 dark:hover:bg-red-950/30"
                                >
                                  <Trash2 className="w-3 h-3" /> Remover
                                </button>
                              )
                            )}
                          </div>
                        )}
                      </div>

                      {/* Link UID row for invited members */}
                      {isSuperAdmin && !member.linkedUid && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <input
                            type="text"
                            value={linkUidDraft[member.id] ?? ''}
                            onChange={(e) => setLinkUidDraft({ ...linkUidDraft, [member.id]: e.target.value })}
                            placeholder="Colar UID Firebase Auth do funcionário..."
                            className="flex-1 min-w-[220px] px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-[11px]"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const val = (linkUidDraft[member.id] || '').trim();
                              if (val) {
                                void linkStaffUid(member.id, val);
                                setLinkUidDraft({ ...linkUidDraft, [member.id]: '' });
                              }
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0A192F] dark:bg-emerald-600 text-white font-semibold"
                          >
                            <Check className="w-3.5 h-3.5" /> Vincular UID
                          </button>
                        </div>
                      )}

                      {/* Inline permissions editor */}
                      {isEditing && isSuperAdmin && (
                        <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] p-4 space-y-3">
                          <div className="grid sm:grid-cols-3 gap-3">
                            <div>
                              <label className="block text-slate-500 mb-1">Nome</label>
                              <input
                                type="text"
                                value={editStaffName}
                                onChange={(e) => setEditStaffName(e.target.value)}
                                className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0A192F]"
                              />
                            </div>
                            <div>
                              <label className="block text-slate-500 mb-1">Telefone</label>
                              <input
                                type="text"
                                value={editStaffPhone}
                                onChange={(e) => setEditStaffPhone(e.target.value)}
                                className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0A192F]"
                              />
                            </div>
                            <div>
                              <label className="block text-slate-500 mb-1">Cargo</label>
                              <select
                                value={editStaffRole}
                                onChange={(e) => {
                                  const nextRole = e.target.value as StaffRole;
                                  setEditStaffRole(nextRole);
                                  const found = STAFF_ROLES.find((r) => r.id === nextRole);
                                  if (found) setEditStaffPerms(found.defaultPermissions);
                                }}
                                className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0A192F]"
                              >
                                {STAFF_ROLES.filter((r) => r.id !== 'super_admin').map((r) => (
                                  <option key={r.id} value={r.id}>
                                    {r.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
                            {STAFF_PERMISSIONS.map((perm) => (
                              <label
                                key={perm.id}
                                className="flex items-start gap-2 p-2 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A192F] cursor-pointer"
                              >
                                <input
                                  type="checkbox"
                                  checked={editStaffPerms.includes(perm.id)}
                                  onChange={() => setEditStaffPerms((prev) => togglePerm(prev, perm.id))}
                                  className="mt-0.5 accent-emerald-600"
                                />
                                <span>
                                  <span className="font-semibold block">{perm.label}</span>
                                </span>
                              </label>
                            ))}
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void saveEditStaff(member)}
                              className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold"
                            >
                              Guardar alterações
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingStaffId(null)}
                              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700"
                            >
                              Cancelar
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
                </div>
              </div>
            )}
          </div>

          <div className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6">
            <h3 className="font-display text-base font-semibold mb-3">Atividade recente da equipa</h3>
            {staffAuditLogs.length === 0 ? (
              <p className="text-xs text-slate-500">Sem registos recentes relacionados com funcionários ou permissões.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto text-xs">
                {staffAuditLogs.map((log) => (
                  <div key={log.id} className="py-2.5">
                    <p className="font-mono font-semibold text-[#0A192F] dark:text-white">{log.action}</p>
                    <p className="text-slate-500">{log.details}</p>
                    <p className="text-slate-400">{log.actorEmail} · {formatDateTime(log.createdAt)}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* P2P DISPUTES & ESCROW RESOLUTION */}
      {activeTab === 'p2p_disputes' && (() => {
        const filteredOrders = p2pAdminFilter === 'disputed'
          ? allP2POrders.filter((o) => o.status === 'DISPUTED')
          : allP2POrders;
        const activeDisputeOrder =
          filteredOrders.find((o) => o.id === selectedDisputeOrderId) || filteredOrders[0] || null;

        return (
          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="w-5 h-5 text-purple-500" />
                  <h2 className="font-display text-base font-bold text-[#0A192F] dark:text-white">
                    Disputas P2P ({disputedP2PCount})
                  </h2>
                </div>
                <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-[#07111F] text-xs">
                  <button
                    type="button"
                    onClick={() => setP2pAdminFilter('disputed')}
                    className={`px-2.5 py-1 rounded-md font-medium transition ${
                      p2pAdminFilter === 'disputed'
                        ? 'bg-white dark:bg-purple-600 text-[#0A192F] dark:text-white shadow-xs'
                        : 'text-slate-500'
                    }`}
                  >
                    Em Disputa ({disputedP2PCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setP2pAdminFilter('all')}
                    className={`px-2.5 py-1 rounded-md font-medium transition ${
                      p2pAdminFilter === 'all'
                        ? 'bg-white dark:bg-emerald-600 text-[#0A192F] dark:text-white shadow-xs'
                        : 'text-slate-500'
                    }`}
                  >
                    Todas ({allP2POrders.length})
                  </button>
                </div>
              </div>

              <div className="space-y-2 max-h-[560px] overflow-y-auto pr-1">
                {filteredOrders.length === 0 ? (
                  <p className="text-xs text-slate-500 py-8 text-center">
                    Nenhuma ordem P2P nesta categoria.
                  </p>
                ) : (
                  filteredOrders.map((ord) => {
                    const isSelected = activeDisputeOrder?.id === ord.id;
                    return (
                      <button
                        key={ord.id}
                        type="button"
                        onClick={() => setSelectedDisputeOrderId(ord.id)}
                        className={`w-full text-left p-3.5 rounded-xl border transition space-y-1.5 ${
                          isSelected
                            ? 'bg-purple-500/10 border-purple-500/40'
                            : 'bg-slate-50 dark:bg-[#07111F] border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-bold text-[#0A192F] dark:text-white">
                            {ord.cryptoAmount} {ord.asset} · {ord.fiatAmount.toLocaleString('pt-PT')} {ord.fiatCurrency}
                          </span>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                              ord.status === 'DISPUTED'
                                ? 'bg-purple-500/15 text-purple-600 dark:text-purple-300'
                                : ord.status === 'RELEASED'
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {statusLabelPt(ord.status)}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 truncate">
                          Comprador: {ord.buyerName} · Vendedor: {ord.sellerName}
                        </p>
                        <p className="text-[10px] text-slate-400">
                          {ord.paymentMethod.code} · {formatDateTime(ord.createdAt)}
                        </p>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            <div className="lg:col-span-7 rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-5 flex flex-col gap-4">
              {!activeDisputeOrder ? (
                <div className="flex-1 flex flex-col items-center justify-center py-16 text-center text-slate-500">
                  <ShieldCheck className="w-8 h-8 text-slate-400 mb-2" />
                  <p className="text-sm font-medium">Sem disputas P2P selecionadas.</p>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
                    <div>
                      <p className="font-mono text-xs text-slate-400">Ordem #{activeDisputeOrder.id}</p>
                      <h3 className="font-display text-base font-bold text-[#0A192F] dark:text-white">
                        {activeDisputeOrder.cryptoAmount} {activeDisputeOrder.asset} ↔{' '}
                        {activeDisputeOrder.fiatAmount.toLocaleString('pt-PT')} {activeDisputeOrder.fiatCurrency}
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Comprador: <strong>{activeDisputeOrder.buyerName}</strong> · Vendedor:{' '}
                        <strong>{activeDisputeOrder.sellerName}</strong>
                      </p>
                    </div>
                    <span className="px-2.5 py-1 rounded-md text-xs font-bold bg-purple-500/15 text-purple-600 dark:text-purple-300">
                      {statusLabelPt(activeDisputeOrder.status)}
                    </span>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3 text-xs bg-slate-50 dark:bg-[#07111F] p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
                    <div>
                      <span className="text-slate-400 block">Método &amp; Dados</span>
                      <span className="font-semibold">{activeDisputeOrder.paymentDetails}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Ref. Comprovativo / Motivo Disputa</span>
                      <span className="font-semibold">
                        {activeDisputeOrder.paymentProofRef ? `Ref: ${activeDisputeOrder.paymentProofRef} · ` : ''}
                        {activeDisputeOrder.disputeReason || 'Sem motivo detalhado'}
                      </span>
                    </div>
                  </div>

                  {/* Real-time chat log of this order */}
                  <div className="flex-1 min-h-[220px] max-h-[280px] overflow-y-auto p-3 rounded-xl bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                    {disputeMessages.length === 0 ? (
                      <p className="text-slate-400 text-center py-6">
                        Clique na ordem à esquerda para carregar o histórico de chat em tempo real.
                      </p>
                    ) : (
                      disputeMessages.map((m) => (
                        <div key={m.id} className="p-2.5 rounded-lg bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800">
                          <div className="flex items-center justify-between text-[10px] text-slate-400 mb-0.5">
                            <span className="font-bold text-slate-700 dark:text-slate-200">{m.senderName}</span>
                            <span>{formatDateTime(m.createdAt)}</span>
                          </div>
                          <p className="text-slate-700 dark:text-slate-300">{m.text}</p>
                        </div>
                      ))
                    )}
                  </div>

                  {activeDisputeOrder.status === 'DISPUTED' && (
                    <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                          Nota / Justificação da Decisão Administrativa
                        </label>
                        <input
                          type="text"
                          value={disputeReasonDraft[activeDisputeOrder.id] ?? ''}
                          onChange={(e) =>
                            setDisputeReasonDraft((prev) => ({
                              ...prev,
                              [activeDisputeOrder.id]: e.target.value,
                            }))
                          }
                          placeholder="Ex.: Comprovativo bancário validado pelo suporte"
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] text-xs"
                        />
                      </div>

                      <div className="flex flex-wrap gap-3">
                        <button
                          type="button"
                          disabled={resolvingDisputeId === activeDisputeOrder.id}
                          onClick={async () => {
                            setResolvingDisputeId(activeDisputeOrder.id);
                            try {
                              await resolveP2PDispute(
                                activeDisputeOrder.id,
                                'release_to_buyer',
                                disputeReasonDraft[activeDisputeOrder.id] || 'Pagamento comprovado — libertado ao comprador.',
                              );
                            } finally {
                              setResolvingDisputeId(null);
                            }
                          }}
                          className="flex-1 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold disabled:opacity-50 transition"
                        >
                          Liberar Cripto ao Comprador
                        </button>
                        <button
                          type="button"
                          disabled={resolvingDisputeId === activeDisputeOrder.id}
                          onClick={async () => {
                            setResolvingDisputeId(activeDisputeOrder.id);
                            try {
                              await resolveP2PDispute(
                                activeDisputeOrder.id,
                                'refund_to_seller',
                                disputeReasonDraft[activeDisputeOrder.id] || 'Pagamento não confirmado — devolvido ao vendedor.',
                              );
                            } finally {
                              setResolvingDisputeId(null);
                            }
                          }}
                          className="flex-1 py-2.5 px-4 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold disabled:opacity-50 transition"
                        >
                          Devolver Cripto ao Vendedor
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        );
      })()}

      {/* LIFESTYLE ORDERS (GIFT CARDS & ESIM DELIVERY) */}
      {activeTab === 'lifestyle_orders' && (() => {
        const filteredLifestyle = lifestyleAdminFilter === 'processing'
          ? allLifestyleOrders.filter((o) => o.status === 'PROCESSING')
          : allLifestyleOrders;

        return (
          <div className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold flex items-center gap-2 text-[#0A192F] dark:text-white">
                  <Gift className="w-5 h-5 text-emerald-600" />
                  <span>Pedidos Loja Lifestyle ({allLifestyleOrders.length})</span>
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Cole o código do Gift Card ou link/LPA de ativação do eSIM e marque como entregue (DELIVERED).
                </p>
              </div>

              <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-[#07111F] text-xs">
                <button
                  type="button"
                  onClick={() => setLifestyleAdminFilter('processing')}
                  className={`px-3 py-1.5 rounded-md font-medium transition ${
                    lifestyleAdminFilter === 'processing'
                      ? 'bg-white dark:bg-amber-600 text-[#0A192F] dark:text-white shadow-xs'
                      : 'text-slate-500'
                  }`}
                >
                  A Processar ({pendingLifestyleCount})
                </button>
                <button
                  type="button"
                  onClick={() => setLifestyleAdminFilter('all')}
                  className={`px-3 py-1.5 rounded-md font-medium transition ${
                    lifestyleAdminFilter === 'all'
                      ? 'bg-white dark:bg-emerald-600 text-[#0A192F] dark:text-white shadow-xs'
                      : 'text-slate-500'
                  }`}
                >
                  Todos ({allLifestyleOrders.length})
                </button>
              </div>
            </div>

            {filteredLifestyle.length === 0 ? (
              <p className="text-xs text-slate-500 py-10 text-center">
                Nenhum pedido Lifestyle encontrado neste filtro.
              </p>
            ) : (
              <div className="space-y-4">
                {filteredLifestyle.map((ord) => {
                  const isDelivered = ord.status === 'DELIVERED';
                  return (
                    <div
                      key={ord.id}
                      className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07111F] space-y-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-sm text-[#0A192F] dark:text-white">
                              {ord.itemTitle} — {ord.tierLabel}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                                isDelivered
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                              }`}
                            >
                              {statusLabelPt(ord.status)}
                            </span>
                          </div>
                          <p className="text-slate-500 mt-0.5">
                            Cliente: <strong>{ord.ownerName}</strong> ({ord.ownerEmail}) · Região: {ord.region} ·{' '}
                            {formatDateTime(ord.createdAt)}
                          </p>
                        </div>
                        <div className="text-right font-mono">
                          <span className="font-bold text-sm text-[#0A192F] dark:text-white">
                            {ord.priceAmount.toLocaleString('pt-PT')} {ord.currency}
                          </span>
                          <span className="block text-[11px] text-slate-400">
                            Ref. ${ord.usdEquivalent.toFixed(2)} USD
                          </span>
                        </div>
                      </div>

                      {isDelivered ? (
                        <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/25 space-y-1">
                          <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                            Entregue por {ord.deliveredBy || 'Admin'}
                          </p>
                          <p className="font-mono font-bold text-slate-900 dark:text-white break-all">
                            {ord.deliveryCode}
                          </p>
                          {ord.deliveryNotes && <p className="text-slate-600 dark:text-slate-300">{ord.deliveryNotes}</p>}
                        </div>
                      ) : (
                        <div className="grid sm:grid-cols-12 gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                          <input
                            type="text"
                            value={lifestyleCodeDraft[ord.id] ?? ''}
                            onChange={(e) =>
                              setLifestyleCodeDraft((prev) => ({ ...prev, [ord.id]: e.target.value }))
                            }
                            placeholder={
                              ord.category === 'gift_card'
                                ? 'Cole o código do Voucher / Gift Card...'
                                : 'Cole o código LPA / Link QR do eSIM...'
                            }
                            className="sm:col-span-5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0A192F] font-mono"
                          />
                          <input
                            type="text"
                            value={lifestyleNotesDraft[ord.id] ?? ''}
                            onChange={(e) =>
                              setLifestyleNotesDraft((prev) => ({ ...prev, [ord.id]: e.target.value }))
                            }
                            placeholder="Instruções de ativação (opcional)"
                            className="sm:col-span-4 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0A192F]"
                          />
                          <button
                            type="button"
                            disabled={deliveringOrderId === ord.id || !(lifestyleCodeDraft[ord.id] || '').trim()}
                            onClick={async () => {
                              setDeliveringOrderId(ord.id);
                              try {
                                await adminDeliverLifestyleOrder(
                                  ord.id,
                                  lifestyleCodeDraft[ord.id] || '',
                                  lifestyleNotesDraft[ord.id] || '',
                                );
                              } finally {
                                setDeliveringOrderId(null);
                              }
                            }}
                            className="sm:col-span-3 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold disabled:opacity-50 transition"
                          >
                            {deliveringOrderId === ord.id ? 'A entregar...' : 'Entregar Pedido'}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}

      {/* PLATFORM SETTINGS: WALLETS, BANKS, FEES & EARN */}
      {activeTab === 'platform_settings' && (
        <div className="space-y-6">
          {/* TOP CARD: Quarentena Automática de Cartão (Anti-Fraude Visa/Mastercard) */}
          <div className="rounded-2xl border-2 border-amber-400/70 dark:border-amber-600/60 bg-amber-50/60 dark:bg-amber-950/25 p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                  <ShieldAlert className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-display text-lg font-bold text-[#0A192F] dark:text-white">
                    Quarentena Automática de Cartão (Anti-Fraude Visa/Mastercard)
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                    Depósitos aprovados via Visa/Mastercard iguais ou superiores ao limite mínimo ficam temporariamente em{' '}
                    <code className="font-mono">lockedBalances</code> (&ldquo;Em análise de segurança (Cartão)&rdquo;). Gravado em{' '}
                    <code className="font-mono">platformSettings/fees</code> com <code className="font-mono">setDoc(..., merge: true)</code>.
                  </p>
                </div>
              </div>
              <span
                className={`px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider border ${
                  feesForm.cardQuarantineEnabled !== false
                    ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800'
                    : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                }`}
              >
                {feesForm.cardQuarantineEnabled !== false ? 'Quarentena Ativa' : 'Quarentena Desativada'}
              </span>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end pt-2 border-t border-amber-200/80 dark:border-amber-800/50">
              {/* Toggle Ativar / Desativar */}
              <div className="space-y-1.5">
                <span className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                  Estado da Regra
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={feesForm.cardQuarantineEnabled !== false}
                  onClick={() =>
                    setFeesForm({
                      ...feesForm,
                      cardQuarantineEnabled: feesForm.cardQuarantineEnabled === false,
                    })
                  }
                  className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-xs font-bold transition ${
                    feesForm.cardQuarantineEnabled !== false
                      ? 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-500'
                      : 'bg-white dark:bg-[#0A192F] text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <span>
                    {feesForm.cardQuarantineEnabled !== false ? 'Ativada' : 'Desativada'}
                  </span>
                  <span
                    className={`relative inline-flex h-5 w-9 items-center rounded-full transition ${
                      feesForm.cardQuarantineEnabled !== false ? 'bg-white/30' : 'bg-slate-300 dark:bg-slate-600'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${
                        feesForm.cardQuarantineEnabled !== false ? 'translate-x-4.5' : 'translate-x-1'
                      }`}
                    />
                  </span>
                </button>
              </div>

              {/* Valor Mínimo em USD */}
              <div className="space-y-1.5">
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                  Valor Mínimo em USD
                </label>
                <input
                  type="number"
                  step="1"
                  min="0"
                  value={feesForm.cardQuarantineThresholdUsd ?? 50}
                  onChange={(e) =>
                    setFeesForm({
                      ...feesForm,
                      cardQuarantineThresholdUsd: Number(e.target.value),
                    })
                  }
                  className="w-full px-3 py-2.5 rounded-xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-[#07111F] font-mono text-sm font-semibold"
                />
              </div>

              {/* Horas de Bloqueio */}
              <div className="space-y-1.5">
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                  Horas de Bloqueio
                </label>
                <input
                  type="number"
                  step="1"
                  min="1"
                  value={feesForm.cardQuarantineHours ?? 24}
                  onChange={(e) =>
                    setFeesForm({
                      ...feesForm,
                      cardQuarantineHours: Number(e.target.value),
                    })
                  }
                  className="w-full px-3 py-2.5 rounded-xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-[#07111F] font-mono text-sm font-semibold"
                />
              </div>

              {/* Save button */}
              <button
                type="button"
                disabled={savingQuarantine}
                onClick={() => void handleSaveQuarantine()}
                className="w-full py-2.5 px-4 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold disabled:opacity-50 transition"
              >
                {savingQuarantine ? 'A guardar...' : 'Guardar Quarentena'}
              </button>
            </div>

            {quarantineFeedback && (
              <div
                className={`p-3 rounded-xl text-xs border font-medium ${
                  quarantineFeedback.ok
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
                    : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
                }`}
              >
                {quarantineFeedback.note}
              </div>
            )}
          </div>

          <div className="grid lg:grid-cols-12 gap-6 items-start">
          {/* Wallets / Checkout / Banks Config (platformSettings/wallets) */}
          <form
            onSubmit={(e) => void handleSavePlatformWallets(e)}
            className="lg:col-span-7 rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6 space-y-5"
          >
            <div>
              <h2 className="font-display text-lg font-bold flex items-center gap-2 text-[#0A192F] dark:text-white">
                <Wallet className="w-5 h-5 text-emerald-600" />
                <span>Carteiras, Bancos & Checkout</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Gravado em <code className="font-mono">platformSettings/wallets</code>. Todos os campos são opcionais — apenas os dados preenchidos aparecem aos clientes na tela de Depósito.
              </p>
            </div>

            {/* 1. Checkout Cartão / PayPal */}
            <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Checkout Cartão Visa / Mastercard / PayPal
              </h3>
              <div className="space-y-3">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">
                    Link de Checkout Externo (visaCheckoutUrl — PayPal.Me / Stripe / Checkout)
                  </label>
                  <input
                    type="url"
                    value={walletsForm.visaCheckoutUrl || ''}
                    onChange={(e) => setWalletsForm({ ...walletsForm, visaCheckoutUrl: e.target.value })}
                    placeholder="https://paypal.me/... ou https://buy.stripe.com/..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">
                    Instruções ao cliente (visaInstructions — opcional)
                  </label>
                  <textarea
                    rows={2}
                    value={walletsForm.visaInstructions || ''}
                    onChange={(e) => setWalletsForm({ ...walletsForm, visaInstructions: e.target.value })}
                    placeholder="Ex.: Indique o seu e-mail registado na MONEY PAY na descrição do pagamento e anexe o recibo."
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] text-xs"
                  />
                </div>
              </div>
            </div>

            {/* 2. Conta Bancária Europa (SEPA / Malta) */}
            <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-slate-800">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Conta Bancária Europa (SEPA / Malta)
              </h3>
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Banco / País (euBankName)</label>
                  <input
                    type="text"
                    value={walletsForm.euBankName ?? walletsForm.bankNameEur ?? ''}
                    onChange={(e) =>
                      setWalletsForm({ ...walletsForm, euBankName: e.target.value, bankNameEur: e.target.value })
                    }
                    placeholder="Ex: RedotPay / Malta"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Titular (euAccountHolder)</label>
                  <input
                    type="text"
                    value={walletsForm.euAccountHolder ?? walletsForm.accountHolderEur ?? ''}
                    onChange={(e) =>
                      setWalletsForm({ ...walletsForm, euAccountHolder: e.target.value, accountHolderEur: e.target.value })
                    }
                    placeholder="Nome completo do titular"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">IBAN SEPA / Malta (euIban)</label>
                  <input
                    type="text"
                    value={walletsForm.euIban ?? walletsForm.ibanEur ?? ''}
                    onChange={(e) =>
                      setWalletsForm({ ...walletsForm, euIban: e.target.value, ibanEur: e.target.value })
                    }
                    placeholder="MT... / PT50..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">BIC / SWIFT (euBicSwift)</label>
                  <input
                    type="text"
                    value={walletsForm.euBicSwift ?? walletsForm.bicEur ?? ''}
                    onChange={(e) =>
                      setWalletsForm({ ...walletsForm, euBicSwift: e.target.value, bicEur: e.target.value })
                    }
                    placeholder="Ex: REVOLT21 / ..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] font-mono text-xs"
                  />
                </div>
              </div>
            </div>

            {/* 3. Conta Bancária Angola (AOA) */}
            <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-slate-800">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Conta Bancária Angola (AOA)
              </h3>
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Banco AOA (opcional)</label>
                  <input
                    type="text"
                    value={walletsForm.bankNameAoa || ''}
                    onChange={(e) => setWalletsForm({ ...walletsForm, bankNameAoa: e.target.value })}
                    placeholder="Ex: BAI / BFA / Atlântico"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Titular (aoAccountHolder)</label>
                  <input
                    type="text"
                    value={walletsForm.aoAccountHolder ?? walletsForm.accountHolderAoa ?? ''}
                    onChange={(e) =>
                      setWalletsForm({ ...walletsForm, aoAccountHolder: e.target.value, accountHolderAoa: e.target.value })
                    }
                    placeholder="Nome do titular"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">IBAN Angola (aoIban)</label>
                  <input
                    type="text"
                    value={walletsForm.aoIban ?? walletsForm.ibanAoa ?? ''}
                    onChange={(e) =>
                      setWalletsForm({ ...walletsForm, aoIban: e.target.value, ibanAoa: e.target.value })
                    }
                    placeholder="AO06 ..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Multicaixa Express (aoMulticaixaExpress)</label>
                  <input
                    type="text"
                    value={walletsForm.aoMulticaixaExpress ?? walletsForm.multicaixaExpress ?? ''}
                    onChange={(e) =>
                      setWalletsForm({
                        ...walletsForm,
                        aoMulticaixaExpress: e.target.value,
                        multicaixaExpress: e.target.value,
                      })
                    }
                    placeholder="9XX XXX XXX"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] font-mono text-xs"
                  />
                </div>
              </div>
            </div>

            {/* 4. Endereços Cripto Tesouraria */}
            <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-slate-800">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Endereços Cripto Tesouraria
              </h3>
              <div className="space-y-2.5">
                {(
                  [
                    { key: 'TRC20', field: 'trc20Address', label: 'TRC20 — Tron (trc20Address)', ph: 'T...' },
                    { key: 'BEP20', field: 'bep20Address', label: 'BEP20 — BNB Smart Chain (bep20Address)', ph: '0x...' },
                    { key: 'ERC20', field: 'erc20Address', label: 'ERC20 — Ethereum (erc20Address)', ph: '0x...' },
                    { key: 'Solana', field: 'solanaAddress', label: 'Solana — SPL (solanaAddress)', ph: 'Base58...' },
                  ] as const
                ).map((item) => {
                  const val =
                    (walletsForm[item.field] as string | undefined) ??
                    walletsForm.cryptoAddresses?.[item.key] ??
                    '';
                  return (
                    <div key={item.key}>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">
                        {item.label}
                      </label>
                      <input
                        type="text"
                        value={val}
                        onChange={(e) =>
                          setWalletsForm({
                            ...walletsForm,
                            [item.field]: e.target.value,
                            cryptoAddresses: {
                              ...walletsForm.cryptoAddresses,
                              [item.key]: e.target.value,
                            },
                          })
                        }
                        placeholder={item.ph}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] font-mono text-xs"
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            <button
              type="submit"
              disabled={savingWallets}
              className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold disabled:opacity-50 transition"
            >
              {savingWallets ? 'A guardar...' : 'Guardar Carteiras, Bancos & Checkout'}
            </button>
          </form>

          {/* Right column: Withdrawal Fees (platformSettings/fees) + Earn/Credit (platformSettings/earn) */}
          <div className="lg:col-span-5 space-y-6">
            <form
              onSubmit={(e) => void handleSavePlatformFees(e)}
              className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6 space-y-4"
            >
              <div>
                <h2 className="font-display text-lg font-bold flex items-center gap-2 text-[#0A192F] dark:text-white">
                  <ShieldCheck className="w-5 h-5 text-emerald-600" />
                  <span>Taxas de Saque (Lucro Admin)</span>
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Gravado em <code className="font-mono">platformSettings/fees</code> e aplicado imediatamente nos levantamentos Cripto (USDT/USDC) e Fiat (SEPA).
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">TRC20 (withdrawFeeTrc20)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={feesForm.withdrawFeeTrc20}
                    onChange={(e) => setFeesForm({ ...feesForm, withdrawFeeTrc20: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">BEP20 (withdrawFeeBep20)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={feesForm.withdrawFeeBep20}
                    onChange={(e) => setFeesForm({ ...feesForm, withdrawFeeBep20: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">ERC20 (withdrawFeeErc20)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={feesForm.withdrawFeeErc20}
                    onChange={(e) => setFeesForm({ ...feesForm, withdrawFeeErc20: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Solana (withdrawFeeSolana)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={feesForm.withdrawFeeSolana}
                    onChange={(e) => setFeesForm({ ...feesForm, withdrawFeeSolana: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] font-mono text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Taxa Saque Fiat % (withdrawFeeFiatPercent)
                </label>
                <input
                  type="number"
                  step="0.05"
                  min="0"
                  max="25"
                  value={feesForm.withdrawFeeFiatPercent}
                  onChange={(e) => setFeesForm({ ...feesForm, withdrawFeeFiatPercent: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] font-mono text-xs"
                />
              </div>

              <button
                type="submit"
                disabled={savingFees}
                className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold disabled:opacity-50 transition"
              >
                {savingFees ? 'A guardar...' : 'Guardar Taxas de Saque'}
              </button>
            </form>

            {/* Simple Earn & Credit Config (platformSettings/earn) */}
            <form
              onSubmit={(e) => void handleSavePlatformEarn(e)}
              className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6 space-y-5"
            >
            <div>
              <h2 className="font-display text-lg font-bold flex items-center gap-2 text-[#0A192F] dark:text-white">
                <Landmark className="w-5 h-5 text-emerald-600" />
                <span>Taxas Simple Earn & Crédito Cripto</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Gravado em <code className="font-mono">platformSettings/earn</code> para subscrições Earn e empréstimos colateralizados.
              </p>
            </div>

            <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Rendimento APY (%)
              </h3>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">USDT Flexível (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={earnForm.usdtFlexibleApy}
                    onChange={(e) => setEarnForm({ ...earnForm, usdtFlexibleApy: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">USDT 30 Dias (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={earnForm.usdtLocked30dApy}
                    onChange={(e) => setEarnForm({ ...earnForm, usdtLocked30dApy: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">USDC Flexível (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={earnForm.usdcFlexibleApy}
                    onChange={(e) => setEarnForm({ ...earnForm, usdcFlexibleApy: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">USDC 30 Dias (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={earnForm.usdcLocked30dApy}
                    onChange={(e) => setEarnForm({ ...earnForm, usdcLocked30dApy: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] font-mono text-xs"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Subscrição Mínima (USDT/USDC)</label>
                <input
                  type="number"
                  step="1"
                  min="1"
                  value={earnForm.minSubscribeAmount}
                  onChange={(e) => setEarnForm({ ...earnForm, minSubscribeAmount: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] font-mono text-xs"
                />
              </div>
            </div>

            <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-slate-800">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Parâmetros Crédito Cripto (BTC / ETH)
              </h3>
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">LTV Mín. (%)</label>
                  <input
                    type="number"
                    step="1"
                    min="10"
                    max="90"
                    value={earnForm.loanMinLtvPct}
                    onChange={(e) => setEarnForm({ ...earnForm, loanMinLtvPct: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">LTV Máx. (%)</label>
                  <input
                    type="number"
                    step="1"
                    min="10"
                    max="90"
                    value={earnForm.loanMaxLtvPct}
                    onChange={(e) => setEarnForm({ ...earnForm, loanMaxLtvPct: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Juro APR (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={earnForm.loanInterestAprPct}
                    onChange={(e) => setEarnForm({ ...earnForm, loanInterestAprPct: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] font-mono text-xs"
                  />
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={savingEarn}
              className="w-full py-2.5 rounded-xl bg-[#0A192F] dark:bg-emerald-600 text-white text-xs font-bold disabled:opacity-50 transition"
            >
              {savingEarn ? 'A guardar...' : 'Guardar Taxas Earn & Crédito'}
            </button>
          </form>
          </div>
          </div>
        </div>
      )}

      {/* Modal: Segurança & Anti-Fraude (Congelar Conta & Bloquear/Libertar Saldo) */}
      {(() => {
        const modalUser = fraudExpandedUid
          ? allUsers.find((item) => item.uid === fraudExpandedUid) ?? null
          : null;
        if (!modalUser) return null;

        const lockedEntries = Object.entries(modalUser.lockedBalances || {}).filter(
          ([, val]) => Number(val) > 0,
        );
        const quarEntries = Object.entries(modalUser.cardQuarantineAmounts || {}).filter(
          ([, val]) => Number(val) > 0,
        );
        const selCurr = fraudCurrencyDraft[modalUser.uid] || 'USD';
        const selAvail = getWalletBalance(modalUser, selCurr);
        const selLocked = Number(modalUser.lockedBalances?.[selCurr] ?? 0);
        const fb = fraudFeedback[modalUser.uid];

        return (
          <div
            className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => {
              setFraudSeizureConfirm(false);
              setFraudExpandedUid(null);
            }}
          >
            <div
              className="w-full max-w-2xl rounded-2xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div className="flex items-start justify-between gap-3 px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07111F]">
                <div className="flex items-start gap-3">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      modalUser.accountFrozen
                        ? 'bg-red-100 dark:bg-red-950 text-red-600 dark:text-red-400'
                        : 'bg-amber-100 dark:bg-amber-950 text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    <ShieldAlert className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-display text-base font-bold text-[#0A192F] dark:text-white">
                      Segurança &amp; Anti-Fraude
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      {modalUser.fullName}{' '}
                      <span className="text-slate-400">({modalUser.email})</span>
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                      {modalUser.accountFrozen ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900">
                          CONTA CONGELADA{modalUser.freezeReason ? `: ${modalUser.freezeReason}` : ''}
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900">
                          Conta Ativa
                        </span>
                      )}
                      {lockedEntries.length > 0 && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300">
                          Bloqueado: {lockedEntries.map(([c, v]) => `${Number(v).toFixed(c === 'BTC' ? 6 : 2)} ${c}`).join(' · ')}
                        </span>
                      )}
                      {quarEntries.length > 0 && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                          Em análise de segurança (Cartão)
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setFraudSeizureConfirm(false);
                    setFraudExpandedUid(null);
                  }}
                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 transition"
                  aria-label="Fechar"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
                {fb && (
                  <div
                    className={`p-3 rounded-xl text-xs border font-medium ${
                      fb.ok
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
                        : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
                    }`}
                  >
                    {fb.note}
                  </div>
                )}

                {/* a) Congelar / Descongelar Conta */}
                <div className="space-y-2.5">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                    1. Congelar / Descongelar Conta
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Quando congelada, o cliente fica impedido de efetuar levantamentos, envios MONEY PAY Pay, ordens P2P ou gastos no cartão.
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={freezeReasonDraft[modalUser.uid] ?? modalUser.freezeReason ?? ''}
                      onChange={(e) =>
                        setFreezeReasonDraft({ ...freezeReasonDraft, [modalUser.uid]: e.target.value })
                      }
                      placeholder="Motivo do congelamento (obrigatório ao congelar)..."
                      className="flex-1 min-w-[220px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] text-xs"
                    />
                    <button
                      type="button"
                      disabled={fraudBusyUid === modalUser.uid}
                      onClick={async () => {
                        setFraudBusyUid(modalUser.uid);
                        try {
                          const res = await adminToggleAccountFreeze(
                            modalUser.uid,
                            !modalUser.accountFrozen,
                            freezeReasonDraft[modalUser.uid] ?? modalUser.freezeReason ?? '',
                          );
                          setFraudFeedback({ ...fraudFeedback, [modalUser.uid]: res });
                        } finally {
                          setFraudBusyUid(null);
                        }
                      }}
                      className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold text-white transition disabled:opacity-50 ${
                        modalUser.accountFrozen
                          ? 'bg-emerald-600 hover:bg-emerald-500'
                          : 'bg-red-600 hover:bg-red-500'
                      }`}
                    >
                      {modalUser.accountFrozen ? (
                        <>
                          <Unlock className="w-3.5 h-3.5" /> Descongelar Conta
                        </>
                      ) : (
                        <>
                          <Lock className="w-3.5 h-3.5" /> Congelar Conta
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* b) Bloquear / Libertar Saldo por Fraude */}
                <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                      2. Bloquear / Libertar Saldo (runTransaction + ledgerEntries)
                    </p>
                    <span className="font-mono text-[11px] text-slate-500">
                      Disp: <strong>{selAvail.toFixed(selCurr === 'BTC' ? 8 : 2)} {selCurr}</strong> · Bloq: <strong>{selLocked.toFixed(selCurr === 'BTC' ? 8 : 2)} {selCurr}</strong>
                    </span>
                  </div>

                  <div className="grid sm:grid-cols-12 gap-2.5">
                    <select
                      value={selCurr}
                      onChange={(e) =>
                        setFraudCurrencyDraft({
                          ...fraudCurrencyDraft,
                          [modalUser.uid]: e.target.value as 'USD' | 'AOA' | 'USDT' | 'USDC' | 'EUR' | 'BTC',
                        })
                      }
                      className="sm:col-span-3 px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] font-mono text-xs"
                    >
                      {(['USD', 'AOA', 'USDT', 'USDC', 'EUR', 'BTC'] as const).map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      step={selCurr === 'BTC' ? '0.00000001' : '0.01'}
                      min="0"
                      value={fraudAmountDraft[modalUser.uid] ?? ''}
                      onChange={(e) =>
                        setFraudAmountDraft({ ...fraudAmountDraft, [modalUser.uid]: e.target.value })
                      }
                      placeholder={`Valor (${selCurr})`}
                      className="sm:col-span-4 px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] font-mono text-xs"
                    />
                    <input
                      type="text"
                      value={fraudReasonDraft[modalUser.uid] ?? ''}
                      onChange={(e) =>
                        setFraudReasonDraft({ ...fraudReasonDraft, [modalUser.uid]: e.target.value })
                      }
                      placeholder="Motivo obrigatório (ex.: Suspeita chargeback Visa)..."
                      className="sm:col-span-5 px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] text-xs"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={fraudBusyUid === modalUser.uid}
                      onClick={async () => {
                        setFraudBusyUid(modalUser.uid);
                        try {
                          const res = await adminFraudBalanceAction({
                            targetUid: modalUser.uid,
                            currency: selCurr,
                            amount: Number(fraudAmountDraft[modalUser.uid] || 0),
                            mode: 'hold',
                            reason: fraudReasonDraft[modalUser.uid] || '',
                          });
                          setFraudFeedback({ ...fraudFeedback, [modalUser.uid]: res });
                          if (res.ok) {
                            setFraudAmountDraft({ ...fraudAmountDraft, [modalUser.uid]: '' });
                            setFraudReasonDraft({ ...fraudReasonDraft, [modalUser.uid]: '' });
                          }
                        } finally {
                          setFraudBusyUid(null);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold disabled:opacity-50"
                    >
                      <Lock className="w-3.5 h-3.5" /> Bloquear Saldo (FRAUD_HOLD)
                    </button>
                    <button
                      type="button"
                      disabled={fraudBusyUid === modalUser.uid}
                      onClick={async () => {
                        setFraudBusyUid(modalUser.uid);
                        try {
                          const res = await adminFraudBalanceAction({
                            targetUid: modalUser.uid,
                            currency: selCurr,
                            amount: Number(fraudAmountDraft[modalUser.uid] || 0),
                            mode: 'release',
                            reason: fraudReasonDraft[modalUser.uid] || '',
                          });
                          setFraudFeedback({ ...fraudFeedback, [modalUser.uid]: res });
                          if (res.ok) {
                            setFraudAmountDraft({ ...fraudAmountDraft, [modalUser.uid]: '' });
                            setFraudReasonDraft({ ...fraudReasonDraft, [modalUser.uid]: '' });
                          }
                        } finally {
                          setFraudBusyUid(null);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold disabled:opacity-50"
                    >
                      <Unlock className="w-3.5 h-3.5" /> Libertar Saldo (FRAUD_RELEASE)
                    </button>
                  </div>

                  {/* c) 3ª Ação Crítica: Transferir Saldo Bloqueado para Conta Mestra (FRAUD_SEIZURE) */}
                  <div className="mt-4 pt-4 border-t border-red-200 dark:border-red-900/60">
                    <div className="rounded-xl border border-red-300 dark:border-red-800/70 bg-red-50/70 dark:bg-red-950/30 p-3.5 space-y-3">
                      <div className="flex items-start gap-2">
                        <ShieldAlert className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                        <p className="text-[11px] text-red-800 dark:text-red-200 leading-relaxed">
                          <strong>Ação Crítica de Resolução de Fraude:</strong> Deduz o valor acima do saldo bloqueado deste utilizador e credita no saldo disponível da conta mestra (<code className="font-mono">brunofamosobnb@gmail.com</code>) para tesouraria/cobertura de estorno, registando <code className="font-mono">FRAUD_SEIZURE</code> no ledger imutável.
                        </p>
                      </div>

                      <label className="flex items-start gap-2 text-[11px] font-semibold text-red-900 dark:text-red-100 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={fraudSeizureConfirm}
                          onChange={(e) => setFraudSeizureConfirm(e.target.checked)}
                          className="mt-0.5 accent-red-600 w-4 h-4 shrink-0"
                        />
                        <span>
                          Confirmo que esta transferência é irreversível e autorizo mover o saldo bloqueado ({selCurr}) com o motivo indicado para a conta mestra (<code className="font-mono">brunofamosobnb@gmail.com</code>).
                        </span>
                      </label>

                      <button
                        type="button"
                        disabled={fraudBusyUid === modalUser.uid || !fraudSeizureConfirm}
                        onClick={async () => {
                          if (!fraudSeizureConfirm) return;
                          setFraudBusyUid(modalUser.uid);
                          try {
                            const res = await adminFraudSeizureAction({
                              targetUid: modalUser.uid,
                              currency: selCurr,
                              amount: Number(fraudAmountDraft[modalUser.uid] || 0),
                              reason: fraudReasonDraft[modalUser.uid] || '',
                            });
                            setFraudFeedback({ ...fraudFeedback, [modalUser.uid]: res });
                            if (res.ok) {
                              setFraudAmountDraft({ ...fraudAmountDraft, [modalUser.uid]: '' });
                              setFraudReasonDraft({ ...fraudReasonDraft, [modalUser.uid]: '' });
                              setFraudSeizureConfirm(false);
                            }
                          } finally {
                            setFraudBusyUid(null);
                          }
                        }}
                        className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-red-700 hover:bg-red-600 text-white text-xs font-bold disabled:opacity-45 disabled:cursor-not-allowed transition"
                      >
                        <ShieldAlert className="w-4 h-4" /> Transferir Saldo Bloqueado para Conta Mestra (FRAUD_SEIZURE)
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* MODAL: Creditar / Ajustar Saldo do Cliente */}
      {(() => {
        if (!adjustBalanceUid) return null;
        const targetUser = allUsers.find((usr) => usr.uid === adjustBalanceUid);
        if (!targetUser) return null;
        const currentAvail = getWalletBalance(targetUser, adjustCurrencyDraft);

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs"
            onClick={() => setAdjustBalanceUid(null)}
          >
            <div
              className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07111F]">
                <div className="flex items-center gap-2.5">
                  <Wallet className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                  <div>
                    <h3 className="font-display text-sm font-bold text-[#0A192F] dark:text-white">
                      Creditar / Ajustar Saldo — {targetUser.fullName}
                    </h3>
                    <p className="text-[11px] text-slate-500 font-mono">
                      {targetUser.email} · ID: {targetUser.uid}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setAdjustBalanceUid(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800"
                  aria-label="Fechar modal"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const numericAmt = Number(adjustAmountDraft.replace(/,/g, '.'));
                  if (!Number.isFinite(numericAmt) || numericAmt <= 0) {
                    setAdjustFeedback({ ok: false, note: 'Insira um montante positivo válido.' });
                    return;
                  }
                  const signedAmount = adjustModeDraft === 'credit' ? numericAmt : -numericAmt;
                  setAdjustBusy(true);
                  setAdjustFeedback(null);
                  try {
                    const res = await adminAdjustUserBalance({
                      targetUid: targetUser.uid,
                      currency: adjustCurrencyDraft,
                      amount: signedAmount,
                      reason: adjustReasonDraft,
                    });
                    setAdjustFeedback(res);
                    if (res.ok) {
                      setAdjustAmountDraft('');
                      setAdjustReasonDraft('');
                    }
                  } finally {
                    setAdjustBusy(false);
                  }
                }}
                className="p-5 space-y-4 text-xs"
              >
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                  <span className="text-slate-500">Saldo disponível em {adjustCurrencyDraft}:</span>
                  <span className="font-mono font-bold text-sm text-[#0A192F] dark:text-white">
                    {currentAvail.toFixed(adjustCurrencyDraft === 'BTC' ? 6 : adjustCurrencyDraft === 'AOA' ? 0 : 2)} {adjustCurrencyDraft}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setAdjustModeDraft('credit');
                      setAdjustFeedback(null);
                    }}
                    className={`py-2.5 rounded-xl border font-bold transition ${
                      adjustModeDraft === 'credit'
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Creditar Saldo (+)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAdjustModeDraft('debit');
                      setAdjustFeedback(null);
                    }}
                    className={`py-2.5 rounded-xl border font-bold transition ${
                      adjustModeDraft === 'debit'
                        ? 'bg-red-600 text-white border-red-600'
                        : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Debitar Saldo (-)
                  </button>
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Moeda</label>
                    <select
                      value={adjustCurrencyDraft}
                      onChange={(e) => setAdjustCurrencyDraft(e.target.value as WalletCurrency)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-xs"
                    >
                      {(['AOA', 'EUR', 'USD', 'USDT', 'USDC', 'BTC', 'ETH', 'GBP'] as WalletCurrency[]).map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Montante</label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      required
                      value={adjustAmountDraft}
                      onChange={(e) => setAdjustAmountDraft(e.target.value)}
                      placeholder="0.00"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Motivo obrigatório (registado no Ledger e Auditoria)
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={220}
                    value={adjustReasonDraft}
                    onChange={(e) => setAdjustReasonDraft(e.target.value)}
                    placeholder="Ex.: Crédito de liquidação manual / Correção contabilística..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] text-xs"
                  />
                </div>

                {adjustFeedback && (
                  <div
                    className={`p-3 rounded-xl border text-xs font-medium ${
                      adjustFeedback.ok
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                        : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
                    }`}
                  >
                    {adjustFeedback.note}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setAdjustBalanceUid(null)}
                    className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                  >
                    Fechar
                  </button>
                  <button
                    type="submit"
                    disabled={adjustBusy}
                    className={`px-4 py-2 rounded-lg text-white text-xs font-bold disabled:opacity-50 ${
                      adjustModeDraft === 'credit'
                        ? 'bg-emerald-600 hover:bg-emerald-500'
                        : 'bg-red-600 hover:bg-red-500'
                    }`}
                  >
                    {adjustBusy
                      ? 'A aplicar...'
                      : adjustModeDraft === 'credit'
                      ? 'Confirmar Crédito'
                      : 'Confirmar Débito'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
