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
    const baseUrl = isProd ? 'https://api.transak.com' : 'https://api-stg.transak.com';
    const proxyBaseUrl = (process.env.TRANSAK_PROXY_URL || '').trim().replace(/\/+$/, '');
    const buildTransakUrl = (targetUrl: string): string =>
      proxyBaseUrl ? `${proxyBaseUrl}?target=${encodeURIComponent(targetUrl)}` : targetUrl;

    const extractSafeMessage = (data: unknown, fallback: string): string => {
      if (typeof data === 'string' && data.trim()) return data.trim();
      if (data && typeof data === 'object') {
        const obj = data as Record<string, any>;
        if (typeof obj.error === 'string' && obj.error.trim()) return obj.error.trim();
        if (typeof obj.error?.message === 'string' && obj.error.message.trim()) return obj.error.message.trim();
        if (typeof obj.message === 'string' && obj.message.trim()) return obj.message.trim();
        if (typeof obj.data?.message === 'string' && obj.data.message.trim()) return obj.data.message.trim();
      }
      return fallback;
    };

    const safeStringify = (value: unknown): string => {
      if (typeof value === 'string') return value;
      try {
        return JSON.stringify(value ?? {});
      } catch {
        return String(value ?? '');
      }
    };

    if (!apiKey || !apiSecret) {
      const missingMsg = 'Credenciais Transak (VITE_TRANSAK_API_KEY / TRANSAK_API_SECRET) não configuradas no servidor.';
      return res.status(500).json({
        success: false,
        message: missingMsg,
        details: safeStringify({
          environment,
          hasApiKey: Boolean(apiKey),
          hasApiSecret: Boolean(apiSecret),
        }),
      });
    }

    // 1. Obter accessToken ativo via /partners/api/v2/refresh-token
    const tokenRes = await fetch(buildTransakUrl(`${baseUrl}/partners/api/v2/refresh-token`), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'api-secret': apiSecret,
        'x-api-key': apiKey,
      },
      body: JSON.stringify({ apiKey }),
    });

    const tokenRawText = await tokenRes.text();
    let tokenData: unknown = null;
    try {
      tokenData = tokenRawText ? JSON.parse(tokenRawText) : {};
    } catch {
      tokenData = { rawResponse: tokenRawText.slice(0, 500) };
    }

    const tokenObj = tokenData && typeof tokenData === 'object' ? (tokenData as Record<string, any>) : {};
    const accessToken =
      typeof tokenObj?.data?.accessToken === 'string' ? tokenObj.data.accessToken.trim() : '';

    if (!tokenRes.ok || !accessToken) {
      const cfBlocked = /<!doctype html|<html|cloudflare/i.test(tokenRawText.slice(0, 2000));
      const tokenMsg = cfBlocked
        ? `Falha ao autenticar na Transak: bloqueio Cloudflare (HTTP ${tokenRes.status}).`
        : `Falha ao obter accessToken da Transak (HTTP ${tokenRes.status}): ${extractSafeMessage(
            tokenData,
            tokenRes.statusText || 'Resposta inválida.',
          )}`;
      console.error('[TRANSAK_REGISTER_WEBHOOK] Falha no refresh-token:', {
        status: tokenRes.status,
        viaProxy: Boolean(proxyBaseUrl),
        environment,
        cfBlocked,
      });
      return res.status(502).json({
        success: false,
        message: tokenMsg,
        details: safeStringify(
          cfBlocked ? { status: tokenRes.status, cfBlocked: true, environment } : tokenData,
        ),
      });
    }

    // 2. Atualizar webhook via /api/v2/partner/update-webhook
    const transakRes = await fetch(buildTransakUrl(`${baseUrl}/api/v2/partner/update-webhook`), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'access-token': accessToken,
        'api-secret': apiSecret,
        'x-api-key': apiKey,
      },
      body: JSON.stringify({
        partnerAPISecret: apiSecret,
        webhookURL: TRANSAK_WEBHOOK_URL,
      }),
    });

    const rawText = await transakRes.text();
    let transakData: unknown = null;
    try {
      transakData = rawText ? JSON.parse(rawText) : {};
    } catch {
      transakData = null;
    }

    if (transakData === null) {
      const cfBlocked = /<!doctype html|<html|cloudflare/i.test(rawText.slice(0, 2000));
      const nonJsonMsg = cfBlocked
        ? `Resposta bloqueada pelo firewall Cloudflare da Transak (HTTP ${transakRes.status}).`
        : `Resposta inesperada da Transak (HTTP ${transakRes.status}).`;
      console.error('[TRANSAK_REGISTER_WEBHOOK] Resposta não-JSON da Transak:', {
        status: transakRes.status,
        viaProxy: Boolean(proxyBaseUrl),
        environment,
        cfBlocked,
      });
      return res
        .status(transakRes.ok ? 502 : transakRes.status >= 400 && transakRes.status < 600 ? transakRes.status : 502)
        .json({
          success: false,
          message: nonJsonMsg,
          details: safeStringify({
            status: transakRes.status,
            cfBlocked,
            environment,
            rawResponse: rawText.slice(0, 500),
          }),
        });
    }

    if (!transakRes.ok) {
      const errMsg = `Transak HTTP ${transakRes.status}: ${extractSafeMessage(
        transakData,
        transakRes.statusText || 'Falha ao registar webhook.',
      )}`;
      console.error('[TRANSAK_REGISTER_WEBHOOK] Transak rejeitou registo do webhook:', {
        status: transakRes.status,
        viaProxy: Boolean(proxyBaseUrl),
        environment,
        webhookURL: TRANSAK_WEBHOOK_URL,
      });
      const responseStatus =
        transakRes.status >= 400 && transakRes.status < 600 ? transakRes.status : 502;
      return res.status(responseStatus).json({
        success: false,
        message: errMsg,
        details: safeStringify(transakData),
      });
    }

    const okMsg = extractSafeMessage(
      transakData,
      `Webhook registado com sucesso na Transak (${environment} · HTTP ${transakRes.status}).`,
    );
    return res.status(200).json({
      success: true,
      message: okMsg,
      details: safeStringify(transakData),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro interno ao registar webhook da Transak.';
    console.error('[TRANSAK_REGISTER_WEBHOOK] Erro inesperado:', message);
    return res.status(500).json({
      success: false,
      message,
      details: JSON.stringify({ error: message }),
    });
  }
}
