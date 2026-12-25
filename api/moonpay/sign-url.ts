import type { VercelRequest, VercelResponse } from '@vercel/node';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const DEFAULT_CLIENT_PROJECT_ID = 'brunofamoso-cd74b';
const ALLOWED_MOONPAY_ORIGINS = new Set([
  'https://buy.moonpay.com',
  'https://buy-sandbox.moonpay.com',
]);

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
    const appName = `moonpay-sign-auth-${projectId}`;
    const app = getApps().find((a) => a.name === appName) || initializeApp({ projectId }, appName);
    const decoded = await getAuth(app).verifyIdToken(token);
    if (!decoded?.uid) return null;
    return {
      uid: decoded.uid,
      email: typeof decoded.email === 'string' ? decoded.email.trim() : undefined,
    };
  } catch (err) {
    console.error('[MOONPAY_SIGN_URL] Falha ao verificar token Firebase:', {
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

    const rawUrl = req.body?.url;
    if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
      return res.status(400).json({ error: 'Parâmetro url inválido.' });
    }

    let parsed: URL;
    try {
      parsed = new URL(rawUrl.trim());
    } catch {
      return res.status(400).json({ error: 'Formato de URL inválido.' });
    }

    if (parsed.protocol !== 'https:' || !ALLOWED_MOONPAY_ORIGINS.has(parsed.origin)) {
      return res.status(400).json({ error: 'Origem da URL não permitida para assinatura MoonPay.' });
    }

    if (!parsed.search || !parsed.search.startsWith('?')) {
      return res.status(400).json({ error: 'Query string da URL em falta para assinatura.' });
    }

    const cleanEnv = (val?: string) => (val || '').replace(/['"]/g, '').trim();
    const secretKey = cleanEnv(process.env.MOONPAY_SECRET_KEY);
    const configuredApiKey = cleanEnv(process.env.VITE_MOONPAY_API_KEY);

    if (!secretKey) {
      console.error('[MOONPAY_SIGN_URL] MOONPAY_SECRET_KEY ausente no servidor.');
      return res.status(500).json({ error: 'MOONPAY_SECRET_KEY não configurada no servidor.' });
    }
    if (secretKey.startsWith('wk_')) {
      return res.status(500).json({
        error: 'MOONPAY_SECRET_KEY contém uma Webhook Key (wk_...). Use a Secret Key (sk_test_... ou sk_live_...).',
      });
    }

    const urlApiKey = parsed.searchParams.get('apiKey')?.trim();
    if (configuredApiKey && urlApiKey && urlApiKey !== configuredApiKey) {
      return res.status(403).json({ error: 'apiKey da URL incompatível com a configuração da plataforma.' });
    }

    // MoonPay SDK expects raw Base64 HMAC-SHA256 signature over parsed.search (including leading '?')
    const signature = crypto
      .createHmac('sha256', secretKey)
      .update(parsed.search)
      .digest('base64');

    console.log('[MOONPAY_SIGN_URL] Assinado com sucesso', {
      origin: parsed.origin,
      params: Array.from(parsed.searchParams.keys()),
    });

    return res.status(200).json({ signature });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro interno ao assinar URL da MoonPay.';
    console.error('[MOONPAY_SIGN_URL] Erro inesperado:', message);
    return res.status(500).json({ error: message });
  }
}
