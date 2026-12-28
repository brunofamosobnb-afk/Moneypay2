import { CustodyEnvironment } from './types.js';
import { markAndCheckWebhookReplay } from './security.js';
import {
  evaluateUsdcErc20ActivationGate,
  resolveUnifiedBitgoWalletId,
  type UsdcErc20ActivationGateResult,
} from './walletResolver.js';

const BITGO_TEST_BASE_V2 = 'https://app.bitgo-test.com/api/v2';
const BITGO_PROD_BASE_V2 = 'https://app.bitgo.com/api/v2';
const BITGO_TEST_ORIGIN = 'https://app.bitgo-test.com';
const BITGO_PROD_ORIGIN = 'https://app.bitgo.com';
const FETCH_TIMEOUT_MS = 10_000;
const TRON_ADDRESS_RE = /^T[1-9A-HJ-NP-Za-km-z]{33}$/;
const EVM_ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;
const SOLANA_BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

function extractUniqueValidAddresses(
  rootAddr: string | null | undefined,
  addressesPayload: { addresses?: Array<{ address?: string }> } | null | undefined,
  regex: RegExp,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (raw: unknown) => {
    const val = String(raw || '').trim();
    if (!val || !regex.test(val)) return;
    if (seen.has(val)) return;
    seen.add(val);
    out.push(val);
  };
  push(rootAddr);
  if (Array.isArray(addressesPayload?.addresses)) {
    for (const entry of addressesPayload!.addresses!) {
      push(entry?.address);
    }
  }
  return out;
}

export interface BitgoEnvCheckItem {
  name: string;
  required: boolean;
  configured: boolean;
  purpose: string;
}

export interface BitgoNetworkCheckItem {
  networkCode: 'BEP20' | 'TRC20' | 'BTC' | 'ERC20' | 'SPL' | 'XRP';
  networkName: string;
  priority: number | null;
  nativeCoin: string;
  nativeSupported: boolean;
  nativeHttpStatus: number;
  priorityAssetLabel: string;
  priorityTokenCoin: string | null;
  priorityTokenSupported: boolean | null;
  priorityTokenHttpStatus: number | null;
  walletsCount: number;
  walletIds: string[];
  status: 'ready' | 'supported_no_wallet' | 'pending_wallet_init' | 'token_unsupported' | 'error';
  statusLabel: string;
  detail: string;
}

export interface BitgoPriorityTrc20Status {
  asset: 'USDT TRC20';
  networkCode: 'TRC20';
  bitgoCoin: string;
  bitgoTokenCoin: string;
  walletCreated: boolean;
  walletSource: 'env_pair' | 'auto_discovered' | 'none';
  walletId: string | null;
  walletLabel: string | null;
  receiveAddress: string | null;
  receiveAddressValid: boolean;
  tokenEnabled: boolean;
  balanceString: string | null;
  confirmedBalanceString: string | null;
  spendableBalanceString: string | null;
  pendingChainInitialization: boolean;
  newAddressStatus: string;
  depositsStatus: 'ready' | 'awaiting_webhook_secret' | 'pending_wallet';
  depositsLabel: string;
  withdrawalsStatus: 'blocked_no_spend_scope' | 'ready_pending_policy';
  withdrawalsLabel: string;
  envVarName: 'BITGO_WALLET_ID_USDT_TRC20';
  envVarConfigured: boolean;
  energyBandwidthNote: string;
}

export interface BitgoPriorityBep20Status {
  asset: 'USDT BEP20';
  networkCode: 'BEP20';
  bitgoNativeCoin: string;
  bitgoTokenCoin: string;
  supportedInCurrentEnv: boolean;
  httpStatus: number | null;
  statusLabel: string;
  testnetAlternativeTokens: string[];
  mainnetCoinRecognized: boolean;
  officialMainnetContract: string;
  alternativeCustodyProvider: string;
  depositsStatus: 'disabled_unsupported';
  depositsLabel: string;
  withdrawalsStatus: 'disabled_unsupported';
  withdrawalsLabel: string;
  detail: string;
}

export interface BitgoWithdrawalAuthSummary {
  currentScopes: string[];
  hasSpendPermission: boolean;
  minimalRequiredPermissions: string[];
  safeAuthorizationSteps: string[];
  statusLabel: string;
}

export interface BitgoPrimaryIntegrationReport {
  ok: boolean;
  provider: 'BitGo';
  environment: CustodyEnvironment;
  environmentLabel: 'Testnet (Sandbox)' | 'Production';
  apiBaseUrl: string;
  envMismatch: boolean;
  overallState: 'connected' | 'pending_integration' | 'not_configured' | 'error';
  overallLabel: string;
  canActivateService: boolean;
  activationBlockers: string[];
  deployPendingSteps: string[];
  requiresClientId: false;
  secretEnvVarName: 'BITGO_WEBHOOK_SECRET';
  webhookPath: '/api/custody/webhooks/bitgo';
  policyWebhookPath: '/api/custody/webhooks/bitgo-policy';
  auth: {
    authenticated: boolean;
    httpStatus: number;
    scopes: string[];
    hasSpendPermission: boolean;
    expiresAt: string | null;
    error?: string;
  };
  enterprise: {
    configured: boolean;
    accessible: boolean;
    idMatches: boolean;
    idMasked: string | null;
    name: string | null;
    kycState: string | null;
    accountType: string | null;
    httpStatus: number;
    error?: string;
  };
  apiReachable: boolean;
  wallets: {
    queried: boolean;
    total: number;
    operationalCount: number;
    items: Array<{
      id: string;
      label: string;
      coin: string;
      type: string;
      isMainOfcAccount: boolean;
      pendingChainInitialization: boolean;
      deleted: boolean;
    }>;
  };
  priorityAssets: {
    trc20: BitgoPriorityTrc20Status;
    bep20: BitgoPriorityBep20Status;
  };
  walletSummaries: Record<
    'TRC20' | 'SPL' | 'BTC' | 'ERC20' | 'BEP20',
    {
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
      envVarName: string;
      envVarConfigured: boolean;
      envIdMismatch: boolean;
      resolvedFromAutoDiscovery: boolean;
      note?: string;
    }
  >;
  usdcErc20?: {
    walletId: string | null;
    walletLabel: string | null;
    baseCoin: string;
    tokenCoin: string;
    tokenEnabled: boolean;
    receiveAddress: string | null;
    knownAddresses?: string[];
    addressValid: boolean;
    pendingChainInitialization: boolean;
    balanceString: string;
    confirmedBalanceString: string;
    spendableBalanceString: string;
    envKeyUsed: string | null;
    checkedAliases: string[];
    aliasConflict: boolean;
    aliasConflictMessage: string | null;
    derivationMatchesMonitoring: boolean;
    activationGate: UsdcErc20ActivationGateResult;
  };
  usdcSpl?: {
    walletId: string | null;
    walletLabel: string | null;
    baseCoin: string;
    tokenCoin: string;
    tokenEnabled: boolean;
    receiveAddress: string | null;
    knownAddresses?: string[];
    pendingChainInitialization: boolean;
    balanceString: string;
    confirmedBalanceString: string;
    envKeyUsed: string | null;
    checkedAliases: string[];
    aliasConflict: boolean;
    aliasConflictMessage: string | null;
    derivationMatchesMonitoring: boolean;
  };
  withdrawalAuth: BitgoWithdrawalAuthSummary;
  webhooks: {
    normal: {
      secretEnvVar: 'BITGO_WEBHOOK_SECRET';
      secretConfigured: boolean;
      status: 'configured' | 'missing_secret';
      endpointPath: '/api/custody/webhooks/bitgo';
      validationFeatures: string[];
      message: string;
    };
    policySigning: {
      privateKeyEnvVar: 'BITGO_WEBHOOK_SIGNING_PRIVATE_KEY_PEM';
      privateKeyConfigured: boolean;
      keysCount: number;
      signingEnabled: boolean;
      status: 'active' | 'disabled' | 'not_configured' | 'error';
      endpointPath: '/api/custody/webhooks/bitgo-policy';
      note: string;
    };
  };
  networks: BitgoNetworkCheckItem[];
  envVars: BitgoEnvCheckItem[];
  testedAt: string;
  latencyMs: number;
  message: string;
  error?: string;
}

