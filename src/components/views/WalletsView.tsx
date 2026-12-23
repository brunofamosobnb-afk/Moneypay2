import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  ChevronDown,
  CreditCard,
  Download,
  Plus,
  Search,
  Trash2,
  Wallet as WalletIcon,
  X,
} from 'lucide-react';
import { getWalletBalance, getWalletLocked, useApp } from '../../contexts/AppContext';
import { AppView, CryptoCode, WalletProvider } from '../../types';
import { FEATURED_FIAT_CODES, RECEIVE_CRYPTOS, WALLET_PROVIDERS } from '../../lib/constants';
import { ISO_CURRENCIES, findCurrency } from '../../lib/isoCurrencies';
import { CryptoLogo } from '../AssetLogos';
import { FrozenAccountBanner } from '../FrozenAccountBanner';
import {
  downloadTransactionReceipt,
  formatAOA,
  formatCrypto,
  formatDateTime,
  formatFiat,
  getAssetUsdValue,
  getCryptoUsdPrice,
  statusLabelPt,
  txTypeLabelPt,
} from '../../lib/format';

interface WalletsViewProps {
  onNavigate?: (view: AppView) => void;
}

const CRYPTO_CODES = new Set(['USDT', 'USDC', 'BTC', 'ETH', 'SOL', 'BNB', 'TRX', 'XRP']);

