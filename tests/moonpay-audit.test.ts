import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildSignedMoonPayWidgetUrl,
  extractAuthorizedMoonPayWallets,
  normalizeMoonPayOrder,
  reconcileMoonPayOrders,
  settleMoonPayOrder,
  validateMoonPayConfig,
  verifyMoonPaySignUrlRequest,
  verifyMoonPayWebhookSignature,
  type AuthorizedMoonPayWallets,
  type MoonPayApiClient,
  type MoonPayDbAdapter,
  type MoonPayDbDocRef,
  type MoonPayDbQuery,
  type MoonPayOrderData,
} from '../api/_lib/moonpayCore.js';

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

  asAdapter(): MoonPayDbAdapter {
    const self = this;

    const makeRef = (col: string, id: string): MoonPayDbDocRef & { __path: string } => {
      const docPath = self.key(col, id);
      return {
        __path: docPath,
        async get() {
          const val = self.store.get(docPath);
          return {
            exists: val !== undefined,
            data: () => (val ? structuredClone(val) : undefined),
          };
        },
      };
    };

    const makeQuery = (col: string, filter?: { field: string; value: unknown }, lim?: number): MoonPayDbQuery => ({
      limit(n: number) {
        const nextLimit = typeof lim === 'number' ? Math.min(lim, n) : n;
        return makeQuery(col, filter, nextLimit);
      },
      async get() {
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
      },
    });

    return {
      collection(name: string) {
        return {
          doc(id?: string) {
            const docId = id || `auto_${++self.autoIdCounter}`;
            return makeRef(name, docId);
          },
          where(field: string, _op: string, value: unknown) {
            return makeQuery(name, { field, value });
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
            set(
              ref: MoonPayDbDocRef & { __path?: string },
              data: Record<string, any>,
              options?: { merge?: boolean },
            ) {
              const targetPath = ref.__path!;
              writes.push(() => {
                const existing = self.store.get(targetPath);
                self.store.set(targetPath, deepMergeDoc(existing, data, Boolean(options?.merge)));
              });
            },
          };
          const result = await fn(tx);
          for (const w of writes) w();
          return result;
        };

        const next = self.txChain.then(run, run);
        self.txChain = next.catch(() => undefined);
        return next;
      },
    };
  }
}

const TEST_WALLETS: AuthorizedMoonPayWallets = {
  polygon: '0x1111111111111111111111111111111111111111',
  bsc: '0x2222222222222222222222222222222222222222',
  tron: 'TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE',
};

const TEST_SANDBOX_ENV = {
  VITE_MOONPAY_ENV: 'SANDBOX',
  VITE_MOONPAY_API_KEY: 'pk_test_audit_key_001',
  MOONPAY_SECRET_KEY: 'sk_test_audit_secret_001',
  MOONPAY_WEBHOOK_KEY: 'wk_test_audit_webhook_001',
};

function signMoonPayWebhook(rawBody: string, webhookKey: string, timestampSec: number): string {
  const sigHex = crypto
    .createHmac('sha256', webhookKey)
    .update(`${timestampSec}.${rawBody}`, 'utf8')
    .digest('hex');
  return `t=${timestampSec},s=${sigHex}`;
}

function makeOrder(overrides: Partial<Record<string, any>> = {}): MoonPayOrderData {
  return normalizeMoonPayOrder({
    id: 'mp_ord_audit_001',
    externalTransactionId: 'ext_mp_001',
    externalCustomerId: 'uid_alice',
    status: 'completed',
    currencyCode: 'usdt_polygon',
    baseCurrencyCode: 'eur',
    baseCurrencyAmount: 50,
    quoteCurrencyAmount: 52.4,
    feeAmount: 1.99,
    extraFeeAmount: 0.5,
    networkFeeAmount: 0.1,
    quoteCurrencyPrice: 0.954,
    usdRate: 1.08,
    walletAddress: TEST_WALLETS.polygon,
    cryptoTransactionId: '0xabc123def4567890fedcba9876543210abc123def4567890',
    paymentMethod: 'credit_debit_card',
    createdAt: '2026-12-27T10:00:00.000Z',
    updatedAt: '2026-12-27T10:02:00.000Z',
    ...overrides,
  });
}

