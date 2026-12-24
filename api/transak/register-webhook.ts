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

    const apiSecret = process.env.TRANSAK_API_SECRET?.trim();
    const requestedEnv = String(req.body?.environment || process.env.VITE_TRANSAK_ENV || 'STAGING').toUpperCase();
    const isProd = requestedEnv === 'PRODUCTION';
    const environment = isProd ? 'PRODUCTION' : 'STAGING';
    const baseUrl = isProd ? 'https://api.transak.com' : 'https://api-stg.transak.com';
    const proxyBaseUrl = (process.env.TRANSAK_PROXY_URL || '').trim().replace(/\/+$/, '');
    const targetUrl = `${baseUrl}/api/v2/partner/update-webhook`;
    const requestUrl = proxyBaseUrl
      ? `${proxyBaseUrl}?target=${encodeURIComponent(targetUrl)}`
      : targetUrl;

    if (!apiSecret) {
      return res.status(500).json({
        ok: false,
        environment,
        error: 'TRANSAK_API_SECRET não configurado no servidor.',
      });
    }

    const transakRes = await fetch(requestUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        partnerAPISecret: apiSecret,
        webhookURL: TRANSAK_WEBHOOK_URL,
      }),
    });

    const rawText = await transakRes.text();
    let transakJson: unknown = null;
    try {
      transakJson = rawText ? JSON.parse(rawText) : {};
    } catch {
      transakJson = null;
    }

    if (transakJson === null) {
      const cfBlocked = /<!doctype html|<html|cloudflare/i.test(rawText.slice(0, 2000));
      console.error('[TRANSAK_REGISTER_WEBHOOK] Resposta não-JSON da Transak:', {
        status: transakRes.status,
        viaProxy: Boolean(proxyBaseUrl),
        environment,
        cfBlocked,
      });
      return res.status(transakRes.ok ? 502 : transakRes.status >= 400 && transakRes.status < 600 ? transakRes.status : 502).json({
        error: cfBlocked
          ? `Resposta bloqueada pelo firewall Cloudflare da Transak (HTTP ${transakRes.status}).`
          : `Resposta inesperada da Transak (HTTP ${transakRes.status}).`,
        transakStatus: transakRes.status,
        rawResponse: rawText.slice(0, 500),
      });
    }

    if (!transakRes.ok) {
      console.error('[TRANSAK_REGISTER_WEBHOOK] Transak rejeitou registo do webhook:', {
        status: transakRes.status,
        viaProxy: Boolean(proxyBaseUrl),
        environment,
        webhookURL: TRANSAK_WEBHOOK_URL,
      });
    }

    const responseStatus =
      transakRes.status >= 200 && transakRes.status < 600 ? transakRes.status : 502;
    return res.status(responseStatus).json(transakJson);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro interno ao registar webhook da Transak.';
    console.error('[TRANSAK_REGISTER_WEBHOOK] Erro inesperado:', message);
    return res.status(500).json({ ok: false, error: message });
  }
}