export const WalletsView: React.FC<WalletsViewProps> = ({ onNavigate }) => {
  const {
    profile,
    exchangeConfig,
    transactions,
    savedWallets,
    depositAddresses,
    blockchainWallets,
    networks,
    addSavedWallet,
    removeSavedWallet,
    requestRefundForTx,
  } = useApp();

  const [selectedCurrency, setSelectedCurrency] = useState<string>('USDT');
  const [modalOpen, setModalOpen] = useState(false);
  const [currencySearch, setCurrencySearch] = useState('');
  const [txSearch, setTxSearch] = useState('');

  // Saved external wallet form
  const [label, setLabel] = useState('');
  const [provider, setProvider] = useState<WalletProvider>('Binance');
  const [asset, setAsset] = useState<CryptoCode>('USDT');
  const [networkCode, setNetworkCode] = useState('TRC20');
  const [address, setAddress] = useState('');

  const isCrypto = CRYPTO_CODES.has(selectedCurrency);
  const cryptoInfo = isCrypto ? RECEIVE_CRYPTOS.find((c) => c.code === selectedCurrency) : null;
  const fiatInfo = !isCrypto ? findCurrency(selectedCurrency) : null;

  const available = getWalletBalance(profile, selectedCurrency);
  const reserved = getWalletLocked(profile, selectedCurrency);
  const totalBal = available + reserved;

  const usdEq = isCrypto
    ? totalBal * getCryptoUsdPrice(selectedCurrency as CryptoCode, exchangeConfig)
    : totalBal * getAssetUsdValue(selectedCurrency, exchangeConfig);

  const portfolioTotals = useMemo(() => {
    const tracked = ['USDT', 'USDC', 'BTC', 'EUR', 'USD', 'AOA', 'GBP', 'ETH', 'SOL', 'BNB', 'TRX', 'XRP'];
    const aoaRate = ((exchangeConfig.buyRateAoa || 920) + (exchangeConfig.sellRateAoa || 1000)) / 2;
    let totalUsd = 0;
    let totalLockedUsd = 0;
    for (const code of tracked) {
      const unitUsd = getAssetUsdValue(code, exchangeConfig);
      totalUsd += getWalletBalance(profile, code) * unitUsd;
      totalLockedUsd += getWalletLocked(profile, code) * unitUsd;
    }
    return {
      totalUsd: totalUsd + totalLockedUsd,
      availUsd: totalUsd,
      lockedUsd: totalLockedUsd,
      totalAoa: (totalUsd + totalLockedUsd) * aoaRate,
    };
  }, [profile, exchangeConfig]);

  const activeDepositAddresses = useMemo(() => {
    if (!isCrypto) return [];
    const perUser = depositAddresses.filter((d) => d.asset === selectedCurrency && d.status === 'active');
    if (perUser.length > 0) return perUser.map((d) => ({ id: d.id, network: d.networkCode, address: d.address, memoTag: d.memoTag, source: d.provider }));
    return blockchainWallets
      .filter((w) => w.asset === selectedCurrency && w.enabled && w.depositAddress.trim())
      .map((w) => ({ id: w.id, network: w.networkCode, address: w.depositAddress, memoTag: w.memoTag, source: 'carteira' }));
  }, [isCrypto, selectedCurrency, depositAddresses, blockchainWallets]);

  const formattedAvail = isCrypto
    ? formatCrypto(available, selectedCurrency as CryptoCode)
    : formatFiat(available, selectedCurrency);
  const formattedRes = isCrypto
    ? formatCrypto(reserved, selectedCurrency as CryptoCode)
    : formatFiat(reserved, selectedCurrency);
  const formattedTotal = isCrypto
    ? formatCrypto(totalBal, selectedCurrency as CryptoCode)
    : formatFiat(totalBal, selectedCurrency);

  const modalCryptoList = useMemo(() => {
    const q = currencySearch.trim().toLowerCase();
    return RECEIVE_CRYPTOS.filter(
      (c) => !q || c.code.toLowerCase().includes(q) || c.name.toLowerCase().includes(q),
    );
  }, [currencySearch]);

  const modalFiatList = useMemo(() => {
    const q = currencySearch.trim().toLowerCase();
    const featuredOrder = (code: string) => {
      const idx = FEATURED_FIAT_CODES.indexOf(code);
      return idx === -1 ? 999 : idx;
    };
    return [...ISO_CURRENCIES]
      .sort((a, b) => featuredOrder(a.code) - featuredOrder(b.code) || a.code.localeCompare(b.code))
      .filter(
        (f) =>
          !q ||
          f.code.toLowerCase().includes(q) ||
          f.name.toLowerCase().includes(q) ||
          f.regions.toLowerCase().includes(q),
      );
  }, [currencySearch]);

  const filteredTx = useMemo(() => {
    return transactions.filter((tx) => {
      const matchesCurrency =
        tx.fromCurrency === selectedCurrency ||
        tx.toCurrency === selectedCurrency ||
        (selectedCurrency === 'AOA' && tx.type === 'deposit' && !tx.toCurrency) ||
        tx.type === `withdrawal_${selectedCurrency.toLowerCase()}`;
      if (!matchesCurrency) return false;
      if (txSearch.trim()) {
        const q = txSearch.toLowerCase();
        return (
          tx.reference.toLowerCase().includes(q) ||
          (tx.txid || '').toLowerCase().includes(q) ||
          (tx.destinationAddress || '').toLowerCase().includes(q) ||
          (tx.method || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [transactions, selectedCurrency, txSearch]);

  const availableNetworks = useMemo(() => {
    const def = WALLET_PROVIDERS.find((p) => p.id === provider);
    return networks.filter(
      (n) =>
        (!def || def.networks.includes(n.code)) &&
        (!n.supportedAssets || n.supportedAssets.includes(asset)),
    );
  }, [provider, asset, networks]);

  const handleAddWallet = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await addSavedWallet({ label, provider, asset, networkCode, address });
    if (ok) {
      setLabel('');
      setAddress('');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#0A192F] dark:text-white">
            Carteira digital
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Cada moeda possui saldo disponível, saldo reservado e histórico totalmente independentes.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setCurrencySearch('');
            setModalOpen(true);
          }}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#0A192F] dark:bg-emerald-600 text-white text-sm font-semibold hover:opacity-90 transition shrink-0"
        >
          <span>Todas as moedas</span>
          <ChevronDown className="w-4 h-4" />
        </button>
      </div>

      {profile?.accountFrozen && (
        <FrozenAccountBanner
          reason={profile.freezeReason}
          onContactSupport={onNavigate ? () => onNavigate('support') : undefined}
        />
      )}

      {/* Portfolio Totals + Quick Select Core Currencies */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 px-5 py-4">
        <div className="flex flex-wrap items-center gap-6">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-slate-500">Património total</p>
            <p className="font-mono text-lg font-bold text-[#0A192F] dark:text-white tabular-nums">
              ${portfolioTotals.totalUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD
              <span className="text-xs font-normal text-slate-500 ml-2">
                ≈ {formatAOA(portfolioTotals.totalAoa)}
              </span>
            </p>
          </div>
          <div>
            <p className="text-[11px] uppercase tracking-wider text-slate-500">Bloqueado total</p>
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-mono text-sm font-semibold text-amber-600 dark:text-amber-400 tabular-nums">
                ${portfolioTotals.lockedUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD
              </p>
              {Object.values(profile?.cardQuarantineAmounts || {}).some((v) => Number(v) > 0) && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                  Em análise de segurança (Cartão)
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
          {['USDT', 'USDC', 'BTC', 'EUR', 'USD', 'AOA'].map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => setSelectedCurrency(code)}
              className={`px-3 py-1.5 rounded-md font-mono text-xs font-semibold transition ${
                selectedCurrency === code
                  ? 'bg-white dark:bg-[#0A192F] text-[#0A192F] dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-[#0A192F] dark:hover:text-white'
              }`}
            >
              {code}
            </button>
          ))}
        </div>
      </div>

      {/* SINGLE ACTIVE WALLET CARD */}
      <section className="rounded-2xl bg-gradient-to-br from-[#0A192F] via-[#0F2744] to-[#0A2F2A] text-white p-6 sm:p-8 shadow-sm border border-slate-800">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            {isCrypto ? (
              <div className="w-12 h-12 rounded-2xl bg-white/10 flex items-center justify-center">
                <CryptoLogo code={selectedCurrency as CryptoCode} size={32} />
              </div>
            ) : (
              <div className="w-12 h-12 rounded-2xl bg-white/10 flex items-center justify-center text-2xl" aria-hidden="true">
                {fiatInfo?.flag}
              </div>
            )}
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-display text-xl font-bold tracking-tight">
                  {isCrypto ? cryptoInfo?.name : fiatInfo?.name}
                </h2>
                <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-white/10 text-emerald-300">
                  {selectedCurrency}
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                {isCrypto ? 'Carteira de criptomoeda segregada' : `Carteira fiduciária · ${fiatInfo?.regions || 'Internacional'}`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setCurrencySearch('');
              setModalOpen(true);
            }}
            className="text-xs font-semibold px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/20 transition"
          >
            Trocar moeda
          </button>
        </div>

        <div className="mt-8 grid sm:grid-cols-3 gap-5 items-end">
          <div>
            <p className="text-xs uppercase tracking-wider text-slate-300">Saldo disponível</p>
            <p className="mt-1.5 font-mono text-2xl sm:text-3xl font-bold tabular-nums tracking-tight text-white">
              {formattedAvail}
            </p>
          </div>
          <div>
            <p className="text-xs uppercase tracking-wider text-slate-300">Saldo bloqueado</p>
            <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-amber-300">
              {formattedRes}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Pendentes ou em análise
            </p>
          </div>
          <div className="sm:text-right">
            <p className="text-xs uppercase tracking-wider text-slate-300">Saldo total</p>
            <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-emerald-300">
              {formattedTotal}
            </p>
            {isCrypto && (
              <p className="text-[11px] text-slate-300 font-mono mt-0.5">
                ≈ {formatFiat(usdEq, 'USD')}
              </p>
            )}
          </div>
        </div>

        {isCrypto && (
          <div className="mt-5 pt-4 border-t border-white/10">
            <p className="text-[11px] uppercase tracking-wider text-slate-300 mb-2">
              Endereços de depósito ({selectedCurrency})
            </p>
            {activeDepositAddresses.length === 0 ? (
              <p className="text-xs text-slate-300">
                Não configurado — nenhum endereço fictício é exibido. Usa «Receber» para solicitar via infraestrutura de custódia.
              </p>
            ) : (
              <div className="grid sm:grid-cols-2 gap-2">
                {activeDepositAddresses.map((addr) => (
                  <div key={addr.id} className="rounded-lg bg-white/10 px-3 py-2 text-xs">
                    <span className="font-mono font-bold text-emerald-300">{addr.network}</span>
                    <span className="text-slate-300 ml-2 uppercase text-[10px]">{addr.source}</span>
                    <p className="font-mono text-[11px] text-white break-all mt-0.5">{addr.address}</p>
                    {addr.memoTag && <p className="font-mono text-[10px] text-amber-300">Tag/Memo: {addr.memoTag}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {onNavigate && (
          <div className="mt-6 pt-5 border-t border-white/10 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => onNavigate('deposit')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#07111F] text-sm font-semibold transition"
            >
              <ArrowDownLeft className="w-4 h-4" />
              Depositar
            </button>
            <button
              type="button"
              onClick={() => onNavigate('withdraw')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-white text-sm font-medium transition"
            >
              <ArrowUpRight className="w-4 h-4" />
              Enviar
            </button>
            <button
              type="button"
              onClick={() => onNavigate('converter')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-white text-sm font-medium transition"
            >
              <ArrowLeftRight className="w-4 h-4" />
              Converter (Swap)
            </button>
            <button
              type="button"
              onClick={() => onNavigate('card')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-white text-sm font-medium transition"
            >
              <CreditCard className="w-4 h-4 text-emerald-300" />
              Cartão
            </button>
          </div>
        )}
      </section>

      {/* Filtered Ledger for the Active Wallet */}
      <section className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
          <div>
            <h2 className="font-display text-base font-semibold text-[#0A192F] dark:text-white">
              Histórico de movimentos · {selectedCurrency}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              A mostrar exclusivamente operações associadas à carteira {selectedCurrency}.
            </p>
          </div>
          <input
            type="text"
            value={txSearch}
            onChange={(e) => setTxSearch(e.target.value)}
            placeholder="Pesquisar ref, método ou TXID..."
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#07111F] text-xs"
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 pr-4">Operação</th>
                <th className="py-3 px-4">Referência / TXID</th>
                <th className="py-3 px-4">Data</th>
                <th className="py-3 px-4">Estado</th>
                <th className="py-3 px-4 text-right">Valor</th>
                <th className="py-3 pl-4 text-right">Comprovativo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
              {filteredTx.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-xs text-slate-500">
                    Ainda não existem movimentos registados na carteira {selectedCurrency}.
                  </td>
                </tr>
              ) : (
                filteredTx.map((tx) => {
                  const targetCurr = tx.toCurrency || (tx.type === 'deposit' ? 'AOA' : 'USDT');
                  const displayVal = CRYPTO_CODES.has(targetCurr)
                    ? formatCrypto(tx.amountTo ?? tx.netAmount ?? tx.amountUsdt, targetCurr as CryptoCode)
                    : formatFiat(tx.amountTo ?? tx.netAmount ?? tx.amountAoa, targetCurr);

                  return (
                    <tr key={tx.id} className="hover:bg-slate-50 dark:hover:bg-[#07111F]/50 transition">
                      <td className="py-3 pr-4 whitespace-nowrap">
                        <p className="font-medium text-[#0A192F] dark:text-white">
                          {txTypeLabelPt(tx.type)}
                        </p>
                        <p className="text-xs text-slate-500 uppercase">{tx.method}</p>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-300">
                        <p>{tx.reference}</p>
                        {tx.txid && <p className="text-slate-400 truncate max-w-[180px]">{tx.txid}</p>}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-500 whitespace-nowrap">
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
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs whitespace-nowrap">
                        {displayVal}
                      </td>
                      <td className="py-3 pl-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => downloadTransactionReceipt(tx)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                          >
                            <Download className="w-3.5 h-3.5" />
                            Recibo
                          </button>
                          {tx.status === 'failed' && (
                            <button
                              type="button"
                              onClick={() => void requestRefundForTx(tx, 'Pedido de reembolso submetido pelo cliente.')}
                              className="text-xs font-semibold text-amber-700 dark:text-amber-400 hover:underline"
                            >
                              Reembolso
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Saved Favorite External Wallets */}
      <section className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6">
        <div className="flex items-center gap-2 mb-4">
          <WalletIcon className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          <h2 className="font-display text-base font-semibold text-[#0A192F] dark:text-white">
            Endereços externos favoritos (USDT, USDC e ETH)
          </h2>
        </div>

        <form onSubmit={(e) => void handleAddWallet(e)} className="grid sm:grid-cols-2 lg:grid-cols-12 gap-3 mb-6">
          <input
            required
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Nome (ex.: Binance Principal)"
            className="lg:col-span-3 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] text-sm"
          />
          <select
            value={asset}
            onChange={(e) => {
              const nextAsset = e.target.value as CryptoCode;
              setAsset(nextAsset);
              const compat = networks.filter(
                (n) => !n.supportedAssets || n.supportedAssets.includes(nextAsset),
              );
              if (compat.length > 0 && !compat.some((n) => n.code === networkCode)) {
                setNetworkCode(compat[0].code);
              }
            }}
            className="lg:col-span-1 px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] text-sm font-mono"
          >
            {RECEIVE_CRYPTOS.map((c) => (
              <option key={c.code} value={c.code}>{c.code}</option>
            ))}
          </select>
          <select
            value={provider}
            onChange={(e) => setProvider(e.target.value as WalletProvider)}
            className="lg:col-span-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] text-sm"
          >
            {WALLET_PROVIDERS.map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </select>
          <select
            value={networkCode}
            onChange={(e) => setNetworkCode(e.target.value)}
            className="lg:col-span-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] text-sm"
          >
            {availableNetworks.map((n) => (
              <option key={n.id} value={n.code}>{n.code}</option>
            ))}
          </select>
          <input
            required
            type="text"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Endereço da carteira"
            className="lg:col-span-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] text-sm font-mono"
          />
          <button
            type="submit"
            className="lg:col-span-2 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#0A192F] dark:bg-emerald-600 text-white text-sm font-medium hover:opacity-90 transition"
          >
            <Plus className="w-4 h-4" />
            Guardar
          </button>
        </form>

        {savedWallets.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Ainda não guardaste nenhum endereço favorito.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {savedWallets.map((w) => (
              <div key={w.id} className="py-3 flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#0A192F] dark:text-white">
                    {w.label}{' '}
                    <span className="text-xs font-mono font-normal text-slate-500">
                      · {w.asset || 'USDT'} · {w.provider} · {w.networkCode}
                    </span>
                  </p>
                  <p className="font-mono text-xs text-slate-600 dark:text-slate-400 truncate max-w-lg">
                    {w.address}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void removeSavedWallet(w.id)}
                  aria-label="Remover carteira"
                  className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 transition"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Currency Selector Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="font-display text-base font-bold text-[#0A192F] dark:text-white">
                Selecionar moeda
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 border-b border-slate-200 dark:border-slate-800">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  autoFocus
                  value={currencySearch}
                  onChange={(e) => setCurrencySearch(e.target.value)}
                  placeholder="Pesquisar código, moeda ou país (ex.: EUR, AOA, BRL, USDT)..."
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>

            <div className="max-h-[60vh] overflow-y-auto p-3 space-y-4">
              {modalCryptoList.length > 0 && (
                <div>
                  <p className="px-2 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Criptomoedas
                  </p>
                  <div className="space-y-1">
                    {modalCryptoList.map((c) => {
                      const bal = getWalletBalance(profile, c.code);
                      const active = selectedCurrency === c.code;
                      return (
                        <button
                          key={c.code}
                          type="button"
                          onClick={() => {
                            setSelectedCurrency(c.code);
                            setModalOpen(false);
                          }}
                          className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-left transition ${
                            active
                              ? 'bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-500/40'
                              : 'hover:bg-slate-100 dark:hover:bg-slate-800/60'
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <CryptoLogo code={c.code} size={26} />
                            <div>
                              <p className="text-sm font-bold text-[#0A192F] dark:text-white">{c.code}</p>
                              <p className="text-xs text-slate-500">{c.name}</p>
                            </div>
                          </div>
                          <span className="font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                            {formatCrypto(bal, c.code)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {modalFiatList.length > 0 && (
                <div>
                  <p className="px-2 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Moedas Fiduciárias (ISO 4217)
                  </p>
                  <div className="space-y-1">
                    {modalFiatList.map((f) => {
                      const bal = getWalletBalance(profile, f.code);
                      const active = selectedCurrency === f.code;
                      return (
                        <button
                          key={f.code}
                          type="button"
                          onClick={() => {
                            setSelectedCurrency(f.code);
                            setModalOpen(false);
                          }}
                          className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-left transition ${
                            active
                              ? 'bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-500/40'
                              : 'hover:bg-slate-100 dark:hover:bg-slate-800/60'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="text-xl shrink-0" aria-hidden="true">{f.flag}</span>
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-[#0A192F] dark:text-white">{f.code}</p>
                              <p className="text-xs text-slate-500 truncate">{f.name}</p>
                            </div>
                          </div>
                          <span className="font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300 shrink-0 ml-2">
                            {formatFiat(bal, f.code)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {modalCryptoList.length === 0 && modalFiatList.length === 0 && (
                <p className="text-center text-xs text-slate-500 py-8">
                  Nenhuma moeda encontrada para «{currencySearch}».
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
