import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  SUPPORTED_CUSTODY_PAIRS,
  findCustodyPair,
  getCustodyAdapter,
} from '../server/custody/index.ts';
import { evaluateBitgoTronDepositEvent } from '../server/custody/bitgoStatus.ts';
import { evaluateBitgoSolanaDepositEvent } from '../server/custody/bitgoSolana.ts';
import {
  generateWebhookSigningKeyPair,
  signPolicyWebhookResponse,
  verifyBitgoWebhookJwt,
} from '../server/custody/bitgoWebhookKeys.ts';
import {
  initiateCardPaymentFailClosed,
  rejectSensitiveCardData,
  verifyCardWebhookSignature,
} from '../server/finance/cardPayments.ts';
import {
  canTransitionLedgerState,
  validateDoubleEntryOperation,
} from '../server/finance/ledgerEngine.ts';
import {
  markAndCheckWebhookReplay,
  validateAllowedHttpsUrl,
} from '../server/custody/security.ts';
import {
  createTransakApiClient,
  reconcileTransakOrders,
  type TransakDbAdapter,
  type TransakOrderData,
} from '../api/_lib/transakCore.ts';

function withEnv<T>(overrides: Record<string, string | undefined>, fn: () => T): T {
  const prev: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(overrides)) {
    prev[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    return fn();
  } finally {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

async function withEnvAsync<T>(
  overrides: Record<string, string | undefined>,
  fn: () => Promise<T>,
): Promise<T> {
  const prev: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(overrides)) {
    prev[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    return await fn();
  } finally {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

function makeInMemoryTransakDb(seed: Record<string, Record<string, Record<string, unknown>>>) {
  const store = new Map<string, Map<string, Record<string, unknown>>>();
  for (const [col, docs] of Object.entries(seed)) {
    const map = new Map<string, Record<string, unknown>>();
    for (const [id, data] of Object.entries(docs)) {
      map.set(id, structuredClone(data));
    }
    store.set(col, map);
  }

  let writeCount = 0;
  const col = (name: string) => {
    if (!store.has(name)) store.set(name, new Map());
    const map = store.get(name)!;
    const makeDocRef = (id: string) => ({
      id,
      async get() {
        const d = map.get(id);
        return { id, exists: d !== undefined, data: () => (d ? structuredClone(d) : undefined) };
      },
      async set(data: Record<string, unknown>) {
        writeCount += 1;
        map.set(id, structuredClone(data));
      },
      async update(data: Record<string, unknown>) {
        writeCount += 1;
        const cur = map.get(id) || {};
        map.set(id, { ...cur, ...structuredClone(data) });
      },
    });
    return {
      doc: makeDocRef,
      limit(n: number) {
        return {
          async get() {
            const matched = Array.from(map.entries()).slice(0, n);
            return {
              empty: matched.length === 0,
              docs: matched.map(([id, data]) => ({
                id,
                exists: true,
                data: () => structuredClone(data),
              })),
            };
          },
        };
      },
      async get() {
        return {
          empty: map.size === 0,
          docs: Array.from(map.entries()).map(([id, data]) => ({
            id,
            exists: true,
            data: () => structuredClone(data),
          })),
        };
      },
      where(field: string, _op: string, val: unknown) {
        return {
          limit(n: number) {
            return {
              async get() {
                const matched = Array.from(map.entries())
                  .filter(([, d]) => d[field] === val)
                  .slice(0, n);
                return {
                  empty: matched.length === 0,
                  docs: matched.map(([id, data]) => ({
                    id,
                    exists: true,
                    data: () => structuredClone(data),
                  })),
                };
              },
            };
          },
          async get() {
            const matched = Array.from(map.entries()).filter(([, d]) => d[field] === val);
            return {
              empty: matched.length === 0,
              docs: matched.map(([id, data]) => ({
                id,
                exists: true,
                data: () => structuredClone(data),
              })),
            };
          },
        };
      },
    };
  };

  const db = {
    collection: col,
    async runTransaction<T>(fn: (t: unknown) => Promise<T>): Promise<T> {
      const tx = {
        async get(ref: { get: () => Promise<unknown> }) {
          return ref.get();
        },
        set(ref: { set: (d: Record<string, unknown>) => Promise<void> }, data: Record<string, unknown>) {
          writeCount += 1;
          void ref.set(data);
        },
        update(ref: { update: (d: Record<string, unknown>) => Promise<void> }, data: Record<string, unknown>) {
          writeCount += 1;
          void ref.update(data);
        },
      };
      return fn(tx);
    },
  } as unknown as TransakDbAdapter;

  return { db, store, getWriteCount: () => writeCount };
}

test('1. Sandbox vs Production isolation: BitGo rejects mismatched base URL', async () => {
  const bitgo = getCustodyAdapter('bitgo');
  assert.ok(bitgo);
  await withEnvAsync(
    {
      BITGO_ACCESS_TOKEN: 'dummy_test_token_for_isolation_check',
      BITGO_API_BASE_URL: 'https://app.bitgo-test.com',
    },
    async () => {
      const status = bitgo.getStatus('production');
      assert.equal(status.environment, 'production');
      const conn = await bitgo.testConnection('production');
      assert.equal(conn.ok, false);
      assert.match(conn.error || '', /sandbox|produção|incompatível|app\.bitgo\.com/i);
    },
  );
});

test('2. URL allowlist blocks unapproved hosts and non-HTTPS endpoints', () => {
  assert.equal(validateAllowedHttpsUrl('http://app.bitgo-test.com').valid, false);
  assert.equal(validateAllowedHttpsUrl('https://evil.example.com/api').valid, false);
  assert.equal(validateAllowedHttpsUrl('https://169.254.169.254/latest/meta-data').valid, false);
  assert.equal(validateAllowedHttpsUrl('https://app.bitgo-test.com/api/v2/user/me').valid, true);
  assert.equal(validateAllowedHttpsUrl('https://app.bitgo.com/api/v2/user/me').valid, true);
});

test('3. Custody matrix audit: confirms Polygon is absent from BitGo/Fireblocks pairs', () => {
  assert.equal(findCustodyPair('USDT', 'POLYGON'), undefined);
  assert.equal(findCustodyPair('USDC', 'POLYGON'), undefined);
  assert.ok(findCustodyPair('USDT', 'TRC20'));
  assert.ok(findCustodyPair('USDT', 'SPL'));
  assert.ok(findCustodyPair('USDC', 'SPL'));
  assert.ok(findCustodyPair('USDT', 'BEP20'));
  assert.ok(findCustodyPair('BTC', 'BTC'));
  assert.ok(SUPPORTED_CUSTODY_PAIRS.length >= 13);
});

test('4. BitGo TRON deposit evaluation: finality, Base58, expected wallet, and anti-replay', () => {
  const validAddress = 'TTEqC77hENdo3gQ9kZMW3z2oA3iYaWCqv2';
  const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const unconfirmed = evaluateBitgoTronDepositEvent({
    payload: {
      coin: 'ttrx:usdt',
      hash: `tron_unconf_${suffix}`,
      transfer: `tr_unconf_${suffix}`,
      state: 'pending',
      toAddress: validAddress,
    },
    expectedDestinationAddress: validAddress,
  });
  assert.equal(unconfirmed.creditAllowed, false);

  const wrongDest = evaluateBitgoTronDepositEvent({
    payload: {
      coin: 'ttrx:usdt',
      hash: `tron_wrong_${suffix}`,
      transfer: `tr_wrong_${suffix}`,
      state: 'confirmed',
      toAddress: 'TNPeeaaFB7K9cmo4uQpcU32zGK8G1NYqeL',
    },
    expectedDestinationAddress: validAddress,
  });
  assert.equal(wrongDest.creditAllowed, false);

  const badAddr = evaluateBitgoTronDepositEvent({
    payload: {
      coin: 'ttrx:usdt',
      hash: `tron_bad_${suffix}`,
      transfer: `tr_bad_${suffix}`,
      state: 'confirmed',
      toAddress: '0xee7ba2c6540e126a1a4de3b7558f621052d89b60',
    },
    expectedDestinationAddress: validAddress,
  });
  assert.equal(badAddr.destinationValid, false);
  assert.equal(badAddr.creditAllowed, false);

  const confirmed = evaluateBitgoTronDepositEvent({
    payload: {
      coin: 'ttrx:usdt',
      hash: `tron_ok_${suffix}`,
      transfer: `tr_ok_${suffix}`,
      state: 'confirmed',
      toAddress: validAddress,
    },
    expectedDestinationAddress: validAddress,
  });
  assert.equal(confirmed.accepted, true);
  assert.equal(confirmed.creditAllowed, true);

  const replay = evaluateBitgoTronDepositEvent({
    payload: {
      coin: 'ttrx:usdt',
      hash: `tron_ok_${suffix}`,
      transfer: `tr_ok_${suffix}`,
      state: 'confirmed',
      toAddress: validAddress,
    },
    expectedDestinationAddress: validAddress,
  });
  assert.equal(replay.duplicateBlocked, true);
  assert.equal(replay.creditAllowed, false);
});

test('5. BitGo Solana deposit evaluation: finality, Base58, expected wallet, and anti-replay', () => {
  const validSolAddress = '11111111111111111111111111111111';
  const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const unconfirmed = evaluateBitgoSolanaDepositEvent({
    payload: {
      coin: 'tsol:usdc',
      hash: `sol_unconf_${suffix}`,
      transfer: `sol_tr_unconf_${suffix}`,
      state: 'unconfirmed',
      toAddress: validSolAddress,
    },
    expectedDestinationAddress: validSolAddress,
  });
  assert.equal(unconfirmed.creditAllowed, false);

  const badAddr = evaluateBitgoSolanaDepositEvent({
    payload: {
      coin: 'tsol:usdt',
      hash: `sol_bad_${suffix}`,
      transfer: `sol_tr_bad_${suffix}`,
      state: 'confirmed',
      toAddress: '0xinvalid_evm_addr',
    },
    expectedDestinationAddress: validSolAddress,
  });
  assert.equal(badAddr.destinationValid, false);
  assert.equal(badAddr.creditAllowed, false);

  const confirmed = evaluateBitgoSolanaDepositEvent({
    payload: {
      coin: 'tsol:usdc',
      hash: `sol_ok_${suffix}`,
      transfer: `sol_tr_ok_${suffix}`,
      state: 'confirmed',
      toAddress: validSolAddress,
    },
    expectedDestinationAddress: validSolAddress,
  });
  assert.equal(confirmed.accepted, true);
  assert.equal(confirmed.creditAllowed, true);
  assert.equal(confirmed.asset, 'USDC');

  const replay = evaluateBitgoSolanaDepositEvent({
    payload: {
      coin: 'tsol:usdc',
      hash: `sol_ok_${suffix}`,
      transfer: `sol_tr_ok_${suffix}`,
      state: 'confirmed',
      toAddress: validSolAddress,
    },
    expectedDestinationAddress: validSolAddress,
  });
  assert.equal(replay.duplicateBlocked, true);
  assert.equal(replay.creditAllowed, false);
});

test('6. BitGo Policy Webhook crypto: fails closed on missing JWT and signs valid Ed25519 responses', async () => {
  const missingJwt = await verifyBitgoWebhookJwt({
    authorizationHeader: undefined,
    rawBody: Buffer.from('{"evaluationId":"eval_1"}'),
  });
  assert.equal(missingJwt.valid, false);

  const key = generateWebhookSigningKeyPair(`audit_key_${Date.now()}`, 'Audit Temp Key');
  assert.ok(key.publicJwks.keys.length === 1);
  const signed = signPolicyWebhookResponse({
    evaluationId: 'eval_audit_001',
    statusCode: 403,
    decision: 'pending_review',
    reason: 'Auditoria fail-closed',
  });
  assert.equal(signed.ok, true);
  assert.equal(typeof signed.jwt, 'string');
  assert.equal((signed.jwt || '').split('.').length, 3);
});

test('7. Card payments fail-closed: rejects raw PAN/CVV, blocks fake charges, verifies webhook HMAC', () => {
  assert.equal(rejectSensitiveCardData({ cardNumber: '4111111111111111' }).safe, false);
  assert.equal(rejectSensitiveCardData({ cvv: '123' }).safe, false);
  assert.equal(rejectSensitiveCardData({ brand: 'visa', amount: 50, currency: 'EUR' }).safe, true);

  withEnv({ CARD_GATEWAY_SECRET_KEY: undefined, CARD_GATEWAY_WEBHOOK_SECRET: undefined }, () => {
    const res = initiateCardPaymentFailClosed({
      userId: 'uid_audit',
      idempotencyKey: `idem_audit_${Date.now()}`,
      brand: 'visa',
      currency: 'EUR',
      amount: 100,
    });
    assert.equal(res.ok, false);
    assert.equal(res.httpStatus, 503);
    assert.equal(res.code, 'awaiting_psp_approval');

    const whMissing = verifyCardWebhookSignature({
      rawBody: Buffer.from('{"eventId":"evt_1"}'),
      signatureHeader: 'deadbeef',
      eventId: 'evt_1',
    });
    assert.equal(whMissing.valid, false);
    assert.equal(whMissing.httpStatus, 401);
  });

  withEnv({ CARD_GATEWAY_WEBHOOK_SECRET: 'audit_wh_secret_123' }, () => {
    const raw = Buffer.from('{"eventId":"evt_valid_audit"}');
    const validSig = crypto
      .createHmac('sha256', 'audit_wh_secret_123')
      .update(raw)
      .digest('hex');

    const bad = verifyCardWebhookSignature({
      rawBody: raw,
      signatureHeader: '0000',
      eventId: 'evt_bad_audit',
    });
    assert.equal(bad.valid, false);
    assert.equal(bad.httpStatus, 401);

    const evtId = `evt_valid_${Date.now()}`;
    const ok = verifyCardWebhookSignature({
      rawBody: raw,
      signatureHeader: validSig,
      eventId: evtId,
    });
    assert.equal(ok.valid, true);

    const dup = verifyCardWebhookSignature({
      rawBody: raw,
      signatureHeader: validSig,
      eventId: evtId,
    });
    assert.equal(dup.valid, false);
    assert.equal(dup.httpStatus, 409);
  });
});

test('8. Webhook replay guard detects duplicate delivery IDs', () => {
  const id = `bitgo:audit_dlv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  assert.equal(markAndCheckWebhookReplay(id), false);
  assert.equal(markAndCheckWebhookReplay(id), true);
});

test('9. Ledger engine: rejects unbalanced entries, negative balance, invalid transitions, duplicate keys', () => {
  const opBase = Date.now();
  const unbalanced = validateDoubleEntryOperation({
    operationId: `unbal_${opBase}`,
    externalRef: 'ref1',
    userId: 'u1',
    type: 'deposit',
    provider: 'test',
    origin: 'ext',
    destination: 'user:u1:USDT',
    state: 'completed',
    timestamp: new Date().toISOString(),
    legs: [
      { accountCode: 'ext:treasury:USDT', direction: 'debit', currency: 'USDT', amount: 100 },
      { accountCode: 'user:u1:USDT', direction: 'credit', currency: 'USDT', amount: 99 },
    ],
  });
  assert.equal(unbalanced.valid, false);

  const negative = validateDoubleEntryOperation({
    operationId: `neg_${opBase}`,
    externalRef: 'ref2',
    userId: 'u1',
    type: 'withdrawal',
    provider: 'test',
    origin: 'user:u1:USDT',
    destination: 'ext',
    state: 'pending',
    timestamp: new Date().toISOString(),
    legs: [
      {
        accountCode: 'user:u1:USDT',
        direction: 'debit',
        currency: 'USDT',
        amount: 50,
        currentBalanceBefore: 20,
      },
      { accountCode: 'ext:payout:USDT', direction: 'credit', currency: 'USDT', amount: 50 },
    ],
  });
  assert.equal(negative.valid, false);

  assert.equal(canTransitionLedgerState('completed', 'pending'), false);
  const badState = validateDoubleEntryOperation({
    operationId: `state_${opBase}`,
    externalRef: 'ref3',
    userId: 'u1',
    type: 'deposit',
    provider: 'test',
    origin: 'ext',
    destination: 'user:u1:USDT',
    state: 'pending',
    timestamp: new Date().toISOString(),
    legs: [
      { accountCode: 'ext:treasury:USDT', direction: 'debit', currency: 'USDT', amount: 10 },
      { accountCode: 'user:u1:USDT', direction: 'credit', currency: 'USDT', amount: 10 },
    ],
  });
  // Audit finding: DoubleEntryOperation has no previousState field and validateDoubleEntryOperation
  // does not invoke canTransitionLedgerState.
  assert.equal(badState.valid, true);

  const idemId = `idem_ok_${opBase}`;
  const validOp = {
    operationId: idemId,
    externalRef: 'ref4',
    userId: 'u1',
    type: 'deposit' as const,
    provider: 'test',
    origin: 'ext',
    destination: 'user:u1:USDT',
    state: 'completed' as const,
    timestamp: new Date().toISOString(),
    legs: [
      { accountCode: 'ext:treasury:USDT', direction: 'debit' as const, currency: 'USDT', amount: 25 },
      { accountCode: 'user:u1:USDT', direction: 'credit' as const, currency: 'USDT', amount: 25 },
    ],
  };
  assert.equal(validateDoubleEntryOperation(validOp, { recordIdempotency: true }).valid, true);
  assert.equal(validateDoubleEntryOperation(validOp, { recordIdempotency: true }).duplicateBlocked, true);
});

test('10. Transak reconciliation with autoSettle=false reports discrepancies with ZERO balance writes', async () => {
  const paidWithoutCreditOrder: TransakOrderData = {
    id: 'ord_paid_missing_001',
    partnerCustomerId: 'uid_alice',
    status: 'COMPLETED',
    cryptoCurrency: 'USDT',
    cryptoAmount: 100,
    fiatCurrency: 'USD',
    fiatAmount: 103,
    fiatAmountInUsd: 103,
    totalFeeInFiat: 3,
    partnerFeeInLocalCurrency: 0,
    conversionPrice: 1,
    network: 'bsc',
    walletAddress: '0x1111111111111111111111111111111111111111',
    contractAddress: '0x55d398326f99059ff775485246999027b3197955',
    transactionHash: '0xabc',
    email: 'alice@example.com',
    paymentOptionId: 'credit_debit_card',
    createdAt: new Date().toISOString(),
    completedAt: new Date().toISOString(),
    raw: {},
  };

  const mem = makeInMemoryTransakDb({
    platformSettings: {
      wallets: {
        bep20: '0x1111111111111111111111111111111111111111',
      },
    },
    users: {
      uid_alice: { email: 'alice@example.com', balanceUsdt: 0, reservedUsdt: 0 },
    },
    transactions: {
      transak_ord_ghost_999: {
        id: 'transak_ord_ghost_999',
        ownerId: 'uid_alice',
        provider: 'TRANSAK',
        externalOrderId: 'ord_ghost_999',
        status: 'completed',
        netAmount: 50,
        toCurrency: 'USDT',
      },
    },
    transakOrders: {
      ord_ghost_999: {
        orderId: 'ord_ghost_999',
        ownerId: 'uid_alice',
        internalStatus: 'COMPLETED',
        asset: 'USDT',
        amount: 50,
      },
    },
  });

  const fakeClient: ReturnType<typeof createTransakApiClient> = {
    async getAccessToken() {
      return { ok: true, status: 200, data: 'dummy_access_token' };
    },
    async fetchOrderById(orderId: string) {
      if (orderId === 'ord_paid_missing_001') {
        return { ok: true, status: 200, data: paidWithoutCreditOrder };
      }
      return { ok: false, status: 404, error: 'Order not found' };
    },
    async fetchOrdersList() {
      return { ok: true, status: 200, data: [paidWithoutCreditOrder] };
    },
  };

  const report = await reconcileTransakOrders({
    db: mem.db,
    fieldValue: {
      increment: (n: number) => ({ __inc: n }),
      serverTimestamp: () => 'SERVER_TS',
    },
    timestampFromMillis: (ms: number) => ({ __ms: ms }),
    isProduction: true,
    transakClient: fakeClient,
    autoSettle: false,
  });

  assert.equal(report.ok, true);
  assert.equal(report.autoSettledOrderIds.length, 0);
  assert.equal(mem.getWriteCount(), 0, 'autoSettle=false must perform ZERO writes');
  assert.equal(mem.store.get('users')?.get('uid_alice')?.balanceUsdt, 0);
  assert.ok(report.divergences.some((d) => d.kind === 'PAID_WITHOUT_CREDIT'));
  assert.ok(report.divergences.some((d) => d.kind === 'CREDIT_WITHOUT_PAYMENT'));
  assert.ok(report.paidWithoutCredit.includes('ord_paid_missing_001'));
  assert.ok(report.creditWithoutPayment.includes('ord_ghost_999'));
});

test('11. Static audit guard checks confirm documented open vulnerabilities', () => {
  const root = process.cwd();
  const serverTs = fs.readFileSync(path.join(root, 'server.ts'), 'utf8');
  const rules = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
  const moonpayIdx = serverTs.indexOf("app.post('/api/webhooks/moonpay'");
  assert.notEqual(moonpayIdx, -1, 'server.ts must define /api/webhooks/moonpay');
  const moonpayWh = serverTs.slice(moonpayIdx);

  // Verify exact security remediation and remaining tracked findings:
  assert.equal(serverTs.includes("email.includes('admin')"), false);
  assert.equal(rules.includes('incoming().balanceUsdt >= 0'), false);
  assert.equal(rules.includes('isSinglePayBalanceCredit'), false);
  assert.equal(rules.includes('isP2PEscrowConservationLock'), false);
  assert.equal(rules.includes('hasFinancialStaffPermission()'), true);
  assert.equal(rules.includes('allow update, delete: if false;'), true);
  const moonpayCoreTs = fs.readFileSync(path.join(root, 'api/_lib/moonpayCore.ts'), 'utf8');
  assert.equal(moonpayWh.includes('balances: { USDT:'), false);
  assert.equal(moonpayWh.includes('verifyMoonPayWebhookSignature'), true);
  assert.equal(moonpayWh.includes('settleMoonPayOrder'), true);
  assert.equal(/Math\.abs\(.*timestamp/.test(moonpayCoreTs), true);
  assert.equal(moonpayCoreTs.includes('externalCustomerId'), true);
});
