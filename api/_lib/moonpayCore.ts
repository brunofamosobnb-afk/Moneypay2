import crypto from 'crypto';

export const EVM_ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;
export const TRON_ADDRESS_RE = /^T[1-9A-HJ-NP-Za-km-z]{33}$/;
export const VALID_MOONPAY_ORDER_ID_RE = /^[a-zA-Z0-9_-]{4,128}$/;

export const MOONPAY_ALLOWED_WIDGET_ORIGINS = new Set([
  'https://buy.moonpay.com',
  'https://buy-sandbox.moonpay.com',
]);

export const MOONPAY_API_BASE_URL = 'https://api.moonpay.com';
export const MOONPAY_DEFAULT_WEBHOOK_MAX_SKEW_SEC = 300; // 5 minutes anti-replay window

export type AuthorizedMoonPayAsset = 'USDT' | 'USDC';
export type AuthorizedMoonPayNetwork = 'polygon' | 'bsc' | 'tron';
export type AuthorizedMoonPayFiat = 'EUR' | 'USD';
export type MoonPayPaymentMethod = 'credit_debit_card' | 'apple_pay' | 'sepa_bank_transfer';

export const MOONPAY_NETWORK_DISPLAY_CODE: Record<AuthorizedMoonPayNetwork, string> = {
  polygon: 'POLYGON',
  bsc: 'BEP20',
  tron: 'TRC20',
};

export const MOONPAY_NETWORK_LABEL: Record<AuthorizedMoonPayNetwork, string> = {
  polygon: 'Polygon',
  bsc: 'BNB Smart Chain (BEP20)',
  tron: 'TRON (TRC20)',
};

export const MOONPAY_CURRENCY_CODE_MAP: Record<
  AuthorizedMoonPayNetwork,
  Partial<Record<AuthorizedMoonPayAsset, string>>
> = {
  polygon: {
    USDT: 'usdt_polygon',
    USDC: 'usdc_polygon',
  },
  bsc: {
    USDT: 'usdt_bsc',
    USDC: 'usdc_bsc',
  },
  tron: {
    USDT: 'usdt_trx',
  },
};

const REVERSE_MOONPAY_CURRENCY_MAP: Record<
  string,
  { asset: AuthorizedMoonPayAsset; network: AuthorizedMoonPayNetwork }
> = {
  usdt_polygon: { asset: 'USDT', network: 'polygon' },
  usdt_bsc: { asset: 'USDT', network: 'bsc' },
  usdt_trx: { asset: 'USDT', network: 'tron' },
  usdc_polygon: { asset: 'USDC', network: 'polygon' },
  usdc_bsc: { asset: 'USDC', network: 'bsc' },
};

export const MOONPAY_ALLOWED_PAYMENT_METHODS: readonly MoonPayPaymentMethod[] = [
  'credit_debit_card',
  'apple_pay',
  'sepa_bank_transfer',
];

export type MappedMoonPayStatus =
  | 'pending'
  | 'processing'
  | 'under_review'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'expired'
  | 'refunded';

const MOONPAY_STAGE_RANK: Record<MappedMoonPayStatus, number> = {
  pending: 1,
  processing: 2,
  under_review: 3,
  failed: 4,
  cancelled: 4,
  expired: 4,
  completed: 5,
  refunded: 6,
};

export interface AuthorizedMoonPayWallets {
  polygon: string;
  bsc: string;
  tron: string;
}

export interface MoonPayEnvConfig {
  environment: 'SANDBOX' | 'PRODUCTION';
  isProduction: boolean;
  apiKey: string;
  secretKey: string;
  webhookKey: string;
  widgetBaseUrl: string;
}

export interface MoonPayConfigValidationResult {
  ok: boolean;
  code?:
    | 'MISSING_API_KEY'
    | 'MISSING_SECRET_KEY'
    | 'INVALID_API_KEY_PREFIX'
    | 'INVALID_SECRET_KEY_PREFIX'
    | 'ENV_API_KEY_MISMATCH'
    | 'ENV_SECRET_KEY_MISMATCH';
  error?: string;
  config?: MoonPayEnvConfig;
}

export interface MoonPayOrderData {
  id: string;
  externalTransactionId: string;
  externalCustomerId: string;
  status: string;
  currencyCode: string;
  baseCurrencyCode: string;
  baseCurrencyAmount: number;
  quoteCurrencyAmount: number;
  feeAmount: number;
  extraFeeAmount: number;
  networkFeeAmount: number;
  quoteCurrencyPrice: number;
  walletAddress: string;
  cryptoTransactionId: string;
  paymentMethod: string;
  email: string;
  failureReason: string;
  usdRate: number;
  fiatAmountUsd: number;
  createdAt: string;
  updatedAt: string;
  orderEventTimestampMs: number;
  raw: Record<string, unknown>;
}

export interface MoonPayDbDocRef {
  get(): Promise<{ exists: boolean; data(): Record<string, any> | undefined }>;
}

export interface MoonPayDbQuery {
  limit(n: number): MoonPayDbQuery;
  get(): Promise<{
    docs: Array<{ id: string; data(): Record<string, any> }>;
  }>;
}

export interface MoonPayDbCollection {
  doc(id?: string): MoonPayDbDocRef;
  where(field: string, op: string, value: unknown): MoonPayDbQuery;
  limit(n: number): MoonPayDbQuery;
  get(): Promise<{
    docs: Array<{ id: string; data(): Record<string, any> }>;
  }>;
}

export interface MoonPayDbTransaction {
  get(ref: MoonPayDbDocRef): Promise<{ exists: boolean; data(): Record<string, any> | undefined }>;
  set(ref: MoonPayDbDocRef, data: Record<string, any>, options?: { merge?: boolean }): unknown;
}

export interface MoonPayDbAdapter {
  collection(name: string): MoonPayDbCollection;
  runTransaction<T>(fn: (tx: MoonPayDbTransaction) => Promise<T>): Promise<T>;
}

export interface MoonPaySettlementContext {
  db: MoonPayDbAdapter;
  fieldValue: {
    increment(n: number): unknown;
    serverTimestamp(): unknown;
  };
  timestampFromMillis(ms: number): unknown;
  isProduction: boolean;
}

export interface MoonPaySettlementResult {
  ok: boolean;
  httpStatus: number;
  credited: boolean;
  completed: boolean;
  alreadyProcessed: boolean;
  quarantined: boolean;
  orderId: string;
  externalTransactionId?: string;
  status: MappedMoonPayStatus;
  moonpayStatus: string;
  asset: string;
  networkCode: string;
  amount: number;
  fiatAmount: number;
  fiatCurrency: string;
  fiatAmountUsd: number;
  feeFiat: number;
  destinationAddress: string;
  txid?: string;
  failureReason?: string;
  validationErrorCode?: string;
  recipientEmail?: string;
  recipientName?: string;
  appliedThresholdUsd?: number;
  appliedQuarantineHours?: number;
  message: string;
  error?: string;
}

export interface MoonPayCurrencyDescriptor {
  code: string;
  type: string;
  name: string;
  isSuspended: boolean;
  supportsLiveMode: boolean;
  supportsTestMode: boolean;
  isSupportedInUS?: boolean;
  minBuyAmount?: number;
  maxBuyAmount?: number;
}

