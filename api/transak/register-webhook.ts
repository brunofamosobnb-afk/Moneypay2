import type { VercelRequest, VercelResponse } from '@vercel/node';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const TRANSAK_WEBHOOK_URL = 'https://usemoneypay.site/api/webhooks/transak';
const BOOTSTRAPPED_ADMIN_EMAIL = 'brunofamosobnb@gmail.com';

let cachedCerts: Record<string, string> | null = null;
let cachedCertsExpiry = 0;

function getFirebaseTargets(): { projectId: string; databaseId: string } {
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
    // fallback below
  }

  return {
    projectId:
      process.env.FIREBASE_PROJECT_ID?.trim() ||
      process.env.VITE_FIREBASE_PROJECT_ID?.trim() ||
      fileProjectId ||
      'waking-veld-qm2sj',
    databaseId:
      process.env.FIREBASE_DATABASE_ID?.trim() ||
      process.env.VITE_FIREBASE_DATABASE_ID?.trim() ||
      fileDatabaseId ||
      'ai-studio-71bce536-f7c7-45de-a434-a75306490956',
  };
}

function base64UrlDecode(str: string): Buffer {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  return Buffer.from(str.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64');
}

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

async function verifyFirebaseBearerToken(
  authHeader: string | undefined,
  expectedProjectId: string,
): Promise<{ uid: string; email: string } | null> {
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
    if (!verifier.verify(certPem, base64UrlDecode(parts[2]))) return null;

    const payload = JSON.parse(base64UrlDecode(parts[1]).toString('utf8')) as {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      iat?: number;
      email?: string;
    };

    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload.sub || !payload.exp || payload.exp <= nowSec) return null;
    if (payload.iat && payload.iat > nowSec + 300) return null;
    if (expectedProjectId) {
      if (payload.aud !== expectedProjectId) return null;
      if (payload.iss !== `https://securetoken.google.com/${expectedProjectId}`) return null;
    }

    return { uid: payload.sub, email: (payload.email || '').trim().toLowerCase() };
  } catch {
    return null;
  }
}

async function verifyAdminRole(
  uid: string,
  email: string,
  authHeader: string,
  projectId: string,
  databaseId: string,
): Promise<boolean> {
  if (email === BOOTSTRAPPED_ADMIN_EMAIL) return true;

  const base = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId,
  )}/databases/${encodeURIComponent(databaseId)}/documents`;

  for (const col of ['admins', 'users']) {
    try {
      const docRes = await fetch(`${base}/${col}/${encodeURIComponent(uid)}`, {
        headers: { Authorization: authHeader },
      });
      if (!docRes.ok) continue;
      const docJson = (await docRes.json().catch(() => ({}))) as {
        fields?: Record<string, { stringValue?: string }>;
      };
      const role = (docJson.fields?.role?.stringValue || '').toLowerCase();
      const status = (docJson.fields?.status?.stringValue || '').toLowerCase();
      if (col === 'admins') {
        if ((role === 'admin' || role === 'super_admin') && status === 'active') return true;
      } else if (role === 'admin' || role === 'super_admin') {
        return true;
      }
    } catch {
      // continue check
    }
  }

  return false;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  try {
    const { projectId, databaseId } = getFirebaseTargets();
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
    const verifiedUser = await verifyFirebaseBearerToken(authHeader, projectId);

    if (!verifiedUser) {
      return res.status(401).json({
        ok: false,
        error: 'Autenticação obrigatória com sessão Firebase verificada.',
      });
    }

    const isAdmin = await verifyAdminRole(
      verifiedUser.uid,
      verifiedUser.email,
      authHeader,
      projectId,
      databaseId,
    );

    if (!isAdmin) {
      return res.status(403).json({
        ok: false,
        error: 'Acesso negado: apenas administradores podem registar o webhook da Transak.',
      });
    }

    const apiKey = process.env.VITE_TRANSAK_API_KEY?.trim();
    const apiSecret = process.env.TRANSAK_API_SECRET?.trim();
    const requestedEnv = String(req.body?.environment || process.env.VITE_TRANSAK_ENV || 'STAGING').toUpperCase();
    const isProd = requestedEnv === 'PRODUCTION';
    const environment = isProd ? 'PRODUCTION' : 'STAGING';
    const apiBaseUrl = isProd ? 'https://api.transak.com' : 'https://api-stg.transak.com';

    if (!apiKey || !apiSecret) {
      return res.status(500).json({
        ok: false,
        environment,
        error: 'Credenciais Transak (VITE_TRANSAK_API_KEY / TRANSAK_API_SECRET) não configuradas no servidor.',
      });
    }

    const tokenRes = await fetch(`${apiBaseUrl}/partners/api/v2/refresh-token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'api-secret': apiSecret,
      },
      body: JSON.stringify({ apiKey }),
    });

    const tokenData = (await tokenRes.json().catch(() => ({}))) as {
      data?: { accessToken?: string };
      message?: string;
      error?: { message?: string };
    };
    const accessToken = tokenData?.data?.accessToken;

    if (!tokenRes.ok || !accessToken) {
      return res.status(502).json({
        ok: false,
        environment,
        error: tokenData?.error?.message || tokenData?.message || 'Falha ao obter access-token da Transak.',
      });
    }

    const updateRes = await fetch(`${apiBaseUrl}/partners/api/v2/update-webhook-url`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'access-token': accessToken,
        'x-api-key': apiKey,
      },
      body: JSON.stringify({
        webhookURL: TRANSAK_WEBHOOK_URL,
      }),
    });

    const updateData = (await updateRes.json().catch(() => ({}))) as {
      message?: string;
      error?: { message?: string };
      data?: unknown;
    };

    if (!updateRes.ok) {
      return res.status(updateRes.status >= 400 && updateRes.status < 500 ? updateRes.status : 502).json({
        ok: false,
        environment,
        webhookURL: TRANSAK_WEBHOOK_URL,
        error: updateData?.error?.message || updateData?.message || 'Falha ao atualizar Webhook URL na Transak.',
        details: updateData,
      });
    }

    return res.status(200).json({
      ok: true,
      environment,
      webhookURL: TRANSAK_WEBHOOK_URL,
      message: updateData?.message || `Webhook Transak (${environment}) ativado com sucesso.`,
      data: updateData?.data ?? updateData,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro interno ao registar webhook da Transak.';
    return res.status(500).json({ ok: false, error: message });
  }
}
