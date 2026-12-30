import crypto from 'crypto';
import { markAndCheckWebhookReplay } from './security.js';

const BITGO_TEST_ORIGIN = 'https://app.bitgo-test.com';
const BITGO_PROD_ORIGIN = 'https://app.bitgo.com';
const BITGO_TEST_JWKS_URL = `${BITGO_TEST_ORIGIN}/.well-known/jwks.json`;
const BITGO_PROD_JWKS_URL = `${BITGO_PROD_ORIGIN}/.well-known/jwks.json`;
const BITGO_ALLOWED_TEST_ISSUERS = new Set([
  'https://app.bitgo-test.com',
  'app.bitgo-test.com',
  'https://app.bitgo-test.com/',
  'bitgo-test',
]);
const BITGO_ALLOWED_PROD_ISSUERS = new Set([
  'https://app.bitgo.com',
  'app.bitgo.com',
  'https://app.bitgo.com/',
  'bitgo',
]);

export type BitgoWebhookEnvironment = 'sandbox' | 'production';

export function resolveBitgoWebhookOrigin(env: BitgoWebhookEnvironment = 'sandbox'): {
  environment: BitgoWebhookEnvironment;
  origin: string;
  jwksUrl: string;
  allowedIssuers: Set<string>;
} {
  if (env === 'production') {
    return {
      environment: 'production',
      origin: BITGO_PROD_ORIGIN,
      jwksUrl: BITGO_PROD_JWKS_URL,
      allowedIssuers: BITGO_ALLOWED_PROD_ISSUERS,
    };
  }
  return {
    environment: 'sandbox',
    origin: BITGO_TEST_ORIGIN,
    jwksUrl: BITGO_TEST_JWKS_URL,
    allowedIssuers: BITGO_ALLOWED_TEST_ISSUERS,
  };
}

export const DEFAULT_WEBHOOK_KEY_ID = 'money-pay-webhook-v1';
export const DEFAULT_WEBHOOK_KEY_NAME = 'MONEY PAY Webhook Key';
const FETCH_TIMEOUT_MS = 10_000;

export interface Ed25519Jwk {
  kty: 'OKP';
  crv: 'Ed25519';
  use: 'sig';
  alg: 'EdDSA';
  kid: string;
  x: string;
}

export interface BitgoJwksDocument {
  keys: Array<{
    kty: string;
    crv?: string;
    use?: string;
    alg?: string;
    kid?: string;
    x?: string;
    y?: string;
    n?: string;
    e?: string;
  }>;
}

interface StoredKeyPair {
  keyId: string;
  keyName: string;
  publicJwk: Ed25519Jwk;
  privateKey: crypto.KeyObject;
  publicKey: crypto.KeyObject;
  fingerprintSha256: string;
  createdAt: string;
  source: 'env' | 'ephemeral_memory';
}

// Strict server-side in-memory store (NEVER exposed to frontend, NEVER written to Firestore).
let activeKeyPair: StoredKeyPair | null = null;
const rotatedKeysArchive = new Map<string, StoredKeyPair>();

// Cached official BitGo JWKS strictly isolated per environment (sandbox vs production)
const cachedBitgoJwksByEnv = new Map<
  BitgoWebhookEnvironment,
  { doc: BitgoJwksDocument; fetchedAt: number; expiresAt: number }
>();

