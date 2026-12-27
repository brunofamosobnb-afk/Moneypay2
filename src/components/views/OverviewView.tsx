import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  Bell,
  Building2,
  Check,
  ChevronDown,
  Coins,
  CreditCard,
  Eye,
  EyeOff,
  Gift,
  Globe,
  Headphones,
  HelpCircle,
  Landmark,
  MoreHorizontal,
  Percent,
  PlusCircle,
  QrCode,
  Scan,
  Search,
  Send,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sliders,
  Smartphone,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { getWalletBalance, getWalletLocked, useApp } from '../../contexts/AppContext';
import { AppView, CryptoCode, WalletCurrency } from '../../types';
import {
  formatAOA,
  formatCrypto,
  formatDateTime,
  formatFiat,
  formatRate,
  getAssetUsdValue,
  statusLabelPt,
  txTypeLabelPt,
} from '../../lib/format';
import { CryptoLogo, MoneyPayDigitalCard } from '../AssetLogos';
import { FrozenAccountBanner } from '../FrozenAccountBanner';
import { ASSETS } from '../../lib/constants';

interface OverviewViewProps {
  onNavigate: (view: AppView) => void;
}

const ALL_CURRENCIES: WalletCurrency[] = ['USD', 'AOA', 'USDT', 'USDC', 'EUR', 'BTC'];

const CURRENCY_META: Record<
  WalletCurrency,
  { label: string; isCrypto: boolean; flag?: string; decimals: number }
> = {
  USD: { label: 'Dólar Americano', isCrypto: false, flag: '🇺🇸', decimals: 2 },
  AOA: { label: 'Kwanza Angolano', isCrypto: false, flag: '🇦🇴', decimals: 2 },
  USDT: { label: 'Tether USD', isCrypto: true, decimals: 2 },
  USDC: { label: 'USD Coin', isCrypto: true, decimals: 2 },
  EUR: { label: 'Euro', isCrypto: false, flag: '🇪🇺', decimals: 2 },
  BTC: { label: 'Bitcoin', isCrypto: true, decimals: 8 },
};

