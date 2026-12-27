import crypto from 'crypto';
import {
  AddressGenerationResult,
  ConnectionTestResult,
  CustodyEnvironment,
  CustodyProviderAdapter,
  ProviderConfigStatus,
  WalletBalanceQueryResult,
} from './types.js';
import { validateAllowedHttpsUrl, verifyRsaSha512Base64 } from './security.js';

const FIREBLOCKS_PROD_URL = 'https://api.fireblocks.io';
const FIREBLOCKS_SANDBOX_URL = 'https://sandbox-api.fireblocks.io';

function getFireblocksBaseUrl(env: CustodyEnvironment): string {
  const override = process.env.FIREBLOCKS_API_BASE_URL?.trim();
  if (override) {
    const check = validateAllowedHttpsUrl(override);
    if (check.valid && check.url) return check.url.origin;
  }
  return env === 'production' ? FIREBLOCKS_PROD_URL : FIREBLOCKS_SANDBOX_URL;
}

function base64Url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/**
 * Signs an official Fireblocks RS256 JWT token per Fireblocks API specification.
 */
function signFireblocksJwt(uriPath: string, bodyJson: string, apiKey: string, privateKeyPem: string): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64Url(
    JSON.stringify({
      uri: uriPath,
      nonce: crypto.randomUUID(),
      iat: nowSec,
      exp: nowSec + 50,
      sub: apiKey,
      bodyHash: crypto.createHash('sha256').update(bodyJson).digest('hex'),
    }),
  );
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${header}.${payload}`);
  signer.end();
  const normalizedPem = privateKeyPem.replace(/\\n/g, '\n');
  const signature = base64Url(signer.sign(normalizedPem));
  return `${header}.${payload}.${signature}`;
}

/**
 * Official Fireblocks Wallet-as-a-Service REST adapter.
 * Alternative custody provider behind the same provider-agnostic interface.
 */
export const fireblocksAdapter: CustodyProviderAdapter = {
  id: 'fireblocks',
  label: 'Fireblocks Wallet-as-a-Service',

  getStatus(env: CustodyEnvironment): ProviderConfigStatus {
    const missingEnvVars: string[] = [];
    if (!process.env.FIREBLOCKS_API_KEY?.trim()) missingEnvVars.push('FIREBLOCKS_API_KEY');
    if (!process.env.FIREBLOCKS_PRIVATE_KEY_PEM?.trim()) missingEnvVars.push('FIREBLOCKS_PRIVATE_KEY_PEM');

    const configured = missingEnvVars.length === 0;
    return {
      provider: 'fireblocks',
      label: 'Fireblocks Wallet-as-a-Service',
      environment: env,
      configured,
      missingEnvVars,
      apiBaseUrl: getFireblocksBaseUrl(env),
      webhookConfigured: Boolean(process.env.FIREBLOCKS_WEBHOOK_PUBLIC_KEY?.trim()),
      supportedNetworks: ['BTC', 'ERC20', 'BEP20', 'TRC20', 'SPL', 'XRP'],
      notes: configured
        ? 'Variáveis Fireblocks presentes. Execute «Testar conexão» para validar a assinatura JWT MPC.'
        : 'Defina FIREBLOCKS_API_KEY, FIREBLOCKS_PRIVATE_KEY_PEM e FIREBLOCKS_WEBHOOK_PUBLIC_KEY nos segredos do servidor.',
    };
  },

  async testConnection(env: CustodyEnvironment): Promise<ConnectionTestResult> {
    const testedAt = new Date().toISOString();
    const apiKey = process.env.FIREBLOCKS_API_KEY?.trim();
    const privateKeyPem = process.env.FIREBLOCKS_PRIVATE_KEY_PEM?.trim();

    if (!apiKey || !privateKeyPem) {
      return {
        ok: false,
        provider: 'fireblocks',
        environment: env,
        connectionState: 'not_configured',
        testedAt,
        realApiChecked: false,
        message: 'Credenciais Fireblocks ausentes no servidor.',
        error: 'Configure FIREBLOCKS_API_KEY e FIREBLOCKS_PRIVATE_KEY_PEM no servidor antes de ativar.',
      };
    }

    const baseUrl = getFireblocksBaseUrl(env);
    const path = '/v1/supported_assets';
    const start = Date.now();
    try {
      const jwt = signFireblocksJwt(path, '', apiKey, privateKeyPem);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      const res = await fetch(`${baseUrl}${path}`, {
        method: 'GET',
        headers: {
          'X-API-Key': apiKey,
          Authorization: `Bearer ${jwt}`,
          Accept: 'application/json',
        },
        signal: controller.signal,
      });
      clearTimeout(timeout);
      const latencyMs = Date.now() - start;

      if (!res.ok) {
        return {
          ok: false,
          provider: 'fireblocks',
          environment: env,
          connectionState: 'error',
          testedAt,
          latencyMs,
          realApiChecked: true,
          message: `Fireblocks API respondeu com HTTP ${res.status}.`,
          error: 'Verifique a API Key, chave RSA privada e permissões no Fireblocks Console.',
        };
      }

      return {
        ok: true,
        provider: 'fireblocks',
        environment: env,
        connectionState: 'connected',
        testedAt,
        latencyMs,
        realApiChecked: true,
        message: `Ligação oficial Fireblocks (${env}) validada em ${latencyMs} ms.`,
      };
    } catch (err) {
      return {
        ok: false,
        provider: 'fireblocks',
        environment: env,
        connectionState: 'error',
        testedAt,
        realApiChecked: true,
        message: 'Falha ao contactar a API oficial da Fireblocks.',
        error: err instanceof Error ? err.message : 'Erro desconhecido.',
      };
    }
  },

  async requestDepositAddress({ userId, pair, env, walletId }): Promise<AddressGenerationResult> {
    const apiKey = process.env.FIREBLOCKS_API_KEY?.trim();
    const privateKeyPem = process.env.FIREBLOCKS_PRIVATE_KEY_PEM?.trim();
    const vaultAccountId = walletId?.trim() || process.env.FIREBLOCKS_DEFAULT_VAULT_ID?.trim();
    const assetId = env === 'production' ? pair.fireblocksAssetProd : pair.fireblocksAssetSandbox;

    if (!apiKey || !privateKeyPem || !vaultAccountId) {
      return {
        ok: false,
        provider: 'fireblocks',
        environment: env,
        asset: pair.asset,
        networkCode: pair.networkCode,
        code: 'provider_not_configured',
        error: 'Fireblocks não configurada para geração de endereços (verifique FIREBLOCKS_API_KEY, FIREBLOCKS_PRIVATE_KEY_PEM e FIREBLOCKS_DEFAULT_VAULT_ID).',
      };
    }

    try {
      const baseUrl = getFireblocksBaseUrl(env);
      const path = `/v1/vault/accounts/${encodeURIComponent(vaultAccountId)}/${encodeURIComponent(assetId)}/addresses`;
      const bodyJson = JSON.stringify({
        description: `moneypay_${userId.slice(0, 24)}`,
        customerRefId: userId,
      });
      const jwt = signFireblocksJwt(path, bodyJson, apiKey, privateKeyPem);
      const res = await fetch(`${baseUrl}${path}`, {
        method: 'POST',
        headers: {
          'X-API-Key': apiKey,
          Authorization: `Bearer ${jwt}`,
          'Content-Type': 'application/json',
        },
        body: bodyJson,
      });
      if (!res.ok) {
        return {
          ok: false,
          provider: 'fireblocks',
          environment: env,
          asset: pair.asset,
          networkCode: pair.networkCode,
          code: 'provider_error',
          error: `Fireblocks API devolveu HTTP ${res.status}.`,
        };
      }
      const data = (await res.json()) as { address?: string; tag?: string; legacyAddress?: string };
      if (!data.address) {
        return {
          ok: false,
          provider: 'fireblocks',
          environment: env,
          asset: pair.asset,
          networkCode: pair.networkCode,
          code: 'provider_error',
          error: 'Fireblocks não devolveu endereço válido.',
        };
      }
      return {
        ok: true,
        provider: 'fireblocks',
        environment: env,
        asset: pair.asset,
        networkCode: pair.networkCode,
        address: data.address,
        memoTag: data.tag || undefined,
        code: 'ok',
      };
    } catch (err) {
      return {
        ok: false,
        provider: 'fireblocks',
        environment: env,
        asset: pair.asset,
        networkCode: pair.networkCode,
        code: 'provider_error',
        error: err instanceof Error ? err.message : 'Erro de comunicação Fireblocks.',
      };
    }
  },

  async queryWalletBalance({ pair, env, walletId }): Promise<WalletBalanceQueryResult> {
    const apiKey = process.env.FIREBLOCKS_API_KEY?.trim();
    const privateKeyPem = process.env.FIREBLOCKS_PRIVATE_KEY_PEM?.trim();
    const vaultAccountId = walletId?.trim() || process.env.FIREBLOCKS_DEFAULT_VAULT_ID?.trim();
    const assetId = env === 'production' ? pair.fireblocksAssetProd : pair.fireblocksAssetSandbox;

    if (!apiKey || !privateKeyPem || !vaultAccountId) {
      return {
        ok: false,
        provider: 'fireblocks',
        asset: pair.asset,
        networkCode: pair.networkCode,
        error: 'Fireblocks não configurada para consulta de saldo.',
      };
    }

    try {
      const baseUrl = getFireblocksBaseUrl(env);
      const path = `/v1/vault/accounts/${encodeURIComponent(vaultAccountId)}/${encodeURIComponent(assetId)}`;
      const jwt = signFireblocksJwt(path, '', apiKey, privateKeyPem);
      const res = await fetch(`${baseUrl}${path}`, {
        method: 'GET',
        headers: {
          'X-API-Key': apiKey,
          Authorization: `Bearer ${jwt}`,
        },
      });
      if (!res.ok) {
        return {
          ok: false,
          provider: 'fireblocks',
          asset: pair.asset,
          networkCode: pair.networkCode,
          error: `HTTP ${res.status} ao consultar saldo na Fireblocks.`,
        };
      }
      const data = (await res.json()) as { available?: string; total?: string };
      return {
        ok: true,
        provider: 'fireblocks',
        asset: pair.asset,
        networkCode: pair.networkCode,
        availableBalance: data.available,
        confirmedBalance: data.total,
        spendableBalance: data.available,
      };
    } catch (err) {
      return {
        ok: false,
        provider: 'fireblocks',
        asset: pair.asset,
        networkCode: pair.networkCode,
        error: err instanceof Error ? err.message : 'Erro ao consultar saldo Fireblocks.',
      };
    }
  },

  verifyWebhookSignature({ rawBody, headers }) {
    const publicKey = process.env.FIREBLOCKS_WEBHOOK_PUBLIC_KEY?.trim();
    if (!publicKey) {
      return { valid: false, reason: 'FIREBLOCKS_WEBHOOK_PUBLIC_KEY não configurada no servidor.' };
    }
    const sigHeader = headers['fireblocks-signature'];
    const receivedSig = Array.isArray(sigHeader) ? sigHeader[0] : sigHeader || '';
    if (!receivedSig) {
      return { valid: false, reason: 'Cabeçalho fireblocks-signature ausente.' };
    }
    const ok = verifyRsaSha512Base64(rawBody, publicKey, receivedSig);
    return { valid: ok, reason: ok ? 'Assinatura RSA-SHA512 válida.' : 'Assinatura RSA-SHA512 inválida.' };
  },
};
