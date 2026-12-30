import crypto from 'crypto';

export const EVM_ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;
export const TRON_ADDRESS_RE = /^T[1-9A-HJ-NP-Za-km-z]{33}$/;
export const SOLANA_ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const VALID_MOONPAY_ORDER_ID_RE = /^[a-zA-Z0-9_-]{4,128}$/;

export const MOONPAY_ALLOWED_WIDGET_ORIGINS = new Set([
  'https://buy.moonpay.com',
  'https://buy-sandbox.moonpay.com',
]);

export const MOONPAY_API_BASE_URL = 'https://api.moonpay.com';
export const MOONPAY_DEFAULT_WEBHOOK_MAX_SKEW_SEC = 300; // 5 minutes anti-replay window

export type AuthorizedMoonPayAsset = 'USDT' | 'USDC';
export type AuthorizedMoonPayNetwork = 'polygon' | 'bsc' | 'tron' | 'ethereum' | 'solana';
export type AuthorizedMoonPayFiat = 'EUR' | 'USD';
export type MoonPayPaymentMethod = 'credit_debit_card' | 'apple_pay' | 'sepa_bank_transfer';

export const MOONPAY_CANDIDATE_NETWORKS: readonly AuthorizedMoonPayNetwork[] = [
  'polygon',
  'bsc',
  'tron',
  'ethereum',
  'solana',
];

export const MOONPAY_NETWORK_DISPLAY_CODE: Record<AuthorizedMoonPayNetwork, string> = {
  polygon: 'POLYGON',
  bsc: 'BEP20',
  tron: 'TRC20',
  ethereum: 'ERC20',
  solana: 'SPL',
};

export const MOONPAY_NETWORK_LABEL: Record<AuthorizedMoonPayNetwork, string> = {
  polygon: 'Polygon',
  bsc: 'BNB Smart Chain (BEP20)',
  tron: 'TRON (TRC20)',
  ethereum: 'Ethereum (ERC20)',
  solana: 'Solana (SPL)',
};

// Verified against official MoonPay GET https://api.moonpay.com/v3/currencies.
// Note: usdc_bsc does NOT exist in MoonPay's catalog and was intentionally removed.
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
  },
  tron: {
    USDT: 'usdt_trx',
  },
  ethereum: {
    USDT: 'usdt',
    USDC: 'usdc',
  },
  solana: {
    USDT: 'usdt_sol',
    USDC: 'usdc_sol',
  },
};

const REVERSE_MOONPAY_CURRENCY_MAP: Record<
  string,
  { asset: AuthorizedMoonPayAsset; network: AuthorizedMoonPayNetwork }
