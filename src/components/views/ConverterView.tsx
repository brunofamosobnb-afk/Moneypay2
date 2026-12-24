import React, { useMemo, useState } from 'react';
import { ArrowLeft, ArrowLeftRight, Repeat, ShieldAlert } from 'lucide-react';
import { getWalletBalance, useApp } from '../../contexts/AppContext';
import { AppView, CryptoCode, WalletCurrency } from '../../types';
import { FEATURED_FIAT_CODES } from '../../lib/constants';
import { formatCrypto, formatFiat, getCrossRate } from '../../lib/format';

interface ConverterViewProps {
  onNavigate: (view: AppView) => void;
  onBack?: () => void;
}

const ALL_WALLETS: WalletCurrency[] = [...FEATURED_FIAT_CODES, 'USDT', 'USDC', 'ETH'];
const isCrypto = (c: WalletCurrency) => c === 'USDT' || c === 'USDC' || c === 'ETH';

export const ConverterView: React.FC<ConverterViewProps> = ({ onNavigate, onBack }) => {
  const { profile, exchangeConfig, environment, executeUniversalConvert } = useApp();
  const [fromCurrency, setFromCurrency] = useState<WalletCurrency>('AOA');
  const [toCurrency, setToCurrency] = useState<WalletCurrency>('USDT');
  const [amountInput, setAmountInput] = useState('10000');
  const [busy, setBusy] = useState(false);

  const pairRate = useMemo(
    () => getCrossRate(fromCurrency, toCurrency, exchangeConfig),
    [fromCurrency, toCurrency, exchangeConfig],
  );

  const amountFrom = Math.max(0, Number(amountInput.replace(/,/g, '.')) || 0);
  const availFrom = getWalletBalance(profile, fromCurrency);
  const grossTo = amountFrom * pairRate;
  const feePct = exchangeConfig.conversionFeePct;
  const toDigits = toCurrency === 'ETH' ? 6 : 2;
  const netTo = Number((grossTo * (1 - feePct / 100)).toFixed(toDigits));
  const insufficient = amountFrom > availFrom;

  const swapPair = () => {
    const prevFrom = fromCurrency;
    setFromCurrency(toCurrency);
    setToCurrency(prevFrom);
  };

  const formatAmt = (amt: number, curr: WalletCurrency) =>
    isCrypto(curr) ? formatCrypto(amt, curr as CryptoCode) : formatFiat(amt, curr);

  const handleConvert = async (e: React.FormEvent) => {
    e.preventDefault();
    if (fromCurrency === toCurrency || amountFrom <= 0 || insufficient || environment !== 'demo') return;
    setBusy(true);
    try {
      const tx = await executeUniversalConvert({
        fromCurrency,
        toCurrency,
        amountFrom,
        lockedRate: pairRate,
      });
      if (tx) {
        onNavigate('wallets');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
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
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
            Conversor universal multi-ativo
          </h1>
          <p className="text-sm text-zinc-400 mt-1">
            Converte entre AOA, EUR, USD, GBP, BRL, MZN, ZAR, CAD, CHF, CNY, JPY, USDT, USDC e ETH com transparência de taxa e cotação.
          </p>
        </div>
      </div>

      {environment === 'production' && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-4 flex items-start gap-3 text-xs text-amber-300">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <span>Conversões reais aguardam liquidez institucional ativa no Modo Produção.</span>
        </div>
      )}

      <form onSubmit={(e) => void handleConvert(e)} className="rounded-2xl bg-[#121212] border border-[#242424] p-6 lg:p-8 space-y-4 shadow-sm">
        <div className="rounded-xl bg-[#161616] border border-[#262626] p-5">
          <div className="flex items-center justify-between text-xs text-zinc-400 mb-2">
            <span className="font-semibold uppercase tracking-wide">De</span>
            <button
              type="button"
              onClick={() => setAmountInput(String(availFrom))}
              className="font-mono text-zinc-300 hover:text-white hover:underline tabular-nums"
            >
              Disponível: {formatAmt(availFrom, fromCurrency)}
            </button>
          </div>
          <div className="flex items-center gap-3">
            <input
              type="number"
              step="any"
              min="0"
              required
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              className="w-full bg-transparent font-mono text-3xl font-semibold text-white tabular-nums focus:outline-none min-w-0"
            />
            <select
              value={fromCurrency}
              onChange={(e) => {
                const next = e.target.value as WalletCurrency;
                if (next === toCurrency) setToCurrency(fromCurrency);
                setFromCurrency(next);
              }}
              className="px-3.5 py-2.5 rounded-xl border border-[#282828] bg-[#1C1C1C] text-white font-mono text-sm font-bold focus:outline-none focus:border-zinc-500"
            >
              {ALL_WALLETS.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex justify-center -my-2 relative z-10">
          <button
            type="button"
            onClick={swapPair}
            aria-label="Inverter moedas"
            className="w-10 h-10 rounded-full bg-[#202020] text-white flex items-center justify-center border-4 border-[#121212] hover:bg-[#282828] hover:scale-105 transition shadow-md"
          >
            <Repeat className="w-4 h-4" />
          </button>
        </div>

        <div className="rounded-xl bg-[#161616] border border-[#262626] p-5">
          <div className="flex items-center justify-between text-xs text-zinc-400 mb-2">
            <span className="font-semibold uppercase tracking-wide">Para (líquido estimado)</span>
            <span className="font-mono tabular-nums text-zinc-400">
              1 {fromCurrency} = {pairRate.toFixed(pairRate < 0.01 ? 6 : 4)} {toCurrency}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="font-mono text-3xl font-semibold text-white tabular-nums truncate">
              {netTo.toFixed(toDigits)}
            </span>
            <select
              value={toCurrency}
              onChange={(e) => {
                const next = e.target.value as WalletCurrency;
                if (next === fromCurrency) setFromCurrency(toCurrency);
                setToCurrency(next);
              }}
              className="px-3.5 py-2.5 rounded-xl border border-[#282828] bg-[#1C1C1C] text-white font-mono text-sm font-bold focus:outline-none focus:border-zinc-500"
            >
              {ALL_WALLETS.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="rounded-xl border border-[#242424] bg-[#161616]/50 p-4 space-y-2 text-xs text-zinc-300">
          <div className="flex justify-between">
            <span className="text-zinc-400">Valor bruto</span>
            <span className="font-mono tabular-nums text-white">{formatAmt(grossTo, toCurrency)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-zinc-400">Comissão ({feePct}%)</span>
            <span className="font-mono tabular-nums text-zinc-400">− {formatAmt(grossTo - netTo, toCurrency)}</span>
          </div>
          <div className="flex justify-between font-bold text-sm pt-2 border-t border-[#242424]">
            <span className="text-white">Líquido a creditar</span>
            <span className="font-mono tabular-nums text-white">
              {formatAmt(netTo, toCurrency)}
            </span>
          </div>
        </div>

        {insufficient && environment === 'demo' && (
          <div className="flex items-center justify-between gap-3 rounded-lg bg-amber-950/20 border border-amber-500/30 p-3 text-xs text-amber-300">
            <span>Saldo {fromCurrency} insuficiente para este montante.</span>
            <button
              type="button"
              onClick={() => onNavigate('deposit')}
              className="font-semibold underline shrink-0 text-amber-200 hover:text-white"
            >
              Adicionar fundos
            </button>
          </div>
        )}

        <button
          type="submit"
          disabled={busy || !exchangeConfig.isActive || insufficient || environment === 'production' || amountFrom <= 0}
          className="w-full py-3.5 rounded-xl bg-white hover:bg-zinc-200 text-black text-sm font-bold transition disabled:opacity-40 inline-flex items-center justify-center gap-2 shadow-sm"
        >
          <ArrowLeftRight className="w-4 h-4" />
          {busy
            ? 'A converter...'
            : environment === 'production'
            ? 'Indisponível em Produção'
            : `Converter ${fromCurrency} → ${toCurrency}`}
        </button>
      </form>
    </div>
  );
};
