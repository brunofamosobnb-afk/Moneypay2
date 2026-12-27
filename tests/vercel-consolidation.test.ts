import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

function listVercelServerlessEntrypoints(apiDir: string): string[] {
  const results: string[] = [];

  function walk(dir: string) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('_') || entry.name.startsWith('.')) continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (/\.(ts|js|mjs|cjs|tsx|jsx)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) {
        results.push(path.relative(apiDir, fullPath).replace(/\\/g, '/'));
      }
    }
  }

  walk(apiDir);
  return results.sort();
}

describe('Vercel Hobby Serverless Function Consolidation', () => {
  let server: http.Server;
  let baseUrl = '';

  before(async () => {
    process.env.DISABLE_AUTO_LISTEN = 'true';
    const mod = await import('../api/index.js');
    assert.deepEqual(mod.config, { api: { bodyParser: false } });

    const expressApp = mod.default;
    assert.equal(typeof expressApp, 'function');

    await new Promise<void>((resolve) => {
      server = http.createServer(expressApp);
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        assert.ok(addr && typeof addr === 'object');
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
  });

  it('1. Gera no máximo 12 Serverless Functions na pasta api/ (exatamente 1 entrypoint consolidado)', () => {
    const apiDir = path.resolve(process.cwd(), 'api');
    const functions = listVercelServerlessEntrypoints(apiDir);
    assert.deepEqual(functions, ['index.ts']);
    assert.ok(functions.length <= 12, `Esperado <= 12 funções Vercel Hobby, obtido ${functions.length}`);
  });

  it('2. vercel.json encaminha /api/(.*) para /api/index antes do rewrite SPA e mantém o cron Transak', () => {
    const vercelConfig = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'vercel.json'), 'utf8'),
    ) as {
      rewrites?: Array<{ source: string; destination: string }>;
      crons?: Array<{ path: string; schedule: string }>;
    };

    assert.ok(Array.isArray(vercelConfig.rewrites) && vercelConfig.rewrites.length >= 2);
    assert.equal(vercelConfig.rewrites[0].source, '/api/(.*)');
    assert.equal(vercelConfig.rewrites[0].destination, '/api/index');
    assert.equal(vercelConfig.rewrites[1].destination, '/index.html');
    assert.deepEqual(vercelConfig.crons, [
      { path: '/api/transak/reconcile', schedule: '0 3 * * *' },
    ]);
  });

  it('3. Todos os contratos HTTP consolidados respondem na entrada única sem 404 indevido', async () => {
    const protectedEndpoints: Array<{ method: string; path: string }> = [
      { method: 'POST', path: '/api/ai/support' },
      { method: 'POST', path: '/api/ai/admin-copilot' },
      { method: 'POST', path: '/api/chat' },
      { method: 'POST', path: '/api/moonpay/create-url' },
      { method: 'POST', path: '/api/moonpay/sign-url' },
      { method: 'POST', path: '/api/notifications/send-admin-email' },
      { method: 'POST', path: '/api/transak/create-session' },
      { method: 'POST', path: '/api/transak/confirm-order' },
      { method: 'GET', path: '/api/transak/verify-order?orderId=ord_test_1' },
      { method: 'POST', path: '/api/transak/register-webhook' },
      { method: 'GET', path: '/api/transak/reconcile' },
      { method: 'GET', path: '/api/admin/rbac/me' },
      { method: 'GET', path: '/api/custody/bitgo/status' },
      { method: 'GET', path: '/api/custody/solana/status' },
      { method: 'GET', path: '/api/finance/services/status' },
      { method: 'POST', path: '/api/p2p/orders' },
    ];

    for (const ep of protectedEndpoints) {
      const res = await fetch(`${baseUrl}${ep.path}`, {
        method: ep.method,
        headers: { 'Content-Type': 'application/json' },
        ...(ep.method === 'POST' ? { body: JSON.stringify({}) } : {}),
      });
      assert.notEqual(res.status, 404, `${ep.method} ${ep.path} devolveu 404 inesperado`);
      assert.equal(res.status, 401, `${ep.method} ${ep.path} deve exigir autenticação Firebase`);
    }

    const publicCustodyRes = await fetch(`${baseUrl}/api/custody/status`);
    assert.equal(publicCustodyRes.status, 200);

    const publicP2pRes = await fetch(`${baseUrl}/api/p2p/offers`);
    assert.equal(publicP2pRes.status, 200);

    const notFoundRes = await fetch(`${baseUrl}/api/rota-inexistente-moneypay`);
    assert.equal(notFoundRes.status, 404);
  });

  it('4. Webhooks Transak e MoonPay preservam validação rawBody e rejeitam pedidos inválidos na entrada única', async () => {
    const transakRes = await fetch(`${baseUrl}/api/webhooks/transak`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: 'invalid-jwt-payload' }),
    });
    assert.notEqual(transakRes.status, 404);
    assert.ok([400, 401, 500, 502].includes(transakRes.status));

    const moonpayRes = await fetch(`${baseUrl}/api/webhooks/moonpay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'moonpay-signature-v2': 't=1700000000,s=deadbeef',
      },
      body: JSON.stringify({ type: 'transaction_updated', data: { id: 'mp_1', status: 'completed' } }),
    });
    assert.notEqual(moonpayRes.status, 404);
    assert.ok([401, 500].includes(moonpayRes.status));
  });
});
