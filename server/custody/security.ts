import crypto from 'crypto';

/**
 * In-memory sliding window rate limiter (per IP/route or UID).
 */
const rateBuckets = new Map<string, number[]>();

export function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number,
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const prev = rateBuckets.get(key) || [];
  const valid = prev.filter((ts) => now - ts < windowMs);
  if (valid.length >= maxRequests) {
    const oldest = valid[0];
    const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
    rateBuckets.set(key, valid);
    return { allowed: false, retryAfterSec };
  }
  valid.push(now);
  rateBuckets.set(key, valid);
  if (rateBuckets.size > 5000) {
    const firstKey = rateBuckets.keys().next().value;
    if (firstKey) rateBuckets.delete(firstKey);
  }
  return { allowed: true, retryAfterSec: 0 };
}

/**
 * In-memory webhook replay guard storing seen delivery IDs for 24h.
 */
const seenWebhookIds = new Map<string, number>();

export function markAndCheckWebhookReplay(deliveryId: string, maxAgeMs = 24 * 60 * 60 * 1000): boolean {
  const now = Date.now();
  for (const [k, ts] of seenWebhookIds.entries()) {
    if (now - ts > maxAgeMs) seenWebhookIds.delete(k);
  }
  if (!deliveryId || seenWebhookIds.has(deliveryId)) {
    return true; // duplicate / replay
  }
  seenWebhookIds.set(deliveryId, now);
  return false;
}

/**
 * Constant-time HMAC-SHA256 verification helper.
 */
export function verifyHmacSha256Hex(rawBody: Buffer, secret: string, receivedSig: string): boolean {
  if (!secret || !receivedSig) return false;
  const expectedHex = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const cleanReceived = receivedSig.trim().replace(/^sha256=/i, '');
  const a = Buffer.from(expectedHex, 'hex');
  const b = Buffer.from(cleanReceived, 'hex');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Constant-time RSA-SHA512 signature verification helper (used by Fireblocks webhooks).
 */
export function verifyRsaSha512Base64(rawBody: Buffer, publicKeyPem: string, signatureBase64: string): boolean {
  if (!publicKeyPem || !signatureBase64) return false;
  try {
    const normalizedPem = publicKeyPem.replace(/\\n/g, '\n');
    const verifier = crypto.createVerify('RSA-SHA512');
    verifier.update(rawBody);
    verifier.end();
    return verifier.verify(normalizedPem, signatureBase64.trim(), 'base64');
  } catch {
    return false;
  }
}

/**
 * Strict SSRF-safe HTTPS URL validator with allowlist support for custody providers.
 */
const ALLOWED_CUSTODY_HOSTS = new Set([
  'app.bitgo.com',
  'app.bitgo-test.com',
  'api.fireblocks.io',
  'sandbox-api.fireblocks.io',
  'blockstream.info',
  'mempool.space',
  'api.trongrid.io',
  'api.mainnet-beta.solana.com',
  's1.ripple.com',
  'xrplcluster.com',
]);

export function validateAllowedHttpsUrl(rawUrl: string, extraHosts: string[] = []): { valid: boolean; reason: string; url?: URL } {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') {
      return { valid: false, reason: 'Apenas HTTPS é permitido para ligações de custódia.' };
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '169.254.169.254' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return { valid: false, reason: 'Endereços locais ou privados são bloqueados por segurança.' };
    }
    const allowed = ALLOWED_CUSTODY_HOSTS.has(host) || extraHosts.map((h) => h.toLowerCase()).includes(host);
    if (!allowed) {
      return { valid: false, reason: `Domínio ${host} não consta na lista de hosts oficiais permitidos.` };
    }
    return { valid: true, reason: 'URL HTTPS oficial validado.', url: parsed };
  } catch {
    return { valid: false, reason: 'URL inválida.' };
  }
}

/**
 * Verifies Firebase Auth ID Token cryptographically using Google's public x509 certs.
 * Needs zero Firebase Admin IAM permissions and works on all Google-hosted projects.
 */
export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  projectId?: string;
  claims?: {
    admin?: boolean;
    superAdmin?: boolean;
    masterAdmin?: boolean;
    role?: string;
  };
}

let cachedCerts: Record<string, string> | null = null;
let cachedCertsExpiry = 0;

async function fetchGoogleSecureTokenCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (cachedCerts && now < cachedCertsExpiry) return cachedCerts;
  const res = await fetch('https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com');
  if (!res.ok) throw new Error('Falha ao obter certificados públicos Firebase Auth.');
  const cc = res.headers.get('cache-control') || '';
  const match = cc.match(/max-age=(\d+)/i);
  const ttlMs = match ? Math.min(Number(match[1]) * 1000, 6 * 60 * 60 * 1000) : 60 * 60 * 1000;
  cachedCerts = (await res.json()) as Record<string, string>;
  cachedCertsExpiry = now + ttlMs;
  return cachedCerts;
}

function base64UrlDecode(str: string): Buffer {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  return Buffer.from(str.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64');
}

export async function verifyFirebaseBearerToken(
  authHeader: string | undefined,
  expectedProjectId: string | string[],
): Promise<VerifiedFirebaseUser | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  try {
    const header = JSON.parse(base64UrlDecode(parts[0]).toString('utf8')) as { alg?: string; kid?: string };
    if (header.alg !== 'RS256' || !header.kid) return null;

    const certs = await fetchGoogleSecureTokenCerts();
    const certPem = certs[header.kid];
    if (!certPem) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();
    const validSig = verifier.verify(certPem, base64UrlDecode(parts[2]));
    if (!validSig) return null;

    const payload = JSON.parse(base64UrlDecode(parts[1]).toString('utf8')) as {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      iat?: number;
      email?: string;
      email_verified?: boolean;
      admin?: unknown;
      superAdmin?: unknown;
      masterAdmin?: unknown;
      role?: unknown;
    };

    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload.sub || !payload.exp || payload.exp <= nowSec) return null;
    if (payload.iat && payload.iat > nowSec + 300) return null;

    const allowedProjects = (Array.isArray(expectedProjectId) ? expectedProjectId : [expectedProjectId])
      .map((p) => p.trim())
      .filter(Boolean);

    if (allowedProjects.length > 0) {
      if (!payload.aud || !allowedProjects.includes(payload.aud)) return null;
      if (payload.iss !== `https://securetoken.google.com/${payload.aud}`) return null;
    }

    return {
      uid: payload.sub,
      email: payload.email || '',
      emailVerified: Boolean(payload.email_verified),
      projectId: payload.aud,
      claims: {
        admin: payload.admin === true,
        superAdmin: payload.superAdmin === true,
        masterAdmin: payload.masterAdmin === true,
        role: typeof payload.role === 'string' ? payload.role.trim().toLowerCase().slice(0, 40) : undefined,
      },
    };
  } catch {
    return null;
  }
}
