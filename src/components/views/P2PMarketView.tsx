import React, { useEffect, useMemo, useRef, useState } from 'react';
import { collection, onSnapshot, orderBy, query } from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Lock,
  MessageSquare,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Send,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { getWalletBalance, useApp } from '../../contexts/AppContext';
import { db } from '../../lib/firebase';
import { statusLabelPt } from '../../lib/format';
import { FrozenAccountBanner } from '../FrozenAccountBanner';
import {
  P2PAsset,
  P2PFiatCurrency,
  P2PLocalPaymentMethod,
  P2PMessage,
  P2POffer,
  P2PPaymentMethodItem,
} from '../../types';

const LOCAL_PAYMENT_METHODS: {
  code: P2PLocalPaymentMethod;
  shortLabel: string;
  defaultFiat: P2PFiatCurrency;
}[] = [
  {
    code: 'Multicaixa Express',
    shortLabel: 'Multicaixa Express (AOA)',
    defaultFiat: 'AOA',
  },
  {
    code: 'Transferência Bancária AOA (BAI / BFA / Atlântico)',
    shortLabel: 'Transferência Bancária AOA (BAI / BFA / Atlântico)',
    defaultFiat: 'AOA',
  },
  {
    code: 'SEPA (EUR)',
    shortLabel: 'SEPA (EUR)',
    defaultFiat: 'EUR',
  },
  {
    code: 'Wise',
    shortLabel: 'Wise (EUR / USD)',
    defaultFiat: 'EUR',
  },
];

const AOA_BANKS = ['BAI', 'BFA', 'Banco Millennium Atlântico'];

