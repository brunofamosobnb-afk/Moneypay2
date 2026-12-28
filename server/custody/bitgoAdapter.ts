import {
  AddressGenerationResult,
  ConnectionTestResult,
  CustodyEnvironment,
  CustodyProviderAdapter,
  ProviderConfigStatus,
  SupportedAssetNetworkPair,
  WalletBalanceQueryResult,
  WalletDiagnosticCheck,
  WalletDiagnosticResult,
} from './types.js';
import { validateAllowedHttpsUrl, verifyHmacSha256Hex } from './security.js';
import { resolveUnifiedBitgoWalletId } from './walletResolver.js';

const BITGO_PROD_URL = 'https://app.bitgo.com/api/v2';
const BITGO_SANDBOX_URL = 'https://app.bitgo-test.com/api/v2';
const FETCH_TIMEOUT_MS = 10_000;

interface BitgoCoinInfo {
  baseCoin: string;
  tokenCoin?: string;
  isToken: boolean;
  /** Solana SPL tokens share the parent SOL/TSOL wallet container on BitGo. */
  usesParentWalletContainer: boolean;
}

interface BitgoTokenBalanceEntry {
  balanceString?: string;
  confirmedBalanceString?: string;
  spendableBalanceString?: string;
  balance?: number;
}

interface BitgoWalletResponse {
  id?: string;
  coin?: string;
  label?: string;
  type?: string;
  enterprise?: string;
  balanceString?: string;
  confirmedBalanceString?: string;
  spendableBalanceString?: string;
  receiveAddress?: { id?: string; address?: string; memo?: string; tag?: string };
  tokens?: Record<string, BitgoTokenBalanceEntry>;
}

interface BitgoErrorBody {
  error?: string;
  name?: string;
  message?: string;
}

function detectConfiguredEnv(baseUrl: string): CustodyEnvironment | 'custom' {
  try {
    const host = new URL(baseUrl).hostname.toLowerCase();
    if (host === 'app.bitgo-test.com' || host.includes('bitgo-test.com')) return 'sandbox';
    if (host === 'app.bitgo.com') return 'production';
    return 'custom';
  } catch {
    return 'custom';
  }
}

function resolveBitgoEndpoint(requestedEnv: CustodyEnvironment): {
  baseUrl: string;
  configuredEnv: CustodyEnvironment | 'custom';
  envMismatch: boolean;
  error?: string;
} {
  const override = process.env.BITGO_API_BASE_URL?.trim();
  if (override) {
    const check = validateAllowedHttpsUrl(override);
    if (!check.valid || !check.url) {
      return {
        baseUrl: requestedEnv === 'production' ? BITGO_PROD_URL : BITGO_SANDBOX_URL,
        configuredEnv: 'custom',
        envMismatch: false,
        error: check.reason || 'BITGO_API_BASE_URL inválido ou bloqueado pela política de segurança.',
      };
    }
    const cleanUrl = check.url.origin + check.url.pathname.replace(/\/+$/, '');
    const configuredEnv = detectConfiguredEnv(cleanUrl);
    if (configuredEnv !== 'custom' && configuredEnv !== requestedEnv) {
      return {
        baseUrl: cleanUrl,
        configuredEnv,
        envMismatch: true,
        error:
          configuredEnv === 'sandbox'
            ? 'Incompatibilidade de ambiente: BITGO_API_BASE_URL aponta para Sandbox (app.bitgo-test.com), mas a aplicação está a pedir Produção.'
            : 'Incompatibilidade de ambiente: BITGO_API_BASE_URL aponta para Produção (app.bitgo.com), mas a aplicação está a pedir Sandbox.',
      };
    }
    return { baseUrl: cleanUrl, configuredEnv, envMismatch: false };
  }

  return {
    baseUrl: requestedEnv === 'production' ? BITGO_PROD_URL : BITGO_SANDBOX_URL,
    configuredEnv: requestedEnv,
    envMismatch: false,
  };
}

function getBitgoCoinInfo(pair: SupportedAssetNetworkPair, env: CustodyEnvironment): BitgoCoinInfo {
  const rawCoin = env === 'production' ? pair.bitgoCoinProd : pair.bitgoCoinSandbox;
  const isToken = rawCoin.includes(':');
  const baseCoin = isToken ? rawCoin.split(':')[0] : rawCoin;
  const usesParentWalletContainer =
    (pair.networkCode === 'SPL' ||
      pair.networkCode === 'TRC20' ||
      pair.networkCode === 'ERC20' ||
      pair.networkCode === 'BEP20') &&
    isToken;
  return {
    baseCoin,
    tokenCoin: isToken ? rawCoin : undefined,
    isToken,
    usesParentWalletContainer,
  };
}

function resolveBitgoWalletId(
  pair: SupportedAssetNetworkPair,
  explicitWalletId?: string,
): {
  walletId: string;
  source: 'request_param' | 'env_pair' | 'env_base_chain' | 'none';
  envKeyChecked: string;
  conflict: boolean;
  conflictMessage: string | null;
} {
  const unified = resolveUnifiedBitgoWalletId({
    asset: pair.asset,
    networkCode: pair.networkCode,
    explicitWalletId,
    env: process.env,
  });
  const mappedSource: 'request_param' | 'env_pair' | 'env_base_chain' | 'none' =
    unified.source === 'env_alias' ? 'env_base_chain' : unified.source;
  return {
    walletId: unified.walletId,
    source: mappedSource,
    envKeyChecked: unified.envKeyUsed && unified.envKeyUsed !== unified.primaryEnvKey
      ? `${unified.primaryEnvKey} (alias: ${unified.envKeyUsed})`
      : unified.primaryEnvKey,
    conflict: unified.conflict,
    conflictMessage: unified.conflictMessage,
  };
}

async function discoverFirstActiveWalletId(baseUrl: string, coin: string, token: string): Promise<string> {
  const enterpriseId = process.env.BITGO_ENTERPRISE_ID?.trim();
  const q = new URLSearchParams({ limit: '10' });
  if (enterpriseId) q.set('enterprise', enterpriseId);
  const res = await bitgoGetJson<{ wallets?: Array<BitgoWalletResponse & { deleted?: boolean }> }>(
    `${baseUrl}/${encodeURIComponent(coin)}/wallet?${q.toString()}`,
    token,
  );
  const found = (res.data?.wallets || []).find((w) => !w.deleted && w.id);
  return found?.id ? String(found.id) : '';
}