interface RawWallet {
  id?: string;
  label?: string;
  coin?: string;
  type?: string;
  deleted?: boolean;
  pendingChainInitialization?: boolean;
  balanceString?: string;
  confirmedBalanceString?: string;
  spendableBalanceString?: string;
  receiveAddress?: { id?: string; address?: string };
  tokens?: Record<string, { balanceString?: string; confirmedBalanceString?: string; spendableBalanceString?: string }>;
}

function resolveRuntime(requestedEnv: CustodyEnvironment): {
  baseUrl: string;
  origin: string;
  effectiveEnv: CustodyEnvironment;
  envMismatch: boolean;
} {
  const raw = (process.env.BITGO_API_BASE_URL || '').trim().replace(/\/+$/, '');
  if (raw) {
    const isTest = raw.toLowerCase().includes('bitgo-test.com');
    const isProd = raw.toLowerCase().includes('app.bitgo.com') && !isTest;
    const effectiveEnv: CustodyEnvironment = isTest ? 'sandbox' : 'production';
    const envMismatch =
      (requestedEnv === 'production' && isTest) ||
      (requestedEnv === 'sandbox' && isProd);
    let origin = isTest ? BITGO_TEST_ORIGIN : BITGO_PROD_ORIGIN;
    try {
      origin = new URL(raw).origin;
    } catch {
      // keep safe default
    }
    return { baseUrl: raw, origin, effectiveEnv, envMismatch };
  }
  const isProd = requestedEnv === 'production';
  return {
    baseUrl: isProd ? BITGO_PROD_BASE_V2 : BITGO_TEST_BASE_V2,
    origin: isProd ? BITGO_PROD_ORIGIN : BITGO_TEST_ORIGIN,
    effectiveEnv: requestedEnv,
    envMismatch: false,
  };
}

function maskId(id: string): string {
  if (id.length <= 10) return '****';
  return `${id.slice(0, 6)}...${id.slice(-4)}`;
}

async function getJson<T>(
  url: string,
  token: string,
): Promise<{ ok: boolean; status: number; data: T | null; errorText?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    const text = await res.text();
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
    if (!res.ok) {
      let msg = text.slice(0, 180);
      if (parsed && typeof parsed === 'object') {
        const errObj = parsed as { error?: string; message?: string; name?: string };
        msg = [errObj.name, errObj.error || errObj.message].filter(Boolean).join(': ') || msg;
      }
      return { ok: false, status: res.status, data: null, errorText: msg };
    }
    return { ok: true, status: res.status, data: parsed as T };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      data: null,
      errorText: err instanceof Error ? err.message : 'Erro de rede',
    };
  } finally {
    clearTimeout(timer);
  }
}

function buildEnvVars(): BitgoEnvCheckItem[] {
  return [
    {
      name: 'BITGO_ACCESS_TOKEN',
      required: true,
      configured: Boolean(process.env.BITGO_ACCESS_TOKEN?.trim()),
      purpose: 'Token Bearer oficial da API BitGo.',
    },
    {
      name: 'BITGO_ENTERPRISE_ID',
      required: true,
      configured: Boolean(process.env.BITGO_ENTERPRISE_ID?.trim()),
      purpose: 'Identificador da Enterprise BitGo associada à MONEY PAY.',
    },
    {
      name: 'BITGO_WEBHOOK_SECRET',
      required: true,
      configured: Boolean(process.env.BITGO_WEBHOOK_SECRET?.trim()),
      purpose: 'Segredo partilhado HMAC-SHA256 para notificações normais de depósitos/transferências.',
    },
    {
      name: 'BITGO_API_BASE_URL',
      required: false,
      configured: Boolean(process.env.BITGO_API_BASE_URL?.trim()),
      purpose: 'Endpoint base da API BitGo (define Testnet vs Production).',
    },
    {
      name: 'BITGO_WALLET_ID_USDT_TRC20',
      required: false,
      configured: Boolean(process.env.BITGO_WALLET_ID_USDT_TRC20?.trim()),
      purpose: 'Fixa o Wallet ID da carteira TRON Testnet (USDT TRC20) existente.',
    },
    {
      name: 'BITGO_WALLET_ID_USDT_SPL',
      required: false,
      configured: Boolean(process.env.BITGO_WALLET_ID_USDT_SPL?.trim()),
      purpose: 'Fixa o Wallet ID da carteira Solana Testnet existente (partilhado via alias com BITGO_WALLET_ID_USDC_SPL e BITGO_WALLET_ID_SOL_SPL).',
    },
    {
      name: 'BITGO_WALLET_ID_BTC',
      required: false,
      configured: Boolean(process.env.BITGO_WALLET_ID_BTC?.trim()),
      purpose: 'Fixa o Wallet ID da carteira Bitcoin Testnet (tbtc).',
    },
    {
      name: 'BITGO_WALLET_ID_ETH_ERC20',
      required: false,
      configured: Boolean(process.env.BITGO_WALLET_ID_ETH_ERC20?.trim()),
      purpose: 'Fixa o Wallet ID da carteira Ethereum Hoodi Testnet (hteth / hteth:tusdt).',
    },
    {
      name: 'BITGO_WALLET_ID_BSC_BEP20',
      required: false,
      configured: Boolean(process.env.BITGO_WALLET_ID_BSC_BEP20?.trim()),
      purpose: 'Fixa o Wallet ID da carteira BNB Smart Chain Testnet (tbsc; bsc:usdt em Mainnet).',
    },
    {
      name: 'BITGO_WEBHOOK_SIGNING_PRIVATE_KEY_PEM',
      required: false,
      configured: Boolean(process.env.BITGO_WEBHOOK_SIGNING_PRIVATE_KEY_PEM?.trim()),
      purpose: 'Chave privada Ed25519 persistente para Policy Webhooks (separada do Webhook Secret normal).',
    },
  ];
}

function buildWithdrawalAuth(scopes: string[], hasSpendPermission: boolean): BitgoWithdrawalAuthSummary {
  return {
    currentScopes: scopes,
    hasSpendPermission,
    minimalRequiredPermissions: [
      'wallet_spend_all (ou permissão de gasto limitada às carteiras MONEY PAY)',
      'Policy / limite diário e lista branca de endereços na BitGo',
      'X-BitGo-OTP (2FA) ou co-assinatura multi-aprovação no momento da transmissão',
      'Segredo dedicado ou novo Access Token com restrição de IP do servidor',
    ],
    safeAuthorizationSteps: [
      'Não alterar o token atual de leitura/criação diretamente.',
      'Criar um novo Access Token na BitGo com permissão mínima de gasto, expiração curta e allowlist de IP.',
      'Configurar limites de gasto e política de aprovação dupla antes de ativar levantamentos reais.',
    ],
    statusLabel: hasSpendPermission
      ? 'Permissão presente (mantém aprovação dupla obrigatória)'
      : 'Bloqueados por segurança (token sem wallet_spend_all)',
  };
}

/**
 * Full read-only diagnostic of the primary BitGo custody integration.
 * - Never reveals credential values.
 * - Never creates wallets or alters the Main Account OFC wallet.
 * - Performs single-wallet inspection for TRON (ttrx) and Solana (tsol) so pendingChainInitialization,
 *   receiveAddress, and token balances reflect real BitGo state accurately.
 */
