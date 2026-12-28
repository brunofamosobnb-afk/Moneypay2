import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { cert, getApps, initializeApp, type App, type ServiceAccount } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { verifyFirebaseBearerToken } from '../../server/custody/security.js';

export type StaffRole =
  | 'master_admin'
  | 'super_admin'
  | 'admin'
  | 'ops_admin'
  | 'finance_manager'
  | 'support_agent'
  | 'auditor'
  | 'kyc_verifier';

export type AdminPermission =
  | 'view_users'
  | 'view_deposits'
  | 'manage_deposits'
  | 'view_withdrawals'
  | 'manage_withdrawals'
  | 'view_reports'
  | 'manage_rates'
  | 'manage_integrations'
  | 'manage_wallets'
  | 'manage_custody'
  | 'view_ledger'
  | 'manage_kyc'
  | 'manage_support'
  | 'manage_banks'
  | 'view_audit'
  | 'manage_staff';

export const ALL_ADMIN_PERMISSIONS: AdminPermission[] = [
  'view_users',
  'view_deposits',
  'manage_deposits',
  'view_withdrawals',
  'manage_withdrawals',
  'view_reports',
  'manage_rates',
  'manage_integrations',
  'manage_wallets',
  'manage_custody',
  'view_ledger',
  'manage_kyc',
  'manage_support',
  'manage_banks',
  'view_audit',
  'manage_staff',
];

const ORDINARY_ADMIN_PERMISSIONS: AdminPermission[] = ALL_ADMIN_PERMISSIONS.filter(
  (p) => p !== 'manage_staff',
);

const DEFAULT_ROLE_PERMISSIONS: Record<string, AdminPermission[]> = {
  admin: ORDINARY_ADMIN_PERMISSIONS,
  ops_admin: ORDINARY_ADMIN_PERMISSIONS,
  finance_manager: [
    'view_users',
    'view_deposits',
    'manage_deposits',
    'view_withdrawals',
    'manage_withdrawals',
    'view_reports',
    'manage_rates',
    'manage_wallets',
    'view_ledger',
    'manage_banks',
    'view_audit',
  ],
  support_agent: ['view_users', 'view_deposits', 'view_withdrawals', 'manage_support', 'manage_kyc'],
  kyc_verifier: ['view_users', 'manage_kyc'],
  auditor: ['view_users', 'view_deposits', 'view_withdrawals', 'view_reports', 'view_ledger', 'view_audit'],
};

const VALID_ASSIGNABLE_ROLES = new Set<string>([
  'admin',
  'ops_admin',
  'finance_manager',
  'support_agent',
  'auditor',
  'kyc_verifier',
]);

const DEFAULT_CLIENT_PROJECT_ID = 'brunofamoso-cd74b';
const VALID_DOC_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

export interface VerifiedTokenIdentity {
  uid: string;
  email: string;
  emailVerified: boolean;
  projectId: string;
  claims?: {
    admin?: boolean;
    superAdmin?: boolean;
    masterAdmin?: boolean;
    role?: string;
  };
}

export interface ProtectedMemberRecord {
  source: 'admins' | 'staffMembers';
  role?: string;
  permissions?: string[];
  active?: boolean;
  status?: string;
}

export interface AuthPrincipal {
  uid: string;
  email: string;
  emailVerified: boolean;
  projectId: string;
  isMasterAdmin: boolean;
  isActiveAdminOrStaff: boolean;
  effectiveRole: StaffRole | 'customer';
  permissions: AdminPermission[];
  source: 'master_uid' | 'admins' | 'staffMembers' | 'none';
  customClaimsSummary?: {
    hasAdminClaim: boolean;
    hasMasterAdminClaim: boolean;
    roleClaim: string | null;
  };
}

export interface FirebaseTargets {
  allowedProjects: string[];
  defaultProjectId: string;
  appletProjectId: string;
  appletDatabaseId: string;
}

