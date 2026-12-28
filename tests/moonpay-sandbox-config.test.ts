import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  EVM_ADDRESS_RE,
  SOLANA_ADDRESS_RE,
  buildMoonPayAdminDiagnostics,
  createMoonPayApiClient,
  normalizeMoonPayOrder,
  reconcileMoonPayOrders,
  settleMoonPayOrder,
  type MoonPayDbAdapter,
  type MoonPayDbDocRef,
  type MoonPayDbQuery,
} from '../api/_lib/moonpayCore.js';
import { findCustodyPair } from '../server/custody/index.js';

const TEST_PROJECT_ID = 'waking-veld-qm2sj';
const TEST_ETH_WALLET = '0xAbCdEf0123456789aBcDeF0123456789AbCdEf01';
const TEST_SOL_WALLET = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';
const TEST_POLY_WALLET = '0x1111111111111111111111111111111111111111';

const LIVE_MATCHED_CURRENCIES = [
  { code: 'usdt_polygon', type: 'crypto', name: 'Tether', isSuspended: false, supportsLiveMode: true, supportsTestMode: false, minBuyAmount: 5.01, maxBuyAmount: 30000 },
  { code: 'usdt_bsc', type: 'crypto', name: 'Tether', isSuspended: false, supportsLiveMode: true, supportsTestMode: false, minBuyAmount: 5.01, maxBuyAmount: 30000 },
  { code: 'usdt_trx', type: 'crypto', name: 'Tether', isSuspended: false, supportsLiveMode: true, supportsTestMode: false, minBuyAmount: 5.01, maxBuyAmount: 30000 },
  { code: 'usdt', type: 'crypto', name: 'Tether', isSuspended: false, supportsLiveMode: true, supportsTestMode: false, minBuyAmount: 5.01, maxBuyAmount: 30000 },
  { code: 'usdt_sol', type: 'crypto', name: 'Tether', isSuspended: false, supportsLiveMode: true, supportsTestMode: false, minBuyAmount: 5.01, maxBuyAmount: undefined },
  { code: 'usdc_polygon', type: 'crypto', name: 'USD Coin', isSuspended: false, supportsLiveMode: true, supportsTestMode: false, minBuyAmount: 5.01, maxBuyAmount: 30000 },
  { code: 'usdc', type: 'crypto', name: 'USD Coin', isSuspended: false, supportsLiveMode: true, supportsTestMode: true, minBuyAmount: 5.01, maxBuyAmount: 30000 },
  { code: 'usdc_sol', type: 'crypto', name: 'USD Coin', isSuspended: false, supportsLiveMode: true, supportsTestMode: true, minBuyAmount: 5.01, maxBuyAmount: 30000 },
];

const SHARED_RSA = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const SHARED_PUBLIC_PEM = SHARED_RSA.publicKey.export({ type: 'spki', format: 'pem' }).toString();
const SHARED_KID = 'moonpay-test-shared-kid-01';

