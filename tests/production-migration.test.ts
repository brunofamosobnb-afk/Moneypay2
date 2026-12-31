import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  resolveBitgoWebhookOrigin,
  assertBitgoWebhookEnvConfig,
} from '../server/custody/bitgoWebhookKeys.js';
import { resolveTransakRuntimeEnv } from '../api/_lib/transakCore.js';
import {
  resolveMoonPayRuntimeEnv,
  validateMoonPayConfig,
} from '../api/_lib/moonpayCore.js';
import { buildAllServicesStatus } from '../server/finance/serviceRegistry.js';

function withEnv<T>(overrides: Record<string, string | undefined>, fn: () => T): T {
  const prev: Record<string, string | undefined> = {};
  for (const key of Object.keys(overrides)) {
    prev[key] = process.env[key];
    if (overrides[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = overrides[key];
    }
  }
  try {
    return fn();
  } finally {
    for (const key of Object.keys(prev)) {
      if (prev[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = prev[key];
      }
    }
  }
}

async function withEnvAsync<T>(
  overrides: Record<string, string | undefined>,
  fn: () => Promise<T>,
): Promise<T> {
  const prev: Record<string, string | undefined> = {};
  for (const key of Object.keys(overrides)) {
    prev[key] = process.env[key];
    if (overrides[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = overrides[key];
    }
  }
  try {
    return await fn();
  } finally {
    for (const key of Object.keys(prev)) {
      if (prev[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = prev[key];
      }
    }
  }
}

test('BitGo webhook origin isolates sandbox and production endpoints', () => {
  const sb = resolveBitgoWebhookOrigin('sandbox');
  const prod = resolveBitgoWebhookOrigin('production');

  assert.equal(sb.environment, 'sandbox');
  assert.equal(sb.origin, 'https://app.bitgo-test.com');
  assert.equal(sb.jwksUrl, 'https://app.bitgo-test.com/.well-known/jwks.json');
  assert.equal(sb.allowedIssuers.has('https://app.bitgo-test.com'), true);
  assert.equal(sb.allowedIssuers.has('https://app.bitgo.com'), false);

  assert.equal(prod.environment, 'production');
  assert.equal(prod.origin, 'https://app.bitgo.com');
  assert.equal(prod.jwksUrl, 'https://app.bitgo.com/.well-known/jwks.json');
  assert.equal(prod.allowedIssuers.has('https://app.bitgo.com'), true);
  assert.equal(prod.allowedIssuers.has('https://app.bitgo-test.com'), false);
});

test('BitGo assertBitgoWebhookEnvConfig blocks cross-environment URL leaks in both directions', () => {
  withEnv(
    {
      BITGO_ACCESS_TOKEN: 'dummy-token-for-test',
      BITGO_ENTERPRISE_ID: 'dummy-enterprise-id',
      BITGO_API_BASE_URL: 'https://app.bitgo.com',
    },
    () => {
      const sb = assertBitgoWebhookEnvConfig('sandbox');
      assert.equal(sb.ok, false);
      assert.match(sb.error || '', /Sandbox bloqueada/i);

      const prod = assertBitgoWebhookEnvConfig('production');
      assert.equal(prod.ok, true);
      assert.equal(prod.origin, 'https://app.bitgo.com');
    },
  );

  withEnv(
    {
      BITGO_ACCESS_TOKEN: 'dummy-token-for-test',
      BITGO_ENTERPRISE_ID: 'dummy-enterprise-id',
      BITGO_API_BASE_URL: 'https://app.bitgo-test.com',
    },
    () => {
      const prod = assertBitgoWebhookEnvConfig('production');
      assert.equal(prod.ok, false);
      assert.match(prod.error || '', /Produção bloqueada/i);

      const sb = assertBitgoWebhookEnvConfig('sandbox');
      assert.equal(sb.ok, true);
      assert.equal(sb.origin, 'https://app.bitgo-test.com');
    },
  );

  withEnv(
    {
      BITGO_ACCESS_TOKEN: 'dummy-token-for-test',
      BITGO_ENTERPRISE_ID: 'dummy-enterprise-id',
      BITGO_API_BASE_URL: 'not-a-valid-url',
    },
    () => {
      const res = assertBitgoWebhookEnvConfig('production');
      assert.equal(res.ok, false);
      assert.match(res.error || '', /inválido/i);
    },
  );
});

test('resolveTransakRuntimeEnv defaults safely, prioritizes TRANSAK_ENV, and fails closed on conflict', () => {
  const def = resolveTransakRuntimeEnv({});
  assert.equal(def.ok, true);
  assert.equal(def.environment, 'STAGING');
  assert.equal(def.isProduction, false);
  assert.equal(def.source, 'default_staging');
  assert.equal(def.apiBaseUrl, 'https://api-stg.transak.com');
  assert.equal(def.gatewayBaseUrl, 'https://api-gateway-stg.transak.com');
  assert.equal(def.widgetBaseUrl, 'https://global-stg.transak.com');

  const serverOnly = resolveTransakRuntimeEnv({ TRANSAK_ENV: 'PRODUCTION' });
  assert.equal(serverOnly.ok, true);
  assert.equal(serverOnly.environment, 'PRODUCTION');
  assert.equal(serverOnly.isProduction, true);
  assert.equal(serverOnly.source, 'TRANSAK_ENV');
  assert.equal(serverOnly.apiBaseUrl, 'https://api.transak.com');
  assert.equal(serverOnly.gatewayBaseUrl, 'https://api-gateway.transak.com');
  assert.equal(serverOnly.widgetBaseUrl, 'https://global.transak.com');

  const viteFallback = resolveTransakRuntimeEnv({ VITE_TRANSAK_ENV: 'production' });
  assert.equal(viteFallback.ok, true);
  assert.equal(viteFallback.environment, 'PRODUCTION');
  assert.equal(viteFallback.source, 'VITE_TRANSAK_ENV');

  const matched = resolveTransakRuntimeEnv({
    TRANSAK_ENV: 'PRODUCTION',
    VITE_TRANSAK_ENV: 'PRODUCTION',
  });
  assert.equal(matched.ok, true);
  assert.equal(matched.source, 'both_matched');

  const conflict = resolveTransakRuntimeEnv({
    TRANSAK_ENV: 'PRODUCTION',
    VITE_TRANSAK_ENV: 'STAGING',
  });
  assert.equal(conflict.ok, false);
  assert.equal(conflict.code, 'ENV_CONFLICT');
  assert.equal(conflict.envMismatch, true);
  assert.equal(conflict.isProduction, false);

  const invalid = resolveTransakRuntimeEnv({ TRANSAK_ENV: 'LIVE' });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.code, 'INVALID_ENV');
});

test('resolveMoonPayRuntimeEnv and validateMoonPayConfig enforce environment parity and key prefixes', () => {
  const def = resolveMoonPayRuntimeEnv({});
  assert.equal(def.ok, true);
  assert.equal(def.environment, 'SANDBOX');
  assert.equal(def.source, 'default_sandbox');
  assert.equal(def.widgetBaseUrl, 'https://buy-sandbox.moonpay.com');

  const prod = resolveMoonPayRuntimeEnv({
    MOONPAY_ENV: 'PRODUCTION',
    VITE_MOONPAY_ENV: 'PRODUCTION',
  });
  assert.equal(prod.ok, true);
  assert.equal(prod.isProduction, true);
  assert.equal(prod.source, 'both_matched');
  assert.equal(prod.widgetBaseUrl, 'https://buy.moonpay.com');

  const conflict = resolveMoonPayRuntimeEnv({
    MOONPAY_ENV: 'PRODUCTION',
    VITE_MOONPAY_ENV: 'SANDBOX',
  });
  assert.equal(conflict.ok, false);
  assert.equal(conflict.code, 'ENV_CONFLICT');
  assert.equal(conflict.envMismatch, true);

  const testKeysInProd = validateMoonPayConfig({
    MOONPAY_ENV: 'PRODUCTION',
    VITE_MOONPAY_ENV: 'PRODUCTION',
    VITE_MOONPAY_API_KEY: 'pk_test_123456',
    MOONPAY_SECRET_KEY: 'sk_test_123456',
  });
  assert.equal(testKeysInProd.ok, false);
  assert.equal(testKeysInProd.code, 'ENV_API_KEY_MISMATCH');

  const liveKeysInSandbox = validateMoonPayConfig({
    MOONPAY_ENV: 'SANDBOX',
    VITE_MOONPAY_ENV: 'SANDBOX',
    VITE_MOONPAY_API_KEY: 'pk_live_123456',
    MOONPAY_SECRET_KEY: 'sk_live_123456',
  });
  assert.equal(liveKeysInSandbox.ok, false);
  assert.equal(liveKeysInSandbox.code, 'ENV_API_KEY_MISMATCH');

  const conflictVal = validateMoonPayConfig({
    MOONPAY_ENV: 'PRODUCTION',
    VITE_MOONPAY_ENV: 'SANDBOX',
    VITE_MOONPAY_API_KEY: 'pk_live_123456',
    MOONPAY_SECRET_KEY: 'sk_live_123456',
  });
  assert.equal(conflictVal.ok, false);
  assert.match(conflictVal.error || '', /Conflito crítico/i);

  const validLive = validateMoonPayConfig({
    MOONPAY_ENV: 'PRODUCTION',
    VITE_MOONPAY_ENV: 'PRODUCTION',
    VITE_MOONPAY_API_KEY: 'pk_live_123456',
    MOONPAY_SECRET_KEY: 'sk_live_123456',
    MOONPAY_WEBHOOK_KEY: 'wk_live_123456',
  });
  assert.equal(validLive.ok, true);
});

test('buildAllServicesStatus includes Transak & MoonPay, fails closed on conflict, and never fakes LIVE ATIVO', async () => {
  await withEnvAsync(
    {
      BITGO_ACCESS_TOKEN: undefined,
      BITGO_ENTERPRISE_ID: undefined,
      TRANSAK_ENV: undefined,
      VITE_TRANSAK_ENV: undefined,
      VITE_TRANSAK_API_KEY: undefined,
      TRANSAK_API_SECRET: undefined,
      MOONPAY_ENV: undefined,
      VITE_MOONPAY_ENV: undefined,
      VITE_MOONPAY_API_KEY: undefined,
      MOONPAY_SECRET_KEY: undefined,
      MOONPAY_WEBHOOK_KEY: undefined,
    },
    async () => {
      const report = await buildAllServicesStatus('production');
      assert.equal(report.ok, true);
      assert.equal(report.environment, 'production');
      assert.equal(report.services.length, 18);

      const transak = report.services.find((s) => s.id === 'transak');
      const moonpay = report.services.find((s) => s.id === 'moonpay');
      assert.ok(transak, 'transak must be present in serviceRegistry');
      assert.ok(moonpay, 'moonpay must be present in serviceRegistry');
      assert.equal(transak?.readinessState, 'NÃO CONFIGURADO');
      assert.equal(moonpay?.readinessState, 'NÃO CONFIGURADO');

      const fakeLive = report.services.filter((s) => s.readinessState === 'LIVE ATIVO');
      assert.equal(fakeLive.length, 0, 'Must never emit LIVE ATIVO without verified production proof');
    },
  );

  await withEnvAsync(
    {
      BITGO_ACCESS_TOKEN: undefined,
      TRANSAK_ENV: 'PRODUCTION',
      VITE_TRANSAK_ENV: 'STAGING',
      MOONPAY_ENV: 'PRODUCTION',
      VITE_MOONPAY_ENV: 'SANDBOX',
    },
    async () => {
      const report = await buildAllServicesStatus('production');
      const transak = report.services.find((s) => s.id === 'transak');
      const moonpay = report.services.find((s) => s.id === 'moonpay');
      assert.equal(transak?.readinessState, 'ERRO');
      assert.equal(transak?.connectionState, 'error');
      assert.equal(moonpay?.readinessState, 'ERRO');
      assert.equal(moonpay?.connectionState, 'error');
    },
  );
});

test('Master Admin integrations UI removes hardcoded sandbox query and server routes enforce env resolvers', () => {
  const adminTabPath = path.resolve(process.cwd(), 'src/components/views/AdminIntegrationsTab.tsx');
  const adminTab = fs.readFileSync(adminTabPath, 'utf8');
  assert.equal(
    adminTab.includes('/api/finance/services/status?env=sandbox'),
    false,
    'AdminIntegrationsTab must not hardcode env=sandbox',
  );
  assert.equal(
    adminTab.includes('/api/finance/services/status?env=${targetEnv}'),
    true,
    'AdminIntegrationsTab must request the selected environment dynamically',
  );
  assert.equal(adminTab.includes('Production / LIVE'), true);
  assert.equal(adminTab.includes('Sandbox / Staging'), true);
  assert.equal(adminTab.includes('readinessState'), true);

  const serverPath = path.resolve(process.cwd(), 'server.ts');
  const serverSrc = fs.readFileSync(serverPath, 'utf8');
  assert.equal(
    serverSrc.includes('process.env.VITE_TRANSAK_ENV'),
    false,
    'server.ts must read Transak env via resolveTransakRuntimeEnv, not raw VITE_TRANSAK_ENV',
  );
  assert.equal(
    serverSrc.includes('process.env.VITE_MOONPAY_ENV'),
    false,
    'server.ts must read MoonPay env via resolveMoonPayRuntimeEnv, not raw VITE_MOONPAY_ENV',
  );
  assert.equal(serverSrc.includes('resolveTransakRuntimeEnv(process.env)'), true);
  assert.equal(serverSrc.includes('resolveMoonPayRuntimeEnv(process.env)'), true);
  assert.equal(serverSrc.includes('resolveBitgoWebhookOrigin('), true);
  assert.equal(serverSrc.includes('fetchBitgoJwks('), true);
  assert.equal(serverSrc.includes('WIDGET_ORIGIN_ENV_MISMATCH'), true);
  assert.equal(serverSrc.includes('environmentSource: transakEnv.source'), true);
  assert.equal(serverSrc.includes('credentialsConfigured'), true);
});

test('DepositView syncs Transak environment from backend, displays PRODUCTION badge, and blocks conflicts or missing LIVE credentials', () => {
  const depositPath = path.resolve(process.cwd(), 'src/components/views/DepositView.tsx');
  const depositSrc = fs.readFileSync(depositPath, 'utf8');

  assert.equal(
    depositSrc.includes('const transakEnv ='),
    false,
    'DepositView must not keep transakEnv as a hardcoded build-time constant',
  );
  assert.equal(
    depositSrc.includes("useState<'STAGING' | 'PRODUCTION'>("),
    true,
    'DepositView must hold transakEnv in reactive state synced from backend',
  );
  assert.equal(
    depositSrc.includes('setTransakEnv(data.environment)'),
    true,
    'DepositView must sync transakEnv from /api/transak/options',
  );
  assert.equal(
    depositSrc.includes('setTransakEnv(payload.environment)'),
    true,
    'DepositView must sync transakEnv from /api/transak/create-session',
  );
  assert.equal(
    depositSrc.includes('setTransakSessionEnv(effectiveEnv)'),
    true,
    'DepositView modal badge must use the session environment returned by the backend',
  );
  assert.equal(
    depositSrc.includes('WIDGET_ORIGIN_ENV_MISMATCH') || depositSrc.includes('actualOrigin !== expectedOrigin'),
    true,
    'DepositView must reject widget URLs whose origin mismatches the resolved environment',
  );
  assert.equal(
    depositSrc.includes('PRODUCTION') && depositSrc.includes('STAGING') && depositSrc.includes('ERRO ENV'),
    true,
    'DepositView must render PRODUCTION, STAGING, or ERRO ENV badges accurately',
  );
  assert.equal(
    depositSrc.includes("transakEnv === 'PRODUCTION' && transakCredentialsReady === false"),
    true,
    'DepositView must block PRODUCTION checkout when LIVE credentials are missing on the server',
  );
  assert.equal(
    depositSrc.includes("transakCredentialsState === 'KEY_ENV_MISMATCH'"),
    true,
    'DepositView must detect and block KEY_ENV_MISMATCH honestly',
  );
  assert.equal(
    depositSrc.includes('credenciais OK'),
    false,
    'DepositView must never show generic credenciais OK just because env vars are present',
  );
  assert.equal(
    depositSrc.includes('aria-expanded={showMoreMethodDetails}'),
    true,
    'DepositView «Ver mais» toggle must expose aria-expanded state',
  );

  const serverPath = path.resolve(process.cwd(), 'server.ts');
  const serverSrc = fs.readFileSync(serverPath, 'utf8');
  assert.equal(serverSrc.includes("code: 'KEY_ENV_MISMATCH'"), true);
  assert.equal(serverSrc.includes('credentialsState'), true);
});
