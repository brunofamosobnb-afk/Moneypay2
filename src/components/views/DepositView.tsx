import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Globe,
  HelpCircle,
  Loader2,
  QrCode,
  X,
} from 'lucide-react';
import { MoonPayBuyWidget, MoonPayProvider } from '@moonpay/moonpay-react';
import { useApp } from '../../contexts/AppContext';
import {
  AppView,
  CryptoDepositNetwork,
  TransactionRecord,
} from '../../types';
import { CryptoLogo } from '../AssetLogos';
import {
  downloadTransactionReceipt,
  getPurchaseLimits,
  statusLabelPt,
} from '../../lib/format';

interface DepositViewProps {
  onNavigate?: (view: AppView) => void;
  onBack?: () => void;
}

type PayCurrency = 'EUR' | 'USD' | 'AOA';
type ReceiveAsset = 'USDT' | 'USDC' | 'BTC';
type PaymentMethodType = 'card' | 'crypto' | 'bank';
type CardProvider = 'moonpay' | 'transak';

const EVM_ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;
const TRON_ADDRESS_RE = /^T[1-9A-HJ-NP-Za-km-z]{33}$/;
const DEFAULT_TREASURY_WALLETS = {
  TRC20: 'TTEqC77hENdo3gQ9kZMW3z2oA3iYaWCqv2',
  BEP20: '0xee7ba2c6540e126a1a4de3b7558f621052d89b60',
};
const TRANSAK_WIDGET_ORIGINS = new Set([
  'https://global.transak.com',
  'https://global-stg.transak.com',
]);

function getAllowedWidgetUrl(raw: unknown, allowedOrigins: Set<string>): string | null {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' && allowedOrigins.has(parsed.origin)) {
      return raw;
    }
    return null;
  } catch {
    return null;
  }
}

function toSafeErrorString(value: unknown, fallback: string): string {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (value instanceof Error && value.message.trim()) return value.message.trim();
  if (value && typeof value === 'object') {
    const maybeMsg = (value as { message?: unknown }).message;
    if (typeof maybeMsg === 'string' && maybeMsg.trim()) return maybeMsg.trim();
    try {
      return JSON.stringify(value);
    } catch {
      return fallback;
    }
  }
  return fallback;
}

