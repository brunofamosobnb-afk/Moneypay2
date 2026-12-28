import {
  CustodyEnvironment,
} from './types.js';
import { markAndCheckWebhookReplay } from './security.js';
import { resolveUnifiedBitgoWalletId } from './walletResolver.js';

const BITGO_TEST_BASE_V2 = 'https://app.bitgo-test.com/api/v2';
const BITGO_PROD_BASE_V2 = 'https://app.bitgo.com/api/v2';
const BITGO_TEST_ORIGIN = 'https://app.bitgo-test.com';
const BITGO_PROD_ORIGIN = 'https://app.bitgo.com';
const FETCH_TIMEOUT_MS = 10_000;
const SOLANA_BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export type SolanaIntegrationState =
  | 'connected'
  | 'pending'
  | 'not_configured'
  | 'auth_failed'
  | 'wallet_not_found'
  | 'asset_unsupported';

export type SolanaAssetCheckState =
  | 'ready'
  | 'pending_initialization'
  | 'unsupported'
  | 'wallet_not_found'
  | 'auth_failed'
  | 'not_configured';

export interface SolanaAssetStatus {
  asset: 'SOL' | 'USDT' | 'USDC';
  bitgoCoin: string;
  supportedOnWallet: boolean;
  state: SolanaAssetCheckState;
  stateLabel: string;
  balanceString: string | null;
  confirmedBalanceString: string | null;
  spendableBalanceString: string | null;
  transferCount: number | null;
  detail: string;
}

export interface SolanaEnvVarStatus {
  name: string;
  required: boolean;
  configured: boolean;
  purpose: string;
}

export interface SolanaWebhookSummary {
  walletWebhooksSupported: boolean;
  walletWebhooksCount: number;
  walletWebhookSecretConfigured: boolean;
  walletWebhookState: 'configured' | 'not_configured' | 'error';
  walletWebhookDetail: string;
  policySigningKeyConfigured: boolean;
  policyKeysCount: number;
  policySigningEnabled: boolean;
  policyWebhookState: 'active' | 'disabled' | 'not_configured' | 'error';
  policyWebhookDetail: string;
}

export interface SolanaIntegrationReport {
  ok: boolean;
  provider: 'BitGo';
  environment: CustodyEnvironment;
  network: 'Solana';
  networkCoin: string;
  apiBaseUrl: string;
  overallState: SolanaIntegrationState;
  overallLabel: string;
  connectionStateForUi: 'connected' | 'pending_integration' | 'not_configured' | 'error';
  canActivateService: boolean;
  activationBlockers: string[];
  deployPendingSteps: string[];
  wallet: {
    found: boolean;
    autoDiscovered: boolean;
    source: 'env_pair' | 'env_base_chain' | 'auto_discovered' | 'none';
    id: string | null;
    label: string | null;
    type: string | null;
    coin: string | null;
    pendingChainInitialization: boolean | null;
    receiveAddress: string | null;
    receiveAddressValidBase58: boolean;
    tokensCount: number;
  };
  capabilities: {
    readBalance: boolean;
    readAddress: boolean;
    readTransfers: boolean;
    recentTransfersCount: number;
    withdrawalPermissionGranted: boolean;
    confirmationRule: string;
    tokenScopes: string[];
    tokenExpiresAt: string | null;
  };
  assets: {
    USDT: SolanaAssetStatus;
    SOL: SolanaAssetStatus;
    USDC: SolanaAssetStatus;
  };
  webhooks: SolanaWebhookSummary;
  envVars: SolanaEnvVarStatus[];
  testedAt: string;
  latencyMs: number;
  message: string;
  error?: string;
}

interface BitgoTokenEntry {
  balanceString?: string;
  confirmedBalanceString?: string;
  spendableBalanceString?: string;
  transferCount?: number;
}

interface BitgoWalletPayload {
  id?: string;
  label?: string;
  coin?: string;
  type?: string;
  enterprise?: string;
  deleted?: boolean;
  pendingChainInitialization?: boolean;
  balanceString?: string;
  confirmedBalanceString?: string;
  spendableBalanceString?: string;
  receiveAddress?: { id?: string; address?: string };
  tokens?: Record<string, BitgoTokenEntry>;
}

function overallLabelPt(state: SolanaIntegrationState): string {
  switch (state) {
    case 'connected':
      return 'Ligado';
    case 'pending':
      return 'Pendente';
    case 'not_configured':
      return 'Não configurado';
    case 'auth_failed':
      return 'Erro de autenticação';
    case 'wallet_not_found':
      return 'Carteira não encontrada';
    case 'asset_unsupported':
      return 'Ativo não suportado';
  }
}

