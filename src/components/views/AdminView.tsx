import React, { useMemo, useState } from 'react';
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
  Check,
  Download,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Unlock,
  UserCheck,
  Users,
} from 'lucide-react';
import { getWalletBalance, useApp } from '../../contexts/AppContext';
import {
  BankDetailsConfig,
  CardStatus,
  CryptoCode,
  KycStatus,
  NetworkConfig,
  RefundStatus,
  StaffMemberRecord,
  StaffPermission,
  StaffRole,
  StaffStatus,
  TicketStatus,
  TransactionRecord,
  TransactionStatus,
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

type AdminTab = 'summary' | 'rates' | 'transactions' | 'wallets' | 'custody' | 'integrations' | 'refunds' | 'treasury' | 'compliance' | 'staff';

export const AdminView: React.FC = () => {
  const {
    user,
    isAdmin,
    isSuperAdmin,
    staffRole,
    hasPermission,
    exchangeConfig,
    networks,
    integrations,
    bankDetails,
    allTransactions,
    allRefunds,
    allTickets,
    allUsers,
    staffList,
    rateHistory,
    treasuryWithdrawals,
    auditLogs,
    refreshAdminData,
    updateExchangeConfig,
    updateNetworkConfig,
    updateBankDetails,
    adminUpdateTransactionStatus,
    adminUpdateRefundStatus,
    adminUpdateTicket,
    adminUpdateUserKyc,
    adminUpdateUserCard,
    adminRequestTreasuryWithdrawal,
    adminUpdateTreasuryStatus,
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
  const [staffTempPassword, setStaffTempPassword] = useState('');
  const [staffFormStatus, setStaffFormStatus] = useState<StaffStatus>('active');
  const [staffFeedback, setStaffFeedback] = useState<{ ok: boolean; note: string } | null>(null);
  const [staffSubmitting, setStaffSubmitting] = useState(false);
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
  const [cardLast4Draft, setCardLast4Draft] = useState<Record<string, string>>({});
  const [cardExpiryDraft, setCardExpiryDraft] = useState<Record<string, string>>({});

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
      verifiedUsers: allUsers.filter((u) => u.kycStatus === 'verified').length,
    };
  }, [allTransactions, allUsers, allRefunds, treasuryWithdrawals, exchangeConfig.buyRateAoa, exchangeConfig.operationalCostAoa]);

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
          tx.id.toLowerCase().includes(q) ||
          tx.reference.toLowerCase().includes(q) ||
          tx.ownerEmail.toLowerCase().includes(q) ||
          tx.ownerName.toLowerCase().includes(q) ||
          (tx.txid || '').toLowerCase().includes(q)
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
      tx.id,
      tx.reference,
      tx.ownerName,
      tx.ownerEmail,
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
      id: 'staff',
      label: 'Gestão de Funcionários',
      allowed: isSuperAdmin || hasPermission('manage_staff'),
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
        email: staffEmail.trim(),
        phone: staffPhone.trim(),
        role: staffFormRole,
        permissions: staffFormPerms,
        tempPassword: staffTempPassword.trim() || undefined,
        status: staffFormStatus,
      });
      setStaffFeedback(res);
      if (res.ok) {
        setStaffFullName('');
        setStaffEmail('');
        setStaffPhone('');
        setStaffTempPassword('');
      }
    } finally {
      setStaffSubmitting(false);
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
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
            {t.label}
          </button>
        ))}
      </div>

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
              <p className="text-[11px] text-emerald-800 dark:text-emerald-300 self-end">
                Aplicada uma única vez nas compras e depósitos de moedas (não incide sobre vendas).
              </p>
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
                          <p className="font-semibold text-[#0A192F] dark:text-white">{tx.ownerName}</p>
                          <p className="font-mono text-slate-500">{tx.reference}</p>
                        </td>
                        <td className="py-3 px-3">
                          <p>{txTypeLabelPt(tx.type)}</p>
                          <p className="text-slate-500 uppercase">{tx.method} · {tx.environment}</p>
                        </td>
                        <td className="py-3 px-3 font-mono tabular-nums whitespace-nowrap">{displayAmt}</td>
                        <td className="py-3 px-3">
                          <input
                            type="text"
                            value={txidDraft[tx.id] ?? tx.txid ?? ''}
                            onChange={(e) => setTxidDraft({ ...txidDraft, [tx.id]: e.target.value })}
                            placeholder={tx.proofNote || tx.iban || 'TXID'}
                            className="w-36 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-[11px]"
                          />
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
                          {canManageTx && tx.status !== 'completed' && tx.status !== 'cancelled' && (
                            <button onClick={() => handleTxAction(tx, 'completed')} className="text-emerald-700 dark:text-emerald-400 font-semibold hover:underline">
                              Concluir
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
                Deixar vazio até integrar custódia real. Quando preenchido, gera o QR Code oficial em Adicionar fundos.
              </p>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {networks.map((n: NetworkConfig) => (
                  <div key={n.id} className="py-3 space-y-2">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="font-semibold text-sm text-[#0A192F] dark:text-white">{n.name} ({n.code})</p>
                        <p className="text-slate-500">
                          Ativos: {(n.supportedAssets || ['USDT']).join(', ')} · {n.estimatedTime}
                        </p>
                      </div>
                      <button
                        disabled={!canManageRates}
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
                        value={networkAddrDraft[n.id] ?? n.depositAddress ?? ''}
                        onChange={(e) => setNetworkAddrDraft({ ...networkAddrDraft, [n.id]: e.target.value })}
                        placeholder={`Endereço real ${n.code} (vazio se não configurado)`}
                        disabled={!canManageRates}
                        className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-[11px] disabled:opacity-60"
                      />
                      {canManageRates && (
                        <button
                          type="button"
                          onClick={() =>
                            void updateNetworkConfig({
                              ...n,
                              depositAddress: (networkAddrDraft[n.id] ?? n.depositAddress ?? '').trim(),
                            })
                          }
                          className="px-3 py-1.5 rounded-lg bg-[#0A192F] dark:bg-emerald-600 text-white font-semibold whitespace-nowrap"
                        >
                          Guardar endereço
                        </button>
                      )}
                    </div>
                  </div>
                ))}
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
                        <option value="verified">KYC: Aprovado</option>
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
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Support Tickets & Audit Logs */}
          <div className="grid lg:grid-cols-2 gap-6">
            {canManageSupport && (
              <div className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6">
                <h2 className="font-display text-base font-semibold mb-3">Tickets de Suporte</h2>
                <div className="space-y-3 max-h-72 overflow-y-auto text-xs">
                  {allTickets.map((tkt) => (
                    <div key={tkt.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 space-y-2">
                      <p className="font-semibold text-[#0A192F] dark:text-white">{tkt.subject} — {tkt.ownerName}</p>
                      <p className="text-slate-500">{tkt.message}</p>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={ticketReplyDraft[tkt.id] ?? tkt.adminReply ?? ''}
                          onChange={(e) => setTicketReplyDraft({ ...ticketReplyDraft, [tkt.id]: e.target.value })}
                          placeholder="Resposta..."
                          className="flex-1 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F]"
                        />
                        <button
                          onClick={() => void adminUpdateTicket(tkt.id, 'resolved' as TicketStatus, ticketReplyDraft[tkt.id] || 'Resolvido pela equipa.')}
                          className="px-3 py-1.5 rounded bg-emerald-600 text-white font-semibold"
                        >
                          Resolver
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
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
                      {STAFF_ROLES.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                    <p className="text-[11px] text-slate-500 mt-1">
                      {STAFF_ROLES.find((r) => r.id === staffFormRole)?.description}
                    </p>
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-1">Palavra-passe temporária (opcional)</label>
                    <input
                      type="password"
                      autoComplete="new-password"
                      minLength={6}
                      value={staffTempPassword}
                      onChange={(e) => setStaffTempPassword(e.target.value)}
                      placeholder="Mínimo 6 caracteres"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0A192F]"
                    />
                    <p className="text-[11px] text-slate-500 mt-1">
                      Usada apenas para provisionar a conta no Firebase Auth; nunca é guardada no Firestore.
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

            {/* Staff List */}
            {staffList.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                Ainda não existem funcionários registados além do Super Administrador principal.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {staffList.map((member) => {
                  const isSelf = Boolean(user && (member.linkedUid === user.uid || member.email.toLowerCase() === (user.email || '').toLowerCase()));
                  const isProtectedRoot = member.email.toLowerCase() === 'brunofamosobnb@gmail.com';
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
                                {STAFF_ROLES.map((r) => (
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
    </div>
  );
};
