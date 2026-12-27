import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import {
  getTimestampMs,
  getTransakOrderIdFromTx,
  isTransakTransaction,
  normalizeNotificationRecord,
  normalizeTransactionRecord,
} from '../src/lib/safeRecords.js';
import {
  normalizeTransakOrder,
  OFFICIAL_MAINNET_CONTRACTS,
  resolveLocalPaymentMethod,
  settleTransakOrder,
  type AuthorizedCustodyWallets,
  type TransakDbAdapter,
  type TransakDocRef,
  type TransakDocSnapshot,
} from '../api/_lib/transakCore.js';
import {
  detectTransakProxyConfig,
  sanitizeTransportError,
} from '../api/_lib/transakTransport.js';

const INCREMENT_SYM = Symbol('increment');
const SERVER_TS_SYM = Symbol('serverTimestamp');

function isIncrement(v: unknown): v is { [INCREMENT_SYM]: number } {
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
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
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

class MiniFirestore {
  store = new Map<string, Record<string, any>>();
  private autoId = 0;
  private txChain: Promise<unknown> = Promise.resolve();

  private key(col: string, id: string) {
    return `${col}/${id}`;
  }

  seed(col: string, id: string, data: Record<string, any>) {
    this.store.set(this.key(col, id), structuredClone(data));
  }

  getDocData(col: string, id: string) {
    const found = this.store.get(this.key(col, id));
    return found ? structuredClone(found) : undefined;
  }

  listCollection(col: string) {
    const prefix = `${col}/`;
    const out: Array<{ id: string; data: Record<string, any> }> = [];
    for (const [k, v] of this.store.entries()) {
      if (k.startsWith(prefix)) {
        out.push({ id: k.slice(prefix.length), data: structuredClone(v) });
      }
    }
    return out;
  }

  private makeRef(col: string, id: string): TransakDocRef & { __col: string } {
    const k = this.key(col, id);
    const self = this;
    return {
      __col: col,
      id,
      path: k,
      async get(): Promise<TransakDocSnapshot> {
        const val = self.store.get(k);
        return {
          id,
          exists: val !== undefined,
          data: () => (val ? structuredClone(val) : undefined),
        };
      },
    };
  }

  private makeQueryResult(col: string, predicate: (d: Record<string, any>) => boolean, limitN?: number) {
    const docs: Array<{ id: string; data(): Record<string, any> | undefined }> = [];
    for (const entry of this.listCollection(col)) {
      if (predicate(entry.data)) {
        docs.push({ id: entry.id, data: () => entry.data });
        if (limitN !== undefined && docs.length >= limitN) break;
      }
    }
    return { docs };
  }

  asTaggedAdapter(): TransakDbAdapter {
    const self = this;
    return {
      collection(col: string) {
        return {
          doc(id?: string) {
            return self.makeRef(col, id || `auto_${++self.autoId}`);
          },
          where(field: string, _op: string, value: unknown) {
            return {
              limit(n: number) {
                return {
                  async get() {
                    return self.makeQueryResult(col, (d) => d[field] === value, n);
                  },
                };
              },
              async get() {
                return self.makeQueryResult(col, (d) => d[field] === value);
              },
            };
          },
          limit(n: number) {
            return {
              async get() {
                return self.makeQueryResult(col, () => true, n);
              },
            };
          },
          async get() {
            return self.makeQueryResult(col, () => true);
          },
        };
      },
      async runTransaction<T>(fn: (tx: any) => Promise<T>): Promise<T> {
        const run = async (): Promise<T> => {
          const writes: Array<() => void> = [];
          const tx = {
            async get(ref: TransakDocRef): Promise<TransakDocSnapshot> {
              return ref.get();
            },
            set(ref: TransakDocRef, data: Record<string, any>, opts?: { merge?: boolean }) {
              writes.push(() => {
                const colMatch = (ref as any).__col as string;
                const k = self.key(colMatch, ref.id);
                self.store.set(k, deepMergeDoc(self.store.get(k), data, Boolean(opts?.merge)));
              });
            },
            update(ref: TransakDocRef, data: Record<string, any>) {
              writes.push(() => {
                const colMatch = (ref as any).__col as string;
                const k = self.key(colMatch, ref.id);
                if (!self.store.has(k)) throw new Error(`Missing doc ${k}`);
                self.store.set(k, deepMergeDoc(self.store.get(k), data, true));
              });
            },
          };
          const result = await fn(tx);
          for (const w of writes) w();
          return result;
        };
        const p = self.txChain.then(run, run);
        self.txChain = p.catch(() => {});
        return p;
      },
    };
  }
}

const FIELD_VALUE = {
  increment: (n: number) => ({ [INCREMENT_SYM]: n }),
  serverTimestamp: () => ({ [SERVER_TS_SYM]: true }),
};

const timestampFromMillis = (ms: number) => ({ toMillis: () => ms, toDate: () => new Date(ms) });

const AUTHORIZED_WALLETS: AuthorizedCustodyWallets = {
  polygon: '0x1111111111111111111111111111111111111111',
  bsc: '0x2222222222222222222222222222222222222222',
  ethereum: '',
  mainnet: '',
};

const ALLOWED_NOTIFICATION_KEYS = new Set([
  'id',
  'ownerId',
  'title',
  'message',
  'category',
  'read',
  'createdAt',
  'transactionId',
  'orderId',
  'provider',
  'status',
  'transakStatus',
  'fiatAmount',
  'fiatCurrency',
  'cryptoAmount',
  'asset',
  'networkCode',
  'failureReason',
]);

describe('Safe records & legacy notifications normalization', () => {
  it('normalizes legacy transaction docs without reference without ever throwing on startsWith/replace/toLowerCase', () => {
    const legacy = normalizeTransactionRecord('tx_legacy_1', {
      userId: 'usr_1',
      status: 'COMPLETED',
      amountUsdt: '25.5',
    });

    assert.equal(legacy.id, 'tx_legacy_1');
    assert.equal(legacy.ownerId, 'usr_1');
    assert.equal(legacy.reference, 'tx_legacy_1');
    assert.equal(legacy.reference.startsWith('transak_'), false);
    assert.equal(legacy.reference.replace('transak_', ''), 'tx_legacy_1');
    assert.equal(legacy.reference.toLowerCase(), 'tx_legacy_1');
    assert.equal(legacy.ownerName, 'Cliente');
    assert.equal(legacy.ownerEmail, '');
    assert.equal(legacy.method, 'unknown');
    assert.equal(legacy.amountUsdt, 25.5);
    assert.equal(legacy.status, 'completed');

    const withExternal = normalizeTransactionRecord('tx_ext_1', {
      externalOrderId: 'ord_abc_9',
      provider: 'TRANSAK',
    });
    assert.equal(withExternal.reference, 'transak_ord_abc_9');
    assert.equal(isTransakTransaction(withExternal), true);
    assert.equal(getTransakOrderIdFromTx(withExternal), 'ord_abc_9');
  });

  it('guards isTransakTransaction and getTransakOrderIdFromTx when reference is undefined', () => {
    assert.equal(isTransakTransaction({}), false);
    assert.equal(isTransakTransaction({ provider: 'TRANSAK' }), true);
    assert.equal(isTransakTransaction({ channel: 'TRANSAK_CARD' }), true);
    assert.equal(isTransakTransaction({ id: 'transak_ord_42' }), true);
    assert.equal(getTransakOrderIdFromTx({}), '');
    assert.equal(getTransakOrderIdFromTx({ id: 'transak_ord_42' }), 'ord_42');
    assert.equal(getTransakOrderIdFromTx({ externalOrderId: 'ord_real_77' }), 'ord_real_77');
  });

  it('normalizes minimal legacy notifications and full Transak notifications safely', () => {
    const legacy = normalizeNotificationRecord(
      'notif_old_1',
      {
        userId: 'usr_old',
        category: 'unknown_legacy_cat',
        createdAt: { seconds: 1700000000 },
      },
      'fallback_uid',
    );
    assert.equal(legacy.id, 'notif_old_1');
    assert.equal(legacy.ownerId, 'usr_old');
    assert.equal(legacy.title, 'Notificação');
    assert.equal(legacy.message, '');
    assert.equal(legacy.category, 'system');
    assert.equal(legacy.read, false);

    const full = normalizeNotificationRecord('notif_full_1', {
      ownerId: 'usr_1',
      title: 'Compra concluída',
      message: 'Recebeu 92 USDT via Polygon',
      category: 'deposit',
      read: true,
      orderId: 'ord_1',
      transactionId: 'transak_ord_1',
      reference: 'transak_ord_1',
    });
    assert.equal(full.read, true);
    assert.equal(full.category, 'deposit');
    assert.equal(full.orderId, 'ord_1');
    assert.equal(full.transactionId, 'transak_ord_1');
  });

  it('getTimestampMs parses Firestore Timestamp, {seconds}, {_seconds}, Date, ISO string, number, and invalid values', () => {
    assert.equal(getTimestampMs({ toMillis: () => 1710000000123 }), 1710000000123);
    assert.equal(getTimestampMs({ toDate: () => new Date('2025-01-01T00:00:00Z') }), Date.parse('2025-01-01T00:00:00Z'));
    assert.equal(getTimestampMs({ seconds: 1700000000 }), 1700000000000);
    assert.equal(getTimestampMs({ _seconds: 1700000005 }), 1700000005000);
    assert.equal(getTimestampMs(new Date(123456)), 123456);
    assert.equal(getTimestampMs('2025-06-15T12:00:00Z'), Date.parse('2025-06-15T12:00:00Z'));
    assert.equal(getTimestampMs(987654), 987654);
    assert.equal(getTimestampMs(null), 0);
    assert.equal(getTimestampMs('not-a-date'), 0);
    assert.equal(getTimestampMs({ toMillis: () => { throw new Error('boom'); } }), 0);
  });
});

describe('Transak EUR -> USDT lifecycle, SEPA mapping & Firestore rules compliance', () => {
  it('maps paymentOptionId correctly to apple_pay, sepa, and visa', () => {
    assert.equal(resolveLocalPaymentMethod('sepa_bank_transfer'), 'sepa');
    assert.equal(resolveLocalPaymentMethod('apple_pay'), 'apple_pay');
    assert.equal(resolveLocalPaymentMethod('credit_debit_card'), 'visa');
    assert.equal(resolveLocalPaymentMethod(undefined), 'visa');
  });

  it('credits single EUR -> USDT Polygon & BSC orders, preserves EUR, and rejects duplicate webhooks', async () => {
    const db = new MiniFirestore();
    db.seed('users', 'usr_eur_1', {
      uid: 'usr_eur_1',
      name: 'Ana',
      email: 'ana@usemoneypay.site',
      balanceUsdt: 0,
      extraBalances: {},
    });
    db.seed('platformSettings', 'wallets', {
      networkAddresses: {
        polygon: AUTHORIZED_WALLETS.polygon,
        bsc: AUTHORIZED_WALLETS.bsc,
      },
    });
    db.seed('platformSettings', 'fees', {
      cardQuarantineEnabled: false,
      cardQuarantineThresholdUsd: 100,
      cardQuarantineHours: 24,
    });

    const adapter = db.asTaggedAdapter();
    const deps = {
      db: adapter,
      fieldValue: FIELD_VALUE,
      timestampFromMillis,
      isProduction: false,
    };

    const polygonOrder = normalizeTransakOrder({
      id: 'ord_eur_poly_1',
      status: 'COMPLETED',
      fiatCurrency: 'EUR',
      fiatAmount: 100,
      fiatAmountInUsd: 108,
      cryptoCurrency: 'USDT',
      cryptoAmount: 105.2,
      network: 'polygon',
      walletAddress: AUTHORIZED_WALLETS.polygon,
      contractAddress: OFFICIAL_MAINNET_CONTRACTS.polygon.USDT![0],
      transactionHash: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      paymentOptionId: 'credit_debit_card',
      partnerCustomerId: 'usr_eur_1',
      completedAt: '2026-12-27T10:00:00Z',
    });

    const first = await settleTransakOrder(deps, {
      order: polygonOrder,
      source: 'webhook',
      requireOwnerUid: 'usr_eur_1',
    });
    assert.equal(first.ok, true);
    assert.equal(first.credited, true);
    assert.equal(first.status, 'completed');

    // Duplicate webhook must NOT double-credit
    const dup = await settleTransakOrder(deps, {
      order: polygonOrder,
      source: 'webhook',
      requireOwnerUid: 'usr_eur_1',
    });
    assert.equal(dup.credited, false);
    assert.equal(db.getDocData('users', 'usr_eur_1')?.balanceUsdt, 105.2);

    // BSC (BEP20) EUR -> USDT with SEPA bank transfer
    const bscOrder = normalizeTransakOrder({
      id: 'ord_eur_bsc_1',
      status: 'COMPLETED',
      fiatCurrency: 'EUR',
      fiatAmount: 50,
      fiatAmountInUsd: 54,
      cryptoCurrency: 'USDT',
      cryptoAmount: 52.8,
      network: 'bsc',
      walletAddress: AUTHORIZED_WALLETS.bsc,
      contractAddress: OFFICIAL_MAINNET_CONTRACTS.bsc.USDT![0],
      transactionHash: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      paymentOptionId: 'sepa_bank_transfer',
      partnerCustomerId: 'usr_eur_1',
      completedAt: '2026-12-27T10:05:00Z',
    });

    const bscRes = await settleTransakOrder(deps, {
      order: bscOrder,
      source: 'reconciliation',
      requireOwnerUid: 'usr_eur_1',
    });
    assert.equal(bscRes.credited, true);
    assert.equal(db.getDocData('users', 'usr_eur_1')?.balanceUsdt, 158);

    const bscTx = db.getDocData('transactions', 'transak_ord_eur_bsc_1');
    assert.equal(bscTx?.method, 'sepa');
    assert.equal(bscTx?.fromCurrency, 'EUR');
    assert.equal(bscTx?.networkCode, 'BEP20');

    const bscNotif = db.getDocData('notifications', 'notif_tx_ord_eur_bsc_1_completed');
    assert.ok(bscNotif);
    assert.equal(bscNotif?.fiatCurrency, 'EUR');
    assert.equal(bscNotif?.networkCode, 'BEP20');
    assert.equal(bscNotif?.cryptoAmount, 52.8);
    assert.equal(db.listCollection('ledgerEntries').length, 2);
  });

  it('never credits declined / insufficient balance / 3DS / pending / cancelled orders and keeps enriched notifications compliant with firestore.rules (no updatedAt)', async () => {
    const db = new MiniFirestore();
    db.seed('users', 'usr_fail_1', {
      uid: 'usr_fail_1',
      name: 'Bruno',
      email: 'bruno@usemoneypay.site',
      balanceUsdt: 10,
      extraBalances: {},
    });
    db.seed('platformSettings', 'wallets', {
      networkAddresses: {
        polygon: AUTHORIZED_WALLETS.polygon,
        bsc: AUTHORIZED_WALLETS.bsc,
      },
    });
    db.seed('platformSettings', 'fees', {
      cardQuarantineEnabled: false,
    });

    const adapter = db.asTaggedAdapter();
    const deps = {
      db: adapter,
      fieldValue: FIELD_VALUE,
      timestampFromMillis,
      isProduction: false,
    };

    // First failed webhook without reason, then enriched webhook with Insufficient balance
    const r1 = await settleTransakOrder(deps, {
      order: normalizeTransakOrder({
        id: 'ord_fail_insuff',
        status: 'FAILED',
        fiatCurrency: 'EUR',
        fiatAmount: 50,
        cryptoCurrency: 'USDT',
        cryptoAmount: 52,
        network: 'polygon',
        partnerCustomerId: 'usr_fail_1',
      }),
      source: 'webhook',
      requireOwnerUid: 'usr_fail_1',
    });
    assert.equal(r1.credited, false);
    assert.equal(r1.status, 'failed');

    const r2 = await settleTransakOrder(deps, {
      order: normalizeTransakOrder({
        id: 'ord_fail_insuff',
        status: 'FAILED',
        fiatCurrency: 'EUR',
        fiatAmount: 50,
        cryptoCurrency: 'USDT',
        cryptoAmount: 52,
        network: 'polygon',
        statusReason: 'Insufficient balance',
        partnerCustomerId: 'usr_fail_1',
      }),
      source: 'webhook',
      requireOwnerUid: 'usr_fail_1',
    });
    assert.equal(r2.credited, false);

    // Verify enriched notification doc obeys firestore.rules hasOnly allowlist (NO updatedAt)
    const notif = db.getDocData('notifications', 'notif_tx_ord_fail_insuff_failed');
    assert.ok(notif);
    assert.equal('updatedAt' in notif, false, 'Enriched notification MUST NOT contain updatedAt');
    assert.match(String(notif.failureReason || ''), /Insufficient balance/i);
    for (const k of Object.keys(notif)) {
      assert.equal(ALLOWED_NOTIFICATION_KEYS.has(k), true, `Unexpected notification key: ${k}`);
    }

    // Declined, 3DS failure, pending, cancelled
    const cases: Array<{ id: string; status: string; reason?: string; expected: string }> = [
      { id: 'ord_declined', status: 'FAILED', reason: 'CARD_DECLINED', expected: 'failed' },
      { id: 'ord_3ds', status: 'FAILED', reason: '3DS authentication failed', expected: 'failed' },
      { id: 'ord_pending', status: 'AWAITING_PAYMENT_FROM_USER', expected: 'pending' },
      { id: 'ord_cancelled', status: 'CANCELLED', expected: 'cancelled' },
    ];
    for (const c of cases) {
      const res = await settleTransakOrder(deps, {
        order: normalizeTransakOrder({
          id: c.id,
          status: c.status,
          fiatCurrency: 'EUR',
          fiatAmount: 40,
          cryptoCurrency: 'USDT',
          cryptoAmount: 41,
          network: 'polygon',
          ...(c.reason ? { statusReason: c.reason } : {}),
          partnerCustomerId: 'usr_fail_1',
        }),
        source: 'webhook',
        requireOwnerUid: 'usr_fail_1',
      });
      assert.equal(res.credited, false);
      assert.equal(res.status, c.expected);
    }

    assert.equal(db.getDocData('users', 'usr_fail_1')?.balanceUsdt, 10);
    assert.equal(db.listCollection('ledgerEntries').length, 0);
  });
});

describe('HTTP integration: /api/transak/options & EUR/BSC/TRON create-session', () => {
  let server: http.Server;
  let baseUrl = '';
  let idToken = '';
  let publicPem = '';
  const kid = 'test-notif-eur-kid';

  before(async () => {
    process.env.DISABLE_AUTO_LISTEN = 'true';
    const mod = await import('../api/index.js');
    server = http.createServer(mod.default);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        assert.ok(addr && typeof addr === 'object');
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    publicPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
    const b64u = (obj: unknown) =>
      Buffer.from(JSON.stringify(obj), 'utf8')
        .toString('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/g, '');
    const now = Math.floor(Date.now() / 1000);
    const header = b64u({ alg: 'RS256', typ: 'JWT', kid });
    const payload = b64u({
      aud: 'brunofamoso-cd74b',
      iss: 'https://securetoken.google.com/brunofamoso-cd74b',
      sub: 'user_eur_http_1',
      exp: now + 3600,
      iat: now - 10,
      email: 'eur@usemoneypay.site',
      email_verified: true,
    });
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(`${header}.${payload}`);
    signer.end();
    const sig = signer
      .sign(privateKey)
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
    idToken = `${header}.${payload}.${sig}`;
  });

  after(async () => {
    if (server) {
      await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    }
  });

  it('POST /api/transak/options uses official /api/v1/pricing/public/quotes via relay_https, tests Polygon & BSC, never masks 400/401/403/404/429/5xx, and returns sanitized diagnostics', async () => {
    const origFetch = globalThis.fetch;
    const envBackup = {
      VITE_TRANSAK_ENV: process.env.VITE_TRANSAK_ENV,
      VITE_TRANSAK_API_KEY: process.env.VITE_TRANSAK_API_KEY,
      TRANSAK_API_SECRET: process.env.TRANSAK_API_SECRET,
      TRANSAK_PROXY_URL: process.env.TRANSAK_PROXY_URL,
      TRANSAK_PROXY_MODE: process.env.TRANSAK_PROXY_MODE,
      TRANSAK_ALLOWED_WALLET_POLYGON: process.env.TRANSAK_ALLOWED_WALLET_POLYGON,
      TRANSAK_ALLOWED_WALLET_BSC: process.env.TRANSAK_ALLOWED_WALLET_BSC,
    };
    type TestMode =
      | 'missing_key'
      | 'cloudflare'
      | 'http_400'
      | 'http_401'
      | 'http_403_nocf'
      | 'http_404'
      | 'http_429'
      | 'http_503'
      | 'v1_501_fallback'
      | 'live';
    let mode: TestMode = 'missing_key';
    const calledUrls: string[] = [];

    process.env.VITE_TRANSAK_ENV = 'STAGING';
    process.env.TRANSAK_ALLOWED_WALLET_POLYGON = AUTHORIZED_WALLETS.polygon;
    process.env.TRANSAK_ALLOWED_WALLET_BSC = AUTHORIZED_WALLETS.bsc;
    delete process.env.VITE_TRANSAK_API_KEY;
    delete process.env.TRANSAK_API_SECRET;
    delete process.env.TRANSAK_PROXY_URL;
    delete process.env.TRANSAK_PROXY_MODE;

    const decodeTarget = (rawUrl: string): string => {
      try {
        const u = new URL(rawUrl);
        const tgt = u.searchParams.get('target');
        return tgt ? tgt : rawUrl;
      } catch {
        return rawUrl;
      }
    };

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
        return new Response(JSON.stringify({ error: { code: 404 } }), { status: 404 });
      }
      const targetUrl = decodeTarget(url);
      calledUrls.push(targetUrl);
      assert.equal(
        targetUrl.includes('/pricing/public/v1/quotes'),
        false,
        `Obsolete wrong quote path MUST NOT be called: ${targetUrl}`,
      );

      const isV1Fiat = targetUrl.includes('/fiat/public/v1/currencies/fiat-currencies');
      const isV2Fiat = targetUrl.includes('/api/v2/currencies/fiat-currencies');
      const isV1Quote = targetUrl.includes('/api/v1/pricing/public/quotes');
      const isV2Quote = targetUrl.includes('/api/v2/pricing/public/quotes');

      if (isV1Fiat || isV2Fiat) {
        if (mode === 'cloudflare') {
          return new Response('<html><title>Attention Required! | Cloudflare</title></html>', {
            status: 403,
            headers: { 'Content-Type': 'text/html' },
          });
        }
        if (mode === 'http_401') {
          return new Response(JSON.stringify({ message: 'Invalid API key' }), {
            status: 401,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (mode === 'v1_501_fallback' && isV1Fiat) {
          return new Response(JSON.stringify({ message: 'Not implemented' }), {
            status: 501,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify({
            response: [
              {
                symbol: 'EUR',
                paymentOptions: [
                  { id: 'credit_debit_card', name: 'Credit/Debit Card', isActive: true, minAmount: 20, maxAmount: 5000 },
                  { id: 'apple_pay', name: 'Apple Pay', isActive: true, minAmount: 20, maxAmount: 3000 },
                  { id: 'sepa_bank_transfer', name: 'SEPA Bank Transfer', isActive: true, minAmount: 15, maxAmount: 10000 },
                ],
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (isV1Quote || isV2Quote) {
        if (mode === 'cloudflare') {
          return new Response('<html><title>Attention Required! | Cloudflare</title></html>', {
            status: 403,
            headers: { 'Content-Type': 'text/html' },
          });
        }
        if (mode === 'http_400') {
          return new Response(JSON.stringify({ message: 'Invalid fiatAmount' }), {
            status: 400,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (mode === 'http_401') {
          return new Response(JSON.stringify({ message: 'Unauthorized quote' }), {
            status: 401,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (mode === 'http_403_nocf') {
          return new Response(JSON.stringify({ message: 'IP not allowlisted' }), {
            status: 403,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (mode === 'http_404') {
          return new Response(JSON.stringify({ message: 'Quote route missing' }), {
            status: 404,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (mode === 'http_429') {
          return new Response(JSON.stringify({ message: 'Too many requests' }), {
            status: 429,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (mode === 'http_503') {
          return new Response(JSON.stringify({ message: 'Service unavailable' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (mode === 'v1_501_fallback' && isV1Quote) {
          return new Response(JSON.stringify({ message: 'Not implemented' }), {
            status: 501,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        const parsedQ = new URL(targetUrl);
        const net = parsedQ.searchParams.get('network') || 'polygon';
        const pm = parsedQ.searchParams.get('paymentMethod') || 'credit_debit_card';
        assert.equal(parsedQ.searchParams.get('partnerApiKey'), 'pub_stg_key');
        assert.equal(parsedQ.searchParams.get('fiatCurrency'), 'EUR');
        assert.equal(parsedQ.searchParams.get('cryptoCurrency'), 'USDT');
        assert.equal(parsedQ.searchParams.get('isBuyOrSell'), 'BUY');
        return new Response(
          JSON.stringify({
            response: {
              fiatCurrency: 'EUR',
              fiatAmount: Number(parsedQ.searchParams.get('fiatAmount') || 100),
              cryptoCurrency: 'USDT',
              cryptoAmount: net === 'bsc' ? 104.75 : 104.2,
              network: net,
              conversionPrice: net === 'bsc' ? 0.954 : 0.959,
              totalFee: net === 'bsc' ? 3.99 : 4.15,
              networkFee: net === 'bsc' ? 0.12 : 0.28,
              paymentMethod: pm,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as typeof fetch;

    try {
      // Missing API key -> honest liveAvailable: false + sanitized diagnostics
      const resNoKey = await origFetch(`${baseUrl}/api/transak/options`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ fiatCurrency: 'EUR', fiatAmount: 100, cryptoCurrencyCode: 'USDT', network: 'polygon' }),
      });
      const jsonNoKey = (await resNoKey.json()) as Record<string, any>;
      assert.equal(resNoKey.status, 200);
      assert.equal(jsonNoKey.fiatCurrency, 'EUR');
      assert.equal(jsonNoKey.fiatPreserved, true);
      assert.equal(jsonNoKey.tronSupportedByTransak, false);
      assert.equal(jsonNoKey.liveAvailable, false);
      assert.equal(jsonNoKey.paymentOptions, null);
      assert.equal(jsonNoKey.quote, null);
      assert.equal(jsonNoKey.endpointVersion, 'none');
      assert.equal(jsonNoKey.viaProxy, false);
      assert.equal(jsonNoKey.fiatHttpStatus, null);
      assert.equal(jsonNoKey.quoteHttpStatus, null);
      assert.equal(jsonNoKey.cfBlocked, false);

      // AOA converts to USD while EUR is preserved
      const resAoa = await origFetch(`${baseUrl}/api/transak/options`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ fiatCurrency: 'AOA', fiatAmount: 50000, cryptoCurrencyCode: 'USDT', network: 'polygon' }),
      });
      const jsonAoa = (await resAoa.json()) as Record<string, any>;
      assert.equal(jsonAoa.fiatCurrency, 'USD');
      assert.equal(jsonAoa.fiatPreserved, false);

      // Enable key + relay_https proxy
      process.env.VITE_TRANSAK_API_KEY = 'pub_stg_key';
      process.env.TRANSAK_PROXY_URL = 'https://relay.example.workers.dev/transak';

      // Cloudflare 403 -> honest liveAvailable: false, NO fallback to v2, clear static-IP guidance
      calledUrls.length = 0;
      mode = 'cloudflare';
      const resCf = await origFetch(`${baseUrl}/api/transak/options`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ fiatCurrency: 'EUR', fiatAmount: 100, cryptoCurrencyCode: 'USDT', network: 'bsc' }),
      });
      const jsonCf = (await resCf.json()) as Record<string, any>;
      assert.equal(jsonCf.liveAvailable, false);
      assert.equal(jsonCf.paymentOptions, null);
      assert.equal(jsonCf.fiatHttpStatus, 403);
      assert.equal(jsonCf.quoteHttpStatus, 403);
      assert.equal(jsonCf.quoteErrorCode, 'CLOUDFLARE_BLOCK');
      assert.equal(jsonCf.cfBlocked, true);
      assert.equal(jsonCf.endpointVersion, 'v1');
      assert.equal(jsonCf.viaProxy, true);
      assert.equal(jsonCf.proxyMode, 'relay_https');
      assert.match(String(jsonCf.providerError || ''), /Cloudflare WAF|whitelist/i);
      assert.equal(calledUrls.some((u) => u.includes('/api/v2/')), false, '403 MUST NOT fall back to v2');

      // Separate handling for HTTP 400, 401, 403 (non-CF), 404, 429, and 503 (5xx) — NEVER masked by v2 fallback
      const errorCases: Array<{ mode: TestMode; status: number; code: string; matchRe: RegExp }> = [
        { mode: 'http_400', status: 400, code: 'BAD_REQUEST', matchRe: /Parâmetros inválidos|400/i },
        { mode: 'http_401', status: 401, code: 'UNAUTHORIZED', matchRe: /Credenciais|401/i },
        { mode: 'http_403_nocf', status: 403, code: 'FORBIDDEN', matchRe: /Acesso negado|403/i },
        { mode: 'http_404', status: 404, code: 'ENDPOINT_NOT_FOUND', matchRe: /não encontrado|404/i },
        { mode: 'http_429', status: 429, code: 'RATE_LIMITED', matchRe: /rate limit|429/i },
        { mode: 'http_503', status: 503, code: 'PROVIDER_5XX', matchRe: /Indisponibilidade|503/i },
      ];
      for (const ec of errorCases) {
        calledUrls.length = 0;
        mode = ec.mode;
        const resErr = await origFetch(`${baseUrl}/api/transak/options`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
          body: JSON.stringify({ fiatCurrency: 'EUR', fiatAmount: 100, cryptoCurrencyCode: 'USDT', network: 'polygon' }),
        });
        const jsonErr = (await resErr.json()) as Record<string, any>;
        assert.equal(jsonErr.quote, null);
        assert.equal(jsonErr.quoteHttpStatus, ec.status);
        assert.equal(jsonErr.quoteErrorCode, ec.code);
        assert.equal(jsonErr.quoteEndpoint, '/api/v1/pricing/public/quotes');
        assert.equal(jsonErr.cfBlocked, false);
        assert.equal(jsonErr.endpointVersion, 'v1');
        assert.match(String(jsonErr.providerError || ''), ec.matchRe);
        if (ec.status === 404) {
          assert.match(String(jsonErr.providerError || ''), /Não representa erro de cartão, saldo ou utilizador/i);
        }
        assert.equal(calledUrls.some((u) => u.includes('/api/v2/')), false, `${ec.status} MUST NOT fall back to v2`);
      }

      // HTTP 501 on v1 -> controlled fallback to v2 reported transparently
      calledUrls.length = 0;
      mode = 'v1_501_fallback';
      const resFallback = await origFetch(`${baseUrl}/api/transak/options`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ fiatCurrency: 'EUR', fiatAmount: 100, cryptoCurrencyCode: 'USDT', network: 'bsc' }),
      });
      const jsonFallback = (await resFallback.json()) as Record<string, any>;
      assert.equal(jsonFallback.liveAvailable, true);
      assert.equal(jsonFallback.endpointVersion, 'v2-fallback');
      assert.equal(jsonFallback.quoteEndpoint, '/api/v2/pricing/public/quotes');
      assert.equal(jsonFallback.fiatHttpStatus, 200);
      assert.equal(jsonFallback.quoteHttpStatus, 200);
      assert.equal(calledUrls.some((u) => u.includes('/fiat/public/v1/')), true);
      assert.equal(calledUrls.some((u) => u.includes('/api/v1/pricing/public/quotes')), true);
      assert.equal(calledUrls.some((u) => u.includes('/api/v2/currencies/fiat-currencies')), true);

      // Live Transak v1 EUR -> USDT quotes via relay_https on BOTH Polygon AND BSC (BEP20)
      mode = 'live';
      for (const net of ['polygon', 'bsc'] as const) {
        calledUrls.length = 0;
        const pm = net === 'bsc' ? 'sepa_bank_transfer' : 'credit_debit_card';
        const resLive = await origFetch(`${baseUrl}/api/transak/options`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
          body: JSON.stringify({
            fiatCurrency: 'EUR',
            fiatAmount: 100,
            cryptoCurrencyCode: 'USDT',
            network: net,
            paymentMethod: pm,
            quoteCountryCode: 'PT',
          }),
        });
        const jsonLive = (await resLive.json()) as Record<string, any>;
        assert.equal(jsonLive.liveAvailable, true);
        assert.equal(jsonLive.endpointVersion, 'v1');
        assert.equal(jsonLive.quoteEndpoint, '/api/v1/pricing/public/quotes');
        assert.equal(jsonLive.fiatHttpStatus, 200);
        assert.equal(jsonLive.quoteHttpStatus, 200);
        assert.equal(jsonLive.quoteErrorCode, null);
        assert.equal(jsonLive.cfBlocked, false);
        assert.equal(jsonLive.viaProxy, true);
        assert.equal(jsonLive.proxyMode, 'relay_https');
        assert.equal(jsonLive.fiatCurrency, 'EUR');
        assert.equal(jsonLive.network, net);
        assert.equal(jsonLive.quoteParams.paymentMethod, pm);
        assert.equal(jsonLive.quoteParams.quoteCountryCode, 'PT');
        assert.equal('partnerApiKey' in jsonLive.quoteParams, false, 'Must NEVER expose partnerApiKey in quoteParams');
        assert.equal(jsonLive.paymentOptions.length, 3);
        assert.equal(jsonLive.quote.network, net);
        assert.equal(jsonLive.quote.cryptoAmount, net === 'bsc' ? 104.75 : 104.2);
        assert.equal(jsonLive.quote.totalFee, net === 'bsc' ? 3.99 : 4.15);
        assert.equal(calledUrls.some((u) => u.includes('/api/v1/pricing/public/quotes')), true);
        assert.equal(calledUrls.every((u) => !u.includes('/api/v2/')), true, 'Live v1 should not touch v2');
      }

      // Proxy detection tests (no credentials exposed)
      assert.equal(detectTransakProxyConfig('').mode, 'direct');
      assert.equal(detectTransakProxyConfig('https://relay.example.workers.dev/transak').mode, 'relay_https');
      const tunnelCfg = detectTransakProxyConfig('http://secretUser:secretPass@static.quotaguard.com:9293');
      assert.equal(tunnelCfg.mode, 'http_tunnel');
      assert.equal(tunnelCfg.viaProxy, true);
      assert.equal(tunnelCfg.tunnel?.hasAuth, true);
      assert.equal(detectTransakProxyConfig('http://169.254.169.254/latest/meta-data').mode, 'invalid');
      assert.equal(detectTransakProxyConfig('http://user:pass@relay.example.com/proxy', 'relay').mode, 'invalid');
      assert.equal(
        sanitizeTransportError('Error connecting to http://alice:s3cr3t@proxy.example.com:9293').includes('s3cr3t'),
        false,
      );
    } finally {
      globalThis.fetch = origFetch;
      for (const [k, v] of Object.entries(envBackup)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });

  it('POST /api/transak/create-session rejects TRON/TRC20 with HTTP 400 and supports EUR + BSC + sepa_bank_transfer', async () => {
    const origFetch = globalThis.fetch;
    const envBackup = {
      VITE_TRANSAK_ENV: process.env.VITE_TRANSAK_ENV,
      VITE_TRANSAK_API_KEY: process.env.VITE_TRANSAK_API_KEY,
      TRANSAK_API_SECRET: process.env.TRANSAK_API_SECRET,
      TRANSAK_ALLOWED_WALLET_POLYGON: process.env.TRANSAK_ALLOWED_WALLET_POLYGON,
      TRANSAK_ALLOWED_WALLET_BSC: process.env.TRANSAK_ALLOWED_WALLET_BSC,
    };
    process.env.VITE_TRANSAK_ENV = 'STAGING';
    process.env.VITE_TRANSAK_API_KEY = 'pub_stg_key';
    process.env.TRANSAK_API_SECRET = 'sec_stg_secret';
    process.env.TRANSAK_ALLOWED_WALLET_POLYGON = AUTHORIZED_WALLETS.polygon;
    process.env.TRANSAK_ALLOWED_WALLET_BSC = AUTHORIZED_WALLETS.bsc;

    let capturedBody: any = null;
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
        return new Response(JSON.stringify({ error: { code: 404 } }), { status: 404 });
      }
      if (url === 'https://api-stg.transak.com/partners/api/v2/refresh-token') {
        return new Response(JSON.stringify({ data: { accessToken: 'tok_stg' } }), { status: 200 });
      }
      if (url === 'https://api-gateway-stg.transak.com/api/v2/auth/session') {
        capturedBody = JSON.parse(String(init?.body || '{}'));
        return new Response(
          JSON.stringify({
            data: { sessionId: 'sess_eur_1', widgetUrl: 'https://global-stg.transak.com/?sessionId=sess_eur_1' },
          }),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as typeof fetch;

    try {
      for (const badNet of ['tron', 'trc20', 'trx']) {
        const resBad = await origFetch(`${baseUrl}/api/transak/create-session`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
          body: JSON.stringify({
            uid: 'user_eur_http_1',
            fiatCurrency: 'EUR',
            fiatAmount: 100,
            cryptoCurrencyCode: 'USDT',
            network: badNet,
          }),
        });
        assert.equal(resBad.status, 400, `network=${badNet} must be rejected with HTTP 400`);
        const jsonBad = (await resBad.json()) as Record<string, any>;
        assert.match(String(jsonBad.error || ''), /TRON|TRC20/i);
      }

      const resBsc = await origFetch(`${baseUrl}/api/transak/create-session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({
          uid: 'user_eur_http_1',
          fiatCurrency: 'EUR',
          fiatAmount: 100,
          cryptoCurrencyCode: 'USDT',
          network: 'bsc',
          preferredPaymentMethod: 'sepa_bank_transfer',
        }),
      });
      const jsonBsc = (await resBsc.json()) as Record<string, any>;
      assert.equal(resBsc.status, 200, JSON.stringify(jsonBsc));
      assert.equal(jsonBsc.network, 'bsc');
      assert.equal(jsonBsc.walletAddress, AUTHORIZED_WALLETS.bsc);
      assert.equal(jsonBsc.defaultPaymentMethod, 'sepa_bank_transfer');
      assert.equal(capturedBody.widgetParams.fiatCurrency, 'EUR');
      assert.equal(capturedBody.widgetParams.network, 'bsc');
      assert.equal(capturedBody.widgetParams.defaultPaymentMethod, 'sepa_bank_transfer');
    } finally {
      globalThis.fetch = origFetch;
      for (const [k, v] of Object.entries(envBackup)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });
});

describe('Static regression checks: Notification Center & DepositView', () => {
  const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

  it('removes all unguarded .reference.startsWith() crashes from WalletsView and AdminView', () => {
    for (const file of ['src/components/views/WalletsView.tsx', 'src/components/views/AdminView.tsx']) {
      const content = read(file);
      assert.equal(/\btx\.reference\.startsWith\(/.test(content), false, `${file} still has unguarded tx.reference.startsWith`);
      assert.equal(/\btx\.reference\.replace\(/.test(content), false, `${file} still has unguarded tx.reference.replace`);
    }
  });

  it('wires NotificationsView detail modal, Escape key, and OverviewView/DashboardLayout selection handoff', () => {
    const notifView = read('src/components/views/NotificationsView.tsx');
    assert.match(notifView, /role="dialog"/);
    assert.match(notifView, /Escape/);
    assert.match(notifView, /selectedNotificationId/);

    for (const file of ['src/components/views/OverviewView.tsx', 'src/components/DashboardLayout.tsx']) {
      const src = read(file);
      assert.match(src, /setSelectedNotificationId\(/);
      assert.match(src, /setSelectedNotificationId\(null\)/);
    }
  });

  it('wires DepositView options check, TRON clarification, and Ver mais toggle', () => {
    const dep = read('src/components/views/DepositView.tsx');
    assert.match(dep, /\/api\/transak\/options/);
    assert.match(dep, /TRON/i);
    assert.match(dep, /Ver mais/i);
    assert.match(dep, /sepa_bank_transfer/);
  });
});
