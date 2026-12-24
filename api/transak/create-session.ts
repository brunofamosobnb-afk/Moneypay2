import type { VercelRequest, VercelResponse } from '@vercel/node';
import fs from 'fs';
import path from 'path';

const EVM_ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;
const TRON_ADDRESS_RE = /^T[1-9A-HJ-NP-Za-km-z]{33}$/;

interface ResolvedPlatformEvmWallets {
  bep20: string;
  polygon: string;
  btc: string;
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
    if (val && !TRON_ADDRESS_RE.test(val) && !EVM_ADDRESS_RE.test(val)) {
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
    btc: pickValidBtc([netMap.btc, netMap.BTC, data?.btcAddress]),
  };
}

async function fetchPlatformWallets(authHeader?: string): Promise<ResolvedPlatformEvmWallets> {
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

  if (authHeader && authHeader.startsWith('Bearer ')) {
    try {
      const restUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        projectId,
      )}/databases/${encodeURIComponent(databaseId)}/documents/platformSettings/wallets`;
      const docRes = await fetch(restUrl, {
        headers: { Authorization: authHeader },
      });
      if (docRes.ok) {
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
          ]),
        };
        if (extracted.bep20 || extracted.polygon || extracted.btc) {
          return extracted;
        }
      }
    } catch {
      // Continue to optional Admin SDK fallback
    }
  }

  if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    try {
      const { initializeApp, getApps, getApp, cert } = await import('firebase-admin/app');
      const { getFirestore } = await import('firebase-admin/firestore');
      const app = getApps().length
        ? getApp()
        : initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON)) });
      const adminDb =
        databaseId && databaseId !== '(default)' ? getFirestore(app, databaseId) : getFirestore(app);
      const snap = await adminDb.collection('platformSettings').doc('wallets').get();
      if (snap.exists) {
        return extractFromPlainDoc(snap.data() as Record<string, any>);
      }
    } catch {
      // Non-fatal fallback
    }
  }

  return empty;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { uid, email, fiatCurrency, fiatAmount, cryptoCurrency, network, walletAddress } = req.body || {};

    if (!uid || !fiatAmount || !cryptoCurrency) {
      return res.status(400).json({ error: 'Parâmetros obrigatórios em falta.' });
    }

    const cryptoUpper = String(cryptoCurrency).trim().toUpperCase();
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined;
    const platformWallets = await fetchPlatformWallets(authHeader);

    let resolvedNetwork: 'bsc' | 'polygon' | 'mainnet' = 'bsc';
    let resolvedWalletAddress = '';

    if (cryptoUpper === 'BTC') {
      resolvedNetwork = 'mainnet';
      resolvedWalletAddress = pickValidBtc([platformWallets.btc, walletAddress]);
      if (!resolvedWalletAddress) {
        return res.status(400).json({
          error: 'Endereço Bitcoin inválido ou não configurado em platformSettings/wallets.',
        });
      }
    } else {
      const reqNet = String(network || '').trim().toLowerCase();
      resolvedNetwork = reqNet === 'polygon' || reqNet === 'matic' ? 'polygon' : 'bsc';

      const clientEvmAddress = pickValidEvm([walletAddress]);

      if (resolvedNetwork === 'polygon') {
        if (platformWallets.polygon) {
          resolvedWalletAddress = platformWallets.polygon;
        } else if (platformWallets.bep20) {
          resolvedNetwork = 'bsc';
          resolvedWalletAddress = platformWallets.bep20;
        } else {
          resolvedWalletAddress = clientEvmAddress;
        }
      } else {
        if (platformWallets.bep20) {
          resolvedWalletAddress = platformWallets.bep20;
        } else if (platformWallets.polygon) {
          resolvedNetwork = 'polygon';
          resolvedWalletAddress = platformWallets.polygon;
        } else {
          resolvedWalletAddress = clientEvmAddress;
        }
      }

      if (
        !resolvedWalletAddress ||
        TRON_ADDRESS_RE.test(resolvedWalletAddress) ||
        !EVM_ADDRESS_RE.test(resolvedWalletAddress)
      ) {
        return res.status(400).json({
          error:
            'Endereço EVM (0x...) BEP20/Polygon inválido ou não configurado em platformSettings/wallets. Endereços TRON (T...) não são compatíveis com a rede selecionada.',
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
      return res.status(502).json({ error: 'Falha ao autenticar na Transak.', details: tokenData });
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
    const widgetRes = await fetch(`${gatewayBaseUrl}/api/v2/auth/session`, {
      method: 'POST',
      headers: widgetHeaders,
      body: JSON.stringify({
        widgetParams: {
          apiKey,
          referrerDomain: hostHeader || 'usemoneypay.site',
          fiatCurrency: normalizedFiat,
          fiatAmount: Number(fiatAmount),
          cryptoCurrency: cryptoUpper,
          network: resolvedNetwork,
          walletAddress: resolvedWalletAddress,
          disableWalletAddressForm: true,
          email: email || undefined,
          partnerCustomerId: uid,
          defaultPaymentMethod: 'credit_debit_card',
          themeColor: '000000',
        },
      }),
    });

    const widgetData = await widgetRes.json().catch(() => ({}));
    const widgetUrl = widgetData?.data?.widgetUrl || widgetData?.widgetUrl;

    if (!widgetRes.ok || !widgetUrl) {
      return res.status(502).json({ error: 'Falha ao gerar URL do checkout.', details: widgetData });
    }

    return res.status(200).json({
      widgetUrl,
      network: resolvedNetwork,
      walletAddress: resolvedWalletAddress,
    });
  } catch (error: any) {
    return res.status(500).json({ error: error.message || 'Erro interno no servidor.' });
  }
}
