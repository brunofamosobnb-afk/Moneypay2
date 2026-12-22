import React, { useMemo, useState } from 'react';
import { ChevronDown, Search, Star, X } from 'lucide-react';
import { CryptoCode, IsoCurrency } from '../types';
import { ISO_CURRENCIES, findCurrency } from '../lib/isoCurrencies';
import { RECEIVE_CRYPTOS } from '../lib/constants';
import { CryptoLogo } from './AssetLogos';
import { statusLabelPt } from '../lib/format';

const RECENT_KEY = 'mp_recent_fiat';
const FAV_KEY = 'mp_fav_fiat';

function readStoredList(key: string, fallback: string[]): string[] {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : fallback;
  } catch {
    return fallback;
  }
}

interface FiatSelectorProps {
  value: string;
  onChange: (code: string) => void;
  label?: string;
}

export const FiatCurrencySelector: React.FC<FiatSelectorProps> = ({ value, onChange, label }) => {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [recents, setRecents] = useState<string[]>(() =>
    readStoredList(RECENT_KEY, ['AOA', 'EUR', 'USD', 'GBP']),
  );
  const [favs, setFavs] = useState<string[]>(() =>
    readStoredList(FAV_KEY, ['AOA', 'EUR', 'USD']),
  );

  const selected = findCurrency(value);

  const handleSelect = (code: string) => {
    onChange(code);
    const nextRecents = [code, ...recents.filter((c) => c !== code)].slice(0, 6);
    setRecents(nextRecents);
    try {
      window.localStorage.setItem(RECENT_KEY, JSON.stringify(nextRecents));
    } catch {
      // ignore storage quota
    }
    setOpen(false);
    setSearch('');
  };

  const toggleFav = (e: React.MouseEvent, code: string) => {
    e.stopPropagation();
    const nextFavs = favs.includes(code) ? favs.filter((c) => c !== code) : [code, ...favs];
    setFavs(nextFavs);
    try {
      window.localStorage.setItem(FAV_KEY, JSON.stringify(nextFavs));
    } catch {
      // ignore
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return ISO_CURRENCIES;
    return ISO_CURRENCIES.filter(
      (c) =>
        c.code.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        c.regions.toLowerCase().includes(q),
    );
  }, [search]);

  const favItems = useMemo(
    () => ISO_CURRENCIES.filter((c) => favs.includes(c.code)),
    [favs],
  );
  const recentItems = useMemo(
    () => recents.map((code) => findCurrency(code)),
    [recents],
  );

  const renderRow = (c: IsoCurrency) => {
    const isFav = favs.includes(c.code);
    const active = c.code === selected.code;
    return (
      <div
        key={c.code}
        onClick={() => handleSelect(c.code)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') handleSelect(c.code);
        }}
        className={`flex items-center justify-between gap-3 px-4 py-2.5 cursor-pointer transition ${
          active
            ? 'bg-emerald-50 dark:bg-emerald-950/40'
            : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className="text-xl leading-none shrink-0" aria-hidden="true">
            {c.flag}
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[#0A192F] dark:text-white flex items-center gap-2">
              <span className="font-mono">{c.code}</span>
              <span className="text-xs font-normal text-slate-500 truncate">{c.name}</span>
            </p>
            <p className="text-[11px] text-slate-400 truncate">
              {c.regions} ·{' '}
              <span
                className={
                  c.supportedInDemo
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : c.integrationState === 'unavailable'
                    ? 'text-red-500'
                    : 'text-amber-600 dark:text-amber-400'
                }
              >
                {statusLabelPt(c.integrationState)}
              </span>
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={(e) => toggleFav(e, c.code)}
          aria-label="Favorito"
          className="p-1.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-700/70 shrink-0"
        >
          <Star
            className={`w-3.5 h-3.5 ${
              isFav ? 'fill-amber-400 text-amber-400' : 'text-slate-300 dark:text-slate-600'
            }`}
          />
        </button>
      </div>
    );
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={label || 'Selecionar moeda fiduciária'}
        className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-700 hover:border-emerald-500 transition shrink-0 min-w-[132px]"
      >
        <span className="text-xl leading-none" aria-hidden="true">
          {selected.flag}
        </span>
        <span className="text-left min-w-0 flex-1">
          <span className="block font-mono text-sm font-bold text-[#0A192F] dark:text-white leading-tight">
            {selected.code}
          </span>
          <span className="block text-[10px] text-slate-500 truncate max-w-[78px]">
            {selected.name}
          </span>
        </span>
        <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-4">
          <div className="w-full max-w-lg max-h-[84vh] flex flex-col rounded-2xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
            <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-[#0A192F] dark:text-white">
                  Selecionar moeda (ISO 4217)
                </h3>
                <p className="text-xs text-slate-500">
                  {ISO_CURRENCIES.length} moedas mundiais · Pesquisa por código, nome ou país
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-2 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F]">
                <Search className="w-4 h-4 text-slate-400 shrink-0" />
                <input
                  autoFocus
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Procurar AOA, EUR, USD, Brasil, Angola, Cabo Verde..."
                  className="w-full bg-transparent text-sm text-[#0A192F] dark:text-white focus:outline-none"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70">
              {!search.trim() && favItems.length > 0 && (
                <div>
                  <p className="px-4 py-2 text-[11px] font-semibold text-slate-400 bg-slate-50/80 dark:bg-[#07111F]/60">
                    Favoritas
                  </p>
                  {favItems.map(renderRow)}
                </div>
              )}

              {!search.trim() && recentItems.length > 0 && (
                <div>
                  <p className="px-4 py-2 text-[11px] font-semibold text-slate-400 bg-slate-50/80 dark:bg-[#07111F]/60">
                    Utilizadas recentemente
                  </p>
                  {recentItems.map(renderRow)}
                </div>
              )}

              <div>
                <p className="px-4 py-2 text-[11px] font-semibold text-slate-400 bg-slate-50/80 dark:bg-[#07111F]/60">
                  {search.trim() ? `Resultados (${filtered.length})` : 'Catálogo internacional completo'}
                </p>
                {filtered.length === 0 ? (
                  <p className="p-8 text-center text-xs text-slate-500">
                    Nenhuma moeda encontrada para "{search}".
                  </p>
                ) : (
                  filtered.map(renderRow)
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

interface CryptoSelectorProps {
  value: CryptoCode;
  onChange: (code: CryptoCode) => void;
  label?: string;
}

/** Strictly limits selection to USDT, USDC, and ETH only. */
export const CryptoReceiveSelector: React.FC<CryptoSelectorProps> = ({ value, onChange, label }) => {
  const [open, setOpen] = useState(false);
  const selected = RECEIVE_CRYPTOS.find((c) => c.code === value) || RECEIVE_CRYPTOS[0];

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={label || 'Selecionar criptomoeda'}
        className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-700 hover:border-emerald-500 transition shrink-0 min-w-[132px]"
      >
        <CryptoLogo code={selected.code} size={26} />
        <span className="text-left min-w-0 flex-1">
          <span className="block font-mono text-sm font-bold text-[#0A192F] dark:text-white leading-tight">
            {selected.code}
          </span>
          <span className="block text-[10px] text-slate-500 truncate">{selected.name}</span>
        </span>
        <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
            <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-[#0A192F] dark:text-white">
                Selecionar ativo
              </h3>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {RECEIVE_CRYPTOS.map((c) => {
                const active = c.code === selected.code;
                return (
                  <button
                    key={c.code}
                    type="button"
                    onClick={() => {
                      onChange(c.code);
                      setOpen(false);
                    }}
                    className={`w-full flex items-center gap-3.5 px-5 py-4 text-left transition ${
                      active
                        ? 'bg-emerald-50 dark:bg-emerald-950/40'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <CryptoLogo code={c.code} size={36} />
                    <div>
                      <p className="font-display text-sm font-bold text-[#0A192F] dark:text-white">
                        {c.code} <span className="font-normal text-slate-500">· {c.name}</span>
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">{c.tagline}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