export function getFirebaseTargets(): FirebaseTargets {
  let appletProjectId = '';
  let appletDatabaseId = '';
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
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

export function resolveDatabaseIdForProject(projectId: string, targets?: FirebaseTargets): string {
  const t = targets || getFirebaseTargets();
  if (projectId === DEFAULT_CLIENT_PROJECT_ID) return '(default)';
  if (t.appletProjectId && projectId === t.appletProjectId) return t.appletDatabaseId;
  return process.env.FIREBASE_DATABASE_ID?.trim() || '(default)';
}

/**
 * Definitive Firebase UID of the platform's sole Master Admin.
 * Overridable via process.env.MASTER_ADMIN_UID (setting it to '' disables fail-closed).
 */
export const AUTHORITATIVE_MASTER_ADMIN_UID = 'Vj5xUuL5HAftgPilEI4sDsJpOgg1';

/**
 * Returns the single authoritative Master Admin Firebase UID.
 * Uses process.env.MASTER_ADMIN_UID when provided; defaults to AUTHORITATIVE_MASTER_ADMIN_UID
 * strictly when reading process.env with MASTER_ADMIN_UID undefined.
 * Fail-closed when an explicit env object omits MASTER_ADMIN_UID or sets it to ''.
 * Never derives privileges from emails or names.
 */
export function resolveMasterAdminUid(env: Record<string, string | undefined> = process.env): string {
  const rawSource =
    env.MASTER_ADMIN_UID !== undefined
      ? env.MASTER_ADMIN_UID
      : env === process.env
        ? AUTHORITATIVE_MASTER_ADMIN_UID
        : '';
  const raw = String(rawSource || '').replace(/['"]/g, '').trim();
  if (!raw || !VALID_DOC_ID_RE.test(raw)) return '';
  return raw;
}

export function isMasterAdminUidMatch(
  uid: string,
  emailVerified: boolean,
  env: Record<string, string | undefined> = process.env,
): boolean {
  const masterUid = resolveMasterAdminUid(env);
  if (!masterUid || !uid) return false;
  if (!emailVerified) return false;
  const a = Buffer.from(masterUid, 'utf8');
  const b = Buffer.from(uid.trim(), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function isRecordActive(record: ProtectedMemberRecord): boolean {
  const status = String(record.status || '').trim().toLowerCase();
  if (status && ['disabled', 'blocked', 'suspended', 'revoked', 'inactive'].includes(status)) {
    return false;
  }
  if (record.source === 'staffMembers') {
    return record.active === true || status === 'active';
  }
  return record.active !== false && (!status || status === 'active');
}

function normalizePermissions(rawRole: string, rawPerms?: string[]): AdminPermission[] {
  const allowedSet = new Set<string>(ORDINARY_ADMIN_PERMISSIONS);
  if (Array.isArray(rawPerms) && rawPerms.length > 0) {
    // Ordinary admins and staff can NEVER hold manage_staff — reserved strictly for Master Admin.
    return Array.from(
      new Set(rawPerms.map((p) => String(p).trim()).filter((p) => allowedSet.has(p))),
    ) as AdminPermission[];
  }
  return [...(DEFAULT_ROLE_PERMISSIONS[rawRole] || [])];
}

/**
 * Pure, authoritative RBAC evaluator.
 * - NEVER checks email strings, email.includes('admin'), display names, or users/{uid}.role.
 * - Only UID === MASTER_ADMIN_UID (with emailVerified) receives master_admin privileges.
 * - Any protected admins/staffMembers record claiming super_admin or master_admin for another UID
 *   is strictly capped to ordinary `admin` without `manage_staff` escalation rights.
 */
export function evaluateAdminAccess(params: {
  identity: VerifiedTokenIdentity;
  adminDoc?: ProtectedMemberRecord | null;
  staffDoc?: ProtectedMemberRecord | null;
  env?: Record<string, string | undefined>;
}): AuthPrincipal {
  const { identity, adminDoc, staffDoc, env = process.env } = params;

  const customClaimsSummary = {
    hasAdminClaim: Boolean(identity.claims?.admin),
    hasMasterAdminClaim: Boolean(identity.claims?.masterAdmin || identity.claims?.superAdmin),
    roleClaim: identity.claims?.role || null,
  };

  if (isMasterAdminUidMatch(identity.uid, identity.emailVerified, env)) {
    return {
      uid: identity.uid,
      email: identity.email,
      emailVerified: identity.emailVerified,
      projectId: identity.projectId,
      isMasterAdmin: true,
      isActiveAdminOrStaff: true,
      effectiveRole: 'master_admin',
      permissions: [...ALL_ADMIN_PERMISSIONS],
      source: 'master_uid',
      customClaimsSummary,
    };
  }

  // Unverified accounts never receive administrative or staff privileges.
  if (!identity.emailVerified) {
    return {
      uid: identity.uid,
      email: identity.email,
      emailVerified: false,
      projectId: identity.projectId,
      isMasterAdmin: false,
      isActiveAdminOrStaff: false,
      effectiveRole: 'customer',
      permissions: [],
      source: 'none',
      customClaimsSummary,
    };
  }

  for (const candidate of [adminDoc, staffDoc]) {
    if (!candidate) continue;
    if (!isRecordActive(candidate)) continue;

    const rawRole = String(candidate.role || '').trim().toLowerCase();
    // Prevent privilege escalation: non-Master UID with stored super_admin/master_admin is capped at ordinary admin.
    const cappedRole: StaffRole | null =
      rawRole === 'super_admin' || rawRole === 'master_admin' || rawRole === 'admin'
        ? 'admin'
        : VALID_ASSIGNABLE_ROLES.has(rawRole)
        ? (rawRole as StaffRole)
        : null;

    if (!cappedRole) continue;

    const permissions = normalizePermissions(cappedRole, candidate.permissions);
    return {
      uid: identity.uid,
      email: identity.email,
      emailVerified: identity.emailVerified,
      projectId: identity.projectId,
      isMasterAdmin: false,
      isActiveAdminOrStaff: true,
      effectiveRole: cappedRole,
      permissions,
      source: candidate.source,
      customClaimsSummary,
    };
  }

  return {
    uid: identity.uid,
    email: identity.email,
    emailVerified: identity.emailVerified,
    projectId: identity.projectId,
    isMasterAdmin: false,
    isActiveAdminOrStaff: false,
    effectiveRole: 'customer',
    permissions: [],
    source: 'none',
    customClaimsSummary,
  };
}

export function hasAnyPermission(
  principal: AuthPrincipal | null | undefined,
  required: AdminPermission[],
): boolean {
  if (!principal) return false;
  if (principal.isMasterAdmin) return true;
  if (!principal.isActiveAdminOrStaff) return false;
  return required.some((perm) => principal.permissions.includes(perm));
}

export function isOrdinaryAdminOrHigher(principal: AuthPrincipal | null | undefined): boolean {
  if (!principal) return false;
  if (principal.isMasterAdmin) return true;
  return (
    principal.isActiveAdminOrStaff &&
    (principal.effectiveRole === 'admin' || principal.effectiveRole === 'ops_admin')
  );
}

export function hasEmailNotificationPermission(
  principal: AuthPrincipal | null | undefined,
  emailType: 'kyc_status' | 'withdrawal_completed' | 'deposit_confirmed' | 'quarantine_alert',
): boolean {
  if (!principal) return false;
  if (principal.isMasterAdmin || isOrdinaryAdminOrHigher(principal)) return true;
  if (!principal.isActiveAdminOrStaff) return false;
  if (emailType === 'kyc_status') {
    return principal.effectiveRole === 'kyc_verifier' || principal.permissions.includes('manage_kyc');
  }
  if (emailType === 'withdrawal_completed') {
    return (
      principal.effectiveRole === 'finance_manager' ||
      principal.permissions.includes('manage_withdrawals')
    );
  }
  return (
    principal.effectiveRole === 'finance_manager' ||
    principal.permissions.includes('manage_deposits')
  );
}

export function canResolveP2PDispute(principal: AuthPrincipal | null | undefined): boolean {
  if (!principal) return false;
  if (principal.isMasterAdmin || isOrdinaryAdminOrHigher(principal)) return true;
  return hasAnyPermission(principal, ['manage_deposits', 'manage_withdrawals']);
}

export function canViewAllP2POrders(principal: AuthPrincipal | null | undefined): boolean {
  if (!principal) return false;
  if (principal.isMasterAdmin || isOrdinaryAdminOrHigher(principal)) return true;
  return hasAnyPermission(principal, [
    'view_reports',
    'manage_support',
    'manage_deposits',
    'manage_withdrawals',
  ]);
}

export function canManageAdminTarget(params: {
  actor: AuthPrincipal;
  targetUid: string;
  action: 'create' | 'update' | 'suspend' | 'delete';
  requestedRole?: string;
  env?: Record<string, string | undefined>;
}): { allowed: boolean; reason?: string } {
  const { actor, targetUid, action, requestedRole, env = process.env } = params;
  const masterUid = resolveMasterAdminUid(env);

  if (!actor.isMasterAdmin) {
    return {
      allowed: false,
      reason: 'Apenas o Master Admin autorizado pode gerir administradores e funcionários.',
    };
  }

  const cleanTarget = targetUid.trim();
  if (!cleanTarget || !VALID_DOC_ID_RE.test(cleanTarget)) {
    return { allowed: false, reason: 'Identificador UID do alvo inválido.' };
  }

  if (masterUid && cleanTarget === masterUid && (action === 'suspend' || action === 'delete')) {
    return {
      allowed: false,
      reason: 'Não é permitido suspender ou remover a conta do Master Admin.',
    };
  }

  if (requestedRole !== undefined) {
    const cleanRole = requestedRole.trim().toLowerCase();
    if (cleanRole === 'master_admin' || cleanRole === 'super_admin') {
      return {
        allowed: false,
        reason:
          'Promoção para Master Admin ou Super Admin é bloqueada: existe apenas um Master Admin único na plataforma.',
      };
    }
    if (!VALID_ASSIGNABLE_ROLES.has(cleanRole)) {
      return { allowed: false, reason: `Função administrativa inválida: ${cleanRole}.` };
    }
  }

  if (masterUid && cleanTarget === masterUid && action === 'update' && requestedRole !== undefined) {
    return {
      allowed: false,
      reason: 'Não é permitido alterar ou rebaixar a função do Master Admin.',
    };
  }

  return { allowed: true };
}

export function sanitizeAssignablePermissions(rawPerms: unknown): AdminPermission[] {
  if (!Array.isArray(rawPerms)) return [];
  const allowed = new Set<string>(ORDINARY_ADMIN_PERMISSIONS);
  return Array.from(
    new Set(rawPerms.map((p) => String(p || '').trim()).filter((p) => allowed.has(p))),
  ) as AdminPermission[];
}

export function getRbacAdminFirestoreApp(projectId: string, databaseId: string) {
  const appName = `rbac-admin-${projectId}`;
  const existing = getApps().find((a) => a.name === appName);
  const rawSa = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (!rawSa) return null;
  try {
    let app: App;
    if (existing) {
      app = existing;
    } else {
      const sa = JSON.parse(rawSa) as ServiceAccount & { project_id?: string };
      const saProjectId = (sa.projectId || sa.project_id || '').trim();
      if (saProjectId && saProjectId !== projectId) return null;
      app = initializeApp({ credential: cert(sa), projectId }, appName);
    }
    return databaseId && databaseId !== '(default)'
      ? getFirestore(app, databaseId)
      : getFirestore(app);
  } catch {
    return null;
  }
}

function extractRestStringArray(
  field?: { arrayValue?: { values?: Array<{ stringValue?: string }> } },
): string[] {
  const values = field?.arrayValue?.values;
  if (!Array.isArray(values)) return [];
  return values.map((v) => String(v?.stringValue || '').trim()).filter(Boolean);
}

/**
 * Cryptographically verifies Firebase ID token using Google's x509 public certs (RS256).
 * Zero unverified JWT payload decoding is ever performed.
 */
export async function verifyFirebaseRequestToken(
  authHeader: string | undefined,
  targets?: FirebaseTargets,
): Promise<VerifiedTokenIdentity | null> {
  const t = targets || getFirebaseTargets();
  const verified = await verifyFirebaseBearerToken(authHeader, t.allowedProjects);
  if (!verified?.uid) return null;
  return {
    uid: verified.uid,
    email: verified.email || '',
    emailVerified: Boolean(verified.emailVerified),
    projectId: verified.projectId || t.defaultProjectId,
    claims: verified.claims,
  };
}

/**
 * Loads authoritative role & permissions ONLY from protected `admins/{uid}` and `staffMembers/{uid}`.
 * NEVER reads editable `users/{uid}.role` and NEVER trusts bare email addresses or `email.includes('admin')`.
 */
export async function fetchProtectedMemberDocs(params: {
  uid: string;
  email: string;
  authHeader: string;
  projectId: string;
  databaseId: string;
}): Promise<{ adminDoc: ProtectedMemberRecord | null; staffDoc: ProtectedMemberRecord | null }> {
  const { uid, email, authHeader, projectId, databaseId } = params;
  if (!uid || !VALID_DOC_ID_RE.test(uid)) {
    return { adminDoc: null, staffDoc: null };
  }

  let adminDoc: ProtectedMemberRecord | null = null;
  let staffDoc: ProtectedMemberRecord | null = null;

  const cleanEmail = email.trim().toLowerCase();
  const legacyStaffDocId = cleanEmail
    ? `stf_${cleanEmail.replace(/[^a-z0-9]/g, '_').slice(0, 80)}`
    : '';

  const adminDb = getRbacAdminFirestoreApp(projectId, databaseId);
  if (adminDb) {
    try {
      const adminSnap = await adminDb.collection('admins').doc(uid).get();
      if (adminSnap.exists) {
        const d = adminSnap.data() as Record<string, unknown>;
        adminDoc = {
          source: 'admins',
          role: typeof d.role === 'string' ? d.role : undefined,
          permissions: Array.isArray(d.permissions) ? d.permissions.map(String) : undefined,
          active: typeof d.active === 'boolean' ? d.active : undefined,
          status: typeof d.status === 'string' ? d.status : undefined,
        };
      }

      const staffByUidSnap = await adminDb.collection('staffMembers').doc(uid).get();
      if (staffByUidSnap.exists) {
        const d = staffByUidSnap.data() as Record<string, unknown>;
        staffDoc = {
          source: 'staffMembers',
          role: typeof d.role === 'string' ? d.role : undefined,
          permissions: Array.isArray(d.permissions) ? d.permissions.map(String) : undefined,
          active: typeof d.active === 'boolean' ? d.active : undefined,
          status: typeof d.status === 'string' ? d.status : undefined,
        };
      } else if (legacyStaffDocId) {
        const legacySnap = await adminDb.collection('staffMembers').doc(legacyStaffDocId).get();
        if (legacySnap.exists) {
          const d = legacySnap.data() as Record<string, unknown>;
          const linkedUid = typeof d.linkedUid === 'string' ? d.linkedUid.trim() : '';
          // Only honor legacy staffMembers doc if unlinked (first login) or explicitly bound to this exact UID.
          if (!linkedUid || linkedUid === uid) {
            staffDoc = {
              source: 'staffMembers',
              role: typeof d.role === 'string' ? d.role : undefined,
              permissions: Array.isArray(d.permissions) ? d.permissions.map(String) : undefined,
              active: typeof d.active === 'boolean' ? d.active : undefined,
              status: typeof d.status === 'string' ? d.status : undefined,
            };
          }
        }
      }

      return { adminDoc, staffDoc };
    } catch {
      // Fallback to authenticated REST reads below (still enforces firestore.rules!)
    }
  }

  const base = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId,
  )}/databases/${encodeURIComponent(databaseId)}/documents`;

  const restGet = async (docPath: string, source: 'admins' | 'staffMembers'): Promise<ProtectedMemberRecord | null> => {
    try {
      const r = await fetch(`${base}/${docPath}`, {
        headers: { Authorization: authHeader },
      });
      if (!r.ok) return null;
      const json = (await r.json().catch(() => ({}))) as { fields?: Record<string, any> };
      const f = json.fields || {};
      const linkedUid = typeof f.linkedUid?.stringValue === 'string' ? f.linkedUid.stringValue.trim() : '';
      if (source === 'staffMembers' && linkedUid && linkedUid !== uid) {
        return null;
      }
      return {
        source,
        role: f.role?.stringValue,
        permissions: extractRestStringArray(f.permissions),
        active: typeof f.active?.booleanValue === 'boolean' ? f.active.booleanValue : undefined,
        status: f.status?.stringValue,
      };
    } catch {
      return null;
    }
  };

  adminDoc = await restGet(`admins/${encodeURIComponent(uid)}`, 'admins');
  if (!adminDoc) {
    staffDoc =
      (await restGet(`staffMembers/${encodeURIComponent(uid)}`, 'staffMembers')) ||
      (legacyStaffDocId
        ? await restGet(`staffMembers/${encodeURIComponent(legacyStaffDocId)}`, 'staffMembers')
        : null);
  }

  return { adminDoc, staffDoc };
}

export async function resolveAuthorizedPrincipal(
  authHeader: string | undefined,
  targets?: FirebaseTargets,
): Promise<AuthPrincipal | null> {
  const t = targets || getFirebaseTargets();
  const identity = await verifyFirebaseRequestToken(authHeader, t);
  if (!identity) return null;

  // Fast-path: exact UID match with MASTER_ADMIN_UID (requires emailVerified === true).
  if (isMasterAdminUidMatch(identity.uid, identity.emailVerified)) {
    return evaluateAdminAccess({ identity });
  }

  const databaseId = resolveDatabaseIdForProject(identity.projectId, t);
  const { adminDoc, staffDoc } = await fetchProtectedMemberDocs({
    uid: identity.uid,
    email: identity.email,
    authHeader: authHeader || '',
    projectId: identity.projectId,
    databaseId,
  });

  return evaluateAdminAccess({ identity, adminDoc, staffDoc });
}
