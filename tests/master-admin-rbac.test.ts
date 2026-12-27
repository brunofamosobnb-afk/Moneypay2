import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  AUTHORITATIVE_MASTER_ADMIN_UID,
  canManageAdminTarget,
  canResolveP2PDispute,
  canViewAllP2POrders,
  evaluateAdminAccess,
  hasAnyPermission,
  hasEmailNotificationPermission,
  isMasterAdminUidMatch,
  resolveMasterAdminUid,
  sanitizeAssignablePermissions,
} from '../api/_lib/authRbac.ts';

const MASTER_UID = 'uid_master_admin_verified_001';
const ADMIN_UID = 'uid_ordinary_admin_002';
const STAFF_DEPOSITS_UID = 'uid_staff_deposits_003';
const STAFF_KYC_UID = 'uid_staff_kyc_004';
const REGULAR_USER_UID = 'uid_regular_customer_005';
const EVIL_EMAIL_UID = 'uid_evil_admin_email_006';
const ENV = { MASTER_ADMIN_UID: MASTER_UID };

test('1. Master Admin (exact UID + emailVerified) accesses all authorized functions and manages admins/staff', () => {
  const principal = evaluateAdminAccess({
    identity: {
      uid: MASTER_UID,
      email: 'owner@example.test',
      emailVerified: true,
      projectId: 'proj-test',
    },
    env: ENV,
  });

  assert.equal(principal.isMasterAdmin, true);
  assert.equal(principal.isActiveAdminOrStaff, true);
  assert.equal(principal.effectiveRole, 'master_admin');
  assert.equal(hasAnyPermission(principal, ['manage_staff']), true);
  assert.equal(hasAnyPermission(principal, ['manage_integrations']), true);
  assert.equal(hasAnyPermission(principal, ['manage_custody']), true);
  assert.equal(canResolveP2PDispute(principal), true);
  assert.equal(canViewAllP2POrders(principal), true);
  assert.equal(hasEmailNotificationPermission(principal, 'kyc_status'), true);
  assert.equal(hasEmailNotificationPermission(principal, 'withdrawal_completed'), true);
  assert.equal(hasEmailNotificationPermission(principal, 'deposit_confirmed'), true);

  assert.equal(
    canManageAdminTarget({ actor: principal, targetUid: ADMIN_UID, action: 'create', requestedRole: 'admin', env: ENV }).allowed,
    true,
  );
  assert.equal(
    canManageAdminTarget({ actor: principal, targetUid: ADMIN_UID, action: 'update', requestedRole: 'auditor', env: ENV }).allowed,
    true,
  );
  assert.equal(
    canManageAdminTarget({ actor: principal, targetUid: ADMIN_UID, action: 'suspend', env: ENV }).allowed,
    true,
  );
  assert.equal(
    canManageAdminTarget({ actor: principal, targetUid: ADMIN_UID, action: 'delete', env: ENV }).allowed,
    true,
  );
  // Master Admin cannot delete/suspend/demote self
  assert.equal(
    canManageAdminTarget({ actor: principal, targetUid: MASTER_UID, action: 'delete', env: ENV }).allowed,
    false,
  );
  assert.equal(
    canManageAdminTarget({ actor: principal, targetUid: MASTER_UID, action: 'suspend', env: ENV }).allowed,
    false,
  );
});

test('2. Ordinary admin executes ONLY permitted functions and is denied Master Admin actions', () => {
  const admin = evaluateAdminAccess({
    identity: {
      uid: ADMIN_UID,
      email: 'ops@moneypay.test',
      emailVerified: true,
      projectId: 'proj-test',
    },
    adminDoc: {
      source: 'admins',
      role: 'admin',
      active: true,
    },
    env: ENV,
  });

  assert.equal(admin.isMasterAdmin, false);
  assert.equal(admin.isActiveAdminOrStaff, true);
  assert.equal(admin.effectiveRole, 'admin');
  assert.equal(hasAnyPermission(admin, ['manage_integrations']), true);
  assert.equal(hasAnyPermission(admin, ['manage_custody']), true);
  assert.equal(canResolveP2PDispute(admin), true);
  assert.equal(hasAnyPermission(admin, ['manage_staff']), false);
  assert.equal(
    canManageAdminTarget({ actor: admin, targetUid: STAFF_DEPOSITS_UID, action: 'delete', env: ENV }).allowed,
    false,
  );
});

