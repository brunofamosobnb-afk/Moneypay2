import React, { useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  AlertTriangle,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  Image as ImageIcon,
  QrCode,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import {
  CryptoCode,
  CryptoDepositNetwork,
  TransactionRecord,
} from '../../types';
import { CryptoLogo } from '../AssetLogos';
import {
  downloadTransactionReceipt,
  formatDateTime,
  formatFiat,
  statusLabelPt,
} from '../../lib/format';

type DepositPrimaryTab = 'card' | 'bank' | 'crypto';
type BankRegion = 'angola' | 'europe';
type CardCurrency = 'USD' | 'EUR';
type CardProviderMethod = 'visa' | 'mastercard' | 'paypal';

const NETWORK_OPTIONS: {
  id: CryptoDepositNetwork;
  label: string;
  subtitle: string;
  minUsdt: number;
  confirmations: number;
}[] = [
  {
    id: 'TRC20',
    label: 'TRC20 (Tron)',
    subtitle: 'Taxas baixas · Confirmação rápida',
    minUsdt: 10,
    confirmations: 20,
  },
  {
    id: 'BEP20',
    label: 'BEP20 (BNB Smart Chain)',
    subtitle: 'BSC · Baixo custo de rede',
    minUsdt: 10,
    confirmations: 15,
  },
  {
    id: 'ERC20',
    label: 'ERC20 (Ethereum)',
    subtitle: 'Rede principal Ethereum',
    minUsdt: 25,
    confirmations: 12,
  },
  {
    id: 'Solana',
    label: 'Solana',
    subtitle: 'SPL Token · Liquidação instantânea',
    minUsdt: 10,
    confirmations: 32,
  },
];

const CRYPTO_ASSETS: CryptoCode[] = ['USDT', 'USDC', 'BTC', 'ETH'];

function getSafeExternalUrl(raw?: string): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export const DepositView: React.FC = () => {
  const {
    platformWallets,
    transactions,
    exchangeConfig,
    createDeposit,
    registerCryptoDepositIntent,
    uploadReceiptToCloudinary,
    pushToast,
  } = useApp();

  const [tab, setTab] = useState<DepositPrimaryTab>('card');
  const [busy, setBusy] = useState(false);
  const [lastTx, setLastTx] = useState<TransactionRecord | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // --- Tab 1: Card / Visa / Mastercard / PayPal (External Checkout) ---
  const [cardCurrency, setCardCurrency] = useState<CardCurrency>('EUR');
  const [cardMethod, setCardMethod] = useState<CardProviderMethod>('visa');
  const [cardAmount, setCardAmount] = useState('50');
  const [payerIdentifier, setPayerIdentifier] = useState('');
  const [cardReceiptFile, setCardReceiptFile] = useState<File | null>(null);
  const [cardReceiptPreview, setCardReceiptPreview] = useState('');

  // --- Tab 2: Bank Transfer (Angola AOA & Europe SEPA / Malta EUR) ---
  const [bankRegion, setBankRegion] = useState<BankRegion>('angola');
  const [fiatAmount, setFiatAmount] = useState('25000');
  const [fiatProofNote, setFiatProofNote] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<string>('');
  const [uploadingReceipt, setUploadingReceipt] = useState(false);

  // --- Tab 3: Crypto Multi-Network ---
  const [cryptoAsset, setCryptoAsset] = useState<CryptoCode>('USDT');
  const [selectedNetwork, setSelectedNetwork] = useState<CryptoDepositNetwork | null>(null);
  const [cryptoAmount, setCryptoAmount] = useState('50');
  const [cryptoTxidNote, setCryptoTxidNote] = useState('');

  const handleCopy = (value: string, key: string, label: string) => {
    if (!value) return;
    void navigator.clipboard?.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
    pushToast({ type: 'success', title: `${label} copiado.` });
  };

  // Safe external checkout URL from platformSettings/wallets
  const safeCheckoutUrl = getSafeExternalUrl(platformWallets.visaCheckoutUrl);
  const visaInstructions = (platformWallets.visaInstructions || '').trim();

  // Angola coordinates (ONLY fields explicitly filled by Admin in platformSettings/wallets)
  const aoHolder = (platformWallets.aoAccountHolder ?? platformWallets.accountHolderAoa ?? '').trim();
  const aoIban = (platformWallets.aoIban ?? platformWallets.ibanAoa ?? '').trim();
  const aoBankName = (platformWallets.bankNameAoa || '').trim();
  const aoMcx = (platformWallets.aoMulticaixaExpress ?? platformWallets.multicaixaExpress ?? '').trim();
  const hasAnyAngolaDetail = Boolean(aoHolder || aoIban || aoBankName || aoMcx);

  // Europe SEPA / Malta coordinates (ONLY fields explicitly filled by Admin in platformSettings/wallets)
  const euHolder = (platformWallets.euAccountHolder ?? platformWallets.accountHolderEur ?? '').trim();
  const euIban = (platformWallets.euIban ?? platformWallets.ibanEur ?? '').trim();
  const euBic = (platformWallets.euBicSwift ?? platformWallets.bicEur ?? '').trim();
  const euBankName = (platformWallets.euBankName ?? platformWallets.bankNameEur ?? '').trim();
  const hasAnyEuropeDetail = Boolean(euHolder || euIban || euBic || euBankName);

  // Crypto address for selected network from platformSettings/wallets
  const getCryptoAddressForNet = (net: CryptoDepositNetwork): string => {
    if (net === 'TRC20') return (platformWallets.trc20Address ?? platformWallets.cryptoAddresses?.TRC20 ?? '').trim();
    if (net === 'BEP20') return (platformWallets.bep20Address ?? platformWallets.cryptoAddresses?.BEP20 ?? '').trim();
    if (net === 'ERC20') return (platformWallets.erc20Address ?? platformWallets.cryptoAddresses?.ERC20 ?? '').trim();
    return (platformWallets.solanaAddress ?? platformWallets.cryptoAddresses?.Solana ?? '').trim();
  };

  const activeNetworkAddress = selectedNetwork ? getCryptoAddressForNet(selectedNetwork) : '';
  const activeNetworkMeta = NETWORK_OPTIONS.find((n) => n.id === selectedNetwork) || null;

  const recentDeposits = useMemo(
    () =>
      transactions
        .filter((t) => t.type === 'deposit' || t.method.startsWith('crypto_'))
        .slice(0, 8),
    [transactions],
  );

  const handleImagePick = (
    e: React.ChangeEvent<HTMLInputElement>,
    setFile: (f: File | null) => void,
    setPreview: (s: string) => void,
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      pushToast({ type: 'error', title: 'Selecione uma imagem válida (JPG, PNG ou WEBP).' });
      return;
    }
    setFile(file);
    setPreview(URL.createObjectURL(file));
  };

  // Submit Tab 1: External Card / PayPal Receipt
  const handleCardDepositSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericAmt = Math.max(0, Number(cardAmount.replace(/,/g, '.')) || 0);
    if (numericAmt <= 0) {
      pushToast({ type: 'error', title: 'Introduza um valor válido para depósito.' });
      return;
    }
    if (!payerIdentifier.trim()) {
      pushToast({
        type: 'warning',
        title: 'Identificação necessária',
        description: 'Indique o ID da transação ou e-mail do pagador.',
      });
      return;
    }
    if (!cardReceiptFile) {
      pushToast({
        type: 'warning',
        title: 'Comprovativo obrigatório',
        description: 'Anexe a imagem do recibo de pagamento antes de enviar.',
      });
      return;
    }

    setBusy(true);
    setUploadingReceipt(true);
    try {
      const proofUrl = await uploadReceiptToCloudinary(
        cardReceiptFile,
        `Comprovativo ${cardMethod.toUpperCase()} ${cardCurrency}`,
      );
      setUploadingReceipt(false);

      const label = cardMethod === 'paypal' ? 'PayPal' : cardMethod === 'mastercard' ? 'Mastercard' : 'Visa';
      const tx = await createDeposit({
        method: cardMethod,
        currency: cardCurrency,
        amount: numericAmt,
        proofNote: `${label} Checkout · Pagador/ID: ${payerIdentifier.trim()}`.slice(0, 300),
        proofUrl,
      });

      if (tx) {
        setLastTx(tx);
        setPayerIdentifier('');
        setCardReceiptFile(null);
        setCardReceiptPreview('');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao enviar o comprovativo.';
      pushToast({ type: 'error', title: 'Erro no depósito por cartão', description: msg });
    } finally {
      setUploadingReceipt(false);
      setBusy(false);
    }
  };

  // Submit Tab 2: Bank Transfer Receipt (Angola AOA or Europe EUR)
  const handleBankDepositSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericAmt = Math.max(0, Number(fiatAmount.replace(/,/g, '.')) || 0);
    if (numericAmt <= 0) {
      pushToast({ type: 'error', title: 'Introduza um valor válido para depósito.' });
      return;
    }
    if (!receiptFile) {
      pushToast({
        type: 'warning',
        title: 'Comprovativo obrigatório',
        description: 'Anexe a imagem do comprovativo de transferência antes de enviar.',
      });
      return;
    }

    const currency = bankRegion === 'europe' ? 'EUR' : 'AOA';
    setBusy(true);
    setUploadingReceipt(true);
    try {
      const proofUrl = await uploadReceiptToCloudinary(
        receiptFile,
        `Comprovativo ${currency}`,
      );
      setUploadingReceipt(false);

      const refDetail =
        bankRegion === 'europe'
          ? `SEPA EUR${euIban ? ` (${euIban})` : ''}`
          : `Angola AOA${aoMcx ? ` MCX ${aoMcx}` : ''}${aoIban ? ` IBAN ${aoIban}` : ''}`;

      const tx = await createDeposit({
        method: bankRegion === 'europe' ? 'sepa' : 'bank_transfer',
        bankSubMethod: bankRegion === 'europe' ? 'sepa' : 'national',
        currency,
        amount: numericAmt,
        proofNote: `${refDetail}${fiatProofNote.trim() ? ` · ${fiatProofNote.trim()}` : ''}`.slice(0, 300),
        proofUrl,
      });

      if (tx) {
        setLastTx(tx);
        setFiatProofNote('');
        setReceiptFile(null);
        setReceiptPreview('');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao enviar o comprovativo.';
      pushToast({ type: 'error', title: 'Erro no depósito bancário', description: msg });
    } finally {
      setUploadingReceipt(false);
      setBusy(false);
    }
  };

  // Submit Tab 3: Crypto Deposit Intent
  const handleRegisterCryptoDeposit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedNetwork) {
      pushToast({ type: 'warning', title: 'Selecione primeiro a rede blockchain.' });
      return;
    }
    const amt = Math.max(0, Number(cryptoAmount.replace(/,/g, '.')) || 0);
    if (amt <= 0) {
      pushToast({ type: 'error', title: 'Introduza um montante válido.' });
      return;
    }
    setBusy(true);
    try {
      const tx = await registerCryptoDepositIntent({
        asset: cryptoAsset,
        networkCode: selectedNetwork === 'Solana' ? 'SPL' : selectedNetwork,
        expectedAmount: amt,
        proofNote: cryptoTxidNote.trim() || `Depósito ${cryptoAsset} (${selectedNetwork})`,
      });
      if (tx) {
        setLastTx(tx);
        setCryptoTxidNote('');
      }
    } finally {
      setBusy(false);
    }
  };

  const feePct = exchangeConfig.feePurchasePct ?? 3;
  const numericCardPreview = Math.max(0, Number(cardAmount.replace(/,/g, '.')) || 0);
  const activeBankCurrency = bankRegion === 'europe' ? 'EUR' : 'AOA';
  const numericFiatPreview = Math.max(0, Number(fiatAmount.replace(/,/g, '.')) || 0);

  return (
    <div className="space-y-6">
      {/* Header + 3 Clear Tabs */}
      <div className="flex flex-col gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#0A192F] dark:text-white">
            Depositar Fundos
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Carregue a sua carteira via Cartão Visa / Mastercard / PayPal, Transferência Bancária (Angola & Europa) ou Cripto Multi-Rede.
          </p>
        </div>

        <div className="flex flex-wrap rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A192F] p-1 gap-1 w-fit max-w-full">
          <button
            type="button"
            onClick={() => {
              setTab('card');
              setLastTx(null);
            }}
            className={`inline-flex items-center gap-2 px-3.5 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition whitespace-nowrap ${
              tab === 'card'
                ? 'bg-[#0A192F] text-white dark:bg-emerald-600'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <CreditCard className="w-4 h-4" />
            <span>Cartão / PayPal</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('bank');
              setLastTx(null);
            }}
            className={`inline-flex items-center gap-2 px-3.5 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition whitespace-nowrap ${
              tab === 'bank'
                ? 'bg-[#0A192F] text-white dark:bg-emerald-600'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Building2 className="w-4 h-4" />
            <span>Transferência Bancária</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('crypto');
              setLastTx(null);
            }}
            className={`inline-flex items-center gap-2 px-3.5 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition whitespace-nowrap ${
              tab === 'crypto'
                ? 'bg-[#0A192F] text-white dark:bg-emerald-600'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <QrCode className="w-4 h-4" />
            <span>Cripto Multi-Rede</span>
          </button>
        </div>
      </div>

      {/* Confirmation Banner */}
      {lastTx && (
        <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/30 p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <div>
              <h2 className="font-display text-base font-bold text-[#0A192F] dark:text-white">
                Pedido registado — {lastTx.reference}
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Estado: <strong>{statusLabelPt(lastTx.status)}</strong> · O saldo será creditado via Ledger assim que o administrador aprovar o pagamento.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => handleCopy(lastTx.reference, 'last_ref', 'Referência')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:underline"
            >
              <Copy className="w-3.5 h-3.5" />
              Copiar ref
            </button>
            <button
              type="button"
              onClick={() => downloadTransactionReceipt(lastTx)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
            >
              <Download className="w-3.5 h-3.5" />
              Recibo
            </button>
          </div>
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 space-y-5">
          {/* ABA 1: CARTÃO VISA / MASTERCARD / PAYPAL (CHECKOUT EXTERNO) */}
          {tab === 'card' && (
            <div className="rounded-2xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-5">
              <div>
                <h2 className="font-display text-base sm:text-lg font-bold text-[#0A192F] dark:text-white">
                  Cartão Visa / Mastercard / PayPal
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Escolha o montante em USD ou EUR, conclua o pagamento no checkout externo oficial e anexe abaixo o comprovativo para aprovação e crédito no Ledger.
                </p>
              </div>

              {/* Currency & Amount */}
              <div className="grid sm:grid-cols-12 gap-3.5">
                <div className="sm:col-span-5">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                    Moeda
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {(['EUR', 'USD'] as const).map((cur) => (
                      <button
                        key={cur}
                        type="button"
                        onClick={() => setCardCurrency(cur)}
                        className={`py-2.5 rounded-xl border font-mono text-xs font-bold transition ${
                          cardCurrency === cur
                            ? 'border-emerald-600 bg-[#0A192F] text-white dark:bg-emerald-600'
                            : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {cur === 'EUR' ? '🇪🇺 EUR' : '🇺🇸 USD'}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="sm:col-span-7">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                    Montante a depositar ({cardCurrency})
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="1"
                    value={cardAmount}
                    onChange={(e) => setCardAmount(e.target.value)}
                    placeholder="50.00"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-base font-bold tabular-nums"
                  />
                </div>
              </div>

              {/* External Checkout CTA or Friendly Activation Notice */}
              {safeCheckoutUrl ? (
                <div className="space-y-3">
                  <a
                    href={safeCheckoutUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-3.5 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold transition flex items-center justify-center gap-2 shadow-sm"
                  >
                    <CreditCard className="w-4 h-4" />
                    <span>Pagar com Cartão Visa / Mastercard / PayPal</span>
                    <ExternalLink className="w-4 h-4 shrink-0" />
                  </a>
                  {visaInstructions && (
                    <div className="rounded-xl bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 p-3.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                      {visaInstructions}
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 p-4 space-y-2.5 text-xs text-amber-900 dark:text-amber-200">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                    <div className="space-y-1">
                      <p className="font-semibold text-sm">
                        Canal de Cartão / PayPal em ativação
                      </p>
                      <p className="leading-relaxed">
                        O link oficial de pagamento externo ainda não foi disponibilizado pela administração. Entretanto, pode depositar com total rapidez através de <strong>Transferência SEPA (EUR)</strong> ou <strong>Cripto Multi-Rede</strong>.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setBankRegion('europe');
                        setTab('bank');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#0A192F] border border-amber-300 dark:border-amber-700 font-semibold text-[#0A192F] dark:text-white hover:border-emerald-500 transition"
                    >
                      Usar Transferência SEPA
                    </button>
                    <button
                      type="button"
                      onClick={() => setTab('crypto')}
                      className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#0A192F] border border-amber-300 dark:border-amber-700 font-semibold text-[#0A192F] dark:text-white hover:border-emerald-500 transition"
                    >
                      Usar Cripto Multi-Rede
                    </button>
                  </div>
                </div>
              )}

              {/* Receipt Submission Form */}
              <form
                onSubmit={(e) => void handleCardDepositSubmit(e)}
                className="pt-5 border-t border-slate-200 dark:border-slate-800 space-y-4"
              >
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Já efetuou o pagamento? Envie o comprovativo para crédito
                </p>

                <div className="grid sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Método utilizado
                    </label>
                    <select
                      value={cardMethod}
                      onChange={(e) => setCardMethod(e.target.value as CardProviderMethod)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] text-sm"
                    >
                      <option value="visa">Cartão Visa</option>
                      <option value="mastercard">Cartão Mastercard</option>
                      <option value="paypal">PayPal</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      ID da transação ou E-mail do pagador *
                    </label>
                    <input
                      type="text"
                      required
                      value={payerIdentifier}
                      onChange={(e) => setPayerIdentifier(e.target.value)}
                      placeholder="Ex.: cliente@email.com ou ID #..."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] text-sm"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-[#0A192F] dark:text-white">
                    Anexar recibo / comprovativo de pagamento *
                  </label>
                  <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] p-4 space-y-3">
                    <input
                      type="file"
                      accept="image/*"
                      required={!cardReceiptFile}
                      onChange={(e) => handleImagePick(e, setCardReceiptFile, setCardReceiptPreview)}
                      className="w-full text-xs text-slate-500 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-emerald-600 file:text-white file:text-xs file:font-semibold hover:file:bg-emerald-500"
                    />
                    {cardReceiptPreview ? (
                      <div className="flex items-center gap-3">
                        <img
                          src={cardReceiptPreview}
                          alt="Pré-visualização do recibo"
                          className="w-20 h-20 object-cover rounded-lg border border-slate-300 dark:border-slate-700"
                        />
                        <div className="text-xs text-slate-600 dark:text-slate-300 min-w-0">
                          <p className="font-semibold truncate">{cardReceiptFile?.name}</p>
                          <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
                            Pronto para envio seguro
                          </p>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        <ImageIcon className="w-4 h-4" />
                        <span>JPG, PNG ou WEBP até 10 MB</span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 text-xs flex flex-wrap items-center justify-between gap-2">
                  <span className="text-slate-500">
                    Taxa de serviço ({feePct}%):{' '}
                    <strong className="font-mono text-amber-600">
                      {formatFiat((numericCardPreview * feePct) / 100, cardCurrency)}
                    </strong>
                  </span>
                  <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                    Crédito líquido ≈ {formatFiat(Math.max(0, numericCardPreview * (1 - feePct / 100)), cardCurrency)}
                  </span>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-3 rounded-xl bg-[#0A192F] dark:bg-emerald-600 hover:opacity-90 text-white text-sm font-semibold transition flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <Upload className="w-4 h-4" />
                  <span>
                    {uploadingReceipt
                      ? 'A enviar comprovativo...'
                      : busy
                      ? 'A registar pedido...'
                      : `Enviar comprovativo e pedir crédito (${cardCurrency})`}
                  </span>
                </button>
              </form>
            </div>
          )}

          {/* ABA 2: TRANSFERÊNCIA BANCÁRIA (ANGOLA AOA & EUROPA SEPA / MALTA) */}
          {tab === 'bank' && (
            <form
              onSubmit={(e) => void handleBankDepositSubmit(e)}
              className="rounded-2xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-5"
            >
              {/* Region Switch: Angola vs Europe */}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setBankRegion('angola');
                    if (Number(fiatAmount) < 1000) setFiatAmount('25000');
                  }}
                  className={`p-3.5 rounded-xl border text-left transition ${
                    bankRegion === 'angola'
                      ? 'border-emerald-600 bg-[#0A192F] text-white dark:bg-emerald-600'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07111F]'
                  }`}
                >
                  <span className="text-sm font-bold block">🇦🇴 Angola (AOA)</span>
                  <span className={`text-[11px] ${bankRegion === 'angola' ? 'text-slate-300 dark:text-white/80' : 'text-slate-500'}`}>
                    Multicaixa Express / IBAN AOA
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBankRegion('europe');
                    if (Number(fiatAmount) > 5000) setFiatAmount('100');
                  }}
                  className={`p-3.5 rounded-xl border text-left transition ${
                    bankRegion === 'europe'
                      ? 'border-emerald-600 bg-[#0A192F] text-white dark:bg-emerald-600'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07111F]'
                  }`}
                >
                  <span className="text-sm font-bold block">🇪🇺 Europa (EUR)</span>
                  <span className={`text-[11px] ${bankRegion === 'europe' ? 'text-slate-300 dark:text-white/80' : 'text-slate-500'}`}>
                    IBAN SEPA / Malta EUR
                  </span>
                </button>
              </div>

              {/* Dynamic Receiving Details (ONLY fields filled by Admin in platformSettings/wallets) */}
              <div className="rounded-xl bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 p-4 space-y-2.5 text-xs">
                <p className="font-semibold text-sm text-[#0A192F] dark:text-white">
                  {bankRegion === 'angola'
                    ? 'Dados bancários — Angola (AOA)'
                    : 'Dados bancários — Europa (SEPA / Malta EUR)'}
                </p>

                {bankRegion === 'angola' ? (
                  hasAnyAngolaDetail ? (
                    <div className="space-y-2.5">
                      {aoBankName && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-500">Banco</span>
                          <span className="font-semibold text-[#0A192F] dark:text-white text-right">{aoBankName}</span>
                        </div>
                      )}
                      {aoHolder && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-500">Titular</span>
                          <button
                            type="button"
                            onClick={() => handleCopy(aoHolder, 'ao_holder', 'Titular')}
                            className="inline-flex items-center gap-1.5 font-semibold text-[#0A192F] dark:text-white hover:text-emerald-600 text-right"
                          >
                            <span>{aoHolder}</span>
                            {copiedKey === 'ao_holder' ? <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" /> : <Copy className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                          </button>
                        </div>
                      )}
                      {aoIban && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-500">IBAN (AOA)</span>
                          <button
                            type="button"
                            onClick={() => handleCopy(aoIban, 'ao_iban', 'IBAN AOA')}
                            className="inline-flex items-center gap-1.5 font-mono font-bold text-emerald-700 dark:text-emerald-400 break-all text-right"
                          >
                            <span>{aoIban}</span>
                            {copiedKey === 'ao_iban' ? <Check className="w-3.5 h-3.5 shrink-0" /> : <Copy className="w-3.5 h-3.5 shrink-0" />}
                          </button>
                        </div>
                      )}
                      {aoMcx && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-500">Multicaixa Express</span>
                          <button
                            type="button"
                            onClick={() => handleCopy(aoMcx, 'ao_mcx', 'Multicaixa Express')}
                            className="inline-flex items-center gap-1.5 font-mono text-sm font-bold text-emerald-700 dark:text-emerald-400"
                          >
                            <span>{aoMcx}</span>
                            {copiedKey === 'ao_mcx' ? <Check className="w-3.5 h-3.5 shrink-0" /> : <Copy className="w-3.5 h-3.5 shrink-0" />}
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="text-amber-700 dark:text-amber-300 leading-relaxed">
                      Dados bancários de Angola em configuração. Contacte o suporte ou utilize outro método de depósito.
                    </p>
                  )
                ) : hasAnyEuropeDetail ? (
                  <div className="space-y-2.5">
                    {euBankName && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500">Banco / País</span>
                        <span className="font-semibold text-[#0A192F] dark:text-white text-right">{euBankName}</span>
                      </div>
                    )}
                    {euHolder && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500">Titular</span>
                        <button
                          type="button"
                          onClick={() => handleCopy(euHolder, 'eu_holder', 'Titular')}
                          className="inline-flex items-center gap-1.5 font-semibold text-[#0A192F] dark:text-white hover:text-emerald-600 text-right"
                        >
                          <span>{euHolder}</span>
                          {copiedKey === 'eu_holder' ? <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" /> : <Copy className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                        </button>
                      </div>
                    )}
                    {euIban && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500">IBAN SEPA (EUR)</span>
                        <button
                          type="button"
                          onClick={() => handleCopy(euIban, 'eu_iban', 'IBAN SEPA')}
                          className="inline-flex items-center gap-1.5 font-mono font-bold text-emerald-700 dark:text-emerald-400 break-all text-right"
                        >
                          <span>{euIban}</span>
                          {copiedKey === 'eu_iban' ? <Check className="w-3.5 h-3.5 shrink-0" /> : <Copy className="w-3.5 h-3.5 shrink-0" />}
                        </button>
                      </div>
                    )}
                    {euBic && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500">BIC / SWIFT</span>
                        <button
                          type="button"
                          onClick={() => handleCopy(euBic, 'eu_bic', 'BIC / SWIFT')}
                          className="inline-flex items-center gap-1.5 font-mono font-semibold text-[#0A192F] dark:text-white"
                        >
                          <span>{euBic}</span>
                          {copiedKey === 'eu_bic' ? <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" /> : <Copy className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-amber-700 dark:text-amber-300 leading-relaxed">
                    Dados bancários Europa (SEPA / Malta) em configuração. Contacte o suporte ou utilize outro método de depósito.
                  </p>
                )}
              </div>

              {/* Amount & Sender Note */}
              <div className="grid sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Valor transferido ({activeBankCurrency})
                  </label>
                  <input
                    required
                    type="number"
                    step="any"
                    min="1"
                    value={fiatAmount}
                    onChange={(e) => setFiatAmount(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-base font-bold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Banco remetente / Referência (opcional)
                  </label>
                  <input
                    type="text"
                    value={fiatProofNote}
                    onChange={(e) => setFiatProofNote(e.target.value)}
                    placeholder={bankRegion === 'angola' ? 'Ex.: BAI, BFA, Atlântico...' : 'Ex.: Revolut, Millennium, Wise...'}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] text-sm"
                  />
                </div>
              </div>

              {/* Cloudinary Receipt Image Upload */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-[#0A192F] dark:text-white">
                  Anexar comprovativo de transferência (imagem) *
                </label>
                <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] p-4 space-y-3">
                  <input
                    type="file"
                    accept="image/*"
                    required={!receiptFile}
                    onChange={(e) => handleImagePick(e, setReceiptFile, setReceiptPreview)}
                    className="w-full text-xs text-slate-500 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-emerald-600 file:text-white file:text-xs file:font-semibold hover:file:bg-emerald-500"
                  />
                  {receiptPreview ? (
                    <div className="flex items-center gap-3">
                      <img
                        src={receiptPreview}
                        alt="Pré-visualização do comprovativo"
                        className="w-20 h-20 object-cover rounded-lg border border-slate-300 dark:border-slate-700"
                      />
                      <div className="text-xs text-slate-600 dark:text-slate-300 min-w-0">
                        <p className="font-semibold truncate">{receiptFile?.name}</p>
                        <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
                          Pronto para envio seguro
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <ImageIcon className="w-4 h-4" />
                      <span>JPG, PNG ou WEBP até 10 MB</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 text-xs flex flex-wrap items-center justify-between gap-2">
                <span className="text-slate-500">
                  Taxa de serviço ({feePct}%):{' '}
                  <strong className="font-mono text-amber-600">
                    {formatFiat((numericFiatPreview * feePct) / 100, activeBankCurrency)}
                  </strong>
                </span>
                <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                  Crédito líquido ≈ {formatFiat(Math.max(0, numericFiatPreview * (1 - feePct / 100)), activeBankCurrency)}
                </span>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Upload className="w-4 h-4" />
                <span>
                  {uploadingReceipt
                    ? 'A enviar comprovativo...'
                    : busy
                    ? 'A registar pedido...'
                    : `Enviar comprovativo e pedir depósito ${activeBankCurrency}`}
                </span>
              </button>
            </form>
          )}

          {/* ABA 3: CRIPTO MULTI-REDE (USDT / USDC / BTC / ETH) */}
          {tab === 'crypto' && (
            <div className="rounded-2xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-6">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2.5">
                  1. Selecione a criptomoeda
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {CRYPTO_ASSETS.map((code) => {
                    const active = cryptoAsset === code;
                    return (
                      <button
                        key={code}
                        type="button"
                        onClick={() => {
                          setCryptoAsset(code);
                          setSelectedNetwork(null);
                        }}
                        className={`flex items-center gap-2.5 p-3 rounded-xl border text-left transition ${
                          active
                            ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/30 dark:border-emerald-500'
                            : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                        }`}
                      >
                        <CryptoLogo code={code} size={22} />
                        <span className="font-mono text-sm font-bold text-[#0A192F] dark:text-white">
                          {code}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2.5">
                  2. Selecione a rede obrigatória
                </p>
                <div className="grid sm:grid-cols-2 gap-2.5">
                  {NETWORK_OPTIONS.map((net) => {
                    const active = selectedNetwork === net.id;
                    return (
                      <button
                        key={net.id}
                        type="button"
                        onClick={() => setSelectedNetwork(net.id)}
                        className={`p-3.5 rounded-xl border text-left transition ${
                          active
                            ? 'border-emerald-600 bg-[#0A192F] text-white dark:bg-emerald-600'
                            : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07111F] text-[#0A192F] dark:text-white hover:border-emerald-500/60'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-sm font-bold">{net.label}</span>
                          {active && <Check className="w-4 h-4 text-emerald-300 dark:text-white shrink-0" />}
                        </div>
                        <p className={`text-[11px] mt-1 ${active ? 'text-slate-300 dark:text-white/85' : 'text-slate-500'}`}>
                          {net.subtitle}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {!selectedNetwork ? (
                <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] p-6 text-center space-y-2">
                  <QrCode className="w-8 h-8 text-slate-400 mx-auto" />
                  <p className="text-sm font-semibold text-[#0A192F] dark:text-white">
                    Escolha uma rede para revelar o endereço e QR Code
                  </p>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    Por segurança, só exibimos o endereço de depósito depois de confirmar a rede correta ({NETWORK_OPTIONS.map((n) => n.id).join(', ')}).
                  </p>
                </div>
              ) : (
                <div className="space-y-5">
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07111F] p-5">
                    {activeNetworkAddress ? (
                      <div className="flex flex-col sm:flex-row items-center gap-5">
                        <div className="p-3 bg-white rounded-xl border border-slate-200 shrink-0">
                          <QRCodeSVG value={activeNetworkAddress} size={148} level="M" />
                        </div>
                        <div className="space-y-2.5 min-w-0 flex-1 text-center sm:text-left">
                          <p className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                            {cryptoAsset} · {activeNetworkMeta?.label}
                          </p>
                          <p className="font-mono text-xs break-all text-[#0A192F] dark:text-white bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-700 rounded-lg p-3 select-all">
                            {activeNetworkAddress}
                          </p>
                          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-4 text-[11px] text-slate-500">
                            <span>
                              Mínimo: <strong className="font-mono text-[#0A192F] dark:text-white">{activeNetworkMeta?.minUsdt} {cryptoAsset}</strong>
                            </span>
                            <span>
                              Confirmações: <strong className="font-mono text-[#0A192F] dark:text-white">{activeNetworkMeta?.confirmations}</strong>
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleCopy(activeNetworkAddress, 'crypto_addr', 'Endereço de depósito')}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition"
                          >
                            {copiedKey === 'crypto_addr' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                            <span>{copiedKey === 'crypto_addr' ? 'Copiado' : 'Copiar endereço'}</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="py-4 text-center space-y-2">
                        <AlertTriangle className="w-6 h-6 text-amber-500 mx-auto" />
                        <p className="font-semibold text-sm text-[#0A192F] dark:text-white">
                          Rede em manutenção / em breve
                        </p>
                        <p className="text-xs text-slate-500 max-w-sm mx-auto">
                          O endereço para <strong>{activeNetworkMeta?.label}</strong> ainda não está disponível. Escolha outra rede ou tente novamente mais tarde.
                        </p>
                      </div>
                    )}
                  </div>

                  {activeNetworkAddress && (
                    <>
                      <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 p-3.5 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <p>
                          Envie apenas <strong>{cryptoAsset}</strong> através da rede <strong>{activeNetworkMeta?.label}</strong>. Transferências numa rede diferente podem resultar em perda permanente dos fundos.
                        </p>
                      </div>

                      <form onSubmit={(e) => void handleRegisterCryptoDeposit(e)} className="grid sm:grid-cols-3 gap-3 pt-1">
                        <div>
                          <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                            Montante enviado ({cryptoAsset})
                          </label>
                          <input
                            required
                            type="number"
                            step="any"
                            min="0.0001"
                            value={cryptoAmount}
                            onChange={(e) => setCryptoAmount(e.target.value)}
                            className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-sm tabular-nums"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                            TXID / Hash da transação (opcional)
                          </label>
                          <input
                            type="text"
                            value={cryptoTxidNote}
                            onChange={(e) => setCryptoTxidNote(e.target.value)}
                            placeholder="Cole o hash após enviar na sua carteira..."
                            className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-xs"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={busy}
                          className="sm:col-span-3 py-3 rounded-xl bg-[#0A192F] dark:bg-emerald-600 text-white text-sm font-semibold hover:opacity-90 transition disabled:opacity-45"
                        >
                          {busy ? 'A registar...' : `Já enviei ${cryptoAsset} (${selectedNetwork}) — Registar depósito`}
                        </button>
                      </form>
                    </>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Sidebar: Security Info + Recent Deposits */}
        <div className="lg:col-span-5 space-y-5">
          <div className="rounded-2xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6 space-y-3">
            <h2 className="font-display text-base font-bold text-[#0A192F] dark:text-white flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              Segurança dos Depósitos
            </h2>
            <ul className="text-xs text-slate-600 dark:text-slate-300 space-y-2 leading-relaxed">
              <li>• Depósitos por cartão/PayPal e transferência bancária ficam em <strong>Pendente</strong> até validação do comprovativo.</li>
              <li>• O crédito na carteira é gravado de forma imutável no Ledger (<code className="font-mono">ledgerEntries</code>).</li>
              <li>• Em depósitos cripto, confirme sempre a rede correta antes de transmitir a transação.</li>
            </ul>
          </div>

          <div className="rounded-2xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6">
            <h3 className="font-display text-base font-semibold text-[#0A192F] dark:text-white mb-4">
              Últimos pedidos de depósito
            </h3>
            {recentDeposits.length === 0 ? (
              <p className="text-xs text-slate-500">Ainda não existem depósitos registados.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {recentDeposits.map((tx) => (
                  <div key={tx.id} className="py-3 flex items-start justify-between gap-3 text-xs">
                    <div className="min-w-0 space-y-0.5">
                      <p className="font-semibold text-[#0A192F] dark:text-white">
                        {tx.amountFrom ?? tx.amountAoa} {tx.fromCurrency || tx.toCurrency || 'AOA'} · {tx.networkCode || tx.method.toUpperCase()}
                      </p>
                      <p className="text-slate-500 font-mono truncate">{tx.reference}</p>
                      <p className="text-[11px] text-slate-400">{formatDateTime(tx.createdAt)}</p>
                      {tx.proofUrl && (
                        <a
                          href={tx.proofUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline pt-0.5"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>Ver comprovativo</span>
                        </a>
                      )}
                    </div>
                    <span
                      className={`font-semibold shrink-0 ${
                        tx.status === 'completed' || tx.status === 'approved'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : tx.status === 'rejected' || tx.status === 'cancelled'
                          ? 'text-red-500'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {statusLabelPt(tx.status)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
