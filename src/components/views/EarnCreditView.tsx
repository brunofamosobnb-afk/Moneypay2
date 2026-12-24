import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Landmark,
  Lock,
  ShieldCheck,
  TrendingUp,
  Unlock,
} from 'lucide-react';
import { getWalletBalance, useApp } from '../../contexts/AppContext';
import { EarnAsset, EarnPlanType, LoanCollateralAsset } from '../../types';
import { CryptoLogo } from '../AssetLogos';
import { formatDateTime } from '../../lib/format';

export const EarnCreditView: React.FC<{ onBack?: () => void }> = ({ onBack }) => {
  const {
    profile,
    exchangeConfig,
    platformEarn,
    earnSubscriptions,
    cryptoLoans,
    subscribeEarn,
    redeemEarn,
    takeCryptoLoan,
    repayCryptoLoan,
  } = useApp();

  const [tab, setTab] = useState<'earn' | 'credit'>('earn');

  // Simple Earn state
  const [earnAsset, setEarnAsset] = useState<EarnAsset>('USDT');
  const [planType, setPlanType] = useState<EarnPlanType>('flexible');
  const [earnAmount, setEarnAmount] = useState('');
  const [subscribing, setSubscribing] = useState(false);
  const [redeemingId, setRedeemingId] = useState<string | null>(null);

  // Crypto Credit state
  const [collateralAsset, setCollateralAsset] = useState<LoanCollateralAsset>('BTC');
  const [collateralAmount, setCollateralAmount] = useState('');
  const [ltvPct, setLtvPct] = useState<number>(50);
  const [borrowing, setBorrowing] = useState(false);
  const [repayingId, setRepayingId] = useState<string | null>(null);

  const availEarnBal = getWalletBalance(profile, earnAsset);
  const activeApy =
    earnAsset === 'USDT'
      ? planType === 'flexible'
        ? platformEarn.usdtFlexibleApy
        : platformEarn.usdtLocked30dApy
      : planType === 'flexible'
      ? platformEarn.usdcFlexibleApy
      : platformEarn.usdcLocked30dApy;

  const estEarnAnnual = (Number(earnAmount) || 0) * (activeApy / 100);
  const estEarn30d = estEarnAnnual / 12;

  const availColBal = getWalletBalance(profile, collateralAsset);
  const colPriceUsd =
    collateralAsset === 'BTC'
      ? exchangeConfig.btcPriceUsd || 92000
      : exchangeConfig.ethPriceUsd || 3200;
  const colNumeric = Math.max(0, Number(collateralAmount.replace(/,/g, '.')) || 0);
  const colValueUsd = colNumeric * colPriceUsd;
  const loanReceiveUsdt = (colValueUsd * ltvPct) / 100;
  const loanApr = platformEarn.loanInterestAprPct || 6.5;
  const loanRepayEst = loanReceiveUsdt * (1 + loanApr / 100 / 12);

  const activeEarnTotalUsd = useMemo(
    () =>
      earnSubscriptions
        .filter((s) => s.status === 'ACTIVE')
        .reduce((acc, s) => acc + Number(s.principal || 0), 0),
    [earnSubscriptions],
  );

  const activeLoanTotalUsdt = useMemo(
    () =>
      cryptoLoans
        .filter((l) => l.status === 'ACTIVE')
        .reduce((acc, l) => acc + Number(l.principalUsdt || 0), 0),
    [cryptoLoans],
  );

  const handleSubscribe = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(earnAmount.replace(/,/g, '.'));
    if (!Number.isFinite(num) || num <= 0) return;
    setSubscribing(true);
    try {
      const res = await subscribeEarn({ asset: earnAsset, planType, amount: num });
      if (res.ok) setEarnAmount('');
    } finally {
      setSubscribing(false);
    }
  };

  const handleRedeem = async (subId: string) => {
    setRedeemingId(subId);
    try {
      await redeemEarn(subId);
    } finally {
      setRedeemingId(null);
    }
  };

  const handleTakeLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (colNumeric <= 0) return;
    setBorrowing(true);
    try {
      const res = await takeCryptoLoan({
        collateralAsset,
        collateralAmount: colNumeric,
        ltvPct,
      });
      if (res.ok) setCollateralAmount('');
    } finally {
      setBorrowing(false);
    }
  };

  const handleRepay = async (loanId: string) => {
    setRepayingId(loanId);
    try {
      await repayCryptoLoan(loanId);
    } finally {
      setRepayingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <section className="rounded-2xl bg-[#0A192F] text-white p-6 lg:p-7 border border-slate-800 flex flex-wrap items-center justify-between gap-6">
        <div className="space-y-1.5 max-w-2xl">
          <div className="flex items-center gap-2.5 text-emerald-400 text-xs font-semibold">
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
            <Landmark className="w-4 h-4" />
            <span>MONEY PAY Earn &amp; Crédito</span>
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight">
            Rentabilize stablecoins ou aceda a liquidez sem vender cripto
          </h1>
          <p className="text-xs sm:text-sm text-slate-300">
            Subscreva USDT/USDC em planos Flexíveis ou Bloqueados (30 dias) com taxas controladas em tempo real, ou bloqueie BTC/ETH como garantia (LTV 50%–65%) para receber USDT imediatamente.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3 min-w-[240px]">
          <div className="p-3.5 rounded-xl bg-white/5 border border-white/10">
            <p className="text-[11px] uppercase tracking-wider text-slate-400">Em Simple Earn</p>
            <p className="font-mono text-lg font-bold text-emerald-300 tabular-nums mt-0.5">
              ${activeEarnTotalUsd.toFixed(2)}
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-white/5 border border-white/10">
            <p className="text-[11px] uppercase tracking-wider text-slate-400">Crédito Ativo</p>
            <p className="font-mono text-lg font-bold text-amber-300 tabular-nums mt-0.5">
              ${activeLoanTotalUsdt.toFixed(2)}
            </p>
          </div>
        </div>
      </section>

      {/* Primary Switch Tabs */}
      <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A192F] p-1 gap-1">
        <button
          type="button"
          onClick={() => setTab('earn')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition ${
            tab === 'earn'
              ? 'bg-[#0A192F] text-white dark:bg-emerald-600'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <TrendingUp className="w-4 h-4" />
          <span>Simple Earn</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('credit')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition ${
            tab === 'credit'
              ? 'bg-[#0A192F] text-white dark:bg-emerald-600'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Lock className="w-4 h-4" />
          <span>Crédito Cripto</span>
        </button>
      </div>

      {tab === 'earn' ? (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          {/* Subscription Form */}
          <form
            onSubmit={(e) => void handleSubscribe(e)}
            className="lg:col-span-6 rounded-2xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6 space-y-5"
          >
            <h2 className="font-display text-lg font-bold text-[#0A192F] dark:text-white">
              Subscrever Simple Earn
            </h2>

            {/* Asset selector */}
            <div className="grid grid-cols-2 gap-3">
              {(['USDT', 'USDC'] as EarnAsset[]).map((asset) => {
                const active = earnAsset === asset;
                const bal = getWalletBalance(profile, asset);
                return (
                  <button
                    key={asset}
                    type="button"
                    onClick={() => setEarnAsset(asset)}
                    className={`p-3.5 rounded-xl border text-left transition ${
                      active
                        ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <CryptoLogo code={asset} size={20} />
                      <span className="font-mono text-sm font-bold text-[#0A192F] dark:text-white">{asset}</span>
                    </div>
                    <p className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                      Disp.: {bal.toFixed(2)} {asset}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Plan selector */}
            <div className="grid grid-cols-2 gap-3">
              {(
                [
                  {
                    id: 'flexible' as const,
                    label: 'Flexível',
                    desc: 'Resgate a qualquer momento',
                    apy: earnAsset === 'USDT' ? platformEarn.usdtFlexibleApy : platformEarn.usdcFlexibleApy,
                  },
                  {
                    id: 'locked_30d' as const,
                    label: 'Bloqueado 30 dias',
                    desc: 'Rendimento superior fixo',
                    apy: earnAsset === 'USDT' ? platformEarn.usdtLocked30dApy : platformEarn.usdcLocked30dApy,
                  },
                ]
              ).map((p) => {
                const active = planType === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPlanType(p.id)}
                    className={`p-3.5 rounded-xl border text-left transition ${
                      active
                        ? 'border-emerald-600 bg-[#0A192F] text-white dark:bg-emerald-600'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07111F]'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-bold">{p.label}</span>
                      <span className={`font-mono text-sm font-bold ${active ? 'text-emerald-300 dark:text-white' : 'text-emerald-600 dark:text-emerald-400'}`}>
                        {p.apy}% APY
                      </span>
                    </div>
                    <p className={`text-[11px] mt-1 ${active ? 'text-slate-300 dark:text-white/85' : 'text-slate-500'}`}>
                      {p.desc}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Amount */}
            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <label className="font-medium text-slate-600 dark:text-slate-300">
                  Montante ({earnAsset}) · mín. {platformEarn.minSubscribeAmount || 10}
                </label>
                <button
                  type="button"
                  onClick={() => setEarnAmount(availEarnBal.toFixed(2))}
                  className="font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
                >
                  MAX ({availEarnBal.toFixed(2)})
                </button>
              </div>
              <input
                type="number"
                step="0.01"
                min={platformEarn.minSubscribeAmount || 10}
                required
                value={earnAmount}
                onChange={(e) => setEarnAmount(e.target.value)}
                placeholder="100.00"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-lg font-bold tabular-nums"
              />
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 text-xs space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-500">Taxa anual estimada (APY)</span>
                <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">{activeApy}%</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Rendimento estimado (30 dias)</span>
                <span className="font-mono font-semibold text-[#0A192F] dark:text-white tabular-nums">
                  +{estEarn30d.toFixed(2)} {earnAsset}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Rendimento estimado (12 meses)</span>
                <span className="font-mono font-semibold text-[#0A192F] dark:text-white tabular-nums">
                  +{estEarnAnnual.toFixed(2)} {earnAsset}
                </span>
              </div>
            </div>

            <button
              type="submit"
              disabled={subscribing || availEarnBal < (platformEarn.minSubscribeAmount || 10)}
              className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition disabled:opacity-50"
            >
              {subscribing ? 'A subscrever...' : `Subscrever ${earnAsset} (${activeApy}% APY)`}
            </button>
          </form>

          {/* Active & Historical Subscriptions */}
          <div className="lg:col-span-6 rounded-2xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <h2 className="font-display text-base font-bold text-[#0A192F] dark:text-white">
              As minhas subscrições ({earnSubscriptions.length})
            </h2>
            {earnSubscriptions.length === 0 ? (
              <p className="py-10 text-center text-xs text-slate-500">
                Ainda não possui subscrições Simple Earn.
              </p>
            ) : (
              <div className="space-y-3">
                {earnSubscriptions.map((sub) => {
                  const isActive = sub.status === 'ACTIVE';
                  const matured =
                    sub.planType === 'flexible' ||
                    !sub.maturesAtMs ||
                    Date.now() >= sub.maturesAtMs;
                  const days = Math.max(0, (Date.now() - (sub.startedAtMs || Date.now())) / (1000 * 60 * 60 * 24));
                  const accrued = Number(((sub.principal * (sub.apyPct / 100) * days) / 365).toFixed(4));
                  return (
                    <div
                      key={sub.id}
                      className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07111F] space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="font-mono text-sm font-bold text-[#0A192F] dark:text-white">
                            {sub.principal.toFixed(2)} {sub.asset}{' '}
                            <span className="text-xs font-sans font-semibold text-emerald-600 dark:text-emerald-400">
                              · {sub.apyPct}% APY
                            </span>
                          </p>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {sub.planType === 'flexible' ? 'Plano Flexível' : 'Bloqueado 30 dias'} · {formatDateTime(sub.createdAt)}
                          </p>
                        </div>
                        <span className={`text-[11px] font-bold inline-flex items-center gap-1 ${isActive ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'}`}>
                          {isActive ? <Clock className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                          <span>{isActive ? 'Ativo' : 'Resgatado'}</span>
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-3 text-xs pt-2 border-t border-slate-200 dark:border-slate-800">
                        <span className="text-slate-500">
                          Juro acumulado:{' '}
                          <strong className="font-mono text-[#0A192F] dark:text-white">
                            +{(isActive ? accrued : sub.yieldEarned ?? 0).toFixed(4)} {sub.asset}
                          </strong>
                        </span>
                        {isActive && (
                          <button
                            type="button"
                            disabled={!matured || redeemingId === sub.id}
                            onClick={() => void handleRedeem(sub.id)}
                            className="px-3 py-1.5 rounded-lg bg-[#0A192F] dark:bg-emerald-600 text-white text-[11px] font-semibold disabled:opacity-45 hover:opacity-90 transition"
                          >
                            {redeemingId === sub.id
                              ? 'A resgatar...'
                              : matured
                              ? 'Resgatar agora'
                              : 'Em carência (30d)'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* TAB B: CRÉDITO CRIPTO */
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={(e) => void handleTakeLoan(e)}
            className="lg:col-span-6 rounded-2xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6 space-y-5"
          >
            <div>
              <h2 className="font-display text-lg font-bold text-[#0A192F] dark:text-white">
                Solicitar Crédito Cripto (Liquidez em USDT)
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Bloqueie BTC ou ETH em <code className="font-mono">lockedBalances</code> como colateral e receba USDT na hora sem vender os seus ativos.
              </p>
            </div>

            {/* Collateral Asset Selector */}
            <div className="grid grid-cols-2 gap-3">
              {(['BTC', 'ETH'] as LoanCollateralAsset[]).map((asset) => {
                const active = collateralAsset === asset;
                const bal = getWalletBalance(profile, asset);
                return (
                  <button
                    key={asset}
                    type="button"
                    onClick={() => setCollateralAsset(asset)}
                    className={`p-3.5 rounded-xl border text-left transition ${
                      active
                        ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <CryptoLogo code={asset} size={20} />
                      <span className="font-mono text-sm font-bold text-[#0A192F] dark:text-white">{asset}</span>
                    </div>
                    <p className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                      Disp.: {bal.toFixed(6)} {asset}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Collateral Amount */}
            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <label className="font-medium text-slate-600 dark:text-slate-300">
                  Quantidade de garantia ({collateralAsset})
                </label>
                <button
                  type="button"
                  onClick={() => setCollateralAmount(availColBal.toFixed(6))}
                  className="font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
                >
                  MAX ({availColBal.toFixed(6)})
                </button>
              </div>
              <input
                type="number"
                step="any"
                min="0.0001"
                required
                value={collateralAmount}
                onChange={(e) => setCollateralAmount(e.target.value)}
                placeholder={collateralAsset === 'BTC' ? '0.05' : '0.50'}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-lg font-bold tabular-nums"
              />
            </div>

            {/* LTV Slider (50% - 65%) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <label className="font-medium text-slate-600 dark:text-slate-300">
                  Relação Empréstimo / Garantia (LTV)
                </label>
                <span className="font-mono text-sm font-bold text-emerald-600 dark:text-emerald-400">
                  {ltvPct}%
                </span>
              </div>
              <input
                type="range"
                min={50}
                max={65}
                step={1}
                value={ltvPct}
                onChange={(e) => setLtvPct(Number(e.target.value))}
                className="w-full accent-emerald-600"
              />
              <div className="flex justify-between text-[11px] font-mono text-slate-400">
                <span>50% (Conservador)</span>
                <span>65% (Máximo)</span>
              </div>
            </div>

            {/* Payout Calculator */}
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 text-xs space-y-2">
              <div className="flex justify-between">
                <span className="text-slate-500">Valor da garantia ({collateralAsset})</span>
                <span className="font-mono font-semibold text-[#0A192F] dark:text-white tabular-nums">
                  ${colValueUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Taxa anual do crédito (APR)</span>
                <span className="font-mono font-semibold">{loanApr}%</span>
              </div>
              <div className="flex justify-between pt-2 border-t border-slate-200 dark:border-slate-800 text-sm">
                <span className="font-bold text-[#0A192F] dark:text-white">Liquidez imediata</span>
                <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {loanReceiveUsdt.toFixed(2)} USDT
                </span>
              </div>
              <div className="flex justify-between text-[11px] text-slate-500">
                <span>Valor de reembolso (ciclo 30 dias)</span>
                <span className="font-mono">{loanRepayEst.toFixed(2)} USDT</span>
              </div>
            </div>

            <button
              type="submit"
              disabled={borrowing || colNumeric <= 0 || colNumeric > availColBal}
              className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>{borrowing ? 'A libertar liquidez...' : `Bloquear ${collateralAsset} e receber USDT`}</span>
            </button>
          </form>

          {/* Active Crypto Loans */}
          <div className="lg:col-span-6 rounded-2xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <h2 className="font-display text-base font-bold text-[#0A192F] dark:text-white">
              Os meus empréstimos ({cryptoLoans.length})
            </h2>
            {cryptoLoans.length === 0 ? (
              <p className="py-10 text-center text-xs text-slate-500">
                Nenhum empréstimo com garantia cripto registado.
              </p>
            ) : (
              <div className="space-y-3">
                {cryptoLoans.map((loan) => {
                  const isActive = loan.status === 'ACTIVE';
                  return (
                    <div
                      key={loan.id}
                      className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07111F] space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="font-mono text-sm font-bold text-[#0A192F] dark:text-white">
                            {loan.principalUsdt.toFixed(2)} USDT{' '}
                            <span className="text-xs font-sans font-semibold text-amber-600 dark:text-amber-400">
                              · LTV {loan.ltvPct}%
                            </span>
                          </p>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            Colateral: <strong className="font-mono">{loan.collateralAmount} {loan.collateralAsset}</strong> · {formatDateTime(loan.createdAt)}
                          </p>
                        </div>
                        <span className={`text-[11px] font-bold ${isActive ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                          {isActive ? 'Ativo' : 'Liquidado'}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-3 text-xs pt-2 border-t border-slate-200 dark:border-slate-800">
                        <span className="text-slate-500">
                          Reembolso: <strong className="font-mono text-[#0A192F] dark:text-white">{loan.totalRepayUsdt.toFixed(2)} USDT</strong>
                        </span>
                        {isActive && (
                          <button
                            type="button"
                            disabled={repayingId === loan.id}
                            onClick={() => void handleRepay(loan.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0A192F] dark:bg-emerald-600 text-white text-[11px] font-semibold disabled:opacity-50"
                          >
                            <Unlock className="w-3 h-3" />
                            <span>{repayingId === loan.id ? 'A liquidar...' : 'Reembolsar e desbloquear'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