function makeDbWithUser(opts?: { quarantineEnabled?: boolean; thresholdUsd?: number; quarantineHours?: number }) {
  const mem = new InMemoryFirestore();
  mem.seed('users', 'uid_alice', {
    uid: 'uid_alice',
    email: 'alice@usemoneypay.site',
    displayName: 'Alice Test',
    balanceUsdt: 0,
    balanceUsdc: 0,
    reservedUsdt: 0,
    reservedUsdc: 0,
  });
  mem.seed('platformSettings', 'fees', {
    cardQuarantineEnabled: Boolean(opts?.quarantineEnabled),
    cardQuarantineThresholdUsd: opts?.thresholdUsd ?? 100,
    cardQuarantineHours: opts?.quarantineHours ?? 24,
  });
  mem.seed('platformSettings', 'wallets', {
    networkAddresses: {
      polygon: TEST_WALLETS.polygon,
      bsc: TEST_WALLETS.bsc,
      trc20: TEST_WALLETS.tron,
    },
  });
  return mem;
}

describe('MoonPay STAGING Forensic Audit & Reimplementation Suite', () => {
  it('1. Valida rigorosamente ambiente, prefixos de chave e rejeita configurações ausentes/incompatíveis', () => {
    const missingApi = validateMoonPayConfig({ VITE_MOONPAY_ENV: 'SANDBOX', MOONPAY_SECRET_KEY: 'sk_test_1' });
    assert.equal(missingApi.ok, false);
    assert.equal(missingApi.code, 'MISSING_API_KEY');

    const missingSecret = validateMoonPayConfig({ VITE_MOONPAY_ENV: 'SANDBOX', VITE_MOONPAY_API_KEY: 'pk_test_1' });
    assert.equal(missingSecret.ok, false);
    assert.equal(missingSecret.code, 'MISSING_SECRET_KEY');

    const wrongPrefix = validateMoonPayConfig({
      VITE_MOONPAY_ENV: 'SANDBOX',
      VITE_MOONPAY_API_KEY: 'sk_test_1',
      MOONPAY_SECRET_KEY: 'sk_test_2',
    });
    assert.equal(wrongPrefix.ok, false);
    assert.equal(wrongPrefix.code, 'INVALID_API_KEY_PREFIX');

    const envMismatch = validateMoonPayConfig({
      VITE_MOONPAY_ENV: 'SANDBOX',
      VITE_MOONPAY_API_KEY: 'pk_live_prod',
      MOONPAY_SECRET_KEY: 'sk_test_stg',
    });
    assert.equal(envMismatch.ok, false);
    assert.equal(envMismatch.code, 'ENV_API_KEY_MISMATCH');

    const secretMismatch = validateMoonPayConfig({
      VITE_MOONPAY_ENV: 'PRODUCTION',
      VITE_MOONPAY_API_KEY: 'pk_live_prod',
      MOONPAY_SECRET_KEY: 'sk_test_stg',
    });
    assert.equal(secretMismatch.ok, false);
    assert.equal(secretMismatch.code, 'ENV_SECRET_KEY_MISMATCH');

    const okSandbox = validateMoonPayConfig(TEST_SANDBOX_ENV);
    assert.equal(okSandbox.ok, true);
    assert.equal(okSandbox.config?.environment, 'SANDBOX');
    assert.equal(okSandbox.config?.widgetBaseUrl, 'https://buy-sandbox.moonpay.com');
  });

  it('2. Zero endereços de carteira hardcoded: falha fechada se custódia não estiver configurada', async () => {
    const emptyWallets = extractAuthorizedMoonPayWallets(undefined, {});
    assert.equal(emptyWallets.polygon, '');
    assert.equal(emptyWallets.bsc, '');
    assert.equal(emptyWallets.tron, '');

    const coreSrc = fs.readFileSync(path.join(process.cwd(), 'api/_lib/moonpayCore.ts'), 'utf8');
    const serverSrc = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
    assert.equal(coreSrc.includes('TTEqC77hENdo3gQ9kZMW3z2oA3iYaWCqv2'), false);
    assert.equal(coreSrc.includes('0xee7ba2c6540e126a1a4de3b7558f621052d89b60'), false);
    assert.equal(serverSrc.includes('TTEqC77hENdo3gQ9kZMW3z2oA3iYaWCqv2'), false);
    assert.equal(serverSrc.includes('0xee7ba2c6540e126a1a4de3b7558f621052d89b60'), false);

    const mem = new InMemoryFirestore();
    mem.seed('users', 'uid_alice', { uid: 'uid_alice', balanceUsdt: 0 });
    const res = await settleMoonPayOrder(
      {
        db: mem.asAdapter(),
        fieldValue: mem.fieldValue,
        timestampFromMillis: mem.timestampFromMillis,
        isProduction: false,
      },
      { order: makeOrder(), source: 'webhook', env: {} },
    );
    assert.equal(res.ok, false);
    assert.equal(res.credited, false);
    assert.equal(res.validationErrorCode, 'UNAUTHORIZED_NETWORK_WALLET');
    assert.equal(mem.getDocData('users', 'uid_alice')?.balanceUsdt, 0);
  });

  it('3. Criação e assinatura oficial de checkout URL (HMAC-SHA256 Base64 sobre ?query) + validação sign-url', () => {
    const cfg = validateMoonPayConfig(TEST_SANDBOX_ENV).config!;
    const built = buildSignedMoonPayWidgetUrl({
      config: cfg,
      currencyCode: 'usdt_polygon',
      baseCurrencyCode: 'EUR',
      baseCurrencyAmount: 50,
      walletAddress: TEST_WALLETS.polygon,
      externalCustomerId: 'uid_alice',
      externalTransactionId: 'mp_ext_123',
      email: 'alice@usemoneypay.site',
      paymentMethod: 'credit_debit_card',
    });

    const parsed = new URL(built.url);
    assert.equal(parsed.origin, 'https://buy-sandbox.moonpay.com');
    assert.equal(parsed.searchParams.get('currencyCode'), 'usdt_polygon');
    assert.equal(parsed.searchParams.get('baseCurrencyCode'), 'eur');
    assert.equal(parsed.searchParams.get('baseCurrencyAmount'), '50');
    assert.equal(parsed.searchParams.get('walletAddress'), TEST_WALLETS.polygon);
    assert.equal(parsed.searchParams.get('showWalletAddressForm'), 'false');
    assert.equal(parsed.searchParams.get('externalCustomerId'), 'uid_alice');
    assert.equal(parsed.searchParams.get('externalTransactionId'), 'mp_ext_123');
    assert.equal(parsed.searchParams.get('paymentMethod'), 'credit_debit_card');
    assert.equal(parsed.searchParams.get('signature'), built.signature);

    const unsignedSearch = built.url.split('?')[1].split('&signature=')[0];
    const expectedSig = crypto
      .createHmac('sha256', cfg.secretKey)
      .update(`?${unsignedSearch}`, 'utf8')
      .digest('base64');
    assert.equal(built.signature, expectedSig);

    const unsignedUrl = `${parsed.origin}/?${unsignedSearch}`;
    const validSign = verifyMoonPaySignUrlRequest({ rawUrl: unsignedUrl, config: cfg, callerUid: 'uid_alice' });
    assert.equal(validSign.ok, true);
    assert.equal(validSign.signature, expectedSig);

    const wrongOrigin = verifyMoonPaySignUrlRequest({
      rawUrl: `https://buy.moonpay.com/?${unsignedSearch}`,
      config: cfg,
      callerUid: 'uid_alice',
    });
    assert.equal(wrongOrigin.ok, false);
    assert.equal(wrongOrigin.status, 400);

    const wrongUid = verifyMoonPaySignUrlRequest({ rawUrl: unsignedUrl, config: cfg, callerUid: 'uid_mallory' });
    assert.equal(wrongUid.ok, false);
    assert.equal(wrongUid.status, 403);

    const wrongKey = verifyMoonPaySignUrlRequest({
      rawUrl: 'https://buy-sandbox.moonpay.com/?apiKey=pk_test_other&externalCustomerId=uid_alice',
      config: cfg,
      callerUid: 'uid_alice',
    });
    assert.equal(wrongKey.ok, false);
    assert.equal(wrongKey.status, 403);
  });

  it('4. Assinatura Moonpay-Signature-V2: aceita válida, rejeita adulterada, malformada, sem chave e fora da janela anti-replay', () => {
    const rawBody = JSON.stringify({ type: 'transaction_updated', data: { id: 'mp_1' } });
    const nowSec = 1766850000;
    const validHeader = signMoonPayWebhook(rawBody, TEST_SANDBOX_ENV.MOONPAY_WEBHOOK_KEY, nowSec - 30);

    const ok = verifyMoonPayWebhookSignature({
      signatureHeader: validHeader,
      rawBody,
      webhookKey: TEST_SANDBOX_ENV.MOONPAY_WEBHOOK_KEY,
      nowSec,
    });
    assert.equal(ok.ok, true);

    const tampered = verifyMoonPayWebhookSignature({
      signatureHeader: validHeader,
      rawBody: rawBody.replace('mp_1', 'mp_2'),
      webhookKey: TEST_SANDBOX_ENV.MOONPAY_WEBHOOK_KEY,
      nowSec,
    });
    assert.equal(tampered.ok, false);
    assert.equal(tampered.status, 401);
    assert.equal(tampered.code, 'INVALID_SIGNATURE');

    const malformed = verifyMoonPayWebhookSignature({
      signatureHeader: 'invalid-header',
      rawBody,
      webhookKey: TEST_SANDBOX_ENV.MOONPAY_WEBHOOK_KEY,
      nowSec,
    });
    assert.equal(malformed.ok, false);
    assert.equal(malformed.code, 'MALFORMED_HEADER');

    const missingKey = verifyMoonPayWebhookSignature({
      signatureHeader: validHeader,
      rawBody,
      webhookKey: '',
      nowSec,
    });
    assert.equal(missingKey.ok, false);
    assert.equal(missingKey.status, 500);
    assert.equal(missingKey.code, 'MISSING_WEBHOOK_KEY');

    const expired = verifyMoonPayWebhookSignature({
      signatureHeader: signMoonPayWebhook(rawBody, TEST_SANDBOX_ENV.MOONPAY_WEBHOOK_KEY, nowSec - 301),
      rawBody,
      webhookKey: TEST_SANDBOX_ENV.MOONPAY_WEBHOOK_KEY,
      nowSec,
    });
    assert.equal(expired.ok, false);
    assert.equal(expired.status, 401);
    assert.equal(expired.code, 'TIMESTAMP_OUT_OF_WINDOW');
  });

  it('5. Pagamento aprovado (completed + cryptoTransactionId) credita balanceUsdt/balanceUsdc e grava ledger canónico', async () => {
    const mem = makeDbWithUser();
    const ctx = {
      db: mem.asAdapter(),
      fieldValue: mem.fieldValue,
      timestampFromMillis: mem.timestampFromMillis,
      isProduction: false,
    };

    const resUsdt = await settleMoonPayOrder(ctx, { order: makeOrder({ id: 'mp_usdt_ok', quoteCurrencyAmount: 52.4 }), source: 'webhook' });
    assert.equal(resUsdt.ok, true);
    assert.equal(resUsdt.credited, true);
    assert.equal(resUsdt.completed, true);
    assert.equal(resUsdt.alreadyProcessed, false);
    assert.equal(mem.getDocData('users', 'uid_alice')?.balanceUsdt, 52.4);
    assert.equal(mem.getDocData('users', 'uid_alice')?.balances, undefined);

    const txUsdt = mem.getDocData('transactions', 'moonpay_mp_usdt_ok');
    assert.equal(txUsdt?.ownerId, 'uid_alice');
    assert.equal(txUsdt?.type, 'buy_crypto');
    assert.equal(txUsdt?.status, 'completed');
    assert.equal(txUsdt?.provider, 'MOONPAY');
    assert.equal(txUsdt?.networkCode, 'POLYGON');

    const ledgerUsdt = mem.getDocData('ledgerEntries', 'moonpay_mp_usdt_ok');
    assert.equal(ledgerUsdt?.direction, 'CREDIT');
    assert.equal(ledgerUsdt?.asset, 'USDT');
    assert.equal(ledgerUsdt?.amount, 52.4);
    assert.equal(ledgerUsdt?.debitAccount, 'provider:moonpay');
    assert.equal(ledgerUsdt?.creditAccount, 'user:uid_alice:available:USDT');

    const resUsdc = await settleMoonPayOrder(ctx, {
      order: makeOrder({
        id: 'mp_usdc_ok',
        currencyCode: 'usdc_bsc',
        walletAddress: TEST_WALLETS.bsc,
        quoteCurrencyAmount: 25,
      }),
      source: 'confirm_order',
      requireOwnerUid: 'uid_alice',
    });
    assert.equal(resUsdc.ok, true);
    assert.equal(resUsdc.credited, true);
    assert.equal(mem.getDocData('users', 'uid_alice')?.balanceUsdc, 25);
    assert.equal(mem.getDocData('users', 'uid_alice')?.balanceUsdt, 52.4);
    assert.equal(mem.getDocData('notifications', 'notif_mp_mp_usdc_ok_completed')?.ownerId, 'uid_alice');
  });

  it('6. completed SEM cryptoTransactionId on-chain é bloqueado em processing (sem crédito)', async () => {
    const mem = makeDbWithUser();
    const res = await settleMoonPayOrder(
      {
        db: mem.asAdapter(),
        fieldValue: mem.fieldValue,
        timestampFromMillis: mem.timestampFromMillis,
        isProduction: false,
      },
      { order: makeOrder({ id: 'mp_no_txid', cryptoTransactionId: '' }), source: 'webhook' },
    );
    assert.equal(res.ok, false);
    assert.equal(res.credited, false);
    assert.equal(res.status, 'processing');
    assert.equal(res.validationErrorCode, 'ASSET_DELIVERY_NOT_CONFIRMED');
    assert.equal(mem.getDocData('users', 'uid_alice')?.balanceUsdt, 0);
    assert.equal(mem.getDocData('ledgerEntries', 'moonpay_mp_no_txid'), undefined);
  });

  it('7. Carteira divergente ou moeda/rede não suportada é rejeitada com zero crédito', async () => {
    const mem = makeDbWithUser();
    const ctx = {
      db: mem.asAdapter(),
      fieldValue: mem.fieldValue,
      timestampFromMillis: mem.timestampFromMillis,
      isProduction: false,
    };

    const wrongWallet = await settleMoonPayOrder(ctx, {
      order: makeOrder({ id: 'mp_wrong_wallet', walletAddress: '0x9999999999999999999999999999999999999999' }),
      source: 'webhook',
    });
    assert.equal(wrongWallet.ok, false);
    assert.equal(wrongWallet.credited, false);
    assert.equal(wrongWallet.validationErrorCode, 'DESTINATION_WALLET_MISMATCH');

    const unsupportedAsset = await settleMoonPayOrder(ctx, {
      order: makeOrder({ id: 'mp_bad_asset', currencyCode: 'btc_mainnet' }),
      source: 'webhook',
    });
    assert.equal(unsupportedAsset.ok, false);
    assert.equal(unsupportedAsset.credited, false);
    assert.equal(unsupportedAsset.validationErrorCode, 'UNSUPPORTED_CURRENCY_CODE');

    assert.equal(mem.getDocData('users', 'uid_alice')?.balanceUsdt, 0);
    assert.equal(mem.listCollection('ledgerEntries').length, 0);
  });

  it('8. Quarentena preventiva de cartão retém em reservedUsdt + cardQuarantineAmounts + ledger LOCK', async () => {
    const mem = makeDbWithUser({ quarantineEnabled: true, thresholdUsd: 100, quarantineHours: 48 });
    const res = await settleMoonPayOrder(
      {
        db: mem.asAdapter(),
        fieldValue: mem.fieldValue,
        timestampFromMillis: mem.timestampFromMillis,
        isProduction: false,
      },
      {
        order: makeOrder({
          id: 'mp_quarantine_1',
          baseCurrencyCode: 'usd',
          baseCurrencyAmount: 150,
          quoteCurrencyAmount: 145,
          fiatAmountUsd: 150,
        }),
        source: 'webhook',
      },
    );
    assert.equal(res.ok, true);
    assert.equal(res.credited, true);
    assert.equal(res.quarantined, true);
    assert.equal(res.status, 'under_review');
    assert.equal(mem.getDocData('users', 'uid_alice')?.balanceUsdt, 0);
    assert.equal(mem.getDocData('users', 'uid_alice')?.reservedUsdt, 145);
    assert.equal(mem.getDocData('users', 'uid_alice')?.cardQuarantineAmounts?.USDT, 145);
    assert.equal(mem.getDocData('ledgerEntries', 'moonpay_mp_quarantine_1')?.direction, 'LOCK');
    assert.ok(mem.listCollection('auditLogs').some((a) => a.data.action === 'FRAUD_HOLD'));
  });

  it('9. Pagamentos recusados, saldo insuficiente e falha 3DS gravam motivo sanitizado sem creditar', async () => {
    const mem = makeDbWithUser();
    const ctx = {
      db: mem.asAdapter(),
      fieldValue: mem.fieldValue,
      timestampFromMillis: mem.timestampFromMillis,
      isProduction: false,
    };

    const resDeclined = await settleMoonPayOrder(ctx, {
      order: makeOrder({
        id: 'mp_fail_funds',
        status: 'failed',
        cryptoTransactionId: '',
        failureReason: 'Insufficient funds on card 4111 1111 1111 1111 CVV: 123',
      }),
      source: 'webhook',
    });
    assert.equal(resDeclined.ok, true);
    assert.equal(resDeclined.credited, false);
    assert.equal(resDeclined.status, 'failed');
    assert.equal(mem.getDocData('users', 'uid_alice')?.balanceUsdt, 0);
    const notif = mem.getDocData('notifications', 'notif_mp_mp_fail_funds_failed');
    assert.ok(notif?.message.includes('saldo insuficiente'));
    assert.equal(notif?.message.includes('4111'), false);
    assert.equal(notif?.message.includes('123'), false);

    const res3ds = await settleMoonPayOrder(ctx, {
      order: makeOrder({
        id: 'mp_fail_3ds',
        status: 'failed',
        cryptoTransactionId: '',
        failureReason: '3DS authentication failed',
      }),
      source: 'webhook',
    });
    assert.equal(res3ds.status, 'failed');
    assert.ok(mem.getDocData('notifications', 'notif_mp_mp_fail_3ds_failed')?.message.includes('3D-Secure'));
  });

  it('10. Transições pendente/processamento -> completed são monotónicas e nunca creditam antes da entrega', async () => {
    const mem = makeDbWithUser();
    const ctx = {
      db: mem.asAdapter(),
      fieldValue: mem.fieldValue,
      timestampFromMillis: mem.timestampFromMillis,
      isProduction: false,
    };

    const p1 = await settleMoonPayOrder(ctx, {
      order: makeOrder({ id: 'mp_flow_1', status: 'waitingPayment', cryptoTransactionId: '' }),
      source: 'webhook',
    });
    assert.equal(p1.status, 'pending');
    assert.equal(p1.credited, false);
    assert.equal(mem.getDocData('users', 'uid_alice')?.balanceUsdt, 0);

    const p2 = await settleMoonPayOrder(ctx, {
      order: makeOrder({ id: 'mp_flow_1', status: 'pending', cryptoTransactionId: '' }),
      source: 'webhook',
    });
    assert.equal(p2.status, 'processing');
    assert.equal(p2.credited, false);
    assert.equal(mem.getDocData('users', 'uid_alice')?.balanceUsdt, 0);

    const p3 = await settleMoonPayOrder(ctx, {
      order: makeOrder({ id: 'mp_flow_1', status: 'completed' }),
      source: 'webhook',
    });
    assert.equal(p3.status, 'completed');
    assert.equal(p3.credited, true);
    assert.equal(mem.getDocData('users', 'uid_alice')?.balanceUsdt, 52.4);

    const stale = await settleMoonPayOrder(ctx, {
      order: makeOrder({ id: 'mp_flow_1', status: 'waitingPayment', cryptoTransactionId: '' }),
      source: 'webhook',
    });
    assert.equal(stale.alreadyProcessed, true);
    assert.equal(stale.status, 'completed');
    assert.equal(mem.getDocData('transactions', 'moonpay_mp_flow_1')?.status, 'completed');
  });

  it('11. Cancelamento, expiração e reembolso (antes e após liquidação) preservam ledger e histórico', async () => {
    const mem = makeDbWithUser();
    const ctx = {
      db: mem.asAdapter(),
      fieldValue: mem.fieldValue,
      timestampFromMillis: mem.timestampFromMillis,
      isProduction: false,
    };

    const cancelled = await settleMoonPayOrder(ctx, {
      order: makeOrder({ id: 'mp_cancel_1', status: 'cancelled', cryptoTransactionId: '' }),
      source: 'webhook',
    });
    assert.equal(cancelled.status, 'cancelled');
    assert.equal(cancelled.credited, false);

    const lateComplete = await settleMoonPayOrder(ctx, {
      order: makeOrder({ id: 'mp_cancel_1', status: 'completed' }),
      source: 'webhook',
    });
    assert.equal(lateComplete.alreadyProcessed, true);
    assert.equal(lateComplete.status, 'cancelled');
    assert.equal(mem.getDocData('users', 'uid_alice')?.balanceUsdt, 0);

    const expired = await settleMoonPayOrder(ctx, {
      order: makeOrder({ id: 'mp_exp_1', status: 'expired', cryptoTransactionId: '' }),
      source: 'webhook',
    });
    assert.equal(expired.status, 'expired');

    await settleMoonPayOrder(ctx, {
      order: makeOrder({ id: 'mp_ref_1', status: 'completed', quoteCurrencyAmount: 30 }),
      source: 'webhook',
    });
    assert.equal(mem.getDocData('users', 'uid_alice')?.balanceUsdt, 30);

    const refunded = await settleMoonPayOrder(ctx, {
      order: makeOrder({ id: 'mp_ref_1', status: 'refunded', cryptoTransactionId: '' }),
      source: 'webhook',
    });
    assert.equal(refunded.status, 'refunded');
    assert.equal(mem.getDocData('ledgerEntries', 'moonpay_mp_ref_1')?.direction, 'CREDIT');
    assert.ok(
      mem
        .getDocData('notifications', 'notif_mp_mp_ref_1_refunded')
        ?.message.includes('histórico e o ledger foram preservados'),
    );
  });

  it('12. Idempotência sob webhooks repetidos e concorrentes: credita exatamente 1 vez', async () => {
    const mem = makeDbWithUser();
    const ctx = {
      db: mem.asAdapter(),
      fieldValue: mem.fieldValue,
      timestampFromMillis: mem.timestampFromMillis,
      isProduction: false,
    };

    const ord = makeOrder({ id: 'mp_idem_race', quoteCurrencyAmount: 42.5 });
    const results = await Promise.all([
      settleMoonPayOrder(ctx, { order: ord, source: 'webhook' }),
      settleMoonPayOrder(ctx, { order: ord, source: 'webhook' }),
      settleMoonPayOrder(ctx, { order: ord, source: 'confirm_order', requireOwnerUid: 'uid_alice' }),
    ]);

    const freshCredits = results.filter((r) => r.credited && !r.alreadyProcessed);
    const duplicates = results.filter((r) => r.alreadyProcessed);
    assert.equal(freshCredits.length, 1);
    assert.equal(duplicates.length, 2);
    assert.equal(mem.getDocData('users', 'uid_alice')?.balanceUsdt, 42.5);
    assert.equal(mem.listCollection('ledgerEntries').length, 1);
    assert.equal(
      mem.listCollection('notifications').filter((n) => n.data.orderId === 'mp_idem_race' && n.data.status === 'completed').length,
      1,
    );
  });

  it('13. Bloqueia confirmação de ordem pertencente a outro utilizador', async () => {
    const mem = makeDbWithUser();
    const res = await settleMoonPayOrder(
      {
        db: mem.asAdapter(),
        fieldValue: mem.fieldValue,
        timestampFromMillis: mem.timestampFromMillis,
        isProduction: false,
      },
      {
        order: makeOrder({ id: 'mp_other_user', externalCustomerId: 'uid_alice' }),
        source: 'confirm_order',
        requireOwnerUid: 'uid_mallory',
      },
    );
    assert.equal(res.ok, false);
    assert.equal(res.httpStatus, 403);
    assert.equal(res.validationErrorCode, 'OWNERSHIP_MISMATCH');
    assert.equal(mem.getDocData('users', 'uid_alice')?.balanceUsdt, 0);
  });

  it('14. Reconciliação MoonPay (autoSettle: false e true) deteta divergências e liquida com segurança', async () => {
    const mem = makeDbWithUser();
    mem.seed('moonpayOrders', 'mp_ghost_999', {
      id: 'mp_ghost_999',
      ownerId: 'uid_alice',
      status: 'completed',
      credited: true,
      cryptoAmount: 100,
    });

    const missingRemoteOrder = makeOrder({ id: 'mp_paid_missing_001', quoteCurrencyAmount: 60 });
    const fakeClient: MoonPayApiClient = {
      async fetchCurrencies() {
        return { ok: true, status: 200, data: [] };
      },
      async fetchBuyQuote() {
        return { ok: false, status: 404, error: 'not used' };
      },
      async fetchTransactionById() {
        return { ok: false, status: 404, error: 'not used' };
      },
      async fetchTransactionByExternalId() {
        return { ok: false, status: 404, error: 'not used' };
      },
      async fetchTransactionsList() {
        return { ok: true, status: 200, data: [missingRemoteOrder] };
      },
    };

    const dryReport = await reconcileMoonPayOrders({
      db: mem.asAdapter(),
      fieldValue: mem.fieldValue,
      timestampFromMillis: mem.timestampFromMillis,
      isProduction: false,
      moonpayClient: fakeClient,
      autoSettle: false,
    });
    assert.equal(dryReport.ok, true);
    assert.deepEqual(dryReport.paidWithoutCredit, ['mp_paid_missing_001']);
    assert.deepEqual(dryReport.creditWithoutPayment, ['mp_ghost_999']);
    assert.deepEqual(dryReport.autoSettledOrderIds, []);
    assert.equal(mem.getDocData('users', 'uid_alice')?.balanceUsdt, 0);

    const settleReport = await reconcileMoonPayOrders({
      db: mem.asAdapter(),
      fieldValue: mem.fieldValue,
      timestampFromMillis: mem.timestampFromMillis,
      isProduction: false,
      moonpayClient: fakeClient,
      autoSettle: true,
    });
    assert.equal(settleReport.ok, true);
    assert.deepEqual(settleReport.autoSettledOrderIds, ['mp_paid_missing_001']);
    assert.equal(mem.getDocData('users', 'uid_alice')?.balanceUsdt, 60);
    assert.equal(mem.getDocData('ledgerEntries', 'moonpay_mp_paid_missing_001')?.amount, 60);
  });
});
