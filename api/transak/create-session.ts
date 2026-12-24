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

function formatReadableTransakError(status: number, data: Record<string, any>, rawText: string): string {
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
  return rawText.trim() || `HTTP ${status}`;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { uid, email, fiatCurrency, fiatAmount, cryptoCurrency, network } = req.body || {};

    if (!uid || !fiatAmount || !cryptoCurrency) {
      return res.status(400).json({ error: 'Parâmetros obrigatórios em falta.' });
    }

    const cryptoUpper = String(cryptoCurrency).trim().toUpperCase();
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined;
    const walletLookup = await fetchPlatformWallets(authHeader);
    const platformWallets = walletLookup.wallets;

    if (!walletLookup.foundDoc && walletLookup.restStatus === 401) {
      return res.status(401).json({
        error: 'Sessão Firebase expirada ou inválida ao consultar carteiras da plataforma. Recarregue e tente novamente.',
      });
    }

    let resolvedNetwork: 'bsc' | 'polygon' | 'mainnet' = 'bsc';
    let resolvedWalletAddress = '';

    if (cryptoUpper === 'BTC') {
      resolvedNetwork = 'mainnet';
      resolvedWalletAddress = platformWallets.btc;
      if (!resolvedWalletAddress || !BTC_ADDRESS_RE.test(resolvedWalletAddress)) {
        return res.status(400).json({
          error:
            'Carteira de custódia da plataforma para Bitcoin (mainnet) não configurada. Peça ao Admin para guardar um endereço Bitcoin válido em Configurações > Redes Blockchain (platformSettings/wallets).',
        });
      }
    } else {
      const reqNet = String(network || '').trim().toLowerCase();
      const explicitPolygon = reqNet === 'polygon' || reqNet === 'matic';
      const explicitBsc = reqNet === 'bsc' || reqNet === 'bep20';

      if (explicitPolygon) {
        resolvedNetwork = 'polygon';
        resolvedWalletAddress = platformWallets.polygon;
        if (!resolvedWalletAddress) {
          return res.status(400).json({
            error:
              'Carteira de custódia da plataforma para a rede Polygon não configurada em platformSettings/wallets. Peça ao Admin para guardar o endereço Polygon (0x...) em Configurações > Redes Blockchain.',
          });
        }
      } else if (explicitBsc) {
        resolvedNetwork = 'bsc';
        resolvedWalletAddress = platformWallets.bep20;
        if (!resolvedWalletAddress) {
          return res.status(400).json({
            error:
              'Carteira de custódia da plataforma para a rede BNB Smart Chain (BEP20 / bsc) não configurada em platformSettings/wallets. Peça ao Admin para guardar o endereço BEP20 (0x...) em Configurações > Redes Blockchain.',
          });
        }
      } else if (platformWallets.bep20) {
        resolvedNetwork = 'bsc';
        resolvedWalletAddress = platformWallets.bep20;
      } else if (platformWallets.polygon) {
        resolvedNetwork = 'polygon';
        resolvedWalletAddress = platformWallets.polygon;
      } else {
        return res.status(400).json({
          error:
            'Nenhuma carteira de custódia EVM (BEP20/bsc ou Polygon) foi guardada pelo Admin em Configurações > Redes Blockchain (platformSettings/wallets).',
        });
      }

      if (
        !resolvedWalletAddress ||
        TRON_ADDRESS_RE.test(resolvedWalletAddress) ||
        !EVM_ADDRESS_RE.test(resolvedWalletAddress)
      ) {
        return res.status(400).json({
          error:
            'Endereço EVM (0x...) BEP20/Polygon inválido em platformSettings/wallets. Endereços TRON (T...) não são compatíveis com a rede selecionada.',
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

    const TRANSAK_COMMON_HEADERS = {
      'User-Agent': 'Mozilla/5.0 (compatible; MoneyPay-Server/1.0)',
      Accept: 'application/json',
      'Content-Type': 'application/json',
    };

    const tokenRes = await fetch(`${apiBaseUrl}/partners/api/v2/refresh-token`, {
      method: 'POST',
      headers: {
        ...TRANSAK_COMMON_HEADERS,
        'x-api-key': apiKey,
        'api-secret': apiSecret,
      },
      body: JSON.stringify({ apiKey }),
    });

    const tokenData = await tokenRes.json().catch(() => ({}));
    const accessToken = tokenData?.data?.accessToken;

    if (!tokenRes.ok || !accessToken) {
      const tokenErrText = formatReadableTransakError(tokenRes.status, tokenData || {}, '');
      return res.status(502).json({
        error: `Falha ao autenticar na Transak: ${tokenErrText}`,
        details: tokenData,
      });
    }

    const normalizedFiat = fiatCurrency === 'AOA' ? 'USD' : fiatCurrency || 'USD';
    const forwardedIp = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();

    const widgetHeaders: Record<string, string> = {
      ...TRANSAK_COMMON_HEADERS,
      'access-token': accessToken,
      'x-api-key': apiKey,
    };
    if (forwardedIp) {
      widgetHeaders['x-user-ip'] = forwardedIp;
    }

    const hostHeader = String(req.headers.host || 'usemoneypay.site').split(':')[0];
    const cleanUid = String(uid).trim();
    const cleanEmail = typeof email === 'string' && email.trim() ? email.trim() : undefined;

    const baseWidgetParams: Record<string, unknown> = {
      apiKey,
      referrerDomain: hostHeader || 'usemoneypay.site',
      fiatCurrency: normalizedFiat,
      fiatAmount: Number(fiatAmount),
      cryptoCurrency: cryptoUpper,
      network: resolvedNetwork,
      walletAddress: resolvedWalletAddress,
      disableWalletAddressForm: true,
      defaultPaymentMethod: 'credit_debit_card',
      themeColor: '000000',
    };

    const callTransakSession = async (customerFields: { email?: string; partnerCustomerId?: string }) => {
      const widgetParams: Record<string, unknown> = { ...baseWidgetParams };
      if (customerFields.email) widgetParams.email = customerFields.email;
      if (customerFields.partnerCustomerId) {
        widgetParams.partnerCustomerId = customerFields.partnerCustomerId;
      }

      const resp = await fetch(`${gatewayBaseUrl}/api/v2/auth/session`, {
        method: 'POST',
        headers: widgetHeaders,
        body: JSON.stringify({ widgetParams }),
      });
      const rawText = await resp.text();
      let data: Record<string, any> = {};
      try {
        data = rawText ? (JSON.parse(rawText) as Record<string, any>) : {};
      } catch {
        data = {};
      }
      const url = data?.data?.widgetUrl || data?.widgetUrl;
      return { resp, rawText, data, url };
    };

    let attempt = await callTransakSession({ email: cleanEmail, partnerCustomerId: cleanUid });

    if (
      (!attempt.resp.ok || !attempt.url) &&
      cleanEmail &&
      isTransakCustomerConflict(attempt.resp.status, attempt.data, attempt.rawText)
    ) {
      const emailOnlyAttempt = await callTransakSession({ email: cleanEmail });
      if (emailOnlyAttempt.resp.ok && emailOnlyAttempt.url) {
        attempt = emailOnlyAttempt;
      } else if (
        isTransakCustomerConflict(emailOnlyAttempt.resp.status, emailOnlyAttempt.data, emailOnlyAttempt.rawText)
      ) {
        const uidOnlyAttempt = await callTransakSession({ partnerCustomerId: cleanUid });
        attempt = uidOnlyAttempt;
      } else {
        attempt = emailOnlyAttempt;
      }
    }

    if (!attempt.resp.ok || !attempt.url) {
      const readableReason = formatReadableTransakError(
        attempt.resp.status,
        attempt.data,
        attempt.rawText,
      );
      return res.status(502).json({
        error: `Falha ao gerar URL do checkout: ${readableReason}`,
        transakStatus: attempt.resp.status,
        details:
          attempt.data && Object.keys(attempt.data).length > 0
            ? attempt.data
            : { raw: attempt.rawText || `HTTP ${attempt.resp.status}` },
      });
    }

    return res.status(200).json({
      widgetUrl: attempt.url,
      network: resolvedNetwork,
      walletAddress: resolvedWalletAddress,
    });
  } catch (error: any) {
    return res.status(500).json({ error: error.message || 'Erro interno no servidor.' });
  }
}
