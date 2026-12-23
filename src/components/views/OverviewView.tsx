import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  Building2,
  Check,
  ChevronDown,
  CreditCard,
  Eye,
  EyeOff,
  PlusCircle,
  QrCode,
  Send,
  Users,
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

interface OverviewViewProps {
  onNavigate: (view: AppView) => void;
}

const ALL_CURRENCIES: WalletCurrency[] = ['USD', 'AOA', 'USDT', 'USDC', 'EUR', 'BTC'];

const CURRENCY_META: Record<WalletCurrency, { label: string; isCrypto: boolean; flag?: string; decimals: number }> = {
  USD: { label: 'Dólar Americano', isCrypto: false, flag: '🇺🇸', decimals: 2 },
  AOA: { label: 'Kwanza Angolano', isCrypto: false, flag: '🇦🇴', decimals: 2 },
  USDT: { label: 'Tether USD', isCrypto: true, decimals: 2 },
  USDC: { label: 'USD Coin', isCrypto: true, decimals: 2 },
  EUR: { label: 'Euro', isCrypto: false, flag: '🇪🇺', decimals: 2 },
  BTC: { label: 'Bitcoin', isCrypto: true, decimals: 8 },
};

export const OverviewView: React.FC<OverviewViewProps> = ({ onNavigate }) => {
  const { profile, exchangeConfig, integrations, transactions, environment } = useApp();
  const [selectedCurrency, setSelectedCurrency] = useState<WalletCurrency>('USD');
  const [privacyHidden, setPrivacyHidden] = useState<boolean>(false);
  const [currencyMenuOpen, setCurrencyMenuOpen] = useState<boolean>(false);
  const currencyMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (currencyMenuRef.current && !currencyMenuRef.current.contains(e.target as Node)) {
        setCurrencyMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const applePayReady = integrations.some(
    (i) => i.id === 'apple_pay' && i.enabled && i.connectionState === 'connected',
  );

  const recentTx = transactions.slice(0, 6);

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
    // For USDT / USDC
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

  return (
    <div className="space-y-6">
      {profile?.accountFrozen && (
        <FrozenAccountBanner
          reason={profile.freezeReason}
          onContactSupport={() => onNavigate('support')}
        />
      )}
      {/* Funding & Card Wallet Hero + Digital Card */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-8 rounded-2xl bg-[#0A192F] text-white p-6 lg:p-8 border border-slate-800 flex flex-col justify-between gap-6">
          <div className="space-y-3">
            {/* Upper label + Eye/EyeOff toggle right next to PATRIMÓNIO TOTAL */}
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                PATRIMÓNIO TOTAL
              </span>
              <button
                type="button"
                onClick={() => setPrivacyHidden((v) => !v)}
                className="p-1 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition"
                aria-label={privacyHidden ? 'Mostrar saldos' : 'Ocultar saldos'}
                title={privacyHidden ? 'Mostrar saldos' : 'Ocultar saldos'}
              >
                {privacyHidden ? (
                  <EyeOff className="w-4 h-4 text-amber-400" />
                ) : (
                  <Eye className="w-4 h-4 text-slate-300" />
                )}
              </button>
            </div>

            {/* Main Balance + Compact Currency Dropdown [ USD ▾ ] */}
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="font-mono text-3xl sm:text-4xl font-bold tracking-tight tabular-nums text-white">
                {formatBalanceNumber(currentTotal)}
              </h1>

              <div className="relative" ref={currencyMenuRef}>
                <button
                  type="button"
                  onClick={() => setCurrencyMenuOpen((o) => !o)}
                  aria-haspopup="listbox"
                  aria-expanded={currencyMenuOpen}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-mono font-bold text-white transition"
                >
                  <span>{selectedCurrency}</span>
                  <ChevronDown className={`w-3.5 h-3.5 text-slate-300 transition-transform ${currencyMenuOpen ? 'rotate-180' : ''}`} />
                </button>

                {currencyMenuOpen && (
                  <div
                    role="listbox"
                    className="absolute left-0 mt-2 w-48 rounded-xl bg-[#07111F] border border-slate-700 shadow-2xl py-1.5 z-30"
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
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'text-slate-200 hover:bg-white/5'
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            {meta.isCrypto ? (
                              <CryptoLogo code={code as CryptoCode} size={16} />
                            ) : (
                              <span className="text-sm">{meta.flag}</span>
                            )}
                            <span className="font-mono font-bold">{code}</span>
                          </span>
                          {active && <Check className="w-3.5 h-3.5 text-emerald-400" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {!privacyHidden && selectedCurrency !== 'USD' && (
              <p className="font-mono text-xs text-slate-400 tabular-nums">
                ≈ ${portfolioSummary.totalUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD
              </p>
            )}
          </div>

          {/* Available vs Locked Breakdown in Selected Currency */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 py-3 border-y border-white/10">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-slate-400">Saldo disponível</p>
              <p className="mt-1 font-mono text-base font-bold text-emerald-300 tabular-nums">
                {privacyHidden ? '••••••••' : formatBalanceNumber(currentAvail)}
              </p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider text-slate-400">Saldo bloqueado</p>
              <p className="mt-1 font-mono text-base font-bold text-amber-300 tabular-nums">
                {privacyHidden ? '••••••••' : formatBalanceNumber(currentLocked)}
              </p>
              {Object.values(profile?.cardQuarantineAmounts || {}).some((v) => Number(v) > 0) && (
                <span className="mt-1 inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/20 text-amber-300 border border-amber-400/30">
                  Em análise de segurança (Cartão)
                </span>
              )}
            </div>
            <div className="col-span-2 sm:col-span-1">
              <p className="text-[11px] uppercase tracking-wider text-slate-400">Taxa de referência</p>
              <p className="mt-1 font-mono text-sm font-semibold text-white tabular-nums">
                1 USDT = {formatRate(exchangeConfig.sellRateAoa)}
              </p>
            </div>
          </div>

          {/* 2x3 Grid Quick Actions */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('deposit')}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 text-[#050C17] text-xs font-bold hover:bg-emerald-400 transition shadow-sm"
            >
              <PlusCircle className="w-4 h-4" />
              Depositar
            </button>
            <button
              type="button"
              onClick={() => onNavigate('withdraw')}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-white/20 text-white text-xs font-semibold hover:bg-white/10 transition"
            >
              <Send className="w-4 h-4" />
              Enviar
            </button>
            <button
              type="button"
              onClick={() => onNavigate('converter')}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-white/20 text-white text-xs font-semibold hover:bg-white/10 transition"
            >
              <ArrowLeftRight className="w-4 h-4" />
              Converter
            </button>
            <button
              type="button"
              onClick={() => onNavigate('card')}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-white/20 text-white text-xs font-semibold hover:bg-white/10 transition"
            >
              <CreditCard className="w-4 h-4 text-emerald-400" />
              Cartão
            </button>
            <button
              type="button"
              onClick={() => onNavigate('pay')}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500/20 text-emerald-200 border border-emerald-400/30 text-xs font-bold hover:bg-emerald-500/30 transition"
            >
              <QrCode className="w-4 h-4 text-emerald-300" />
              MONEY PAY Pay
            </button>
            <button
              type="button"
              onClick={() => onNavigate('p2p')}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white/5 text-emerald-300 border border-emerald-500/30 text-xs font-bold hover:bg-white/10 transition"
            >
              <Users className="w-4 h-4 text-emerald-400" />
              Mercado P2P
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('card')}
          className="lg:col-span-4 text-left rounded-2xl focus:outline-none focus:ring-2 focus:ring-emerald-500 flex flex-col justify-center"
        >
          <MoneyPayDigitalCard
            holderName={profile?.fullName || 'Cliente MONEY PAY'}
            status={profile?.cardStatus || 'not_issued'}
            last4={profile?.cardLast4}
            expiry={profile?.cardExpiry}
            kycVerified={profile?.kycStatus === 'verified' || profile?.kycStatus === 'approved'}
            issuerAuthorized={Boolean(profile?.cardIssuerAuthorized)}
            isDemo={environment === 'demo'}
            compact
          />
        </button>
      </section>

      {/* 6 Currencies Wallet Cards Grid */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-sm font-bold text-[#0A192F] dark:text-white">
            Moedas Funding &amp; Cartão (USDT, USDC, BTC, EUR, USD, AOA)
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('wallets')}
            className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1"
          >
            Ver todas as carteiras
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {ALL_CURRENCIES.map((code) => {
            const avail = getWalletBalance(profile, code);
            const locked = getWalletLocked(profile, code);
            const meta = CURRENCY_META[code];
            const usdVal = avail * getAssetUsdValue(code, exchangeConfig);

            return (
              <button
                key={code}
                type="button"
                onClick={() => onNavigate('wallets')}
                className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-4 text-left hover:border-emerald-500 transition flex flex-col justify-between gap-3 shadow-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    {meta.isCrypto ? (
                      <CryptoLogo code={code as CryptoCode} size={26} />
                    ) : (
                      <span className="text-lg leading-none" aria-hidden="true">
                        {meta.flag}
                      </span>
                    )}
                    <div>
                      <p className="font-mono text-sm font-bold text-[#0A192F] dark:text-white leading-none">
                        {code}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5">{meta.label}</p>
                    </div>
                  </div>
                  <span className="font-mono text-xs text-slate-500 tabular-nums">
                    {privacyHidden ? '••••••' : `≈ $${usdVal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                  </span>
                </div>

                <div className="flex items-end justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-slate-400">Disponível</p>
                    <p className="font-mono text-sm font-bold tabular-nums text-[#0A192F] dark:text-white">
                      {privacyHidden
                        ? '••••••••'
                        : meta.isCrypto
                        ? formatCrypto(avail, code as CryptoCode)
                        : formatFiat(avail, code)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] uppercase tracking-wider text-slate-400">Bloqueado</p>
                    <p className="font-mono text-xs font-medium tabular-nums text-amber-600 dark:text-amber-400">
                      {privacyHidden
                        ? '••••••'
                        : meta.isCrypto
                        ? formatCrypto(locked, code as CryptoCode)
                        : formatFiat(locked, code)}
                    </p>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Chart + Payment Methods */}
      <section className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 min-w-0 rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6 shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-display text-base font-semibold text-[#0A192F] dark:text-white">
                Evolução de referência AOA / USDT
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Baseada na cotação atual definida no Painel Master
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('deposit')}
              className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1"
            >
              Depositar
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData}>
                <defs>
                  <linearGradient id="mpRateGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10B981" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#10B981" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
                <YAxis
                  domain={['dataMin - 15', 'dataMax + 15']}
                  tick={{ fontSize: 11, fill: '#94A3B8' }}
                  axisLine={false}
                  tickLine={false}
                  width={54}
                />
                <Tooltip
                  formatter={(v: unknown) => [`${Number(v)} Kz`, 'Cotação']}
                  contentStyle={{
                    backgroundColor: '#0A192F',
                    border: '1px solid #1E293B',
                    borderRadius: '8px',
                    color: '#FFFFFF',
                    fontSize: '12px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="rate"
                  stroke="#10B981"
                  strokeWidth={2}
                  fill="url(#mpRateGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-4 rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6 flex flex-col justify-between shadow-xs">
          <div>
            <h2 className="font-display text-base font-semibold text-[#0A192F] dark:text-white">
              Canais de carregamento
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Métodos suportados para financiar o cartão e carteiras
            </p>

            <div className="mt-5 divide-y divide-slate-100 dark:divide-slate-800">
              {[
                { name: 'Cartão Visa', fee: `Taxa ${exchangeConfig.feePurchasePct ?? 3}%`, icon: CreditCard },
                { name: 'Cartão Mastercard', fee: `Taxa ${exchangeConfig.feePurchasePct ?? 3}%`, icon: CreditCard },
                { name: 'Apple Pay', fee: applePayReady ? `Taxa ${exchangeConfig.feePurchasePct ?? 3}%` : 'Pendente', icon: CreditCard },
                { name: 'Transferência / SEPA', fee: `Taxa ${exchangeConfig.feePurchasePct ?? 3}%`, icon: Building2 },
                { name: 'Depósito Cripto On-Chain', fee: 'USDT · USDC · BTC', icon: QrCode },
              ].map((m) => {
                const Icon = m.icon;
                return (
                  <button
                    key={m.name}
                    type="button"
                    onClick={() => onNavigate('deposit')}
                    className="w-full py-3 flex items-center justify-between text-left hover:text-emerald-700 dark:hover:text-emerald-400 transition"
                  >
                    <span className="flex items-center gap-3 text-sm font-medium">
                      <Icon className="w-4 h-4 text-slate-500" />
                      {m.name}
                    </span>
                    <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {m.fee}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('deposit')}
            className="mt-4 w-full py-2.5 rounded-lg bg-[#0A192F] dark:bg-emerald-600 text-white text-xs font-semibold hover:opacity-90 transition"
          >
            Carregar carteira
          </button>
        </div>
      </section>

      {/* Recent Transactions */}
      <section className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6 shadow-xs">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-display text-base font-semibold text-[#0A192F] dark:text-white">
            Atividade recente
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('wallets')}
            className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
          >
            Ver histórico completo
          </button>
        </div>

        {recentTx.length === 0 ? (
          <div className="py-10 text-center">
            <p className="text-sm text-slate-500 dark:text-slate-400">Sem operações registadas ainda.</p>
            <button
              type="button"
              onClick={() => onNavigate('deposit')}
              className="mt-4 px-5 py-2.5 rounded-lg bg-[#0A192F] dark:bg-emerald-600 text-white text-xs font-semibold hover:opacity-90 transition"
            >
              Depositar fundos
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-3 pr-4">Operação</th>
                  <th className="py-3 px-4">Referência</th>
                  <th className="py-3 px-4">Data</th>
                  <th className="py-3 px-4">Estado</th>
                  <th className="py-3 pl-4 text-right">Montante</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
                {recentTx.map((tx) => {
                  const currencyLabel = tx.toCurrency || (tx.type === 'deposit' ? 'AOA' : 'USDT');
                  const displayVal =
                    currencyLabel === 'USDT' || currencyLabel === 'USDC' || currencyLabel === 'BTC' || currencyLabel === 'ETH'
                      ? formatCrypto(tx.amountTo ?? tx.netAmount ?? tx.amountUsdt, currencyLabel as CryptoCode)
                      : formatFiat(tx.amountTo ?? tx.netAmount ?? tx.amountAoa, currencyLabel);
                  return (
                    <tr key={tx.id} className="hover:bg-slate-50 dark:hover:bg-[#07111F]/50 transition">
                      <td className="py-3 pr-4 font-medium text-[#0A192F] dark:text-white whitespace-nowrap">
                        {txTypeLabelPt(tx.type)}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {tx.reference}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {formatDateTime(tx.createdAt)}
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap">
                        <span
                          className={
                            tx.status === 'completed' || tx.status === 'approved'
                              ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                              : tx.status === 'pending' || tx.status === 'processing' || tx.status === 'under_review'
                              ? 'text-amber-700 dark:text-amber-400 font-medium'
                              : 'text-red-700 dark:text-red-400 font-medium'
                          }
                        >
                          {statusLabelPt(tx.status)}
                        </span>
                        <span className="text-slate-400"> · {tx.environment === 'demo' ? 'Demo' : 'Prod'}</span>
                      </td>
                      <td className="py-3 pl-4 text-right font-mono tabular-nums font-medium text-[#0A192F] dark:text-white whitespace-nowrap">
                        {privacyHidden ? '••••••' : displayVal}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
