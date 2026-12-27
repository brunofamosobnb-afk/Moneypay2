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
      { method: 'POST', path: '/api/moonpay/options' },
      { method: 'POST', path: '/api/moonpay/create-url' },
      { method: 'POST', path: '/api/moonpay/sign-url' },
      { method: 'POST', path: '/api/moonpay/confirm-order' },
      { method: 'GET', path: '/api/moonpay/reconcile' },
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

  it('5. Compilação pura Node ESM (Vercel runtime) arranca sem ERR_MODULE_NOT_FOUND sob VERCEL=1', async () => {
    const { execFile } = await import('node:child_process');
    const { promisify } = await import('node:util');
    const esbuild = await import('esbuild');
    const execFileAsync = promisify(execFile);

    const root = process.cwd();
    const tmpDir = fs.mkdtempSync(path.join(root, '.tmp-vercel-esm-'));
    try {
      const targetFiles = [
        'api/index.ts',
        'server.ts',
        ...fs.readdirSync(path.join(root, 'api/_lib')).map((f) => `api/_lib/${f}`),
        ...fs.readdirSync(path.join(root, 'server/custody')).map((f) => `server/custody/${f}`),
        ...fs.readdirSync(path.join(root, 'server/finance')).map((f) => `server/finance/${f}`),
        ...fs.readdirSync(path.join(root, 'server/ai')).map((f) => `server/ai/${f}`),
      ].filter((f) => f.endsWith('.ts') && !f.endsWith('.d.ts'));

      await esbuild.build({
        entryPoints: targetFiles.map((f) => path.join(root, f)),
        outdir: tmpDir,
        outbase: root,
        format: 'esm',
        platform: 'node',
        target: 'node20',
        bundle: false,
      });
      fs.copyFileSync(path.join(root, 'package.json'), path.join(tmpDir, 'package.json'));
      fs.copyFileSync(
        path.join(root, 'firebase-applet-config.json'),
        path.join(tmpDir, 'firebase-applet-config.json'),
      );
      fs.symlinkSync(path.join(root, 'node_modules'), path.join(tmpDir, 'node_modules'));

      const probeScript = `
        import http from 'node:http';
        const mod = await import('./api/index.js');
        const srv = http.createServer(mod.default);
        await new Promise((r) => srv.listen(0, '127.0.0.1', r));
        const port = srv.address().port;
        const r1 = await fetch('http://127.0.0.1:' + port + '/api/custody/status');
        const r2 = await fetch('http://127.0.0.1:' + port + '/api/transak/create-session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        });
        srv.close();
        if (r1.status !== 200 || r2.status !== 401) {
          throw new Error('Unexpected status: ' + r1.status + ' / ' + r2.status);
        }
        console.log('ESM_BOOT_OK');
      `;
      const { stdout } = await execFileAsync(
        process.execPath,
        ['--input-type=module', '-e', probeScript],
        {
          cwd: tmpDir,
          env: { ...process.env, VERCEL: '1', VERCEL_ENV: 'production' },
        },
      );
      assert.match(stdout, /ESM_BOOT_OK/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('6. POST /api/transak/create-session gera sessão STAGING Polygon/Card/ApplePay sem expor segredos e trata Cloudflare/credenciais com segurança', async () => {
    const crypto = await import('node:crypto');
    const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const publicPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
    const kid = 'test-firebase-kid-1';

    const b64u = (obj: unknown) =>
      Buffer.from(JSON.stringify(obj), 'utf8')
        .toString('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/g, '');
    const now = Math.floor(Date.now() / 1000);
    const headerB64 = b64u({ alg: 'RS256', typ: 'JWT', kid });
    const payloadB64 = b64u({
      aud: 'brunofamoso-cd74b',
      iss: 'https://securetoken.google.com/brunofamoso-cd74b',
      sub: 'user_staging_test_1',
      exp: now + 3600,
      iat: now - 10,
      email: 'cliente@usemoneypay.site',
      email_verified: true,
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
    const idToken = `${headerB64}.${payloadB64}.${sigB64}`;

    const origFetch = globalThis.fetch;
    const envBackup = {
      VITE_TRANSAK_ENV: process.env.VITE_TRANSAK_ENV,
      VITE_TRANSAK_API_KEY: process.env.VITE_TRANSAK_API_KEY,
      TRANSAK_API_SECRET: process.env.TRANSAK_API_SECRET,
      TRANSAK_ALLOWED_WALLET_POLYGON: process.env.TRANSAK_ALLOWED_WALLET_POLYGON,
      TRANSAK_PROXY_URL: process.env.TRANSAK_PROXY_URL,
    };

    const capturedSessionPayloads: Array<{ url: string; headers: Record<string, string>; body: any }> = [];
    let simulateCfBlock = false;

    process.env.VITE_TRANSAK_ENV = 'STAGING';
    process.env.VITE_TRANSAK_API_KEY = 'pub_stg_test_key_123';
    process.env.TRANSAK_API_SECRET = 'sec_stg_private_secret_do_not_expose';
    process.env.TRANSAK_ALLOWED_WALLET_POLYGON = '0x1111111111111111111111111111111111111111';
    delete process.env.TRANSAK_PROXY_URL;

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
      if (url.includes('firestore.googleapis.com')) {
        return new Response(JSON.stringify({ error: { code: 404, message: 'not found' } }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === 'https://api-stg.transak.com/partners/api/v2/refresh-token') {
        if (simulateCfBlock) {
          return new Response('<!DOCTYPE html><title>Attention Required! | Cloudflare</title>', {
            status: 403,
            headers: { 'Content-Type': 'text/html' },
          });
        }
        return new Response(JSON.stringify({ data: { accessToken: 'transak_stg_access_token_xyz' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === 'https://api-gateway-stg.transak.com/api/v2/auth/session') {
        const hdrs = Object.fromEntries(new Headers(init?.headers).entries());
        const parsedBody = init?.body ? JSON.parse(String(init.body)) : {};
        capturedSessionPayloads.push({ url, headers: hdrs, body: parsedBody });
        return new Response(
          JSON.stringify({
            data: {
              sessionId: 'sess_stg_001',
              widgetUrl: 'https://global-stg.transak.com/?apiKey=pub_stg_test_key_123&sessionId=sess_stg_001',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      throw new Error(`Unexpected external fetch URL in test: ${url}`);
    }) as typeof fetch;

    try {
      // 6a. Sucesso STAGING Credit/Debit Card em Polygon
      const okRes = await origFetch(`${baseUrl}/api/transak/create-session`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
          'x-forwarded-host': 'usemoneypay.site',
        },
        body: JSON.stringify({
          uid: 'user_staging_test_1',
          email: 'cliente@usemoneypay.site',
          fiatCurrency: 'USD',
          fiatAmount: 50,
          cryptoCurrencyCode: 'USDT',
          network: 'polygon',
          preferredPaymentMethod: 'credit_debit_card',
        }),
      });
      const okText = await okRes.text();
      assert.equal(okRes.status, 200, okText);
      assert.equal(okText.includes('sec_stg_private_secret_do_not_expose'), false);
      assert.equal(okText.includes('transak_stg_access_token_xyz'), false);

      const okJson = JSON.parse(okText) as Record<string, any>;
      assert.ok(String(okJson.requestId || '').startsWith('req_'));
      assert.match(okJson.widgetUrl, /^https:\/\/global-stg\.transak\.com\//);
      assert.equal(okJson.network, 'polygon');
      assert.equal(okJson.walletAddress, '0x1111111111111111111111111111111111111111');
      assert.equal(okJson.defaultPaymentMethod, 'credit_debit_card');
      assert.equal(okJson.referrerDomain, 'usemoneypay.site');

      assert.equal(capturedSessionPayloads.length, 1);
      assert.equal(capturedSessionPayloads[0].body.widgetParams.productsAvailed, 'BUY');
      assert.equal(capturedSessionPayloads[0].body.widgetParams.disableWalletAddressForm, true);
      assert.equal(capturedSessionPayloads[0].body.widgetParams.network, 'polygon');

      // 6b. Sucesso STAGING Apple Pay preservando flexibilidade de método
      const appleRes = await origFetch(`${baseUrl}/api/transak/create-session`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
          'x-forwarded-host': 'usemoneypay.site',
        },
        body: JSON.stringify({
          uid: 'user_staging_test_1',
          fiatCurrency: 'USD',
          fiatAmount: 50,
          cryptoCurrencyCode: 'USDC',
          network: 'polygon',
          preferredPaymentMethod: 'apple_pay',
        }),
      });
      assert.equal(appleRes.status, 200);
      const appleJson = (await appleRes.json()) as Record<string, any>;
      assert.equal(appleJson.defaultPaymentMethod, 'apple_pay');
      assert.equal(appleJson.cryptoCurrencyCode, 'USDC');

      // 6c. Cloudflare HTML 403 -> devolve HTTP 502 JSON sanitizado (nunca 500 crash)
      simulateCfBlock = true;
      const cfRes = await origFetch(`${baseUrl}/api/transak/create-session`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          uid: 'user_staging_test_1',
          fiatCurrency: 'USD',
          fiatAmount: 50,
          cryptoCurrencyCode: 'USDT',
          network: 'polygon',
        }),
      });
      assert.equal(cfRes.status, 502);
      const cfJson = (await cfRes.json()) as Record<string, any>;
      assert.ok(String(cfJson.requestId || '').startsWith('req_'));
      assert.match(String(cfJson.error || ''), /Cloudflare/i);
      simulateCfBlock = false;

      // 6d. Credenciais ausentes -> HTTP 500 JSON sanitizado com requestId
      delete process.env.TRANSAK_API_SECRET;
      const missingCredRes = await origFetch(`${baseUrl}/api/transak/create-session`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          uid: 'user_staging_test_1',
          fiatCurrency: 'USD',
          fiatAmount: 50,
          cryptoCurrencyCode: 'USDT',
          network: 'polygon',
        }),
      });
      assert.equal(missingCredRes.status, 500);
      const missingCredJson = (await missingCredRes.json()) as Record<string, any>;
      assert.ok(String(missingCredJson.requestId || '').startsWith('req_'));
      assert.match(String(missingCredJson.error || ''), /Credenciais Transak/i);
    } finally {
      globalThis.fetch = origFetch;
      for (const [k, v] of Object.entries(envBackup)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });
});