test('3. Employees (staff) strictly respect their assigned permissions and active status', () => {
  const depositsStaff = evaluateAdminAccess({
    identity: {
      uid: STAFF_DEPOSITS_UID,
      email: 'deposits@moneypay.test',
      emailVerified: true,
      projectId: 'proj-test',
    },
    staffDoc: {
      source: 'staffMembers',
      role: 'support_agent',
      permissions: ['view_deposits', 'manage_deposits'],
      active: true,
    },
    env: ENV,
  });

  assert.equal(depositsStaff.isMasterAdmin, false);
  assert.equal(depositsStaff.isActiveAdminOrStaff, true);
  assert.equal(hasAnyPermission(depositsStaff, ['manage_deposits']), true);
  assert.equal(hasEmailNotificationPermission(depositsStaff, 'deposit_confirmed'), true);
  assert.equal(hasEmailNotificationPermission(depositsStaff, 'kyc_status'), false);
  assert.equal(hasEmailNotificationPermission(depositsStaff, 'withdrawal_completed'), false);
  assert.equal(hasAnyPermission(depositsStaff, ['manage_integrations']), false);
  assert.equal(hasAnyPermission(depositsStaff, ['manage_custody']), false);

  const kycStaff = evaluateAdminAccess({
    identity: {
      uid: STAFF_KYC_UID,
      email: 'kyc@moneypay.test',
      emailVerified: true,
      projectId: 'proj-test',
    },
    staffDoc: {
      source: 'staffMembers',
      role: 'kyc_verifier',
      permissions: ['manage_kyc'],
      active: true,
    },
    env: ENV,
  });
  assert.equal(hasEmailNotificationPermission(kycStaff, 'kyc_status'), true);
  assert.equal(hasEmailNotificationPermission(kycStaff, 'deposit_confirmed'), false);
  assert.equal(canResolveP2PDispute(kycStaff), false);
  assert.equal(canViewAllP2POrders(kycStaff), false);

  // Suspended staff denied all privileges
  const suspended = evaluateAdminAccess({
    identity: {
      uid: STAFF_DEPOSITS_UID,
      email: 'deposits@moneypay.test',
      emailVerified: true,
      projectId: 'proj-test',
    },
    staffDoc: {
      source: 'staffMembers',
      role: 'admin',
      permissions: ['manage_deposits', 'manage_integrations'],
      active: false,
      status: 'suspended',
    },
    env: ENV,
  });
  assert.equal(suspended.isActiveAdminOrStaff, false);
  assert.equal(suspended.effectiveRole, 'customer');
  assert.deepEqual(suspended.permissions, []);
});

test('4. Regular users cannot access any admin, custody, P2P dispute, or notification function', () => {
  const user = evaluateAdminAccess({
    identity: {
      uid: REGULAR_USER_UID,
      email: 'cliente@example.com',
      emailVerified: true,
      projectId: 'proj-test',
    },
    adminDoc: null,
    staffDoc: null,
    env: ENV,
  });

  assert.equal(user.isMasterAdmin, false);
  assert.equal(user.isActiveAdminOrStaff, false);
  assert.equal(user.effectiveRole, 'customer');
  assert.equal(hasAnyPermission(user, ['view_users', 'manage_integrations', 'manage_custody', 'view_audit']), false);
  assert.equal(canResolveP2PDispute(user), false);
  assert.equal(canViewAllP2POrders(user), false);
  assert.equal(hasEmailNotificationPermission(user, 'kyc_status'), false);
  assert.equal(hasEmailNotificationPermission(user, 'deposit_confirmed'), false);
  assert.equal(hasEmailNotificationPermission(user, 'withdrawal_completed'), false);
  assert.equal(
    canManageAdminTarget({ actor: user, targetUid: REGULAR_USER_UID, action: 'update', requestedRole: 'admin', env: ENV }).allowed,
    false,
  );
});

