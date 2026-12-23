import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Copy,
  CreditCard,
  Eye,
  EyeOff,
  Lock,
  RefreshCcw,
  ShieldCheck,
  ShoppingBag,
  Sliders,
  Smartphone,
  Unlock,
  X,
} from 'lucide-react';
import { getWalletBalance, useApp } from '../../contexts/AppContext';
import { AppView, CryptoCode, TransactionRecord } from '../../types';
import { CryptoLogo, MoneyPayDigitalCard } from '../AssetLogos';
import { PinConfirmModal } from '../PinConfirmModal';
import { FrozenAccountBanner } from '../FrozenAccountBanner';
import {
  formatCrypto,
  formatDateTime,
  formatFiat,
  getAssetUsdValue,
  makeSafeId,
  statusLabelPt,
  toDate,
  txTypeLabelPt,
} from '../../lib/format';

interface CardViewProps {
  onNavigate: (view: AppView) => void;
}

const PRIORITY_ASSET_LABELS: Record<string, string> = {
  USDT: 'Tether (USDT)',
  USDC: 'USD Coin (USDC)',
  EUR: 'Euro (EUR)',
  BTC: 'Bitcoin (BTC)',
};

const DEFAULT_PRIORITY = ['USDT', 'USDC', 'EUR', 'BTC'];

type CardHistoryFilter = 'all' | 'authorized' | 'pending' | 'refunded' | 'declined';

