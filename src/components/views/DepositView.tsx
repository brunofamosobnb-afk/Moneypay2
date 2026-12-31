import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  HelpCircle,
  Loader2,
  QrCode,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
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

import { MoonPayCheckoutModal } from '../deposit/MoonPayCheckoutModal';

interface DepositViewProps {
  onNavigate?: (view: AppView) => void;
  onBack?: () => void;
}

type PayCurrency = 'EUR' | 'USD' | 'AOA';
type ReceiveAsset = 'USDT' | 'USDC' | 'BTC';
type PaymentMethodType = 'card' | 'moonpay' | 'crypto' | 'bank';
type CardEntryPreference = 'credit_debit_card' | 'apple_pay' | 'sepa_bank_transfer';
type TransakEvmNetwork = 'polygon' | 'bsc';
type MoonPayNetworkChoice = 'polygon' | 'bsc' | 'tron' | 'ethereum' | 'solana';

interface MoonPayNetworkOption {
  network: MoonPayNetworkChoice;
  code: string;
  label: string;
  currencyCode: string;
  walletConfigured: boolean;
  providerEnabled: boolean;
  supportsTestMode?: boolean;
  supportsLiveMode?: boolean;
  isSuspended?: boolean;
  minBuyAmount?: number;
  maxBuyAmount?: number;
  reasonCode?:
    | 'provider_unavailable'
    | 'not_listed'
    | 'suspended'
    | 'sandbox_unsupported'
    | 'live_unsupported'
    | 'wallet_not_configured';
  reason?: string;
}

interface MoonPayAlternativeOption {
  asset: 'USDT' | 'USDC';
  network: MoonPayNetworkChoice;
  code: string;
  label: string;
  currencyCode: string;
  walletConfigured: boolean;
  minBuyAmount?: number;
  maxBuyAmount?: number;
}

const MOONPAY_NET_BADGE: Record<MoonPayNetworkChoice, string> = {
  polygon: 'POLYGON',
  bsc: 'BEP20',
  tron: 'TRC20',
  ethereum: 'ERC20',
  solana: 'SPL',
};

interface MoonPayLiveQuote {
  baseCurrencyCode: string;
  baseCurrencyAmount: number;
  currencyCode: string;
  quoteCurrencyAmount: number;
  quoteCurrencyPrice: number;
  feeAmount: number;
  extraFeeAmount: number;
  networkFeeAmount: number;
  totalAmount: number;
  paymentMethod: string;
}

const MOONPAY_WIDGET_ORIGINS = new Set([
  'https://buy.moonpay.com',
  'https://buy-sandbox.moonpay.com',
]);

interface TransakLiveOption {
  id: string;
  name: string;
  isActive: boolean;
  minAmount?: number;
  maxAmount?: number;
  processingTime?: string;
}

interface TransakLiveQuote {
  fiatCurrency: string;
  fiatAmount: number;
  cryptoCurrency: string;
  cryptoAmount: number;
  network: string;
  conversionPrice: number;
  totalFee: number;
  networkFee?: number;
  paymentMethod?: string;
}

