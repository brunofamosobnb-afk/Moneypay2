import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import {
  createTransakApiClient,
  describeTransakFailurePt,
  normalizeTransakOrder,
  OFFICIAL_MAINNET_CONTRACTS,
  reconcileTransakOrders,
  resolveTransakFailureReason,
  sanitizeFailureReason,
  settleTransakOrder,
  verifyTransakWebhookJwt,
  type AuthorizedCustodyWallets,
  type TransakDbAdapter,
  type TransakDocRef,
  type TransakDocSnapshot,
} from '../api/_lib/transakCore.js';

const INCREMENT_SYM = Symbol('increment');
const SERVER_TS_SYM = Symbol('serverTimestamp');

interface IncrementSentinel {
  [INCREMENT_SYM]: number;
}

function isIncrement(v: unknown): v is IncrementSentinel {
  return typeof v === 'object' && v !== null && INCREMENT_SYM in v;
}

function deepMergeDoc(
  target: Record<string, any> | undefined,
  patch: Record<string, any>,
  merge: boolean,
): Record<string, any> {
  const base: Record<string, any> = merge && target ? structuredClone(target) : {};
  for (const [k, v] of Object.entries(patch)) {
    if (isIncrement(v)) {
      const prev = typeof base[k] === 'number' ? base[k] : 0;
      base[k] = Number((prev + v[INCREMENT_SYM]).toFixed(8));
    } else if (v && typeof v === 'object' && SERVER_TS_SYM in (v as any)) {
      base[k] = new Date().toISOString();
    } else if (v && typeof v === 'object' && !Array.isArray(v) && !(v as any).__tsMillis) {
      base[k] = deepMergeDoc(
        base[k] && typeof base[k] === 'object' ? base[k] : undefined,
        v,
        merge,
      );
    } else {
      base[k] = structuredClone(v);
    }
  }
  return base;
}

/**
 * Faithful in-memory Firestore simulator with strictly serialized atomic transactions.
 * Concurrent calls to `runTransaction` race on the same committed state sequentially,
 * matching Firestore optimistic-concurrency isolation guarantees.
 */
class InMemoryFirestore {
  store = new Map<string, Record<string, any>>();
  private autoIdCounter = 0;
  private txChain: Promise<unknown> = Promise.resolve();

  private key(col: string, id: string) {
    return `${col}/${id}`;
  }

  seed(col: string, id: string, data: Record<string, any>) {
    this.store.set(this.key(col, id), structuredClone(data));
  }

  getDocData(col: string, id: string): Record<string, any> | undefined {
    const found = this.store.get(this.key(col, id));
    return found ? structuredClone(found) : undefined;
  }

  listCollection(col: string): Array<{ id: string; data: Record<string, any> }> {
    const prefix = `${col}/`;
    const out: Array<{ id: string; data: Record<string, any> }> = [];
    for (const [k, v] of this.store.entries()) {
      if (k.startsWith(prefix)) {
        out.push({ id: k.slice(prefix.length), data: structuredClone(v) });
      }
    }
    return out;
  }

  fieldValue = {
    increment: (n: number) => ({ [INCREMENT_SYM]: n }),
    serverTimestamp: () => ({ [SERVER_TS_SYM]: true }),
  };

  timestampFromMillis = (ms: number) => ({ __tsMillis: ms });

  asAdapter(): TransakDbAdapter {
    const self = this;

    const makeRef = (col: string, id: string): TransakDocRef & {
      get(): Promise<TransakDocSnapshot>;
      set(data: Record<string, any>, options?: { merge?: boolean }): Promise<void>;
    } => {
      const path = self.key(col, id);
      return {
        id,
        path,
        async get() {
          const val = self.store.get(path);
          return {
            exists: val !== undefined,
            id,
            data: () => (val ? structuredClone(val) : undefined),
          };
        },
        async set(data: Record<string, any>, options?: { merge?: boolean }) {
          const existing = self.store.get(path);
          self.store.set(path, deepMergeDoc(existing, data, Boolean(options?.merge)));
        },
      };
    };

    const makeQueryResult = (col: string, filter?: { field: string; value: unknown }, lim?: number) => {
      let items = self.listCollection(col);
      if (filter) {
        items = items.filter((item) => item.data[filter.field] === filter.value);
      }
      if (typeof lim === 'number') {
        items = items.slice(0, lim);
      }
      return {
        docs: items.map((item) => ({
          id: item.id,
          data: () => item.data,
        })),
      };
    };

    return {
      collection(name: string) {
        return {
          doc(id?: string) {
            const docId = id || `auto_${++self.autoIdCounter}`;
            return makeRef(name, docId);
          },
          where(field: string, _op: string, value: unknown) {
            return {
              limit(n: number) {
                return {
                  async get() {
                    return makeQueryResult(name, { field, value }, n);
                  },
                };
              },
              async get() {
                return makeQueryResult(name, { field, value });
              },
            };
          },
          limit(n: number) {
            return {
              async get() {
                return makeQueryResult(name, undefined, n);
              },
            };
          },
          async get() {
            return makeQueryResult(name);
          },
        };
      },
      async runTransaction<T>(fn: (trx: any) => Promise<T>): Promise<T> {
        const execute = async (): Promise<T> => {
          const stagedWrites: Array<{ path: string; data: Record<string, any>; merge: boolean }> = [];
          const trx = {
            async get(ref: TransakDocRef) {
              const p = ref.path || ref.id;
              const val = self.store.get(p);
              return {
                exists: val !== undefined,
                id: ref.id,
                data: () => (val ? structuredClone(val) : undefined),
              };
            },
            set(ref: TransakDocRef, data: Record<string, any>, options?: { merge?: boolean }) {
              const p = ref.path || ref.id;
              stagedWrites.push({ path: p, data, merge: Boolean(options?.merge) });
            },
          };

          const result = await fn(trx);
          // Commit atomically after transaction callback completes
          for (const w of stagedWrites) {
            const prev = self.store.get(w.path);
            self.store.set(w.path, deepMergeDoc(prev, w.data, w.merge));
          }
          return result;
        };

        const run = self.txChain.then(execute, execute);
        self.txChain = run.catch(() => undefined);
        return run;
      },
    };
  }
}

const WALLETS: AuthorizedCustodyWallets = {
  polygon: '0x1111111111111111111111111111111111111111',
  bsc: '0x2222222222222222222222222222222222222222',
  ethereum: '0x3333333333333333333333333333333333333333',
  mainnet: 'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh',
};

function makeOrder(overrides: Record<string, any> = {}) {
  return normalizeTransakOrder({
    id: 'ord_test_001',
    partnerCustomerId: 'user_alice',
    status: 'COMPLETED',
    cryptoCurrency: 'USDT',
    cryptoAmount: 48.5,
    fiatCurrency: 'USD',
    fiatAmount: 50,
    fiatAmountInUsd: 50,
    totalFeeInFiat: 1.5,
    conversionPrice: 1,
    network: 'polygon',
    walletAddress: WALLETS.polygon,
    contractAddress: OFFICIAL_MAINNET_CONTRACTS.polygon.USDT![0],
    transactionHash: '0xabc123',
    email: 'alice@example.com',
    paymentOptionId: 'credit_debit_card',
    createdAt: '2026-12-25T10:00:00.000Z',
    completedAt: '2026-12-25T10:02:00.000Z',
    ...overrides,
  });
}

function setupDb(opts?: { quarantineEnabled?: boolean; thresholdUsd?: number; quarantineHours?: number }) {
  const fs = new InMemoryFirestore();
  fs.seed('users', 'user_alice', {
    uid: 'user_alice',
    email: 'alice@example.com',
    fullName: 'Alice MoneyPay',
    balanceUsdt: 10,
    balanceUsdc: 5,
    balanceBtc: 0,
    reservedUsdt: 0,
    reservedUsdc: 0,
    reservedBtc: 0,
  });
  fs.seed('users', 'user_bob', {
    uid: 'user_bob',
    email: 'bob@example.com',
    fullName: 'Bob MoneyPay',
    balanceUsdt: 0,
    balanceUsdc: 0,
    balanceBtc: 0,
  });
  fs.seed('platformSettings', 'wallets', {
    networkAddresses: {
      polygon: WALLETS.polygon,
      bsc: WALLETS.bsc,
      ethereum: WALLETS.ethereum,
      btc: WALLETS.mainnet,
    },
  });
  fs.seed('platformSettings', 'fees', {
    cardQuarantineEnabled: Boolean(opts?.quarantineEnabled),
    cardQuarantineThresholdUsd: opts?.thresholdUsd ?? 100,
    cardQuarantineHours: opts?.quarantineHours ?? 24,
  });
  return fs;
}

