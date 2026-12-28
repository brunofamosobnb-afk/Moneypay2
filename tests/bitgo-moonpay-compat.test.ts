import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  evaluateUsdcErc20ActivationGate,
  identifyMoonPayUsdcDeposit,
  resolveUnifiedBitgoWalletId,
  verifyMoonPayAddressCustodyOwnership,
} from '../server/custody/walletResolver.js';
import { bitgoAdapter } from '../server/custody/bitgoAdapter.js';
import { inspectBitgoPrimaryIntegration } from '../server/custody/bitgoStatus.js';
import { findCustodyPair } from '../server/custody/index.js';

const TEST_PROJECT_ID = 'waking-veld-qm2sj';
const MASTER_UID = 'Vj5xUuL5HAftgPilEI4sDsJpOgg1';
const TEST_ETH_ADDR = '0xAbCdEf0123456789aBcDeF0123456789AbCdEf01';
const TEST_SOL_ADDR = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';
const TEST_ETH_WALLET_ID = '65f111111111111111111111';
const TEST_SOL_WALLET_ID = '65f222222222222222222222';
const TEST_OTHER_WALLET_ID = '65f999999999999999999999';

const RSA = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const PUBLIC_PEM = RSA.publicKey.export({ type: 'spki', format: 'pem' }).toString();
const KID = 'bitgo-moonpay-compat-kid-01';

function createJwt(uid: string, email: string) {
  const b64u = (v: unknown) =>
    Buffer.from(JSON.stringify(v), 'utf8')
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
  const now = Math.floor(Date.now() / 1000);
  const h = b64u({ alg: 'RS256', typ: 'JWT', kid: KID });
  const p = b64u({
    aud: TEST_PROJECT_ID,
    iss: `https://securetoken.google.com/${TEST_PROJECT_ID}`,
    sub: uid,
    exp: now + 3600,
    iat: now - 10,
    email,
    email_verified: true,
  });
  const s = crypto.createSign('RSA-SHA256');
  s.update(`${h}.${p}`);
  s.end();
  return `${h}.${p}.${s.sign(RSA.privateKey).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')}`;
}

const MOONPAY_CATALOG = [
  { code: 'usdc', type: 'crypto', name: 'USD Coin', isSuspended: false, supportsLiveMode: true, supportsTestMode: true, minBuyAmount: 5.01, maxBuyAmount: 30000 },
  { code: 'usdc_sol', type: 'crypto', name: 'USD Coin', isSuspended: false, supportsLiveMode: true, supportsTestMode: true, minBuyAmount: 5.01, maxBuyAmount: 30000 },
  { code: 'usdt_polygon', type: 'crypto', name: 'Tether', isSuspended: false, supportsLiveMode: true, supportsTestMode: false, minBuyAmount: 5.01, maxBuyAmount: 30000 },
];

