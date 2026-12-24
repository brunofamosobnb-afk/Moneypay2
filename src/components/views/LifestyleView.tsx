import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Gift,
  Globe,
  RefreshCw,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Wifi,
  X,
} from 'lucide-react';
import { getWalletBalance, useApp } from '../../contexts/AppContext';
import { formatDateTime, statusLabelPt } from '../../lib/format';
import { PinConfirmModal } from '../PinConfirmModal';
import {
  LifestyleCatalogItem,
  LifestyleCatalogTier,
  LifestyleCurrency,
} from '../../types';

const LIFESTYLE_CATALOG: LifestyleCatalogItem[] = [
  // Gift Cards
  {
    id: 'gc_netflix',
    category: 'gift_card',
    brand: 'Netflix',
    title: 'Gift Card Netflix',
    subtitle: 'Subscrição de filmes e séries sem precisar de cartão bancário internacional.',
    region: 'Global / Multi-Região',
    accentGradient: 'from-[#991B1B] to-[#450A0A]',
    tiers: [
      { id: 'nf_15', label: '$15 USD', usdPrice: 15, detail: 'Código digital instantâneo' },
      { id: 'nf_25', label: '$25 USD', usdPrice: 25, detail: 'Código digital instantâneo' },
      { id: 'nf_50', label: '$50 USD', usdPrice: 50, detail: 'Código digital instantâneo' },
    ],
  },
  {
    id: 'gc_playstation',
    category: 'gift_card',
    brand: 'PlayStation',
    title: 'PlayStation Store (PSN)',
    subtitle: 'Crédito para jogos, DLCs e PlayStation Plus na PS Store.',
    region: 'EUA / Europa (PT)',
    accentGradient: 'from-[#1E3A8A] to-[#0F172A]',
    tiers: [
      { id: 'ps_10', label: '$10 USD', usdPrice: 10, detail: 'Voucher PSN Digital' },
      { id: 'ps_25', label: '$25 USD', usdPrice: 25, detail: 'Voucher PSN Digital' },
      { id: 'ps_50', label: '$50 USD', usdPrice: 50, detail: 'Voucher PSN Digital' },
      { id: 'ps_100', label: '$100 USD', usdPrice: 100, detail: 'Voucher PSN Digital' },
    ],
  },
  {
    id: 'gc_steam',
    category: 'gift_card',
    brand: 'Steam',
    title: 'Steam Wallet Card',
    subtitle: 'Recarregue a sua carteira Steam para jogos PC e conteúdos digitais.',
    region: 'Global (USD)',
    accentGradient: 'from-[#1E293B] to-[#090D16]',
    tiers: [
      { id: 'st_10', label: '$10 USD', usdPrice: 10, detail: 'Chave de carteira Steam' },
      { id: 'st_20', label: '$20 USD', usdPrice: 20, detail: 'Chave de carteira Steam' },
      { id: 'st_50', label: '$50 USD', usdPrice: 50, detail: 'Chave de carteira Steam' },
    ],
  },
  {
    id: 'gc_apple',
    category: 'gift_card',
    brand: 'Apple',
    title: 'Apple Gift Card',
    subtitle: 'App Store, iCloud+, Apple Music e compras digitais Apple.',
    region: 'EUA / Portugal',
    accentGradient: 'from-[#334155] to-[#0F172A]',
    tiers: [
      { id: 'ap_15', label: '$15 USD', usdPrice: 15, detail: 'Código App Store & iTunes' },
      { id: 'ap_25', label: '$25 USD', usdPrice: 25, detail: 'Código App Store & iTunes' },
      { id: 'ap_50', label: '$50 USD', usdPrice: 50, detail: 'Código App Store & iTunes' },
    ],
  },
  {
    id: 'gc_amazon',
    category: 'gift_card',
    brand: 'Amazon',
    title: 'Amazon Gift Card',
    subtitle: 'Saldo digital para compras na Amazon.com ou Amazon Europa.',
    region: 'EUA / UE',
    accentGradient: 'from-[#92400E] to-[#1E293B]',
    tiers: [
      { id: 'am_25', label: '$25 USD', usdPrice: 25, detail: 'Cartão digital Amazon' },
      { id: 'am_50', label: '$50 USD', usdPrice: 50, detail: 'Cartão digital Amazon' },
      { id: 'am_100', label: '$100 USD', usdPrice: 100, detail: 'Cartão digital Amazon' },
    ],
  },
  {
    id: 'gc_spotify',
    category: 'gift_card',
    brand: 'Spotify',
    title: 'Spotify Premium',
    subtitle: 'Música sem anúncios e downloads offline em qualquer dispositivo.',
    region: 'Global',
    accentGradient: 'from-[#065F46] to-[#064E3B]',
    tiers: [
      { id: 'sp_10', label: '1 Mês ($11)', usdPrice: 11, detail: 'Voucher Individual' },
      { id: 'sp_30', label: '3 Meses ($32)', usdPrice: 32, detail: 'Voucher Trimestral' },
      { id: 'sp_60', label: '6 Meses ($60)', usdPrice: 60, detail: 'Voucher Semestral' },
    ],
  },

  // Pacotes eSIM Dados
  {
    id: 'esim_africa',
    category: 'esim',
    brand: 'eSIM África',
    title: 'eSIM Angola & África',
    subtitle: 'Dados 4G/5G sem roaming físico em Angola, África do Sul, Namíbia e +15 países.',
    region: 'Angola / África',
    accentGradient: 'from-[#0F766E] to-[#0A192F]',
    tiers: [
      { id: 'af_3gb', label: '3 GB · 15 Dias', usdPrice: 14, detail: 'Ativação via QR / LPA' },
      { id: 'af_5gb', label: '5 GB · 30 Dias', usdPrice: 22, detail: 'Ativação via QR / LPA' },
      { id: 'af_10gb', label: '10 GB · 30 Dias', usdPrice: 38, detail: 'Ativação via QR / LPA' },
    ],
  },
  {
    id: 'esim_europe',
    category: 'esim',
    brand: 'eSIM Europa',
    title: 'eSIM Europa (35+ Países)',
    subtitle: 'Cobertura contínua em Portugal, Espanha, França, Alemanha, Reino Unido e toda a UE.',
    region: 'Europa',
    accentGradient: 'from-[#1D4ED8] to-[#0A192F]',
    tiers: [
      { id: 'eu_5gb', label: '5 GB · 15 Dias', usdPrice: 12, detail: 'Dados 5G Alta Velocidade' },
      { id: 'eu_10gb', label: '10 GB · 30 Dias', usdPrice: 20, detail: 'Dados 5G Alta Velocidade' },
      { id: 'eu_20gb', label: '20 GB · 30 Dias', usdPrice: 34, detail: 'Dados 5G Alta Velocidade' },
    ],
  },
  {
    id: 'esim_usa',
    category: 'esim',
    brand: 'eSIM EUA',
    title: 'eSIM Estados Unidos',
    subtitle: 'Internet 5G ilimitada ou pacotes de dados para viagens nos EUA.',
    region: 'EUA',
    accentGradient: 'from-[#4338CA] to-[#0F172A]',
    tiers: [
      { id: 'us_5gb', label: '5 GB · 15 Dias', usdPrice: 13, detail: 'Rede 5G Nacional' },
      { id: 'us_10gb', label: '10 GB · 30 Dias', usdPrice: 21, detail: 'Rede 5G Nacional' },
      { id: 'us_20gb', label: '20 GB · 30 Dias', usdPrice: 36, detail: 'Rede 5G Nacional' },
    ],
  },
  {
    id: 'esim_global',
    category: 'esim',
    brand: 'eSIM Global',
    title: 'eSIM Global (130+ Países)',
    subtitle: 'Um único perfil eSIM para viajantes frequentes em todos os continentes.',
    region: 'Global',
    accentGradient: 'from-[#047857] to-[#0A192F]',
    tiers: [
      { id: 'gl_5gb', label: '5 GB · 30 Dias', usdPrice: 24, detail: 'Cobertura Mundial' },
      { id: 'gl_10gb', label: '10 GB · 30 Dias', usdPrice: 42, detail: 'Cobertura Mundial' },
      { id: 'gl_20gb', label: '20 GB · 60 Dias', usdPrice: 69, detail: 'Cobertura Mundial' },
    ],
  },
];

