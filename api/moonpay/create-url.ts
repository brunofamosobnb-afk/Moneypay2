import type { VercelRequest, VercelResponse } from '@vercel/node';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const DEFAULT_CLIENT_PROJECT_ID = 'brunofamoso-cd74b';
const ALLOWED_MOONPAY_CURRENCIES = new Set(['usdt_trc20', 'usdt', 'usdt_bsc', 'usdt_polygon', 'usdc', 'btc']);
const TRON_ADDRESS_RE = /^T[1-9A-HJ-NP-Za-km-z]{33}$/;
const EVM_ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;
const BTC_ADDRESS_RE = /^(bc1[a-zA-HJ-NP-Z0-9]{25,87}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/;

function getFirebaseTargets(): {
  allowedProjects: string[];
  appletProjectId: string;
} {
  let fileProjectId = '';
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
        projectId?: string;
      };
      fileProjectId = (parsed.projectId || '').trim();
    }
  } catch {
    // Fallback to env/defaults
  }

  const envProjectId =
    process.env.FIREBASE_PROJECT_ID?.trim() || process.env.VITE_FIREBASE_PROJECT_ID?.trim() || '';
  const appletProjectId = fileProjectId || 'waking-veld-qm2sj';

  return {
    allowedProjects: Array.from(
      new Set([envProjectId, DEFAULT_CLIENT_PROJECT_ID, appletProjectId].filter(Boolean)),
    ),
    appletProjectId,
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
    const appName = `moonpay-url-auth-${projectId}`;
    const app = getApps().find((a) => a.name === appName) || initializeApp({ projectId }, appName);
    const decoded = await getAuth(app).verifyIdToken(token);
    if (!decoded?.uid) return null;
    return {
      uid: decoded.uid,
      email: typeof decoded.email === 'string' ? decoded.email.trim() : undefined,
    };
  } catch (err) {
    console.error('[MOONPAY_CREATE_URL] Falha ao verificar token Firebase:', {
      message: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

function isValidAddressForCurrency(currencyCode: string, address: string): boolean {
  if (!address) return false;
  if (currencyCode === 'usdt_trc20') return TRON_ADDRESS_RE.test(address);
  if (currencyCode === 'btc') return BTC_ADDRESS_RE.test(address);
  if (currencyCode === 'usdt_bsc' || currencyCode === 'usdt_polygon' || currencyCode === 'usdc') {
    return EVM_ADDRESS_RE.test(address);
  }
  return TRON_ADDRESS_RE.test(address) || EVM_ADDRESS_RE.test(address);
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined;
    const verifiedUser = await verifyCallerIdToken(authHeader);
    if (!verifiedUser) {
      return res.status(401).json({
        error: 'Autenticação obrigatória com sessão Firebase verificada.',
      });
    }

    const {
      externalCustomerId,
      uid,
      email,
      baseCurrencyAmount,
      currencyCode,
      walletAddress,
    } = req.body || {};

    const requestedUid = String(externalCustomerId || uid || '').trim();
    if (requestedUid && requestedUid !== verifiedUser.uid) {
      return res.status(403).json({
        error: 'Identificador de utilizador incompatível com a sessão autenticada.',
      });
    }

    const amountUsd = Number(baseCurrencyAmount);
    if (!Number.isFinite(amountUsd) || amountUsd <= 0) {
      return res.status(400).json({
        error: 'Valor baseCurrencyAmount inválido (deve ser superior a 0 USD).',
      });
    }

    const apiKey = process.env.VITE_MOONPAY_API_KEY?.trim();
    const secretKey = process.env.MOONPAY_SECRET_KEY?.trim();
    if (!apiKey || !secretKey) {
      console.error('[MOONPAY_CREATE_URL] Credenciais MoonPay em falta:', {
        hasApiKey: Boolean(apiKey),
        hasSecretKey: Boolean(secretKey),
      });
      return res.status(500).json({
        error: 'Credenciais MoonPay (VITE_MOONPAY_API_KEY / MOONPAY_SECRET_KEY) não configuradas no servidor.',
      });
    }

    const isSandbox = String(process.env.VITE_MOONPAY_ENV || 'SANDBOX').toUpperCase() === 'SANDBOX';
    const baseUrl = isSandbox ? 'https://buy-sandbox.moonpay.com' : 'https://buy.moonpay.com';

    const requestedCurrency = String(currencyCode || 'usdt_trc20').trim().toLowerCase();
    const resolvedCurrency = ALLOWED_MOONPAY_CURRENCIES.has(requestedCurrency)
      ? requestedCurrency
      : 'usdt_trc20';

    const resolvedEmail =
      (typeof email === 'string' && email.trim()) || verifiedUser.email || '';

    const url = new URL(baseUrl);
    url.searchParams.set('apiKey', apiKey);
    url.searchParams.set('currencyCode', resolvedCurrency);
    url.searchParams.set('externalCustomerId', verifiedUser.uid);
    if (resolvedEmail) {
      url.searchParams.set('email', resolvedEmail);
    }
    url.searchParams.set('baseCurrencyCode', 'usd');
    url.searchParams.set('baseCurrencyAmount', amountUsd.toFixed(2));
    url.searchParams.set('theme', 'dark');

    const cleanWalletAddress = typeof walletAddress === 'string' ? walletAddress.trim() : '';
    if (cleanWalletAddress && isValidAddressForCurrency(resolvedCurrency, cleanWalletAddress)) {
      url.searchParams.set('walletAddress', cleanWalletAddress);
    }

    // MoonPay requires HMAC-SHA256 (Base64) over the query string including leading '?'
    const signature = crypto
      .createHmac('sha256', secretKey)
      .update(url.search)
      .digest('base64');

    const signedUrl = `${url.toString()}&signature=${encodeURIComponent(signature)}`;

    return res.status(200).json({
      url: signedUrl,
      environment: isSandbox ? 'SANDBOX' : 'PRODUCTION',
      currencyCode: resolvedCurrency,
      externalCustomerId: verifiedUser.uid,
      baseCurrencyAmount: Number(amountUsd.toFixed(2)),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro interno ao gerar URL da MoonPay.';
    console.error('[MOONPAY_CREATE_URL] Erro inesperado:', message);
    return res.status(500).json({ error: message });
  }
}