function describeBitgoHttpError(status: number, body: BitgoErrorBody | null, context: string): {
  code: string;
  message: string;
} {
  const apiDetail = [body?.name, body?.error || body?.message].filter(Boolean).join(': ');
  const suffix = apiDetail ? ` (${apiDetail})` : '';

  if (status === 401) {
    return {
      code: 'auth_failed',
      message: `Falha de autenticação na BitGo ao ${context}: token inválido, expirado ou pertencente a outro ambiente (HTTP 401)${suffix}.`,
    };
  }
  if (status === 403) {
    return {
      code: 'permission_denied',
      message: `Acesso recusado pela BitGo ao ${context}: verifique as permissões/scopes do BITGO_ACCESS_TOKEN e restrição de IP (HTTP 403)${suffix}.`,
    };
  }
  if (status === 404) {
    return {
      code: 'not_found',
      message: `Recurso não encontrado na BitGo ao ${context}: confirme o ID da carteira, a moeda/rede e o ambiente Sandbox vs Produção (HTTP 404)${suffix}.`,
    };
  }
  if (status === 400 && (body?.name === 'CoinUnsupported' || /unsupported/i.test(apiDetail))) {
    return {
      code: 'coin_unsupported',
      message: `Moeda/rede não suportada neste ambiente BitGo ao ${context} (HTTP 400)${suffix}.`,
    };
  }
  return {
    code: 'provider_error',
    message: `BitGo API respondeu com HTTP ${status} ao ${context}${suffix}.`,
  };
}

async function bitgoGetJson<T>(url: string, token: string): Promise<{
  ok: boolean;
  status: number;
  data: T | null;
  errorBody: BitgoErrorBody | null;
  networkError?: string;
}> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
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
      return {
        ok: false,
        status: res.status,
        data: null,
        errorBody: (parsed as BitgoErrorBody) || { message: text.slice(0, 160) || undefined },
      };
    }
    if (parsed === null) {
      return {
        ok: false,
        status: res.status,
        data: null,
        errorBody: { name: 'InvalidResponse', error: 'Resposta não-JSON recebida da BitGo.' },
      };
    }
    return { ok: true, status: res.status, data: parsed as T, errorBody: null };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      data: null,
      errorBody: null,
      networkError: err instanceof Error ? err.message : 'Erro de rede ao contactar a BitGo.',
    };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Official BitGo Crypto-as-a-Service REST adapter (v2).
 * Never stores secrets in code or Firestore; reads strictly from process.env.
 * Never fabricates addresses, balances, or "connected" states.
 */