export interface MoonPayLiveQuote {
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

export interface MoonPayApiClient {
  fetchCurrencies(): Promise<{
    ok: boolean;
    status: number;
    data?: MoonPayCurrencyDescriptor[];
    error?: string;
  }>;
  fetchBuyQuote(params: {
    currencyCode: string;
    baseCurrencyCode: string;
    baseCurrencyAmount: number;
    paymentMethod?: MoonPayPaymentMethod;
  }): Promise<{
    ok: boolean;
    status: number;
    data?: MoonPayLiveQuote;
    error?: string;
  }>;
  fetchTransactionById(txId: string): Promise<{
    ok: boolean;
    status: number;
    data?: MoonPayOrderData;
    error?: string;
  }>;
  fetchTransactionByExternalId(extId: string): Promise<{
    ok: boolean;
    status: number;
    data?: MoonPayOrderData;
    error?: string;
  }>;
  fetchTransactionsList(params?: { limit?: number; offset?: number }): Promise<{
    ok: boolean;
    status: number;
    data?: MoonPayOrderData[];
    error?: string;
  }>;
}

function cleanEnvValue(raw?: string): string {
  return String(raw || '').replace(/['"]/g, '').trim();
}

export function sanitizeMoonPayFailureReason(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let text = raw.replace(/\s+/g, ' ').trim();
  if (!text) return '';
  text = text.replace(/\b(cvv2?|cvc2?|security\s*code)\s*[:=#-]?\s*\d{3,4}\b/gi, '$1:[REDACTED]');
  text = text.replace(/\b(exp(?:iry|iration)?|valid\s*thru)\s*[:=#-]?\s*\d{2}\s*\/\s*\d{2,4}\b/gi, '$1:[REDACTED]');
  text = text.replace(/(?:\d[ -]?){12,18}\d/g, '[CARD_REDACTED]');
  text = text.replace(/\beyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\b/g, '[TOKEN_REDACTED]');
  return text.slice(0, 240).trim();
}

export function validateMoonPayConfig(env: Record<string, string | undefined>): MoonPayConfigValidationResult {
  const rawEnv = cleanEnvValue(env.VITE_MOONPAY_ENV) || 'SANDBOX';
  const isProduction = rawEnv.toUpperCase() === 'PRODUCTION';
  const apiKey = cleanEnvValue(env.VITE_MOONPAY_API_KEY);
  const secretKey = cleanEnvValue(env.MOONPAY_SECRET_KEY);
  const webhookKey = cleanEnvValue(env.MOONPAY_WEBHOOK_KEY);

  if (!apiKey) {
    return {
      ok: false,
      code: 'MISSING_API_KEY',
      error: 'Credencial VITE_MOONPAY_API_KEY não configurada no servidor.',
    };
  }
  if (!secretKey) {
    return {
      ok: false,
      code: 'MISSING_SECRET_KEY',
      error: 'Credencial MOONPAY_SECRET_KEY não configurada no servidor.',
    };
  }
  if (
    apiKey.startsWith('sk_') ||
    apiKey.startsWith('wk_') ||
    (!apiKey.startsWith('pk_test_') && !apiKey.startsWith('pk_live_'))
  ) {
    return {
      ok: false,
      code: 'INVALID_API_KEY_PREFIX',
      error: 'VITE_MOONPAY_API_KEY deve ser uma Publishable Key oficial (pk_test_... ou pk_live_...).',
    };
  }
  if (
    secretKey.startsWith('wk_') ||
    secretKey.startsWith('pk_') ||
    (!secretKey.startsWith('sk_test_') && !secretKey.startsWith('sk_live_'))
  ) {
    return {
      ok: false,
      code: 'INVALID_SECRET_KEY_PREFIX',
      error: 'MOONPAY_SECRET_KEY deve ser uma Secret Key oficial (sk_test_... ou sk_live_...), nunca pk_ ou wk_.',
    };
  }
  if ((isProduction && !apiKey.startsWith('pk_live_')) || (!isProduction && !apiKey.startsWith('pk_test_'))) {
    return {
      ok: false,
      code: 'ENV_API_KEY_MISMATCH',
      error: `VITE_MOONPAY_ENV (${isProduction ? 'PRODUCTION' : 'SANDBOX'}) incompatível com o prefixo de VITE_MOONPAY_API_KEY.`,
    };
  }
  if ((isProduction && !secretKey.startsWith('sk_live_')) || (!isProduction && !secretKey.startsWith('sk_test_'))) {
    return {
      ok: false,
      code: 'ENV_SECRET_KEY_MISMATCH',
      error: `VITE_MOONPAY_ENV (${isProduction ? 'PRODUCTION' : 'SANDBOX'}) incompatível com o prefixo de MOONPAY_SECRET_KEY.`,
    };
  }

  return {
    ok: true,
    config: {
      environment: isProduction ? 'PRODUCTION' : 'SANDBOX',
      isProduction,
      apiKey,
      secretKey,
      webhookKey,
      widgetBaseUrl: isProduction ? 'https://buy.moonpay.com' : 'https://buy-sandbox.moonpay.com',
    },
  };
}

export function normalizeMoonPayAsset(raw: unknown): AuthorizedMoonPayAsset | null {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'USDT' || s === 'USDC') return s;
  return null;
}

export function normalizeMoonPayNetwork(raw: unknown): AuthorizedMoonPayNetwork | null {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'polygon' || s === 'matic' || s === 'polygon_mainnet') return 'polygon';
  if (s === 'bsc' || s === 'bep20' || s === 'binance_smart_chain' || s === 'bnb') return 'bsc';
  if (s === 'tron' || s === 'trx' || s === 'trc20') return 'tron';
  return null;
}

export function normalizeMoonPayFiat(raw: unknown): AuthorizedMoonPayFiat | null {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'EUR' || s === 'USD') return s;
  return null;
}

export function resolveMoonPayCurrencyCode(
  asset: AuthorizedMoonPayAsset,
  network: AuthorizedMoonPayNetwork,
): string | null {
  return MOONPAY_CURRENCY_CODE_MAP[network]?.[asset] || null;
}

export function parseMoonPayCurrencyCode(
  code: unknown,
): { asset: AuthorizedMoonPayAsset; network: AuthorizedMoonPayNetwork; networkCode: string } | null {
  const norm = String(code || '').trim().toLowerCase();
  const hit = REVERSE_MOONPAY_CURRENCY_MAP[norm];
  if (!hit) return null;
  return {
    asset: hit.asset,
    network: hit.network,
    networkCode: MOONPAY_NETWORK_DISPLAY_CODE[hit.network],
  };
}

function pickValidAddress(candidates: Array<unknown>, regex: RegExp): string {
  for (const cand of candidates) {
    if (typeof cand === 'string') {
      const trimmed = cand.trim();
      if (regex.test(trimmed)) return trimmed;
    }
  }
  return '';
}

/**
 * Extracts ONLY explicitly configured custody/env wallets.
 * ZERO hardcoded fallback treasury addresses are allowed.
 */
export function extractAuthorizedMoonPayWallets(
  walletsDoc: Record<string, any> | undefined,
  env: Record<string, string | undefined> = process.env,
): AuthorizedMoonPayWallets {
  const netMap = (
    walletsDoc?.networkAddresses && typeof walletsDoc.networkAddresses === 'object'
      ? walletsDoc.networkAddresses
      : {}
  ) as Record<string, unknown>;
  const cryptoMap = (
    walletsDoc?.cryptoAddresses && typeof walletsDoc.cryptoAddresses === 'object'
      ? walletsDoc.cryptoAddresses
      : {}
  ) as Record<string, unknown>;

  const polygon = pickValidAddress(
    [
      cleanEnvValue(env.MOONPAY_WALLET_USDT_POLYGON),
      netMap.polygon,
      netMap.POLYGON,
      netMap.matic,
      netMap.MATIC,
      walletsDoc?.polygonAddress,
      cryptoMap.Polygon,
      cryptoMap.POLYGON,
    ],
    EVM_ADDRESS_RE,
  );

  const bsc = pickValidAddress(
    [
      cleanEnvValue(env.MOONPAY_WALLET_USDT_BSC),
      netMap.bsc,
      netMap.BSC,
      netMap.bep20,
      netMap.BEP20,
      walletsDoc?.bep20Address,
      cryptoMap.BEP20,
      cryptoMap.BSC,
    ],
    EVM_ADDRESS_RE,
  );

  const tron = pickValidAddress(
    [
      cleanEnvValue(env.MOONPAY_WALLET_USDT_TRX),
      netMap.trc20,
      netMap.TRC20,
      netMap.tron,
      netMap.TRON,
      netMap.trx,
      walletsDoc?.trc20Address,
      cryptoMap.TRC20,
      cryptoMap.TRON,
    ],
    TRON_ADDRESS_RE,
  );

  return { polygon, bsc, tron };
}

export function resolveMoonPayWalletFields(asset: AuthorizedMoonPayAsset): {
  availField: 'balanceUsdt' | 'balanceUsdc';
  reservedField: 'reservedUsdt' | 'reservedUsdc';
} {
  if (asset === 'USDC') {
    return { availField: 'balanceUsdc', reservedField: 'reservedUsdc' };
  }
  return { availField: 'balanceUsdt', reservedField: 'reservedUsdt' };
}

export function resolveMoonPayLocalPaymentMethod(raw: unknown): 'apple_pay' | 'sepa' | 'visa' {
  const s = String(raw || '').trim().toLowerCase();
  if (s.includes('apple')) return 'apple_pay';
  if (s.includes('sepa')) return 'sepa';
  return 'visa';
}

export function mapMoonPayStatusToLocal(rawStatus: unknown): MappedMoonPayStatus {
  const s = String(rawStatus || '').trim().toLowerCase();
  if (s === 'completed') return 'completed';
  if (s === 'pending' || s === 'processing') return 'processing';
  if (
    s === 'waitingpayment' ||
    s === 'waiting_payment' ||
    s === 'waitingauthorization' ||
    s === 'waiting_authorization'
  ) {
    return 'pending';
  }
  if (s === 'under_review' || s === 'manual_review' || s === 'quarantined') return 'under_review';
  if (s === 'failed' || s === 'declined' || s === 'payment_failed') return 'failed';
  if (s === 'cancelled' || s === 'canceled') return 'cancelled';
  if (s === 'expired') return 'expired';
  if (s === 'refunded') return 'refunded';
  return 'pending';
}

export function describeMoonPayFailurePt(moonpayStatus: string, sanitizedReason: string): string {
  const st = String(moonpayStatus || '').trim().toLowerCase();
  const reasonLower = sanitizedReason.toLowerCase();
  if (st === 'cancelled' || st === 'canceled') {
    return sanitizedReason
      ? `Ordem cancelada na MoonPay (${sanitizedReason}). Nenhum valor foi creditado.`
      : 'Ordem cancelada na MoonPay. Nenhum valor foi creditado.';
  }
  if (st === 'expired') {
    return sanitizedReason
      ? `Ordem expirada na MoonPay (${sanitizedReason}). Nenhum valor foi creditado.`
      : 'Ordem expirada na MoonPay antes da conclusão do pagamento. Nenhum valor foi creditado.';
  }
  if (st === 'refunded') {
    return sanitizedReason
      ? `Pagamento reembolsado na MoonPay (${sanitizedReason}). Nenhum valor foi creditado.`
      : 'Pagamento reembolsado na MoonPay. Nenhum valor foi creditado.';
  }
  if (/(?:insufficient|not\s+sufficient)\s*(?:balance|funds?)|\b20051\b/i.test(reasonLower)) {
    return `Pagamento recusado por saldo insuficiente (${sanitizedReason}). Nenhum valor foi creditado.`;
  }
  if (
    reasonLower.includes('3ds') ||
    reasonLower.includes('3d secure') ||
    reasonLower.includes('authentication')
  ) {
    return `Autenticação 3D-Secure não concluída (${sanitizedReason}). Nenhum valor foi creditado.`;
  }
  if (
    reasonLower.includes('declin') ||
    reasonLower.includes('do not honor') ||
    reasonLower.includes('recus')
  ) {
    return `Cartão recusado pelo emissor (${sanitizedReason}). Nenhum valor foi creditado.`;
  }
  return sanitizedReason
    ? `Pagamento não concluído na MoonPay (${sanitizedReason}). Nenhum valor foi creditado.`
    : `Pagamento não concluído na MoonPay (estado: ${moonpayStatus || 'desconhecido'}). Nenhum valor foi creditado.`;
}

export function computeMoonPayAllowedIpHash(clientIp: string, secretKey: string): string {
  return crypto.createHmac('sha256', secretKey).update(clientIp.trim(), 'utf8').digest('base64');
}

export function buildSignedMoonPayWidgetUrl(params: {
  config: MoonPayEnvConfig;
  currencyCode: string;
  baseCurrencyCode: AuthorizedMoonPayFiat;
  baseCurrencyAmount: number;
  walletAddress: string;
  externalCustomerId: string;
  externalTransactionId: string;
  email?: string;
  paymentMethod?: MoonPayPaymentMethod;
  clientIp?: string;
  includeAllowedIpHash?: boolean;
}): {
  url: string;
  signature: string;
  search: string;
} {
  const qs = new URLSearchParams();
  qs.set('apiKey', params.config.apiKey);
  qs.set('currencyCode', params.currencyCode.toLowerCase());
  qs.set('baseCurrencyCode', params.baseCurrencyCode.toLowerCase());
  qs.set('baseCurrencyAmount', String(Number(params.baseCurrencyAmount.toFixed(2))));
  qs.set('walletAddress', params.walletAddress.trim());
  qs.set('showWalletAddressForm', 'false');
  qs.set('lockAmount', 'false');
  qs.set('externalCustomerId', params.externalCustomerId.trim());
  qs.set('externalTransactionId', params.externalTransactionId.trim());
  if (params.email && params.email.trim()) {
    qs.set('email', params.email.trim());
  }
  if (params.paymentMethod) {
    qs.set('paymentMethod', params.paymentMethod);
  }
  if (params.includeAllowedIpHash && params.clientIp && params.clientIp.trim()) {
    qs.set('allowedIpAddress', computeMoonPayAllowedIpHash(params.clientIp, params.config.secretKey));
  }

  const unsignedUrl = new URL(`${params.config.widgetBaseUrl}/?${qs.toString()}`);
  const search = unsignedUrl.search; // Official spec: include leading '?'
  const signature = crypto
    .createHmac('sha256', params.config.secretKey)
    .update(search, 'utf8')
    .digest('base64');

  const finalUrl = `${unsignedUrl.origin}${unsignedUrl.pathname}${search}&signature=${encodeURIComponent(signature)}`;
  return { url: finalUrl, signature, search };
}

export function verifyMoonPaySignUrlRequest(params: {
  rawUrl: string;
  config: MoonPayEnvConfig;
  callerUid: string;
}): { ok: boolean; status: number; signature?: string; origin?: string; paramKeys?: string[]; error?: string } {
  let parsed: URL;
  try {
    parsed = new URL(params.rawUrl.trim());
  } catch {
    return { ok: false, status: 400, error: 'Formato de URL inválido.' };
  }

  if (parsed.protocol !== 'https:' || !MOONPAY_ALLOWED_WIDGET_ORIGINS.has(parsed.origin)) {
    return { ok: false, status: 400, error: 'Origem da URL não permitida para assinatura MoonPay.' };
  }

  const expectedOrigin = new URL(params.config.widgetBaseUrl).origin;
  if (parsed.origin !== expectedOrigin) {
    return {
      ok: false,
      status: 400,
      error: `Origem da URL (${parsed.origin}) incompatível com VITE_MOONPAY_ENV (${params.config.environment}).`,
    };
  }

  if (!parsed.search || !parsed.search.startsWith('?')) {
    return { ok: false, status: 400, error: 'Query string em falta para assinatura MoonPay.' };
  }

  const urlApiKey = parsed.searchParams.get('apiKey')?.trim();
  if (!urlApiKey || urlApiKey !== params.config.apiKey) {
    return { ok: false, status: 403, error: 'apiKey da URL incompatível com a configuração da plataforma.' };
  }

  const urlExtCustomer = parsed.searchParams.get('externalCustomerId')?.trim();
  if (urlExtCustomer && urlExtCustomer !== params.callerUid) {
    return {
      ok: false,
      status: 403,
      error: 'externalCustomerId da URL não corresponde à sessão Firebase autenticada.',
    };
  }

  const signature = crypto
    .createHmac('sha256', params.config.secretKey)
    .update(parsed.search, 'utf8')
    .digest('base64');

  return {
    ok: true,
    status: 200,
    signature,
    origin: parsed.origin,
    paramKeys: Array.from(parsed.searchParams.keys()),
  };
}

export function verifyMoonPayWebhookSignature(params: {
  signatureHeader: string;
  rawBody: string;
  webhookKey: string;
  nowSec?: number;
  maxSkewSec?: number;
}): { ok: boolean; status: number; code?: string; error?: string; timestampSec?: number } {
  if (!params.webhookKey || !params.webhookKey.trim()) {
    return { ok: false, status: 500, code: 'MISSING_WEBHOOK_KEY', error: 'MOONPAY_WEBHOOK_KEY ausente.' };
  }

  const header = String(params.signatureHeader || '').trim();
  if (!header) {
    return { ok: false, status: 401, code: 'MISSING_HEADER', error: 'Cabeçalho Moonpay-Signature-V2 ausente.' };
  }

  let timestamp = '';
  let signatureHex = '';
  for (const part of header.split(',')) {
    const trimmed = part.trim();
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const k = trimmed.slice(0, eqIdx).trim();
    const v = trimmed.slice(eqIdx + 1).trim();
    if (k === 't') timestamp = v;
    if (k === 's') signatureHex = v;
  }

  if (!timestamp || !signatureHex || !/^\d+$/.test(timestamp) || !/^[a-fA-F0-9]+$/.test(signatureHex)) {
    return {
      ok: false,
      status: 401,
      code: 'MALFORMED_HEADER',
      error: 'Cabeçalho Moonpay-Signature-V2 malformado.',
    };
  }

  const timestampSec = Number(timestamp);
  const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);
  const maxSkewSec = params.maxSkewSec ?? MOONPAY_DEFAULT_WEBHOOK_MAX_SKEW_SEC;

  if (!Number.isFinite(timestampSec) || Math.abs(nowSec - timestampSec) > maxSkewSec) {
    return {
      ok: false,
      status: 401,
      code: 'TIMESTAMP_OUT_OF_WINDOW',
      error: 'Assinatura MoonPay expirada ou fora da janela permitida (proteção anti-replay).',
    };
  }

  const expectedHex = crypto
    .createHmac('sha256', params.webhookKey.trim())
    .update(`${timestamp}.${params.rawBody}`, 'utf8')
    .digest('hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const providedBuf = Buffer.from(signatureHex, 'hex');

  if (expectedBuf.length !== providedBuf.length || !crypto.timingSafeEqual(expectedBuf, providedBuf)) {
    return {
      ok: false,
      status: 401,
      code: 'INVALID_SIGNATURE',
      error: 'Assinatura Moonpay-Signature-V2 inválida.',
    };
  }

  return { ok: true, status: 200, timestampSec };
}

function parseTimestampMs(raw: unknown): number {
  if (typeof raw !== 'string' || !raw.trim()) return 0;
  const ms = Date.parse(raw.trim());
  return Number.isFinite(ms) && ms > 0 ? ms : 0;
}

export function normalizeMoonPayOrder(rawInput: Record<string, any>): MoonPayOrderData {
  const data = (
    rawInput?.data && typeof rawInput.data === 'object' ? rawInput.data : rawInput
  ) as Record<string, any>;
  const currencyObj = data?.currency && typeof data.currency === 'object' ? data.currency : {};
  const baseObj = data?.baseCurrency && typeof data.baseCurrency === 'object' ? data.baseCurrency : {};
  const stages = Array.isArray(data?.stages) ? data.stages : [];

  const currencyCode = String(data?.currencyCode || currencyObj?.code || '').trim().toLowerCase();
  const baseCurrencyCode = String(data?.baseCurrencyCode || baseObj?.code || 'EUR').trim().toUpperCase();
  const baseCurrencyAmount = Number(data?.baseCurrencyAmount ?? 0);
  const quoteCurrencyAmount = Number(data?.quoteCurrencyAmount ?? 0);
  const feeAmount = Number(data?.feeAmount ?? 0);
  const extraFeeAmount = Number(data?.extraFeeAmount ?? 0);
  const networkFeeAmount = Number(data?.networkFeeAmount ?? 0);
  const quoteCurrencyPrice = Number(data?.quoteCurrencyPrice ?? data?.eurRate ?? 0);
  const usdRate = Number(data?.usdRate ?? 0);

  let fiatAmountUsd = 0;
  if (baseCurrencyCode === 'USD' && Number.isFinite(baseCurrencyAmount)) {
    fiatAmountUsd = baseCurrencyAmount;
  } else if (Number.isFinite(usdRate) && usdRate > 0 && Number.isFinite(baseCurrencyAmount)) {
    fiatAmountUsd = Number((baseCurrencyAmount * usdRate).toFixed(2));
  } else if (Number.isFinite(quoteCurrencyAmount) && quoteCurrencyAmount > 0) {
    fiatAmountUsd = Number(quoteCurrencyAmount.toFixed(2));
  }

  let failureReason = sanitizeMoonPayFailureReason(
    data?.failureReason || data?.errorMessage || data?.statusReason || '',
  );
  if (!failureReason && stages.length > 0) {
    for (let i = stages.length - 1; i >= 0; i -= 1) {
      const s = stages[i];
      if (s && typeof s === 'object' && Array.isArray(s.actions)) {
        for (const action of s.actions) {
          const cleaned = sanitizeMoonPayFailureReason(action?.message || action?.description || '');
          if (cleaned && String(s.status || '').toLowerCase() === 'failed') {
            failureReason = cleaned;
            break;
          }
        }
      }
      if (failureReason) break;
    }
  }

  const createdAt = String(data?.createdAt || '').trim();
  const updatedAt = String(data?.updatedAt || data?.createdAt || '').trim();
  const orderEventTimestampMs = parseTimestampMs(updatedAt) || parseTimestampMs(createdAt);

  return {
    id: String(data?.id || '').trim(),
    externalTransactionId: String(data?.externalTransactionId || '').trim(),
    externalCustomerId: String(data?.externalCustomerId || '').trim(),
    status: String(data?.status || '').trim().toLowerCase(),
    currencyCode,
    baseCurrencyCode,
    baseCurrencyAmount: Number.isFinite(baseCurrencyAmount) && baseCurrencyAmount >= 0 ? baseCurrencyAmount : 0,
    quoteCurrencyAmount:
      Number.isFinite(quoteCurrencyAmount) && quoteCurrencyAmount >= 0 ? quoteCurrencyAmount : 0,
    feeAmount: Number.isFinite(feeAmount) && feeAmount >= 0 ? feeAmount : 0,
    extraFeeAmount: Number.isFinite(extraFeeAmount) && extraFeeAmount >= 0 ? extraFeeAmount : 0,
    networkFeeAmount: Number.isFinite(networkFeeAmount) && networkFeeAmount >= 0 ? networkFeeAmount : 0,
    quoteCurrencyPrice:
      Number.isFinite(quoteCurrencyPrice) && quoteCurrencyPrice >= 0 ? quoteCurrencyPrice : 0,
    walletAddress: String(data?.walletAddress || '').trim(),
    cryptoTransactionId: String(data?.cryptoTransactionId || '').trim(),
    paymentMethod: String(data?.paymentMethod || '').trim().toLowerCase(),
    email: String(data?.customer?.email || data?.email || '').trim(),
    failureReason,
    usdRate: Number.isFinite(usdRate) && usdRate >= 0 ? usdRate : 0,
    fiatAmountUsd,
    createdAt,
    updatedAt,
    orderEventTimestampMs,
    raw: data,
  };
}

export function validateMoonPayOrderIntegrity(params: {
  order: MoonPayOrderData;
  authorizedWallets: AuthorizedMoonPayWallets;
}): {
  valid: boolean;
  code?:
    | 'UNSUPPORTED_CURRENCY_CODE'
    | 'INVALID_AMOUNT'
    | 'MISSING_DESTINATION_WALLET'
    | 'UNAUTHORIZED_NETWORK_WALLET'
    | 'DESTINATION_WALLET_MISMATCH'
    | 'ASSET_DELIVERY_NOT_CONFIRMED';
  reason?: string;
  asset?: AuthorizedMoonPayAsset;
  network?: AuthorizedMoonPayNetwork;
  networkCode?: string;
} {
  const parsedCurrency = parseMoonPayCurrencyCode(params.order.currencyCode);
  if (!parsedCurrency) {
    return {
      valid: false,
      code: 'UNSUPPORTED_CURRENCY_CODE',
      reason: `Moeda/rede MoonPay não autorizada ou não suportada: ${params.order.currencyCode || 'DESCONHECIDA'}.`,
    };
  }

  const { asset, network, networkCode } = parsedCurrency;

  if (!Number.isFinite(params.order.quoteCurrencyAmount) || params.order.quoteCurrencyAmount <= 0) {
    return {
      valid: false,
      code: 'INVALID_AMOUNT',
      reason: `Quantidade cripto inválida (${params.order.quoteCurrencyAmount}).`,
    };
  }

  if (!params.order.walletAddress) {
    return {
      valid: false,
      code: 'MISSING_DESTINATION_WALLET',
      reason: 'A ordem MoonPay não informa walletAddress de destino.',
    };
  }

  const expectedWallet = params.authorizedWallets[network];
  if (!expectedWallet) {
    return {
      valid: false,
      code: 'UNAUTHORIZED_NETWORK_WALLET',
      reason: `Nenhuma carteira de custódia autorizada configurada para a rede ${networkCode}.`,
    };
  }

  const matches =
    network === 'tron'
      ? params.order.walletAddress.trim() === expectedWallet.trim()
      : params.order.walletAddress.trim().toLowerCase() === expectedWallet.trim().toLowerCase();

  if (!matches) {
    return {
      valid: false,
      code: 'DESTINATION_WALLET_MISMATCH',
      reason: `Endereço de destino da ordem MoonPay diverge da carteira de custódia autorizada (${networkCode}).`,
    };
  }

  const rawTxHash = params.order.cryptoTransactionId.trim();
  const invalidPlaceholders = new Set(['', 'null', 'undefined', 'pending', 'none', 'n/a', 'na', '0x']);
  const hasDeliveryProof = rawTxHash.length >= 6 && !invalidPlaceholders.has(rawTxHash.toLowerCase());

  if (params.order.status !== 'completed' || !hasDeliveryProof) {
    return {
      valid: false,
      code: 'ASSET_DELIVERY_NOT_CONFIRMED',
      reason:
        'A ordem reporta completed, mas o comprovativo de entrega on-chain (cryptoTransactionId) ainda não foi confirmado pela MoonPay.',
    };
  }

  return { valid: true, asset, network, networkCode };
}

function buildMoonPayNotifId(orderId: string, stage: MappedMoonPayStatus): string {
  return `notif_mp_${orderId}_${stage}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
}

function buildMoonPayNotificationDoc(params: {
  notifId: string;
  ownerId: string;
  txDocId: string;
  orderId: string;
  localStatus: MappedMoonPayStatus;
  moonpayStatus: string;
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
  const asset = String(params.asset || 'USDT').toUpperCase().slice(0, 16);
  const netCode = String(params.networkCode || 'POLYGON').toUpperCase().slice(0, 20);
  const fiatCur = String(params.fiatCurrency || 'EUR').toUpperCase().slice(0, 12);
  const fiatLabel = `${(Number.isFinite(params.fiatAmount) ? params.fiatAmount : 0).toFixed(2)} ${fiatCur}`;
  const safeReason = sanitizeMoonPayFailureReason(params.failureReason || params.validationErrorMessage || '');

  let title = 'Atualização MoonPay';
  let message = '';

  switch (params.localStatus) {
    case 'completed':
      title = `Depósito Confirmado · ${params.cryptoAmount} ${asset}`;
      message = `Pagamento MoonPay de ${fiatLabel} confirmado. Creditados ${params.cryptoAmount} ${asset} (${netCode}). ID: ${params.txDocId}.`;
      break;
    case 'under_review':
      title = `Depósito em Verificação · ${asset}`;
      message = `Pagamento MoonPay de ${fiatLabel} recebido. ${params.cryptoAmount} ${asset} (${netCode}) em reserva preventiva de ${params.quarantineHours ?? 24}h. ID: ${params.txDocId}.`;
      break;
    case 'processing':
      title = `Pagamento em Processamento · ${asset}`;
      message = `Ordem MoonPay de ${params.cryptoAmount} ${asset} (${fiatLabel} · ${netCode}) em processamento. O saldo só é creditado após confirmação on-chain. ID: ${params.txDocId}.`;
      break;
    case 'pending':
      title = `Ordem MoonPay Pendente · ${asset}`;
      message = `Compra de ${params.cryptoAmount} ${asset} (${fiatLabel} · ${netCode}) aguarda conclusão do pagamento. ID: ${params.txDocId}.`;
      break;
    case 'cancelled':
      title = 'Pagamento Cancelado';
      message = `A compra MoonPay de ${params.cryptoAmount} ${asset} (${fiatLabel} · ${netCode}) foi cancelada. Nenhum valor foi creditado. ID: ${params.txDocId}.`;
      break;
    case 'expired':
      title = 'Ordem Expirada';
      message = `A compra MoonPay de ${params.cryptoAmount} ${asset} (${fiatLabel} · ${netCode}) expirou antes da conclusão. Nenhum valor foi creditado. ID: ${params.txDocId}.`;
      break;
    case 'refunded':
      title = 'Pagamento Reembolsado';
      message = params.refundedAfterSettlement
        ? `Pagamento MoonPay de ${fiatLabel} reembolsado após liquidação prévia. O histórico e o ledger foram preservados. ID: ${params.txDocId}.`
        : `Pagamento MoonPay de ${fiatLabel} reembolsado. Nenhum valor foi creditado. ID: ${params.txDocId}.`;
      break;
    case 'failed':
    default:
      title = 'Pagamento MoonPay Recusado';
      message = `${describeMoonPayFailurePt(params.moonpayStatus, safeReason)} ID: ${params.txDocId}.`;
      break;
  }

  return {
    id: params.notifId,
    ownerId: params.ownerId,
    title: title.slice(0, 100),
    message: message.slice(0, 500),
    category: 'deposit',
    read: false,
    transactionId: params.txDocId,
    orderId: params.orderId,
    provider: 'MOONPAY',
    status: params.localStatus,
    fiatAmount: Number.isFinite(params.fiatAmount) ? params.fiatAmount : 0,
    fiatCurrency: fiatCur,
    cryptoAmount: Number.isFinite(params.cryptoAmount) ? params.cryptoAmount : 0,
    asset,
    networkCode: netCode,
    ...(safeReason ? { failureReason: safeReason.slice(0, 280) } : {}),
    createdAt: params.createdAt,
  };
}

function isLocallySettled(
  orderData: Record<string, any> | undefined,
  txData: Record<string, any> | undefined,
  ledgerExists: boolean,
): boolean {
  if (ledgerExists) return true;
  if (orderData?.credited === true) return true;
  if (orderData?.quarantined === true || txData?.quarantined === true) return true;
  const oSt = String(orderData?.status || '').toLowerCase();
  const tSt = String(txData?.status || '').toLowerCase();
  return oSt === 'completed' || tSt === 'completed' || tSt === 'quarantined';
}

export function createMoonPayApiClient(params: {
  config: MoonPayEnvConfig;
  fetchImpl?: typeof fetch;
}): MoonPayApiClient {
  const f = params.fetchImpl || fetch;
  const apiKey = params.config.apiKey;
  const secretKey = params.config.secretKey;

  async function safeJson(
    url: string,
    init: RequestInit,
  ): Promise<{ ok: boolean; status: number; data?: any; error?: string }> {
    try {
      const resp = await f(url, init);
      const data = await resp.json().catch(() => null);
      if (!resp.ok) {
        const msg = sanitizeMoonPayFailureReason(
          (data && typeof data === 'object' ? data.message || data.error : '') || `HTTP ${resp.status}`,
        );
        return { ok: false, status: resp.status, error: msg || `HTTP ${resp.status}` };
      }
      return { ok: true, status: resp.status, data };
    } catch (err) {
      return {
        ok: false,
        status: 0,
        error: err instanceof Error ? err.message : 'Falha de rede ao comunicar com a MoonPay.',
      };
    }
  }

  return {
    async fetchCurrencies() {
      const res = await safeJson(
        `${MOONPAY_API_BASE_URL}/v3/currencies?apiKey=${encodeURIComponent(apiKey)}`,
        { method: 'GET', headers: { Accept: 'application/json' } },
      );
      if (!res.ok || !Array.isArray(res.data)) {
        return { ok: false, status: res.status, error: res.error || 'Resposta inválida em /v3/currencies.' };
      }
      const list: MoonPayCurrencyDescriptor[] = res.data
        .filter((item: unknown): item is Record<string, any> => Boolean(item && typeof item === 'object'))
        .map((item: Record<string, any>) => ({
          code: String(item.code || '').trim().toLowerCase(),
          type: String(item.type || '').trim().toLowerCase(),
          name: String(item.name || '').trim(),
          isSuspended: Boolean(item.isSuspended),
          supportsLiveMode: item.supportsLiveMode !== false,
          supportsTestMode: Boolean(item.supportsTestMode),
          isSupportedInUS: typeof item.isSupportedInUS === 'boolean' ? item.isSupportedInUS : undefined,
          minBuyAmount: typeof item.minBuyAmount === 'number' ? item.minBuyAmount : undefined,
          maxBuyAmount: typeof item.maxBuyAmount === 'number' ? item.maxBuyAmount : undefined,
        }));
      return { ok: true, status: res.status, data: list };
    },

    async fetchBuyQuote(q) {
      const qs = new URLSearchParams({
        apiKey,
        baseCurrencyCode: q.baseCurrencyCode.toLowerCase(),
        baseCurrencyAmount: String(Number(q.baseCurrencyAmount.toFixed(2))),
      });
      if (q.paymentMethod) {
        qs.set('paymentMethod', q.paymentMethod);
      }
      const res = await safeJson(
        `${MOONPAY_API_BASE_URL}/v3/currencies/${encodeURIComponent(q.currencyCode.toLowerCase())}/buy_quote?${qs.toString()}`,
        { method: 'GET', headers: { Accept: 'application/json' } },
      );
      if (!res.ok || !res.data || typeof res.data !== 'object') {
        return { ok: false, status: res.status, error: res.error || 'Cotação indisponível na MoonPay.' };
      }
      const d = res.data as Record<string, any>;
      return {
        ok: true,
        status: res.status,
        data: {
          baseCurrencyCode: String(d.baseCurrencyCode || q.baseCurrencyCode).toUpperCase(),
          baseCurrencyAmount: Number(d.baseCurrencyAmount ?? q.baseCurrencyAmount),
          currencyCode: String(d.currencyCode || q.currencyCode).toLowerCase(),
          quoteCurrencyAmount: Number(d.quoteCurrencyAmount ?? 0),
          quoteCurrencyPrice: Number(d.quoteCurrencyPrice ?? 0),
          feeAmount: Number(d.feeAmount ?? 0),
          extraFeeAmount: Number(d.extraFeeAmount ?? 0),
          networkFeeAmount: Number(d.networkFeeAmount ?? 0),
          totalAmount: Number(d.totalAmount ?? q.baseCurrencyAmount),
          paymentMethod: String(d.paymentMethod || q.paymentMethod || 'credit_debit_card'),
        },
      };
    },

    async fetchTransactionById(txId: string) {
      const res = await safeJson(`${MOONPAY_API_BASE_URL}/v1/transactions/${encodeURIComponent(txId)}`, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Api-Key ${secretKey}`,
        },
      });
      if (!res.ok || !res.data || typeof res.data !== 'object') {
        return { ok: false, status: res.status, error: res.error || 'Ordem MoonPay não encontrada.' };
      }
      return { ok: true, status: res.status, data: normalizeMoonPayOrder(res.data) };
    },