describe('BitGo Custody Compatibility & Controlled MoonPay Sandbox Activation Suite', () => {
  let server: http.Server;
  let baseUrl = '';

  before(async () => {
    process.env.DISABLE_AUTO_LISTEN = 'true';
    const { default: app } = await import('../server.js');
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  after(async () => {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    server.unref();
  });

  it('1. Uniformiza aliases USDC SPL e USDC ERC20 e deteta conflitos entre IDs distintos', () => {
    // Same wallet ID via legacy BITGO_WALLET_ID_USDT_SPL alias resolves cleanly for USDC SPL
    const splFromUsdt = resolveUnifiedBitgoWalletId({
      asset: 'USDC',
      networkCode: 'SPL',
      env: { BITGO_WALLET_ID_USDT_SPL: TEST_SOL_WALLET_ID },
    });
    assert.equal(splFromUsdt.walletId, TEST_SOL_WALLET_ID);
    assert.equal(splFromUsdt.envKeyUsed, 'BITGO_WALLET_ID_USDT_SPL');
    assert.equal(splFromUsdt.conflict, false);

    // Same wallet ID via BITGO_WALLET_ID_SOL_SPL resolves identically
    const splFromSol = resolveUnifiedBitgoWalletId({
      asset: 'USDC',
      networkCode: 'SPL',
      env: { BITGO_WALLET_ID_SOL_SPL: TEST_SOL_WALLET_ID },
    });
    assert.equal(splFromSol.walletId, TEST_SOL_WALLET_ID);
    assert.equal(splFromSol.conflict, false);

    // Matching aliases -> NO conflict
    const splAligned = resolveUnifiedBitgoWalletId({
      asset: 'USDC',
      networkCode: 'SPL',
      env: {
        BITGO_WALLET_ID_USDC_SPL: TEST_SOL_WALLET_ID,
        BITGO_WALLET_ID_USDT_SPL: TEST_SOL_WALLET_ID,
        BITGO_WALLET_ID_SOL_SPL: TEST_SOL_WALLET_ID,
      },
    });
    assert.equal(splAligned.walletId, TEST_SOL_WALLET_ID);
    assert.equal(splAligned.conflict, false);

    // Divergent aliases -> explicit conflict!
    const splConflict = resolveUnifiedBitgoWalletId({
      asset: 'USDC',
      networkCode: 'SPL',
      env: {
        BITGO_WALLET_ID_USDC_SPL: TEST_SOL_WALLET_ID,
        BITGO_WALLET_ID_USDT_SPL: TEST_OTHER_WALLET_ID,
      },
    });
    assert.equal(splConflict.conflict, true);
    assert.ok(splConflict.conflictMessage?.includes('Conflito de aliases BitGo'));

    // ERC20 alias compatibility & conflict detection
    const ercFromEth = resolveUnifiedBitgoWalletId({
      asset: 'USDC',
      networkCode: 'ERC20',
      env: { BITGO_WALLET_ID_ETH_ERC20: TEST_ETH_WALLET_ID },
    });
    assert.equal(ercFromEth.walletId, TEST_ETH_WALLET_ID);
    assert.equal(ercFromEth.conflict, false);

    const ercConflict = resolveUnifiedBitgoWalletId({
      asset: 'USDC',
      networkCode: 'ERC20',
      env: {
        BITGO_WALLET_ID_USDC_ERC20: TEST_ETH_WALLET_ID,
        BITGO_WALLET_ID_ETH_ERC20: TEST_OTHER_WALLET_ID,
      },
    });
    assert.equal(ercConflict.conflict, true);
  });

  it('2. Derivação BitGo bloqueia criação de endereço quando há conflito de aliases', async () => {
    const backup = {
      BITGO_ACCESS_TOKEN: process.env.BITGO_ACCESS_TOKEN,
      BITGO_WALLET_ID_USDC_SPL: process.env.BITGO_WALLET_ID_USDC_SPL,
      BITGO_WALLET_ID_USDT_SPL: process.env.BITGO_WALLET_ID_USDT_SPL,
    };
    process.env.BITGO_ACCESS_TOKEN = 'btgo_test_token_dummy';
    process.env.BITGO_WALLET_ID_USDC_SPL = TEST_SOL_WALLET_ID;
    process.env.BITGO_WALLET_ID_USDT_SPL = TEST_OTHER_WALLET_ID;

    try {
      const pair = findCustodyPair('USDC', 'SPL');
      assert.ok(pair);
      const res = await bitgoAdapter.requestDepositAddress({
        userId: 'uid_alice',
        pair,
        env: 'sandbox',
      });
      assert.equal(res.ok, false);
      assert.match(res.error || '', /Conflito de aliases BitGo/i);
    } finally {
      for (const [k, v] of Object.entries(backup)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });

  it('3. Gate de ativação controlada USDC ERC20 exige TODAS as verificações de custódia, token e webhook', () => {
    const base = {
      bitgoAuthenticated: true,
      walletFound: true,
      walletMatchesDerivationAndMonitoring: true,
      tokenEnabled: true,
      receiveAddress: TEST_ETH_ADDR,
      pendingChainInitialization: false,
      webhookSecretConfigured: true,
      tokenCoin: 'hteth:tusdc',
    };

    const allOk = evaluateUsdcErc20ActivationGate(base);
    assert.equal(allOk.canAutoActivate, true);
    assert.equal(allOk.enabled, true);
    assert.equal(allOk.monitorMode, 'custody_webhook');
    assert.equal(allOk.monitorStatus, 'active');
    assert.equal(allOk.blockers.length, 0);

    // Fail any single check -> stays in manual_verification (enabled: false)
    for (const patch of [
      { bitgoAuthenticated: false },
      { walletFound: false },
      { walletMatchesDerivationAndMonitoring: false },
      { tokenEnabled: false },
      { receiveAddress: 'invalid-addr' },
      { pendingChainInitialization: true },
      { webhookSecretConfigured: false },
    ]) {
      const blocked = evaluateUsdcErc20ActivationGate({ ...base, ...patch });
      assert.equal(blocked.canAutoActivate, false);
      assert.equal(blocked.enabled, false);
      assert.equal(blocked.monitorMode, 'manual_verification');
      assert.ok(blocked.blockers.length >= 1);
    }
  });

  it('4. Monitorização USDC ERC20 funciona independentemente de USDT ERC20 (hteth:tusdc sem hteth:tusdt)', async () => {
    const origFetch = globalThis.fetch;
    const keys = [
      'BITGO_ACCESS_TOKEN',
      'BITGO_ENTERPRISE_ID',
      'BITGO_WEBHOOK_SECRET',
      'BITGO_WALLET_ID_USDC_ERC20',
      'BITGO_WALLET_ID_USDC_SPL',
    ] as const;
    const backup: Record<string, string | undefined> = {};
    for (const k of keys) backup[k] = process.env[k];

    process.env.BITGO_ACCESS_TOKEN = 'btgo_test_secret_token_999';
    process.env.BITGO_ENTERPRISE_ID = 'ent_test_001';
    process.env.BITGO_WEBHOOK_SECRET = 'btgo_wh_secret_999';
    process.env.BITGO_WALLET_ID_USDC_ERC20 = TEST_ETH_WALLET_ID;
    process.env.BITGO_WALLET_ID_USDC_SPL = TEST_SOL_WALLET_ID;

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('/user/session')) {
        return new Response(JSON.stringify({ session: { scope: ['wallet_view_all'] } }), { status: 200 });
      }
      if (url.includes('/enterprise/ent_test_001')) {
        return new Response(JSON.stringify({ id: 'ent_test_001', name: 'Money Pay Test' }), { status: 200 });
      }
      if (url.includes('/wallets?')) {
        return new Response(
          JSON.stringify({
            wallets: [
              { id: TEST_ETH_WALLET_ID, coin: 'hteth', label: 'MP ETH', deleted: false, pendingChainInitialization: false },
              { id: TEST_SOL_WALLET_ID, coin: 'tsol', label: 'MP SOL', deleted: false, pendingChainInitialization: false },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes(`/hteth/wallet/${TEST_ETH_WALLET_ID}`)) {
        // Notice: ONLY hteth:tusdc is present — NO hteth:tusdt!
        return new Response(
          JSON.stringify({
            id: TEST_ETH_WALLET_ID,
            coin: 'hteth',
            label: 'MP ETH',
            pendingChainInitialization: false,
            receiveAddress: { address: TEST_ETH_ADDR },
            tokens: {
              'hteth:tusdc': { balanceString: '10000000', confirmedBalanceString: '10000000', spendableBalanceString: '10000000' },
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes(`/tsol/wallet/${TEST_SOL_WALLET_ID}`)) {
        return new Response(
          JSON.stringify({
            id: TEST_SOL_WALLET_ID,
            coin: 'tsol',
            label: 'MP SOL',
            pendingChainInitialization: false,
            receiveAddress: { address: TEST_SOL_ADDR },
            tokens: {
              'tsol:usdc': { balanceString: '5000000', confirmedBalanceString: '5000000', spendableBalanceString: '5000000' },
            },
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ wallets: [] }), { status: 200 });
    }) as typeof fetch;

    try {
      const report = await inspectBitgoPrimaryIntegration('sandbox');
      assert.equal(report.usdcErc20?.walletId, TEST_ETH_WALLET_ID);
      assert.equal(report.usdcErc20?.tokenCoin, 'hteth:tusdc');
      assert.equal(report.usdcErc20?.tokenEnabled, true);
      assert.equal(report.usdcErc20?.activationGate.canAutoActivate, true);
      assert.equal(report.usdcErc20?.activationGate.monitorMode, 'custody_webhook');
      assert.equal(report.walletSummaries.ERC20.tokenCoin, 'hteth:tusdc');
      assert.equal(report.walletSummaries.ERC20.tokenBalanceString, '10000000');
      assert.equal(report.usdcSpl?.walletId, TEST_SOL_WALLET_ID);
      assert.equal(report.usdcSpl?.tokenEnabled, true);
    } finally {
      globalThis.fetch = origFetch;
      for (const k of keys) {
        if (backup[k] === undefined) delete process.env[k];
        else process.env[k] = backup[k];
      }
    }
  });

  it('5. Propriedade de custódia e atribuição de depósitos USDC ERC20 / SPL respeitam rede e case-sensitivity', () => {
    const ethVerified = verifyMoonPayAddressCustodyOwnership({
      network: 'ethereum',
      moonpayAddress: TEST_ETH_ADDR.toLowerCase(),
      bitgoReceiveAddress: TEST_ETH_ADDR,
    });
    assert.equal(ethVerified.status, 'verified_custody');
    assert.equal(ethVerified.matchesInternalCustody, true);

    const solMismatchCase = verifyMoonPayAddressCustodyOwnership({
      network: 'solana',
      moonpayAddress: TEST_SOL_ADDR.toLowerCase(),
      bitgoReceiveAddress: TEST_SOL_ADDR,
    });
    assert.equal(solMismatchCase.status, 'mismatch');
    assert.equal(solMismatchCase.matchesInternalCustody, false);

    const solVerified = verifyMoonPayAddressCustodyOwnership({
      network: 'solana',
      moonpayAddress: TEST_SOL_ADDR,
      bitgoReceiveAddress: TEST_SOL_ADDR,
    });
    assert.equal(solVerified.status, 'verified_custody');

    const depEth = identifyMoonPayUsdcDeposit({
      currencyCode: 'usdc',
      walletAddress: TEST_ETH_ADDR.toLowerCase(),
      externalCustomerId: 'uid_user_1',
      authorizedWallets: { ethereum: TEST_ETH_ADDR, solana: TEST_SOL_ADDR },
    });
    assert.equal(depEth.ok, true);
    assert.equal(depEth.networkCode, 'ERC20');
    assert.equal(depEth.ownerUid, 'uid_user_1');

    const crossNet = identifyMoonPayUsdcDeposit({
      currencyCode: 'usdc_sol',
      walletAddress: TEST_ETH_ADDR,
      externalCustomerId: 'uid_user_1',
      authorizedWallets: { ethereum: TEST_ETH_ADDR, solana: TEST_SOL_ADDR },
    });
    assert.equal(crossNet.ok, false);
    assert.equal(crossNet.errorCode, 'INVALID_ADDRESS');

    const noOwner = identifyMoonPayUsdcDeposit({
      currencyCode: 'usdc',
      walletAddress: TEST_ETH_ADDR,
      externalCustomerId: '',
      authorizedWallets: { ethereum: TEST_ETH_ADDR, solana: TEST_SOL_ADDR },
    });
    assert.equal(noOwner.ok, false);
    assert.equal(noOwner.errorCode, 'MISSING_OWNER');
  });

  it('6. HTTP E2E GET /api/moonpay/admin/diagnostics devolve os 6 estados separados sem expor segredos', async () => {
    const masterJwt = createJwt(MASTER_UID, 'brunofamosobnb@gmail.com');
    const clientJwt = createJwt('uid_normal_client', 'client@usemoneypay.site');
    const origFetch = globalThis.fetch;
    const secrets = {
      VITE_MOONPAY_ENV: 'SANDBOX',
      VITE_MOONPAY_API_KEY: 'pk_test_e2e_compat_01',
      MOONPAY_SECRET_KEY: 'sk_test_NEVER_LEAK_E2E_111',
      MOONPAY_WEBHOOK_KEY: 'wk_test_NEVER_LEAK_E2E_222',
      MOONPAY_WALLET_USDC_ETH: TEST_ETH_ADDR,
      MOONPAY_WALLET_USDC_SOL: TEST_SOL_ADDR,
      BITGO_ACCESS_TOKEN: 'btgo_NEVER_LEAK_E2E_333',
      BITGO_ENTERPRISE_ID: 'ent_e2e_001',
      BITGO_WEBHOOK_SECRET: 'btgo_wh_NEVER_LEAK_E2E_444',
      BITGO_WALLET_ID_USDC_ERC20: TEST_ETH_WALLET_ID,
      BITGO_WALLET_ID_USDC_SPL: TEST_SOL_WALLET_ID,
      BITGO_WALLET_ID_USDT_SPL: TEST_SOL_WALLET_ID,
      FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
        project_id: TEST_PROJECT_ID,
        client_email: 'fb@e2e.iam.gserviceaccount.com',
        private_key: '-----BEGIN PRIVATE KEY-----\\nE2E_NEVER_LEAK_555\\n-----END PRIVATE KEY-----',
      }),
    };
    const backup: Record<string, string | undefined> = {};
    for (const [k, v] of Object.entries(secrets)) {
      backup[k] = process.env[k];
      process.env[k] = v;
    }

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.startsWith(baseUrl)) return origFetch(input, init);
      if (url.includes('securetoken@system.gserviceaccount.com')) {
        return new Response(JSON.stringify({ [KID]: PUBLIC_PEM }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'cache-control': 'max-age=60' },
        });
      }
      if (url.includes('firestore.googleapis.com')) {
        return new Response(JSON.stringify({ error: { code: 404 } }), { status: 404 });
      }
      if (url.startsWith('https://api.moonpay.com/v3/currencies')) {
        return new Response(JSON.stringify(MOONPAY_CATALOG), { status: 200 });
      }
      if (url.includes('/user/session')) {
        return new Response(JSON.stringify({ session: { scope: ['wallet_view_all'] } }), { status: 200 });
      }
      if (url.includes('/enterprise/ent_e2e_001')) {
        return new Response(JSON.stringify({ id: 'ent_e2e_001', name: 'MP E2E' }), { status: 200 });
      }
      if (url.includes('/wallets?')) {
        return new Response(
          JSON.stringify({
            wallets: [
              { id: TEST_ETH_WALLET_ID, coin: 'hteth', label: 'ETH', deleted: false },
              { id: TEST_SOL_WALLET_ID, coin: 'tsol', label: 'SOL', deleted: false },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes(`/hteth/wallet/${TEST_ETH_WALLET_ID}`)) {
        return new Response(
          JSON.stringify({
            id: TEST_ETH_WALLET_ID,
            coin: 'hteth',
            pendingChainInitialization: false,
            receiveAddress: { address: TEST_ETH_ADDR },
            tokens: { 'hteth:tusdc': { balanceString: '0', confirmedBalanceString: '0', spendableBalanceString: '0' } },
          }),
          { status: 200 },
        );
      }
      if (url.includes(`/tsol/wallet/${TEST_SOL_WALLET_ID}`)) {
        return new Response(
          JSON.stringify({
            id: TEST_SOL_WALLET_ID,
            coin: 'tsol',
            pendingChainInitialization: false,
            receiveAddress: { address: TEST_SOL_ADDR },
            tokens: { 'tsol:usdc': { balanceString: '0', confirmedBalanceString: '0', spendableBalanceString: '0' } },
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ wallets: [] }), { status: 200 });
    }) as typeof fetch;

    try {
      assert.equal((await fetch(`${baseUrl}/api/moonpay/admin/diagnostics`)).status, 401);
      assert.equal(
        (await fetch(`${baseUrl}/api/moonpay/admin/diagnostics`, { headers: { Authorization: `Bearer ${clientJwt}` } })).status,
        403,
      );

      const res = await fetch(`${baseUrl}/api/moonpay/admin/diagnostics`, {
        headers: { Authorization: `Bearer ${masterJwt}` },
      });
      assert.equal(res.status, 200);
      const body = await res.json();
      const raw = JSON.stringify(body);
      const sec = body.operationalSections;

      assert.equal(body.realSandboxTestConfirmed, false);
      assert.equal(sec.bitgoDerivation.state, 'ready');
      assert.equal(sec.bitgoDerivation.sameWalletAsMonitoring, true);
      assert.equal(sec.depositMonitoring.state, 'active');
      assert.equal(sec.depositMonitoring.erc20IndependentOfUsdt, true);
      assert.equal(sec.usdcErc20Wallet.state, 'ready');
      assert.equal(sec.usdcErc20Wallet.custodyOwnershipStatus, 'verified_custody');
      assert.equal(sec.usdcErc20Wallet.canAutoActivate, true);
      assert.equal(sec.usdcSplWallet.state, 'ready');
      assert.equal(sec.usdcSplWallet.custodyOwnershipStatus, 'verified_custody');
      assert.equal(sec.usdcSplWallet.aliasConsistent, true);
      assert.equal(sec.moonpayWebhooks.state, 'ready');
      assert.equal(sec.moonpayWebhooks.hmacSelfTestPassed, true);
      assert.equal(sec.reconciliation.state, 'ready');
      assert.equal(sec.reconciliation.duplicateTxidLockActive, true);

      // Zero secret leakage
      assert.equal(raw.includes('sk_test_NEVER_LEAK_E2E_111'), false);
      assert.equal(raw.includes('wk_test_NEVER_LEAK_E2E_222'), false);
      assert.equal(raw.includes('btgo_NEVER_LEAK_E2E_333'), false);
      assert.equal(raw.includes('btgo_wh_NEVER_LEAK_E2E_444'), false);
      assert.equal(raw.includes('E2E_NEVER_LEAK_555'), false);

      // Introduce conflicting alias -> must flip derivation state to 'conflict' & block auto-activation
      process.env.BITGO_WALLET_ID_USDT_SPL = TEST_OTHER_WALLET_ID;
      const conflictRes = await fetch(`${baseUrl}/api/moonpay/admin/diagnostics`, {
        headers: { Authorization: `Bearer ${masterJwt}` },
      });
      const conflictBody = await conflictRes.json();
      assert.equal(conflictBody.operationalSections.bitgoDerivation.state, 'conflict');
      assert.equal(conflictBody.operationalSections.bitgoDerivation.sameWalletAsMonitoring, false);
      assert.equal(conflictBody.operationalSections.usdcSplWallet.aliasConsistent, false);
    } finally {
      globalThis.fetch = origFetch;
      for (const [k, v] of Object.entries(backup)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });
});