export const bitgoAdapter: CustodyProviderAdapter = {
  id: 'bitgo',
  label: 'BitGo Crypto-as-a-Service',

  getStatus(env: CustodyEnvironment): ProviderConfigStatus {
    const missingEnvVars: string[] = [];
    if (!process.env.BITGO_ACCESS_TOKEN?.trim()) missingEnvVars.push('BITGO_ACCESS_TOKEN');
    if (!process.env.BITGO_ENTERPRISE_ID?.trim()) missingEnvVars.push('BITGO_ENTERPRISE_ID');

    const endpoint = resolveBitgoEndpoint(env);
    const webhookConfigured = Boolean(process.env.BITGO_WEBHOOK_SECRET?.trim());
    const configured = missingEnvVars.length === 0 && !endpoint.envMismatch && !endpoint.error;

    let notes = 'Defina BITGO_ACCESS_TOKEN, BITGO_ENTERPRISE_ID e BITGO_WEBHOOK_SECRET nos segredos do servidor.';
    if (endpoint.envMismatch && endpoint.error) {
      notes = endpoint.error;
    } else if (endpoint.error) {
      notes = endpoint.error;
    } else if (missingEnvVars.length === 0) {
      notes = webhookConfigured
        ? `Variáveis de ambiente presentes (${endpoint.configuredEnv}). Execute «Testar conexão» para validar permissões na API oficial BitGo.`
        : `Variáveis principais presentes (${endpoint.configuredEnv}). BITGO_WEBHOOK_SECRET ainda ausente (obrigatório para webhooks automáticos).`;
    }

    return {
      provider: 'bitgo',
      label: 'BitGo Crypto-as-a-Service',
      environment: env,
      configured,
      missingEnvVars,
      apiBaseUrl: endpoint.baseUrl,
      webhookConfigured,
      supportedNetworks: ['BTC', 'ERC20', 'BEP20', 'TRC20', 'SPL', 'XRP'],
      notes,
    };
  },

  async testConnection(env: CustodyEnvironment): Promise<ConnectionTestResult> {
    const testedAt = new Date().toISOString();
    const token = process.env.BITGO_ACCESS_TOKEN?.trim();
    if (!token) {
      return {
        ok: false,
        provider: 'bitgo',
        environment: env,
        connectionState: 'not_configured',
        testedAt,
        realApiChecked: false,
        message: 'Credenciais BitGo ausentes no servidor (BITGO_ACCESS_TOKEN não configurado).',
        error: 'Configure BITGO_ACCESS_TOKEN e BITGO_ENTERPRISE_ID nos Secrets do servidor antes de ativar.',
      };
    }

    const endpoint = resolveBitgoEndpoint(env);
    if (endpoint.error) {
      return {
        ok: false,
        provider: 'bitgo',
        environment: env,
        connectionState: 'error',
        testedAt,
        realApiChecked: false,
        message: endpoint.envMismatch
          ? `Ambiente incompatível: servidor configurado para ${endpoint.configuredEnv}, pedido recebido para ${env}.`
          : 'Endpoint BitGo bloqueado pela política de segurança.',
        error: endpoint.error,
      };
    }

    const start = Date.now();
    const meRes = await bitgoGetJson<{ user?: { id?: string } }>(`${endpoint.baseUrl}/user/me`, token);
    const latencyMs = Date.now() - start;

    if (meRes.networkError) {
      return {
        ok: false,
        provider: 'bitgo',
        environment: env,
        connectionState: 'error',
        testedAt,
        latencyMs,
        realApiChecked: true,
        message: 'Não foi possível contactar a API oficial da BitGo.',
        error: meRes.networkError,
      };
    }

    if (!meRes.ok) {
      const desc = describeBitgoHttpError(meRes.status, meRes.errorBody, 'validar sessão (/user/me)');
      return {
        ok: false,
        provider: 'bitgo',
        environment: env,
        connectionState: 'error',
        testedAt,
        latencyMs,
        realApiChecked: true,
        message: desc.message,
        error: 'Verifique a validade do BITGO_ACCESS_TOKEN, permissões e correspondência entre Sandbox e Produção.',
      };
    }

    const sessionRes = await bitgoGetJson<{ session?: { scope?: string[]; expires?: string } }>(
      `${endpoint.baseUrl}/user/session`,
      token,
    );
    const scopes = sessionRes.data?.session?.scope || [];
    const entId = process.env.BITGO_ENTERPRISE_ID?.trim();
    let entMsg = '';
    if (entId) {
      const entRes = await bitgoGetJson<{ id?: string; name?: string }>(
        `${endpoint.baseUrl}/enterprise/${encodeURIComponent(entId)}`,
        token,
      );
      if (!entRes.ok) {
        const desc = describeBitgoHttpError(entRes.status, entRes.errorBody, 'consultar empresa (/enterprise/:id)');
        return {
          ok: false,
          provider: 'bitgo',
          environment: env,
          connectionState: 'error',
          testedAt,
          latencyMs: Date.now() - start,
          realApiChecked: true,
          message: desc.message,
          error: 'O token autenticou, mas não conseguiu aceder ao BITGO_ENTERPRISE_ID configurado.',
        };
      }
      entMsg = ' · Empresa validada';
    }

    const scopeNote = scopes.length > 0 ? ` · Scopes: ${scopes.join(', ')}` : '';
    return {
      ok: true,
      provider: 'bitgo',
      environment: env,
      connectionState: 'connected',
      testedAt,
      latencyMs,
      realApiChecked: true,
      message: `Ligação oficial BitGo (${env}) validada em ${latencyMs} ms${entMsg}${scopeNote}.`,
    };
  },

  async requestDepositAddress({ userId, pair, env, walletId }): Promise<AddressGenerationResult> {
    const token = process.env.BITGO_ACCESS_TOKEN?.trim();
    const endpoint = resolveBitgoEndpoint(env);
    const coinInfo = getBitgoCoinInfo(pair, env);
    // On BitGo Solana, SPL token addresses are derived on the parent Solana wallet (tsol / sol).
    const addressCoin = coinInfo.usesParentWalletContainer ? coinInfo.baseCoin : coinInfo.tokenCoin || coinInfo.baseCoin;
    const resolved = resolveBitgoWalletId(pair, walletId);

    if (!token) {
      return {
        ok: false,
        provider: 'bitgo',
        environment: env,
        asset: pair.asset,
        networkCode: pair.networkCode,
        code: 'provider_not_configured',
        error: `BITGO_ACCESS_TOKEN não configurado no servidor.`,
      };
    }

    if (endpoint.error) {
      return {
        ok: false,
        provider: 'bitgo',
        environment: env,
        asset: pair.asset,
        networkCode: pair.networkCode,
        code: 'provider_error',
        error: endpoint.error,
      };
    }

    // Note: tbsc:usdt is unsupported on BitGo Testnet (only bsc:usdt on Mainnet)
    if (env === 'sandbox' && pair.asset === 'USDT' && pair.networkCode === 'BEP20') {
      return {
        ok: false,
        provider: 'bitgo',
        environment: env,
        asset: pair.asset,
        networkCode: pair.networkCode,
        code: 'provider_error',
        error: 'No Testnet BitGo, a rede BNB Smart Chain (tbsc) suporta BNB nativo, mas tbsc:usdt não é suportado (bsc:usdt será ativado na Mainnet). Use BNB (BEP20) ou USDT (TRC20 / ERC20 / SPL) em Testnet.',
      };
    }

    if (resolved.conflict && resolved.conflictMessage) {
      return {
        ok: false,
        provider: 'bitgo',
        environment: env,
        asset: pair.asset,
        networkCode: pair.networkCode,
        code: 'provider_error',
        error: resolved.conflictMessage,
      };
    }

    let effectiveWalletId = resolved.walletId;
    if (!effectiveWalletId) {
      effectiveWalletId = await discoverFirstActiveWalletId(endpoint.baseUrl, addressCoin, token);
    }
    if (!effectiveWalletId) {
      return {
        ok: false,
        provider: 'bitgo',
        environment: env,
        asset: pair.asset,
        networkCode: pair.networkCode,
        code: 'provider_not_configured',
        error: `ID da carteira BitGo ausente para ${pair.asset} (${pair.networkCode}). Defina ${resolved.envKeyChecked} no servidor.`,
      };
    }

    try {
      const postAddress = (wid: string) =>
        fetch(
          `${endpoint.baseUrl}/${encodeURIComponent(addressCoin)}/wallet/${encodeURIComponent(wid)}/address`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              label: `moneypay_${userId.slice(0, 24)}`,
              allowDuplicate: false,
            }),
          },
        );

      let res = await postAddress(effectiveWalletId);
      // Only auto-resolve when NO explicit wallet ID was configured (never silently substitute a configured wallet!)
      if (res.status === 404 && !resolved.walletId && (addressCoin === 'hteth' || addressCoin === 'tbsc')) {
        const discovered = await discoverFirstActiveWalletId(endpoint.baseUrl, addressCoin, token);
        if (discovered && discovered !== effectiveWalletId) {
          effectiveWalletId = discovered;
          res = await postAddress(effectiveWalletId);
        }
      }

      if (!res.ok || res.status === 202) {
        let body: BitgoErrorBody | null = null;
        try {
          body = (await res.json()) as BitgoErrorBody;
        } catch {
          body = null;
        }
        if (res.status === 202) {
          return {
            ok: false,
            provider: 'bitgo',
            environment: env,
            asset: pair.asset,
            networkCode: pair.networkCode,
            code: 'provider_error',
            error: `Carteira ${pair.networkName} (${effectiveWalletId}) criada na BitGo, mas ainda a aguardar inicialização on-chain (HTTP 202). Tente gerar novo endereço dentro de instantes.`,
          };
        }
        const desc = describeBitgoHttpError(res.status, body, `gerar endereço ${pair.asset} (${addressCoin})`);
        return {
          ok: false,
          provider: 'bitgo',
          environment: env,
          asset: pair.asset,
          networkCode: pair.networkCode,
          code: 'provider_error',
          error: desc.message,
        };
      }

      const data = (await res.json()) as { id?: string; address?: string; memo?: string; tag?: string };
      if (!data.address) {
        return {
          ok: false,
          provider: 'bitgo',
          environment: env,
          asset: pair.asset,
          networkCode: pair.networkCode,
          code: 'provider_error',
          error: 'Resposta da BitGo não devolveu endereço válido.',
        };
      }

      return {
        ok: true,
        provider: 'bitgo',
        environment: env,
        asset: pair.asset,
        networkCode: pair.networkCode,
        address: data.address,
        memoTag: data.memo || data.tag || undefined,
        providerAddressId: data.id,
        code: 'ok',
      };
    } catch (err) {
      return {
        ok: false,
        provider: 'bitgo',
        environment: env,
        asset: pair.asset,
        networkCode: pair.networkCode,
        code: 'provider_error',
        error: err instanceof Error ? err.message : 'Falha na comunicação com a BitGo.',
      };
    }
  },

  async queryWalletBalance({ pair, env, walletId }): Promise<WalletBalanceQueryResult> {
    const token = process.env.BITGO_ACCESS_TOKEN?.trim();
    const endpoint = resolveBitgoEndpoint(env);
    const coinInfo = getBitgoCoinInfo(pair, env);
    const resolved = resolveBitgoWalletId(pair, walletId);

    if (!token) {
      return {
        ok: false,
        provider: 'bitgo',
        asset: pair.asset,
        networkCode: pair.networkCode,
        error: 'BITGO_ACCESS_TOKEN não configurado no servidor.',
      };
    }

    if (endpoint.error) {
      return {
        ok: false,
        provider: 'bitgo',
        asset: pair.asset,
        networkCode: pair.networkCode,
        error: endpoint.error,
      };
    }

    const queryCoin = coinInfo.usesParentWalletContainer ? coinInfo.baseCoin : coinInfo.tokenCoin || coinInfo.baseCoin;
    let effectiveWalletId = resolved.walletId;
    if (!effectiveWalletId) {
      effectiveWalletId = await discoverFirstActiveWalletId(endpoint.baseUrl, queryCoin, token);
    }
    if (!effectiveWalletId) {
      return {
        ok: false,
        provider: 'bitgo',
        asset: pair.asset,
        networkCode: pair.networkCode,
        error: `ID da carteira BitGo não configurado (${resolved.envKeyChecked}).`,
      };
    }

    let res = await bitgoGetJson<BitgoWalletResponse>(
      `${endpoint.baseUrl}/${encodeURIComponent(queryCoin)}/wallet/${encodeURIComponent(effectiveWalletId)}?allTokens=true`,
      token,
    );
    if (!res.ok && res.status === 404 && (queryCoin === 'hteth' || queryCoin === 'tbsc')) {
      const discovered = await discoverFirstActiveWalletId(endpoint.baseUrl, queryCoin, token);
      if (discovered && discovered !== effectiveWalletId) {
        effectiveWalletId = discovered;
        res = await bitgoGetJson<BitgoWalletResponse>(
          `${endpoint.baseUrl}/${encodeURIComponent(queryCoin)}/wallet/${encodeURIComponent(effectiveWalletId)}?allTokens=true`,
          token,
        );
      }
    }

    if (res.networkError) {
      return {
        ok: false,
        provider: 'bitgo',
        asset: pair.asset,
        networkCode: pair.networkCode,
        error: res.networkError,
      };
    }

    if (!res.ok || !res.data) {
      const desc = describeBitgoHttpError(res.status, res.errorBody, `consultar saldo (${queryCoin})`);
      return {
        ok: false,
        provider: 'bitgo',
        asset: pair.asset,
        networkCode: pair.networkCode,
        error: desc.message,
      };
    }

    if (coinInfo.usesParentWalletContainer && coinInfo.tokenCoin) {
      const tokenEntry = res.data.tokens?.[coinInfo.tokenCoin];
      if (!tokenEntry) {
        return {
          ok: false,
          provider: 'bitgo',
          asset: pair.asset,
          networkCode: pair.networkCode,
          error: `Carteira ${pair.networkName} encontrada (${effectiveWalletId}), mas o token ${coinInfo.tokenCoin} ainda não está habilitado nesta carteira.`,
        };
      }
      return {
        ok: true,
        provider: 'bitgo',
        asset: pair.asset,
        networkCode: pair.networkCode,
        availableBalance: tokenEntry.balanceString ?? '0',
        confirmedBalance: tokenEntry.confirmedBalanceString ?? '0',
        spendableBalance: tokenEntry.spendableBalanceString ?? '0',
      };
    }

    return {
      ok: true,
      provider: 'bitgo',
      asset: pair.asset,
      networkCode: pair.networkCode,
      availableBalance: res.data.balanceString,
      confirmedBalance: res.data.confirmedBalanceString,
      spendableBalance: res.data.spendableBalanceString,
    };
  },

  async diagnoseWallet({ pair, env, walletId }): Promise<WalletDiagnosticResult> {
    const testedAt = new Date().toISOString();
    const start = Date.now();
    const checks: WalletDiagnosticCheck[] = [];
    const coinInfo = getBitgoCoinInfo(pair, env);
    const endpoint = resolveBitgoEndpoint(env);
    const token = process.env.BITGO_ACCESS_TOKEN?.trim() || '';
    const enterpriseId = process.env.BITGO_ENTERPRISE_ID?.trim() || '';
    const webhookConfigured = Boolean(process.env.BITGO_WEBHOOK_SECRET?.trim());
    const resolvedWallet = resolveBitgoWalletId(pair, walletId);

    const baseResult: Omit<WalletDiagnosticResult, 'ok' | 'overallStatus' | 'summary'> = {
      provider: 'bitgo',
      environment: env,
      configuredEnvironment: endpoint.configuredEnv,
      apiBaseUrl: endpoint.baseUrl,
      asset: pair.asset,
      networkCode: pair.networkCode,
      baseCoin: coinInfo.baseCoin,
      tokenCoin: coinInfo.tokenCoin,
      enterpriseIdPresent: Boolean(enterpriseId),
      walletIdSource: resolvedWallet.source,
      checks,
      testedAt,
    };

    // 1. Check BITGO_ACCESS_TOKEN presence
    if (!token) {
      checks.push({
        id: 'token',
        label: 'BITGO_ACCESS_TOKEN no backend',
        status: 'error',
        code: 'missing_token',
        detail: 'Variável BITGO_ACCESS_TOKEN ausente no ambiente de execução do servidor Express.',
      });
      return {
        ...baseResult,
        ok: false,
        overallStatus: 'missing_token',
        summary: 'BITGO_ACCESS_TOKEN não está disponível no backend.',
        latencyMs: Date.now() - start,
      };
    }
    checks.push({
      id: 'token',
      label: 'BITGO_ACCESS_TOKEN no backend',
      status: 'ok',
      code: 'token_present',
      detail: `Token disponível no processo do servidor (${token.length} caracteres).`,
    });

    // 2. Check environment alignment
    if (endpoint.envMismatch || endpoint.error) {
      checks.push({
        id: 'environment',
        label: 'Correspondência de ambiente BitGo',
        status: 'error',
        code: 'environment_mismatch',
        detail: endpoint.error || 'Ambiente incompatível.',
      });
      return {
        ...baseResult,
        ok: false,
        overallStatus: 'environment_mismatch',
        summary: endpoint.error || 'Incompatibilidade entre o ambiente da aplicação e BITGO_API_BASE_URL.',
        latencyMs: Date.now() - start,
      };
    }
    checks.push({
      id: 'environment',
      label: 'Correspondência de ambiente BitGo',
      status: 'ok',
      code: 'environment_match',
      detail: `Ambiente ${env.toUpperCase()} alinhado com ${endpoint.baseUrl}.`,
    });

    // 3. Check webhook secret (informational warning)
    checks.push({
      id: 'webhook',
      label: 'Segredo de webhook (BITGO_WEBHOOK_SECRET)',
      status: webhookConfigured ? 'ok' : 'warning',
      code: webhookConfigured ? 'webhook_configured' : 'webhook_missing',
      detail: webhookConfigured
        ? 'BITGO_WEBHOOK_SECRET configurado para validar depósitos automáticos.'
        : 'BITGO_WEBHOOK_SECRET ainda não configurado (necessário apenas para receber webhooks automáticos).',
    });

    // 4. Check authentication (/user/me)
    const meRes = await bitgoGetJson<{ user?: { id?: string; username?: string } }>(
      `${endpoint.baseUrl}/user/me`,
      token,
    );
    if (meRes.networkError || !meRes.ok) {
      const msg = meRes.networkError
        ? `Falha de rede ao contactar BitGo: ${meRes.networkError}`
        : describeBitgoHttpError(meRes.status, meRes.errorBody, 'autenticar (/user/me)').message;
      checks.push({
        id: 'auth',
        label: 'Autenticação na API BitGo',
        status: 'error',
        code: meRes.status === 401 ? 'auth_failed' : meRes.status === 403 ? 'permission_denied' : 'provider_error',
        detail: msg,
      });
      return {
        ...baseResult,
        ok: false,
        overallStatus: meRes.status === 401 ? 'auth_failed' : meRes.status === 403 ? 'permission_denied' : 'provider_error',
        summary: msg,
        latencyMs: Date.now() - start,
      };
    }
    checks.push({
      id: 'auth',
      label: 'Autenticação na API BitGo',
      status: 'ok',
      code: 'authenticated',
      detail: `Sessão autenticada com sucesso em ${endpoint.baseUrl} (HTTP 200).`,
    });

    // 5. Check token permissions/scopes (/user/session)
    const sessionRes = await bitgoGetJson<{ session?: { scope?: string[]; expires?: string } }>(
      `${endpoint.baseUrl}/user/session`,
      token,
    );
    const scopes = sessionRes.data?.session?.scope || [];
    const expiresAt = sessionRes.data?.session?.expires;
    const canViewWallets = scopes.includes('wallet_view_all') || scopes.includes('wallet_view');
    const canSpend = scopes.includes('wallet_spend_all') || scopes.includes('wallet_spend');
    checks.push({
      id: 'permissions',
      label: 'Permissões / Scopes da API',
      status: canViewWallets ? (canSpend ? 'ok' : 'warning') : 'error',
      code: canViewWallets ? 'scopes_ok' : 'missing_wallet_view',
      detail:
        scopes.length > 0
          ? `Scopes ativos: ${scopes.join(', ')}${!canSpend ? ' (sem wallet_spend_all — apenas leitura/criação; levantamentos futuros exigirão permissão de gasto).' : ''}`
          : 'Não foi possível ler os scopes da sessão.',
    });

    // 6. Check enterprise access
    let enterpriseAccessible = false;
    if (!enterpriseId) {
      checks.push({
        id: 'enterprise',
        label: 'Empresa BitGo (BITGO_ENTERPRISE_ID)',
        status: 'warning',
        code: 'missing_enterprise_id',
        detail: 'BITGO_ENTERPRISE_ID não está definido no servidor.',
      });
    } else {
      const entRes = await bitgoGetJson<{ id?: string; name?: string }>(
        `${endpoint.baseUrl}/enterprise/${encodeURIComponent(enterpriseId)}`,
        token,
      );
      if (!entRes.ok) {
        const desc = describeBitgoHttpError(entRes.status, entRes.errorBody, 'consultar empresa');
        checks.push({
          id: 'enterprise',
          label: 'Empresa BitGo (BITGO_ENTERPRISE_ID)',
          status: 'error',
          code: desc.code,
          detail: desc.message,
        });
      } else {
        enterpriseAccessible = true;
        checks.push({
          id: 'enterprise',
          label: 'Empresa BitGo (BITGO_ENTERPRISE_ID)',
          status: 'ok',
          code: 'enterprise_ok',
          detail: `Empresa acessível (${entRes.data?.id || enterpriseId}).`,
        });
      }
    }

    // 7. Verify Solana / token coin support on this environment
    const listBaseUrl =
      `${endpoint.baseUrl}/${encodeURIComponent(coinInfo.baseCoin)}/wallet?limit=25&allTokens=true` +
      (enterpriseId ? `&enterprise=${encodeURIComponent(enterpriseId)}` : '');
    const listBaseRes = await bitgoGetJson<{ wallets?: BitgoWalletResponse[] }>(listBaseUrl, token);

    if (!listBaseRes.ok) {
      const desc = describeBitgoHttpError(
        listBaseRes.status,
        listBaseRes.errorBody,
        `verificar suporte a ${coinInfo.baseCoin}`,
      );
      checks.push({
        id: 'coin_support',
        label: `Suporte a ${pair.networkName} (${coinInfo.baseCoin})`,
        status: 'error',
        code: desc.code,
        detail: desc.message,
      });
      return {
        ...baseResult,
        ok: false,
        tokenScopes: scopes,
        tokenExpiresAt: expiresAt,
        enterpriseAccessible,
        overallStatus: desc.code === 'coin_unsupported' ? 'coin_unsupported' : desc.code === 'permission_denied' ? 'permission_denied' : 'provider_error',
        summary: desc.message,
        latencyMs: Date.now() - start,
      };
    }

    let tokenCoinSupported = true;
    let tokenWallets: BitgoWalletResponse[] = [];
    if (coinInfo.tokenCoin) {
      const listTokenRes = await bitgoGetJson<{ wallets?: BitgoWalletResponse[] }>(
        `${endpoint.baseUrl}/${encodeURIComponent(coinInfo.tokenCoin)}/wallet?limit=25`,
        token,
      );
      if (!listTokenRes.ok) {
        tokenCoinSupported = false;
        const desc = describeBitgoHttpError(
          listTokenRes.status,
          listTokenRes.errorBody,
          `verificar suporte ao token ${coinInfo.tokenCoin}`,
        );
        checks.push({
          id: 'coin_support',
          label: `Suporte a ${pair.asset} (${coinInfo.tokenCoin})`,
          status: 'error',
          code: desc.code,
          detail: desc.message,
        });
      } else {
        tokenWallets = listTokenRes.data?.wallets || [];
        checks.push({
          id: 'coin_support',
          label: `Suporte a ${pair.networkName} e ${pair.asset} (${coinInfo.tokenCoin})`,
          status: 'ok',
          code: 'coin_supported',
          detail: `API BitGo (${env}) suporta ${coinInfo.baseCoin} e ${coinInfo.tokenCoin} (HTTP 200).`,
        });
      }
    } else {
      checks.push({
        id: 'coin_support',
        label: `Suporte a ${pair.networkName} (${coinInfo.baseCoin})`,
        status: 'ok',
        code: 'coin_supported',
        detail: `API BitGo (${env}) suporta ${coinInfo.baseCoin} (HTTP 200).`,
      });
    }

    const baseWallets = listBaseRes.data?.wallets || [];
    const discoveredCount = baseWallets.length + tokenWallets.length;

    // 8. Query explicit wallet ID (or report discovered wallets honestly)
    const queryCoin = coinInfo.usesParentWalletContainer ? coinInfo.baseCoin : coinInfo.tokenCoin || coinInfo.baseCoin;
    let walletData: BitgoWalletResponse | null = null;
    let effectiveSource: WalletDiagnosticResult['walletIdSource'] = resolvedWallet.source;

    if (resolvedWallet.walletId) {
      const wRes = await bitgoGetJson<BitgoWalletResponse>(
        `${endpoint.baseUrl}/${encodeURIComponent(queryCoin)}/wallet/${encodeURIComponent(resolvedWallet.walletId)}?allTokens=true`,
        token,
      );
      if (!wRes.ok || !wRes.data) {
        const desc = describeBitgoHttpError(
          wRes.status,
          wRes.errorBody,
          `consultar carteira ${resolvedWallet.walletId} (${queryCoin})`,
        );
        checks.push({
          id: 'wallet',
          label: `Consulta da carteira ${pair.asset} (${pair.networkCode})`,
          status: 'error',
          code: desc.code === 'not_found' ? 'wallet_not_found' : desc.code,
          detail: desc.message,
        });
        return {
          ...baseResult,
          ok: false,
          tokenScopes: scopes,
          tokenExpiresAt: expiresAt,
          enterpriseAccessible,
          walletFound: false,
          discoveredWalletsCount: discoveredCount,
          overallStatus: desc.code === 'not_found' ? 'wallet_not_found' : 'provider_error',
          summary: desc.message,
          latencyMs: Date.now() - start,
        };
      }
      walletData = wRes.data;
    } else if (baseWallets.length > 0) {
      // Found a real Solana wallet in the account — inspect it read-only without persisting!
      const candidate = baseWallets[0];
      if (candidate.id) {
        const wRes = await bitgoGetJson<BitgoWalletResponse>(
          `${endpoint.baseUrl}/${encodeURIComponent(queryCoin)}/wallet/${encodeURIComponent(candidate.id)}?allTokens=true`,
          token,
        );
        if (wRes.ok && wRes.data) {
          walletData = wRes.data;
          effectiveSource = 'discovered';
        }
      }
    }

    if (!walletData) {
      const missingMsg =
        discoveredCount === 0
          ? `Nenhuma carteira ${coinInfo.baseCoin}${coinInfo.tokenCoin ? ` / ${coinInfo.tokenCoin}` : ''} encontrada nesta conta BitGo (${env}) e a variável ${resolvedWallet.envKeyChecked} não está configurada.`
          : `Variável ${resolvedWallet.envKeyChecked} não configurada.`;

      checks.push({
        id: 'wallet_id',
        label: `ID da carteira (${resolvedWallet.envKeyChecked})`,
        status: 'error',
        code: 'missing_wallet',
        detail: missingMsg,
      });

      return {
        ...baseResult,
        ok: false,
        tokenScopes: scopes,
        tokenExpiresAt: expiresAt,
        enterpriseAccessible,
        walletIdSource: 'none',
        walletFound: false,
        discoveredWalletsCount: discoveredCount,
        overallStatus: tokenCoinSupported ? 'missing_wallet' : 'coin_unsupported',
        summary:
          discoveredCount === 0
            ? `Autenticação BitGo (${env}) e suporte a ${coinInfo.baseCoin}/${coinInfo.tokenCoin || coinInfo.baseCoin} confirmados, mas não existe nenhuma carteira ${pair.networkName} criada na conta BitGo e ${resolvedWallet.envKeyChecked} não está definido.`
            : missingMsg,
        latencyMs: Date.now() - start,
      };
    }

    // Wallet found! Inspect receive address and token enablement on Solana
    const tokenEntry = coinInfo.tokenCoin ? walletData.tokens?.[coinInfo.tokenCoin] : undefined;
    const tokenEnabled = coinInfo.usesParentWalletContainer && coinInfo.tokenCoin ? Boolean(tokenEntry) : true;
    const receiveAddress = walletData.receiveAddress?.address;

    checks.push({
      id: 'wallet',
      label: `Carteira ${coinInfo.baseCoin} localizada`,
      status: 'ok',
      code: 'wallet_found',
      detail: `Carteira ${walletData.id} (${walletData.label || 'sem etiqueta'}) consultada via ${queryCoin} (${effectiveSource}).`,
    });

    if (coinInfo.usesParentWalletContainer && coinInfo.tokenCoin) {
      checks.push({
        id: 'token_enablement',
        label: `Token ${coinInfo.tokenCoin} na carteira Solana`,
        status: tokenEnabled ? 'ok' : 'warning',
        code: tokenEnabled ? 'token_enabled' : 'token_not_enabled',
        detail: tokenEnabled
          ? `Token ${coinInfo.tokenCoin} habilitado. Saldo confirmado: ${tokenEntry?.confirmedBalanceString ?? '0'}.`
          : `Carteira Solana existe, mas ${coinInfo.tokenCoin} ainda não está habilitado (inicialize o token/ATA na BitGo).`,
      });
    }

    const overallStatus = tokenEnabled ? 'ready' : 'token_not_enabled';
    return {
      ...baseResult,
      ok: tokenEnabled,
      tokenScopes: scopes,
      tokenExpiresAt: expiresAt,
      enterpriseAccessible,
      walletIdSource: effectiveSource,
      walletFound: true,
      discoveredWalletsCount: discoveredCount,
      wallet: {
        id: walletData.id || '',
        coin: walletData.coin || queryCoin,
        label: walletData.label,
        type: walletData.type,
        receiveAddress,
        baseBalanceString: walletData.balanceString,
        tokenEnabled,
        tokenBalanceString: tokenEntry?.balanceString,
        tokenConfirmedBalanceString: tokenEntry?.confirmedBalanceString,
        tokenSpendableBalanceString: tokenEntry?.spendableBalanceString,
      },
      overallStatus,
      summary: tokenEnabled
        ? `Carteira BitGo ${pair.asset} (${pair.networkCode}) validada com sucesso em ${env}.`
        : `Carteira Solana encontrada (${walletData.id}), mas o token ${coinInfo.tokenCoin} ainda não está habilitado.`,
      latencyMs: Date.now() - start,
    };
  },

  verifyWebhookSignature({ rawBody, headers }) {
    const secret = process.env.BITGO_WEBHOOK_SECRET?.trim();
    if (!secret) {
      return { valid: false, reason: 'BITGO_WEBHOOK_SECRET não configurado no servidor.' };
    }
    const sigHeader = headers['x-bitgo-signature'] || headers['x-signature-sha256'];
    const receivedSig = Array.isArray(sigHeader) ? sigHeader[0] : sigHeader || '';
    if (!receivedSig) {
      return { valid: false, reason: 'Assinatura de webhook em falta.' };
    }
    const ok = verifyHmacSha256Hex(rawBody, secret, receivedSig);
    return { valid: ok, reason: ok ? 'Assinatura HMAC-SHA256 válida.' : 'Assinatura HMAC-SHA256 inválida.' };
  },
};