function resolveBitgoRuntime(requestedEnv: CustodyEnvironment): {
  baseUrl: string;
  origin: string;
  effectiveEnv: CustodyEnvironment;
  envMismatch: boolean;
} {
  const configured = (process.env.BITGO_API_BASE_URL || '').trim().replace(/\/+$/, '');
  if (configured) {
    const isTest = configured.toLowerCase().includes('bitgo-test.com');
    const isProd = configured.toLowerCase().includes('app.bitgo.com') && !isTest;
    const effectiveEnv: CustodyEnvironment = isTest ? 'sandbox' : 'production';
    const envMismatch =
      (requestedEnv === 'production' && isTest) ||
      (requestedEnv === 'sandbox' && isProd);
    const origin = isTest ? BITGO_TEST_ORIGIN : isProd ? BITGO_PROD_ORIGIN : new URL(configured).origin;
    return { baseUrl: configured, origin, effectiveEnv, envMismatch };
  }
  const isProd = requestedEnv === 'production';
  return {
    baseUrl: isProd ? BITGO_PROD_BASE_V2 : BITGO_TEST_BASE_V2,
    origin: isProd ? BITGO_PROD_ORIGIN : BITGO_TEST_ORIGIN,
    effectiveEnv: requestedEnv,
    envMismatch: false,
  };
}