function base64UrlEncode(buf: Buffer | string): string {
  const b = typeof buf === 'string' ? Buffer.from(buf, 'utf8') : buf;
  return b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecode(str: string): Buffer {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  return Buffer.from(str.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64');
}

function computePublicKeyFingerprint(jwk: Ed25519Jwk): string {
  return crypto.createHash('sha256').update(`${jwk.kty}:${jwk.crv}:${jwk.x}`).digest('hex').slice(0, 24);
}

function loadPrivateKeyFromEnv(): StoredKeyPair | null {
  const rawPem = process.env.BITGO_WEBHOOK_SIGNING_PRIVATE_KEY_PEM?.trim();
  if (!rawPem) return null;
  try {
    const pem = rawPem.replace(/\\n/g, '\n');
    const privateKey = crypto.createPrivateKey({ key: pem, format: 'pem' });
    if (privateKey.asymmetricKeyType !== 'ed25519') {
      return null;
    }
    const publicKey = crypto.createPublicKey(privateKey);
    const exported = publicKey.export({ format: 'jwk' }) as { x?: string };
    if (!exported.x) return null;
    const keyId = process.env.BITGO_WEBHOOK_KEY_ID?.trim() || DEFAULT_WEBHOOK_KEY_ID;
    const publicJwk: Ed25519Jwk = {
      kty: 'OKP',
      crv: 'Ed25519',
      use: 'sig',
      alg: 'EdDSA',
      kid: keyId,
      x: exported.x,
    };
    return {
      keyId,
      keyName: DEFAULT_WEBHOOK_KEY_NAME,
      publicJwk,
      privateKey,
      publicKey,
      fingerprintSha256: computePublicKeyFingerprint(publicJwk),
      createdAt: new Date().toISOString(),
      source: 'env',
    };
  } catch {
    return null;
  }
}

export function getActiveWebhookKeyPair(): StoredKeyPair | null {
  const fromEnv = loadPrivateKeyFromEnv();
  if (fromEnv) {
    activeKeyPair = fromEnv;
    return fromEnv;
  }
  return activeKeyPair;
}

/**
 * Generates an Ed25519 key pair strictly on the server.
 * The private key NEVER leaves server memory; only the public JWKS and fingerprint are returned.
 */
export function generateWebhookSigningKeyPair(
  keyId = DEFAULT_WEBHOOK_KEY_ID,
  keyName = DEFAULT_WEBHOOK_KEY_NAME,
): {
  keyId: string;
  keyName: string;
  source: 'ephemeral_memory';
  publicJwks: { keys: [Ed25519Jwk] };
  fingerprintSha256: string;
  createdAt: string;
  persistenceWarning: string;
} {
  const cleanKeyId = keyId.trim().replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 64) || DEFAULT_WEBHOOK_KEY_ID;
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const exported = publicKey.export({ format: 'jwk' }) as { x?: string };
  if (!exported.x) throw new Error('Falha ao exportar chave pública Ed25519 em formato JWK.');

  const publicJwk: Ed25519Jwk = {
    kty: 'OKP',
    crv: 'Ed25519',
    use: 'sig',
    alg: 'EdDSA',
    kid: cleanKeyId,
    x: exported.x,
  };

  if (activeKeyPair) {
    rotatedKeysArchive.set(activeKeyPair.keyId, activeKeyPair);
  }

  const stored: StoredKeyPair = {
    keyId: cleanKeyId,
    keyName: keyName.trim().slice(0, 80) || DEFAULT_WEBHOOK_KEY_NAME,
    publicJwk,
    privateKey,
    publicKey,
    fingerprintSha256: computePublicKeyFingerprint(publicJwk),
    createdAt: new Date().toISOString(),
    source: 'ephemeral_memory',
  };
  activeKeyPair = stored;

  return {
    keyId: stored.keyId,
    keyName: stored.keyName,
    source: 'ephemeral_memory',
    publicJwks: { keys: [stored.publicJwk] },
    fingerprintSha256: stored.fingerprintSha256,
    createdAt: stored.createdAt,
    persistenceWarning:
      'Chave privada Ed25519 mantida exclusivamente em memória do servidor (nunca enviada ao frontend nem ao Firestore). Para persistência entre reinícios, configure BITGO_WEBHOOK_SIGNING_PRIVATE_KEY_PEM nos Secrets do servidor.',
  };
}

export function getPublicWebhookKeySummary() {
  const pair = getActiveWebhookKeyPair();
  if (!pair) {
    return {
      configured: false,
      source: 'none' as const,
      expectedKeyId: process.env.BITGO_WEBHOOK_KEY_ID?.trim() || DEFAULT_WEBHOOK_KEY_ID,
      keyName: DEFAULT_WEBHOOK_KEY_NAME,
      publicJwks: null,
      fingerprintSha256: null,
      keyPairMatchVerified: false,
      createdAt: null,
      envVarConfigured: Boolean(process.env.BITGO_WEBHOOK_SIGNING_PRIVATE_KEY_PEM?.trim()),
    };
  }
  let keyPairMatchVerified = false;
  try {
    const derived = crypto.createPublicKey({
      key: pair.publicJwk as unknown as crypto.JsonWebKey,
      format: 'jwk',
    });
    const probe = Buffer.from(`jwks-match:${pair.keyId}`, 'utf8');
    const sig = crypto.sign(null, probe, pair.privateKey);
    keyPairMatchVerified = crypto.verify(null, probe, derived, sig);
  } catch {
    keyPairMatchVerified = false;
  }
  return {
    configured: true,
    source: pair.source,
    keyId: pair.keyId,
    keyName: pair.keyName,
    publicJwks: { keys: [pair.publicJwk] },
    fingerprintSha256: pair.fingerprintSha256,
    keyPairMatchVerified,
    createdAt: pair.createdAt,
    envVarConfigured: Boolean(process.env.BITGO_WEBHOOK_SIGNING_PRIVATE_KEY_PEM?.trim()),
  };
}

/**
 * Fetches official BitGo JWKS strictly isolated by environment:
 * - sandbox:    https://app.bitgo-test.com/.well-known/jwks.json
 * - production: https://app.bitgo.com/.well-known/jwks.json
 */
export async function fetchBitgoJwks(
  env: BitgoWebhookEnvironment = 'sandbox',
  forceRefresh = false,
): Promise<{
  ok: boolean;
  environment: BitgoWebhookEnvironment;
  url: string;
  doc: BitgoJwksDocument | null;
  fetchedAt?: string;
  error?: string;
}> {
  const { jwksUrl } = resolveBitgoWebhookOrigin(env);
  const label = env === 'production' ? 'BitGo Production' : 'BitGo Test';
  const now = Date.now();
  const cached = cachedBitgoJwksByEnv.get(env);
  if (!forceRefresh && cached && now < cached.expiresAt) {
    return {
      ok: true,
      environment: env,
      url: jwksUrl,
      doc: cached.doc,
      fetchedAt: new Date(cached.fetchedAt).toISOString(),
    };
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(jwksUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) {
      return {
        ok: false,
        environment: env,
        url: jwksUrl,
        doc: null,
        error: `Falha ao obter JWKS oficial ${label} (HTTP ${res.status}).`,
      };
    }
    const doc = (await res.json()) as BitgoJwksDocument;
    if (!Array.isArray(doc?.keys) || doc.keys.length === 0) {
      return {
        ok: false,
        environment: env,
        url: jwksUrl,
        doc: null,
        error: `JWKS oficial ${label} devolveu lista de chaves vazia.`,
      };
    }
    cachedBitgoJwksByEnv.set(env, { doc, fetchedAt: now, expiresAt: now + 60 * 60 * 1000 });
    return {
      ok: true,
      environment: env,
      url: jwksUrl,
      doc,
      fetchedAt: new Date(now).toISOString(),
    };
  } catch (err) {
    return {
      ok: false,
      environment: env,
      url: jwksUrl,
      doc: null,
      error: err instanceof Error ? err.message : `Erro de rede ao obter JWKS ${label}.`,
    };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Fetches official BitGo Test JWKS (https://app.bitgo-test.com/.well-known/jwks.json).
 */
export async function fetchBitgoTestJwks(forceRefresh = false): Promise<{
  ok: boolean;
  url: string;
  doc: BitgoJwksDocument | null;
  fetchedAt?: string;
  error?: string;
}> {
  return fetchBitgoJwks('sandbox', forceRefresh);
}

export function assertBitgoWebhookEnvConfig(env: BitgoWebhookEnvironment = 'sandbox'): {
  ok: boolean;
  environment: BitgoWebhookEnvironment;
  origin: string;
  token: string;
  enterpriseId: string;
  error?: string;
} {
  const resolved = resolveBitgoWebhookOrigin(env);
  const token = process.env.BITGO_ACCESS_TOKEN?.trim() || '';
  const enterpriseId = process.env.BITGO_ENTERPRISE_ID?.trim() || '';
  const override = process.env.BITGO_API_BASE_URL?.trim() || '';
  if (override) {
    try {
      const host = new URL(override).hostname.toLowerCase();
      if (env === 'sandbox' && host === 'app.bitgo.com') {
        return {
          ok: false,
          environment: env,
          origin: resolved.origin,
          token: '',
          enterpriseId: '',
          error: 'Segurança: operação Sandbox bloqueada porque BITGO_API_BASE_URL aponta para Produção (app.bitgo.com).',
        };
      }
      if (env === 'production' && (host === 'app.bitgo-test.com' || host.includes('bitgo-test.com'))) {
        return {
          ok: false,
          environment: env,
          origin: resolved.origin,
          token: '',
          enterpriseId: '',
          error: 'Segurança: operação Produção bloqueada porque BITGO_API_BASE_URL aponta para Sandbox (app.bitgo-test.com).',
        };
      }
    } catch {
      return {
        ok: false,
        environment: env,
        origin: resolved.origin,
        token: '',
        enterpriseId: '',
        error: 'BITGO_API_BASE_URL inválido.',
      };
    }
  }
  if (!token) {
    return {
      ok: false,
      environment: env,
      origin: resolved.origin,
      token: '',
      enterpriseId,
      error: 'BITGO_ACCESS_TOKEN ausente no servidor.',
    };
  }
  if (!enterpriseId) {
    return {
      ok: false,
      environment: env,
      origin: resolved.origin,
      token,
      enterpriseId: '',
      error: 'BITGO_ENTERPRISE_ID ausente no servidor.',
    };
  }
  return { ok: true, environment: env, origin: resolved.origin, token, enterpriseId };
}

/**
 * Calls the official BitGo Policy API for the requested environment:
 * GET /api/policy/v1/enterprises/{ENTERPRISE_ID}/webhooks/keys
 */
export async function listBitgoWebhookKeys(env: BitgoWebhookEnvironment = 'sandbox'): Promise<{
  ok: boolean;
  environment: BitgoWebhookEnvironment;
  endpoint: string;
  legacyEndpointNote: string;
  keys: Array<Record<string, unknown>>;
  total: number;
  settings?: Record<string, unknown> | null;
  httpStatus?: number;
  error?: string;
}> {
  const cfg = assertBitgoWebhookEnvConfig(env);
  const label = env === 'production' ? 'BitGo Production' : 'BitGo Test';
  const endpoint = `${cfg.origin}/api/policy/v1/enterprises/${encodeURIComponent(cfg.enterpriseId || '{ENTERPRISE_ID}')}/webhooks/keys`;
  const legacyEndpointNote = `Endpoint oficial ${label}: /api/policy/v1/enterprises/{ENTERPRISE_ID}/webhooks/keys (a rota /api/v1/enterprise/{id}/webhooks/keys devolve HTTP 404).`;

  if (!cfg.ok) {
    return { ok: false, environment: env, endpoint, legacyEndpointNote, keys: [], total: 0, error: cfg.error };
  }

  try {
    const [keysRes, settingsRes] = await Promise.all([
      fetch(endpoint, {
        method: 'GET',
        headers: { Authorization: `Bearer ${cfg.token}`, Accept: 'application/json' },
      }),
      fetch(
        `${cfg.origin}/api/policy/v1/enterprises/${encodeURIComponent(cfg.enterpriseId)}/webhooks/settings`,
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${cfg.token}`, Accept: 'application/json' },
        },
      ),
    ]);

    const settings = settingsRes.ok ? ((await settingsRes.json()) as Record<string, unknown>) : null;
    if (!keysRes.ok) {
      const txt = await keysRes.text();
      return {
        ok: false,
        environment: env,
        endpoint,
        legacyEndpointNote,
        keys: [],
        total: 0,
        settings,
        httpStatus: keysRes.status,
        error: `${label} respondeu HTTP ${keysRes.status} ao listar chaves: ${txt.slice(0, 200)}`,
      };
    }
    const data = (await keysRes.json()) as { keys?: Array<Record<string, unknown>>; total?: number };
    const list = Array.isArray(data.keys) ? data.keys : [];
    return {
      ok: true,
      environment: env,
      endpoint,
      legacyEndpointNote,
      keys: list,
      total: typeof data.total === 'number' ? data.total : list.length,
      settings,
      httpStatus: keysRes.status,
    };
  } catch (err) {
    return {
      ok: false,
      environment: env,
      endpoint,
      legacyEndpointNote,
      keys: [],
      total: 0,
      error: err instanceof Error ? err.message : `Erro de rede ao consultar chaves na ${label}.`,
    };
  }
}

/**
 * Registers the active Ed25519 public JWKS on BitGo Test:
 * POST /api/policy/v1/enterprises/{ENTERPRISE_ID}/webhooks/keys
 * Requires real admin-provided X-BitGo-OTP (never invented or stored).
 */
export async function registerBitgoWebhookKey(params: {
  otp: string;
  keyName?: string;
  env?: BitgoWebhookEnvironment;
}): Promise<{
  ok: boolean;
  environment: BitgoWebhookEnvironment;
  endpoint: string;
  httpStatus?: number;
  registeredKey?: Record<string, unknown> | null;
  error?: string;
}> {
  const env: BitgoWebhookEnvironment = params.env === 'production' ? 'production' : 'sandbox';
  const cfg = assertBitgoWebhookEnvConfig(env);
  const endpoint = `${cfg.origin}/api/policy/v1/enterprises/${encodeURIComponent(cfg.enterpriseId || '{ENTERPRISE_ID}')}/webhooks/keys`;
  if (!cfg.ok) return { ok: false, environment: env, endpoint, error: cfg.error };

  const cleanOtp = params.otp.trim();
  if (!cleanOtp || !/^\d{6,10}$/.test(cleanOtp)) {
    return {
      ok: false,
      environment: env,
      endpoint,
      error: 'Código X-BitGo-OTP obrigatório (6 a 10 dígitos fornecidos pelo administrador no momento do registo).',
    };
  }

  const pair = getActiveWebhookKeyPair();
  if (!pair) {
    return {
      ok: false,
      environment: env,
      endpoint,
      error: 'Nenhuma chave Ed25519 ativa no servidor. Gere ou configure a chave primeiro.',
    };
  }

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'X-BitGo-OTP': cleanOtp,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        keyName: (params.keyName || pair.keyName || DEFAULT_WEBHOOK_KEY_NAME).trim().slice(0, 80),
        jwks: { keys: [pair.publicJwk] },
      }),
    });
    const text = await res.text();
    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = null;
    }
    if (!res.ok) {
      const apiMsg = parsed ? String(parsed.error || parsed.message || parsed.name || '') : text.slice(0, 200);
      return {
        ok: false,
        environment: env,
        endpoint,
        httpStatus: res.status,
        error:
          res.status === 401
            ? `Autenticação ou OTP recusado pela BitGo (${env}) (HTTP 401)${apiMsg ? `: ${apiMsg}` : '.'}`
            : res.status === 403
            ? `Sem permissão para registar Webhook Signing Key na BitGo (${env}) (HTTP 403)${apiMsg ? `: ${apiMsg}` : '.'}`
            : `BitGo (${env}) recusou o registo da chave (HTTP ${res.status})${apiMsg ? `: ${apiMsg}` : '.'}`,
      };
    }
    return { ok: true, environment: env, endpoint, httpStatus: res.status, registeredKey: parsed };
  } catch (err) {
    return {
      ok: false,
      environment: env,
      endpoint,
      error: err instanceof Error ? err.message : `Erro de rede ao registar chave na BitGo (${env}).`,
    };
  }
}

/**
 * Enables or disables webhook signing on BitGo Test Policy API:
 * PUT /api/policy/v1/enterprises/{ENTERPRISE_ID}/webhooks/settings
 * Accepts optional/required X-BitGo-OTP strictly in-flight (never stored or invented).
 */
export async function setBitgoWebhookSigningEnabled(params: {
  signingEnabled: boolean;
  otp?: string;
  env?: BitgoWebhookEnvironment;
}): Promise<{
  ok: boolean;
  environment: BitgoWebhookEnvironment;
  endpoint: string;
  httpStatus?: number;
  settings?: Record<string, unknown> | null;
  error?: string;
}> {
  const env: BitgoWebhookEnvironment = params.env === 'production' ? 'production' : 'sandbox';
  const cfg = assertBitgoWebhookEnvConfig(env);
  const endpoint = `${cfg.origin}/api/policy/v1/enterprises/${encodeURIComponent(cfg.enterpriseId || '{ENTERPRISE_ID}')}/webhooks/settings`;
  if (!cfg.ok) return { ok: false, environment: env, endpoint, error: cfg.error };

  const headers: Record<string, string> = {
    Authorization: `Bearer ${cfg.token}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  const cleanOtp = (params.otp || '').trim();
  if (cleanOtp) {
    if (!/^\d{6,10}$/.test(cleanOtp)) {
      return { ok: false, environment: env, endpoint, error: 'Código X-BitGo-OTP inválido (esperados 6 a 10 dígitos).' };
    }
    headers['X-BitGo-OTP'] = cleanOtp;
  }

  try {
    const res = await fetch(endpoint, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ signingEnabled: Boolean(params.signingEnabled) }),
    });
    const text = await res.text();
    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = null;
    }
    if (!res.ok) {
      const apiMsg = parsed ? String(parsed.error || parsed.message || parsed.name || '') : text.slice(0, 200);
      return {
        ok: false,
        environment: env,
        endpoint,
        httpStatus: res.status,
        settings: parsed,
        error:
          res.status === 401
            ? `Autenticação ou OTP recusado pela BitGo (${env}) (HTTP 401)${apiMsg ? `: ${apiMsg}` : '.'}`
            : res.status === 403
            ? `Sem permissão para alterar signingEnabled (HTTP 403)${apiMsg ? `: ${apiMsg}` : '.'}`
            : `BitGo (${env}) recusou alteração de signingEnabled (HTTP ${res.status})${apiMsg ? `: ${apiMsg}` : '.'}`,
      };
    }
    return { ok: true, environment: env, endpoint, httpStatus: res.status, settings: parsed };
  } catch (err) {
    return {
      ok: false,
      environment: env,
      endpoint,
      error: err instanceof Error ? err.message : `Erro de rede ao atualizar signingEnabled na BitGo (${env}).`,
    };
  }
}

/**
 * Revokes an old Webhook Signing Key ONLY after confirming another active key exists on BitGo Test.
 */
export async function revokeBitgoWebhookKey(params: {
  keyId: string;
  otp: string;
  confirmNewKeyId: string;
  env?: BitgoWebhookEnvironment;
}): Promise<{ ok: boolean; httpStatus?: number; error?: string }> {
  const env: BitgoWebhookEnvironment = params.env === 'production' ? 'production' : 'sandbox';
  const cfg = assertBitgoWebhookEnvConfig(env);
  if (!cfg.ok) return { ok: false, error: cfg.error };

  const cleanKeyId = params.keyId.trim();
  const cleanConfirm = params.confirmNewKeyId.trim();
  const cleanOtp = params.otp.trim();
  if (!cleanKeyId) return { ok: false, error: 'keyId em falta.' };
  if (!cleanConfirm || cleanConfirm === cleanKeyId) {
    return { ok: false, error: 'Por segurança, confirme o ID da nova chave ativa antes de revogar a chave antiga.' };
  }
  if (!/^\d{6,10}$/.test(cleanOtp)) {
    return { ok: false, error: 'Código X-BitGo-OTP inválido ou em falta.' };
  }

  const current = await listBitgoWebhookKeys(env);
  if (!current.ok) {
    return { ok: false, error: `Não foi possível confirmar a nova chave na BitGo (${env}): ${current.error}` };
  }
  const replacementExists = current.keys.some(
    (k) => String(k.id || k.keyId || k.kid || '') === cleanConfirm && String(k.status || 'ACTIVE').toUpperCase() !== 'REVOKED',
  );
  if (!replacementExists) {
    return {
      ok: false,
      error: `A nova chave de substituição não foi encontrada como ativa na BitGo (${env}). Revogação bloqueada.`,
    };
  }

  const endpoint = `${cfg.origin}/api/policy/v1/enterprises/${encodeURIComponent(cfg.enterpriseId)}/webhooks/keys/${encodeURIComponent(cleanKeyId)}`;
  try {
    const res = await fetch(endpoint, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'X-BitGo-OTP': cleanOtp,
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      const txt = await res.text();
      return {
        ok: false,
        httpStatus: res.status,
        error: `BitGo Test recusou a revogação (HTTP ${res.status}): ${txt.slice(0, 200)}`,
      };
    }
    rotatedKeysArchive.delete(cleanKeyId);
    return { ok: true, httpStatus: res.status };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Erro de rede ao revogar chave.' };
  }
}

/**
 * Verifies an inbound signed BitGo Test webhook JWT against:
 * 1) Official BitGo Test JWKS (matching kid)
 * 2) Asymmetric signature (ES256, RS256, EdDSA)
 * 3) Authorized issuer (iss) & expiration (exp)
 * 4) Raw HTTP body SHA-256 hash (`bodySha256`) using constant-time comparison
 * 5) Replay protection (`jti` / `evaluationId`)
 */
export async function verifyBitgoWebhookJwt(params: {
  authorizationHeader: string | undefined;
  rawBody: Buffer;
  env?: BitgoWebhookEnvironment;
  customJwksDoc?: BitgoJwksDocument;
  allowedIssuers?: Set<string>;
  skipReplayCheck?: boolean;
}): Promise<{
  valid: boolean;
  code: string;
  reason: string;
  kid?: string;
  iss?: string;
  alg?: string;
  evaluationId?: string;
  bodySha256Matched?: boolean;
  computedBodySha256Hex: string;
}> {
  const computedHex = crypto.createHash('sha256').update(params.rawBody).digest('hex');
  const computedB64Url = base64UrlEncode(crypto.createHash('sha256').update(params.rawBody).digest());

  const auth = params.authorizationHeader || '';
  if (!auth.startsWith('Bearer ')) {
    return {
      valid: false,
      code: 'missing_bearer_jwt',
      reason: 'Cabeçalho Authorization: Bearer <JWT> em falta.',
      computedBodySha256Hex: computedHex,
    };
  }
  const jwt = auth.slice(7).trim();
  const parts = jwt.split('.');
  if (parts.length !== 3) {
    return {
      valid: false,
      code: 'malformed_jwt',
      reason: 'JWT malformado (esperados 3 segmentos).',
      computedBodySha256Hex: computedHex,
    };
  }

  let header: { alg?: string; kid?: string; typ?: string };
  let payload: {
    iss?: string;
    exp?: number;
    nbf?: number;
    iat?: number;
    jti?: string;
    evaluationId?: string;
    bodySha256?: string;
  };
  try {
    header = JSON.parse(base64UrlDecode(parts[0]).toString('utf8'));
    payload = JSON.parse(base64UrlDecode(parts[1]).toString('utf8'));
  } catch {
    return {
      valid: false,
      code: 'invalid_jwt_json',
      reason: 'Falha ao descodificar header/payload JSON do JWT.',
      computedBodySha256Hex: computedHex,
    };
  }

  const alg = String(header.alg || '');
  if (!['ES256', 'RS256', 'EdDSA'].includes(alg)) {
    return {
      valid: false,
      code: 'unsupported_alg',
      reason: `Algoritmo JWT não autorizado: ${alg || 'vazio'}.`,
      alg,
      computedBodySha256Hex: computedHex,
    };
  }

  if (!header.kid) {
    return {
      valid: false,
      code: 'missing_kid',
      reason: 'JWT sem identificador de chave (kid).',
      alg,
      computedBodySha256Hex: computedHex,
    };
  }

  const targetEnv: BitgoWebhookEnvironment = params.env === 'production' ? 'production' : 'sandbox';
  const issuers = params.allowedIssuers || resolveBitgoWebhookOrigin(targetEnv).allowedIssuers;
  if (!payload.iss || !issuers.has(payload.iss)) {
    return {
      valid: false,
      code: 'unauthorized_issuer',
      reason: `Emissor (iss) não autorizado para BitGo (${targetEnv}): ${payload.iss || 'ausente'}.`,
      kid: header.kid,
      iss: payload.iss,
      alg,
      computedBodySha256Hex: computedHex,
    };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec - 60) {
    return {
      valid: false,
      code: 'jwt_expired',
      reason: 'JWT expirado ou sem campo exp válido.',
      kid: header.kid,
      iss: payload.iss,
      alg,
      computedBodySha256Hex: computedHex,
    };
  }
  if (typeof payload.nbf === 'number' && payload.nbf > nowSec + 60) {
    return {
      valid: false,
      code: 'jwt_not_yet_valid',
      reason: 'JWT ainda não é válido (nbf no futuro).',
      kid: header.kid,
      iss: payload.iss,
      alg,
      computedBodySha256Hex: computedHex,
    };
  }

  // Locate JWK by kid (with forced refresh once if using official BitGo JWKS)
  let jwk = params.customJwksDoc?.keys.find((k) => k.kid === header.kid);
  if (!jwk && !params.customJwksDoc) {
    const first = await fetchBitgoJwks(targetEnv, false);
    jwk = first.doc?.keys.find((k) => k.kid === header.kid);
    if (!jwk) {
      const refreshed = await fetchBitgoJwks(targetEnv, true);
      jwk = refreshed.doc?.keys.find((k) => k.kid === header.kid);
    }
  }
  if (!jwk) {
    return {
      valid: false,
      code: 'unknown_kid',
      reason: `Chave pública para kid "${header.kid}" não encontrada no JWKS oficial BitGo (${targetEnv}).`,
      kid: header.kid,
      iss: payload.iss,
      alg,
      computedBodySha256Hex: computedHex,
    };
  }

  // Verify asymmetric signature
  const signingInput = Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8');
  const signature = base64UrlDecode(parts[2]);
  let sigOk = false;
  try {
    const pubKey = crypto.createPublicKey({ key: jwk as crypto.JsonWebKey, format: 'jwk' });
    if (alg === 'EdDSA') {
      sigOk = crypto.verify(null, signingInput, pubKey, signature);
    } else if (alg === 'ES256') {
      sigOk = crypto.verify('sha256', signingInput, { key: pubKey, dsaEncoding: 'ieee-p1363' }, signature);
    } else if (alg === 'RS256') {
      sigOk = crypto.verify('sha256', signingInput, pubKey, signature);
    }
  } catch {
    sigOk = false;
  }

  if (!sigOk) {
    return {
      valid: false,
      code: 'invalid_signature',
      reason: 'Assinatura criptográfica do JWT inválida.',
      kid: header.kid,
      iss: payload.iss,
      alg,
      computedBodySha256Hex: computedHex,
    };
  }

  // Verify raw HTTP body SHA-256 against `bodySha256` claim (hex or base64url)
  const claimedHash = String(payload.bodySha256 || '').trim();
  if (!claimedHash) {
    return {
      valid: false,
      code: 'missing_body_sha256',
      reason: 'Claim bodySha256 em falta no JWT.',
      kid: header.kid,
      iss: payload.iss,
      alg,
      bodySha256Matched: false,
      computedBodySha256Hex: computedHex,
    };
  }

  let hashMatched = false;
  const aHex = Buffer.from(computedHex, 'utf8');
  const bHex = Buffer.from(claimedHash.toLowerCase(), 'utf8');
  if (aHex.length === bHex.length && crypto.timingSafeEqual(aHex, bHex)) {
    hashMatched = true;
  } else {
    const aB64 = Buffer.from(computedB64Url, 'utf8');
    const bB64 = Buffer.from(claimedHash.replace(/=+$/g, ''), 'utf8');
    if (aB64.length === bB64.length && crypto.timingSafeEqual(aB64, bB64)) {
      hashMatched = true;
    }
  }

  if (!hashMatched) {
    return {
      valid: false,
      code: 'body_sha256_mismatch',
      reason: 'Hash SHA-256 do corpo original não corresponde ao claim bodySha256 do JWT (corpo adulterado).',
      kid: header.kid,
      iss: payload.iss,
      alg,
      bodySha256Matched: false,
      computedBodySha256Hex: computedHex,
    };
  }

  // Replay protection
  if (!params.skipReplayCheck) {
    const replayId = `bitgo-policy:${payload.jti || payload.evaluationId || computedHex}`;
    if (markAndCheckWebhookReplay(replayId)) {
      return {
        valid: false,
        code: 'replay_detected',
        reason: 'Webhook duplicado bloqueado pela proteção anti-replay.',
        kid: header.kid,
        iss: payload.iss,
        alg,
        evaluationId: payload.evaluationId,
        bodySha256Matched: true,
        computedBodySha256Hex: computedHex,
      };
    }
  }

  return {
    valid: true,
    code: 'verified',
    reason: 'JWT, emissor, kid, assinatura e SHA-256 do corpo original verificados com sucesso.',
    kid: header.kid,
    iss: payload.iss,
    alg,
    evaluationId: payload.evaluationId,
    bodySha256Matched: true,
    computedBodySha256Hex: computedHex,
  };
}

/**
 * Signs a Policy Webhook evaluation response using MONEY PAY's Ed25519 private key.
 * Fail-closed: callers must NEVER approve (200) without passing explicit security rules.
 */
export function signPolicyWebhookResponse(params: {
  evaluationId: string;
  statusCode: number;
  decision: 'allow' | 'deny' | 'pending_review';
  reason: string;
}): {
  ok: boolean;
  jwt?: string;
  keyId?: string;
  payload?: Record<string, unknown>;
  error?: string;
} {
  const pair = getActiveWebhookKeyPair();
  if (!pair) {
    return { ok: false, error: 'Chave privada Ed25519 da MONEY PAY não configurada no servidor.' };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const header = { alg: 'EdDSA', typ: 'JWT', kid: pair.keyId };
  const payload = {
    iss: 'money-pay-webhook-test',
    evaluationId: params.evaluationId,
    statusCode: params.statusCode,
    decision: params.decision,
    reason: params.reason,
    iat: nowSec,
    exp: nowSec + 60,
  };

  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const sig = crypto.sign(null, Buffer.from(`${encodedHeader}.${encodedPayload}`, 'utf8'), pair.privateKey);
  return {
    ok: true,
    jwt: `${encodedHeader}.${encodedPayload}.${base64UrlEncode(sig)}`,
    keyId: pair.keyId,
    payload,
  };
}

/**
 * Executes a real cryptographic self-test for JWT verification, bodySha256 tamper detection,
 * unauthorized issuer rejection, replay protection, and Ed25519 Policy Webhook response signing.
 */
export async function runWebhookCryptoSelfTest(): Promise<{
  ok: boolean;
  testedAt: string;
  bitgoJwks: { ok: boolean; url: string; keyCount: number; kids: string[]; error?: string };
  localKey: { configured: boolean; keyId: string; source: string };
  tests: Array<{ id: string; label: string; ok: boolean; detail: string }>;
}> {
  const testedAt = new Date().toISOString();
  const jwksRes = await fetchBitgoTestJwks(false);
  const pair = getActiveWebhookKeyPair() || (() => {
    generateWebhookSigningKeyPair(DEFAULT_WEBHOOK_KEY_ID, DEFAULT_WEBHOOK_KEY_NAME);
    return activeKeyPair!;
  })();

  const tests: Array<{ id: string; label: string; ok: boolean; detail: string }> = [];

  // Build synthetic EdDSA JWT strictly for internal loopback unit verification (NOT claiming BitGo issued it!)
  const sampleBody = Buffer.from(JSON.stringify({ evaluationId: 'selftest-eval-001', type: 'policy_test' }), 'utf8');
  const bodyHash = crypto.createHash('sha256').update(sampleBody).digest('hex');
  const nowSec = Math.floor(Date.now() / 1000);
  const selfIssuer = new Set(['https://selftest.local']);
  const selfJwks: BitgoJwksDocument = { keys: [pair.publicJwk] };

  const signTestJwt = (overrides: Record<string, unknown> = {}) => {
    const h = base64UrlEncode(JSON.stringify({ alg: 'EdDSA', typ: 'JWT', kid: pair.keyId }));
    const p = base64UrlEncode(
      JSON.stringify({
        iss: 'https://selftest.local',
        jti: `selftest-${Date.now()}-${Math.random()}`,
        evaluationId: 'selftest-eval-001',
        bodySha256: bodyHash,
        iat: nowSec,
        exp: nowSec + 60,
        ...overrides,
      }),
    );
    const s = base64UrlEncode(crypto.sign(null, Buffer.from(`${h}.${p}`, 'utf8'), pair.privateKey));
    return `Bearer ${h}.${p}.${s}`;
  };

  // 1. Valid JWT + raw body SHA-256
  const t1 = await verifyBitgoWebhookJwt({
    authorizationHeader: signTestJwt(),
    rawBody: sampleBody,
    customJwksDoc: selfJwks,
    allowedIssuers: selfIssuer,
    skipReplayCheck: true,
  });
  tests.push({
    id: 'jwt_valid',
    label: 'Validação JWT + EdDSA + bodySha256 (corpo intacto)',
    ok: t1.valid,
    detail: t1.reason,
  });

  // 2. Tampered body rejected
  const tamperedBody = Buffer.from(JSON.stringify({ evaluationId: 'selftest-eval-001', type: 'TAMPERED' }), 'utf8');
  const t2 = await verifyBitgoWebhookJwt({
    authorizationHeader: signTestJwt(),
    rawBody: tamperedBody,
    customJwksDoc: selfJwks,
    allowedIssuers: selfIssuer,
    skipReplayCheck: true,
  });
  tests.push({
    id: 'sha256_tamper',
    label: 'Rejeição de corpo alterado (SHA-256)',
    ok: !t2.valid && t2.code === 'body_sha256_mismatch',
    detail: `Código retornado: ${t2.code}`,
  });

  // 3. Unauthorized issuer rejected
  const t3 = await verifyBitgoWebhookJwt({
    authorizationHeader: signTestJwt({ iss: 'https://evil.example' }),
    rawBody: sampleBody,
    customJwksDoc: selfJwks,
    allowedIssuers: selfIssuer,
    skipReplayCheck: true,
  });
  tests.push({
    id: 'iss_reject',
    label: 'Rejeição de emissor não autorizado (iss)',
    ok: !t3.valid && t3.code === 'unauthorized_issuer',
    detail: `Código retornado: ${t3.code}`,
  });

  // 4. Replay protection
  const replayJwt = signTestJwt({ jti: `replay-check-${Date.now()}` });
  await verifyBitgoWebhookJwt({
    authorizationHeader: replayJwt,
    rawBody: sampleBody,
    customJwksDoc: selfJwks,
    allowedIssuers: selfIssuer,
  });
  const t4b = await verifyBitgoWebhookJwt({
    authorizationHeader: replayJwt,
    rawBody: sampleBody,
    customJwksDoc: selfJwks,
    allowedIssuers: selfIssuer,
  });
  tests.push({
    id: 'replay_guard',
    label: 'Proteção anti-replay / idempotência',
    ok: !t4b.valid && t4b.code === 'replay_detected',
    detail: `Segunda entrega bloqueada (${t4b.code})`,
  });

  // 5. Outbound signed Policy Webhook response (fail-closed 403)
  const signedResp = signPolicyWebhookResponse({
    evaluationId: 'selftest-eval-001',
    statusCode: 403,
    decision: 'pending_review',
    reason: 'Teste: política fail-closed sem aprovação automática.',
  });
  let respVerified = false;
  if (signedResp.ok && signedResp.jwt) {
    const segs = signedResp.jwt.split('.');
    respVerified = crypto.verify(
      null,
      Buffer.from(`${segs[0]}.${segs[1]}`, 'utf8'),
      pair.publicKey,
      base64UrlDecode(segs[2]),
    );
  }
  tests.push({
    id: 'policy_response_sign',
    label: 'Assinatura Ed25519 de resposta Policy Webhook (evaluationId + 403)',
    ok: Boolean(signedResp.ok && respVerified),
    detail: respVerified
      ? `Resposta assinada com kid=${signedResp.keyId} e verificada com a chave pública.`
      : signedResp.error || 'Falha na verificação da assinatura da resposta.',
  });

  return {
    ok: jwksRes.ok && tests.every((t) => t.ok),
    testedAt,
    bitgoJwks: {
      ok: jwksRes.ok,
      url: jwksRes.url,
      keyCount: jwksRes.doc?.keys.length || 0,
      kids: (jwksRes.doc?.keys || []).map((k) => k.kid || 'sem-kid'),
      error: jwksRes.error,
    },
    localKey: {
      configured: true,
      keyId: pair.keyId,
      source: pair.source,
    },
    tests,
  };
}
