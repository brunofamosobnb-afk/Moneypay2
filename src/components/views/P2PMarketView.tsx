import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  DollarSign,
  Filter,
  Lock,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  Shield,
  ShieldCheck,
  TrendingUp,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import {
  P2POffer,
  P2POrder,
  P2PMessage,
  P2PAngolaBankCode,
  P2PPaymentMethodItem,
  CryptoCode,
} from '../../types';

const ANGOLA_BANKS: { code: P2PAngolaBankCode; name: string }[] = [
  { code: 'BAI', name: 'Banco Angolano de Investimentos (BAI)' },
  { code: 'BFA', name: 'Banco de Fomento Angola (BFA)' },
  { code: 'Banco Atlântico', name: 'Banco Millennium Atlântico' },
  { code: 'BIC', name: 'Banco BIC Angola' },
  { code: 'Multicaixa Express', name: 'Multicaixa Express (MCX)' },
  { code: 'Banco Sol', name: 'Banco Sol' },
  { code: 'Standard Bank', name: 'Standard Bank Angola' },
  { code: 'Outro Banco', name: 'Outro Banco Angolano' },
];

export const P2PMarketView: React.FC = () => {
  const {
    profile,
    user,
    p2pOffers,
    userP2POrders,
    fetchP2POffers,
    fetchUserP2POrders,
    createP2POffer,
    openP2POrder,
    getP2POrder,
    markP2POrderPaid,
    releaseP2POrderEscrow,
    cancelP2POrder,
    disputeP2POrder,
    fetchP2POrderMessages,
    sendP2POrderMessage,
    pushToast,
  } = useApp();

  // Filters state
  const [activeTab, setActiveTab] = useState<'buy' | 'sell'>('buy'); // Buy means user pays AOA to get crypto
  const [selectedAsset, setSelectedAsset] = useState<CryptoCode>('USDT');
  const [selectedBank, setSelectedBank] = useState<string>('all');
  const [searchAmountAoa, setSearchAmountAoa] = useState<string>('');
  const [loadingOffers, setLoadingOffers] = useState<boolean>(false);

  // Active Order Room & Modals state
  const [activeOrder, setActiveOrder] = useState<P2POrder | null>(null);
  const [tradeOffer, setTradeOffer] = useState<P2POffer | null>(null);
  const [tradeAmountAoa, setTradeAmountAoa] = useState<string>('');
  const [tradeCryptoAmount, setTradeCryptoAmount] = useState<string>('');
  const [tradeSelectedBankIdx, setTradeSelectedBankIdx] = useState<number>(0);
  const [submittingTrade, setSubmittingTrade] = useState<boolean>(false);

  // My Orders modal
  const [showMyOrders, setShowMyOrders] = useState<boolean>(false);

  // Create Ad Modal state
  const [showCreateAd, setShowCreateAd] = useState<boolean>(false);
  const [adFormType, setAdFormType] = useState<'buy' | 'sell'>('sell');
  const [adAsset, setAdAsset] = useState<'USDT' | 'USD' | 'BTC'>('USDT');
  const [adPriceAoa, setAdPriceAoa] = useState<string>('1020');
  const [adTotalAmount, setAdTotalAmount] = useState<string>('500');
  const [adMinAoa, setAdMinAoa] = useState<string>('25000');
  const [adMaxAoa, setAdMaxAoa] = useState<string>('1500000');
  const [adBankCode, setAdBankCode] = useState<P2PAngolaBankCode>('BAI');
  const [adAccountHolder, setAdAccountHolder] = useState<string>('');
  const [adIban, setAdIban] = useState<string>('AO06.');
  const [adMcxPhone, setAdMcxPhone] = useState<string>('');
  const [adTerms, setAdTerms] = useState<string>('');
  const [submittingAd, setSubmittingAd] = useState<boolean>(false);

  // Order Room Chat & Actions
  const [chatMessages, setChatMessages] = useState<P2PMessage[]>([]);
  const [chatInput, setChatInput] = useState<string>('');
  const [sendingMsg, setSendingMsg] = useState<boolean>(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Payment proof modal
  const [showProofModal, setShowProofModal] = useState<boolean>(false);
  const [proofRefInput, setProofRefInput] = useState<string>('');
  const [submittingProof, setSubmittingProof] = useState<boolean>(false);

  // Release confirmation safety modal
  const [showReleaseModal, setShowReleaseModal] = useState<boolean>(false);
  const [releaseConfirmedCheck, setReleaseConfirmedCheck] = useState<boolean>(false);
  const [submittingRelease, setSubmittingRelease] = useState<boolean>(false);

  // Dispute modal
  const [showDisputeModal, setShowDisputeModal] = useState<boolean>(false);
  const [disputeReasonInput, setDisputeReasonInput] = useState<string>('');
  const [submittingDispute, setSubmittingDispute] = useState<boolean>(false);

  // Live 20-min countdown
  const [timeRemainingSec, setTimeRemainingSec] = useState<number>(1200);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Initial load
  useEffect(() => {
    loadOffers();
    fetchUserP2POrders();
  }, [activeTab, selectedAsset, selectedBank]);

  const loadOffers = async () => {
    setLoadingOffers(true);
    try {
      // In P2P: If user wants to "Buy" crypto, they look for creators who are "Selling" crypto (offer.type === 'sell')
      // If user wants to "Sell" crypto, they look for creators who are "Buying" crypto (offer.type === 'buy')
      const targetOfferType = activeTab === 'buy' ? 'sell' : 'buy';
      await fetchP2POffers({
        type: targetOfferType,
        asset: selectedAsset,
        bank: selectedBank === 'all' ? undefined : selectedBank,
      });
    } finally {
      setLoadingOffers(false);
    }
  };

  // Poll active order state & chat messages
  useEffect(() => {
    if (!activeOrder) return;
    let timer: NodeJS.Timeout;

    const refreshOrderData = async () => {
      const updated = await getP2POrder(activeOrder.id);
      if (updated) {
        setActiveOrder(updated);
      }
      const msgs = await fetchP2POrderMessages(activeOrder.id);
      setChatMessages(msgs);
    };

    refreshOrderData();
    timer = setInterval(refreshOrderData, 4000);
    return () => clearInterval(timer);
  }, [activeOrder?.id]);

  // Countdown timer calculation
  useEffect(() => {
    if (!activeOrder || activeOrder.status !== 'awaiting_payment') {
      return;
    }
    const updateCountdown = () => {
      const exp = new Date(activeOrder.expiresAt).getTime();
      const now = Date.now();
      const diffSec = Math.max(0, Math.floor((exp - now) / 1000));
      setTimeRemainingSec(diffSec);
    };

    updateCountdown();
    const interval = setInterval(updateCountdown, 1000);
    return () => clearInterval(interval);
  }, [activeOrder?.id, activeOrder?.status, activeOrder?.expiresAt]);

  // Scroll chat to bottom
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages]);

  // Copy helper with feedback
  const handleCopy = (text: string, key: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
      pushToast({ type: 'info', title: 'Copiado para a área de transferência!' });
    }
  };

  // Filter offers by optional amount search
  const filteredOffers = useMemo(() => {
    let list = p2pOffers;
    if (searchAmountAoa) {
      const val = parseFloat(searchAmountAoa);
      if (!isNaN(val) && val > 0) {
        list = list.filter((o) => val >= o.minAoa && val <= o.maxAoa);
      }
    }
    return list;
  }, [p2pOffers, searchAmountAoa]);

  // Active user pending orders count
  const pendingOrdersCount = useMemo(() => {
    return userP2POrders.filter(
      (o) => o.status === 'awaiting_payment' || o.status === 'paid' || o.status === 'disputed',
    ).length;
  }, [userP2POrders]);

  // Handle Trade Calculation in Trade Modal
  const handleAoaChange = (aoaVal: string, offer: P2POffer) => {
    setTradeAmountAoa(aoaVal);
    const num = parseFloat(aoaVal);
    if (!isNaN(num) && num > 0 && offer.priceAoa > 0) {
      setTradeCryptoAmount((num / offer.priceAoa).toFixed(4));
    } else {
      setTradeCryptoAmount('');
    }
  };

  const handleCryptoChange = (cryptoVal: string, offer: P2POffer) => {
    setTradeCryptoAmount(cryptoVal);
    const num = parseFloat(cryptoVal);
    if (!isNaN(num) && num > 0) {
      setTradeAmountAoa(Math.round(num * offer.priceAoa).toString());
    } else {
      setTradeAmountAoa('');
    }
  };

  // Open Trade Modal
  const initiateTradeModal = (offer: P2POffer) => {
    setTradeOffer(offer);
    setTradeAmountAoa('');
    setTradeCryptoAmount('');
    setTradeSelectedBankIdx(0);
  };

  // Submit Open Order
  const handleConfirmOpenOrder = async () => {
    if (!tradeOffer) return;
    const cryptoNum = parseFloat(tradeCryptoAmount);
    if (isNaN(cryptoNum) || cryptoNum <= 0) {
      pushToast({ type: 'error', title: 'Montante inválido', description: 'Insira um valor válido de criptomoeda.' });
      return;
    }

    setSubmittingTrade(true);
    try {
      const selectedPm = tradeOffer.paymentMethods[tradeSelectedBankIdx] || tradeOffer.paymentMethods[0];
      const res = await openP2POrder({
        offerId: tradeOffer.id,
        orderType: activeTab,
        amountCrypto: cryptoNum,
        paymentMethodIndex: tradeSelectedBankIdx,
        takerPaymentMethod: selectedPm,
      });

      if (res.ok && res.order) {
        setTradeOffer(null);
        setActiveOrder(res.order);
        const msgs = await fetchP2POrderMessages(res.order.id);
        setChatMessages(msgs);
      }
    } finally {
      setSubmittingTrade(false);
    }
  };

  // Send Chat message
  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!activeOrder || !chatInput.trim() || sendingMsg) return;

    setSendingMsg(true);
    try {
      const res = await sendP2POrderMessage(activeOrder.id, chatInput.trim());
      if (res.ok && res.message) {
        setChatMessages((prev) => [...prev, res.message!]);
        setChatInput('');
      }
    } finally {
      setSendingMsg(false);
    }
  };

  // Mark Paid
  const handleConfirmPaid = async () => {
    if (!activeOrder) return;
    setSubmittingProof(true);
    try {
      const res = await markP2POrderPaid(activeOrder.id, proofRefInput.trim());
      if (res.ok && res.order) {
        setActiveOrder(res.order);
        setShowProofModal(false);
        setProofRefInput('');
        const msgs = await fetchP2POrderMessages(activeOrder.id);
        setChatMessages(msgs);
      }
    } finally {
      setSubmittingProof(false);
    }
  };

  // Release Escrow
  const handleConfirmRelease = async () => {
    if (!activeOrder || !releaseConfirmedCheck) return;
    setSubmittingRelease(true);
    try {
      const res = await releaseP2POrderEscrow(activeOrder.id);
      if (res.ok && res.order) {
        setActiveOrder(res.order);
        setShowReleaseModal(false);
        setReleaseConfirmedCheck(false);
        const msgs = await fetchP2POrderMessages(activeOrder.id);
        setChatMessages(msgs);
      }
    } finally {
      setSubmittingRelease(false);
    }
  };

  // Cancel Order
  const handleCancelOrder = async () => {
    if (!activeOrder) return;
    if (!window.confirm('Tem a certeza que deseja cancelar esta ordem? Os fundos de garantia serão devolvidos ao vendedor.')) {
      return;
    }
    const res = await cancelP2POrder(activeOrder.id, 'Cancelado pelo utilizador.');
    if (res.ok && res.order) {
      setActiveOrder(res.order);
    }
  };

  // Dispute Order
  const handleConfirmDispute = async () => {
    if (!activeOrder || !disputeReasonInput.trim()) return;
    setSubmittingDispute(true);
    try {
      const res = await disputeP2POrder(activeOrder.id, disputeReasonInput.trim());
      if (res.ok && res.order) {
        setActiveOrder(res.order);
        setShowDisputeModal(false);
        setDisputeReasonInput('');
        const msgs = await fetchP2POrderMessages(activeOrder.id);
        setChatMessages(msgs);
      }
    } finally {
      setSubmittingDispute(false);
    }
  };

  // Submit Ad Creation
  const handleCreateAdSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const price = parseFloat(adPriceAoa);
    const amount = parseFloat(adTotalAmount);
    const min = parseFloat(adMinAoa);
    const max = parseFloat(adMaxAoa);

    if (isNaN(price) || price <= 0 || isNaN(amount) || amount <= 0 || isNaN(min) || isNaN(max) || max < min) {
      pushToast({ type: 'error', title: 'Valores inválidos', description: 'Por favor preencha os valores e limites de negociação corretamente.' });
      return;
    }

    const holder = adAccountHolder.trim() || profile?.fullName || user?.email?.split('@')[0] || '';
    if (!holder) {
      pushToast({ type: 'error', title: 'Titular obrigatório', description: 'Identifique o titular da conta bancária de recebimento.' });
      return;
    }

    const selectedBankObj = ANGOLA_BANKS.find((b) => b.code === adBankCode);
    const pmItem: P2PPaymentMethodItem = {
      code: adBankCode,
      bankName: selectedBankObj ? selectedBankObj.name : adBankCode,
      accountHolder: holder.toUpperCase(),
      iban: adBankCode !== 'Multicaixa Express' ? adIban.trim() : undefined,
      mcxPhone: adBankCode === 'Multicaixa Express' ? adMcxPhone.trim() : undefined,
    };

    setSubmittingAd(true);
    try {
      const res = await createP2POffer({
        type: adFormType,
        asset: adAsset,
        priceAoa: price,
        totalAmount: amount,
        minAoa: min,
        maxAoa: max,
        paymentMethods: [pmItem],
        terms: adTerms.trim() || undefined,
      });

      if (res.ok) {
        setShowCreateAd(false);
        loadOffers();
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

  const userIsBuyer = activeOrder && user && activeOrder.buyerId === user.uid;
  const userIsSeller = activeOrder && user && activeOrder.sellerId === user.uid;

  return (
    <div className="space-y-6 pb-12">
      {/* Top Banner Header */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#0B1A30] via-[#0E2442] to-[#081528] p-6 lg:p-8 text-white border border-slate-800 shadow-xl">
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Garantia de Custódia Escrow Integrada</span>
            </div>
            <h1 className="text-2xl lg:text-3xl font-display font-bold tracking-tight">
              Mercado P2P — Negociação Direta
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              Compre e venda criptomoedas com transferência bancária em Kwanzas (AOA) via BAI, BFA, BIC, Atlântico e
              Multicaixa Express. Os fundos ficam bloqueados com segurança no Escrow da MONEY PAY até à confirmação.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              onClick={() => {
                fetchUserP2POrders();
                setShowMyOrders(true);
              }}
              className="relative px-4 py-2.5 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-sm font-semibold text-white border border-slate-700 transition flex items-center gap-2 shadow-sm"
            >
              <Users className="w-4 h-4 text-emerald-400" />
              <span>As Minhas Ordens</span>
              {pendingOrdersCount > 0 && (
                <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-amber-500 text-black animate-pulse">
                  {pendingOrdersCount}
                </span>
              )}
            </button>

            <button
              onClick={() => {
                setAdAccountHolder(profile?.fullName || '');
                setShowCreateAd(true);
              }}
              className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-sm font-bold text-slate-950 transition flex items-center gap-2 shadow-lg shadow-emerald-500/20"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
              <span>Criar Anúncio</span>
            </button>
          </div>
        </div>

        {/* Quick Trust Highlights */}
        <div className="relative z-10 grid grid-cols-2 sm:grid-cols-4 gap-4 mt-6 pt-6 border-t border-slate-800/80 text-xs text-slate-300">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>0% Risco de Burla (Escrow Hold)</span>
          </div>
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-cyan-400 shrink-0" />
            <span>Libertação Média: ~8 min</span>
          </div>
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>Câmbio Competitivo em AOA</span>
          </div>
          <div className="flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-purple-400 shrink-0" />
            <span>Comerciantes Verificados KYC</span>
          </div>
        </div>
      </div>

      {/* Main Filter & Navigation Bar */}
      <div className="bg-white dark:bg-[#0A192F] rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          {/* Buy / Sell Tabs */}
          <div className="flex items-center bg-slate-100 dark:bg-slate-900 p-1 rounded-xl">
            <button
              onClick={() => setActiveTab('buy')}
              className={`flex-1 sm:flex-initial px-6 py-2 rounded-lg text-sm font-bold transition flex items-center justify-center gap-2 ${
                activeTab === 'buy'
                  ? 'bg-emerald-500 text-white shadow-md'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <ArrowDownLeft className="w-4 h-4" />
              <span>Quero Comprar</span>
            </button>
            <button
              onClick={() => setActiveTab('sell')}
              className={`flex-1 sm:flex-initial px-6 py-2 rounded-lg text-sm font-bold transition flex items-center justify-center gap-2 ${
                activeTab === 'sell'
                  ? 'bg-rose-500 text-white shadow-md'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <ArrowUpRight className="w-4 h-4" />
              <span>Quero Vender</span>
            </button>
          </div>

          {/* Crypto Asset Selector */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0">
            {(['USDT', 'USD', 'BTC'] as CryptoCode[]).map((asset) => (
              <button
                key={asset}
                onClick={() => setSelectedAsset(asset)}
                className={`px-4 py-2 rounded-xl text-xs font-bold transition ${
                  selectedAsset === asset
                    ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-950 shadow-sm'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {asset}
              </button>
            ))}
          </div>
        </div>

        {/* Bank & Search Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-slate-100 dark:border-slate-800/60">
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
              Método de Pagamento em Angola
            </label>
            <select
              value={selectedBank}
              onChange={(e) => setSelectedBank(e.target.value)}
              className="w-full text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-white px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="all">Todos os Bancos / Multicaixa Express</option>
              {ANGOLA_BANKS.map((b) => (
                <option key={b.code} value={b.code}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
              Filtrar por Montante (AOA)
            </label>
            <div className="relative">
              <input
                type="number"
                placeholder="Ex: 50 000 Kz"
                value={searchAmountAoa}
                onChange={(e) => setSearchAmountAoa(e.target.value)}
                className="w-full text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-white px-3 py-2.5 pr-10 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <span className="absolute right-3 top-2.5 text-[11px] font-bold text-slate-400">AOA</span>
            </div>
          </div>

          <div className="flex items-end">
            <button
              onClick={loadOffers}
              disabled={loadingOffers}
              className="w-full py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center justify-center gap-2 transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingOffers ? 'animate-spin' : ''}`} />
              <span>Atualizar Livro</span>
            </button>
          </div>
        </div>
      </div>

      {/* Offers Table / Card Feed */}
      <div className="space-y-3">
        {loadingOffers && (
          <div className="py-12 text-center">
            <RefreshCw className="w-8 h-8 animate-spin mx-auto text-emerald-500 mb-3" />
            <p className="text-sm font-medium text-slate-500">A carregar ofertas verificadas do livro P2P...</p>
          </div>
        )}

        {!loadingOffers && filteredOffers.length === 0 && (
          <div className="bg-white dark:bg-[#0A192F] rounded-2xl border border-dashed border-slate-300 dark:border-slate-800 p-12 text-center space-y-4">
            <Users className="w-12 h-12 text-slate-400 mx-auto" />
            <div className="space-y-1">
              <h3 className="font-semibold text-slate-800 dark:text-white">Nenhum anúncio encontrado</h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Não existem ofertas ativas para os filtros selecionados. Tente alterar o método de pagamento ou seja o
                primeiro a criar um anúncio para negociar com a comunidade.
              </p>
            </div>
            <button
              onClick={() => {
                setAdAccountHolder(profile?.fullName || '');
                setShowCreateAd(true);
              }}
              className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-xs font-bold text-slate-950 transition inline-flex items-center gap-2"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
              <span>Publicar Anúncio de Negociação</span>
            </button>
          </div>
        )}

        {!loadingOffers &&
          filteredOffers.map((offer) => {
            const isMyOffer = user && offer.creatorId === user.uid;
            return (
              <div
                key={offer.id}
                className="bg-white dark:bg-[#0A192F] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm hover:border-emerald-500/40 dark:hover:border-emerald-500/40 transition flex flex-col lg:flex-row lg:items-center justify-between gap-6"
              >
                {/* Merchant & Reputation Column */}
                <div className="space-y-2 min-w-[220px]">
                  <div className="flex items-center gap-2.5">
                    <div className="w-10 h-10 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-bold flex items-center justify-center text-sm border border-emerald-500/20">
                      {offer.creatorName.slice(0, 2).toUpperCase()}
                    </div>
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-sm text-slate-900 dark:text-white">{offer.creatorName}</span>
                        <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                      </div>
                      <div className="text-[11px] text-slate-500 flex items-center gap-2">
                        <span>{offer.tradesCount} ordens</span>
                        <span>•</span>
                        <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                          {offer.completionRate}% conclusão
                        </span>
                      </div>
                    </div>
                  </div>

                  {isMyOffer && (
                    <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20">
                      O seu anúncio
                    </span>
                  )}
                </div>

                {/* Price Column */}
                <div className="space-y-0.5">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Preço Unitário</div>
                  <div className="text-xl lg:text-2xl font-black text-slate-900 dark:text-white font-mono">
                    {offer.priceAoa.toLocaleString('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    <span className="text-xs font-semibold text-slate-500 ml-1.5">AOA</span>
                  </div>
                </div>

                {/* Limits & Available Column */}
                <div className="space-y-1 text-xs">
                  <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                    <span className="text-slate-400">Disponível:</span>
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {offer.availableAmount.toLocaleString('pt-PT')} {offer.asset}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                    <span className="text-slate-400">Limites:</span>
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      {offer.minAoa.toLocaleString('pt-PT')} – {offer.maxAoa.toLocaleString('pt-PT')} AOA
                    </span>
                  </div>
                </div>

                {/* Payment Methods Badges */}
                <div className="flex flex-wrap items-center gap-1.5 max-w-[240px]">
                  {offer.paymentMethods.map((pm, idx) => (
                    <span
                      key={idx}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 flex items-center gap-1.5"
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                      {pm.code}
                    </span>
                  ))}
                </div>

                {/* Action CTA */}
                <div>
                  <button
                    onClick={() => initiateTradeModal(offer)}
                    disabled={isMyOffer || offer.availableAmount <= 0}
                    className={`w-full lg:w-auto px-6 py-2.5 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 shadow-md ${
                      isMyOffer
                        ? 'bg-slate-200 dark:bg-slate-800 text-slate-400 cursor-not-allowed'
                        : activeTab === 'buy'
                        ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-emerald-500/20'
                        : 'bg-rose-500 hover:bg-rose-400 text-white shadow-rose-500/20'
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
                </div>
              </div>
            );
          })}
      </div>

      {/* ========================================================================= */}
      {/* TRADE INITIATION MODAL */}
      {/* ========================================================================= */}
      {tradeOffer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white dark:bg-[#0A192F] rounded-2xl border border-slate-200 dark:border-slate-800 max-w-lg w-full p-6 shadow-2xl space-y-5 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-3">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold text-white ${
                    activeTab === 'buy' ? 'bg-emerald-500' : 'bg-rose-500'
                  }`}
                >
                  {tradeOffer.asset}
                </div>
                <div>
                  <h3 className="font-bold text-base text-slate-900 dark:text-white">
                    {activeTab === 'buy' ? 'Comprar' : 'Vender'} {tradeOffer.asset}
                  </h3>
                  <p className="text-xs text-slate-500">Comerciante: {tradeOffer.creatorName}</p>
                </div>
              </div>
              <button
                onClick={() => setTradeOffer(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Price & Limits Card */}
            <div className="grid grid-cols-2 gap-3 bg-slate-50 dark:bg-slate-900/60 p-3.5 rounded-xl border border-slate-100 dark:border-slate-800 text-xs">
              <div>
                <span className="text-slate-400 block text-[11px]">Cotação Acordada</span>
                <span className="font-bold text-slate-900 dark:text-white font-mono text-sm">
                  {tradeOffer.priceAoa.toLocaleString('pt-PT')} AOA
                </span>
              </div>
              <div>
                <span className="text-slate-400 block text-[11px]">Limites Permitidos</span>
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  {tradeOffer.minAoa.toLocaleString('pt-PT')} – {tradeOffer.maxAoa.toLocaleString('pt-PT')} AOA
                </span>
              </div>
            </div>

            {/* Inputs */}
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {activeTab === 'buy' ? 'Quanto quer pagar (AOA)?' : 'Quanto quer receber (AOA)?'}
                </label>
                <div className="relative">
                  <input
                    type="number"
                    placeholder="0"
                    value={tradeAmountAoa}
                    onChange={(e) => handleAoaChange(e.target.value, tradeOffer)}
                    className="w-full text-base font-bold rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-4 py-3 pr-14 focus:outline-none focus:ring-2 focus:ring-emerald-500 font-mono"
                  />
                  <span className="absolute right-4 top-3.5 text-xs font-bold text-slate-400">AOA</span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {activeTab === 'buy'
                    ? `Montante a Receber em ${tradeOffer.asset}`
                    : `Montante a Entregar em ${tradeOffer.asset}`}
                </label>
                <div className="relative">
                  <input
                    type="number"
                    placeholder="0.00"
                    value={tradeCryptoAmount}
                    onChange={(e) => handleCryptoChange(e.target.value, tradeOffer)}
                    className="w-full text-base font-bold rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-4 py-3 pr-16 focus:outline-none focus:ring-2 focus:ring-emerald-500 font-mono"
                  />
                  <span className="absolute right-4 top-3.5 text-xs font-bold text-emerald-500">
                    {tradeOffer.asset}
                  </span>
                </div>
              </div>

              {/* Payment Method Selection */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Método de Transferência Selecionado
                </label>
                <div className="space-y-2">
                  {tradeOffer.paymentMethods.map((pm, i) => (
                    <label
                      key={i}
                      className={`flex items-center justify-between p-3 rounded-xl border cursor-pointer transition text-xs ${
                        tradeSelectedBankIdx === i
                          ? 'border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/20 text-slate-900 dark:text-white'
                          : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <input
                          type="radio"
                          name="p2p_pm"
                          checked={tradeSelectedBankIdx === i}
                          onChange={() => setTradeSelectedBankIdx(i)}
                          className="accent-emerald-500"
                        />
                        <div>
                          <div className="font-bold">{pm.bankName}</div>
                          <div className="text-[11px] text-slate-500">Titular: {pm.accountHolder}</div>
                        </div>
                      </div>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800">
                        {pm.code}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            </div>

            {/* Strict Security Alert */}
            <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-400 text-xs space-y-1 leading-relaxed">
              <div className="flex items-center gap-2 font-bold">
                <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                <span>Aviso Rigoroso de Conformidade Bancária</span>
              </div>
              <p className="text-[11px]">
                A conta bancária utilizada para transferir Kwanzas deve pertencer <strong>exclusivamente a si</strong> (
                {profile?.fullName || 'Nome KYC'}). Pagamentos de contas de terceiros são estritamente proibidos.
              </p>
            </div>

            {/* Action buttons */}
            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setTradeOffer(null)}
                className="w-1/2 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmOpenOrder}
                disabled={submittingTrade || !tradeCryptoAmount || parseFloat(tradeCryptoAmount) <= 0}
                className="w-1/2 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-xs font-bold text-slate-950 transition flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 disabled:opacity-50"
              >
                {submittingTrade ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <>
                    <Lock className="w-3.5 h-3.5" />
                    <span>Iniciar Ordem com Escrow</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* REAL-TIME ORDER ROOM (ESCROW WORKFLOW) */}
      {/* ========================================================================= */}
      {activeOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-md p-3 sm:p-6 overflow-y-auto">
          <div className="bg-white dark:bg-[#0A192F] rounded-3xl border border-slate-200 dark:border-slate-800 max-w-4xl w-full p-6 lg:p-8 shadow-2xl space-y-6 max-h-[92vh] overflow-y-auto">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div className="space-y-1">
                <div className="flex items-center gap-3">
                  <span className="font-mono text-xs font-bold text-slate-400">ID: {activeOrder.id}</span>
                  <span
                    className={`px-3 py-1 rounded-full text-xs font-bold capitalize ${
                      activeOrder.status === 'awaiting_payment'
                        ? 'bg-amber-500/10 text-amber-500 border border-amber-500/20'
                        : activeOrder.status === 'paid'
                        ? 'bg-cyan-500/10 text-cyan-400 border border-cyan-500/20'
                        : activeOrder.status === 'released'
                        ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                        : activeOrder.status === 'disputed'
                        ? 'bg-purple-500/10 text-purple-400 border border-purple-500/20'
                        : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                    }`}
                  >
                    {activeOrder.status === 'awaiting_payment' && 'Aguardando Pagamento'}
                    {activeOrder.status === 'paid' && 'Pago — Aguarda Libertação'}
                    {activeOrder.status === 'released' && 'Concluído com Sucesso'}
                    {activeOrder.status === 'cancelled' && 'Ordem Cancelada'}
                    {activeOrder.status === 'disputed' && 'Em Disputa / Mediação'}
                  </span>
                </div>
                <h2 className="text-xl font-display font-bold text-slate-900 dark:text-white">
                  {userIsBuyer ? 'A Comprar' : 'A Vender'} {activeOrder.cryptoAmount} {activeOrder.asset}
                </h2>
              </div>

              {/* 20-min Countdown Timer */}
              {activeOrder.status === 'awaiting_payment' && (
                <div
                  className={`flex items-center gap-3 px-4 py-2.5 rounded-2xl border ${
                    timeRemainingSec < 300
                      ? 'bg-rose-500/10 border-rose-500/30 text-rose-500 animate-pulse'
                      : 'bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <Clock className="w-5 h-5 shrink-0" />
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Tempo Limite para Pagamento
                    </div>
                    <div className="text-lg font-mono font-black">{formatSecToMinSec(timeRemainingSec)}</div>
                  </div>
                </div>
              )}

              <button
                onClick={() => setActiveOrder(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-white self-start sm:self-auto"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* MANDATORY COMPLIANCE WARNING */}
            <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-xs leading-relaxed space-y-1 shadow-sm">
              <div className="flex items-center gap-2 font-bold text-sm">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>AVISO MANDATÓRIO DE SEGURANÇA E PREVENÇÃO DE FRAUDES</span>
              </div>
              <p>
                O titular da conta bancária de envio em Kwanzas (AOA) deve ser rigorosamente o mesmo do KYC verificado
                na MONEY PAY. <strong>Pagamentos de terceiros são expressamente proibidos</strong> e implicam a retenção
                dos fundos e suspensão de conta.
              </p>
            </div>

            {/* Order Content Grid: Details vs Chat */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Left Column: Escrow Financial Summary & Bank Coordinates */}
              <div className="lg:col-span-7 space-y-5">
                {/* Financial Breakdown */}
                <div className="bg-slate-50 dark:bg-slate-900/60 p-4 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-2.5 text-xs">
                  <div className="flex justify-between items-center text-slate-500">
                    <span>Montante a Pagar / Receber em Kwanzas:</span>
                    <span className="text-base font-bold text-slate-900 dark:text-white font-mono">
                      {activeOrder.fiatAmountAoa.toLocaleString('pt-PT')} AOA
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-slate-500">
                    <span>Criptomoeda com Garantia Escrow:</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {activeOrder.cryptoAmount} {activeOrder.asset}
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-slate-500">
                    <span>Taxa de Câmbio Fixada:</span>
                    <span className="font-mono text-slate-700 dark:text-slate-300">
                      1 {activeOrder.asset} = {activeOrder.priceAoa.toLocaleString('pt-PT')} AOA
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-slate-500 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <span>Taxa de Proteção Escrow (0.5%):</span>
                    <span className="font-mono text-slate-400">
                      {activeOrder.feeAmount} {activeOrder.asset}
                    </span>
                  </div>
                </div>

                {/* Seller's Bank Account Coordinates */}
                <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3.5 shadow-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider">
                      Coordenadas Bancárias para Transferência
                    </span>
                    <span className="text-[11px] font-semibold text-emerald-500 flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Conta Verificada
                    </span>
                  </div>

                  <div className="space-y-2 text-xs">
                    <div className="flex justify-between items-center p-2 rounded-xl bg-slate-50 dark:bg-slate-800/50">
                      <span className="text-slate-400">Banco:</span>
                      <span className="font-bold text-slate-800 dark:text-slate-200">
                        {activeOrder.paymentMethod.bankName}
                      </span>
                    </div>

                    <div className="flex justify-between items-center p-2 rounded-xl bg-slate-50 dark:bg-slate-800/50">
                      <span className="text-slate-400">Titular da Conta:</span>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900 dark:text-white">
                          {activeOrder.paymentMethod.accountHolder}
                        </span>
                        <button
                          onClick={() => handleCopy(activeOrder.paymentMethod.accountHolder, 'holder')}
                          className="p-1 rounded text-slate-400 hover:text-emerald-500 transition"
                        >
                          {copiedKey === 'holder' ? (
                            <Check className="w-3.5 h-3.5 text-emerald-500" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>

                    {activeOrder.paymentMethod.iban && (
                      <div className="flex justify-between items-center p-2 rounded-xl bg-slate-50 dark:bg-slate-800/50">
                        <span className="text-slate-400">IBAN:</span>
                        <div className="flex items-center gap-2 font-mono">
                          <span className="font-bold text-slate-900 dark:text-white text-[11px]">
                            {activeOrder.paymentMethod.iban}
                          </span>
                          <button
                            onClick={() => handleCopy(activeOrder.paymentMethod.iban!, 'iban')}
                            className="p-1 rounded text-slate-400 hover:text-emerald-500 transition"
                          >
                            {copiedKey === 'iban' ? (
                              <Check className="w-3.5 h-3.5 text-emerald-500" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>
                    )}

                    {activeOrder.paymentMethod.mcxPhone && (
                      <div className="flex justify-between items-center p-2 rounded-xl bg-slate-50 dark:bg-slate-800/50">
                        <span className="text-slate-400">Telemóvel MCX Express:</span>
                        <div className="flex items-center gap-2 font-mono">
                          <span className="font-bold text-slate-900 dark:text-white">
                            {activeOrder.paymentMethod.mcxPhone}
                          </span>
                          <button
                            onClick={() => handleCopy(activeOrder.paymentMethod.mcxPhone!, 'phone')}
                            className="p-1 rounded text-slate-400 hover:text-emerald-500 transition"
                          >
                            {copiedKey === 'phone' ? (
                              <Check className="w-3.5 h-3.5 text-emerald-500" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Workflow Action Buttons */}
                <div className="pt-2 space-y-3">
                  {/* Buyer action: Transfer made */}
                  {userIsBuyer && activeOrder.status === 'awaiting_payment' && (
                    <div className="space-y-2">
                      <button
                        onClick={() => setShowProofModal(true)}
                        className="w-full py-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm shadow-lg shadow-emerald-500/20 transition flex items-center justify-center gap-2"
                      >
                        <Check className="w-4 h-4 stroke-[3]" />
                        <span>Já Paguei — Notificar Vendedor</span>
                      </button>
                      <button
                        onClick={handleCancelOrder}
                        className="w-full py-2 rounded-xl text-xs font-semibold text-rose-500 hover:bg-rose-500/10 transition"
                      >
                        Cancelar Ordem
                      </button>
                    </div>
                  )}

                  {/* Seller action: Release funds */}
                  {userIsSeller && activeOrder.status === 'paid' && (
                    <div className="space-y-2">
                      <button
                        onClick={() => setShowReleaseModal(true)}
                        className="w-full py-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm shadow-lg shadow-emerald-500/20 transition flex items-center justify-center gap-2"
                      >
                        <ShieldCheck className="w-5 h-5" />
                        <span>Confirmar Receção e Libertar Cripto (Escrow)</span>
                      </button>
                      <button
                        onClick={() => setShowDisputeModal(true)}
                        className="w-full py-2 rounded-xl text-xs font-semibold text-amber-500 hover:bg-amber-500/10 transition"
                      >
                        Pagamento não recebido? Abrir Disputa
                      </button>
                    </div>
                  )}

                  {/* In dispute state */}
                  {activeOrder.status === 'disputed' && (
                    <div className="p-4 rounded-xl bg-purple-500/10 border border-purple-500/30 text-purple-700 dark:text-purple-300 text-xs space-y-1">
                      <div className="font-bold flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 text-purple-500" />
                        <span>Disputa em Análise de Mediação</span>
                      </div>
                      <p>
                        Um agente de conformidade da MONEY PAY está a verificar os extratos bancários de ambas as partes
                        para uma decisão irreversível e segura.
                      </p>
                    </div>
                  )}

                  {/* Completed */}
                  {activeOrder.status === 'released' && (
                    <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-semibold flex items-center gap-3">
                      <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
                      <span>Transação concluída com sucesso! Os fundos foram creditados no saldo real do comprador.</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Right Column: Real-time Order Chat */}
              <div className="lg:col-span-5 flex flex-col h-[460px] bg-slate-50 dark:bg-slate-900/60 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                <div className="p-3 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-300">
                  <div className="flex items-center gap-2">
                    <MessageSquare className="w-4 h-4 text-emerald-500" />
                    <span>Chat da Ordem P2P</span>
                  </div>
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping" />
                </div>

                {/* Messages feed */}
                <div className="flex-1 p-3 overflow-y-auto space-y-2.5 text-xs">
                  {chatMessages.length === 0 && (
                    <div className="text-center py-10 text-slate-400 text-xs">
                      Inicie a conversa para alinhar a transferência bancária.
                    </div>
                  )}

                  {chatMessages.map((msg) => {
                    const isMe = user && msg.senderId === user.uid;
                    const isSystem = msg.senderId === 'system';
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${
                          isSystem ? 'items-center my-2' : isMe ? 'items-end' : 'items-start'
                        }`}
                      >
                        {isSystem ? (
                          <div className="p-2.5 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px] max-w-[90%] text-center border border-slate-300 dark:border-slate-700">
                            {msg.text}
                          </div>
                        ) : (
                          <div
                            className={`max-w-[85%] rounded-2xl px-3.5 py-2 shadow-sm space-y-1 ${
                              isMe
                                ? 'bg-emerald-500 text-slate-950 rounded-br-none'
                                : 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white rounded-bl-none border border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            <div className="text-[10px] font-bold opacity-75">{msg.senderName}</div>
                            <div className="leading-relaxed">{msg.text}</div>
                            <div className="text-[9px] opacity-60 text-right">
                              {new Date(msg.createdAt as string).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                  <div ref={messagesEndRef} />
                </div>

                {/* Chat input */}
                <form
                  onSubmit={handleSendMessage}
                  className="p-2.5 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2"
                >
                  <input
                    type="text"
                    placeholder="Escreva uma mensagem..."
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    className="flex-1 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white px-3 py-2 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <button
                    type="submit"
                    disabled={!chatInput.trim() || sendingMsg}
                    className="p-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold transition disabled:opacity-40"
                  >
                    <Send className="w-3.5 h-3.5" />
                  </button>
                </form>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* PAYMENT PROOF MODAL */}
      {/* ========================================================================= */}
      {showProofModal && activeOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-[#0A192F] rounded-2xl border border-slate-200 dark:border-slate-800 max-w-md w-full p-6 shadow-2xl space-y-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Confirmar Pagamento em Kwanzas</h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              Indique a referência bancária, número de recibo ou NRE da transferência para que o vendedor possa
              localizar rapidamente a entrada no extrato bancário.
            </p>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Referência / NRE do Recibo Bancário
              </label>
              <input
                type="text"
                placeholder="Ex: NRE 987654321 / Ref Multicaixa"
                value={proofRefInput}
                onChange={(e) => setProofRefInput(e.target.value)}
                className="w-full text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3.5 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowProofModal(false)}
                className="w-1/2 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-400"
              >
                Voltar
              </button>
              <button
                type="button"
                onClick={handleConfirmPaid}
                disabled={submittingProof || !proofRefInput.trim()}
                className="w-1/2 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs transition flex items-center justify-center gap-2 disabled:opacity-40"
              >
                {submittingProof ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <span>Notificar Pagamento</span>}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* RELEASE CONFIRMATION SAFETY MODAL (FOR SELLER) */}
      {/* ========================================================================= */}
      {showReleaseModal && activeOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-[#0A192F] rounded-2xl border border-rose-300 dark:border-rose-900 max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="w-12 h-12 rounded-full bg-rose-500/10 text-rose-500 flex items-center justify-center mx-auto">
              <ShieldCheck className="w-6 h-6" />
            </div>

            <h3 className="text-base font-bold text-center text-slate-900 dark:text-white">
              Libertação de Fundos em Escrow
            </h3>

            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed text-center">
              Ao confirmar, os <strong>{activeOrder.cryptoAmount} {activeOrder.asset}</strong> serão creditados
              imediatamente na conta do comprador. Esta operação é <strong>definitiva e irreversível</strong>.
            </p>

            <label className="flex items-start gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={releaseConfirmedCheck}
                onChange={(e) => setReleaseConfirmedCheck(e.target.checked)}
                className="mt-0.5 accent-emerald-500"
              />
              <span className="text-slate-700 dark:text-slate-300 leading-relaxed">
                Confirmo que acedi à minha aplicação bancária e verifiquei que o montante de{' '}
                <strong>{activeOrder.fiatAmountAoa.toLocaleString('pt-PT')} AOA</strong> já se encontra disponível no
                meu saldo real.
              </span>
            </label>

            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowReleaseModal(false)}
                className="w-1/2 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-400"
              >
                Voltar
              </button>
              <button
                type="button"
                onClick={handleConfirmRelease}
                disabled={!releaseConfirmedCheck || submittingRelease}
                className="w-1/2 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs transition flex items-center justify-center gap-2 disabled:opacity-40"
              >
                {submittingRelease ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <span>Sim, Libertar Fundos</span>}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* DISPUTE MODAL */}
      {/* ========================================================================= */}
      {showDisputeModal && activeOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-[#0A192F] rounded-2xl border border-slate-200 dark:border-slate-800 max-w-md w-full p-6 shadow-2xl space-y-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Abrir Disputa de Mediação</h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              A equipa de suporte e compliance da MONEY PAY será notificada imediatamente para analisar os comprovativos
              e extratos das duas partes.
            </p>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Motivo da Disputa
              </label>
              <textarea
                rows={3}
                placeholder="Ex: O comprador marcou como pago mas o dinheiro não deu entrada no extrato bancário."
                value={disputeReasonInput}
                onChange={(e) => setDisputeReasonInput(e.target.value)}
                className="w-full text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white p-3 focus:outline-none focus:ring-2 focus:ring-purple-500"
              />
            </div>

            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowDisputeModal(false)}
                className="w-1/2 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-400"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmDispute}
                disabled={submittingDispute || !disputeReasonInput.trim()}
                className="w-1/2 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs transition flex items-center justify-center gap-2 disabled:opacity-40"
              >
                {submittingDispute ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <span>Submeter Disputa</span>}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MY ORDERS MODAL */}
      {/* ========================================================================= */}
      {showMyOrders && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white dark:bg-[#0A192F] rounded-2xl border border-slate-200 dark:border-slate-800 max-w-2xl w-full p-6 shadow-2xl space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 className="font-bold text-base text-slate-900 dark:text-white flex items-center gap-2">
                <Users className="w-5 h-5 text-emerald-500" />
                <span>O Meu Histórico de Ordens P2P</span>
              </h3>
              <button
                onClick={() => setShowMyOrders(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {userP2POrders.length === 0 ? (
              <div className="py-12 text-center text-slate-400 text-xs">
                Ainda não participou em nenhuma ordem P2P.
              </div>
            ) : (
              <div className="space-y-2.5">
                {userP2POrders.map((ord) => (
                  <div
                    key={ord.id}
                    onClick={() => {
                      setActiveOrder(ord);
                      setShowMyOrders(false);
                    }}
                    className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-emerald-500 cursor-pointer transition flex items-center justify-between gap-4 text-xs bg-slate-50 dark:bg-slate-900/60"
                  >
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <span className="font-mono text-[10px] text-slate-400 font-bold">{ord.id}</span>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            ord.status === 'awaiting_payment'
                              ? 'bg-amber-500/10 text-amber-500'
                              : ord.status === 'paid'
                              ? 'bg-cyan-500/10 text-cyan-400'
                              : ord.status === 'released'
                              ? 'bg-emerald-500/10 text-emerald-500'
                              : 'bg-slate-500/10 text-slate-400'
                          }`}
                        >
                          {ord.status}
                        </span>
                      </div>
                      <div className="font-bold text-slate-900 dark:text-white">
                        {ord.cryptoAmount} {ord.asset} • {ord.fiatAmountAoa.toLocaleString('pt-PT')} AOA
                      </div>
                    </div>

                    <button className="px-3 py-1.5 rounded-lg bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500 hover:text-slate-950 font-bold text-xs transition">
                      Abrir Sala
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* CREATE P2P AD MODAL */}
      {/* ========================================================================= */}
      {showCreateAd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white dark:bg-[#0A192F] rounded-3xl border border-slate-200 dark:border-slate-800 max-w-xl w-full p-6 lg:p-8 shadow-2xl space-y-5 animate-in fade-in zoom-in-95 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
              <div className="space-y-0.5">
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">Publicar Anúncio no Mercado P2P</h3>
                <p className="text-xs text-slate-500">Defina os seus preços e limites de negociação em Angola</p>
              </div>
              <button
                onClick={() => setShowCreateAd(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateAdSubmit} className="space-y-4 text-xs">
              {/* Type Selection */}
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setAdFormType('sell')}
                  className={`p-3 rounded-xl border text-center font-bold transition ${
                    adFormType === 'sell'
                      ? 'border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/20 text-emerald-600 dark:text-emerald-400'
                      : 'border-slate-200 dark:border-slate-800 text-slate-500'
                  }`}
                >
                  Quero Vender Cripto (Receber AOA)
                </button>
                <button
                  type="button"
                  onClick={() => setAdFormType('buy')}
                  className={`p-3 rounded-xl border text-center font-bold transition ${
                    adFormType === 'buy'
                      ? 'border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/20 text-emerald-600 dark:text-emerald-400'
                      : 'border-slate-200 dark:border-slate-800 text-slate-500'
                  }`}
                >
                  Quero Comprar Cripto (Pagar AOA)
                </button>
              </div>

              {/* Asset & Price */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Criptomoeda</label>
                  <select
                    value={adAsset}
                    onChange={(e) => setAdAsset(e.target.value as any)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500 font-bold"
                  >
                    <option value="USDT">USDT (Tether)</option>
                    <option value="USD">USD (Dólar)</option>
                    <option value="BTC">BTC (Bitcoin)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Preço Fixo em AOA (por 1 {adAsset})
                  </label>
                  <input
                    type="number"
                    value={adPriceAoa}
                    onChange={(e) => setAdPriceAoa(e.target.value)}
                    className="w-full font-bold font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              {/* Amount & Limits */}
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Montante Total ({adAsset})
                  </label>
                  <input
                    type="number"
                    value={adTotalAmount}
                    onChange={(e) => setAdTotalAmount(e.target.value)}
                    className="w-full font-bold font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Limite Mín (AOA)</label>
                  <input
                    type="number"
                    value={adMinAoa}
                    onChange={(e) => setAdMinAoa(e.target.value)}
                    className="w-full font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Limite Máx (AOA)</label>
                  <input
                    type="number"
                    value={adMaxAoa}
                    onChange={(e) => setAdMaxAoa(e.target.value)}
                    className="w-full font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              {/* Angola Payment Method Coordinates */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-3">
                <span className="font-bold text-slate-900 dark:text-white block uppercase tracking-wider text-[11px]">
                  Dados da Sua Conta Bancária em Angola
                </span>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-600 dark:text-slate-400 mb-1">Banco</label>
                    <select
                      value={adBankCode}
                      onChange={(e) => setAdBankCode(e.target.value as P2PAngolaBankCode)}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2"
                    >
                      {ANGOLA_BANKS.map((b) => (
                        <option key={b.code} value={b.code}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Titular da Conta (Nome KYC)
                    </label>
                    <input
                      type="text"
                      value={adAccountHolder}
                      onChange={(e) => setAdAccountHolder(e.target.value)}
                      placeholder="Ex: SEU NOME COMPLETO"
                      className="w-full uppercase font-medium rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2"
                    />
                  </div>
                </div>

                {adBankCode !== 'Multicaixa Express' ? (
                  <div>
                    <label className="block font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      IBAN Angolano (AO06...)
                    </label>
                    <input
                      type="text"
                      value={adIban}
                      onChange={(e) => setAdIban(e.target.value)}
                      placeholder="AO06.0000.0000.0000.0000.0000.0"
                      className="w-full font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Número Multicaixa Express (+244...)
                    </label>
                    <input
                      type="text"
                      value={adMcxPhone}
                      onChange={(e) => setAdMcxPhone(e.target.value)}
                      placeholder="+244 9XX XXX XXX"
                      className="w-full font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2"
                    />
                  </div>
                )}
              </div>

              {/* Terms */}
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Termos e Instruções do Anúncio (Opcional)
                </label>
                <textarea
                  rows={2}
                  value={adTerms}
                  onChange={(e) => setAdTerms(e.target.value)}
                  placeholder="Ex: Libertação imediata após envio de comprovativo com NRE visível."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white p-2.5"
                />
              </div>

              {/* Submit Button */}
              <div className="flex items-center gap-3 pt-3">
                <button
                  type="button"
                  onClick={() => setShowCreateAd(false)}
                  className="w-1/2 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 font-bold text-slate-500"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submittingAd}
                  className="w-1/2 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold transition flex items-center justify-center gap-2"
                >
                  {submittingAd ? <RefreshCw className="w-4 h-4 animate-spin" /> : <span>Publicar Anúncio</span>}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