export async function inspectBitgoPrimaryIntegration(
  requestedEnv: CustodyEnvironment = 'sandbox',
): Promise<BitgoPrimaryIntegrationReport> {
  const startedAt = Date.now();
  const testedAt = new Date().toISOString();
  const runtime = resolveRuntime(requestedEnv);
  const env = runtime.effectiveEnv;
  const isProd = env === 'production';

  const token = process.env.BITGO_ACCESS_TOKEN?.trim() || '';
  const enterpriseId = process.env.BITGO_ENTERPRISE_ID?.trim() || '';
  const webhookSecretConfigured = Boolean(process.env.BITGO_WEBHOOK_SECRET?.trim());
  const policyKeyConfigured = Boolean(process.env.BITGO_WEBHOOK_SIGNING_PRIVATE_KEY_PEM?.trim());
  const trc20EnvId = process.env.BITGO_WALLET_ID_USDT_TRC20?.trim() || '';
  const envVars = buildEnvVars();
  const missingRequired = envVars.filter((e) => e.required && !e.configured).map((e) => e.name);

  const normalWebhookBase = {
    secretEnvVar: 'BITGO_WEBHOOK_SECRET' as const,
    secretConfigured: webhookSecretConfigured,
    status: (webhookSecretConfigured ? 'configured' : 'missing_secret') as 'configured' | 'missing_secret',
    endpointPath: '/api/custody/webhooks/bitgo' as const,
    validationFeatures: [
      'Assinatura HMAC-SHA256 em tempo constante',
      'Validação do corpo bruto (rawBody)',
      'Idempotência e bloqueio anti-replay',
      'Verificação de ativo, rede e endereço (TRC20 e SPL)',
    ],
    message: webhookSecretConfigured
      ? 'BITGO_WEBHOOK_SECRET configurado no servidor. Confirme que o mesmo segredo partilhado está ativo no webhook registado na BitGo.'
      : 'BITGO_WEBHOOK_SECRET ausente. Gere um segredo criptograficamente seguro, configure-o nos Secrets do servidor e no webhook correspondente na BitGo.',
  };

  const baseEmptyPolicy = {
    privateKeyEnvVar: 'BITGO_WEBHOOK_SIGNING_PRIVATE_KEY_PEM' as const,
    privateKeyConfigured: policyKeyConfigured,
    keysCount: 0,
    signingEnabled: false,
    status: 'not_configured' as const,
    endpointPath: '/api/custody/webhooks/bitgo-policy' as const,
    note: 'Policy Webhook Signing Keys (JWT/Ed25519) são um mecanismo separado e não substituem automaticamente o BITGO_WEBHOOK_SECRET de notificações normais.',
  };

  const defaultBep20: BitgoPriorityBep20Status = {
    asset: 'USDT BEP20',
    networkCode: 'BEP20',
    bitgoNativeCoin: isProd ? 'bsc' : 'tbsc',
    bitgoTokenCoin: isProd ? 'bsc:usdt' : 'tbsc:usdt',
    supportedInCurrentEnv: false,
    httpStatus: null,
    statusLabel: isProd ? 'A verificar' : 'Não suportado no Testnet',
    testnetAlternativeTokens: ['tbsc:busd', 'tbsc:usd1'],
    mainnetCoinRecognized: true,
    officialMainnetContract: '0x55d398326f99059fF775485246999027B3197955',
    alternativeCustodyProvider: 'Fireblocks (USDT_BSC_TEST / USDT_BSC)',
    depositsStatus: 'disabled_unsupported',
    depositsLabel: 'Desativados (sem suporte real)',
    withdrawalsStatus: 'disabled_unsupported',
    withdrawalsLabel: 'Desativados (sem suporte real)',
    detail: 'Aguarda verificação real na API BitGo.',
  };

  const defaultTrc20: BitgoPriorityTrc20Status = {
    asset: 'USDT TRC20',
    networkCode: 'TRC20',
    bitgoCoin: isProd ? 'trx' : 'ttrx',
    bitgoTokenCoin: isProd ? 'trx:usdt' : 'ttrx:usdt',
    walletCreated: false,
    walletSource: 'none',
    walletId: null,
    walletLabel: null,
    receiveAddress: null,
    receiveAddressValid: false,
    tokenEnabled: false,
    balanceString: null,
    confirmedBalanceString: null,
    spendableBalanceString: null,
    pendingChainInitialization: false,
    newAddressStatus: 'Carteira pendente',
    depositsStatus: 'pending_wallet',
    depositsLabel: 'Pendente de carteira',
    withdrawalsStatus: 'blocked_no_spend_scope',
    withdrawalsLabel: 'Bloqueados (sem wallet_spend_all)',
    envVarName: 'BITGO_WALLET_ID_USDT_TRC20',
    envVarConfigured: Boolean(trc20EnvId),
    energyBandwidthNote:
      'Transferências USDT (TRC20) consomem Energy e Bandwidth na rede TRON; mantenha saldo em TRX (ou delegação de Energy) na carteira operacional antes de ativar envios reais.',
  };

  if (!token) {
    return {
      ok: false,
      provider: 'BitGo',
      environment: env,
      environmentLabel: isProd ? 'Production' : 'Testnet (Sandbox)',
      apiBaseUrl: runtime.baseUrl,
      envMismatch: runtime.envMismatch,
      overallState: 'not_configured',
      overallLabel: 'Não configurado',
      canActivateService: false,
      activationBlockers: missingRequired.map((n) => `Variável obrigatória ausente no servidor: ${n}.`),
      deployPendingSteps: [],
      requiresClientId: false,
      secretEnvVarName: 'BITGO_WEBHOOK_SECRET',
      webhookPath: '/api/custody/webhooks/bitgo',
      policyWebhookPath: '/api/custody/webhooks/bitgo-policy',
      auth: { authenticated: false, httpStatus: 0, scopes: [], hasSpendPermission: false, expiresAt: null, error: 'BITGO_ACCESS_TOKEN ausente.' },
      enterprise: {
        configured: Boolean(enterpriseId),
        accessible: false,
        idMatches: false,
        idMasked: enterpriseId ? maskId(enterpriseId) : null,
        name: null,
        kycState: null,
        accountType: null,
        httpStatus: 0,
      },
      apiReachable: false,
      wallets: { queried: false, total: 0, operationalCount: 0, items: [] },
      priorityAssets: { trc20: defaultTrc20, bep20: defaultBep20 },
      walletSummaries: {
        TRC20: { walletId: null, walletLabel: null, coin: isProd ? 'trx' : 'ttrx', receiveAddress: null, pendingChainInitialization: false, balanceString: '0', confirmedBalanceString: '0', spendableBalanceString: '0', tokenCoin: isProd ? 'trx:usdt' : 'ttrx:usdt', tokenBalanceString: null, envVarName: 'BITGO_WALLET_ID_USDT_TRC20', envVarConfigured: Boolean(trc20EnvId), envIdMismatch: false, resolvedFromAutoDiscovery: false },
        SPL: { walletId: null, walletLabel: null, coin: isProd ? 'sol' : 'tsol', receiveAddress: null, pendingChainInitialization: false, balanceString: '0', confirmedBalanceString: '0', spendableBalanceString: '0', tokenCoin: isProd ? 'sol:usdc' : 'tsol:usdc', tokenBalanceString: null, envVarName: 'BITGO_WALLET_ID_USDC_SPL', envVarConfigured: Boolean(resolveUnifiedBitgoWalletId({ asset: 'USDC', networkCode: 'SPL', env: process.env }).walletId), envIdMismatch: false, resolvedFromAutoDiscovery: false },
        BTC: { walletId: null, walletLabel: null, coin: isProd ? 'btc' : 'tbtc', receiveAddress: null, pendingChainInitialization: false, balanceString: '0', confirmedBalanceString: '0', spendableBalanceString: '0', tokenCoin: null, tokenBalanceString: null, envVarName: 'BITGO_WALLET_ID_BTC', envVarConfigured: Boolean(process.env.BITGO_WALLET_ID_BTC?.trim()), envIdMismatch: false, resolvedFromAutoDiscovery: false },
        ERC20: { walletId: null, walletLabel: null, coin: isProd ? 'eth' : 'hteth', receiveAddress: null, pendingChainInitialization: false, balanceString: '0', confirmedBalanceString: '0', spendableBalanceString: '0', tokenCoin: isProd ? 'erc20:usdc' : 'hteth:tusdc', tokenBalanceString: null, envVarName: 'BITGO_WALLET_ID_USDC_ERC20', envVarConfigured: Boolean(resolveUnifiedBitgoWalletId({ asset: 'USDC', networkCode: 'ERC20', env: process.env }).walletId), envIdMismatch: false, resolvedFromAutoDiscovery: false },
        BEP20: { walletId: null, walletLabel: null, coin: isProd ? 'bsc' : 'tbsc', receiveAddress: null, pendingChainInitialization: false, balanceString: '0', confirmedBalanceString: '0', spendableBalanceString: '0', tokenCoin: isProd ? 'bsc:usdt' : 'tbsc:usdt', tokenBalanceString: null, envVarName: 'BITGO_WALLET_ID_BSC_BEP20', envVarConfigured: Boolean(process.env.BITGO_WALLET_ID_BSC_BEP20?.trim()), envIdMismatch: false, resolvedFromAutoDiscovery: false },
      },
      usdcErc20: (() => {
        const ethRes = resolveUnifiedBitgoWalletId({ asset: 'USDC', networkCode: 'ERC20', env: process.env });
        const tokenCoin = isProd ? 'erc20:usdc' : 'hteth:tusdc';
        return {
          walletId: ethRes.walletId || null,
          walletLabel: null,
          baseCoin: isProd ? 'eth' : 'hteth',
          tokenCoin,
          tokenEnabled: false,
          receiveAddress: null,
          knownAddresses: [],
          addressValid: false,
          pendingChainInitialization: false,
          balanceString: '0',
          confirmedBalanceString: '0',
          spendableBalanceString: '0',
          envKeyUsed: ethRes.envKeyUsed,
          checkedAliases: ethRes.checkedAliases,
          aliasConflict: ethRes.conflict,
          aliasConflictMessage: ethRes.conflictMessage,
          derivationMatchesMonitoring: !ethRes.conflict,
          activationGate: evaluateUsdcErc20ActivationGate({
            bitgoAuthenticated: false,
            walletFound: false,
            walletMatchesDerivationAndMonitoring: !ethRes.conflict,
            tokenEnabled: false,
            receiveAddress: null,
            pendingChainInitialization: false,
            webhookSecretConfigured,
            tokenCoin,
          }),
        };
      })(),
      usdcSpl: (() => {
        const solRes = resolveUnifiedBitgoWalletId({ asset: 'USDC', networkCode: 'SPL', env: process.env });
        return {
          walletId: solRes.walletId || null,
          walletLabel: null,
          baseCoin: isProd ? 'sol' : 'tsol',
          tokenCoin: isProd ? 'sol:usdc' : 'tsol:usdc',
          tokenEnabled: false,
          receiveAddress: null,
          knownAddresses: [],
          pendingChainInitialization: false,
          balanceString: '0',
          confirmedBalanceString: '0',
          envKeyUsed: solRes.envKeyUsed,
          checkedAliases: solRes.checkedAliases,
          aliasConflict: solRes.conflict,
          aliasConflictMessage: solRes.conflictMessage,
          derivationMatchesMonitoring: !solRes.conflict,
        };
      })(),
      withdrawalAuth: buildWithdrawalAuth([], false),
      webhooks: { normal: normalWebhookBase, policySigning: baseEmptyPolicy },
      networks: [],
      envVars,
      testedAt,
      latencyMs: Date.now() - startedAt,
      message: 'BITGO_ACCESS_TOKEN não está configurado no servidor.',
      error: 'Configure BITGO_ACCESS_TOKEN, BITGO_ENTERPRISE_ID e BITGO_WEBHOOK_SECRET nos Secrets do servidor.',
    };
  }

  const networkSpecs: Array<{
    networkCode: BitgoNetworkCheckItem['networkCode'];
    networkName: string;
    priority: number | null;
    nativeCoin: string;
    priorityAssetLabel: string;
    priorityTokenCoin: string | null;
    altTokenNote?: string;
  }> = [
    {
      networkCode: 'TRC20',
      networkName: 'TRON',
      priority: 1,
      nativeCoin: isProd ? 'trx' : 'ttrx',
      priorityAssetLabel: 'USDT TRC20',
      priorityTokenCoin: isProd ? 'trx:usdt' : 'ttrx:usdt',
    },
    {
      networkCode: 'BEP20',
      networkName: 'BNB Smart Chain',
      priority: 2,
      nativeCoin: isProd ? 'bsc' : 'tbsc',
      priorityAssetLabel: 'USDT BEP20',
      priorityTokenCoin: isProd ? 'bsc:usdt' : 'tbsc:usdt',
    },
    {
      networkCode: 'SPL',
      networkName: 'Solana',
      priority: null,
      nativeCoin: isProd ? 'sol' : 'tsol',
      priorityAssetLabel: 'USDT SPL',
      priorityTokenCoin: isProd ? 'sol:usdt' : 'tsol:usdt',
    },
    {
      networkCode: 'BTC',
      networkName: 'Bitcoin',
      priority: null,
      nativeCoin: isProd ? 'btc' : 'tbtc',
      priorityAssetLabel: 'BTC',
      priorityTokenCoin: null,
    },
    {
      networkCode: 'ERC20',
      networkName: 'Ethereum',
      priority: null,
      nativeCoin: isProd ? 'eth' : 'hteth',
      priorityAssetLabel: isProd ? 'USDT ERC20' : 'tUSDT ERC20 (hteth:tusdt)',
      priorityTokenCoin: isProd ? 'erc20:usdt' : 'hteth:tusdt',
      altTokenNote: isProd ? undefined : 'Hoodi Testnet utiliza hteth:tusdt como token USDT de teste.',
    },
    {
      networkCode: 'XRP',
      networkName: 'XRP Ledger',
      priority: null,
      nativeCoin: isProd ? 'xrp' : 'txrp',
      priorityAssetLabel: 'XRP',
      priorityTokenCoin: null,
    },
  ];

  const [sessionRes, entRes, walletsRes, policyKeysRes, policySettingsRes, ...netResults] = await Promise.all([
    getJson<{ session?: { scope?: string[]; expires?: string } }>(`${runtime.baseUrl}/user/session`, token),
    enterpriseId
      ? getJson<{ id?: string; name?: string; kycState?: string; accountType?: string }>(
          `${runtime.baseUrl}/enterprise/${encodeURIComponent(enterpriseId)}`,
          token,
        )
      : Promise.resolve({ ok: false, status: 0, data: null as { id?: string; name?: string; kycState?: string; accountType?: string } | null, errorText: 'BITGO_ENTERPRISE_ID ausente.' }),
    getJson<{ wallets?: RawWallet[] }>(`${runtime.baseUrl}/wallets?limit=50&allTokens=true`, token),
    enterpriseId
      ? getJson<{ keys?: Array<Record<string, unknown>> }>(
          `${runtime.origin}/api/policy/v1/enterprises/${encodeURIComponent(enterpriseId)}/webhooks/keys`,
          token,
        )
      : Promise.resolve({ ok: false, status: 0, data: null as { keys?: Array<Record<string, unknown>> } | null }),
    enterpriseId
      ? getJson<{ signingEnabled?: boolean; status?: string }>(
          `${runtime.origin}/api/policy/v1/enterprises/${encodeURIComponent(enterpriseId)}/webhooks/settings`,
          token,
        )
      : Promise.resolve({ ok: false, status: 0, data: null as { signingEnabled?: boolean; status?: string } | null }),
    ...networkSpecs.map(async (spec) => {
      const [nativeRes, tokenRes] = await Promise.all([
        getJson<{ wallets?: RawWallet[] }>(`${runtime.baseUrl}/${encodeURIComponent(spec.nativeCoin)}/wallet?limit=20&allTokens=true`, token),
        spec.priorityTokenCoin
          ? getJson<{ wallets?: RawWallet[] }>(`${runtime.baseUrl}/${encodeURIComponent(spec.priorityTokenCoin)}/wallet?limit=20&allTokens=true`, token)
          : Promise.resolve(null),
      ]);
      return { spec, nativeRes, tokenRes };
    }),
  ]);

  const apiReachable = sessionRes.status > 0;
  const scopes = Array.isArray(sessionRes.data?.session?.scope) ? sessionRes.data!.session!.scope! : [];
  const hasSpendPermission = scopes.includes('wallet_spend_all') || scopes.includes('wallet_spend');
  const auth = {
    authenticated: sessionRes.ok,
    httpStatus: sessionRes.status,
    scopes,
    hasSpendPermission,
    expiresAt: sessionRes.data?.session?.expires || null,
    error: sessionRes.ok ? undefined : sessionRes.errorText || `HTTP ${sessionRes.status}`,
  };

  const enterprise = {
    configured: Boolean(enterpriseId),
    accessible: entRes.ok,
    idMatches: Boolean(entRes.ok && entRes.data?.id === enterpriseId),
    idMasked: enterpriseId ? maskId(enterpriseId) : null,
    name: entRes.data?.name || null,
    kycState: entRes.data?.kycState || null,
    accountType: entRes.data?.accountType || null,
    httpStatus: entRes.status,
    error: entRes.ok ? undefined : entRes.errorText,
  };

  const rawWallets = Array.isArray(walletsRes.data?.wallets) ? walletsRes.data!.wallets! : [];

  // Single-wallet inspection for TRON (ttrx), Solana (tsol), Bitcoin (tbtc), Ethereum (hteth), and BSC (tbsc)
  const trxCoin = isProd ? 'trx' : 'ttrx';
  const trxTokenCoin = isProd ? 'trx:usdt' : 'ttrx:usdt';
  const solCoin = isProd ? 'sol' : 'tsol';
  const solTokenCoin = isProd ? 'sol:usdt' : 'tsol:usdt';
  const btcCoin = isProd ? 'btc' : 'tbtc';
  const ethCoin = isProd ? 'eth' : 'hteth';
  const ethTokenCoin = isProd ? 'erc20:usdt' : 'hteth:tusdt';
  const bscCoin = isProd ? 'bsc' : 'tbsc';
  const bscTokenCoin = isProd ? 'bsc:usdt' : 'tbsc:usdt';

  const solUsdcCoin = isProd ? 'sol:usdc' : 'tsol:usdc';
  const ethUsdcCoin = isProd ? 'erc20:usdc' : 'hteth:tusdc';

  const splResolved = resolveUnifiedBitgoWalletId({ asset: 'USDC', networkCode: 'SPL', env: process.env });
  const ethResolved = resolveUnifiedBitgoWalletId({ asset: 'USDC', networkCode: 'ERC20', env: process.env });
  const splEnvId = splResolved.walletId;
  const btcEnvId = process.env.BITGO_WALLET_ID_BTC?.trim() || '';
  const ethEnvId = ethResolved.walletId;
  const bscEnvId = process.env.BITGO_WALLET_ID_BSC_BEP20?.trim() || '';

  const matchedTrx = rawWallets.find((w) => !w.deleted && String(w.coin || '').toLowerCase() === trxCoin && (!trc20EnvId || w.id === trc20EnvId));
  const resolvedTrxId = trc20EnvId || matchedTrx?.id || '';
  const matchedSol = rawWallets.find((w) => !w.deleted && String(w.coin || '').toLowerCase() === solCoin && (!splEnvId || w.id === splEnvId));
  const resolvedSolId = splEnvId || matchedSol?.id || '';
  const matchedBtc = rawWallets.find((w) => !w.deleted && String(w.coin || '').toLowerCase() === btcCoin);
  const resolvedBtcId = btcEnvId || matchedBtc?.id || '';
  const matchedEth = rawWallets.find((w) => !w.deleted && String(w.coin || '').toLowerCase() === ethCoin && (!ethEnvId || w.id === ethEnvId));
  const anyEthWallet = rawWallets.find((w) => !w.deleted && String(w.coin || '').toLowerCase() === ethCoin);
  const ethEnvIdMismatch = Boolean(ethEnvId && !matchedEth && anyEthWallet?.id && anyEthWallet.id !== ethEnvId);
  // Always prioritize the explicitly configured wallet ID so monitoring uses the EXACT same wallet as derivation
  const resolvedEthId = ethEnvId || matchedEth?.id || anyEthWallet?.id || '';
  const matchedBsc = rawWallets.find((w) => !w.deleted && String(w.coin || '').toLowerCase() === bscCoin);
  const resolvedBscId = bscEnvId || matchedBsc?.id || '';

  const [trxDetailRes, solDetailRes, solAddressesRes, btcDetailRes, ethDetailRes, ethAddressesRes, bscDetailRes] = await Promise.all([
    resolvedTrxId
      ? getJson<RawWallet>(`${runtime.baseUrl}/${trxCoin}/wallet/${encodeURIComponent(resolvedTrxId)}?allTokens=true`, token)
      : Promise.resolve(null),
    resolvedSolId
      ? getJson<RawWallet>(`${runtime.baseUrl}/${solCoin}/wallet/${encodeURIComponent(resolvedSolId)}?allTokens=true`, token)
      : Promise.resolve(null),
    resolvedSolId
      ? getJson<{ addresses?: Array<{ address?: string }> }>(`${runtime.baseUrl}/${solCoin}/wallet/${encodeURIComponent(resolvedSolId)}/addresses?limit=200`, token)
      : Promise.resolve(null),
    resolvedBtcId
      ? getJson<RawWallet>(`${runtime.baseUrl}/${btcCoin}/wallet/${encodeURIComponent(resolvedBtcId)}`, token)
      : Promise.resolve(null),
    resolvedEthId
      ? getJson<RawWallet>(`${runtime.baseUrl}/${ethCoin}/wallet/${encodeURIComponent(resolvedEthId)}?allTokens=true`, token)
      : Promise.resolve(null),
    resolvedEthId
      ? getJson<{ addresses?: Array<{ address?: string }> }>(`${runtime.baseUrl}/${ethCoin}/wallet/${encodeURIComponent(resolvedEthId)}/addresses?limit=200`, token)
      : Promise.resolve(null),
    resolvedBscId
      ? getJson<RawWallet>(`${runtime.baseUrl}/${bscCoin}/wallet/${encodeURIComponent(resolvedBscId)}?allTokens=true`, token)
      : Promise.resolve(null),
  ]);

  const trxPending = Boolean(trxDetailRes?.data?.pendingChainInitialization);
  const solPending = Boolean(solDetailRes?.data?.pendingChainInitialization);
  const btcPending = Boolean(btcDetailRes?.data?.pendingChainInitialization);
  const ethPending = Boolean(ethDetailRes?.data?.pendingChainInitialization);
  const bscPending = Boolean(bscDetailRes?.data?.pendingChainInitialization);

  const walletItems = rawWallets
    .filter((w) => Boolean(w.id))
    .map((w) => {
      const coin = String(w.coin || 'unknown').toLowerCase();
      const pending =
        coin === trxCoin && w.id === resolvedTrxId
          ? trxPending
          : coin === solCoin && w.id === resolvedSolId
          ? solPending
          : coin === btcCoin && w.id === resolvedBtcId
          ? btcPending
          : coin === ethCoin && w.id === resolvedEthId
          ? ethPending
          : coin === bscCoin && w.id === resolvedBscId
          ? bscPending
          : Boolean(w.pendingChainInitialization);
      return {
        id: String(w.id),
        label: String(w.label || 'Sem nome'),
        coin: String(w.coin || 'unknown'),
        type: String(w.type || 'unknown'),
        isMainOfcAccount: coin === 'ofc',
        pendingChainInitialization: pending,
        deleted: Boolean(w.deleted),
      };
    });
  const operationalCount = walletItems.filter((w) => !w.deleted && !w.isMainOfcAccount).length;

  const trxData = trxDetailRes?.ok ? trxDetailRes.data : null;
  const trxUsdtToken = trxData?.tokens?.[trxTokenCoin];
  const trxAddr = trxData?.receiveAddress?.address || null;
  const trc20Status: BitgoPriorityTrc20Status = trxData?.id
    ? {
        asset: 'USDT TRC20',
        networkCode: 'TRC20',
        bitgoCoin: trxCoin,
        bitgoTokenCoin: trxTokenCoin,
        walletCreated: true,
        walletSource: trc20EnvId ? 'env_pair' : 'auto_discovered',
        walletId: trxData.id,
        walletLabel: trxData.label || null,
        receiveAddress: trxAddr,
        receiveAddressValid: Boolean(trxAddr && TRON_ADDRESS_RE.test(trxAddr)),
        tokenEnabled: Boolean(trxUsdtToken),
        balanceString: trxUsdtToken?.balanceString ?? '0',
        confirmedBalanceString: trxUsdtToken?.confirmedBalanceString ?? '0',
        spendableBalanceString: trxUsdtToken?.spendableBalanceString ?? '0',
        pendingChainInitialization: trxPending,
        newAddressStatus: trxPending
          ? 'Aguarda inicialização on-chain na BitGo (HTTP 202)'
          : 'Disponível via POST /ttrx/wallet/{id}/address',
        depositsStatus: webhookSecretConfigured ? 'ready' : 'awaiting_webhook_secret',
        depositsLabel: webhookSecretConfigured
          ? 'Deteção automática preparada (webhook configurado)'
          : !isProd && !trxPending
          ? 'Carteira inicializada; webhook (BITGO_WEBHOOK_SECRET) pendente apenas para o deploy público (HTTPS)'
          : 'Endereço ativo; aguarda BITGO_WEBHOOK_SECRET para deteção automática',
        withdrawalsStatus: hasSpendPermission ? 'ready_pending_policy' : 'blocked_no_spend_scope',
        withdrawalsLabel: hasSpendPermission
          ? 'Permissão presente (requer política de aprovação)'
          : 'Bloqueados (token sem wallet_spend_all)',
        envVarName: 'BITGO_WALLET_ID_USDT_TRC20',
        envVarConfigured: Boolean(trc20EnvId),
        energyBandwidthNote:
          'Transferências USDT (TRC20) consomem Energy e Bandwidth na rede TRON; mantenha saldo em TRX (ou delegação de Energy) na carteira operacional antes de ativar envios reais.',
      }
    : defaultTrc20;

  const networks: BitgoNetworkCheckItem[] = netResults.map(({ spec, nativeRes, tokenRes }) => {
    const matchedWallets = (nativeRes.data?.wallets || []).filter((w) => !w.deleted && w.id);
    const walletIds = matchedWallets.map((w) => String(w.id));
    const hasPendingInit =
      spec.networkCode === 'TRC20'
        ? trxPending
        : spec.networkCode === 'SPL'
        ? solPending
        : matchedWallets.some((w) => Boolean(w.pendingChainInitialization));
    const tokenSupported = tokenRes ? tokenRes.ok : null;

    let status: BitgoNetworkCheckItem['status'];
    let statusLabel: string;
    let detail: string;

    if (!nativeRes.ok) {
      status = 'error';
      statusLabel = 'Erro de consulta';
      detail = `API ${spec.nativeCoin} respondeu HTTP ${nativeRes.status}: ${nativeRes.errorText || 'falha'}.`;
    } else if (spec.priorityTokenCoin && tokenSupported === false) {
      status = 'token_unsupported';
      statusLabel = 'Token não suportado no Testnet';
      detail = `${spec.nativeCoin} suportado (HTTP 200), mas ${spec.priorityTokenCoin} recusado pela BitGo (HTTP ${tokenRes?.status}: ${tokenRes?.errorText || 'Coin unsupported'}).${spec.altTokenNote ? ` ${spec.altTokenNote}` : ''}`;
    } else if (walletIds.length === 0) {
      status = 'supported_no_wallet';
      statusLabel = 'Suportada (sem carteira)';
      detail = `${spec.priorityAssetLabel} suportado pela API (${spec.priorityTokenCoin || spec.nativeCoin}, HTTP 200), mas 0 carteiras criadas neste ambiente.`;
    } else if (hasPendingInit) {
      status = 'pending_wallet_init';
      statusLabel = 'Carteira em inicialização';
      detail = `Carteira ${walletIds[0]} criada e token suportado, mas aguarda inicialização on-chain na BitGo (HTTP 202 em novos endereços).`;
    } else {
      status = 'ready';
      statusLabel = 'Pronta';
      detail = `${walletIds.length} carteira(s) ativa(s) para ${spec.priorityAssetLabel}.`;
    }

    return {
      networkCode: spec.networkCode,
      networkName: spec.networkName,
      priority: spec.priority,
      nativeCoin: spec.nativeCoin,
      nativeSupported: nativeRes.ok,
      nativeHttpStatus: nativeRes.status,
      priorityAssetLabel: spec.priorityAssetLabel,
      priorityTokenCoin: spec.priorityTokenCoin,
      priorityTokenSupported: tokenSupported,
      priorityTokenHttpStatus: tokenRes ? tokenRes.status : null,
      walletsCount: walletIds.length,
      walletIds,
      status,
      statusLabel,
      detail,
    };
  });

  const bep20Net = networks.find((n) => n.networkCode === 'BEP20');
  const bep20Status: BitgoPriorityBep20Status = {
    ...defaultBep20,
    supportedInCurrentEnv: Boolean(bep20Net?.priorityTokenSupported),
    httpStatus: bep20Net?.priorityTokenHttpStatus ?? null,
    statusLabel: bep20Net?.priorityTokenSupported
      ? 'Suportado'
      : isProd
      ? 'A verificar'
      : 'Não suportado no Testnet (CoinUnsupported)',
    detail: bep20Net?.priorityTokenSupported
      ? 'Token BEP20 confirmado na BitGo.'
      : 'Limitação exclusiva do Testnet: tbsc:usdt devolve HTTP 400 (CoinUnsupported). No Testnet existem apenas tokens distintos (tbsc:busd e tbsc:usd1). Na Mainnet BitGo, bsc:usdt é reconhecido (contrato oficial BEP20: 0x55d398326f99059fF775485246999027B3197955).',
  };

  const policyKeysCount = Array.isArray(policyKeysRes.data?.keys) ? policyKeysRes.data!.keys!.length : 0;
  const policySigningEnabled = Boolean(policySettingsRes.data?.signingEnabled);
  const policyStatus: BitgoPrimaryIntegrationReport['webhooks']['policySigning']['status'] = !policySettingsRes.ok
    ? 'error'
    : policySigningEnabled && policyKeysCount > 0 && policyKeyConfigured
    ? 'active'
    : policyKeysCount > 0 || policyKeyConfigured
    ? 'disabled'
    : 'not_configured';

  const activationBlockers: string[] = [];
  const deployPendingSteps: string[] = [];
  if (runtime.envMismatch) {
    activationBlockers.push(`Ambiente incompatível: BITGO_API_BASE_URL aponta para ${env}, mas foi solicitado ${requestedEnv}.`);
  }
  if (!auth.authenticated) {
    activationBlockers.push(`Falha de autenticação na API BitGo (HTTP ${auth.httpStatus || 'rede'}).`);
  }
  if (!enterprise.configured) {
    activationBlockers.push('BITGO_ENTERPRISE_ID ausente no servidor.');
  } else if (!enterprise.accessible || !enterprise.idMatches) {
    activationBlockers.push(`Enterprise BitGo não validado (HTTP ${enterprise.httpStatus || 0}).`);
  }
  if (!webhookSecretConfigured) {
    const whNote =
      'Registo de webhooks e BITGO_WEBHOOK_SECRET pendentes apenas para o momento do deploy público (URL HTTPS definitivo).';
    if (isProd) {
      activationBlockers.push('BITGO_WEBHOOK_SECRET ausente: obrigatório em Produção para notificações automáticas.');
    } else {
      deployPendingSteps.push(whNote);
    }
  }
  if (operationalCount === 0) {
    activationBlockers.push('Nenhuma carteira blockchain operacional encontrada além da Main Account OFC.');
  }

  let overallState: BitgoPrimaryIntegrationReport['overallState'];
  let overallLabel: string;
  if (!auth.authenticated || (enterprise.configured && !enterprise.accessible) || runtime.envMismatch) {
    overallState = 'error';
    overallLabel = 'Erro de ligação';
  } else if (activationBlockers.length === 0) {
    overallState = 'connected';
    overallLabel = isProd ? 'Ativo e ligado' : 'Ativo em Testnet';
  } else {
    overallState = 'pending_integration';
    overallLabel = 'Pendente de integração';
  }

  const message =
    overallState === 'connected'
      ? isProd
        ? `BitGo (Production) validado em ${Date.now() - startedAt} ms: credenciais, Enterprise, API, carteiras e webhook confirmados.`
        : `BitGo (Testnet) ativo e inicializado em ${Date.now() - startedAt} ms: ${operationalCount} carteira(s) operacional(is) prontas (TRON, Solana, Bitcoin, Ethereum e BNB Smart Chain).${deployPendingSteps.length ? ' Webhooks pendentes apenas para o deploy público (HTTPS).' : ''}`
      : overallState === 'error'
      ? `Falha na validação BitGo: ${activationBlockers[0] || 'erro ao contactar API'}`
      : `Autenticação e Enterprise BitGo válidos (${operationalCount} carteira(s) operacional(is)). Pendente: ${activationBlockers.length} requisito(s) essencial(is).`;

  return {
    ok: auth.authenticated && enterprise.idMatches && !runtime.envMismatch,
    provider: 'BitGo',
    environment: env,
    environmentLabel: isProd ? 'Production' : 'Testnet (Sandbox)',
    apiBaseUrl: runtime.baseUrl,
    envMismatch: runtime.envMismatch,
    overallState,
    overallLabel,
    canActivateService: activationBlockers.length === 0,
    activationBlockers,
    deployPendingSteps,
    requiresClientId: false,
    secretEnvVarName: 'BITGO_WEBHOOK_SECRET',
    webhookPath: '/api/custody/webhooks/bitgo',
    policyWebhookPath: '/api/custody/webhooks/bitgo-policy',
    auth,
    enterprise,
    apiReachable,
    wallets: {
      queried: walletsRes.ok,
      total: walletItems.length,
      operationalCount,
      items: walletItems,
    },
    priorityAssets: {
      trc20: trc20Status,
      bep20: bep20Status,
    },
    walletSummaries: {
      TRC20: {
        walletId: trxDetailRes?.data?.id || null,
        walletLabel: trxDetailRes?.data?.label || null,
        coin: trxCoin,
        receiveAddress: trxDetailRes?.data?.receiveAddress?.address || null,
        pendingChainInitialization: trxPending,
        balanceString: trxDetailRes?.data?.balanceString ?? '0',
        confirmedBalanceString: trxDetailRes?.data?.confirmedBalanceString ?? '0',
        spendableBalanceString: trxDetailRes?.data?.spendableBalanceString ?? '0',
        tokenCoin: trxTokenCoin,
        tokenBalanceString: trxDetailRes?.data?.tokens?.[trxTokenCoin]?.confirmedBalanceString ?? '0',
        envVarName: 'BITGO_WALLET_ID_USDT_TRC20',
        envVarConfigured: Boolean(trc20EnvId),
        envIdMismatch: false,
        resolvedFromAutoDiscovery: !trc20EnvId && Boolean(trxDetailRes?.data?.id),
      },
      SPL: {
        walletId: solDetailRes?.data?.id || null,
        walletLabel: solDetailRes?.data?.label || null,
        coin: solCoin,
        receiveAddress: solDetailRes?.data?.receiveAddress?.address || null,
        pendingChainInitialization: solPending,
        balanceString: solDetailRes?.data?.balanceString ?? '0',
        confirmedBalanceString: solDetailRes?.data?.confirmedBalanceString ?? '0',
        spendableBalanceString: solDetailRes?.data?.spendableBalanceString ?? '0',
        tokenCoin: solDetailRes?.data?.tokens?.[solUsdcCoin] ? solUsdcCoin : solTokenCoin,
        tokenBalanceString:
          solDetailRes?.data?.tokens?.[solUsdcCoin]?.confirmedBalanceString ??
          solDetailRes?.data?.tokens?.[solTokenCoin]?.confirmedBalanceString ??
          '0',
        envVarName: splResolved.envKeyUsed || splResolved.primaryEnvKey,
        envVarConfigured: Boolean(splEnvId),
        envIdMismatch: splResolved.conflict,
        resolvedFromAutoDiscovery: !splEnvId && Boolean(solDetailRes?.data?.id),
        note: splResolved.conflictMessage || undefined,
      },
      BTC: {
        walletId: btcDetailRes?.data?.id || null,
        walletLabel: btcDetailRes?.data?.label || null,
        coin: btcCoin,
        receiveAddress: btcDetailRes?.data?.receiveAddress?.address || null,
        pendingChainInitialization: btcPending,
        balanceString: btcDetailRes?.data?.balanceString ?? '0',
        confirmedBalanceString: btcDetailRes?.data?.confirmedBalanceString ?? '0',
        spendableBalanceString: btcDetailRes?.data?.spendableBalanceString ?? '0',
        tokenCoin: null,
        tokenBalanceString: null,
        envVarName: 'BITGO_WALLET_ID_BTC',
        envVarConfigured: Boolean(btcEnvId),
        envIdMismatch: false,
        resolvedFromAutoDiscovery: !btcEnvId && Boolean(btcDetailRes?.data?.id),
      },
      ERC20: {
        walletId: ethDetailRes?.data?.id || null,
        walletLabel: ethDetailRes?.data?.label || null,
        coin: ethCoin,
        receiveAddress: ethDetailRes?.data?.receiveAddress?.address || null,
        pendingChainInitialization: ethPending,
        balanceString: ethDetailRes?.data?.balanceString ?? '0',
        confirmedBalanceString: ethDetailRes?.data?.confirmedBalanceString ?? '0',
        spendableBalanceString: ethDetailRes?.data?.spendableBalanceString ?? '0',
        tokenCoin: ethDetailRes?.data?.tokens?.[ethUsdcCoin] ? ethUsdcCoin : ethTokenCoin,
        tokenBalanceString:
          ethDetailRes?.data?.tokens?.[ethUsdcCoin]?.confirmedBalanceString ??
          ethDetailRes?.data?.tokens?.[ethTokenCoin]?.confirmedBalanceString ??
          '0',
        envVarName: ethResolved.envKeyUsed || ethResolved.primaryEnvKey,
        envVarConfigured: Boolean(ethEnvId),
        envIdMismatch: ethEnvIdMismatch || ethResolved.conflict,
        resolvedFromAutoDiscovery: !ethEnvId && Boolean(ethDetailRes?.data?.id),
        note: ethResolved.conflictMessage
          ? ethResolved.conflictMessage
          : ethEnvIdMismatch && anyEthWallet?.id
          ? `A carteira configurada (${ethEnvId}) difere da carteira hteth encontrada (${anyEthWallet.id}). Atualize ${ethResolved.envKeyUsed || ethResolved.primaryEnvKey} para alinhar derivação e monitorização.`
          : ethDetailRes?.data?.tokens?.[ethUsdcCoin]
          ? `Monitorização USDC ERC20 (${ethUsdcCoin}) ativa independentemente de USDT.`
          : 'Hoodi Testnet ativo (hteth); verifique habilitação do token hteth:tusdc para USDC ERC20.',
      },
      BEP20: {
        walletId: bscDetailRes?.data?.id || null,
        walletLabel: bscDetailRes?.data?.label || null,
        coin: bscCoin,
        receiveAddress: bscDetailRes?.data?.receiveAddress?.address || null,
        pendingChainInitialization: bscPending,
        balanceString: bscDetailRes?.data?.balanceString ?? '0',
        confirmedBalanceString: bscDetailRes?.data?.confirmedBalanceString ?? '0',
        spendableBalanceString: bscDetailRes?.data?.spendableBalanceString ?? '0',
        tokenCoin: bscTokenCoin,
        tokenBalanceString: bscDetailRes?.data?.tokens?.[bscTokenCoin]?.confirmedBalanceString ?? null,
        envVarName: 'BITGO_WALLET_ID_BSC_BEP20',
        envVarConfigured: Boolean(bscEnvId),
        envIdMismatch: false,
        resolvedFromAutoDiscovery: !bscEnvId && Boolean(bscDetailRes?.data?.id),
        note: 'tbsc (BNB) ativo em Testnet; bsc:usdt será ativado na Mainnet.',
      },
    },
    usdcErc20: (() => {
      const ethData = ethDetailRes?.ok ? ethDetailRes.data : null;
      const usdcTok = ethData?.tokens?.[ethUsdcCoin];
      const ethAddr = ethData?.receiveAddress?.address || null;
      const derivationMatches = !ethResolved.conflict && !ethEnvIdMismatch;
      const ethKnownAddresses = extractUniqueValidAddresses(
        ethAddr,
        ethAddressesRes?.ok ? ethAddressesRes.data : null,
        EVM_ADDRESS_RE,
      );
      return {
        walletId: ethData?.id || resolvedEthId || null,
        walletLabel: ethData?.label || null,
        baseCoin: ethCoin,
        tokenCoin: ethUsdcCoin,
        tokenEnabled: Boolean(usdcTok),
        receiveAddress: ethAddr,
        knownAddresses: ethKnownAddresses,
        addressValid: Boolean(ethAddr && EVM_ADDRESS_RE.test(ethAddr)),
        pendingChainInitialization: ethPending,
        balanceString: usdcTok?.balanceString ?? '0',
        confirmedBalanceString: usdcTok?.confirmedBalanceString ?? '0',
        spendableBalanceString: usdcTok?.spendableBalanceString ?? '0',
        envKeyUsed: ethResolved.envKeyUsed,
        checkedAliases: ethResolved.checkedAliases,
        aliasConflict: ethResolved.conflict,
        aliasConflictMessage: ethResolved.conflictMessage,
        derivationMatchesMonitoring: derivationMatches,
        activationGate: evaluateUsdcErc20ActivationGate({
          bitgoAuthenticated: auth.authenticated,
          walletFound: Boolean(ethData?.id),
          walletMatchesDerivationAndMonitoring: derivationMatches,
          tokenEnabled: Boolean(usdcTok),
          receiveAddress: ethAddr,
          pendingChainInitialization: ethPending,
          webhookSecretConfigured,
          tokenCoin: ethUsdcCoin,
        }),
      };
    })(),
    usdcSpl: (() => {
      const solData = solDetailRes?.ok ? solDetailRes.data : null;
      const usdcTok = solData?.tokens?.[solUsdcCoin];
      const solAddr = solData?.receiveAddress?.address || null;
      const solKnownAddresses = extractUniqueValidAddresses(
        solAddr,
        solAddressesRes?.ok ? solAddressesRes.data : null,
        SOLANA_BASE58_RE,
      );
      return {
        walletId: solData?.id || resolvedSolId || null,
        walletLabel: solData?.label || null,
        baseCoin: solCoin,
        tokenCoin: solUsdcCoin,
        tokenEnabled: Boolean(usdcTok),
        receiveAddress: solAddr,
        knownAddresses: solKnownAddresses,
        pendingChainInitialization: solPending,
        balanceString: usdcTok?.balanceString ?? '0',
        confirmedBalanceString: usdcTok?.confirmedBalanceString ?? '0',
        envKeyUsed: splResolved.envKeyUsed,
        checkedAliases: splResolved.checkedAliases,
        aliasConflict: splResolved.conflict,
        aliasConflictMessage: splResolved.conflictMessage,
        derivationMatchesMonitoring: !splResolved.conflict,
      };
    })(),
    withdrawalAuth: buildWithdrawalAuth(scopes, hasSpendPermission),
    webhooks: {
      normal: normalWebhookBase,
      policySigning: {
        ...baseEmptyPolicy,
        keysCount: policyKeysCount,
        signingEnabled: policySigningEnabled,
        status: policyStatus,
      },
    },
    networks,
    envVars,
    testedAt,
    latencyMs: Date.now() - startedAt,
    message,
    error: activationBlockers.length > 0 ? activationBlockers[0] : undefined,
  };
}

