import React, { useMemo } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  Building2,
  CreditCard,
  PlusCircle,
  QrCode,
  Send,
  TrendingDown,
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
import { getWalletBalance, useApp } from '../../contexts/AppContext';
import { AppView, WalletCurrency } from '../../types';
import {
  formatCrypto,
  formatDateTime,
  formatFiat,
  formatRate,
  statusLabelPt,
  txTypeLabelPt,
} from '../../lib/format';
import { MoneyPayDigitalCard } from '../AssetLogos';

interface OverviewViewProps {
  onNavigate: (view: AppView) => void;
}

const WALLET_STRIP: { code: WalletCurrency; label: string; isCrypto: boolean }[] = [
  { code: 'AOA', label: 'Kwanza', isCrypto: false },
  { code: 'EUR', label: 'Euro', isCrypto: false },
  { code: 'USD', label: 'Dólar', isCrypto: false },
  { code: 'GBP', label: 'Libra', isCrypto: false },
  { code: 'USDT', label: 'Tether', isCrypto: true },
  { code: 'USDC', label: 'USD Coin', isCrypto: true },
  { code: 'BTC', label: 'Bitcoin', isCrypto: true },
  { code: 'ETH', label: 'Ethereum', isCrypto: true },
  { code: 'SOL', label: 'Solana', isCrypto: true },
  { code: 'BNB', label: 'BNB', isCrypto: true },
  { code: 'TRX', label: 'TRON', isCrypto: true },
  { code: 'XRP', label: 'Ripple', isCrypto: true },
];