export const CardView: React.FC<CardViewProps> = ({ onNavigate }) => {
  const {
    profile,
    environment,
    exchangeConfig,
    platformRates,
    transactions,
    updateCardAction,
    updateCardLimits,
    updateCardPaymentPriority,
    simulateCardPayment,
    pushToast,
  } = useApp();

  const [busy, setBusy] = useState(false);
  const [cardKind, setCardKind] = useState<'virtual' | 'physical'>('virtual');
  const [revealSensitive, setRevealSensitive] = useState(false);
  const [confirmRevealOpen, setConfirmRevealOpen] = useState(false);
  const [walletSheet, setWalletSheet] = useState<'apple' | 'google' | null>(null);

  // Limits state synced with profile
  const [dailyLimit, setDailyLimit] = useState<number>(profile?.cardDailyLimitUsd ?? 2000);
  const [perTxLimit, setPerTxLimit] = useState<number>(profile?.cardPerTxLimitUsd ?? 1000);
  const [savingLimits, setSavingLimits] = useState(false);

  // Payment priority state
  const [priorityOrder, setPriorityOrder] = useState<string[]>(
    profile?.cardPaymentPriority?.length ? profile.cardPaymentPriority : DEFAULT_PRIORITY,
  );
  const [savingPriority, setSavingPriority] = useState(false);

  // Payment simulation state
  const [simMerchant, setSimMerchant] = useState('Amazon Global');
  const [simCategory, setSimCategory] = useState('E-commerce');
  const [simAmountUsd, setSimAmountUsd] = useState('25.00');
  const [simulatingPay, setSimulatingPay] = useState(false);

  // Card history filter
  const [historyFilter, setHistoryFilter] = useState<CardHistoryFilter>('all');

  useEffect(() => {
    if (profile?.cardDailyLimitUsd) setDailyLimit(profile.cardDailyLimitUsd);
    if (profile?.cardPerTxLimitUsd) setPerTxLimit(profile.cardPerTxLimitUsd);
    if (profile?.cardPaymentPriority?.length) {
      setPriorityOrder(profile.cardPaymentPriority);
    }
  }, [profile?.cardDailyLimitUsd, profile?.cardPerTxLimitUsd, profile?.cardPaymentPriority]);

  const kycVerified = profile?.kycStatus === 'verified' || profile?.kycStatus === 'approved';
  const cardStatus = profile?.cardStatus || 'not_issued';
  const isFrozen = cardStatus === 'frozen' || Boolean(profile?.cardFrozen);
  const isIssued = cardStatus === 'active' || isFrozen;
  const issuerAuthorized = Boolean(profile?.cardIssuerAuthorized);

  const effectiveLast4 = profile?.cardLast4 || (environment === 'demo' && isIssued ? '4829' : '');
  const effectivePanFull = profile?.cardPanFull || `4532 8910 7741 ${effectiveLast4 || '4829'}`;
  const effectiveCvv = profile?.cardCvv || (environment === 'demo' ? '742' : '•••');

  const cardMovements = useMemo(
    () =>
      transactions.filter(
        (tx) =>
          tx.type === 'card_purchase' ||
          tx.type === 'card_refund' ||
          tx.type === 'card_fee' ||
          tx.method === 'visa' ||
          tx.method === 'mastercard',
      ),
    [transactions],
  );

  const filteredCardHistory = useMemo(() => {
    return cardMovements.filter((tx) => {
      if (historyFilter === 'all') return true;
      if (historyFilter === 'authorized') return tx.status === 'completed' || tx.status === 'approved';
      if (historyFilter === 'pending') return tx.status === 'pending' || tx.status === 'processing' || tx.status === 'under_review';
      if (historyFilter === 'refunded') return tx.status === 'refunded' || tx.status === 'returned' || tx.type === 'card_refund';
      if (historyFilter === 'declined') return tx.status === 'rejected' || tx.status === 'failed' || tx.status === 'cancelled';
      return true;
    });
  }, [cardMovements, historyFilter]);

  const spentTodayUsd = useMemo(() => {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    return cardMovements
      .filter((tx) => {
        if (tx.type !== 'card_purchase' || tx.status !== 'completed') return false;
        const dt = toDate(tx.createdAt);
        return dt ? dt >= startOfDay : false;
      })
      .reduce((acc, tx) => acc + Number(tx.amountUsdt || tx.amountFrom || 0), 0);
  }, [cardMovements]);

  const dailyPct = Math.min(100, Math.round((spentTodayUsd / Math.max(1, dailyLimit)) * 100));

  // Real-time preview of priority coverage for simulator
  const simPreview = useMemo(() => {
    const amt = Number(simAmountUsd);
    if (!Number.isFinite(amt) || amt <= 0) return { legs: [], coveredUsd: 0, shortfallUsd: 0 };
    const spreadPct = Math.max(0, Number(platformRates.spreadPercent ?? 1.2));
    let remaining = amt;
    const legs: { asset: string; amountAsset: number; usdCovered: number; spreadPct: number }[] = [];

    for (const code of priorityOrder) {
      if (remaining <= 0.001) break;
      const avail = getWalletBalance(profile, code);
      if (avail <= 0) continue;
      const priceUsd = getAssetUsdValue(code, exchangeConfig);
      const isStable = code === 'USDT' || code === 'USDC' || code === 'USD';
      const effUsd = isStable ? priceUsd : priceUsd / (1 + spreadPct / 100);
      const maxUsd = avail * effUsd;
      if (maxUsd <= 0) continue;
      const usdToCover = Math.min(remaining, maxUsd);
      const digits = code === 'BTC' ? 6 : 2;
      const assetDebit = Math.min(avail, Number((usdToCover / effUsd).toFixed(digits)));
      if (assetDebit <= 0) continue;
      legs.push({
        asset: code,
        amountAsset: assetDebit,
        usdCovered: Number(usdToCover.toFixed(2)),
        spreadPct: isStable ? 0 : spreadPct,
      });
      remaining = Number(Math.max(0, remaining - usdToCover).toFixed(2));
    }

    return {
      legs,
      coveredUsd: Number((amt - remaining).toFixed(2)),
      shortfallUsd: remaining,
    };
  }, [simAmountUsd, priorityOrder, profile, exchangeConfig, platformRates.spreadPercent]);

  const runAction = async (
    action: 'freeze' | 'unfreeze' | 'request_issuance' | 'request_replacement',
  ) => {
    setBusy(true);
    try {
      await updateCardAction(action);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveLimits = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingLimits(true);
    try {
      await updateCardLimits(dailyLimit, perTxLimit);
    } finally {
      setSavingLimits(false);
    }
  };

  const movePriority = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= priorityOrder.length) return;
    const copy = [...priorityOrder];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    setPriorityOrder(copy);
  };

  const handleSavePriority = async () => {
    setSavingPriority(true);
    try {
      await updateCardPaymentPriority(priorityOrder);
    } finally {
      setSavingPriority(false);
    }
  };

  const handleSimulatePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (simulatingPay || profile?.accountFrozen) return;
    setSimulatingPay(true);
    try {
      const idemKey = makeSafeId('card_idem');
      await simulateCardPayment({
        amountUsd: Number(simAmountUsd) || 0,
        merchantName: simMerchant,
        category: simCategory,
        idempotencyKey: idemKey,
      });
    } finally {
      setSimulatingPay(false);
    }
  };

  const copyCardText = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value.replace(/\s+/g, ''));
      pushToast({ type: 'success', title: `${label} copiado` });
    } catch {
      pushToast({ type: 'warning', title: 'Não foi possível copiar automaticamente.' });
    }
  };

  const renderAssetBadge = (code: string) => {
    if (code === 'USDT' || code === 'USDC' || code === 'BTC') {
      return <CryptoLogo code={code as CryptoCode} size={22} />;
    }
    return (
      <span className="w-[22px] h-[22px] rounded-full bg-[#0A192F] text-white font-mono text-[10px] font-bold flex items-center justify-center shrink-0">
        €
      </span>
    );
  };

  const renderStatusLabel = (tx: TransactionRecord) => {
    if (tx.status === 'completed' || tx.status === 'approved') {
      return <span className="text-emerald-700 dark:text-emerald-400 font-medium">Autorizada</span>;
    }
    if (tx.status === 'pending' || tx.status === 'processing' || tx.status === 'under_review') {
      return <span className="text-amber-700 dark:text-amber-400 font-medium">Pendente</span>;
    }
    if (tx.status === 'refunded' || tx.status === 'returned' || tx.type === 'card_refund') {
      return <span className="text-sky-700 dark:text-sky-400 font-medium">Estornada</span>;
    }
    return <span className="text-red-700 dark:text-red-400 font-medium">Recusada</span>;
  };

  return (
    <div className="space-y-6">
      {/* Header & Card Type Selector */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#0A192F] dark:text-white">
            Cartão Cripto MONEY PAY
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Gaste diretamente do seu saldo cripto e fiduciário com liquidação instantânea em rede Visa.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 self-start">
          <button
            type="button"
            onClick={() => setCardKind('virtual')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition whitespace-nowrap ${
              cardKind === 'virtual'
                ? 'bg-white dark:bg-[#0A192F] text-[#0A192F] dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-[#0A192F] dark:hover:text-white'
            }`}
          >
            Cartão Virtual
          </button>
          <button
            type="button"
            onClick={() => setCardKind('physical')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition whitespace-nowrap ${
              cardKind === 'physical'
                ? 'bg-white dark:bg-[#0A192F] text-[#0A192F] dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-[#0A192F] dark:hover:text-white'
            }`}
          >
            Cartão Físico Metal
          </button>
        </div>
      </div>

      {profile?.accountFrozen && (
        <FrozenAccountBanner
          reason={profile.freezeReason}
          onContactSupport={() => onNavigate('support')}
        />
      )}

      {/* KYC Gate */}
      {!kycVerified ? (
        <div className="rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-base font-bold text-amber-900 dark:text-amber-200 flex items-center gap-2">
              <ShieldCheck className="w-5 h-5" />
              Verificação KYC necessária para emissão e pagamentos
            </h2>
            <p className="text-sm text-amber-800/90 dark:text-amber-300/90">
              Estado atual do KYC: <strong>{statusLabelPt(profile?.kycStatus || 'unverified')}</strong> · O cartão cripto é desbloqueado imediatamente após aprovação da sua identidade.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('security')}
            className="px-5 py-2.5 rounded-xl bg-[#0A192F] dark:bg-emerald-500 text-white dark:text-[#07111F] text-sm font-semibold shrink-0 hover:opacity-90 transition whitespace-nowrap"
          >
            Completar KYC
          </button>
        </div>
      ) : (
        <>
          {/* Hero Split: Premium Card Visual + Direct Controls */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-5 space-y-4">
              <MoneyPayDigitalCard
                holderName={profile?.fullName || 'Cliente MONEY PAY'}
                status={cardStatus}
                last4={effectiveLast4}
                expiry={profile?.cardExpiry}
                panFull={effectivePanFull}
                cvv={effectiveCvv}
                revealSensitive={revealSensitive}
                cardKind={cardKind}
                kycVerified={kycVerified}
                issuerAuthorized={issuerAuthorized}
                isDemo={environment === 'demo'}
              />

              {/* Sensitive Data Actions + Digital Wallets */}
              <div className="flex flex-wrap items-center gap-2.5 max-w-md">
                {isIssued && (
                  <button
                    type="button"
                    onClick={() => {
                      if (revealSensitive) {
                        setRevealSensitive(false);
                      } else {
                        setConfirmRevealOpen(true);
                      }
                    }}
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0A192F] text-xs font-semibold text-[#0A192F] dark:text-white hover:border-emerald-500 transition whitespace-nowrap"
                  >
                    {revealSensitive ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    {revealSensitive ? 'Ocultar dados' : 'Mostrar número e CVV'}
                  </button>
                )}

                {revealSensitive && isIssued && (
                  <button
                    type="button"
                    onClick={() => void copyCardText(effectivePanFull, 'Número do cartão')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0A192F] text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-emerald-500 transition whitespace-nowrap"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Copiar PAN
                  </button>
                )}
              </div>

              {/* Apple Pay / Google Pay Shortcuts */}
              <div className="grid grid-cols-2 gap-2.5 max-w-md pt-1">
                <button
                  type="button"
                  onClick={() => setWalletSheet('apple')}
                  className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#07111F] text-white border border-slate-800 hover:bg-slate-900 transition text-xs font-semibold whitespace-nowrap"
                >
                  <Smartphone className="w-4 h-4 text-emerald-400" />
                  Apple Pay
                </button>
                <button
                  type="button"
                  onClick={() => setWalletSheet('google')}
                  className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white dark:bg-[#0A192F] text-[#0A192F] dark:text-white border border-slate-200 dark:border-slate-700 hover:border-emerald-500 transition text-xs font-semibold whitespace-nowrap"
                >
                  <CreditCard className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  Google Pay
                </button>
              </div>
            </div>

            {/* Right Column: Status + Freeze + Limits + Payment Priority */}
            <div className="lg:col-span-7 space-y-5">
              {/* Card Overview & Freeze Panel */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A192F] p-5 sm:p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Estado operacional · Rede Visa</p>
                    <p className="font-display text-lg font-bold text-[#0A192F] dark:text-white mt-0.5">
                      {cardStatus === 'active'
                        ? 'Ativo e pronto para compras'
                        : isFrozen
                        ? 'Congelado temporariamente'
                        : cardStatus === 'pending_issuance'
                        ? 'Emissão solicitada ao administrador'
                        : cardStatus === 'replacement_requested'
                        ? 'Substituição em análise'
                        : 'Pronto para emitir'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {cardStatus === 'not_issued' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void runAction('request_issuance')}
                        className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition disabled:opacity-60 whitespace-nowrap"
                      >
                        Solicitar emissão
                      </button>
                    )}

                    {cardStatus === 'active' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void runAction('freeze')}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0A192F] dark:bg-slate-800 hover:opacity-90 text-white text-xs font-semibold transition disabled:opacity-60 whitespace-nowrap"
                      >
                        <Lock className="w-3.5 h-3.5" />
                        Congelar cartão
                      </button>
                    )}

                    {isFrozen && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void runAction('unfreeze')}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition disabled:opacity-60 whitespace-nowrap"
                      >
                        <Unlock className="w-3.5 h-3.5" />
                        Descongelar cartão
                      </button>
                    )}

                    {isIssued && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void runAction('request_replacement')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold transition disabled:opacity-60 whitespace-nowrap"
                      >
                        <RefreshCcw className="w-3.5 h-3.5" />
                        Substituir
                      </button>
                    )}
                  </div>
                </div>

                {/* Daily Utilization Bar */}
                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="text-slate-500 dark:text-slate-400">Consumo diário hoje</span>
                    <span className="font-mono font-semibold text-[#0A192F] dark:text-white tabular-nums">
                      ${spentTodayUsd.toFixed(2)} / ${dailyLimit.toFixed(2)} USD ({dailyPct}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        dailyPct > 85 ? 'bg-amber-500' : 'bg-emerald-500'
                      }`}
                      style={{ width: `${dailyPct}%` }}
                    />
                  </div>
                </div>

                {/* Limits Form */}
                <form onSubmit={(e) => void handleSaveLimits(e)} className="grid sm:grid-cols-3 gap-3 items-end pt-1">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Limite diário (USD)
                    </label>
                    <input
                      type="number"
                      min={50}
                      max={50000}
                      step={50}
                      value={dailyLimit}
                      onChange={(e) => setDailyLimit(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] font-mono text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Limite por transação (USD)
                    </label>
                    <input
                      type="number"
                      min={10}
                      max={dailyLimit}
                      step={10}
                      value={perTxLimit}
                      onChange={(e) => setPerTxLimit(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] font-mono text-sm tabular-nums"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={savingLimits}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#0A192F] dark:bg-emerald-600 text-white text-xs font-semibold hover:opacity-90 transition disabled:opacity-60 h-[38px] whitespace-nowrap"
                  >
                    <Sliders className="w-3.5 h-3.5" />
                    {savingLimits ? 'A guardar...' : 'Guardar limites'}
                  </button>
                </form>
              </div>

              {/* Payment Priority & Spread Info */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A192F] p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-base font-bold text-[#0A192F] dark:text-white">
                      Prioridade de pagamento automática
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      O cartão debita por esta ordem · Spread de conversão configurado: <strong className="font-mono text-[#0A192F] dark:text-white">{platformRates.spreadPercent ?? 1.2}%</strong>
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={savingPriority}
                    onClick={() => void handleSavePriority()}
                    className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition disabled:opacity-60 whitespace-nowrap"
                  >
                    {savingPriority ? 'A guardar...' : 'Guardar ordem'}
                  </button>
                </div>

                <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-100 dark:border-slate-800 rounded-xl overflow-hidden">
                  {priorityOrder.map((code, index) => {
                    const avail = getWalletBalance(profile, code);
                    const usdVal = avail * getAssetUsdValue(code, exchangeConfig);
                    return (
                      <div
                        key={code}
                        className="flex items-center justify-between gap-3 px-4 py-3 bg-white dark:bg-[#0A192F] hover:bg-slate-50 dark:hover:bg-[#07111F]/50 transition"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="font-mono text-xs font-bold text-slate-400 w-5">
                            {index + 1}º
                          </span>
                          {renderAssetBadge(code)}
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[#0A192F] dark:text-white">
                              {PRIORITY_ASSET_LABELS[code] || code}
                            </p>
                            <p className="font-mono text-xs text-slate-500 tabular-nums">
                              Disponível: {code === 'EUR' ? formatFiat(avail, 'EUR') : formatCrypto(avail, code as CryptoCode)} · ≈ ${usdVal.toFixed(2)} USD
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={index === 0}
                            onClick={() => movePriority(index, -1)}
                            aria-label={`Subir ${code}`}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={index === priorityOrder.length - 1}
                            onClick={() => movePriority(index, 1)}
                            aria-label={`Descer ${code}`}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Interactive Card Purchase Simulator (Atomic Ledger Transaction) */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A192F] p-5 sm:p-6">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 pb-4 border-b border-slate-100 dark:border-slate-800 mb-5">
              <div>
                <h2 className="font-display text-base font-bold text-[#0A192F] dark:text-white flex items-center gap-2">
                  <ShoppingBag className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  Simular compra no cartão (Motor Atómico Multimoeda)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Executa um pagamento real via `runTransaction` debitando automaticamente pela tua ordem de prioridade e gravando no Ledger imutável.
                </p>
              </div>
              <span className="font-mono text-xs text-slate-500">
                Ordem: {priorityOrder.join(' → ')}
              </span>
            </div>

            <form onSubmit={(e) => void handleSimulatePayment(e)} className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-end">
              <div className="sm:col-span-4">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Comerciante
                </label>
                <input
                  type="text"
                  required
                  value={simMerchant}
                  onChange={(e) => setSimMerchant(e.target.value)}
                  placeholder="Ex.: Amazon, Uber, Netflix..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] text-sm"
                />
              </div>

              <div className="sm:col-span-3">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Categoria
                </label>
                <select
                  value={simCategory}
                  onChange={(e) => setSimCategory(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] text-sm"
                >
                  <option value="E-commerce">E-commerce</option>
                  <option value="Viagens & Transporte">Viagens & Transporte</option>
                  <option value="Subscrições Digitais">Subscrições Digitais</option>
                  <option value="Supermercado & POS">Supermercado & POS</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Montante (USD)
                </label>
                <input
                  type="number"
                  min={1}
                  step="0.01"
                  required
                  value={simAmountUsd}
                  onChange={(e) => setSimAmountUsd(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] font-mono text-sm tabular-nums"
                />
              </div>

              <div className="sm:col-span-3">
                <button
                  type="submit"
                  disabled={simulatingPay}
                  className="w-full h-[38px] px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition disabled:opacity-60 whitespace-nowrap"
                >
                  {simulatingPay ? 'A processar...' : 'Testar Pagamento no Cartão'}
                </button>
              </div>
            </form>

            {/* Quick merchant presets + live split preview */}
            <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-500">Exemplos rápidos:</span>
                {[
                  { name: 'Netflix', cat: 'Subscrições Digitais', amt: '15.99' },
                  { name: 'Uber Lisboa', cat: 'Viagens & Transporte', amt: '18.50' },
                  { name: 'Amazon Prime', cat: 'E-commerce', amt: '85.00' },
                ].map((preset) => (
                  <button
                    key={preset.name}
                    type="button"
                    onClick={() => {
                      setSimMerchant(preset.name);
                      setSimCategory(preset.cat);
                      setSimAmountUsd(preset.amt);
                    }}
                    className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 hover:border-emerald-500 transition"
                  >
                    {preset.name} · ${preset.amt}
                  </button>
                ))}
              </div>

              <div className="text-xs font-mono">
                {simPreview.legs.length > 0 && simPreview.shortfallUsd <= 0.02 ? (
                  <span className="text-emerald-700 dark:text-emerald-400">
                    Débito previsto: {simPreview.legs.map((l) => `${l.amountAsset} ${l.asset}`).join(' + ')}
                  </span>
                ) : (
                  <span className="text-amber-700 dark:text-amber-400">
                    Saldo insuficiente nas moedas prioritárias (falta ${simPreview.shortfallUsd.toFixed(2)} USD)
                  </span>
                )}
              </div>
            </div>
          </section>
        </>
      )}

      {/* Card-Only History */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A192F] p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
          <div>
            <h2 className="font-display text-base font-bold text-[#0A192F] dark:text-white">
              Histórico exclusivo do cartão
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Autorizações, compras em processamento, estornos e tentativas recusadas com motivo.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg">
            {(
              [
                { id: 'all', label: 'Todas' },
                { id: 'authorized', label: 'Autorizadas' },
                { id: 'pending', label: 'Pendentes' },
                { id: 'refunded', label: 'Estornadas' },
                { id: 'declined', label: 'Recusadas' },
              ] as { id: CardHistoryFilter; label: string }[]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setHistoryFilter(tab.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition whitespace-nowrap ${
                  historyFilter === tab.id
                    ? 'bg-white dark:bg-[#0A192F] text-[#0A192F] dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-[#0A192F] dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {filteredCardHistory.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-500">
            Sem movimentos de cartão para o filtro selecionado.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="text-xs text-slate-500 border-b border-slate-100 dark:border-slate-800">
                  <th className="pb-2.5 pr-4">Comerciante / Referência</th>
                  <th className="pb-2.5 pr-4">Liquidação</th>
                  <th className="pb-2.5 pr-4">Montante</th>
                  <th className="pb-2.5 pr-4">Estado & Motivo</th>
                  <th className="pb-2.5 text-right">Data</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {filteredCardHistory.slice(0, 20).map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50 dark:hover:bg-[#07111F]/50 transition">
                    <td className="py-3 pr-4">
                      <p className="font-medium text-[#0A192F] dark:text-white">
                        {tx.proofNote || txTypeLabelPt(tx.type)}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500">{tx.reference}</p>
                    </td>
                    <td className="py-3 pr-4 font-mono text-xs text-slate-600 dark:text-slate-300">
                      {tx.fromCurrency || tx.method.toUpperCase()}
                      {tx.feePctApplied ? ` · spread ${tx.feePctApplied}%` : ''}
                    </td>
                    <td className="py-3 pr-4 font-mono text-xs tabular-nums font-semibold text-[#0A192F] dark:text-white whitespace-nowrap">
                      {tx.toCurrency === 'USD'
                        ? `$${Number(tx.amountTo ?? tx.netAmount).toFixed(2)} USD`
                        : `${tx.amountFrom ?? tx.amountAoa} ${tx.fromCurrency || 'AOA'}`}
                    </td>
                    <td className="py-3 pr-4 text-xs">
                      <div>{renderStatusLabel(tx)}</div>
                      {tx.notes && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-xs truncate">
                          {tx.notes}
                        </p>
                      )}
                    </td>
                    <td className="py-3 text-right text-xs text-slate-500 whitespace-nowrap">
                      {formatDateTime(tx.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Reveal Sensitive Data PIN Verification Modal */}
      <PinConfirmModal
        open={confirmRevealOpen}
        title="Revelar Dados do Cartão"
        description="Introduza o seu PIN de 6 dígitos para revelar o número completo (PAN), validade e código CVV do seu cartão MONEY PAY."
        onCancel={() => setConfirmRevealOpen(false)}
        onConfirmed={() => {
          setRevealSensitive(true);
          setConfirmRevealOpen(false);
        }}
      />

      {/* Apple Pay / Google Pay Provisioning Modal */}
      {walletSheet && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          onClick={() => setWalletSheet(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-700 p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                {issuerAuthorized ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                ) : (
                  <AlertCircle className="w-5 h-5 text-amber-500" />
                )}
                <h3 className="font-display text-base font-bold text-[#0A192F] dark:text-white">
                  {walletSheet === 'apple' ? 'Adicionar à Apple Wallet' : 'Adicionar ao Google Pay'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setWalletSheet(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {issuerAuthorized
                ? `O cartão terminado em •••• ${effectiveLast4 || '4829'} está elegível para tokenização NFC no ${walletSheet === 'apple' ? 'Apple Pay (iOS/macOS)' : 'Google Wallet (Android)'}.`
                : `Tokenização ${walletSheet === 'apple' ? 'Apple Pay' : 'Google Pay'} pronta na interface. Em ambiente de demonstração, utiliza os dados do cartão para pagamentos virtuais ou solicita a ativação do emissor BIN no Painel Admin.`}
            </p>

            <div className="rounded-xl bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 p-3.5 text-xs space-y-1 font-mono">
              <div className="flex justify-between">
                <span className="text-slate-500">Cartão</span>
                <span className="text-[#0A192F] dark:text-white">VISA •••• {effectiveLast4 || '4829'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Moeda base</span>
                <span className="text-[#0A192F] dark:text-white">{priorityOrder.join(' → ')}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Estado Token NFC</span>
                <span className={issuerAuthorized ? 'text-emerald-600' : 'text-amber-600'}>
                  {issuerAuthorized ? 'Provisionável' : 'Modo Simulação'}
                </span>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  pushToast({
                    type: 'info',
                    title: `${walletSheet === 'apple' ? 'Apple Pay' : 'Google Pay'} configurado`,
                    description: `Cartão •••• ${effectiveLast4 || '4829'} associado para pagamentos por aproximação.`,
                  });
                  setWalletSheet(null);
                }}
                className="px-4 py-2 rounded-lg bg-[#0A192F] dark:bg-emerald-600 text-white text-xs font-semibold"
              >
                Concluir
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
