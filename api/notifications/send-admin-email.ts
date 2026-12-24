import type { VercelRequest, VercelResponse } from '@vercel/node';
import { cert, getApps, initializeApp, type App, type ServiceAccount } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import fs from 'fs';
import path from 'path';
import { sendTransactionalEmail } from '../_lib/mailer.js';
import {
  depositConfirmedEmail,
  kycStatusEmail,
  quarantineAlertEmail,
  withdrawalCompletedEmail,
} from '../_lib/emailTemplates.js';

const BOOTSTRAPPED_ADMIN_EMAIL = 'brunofamosobnb@gmail.com';
const DEFAULT_CLIENT_PROJECT_ID = 'brunofamoso-cd74b';
const VALID_DOC_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

type AdminEmailType = 'kyc_status' | 'withdrawal_completed' | 'deposit_confirmed' | 'quarantine_alert';

interface StaffAuthCheck {
  authorized: boolean;
  role: string;
  permissions: string[];
}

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

  return {
    allowedProjects: Array.from(
      new Set([envProject, DEFAULT_CLIENT_PROJECT_ID, appletProjectId].filter(Boolean)),
    ),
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
    return ((JSON.parse(json) as { aud?: string }).aud || '').trim();
  } catch {
    return '';
  }
}

function getOrCreateAdminApp(projectId: string): App {
  const appName = `admin-email-${projectId}`;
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
      // fall through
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

function extractRestStringArray(field?: { arrayValue?: { values?: Array<{ stringValue?: string }> } }): string[] {
  const values = field?.arrayValue?.values;
  if (!Array.isArray(values)) return [];
  return values.map((v) => String(v?.stringValue || '').trim()).filter(Boolean);
}

function hasRequiredPermissionForType(role: string, permissions: string[], emailType: AdminEmailType): boolean {
  if (role === 'super_admin' || role === 'admin') return true;
  if (emailType === 'kyc_status') {
    return role === 'kyc_verifier' || permissions.includes('manage_kyc');
  }
  if (emailType === 'withdrawal_completed') {
    return role === 'finance_manager' || permissions.includes('manage_withdrawals');
  }
  if (emailType === 'deposit_confirmed' || emailType === 'quarantine_alert') {
    return role === 'finance_manager' || permissions.includes('manage_deposits');
  }
  return false;
}

async function verifySuperAdminOrStaff(params: {
  uid: string;
  email: string;
  authHeader: string;
  projectId: string;
  databaseId: string;
  emailType: AdminEmailType;
}): Promise<StaffAuthCheck> {
  const { uid, email, authHeader, projectId, databaseId, emailType } = params;
  const cleanEmail = email.trim().toLowerCase();
  if (cleanEmail === BOOTSTRAPPED_ADMIN_EMAIL) {
    return { authorized: true, role: 'super_admin', permissions: ['*'] };
  }

  const staffDocId = cleanEmail ? `stf_${cleanEmail.replace(/[^a-z0-9]/g, '_').slice(0, 80)}` : '';

  if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    try {
      const adminApp = getOrCreateAdminApp(projectId);
      const fsDb =
        databaseId && databaseId !== '(default)' ? getFirestore(adminApp, databaseId) : getFirestore(adminApp);

      const adminSnap = await fsDb.collection('admins').doc(uid).get();
      if (adminSnap.exists) {
        const data = adminSnap.data() as {
          role?: string;
          status?: string;
          active?: boolean;
          permissions?: string[];
        };
        const role = String(data?.role || '').toLowerCase();
        const isActive = data?.active !== false && (!data?.status || data.status.toLowerCase() === 'active');
        const perms = Array.isArray(data?.permissions) ? data.permissions : [];
        if (isActive && hasRequiredPermissionForType(role, perms, emailType)) {
          return { authorized: true, role, permissions: perms };
        }
      }

      const staffCandidates: Array<Record<string, any>> = [];
      if (staffDocId) {
        const byIdSnap = await fsDb.collection('staffMembers').doc(staffDocId).get();
        if (byIdSnap.exists) staffCandidates.push(byIdSnap.data() as Record<string, any>);
      }
      if (!staffCandidates.length && cleanEmail) {
        const byEmailSnap = await fsDb
          .collection('staffMembers')
          .where('email', '==', cleanEmail)
          .limit(1)
          .get();
        if (!byEmailSnap.empty) staffCandidates.push(byEmailSnap.docs[0].data() as Record<string, any>);
      }
      if (!staffCandidates.length) {
        const byUidSnap = await fsDb.collection('staffMembers').doc(uid).get();
        if (byUidSnap.exists) staffCandidates.push(byUidSnap.data() as Record<string, any>);
      }

      for (const member of staffCandidates) {
        const role = String(member?.role || '').toLowerCase();
        const active =
          member?.active === true ||
          String(member?.status || '').toLowerCase() === 'active';
        const perms = Array.isArray(member?.permissions)
          ? member.permissions.map((p: unknown) => String(p))
          : [];
        if (active && hasRequiredPermissionForType(role, perms, emailType)) {
          return { authorized: true, role, permissions: perms };
        }
      }
    } catch {
      // Fallback to Firestore REST API below
    }
  }

  const base = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId,
  )}/databases/${encodeURIComponent(databaseId)}/documents`;

  const restTargets = [
    { path: `admins/${encodeURIComponent(uid)}`, requireExplicitActive: false },
    ...(staffDocId ? [{ path: `staffMembers/${encodeURIComponent(staffDocId)}`, requireExplicitActive: true }] : []),
    { path: `staffMembers/${encodeURIComponent(uid)}`, requireExplicitActive: true },
  ];

  for (const target of restTargets) {
    try {
      const docRes = await fetch(`${base}/${target.path}`, {
        headers: { Authorization: authHeader },
      });
      if (!docRes.ok) continue;
      const docJson = (await docRes.json().catch(() => ({}))) as {
        fields?: Record<string, any>;
      };
      const fields = docJson.fields || {};
      const role = String(fields.role?.stringValue || '').toLowerCase();
      const status = String(fields.status?.stringValue || '').toLowerCase();
      const activeBool = fields.active?.booleanValue;
      const isActive = target.requireExplicitActive
        ? activeBool === true || status === 'active'
        : activeBool !== false && (!status || status === 'active');
      const perms = extractRestStringArray(fields.permissions);

      if (isActive && hasRequiredPermissionForType(role, perms, emailType)) {
        return { authorized: true, role, permissions: perms };
      }
    } catch {
      // continue
    }
  }

  return { authorized: false, role: '', permissions: [] };
}

async function fetchTargetUserContact(params: {
  targetUid: string;
  authHeader: string;
  projectId: string;
  databaseId: string;
}): Promise<{ email: string; name: string } | null> {
  const { targetUid, authHeader, projectId, databaseId } = params;

  if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    try {
      const adminApp = getOrCreateAdminApp(projectId);
      const fsDb =
        databaseId && databaseId !== '(default)' ? getFirestore(adminApp, databaseId) : getFirestore(adminApp);
      const snap = await fsDb.collection('users').doc(targetUid).get();
      if (snap.exists) {
        const data = snap.data() as Record<string, any>;
        const email = String(data?.email || '').trim();
        const name = String(data?.displayName || data?.fullName || data?.name || '').trim() || 'Cliente';
        if (email) return { email, name };
      }
    } catch {
      // fallback to REST below
    }
  }

  try {
    const restUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      projectId,
    )}/databases/${encodeURIComponent(databaseId)}/documents/users/${encodeURIComponent(targetUid)}`;
    const res = await fetch(restUrl, {
      headers: { Authorization: authHeader },
    });
    if (!res.ok) return null;
    const json = (await res.json().catch(() => ({}))) as {
      fields?: Record<string, { stringValue?: string }>;
    };
    const fields = json.fields || {};
    const email = String(fields.email?.stringValue || '').trim();
    const name =
      String(
        fields.displayName?.stringValue ||
          fields.fullName?.stringValue ||
          fields.name?.stringValue ||
          '',
      ).trim() || 'Cliente';
    return email ? { email, name } : null;
  } catch {
    return null;
  }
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

    const body = (req.body || {}) as Record<string, unknown>;
    const rawType = String(body.type || '').trim() as AdminEmailType;
    const targetUid = String(body.targetUid || '').trim();

    if (
      !['kyc_status', 'withdrawal_completed', 'deposit_confirmed', 'quarantine_alert'].includes(rawType)
    ) {
      return res.status(400).json({ ok: false, error: 'Tipo de notificação por e-mail inválido.' });
    }

    if (!targetUid || !VALID_DOC_ID_RE.test(targetUid)) {
      return res.status(400).json({ ok: false, error: 'Identificador de utilizador (targetUid) inválido.' });
    }

    const databaseId =
      verified.projectId === DEFAULT_CLIENT_PROJECT_ID
        ? '(default)'
        : verified.projectId === appletProjectId
        ? appletDatabaseId
        : process.env.FIREBASE_DATABASE_ID?.trim() || '(default)';

    const authCheck = await verifySuperAdminOrStaff({
      uid: verified.decoded.uid,
      email: verified.decoded.email || '',
      authHeader,
      projectId: verified.projectId,
      databaseId,
      emailType: rawType,
    });

    if (!authCheck.authorized) {
      return res.status(403).json({
        ok: false,
        error: 'Acesso negado: apenas Super Admin ou staff autorizado pode enviar notificações administrativas.',
      });
    }

    const contact = await fetchTargetUserContact({
      targetUid,
      authHeader,
      projectId: verified.projectId,
      databaseId,
    });

    if (!contact?.email) {
      return res.status(200).json({
        ok: true,
        sent: false,
        skipped: true,
        reason: 'Utilizador sem endereço de e-mail registado em users/{uid}.',
      });
    }

    let mailPayload: { subject: string; html: string };

    if (rawType === 'kyc_status') {
      const normalizedStatus = String(body.status || '').trim().toLowerCase();
      if (normalizedStatus !== 'approved' && normalizedStatus !== 'rejected') {
        return res.status(400).json({ ok: false, error: 'Estado KYC inválido para notificação.' });
      }
      mailPayload = kycStatusEmail({
        userName: contact.name,
        status: normalizedStatus,
        reason: typeof body.reason === 'string' ? body.reason : undefined,
      });
    } else if (rawType === 'withdrawal_completed') {
      const amount = Number(body.amount);
      const currency = String(body.currency || '').trim().toUpperCase();
      const destination = String(body.destination || '').trim();
      if (!Number.isFinite(amount) || amount <= 0 || !currency || !destination) {
        return res.status(400).json({
          ok: false,
          error: 'Dados de saque incompletos (amount, currency, destination).',
        });
      }
      mailPayload = withdrawalCompletedEmail({
        userName: contact.name,
        amount,
        currency,
        destination,
        txHash: typeof body.txHash === 'string' ? body.txHash : undefined,
      });
    } else if (rawType === 'deposit_confirmed') {
      const amount = Number(body.amount);
      const currency = String(body.currency || '').trim().toUpperCase();
      const txId = String(body.txId || '').trim();
      if (!Number.isFinite(amount) || amount <= 0 || !currency || !txId) {
        return res.status(400).json({
          ok: false,
          error: 'Dados de depósito incompletos (amount, currency, txId).',
        });
      }
      mailPayload = depositConfirmedEmail({
        userName: contact.name,
        amount,
        currency,
        txId,
      });
    } else {
      const amount = Number(body.amount);
      const currency = String(body.currency || '').trim().toUpperCase();
      if (!Number.isFinite(amount) || amount <= 0 || !currency) {
        return res.status(400).json({
          ok: false,
          error: 'Dados de quarentena incompletos (amount, currency).',
        });
      }
      mailPayload = quarantineAlertEmail({
        userName: contact.name,
        amount,
        currency,
        reason: typeof body.reason === 'string' ? body.reason : undefined,
      });
    }

    const result = await sendTransactionalEmail({
      to: contact.email,
      subject: mailPayload.subject,
      html: mailPayload.html,
    });

    return res.status(200).json({
      ok: true,
      sent: result.ok,
      skipped: Boolean(result.skipped),
      emailId: result.id ?? null,
      error: result.ok ? undefined : result.error,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro interno ao enviar e-mail administrativo.';
    return res.status(500).json({ ok: false, error: message });
  }
}
