import type { VercelRequest, VercelResponse } from '@vercel/node';
import fs from 'fs';
import path from 'path';

const EVM_ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;
const TRON_ADDRESS_RE = /^T[1-9A-HJ-NP-Za-km-z]{33}$/;
const BTC_ADDRESS_RE = /^(bc1[a-zA-HJ-NP-Z0-9]{25,87}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/;

interface ResolvedPlatformEvmWallets {
  bep20: string;
  polygon: string;
  btc: string;
}

interface PlatformWalletLookupResult {
  wallets: ResolvedPlatformEvmWallets;
  foundDoc: boolean;
  restStatus?: number;
}

const DEFAULT_CLIENT_PROJECT_ID = 'brunofamoso-cd74b';

function getFirebaseTargets(): {
  allowedProjects: string[];
  appletProjectId: string;
  appletDatabaseId: string;
} {
  let fileProjectId = '';
  let fileDatabaseId = '';
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
        projectId?: string;
        firestoreDatabaseId?: string;
      };
      fileProjectId = (parsed.projectId || '').trim();
      fileDatabaseId = (parsed.firestoreDatabaseId || '').trim();
    }
  } catch {
    // Fallback to env/defaults
  }

  const envProjectId =
    process.env.FIREBASE_PROJECT_ID?.trim() || process.env.VITE_FIREBASE_PROJECT_ID?.trim() || '';
  const appletProjectId = fileProjectId || 'waking-veld-qm2sj';
  const appletDatabaseId =
    process.env.FIREBASE_DATABASE_ID?.trim() ||
    process.env.VITE_FIREBASE_DATABASE_ID?.trim() ||
    fileDatabaseId ||
    'ai-studio-71bce536-f7c7-45de-a434-a75306490956';

  return {
    allowedProjects: Array.from(
      new Set([envProjectId, DEFAULT_CLIENT_PROJECT_ID, appletProjectId].filter(Boolean)),
    ),
    appletProjectId,
    appletDatabaseId,
  };
}

