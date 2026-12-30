import jwt from 'jsonwebtoken';
import fs from 'fs';
import path from 'path';
import { detectTransakProxyConfig, transakOutboundFetch } from './transakTransport.js';

export const VALID_TRANSAK_ORDER_ID_RE = /^[a-zA-Z0-9_-]{4,128}$/;
export const EVM_ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;
export const TRON_ADDRESS_RE = /^T[1-9A-HJ-NP-Za-km-z]{33}$/;
export const BTC_ADDRESS_RE = /^(bc1[a-zA-HJ-NP-Z0-9]{25,87}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/;

export const TRANSAK_COMMON_HEADERS: Record<string, string> = {
  'User-Agent': 'Mozilla/5.0 (compatible; MoneyPay-Server/1.0)',
  Accept: 'application/json',
  'Content-Type': 'application/json',
};

export type AuthorizedTransakNetwork = 'polygon' | 'bsc' | 'ethereum' | 'mainnet';
export type AuthorizedTransakAsset = 'USDT' | 'USDC' | 'BTC';

export const NETWORK_DISPLAY_CODE: Record<AuthorizedTransakNetwork, string> = {
  polygon: 'POLYGON',
  bsc: 'BEP20',
  ethereum: 'ERC20',
  mainnet: 'BTC',
};

export const NETWORK_ALLOWED_ASSETS: Record<AuthorizedTransakNetwork, readonly AuthorizedTransakAsset[]> = {
  polygon: ['USDT', 'USDC'],
  bsc: ['USDT', 'USDC'],
  ethereum: ['USDT', 'USDC'],
  mainnet: ['BTC'],
};

/**
 * Official mainnet ERC-20 / BEP-20 / Polygon token contract addresses.
 * When Transak returns a contract address in production, it MUST match strictly.
 */
export const OFFICIAL_MAINNET_CONTRACTS: Record<
  Exclude<AuthorizedTransakNetwork, 'mainnet'>,
  Partial<Record<AuthorizedTransakAsset, readonly string[]>>
> = {
  polygon: {
    USDT: ['0xc2132d05d31c914a87c6611c10748aeb04b58e8f'],
    USDC: [
      '0x3c499c542cef5e3811e1192ce70d8cc03d5c3359', // Native USDC (Polygon)
      '0x2791bca1f2de4661ed88a30c99a7a9449aa84174', // Bridged USDC.e (Polygon)
    ],
  },
  bsc: {
    USDT: ['0x55d398326f99059ff775485246999027b3197955'],
    USDC: ['0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d'],
  },
  ethereum: {
    USDT: ['0xdac17f958d2ee523a2206206994597c13d831ec7'],
    USDC: ['0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48'],
  },
};

export const DEFAULT_CLIENT_PROJECT_ID = 'brunofamoso-cd74b';

export interface AuthorizedCustodyWallets {
  polygon: string;
  bsc: string;
  ethereum: string;
  mainnet: string;
}

export interface WalletFieldMapping {
  availField: 'balanceUsdt' | 'balanceUsdc' | 'balanceBtc';
  reservedField: 'reservedUsdt' | 'reservedUsdc' | 'reservedBtc';
}

export interface TransakOrderData {
  id: string;
  partnerCustomerId: string;
  status: string;
  cryptoCurrency: string;
  cryptoAmount: number;
  fiatCurrency: string;
  fiatAmount: number;
  fiatAmountInUsd: number;
  totalFeeInFiat: number;
  partnerFeeInLocalCurrency: number;
  conversionPrice: number;
  network: string;
  walletAddress: string;
  contractAddress: string;
  transactionHash: string;
  transactionLink?: string;
  statusUpdatedAt?: string;
  orderEventTimestampMs?: number;
  email: string;
  paymentOptionId: string;
  failureReason?: string;
  createdAt: string;
  completedAt: string;
  raw: Record<string, unknown>;
}

/**
 * Strips potential card PANs (13-19 digits), CVV/CVC values, and expiry dates from
 * provider failure reasons before persisting to Firestore or emitting server logs.
 */
export function sanitizeFailureReason(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let text = raw.replace(/\s+/g, ' ').trim();
  if (!text) return '';
  // Redact CVV/CVC labels
  text = text.replace(/\b(cvv2?|cvc2?|security\s*code)\s*[:=#-]?\s*\d{3,4}\b/gi, '$1:[REDACTED]');
  // Redact expiry patterns labeled exp/expiry/valid thru
  text = text.replace(/\b(exp(?:iry|iration)?|valid\s*thru)\s*[:=#-]?\s*\d{2}\s*\/\s*\d{2,4}\b/gi, '$1:[REDACTED]');
  // Redact PAN-like 13-19 digit runs (allowing spaces or hyphens)
  text = text.replace(/(?:\d[ -]?){12,18}\d/g, '[CARD_REDACTED]');
  // Redact any bearer/jwt-like long base64 tokens
  text = text.replace(/\beyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\b/g, '[TOKEN_REDACTED]');
  return text.slice(0, 240).trim();
}

export function resolveLocalPaymentMethod(paymentOptionId: unknown): 'apple_pay' | 'sepa' | 'visa' {
  const opt = String(paymentOptionId || '').trim().toLowerCase();
  if (opt.includes('apple')) return 'apple_pay';
  if (opt.includes('sepa')) return 'sepa';
  return 'visa';
}

export function resolveTransakFailureReason(data: Record<string, any>): string {
  const directCandidates: unknown[] = [
    data?.statusReason,
    data?.failureReason,
    data?.paymentFailureReason,
    data?.declineReason,
    data?.errorMessage,
    typeof data?.error === 'string' ? data.error : data?.error?.message,
    data?.cardPaymentData?.failureReason,
    data?.cardPaymentData?.declineReason,
    data?.cardPaymentData?.statusReason,
    data?.cardPaymentData?.pgResponse?.response_summary,
    data?.cardPaymentData?.pgResponse?.responseSummary,
    data?.cardPaymentData?.pgResponse?.message,
    data?.cardPaymentData?.responseSummary,
    data?.cardPaymentData?.response_summary,
    data?.cardPaymentData?.message,
    data?.cardPaymentData?.errorMessage,
    data?.pgData?.response_summary,
    data?.pgData?.message,
  ];
  for (const cand of directCandidates) {
    const cleaned = sanitizeFailureReason(cand);
    if (cleaned) return cleaned;
  }
  if (Array.isArray(data?.statusHistories) && data.statusHistories.length > 0) {
    for (let i = data.statusHistories.length - 1; i >= 0; i -= 1) {
      const entry = data.statusHistories[i];
      if (entry && typeof entry === 'object') {
        const cleaned = sanitizeFailureReason(
          (entry as Record<string, unknown>).statusReason ||
            (entry as Record<string, unknown>).message ||
            (entry as Record<string, unknown>).reason ||
            (entry as Record<string, unknown>).description ||
            (entry as Record<string, unknown>).errorMessage,
        );
        if (cleaned) return cleaned;
      }
    }
  }
  return '';
}

function isInsufficientFundsReason(reasonLower: string): boolean {
  return (
    /(?:insufficient|not\s+sufficient)\s*(?:balance|funds?)/i.test(reasonLower) ||
    /\b20051\b/.test(reasonLower)
  );
}

export function describeTransakFailurePt(transakStatus: string, sanitizedReason: string): string {
  const statusUpper = String(transakStatus || '').trim().toUpperCase();
  const reasonLower = sanitizedReason.toLowerCase();
  if (statusUpper === 'CANCELLED' || statusUpper === 'CANCELED') {
    return sanitizedReason
      ? `Ordem cancelada na Transak (${sanitizedReason}). Nenhum valor foi creditado.`
      : 'Ordem cancelada na Transak. Nenhum valor foi creditado.';
  }
  if (statusUpper === 'EXPIRED') {
    return sanitizedReason
      ? `Ordem expirada na Transak (${sanitizedReason}). Nenhum valor foi creditado.`
      : 'Ordem expirada na Transak antes da conclusão do pagamento. Nenhum valor foi creditado.';
  }
  if (statusUpper === 'REFUNDED') {
    return sanitizedReason
      ? `Pagamento reembolsado na Transak (${sanitizedReason}). Nenhum valor foi creditado.`
      : 'Pagamento reembolsado na Transak. Nenhum valor foi creditado.';
  }
  if (isInsufficientFundsReason(reasonLower)) {
    return `Pagamento recusado por saldo insuficiente (${sanitizedReason}). Nenhum valor foi creditado.`;
  }
  if (reasonLower.includes('3ds') || reasonLower.includes('3d secure') || reasonLower.includes('authentication')) {
    return `Autenticação 3D-Secure não concluída (${sanitizedReason}). Nenhum valor foi creditado.`;
  }
  if (reasonLower.includes('declin') || reasonLower.includes('do not honor') || reasonLower.includes('recus')) {
    return `Cartão recusado pelo emissor (${sanitizedReason}). Nenhum valor foi creditado.`;
  }
  if (statusUpper === 'PAYMENT_FAILED' || statusUpper === 'FAILED') {
    return sanitizedReason
      ? `Pagamento recusado ou falhou na Transak (${sanitizedReason}). Nenhum valor foi creditado.`
      : 'Pagamento recusado ou falhou na Transak. Nenhum valor foi creditado.';
  }
  if (sanitizedReason) {
    return `Pagamento recusado ou falhou na Transak (${sanitizedReason}). Nenhum valor foi creditado.`;
  }
  return `Ordem não concluída na Transak (estado: ${statusUpper || 'DESCONHECIDO'}). Nenhum saldo foi creditado.`;
}

export interface TransakFirebaseTargets {
  allowedProjects: string[];
  defaultProjectId: string;
  appletProjectId: string;
  appletDatabaseId: string;
}

export function getTransakFirebaseTargets(): TransakFirebaseTargets {
  let appletProjectId = '';
  let appletDatabaseId = '';
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
        projectId?: string;
        firestoreDatabaseId?: string;
      };
      appletProjectId = (parsed.projectId || '').trim();
      appletDatabaseId = (parsed.firestoreDatabaseId || '').trim();
    }
  } catch {
    // ignore missing config
  }

  const envProjectId =
    process.env.FIREBASE_PROJECT_ID?.trim() || process.env.VITE_FIREBASE_PROJECT_ID?.trim() || '';

  return {
    allowedProjects: Array.from(
      new Set([envProjectId, DEFAULT_CLIENT_PROJECT_ID, appletProjectId].filter(Boolean)),
    ),
    defaultProjectId: envProjectId || DEFAULT_CLIENT_PROJECT_ID,
    appletProjectId,
    appletDatabaseId:
      process.env.FIREBASE_DATABASE_ID?.trim() ||
      process.env.VITE_FIREBASE_DATABASE_ID?.trim() ||
      appletDatabaseId ||
      '(default)',
  };
}

export function resolveTransakDatabaseId(projectId: string, targets?: TransakFirebaseTargets): string {
  const t = targets || getTransakFirebaseTargets();
  if (projectId === DEFAULT_CLIENT_PROJECT_ID) return '(default)';
  if (t.appletProjectId && projectId === t.appletProjectId) return t.appletDatabaseId;
  return process.env.FIREBASE_DATABASE_ID?.trim() || '(default)';
}

export function isCloudflareBlockResponse(rawText: string, contentType?: string | null): boolean {
  const ct = (contentType || '').toLowerCase();
  const sample = (rawText || '').slice(0, 4000).toLowerCase();
  const looksHtml =
    ct.includes('text/html') || sample.includes('<!doctype html') || sample.includes('<html');
  const hasCfMarker =
    sample.includes('cloudflare') ||
    sample.includes('attention required') ||
    sample.includes('you have been blocked') ||
    sample.includes('cf-ray') ||
    sample.includes('just a moment');
  return (looksHtml && hasCfMarker) || looksHtml;
}

export function isValidEvmAddress(val: unknown): val is string {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  return Boolean(trimmed) && !TRON_ADDRESS_RE.test(trimmed) && EVM_ADDRESS_RE.test(trimmed);
}

export function isValidBtcAddress(val: unknown): val is string {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  return (
    Boolean(trimmed) &&
    !TRON_ADDRESS_RE.test(trimmed) &&
    !EVM_ADDRESS_RE.test(trimmed) &&
    BTC_ADDRESS_RE.test(trimmed)
  );
}

function pickFirstValid(candidates: unknown[], validator: (v: unknown) => v is string): string {
  for (const c of candidates) {
    if (validator(c)) return c.trim();
  }
  return '';
}

export function extractAuthorizedCustodyWallets(
  walletsDoc: Record<string, any> | undefined,
  env: NodeJS.ProcessEnv = process.env,
): AuthorizedCustodyWallets {
  const netMap = (walletsDoc?.networkAddresses || {}) as Record<string, unknown>;
  const cryptoMap = (walletsDoc?.cryptoAddresses || {}) as Record<string, unknown>;

  const polygon = pickFirstValid(
    [
      env.TRANSAK_ALLOWED_WALLET_POLYGON,
      netMap.polygon,
      netMap.POLYGON,
      netMap.matic,
      netMap.MATIC,
      walletsDoc?.polygonAddress,
      cryptoMap.Polygon,
      cryptoMap.POLYGON,
    ],
    isValidEvmAddress,
  );

  const bsc = pickFirstValid(
    [
      env.TRANSAK_ALLOWED_WALLET_BSC,
      netMap.bep20,
      netMap.BEP20,
      netMap.bsc,
      netMap.BSC,
      walletsDoc?.bep20Address,
      cryptoMap.BEP20,
    ],
    isValidEvmAddress,
  );

  const ethereum = pickFirstValid(
    [
      env.TRANSAK_ALLOWED_WALLET_ETHEREUM,
      netMap.erc20,
      netMap.ERC20,
      netMap.ethereum,
      netMap.ETHEREUM,
      netMap.eth,
      netMap.ETH,
      walletsDoc?.erc20Address,
      cryptoMap.ERC20,
    ],
    isValidEvmAddress,
  );

  const mainnet = pickFirstValid(
    [
      env.TRANSAK_ALLOWED_WALLET_BTC,
      netMap.btc,
      netMap.BTC,
      walletsDoc?.btcAddress,
      cryptoMap.BTC,
    ],
    isValidBtcAddress,
  );

  return { polygon, bsc, ethereum, mainnet };
}

export function normalizeTransakNetwork(raw: unknown): AuthorizedTransakNetwork | null {
  const net = String(raw || '').trim().toLowerCase();
  if (net === 'polygon' || net === 'matic' || net === 'polygon_mainnet') return 'polygon';
  if (net === 'bsc' || net === 'bep20' || net === 'binance_smart_chain' || net === 'bnb') return 'bsc';
  if (net === 'ethereum' || net === 'erc20' || net === 'eth' || net === 'ethereum_mainnet') return 'ethereum';
  if (net === 'mainnet' || net === 'btc' || net === 'bitcoin') return 'mainnet';
  return null;
}

export function normalizeTransakAsset(raw: unknown): AuthorizedTransakAsset | null {
  const asset = String(raw || '').trim().toUpperCase();
  if (asset === 'USDT' || asset === 'USDC' || asset === 'BTC') return asset;
  return null;
}

export function resolveWalletFields(asset: AuthorizedTransakAsset): WalletFieldMapping {
  if (asset === 'USDC') {
    return { availField: 'balanceUsdc', reservedField: 'reservedUsdc' };
  }
  if (asset === 'BTC') {
    return { availField: 'balanceBtc', reservedField: 'reservedBtc' };
  }
  return { availField: 'balanceUsdt', reservedField: 'reservedUsdt' };
}

export function parseOrderEventTimestampMs(data: Record<string, any>): {
  statusUpdatedAt: string;
  orderEventTimestampMs: number;
} {
  const candidates: unknown[] = [];
  if (Array.isArray(data?.statusHistories) && data.statusHistories.length > 0) {
    const lastEntry = data.statusHistories[data.statusHistories.length - 1];
    if (lastEntry && typeof lastEntry === 'object') {
      candidates.push(
        (lastEntry as Record<string, unknown>).createdAt,
        (lastEntry as Record<string, unknown>).updatedAt,
      );
    }
  }
  candidates.push(data?.completedAt, data?.statusUpdatedAt, data?.updatedAt, data?.createdAt);
  for (const cand of candidates) {
    if (typeof cand === 'string' && cand.trim()) {
      const parsed = Date.parse(cand.trim());
      if (Number.isFinite(parsed) && parsed > 0) {
        return { statusUpdatedAt: cand.trim(), orderEventTimestampMs: parsed };
      }
    }
  }
  return { statusUpdatedAt: '', orderEventTimestampMs: 0 };
}

export function normalizeTransakOrder(rawInput: Record<string, any>): TransakOrderData {
  const data = (rawInput?.data && typeof rawInput.data === 'object' ? rawInput.data : rawInput) as Record<
    string,
    any
  >;
  const cryptoAmount = Number(data?.cryptoAmount ?? 0);
  const fiatAmount = Number(data?.fiatAmount ?? 0);
  const fiatAmountInUsd = Number(
    data?.fiatAmountInUsd ??
      (String(data?.fiatCurrency || '').toUpperCase() === 'USD' ? fiatAmount : 0),
  );
  const totalFeeInFiat = Number(data?.totalFeeInFiat ?? data?.totalFee ?? 0);
  const partnerFeeInLocalCurrency = Number(data?.partnerFeeInLocalCurrency ?? data?.partnerFee ?? 0);
  const conversionPrice = Number(data?.conversionPrice ?? data?.quotePrice ?? 0);
  const { statusUpdatedAt, orderEventTimestampMs } = parseOrderEventTimestampMs(data);

  return {
    id: String(data?.id || '').trim(),
    partnerCustomerId: String(data?.partnerCustomerId || '').trim(),
    status: String(data?.status || '').trim().toUpperCase(),
    cryptoCurrency: String(data?.cryptoCurrency || data?.cryptoCurrencyCode || '')
      .trim()
      .toUpperCase(),
    cryptoAmount: Number.isFinite(cryptoAmount) ? cryptoAmount : 0,
    fiatCurrency: String(data?.fiatCurrency || 'USD').trim().toUpperCase(),
    fiatAmount: Number.isFinite(fiatAmount) ? fiatAmount : 0,
    fiatAmountInUsd: Number.isFinite(fiatAmountInUsd) ? fiatAmountInUsd : 0,
    totalFeeInFiat: Number.isFinite(totalFeeInFiat) && totalFeeInFiat >= 0 ? totalFeeInFiat : 0,
    partnerFeeInLocalCurrency:
      Number.isFinite(partnerFeeInLocalCurrency) && partnerFeeInLocalCurrency >= 0
        ? partnerFeeInLocalCurrency
        : 0,
    conversionPrice: Number.isFinite(conversionPrice) && conversionPrice >= 0 ? conversionPrice : 0,
    network: String(data?.network || '').trim(),
    walletAddress: String(data?.walletAddress || '').trim(),
    contractAddress: String(
      data?.cryptoCurrencyContractAddress || data?.tokenContractAddress || data?.contractAddress || '',
    ).trim(),
    transactionHash: String(data?.transactionHash || '').trim(),
    transactionLink: String(data?.transactionLink || '').trim(),
    statusUpdatedAt,
    orderEventTimestampMs,
    email: String(data?.email || '').trim(),
    paymentOptionId: String(data?.paymentOptionId || '').trim(),
    failureReason: resolveTransakFailureReason(data),
    createdAt: String(data?.createdAt || '').trim(),
    completedAt: String(data?.completedAt || '').trim(),
    raw: data,
  };
}

export interface DestinationValidationResult {
  valid: boolean;
  code?:
    | 'UNSUPPORTED_ASSET'
    | 'UNSUPPORTED_NETWORK'
    | 'ASSET_NETWORK_MISMATCH'
    | 'MISSING_DESTINATION_WALLET'
    | 'UNAUTHORIZED_NETWORK_WALLET'
    | 'DESTINATION_WALLET_MISMATCH'
    | 'INVALID_TOKEN_CONTRACT'
    | 'INVALID_AMOUNT'
    | 'ASSET_DELIVERY_NOT_CONFIRMED';
  reason?: string;
  asset?: AuthorizedTransakAsset;
  network?: AuthorizedTransakNetwork;
  networkCode?: string;
  expectedWallet?: string;
}

export function validateTransakOrderIntegrity(params: {
  order: TransakOrderData;
  authorizedWallets: AuthorizedCustodyWallets;
  isProduction: boolean;
}): DestinationValidationResult {
  const { order, authorizedWallets, isProduction } = params;

  const asset = normalizeTransakAsset(order.cryptoCurrency);
  if (!asset) {
    return {
      valid: false,
      code: 'UNSUPPORTED_ASSET',
      reason: `Ativo cripto não autorizado: ${order.cryptoCurrency || 'DESCONHECIDO'}. Permitidos: USDT, USDC, BTC.`,
    };
  }

  const network = normalizeTransakNetwork(order.network);
  if (!network) {
    return {
      valid: false,
      code: 'UNSUPPORTED_NETWORK',
      reason: `Rede blockchain não autorizada: ${order.network || 'DESCONHECIDA'}. Permitidas: polygon, bsc, ethereum, mainnet.`,
    };
  }

  if (!NETWORK_ALLOWED_ASSETS[network].includes(asset)) {
    return {
      valid: false,
      code: 'ASSET_NETWORK_MISMATCH',
      reason: `Ativo ${asset} não é permitido na rede ${network}.`,
    };
  }

  if (!Number.isFinite(order.cryptoAmount) || order.cryptoAmount <= 0) {
    return {
      valid: false,
      code: 'INVALID_AMOUNT',
      reason: `Quantidade cripto inválida (${order.cryptoAmount}).`,
    };
  }

  if (!order.walletAddress) {
    return {
      valid: false,
      code: 'MISSING_DESTINATION_WALLET',
      reason: 'A ordem Transak não informa o endereço de destino (walletAddress).',
    };
  }

  const expectedWallet = authorizedWallets[network];
  if (!expectedWallet) {
    return {
      valid: false,
      code: 'UNAUTHORIZED_NETWORK_WALLET',
      reason: `Nenhuma carteira de custódia autorizada está configurada para a rede ${network} em platformSettings/wallets.`,
    };
  }

  const walletMatches =
    network === 'mainnet'
      ? order.walletAddress.trim() === expectedWallet.trim()
      : order.walletAddress.trim().toLowerCase() === expectedWallet.trim().toLowerCase();

  if (!walletMatches) {
    return {
      valid: false,
      code: 'DESTINATION_WALLET_MISMATCH',
      reason: `Endereço de destino da ordem (${order.walletAddress}) diverge da carteira autorizada para a rede ${network}.`,
    };
  }

  // Validate ERC-20 / BEP-20 / Polygon token contract address when provided (mandatory match in production).
  if (network !== 'mainnet' && order.contractAddress) {
    const allowedContracts = OFFICIAL_MAINNET_CONTRACTS[network][asset] || [];
    const normalizedContract = order.contractAddress.trim().toLowerCase();
    if (isProduction && allowedContracts.length > 0 && !allowedContracts.includes(normalizedContract)) {
      return {
        valid: false,
        code: 'INVALID_TOKEN_CONTRACT',
        reason: `Contrato do token (${order.contractAddress}) não corresponde ao contrato oficial de ${asset} em ${network}.`,
      };
    }
  }

  // Validate official asset delivery proof before authorizing balance credit.
  const rawDeliveryStatus = String(order.raw?.deliveryStatus || '').trim().toUpperCase();
  const explicitNotDelivered =
    order.raw?.isDelivered === false ||
    rawDeliveryStatus === 'PENDING' ||
    rawDeliveryStatus === 'ON_HOLD' ||
    rawDeliveryStatus === 'PENDING_DELIVERY' ||
    rawDeliveryStatus === 'FAILED';
  const rawTxHash = String(order.transactionHash || '').trim();
  const invalidHashPlaceholders = new Set(['', 'null', 'undefined', 'pending', 'none', 'n/a', 'na', '0x']);
  const hasValidTxHash =
    rawTxHash.length >= 4 && !invalidHashPlaceholders.has(rawTxHash.toLowerCase());
  const hasValidTxLink = /^https:\/\/\S+/i.test(String(order.transactionLink || '').trim());

  if (order.status !== 'COMPLETED' || explicitNotDelivered || (!hasValidTxHash && !hasValidTxLink)) {
    return {
      valid: false,
      code: 'ASSET_DELIVERY_NOT_CONFIRMED',
      reason:
        'A ordem reporta COMPLETED, mas a entrega on-chain dos ativos (transactionHash/transactionLink) ainda não foi confirmada pela Transak.',
    };
  }

  return {
    valid: true,
    asset,
    network,
    networkCode: NETWORK_DISPLAY_CODE[network],
    expectedWallet,
  };
}

export interface WebhookJwtVerifyResult {
  ok: boolean;
  code?:
    | 'MISSING_DATA'
    | 'MISSING_CREDENTIALS'
    | 'ACCESS_TOKEN_UNAVAILABLE'
    | 'INVALID_JWT_SIGNATURE'
    | 'MALFORMED_PAYLOAD';
  error?: string;
  eventID?: string;
  webhookData?: Record<string, any>;
}

/**
 * Strictly verifies Transak webhook JWT using ONLY the live accessToken obtained
 * from the official Transak refresh-token endpoint and HS256 algorithm allowlist.
 * Never falls back to verifying against raw API secrets or unsigned decoding.
 */
export function verifyTransakWebhookJwt(params: {
  encryptedData: unknown;
  accessToken: string | null;
}): WebhookJwtVerifyResult {
  const { encryptedData, accessToken } = params;
  if (!encryptedData || typeof encryptedData !== 'string' || encryptedData.trim().length < 20) {
    return {
      ok: false,
      code: 'MISSING_DATA',
      error: 'Payload inválido: campo "data" (JWT) ausente ou malformado.',
    };
  }
  if (!accessToken || !accessToken.trim()) {
    return {
      ok: false,
      code: 'ACCESS_TOKEN_UNAVAILABLE',
      error: 'Não foi possível validar o webhook: accessToken oficial da Transak indisponível.',
    };
  }

  try {
    const decoded = jwt.verify(encryptedData.trim(), accessToken.trim(), {
      algorithms: ['HS256'],
    }) as { eventID?: unknown; webhookData?: unknown };

    if (
      !decoded ||
      typeof decoded !== 'object' ||
      typeof decoded.eventID !== 'string' ||
      !decoded.eventID.trim() ||
      !decoded.webhookData ||
      typeof decoded.webhookData !== 'object' ||
      Array.isArray(decoded.webhookData)
    ) {
      return {
        ok: false,
        code: 'MALFORMED_PAYLOAD',
        error: 'Conteúdo do webhook Transak malformado (eventID ou webhookData ausente).',
      };
    }

    const webhookData = decoded.webhookData as Record<string, any>;
    const orderId = String(webhookData.id || '').trim();
    if (!orderId || !VALID_TRANSAK_ORDER_ID_RE.test(orderId)) {
      return {
        ok: false,
        code: 'MALFORMED_PAYLOAD',
        error: 'Identificador da ordem (id) inválido no payload do webhook.',
      };
    }

    return {
      ok: true,
      eventID: decoded.eventID.trim().toUpperCase(),
      webhookData,
    };
  } catch (err) {
    return {
      ok: false,
      code: 'INVALID_JWT_SIGNATURE',
      error: `Assinatura criptográfica JWT do webhook Transak inválida (${err instanceof Error ? err.name : 'Error'}).`,
    };
  }
}

export interface TransakRuntimeEnvResult {
  ok: boolean;
  environment: 'STAGING' | 'PRODUCTION';
  isProduction: boolean;
  source: 'TRANSAK_ENV' | 'VITE_TRANSAK_ENV' | 'both_matched' | 'default_staging';
  envMismatch: boolean;
  code?: 'ENV_CONFLICT' | 'INVALID_ENV';
  error?: string;
  apiBaseUrl: string;
  gatewayBaseUrl: string;
  widgetBaseUrl: string;
}

function cleanRuntimeEnvValue(raw: string | undefined): string {
  return (raw || '').replace(/^['"]|['"]$/g, '').trim();
}

/**
 * Single authoritative backend resolver for the Transak environment.
 * Prioritizes server-only TRANSAK_ENV, falls back to VITE_TRANSAK_ENV,
 * and fails closed if both are explicitly configured with conflicting values.
 */
export function resolveTransakRuntimeEnv(
  env: Record<string, string | undefined> = process.env,
): TransakRuntimeEnvResult {
  const serverRaw = cleanRuntimeEnvValue(env.TRANSAK_ENV).toUpperCase();
  const viteRaw = cleanRuntimeEnvValue(env.VITE_TRANSAK_ENV).toUpperCase();
  const valid = new Set(['STAGING', 'PRODUCTION']);

  const buildUrls = (isProduction: boolean) => ({
    apiBaseUrl: isProduction ? 'https://api.transak.com' : 'https://api-stg.transak.com',
    gatewayBaseUrl: isProduction
      ? 'https://api-gateway.transak.com'
      : 'https://api-gateway-stg.transak.com',
    widgetBaseUrl: isProduction ? 'https://global.transak.com' : 'https://global-stg.transak.com',
  });

  if (serverRaw && !valid.has(serverRaw)) {
    return {
      ok: false,
      environment: 'STAGING',
      isProduction: false,
      source: 'TRANSAK_ENV',
      envMismatch: false,
      code: 'INVALID_ENV',
      error: `TRANSAK_ENV inválido ("${serverRaw}"). Valores permitidos: STAGING ou PRODUCTION.`,
      ...buildUrls(false),
    };
  }
  if (viteRaw && !valid.has(viteRaw)) {
    return {
      ok: false,
      environment: 'STAGING',
      isProduction: false,
      source: 'VITE_TRANSAK_ENV',
      envMismatch: false,
      code: 'INVALID_ENV',
      error: `VITE_TRANSAK_ENV inválido ("${viteRaw}"). Valores permitidos: STAGING ou PRODUCTION.`,
      ...buildUrls(false),
    };
  }
  if (serverRaw && viteRaw && serverRaw !== viteRaw) {
    return {
      ok: false,
      environment: 'STAGING',
      isProduction: false,
      source: 'TRANSAK_ENV',
      envMismatch: true,
      code: 'ENV_CONFLICT',
      error: `Conflito crítico de ambiente Transak: TRANSAK_ENV=${serverRaw} diverge de VITE_TRANSAK_ENV=${viteRaw}. Alinhe ambos antes de operar.`,
      ...buildUrls(false),
    };
  }

  const chosen = (serverRaw || viteRaw || 'STAGING') as 'STAGING' | 'PRODUCTION';
  const isProduction = chosen === 'PRODUCTION';
  const source: TransakRuntimeEnvResult['source'] =
    serverRaw && viteRaw
      ? 'both_matched'
      : serverRaw
        ? 'TRANSAK_ENV'
        : viteRaw
          ? 'VITE_TRANSAK_ENV'
          : 'default_staging';

  return {
    ok: true,
    environment: chosen,
    isProduction,
    source,
    envMismatch: false,
    ...buildUrls(isProduction),
  };
}

export interface TransakApiClientConfig {
  apiKey: string;
  apiSecret: string;
  isProduction: boolean;
  proxyBaseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export interface TransakApiResult<T> {
  ok: boolean;
  status: number;
  data?: T;
  error?: string;
  cloudflareBlocked?: boolean;
}

export function createTransakApiClient(config: TransakApiClientConfig) {
  const apiBaseUrl = config.isProduction ? 'https://api.transak.com' : 'https://api-stg.transak.com';
  const proxy = (config.proxyBaseUrl || '').trim();
  const proxyCfg = detectTransakProxyConfig(proxy, process.env.TRANSAK_PROXY_MODE);
  const fetchFn = config.fetchImpl || fetch;
  const timeoutMs = config.timeoutMs ?? 15_000;

  const buildUrl = (target: string) => target;

  async function safeFetchJson(
    url: string,
    init: RequestInit,
  ): Promise<TransakApiResult<Record<string, any>>> {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const { response: resp } = await transakOutboundFetch(
          url,
          { ...init, signal: controller.signal },
          {
            proxyUrl: proxy,
            proxyModeOverride: process.env.TRANSAK_PROXY_MODE,
            fetchImpl: fetchFn,
            timeoutMs,
          },
        );
        const rawText = await resp.text().catch(() => '');
        const cfBlocked = isCloudflareBlockResponse(rawText, resp.headers?.get?.('content-type'));
        if (cfBlocked) {
          return {
            ok: false,
            status: resp.status || 502,
            cloudflareBlocked: true,
            error: `Bloqueio Cloudflare da Transak (HTTP ${resp.status}${proxyCfg.viaProxy ? `, via ${proxyCfg.mode}` : ''}).`,
          };
        }
        let parsed: Record<string, any> = {};
        try {
          parsed = rawText ? (JSON.parse(rawText) as Record<string, any>) : {};
        } catch {
          return {
            ok: false,
            status: resp.status || 502,
            error: `Resposta não-JSON da Transak (HTTP ${resp.status}).`,
          };
        }
        if (!resp.ok) {
          const msg =
            (typeof parsed?.error === 'string'
              ? parsed.error
              : parsed?.error?.message || parsed?.message) ||
            rawText.trim().slice(0, 240) ||
            `HTTP ${resp.status}`;
          return {
            ok: false,
            status: resp.status,
            data: parsed,
            error: `Transak HTTP ${resp.status}: ${msg}`,
          };
        }
        return { ok: true, status: resp.status, data: parsed };
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      return {
        ok: false,
        status: 502,
        error: `Erro de rede/timeout ao contactar Transak: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  async function getAccessToken(): Promise<TransakApiResult<string>> {
    const res = await safeFetchJson(buildUrl(`${apiBaseUrl}/partners/api/v2/refresh-token`), {
      method: 'POST',
      headers: {
        ...TRANSAK_COMMON_HEADERS,
        'x-api-key': config.apiKey,
        'api-secret': config.apiSecret,
      },
      body: JSON.stringify({ apiKey: config.apiKey }),
    });
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        cloudflareBlocked: res.cloudflareBlocked,
        error: res.error,
      };
    }
    const token =
      typeof res.data?.data?.accessToken === 'string' ? res.data.data.accessToken.trim() : '';
    if (!token) {
      return {
        ok: false,
        status: 502,
        error: 'Resposta da Transak sem accessToken válido.',
      };
    }
    return { ok: true, status: res.status, data: token };
  }

  async function fetchOrderById(
    orderId: string,
    accessToken?: string,
  ): Promise<TransakApiResult<TransakOrderData>> {
    if (!VALID_TRANSAK_ORDER_ID_RE.test(orderId)) {
      return { ok: false, status: 400, error: 'Identificador orderId inválido.' };
    }
    let token = accessToken;
    if (!token) {
      const tokenRes = await getAccessToken();
      if (!tokenRes.ok || !tokenRes.data) {
        return {
          ok: false,
          status: tokenRes.status,
          cloudflareBlocked: tokenRes.cloudflareBlocked,
          error: tokenRes.error,
        };
      }
      token = tokenRes.data;
    }

    const res = await safeFetchJson(
      buildUrl(`${apiBaseUrl}/partners/api/v2/order/${encodeURIComponent(orderId)}`),
      {
        method: 'GET',
        headers: {
          ...TRANSAK_COMMON_HEADERS,
          'access-token': token,
          'x-api-key': config.apiKey,
        },
      },
    );
    if (!res.ok || !res.data) {
      return {
        ok: false,
        status: res.status,
        cloudflareBlocked: res.cloudflareBlocked,
        error: res.error,
      };
    }
    const normalized = normalizeTransakOrder(res.data);
    if (!normalized.id) {
      return {
        ok: false,
        status: 502,
        error: 'Resposta da API Transak sem identificador de ordem válido.',
      };
    }
    return { ok: true, status: res.status, data: normalized };
  }

  async function fetchOrdersList(
    params: {
      startDate?: string;
      endDate?: string;
      limit?: number;
      skip?: number;
      status?: string;
    } = {},
    accessToken?: string,
  ): Promise<TransakApiResult<TransakOrderData[]>> {
    let token = accessToken;
    if (!token) {
      const tokenRes = await getAccessToken();
      if (!tokenRes.ok || !tokenRes.data) {
        return {
          ok: false,
          status: tokenRes.status,
          cloudflareBlocked: tokenRes.cloudflareBlocked,
          error: tokenRes.error,
        };
      }
      token = tokenRes.data;
    }

    const qs = new URLSearchParams();
    qs.set('limit', String(Math.min(Math.max(1, params.limit ?? 100), 100)));
    qs.set('skip', String(Math.max(0, params.skip ?? 0)));
    if (params.startDate) qs.set('filter[startDate]', params.startDate);
    if (params.endDate) qs.set('filter[endDate]', params.endDate);
    if (params.status) qs.set('filter[status]', params.status);

    const res = await safeFetchJson(
      buildUrl(`${apiBaseUrl}/partners/api/v2/orders?${qs.toString()}`),
      {
        method: 'GET',
        headers: {
          ...TRANSAK_COMMON_HEADERS,
          'access-token': token,
          'x-api-key': config.apiKey,
        },
      },
    );
    if (!res.ok || !res.data) {
      return {
        ok: false,
        status: res.status,
        cloudflareBlocked: res.cloudflareBlocked,
        error: res.error,
      };
    }

    const rawList = Array.isArray(res.data?.data)
      ? res.data.data
      : Array.isArray(res.data?.response)
      ? res.data.response
      : [];
    const orders = rawList
      .filter((item: unknown): item is Record<string, any> => Boolean(item && typeof item === 'object'))
      .map((item: Record<string, any>) => normalizeTransakOrder(item))
      .filter((o: TransakOrderData) => Boolean(o.id));
    return { ok: true, status: res.status, data: orders };
  }

  return { getAccessToken, fetchOrderById, fetchOrdersList };
}

export type MappedLocalOrderStatus =
  | 'completed'
  | 'under_review'
  | 'processing'
  | 'pending'
  | 'failed'
  | 'cancelled'
  | 'expired'
  | 'refunded';

export function mapTransakStatusToLocal(rawStatus: string): MappedLocalOrderStatus {
  const s = String(rawStatus || '').trim().toUpperCase();
  if (s === 'COMPLETED') return 'completed';
  if (
    s === 'ON_HOLD_PENDING_DELIVERY_FROM_TRANSAK' ||
    s === 'UNDER_REVIEW' ||
    s === 'ORDER_UNDER_REVIEW' ||
    s === 'PENDING_REVIEW'
  ) {
    return 'under_review';
  }
  if (
    s === 'PROCESSING' ||
    s === 'PENDING_DELIVERY_FROM_TRANSAK' ||
    s === 'ORDER_PAYMENT_VERIFYING' ||
    s === 'PAYMENT_DONE_MARKED_BY_USER'
  ) {
    return 'processing';
  }
  if (s === 'FAILED' || s === 'PAYMENT_FAILED' || s === 'DECLINED') return 'failed';
  if (s === 'CANCELLED' || s === 'CANCELED') return 'cancelled';
  if (s === 'EXPIRED') return 'expired';
  if (s === 'REFUNDED') return 'refunded';
  return 'pending';
}

const TRANSAK_STAGE_RANK: Record<MappedLocalOrderStatus, number> = {
  pending: 1,
  processing: 2,
  under_review: 3,
  failed: 4,
  cancelled: 4,
  expired: 4,
  completed: 5,
  refunded: 6,
};

function isLocallySettledAndCredited(
  orderData: Record<string, any> | undefined,
  txData: Record<string, any> | undefined,
  ledgerExists = false,
): boolean {
  if (ledgerExists) return true;
  if (orderData?.credited === true) return true;
  if (orderData?.quarantined === true || txData?.quarantined === true) return true;
  const oSt = String(orderData?.status || '').trim().toLowerCase();
  const tSt = String(txData?.status || '').trim().toLowerCase();
  if (oSt === 'completed' || tSt === 'completed' || tSt === 'quarantined') return true;
  // Uncredited 'under_review' (e.g. ON_HOLD_PENDING_DELIVERY_FROM_TRANSAK) is NEVER settled/COMPLETED.
  return false;
}

function buildTransakNotifId(orderId: string, stage: MappedLocalOrderStatus): string {
  return `notif_tx_${orderId}_${stage}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
}

function formatFiatShort(amount: number, currency: string): string {
  const cur = String(currency || 'USD').trim().toUpperCase().slice(0, 12) || 'USD';
  const num = Number.isFinite(amount) && amount >= 0 ? amount : 0;
  return `${num.toFixed(2)} ${cur}`;
}

function buildTransakNotificationDoc(params: {
  notifId: string;
  ownerId: string;
  txDocId: string;
  orderId: string;
  localStatus: MappedLocalOrderStatus;
  transakStatus: string;
  asset: string;
  networkCode: string;
  cryptoAmount: number;
  fiatAmount: number;
  fiatCurrency: string;
  failureReason?: string;
  quarantined?: boolean;
  quarantineHours?: number;
  refundedAfterSettlement?: boolean;
  validationErrorMessage?: string;
  createdAt: unknown;
}): Record<string, any> {
  const asset = String(params.asset || 'USDT').trim().toUpperCase().slice(0, 16) || 'USDT';
  const netCode = String(params.networkCode || 'POLYGON').trim().toUpperCase().slice(0, 20) || 'POLYGON';
  const fiatCurrency = String(params.fiatCurrency || 'USD').trim().toUpperCase().slice(0, 12) || 'USD';
  const fiatAmount = Number.isFinite(params.fiatAmount) && params.fiatAmount >= 0 ? params.fiatAmount : 0;
  const cryptoAmount =
    Number.isFinite(params.cryptoAmount) && params.cryptoAmount >= 0 ? params.cryptoAmount : 0;
  const fiatLabel = formatFiatShort(fiatAmount, fiatCurrency);
  const safeReason = sanitizeFailureReason(params.failureReason || params.validationErrorMessage || '');
  const reasonLower = safeReason.toLowerCase();
  const rawUpper = String(params.transakStatus || '').trim().toUpperCase();

  let title = 'Atualização de Compra';
  let message = '';

  switch (params.localStatus) {
    case 'completed':
      title = `Depósito Confirmado · ${cryptoAmount} ${asset}`;
      message = `Pagamento de ${fiatLabel} confirmado. Creditados ${cryptoAmount} ${asset} (${netCode}) na sua carteira. ID: ${params.txDocId}.`;
      break;
    case 'under_review':
      if (params.quarantined) {
        title = `Depósito em Verificação · ${asset}`;
        message = `Pagamento de ${fiatLabel} recebido. ${cryptoAmount} ${asset} (${netCode}) em reserva preventiva de ${params.quarantineHours ?? 24}h. ID: ${params.txDocId}.`;
      } else {
        title = `Ordem em Verificação na Transak · ${asset}`;
        message = `Compra de ${cryptoAmount} ${asset} (${fiatLabel} · ${netCode}) em análise pré-entrega (${rawUpper || 'UNDER_REVIEW'}). Nenhum saldo foi creditado ainda. ID: ${params.txDocId}.`;
      }
      break;
    case 'processing':
      title = `Pagamento em Processamento · ${asset}`;
      message = `Ordem de ${cryptoAmount} ${asset} (${fiatLabel} · ${netCode}) em estado ${rawUpper || 'PROCESSING'}. O saldo só é creditado após COMPLETED e entrega confirmada. ID: ${params.txDocId}.`;
      break;
    case 'pending':
      title = `Ordem Pendente · ${asset}`;
      message = `Compra de ${cryptoAmount} ${asset} (${fiatLabel} · ${netCode}) aguarda conclusão do pagamento. ID: ${params.txDocId}.`;
      break;
    case 'cancelled':
      title = 'Pagamento Cancelado';
      message = `A compra de ${cryptoAmount} ${asset} (${fiatLabel} · ${netCode}) foi cancelada${safeReason ? `: ${safeReason}` : ''}. Nenhum valor foi creditado. ID: ${params.txDocId}.`;
      break;
    case 'expired':
      title = 'Ordem Expirada';
      message = `A compra de ${cryptoAmount} ${asset} (${fiatLabel} · ${netCode}) expirou antes da conclusão do pagamento${safeReason ? ` (${safeReason})` : ''}. Nenhum valor foi creditado. ID: ${params.txDocId}.`;
      break;
    case 'refunded':
      title = 'Pagamento Reembolsado';
      message = params.refundedAfterSettlement
        ? `O pagamento de ${fiatLabel} (${cryptoAmount} ${asset}) foi reembolsado na Transak após liquidação prévia. O histórico financeiro foi preservado. ID: ${params.txDocId}.`
        : `O pagamento de ${fiatLabel} (${cryptoAmount} ${asset}) foi reembolsado na Transak${safeReason ? `: ${safeReason}` : ''}. Nenhum valor foi creditado. ID: ${params.txDocId}.`;
      break;
    case 'failed':
    default:
      if (params.validationErrorMessage) {
        title = 'Depósito Bloqueado por Segurança';
        message = `Ordem ${params.txDocId} (${cryptoAmount} ${asset} · ${netCode}) bloqueada na validação: ${safeReason}. Nenhum saldo creditado.`;
      } else if (isInsufficientFundsReason(reasonLower)) {
        title = 'Pagamento Recusado · Saldo Insuficiente';
        message = `Compra de ${cryptoAmount} ${asset} (${fiatLabel} · ${netCode}) recusada: ${safeReason}. Nenhum valor foi creditado. ID: ${params.txDocId}.`;
      } else if (reasonLower.includes('3ds') || reasonLower.includes('3d secure') || reasonLower.includes('authentication')) {
        title = 'Pagamento Recusado · Falha 3D-Secure';
        message = `Autenticação 3D-Secure falhou na compra de ${cryptoAmount} ${asset} (${fiatLabel}): ${safeReason}. Nenhum valor creditado. ID: ${params.txDocId}.`;
      } else {
        title = 'Pagamento Recusado';
        message = `A compra de ${cryptoAmount} ${asset} (${fiatLabel} · ${netCode}) falhou${safeReason ? `: ${safeReason}` : ' (cartão recusado pelo fornecedor)'}. Nenhum valor creditado. ID: ${params.txDocId}.`;
      }
      break;
  }

  return {
    id: params.notifId,
    ownerId: params.ownerId,
    title: title.slice(0, 100),
    message: message.slice(0, 480),
    category: 'deposit',
    read: false,
    transactionId: params.txDocId.slice(0, 128),
    orderId: params.orderId.slice(0, 128),
    provider: 'TRANSAK',
    status: params.localStatus,
    transakStatus: String(params.transakStatus || params.localStatus.toUpperCase()).slice(0, 64),
    fiatAmount,
    fiatCurrency,
    cryptoAmount,
    asset,
    networkCode: netCode,
    ...(safeReason ? { failureReason: safeReason.slice(0, 240) } : {}),
    createdAt: params.createdAt,
  };
}

export interface TransakDbAdapter {
  collection(name: string): {
    doc(id?: string): TransakDocRef;
    where(field: string, op: string, value: unknown): {
      limit(n: number): { get(): Promise<{ docs: Array<{ id: string; data(): Record<string, any> | undefined }> }> };
      get(): Promise<{ docs: Array<{ id: string; data(): Record<string, any> | undefined }> }>;
    };
    limit(n: number): { get(): Promise<{ docs: Array<{ id: string; data(): Record<string, any> | undefined }> }> };
    get(): Promise<{ docs: Array<{ id: string; data(): Record<string, any> | undefined }> }>;
  };
  runTransaction<T>(fn: (trx: TransakTransactionAdapter) => Promise<T>): Promise<T>;
}

export interface TransakDocRef {
  id: string;
  path?: string;
  get(): Promise<TransakDocSnapshot>;
}

export interface TransakDocSnapshot {
  exists: boolean;
  id: string;
  data(): Record<string, any> | undefined;
}

export interface TransakTransactionAdapter {
  get(ref: TransakDocRef): Promise<TransakDocSnapshot>;
  set(ref: TransakDocRef, data: Record<string, any>, options?: { merge?: boolean }): unknown;
}

export interface TransakSettlementDeps {
  db: TransakDbAdapter;
  fieldValue: {
    increment(n: number): unknown;
    serverTimestamp(): unknown;
  };
  timestampFromMillis(ms: number): unknown;
  isProduction: boolean;
  env?: NodeJS.ProcessEnv;
}

export interface SettleOrderInput {
  order: TransakOrderData;
  source: 'webhook' | 'confirm_order' | 'verify_order' | 'reconciliation';
  requireOwnerUid?: string;
  authorizedWalletsOverride?: AuthorizedCustodyWallets;
}

export interface SettleOrderOutcome {
  ok: boolean;
  httpStatus: number;
  credited: boolean;
  completed: boolean;
  alreadyProcessed: boolean;
  quarantined: boolean;
  orderId: string;
  status: MappedLocalOrderStatus;
  transakStatus: string;
  asset: string;
  networkCode: string;
  amount: number;
  fiatAmount: number;
  fiatCurrency: string;
  fiatAmountUsd: number;
  feeFiat: number;
  destinationAddress: string;
  paymentOptionId?: string;
  failureReason?: string;
  validationErrorCode?: string;
  recipientEmail?: string;
  recipientName?: string;
  appliedThresholdUsd?: number;
  appliedQuarantineHours?: number;
  message: string;
  error?: string;
}

/**
 * Atomic, idempotent Transak order settlement engine.
 * - Credits ONLY when authoritative Transak status === 'COMPLETED'.
 * - NEVER credits 'PROCESSING', 'PENDING', 'FAILED', 'CANCELLED', 'EXPIRED', or 'REFUNDED'.
 * - Enforces segregated asset accounting: USDT -> balanceUsdt, USDC -> balanceUsdc, BTC -> balanceBtc.
 * - Uses reserved* fields on quarantine so available + reserved always matches ledger.
 * - Validates destination custody wallet, network, asset, and token contract (in prod).
 * - Guarantees single-credit idempotency via atomic Firestore transaction across transaksi/ledger/transakOrders.
 */
export async function settleTransakOrder(
  deps: TransakSettlementDeps,
  input: SettleOrderInput,
): Promise<SettleOrderOutcome> {
  const { db, fieldValue, timestampFromMillis, isProduction, env } = deps;
  const { order, source, requireOwnerUid, authorizedWalletsOverride } = input;

  const orderId = String(order?.id || '').trim();
  if (!orderId || !VALID_TRANSAK_ORDER_ID_RE.test(orderId)) {
    return {
      ok: false,
      httpStatus: 400,
      credited: false,
      completed: false,
      alreadyProcessed: false,
      quarantined: false,
      orderId,
      status: 'failed',
      transakStatus: order?.status || '',
      asset: order?.cryptoCurrency || '',
      networkCode: '',
      amount: 0,
      fiatAmount: order?.fiatAmount || 0,
      fiatCurrency: order?.fiatCurrency || 'USD',
      fiatAmountUsd: order?.fiatAmountInUsd || 0,
      feeFiat: order?.totalFeeInFiat || 0,
      destinationAddress: order?.walletAddress || '',
      validationErrorCode: 'INVALID_ORDER_ID',
      message: 'Identificador da ordem Transak inválido.',
      error: 'Identificador da ordem Transak inválido.',
    };
  }

  const ownerUid = String(order.partnerCustomerId || '').trim();
  if (requireOwnerUid && ownerUid !== requireOwnerUid) {
    return {
      ok: false,
      httpStatus: 403,
      credited: false,
      completed: false,
      alreadyProcessed: false,
      quarantined: false,
      orderId,
      status: mapTransakStatusToLocal(order.status),
      transakStatus: order.status,
      asset: order.cryptoCurrency,
      networkCode: '',
      amount: order.cryptoAmount,
      fiatAmount: order.fiatAmount,
      fiatCurrency: order.fiatCurrency,
      fiatAmountUsd: order.fiatAmountInUsd,
      feeFiat: order.totalFeeInFiat,
      destinationAddress: order.walletAddress,
      validationErrorCode: 'OWNERSHIP_MISMATCH',
      message: 'Acesso negado: esta ordem Transak não pertence à sua conta autenticada.',
      error: 'Acesso negado: esta ordem Transak não pertence à sua conta autenticada.',
    };
  }

  const transakStatus = String(order.status || '').trim().toUpperCase();
  const mappedStatus = mapTransakStatusToLocal(transakStatus);
  const txDocId = `transak_${orderId}`;
  const txRef = db.collection('transactions').doc(txDocId);
  const orderRef = db.collection('transakOrders').doc(orderId);
  const ledgerRef = db.collection('ledgerEntries').doc(txDocId);
  const feesRef = db.collection('platformSettings').doc('fees');
  const walletsRef = db.collection('platformSettings').doc('wallets');

  const incomingEventAtMs = Number(order.orderEventTimestampMs || 0);

  // Helper to record non-final/failed/validation-blocked/refunded state without EVER touching user balances or deleting history.
  const recordNonCreditedState = async (params: {
    localStatus: MappedLocalOrderStatus;
    validationErrorCode?: string;
    validationErrorMessage?: string;
  }): Promise<{
    alreadyFinalized: boolean;
    existingStatus?: MappedLocalOrderStatus;
    preservedNewerStatus?: MappedLocalOrderStatus;
    refundedAfterSettlement?: boolean;
  }> => {
    let alreadyFinalized = false;
    let existingStatus: MappedLocalOrderStatus | undefined;
    let preservedNewerStatus: MappedLocalOrderStatus | undefined;
    let refundedAfterSettlement = false;

    await db.runTransaction(async (t) => {
      const notifId = buildTransakNotifId(orderId, params.localStatus);
      const notifRef = db.collection('notifications').doc(notifId);
      const [existingOrderSnap, existingTxSnap, existingLedgerSnap, existingNotifSnap] = await Promise.all([
        t.get(orderRef),
        t.get(txRef),
        t.get(ledgerRef),
        t.get(notifRef),
      ]);
      const prevOrderData = existingOrderSnap.exists ? existingOrderSnap.data() : undefined;
      const prevTxData = existingTxSnap.exists ? existingTxSnap.data() : undefined;
      const prevSettled = isLocallySettledAndCredited(prevOrderData, prevTxData, existingLedgerSnap.exists);
      const prevLocalStatus = String(prevOrderData?.status || prevTxData?.status || '').toLowerCase() as MappedLocalOrderStatus | '';
      const prevEventAtMs = Number(prevOrderData?.lastOrderEventAtMs || 0);

      // REFUNDED after prior COMPLETED settlement: record REFUNDED explicitly without erasing ledger/tx history.
      if (prevSettled) {
        if (params.localStatus === 'refunded') {
          if (prevLocalStatus === 'refunded') {
            preservedNewerStatus = 'refunded';
            return;
          }
          refundedAfterSettlement = true;
          const resolvedOwnerUid = ownerUid || String(prevOrderData?.ownerId || prevTxData?.ownerId || '').trim();
          const normAsset = normalizeTransakAsset(order.cryptoCurrency) || String(prevOrderData?.asset || order.cryptoCurrency || 'UNKNOWN');
          const normNet = normalizeTransakNetwork(order.network);
          const netCode = normNet
            ? NETWORK_DISPLAY_CODE[normNet]
            : String(prevOrderData?.networkCode || order.network.toUpperCase() || 'UNKNOWN');
          const safeFailureReason = sanitizeFailureReason(order.failureReason);

          t.set(
            orderRef,
            {
              status: 'refunded',
              transakStatus: 'REFUNDED',
              refundedAfterSettlement: true,
              refundAdjustmentPending: true,
              lastSource: source,
              ...(incomingEventAtMs > 0 ? { lastOrderEventAtMs: Math.max(prevEventAtMs, incomingEventAtMs) } : {}),
              ...(safeFailureReason ? { failureReason: safeFailureReason, statusReason: safeFailureReason } : {}),
              refundedAt: fieldValue.serverTimestamp(),
              updatedAt: fieldValue.serverTimestamp(),
            },
            { merge: true },
          );
          if (resolvedOwnerUid) {
            t.set(
              txRef,
              {
                status: 'refunded',
                transakStatus: 'REFUNDED',
                refundedAfterSettlement: true,
                ...(safeFailureReason ? { failureReason: safeFailureReason } : {}),
                notes: 'Ordem reembolsada na Transak após liquidação prévia. Histórico e ledger preservados.',
                updatedAt: fieldValue.serverTimestamp(),
              },
              { merge: true },
            );
            if (!existingNotifSnap.exists) {
              t.set(
                notifRef,
                buildTransakNotificationDoc({
                  notifId,
                  ownerId: resolvedOwnerUid,
                  txDocId,
                  orderId,
                  localStatus: 'refunded',
                  transakStatus: 'REFUNDED',
                  asset: normAsset,
                  networkCode: netCode,
                  cryptoAmount: order.cryptoAmount || Number(prevOrderData?.cryptoAmount || 0),
                  fiatAmount: order.fiatAmount || Number(prevOrderData?.fiatAmount || 0),
                  fiatCurrency: order.fiatCurrency || String(prevOrderData?.fiatCurrency || 'USD'),
                  failureReason: safeFailureReason,
                  refundedAfterSettlement: true,
                  createdAt: fieldValue.serverTimestamp(),
                }),
              );
            }
          }
          t.set(db.collection('auditLogs').doc(), {
            action: 'TRANSAK_ORDER_REFUNDED_AFTER_CREDIT',
            targetUserId: resolvedOwnerUid,
            transactionId: txDocId,
            orderId,
            transakStatus: 'REFUNDED',
            reason: safeFailureReason || 'Reembolso Transak recebido após crédito prévio; ledger preservado.',
            performedBy: `SYSTEM_${source.toUpperCase()}`,
            createdAt: fieldValue.serverTimestamp(),
          });
          return;
        }

        alreadyFinalized = true;
        existingStatus =
          prevOrderData?.quarantined || prevTxData?.quarantined || prevTxData?.status === 'QUARANTINED'
            ? 'under_review'
            : 'completed';
        return;
      }

      // Enforce monotonic non-downgrade across states and older event timestamps.
      if (prevLocalStatus && prevLocalStatus in TRANSAK_STAGE_RANK) {
        const prevRank = TRANSAK_STAGE_RANK[prevLocalStatus as MappedLocalOrderStatus];
        const nextRank = TRANSAK_STAGE_RANK[params.localStatus];
        const isOlderTimestamp =
          prevEventAtMs > 0 &&
          incomingEventAtMs > 0 &&
          incomingEventAtMs < prevEventAtMs;
        const isTerminalLocal =
          prevLocalStatus === 'failed' ||
          prevLocalStatus === 'cancelled' ||
          prevLocalStatus === 'expired' ||
          prevLocalStatus === 'refunded';

        if (
          prevLocalStatus === 'refunded' ||
          (isTerminalLocal && params.localStatus !== 'refunded' && (nextRank < prevRank || prevLocalStatus !== params.localStatus)) ||
          (!params.validationErrorCode && (nextRank < prevRank || (isOlderTimestamp && nextRank <= prevRank)))
        ) {
          preservedNewerStatus = prevLocalStatus as MappedLocalOrderStatus;
          return;
        }
      }

      const resolvedOwnerUid = ownerUid || String(prevOrderData?.ownerId || prevTxData?.ownerId || '').trim();
      const normAsset = normalizeTransakAsset(order.cryptoCurrency) || order.cryptoCurrency || 'UNKNOWN';
      const normNet = normalizeTransakNetwork(order.network);
      const netCode = normNet ? NETWORK_DISPLAY_CODE[normNet] : order.network.toUpperCase() || 'UNKNOWN';
      const safeFailureReason = sanitizeFailureReason(order.failureReason);
      const paymentOptionId = String(order.paymentOptionId || prevOrderData?.paymentOptionId || '').trim();
      const mappedMethod = resolveLocalPaymentMethod(paymentOptionId);
      const isRejectedTransition =
        (params.localStatus === 'failed' ||
          params.localStatus === 'cancelled' ||
          params.localStatus === 'expired' ||
          params.localStatus === 'refunded') &&
        !params.validationErrorCode;
      const shouldWriteRejectedAudit =
        isRejectedTransition &&
        (prevLocalStatus !== params.localStatus ||
          Boolean(safeFailureReason && safeFailureReason !== prevOrderData?.failureReason));
      const sanitizedNotes = params.validationErrorMessage || safeFailureReason || '';

      t.set(
        orderRef,
        {
          id: orderId,
          orderId,
          ownerId: resolvedOwnerUid,
          userId: resolvedOwnerUid,
          provider: 'TRANSAK',
          environment: isProduction ? 'production' : 'demo',
          transakStatus,
          status: params.localStatus,
          credited: false,
          quarantined: false,
          asset: normAsset,
          network: normNet || order.network,
          networkCode: netCode,
          paymentOptionId,
          method: mappedMethod,
          contractAddress: order.contractAddress || '',
          destinationAddress: order.walletAddress || '',
          cryptoAmount: order.cryptoAmount,
          fiatAmount: order.fiatAmount,
          fiatCurrency: order.fiatCurrency,
          fiatAmountUsd: order.fiatAmountInUsd,
          feeFiat: order.totalFeeInFiat,
          partnerFee: order.partnerFeeInLocalCurrency,
          rateApplied: order.conversionPrice,
          transactionHash: order.transactionHash || '',
          ...(order.transactionLink ? { transactionLink: order.transactionLink } : {}),
          ...(incomingEventAtMs > 0 ? { lastOrderEventAtMs: Math.max(prevEventAtMs, incomingEventAtMs) } : {}),
          lastSource: source,
          ...(safeFailureReason
            ? {
                failureReason: safeFailureReason,
                statusReason: safeFailureReason,
              }
            : {}),
          ...(params.validationErrorCode
            ? {
                confirmationError: true,
                validationErrorCode: params.validationErrorCode,
                validationErrorMessage: params.validationErrorMessage || '',
              }
            : {}),
          updatedAt: fieldValue.serverTimestamp(),
          ...(existingOrderSnap.exists ? {} : { createdAt: fieldValue.serverTimestamp() }),
        },
        { merge: true },
      );

      if (resolvedOwnerUid) {
        t.set(
          txRef,
          {
            id: txDocId,
            ownerId: resolvedOwnerUid,
            userId: resolvedOwnerUid,
            provider: 'TRANSAK',
            externalOrderId: orderId,
            reference: txDocId,
            environment: isProduction ? 'production' : 'demo',
            type: 'buy_crypto',
            channel: 'TRANSAK_CARD',
            method: mappedMethod,
            paymentOptionId,
            fromCurrency: order.fiatCurrency,
            toCurrency: normAsset,
            asset: normAsset,
            amountFrom: order.fiatAmount,
            amountTo: order.cryptoAmount,
            amount: order.cryptoAmount,
            amountAoa: 0,
            amountUsdt: normAsset === 'USDT' ? order.cryptoAmount : 0,
            grossUsdt: normAsset === 'USDT' ? order.cryptoAmount : 0,
            fiatAmountUsd: order.fiatAmountInUsd,
            rateApplied: order.conversionPrice,
            feeAoa: 0,
            feeUsdt: 0,
            feeFiat: order.totalFeeInFiat,
            netAmount: order.cryptoAmount,
            networkCode: netCode,
            destinationAddress: order.walletAddress || '',
            contractAddress: order.contractAddress || '',
            txid: order.transactionHash || '',
            transakStatus,
            status: params.localStatus,
            idempotencyKey: txDocId,
            ...(safeFailureReason ? { failureReason: safeFailureReason } : {}),
            ...(sanitizedNotes ? { notes: sanitizedNotes } : {}),
            updatedAt: fieldValue.serverTimestamp(),
            ...(existingTxSnap.exists ? {} : { createdAt: fieldValue.serverTimestamp() }),
          },
          { merge: true },
        );

        // Idempotent in-app notification per order stage (writes once, and only enriches missing failureReason without resetting read/createdAt).
        if (!existingNotifSnap.exists) {
          t.set(
            notifRef,
            buildTransakNotificationDoc({
              notifId,
              ownerId: resolvedOwnerUid,
              txDocId,
              orderId,
              localStatus: params.localStatus,
              transakStatus,
              asset: normAsset,
              networkCode: netCode,
              cryptoAmount: order.cryptoAmount,
              fiatAmount: order.fiatAmount,
              fiatCurrency: order.fiatCurrency,
              failureReason: safeFailureReason,
              quarantined: false,
              validationErrorMessage: params.validationErrorMessage,
              createdAt: fieldValue.serverTimestamp(),
            }),
          );
        } else if (
          safeFailureReason &&
          !existingNotifSnap.data()?.failureReason &&
          (params.localStatus === 'failed' ||
            params.localStatus === 'cancelled' ||
            params.localStatus === 'expired' ||
            params.localStatus === 'refunded')
        ) {
          const enrichedNotif = buildTransakNotificationDoc({
            notifId,
            ownerId: resolvedOwnerUid,
            txDocId,
            orderId,
            localStatus: params.localStatus,
            transakStatus,
            asset: normAsset,
            networkCode: netCode,
            cryptoAmount: order.cryptoAmount,
            fiatAmount: order.fiatAmount,
            fiatCurrency: order.fiatCurrency,
            failureReason: safeFailureReason,
            quarantined: false,
            validationErrorMessage: params.validationErrorMessage,
            createdAt: existingNotifSnap.data()?.createdAt ?? fieldValue.serverTimestamp(),
          });
          t.set(
            notifRef,
            {
              title: enrichedNotif.title,
              message: enrichedNotif.message,
              failureReason: enrichedNotif.failureReason,
            },
            { merge: true },
          );
        }
      }

      if (params.validationErrorCode) {
        t.set(db.collection('auditLogs').doc(), {
          action: 'TRANSAK_CONFIRMATION_FAILED',
          targetUserId: resolvedOwnerUid,
          transactionId: txDocId,
          orderId,
          reason: sanitizeFailureReason(`${params.validationErrorCode}: ${params.validationErrorMessage || ''}`),
          performedBy: `SYSTEM_${source.toUpperCase()}`,
          createdAt: fieldValue.serverTimestamp(),
        });
      } else if (shouldWriteRejectedAudit) {
        const auditAction =
          params.localStatus === 'cancelled'
            ? 'TRANSAK_ORDER_CANCELLED'
            : params.localStatus === 'expired'
            ? 'TRANSAK_ORDER_EXPIRED'
            : params.localStatus === 'refunded'
            ? 'TRANSAK_ORDER_REFUNDED'
            : 'TRANSAK_ORDER_FAILED';
        t.set(db.collection('auditLogs').doc(), {
          action: auditAction,
          targetUserId: resolvedOwnerUid,
          transactionId: txDocId,
          orderId,
          transakStatus,
          paymentOptionId,
          reason: safeFailureReason || `Estado oficial Transak: ${transakStatus || params.localStatus.toUpperCase()}`,
          performedBy: `SYSTEM_${source.toUpperCase()}`,
          createdAt: fieldValue.serverTimestamp(),
        });
      }
    });

    return { alreadyFinalized, existingStatus, preservedNewerStatus, refundedAfterSettlement };
  };

  // STRICT GATE: Only DEFINITIVE 'COMPLETED' orders may ever be credited.
  if (transakStatus !== 'COMPLETED') {
    const safeFailureReason = sanitizeFailureReason(order.failureReason);
    const normNetNonComp = normalizeTransakNetwork(order.network);
    const netCodeNonComp = normNetNonComp ? NETWORK_DISPLAY_CODE[normNetNonComp] : order.network.toUpperCase() || '';
    const rec = await recordNonCreditedState({ localStatus: mappedStatus });
    if (rec.alreadyFinalized) {
      return {
        ok: true,
        httpStatus: 200,
        credited: false,
        completed: true,
        alreadyProcessed: true,
        quarantined: rec.existingStatus === 'under_review',
        orderId,
        status: rec.existingStatus || 'completed',
        transakStatus,
        asset: order.cryptoCurrency,
        networkCode: netCodeNonComp,
        amount: order.cryptoAmount,
        fiatAmount: order.fiatAmount,
        fiatCurrency: order.fiatCurrency,
        fiatAmountUsd: order.fiatAmountInUsd,
        feeFiat: order.totalFeeInFiat,
        destinationAddress: order.walletAddress,
        paymentOptionId: order.paymentOptionId || '',
        message: `Ordem ${orderId} já foi finalizada anteriormente (${rec.existingStatus}).`,
      };
    }
    const effectiveStatus = rec.preservedNewerStatus || mappedStatus;
    const isRejected =
      effectiveStatus === 'failed' ||
      effectiveStatus === 'cancelled' ||
      effectiveStatus === 'expired' ||
      effectiveStatus === 'refunded';
    return {
      ok: true,
      httpStatus: 200,
      credited: false,
      completed: false,
      alreadyProcessed: Boolean(rec.preservedNewerStatus) && !rec.refundedAfterSettlement,
      quarantined: false,
      orderId,
      status: effectiveStatus,
      transakStatus,
      asset: order.cryptoCurrency,
      networkCode: netCodeNonComp,
      amount: order.cryptoAmount,
      fiatAmount: order.fiatAmount,
      fiatCurrency: order.fiatCurrency,
      fiatAmountUsd: order.fiatAmountInUsd,
      feeFiat: order.totalFeeInFiat,
      destinationAddress: order.walletAddress,
      paymentOptionId: order.paymentOptionId || '',
      ...(safeFailureReason ? { failureReason: safeFailureReason } : {}),
      message: rec.refundedAfterSettlement
        ? `Ordem ${orderId} reembolsada na Transak após liquidação prévia. Histórico financeiro preservado.`
        : isRejected
        ? describeTransakFailurePt(
            rec.preservedNewerStatus ? rec.preservedNewerStatus.toUpperCase() : transakStatus,
            safeFailureReason,
          )
        : `Ordem ${orderId} em estado ${transakStatus || 'PENDING'}. O saldo só será creditado após confirmação definitiva COMPLETED e entrega dos ativos.`,
    };
  }

  // Missing customer identifier on COMPLETED order -> record confirmation failure, refuse credit.
  if (!ownerUid) {
    await recordNonCreditedState({
      localStatus: 'failed',
      validationErrorCode: 'MISSING_CUSTOMER_ID',
      validationErrorMessage: 'Ordem COMPLETED sem partnerCustomerId válido.',
    });
    return {
      ok: false,
      httpStatus: 400,
      credited: false,
      completed: false,
      alreadyProcessed: false,
      quarantined: false,
      orderId,
      status: 'failed',
      transakStatus,
      asset: order.cryptoCurrency,
      networkCode: '',
      amount: order.cryptoAmount,
      fiatAmount: order.fiatAmount,
      fiatCurrency: order.fiatCurrency,
      fiatAmountUsd: order.fiatAmountInUsd,
      feeFiat: order.totalFeeInFiat,
      destinationAddress: order.walletAddress,
      validationErrorCode: 'MISSING_CUSTOMER_ID',
      message: 'Ordem COMPLETED sem partnerCustomerId. Crédito bloqueado.',
      error: 'Ordem COMPLETED sem partnerCustomerId. Crédito bloqueado.',
    };
  }

  // Atomic idempotent settlement transaction:
  // Checks transactions/{txDocId}, transakOrders/{orderId}, and ledgerEntries/{txDocId} INSIDE the transaction.
  const userRef = db.collection('users').doc(ownerUid);

  let alreadyProcessed = false;
  let credited = false;
  let quarantined = false;
  let resultingStatus: MappedLocalOrderStatus = 'completed';
  let validationResult: DestinationValidationResult | null = null;
  let appliedThresholdUsd = 100;
  let appliedQuarantineHours = 24;
  let recipientEmail = order.email;
  let recipientName = 'Cliente';
  let existingErrorCode: string | undefined;
  let existingErrorMsg: string | undefined;

  const completedNotifId = buildTransakNotifId(orderId, 'completed');
  const reviewNotifId = buildTransakNotifId(orderId, 'under_review');
  const failedNotifId = buildTransakNotifId(orderId, 'failed');
  const completedNotifRef = db.collection('notifications').doc(completedNotifId);
  const reviewNotifRef = db.collection('notifications').doc(reviewNotifId);
  const failedNotifRef = db.collection('notifications').doc(failedNotifId);

  await db.runTransaction(async (t) => {
    const [
      existingTxSnap,
      existingOrderSnap,
      existingLedgerSnap,
      feesSnap,
      walletsSnap,
      userSnap,
      completedNotifSnap,
      reviewNotifSnap,
      failedNotifSnap,
    ] = await Promise.all([
      t.get(txRef),
      t.get(orderRef),
      t.get(ledgerRef),
      t.get(feesRef),
      t.get(walletsRef),
      t.get(userRef),
      t.get(completedNotifRef),
      t.get(reviewNotifRef),
      t.get(failedNotifRef),
    ]);

    const prevTx = existingTxSnap.exists ? existingTxSnap.data() : undefined;
    const prevOrder = existingOrderSnap.exists ? existingOrderSnap.data() : undefined;
    const prevLocalStatus = String(prevOrder?.status || prevTx?.status || '').trim().toLowerCase();
    const prevEventAtMs = Number(prevOrder?.lastOrderEventAtMs || 0);
    const prevTerminalNonCredited =
      prevLocalStatus === 'refunded' ||
      prevLocalStatus === 'cancelled' ||
      prevLocalStatus === 'expired' ||
      (prevLocalStatus === 'failed' &&
        (prevOrder?.transakStatus === 'FAILED' ||
          prevOrder?.transakStatus === 'PAYMENT_FAILED' ||
          prevOrder?.transakStatus === 'DECLINED' ||
          (prevEventAtMs > 0 && incomingEventAtMs > 0 && incomingEventAtMs < prevEventAtMs)));

    if (prevTerminalNonCredited) {
      alreadyProcessed = true;
      quarantined = false;
      resultingStatus = prevLocalStatus as MappedLocalOrderStatus;
      return;
    }

    if (isLocallySettledAndCredited(prevOrder, prevTx, existingLedgerSnap.exists)) {
      alreadyProcessed = true;
      quarantined = Boolean(
        prevOrder?.quarantined || prevTx?.quarantined || prevTx?.status === 'QUARANTINED',
      );
      resultingStatus = quarantined ? 'under_review' : 'completed';
      return;
    }

    const authorizedWallets =
      authorizedWalletsOverride ||
      extractAuthorizedCustodyWallets(walletsSnap.exists ? walletsSnap.data() : undefined, env);

    const validation = validateTransakOrderIntegrity({
      order,
      authorizedWallets,
      isProduction,
    });
    validationResult = validation;

    if (!validation.valid || !validation.asset || !validation.network || !validation.networkCode) {
      existingErrorCode = validation.code || 'VALIDATION_FAILED';
      existingErrorMsg = validation.reason || 'Falha na validação de integridade da ordem.';
      const isDeliveryMissing = existingErrorCode === 'ASSET_DELIVERY_NOT_CONFIRMED';
      resultingStatus = isDeliveryMissing ? 'processing' : 'failed';
      const rawNet = normalizeTransakNetwork(order.network);
      const fallbackNetCode = rawNet ? NETWORK_DISPLAY_CODE[rawNet] : order.network.toUpperCase() || 'UNKNOWN';
      const fallbackAsset = normalizeTransakAsset(order.cryptoCurrency) || order.cryptoCurrency || 'UNKNOWN';

      t.set(
        orderRef,
        {
          id: orderId,
          orderId,
          ownerId: ownerUid,
          userId: ownerUid,
          provider: 'TRANSAK',
          environment: isProduction ? 'production' : 'demo',
          transakStatus,
          status: resultingStatus,
          credited: false,
          quarantined: false,
          deliveryConfirmed: false,
          confirmationError: true,
          validationErrorCode: existingErrorCode,
          validationErrorMessage: existingErrorMsg,
          asset: order.cryptoCurrency,
          network: order.network,
          networkCode: fallbackNetCode,
          contractAddress: order.contractAddress || '',
          destinationAddress: order.walletAddress || '',
          cryptoAmount: order.cryptoAmount,
          fiatAmount: order.fiatAmount,
          fiatCurrency: order.fiatCurrency,
          fiatAmountUsd: order.fiatAmountInUsd,
          feeFiat: order.totalFeeInFiat,
          lastSource: source,
          updatedAt: fieldValue.serverTimestamp(),
          ...(existingOrderSnap.exists ? {} : { createdAt: fieldValue.serverTimestamp() }),
        },
        { merge: true },
      );
      t.set(db.collection('auditLogs').doc(), {
        action: 'TRANSAK_CONFIRMATION_FAILED',
        targetUserId: ownerUid,
        transactionId: txDocId,
        orderId,
        reason: `${existingErrorCode}: ${existingErrorMsg}`,
        performedBy: `SYSTEM_${source.toUpperCase()}`,
        createdAt: fieldValue.serverTimestamp(),
      });
      if (!isDeliveryMissing && !failedNotifSnap.exists) {
        t.set(
          failedNotifRef,
          buildTransakNotificationDoc({
            notifId: failedNotifId,
            ownerId: ownerUid,
            txDocId,
            orderId,
            localStatus: 'failed',
            transakStatus,
            asset: fallbackAsset,
            networkCode: fallbackNetCode,
            cryptoAmount: order.cryptoAmount,
            fiatAmount: order.fiatAmount,
            fiatCurrency: order.fiatCurrency,
            validationErrorMessage: existingErrorMsg,
            createdAt: fieldValue.serverTimestamp(),
          }),
        );
      }
      return;
    }

    const { asset, network, networkCode } = validation;
    const { availField, reservedField } = resolveWalletFields(asset);
    const fees = feesSnap.exists ? feesSnap.data() : {};
    const userData = userSnap.exists ? userSnap.data() : undefined;

    const userDocEmail = String(userData?.email || '').trim();
    if (userDocEmail) recipientEmail = userDocEmail;
    const userDocName = String(
      userData?.displayName || userData?.fullName || userData?.name || '',
    ).trim();
    if (userDocName) recipientName = userDocName;

    const quarantineEnabled = Boolean(fees?.cardQuarantineEnabled);
    const thresholdUsd = Number(fees?.cardQuarantineThresholdUsd ?? 100);
    const quarantineHours = Number(fees?.cardQuarantineHours ?? 24);
    appliedThresholdUsd = thresholdUsd;
    appliedQuarantineHours = quarantineHours;

    const usdCheckAmount =
      order.fiatAmountInUsd > 0
        ? order.fiatAmountInUsd
        : order.fiatCurrency === 'USD'
        ? order.fiatAmount
        : order.cryptoAmount;
    const shouldQuarantine = quarantineEnabled && usdCheckAmount >= thresholdUsd;
    const nowMs = Date.now();

    const commonTxFields = {
      id: txDocId,
      ownerId: ownerUid,
      userId: ownerUid,
      ownerName: recipientName,
      ownerEmail: recipientEmail,
      environment: isProduction ? 'production' : 'demo',
      type: 'buy_crypto',
      channel: 'TRANSAK_CARD',
      provider: 'TRANSAK',
      externalOrderId: orderId,
      method: resolveLocalPaymentMethod(order.paymentOptionId),
      paymentOptionId: order.paymentOptionId || '',
      reference: txDocId,
      fromCurrency: order.fiatCurrency,
      toCurrency: asset,
      asset,
      amountFrom: order.fiatAmount,
      amountTo: order.cryptoAmount,
      amount: order.cryptoAmount,
      amountAoa: 0,
      amountUsdt: asset === 'USDT' ? order.cryptoAmount : 0,
      grossUsdt: asset === 'USDT' ? order.cryptoAmount : 0,
      fiatAmountUsd: usdCheckAmount,
      rateApplied: order.conversionPrice,
      feeAoa: 0,
      feeUsdt: 0,
      feeFiat: order.totalFeeInFiat,
      partnerFee: order.partnerFeeInLocalCurrency,
      netAmount: order.cryptoAmount,
      networkCode,
      network,
      destinationAddress: order.walletAddress,
      contractAddress: order.contractAddress || '',
      txid: order.transactionHash || '',
      transakStatus,
      idempotencyKey: txDocId,
      updatedAt: fieldValue.serverTimestamp(),
      ...(existingTxSnap.exists ? {} : { createdAt: fieldValue.serverTimestamp() }),
    };

    if (shouldQuarantine) {
      quarantined = true;
      credited = true; // Funds are reserved/locked atomically in reserved* balance
      resultingStatus = 'under_review';
      const releaseAt = timestampFromMillis(nowMs + quarantineHours * 3600 * 1000);

      t.set(txRef, {
        ...commonTxFields,
        status: 'under_review',
        quarantined: true,
        fraudReason: 'AUTO_CARD_QUARANTINE',
        quarantineReleaseAt: releaseAt,
      });

      t.set(orderRef, {
        id: orderId,
        orderId,
        ownerId: ownerUid,
        userId: ownerUid,
        provider: 'TRANSAK',
        environment: isProduction ? 'production' : 'demo',
        transakStatus,
        status: 'under_review',
        credited: true,
        creditedField: reservedField,
        quarantined: true,
        asset,
        network,
        networkCode,
        paymentOptionId: order.paymentOptionId || '',
        method: resolveLocalPaymentMethod(order.paymentOptionId),
        contractAddress: order.contractAddress || '',
        destinationAddress: order.walletAddress,
        cryptoAmount: order.cryptoAmount,
        fiatAmount: order.fiatAmount,
        fiatCurrency: order.fiatCurrency,
        fiatAmountUsd: usdCheckAmount,
        feeFiat: order.totalFeeInFiat,
        partnerFee: order.partnerFeeInLocalCurrency,
        rateApplied: order.conversionPrice,
        transactionHash: order.transactionHash || '',
        lastSource: source,
        deliveryConfirmed: true,
        ...(order.transactionLink ? { transactionLink: order.transactionLink } : {}),
        ...(incomingEventAtMs > 0 ? { lastOrderEventAtMs: incomingEventAtMs } : {}),
        confirmationError: false,
        quarantineReleaseAt: releaseAt,
        settledAt: fieldValue.serverTimestamp(),
        updatedAt: fieldValue.serverTimestamp(),
        ...(existingOrderSnap.exists ? {} : { createdAt: fieldValue.serverTimestamp() }),
      });

      t.set(
        userRef,
        {
          [reservedField]: fieldValue.increment(order.cryptoAmount),
          cardQuarantineAmounts: {
            [asset]: fieldValue.increment(order.cryptoAmount),
          },
          updatedAt: fieldValue.serverTimestamp(),
        },
        { merge: true },
      );

      t.set(ledgerRef, {
        id: txDocId,
        operationId: txDocId,
        ownerId: ownerUid,
        userId: ownerUid,
        entryType: 'buy',
        direction: 'LOCK',
        type: 'LOCK',
        channel: 'TRANSAK_CARD',
        source: 'TRANSAK_CARD',
        referenceId: txDocId,
        reference: txDocId,
        debitAccount: 'provider:transak',
        creditAccount: `user:${ownerUid}:reserved:${asset}`,
        asset,
        amount: order.cryptoAmount,
        networkCode,
        feeFiat: order.totalFeeInFiat,
        fiatAmount: order.fiatAmount,
        fiatCurrency: order.fiatCurrency,
        fiatAmountUsd: usdCheckAmount,
        environment: isProduction ? 'production' : 'demo',
        description: `Compra cartão Transak em quarentena preventiva (${order.cryptoAmount} ${asset} · ${networkCode})`,
        actorUid: `system:${source}`,
        actorEmail: 'system@usemoneypay.site',
        createdAt: fieldValue.serverTimestamp(),
      });

      t.set(db.collection('auditLogs').doc(), {
        action: 'FRAUD_HOLD',
        targetUserId: ownerUid,
        transactionId: txDocId,
        orderId,
        reason: `Depósito por cartão ($${usdCheckAmount}) >= limite ($${thresholdUsd})`,
        quarantineHours,
        performedBy: `SYSTEM_${source.toUpperCase()}`,
        createdAt: fieldValue.serverTimestamp(),
      });

      if (!reviewNotifSnap.exists) {
        t.set(
          reviewNotifRef,
          buildTransakNotificationDoc({
            notifId: reviewNotifId,
            ownerId: ownerUid,
            txDocId,
            orderId,
            localStatus: 'under_review',
            transakStatus,
            asset,
            networkCode,
            cryptoAmount: order.cryptoAmount,
            fiatAmount: order.fiatAmount,
            fiatCurrency: order.fiatCurrency,
            quarantined: true,
            quarantineHours,
            createdAt: fieldValue.serverTimestamp(),
          }),
        );
      }
    } else {
      quarantined = false;
      credited = true;
      resultingStatus = 'completed';

      t.set(txRef, {
        ...commonTxFields,
        status: 'completed',
        quarantined: false,
      });

      t.set(orderRef, {
        id: orderId,
        orderId,
        ownerId: ownerUid,
        userId: ownerUid,
        provider: 'TRANSAK',
        environment: isProduction ? 'production' : 'demo',
        transakStatus,
        status: 'completed',
        credited: true,
        creditedField: availField,
        quarantined: false,
        asset,
        network,
        networkCode,
        paymentOptionId: order.paymentOptionId || '',
        method: resolveLocalPaymentMethod(order.paymentOptionId),
        contractAddress: order.contractAddress || '',
        destinationAddress: order.walletAddress,
        cryptoAmount: order.cryptoAmount,
        fiatAmount: order.fiatAmount,
        fiatCurrency: order.fiatCurrency,
        fiatAmountUsd: usdCheckAmount,
        feeFiat: order.totalFeeInFiat,
        partnerFee: order.partnerFeeInLocalCurrency,
        rateApplied: order.conversionPrice,
        transactionHash: order.transactionHash || '',
        lastSource: source,
        deliveryConfirmed: true,
        ...(order.transactionLink ? { transactionLink: order.transactionLink } : {}),
        ...(incomingEventAtMs > 0 ? { lastOrderEventAtMs: incomingEventAtMs } : {}),
        confirmationError: false,
        settledAt: fieldValue.serverTimestamp(),
        updatedAt: fieldValue.serverTimestamp(),
        ...(existingOrderSnap.exists ? {} : { createdAt: fieldValue.serverTimestamp() }),
      });

      t.set(
        userRef,
        {
          [availField]: fieldValue.increment(order.cryptoAmount),
          updatedAt: fieldValue.serverTimestamp(),
        },
        { merge: true },
      );

      t.set(ledgerRef, {
        id: txDocId,
        operationId: txDocId,
        ownerId: ownerUid,
        userId: ownerUid,
        entryType: 'buy',
        direction: 'CREDIT',
        type: 'CREDIT',
        channel: 'TRANSAK_CARD',
        source: 'TRANSAK_CARD',
        referenceId: txDocId,
        reference: txDocId,
        debitAccount: 'provider:transak',
        creditAccount: `user:${ownerUid}:${asset}`,
        asset,
        amount: order.cryptoAmount,
        networkCode,
        feeFiat: order.totalFeeInFiat,
        fiatAmount: order.fiatAmount,
        fiatCurrency: order.fiatCurrency,
        fiatAmountUsd: usdCheckAmount,
        environment: isProduction ? 'production' : 'demo',
        description: `Compra cartão Transak confirmada (${order.cryptoAmount} ${asset} · ${networkCode})`,
        actorUid: `system:${source}`,
        actorEmail: 'system@usemoneypay.site',
        createdAt: fieldValue.serverTimestamp(),
      });

      if (!completedNotifSnap.exists) {
        t.set(
          completedNotifRef,
          buildTransakNotificationDoc({
            notifId: completedNotifId,
            ownerId: ownerUid,
            txDocId,
            orderId,
            localStatus: 'completed',
            transakStatus,
            asset,
            networkCode,
            cryptoAmount: order.cryptoAmount,
            fiatAmount: order.fiatAmount,
            fiatCurrency: order.fiatCurrency,
            createdAt: fieldValue.serverTimestamp(),
          }),
        );
      }
    }
  });

  if (existingErrorCode) {
    return {
      ok: false,
      httpStatus: 422,
      credited: false,
      completed: false,
      alreadyProcessed: false,
      quarantined: false,
      orderId,
      status: existingErrorCode === 'ASSET_DELIVERY_NOT_CONFIRMED' ? 'processing' : 'failed',
      transakStatus,
      asset: order.cryptoCurrency,
      networkCode: order.network.toUpperCase(),
      amount: order.cryptoAmount,
      fiatAmount: order.fiatAmount,
      fiatCurrency: order.fiatCurrency,
      fiatAmountUsd: order.fiatAmountInUsd,
      feeFiat: order.totalFeeInFiat,
      destinationAddress: order.walletAddress,
      validationErrorCode: existingErrorCode,
      message: existingErrorMsg || 'Ordem bloqueada por falha de validação de segurança.',
      error: existingErrorMsg || 'Ordem bloqueada por falha de validação de segurança.',
    };
  }

  const isCompletedStatus = resultingStatus === 'completed' || resultingStatus === 'under_review';
  const settledValidation = validationResult as DestinationValidationResult | null;
  const finalAsset =
    settledValidation?.asset || normalizeTransakAsset(order.cryptoCurrency) || order.cryptoCurrency;
  const finalNetCode =
    settledValidation?.networkCode ||
    (normalizeTransakNetwork(order.network)
      ? NETWORK_DISPLAY_CODE[normalizeTransakNetwork(order.network)!]
      : '');

  return {
    ok: true,
    httpStatus: 200,
    credited,
    completed: isCompletedStatus,
    alreadyProcessed,
    quarantined,
    orderId,
    status: resultingStatus,
    transakStatus,
    asset: finalAsset,
    networkCode: finalNetCode,
    amount: order.cryptoAmount,
    fiatAmount: order.fiatAmount,
    fiatCurrency: order.fiatCurrency,
    fiatAmountUsd: order.fiatAmountInUsd,
    feeFiat: order.totalFeeInFiat,
    destinationAddress: order.walletAddress,
    paymentOptionId: order.paymentOptionId || '',
    recipientEmail,
    recipientName,
    appliedThresholdUsd,
    appliedQuarantineHours,
    message: !isCompletedStatus
      ? `Ordem ${orderId} preserva estado terminal (${resultingStatus}). Nenhum crédito efetuado.`
      : alreadyProcessed
      ? `Ordem ${orderId} já se encontrava processada (${resultingStatus}).`
      : quarantined
      ? `Ordem ${orderId} confirmada e retida em reserva preventiva por ${appliedQuarantineHours}h (${order.cryptoAmount} ${finalAsset}).`
      : `Depósito confirmado! ${order.cryptoAmount} ${finalAsset} (${finalNetCode}) creditados na sua carteira.`,
  };
}

export interface ReconciliationSummary {
  totalCardPurchases: number;
  totalCardVolumeUsd: number;
  totalUsdt: number;
  totalUsdc: number;
  totalBtc: number;
  completedOrders: number;
  pendingOrders: number;
  rejectedOrders: number;
  confirmationFailures: number;
  accountingDivergences: number;
}

export interface ReconciliationDivergence {
  orderId: string;
  kind: 'PAID_WITHOUT_CREDIT' | 'CREDIT_WITHOUT_PAYMENT' | 'AMOUNT_MISMATCH' | 'ASSET_MISMATCH' | 'WALLET_MISMATCH' | 'LEDGER_MISSING';
  details: string;
  transakStatus?: string;
  localStatus?: string;
  transakAmount?: number;
  localAmount?: number;
  transakAsset?: string;
  localAsset?: string;
}

export interface ReconciliationResult {
  ok: boolean;
  generatedAt: string;
  environment: 'production' | 'staging';
  summary: ReconciliationSummary;
  paidWithoutCredit: string[];
  creditWithoutPayment: string[];
  pendingOrderIds: string[];
  rejectedOrderIds: string[];
  confirmationFailureIds: string[];
  divergences: ReconciliationDivergence[];
  autoSettledOrderIds: string[];
  autoSettledOutcomes?: SettleOrderOutcome[];
  syncedStateOrderIds?: string[];
  errors: string[];
}

export async function reconcileTransakOrders(params: {
  db: TransakDbAdapter;
  fieldValue: TransakSettlementDeps['fieldValue'];
  timestampFromMillis: TransakSettlementDeps['timestampFromMillis'];
  isProduction: boolean;
  transakClient: ReturnType<typeof createTransakApiClient>;
  autoSettle?: boolean;
  authorizedWalletsOverride?: AuthorizedCustodyWallets;
  env?: NodeJS.ProcessEnv;
}): Promise<ReconciliationResult> {
  const {
    db,
    fieldValue,
    timestampFromMillis,
    isProduction,
    transakClient,
    autoSettle = false,
    authorizedWalletsOverride,
    env,
  } = params;

  const errors: string[] = [];
  const divergences: ReconciliationDivergence[] = [];
  const paidWithoutCredit: string[] = [];
  const creditWithoutPayment: string[] = [];
  const pendingOrderIds: string[] = [];
  const rejectedOrderIds: string[] = [];
  const confirmationFailureIds: string[] = [];
  const autoSettledOrderIds: string[] = [];
  const autoSettledOutcomes: SettleOrderOutcome[] = [];
  const syncedStateOrderIds: string[] = [];

  const [ordersSnap, txSnap, ledgerSnap, walletsSnap] = await Promise.all([
    db.collection('transakOrders').limit(300).get(),
    db.collection('transactions').where('provider', '==', 'TRANSAK').limit(300).get(),
    db.collection('ledgerEntries').where('channel', '==', 'TRANSAK_CARD').limit(300).get(),
    db.collection('platformSettings').doc('wallets').get(),
  ]);

  const authorizedWallets =
    authorizedWalletsOverride ||
    extractAuthorizedCustodyWallets(walletsSnap.exists ? walletsSnap.data() : undefined, env);

  const localOrders = new Map<string, Record<string, any>>();
  for (const doc of ordersSnap.docs) {
    const data = doc.data();
    if (data) localOrders.set(doc.id, data);
  }

  const localTxByOrderId = new Map<string, Record<string, any>>();
  for (const doc of txSnap.docs) {
    const data = doc.data();
    const oid = String(data?.externalOrderId || doc.id.replace(/^transak_/, '')).trim();
    if (data && oid) localTxByOrderId.set(oid, data);
  }

  const ledgerByOrderId = new Map<string, Record<string, any>>();
  for (const doc of ledgerSnap.docs) {
    const data = doc.data();
    const oid = String(data?.referenceId || data?.reference || doc.id)
      .trim()
      .replace(/^transak_/, '');
    if (data && oid) ledgerByOrderId.set(oid, data);
  }

  const remoteOrders = new Map<string, TransakOrderData>();
  const tokenRes = await transakClient.getAccessToken();
  if (!tokenRes.ok || !tokenRes.data) {
    errors.push(tokenRes.error || 'Falha ao obter accessToken da Transak.');
  } else {
    const listRes = await transakClient.fetchOrdersList({ limit: 100, skip: 0 }, tokenRes.data);
    if (!listRes.ok || !listRes.data) {
      errors.push(listRes.error || 'Falha ao listar ordens da Transak.');
    } else {
      for (const ord of listRes.data) {
        remoteOrders.set(ord.id, ord);
      }
    }

    // Refresh any local non-final/uncredited orders (including ON_HOLD_PENDING_DELIVERY_FROM_TRANSAK / under_review) when webhook was missed.
    for (const [oid, lOrder] of localOrders.entries()) {
      const localStatus = String(lOrder?.status || '').toLowerCase();
      const needsRefresh =
        localStatus === 'pending' ||
        localStatus === 'processing' ||
        (localStatus === 'under_review' && !lOrder?.credited && !lOrder?.quarantined);
      if (!remoteOrders.has(oid) && needsRefresh) {
        const single = await transakClient.fetchOrderById(oid, tokenRes.data);
        if (single.ok && single.data) {
          remoteOrders.set(oid, single.data);
        } else if (single.error) {
          errors.push(`Ordem ${oid}: ${single.error}`);
        }
      }
    }
  }

  const allOrderIds = new Set<string>([
    ...localOrders.keys(),
    ...localTxByOrderId.keys(),
    ...remoteOrders.keys(),
  ]);

  let totalCardPurchases = 0;
  let totalCardVolumeUsd = 0;
  let totalUsdt = 0;
  let totalUsdc = 0;
  let totalBtc = 0;
  let completedOrders = 0;
  let pendingOrders = 0;
  let rejectedOrders = 0;
  let confirmationFailures = 0;

  for (const oid of allOrderIds) {
    const remote = remoteOrders.get(oid);
    const localOrd = localOrders.get(oid);
    const localTx = localTxByOrderId.get(oid);
    const ledger = ledgerByOrderId.get(oid);

    const localStatus = String(localOrd?.status || localTx?.status || '').toLowerCase();
    const isLocallyCredited = isLocallySettledAndCredited(localOrd, localTx, Boolean(ledger));

    const asset = String(remote?.cryptoCurrency || localOrd?.asset || localTx?.asset || '').toUpperCase();
    const amount = Number(remote?.cryptoAmount ?? localOrd?.cryptoAmount ?? localTx?.amount ?? 0);
    const usdVal = Number(
      remote?.fiatAmountInUsd ?? localOrd?.fiatAmountUsd ?? localTx?.fiatAmountUsd ?? 0,
    );

    if (localOrd?.confirmationError) {
      confirmationFailures += 1;
      confirmationFailureIds.push(oid);
    }

    if (remote) {
      const rStatus = remote.status.toUpperCase();
      if (rStatus === 'COMPLETED') {
        completedOrders += 1;
        totalCardPurchases += 1;
        totalCardVolumeUsd += usdVal > 0 ? usdVal : 0;
        if (asset === 'USDT') totalUsdt += amount;
        else if (asset === 'USDC') totalUsdc += amount;
        else if (asset === 'BTC') totalBtc += amount;

        if (!isLocallyCredited) {
          paidWithoutCredit.push(oid);
          divergences.push({
            orderId: oid,
            kind: 'PAID_WITHOUT_CREDIT',
            details: `Ordem COMPLETED na Transak (${amount} ${asset}) sem crédito registado no Firestore.`,
            transakStatus: rStatus,
            localStatus: localStatus || 'absent',
            transakAmount: amount,
            transakAsset: asset,
          });

          if (autoSettle) {
            const settleRes = await settleTransakOrder(
              { db, fieldValue, timestampFromMillis, isProduction, env },
              { order: remote, source: 'reconciliation', authorizedWalletsOverride: authorizedWallets },
            );
            if (settleRes.ok && settleRes.credited) {
              autoSettledOrderIds.push(oid);
              autoSettledOutcomes.push(settleRes);
            } else if (!settleRes.ok) {
              confirmationFailures += 1;
              if (!confirmationFailureIds.includes(oid)) confirmationFailureIds.push(oid);
              errors.push(`Auto-liquidação ${oid} bloqueada: ${settleRes.error}`);
            }
          }
        } else {
          // Verify ledger exists and amount/asset/wallet match
          if (!ledger) {
            divergences.push({
              orderId: oid,
              kind: 'LEDGER_MISSING',
              details: `Ordem ${oid} creditada no saldo mas sem lançamento correspondente em ledgerEntries.`,
              transakStatus: rStatus,
              localStatus,
            });
          }
          const localAmt = Number(localOrd?.cryptoAmount ?? localTx?.amount ?? 0);
          const tol = asset === 'BTC' ? 1e-6 : 1e-4;
          if (Math.abs(localAmt - remote.cryptoAmount) > tol) {
            divergences.push({
              orderId: oid,
              kind: 'AMOUNT_MISMATCH',
              details: `Valor divergente: Transak=${remote.cryptoAmount} vs Local=${localAmt}.`,
              transakAmount: remote.cryptoAmount,
              localAmount: localAmt,
              transakAsset: remote.cryptoCurrency,
              localAsset: String(localOrd?.asset || localTx?.asset || ''),
            });
          }
          const localAsset = String(localOrd?.asset || localTx?.asset || '').toUpperCase();
          if (localAsset && localAsset !== remote.cryptoCurrency.toUpperCase()) {
            divergences.push({
              orderId: oid,
              kind: 'ASSET_MISMATCH',
              details: `Ativo divergente: Transak=${remote.cryptoCurrency} vs Local=${localAsset}.`,
              transakAsset: remote.cryptoCurrency,
              localAsset,
            });
          }
          const normNet = normalizeTransakNetwork(remote.network);
          const expectedWallet = normNet ? authorizedWallets[normNet] : '';
          if (
            expectedWallet &&
            remote.walletAddress &&
            (normNet === 'mainnet'
              ? remote.walletAddress !== expectedWallet
              : remote.walletAddress.toLowerCase() !== expectedWallet.toLowerCase())
          ) {
            divergences.push({
              orderId: oid,
              kind: 'WALLET_MISMATCH',
              details: `Carteira de destino divergente da carteira autorizada para ${normNet}.`,
            });
          }
        }
      } else if (
        rStatus === 'FAILED' ||
        rStatus === 'PAYMENT_FAILED' ||
        rStatus === 'DECLINED' ||
        rStatus === 'CANCELLED' ||
        rStatus === 'CANCELED' ||
        rStatus === 'EXPIRED' ||
        rStatus === 'REFUNDED'
      ) {
        rejectedOrders += 1;
        rejectedOrderIds.push(oid);
        if (isLocallyCredited) {
          creditWithoutPayment.push(oid);
          divergences.push({
            orderId: oid,
            kind: 'CREDIT_WITHOUT_PAYMENT',
            details: `Ordem creditada localmente mas com estado Transak=${rStatus}.`,
            transakStatus: rStatus,
            localStatus,
          });
        }
        const expectedLocal = mapTransakStatusToLocal(rStatus);
        if (autoSettle && (localOrd || localTx || rStatus === 'REFUNDED') && localStatus !== expectedLocal) {
          const syncRes = await settleTransakOrder(
            { db, fieldValue, timestampFromMillis, isProduction, env },
            { order: remote, source: 'reconciliation', authorizedWalletsOverride: authorizedWallets },
          );
          if (syncRes.ok && syncRes.status === expectedLocal) {
            syncedStateOrderIds.push(oid);
          }
        }
      } else {
        pendingOrders += 1;
        pendingOrderIds.push(oid);
        if (isLocallyCredited) {
          creditWithoutPayment.push(oid);
          divergences.push({
            orderId: oid,
            kind: 'CREDIT_WITHOUT_PAYMENT',
            details: `Ordem creditada localmente antes da confirmação definitiva (Transak=${rStatus}).`,
            transakStatus: rStatus,
            localStatus,
          });
        }
        const expectedLocal = mapTransakStatusToLocal(rStatus);
        if (autoSettle && (localOrd || localTx) && localStatus !== expectedLocal) {
          const syncRes = await settleTransakOrder(
            { db, fieldValue, timestampFromMillis, isProduction, env },
            { order: remote, source: 'reconciliation', authorizedWalletsOverride: authorizedWallets },
          );
          if (syncRes.ok && syncRes.status === expectedLocal) {
            syncedStateOrderIds.push(oid);
          }
        }
      }
    } else {
      // Only local record exists (Transak list did not include it)
      if (isLocallyCredited) {
        completedOrders += 1;
        totalCardPurchases += 1;
        totalCardVolumeUsd += usdVal > 0 ? usdVal : 0;
        if (asset === 'USDT') totalUsdt += amount;
        else if (asset === 'USDC') totalUsdc += amount;
        else if (asset === 'BTC') totalBtc += amount;

        if (!ledger) {
          divergences.push({
            orderId: oid,
            kind: 'LEDGER_MISSING',
            details: `Ordem local ${oid} creditada sem lançamento em ledgerEntries.`,
            localStatus,
          });
        }
        if (tokenRes.ok && errors.length === 0) {
          creditWithoutPayment.push(oid);
          divergences.push({
            orderId: oid,
            kind: 'CREDIT_WITHOUT_PAYMENT',
            details: `Ordem local creditada ${oid} não encontrada nas últimas ordens da API Transak.`,
            localStatus,
          });
        }
      } else if (
        localStatus === 'failed' ||
        localStatus === 'cancelled' ||
        localStatus === 'expired' ||
        localStatus === 'refunded'
      ) {
        rejectedOrders += 1;
        rejectedOrderIds.push(oid);
      } else {
        pendingOrders += 1;
        pendingOrderIds.push(oid);
      }
    }
  }

  return {
    ok: errors.length === 0,
    generatedAt: new Date().toISOString(),
    environment: isProduction ? 'production' : 'staging',
    summary: {
      totalCardPurchases,
      totalCardVolumeUsd: Number(totalCardVolumeUsd.toFixed(2)),
      totalUsdt: Number(totalUsdt.toFixed(6)),
      totalUsdc: Number(totalUsdc.toFixed(6)),
      totalBtc: Number(totalBtc.toFixed(8)),
      completedOrders,
      pendingOrders,
      rejectedOrders,
      confirmationFailures,
      accountingDivergences: divergences.length,
    },
    paidWithoutCredit,
    creditWithoutPayment,
    pendingOrderIds,
    rejectedOrderIds,
    confirmationFailureIds,
    divergences,
    autoSettledOrderIds,
    autoSettledOutcomes,
    syncedStateOrderIds,
    errors,
  };
}
