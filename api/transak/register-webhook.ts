import type { VercelRequest, VercelResponse } from '@vercel/node';
import { cert, getApps, initializeApp, type App, type ServiceAccount } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import fs from 'fs';
import path from 'path';

const TRANSAK_WEBHOOK_URL = 'https://usemoneypay.site/api/webhooks/transak';
const BOOTSTRAPPED_ADMIN_EMAIL = 'brunofamosobnb@gmail.com';
const DEFAULT_CLIENT_PROJECT_ID = 'brunofamoso-cd74b';

function getFirebaseConfigs(): {
  allowedProjects: string[];
  defaultProjectId: string;
  appletProjectId: string;
  appletDatabaseId: string;
} {
  let appletProjectId = '';
  let appletDatabaseId = '';
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
        projectId?: string;
        firestoreDatabaseId?: string;
      };
      appletProjectId = (parsed.projectId || '').trim();
      appletDatabaseId = (parsed.firestoreDatabaseId || '').trim();
    }
  } catch {
    // ignore
  }

  const envProject =
    process.env.FIREBASE_PROJECT_ID?.trim() || process.env.VITE_FIREBASE_PROJECT_ID?.trim() || '';

  const allowedProjects = Array.from(
    new Set([envProject, DEFAULT_CLIENT_PROJECT_ID, appletProjectId].filter(Boolean)),
  );

  return {
    allowedProjects,
    defaultProjectId: envProject || DEFAULT_CLIENT_PROJECT_ID,
    appletProjectId,
    appletDatabaseId:
      process.env.FIREBASE_DATABASE_ID?.trim() ||
      process.env.VITE_FIREBASE_DATABASE_ID?.trim() ||
      appletDatabaseId ||
      '(default)',
  };
}

function peekJwtAudience(token: string): string {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return '';
    const pad = parts[1].length % 4 === 0 ? '' : '='.repeat(4 - (parts[1].length % 4));
    const json = Buffer.from(parts[1].replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64').toString('utf8');
    const payload = JSON.parse(json) as { aud?: string };
    return (payload.aud || '').trim();
  } catch {
    return '';
  }
}

function getOrCreateAdminApp(projectId: string): App {
  const appName = `transak-verify-${projectId}`;
  const existing = getApps().find((a) => a.name === appName);
  if (existing) return existing;

  if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    try {
      const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON) as ServiceAccount & { project_id?: string };
      const saProjectId = (sa.projectId || sa.project_id || '').trim();
      if (!saProjectId || saProjectId === projectId) {
        return initializeApp({ credential: cert(sa), projectId }, appName);
      }
    } catch {
      // fall through to projectId-only init for verifyIdToken
    }
  }

  return initializeApp({ projectId }, appName);
}

async function verifyBearerWithFirebaseAdmin(
  authHeader: string,
  allowedProjects: string[],
  defaultProjectId: string,
): Promise<{ decoded: DecodedIdToken; projectId: string } | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  const aud = peekJwtAudience(token);
  const targetProjectId = aud && allowedProjects.includes(aud) ? aud : defaultProjectId;
  if (!allowedProjects.includes(targetProjectId)) return null;

  try {
    const adminApp = getOrCreateAdminApp(targetProjectId);
    const decoded = await getAuth(adminApp).verifyIdToken(token);
    return { decoded, projectId: targetProjectId };
  } catch {
    return null;
  }
}

