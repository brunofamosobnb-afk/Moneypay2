import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const MASTER_ADMIN_UID = 'Vj5xUuL5HAftgPilEI4sDsJpOgg1';
const CUSTOMER_UID = 'uid_customer_normal_test_001';
const SPOOFED_CLAIM_CUSTOMER_UID = 'uid_customer_spoofed_claim_002';
const STAFF_SUPPORT_UID = 'uid_staff_support_test_003';
const ORDINARY_ADMIN_UID = 'uid_ordinary_admin_test_004';
const PROJECT_ID = 'brunofamoso-cd74b';

function b64u(obj: unknown): string {
  return Buffer.from(JSON.stringify(obj), 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function mintToken(
  privateKey: crypto.KeyObject,
  kid: string,
  claims: Record<string, unknown>,
): string {
  const now = Math.floor(Date.now() / 1000);
  const headerB64 = b64u({ alg: 'RS256', typ: 'JWT', kid });
  const payloadB64 = b64u({
    aud: PROJECT_ID,
    iss: `https://securetoken.google.com/${PROJECT_ID}`,
    exp: now + 3600,
    iat: now - 10,
    ...claims,
  });
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${headerB64}.${payloadB64}`);
  signer.end();
  const sigB64 = signer
    .sign(privateKey)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
  return `${headerB64}.${payloadB64}.${sigB64}`;
}

function firestoreDocResponse(fields: Record<string, unknown>): Response {
  const encoded: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (typeof v === 'string') encoded[k] = { stringValue: v };
    else if (typeof v === 'boolean') encoded[k] = { booleanValue: v };
    else if (Array.isArray(v)) {
      encoded[k] = { arrayValue: { values: v.map((item) => ({ stringValue: String(item) })) } };
    }
  }
  return new Response(JSON.stringify({ fields: encoded }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('RBAC Separation — Customer vs Staff vs Ordinary Admin vs Master Admin', () => {
  let server: http.Server;
  let baseUrl = '';
  let origFetch: typeof globalThis.fetch;
  let prevMasterUid: string | undefined;

  let customerToken = '';
  let spoofedClaimToken = '';
  let staffToken = '';
  let ordinaryAdminToken = '';
  let masterAdminToken = '';

  const masterAdminOnlyRoutes: Array<{ method: 'GET' | 'POST'; path: string; body?: Record<string, unknown> }> = [
    { method: 'GET', path: '/api/custody/bitgo/status?env=sandbox' },
    { method: 'GET', path: '/api/custody/bitgo/wallets' },
    { method: 'GET', path: '/api/custody/bitgo/webhook-keys/status' },
    { method: 'POST', path: '/api/custody/bitgo/webhook-keys/generate', body: {} },
    { method: 'POST', path: '/api/custody/bitgo/webhook-keys/verify-self-test', body: {} },
    { method: 'GET', path: '/api/custody/solana/status?env=sandbox' },
    { method: 'POST', path: '/api/custody/integrations/test', body: { provider: 'bitgo', environment: 'sandbox' } },
    { method: 'POST', path: '/api/custody/wallets/diagnose', body: { asset: 'USDT', networkCode: 'SPL' } },
    { method: 'GET', path: '/api/custody/balances?env=sandbox' },
    { method: 'GET', path: '/api/finance/services/status?env=sandbox' },
    { method: 'GET', path: '/api/payments/cards/readiness?env=sandbox' },
    { method: 'POST', path: '/api/admin/members', body: { uid: 'x_target', role: 'support_agent' } },
    { method: 'POST', path: '/api/ai/admin-copilot', body: { message: 'status' } },
  ];

  const financialStaffOrAdminRoutes: Array<{ method: 'POST'; path: string; body: Record<string, unknown> }> = [
    { method: 'POST', path: '/api/finance/ledger/validate', body: {} },
    { method: 'POST', path: '/api/transak/register-webhook', body: {} },
  ];

  before(async () => {
    process.env.DISABLE_AUTO_LISTEN = 'true';
    prevMasterUid = process.env.MASTER_ADMIN_UID;
    delete process.env.MASTER_ADMIN_UID;

    const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const publicPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
    const kid = 'rbac-sep-test-kid-1';

    customerToken = mintToken(privateKey, kid, {
      sub: CUSTOMER_UID,
      email: 'cliente.normal@example.com',
      email_verified: true,
    });
    spoofedClaimToken = mintToken(privateKey, kid, {
      sub: SPOOFED_CLAIM_CUSTOMER_UID,
      email: 'fakeadmin@example.com',
      email_verified: true,
      admin: true,
      masterAdmin: true,
      superAdmin: true,
      role: 'super_admin',
    });
    staffToken = mintToken(privateKey, kid, {
      sub: STAFF_SUPPORT_UID,
      email: 'suporte@usemoneypay.site',
      email_verified: true,
    });
    ordinaryAdminToken = mintToken(privateKey, kid, {
      sub: ORDINARY_ADMIN_UID,
      email: 'ops@usemoneypay.site',
      email_verified: true,
    });
    masterAdminToken = mintToken(privateKey, kid, {
      sub: MASTER_ADMIN_UID,
      email: 'owner@usemoneypay.site',
      email_verified: true,
    });

    origFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.startsWith(baseUrl)) {
        return origFetch(input, init);
      }
      if (url.includes('securetoken@system.gserviceaccount.com')) {
        return new Response(JSON.stringify({ [kid]: publicPem }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'cache-control': 'max-age=60' },
        });
      }
      if (url.includes(`firestore.googleapis.com`) && url.includes(`/admins/${ORDINARY_ADMIN_UID}`)) {
        return firestoreDocResponse({
          role: 'admin',
          active: true,
          permissions: ['view_users', 'manage_deposits', 'manage_withdrawals', 'view_reports'],
        });
      }
      if (url.includes(`firestore.googleapis.com`) && url.includes(`/staffMembers/${STAFF_SUPPORT_UID}`)) {
        return firestoreDocResponse({
          role: 'support_agent',
          active: true,
          permissions: ['view_users', 'manage_support'],
        });
      }
      if (url.includes('firestore.googleapis.com')) {
        return new Response(JSON.stringify({ error: { code: 404, message: 'not found' } }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      // Block any real external BitGo / provider calls during test
      return new Response(JSON.stringify({ error: 'blocked_in_unit_test' }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const mod = await import('../api/index.js');
    await new Promise<void>((resolve) => {
      server = http.createServer(mod.default);
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        assert.ok(addr && typeof addr === 'object');
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    globalThis.fetch = origFetch;
    if (prevMasterUid === undefined) delete process.env.MASTER_ADMIN_UID;
    else process.env.MASTER_ADMIN_UID = prevMasterUid;
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
  });

  it('1. Public /api/custody/status expõe ZERO informações internas de BitGo/Fireblocks ou variáveis de ambiente', async () => {
    const res = await origFetch(`${baseUrl}/api/custody/status`);
    assert.equal(res.status, 200);
    const body = await res.text();
    assert.equal(/bitgo/i.test(body), false, 'Public status must not leak BitGo');
    assert.equal(/fireblocks/i.test(body), false, 'Public status must not leak Fireblocks');
    assert.equal(/BITGO_ACCESS_TOKEN|BITGO_WEBHOOK_SECRET|activeProvider|missingEnvVars/.test(body), false);
    const json = JSON.parse(body) as Record<string, unknown>;
    assert.equal(json.providers, undefined);
    assert.equal(json.activeProvider, undefined);
    assert.equal(Array.isArray(json.supportedPairs), true);
  });

  it('2. Sessão sem autenticação recebe HTTP 401 em todas as rotas administrativas e de diagnóstico BitGo', async () => {
    for (const r of [...masterAdminOnlyRoutes, ...financialStaffOrAdminRoutes]) {
      const res = await origFetch(`${baseUrl}${r.path}`, {
        method: r.method,
        headers: { 'Content-Type': 'application/json' },
        ...(r.method === 'POST' ? { body: JSON.stringify(r.body || {}) } : {}),
      });
      assert.equal(res.status, 401, `${r.method} ${r.path} deve devolver 401 sem auth, obteve ${res.status}`);
    }
  });

  it('3. Sessão Cliente Normal: recebe customer no RBAC e HTTP 403 em TODAS as rotas admin/BitGo', async () => {
    const meRes = await origFetch(`${baseUrl}/api/admin/rbac/me`, {
      headers: { Authorization: `Bearer ${customerToken}` },
    });
    assert.equal(meRes.status, 200);
    const me = (await meRes.json()) as Record<string, unknown>;
    assert.equal(me.isMasterAdmin, false);
    assert.equal(me.isActiveAdminOrStaff, false);
    assert.equal(me.role, 'customer');
    assert.deepEqual(me.permissions, []);

    for (const r of [...masterAdminOnlyRoutes, ...financialStaffOrAdminRoutes]) {
      const res = await origFetch(`${baseUrl}${r.path}`, {
        method: r.method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${customerToken}`,
        },
        ...(r.method === 'POST' ? { body: JSON.stringify(r.body || {}) } : {}),
      });
      assert.equal(res.status, 403, `Cliente deve receber 403 em ${r.method} ${r.path}, obteve ${res.status}`);
    }
  });

  it('4. Cliente com custom claims forjadas (admin/superAdmin/masterAdmin) NÃO ganha privilégios sem UID Master Admin', async () => {
    const meRes = await origFetch(`${baseUrl}/api/admin/rbac/me`, {
      headers: { Authorization: `Bearer ${spoofedClaimToken}` },
    });
    assert.equal(meRes.status, 200);
    const me = (await meRes.json()) as {
      isMasterAdmin: boolean;
      isActiveAdminOrStaff: boolean;
      role: string;
      customClaims?: { hasAdminClaim: boolean; hasMasterAdminClaim: boolean; roleClaim: string | null };
    };
    assert.equal(me.isMasterAdmin, false);
    assert.equal(me.isActiveAdminOrStaff, false);
    assert.equal(me.role, 'customer');
    assert.equal(me.customClaims?.hasAdminClaim, true);

    const bgRes = await origFetch(`${baseUrl}/api/custody/bitgo/status?env=sandbox`, {
      headers: { Authorization: `Bearer ${spoofedClaimToken}` },
    });
    assert.equal(bgRes.status, 403);
  });

  it('5. Sessão Funcionário (support_agent) recebe HTTP 403 em TODAS as rotas exclusivas do Master Admin', async () => {
    const meRes = await origFetch(`${baseUrl}/api/admin/rbac/me`, {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    assert.equal(meRes.status, 200);
    const me = (await meRes.json()) as Record<string, unknown>;
    assert.equal(me.isMasterAdmin, false);
    assert.equal(me.isActiveAdminOrStaff, true);
    assert.equal(me.role, 'support_agent');

    for (const r of [...masterAdminOnlyRoutes, ...financialStaffOrAdminRoutes]) {
      const res = await origFetch(`${baseUrl}${r.path}`, {
        method: r.method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${staffToken}`,
        },
        ...(r.method === 'POST' ? { body: JSON.stringify(r.body || {}) } : {}),
      });
      assert.equal(res.status, 403, `Suporte deve receber 403 em ${r.method} ${r.path}, obteve ${res.status}`);
    }
  });

  it('6. Sessão Admin Operacional (não-Master) recebe HTTP 403 nos diagnósticos BitGo, integrações e variáveis de ambiente', async () => {
    for (const r of masterAdminOnlyRoutes) {
      const res = await origFetch(`${baseUrl}${r.path}`, {
        method: r.method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ordinaryAdminToken}`,
        },
        ...(r.method === 'POST' ? { body: JSON.stringify(r.body || {}) } : {}),
      });
      assert.equal(res.status, 403, `Admin não-Master deve receber 403 em ${r.method} ${r.path}, obteve ${res.status}`);
    }
  });

  it('7. Sessão Master Admin (UID Vj5xUuL5HAftgPilEI4sDsJpOgg1) é autorizada em TODAS as rotas administrativas e BitGo', async () => {
    const meRes = await origFetch(`${baseUrl}/api/admin/rbac/me`, {
      headers: { Authorization: `Bearer ${masterAdminToken}` },
    });
    assert.equal(meRes.status, 200);
    const me = (await meRes.json()) as Record<string, unknown>;
    assert.equal(me.uid, MASTER_ADMIN_UID);
    assert.equal(me.isMasterAdmin, true);
    assert.equal(me.isActiveAdminOrStaff, true);
    assert.equal(me.role, 'master_admin');
    assert.equal(me.source, 'master_uid');

    for (const r of [...masterAdminOnlyRoutes, ...financialStaffOrAdminRoutes]) {
      const res = await origFetch(`${baseUrl}${r.path}`, {
        method: r.method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${masterAdminToken}`,
        },
        ...(r.method === 'POST' ? { body: JSON.stringify(r.body || {}) } : {}),
      });
      assert.notEqual(res.status, 401, `Master Admin não deve receber 401 em ${r.method} ${r.path}`);
      assert.notEqual(res.status, 403, `Master Admin não deve receber 403 em ${r.method} ${r.path}`);
    }
  });

  it('8. Barreiras estáticas de interface e Firestore impedem qualquer exposição a clientes', () => {
    const root = process.cwd();
    const appTsx = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
    assert.match(appTsx, /activeView === 'admin' && isAdmin && <AdminView/);
    assert.match(appTsx, /if \(!user \|\| !user\.emailVerified \|\| !isAdmin\)/);

    const adminView = fs.readFileSync(path.join(root, 'src/components/views/AdminView.tsx'), 'utf8');
    assert.match(adminView, /if \(!user \|\| !user\.emailVerified \|\| !isAdmin\)/);
    assert.match(adminView, /id: 'integrations'[\s\S]*?allowed: isSuperAdmin/);
    assert.match(adminView, /id: 'custody'[\s\S]*?allowed: isSuperAdmin/);

    const integrationsTab = fs.readFileSync(path.join(root, 'src/components/views/AdminIntegrationsTab.tsx'), 'utf8');
    assert.match(integrationsTab, /if \(!isSuperAdmin\) return;/);

    const bitgoPanel = fs.readFileSync(path.join(root, 'src/components/views/AdminBitgoPanel.tsx'), 'utf8');
    assert.match(bitgoPanel, /if \(!isSuperAdmin\)/);

    const solanaPanel = fs.readFileSync(path.join(root, 'src/components/views/AdminSolanaPanel.tsx'), 'utf8');
    assert.match(solanaPanel, /if \(!isSuperAdmin\)/);

    const custodyTab = fs.readFileSync(path.join(root, 'src/components/views/AdminCustodyTab.tsx'), 'utf8');
    assert.match(custodyTab, /\{isSuperAdmin && <AdminWebhookKeysPanel \/>\}/);

    const appContext = fs.readFileSync(path.join(root, 'src/contexts/AppContext.tsx'), 'utf8');
    assert.equal(appContext.includes("collection(db, 'integrations'), limit(30)"), false);

    const rules = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
    assert.match(rules, /match \/integrations\/\{integrationId\}[\s\S]*?allow list: if isMasterAdmin\(\);/);
    assert.match(rules, /match \/custodyWallets\/\{walletId\}[\s\S]*?allow list: if isMasterAdmin\(\);/);
    assert.match(rules, /request\.auth\.uid == 'Vj5xUuL5HAftgPilEI4sDsJpOgg1'/);
  });
});