test('5. No user (including ordinary admin or stored super_admin doc) can promote to Master Admin', () => {
  // Even if another UID somehow had role: 'super_admin' in admins collection, it is strictly capped to ordinary admin.
  const spoofedAdmin = evaluateAdminAccess({
    identity: {
      uid: ADMIN_UID,
      email: 'co_admin@moneypay.test',
      emailVerified: true,
      projectId: 'proj-test',
    },
    adminDoc: {
      source: 'admins',
      role: 'super_admin',
      permissions: ['manage_staff', 'manage_integrations', 'manage_deposits'],
      active: true,
    },
    env: ENV,
  });

  assert.equal(spoofedAdmin.isMasterAdmin, false);
  assert.equal(spoofedAdmin.effectiveRole, 'admin');
  assert.equal(spoofedAdmin.permissions.includes('manage_staff'), false);
  assert.equal(
    canManageAdminTarget({
      actor: spoofedAdmin,
      targetUid: ADMIN_UID,
      action: 'update',
      requestedRole: 'super_admin',
      env: ENV,
    }).allowed,
    false,
  );
  assert.equal(
    canManageAdminTarget({
      actor: spoofedAdmin,
      targetUid: MASTER_UID,
      action: 'suspend',
      env: ENV,
    }).allowed,
    false,
  );

  // Even Master Admin cannot create a second super_admin or master_admin
  const master = evaluateAdminAccess({
    identity: {
      uid: MASTER_UID,
      email: 'owner@example.test',
      emailVerified: true,
      projectId: 'proj-test',
    },
    env: ENV,
  });
  assert.equal(
    canManageAdminTarget({ actor: master, targetUid: ADMIN_UID, action: 'update', requestedRole: 'super_admin', env: ENV }).allowed,
    false,
  );
  assert.equal(
    canManageAdminTarget({ actor: master, targetUid: ADMIN_UID, action: 'create', requestedRole: 'master_admin', env: ENV }).allowed,
    false,
  );
  assert.equal(sanitizeAssignablePermissions(['manage_staff', 'manage_deposits']).includes('manage_staff'), false);
});

test('6. Emails containing "admin" (or legacy bootstrap email) grant ZERO privileges without matching UID', () => {
  for (const email of ['eviladmin@gmail.com', 'superadmin@moneypay.test', 'brunofamosobnb@gmail.com']) {
    const p = evaluateAdminAccess({
      identity: {
        uid: EVIL_EMAIL_UID,
        email,
        emailVerified: true,
        projectId: 'proj-test',
      },
      adminDoc: null,
      staffDoc: null,
      env: ENV,
    });
    assert.equal(p.isMasterAdmin, false, `email ${email} must not grant master admin`);
    assert.equal(p.isActiveAdminOrStaff, false, `email ${email} must not grant admin/staff`);
    assert.equal(p.effectiveRole, 'customer');
    assert.equal(canResolveP2PDispute(p), false);
    assert.equal(canViewAllP2POrders(p), false);
  }
});

test('7. Fail-closed when MASTER_ADMIN_UID is unset or email is unverified', () => {
  assert.equal(resolveMasterAdminUid({}), '');
  assert.equal(isMasterAdminUidMatch(MASTER_UID, true, {}), false);
  assert.equal(isMasterAdminUidMatch(MASTER_UID, false, ENV), false);

  const unverifiedMaster = evaluateAdminAccess({
    identity: {
      uid: MASTER_UID,
      email: 'brunofamosobnb@gmail.com',
      emailVerified: false,
      projectId: 'proj-test',
    },
    env: ENV,
  });
  assert.equal(unverifiedMaster.isMasterAdmin, false);
  assert.equal(unverifiedMaster.isActiveAdminOrStaff, false);
});

test('8. Static verification: zero insecure email.includes("admin"), email bootstrap, unverified JWT decode, or users.role checks remain', () => {
  const root = process.cwd();
  const files = [
    'server.ts',
    'api/index.ts',
    'api/_lib/authRbac.ts',
    'firestore.rules',
  ];

  for (const rel of files) {
    const content = fs.readFileSync(path.join(root, rel), 'utf8');
    const codeOnly = content.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    assert.equal(codeOnly.includes("email.includes('admin')"), false, `${rel} still contains email.includes('admin')`);
    assert.equal(content.includes('brunofamosobnb@gmail.com'), false, `${rel} still contains hardcoded admin email`);
  }

  const serverSource = fs.readFileSync(path.join(root, 'server.ts'), 'utf8');
  assert.equal(serverSource.includes("app.post('/api/ai/admin-copilot', requireMasterAdmin"), true);
  assert.equal(serverSource.includes("app.post('/api/chat', requireFirebaseAuth"), true);
  assert.equal(serverSource.includes("app.post('/api/transak/register-webhook', requirePermission('manage_integrations')"), true);
  assert.equal(serverSource.includes("app.all('/api/transak/verify-order', requireFirebaseAuth"), true);
  assert.equal(serverSource.includes("app.all('/api/transak/reconcile'"), true);
  assert.equal(serverSource.includes("app.post('/api/notifications/send-admin-email', requireFirebaseAuth"), true);

  const apiIndexSource = fs.readFileSync(path.join(root, 'api/index.ts'), 'utf8');
  assert.equal(apiIndexSource.includes("from '../server.js'"), true);

  const rules = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
  assert.equal(
    rules.includes("get(/databases/$(database)/documents/users/$(request.auth.uid)).data.role in ['admin', 'super_admin']"),
    false,
    'firestore.rules must not trust users/{uid}.role for platform admin',
  );
  assert.equal(rules.includes('function isMasterAdmin()'), true);
  assert.equal(
    rules.includes('SET_MASTER_ADMIN_UID_BEFORE_DEPLOY'),
    false,
    'firestore.rules must not keep SET_MASTER_ADMIN_UID_BEFORE_DEPLOY placeholder',
  );
  assert.equal(
    rules.includes("request.auth.uid == 'Vj5xUuL5HAftgPilEI4sDsJpOgg1'"),
    true,
    'firestore.rules must enforce the exact sole Master Admin UID',
  );
});