> = {
  usdt_polygon: { asset: 'USDT', network: 'polygon' },
  usdt_bsc: { asset: 'USDT', network: 'bsc' },
  usdt_trx: { asset: 'USDT', network: 'tron' },
  usdt: { asset: 'USDT', network: 'ethereum' },
  usdt_sol: { asset: 'USDT', network: 'solana' },
  usdc_polygon: { asset: 'USDC', network: 'polygon' },
  usdc: { asset: 'USDC', network: 'ethereum' },
  usdc_sol: { asset: 'USDC', network: 'solana' },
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
  ethereum: string;
  solana: string;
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

export interface MoonPayRuntimeEnvResult {
  ok: boolean;
  environment: 'SANDBOX' | 'PRODUCTION';
  isProduction: boolean;
  source: 'MOONPAY_ENV' | 'VITE_MOONPAY_ENV' | 'both_matched' | 'default_sandbox';
  envMismatch: boolean;
  code?: 'ENV_CONFLICT' | 'INVALID_ENV';
  error?: string;
  widgetBaseUrl: string;
}

/**
 * Single authoritative backend resolver for the MoonPay environment.
 * Prioritizes server-only MOONPAY_ENV, falls back to VITE_MOONPAY_ENV,
 * and fails closed if both are explicitly configured with conflicting values.
 */
export function resolveMoonPayRuntimeEnv(
  env: Record<string, string | undefined> = process.env,
): MoonPayRuntimeEnvResult {
  const serverRaw = cleanEnvValue(env.MOONPAY_ENV).toUpperCase();
  const viteRaw = cleanEnvValue(env.VITE_MOONPAY_ENV).toUpperCase();
  const valid = new Set(['SANDBOX', 'PRODUCTION']);

  if (serverRaw && !valid.has(serverRaw)) {
    return {
      ok: false,
      environment: 'SANDBOX',
      isProduction: false,
      source: 'MOONPAY_ENV',
      envMismatch: false,
      code: 'INVALID_ENV',
      error: `MOONPAY_ENV inválido ("${serverRaw}"). Valores permitidos: SANDBOX ou PRODUCTION.`,
      widgetBaseUrl: 'https://buy-sandbox.moonpay.com',
    };
  }
  if (viteRaw && !valid.has(viteRaw)) {
    return {
      ok: false,
      environment: 'SANDBOX',
      isProduction: false,
      source: 'VITE_MOONPAY_ENV',
      envMismatch: false,
      code: 'INVALID_ENV',
      error: `VITE_MOONPAY_ENV inválido ("${viteRaw}"). Valores permitidos: SANDBOX ou PRODUCTION.`,
      widgetBaseUrl: 'https://buy-sandbox.moonpay.com',
    };
  }
  if (serverRaw && viteRaw && serverRaw !== viteRaw) {
    return {
      ok: false,
      environment: 'SANDBOX',
      isProduction: false,
      source: 'MOONPAY_ENV',
      envMismatch: true,
      code: 'ENV_CONFLICT',
      error: `Conflito crítico de ambiente MoonPay: MOONPAY_ENV=${serverRaw} diverge de VITE_MOONPAY_ENV=${viteRaw}. Alinhe ambos antes de operar.`,
      widgetBaseUrl: 'https://buy-sandbox.moonpay.com',
    };
  }

  const chosen = (serverRaw || viteRaw || 'SANDBOX') as 'SANDBOX' | 'PRODUCTION';
  const isProduction = chosen === 'PRODUCTION';
  const source: MoonPayRuntimeEnvResult['source'] =
    serverRaw && viteRaw
      ? 'both_matched'
      : serverRaw
        ? 'MOONPAY_ENV'
        : viteRaw
          ? 'VITE_MOONPAY_ENV'
          : 'default_sandbox';

  return {
    ok: true,
    environment: chosen,
    isProduction,
    source,
    envMismatch: false,
    widgetBaseUrl: isProduction ? 'https://buy.moonpay.com' : 'https://buy-sandbox.moonpay.com',
  };
}

export function validateMoonPayConfig(env: Record<string, string | undefined>): MoonPayConfigValidationResult {
  const envResolved = resolveMoonPayRuntimeEnv(env);
  if (!envResolved.ok) {
    return {
      ok: false,
      code: 'INVALID_API_KEY_PREFIX',
      error: envResolved.error || 'Configuração de ambiente MoonPay inválida ou em conflito.',
    };
  }
  const isProduction = envResolved.isProduction;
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
  if (s === 'ethereum' || s === 'erc20' || s === 'eth' || s === 'ethereum_mainnet') return 'ethereum';
  if (s === 'solana' || s === 'sol' || s === 'spl' || s === 'solana_mainnet') return 'solana';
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

  const ethereum = pickValidAddress(
    [
      cleanEnvValue(env.MOONPAY_WALLET_USDC_ETH),
      cleanEnvValue(env.MOONPAY_WALLET_USDT_ETH),
      cleanEnvValue(env.MOONPAY_WALLET_ETH),
      netMap.ethereum,
      netMap.ETHEREUM,
      netMap.erc20,
      netMap.ERC20,
      netMap.eth,
      netMap.ETH,
      walletsDoc?.erc20Address,
      walletsDoc?.ethereumAddress,
      walletsDoc?.ethAddress,
      cryptoMap.ERC20,
      cryptoMap.ETH,
      cryptoMap.Ethereum,
    ],
    EVM_ADDRESS_RE,
  );

  const solana = pickValidAddress(
    [
      cleanEnvValue(env.MOONPAY_WALLET_USDC_SOL),
      cleanEnvValue(env.MOONPAY_WALLET_USDT_SOL),
      cleanEnvValue(env.MOONPAY_WALLET_SOL),
      netMap.solana,
      netMap.SOLANA,
      netMap.spl,
      netMap.SPL,
      netMap.sol,
      netMap.SOL,
      walletsDoc?.solanaAddress,
      walletsDoc?.solAddress,
      cryptoMap.SPL,
      cryptoMap.SOL,
      cryptoMap.Solana,
    ],
    SOLANA_ADDRESS_RE,
  );

  return { polygon, bsc, tron, ethereum, solana };
}

export type MoonPayUnavailableReasonCode =
  | 'provider_unavailable'
  | 'not_listed'
  | 'suspended'
  | 'sandbox_unsupported'
  | 'live_unsupported'
  | 'wallet_not_configured';

export interface MoonPayNetworkCompatibilityEntry {
  network: AuthorizedMoonPayNetwork;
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
  reasonCode?: MoonPayUnavailableReasonCode;
  reason?: string;
}

export interface MoonPayAlternativeOption {
  asset: AuthorizedMoonPayAsset;
  network: AuthorizedMoonPayNetwork;
  code: string;
  label: string;
  currencyCode: string;
  walletConfigured: boolean;
  minBuyAmount?: number;
  maxBuyAmount?: number;
}

/**
 * Evaluates each candidate network strictly against MoonPay's live /v3/currencies response
 * and explicitly configured custody wallets. Fails closed if the currencies API call failed.
 */
export function evaluateMoonPayNetworkCompatibility(params: {
  asset: AuthorizedMoonPayAsset;
  environment: 'SANDBOX' | 'PRODUCTION';
  isProduction: boolean;
  currenciesOk: boolean;
  currencies?: MoonPayCurrencyDescriptor[];
  currenciesError?: string;
  wallets: AuthorizedMoonPayWallets;
}): {
  supportedNetworks: MoonPayNetworkCompatibilityEntry[];
  unavailableNetworks: MoonPayNetworkCompatibilityEntry[];
} {
  const supportedNetworks: MoonPayNetworkCompatibilityEntry[] = [];
  const unavailableNetworks: MoonPayNetworkCompatibilityEntry[] = [];

  for (const net of MOONPAY_CANDIDATE_NETWORKS) {
    const currencyCode = resolveMoonPayCurrencyCode(params.asset, net);
    if (!currencyCode) continue;

    const code = MOONPAY_NETWORK_DISPLAY_CODE[net];
    const label = MOONPAY_NETWORK_LABEL[net];
    const walletConfigured = Boolean(params.wallets[net]);

    if (!params.currenciesOk || !Array.isArray(params.currencies)) {
      unavailableNetworks.push({
        network: net,
        code,
        label,
        currencyCode,
        walletConfigured,
        providerEnabled: false,
        reasonCode: 'provider_unavailable',
        reason:
          params.currenciesError ||
          'Não foi possível confirmar a disponibilidade oficial na API /v3/currencies da MoonPay.',
      });
      continue;
    }

    const descriptor = params.currencies.find((c) => c.code === currencyCode);
    if (!descriptor) {
      unavailableNetworks.push({
        network: net,
        code,
        label,
        currencyCode,
        walletConfigured,
        providerEnabled: false,
        reasonCode: 'not_listed',
        reason: `O identificador ${currencyCode} não existe no catálogo oficial /v3/currencies da MoonPay.`,
      });
      continue;
    }

    if (descriptor.isSuspended) {
      unavailableNetworks.push({
        network: net,
        code,
        label,
        currencyCode,
        walletConfigured,
        providerEnabled: false,
        supportsTestMode: descriptor.supportsTestMode,
        supportsLiveMode: descriptor.supportsLiveMode,
        isSuspended: true,
        minBuyAmount: descriptor.minBuyAmount,
        maxBuyAmount: descriptor.maxBuyAmount,
        reasonCode: 'suspended',
        reason: `O ativo ${params.asset} (${label} · ${currencyCode}) está suspenso pela MoonPay.`,
      });
      continue;
    }

    const envSupported = params.isProduction
      ? descriptor.supportsLiveMode
      : descriptor.supportsTestMode;

    if (!envSupported) {
      unavailableNetworks.push({
        network: net,
        code,
        label,
        currencyCode,
        walletConfigured,
        providerEnabled: false,
        supportsTestMode: descriptor.supportsTestMode,
        supportsLiveMode: descriptor.supportsLiveMode,
        isSuspended: false,
        minBuyAmount: descriptor.minBuyAmount,
        maxBuyAmount: descriptor.maxBuyAmount,
        reasonCode: params.isProduction ? 'live_unsupported' : 'sandbox_unsupported',
        reason: params.isProduction
          ? `O ativo ${params.asset} (${label} · ${currencyCode}) não está habilitado em PRODUÇÃO pela MoonPay (supportsLiveMode: false).`
          : `O ativo ${params.asset} (${label} · ${currencyCode}) não é suportado pela MoonPay no ambiente SANDBOX (supportsTestMode: false).`,
      });
      continue;
    }

    if (!walletConfigured) {
      unavailableNetworks.push({
        network: net,
        code,
        label,
        currencyCode,
        walletConfigured: false,
        providerEnabled: true,
        supportsTestMode: descriptor.supportsTestMode,
        supportsLiveMode: descriptor.supportsLiveMode,
        isSuspended: false,
        minBuyAmount: descriptor.minBuyAmount,
        maxBuyAmount: descriptor.maxBuyAmount,
        reasonCode: 'wallet_not_configured',
        reason: `Suportado pela MoonPay em ${params.environment}, mas sem carteira de custódia configurada para ${label}.`,
      });
      continue;
    }

    supportedNetworks.push({
      network: net,
      code,
      label,
      currencyCode,
      walletConfigured: true,
      providerEnabled: true,
      supportsTestMode: descriptor.supportsTestMode,
      supportsLiveMode: descriptor.supportsLiveMode,
      isSuspended: false,
      minBuyAmount: descriptor.minBuyAmount,
      maxBuyAmount: descriptor.maxBuyAmount,
    });
  }

  return { supportedNetworks, unavailableNetworks };
}

/**
 * Lists all MONEY PAY asset/network pairs actually enabled by MoonPay in the active environment.
 */
export function findMoonPayAlternativeOptions(params: {
  isProduction: boolean;
  currenciesOk: boolean;
  currencies?: MoonPayCurrencyDescriptor[];
  wallets: AuthorizedMoonPayWallets;
}): MoonPayAlternativeOption[] {
  if (!params.currenciesOk || !Array.isArray(params.currencies)) return [];
  const out: MoonPayAlternativeOption[] = [];
  const assets: readonly AuthorizedMoonPayAsset[] = ['USDT', 'USDC'];
  for (const asset of assets) {
    for (const net of MOONPAY_CANDIDATE_NETWORKS) {
      const currencyCode = resolveMoonPayCurrencyCode(asset, net);
      if (!currencyCode) continue;
      const descriptor = params.currencies.find((c) => c.code === currencyCode);
      if (!descriptor || descriptor.isSuspended) continue;
      const envSupported = params.isProduction
        ? descriptor.supportsLiveMode
        : descriptor.supportsTestMode;
      if (!envSupported) continue;
      out.push({
        asset,
        network: net,
        code: MOONPAY_NETWORK_DISPLAY_CODE[net],
        label: MOONPAY_NETWORK_LABEL[net],
        currencyCode,
        walletConfigured: Boolean(params.wallets[net]),
        minBuyAmount: descriptor.minBuyAmount,
        maxBuyAmount: descriptor.maxBuyAmount,
      });
    }
  }
  return out;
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
    network === 'tron' || network === 'solana'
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
  const normalizedTxidForLock = order.cryptoTransactionId.trim();
  const normalizedCurrencyForLock = order.currencyCode.toLowerCase().trim();
  const isSolanaOrder = normalizedCurrencyForLock.endsWith('_sol');
  const txidLockId = normalizedTxidForLock
    ? `mp_txid_${crypto
        .createHash('sha256')
        .update(`${normalizedCurrencyForLock}:${isSolanaOrder ? normalizedTxidForLock : normalizedTxidForLock.toLowerCase()}`)
        .digest('hex')}`
    : '';
  const txidLockRef = txidLockId ? db.collection('moonpayTxidLocks').doc(txidLockId) : null;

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
      txidLockSnap,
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
      txidLockRef ? t.get(txidLockRef) : Promise.resolve(null),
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

    if (txidLockSnap && txidLockSnap.exists) {
      const claimedBy = String(txidLockSnap.data()?.orderId || '');
      if (claimedBy && claimedBy !== orderId) {
        validationCode = 'DUPLICATE_ONCHAIN_TXID';
        validationError = `O comprovativo on-chain (${order.cryptoTransactionId}) já foi creditado numa outra ordem (${claimedBy}).`;
        resultingStatus = 'failed';
        t.set(db.collection('auditLogs').doc(), {
          action: 'MOONPAY_DUPLICATE_TXID_BLOCKED',
          targetUserId: ownerUid,
          transactionId: txDocId,
          orderId,
          reason: validationError,
          performedBy: `SYSTEM_${source.toUpperCase()}`,
          createdAt: fieldValue.serverTimestamp(),
        });
        return;
      }
    }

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

      if (txidLockRef) {
        t.set(txidLockRef, {
          orderId,
          ownerId: ownerUid,
          asset,
          network,
          txid: order.cryptoTransactionId,
          createdAt: fieldValue.serverTimestamp(),
        });
      }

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

      if (txidLockRef) {
        t.set(txidLockRef, {
          orderId,
          ownerId: ownerUid,
          asset,
          network,
          txid: order.cryptoTransactionId,
          createdAt: fieldValue.serverTimestamp(),
        });
      }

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

export interface MoonPayEnvChecklistItem {
  name: string;
  scope: 'client_and_server' | 'server_only';
  required: boolean;
  configured: boolean;
  validFormat: boolean;
  whereToConfigure: string;
  purpose: string;
  issue?: string;
}

export interface MoonPayWalletDiagnosticItem {
  network: AuthorizedMoonPayNetwork;
  code: string;
  label: string;
  envVarName: string;
  configured: boolean;
  validFormat: boolean;
  maskedAddress: string | null;
  source: 'env' | 'firestore' | 'none';
  sandboxSupportedAssets: string[];
  custodyNote: string;
}

export interface MoonPayHmacSelfTestResult {
  urlSigningOk: boolean;
  webhookSignatureOk: boolean;
  webhookReplayRejectedOk: boolean;
  testedAt: string;
}

export interface MoonPayAdminDiagnosticsReport {
  ok: true;
  generatedAt: string;
  environment: 'SANDBOX' | 'PRODUCTION';
  productionBlockedWarning: boolean;
  operationalReady: boolean;
  statusLabelPt: 'Pronto para teste real em Sandbox' | 'Configuração incompleta' | 'Atenção: modo Produção ativo' | 'API MoonPay indisponível';
  realSandboxTestConfirmed: false;
  realSandboxTestNote: string;
  configValidation: {
    ok: boolean;
    code?: MoonPayConfigValidationResult['code'];
    error?: string;
  };
  envChecklist: MoonPayEnvChecklistItem[];
  wallets: MoonPayWalletDiagnosticItem[];
  custodyCompatibility: Array<{
    asset: AuthorizedMoonPayAsset;
    network: AuthorizedMoonPayNetwork;
    code: string;
    moonpayCode: string;
    sandboxEnabledByMoonPay: boolean;
    liveEnabledByMoonPay: boolean;
    custodyMatrixMapped: boolean;
    bitgoAddressGenerationSupported: boolean;
    bitgoMonitoringStatus: string;
    walletConfigured: boolean;
    readyForSandboxTest: boolean;
  }>;
  currencyAudit: {
    checkedLive: boolean;
    httpStatus: number;
    error: string | null;
    items: Array<{
      asset: AuthorizedMoonPayAsset;
      network: AuthorizedMoonPayNetwork;
      code: string;
      currencyCode: string;
      listed: boolean;
      isSuspended: boolean;
      supportsTestMode: boolean;
      supportsLiveMode: boolean;
      minBuyAmount: number | null;
      maxBuyAmount: number | null;
    }>;
  };
  webhookInfo: {
    endpointPath: string;
    suggestedUrl: string | null;
    signatureHeader: string;
    antiReplayWindowSec: number;
    events: string[];
    secretConfigured: boolean;
  };
  hmacSelfTest: MoonPayHmacSelfTestResult;
  operationalSections: {
    bitgoDerivation: {
      state: 'ready' | 'conflict' | 'not_configured';
      labelPt: string;
      sameWalletAsMonitoring: boolean;
      erc20AliasUsed: string | null;
      splAliasUsed: string | null;
      conflicts: string[];
      detail: string;
    };
    depositMonitoring: {
      state: 'active' | 'awaiting_webhook' | 'manual_verification' | 'not_configured';
      labelPt: string;
      webhookSecretConfigured: boolean;
      erc20IndependentOfUsdt: true;
      erc20Mode: 'custody_webhook' | 'manual_verification';
      splMode: 'custody_webhook' | 'manual_verification';
      detail: string;
    };
    usdcErc20Wallet: {
      state: 'ready' | 'manual_verification' | 'mismatch' | 'not_configured';
      labelPt: string;
      tokenCoin: string;
      tokenEnabled: boolean;
      walletConfigured: boolean;
      maskedAddress: string | null;
      custodyOwnershipStatus: 'verified_custody' | 'mismatch' | 'external_unverified' | 'not_configured';
      custodyOwnershipDetail: string;
      monitorMode: 'custody_webhook' | 'manual_verification';
      canAutoActivate: boolean;
      blockers: string[];
    };
    usdcSplWallet: {
      state: 'ready' | 'awaiting_provider' | 'mismatch' | 'not_configured';
      labelPt: string;
      tokenCoin: string;
      tokenEnabled: boolean;
      walletConfigured: boolean;
      maskedAddress: string | null;
      custodyOwnershipStatus: 'verified_custody' | 'mismatch' | 'external_unverified' | 'not_configured';
      custodyOwnershipDetail: string;
      aliasConsistent: boolean;
      blockers: string[];
    };
    moonpayWebhooks: {
      state: 'ready' | 'missing_secret';
      labelPt: string;
      endpointPath: string;
      signatureHeader: string;
      antiReplayWindowSec: number;
      hmacSelfTestPassed: boolean;
      detail: string;
    };
    reconciliation: {
      state: 'ready' | 'incomplete';
      labelPt: string;
      endpointPath: string;
      firebaseAdminConfigured: boolean;
      moonpayApiConfigured: boolean;
      duplicateTxidLockActive: true;
      onchainProofRequired: true;
      detail: string;
    };
  };
  missingRequirements: string[];
  nextActions: string[];
}

function maskAddressSafe(addr: string): string | null {
  const trimmed = addr.trim();
  if (!trimmed || trimmed.length < 12) return null;
  return `${trimmed.slice(0, 6)}...${trimmed.slice(-4)}`;
}

function runEphemeralHmacSelfTest(): MoonPayHmacSelfTestResult {
  const nowSec = Math.floor(Date.now() / 1000);
  const ephemeralCfg: MoonPayEnvConfig = {
    environment: 'SANDBOX',
    isProduction: false,
    apiKey: 'pk_test_selftest_ephemeral',
    secretKey: 'sk_test_selftest_ephemeral',
    webhookKey: 'wk_test_selftest_ephemeral',
    widgetBaseUrl: 'https://buy-sandbox.moonpay.com',
  };
  const built = buildSignedMoonPayWidgetUrl({
    config: ephemeralCfg,
    currencyCode: 'usdc',
    baseCurrencyCode: 'EUR',
    baseCurrencyAmount: 50,
    walletAddress: '0x0000000000000000000000000000000000000001',
    externalCustomerId: 'selftest_uid',
    externalTransactionId: 'selftest_tx',
  });
  const unsigned = built.url.split('&signature=')[0];
  const urlVerify = verifyMoonPaySignUrlRequest({
    rawUrl: unsigned,
    config: ephemeralCfg,
    callerUid: 'selftest_uid',
  });
  const rawBody = JSON.stringify({ type: 'transaction_updated', data: { id: 'selftest_ord' } });
  const sigHex = crypto
    .createHmac('sha256', ephemeralCfg.webhookKey)
    .update(`${nowSec}.${rawBody}`, 'utf8')
    .digest('hex');
  const webhookOk = verifyMoonPayWebhookSignature({
    signatureHeader: `t=${nowSec},s=${sigHex}`,
    rawBody,
    webhookKey: ephemeralCfg.webhookKey,
    nowSec,
  }).ok;
  const oldTs = nowSec - (MOONPAY_DEFAULT_WEBHOOK_MAX_SKEW_SEC + 60);
  const oldSigHex = crypto
    .createHmac('sha256', ephemeralCfg.webhookKey)
    .update(`${oldTs}.${rawBody}`, 'utf8')
    .digest('hex');
  const replayRejected = !verifyMoonPayWebhookSignature({
    signatureHeader: `t=${oldTs},s=${oldSigHex}`,
    rawBody,
    webhookKey: ephemeralCfg.webhookKey,
    nowSec,
  }).ok;

  return {
    urlSigningOk: Boolean(urlVerify.ok && urlVerify.signature === built.signature),
    webhookSignatureOk: webhookOk,
    webhookReplayRejectedOk: replayRejected,
    testedAt: new Date().toISOString(),
  };
}

/**
 * Generates a sanitized Master Admin diagnostic report for MoonPay Sandbox readiness.
 * Never exposes secret values, never invents credentials/wallets, and never declares
 * a real Sandbox payment confirmed without a real provider transaction.
 */
export function buildMoonPayAdminDiagnostics(params: {
  env: Record<string, string | undefined>;
  walletsDoc?: Record<string, any>;
  currenciesRes: {
    ok: boolean;
    status: number;
    data?: MoonPayCurrencyDescriptor[];
    error?: string;
  };
  appUrl?: string;
  operationalSectionsOverride?: MoonPayAdminDiagnosticsReport['operationalSections'];
}): MoonPayAdminDiagnosticsReport {
  const { env, walletsDoc, currenciesRes } = params;
  const generatedAt = new Date().toISOString();
  const envResolved = resolveMoonPayRuntimeEnv(env);
  const rawEnv = cleanEnvValue(env.MOONPAY_ENV || env.VITE_MOONPAY_ENV).toUpperCase();
  const isProduction = envResolved.isProduction;
  const environment: 'SANDBOX' | 'PRODUCTION' = envResolved.environment;
  const cfgValidation = validateMoonPayConfig(env);

  const apiKeyRaw = cleanEnvValue(env.VITE_MOONPAY_API_KEY);
  const secretKeyRaw = cleanEnvValue(env.MOONPAY_SECRET_KEY);
  const webhookKeyRaw = cleanEnvValue(env.MOONPAY_WEBHOOK_KEY);
  const firebaseSaRaw = String(env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  const envWallets = extractAuthorizedMoonPayWallets(undefined, env);
  const combinedWallets = extractAuthorizedMoonPayWallets(walletsDoc, env);

  const apiKeyValid =
    Boolean(apiKeyRaw) &&
    (isProduction ? apiKeyRaw.startsWith('pk_live_') : apiKeyRaw.startsWith('pk_test_'));
  const secretKeyValid =
    Boolean(secretKeyRaw) &&
    (isProduction ? secretKeyRaw.startsWith('sk_live_') : secretKeyRaw.startsWith('sk_test_'));
  const webhookKeyValid = Boolean(webhookKeyRaw);

  let firebaseSaValid = false;
  if (firebaseSaRaw) {
    try {
      const parsed = JSON.parse(firebaseSaRaw);
      firebaseSaValid = Boolean(parsed?.project_id && parsed?.client_email && parsed?.private_key);
    } catch {
      firebaseSaValid = false;
    }
  }

  const envChecklist: MoonPayEnvChecklistItem[] = [
    {
      name: 'MOONPAY_ENV / VITE_MOONPAY_ENV',
      scope: 'client_and_server',
      required: true,
      configured: Boolean(rawEnv),
      validFormat: envResolved.ok,
      whereToConfigure: 'Secrets do servidor (MOONPAY_ENV) e variáveis de build (VITE_MOONPAY_ENV) na Vercel',
      purpose: 'Define o ambiente ativo (SANDBOX ou PRODUCTION) sem misturar credenciais.',
      ...(!envResolved.ok
        ? { issue: envResolved.error }
        : isProduction
          ? { issue: 'Ambiente está definido como PRODUCTION. Exige chaves pk_live_/sk_live_ e aprovação comercial MoonPay.' }
          : !rawEnv
            ? { issue: 'Não definido explicitamente (assume SANDBOX por padrão).' }
            : {}),
    },
    {
      name: 'VITE_MOONPAY_API_KEY',
      scope: 'client_and_server',
      required: true,
      configured: Boolean(apiKeyRaw),
      validFormat: apiKeyValid,
      whereToConfigure: 'Secrets / variáveis de ambiente (prefixo pk_test_... em Sandbox)',
      purpose: 'Chave pública usada no checkout MoonPay e nas consultas oficiais /v3/currencies e /buy_quote.',
      ...(apiKeyRaw && !apiKeyValid
        ? { issue: `Prefixo incompatível com ${environment} (esperado ${isProduction ? 'pk_live_' : 'pk_test_'}).` }
        : !apiKeyRaw
        ? { issue: 'Em falta.' }
        : {}),
    },
    {
      name: 'MOONPAY_SECRET_KEY',
      scope: 'server_only',
      required: true,
      configured: Boolean(secretKeyRaw),
      validFormat: secretKeyValid,
      whereToConfigure: 'Apenas Secrets do servidor (NUNCA prefixo VITE_)',
      purpose: 'Assina URLs do widget (HMAC-SHA256 Base64) e autentica consultas GET /v1/transactions na MoonPay.',
      ...(secretKeyRaw && !secretKeyValid
        ? { issue: `Prefixo incompatível com ${environment} (esperado ${isProduction ? 'sk_live_' : 'sk_test_'}).` }
        : !secretKeyRaw
        ? { issue: 'Em falta.' }
        : {}),
    },
    {
      name: 'MOONPAY_WEBHOOK_KEY',
      scope: 'server_only',
      required: true,
      configured: Boolean(webhookKeyRaw),
      validFormat: webhookKeyValid,
      whereToConfigure: 'Apenas Secrets do servidor (obtida no painel MoonPay → Developers → Webhooks)',
      purpose: 'Valida o cabeçalho Moonpay-Signature-V2 (HMAC-SHA256 + janela anti-replay de 300s).',
      ...(!webhookKeyRaw ? { issue: 'Em falta.' } : {}),
    },
    {
      name: 'MOONPAY_WALLET_USDC_ETH',
      scope: 'server_only',
      required: true,
      configured: Boolean(combinedWallets.ethereum),
      validFormat: Boolean(combinedWallets.ethereum && EVM_ADDRESS_RE.test(combinedWallets.ethereum)),
      whereToConfigure: 'Secrets do servidor ou platformSettings/wallets (erc20Address)',
      purpose: 'Carteira de custódia Ethereum (ERC20) de destino para compras USDC (usdc) no Sandbox.',
      ...(cleanEnvValue(env.MOONPAY_WALLET_USDC_ETH) && !EVM_ADDRESS_RE.test(cleanEnvValue(env.MOONPAY_WALLET_USDC_ETH))
        ? { issue: 'Endereço inválido (esperado 0x + 40 caracteres hexadecimais).' }
        : !combinedWallets.ethereum
        ? { issue: 'Em falta.' }
        : {}),
    },
    {
      name: 'MOONPAY_WALLET_USDC_SOL',
      scope: 'server_only',
      required: true,
      configured: Boolean(combinedWallets.solana),
      validFormat: Boolean(combinedWallets.solana && SOLANA_ADDRESS_RE.test(combinedWallets.solana)),
      whereToConfigure: 'Secrets do servidor ou platformSettings/wallets (solanaAddress)',
      purpose: 'Carteira de custódia Solana (SPL) de destino para compras USDC (usdc_sol) no Sandbox.',
      ...(cleanEnvValue(env.MOONPAY_WALLET_USDC_SOL) && !SOLANA_ADDRESS_RE.test(cleanEnvValue(env.MOONPAY_WALLET_USDC_SOL))
        ? { issue: 'Endereço Solana Base58 inválido.' }
        : !combinedWallets.solana
        ? { issue: 'Em falta.' }
        : {}),
    },
    {
      name: 'FIREBASE_SERVICE_ACCOUNT_JSON',
      scope: 'server_only',
      required: true,
      configured: Boolean(firebaseSaRaw),
      validFormat: firebaseSaValid,
      whereToConfigure: 'Apenas Secrets do servidor (JSON de conta de serviço Firebase Admin)',
      purpose: 'Necessário para webhooks, confirmação e reconciliação gravarem transações, ledger e saldos atomicamente.',
      ...(firebaseSaRaw && !firebaseSaValid
        ? { issue: 'JSON inválido ou incompleto (project_id/client_email/private_key).' }
        : !firebaseSaRaw
        ? { issue: 'Em falta.' }
        : {}),
    },
    {
      name: 'BITGO_ACCESS_TOKEN',
      scope: 'server_only',
      required: false,
      configured: Boolean(cleanEnvValue(env.BITGO_ACCESS_TOKEN)),
      validFormat: Boolean(cleanEnvValue(env.BITGO_ACCESS_TOKEN)),
      whereToConfigure: 'Apenas Secrets do servidor (opcional se usar carteiras externas validadas)',
      purpose: 'Permite à BitGo derivar e monitorizar endereços nativos/SPL/ERC20 na custódia interna.',
    },
    {
      name: 'BITGO_WALLET_ID_ETH_ERC20',
      scope: 'server_only',
      required: false,
      configured: Boolean(cleanEnvValue(env.BITGO_WALLET_ID_ETH_ERC20) || cleanEnvValue(env.BITGO_WALLET_ID_USDC_ERC20)),
      validFormat: Boolean(cleanEnvValue(env.BITGO_WALLET_ID_ETH_ERC20) || cleanEnvValue(env.BITGO_WALLET_ID_USDC_ERC20)),
      whereToConfigure: 'Apenas Secrets do servidor',
      purpose: 'ID da carteira BitGo parent (hteth/eth) para derivação de endereços USDC ERC20.',
    },
    {
      name: 'BITGO_WALLET_ID_USDT_SPL',
      scope: 'server_only',
      required: false,
      configured: Boolean(cleanEnvValue(env.BITGO_WALLET_ID_USDT_SPL) || cleanEnvValue(env.BITGO_WALLET_ID_SOL_SPL) || cleanEnvValue(env.BITGO_WALLET_ID_USDC_SPL)),
      validFormat: Boolean(cleanEnvValue(env.BITGO_WALLET_ID_USDT_SPL) || cleanEnvValue(env.BITGO_WALLET_ID_SOL_SPL) || cleanEnvValue(env.BITGO_WALLET_ID_USDC_SPL)),
      whereToConfigure: 'Apenas Secrets do servidor (nota: adapter usa BITGO_WALLET_ID_USDC_SPL / BITGO_WALLET_ID_SOL_SPL; painel Solana usa BITGO_WALLET_ID_USDT_SPL)',
      purpose: 'ID da carteira BitGo parent (tsol/sol) para derivação e monitorização de USDC SPL.',
    },
  ];

  const walletSpecs: Array<{
    network: AuthorizedMoonPayNetwork;
    envVarName: string;
    sandboxSupportedAssets: string[];
    custodyNote: string;
  }> = [
    {
      network: 'ethereum',
      envVarName: 'MOONPAY_WALLET_USDC_ETH',
      sandboxSupportedAssets: ['USDC (usdc)'],
      custodyNote: 'Mapeada na matriz BitGo (hteth:tusdc / erc20:usdc); rede usdc_erc20 em manual_verification por padrão.',
    },
    {
      network: 'solana',
      envVarName: 'MOONPAY_WALLET_USDC_SOL',
      sandboxSupportedAssets: ['USDC (usdc_sol)'],
      custodyNote: 'Mapeada na matriz BitGo (tsol:usdc / sol:usdc) e monitorizada no módulo Solana com Base58 case-sensitive.',
    },
    {
      network: 'polygon',
      envVarName: 'MOONPAY_WALLET_USDT_POLYGON',
      sandboxSupportedAssets: [],
      custodyNote: 'usdt_polygon e usdc_polygon não são suportados no Sandbox da MoonPay (supportsTestMode: false).',
    },
    {
      network: 'bsc',
      envVarName: 'MOONPAY_WALLET_USDT_BSC',
      sandboxSupportedAssets: [],
      custodyNote: 'usdt_bsc não é suportado no Sandbox da MoonPay; usdc_bsc não existe no catálogo oficial.',
    },
    {
      network: 'tron',
      envVarName: 'MOONPAY_WALLET_USDT_TRX',
      sandboxSupportedAssets: [],
      custodyNote: 'usdt_trx não é suportado no Sandbox da MoonPay (supportsTestMode: false).',
    },
  ];

  const wallets: MoonPayWalletDiagnosticItem[] = walletSpecs.map((spec) => {
    const combinedAddr = combinedWallets[spec.network];
    const fromEnv = Boolean(envWallets[spec.network]);
    const source: 'env' | 'firestore' | 'none' = fromEnv ? 'env' : combinedAddr ? 'firestore' : 'none';
    const validFormat = Boolean(
      combinedAddr &&
        (spec.network === 'tron'
          ? TRON_ADDRESS_RE.test(combinedAddr)
          : spec.network === 'solana'
          ? SOLANA_ADDRESS_RE.test(combinedAddr)
          : EVM_ADDRESS_RE.test(combinedAddr)),
    );
    return {
      network: spec.network,
      code: MOONPAY_NETWORK_DISPLAY_CODE[spec.network],
      label: MOONPAY_NETWORK_LABEL[spec.network],
      envVarName: spec.envVarName,
      configured: Boolean(combinedAddr),
      validFormat,
      maskedAddress: maskAddressSafe(combinedAddr),
      source,
      sandboxSupportedAssets: spec.sandboxSupportedAssets,
      custodyNote: spec.custodyNote,
    };
  });

  const auditPairs: Array<{ asset: AuthorizedMoonPayAsset; network: AuthorizedMoonPayNetwork; code: string }> = [
    { asset: 'USDC', network: 'ethereum', code: 'ERC20' },
    { asset: 'USDC', network: 'solana', code: 'SPL' },
    { asset: 'USDT', network: 'polygon', code: 'POLYGON' },
    { asset: 'USDT', network: 'bsc', code: 'BEP20' },
    { asset: 'USDT', network: 'tron', code: 'TRC20' },
    { asset: 'USDT', network: 'ethereum', code: 'ERC20' },
    { asset: 'USDT', network: 'solana', code: 'SPL' },
    { asset: 'USDC', network: 'polygon', code: 'POLYGON' },
  ];

  const currencyItems = auditPairs
    .map((p) => {
      const currencyCode = resolveMoonPayCurrencyCode(p.asset, p.network);
      if (!currencyCode) return null;
      const desc = currenciesRes.ok ? currenciesRes.data?.find((c) => c.code === currencyCode) : undefined;
      return {
        asset: p.asset,
        network: p.network,
        code: p.code,
        currencyCode,
        listed: Boolean(desc),
        isSuspended: Boolean(desc?.isSuspended),
        supportsTestMode: Boolean(desc?.supportsTestMode),
        supportsLiveMode: Boolean(desc?.supportsLiveMode),
        minBuyAmount: typeof desc?.minBuyAmount === 'number' ? desc.minBuyAmount : null,
        maxBuyAmount: typeof desc?.maxBuyAmount === 'number' ? desc.maxBuyAmount : null,
      };
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item));

  const custodyCompatibility = [
    {
      asset: 'USDC' as const,
      network: 'ethereum' as const,
      code: 'ERC20',
      moonpayCode: 'usdc',
      sandboxEnabledByMoonPay: Boolean(currencyItems.find((c) => c.currencyCode === 'usdc')?.supportsTestMode && !currencyItems.find((c) => c.currencyCode === 'usdc')?.isSuspended),
      liveEnabledByMoonPay: Boolean(currencyItems.find((c) => c.currencyCode === 'usdc')?.supportsLiveMode && !currencyItems.find((c) => c.currencyCode === 'usdc')?.isSuspended),
      custodyMatrixMapped: true,
      bitgoAddressGenerationSupported: true,
      bitgoMonitoringStatus: 'Matriz interna mapeada (hteth:tusdc / erc20:usdc), mas painel BitGo ERC20 prioriza USDT e usdc_erc20 inicia em manual_verification.',
      walletConfigured: Boolean(combinedWallets.ethereum),
      readyForSandboxTest: Boolean(
        currenciesRes.ok &&
          currencyItems.find((c) => c.currencyCode === 'usdc')?.supportsTestMode &&
          !currencyItems.find((c) => c.currencyCode === 'usdc')?.isSuspended &&
          combinedWallets.ethereum,
      ),
    },
    {
      asset: 'USDC' as const,
      network: 'solana' as const,
      code: 'SPL',
      moonpayCode: 'usdc_sol',
      sandboxEnabledByMoonPay: Boolean(currencyItems.find((c) => c.currencyCode === 'usdc_sol')?.supportsTestMode && !currencyItems.find((c) => c.currencyCode === 'usdc_sol')?.isSuspended),
      liveEnabledByMoonPay: Boolean(currencyItems.find((c) => c.currencyCode === 'usdc_sol')?.supportsLiveMode && !currencyItems.find((c) => c.currencyCode === 'usdc_sol')?.isSuspended),
      custodyMatrixMapped: true,
      bitgoAddressGenerationSupported: true,
      bitgoMonitoringStatus: 'Mapeada (tsol:usdc / sol:usdc) e avaliada em bitgoSolana.ts com validação Base58 case-sensitive.',
      walletConfigured: Boolean(combinedWallets.solana),
      readyForSandboxTest: Boolean(
        currenciesRes.ok &&
          currencyItems.find((c) => c.currencyCode === 'usdc_sol')?.supportsTestMode &&
          !currencyItems.find((c) => c.currencyCode === 'usdc_sol')?.isSuspended &&
          combinedWallets.solana,
      ),
    },
  ];

  const missingRequirements: string[] = [];
  if (!envResolved.ok) {
    missingRequirements.push(envResolved.error || 'Conflito entre MOONPAY_ENV e VITE_MOONPAY_ENV.');
  }
  if (isProduction) {
    missingRequirements.push('Modo PRODUCTION ativo — confirmar aprovação comercial MoonPay, chaves pk_live_/sk_live_, webhook LIVE e carteiras Mainnet antes de aceitar pagamentos reais.');
  }
  if (!cfgValidation.ok) {
    missingRequirements.push(cfgValidation.error || 'Credenciais principais da MoonPay inválidas ou ausentes.');
  }
  if (!webhookKeyValid) {
    missingRequirements.push('MOONPAY_WEBHOOK_KEY ausente no servidor (obrigatória para validar webhooks Moonpay-Signature-V2).');
  }
  if (!firebaseSaValid) {
    missingRequirements.push('FIREBASE_SERVICE_ACCOUNT_JSON ausente ou inválido no servidor (obrigatório para liquidação atómica e ledger).');
  }
  if (!combinedWallets.ethereum) {
    missingRequirements.push('Carteira USDC ERC20 ausente (configurar MOONPAY_WALLET_USDC_ETH ou platformSettings/wallets.erc20Address).');
  }
  if (!combinedWallets.solana) {
    missingRequirements.push('Carteira USDC SPL ausente (configurar MOONPAY_WALLET_USDC_SOL ou platformSettings/wallets.solanaAddress).');
  }
  if (!currenciesRes.ok) {
    missingRequirements.push(`Falha ao consultar API pública /v3/currencies da MoonPay (HTTP ${currenciesRes.status}).`);
  }

  const cleanAppUrl = cleanEnvValue(params.appUrl || env.APP_URL).replace(/\/+$/, '');
  const suggestedUrl =
    cleanAppUrl && /^https:\/\//i.test(cleanAppUrl) ? `${cleanAppUrl}/api/webhooks/moonpay` : null;

  const operationalReady = Boolean(
    !isProduction &&
      cfgValidation.ok &&
      webhookKeyValid &&
      firebaseSaValid &&
      currenciesRes.ok &&
      (combinedWallets.ethereum || combinedWallets.solana),
  );

  const statusLabelPt: MoonPayAdminDiagnosticsReport['statusLabelPt'] = isProduction
    ? 'Atenção: modo Produção ativo'
    : !currenciesRes.ok
    ? 'API MoonPay indisponível'
    : operationalReady
    ? 'Pronto para teste real em Sandbox'
    : 'Configuração incompleta';

  const nextActions: string[] = [];
  if (!apiKeyValid || !secretKeyValid || !webhookKeyValid) {
    nextActions.push('Obter pk_test_..., sk_test_... e wk_test_... no painel MoonPay Sandbox e configurá-las nos Secrets do servidor.');
  }
  if (!firebaseSaValid) {
    nextActions.push('Configurar FIREBASE_SERVICE_ACCOUNT_JSON nos Secrets do servidor para habilitar webhooks e reconciliação atómica.');
  }
  if (!combinedWallets.ethereum || !combinedWallets.solana) {
    nextActions.push('Configurar MOONPAY_WALLET_USDC_ETH (0x...) e MOONPAY_WALLET_USDC_SOL (Base58) com carteiras reais de teste/custódia.');
  }
  if (suggestedUrl) {
    nextActions.push(`Registar o webhook ${suggestedUrl} no painel MoonPay Sandbox para transaction_created, transaction_updated e transaction_failed.`);
  } else {
    nextActions.push('Registar https://<seu-dominio>/api/webhooks/moonpay no painel MoonPay Sandbox para transaction_created, transaction_updated e transaction_failed.');
  }
  nextActions.push('Executar uma ordem real de teste no Sandbox (USDC ERC20 ou USDC SPL) e confirmar entrega on-chain (cryptoTransactionId) + entrada única no ledger.');

  const hmacSelfTest = runEphemeralHmacSelfTest();
  const bitgoTokenSet = Boolean(cleanEnvValue(env.BITGO_ACCESS_TOKEN));
  const bitgoWebhookSet = Boolean(cleanEnvValue(env.BITGO_WEBHOOK_SECRET));
  const defaultOperationalSections: MoonPayAdminDiagnosticsReport['operationalSections'] = {
    bitgoDerivation: {
      state: bitgoTokenSet ? 'ready' : 'not_configured',
      labelPt: bitgoTokenSet ? 'BitGo configurado' : 'Não configurado',
      sameWalletAsMonitoring: true,
      erc20AliasUsed: cleanEnvValue(env.BITGO_WALLET_ID_USDC_ERC20)
        ? 'BITGO_WALLET_ID_USDC_ERC20'
        : cleanEnvValue(env.BITGO_WALLET_ID_ETH_ERC20)
        ? 'BITGO_WALLET_ID_ETH_ERC20'
        : cleanEnvValue(env.BITGO_WALLET_ID_USDT_ERC20)
        ? 'BITGO_WALLET_ID_USDT_ERC20'
        : null,
      splAliasUsed: cleanEnvValue(env.BITGO_WALLET_ID_USDC_SPL)
        ? 'BITGO_WALLET_ID_USDC_SPL'
        : cleanEnvValue(env.BITGO_WALLET_ID_USDT_SPL)
        ? 'BITGO_WALLET_ID_USDT_SPL'
        : cleanEnvValue(env.BITGO_WALLET_ID_SOL_SPL)
        ? 'BITGO_WALLET_ID_SOL_SPL'
        : null,
      conflicts: [],
      detail: bitgoTokenSet
        ? 'Derivação e monitorização partilham o mesmo resolvedor unificado de carteiras.'
        : 'BITGO_ACCESS_TOKEN ausente no servidor; derivação BitGo ainda não validada.',
    },
    depositMonitoring: {
      state: !bitgoTokenSet ? 'not_configured' : bitgoWebhookSet ? 'active' : 'manual_verification',
      labelPt: !bitgoTokenSet ? 'Não configurado' : bitgoWebhookSet ? 'Webhook configurado' : 'Verificação manual',
      webhookSecretConfigured: bitgoWebhookSet,
      erc20IndependentOfUsdt: true,
      erc20Mode: 'manual_verification',
      splMode: bitgoWebhookSet ? 'custody_webhook' : 'manual_verification',
      detail: bitgoWebhookSet
        ? 'Segredo de webhook BitGo presente. Monitorização USDC ERC20 independente de USDT.'
        : 'BITGO_WEBHOOK_SECRET ausente; USDC ERC20 permanece em manual_verification.',
    },
    usdcErc20Wallet: {
      state: !combinedWallets.ethereum ? 'not_configured' : 'manual_verification',
      labelPt: !combinedWallets.ethereum ? 'Não configurada' : 'Verificação manual',
      tokenCoin: isProduction ? 'erc20:usdc' : 'hteth:tusdc',
      tokenEnabled: false,
      walletConfigured: Boolean(combinedWallets.ethereum),
      maskedAddress: maskAddressSafe(combinedWallets.ethereum),
      custodyOwnershipStatus: combinedWallets.ethereum ? 'external_unverified' : 'not_configured',
      custodyOwnershipDetail: combinedWallets.ethereum
        ? 'Endereço configurado; aguarda consulta BitGo no servidor para confirmar propriedade na custódia interna.'
        : 'Configure MOONPAY_WALLET_USDC_ETH ou platformSettings/wallets.erc20Address.',
      monitorMode: 'manual_verification',
      canAutoActivate: false,
      blockers: [
        ...(!combinedWallets.ethereum ? ['Carteira USDC ERC20 ausente.'] : []),
        ...(!bitgoTokenSet ? ['BITGO_ACCESS_TOKEN ausente.'] : []),
        ...(!bitgoWebhookSet ? ['BITGO_WEBHOOK_SECRET ausente.'] : []),
      ],
    },
    usdcSplWallet: {
      state: !combinedWallets.solana ? 'not_configured' : 'awaiting_provider',
      labelPt: !combinedWallets.solana ? 'Não configurada' : 'Aguarda validação BitGo',
      tokenCoin: isProduction ? 'sol:usdc' : 'tsol:usdc',
      tokenEnabled: false,
      walletConfigured: Boolean(combinedWallets.solana),
      maskedAddress: maskAddressSafe(combinedWallets.solana),
      custodyOwnershipStatus: combinedWallets.solana ? 'external_unverified' : 'not_configured',
      custodyOwnershipDetail: combinedWallets.solana
        ? 'Endereço Solana Base58 configurado; aguarda consulta BitGo no servidor para confirmar propriedade na custódia interna.'
        : 'Configure MOONPAY_WALLET_USDC_SOL ou platformSettings/wallets.solanaAddress.',
      aliasConsistent: true,
      blockers: [
        ...(!combinedWallets.solana ? ['Carteira USDC SPL ausente.'] : []),
        ...(!bitgoTokenSet ? ['BITGO_ACCESS_TOKEN ausente.'] : []),
      ],
    },
    moonpayWebhooks: {
      state: webhookKeyValid ? 'ready' : 'missing_secret',
      labelPt: webhookKeyValid ? 'Pronto (chave presente)' : 'Chave em falta',
      endpointPath: '/api/webhooks/moonpay',
      signatureHeader: 'Moonpay-Signature-V2',
      antiReplayWindowSec: MOONPAY_DEFAULT_WEBHOOK_MAX_SKEW_SEC,
      hmacSelfTestPassed:
        hmacSelfTest.urlSigningOk && hmacSelfTest.webhookSignatureOk && hmacSelfTest.webhookReplayRejectedOk,
      detail: webhookKeyValid
        ? 'MOONPAY_WEBHOOK_KEY configurada com validação HMAC-SHA256 e anti-replay 300s.'
        : 'Configure MOONPAY_WEBHOOK_KEY nos Secrets do servidor.',
    },
    reconciliation: {
      state: firebaseSaValid && cfgValidation.ok ? 'ready' : 'incomplete',
      labelPt: firebaseSaValid && cfgValidation.ok ? 'Pronta para execução' : 'Incompleta',
      endpointPath: '/api/moonpay/reconcile',
      firebaseAdminConfigured: firebaseSaValid,
      moonpayApiConfigured: cfgValidation.ok,
      duplicateTxidLockActive: true,
      onchainProofRequired: true,
      detail:
        firebaseSaValid && cfgValidation.ok
          ? 'Reconciliação exige prova on-chain (cryptoTransactionId), trava moonpayTxidLocks e ledger atómico.'
          : 'Requer FIREBASE_SERVICE_ACCOUNT_JSON e credenciais MoonPay válidas no servidor.',
    },
  };

  return {
    ok: true,
    generatedAt,
    environment,
    productionBlockedWarning: isProduction,
    operationalReady,
    statusLabelPt,
    realSandboxTestConfirmed: false,
    realSandboxTestNote:
      'A integração só deve ser declarada operacional após uma ordem real concluída no MoonPay Sandbox com confirmação on-chain (cryptoTransactionId) e registo atómico no ledger.',
    configValidation: {
      ok: cfgValidation.ok,
      code: cfgValidation.code,
      error: cfgValidation.error,
    },
    envChecklist,
    wallets,
    custodyCompatibility,
    currencyAudit: {
      checkedLive: currenciesRes.ok,
      httpStatus: currenciesRes.status,
      error: currenciesRes.ok ? null : currenciesRes.error || 'Erro ao consultar /v3/currencies.',
      items: currencyItems,
    },
    webhookInfo: {
      endpointPath: '/api/webhooks/moonpay',
      suggestedUrl,
      signatureHeader: 'Moonpay-Signature-V2',
      antiReplayWindowSec: MOONPAY_DEFAULT_WEBHOOK_MAX_SKEW_SEC,
      events: ['transaction_created', 'transaction_updated', 'transaction_failed'],
      secretConfigured: webhookKeyValid,
    },
    hmacSelfTest,
    operationalSections: params.operationalSectionsOverride || defaultOperationalSections,
    missingRequirements,
    nextActions,
  };
}