export interface EvaluatedTronDeposit {
  accepted: boolean;
  isTron: boolean;
  asset: 'TRX' | 'USDT' | null;
  networkCode: 'TRC20';
  coin: string;
  transferId: string;
  txHash: string;
  destinationAddress: string;
  destinationValid: boolean;
  bitgoState: string;
  isConfirmedByBitgo: boolean;
  creditAllowed: boolean;
  duplicateBlocked: boolean;
  idempotencyKey: string;
  reason: string;
}

/**
 * Evaluates a BitGo transfer webhook payload for TRON (ttrx, trx, ttrx:usdt, trx:usdt).
 * Validates Base58Check address format (T...), confirmation state from BitGo,
 * and idempotency keyed by coin + transferId/txHash + confirmation state.
 */
export function evaluateBitgoTronDepositEvent(params: {
  payload: Record<string, unknown>;
  expectedDestinationAddress?: string;
  skipReplayMutation?: boolean;
}): EvaluatedTronDeposit {
  const p = params.payload || {};
  const coin = String(p.coin || '').trim().toLowerCase();
  const coinMap: Record<string, 'TRX' | 'USDT'> = {
    ttrx: 'TRX',
    trx: 'TRX',
    'ttrx:usdt': 'USDT',
    'trx:usdt': 'USDT',
  };
  const asset = coinMap[coin] || null;
  const isTron = asset !== null;

  const transferObj = (p.transfer && typeof p.transfer === 'object' ? p.transfer : {}) as Record<string, unknown>;
  const transferId = String(transferObj.id || p.transfer || p.id || '').trim();
  const txHash = String(p.hash || p.txid || transferObj.txid || '').trim();
  const bitgoState = String(p.state || transferObj.state || 'unknown').trim().toLowerCase();

  let destinationAddress = String(p.destinationAddress || p.toAddress || '').trim();
  if (!destinationAddress && Array.isArray(p.entries)) {
    const incoming = p.entries.find((e) => {
      if (!e || typeof e !== 'object') return false;
      const rec = e as { wallet?: unknown; valueString?: unknown; value?: unknown };
      return Boolean(rec.wallet) && Number(rec.valueString ?? rec.value ?? 0) > 0;
    }) as { address?: string } | undefined;
    if (incoming?.address) destinationAddress = String(incoming.address).trim();
  }

  const formatValid = TRON_ADDRESS_RE.test(destinationAddress);
  const matchesExpected =
    !params.expectedDestinationAddress ||
    destinationAddress === params.expectedDestinationAddress.trim();
  const destinationValid = formatValid && matchesExpected;
  const isConfirmedByBitgo =
    bitgoState === 'confirmed' ||
    bitgoState === 'finalized' ||
    (bitgoState === 'signed' && Boolean(p.confirmedTime));

  const uniquePart = transferId || txHash;
  const baseKey = `bitgo_trc20:${coin}:${uniquePart || 'missing'}`;

  if (!isTron) {
    return {
      accepted: false,
      isTron: false,
      asset: null,
      networkCode: 'TRC20',
      coin,
      transferId,
      txHash,
      destinationAddress,
      destinationValid: false,
      bitgoState,
      isConfirmedByBitgo: false,
      creditAllowed: false,
      duplicateBlocked: false,
      idempotencyKey: baseKey,
      reason: `Ativo/rede não suportado para TRON TRC20 (${coin || 'vazio'}).`,
    };
  }

  if (!uniquePart) {
    return {
      accepted: false,
      isTron: true,
      asset,
      networkCode: 'TRC20',
      coin,
      transferId,
      txHash,
      destinationAddress,
      destinationValid,
      bitgoState,
      isConfirmedByBitgo,
      creditAllowed: false,
      duplicateBlocked: false,
      idempotencyKey: baseKey,
      reason: 'Evento TRON sem identificador único de transação (txHash ou transferId obrigatório).',
    };
  }

  const replayKey = isConfirmedByBitgo ? `${baseKey}:confirmed` : `${baseKey}:${bitgoState}`;
  const isDup = params.skipReplayMutation ? false : markAndCheckWebhookReplay(replayKey);
  if (isDup) {
    return {
      accepted: false,
      isTron: true,
      asset,
      networkCode: 'TRC20',
      coin,
      transferId,
      txHash,
      destinationAddress,
      destinationValid,
      bitgoState,
      isConfirmedByBitgo,
      creditAllowed: false,
      duplicateBlocked: true,
      idempotencyKey: replayKey,
      reason: `Depósito TRC20 duplicado bloqueado por idempotência (${replayKey}).`,
    };
  }

  if (!destinationValid) {
    return {
      accepted: true,
      isTron: true,
      asset,
      networkCode: 'TRC20',
      coin,
      transferId,
      txHash,
      destinationAddress,
      destinationValid: false,
      bitgoState,
      isConfirmedByBitgo,
      creditAllowed: false,
      duplicateBlocked: false,
      idempotencyKey: replayKey,
      reason: !formatValid
        ? 'Endereço de destino TRON inválido (esperado formato T...).'
        : 'Endereço de destino não corresponde à carteira TRON configurada.',
    };
  }

  return {
    accepted: true,
    isTron: true,
    asset,
    networkCode: 'TRC20',
    coin,
    transferId,
    txHash,
    destinationAddress,
    destinationValid: true,
    bitgoState,
    isConfirmedByBitgo,
    creditAllowed: isConfirmedByBitgo,
    duplicateBlocked: false,
    idempotencyKey: replayKey,
    reason: isConfirmedByBitgo
      ? `Depósito ${asset} (TRC20) confirmado pela BitGo (state: ${bitgoState}). Pronto para crédito atómico.`
      : `Depósito ${asset} (TRC20) detetado (state: ${bitgoState}), a aguardar confirmação final da BitGo.`,
  };
}
