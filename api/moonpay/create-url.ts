import type { VercelRequest, VercelResponse } from '@vercel/node';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const DEFAULT_CLIENT_PROJECT_ID = 'brunofamoso-cd74b';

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
    } = req.body || {};

    const requestedUid = String(externalCustomerId || uid || '').trim();
    if (requestedUid && requestedUid !== verifiedUser.uid) {
      return res.status(403).json({
        error: 'Identificador de utilizador incompatível com a sessão autenticada.',
      });
    }

    const cleanEnv = (val?: string) => (val || '').replace(/['"]/g, '').trim();
    const apiKey = cleanEnv(process.env.VITE_MOONPAY_API_KEY);
    const secretKey = cleanEnv(process.env.MOONPAY_SECRET_KEY);
    if (!apiKey || !secretKey) {
      console.error('[MOONPAY_CREATE_URL] Credenciais MoonPay em falta:', {
        hasApiKey: Boolean(apiKey),
        hasSecretKey: Boolean(secretKey),
      });
      return res.status(500).json({
        error: 'Credenciais MoonPay (VITE_MOONPAY_API_KEY / MOONPAY_SECRET_KEY) não configuradas no servidor.',
      });
    }

    const rawEnv = cleanEnv(process.env.VITE_MOONPAY_ENV) || 'SANDBOX';
    const isSandbox = rawEnv.toUpperCase() === 'SANDBOX';

    if (secretKey.startsWith('wk_')) {
      return res.status(500).json({
        error: 'MOONPAY_SECRET_KEY contém uma Webhook Key (wk_...). Use a Secret Key (sk_test_... ou sk_live_...) do painel da MoonPay.',
      });
    }
    if (apiKey.startsWith('sk_')) {
      return res.status(500).json({
        error: 'VITE_MOONPAY_API_KEY contém uma Secret Key (sk_...). Use a Publishable Key (pk_test_... ou pk_live_...).',
      });
    }
    if (!secretKey.startsWith('sk_test_') && !secretKey.startsWith('sk_live_')) {
      return res.status(500).json({
        error: 'MOONPAY_SECRET_KEY inválida: deve começar por sk_test_ (Sandbox) ou sk_live_ (Produção).',
      });
    }
    if (
      (apiKey.startsWith('pk_test_') && !secretKey.startsWith('sk_test_')) ||
      (apiKey.startsWith('pk_live_') && !secretKey.startsWith('sk_live_'))
    ) {
      return res.status(500).json({
        error: 'VITE_MOONPAY_API_KEY e MOONPAY_SECRET_KEY pertencem a ambientes diferentes (test vs live).',
      });
    }
    if (
      (isSandbox && apiKey.startsWith('pk_live_')) ||
      (!isSandbox && apiKey.startsWith('pk_test_'))
    ) {
      return res.status(500).json({
        error: `VITE_MOONPAY_ENV (${rawEnv}) não corresponde ao prefixo da VITE_MOONPAY_API_KEY (${apiKey.slice(0, 8)}...).`,
      });
    }

    if (isSandbox) {
      const sandboxUrl = `https://buy-sandbox.moonpay.com?apiKey=${encodeURIComponent(apiKey)}&currencyCode=usdt_trx&externalCustomerId=${encodeURIComponent(verifiedUser.uid)}`;

      console.info('[MOONPAY_CREATE_URL] Sandbox URL (diagnostico):', {
        env: 'SANDBOX',
        apiKeyPrefix: apiKey.slice(0, 12),
        apiKeyLen: apiKey.length,
        secretKeyPrefix: secretKey.slice(0, 12),
        secretKeyLen: secretKey.length,
        signed: false,
      });

      return res.status(200).json({
        url: sandboxUrl,
        environment: 'SANDBOX',
        defaultCurrencyCode: 'usdt_trx',
        externalCustomerId: verifiedUser.uid,
        debugUrl: sandboxUrl,
        apiKeyPrefix: apiKey.slice(0, 12),
        secretKeyPrefix: secretKey.slice(0, 12),
        secretKeyLength: secretKey.length,
      });
    }

    const baseUrl = 'https://buy.moonpay.com';

    const wallets = {
      usdt_trx:
        cleanEnv(process.env.MOONPAY_WALLET_USDT_TRX) ||
        cleanEnv(process.env.MOONPAY_TREASURY_WALLET_ADDRESS) ||
        'TTEqC77hENdo3gQ9kZMW3z2oA3iYaWCqv2',
      usdt_bsc:
        cleanEnv(process.env.MOONPAY_WALLET_USDT_BSC) ||
        '0xee7ba2c6540e126a1a4de3b7558f621052d89b60',
    };

    const url = new URL(baseUrl);
    url.searchParams.set('apiKey', apiKey);
    url.searchParams.set('defaultCurrencyCode', 'usdt_trx');
    url.searchParams.set('externalCustomerId', verifiedUser.uid);
    url.searchParams.set('walletAddresses', JSON.stringify(wallets));

    // MoonPay official signing rule: HMAC-SHA256 (Base64) over exact url.search starting with '?'
    const signature = crypto
      .createHmac('sha256', secretKey)
      .update(url.search)
      .digest('base64');
    url.searchParams.set('signature', signature);

    console.info('[MOONPAY_CREATE_URL] Production URL assinada:', {
      env: 'PRODUCTION',
      apiKeyPrefix: apiKey.slice(0, 12),
      apiKeyLen: apiKey.length,
      secretKeyLen: secretKey.length,
      paramKeys: Array.from(url.searchParams.keys()),
    });

    return res.status(200).json({
      url: url.toString(),
      environment: 'PRODUCTION',
      defaultCurrencyCode: 'usdt_trx',
      externalCustomerId: verifiedUser.uid,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro interno ao gerar URL da MoonPay.';
    console.error('[MOONPAY_CREATE_URL] Erro inesperado:', message);
    return res.status(500).json({ error: message });
  }
}
