import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  Send,
  ShieldAlert,
} from 'lucide-react';
import { getWalletBalance, useApp } from '../../contexts/AppContext';
import { CryptoCode, WalletProvider } from '../../types';
import { RECEIVE_CRYPTOS, WALLET_PROVIDERS } from '../../lib/constants';
import { CryptoLogo } from '../AssetLogos';
import { PinConfirmModal } from '../PinConfirmModal';
import { FrozenAccountBanner } from '../FrozenAccountBanner';
import {
  formatCrypto,
  formatFiat,
  getCryptoUsdPrice,
  validateCryptoAddress,
  validateIbanFormat,
} from '../../lib/format';

type WithdrawTab = CryptoCode | 'EUR';

export const WithdrawView: React.FC<{ onBack?: () => void }> = ({ onBack }) => {
  const {
    profile,
    networks,
    blockchainWallets,
    blockedAddresses,
    savedWallets,
    exchangeConfig,
    platformFees,
    environment,
    sendCryptoWithdrawal,
    requestEurSepaWithdrawal,
    pushToast,
  } = useApp();

  const [tab, setTab] = useState<WithdrawTab>('USDT');

  // Crypto state
  const [provider, setProvider] = useState<WalletProvider>('Binance');
  const [networkCode, setNetworkCode] = useState<string>('TRC20');
  const [address, setAddress] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [securityConfirmed, setSecurityConfirmed] = useState(false);

  // EUR (SEPA) state
  const [beneficiaryName, setBeneficiaryName] = useState(profile?.fullName || '');
  const [iban, setIban] = useState('');
  const [bankName, setBankName] = useState('');
  const [country, setCountry] = useState('Portugal');
  const [eurAmountInput, setEurAmountInput] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [pendingPinAction, setPendingPinAction] = useState<'crypto' | 'eur' | null>(null);
  const [lastResult, setLastResult] = useState<{ ref: string; txid?: string; demo: boolean } | null>(null);

  const activeAsset: CryptoCode = tab === 'EUR' ? 'USDT' : tab;
  const activeCryptoMeta = RECEIVE_CRYPTOS.find((c) => c.code === activeAsset) || RECEIVE_CRYPTOS[0];
  const availBalance = getWalletBalance(profile, tab);

  const compatibleNetworks = useMemo(
    () =>
      networks.filter(
        (n) =>
          n.enabled &&
          (!n.supportedAssets || n.supportedAssets.includes(activeAsset)),
      ),
    [networks, activeAsset],
  );

  const selectedNet =
    compatibleNetworks.find((n) => n.code === networkCode) || compatibleNetworks[0];

  const handleTabChange = (next: WithdrawTab) => {
    setTab(next);
    setLastResult(null);
    setSecurityConfirmed(false);
    if (next !== 'EUR') {
      const compat = networks.filter(
        (n) => n.enabled && (!n.supportedAssets || n.supportedAssets.includes(next)),
      );
      if (compat.length > 0 && !compat.some((n) => n.code === networkCode)) {
        setNetworkCode(compat[0].code);
      }
    }
  };

  const resolveCryptoNetFee = (net: (typeof compatibleNetworks)[number] | undefined, asset: WithdrawTab): number => {
    if (!net || asset === 'EUR') return 0;
    const upperCode = net.code.toUpperCase();
    const adminConfiguredFee =
      upperCode === 'TRC20'
        ? platformFees.withdrawFeeTrc20
        : upperCode === 'BEP20'
        ? platformFees.withdrawFeeBep20
        : upperCode === 'ERC20'
        ? platformFees.withdrawFeeErc20
        : upperCode === 'SPL' || upperCode === 'SOLANA'
        ? platformFees.withdrawFeeSolana
        : undefined;
    if (
      adminConfiguredFee !== undefined &&
      Number.isFinite(adminConfiguredFee) &&
      adminConfiguredFee >= 0 &&
      (asset === 'USDT' || asset === 'USDC')
    ) {
      return adminConfiguredFee;
    }
    const bw = blockchainWallets.find((w) => w.asset === asset && w.networkCode === net.code);
    if (bw?.networkFee !== undefined) return bw.networkFee;
    if (asset === 'USDC') return net.feeUsdc ?? net.feeUsdt;
    if (asset === 'ETH') return net.feeEth ?? 0.0012;
    if (asset === 'BTC') return 0.00015;
    if (asset === 'SOL') return 0.01;
    if (asset === 'BNB') return 0.0008;
    if (asset === 'TRX') return 1.0;
    if (asset === 'XRP') return 0.25;
    return net.feeUsdt;
  };

  const fiatWithdrawFeePct =
    typeof platformFees.withdrawFeeFiatPercent === 'number' &&
    Number.isFinite(platformFees.withdrawFeeFiatPercent) &&
    platformFees.withdrawFeeFiatPercent >= 0
      ? platformFees.withdrawFeeFiatPercent
      : exchangeConfig.feeSepaPct ?? 0.5;

  const netFee = useMemo(
    () => resolveCryptoNetFee(selectedNet, tab),
    [selectedNet, tab, blockchainWallets, platformFees],
  );

  const numericAmount = Math.max(0, Number(amountInput.replace(/,/g, '.')) || 0);
  const netCryptoOut = Math.max(0, numericAmount - netFee);
  const addrValidation = address ? validateCryptoAddress(address, selectedNet?.code || networkCode) : null;
  const isBlockedDestination = Boolean(
    address.trim() &&
      blockedAddresses.some((b) => b.address.trim().toLowerCase() === address.trim().toLowerCase()),
  );
  const approxWithdrawUsd = tab === 'EUR' ? 0 : numericAmount * getCryptoUsdPrice(tab, exchangeConfig);
  const isHighRiskWithdrawal = approxWithdrawUsd >= 5000;

  const minCrypto =
    tab === 'USDT'
      ? exchangeConfig.minWithdrawUsdt ?? 8
      : tab === 'USDC'
      ? exchangeConfig.minWithdrawUsdc ?? 8
      : activeCryptoMeta.minWithdraw;
  const maxCrypto =
    tab === 'USDT'
      ? exchangeConfig.maxWithdrawUsdt ?? 15000
      : tab === 'USDC'
      ? exchangeConfig.maxWithdrawUsdc ?? 15000
      : activeCryptoMeta.maxWithdraw;

  const numericEur = Math.max(0, Number(eurAmountInput.replace(/,/g, '.')) || 0);
  const minEur = exchangeConfig.minWithdrawEur ?? 8;
  const maxEur = exchangeConfig.maxWithdrawEur ?? 15000;
  const ibanValid = iban ? validateIbanFormat(iban) : false;

  const canSubmitCrypto =
    !profile?.accountFrozen &&
    !submitting &&
    Boolean(selectedNet) &&
    numericAmount >= minCrypto &&
    numericAmount <= maxCrypto &&
    numericAmount <= availBalance &&
    netCryptoOut > 0 &&
    !isBlockedDestination &&
    Boolean(addrValidation?.valid) &&
    securityConfirmed;

  const canSubmitEur =
    !profile?.accountFrozen &&
    !submitting &&
    beneficiaryName.trim().length >= 3 &&
    ibanValid &&
    bankName.trim().length >= 2 &&
    numericEur >= minEur &&
    numericEur <= maxEur &&
    numericEur <= availBalance;

  const handleCryptoSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmitCrypto || tab === 'EUR' || !selectedNet) return;
    setPendingPinAction('crypto');
  };

  const handleEurSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmitEur) return;
    setPendingPinAction('eur');
  };

  const executePendingWithdrawal = async () => {
    const action = pendingPinAction;
    setPendingPinAction(null);
    if (action === 'crypto') {
      if (!canSubmitCrypto || tab === 'EUR' || !selectedNet) return;
      setSubmitting(true);
      try {
        const tx = await sendCryptoWithdrawal({
          asset: tab,
          provider,
          networkCode: selectedNet.code,
          address: address.trim(),
          amount: numericAmount,
        });
        if (tx) {
          setLastResult({
            ref: tx.reference,
            txid: tx.txid,
            demo: environment === 'demo',
          });
          setAmountInput('');
          setSecurityConfirmed(false);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Falha ao registar levantamento cripto.';
        pushToast({ type: 'error', title: 'Erro no levantamento', description: msg });
      } finally {
        setSubmitting(false);
      }
    } else if (action === 'eur') {
      if (!canSubmitEur) return;
      setSubmitting(true);
      try {
        const tx = await requestEurSepaWithdrawal({
          beneficiaryName: beneficiaryName.trim(),
          iban: iban.trim().toUpperCase(),
          bankName: bankName.trim(),
          country: country.trim(),
          amountEur: numericEur,
        });
        if (tx) {
          setLastResult({ ref: tx.reference, demo: environment === 'demo' });
          setEurAmountInput('');
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Falha ao registar levantamento SEPA.';
        pushToast({ type: 'error', title: 'Erro no levantamento SEPA', description: msg });
      } finally {
        setSubmitting(false);
      }
    }
  };

  const savedForAsset = savedWallets.filter(
    (w) => (!w.asset && tab === 'USDT') || w.asset === tab,
  );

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
            Levantar e enviar fundos
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Canais independentes para <strong className="text-[#0A192F] dark:text-white">USDT, USDC, BTC, ETH, SOL, BNB, TRX, XRP</strong> e <strong className="text-[#0A192F] dark:text-white">EUR (SEPA)</strong>.
          </p>
        </div>
      </div>

      {profile?.accountFrozen && <FrozenAccountBanner reason={profile.freezeReason} />}

      {/* Independent Asset Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        {RECEIVE_CRYPTOS.map((c) => {
          const active = tab === c.code;
          return (
            <button
              key={c.code}
              type="button"
              onClick={() => handleTabChange(c.code)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border transition whitespace-nowrap ${
                active
                  ? 'bg-[#0A192F] text-white border-[#0A192F] dark:bg-emerald-500 dark:text-[#07111F] dark:border-emerald-500'
                  : 'bg-white dark:bg-[#0A192F] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-emerald-500'
              }`}
            >
              <CryptoLogo code={c.code} size={16} />
              <span>{c.code}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => handleTabChange('EUR')}
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border transition whitespace-nowrap ${
            tab === 'EUR'
              ? 'bg-[#0A192F] text-white border-[#0A192F] dark:bg-emerald-500 dark:text-[#07111F] dark:border-emerald-500'
              : 'bg-white dark:bg-[#0A192F] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-emerald-500'
          }`}
        >
          <Building2 className="w-4 h-4" />
          <span>EUR (SEPA)</span>
        </button>
      </div>

      {lastResult && (
        <div className="rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 p-4 flex items-start gap-3 text-sm">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-emerald-900 dark:text-emerald-200">
              Pedido registado — Referência <span className="font-mono">{lastResult.ref}</span>
            </p>
            {lastResult.txid && (
              <p className="text-xs font-mono text-emerald-800 dark:text-emerald-300 break-all">
                TXID {lastResult.demo ? '(Demo)' : ''}: {lastResult.txid}
              </p>
            )}
          </div>
        </div>
      )}

      {tab === 'EUR' ? (
        <form onSubmit={handleEurSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A192F] p-5 sm:p-6 space-y-4 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-[#0A192F] dark:text-white">
                Levantamento bancário EUR (SEPA)
              </h2>
              <span className="text-xs font-mono text-slate-500">
                Saldo: {formatFiat(availBalance, 'EUR')}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Nome completo do titular da conta
                </label>
                <input
                  type="text"
                  required
                  value={beneficiaryName}
                  onChange={(e) => setBeneficiaryName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] text-sm text-[#0A192F] dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  IBAN europeu (SEPA)
                </label>
                <input
                  type="text"
                  required
                  value={iban}
                  onChange={(e) => setIban(e.target.value.toUpperCase())}
                  placeholder="EX: PT50000201231234567890154"
                  className={`w-full px-3.5 py-2.5 rounded-xl border bg-slate-50 dark:bg-[#07111F] font-mono text-sm text-[#0A192F] dark:text-white focus:outline-none focus:ring-2 ${
                    iban && !ibanValid
                      ? 'border-red-400 focus:ring-red-400'
                      : 'border-slate-300 dark:border-slate-700 focus:ring-emerald-500'
                  }`}
                />
                {iban && !ibanValid && (
                  <p className="text-[11px] text-red-500 mt-1">
                    Formato de IBAN inválido. Verifica o código do país e dígitos.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Nome do banco
                </label>
                <input
                  type="text"
                  required
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  placeholder="Ex: Millennium BCP, Revolut..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] text-sm text-[#0A192F] dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  País
                </label>
                <input
                  type="text"
                  required
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] text-sm text-[#0A192F] dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Montante em EUR (mín. {minEur} · máx. {maxEur.toLocaleString('pt-PT')} EUR)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min={minEur}
                  max={maxEur}
                  required
                  value={eurAmountInput}
                  onChange={(e) => setEurAmountInput(e.target.value)}
                  placeholder="100.00"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] font-mono text-lg font-bold tabular-nums text-[#0A192F] dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A192F] p-5 sm:p-6 space-y-4 shadow-sm">
            <h3 className="font-display text-base font-bold text-[#0A192F] dark:text-white">
              Resumo SEPA (EUR)
            </h3>
            <dl className="space-y-3 text-sm divide-y divide-slate-100 dark:divide-slate-800/70">
              <div className="flex justify-between pt-1">
                <dt className="text-slate-500">Limites por operação</dt>
                <dd className="font-mono text-xs text-[#0A192F] dark:text-white">
                  {minEur} – {maxEur.toLocaleString('pt-PT')} EUR
                </dd>
              </div>
              <div className="flex justify-between pt-3">
                <dt className="text-slate-500">Taxa de plataforma ({fiatWithdrawFeePct}%)</dt>
                <dd className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                  {formatFiat(Number(((numericEur * fiatWithdrawFeePct) / 100).toFixed(2)), 'EUR')}
                </dd>
              </div>
              <div className="flex justify-between pt-3 text-base">
                <dt className="font-bold text-[#0A192F] dark:text-white">Valor líquido a receber</dt>
                <dd className="font-mono font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                  {formatFiat(Math.max(0, numericEur * (1 - fiatWithdrawFeePct / 100)), 'EUR')}
                </dd>
              </div>
            </dl>
            <p className="text-[11px] text-slate-500 flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
              <span>
                Os levantamentos SEPA ficam com estado <strong>Pendente</strong> até revisão e execução bancária real pelo prestador europeu autorizado.
              </span>
            </p>
            <button
              type="submit"
              disabled={!canSubmitEur}
              className="w-full py-3.5 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-300 dark:disabled:bg-slate-800 disabled:text-slate-500 text-white font-semibold text-sm transition"
            >
              {submitting ? 'A registar...' : 'Solicitar levantamento EUR (SEPA)'}
            </button>
          </div>
        </form>
      ) : (
        <form onSubmit={handleCryptoSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A192F] p-5 sm:p-6 space-y-5 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-[#0A192F] dark:text-white flex items-center gap-2">
                <CryptoLogo code={tab} size={24} />
                Enviar {tab}
              </h2>
              <span className="text-xs font-mono text-slate-500">
                Disponível: {formatCrypto(availBalance, tab)}
              </span>
            </div>

            {/* Destination platform */}
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-2">
                Plataforma / carteira de destino
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {WALLET_PROVIDERS.map((wp) => (
                  <button
                    key={wp.id}
                    type="button"
                    onClick={() => setProvider(wp.id)}
                    className={`px-3 py-2 rounded-xl border text-left transition ${
                      provider === wp.id
                        ? 'bg-[#0A192F] text-white border-[#0A192F] dark:bg-emerald-500 dark:text-[#07111F] dark:border-emerald-500'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <span className="block text-xs font-semibold">{wp.label}</span>
                    <span className="block text-[10px] opacity-75">API pendente</span>
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-[11px] text-amber-700 dark:text-amber-400">
                Nota: O envio automático por API direta para {provider} aguarda integração de custódia. Os pedidos são registados com estado <strong>Pendente</strong> para execução e validação segura do TXID.
              </p>
            </div>

            {/* Network selector */}
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-2">
                Rede blockchain compatível com {tab}
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {compatibleNetworks.map((net) => {
                  const fee = resolveCryptoNetFee(net, tab);
                  const active = selectedNet?.code === net.code;
                  return (
                    <button
                      key={net.id}
                      type="button"
                      onClick={() => setNetworkCode(net.code)}
                      className={`p-3 rounded-xl border text-left transition ${
                        active
                          ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30'
                          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
                      }`}
                    >
                      <p className="text-xs font-bold text-[#0A192F] dark:text-white">
                        {net.code === 'SPL' ? 'Solana (SPL)' : net.code}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5 font-mono">
                        {net.name} · Taxa {fee} {tab}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Saved wallet quick pick */}
            {savedForAsset.length > 0 && (
              <div>
                <p className="text-xs font-medium text-slate-500 mb-1.5">Carteiras guardadas ({tab})</p>
                <div className="flex flex-wrap gap-2">
                  {savedForAsset.map((w) => (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => {
                        setProvider(w.provider);
                        setNetworkCode(w.networkCode);
                        setAddress(w.address);
                      }}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200 hover:border-emerald-500"
                    >
                      {w.label} · {w.networkCode}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Endereço {selectedNet?.code} ({selectedNet?.addressHint})
              </label>
              <input
                type="text"
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder={
                  selectedNet?.code === 'TRC20'
                    ? 'T...'
                    : selectedNet?.code === 'SPL'
                    ? 'Base58...'
                    : selectedNet?.code === 'BTC'
                    ? 'bc1...'
                    : selectedNet?.code === 'XRP'
                    ? 'r...'
                    : '0x...'
                }
                className={`w-full px-3.5 py-2.5 rounded-xl border bg-slate-50 dark:bg-[#07111F] font-mono text-xs sm:text-sm text-[#0A192F] dark:text-white focus:outline-none focus:ring-2 ${
                  addrValidation && !addrValidation.valid
                    ? 'border-red-400 focus:ring-red-400'
                    : 'border-slate-300 dark:border-slate-700 focus:ring-emerald-500'
                }`}
              />
              {addrValidation && !isBlockedDestination && (
                <p className={`text-[11px] mt-1 ${addrValidation.valid ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'}`}>
                  {addrValidation.message}
                </p>
              )}
              {isBlockedDestination && (
                <div className="mt-2 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-800 p-3 flex items-start gap-2 text-xs text-red-800 dark:text-red-200">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
                  <p>
                    <strong>Endereço bloqueado pela equipa antifraude.</strong> Não é possível submeter levantamentos para este destino.
                  </p>
                </div>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Montante ({minCrypto} – {maxCrypto.toLocaleString('pt-PT')} {tab})
                </label>
                <button
                  type="button"
                  onClick={() => setAmountInput(String(Math.min(availBalance, maxCrypto)))}
                  className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
                >
                  Máximo
                </button>
              </div>
              <input
                type="number"
                step="any"
                min="0"
                required
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder={tab === 'BTC' || tab === 'ETH' ? '0.05' : '50.00'}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] font-mono text-lg font-bold tabular-nums text-[#0A192F] dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              {isHighRiskWithdrawal && (
                <div className="mt-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 p-3 flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                  <p>
                    <strong>Operação de risco elevado</strong> (≈ ${approxWithdrawUsd.toLocaleString('en-US', { maximumFractionDigits: 0 })} USD ≥ 5.000 USD eq.). O levantamento ficará em estado <strong>Em revisão</strong> e exigirá aprovação adicional antes de transmissão.
                  </p>
                </div>
              )}
            </div>

            <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 p-3 flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-200">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <p>
                Confirma sempre que a carteira de destino suporta <strong>{tab}</strong> na rede <strong>{selectedNet?.code}</strong>. Envios para redes incompatíveis podem resultar em perda irreversível de fundos.
              </p>
            </div>
          </div>

          <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A192F] p-5 sm:p-6 space-y-4 shadow-sm">
            <h3 className="font-display text-base font-bold text-[#0A192F] dark:text-white">
              Resumo do envio ({tab})
            </h3>
            <dl className="space-y-3 text-sm divide-y divide-slate-100 dark:divide-slate-800/70">
              <div className="flex justify-between pt-1">
                <dt className="text-slate-500">Ativo</dt>
                <dd className="font-semibold text-[#0A192F] dark:text-white">{tab}</dd>
              </div>
              <div className="flex justify-between pt-3">
                <dt className="text-slate-500">Rede selecionada</dt>
                <dd className="font-semibold text-[#0A192F] dark:text-white">
                  {selectedNet?.name} ({selectedNet?.code})
                </dd>
              </div>
              <div className="flex justify-between pt-3">
                <dt className="text-slate-500">Destino</dt>
                <dd className="font-mono text-xs text-slate-600 dark:text-slate-300 truncate max-w-[180px]">
                  {address.trim() || '—'}
                </dd>
              </div>
              <div className="flex justify-between pt-3">
                <dt className="text-slate-500">Montante</dt>
                <dd className="font-mono tabular-nums text-[#0A192F] dark:text-white">
                  {formatCrypto(numericAmount, tab)}
                </dd>
              </div>
              <div className="flex justify-between pt-3">
                <dt className="text-slate-500">Taxa de rede / plataforma</dt>
                <dd className="font-mono tabular-nums text-amber-600 dark:text-amber-400 font-semibold">
                  {formatCrypto(netFee, tab)}
                </dd>
              </div>
              <div className="flex justify-between pt-3 text-base">
                <dt className="font-bold text-[#0A192F] dark:text-white">Valor líquido a receber</dt>
                <dd className="font-mono font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                  {formatCrypto(netCryptoOut, tab)}
                </dd>
              </div>
            </dl>

            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 cursor-pointer text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={securityConfirmed}
                onChange={(e) => setSecurityConfirmed(e.target.checked)}
                className="mt-0.5 accent-emerald-600"
              />
              <span>
                Confirmo que o endereço de destino, o ativo (<strong>{tab}</strong>) e a rede (<strong>{selectedNet?.code}</strong>) estão corretos. Compreendo que transações blockchain são irreversíveis.
              </span>
            </label>

            <button
              type="submit"
              disabled={!canSubmitCrypto}
              className="w-full inline-flex items-center justify-center gap-2 py-3.5 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-300 dark:disabled:bg-slate-800 disabled:text-slate-500 text-white font-semibold text-sm transition"
            >
              <Send className="w-4 h-4" />
              {submitting ? 'A enviar...' : `Solicitar envio ${tab}`}
            </button>
            <p className="text-[11px] text-slate-500">
              Todos os levantamentos ficam com estado <strong>Pendente</strong> até processamento e confirmação real do TXID na rede blockchain pelo administrador.
            </p>
          </div>
        </form>
      )}

      <PinConfirmModal
        open={Boolean(pendingPinAction)}
        title="Confirmar Levantamento"
        description={
          pendingPinAction === 'eur'
            ? `Autorize o pedido de levantamento SEPA de ${formatFiat(numericEur, 'EUR')}.`
            : `Autorize o envio de ${formatCrypto(numericAmount, tab === 'EUR' ? 'USDT' : tab)} pela rede ${selectedNet?.code || ''}.`
        }
        onCancel={() => setPendingPinAction(null)}
        onConfirmed={executePendingWithdrawal}
      />
    </div>
  );
};
