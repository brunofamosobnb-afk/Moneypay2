import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowLeft, CheckCircle2, ShieldAlert } from 'lucide-react';
import { getWalletBalance, useApp } from '../../contexts/AppContext';
import { CryptoCode, WalletCurrency } from '../../types';
import { CryptoReceiveSelector } from '../CurrencySelector';
import { formatCrypto, formatFiat, getCryptoPriceInFiat } from '../../lib/format';

const PAYOUT_FIATS: { code: WalletCurrency; label: string; flag: string }[] = [
  { code: 'AOA', label: 'Kwanza angolano', flag: '🇦🇴' },
  { code: 'EUR', label: 'Euro', flag: '🇪🇺' },
  { code: 'USD', label: 'Dólar americano', flag: '🇺🇸' },
  { code: 'GBP', label: 'Libra esterlina', flag: '🇬🇧' },
];

export const SellCryptoView: React.FC<{ onBack?: () => void }> = ({ onBack }) => {
  const { profile, exchangeConfig, environment, sellCryptoOrder } = useApp();

  const [cryptoCode, setCryptoCode] = useState<CryptoCode>('USDT');
  const [fiatCode, setFiatCode] = useState<WalletCurrency>('AOA');
  const [amountInput, setAmountInput] = useState('50');
  const [submitting, setSubmitting] = useState(false);
  const [lastRef, setLastRef] = useState<string | null>(null);

  const availCrypto = getWalletBalance(profile, cryptoCode);
  const unitPrice = useMemo(
    () => getCryptoPriceInFiat(cryptoCode, fiatCode, exchangeConfig, 'sell'),
    [cryptoCode, fiatCode, exchangeConfig],
  );

  const numericCrypto = Math.max(0, Number(amountInput.replace(/,/g, '.')) || 0);
  const grossFiat = numericCrypto * unitPrice;
  const feePct = exchangeConfig.conversionFeePct;
  const feeFiat = Number(((grossFiat * feePct) / 100).toFixed(2));
  const netFiat = Math.max(0, Number((grossFiat - feeFiat).toFixed(2)));

  const canSubmit = !submitting && numericCrypto > 0 && numericCrypto <= availCrypto && environment === 'demo';

  const handleSell = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    try {
      const tx = await sellCryptoOrder({
        cryptoCode,
        cryptoAmount: numericCrypto,
        fiatCode,
        lockedUnitPrice: unitPrice,
      });
      if (tx) {
        setLastRef(tx.reference);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-3">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="mt-0.5 w-9 h-9 rounded-full bg-slate-100 dark:bg-[#141414] hover:bg-slate-200 dark:hover:bg-[#1E1E1E] border border-slate-200 dark:border-[#2A2A2A] flex items-center justify-center text-slate-700 dark:text-zinc-200 transition shrink-0"
            aria-label="Voltar"
            title="Voltar"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
        )}
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#0A192F] dark:text-white">
            Vender criptomoedas
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Converte o saldo disponível de USDT, USDC ou ETH diretamente para as tuas carteiras internas em AOA, EUR, USD ou GBP.
          </p>
        </div>
      </div>

      {environment === 'production' && (
        <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-4 flex items-start gap-3 text-sm text-amber-900 dark:text-amber-200">
          <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" />
          <p className="text-xs">
            Vendas reais estão bloqueadas no Modo Produção até ligação com custódia e liquidez fiduciária contratada.
          </p>
        </div>
      )}

      {lastRef && (
        <div className="rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 p-4 flex items-center gap-3 text-sm">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span className="text-emerald-900 dark:text-emerald-200">
            Venda concluída (Demo). Referência: <span className="font-mono font-bold">{lastRef}</span>
          </span>
        </div>
      )}

      <form onSubmit={handleSell} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A192F] p-5 sm:p-6 space-y-3 shadow-sm">
          <div className="rounded-2xl bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2 mb-3">
              <span className="text-xs font-bold tracking-wider uppercase text-slate-500">
                VENDES
              </span>
              <button
                type="button"
                onClick={() => setAmountInput(String(availCrypto))}
                className="text-xs font-mono text-emerald-600 dark:text-emerald-400 hover:underline"
              >
                Disponível: {formatCrypto(availCrypto, cryptoCode)}
              </button>
            </div>
            <div className="flex items-center justify-between gap-3">
              <input
                type="number"
                step="any"
                min="0"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="0.00"
                className="w-full bg-transparent font-mono text-2xl sm:text-3xl font-bold tabular-nums text-[#0A192F] dark:text-white focus:outline-none min-w-0"
              />
              <CryptoReceiveSelector value={cryptoCode} onChange={setCryptoCode} label="Criptomoeda a vender" />
            </div>
            {numericCrypto > availCrypto && (
              <p className="text-xs text-red-500 mt-2">
                Saldo {cryptoCode} insuficiente para esta venda.
              </p>
            )}
          </div>

          <div className="flex justify-center -my-1 relative z-10">
            <div className="w-9 h-9 rounded-full bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-700 flex items-center justify-center shadow-xs">
              <ArrowDown className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            </div>
          </div>

          <div className="rounded-2xl bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2 mb-3">
              <span className="text-xs font-bold tracking-wider uppercase text-slate-500">
                RECEBES NA CARTEIRA
              </span>
              <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                1 {cryptoCode} = {formatFiat(unitPrice, fiatCode)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3 flex-wrap sm:flex-nowrap">
              <p className="font-mono text-2xl sm:text-3xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                {netFiat.toFixed(2)}
              </p>
              <div className="flex gap-1.5 shrink-0">
                {PAYOUT_FIATS.map((f) => (
                  <button
                    key={f.code}
                    type="button"
                    onClick={() => setFiatCode(f.code)}
                    className={`px-3 py-2 rounded-xl border text-xs font-mono font-bold transition ${
                      fiatCode === f.code
                        ? 'bg-[#0A192F] text-white border-[#0A192F] dark:bg-emerald-500 dark:text-[#07111F] dark:border-emerald-500'
                        : 'bg-white dark:bg-[#0A192F] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {f.flag} {f.code}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A192F] p-5 sm:p-6 space-y-4 shadow-sm">
          <h2 className="font-display text-base font-bold text-[#0A192F] dark:text-white">
            Detalhe da venda
          </h2>
          <dl className="space-y-3 text-sm divide-y divide-slate-100 dark:divide-slate-800/70">
            <div className="flex justify-between pt-1">
              <dt className="text-slate-500">Valor bruto</dt>
              <dd className="font-mono tabular-nums text-[#0A192F] dark:text-white">
                {formatFiat(grossFiat, fiatCode)}
              </dd>
            </div>
            <div className="flex justify-between pt-3">
              <dt className="text-slate-500">Comissão ({feePct}%)</dt>
              <dd className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                -{formatFiat(feeFiat, fiatCode)}
              </dd>
            </div>
            <div className="flex justify-between pt-3 text-base">
              <dt className="font-bold text-[#0A192F] dark:text-white">Total líquido</dt>
              <dd className="font-mono font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                {formatFiat(netFiat, fiatCode)}
              </dd>
            </div>
          </dl>
          <p className="text-[11px] text-emerald-700 dark:text-emerald-400 bg-emerald-50/70 dark:bg-emerald-950/30 rounded-lg px-3 py-2">
            A taxa de serviço de 3% das compras não se aplica a operações de venda.
          </p>

          <button
            type="submit"
            disabled={!canSubmit}
            className="w-full py-3.5 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-300 dark:disabled:bg-slate-800 disabled:text-slate-500 text-white font-semibold text-sm transition cursor-pointer disabled:cursor-not-allowed"
          >
            {submitting ? 'A vender...' : `Vender ${cryptoCode} por ${fiatCode}`}
          </button>
        </div>
      </form>
    </div>
  );
};