export const P2PMarketView: React.FC<{ onBack?: () => void }> = ({ onBack }) => {
  const {
    profile,
    user,
    p2pOffers,
    userP2POrders,
    createP2POffer,
    updateP2POfferStatus,
    openP2POrder,
    markP2POrderPaid,
    releaseP2POrderEscrow,
    cancelP2POrder,
    disputeP2POrder,
    sendP2POrderMessage,
    pushToast,
  } = useApp();

  const isKycVerified = profile?.kycStatus === 'approved' || profile?.kycStatus === 'verified';

  // Marketplace Filters
  const [activeTab, setActiveTab] = useState<'buy' | 'sell'>('buy');
  const [selectedAsset, setSelectedAsset] = useState<P2PAsset>('USDT');
  const [selectedMethod, setSelectedMethod] = useState<'all' | P2PLocalPaymentMethod>('all');
  const [searchAmount, setSearchAmount] = useState<string>('');

  // Order Room & Modals
  const [activeOrderId, setActiveOrderId] = useState<string | null>(null);
  const [tradeOffer, setTradeOffer] = useState<P2POffer | null>(null);
  const [tradeFiatAmount, setTradeFiatAmount] = useState<string>('');
  const [tradeCryptoAmount, setTradeCryptoAmount] = useState<string>('');
  const [tradeSelectedMethodIdx, setTradeSelectedMethodIdx] = useState<number>(0);
  const [submittingTrade, setSubmittingTrade] = useState<boolean>(false);

  // My Orders / My Ads Modals
  const [showMyOrders, setShowMyOrders] = useState<boolean>(false);
  const [showMyAds, setShowMyAds] = useState<boolean>(false);

  // Create Ad Modal
  const [showCreateAd, setShowCreateAd] = useState<boolean>(false);
  const [adFormType, setAdFormType] = useState<'buy' | 'sell'>('sell');
  const [adAsset, setAdAsset] = useState<P2PAsset>('USDT');
  const [adMethod, setAdMethod] = useState<P2PLocalPaymentMethod>('Multicaixa Express');
  const [adFiatCurrency, setAdFiatCurrency] = useState<P2PFiatCurrency>('AOA');
  const [adPrice, setAdPrice] = useState<string>('1040');
  const [adTotalAmount, setAdTotalAmount] = useState<string>('250');
  const [adMinLimit, setAdMinLimit] = useState<string>('25000');
  const [adMaxLimit, setAdMaxLimit] = useState<string>('500000');
  const [adBankName, setAdBankName] = useState<string>('BAI');
  const [adAccountHolder, setAdAccountHolder] = useState<string>('');
  const [adIban, setAdIban] = useState<string>('AO06.');
  const [adMcxPhone, setAdMcxPhone] = useState<string>('');
  const [adWiseHandle, setAdWiseHandle] = useState<string>('');
  const [adTerms, setAdTerms] = useState<string>('');
  const [submittingAd, setSubmittingAd] = useState<boolean>(false);

  // Order Room Chat & Action States
  const [chatMessages, setChatMessages] = useState<P2PMessage[]>([]);
  const [chatInput, setChatInput] = useState<string>('');
  const [sendingMsg, setSendingMsg] = useState<boolean>(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Payment proof modal
  const [showProofModal, setShowProofModal] = useState<boolean>(false);
  const [proofRefInput, setProofRefInput] = useState<string>('');
  const [submittingProof, setSubmittingProof] = useState<boolean>(false);

  // Release confirmation modal
  const [showReleaseModal, setShowReleaseModal] = useState<boolean>(false);
  const [releaseConfirmedCheck, setReleaseConfirmedCheck] = useState<boolean>(false);
  const [submittingRelease, setSubmittingRelease] = useState<boolean>(false);

  // Inline Cancel confirmation
  const [confirmCancelOrder, setConfirmCancelOrder] = useState<boolean>(false);
  const [submittingCancel, setSubmittingCancel] = useState<boolean>(false);

  // Dispute modal
  const [showDisputeModal, setShowDisputeModal] = useState<boolean>(false);
  const [disputeReasonInput, setDisputeReasonInput] = useState<string>('');
  const [submittingDispute, setSubmittingDispute] = useState<boolean>(false);

  // 15-minute live countdown
  const [timeRemainingSec, setTimeRemainingSec] = useState<number>(900);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Active order derived from real-time userP2POrders listener
  const activeOrder = useMemo(
    () => (activeOrderId ? userP2POrders.find((o) => o.id === activeOrderId) ?? null : null),
    [userP2POrders, activeOrderId],
  );

  // Subscribe to real-time order chat messages
  useEffect(() => {
    if (!activeOrderId) {
      setChatMessages([]);
      return;
    }
    const q = query(
      collection(db, 'p2pOrders', activeOrderId, 'messages'),
      orderBy('createdAt', 'asc'),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setChatMessages(snap.docs.map((d) => ({ ...(d.data() as P2PMessage), id: d.id })));
      },
      () => {
        setChatMessages([]);
      },
    );
    return () => unsub();
  }, [activeOrderId]);

  // Countdown timer calculation (15 minutes from order creation)
  useEffect(() => {
    if (!activeOrder || activeOrder.status !== 'AWAITING_PAYMENT') {
      return;
    }
    const updateCountdown = () => {
      const expMs = activeOrder.expiresAtMs || new Date(activeOrder.expiresAt).getTime();
      const diffSec = Math.max(0, Math.floor((expMs - Date.now()) / 1000));
      setTimeRemainingSec(diffSec);
    };
    updateCountdown();
    const interval = setInterval(updateCountdown, 1000);
    return () => clearInterval(interval);
  }, [activeOrder?.id, activeOrder?.status, activeOrder?.expiresAtMs, activeOrder?.expiresAt]);

  // Auto-scroll chat
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages]);

  // Reset inline cancel toggle when changing active order
  useEffect(() => {
    setConfirmCancelOrder(false);
  }, [activeOrderId]);

  const handleCopy = (text: string, key: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
      pushToast({ type: 'info', title: 'Copiado para a área de transferência' });
    }
  };

  // Filtered offers
  const filteredOffers = useMemo(() => {
    const targetOfferType = activeTab === 'buy' ? 'sell' : 'buy';
    let list = p2pOffers.filter(
      (o) =>
        o.status === 'active' &&
        o.availableAmount > 0 &&
        o.type === targetOfferType &&
        o.asset === selectedAsset,
    );

    if (selectedMethod !== 'all') {
      list = list.filter((o) =>
        o.paymentMethods?.some((pm) => pm.code === selectedMethod),
      );
    }

    if (searchAmount.trim()) {
      const val = parseFloat(searchAmount);
      if (!Number.isNaN(val) && val > 0) {
        list = list.filter((o) => val >= o.minLimit && val <= o.maxLimit);
      }
    }

    return list.sort((a, b) =>
      activeTab === 'buy' ? a.price - b.price : b.price - a.price,
    );
  }, [p2pOffers, activeTab, selectedAsset, selectedMethod, searchAmount]);

  const myOffers = useMemo(
    () => (user ? p2pOffers.filter((o) => o.creatorId === user.uid) : []),
    [p2pOffers, user],
  );

  const pendingOrdersCount = useMemo(
    () =>
      userP2POrders.filter(
        (o) =>
          o.status === 'AWAITING_PAYMENT' ||
          o.status === 'PAID_CONFIRMED' ||
          o.status === 'DISPUTED',
      ).length,
    [userP2POrders],
  );

  // Sync default fiat & price suggestion when payment method changes in Create Ad
  const handleSelectAdMethod = (method: P2PLocalPaymentMethod) => {
    setAdMethod(method);
    if (method === 'Multicaixa Express' || method === 'Transferência Bancária AOA (BAI / BFA / Atlântico)') {
      setAdFiatCurrency('AOA');
      setAdPrice('1040');
      setAdMinLimit('25000');
      setAdMaxLimit('500000');
    } else if (method === 'SEPA (EUR)') {
      setAdFiatCurrency('EUR');
      setAdPrice('0.94');
      setAdMinLimit('25');
      setAdMaxLimit('2000');
    } else {
      setAdFiatCurrency('EUR');
      setAdPrice('0.94');
      setAdMinLimit('20');
      setAdMaxLimit('2000');
    }
  };

  // Trade modal amount calculations
  const handleFiatChange = (val: string, offer: P2POffer) => {
    setTradeFiatAmount(val);
    const num = parseFloat(val);
    if (!Number.isNaN(num) && num > 0 && offer.price > 0) {
      setTradeCryptoAmount((num / offer.price).toFixed(2));
    } else {
      setTradeCryptoAmount('');
    }
  };

  const handleCryptoChange = (val: string, offer: P2POffer) => {
    setTradeCryptoAmount(val);
    const num = parseFloat(val);
    if (!Number.isNaN(num) && num > 0) {
      setTradeFiatAmount((num * offer.price).toFixed(2));
    } else {
      setTradeFiatAmount('');
    }
  };

  const initiateTradeModal = (offer: P2POffer) => {
    setTradeOffer(offer);
    setTradeFiatAmount('');
    setTradeCryptoAmount('');
    setTradeSelectedMethodIdx(0);
  };

  const handleConfirmOpenOrder = async () => {
    if (!tradeOffer) return;
    const cryptoNum = parseFloat(tradeCryptoAmount);
    if (Number.isNaN(cryptoNum) || cryptoNum <= 0) {
      pushToast({
        type: 'error',
        title: 'Montante inválido',
        description: 'Insira um valor válido de criptomoeda.',
      });
      return;
    }

    setSubmittingTrade(true);
    try {
      const res = await openP2POrder({
        offerId: tradeOffer.id,
        amountCrypto: cryptoNum,
        paymentMethodIndex: tradeSelectedMethodIdx,
      });

      if (res.ok && res.order) {
        setTradeOffer(null);
        setActiveOrderId(res.order.id);
      }
    } finally {
      setSubmittingTrade(false);
    }
  };

  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!activeOrder || !chatInput.trim() || sendingMsg) return;

    setSendingMsg(true);
    try {
      const res = await sendP2POrderMessage(activeOrder.id, chatInput.trim());
      if (res.ok) {
        setChatInput('');
      }
    } finally {
      setSendingMsg(false);
    }
  };

  const handleConfirmPaid = async () => {
    if (!activeOrder) return;
    setSubmittingProof(true);
    try {
      const res = await markP2POrderPaid(activeOrder.id, proofRefInput.trim());
      if (res.ok) {
        setShowProofModal(false);
        setProofRefInput('');
      }
    } finally {
      setSubmittingProof(false);
    }
  };

  const handleConfirmRelease = async () => {
    if (!activeOrder || !releaseConfirmedCheck) return;
    setSubmittingRelease(true);
    try {
      const res = await releaseP2POrderEscrow(activeOrder.id);
      if (res.ok) {
        setShowReleaseModal(false);
        setReleaseConfirmedCheck(false);
      }
    } finally {
      setSubmittingRelease(false);
    }
  };

  const handleCancelOrder = async () => {
    if (!activeOrder) return;
    setSubmittingCancel(true);
    try {
      const res = await cancelP2POrder(activeOrder.id, 'Cancelado pelo comprador antes do pagamento.');
      if (res.ok) {
        setConfirmCancelOrder(false);
      }
    } finally {
      setSubmittingCancel(false);
    }
  };

  const handleConfirmDispute = async () => {
    if (!activeOrder || !disputeReasonInput.trim()) return;
    setSubmittingDispute(true);
    try {
      const res = await disputeP2POrder(activeOrder.id, disputeReasonInput.trim());
      if (res.ok) {
        setShowDisputeModal(false);
        setDisputeReasonInput('');
      }
    } finally {
      setSubmittingDispute(false);
    }
  };

  const handleCreateAdSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isKycVerified) {
      pushToast({
        type: 'warning',
        title: 'Verificação KYC obrigatória',
        description: 'Apenas contas verificadas podem publicar anúncios no Mercado P2P.',
      });
      return;
    }

    const price = parseFloat(adPrice);
    const amount = parseFloat(adTotalAmount);
    const min = parseFloat(adMinLimit);
    const max = parseFloat(adMaxLimit);

    if (
      Number.isNaN(price) ||
      price <= 0 ||
      Number.isNaN(amount) ||
      amount <= 0 ||
      Number.isNaN(min) ||
      Number.isNaN(max) ||
      max < min
    ) {
      pushToast({
        type: 'error',
        title: 'Valores inválidos',
        description: 'Preencha corretamente o preço unitário, quantidade e limites.',
      });
      return;
    }

    const holder = adAccountHolder.trim() || profile?.fullName || user?.email?.split('@')[0] || '';
    if (!holder) {
      pushToast({
        type: 'error',
        title: 'Titular obrigatório',
        description: 'Indique o nome do titular da conta de recebimento.',
      });
      return;
    }

    let detailSummary = '';
    const pmItem: P2PPaymentMethodItem = {
      code: adMethod,
      bankName:
        adMethod === 'Transferência Bancária AOA (BAI / BFA / Atlântico)'
          ? adBankName
          : adMethod,
      accountHolder: holder.toUpperCase(),
    };

    if (adMethod === 'Multicaixa Express') {
      const phone = adMcxPhone.trim();
      if (!phone) {
        pushToast({ type: 'error', title: 'Telefone MCX obrigatório' });
        return;
      }
      pmItem.mcxPhone = phone;
      detailSummary = `Multicaixa Express · Tel: ${phone} · Titular: ${pmItem.accountHolder}`;
    } else if (adMethod === 'Transferência Bancária AOA (BAI / BFA / Atlântico)' || adMethod === 'SEPA (EUR)') {
      const iban = adIban.trim();
      if (!iban || iban.length < 8) {
        pushToast({ type: 'error', title: 'IBAN inválido ou em falta' });
        return;
      }
      pmItem.iban = iban;
      detailSummary = `${pmItem.bankName} · IBAN: ${iban} · Titular: ${pmItem.accountHolder}`;
    } else {
      const handle = adWiseHandle.trim();
      if (!handle) {
        pushToast({ type: 'error', title: 'Email ou @Wisepay obrigatório' });
        return;
      }
      pmItem.wiseHandle = handle;
      detailSummary = `Wise (${adFiatCurrency}) · Conta: ${handle} · Titular: ${pmItem.accountHolder}`;
    }

    setSubmittingAd(true);
    try {
      const res = await createP2POffer({
        type: adFormType,
        asset: adAsset,
        fiatCurrency: adFiatCurrency,
        price,
        totalAmount: amount,
        minLimit: min,
        maxLimit: max,
        paymentMethods: [pmItem],
        paymentDetails: detailSummary,
        terms: adTerms.trim() || undefined,
      });

      if (res.ok) {
        setShowCreateAd(false);
      }
    } finally {
      setSubmittingAd(false);
    }
  };

  const formatSecToMinSec = (totalSec: number) => {
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const orderStatusBadgeClass = (status: string) => {
    switch (status) {
      case 'AWAITING_PAYMENT':
        return 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20';
      case 'PAID_CONFIRMED':
        return 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border-cyan-500/20';
      case 'RELEASED':
        return 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20';
      case 'DISPUTED':
        return 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20';
      default:
        return 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20';
    }
  };

  const userIsBuyer = Boolean(activeOrder && user && activeOrder.buyerId === user.uid);
  const userIsSeller = Boolean(activeOrder && user && activeOrder.sellerId === user.uid);

  const availUsdt = getWalletBalance(profile, 'USDT');
  const availUsdc = getWalletBalance(profile, 'USDC');
  const lockedUsdt = Number(profile?.lockedBalances?.USDT ?? 0);
  const lockedUsdc = Number(profile?.lockedBalances?.USDC ?? 0);

  return (
    <div className="space-y-6 pb-12">
      {profile?.accountFrozen && <FrozenAccountBanner reason={profile.freezeReason} />}
      {/* Header Banner */}
      <div className="rounded-2xl bg-gradient-to-br from-[#0A192F] via-[#0E2442] to-[#081528] p-6 lg:p-7 text-white border border-slate-800 shadow-lg">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="flex items-center gap-2.5">
              {onBack && (
                <button
                  type="button"
                  onClick={onBack}
                  className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 border border-white/20 flex items-center justify-center text-white transition shrink-0"
                  aria-label="Voltar"
                  title="Voltar"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
              )}
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-md text-xs font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Escrow Automático Firestore + Ledger Imutável</span>
              </div>
            </div>
            <h1 className="text-2xl lg:text-3xl font-display font-bold tracking-tight">
              Mercado P2P — Compra e Venda Direta
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              Negocie USDT e USDC diretamente com utilizadores verificados via Multicaixa Express, Transferência
              Bancária AOA (BAI / BFA / Atlântico), SEPA (EUR) ou Wise. Os fundos ficam retidos com segurança no Escrow.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setShowMyOrders(true)}
              className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white border border-slate-700 transition flex items-center gap-2"
            >
              <Clock className="w-4 h-4 text-emerald-400" />
              <span>As Minhas Ordens</span>
              {pendingOrdersCount > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 font-mono font-bold text-[11px] tabular-nums">
                  {pendingOrdersCount}
                </span>
              )}
            </button>

            {myOffers.length > 0 && (
              <button
                type="button"
                onClick={() => setShowMyAds(true)}
                className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white border border-slate-700 transition flex items-center gap-2"
              >
                <Users className="w-4 h-4 text-cyan-400" />
                <span>Meus Anúncios ({myOffers.length})</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setAdAccountHolder(profile?.fullName || '');
                setShowCreateAd(true);
              }}
              className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-xs font-bold text-slate-950 transition flex items-center gap-2 shadow-md"
            >
              <Plus className="w-4 h-4" />
              <span>Publicar Anúncio</span>
            </button>
          </div>
        </div>

        {/* Balance & Escrow Summary Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-6 pt-5 border-t border-slate-800/80 text-xs">
          <div>
            <span className="text-slate-400 block">Disponível USDT</span>
            <span className="font-mono font-bold text-sm text-white tabular-nums">
              {availUsdt.toLocaleString('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDT
            </span>
          </div>
          <div>
            <span className="text-slate-400 block">Disponível USDC</span>
            <span className="font-mono font-bold text-sm text-white tabular-nums">
              {availUsdc.toLocaleString('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDC
            </span>
          </div>
          <div>
            <span className="text-slate-400 block">Bloqueado em Escrow P2P</span>
            <span className="font-mono font-bold text-sm text-amber-300 tabular-nums">
              {lockedUsdt.toFixed(2)} USDT · {lockedUsdc.toFixed(2)} USDC
            </span>
          </div>
          <div className="flex items-center gap-2 text-slate-300">
            <UserCheck className={`w-4 h-4 shrink-0 ${isKycVerified ? 'text-emerald-400' : 'text-amber-400'}`} />
            <span>
              {isKycVerified
                ? 'KYC Verificado — Pode publicar anúncios'
                : 'KYC Pendente — Necessário para criar anúncios'}
            </span>
          </div>
        </div>
      </div>

      {/* Filters & Controls */}
      <div className="bg-white dark:bg-[#0A192F] rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          {/* Buy / Sell Toggle */}
          <div className="flex items-center bg-slate-100 dark:bg-slate-900 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setActiveTab('buy')}
              className={`flex-1 sm:flex-initial px-6 py-2 rounded-lg text-sm font-bold transition flex items-center justify-center gap-2 ${
                activeTab === 'buy'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <ArrowDownLeft className="w-4 h-4" />
              <span>Comprar</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('sell')}
              className={`flex-1 sm:flex-initial px-6 py-2 rounded-lg text-sm font-bold transition flex items-center justify-center gap-2 ${
                activeTab === 'sell'
                  ? 'bg-rose-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <ArrowUpRight className="w-4 h-4" />
              <span>Vender</span>
            </button>
          </div>

          {/* Asset Switcher (USDT / USDC) */}
          <div className="flex items-center gap-2">
            {(['USDT', 'USDC'] as P2PAsset[]).map((asset) => (
              <button
                key={asset}
                type="button"
                onClick={() => setSelectedAsset(asset)}
                className={`px-5 py-2 rounded-xl text-xs font-bold transition ${
                  selectedAsset === asset
                    ? 'bg-[#0A192F] text-white dark:bg-white dark:text-slate-950 shadow-sm'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {asset}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-3 border-t border-slate-100 dark:border-slate-800/70">
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
              Método de Pagamento Local
            </label>
            <select
              value={selectedMethod}
              onChange={(e) => setSelectedMethod(e.target.value as 'all' | P2PLocalPaymentMethod)}
              className="w-full text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-white px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="all">Todos os métodos de pagamento</option>
              {LOCAL_PAYMENT_METHODS.map((m) => (
                <option key={m.code} value={m.code}>
                  {m.code}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
              Filtrar por Montante (AOA / EUR / USD)
            </label>
            <input
              type="number"
              placeholder="Ex: 50000"
              value={searchAmount}
              onChange={(e) => setSearchAmount(e.target.value)}
              className="w-full text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-white px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500 font-mono"
            />
          </div>
        </div>
      </div>

      {/* Offers Feed */}
      <div className="space-y-3">
        {filteredOffers.length === 0 ? (
          <div className="bg-white dark:bg-[#0A192F] rounded-2xl border border-dashed border-slate-300 dark:border-slate-800 p-10 text-center space-y-4">
            <Users className="w-10 h-10 text-slate-400 mx-auto" />
            <div className="space-y-1">
              <h3 className="font-semibold text-slate-800 dark:text-white">
                Nenhum anúncio disponível para {activeTab === 'buy' ? 'Comprar' : 'Vender'} {selectedAsset}
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Altere o filtro de pagamento ou publique o seu próprio anúncio para começar a negociar com proteção
                Escrow automática.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setAdAccountHolder(profile?.fullName || '');
                setShowCreateAd(true);
              }}
              className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white transition inline-flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              <span>Publicar Anúncio P2P</span>
            </button>
          </div>
        ) : (
          filteredOffers.map((offer) => {
            const isMyOffer = Boolean(user && offer.creatorId === user.uid);
            return (
              <div
                key={offer.id}
                className="bg-white dark:bg-[#0A192F] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm hover:border-emerald-500/40 transition flex flex-col lg:flex-row lg:items-center justify-between gap-5"
              >
                <div className="space-y-1.5 min-w-[210px]">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 font-bold flex items-center justify-center text-xs border border-emerald-500/20">
                      {offer.creatorName.slice(0, 2).toUpperCase()}
                    </div>
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-sm text-slate-900 dark:text-white">
                          {offer.creatorName}
                        </span>
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                      </div>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {offer.tradesCount} ordens · {offer.completionRate}% conclusão · {offer.paymentTimeLimitMin || 15} min
                      </p>
                    </div>
                  </div>
                  {isMyOffer && (
                    <span className="inline-block px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                      O seu anúncio
                    </span>
                  )}
                </div>

                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Preço Fixo</div>
                  <div className="text-xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
                    {offer.price.toLocaleString('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}{' '}
                    <span className="text-xs font-semibold text-slate-500">{offer.fiatCurrency}</span>
                  </div>
                </div>

                <div className="space-y-1 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="text-slate-400">Disponível:</span>
                    <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                      {offer.availableAmount.toLocaleString('pt-PT', { minimumFractionDigits: 2 })} {offer.asset}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-slate-400">Limites:</span>
                    <span className="font-mono text-slate-700 dark:text-slate-300 tabular-nums">
                      {offer.minLimit.toLocaleString('pt-PT')} – {offer.maxLimit.toLocaleString('pt-PT')} {offer.fiatCurrency}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5 max-w-[260px]">
                  {offer.paymentMethods.map((pm, idx) => (
                    <span
                      key={idx}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700"
                    >
                      {pm.code}
                    </span>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  {isMyOffer ? (
                    <button
                      type="button"
                      onClick={() => setShowMyAds(true)}
                      className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
                    >
                      Gerir Anúncio
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => initiateTradeModal(offer)}
                      disabled={offer.availableAmount <= 0}
                      className={`px-5 py-2.5 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 shadow-sm ${
                        activeTab === 'buy'
                          ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                          : 'bg-rose-600 hover:bg-rose-500 text-white'
                      }`}
                    >
                      {activeTab === 'buy' ? (
                        <>
                          <ArrowDownLeft className="w-4 h-4" />
                          <span>Comprar {offer.asset}</span>
                        </>
                      ) : (
                        <>
                          <ArrowUpRight className="w-4 h-4" />
                          <span>Vender {offer.asset}</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* ================================================================= */}
      {/* TRADE INITIATION MODAL                                            */}
      {/* ================================================================= */}
      {tradeOffer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="bg-white dark:bg-[#0A192F] rounded-2xl border border-slate-200 dark:border-slate-800 max-w-lg w-full p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
                  {activeTab === 'buy' ? 'Comprar' : 'Vender'} {tradeOffer.asset}
                </h3>
                <p className="text-xs text-slate-500">
                  Contraparte: {tradeOffer.creatorName} · Prazo: 15 minutos
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTradeOffer(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 bg-slate-50 dark:bg-slate-900/60 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 text-xs">
              <div>
                <span className="text-slate-400 block text-[11px]">Preço Unitário</span>
                <span className="font-bold font-mono text-slate-900 dark:text-white text-sm tabular-nums">
                  {tradeOffer.price.toLocaleString('pt-PT', { minimumFractionDigits: 2 })} {tradeOffer.fiatCurrency}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block text-[11px]">Limites da Ordem</span>
                <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                  {tradeOffer.minLimit.toLocaleString('pt-PT')} – {tradeOffer.maxLimit.toLocaleString('pt-PT')}{' '}
                  {tradeOffer.fiatCurrency}
                </span>
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {activeTab === 'buy'
                    ? `Montante a Pagar (${tradeOffer.fiatCurrency})`
                    : `Montante a Receber (${tradeOffer.fiatCurrency})`}
                </label>
                <div className="relative">
                  <input
                    type="number"
                    placeholder="0.00"
                    value={tradeFiatAmount}
                    onChange={(e) => handleFiatChange(e.target.value, tradeOffer)}
                    className="w-full text-base font-bold rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-4 py-2.5 pr-16 font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <span className="absolute right-4 top-3 text-xs font-bold text-slate-400">
                    {tradeOffer.fiatCurrency}
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {activeTab === 'buy'
                    ? `Recebe em ${tradeOffer.asset}`
                    : `Vende em ${tradeOffer.asset} (bloqueado no Escrow)`}
                </label>
                <div className="relative">
                  <input
                    type="number"
                    placeholder="0.00"
                    value={tradeCryptoAmount}
                    onChange={(e) => handleCryptoChange(e.target.value, tradeOffer)}
                    className="w-full text-base font-bold rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-4 py-2.5 pr-16 font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <span className="absolute right-4 top-3 text-xs font-bold text-emerald-500">
                    {tradeOffer.asset}
                  </span>
                </div>
                {activeTab === 'sell' && (
                  <p className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
                    O teu saldo disponível: {getWalletBalance(profile, tradeOffer.asset).toFixed(2)} {tradeOffer.asset}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Método de Pagamento
                </label>
                <div className="space-y-2">
                  {tradeOffer.paymentMethods.map((pm, idx) => (
                    <label
                      key={idx}
                      className={`flex items-center justify-between p-3 rounded-xl border cursor-pointer text-xs ${
                        tradeSelectedMethodIdx === idx
                          ? 'border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/20'
                          : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <input
                          type="radio"
                          name="p2p_trade_pm"
                          checked={tradeSelectedMethodIdx === idx}
                          onChange={() => setTradeSelectedMethodIdx(idx)}
                          className="accent-emerald-600"
                        />
                        <div>
                          <div className="font-bold text-slate-900 dark:text-white">{pm.code}</div>
                          <div className="text-[11px] text-slate-500">
                            {pm.bankName} · {pm.accountHolder}
                          </div>
                        </div>
                      </div>
                    </label>
                  ))}
                </div>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-xs flex gap-2">
              <Lock className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Ao abrir a ordem, o valor em {tradeOffer.asset} do vendedor é bloqueado automaticamente em Escrow no
                Ledger até à confirmação final.
              </span>
            </div>

            <div className="flex items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => setTradeOffer(null)}
                className="w-1/2 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmOpenOrder}
                disabled={submittingTrade || !tradeCryptoAmount || parseFloat(tradeCryptoAmount) <= 0}
                className="w-1/2 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white transition flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {submittingTrade ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <>
                    <Lock className="w-3.5 h-3.5" />
                    <span>Abrir Ordem Escrow</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* REAL-TIME ORDER ROOM                                              */}
      {/* ================================================================= */}
      {activeOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-6 overflow-y-auto">
          <div className="bg-white dark:bg-[#0A192F] rounded-2xl border border-slate-200 dark:border-slate-800 max-w-4xl w-full p-5 sm:p-7 shadow-2xl space-y-5 max-h-[92vh] overflow-y-auto">
            {/* Order Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="font-mono text-xs text-slate-400">#{activeOrder.id}</span>
                  <span
                    className={`px-2.5 py-0.5 rounded-md text-xs font-bold border ${orderStatusBadgeClass(
                      activeOrder.status,
                    )}`}
                  >
                    {statusLabelPt(activeOrder.status)}
                  </span>
                </div>
                <h2 className="text-xl font-display font-bold text-slate-900 dark:text-white">
                  {userIsBuyer ? 'Comprar' : 'Vender'} {activeOrder.cryptoAmount} {activeOrder.asset}
                </h2>
                <p className="text-xs text-slate-500">
                  Comprador: {activeOrder.buyerName} · Vendedor: {activeOrder.sellerName}
                </p>
              </div>

              <div className="flex items-center gap-3 self-start sm:self-auto">
                {activeOrder.status === 'AWAITING_PAYMENT' && (
                  <div
                    className={`flex items-center gap-2.5 px-3.5 py-2 rounded-xl border ${
                      timeRemainingSec < 180
                        ? 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400'
                        : 'bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <Clock className="w-4 h-4 shrink-0" />
                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-slate-400">Prazo 15 min</div>
                      <div className="text-base font-mono font-bold tabular-nums">
                        {formatSecToMinSec(timeRemainingSec)}
                      </div>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setActiveOrderId(null)}
                  className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Left Column: Summary, Payment Details & Actions */}
              <div className="lg:col-span-7 space-y-4">
                <div className="bg-slate-50 dark:bg-slate-900/60 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                  <div className="flex justify-between items-center">
                    <span className="text-slate-500">Montante a transferir:</span>
                    <span className="text-base font-bold font-mono text-slate-900 dark:text-white tabular-nums">
                      {activeOrder.fiatAmount.toLocaleString('pt-PT', { minimumFractionDigits: 2 })}{' '}
                      {activeOrder.fiatCurrency}
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-slate-500">Cripto bloqueada no Escrow:</span>
                    <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                      {activeOrder.cryptoAmount} {activeOrder.asset}
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-slate-500">Taxa acordada:</span>
                    <span className="font-mono text-slate-700 dark:text-slate-300 tabular-nums">
                      1 {activeOrder.asset} = {activeOrder.price.toLocaleString('pt-PT')} {activeOrder.fiatCurrency}
                    </span>
                  </div>
                </div>

                {/* Receiving Coordinates */}
                <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900 dark:text-white uppercase tracking-wider text-[11px]">
                      Dados de Pagamento ({activeOrder.paymentMethod.code})
                    </span>
                    <span className="text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5" /> Escrow Ativo
                    </span>
                  </div>

                  <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-slate-400">Banco / Canal:</span>
                      <span className="font-semibold">{activeOrder.paymentMethod.bankName}</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-400">Titular:</span>
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold">{activeOrder.paymentMethod.accountHolder}</span>
                        <button
                          type="button"
                          onClick={() => handleCopy(activeOrder.paymentMethod.accountHolder, 'holder')}
                          className="text-slate-400 hover:text-emerald-500"
                        >
                          {copiedKey === 'holder' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>
                    {activeOrder.paymentMethod.iban && (
                      <div className="flex justify-between items-center gap-2">
                        <span className="text-slate-400">IBAN:</span>
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-semibold">{activeOrder.paymentMethod.iban}</span>
                          <button
                            type="button"
                            onClick={() => handleCopy(activeOrder.paymentMethod.iban!, 'iban')}
                            className="text-slate-400 hover:text-emerald-500"
                          >
                            {copiedKey === 'iban' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>
                    )}
                    {activeOrder.paymentMethod.mcxPhone && (
                      <div className="flex justify-between items-center gap-2">
                        <span className="text-slate-400">Telefone MCX:</span>
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-semibold">{activeOrder.paymentMethod.mcxPhone}</span>
                          <button
                            type="button"
                            onClick={() => handleCopy(activeOrder.paymentMethod.mcxPhone!, 'mcx')}
                            className="text-slate-400 hover:text-emerald-500"
                          >
                            {copiedKey === 'mcx' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>
                    )}
                    {activeOrder.paymentMethod.wiseHandle && (
                      <div className="flex justify-between items-center gap-2">
                        <span className="text-slate-400">Conta Wise:</span>
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-semibold">{activeOrder.paymentMethod.wiseHandle}</span>
                          <button
                            type="button"
                            onClick={() => handleCopy(activeOrder.paymentMethod.wiseHandle!, 'wise')}
                            className="text-slate-400 hover:text-emerald-500"
                          >
                            {copiedKey === 'wise' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>
                    )}
                    {activeOrder.paymentProofRef && (
                      <div className="flex justify-between items-center pt-1 border-t border-slate-200 dark:border-slate-700">
                        <span className="text-slate-400">Ref. Pagamento:</span>
                        <span className="font-mono text-cyan-600 dark:text-cyan-400 font-semibold">
                          {activeOrder.paymentProofRef}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Action Buttons */}
                <div className="space-y-2.5">
                  {activeOrder.status === 'AWAITING_PAYMENT' && userIsBuyer && (
                    <div className="flex flex-wrap gap-2.5">
                      <button
                        type="button"
                        onClick={() => setShowProofModal(true)}
                        className="flex-1 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition flex items-center justify-center gap-2"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Já Paguei</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmCancelOrder((v) => !v)}
                        className="py-2.5 px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
                      >
                        Cancelar Ordem
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowDisputeModal(true)}
                        className="py-2.5 px-4 rounded-xl border border-purple-500/40 text-purple-600 dark:text-purple-400 text-xs font-semibold hover:bg-purple-500/10 transition flex items-center gap-1.5"
                      >
                        <ShieldAlert className="w-4 h-4" />
                        <span>Abrir Disputa</span>
                      </button>
                    </div>
                  )}

                  {confirmCancelOrder && activeOrder.status === 'AWAITING_PAYMENT' && userIsBuyer && (
                    <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-rose-800 dark:text-rose-200 font-medium">
                        Confirmar cancelamento? A cripto será devolvida ao vendedor.
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmCancelOrder(false)}
                          className="px-3 py-1 rounded-lg border border-slate-300 dark:border-slate-700"
                        >
                          Voltar
                        </button>
                        <button
                          type="button"
                          onClick={handleCancelOrder}
                          disabled={submittingCancel}
                          className="px-3 py-1 rounded-lg bg-rose-600 text-white font-bold disabled:opacity-50"
                        >
                          {submittingCancel ? 'A cancelar...' : 'Confirmar'}
                        </button>
                      </div>
                    </div>
                  )}

                  {activeOrder.status === 'PAID_CONFIRMED' && userIsBuyer && (
                    <div className="p-3.5 rounded-xl bg-cyan-50 dark:bg-cyan-950/30 border border-cyan-200 dark:border-cyan-900 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <span className="text-cyan-800 dark:text-cyan-200 font-medium">
                        Pagamento marcado como efetuado. A aguardar libertação do vendedor.
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowDisputeModal(true)}
                        className="px-3.5 py-2 rounded-lg bg-purple-600 text-white font-bold flex items-center gap-1.5"
                      >
                        <ShieldAlert className="w-3.5 h-3.5" />
                        <span>Abrir Disputa</span>
                      </button>
                    </div>
                  )}

                  {(activeOrder.status === 'AWAITING_PAYMENT' || activeOrder.status === 'PAID_CONFIRMED') &&
                    userIsSeller && (
                      <div className="flex flex-wrap gap-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            setReleaseConfirmedCheck(false);
                            setShowReleaseModal(true);
                          }}
                          className="flex-1 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition flex items-center justify-center gap-2"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Liberar Cripto</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowDisputeModal(true)}
                          className="py-2.5 px-4 rounded-xl border border-purple-500/40 text-purple-600 dark:text-purple-400 text-xs font-semibold hover:bg-purple-500/10 transition flex items-center gap-1.5"
                        >
                          <ShieldAlert className="w-4 h-4" />
                          <span>Abrir Disputa</span>
                        </button>
                      </div>
                    )}

                  {activeOrder.status === 'DISPUTED' && (
                    <div className="p-3.5 rounded-xl bg-purple-50 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-900 text-xs text-purple-800 dark:text-purple-200 space-y-1">
                      <div className="font-bold flex items-center gap-1.5">
                        <ShieldAlert className="w-4 h-4" />
                        <span>Ordem em Disputa — Mediação do Administrador</span>
                      </div>
                      <p>Motivo: {activeOrder.disputeReason || 'Em análise pelo Painel Master Admin.'}</p>
                    </div>
                  )}

                  {activeOrder.status === 'RELEASED' && (
                    <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-200 font-semibold flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>
                        Ordem concluída! {activeOrder.cryptoAmount} {activeOrder.asset} libertados com registo no
                        Ledger.
                      </span>
                    </div>
                  )}

                  {activeOrder.status === 'CANCELLED' && (
                    <div className="p-3.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
                      Ordem cancelada ({activeOrder.cancelledReason || 'Escrow devolvido ao vendedor'}).
                    </div>
                  )}
                </div>
              </div>

              {/* Right Column: Real-Time Order Chat */}
              <div className="lg:col-span-5 flex flex-col h-[420px] rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07111F] overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A192F] flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-emerald-500" />
                  <span className="text-xs font-bold text-slate-900 dark:text-white">
                    Chat Interno da Ordem (Tempo Real)
                  </span>
                </div>

                <div className="flex-1 p-3.5 overflow-y-auto space-y-2.5 text-xs">
                  {chatMessages.map((msg) => {
                    const isMine = user && msg.senderId === user.uid;
                    if (msg.isSystem || msg.senderId === 'system' || msg.senderId === 'admin') {
                      return (
                        <div
                          key={msg.id}
                          className="p-2.5 rounded-lg bg-slate-200/70 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 text-[11px] leading-relaxed"
                        >
                          <span className="font-bold block text-[10px] text-emerald-600 dark:text-emerald-400 mb-0.5">
                            {msg.senderName}
                          </span>
                          {msg.text}
                        </div>
                      );
                    }
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col max-w-[85%] ${isMine ? 'ml-auto items-end' : 'mr-auto items-start'}`}
                      >
                        <span className="text-[10px] text-slate-400 mb-0.5 px-1">{msg.senderName}</span>
                        <div
                          className={`px-3 py-2 rounded-xl leading-relaxed ${
                            isMine
                              ? 'bg-emerald-600 text-white'
                              : 'bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {msg.text}
                        </div>
                      </div>
                    );
                  })}
                  <div ref={messagesEndRef} />
                </div>

                <form
                  onSubmit={handleSendMessage}
                  className="p-2.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A192F] flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder="Escreva uma mensagem ou referência..."
                    className="flex-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] text-xs focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  />
                  <button
                    type="submit"
                    disabled={sendingMsg || !chatInput.trim()}
                    className="p-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 transition"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </form>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* PROOF MODAL ("JÁ PAGUEI")                                         */}
      {/* ================================================================= */}
      {showProofModal && activeOrder && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4">
          <div className="bg-white dark:bg-[#0A192F] rounded-2xl border border-slate-200 dark:border-slate-800 max-w-md w-full p-6 space-y-4 shadow-2xl">
            <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
              Confirmar Pagamento Efetuado
            </h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              Confirme apenas depois de concluir a transferência de{' '}
              <strong>
                {activeOrder.fiatAmount.toLocaleString('pt-PT')} {activeOrder.fiatCurrency}
              </strong>{' '}
              via {activeOrder.paymentMethod.code}.
            </p>
            <div>
              <label className="block text-xs font-semibold mb-1 text-slate-700 dark:text-slate-300">
                Referência / Nº do Comprovativo (opcional)
              </label>
              <input
                type="text"
                value={proofRefInput}
                onChange={(e) => setProofRefInput(e.target.value)}
                placeholder="Ex.: MCX-984210 / Ref. Bancária"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-mono"
              />
            </div>
            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowProofModal(false)}
                className="w-1/2 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
              >
                Voltar
              </button>
              <button
                type="button"
                onClick={handleConfirmPaid}
                disabled={submittingProof}
                className="w-1/2 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-bold disabled:opacity-50"
              >
                {submittingProof ? 'A enviar...' : 'Confirmar "Já Paguei"'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* RELEASE ESCROW MODAL ("LIBERAR CRIPTO")                           */}
      {/* ================================================================= */}
      {showReleaseModal && activeOrder && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4">
          <div className="bg-white dark:bg-[#0A192F] rounded-2xl border border-slate-200 dark:border-slate-800 max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-2 text-amber-500">
              <AlertTriangle className="w-5 h-5" />
              <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
                Libertar {activeOrder.cryptoAmount} {activeOrder.asset}
              </h3>
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">
              Verifique a sua conta bancária, Multicaixa Express, SEPA ou Wise antes de libertar. Esta operação deduz do
              seu saldo bloqueado e credita o comprador de forma irreversível no Ledger.
            </p>
            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={releaseConfirmedCheck}
                onChange={(e) => setReleaseConfirmedCheck(e.target.checked)}
                className="mt-0.5 accent-emerald-600"
              />
              <span>
                Confirmo que já recebi{' '}
                <strong>
                  {activeOrder.fiatAmount.toLocaleString('pt-PT')} {activeOrder.fiatCurrency}
                </strong>{' '}
                na minha conta.
              </span>
            </label>
            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowReleaseModal(false)}
                className="w-1/2 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmRelease}
                disabled={!releaseConfirmedCheck || submittingRelease}
                className="w-1/2 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-bold disabled:opacity-50"
              >
                {submittingRelease ? 'A libertar...' : 'Liberar Cripto'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* DISPUTE MODAL                                                     */}
      {/* ================================================================= */}
      {showDisputeModal && activeOrder && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4">
          <div className="bg-white dark:bg-[#0A192F] rounded-2xl border border-slate-200 dark:border-slate-800 max-w-md w-full p-6 space-y-4 shadow-2xl">
            <h3 className="font-display font-bold text-base text-slate-900 dark:text-white flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 text-purple-500" />
              <span>Abrir Disputa Administrativa</span>
            </h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              Os fundos continuam bloqueados no Escrow enquanto o Administrador analisa o histórico e os comprovativos.
            </p>
            <textarea
              rows={3}
              value={disputeReasonInput}
              onChange={(e) => setDisputeReasonInput(e.target.value)}
              placeholder="Descreva o problema (ex.: paguei via MCX mas o vendedor não libertou)..."
              className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
            />
            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => setShowDisputeModal(false)}
                className="w-1/2 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
              >
                Voltar
              </button>
              <button
                type="button"
                onClick={handleConfirmDispute}
                disabled={submittingDispute || !disputeReasonInput.trim()}
                className="w-1/2 py-2.5 rounded-xl bg-purple-600 text-white text-xs font-bold disabled:opacity-50"
              >
                {submittingDispute ? 'A enviar...' : 'Enviar para Disputa'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MY ORDERS MODAL                                                   */}
      {/* ================================================================= */}
      {showMyOrders && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 overflow-y-auto">
          <div className="bg-white dark:bg-[#0A192F] rounded-2xl border border-slate-200 dark:border-slate-800 max-w-2xl w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
                As Minhas Ordens P2P ({userP2POrders.length})
              </h3>
              <button
                type="button"
                onClick={() => setShowMyOrders(false)}
                className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {userP2POrders.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">Ainda não participou em nenhuma ordem P2P.</p>
            ) : (
              <div className="space-y-2.5 max-h-[60vh] overflow-y-auto pr-1">
                {userP2POrders.map((ord) => {
                  const amBuyer = user && ord.buyerId === user.uid;
                  return (
                    <button
                      key={ord.id}
                      type="button"
                      onClick={() => {
                        setShowMyOrders(false);
                        setActiveOrderId(ord.id);
                      }}
                      className="w-full text-left p-4 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-emerald-500/40 bg-slate-50 dark:bg-slate-900/50 transition flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-xs text-slate-900 dark:text-white">
                            {amBuyer ? 'Compra' : 'Venda'} de {ord.cryptoAmount} {ord.asset}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold border ${orderStatusBadgeClass(
                              ord.status,
                            )}`}
                          >
                            {statusLabelPt(ord.status)}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500">
                          {ord.paymentMethod.code} · {amBuyer ? `Vendedor: ${ord.sellerName}` : `Comprador: ${ord.buyerName}`}
                        </p>
                      </div>
                      <div className="text-right">
                        <div className="font-mono font-bold text-sm text-slate-900 dark:text-white tabular-nums">
                          {ord.fiatAmount.toLocaleString('pt-PT')} {ord.fiatCurrency}
                        </div>
                        <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">
                          Abrir sala →
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MY ADS MODAL                                                      */}
      {/* ================================================================= */}
      {showMyAds && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 overflow-y-auto">
          <div className="bg-white dark:bg-[#0A192F] rounded-2xl border border-slate-200 dark:border-slate-800 max-w-2xl w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
                Os Meus Anúncios P2P ({myOffers.length})
              </h3>
              <button
                type="button"
                onClick={() => setShowMyAds(false)}
                className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-1">
              {myOffers.map((off) => (
                <div
                  key={off.id}
                  className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1">
                    <div className="font-bold text-slate-900 dark:text-white">
                      {off.type === 'sell' ? 'Venda' : 'Compra'} · {off.availableAmount}/{off.totalAmount} {off.asset} a{' '}
                      <span className="font-mono">
                        {off.price} {off.fiatCurrency}
                      </span>
                    </div>
                    <div className="text-slate-500">{off.paymentDetails}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    {off.status === 'active' ? (
                      <button
                        type="button"
                        onClick={() => void updateP2POfferStatus(off.id, 'paused')}
                        className="px-3 py-1.5 rounded-lg border border-amber-500/40 text-amber-600 dark:text-amber-400 font-semibold flex items-center gap-1"
                      >
                        <PauseCircle className="w-3.5 h-3.5" /> Pausar
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void updateP2POfferStatus(off.id, 'active')}
                        className="px-3 py-1.5 rounded-lg border border-emerald-500/40 text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1"
                      >
                        <PlayCircle className="w-3.5 h-3.5" /> Ativar
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void updateP2POfferStatus(off.id, 'cancelled')}
                      className="px-3 py-1.5 rounded-lg border border-rose-500/40 text-rose-600 dark:text-rose-400 font-semibold flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Encerrar
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* CREATE AD MODAL                                                   */}
      {/* ================================================================= */}
      {showCreateAd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="bg-white dark:bg-[#0A192F] rounded-2xl border border-slate-200 dark:border-slate-800 max-w-xl w-full p-6 space-y-5 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
                Publicar Anúncio no Mercado P2P
              </h3>
              <button
                type="button"
                onClick={() => setShowCreateAd(false)}
                className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {!isKycVerified && (
              <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-xs flex items-start gap-2.5">
                <Shield className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">KYC Verificado Obrigatório</p>
                  <p className="mt-0.5">
                    Apenas utilizadores com KYC aprovado podem publicar anúncios no Mercado P2P. Conclua a verificação
                    em Conta &amp; KYC.
                  </p>
                </div>
              </div>
            )}

            <form onSubmit={handleCreateAdSubmit} className="space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1 text-slate-600 dark:text-slate-300">Tipo de Anúncio</label>
                  <select
                    value={adFormType}
                    onChange={(e) => setAdFormType(e.target.value as 'buy' | 'sell')}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    <option value="sell">Vender Cripto (Recebo Fiat)</option>
                    <option value="buy">Comprar Cripto (Pago Fiat)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1 text-slate-600 dark:text-slate-300">Criptomoeda</label>
                  <select
                    value={adAsset}
                    onChange={(e) => setAdAsset(e.target.value as P2PAsset)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    <option value="USDT">USDT</option>
                    <option value="USDC">USDC</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1 text-slate-600 dark:text-slate-300">
                    Método de Pagamento
                  </label>
                  <select
                    value={adMethod}
                    onChange={(e) => handleSelectAdMethod(e.target.value as P2PLocalPaymentMethod)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    {LOCAL_PAYMENT_METHODS.map((m) => (
                      <option key={m.code} value={m.code}>
                        {m.code}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold mb-1 text-slate-600 dark:text-slate-300">Moeda Local</label>
                  <select
                    value={adFiatCurrency}
                    onChange={(e) => setAdFiatCurrency(e.target.value as P2PFiatCurrency)}
                    disabled={adMethod !== 'Wise'}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-70"
                  >
                    <option value="AOA">AOA (Kwanza)</option>
                    <option value="EUR">EUR (Euro)</option>
                    <option value="USD">USD (Dólar)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1 text-slate-600 dark:text-slate-300">
                    Preço Fixo ({adFiatCurrency} / {adAsset})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={adPrice}
                    onChange={(e) => setAdPrice(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1 text-slate-600 dark:text-slate-300">
                    Quantidade Total ({adAsset})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={adTotalAmount}
                    onChange={(e) => setAdTotalAmount(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1 text-slate-600 dark:text-slate-300">
                    Limite Mínimo ({adFiatCurrency})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={adMinLimit}
                    onChange={(e) => setAdMinLimit(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1 text-slate-600 dark:text-slate-300">
                    Limite Máximo ({adFiatCurrency})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={adMaxLimit}
                    onChange={(e) => setAdMaxLimit(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                  />
                </div>
              </div>

              {/* Payment Receiving Details */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-3">
                <p className="font-bold text-slate-800 dark:text-slate-200">Dados de Recebimento / Conta</p>

                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Nome do Titular</label>
                  <input
                    type="text"
                    required
                    value={adAccountHolder}
                    onChange={(e) => setAdAccountHolder(e.target.value)}
                    placeholder="Nome completo conforme KYC"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>

                {adMethod === 'Transferência Bancária AOA (BAI / BFA / Atlântico)' && (
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Banco Angolano</label>
                    <select
                      value={adBankName}
                      onChange={(e) => setAdBankName(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      {AOA_BANKS.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {adMethod === 'Multicaixa Express' && (
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Nº Telefone Multicaixa Express</label>
                    <input
                      type="text"
                      required
                      value={adMcxPhone}
                      onChange={(e) => setAdMcxPhone(e.target.value)}
                      placeholder="Ex.: +244 923 000 000"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                    />
                  </div>
                )}

                {(adMethod === 'Transferência Bancária AOA (BAI / BFA / Atlântico)' || adMethod === 'SEPA (EUR)') && (
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">IBAN</label>
                    <input
                      type="text"
                      required
                      value={adIban}
                      onChange={(e) => setAdIban(e.target.value)}
                      placeholder={adMethod === 'SEPA (EUR)' ? 'Ex.: PT50...' : 'Ex.: AO06...'}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                    />
                  </div>
                )}

                {adMethod === 'Wise' && (
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Email Wise ou @Wisepay</label>
                    <input
                      type="text"
                      required
                      value={adWiseHandle}
                      onChange={(e) => setAdWiseHandle(e.target.value)}
                      placeholder="Ex.: nome@email.com ou @usuario"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block font-semibold mb-1 text-slate-600 dark:text-slate-300">
                  Termos e Instruções (opcional)
                </label>
                <textarea
                  rows={2}
                  value={adTerms}
                  onChange={(e) => setAdTerms(e.target.value)}
                  placeholder="Ex.: Aceito apenas transferências do próprio titular."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>

              <div className="flex items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateAd(false)}
                  className="w-1/2 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submittingAd || !isKycVerified}
                  className="w-1/2 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold disabled:opacity-50 transition"
                >
                  {submittingAd ? 'A publicar...' : 'Publicar Anúncio'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