    async fetchTransactionByExternalId(extId: string) {
      const res = await safeJson(`${MOONPAY_API_BASE_URL}/v1/transactions/ext/${encodeURIComponent(extId)}`, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Api-Key ${secretKey}`,
        },
      });
      if (!res.ok || !res.data) {
        return {
          ok: false,
          status: res.status,
          error: res.error || 'Ordem MoonPay externa não encontrada.',
        };
      }
      const rawItem = Array.isArray(res.data) ? res.data[0] : res.data;
      if (!rawItem || typeof rawItem !== 'object') {
        return {
          ok: false,
          status: 404,
          error: 'Nenhuma transação encontrada para este externalTransactionId.',
        };
      }
      return { ok: true, status: res.status, data: normalizeMoonPayOrder(rawItem) };
    },

    async fetchTransactionsList(opts) {
      const limit = Math.min(Math.max(1, opts?.limit ?? 50), 100);
      const offset = Math.max(0, opts?.offset ?? 0);
      const res = await safeJson(`${MOONPAY_API_BASE_URL}/v1/transactions?limit=${limit}&offset=${offset}`, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Api-Key ${secretKey}`,
        },
      });
      if (!res.ok || !Array.isArray(res.data)) {
        return { ok: false, status: res.status, error: res.error || 'Falha ao listar transações MoonPay.' };
      }
      const orders = res.data
        .filter((item: unknown): item is Record<string, any> => Boolean(item && typeof item === 'object'))
        .map((item: Record<string, any>) => normalizeMoonPayOrder(item))
        .filter((o: MoonPayOrderData) => Boolean(o.id));
      return { ok: true, status: res.status, data: orders };
    },
  };
}