function createTestIdToken(uid: string, email: string, extraClaims?: Record<string, unknown>) {
  const b64u = (obj: unknown) =>
    Buffer.from(JSON.stringify(obj), 'utf8')
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
  const now = Math.floor(Date.now() / 1000);
  const headerB64 = b64u({ alg: 'RS256', typ: 'JWT', kid: SHARED_KID });
  const payloadB64 = b64u({
    aud: TEST_PROJECT_ID,
    iss: `https://securetoken.google.com/${TEST_PROJECT_ID}`,
    sub: uid,
    exp: now + 3600,
    iat: now - 10,
    email,
    email_verified: true,
    ...(extraClaims || {}),
  });
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${headerB64}.${payloadB64}`);
  signer.end();
  const sigB64 = signer
    .sign(SHARED_RSA.privateKey)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
  return { idToken: `${headerB64}.${payloadB64}.${sigB64}`, kid: SHARED_KID, publicPem: SHARED_PUBLIC_PEM };
}

const INCREMENT_SYM = Symbol('increment');
const SERVER_TS_SYM = Symbol('serverTimestamp');

function deepMerge(target: Record<string, any> | undefined, patch: Record<string, any>, merge: boolean): Record<string, any> {
  const base: Record<string, any> = merge && target ? structuredClone(target) : {};
  for (const [k, v] of Object.entries(patch)) {
    if (typeof v === 'object' && v !== null && INCREMENT_SYM in v) {
      const prev = typeof base[k] === 'number' ? base[k] : 0;
      base[k] = Number((prev + (v as any)[INCREMENT_SYM]).toFixed(8));
    } else if (v && typeof v === 'object' && SERVER_TS_SYM in v) {
      base[k] = new Date().toISOString();
    } else if (v && typeof v === 'object' && !Array.isArray(v) && !(v as any).__tsMillis) {
      base[k] = deepMerge(base[k] && typeof base[k] === 'object' ? base[k] : undefined, v, merge);
    } else {
      base[k] = structuredClone(v);
    }
  }
  return base;
}

function makeInMemoryDb() {
  const store = new Map<string, Record<string, any>>();
  let autoId = 0;
  let txChain: Promise<unknown> = Promise.resolve();
  const key = (c: string, id: string) => `${c}/${id}`;

  const makeRef = (c: string, id: string): MoonPayDbDocRef & { __path: string } => ({
    __path: key(c, id),
    async get() {
      const v = store.get(key(c, id));
      return { exists: v !== undefined, data: () => (v ? structuredClone(v) : undefined) };
    },
  });

  const makeQuery = (c: string, filter?: { f: string; v: unknown }, lim?: number): MoonPayDbQuery => ({
    limit(n: number) {
      return makeQuery(c, filter, typeof lim === 'number' ? Math.min(lim, n) : n);
    },
    async get() {
      const prefix = `${c}/`;
      let rows = Array.from(store.entries())
        .filter(([k]) => k.startsWith(prefix))
        .map(([k, data]) => ({ id: k.slice(prefix.length), data: structuredClone(data) }));
      if (filter) rows = rows.filter((r) => r.data[filter.f] === filter.v);
      if (typeof lim === 'number') rows = rows.slice(0, lim);
      return { docs: rows.map((r) => ({ id: r.id, data: () => r.data })) };
    },
  });

  const adapter: MoonPayDbAdapter = {
    collection(name: string) {
      return {
        doc(id?: string) {
          return makeRef(name, id || `auto_${++autoId}`);
        },
        where(f: string, _op: string, v: unknown) {
          return makeQuery(name, { f, v });
        },
        limit(n: number) {
          return makeQuery(name, undefined, n);
        },
        async get() {
          return makeQuery(name).get();
        },
      };
    },
    async runTransaction<T>(fn: (tx: any) => Promise<T>): Promise<T> {
      const run = async (): Promise<T> => {
        const writes: Array<() => void> = [];
        const tx = {
          async get(ref: MoonPayDbDocRef) {
            return ref.get();
          },
          set(ref: MoonPayDbDocRef & { __path?: string }, data: Record<string, any>, options?: { merge?: boolean }) {
            const p = ref.__path!;
            writes.push(() => {
              store.set(p, deepMerge(store.get(p), data, Boolean(options?.merge)));
            });
          },
        };
        const out = await fn(tx);
        for (const w of writes) w();
        return out;
      };
      const next = txChain.then(run, run);
      txChain = next.catch(() => undefined);
      return next;
    },
  };

  return {
    adapter,
    fieldValue: {
      increment: (n: number) => ({ [INCREMENT_SYM]: n }),
      serverTimestamp: () => ({ [SERVER_TS_SYM]: true }),
    },
    timestampFromMillis: (ms: number) => ({ __tsMillis: ms }),
    seed: (c: string, id: string, data: Record<string, any>) => store.set(key(c, id), structuredClone(data)),
    get: (c: string, id: string) => {
      const v = store.get(key(c, id));
      return v ? structuredClone(v) : undefined;
    },
    list: (c: string) =>
      Array.from(store.entries())
        .filter(([k]) => k.startsWith(`${c}/`))
        .map(([k, data]) => ({ id: k.slice(c.length + 1), data: structuredClone(data) })),
  };
}

describe('MoonPay Sandbox Configuration, Custody Compatibility & HTTP E2E Suite', () => {
  let server: http.Server;
  let baseUrl = '';

  before(async () => {
    process.env.DISABLE_AUTO_LISTEN = 'true';
    const { default: expressApp } = await import('../server.js');
    server = http.createServer(expressApp);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    server.unref();
  });

  it('1. Compatibilidade da matriz de custódia interna para USDC ERC20 e USDC SPL', () => {
    const erc20Pair = findCustodyPair('USDC', 'ERC20');
    assert.ok(erc20Pair);
    assert.equal(erc20Pair.bitgoCoinSandbox, 'hteth:tusdc');
    assert.equal(erc20Pair.bitgoCoinProd, 'erc20:usdc');
    assert.equal(new RegExp(erc20Pair.addressRegex).test(TEST_ETH_WALLET), true);
    assert.equal(EVM_ADDRESS_RE.test(TEST_ETH_WALLET), true);
    assert.equal(new RegExp(erc20Pair.addressRegex).test(TEST_SOL_WALLET), false);

    const splPair = findCustodyPair('USDC', 'SPL');
    assert.ok(splPair);
    assert.equal(splPair.bitgoCoinSandbox, 'tsol:usdc');
    assert.equal(splPair.bitgoCoinProd, 'sol:usdc');
    assert.equal(new RegExp(splPair.addressRegex).test(TEST_SOL_WALLET), true);
    assert.equal(SOLANA_ADDRESS_RE.test(TEST_SOL_WALLET), true);
    assert.equal(new RegExp(splPair.addressRegex).test(TEST_ETH_WALLET), false);
  });

  it('2. Endpoints HTTP MoonPay falham fechados sem autenticação ou assinatura válida', async () => {
    const routes = [
      '/api/moonpay/options',
      '/api/moonpay/create-url',
      '/api/moonpay/sign-url',
      '/api/moonpay/confirm-order',
    ];
    for (const r of routes) {
      const resp = await fetch(`${baseUrl}${r}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      assert.equal(resp.status, 401, `${r} deve devolver 401 sem autenticação`);
    }

    const origWebhookKey = process.env.MOONPAY_WEBHOOK_KEY;
    try {
      delete process.env.MOONPAY_WEBHOOK_KEY;
      const missingKeyResp = await fetch(`${baseUrl}/api/webhooks/moonpay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Moonpay-Signature-V2': 't=1,s=abc' },
        body: JSON.stringify({ type: 'transaction_updated', data: { id: 'mp_1' } }),
      });
      assert.equal(missingKeyResp.status, 500);

      process.env.MOONPAY_WEBHOOK_KEY = 'wk_test_sandbox_verify_key';
      const badSigResp = await fetch(`${baseUrl}/api/webhooks/moonpay`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Moonpay-Signature-V2': `t=${Math.floor(Date.now() / 1000)},s=deadbeef`,
        },
        body: JSON.stringify({ type: 'transaction_updated', data: { id: 'mp_1' } }),
      });
      assert.equal(badSigResp.status, 401);

      const oldTs = Math.floor(Date.now() / 1000) - 600;
      const raw = JSON.stringify({ type: 'transaction_updated', data: { id: 'mp_1' } });
      const oldSig = crypto
        .createHmac('sha256', process.env.MOONPAY_WEBHOOK_KEY)
        .update(`${oldTs}.${raw}`, 'utf8')
        .digest('hex');
      const replayResp = await fetch(`${baseUrl}/api/webhooks/moonpay`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Moonpay-Signature-V2': `t=${oldTs},s=${oldSig}`,
        },
        body: raw,
      });
      assert.equal(replayResp.status, 401);
    } finally {
      if (origWebhookKey === undefined) delete process.env.MOONPAY_WEBHOOK_KEY;
      else process.env.MOONPAY_WEBHOOK_KEY = origWebhookKey;
    }
  });

  it('3. HTTP E2E /api/moonpay/options e /api/moonpay/create-url para USDC ERC20 e USDC SPL em SANDBOX (sem expor segredos)', async () => {
    const { idToken, kid, publicPem } = createTestIdToken('uid_sandbox_user_1', 'sandbox@usemoneypay.site');
    const origFetch = globalThis.fetch;
    const secretVal = 'sk_test_never_leak_to_client_999';
    const envKeys = [
      'VITE_MOONPAY_ENV',
      'VITE_MOONPAY_API_KEY',
      'MOONPAY_SECRET_KEY',
      'MOONPAY_WALLET_USDC_ETH',
      'MOONPAY_WALLET_USDC_SOL',
      'MOONPAY_WALLET_USDT_POLYGON',
    ] as const;
    const envBackup: Record<string, string | undefined> = {};
    for (const k of envKeys) envBackup[k] = process.env[k];

    let currenciesStatus = 200;

    process.env.VITE_MOONPAY_ENV = 'SANDBOX';
    process.env.VITE_MOONPAY_API_KEY = 'pk_test_sandbox_pub_001';
    process.env.MOONPAY_SECRET_KEY = secretVal;
    process.env.MOONPAY_WALLET_USDC_ETH = TEST_ETH_WALLET;
    process.env.MOONPAY_WALLET_USDC_SOL = TEST_SOL_WALLET;
    process.env.MOONPAY_WALLET_USDT_POLYGON = TEST_POLY_WALLET;

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.startsWith(baseUrl)) return origFetch(input, init);
      if (url.includes('securetoken@system.gserviceaccount.com')) {
        return new Response(JSON.stringify({ [kid]: publicPem }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'cache-control': 'max-age=60' },
        });
      }
      if (url.includes('firestore.googleapis.com')) {
        return new Response(JSON.stringify({ error: { code: 404, message: 'not found' } }), { status: 404 });
      }
      if (url.startsWith('https://api.moonpay.com/v3/currencies?')) {
        if (currenciesStatus !== 200) {
          return new Response(JSON.stringify({ message: 'Service Unavailable' }), {
            status: currenciesStatus,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify(LIVE_MATCHED_CURRENCIES), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.startsWith('https://api.moonpay.com/v3/currencies/') && url.includes('/buy_quote?')) {
        const match = url.match(/\/currencies\/([^/]+)\/buy_quote/);
        return new Response(
          JSON.stringify({
            baseCurrencyCode: 'eur',
            baseCurrencyAmount: 50,
            currencyCode: match?.[1] || 'usdc',
            quoteCurrencyAmount: 52.1,
            quoteCurrencyPrice: 0.96,
            feeAmount: 1.99,
            extraFeeAmount: 0.5,
            networkFeeAmount: 0.15,
            totalAmount: 50,
            paymentMethod: 'credit_debit_card',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      throw new Error(`Unexpected external fetch URL: ${url}`);
    }) as typeof fetch;

    try {
      // 3a. Options for USDT in SANDBOX -> unavailable, zero auto-substitution
      const usdtOptRes = await fetch(`${baseUrl}/api/moonpay/options`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ fiatCurrency: 'EUR', fiatAmount: 50, asset: 'USDT', network: 'polygon' }),
      });
      const usdtOpt = await usdtOptRes.json();
      assert.equal(usdtOptRes.status, 200);
      assert.equal(usdtOpt.liveAvailable, false);
      assert.equal(usdtOpt.selectedNetwork, null);
      assert.equal(usdtOpt.supportedNetworks.length, 0);
      assert.equal(
        usdtOpt.unavailableNetworks.find((n: any) => n.network === 'polygon')?.reasonCode,
        'sandbox_unsupported',
      );
      assert.equal(JSON.stringify(usdtOpt).includes(secretVal), false);

      // 3b. Options for USDC in SANDBOX -> ONLY ethereum (usdc) & solana (usdc_sol)
      const usdcOptRes = await fetch(`${baseUrl}/api/moonpay/options`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ fiatCurrency: 'EUR', fiatAmount: 50, asset: 'USDC' }),
      });
      const usdcOpt = await usdcOptRes.json();
      assert.equal(usdcOptRes.status, 200);
      assert.equal(usdcOpt.liveAvailable, true);
      assert.deepEqual(
        usdcOpt.supportedNetworks.map((n: any) => `${n.network}:${n.currencyCode}`),
        ['ethereum:usdc', 'solana:usdc_sol'],
      );
      assert.equal(usdcOpt.quote?.quoteCurrencyAmount, 52.1);

      // 3c. create-url for USDC ERC20 (usdc) -> valid signed Sandbox URL
      const ethUrlRes = await fetch(`${baseUrl}/api/moonpay/create-url`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ fiatCurrency: 'EUR', fiatAmount: 50, asset: 'USDC', network: 'ethereum' }),
      });
      const ethPayload = await ethUrlRes.json();
      assert.equal(ethUrlRes.status, 200);
      assert.equal(ethPayload.currencyCode, 'usdc');
      assert.equal(ethPayload.networkCode, 'ERC20');
      assert.equal(ethPayload.walletAddress, TEST_ETH_WALLET);
      assert.equal(JSON.stringify(ethPayload).includes(secretVal), false);
      const ethParsed = new URL(ethPayload.url);
      assert.equal(ethParsed.origin, 'https://buy-sandbox.moonpay.com');
      assert.equal(ethParsed.searchParams.get('walletAddress'), TEST_ETH_WALLET);
      assert.equal(ethParsed.searchParams.get('showWalletAddressForm'), 'false');
      assert.equal(ethParsed.searchParams.get('externalCustomerId'), 'uid_sandbox_user_1');
      const ethUnsignedSearch = ethPayload.url.split('?')[1].split('&signature=')[0];
      const ethExpectedSig = crypto.createHmac('sha256', secretVal).update(`?${ethUnsignedSearch}`, 'utf8').digest('base64');
      assert.equal(ethParsed.searchParams.get('signature'), ethExpectedSig);

      // 3d. create-url for USDC SPL (usdc_sol) -> valid signed Sandbox URL bound to Base58 wallet
      const solUrlRes = await fetch(`${baseUrl}/api/moonpay/create-url`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ fiatCurrency: 'EUR', fiatAmount: 50, asset: 'USDC', network: 'solana' }),
      });
      const solPayload = await solUrlRes.json();
      assert.equal(solUrlRes.status, 200);
      assert.equal(solPayload.currencyCode, 'usdc_sol');
      assert.equal(solPayload.networkCode, 'SPL');
      assert.equal(solPayload.walletAddress, TEST_SOL_WALLET);
      const solParsed = new URL(solPayload.url);
      assert.equal(solParsed.origin, 'https://buy-sandbox.moonpay.com');
      assert.equal(solParsed.searchParams.get('walletAddress'), TEST_SOL_WALLET);
      assert.equal(solParsed.searchParams.get('showWalletAddressForm'), 'false');
      assert.ok(solParsed.searchParams.get('signature'));

      // 3e. create-url for USDT Polygon in SANDBOX -> HTTP 409 SANDBOX_UNSUPPORTED_ASSET (no substitution)
      const polyRes = await fetch(`${baseUrl}/api/moonpay/create-url`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ fiatCurrency: 'EUR', fiatAmount: 50, asset: 'USDT', network: 'polygon' }),
      });
      const polyPayload = await polyRes.json();
      assert.equal(polyRes.status, 409);
      assert.equal(polyPayload.code, 'SANDBOX_UNSUPPORTED_ASSET');

      // 3f. Missing ERC20 wallet -> HTTP 409 WALLET_NOT_CONFIGURED
      delete process.env.MOONPAY_WALLET_USDC_ETH;
      const missingWalletRes = await fetch(`${baseUrl}/api/moonpay/create-url`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ fiatCurrency: 'EUR', fiatAmount: 50, asset: 'USDC', network: 'ethereum' }),
      });
      const missingWalletPayload = await missingWalletRes.json();
      assert.equal(missingWalletRes.status, 409);
      assert.equal(missingWalletPayload.code, 'WALLET_NOT_CONFIGURED');

      // 3g. Provider /v3/currencies outage -> HTTP 502 fail-closed
      process.env.MOONPAY_WALLET_USDC_ETH = TEST_ETH_WALLET;
      currenciesStatus = 503;
      const outageRes = await fetch(`${baseUrl}/api/moonpay/create-url`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ fiatCurrency: 'EUR', fiatAmount: 50, asset: 'USDC', network: 'ethereum' }),
      });
      const outagePayload = await outageRes.json();
      assert.equal(outageRes.status, 502);
      assert.equal(outagePayload.code, 'PROVIDER_CURRENCIES_UNAVAILABLE');
    } finally {
      globalThis.fetch = origFetch;
      for (const k of envKeys) {
        if (envBackup[k] === undefined) delete process.env[k];
        else process.env[k] = envBackup[k];
      }
    }
  });

  it('4. Ciclo Sandbox USDC ERC20 e USDC SPL: exige prova on-chain e previne crédito duplicado', async () => {
    const db = makeInMemoryDb();
    db.seed('users', 'uid_bob', { uid: 'uid_bob', email: 'bob@usemoneypay.site', balanceUsdc: 0, balanceUsdt: 0 });
    db.seed('platformSettings', 'fees', { cardQuarantineEnabled: false });

    const env = {
      MOONPAY_WALLET_USDC_ETH: TEST_ETH_WALLET,
      MOONPAY_WALLET_USDC_SOL: TEST_SOL_WALLET,
    };
    const ctx = {
      db: db.adapter,
      fieldValue: db.fieldValue,
      timestampFromMillis: db.timestampFromMillis,
      isProduction: false,
    };

    // Completed without cryptoTransactionId -> blocked without credit
    const noOnchain = await settleMoonPayOrder(ctx, {
      env,
      source: 'webhook',
      order: normalizeMoonPayOrder({
        id: 'mp_eth_notx',
        externalCustomerId: 'uid_bob',
        status: 'completed',
        currencyCode: 'usdc',
        baseCurrencyCode: 'eur',
        baseCurrencyAmount: 50,
        quoteCurrencyAmount: 52,
        walletAddress: TEST_ETH_WALLET,
        cryptoTransactionId: '',
      }),
    });
    assert.equal(noOnchain.ok, false);
    assert.equal(noOnchain.validationErrorCode, 'ASSET_DELIVERY_NOT_CONFIRMED');
    assert.equal(db.get('users', 'uid_bob')?.balanceUsdc, 0);

    // Concurrent webhook + confirm_order for USDC ERC20 -> credits exactly once
    const ethCompleted = normalizeMoonPayOrder({
      id: 'mp_eth_ok_1',
      externalCustomerId: 'uid_bob',
      status: 'completed',
      currencyCode: 'usdc',
      baseCurrencyCode: 'eur',
      baseCurrencyAmount: 50,
      quoteCurrencyAmount: 52,
      walletAddress: TEST_ETH_WALLET.toLowerCase(),
      cryptoTransactionId: '0x11223344556677889900aabbccddeeff11223344556677889900aabbccddeeff',
    });
    const ethRace = await Promise.all([
      settleMoonPayOrder(ctx, { env, source: 'webhook', order: ethCompleted }),
      settleMoonPayOrder(ctx, { env, source: 'confirm_order', requireOwnerUid: 'uid_bob', order: ethCompleted }),
    ]);
    assert.equal(ethRace.filter((r) => r.credited && !r.alreadyProcessed).length, 1);
    assert.equal(db.get('users', 'uid_bob')?.balanceUsdc, 52);

    // USDC SPL with mismatched wallet -> rejected, zero credit
    const solMismatch = await settleMoonPayOrder(ctx, {
      env,
      source: 'webhook',
      order: normalizeMoonPayOrder({
        id: 'mp_sol_wrong',
        externalCustomerId: 'uid_bob',
        status: 'completed',
        currencyCode: 'usdc_sol',
        baseCurrencyCode: 'eur',
        baseCurrencyAmount: 25,
        quoteCurrencyAmount: 26,
        walletAddress: 'So11111111111111111111111111111111111111112',
        cryptoTransactionId: '5j7s6NiJS3JAkvgkoc18WVAsiSaci2pxB2A6ueCJP4tprA2TFg9wSyTLeYouxPBJEMzJinENTkpA52YStRW5Dia7',
      }),
    });
    assert.equal(solMismatch.ok, false);
    assert.equal(solMismatch.validationErrorCode, 'DESTINATION_WALLET_MISMATCH');
    assert.equal(db.get('users', 'uid_bob')?.balanceUsdc, 52);

    // USDC SPL valid -> credits exactly once (52 + 26 = 78)
    const solValid = normalizeMoonPayOrder({
      id: 'mp_sol_ok_1',
      externalCustomerId: 'uid_bob',
      status: 'completed',
      currencyCode: 'usdc_sol',
      baseCurrencyCode: 'eur',
      baseCurrencyAmount: 25,
      quoteCurrencyAmount: 26,
      walletAddress: TEST_SOL_WALLET,
      cryptoTransactionId: '5j7s6NiJS3JAkvgkoc18WVAsiSaci2pxB2A6ueCJP4tprA2TFg9wSyTLeYouxPBJEMzJinENTkpA52YStRW5Dia7',
    });
    const solRace = await Promise.all([
      settleMoonPayOrder(ctx, { env, source: 'webhook', order: solValid }),
      settleMoonPayOrder(ctx, { env, source: 'webhook', order: solValid }),
    ]);
    assert.equal(solRace.filter((r) => r.credited && !r.alreadyProcessed).length, 1);
    assert.equal(db.get('users', 'uid_bob')?.balanceUsdc, 78);
    assert.equal(db.list('ledgerEntries').length, 2);
  });

  it('5. GET /api/moonpay/admin/diagnostics impõe RBAC estrito (401/403/200 Master Admin) sem expor segredos', async () => {
    const unauthRes = await fetch(`${baseUrl}/api/moonpay/admin/diagnostics`);
    assert.equal(unauthRes.status, 401);

    const customer = createTestIdToken('uid_customer_1', 'client@usemoneypay.site');
    const spoofed = createTestIdToken('uid_spoofed_admin', 'spoof@usemoneypay.site', {
      admin: true,
      superAdmin: true,
      role: 'super_admin',
    });
    const master = createTestIdToken('Vj5xUuL5HAftgPilEI4sDsJpOgg1', 'brunofamosobnb@gmail.com');

    const keysMap: Record<string, string> = {
      [customer.kid]: customer.publicPem,
      [spoofed.kid]: spoofed.publicPem,
      [master.kid]: master.publicPem,
    };

    const origFetch = globalThis.fetch;
    const secretKey = 'sk_test_top_secret_diag_777';
    const webhookKey = 'wk_test_top_secret_wh_888';
    const saJson = JSON.stringify({
      project_id: TEST_PROJECT_ID,
      client_email: 'firebase-adminsdk@example.iam.gserviceaccount.com',
      private_key: '-----BEGIN PRIVATE KEY-----\\nSECRET_KEY_MATERIAL\\n-----END PRIVATE KEY-----',
    });
    const envKeys = [
      'VITE_MOONPAY_ENV',
      'VITE_MOONPAY_API_KEY',
      'MOONPAY_SECRET_KEY',
      'MOONPAY_WEBHOOK_KEY',
      'MOONPAY_WALLET_USDC_ETH',
      'MOONPAY_WALLET_USDC_SOL',
      'FIREBASE_SERVICE_ACCOUNT_JSON',
    ] as const;
    const backup: Record<string, string | undefined> = {};
    for (const k of envKeys) backup[k] = process.env[k];

    process.env.VITE_MOONPAY_ENV = 'SANDBOX';
    process.env.VITE_MOONPAY_API_KEY = 'pk_test_diag_pub_001';
    process.env.MOONPAY_SECRET_KEY = secretKey;
    process.env.MOONPAY_WEBHOOK_KEY = webhookKey;
    process.env.MOONPAY_WALLET_USDC_ETH = TEST_ETH_WALLET;
    process.env.MOONPAY_WALLET_USDC_SOL = TEST_SOL_WALLET;
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = saJson;

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.startsWith(baseUrl)) return origFetch(input, init);
      if (url.includes('securetoken@system.gserviceaccount.com')) {
        return new Response(JSON.stringify(keysMap), {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'cache-control': 'max-age=60' },
        });
      }
      if (url.includes('firestore.googleapis.com')) {
        return new Response(JSON.stringify({ error: { code: 404, message: 'not found' } }), { status: 404 });
      }
      if (url.startsWith('https://api.moonpay.com/v3/currencies')) {
        return new Response(JSON.stringify(LIVE_MATCHED_CURRENCIES), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`Unexpected fetch URL in diag test: ${url}`);
    }) as typeof fetch;

    try {
      const customerRes = await fetch(`${baseUrl}/api/moonpay/admin/diagnostics`, {
        headers: { Authorization: `Bearer ${customer.idToken}` },
      });
      assert.equal(customerRes.status, 403);

      const spoofedRes = await fetch(`${baseUrl}/api/moonpay/admin/diagnostics`, {
        headers: { Authorization: `Bearer ${spoofed.idToken}` },
      });
      assert.equal(spoofedRes.status, 403);

      const masterRes = await fetch(`${baseUrl}/api/moonpay/admin/diagnostics`, {
        headers: { Authorization: `Bearer ${master.idToken}` },
      });
      assert.equal(masterRes.status, 200);
      const body = await masterRes.json();
      const raw = JSON.stringify(body);
      assert.equal(body.ok, true);
      assert.equal(body.environment, 'SANDBOX');
      assert.equal(body.operationalReady, true);
      assert.equal(body.realSandboxTestConfirmed, false);
      assert.equal(body.hmacSelfTest.urlSigningOk, true);
      assert.equal(body.hmacSelfTest.webhookSignatureOk, true);
      assert.equal(body.hmacSelfTest.webhookReplayRejectedOk, true);
      assert.equal(raw.includes(secretKey), false);
      assert.equal(raw.includes(webhookKey), false);
      assert.equal(raw.includes('SECRET_KEY_MATERIAL'), false);
    } finally {
      globalThis.fetch = origFetch;
      for (const k of envKeys) {
        if (backup[k] === undefined) delete process.env[k];
        else process.env[k] = backup[k];
      }
    }
  });

  it('6. buildMoonPayAdminDiagnostics distingue configuração incompleta, pronta para teste e alerta de produção', () => {
    const missing = buildMoonPayAdminDiagnostics({
      env: {},
      currenciesRes: { ok: true, status: 200, data: LIVE_MATCHED_CURRENCIES },
      appUrl: 'https://example.usemoneypay.site',
    });
    assert.equal(missing.operationalReady, false);
    assert.equal(missing.statusLabelPt, 'Configuração incompleta');
    assert.equal(missing.realSandboxTestConfirmed, false);
    assert.ok(missing.missingRequirements.length >= 4);
    assert.equal(missing.webhookInfo.suggestedUrl, 'https://example.usemoneypay.site/api/webhooks/moonpay');

    const prod = buildMoonPayAdminDiagnostics({
      env: {
        VITE_MOONPAY_ENV: 'PRODUCTION',
        VITE_MOONPAY_API_KEY: 'pk_live_sample_001',
        MOONPAY_SECRET_KEY: 'sk_live_sample_001',
        MOONPAY_WEBHOOK_KEY: 'wk_live_sample_001',
        MOONPAY_WALLET_USDC_ETH: TEST_ETH_WALLET,
        FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
          project_id: TEST_PROJECT_ID,
          client_email: 'a@b.iam.gserviceaccount.com',
          private_key: 'pem',
        }),
      },
      currenciesRes: { ok: true, status: 200, data: LIVE_MATCHED_CURRENCIES },
    });
    assert.equal(prod.productionBlockedWarning, true);
    assert.equal(prod.operationalReady, false);
    assert.equal(prod.statusLabelPt, 'Atenção: modo Produção ativo');
  });

  it('7. Falhas de rede e HTTP 500 não mascaram erros nem creditam saldos na reconciliação', async () => {
    const db = makeInMemoryDb();
    db.seed('users', 'uid_net', { uid: 'uid_net', balanceUsdc: 0 });
    db.seed('moonpayOrders', 'mp_pend_net', {
      orderId: 'mp_pend_net',
      ownerId: 'uid_net',
      status: 'pending',
      credited: false,
    });

    const netDownClient = createMoonPayApiClient({
      config: {
        environment: 'SANDBOX',
        isProduction: false,
        apiKey: 'pk_test_fail',
        secretKey: 'sk_test_fail',
        webhookKey: 'wk_test_fail',
        widgetBaseUrl: 'https://buy-sandbox.moonpay.com',
      },
      fetchImpl: async () => {
        throw new Error('ECONNRESET: socket hang up');
      },
    });
    const curErr = await netDownClient.fetchCurrencies();
    assert.equal(curErr.ok, false);
    assert.equal(curErr.status, 0);

    const serverErrClient = createMoonPayApiClient({
      config: {
        environment: 'SANDBOX',
        isProduction: false,
        apiKey: 'pk_test_fail',
        secretKey: 'sk_test_fail',
        webhookKey: 'wk_test_fail',
        widgetBaseUrl: 'https://buy-sandbox.moonpay.com',
      },
      fetchImpl: async () =>
        new Response(JSON.stringify({ message: 'Internal Server Error' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        }),
    });
    const quoteErr = await serverErrClient.fetchBuyQuote({
      currencyCode: 'usdc',
      baseCurrencyCode: 'EUR',
      baseCurrencyAmount: 50,
    });
    assert.equal(quoteErr.ok, false);
    assert.equal(quoteErr.status, 500);

    const recReport = await reconcileMoonPayOrders({
      db: db.adapter,
      fieldValue: db.fieldValue,
      timestampFromMillis: db.timestampFromMillis,
      isProduction: false,
      moonpayClient: netDownClient,
      autoSettle: true,
    });
    assert.equal(recReport.ok, false);
    assert.equal(recReport.autoSettledOrderIds.length, 0);
    assert.equal(db.get('users', 'uid_net')?.balanceUsdc, 0);
    assert.equal(db.list('ledgerEntries').length, 0);
  });

  it('8. Transições pending/waitingPayment não creditam e mesmo txid on-chain em outra orderId é bloqueado', async () => {
    const db = makeInMemoryDb();
    db.seed('users', 'uid_carol', { uid: 'uid_carol', balanceUsdc: 0 });
    db.seed('platformSettings', 'fees', { cardQuarantineEnabled: false });

    const env = {
      MOONPAY_WALLET_USDC_ETH: TEST_ETH_WALLET,
      MOONPAY_WALLET_USDC_SOL: TEST_SOL_WALLET,
    };
    const ctx = {
      db: db.adapter,
      fieldValue: db.fieldValue,
      timestampFromMillis: db.timestampFromMillis,
      isProduction: false,
    };

    for (const status of ['pending', 'waitingPayment', 'waitingAuthorization']) {
      const pendingRes = await settleMoonPayOrder(ctx, {
        env,
        source: 'webhook',
        order: normalizeMoonPayOrder({
          id: 'mp_lifecycle_1',
          externalCustomerId: 'uid_carol',
          status,
          currencyCode: 'usdc',
          baseCurrencyCode: 'eur',
          baseCurrencyAmount: 40,
          quoteCurrencyAmount: 41.5,
          walletAddress: TEST_ETH_WALLET,
        }),
      });
      assert.equal(pendingRes.credited, false);
      assert.equal(db.get('users', 'uid_carol')?.balanceUsdc, 0);
    }

    const sharedTxid = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const first = await settleMoonPayOrder(ctx, {
      env,
      source: 'webhook',
      order: normalizeMoonPayOrder({
        id: 'mp_lifecycle_1',
        externalCustomerId: 'uid_carol',
        status: 'completed',
        currencyCode: 'usdc',
        baseCurrencyCode: 'eur',
        baseCurrencyAmount: 40,
        quoteCurrencyAmount: 41.5,
        walletAddress: TEST_ETH_WALLET,
        cryptoTransactionId: sharedTxid,
      }),
    });
    assert.equal(first.ok, true);
    assert.equal(first.credited, true);
    assert.equal(db.get('users', 'uid_carol')?.balanceUsdc, 41.5);

    const dupTxid = await settleMoonPayOrder(ctx, {
      env,
      source: 'webhook',
      order: normalizeMoonPayOrder({
        id: 'mp_lifecycle_2_clone',
        externalCustomerId: 'uid_carol',
        status: 'completed',
        currencyCode: 'usdc',
        baseCurrencyCode: 'eur',
        baseCurrencyAmount: 40,
        quoteCurrencyAmount: 41.5,
        walletAddress: TEST_ETH_WALLET,
        cryptoTransactionId: sharedTxid.toUpperCase(),
      }),
    });
    assert.equal(dupTxid.ok, false);
    assert.equal(dupTxid.validationErrorCode, 'DUPLICATE_ONCHAIN_TXID');
    assert.equal(db.get('users', 'uid_carol')?.balanceUsdc, 41.5);
    assert.equal(db.list('ledgerEntries').length, 1);
  });
});