export const DepositView: React.FC<DepositViewProps> = ({ onNavigate, onBack }) => {
  const {
    user,
    profile,
    platformWallets,
    bankDetails,
    blockchainWallets,
    networks,
    exchangeConfig,
    createDeposit,
    registerCryptoDepositIntent,
    uploadReceiptToCloudinary,
    pushToast,
  } = useApp();

  const [payCurrency, setPayCurrency] = useState<PayCurrency>('EUR');
  const [receiveAsset, setReceiveAsset] = useState<ReceiveAsset>('USDT');
  const [amountInput, setAmountInput] = useState<string>('50');
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethodType>('card');

  // Modals / drawers for completion
  const [activeModal, setActiveModal] = useState<PaymentMethodType | null>(null);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<string>('');
  const [uploading, setUploading] = useState<boolean>(false);
  const [lastTx, setLastTx] = useState<TransactionRecord | null>(null);

  // Card Checkout Session state (MoonPay & Transak)
  const [cardProvider, setCardProvider] = useState<CardProvider>('moonpay');
  const [cardSessionLoading, setCardSessionLoading] = useState<boolean>(false);
  const [activeCardCheckout, setActiveCardCheckout] = useState<{
    provider: CardProvider;
    url?: string;
    treasuryWallets?: { TRC20: string; BEP20: string };
  } | null>(null);
  const [moonpayCopyNetwork, setMoonpayCopyNetwork] = useState<'TRC20' | 'BEP20'>('TRC20');
  const [copiedTreasuryNet, setCopiedTreasuryNet] = useState<'TRC20' | 'BEP20' | null>(null);
  const [cardError, setCardError] = useState<string | null>(null);
  const moonpayApiKey = String(import.meta.env.VITE_MOONPAY_API_KEY || '')
    .replace(/['"]/g, '')
    .trim();
  const moonpayEnv =
    String(import.meta.env.VITE_MOONPAY_ENV || 'SANDBOX').toUpperCase() === 'SANDBOX'
      ? 'SANDBOX'
      : 'PRODUCTION';
  const transakEnv =
    String(import.meta.env.VITE_TRANSAK_ENV || 'STAGING').toUpperCase() === 'PRODUCTION'
      ? 'PRODUCTION'
      : 'STAGING';

  const closeCardModal = useCallback(() => {
    setActiveCardCheckout(null);
    setCopiedTreasuryNet(null);
    setActiveModal((prev) => (prev === 'card' ? null : prev));
  }, []);

  useEffect(() => {
    if (activeModal !== 'card' || !activeCardCheckout) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [activeModal, activeCardCheckout]);

  // Bank Transfer state inside modal
  const [bankSubRegion, setBankSubRegion] = useState<'angola' | 'europe'>('europe');
  const [bankProofNote, setBankProofNote] = useState<string>('');

  // Crypto network state inside modal
  const [selectedCryptoNet, setSelectedCryptoNet] = useState<CryptoDepositNetwork | 'BTC'>('TRC20');
  const [cryptoTxid, setCryptoTxid] = useState<string>('');
  const [copiedCryptoAddr, setCopiedCryptoAddr] = useState<boolean>(false);

  const numericPay = Math.max(0, Number(amountInput.replace(/,/g, '.')) || 0);
  const feePct = exchangeConfig.feePurchasePct ?? 3;
  const netPay = Math.max(0, numericPay * (1 - feePct / 100));

  // Real conversion calculation based on Admin exchangeConfig
  const assetPriceUsd = receiveAsset === 'BTC' ? (exchangeConfig.btcPriceUsd || 95000) : 1;
  const aoaPerUsd = exchangeConfig.sellRateAoa || 950;
  const eurPerUsd = exchangeConfig.eurPerUsd || 0.92;
  const payToUsdRate = payCurrency === 'AOA' ? 1 / aoaPerUsd : payCurrency === 'EUR' ? 1 / eurPerUsd : 1;
  const estimatedReceive = assetPriceUsd > 0 ? (netPay * payToUsdRate) / assetPriceUsd : 0;
  const cryptoReceiveAmount = Number(estimatedReceive.toFixed(receiveAsset === 'BTC' ? 6 : 2));

  const bankTargetCurrency: 'AOA' | 'EUR' = bankSubRegion === 'europe' ? 'EUR' : 'AOA';
  const bankDepositAmount = useMemo(() => {
    if (bankTargetCurrency === payCurrency) {
      return bankTargetCurrency === 'AOA' ? Math.round(numericPay) : Number(numericPay.toFixed(2));
    }
    const usdEquiv = numericPay * payToUsdRate;
    return bankTargetCurrency === 'AOA'
      ? Math.round(usdEquiv * aoaPerUsd)
      : Number((usdEquiv * eurPerUsd).toFixed(2));
  }, [bankTargetCurrency, payCurrency, numericPay, payToUsdRate, aoaPerUsd, eurPerUsd]);

  const bankLimits = useMemo(
    () => getPurchaseLimits(bankTargetCurrency, exchangeConfig),
    [bankTargetCurrency, exchangeConfig],
  );

  const resolvedCryptoAddress = useMemo(() => {
    const norm = selectedCryptoNet === 'Solana' ? 'SPL' : selectedCryptoNet.toUpperCase();
    const netMap = platformWallets.networkAddresses || {};
    const fromNetMap =
      netMap[selectedCryptoNet] ||
      netMap[norm] ||
      netMap[norm.toLowerCase()] ||
      (norm === 'SPL' ? netMap.sol || netMap.Solana : undefined);
    if (fromNetMap && fromNetMap.trim()) return fromNetMap.trim();

    const fromPlatform =
      norm === 'TRC20'
        ? platformWallets.trc20Address || platformWallets.cryptoAddresses?.TRC20
        : norm === 'BEP20'
        ? platformWallets.bep20Address || platformWallets.cryptoAddresses?.BEP20
        : norm === 'ERC20'
        ? platformWallets.erc20Address || platformWallets.cryptoAddresses?.ERC20
        : norm === 'SPL'
        ? platformWallets.solanaAddress || platformWallets.cryptoAddresses?.Solana
        : '';
    if (fromPlatform && fromPlatform.trim()) return fromPlatform.trim();

    const fromBw = blockchainWallets.find(
      (w) =>
        w.asset === receiveAsset &&
        (w.networkCode.toUpperCase() === norm || w.networkCode.toUpperCase() === selectedCryptoNet.toUpperCase()) &&
        w.enabled &&
        w.depositAddress,
    )?.depositAddress;
    if (fromBw && fromBw.trim()) return fromBw.trim();

    const fromNet = networks.find(
      (n) =>
        (n.code.toUpperCase() === norm || n.code.toUpperCase() === selectedCryptoNet.toUpperCase()) &&
        n.enabled &&
        n.depositAddress,
    )?.depositAddress;
    return (fromNet || '').trim();
  }, [selectedCryptoNet, receiveAsset, platformWallets, blockchainWallets, networks]);

  const resolvedTransakNetwork = useMemo<'bsc' | 'polygon' | 'mainnet'>(() => {
    if (receiveAsset === 'BTC') return 'mainnet';
    const netMap = platformWallets.networkAddresses || {};
    const hasBep20 = [
      netMap.bep20,
      netMap.BEP20,
      netMap.bsc,
      netMap.BSC,
      platformWallets.bep20Address,
      platformWallets.cryptoAddresses?.BEP20,
    ].some((c) => {
      const val = (c || '').trim();
      return Boolean(val) && !TRON_ADDRESS_RE.test(val) && EVM_ADDRESS_RE.test(val);
    });
    if (hasBep20) return 'bsc';
    const hasPolygon = [
      netMap.polygon,
      netMap.POLYGON,
      netMap.matic,
      netMap.MATIC,
    ].some((c) => {
      const val = (c || '').trim();
      return Boolean(val) && !TRON_ADDRESS_RE.test(val) && EVM_ADDRESS_RE.test(val);
    });
    if (hasPolygon) return 'polygon';
    return 'bsc';
  }, [receiveAsset, platformWallets]);

  const validateCardPreconditions = () => {
    if (!user?.uid) {
      const msg = 'Inicie sessão na sua conta para continuar com a compra por cartão.';
      setCardError(msg);
      pushToast({ type: 'error', title: 'Sessão necessária', description: msg });
      return null;
    }

    const usdEquivalent = Number((numericPay * payToUsdRate).toFixed(2));
    const minCardUsd = Math.max(15, Number(exchangeConfig.minPurchaseUsd || 0));
    if (usdEquivalent < minCardUsd) {
      const msg = `O valor mínimo para pagamento por cartão é de $${minCardUsd.toFixed(2)} USD (equivalente atual: $${usdEquivalent.toFixed(2)} USD). Aumente o montante para continuar.`;
      setCardError(msg);
      pushToast({
        type: 'warning',
        title: 'Valor mínimo para cartão',
        description: msg,
      });
      return null;
    }

    return { usdEquivalent };
  };

  const handleMoonpayUrlSignatureRequested = useCallback(
    async (url: string): Promise<string> => {
      if (!user?.uid) {
        const msg = 'Sessão Firebase expirada. Inicie sessão novamente.';
        setCardError(msg);
        pushToast({ type: 'error', title: 'Sessão necessária', description: msg });
        throw new Error(msg);
      }

      const idToken = await user.getIdToken(true);
      if (!idToken) {
        const msg = 'Não foi possível obter o token de sessão Firebase.';
        setCardError(msg);
        throw new Error(msg);
      }

      const response = await fetch('/api/moonpay/sign-url', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ url }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        signature?: string;
        error?: unknown;
      };

      if (!response.ok || typeof payload?.signature !== 'string' || !payload.signature) {
        const msg = toSafeErrorString(
          payload?.error,
          `Falha ao assinar sessão MoonPay (HTTP ${response.status}).`,
        );
        setCardError(msg);
        pushToast({
          type: 'error',
          title: 'Erro ao assinar URL MoonPay',
          description: msg,
        });
        throw new Error(msg);
      }

      return payload.signature;
    },
    [user, pushToast],
  );

  const startMoonpayCardCheckout = async () => {
    if (cardSessionLoading) return;
    const check = validateCardPreconditions();
    if (!check || !user?.uid) return;

    if (!moonpayApiKey) {
      const msg = 'Chave pública VITE_MOONPAY_API_KEY não configurada no ambiente.';
      setCardError(msg);
      pushToast({ type: 'error', title: 'Configuração MoonPay em falta', description: msg });
      return;
    }

    setCardError(null);
    setMoonpayCopyNetwork('TRC20');
    setCopiedTreasuryNet(null);
    setActiveCardCheckout({
      provider: 'moonpay',
      treasuryWallets: DEFAULT_TREASURY_WALLETS,
    });
    setActiveModal('card');
  };

  const startTransakCardCheckout = async () => {
    if (cardSessionLoading) return;
    const check = validateCardPreconditions();
    if (!check || !user?.uid) return;

    setCardError(null);
    setCardSessionLoading(true);

    try {
      const idToken = await user.getIdToken(true);
      if (!idToken) {
        throw new Error('Não foi possível obter o token de sessão Firebase. Recarregue a página e tente novamente.');
      }

      const fiatCurrency = payCurrency === 'AOA' ? 'USD' : payCurrency;
      const fiatAmount =
        payCurrency === 'AOA' ? check.usdEquivalent : Number(numericPay.toFixed(2));

      const response = await fetch('/api/transak/create-session', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          uid: user.uid,
          email: user.email || profile?.email || undefined,
          fiatCurrency,
          fiatAmount,
          cryptoCurrencyCode: receiveAsset,
          network: resolvedTransakNetwork,
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        widgetUrl?: string;
        error?: unknown;
      };

      if (!response.ok || !payload?.widgetUrl) {
        throw new Error(
          toSafeErrorString(
            payload?.error,
            `Falha ao gerar checkout Transak (HTTP ${response.status}).`,
          ),
        );
      }

      const safeUrl = getAllowedWidgetUrl(payload.widgetUrl, TRANSAK_WIDGET_ORIGINS);
      if (!safeUrl) {
        throw new Error('A API não devolveu uma URL segura válida para o checkout Transak.');
      }

      setActiveCardCheckout({ provider: 'transak', url: safeUrl });
      setActiveModal('card');
    } catch (err) {
      const msg = toSafeErrorString(
        err,
        'Não foi possível iniciar o checkout Transak. Tente novamente.',
      );
      setCardError(msg);
      pushToast({
        type: 'error',
        title: 'Erro ao iniciar checkout Transak',
        description: msg,
      });
    } finally {
      setCardSessionLoading(false);
    }
  };

  const handleContinue = async () => {
    if (cardSessionLoading) return;
    setCardError(null);

    if (numericPay <= 0) {
      pushToast({ type: 'warning', title: 'Insira um valor válido para continuar.' });
      return;
    }

    if (selectedMethod === 'card') {
      if (cardProvider === 'transak') {
        await startTransakCardCheckout();
      } else {
        await startMoonpayCardCheckout();
      }
      return;
    }

    if (selectedMethod === 'bank') {
      setBankSubRegion(payCurrency === 'AOA' ? 'angola' : 'europe');
    }
    if (selectedMethod === 'crypto' && receiveAsset === 'BTC') {
      setSelectedCryptoNet('BTC');
    } else if (selectedMethod === 'crypto' && selectedCryptoNet === 'BTC') {
      setSelectedCryptoNet('TRC20');
    }
    setActiveModal(selectedMethod);
  };

  const handleImagePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      pushToast({ type: 'error', title: 'Selecione uma imagem válida (JPG, PNG).' });
      return;
    }
    setReceiptFile(file);
    setReceiptPreview(URL.createObjectURL(file));
  };

  // Bank Transfer Submit
  const handleBankSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!receiptFile) {
      pushToast({ type: 'warning', title: 'Anexe o comprovativo de transferência bancária.' });
      return;
    }
    if (bankDepositAmount < bankLimits.min || bankDepositAmount > bankLimits.max) {
      pushToast({
        type: 'warning',
        title: `Limites para ${bankTargetCurrency}`,
        description: `O montante convertido (${bankDepositAmount} ${bankTargetCurrency}) deve estar entre ${bankLimits.label}.`,
      });
      return;
    }

    const cur = bankTargetCurrency;
    setUploading(true);
    try {
      const proofUrl = await uploadReceiptToCloudinary(receiptFile, `Transferência Bancária ${cur}`);
      setUploading(false);

      const tx = await createDeposit({
        method: bankSubRegion === 'europe' ? 'sepa' : 'bank_transfer',
        bankSubMethod: bankSubRegion === 'europe' ? 'sepa' : 'national',
        currency: cur,
        amount: bankDepositAmount,
        proofNote: (bankProofNote.trim() || `Depósito bancário ${bankDepositAmount} ${cur}`).slice(0, 300),
        proofUrl,
      });

      if (tx) {
        setLastTx(tx);
        setActiveModal(null);
        setReceiptFile(null);
        setReceiptPreview('');
        setBankProofNote('');
        pushToast({ type: 'success', title: 'Comprovativo bancário submetido com sucesso.' });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao enviar.';
      pushToast({ type: 'error', title: 'Erro', description: msg });
    } finally {
      setUploading(false);
    }
  };

  // Crypto Deposit Intent Submit
  const handleCryptoSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cryptoReceiveAmount || cryptoReceiveAmount <= 0) {
      pushToast({ type: 'warning', title: 'Insira um valor válido para depósito cripto.' });
      return;
    }
    setUploading(true);
    try {
      const tx = await registerCryptoDepositIntent({
        asset: receiveAsset,
        networkCode: selectedCryptoNet,
        expectedAmount: cryptoReceiveAmount,
        proofNote: cryptoTxid.trim() || `Depósito ${cryptoReceiveAmount} ${receiveAsset} (${selectedCryptoNet})`,
      });

      if (tx) {
        setLastTx(tx);
        setActiveModal(null);
        setCryptoTxid('');
        pushToast({ type: 'success', title: 'Intento de depósito registado no Ledger.' });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao registar depósito cripto.';
      pushToast({ type: 'error', title: 'Erro no depósito cripto', description: msg });
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="max-w-xl mx-auto space-y-6 pb-20 text-white">
      {/* 1. ESTRUTURA VISUAL EXATA (FUNDO PRETO PURO #000000) */}
      <div className="flex items-center justify-between pt-2 pb-1">
        <button
          type="button"
          onClick={() => (onBack ? onBack() : onNavigate ? onNavigate('overview') : window.history.back())}
          className="w-10 h-10 rounded-full bg-[#141414] hover:bg-[#1C1C1C] border border-[#262626] flex items-center justify-center text-zinc-300 transition"
          aria-label="Voltar"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>

        <h1 className="font-display text-base font-bold text-white tracking-tight">
          Compre criptomoedas
        </h1>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate && onNavigate('wallets')}
            className="w-10 h-10 rounded-full bg-[#141414] hover:bg-[#1C1C1C] border border-[#262626] flex items-center justify-center text-zinc-300 transition"
            aria-label="Histórico"
          >
            <Clock className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onNavigate && onNavigate('support')}
            className="w-10 h-10 rounded-full bg-[#141414] hover:bg-[#1C1C1C] border border-[#262626] flex items-center justify-center text-zinc-300 transition"
            aria-label="Ajuda"
          >
            <HelpCircle className="w-4 h-4" />
          </button>
        </div>
      </div>

      {lastTx && (
        <div className="rounded-2xl bg-[#141414] border border-[#262626] p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            <div>
              <p className="text-xs font-bold text-white">Pedido registado · {lastTx.reference}</p>
              <p className="text-[11px] text-zinc-400">Estado: {statusLabelPt(lastTx.status)}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => downloadTransactionReceipt(lastTx)}
            className="text-xs font-semibold text-zinc-300 hover:text-white underline"
          >
            Recibo
          </button>
        </div>
      )}

      {/* SECÇÃO 1 & 2 CONTAINER EM #141414 */}
      <div className="rounded-3xl bg-[#141414] border border-[#262626] p-5 space-y-4 shadow-xl">
        {/* Você paga */}
        <div className="space-y-1">
          <span className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider">Você paga</span>
          <div className="flex items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#1A1A1A] border border-[#2C2C2C]">
              <span className="text-sm">
                {payCurrency === 'EUR' ? '🇪🇺' : payCurrency === 'USD' ? '🇺🇸' : '🇦🇴'}
              </span>
              <select
                value={payCurrency}
                onChange={(e) => setPayCurrency(e.target.value as PayCurrency)}
                className="bg-transparent text-white font-mono text-xs font-bold focus:outline-none cursor-pointer"
              >
                <option value="EUR" className="bg-[#141414] text-white">EUR</option>
                <option value="USD" className="bg-[#141414] text-white">USD</option>
                <option value="AOA" className="bg-[#141414] text-white">AOA</option>
              </select>
            </div>

            <input
              type="number"
              step="any"
              min="0"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              placeholder="0.00"
              className="w-full text-right bg-transparent font-mono text-3xl font-bold text-white focus:outline-none placeholder:text-zinc-600 tabular-nums"
            />
          </div>
        </div>

        {/* Linha divisória fina (#1F1F1F) */}
        <div className="border-t border-[#1F1F1F]" />

        {/* Você recebe */}
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider">Você recebe</span>
            <span className="text-[10px] text-zinc-500 font-mono">Taxa incluída ({feePct}%)</span>
          </div>
          <div className="flex items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#1A1A1A] border border-[#2C2C2C]">
              <CryptoLogo code={receiveAsset} size={18} />
              <select
                value={receiveAsset}
                onChange={(e) => setReceiveAsset(e.target.value as ReceiveAsset)}
                className="bg-transparent text-white font-mono text-xs font-bold focus:outline-none cursor-pointer"
              >
                <option value="USDT" className="bg-[#141414] text-white">USDT</option>
                <option value="USDC" className="bg-[#141414] text-white">USDC</option>
                <option value="BTC" className="bg-[#141414] text-white">BTC</option>
              </select>
            </div>

            <div className="text-right">
              <span className="font-mono text-3xl font-bold text-white tabular-nums">
                ≈ {cryptoReceiveAmount.toFixed(receiveAsset === 'BTC' ? 6 : 2)}
              </span>
              <p className="text-[10px] text-zinc-500 font-mono mt-0.5">{receiveAsset}</p>
            </div>
          </div>
        </div>
      </div>

      {/* 2. CARTÃO "MÉTODO DE PAGAMENTO" (#141414) */}
      <div className="space-y-2">
        <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400 px-1">Método de pagamento</h3>

        <div className="rounded-3xl bg-[#141414] border border-[#262626] divide-y divide-[#1F1F1F] overflow-hidden shadow-xl">
          {/* Opção 1: Credit / Debit Card (MoonPay & Transak) */}
          <div className={selectedMethod === 'card' ? 'bg-[#1C1C1C]/60' : ''}>
            <button
              type="button"
              onClick={() => setSelectedMethod('card')}
              className={`w-full p-4 flex items-center justify-between text-left transition ${
                selectedMethod === 'card' ? '' : 'hover:bg-[#1A1A1A]/40'
              }`}
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-11 h-11 rounded-2xl bg-rose-950/40 border border-rose-500/30 flex items-center justify-center text-rose-400 shrink-0">
                  <CreditCard className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-bold text-white truncate">Credit/Debit Card</p>
                    <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-[#262626] text-zinc-300 border border-[#333333]">
                      2 Opções
                    </span>
                  </div>
                  <p className="text-xs text-zinc-400 truncate">Visa / Mastercard via MoonPay ou Transak</p>
                </div>
              </div>

              <div className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                selectedMethod === 'card' ? 'border-white bg-white text-black' : 'border-[#333333] bg-[#1A1A1A]'
              }`}>
                {selectedMethod === 'card' && <Check className="w-3 h-3 stroke-[3]" />}
              </div>
            </button>

            {selectedMethod === 'card' && (
              <div className="px-4 pb-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setCardProvider('moonpay');
                    setCardError(null);
                  }}
                  className={`p-3.5 rounded-2xl border text-left transition flex flex-col justify-between gap-2 ${
                    cardProvider === 'moonpay'
                      ? 'bg-[#141414] border-white ring-1 ring-white/20'
                      : 'bg-[#111111] border-[#262626] hover:border-[#3A3A3A]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white">
                      <CreditCard className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                      MoonPay
                    </span>
                    <div className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                      cardProvider === 'moonpay' ? 'border-white bg-white text-black' : 'border-[#3A3A3A] bg-[#1A1A1A]'
                    }`}>
                      {cardProvider === 'moonpay' && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                    </div>
                  </div>
                  <div className="space-y-0.5">
                    <p className="text-[11px] font-semibold text-zinc-100">
                      Cartão Internacional / Angola
                    </p>
                    <p className="text-[10px] leading-snug text-zinc-400">
                      Aceita KYC de residentes em Angola e cartões virtuais/internacionais.
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setCardProvider('transak');
                    setCardError(null);
                  }}
                  className={`p-3.5 rounded-2xl border text-left transition flex flex-col justify-between gap-2 ${
                    cardProvider === 'transak'
                      ? 'bg-[#141414] border-white ring-1 ring-white/20'
                      : 'bg-[#111111] border-[#262626] hover:border-[#3A3A3A]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white">
                      <Globe className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                      Transak
                    </span>
                    <div className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                      cardProvider === 'transak' ? 'border-white bg-white text-black' : 'border-[#3A3A3A] bg-[#1A1A1A]'
                    }`}>
                      {cardProvider === 'transak' && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                    </div>
                  </div>
                  <div className="space-y-0.5">
                    <p className="text-[11px] font-semibold text-zinc-100">
                      Cartão Global / Exterior
                    </p>
                    <p className="text-[10px] leading-snug text-zinc-400">
                      Ideal para clientes na diáspora ou cartões emitidos fora de Angola.
                    </p>
                  </div>
                </button>
              </div>
            )}
          </div>

          {/* Opção 2: Cripto Multi-Rede */}
          <button
            type="button"
            onClick={() => setSelectedMethod('crypto')}
            className={`w-full p-4 flex items-center justify-between text-left transition ${
              selectedMethod === 'crypto' ? 'bg-[#1C1C1C]/60' : 'hover:bg-[#1A1A1A]/40'
            }`}
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-11 h-11 rounded-2xl bg-sky-950/40 border border-sky-500/30 flex items-center justify-center text-sky-400 shrink-0">
                <QrCode className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-white truncate">Cripto Multi-Rede</p>
                <p className="text-xs text-zinc-400 truncate">Deposite USDT/USDC/BTC via TRC20, BEP20 ou Solana</p>
              </div>
            </div>

            <div className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
              selectedMethod === 'crypto' ? 'border-white bg-white text-black' : 'border-[#333333] bg-[#1A1A1A]'
            }`}>
              {selectedMethod === 'crypto' && <Check className="w-3 h-3 stroke-[3]" />}
            </div>
          </button>

          {/* Opção 3: Bank Transfer */}
          <button
            type="button"
            onClick={() => setSelectedMethod('bank')}
            className={`w-full p-4 flex items-center justify-between text-left transition ${
              selectedMethod === 'bank' ? 'bg-[#1C1C1C]/60' : 'hover:bg-[#1A1A1A]/40'
            }`}
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-11 h-11 rounded-2xl bg-emerald-950/40 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                <Building2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-white truncate">Bank Transfer</p>
                <p className="text-xs text-zinc-400 truncate">Alta taxa de sucesso (SEPA EUR / Angola AOA)</p>
              </div>
            </div>

            <div className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
              selectedMethod === 'bank' ? 'border-white bg-white text-black' : 'border-[#333333] bg-[#1A1A1A]'
            }`}>
              {selectedMethod === 'bank' && <Check className="w-3 h-3 stroke-[3]" />}
            </div>
          </button>
        </div>

        <div className="text-center pt-2">
          <button type="button" className="text-xs font-semibold text-zinc-500 hover:text-white transition">
            Ver mais ⌄
          </button>
        </div>
      </div>

      {/* 3. ALERTA DE ERRO DISCRETO & BOTÃO INFERIOR FIXO */}
      <div className="pt-4 space-y-3">
        {cardError && selectedMethod === 'card' && (
          <div
            role="alert"
            className="rounded-2xl bg-[#141414] border border-red-500/40 px-4 py-3 flex items-start justify-between gap-3 text-xs"
          >
            <div className="flex items-start gap-2.5 text-red-300">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{cardError}</span>
            </div>
            <button
              type="button"
              onClick={() => setCardError(null)}
              className="text-zinc-500 hover:text-white shrink-0"
              aria-label="Fechar alerta"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={() => {
            void handleContinue();
          }}
          disabled={numericPay <= 0 || cardSessionLoading}
          className={`w-full py-4 rounded-2xl text-sm font-bold transition shadow-lg flex items-center justify-center gap-2 ${
            numericPay > 0 && !cardSessionLoading
              ? 'bg-white hover:bg-zinc-200 text-black shadow-white/10 active:scale-95'
              : 'bg-[#262626] text-[#666666] cursor-not-allowed'
          }`}
        >
          {cardSessionLoading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>
                {cardProvider === 'transak'
                  ? 'A iniciar checkout Transak...'
                  : 'A iniciar checkout MoonPay...'}
              </span>
            </>
          ) : (
            <span>
              {selectedMethod === 'card'
                ? cardProvider === 'transak'
                  ? 'Continuar com Transak'
                  : 'Continuar com MoonPay'
                : 'Continuar'}
            </span>
          )}
        </button>
      </div>

      {/* ================================================================= */}
      {/* MODAL FULL-SCREEN MOBILE-SAFE PARA CHECKOUT CARTÃO (MOONPAY/TRANSAK) */}
      {/* ================================================================= */}
      {activeModal === 'card' && activeCardCheckout && (
        <div
          className="fixed inset-0 z-50 flex flex-col h-[100dvh] w-full bg-[#0B0E14] overflow-hidden"
          role="dialog"
          aria-modal="true"
          aria-label={
            activeCardCheckout.provider === 'moonpay'
              ? 'Checkout Seguro MoonPay'
              : 'Checkout Seguro Transak'
          }
        >
          <header className="shrink-0 flex items-center justify-between gap-3 px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))] border-b border-white/10 bg-[#0B0E14]">
            <button
              type="button"
              onClick={closeCardModal}
              className="inline-flex items-center gap-1.5 px-3 py-2 -ml-1 rounded-xl text-sm font-semibold text-white bg-white/10 hover:bg-white/15 active:scale-95 transition shrink-0"
              aria-label="Voltar à carteira"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Voltar</span>
            </button>

            <div className="flex items-center gap-2 min-w-0">
              <span className="font-display font-bold text-sm text-white truncate">
                {activeCardCheckout.provider === 'moonpay'
                  ? 'Checkout MoonPay'
                  : 'Checkout Transak'}
              </span>
              {activeCardCheckout.provider === 'moonpay' && moonpayEnv === 'SANDBOX' && (
                <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase bg-amber-500/15 text-amber-400 border border-amber-500/30 shrink-0">
                  SANDBOX
                </span>
              )}
              {activeCardCheckout.provider === 'transak' && transakEnv === 'STAGING' && (
                <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase bg-amber-500/15 text-amber-400 border border-amber-500/30 shrink-0">
                  STAGING
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={closeCardModal}
              className="p-2 -mr-1 rounded-xl text-zinc-400 hover:text-white hover:bg-white/10 transition shrink-0"
              aria-label="Fechar"
            >
              <X className="w-5 h-5" />
            </button>
          </header>

          {activeCardCheckout.provider === 'moonpay' && activeCardCheckout.treasuryWallets && (
            <div className="shrink-0 px-3 py-2 border-b border-white/10 bg-[#11151E] space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-white/5 border border-white/10 shrink-0">
                  <button
                    type="button"
                    onClick={() => setMoonpayCopyNetwork('TRC20')}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition ${
                      moonpayCopyNetwork === 'TRC20'
                        ? 'bg-white text-black'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    TRC20
                  </button>
                  <button
                    type="button"
                    onClick={() => setMoonpayCopyNetwork('BEP20')}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition ${
                      moonpayCopyNetwork === 'BEP20'
                        ? 'bg-white text-black'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    BEP20 (BNB)
                  </button>
                </div>

                <span className="text-[10px] text-zinc-400 truncate">
                  Cole no passo da carteira
                </span>
              </div>

              <div className="flex items-center gap-2">
                <div className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-black/40 border border-white/10 font-mono text-[11px] text-zinc-100 truncate">
                  {activeCardCheckout.treasuryWallets[moonpayCopyNetwork]}
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    const addr = activeCardCheckout.treasuryWallets?.[moonpayCopyNetwork] || '';
                    if (!addr) return;
                    try {
                      await navigator.clipboard.writeText(addr);
                      setCopiedTreasuryNet(moonpayCopyNetwork);
                      pushToast({
                        type: 'success',
                        title: `Endereço ${moonpayCopyNetwork} copiado`,
                        description: 'Cole na MoonPay quando pedir a carteira USDT.',
                      });
                      setTimeout(() => {
                        setCopiedTreasuryNet((prev) => (prev === moonpayCopyNetwork ? null : prev));
                      }, 2000);
                    } catch {
                      pushToast({
                        type: 'error',
                        title: 'Não foi possível copiar o endereço',
                      });
                    }
                  }}
                  className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold transition active:scale-95 ${
                    copiedTreasuryNet === moonpayCopyNetwork
                      ? 'bg-emerald-500 text-black'
                      : 'bg-white hover:bg-zinc-200 text-black'
                  }`}
                >
                  {copiedTreasuryNet === moonpayCopyNetwork ? (
                    <>
                      <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                      <span>Copiado</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copiar {moonpayCopyNetwork}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {activeCardCheckout.provider === 'moonpay' ? (
            <div className="flex-1 min-h-0 w-full overflow-y-auto bg-[#0B0E14] pb-[env(safe-area-inset-bottom)]">
              <MoonPayProvider apiKey={moonpayApiKey}>
                <MoonPayBuyWidget
                  variant="embedded"
                  baseCurrencyCode={payCurrency === 'AOA' ? 'usd' : payCurrency.toLowerCase()}
                  defaultCurrencyCode="usdt_trx"
                  walletAddresses={JSON.stringify({
                    usdt_trx: 'TTEqC77hENdo3gQ9kZMW3z2oA3iYaWCqv2',
                    usdt_bsc: '0xee7ba2c6540e126a1a4de3b7558f621052d89b60',
                  })}
                  externalCustomerId={user?.uid || undefined}
                  onUrlSignatureRequested={handleMoonpayUrlSignatureRequested}
                  visible
                  className="w-full min-h-full"
                />
              </MoonPayProvider>
            </div>
          ) : (
            <iframe
              src={activeCardCheckout.url || ''}
              title="Checkout Transak"
              allow="accelerometer; autoplay; camera; encrypted-media; gyroscope; payment"
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-top-navigation-by-user-activation"
              className="flex-1 min-h-0 w-full border-0 bg-[#0B0E14] pb-[env(safe-area-inset-bottom)]"
            />
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL / GAVETA PARA CONCLUSÃO DA COMPRA                           */}
      {/* ================================================================= */}
      {activeModal && activeModal !== 'card' && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-0 pt-[max(0.75rem,env(safe-area-inset-top))] sm:p-4"
          onClick={() => setActiveModal(null)}
        >
          <div
            className="w-full max-w-lg max-h-full overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-[#141414] border border-[#262626] shadow-2xl p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:pb-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#202020]">
              <div className="flex items-center gap-2">
                <h3 className="font-display font-bold text-base text-white">
                  {activeModal === 'bank'
                    ? 'Transferência Bancária'
                    : 'Depósito Cripto Multi-Rede'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-[#1E1E1E]"
                aria-label="Fechar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Content: Bank Transfer */}
            {activeModal === 'bank' && (
              <div className="space-y-4 text-xs">
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setBankSubRegion('angola')}
                    className={`flex-1 py-2 rounded-xl border font-bold transition ${
                      bankSubRegion === 'angola' ? 'bg-white text-black border-white' : 'bg-[#1A1A1A] text-zinc-400 border-[#282828]'
                    }`}
                  >
                    Angola (AOA)
                  </button>
                  <button
                    type="button"
                    onClick={() => setBankSubRegion('europe')}
                    className={`flex-1 py-2 rounded-xl border font-bold transition ${
                      bankSubRegion === 'europe' ? 'bg-white text-black border-white' : 'bg-[#1A1A1A] text-zinc-400 border-[#282828]'
                    }`}
                  >
                    Europa (EUR / SEPA)
                  </button>
                </div>

                <div className="p-4 rounded-2xl bg-[#1A1A1A] border border-[#282828] space-y-2 text-zinc-300">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-bold text-white">Coordenadas Bancárias Oficiais</p>
                    <span className="font-mono text-xs font-bold text-emerald-400">
                      {bankDepositAmount.toLocaleString('pt-PT')} {bankTargetCurrency}
                    </span>
                  </div>
                  {bankSubRegion === 'angola' ? (
                    <div className="space-y-1 font-mono text-[11px]">
                      <p>Banco: <strong className="text-white">{platformWallets.bankNameAoa || bankDetails.bankName || 'Não configurado'}</strong></p>
                      <p>Titular: <strong className="text-white">{platformWallets.aoAccountHolder || platformWallets.accountHolderAoa || bankDetails.accountHolder || 'Não configurado'}</strong></p>
                      <p>IBAN: <strong className="text-white">{platformWallets.aoIban || platformWallets.ibanAoa || bankDetails.iban || 'Não configurado'}</strong></p>
                      {(platformWallets.aoMulticaixaExpress || platformWallets.multicaixaExpress) && (
                        <p>Multicaixa Express: <strong className="text-white">{platformWallets.aoMulticaixaExpress || platformWallets.multicaixaExpress}</strong></p>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-1 font-mono text-[11px]">
                      <p>Banco: <strong className="text-white">{platformWallets.euBankName || platformWallets.bankNameEur || bankDetails.sepaBankName || 'Não configurado'}</strong></p>
                      <p>Titular: <strong className="text-white">{platformWallets.euAccountHolder || platformWallets.accountHolderEur || bankDetails.sepaAccountHolder || 'Não configurado'}</strong></p>
                      <p>IBAN: <strong className="text-white">{platformWallets.euIban || platformWallets.ibanEur || bankDetails.sepaIban || 'Não configurado'}</strong></p>
                      <p>BIC/SWIFT: <strong className="text-white">{platformWallets.euBicSwift || platformWallets.bicEur || bankDetails.sepaBic || 'Não configurado'}</strong></p>
                    </div>
                  )}
                  <p className="text-[10px] text-zinc-500">Limites permitidos: {bankLimits.label}</p>
                </div>

                <form onSubmit={handleBankSubmit} className="space-y-4">
                  <div className="space-y-1">
                    <label className="block text-zinc-400">Nota ou Referência da Transferência</label>
                    <input
                      type="text"
                      value={bankProofNote}
                      onChange={(e) => setBankProofNote(e.target.value)}
                      placeholder="Ex.: Transferência realizada via Multicaixa"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#282828] bg-[#1A1A1A] text-white focus:outline-none focus:border-zinc-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="block text-zinc-400">Anexar Comprovativo *</label>
                    <input
                      type="file"
                      accept="image/*"
                      required={!receiptFile}
                      onChange={handleImagePick}
                      className="w-full text-zinc-400 file:mr-3 file:py-2 file:px-3 file:rounded-xl file:border-0 file:bg-white file:text-black file:text-xs file:font-bold hover:file:bg-zinc-200"
                    />
                    {receiptPreview && (
                      <img src={receiptPreview} alt="Comprovativo" className="w-20 h-20 object-cover rounded-xl mt-2 border border-[#282828]" />
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={uploading}
                    className="w-full py-3.5 rounded-xl bg-white text-black font-bold text-xs hover:bg-zinc-200 transition shadow-md disabled:opacity-50"
                  >
                    {uploading ? 'A enviar...' : 'Confirmar Transferência Bancária'}
                  </button>
                </form>
              </div>
            )}

            {/* Modal Content: Crypto Multi-Network */}
            {activeModal === 'crypto' && (
              <div className="space-y-4 text-xs">
                <div className={`grid gap-1.5 p-1 rounded-xl bg-[#1A1A1A] border border-[#282828] ${receiveAsset === 'BTC' ? 'grid-cols-1' : 'grid-cols-4'}`}>
                  {((receiveAsset === 'BTC' ? ['BTC'] : ['TRC20', 'BEP20', 'ERC20', 'Solana']) as (CryptoDepositNetwork | 'BTC')[]).map((net) => (
                    <button
                      key={net}
                      type="button"
                      onClick={() => setSelectedCryptoNet(net)}
                      className={`py-2 rounded-lg font-mono font-bold text-[11px] transition ${
                        selectedCryptoNet === net ? 'bg-white text-black shadow-sm' : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      {net === 'BTC' ? 'Bitcoin (BTC)' : net}
                    </button>
                  ))}
                </div>

                <div className="p-4 rounded-2xl bg-[#1A1A1A] border border-[#282828] text-center space-y-3">
                  <div className="flex items-center justify-between text-[11px] bg-[#141414] px-3 py-2 rounded-xl border border-[#222222]">
                    <span className="text-zinc-400">Montante a depositar:</span>
                    <strong className="font-mono text-white">
                      {cryptoReceiveAmount.toFixed(receiveAsset === 'BTC' ? 6 : 2)} {receiveAsset}
                    </strong>
                  </div>

                  {resolvedCryptoAddress ? (
                    <>
                      <div className="w-36 h-36 mx-auto bg-white p-2 rounded-2xl flex items-center justify-center">
                        <QRCodeSVG value={resolvedCryptoAddress} size={128} />
                      </div>

                      <div>
                        <p className="text-[10px] uppercase text-zinc-500 font-bold">Endereço de Depósito ({selectedCryptoNet})</p>
                        <div className="flex items-center gap-2 bg-[#141414] p-2 rounded-xl mt-1 border border-[#222222]">
                          <p className="font-mono text-xs text-white break-all flex-1 text-left">
                            {resolvedCryptoAddress}
                          </p>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await navigator.clipboard.writeText(resolvedCryptoAddress);
                                setCopiedCryptoAddr(true);
                                setTimeout(() => setCopiedCryptoAddr(false), 2000);
                                pushToast({ type: 'success', title: 'Endereço copiado.' });
                              } catch {
                                pushToast({ type: 'error', title: 'Não foi possível copiar o endereço.' });
                              }
                            }}
                            className="p-2 rounded-lg bg-[#222222] hover:bg-[#2C2C2C] text-zinc-200 shrink-0"
                            aria-label="Copiar endereço"
                          >
                            {copiedCryptoAddr ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="p-4 rounded-xl bg-[#141414] border border-amber-500/30 text-amber-300 text-xs">
                      Endereço de custódia para {receiveAsset} ({selectedCryptoNet}) ainda não configurado no Painel Admin. Pode registar o pedido após validação com a equipa.
                    </div>
                  )}
                </div>

                <form onSubmit={handleCryptoSubmit} className="space-y-4">
                  <div className="space-y-1">
                    <label className="block text-zinc-400">TXID / Nota da Transação (opcional)</label>
                    <input
                      type="text"
                      value={cryptoTxid}
                      onChange={(e) => setCryptoTxid(e.target.value)}
                      placeholder="Cole aqui o hash da transação..."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#282828] bg-[#1A1A1A] text-white font-mono focus:outline-none focus:border-zinc-500"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={uploading}
                    className="w-full py-3.5 rounded-xl bg-white text-black font-bold text-xs hover:bg-zinc-200 transition shadow-md disabled:opacity-50"
                  >
                    {uploading ? 'A registar...' : 'Já fiz a transferência na rede'}
                  </button>
                </form>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
