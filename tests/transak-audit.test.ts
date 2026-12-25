import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import {
  createTransakApiClient,
  normalizeTransakOrder,
  OFFICIAL_MAINNET_CONTRACTS,
  reconcileTransakOrders,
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
    assert.equal(notifs[0].data.ownerId, 'user_alice');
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

  it('3. Pagamento cancelado (CANCELLED e EXPIRED) NÃO credita saldo', async () => {
    const fs = setupDb();

    for (const [id, status] of [
      ['ord_cancel_01', 'CANCELLED'],
      ['ord_exp_02', 'EXPIRED'],
    ] as const) {
      const res = await settleTransakOrder(
        {
          db: fs.asAdapter(),
          fieldValue: fs.fieldValue,
          timestampFromMillis: fs.timestampFromMillis,
          isProduction: true,
        },
        { order: makeOrder({ id, status }), source: 'webhook' },
      );

      assert.equal(res.ok, true);
      assert.equal(res.credited, false);
      assert.equal(res.completed, false);
      assert.equal(res.status, 'cancelled');
      assert.equal(fs.getDocData('users', 'user_alice')!.balanceUsdt, 10);
      assert.equal(fs.getDocData('ledgerEntries', `transak_${id}`), undefined);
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
});