describe('Auditoria Crítica Transak — Bateria Obrigatória', () => {
  it('1. Pagamento aprovado (COMPLETED, USDT/Polygon) credita balanceUsdt, cria tx/ledger/notification com ownerId', async () => {
    const fs = setupDb();
    const res = await settleTransakOrder(
      {
        db: fs.asAdapter(),
        fieldValue: fs.fieldValue,
        timestampFromMillis: fs.timestampFromMillis,
        isProduction: true,
      },
      { order: makeOrder({ id: 'ord_ok_usdt', cryptoAmount: 48.5 }), source: 'confirm_order', requireOwnerUid: 'user_alice' },
    );

    assert.equal(res.ok, true);
    assert.equal(res.credited, true);
    assert.equal(res.completed, true);
    assert.equal(res.status, 'completed');
    assert.equal(res.asset, 'USDT');
    assert.equal(res.networkCode, 'POLYGON');

    const alice = fs.getDocData('users', 'user_alice')!;
    assert.equal(alice.balanceUsdt, 58.5);
    assert.equal(alice.balanceUsdc, 5); // Intacto
    assert.equal(alice.balances, undefined); // Não deve usar o schema legado balances.*

    const tx = fs.getDocData('transactions', 'transak_ord_ok_usdt')!;
    assert.equal(tx.ownerId, 'user_alice');
    assert.equal(tx.status, 'completed');
    assert.equal(tx.asset, 'USDT');
    assert.equal(tx.amount, 48.5);
    assert.equal(tx.networkCode, 'POLYGON');

    const ledger = fs.getDocData('ledgerEntries', 'transak_ord_ok_usdt')!;
    assert.equal(ledger.ownerId, 'user_alice');
    assert.equal(ledger.asset, 'USDT');
    assert.equal(ledger.amount, 48.5);

    const notifs = fs.listCollection('notifications');
    assert.equal(notifs.length, 1);
    const notif = fs.getDocData('notifications', 'notif_tx_ord_ok_usdt_completed')!;
    assert.ok(notif);
    assert.equal(notif.id, 'notif_tx_ord_ok_usdt_completed');
    assert.equal(notif.ownerId, 'user_alice');
    assert.equal(notif.userId, undefined);
    assert.equal(notif.read, false);
    assert.equal(notif.transactionId, 'transak_ord_ok_usdt');
    assert.equal(notif.orderId, 'ord_ok_usdt');
    assert.equal(notif.status, 'completed');
    assert.equal(notif.transakStatus, 'COMPLETED');
    assert.equal(notif.fiatAmount, 50);
    assert.equal(notif.fiatCurrency, 'USD');
    assert.equal(notif.cryptoAmount, 48.5);
    assert.equal(notif.asset, 'USDT');
    assert.equal(notif.networkCode, 'POLYGON');
  });

  it('2. Pagamento pendente (PROCESSING e AWAITING_PAYMENT_FROM_USER) NÃO credita saldo', async () => {
    const fs = setupDb();

    for (const [id, status] of [
      ['ord_proc_01', 'PROCESSING'],
      ['ord_await_02', 'AWAITING_PAYMENT_FROM_USER'],
    ] as const) {
      const res = await settleTransakOrder(
        {
          db: fs.asAdapter(),
          fieldValue: fs.fieldValue,
          timestampFromMillis: fs.timestampFromMillis,
          isProduction: true,
        },
        { order: makeOrder({ id, status }), source: 'confirm_order', requireOwnerUid: 'user_alice' },
      );

      assert.equal(res.ok, true);
      assert.equal(res.credited, false);
      assert.equal(res.completed, false);
      assert.equal(fs.getDocData('users', 'user_alice')!.balanceUsdt, 10);
      assert.equal(fs.getDocData('ledgerEntries', `transak_${id}`), undefined);
      assert.ok(fs.getDocData('transakOrders', id));
    }
  });

  it('3. Pagamento cancelado (CANCELLED) e expirado (EXPIRED) NÃO creditam saldo e notificam o utilizador com idempotência', async () => {
    const fs = setupDb();

    for (const [id, status, expectedLocalStatus] of [
      ['ord_cancel_01', 'CANCELLED', 'cancelled'],
      ['ord_exp_02', 'EXPIRED', 'expired'],
    ] as const) {
      const res = await settleTransakOrder(
        {
          db: fs.asAdapter(),
          fieldValue: fs.fieldValue,
          timestampFromMillis: fs.timestampFromMillis,
          isProduction: false,
        },
        { order: makeOrder({ id, status }), source: 'webhook' },
      );

      assert.equal(res.ok, true);
      assert.equal(res.credited, false);
      assert.equal(res.completed, false);
      assert.equal(res.status, expectedLocalStatus);
      assert.equal(fs.getDocData('users', 'user_alice')!.balanceUsdt, 10);
      assert.equal(fs.getDocData('ledgerEntries', `transak_${id}`), undefined);
      assert.equal(fs.getDocData('transactions', `transak_${id}`)!.status, expectedLocalStatus);

      const notif = fs.getDocData('notifications', `notif_tx_${id}_${expectedLocalStatus}`)!;
      assert.ok(notif);
      assert.equal(notif.ownerId, 'user_alice');
      assert.equal(notif.userId, undefined);
      assert.equal(notif.status, expectedLocalStatus);
      assert.equal(notif.transakStatus, status);
      assert.equal(notif.transactionId, `transak_${id}`);
    }
  });

  it('4. Pagamento rejeitado (FAILED) NÃO credita saldo e regista estado failed', async () => {
    const fs = setupDb();
    const res = await settleTransakOrder(
      {
        db: fs.asAdapter(),
        fieldValue: fs.fieldValue,
        timestampFromMillis: fs.timestampFromMillis,
        isProduction: true,
      },
      { order: makeOrder({ id: 'ord_fail_01', status: 'FAILED' }), source: 'webhook' },
    );

    assert.equal(res.ok, true);
    assert.equal(res.credited, false);
    assert.equal(res.status, 'failed');
    assert.equal(fs.getDocData('users', 'user_alice')!.balanceUsdt, 10);
    assert.equal(fs.getDocData('transactions', 'transak_ord_fail_01')!.status, 'failed');
  });

  it('5. Webhook inválido (ausência, assinatura adulterada, assinado com apiSecret, alg=none) é rejeitado', () => {
    const liveAccessToken = 'live_access_token_xyz_12345';
    const rawApiSecret = 'raw_api_secret_must_not_verify';
    const payload = { eventID: 'ORDER_COMPLETED', webhookData: { id: 'ord_wh_01', status: 'COMPLETED' } };

    // Válido: assinado em HS256 com o accessToken oficial
    const validToken = jwt.sign(payload, liveAccessToken, { algorithm: 'HS256' });
    const okRes = verifyTransakWebhookJwt({ encryptedData: validToken, accessToken: liveAccessToken });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.eventID, 'ORDER_COMPLETED');

    // Ausente
    const missing = verifyTransakWebhookJwt({ encryptedData: undefined, accessToken: liveAccessToken });
    assert.equal(missing.ok, false);

    // Assinatura adulterada
    const tampered = `${validToken.slice(0, -4)}AAAA`;
    const tamperedRes = verifyTransakWebhookJwt({ encryptedData: tampered, accessToken: liveAccessToken });
    assert.equal(tamperedRes.ok, false);

    // Assinado com TRANSAK_API_SECRET em vez de accessToken (deve falhar!)
    const signedWithSecret = jwt.sign(payload, rawApiSecret, { algorithm: 'HS256' });
    const wrongKeyRes = verifyTransakWebhookJwt({ encryptedData: signedWithSecret, accessToken: liveAccessToken });
    assert.equal(wrongKeyRes.ok, false);

    // Algoritmo none
    const unsignedHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const unsignedBody = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const noneToken = `${unsignedHeader}.${unsignedBody}.`;
    const noneRes = verifyTransakWebhookJwt({ encryptedData: noneToken, accessToken: liveAccessToken });
    assert.equal(noneRes.ok, false);
  });

  it('6. Ordem de outro utilizador é bloqueada (HTTP 403, ZERO crédito)', async () => {
    const fs = setupDb();
    const res = await settleTransakOrder(
      {
        db: fs.asAdapter(),
        fieldValue: fs.fieldValue,
        timestampFromMillis: fs.timestampFromMillis,
        isProduction: true,
      },
      { order: makeOrder({ id: 'ord_owner_01', partnerCustomerId: 'user_bob' }), source: 'confirm_order', requireOwnerUid: 'user_alice' },
    );

    assert.equal(res.ok, false);
    assert.equal(res.httpStatus, 403);
    assert.equal(res.credited, false);
    assert.equal(fs.getDocData('users', 'user_alice')!.balanceUsdt, 10);
    assert.equal(fs.getDocData('users', 'user_bob')!.balanceUsdt, 0);
  });

  it('7. Ordem duplicada sequencial é idempotente (creditada exatamente 1x)', async () => {
    const fs = setupDb();
    const order = makeOrder({ id: 'ord_dup_01', cryptoAmount: 25 });
    const deps = {
      db: fs.asAdapter(),
      fieldValue: fs.fieldValue,
      timestampFromMillis: fs.timestampFromMillis,
      isProduction: true,
    };

    const first = await settleTransakOrder(deps, { order, source: 'confirm_order', requireOwnerUid: 'user_alice' });
    const second = await settleTransakOrder(deps, { order, source: 'webhook' });

    assert.equal(first.credited, true);
    assert.equal(first.alreadyProcessed, false);
    assert.equal(second.credited, false);
    assert.equal(second.alreadyProcessed, true);
    assert.equal(fs.getDocData('users', 'user_alice')!.balanceUsdt, 35);
    assert.equal(fs.listCollection('ledgerEntries').length, 1);
  });

  it('8. Duas confirmações simultâneas (webhook + confirm_order) creditam exatamente 1x', async () => {
    const fs = setupDb();
    const order = makeOrder({ id: 'ord_race_01', cryptoAmount: 77.25 });
    const deps = {
      db: fs.asAdapter(),
      fieldValue: fs.fieldValue,
      timestampFromMillis: fs.timestampFromMillis,
      isProduction: true,
    };

    const [a, b] = await Promise.all([
      settleTransakOrder(deps, { order, source: 'webhook' }),
      settleTransakOrder(deps, { order, source: 'confirm_order', requireOwnerUid: 'user_alice' }),
    ]);

    const creditedCount = [a, b].filter((r) => r.credited).length;
    const alreadyCount = [a, b].filter((r) => r.alreadyProcessed).length;
    assert.equal(creditedCount, 1);
    assert.equal(alreadyCount, 1);
    assert.equal(fs.getDocData('users', 'user_alice')!.balanceUsdt, 87.25);
    assert.equal(fs.listCollection('ledgerEntries').length, 1);
  });

  it('9. Segregação estrita USDT vs USDC (e quarentena reserva em reservedUsdc + LOCK)', async () => {
    const fs = setupDb({ quarantineEnabled: true, thresholdUsd: 100, quarantineHours: 24 });
    const deps = {
      db: fs.asAdapter(),
      fieldValue: fs.fieldValue,
      timestampFromMillis: fs.timestampFromMillis,
      isProduction: true,
    };

    // Ordem USDT (abaixo do limite de quarentena)
    const usdtRes = await settleTransakOrder(deps, {
      order: makeOrder({ id: 'ord_seg_usdt', cryptoCurrency: 'USDT', cryptoAmount: 30, fiatAmountInUsd: 31 }),
      source: 'webhook',
    });
    assert.equal(usdtRes.ok, true);
    assert.equal(usdtRes.asset, 'USDT');

    // Ordem USDC (acima do limite -> quarentena em reservedUsdc, sem tocar em balanceUsdt!)
    const usdcRes = await settleTransakOrder(deps, {
      order: makeOrder({
        id: 'ord_seg_usdc',
        cryptoCurrency: 'USDC',
        cryptoAmount: 150,
        fiatAmount: 155,
        fiatAmountInUsd: 155,
        contractAddress: OFFICIAL_MAINNET_CONTRACTS.polygon.USDC![0],
      }),
      source: 'webhook',
    });
    assert.equal(usdcRes.ok, true);
    assert.equal(usdcRes.asset, 'USDC');
    assert.equal(usdcRes.quarantined, true);

    const alice = fs.getDocData('users', 'user_alice')!;
    assert.equal(alice.balanceUsdt, 40); // 10 + 30 (USDC NÃO entrou em balanceUsdt!)
    assert.equal(alice.balanceUsdc, 5); // Disponível mantido
    assert.equal(alice.reservedUsdc, 150); // Retido em reserva preventiva

    const usdcLedger = fs.getDocData('ledgerEntries', 'transak_ord_seg_usdc')!;
    assert.equal(usdcLedger.asset, 'USDC');
    assert.equal(usdcLedger.type, 'LOCK');
  });

  it('10. Falha na API Transak (HTTP 500, Cloudflare HTML 403, erro de rede) opera em fail-closed', async () => {
    // Caso 10a: HTTP 500
    const client500 = createTransakApiClient({
      apiKey: 'k',
      apiSecret: 's',
      isProduction: true,
      fetchImpl: (async () =>
        new Response(JSON.stringify({ message: 'Internal Error' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        })) as typeof fetch,
    });
    const r500 = await client500.fetchOrderById('ord_500');
    assert.equal(r500.ok, false);

    // Caso 10b: Cloudflare HTML 403
    const clientCf = createTransakApiClient({
      apiKey: 'k',
      apiSecret: 's',
      isProduction: true,
      fetchImpl: (async () =>
        new Response('<!doctype html><html><title>Attention Required | Cloudflare</title></html>', {
          status: 403,
          headers: { 'Content-Type': 'text/html' },
        })) as typeof fetch,
    });
    const rCf = await clientCf.fetchOrderById('ord_cf');
    assert.equal(rCf.ok, false);
    assert.match(rCf.error || '', /Cloudflare/i);

    // Caso 10c: Falha de rede
    const clientNet = createTransakApiClient({
      apiKey: 'k',
      apiSecret: 's',
      isProduction: true,
      fetchImpl: (async () => {
        throw new Error('ECONNRESET');
      }) as typeof fetch,
    });
    const rNet = await clientNet.fetchOrderById('ord_net');
    assert.equal(rNet.ok, false);
  });

  it('11. Rejeita carteira de destino não autorizada, contrato falso e rede não autorizada (HTTP 422)', async () => {
    const fs = setupDb();
    const deps = {
      db: fs.asAdapter(),
      fieldValue: fs.fieldValue,
      timestampFromMillis: fs.timestampFromMillis,
      isProduction: true,
    };

    const badWallet = await settleTransakOrder(deps, {
      order: makeOrder({ id: 'ord_bad_wallet', walletAddress: '0x9999999999999999999999999999999999999999' }),
      source: 'webhook',
    });
    assert.equal(badWallet.ok, false);
    assert.equal(badWallet.httpStatus, 422);
    assert.equal(badWallet.credited, false);

    const badContract = await settleTransakOrder(deps, {
      order: makeOrder({ id: 'ord_bad_contract', contractAddress: '0xdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef' }),
      source: 'webhook',
    });
    assert.equal(badContract.ok, false);
    assert.equal(badContract.httpStatus, 422);
    assert.equal(badContract.credited, false);

    const badNet = await settleTransakOrder(deps, {
      order: makeOrder({ id: 'ord_bad_net', network: 'arbitrum' }),
      source: 'webhook',
    });
    assert.equal(badNet.ok, false);
    assert.equal(badNet.httpStatus, 422);
    assert.equal(badNet.credited, false);

    assert.equal(fs.getDocData('users', 'user_alice')!.balanceUsdt, 10);
  });

  it('12. Reconciliação deteta PAID_WITHOUT_CREDIT, CREDIT_WITHOUT_PAYMENT, AMOUNT_MISMATCH, LEDGER_MISSING e suporta autoSettle', async () => {
    const fs = setupDb();

    // Local credit sem pagamento na API Transak
    fs.seed('transactions', 'transak_ord_ghost', {
      ownerId: 'user_alice',
      provider: 'TRANSAK',
      externalOrderId: 'ord_ghost',
      asset: 'USDT',
      amount: 100,
      status: 'completed',
    });
    fs.seed('ledgerEntries', 'transak_ord_ghost', {
      ownerId: 'user_alice',
      channel: 'TRANSAK_CARD',
      referenceId: 'transak_ord_ghost',
      asset: 'USDT',
      amount: 100,
    });

    // Divergência de montante + ledger em falta
    fs.seed('transactions', 'transak_ord_mismatch', {
      ownerId: 'user_alice',
      provider: 'TRANSAK',
      externalOrderId: 'ord_mismatch',
      asset: 'USDC',
      amount: 40,
      status: 'completed',
    });

    const remoteOrders = [
      {
        id: 'ord_uncredited',
        partnerCustomerId: 'user_alice',
        status: 'COMPLETED',
        cryptoCurrency: 'USDT',
        cryptoAmount: 20,
        fiatCurrency: 'USD',
        fiatAmount: 21,
        fiatAmountInUsd: 21,
        network: 'polygon',
        walletAddress: WALLETS.polygon,
        contractAddress: OFFICIAL_MAINNET_CONTRACTS.polygon.USDT![0],
        transactionHash: '0xuncredited_tx_01',
        completedAt: '2026-12-26T10:02:00.000Z',
      },
      {
        id: 'ord_mismatch',
        partnerCustomerId: 'user_alice',
        status: 'COMPLETED',
        cryptoCurrency: 'USDC',
        cryptoAmount: 45,
        fiatCurrency: 'USD',
        fiatAmount: 46,
        fiatAmountInUsd: 46,
        network: 'polygon',
        walletAddress: WALLETS.polygon,
        contractAddress: OFFICIAL_MAINNET_CONTRACTS.polygon.USDC![0],
        transactionHash: '0xmismatch_tx_01',
        completedAt: '2026-12-26T10:03:00.000Z',
      },
    ];

    const mockClient = createTransakApiClient({
      apiKey: 'k',
      apiSecret: 's',
      isProduction: true,
      fetchImpl: (async (url: string | URL | Request) => {
        const u = String(url);
        if (u.includes('refresh-token')) {
          return new Response(JSON.stringify({ data: { accessToken: 'tok_rec' } }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ data: remoteOrders }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }) as typeof fetch,
    });

    const report = await reconcileTransakOrders({
      db: fs.asAdapter(),
      fieldValue: fs.fieldValue,
      timestampFromMillis: fs.timestampFromMillis,
      isProduction: true,
      transakClient: mockClient,
      autoSettle: true,
    });

    assert.equal(report.ok, true);
    assert.ok(report.paidWithoutCredit.includes('ord_uncredited'));
    assert.ok(report.autoSettledOrderIds.includes('ord_uncredited'));
    assert.ok(report.creditWithoutPayment.includes('ord_ghost'));
    assert.ok(report.divergences.some((d) => d.orderId === 'ord_mismatch' && d.kind === 'AMOUNT_MISMATCH'));
    assert.ok(report.divergences.some((d) => d.orderId === 'ord_mismatch' && d.kind === 'LEDGER_MISSING'));
    assert.equal(fs.getDocData('users', 'user_alice')!.balanceUsdt, 30); // 10 inicial + 20 autoSettled
  });

  const makeDeps = (db: InMemoryFirestore, isProduction: boolean) => ({
    db: db.asAdapter(),
    fieldValue: db.fieldValue,
    timestampFromMillis: db.timestampFromMillis,
    isProduction,
  });

  it('13. STAGING 3DS2 Insufficient balance: estado FAILED, motivo sanitizado, zero saldo, zero ledger, zero quarentena, auditLog deduplicado', async () => {
    const db = setupDb({ quarantineEnabled: true, thresholdUsd: 50, quarantineHours: 24 });
    const order = makeOrder({
      id: 'ord_stg_3ds_insuff',
      status: 'FAILED',
      fiatAmount: 250,
      fiatAmountInUsd: 250,
      cryptoAmount: 242,
      paymentOptionId: 'credit_debit_card',
      statusReason: 'Insufficient balance',
    });

    const webhookRes = await settleTransakOrder(makeDeps(db, false), {
      order,
      source: 'webhook',
    });
    const uiConfirmRes = await settleTransakOrder(makeDeps(db, false), {
      order,
      source: 'confirm_order',
      requireOwnerUid: 'user_alice',
    });

    assert.equal(webhookRes.ok, true);
    assert.equal(webhookRes.credited, false);
    assert.equal(webhookRes.completed, false);
    assert.equal(webhookRes.quarantined, false);
    assert.equal(webhookRes.status, 'failed');
    assert.equal(webhookRes.transakStatus, 'FAILED');
    assert.equal(webhookRes.failureReason, 'Insufficient balance');
    assert.match(webhookRes.message, /saldo insuficiente/i);

    assert.equal(uiConfirmRes.credited, false);
    assert.equal(uiConfirmRes.status, 'failed');

    const alice = db.getDocData('users', 'user_alice')!;
    assert.equal(alice.balanceUsdt, 10);
    assert.equal(alice.balanceUsdc, 5);
    assert.equal(alice.reservedUsdt, 0);
    assert.equal(alice.reservedUsdc, 0);

    assert.equal(db.listCollection('ledgerEntries').length, 0);
    const notifs = db.listCollection('notifications');
    assert.equal(notifs.length, 1);
    const failNotif = db.getDocData('notifications', 'notif_tx_ord_stg_3ds_insuff_failed')!;
    assert.ok(failNotif);
    assert.equal(failNotif.id, 'notif_tx_ord_stg_3ds_insuff_failed');
    assert.equal(failNotif.ownerId, 'user_alice');
    assert.equal(failNotif.userId, undefined);
    assert.equal(failNotif.read, false);
    assert.equal(failNotif.status, 'failed');
    assert.equal(failNotif.transactionId, 'transak_ord_stg_3ds_insuff');
    assert.equal(failNotif.failureReason, 'Insufficient balance');
    assert.match(failNotif.title, /Saldo Insuficiente/i);
    assert.match(failNotif.message, /Insufficient balance/i);

    assert.equal(db.getDocData('transakOrders', 'ord_stg_3ds_insuff')!.failureReason, 'Insufficient balance');
    assert.equal(db.getDocData('transakOrders', 'ord_stg_3ds_insuff')!.quarantined, false);
    assert.equal(db.getDocData('transactions', 'transak_ord_stg_3ds_insuff')!.status, 'failed');

    const failedAudits = db
      .listCollection('auditLogs')
      .filter((a) => a.data.action === 'TRANSAK_ORDER_FAILED' && a.data.orderId === 'ord_stg_3ds_insuff');
    assert.equal(failedAudits.length, 1);
  });

  it('14. Sanitização de logs de falha remove PAN, CVV, validade e tokens mantendo o motivo', () => {
    const raw =
      'Insufficient balance on card 4242 4242 4242 4242 cvv 999 exp 12/29 token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcDEF123456';
    const cleaned = sanitizeFailureReason(raw);
    assert.equal(cleaned.includes('4242'), false);
    assert.equal(cleaned.includes('999'), false);
    assert.equal(cleaned.includes('12/29'), false);
    assert.equal(cleaned.includes('eyJ'), false);
    assert.match(cleaned, /Insufficient balance/i);
    assert.match(cleaned, /CARD_REDACTED/);
  });

  it('15. Evento atrasado PROCESSING/PENDING nunca reverte ordem terminal FAILED nem credita saldo', async () => {
    const db = setupDb({ quarantineEnabled: true, thresholdUsd: 50, quarantineHours: 24 });
    await settleTransakOrder(makeDeps(db, false), {
      order: makeOrder({ id: 'ord_stg_term', status: 'FAILED', statusReason: 'Card declined' }),
      source: 'webhook',
    });

    const staleRes = await settleTransakOrder(makeDeps(db, false), {
      order: makeOrder({ id: 'ord_stg_term', status: 'PROCESSING' }),
      source: 'webhook',
    });

    assert.equal(staleRes.credited, false);
    assert.equal(staleRes.status, 'failed');
    assert.equal(staleRes.alreadyProcessed, true);
    assert.equal(db.getDocData('transakOrders', 'ord_stg_term')!.status, 'failed');
    assert.equal(db.listCollection('ledgerEntries').length, 0);
    assert.equal(db.getDocData('users', 'user_alice')!.balanceUsdt, 10);
  });

  it('16. Reconciliação com autoSettle=true nunca transforma ordens FAILED/CANCELLED/EXPIRED em pagas ou em quarentena', async () => {
    const db = setupDb({ quarantineEnabled: true, thresholdUsd: 50, quarantineHours: 24 });
    const remoteOrders = [
      {
        id: 'ord_rec_failed',
        partnerCustomerId: 'user_alice',
        status: 'FAILED',
        statusReason: 'Insufficient balance',
        cryptoCurrency: 'USDT',
        cryptoAmount: 300,
        fiatAmount: 310,
        fiatAmountInUsd: 310,
        network: 'polygon',
        walletAddress: WALLETS.polygon,
      },
      {
        id: 'ord_rec_cancelled',
        partnerCustomerId: 'user_alice',
        status: 'CANCELLED',
        cryptoCurrency: 'USDT',
        cryptoAmount: 200,
        fiatAmount: 205,
        fiatAmountInUsd: 205,
        network: 'polygon',
        walletAddress: WALLETS.polygon,
      },
    ];

    const mockClient = createTransakApiClient({
      apiKey: 'k',
      apiSecret: 's',
      isProduction: false,
      fetchImpl: (async (url: string | URL | Request) => {
        const u = String(url);
        if (u.includes('refresh-token')) {
          return new Response(JSON.stringify({ data: { accessToken: 'tok_stg' } }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ data: remoteOrders }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }) as typeof fetch,
    });

    const report = await reconcileTransakOrders({
      db: db.asAdapter(),
      fieldValue: db.fieldValue,
      timestampFromMillis: db.timestampFromMillis,
      isProduction: false,
      transakClient: mockClient,
      autoSettle: true,
    });

    assert.equal(report.autoSettledOrderIds.length, 0);
    assert.ok(report.rejectedOrderIds.includes('ord_rec_failed'));
    assert.ok(report.rejectedOrderIds.includes('ord_rec_cancelled'));
    assert.equal(db.getDocData('users', 'user_alice')!.balanceUsdt, 10);
    assert.equal(db.getDocData('users', 'user_alice')!.reservedUsdt, 0);
    assert.equal(db.listCollection('ledgerEntries').length, 0);
  });

  it('17. Nova tentativa após FAILED (com novo orderId COMPLETED) credita exatamente 1x sem duplicar ordem falhada', async () => {
    const db = setupDb({ quarantineEnabled: false });
    const failed = await settleTransakOrder(makeDeps(db, false), {
      order: makeOrder({
        id: 'ord_retry_fail_1',
        status: 'FAILED',
        cryptoAmount: 50,
        statusReason: 'Insufficient balance',
      }),
      source: 'confirm_order',
      requireOwnerUid: 'user_alice',
    });
    assert.equal(failed.credited, false);
    assert.equal(db.getDocData('users', 'user_alice')!.balanceUsdt, 10);

    const retryOk = await settleTransakOrder(makeDeps(db, false), {
      order: makeOrder({
        id: 'ord_retry_ok_2',
        status: 'COMPLETED',
        cryptoAmount: 50,
      }),
      source: 'confirm_order',
      requireOwnerUid: 'user_alice',
    });
    const retryDup = await settleTransakOrder(makeDeps(db, false), {
      order: makeOrder({
        id: 'ord_retry_ok_2',
        status: 'COMPLETED',
        cryptoAmount: 50,
      }),
      source: 'webhook',
    });

    assert.equal(retryOk.credited, true);
    assert.equal(retryDup.credited, false);
    assert.equal(retryDup.alreadyProcessed, true);
    assert.equal(db.getDocData('users', 'user_alice')!.balanceUsdt, 60);
    assert.equal(db.getDocData('transakOrders', 'ord_retry_fail_1')!.status, 'failed');
    assert.equal(db.getDocData('transakOrders', 'ord_retry_ok_2')!.status, 'completed');
    assert.equal(db.listCollection('ledgerEntries').length, 1);
  });

  it('18. Pagamento COMPLETED via Apple Pay preserva paymentOptionId e method=apple_pay', async () => {
    const db = setupDb({ quarantineEnabled: false });
    const res = await settleTransakOrder(makeDeps(db, false), {
      order: makeOrder({
        id: 'ord_apple_pay_1',
        status: 'COMPLETED',
        cryptoCurrency: 'USDC',
        cryptoAmount: 45,
        paymentOptionId: 'apple_pay',
        contractAddress: OFFICIAL_MAINNET_CONTRACTS.polygon.USDC![0],
      }),
      source: 'webhook',
    });

    assert.equal(res.credited, true);
    assert.equal(res.paymentOptionId, 'apple_pay');
    assert.equal(db.getDocData('transakOrders', 'ord_apple_pay_1')!.method, 'apple_pay');
    assert.equal(db.getDocData('transactions', 'transak_ord_apple_pay_1')!.method, 'apple_pay');
    assert.equal(db.getDocData('transactions', 'transak_ord_apple_pay_1')!.paymentOptionId, 'apple_pay');
    assert.equal(db.getDocData('users', 'user_alice')!.balanceUsdc, 50); // 5 + 45 USDC
    assert.equal(db.getDocData('users', 'user_alice')!.balanceUsdt, 10); // USDT intocado
  });

  it('19. Verificação estática PCI/3DS2/Apple Pay em DepositView.tsx e create-session', () => {
    const root = process.cwd();
    const deposit = fs.readFileSync(path.join(root, 'src/components/views/DepositView.tsx'), 'utf8');
    assert.equal(
      deposit.includes('allow="camera; microphone; payment; accelerometer; gyroscope; magnetometer"'),
      true,
      'iframe deve incluir permissões oficiais Transak para Apple Pay e 3DS2',
    );
    assert.equal(/name=["']?(cvv|cvc|cardNumber|pan)["']?/i.test(deposit), false, 'nunca recolher PAN/CVV');
    assert.equal(deposit.includes('ApplePaySession'), true, 'Apple Pay só deve aparecer via deteção real do dispositivo');
    assert.equal(deposit.includes('TRANSAK_ORDER_FAILED'), true);
    assert.equal(deposit.includes('TRANSAK_ORDER_CANCELLED'), true);
    assert.equal(deposit.includes('TRANSAK_ORDER_CREATED'), true);
    assert.equal(deposit.includes('TRANSAK_WIDGET_CLOSE'), true);

    const serverSource = fs.readFileSync(path.join(root, 'server.ts'), 'utf8');
    const createSessionStart = serverSource.indexOf("app.post('/api/transak/create-session'");
    const createSessionEnd = serverSource.indexOf("app.post('/api/transak/register-webhook'");
    const createSession = serverSource.slice(createSessionStart, createSessionEnd);
    assert.equal(createSession.includes('defaultPaymentMethod'), true);
    assert.equal(createSession.includes("productsAvailed: 'BUY'"), true);
    // Ensure we never hard-lock paymentMethod so user can switch Apple Pay <-> Card inside Transak
    assert.equal(/^\s*paymentMethod\s*:/m.test(createSession), false);
  });

  it('20. STAGING PAYMENT_FAILED / Cartão recusado e falha 3D-Secure geram notificação legível sem crédito nem ledger', async () => {
    const db = setupDb({ quarantineEnabled: true, thresholdUsd: 50, quarantineHours: 24 });

    const cardDeclined = await settleTransakOrder(makeDeps(db, false), {
      order: makeOrder({
        id: 'ord_pay_declined_1',
        status: 'PAYMENT_FAILED',
        fiatAmount: 120,
        fiatAmountInUsd: 120,
        cryptoAmount: 116,
        statusReason: 'Card declined - Do not honor',
      }),
      source: 'webhook',
    });

    assert.equal(cardDeclined.ok, true);
    assert.equal(cardDeclined.credited, false);
    assert.equal(cardDeclined.status, 'failed');
    assert.equal(cardDeclined.transakStatus, 'PAYMENT_FAILED');
    assert.match(cardDeclined.message, /recusado/i);

    const n1 = db.getDocData('notifications', 'notif_tx_ord_pay_declined_1_failed')!;
    assert.ok(n1);
    assert.equal(n1.ownerId, 'user_alice');
    assert.equal(n1.userId, undefined);
    assert.equal(n1.transakStatus, 'PAYMENT_FAILED');
    assert.match(n1.title, /Pagamento Recusado/i);
    assert.match(n1.message, /Do not honor/i);

    const fail3ds = await settleTransakOrder(makeDeps(db, false), {
      order: makeOrder({
        id: 'ord_pay_3ds_2',
        status: 'FAILED',
        statusReason: '3DS authentication failed',
      }),
      source: 'webhook',
    });

    assert.equal(fail3ds.credited, false);
    assert.equal(fail3ds.status, 'failed');
    const n2 = db.getDocData('notifications', 'notif_tx_ord_pay_3ds_2_failed')!;
    assert.ok(n2);
    assert.match(n2.title, /3D-Secure/i);
    assert.equal(db.getDocData('users', 'user_alice')!.balanceUsdt, 10);
    assert.equal(db.getDocData('users', 'user_alice')!.reservedUsdt, 0);
    assert.equal(db.listCollection('ledgerEntries').length, 0);
  });

  it('21. Ciclo completo PENDING -> PROCESSING -> COMPLETED + deduplicação de notificações repetidas', async () => {
    const db = setupDb({ quarantineEnabled: false });
    const deps = makeDeps(db, false);

    // 1) AWAITING_PAYMENT_FROM_USER -> pending (sem crédito)
    const pendingRes = await settleTransakOrder(deps, {
      order: makeOrder({ id: 'ord_life_01', status: 'AWAITING_PAYMENT_FROM_USER', cryptoAmount: 30 }),
      source: 'webhook',
    });
    assert.equal(pendingRes.status, 'pending');
    assert.equal(pendingRes.credited, false);
    assert.equal(db.getDocData('users', 'user_alice')!.balanceUsdt, 10);

    // 2) PROCESSING repetido 2x -> apenas 1 notificação de processamento, zero crédito
    await settleTransakOrder(deps, {
      order: makeOrder({ id: 'ord_life_01', status: 'PROCESSING', cryptoAmount: 30 }),
      source: 'webhook',
    });
    await settleTransakOrder(deps, {
      order: makeOrder({ id: 'ord_life_01', status: 'PROCESSING', cryptoAmount: 30 }),
      source: 'confirm_order',
      requireOwnerUid: 'user_alice',
    });
    assert.equal(db.getDocData('users', 'user_alice')!.balanceUsdt, 10);
    assert.equal(
      db.listCollection('notifications').filter((n) => n.id === 'notif_tx_ord_life_01_processing').length,
      1,
    );

    // 3) Concorrência webhook + confirm_order ao atingir COMPLETED -> 1 crédito e 1 notificação completed
    const [c1, c2] = await Promise.all([
      settleTransakOrder(deps, {
        order: makeOrder({ id: 'ord_life_01', status: 'COMPLETED', cryptoAmount: 30 }),
        source: 'webhook',
      }),
      settleTransakOrder(deps, {
        order: makeOrder({ id: 'ord_life_01', status: 'COMPLETED', cryptoAmount: 30 }),
        source: 'confirm_order',
        requireOwnerUid: 'user_alice',
      }),
    ]);
    assert.equal([c1, c2].filter((r) => r.credited).length, 1);
    assert.equal(db.getDocData('users', 'user_alice')!.balanceUsdt, 40);

    // Simula leitura pelo utilizador e garante que novo webhook duplicado não repõe read: false
    db.seed('notifications', 'notif_tx_ord_life_01_completed', {
      ...db.getDocData('notifications', 'notif_tx_ord_life_01_completed')!,
      read: true,
    });
    await settleTransakOrder(deps, {
      order: makeOrder({ id: 'ord_life_01', status: 'COMPLETED', cryptoAmount: 30 }),
      source: 'webhook',
    });
    assert.equal(db.getDocData('notifications', 'notif_tx_ord_life_01_completed')!.read, true);
    assert.equal(db.listCollection('notifications').length, 3); // pending + processing + completed (exatamente 1 por estágio)
  });

  it('22. Conformidade das notificações com firestore.rules e integração do Centro de Notificações na UI', () => {
    const root = process.cwd();
    const rules = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
    assert.equal(rules.includes('function isValidNotification(data)'), true);
    assert.equal(rules.includes('transactionId'), true);
    assert.equal(rules.includes('failureReason'), true);
    assert.equal(rules.includes("'expired'"), true);

    const appTsx = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
    assert.equal(appTsx.includes("activeView === 'notifications'"), true);
    assert.equal(appTsx.includes('NotificationsView'), true);

    const layoutTsx = fs.readFileSync(path.join(root, 'src/components/DashboardLayout.tsx'), 'utf8');
    assert.equal(layoutTsx.includes("id: 'notifications'"), true);
    assert.equal(layoutTsx.includes('Abrir Centro de notificações'), true);

    const notifView = fs.readFileSync(path.join(root, 'src/components/views/NotificationsView.tsx'), 'utf8');
    assert.equal(notifView.includes('Centro de Notificações'), true);
    assert.equal(notifView.includes('Marcar todas como lidas'), true);
  });

  it('23. Estados ON_HOLD_PENDING_DELIVERY_FROM_TRANSAK, under_review e PENDING_DELIVERY_FROM_TRANSAK NUNCA creditam nem bloqueiam posterior COMPLETED', async () => {
    const db = setupDb({ quarantineEnabled: false });
    const deps = makeDeps(db, true);

    const holdStates: Array<{ status: string; expectedLocal: string }> = [
      { status: 'ORDER_CREATED', expectedLocal: 'pending' },
      { status: 'AWAITING_PAYMENT_FROM_USER', expectedLocal: 'pending' },
      { status: 'PAYMENT_DONE_MARKED_BY_USER', expectedLocal: 'processing' },
      { status: 'ORDER_PAYMENT_VERIFYING', expectedLocal: 'processing' },
      { status: 'PENDING_DELIVERY_FROM_TRANSAK', expectedLocal: 'processing' },
      { status: 'ON_HOLD_PENDING_DELIVERY_FROM_TRANSAK', expectedLocal: 'under_review' },
      { status: 'UNDER_REVIEW', expectedLocal: 'under_review' },
      { status: 'ORDER_UNDER_REVIEW', expectedLocal: 'under_review' },
      { status: 'PENDING_REVIEW', expectedLocal: 'under_review' },
    ];

    for (const item of holdStates) {
      const id = `ord_hold_${item.status.toLowerCase()}`;
      const res = await settleTransakOrder(deps, {
        order: makeOrder({ id, status: item.status, cryptoAmount: 25 }),
        source: 'webhook',
      });
      assert.equal(res.ok, true);
      assert.equal(res.completed, false, `${item.status} nunca deve ser completed`);
      assert.equal(res.credited, false, `${item.status} nunca deve creditar`);
      assert.equal(res.quarantined, false, `${item.status} pré-entrega não pode marcar quarentena`);
      assert.equal(res.status, item.expectedLocal);
      assert.equal(db.getDocData('ledgerEntries', `transak_${id}`), undefined);
    }

    assert.equal(db.getDocData('users', 'user_alice')!.balanceUsdt, 10);

    // Ordem que esteve em ON_HOLD_PENDING_DELIVERY_FROM_TRANSAK deve liquidar normalmente ao atingir COMPLETED + hash
    const released = await settleTransakOrder(deps, {
      order: makeOrder({
        id: 'ord_hold_on_hold_pending_delivery_from_transak',
        status: 'COMPLETED',
        cryptoAmount: 25,
        transactionHash: '0xreleased_after_hold_01',
        completedAt: '2026-12-26T12:00:00.000Z',
      }),
      source: 'webhook',
    });
    assert.equal(released.ok, true);
    assert.equal(released.completed, true);
    assert.equal(released.credited, true);
    assert.equal(db.getDocData('users', 'user_alice')!.balanceUsdt, 35);
    assert.ok(db.getDocData('ledgerEntries', 'transak_ord_hold_on_hold_pending_delivery_from_transak'));
  });

  it('24. Bloqueia crédito se COMPLETED não trouxer prova de entrega (transactionHash/transactionLink ou isDelivered=false)', async () => {
    const db = setupDb({ quarantineEnabled: false });
    const deps = makeDeps(db, true);

    // 24a: COMPLETED sem hash nem transactionLink -> HTTP 422 ASSET_DELIVERY_NOT_CONFIRMED, zero crédito
    const noHash = await settleTransakOrder(deps, {
      order: makeOrder({
        id: 'ord_nodelivery_01',
        status: 'COMPLETED',
        transactionHash: '',
        transactionLink: '',
        cryptoAmount: 40,
      }),
      source: 'webhook',
    });
    assert.equal(noHash.ok, false);
    assert.equal(noHash.httpStatus, 422);
    assert.equal(noHash.credited, false);
    assert.equal(noHash.completed, false);
    assert.equal(noHash.validationErrorCode, 'ASSET_DELIVERY_NOT_CONFIRMED');
    assert.equal(db.getDocData('users', 'user_alice')!.balanceUsdt, 10);
    assert.equal(db.getDocData('ledgerEntries', 'transak_ord_nodelivery_01'), undefined);
    assert.equal(db.getDocData('transakOrders', 'ord_nodelivery_01')!.credited, false);
    assert.equal(db.getDocData('transakOrders', 'ord_nodelivery_01')!.deliveryConfirmed, false);

    // 24b: isDelivered=false -> rejeitado mesmo com hash
    const notDeliveredFlag = await settleTransakOrder(deps, {
      order: makeOrder({
        id: 'ord_nodelivery_02',
        status: 'COMPLETED',
        isDelivered: false,
        deliveryStatus: 'PENDING',
        transactionHash: '0xpending_delivery',
        cryptoAmount: 40,
      }),
      source: 'confirm_order',
      requireOwnerUid: 'user_alice',
    });
    assert.equal(notDeliveredFlag.ok, false);
    assert.equal(notDeliveredFlag.validationErrorCode, 'ASSET_DELIVERY_NOT_CONFIRMED');
    assert.equal(notDeliveredFlag.credited, false);

    // 24c: Quando a Transak entrega posteriormente com transactionHash válido, liquida e credita 1x
    const settledLater = await settleTransakOrder(deps, {
      order: makeOrder({
        id: 'ord_nodelivery_01',
        status: 'COMPLETED',
        transactionHash: '0xdelivered_confirmed_hash_99',
        completedAt: '2026-12-26T12:15:00.000Z',
        cryptoAmount: 40,
      }),
      source: 'reconciliation',
    });
    assert.equal(settledLater.ok, true);
    assert.equal(settledLater.credited, true);
    assert.equal(settledLater.completed, true);
    assert.equal(db.getDocData('users', 'user_alice')!.balanceUsdt, 50);
    assert.ok(db.getDocData('ledgerEntries', 'transak_ord_nodelivery_01'));
  });

  it('25. REFUNDED (antes e após liquidação) preserva integralmente transações e ledger sem apagar histórico', async () => {
    const db = setupDb({ quarantineEnabled: false });
    const deps = makeDeps(db, true);

    // 25a: REFUNDED antes de qualquer crédito
    const preRefund = await settleTransakOrder(deps, {
      order: makeOrder({
        id: 'ord_refund_pre',
        status: 'REFUNDED',
        cryptoAmount: 30,
        statusReason: 'Refunded prior to crypto delivery',
        updatedAt: '2026-12-26T11:00:00.000Z',
      }),
      source: 'webhook',
    });
    assert.equal(preRefund.ok, true);
    assert.equal(preRefund.status, 'refunded');
    assert.equal(preRefund.credited, false);
    assert.equal(db.getDocData('users', 'user_alice')!.balanceUsdt, 10);
    assert.equal(db.getDocData('transakOrders', 'ord_refund_pre')!.status, 'refunded');
    assert.equal(db.getDocData('transactions', 'transak_ord_refund_pre')!.status, 'refunded');
    assert.ok(db.getDocData('notifications', 'notif_tx_ord_refund_pre_refunded'));

    // 25b: Ordem liquidada (COMPLETED) que posteriormente recebe REFUNDED
    const okSettle = await settleTransakOrder(deps, {
      order: makeOrder({
        id: 'ord_refund_post',
        status: 'COMPLETED',
        cryptoAmount: 20,
        completedAt: '2026-12-26T11:05:00.000Z',
      }),
      source: 'webhook',
    });
    assert.equal(okSettle.credited, true);
    assert.equal(db.getDocData('users', 'user_alice')!.balanceUsdt, 30);

    const postRefund = await settleTransakOrder(deps, {
      order: makeOrder({
        id: 'ord_refund_post',
        status: 'REFUNDED',
        cryptoAmount: 20,
        statusReason: 'Chargeback / Refund issued',
        updatedAt: '2026-12-26T13:00:00.000Z',
      }),
      source: 'webhook',
    });
    assert.equal(postRefund.ok, true);
    assert.equal(postRefund.status, 'refunded');
    assert.equal(postRefund.transakStatus, 'REFUNDED');
    assert.equal(postRefund.credited, false);

    // Histórico financeiro intacto (ledgerEntries + transactions mantidos)
    const txDoc = db.getDocData('transactions', 'transak_ord_refund_post')!;
    const ledgerDoc = db.getDocData('ledgerEntries', 'transak_ord_refund_post')!;
    const orderDoc = db.getDocData('transakOrders', 'ord_refund_post')!;
    assert.ok(txDoc);
    assert.ok(ledgerDoc);
    assert.equal(txDoc.status, 'refunded');
    assert.equal(txDoc.refundedAfterSettlement, true);
    assert.equal(orderDoc.refundedAfterSettlement, true);
    assert.equal(orderDoc.refundAdjustmentPending, true);
    assert.ok(db.getDocData('notifications', 'notif_tx_ord_refund_post_refunded'));
    assert.ok(
      db.listCollection('auditLogs').some(
        (l) => l.data.action === 'TRANSAK_ORDER_REFUNDED_AFTER_CREDIT' && l.data.orderId === 'ord_refund_post',
      ),
    );

    // Replay tardio de COMPLETED após REFUNDED nunca volta a creditar nem reverte estado refunded
    const lateCompleted = await settleTransakOrder(deps, {
      order: makeOrder({
        id: 'ord_refund_post',
        status: 'COMPLETED',
        cryptoAmount: 20,
        completedAt: '2026-12-26T11:05:00.000Z',
      }),
      source: 'webhook',
    });
    assert.equal(lateCompleted.credited, false);
    assert.equal(lateCompleted.status, 'refunded');
    assert.equal(db.getDocData('transactions', 'transak_ord_refund_post')!.status, 'refunded');
  });

  it('26. Eventos antigos ou fora de ordem nunca revertem estados mais recentes nem reabrem ordens terminais', async () => {
    const db = setupDb({ quarantineEnabled: false });
    const deps = makeDeps(db, true);

    // Avança para PROCESSING -> ON_HOLD_PENDING_DELIVERY_FROM_TRANSAK (under_review)
    await settleTransakOrder(deps, {
      order: makeOrder({
        id: 'ord_mono_01',
        status: 'PROCESSING',
        updatedAt: '2026-12-26T10:05:00.000Z',
      }),
      source: 'webhook',
    });
    await settleTransakOrder(deps, {
      order: makeOrder({
        id: 'ord_mono_01',
        status: 'ON_HOLD_PENDING_DELIVERY_FROM_TRANSAK',
        updatedAt: '2026-12-26T10:10:00.000Z',
      }),
      source: 'webhook',
    });
    assert.equal(db.getDocData('transakOrders', 'ord_mono_01')!.status, 'under_review');

    // Evento atrasado ORDER_CREATED e PROCESSING devem ser ignorados pelo guarda monotónico
    const staleCreated = await settleTransakOrder(deps, {
      order: makeOrder({
        id: 'ord_mono_01',
        status: 'ORDER_CREATED',
        createdAt: '2026-12-26T10:00:00.000Z',
        updatedAt: '2026-12-26T10:01:00.000Z',
      }),
      source: 'webhook',
    });
    assert.equal(staleCreated.status, 'under_review');
    assert.equal(db.getDocData('transakOrders', 'ord_mono_01')!.status, 'under_review');

    const staleProc = await settleTransakOrder(deps, {
      order: makeOrder({
        id: 'ord_mono_01',
        status: 'PROCESSING',
        updatedAt: '2026-12-26T10:05:00.000Z',
      }),
      source: 'webhook',
    });
    assert.equal(staleProc.status, 'under_review');
    assert.equal(db.getDocData('transakOrders', 'ord_mono_01')!.status, 'under_review');

    // Ordem terminal EXPIRED nunca pode ser revertida por COMPLETED tardio
    await settleTransakOrder(deps, {
      order: makeOrder({
        id: 'ord_mono_exp',
        status: 'EXPIRED',
        updatedAt: '2026-12-26T10:30:00.000Z',
      }),
      source: 'webhook',
    });
    const lateCompleteOnExpired = await settleTransakOrder(deps, {
      order: makeOrder({
        id: 'ord_mono_exp',
        status: 'COMPLETED',
        cryptoAmount: 90,
        completedAt: '2026-12-26T10:20:00.000Z',
      }),
      source: 'webhook',
    });
    assert.equal(lateCompleteOnExpired.credited, false);
    assert.equal(lateCompleteOnExpired.status, 'expired');
    assert.equal(db.getDocData('users', 'user_alice')!.balanceUsdt, 10);
  });

  it('27. Reconciliação recupera webhooks não recebidos (pending/processing/under_review) e sincroniza estados remotos', async () => {
    const db = setupDb({ quarantineEnabled: false });

    // Ordem ficou presa em under_review local porque o webhook COMPLETED não chegou
    db.seed('transakOrders', 'ord_missed_wh_01', {
      orderId: 'ord_missed_wh_01',
      ownerId: 'user_alice',
      status: 'under_review',
      transakStatus: 'ON_HOLD_PENDING_DELIVERY_FROM_TRANSAK',
      asset: 'USDT',
      cryptoAmount: 55,
      fiatAmountInUsd: 56,
      credited: false,
      quarantined: false,
    });
    db.seed('transactions', 'transak_ord_missed_wh_01', {
      ownerId: 'user_alice',
      provider: 'TRANSAK',
      externalOrderId: 'ord_missed_wh_01',
      status: 'under_review',
      asset: 'USDT',
      amount: 55,
    });

    // Ordem ficou em processing local mas na Transak passou a REFUNDED sem webhook
    db.seed('transakOrders', 'ord_missed_ref_02', {
      orderId: 'ord_missed_ref_02',
      ownerId: 'user_alice',
      status: 'processing',
      transakStatus: 'PROCESSING',
      asset: 'USDT',
      cryptoAmount: 20,
      fiatAmountInUsd: 21,
      credited: false,
      quarantined: false,
    });
    db.seed('transactions', 'transak_ord_missed_ref_02', {
      ownerId: 'user_alice',
      provider: 'TRANSAK',
      externalOrderId: 'ord_missed_ref_02',
      status: 'processing',
      asset: 'USDT',
      amount: 20,
    });

    const remoteById: Record<string, Record<string, any>> = {
      ord_missed_wh_01: {
        id: 'ord_missed_wh_01',
        partnerCustomerId: 'user_alice',
        status: 'COMPLETED',
        cryptoCurrency: 'USDT',
        cryptoAmount: 55,
        fiatCurrency: 'USD',
        fiatAmount: 56,
        fiatAmountInUsd: 56,
        network: 'polygon',
        walletAddress: WALLETS.polygon,
        contractAddress: OFFICIAL_MAINNET_CONTRACTS.polygon.USDT![0],
        transactionHash: '0xrecovered_missed_webhook_hash',
        completedAt: '2026-12-26T14:00:00.000Z',
      },
      ord_missed_ref_02: {
        id: 'ord_missed_ref_02',
        partnerCustomerId: 'user_alice',
        status: 'REFUNDED',
        statusReason: 'Issuer refund settled',
        cryptoCurrency: 'USDT',
        cryptoAmount: 20,
        fiatCurrency: 'USD',
        fiatAmount: 21,
        fiatAmountInUsd: 21,
        network: 'polygon',
        walletAddress: WALLETS.polygon,
        updatedAt: '2026-12-26T14:05:00.000Z',
      },
    };

    const mockClient = createTransakApiClient({
      apiKey: 'k',
      apiSecret: 's',
      isProduction: true,
      fetchImpl: (async (url: string | URL | Request) => {
        const u = String(url);
        if (u.includes('refresh-token')) {
          return new Response(JSON.stringify({ data: { accessToken: 'tok_missed' } }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        // Simula listagem vazia para forçar fallback via fetchOrderById individual
        if (u.includes('/orders?')) {
          return new Response(JSON.stringify({ data: [] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        const match = u.match(/\/order\/([^/?]+)/);
        const found = match ? remoteById[match[1]] : undefined;
        return new Response(JSON.stringify({ data: found || null }), {
          status: found ? 200 : 404,
          headers: { 'Content-Type': 'application/json' },
        });
      }) as typeof fetch,
    });

    const report = await reconcileTransakOrders({
      db: db.asAdapter(),
      fieldValue: db.fieldValue,
      timestampFromMillis: db.timestampFromMillis,
      isProduction: true,
      transakClient: mockClient,
      autoSettle: true,
    });

    assert.equal(report.ok, true);
    assert.ok(report.autoSettledOrderIds.includes('ord_missed_wh_01'));
    assert.equal(report.autoSettledOutcomes?.length, 1);
    assert.equal(report.autoSettledOutcomes?.[0].recipientEmail, 'alice@example.com');
    assert.ok(report.syncedStateOrderIds?.includes('ord_missed_ref_02'));
    assert.equal(db.getDocData('users', 'user_alice')!.balanceUsdt, 65); // 10 + 55
    assert.equal(db.getDocData('transakOrders', 'ord_missed_wh_01')!.status, 'completed');
    assert.equal(db.getDocData('transakOrders', 'ord_missed_ref_02')!.status, 'refunded');
    assert.ok(db.getDocData('ledgerEntries', 'transak_ord_missed_wh_01'));
    assert.equal(db.getDocData('ledgerEntries', 'transak_ord_missed_ref_02'), undefined);
  });

  it('28. Verificação estática do Cron GET autoSettle, estados UI, botão Verificar e filtro refunded', () => {
    const root = process.cwd();
    const apiIndex = fs.readFileSync(path.join(root, 'api/index.ts'), 'utf8');
    const serverTs = fs.readFileSync(path.join(root, 'server.ts'), 'utf8');
    const vercelJson = fs.readFileSync(path.join(root, 'vercel.json'), 'utf8');
    const formatTs = fs.readFileSync(path.join(root, 'src/lib/format.ts'), 'utf8');
    const walletsTsx = fs.readFileSync(path.join(root, 'src/components/views/WalletsView.tsx'), 'utf8');
    const adminTsx = fs.readFileSync(path.join(root, 'src/components/views/AdminView.tsx'), 'utf8');

    assert.equal(apiIndex.includes("from '../server.js'"), true);
    assert.equal(serverTs.includes('const isCron = isValidCronBearerHeader(authHeader);'), true);
    assert.equal(serverTs.includes('isCron\n      ? queryAutoSettle !== \'false\''), true);
    assert.equal(serverTs.includes('autoSettledOutcomes: _ignoredOutcomes'), true);
    assert.equal(serverTs.includes("queryAutoSettle !== 'false'"), true);
    assert.equal(vercelJson.includes('/api/transak/reconcile'), true);
    assert.equal(vercelJson.includes('/api/index'), true);
    assert.equal(formatTs.includes('ON_HOLD_PENDING_DELIVERY_FROM_TRANSAK'), true);
    assert.equal(formatTs.includes('PENDING_DELIVERY_FROM_TRANSAK'), true);
    assert.equal(formatTs.includes('REFUNDED'), true);
    assert.equal(walletsTsx.includes('/api/transak/confirm-order'), true);
    assert.equal(adminTsx.includes('<option value="refunded">Reembolsada</option>'), true);
  });

  it('29. STAGING Cenário 1: Pagamento aprovado (COMPLETED + USDT Polygon + delivery hash) credita 1x com EUR preservado', async () => {
    const fs = setupDb();
    fs.seed('users', 'user_stg_eur', {
      uid: 'user_stg_eur',
      name: 'Cliente STG EUR',
      email: 'stg-eur@example.com',
      balanceUsdt: 5,
      balanceAoa: 0,
      role: 'client',
    });

    const res = await settleTransakOrder(
      {
        db: fs.asAdapter(),
        fieldValue: fs.fieldValue,
        timestampFromMillis: fs.timestampFromMillis,
        isProduction: false,
      },
      {
        source: 'confirm_order',
        requireOwnerUid: 'user_stg_eur',
        authorizedWalletsOverride: WALLETS,
        order: normalizeTransakOrder({
          id: 'stg_ord_completed_eur_01',
          partnerCustomerId: 'user_stg_eur',
          status: 'COMPLETED',
          cryptoCurrency: 'USDT',
          cryptoAmount: 98.5,
          fiatCurrency: 'EUR',
          fiatAmount: 100,
          fiatAmountInUsd: 108,
          conversionPrice: 0.985,
          totalFeeInFiat: 1.5,
          network: 'polygon',
          walletAddress: WALLETS.polygon,
          contractAddress: '', // STAGING may omit mainnet USDT contractAddress when isProduction === false
          transactionHash: '0xstg_polygon_completed_hash_01',
          paymentOptionId: 'credit_debit_card',
          completedAt: '2026-12-27T10:00:00.000Z',
        }),
      },
    );

    assert.equal(res.ok, true);
    assert.equal(res.credited, true);
    assert.equal(res.status, 'completed');
    assert.equal(fs.getDocData('users', 'user_stg_eur')!.balanceUsdt, 103.5);
    const txDoc = fs.getDocData('transactions', 'transak_stg_ord_completed_eur_01')!;
    assert.equal(txDoc.status, 'completed');
    assert.equal(txDoc.fromCurrency, 'EUR');
    assert.equal(txDoc.toCurrency, 'USDT');
    assert.equal(txDoc.networkCode, 'POLYGON');
    assert.ok(fs.getDocData('ledgerEntries', 'transak_stg_ord_completed_eur_01'));
    const notif = fs.getDocData('notifications', 'notif_tx_stg_ord_completed_eur_01_completed')!;
    assert.equal(notif.ownerId, 'user_stg_eur');
    assert.equal(notif.status, 'completed');
  });

  it('30. STAGING Cenário 2: Insufficient balance (Insufficient balance / Not sufficient funds / 20051) grava FAILED real e zero crédito', async () => {
    const fs = setupDb();
    fs.seed('users', 'user_stg_insuf', {
      uid: 'user_stg_insuf',
      name: 'Cliente Saldo Insuf',
      email: 'insuf@example.com',
      balanceUsdt: 12,
      balanceAoa: 1000,
      role: 'client',
    });
    fs.seed('users', 'other_user', {
      uid: 'other_user',
      name: 'Outro Cliente',
      email: 'other@example.com',
      balanceUsdt: 50,
    });

    // Test pgResponse.response_summary extraction (Checkout.com 20051 / Not sufficient funds)
    const extracted = resolveTransakFailureReason({
      status: 'FAILED',
      cardPaymentData: {
        pgResponse: { response_summary: '20051 - Not sufficient funds' },
      },
    });
    assert.equal(extracted, '20051 - Not sufficient funds');
    assert.match(describeTransakFailurePt('FAILED', extracted), /saldo insuficiente \(20051 - Not sufficient funds\)/i);

    const res = await settleTransakOrder(
      {
        db: fs.asAdapter(),
        fieldValue: fs.fieldValue,
        timestampFromMillis: fs.timestampFromMillis,
        isProduction: false,
      },
      {
        source: 'webhook',
        authorizedWalletsOverride: WALLETS,
        order: normalizeTransakOrder({
          id: 'stg_ord_insuf_02',
          partnerCustomerId: 'user_stg_insuf',
          status: 'FAILED',
          statusReason: 'Insufficient balance',
          cryptoCurrency: 'USDT',
          cryptoAmount: 95,
          fiatCurrency: 'EUR',
          fiatAmount: 100,
          fiatAmountInUsd: 108,
          network: 'polygon',
          walletAddress: WALLETS.polygon,
          paymentOptionId: 'credit_debit_card',
          updatedAt: '2026-12-27T10:05:00.000Z',
        }),
      },
    );

    assert.equal(res.ok, true);
    assert.equal(res.credited, false);
    assert.equal(res.status, 'failed');
    assert.equal(res.failureReason, 'Insufficient balance');
    assert.match(res.message, /Pagamento recusado por saldo insuficiente \(Insufficient balance\)/);
    assert.equal(fs.getDocData('users', 'user_stg_insuf')!.balanceUsdt, 12);
    assert.equal(fs.getDocData('users', 'other_user')!.balanceUsdt, 50);
    assert.equal(fs.getDocData('ledgerEntries', 'transak_stg_ord_insuf_02'), undefined);

    const tx = fs.getDocData('transactions', 'transak_stg_ord_insuf_02')!;
    assert.equal(tx.status, 'failed');
    assert.equal(tx.failureReason, 'Insufficient balance');
    assert.equal(tx.fromCurrency, 'EUR');

    const notif = fs.getDocData('notifications', 'notif_tx_stg_ord_insuf_02_failed')!;
    assert.equal(notif.ownerId, 'user_stg_insuf');
    assert.equal(notif.failureReason, 'Insufficient balance');
    assert.match(notif.title, /Saldo Insuficiente/);
  });

  it('31. STAGING Cenário 3: Cartão recusado (DECLINED / PAYMENT_FAILED) grava FAILED sem saldo/ledger nem notificação duplicada', async () => {
    const fs = setupDb();
    fs.seed('users', 'user_stg_declined', {
      uid: 'user_stg_declined',
      name: 'Cliente Declined',
      email: 'yourname+failed@example.com',
      balanceUsdt: 0,
    });

    const payloadOrder = normalizeTransakOrder({
      id: 'stg_ord_declined_03',
      partnerCustomerId: 'user_stg_declined',
      status: 'PAYMENT_FAILED',
      declineReason: 'Do not honor - card declined by issuer',
      cryptoCurrency: 'USDT',
      cryptoAmount: 48,
      fiatCurrency: 'EUR',
      fiatAmount: 50,
      network: 'polygon',
      walletAddress: WALLETS.polygon,
      paymentOptionId: 'credit_debit_card',
      updatedAt: '2026-12-27T10:10:00.000Z',
    });

    const deps = {
      db: fs.asAdapter(),
      fieldValue: fs.fieldValue,
      timestampFromMillis: fs.timestampFromMillis,
      isProduction: false,
    };

    const res1 = await settleTransakOrder(deps, {
      source: 'webhook',
      authorizedWalletsOverride: WALLETS,
      order: payloadOrder,
    });
    const res2 = await settleTransakOrder(deps, {
      source: 'confirm_order',
      requireOwnerUid: 'user_stg_declined',
      authorizedWalletsOverride: WALLETS,
      order: payloadOrder,
    });

    assert.equal(res1.status, 'failed');
    assert.equal(res2.status, 'failed');
    assert.equal(res1.credited, false);
    assert.match(res1.message, /Cartão recusado pelo emissor/);
    assert.equal(fs.getDocData('users', 'user_stg_declined')!.balanceUsdt, 0);
    assert.equal(fs.getDocData('ledgerEntries', 'transak_stg_ord_declined_03'), undefined);
    assert.equal(
      fs.listCollection('notifications').filter((d) => d.data.orderId === 'stg_ord_declined_03').length,
      1,
    );
  });

  it('32. STAGING Cenário 4: Falha de autenticação 3D Secure regista FAILED específico sem crédito', async () => {
    const fs = setupDb();
    fs.seed('users', 'user_stg_3ds', {
      uid: 'user_stg_3ds',
      name: 'Cliente 3DS',
      email: '3ds@example.com',
      balanceUsdt: 4,
    });

    const res = await settleTransakOrder(
      {
        db: fs.asAdapter(),
        fieldValue: fs.fieldValue,
        timestampFromMillis: fs.timestampFromMillis,
        isProduction: false,
      },
      {
        source: 'confirm_order',
        requireOwnerUid: 'user_stg_3ds',
        authorizedWalletsOverride: WALLETS,
        order: normalizeTransakOrder({
          id: 'stg_ord_3ds_fail_04',
          partnerCustomerId: 'user_stg_3ds',
          status: 'FAILED',
          statusReason: '3DS authentication failed',
          cryptoCurrency: 'USDT',
          cryptoAmount: 95,
          fiatCurrency: 'EUR',
          fiatAmount: 100,
          network: 'polygon',
          walletAddress: WALLETS.polygon,
          paymentOptionId: 'credit_debit_card',
        }),
      },
    );

    assert.equal(res.credited, false);
    assert.equal(res.status, 'failed');
    assert.match(res.message, /Autenticação 3D-Secure não concluída/);
    assert.equal(fs.getDocData('users', 'user_stg_3ds')!.balanceUsdt, 4);
    assert.equal(fs.getDocData('ledgerEntries', 'transak_stg_ord_3ds_fail_04'), undefined);
    const notif = fs.getDocData('notifications', 'notif_tx_stg_ord_3ds_fail_04_failed')!;
    assert.match(notif.title, /Falha 3D-Secure/);
    assert.equal(notif.failureReason, '3DS authentication failed');
  });

  it('33. STAGING Cenário 5: Pagamento PENDING (AWAITING_PAYMENT_FROM_USER) não credita nem cria ledger', async () => {
    const fs = setupDb();
    fs.seed('users', 'user_stg_pending', {
      uid: 'user_stg_pending',
      name: 'Cliente Pending',
      email: 'pending@example.com',
      balanceUsdt: 7,
    });

    const res = await settleTransakOrder(
      {
        db: fs.asAdapter(),
        fieldValue: fs.fieldValue,
        timestampFromMillis: fs.timestampFromMillis,
        isProduction: false,
      },
      {
        source: 'webhook',
        authorizedWalletsOverride: WALLETS,
        order: normalizeTransakOrder({
          id: 'stg_ord_pending_05',
          partnerCustomerId: 'user_stg_pending',
          status: 'AWAITING_PAYMENT_FROM_USER',
          cryptoCurrency: 'USDT',
          cryptoAmount: 47,
          fiatCurrency: 'EUR',
          fiatAmount: 50,
          network: 'polygon',
          walletAddress: WALLETS.polygon,
        }),
      },
    );

    assert.equal(res.credited, false);
    assert.equal(res.completed, false);
    assert.equal(res.status, 'pending');
    assert.equal(fs.getDocData('users', 'user_stg_pending')!.balanceUsdt, 7);
    assert.equal(fs.getDocData('ledgerEntries', 'transak_stg_ord_pending_05'), undefined);
    assert.equal(fs.getDocData('transactions', 'transak_stg_ord_pending_05')!.status, 'pending');
    assert.equal(fs.getDocData('notifications', 'notif_tx_stg_ord_pending_05_pending')!.status, 'pending');
  });

  it('34. STAGING Cenário 6: Pagamento PROCESSING / PENDING_DELIVERY_FROM_TRANSAK não credita antes de COMPLETED', async () => {
    const fs = setupDb();
    fs.seed('users', 'user_stg_proc', {
      uid: 'user_stg_proc',
      name: 'Cliente Processing',
      email: 'proc@example.com',
      balanceUsdt: 20,
    });

    const res = await settleTransakOrder(
      {
        db: fs.asAdapter(),
        fieldValue: fs.fieldValue,
        timestampFromMillis: fs.timestampFromMillis,
        isProduction: false,
      },
      {
        source: 'webhook',
        authorizedWalletsOverride: WALLETS,
        order: normalizeTransakOrder({
          id: 'stg_ord_processing_06',
          partnerCustomerId: 'user_stg_proc',
          status: 'PENDING_DELIVERY_FROM_TRANSAK',
          cryptoCurrency: 'USDT',
          cryptoAmount: 95,
          fiatCurrency: 'EUR',
          fiatAmount: 100,
          network: 'polygon',
          walletAddress: WALLETS.polygon,
        }),
      },
    );

    assert.equal(res.credited, false);
    assert.equal(res.completed, false);
    assert.equal(res.status, 'processing');
    assert.equal(fs.getDocData('users', 'user_stg_proc')!.balanceUsdt, 20);
    assert.equal(fs.getDocData('ledgerEntries', 'transak_stg_ord_processing_06'), undefined);
    assert.equal(fs.getDocData('transactions', 'transak_stg_ord_processing_06')!.status, 'processing');
  });

  it('35. STAGING Cenários 7 e 8: CANCELLED e EXPIRED registam estado final, notificação isolada e zero crédito', async () => {
    const fs = setupDb();
    fs.seed('users', 'user_stg_cancel', {
      uid: 'user_stg_cancel',
      name: 'Cliente Cancel',
      email: 'cancel@example.com',
      balanceUsdt: 10,
    });

    const deps = {
      db: fs.asAdapter(),
      fieldValue: fs.fieldValue,
      timestampFromMillis: fs.timestampFromMillis,
      isProduction: false,
    };

    const cancelRes = await settleTransakOrder(deps, {
      source: 'confirm_order',
      requireOwnerUid: 'user_stg_cancel',
      authorizedWalletsOverride: WALLETS,
      order: normalizeTransakOrder({
        id: 'stg_ord_cancelled_07',
        partnerCustomerId: 'user_stg_cancel',
        status: 'CANCELLED',
        statusReason: 'Cancelled by user during checkout',
        cryptoCurrency: 'USDT',
        cryptoAmount: 50,
        fiatCurrency: 'EUR',
        fiatAmount: 52,
        network: 'polygon',
        walletAddress: WALLETS.polygon,
      }),
    });

    const expiredRes = await settleTransakOrder(deps, {
      source: 'reconciliation',
      authorizedWalletsOverride: WALLETS,
      order: normalizeTransakOrder({
        id: 'stg_ord_expired_08',
        partnerCustomerId: 'user_stg_cancel',
        status: 'EXPIRED',
        statusReason: 'Payment window expired',
        cryptoCurrency: 'USDT',
        cryptoAmount: 50,
        fiatCurrency: 'EUR',
        fiatAmount: 52,
        network: 'polygon',
        walletAddress: WALLETS.polygon,
      }),
    });

    assert.equal(cancelRes.status, 'cancelled');
    assert.equal(cancelRes.credited, false);
    assert.equal(expiredRes.status, 'expired');
    assert.equal(expiredRes.credited, false);
    assert.equal(fs.getDocData('users', 'user_stg_cancel')!.balanceUsdt, 10);
    assert.equal(fs.getDocData('ledgerEntries', 'transak_stg_ord_cancelled_07'), undefined);
    assert.equal(fs.getDocData('ledgerEntries', 'transak_stg_ord_expired_08'), undefined);
    assert.equal(fs.getDocData('notifications', 'notif_tx_stg_ord_cancelled_07_cancelled')!.ownerId, 'user_stg_cancel');
    assert.equal(fs.getDocData('notifications', 'notif_tx_stg_ord_expired_08_expired')!.ownerId, 'user_stg_cancel');
  });

  it('36. Enriquecimento tardio de failureReason em notificação preservando estado read=true e sem duplicar', async () => {
    const fs = setupDb();
    fs.seed('users', 'user_stg_enrich', {
      uid: 'user_stg_enrich',
      name: 'Cliente Enrich',
      email: 'enrich@example.com',
      balanceUsdt: 0,
    });

    const deps = {
      db: fs.asAdapter(),
      fieldValue: fs.fieldValue,
      timestampFromMillis: fs.timestampFromMillis,
      isProduction: false,
    };

    // Primeiro evento FAILED chega sem statusReason
    await settleTransakOrder(deps, {
      source: 'webhook',
      authorizedWalletsOverride: WALLETS,
      order: normalizeTransakOrder({
        id: 'stg_ord_enrich_09',
        partnerCustomerId: 'user_stg_enrich',
        status: 'FAILED',
        cryptoCurrency: 'USDT',
        cryptoAmount: 95,
        fiatCurrency: 'EUR',
        fiatAmount: 100,
        network: 'polygon',
        walletAddress: WALLETS.polygon,
        updatedAt: '2026-12-27T11:00:00.000Z',
      }),
    });

    // Cliente abre e marca notificação como lida
    const existingNotif = fs.getDocData('notifications', 'notif_tx_stg_ord_enrich_09_failed')!;
    assert.equal(existingNotif.failureReason, undefined);
    fs.seed('notifications', 'notif_tx_stg_ord_enrich_09_failed', {
      ...existingNotif,
      read: true,
    });

    // Segundo evento / confirm-order traz o motivo oficial da Transak
    await settleTransakOrder(deps, {
      source: 'confirm_order',
      requireOwnerUid: 'user_stg_enrich',
      authorizedWalletsOverride: WALLETS,
      order: normalizeTransakOrder({
        id: 'stg_ord_enrich_09',
        partnerCustomerId: 'user_stg_enrich',
        status: 'FAILED',
        cardPaymentData: {
          pgResponse: { response_summary: 'Insufficient balance' },
        },
        cryptoCurrency: 'USDT',
        cryptoAmount: 95,
        fiatCurrency: 'EUR',
        fiatAmount: 100,
        network: 'polygon',
        walletAddress: WALLETS.polygon,
        updatedAt: '2026-12-27T11:00:05.000Z',
      }),
    });

    const enrichedNotif = fs.getDocData('notifications', 'notif_tx_stg_ord_enrich_09_failed')!;
    assert.equal(enrichedNotif.failureReason, 'Insufficient balance');
    assert.match(enrichedNotif.title, /Saldo Insuficiente/);
    assert.equal(enrichedNotif.read, true); // Nunca repõe para não lida
    assert.equal(
      fs.listCollection('notifications').filter((d) => d.data.orderId === 'stg_ord_enrich_09').length,
      1,
    );
  });

  it('37. Preservação de EUR -> USDT (Polygon) no backend e UI de falhas/recibos', () => {
    const root = process.cwd();
    const serverTs = fs.readFileSync(path.join(root, 'server.ts'), 'utf8');
    const depositTsx = fs.readFileSync(path.join(root, 'src/components/views/DepositView.tsx'), 'utf8');
    const overviewTsx = fs.readFileSync(path.join(root, 'src/components/views/OverviewView.tsx'), 'utf8');
    const formatTs = fs.readFileSync(path.join(root, 'src/lib/format.ts'), 'utf8');

    // Garante que EUR nunca é substituído por USD automaticamente (apenas AOA -> USD)
    assert.equal(
      serverTs.includes("const normalizedFiat = fiatCurrency === 'AOA' ? 'USD' : fiatCurrency || 'USD';"),
      true,
    );
    // Garante fallback de activeTransakOrderId no listener postMessage de falha/cancelamento
    assert.equal(depositTsx.includes('activeTransakOrderId ||'), true);
    assert.equal(overviewTsx.includes("tx.status === 'refunded'"), true);
    assert.equal(formatTs.includes('Motivo da recusa:'), true);
  });
});