export interface DiscoveredBitgoWallet {
  id: string;
  name: string;
  coin: string;
  asset: string;
  network: string;
  type: string;
  bitgoOrg?: string;
  available: boolean;
  deleted: boolean;
  receiveAddress?: string;
  isSolanaCompatible: boolean;
  supportsUsdtSpl: boolean;
  tokens: string[];
}

export interface BitgoWalletDiscoveryResult {
  ok: boolean;
  environment: 'sandbox';
  apiBaseUrl: string;
  enterpriseIdPresent: boolean;
  wallets: DiscoveredBitgoWallet[];
  total: number;
  solanaWalletsCount: number;
  solanaUsdtSplReady: boolean;
  suggestedWalletId: string | null;
  suggestedEnvVar: 'BITGO_WALLET_ID_USDT_SPL';
  message: string;
  error?: string;
  testedAt: string;
}

function mapCoinToAssetNetwork(coin: string): { asset: string; network: string; isSol: boolean } {
  const c = coin.toLowerCase();
  if (c === 'tsol' || c === 'sol') return { asset: 'SOL', network: 'Solana (SPL)', isSol: true };
  if (c === 'tsol:usdt' || c === 'sol:usdt') return { asset: 'USDT', network: 'Solana (SPL)', isSol: true };
  if (c === 'tsol:usdc' || c === 'sol:usdc') return { asset: 'USDC', network: 'Solana (SPL)', isSol: true };
  if (c === 'tbtc' || c === 'btc') return { asset: 'BTC', network: 'Bitcoin', isSol: false };
  if (c === 'hteth' || c === 'eth') return { asset: 'ETH', network: 'Ethereum (ERC20)', isSol: false };
  if (c === 'ttrx' || c === 'trx') return { asset: 'TRX', network: 'Tron (TRC20)', isSol: false };
  if (c === 'tbsc' || c === 'bsc') return { asset: 'BNB', network: 'BNB Smart Chain (BEP20)', isSol: false };
  if (c === 'txrp' || c === 'xrp') return { asset: 'XRP', network: 'XRP Ledger', isSol: false };
  if (c === 'ofc') return { asset: 'OFC', network: 'Off-chain / BitGo Go Account', isSol: false };
  return { asset: coin.toUpperCase(), network: coin.includes(':') ? coin.split(':')[0].toUpperCase() : coin.toUpperCase(), isSol: false };
}

