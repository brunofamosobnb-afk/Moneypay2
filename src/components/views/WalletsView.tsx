import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowLeftRight,
  ArrowUpRight,
  ChevronDown,
  CreditCard,
  Download,
  Plus,
  RefreshCw,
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
  getMoonPayOrderIdFromTx,
  getTransakOrderIdFromTx,
  isMoonPayTransaction,
  isTransakTransaction,
} from '../../lib/safeRecords';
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
  onBack?: () => void;
}

const CRYPTO_CODES = new Set(['USDT', 'USDC', 'BTC', 'ETH', 'SOL', 'BNB', 'TRX', 'XRP']);

export const WalletsView: React.FC<WalletsViewProps> = ({ onNavigate, onBack }) => {
  const {
    user,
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
    pushToast,
  } = useApp();

  const [selectedCurrency, setSelectedCurrency] = useState<string>('USDT');
  const [modalOpen, setModalOpen] = useState(false);
  const [currencySearch, setCurrencySearch] = useState('');
  const [txSearch, setTxSearch] = useState('');
  const [verifyingOrderId, setVerifyingOrderId] = useState<string | null>(null);

  const handleVerifyProviderTx = async (tx: (typeof transactions)[number]) => {
    const isMp = isMoonPayTransaction(tx);
    const orderId = isMp ? getMoonPayOrderIdFromTx(tx) : getTransakOrderIdFromTx(tx);
    if (!orderId || !user?.uid || verifyingOrderId) return;
    setVerifyingOrderId(orderId);
    try {
      const idToken = await user.getIdToken(true);
      const endpoint = isMp ? '/api/moonpay/confirm-order' : '/api/transak/confirm-order';
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ orderId }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        completed?: boolean;
        credited?: boolean;
        quarantined?: boolean;
        status?: string;
        transakStatus?: string;
        moonpayStatus?: string;
        asset?: string;
        amount?: number;
        message?: string;
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || `Falha ao validar ordem (HTTP ${resp.status}).`);
      }
      if (data.completed && data.credited) {
        pushToast({
          type: data.quarantined ? 'warning' : 'success',
          title: data.quarantined ? 'Depósito em reserva preventiva' : 'Depósito confirmado!',
          description: data.message || `${data.amount ?? ''} ${data.asset || 'USDT'} atualizado na carteira.`,
        });
      } else if (data.status === 'failed' || data.status === 'cancelled' || data.status === 'expired' || data.status === 'refunded') {
        pushToast({
          type: 'error',
          title: `Estado: ${statusLabelPt(data.status)}`,
          description: data.message || 'Ordem não concluída. Nenhum crédito efetuado.',
        });
      } else {
        const providerLabel = isMp ? 'MoonPay' : 'Transak';
        const remoteStatus = (isMp ? data.moonpayStatus : data.transakStatus) || data.status || 'PENDING';
        pushToast({
          type: 'info',
          title: 'Estado sincronizado',
          description: data.message || `Estado atual na ${providerLabel}: ${remoteStatus}.`,
        });
      }
    } catch (err) {
      pushToast({
        type: 'error',
        title: isMp ? 'Erro ao verificar ordem MoonPay' : 'Erro ao verificar ordem Transak',
        description: err instanceof Error ? err.message : 'Tente novamente dentro de instantes.',
      });
    } finally {
      setVerifyingOrderId(null);
    }
  };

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
          String(tx.reference || '').toLowerCase().includes(q) ||
          String(tx.id || '').toLowerCase().includes(q) ||
          String(tx.txid || '').toLowerCase().includes(q) ||
          String(tx.destinationAddress || '').toLowerCase().includes(q) ||
          String(tx.method || '').toLowerCase().includes(q) ||
          String(tx.networkCode || '').toLowerCase().includes(q) ||
          String(tx.externalOrderId || '').toLowerCase().includes(q) ||
          String(tx.failureReason || '').toLowerCase().includes(q)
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
              Carteira digital
            </h1>
            <p className="text-sm text-zinc-400 mt-1">
              Cada moeda possui saldo disponível, saldo reservado e histórico totalmente independentes.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setCurrencySearch('');
            setModalOpen(true);
          }}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-white hover:bg-zinc-200 text-black text-sm font-bold transition shrink-0 shadow-sm"
        >
          <span>Todas as moedas</span>
          <ChevronDown className="w-4 h-4 text-black" />
        </button>
      </div>

      {profile?.accountFrozen && (
        <FrozenAccountBanner
          reason={profile.freezeReason}
          onContactSupport={onNavigate ? () => onNavigate('support') : undefined}
        />
      )}

      {/* Portfolio Totals + Quick Select Core Currencies */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 rounded-2xl bg-[#121212] border border-[#242424] px-5 py-4 shadow-xl">
        <div className="flex flex-wrap items-center gap-6">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-zinc-400">Património total</p>
            <p className="font-mono text-lg font-bold text-white tabular-nums">
              ${portfolioTotals.totalUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD
              <span className="text-xs font-normal text-zinc-400 ml-2">
                ≈ {formatAOA(portfolioTotals.totalAoa)}
              </span>
            </p>
          </div>
          <div>
            <p className="text-[11px] uppercase tracking-wider text-zinc-400">Bloqueado total</p>
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-mono text-sm font-semibold text-amber-400 tabular-nums">
                ${portfolioTotals.lockedUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD
              </p>
              {Object.values(profile?.cardQuarantineAmounts || {}).some((v) => Number(v) > 0) && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                  Em análise de segurança (Cartão)
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#181818] border border-[#262626]">
          {['USDT', 'USDC', 'BTC', 'EUR', 'USD', 'AOA'].map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => setSelectedCurrency(code)}
              className={`px-3 py-1.5 rounded-lg font-mono text-xs font-semibold transition ${
                selectedCurrency === code
                  ? 'bg-[#222222] text-white shadow-xs'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              {code}
            </button>
          ))}
        </div>
      </div>

      {/* SINGLE ACTIVE WALLET CARD */}
      <section className="rounded-2xl bg-gradient-to-br from-[#161616] via-[#1C1C1C] to-[#141414] text-white p-6 sm:p-8 shadow-sm border border-[#262626]">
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
                <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-white/10 text-zinc-200">
                  {selectedCurrency}
                </span>
              </div>
              <p className="text-xs text-zinc-400 mt-0.5">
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
            className="text-xs font-semibold px-3.5 py-2 rounded-lg bg-[#242424] hover:bg-[#2C2C2C] text-white border border-[#303030] transition"
          >
            Trocar moeda
          </button>
        </div>

        <div className="mt-8 grid sm:grid-cols-3 gap-5 items-end">
          <div>
            <p className="text-xs uppercase tracking-wider text-zinc-400">Saldo disponível</p>
            <p className="mt-1.5 font-mono text-2xl sm:text-3xl font-bold tabular-nums tracking-tight text-white">
              {formattedAvail}
            </p>
          </div>
          <div>
            <p className="text-xs uppercase tracking-wider text-zinc-400">Saldo bloqueado</p>
            <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-amber-300">
              {formattedRes}
            </p>
            <p className="text-[11px] text-zinc-500 mt-0.5">
              Pendentes ou em análise
            </p>
          </div>
          <div className="sm:text-right">
            <p className="text-xs uppercase tracking-wider text-zinc-400">Saldo total</p>
            <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-white">
              {formattedTotal}
            </p>
            {isCrypto && (
              <p className="text-[11px] text-zinc-400 font-mono mt-0.5">
                ≈ {formatFiat(usdEq, 'USD')}
              </p>
            )}
          </div>
        </div>

        {isCrypto && (
          <div className="mt-5 pt-4 border-t border-[#262626]">
            <p className="text-[11px] uppercase tracking-wider text-zinc-400 mb-2">
              Endereços de depósito ({selectedCurrency})
            </p>
            {activeDepositAddresses.length === 0 ? (
              <p className="text-xs text-zinc-400">
                Não configurado — nenhum endereço fictício é exibido. Usa «Receber» para solicitar via infraestrutura de custódia.
              </p>
            ) : (
              <div className="grid sm:grid-cols-2 gap-2">
                {activeDepositAddresses.map((addr) => (
                  <div key={addr.id} className="rounded-lg bg-[#121212] border border-[#242424] px-3 py-2 text-xs">
                    <span className="font-mono font-bold text-zinc-200">{addr.network}</span>
                    <span className="text-zinc-400 ml-2 uppercase text-[10px]">{addr.source}</span>
                    <p className="font-mono text-[11px] text-white break-all mt-0.5">{addr.address}</p>
                    {addr.memoTag && <p className="font-mono text-[10px] text-amber-300">Tag/Memo: {addr.memoTag}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {onNavigate && (
          <div className="mt-6 pt-5 border-t border-[#262626] flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => onNavigate('deposit')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white hover:bg-zinc-200 text-black text-sm font-bold transition shadow-sm"
            >
              <ArrowDownLeft className="w-4 h-4" />
              Depositar
            </button>
            <button
              type="button"
              onClick={() => onNavigate('withdraw')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#202020] hover:bg-[#282828] text-white text-sm font-medium border border-[#2E2E2E] transition"
            >
              <ArrowUpRight className="w-4 h-4" />
              Enviar
            </button>
            <button
              type="button"
              onClick={() => onNavigate('converter')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#202020] hover:bg-[#282828] text-white text-sm font-medium border border-[#2E2E2E] transition"
            >
              <ArrowLeftRight className="w-4 h-4" />
              Converter (Swap)
            </button>
            <button
              type="button"
              onClick={() => onNavigate('card')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#202020] hover:bg-[#282828] text-white text-sm font-medium border border-[#2E2E2E] transition"
            >
              <CreditCard className="w-4 h-4 text-zinc-300" />
              Cartão
            </button>
          </div>
        )}
      </section>

      {/* Filtered Ledger for the Active Wallet */}
      <section className="rounded-xl bg-[#121212] border border-[#242424] p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              Histórico de movimentos · {selectedCurrency}
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              A mostrar exclusivamente operações associadas à carteira {selectedCurrency}.
            </p>
          </div>
          <input
            type="text"
            value={txSearch}
            onChange={(e) => setTxSearch(e.target.value)}
            placeholder="Pesquisar ref, método ou TXID..."
            className="px-3 py-1.5 rounded-lg border border-[#282828] bg-[#161616] text-white text-xs placeholder:text-zinc-500 focus:outline-none focus:border-zinc-500"
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#242424] text-xs font-medium text-zinc-400">
                <th className="py-3 pr-4">Operação</th>
                <th className="py-3 px-4">Referência / TXID</th>
                <th className="py-3 px-4">Data</th>
                <th className="py-3 px-4">Estado</th>
                <th className="py-3 px-4 text-right">Valor</th>
                <th className="py-3 pl-4 text-right">Comprovativo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#202020] text-sm">
              {filteredTx.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-xs text-zinc-500">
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
                    <tr key={tx.id} className="hover:bg-[#161616] transition">
                      <td className="py-3 pr-4 whitespace-nowrap">
                        <p className="font-medium text-white">
                          {txTypeLabelPt(tx.type)}
                        </p>
                        <p className="text-xs text-zinc-500 uppercase">
                          {tx.method}
                          {tx.networkCode ? ` · ${tx.networkCode}` : ''}
                        </p>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-zinc-300">
                        <p>{tx.reference || tx.externalOrderId || tx.id || '—'}</p>
                        {tx.txid && <p className="text-zinc-400 truncate max-w-[180px]">{tx.txid}</p>}
                        {tx.failureReason &&
                          (tx.status === 'failed' || tx.status === 'cancelled' || tx.status === 'expired' || tx.status === 'refunded') && (
                            <p className="font-sans text-[11px] text-rose-400 mt-0.5 max-w-[240px] break-words">
                              {tx.failureReason}
                            </p>
                          )}
                      </td>
                      <td className="py-3 px-4 text-xs text-zinc-400 whitespace-nowrap">
                        {formatDateTime(tx.createdAt)}
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap">
                        <span
                          className={
                            tx.status === 'completed' || tx.status === 'approved'
                              ? 'text-emerald-400 font-medium'
                              : tx.status === 'pending' || tx.status === 'processing' || tx.status === 'under_review'
                              ? 'text-amber-400 font-medium'
                              : 'text-rose-400 font-medium'
                          }
                        >
                          {statusLabelPt(tx.status)}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs whitespace-nowrap text-white">
                        {displayVal}
                      </td>
                      <td className="py-3 pl-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-3">
                          {(isTransakTransaction(tx) || isMoonPayTransaction(tx)) &&
                            Boolean(isMoonPayTransaction(tx) ? getMoonPayOrderIdFromTx(tx) : getTransakOrderIdFromTx(tx)) &&
                            (tx.status === 'pending' || tx.status === 'processing' || tx.status === 'under_review') && (
                              <button
                                type="button"
                                disabled={verifyingOrderId !== null}
                                onClick={() => void handleVerifyProviderTx(tx)}
                                className="inline-flex items-center gap-1 text-xs font-semibold text-sky-400 hover:text-sky-300 hover:underline disabled:opacity-50"
                              >
                                <RefreshCw
                                  className={`w-3.5 h-3.5 ${
                                    verifyingOrderId === (isMoonPayTransaction(tx) ? getMoonPayOrderIdFromTx(tx) : getTransakOrderIdFromTx(tx))
                                      ? 'animate-spin'
                                      : ''
                                  }`}
                                />
                                Verificar
                              </button>
                            )}
                          <button
                            type="button"
                            onClick={() => downloadTransactionReceipt(tx)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-zinc-300 hover:text-white hover:underline"
                          >
                            <Download className="w-3.5 h-3.5" />
                            Recibo
                          </button>
                          {tx.status === 'failed' && (
                            <button
                              type="button"
                              onClick={() => void requestRefundForTx(tx, 'Pedido de reembolso submetido pelo cliente.')}
                              className="text-xs font-semibold text-amber-400 hover:underline"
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
      <section className="rounded-xl bg-[#121212] border border-[#242424] p-6">
        <div className="flex items-center gap-2 mb-4">
          <WalletIcon className="w-4 h-4 text-zinc-300" />
          <h2 className="font-display text-base font-semibold text-white">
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
            className="lg:col-span-3 px-3 py-2 rounded-lg border border-[#282828] bg-[#161616] text-white text-sm placeholder:text-zinc-500 focus:outline-none focus:border-zinc-500"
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
            className="lg:col-span-1 px-2.5 py-2 rounded-lg border border-[#282828] bg-[#161616] text-white text-sm font-mono focus:outline-none focus:border-zinc-500"
          >
            {RECEIVE_CRYPTOS.map((c) => (
              <option key={c.code} value={c.code}>{c.code}</option>
            ))}
          </select>
          <select
            value={provider}
            onChange={(e) => setProvider(e.target.value as WalletProvider)}
            className="lg:col-span-2 px-3 py-2 rounded-lg border border-[#282828] bg-[#161616] text-white text-sm focus:outline-none focus:border-zinc-500"
          >
            {WALLET_PROVIDERS.map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </select>
          <select
            value={networkCode}
            onChange={(e) => setNetworkCode(e.target.value)}
            className="lg:col-span-2 px-3 py-2 rounded-lg border border-[#282828] bg-[#161616] text-white text-sm focus:outline-none focus:border-zinc-500"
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
            className="lg:col-span-2 px-3 py-2 rounded-lg border border-[#282828] bg-[#161616] text-white text-sm font-mono placeholder:text-zinc-500 focus:outline-none focus:border-zinc-500"
          />
          <button
            type="submit"
            className="lg:col-span-2 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-white hover:bg-zinc-200 text-black text-sm font-bold transition shadow-sm"
          >
            <Plus className="w-4 h-4" />
            Guardar
          </button>
        </form>

        {savedWallets.length === 0 ? (
          <p className="text-xs text-zinc-500">
            Ainda não guardaste nenhum endereço favorito.
          </p>
        ) : (
          <div className="divide-y divide-[#202020]">
            {savedWallets.map((w) => (
              <div key={w.id} className="py-3 flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white">
                    {w.label}{' '}
                    <span className="text-xs font-mono font-normal text-zinc-400">
                      · {w.asset || 'USDT'} · {w.provider} · {w.networkCode}
                    </span>
                  </p>
                  <p className="font-mono text-xs text-zinc-400 truncate max-w-lg">
                    {w.address}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void removeSavedWallet(w.id)}
                  aria-label="Remover carteira"
                  className="p-2 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-rose-950/20 transition"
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-[#141414] border border-[#262626] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#242424]">
              <h3 className="font-display text-base font-bold text-white">
                Selecionar moeda
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-[#202020]"
                aria-label="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 border-b border-[#242424]">
              <div className="relative">
                <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  autoFocus
                  value={currencySearch}
                  onChange={(e) => setCurrencySearch(e.target.value)}
                  placeholder="Pesquisar código, moeda ou país (ex.: EUR, AOA, BRL, USDT)..."
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-[#282828] bg-[#181818] text-white placeholder:text-zinc-500 text-sm focus:outline-none focus:border-zinc-500"
                />
              </div>
            </div>

            <div className="max-h-[60vh] overflow-y-auto p-3 space-y-4">
              {modalCryptoList.length > 0 && (
                <div>
                  <p className="px-2 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-zinc-400">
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
                              ? 'bg-white/10 border border-white/20'
                              : 'hover:bg-[#1C1C1C]'
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <CryptoLogo code={c.code} size={26} />
                            <div>
                              <p className="text-sm font-bold text-white">{c.code}</p>
                              <p className="text-xs text-zinc-400">{c.name}</p>
                            </div>
                          </div>
                          <span className="font-mono text-xs tabular-nums text-zinc-300">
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
                  <p className="px-2 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-zinc-400">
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
                              ? 'bg-white/10 border border-white/20'
                              : 'hover:bg-[#1C1C1C]'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="text-xl shrink-0" aria-hidden="true">{f.flag}</span>
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-white">{f.code}</p>
                              <p className="text-xs text-zinc-400 truncate">{f.name}</p>
                            </div>
                          </div>
                          <span className="font-mono text-xs tabular-nums text-zinc-300 shrink-0 ml-2">
                            {formatFiat(bal, f.code)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {modalCryptoList.length === 0 && modalFiatList.length === 0 && (
                <p className="text-center text-xs text-zinc-500 py-8">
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
