import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  AlertTriangle,
  ArrowDownUp,
  Building2,
  CheckCircle2,
  ChevronDown,
  Copy,
  CreditCard,
  Download,
  QrCode,
  RefreshCw,
  Search,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { auth } from '../../lib/firebase';
import {
  BankSubMethod,
  CryptoCode,
  PaymentMethod,
  TransactionRecord,
} from '../../types';
import { FEATURED_FIAT_CODES, RECEIVE_CRYPTOS } from '../../lib/constants';
import { ISO_CURRENCIES, findCurrency } from '../../lib/isoCurrencies';
import {
  calculatePurchaseBreakdown,
  downloadTransactionReceipt,
  formatCrypto,
  formatDateTime,
  formatFiat,
  getCryptoPriceInFiat,
  getPurchaseLimits,
  statusLabelPt,
} from '../../lib/format';
import { CardPaymentForm, TokenizedCardMeta } from '../CardPaymentForm';
import { CryptoLogo } from '../AssetLogos';

type DepositTab = 'buy' | 'crypto' | 'fiat';
type PickerTarget = 'buy_pay' | 'buy_receive' | 'fiat_currency' | 'crypto_asset' | null;

type CustodyNetworkKey = 'TRC20' | 'SPL' | 'BTC' | 'ERC20' | 'BEP20';

interface CustodyWalletSummaryItem {
  walletId: string | null;
  walletLabel: string | null;
  coin: string;
  receiveAddress: string | null;
  pendingChainInitialization: boolean;
  balanceString: string;
  confirmedBalanceString: string;
  spendableBalanceString: string;
  tokenCoin: string | null;
  tokenBalanceString: string | null;
  envIdMismatch?: boolean;
  note?: string;
}

interface LiveRatesClientSnapshot {
  ok: boolean;
  isLive: boolean;
  stale: boolean;
  fetchedAt: string;
  cryptoUsd: Partial<Record<CryptoCode, number | null>>;
}

const CRYPTO_SET = new Set<string>(RECEIVE_CRYPTOS.map((c) => c.code));