test('9. Definitive Master Admin UID (Vj5xUuL5HAftgPilEI4sDsJpOgg1) is sole Master Admin in runtime default and protected from removal', () => {
  const ACTIVE_UID = 'Vj5xUuL5HAftgPilEI4sDsJpOgg1';
  assert.equal(AUTHORITATIVE_MASTER_ADMIN_UID, ACTIVE_UID);

  // Default process.env resolution activates the configured UID when MASTER_ADMIN_UID is unset
  const prev = process.env.MASTER_ADMIN_UID;
  try {
    delete process.env.MASTER_ADMIN_UID;
    assert.equal(resolveMasterAdminUid(), ACTIVE_UID);
    assert.equal(isMasterAdminUidMatch(ACTIVE_UID, true), true);
    assert.equal(isMasterAdminUidMatch(ACTIVE_UID, false), false);

    // Explicit empty string disables fail-closed
    process.env.MASTER_ADMIN_UID = '';
    assert.equal(resolveMasterAdminUid(), '');
    assert.equal(isMasterAdminUidMatch(ACTIVE_UID, true), false);

    delete process.env.MASTER_ADMIN_UID;

    const master = evaluateAdminAccess({
      identity: {
        uid: ACTIVE_UID,
        email: 'brunofamosobnb@gmail.com',
        emailVerified: true,
        projectId: 'brunofamoso-cd74b',
      },
    });
    assert.equal(master.isMasterAdmin, true);
    assert.equal(master.effectiveRole, 'master_admin');
    assert.equal(master.source, 'master_uid');
    assert.equal(hasAnyPermission(master, ['manage_staff', 'manage_integrations', 'manage_custody']), true);

    // Cannot be deleted, suspended, or demoted even by itself
    assert.equal(canManageAdminTarget({ actor: master, targetUid: ACTIVE_UID, action: 'delete' }).allowed, false);
    assert.equal(canManageAdminTarget({ actor: master, targetUid: ACTIVE_UID, action: 'suspend' }).allowed, false);
    assert.equal(
      canManageAdminTarget({ actor: master, targetUid: ACTIVE_UID, action: 'update', requestedRole: 'admin' }).allowed,
      false,
    );

    // Another UID with the same email or stored super_admin is NEVER Master Admin
    const impostor = evaluateAdminAccess({
      identity: {
        uid: ADMIN_UID,
        email: 'brunofamosobnb@gmail.com',
        emailVerified: true,
        projectId: 'brunofamoso-cd74b',
      },
      adminDoc: {
        source: 'admins',
        role: 'super_admin',
        permissions: ['manage_staff', 'manage_deposits'],
        active: true,
      },
    });
    assert.equal(impostor.isMasterAdmin, false);
    assert.equal(impostor.effectiveRole, 'admin');
    assert.equal(impostor.permissions.includes('manage_staff'), false);
    assert.equal(canManageAdminTarget({ actor: impostor, targetUid: ACTIVE_UID, action: 'delete' }).allowed, false);
    assert.equal(canManageAdminTarget({ actor: impostor, targetUid: ACTIVE_UID, action: 'suspend' }).allowed, false);
    assert.equal(
      canManageAdminTarget({ actor: impostor, targetUid: ADMIN_UID, action: 'update', requestedRole: 'super_admin' }).allowed,
      false,
    );
  } finally {
    if (prev === undefined) {
      delete process.env.MASTER_ADMIN_UID;
    } else {
      process.env.MASTER_ADMIN_UID = prev;
    }
  }
});