async function fetchJsonWithTimeout<T>(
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
      return { ok: false, status: res.status, data: null, errorText: text.slice(0, 220) };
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

function buildEnvVarStatuses(): SolanaEnvVarStatus[] {
  return [
    {
      name: 'BITGO_ACCESS_TOKEN',
      required: true,
      configured: Boolean(process.env.BITGO_ACCESS_TOKEN?.trim()),
      purpose: 'Autenticação server-side na API BitGo.',
    },
    {
      name: 'BITGO_ENTERPRISE_ID',
      required: true,
      configured: Boolean(process.env.BITGO_ENTERPRISE_ID?.trim()),
      purpose: 'Enterprise BitGo proprietária da carteira Solana.',
    },
    {
      name: 'BITGO_API_BASE_URL',
      required: false,
      configured: Boolean(process.env.BITGO_API_BASE_URL?.trim()),
      purpose: 'Endpoint base BitGo (predefinido: app.bitgo-test.com em Testnet).',
    },
    {
      name: 'BITGO_WALLET_ID_USDT_SPL',
      required: true,
      configured: Boolean(process.env.BITGO_WALLET_ID_USDT_SPL?.trim()),
      purpose: 'Fixa o ID da carteira Solana Testnet existente no servidor (sem duplicar no Firestore).',
    },
    {
      name: 'BITGO_WEBHOOK_SECRET',
      required: false,
      configured: Boolean(process.env.BITGO_WEBHOOK_SECRET?.trim()),
      purpose: 'Segredo HMAC-SHA256 para notificações normais de depósitos/transferências (separado de Policy Webhooks).',
    },
    {
      name: 'BITGO_WEBHOOK_SIGNING_PRIVATE_KEY_PEM',
      required: false,
      configured: Boolean(process.env.BITGO_WEBHOOK_SIGNING_PRIVATE_KEY_PEM?.trim()),
      purpose: 'Chave privada Ed25519 persistente para Policy Webhooks (separada do Webhook Secret de notificações).',
    },
  ];
}

function emptyAssetStatus(
  asset: 'SOL' | 'USDT' | 'USDC',
  bitgoCoin: string,
  state: SolanaAssetCheckState,
  detail: string,
): SolanaAssetStatus {
  const labelMap: Record<SolanaAssetCheckState, string> = {
    ready: 'Pronto',
    pending_initialization: 'Pendente de inicialização on-chain',
    unsupported: 'Ativo não suportado',
    wallet_not_found: 'Carteira não encontrada',
    auth_failed: 'Erro de autenticação',
    not_configured: 'Não configurado',
  };
  return {
    asset,
    bitgoCoin,
    supportedOnWallet: false,
    state,
    stateLabel: labelMap[state],
    balanceString: null,
    confirmedBalanceString: null,
    spendableBalanceString: null,
    transferCount: null,
    detail,
  };
}

/**
 * Performs a real, read-only end-to-end inspection of the existing BitGo Solana (SPL) wallet.
 * - Never creates wallets.
 * - Never modifies balances or accounts.
 * - Never touches the OFC Main Account wallet.
 * - Never requires SOLANA_RPC_URL or a second Solana provider.
 * - Evaluates SOL, USDT (SPL), and USDC (SPL) individually.
 * - Keeps Wallet Notification Webhooks strictly separate from Policy Webhook Signing Keys.
 */
export async function inspectBitgoSolanaIntegration(
  requestedEnv: CustodyEnvironment = 'sandbox',
): Promise<SolanaIntegrationReport> {
  const startedAt = Date.now();
  const testedAt = new Date().toISOString();
  const runtime = resolveBitgoRuntime(requestedEnv);
  const env = runtime.effectiveEnv;
  const networkCoin = env === 'production' ? 'sol' : 'tsol';
  const usdtCoin = `${networkCoin}:usdt`;
  const usdcCoin = `${networkCoin}:usdc`;

  const token = process.env.BITGO_ACCESS_TOKEN?.trim() || '';
  const enterpriseId = process.env.BITGO_ENTERPRISE_ID?.trim() || '';
  const envVars = buildEnvVarStatuses();

  const baseEmptyWebhooks: SolanaWebhookSummary = {
    walletWebhooksSupported: false,
    walletWebhooksCount: 0,
    walletWebhookSecretConfigured: Boolean(process.env.BITGO_WEBHOOK_SECRET?.trim()),
    walletWebhookState: 'not_configured',
    walletWebhookDetail: 'Não verificado.',
    policySigningKeyConfigured: Boolean(process.env.BITGO_WEBHOOK_SIGNING_PRIVATE_KEY_PEM?.trim()),
    policyKeysCount: 0,
    policySigningEnabled: false,
    policyWebhookState: 'not_configured',
    policyWebhookDetail: 'Não verificado.',
  };

  if (!token) {
    return {
      ok: false,
      provider: 'BitGo',
      environment: env,
      network: 'Solana',
      networkCoin,
      apiBaseUrl: runtime.baseUrl,
      overallState: 'not_configured',
      overallLabel: overallLabelPt('not_configured'),
      connectionStateForUi: 'not_configured',
      canActivateService: false,
      activationBlockers: ['BITGO_ACCESS_TOKEN ausente no servidor.'],
      deployPendingSteps: [],
      wallet: {
        found: false,
        autoDiscovered: false,
        source: 'none',
        id: null,
        label: null,
        type: null,
        coin: null,
        pendingChainInitialization: null,
        receiveAddress: null,
        receiveAddressValidBase58: false,
        tokensCount: 0,
      },
      capabilities: {
        readBalance: false,
        readAddress: false,
        readTransfers: false,
        recentTransfersCount: 0,
        withdrawalPermissionGranted: false,
        confirmationRule: 'Finalidade Solana gerida pela BitGo (state: confirmed). Não utiliza 32 blocos EVM.',
        tokenScopes: [],
        tokenExpiresAt: null,
      },
      assets: {
        USDT: emptyAssetStatus('USDT', usdtCoin, 'not_configured', 'Aguarda BITGO_ACCESS_TOKEN no servidor.'),
        SOL: emptyAssetStatus('SOL', networkCoin, 'not_configured', 'Aguarda BITGO_ACCESS_TOKEN no servidor.'),
        USDC: emptyAssetStatus('USDC', usdcCoin, 'not_configured', 'Aguarda BITGO_ACCESS_TOKEN no servidor.'),
      },
      webhooks: baseEmptyWebhooks,
      envVars,
      testedAt,
      latencyMs: Date.now() - startedAt,
      message: 'Integração Solana (SPL) não configurada: BITGO_ACCESS_TOKEN ausente no servidor.',
      error: 'Configure BITGO_ACCESS_TOKEN nas variáveis seguras do servidor.',
    };
  }

  // 1) Authenticate session & verify scopes
  const sessionRes = await fetchJsonWithTimeout<{
    session?: { scope?: string[]; expires?: string };
  }>(`${runtime.baseUrl}/user/session`, token);

  if (!sessionRes.ok) {
    const isAuth = sessionRes.status === 401 || sessionRes.status === 403;
    const state: SolanaIntegrationState = isAuth ? 'auth_failed' : 'pending';
    const msg = isAuth
      ? `Erro de autenticação na BitGo (${runtime.baseUrl}, HTTP ${sessionRes.status}). Verifique BITGO_ACCESS_TOKEN e o ambiente.`
      : `Falha temporária ao contactar a API BitGo (HTTP ${sessionRes.status || 'rede'}).`;
    return {
      ok: false,
      provider: 'BitGo',
      environment: env,
      network: 'Solana',
      networkCoin,
      apiBaseUrl: runtime.baseUrl,
      overallState: state,
      overallLabel: overallLabelPt(state),
      connectionStateForUi: 'error',
      canActivateService: false,
      activationBlockers: [msg],
      deployPendingSteps: [],
      wallet: {
        found: false,
        autoDiscovered: false,
        source: 'none',
        id: null,
        label: null,
        type: null,
        coin: null,
        pendingChainInitialization: null,
        receiveAddress: null,
        receiveAddressValidBase58: false,
        tokensCount: 0,
      },
      capabilities: {
        readBalance: false,
        readAddress: false,
        readTransfers: false,
        recentTransfersCount: 0,
        withdrawalPermissionGranted: false,
        confirmationRule: 'Finalidade Solana gerida pela BitGo (state: confirmed). Não utiliza 32 blocos EVM.',
        tokenScopes: [],
        tokenExpiresAt: null,
      },
      assets: {
        USDT: emptyAssetStatus('USDT', usdtCoin, isAuth ? 'auth_failed' : 'not_configured', msg),
        SOL: emptyAssetStatus('SOL', networkCoin, isAuth ? 'auth_failed' : 'not_configured', msg),
        USDC: emptyAssetStatus('USDC', usdcCoin, isAuth ? 'auth_failed' : 'not_configured', msg),
      },
      webhooks: baseEmptyWebhooks,
      envVars,
      testedAt,
      latencyMs: Date.now() - startedAt,
      message: msg,
      error: sessionRes.errorText || msg,
    };
  }

  const tokenScopes = Array.isArray(sessionRes.data?.session?.scope) ? sessionRes.data!.session!.scope! : [];
  const tokenExpiresAt = sessionRes.data?.session?.expires || null;
  const withdrawalPermissionGranted = tokenScopes.includes('wallet_spend_all') || tokenScopes.includes('wallet_spend');

  // 2) Resolve existing Solana wallet ID strictly via unified resolver (matches bitgoAdapter derivation 1:1)
  const unifiedSol = resolveUnifiedBitgoWalletId({ asset: 'USDC', networkCode: 'SPL', env: process.env });
  let targetWalletId = unifiedSol.walletId;
  let source: 'env_pair' | 'env_base_chain' | 'auto_discovered' | 'none' =
    unifiedSol.source === 'env_pair'
      ? 'env_pair'
      : unifiedSol.source === 'env_base_chain' || unifiedSol.source === 'env_alias'
        ? 'env_base_chain'
        : 'none';

  if (!targetWalletId) {
    const listQuery = new URLSearchParams({ limit: '25', allTokens: 'true' });
    if (enterpriseId) listQuery.set('enterprise', enterpriseId);
    const listRes = await fetchJsonWithTimeout<{ wallets?: BitgoWalletPayload[] }>(
      `${runtime.baseUrl}/${networkCoin}/wallet?${listQuery.toString()}`,
      token,
    );
    const candidates = (listRes.data?.wallets || []).filter(
      (w) => !w.deleted && String(w.coin || '').toLowerCase() === networkCoin && w.id,
    );
    const withUsdt = candidates.find((w) => Boolean(w.tokens && w.tokens[usdtCoin]));
    const picked = withUsdt || candidates[0];
    if (picked?.id) {
      targetWalletId = picked.id;
      source = 'auto_discovered';
    }
  }

  if (!targetWalletId) {
    const msg = `Nenhuma carteira Solana (${networkCoin}) encontrada na BitGo ${env === 'sandbox' ? 'Testnet' : 'Produção'}.`;
    return {
      ok: false,
      provider: 'BitGo',
      environment: env,
      network: 'Solana',
      networkCoin,
      apiBaseUrl: runtime.baseUrl,
      overallState: 'wallet_not_found',
      overallLabel: overallLabelPt('wallet_not_found'),
      connectionStateForUi: 'error',
      canActivateService: false,
      activationBlockers: [msg],
      deployPendingSteps: [],
      wallet: {
        found: false,
        autoDiscovered: false,
        source: 'none',
        id: null,
        label: null,
        type: null,
        coin: null,
        pendingChainInitialization: null,
        receiveAddress: null,
        receiveAddressValidBase58: false,
        tokensCount: 0,
      },
      capabilities: {
        readBalance: false,
        readAddress: false,
        readTransfers: false,
        recentTransfersCount: 0,
        withdrawalPermissionGranted,
        confirmationRule: 'Finalidade Solana gerida pela BitGo (state: confirmed). Não utiliza 32 blocos EVM.',
        tokenScopes,
        tokenExpiresAt,
      },
      assets: {
        USDT: emptyAssetStatus('USDT', usdtCoin, 'wallet_not_found', msg),
        SOL: emptyAssetStatus('SOL', networkCoin, 'wallet_not_found', msg),
        USDC: emptyAssetStatus('USDC', usdcCoin, 'wallet_not_found', msg),
      },
      webhooks: baseEmptyWebhooks,
      envVars,
      testedAt,
      latencyMs: Date.now() - startedAt,
      message: msg,
      error: 'Configure BITGO_WALLET_ID_USDT_SPL nos segredos do servidor.',
    };
  }

  // 3) Query wallet details (with allTokens=true), transfers, wallet webhooks, and Policy webhooks in parallel
  const [walletRes, transfersRes, walletWebhooksRes, policyKeysRes, policySettingsRes] = await Promise.all([
    fetchJsonWithTimeout<BitgoWalletPayload>(
      `${runtime.baseUrl}/${networkCoin}/wallet/${encodeURIComponent(targetWalletId)}?allTokens=true`,
      token,
    ),
    fetchJsonWithTimeout<{ transfers?: Array<Record<string, unknown>> }>(
      `${runtime.baseUrl}/${networkCoin}/wallet/${encodeURIComponent(targetWalletId)}/transfer?limit=5`,
      token,
    ),
    fetchJsonWithTimeout<{ webhooks?: Array<Record<string, unknown>> }>(
      `${runtime.baseUrl}/${networkCoin}/wallet/${encodeURIComponent(targetWalletId)}/webhooks`,
      token,
    ),
    enterpriseId
      ? fetchJsonWithTimeout<{ keys?: Array<Record<string, unknown>> }>(
          `${runtime.origin}/api/policy/v1/enterprises/${encodeURIComponent(enterpriseId)}/webhooks/keys`,
          token,
        )
      : Promise.resolve({ ok: false, status: 0, data: null as { keys?: Array<Record<string, unknown>> } | null }),
    enterpriseId
      ? fetchJsonWithTimeout<{ signingEnabled?: boolean; status?: string }>(
          `${runtime.origin}/api/policy/v1/enterprises/${encodeURIComponent(enterpriseId)}/webhooks/settings`,
          token,
        )
      : Promise.resolve({ ok: false, status: 0, data: null as { signingEnabled?: boolean; status?: string } | null }),
  ]);

  if (!walletRes.ok || !walletRes.data?.id) {
    const isAuth = walletRes.status === 401 || walletRes.status === 403;
    const state: SolanaIntegrationState = isAuth ? 'auth_failed' : 'wallet_not_found';
    const msg = isAuth
      ? `Sem permissão para consultar a carteira ${targetWalletId} na BitGo (HTTP ${walletRes.status}).`
      : `Carteira Solana ${targetWalletId} não encontrada na BitGo ${env === 'sandbox' ? 'Testnet' : 'Produção'} (HTTP ${walletRes.status}).`;
    return {
      ok: false,
      provider: 'BitGo',
      environment: env,
      network: 'Solana',
      networkCoin,
      apiBaseUrl: runtime.baseUrl,
      overallState: state,
      overallLabel: overallLabelPt(state),
      connectionStateForUi: 'error',
      canActivateService: false,
      activationBlockers: [msg],
      deployPendingSteps: [],
      wallet: {
        found: false,
        autoDiscovered: source === 'auto_discovered',
        source,
        id: targetWalletId,
        label: null,
        type: null,
        coin: null,
        pendingChainInitialization: null,
        receiveAddress: null,
        receiveAddressValidBase58: false,
        tokensCount: 0,
      },
      capabilities: {
        readBalance: false,
        readAddress: false,
        readTransfers: false,
        recentTransfersCount: 0,
        withdrawalPermissionGranted,
        confirmationRule: 'Finalidade Solana gerida pela BitGo (state: confirmed). Não utiliza 32 blocos EVM.',
        tokenScopes,
        tokenExpiresAt,
      },
      assets: {
        USDT: emptyAssetStatus('USDT', usdtCoin, isAuth ? 'auth_failed' : 'wallet_not_found', msg),
        SOL: emptyAssetStatus('SOL', networkCoin, isAuth ? 'auth_failed' : 'wallet_not_found', msg),
        USDC: emptyAssetStatus('USDC', usdcCoin, isAuth ? 'auth_failed' : 'wallet_not_found', msg),
      },
      webhooks: baseEmptyWebhooks,
      envVars,
      testedAt,
      latencyMs: Date.now() - startedAt,
      message: msg,
      error: walletRes.errorText || msg,
    };
  }

  const w = walletRes.data;
  const tokens = w.tokens || {};
  const tokenKeys = Object.keys(tokens);
  const receiveAddress = w.receiveAddress?.address || null;
  const receiveAddressValidBase58 = Boolean(receiveAddress && SOLANA_BASE58_RE.test(receiveAddress));
  const pendingInit = Boolean(w.pendingChainInitialization);

  // 4) Validate SOL, USDT SPL, and USDC SPL INDIVIDUALLY
  const solStatus: SolanaAssetStatus = {
    asset: 'SOL',
    bitgoCoin: networkCoin,
    supportedOnWallet: String(w.coin || '').toLowerCase() === networkCoin,
    state: pendingInit ? 'pending_initialization' : 'ready',
    stateLabel: pendingInit ? 'Pendente (inicialização on-chain)' : 'Pronto',
    balanceString: w.balanceString ?? '0',
    confirmedBalanceString: w.confirmedBalanceString ?? '0',
    spendableBalanceString: w.spendableBalanceString ?? '0',
    transferCount: Array.isArray(transfersRes.data?.transfers) ? transfersRes.data!.transfers!.length : null,
    detail: pendingInit
      ? 'Carteira tsol ativa na BitGo com endereço base válido, mas a aguardar inicialização on-chain para novos endereços derivados.'
      : `Ativo nativo ${networkCoin} disponível na carteira com consulta de saldo confirmada.`,
  };

  const evaluateSplToken = (asset: 'USDT' | 'USDC', coinKey: string): SolanaAssetStatus => {
    const entry = tokens[coinKey];
    if (!entry) {
      return emptyAssetStatus(
        asset,
        coinKey,
        'unsupported',
        `Token ${coinKey} não encontrado na lista de tokens habilitados desta carteira Solana.`,
      );
    }
    return {
      asset,
      bitgoCoin: coinKey,
      supportedOnWallet: true,
      state: pendingInit ? 'pending_initialization' : 'ready',
      stateLabel: pendingInit ? 'Habilitado (aguarda init on-chain)' : 'Pronto',
      balanceString: entry.balanceString ?? '0',
      confirmedBalanceString: entry.confirmedBalanceString ?? '0',
      spendableBalanceString: entry.spendableBalanceString ?? '0',
      transferCount: typeof entry.transferCount === 'number' ? entry.transferCount : 0,
      detail: pendingInit
        ? `Token ${coinKey} habilitado na carteira (${entry.confirmedBalanceString ?? '0'} confirmado). Geração de novos endereços derivados aguarda inicialização on-chain.`
        : `Token ${coinKey} habilitado e consultável na carteira Solana.`,
    };
  };

  const usdtStatus = evaluateSplToken('USDT', usdtCoin);
  const usdcStatus = evaluateSplToken('USDC', usdcCoin);

  // 5) Separate Wallet Notification Webhooks vs Policy Webhook Signing Keys
  const walletWebhooksCount = Array.isArray(walletWebhooksRes.data?.webhooks)
    ? walletWebhooksRes.data!.webhooks!.length
    : 0;
  const walletSecretConfigured = Boolean(process.env.BITGO_WEBHOOK_SECRET?.trim());
  const walletWebhookState: SolanaWebhookSummary['walletWebhookState'] = !walletWebhooksRes.ok
    ? 'error'
    : walletSecretConfigured && walletWebhooksCount > 0
    ? 'configured'
    : 'not_configured';

  const walletWebhookDetail = !walletWebhooksRes.ok
    ? `Não foi possível consultar webhooks da carteira (HTTP ${walletWebhooksRes.status}).`
    : walletWebhookState === 'configured'
    ? `${walletWebhooksCount} webhook(s) registado(s) e BITGO_WEBHOOK_SECRET presente no servidor.`
    : !walletSecretConfigured && walletWebhooksCount === 0
    ? 'Não configurado: BITGO_WEBHOOK_SECRET ausente no servidor e 0 webhooks registados na carteira tsol.'
    : !walletSecretConfigured
    ? `${walletWebhooksCount} webhook(s) na carteira, mas BITGO_WEBHOOK_SECRET ausente no servidor.`
    : 'BITGO_WEBHOOK_SECRET presente no servidor, mas 0 webhooks registados nesta carteira BitGo.';

  const policyKeysCount = Array.isArray(policyKeysRes.data?.keys) ? policyKeysRes.data!.keys!.length : 0;
  const policySigningEnabled = Boolean(policySettingsRes.data?.signingEnabled);
  const policyPrivateKeySet = Boolean(process.env.BITGO_WEBHOOK_SIGNING_PRIVATE_KEY_PEM?.trim());
  const policyWebhookState: SolanaWebhookSummary['policyWebhookState'] = !policySettingsRes.ok
    ? 'error'
    : policySigningEnabled && policyKeysCount > 0 && policyPrivateKeySet
    ? 'active'
    : policyKeysCount > 0 || policyPrivateKeySet
    ? 'disabled'
    : 'not_configured';

  const policyWebhookDetail = !policySettingsRes.ok
    ? `Policy API indisponível (HTTP ${policySettingsRes.status || 0}).`
    : policyWebhookState === 'active'
    ? `Ativo (${policyKeysCount} chave(s) registada(s), signingEnabled: true).`
    : `signingEnabled: ${policySigningEnabled ? 'true' : 'false'}, ${policyKeysCount} chave(s) registada(s), chave privada persistente: ${policyPrivateKeySet ? 'sim' : 'não'}.`;

  // 6) Honest activation gate & overall state
  const activationBlockers: string[] = [];
  const deployPendingSteps: string[] = [];
  if (runtime.envMismatch) {
    activationBlockers.push('Incompatibilidade entre BITGO_API_BASE_URL e o ambiente selecionado.');
  }
  if (!usdtStatus.supportedOnWallet) {
    activationBlockers.push(`Token ${usdtCoin} não suportado nesta carteira.`);
  }
  if (source === 'auto_discovered') {
    activationBlockers.push(
      `Defina BITGO_WALLET_ID_USDT_SPL=${w.id} nos segredos do servidor para fixar esta carteira.`,
    );
  }
  if (pendingInit) {
    activationBlockers.push('Carteira Solana aguarda conclusão da inicialização on-chain na BitGo (HTTP 202 em POST /address).');
  }
  if (walletWebhookState !== 'configured') {
    if (env === 'production') {
      activationBlockers.push('Webhook de notificações de depósitos obrigatório em Produção (BITGO_WEBHOOK_SECRET e registo na carteira sol).');
    } else {
      deployPendingSteps.push('Registo de webhooks e BITGO_WEBHOOK_SECRET pendentes apenas para o momento do deploy público (URL HTTPS definitivo).');
    }
  }

  let overallState: SolanaIntegrationState;
  if (!usdtStatus.supportedOnWallet) {
    overallState = 'asset_unsupported';
  } else if (activationBlockers.length === 0) {
    overallState = 'connected';
  } else {
    overallState = 'pending';
  }

  const connectionStateForUi: SolanaIntegrationReport['connectionStateForUi'] =
    overallState === 'connected'
      ? 'connected'
      : overallState === 'asset_unsupported'
      ? 'error'
      : 'pending_integration';

  const message =
    overallState === 'connected'
      ? env === 'production'
        ? `Solana (SPL) ligado automaticamente à carteira BitGo ${w.id} (${usdtCoin}, ${networkCoin}, ${usdcCoin}).`
        : `Solana (SPL) ativo e inicializado em Testnet na carteira BitGo ${w.id} (${usdtCoin}, ${networkCoin}, ${usdcCoin}).${deployPendingSteps.length ? ' Registo de webhook pendente apenas para o deploy público (HTTPS).' : ''}`
      : overallState === 'asset_unsupported'
      ? `Carteira Solana (${w.id}) encontrada, mas o token ${usdtCoin} não está habilitado.`
      : `Carteira Solana BitGo (${w.id}) reconhecida automaticamente (${usdtStatus.supportedOnWallet ? 'USDT' : ''}${usdcStatus.supportedOnWallet ? '/USDC' : ''}/SOL validados). Pendente: ${activationBlockers.length} requisito(s).`;

  return {
    ok: usdtStatus.supportedOnWallet && !runtime.envMismatch,
    provider: 'BitGo',
    environment: env,
    network: 'Solana',
    networkCoin,
    apiBaseUrl: runtime.baseUrl,
    overallState,
    overallLabel: overallState === 'connected' && env === 'sandbox' ? 'Ativo em Testnet' : overallLabelPt(overallState),
    connectionStateForUi,
    canActivateService: activationBlockers.length === 0,
    activationBlockers,
    deployPendingSteps,
    wallet: {
      found: true,
      autoDiscovered: source === 'auto_discovered',
      source,
      id: w.id || null,
      label: w.label || null,
      type: w.type || null,
      coin: w.coin || null,
      pendingChainInitialization: pendingInit,
      receiveAddress,
      receiveAddressValidBase58,
      tokensCount: tokenKeys.length,
    },
    capabilities: {
      readBalance: true,
      readAddress: receiveAddressValidBase58,
      readTransfers: transfersRes.ok,
      recentTransfersCount: Array.isArray(transfersRes.data?.transfers) ? transfersRes.data!.transfers!.length : 0,
      withdrawalPermissionGranted,
      confirmationRule:
        'Finalidade Solana gerida pela BitGo (state: confirmed / confirmedTime). Não aplica 32 confirmações EVM.',
      tokenScopes,
      tokenExpiresAt,
    },
    assets: {
      USDT: usdtStatus,
      SOL: solStatus,
      USDC: usdcStatus,
    },
    webhooks: {
      walletWebhooksSupported: walletWebhooksRes.ok,
      walletWebhooksCount,
      walletWebhookSecretConfigured: walletSecretConfigured,
      walletWebhookState,
      walletWebhookDetail,
      policySigningKeyConfigured: policyPrivateKeySet,
      policyKeysCount,
      policySigningEnabled,
      policyWebhookState,
      policyWebhookDetail,
    },
    envVars,
    testedAt,
    latencyMs: Date.now() - startedAt,
    message,
  };
}

export interface EvaluatedSolanaDeposit {
  accepted: boolean;
  isSolana: boolean;
  asset: 'SOL' | 'USDT' | 'USDC' | null;
  networkCode: 'SPL';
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
 * Evaluates a BitGo transfer webhook payload for Solana (tsol, tsol:usdt, tsol:usdc, sol, sol:usdt, sol:usdc).
 * - Enforces Solana confirmation state from BitGo (NEVER EVM 32-block rule).
 * - Validates destination address format and (optionally) matches against known wallet receiveAddress.
 * - Enforces idempotency using transferId / txHash / coin.
 */
export function evaluateBitgoSolanaDepositEvent(params: {
  payload: Record<string, unknown>;
  expectedDestinationAddress?: string;
  skipReplayMutation?: boolean;
}): EvaluatedSolanaDeposit {
  const p = params.payload || {};
  const coin = String(p.coin || '').trim().toLowerCase();
  const coinMap: Record<string, 'SOL' | 'USDT' | 'USDC'> = {
    tsol: 'SOL',
    sol: 'SOL',
    'tsol:usdt': 'USDT',
    'sol:usdt': 'USDT',
    'tsol:usdc': 'USDC',
    'sol:usdc': 'USDC',
  };
  const asset = coinMap[coin] || null;
  const isSolana = asset !== null;

  const transferObj = (p.transfer && typeof p.transfer === 'object' ? p.transfer : {}) as Record<string, unknown>;
  const transferId = String(transferObj.id || p.transfer || p.id || '').trim();
  const txHash = String(p.hash || p.txid || transferObj.txid || '').trim();
  const bitgoState = String(p.state || transferObj.state || 'unknown').trim().toLowerCase();

  // Extract destination address from explicit field or positive receive output/entry
  let destinationAddress = String(p.destinationAddress || p.toAddress || '').trim();
  if (!destinationAddress && Array.isArray(p.entries)) {
    const incomingEntry = p.entries.find((e) => {
      if (!e || typeof e !== 'object') return false;
      const rec = e as { wallet?: unknown; valueString?: unknown; value?: unknown };
      const val = Number(rec.valueString ?? rec.value ?? 0);
      return Boolean(rec.wallet) && val > 0;
    }) as { address?: string } | undefined;
    if (incomingEntry?.address) destinationAddress = String(incomingEntry.address).trim();
  }

  const formatValid = SOLANA_BASE58_RE.test(destinationAddress);
  const matchesExpected =
    !params.expectedDestinationAddress ||
    destinationAddress === params.expectedDestinationAddress.trim();
  const destinationValid = formatValid && matchesExpected;

  // BitGo Solana confirmation uses explicit finalized/confirmed state — NOT 32 EVM blocks
  const isConfirmedByBitgo =
    bitgoState === 'confirmed' ||
    bitgoState === 'finalized' ||
    bitgoState === 'signed' && Boolean(p.confirmedTime);

  const uniquePart = transferId || txHash;
  const idempotencyKey = `bitgo_spl:${coin}:${uniquePart || 'missing'}`;

  if (!isSolana) {
    return {
      accepted: false,
      isSolana: false,
      asset: null,
      networkCode: 'SPL',
      coin,
      transferId,
      txHash,
      destinationAddress,
      destinationValid: false,
      bitgoState,
      isConfirmedByBitgo: false,
      creditAllowed: false,
      duplicateBlocked: false,
      idempotencyKey,
      reason: `Ativo/rede não suportado para Solana SPL (${coin || 'vazio'}).`,
    };
  }

  if (!uniquePart) {
    return {
      accepted: false,
      isSolana: true,
      asset,
      networkCode: 'SPL',
      coin,
      transferId,
      txHash,
      destinationAddress,
      destinationValid,
      bitgoState,
      isConfirmedByBitgo,
      creditAllowed: false,
      duplicateBlocked: false,
      idempotencyKey,
      reason: 'Evento sem identificador único de transação (txHash ou transferId obrigatório para idempotência).',
    };
  }

  // Only mark confirmed state in its own key so an earlier unconfirmed notification
  // does not block the subsequent confirmed notification for the same transfer!
  const replayKey = isConfirmedByBitgo ? `${idempotencyKey}:confirmed` : `${idempotencyKey}:${bitgoState}`;
  const isDup = params.skipReplayMutation ? false : markAndCheckWebhookReplay(replayKey);
  if (isDup) {
    return {
      accepted: false,
      isSolana: true,
      asset,
      networkCode: 'SPL',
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
      reason: `Depósito duplicado bloqueado por idempotência (${replayKey}).`,
    };
  }

  if (!destinationValid) {
    return {
      accepted: true,
      isSolana: true,
      asset,
      networkCode: 'SPL',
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
        ? 'Endereço de destino Solana inválido (Base58).'
        : 'Endereço de destino não corresponde à carteira Solana configurada.',
    };
  }

  return {
    accepted: true,
    isSolana: true,
    asset,
    networkCode: 'SPL',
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
      ? `Depósito ${asset} (SPL) confirmado pela BitGo (state: ${bitgoState}). Pronto para crédito atómico.`
      : `Depósito ${asset} (SPL) detetado (state: ${bitgoState}), a aguardar confirmação final da BitGo antes de creditar saldo.`,
  };
}