function formatAtomicBalance(raw: string | null | undefined, decimals: number, maxFrac = 6): string {
  if (!raw || !/^-?\d+$/.test(raw.trim())) return '0';
  const neg = raw.trim().startsWith('-');
  const digits = raw.trim().replace(/^-/, '').padStart(decimals + 1, '0');
  const intPart = digits.slice(0, digits.length - decimals) || '0';
  const fracRaw = digits.slice(digits.length - decimals).slice(0, maxFrac).replace(/0+$/, '');
  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${neg ? '-' : ''}${formattedInt}${fracRaw ? `.${fracRaw}` : ''}`;
}

function getAtomicDecimals(asset: CryptoCode, networkCode: string): number {
  if (asset === 'BTC') return 8;
  if (asset === 'ETH' || asset === 'BNB') return 18;
  if (asset === 'SOL') return 9;
  if (asset === 'TRX' || asset === 'USDT' || asset === 'USDC') return 6;
  if (networkCode === 'ERC20' || networkCode === 'BEP20') return 6;
  return 6;
}

export const DepositView: React.FC = () => {
  const {
    exchangeConfig,
    bankDetails,
    networks,
    blockchainWallets,
    depositAddresses,
    environment,
    integrations,
    transactions,
    buyCryptoOrder,
    createDeposit,
    registerCryptoDepositIntent,
    requestCustomerDepositAddress,
    pushToast,
  } = useApp();

  const [custodyAddrLoading, setCustodyAddrLoading] = useState(false);
  const [custodyAddrError, setCustodyAddrError] = useState<string | null>(null);
  const [liveRates, setLiveRates] = useState<LiveRatesClientSnapshot | null>(null);
  const [custodyBalances, setCustodyBalances] = useState<Partial<Record<CustodyNetworkKey, CustodyWalletSummaryItem>> | null>(null);
  const [custodyBalLoading, setCustodyBalLoading] = useState(false);
  const [custodyBalError, setCustodyBalError] = useState<string | null>(null);

  const [tab, setTab] = useState<DepositTab>('buy');
  const [busy, setBusy] = useState(false);
  const [lastTx, setLastTx] = useState<TransactionRecord | null>(null);
  const [showConfirmModal, setShowConfirmModal] = useState<'buy' | 'fiat' | null>(null);

  // Currency Picker Modal
  const [pickerTarget, setPickerTarget] = useState<PickerTarget>(null);
  const [pickerTab, setPickerTab] = useState<'crypto' | 'fiat'>('fiat');
  const [pickerSearch, setPickerSearch] = useState('');

  // Tab 1: Compre criptomoedas (RedotPay-style)
  const [buyFiatCode, setBuyFiatCode] = useState<string>('EUR');
  const [buyCryptoCode, setBuyCryptoCode] = useState<CryptoCode>('USDT');
  const [buyPayInput, setBuyPayInput] = useState<string>('100');
  const [buyMethod, setBuyMethod] = useState<PaymentMethod>('visa');
  const [buyBankSub, setBuyBankSub] = useState<BankSubMethod>('sepa');
  const [buyProofNote, setBuyProofNote] = useState('');

  // Tab 3: Depositar moeda (Fiat)
  const [fiatMethod, setFiatMethod] = useState<PaymentMethod>('visa');
  const [fiatBankSub, setFiatBankSub] = useState<BankSubMethod>('national');
  const [fiatCurrency, setFiatCurrency] = useState<string>('EUR');
  const [fiatAmountInput, setFiatAmountInput] = useState<string>('100');
  const [fiatProofNote, setFiatProofNote] = useState('');

  // Tab 2: Depósito cripto (On-chain)
  const [cryptoAsset, setCryptoAsset] = useState<CryptoCode>('USDT');
  const [cryptoNetCode, setCryptoNetCode] = useState<string>('TRC20');
  const [cryptoExpectedInput, setCryptoExpectedInput] = useState<string>('50');
  const [cryptoNote, setCryptoNote] = useState('');

  // Shared card state (never persists PAN, MM/AA or CVV)
  const [cardValid, setCardValid] = useState(false);
  const [cardMeta, setCardMeta] = useState<TokenizedCardMeta | null>(null);
  const [cardClearSignal, setCardClearSignal] = useState(0);

  const handleCardValidity = useCallback((valid: boolean, meta: TokenizedCardMeta | null) => {
    setCardValid(valid);
    setCardMeta(meta);
  }, []);

  const applePayIntegration = integrations.find((i) => i.id === 'apple_pay');
  const applePayActive = Boolean(applePayIntegration?.enabled && applePayIntegration.connectionState === 'connected');
  const feePct = exchangeConfig.feePurchasePct ?? 3;

  // Ordered FIAT list (USD, GBP, EUR, AED, AOA, MZN, BRL, ZAR first)
  const orderedFiats = useMemo(() => {
    const featured = FEATURED_FIAT_CODES.map((c) => findCurrency(c));
    const rest = ISO_CURRENCIES.filter((f) => !FEATURED_FIAT_CODES.includes(f.code));
    return [...featured, ...rest];
  }, []);

  const filteredModalCryptos = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return RECEIVE_CRYPTOS.filter(
      (c) => !q || c.code.toLowerCase().includes(q) || c.name.toLowerCase().includes(q),
    );
  }, [pickerSearch]);

  const filteredModalFiats = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return orderedFiats.filter(
      (f) =>
        !q ||
        f.code.toLowerCase().includes(q) ||
        f.name.toLowerCase().includes(q) ||
        f.regions.toLowerCase().includes(q),
    );
  }, [orderedFiats, pickerSearch]);

  const openPicker = (target: PickerTarget, initialTab: 'crypto' | 'fiat') => {
    setPickerTarget(target);
    setPickerTab(initialTab);
    setPickerSearch('');
  };

  const handleSelectCryptoFromPicker = (code: CryptoCode) => {
    if (pickerTarget === 'buy_receive') {
      setBuyCryptoCode(code);
    } else if (pickerTarget === 'crypto_asset') {
      setCryptoAsset(code);
      const compat = compatibleNetworksFor(code);
      if (compat.length > 0 && !compat.some((n) => n.code === cryptoNetCode)) {
        setCryptoNetCode(compat[0].code);
      }
    } else if (pickerTarget === 'fiat_currency') {
      setFiatCurrency(code);
    }
    setPickerTarget(null);
  };

  const handleSelectFiatFromPicker = (code: string) => {
    if (pickerTarget === 'buy_pay') {
      setBuyFiatCode(code);
      if (code === 'AOA' && Number(buyPayInput) < 8000) setBuyPayInput('25000');
      if ((code === 'EUR' || code === 'USD') && Number(buyPayInput) > 15000) setBuyPayInput('100');
    } else if (pickerTarget === 'fiat_currency') {
      setFiatCurrency(code);
      if (code === 'AOA' && Number(fiatAmountInput) < 8000) setFiatAmountInput('25000');
      if ((code === 'EUR' || code === 'USD') && Number(fiatAmountInput) > 15000) setFiatAmountInput('100');
    }
    setPickerTarget(null);
  };

  // --- Buy Crypto Calculations ---
  const effectiveBuyFiat =
    buyMethod === 'sepa' || (buyMethod === 'bank_transfer' && buyBankSub === 'sepa') ? 'EUR' : buyFiatCode;
  const buyFiatInfo = findCurrency(effectiveBuyFiat);
  const buyCryptoInfo = RECEIVE_CRYPTOS.find((c) => c.code === buyCryptoCode) || RECEIVE_CRYPTOS[0];
  const buyUnitPrice = getCryptoPriceInFiat(buyCryptoCode, effectiveBuyFiat, exchangeConfig, 'buy');
  const buyPayAmount = Math.max(0, Number(buyPayInput.replace(/,/g, '.')) || 0);
  const buyLimits = getPurchaseLimits(effectiveBuyFiat, exchangeConfig);
  const buyWithinLimits = buyPayAmount >= buyLimits.min && buyPayAmount <= buyLimits.max;
  const buyBreakdown = calculatePurchaseBreakdown(buyPayAmount, feePct, 2);
  const buyReceiveEstimate =
    buyUnitPrice > 0
      ? Number((buyBreakdown.purchaseAmount / buyUnitPrice).toFixed(buyCryptoInfo.decimals))
      : 0;
  const buyIsCard = buyMethod === 'visa' || buyMethod === 'mastercard';
  const buyIsBank = buyMethod === 'bank_transfer' || buyMethod === 'sepa';

  const handleBuyReceiveChange = (val: string) => {
    const num = Math.max(0, Number(val.replace(/,/g, '.')) || 0);
    if (!val || buyUnitPrice <= 0) {
      setBuyPayInput('');
      return;
    }
    setBuyPayInput((num * buyUnitPrice).toFixed(2));
  };

  const canContinueBuy =
    !busy &&
    buyWithinLimits &&
    buyMethod !== 'apple_pay' &&
    (!buyIsCard || cardValid) &&
    (!buyIsBank || buyProofNote.trim().length >= 3);

  const handleConfirmBuyOrder = async () => {
    if (!canContinueBuy) return;
    setBusy(true);
    try {
      const tx = await buyCryptoOrder({
        fiatCode: effectiveBuyFiat,
        fiatAmount: buyPayAmount,
        cryptoCode: buyCryptoCode,
        method: buyMethod === 'sepa' ? 'sepa' : buyMethod,
        bankSubMethod: buyIsBank ? buyBankSub : undefined,
        lockedUnitPrice: buyUnitPrice,
        cardBrandLabel: cardMeta?.brand,
        cardLast4: cardMeta?.last4,
        proofNote: buyIsBank ? buyProofNote : undefined,
      });
      if (tx) {
        setLastTx(tx);
        setShowConfirmModal(null);
        setBuyProofNote('');
        setCardClearSignal((n) => n + 1);
      }
    } finally {
      setBusy(false);
    }
  };

  // --- Fiat Deposit Calculations ---
  const fiatIsCard = fiatMethod === 'visa' || fiatMethod === 'mastercard';
  const fiatIsBank = fiatMethod === 'bank_transfer' || fiatMethod === 'sepa';
  const fiatIsSepa = fiatMethod === 'sepa' || (fiatMethod === 'bank_transfer' && fiatBankSub === 'sepa');
  const activeFiatCurr = fiatIsSepa ? 'EUR' : fiatCurrency;
  const activeFiatIsCrypto = CRYPTO_SET.has(activeFiatCurr);
  const fiatLimits = getPurchaseLimits(activeFiatCurr, exchangeConfig);
  const fiatAmount = Math.max(0, Number(fiatAmountInput.replace(/,/g, '.')) || 0);
  const fiatWithinLimits = fiatAmount >= fiatLimits.min && fiatAmount <= fiatLimits.max;
  const fiatBreakdown = calculatePurchaseBreakdown(
    fiatAmount,
    feePct,
    activeFiatCurr === 'BTC' || activeFiatCurr === 'ETH' ? 6 : 2,
  );

  const canContinueFiat =
    !busy &&
    fiatWithinLimits &&
    fiatMethod !== 'apple_pay' &&
    (!fiatIsCard || cardValid) &&
    (!fiatIsBank || fiatProofNote.trim().length >= 3);

  const formatTargetAmount = (val: number, code: string) =>
    CRYPTO_SET.has(code) ? formatCrypto(val, code as CryptoCode) : formatFiat(val, code);

  const handleConfirmFiatDeposit = async () => {
    if (!canContinueFiat) return;
    setBusy(true);
    try {
      const tx = await createDeposit({
        method: fiatIsSepa ? 'sepa' : fiatMethod,
        bankSubMethod: fiatIsBank ? fiatBankSub : undefined,
        currency: activeFiatCurr,
        amount: fiatAmount,
        cardBrandLabel: cardMeta?.brand,
        cardLast4: cardMeta?.last4,
        proofNote: fiatIsBank ? fiatProofNote : undefined,
      });
      if (tx) {
        setLastTx(tx);
        setShowConfirmModal(null);
        setFiatProofNote('');
        setCardClearSignal((n) => n + 1);
      }
    } finally {
      setBusy(false);
    }
  };

  // --- Crypto On-chain Deposit Synced with Blockchain Wallets ---
  const compatibleNetworksFor = useCallback(
    (asset: CryptoCode) => {
      const netCodes = new Set<string>();
      networks
        .filter((n) => n.enabled && (!n.supportedAssets || n.supportedAssets.includes(asset)))
        .forEach((n) => netCodes.add(n.code));
      blockchainWallets
        .filter((w) => w.asset === asset)
        .forEach((w) => netCodes.add(w.networkCode));

      return Array.from(netCodes).map((code) => {
        const net = networks.find((n) => n.code === code);
        const bw = blockchainWallets.find((w) => w.asset === asset && w.networkCode === code);
        const address = bw?.enabled && bw.depositAddress ? bw.depositAddress : (!bw && net?.depositAddress ? net.depositAddress : '');
        return {
          code,
          name: bw?.networkName || net?.name || code,
          address,
          memoTag: bw?.memoTag || '',
          minDeposit: bw?.minDeposit ?? 8,
          confirmationsRequired: bw?.confirmationsRequired ?? 15,
          instructions:
            bw?.instructions ||
            `Envia exclusivamente ${asset} através da rede ${code}. Depósitos em outra rede podem causar perda irreversível.`,
          isConfigured: Boolean(address && (bw ? bw.enabled : true)),
          walletRecord: bw,
        };
      });
    },
    [networks, blockchainWallets],
  );

  const compatibleNetworks = useMemo(
    () => compatibleNetworksFor(cryptoAsset),
    [compatibleNetworksFor, cryptoAsset],
  );

  const activeNetInfo =
    compatibleNetworks.find((n) => n.code === cryptoNetCode) || compatibleNetworks[0];

  const cryptoDepositsHistory = useMemo(
    () => transactions.filter((t) => t.method.startsWith('crypto_')).slice(0, 8),
    [transactions],
  );

  // Clear previous address error when switching asset or network
  useEffect(() => {
    setCustodyAddrError(null);
  }, [cryptoAsset, cryptoNetCode]);

  const loadCryptoLiveData = useCallback(async () => {
    setCustodyBalLoading(true);
    setCustodyBalError(null);
    const envParam = environment === 'production' ? 'production' : 'sandbox';
    try {
      const ratesPromise = fetch('/api/finance/rates')
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
      const token = await auth.currentUser?.getIdToken().catch(() => null);
      const balancesPromise = token
        ? fetch(`/api/custody/balances?env=${envParam}`, {
            headers: { Authorization: `Bearer ${token}` },
          })
            .then(async (r) => {
              const json = await r.json().catch(() => null);
              return { ok: r.ok, json };
            })
            .catch(() => null)
        : Promise.resolve(null);

      const [ratesData, balRes] = await Promise.all([ratesPromise, balancesPromise]);
      if (ratesData && ratesData.cryptoUsd) {
        setLiveRates(ratesData as LiveRatesClientSnapshot);
      }
      if (balRes?.ok && balRes.json?.wallets) {
        setCustodyBalances(balRes.json.wallets as Partial<Record<CustodyNetworkKey, CustodyWalletSummaryItem>>);
      } else if (token && balRes && !balRes.ok) {
        setCustodyBalError(balRes.json?.error || 'Não foi possível consultar os saldos reais da custódia.');
      }
    } finally {
      setCustodyBalLoading(false);
    }
  }, [environment]);

  useEffect(() => {
    if (tab === 'crypto') {
      void loadCryptoLiveData();
    }
  }, [tab, loadCryptoLiveData]);

  const copyText = (text: string, label: string) => {
    void navigator.clipboard?.writeText(text);
    pushToast({ type: 'info', title: `${label} copiado.` });
  };

  const handleRegisterCryptoDeposit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeNetInfo) return;
    const expected = Math.max(0, Number(cryptoExpectedInput.replace(/,/g, '.')) || 0);
    if (expected <= 0) return;
    setBusy(true);
    try {
      const tx = await registerCryptoDepositIntent({
        asset: cryptoAsset,
        networkCode: activeNetInfo.code,
        expectedAmount: expected,
        proofNote: cryptoNote,
      });
      if (tx) {
        setLastTx(tx);
        setCryptoNote('');
      }
    } finally {
      setBusy(false);
    }
  };

  const paymentMethodCards: {
    id: PaymentMethod;
    title: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
    tag: string;
    disabled?: boolean;
  }[] = [
    { id: 'visa', title: 'Visa', subtitle: 'Débito e crédito · 3DS', icon: CreditCard, tag: `${feePct}%` },
    { id: 'mastercard', title: 'Mastercard', subtitle: 'Débito e crédito · 3DS', icon: CreditCard, tag: `${feePct}%` },
    {
      id: 'apple_pay',
      title: 'Apple Pay',
      subtitle: applePayActive ? 'Disponível' : 'Pendente de integração',
      icon: Smartphone,
      tag: applePayActive ? `${feePct}%` : 'Inativo',
      disabled: !applePayActive,
    },
    { id: 'bank_transfer', title: 'Transferência bancária', subtitle: 'Nacional / Internacional', icon: Building2, tag: `${feePct}%` },
    { id: 'sepa', title: 'SEPA', subtitle: 'Euro (8 € – 15.000 €)', icon: Building2, tag: `${feePct}%` },
  ];

  const renderPaymentCards = (
    selected: PaymentMethod,
    onSelect: (m: PaymentMethod) => void,
    bankSub: BankSubMethod,
    onBankSub: (s: BankSubMethod) => void,
  ) => (
    <div className="space-y-3">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
        {paymentMethodCards.map((m) => {
          const Icon = m.icon;
          const active = selected === m.id && !m.disabled;
          return (
            <button
              key={m.id}
              type="button"
              disabled={m.disabled}
              onClick={() => {
                if (m.disabled) return;
                onSelect(m.id);
                setLastTx(null);
                if (m.id === 'sepa') onBankSub('sepa');
                if (m.id === 'bank_transfer' && bankSub === 'sepa') onBankSub('national');
              }}
              className={`p-3 rounded-xl border text-left transition ${
                m.disabled
                  ? 'border-slate-200 dark:border-slate-800 opacity-55 cursor-not-allowed bg-slate-50 dark:bg-[#07111F]'
                  : active
                  ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/30 dark:border-emerald-500'
                  : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <Icon className={`w-4 h-4 ${active ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500'}`} />
                <span className="font-mono text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                  {m.tag}
                </span>
              </div>
              <p className="mt-2 font-display text-xs font-bold text-[#0A192F] dark:text-white truncate">
                {m.title}
              </p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight mt-0.5">
                {m.subtitle}
              </p>
            </button>
          );
        })}
      </div>

      {selected === 'bank_transfer' && (
        <div className="flex flex-wrap gap-2">
          {(['national', 'international'] as const).map((sub) => (
            <button
              key={sub}
              type="button"
              onClick={() => onBankSub(sub)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition ${
                bankSub === sub
                  ? 'bg-[#0A192F] text-white border-[#0A192F] dark:bg-emerald-500 dark:text-[#07111F] dark:border-emerald-500'
                  : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              {sub === 'national' ? 'Transferência Nacional' : 'Transferência Internacional'}
            </button>
          ))}
        </div>
      )}
    </div>
  );

  const renderBankInstructions = (isSepa: boolean, proof: string, setProof: (v: string) => void) => (
    <div className="rounded-xl bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 p-4 space-y-3 text-xs">
      <p className="font-semibold text-sm text-[#0A192F] dark:text-white">
        {isSepa ? 'Transferência SEPA (EUR)' : 'Dados bancários da plataforma'}
      </p>

      {isSepa ? (
        bankDetails.sepaConfigured && bankDetails.sepaIban ? (
          <div className="space-y-2 text-slate-700 dark:text-slate-300">
            <div className="flex justify-between"><span>Banco</span><span className="font-medium">{bankDetails.sepaBankName}</span></div>
            <div className="flex justify-between"><span>Beneficiário</span><span className="font-medium">{bankDetails.sepaAccountHolder}</span></div>
            <div className="flex justify-between items-center">
              <span>IBAN SEPA</span>
              <button
                type="button"
                onClick={() => copyText(bankDetails.sepaIban || '', 'IBAN SEPA')}
                className="inline-flex items-center gap-1.5 font-mono font-semibold text-emerald-700 dark:text-emerald-400"
              >
                {bankDetails.sepaIban}
                <Copy className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex justify-between"><span>BIC / SWIFT</span><span className="font-mono">{bankDetails.sepaBic || '—'}</span></div>
          </div>
        ) : (
          <p className="text-amber-700 dark:text-amber-300 leading-relaxed">
            IBAN SEPA não configurado. A MONEY PAY não apresenta IBANs fictícios — configure em Painel Master → Transações, Redes e Bancos.
          </p>
        )
      ) : bankDetails.iban ? (
        <div className="space-y-2 text-slate-700 dark:text-slate-300">
          <div className="flex justify-between"><span>Banco</span><span className="font-medium">{bankDetails.bankName}</span></div>
          <div className="flex justify-between"><span>Titular</span><span className="font-medium">{bankDetails.accountHolder}</span></div>
          <div className="flex justify-between items-center">
            <span>IBAN</span>
            <button
              type="button"
              onClick={() => copyText(bankDetails.iban, 'IBAN')}
              className="inline-flex items-center gap-1.5 font-mono font-semibold text-emerald-700 dark:text-emerald-400"
            >
              {bankDetails.iban}
              <Copy className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      ) : (
        <p className="text-amber-700 dark:text-amber-300 leading-relaxed">{bankDetails.instructions}</p>
      )}

      <div>
        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
          Referência / nota do comprovativo
        </label>
        <input
          required
          type="text"
          value={proof}
          onChange={(e) => setProof(e.target.value)}
          placeholder="Ex.: Transferência efetuada da conta titular..."
          className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0A192F] text-xs"
        />
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Header + 3 Tabs */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#0A192F] dark:text-white">
            Adicionar fundos
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Compre criptomoedas, deposite on-chain multi-rede ou carregue saldo em moeda fiduciária.
          </p>
        </div>

        <div className="inline-flex flex-wrap rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A192F] p-1 gap-1">
          {[
            { id: 'buy' as const, label: 'Compre criptomoedas' },
            { id: 'crypto' as const, label: 'Depósito Cripto', icon: QrCode },
            { id: 'fiat' as const, label: 'Depositar Moeda (Fiat)' },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  setLastTx(null);
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition whitespace-nowrap ${
                  active
                    ? 'bg-[#0A192F] text-white dark:bg-emerald-600'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {Icon && <Icon className="w-3.5 h-3.5" />}
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Confirmation Banner after submit */}
      {lastTx && (
        <div className="rounded-2xl bg-white dark:bg-[#0A192F] border border-emerald-300 dark:border-emerald-800 p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            <div>
              <h2 className="font-display text-base font-semibold text-[#0A192F] dark:text-white">
                Referência {lastTx.reference}
              </h2>
              <p className="text-xs text-slate-500">
                Estado: <strong>{statusLabelPt(lastTx.status)}</strong> — saldo creditado apenas após confirmação real.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => copyText(lastTx.reference, 'Referência')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:underline"
            >
              <Copy className="w-3.5 h-3.5" />
              Copiar
            </button>
            <button
              type="button"
              onClick={() => downloadTransactionReceipt(lastTx)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
            >
              <Download className="w-3.5 h-3.5" />
              Comprovativo
            </button>
          </div>
        </div>
      )}

      {/* TAB 1: COMPRE CRIPTOMOEDAS (RedotPay-style) */}
      {tab === 'buy' && (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 space-y-5">
            <div className="rounded-2xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-5">
              {/* Two Big Independent Fields: Você paga / Você recebe */}
              <div className="space-y-3 relative">
                {/* Você paga */}
                <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#07111F] p-4 sm:p-5">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-2">
                    <span className="font-semibold uppercase tracking-wide">Você paga</span>
                    <span className="font-mono">{buyLimits.label}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <input
                      type="number"
                      step="any"
                      min={buyLimits.min}
                      max={buyLimits.max}
                      value={buyPayInput}
                      onChange={(e) => setBuyPayInput(e.target.value)}
                      placeholder="100.00"
                      className="flex-1 min-w-0 bg-transparent font-mono text-2xl sm:text-3xl font-bold tabular-nums text-[#0A192F] dark:text-white focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={buyMethod === 'sepa'}
                      onClick={() => openPicker('buy_pay', 'fiat')}
                      className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-700 hover:border-emerald-500 transition shrink-0 disabled:opacity-60"
                    >
                      <span className="text-lg" aria-hidden="true">{buyFiatInfo.flag}</span>
                      <span className="font-mono text-sm font-bold text-[#0A192F] dark:text-white">
                        {effectiveBuyFiat}
                      </span>
                      <ChevronDown className="w-4 h-4 text-slate-400" />
                    </button>
                  </div>
                  {buyPayAmount > 0 && !buyWithinLimits && (
                    <p className="mt-2 text-[11px] font-medium text-red-500">
                      Montante fora dos limites obrigatórios para {effectiveBuyFiat}: {buyLimits.label}.
                    </p>
                  )}
                </div>

                {/* Swap indicator */}
                <div className="flex justify-center -my-1.5 relative z-10">
                  <div className="w-9 h-9 rounded-full bg-[#0A192F] dark:bg-emerald-600 text-white border-4 border-white dark:border-[#0A192F] flex items-center justify-center shadow-sm">
                    <ArrowDownUp className="w-4 h-4" />
                  </div>
                </div>

                {/* Você recebe */}
                <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#07111F] p-4 sm:p-5">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-2">
                    <span className="font-semibold uppercase tracking-wide">Você recebe (estimado)</span>
                    <span className="font-mono">
                      1 {buyCryptoCode} ≈ {buyUnitPrice.toLocaleString('pt-PT', { maximumFractionDigits: 4 })} {effectiveBuyFiat}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <input
                      type="number"
                      step="any"
                      value={buyReceiveEstimate > 0 ? String(buyReceiveEstimate) : ''}
                      onChange={(e) => handleBuyReceiveChange(e.target.value)}
                      placeholder="0.00"
                      className="flex-1 min-w-0 bg-transparent font-mono text-2xl sm:text-3xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => openPicker('buy_receive', 'crypto')}
                      className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-700 hover:border-emerald-500 transition shrink-0"
                    >
                      <CryptoLogo code={buyCryptoCode} size={22} />
                      <span className="font-mono text-sm font-bold text-[#0A192F] dark:text-white">
                        {buyCryptoCode}
                      </span>
                      <ChevronDown className="w-4 h-4 text-slate-400" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Payment Methods */}
              <div className="space-y-2.5 pt-1">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Método de pagamento
                </p>
                {renderPaymentCards(buyMethod, setBuyMethod, buyBankSub, setBuyBankSub)}
              </div>

              {buyIsCard && (
                <CardPaymentForm
                  expectedBrand={buyMethod === 'mastercard' ? 'mastercard' : 'visa'}
                  onValidityChange={handleCardValidity}
                  clearSignal={cardClearSignal}
                />
              )}

              {buyIsBank &&
                renderBankInstructions(
                  buyMethod === 'sepa' || buyBankSub === 'sepa',
                  buyProofNote,
                  setBuyProofNote,
                )}

              <button
                type="button"
                disabled={!canContinueBuy}
                onClick={() => setShowConfirmModal('buy')}
                className="w-full py-3.5 rounded-xl bg-[#0A192F] dark:bg-emerald-600 text-white text-sm font-semibold hover:opacity-90 transition disabled:opacity-45"
              >
                Continuar ({formatFiat(buyBreakdown.totalToPay, effectiveBuyFiat)})
              </button>
            </div>
          </div>

          {/* Summary Sidebar */}
          <div className="lg:col-span-5 space-y-5">
            <div className="rounded-2xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6 space-y-4">
              <h2 className="font-display text-base font-semibold text-[#0A192F] dark:text-white">
                Resumo da compra
              </h2>
              <div className="space-y-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-slate-500">Valor da compra</span>
                  <span className="font-mono tabular-nums font-medium">
                    {formatFiat(buyBreakdown.purchaseAmount, effectiveBuyFiat)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Taxa de serviço ({buyBreakdown.feePct}%)</span>
                  <span className="font-mono tabular-nums text-amber-700 dark:text-amber-400">
                    + {formatFiat(buyBreakdown.feeAmount, effectiveBuyFiat)}
                  </span>
                </div>
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex justify-between font-bold text-[#0A192F] dark:text-white">
                  <span>Total a pagar</span>
                  <span className="font-mono tabular-nums">
                    {formatFiat(buyBreakdown.totalToPay, effectiveBuyFiat)}
                  </span>
                </div>
                <div className="flex justify-between text-emerald-700 dark:text-emerald-400 font-semibold">
                  <span>Estimado a receber</span>
                  <span className="font-mono tabular-nums">
                    {formatCrypto(buyReceiveEstimate, buyCryptoCode)}
                  </span>
                </div>
              </div>

              <div className="rounded-xl bg-slate-50 dark:bg-[#07111F] p-3.5 text-[11px] text-slate-600 dark:text-slate-400 space-y-1.5">
                <p className="font-semibold text-[#0A192F] dark:text-white flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                  Limites e segurança
                </p>
                <p>· EUR: 8 € – 15.000 € · USD: 8 USD – 15.000 USD</p>
                <p>· AOA: 8.000 Kz – 15.000.000 Kz</p>
                <p>· Taxa única fixa de {feePct}% nas compras (não aplicada às vendas).</p>
                <p>· A ordem fica pendente até confirmação real do prestador de pagamento.</p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: DEPÓSITO CRIPTO (ON-CHAIN) */}
      {tab === 'crypto' && (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 space-y-5">
            <div className="rounded-2xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-display text-lg font-bold text-[#0A192F] dark:text-white">
                  Depositar criptomoedas (On-chain)
                </h2>
                <button
                  type="button"
                  onClick={() => openPicker('crypto_asset', 'crypto')}
                  className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:border-emerald-500 transition"
                >
                  <CryptoLogo code={cryptoAsset} size={18} />
                  <span>{cryptoAsset}</span>
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {RECEIVE_CRYPTOS.map((c) => (
                  <button
                    key={c.code}
                    type="button"
                    onClick={() => {
                      setCryptoAsset(c.code);
                      const compat = compatibleNetworksFor(c.code);
                      if (compat.length > 0 && !compat.some((n) => n.code === cryptoNetCode)) {
                        setCryptoNetCode(compat[0].code);
                      }
                    }}
                    className={`flex items-center gap-2.5 p-3 rounded-xl border text-left transition ${
                      cryptoAsset === c.code
                        ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/30 dark:border-emerald-500'
                        : 'border-slate-200 dark:border-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <CryptoLogo code={c.code} size={22} />
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-bold text-[#0A192F] dark:text-white">{c.code}</p>
                      <p className="text-[10px] text-slate-500 truncate">{c.name}</p>
                    </div>
                  </button>
                ))}
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                  Rede blockchain compatível com {cryptoAsset}
                </label>
                <div className="flex flex-wrap gap-2">
                  {compatibleNetworks.map((n) => (
                    <button
                      key={n.code}
                      type="button"
                      onClick={() => setCryptoNetCode(n.code)}
                      className={`px-3.5 py-2 rounded-lg text-xs font-semibold border transition ${
                        activeNetInfo?.code === n.code
                          ? 'bg-[#0A192F] text-white border-[#0A192F] dark:bg-emerald-600 dark:border-emerald-600'
                          : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {n.code} · {n.name}
                    </button>
                  ))}
                </div>
              </div>

              {/* Environment Warning Banner */}
              <div className={`rounded-xl border p-3.5 text-xs flex items-center justify-between gap-3 ${
                environment === 'demo'
                  ? 'bg-sky-50 dark:bg-sky-950/30 border-sky-200 dark:border-sky-800 text-sky-900 dark:text-sky-200'
                  : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
              }`}>
                <span className="font-semibold">
                  {environment === 'demo'
                    ? 'Ambiente de Testes (Sandbox) — fundos de teste nunca se misturam com saldos reais.'
                    : 'Ambiente de Produção — endereços apenas via fornecedor de custódia real (BitGo / Fireblocks).'}
                </span>
              </div>

              {/* Live Spot Quote & Real BitGo Custody Wallet Balance */}
              {activeNetInfo && (() => {
                const netKey = activeNetInfo.code as CustodyNetworkKey;
                const walletSummary = custodyBalances?.[netKey];
                const spotUsd = liveRates?.cryptoUsd?.[cryptoAsset] ?? null;
                const isNativeAsset =
                  cryptoAsset === 'BTC' ||
                  cryptoAsset === 'ETH' ||
                  cryptoAsset === 'BNB' ||
                  cryptoAsset === 'SOL' ||
                  cryptoAsset === 'TRX';
                const isTokenAsset = cryptoAsset === 'USDT' || cryptoAsset === 'USDC';
                const isBep20UsdtTestnet =
                  environment !== 'production' && cryptoAsset === 'USDT' && activeNetInfo.code === 'BEP20';
                const displayRawBal = walletSummary
                  ? isNativeAsset
                    ? walletSummary.confirmedBalanceString
                    : isTokenAsset && walletSummary.tokenCoin?.toLowerCase().includes(cryptoAsset.toLowerCase())
                    ? walletSummary.tokenBalanceString
                    : null
                  : null;
                const displayBalText =
                  displayRawBal !== null && displayRawBal !== undefined
                    ? `${formatAtomicBalance(displayRawBal, getAtomicDecimals(cryptoAsset, activeNetInfo.code), isNativeAsset ? 6 : 2)} ${cryptoAsset}`
                    : isBep20UsdtTestnet
                    ? 'Indisponível em Testnet (bsc:usdt na Mainnet)'
                    : walletSummary?.walletId
                    ? `${formatAtomicBalance(walletSummary.confirmedBalanceString, getAtomicDecimals(activeNetInfo.code === 'BTC' ? 'BTC' : activeNetInfo.code === 'ERC20' ? 'ETH' : activeNetInfo.code === 'BEP20' ? 'BNB' : activeNetInfo.code === 'SPL' ? 'SOL' : 'TRX', activeNetInfo.code), 6)} ${walletSummary.coin.toUpperCase()}`
                    : '—';

                return (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A192F] p-3.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-4">
                        <div>
                          <span className="text-[10px] uppercase tracking-wider text-slate-500 block">Cotação ao vivo</span>
                          <span className="font-mono font-bold text-[#0A192F] dark:text-white">
                            {spotUsd !== null
                              ? `$${spotUsd.toLocaleString('en-US', { minimumFractionDigits: spotUsd < 10 ? 4 : 2, maximumFractionDigits: spotUsd < 10 ? 4 : 2 })} USD`
                              : 'A carregar...'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] uppercase tracking-wider text-slate-500 block">
                            Saldo real custódia ({activeNetInfo.code})
                          </span>
                          <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                            {custodyBalLoading && !walletSummary ? 'A consultar BitGo...' : displayBalText}
                          </span>
                        </div>
                        {walletSummary?.walletId && (
                          <div>
                            <span className="text-[10px] uppercase tracking-wider text-slate-500 block">Estado da carteira</span>
                            <span className={`font-semibold ${walletSummary.pendingChainInitialization ? 'text-amber-600' : 'text-emerald-600 dark:text-emerald-400'}`}>
                              {walletSummary.pendingChainInitialization ? 'Em inicialização' : 'Ativa (BitGo)'}
                            </span>
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => void loadCryptoLiveData()}
                        disabled={custodyBalLoading}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-300 hover:border-emerald-500 transition disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3 h-3 ${custodyBalLoading ? 'animate-spin' : ''}`} />
                        Atualizar
                      </button>
                    </div>
                    {isBep20UsdtTestnet && (
                      <p className="text-[11px] text-amber-700 dark:text-amber-300">
                        Na BitGo Testnet, a carteira <strong>tbsc</strong> suporta BNB nativo; o token <strong>bsc:usdt</strong> será ativado na Mainnet. Para testar USDT agora, use <strong>TRC20</strong>, <strong>ERC20 (hteth:tusdt)</strong> ou <strong>SPL</strong>.
                      </p>
                    )}
                    {custodyBalError && (
                      <p className="text-[11px] text-red-600 dark:text-red-400">{custodyBalError}</p>
                    )}
                  </div>
                );
              })()}

              {/* QR Code & Real Custody / Admin-Configured Address */}
              {activeNetInfo && (() => {
                const envKey = environment === 'production' ? 'production' : 'sandbox';
                const personalAddr = depositAddresses.find(
                  (d) => d.asset === cryptoAsset && d.networkCode === activeNetInfo.code && d.environment === envKey && d.status === 'active',
                );
                const resolvedAddr = personalAddr?.address || (activeNetInfo.isConfigured ? activeNetInfo.address : '');
                const resolvedMemo = personalAddr?.memoTag || activeNetInfo.memoTag || '';

                return (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07111F] p-5 space-y-3">
                    {resolvedAddr ? (
                      <div className="flex flex-col sm:flex-row items-center gap-5">
                        <div className="p-3 bg-white rounded-xl border border-slate-200 shrink-0">
                          <QRCodeSVG value={resolvedAddr} size={140} level="M" />
                        </div>
                        <div className="space-y-2.5 min-w-0 flex-1 text-center sm:text-left">
                          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                            <span className="font-semibold text-xs text-emerald-700 dark:text-emerald-400">
                              {cryptoAsset} · {activeNetInfo.name} ({activeNetInfo.code})
                            </span>
                            {personalAddr && (
                              <span className="px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold uppercase">
                                Custódia {personalAddr.provider}
                              </span>
                            )}
                          </div>
                          <p className="font-mono text-xs break-all text-[#0A192F] dark:text-white bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-700 rounded-lg p-2.5">
                            {resolvedAddr}
                          </p>
                          {resolvedMemo && (
                            <div className="flex items-center justify-between gap-2 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-lg px-3 py-1.5 text-xs">
                              <span className="text-amber-800 dark:text-amber-300">
                                Memo / Destination Tag: <strong className="font-mono">{resolvedMemo}</strong>
                              </span>
                              <button
                                type="button"
                                onClick={() => copyText(resolvedMemo, 'Memo/Tag')}
                                className="font-semibold text-amber-900 dark:text-amber-200 hover:underline"
                              >
                                Copiar
                              </button>
                            </div>
                          )}
                          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-4 text-[11px] text-slate-500">
                            <span>Depósito mín.: <strong className="font-mono text-[#0A192F] dark:text-white">{activeNetInfo.minDeposit} {cryptoAsset}</strong></span>
                            <span>Confirmações: <strong className="font-mono text-[#0A192F] dark:text-white">{activeNetInfo.confirmationsRequired}</strong></span>
                          </div>
                          <button
                            type="button"
                            onClick={() => copyText(resolvedAddr, 'Endereço de depósito')}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-500 transition"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            Copiar endereço
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-3 text-xs text-amber-800 dark:text-amber-300">
                        <p className="font-semibold text-sm flex items-center gap-2">
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                          {cryptoAsset} ({activeNetInfo.code}) — Não configurado
                        </p>
                        <p className="leading-relaxed">
                          A MONEY PAY nunca inventa endereços blockchain fictícios. Solicita um endereço individual real ao fornecedor de custódia (<strong>BitGo / Fireblocks</strong>) ou aguarda configuração em <strong>Painel Master → Gestão de Carteiras Blockchain</strong>.
                        </p>
                        <button
                          type="button"
                          disabled={custodyAddrLoading}
                          onClick={async () => {
                            setCustodyAddrLoading(true);
                            setCustodyAddrError(null);
                            try {
                              const res = await requestCustomerDepositAddress(cryptoAsset, activeNetInfo.code);
                              if (!res.ok) setCustodyAddrError(res.error || 'Custódia não configurada.');
                            } finally {
                              setCustodyAddrLoading(false);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0A192F] dark:bg-emerald-600 text-white font-semibold disabled:opacity-50"
                        >
                          <QrCode className="w-3.5 h-3.5" />
                          {custodyAddrLoading ? 'A solicitar à custódia...' : 'Solicitar endereço real à custódia'}
                        </button>
                        {custodyAddrError && (
                          <p className="rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 p-2.5 text-red-700 dark:text-red-300">
                            {custodyAddrError}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}

              <div className="rounded-xl bg-red-50/70 dark:bg-red-950/20 border border-red-200 dark:border-red-900/60 p-4 text-xs text-red-800 dark:text-red-300 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <p>{activeNetInfo?.instructions}</p>
              </div>

              <form onSubmit={(e) => void handleRegisterCryptoDeposit(e)} className="grid sm:grid-cols-3 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Montante enviado ({cryptoAsset})
                  </label>
                  <input
                    required
                    type="number"
                    min="0.0001"
                    step="any"
                    value={cryptoExpectedInput}
                    onChange={(e) => setCryptoExpectedInput(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    TXID / hash da transação (opcional)
                  </label>
                  <input
                    type="text"
                    value={cryptoNote}
                    onChange={(e) => setCryptoNote(e.target.value)}
                    placeholder="Cola o hash da transação após enviar..."
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-xs"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="sm:col-span-3 py-3 rounded-xl bg-[#0A192F] dark:bg-emerald-600 text-white text-sm font-semibold hover:opacity-90 transition disabled:opacity-50"
                >
                  Registar depósito {cryptoAsset} ({activeNetInfo?.code}) para verificação
                </button>
              </form>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="rounded-2xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6">
              <h3 className="font-display text-base font-semibold text-[#0A192F] dark:text-white mb-4">
                Últimos depósitos cripto
              </h3>
              {cryptoDepositsHistory.length === 0 ? (
                <p className="text-xs text-slate-500">Ainda não existem depósitos cripto registados.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {cryptoDepositsHistory.map((tx) => (
                    <div key={tx.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold text-[#0A192F] dark:text-white">
                          {tx.amountFrom} {tx.fromCurrency} · {tx.networkCode || tx.method}
                        </p>
                        <p className="text-slate-500 font-mono truncate">{tx.reference}</p>
                        <p className="text-[11px] text-slate-400">{formatDateTime(tx.createdAt)}</p>
                      </div>
                      <span className="font-semibold text-amber-700 dark:text-amber-400 shrink-0">
                        {statusLabelPt(tx.status)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: DEPOSITAR MOEDA (FIAT) */}
      {tab === 'fiat' && (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 space-y-5">
            <div className="rounded-2xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-5">
              <div className="space-y-2.5">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  1. Método de pagamento
                </p>
                {renderPaymentCards(fiatMethod, setFiatMethod, fiatBankSub, setFiatBankSub)}
              </div>

              <div className="space-y-2">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  2. Moeda a depositar e valor
                </p>
                <div className="flex items-center gap-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#07111F] p-4">
                  <input
                    required
                    type="number"
                    step="any"
                    min={fiatLimits.min}
                    max={fiatLimits.max}
                    value={fiatAmountInput}
                    onChange={(e) => setFiatAmountInput(e.target.value)}
                    className="flex-1 min-w-0 bg-transparent font-mono text-2xl font-bold tabular-nums text-[#0A192F] dark:text-white focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={fiatIsSepa}
                    onClick={() => openPicker('fiat_currency', activeFiatIsCrypto ? 'crypto' : 'fiat')}
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-700 hover:border-emerald-500 transition shrink-0 disabled:opacity-60"
                  >
                    {activeFiatIsCrypto ? (
                      <CryptoLogo code={activeFiatCurr as CryptoCode} size={20} />
                    ) : (
                      <span className="text-lg">{findCurrency(activeFiatCurr).flag}</span>
                    )}
                    <span className="font-mono text-sm font-bold text-[#0A192F] dark:text-white">
                      {activeFiatCurr}
                    </span>
                    <ChevronDown className="w-4 h-4 text-slate-400" />
                  </button>
                </div>
                <p className={`text-[11px] font-medium ${fiatAmount > 0 && !fiatWithinLimits ? 'text-red-500' : 'text-slate-500'}`}>
                  Limites obrigatórios para {activeFiatCurr}: {fiatLimits.label}
                </p>
              </div>

              {fiatIsCard && (
                <CardPaymentForm
                  expectedBrand={fiatMethod === 'mastercard' ? 'mastercard' : 'visa'}
                  onValidityChange={handleCardValidity}
                  clearSignal={cardClearSignal}
                />
              )}

              {fiatIsBank && renderBankInstructions(fiatIsSepa, fiatProofNote, setFiatProofNote)}

              <button
                type="button"
                disabled={!canContinueFiat}
                onClick={() => setShowConfirmModal('fiat')}
                className="w-full py-3.5 rounded-xl bg-[#0A192F] dark:bg-emerald-600 text-white text-sm font-semibold hover:opacity-90 transition disabled:opacity-45"
              >
                Continuar ({formatTargetAmount(fiatBreakdown.totalToPay, activeFiatCurr)})
              </button>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="rounded-2xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6 space-y-4">
              <h2 className="font-display text-base font-semibold text-[#0A192F] dark:text-white">
                Resumo antes da confirmação
              </h2>
              <div className="space-y-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-slate-500">Valor do depósito</span>
                  <span className="font-mono tabular-nums font-medium">
                    {formatTargetAmount(fiatBreakdown.purchaseAmount, activeFiatCurr)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Taxa de serviço ({fiatBreakdown.feePct}%)</span>
                  <span className="font-mono tabular-nums text-amber-700 dark:text-amber-400">
                    + {formatTargetAmount(fiatBreakdown.feeAmount, activeFiatCurr)}
                  </span>
                </div>
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex justify-between font-bold text-[#0A192F] dark:text-white">
                  <span>Total a pagar</span>
                  <span className="font-mono tabular-nums">
                    {formatTargetAmount(fiatBreakdown.totalToPay, activeFiatCurr)}
                  </span>
                </div>
                <div className="flex justify-between text-emerald-700 dark:text-emerald-400 font-semibold">
                  <span>Creditado na carteira</span>
                  <span className="font-mono tabular-nums">
                    {formatTargetAmount(fiatBreakdown.finalCredited, activeFiatCurr)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CURRENCY PICKER MODAL (CRIPTO & FIAT TABS) */}
      {pickerTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setPickerTarget(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden flex flex-col max-h-[82vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-[#0A192F] dark:text-white">
                Selecionar moeda
              </h3>
              <button
                type="button"
                onClick={() => setPickerTarget(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3 border-b border-slate-100 dark:border-slate-800">
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#07111F]">
                <button
                  type="button"
                  onClick={() => setPickerTab('crypto')}
                  className={`py-2 rounded-lg text-xs font-bold transition ${
                    pickerTab === 'crypto'
                      ? 'bg-white dark:bg-emerald-600 text-[#0A192F] dark:text-white shadow-xs'
                      : 'text-slate-500'
                  }`}
                >
                  CRIPTO ({RECEIVE_CRYPTOS.length})
                </button>
                <button
                  type="button"
                  onClick={() => setPickerTab('fiat')}
                  className={`py-2 rounded-lg text-xs font-bold transition ${
                    pickerTab === 'fiat'
                      ? 'bg-white dark:bg-emerald-600 text-[#0A192F] dark:text-white shadow-xs'
                      : 'text-slate-500'
                  }`}
                >
                  FIAT ({orderedFiats.length})
                </button>
              </div>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  autoFocus
                  value={pickerSearch}
                  onChange={(e) => setPickerSearch(e.target.value)}
                  placeholder="Pesquisar código, nome ou país..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>

            <div className="overflow-y-auto p-2 flex-1 divide-y divide-slate-100 dark:divide-slate-800/60">
              {pickerTab === 'crypto' ? (
                filteredModalCryptos.map((c) => (
                  <button
                    key={c.code}
                    type="button"
                    onClick={() => handleSelectCryptoFromPicker(c.code)}
                    className="w-full px-3 py-3 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 rounded-xl text-left transition"
                  >
                    <div className="flex items-center gap-3">
                      <CryptoLogo code={c.code} size={28} />
                      <div>
                        <p className="font-mono text-sm font-bold text-[#0A192F] dark:text-white">{c.code}</p>
                        <p className="text-xs text-slate-500">{c.name}</p>
                      </div>
                    </div>
                    <span className="text-[11px] text-slate-400">{c.tagline}</span>
                  </button>
                ))
              ) : (
                filteredModalFiats.map((f) => (
                  <button
                    key={f.code}
                    type="button"
                    onClick={() => handleSelectFiatFromPicker(f.code)}
                    className="w-full px-3 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 rounded-xl text-left transition"
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-xl" aria-hidden="true">{f.flag}</span>
                      <div>
                        <p className="font-mono text-sm font-bold text-[#0A192F] dark:text-white">{f.code}</p>
                        <p className="text-xs text-slate-500">{f.name}</p>
                      </div>
                    </div>
                    <span className="text-[11px] text-slate-400 truncate max-w-[110px]">{f.regions}</span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* CONFIRMATION SUMMARY MODAL */}
      {showConfirmModal && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setShowConfirmModal(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-700 p-6 shadow-2xl space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-[#0A192F] dark:text-white">
                Confirmar pedido
              </h3>
              <button type="button" onClick={() => setShowConfirmModal(null)} className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>

            {showConfirmModal === 'buy' ? (
              <div className="space-y-3 text-sm">
                <div className="flex justify-between"><span className="text-slate-500">Valor da compra</span><span className="font-mono font-semibold">{formatFiat(buyBreakdown.purchaseAmount, effectiveBuyFiat)}</span></div>
                <div className="flex justify-between"><span className="text-slate-500">Taxa de serviço ({buyBreakdown.feePct}%)</span><span className="font-mono text-amber-600">+ {formatFiat(buyBreakdown.feeAmount, effectiveBuyFiat)}</span></div>
                <div className="flex justify-between pt-2 border-t border-slate-200 dark:border-slate-800 font-bold"><span>Total a pagar</span><span className="font-mono">{formatFiat(buyBreakdown.totalToPay, effectiveBuyFiat)}</span></div>
                <div className="flex justify-between text-emerald-700 dark:text-emerald-400 font-semibold"><span>Estimado a receber</span><span className="font-mono">{formatCrypto(buyReceiveEstimate, buyCryptoCode)}</span></div>
                <div className="flex justify-between text-xs text-slate-500"><span>Método</span><span className="uppercase font-semibold">{buyMethod}{cardMeta?.last4 ? ` •••• ${cardMeta.last4}` : ''}</span></div>
              </div>
            ) : (
              <div className="space-y-3 text-sm">
                <div className="flex justify-between"><span className="text-slate-500">Valor do depósito</span><span className="font-mono font-semibold">{formatTargetAmount(fiatBreakdown.purchaseAmount, activeFiatCurr)}</span></div>
                <div className="flex justify-between"><span className="text-slate-500">Taxa de serviço ({fiatBreakdown.feePct}%)</span><span className="font-mono text-amber-600">+ {formatTargetAmount(fiatBreakdown.feeAmount, activeFiatCurr)}</span></div>
                <div className="flex justify-between pt-2 border-t border-slate-200 dark:border-slate-800 font-bold"><span>Total a pagar</span><span className="font-mono">{formatTargetAmount(fiatBreakdown.totalToPay, activeFiatCurr)}</span></div>
                <div className="flex justify-between text-emerald-700 dark:text-emerald-400 font-semibold"><span>Creditado na carteira</span><span className="font-mono">{formatTargetAmount(fiatBreakdown.finalCredited, activeFiatCurr)}</span></div>
                <div className="flex justify-between text-xs text-slate-500"><span>Método</span><span className="uppercase font-semibold">{fiatIsSepa ? 'SEPA' : fiatMethod}{cardMeta?.last4 ? ` •••• ${cardMeta.last4}` : ''}</span></div>
              </div>
            )}

            <p className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl p-3 leading-relaxed">
              Esta operação ficará registada como <strong>Pendente</strong>. Nenhum saldo é creditado automaticamente antes da confirmação real pelo gateway ou equipa financeira.
            </p>

            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => setShowConfirmModal(null)}
                className="flex-1 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
              >
                Voltar
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void (showConfirmModal === 'buy' ? handleConfirmBuyOrder() : handleConfirmFiatDeposit())}
                className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold disabled:opacity-50"
              >
                {busy ? 'A registar...' : 'Confirmar pedido'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