const PAYMENT_CURRENCIES: LifestyleCurrency[] = ['USDT', 'USDC', 'EUR', 'AOA'];

export const LifestyleView: React.FC<{ onBack?: () => void }> = ({ onBack }) => {
  const {
    profile,
    exchangeConfig,
    lifestyleOrders,
    purchaseLifestyleItem,
    pushToast,
  } = useApp();

  const [categoryFilter, setCategoryFilter] = useState<'all' | 'gift_card' | 'esim'>('all');
  const [selectedCurrency, setSelectedCurrency] = useState<LifestyleCurrency>('USDT');
  const [selectedTiers, setSelectedTiers] = useState<Record<string, string>>({});
  const [checkoutTarget, setCheckoutTarget] = useState<{
    item: LifestyleCatalogItem;
    tier: LifestyleCatalogTier;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [pinOpen, setPinOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const convertUsdToCurrency = (usdAmount: number, currency: LifestyleCurrency): number => {
    if (currency === 'USDT' || currency === 'USDC') {
      return Number(usdAmount.toFixed(2));
    }
    if (currency === 'EUR') {
      const eurPerUsd = exchangeConfig.eurPerUsd || 0.92;
      return Number((usdAmount * eurPerUsd).toFixed(2));
    }
    const rateAoa = exchangeConfig.sellRateAoa || exchangeConfig.buyRateAoa || 980;
    return Math.round(usdAmount * rateAoa);
  };

  const formatCurrencyAmount = (amount: number, currency: LifestyleCurrency): string => {
    if (currency === 'AOA') {
      return `${amount.toLocaleString('pt-PT')} AOA`;
    }
    return `${amount.toLocaleString('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
  };

  const filteredCatalog = useMemo(() => {
    if (categoryFilter === 'all') return LIFESTYLE_CATALOG;
    return LIFESTYLE_CATALOG.filter((item) => item.category === categoryFilter);
  }, [categoryFilter]);

  const activeBalance = getWalletBalance(profile, selectedCurrency);

  const getActiveTier = (item: LifestyleCatalogItem): LifestyleCatalogTier => {
    const pickedId = selectedTiers[item.id];
    return item.tiers.find((t) => t.id === pickedId) || item.tiers[0];
  };

  const handleConfirmPurchase = async () => {
    if (!checkoutTarget || submitting) return;
    const { item, tier } = checkoutTarget;
    const priceAmount = convertUsdToCurrency(tier.usdPrice, selectedCurrency);
    if (activeBalance < priceAmount) {
      pushToast({
        type: 'error',
        title: 'Saldo insuficiente',
        description: `Precisa de ${formatCurrencyAmount(priceAmount, selectedCurrency)} na carteira ${selectedCurrency}.`,
      });
      return;
    }

    setPinOpen(false);
    setSubmitting(true);
    try {
      const res = await purchaseLifestyleItem({
        itemId: item.id,
        itemTitle: item.title,
        brand: item.brand,
        region: item.region,
        category: item.category,
        tierLabel: tier.label,
        currency: selectedCurrency,
        priceAmount,
        usdEquivalent: tier.usdPrice,
      });
      if (res.ok) {
        setCheckoutTarget(null);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyCode = (code: string, orderId: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(code);
      setCopiedId(orderId);
      setTimeout(() => setCopiedId(null), 2000);
      pushToast({ type: 'info', title: 'Código / Link copiado!' });
    }
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Store Banner */}
      <div className="rounded-2xl bg-gradient-to-br from-[#0A192F] via-[#0F2544] to-[#081528] p-6 lg:p-7 text-white border border-slate-800 shadow-lg">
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
                <Sparkles className="w-3.5 h-3.5" />
                <span>Loja Lifestyle — Débito Atómico via Ledger</span>
              </div>
            </div>
            <h1 className="text-2xl lg:text-3xl font-display font-bold tracking-tight">
              Gift Cards &amp; eSIM Internacional
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              Adquira Gift Cards digitais (Netflix, PlayStation, Steam, Apple, Amazon, Spotify) e pacotes de dados eSIM
              sem roaming pagando diretamente com USDT, USDC, EUR ou AOA.
            </p>
          </div>

          <div className="bg-white/5 border border-white/10 rounded-xl p-4 min-w-[240px] space-y-2">
            <span className="text-[11px] uppercase tracking-wider text-slate-400 block">
              Moeda de Pagamento Ativa
            </span>
            <div className="grid grid-cols-4 gap-1.5">
              {PAYMENT_CURRENCIES.map((cur) => (
                <button
                  key={cur}
                  type="button"
                  onClick={() => setSelectedCurrency(cur)}
                  className={`py-1.5 rounded-lg text-xs font-bold transition ${
                    selectedCurrency === cur
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-white/10 text-slate-200 hover:bg-white/20'
                  }`}
                >
                  {cur}
                </button>
              ))}
            </div>
            <div className="pt-1 flex items-center justify-between text-xs">
              <span className="text-slate-400">Saldo disponível:</span>
              <span className="font-mono font-bold text-emerald-300 tabular-nums">
                {formatCurrencyAmount(activeBalance, selectedCurrency)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Category Filter Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
              categoryFilter === 'all'
                ? 'bg-[#0A192F] dark:bg-emerald-600 text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            <span>Todos ({LIFESTYLE_CATALOG.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setCategoryFilter('gift_card')}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
              categoryFilter === 'gift_card'
                ? 'bg-[#0A192F] dark:bg-emerald-600 text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Gift className="w-3.5 h-3.5" />
            <span>Gift Cards (6)</span>
          </button>
          <button
            type="button"
            onClick={() => setCategoryFilter('esim')}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
              categoryFilter === 'esim'
                ? 'bg-[#0A192F] dark:bg-emerald-600 text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Wifi className="w-3.5 h-3.5" />
            <span>Pacotes eSIM Dados (4)</span>
          </button>
        </div>

        <span className="text-xs text-slate-500">
          Entrega digital no histórico após processamento administrativo
        </span>
      </div>

      {/* Product Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
        {filteredCatalog.map((item) => {
          const activeTier = getActiveTier(item);
          const convertedPrice = convertUsdToCurrency(activeTier.usdPrice, selectedCurrency);
          const hasBalance = activeBalance >= convertedPrice;

          return (
            <div
              key={item.id}
              className="rounded-2xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm flex flex-col justify-between"
            >
              <div>
                {/* Visual Brand Header */}
                <div className={`bg-gradient-to-br ${item.accentGradient} p-5 text-white`}>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-white/75">
                        {item.category === 'gift_card' ? 'Gift Card Digital' : 'eSIM Dados Móveis'}
                      </span>
                      <h3 className="font-display text-lg font-bold mt-0.5">{item.title}</h3>
                    </div>
                    <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                      {item.category === 'gift_card' ? (
                        <Gift className="w-4 h-4 text-white" />
                      ) : (
                        <Globe className="w-4 h-4 text-white" />
                      )}
                    </div>
                  </div>
                  <p className="mt-2 text-xs text-white/80 leading-relaxed">{item.subtitle}</p>
                </div>

                {/* Tier Selection */}
                <div className="p-5 space-y-4">
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="flex items-center gap-1">
                      <Smartphone className="w-3.5 h-3.5" />
                      Região: <strong className="text-slate-700 dark:text-slate-200">{item.region}</strong>
                    </span>
                    <span>{activeTier.detail}</span>
                  </div>

                  <div>
                    <span className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-2">
                      Selecionar Opção
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      {item.tiers.map((tier) => {
                        const isSelected = activeTier.id === tier.id;
                        return (
                          <button
                            key={tier.id}
                            type="button"
                            onClick={() =>
                              setSelectedTiers((prev) => ({
                                ...prev,
                                [item.id]: tier.id,
                              }))
                            }
                            className={`px-3 py-2 rounded-xl text-xs font-semibold border transition text-left ${
                              isSelected
                                ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                                : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                            }`}
                          >
                            {tier.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              {/* Price & Buy CTA */}
              <div className="px-5 pb-5 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
                <div>
                  <span className="block text-[11px] text-slate-400">Total em {selectedCurrency}</span>
                  <span className="font-mono font-bold text-base text-slate-900 dark:text-white tabular-nums">
                    {formatCurrencyAmount(convertedPrice, selectedCurrency)}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setCheckoutTarget({ item, tier: activeTier })}
                  className={`px-4 py-2.5 rounded-xl text-xs font-bold transition ${
                    hasBalance
                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                      : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-slate-700'
                  }`}
                >
                  Comprar Agora
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Customer Lifestyle Orders History */}
      <div className="rounded-2xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Os Meus Pedidos Lifestyle ({lifestyleOrders.length})
            </h2>
            <p className="text-xs text-slate-500">
              Os códigos dos Gift Cards e links de ativação eSIM aparecem aqui assim que entregues.
            </p>
          </div>
        </div>

        {lifestyleOrders.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
            Ainda não efetuou nenhuma compra na Loja Lifestyle.
          </div>
        ) : (
          <div className="space-y-3">
            {lifestyleOrders.map((ord) => {
              const isDelivered = ord.status === 'DELIVERED';
              return (
                <div
                  key={ord.id}
                  className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07111F] space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm text-slate-900 dark:text-white">
                          {ord.itemTitle} — {ord.tierLabel}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-bold ${
                            isDelivered
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                          }`}
                        >
                          {isDelivered ? (
                            <CheckCircle2 className="w-3 h-3" />
                          ) : (
                            <Clock className="w-3 h-3" />
                          )}
                          <span>{statusLabelPt(ord.status)}</span>
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500">
                        Pedido #{ord.id} · {ord.region} · {formatDateTime(ord.createdAt)}
                      </p>
                    </div>

                    <div className="text-right">
                      <span className="font-mono font-bold text-sm text-slate-900 dark:text-white tabular-nums">
                        {formatCurrencyAmount(ord.priceAmount, ord.currency)}
                      </span>
                      <span className="block text-[11px] text-slate-400 font-mono">
                        Ref. ${ord.usdEquivalent.toFixed(2)} USD
                      </span>
                    </div>
                  </div>

                  {isDelivered && ord.deliveryCode ? (
                    <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 uppercase tracking-wider">
                          {ord.category === 'gift_card'
                            ? 'Código do Voucher Digital'
                            : 'Código / Link de Ativação eSIM'}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopyCode(ord.deliveryCode!, ord.id)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-500 transition"
                        >
                          {copiedId === ord.id ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>{copiedId === ord.id ? 'Copiado' : 'Copiar Código'}</span>
                        </button>
                      </div>
                      <p className="font-mono text-sm font-bold text-slate-900 dark:text-white break-all select-all">
                        {ord.deliveryCode}
                      </p>
                      {ord.deliveryNotes && (
                        <p className="text-xs text-slate-600 dark:text-slate-300">{ord.deliveryNotes}</p>
                      )}
                    </div>
                  ) : (
                    <div className="text-xs text-amber-700 dark:text-amber-300 flex items-center gap-2">
                      <Clock className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        Pagamento confirmado no Ledger. O código ou link de ativação eSIM será disponibilizado pelo
                        suporte em breve.
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Purchase Confirmation Modal */}
      {checkoutTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-4">
          <div className="bg-white dark:bg-[#0A192F] rounded-2xl border border-slate-200 dark:border-slate-800 max-w-md w-full p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
                Confirmar Compra Lifestyle
              </h3>
              <button
                type="button"
                onClick={() => setCheckoutTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Produto:</span>
                <span className="font-bold text-slate-900 dark:text-white">{checkoutTarget.item.title}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Opção:</span>
                <span className="font-semibold">{checkoutTarget.tier.label}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Região:</span>
                <span>{checkoutTarget.item.region}</span>
              </div>
              <div className="flex justify-between pt-2 border-t border-slate-200 dark:border-slate-800">
                <span className="text-slate-500">Débito na carteira ({selectedCurrency}):</span>
                <span className="font-mono font-bold text-base text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {formatCurrencyAmount(
                    convertUsdToCurrency(checkoutTarget.tier.usdPrice, selectedCurrency),
                    selectedCurrency,
                  )}
                </span>
              </div>
              <div className="flex justify-between text-[11px] text-slate-400">
                <span>Saldo disponível atual:</span>
                <span className="font-mono tabular-nums">
                  {formatCurrencyAmount(activeBalance, selectedCurrency)}
                </span>
              </div>
            </div>

            {activeBalance < convertUsdToCurrency(checkoutTarget.tier.usdPrice, selectedCurrency) && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300">
                Saldo insuficiente em {selectedCurrency}. Selecione outra moeda ou efetue um depósito/conversão.
              </div>
            )}

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setCheckoutTarget(null)}
                className="w-1/2 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => setPinOpen(true)}
                disabled={
                  submitting ||
                  activeBalance < convertUsdToCurrency(checkoutTarget.tier.usdPrice, selectedCurrency)
                }
                className="w-1/2 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-50 transition"
              >
                {submitting ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <span>Pagar e Encomendar</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      <PinConfirmModal
        open={pinOpen && Boolean(checkoutTarget)}
        title="Confirmar Compra Lifestyle"
        description={
          checkoutTarget
            ? `Autorize o pagamento de ${formatCurrencyAmount(
                convertUsdToCurrency(checkoutTarget.tier.usdPrice, selectedCurrency),
                selectedCurrency,
              )} por ${checkoutTarget.item.title} (${checkoutTarget.tier.label}).`
            : undefined
        }
        onCancel={() => setPinOpen(false)}
        onConfirmed={handleConfirmPurchase}
      />
    </div>
  );
};