export async function settleMoonPayOrder(
  ctx: MoonPaySettlementContext,
  params: {
    order: MoonPayOrderData;
    source: 'webhook' | 'confirm_order' | 'reconcile';
    requireOwnerUid?: string;
    authorizedWalletsOverride?: AuthorizedMoonPayWallets;
    env?: Record<string, string | undefined>;
  },
): Promise<MoonPaySettlementResult> {
  const { db, fieldValue, timestampFromMillis, isProduction } = ctx;
  const { order, source, requireOwnerUid, authorizedWalletsOverride, env = process.env } = params;
  const orderId = String(order?.id || '').trim();

  if (!orderId || !VALID_MOONPAY_ORDER_ID_RE.test(orderId)) {
    return {
      ok: false,
      httpStatus: 400,
      credited: false,
      completed: false,
      alreadyProcessed: false,
      quarantined: false,
      orderId,
      status: 'failed',
      moonpayStatus: order?.status || '',
      asset: '',
      networkCode: '',
      amount: 0,
      fiatAmount: order?.baseCurrencyAmount || 0,
      fiatCurrency: order?.baseCurrencyCode || 'EUR',
      fiatAmountUsd: order?.fiatAmountUsd || 0,
      feeFiat: (order?.feeAmount || 0) + (order?.extraFeeAmount || 0),
      destinationAddress: order?.walletAddress || '',
      validationErrorCode: 'INVALID_ORDER_ID',
      message: 'Identificador da ordem MoonPay inválido.',
      error: 'Identificador da ordem MoonPay inválido.',
    };
  }

  const parsedCurrency = parseMoonPayCurrencyCode(order.currencyCode);
  const rawAsset = parsedCurrency?.asset || order.currencyCode.toUpperCase() || 'UNKNOWN';
  const rawNetworkCode = parsedCurrency?.networkCode || 'UNKNOWN';
  const mappedStatus = mapMoonPayStatusToLocal(order.status);
  const totalFeeFiat = Number(((order.feeAmount || 0) + (order.extraFeeAmount || 0)).toFixed(2));
  const txDocId = `moonpay_${orderId}`;
  const txRef = db.collection('transactions').doc(txDocId);
  const orderRef = db.collection('moonpayOrders').doc(orderId);
  const ledgerRef = db.collection('ledgerEntries').doc(txDocId);
  const feesRef = db.collection('platformSettings').doc('fees');
  const walletsRef = db.collection('platformSettings').doc('wallets');

  let ownerUid = String(order.externalCustomerId || '').trim();

  if (requireOwnerUid) {
    if (ownerUid && ownerUid !== requireOwnerUid) {
      return {
        ok: false,
        httpStatus: 403,
        credited: false,
        completed: false,
        alreadyProcessed: false,
        quarantined: false,
        orderId,
        status: mappedStatus,
        moonpayStatus: order.status,
        asset: rawAsset,
        networkCode: rawNetworkCode,
        amount: order.quoteCurrencyAmount,
        fiatAmount: order.baseCurrencyAmount,
        fiatCurrency: order.baseCurrencyCode,
        fiatAmountUsd: order.fiatAmountUsd,
        feeFiat: totalFeeFiat,
        destinationAddress: order.walletAddress,
        validationErrorCode: 'OWNERSHIP_MISMATCH',
        message: 'Acesso negado: esta ordem MoonPay não pertence à sua conta.',
        error: 'Acesso negado: esta ordem MoonPay não pertence à sua conta.',
      };
    }
    if (!ownerUid) {
      const existingOrderSnap = await orderRef.get();
      const prevOwner = String(existingOrderSnap.data()?.ownerId || '').trim();
      if (prevOwner && prevOwner !== requireOwnerUid) {
        return {
          ok: false,
          httpStatus: 403,
          credited: false,
          completed: false,
          alreadyProcessed: false,
          quarantined: false,
          orderId,
          status: mappedStatus,
          moonpayStatus: order.status,
          asset: rawAsset,
          networkCode: rawNetworkCode,
          amount: order.quoteCurrencyAmount,
          fiatAmount: order.baseCurrencyAmount,
          fiatCurrency: order.baseCurrencyCode,
          fiatAmountUsd: order.fiatAmountUsd,
          feeFiat: totalFeeFiat,
          destinationAddress: order.walletAddress,
          validationErrorCode: 'OWNERSHIP_MISMATCH',
          message: 'Acesso negado: esta ordem MoonPay não pertence à sua conta.',
          error: 'Acesso negado: esta ordem MoonPay não pertence à sua conta.',
        };
      }
      if (!prevOwner) {
        return {
          ok: false,
          httpStatus: 403,
          credited: false,
          completed: false,
          alreadyProcessed: false,
          quarantined: false,
          orderId,
          status: mappedStatus,
          moonpayStatus: order.status,
          asset: rawAsset,
          networkCode: rawNetworkCode,
          amount: order.quoteCurrencyAmount,
          fiatAmount: order.baseCurrencyAmount,
          fiatCurrency: order.baseCurrencyCode,
          fiatAmountUsd: order.fiatAmountUsd,
          feeFiat: totalFeeFiat,
          destinationAddress: order.walletAddress,
          validationErrorCode: 'OWNERSHIP_UNVERIFIED',
          message: 'Ordem MoonPay sem externalCustomerId associado à sua conta.',
          error: 'Ordem MoonPay sem externalCustomerId associado à sua conta.',
        };
      }
      ownerUid = prevOwner;
    }
  }

  // Non-completed transitions (pending, processing, failed, cancelled, expired, refunded)
  if (mappedStatus !== 'completed') {
    const safeReason = sanitizeMoonPayFailureReason(order.failureReason);
    let alreadyFinalized = false;
    let preservedStatus: MappedMoonPayStatus | undefined;
    let refundedAfterSettlement = false;

    await db.runTransaction(async (t) => {
      const notifId = buildMoonPayNotifId(orderId, mappedStatus);
      const notifRef = db.collection('notifications').doc(notifId);
      const [existingOrderSnap, existingTxSnap, existingLedgerSnap, existingNotifSnap] =
        await Promise.all([t.get(orderRef), t.get(txRef), t.get(ledgerRef), t.get(notifRef)]);
      const prevOrder = existingOrderSnap.exists ? existingOrderSnap.data() : undefined;
      const prevTx = existingTxSnap.exists ? existingTxSnap.data() : undefined;
      const resolvedOwner = ownerUid || String(prevOrder?.ownerId || prevTx?.ownerId || '').trim();
      const prevStatus = String(prevOrder?.status || prevTx?.status || '').toLowerCase() as MappedMoonPayStatus;
      const settled = isLocallySettled(prevOrder, prevTx, existingLedgerSnap.exists);

      if (mappedStatus === 'refunded') {
        refundedAfterSettlement = settled;
      } else if (
        prevStatus &&
        prevStatus in MOONPAY_STAGE_RANK &&
        MOONPAY_STAGE_RANK[prevStatus] > MOONPAY_STAGE_RANK[mappedStatus]
      ) {
        alreadyFinalized = true;
        preservedStatus = prevStatus;
        return;
      } else if (
        prevStatus &&
        (prevStatus === 'cancelled' || prevStatus === 'expired' || prevStatus === 'failed' || prevStatus === 'refunded') &&
        prevStatus === mappedStatus
      ) {
        alreadyFinalized = true;
        preservedStatus = prevStatus;
        if (resolvedOwner && safeReason && existingNotifSnap.exists && !existingNotifSnap.data()?.failureReason) {
          t.set(
            notifRef,
            {
              failureReason: safeReason.slice(0, 280),
              message: `${describeMoonPayFailurePt(order.status, safeReason)} ID: ${txDocId}.`.slice(0, 500),
            },
            { merge: true },
          );
        }
        return;
      }

      if (!resolvedOwner) return;

      t.set(
        orderRef,
        {
          id: orderId,
          orderId,
          externalTransactionId: order.externalTransactionId || prevOrder?.externalTransactionId || '',
          ownerId: resolvedOwner,
          userId: resolvedOwner,
          provider: 'MOONPAY',
          environment: isProduction ? 'production' : 'demo',
          moonpayStatus: order.status,
          status: mappedStatus,
          credited: Boolean(prevOrder?.credited),
          quarantined: Boolean(prevOrder?.quarantined),
          deliveryConfirmed: Boolean(prevOrder?.deliveryConfirmed),
          currencyCode: order.currencyCode,
          asset: rawAsset,
          networkCode: rawNetworkCode,
          destinationAddress: order.walletAddress || prevOrder?.destinationAddress || '',
          cryptoAmount: order.quoteCurrencyAmount || prevOrder?.cryptoAmount || 0,
          fiatAmount: order.baseCurrencyAmount || prevOrder?.fiatAmount || 0,
          fiatCurrency: order.baseCurrencyCode || prevOrder?.fiatCurrency || 'EUR',
          fiatAmountUsd: order.fiatAmountUsd || prevOrder?.fiatAmountUsd || 0,
          feeFiat: totalFeeFiat,
          ...(safeReason ? { failureReason: safeReason } : {}),
          ...(refundedAfterSettlement ? { refundedAfterSettlement: true } : {}),
          lastSource: source,
          updatedAt: fieldValue.serverTimestamp(),
          ...(existingOrderSnap.exists ? {} : { createdAt: fieldValue.serverTimestamp() }),
        },
        { merge: true },
      );

      t.set(
        txRef,
        {
          id: txDocId,
          ownerId: resolvedOwner,
          userId: resolvedOwner,
          ownerEmail: order.email || prevTx?.ownerEmail || '',
          ownerName: prevTx?.ownerName || 'Cliente',
          environment: isProduction ? 'production' : 'demo',
          type: 'buy_crypto',
          channel: 'MOONPAY_CARD',
          provider: 'MOONPAY',
          externalOrderId: orderId,
          ...(order.externalTransactionId ? { externalTransactionId: order.externalTransactionId } : {}),
          method: resolveMoonPayLocalPaymentMethod(order.paymentMethod || prevTx?.paymentOptionId),
          paymentOptionId: order.paymentMethod || prevTx?.paymentOptionId || 'credit_debit_card',
          reference: txDocId,
          fromCurrency: order.baseCurrencyCode || prevTx?.fromCurrency || 'EUR',
          toCurrency: rawAsset,
          asset: rawAsset,
          amountFrom: order.baseCurrencyAmount || prevTx?.amountFrom || 0,
          amountTo: order.quoteCurrencyAmount || prevTx?.amountTo || 0,
          amount: order.quoteCurrencyAmount || prevTx?.amount || 0,
          amountAoa: 0,
          amountUsdt: rawAsset === 'USDT' ? order.quoteCurrencyAmount || prevTx?.amountUsdt || 0 : 0,
          grossUsdt: rawAsset === 'USDT' ? order.quoteCurrencyAmount || prevTx?.grossUsdt || 0 : 0,
          fiatAmountUsd: order.fiatAmountUsd || prevTx?.fiatAmountUsd || 0,
          rateApplied: order.quoteCurrencyPrice || prevTx?.rateApplied || 0,
          feeAoa: 0,
          feeUsdt: 0,
          feeFiat: totalFeeFiat,
          netAmount: order.quoteCurrencyAmount || prevTx?.netAmount || 0,
          networkCode: rawNetworkCode,
          destinationAddress: order.walletAddress || prevTx?.destinationAddress || '',
          ...(order.cryptoTransactionId ? { txid: order.cryptoTransactionId } : {}),
          moonpayStatus: order.status,
          status: mappedStatus,
          ...(safeReason ? { failureReason: safeReason } : {}),
          ...(refundedAfterSettlement ? { refundedAfterSettlement: true } : {}),
          idempotencyKey: txDocId,
          updatedAt: fieldValue.serverTimestamp(),
          ...(existingTxSnap.exists ? {} : { createdAt: fieldValue.serverTimestamp() }),
        },
        { merge: true },
      );

      if (!existingNotifSnap.exists) {
        t.set(
          notifRef,
          buildMoonPayNotificationDoc({
            notifId,
            ownerId: resolvedOwner,
            txDocId,
            orderId,
            localStatus: mappedStatus,
            moonpayStatus: order.status,
            asset: rawAsset,
            networkCode: rawNetworkCode,
            cryptoAmount: order.quoteCurrencyAmount || prevTx?.amount || 0,
            fiatAmount: order.baseCurrencyAmount || prevTx?.amountFrom || 0,
            fiatCurrency: order.baseCurrencyCode || prevTx?.fromCurrency || 'EUR',
            failureReason: safeReason,
            refundedAfterSettlement,
            createdAt: fieldValue.serverTimestamp(),
          }),
        );
      }

      if (mappedStatus === 'failed' || mappedStatus === 'cancelled' || mappedStatus === 'expired' || mappedStatus === 'refunded') {
        t.set(db.collection('auditLogs').doc(), {
          action: `MOONPAY_ORDER_${mappedStatus.toUpperCase()}`,
          targetUserId: resolvedOwner,
          transactionId: txDocId,
          orderId,
          reason: safeReason || `Estado MoonPay: ${order.status}`,
          performedBy: `SYSTEM_${source.toUpperCase()}`,
          createdAt: fieldValue.serverTimestamp(),
        });
      }
    });

    const effectiveStatus = preservedStatus || mappedStatus;
    const msg =
      alreadyFinalized && preservedStatus === 'completed'
        ? `Ordem MoonPay ${orderId} já liquidada anteriormente (evento antigo ignorado).`
        : mappedStatus === 'failed' || mappedStatus === 'cancelled' || mappedStatus === 'expired' || mappedStatus === 'refunded'
        ? describeMoonPayFailurePt(order.status, safeReason)
        : `Ordem MoonPay ${orderId} em estado ${effectiveStatus}. O saldo só é creditado após confirmação on-chain.`;

    return {
      ok: true,
      httpStatus: 200,
      credited: false,
      completed: preservedStatus === 'completed',
      alreadyProcessed: alreadyFinalized,
      quarantined: false,
      orderId,
      externalTransactionId: order.externalTransactionId || undefined,
      status: effectiveStatus,
      moonpayStatus: order.status,
      asset: rawAsset,
      networkCode: rawNetworkCode,
      amount: order.quoteCurrencyAmount,
      fiatAmount: order.baseCurrencyAmount,
      fiatCurrency: order.baseCurrencyCode,
      fiatAmountUsd: order.fiatAmountUsd,
      feeFiat: totalFeeFiat,
      destinationAddress: order.walletAddress,
      txid: order.cryptoTransactionId || undefined,
      failureReason: safeReason || undefined,
      message: msg,
    };
  }

  // Completed path: require owner UID + atomic validation + credit + ledger
  if (!ownerUid) {
    const existingOrderSnap = await orderRef.get();
    ownerUid = String(existingOrderSnap.data()?.ownerId || '').trim();
  }
  if (!ownerUid) {
    return {
      ok: false,
      httpStatus: 400,
      credited: false,
      completed: false,
      alreadyProcessed: false,
      quarantined: false,
      orderId,
      status: 'failed',
      moonpayStatus: order.status,
      asset: rawAsset,
      networkCode: rawNetworkCode,
      amount: order.quoteCurrencyAmount,
      fiatAmount: order.baseCurrencyAmount,
      fiatCurrency: order.baseCurrencyCode,
      fiatAmountUsd: order.fiatAmountUsd,
      feeFiat: totalFeeFiat,
      destinationAddress: order.walletAddress,
      validationErrorCode: 'MISSING_OWNER',
      message: 'Não foi possível identificar o utilizador dono desta ordem MoonPay.',
      error: 'Não foi possível identificar o utilizador dono desta ordem MoonPay.',
    };
  }

  let alreadyProcessed = false;
  let credited = false;
  let quarantined = false;
  let resultingStatus: MappedMoonPayStatus = 'completed';
  let validationCode: string | undefined;
  let validationError: string | undefined;
  let recipientEmail = order.email;
  let recipientName = 'Cliente';
  let appliedThresholdUsd = 100;
  let appliedQuarantineHours = 24;

  const userRef = db.collection('users').doc(ownerUid);
  const completedNotifId = buildMoonPayNotifId(orderId, 'completed');
  const reviewNotifId = buildMoonPayNotifId(orderId, 'under_review');
  const failedNotifId = buildMoonPayNotifId(orderId, 'failed');
  const completedNotifRef = db.collection('notifications').doc(completedNotifId);
  const reviewNotifRef = db.collection('notifications').doc(reviewNotifId);
  const failedNotifRef = db.collection('notifications').doc(failedNotifId);

  await db.runTransaction(async (t) => {
    const [
      existingOrderSnap,
      existingTxSnap,
      existingLedgerSnap,
      feesSnap,
      walletsSnap,
      userSnap,
      completedNotifSnap,
      reviewNotifSnap,
      failedNotifSnap,
    ] = await Promise.all([
      t.get(orderRef),
      t.get(txRef),
      t.get(ledgerRef),
      t.get(feesRef),
      t.get(walletsRef),
      t.get(userRef),
      t.get(completedNotifRef),
      t.get(reviewNotifRef),
      t.get(failedNotifRef),
    ]);

    const prevOrder = existingOrderSnap.exists ? existingOrderSnap.data() : undefined;
    const prevTx = existingTxSnap.exists ? existingTxSnap.data() : undefined;
    const prevLocalStatus = String(prevOrder?.status || prevTx?.status || '').toLowerCase();

    if (
      prevLocalStatus === 'refunded' ||
      prevLocalStatus === 'cancelled' ||
      prevLocalStatus === 'expired'
    ) {
      alreadyProcessed = true;
      resultingStatus = prevLocalStatus as MappedMoonPayStatus;
      return;
    }

    if (isLocallySettled(prevOrder, prevTx, existingLedgerSnap.exists)) {
      alreadyProcessed = true;
      quarantined = Boolean(prevOrder?.quarantined || prevTx?.quarantined);
      resultingStatus = quarantined ? 'under_review' : 'completed';
      return;
    }

    const authorizedWallets =
      authorizedWalletsOverride ||
      extractAuthorizedMoonPayWallets(walletsSnap.exists ? walletsSnap.data() : undefined, env);

    const integrity = validateMoonPayOrderIntegrity({ order, authorizedWallets });
    if (!integrity.valid || !integrity.asset || !integrity.network || !integrity.networkCode) {
      validationCode = integrity.code || 'VALIDATION_FAILED';
      validationError = integrity.reason || 'Falha na validação de integridade da ordem MoonPay.';
      const isDeliveryMissing = validationCode === 'ASSET_DELIVERY_NOT_CONFIRMED';
      resultingStatus = isDeliveryMissing ? 'processing' : 'failed';

      t.set(
        orderRef,
        {
          id: orderId,
          orderId,
          ownerId: ownerUid,
          userId: ownerUid,
          provider: 'MOONPAY',
          environment: isProduction ? 'production' : 'demo',
          moonpayStatus: order.status,
          status: resultingStatus,
          credited: false,
          quarantined: false,
          deliveryConfirmed: false,
          confirmationError: true,
          validationErrorCode: validationCode,
          validationErrorMessage: validationError,
          currencyCode: order.currencyCode,
          destinationAddress: order.walletAddress || '',
          txid: order.cryptoTransactionId || '',
          cryptoAmount: order.quoteCurrencyAmount,
          fiatAmount: order.baseCurrencyAmount,
          fiatCurrency: order.baseCurrencyCode,
          fiatAmountUsd: order.fiatAmountUsd,
          feeFiat: totalFeeFiat,
          lastSource: source,
          updatedAt: fieldValue.serverTimestamp(),
          ...(existingOrderSnap.exists ? {} : { createdAt: fieldValue.serverTimestamp() }),
        },
        { merge: true },
      );

      t.set(db.collection('auditLogs').doc(), {
        action: 'MOONPAY_CONFIRMATION_FAILED',
        targetUserId: ownerUid,
        transactionId: txDocId,
        orderId,
        reason: `${validationCode}: ${validationError}`,
        performedBy: `SYSTEM_${source.toUpperCase()}`,
        createdAt: fieldValue.serverTimestamp(),
      });

      if (!isDeliveryMissing && !failedNotifSnap.exists) {
        t.set(
          failedNotifRef,
          buildMoonPayNotificationDoc({
            notifId: failedNotifId,
            ownerId: ownerUid,
            txDocId,
            orderId,
            localStatus: 'failed',
            moonpayStatus: order.status,
            asset: rawAsset,
            networkCode: rawNetworkCode,
            cryptoAmount: order.quoteCurrencyAmount,
            fiatAmount: order.baseCurrencyAmount,
            fiatCurrency: order.baseCurrencyCode,
            validationErrorMessage: validationError,
            createdAt: fieldValue.serverTimestamp(),
          }),
        );
      }
      return;
    }

    const { asset, network, networkCode } = integrity;
    const { availField, reservedField } = resolveMoonPayWalletFields(asset);
    const fees = feesSnap.exists ? feesSnap.data() : {};
    const userData = userSnap.exists ? userSnap.data() : undefined;

    if (typeof userData?.email === 'string' && userData.email.trim()) {
      recipientEmail = userData.email.trim();
    }
    const nameCand = String(userData?.displayName || userData?.fullName || userData?.name || '').trim();
    if (nameCand) recipientName = nameCand;

    const quarantineEnabled = Boolean(fees?.cardQuarantineEnabled);
    const thresholdUsd = Number(fees?.cardQuarantineThresholdUsd ?? 100);
    const quarantineHours = Number(fees?.cardQuarantineHours ?? 24);
    appliedThresholdUsd = thresholdUsd;
    appliedQuarantineHours = quarantineHours;

    const usdCheck = order.fiatAmountUsd > 0 ? order.fiatAmountUsd : order.quoteCurrencyAmount;
    const shouldQuarantine = quarantineEnabled && usdCheck >= thresholdUsd;

    const commonTxFields = {
      id: txDocId,
      ownerId: ownerUid,
      userId: ownerUid,
      ownerName: recipientName,
      ownerEmail: recipientEmail,
      environment: isProduction ? 'production' : 'demo',
      type: 'buy_crypto',
      channel: 'MOONPAY_CARD',
      provider: 'MOONPAY',
      externalOrderId: orderId,
      ...(order.externalTransactionId ? { externalTransactionId: order.externalTransactionId } : {}),
      method: resolveMoonPayLocalPaymentMethod(order.paymentMethod),
      paymentOptionId: order.paymentMethod || 'credit_debit_card',
      reference: txDocId,
      fromCurrency: order.baseCurrencyCode,
      toCurrency: asset,
      asset,
      amountFrom: order.baseCurrencyAmount,
      amountTo: order.quoteCurrencyAmount,
      amount: order.quoteCurrencyAmount,
      amountAoa: 0,
      amountUsdt: asset === 'USDT' ? order.quoteCurrencyAmount : 0,
      grossUsdt: asset === 'USDT' ? order.quoteCurrencyAmount : 0,
      fiatAmountUsd: usdCheck,
      rateApplied: order.quoteCurrencyPrice,
      feeAoa: 0,
      feeUsdt: 0,
      feeFiat: totalFeeFiat,
      netAmount: order.quoteCurrencyAmount,
      networkCode,
      network,
      destinationAddress: order.walletAddress,
      txid: order.cryptoTransactionId,
      moonpayStatus: order.status,
      idempotencyKey: txDocId,
      updatedAt: fieldValue.serverTimestamp(),
      ...(existingTxSnap.exists ? {} : { createdAt: fieldValue.serverTimestamp() }),
    };

    if (shouldQuarantine) {
      quarantined = true;
      credited = true;
      resultingStatus = 'under_review';
      const releaseAt = timestampFromMillis(Date.now() + quarantineHours * 3600 * 1000);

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
        externalTransactionId: order.externalTransactionId || '',
        ownerId: ownerUid,
        userId: ownerUid,
        provider: 'MOONPAY',
        environment: isProduction ? 'production' : 'demo',
        moonpayStatus: order.status,
        status: 'under_review',
        credited: true,
        creditedField: reservedField,
        quarantined: true,
        deliveryConfirmed: true,
        confirmationError: false,
        asset,
        network,
        networkCode,
        currencyCode: order.currencyCode,
        destinationAddress: order.walletAddress,
        txid: order.cryptoTransactionId,
        cryptoAmount: order.quoteCurrencyAmount,
        fiatAmount: order.baseCurrencyAmount,
        fiatCurrency: order.baseCurrencyCode,
        fiatAmountUsd: usdCheck,
        feeFiat: totalFeeFiat,
        lastSource: source,
        quarantineReleaseAt: releaseAt,
        settledAt: fieldValue.serverTimestamp(),
        updatedAt: fieldValue.serverTimestamp(),
        ...(existingOrderSnap.exists ? {} : { createdAt: fieldValue.serverTimestamp() }),
      });

      t.set(
        userRef,
        {
          [reservedField]: fieldValue.increment(order.quoteCurrencyAmount),
          cardQuarantineAmounts: {
            [asset]: fieldValue.increment(order.quoteCurrencyAmount),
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
        channel: 'MOONPAY_CARD',
        reference: txDocId,
        debitAccount: 'provider:moonpay',
        creditAccount: `user:${ownerUid}:reserved:${asset}`,
        asset,
        amount: order.quoteCurrencyAmount,
        environment: isProduction ? 'production' : 'demo',
        description: `Compra cartão MoonPay em quarentena preventiva (${order.quoteCurrencyAmount} ${asset} · ${networkCode})`,
        actorUid: `system:${source}`,
        actorEmail: 'system@usemoneypay.site',
        createdAt: fieldValue.serverTimestamp(),
      });

      t.set(db.collection('auditLogs').doc(), {
        action: 'FRAUD_HOLD',
        targetUserId: ownerUid,
        transactionId: txDocId,
        orderId,
        reason: `Depósito MoonPay ($${usdCheck}) >= limite ($${thresholdUsd})`,
        quarantineHours,
        performedBy: `SYSTEM_${source.toUpperCase()}`,
        createdAt: fieldValue.serverTimestamp(),
      });

      if (!reviewNotifSnap.exists) {
        t.set(
          reviewNotifRef,
          buildMoonPayNotificationDoc({
            notifId: reviewNotifId,
            ownerId: ownerUid,
            txDocId,
            orderId,
            localStatus: 'under_review',
            moonpayStatus: order.status,
            asset,
            networkCode,
            cryptoAmount: order.quoteCurrencyAmount,
            fiatAmount: order.baseCurrencyAmount,
            fiatCurrency: order.baseCurrencyCode,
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
        externalTransactionId: order.externalTransactionId || '',
        ownerId: ownerUid,
        userId: ownerUid,
        provider: 'MOONPAY',
        environment: isProduction ? 'production' : 'demo',
        moonpayStatus: order.status,
        status: 'completed',
        credited: true,
        creditedField: availField,
        quarantined: false,
        deliveryConfirmed: true,
        confirmationError: false,
        asset,
        network,
        networkCode,
        currencyCode: order.currencyCode,
        destinationAddress: order.walletAddress,
        txid: order.cryptoTransactionId,
        cryptoAmount: order.quoteCurrencyAmount,
        fiatAmount: order.baseCurrencyAmount,
        fiatCurrency: order.baseCurrencyCode,
        fiatAmountUsd: usdCheck,
        feeFiat: totalFeeFiat,
        lastSource: source,
        settledAt: fieldValue.serverTimestamp(),
        updatedAt: fieldValue.serverTimestamp(),
        ...(existingOrderSnap.exists ? {} : { createdAt: fieldValue.serverTimestamp() }),
      });

      t.set(
        userRef,
        {
          [availField]: fieldValue.increment(order.quoteCurrencyAmount),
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
        channel: 'MOONPAY_CARD',
        reference: txDocId,
        debitAccount: 'provider:moonpay',
        creditAccount: `user:${ownerUid}:available:${asset}`,
        asset,
        amount: order.quoteCurrencyAmount,
        environment: isProduction ? 'production' : 'demo',
        description: `Compra cartão MoonPay confirmada (${order.quoteCurrencyAmount} ${asset} · ${networkCode})`,
        actorUid: `system:${source}`,
        actorEmail: 'system@usemoneypay.site',
        createdAt: fieldValue.serverTimestamp(),
      });

      t.set(db.collection('auditLogs').doc(), {
        action: 'MOONPAY_ORDER_SETTLED',
        targetUserId: ownerUid,
        transactionId: txDocId,
        orderId,
        reason: `Crédito atómico de ${order.quoteCurrencyAmount} ${asset} (${networkCode}) após txid ${order.cryptoTransactionId}`,
        performedBy: `SYSTEM_${source.toUpperCase()}`,
        createdAt: fieldValue.serverTimestamp(),
      });

      if (!completedNotifSnap.exists) {
        t.set(
          completedNotifRef,
          buildMoonPayNotificationDoc({
            notifId: completedNotifId,
            ownerId: ownerUid,
            txDocId,
            orderId,
            localStatus: 'completed',
            moonpayStatus: order.status,
            asset,
            networkCode,
            cryptoAmount: order.quoteCurrencyAmount,
            fiatAmount: order.baseCurrencyAmount,
            fiatCurrency: order.baseCurrencyCode,
            createdAt: fieldValue.serverTimestamp(),
          }),
        );
      }
    }
  });

  if (validationCode) {
    return {
      ok: false,
      httpStatus: 409,
      credited: false,
      completed: false,
      alreadyProcessed: false,
      quarantined: false,
      orderId,
      status: resultingStatus,
      moonpayStatus: order.status,
      asset: rawAsset,
      networkCode: rawNetworkCode,
      amount: order.quoteCurrencyAmount,
      fiatAmount: order.baseCurrencyAmount,
      fiatCurrency: order.baseCurrencyCode,
      fiatAmountUsd: order.fiatAmountUsd,
      feeFiat: totalFeeFiat,
      destinationAddress: order.walletAddress,
      txid: order.cryptoTransactionId,
      validationErrorCode: validationCode,
      message: validationError || 'Validação da ordem MoonPay falhou.',
      error: validationError || 'Validação da ordem MoonPay falhou.',
    };
  }

  return {
    ok: true,
    httpStatus: 200,
    credited: credited || alreadyProcessed,
    completed:
      resultingStatus === 'completed' ||
      (alreadyProcessed &&
        !quarantined &&
        resultingStatus !== 'refunded' &&
        resultingStatus !== 'cancelled' &&
        resultingStatus !== 'expired'),
    alreadyProcessed,
    quarantined,
    orderId,
    externalTransactionId: order.externalTransactionId || undefined,
    status: resultingStatus,
    moonpayStatus: order.status,
    asset: rawAsset,
    networkCode: rawNetworkCode,
    amount: order.quoteCurrencyAmount,
    fiatAmount: order.baseCurrencyAmount,
    fiatCurrency: order.baseCurrencyCode,
    fiatAmountUsd: order.fiatAmountUsd,
    feeFiat: totalFeeFiat,
    destinationAddress: order.walletAddress,
    txid: order.cryptoTransactionId,
    recipientEmail,
    recipientName,
    appliedThresholdUsd,
    appliedQuarantineHours,
    message: alreadyProcessed
      ? `Ordem MoonPay ${orderId} já processada anteriormente (idempotência garantida).`
      : quarantined
      ? `${order.quoteCurrencyAmount} ${rawAsset} (${rawNetworkCode}) recebido e retido em reserva preventiva de ${appliedQuarantineHours}h.`
      : `Depósito MoonPay confirmado: ${order.quoteCurrencyAmount} ${rawAsset} (${rawNetworkCode}) creditado.`,
  };
}

export interface MoonPayReconcileDivergence {
  orderId: string;
  kind: 'PAID_WITHOUT_CREDIT' | 'CREDIT_WITHOUT_PAYMENT' | 'AMOUNT_MISMATCH' | 'STATUS_MISMATCH';
  details: string;
}

export interface MoonPayReconcileReport {
  ok: boolean;
  environment: 'SANDBOX' | 'PRODUCTION';
  generatedAt: string;
  autoSettle: boolean;
  remoteOrdersCount: number;
  localOrdersCount: number;
  paidWithoutCredit: string[];
  creditWithoutPayment: string[];
  autoSettledOrderIds: string[];
  divergences: MoonPayReconcileDivergence[];
  errors: string[];
}

export async function reconcileMoonPayOrders(params: {
  db: MoonPayDbAdapter;
  fieldValue: MoonPaySettlementContext['fieldValue'];
  timestampFromMillis: MoonPaySettlementContext['timestampFromMillis'];
  isProduction: boolean;
  moonpayClient: MoonPayApiClient;
  autoSettle?: boolean;
  authorizedWalletsOverride?: AuthorizedMoonPayWallets;
}): Promise<MoonPayReconcileReport> {
  const autoSettle = Boolean(params.autoSettle);
  const generatedAt = new Date().toISOString();
  const paidWithoutCredit: string[] = [];
  const creditWithoutPayment: string[] = [];
  const autoSettledOrderIds: string[] = [];
  const divergences: MoonPayReconcileDivergence[] = [];
  const errors: string[] = [];

  const remoteRes = await params.moonpayClient.fetchTransactionsList({ limit: 100, offset: 0 });
  if (!remoteRes.ok || !remoteRes.data) {
    return {
      ok: false,
      environment: params.isProduction ? 'PRODUCTION' : 'SANDBOX',
      generatedAt,
      autoSettle,
      remoteOrdersCount: 0,
      localOrdersCount: 0,
      paidWithoutCredit,
      creditWithoutPayment,
      autoSettledOrderIds,
      divergences,
      errors: [remoteRes.error || 'Falha ao consultar lista de transações na MoonPay.'],
    };
  }

  const remoteMap = new Map<string, MoonPayOrderData>();
  for (const ord of remoteRes.data) {
    remoteMap.set(ord.id, ord);
  }

  const localOrdersSnap = await params.db.collection('moonpayOrders').limit(200).get();
  const localMap = new Map<string, Record<string, any>>();
  for (const d of localOrdersSnap.docs) {
    localMap.set(d.id, d.data());
  }

  for (const remote of remoteRes.data) {
    const local = localMap.get(remote.id);
    const localCredited = Boolean(local?.credited === true);
    if (remote.status === 'completed' && !localCredited) {
      paidWithoutCredit.push(remote.id);
      divergences.push({
        orderId: remote.id,
        kind: 'PAID_WITHOUT_CREDIT',
        details: `Ordem completed na MoonPay (${remote.quoteCurrencyAmount} ${remote.currencyCode}) sem crédito local.`,
      });
      if (autoSettle) {
        const res = await settleMoonPayOrder(
          {
            db: params.db,
            fieldValue: params.fieldValue,
            timestampFromMillis: params.timestampFromMillis,
            isProduction: params.isProduction,
          },
          {
            order: remote,
            source: 'reconcile',
            authorizedWalletsOverride: params.authorizedWalletsOverride,
          },
        );
        if (res.ok && res.credited && !res.alreadyProcessed) {
          autoSettledOrderIds.push(remote.id);
        } else if (!res.ok) {
          errors.push(`Ordem ${remote.id}: ${res.error || res.message}`);
        }
      }
    } else if (localCredited && remote.status === 'completed') {
      const localAmt = Number(local?.cryptoAmount ?? 0);
      if (localAmt > 0 && Math.abs(localAmt - remote.quoteCurrencyAmount) > 0.0001) {
        divergences.push({
          orderId: remote.id,
          kind: 'AMOUNT_MISMATCH',
          details: `Local: ${localAmt} vs MoonPay: ${remote.quoteCurrencyAmount} ${remote.currencyCode}`,
        });
      }
    } else if (localCredited && remote.status !== 'completed') {
      divergences.push({
        orderId: remote.id,
        kind: 'STATUS_MISMATCH',
        details: `Ordem creditada localmente mas com estado MoonPay '${remote.status}'.`,
      });
    }
  }

  for (const [localId, localData] of localMap.entries()) {
    if (localData?.credited === true && !remoteMap.has(localId)) {
      creditWithoutPayment.push(localId);
      divergences.push({
        orderId: localId,
        kind: 'CREDIT_WITHOUT_PAYMENT',
        details: 'Ordem creditada localmente sem registo correspondente na lista recente da MoonPay.',
      });
    }
  }

  return {
    ok: true,
    environment: params.isProduction ? 'PRODUCTION' : 'SANDBOX',
    generatedAt,
    autoSettle,
    remoteOrdersCount: remoteRes.data.length,
    localOrdersCount: localMap.size,
    paidWithoutCredit,
    creditWithoutPayment,
    autoSettledOrderIds,
    divergences,
    errors,
  };
}