function detectApplePayDeviceSupport(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.location.protocol !== 'https:') return false;
  try {
    const ApplePayCtor = (
      window as unknown as {
        ApplePaySession?: { canMakePayments?: () => boolean };
      }
    ).ApplePaySession;
    return typeof ApplePayCtor?.canMakePayments === 'function' && ApplePayCtor.canMakePayments() === true;
  } catch {
    return false;
  }
}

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

  // Card Checkout Session state (Transak)
  const [cardSessionLoading, setCardSessionLoading] = useState<boolean>(false);
  const [transakWidgetUrl, setTransakWidgetUrl] = useState<string | null>(null);
  const [activeTransakOrderId, setActiveTransakOrderId] = useState<string | null>(null);
  const [confirmingOrder, setConfirmingOrder] = useState<boolean>(false);
  const [cardError, setCardError] = useState<string | null>(null);
  const [canOfferApplePay, setCanOfferApplePay] = useState<boolean>(false);
  const [preferredCardMethod, setPreferredCardMethod] =
    useState<CardEntryPreference>('credit_debit_card');
  const [selectedTransakNet, setSelectedTransakNet] = useState<TransakEvmNetwork>('polygon');
  const [transakLiveOptions, setTransakLiveOptions] = useState<TransakLiveOption[] | null>(null);
  const [transakLiveQuote, setTransakLiveQuote] = useState<TransakLiveQuote | null>(null);
  const [transakLiveChecked, setTransakLiveChecked] = useState<boolean>(false);
  const [transakLiveReason, setTransakLiveReason] = useState<string | null>(null);
  const [transakLiveDiag, setTransakLiveDiag] = useState<{
    fiatHttpStatus: number | null;
    quoteHttpStatus: number | null;
    quoteErrorCode?: string | null;
    quoteEndpoint?: string | null;
    cfBlocked: boolean;
    viaProxy: boolean;
    proxyMode?: string;
    endpointVersion?: string;
    providerError?: string | null;
  } | null>(null);
  const [showMoreMethodDetails, setShowMoreMethodDetails] = useState<boolean>(false);
  const confirmingOrdersRef = useRef<Set<string>>(new Set());
  const [transakEnv, setTransakEnv] = useState<'STAGING' | 'PRODUCTION'>(
    String(import.meta.env.VITE_TRANSAK_ENV || 'STAGING').toUpperCase() === 'PRODUCTION'
      ? 'PRODUCTION'
      : 'STAGING',
  );
  const [transakEnvSource, setTransakEnvSource] = useState<string>('frontend_build');
  const [transakApiBaseUrl, setTransakApiBaseUrl] = useState<string | null>(null);
  const [transakEnvConflict, setTransakEnvConflict] = useState<string | null>(null);
  const [transakCredentialsReady, setTransakCredentialsReady] = useState<boolean | null>(null);
  const [transakCredentialsState, setTransakCredentialsState] = useState<
    'MISSING' | 'PRESENT_UNVERIFIED' | 'API_KEY_OK' | 'KEY_ENV_MISMATCH' | 'AUTH_REJECTED' | null
  >(null);
  const [transakCredentialsHint, setTransakCredentialsHint] = useState<string | null>(null);
  const [transakSessionEnv, setTransakSessionEnv] = useState<'STAGING' | 'PRODUCTION' | null>(null);
  const [transakEnvSynced, setTransakEnvSynced] = useState<boolean>(false);

  // MoonPay independent checkout state
  const [moonpayEnv, setMoonpayEnv] = useState<'SANDBOX' | 'PRODUCTION'>(
    String(import.meta.env.VITE_MOONPAY_ENV || 'SANDBOX').toUpperCase() === 'PRODUCTION'
      ? 'PRODUCTION'
      : 'SANDBOX',
  );
  const [moonpaySessionLoading, setMoonpaySessionLoading] = useState<boolean>(false);
  const [moonpayWidgetUrl, setMoonpayWidgetUrl] = useState<string | null>(null);
  const [activeMoonPayExtId, setActiveMoonPayExtId] = useState<string | null>(null);
  const [confirmingMoonPayOrder, setConfirmingMoonPayOrder] = useState<boolean>(false);
  const confirmingMoonPayRef = useRef<Set<string>>(new Set());
  const [moonpayError, setMoonpayError] = useState<string | null>(null);
  const [moonpaySelectedNet, setMoonpaySelectedNet] = useState<MoonPayNetworkChoice | null>(null);
  const [moonpayPaymentMethod, setMoonpayPaymentMethod] =
    useState<CardEntryPreference>('credit_debit_card');
  const [moonpayLiveNetworks, setMoonpayLiveNetworks] = useState<MoonPayNetworkOption[]>([]);
  const [moonpayUnavailableNetworks, setMoonpayUnavailableNetworks] = useState<MoonPayNetworkOption[]>([]);
  const [moonpayAlternativeOptions, setMoonpayAlternativeOptions] = useState<MoonPayAlternativeOption[]>([]);
  const [moonpayAvailableMethods, setMoonpayAvailableMethods] = useState<CardEntryPreference[]>([]);
  const [moonpayLiveQuote, setMoonpayLiveQuote] = useState<MoonPayLiveQuote | null>(null);
  const [moonpayLiveChecked, setMoonpayLiveChecked] = useState<boolean>(false);
  const [moonpayConfigured, setMoonpayConfigured] = useState<boolean>(false);
  const [moonpayProviderError, setMoonpayProviderError] = useState<string | null>(null);
  const [moonpayLiveDiag, setMoonpayLiveDiag] = useState<{
    currenciesHttpStatus: number | null;
    quoteHttpStatus: number | null;
    liveAvailable: boolean;
  } | null>(null);

  useEffect(() => {
    const supported = detectApplePayDeviceSupport();
    setCanOfferApplePay(supported);
    if (!supported) {
      setPreferredCardMethod((prev) => (prev === 'apple_pay' ? 'credit_debit_card' : prev));
    }
  }, []);

  const verifyTransakOrderOnServer = useCallback(
    async (orderId: string, opts?: { closeOnSettlement?: boolean; silentPending?: boolean }) => {
      if (!orderId || !user?.uid) return;
      if (confirmingOrdersRef.current.has(orderId)) return;
      confirmingOrdersRef.current.add(orderId);
      if (!opts?.silentPending) {
        setConfirmingOrder(true);
        setCardError(null);
      }

      try {
        const idToken = await user.getIdToken(true);
        if (!idToken) {
          throw new Error('Não foi possível obter o token de sessão Firebase.');
        }

        const resp = await fetch('/api/transak/confirm-order', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ orderId }),
        });

        const result = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          credited?: boolean;
          completed?: boolean;
          quarantined?: boolean;
          amount?: number;
          asset?: string;
          networkCode?: string;
          status?: string;
          transakStatus?: string;
          failureReason?: string;
          message?: string;
          error?: unknown;
        };

        if (!resp.ok || !result.ok) {
          confirmingOrdersRef.current.delete(orderId);
          if (!opts?.silentPending) {
            throw new Error(
              toSafeErrorString(
                result.error,
                `Falha ao validar ordem Transak (HTTP ${resp.status}).`,
              ),
            );
          }
          return;
        }

        if (result.completed && result.credited) {
          const assetLabel = result.asset || 'USDT';
          const netSuffix = result.networkCode ? ` (${result.networkCode})` : '';
          if (opts?.closeOnSettlement !== false) {
            setTransakWidgetUrl(null);
            setActiveTransakOrderId(null);
            setActiveModal((prev) => (prev === 'card' ? null : prev));
          }
          pushToast({
            type: result.quarantined ? 'warning' : 'success',
            title: result.quarantined
              ? 'Depósito retido em reserva preventiva'
              : 'Depósito confirmado!',
            description:
              result.message ||
              (result.quarantined
                ? `${result.amount ?? ''} ${assetLabel}${netSuffix} em verificação de segurança.`
                : `Saldo creditado: ${result.amount ?? ''} ${assetLabel}${netSuffix}.`),
          });
        } else if (
          result.status === 'failed' ||
          result.status === 'cancelled' ||
          result.status === 'expired' ||
          result.status === 'refunded'
        ) {
          const failMsg =
            result.message ||
            'Pagamento não concluído na Transak. Nenhum valor foi creditado.';
          const failTitle =
            result.status === 'cancelled'
              ? 'Ordem cancelada'
              : result.status === 'expired'
              ? 'Ordem expirada'
              : result.status === 'refunded'
              ? 'Ordem reembolsada'
              : /(?:insufficient|not\s+sufficient)\s*(?:balance|funds?)|\b20051\b/i.test(result.failureReason || '')
              ? 'Saldo insuficiente no cartão'
              : /3d-?secure|3ds|authenticat/i.test(result.failureReason || '')
              ? 'Falha na autenticação 3D-Secure'
              : 'Pagamento recusado';
          setTransakWidgetUrl(null);
          setActiveTransakOrderId(null);
          setActiveModal((prev) => (prev === 'card' ? null : prev));
          setCardError(failMsg);
          pushToast({
            type: 'error',
            title: failTitle,
            description: failMsg,
          });
        } else {
          confirmingOrdersRef.current.delete(orderId);
          if (!opts?.silentPending) {
            const isUnderReview = result.status === 'under_review';
            const pendingMsg =
              result.message ||
              `Ordem ${orderId} ainda sem liquidação final (${result.transakStatus || result.status || 'PENDING'}). O crédito só é efetuado após confirmação COMPLETED e entrega dos ativos.`;
            pushToast({
              type: isUnderReview ? 'warning' : 'info',
              title: isUnderReview ? 'Ordem em análise pré-entrega' : 'Ordem em processamento',
              description: pendingMsg,
            });
          }
        }
      } catch (err) {
        if (!opts?.silentPending) {
          const msg = toSafeErrorString(
            err,
            'Evento detetado, mas não foi possível validar o estado oficial da ordem na Transak.',
          );
          setCardError(msg);
          pushToast({
            type: 'error',
            title: 'Falha na validação da ordem',
            description: msg,
          });
        }
      } finally {
        if (!opts?.silentPending) {
          setConfirmingOrder(false);
        }
      }
    },
    [user, pushToast],
  );

  const closeCardModal = useCallback(() => {
    const pendingOrderId = activeTransakOrderId;
    if (pendingOrderId && user?.uid && !confirmingOrdersRef.current.has(pendingOrderId)) {
      void verifyTransakOrderOnServer(pendingOrderId, { closeOnSettlement: true, silentPending: true });
    }
    setTransakWidgetUrl(null);
    setActiveTransakOrderId(null);
    setConfirmingOrder(false);
    setActiveModal((prev) => (prev === 'card' ? null : prev));
  }, [activeTransakOrderId, user, verifyTransakOrderOnServer]);

  useEffect(() => {
    if (activeModal !== 'card' || !transakWidgetUrl) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [activeModal, transakWidgetUrl]);

  useEffect(() => {
    if (activeModal !== 'card' || !transakWidgetUrl) return;

    const handleTransakMessage = async (event: MessageEvent) => {
      if (!TRANSAK_WIDGET_ORIGINS.has(event.origin)) return;

      const raw = event.data;
      if (!raw || typeof raw !== 'object') return;

      const payload = raw as {
        event_id?: unknown;
        data?: {
          id?: unknown;
          status?: unknown;
          statusReason?: unknown;
          errorMessage?: unknown;
        };
      };
      const eventId = typeof payload.event_id === 'string' ? payload.event_id.trim() : '';
      const orderStatus =
        typeof payload.data?.status === 'string' ? payload.data.status.trim().toUpperCase() : '';
      const orderId =
        (typeof payload.data?.id === 'string' ? payload.data.id.trim() : '') ||
        activeTransakOrderId ||
        '';

      if (eventId === 'TRANSAK_WIDGET_CLOSE') {
        closeCardModal();
        return;
      }

      if (eventId === 'TRANSAK_ORDER_CREATED' && orderId) {
        setActiveTransakOrderId(orderId);
        return;
      }

      // postMessage serves strictly as a UI event trigger; status and credit only come from server verification against Transak API.
      const isFailureOrCancelEvent =
        eventId === 'TRANSAK_ORDER_FAILED' ||
        eventId === 'TRANSAK_ORDER_PAYMENT_FAILED' ||
        eventId === 'TRANSAK_ORDER_CANCELLED' ||
        orderStatus === 'FAILED' ||
        orderStatus === 'PAYMENT_FAILED' ||
        orderStatus === 'DECLINED' ||
        orderStatus === 'CANCELLED' ||
        orderStatus === 'EXPIRED' ||
        orderStatus === 'REFUNDED';

      if (isFailureOrCancelEvent) {
        const rawEventReason =
          typeof payload.data?.statusReason === 'string' && payload.data.statusReason.trim()
            ? payload.data.statusReason.trim().slice(0, 180)
            : typeof payload.data?.errorMessage === 'string' && payload.data.errorMessage.trim()
            ? payload.data.errorMessage.trim().slice(0, 180)
            : '';

        const fallbackMsg =
          orderStatus === 'CANCELLED' || eventId === 'TRANSAK_ORDER_CANCELLED'
            ? 'Ordem cancelada na Transak. Nenhum valor foi creditado.'
            : orderStatus === 'EXPIRED'
            ? 'Ordem expirada na Transak. Nenhum valor foi creditado.'
            : orderStatus === 'REFUNDED'
            ? 'Pagamento reembolsado na Transak. Nenhum valor foi creditado.'
            : rawEventReason
            ? `Pagamento não concluído na Transak (${rawEventReason}). Nenhum valor foi creditado.`
            : 'Pagamento recusado ou falhou na Transak. Nenhum valor foi creditado.';

        let resolvedMsg = fallbackMsg;
        let resolvedTitle =
          /(?:insufficient|not\s+sufficient)\s*(?:balance|funds?)|\b20051\b/i.test(rawEventReason)
            ? 'Saldo insuficiente no cartão'
            : /3d-?secure|3ds|authenticat/i.test(rawEventReason)
            ? 'Falha na autenticação 3D-Secure'
            : 'Pagamento não concluído';

        if (orderId && user?.uid && !confirmingOrdersRef.current.has(orderId)) {
          confirmingOrdersRef.current.add(orderId);
          setConfirmingOrder(true);
          try {
            const idToken = await user.getIdToken();
            const resp = await fetch('/api/transak/confirm-order', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${idToken}`,
              },
              body: JSON.stringify({ orderId }),
            });
            const serverData = (await resp.json().catch(() => ({}))) as {
              ok?: boolean;
              credited?: boolean;
              completed?: boolean;
              quarantined?: boolean;
              asset?: string;
              networkCode?: string;
              amount?: number;
              status?: string;
              failureReason?: string;
              message?: string;
            };
            if (resp.ok && serverData.ok) {
              // Trust server-verified state even if browser event appeared negative.
              if (serverData.completed && serverData.credited) {
                const assetLabel = serverData.asset || 'USDT';
                const netSuffix = serverData.networkCode ? ` (${serverData.networkCode})` : '';
                setTransakWidgetUrl(null);
                setActiveTransakOrderId(null);
                setActiveModal(null);
                pushToast({
                  type: serverData.quarantined ? 'warning' : 'success',
                  title: serverData.quarantined
                    ? 'Depósito retido em reserva preventiva'
                    : 'Depósito confirmado!',
                  description:
                    serverData.message ||
                    `Saldo creditado: ${serverData.amount ?? ''} ${assetLabel}${netSuffix}.`,
                });
                return;
              }
              if (typeof serverData.message === 'string' && serverData.message.trim()) {
                resolvedMsg = serverData.message.trim();
              }
              if (serverData.status === 'cancelled') {
                resolvedTitle = 'Ordem cancelada';
              } else if (serverData.status === 'expired' || orderStatus === 'EXPIRED') {
                resolvedTitle = 'Ordem expirada';
              } else if (serverData.status === 'refunded' || orderStatus === 'REFUNDED') {
                resolvedTitle = 'Ordem reembolsada';
              } else if (/(?:insufficient|not\s+sufficient)\s*(?:balance|funds?)|\b20051\b/i.test(serverData.failureReason || '')) {
                resolvedTitle = 'Saldo insuficiente no cartão';
              } else if (/3d-?secure|3ds|authenticat/i.test(serverData.failureReason || '')) {
                resolvedTitle = 'Falha na autenticação 3D-Secure';
              } else {
                resolvedTitle = 'Pagamento recusado';
              }
            } else {
              confirmingOrdersRef.current.delete(orderId);
            }
          } catch {
            confirmingOrdersRef.current.delete(orderId);
          } finally {
            setConfirmingOrder(false);
          }
        }

        setTransakWidgetUrl(null);
        setActiveTransakOrderId(null);
        setActiveModal(null);
        setCardError(resolvedMsg);
        pushToast({
          type: 'error',
          title: resolvedTitle,
          description: resolvedMsg,
        });
        return;
      }

      const isOrderEventToVerify =
        eventId === 'TRANSAK_ORDER_SUCCESSFUL' ||
        orderStatus === 'COMPLETED' ||
        orderStatus === 'PROCESSING' ||
        orderStatus === 'PENDING_DELIVERY_FROM_TRANSAK' ||
        orderStatus === 'ON_HOLD_PENDING_DELIVERY_FROM_TRANSAK' ||
        orderStatus === 'ORDER_PAYMENT_VERIFYING' ||
        orderStatus === 'UNDER_REVIEW' ||
        orderStatus === 'ORDER_UNDER_REVIEW' ||
        orderStatus === 'PENDING_REVIEW';
      if (!isOrderEventToVerify || !orderId) return;

      setActiveTransakOrderId(orderId);
      await verifyTransakOrderOnServer(orderId, { closeOnSettlement: true });
    };

    window.addEventListener('message', handleTransakMessage);
    return () => {
      window.removeEventListener('message', handleTransakMessage);
    };
  }, [activeModal, transakWidgetUrl, user, pushToast, closeCardModal, verifyTransakOrderOnServer]);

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

  const configuredTransakEvmNetworks = useMemo<TransakEvmNetwork[]>(() => {
    const netMap = platformWallets.networkAddresses || {};
    const hasPolygon = Boolean(
      (netMap.polygon || netMap.POLYGON || netMap.matic || '').trim(),
    );
    const hasBsc = Boolean(
      (netMap.bsc || netMap.BSC || netMap.bep20 || netMap.BEP20 || platformWallets.bep20Address || '').trim(),
    );
    const list: TransakEvmNetwork[] = [];
    if (hasPolygon) list.push('polygon');
    if (hasBsc) list.push('bsc');
    return list.length > 0 ? list : ['polygon'];
  }, [platformWallets]);

  useEffect(() => {
    if (receiveAsset !== 'BTC' && !configuredTransakEvmNetworks.includes(selectedTransakNet)) {
      setSelectedTransakNet(configuredTransakEvmNetworks[0]);
    }
  }, [configuredTransakEvmNetworks, selectedTransakNet, receiveAsset]);

  const resolvedTransakNetwork = useMemo<'polygon' | 'bsc' | 'mainnet'>(() => {
    if (receiveAsset === 'BTC') return 'mainnet';
    return configuredTransakEvmNetworks.includes(selectedTransakNet)
      ? selectedTransakNet
      : configuredTransakEvmNetworks[0];
  }, [receiveAsset, selectedTransakNet, configuredTransakEvmNetworks]);

  // Real-time read-only Transak options & quote check (strictly preserves EUR, never invents availability).
  useEffect(() => {
    if (!user?.uid || selectedMethod !== 'card') return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const idToken = await user.getIdToken();
        if (!idToken || cancelled) return;
        const resp = await fetch('/api/transak/options', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            fiatCurrency: payCurrency === 'AOA' ? 'USD' : payCurrency,
            fiatAmount: payCurrency === 'AOA' ? Number((numericPay * payToUsdRate).toFixed(2)) : Number(numericPay.toFixed(2)),
            cryptoCurrencyCode: receiveAsset,
            network: resolvedTransakNetwork,
            paymentMethod: preferredCardMethod,
          }),
        });
        const data = (await resp.json().catch(() => null)) as {
          ok?: boolean;
          code?: string;
          error?: string;
          environment?: 'STAGING' | 'PRODUCTION';
          environmentSource?: string;
          apiBaseUrl?: string;
          credentialsConfigured?: boolean;
          credentialsState?: 'MISSING' | 'PRESENT_UNVERIFIED' | 'API_KEY_OK' | 'KEY_ENV_MISMATCH' | 'AUTH_REJECTED';
          credentialsHintPt?: string | null;
          liveAvailable?: boolean;
          paymentOptions?: TransakLiveOption[] | null;
          quote?: TransakLiveQuote | null;
          fiatHttpStatus?: number | null;
          quoteHttpStatus?: number | null;
          quoteErrorCode?: string | null;
          quoteEndpoint?: string | null;
          cfBlocked?: boolean;
          viaProxy?: boolean;
          proxyMode?: string;
          endpointVersion?: string;
          providerError?: string | null;
          reason?: string;
        } | null;
        if (cancelled) return;
        if (!resp.ok) {
          setTransakLiveChecked(true);
          setTransakLiveOptions(null);
          setTransakLiveQuote(null);
          if (data?.code === 'ENV_CONFLICT' || data?.code === 'INVALID_ENV') {
            setTransakEnvConflict(
              toSafeErrorString(
                data.error,
                'Conflito de ambiente Transak entre servidor e frontend. Alinhe TRANSAK_ENV e VITE_TRANSAK_ENV.',
              ),
            );
            setTransakCredentialsReady(false);
            setTransakEnvSynced(true);
          }
          if (data?.providerError || data?.error) {
            setTransakLiveReason(toSafeErrorString(data.providerError || data.error, 'Erro ao consultar Transak.'));
          }
          return;
        }
        if (!data) return;
        setTransakEnvConflict(null);
        setTransakEnvSynced(true);
        if (data.environment === 'PRODUCTION' || data.environment === 'STAGING') {
          setTransakEnv(data.environment);
        }
        if (typeof data.environmentSource === 'string' && data.environmentSource) {
          setTransakEnvSource(data.environmentSource);
        }
        if (typeof data.apiBaseUrl === 'string' && data.apiBaseUrl) {
          setTransakApiBaseUrl(data.apiBaseUrl);
        }
        if (typeof data.credentialsConfigured === 'boolean') {
          setTransakCredentialsReady(data.credentialsConfigured);
        }
        if (data.credentialsState) {
          setTransakCredentialsState(data.credentialsState);
        }
        setTransakCredentialsHint(
          typeof data.credentialsHintPt === 'string' && data.credentialsHintPt
            ? data.credentialsHintPt
            : null,
        );
        setTransakLiveChecked(true);
        setTransakLiveOptions(Array.isArray(data.paymentOptions) ? data.paymentOptions : null);
        setTransakLiveQuote(data.quote || null);
        setTransakLiveReason(
          data.providerError || data.reason
            ? toSafeErrorString(data.providerError || data.reason, '')
            : null,
        );
        setTransakLiveDiag({
          fiatHttpStatus: typeof data.fiatHttpStatus === 'number' ? data.fiatHttpStatus : null,
          quoteHttpStatus: typeof data.quoteHttpStatus === 'number' ? data.quoteHttpStatus : null,
          quoteErrorCode: typeof data.quoteErrorCode === 'string' ? data.quoteErrorCode : null,
          quoteEndpoint: typeof data.quoteEndpoint === 'string' ? data.quoteEndpoint : null,
          cfBlocked: Boolean(data.cfBlocked),
          viaProxy: Boolean(data.viaProxy),
          proxyMode: typeof data.proxyMode === 'string' ? data.proxyMode : undefined,
          endpointVersion: typeof data.endpointVersion === 'string' ? data.endpointVersion : undefined,
          providerError:
            typeof data.providerError === 'string' ? data.providerError : null,
        });
      } catch {
        if (!cancelled) {
          setTransakLiveChecked(true);
          setTransakLiveOptions(null);
          setTransakLiveQuote(null);
          setTransakLiveDiag(null);
        }
      }
    }, 450);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [user, selectedMethod, payCurrency, receiveAsset, resolvedTransakNetwork, numericPay, payToUsdRate, preferredCardMethod]);

  const liveSepaAvailable = useMemo(() => {
    if (payCurrency !== 'EUR' || !transakLiveOptions) return false;
    return transakLiveOptions.some(
      (po) => po.id.toLowerCase().includes('sepa') && po.isActive,
    );
  }, [payCurrency, transakLiveOptions]);

  const liveApplePayAllowed = useMemo(() => {
    if (!canOfferApplePay) return false;
    if (!transakLiveOptions) return true; // Keep device-eligible option only when provider hasn't explicitly disabled it
    const found = transakLiveOptions.find((po) => po.id.toLowerCase().includes('apple'));
    return found ? found.isActive : false;
  }, [canOfferApplePay, transakLiveOptions]);

  useEffect(() => {
    if (preferredCardMethod === 'sepa_bank_transfer' && !liveSepaAvailable) {
      setPreferredCardMethod('credit_debit_card');
    } else if (preferredCardMethod === 'apple_pay' && !liveApplePayAllowed) {
      setPreferredCardMethod('credit_debit_card');
    }
  }, [preferredCardMethod, liveSepaAvailable, liveApplePayAllowed]);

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

  const startTransakCardCheckout = async () => {
    if (cardSessionLoading) return;
    const check = validateCardPreconditions();
    if (!check || !user?.uid) return;

    if (transakEnvConflict) {
      setCardError(transakEnvConflict);
      pushToast({
        type: 'error',
        title: 'Conflito de ambiente Transak',
        description: transakEnvConflict,
      });
      return;
    }

    if (transakEnv === 'PRODUCTION' && transakCredentialsReady === false) {
      const msg =
        'Checkout Transak em PRODUCTION bloqueado: credenciais LIVE (VITE_TRANSAK_API_KEY / TRANSAK_API_SECRET) ausentes no servidor.';
      setCardError(msg);
      pushToast({
        type: 'error',
        title: 'Configuração LIVE pendente',
        description: msg,
      });
      return;
    }

    if (
      transakCredentialsState === 'KEY_ENV_MISMATCH' ||
      transakCredentialsState === 'AUTH_REJECTED'
    ) {
      const msg =
        transakCredentialsHint ||
        `Checkout Transak em ${transakEnv} bloqueado: a API oficial rejeitou as credenciais configuradas.`;
      setCardError(msg);
      pushToast({
        type: 'error',
        title: 'Credenciais incompatíveis',
        description: msg,
      });
      return;
    }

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

      const effectiveMethod: CardEntryPreference =
        preferredCardMethod === 'sepa_bank_transfer' && liveSepaAvailable
          ? 'sepa_bank_transfer'
          : preferredCardMethod === 'apple_pay' && liveApplePayAllowed
          ? 'apple_pay'
          : 'credit_debit_card';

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
          preferredPaymentMethod: effectiveMethod,
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        code?: string;
        environment?: 'STAGING' | 'PRODUCTION';
        environmentSource?: string;
        widgetUrl?: string;
        error?: unknown;
      };

      if (payload?.environment === 'PRODUCTION' || payload?.environment === 'STAGING') {
        setTransakEnv(payload.environment);
        setTransakEnvSynced(true);
      }
      if (typeof payload?.environmentSource === 'string' && payload.environmentSource) {
        setTransakEnvSource(payload.environmentSource);
      }
      if (payload?.code === 'KEY_ENV_MISMATCH') {
        const mismatchMsg = toSafeErrorString(
          payload?.error,
          `Credenciais Transak incompatíveis com ${transakEnv}.`,
        );
        setTransakCredentialsState('KEY_ENV_MISMATCH');
        setTransakCredentialsHint(mismatchMsg);
      }
      if (payload?.code === 'ENV_CONFLICT' || payload?.code === 'INVALID_ENV') {
        setTransakEnvConflict(
          toSafeErrorString(
            payload?.error,
            'Conflito crítico de ambiente Transak entre frontend e backend.',
          ),
        );
      }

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

      const effectiveEnv: 'STAGING' | 'PRODUCTION' =
        payload.environment === 'PRODUCTION' || payload.environment === 'STAGING'
          ? payload.environment
          : transakEnv;
      const expectedOrigin =
        effectiveEnv === 'PRODUCTION'
          ? 'https://global.transak.com'
          : 'https://global-stg.transak.com';
      const actualOrigin = new URL(safeUrl).origin;
      if (actualOrigin !== expectedOrigin) {
        throw new Error(
          `Segurança: URL de checkout (${actualOrigin}) incompatível com o ambiente ${effectiveEnv}.`,
        );
      }

      confirmingOrdersRef.current.clear();
      setActiveTransakOrderId(null);
      setTransakSessionEnv(effectiveEnv);
      setTransakWidgetUrl(safeUrl);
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

  // Reset MoonPay network selection whenever the target asset changes so we never carry over an incompatible network
  useEffect(() => {
    setMoonpaySelectedNet(null);
    setMoonpayLiveQuote(null);
    setMoonpayError(null);
  }, [receiveAsset]);

  // Real-time read-only MoonPay options & quote check
  useEffect(() => {
    if (!user?.uid || selectedMethod !== 'moonpay') return;
    if (receiveAsset === 'BTC') {
      setMoonpayLiveNetworks([]);
      setMoonpayUnavailableNetworks([]);
      setMoonpayAlternativeOptions([]);
      setMoonpayLiveQuote(null);
      setMoonpayAvailableMethods([]);
      setMoonpayProviderError(null);
      setMoonpayLiveChecked(true);
      setMoonpayLiveDiag({ currenciesHttpStatus: null, quoteHttpStatus: null, liveAvailable: false });
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const idToken = await user.getIdToken();
        if (!idToken || cancelled) return;
        const resp = await fetch('/api/moonpay/options', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            fiatCurrency: payCurrency === 'AOA' ? 'USD' : payCurrency,
            fiatAmount:
              payCurrency === 'AOA'
                ? Number((numericPay * payToUsdRate).toFixed(2))
                : Number(numericPay.toFixed(2)),
            asset: receiveAsset,
            ...(moonpaySelectedNet ? { network: moonpaySelectedNet } : {}),
            paymentMethod: moonpayPaymentMethod,
          }),
        });
        if (!resp.ok || cancelled) {
          if (!cancelled) {
            setMoonpayLiveChecked(true);
            setMoonpayLiveNetworks([]);
            setMoonpayUnavailableNetworks([]);
            setMoonpayAlternativeOptions([]);
            setMoonpayLiveQuote(null);
            setMoonpayAvailableMethods([]);
            setMoonpayProviderError(`Não foi possível consultar a disponibilidade MoonPay (HTTP ${resp.status}).`);
            setMoonpayLiveDiag({ currenciesHttpStatus: resp.status, quoteHttpStatus: null, liveAvailable: false });
          }
          return;
        }
        const data = (await resp.json().catch(() => null)) as {
          environment?: 'SANDBOX' | 'PRODUCTION';
          configured?: boolean;
          liveAvailable?: boolean;
          currenciesHttpStatus?: number | null;
          quoteHttpStatus?: number | null;
          supportedNetworks?: MoonPayNetworkOption[];
          unavailableNetworks?: MoonPayNetworkOption[];
          alternativeOptions?: MoonPayAlternativeOption[];
          selectedNetwork?: MoonPayNetworkChoice | null;
          availablePaymentMethods?: CardEntryPreference[];
          quote?: MoonPayLiveQuote | null;
          providerError?: string | null;
        } | null;
        if (!data || cancelled) return;
        setMoonpayLiveChecked(true);
        if (data.environment === 'PRODUCTION' || data.environment === 'SANDBOX') {
          setMoonpayEnv(data.environment);
        }
        setMoonpayConfigured(Boolean(data.configured));
        const nets = Array.isArray(data.supportedNetworks) ? data.supportedNetworks : [];
        const unavail = Array.isArray(data.unavailableNetworks) ? data.unavailableNetworks : [];
        const alts = Array.isArray(data.alternativeOptions) ? data.alternativeOptions : [];
        setMoonpayLiveNetworks(nets);
        setMoonpayUnavailableNetworks(unavail);
        setMoonpayAlternativeOptions(alts);
        if (data.selectedNetwork && nets.some((n) => n.network === data.selectedNetwork)) {
          setMoonpaySelectedNet(data.selectedNetwork);
        } else {
          setMoonpaySelectedNet(null);
        }
        setMoonpayAvailableMethods(
          Array.isArray(data.availablePaymentMethods) ? data.availablePaymentMethods : [],
        );
        setMoonpayLiveQuote(data.quote || null);
        setMoonpayProviderError(data.providerError || null);
        setMoonpayLiveDiag({
          currenciesHttpStatus: typeof data.currenciesHttpStatus === 'number' ? data.currenciesHttpStatus : null,
          quoteHttpStatus: typeof data.quoteHttpStatus === 'number' ? data.quoteHttpStatus : null,
          liveAvailable: Boolean(data.liveAvailable),
        });
      } catch {
        if (!cancelled) {
          setMoonpayLiveChecked(true);
          setMoonpayLiveNetworks([]);
          setMoonpayUnavailableNetworks([]);
          setMoonpayLiveQuote(null);
          setMoonpayAvailableMethods([]);
          setMoonpayProviderError('Falha de rede ao consultar disponibilidade oficial na MoonPay.');
          setMoonpayLiveDiag({ currenciesHttpStatus: null, quoteHttpStatus: null, liveAvailable: false });
        }
      }
    }, 450);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [user, selectedMethod, payCurrency, receiveAsset, moonpaySelectedNet, numericPay, payToUsdRate, moonpayPaymentMethod]);

  const verifyMoonPayOrderOnServer = useCallback(
    async (externalTransactionId: string, opts?: { closeOnSettlement?: boolean; silentPending?: boolean }) => {
      if (!externalTransactionId || !user?.uid) return;
      if (confirmingMoonPayRef.current.has(externalTransactionId)) return;
      confirmingMoonPayRef.current.add(externalTransactionId);
      if (!opts?.silentPending) {
        setConfirmingMoonPayOrder(true);
        setMoonpayError(null);
      }
      try {
        const idToken = await user.getIdToken(true);
        const resp = await fetch('/api/moonpay/confirm-order', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ externalTransactionId }),
        });
        const result = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          credited?: boolean;
          completed?: boolean;
          quarantined?: boolean;
          amount?: number;
          asset?: string;
          networkCode?: string;
          status?: string;
          moonpayStatus?: string;
          message?: string;
          error?: unknown;
        };
        if (!resp.ok || !result.ok) {
          if (!opts?.silentPending) {
            throw new Error(
              toSafeErrorString(
                result.error,
                resp.status === 404
                  ? 'A ordem ainda não foi registada pela MoonPay. Conclua o pagamento e clique em Verificar agora.'
                  : `Falha ao validar ordem MoonPay (HTTP ${resp.status}).`,
              ),
            );
          }
          return;
        }
        if (result.completed && result.credited) {
          if (opts?.closeOnSettlement !== false) {
            setMoonpayWidgetUrl(null);
            setActiveMoonPayExtId(null);
            setActiveModal((prev) => (prev === 'moonpay' ? null : prev));
          }
          pushToast({
            type: result.quarantined ? 'warning' : 'success',
            title: result.quarantined ? 'Depósito em reserva preventiva' : 'Depósito MoonPay confirmado!',
            description:
              result.message ||
              `Saldo creditado: ${result.amount ?? ''} ${result.asset || 'USDT'}${result.networkCode ? ` (${result.networkCode})` : ''}.`,
          });
        } else if (
          result.status === 'failed' ||
          result.status === 'cancelled' ||
          result.status === 'expired' ||
          result.status === 'refunded'
        ) {
          const failMsg = result.message || 'Pagamento não concluído na MoonPay. Nenhum valor foi creditado.';
          setMoonpayWidgetUrl(null);
          setActiveMoonPayExtId(null);
          setActiveModal((prev) => (prev === 'moonpay' ? null : prev));
          setMoonpayError(failMsg);
          pushToast({ type: 'error', title: `Estado: ${statusLabelPt(result.status)}`, description: failMsg });
        } else if (!opts?.silentPending) {
          pushToast({
            type: 'info',
            title: 'Ordem em processamento',
            description:
              result.message ||
              `Estado atual na MoonPay: ${result.moonpayStatus || result.status || 'pending'}. O crédito ocorre apenas após confirmação on-chain.`,
          });
        }
      } catch (err) {
        if (!opts?.silentPending) {
          const msg = toSafeErrorString(err, 'Não foi possível validar o estado oficial na MoonPay.');
          setMoonpayError(msg);
          pushToast({ type: 'error', title: 'Falha na validação MoonPay', description: msg });
        }
      } finally {
        confirmingMoonPayRef.current.delete(externalTransactionId);
        if (!opts?.silentPending) setConfirmingMoonPayOrder(false);
      }
    },
    [user, pushToast],
  );

  // Origin-checked postMessage trigger + periodic read-only server verification while MoonPay modal is open.
  // Never trusts frontend payloads to credit balances; always queries MoonPay API via /api/moonpay/confirm-order.
  useEffect(() => {
    if (activeModal !== 'moonpay' || !activeMoonPayExtId || !user?.uid) return;
    const extId = activeMoonPayExtId;

    const handleMoonPayMessage = (event: MessageEvent) => {
      if (!MOONPAY_WIDGET_ORIGINS.has(event.origin)) return;
      void verifyMoonPayOrderOnServer(extId, { closeOnSettlement: true, silentPending: true });
    };

    window.addEventListener('message', handleMoonPayMessage);
    const pollTimer = window.setInterval(() => {
      void verifyMoonPayOrderOnServer(extId, { closeOnSettlement: true, silentPending: true });
    }, 12000);

    return () => {
      window.removeEventListener('message', handleMoonPayMessage);
      window.clearInterval(pollTimer);
    };
  }, [activeModal, activeMoonPayExtId, user?.uid, verifyMoonPayOrderOnServer]);

  const startMoonPayCheckout = async () => {
    if (moonpaySessionLoading) return;
    if (!user?.uid) {
      const msg = 'Inicie sessão na sua conta para continuar com a MoonPay.';
      setMoonpayError(msg);
      pushToast({ type: 'error', title: 'Sessão necessária', description: msg });
      return;
    }
    if (receiveAsset === 'BTC') {
      const msg = 'A integração MoonPay desta conta está habilitada para USDT e USDC.';
      setMoonpayError(msg);
      pushToast({ type: 'warning', title: 'Ativo não habilitado', description: msg });
      return;
    }
    if (
      !moonpayConfigured ||
      !moonpayLiveDiag?.liveAvailable ||
      !moonpaySelectedNet ||
      !moonpayLiveNetworks.some((n) => n.network === moonpaySelectedNet)
    ) {
      const msg =
        moonpayProviderError ||
        `Nenhuma rede compatível confirmada para ${receiveAsset} na MoonPay (${moonpayEnv}).`;
      setMoonpayError(msg);
      pushToast({ type: 'warning', title: 'Rede indisponível na MoonPay', description: msg });
      return;
    }
    const fiatCurrency = payCurrency === 'AOA' ? 'USD' : payCurrency;
    const fiatAmount =
      payCurrency === 'AOA'
        ? Number((numericPay * payToUsdRate).toFixed(2))
        : Number(numericPay.toFixed(2));
    if (fiatAmount < 20) {
      const msg = `O valor mínimo para pagamento na MoonPay é 20 ${fiatCurrency} (atual: ${fiatAmount.toFixed(2)} ${fiatCurrency}).`;
      setMoonpayError(msg);
      pushToast({ type: 'warning', title: 'Valor mínimo MoonPay', description: msg });
      return;
    }

    setMoonpayError(null);
    setMoonpaySessionLoading(true);
    try {
      const idToken = await user.getIdToken(true);
      const response = await fetch('/api/moonpay/create-url', {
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
          asset: receiveAsset,
          network: moonpaySelectedNet,
          paymentMethod: moonpayPaymentMethod,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        url?: string;
        environment?: 'SANDBOX' | 'PRODUCTION';
        externalTransactionId?: string;
        error?: unknown;
      };
      if (!response.ok || !payload?.url) {
        throw new Error(
          toSafeErrorString(payload?.error, `Falha ao gerar checkout MoonPay (HTTP ${response.status}).`),
        );
      }
      const safeUrl = getAllowedWidgetUrl(payload.url, MOONPAY_WIDGET_ORIGINS);
      if (!safeUrl) {
        throw new Error('A API não devolveu uma URL segura válida para o checkout MoonPay.');
      }
      if (payload.environment === 'PRODUCTION' || payload.environment === 'SANDBOX') {
        setMoonpayEnv(payload.environment);
      }
      setActiveMoonPayExtId(payload.externalTransactionId || null);
      setMoonpayWidgetUrl(safeUrl);
      setActiveModal('moonpay');
    } catch (err) {
      const msg = toSafeErrorString(err, 'Não foi possível iniciar o checkout MoonPay.');
      setMoonpayError(msg);
      pushToast({ type: 'error', title: 'Erro ao iniciar MoonPay', description: msg });
    } finally {
      setMoonpaySessionLoading(false);
    }
  };

  const handleContinue = async () => {
    if (cardSessionLoading || moonpaySessionLoading) return;
    setCardError(null);
    setMoonpayError(null);

    if (numericPay <= 0) {
      pushToast({ type: 'warning', title: 'Insira um valor válido para continuar.' });
      return;
    }

    if (selectedMethod === 'card') {
      await startTransakCardCheckout();
      return;
    }

    if (selectedMethod === 'moonpay') {
      await startMoonPayCheckout();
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
          {/* Opção 1: Credit / Debit Card (Transak) */}
          <button
            type="button"
            onClick={() => {
              setSelectedMethod('card');
              setCardError(null);
            }}
            className={`w-full p-4 flex items-center justify-between text-left transition ${
              selectedMethod === 'card' ? 'bg-[#1C1C1C]/60' : 'hover:bg-[#1A1A1A]/40'
            }`}
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-11 h-11 rounded-2xl bg-rose-950/40 border border-rose-500/30 flex items-center justify-center text-rose-400 shrink-0">
                <CreditCard className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-white truncate">Credit/Debit Card</p>
                <p className="text-xs text-zinc-400 truncate">
                  {canOfferApplePay
                    ? 'Visa / Mastercard ou Apple Pay via Transak (3DS2)'
                    : 'Visa / Mastercard via Transak (3DS2 · USDT / USDC)'}
                </p>
              </div>
            </div>

            <div className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
              selectedMethod === 'card' ? 'border-white bg-white text-black' : 'border-[#333333] bg-[#1A1A1A]'
            }`}>
              {selectedMethod === 'card' && <Check className="w-3 h-3 stroke-[3]" />}
            </div>
          </button>

          {selectedMethod === 'card' && (
            <div className="px-4 py-3.5 bg-[#101010] border-t border-[#1F1F1F] space-y-3">
              {/* Estado real do ambiente Transak sincronizado com o backend */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                <span className="uppercase font-semibold tracking-wider text-zinc-400">
                  Ambiente Transak
                </span>
                {transakEnvConflict ? (
                  <span className="px-1.5 py-0.5 rounded font-mono font-bold uppercase bg-red-500/15 text-red-400 border border-red-500/30">
                    ERRO / CONFLITO
                  </span>
                ) : !transakEnvSynced ? (
                  <span className="px-1.5 py-0.5 rounded font-mono font-semibold uppercase bg-zinc-800 text-zinc-300 border border-zinc-700">
                    A verificar servidor...
                  </span>
                ) : transakEnv === 'PRODUCTION' ? (
                  <span className="px-1.5 py-0.5 rounded font-mono font-bold uppercase bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                    PRODUCTION
                  </span>
                ) : (
                  <span className="px-1.5 py-0.5 rounded font-mono font-bold uppercase bg-amber-500/15 text-amber-400 border border-amber-500/30">
                    STAGING
                  </span>
                )}
              </div>

              {transakEnvConflict && (
                <div className="rounded-xl bg-red-950/35 border border-red-500/35 px-3 py-2 text-[11px] text-red-200 flex items-start gap-2">
                  <AlertCircle className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" />
                  <span>{transakEnvConflict}</span>
                </div>
              )}

              {!transakEnvConflict && transakEnv === 'PRODUCTION' && transakCredentialsReady === false && (
                <div className="rounded-xl bg-amber-950/35 border border-amber-500/35 px-3 py-2 text-[11px] text-amber-200 flex items-start gap-2">
                  <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                  <span>
                    Checkout <strong>PRODUCTION</strong> bloqueado: credenciais LIVE (
                    <span className="font-mono">VITE_TRANSAK_API_KEY</span> /{' '}
                    <span className="font-mono">TRANSAK_API_SECRET</span>) ainda não estão configuradas no servidor.
                  </span>
                </div>
              )}

              {!transakEnvConflict &&
                (transakCredentialsState === 'KEY_ENV_MISMATCH' ||
                  transakCredentialsState === 'AUTH_REJECTED') && (
                  <div className="rounded-xl bg-red-950/35 border border-red-500/35 px-3 py-2 text-[11px] text-red-200 flex items-start gap-2 break-words">
                    <AlertCircle className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" />
                    <span>
                      {transakCredentialsHint ||
                        `Checkout ${transakEnv} bloqueado: a API oficial da Transak rejeitou as credenciais configuradas.`}
                    </span>
                  </div>
                )}

              {/* Seleção de rede suportada pela Transak (TRON/TRC20 não é enviado para checkout EVM) */}
              {receiveAsset !== 'BTC' && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] text-zinc-400">
                    <span className="uppercase font-semibold tracking-wider">Rede de liquidação (Transak)</span>
                    <span className="font-mono text-zinc-500">
                      {resolvedTransakNetwork === 'bsc' ? 'BEP20' : 'POLYGON'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {configuredTransakEvmNetworks.map((net) => (
                      <button
                        key={net}
                        type="button"
                        onClick={() => setSelectedTransakNet(net)}
                        className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold border transition ${
                          resolvedTransakNetwork === net
                            ? 'bg-white text-black border-white'
                            : 'bg-[#181818] text-zinc-300 border-[#2C2C2C] hover:border-zinc-500'
                        }`}
                      >
                        {net === 'bsc' ? 'BNB Smart Chain (BEP20)' : 'Polygon'}
                      </button>
                    ))}
                  </div>
                  <p className="text-[10px] text-zinc-500">
                    TRON (TRC20) não é suportado pelo checkout EVM da Transak — para TRC20 use «Cripto Multi-Rede».
                  </p>
                </div>
              )}

              {/* Opções de entrada dentro da Transak (apenas métodos realmente suportados/confirmados) */}
              {(liveApplePayAllowed || liveSepaAvailable) && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPreferredCardMethod('credit_debit_card')}
                    className={`flex-1 min-w-[120px] py-2 px-3 rounded-xl text-xs font-semibold border transition ${
                      preferredCardMethod === 'credit_debit_card'
                        ? 'bg-white text-black border-white'
                        : 'bg-[#181818] text-zinc-300 border-[#2C2C2C] hover:border-zinc-500'
                    }`}
                  >
                    Cartão Visa / Mastercard
                  </button>
                  {liveApplePayAllowed && (
                    <button
                      type="button"
                      onClick={() => setPreferredCardMethod('apple_pay')}
                      className={`flex-1 min-w-[100px] py-2 px-3 rounded-xl text-xs font-semibold border transition ${
                        preferredCardMethod === 'apple_pay'
                          ? 'bg-white text-black border-white'
                          : 'bg-[#181818] text-zinc-300 border-[#2C2C2C] hover:border-zinc-500'
                      }`}
                    >
                      Apple Pay
                    </button>
                  )}
                  {liveSepaAvailable && (
                    <button
                      type="button"
                      onClick={() => setPreferredCardMethod('sepa_bank_transfer')}
                      className={`flex-1 min-w-[100px] py-2 px-3 rounded-xl text-xs font-semibold border transition ${
                        preferredCardMethod === 'sepa_bank_transfer'
                          ? 'bg-white text-black border-white'
                          : 'bg-[#181818] text-zinc-300 border-[#2C2C2C] hover:border-zinc-500'
                      }`}
                    >
                      SEPA (EUR)
                    </button>
                  )}
                </div>
              )}

              {/* Cotação oficial Transak quando disponível em tempo real */}
              {transakLiveQuote && (
                <div className="rounded-xl bg-[#161616] border border-emerald-500/25 px-3 py-2 text-[11px] space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-emerald-300 font-semibold">Cotação Transak ao vivo</span>
                    <span className="font-mono text-white font-semibold">
                      ≈ {transakLiveQuote.cryptoAmount} {transakLiveQuote.cryptoCurrency}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-zinc-400 font-mono">
                    <span>Taxa total: {transakLiveQuote.totalFee.toFixed(2)} {transakLiveQuote.fiatCurrency}</span>
                    <span>1 {transakLiveQuote.cryptoCurrency} ≈ {transakLiveQuote.conversionPrice ? (1 / transakLiveQuote.conversionPrice).toFixed(4) : '—'} {transakLiveQuote.fiatCurrency}</span>
                  </div>
                </div>
              )}

              <div className="flex items-start gap-2 text-[11px] leading-relaxed text-zinc-400">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                <span>
                  A moeda <strong>{payCurrency === 'AOA' ? 'USD (AOA não suportado na Transak)' : payCurrency}</strong> é preservada no checkout seguro da Transak. Dados do cartão, cartões guardados (quando disponíveis), novo cartão e autenticação 3DS2 ocorrem exclusivamente na Transak.
                  {transakLiveChecked && !transakLiveOptions
                    ? ' Nota: estimativa local apresentada; taxas e disponibilidade real de Visa/Mastercard, Apple Pay e SEPA são confirmadas pelo checkout Transak.'
                    : ''}
                </span>
              </div>
            </div>
          )}

          {/* Opção 2: MoonPay (independente, ao lado da Transak) */}
          <button
            type="button"
            onClick={() => {
              setSelectedMethod('moonpay');
              setMoonpayError(null);
            }}
            className={`w-full p-4 flex items-center justify-between text-left transition ${
              selectedMethod === 'moonpay' ? 'bg-[#1C1C1C]/60' : 'hover:bg-[#1A1A1A]/40'
            }`}
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-11 h-11 rounded-2xl bg-violet-950/50 border border-violet-500/30 flex items-center justify-center text-violet-300 shrink-0">
                <CreditCard className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-white truncate">2. MoonPay</p>
                <p className="text-xs text-zinc-400 truncate">
                  Visa / Mastercard{payCurrency === 'EUR' ? ' / SEPA' : ''} via MoonPay ({moonpayEnv})
                </p>
              </div>
            </div>

            <div className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
              selectedMethod === 'moonpay' ? 'border-white bg-white text-black' : 'border-[#333333] bg-[#1A1A1A]'
            }`}>
              {selectedMethod === 'moonpay' && <Check className="w-3 h-3 stroke-[3]" />}
            </div>
          </button>

          {selectedMethod === 'moonpay' && (
            <div className="px-4 py-3.5 bg-[#101010] border-t border-[#1F1F1F] space-y-3">
              {receiveAsset === 'BTC' ? (
                <div className="rounded-xl bg-amber-950/25 border border-amber-500/30 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] text-amber-200">
                    A MoonPay nesta plataforma está configurada para compras de USDT e USDC.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setReceiveAsset('USDC');
                      setMoonpayError(null);
                    }}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white/10 hover:bg-white/20 text-white border border-white/20 transition shrink-0"
                  >
                    Mudar para USDC
                  </button>
                </div>
              ) : (
                <>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-[10px] text-zinc-400">
                      <span className="uppercase font-semibold tracking-wider">Rede de liquidação (MoonPay)</span>
                      <span className="font-mono text-zinc-500">
                        {moonpaySelectedNet ? MOONPAY_NET_BADGE[moonpaySelectedNet] : '—'}
                      </span>
                    </div>
                    {moonpayLiveNetworks.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-2">
                        {moonpayLiveNetworks.map((net) => (
                          <button
                            key={net.network}
                            type="button"
                            onClick={() => {
                              setMoonpaySelectedNet(net.network);
                              setMoonpayError(null);
                            }}
                            className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold border transition ${
                              moonpaySelectedNet === net.network
                                ? 'bg-white text-black border-white'
                                : 'bg-[#181818] text-zinc-300 border-[#2C2C2C] hover:border-zinc-500'
                            }`}
                          >
                            {net.label}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div className="rounded-xl bg-amber-950/25 border border-amber-500/30 px-3 py-2 space-y-2">
                        <p className="text-[11px] text-amber-200 leading-relaxed">
                          {moonpayLiveChecked
                            ? moonpayProviderError || `Nenhuma rede disponível para ${receiveAsset} na MoonPay (${moonpayEnv}).`
                            : 'A verificar redes e disponibilidade oficial na API da MoonPay...'}
                        </p>
                        {moonpayLiveChecked &&
                          moonpayAlternativeOptions.some((a) => a.asset !== receiveAsset) && (
                            <div className="flex flex-wrap items-center gap-2 pt-0.5">
                              {Array.from(
                                new Set(
                                  moonpayAlternativeOptions
                                    .filter((a) => a.asset !== receiveAsset)
                                    .map((a) => a.asset),
                                ),
                              ).map((altAsset) => {
                                const matching = moonpayAlternativeOptions.filter((a) => a.asset === altAsset);
                                const hasWallet = matching.some((a) => a.walletConfigured);
                                return (
                                  <button
                                    key={altAsset}
                                    type="button"
                                    onClick={() => {
                                      setReceiveAsset(altAsset);
                                      setMoonpayError(null);
                                    }}
                                    className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white/10 hover:bg-white/20 text-white border border-white/20 transition"
                                  >
                                    Mudar para {altAsset} ({matching.map((m) => m.code).join(' / ')})
                                    {hasWallet ? '' : ' · requer carteira'}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                      </div>
                    )}

                    {moonpayLiveChecked && moonpayUnavailableNetworks.length > 0 && (
                      <div className="space-y-1 pt-1">
                        <p className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">
                          Redes indisponíveis em {moonpayEnv}
                        </p>
                        <div className="space-y-1">
                          {moonpayUnavailableNetworks.map((net) => (
                            <div
                              key={`${net.network}-${net.currencyCode}`}
                              className="flex items-start justify-between gap-2 rounded-lg bg-[#141414] border border-[#232323] px-2.5 py-1.5 text-[10px] text-zinc-500"
                            >
                              <span className="font-semibold text-zinc-400 shrink-0">
                                {net.label} ({net.currencyCode})
                              </span>
                              <span className="text-right leading-snug">
                                {net.reasonCode === 'sandbox_unsupported'
                                  ? 'Não suportado no Sandbox'
                                  : net.reasonCode === 'live_unsupported'
                                  ? 'Não suportado em Produção'
                                  : net.reasonCode === 'wallet_not_configured'
                                  ? 'Sem carteira de custódia'
                                  : net.reasonCode === 'suspended'
                                  ? 'Suspenso pela MoonPay'
                                  : net.reasonCode === 'not_listed'
                                  ? 'Inexistente na MoonPay'
                                  : 'API indisponível'}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {moonpayAvailableMethods.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      {moonpayAvailableMethods.includes('credit_debit_card') && (
                        <button
                          type="button"
                          onClick={() => setMoonpayPaymentMethod('credit_debit_card')}
                          className={`flex-1 min-w-[120px] py-2 px-3 rounded-xl text-xs font-semibold border transition ${
                            moonpayPaymentMethod === 'credit_debit_card'
                              ? 'bg-white text-black border-white'
                              : 'bg-[#181818] text-zinc-300 border-[#2C2C2C] hover:border-zinc-500'
                          }`}
                        >
                          Visa / Mastercard
                        </button>
                      )}
                      {moonpayAvailableMethods.includes('apple_pay') && canOfferApplePay && (
                        <button
                          type="button"
                          onClick={() => setMoonpayPaymentMethod('apple_pay')}
                          className={`flex-1 min-w-[100px] py-2 px-3 rounded-xl text-xs font-semibold border transition ${
                            moonpayPaymentMethod === 'apple_pay'
                              ? 'bg-white text-black border-white'
                              : 'bg-[#181818] text-zinc-300 border-[#2C2C2C] hover:border-zinc-500'
                          }`}
                        >
                          Apple Pay
                        </button>
                      )}
                      {moonpayAvailableMethods.includes('sepa_bank_transfer') && payCurrency === 'EUR' && (
                        <button
                          type="button"
                          onClick={() => setMoonpayPaymentMethod('sepa_bank_transfer')}
                          className={`flex-1 min-w-[100px] py-2 px-3 rounded-xl text-xs font-semibold border transition ${
                            moonpayPaymentMethod === 'sepa_bank_transfer'
                              ? 'bg-white text-black border-white'
                              : 'bg-[#181818] text-zinc-300 border-[#2C2C2C] hover:border-zinc-500'
                          }`}
                        >
                          SEPA (EUR)
                        </button>
                      )}
                    </div>
                  )}

                  {moonpayLiveQuote && (
                    <div className="rounded-xl bg-[#161616] border border-violet-500/25 px-3 py-2 text-[11px] space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-violet-300 font-semibold">Cotação MoonPay ao vivo</span>
                        <span className="font-mono text-white font-semibold">
                          ≈ {moonpayLiveQuote.quoteCurrencyAmount} {receiveAsset}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-zinc-400 font-mono">
                        <span>
                          Taxa: {(moonpayLiveQuote.feeAmount + moonpayLiveQuote.extraFeeAmount).toFixed(2)} {moonpayLiveQuote.baseCurrencyCode}
                        </span>
                        <span>
                          Rede: {moonpayLiveQuote.networkFeeAmount.toFixed(2)} {moonpayLiveQuote.baseCurrencyCode}
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="flex items-start gap-2 text-[11px] leading-relaxed text-zinc-400">
                    <ShieldCheck className="w-3.5 h-3.5 text-violet-400 shrink-0 mt-0.5" />
                    <span>
                      Checkout oficial assinado da MoonPay ({moonpayEnv}). O saldo só é creditado após confirmação oficial do pagamento e entrega on-chain (cryptoTransactionId).
                    </span>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Opção 3: Cripto Multi-Rede */}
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

        <div className="text-center pt-2 space-y-2">
          <button
            type="button"
            aria-expanded={showMoreMethodDetails}
            aria-controls="deposit-methods-details"
            onClick={() => setShowMoreMethodDetails((v) => !v)}
            className="text-xs font-semibold text-zinc-400 hover:text-white transition"
          >
            {showMoreMethodDetails ? 'Ver menos ⌃' : 'Ver mais ⌄'}
          </button>
          {showMoreMethodDetails && (
            <div
              id="deposit-methods-details"
              className="rounded-2xl bg-[#121212] border border-[#242424] p-4 text-left text-[11px] text-zinc-400 space-y-2 break-words overflow-hidden"
            >
              <p className="font-semibold text-white">Compatibilidade real de redes e métodos</p>
              <p>
                •{' '}
                <strong>
                  Transak ({transakEnvSynced ? transakEnv : `${transakEnv} · pendente`}
                  {transakEnvSynced ? ` · fonte: ${transakEnvSource}` : ''}
                  {transakCredentialsState === 'KEY_ENV_MISMATCH'
                    ? ` · chave incompatível com ${transakEnv}`
                    : transakCredentialsState === 'AUTH_REJECTED'
                      ? ' · credenciais rejeitadas'
                      : transakCredentialsState === 'MISSING' || transakCredentialsReady === false
                        ? ' · credenciais pendentes'
                        : transakCredentialsState === 'API_KEY_OK'
                          ? ' · chave aceite na API pública'
                          : transakCredentialsReady === true
                            ? ' · credenciais presentes (não validadas)'
                            : ''}
                  ):
                </strong>{' '}
                {transakApiBaseUrl ? `[${transakApiBaseUrl}] ` : ''}
                preserva {payCurrency === 'AOA' ? 'USD (AOA não suportado)' : payCurrency} → {receiveAsset}. Redes configuradas: {configuredTransakEvmNetworks.map((n) => (n === 'bsc' ? 'BNB Smart Chain (BEP20)' : 'Polygon')).join(', ')}{receiveAsset === 'BTC' ? ' / Bitcoin Mainnet' : ''}.
              </p>
              <p>• <strong>TRON (TRC20):</strong> disponível exclusivamente em «Cripto Multi-Rede» (não suportado no checkout EVM da Transak).</p>
              <p>• <strong>SEPA &amp; Apple Pay na Transak:</strong> exibidos automaticamente apenas quando confirmados ativos para {payCurrency === 'AOA' ? 'USD' : payCurrency} na conta Transak.</p>
              {transakLiveDiag && (
                <p className="text-zinc-300">
                  • Diagnóstico API ({transakLiveDiag.endpointVersion || 'v1'}): moedas HTTP {transakLiveDiag.fiatHttpStatus ?? '—'} · cotação HTTP {transakLiveDiag.quoteHttpStatus ?? '—'}{transakLiveDiag.quoteErrorCode ? ` (${transakLiveDiag.quoteErrorCode})` : ''}{transakLiveDiag.quoteEndpoint ? ` [${transakLiveDiag.quoteEndpoint}]` : ''} · via proxy: {transakLiveDiag.viaProxy ? `sim (${transakLiveDiag.proxyMode || 'proxy'})` : 'não'}{transakLiveDiag.cfBlocked ? ' · bloqueio Cloudflare ativo' : ''}.
                </p>
              )}
              {transakCredentialsHint && (
                <p className="text-red-300/95">• Estado das credenciais: {transakCredentialsHint}</p>
              )}
              {transakLiveReason && (
                <p className="text-amber-300/90">• Estado da consulta ao vivo: {transakLiveReason}</p>
              )}
              {moonpayLiveDiag && (
                <p className="text-zinc-300">
                  • Diagnóstico MoonPay ({moonpayEnv}): configurado: {moonpayConfigured ? 'sim' : 'não'} · moedas HTTP {moonpayLiveDiag.currenciesHttpStatus ?? '—'} · cotação HTTP {moonpayLiveDiag.quoteHttpStatus ?? '—'} · disponível: {moonpayLiveDiag.liveAvailable ? 'sim' : 'não'}.
                </p>
              )}
              <p>• <strong>Transferência Bancária Manual (SEPA EUR / Angola AOA):</strong> disponível em «Bank Transfer» com comprovativo e validação financeira.</p>
            </div>
          )}
        </div>
      </div>

      {/* 3. ALERTA DE ERRO DISCRETO & BOTÃO INFERIOR FIXO */}
      <div className="pt-4 space-y-3">
        {cardError && selectedMethod === 'card' && (
          <div
            role="alert"
            className="rounded-2xl bg-[#141414] border border-red-500/40 px-4 py-3 space-y-2.5 text-xs"
          >
            <div className="flex items-start justify-between gap-3">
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
            <div className="pl-6">
              <button
                type="button"
                disabled={cardSessionLoading || numericPay <= 0}
                onClick={() => {
                  void startTransakCardCheckout();
                }}
                className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-white hover:text-zinc-200 underline underline-offset-2 disabled:opacity-50"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Tentar novamente com nova sessão segura</span>
              </button>
            </div>
          </div>
        )}

        {moonpayError && selectedMethod === 'moonpay' && (
          <div
            role="alert"
            className="rounded-2xl bg-[#141414] border border-red-500/40 px-4 py-3 space-y-2.5 text-xs"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 text-red-300">
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <span>{moonpayError}</span>
              </div>
              <button
                type="button"
                onClick={() => setMoonpayError(null)}
                className="text-zinc-500 hover:text-white shrink-0"
                aria-label="Fechar alerta"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={() => {
            void handleContinue();
          }}
          disabled={
            numericPay <= 0 ||
            cardSessionLoading ||
            moonpaySessionLoading ||
            (selectedMethod === 'card' &&
              (Boolean(transakEnvConflict) ||
                (transakEnv === 'PRODUCTION' && transakCredentialsReady === false) ||
                transakCredentialsState === 'KEY_ENV_MISMATCH' ||
                transakCredentialsState === 'AUTH_REJECTED')) ||
            (selectedMethod === 'moonpay' &&
              (receiveAsset === 'BTC' ||
                !moonpayConfigured ||
                !moonpayLiveDiag?.liveAvailable ||
                !moonpaySelectedNet ||
                !moonpayLiveNetworks.some((n) => n.network === moonpaySelectedNet)))
          }
          className={`w-full py-4 rounded-2xl text-sm font-bold transition shadow-lg flex items-center justify-center gap-2 ${
            numericPay > 0 &&
            !cardSessionLoading &&
            !moonpaySessionLoading &&
            (selectedMethod !== 'card' ||
              (!transakEnvConflict &&
                !(transakEnv === 'PRODUCTION' && transakCredentialsReady === false) &&
                transakCredentialsState !== 'KEY_ENV_MISMATCH' &&
                transakCredentialsState !== 'AUTH_REJECTED')) &&
            (selectedMethod !== 'moonpay' ||
              (receiveAsset !== 'BTC' &&
                moonpayConfigured &&
                moonpayLiveDiag?.liveAvailable &&
                moonpaySelectedNet &&
                moonpayLiveNetworks.some((n) => n.network === moonpaySelectedNet)))
              ? 'bg-white hover:bg-zinc-200 text-black shadow-white/10 active:scale-95'
              : 'bg-[#262626] text-[#666666] cursor-not-allowed'
          }`}
        >
          {cardSessionLoading || moonpaySessionLoading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>A iniciar checkout seguro...</span>
            </>
          ) : (
            <span>
              {selectedMethod === 'card'
                ? 'Continuar com Transak'
                : selectedMethod === 'moonpay'
                ? 'Continuar com MoonPay'
                : 'Continuar'}
            </span>
          )}
        </button>
      </div>

      {/* ================================================================= */}
      {/* MODAL FULL-SCREEN MOBILE-SAFE PARA CHECKOUT CARTÃO (TRANSAK)      */}
      {/* ================================================================= */}
      {activeModal === 'card' && transakWidgetUrl && (
        <div
          className="fixed inset-0 z-50 flex flex-col h-[100dvh] w-full bg-[#0B0E14] overflow-hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Checkout Seguro Transak"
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
                Checkout Transak
              </span>
              {transakEnvConflict ? (
                <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase bg-red-500/15 text-red-400 border border-red-500/30 shrink-0">
                  ERRO ENV
                </span>
              ) : (transakSessionEnv || transakEnv) === 'PRODUCTION' ? (
                <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 shrink-0">
                  PRODUCTION
                </span>
              ) : (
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

          {confirmingOrder && (
            <div className="shrink-0 flex items-center justify-center gap-2 px-4 py-2.5 bg-sky-500/15 border-b border-sky-500/30 text-xs font-semibold text-sky-300">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              <span>A validar estado oficial da ordem na Transak antes de creditar...</span>
            </div>
          )}

          {activeTransakOrderId && !confirmingOrder && (
            <div className="shrink-0 flex items-center justify-center gap-3 px-4 py-1.5 bg-white/5 border-b border-white/10 text-[10px] font-mono text-zinc-400">
              <span>Ordem ativa: {activeTransakOrderId}</span>
              <button
                type="button"
                onClick={() => {
                  void verifyTransakOrderOnServer(activeTransakOrderId, { closeOnSettlement: true });
                }}
                className="inline-flex items-center gap-1 font-sans font-semibold text-sky-300 hover:text-sky-200 underline underline-offset-2"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Verificar agora</span>
              </button>
            </div>
          )}

          <iframe
            src={transakWidgetUrl}
            title="Checkout Transak"
            allow="camera; microphone; payment; accelerometer; gyroscope; magnetometer"
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-top-navigation-by-user-activation"
            className="flex-1 min-h-0 w-full border-0 bg-[#0B0E14] pb-[env(safe-area-inset-bottom)]"
          />
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL FULL-SCREEN MOBILE-SAFE PARA CHECKOUT MOONPAY               */}
      {/* ================================================================= */}
      {activeModal === 'moonpay' && moonpayWidgetUrl && (
        <MoonPayCheckoutModal
          url={moonpayWidgetUrl}
          environment={moonpayEnv}
          externalTransactionId={activeMoonPayExtId}
          confirming={confirmingMoonPayOrder}
          onClose={() => {
            const extId = activeMoonPayExtId;
            if (extId && user?.uid) {
              void verifyMoonPayOrderOnServer(extId, { closeOnSettlement: true, silentPending: true });
            }
            setMoonpayWidgetUrl(null);
            setActiveMoonPayExtId(null);
            setConfirmingMoonPayOrder(false);
            setActiveModal((prev) => (prev === 'moonpay' ? null : prev));
          }}
          onVerifyNow={() => {
            if (activeMoonPayExtId) {
              void verifyMoonPayOrderOnServer(activeMoonPayExtId, { closeOnSettlement: true });
            }
          }}
        />
      )}

      {/* ================================================================= */}
      {/* MODAL / GAVETA PARA CONCLUSÃO DA COMPRA                           */}
      {/* ================================================================= */}
      {activeModal && activeModal !== 'card' && activeModal !== 'moonpay' && (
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