function peekJwtAudience(authHeader?: string): string {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return '';
  try {
    const parts = authHeader.slice(7).trim().split('.');
    if (parts.length !== 3) return '';
    const pad = parts[1].length % 4 === 0 ? '' : '='.repeat(4 - (parts[1].length % 4));
    const json = Buffer.from(parts[1].replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64').toString('utf8');
    return ((JSON.parse(json) as { aud?: string }).aud || '').trim();
  } catch {
    return '';
  }
}

function pickValidEvm(candidates: Array<unknown>): string {
  for (const raw of candidates) {
    const val = typeof raw === 'string' ? raw.trim() : '';
    if (val && !TRON_ADDRESS_RE.test(val) && EVM_ADDRESS_RE.test(val)) {
      return val;
    }
  }
  return '';
}

function pickValidBtc(candidates: Array<unknown>): string {
  for (const raw of candidates) {
    const val = typeof raw === 'string' ? raw.trim() : '';
    if (val && !TRON_ADDRESS_RE.test(val) && !EVM_ADDRESS_RE.test(val) && BTC_ADDRESS_RE.test(val)) {
      return val;
    }
  }
  return '';
}

function extractFromPlainDoc(data: Record<string, any> | undefined): ResolvedPlatformEvmWallets {
  const netMap = (data?.networkAddresses || {}) as Record<string, unknown>;
  const cryptoMap = (data?.cryptoAddresses || {}) as Record<string, unknown>;

  return {
    bep20: pickValidEvm([
      netMap.bep20,
      netMap.BEP20,
      netMap.bsc,
      netMap.BSC,
      data?.bep20Address,
      cryptoMap.BEP20,
    ]),
    polygon: pickValidEvm([
      netMap.polygon,
      netMap.POLYGON,
      netMap.matic,
      netMap.MATIC,
      data?.polygonAddress,
      cryptoMap.Polygon,
      cryptoMap.POLYGON,
    ]),
    btc: pickValidBtc([netMap.btc, netMap.BTC, data?.btcAddress, cryptoMap.BTC]),
  };
}

async function fetchPlatformWallets(authHeader?: string): Promise<PlatformWalletLookupResult> {
  const empty: ResolvedPlatformEvmWallets = { bep20: '', polygon: '', btc: '' };
  const { allowedProjects, appletProjectId, appletDatabaseId } = getFirebaseTargets();
  const aud = peekJwtAudience(authHeader);
  const projectId = aud && allowedProjects.includes(aud) ? aud : DEFAULT_CLIENT_PROJECT_ID;
  const databaseId =
    projectId === DEFAULT_CLIENT_PROJECT_ID
      ? '(default)'
      : projectId === appletProjectId
      ? appletDatabaseId
      : process.env.FIREBASE_DATABASE_ID?.trim() || '(default)';

  let foundDoc = false;
  let restStatus: number | undefined;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    try {
      const restUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        projectId,
      )}/databases/${encodeURIComponent(databaseId)}/documents/platformSettings/wallets`;
      const docRes = await fetch(restUrl, {
        headers: { Authorization: authHeader },
      });
      restStatus = docRes.status;
      if (docRes.ok) {
        foundDoc = true;
        const docJson = (await docRes.json().catch(() => ({}))) as {
          fields?: Record<string, any>;
        };
        const fields = docJson.fields || {};
        const netFields = fields.networkAddresses?.mapValue?.fields || {};
        const cryptoFields = fields.cryptoAddresses?.mapValue?.fields || {};
        const extracted: ResolvedPlatformEvmWallets = {
          bep20: pickValidEvm([
            netFields.bep20?.stringValue,
            netFields.BEP20?.stringValue,
            netFields.bsc?.stringValue,
            netFields.BSC?.stringValue,
            fields.bep20Address?.stringValue,
            cryptoFields.BEP20?.stringValue,
          ]),
          polygon: pickValidEvm([
            netFields.polygon?.stringValue,
            netFields.POLYGON?.stringValue,
            netFields.matic?.stringValue,
            netFields.MATIC?.stringValue,
            fields.polygonAddress?.stringValue,
            cryptoFields.Polygon?.stringValue,
            cryptoFields.POLYGON?.stringValue,
          ]),
          btc: pickValidBtc([
            netFields.btc?.stringValue,
            netFields.BTC?.stringValue,
            fields.btcAddress?.stringValue,
            cryptoFields.BTC?.stringValue,
          ]),
        };
        return { wallets: extracted, foundDoc: true, restStatus };
      }
    } catch {
      // Continue to optional Admin SDK fallback
    }
  }

  if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    try {
      const { initializeApp, getApps, cert } = await import('firebase-admin/app');
      type ServiceAccountType = import('firebase-admin/app').ServiceAccount;
      const { getFirestore } = await import('firebase-admin/firestore');
      const appName = `transak-wallets-${projectId}`;
      const existingApp = getApps().find((a) => a.name === appName);
      const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON) as ServiceAccountType & {
        project_id?: string;
      };
      const app =
        existingApp || initializeApp({ credential: cert(sa), projectId }, appName);
      const adminDb =
        databaseId && databaseId !== '(default)' ? getFirestore(app, databaseId) : getFirestore(app);
      const snap = await adminDb.collection('platformSettings').doc('wallets').get();
      if (snap.exists) {
        return {
          wallets: extractFromPlainDoc(snap.data() as Record<string, any>),
          foundDoc: true,
          restStatus,
        };
      }
    } catch {
      // Non-fatal fallback
    }
  }

  return { wallets: empty, foundDoc, restStatus };
}

function isTransakCustomerConflict(status: number, data: Record<string, any>, rawText: string): boolean {
  const combined = `${status} ${JSON.stringify(data || {})} ${rawText || ''}`.toLowerCase();
  return (
    status === 409 ||
    /partnercustomerid|partner_customer_id|already exists|already associated|mismatch|customer.*exist|email.*conflict|conflict/i.test(
      combined,
    )
  );
}

function isCloudflareBlockResponse(rawText: string, contentType?: string | null): boolean {
  const ct = (contentType || '').toLowerCase();
  const sample = (rawText || '').slice(0, 4000).toLowerCase();
  const looksHtml =
    ct.includes('text/html') ||
    sample.includes('<!doctype html') ||
    sample.includes('<html');
  const hasCfMarker =
    sample.includes('cloudflare') ||
    sample.includes('attention required') ||
    sample.includes('you have been blocked') ||
    sample.includes('cf-ray') ||
    sample.includes('just a moment');
  return (looksHtml && hasCfMarker) || looksHtml;
}

function sanitizeReferrerDomain(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .split('/')[0]
    .split('?')[0]
    .split(':')[0]
    .trim();
  return cleaned || 'usemoneypay.site';
}

function formatReadableTransakError(status: number, data: Record<string, any>, rawText: string): string {
  if (isCloudflareBlockResponse(rawText)) {
    return `Acesso bloqueado temporariamente pelo firewall Cloudflare da Transak (HTTP ${status}).`;
  }
  const errPayload = data?.error || data;
  const nestedMsg =
    typeof data?.error === 'string'
      ? data.error
      : data?.error?.message || data?.message || data?.data?.message;
  if (nestedMsg && typeof nestedMsg === 'string') {
    return nestedMsg;
  }
  if (errPayload && typeof errPayload === 'object' && Object.keys(errPayload).length > 0) {
    return JSON.stringify(errPayload);
  }
  const cleanRaw = (rawText || '').trim();
  if (cleanRaw) {
    return cleanRaw.slice(0, 300);
  }
  return `HTTP ${status}`;
}

async function verifyCallerIdToken(authHeader?: string): Promise<{ uid: string; email?: string } | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  const { allowedProjects } = getFirebaseTargets();
  const aud = peekJwtAudience(authHeader);
  const projectId = aud && allowedProjects.includes(aud) ? aud : DEFAULT_CLIENT_PROJECT_ID;
  if (!allowedProjects.includes(projectId)) return null;

  try {
    const { getApps, initializeApp } = await import('firebase-admin/app');
    const { getAuth } = await import('firebase-admin/auth');
    const appName = `transak-session-auth-${projectId}`;
    const app = getApps().find((a) => a.name === appName) || initializeApp({ projectId }, appName);
    const decoded = await getAuth(app).verifyIdToken(token);
    if (!decoded?.uid) return null;
    return {
      uid: decoded.uid,
      email: typeof decoded.email === 'string' ? decoded.email.trim() : undefined,
    };
  } catch (err) {
    console.error('[TRANSAK_CREATE_SESSION] Falha ao verificar token Firebase:', {
      message: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const {
      uid,
      email,
      fiatCurrency,
      fiatAmount,
      cryptoCurrency,
      cryptoCurrencyCode,
      network,
      preferredPaymentMethod,
    } = req.body || {};

    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined;
    const verifiedUser = await verifyCallerIdToken(authHeader);
    if (!verifiedUser) {
      return res.status(401).json({
        error: 'Autenticação obrigatória com sessão Firebase verificada para iniciar o checkout.',
      });
    }

    const requestedUid = typeof uid === 'string' ? uid.trim() : '';
    if (requestedUid && requestedUid !== verifiedUser.uid) {
      return res.status(403).json({
        error: 'Identificador de utilizador incompatível com a sessão autenticada.',
      });
    }
    const cleanUid = verifiedUser.uid;

    const numericFiatAmount = Number(fiatAmount);
    if (!cleanUid || !Number.isFinite(numericFiatAmount) || numericFiatAmount <= 0) {
      return res.status(400).json({ error: 'Parâmetros obrigatórios em falta.' });
    }

    const cryptoUpper = String(cryptoCurrencyCode || cryptoCurrency || 'USDT')
      .trim()
      .toUpperCase() || 'USDT';
    const walletLookup = await fetchPlatformWallets(authHeader);
    const platformWallets = walletLookup.wallets;

    if (!walletLookup.foundDoc && walletLookup.restStatus === 401) {
      return res.status(401).json({
        error: 'Sessão Firebase expirada ou inválida ao consultar carteiras da plataforma. Recarregue e tente novamente.',
      });
    }

    if (!['USDT', 'USDC', 'BTC'].includes(cryptoUpper)) {
      return res.status(400).json({
        error: `Ativo não autorizado para compra por cartão: ${cryptoUpper}. Permitidos: USDT, USDC ou BTC.`,
      });
    }

    let resolvedNetwork: 'bsc' | 'polygon' | 'ethereum' | 'mainnet' = 'polygon';
    let resolvedWalletAddress = '';

    if (cryptoUpper === 'BTC') {
      resolvedNetwork = 'mainnet';
      resolvedWalletAddress =
        (process.env.TRANSAK_ALLOWED_WALLET_BTC || '').trim() || platformWallets.btc;
      if (!resolvedWalletAddress || !BTC_ADDRESS_RE.test(resolvedWalletAddress)) {
        return res.status(400).json({
          error:
            'Carteira de custódia da plataforma para Bitcoin (mainnet) não configurada. Configure um endereço BTC válido em platformSettings/wallets (ou TRANSAK_ALLOWED_WALLET_BTC).',
        });
      }
    } else {
      const reqNet = String(network || '').trim().toLowerCase();
      const envPolygon = (process.env.TRANSAK_ALLOWED_WALLET_POLYGON || '').trim();
      const envBsc = (process.env.TRANSAK_ALLOWED_WALLET_BSC || '').trim();
      const envEth = (process.env.TRANSAK_ALLOWED_WALLET_ETHEREUM || '').trim();
      const configuredPolygon = envPolygon || platformWallets.polygon;
      const configuredBsc = envBsc || platformWallets.bep20;
      const configuredEth = envEth;

      if (reqNet === 'bsc' || reqNet === 'bep20') {
        resolvedNetwork = 'bsc';
        resolvedWalletAddress = configuredBsc;
      } else if (reqNet === 'ethereum' || reqNet === 'erc20' || reqNet === 'eth') {
        resolvedNetwork = 'ethereum';
        resolvedWalletAddress = configuredEth;
      } else {
        resolvedNetwork = 'polygon';
        resolvedWalletAddress = configuredPolygon;
      }

      if (!resolvedWalletAddress) {
        return res.status(400).json({
          error:
            `Carteira de custódia autorizada para a rede ${resolvedNetwork} não configurada em platformSettings/wallets (ou variável TRANSAK_ALLOWED_WALLET_${resolvedNetwork.toUpperCase()}). Por segurança, nenhum endereço fixo é utilizado como fallback.`,
        });
      }

      if (
        TRON_ADDRESS_RE.test(resolvedWalletAddress) ||
        !EVM_ADDRESS_RE.test(resolvedWalletAddress)
      ) {
        return res.status(400).json({
          error:
            `Endereço EVM (0x...) inválido configurado para a rede ${resolvedNetwork}. Endereços TRON (T...) não são compatíveis.`,
        });
      }
    }

    const apiKey = process.env.VITE_TRANSAK_API_KEY;
    const apiSecret = process.env.TRANSAK_API_SECRET;
    const isProd = String(process.env.VITE_TRANSAK_ENV || 'STAGING').toUpperCase() === 'PRODUCTION';
    const apiBaseUrl = isProd ? 'https://api.transak.com' : 'https://api-stg.transak.com';
    const gatewayBaseUrl = isProd ? 'https://api-gateway.transak.com' : 'https://api-gateway-stg.transak.com';

    if (!apiKey || !apiSecret) {
      return res.status(500).json({ error: 'Credenciais Transak não configuradas no servidor.' });
    }

    const normalizedFiat = fiatCurrency === 'AOA' ? 'USD' : fiatCurrency || 'USD';
    const cleanEmail =
      (typeof email === 'string' && email.trim()) || verifiedUser.email || undefined;
    const widgetBaseUrl = isProd ? 'https://global.transak.com' : 'https://global-stg.transak.com';

    const proxyBaseUrl = (process.env.TRANSAK_PROXY_URL || '').trim().replace(/\/+$/, '');
    const buildTransakRequestUrl = (targetUrl: string): string =>
      proxyBaseUrl ? `${proxyBaseUrl}?target=${encodeURIComponent(targetUrl)}` : targetUrl;

    const TRANSAK_SERVER_HEADERS = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'User-Agent': 'Mozilla/5.0 (compatible; MoneyPay-Server/1.0)',
    };

    const tokenRes = await fetch(buildTransakRequestUrl(`${apiBaseUrl}/partners/api/v2/refresh-token`), {
      method: 'POST',
      headers: {
        ...TRANSAK_SERVER_HEADERS,
        'api-secret': apiSecret,
      },
      body: JSON.stringify({ apiKey }),
    });

    const tokenRawText = await tokenRes.text();
    const tokenBlockedByCf = isCloudflareBlockResponse(tokenRawText, tokenRes.headers.get('content-type'));
    let tokenData: Record<string, any> = {};
    if (!tokenBlockedByCf) {
      try {
        tokenData = tokenRawText ? (JSON.parse(tokenRawText) as Record<string, any>) : {};
      } catch {
        tokenData = {};
      }
    }
    const accessToken = tokenData?.data?.accessToken;

    if (tokenBlockedByCf || !tokenRes.ok || !accessToken) {
      const tokenErrText = formatReadableTransakError(tokenRes.status, tokenData || {}, tokenRawText);
      return res.status(502).json({
        error: `Falha ao autenticar na Transak: ${tokenErrText}`,
        transakStatus: tokenRes.status,
        details: tokenBlockedByCf ? { message: tokenErrText } : tokenData,
      });
    }

    const rawForwarded = Array.isArray(req.headers['x-forwarded-for'])
      ? req.headers['x-forwarded-for'][0]
      : req.headers['x-forwarded-for'];
    const rawCandidateIp = String(rawForwarded || req.socket?.remoteAddress || '')
      .split(',')[0]
      .trim()
      .replace(/^::ffff:/i, '');
    const isLocalOrInvalidIp =
      !rawCandidateIp ||
      rawCandidateIp === 'unknown' ||
      rawCandidateIp === '::1' ||
      rawCandidateIp === '127.0.0.1' ||
      rawCandidateIp === '0.0.0.0' ||
      rawCandidateIp.startsWith('10.') ||
      rawCandidateIp.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(rawCandidateIp);
    const clientIp = isLocalOrInvalidIp ? '8.8.8.8' : rawCandidateIp;

    const widgetHeaders: Record<string, string> = {
      ...TRANSAK_SERVER_HEADERS,
      'access-token': accessToken,
      'x-api-key': apiKey,
      'x-user-ip': clientIp,
    };

    const referrerDomain = sanitizeReferrerDomain(
      Array.isArray(req.headers['x-forwarded-host'])
        ? req.headers['x-forwarded-host'][0]
        : String(req.headers['x-forwarded-host'] || req.headers.host || 'usemoneypay.site'),
    );

    const rawPreferredMethod = String(preferredPaymentMethod || '').trim().toLowerCase();
    const defaultPaymentMethod: 'credit_debit_card' | 'apple_pay' =
      rawPreferredMethod === 'apple_pay' ? 'apple_pay' : 'credit_debit_card';

    const baseWidgetParams: Record<string, unknown> = {
      apiKey,
      referrerDomain,
      productsAvailed: 'BUY',
      fiatCurrency: normalizedFiat,
      fiatAmount: numericFiatAmount,
      cryptoCurrencyCode: cryptoUpper,
      cryptoCurrencyList: cryptoUpper,
      network: resolvedNetwork,
      walletAddress: resolvedWalletAddress,
      partnerCustomerId: cleanUid,
      disableWalletAddressForm: true,
      defaultPaymentMethod,
      themeColor: '000000',
    };

    const callTransakSession = async (includeEmail: boolean) => {
      const widgetParams: Record<string, unknown> = {
        ...baseWidgetParams,
        partnerCustomerId: cleanUid,
      };
      if (includeEmail && cleanEmail) {
        widgetParams.email = cleanEmail;
      }

      const resp = await fetch(buildTransakRequestUrl(`${gatewayBaseUrl}/api/v2/auth/session`), {
        method: 'POST',
        headers: widgetHeaders,
        body: JSON.stringify({ widgetParams }),
      });
      const rawText = await resp.text();
      const blockedByCf = isCloudflareBlockResponse(rawText, resp.headers.get('content-type'));
      let data: Record<string, any> = {};
      if (!blockedByCf) {
        try {
          data = rawText ? (JSON.parse(rawText) as Record<string, any>) : {};
        } catch {
          data = {};
        }
      }
      const sessionId =
        typeof data?.data?.sessionId === 'string'
          ? data.data.sessionId.trim()
          : typeof data?.sessionId === 'string'
          ? data.sessionId.trim()
          : '';
      const rawUrl = typeof data?.data?.widgetUrl === 'string'
        ? data.data.widgetUrl.trim()
        : typeof data?.widgetUrl === 'string'
        ? data.widgetUrl.trim()
        : '';
      let url = rawUrl;
      if (!url && sessionId) {
        const built = new URL(widgetBaseUrl);
        built.searchParams.set('apiKey', apiKey);
        built.searchParams.set('sessionId', sessionId);
        url = built.toString();
      }
      return { resp, rawText, data, url, sessionId, blockedByCf };
    };

    let attempt = await callTransakSession(Boolean(cleanEmail));

    // Never strip partnerCustomerId: on customer conflict, retry with partnerCustomerId only (without email).
    if (
      !attempt.blockedByCf &&
      (!attempt.resp.ok || !attempt.url) &&
      cleanEmail &&
      isTransakCustomerConflict(attempt.resp.status, attempt.data, attempt.rawText)
    ) {
      attempt = await callTransakSession(false);
    }

    if (attempt.blockedByCf || !attempt.resp.ok || !attempt.url) {
      const readableReason = formatReadableTransakError(
        attempt.resp.status,
        attempt.data,
        attempt.rawText,
      );
      return res.status(502).json({
        error: `Falha ao gerar URL do checkout: ${readableReason}`,
        transakStatus: attempt.resp.status,
        details:
          !attempt.blockedByCf && attempt.data && Object.keys(attempt.data).length > 0
            ? attempt.data
            : { message: readableReason },
      });
    }

    return res.status(200).json({
      widgetUrl: attempt.url,
      ...(attempt.sessionId ? { sessionId: attempt.sessionId } : {}),
      partnerCustomerId: cleanUid,
      cryptoCurrencyCode: cryptoUpper,
      referrerDomain,
      network: resolvedNetwork,
      walletAddress: resolvedWalletAddress,
      defaultPaymentMethod,
    });
  } catch (error: any) {
    return res.status(500).json({ error: error.message || 'Erro interno no servidor.' });
  }
}
