import type { VercelRequest, VercelResponse } from '@vercel/node';
import { cert, getApps, initializeApp, type App, type ServiceAccount } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import crypto from 'crypto';
import {
  createTransakApiClient,
  getTransakFirebaseTargets,
  reconcileTransakOrders,
  resolveTransakDatabaseId,
  type TransakDbAdapter,
} from '../_lib/transakCore.js';
import {
  evaluateAdminAccess,
  fetchProtectedMemberDocs,
  hasAnyPermission,
} from '../_lib/authRbac.js';

function peekJwtAudience(token: string): string {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return '';
    const pad = parts[1].length % 4 === 0 ? '' : '='.repeat(4 - (parts[1].length % 4));
    const json = Buffer.from(parts[1].replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64').toString('utf8');
    return ((JSON.parse(json) as { aud?: string }).aud || '').trim();
  } catch {
    return '';
  }
}

function getOrCreateAdminApp(projectId: string): App {
  const appName = `transak-reconcile-${projectId}`;
  const existing = getApps().find((a) => a.name === appName);
  if (existing) return existing;

  if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    try {
      const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON) as ServiceAccount & {
        project_id?: string;
      };
      const saProjectId = (sa.projectId || sa.project_id || '').trim();
      if (!saProjectId || saProjectId === projectId) {
        return initializeApp({ credential: cert(sa), projectId }, appName);
      }
    } catch {
      // fall through
    }
  }

  return initializeApp({ projectId }, appName);
}

function isValidCronBearer(authHeader: string): boolean {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!cronSecret || !authHeader.startsWith('Bearer ')) return false;
  const provided = authHeader.slice(7).trim();
  const a = Buffer.from(cronSecret, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function verifyAdminCaller(authHeader: string): Promise<{
  ok: boolean;
  isCron?: boolean;
  projectId: string;
  decoded?: DecodedIdToken;
  status?: number;
  error?: string;
}> {
  const targets = getTransakFirebaseTargets();
  if (isValidCronBearer(authHeader)) {
    return { ok: true, isCron: true, projectId: targets.defaultProjectId };
  }

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { ok: false, projectId: targets.defaultProjectId, status: 401, error: 'Autenticação obrigatória.' };
  }
  const token = authHeader.slice(7).trim();
  const aud = peekJwtAudience(token);
  const projectId = aud && targets.allowedProjects.includes(aud) ? aud : targets.defaultProjectId;
  if (!targets.allowedProjects.includes(projectId)) {
    return { ok: false, projectId, status: 401, error: 'Projeto Firebase inválido.' };
  }

  let decoded: DecodedIdToken;
  try {
    decoded = await getAuth(getOrCreateAdminApp(projectId)).verifyIdToken(token);
  } catch {
    return { ok: false, projectId, status: 401, error: 'Sessão Firebase inválida.' };
  }

  const email = (decoded.email || '').trim().toLowerCase();
  const databaseId = resolveTransakDatabaseId(projectId, targets);
  const { adminDoc, staffDoc } = await fetchProtectedMemberDocs({
    uid: decoded.uid,
    email,
    authHeader,
    projectId,
    databaseId,
  });
  const principal = evaluateAdminAccess({
    identity: {
      uid: decoded.uid,
      email,
      emailVerified: Boolean(decoded.email_verified),
      projectId,
    },
    adminDoc,
    staffDoc,
  });

  if (hasAnyPermission(principal, ['view_reports', 'manage_deposits'])) {
    return { ok: true, projectId, decoded };
  }

  return {
    ok: false,
    projectId,
    status: 403,
    error: 'Acesso reservado a administradores autorizados.',
  };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  try {
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
    const authCheck = await verifyAdminCaller(authHeader);
    if (!authCheck.ok) {
      return res.status(authCheck.status || 401).json({ ok: false, error: authCheck.error });
    }

    const apiKey = process.env.VITE_TRANSAK_API_KEY?.trim();
    const apiSecret = process.env.TRANSAK_API_SECRET?.trim();
    const isProd = String(process.env.VITE_TRANSAK_ENV || 'STAGING').toUpperCase() === 'PRODUCTION';

    if (!apiKey || !apiSecret) {
      return res.status(500).json({
        ok: false,
        error: 'Credenciais Transak (VITE_TRANSAK_API_KEY / TRANSAK_API_SECRET) não configuradas no servidor.',
      });
    }

    if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
      return res.status(500).json({
        ok: false,
        error: 'FIREBASE_SERVICE_ACCOUNT_JSON não configurado no servidor.',
      });
    }

    const autoSettle = req.method === 'POST' && Boolean(req.body?.autoSettle);
    const databaseId = resolveTransakDatabaseId(authCheck.projectId);
    const adminApp = getOrCreateAdminApp(authCheck.projectId);
    const adminDb =
      databaseId && databaseId !== '(default)' ? getFirestore(adminApp, databaseId) : getFirestore(adminApp);

    const transakClient = createTransakApiClient({
      apiKey,
      apiSecret,
      isProduction: isProd,
      proxyBaseUrl: process.env.TRANSAK_PROXY_URL,
    });

    const report = await reconcileTransakOrders({
      db: adminDb as unknown as TransakDbAdapter,
      fieldValue: {
        increment: (n: number) => FieldValue.increment(n),
        serverTimestamp: () => FieldValue.serverTimestamp(),
      },
      timestampFromMillis: (ms: number) => Timestamp.fromMillis(ms),
      isProduction: isProd,
      transakClient,
      autoSettle,
    });

    await adminDb.collection('reconciliationReports').doc('latest_transak').set({
      ...report,
      triggeredBy: authCheck.isCron ? 'CRON' : authCheck.decoded?.email || authCheck.decoded?.uid || 'admin',
      savedAt: FieldValue.serverTimestamp(),
    });

    return res.status(200).json(report);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro interno na reconciliação Transak.';
    return res.status(500).json({ ok: false, error: message });
  }
}