export const OverviewView: React.FC<OverviewViewProps> = ({ onNavigate }) => {
  const {
    profile,
    user,
    isAdmin,
    exchangeConfig,
    integrations,
    transactions,
    environment,
    notifications,
    setSelectedNotificationId,
    markNotificationRead,
    markAllNotificationsRead,
  } = useApp();

  const [selectedCurrency, setSelectedCurrency] = useState<WalletCurrency>('USD');
  const [privacyHidden, setPrivacyHidden] = useState<boolean>(false);
  const [currencyMenuOpen, setCurrencyMenuOpen] = useState<boolean>(false);
  const [showMoreServices, setShowMoreServices] = useState<boolean>(false);
  const [moreSearch, setMoreSearch] = useState<string>('');
  const [notifDropdownOpen, setNotifDropdownOpen] = useState<boolean>(false);

  const currencyMenuRef = useRef<HTMLDivElement | null>(null);
  const notifDropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (currencyMenuRef.current && !currencyMenuRef.current.contains(e.target as Node)) {
        setCurrencyMenuOpen(false);
      }
      if (notifDropdownRef.current && !notifDropdownRef.current.contains(e.target as Node)) {
        setNotifDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const applePayReady = integrations.some(
    (i) => i.id === 'apple_pay' && i.enabled && i.connectionState === 'connected',
  );

  const unreadNotifsCount = notifications.filter((n) => !n.read).length;
  const recentTx = transactions.slice(0, 8);

  // Conversion rates baseline
  const aoaRate = ((exchangeConfig.buyRateAoa || 920) + (exchangeConfig.sellRateAoa || 1000)) / 2;
  const eurRate = exchangeConfig.eurPerUsd || 0.92;

  // Calculate totals in USD first, then convert to selectedCurrency
  const portfolioSummary = useMemo(() => {
    const allCodes = ['USDT', 'USDC', 'BTC', 'EUR', 'USD', 'AOA', 'GBP', 'ETH', 'SOL', 'BNB', 'TRX', 'XRP'];
    let availUsd = 0;
    let lockedUsd = 0;

    for (const code of allCodes) {
      const unitUsd = getAssetUsdValue(code, exchangeConfig);
      availUsd += getWalletBalance(profile, code) * unitUsd;
      lockedUsd += getWalletLocked(profile, code) * unitUsd;
    }

    const totalUsd = availUsd + lockedUsd;
    return { availUsd, lockedUsd, totalUsd };
  }, [profile, exchangeConfig]);

  // Convert USD value to selectedCurrency
  const convertFromUsd = (usd: number, currency: WalletCurrency): number => {
    const cur = currency.toUpperCase();
    if (cur === 'USD') return usd;
    if (cur === 'AOA') return usd * aoaRate;
    if (cur === 'EUR') return usd * eurRate;
    if (cur === 'BTC') {
      const btcPriceUsd = exchangeConfig.btcPriceUsd || 92000;
      return btcPriceUsd > 0 ? usd / btcPriceUsd : 0;
    }
    if (cur === 'USDT' || cur === 'USDC') return usd;
    return usd;
  };

  const currentTotal = convertFromUsd(portfolioSummary.totalUsd, selectedCurrency);
  const currentAvail = convertFromUsd(portfolioSummary.availUsd, selectedCurrency);
  const currentLocked = convertFromUsd(portfolioSummary.lockedUsd, selectedCurrency);

  const decimals = CURRENCY_META[selectedCurrency]?.decimals ?? 2;
  const isBtc = selectedCurrency === 'BTC';

  const formatBalanceNumber = (val: number) => {
    if (privacyHidden) return '••••••••';
    if (isBtc) {
      return `${val.toFixed(8)} BTC`;
    }
    if (selectedCurrency === 'AOA') {
      return formatAOA(val);
    }
    if (selectedCurrency === 'EUR') {
      return `€${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} EUR`;
    }
    if (selectedCurrency === 'USD') {
      return `$${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD`;
    }
    return `${val.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })} ${selectedCurrency}`;
  };

  const chartData = useMemo(() => {
    const base = exchangeConfig.sellRateAoa || 1000;
    return [
      { day: 'Seg', rate: Math.round(base * 0.985) },
      { day: 'Ter', rate: Math.round(base * 0.992) },
      { day: 'Qua', rate: Math.round(base * 0.99) },
      { day: 'Qui', rate: Math.round(base * 0.998) },
      { day: 'Sex', rate: Math.round(base * 0.995) },
      { day: 'Sáb', rate: Math.round(base * 1.002) },
      { day: 'Hoje', rate: Math.round(base) },
    ];
  }, [exchangeConfig.sellRateAoa]);

  // Handle service navigation from "Mais Serviços"
  const handleServiceClick = (view: AppView) => {
    setShowMoreServices(false);
    onNavigate(view);
  };

  // Define categorized services for "Mais Serviços"
  const popularServices = [
    { id: 'earn', label: 'Earn', icon: TrendingUp, view: 'earn' as AppView, desc: 'Rendimentos passivos flexíveis' },
    { id: 'credito', label: 'Crédito', icon: Coins, view: 'earn' as AppView, desc: 'Empréstimos com colateral cripto' },
    { id: 'convide', label: 'Convide amigos', icon: Gift, view: 'referrals' as AppView, desc: 'Até 15% de comissão' },
    { id: 'p2p', label: 'P2P', icon: Users, view: 'p2p' as AppView, desc: 'Negociação direta com custódia escrow' },
    { id: 'lifestyle', label: 'Estilo de vida', icon: ShoppingBag, view: 'lifestyle' as AppView, desc: 'Compras e cartões digitais' },
    { id: 'esim', label: 'eSIM', icon: Smartphone, view: 'lifestyle' as AppView, desc: 'Internet global instantânea' },
    { id: 'giftcard', label: 'Cartão-presente', icon: CreditCard, view: 'lifestyle' as AppView, desc: 'Vales PlayStation, Steam e Apple' },
    { id: 'suporte', label: 'Suporte IA', icon: Sparkles, view: 'support' as AppView, desc: 'Assistente 24/7 e equipa humana' },
  ];

  const transacaoServices = [
    { id: 'recarregar', label: 'Recarregar', icon: PlusCircle, view: 'deposit' as AppView },
    { id: 'comprar_cripto', label: 'Comprar Cripto', icon: Coins, view: 'deposit' as AppView },
    { id: 'p2p_tx', label: 'P2P', icon: Users, view: 'p2p' as AppView },
    { id: 'transferir', label: 'Transferir', icon: Send, view: 'pay' as AppView },
    { id: 'sacar', label: 'Sacar dinheiro', icon: ArrowUpRight, view: 'withdraw' as AppView },
    { id: 'swap', label: 'Intercâmbio (Swap)', icon: ArrowLeftRight, view: 'converter' as AppView },
    { id: 'scan', label: 'Scan', icon: Scan, view: 'pay' as AppView },
    { id: 'receber', label: 'Receber', icon: ArrowDownLeft, view: 'deposit' as AppView },
  ];

  const financasServices = [
    { id: 'fin_credito', label: 'Crédito', icon: Coins, view: 'earn' as AppView },
    { id: 'fin_loan', label: 'Loan', icon: Landmark, view: 'earn' as AppView },
    { id: 'fin_earn', label: 'Earn', icon: Percent, view: 'earn' as AppView },
  ];

  const cartaoServices = [
    { id: 'card_virtual', label: 'Cartão Virtual/Metal', icon: CreditCard, view: 'card' as AppView },
    { id: 'card_limits', label: 'Limites & PIN', icon: Sliders, view: 'card' as AppView },
  ];

  // =========================================================================
  // VIEW: 2. MENU "MAIS SERVIÇOS" (FULL-SCREEN PURE BLACK #000000)
  // =========================================================================
  if (showMoreServices) {
    const filterText = moreSearch.toLowerCase().trim();
    const filterList = <T extends { label: string }>(items: T[]) =>
      filterText ? items.filter((i) => i.label.toLowerCase().includes(filterText)) : items;

    return (
      <div className="min-h-screen bg-black text-white p-4 sm:p-6 pb-28 space-y-6 animate-fadeIn">
        {/* Top Bar with Back Arrow */}
        <div className="flex items-center justify-between gap-3 pt-1 pb-3 border-b border-[#1E1E1E]">
          <button
            type="button"
            onClick={() => setShowMoreServices(false)}
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#161616] hover:bg-[#222222] border border-[#262626] text-xs font-semibold text-white transition active:scale-95"
          >
            <ArrowLeft className="w-4 h-4 text-white" />
            <span>Voltar ao Início</span>
          </button>
          <h1 className="font-display text-base font-bold text-white tracking-tight">
            Mais Serviços
          </h1>
          <div className="w-20 text-right">
            <span className="text-[11px] font-mono text-zinc-500">MONEY PAY</span>
          </div>
        </div>

        {/* Search input */}
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400" />
          <input
            type="text"
            value={moreSearch}
            onChange={(e) => setMoreSearch(e.target.value)}
            placeholder="Pesquisar serviço (ex: Earn, P2P, Cartão, Transferir)..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#121212] border border-[#222222] text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-zinc-500 transition"
          />
          {moreSearch && (
            <button
              type="button"
              onClick={() => setMoreSearch('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Category 1: Popular */}
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <span className="w-1.5 h-3.5 rounded-full bg-zinc-400" />
            <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-400">Popular</h2>
          </div>
          <div className="grid grid-cols-4 gap-3 sm:gap-4">
            {filterList(popularServices).map((svc) => {
              const Icon = svc.icon;
              return (
                <button
                  key={svc.id}
                  type="button"
                  onClick={() => handleServiceClick(svc.view)}
                  className="flex flex-col items-center group text-center focus:outline-none"
                >
                  <div className="w-14 h-14 rounded-full bg-[#161616] group-hover:bg-[#202020] border border-[#242424] group-hover:border-zinc-500 flex items-center justify-center transition-all duration-200 group-active:scale-95 shadow-md">
                    <Icon className="w-6 h-6 text-zinc-200 group-hover:text-white transition-colors" />
                  </div>
                  <span className="mt-2 text-[11px] sm:text-xs font-medium text-zinc-300 group-hover:text-white line-clamp-1">
                    {svc.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Category 2: Transação */}
        <div className="space-y-3 pt-2">
          <div className="flex items-center gap-2">
            <span className="w-1.5 h-3.5 rounded-full bg-zinc-400" />
            <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-400">Transação</h2>
          </div>
          <div className="grid grid-cols-4 gap-3 sm:gap-4">
            {filterList(transacaoServices).map((svc) => {
              const Icon = svc.icon;
              return (
                <button
                  key={svc.id}
                  type="button"
                  onClick={() => handleServiceClick(svc.view)}
                  className="flex flex-col items-center group text-center focus:outline-none"
                >
                  <div className="w-14 h-14 rounded-full bg-[#161616] group-hover:bg-[#202020] border border-[#242424] group-hover:border-zinc-500 flex items-center justify-center transition-all duration-200 group-active:scale-95 shadow-md">
                    <Icon className="w-6 h-6 text-zinc-200 group-hover:text-white transition-colors" />
                  </div>
                  <span className="mt-2 text-[11px] sm:text-xs font-medium text-zinc-300 group-hover:text-white line-clamp-1">
                    {svc.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Category 3: Finanças */}
        <div className="space-y-3 pt-2">
          <div className="flex items-center gap-2">
            <span className="w-1.5 h-3.5 rounded-full bg-zinc-400" />
            <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-400">Finanças</h2>
          </div>
          <div className="grid grid-cols-4 gap-3 sm:gap-4">
            {filterList(financasServices).map((svc) => {
              const Icon = svc.icon;
              return (
                <button
                  key={svc.id}
                  type="button"
                  onClick={() => handleServiceClick(svc.view)}
                  className="flex flex-col items-center group text-center focus:outline-none"
                >
                  <div className="w-14 h-14 rounded-full bg-[#161616] group-hover:bg-[#202020] border border-[#242424] group-hover:border-zinc-500 flex items-center justify-center transition-all duration-200 group-active:scale-95 shadow-md">
                    <Icon className="w-6 h-6 text-zinc-200 group-hover:text-white transition-colors" />
                  </div>
                  <span className="mt-2 text-[11px] sm:text-xs font-medium text-zinc-300 group-hover:text-white line-clamp-1">
                    {svc.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Category 4: Cartão */}
        <div className="space-y-3 pt-2">
          <div className="flex items-center gap-2">
            <span className="w-1.5 h-3.5 rounded-full bg-zinc-400" />
            <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-400">Cartão</h2>
          </div>
          <div className="grid grid-cols-4 gap-3 sm:gap-4">
            {filterList(cartaoServices).map((svc) => {
              const Icon = svc.icon;
              return (
                <button
                  key={svc.id}
                  type="button"
                  onClick={() => handleServiceClick(svc.view)}
                  className="flex flex-col items-center group text-center focus:outline-none"
                >
                  <div className="w-14 h-14 rounded-full bg-[#161616] group-hover:bg-[#202020] border border-[#242424] group-hover:border-zinc-500 flex items-center justify-center transition-all duration-200 group-active:scale-95 shadow-md">
                    <Icon className="w-6 h-6 text-zinc-200 group-hover:text-white transition-colors" />
                  </div>
                  <span className="mt-2 text-[11px] sm:text-xs font-medium text-zinc-300 group-hover:text-white line-clamp-1">
                    {svc.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // VIEW: 1. ECRÃ PRINCIPAL (HOME / INÍCIO - TEMA FINTECH ESCURO #000000)
  // =========================================================================
  const avatarSrc =
    user?.photoURL ||
    (isAdmin ? ASSETS.adminAvatar : ASSETS.adminAvatar);

  const clientFirstName =
    profile?.fullName?.split(' ')[0] || user?.displayName?.split(' ')[0] || 'Cliente';

  return (
    <div className="space-y-5 text-white">
      {profile?.accountFrozen && (
        <FrozenAccountBanner
          reason={profile.freezeReason}
          onContactSupport={() => onNavigate('support')}
        />
      )}

      {/* 1. CABEÇALHO SUPERIOR (Avatar à esquerda, Convidar + Sino à direita) */}
      <div className="flex items-center justify-between gap-3 pt-1">
        <div className="flex items-center gap-3 min-w-0">
          <div className="relative shrink-0">
            <img
              src={avatarSrc}
              alt={clientFirstName}
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-full object-cover border border-[#2E2E2E] bg-[#141414]"
            />
            <span
              className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full ring-2 ring-black ${
                profile?.kycStatus === 'verified' || profile?.kycStatus === 'approved'
                  ? 'bg-emerald-500'
                  : 'bg-amber-500'
              }`}
            />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <p className="text-sm font-display font-bold text-white truncate">
                {clientFirstName}
              </p>
              {profile?.accountFrozen && (
                <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-rose-950 text-rose-300 border border-rose-800">
                  Bloqueada
                </span>
              )}
            </div>
            <p className="text-[11px] font-mono text-zinc-400 truncate">
              ID: {(profile?.payId || user?.uid?.slice(0, 8) || 'MONEY-PAY').toUpperCase()}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Botão Pílula "Convidar" (abre Indique e Ganhe) */}
          <button
            type="button"
            onClick={() => onNavigate('referrals')}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white hover:bg-zinc-200 border border-white text-xs font-bold text-black transition active:scale-95 shadow-sm"
          >
            <Gift className="w-3.5 h-3.5 text-black" />
            <span>Convidar</span>
          </button>

          {/* Ícone de sino de notificações com indicador vermelho */}
          <div className="relative" ref={notifDropdownRef}>
            <button
              type="button"
              onClick={() => setNotifDropdownOpen((o) => !o)}
              aria-label="Notificações"
              className="relative w-9 h-9 rounded-full bg-[#181818] hover:bg-[#222222] border border-[#2C2C2C] flex items-center justify-center text-zinc-300 hover:text-white transition active:scale-95"
            >
              <Bell className="w-4 h-4" />
              {unreadNotifsCount > 0 && (
                <span className="absolute top-1 right-1 w-2.5 h-2.5 rounded-full bg-[#E11D48] ring-2 ring-black" />
              )}
            </button>

            {/* Notification Dropdown */}
            {notifDropdownOpen && (
              <div className="absolute right-0 mt-2 w-80 max-w-[90vw] rounded-2xl bg-[#121212] border border-[#242424] shadow-2xl z-40 overflow-hidden">
                <div className="px-4 py-3 border-b border-[#202020] flex items-center justify-between">
                  <span className="text-xs font-bold text-white">Notificações</span>
                  {unreadNotifsCount > 0 && (
                    <button
                      type="button"
                      onClick={() => void markAllNotificationsRead()}
                      className="text-xs text-zinc-400 hover:text-white transition"
                    >
                      Marcar lidas
                    </button>
                  )}
                </div>
                <div className="max-h-72 overflow-y-auto divide-y divide-[#1C1C1C]">
                  {notifications.length === 0 ? (
                    <p className="p-5 text-xs text-zinc-500 text-center">Sem notificações.</p>
                  ) : (
                    notifications.slice(0, 8).map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => {
                          void markNotificationRead(n.id);
                          setSelectedNotificationId(n.id);
                          setNotifDropdownOpen(false);
                          onNavigate('notifications');
                        }}
                        className={`w-full text-left px-4 py-3 hover:bg-[#181818] transition ${
                          !n.read ? 'bg-[#181818]/70' : ''
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {!n.read && <span className="w-1.5 h-1.5 rounded-full bg-[#E11D48] shrink-0" />}
                            <p className="text-xs font-semibold text-white truncate">{n.title || 'Notificação'}</p>
                          </div>
                          {n.status && (
                            <span className="px-1.5 py-0.5 rounded bg-[#1E1E1E] text-[10px] font-semibold text-zinc-300 shrink-0">
                              {statusLabelPt(n.status)}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-zinc-400 mt-0.5 line-clamp-2">{n.message}</p>
                        <div className="flex items-center justify-between gap-2 mt-1 text-[10px] text-zinc-500">
                          <span>{formatDateTime(n.createdAt)}</span>
                          {(n.transactionId || n.orderId) && (
                            <span className="font-mono truncate max-w-[120px]">{n.transactionId || n.orderId}</span>
                          )}
                        </div>
                      </button>
                    ))
                  )}
                </div>
                <div className="p-2.5 border-t border-[#202020] bg-[#0D0D0D]">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedNotificationId(null);
                      setNotifDropdownOpen(false);
                      onNavigate('notifications');
                    }}
                    className="w-full py-2 rounded-xl bg-[#1A1A1A] hover:bg-[#242424] border border-[#2A2A2A] text-xs font-semibold text-white transition text-center"
                  >
                    Ver todas as notificações
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 2. SECÇÃO DE SALDO (Valor Total Estimado, Dropdown das 6 Moedas e Botão Depositar) */}
      <section className="rounded-3xl bg-[#121212] border border-[#202020] p-5 sm:p-6 space-y-4 shadow-xl">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-zinc-400 tracking-wide">
              Valor Total Estimado
            </span>
            <button
              type="button"
              onClick={() => setPrivacyHidden((v) => !v)}
              className="p-1 rounded-lg text-zinc-400 hover:text-white transition"
              aria-label={privacyHidden ? 'Mostrar saldos' : 'Ocultar saldos'}
            >
              {privacyHidden ? (
                <EyeOff className="w-4 h-4 text-zinc-400" />
              ) : (
                <Eye className="w-4 h-4 text-zinc-400" />
              )}
            </button>
          </div>

          {/* Botão pílula "Depositar" em branco puro com texto preto */}
          <button
            type="button"
            onClick={() => onNavigate('deposit')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white hover:bg-zinc-200 text-black text-xs font-bold transition shadow-md active:scale-95"
          >
            <PlusCircle className="w-3.5 h-3.5 text-black" />
            <span>Depositar</span>
          </button>
        </div>

        {/* Linha do Valor Total + Dropdown Único das 6 Moedas */}
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-mono text-3xl sm:text-4xl font-extrabold tracking-tight tabular-nums text-white">
            {formatBalanceNumber(currentTotal)}
          </h2>

          <div className="relative" ref={currencyMenuRef}>
            <button
              type="button"
              onClick={() => setCurrencyMenuOpen((o) => !o)}
              aria-haspopup="listbox"
              aria-expanded={currencyMenuOpen}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#181818] hover:bg-[#202020] border border-[#2A2A2A] text-xs font-mono font-bold text-white transition active:scale-95"
            >
              <span>{CURRENCY_META[selectedCurrency]?.flag || '🪙'}</span>
              <span>{selectedCurrency}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-zinc-400 transition-transform ${
                  currencyMenuOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {currencyMenuOpen && (
              <div
                role="listbox"
                className="absolute left-0 mt-2 w-48 rounded-2xl bg-[#161616] border border-[#282828] shadow-2xl py-1.5 z-30"
              >
                {ALL_CURRENCIES.map((code) => {
                  const meta = CURRENCY_META[code];
                  const active = selectedCurrency === code;
                  return (
                    <button
                      key={code}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onClick={() => {
                        setSelectedCurrency(code);
                        setCurrencyMenuOpen(false);
                      }}
                      className={`w-full px-3.5 py-2 flex items-center justify-between text-left text-xs transition ${
                        active
                          ? 'bg-white/10 text-white font-bold'
                          : 'text-zinc-200 hover:bg-white/5'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        {meta.isCrypto ? (
                          <CryptoLogo code={code as CryptoCode} size={16} />
                        ) : (
                          <span className="text-sm">{meta.flag}</span>
                        )}
                        <span className="font-mono">{code}</span>
                      </span>
                      {active && <Check className="w-3.5 h-3.5 text-white" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Sub-informações de Saldo Disponível, Bloqueado e Taxa */}
        <div className="pt-3 border-t border-[#1E1E1E] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-3">
            <span className="text-zinc-400">
              Disponível:{' '}
              <strong className="text-emerald-400 font-mono">
                {privacyHidden ? '••••••' : formatBalanceNumber(currentAvail)}
              </strong>
            </span>
            {currentLocked > 0 && (
              <span className="text-zinc-400">
                Bloqueado:{' '}
                <strong className="text-amber-400 font-mono">
                  {privacyHidden ? '••••••' : formatBalanceNumber(currentLocked)}
                </strong>
              </span>
            )}
          </div>
          <span className="font-mono text-[11px] text-zinc-500">
            1 USDT ≈ {formatRate(exchangeConfig.sellRateAoa)}
          </span>
        </div>
      </section>

      {/* 3. LINHA DE 4 BOTÕES CIRCULARES RÁPIDOS */}
      {/* 1) Scan (#E11D48) | 2) Receber (#1A1A1A) | 3) Transferir (#1A1A1A) | 4) Mais (#1A1A1A) */}
      <section className="grid grid-cols-4 gap-3 text-center py-1">
        {/* 1) Scan - mantido exclusivamente em vermelho-coral */}
        <div className="flex flex-col items-center">
          <button
            type="button"
            onClick={() => onNavigate('pay')}
            aria-label="Scan QR Code"
            className="w-14 h-14 rounded-full bg-[#E11D48] hover:bg-[#BE123C] text-white flex items-center justify-center shadow-lg shadow-rose-950/50 transition-transform active:scale-95"
          >
            <Scan className="w-6 h-6 text-white" />
          </button>
          <span className="mt-2 text-xs font-medium text-zinc-200">Scan</span>
        </div>

        {/* 2) Receber */}
        <div className="flex flex-col items-center">
          <button
            type="button"
            onClick={() => onNavigate('deposit')}
            aria-label="Receber fundos"
            className="w-14 h-14 rounded-full bg-[#1A1A1A] hover:bg-[#252525] text-white border border-[#2B2B2B] flex items-center justify-center transition-transform active:scale-95 shadow-md"
          >
            <QrCode className="w-6 h-6 text-zinc-200" />
          </button>
          <span className="mt-2 text-xs font-medium text-zinc-200">Receber</span>
        </div>

        {/* 3) Transferir */}
        <div className="flex flex-col items-center">
          <button
            type="button"
            onClick={() => onNavigate('pay')}
            aria-label="Transferir dinheiro"
            className="w-14 h-14 rounded-full bg-[#1A1A1A] hover:bg-[#252525] text-white border border-[#2B2B2B] flex items-center justify-center transition-transform active:scale-95 shadow-md"
          >
            <ArrowRight className="w-6 h-6 text-zinc-200" />
          </button>
          <span className="mt-2 text-xs font-medium text-zinc-200">Transferir</span>
        </div>

        {/* 4) Mais */}
        <div className="flex flex-col items-center">
          <button
            type="button"
            onClick={() => setShowMoreServices(true)}
            aria-label="Mais serviços"
            className="w-14 h-14 rounded-full bg-[#1A1A1A] hover:bg-[#252525] text-white border border-[#2B2B2B] flex items-center justify-center transition-transform active:scale-95 shadow-md"
          >
            <MoreHorizontal className="w-6 h-6 text-zinc-200" />
          </button>
          <span className="mt-2 text-xs font-medium text-zinc-200">Mais</span>
        </div>
      </section>

      {/* 4. BANNER HORIZONTAL EM GRADIENTE ESCURO PARA AFILIADOS / RECOMPENSAS */}
      <section className="rounded-2xl p-4 sm:p-5 bg-gradient-to-r from-[#161616] via-[#1C1C1C] to-[#141414] border border-[#262626] flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xl">
        <div className="space-y-1 min-w-0">
          <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider text-zinc-300 bg-[#222222] border border-[#303030]">
            Campanha de Afiliados
          </span>
          <h3 className="font-display text-sm sm:text-base font-bold text-white tracking-tight">
            Ganhe até 15% de comissão instantânea
          </h3>
          <p className="text-xs text-zinc-400 max-w-md leading-relaxed">
            Convide amigos com o seu link exclusivo e receba lucros em tempo real por cada câmbio ou recarga realizada.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('referrals')}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-white hover:bg-zinc-200 text-black text-xs font-bold transition shadow-md shrink-0 active:scale-95"
        >
          <Gift className="w-3.5 h-3.5 text-black" />
          <span>Convidar amigos</span>
        </button>
      </section>

      {/* 5. MOEDAS FUNDING & CARTÃO (6 Moedas) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-xs font-bold uppercase tracking-wider text-zinc-400">
            Carteiras &amp; Ativos Principais
          </h3>
          <button
            type="button"
            onClick={() => onNavigate('wallets')}
            className="text-xs font-semibold text-zinc-400 hover:text-white transition inline-flex items-center gap-1"
          >
            Ver todos
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {ALL_CURRENCIES.map((code) => {
            const avail = getWalletBalance(profile, code);
            const meta = CURRENCY_META[code];
            const usdVal = avail * getAssetUsdValue(code, exchangeConfig);

            return (
              <button
                key={code}
                type="button"
                onClick={() => onNavigate('wallets')}
                className="rounded-2xl bg-[#121212] hover:bg-[#181818] border border-[#202020] hover:border-[#2C2C2C] p-3 text-left transition flex flex-col justify-between gap-2 shadow-xs group"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    {meta.isCrypto ? (
                      <CryptoLogo code={code as CryptoCode} size={22} />
                    ) : (
                      <span className="text-base leading-none">{meta.flag}</span>
                    )}
                    <span className="font-mono font-bold text-xs text-white">{code}</span>
                  </div>
                </div>

                <div className="pt-1">
                  <p className="font-mono text-sm font-bold text-white tabular-nums truncate">
                    {privacyHidden
                      ? '••••'
                      : meta.isCrypto
                      ? formatCrypto(avail, code as CryptoCode)
                      : formatFiat(avail, code)}
                  </p>
                  <p className="font-mono text-[10px] text-zinc-500 tabular-nums truncate">
                    {privacyHidden ? '••••' : `≈ $${usdVal.toFixed(2)}`}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 6. LISTA "TRANSAÇÕES RECENTES" LIMPA */}
      <section className="rounded-3xl bg-[#121212] border border-[#202020] p-5 space-y-3.5 shadow-xl">
        <div className="flex items-center justify-between pb-2 border-b border-[#1E1E1E]">
          <h3 className="font-display text-sm font-bold text-white">Transações recentes</h3>
          <button
            type="button"
            onClick={() => onNavigate('wallets')}
            className="text-xs font-semibold text-zinc-400 hover:text-white transition inline-flex items-center gap-1"
          >
            Ver todas
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {recentTx.length === 0 ? (
          <div className="py-8 text-center space-y-2">
            <p className="text-xs text-zinc-500">Sem transações recentes.</p>
            <button
              type="button"
              onClick={() => onNavigate('deposit')}
              className="px-4 py-2 rounded-full bg-[#181818] border border-[#2C2C2C] hover:border-zinc-500 text-xs font-semibold text-white transition"
            >
              Fazer primeiro depósito
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[#1A1A1A]">
            {recentTx.map((tx) => {
              const currencyLabel = tx.toCurrency || (tx.type === 'deposit' ? 'AOA' : 'USDT');
              const displayVal =
                currencyLabel === 'USDT' ||
                currencyLabel === 'USDC' ||
                currencyLabel === 'BTC' ||
                currencyLabel === 'ETH'
                  ? formatCrypto(tx.amountTo ?? tx.netAmount ?? tx.amountUsdt, currencyLabel as CryptoCode)
                  : formatFiat(tx.amountTo ?? tx.netAmount ?? tx.amountAoa, currencyLabel);

              const isSuccess = tx.status === 'completed' || tx.status === 'approved';
              const isPending = tx.status === 'pending' || tx.status === 'processing';
              const isReview = tx.status === 'under_review';

              return (
                <div
                  key={tx.id}
                  className="py-3 flex items-center justify-between gap-3 hover:bg-[#161616]/60 rounded-xl px-2 transition"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-[#181818] border border-[#242424] flex items-center justify-center shrink-0">
                      {tx.type === 'deposit' ? (
                        <PlusCircle className="w-5 h-5 text-emerald-400" />
                      ) : tx.type.startsWith('withdrawal') ? (
                        <ArrowUpRight className="w-5 h-5 text-rose-400" />
                      ) : tx.type === 'conversion' ? (
                        <ArrowLeftRight className="w-5 h-5 text-sky-400" />
                      ) : (
                        <Send className="w-5 h-5 text-zinc-300" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white truncate">
                        {txTypeLabelPt(tx.type)}
                      </p>
                      <p className="text-[11px] text-zinc-500 truncate">
                        {formatDateTime(tx.createdAt)}
                        {tx.networkCode ? ` · ${tx.networkCode}` : ''}
                      </p>
                      {tx.failureReason && (tx.status === 'failed' || tx.status === 'cancelled' || tx.status === 'expired' || tx.status === 'refunded') && (
                        <p className="text-[11px] text-rose-400/90 truncate max-w-[220px]">
                          {tx.failureReason}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <p className="font-mono text-xs font-bold text-white tabular-nums">
                      {privacyHidden ? '••••••' : displayVal}
                    </p>
                    <p
                      className={`text-[11px] font-semibold ${
                        isSuccess
                          ? 'text-emerald-400'
                          : isPending
                          ? 'text-amber-400'
                          : isReview
                          ? 'text-yellow-400'
                          : 'text-rose-400'
                      }`}
                    >
                      {isSuccess
                        ? 'Sucesso'
                        : isPending
                        ? 'Pendente'
                        : isReview
                        ? 'Em análise'
                        : statusLabelPt(tx.status)}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