/**
 * Read-only wallet discovery strictly on BitGo Sandbox (GET /api/v2/wallets).
 * Never creates wallets, never invents IDs/addresses, never exposes BITGO_ACCESS_TOKEN.
 */
export async function discoverBitgoWallets(): Promise<BitgoWalletDiscoveryResult> {
  const testedAt = new Date().toISOString();
  const baseUrl = BITGO_SANDBOX_URL;
  const token = process.env.BITGO_ACCESS_TOKEN?.trim() || '';
  const enterpriseId = process.env.BITGO_ENTERPRISE_ID?.trim() || '';

  if (!token) {
    return {
      ok: false,
      environment: 'sandbox',
      apiBaseUrl: baseUrl,
      enterpriseIdPresent: Boolean(enterpriseId),
      wallets: [],
      total: 0,
      solanaWalletsCount: 0,
      solanaUsdtSplReady: false,
      suggestedWalletId: null,
      suggestedEnvVar: 'BITGO_WALLET_ID_USDT_SPL',
      message: 'BITGO_ACCESS_TOKEN ausente no servidor.',
      error: 'Configure BITGO_ACCESS_TOKEN nos segredos do servidor.',
      testedAt,
    };
  }

  const query = new URLSearchParams({ limit: '50', allTokens: 'true' });
  if (enterpriseId) query.set('enterprise', enterpriseId);

  const [allRes, tsolRes, tsolUsdtRes] = await Promise.all([
    bitgoGetJson<{ wallets?: Array<BitgoWalletResponse & { deleted?: boolean; bitgoOrg?: string }> }>(
      `${baseUrl}/wallets?${query.toString()}`,
      token,
    ),
    bitgoGetJson<{ wallets?: Array<BitgoWalletResponse & { deleted?: boolean; bitgoOrg?: string }> }>(
      `${baseUrl}/tsol/wallet?${query.toString()}`,
      token,
    ),
    bitgoGetJson<{ wallets?: Array<BitgoWalletResponse & { deleted?: boolean; bitgoOrg?: string }> }>(
      `${baseUrl}/tsol:usdt/wallet?limit=50`,
      token,
    ),
  ]);

  if (allRes.networkError || !allRes.ok) {
    const desc = allRes.networkError
      ? { message: `Erro de rede ao consultar GET /api/v2/wallets: ${allRes.networkError}` }
      : describeBitgoHttpError(allRes.status, allRes.errorBody, 'listar carteiras (GET /api/v2/wallets)');
    return {
      ok: false,
      environment: 'sandbox',
      apiBaseUrl: baseUrl,
      enterpriseIdPresent: Boolean(enterpriseId),
      wallets: [],
      total: 0,
      solanaWalletsCount: 0,
      solanaUsdtSplReady: false,
      suggestedWalletId: null,
      suggestedEnvVar: 'BITGO_WALLET_ID_USDT_SPL',
      message: desc.message,
      error: desc.message,
      testedAt,
    };
  }

  const merged = new Map<string, BitgoWalletResponse & { deleted?: boolean; bitgoOrg?: string }>();
  for (const list of [allRes.data?.wallets || [], tsolRes.data?.wallets || [], tsolUsdtRes.data?.wallets || []]) {
    for (const w of list) {
      if (w.id && !merged.has(w.id)) merged.set(w.id, w);
    }
  }

  const wallets: DiscoveredBitgoWallet[] = Array.from(merged.values()).map((w) => {
    const coin = String(w.coin || 'unknown');
    const info = mapCoinToAssetNetwork(coin);
    const tokenKeys = w.tokens ? Object.keys(w.tokens) : [];
    const deleted = Boolean(w.deleted);
    const supportsUsdtSpl =
      info.isSol &&
      (coin.toLowerCase() === 'tsol:usdt' ||
        tokenKeys.some((k) => k.toLowerCase() === 'tsol:usdt' || k.toLowerCase() === 'sol:usdt'));
    return {
      id: String(w.id || ''),
      name: String(w.label || 'Sem nome'),
      coin,
      asset: info.asset,
      network: info.network,
      type: String(w.type || 'desconhecido'),
      bitgoOrg: w.bitgoOrg,
      available: !deleted,
      deleted,
      receiveAddress: w.receiveAddress?.address,
      isSolanaCompatible: info.isSol && !deleted,
      supportsUsdtSpl: supportsUsdtSpl && !deleted,
      tokens: tokenKeys,
    };
  });

  const solanaWallets = wallets.filter((w) => w.isSolanaCompatible);
  const usdtSplWallet = wallets.find((w) => w.supportsUsdtSpl) || solanaWallets[0] || null;
  const solanaUsdtSplReady = Boolean(usdtSplWallet && usdtSplWallet.supportsUsdtSpl);

  let message = '';
  if (wallets.length === 0) {
    message = 'Nenhuma carteira encontrada nesta conta BitGo Sandbox. É necessário criar uma carteira Solana (tsol) compatível com USDT SPL.';
  } else if (solanaWallets.length === 0) {
    message = `Foram encontradas ${wallets.length} carteira(s), mas nenhuma é Solana (tsol) compatível com USDT SPL. É necessário criar uma carteira Solana na BitGo Sandbox (nenhuma carteira foi criada automaticamente).`;
  } else if (solanaUsdtSplReady) {
    message = `Carteira Solana compatível com USDT SPL encontrada (${usdtSplWallet?.id}). Defina BITGO_WALLET_ID_USDT_SPL=${usdtSplWallet?.id} nos segredos do servidor.`;
  } else {
    message = `Carteira Solana (tsol) encontrada (${usdtSplWallet?.id}), mas o token tsol:usdt ainda não está habilitado. Habilite o token tsol:usdt na BitGo e defina BITGO_WALLET_ID_USDT_SPL.`;
  }

  return {
    ok: true,
    environment: 'sandbox',
    apiBaseUrl: baseUrl,
    enterpriseIdPresent: Boolean(enterpriseId),
    wallets,
    total: wallets.length,
    solanaWalletsCount: solanaWallets.length,
    solanaUsdtSplReady,
    suggestedWalletId: usdtSplWallet ? usdtSplWallet.id : null,
    suggestedEnvVar: 'BITGO_WALLET_ID_USDT_SPL',
    message,
    testedAt,
  };
}