async function verifyAdminAccess(params: {
  uid: string;
  email: string;
  authHeader: string;
  projectId: string;
  appletProjectId: string;
  appletDatabaseId: string;
}): Promise<boolean> {
  const { uid, email, authHeader, projectId, appletProjectId, appletDatabaseId } = params;
  if (email.trim().toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL) return true;

  const databaseId =
    projectId === DEFAULT_CLIENT_PROJECT_ID
      ? '(default)'
      : projectId === appletProjectId
      ? appletDatabaseId
      : process.env.FIREBASE_DATABASE_ID?.trim() || '(default)';

  if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    try {
      const adminApp = getOrCreateAdminApp(projectId);
      const fsDb =
        databaseId && databaseId !== '(default)' ? getFirestore(adminApp, databaseId) : getFirestore(adminApp);
      for (const col of ['admins', 'users']) {
        const snap = await fsDb.collection(col).doc(uid).get();
        if (!snap.exists) continue;
        const data = snap.data() as { role?: string; status?: string } | undefined;
        const role = (data?.role || '').toLowerCase();
        const status = (data?.status || '').toLowerCase();
        if (col === 'admins' ? (role === 'admin' || role === 'super_admin') && status === 'active' : role === 'admin' || role === 'super_admin') {
          return true;
        }
      }
    } catch {
      // Fallback to Firestore REST API with caller Bearer token
    }
  }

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
    const { allowedProjects, defaultProjectId, appletProjectId, appletDatabaseId } = getFirebaseConfigs();
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';

    const verified = await verifyBearerWithFirebaseAdmin(authHeader, allowedProjects, defaultProjectId);
    if (!verified) {
      return res.status(401).json({
        ok: false,
        error: 'Autenticação obrigatória com sessão Firebase verificada.',
      });
    }

    const decodedEmail = (verified.decoded.email || '').trim().toLowerCase();
    const isAdmin = await verifyAdminAccess({
      uid: verified.decoded.uid,
      email: decodedEmail,
      authHeader,
      projectId: verified.projectId,
      appletProjectId,
      appletDatabaseId,
    });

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

    const tokenRawText = await tokenRes.text();
    let tokenData: {
      data?: { accessToken?: string };
      message?: string;
      error?: { message?: string };
    } = {};
    try {
      tokenData = tokenRawText ? JSON.parse(tokenRawText) : {};
    } catch {
      tokenData = {};
    }
    const accessToken = tokenData?.data?.accessToken;

    if (!tokenRes.ok || !accessToken) {
      const exactTokenErr =
        tokenData?.error?.message ||
        tokenData?.message ||
        tokenRawText.trim() ||
        tokenRes.statusText ||
        'Falha ao obter access-token da Transak.';
      return res.status(502).json({
        ok: false,
        environment,
        transakStatus: tokenRes.status,
        error: `Transak refresh-token HTTP ${tokenRes.status}: ${exactTokenErr}`,
        transakResponse: tokenRawText || tokenData,
      });
    }

    const callTransakUpdate = async (method: 'POST' | 'PATCH') => {
      const resp = await fetch(`${apiBaseUrl}/partners/api/v2/update-webhook-url`, {
        method,
        headers: {
          ...TRANSAK_COMMON_HEADERS,
          'access-token': accessToken,
          'x-api-key': apiKey,
        },
        body: JSON.stringify({
          webhookURL: TRANSAK_WEBHOOK_URL,
        }),
      });
      const rawText = await resp.text();
      let parsed: Record<string, any> = {};
      try {
        parsed = rawText ? (JSON.parse(rawText) as Record<string, any>) : {};
      } catch {
        parsed = {};
      }
      return { resp, rawText, parsed, method };
    };

    let attempt = await callTransakUpdate('POST');
    if (attempt.resp.status === 404 || attempt.resp.status === 405) {
      attempt = await callTransakUpdate('PATCH');
    }

    if (!attempt.resp.ok) {
      const exactMsg =
        attempt.parsed?.error?.message ||
        attempt.parsed?.message ||
        attempt.rawText.trim() ||
        attempt.resp.statusText ||
        'Falha ao atualizar Webhook URL na Transak.';
      return res.status(attempt.resp.status >= 400 && attempt.resp.status < 500 ? attempt.resp.status : 502).json({
        ok: false,
        environment,
        webhookURL: TRANSAK_WEBHOOK_URL,
        transakStatus: attempt.resp.status,
        methodUsed: attempt.method,
        error: `Transak HTTP ${attempt.resp.status} (${attempt.method}): ${exactMsg}`,
        transakResponse: attempt.rawText || attempt.parsed,
        details: attempt.parsed,
      });
    }

    return res.status(200).json({
      ok: true,
      environment,
      webhookURL: TRANSAK_WEBHOOK_URL,
      transakStatus: attempt.resp.status,
      methodUsed: attempt.method,
      message:
        attempt.parsed?.message ||
        `Webhook Transak (${environment}) ativado com sucesso via ${attempt.method} (HTTP ${attempt.resp.status}).`,
      data: attempt.parsed?.data ?? attempt.parsed,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro interno ao registar webhook da Transak.';
    return res.status(500).json({ ok: false, error: message });
  }
}