export const OverviewView: React.FC<OverviewViewProps> = ({ onNavigate }) => {
  const { profile, exchangeConfig, integrations, transactions, environment, t } = useApp();
  const applePayReady = integrations.some((i) => i.id === 'apple_pay' && i.enabled && i.connectionState === 'connected');

  const recentTx = transactions.slice(0, 6);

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
      {/* Primary Buy Crypto Highlight + Compact Digital Card */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-8 rounded-2xl bg-[#0A192F] text-white p-6 lg:p-8 border border-slate-800 flex flex-col justify-between gap-6">
          <div className="max-w-xl">
            <p className="text-xs font-medium text-emerald-300">
              {t('tagline')}
            </p>
            <h1 className="mt-2 font-display text-2xl lg:text-3xl font-bold tracking-tight">
              Adiciona fundos e converte divisas globais
            </h1>
            <p className="mt-2 text-sm text-slate-300 leading-relaxed">
              Carrega via Visa, Mastercard, Transferência Bancária, SEPA ou depósito cripto (USDT, USDC, BTC, ETH, SOL, BNB, TRX, XRP). Cotação de referência: <strong className="font-mono text-white">1 USDT = {formatRate(exchangeConfig.sellRateAoa)}</strong>.
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              onClick={() => onNavigate('p2p')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-sm font-semibold hover:bg-emerald-500/30 transition whitespace-nowrap"
            >
              <Users className="w-4 h-4 text-emerald-400" />
              Mercado P2P (Escrow)
            </button>
            <button
              onClick={() => onNavigate('deposit')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 text-[#050C17] text-sm font-semibold hover:bg-emerald-400 transition whitespace-nowrap"
            >
              <PlusCircle className="w-4 h-4" />
              Adicionar fundos
            </button>
            <button
              onClick={() => onNavigate('sell')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-white/20 text-white text-sm font-medium hover:bg-white/10 transition whitespace-nowrap"
            >
              <TrendingDown className="w-4 h-4" />
              Vender
            </button>
            <button
              onClick={() => onNavigate('converter')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-white/20 text-white text-sm font-medium hover:bg-white/10 transition whitespace-nowrap"
            >
              <ArrowLeftRight className="w-4 h-4" />
              Converter
            </button>
            <button
              onClick={() => onNavigate('withdraw')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-white/20 text-white text-sm font-medium hover:bg-white/10 transition whitespace-nowrap"
            >
              <Send className="w-4 h-4" />
              Levantar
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
            issuerAuthorized={Boolean(profile?.cardIssuerAuthorized)}
            isDemo={environment === 'demo'}
            compact
          />
        </button>
      </section>

      {/* Segregated Multi-Currency Wallet Strip */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-sm font-bold text-[#0A192F] dark:text-white">
            Carteiras segregadas ({environment === 'demo' ? 'Demonstração' : 'Produção'})
          </h2>
          <button
            onClick={() => onNavigate('wallets')}
            className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1"
          >
            Ver todas
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {WALLET_STRIP.map((w) => {
            const bal = getWalletBalance(profile, w.code);
            return (
              <button
                key={w.code}
                type="button"
                onClick={() => onNavigate('wallets')}
                className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-3.5 text-left hover:border-emerald-500 transition"
              >
                <p className="text-[11px] text-slate-500 font-medium flex items-center justify-between">
                  <span>{w.label}</span>
                  <span className="font-mono font-bold text-[#0A192F] dark:text-white">{w.code}</span>
                </p>
                <p
                  className={`mt-2 font-mono text-sm font-bold tabular-nums truncate ${
                    w.isCrypto
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-[#0A192F] dark:text-white'
                  }`}
                >
                  {w.isCrypto
                    ? (w.code === 'BTC' || w.code === 'ETH' ? bal.toFixed(4) : bal.toFixed(2))
                    : bal.toLocaleString('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Chart + Payment Methods */}
      <section className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 min-w-0 rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6">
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
              onClick={() => onNavigate('deposit')}
              className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1"
            >
              Adicionar fundos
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

        <div className="lg:col-span-4 rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6 flex flex-col justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-[#0A192F] dark:text-white">
              Métodos de pagamento
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Canais disponíveis e em preparação
            </p>

            <div className="mt-5 divide-y divide-slate-100 dark:divide-slate-800">
              {[
                { name: 'Cartão Visa', fee: `Taxa ${exchangeConfig.feePurchasePct ?? 3}%`, icon: CreditCard },
                { name: 'Cartão Mastercard', fee: `Taxa ${exchangeConfig.feePurchasePct ?? 3}%`, icon: CreditCard },
                { name: 'Apple Pay', fee: applePayReady ? `Taxa ${exchangeConfig.feePurchasePct ?? 3}%` : 'Pendente', icon: CreditCard },
                { name: 'Transferência / SEPA', fee: `Taxa ${exchangeConfig.feePurchasePct ?? 3}%`, icon: Building2 },
                { name: 'Depósito Cripto On-Chain', fee: '8 criptos', icon: QrCode },
              ].map((m) => {
                const Icon = m.icon;
                return (
                  <button
                    key={m.name}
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
            onClick={() => onNavigate('deposit')}
            className="mt-4 w-full py-2.5 rounded-lg bg-[#0A192F] dark:bg-emerald-600 text-white text-xs font-semibold hover:opacity-90 transition"
          >
            Carregar carteira
          </button>
        </div>
      </section>

      {/* Recent Transactions */}
      <section className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-display text-base font-semibold text-[#0A192F] dark:text-white">
            {t('recentOps')}
          </h2>
          <button
            onClick={() => onNavigate('wallets')}
            className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
          >
            Ver histórico completo
          </button>
        </div>

        {recentTx.length === 0 ? (
          <div className="py-10 text-center">
            <p className="text-sm text-slate-500 dark:text-slate-400">{t('noTransactions')}</p>
            <button
              onClick={() => onNavigate('deposit')}
              className="mt-4 px-5 py-2.5 rounded-lg bg-[#0A192F] dark:bg-emerald-600 text-white text-xs font-semibold hover:opacity-90 transition"
            >
              Adicionar fundos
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
                    currencyLabel === 'USDT' || currencyLabel === 'USDC' || currencyLabel === 'ETH'
                      ? formatCrypto(tx.amountTo ?? tx.netAmount ?? tx.amountUsdt, currencyLabel)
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
                            tx.status === 'completed'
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
                        {displayVal}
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
