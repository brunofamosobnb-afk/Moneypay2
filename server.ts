import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  SUPPORTED_CUSTODY_PAIRS,
  findCustodyPair,
  getActiveConfiguredProvider,
  getAllProviderStatuses,
  getCustodyAdapter,
} from './server/custody/index.js';
import { discoverBitgoWallets } from './server/custody/bitgoAdapter.js';
import {
  evaluateBitgoSolanaDepositEvent,
  inspectBitgoSolanaIntegration,
  verifyBitgoSolanaWalletAddressOwnership,
} from './server/custody/bitgoSolana.js';
import {
  evaluateBitgoTronDepositEvent,
  inspectBitgoPrimaryIntegration,
} from './server/custody/bitgoStatus.js';
import {
  resolveUnifiedBitgoWalletId,
  verifyMoonPayAddressCustodyOwnership,
} from './server/custody/walletResolver.js';
import {
  DEFAULT_WEBHOOK_KEY_ID,
  DEFAULT_WEBHOOK_KEY_NAME,
  fetchBitgoJwks,
  fetchBitgoTestJwks,
  generateWebhookSigningKeyPair,
  getPublicWebhookKeySummary,
  listBitgoWebhookKeys,
  registerBitgoWebhookKey,
  resolveBitgoWebhookOrigin,
  revokeBitgoWebhookKey,
  runWebhookCryptoSelfTest,
  setBitgoWebhookSigningEnabled,
  signPolicyWebhookResponse,
  verifyBitgoWebhookJwt,
} from './server/custody/bitgoWebhookKeys.js';
import {
  checkRateLimit,
  markAndCheckWebhookReplay,
  validateAllowedHttpsUrl,
  verifyFirebaseBearerToken,
} from './server/custody/security.js';
import { CustodyEnvironment, CustodyProviderId } from './server/custody/types.js';
import { buildConversionQuote, getLiveRates } from './server/finance/exchangeRates.js';
import {
  buildCardFundingQuote,
  getCardGatewayReadiness,
  initiateCardPaymentFailClosed,
  rejectSensitiveCardData,
  verifyCardWebhookSignature,
} from './server/finance/cardPayments.js';
import { DoubleEntryOperation, validateDoubleEntryOperation } from './server/finance/ledgerEngine.js';
import { buildAllServicesStatus } from './server/finance/serviceRegistry.js';
import {
  cancelP2POrder,
  createP2POffer,
  getP2POfferById,
  getP2POrderById,
  listP2PMessages,
  listP2POffers,
  listUserP2POrders,
  markP2POrderAsPaid,
  openP2POrder,
  P2PPaymentMethodItem,
  raiseP2POrderDispute,
  releaseP2POrderEscrow,
  resolveP2PDispute,
  sendP2PMessage,
  updateP2POfferStatus,
} from './server/finance/p2pMarket.js';
import {
  AdminCopilotContext,
  AiChatTurn,
  runAdminCopilot,
  runSupportAssistant,
} from './server/ai/geminiService.js';
import { sendTransactionalEmail } from './api/_lib/mailer.js';
import {
  depositConfirmedEmail,
  kycStatusEmail,
  quarantineAlertEmail,
  withdrawalCompletedEmail,
} from './api/_lib/emailTemplates.js';
import {
  createTransakApiClient,
  reconcileTransakOrders,
  resolveTransakRuntimeEnv,
  sanitizeFailureReason,
  settleTransakOrder,
  verifyTransakWebhookJwt,
  type TransakDbAdapter,
} from './api/_lib/transakCore.js';
import {
  buildTransakPublicEndpointUrls,
  detectTransakProxyConfig,
  isTransakCloudflareHtml,
  sanitizeTransportError,
  transakOutboundFetch,
} from './api/_lib/transakTransport.js';
import {
  buildMoonPayAdminDiagnostics,
  buildSignedMoonPayWidgetUrl,
  createMoonPayApiClient,
  evaluateMoonPayNetworkCompatibility,
  extractAuthorizedMoonPayWallets,
  findMoonPayAlternativeOptions,
  MOONPAY_ALLOWED_PAYMENT_METHODS,
  MOONPAY_NETWORK_DISPLAY_CODE,
  MOONPAY_NETWORK_LABEL,
  normalizeMoonPayAsset,
  normalizeMoonPayFiat,
  normalizeMoonPayNetwork,
  normalizeMoonPayOrder,
  reconcileMoonPayOrders,
  resolveMoonPayCurrencyCode,
  resolveMoonPayRuntimeEnv,
  settleMoonPayOrder,
  validateMoonPayConfig,
  verifyMoonPaySignUrlRequest,
  verifyMoonPayWebhookSignature,
  type AuthorizedMoonPayNetwork,
  type AuthorizedMoonPayWallets,
  type MoonPayCurrencyDescriptor,
  type MoonPayDbAdapter,
  type MoonPayPaymentMethod,
} from './api/_lib/moonpayCore.js';
import {
  canManageAdminTarget,
  canResolveP2PDispute,
  canViewAllP2POrders,
  evaluateAdminAccess,
  fetchProtectedMemberDocs,
  getRbacAdminFirestoreApp,
  hasAnyPermission,
  hasEmailNotificationPermission,
  resolveAuthorizedPrincipal,
  sanitizeAssignablePermissions,
  type AdminPermission,
  type AuthPrincipal,
} from './api/_lib/authRbac.js';

const __filename =
  typeof import.meta?.url === 'string' ? fileURLToPath(import.meta.url) : process.cwd();
const __dirname =
  typeof import.meta?.url === 'string' ? path.dirname(__filename) : process.cwd();

const DEFAULT_CLIENT_PROJECT_ID = 'brunofamoso-cd74b';

function loadFirebaseAppletConfig(): {
  allowedProjectIds: string[];
  appletProjectId: string;
  appletDatabaseId: string;
} {
  let fileProjectId = '';
  let fileDatabaseId = '';
  try {
    const cfgPath = [
      path.resolve(__dirname, 'firebase-applet-config.json'),
      path.resolve(process.cwd(), 'firebase-applet-config.json'),
    ].find((candidate) => fs.existsSync(candidate));
    if (cfgPath) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
        projectId?: string;
        firestoreDatabaseId?: string;
      };
      fileProjectId = (parsed.projectId || '').trim();
      fileDatabaseId = (parsed.firestoreDatabaseId || '').trim();
    }
  } catch {
    // Fallback below
  }

  const envProjectId =
    process.env.FIREBASE_PROJECT_ID?.trim() || process.env.VITE_FIREBASE_PROJECT_ID?.trim() || '';
  const appletProjectId = fileProjectId || 'waking-veld-qm2sj';
  const appletDatabaseId =
    process.env.FIREBASE_DATABASE_ID?.trim() ||
    process.env.VITE_FIREBASE_DATABASE_ID?.trim() ||
    fileDatabaseId ||
    'ai-studio-71bce536-f7c7-45de-a434-a75306490956';

  return {
    allowedProjectIds: Array.from(
      new Set([envProjectId, DEFAULT_CLIENT_PROJECT_ID, appletProjectId].filter(Boolean)),
    ),
    appletProjectId,
    appletDatabaseId,
  };
}

const {
  allowedProjectIds: allowedFirebaseProjectIds,
  appletProjectId: firebaseProjectId,
  appletDatabaseId: firebaseDatabaseId,
} = loadFirebaseAppletConfig();

function resolveFirestoreDatabaseForProject(projectId: string): string {
  if (projectId === DEFAULT_CLIENT_PROJECT_ID) return '(default)';
  if (projectId === firebaseProjectId) return firebaseDatabaseId;
  return process.env.FIREBASE_DATABASE_ID?.trim() || '(default)';
}

function peekJwtAudience(authHeader?: string): string {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return '';
  try {
    const parts = authHeader.slice(7).trim().split('.');
    if (parts.length !== 3) return '';
    const pad = parts[1].length % 4 === 0 ? '' : '='.repeat(4 - (parts[1].length % 4));
    const json = Buffer.from(parts[1].replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64').toString('utf8');
    return ((JSON.parse(json) as { aud?: string }).aud || '').trim();
  } catch {
    return '';
  }
}

interface RawBodyRequest extends Request {
  rawBody?: Buffer;
}

const app = express();
app.set('trust proxy', 1);

// Basic security headers (do NOT set X-Frame-Options because AI Studio runs in an iframe)
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use(
  express.json({
    limit: '1mb',
    verify: (req: RawBodyRequest, _res: Response, buf: Buffer) => {
      req.rawBody = buf;
    },
  }),
);

function resolveEnv(value: unknown): CustodyEnvironment {
  return value === 'production' ? 'production' : 'sandbox';
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string') return fwd.split(',')[0].trim();
  return req.socket.remoteAddress || 'unknown';
}

/**
 * Middleware: require valid Firebase Auth Bearer ID token on sensitive custody endpoints.
 */
type AuthedRequest = Request & {
  authUser?: { uid: string; email: string; emailVerified: boolean; projectId?: string };
  authPrincipal?: AuthPrincipal;
};

async function requireFirebaseAuth(req: Request, res: Response, next: NextFunction) {
  const verified = await verifyFirebaseBearerToken(req.headers.authorization, allowedFirebaseProjectIds);
  if (!verified || !verified.uid) {
    res.status(401).json({
      ok: false,
      error: 'Autenticação obrigatória com sessão Firebase verificada.',
    });
    return;
  }
  (req as AuthedRequest).authUser = verified;
  next();
}

async function resolvePrincipalForRequest(req: Request): Promise<AuthPrincipal | null> {
  const authed = req as AuthedRequest;
  if (authed.authPrincipal) return authed.authPrincipal;
  const authHeader = String(req.headers.authorization || '');
  const principal = await resolveAuthorizedPrincipal(authHeader, {
    allowedProjects: allowedFirebaseProjectIds,
    defaultProjectId:
      process.env.FIREBASE_PROJECT_ID?.trim() ||
      process.env.VITE_FIREBASE_PROJECT_ID?.trim() ||
      DEFAULT_CLIENT_PROJECT_ID,
    appletProjectId: firebaseProjectId,
    appletDatabaseId: firebaseDatabaseId,
  });
  if (principal) {
    authed.authPrincipal = principal;
    authed.authUser = {
      uid: principal.uid,
      email: principal.email,
      emailVerified: principal.emailVerified,
      projectId: principal.projectId,
    };
  }
  return principal;
}

function requirePermission(...perms: AdminPermission[]) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const principal = await resolvePrincipalForRequest(req);
    if (!principal) {
      res.status(401).json({
        ok: false,
        error: 'Autenticação obrigatória com sessão Firebase verificada.',
      });
      return;
    }
    if (!hasAnyPermission(principal, perms)) {
      res.status(403).json({
        ok: false,
        error: 'Acesso negado: permissões administrativas insuficientes para esta operação.',
      });
      return;
    }
    next();
  };
}

async function requireMasterAdmin(req: Request, res: Response, next: NextFunction) {
  const principal = await resolvePrincipalForRequest(req);
  if (!principal) {
    res.status(401).json({
      ok: false,
      error: 'Autenticação obrigatória com sessão Firebase verificada.',
    });
    return;
  }
  if (!principal.isMasterAdmin) {
    res.status(403).json({
      ok: false,
      error: 'Acesso restrito exclusivamente ao Master Admin autorizado.',
    });
    return;
  }
  next();
}

/**
 * GET /api/admin/rbac/me
 * Returns authoritative backend-verified role and permissions for the signed-in principal.
 */
app.get('/api/admin/rbac/me', async (req: Request, res: Response) => {
  const principal = await resolvePrincipalForRequest(req);
  if (!principal) {
    res.status(401).json({ ok: false, error: 'Autenticação obrigatória.' });
    return;
  }
  res.status(200).json({
    ok: true,
    uid: principal.uid,
    emailVerified: principal.emailVerified,
    isMasterAdmin: principal.isMasterAdmin,
    isActiveAdminOrStaff: principal.isActiveAdminOrStaff,
    role: principal.effectiveRole,
    permissions: principal.permissions,
    source: principal.source,
    customClaims: principal.customClaimsSummary,
  });
});

/**
 * POST /api/admin/members - Master Admin only: create or link admin/staff member.
 */
app.post('/api/admin/members', requireMasterAdmin, async (req: Request, res: Response) => {
  const actor = (req as AuthedRequest).authPrincipal!;
  const body = (req.body || {}) as {
    uid?: string;
    fullName?: string;
    email?: string;
    phone?: string;
    role?: string;
    permissions?: unknown;
    active?: boolean;
  };
  const targetUid = String(body.uid || '').trim();
  const requestedRole = String(body.role || '').trim().toLowerCase();
  const guard = canManageAdminTarget({
    actor,
    targetUid,
    action: 'create',
    requestedRole,
  });
  if (!guard.allowed) {
    res.status(403).json({ ok: false, error: guard.reason });
    return;
  }
  const dbId = resolveFirestoreDatabaseForProject(actor.projectId);
  const adminDb = getRbacAdminFirestoreApp(actor.projectId, dbId);
  if (!adminDb) {
    res.status(503).json({
      ok: false,
      error: 'FIREBASE_SERVICE_ACCOUNT_JSON não configurado no servidor para gravação administrativa.',
    });
    return;
  }
  const perms = sanitizeAssignablePermissions(body.permissions);
  const now = new Date();
  await adminDb.collection('admins').doc(targetUid).set({
    uid: targetUid,
    fullName: String(body.fullName || '').trim().slice(0, 120),
    email: String(body.email || '').trim().toLowerCase().slice(0, 160),
    phone: String(body.phone || '').trim().slice(0, 32),
    role: requestedRole,
    permissions: perms,
    active: body.active !== false,
    createdBy: actor.uid,
    createdAt: now,
    updatedAt: now,
  });
  res.status(201).json({ ok: true, uid: targetUid, role: requestedRole, permissions: perms });
});

/**
 * PUT /api/admin/members/:uid - Master Admin only: promote/demote/suspend/update admin or staff.
 */
app.put('/api/admin/members/:uid', requireMasterAdmin, async (req: Request, res: Response) => {
  const actor = (req as AuthedRequest).authPrincipal!;
  const targetUid = String(req.params.uid || '').trim();
  const body = (req.body || {}) as {
    role?: string;
    permissions?: unknown;
    active?: boolean;
    status?: string;
    fullName?: string;
    phone?: string;
  };
  const isSuspending =
    body.active === false ||
    (typeof body.status === 'string' &&
      ['disabled', 'blocked', 'suspended', 'inactive'].includes(body.status.trim().toLowerCase()));
  const guard = canManageAdminTarget({
    actor,
    targetUid,
    action: isSuspending ? 'suspend' : 'update',
    requestedRole: body.role !== undefined ? String(body.role) : undefined,
  });
  if (!guard.allowed) {
    res.status(403).json({ ok: false, error: guard.reason });
    return;
  }
  const dbId = resolveFirestoreDatabaseForProject(actor.projectId);
  const adminDb = getRbacAdminFirestoreApp(actor.projectId, dbId);
  if (!adminDb) {
    res.status(503).json({
      ok: false,
      error: 'FIREBASE_SERVICE_ACCOUNT_JSON não configurado no servidor para gravação administrativa.',
    });
    return;
  }
  const patch: Record<string, unknown> = { updatedAt: new Date() };
  if (body.role !== undefined) patch.role = String(body.role).trim().toLowerCase();
  if (body.permissions !== undefined) patch.permissions = sanitizeAssignablePermissions(body.permissions);
  if (typeof body.active === 'boolean') patch.active = body.active;
  if (body.fullName !== undefined) patch.fullName = String(body.fullName).trim().slice(0, 120);
  if (body.phone !== undefined) patch.phone = String(body.phone).trim().slice(0, 32);
  await adminDb.collection('admins').doc(targetUid).set(patch, { merge: true });
  res.status(200).json({ ok: true, uid: targetUid });
});

/**
 * DELETE /api/admin/members/:uid - Master Admin only: remove admin/staff (Master Admin cannot be removed).
 */
app.delete('/api/admin/members/:uid', requireMasterAdmin, async (req: Request, res: Response) => {
  const actor = (req as AuthedRequest).authPrincipal!;
  const targetUid = String(req.params.uid || '').trim();
  const guard = canManageAdminTarget({
    actor,
    targetUid,
    action: 'delete',
  });
  if (!guard.allowed) {
    res.status(403).json({ ok: false, error: guard.reason });
    return;
  }
  const dbId = resolveFirestoreDatabaseForProject(actor.projectId);
  const adminDb = getRbacAdminFirestoreApp(actor.projectId, dbId);
  if (!adminDb) {
    res.status(503).json({
      ok: false,
      error: 'FIREBASE_SERVICE_ACCOUNT_JSON não configurado no servidor para remoção administrativa.',
    });
    return;
  }
  await adminDb.collection('admins').doc(targetUid).delete();
  res.status(200).json({ ok: true, deletedUid: targetUid });
});

/**
 * GET /api/custody/status
 * Public non-sensitive status of supported asset/network pairs.
 * Never exposes provider internals (BitGo/Fireblocks), environment variables, secrets, or diagnostics.
 */
app.get('/api/custody/status', (req: Request, res: Response) => {
  const ip = getClientIp(req);
  const rl = checkRateLimit(`status:${ip}`, 60, 60_000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    res.status(429).json({ ok: false, error: 'Demasiados pedidos. Tenta novamente em breve.' });
    return;
  }

  const env = resolveEnv(req.query.env);
  const active = getActiveConfiguredProvider(env);

  res.json({
    ok: true,
    environment: env,
    anyConfigured: Boolean(active),
    supportedPairs: SUPPORTED_CUSTODY_PAIRS.map((p) => ({
      asset: p.asset,
      networkCode: p.networkCode,
      networkName: p.networkName,
      requiresMemoTag: p.requiresMemoTag,
      defaultConfirmations: p.defaultConfirmations,
      defaultMinDeposit: p.defaultMinDeposit,
      defaultNetworkFee: p.defaultNetworkFee,
    })),
    serverTime: new Date().toISOString(),
  });
});

/**
 * POST /api/custody/integrations/test
 * Executes a REAL official API check for BitGo, Fireblocks, or public blockchain RPC nodes.
 * Restricted strictly to Master Admin.
 */
app.post('/api/custody/integrations/test', requireMasterAdmin, async (req: Request, res: Response) => {
  const ip = getClientIp(req);
  const rl = checkRateLimit(`test:${ip}`, 15, 60_000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    res.status(429).json({ ok: false, error: 'Limite de testes excedido. Aguarde um minuto.' });
    return;
  }

  const body = req.body as { provider?: string; environment?: string };
  const env = resolveEnv(body?.environment);
  const target = (body?.provider || '').trim().toLowerCase();

  if (target === 'bitgo') {
    const report = await inspectBitgoPrimaryIntegration(env);
    res.status(report.overallState === 'connected' ? 200 : report.auth.authenticated ? 200 : 503).json({
      ok: report.overallState === 'connected',
      provider: 'bitgo',
      integrationId: 'bitgo',
      environment: report.environment,
      connectionState: report.overallState,
      overallLabel: report.overallLabel,
      canActivateService: report.canActivateService,
      activationBlockers: report.activationBlockers,
      testedAt: report.testedAt,
      latencyMs: report.latencyMs,
      realApiChecked: true,
      message: report.message,
      error: report.error,
      bitgoReport: report,
    });
    return;
  }

  if (target === 'fireblocks') {
    const adapter = getCustodyAdapter(target as CustodyProviderId);
    if (!adapter) {
      res.status(400).json({ ok: false, error: 'Fornecedor de custódia inválido.' });
      return;
    }
    const result = await adapter.testConnection(env);
    res.status(result.ok ? 200 : 503).json(result);
    return;
  }

  // Solana (SPL) is managed automatically through the existing BitGo custody wallet (no SOLANA_RPC_URL required)
  if (target === 'chain_sol') {
    const report = await inspectBitgoSolanaIntegration(env);
    res.status(report.overallState === 'connected' ? 200 : report.wallet.found ? 200 : 503).json({
      ok: report.overallState === 'connected',
      provider: 'bitgo',
      integrationId: 'chain_sol',
      environment: report.environment,
      connectionState: report.connectionStateForUi,
      overallState: report.overallState,
      overallLabel: report.overallLabel,
      canActivateService: report.canActivateService,
      activationBlockers: report.activationBlockers,
      testedAt: report.testedAt,
      latencyMs: report.latencyMs,
      realApiChecked: true,
      message: report.message,
      error: report.error || (report.activationBlockers.length > 0 ? report.activationBlockers[0] : undefined),
      solanaReport: report,
    });
    return;
  }

  // Chain node read-only health check (strictly allowlisted official HTTPS endpoints)
  const chainEnvMap: Record<string, string> = {
    chain_btc: 'BTC_RPC_URL',
    chain_eth: 'ETH_RPC_URL',
    chain_bsc: 'BSC_RPC_URL',
    chain_trx: 'TRON_RPC_URL',
    chain_xrp: 'XRP_RPC_URL',
  };

  if (target in chainEnvMap) {
    const envVar = chainEnvMap[target];
    const configuredUrl = process.env[envVar]?.trim();
    if (!configuredUrl) {
      res.status(503).json({
        ok: false,
        provider: target,
        environment: env,
        connectionState: 'not_configured',
        testedAt: new Date().toISOString(),
        realApiChecked: false,
        message: `Endpoint da rede não configurado no servidor (${envVar} ausente).`,
        error: `Defina a variável segura ${envVar} no servidor para validar o nó / indexador desta blockchain.`,
      });
      return;
    }
    const urlCheck = validateAllowedHttpsUrl(configuredUrl);
    if (!urlCheck.valid) {
      res.status(400).json({
        ok: false,
        provider: target,
        environment: env,
        connectionState: 'error',
        testedAt: new Date().toISOString(),
        realApiChecked: false,
        message: 'URL de nó blockchain bloqueada pela política de segurança.',
        error: urlCheck.reason,
      });
      return;
    }
    res.status(200).json({
      ok: false,
      provider: target,
      environment: env,
      connectionState: 'pending_integration',
      testedAt: new Date().toISOString(),
      realApiChecked: false,
      message: `Variável ${envVar} presente e validada (HTTPS). Aguarda ativação do indexador oficial de blocos.`,
    });
    return;
  }

  const allStatus = await buildAllServicesStatus(env);
  const matchedService = allStatus.services.find((s) => s.id === target);
  if (matchedService) {
    res.status(matchedService.connectionState === 'connected' ? 200 : 503).json({
      ok: matchedService.connectionState === 'connected',
      provider: matchedService.provider,
      integrationId: matchedService.id,
      environment: matchedService.environment,
      connectionState: matchedService.connectionState,
      statusLabelPt: matchedService.statusLabelPt,
      testedAt: matchedService.lastTestedAt,
      realApiChecked: matchedService.realApiChecked,
      message: `${matchedService.statusLabelPt}: ${matchedService.nextAction}`,
      error: matchedService.missingRequirements[0] || undefined,
      serviceStatus: matchedService,
    });
    return;
  }

  res.status(503).json({
    ok: false,
    provider: target || 'unknown',
    environment: env,
    connectionState: 'pending_integration',
    testedAt: new Date().toISOString(),
    realApiChecked: false,
    message: 'Este serviço requer credenciais reais do prestador externo no servidor antes de ativação.',
    error: 'Integração ainda não ligada a uma API externa ativa.',
  });
});

/**
 * POST /api/custody/wallets/diagnose
 * Performs a real, READ-ONLY diagnostic query against BitGo for a given asset/network pair (e.g. USDT / SPL).
 * Never creates fake addresses, never modifies balances, and never exposes secret values.
 */
app.post('/api/custody/wallets/diagnose', requireMasterAdmin, async (req: Request, res: Response) => {
  const authUser = (req as Request & { authUser?: { uid: string } }).authUser;
  const rl = checkRateLimit(`diag:${authUser?.uid || getClientIp(req)}`, 20, 60_000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    res.status(429).json({ ok: false, error: 'Limite de diagnósticos excedido. Aguarde um minuto.' });
    return;
  }

  const body = req.body as {
    provider?: string;
    asset?: string;
    networkCode?: string;
    environment?: string;
    walletId?: string;
  };
  const env = resolveEnv(body?.environment);
  const asset = (body?.asset || '').trim().toUpperCase();
  const networkCode = (body?.networkCode || '').trim().toUpperCase();
  const pair = findCustodyPair(asset, networkCode);

  if (!pair) {
    res.status(400).json({
      ok: false,
      error: `Combinação ${asset || '?'} / ${networkCode || '?'} não suportada pela matriz de custódia.`,
    });
    return;
  }

  const providerId: CustodyProviderId = body?.provider === 'fireblocks' ? 'fireblocks' : 'bitgo';
  const adapter = getCustodyAdapter(providerId);
  if (!adapter || !adapter.diagnoseWallet) {
    res.status(501).json({
      ok: false,
      error: `Diagnóstico detalhado de carteira ainda não disponível para o fornecedor ${providerId}.`,
    });
    return;
  }

  const cleanWalletId = typeof body?.walletId === 'string' ? body.walletId.trim().slice(0, 128) : undefined;
  const result = await adapter.diagnoseWallet({
    pair,
    env,
    walletId: cleanWalletId || undefined,
  });

  // Always return 200 with structured diagnostic payload (ok: false honestly represents failed checks)
  res.status(200).json(result);
});

/**
 * GET /api/custody/bitgo/wallets
 * Read-only discovery of all wallets on BitGo Sandbox (GET /api/v2/wallets).
 * Never creates wallets, never invents IDs/addresses, never exposes BITGO_ACCESS_TOKEN.
 */
app.get('/api/custody/bitgo/wallets', requireMasterAdmin, async (req: Request, res: Response) => {
  const authUser = (req as Request & { authUser?: { uid: string } }).authUser;
  const rl = checkRateLimit(`bgwallets:${authUser?.uid || getClientIp(req)}`, 20, 60_000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    res.status(429).json({ ok: false, error: 'Limite de consultas excedido. Aguarde um minuto.' });
    return;
  }
  const result = await discoverBitgoWallets();
  res.status(result.ok ? 200 : 503).json(result);
});

/**
 * GET /api/custody/bitgo/status
 * Full read-only diagnostic of BitGo primary custody integration.
 * Restricted strictly to Master Admin.
 */
app.get('/api/custody/bitgo/status', requireMasterAdmin, async (req: Request, res: Response) => {
  const authUser = (req as Request & { authUser?: { uid: string } }).authUser;
  const rl = checkRateLimit(`bgstatus:${authUser?.uid || getClientIp(req)}`, 30, 60_000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    res.status(429).json({ ok: false, error: 'Limite de consultas excedido. Aguarde um minuto.' });
    return;
  }
  const env = resolveEnv(req.query.env);
  const report = await inspectBitgoPrimaryIntegration(env);
  res.status(200).json(report);
});

/**
 * GET /api/custody/solana/status
 * Read-only auto-discovery status for Solana (SPL) backed strictly by the existing BitGo custody wallet.
 * Restricted strictly to Master Admin.
 */
app.get('/api/custody/solana/status', requireMasterAdmin, async (req: Request, res: Response) => {
  const authUser = (req as Request & { authUser?: { uid: string } }).authUser;
  const rl = checkRateLimit(`solstatus:${authUser?.uid || getClientIp(req)}`, 30, 60_000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    res.status(429).json({ ok: false, error: 'Limite de consultas excedido. Aguarde um minuto.' });
    return;
  }
  const env = resolveEnv(req.query.env);
  const report = await inspectBitgoSolanaIntegration(env);
  res.status(200).json(report);
});

/**
 * GET /api/custody/bitgo/webhook-keys/status
 * Returns BitGo Test JWKS status, local Ed25519 PUBLIC key summary, and Policy API v1 settings.
 * Restricted strictly to Master Admin.
 */
app.get('/api/custody/bitgo/webhook-keys/status', requireMasterAdmin, async (req: Request, res: Response) => {
  const authUser = (req as Request & { authUser?: { uid: string } }).authUser;
  const rl = checkRateLimit(`whkstatus:${authUser?.uid || getClientIp(req)}`, 30, 60_000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    res.status(429).json({ ok: false, error: 'Limite de consultas excedido.' });
    return;
  }

  const env = resolveEnv(req.query.env);
  const { origin } = resolveBitgoWebhookOrigin(env);
  const [jwks, remote] = await Promise.all([fetchBitgoJwks(env, false), listBitgoWebhookKeys(env)]);
  res.json({
    ok: jwks.ok && remote.ok,
    environment: env,
    apiBaseOrigin: origin,
    jwks: {
      ok: jwks.ok,
      url: jwks.url,
      fetchedAt: jwks.fetchedAt,
      keys: (jwks.doc?.keys || []).map((k) => ({
        kid: k.kid,
        kty: k.kty,
        crv: k.crv,
        alg: k.alg,
        use: k.use,
      })),
      error: jwks.error,
    },
    localKey: getPublicWebhookKeySummary(),
    remote,
    checkedAt: new Date().toISOString(),
  });
});

/**
 * POST /api/custody/bitgo/webhook-keys/generate
 * Generates an Ed25519 key pair strictly server-side; returns ONLY the public JWKS and fingerprint.
 */
app.post('/api/custody/bitgo/webhook-keys/generate', requireMasterAdmin, (req: Request, res: Response) => {
  const body = req.body as { keyId?: string; keyName?: string };
  const result = generateWebhookSigningKeyPair(
    body?.keyId || DEFAULT_WEBHOOK_KEY_ID,
    body?.keyName || DEFAULT_WEBHOOK_KEY_NAME,
  );
  res.status(200).json({ ok: true, ...result });
});

/**
 * POST /api/custody/bitgo/webhook-keys/register
 * Registers the public JWKS on BitGo Test Policy API v1 using an admin-provided X-BitGo-OTP.
 * OTP is forwarded only in-flight and NEVER stored or logged.
 */
app.post('/api/custody/bitgo/webhook-keys/register', requireMasterAdmin, async (req: Request, res: Response) => {
  const authUser = (req as Request & { authUser?: { uid: string } }).authUser;
  const rl = checkRateLimit(`whkreg:${authUser?.uid || getClientIp(req)}`, 10, 60_000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    res.status(429).json({ ok: false, error: 'Limite de registos excedido. Aguarde um minuto.' });
    return;
  }
  const body = req.body as { otp?: string; keyName?: string; env?: string };
  const env = resolveEnv(body?.env ?? req.query.env);
  const result = await registerBitgoWebhookKey({
    otp: String(body?.otp || ''),
    keyName: body?.keyName,
    env,
  });
  res.status(result.ok ? 200 : 400).json(result);
});

/**
 * PUT /api/custody/bitgo/webhook-keys/settings
 * Enables or disables signingEnabled on BitGo Test Policy API v1:
 * PUT /api/policy/v1/enterprises/{ENTERPRISE_ID}/webhooks/settings
 * X-BitGo-OTP (if supplied) is forwarded only in-flight and NEVER stored or logged.
 */
app.put('/api/custody/bitgo/webhook-keys/settings', requireMasterAdmin, async (req: Request, res: Response) => {
  const authUser = (req as Request & { authUser?: { uid: string } }).authUser;
  const rl = checkRateLimit(`whkset:${authUser?.uid || getClientIp(req)}`, 10, 60_000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    res.status(429).json({ ok: false, error: 'Limite de alterações excedido. Aguarde um minuto.' });
    return;
  }
  const body = (req.body || {}) as { signingEnabled?: unknown; otp?: string; env?: string };
  if (typeof body.signingEnabled !== 'boolean') {
    res.status(400).json({ ok: false, error: 'O campo signingEnabled (booleano) é obrigatório.' });
    return;
  }
  const env = resolveEnv(body?.env ?? req.query.env);
  const result = await setBitgoWebhookSigningEnabled({
    signingEnabled: body.signingEnabled,
    otp: typeof body.otp === 'string' ? body.otp : undefined,
    env,
  });
  res.status(result.ok ? 200 : 400).json(result);
});

/**
 * POST /api/custody/bitgo/webhook-keys/rotate
 * Generates a new Ed25519 key pair server-side and registers it on BitGo Test while keeping
 * the previous key active until the replacement is confirmed.
 */
app.post('/api/custody/bitgo/webhook-keys/rotate', requireMasterAdmin, async (req: Request, res: Response) => {
  const body = req.body as { otp?: string; newKeyId?: string; keyName?: string; env?: string };
  const env = resolveEnv(body?.env ?? req.query.env);
  const cleanOtp = String(body?.otp || '').trim();
  if (!/^\d{6,10}$/.test(cleanOtp)) {
    res.status(400).json({ ok: false, error: 'Código X-BitGo-OTP obrigatório (6 a 10 dígitos) para rotação.' });
    return;
  }
  const nextKeyId =
    (body?.newKeyId || '').trim() || `money-pay-webhook-v${Date.now().toString().slice(-6)}`;
  const generated = generateWebhookSigningKeyPair(
    nextKeyId,
    body?.keyName || DEFAULT_WEBHOOK_KEY_NAME,
  );
  const reg = await registerBitgoWebhookKey({ otp: cleanOtp, keyName: body?.keyName, env });
  res.status(reg.ok ? 200 : 400).json({
    ok: reg.ok,
    environment: env,
    rotatedToKeyId: generated.keyId,
    publicJwks: generated.publicJwks,
    fingerprintSha256: generated.fingerprintSha256,
    persistenceWarning: generated.persistenceWarning,
    registration: reg,
  });
});

/**
 * DELETE /api/custody/bitgo/webhook-keys/:keyId
 * Revokes an old Webhook Signing Key ONLY after confirming a replacement active key on BitGo.
 */
app.delete('/api/custody/bitgo/webhook-keys/:keyId', requireMasterAdmin, async (req: Request, res: Response) => {
  const body = (req.body || {}) as { otp?: string; confirmNewKeyId?: string; env?: string };
  const env = resolveEnv(body?.env ?? req.query.env);
  const result = await revokeBitgoWebhookKey({
    keyId: String(req.params.keyId || ''),
    otp: String(body.otp || ''),
    confirmNewKeyId: String(body.confirmNewKeyId || ''),
    env,
  });
  res.status(result.ok ? 200 : 400).json(result);
});

/**
 * POST /api/custody/bitgo/webhook-keys/verify-self-test
 * Runs real cryptographic checks: live BitGo Test JWKS fetch + Ed25519 JWT verify +
 * SHA-256 tamper rejection + unauthorized issuer rejection + replay guard + signed Policy response.
 */
app.post('/api/custody/bitgo/webhook-keys/verify-self-test', requireMasterAdmin, async (_req: Request, res: Response) => {
  const report = await runWebhookCryptoSelfTest();
  res.status(200).json(report);
});

/**
 * POST /api/custody/webhooks/bitgo-policy
 * Official BitGo Test Policy Webhook receiver.
 * Verifies JWT signature against BitGo Test JWKS, validates iss/kid, checks raw body SHA-256,
 * enforces replay protection, and returns a signed Ed25519 response reproducing evaluationId.
 * FAIL-CLOSED: never auto-approves (200) transactions without validated security rules.
 */
app.post('/api/custody/webhooks/bitgo-policy', async (req: RawBodyRequest, res: Response) => {
  const rl = checkRateLimit(`bgpolicy:${getClientIp(req)}`, 120, 60_000);
  if (!rl.allowed) {
    res.status(429).json({ ok: false, error: 'Rate limit exceeded' });
    return;
  }

  const rawBody = req.rawBody || Buffer.from(JSON.stringify(req.body || {}));
  const check = await verifyBitgoWebhookJwt({
    authorizationHeader: req.headers.authorization,
    rawBody,
  });

  if (!check.valid) {
    const status = check.code === 'replay_detected' ? 409 : 401;
    res.status(status).json({
      ok: false,
      code: check.code,
      error: check.reason,
      computedBodySha256Hex: check.computedBodySha256Hex,
    });
    return;
  }

  const bodyObj = (req.body || {}) as { evaluationId?: string };
  const evaluationId = String(bodyObj.evaluationId || check.evaluationId || '');
  // Fail-closed: require explicit manual/policy evaluation — NEVER auto-approve transactions.
  const statusCode = 403;
  const signed = signPolicyWebhookResponse({
    evaluationId,
    statusCode,
    decision: 'pending_review',
    reason: 'Política de segurança MONEY PAY: aprovação automática desativada; requer validação explícita.',
  });

  res.status(statusCode).json({
    ok: false,
    evaluationId,
    statusCode,
    decision: 'pending_review',
    verified: true,
    signedResponseJwt: signed.ok ? signed.jwt : undefined,
    signingKeyId: signed.ok ? signed.keyId : undefined,
    note: signed.ok ? undefined : signed.error,
  });
});

/**
 * POST /api/custody/addresses/request
 * Requests or retrieves a REAL per-customer deposit address from BitGo or Fireblocks.
 * Returns HTTP 503 honestly if no custody provider credentials are configured.
 * NEVER fabricates addresses!
 */
app.post('/api/custody/addresses/request', requireFirebaseAuth, async (req: Request, res: Response) => {
  const authUser = (req as Request & { authUser?: { uid: string } }).authUser;
  const uid = authUser?.uid || '';
  const rl = checkRateLimit(`addr:${uid}`, 20, 60_000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    res.status(429).json({ ok: false, error: 'Demasiados pedidos de endereço. Aguarde um minuto.' });
    return;
  }

  const body = req.body as {
    asset?: string;
    networkCode?: string;
    environment?: string;
    provider?: string;
  };
  const env = resolveEnv(body?.environment);
  const pair = findCustodyPair(body?.asset || '', body?.networkCode || '');

  if (!pair) {
    res.status(400).json({
      ok: false,
      code: 'unsupported_pair',
      error: `Combinação ${body?.asset || '?'} / ${body?.networkCode || '?'} não suportada pela matriz de custódia.`,
    });
    return;
  }

  const requestedProvider =
    body?.provider === 'bitgo' || body?.provider === 'fireblocks'
      ? getCustodyAdapter(body.provider)
      : getActiveConfiguredProvider(env);

  if (!requestedProvider || !requestedProvider.getStatus(env).configured) {
    res.status(503).json({
      ok: false,
      code: 'provider_not_configured',
      environment: env,
      asset: pair.asset,
      networkCode: pair.networkCode,
      error:
        'A geração automática de endereços para esta rede está temporariamente indisponível. Nenhum endereço fictício foi gerado.',
    });
    return;
  }

  const result = await requestedProvider.requestDepositAddress({
    userId: uid,
    pair,
    env,
  });

  res.status(result.ok ? 200 : 503).json(result);
});

/**
 * POST /api/custody/withdrawals/validate
 * Server-side pre-flight validation of withdrawal destination, network, and amount.
 * Never broadcasts a transaction without custody credentials and explicit authorization.
 */
app.post('/api/custody/withdrawals/validate', requireFirebaseAuth, (req: Request, res: Response) => {
  const authUser = (req as Request & { authUser?: { uid: string } }).authUser;
  const rl = checkRateLimit(`wdval:${authUser?.uid || getClientIp(req)}`, 30, 60_000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    res.status(429).json({ ok: false, error: 'Limite de validações excedido.' });
    return;
  }

  const body = req.body as {
    asset?: string;
    networkCode?: string;
    destinationAddress?: string;
    amount?: number;
    environment?: string;
    blockedAddresses?: string[];
  };
  const env = resolveEnv(body?.environment);
  const pair = findCustodyPair(body?.asset || '', body?.networkCode || '');
  if (!pair) {
    res.status(400).json({ ok: false, error: 'Par ativo/rede não suportado pela infraestrutura de custódia.' });
    return;
  }

  const cleanAddr = String(body?.destinationAddress || '').trim();
  const re = new RegExp(pair.addressRegex);
  if (!re.test(cleanAddr)) {
    res.status(400).json({ ok: false, error: `Endereço inválido para a rede ${pair.networkName}.` });
    return;
  }

  const amount = Number(body?.amount) || 0;
  if (amount <= 0 || !Number.isFinite(amount)) {
    res.status(400).json({ ok: false, error: 'Montante de levantamento inválido.' });
    return;
  }

  const blocked = Array.isArray(body?.blockedAddresses)
    ? body.blockedAddresses.map((x) => String(x).trim().toLowerCase())
    : [];
  if (blocked.includes(cleanAddr.toLowerCase())) {
    res.status(403).json({
      ok: false,
      riskLevel: 'blocked',
      error: 'Endereço de destino consta na lista de endereços bloqueados / antifraude.',
    });
    return;
  }

  const active = getActiveConfiguredProvider(env);
  const approxUsd =
    pair.asset === 'BTC'
      ? amount * 95000
      : pair.asset === 'ETH'
      ? amount * 3250
      : pair.asset === 'SOL'
      ? amount * 195
      : pair.asset === 'BNB'
      ? amount * 680
      : pair.asset === 'XRP'
      ? amount * 2.35
      : pair.asset === 'TRX'
      ? amount * 0.25
      : amount;

  const highRisk = approxUsd >= 5000;
  res.json({
    ok: true,
    riskLevel: highRisk ? 'high' : 'normal',
    requiresAdditionalApproval: highRisk,
    networkFee: pair.defaultNetworkFee,
    netAmount: Math.max(0, Number((amount - pair.defaultNetworkFee).toFixed(8))),
    custodyProviderConfigured: Boolean(active),
    broadcastReady: Boolean(active && env === 'production'),
    message: active
      ? highRisk
        ? 'Operação de risco elevado: exigirá aprovação adicional antes da transmissão.'
        : 'Validação de rede e endereço concluída.'
      : 'Formato validado. Transmissão on-chain automática bloqueada até ligação real ao fornecedor de custódia.',
  });
});

/**
 * POST /api/custody/webhooks/:provider
 * Receives official signed webhooks from BitGo (HMAC-SHA256) or Fireblocks (RSA-SHA512).
 * Enforces signature verification AND replay protection.
 */
app.post('/api/custody/webhooks/:provider', (req: RawBodyRequest, res: Response) => {
  const providerId = String(req.params.provider || '').toLowerCase();
  const rl = checkRateLimit(`wh:${providerId}:${getClientIp(req)}`, 120, 60_000);
  if (!rl.allowed) {
    res.status(429).json({ ok: false, error: 'Rate limit exceeded' });
    return;
  }

  if (providerId !== 'bitgo' && providerId !== 'fireblocks') {
    res.status(404).json({ ok: false, error: 'Unknown custody webhook provider' });
    return;
  }

  const adapter = getCustodyAdapter(providerId as CustodyProviderId);
  const rawBody = req.rawBody || Buffer.from(JSON.stringify(req.body || {}));
  const sigResult = adapter?.verifyWebhookSignature({ rawBody, headers: req.headers });

  if (!sigResult?.valid) {
    res.status(401).json({ ok: false, error: sigResult?.reason || 'Assinatura inválida.' });
    return;
  }

  const payloadObj = (req.body || {}) as Record<string, unknown>;
  const payloadCoin = String(payloadObj.coin || '').trim().toLowerCase();
  const isBitgoSolanaTransfer =
    providerId === 'bitgo' &&
    ['tsol', 'sol', 'tsol:usdt', 'sol:usdt', 'tsol:usdc', 'sol:usdc'].includes(payloadCoin);

  if (isBitgoSolanaTransfer) {
    const evaluated = evaluateBitgoSolanaDepositEvent({ payload: payloadObj });
    if (evaluated.duplicateBlocked) {
      res.status(409).json({
        ok: false,
        code: 'duplicate_blocked',
        idempotencyKey: evaluated.idempotencyKey,
        error: evaluated.reason,
      });
      return;
    }
    if (!evaluated.accepted) {
      res.status(400).json({
        ok: false,
        code: 'invalid_solana_event',
        error: evaluated.reason,
      });
      return;
    }
    // Note: Wallet notification webhooks are distinct from Policy Webhook Signing Keys (/bitgo-policy).
    // Credit is ONLY authorized when BitGo confirms finality on Solana (never 32 EVM blocks).
    res.status(202).json({
      ok: true,
      accepted: true,
      provider: 'bitgo',
      networkCode: 'SPL',
      asset: evaluated.asset,
      coin: evaluated.coin,
      txHash: evaluated.txHash || undefined,
      transferId: evaluated.transferId || undefined,
      destinationAddress: evaluated.destinationAddress || undefined,
      destinationValid: evaluated.destinationValid,
      bitgoState: evaluated.bitgoState,
      isConfirmedByBitgo: evaluated.isConfirmedByBitgo,
      creditAllowed: evaluated.creditAllowed,
      idempotencyKey: evaluated.idempotencyKey,
      message: evaluated.reason,
      receivedAt: new Date().toISOString(),
    });
    return;
  }

  const isBitgoTronTransfer =
    providerId === 'bitgo' &&
    ['ttrx', 'trx', 'ttrx:usdt', 'trx:usdt'].includes(payloadCoin);

  if (isBitgoTronTransfer) {
    const evaluated = evaluateBitgoTronDepositEvent({ payload: payloadObj });
    if (evaluated.duplicateBlocked) {
      res.status(409).json({
        ok: false,
        code: 'duplicate_blocked',
        idempotencyKey: evaluated.idempotencyKey,
        error: evaluated.reason,
      });
      return;
    }
    if (!evaluated.accepted) {
      res.status(400).json({
        ok: false,
        code: 'invalid_tron_event',
        error: evaluated.reason,
      });
      return;
    }
    res.status(202).json({
      ok: true,
      accepted: true,
      provider: 'bitgo',
      networkCode: 'TRC20',
      asset: evaluated.asset,
      coin: evaluated.coin,
      txHash: evaluated.txHash || undefined,
      transferId: evaluated.transferId || undefined,
      destinationAddress: evaluated.destinationAddress || undefined,
      destinationValid: evaluated.destinationValid,
      bitgoState: evaluated.bitgoState,
      isConfirmedByBitgo: evaluated.isConfirmedByBitgo,
      creditAllowed: evaluated.creditAllowed,
      idempotencyKey: evaluated.idempotencyKey,
      message: evaluated.reason,
      receivedAt: new Date().toISOString(),
    });
    return;
  }

  const deliveryIdHeader =
    req.headers['x-bitgo-delivery-id'] ||
    req.headers['fireblocks-event-id'] ||
    (req.body as { id?: string; transferId?: string; txHash?: string })?.id ||
    (req.body as { transferId?: string })?.transferId ||
    '';
  const deliveryId = `${providerId}:${String(Array.isArray(deliveryIdHeader) ? deliveryIdHeader[0] : deliveryIdHeader)}`;

  if (!deliveryIdHeader || markAndCheckWebhookReplay(deliveryId)) {
    res.status(409).json({ ok: false, error: 'Evento duplicado ou sem identificador de entrega (proteção anti-replay).' });
    return;
  }

  // Accepted & verified — ready for downstream queue / atomic ledger reconciliation worker.
  res.status(202).json({
    ok: true,
    accepted: true,
    provider: providerId,
    deliveryId,
    receivedAt: new Date().toISOString(),
  });
});

/**
 * GET /api/finance/rates
 * Public read-only live FX & crypto spot prices (CoinGecko + open.er-api.com).
 * Explicitly reports isLive, stale, source, and errors — never fabricates silent fake rates.
 */
app.get('/api/finance/rates', async (req: Request, res: Response) => {
  const rl = checkRateLimit(`rates:${getClientIp(req)}`, 60, 60_000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    res.status(429).json({ ok: false, error: 'Limite de consultas de câmbio excedido.' });
    return;
  }
  const force = req.query.refresh === '1' || req.query.refresh === 'true';
  const snapshot = await getLiveRates(force);
  res.status(snapshot.ok ? 200 : 503).json(snapshot);
});

/**
 * POST /api/finance/rates/quote
 * Computes a server-side conversion preview using live market rates + configured spread/fee.
 */
app.post('/api/finance/rates/quote', requireFirebaseAuth, async (req: Request, res: Response) => {
  const body = (req.body || {}) as {
    fromCurrency?: string;
    toCurrency?: string;
    amountFrom?: number;
    spreadPct?: number;
    feePct?: number;
  };
  const quote = await buildConversionQuote({
    fromCurrency: String(body.fromCurrency || ''),
    toCurrency: String(body.toCurrency || ''),
    amountFrom: Number(body.amountFrom),
    spreadPct: Number(body.spreadPct ?? 0),
    feePct: Number(body.feePct ?? 0),
  });
  res.status(quote.ok ? 200 : 400).json(quote);
});

/**
 * GET /api/finance/services/status
 * Centralized real readiness report for ALL 16 MONEY PAY integrations (requires verified Firebase auth).
 */
app.get('/api/finance/services/status', requireMasterAdmin, async (req: Request, res: Response) => {
  const authUser = (req as Request & { authUser?: { uid: string } }).authUser;
  const rl = checkRateLimit(`svcstatus:${authUser?.uid || getClientIp(req)}`, 20, 60_000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    res.status(429).json({ ok: false, error: 'Limite de consultas excedido.' });
    return;
  }
  const env = resolveEnv(req.query.env);
  const report = await buildAllServicesStatus(env);
  res.status(200).json(report);
});

/**
 * GET /api/custody/balances
 * Returns live BitGo wallet balances across all active chains alongside live market spot prices.
 * Restricted strictly to Master Admin.
 */
app.get('/api/custody/balances', requireMasterAdmin, async (req: Request, res: Response) => {
  const authUser = (req as Request & { authUser?: { uid: string } }).authUser;
  const rl = checkRateLimit(`custbal:${authUser?.uid || getClientIp(req)}`, 30, 60_000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    res.status(429).json({ ok: false, error: 'Limite de consultas excedido.' });
    return;
  }
  const env = resolveEnv(req.query.env);
  const [report, rates] = await Promise.all([
    inspectBitgoPrimaryIntegration(env),
    getLiveRates(false),
  ]);
  res.status(200).json({
    ok: report.ok,
    provider: report.provider,
    environment: report.environment,
    wallets: report.walletSummaries,
    rates,
    testedAt: report.testedAt,
    error: report.ok ? undefined : report.error || report.message,
  });
});

/**
 * GET /api/payments/cards/readiness
 * Returns Visa/Mastercard 3DS2 PSP readiness & environment configuration flags.
 * Restricted strictly to Master Admin so customers never see missing env var diagnostics.
 */
app.get('/api/payments/cards/readiness', requireMasterAdmin, (req: Request, res: Response) => {
  const env = resolveEnv(req.query.env);
  res.status(200).json({ ok: true, ...getCardGatewayReadiness(env) });
});

/**
 * POST /api/payments/cards/quote
 * Quotes Visa/Mastercard wallet loading fee (default 3%) and net credit; rejects any raw PAN/CVV.
 */
app.post('/api/payments/cards/quote', requireFirebaseAuth, (req: Request, res: Response) => {
  const safeCheck = rejectSensitiveCardData(req.body);
  if (!safeCheck.safe) {
    res.status(400).json({
      ok: false,
      code: 'forbidden_raw_card_data',
      error: `Dados sensíveis de cartão rejeitados (${safeCheck.forbiddenField}). Envie apenas marca e montante; nunca envie número completo, MM/AA ou CVV.`,
    });
    return;
  }
  const body = (req.body || {}) as { brand?: string; currency?: string; amount?: number; feePct?: number };
  const quote = buildCardFundingQuote({
    brand: body.brand || 'visa',
    currency: body.currency || 'EUR',
    amount: Number(body.amount),
    feePct: body.feePct,
  });
  res.status(quote.ok ? 200 : 400).json(quote);
});

/**
 * POST /api/payments/cards/initiate
 * Fail-closed 3DS2 card initiation endpoint.
 * Rejects any raw PAN/CVV with HTTP 400 and refuses to simulate charges (HTTP 503) without an approved PSP.
 */
app.post('/api/payments/cards/initiate', requireFirebaseAuth, (req: Request, res: Response) => {
  const safeCheck = rejectSensitiveCardData(req.body);
  if (!safeCheck.safe) {
    res.status(400).json({
      ok: false,
      code: 'forbidden_raw_card_data',
      error: `Dados sensíveis de cartão rejeitados (${safeCheck.forbiddenField}). Apenas tokens PCI-DSS (pspToken) são aceites.`,
    });
    return;
  }
  const authUser = (req as Request & { authUser?: { uid: string } }).authUser;
  const body = (req.body || {}) as {
    idempotencyKey?: string;
    brand?: string;
    currency?: string;
    amount?: number;
    pspToken?: string;
  };
  const result = initiateCardPaymentFailClosed({
    userId: authUser?.uid || '',
    idempotencyKey: String(body.idempotencyKey || ''),
    brand: String(body.brand || 'visa'),
    currency: String(body.currency || 'EUR'),
    amount: Number(body.amount),
    pspToken: body.pspToken,
  });
  res.status(result.httpStatus).json(result);
});

/**
 * POST /api/payments/cards/webhook
 * Signed card PSP webhook receiver (HMAC-SHA256 + anti-replay, fail-closed 401 without secret).
 */
app.post('/api/payments/cards/webhook', (req: RawBodyRequest, res: Response) => {
  const rl = checkRateLimit(`cardwh:${getClientIp(req)}`, 120, 60_000);
  if (!rl.allowed) {
    res.status(429).json({ ok: false, error: 'Rate limit exceeded' });
    return;
  }
  const rawBody = req.rawBody || Buffer.from(JSON.stringify(req.body || {}));
  const bodyObj = (req.body || {}) as { id?: string; eventId?: string };
  const sig = req.headers['x-card-signature'] || req.headers['x-signature'];
  const check = verifyCardWebhookSignature({
    rawBody,
    signatureHeader: sig,
    eventId: String(bodyObj.eventId || bodyObj.id || ''),
  });
  res.status(check.httpStatus).json({
    ok: check.valid,
    code: check.code,
    message: check.reason,
  });
});

/**
 * POST /api/finance/ledger/validate
 * Validates double-entry balance (debit === credit), non-negative user balance invariant,
 * state lifecycle, and idempotency before posting to the ledger.
 */
app.post('/api/finance/ledger/validate', requirePermission('view_ledger', 'manage_custody', 'manage_deposits', 'manage_withdrawals'), (req: Request, res: Response) => {
  const op = (req.body || {}) as DoubleEntryOperation & { recordIdempotency?: boolean };
  const result = validateDoubleEntryOperation(op, {
    recordIdempotency: Boolean(op.recordIdempotency),
  });
  res.status(result.valid ? 200 : result.duplicateBlocked ? 409 : 400).json(result);
});

/**
 * =========================================================================
 * MERCADO P2P (PEER-TO-PEER COM SISTEMA DE ESCROW / GARANTIA NO LEDGER)
 * =========================================================================
 */

// GET /api/p2p/offers - List active offers with optional type, asset, and bank filter
app.get('/api/p2p/offers', (req: Request, res: Response) => {
  const ip = getClientIp(req);
  const rl = checkRateLimit(`p2p_offers:${ip}`, 120, 60_000);
  if (!rl.allowed) {
    res.status(429).json({ ok: false, error: 'Demasiadas consultas de ofertas P2P.' });
    return;
  }
  const type = req.query.type as 'buy' | 'sell' | undefined;
  const asset = req.query.asset as 'USDT' | 'USD' | 'BTC' | undefined;
  const bank = req.query.bank as string | undefined;

  const offers = listP2POffers({ type, asset, paymentMethod: bank });
  res.json({ ok: true, offers });
});

// GET /api/p2p/offers/:id - Get specific offer
app.get('/api/p2p/offers/:id', (req: Request, res: Response) => {
  const offer = getP2POfferById(req.params.id);
  if (!offer) {
    res.status(404).json({ ok: false, error: 'Oferta P2P não encontrada.' });
    return;
  }
  res.json({ ok: true, offer });
});

// POST /api/p2p/offers - Create new ad (verified user)
app.post('/api/p2p/offers', requireFirebaseAuth, (req: Request, res: Response) => {
  const authUser = (req as Request & { authUser?: { uid: string; email: string } }).authUser;
  const uid = authUser?.uid || '';
  const email = authUser?.email || '';

  const rl = checkRateLimit(`p2p_create_offer:${uid}`, 10, 60_000);
  if (!rl.allowed) {
    res.status(429).json({ ok: false, error: 'Limite de criação de anúncios atingido. Aguarda 1 minuto.' });
    return;
  }

  const b = req.body || {};
  const result = createP2POffer({
    creatorId: uid,
    creatorName: String(b.creatorName || email.split('@')[0] || 'Comerciante P2P'),
    creatorEmail: email,
    type: b.type === 'buy' ? 'buy' : 'sell',
    asset: b.asset === 'BTC' ? 'BTC' : b.asset === 'USD' ? 'USD' : 'USDT',
    priceAoa: Number(b.priceAoa),
    totalAmount: Number(b.totalAmount),
    minAoa: Number(b.minAoa),
    maxAoa: Number(b.maxAoa),
    paymentMethods: Array.isArray(b.paymentMethods) ? b.paymentMethods : [],
    terms: b.terms ? String(b.terms) : undefined,
    environment: b.environment === 'production' ? 'production' : 'demo',
  });

  res.status(result.ok ? 201 : 400).json(result);
});

// PUT /api/p2p/offers/:id/status - Update offer status (active, paused, cancelled)
app.put('/api/p2p/offers/:id/status', requireFirebaseAuth, (req: Request, res: Response) => {
  const authUser = (req as Request & { authUser?: { uid: string; email: string } }).authUser;
  const status = req.body?.status as 'active' | 'paused' | 'cancelled';
  const result = updateP2POfferStatus(req.params.id, authUser?.uid || '', status);
  res.status(result.ok ? 200 : 400).json(result);
});

// GET /api/p2p/orders - List user orders
app.get('/api/p2p/orders', requireFirebaseAuth, (req: Request, res: Response) => {
  const authUser = (req as Request & { authUser?: { uid: string; email: string } }).authUser;
  const orders = listUserP2POrders(authUser?.uid || '');
  res.json({ ok: true, orders });
});

// GET /api/p2p/orders/:id - Get order details
app.get('/api/p2p/orders/:id', requireFirebaseAuth, async (req: Request, res: Response) => {
  const principal = await resolvePrincipalForRequest(req);
  if (!principal) {
    res.status(401).json({ ok: false, error: 'Autenticação obrigatória.' });
    return;
  }
  const order = getP2POrderById(req.params.id);
  const isParticipant = Boolean(order && (order.buyerId === principal.uid || order.sellerId === principal.uid));
  if (!order || (!isParticipant && !canViewAllP2POrders(principal))) {
    res.status(404).json({ ok: false, error: 'Ordem P2P não encontrada ou acesso não autorizado.' });
    return;
  }
  res.json({ ok: true, order });
});

// POST /api/p2p/orders - Open order & lock escrow
app.post('/api/p2p/orders', requireFirebaseAuth, (req: Request, res: Response) => {
  const authUser = (req as Request & { authUser?: { uid: string; email: string } }).authUser;
  const uid = authUser?.uid || '';
  const email = authUser?.email || '';

  const rl = checkRateLimit(`p2p_order_open:${uid}`, 15, 60_000);
  if (!rl.allowed) {
    res.status(429).json({ ok: false, error: 'Limite de abertura de ordens excedido. Aguarda 1 minuto.' });
    return;
  }

  const b = req.body || {};
  const offer = getP2POfferById(String(b.offerId || ''));
  if (!offer) {
    res.status(404).json({ ok: false, error: 'Anúncio P2P não encontrado.' });
    return;
  }
  const pm: P2PPaymentMethodItem = b.paymentMethod || offer.paymentMethods[Number(b.paymentMethodIndex) || 0] || offer.paymentMethods[0];
  const cryptoAmount = b.amountCrypto ? Number(b.amountCrypto) : b.amountAoa ? Number((Number(b.amountAoa) / offer.priceAoa).toFixed(6)) : 0;

  const result = openP2POrder({
    offerId: offer.id,
    buyerId: uid,
    buyerName: String(b.takerName || email.split('@')[0] || 'Utilizador P2P'),
    cryptoAmount,
    paymentMethod: pm,
    environment: b.environment === 'production' ? 'production' : 'demo',
  });

  res.status(result.ok ? 201 : 400).json(result);
});

// POST /api/p2p/orders/:id/paid - Buyer marks order as paid
app.post('/api/p2p/orders/:id/paid', requireFirebaseAuth, (req: Request, res: Response) => {
  const authUser = (req as Request & { authUser?: { uid: string; email: string } }).authUser;
  const b = req.body || {};
  const result = markP2POrderAsPaid({
    orderId: req.params.id,
    callerId: authUser?.uid || '',
    paymentProofRef: b.paymentProofRef ? String(b.paymentProofRef) : undefined,
    paymentProofUrl: b.paymentProofUrl ? String(b.paymentProofUrl) : undefined,
  });
  res.status(result.ok ? 200 : 400).json(result);
});

// POST /api/p2p/orders/:id/release - Seller releases funds from Escrow
app.post('/api/p2p/orders/:id/release', requireFirebaseAuth, (req: Request, res: Response) => {
  const authUser = (req as Request & { authUser?: { uid: string; email: string } }).authUser;
  const result = releaseP2POrderEscrow({
    orderId: req.params.id,
    callerId: authUser?.uid || '',
  });
  res.status(result.ok ? 200 : 400).json(result);
});

// POST /api/p2p/orders/:id/cancel - Cancel order (unpaid / expired)
app.post('/api/p2p/orders/:id/cancel', requireFirebaseAuth, (req: Request, res: Response) => {
  const authUser = (req as Request & { authUser?: { uid: string; email: string } }).authUser;
  const b = req.body || {};
  const result = cancelP2POrder({
    orderId: req.params.id,
    callerId: authUser?.uid || '',
    reason: b.reason ? String(b.reason) : undefined,
  });
  res.status(result.ok ? 200 : 400).json(result);
});

// POST /api/p2p/orders/:id/dispute - Raise dispute
app.post('/api/p2p/orders/:id/dispute', requireFirebaseAuth, (req: Request, res: Response) => {
  const authUser = (req as Request & { authUser?: { uid: string; email: string } }).authUser;
  const b = req.body || {};
  const result = raiseP2POrderDispute({
    orderId: req.params.id,
    callerId: authUser?.uid || '',
    reason: String(b.reason || 'Comprovativo não coincide ou pagamento não recebido.'),
  });
  res.status(result.ok ? 200 : 400).json(result);
});

// POST /api/p2p/orders/:id/resolve-dispute - Admin resolves dispute
app.post('/api/p2p/orders/:id/resolve-dispute', requireFirebaseAuth, async (req: Request, res: Response) => {
  const principal = await resolvePrincipalForRequest(req);
  if (!principal) {
    res.status(401).json({ ok: false, error: 'Autenticação obrigatória.' });
    return;
  }
  if (!canResolveP2PDispute(principal)) {
    res.status(403).json({ ok: false, error: 'Apenas administradores autorizados podem resolver disputas P2P.' });
    return;
  }
  const b = req.body || {};
  const result = resolveP2PDispute({
    orderId: req.params.id,
    adminUid: principal.uid,
    resolution: b.resolution === 'refunded_to_seller' ? 'refunded_to_seller' : 'released_to_buyer',
    reason: String(b.reason || 'Decisão administrativa após conferência de extrato bancário.'),
  });
  res.status(result.ok ? 200 : 400).json(result);
});

// GET /api/p2p/orders/:id/messages - Get chat messages
app.get('/api/p2p/orders/:id/messages', requireFirebaseAuth, async (req: Request, res: Response) => {
  const principal = await resolvePrincipalForRequest(req);
  if (!principal) {
    res.status(401).json({ ok: false, error: 'Autenticação obrigatória.' });
    return;
  }
  const messages = listP2PMessages(req.params.id, principal.uid, canViewAllP2POrders(principal));
  res.json({ ok: true, messages });
});

// POST /api/p2p/orders/:id/messages - Send chat message or proof
app.post('/api/p2p/orders/:id/messages', requireFirebaseAuth, (req: Request, res: Response) => {
  const authUser = (req as Request & { authUser?: { uid: string; email: string } }).authUser;
  const b = req.body || {};
  if (!b.text && !b.attachmentUrl) {
    res.status(400).json({ ok: false, error: 'Mensagem vazia.' });
    return;
  }
  const result = sendP2PMessage({
    orderId: req.params.id,
    senderId: authUser?.uid || '',
    senderName: String(b.senderName || authUser?.email?.split('@')[0] || 'Utilizador'),
    text: String(b.text || ''),
    attachmentUrl: b.attachmentUrl ? String(b.attachmentUrl) : undefined,
    isProof: Boolean(b.isProof),
  });
  res.status(result.ok ? 201 : 400).json(result);
});

/**
 * =========================================================================
 * ASSISTENTE IA 24/7 (SUPORTE) & COPILOTO IA ADMIN (GEMINI INTERACTIONS API)
 * =========================================================================
 */

// POST /api/ai/support - 24/7 Customer Support Virtual Assistant
app.post('/api/ai/support', requireFirebaseAuth, async (req: Request, res: Response) => {
  const authUser = (req as Request & { authUser?: { uid: string; email?: string } }).authUser;
  const uid = authUser?.uid || getClientIp(req);
  const rl = checkRateLimit(`ai_support:${uid}`, 25, 60_000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    res.status(429).json({
      ok: false,
      error: 'Limite de perguntas atingido. Aguarde um minuto ou abra um ticket com o suporte humano.',
    });
    return;
  }

  const b = (req.body || {}) as {
    message?: string;
    history?: AiChatTurn[];
    userContext?: { displayName?: string; kycStatus?: string; cardStatus?: string };
  };

  const result = await runSupportAssistant({
    message: String(b.message || ''),
    history: Array.isArray(b.history) ? b.history : [],
    userContext: b.userContext,
  });

  res.status(result.httpStatus).json({
    ok: result.ok,
    reply: result.reply,
    error: result.error,
  });
});

// POST /api/chat - Unified AI route matching Vercel serverless /api/chat
app.post('/api/chat', requireFirebaseAuth, async (req: Request, res: Response) => {
  const authUser = (req as Request & { authUser?: { uid: string; email?: string } }).authUser;
  const uid = authUser?.uid || getClientIp(req);
  const rl = checkRateLimit(`ai_chat:${uid}`, 30, 60_000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    res.status(429).json({ ok: false, error: 'Limite de pedidos à IA atingido. Aguarde um minuto.' });
    return;
  }

  const b = (req.body || {}) as {
    mode?: 'support' | 'admin-copilot';
    message?: string;
    history?: AiChatTurn[];
    userContext?: { displayName?: string; kycStatus?: string; cardStatus?: string };
    context?: AdminCopilotContext;
  };

  if (b.mode === 'admin-copilot') {
    const principal = await resolvePrincipalForRequest(req);
    if (!principal?.isMasterAdmin) {
      res.status(403).json({
        ok: false,
        error: 'Acesso restrito exclusivamente ao Master Admin.',
      });
      return;
    }
    if (!b.context || typeof b.context !== 'object') {
      res.status(400).json({ ok: false, error: 'Contexto do painel Admin em falta.' });
      return;
    }
    const result = await runAdminCopilot({
      message: String(b.message || ''),
      history: Array.isArray(b.history) ? b.history : [],
      context: b.context,
    });
    res.status(result.httpStatus).json({
      ok: result.ok,
      reply: result.reply,
      proposal: result.proposal ?? null,
      error: result.error,
    });
    return;
  }

  const result = await runSupportAssistant({
    message: String(b.message || ''),
    history: Array.isArray(b.history) ? b.history : [],
    userContext: b.userContext,
  });

  res.status(result.httpStatus).json({
    ok: result.ok,
    reply: result.reply,
    error: result.error,
  });
});

// POST /api/ai/admin-copilot - Master Admin exclusive AI Copilot with structured JSON proposals
app.post('/api/ai/admin-copilot', requireMasterAdmin, async (req: Request, res: Response) => {
  const authUser = (req as AuthedRequest).authUser;

  const rl = checkRateLimit(`ai_admin:${authUser?.uid || getClientIp(req)}`, 30, 60_000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    res.status(429).json({
      ok: false,
      error: 'Limite de pedidos ao Copiloto IA atingido. Aguarde um minuto.',
    });
    return;
  }

  const b = (req.body || {}) as {
    message?: string;
    history?: AiChatTurn[];
    context?: AdminCopilotContext;
  };

  if (!b.context || typeof b.context !== 'object') {
    res.status(400).json({ ok: false, error: 'Contexto do painel Admin em falta.' });
    return;
  }

  const result = await runAdminCopilot({
    message: String(b.message || ''),
    history: Array.isArray(b.history) ? b.history : [],
    context: b.context,
  });

  res.status(result.httpStatus).json({
    ok: result.ok,
    reply: result.reply,
    proposal: result.proposal ?? null,
    error: result.error,
  });
});

const TRANSAK_EVM_ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;
const TRANSAK_TRON_ADDRESS_RE = /^T[1-9A-HJ-NP-Za-km-z]{33}$/;
const TRANSAK_BTC_ADDRESS_RE = /^(bc1[a-zA-HJ-NP-Z0-9]{25,87}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/;
const VALID_TRANSAK_ORDER_ID_RE = /^[a-zA-Z0-9_-]{4,128}$/;
const TRANSAK_COMMON_HEADERS = {
  'Content-Type': 'application/json',
  Accept: 'application/json',
  'User-Agent': 'Mozilla/5.0 (compatible; MoneyPay-Server/1.0)',
};

function pickValidTransakEvm(candidates: Array<unknown>): string {
  for (const raw of candidates) {
    const val = typeof raw === 'string' ? raw.trim() : '';
    if (val && !TRANSAK_TRON_ADDRESS_RE.test(val) && TRANSAK_EVM_ADDRESS_RE.test(val)) {
      return val;
    }
  }
  return '';
}

function pickValidTransakBtc(candidates: Array<unknown>): string {
  for (const raw of candidates) {
    const val = typeof raw === 'string' ? raw.trim() : '';
    if (
      val &&
      !TRANSAK_TRON_ADDRESS_RE.test(val) &&
      !TRANSAK_EVM_ADDRESS_RE.test(val) &&
      TRANSAK_BTC_ADDRESS_RE.test(val)
    ) {
      return val;
    }
  }
  return '';
}

function extractPlainPlatformWalletsForTransak(data: Record<string, any> | undefined): {
  bep20: string;
  polygon: string;
  btc: string;
} {
  const netMap = (data?.networkAddresses || {}) as Record<string, unknown>;
  const cryptoMap = (data?.cryptoAddresses || {}) as Record<string, unknown>;

  return {
    bep20: pickValidTransakEvm([
      netMap.bep20,
      netMap.BEP20,
      netMap.bsc,
      netMap.BSC,
      data?.bep20Address,
      cryptoMap.BEP20,
    ]),
    polygon: pickValidTransakEvm([
      netMap.polygon,
      netMap.POLYGON,
      netMap.matic,
      netMap.MATIC,
      data?.polygonAddress,
      cryptoMap.Polygon,
      cryptoMap.POLYGON,
    ]),
    btc: pickValidTransakBtc([netMap.btc, netMap.BTC, data?.btcAddress, cryptoMap.BTC]),
  };
}

async function fetchPlatformWalletsForTransak(authHeader?: string): Promise<{
  wallets: { bep20: string; polygon: string; btc: string };
  foundDoc: boolean;
  restStatus?: number;
}> {
  const empty = { bep20: '', polygon: '', btc: '' };
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { wallets: empty, foundDoc: false };
  }

  const aud = peekJwtAudience(authHeader);
  const finalProjectId =
    aud && allowedFirebaseProjectIds.includes(aud) ? aud : DEFAULT_CLIENT_PROJECT_ID;
  const finalDatabaseId = resolveFirestoreDatabaseForProject(finalProjectId);

  let foundDoc = false;
  let restStatus: number | undefined;

  try {
    const restUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      finalProjectId,
    )}/databases/${encodeURIComponent(finalDatabaseId)}/documents/platformSettings/wallets`;
    const docRes = await fetch(restUrl, {
      headers: { Authorization: authHeader },
    });
    restStatus = docRes.status;
    if (docRes.ok) {
      foundDoc = true;
      const docJson = (await docRes.json().catch(() => ({}))) as {
        fields?: Record<string, any>;
      };
      const fields = docJson.fields || {};
      const netFields = fields.networkAddresses?.mapValue?.fields || {};
      const cryptoFields = fields.cryptoAddresses?.mapValue?.fields || {};

      return {
        foundDoc: true,
        restStatus,
        wallets: {
          bep20: pickValidTransakEvm([
            netFields.bep20?.stringValue,
            netFields.BEP20?.stringValue,
            netFields.bsc?.stringValue,
            netFields.BSC?.stringValue,
            fields.bep20Address?.stringValue,
            cryptoFields.BEP20?.stringValue,
          ]),
          polygon: pickValidTransakEvm([
            netFields.polygon?.stringValue,
            netFields.POLYGON?.stringValue,
            netFields.matic?.stringValue,
            netFields.MATIC?.stringValue,
            fields.polygonAddress?.stringValue,
            cryptoFields.Polygon?.stringValue,
            cryptoFields.POLYGON?.stringValue,
          ]),
          btc: pickValidTransakBtc([
            netFields.btc?.stringValue,
            netFields.BTC?.stringValue,
            fields.btcAddress?.stringValue,
            cryptoFields.BTC?.stringValue,
          ]),
        },
      };
    }
  } catch {
    // Continue to optional Admin SDK fallback
  }

  if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    try {
      const { initializeApp, getApps, cert } = await import('firebase-admin/app');
      type ServiceAccountType = import('firebase-admin/app').ServiceAccount;
      const { getFirestore } = await import('firebase-admin/firestore');
      const appName = `transak-wallets-${finalProjectId}`;
      const existingApp = getApps().find((a) => a.name === appName);
      const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON) as ServiceAccountType & {
        project_id?: string;
      };
      const adminApp =
        existingApp || initializeApp({ credential: cert(sa), projectId: finalProjectId }, appName);
      const adminDb =
        finalDatabaseId && finalDatabaseId !== '(default)'
          ? getFirestore(adminApp, finalDatabaseId)
          : getFirestore(adminApp);
      const snap = await adminDb.collection('platformSettings').doc('wallets').get();
      if (snap.exists) {
        return {
          wallets: extractPlainPlatformWalletsForTransak(snap.data() as Record<string, any>),
          foundDoc: true,
          restStatus,
        };
      }
    } catch {
      // Non-fatal fallback
    }
  }

  return { wallets: empty, foundDoc, restStatus };
}

function isTransakCustomerConflict(status: number, data: Record<string, any>, rawText: string): boolean {
  const combined = `${status} ${JSON.stringify(data || {})} ${rawText || ''}`.toLowerCase();
  return (
    status === 409 ||
    /partnercustomerid|partner_customer_id|already exists|already associated|mismatch|customer.*exist|email.*conflict|conflict/i.test(
      combined,
    )
  );
}

function isTransakCloudflareBlock(rawText: string, contentType?: string | null): boolean {
  const ct = (contentType || '').toLowerCase();
  const sample = (rawText || '').slice(0, 4000).toLowerCase();
  const looksHtml =
    ct.includes('text/html') ||
    sample.includes('<!doctype html') ||
    sample.includes('<html');
  const hasCfMarker =
    sample.includes('cloudflare') ||
    sample.includes('attention required') ||
    sample.includes('you have been blocked') ||
    sample.includes('cf-ray') ||
    sample.includes('just a moment');
  return (looksHtml && hasCfMarker) || looksHtml;
}

function sanitizeTransakReferrerDomain(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .split(',')[0]
    .split('/')[0]
    .split('?')[0]
    .split(':')[0]
    .trim();
  return cleaned || 'usemoneypay.site';
}

function formatReadableTransakError(status: number, data: Record<string, any>, rawText: string): string {
  if (isTransakCloudflareBlock(rawText)) {
    return `Acesso bloqueado temporariamente pelo firewall Cloudflare da Transak (HTTP ${status}).`;
  }
  const errPayload = data?.error || data;
  const nestedMsg =
    typeof data?.error === 'string'
      ? data.error
      : data?.error?.message || data?.message || data?.data?.message;
  if (nestedMsg && typeof nestedMsg === 'string') {
    return sanitizeFailureReason(nestedMsg) || `HTTP ${status}`;
  }
  if (errPayload && typeof errPayload === 'object' && Object.keys(errPayload).length > 0) {
    return sanitizeFailureReason(JSON.stringify(errPayload)) || `HTTP ${status}`;
  }
  const cleanRaw = (rawText || '').trim();
  if (cleanRaw) {
    return sanitizeFailureReason(cleanRaw.slice(0, 300)) || `HTTP ${status}`;
  }
  return `HTTP ${status}`;
}

// POST /api/transak/options - Live Transak EUR/USD -> USDT/USDC/BTC quote, limits & payment options (never fabricated)
app.post('/api/transak/options', requireFirebaseAuth, async (req: Request, res: Response) => {
  const requestId = `req_${crypto.randomBytes(6).toString('hex')}`;
  try {
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined;
    const {
      fiatCurrency,
      fiatAmount,
      cryptoCurrencyCode,
      cryptoCurrency,
      network,
      paymentMethod,
      quoteCountryCode,
    } = req.body || {};

    const rawFiat = String(fiatCurrency || 'EUR').trim().toUpperCase();
    const normalizedFiat = rawFiat === 'AOA' ? 'USD' : rawFiat || 'EUR';
    const cryptoUpper = String(cryptoCurrencyCode || cryptoCurrency || 'USDT').trim().toUpperCase() || 'USDT';
    const reqNet = String(network || '').trim().toLowerCase();
    const numericAmount = Number(fiatAmount);
    const hasValidAmount = Number.isFinite(numericAmount) && numericAmount > 0;
    const allowedQuoteMethods = new Set([
      'credit_debit_card',
      'apple_pay',
      'sepa_bank_transfer',
      'google_pay',
    ]);
    const rawPaymentMethod = String(paymentMethod || '').trim().toLowerCase();
    const resolvedPaymentMethod = allowedQuoteMethods.has(rawPaymentMethod)
      ? rawPaymentMethod
      : undefined;
    const rawCountry = String(quoteCountryCode || '').trim().toUpperCase();
    const resolvedCountryCode = /^[A-Z]{2}$/.test(rawCountry) ? rawCountry : undefined;

    const walletLookup = await fetchPlatformWalletsForTransak(authHeader);
    const pw = walletLookup.wallets;
    const configuredNetworks: Array<{
      id: 'polygon' | 'bsc' | 'ethereum' | 'mainnet';
      code: string;
      label: string;
      assets: string[];
    }> = [];

    const hasPolygon = Boolean((process.env.TRANSAK_ALLOWED_WALLET_POLYGON || '').trim() || pw.polygon);
    const hasBsc = Boolean((process.env.TRANSAK_ALLOWED_WALLET_BSC || '').trim() || pw.bep20);
    const hasEth = Boolean((process.env.TRANSAK_ALLOWED_WALLET_ETHEREUM || '').trim());
    const hasBtc = Boolean((process.env.TRANSAK_ALLOWED_WALLET_BTC || '').trim() || pw.btc);

    if (hasPolygon) {
      configuredNetworks.push({ id: 'polygon', code: 'POLYGON', label: 'Polygon', assets: ['USDT', 'USDC'] });
    }
    if (hasBsc) {
      configuredNetworks.push({ id: 'bsc', code: 'BEP20', label: 'BNB Smart Chain (BEP20)', assets: ['USDT', 'USDC'] });
    }
    if (hasEth) {
      configuredNetworks.push({ id: 'ethereum', code: 'ERC20', label: 'Ethereum (ERC20)', assets: ['USDT', 'USDC'] });
    }
    if (hasBtc) {
      configuredNetworks.push({ id: 'mainnet', code: 'BTC', label: 'Bitcoin (Mainnet)', assets: ['BTC'] });
    }

    const cleanEnvVal = (v?: string) => (v || '').replace(/^['"]|['"]$/g, '').trim();
    const apiKey = cleanEnvVal(process.env.VITE_TRANSAK_API_KEY);
    const apiSecretConfigured = Boolean(cleanEnvVal(process.env.TRANSAK_API_SECRET));
    const apiKeyConfigured = Boolean(apiKey);
    const credentialsConfigured = apiKeyConfigured && apiSecretConfigured;
    const transakEnv = resolveTransakRuntimeEnv(process.env);
    if (!transakEnv.ok) {
      res.status(500).json({
        ok: false,
        code: transakEnv.code,
        error: transakEnv.error,
        environment: transakEnv.environment,
        environmentSource: transakEnv.source,
        envMismatch: transakEnv.envMismatch,
        apiKeyConfigured,
        apiSecretConfigured,
        credentialsConfigured,
      });
      return;
    }
    const isProd = transakEnv.isProduction;
    const environment = transakEnv.environment;
    const apiBaseUrl = transakEnv.apiBaseUrl;
    const rawProxyUrl = cleanEnvVal(process.env.TRANSAK_PROXY_URL);
    const rawProxyMode = cleanEnvVal(process.env.TRANSAK_PROXY_MODE);
    const proxyConfig = detectTransakProxyConfig(rawProxyUrl, rawProxyMode);
    const publicEndpoints = buildTransakPublicEndpointUrls(apiBaseUrl);

    const resolvedNet =
      cryptoUpper === 'BTC'
        ? 'mainnet'
        : reqNet === 'bsc' || reqNet === 'bep20'
        ? 'bsc'
        : reqNet === 'ethereum' || reqNet === 'erc20' || reqNet === 'eth'
        ? 'ethereum'
        : 'polygon';

    const baseResponse = {
      ok: true,
      requestId,
      environment,
      environmentSource: transakEnv.source,
      apiBaseUrl: transakEnv.apiBaseUrl,
      widgetBaseUrl: transakEnv.widgetBaseUrl,
      apiKeyConfigured,
      apiSecretConfigured,
      credentialsConfigured,
      fiatCurrency: normalizedFiat,
      fiatPreserved: rawFiat !== 'AOA',
      cryptoCurrency: cryptoUpper,
      network: resolvedNet,
      configuredNetworks,
      tronSupportedByTransak: false,
      viaProxy: proxyConfig.viaProxy,
      proxyMode: proxyConfig.mode,
    };

    if (!apiKey) {
      const missingKeyMsg = isProd
        ? 'Credencial LIVE VITE_TRANSAK_API_KEY ausente no servidor — checkout de produção bloqueado até configuração completa.'
        : 'Chave Transak ausente no servidor — disponibilidade real não confirmada.';
      res.status(200).json({
        ...baseResponse,
        credentialsState: 'MISSING',
        credentialsHintPt: missingKeyMsg,
        liveAvailable: false,
        paymentOptions: null,
        quote: null,
        fiatHttpStatus: null,
        quoteHttpStatus: null,
        cfBlocked: false,
        endpointVersion: 'none' as const,
        providerError: missingKeyMsg,
        reason: missingKeyMsg,
      });
      return;
    }

    if (proxyConfig.mode === 'invalid') {
      const invalidProxyMsg = proxyConfig.error || 'TRANSAK_PROXY_URL inválida.';
      res.status(200).json({
        ...baseResponse,
        liveAvailable: false,
        paymentOptions: null,
        quote: null,
        fiatHttpStatus: null,
        quoteHttpStatus: null,
        cfBlocked: false,
        endpointVersion: 'none' as const,
        providerError: invalidProxyMsg,
        reason: invalidProxyMsg,
      });
      return;
    }

    const extractSafeProviderMessage = (rawText: string, status: number): string => {
      try {
        const parsed = rawText ? (JSON.parse(rawText) as Record<string, any>) : {};
        const msg =
          parsed?.error?.message ||
          parsed?.message ||
          (typeof parsed?.error === 'string' ? parsed.error : '') ||
          '';
        if (msg) return sanitizeFailureReason(String(msg));
      } catch {
        // non-JSON response
      }
      return `Resposta HTTP ${status} da Transak.`;
    };

    type QuoteErrorCategory =
      | 'BAD_REQUEST'
      | 'UNAUTHORIZED'
      | 'KEY_ENV_MISMATCH'
      | 'CLOUDFLARE_BLOCK'
      | 'FORBIDDEN'
      | 'ENDPOINT_NOT_FOUND'
      | 'RATE_LIMITED'
      | 'PROVIDER_5XX'
      | 'OTHER_HTTP_ERROR';

    const isTransakKeyEnvMismatch = (rawText: string): boolean => {
      const lower = String(rawText || '').toLowerCase();
      return (
        lower.includes('invalid api key') ||
        lower.includes('staging api key') ||
        lower.includes('environment" should be staging') ||
        lower.includes('environment" should be production') ||
        lower.includes('environment should be staging') ||
        lower.includes('environment should be production') ||
        lower.includes('api key and your')
      );
    };

    const classifyTransakHttpError = (
      area: 'fiat' | 'quote',
      status: number,
      isCfBlocked: boolean,
      version: 'v1' | 'v2-fallback',
      rawText: string,
    ): { code: QuoteErrorCategory; message: string } => {
      const endpointPath =
        area === 'fiat'
          ? version === 'v1'
            ? '/fiat/public/v1/currencies/fiat-currencies'
            : '/api/v2/currencies/fiat-currencies'
          : version === 'v1'
          ? '/api/v1/pricing/public/quotes'
          : '/api/v2/pricing/public/quotes';
      const detail = extractSafeProviderMessage(rawText, status);

      if (isCfBlocked) {
        return {
          code: 'CLOUDFLARE_BLOCK',
          message: `Cloudflare WAF bloqueou ${endpointPath} (HTTP ${status}). Necessário IP de saída estático (TRANSAK_PROXY_URL) autorizado na whitelist da Transak (${environment}).`,
        };
      }
      if (!isCfBlocked && (status === 400 || status === 401) && isTransakKeyEnvMismatch(rawText)) {
        return {
          code: 'KEY_ENV_MISMATCH',
          message: `Chave Transak incompatível com ${environment} (HTTP ${status}): a API oficial rejeitou a API key — se for uma chave Staging, substitua por VITE_TRANSAK_API_KEY e TRANSAK_API_SECRET LIVE na Vercel e faça Redeploy.`,
        };
      }
      if (status === 400) {
        return {
          code: 'BAD_REQUEST',
          message: `Parâmetros inválidos na consulta de ${area === 'quote' ? 'cotação' : 'moedas'} (${version}, HTTP 400): ${detail}`,
        };
      }
      if (status === 401) {
        return {
          code: 'UNAUTHORIZED',
          message: `Credenciais da API Transak rejeitadas em ${endpointPath} (HTTP 401): ${detail}`,
        };
      }
      if (status === 403) {
        return {
          code: 'FORBIDDEN',
          message: `Acesso negado pela Transak em ${endpointPath} (HTTP 403 — verifique permissões ou IP autorizado): ${detail}`,
        };
      }
      if (status === 404) {
        return {
          code: 'ENDPOINT_NOT_FOUND',
          message: `Endpoint de ${area === 'quote' ? 'cotação' : 'moedas'} não encontrado na Transak (${endpointPath}, HTTP 404). Não representa erro de cartão, saldo ou utilizador.`,
        };
      }
      if (status === 429) {
        return {
          code: 'RATE_LIMITED',
          message: `Limite de pedidos (rate limit) atingido na Transak em ${endpointPath} (HTTP 429). Tente novamente em instantes.`,
        };
      }
      if (status >= 500) {
        return {
          code: 'PROVIDER_5XX',
          message: `Indisponibilidade temporária do servidor Transak em ${endpointPath} (HTTP ${status}): ${detail}`,
        };
      }
      return {
        code: 'OTHER_HTTP_ERROR',
        message: `Falha ao consultar ${area === 'quote' ? 'cotação' : 'moedas'} (${version}, HTTP ${status}): ${detail}`,
      };
    };

    const fetchWithControlledV1Fallback = async (
      v1Url: string,
      v2FallbackUrl: string,
    ): Promise<{
      resp: globalThis.Response;
      rawText: string;
      cfBlocked: boolean;
      version: 'v1' | 'v2-fallback';
    }> => {
      const headers: Record<string, string> = {
        'User-Agent': TRANSAK_COMMON_HEADERS['User-Agent'],
        Accept: 'application/json',
        'x-api-key': apiKey,
      };
      const first = await transakOutboundFetch(
        v1Url,
        { method: 'GET', headers, signal: AbortSignal.timeout(8_000) },
        { proxyUrl: rawProxyUrl, proxyModeOverride: rawProxyMode, timeoutMs: 8_000 },
      );
      const firstRaw = await first.response.text();
      const firstCf = isTransakCloudflareHtml(firstRaw, first.response.headers.get('content-type'));

      // Never mask 401, 403 (including Cloudflare WAF), or 404 — only fall back to v2 on 405 / 410 / 501.
      const canFallbackToV2 =
        !firstCf && [405, 410, 501].includes(first.response.status);
      if (!canFallbackToV2) {
        return { resp: first.response, rawText: firstRaw, cfBlocked: firstCf, version: 'v1' };
      }

      const second = await transakOutboundFetch(
        v2FallbackUrl,
        { method: 'GET', headers, signal: AbortSignal.timeout(8_000) },
        { proxyUrl: rawProxyUrl, proxyModeOverride: rawProxyMode, timeoutMs: 8_000 },
      );
      const secondRaw = await second.response.text();
      const secondCf = isTransakCloudflareHtml(secondRaw, second.response.headers.get('content-type'));
      return { resp: second.response, rawText: secondRaw, cfBlocked: secondCf, version: 'v2-fallback' };
    };

    let paymentOptions: Array<{
      id: string;
      name: string;
      isActive: boolean;
      minAmount?: number;
      maxAmount?: number;
      processingTime?: string;
    }> | null = null;
    let quote: {
      fiatCurrency: string;
      fiatAmount: number;
      cryptoCurrency: string;
      cryptoAmount: number;
      network: string;
      conversionPrice: number;
      totalFee: number;
      networkFee?: number;
      paymentMethod?: string;
    } | null = null;
    let liveAvailable = false;
    let fiatHttpStatus: number | null = null;
    let quoteHttpStatus: number | null = null;
    let quoteErrorCode: QuoteErrorCategory | null = null;
    let quoteEndpoint: string | null = null;
    let quoteParams: Record<string, string | number> | null = null;
    let cfBlocked = false;
    let fiatErrorCode: QuoteErrorCategory | null = null;
    let endpointVersion: 'v1' | 'v2-fallback' | 'none' = 'none';
    const errors: string[] = [];

    try {
      const fiatRes = await fetchWithControlledV1Fallback(
        publicEndpoints.fiat.v1,
        publicEndpoints.fiat.v2Fallback,
      );
      fiatHttpStatus = fiatRes.resp.status;
      endpointVersion = fiatRes.version;
      if (fiatRes.cfBlocked || !fiatRes.resp.ok) {
        if (fiatRes.cfBlocked) cfBlocked = true;
        const classified = classifyTransakHttpError(
          'fiat',
          fiatRes.resp.status,
          fiatRes.cfBlocked,
          fiatRes.version,
          fiatRes.rawText,
        );
        fiatErrorCode = classified.code;
        errors.push(classified.message);
      } else {
        const fiatJson = JSON.parse(fiatRes.rawText) as {
          response?: Array<Record<string, any>>;
          data?: Array<Record<string, any>>;
        };
        const list = Array.isArray(fiatJson?.response)
          ? fiatJson.response
          : Array.isArray(fiatJson?.data)
          ? fiatJson.data
          : [];
        const match = list.find((c) => String(c?.symbol || '').toUpperCase() === normalizedFiat);
        if (match && Array.isArray(match.paymentOptions)) {
          liveAvailable = true;
          paymentOptions = match.paymentOptions.map((po: Record<string, any>) => ({
            id: String(po?.id || ''),
            name: String(po?.name || po?.id || ''),
            isActive: po?.isActive !== false && po?.isAllowed !== false,
            ...(Number.isFinite(Number(po?.minAmount)) ? { minAmount: Number(po.minAmount) } : {}),
            ...(Number.isFinite(Number(po?.maxAmount)) ? { maxAmount: Number(po.maxAmount) } : {}),
            ...(typeof po?.processingTime === 'string' ? { processingTime: po.processingTime } : {}),
          }));
        } else {
          errors.push(`Moeda ${normalizedFiat} não devolvida com paymentOptions pela Transak.`);
        }
      }
    } catch (fiatErr) {
      errors.push(
        `Erro de transporte ao consultar moedas Transak: ${sanitizeTransportError(fiatErr)}`,
      );
    }

    if (hasValidAmount) {
      try {
        const qParams = new URLSearchParams({
          partnerApiKey: apiKey,
          fiatCurrency: normalizedFiat,
          cryptoCurrency: cryptoUpper,
          fiatAmount: String(numericAmount),
          network: resolvedNet,
          isBuyOrSell: 'BUY',
        });
        if (resolvedPaymentMethod) {
          qParams.set('paymentMethod', resolvedPaymentMethod);
        }
        if (resolvedCountryCode) {
          qParams.set('quoteCountryCode', resolvedCountryCode);
        }
        // Non-secret diagnostic summary (never exposes partnerApiKey)
        quoteParams = {
          fiatCurrency: normalizedFiat,
          cryptoCurrency: cryptoUpper,
          fiatAmount: numericAmount,
          network: resolvedNet,
          isBuyOrSell: 'BUY',
          ...(resolvedPaymentMethod ? { paymentMethod: resolvedPaymentMethod } : {}),
          ...(resolvedCountryCode ? { quoteCountryCode: resolvedCountryCode } : {}),
        };
        const quoteUrls = buildTransakPublicEndpointUrls(apiBaseUrl, qParams.toString());
        const quoteRes = await fetchWithControlledV1Fallback(
          quoteUrls.quotes.v1,
          quoteUrls.quotes.v2Fallback,
        );
        quoteHttpStatus = quoteRes.resp.status;
        quoteEndpoint =
          quoteRes.version === 'v1'
            ? '/api/v1/pricing/public/quotes'
            : '/api/v2/pricing/public/quotes';
        if (endpointVersion === 'none') {
          endpointVersion = quoteRes.version;
        } else if (quoteRes.version === 'v2-fallback') {
          endpointVersion = 'v2-fallback';
        }
        if (quoteRes.cfBlocked || !quoteRes.resp.ok) {
          if (quoteRes.cfBlocked) cfBlocked = true;
          const classified = classifyTransakHttpError(
            'quote',
            quoteRes.resp.status,
            quoteRes.cfBlocked,
            quoteRes.version,
            quoteRes.rawText,
          );
          quoteErrorCode = classified.code;
          if (!quoteRes.cfBlocked || !errors.some((e) => e.includes('Cloudflare WAF'))) {
            errors.push(classified.message);
          }
        } else {
          const qJson = JSON.parse(quoteRes.rawText) as {
            response?: Record<string, any>;
            data?: Record<string, any>;
          };
          const qData = qJson?.response || qJson?.data;
          if (qData && typeof qData === 'object' && Number.isFinite(Number(qData.cryptoAmount))) {
            liveAvailable = true;
            quote = {
              fiatCurrency: String(qData.fiatCurrency || normalizedFiat).toUpperCase(),
              fiatAmount: Number(qData.fiatAmount ?? numericAmount),
              cryptoCurrency: String(qData.cryptoCurrency || cryptoUpper).toUpperCase(),
              cryptoAmount: Number(qData.cryptoAmount),
              network: String(qData.network || resolvedNet),
              conversionPrice: Number(qData.conversionPrice ?? 0),
              totalFee: Number(qData.totalFee ?? 0),
              ...(Number.isFinite(Number(qData.networkFee)) ? { networkFee: Number(qData.networkFee) } : {}),
              ...(typeof qData.paymentMethod === 'string' ? { paymentMethod: qData.paymentMethod } : {}),
            };
          } else {
            errors.push('Transak devolveu resposta de cotação sem cryptoAmount válido.');
          }
        }
      } catch (quoteErr) {
        errors.push(
          `Erro de transporte ao consultar cotação Transak: ${sanitizeTransportError(quoteErr)}`,
        );
      }
    }

    const hasKeyEnvMismatch =
      fiatErrorCode === 'KEY_ENV_MISMATCH' || quoteErrorCode === 'KEY_ENV_MISMATCH';
    const hasAuthRejected =
      fiatErrorCode === 'UNAUTHORIZED' || quoteErrorCode === 'UNAUTHORIZED';
    const credentialsState:
      | 'MISSING'
      | 'PRESENT_UNVERIFIED'
      | 'API_KEY_OK'
      | 'KEY_ENV_MISMATCH'
      | 'AUTH_REJECTED' = !credentialsConfigured
      ? 'MISSING'
      : hasKeyEnvMismatch
        ? 'KEY_ENV_MISMATCH'
        : hasAuthRejected
          ? 'AUTH_REJECTED'
          : liveAvailable
            ? 'API_KEY_OK'
            : 'PRESENT_UNVERIFIED';
    const credentialsHintPt =
      credentialsState === 'KEY_ENV_MISMATCH'
        ? `A API oficial ${environment} da Transak rejeitou a chave configurada (incompatível com ${environment}). Verifique se VITE_TRANSAK_API_KEY e TRANSAK_API_SECRET são chaves ${environment === 'PRODUCTION' ? 'LIVE' : 'STAGING'} e faça Redeploy.`
        : credentialsState === 'AUTH_REJECTED'
          ? `Credenciais Transak rejeitadas pela API oficial (${environment}).`
          : credentialsState === 'MISSING'
            ? `Credenciais Transak em falta no servidor (${!apiKeyConfigured ? 'VITE_TRANSAK_API_KEY' : ''}${!apiKeyConfigured && !apiSecretConfigured ? ' e ' : ''}${!apiSecretConfigured ? 'TRANSAK_API_SECRET' : ''}).`
            : null;
    const providerError = errors.length > 0 ? errors.join(' | ').slice(0, 600) : null;

    res.status(200).json({
      ...baseResponse,
      credentialsState,
      credentialsHintPt,
      liveAvailable,
      paymentOptions,
      quote,
      fiatHttpStatus,
      quoteHttpStatus,
      fiatErrorCode,
      quoteErrorCode,
      quoteEndpoint,
      quoteParams,
      cfBlocked,
      endpointVersion,
      providerError,
      ...(providerError ? { reason: providerError } : {}),
    });
  } catch (err) {
    const safeMsg = sanitizeTransportError(err instanceof Error ? err.message : 'Erro interno');
    res.status(200).json({
      ok: true,
      requestId,
      liveAvailable: false,
      paymentOptions: null,
      quote: null,
      configuredNetworks: [],
      tronSupportedByTransak: false,
      fiatHttpStatus: null,
      quoteHttpStatus: null,
      cfBlocked: false,
      viaProxy: false,
      proxyMode: 'direct' as const,
      endpointVersion: 'none' as const,
      providerError: safeMsg,
      reason: safeMsg,
    });
  }
});

// POST /api/transak/create-session - Create Transak secure widget checkout session
app.post('/api/transak/create-session', requireFirebaseAuth, async (req: Request, res: Response) => {
  const requestId = `req_${crypto.randomBytes(6).toString('hex')}`;
  try {
    const authUser = (req as Request & { authUser?: { uid: string; email?: string } }).authUser;
    const {
      uid,
      email,
      fiatCurrency,
      fiatAmount,
      cryptoCurrency,
      cryptoCurrencyCode,
      network,
      preferredPaymentMethod,
    } = req.body || {};

    const cleanUid = authUser?.uid || '';
    const requestedUid = typeof uid === 'string' ? uid.trim() : '';
    if (!cleanUid) {
      res.status(401).json({ error: 'Sessão Firebase obrigatória para iniciar o checkout.', requestId });
      return;
    }
    if (requestedUid && requestedUid !== cleanUid) {
      res.status(403).json({
        error: 'Identificador de utilizador incompatível com a sessão autenticada.',
        requestId,
      });
      return;
    }

    const numericFiatAmount = Number(fiatAmount);
    if (!Number.isFinite(numericFiatAmount) || numericFiatAmount <= 0) {
      res.status(400).json({ error: 'Parâmetros obrigatórios em falta.', requestId });
      return;
    }

    const cryptoUpper = String(cryptoCurrencyCode || cryptoCurrency || 'USDT')
      .trim()
      .toUpperCase() || 'USDT';
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined;
    const walletLookup = await fetchPlatformWalletsForTransak(authHeader);
    const platformWallets = walletLookup.wallets;

    if (!walletLookup.foundDoc && walletLookup.restStatus === 401) {
      res.status(401).json({
        error: 'Sessão Firebase expirada ou inválida ao consultar carteiras da plataforma. Recarregue e tente novamente.',
        requestId,
      });
      return;
    }

    if (!['USDT', 'USDC', 'BTC'].includes(cryptoUpper)) {
      res.status(400).json({
        error: `Ativo não autorizado para compra por cartão: ${cryptoUpper}. Permitidos: USDT, USDC ou BTC.`,
        requestId,
      });
      return;
    }

    let resolvedNetwork: 'bsc' | 'polygon' | 'ethereum' | 'mainnet' = 'polygon';
    let resolvedWalletAddress = '';

    if (cryptoUpper === 'BTC') {
      resolvedNetwork = 'mainnet';
      resolvedWalletAddress =
        (process.env.TRANSAK_ALLOWED_WALLET_BTC || '').trim() || platformWallets.btc;
      if (!resolvedWalletAddress || !TRANSAK_BTC_ADDRESS_RE.test(resolvedWalletAddress)) {
        res.status(400).json({
          error:
            'Carteira de custódia da plataforma para Bitcoin (mainnet) não configurada. Configure um endereço BTC válido em platformSettings/wallets (ou TRANSAK_ALLOWED_WALLET_BTC).',
          requestId,
        });
        return;
      }
    } else {
      const reqNet = String(network || '').trim().toLowerCase();
      const envPolygon = (process.env.TRANSAK_ALLOWED_WALLET_POLYGON || '').trim();
      const envBsc = (process.env.TRANSAK_ALLOWED_WALLET_BSC || '').trim();
      const envEth = (process.env.TRANSAK_ALLOWED_WALLET_ETHEREUM || '').trim();
      const configuredPolygon = envPolygon || platformWallets.polygon;
      const configuredBsc = envBsc || platformWallets.bep20;

      if (reqNet === 'tron' || reqNet === 'trc20' || reqNet === 'trx') {
        res.status(400).json({
          error:
            'A rede TRON (TRC20) não é suportada pelo checkout EVM da Transak na MONEY PAY. Selecione Polygon ou BNB Smart Chain (BEP20), ou utilize Depósito Cripto Multi-Rede para TRC20.',
          requestId,
        });
        return;
      }

      if (reqNet === 'bsc' || reqNet === 'bep20') {
        resolvedNetwork = 'bsc';
        resolvedWalletAddress = configuredBsc;
      } else if (reqNet === 'ethereum' || reqNet === 'erc20' || reqNet === 'eth') {
        resolvedNetwork = 'ethereum';
        resolvedWalletAddress = envEth;
      } else {
        resolvedNetwork = 'polygon';
        resolvedWalletAddress = configuredPolygon;
      }

      if (!resolvedWalletAddress) {
        res.status(400).json({
          error: `Carteira de custódia autorizada para a rede ${resolvedNetwork} não configurada em platformSettings/wallets (ou variável TRANSAK_ALLOWED_WALLET_${resolvedNetwork.toUpperCase()}). Por segurança, nenhum endereço fixo é utilizado como fallback.`,
          requestId,
        });
        return;
      }

      if (
        TRANSAK_TRON_ADDRESS_RE.test(resolvedWalletAddress) ||
        !TRANSAK_EVM_ADDRESS_RE.test(resolvedWalletAddress)
      ) {
        res.status(400).json({
          error: `Endereço EVM (0x...) inválido configurado para a rede ${resolvedNetwork}. Endereços TRON (T...) não são compatíveis.`,
          requestId,
        });
        return;
      }
    }

    const cleanEnvVal = (v?: string) => (v || '').replace(/^['"]|['"]$/g, '').trim();
    const apiKey = cleanEnvVal(process.env.VITE_TRANSAK_API_KEY);
    const apiSecret = cleanEnvVal(process.env.TRANSAK_API_SECRET);
    const transakEnv = resolveTransakRuntimeEnv(process.env);
    if (!transakEnv.ok) {
      res.status(500).json({
        ok: false,
        requestId,
        code: transakEnv.code,
        error: transakEnv.error,
      });
      return;
    }
    const isProd = transakEnv.isProduction;
    const environment = transakEnv.environment;
    const apiBaseUrl = transakEnv.apiBaseUrl;
    const gatewayBaseUrl = transakEnv.gatewayBaseUrl;

    if (!apiKey || !apiSecret) {
      const missingVars = [
        !apiKey ? 'VITE_TRANSAK_API_KEY' : null,
        !apiSecret ? 'TRANSAK_API_SECRET' : null,
      ].filter(Boolean);
      console.error('[TRANSAK_CREATE_SESSION] Credenciais ausentes no servidor:', {
        requestId,
        environment,
        hasApiKey: Boolean(apiKey),
        hasApiSecret: Boolean(apiSecret),
      });
      res.status(500).json({
        code: 'MISSING_CREDENTIALS',
        environment,
        environmentSource: transakEnv.source,
        error: `Credenciais Transak (${environment}) não configuradas no servidor: ${missingVars.join(', ')}.`,
        requestId,
      });
      return;
    }

    const normalizedFiat = fiatCurrency === 'AOA' ? 'USD' : fiatCurrency || 'USD';
    const cleanEmail =
      (typeof email === 'string' && email.trim()) || authUser?.email?.trim() || undefined;
    const widgetBaseUrl = isProd ? 'https://global.transak.com' : 'https://global-stg.transak.com';

    const rawProxyUrl = cleanEnvVal(process.env.TRANSAK_PROXY_URL);
    const rawProxyMode = cleanEnvVal(process.env.TRANSAK_PROXY_MODE);
    const sessionProxyConfig = detectTransakProxyConfig(rawProxyUrl, rawProxyMode);
    if (sessionProxyConfig.mode === 'invalid') {
      console.warn('[TRANSAK_CREATE_SESSION] TRANSAK_PROXY_URL inválida:', {
        requestId,
        environment,
        proxyMode: sessionProxyConfig.mode,
      });
      res.status(502).json({
        error: sessionProxyConfig.error || 'TRANSAK_PROXY_URL inválida no servidor.',
        requestId,
      });
      return;
    }

    let tokenRes: globalThis.Response;
    try {
      const tokenOut = await transakOutboundFetch(
        `${apiBaseUrl}/partners/api/v2/refresh-token`,
        {
          method: 'POST',
          headers: {
            ...TRANSAK_COMMON_HEADERS,
            'x-api-key': apiKey,
            'api-secret': apiSecret,
          },
          body: JSON.stringify({ apiKey }),
          signal: AbortSignal.timeout(15_000),
        },
        { proxyUrl: rawProxyUrl, proxyModeOverride: rawProxyMode, timeoutMs: 15_000 },
      );
      tokenRes = tokenOut.response;
    } catch (netErr) {
      const msg = sanitizeTransportError(netErr instanceof Error ? netErr.message : String(netErr));
      console.error('[TRANSAK_CREATE_SESSION] Erro de rede/timeout no refresh-token:', {
        requestId,
        environment,
        viaProxy: sessionProxyConfig.viaProxy,
        proxyMode: sessionProxyConfig.mode,
        reason: msg,
      });
      res.status(502).json({
        error: 'Não foi possível contactar o servidor de autenticação da Transak. Tente novamente.',
        requestId,
      });
      return;
    }

    const tokenRawText = await tokenRes.text();
    const tokenBlockedByCf = isTransakCloudflareBlock(tokenRawText, tokenRes.headers.get('content-type'));
    let tokenData: Record<string, any> = {};
    if (!tokenBlockedByCf) {
      try {
        tokenData = tokenRawText ? (JSON.parse(tokenRawText) as Record<string, any>) : {};
      } catch {
        tokenData = {};
      }
    }
    const accessToken =
      typeof tokenData?.data?.accessToken === 'string' ? tokenData.data.accessToken.trim() : '';

    if (tokenBlockedByCf || !tokenRes.ok || !accessToken) {
      const tokenErrText = formatReadableTransakError(tokenRes.status, tokenData || {}, tokenRawText);
      const isKeyEnvMismatch =
        /invalid api key|staging api key|environment.{0,12}should be/i.test(tokenRawText) ||
        /invalid api key|staging api key|environment.{0,12}should be/i.test(tokenErrText);
      console.error('[TRANSAK_CREATE_SESSION] Falha no refresh-token Transak:', {
        requestId,
        environment,
        status: tokenRes.status,
        cfBlocked: tokenBlockedByCf,
        keyEnvMismatch: isKeyEnvMismatch,
        viaProxy: sessionProxyConfig.viaProxy,
        proxyMode: sessionProxyConfig.mode,
        reason: tokenErrText,
      });
      res.status(502).json({
        ...(isKeyEnvMismatch ? { code: 'KEY_ENV_MISMATCH' } : {}),
        environment,
        error: isKeyEnvMismatch
          ? `Credenciais Transak incompatíveis com ${environment}: a API oficial rejeitou a API key (provável uso de chave Staging em Production). Substitua por VITE_TRANSAK_API_KEY e TRANSAK_API_SECRET ${isProd ? 'LIVE' : 'STAGING'} e faça Redeploy.`
          : `Falha ao autenticar na Transak: ${tokenErrText}`,
        requestId,
        transakStatus: tokenRes.status,
        details: tokenBlockedByCf ? { message: tokenErrText } : tokenData,
      });
      return;
    }

    const rawForwarded = Array.isArray(req.headers['x-forwarded-for'])
      ? req.headers['x-forwarded-for'][0]
      : req.headers['x-forwarded-for'];
    const rawCandidateIp = String(rawForwarded || req.socket?.remoteAddress || '')
      .split(',')[0]
      .trim()
      .replace(/^::ffff:/i, '');
    const isLocalOrInvalidIp =
      !rawCandidateIp ||
      rawCandidateIp === 'unknown' ||
      rawCandidateIp === '::1' ||
      rawCandidateIp === '127.0.0.1' ||
      rawCandidateIp === '0.0.0.0' ||
      rawCandidateIp.startsWith('10.') ||
      rawCandidateIp.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(rawCandidateIp);
    const clientIp = isLocalOrInvalidIp ? '8.8.8.8' : rawCandidateIp;

    const widgetHeaders: Record<string, string> = {
      ...TRANSAK_COMMON_HEADERS,
      'access-token': accessToken,
      'x-api-key': apiKey,
      'x-user-ip': clientIp,
    };

    const referrerDomain = sanitizeTransakReferrerDomain(
      Array.isArray(req.headers['x-forwarded-host'])
        ? req.headers['x-forwarded-host'][0]
        : String(req.headers['x-forwarded-host'] || req.headers.host || 'usemoneypay.site'),
    );

    const rawPreferredMethod = String(preferredPaymentMethod || '').trim().toLowerCase();
    const defaultPaymentMethod: 'credit_debit_card' | 'apple_pay' | 'sepa_bank_transfer' =
      rawPreferredMethod === 'apple_pay'
        ? 'apple_pay'
        : rawPreferredMethod === 'sepa_bank_transfer' && normalizedFiat === 'EUR'
        ? 'sepa_bank_transfer'
        : 'credit_debit_card';

    const baseWidgetParams: Record<string, unknown> = {
      apiKey,
      referrerDomain,
      productsAvailed: 'BUY',
      fiatCurrency: normalizedFiat,
      fiatAmount: numericFiatAmount,
      cryptoCurrencyCode: cryptoUpper,
      cryptoCurrencyList: cryptoUpper,
      network: resolvedNetwork,
      walletAddress: resolvedWalletAddress,
      partnerCustomerId: cleanUid,
      disableWalletAddressForm: true,
      defaultPaymentMethod,
      themeColor: '000000',
    };

    const callTransakSession = async (includeEmail: boolean) => {
      const widgetParams: Record<string, unknown> = {
        ...baseWidgetParams,
        partnerCustomerId: cleanUid,
      };
      if (includeEmail && cleanEmail) {
        widgetParams.email = cleanEmail;
      }

      const respOut = await transakOutboundFetch(
        `${gatewayBaseUrl}/api/v2/auth/session`,
        {
          method: 'POST',
          headers: widgetHeaders,
          body: JSON.stringify({ widgetParams }),
          signal: AbortSignal.timeout(15_000),
        },
        { proxyUrl: rawProxyUrl, proxyModeOverride: rawProxyMode, timeoutMs: 15_000 },
      );
      const resp = respOut.response;
      const rawText = await resp.text();
      const blockedByCf = isTransakCloudflareHtml(rawText, resp.headers.get('content-type'));
      let data: Record<string, any> = {};
      if (!blockedByCf) {
        try {
          data = rawText ? (JSON.parse(rawText) as Record<string, any>) : {};
        } catch {
          data = {};
        }
      }
      const sessionId =
        typeof data?.data?.sessionId === 'string'
          ? data.data.sessionId.trim()
          : typeof data?.sessionId === 'string'
          ? data.sessionId.trim()
          : '';
      const rawUrl = typeof data?.data?.widgetUrl === 'string'
        ? data.data.widgetUrl.trim()
        : typeof data?.widgetUrl === 'string'
        ? data.widgetUrl.trim()
        : '';
      let url = rawUrl;
      if (!url && sessionId) {
        const built = new URL(widgetBaseUrl);
        built.searchParams.set('apiKey', apiKey);
        built.searchParams.set('sessionId', sessionId);
        url = built.toString();
      }
      return { resp, rawText, data, url, sessionId, blockedByCf };
    };

    let attempt: Awaited<ReturnType<typeof callTransakSession>>;
    try {
      attempt = await callTransakSession(Boolean(cleanEmail));

      // Never strip partnerCustomerId: on customer conflict, retry with partnerCustomerId only (without email).
      if (
        !attempt.blockedByCf &&
        (!attempt.resp.ok || !attempt.url) &&
        cleanEmail &&
        isTransakCustomerConflict(attempt.resp.status, attempt.data, attempt.rawText)
      ) {
        attempt = await callTransakSession(false);
      }
    } catch (sessionNetErr) {
      const msg = sanitizeTransportError(
        sessionNetErr instanceof Error ? sessionNetErr.message : String(sessionNetErr),
      );
      console.error('[TRANSAK_CREATE_SESSION] Erro de rede/timeout em /auth/session:', {
        requestId,
        environment,
        viaProxy: sessionProxyConfig.viaProxy,
        proxyMode: sessionProxyConfig.mode,
        network: resolvedNetwork,
        crypto: cryptoUpper,
        reason: msg,
      });
      res.status(502).json({
        error: 'Não foi possível gerar a sessão de checkout junto da Transak. Tente novamente.',
        requestId,
      });
      return;
    }

    if (attempt.blockedByCf || !attempt.resp.ok || !attempt.url) {
      const readableReason = formatReadableTransakError(
        attempt.resp.status,
        attempt.data,
        attempt.rawText,
      );
      console.error('[TRANSAK_CREATE_SESSION] Transak rejeitou criação de sessão:', {
        requestId,
        environment,
        status: attempt.resp.status,
        cfBlocked: attempt.blockedByCf,
        viaProxy: sessionProxyConfig.viaProxy,
        proxyMode: sessionProxyConfig.mode,
        network: resolvedNetwork,
        crypto: cryptoUpper,
        referrerDomain,
        reason: readableReason,
      });
      res.status(502).json({
        error: `Falha ao gerar URL do checkout: ${readableReason}`,
        requestId,
        transakStatus: attempt.resp.status,
        details:
          !attempt.blockedByCf && attempt.data && Object.keys(attempt.data).length > 0
            ? attempt.data
            : { message: readableReason },
      });
      return;
    }

    const expectedWidgetOrigin = isProd
      ? 'https://global.transak.com'
      : 'https://global-stg.transak.com';
    let actualWidgetOrigin = '';
    try {
      actualWidgetOrigin = new URL(attempt.url).origin;
    } catch {
      actualWidgetOrigin = '';
    }
    if (actualWidgetOrigin !== expectedWidgetOrigin) {
      console.error('[TRANSAK_CREATE_SESSION] Origem do widgetUrl diverge do ambiente configurado:', {
        requestId,
        environment,
        expectedWidgetOrigin,
        actualWidgetOrigin: actualWidgetOrigin || 'INVALID',
      });
      res.status(502).json({
        code: 'WIDGET_ORIGIN_ENV_MISMATCH',
        environment,
        error: `Segurança: a URL devolvida pela Transak não corresponde ao ambiente ${environment}. Verifique se as credenciais configuradas pertencem a ${environment}.`,
        requestId,
      });
      return;
    }

    res.status(200).json({
      requestId,
      environment,
      environmentSource: transakEnv.source,
      widgetBaseUrl: expectedWidgetOrigin,
      widgetUrl: attempt.url,
      ...(attempt.sessionId ? { sessionId: attempt.sessionId } : {}),
      partnerCustomerId: cleanUid,
      cryptoCurrencyCode: cryptoUpper,
      referrerDomain,
      network: resolvedNetwork,
      walletAddress: resolvedWalletAddress,
      defaultPaymentMethod,
    });
  } catch (error) {
    const safeMsg = sanitizeFailureReason(
      error instanceof Error ? error.message : 'Erro interno no servidor.',
    );
    console.error('[TRANSAK_CREATE_SESSION] Erro inesperado:', {
      requestId,
      name: error instanceof Error ? error.name : 'Error',
      reason: safeMsg || 'UNSPECIFIED',
    });
    res.status(500).json({
      error: safeMsg || 'Erro interno ao gerar checkout Transak.',
      requestId,
    });
  }
});

// POST /api/transak/register-webhook - Admin-only Transak webhook URL registration
app.post('/api/transak/register-webhook', requirePermission('manage_integrations'), async (req: Request, res: Response) => {
  const authUser = (req as AuthedRequest).authUser;
  const uid = authUser?.uid || '';

  const rl = checkRateLimit(`transak_wh_reg:${uid || getClientIp(req)}`, 10, 60_000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    res.status(429).json({ ok: false, error: 'Limite de pedidos excedido. Aguarde um minuto.' });
    return;
  }

  const webhookURL = 'https://usemoneypay.site/api/webhooks/transak';
  const apiKey = process.env.VITE_TRANSAK_API_KEY?.trim();
  const apiSecret = process.env.TRANSAK_API_SECRET?.trim();
  const transakEnv = resolveTransakRuntimeEnv(process.env);
  if (!transakEnv.ok) {
    res.status(500).json({ ok: false, code: transakEnv.code, error: transakEnv.error });
    return;
  }
  const requestedRaw = String(req.body?.environment || '').trim().toUpperCase();
  if (requestedRaw && requestedRaw !== 'STAGING' && requestedRaw !== 'PRODUCTION') {
    res.status(400).json({ ok: false, error: 'Parâmetro environment inválido (use STAGING ou PRODUCTION).' });
    return;
  }
  if (requestedRaw && requestedRaw !== transakEnv.environment) {
    res.status(409).json({
      ok: false,
      code: 'ENV_MISMATCH',
      error: `Ambiente pedido (${requestedRaw}) diverge do ambiente configurado no servidor (${transakEnv.environment}).`,
    });
    return;
  }
  const isProd = transakEnv.isProduction;
  const environment = transakEnv.environment;
  const baseUrl = transakEnv.apiBaseUrl;
  const rawProxyUrl = (process.env.TRANSAK_PROXY_URL || '').trim();
  const rawProxyMode = (process.env.TRANSAK_PROXY_MODE || '').trim();
  const webhookProxyConfig = detectTransakProxyConfig(rawProxyUrl, rawProxyMode);

  const extractSafeMessage = (data: unknown, fallback: string): string => {
    if (typeof data === 'string' && data.trim()) return data.trim();
    if (data && typeof data === 'object') {
      const obj = data as Record<string, any>;
      if (typeof obj.error === 'string' && obj.error.trim()) return obj.error.trim();
      if (typeof obj.error?.message === 'string' && obj.error.message.trim()) return obj.error.message.trim();
      if (typeof obj.message === 'string' && obj.message.trim()) return obj.message.trim();
      if (typeof obj.data?.message === 'string' && obj.data.message.trim()) return obj.data.message.trim();
    }
    return fallback;
  };

  const safeStringify = (value: unknown): string => {
    if (typeof value === 'string') return value;
    try {
      return JSON.stringify(value ?? {});
    } catch {
      return String(value ?? '');
    }
  };

  if (!apiKey || !apiSecret) {
    res.status(500).json({
      success: false,
      message: 'Credenciais Transak (VITE_TRANSAK_API_KEY / TRANSAK_API_SECRET) não configuradas no servidor.',
      details: safeStringify({
        environment,
        hasApiKey: Boolean(apiKey),
        hasApiSecret: Boolean(apiSecret),
      }),
    });
    return;
  }

  try {
    // 1. Obter accessToken ativo via /partners/api/v2/refresh-token
    const tokenOut = await transakOutboundFetch(
      `${baseUrl}/partners/api/v2/refresh-token`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'api-secret': apiSecret,
          'x-api-key': apiKey,
        },
        body: JSON.stringify({ apiKey }),
        signal: AbortSignal.timeout(15_000),
      },
      { proxyUrl: rawProxyUrl, proxyModeOverride: rawProxyMode, timeoutMs: 15_000 },
    );
    const tokenRes = tokenOut.response;

    const tokenRawText = await tokenRes.text();
    let tokenData: unknown = null;
    try {
      tokenData = tokenRawText ? JSON.parse(tokenRawText) : {};
    } catch {
      tokenData = { rawResponse: tokenRawText.slice(0, 500) };
    }

    const tokenObj = tokenData && typeof tokenData === 'object' ? (tokenData as Record<string, any>) : {};
    const accessToken =
      typeof tokenObj?.data?.accessToken === 'string' ? tokenObj.data.accessToken.trim() : '';

    if (!tokenRes.ok || !accessToken) {
      const cfBlocked = /<!doctype html|<html|cloudflare/i.test(tokenRawText.slice(0, 2000));
      const tokenMsg = cfBlocked
        ? `Falha ao autenticar na Transak: bloqueio Cloudflare (HTTP ${tokenRes.status}).`
        : `Falha ao obter accessToken da Transak (HTTP ${tokenRes.status}): ${extractSafeMessage(
            tokenData,
            tokenRes.statusText || 'Resposta inválida.',
          )}`;
      console.error('[TRANSAK_REGISTER_WEBHOOK] Falha no refresh-token:', {
        status: tokenRes.status,
        viaProxy: webhookProxyConfig.viaProxy,
        proxyMode: webhookProxyConfig.mode,
        environment,
        cfBlocked,
      });
      res.status(502).json({
        success: false,
        message: tokenMsg,
        details: safeStringify(
          cfBlocked ? { status: tokenRes.status, cfBlocked: true, environment } : tokenData,
        ),
      });
      return;
    }

    // 2. Atualizar webhook via /api/v2/partner/update-webhook
    const transakOut = await transakOutboundFetch(
      `${baseUrl}/api/v2/partner/update-webhook`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'access-token': accessToken,
          'api-secret': apiSecret,
          'x-api-key': apiKey,
        },
        signal: AbortSignal.timeout(15_000),
        body: JSON.stringify({
          partnerAPISecret: apiSecret,
          webhookURL,
        }),
      },
      { proxyUrl: rawProxyUrl, proxyModeOverride: rawProxyMode, timeoutMs: 15_000 },
    );
    const transakRes = transakOut.response;

    const rawText = await transakRes.text();
    let transakData: unknown = null;
    try {
      transakData = rawText ? JSON.parse(rawText) : {};
    } catch {
      transakData = null;
    }

    if (transakData === null) {
      const cfBlocked = /<!doctype html|<html|cloudflare/i.test(rawText.slice(0, 2000));
      const nonJsonMsg = cfBlocked
        ? `Resposta bloqueada pelo firewall Cloudflare da Transak (HTTP ${transakRes.status}).`
        : `Resposta inesperada da Transak (HTTP ${transakRes.status}).`;
      console.error('[TRANSAK_REGISTER_WEBHOOK] Resposta não-JSON da Transak:', {
        status: transakRes.status,
        viaProxy: webhookProxyConfig.viaProxy,
        proxyMode: webhookProxyConfig.mode,
        environment,
        cfBlocked,
      });
      res
        .status(transakRes.ok ? 502 : transakRes.status >= 400 && transakRes.status < 600 ? transakRes.status : 502)
        .json({
          success: false,
          message: nonJsonMsg,
          details: safeStringify({
            status: transakRes.status,
            cfBlocked,
            environment,
            rawResponse: rawText.slice(0, 500),
          }),
        });
      return;
    }

    if (!transakRes.ok) {
      const errMsg = `Transak HTTP ${transakRes.status}: ${extractSafeMessage(
        transakData,
        transakRes.statusText || 'Falha ao registar webhook.',
      )}`;
      console.error('[TRANSAK_REGISTER_WEBHOOK] Transak rejeitou registo do webhook:', {
        status: transakRes.status,
        viaProxy: webhookProxyConfig.viaProxy,
        proxyMode: webhookProxyConfig.mode,
        environment,
        webhookURL,
      });
      const responseStatus =
        transakRes.status >= 400 && transakRes.status < 600 ? transakRes.status : 502;
      res.status(responseStatus).json({
        success: false,
        message: errMsg,
        details: safeStringify(transakData),
      });
      return;
    }

    const okMsg = extractSafeMessage(
      transakData,
      `Webhook registado com sucesso na Transak (${environment} · HTTP ${transakRes.status}).`,
    );
    res.status(200).json({
      success: true,
      message: okMsg,
      details: safeStringify(transakData),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro interno ao registar webhook da Transak.';
    console.error('[TRANSAK_REGISTER_WEBHOOK] Erro inesperado:', message);
    res.status(500).json({
      success: false,
      message,
      details: JSON.stringify({ error: message }),
    });
  }
});

// Helper: resolve Firebase Admin Firestore instance for Transak routes
async function getTransakAdminFirestore(tokenProjectId: string, tokenDatabaseId: string, appPrefix: string) {
  if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON não configurado no servidor.');
  }
  const { cert, getApps, initializeApp } = await import('firebase-admin/app');
  type ServiceAccountType = import('firebase-admin/app').ServiceAccount;
  const { FieldValue, getFirestore, Timestamp } = await import('firebase-admin/firestore');
  const appName = `${appPrefix}-${tokenProjectId}`;
  const existingApp = getApps().find((a) => a.name === appName);
  const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON) as ServiceAccountType & {
    project_id?: string;
  };
  const adminApp =
    existingApp || initializeApp({ credential: cert(sa), projectId: tokenProjectId }, appName);
  const adminDb =
    tokenDatabaseId && tokenDatabaseId !== '(default)'
      ? getFirestore(adminApp, tokenDatabaseId)
      : getFirestore(adminApp);
  return { adminDb, FieldValue, Timestamp };
}

function isValidCronBearerHeader(authHeader: string): boolean {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!cronSecret || !authHeader.startsWith('Bearer ')) return false;
  const provided = authHeader.slice(7).trim();
  const a = Buffer.from(cronSecret, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// GET/POST /api/transak/verify-order - Idempotent Transak order verification & settlement (owner or admin)
app.all('/api/transak/verify-order', requireFirebaseAuth, async (req: Request, res: Response) => {
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }

  const authUser = (req as Request & { authUser?: { uid: string; email?: string; projectId?: string } }).authUser;
  const callerUid = authUser?.uid || '';
  const callerEmail = (authUser?.email || '').trim().toLowerCase();
  const tokenProjectId = authUser?.projectId || DEFAULT_CLIENT_PROJECT_ID;
  const tokenDatabaseId = resolveFirestoreDatabaseForProject(tokenProjectId);

  const rl = checkRateLimit(`transak_verify:${callerUid || getClientIp(req)}`, 20, 60_000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    res.status(429).json({ ok: false, error: 'Limite de pedidos excedido. Aguarde um minuto.' });
    return;
  }

  const rawOrderId =
    req.method === 'GET' ? String(req.query?.orderId || '').trim() : String(req.body?.orderId || '').trim();

  if (!rawOrderId || !VALID_TRANSAK_ORDER_ID_RE.test(rawOrderId)) {
    res.status(400).json({
      ok: false,
      error: 'Identificador da ordem Transak (orderId) inválido ou em falta.',
    });
    return;
  }

  const apiKey = process.env.VITE_TRANSAK_API_KEY?.trim();
  const apiSecret = process.env.TRANSAK_API_SECRET?.trim();
  const transakEnv = resolveTransakRuntimeEnv(process.env);
  if (!transakEnv.ok) {
    res.status(500).json({ ok: false, code: transakEnv.code, error: transakEnv.error });
    return;
  }
  const isProd = transakEnv.isProduction;
  const environment = transakEnv.environment;

  if (!apiKey || !apiSecret) {
    res.status(500).json({
      ok: false,
      environment,
      error: 'Credenciais Transak (VITE_TRANSAK_API_KEY / TRANSAK_API_SECRET) não configuradas no servidor.',
    });
    return;
  }

  if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    res.status(500).json({
      ok: false,
      orderId: rawOrderId,
      error: 'FIREBASE_SERVICE_ACCOUNT_JSON não configurado no servidor para liquidação atómica.',
    });
    return;
  }

  try {
    const transakClient = createTransakApiClient({
      apiKey,
      apiSecret,
      isProduction: isProd,
      proxyBaseUrl: process.env.TRANSAK_PROXY_URL,
    });

    const orderRes = await transakClient.fetchOrderById(rawOrderId);
    if (!orderRes.ok || !orderRes.data) {
      res.status(orderRes.status >= 400 && orderRes.status < 500 ? orderRes.status : 502).json({
        ok: false,
        environment,
        orderId: rawOrderId,
        transakStatus: orderRes.status,
        error: orderRes.error || 'Falha ao consultar ordem oficial na Transak.',
      });
      return;
    }

    const orderOwnerUid = String(orderRes.data.partnerCustomerId || '').trim();
    const isOwner = Boolean(callerUid && orderOwnerUid && orderOwnerUid === callerUid);
    let isAdmin = false;
    if (!isOwner && callerUid) {
      const principal = await resolvePrincipalForRequest(req);
      isAdmin = hasAnyPermission(principal, ['manage_deposits', 'view_deposits']);
    }

    if (!isOwner && !isAdmin) {
      res.status(403).json({
        ok: false,
        error: 'Acesso negado: esta ordem Transak não pertence à sua conta.',
      });
      return;
    }

    const { adminDb, FieldValue, Timestamp } = await getTransakAdminFirestore(
      tokenProjectId,
      tokenDatabaseId,
      'transak-verify-order',
    );

    const outcome = await settleTransakOrder(
      {
        db: adminDb as unknown as TransakDbAdapter,
        fieldValue: {
          increment: (n: number) => FieldValue.increment(n),
          serverTimestamp: () => FieldValue.serverTimestamp(),
        },
        timestampFromMillis: (ms: number) => Timestamp.fromMillis(ms),
        isProduction: isProd,
      },
      {
        order: orderRes.data,
        source: 'verify_order',
        ...(isAdmin ? {} : { requireOwnerUid: callerUid }),
      },
    );

    if (outcome.ok && outcome.credited && !outcome.alreadyProcessed && outcome.recipientEmail) {
      try {
        const emailPayload = outcome.quarantined
          ? quarantineAlertEmail({
              userName: outcome.recipientName || 'Cliente',
              amount: outcome.amount,
              currency: outcome.asset,
              reason: `Depósito por cartão ($${outcome.fiatAmountUsd}) >= limite preventivo ($${outcome.appliedThresholdUsd}) · Quarentena de ${outcome.appliedQuarantineHours}h.`,
            })
          : depositConfirmedEmail({
              userName: outcome.recipientName || 'Cliente',
              amount: outcome.amount,
              currency: outcome.asset,
              txId: `transak_${outcome.orderId}`,
              fiatAmount: outcome.fiatAmount,
              fiatCurrency: outcome.fiatCurrency,
              networkCode: outcome.networkCode,
            });
        await sendTransactionalEmail({
          to: outcome.recipientEmail,
          subject: emailPayload.subject,
          html: emailPayload.html,
        });
      } catch (mailErr) {
        console.error('[TRANSAK_VERIFY_ORDER] Falha ao enviar e-mail:', {
          orderId: outcome.orderId,
          message: mailErr instanceof Error ? mailErr.message : String(mailErr),
        });
      }
    }

    if (
      outcome.status === 'failed' ||
      outcome.status === 'cancelled' ||
      outcome.status === 'expired' ||
      outcome.status === 'refunded'
    ) {
      console.warn('[TRANSAK_VERIFY_ORDER] Ordem não concluída (sem crédito):', {
        orderId: outcome.orderId,
        environment,
        transakStatus: outcome.transakStatus,
        status: outcome.status,
        paymentOptionId: outcome.paymentOptionId || '',
        reason: outcome.failureReason || outcome.validationErrorCode || 'UNSPECIFIED',
      });
    }

    res.status(outcome.httpStatus).json({
      ok: outcome.ok,
      credited: outcome.credited,
      completed: outcome.completed,
      alreadyProcessed: outcome.alreadyProcessed,
      quarantined: outcome.quarantined,
      environment,
      orderId: outcome.orderId,
      transactionId: `transak_${outcome.orderId}`,
      transakStatus: outcome.transakStatus,
      status: outcome.status,
      asset: outcome.asset,
      networkCode: outcome.networkCode,
      paymentOptionId: outcome.paymentOptionId || '',
      amount: outcome.amount,
      fiatAmount: outcome.fiatAmount,
      fiatCurrency: outcome.fiatCurrency,
      fiatAmountUsd: outcome.fiatAmountUsd,
      feeFiat: outcome.feeFiat,
      ...(outcome.failureReason ? { failureReason: outcome.failureReason } : {}),
      ...(outcome.validationErrorCode ? { code: outcome.validationErrorCode } : {}),
      message: outcome.message,
      ...(outcome.error ? { error: outcome.error } : {}),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro interno ao verificar ordem Transak.';
    res.status(500).json({ ok: false, error: message });
  }
});

// POST /api/transak/confirm-order - Client-triggered confirmation (re-validates strictly against official Transak API)
app.post('/api/transak/confirm-order', requireFirebaseAuth, async (req: Request, res: Response) => {
  const authUser = (req as Request & { authUser?: { uid: string; email?: string; projectId?: string } }).authUser;
  const callerUid = authUser?.uid || '';
  const tokenProjectId = authUser?.projectId || DEFAULT_CLIENT_PROJECT_ID;
  const tokenDatabaseId = resolveFirestoreDatabaseForProject(tokenProjectId);

  if (!callerUid) {
    res.status(401).json({
      ok: false,
      error: 'Autenticação obrigatória com sessão Firebase verificada.',
    });
    return;
  }

  const rl = checkRateLimit(`transak_confirm:${callerUid || getClientIp(req)}`, 20, 60_000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    res.status(429).json({ ok: false, error: 'Limite de pedidos excedido. Aguarde um minuto.' });
    return;
  }

  const rawOrderId = String(req.body?.orderId || '').trim();
  if (!rawOrderId || !VALID_TRANSAK_ORDER_ID_RE.test(rawOrderId)) {
    res.status(400).json({
      ok: false,
      error: 'Identificador da ordem Transak (orderId) inválido ou em falta.',
    });
    return;
  }

  const apiKey = process.env.VITE_TRANSAK_API_KEY?.trim();
  const apiSecret = process.env.TRANSAK_API_SECRET?.trim();
  const transakEnv = resolveTransakRuntimeEnv(process.env);
  if (!transakEnv.ok) {
    res.status(500).json({ ok: false, code: transakEnv.code, error: transakEnv.error });
    return;
  }
  const isProd = transakEnv.isProduction;
  const environment = transakEnv.environment;

  if (!apiKey || !apiSecret) {
    res.status(500).json({
      ok: false,
      environment,
      error: 'Credenciais Transak não configuradas no servidor.',
    });
    return;
  }

  if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    res.status(500).json({
      ok: false,
      orderId: rawOrderId,
      error: 'FIREBASE_SERVICE_ACCOUNT_JSON não configurado no servidor para liquidação atómica.',
    });
    return;
  }

  try {
    const transakClient = createTransakApiClient({
      apiKey,
      apiSecret,
      isProduction: isProd,
      proxyBaseUrl: process.env.TRANSAK_PROXY_URL,
    });

    const orderRes = await transakClient.fetchOrderById(rawOrderId);
    if (!orderRes.ok || !orderRes.data) {
      res.status(orderRes.status >= 400 && orderRes.status < 500 ? orderRes.status : 502).json({
        ok: false,
        environment,
        orderId: rawOrderId,
        transakStatus: orderRes.status,
        error: orderRes.error || 'Falha ao consultar ordem oficial na Transak.',
      });
      return;
    }

    const { adminDb, FieldValue, Timestamp } = await getTransakAdminFirestore(
      tokenProjectId,
      tokenDatabaseId,
      'transak-confirm-order',
    );

    const outcome = await settleTransakOrder(
      {
        db: adminDb as unknown as TransakDbAdapter,
        fieldValue: {
          increment: (n: number) => FieldValue.increment(n),
          serverTimestamp: () => FieldValue.serverTimestamp(),
        },
        timestampFromMillis: (ms: number) => Timestamp.fromMillis(ms),
        isProduction: isProd,
      },
      {
        order: orderRes.data,
        source: 'confirm_order',
        requireOwnerUid: callerUid,
      },
    );

    if (outcome.ok && outcome.credited && !outcome.alreadyProcessed && outcome.recipientEmail) {
      try {
        const emailPayload = outcome.quarantined
          ? quarantineAlertEmail({
              userName: outcome.recipientName || 'Cliente',
              amount: outcome.amount,
              currency: outcome.asset,
              reason: `Depósito por cartão ($${outcome.fiatAmountUsd}) >= limite preventivo ($${outcome.appliedThresholdUsd}) · Quarentena de ${outcome.appliedQuarantineHours}h.`,
            })
          : depositConfirmedEmail({
              userName: outcome.recipientName || 'Cliente',
              amount: outcome.amount,
              currency: outcome.asset,
              txId: `transak_${outcome.orderId}`,
              fiatAmount: outcome.fiatAmount,
              fiatCurrency: outcome.fiatCurrency,
              networkCode: outcome.networkCode,
            });
        await sendTransactionalEmail({
          to: outcome.recipientEmail,
          subject: emailPayload.subject,
          html: emailPayload.html,
        });
      } catch (mailErr) {
        console.error('[TRANSAK_CONFIRM_ORDER] Falha ao enviar e-mail:', {
          orderId: outcome.orderId,
          message: mailErr instanceof Error ? mailErr.message : String(mailErr),
        });
      }
    }

    if (
      outcome.status === 'failed' ||
      outcome.status === 'cancelled' ||
      outcome.status === 'expired' ||
      outcome.status === 'refunded'
    ) {
      console.warn('[TRANSAK_CONFIRM_ORDER] Ordem não concluída (sem crédito):', {
        orderId: outcome.orderId,
        environment,
        transakStatus: outcome.transakStatus,
        status: outcome.status,
        paymentOptionId: outcome.paymentOptionId || '',
        reason: outcome.failureReason || outcome.validationErrorCode || 'UNSPECIFIED',
      });
    }

    res.status(outcome.httpStatus).json({
      ok: outcome.ok,
      credited: outcome.credited,
      completed: outcome.completed,
      alreadyProcessed: outcome.alreadyProcessed,
      quarantined: outcome.quarantined,
      environment,
      orderId: outcome.orderId,
      transactionId: `transak_${outcome.orderId}`,
      transakStatus: outcome.transakStatus,
      status: outcome.status,
      asset: outcome.asset,
      networkCode: outcome.networkCode,
      paymentOptionId: outcome.paymentOptionId || '',
      amount: outcome.amount,
      fiatAmount: outcome.fiatAmount,
      fiatCurrency: outcome.fiatCurrency,
      fiatAmountUsd: outcome.fiatAmountUsd,
      feeFiat: outcome.feeFiat,
      ...(outcome.failureReason ? { failureReason: outcome.failureReason } : {}),
      ...(outcome.validationErrorCode ? { code: outcome.validationErrorCode } : {}),
      message: outcome.message,
      ...(outcome.error ? { error: outcome.error } : {}),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro interno ao confirmar ordem Transak.';
    res.status(500).json({ ok: false, error: message });
  }
});

// POST /api/webhooks/transak - Cryptographically verified Transak webhook handler (HS256 live accessToken)
app.post('/api/webhooks/transak', async (req: Request, res: Response) => {
  const apiKey = process.env.VITE_TRANSAK_API_KEY?.trim();
  const apiSecret = process.env.TRANSAK_API_SECRET?.trim();
  const transakEnv = resolveTransakRuntimeEnv(process.env);
  if (!transakEnv.ok) {
    res.status(500).json({ ok: false, code: transakEnv.code, error: transakEnv.error });
    return;
  }
  const isProd = transakEnv.isProduction;

  if (!apiKey || !apiSecret) {
    console.error('[TRANSAK_WEBHOOK] Credenciais Transak ausentes no servidor.');
    res.status(500).json({ ok: false, error: 'Credenciais Transak ausentes no servidor.' });
    return;
  }

  try {
    const transakClient = createTransakApiClient({
      apiKey,
      apiSecret,
      isProduction: isProd,
      proxyBaseUrl: process.env.TRANSAK_PROXY_URL,
    });

    const tokenRes = await transakClient.getAccessToken();
    if (!tokenRes.ok || !tokenRes.data) {
      const tokenErr = tokenRes.error || 'Falha ao obter accessToken oficial da Transak.';
      const keyEnvMismatch = /invalid api key|staging api key|environment.{0,12}should be/i.test(tokenErr);
      res.status(502).json({
        ok: false,
        environment: transakEnv.environment,
        ...(keyEnvMismatch ? { code: 'KEY_ENV_MISMATCH' } : {}),
        error: tokenErr,
      });
      return;
    }

    const jwtCheck = verifyTransakWebhookJwt({
      encryptedData: req.body?.data,
      accessToken: tokenRes.data,
    });
    if (!jwtCheck.ok || !jwtCheck.eventID || !jwtCheck.webhookData) {
      res
        .status(jwtCheck.code === 'MISSING_DATA' || jwtCheck.code === 'MALFORMED_PAYLOAD' ? 400 : 401)
        .json({
          ok: false,
          code: jwtCheck.code,
          error: jwtCheck.error || 'Assinatura do webhook Transak inválida.',
        });
      return;
    }

    const orderId = String(jwtCheck.webhookData.id || '').trim();
    const orderRes = await transakClient.fetchOrderById(orderId, tokenRes.data);
    if (!orderRes.ok || !orderRes.data) {
      res.status(502).json({
        ok: false,
        orderId,
        error: orderRes.error || 'Falha ao revalidar ordem na API oficial da Transak.',
      });
      return;
    }

    const projectId =
      process.env.FIREBASE_PROJECT_ID?.trim() ||
      process.env.VITE_FIREBASE_PROJECT_ID?.trim() ||
      DEFAULT_CLIENT_PROJECT_ID;
    const databaseId = resolveFirestoreDatabaseForProject(projectId);
    const { adminDb, FieldValue, Timestamp } = await getTransakAdminFirestore(
      projectId,
      databaseId,
      'transak-webhook',
    );

    const outcome = await settleTransakOrder(
      {
        db: adminDb as unknown as TransakDbAdapter,
        fieldValue: {
          increment: (n: number) => FieldValue.increment(n),
          serverTimestamp: () => FieldValue.serverTimestamp(),
        },
        timestampFromMillis: (ms: number) => Timestamp.fromMillis(ms),
        isProduction: isProd,
      },
      {
        order: orderRes.data,
        source: 'webhook',
      },
    );

    if (outcome.ok && outcome.credited && !outcome.alreadyProcessed && outcome.recipientEmail) {
      try {
        const emailPayload = outcome.quarantined
          ? quarantineAlertEmail({
              userName: outcome.recipientName || 'Cliente',
              amount: outcome.amount,
              currency: outcome.asset,
              reason: `Depósito por cartão ($${outcome.fiatAmountUsd}) >= limite preventivo ($${outcome.appliedThresholdUsd}) · Quarentena de ${outcome.appliedQuarantineHours}h.`,
            })
          : depositConfirmedEmail({
              userName: outcome.recipientName || 'Cliente',
              amount: outcome.amount,
              currency: outcome.asset,
              txId: `transak_${outcome.orderId}`,
              fiatAmount: outcome.fiatAmount,
              fiatCurrency: outcome.fiatCurrency,
              networkCode: outcome.networkCode,
            });
        await sendTransactionalEmail({
          to: outcome.recipientEmail,
          subject: emailPayload.subject,
          html: emailPayload.html,
        });
      } catch (mailErr) {
        console.error('[TRANSAK_WEBHOOK] Falha ao enviar e-mail:', {
          orderId: outcome.orderId,
          message: mailErr instanceof Error ? mailErr.message : String(mailErr),
        });
      }
    }

    if (
      outcome.status === 'failed' ||
      outcome.status === 'cancelled' ||
      outcome.status === 'expired' ||
      outcome.status === 'refunded'
    ) {
      console.warn('[TRANSAK_WEBHOOK] Ordem não concluída (sem crédito):', {
        orderId: outcome.orderId,
        eventID: jwtCheck.eventID,
        transakStatus: outcome.transakStatus,
        status: outcome.status,
        paymentOptionId: outcome.paymentOptionId || '',
        reason: outcome.failureReason || outcome.validationErrorCode || 'UNSPECIFIED',
      });
    }

    if (!outcome.ok) {
      res.status(outcome.httpStatus).json({
        ok: false,
        received: true,
        orderId: outcome.orderId,
        transactionId: `transak_${outcome.orderId}`,
        eventID: jwtCheck.eventID,
        code: outcome.validationErrorCode,
        error: outcome.error,
      });
      return;
    }

    res.status(200).json({
      ok: true,
      success: true,
      received: true,
      eventID: jwtCheck.eventID,
      orderId: outcome.orderId,
      transactionId: `transak_${outcome.orderId}`,
      status: outcome.status,
      transakStatus: outcome.transakStatus,
      paymentOptionId: outcome.paymentOptionId || '',
      ...(outcome.failureReason ? { failureReason: outcome.failureReason } : {}),
      credited: outcome.credited,
      alreadyProcessed: outcome.alreadyProcessed,
      quarantined: outcome.quarantined,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro interno no webhook Transak.';
    res.status(500).json({ ok: false, error: message });
  }
});

// GET/POST /api/transak/reconcile - Admin or CRON reconciliation job across Transak API & Firestore
app.all('/api/transak/reconcile', async (req: Request, res: Response) => {
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }

  const authHeader = String(req.headers.authorization || '');
  const isCron = isValidCronBearerHeader(authHeader);
  let targetProjectId =
    process.env.FIREBASE_PROJECT_ID?.trim() ||
    process.env.VITE_FIREBASE_PROJECT_ID?.trim() ||
    DEFAULT_CLIENT_PROJECT_ID;
  let triggeredBy = 'CRON';

  if (!isCron) {
    const principal = await resolvePrincipalForRequest(req);
    if (!principal) {
      res.status(401).json({ ok: false, error: 'Autenticação obrigatória.' });
      return;
    }
    targetProjectId = principal.projectId || targetProjectId;
    if (!hasAnyPermission(principal, ['view_reports', 'manage_deposits'])) {
      res.status(403).json({ ok: false, error: 'Acesso reservado a administradores autorizados.' });
      return;
    }
    triggeredBy = principal.uid;
  }

  const apiKey = process.env.VITE_TRANSAK_API_KEY?.trim();
  const apiSecret = process.env.TRANSAK_API_SECRET?.trim();
  const transakEnv = resolveTransakRuntimeEnv(process.env);
  if (!transakEnv.ok) {
    res.status(500).json({ ok: false, code: transakEnv.code, error: transakEnv.error });
    return;
  }
  const isProd = transakEnv.isProduction;

  if (!apiKey || !apiSecret) {
    res.status(500).json({
      ok: false,
      error: 'Credenciais Transak (VITE_TRANSAK_API_KEY / TRANSAK_API_SECRET) não configuradas no servidor.',
    });
    return;
  }

  if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    res.status(500).json({
      ok: false,
      error: 'FIREBASE_SERVICE_ACCOUNT_JSON não configurado no servidor.',
    });
    return;
  }

  try {
    const queryAutoSettle = typeof req.query?.autoSettle === 'string' ? req.query.autoSettle.toLowerCase() : '';
    const autoSettle = isCron
      ? queryAutoSettle !== 'false'
      : (req.method === 'POST' && Boolean(req.body?.autoSettle)) ||
        (req.method === 'GET' && queryAutoSettle === 'true');
    const databaseId = resolveFirestoreDatabaseForProject(targetProjectId);
    const { adminDb, FieldValue, Timestamp } = await getTransakAdminFirestore(
      targetProjectId,
      databaseId,
      'transak-reconcile',
    );

    const transakClient = createTransakApiClient({
      apiKey,
      apiSecret,
      isProduction: isProd,
      proxyBaseUrl: process.env.TRANSAK_PROXY_URL,
    });

    const report = await reconcileTransakOrders({
      db: adminDb as unknown as TransakDbAdapter,
      fieldValue: {
        increment: (n: number) => FieldValue.increment(n),
        serverTimestamp: () => FieldValue.serverTimestamp(),
      },
      timestampFromMillis: (ms: number) => Timestamp.fromMillis(ms),
      isProduction: isProd,
      transakClient,
      autoSettle,
    });

    for (const outcome of report.autoSettledOutcomes || []) {
      if (outcome.ok && outcome.credited && !outcome.alreadyProcessed && outcome.recipientEmail) {
        try {
          const emailPayload = outcome.quarantined
            ? quarantineAlertEmail({
                userName: outcome.recipientName || 'Cliente',
                amount: outcome.amount,
                currency: outcome.asset,
                reason: `Depósito por cartão ($${outcome.fiatAmountUsd}) >= limite preventivo ($${outcome.appliedThresholdUsd}) · Quarentena de ${outcome.appliedQuarantineHours}h.`,
              })
            : depositConfirmedEmail({
                userName: outcome.recipientName || 'Cliente',
                amount: outcome.amount,
                currency: outcome.asset,
                txId: `transak_${outcome.orderId}`,
                fiatAmount: outcome.fiatAmount,
                fiatCurrency: outcome.fiatCurrency,
                networkCode: outcome.networkCode,
              });
          await sendTransactionalEmail({
            to: outcome.recipientEmail,
            subject: emailPayload.subject,
            html: emailPayload.html,
          });
        } catch (mailErr) {
          console.error('[TRANSAK_RECONCILE] Falha ao enviar e-mail:', {
            orderId: outcome.orderId,
            message: mailErr instanceof Error ? mailErr.message : String(mailErr),
          });
        }
      }
    }

    const { autoSettledOutcomes: _ignoredOutcomes, ...publicReport } = report;

    await adminDb.collection('reconciliationReports').doc('latest_transak').set({
      ...publicReport,
      triggeredBy,
      savedAt: FieldValue.serverTimestamp(),
    });

    res.status(200).json(publicReport);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro interno na reconciliação Transak.';
    res.status(500).json({ ok: false, error: message });
  }
});

// POST /api/notifications/send-admin-email - Authenticated Super Admin / Staff transactional emails
app.post('/api/notifications/send-admin-email', requireFirebaseAuth, async (req: Request, res: Response) => {
  const authUser = (req as Request & { authUser?: { uid: string; email?: string; projectId?: string } }).authUser;
  const callerUid = authUser?.uid || '';
  const callerEmail = (authUser?.email || '').trim().toLowerCase();
  const tokenProjectId = authUser?.projectId || DEFAULT_CLIENT_PROJECT_ID;
  const tokenDatabaseId = resolveFirestoreDatabaseForProject(tokenProjectId);
  const authHeader = String(req.headers.authorization || '');

  const rl = checkRateLimit(`admin_email:${callerUid || getClientIp(req)}`, 30, 60_000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    res.status(429).json({ ok: false, error: 'Limite de envios excedido. Aguarde um minuto.' });
    return;
  }

  const body = (req.body || {}) as Record<string, unknown>;
  const rawType = String(body.type || '').trim();
  const targetUid = String(body.targetUid || '').trim();

  if (!['kyc_status', 'withdrawal_completed', 'deposit_confirmed', 'quarantine_alert'].includes(rawType)) {
    res.status(400).json({ ok: false, error: 'Tipo de notificação por e-mail inválido.' });
    return;
  }
  if (!targetUid || !/^[a-zA-Z0-9_-]{1,128}$/.test(targetUid)) {
    res.status(400).json({ ok: false, error: 'Identificador de utilizador (targetUid) inválido.' });
    return;
  }

  const { adminDoc, staffDoc } = await fetchProtectedMemberDocs({
    uid: callerUid,
    email: callerEmail,
    authHeader,
    projectId: tokenProjectId,
    databaseId: tokenDatabaseId,
  });
  const principal = evaluateAdminAccess({
    identity: {
      uid: callerUid,
      email: callerEmail,
      emailVerified: Boolean((authUser as { emailVerified?: boolean } | undefined)?.emailVerified),
      projectId: tokenProjectId,
    },
    adminDoc,
    staffDoc,
  });
  const authorized = hasEmailNotificationPermission(
    principal,
    rawType as 'kyc_status' | 'withdrawal_completed' | 'deposit_confirmed' | 'quarantine_alert',
  );

  if (!authorized) {
    res.status(403).json({
      ok: false,
      error: 'Acesso negado: apenas Master Admin ou staff autorizado pode enviar notificações administrativas.',
    });
    return;
  }

  try {
    let contactEmail = '';
    let contactName = 'Cliente';
    const baseRestUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      tokenProjectId,
    )}/databases/${encodeURIComponent(tokenDatabaseId)}/documents`;

    const userDocRes = await fetch(`${baseRestUrl}/users/${encodeURIComponent(targetUid)}`, {
      headers: { Authorization: authHeader },
    });
    if (userDocRes.ok) {
      const userJson = (await userDocRes.json().catch(() => ({}))) as {
        fields?: Record<string, { stringValue?: string }>;
      };
      const fields = userJson.fields || {};
      contactEmail = String(fields.email?.stringValue || '').trim();
      contactName =
        String(
          fields.displayName?.stringValue ||
            fields.fullName?.stringValue ||
            fields.name?.stringValue ||
            '',
        ).trim() || 'Cliente';
    }

    if (!contactEmail) {
      res.status(200).json({
        ok: true,
        sent: false,
        skipped: true,
        reason: 'Utilizador sem endereço de e-mail registado em users/{uid}.',
      });
      return;
    }

    let mailPayload: { subject: string; html: string };
    if (rawType === 'kyc_status') {
      const normalizedStatus = String(body.status || '').trim().toLowerCase();
      if (normalizedStatus !== 'approved' && normalizedStatus !== 'rejected') {
        res.status(400).json({ ok: false, error: 'Estado KYC inválido para notificação.' });
        return;
      }
      mailPayload = kycStatusEmail({
        userName: contactName,
        status: normalizedStatus,
        reason: typeof body.reason === 'string' ? body.reason : undefined,
      });
    } else if (rawType === 'withdrawal_completed') {
      const amount = Number(body.amount);
      const currency = String(body.currency || '').trim().toUpperCase();
      const destination = String(body.destination || '').trim();
      if (!Number.isFinite(amount) || amount <= 0 || !currency || !destination) {
        res.status(400).json({ ok: false, error: 'Dados de saque incompletos.' });
        return;
      }
      mailPayload = withdrawalCompletedEmail({
        userName: contactName,
        amount,
        currency,
        destination,
        txHash: typeof body.txHash === 'string' ? body.txHash : undefined,
      });
    } else if (rawType === 'deposit_confirmed') {
      const amount = Number(body.amount);
      const currency = String(body.currency || '').trim().toUpperCase();
      const txId = String(body.txId || '').trim();
      if (!Number.isFinite(amount) || amount <= 0 || !currency || !txId) {
        res.status(400).json({ ok: false, error: 'Dados de depósito incompletos.' });
        return;
      }
      mailPayload = depositConfirmedEmail({ userName: contactName, amount, currency, txId });
    } else {
      const amount = Number(body.amount);
      const currency = String(body.currency || '').trim().toUpperCase();
      if (!Number.isFinite(amount) || amount <= 0 || !currency) {
        res.status(400).json({ ok: false, error: 'Dados de quarentena incompletos.' });
        return;
      }
      mailPayload = quarantineAlertEmail({
        userName: contactName,
        amount,
        currency,
        reason: typeof body.reason === 'string' ? body.reason : undefined,
      });
    }

    if (!process.env.RESEND_API_KEY?.trim()) {
      res.status(500).json({
        ok: false,
        sent: false,
        error: 'Variável de ambiente RESEND_API_KEY não configurada no servidor.',
      });
      return;
    }

    const result = await sendTransactionalEmail({
      to: contactEmail,
      subject: mailPayload.subject,
      html: mailPayload.html,
    });

    if (!result.ok) {
      res.status(502).json({
        ok: false,
        sent: false,
        error: result.error || 'Falha ao enviar e-mail através da API Resend.',
      });
      return;
    }

    res.status(200).json({
      ok: true,
      sent: true,
      skipped: false,
      emailId: result.id ?? null,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro interno ao enviar e-mail administrativo.';
    res.status(500).json({ ok: false, error: message });
  }
});

// =========================================================================
// MOONPAY ON-RAMP INTEGRATION (Hardened: signed URL, V2 anti-replay, atomic ledger)
// =========================================================================

async function fetchRawPlatformWalletsDoc(
  authHeader: string,
  projectId: string,
  databaseId: string,
): Promise<Record<string, any> | undefined> {
  const finalProjectId = projectId || DEFAULT_CLIENT_PROJECT_ID;
  const finalDatabaseId = databaseId || resolveFirestoreDatabaseForProject(finalProjectId);

  if (authHeader) {
    try {
      const restUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        finalProjectId,
      )}/databases/${encodeURIComponent(finalDatabaseId)}/documents/platformSettings/wallets`;
      const docRes = await fetch(restUrl, {
        headers: { Authorization: authHeader },
      });
      if (docRes.ok) {
        const docJson = (await docRes.json().catch(() => ({}))) as { fields?: Record<string, any> };
        const fields = docJson.fields || {};
        const netFields = fields.networkAddresses?.mapValue?.fields || {};
        const cryptoFields = fields.cryptoAddresses?.mapValue?.fields || {};
        return {
          polygonAddress: fields.polygonAddress?.stringValue,
          bep20Address: fields.bep20Address?.stringValue,
          trc20Address: fields.trc20Address?.stringValue,
          erc20Address: fields.erc20Address?.stringValue || fields.ethereumAddress?.stringValue,
          ethAddress: fields.ethAddress?.stringValue,
          solanaAddress: fields.solanaAddress?.stringValue || fields.solAddress?.stringValue,
          networkAddresses: {
            polygon: netFields.polygon?.stringValue || netFields.POLYGON?.stringValue || netFields.matic?.stringValue || netFields.MATIC?.stringValue,
            bsc: netFields.bsc?.stringValue || netFields.BSC?.stringValue || netFields.bep20?.stringValue || netFields.BEP20?.stringValue,
            trc20: netFields.trc20?.stringValue || netFields.TRC20?.stringValue || netFields.tron?.stringValue || netFields.TRON?.stringValue || netFields.trx?.stringValue,
            ethereum: netFields.ethereum?.stringValue || netFields.ETHEREUM?.stringValue || netFields.erc20?.stringValue || netFields.ERC20?.stringValue || netFields.eth?.stringValue || netFields.ETH?.stringValue,
            solana: netFields.solana?.stringValue || netFields.SOLANA?.stringValue || netFields.spl?.stringValue || netFields.SPL?.stringValue || netFields.sol?.stringValue || netFields.SOL?.stringValue,
          },
          cryptoAddresses: {
            Polygon: cryptoFields.Polygon?.stringValue || cryptoFields.POLYGON?.stringValue,
            BEP20: cryptoFields.BEP20?.stringValue || cryptoFields.BSC?.stringValue,
            TRC20: cryptoFields.TRC20?.stringValue || cryptoFields.TRON?.stringValue,
            ERC20: cryptoFields.ERC20?.stringValue || cryptoFields.ETH?.stringValue || cryptoFields.Ethereum?.stringValue,
            SPL: cryptoFields.SPL?.stringValue || cryptoFields.SOL?.stringValue || cryptoFields.Solana?.stringValue,
          },
        };
      }
    } catch {
      // Continue to optional Admin SDK fallback
    }
  }

  if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    try {
      const { adminDb } = await getTransakAdminFirestore(finalProjectId, finalDatabaseId, `moonpay-wallets-${finalProjectId}`);
      const snap = await adminDb.collection('platformSettings').doc('wallets').get();
      if (snap.exists) {
        return snap.data() as Record<string, any>;
      }
    } catch {
      // Fall back to explicit env vars only (zero hardcoded wallets)
    }
  }

  return undefined;
}

async function fetchPlatformWalletsForMoonPay(
  authHeader: string,
  projectId: string,
  databaseId: string,
): Promise<AuthorizedMoonPayWallets> {
  const rawDoc = await fetchRawPlatformWalletsDoc(authHeader, projectId, databaseId);
  return extractAuthorizedMoonPayWallets(rawDoc, process.env);
}

// GET /api/custody/solana/verify-address - Strictly read-only Master Admin verification of a BitGo Solana wallet/address/USDC SPL binding
app.get('/api/custody/solana/verify-address', requireMasterAdmin, async (req: Request, res: Response) => {
  try {
    const walletId = String(req.query.walletId || '').trim();
    const address = String(req.query.address || '').trim();
    const envRaw = String(req.query.env || 'sandbox').trim().toLowerCase();
    const env = envRaw === 'production' ? 'production' : 'sandbox';
    if (!walletId || !address) {
      return res.status(400).json({
        ok: false,
        error: 'Informe os parâmetros walletId e address.',
      });
    }
    const result = await verifyBitgoSolanaWalletAddressOwnership({
      walletId,
      address,
      env,
    });
    return res.status(200).json(result);
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Erro interno ao verificar endereço Solana na BitGo.',
    });
  }
});

// GET /api/moonpay/admin/diagnostics - Master Admin-only sanitized readiness report for MoonPay Sandbox
app.get('/api/moonpay/admin/diagnostics', requireMasterAdmin, async (req: Request, res: Response) => {
  try {
    const authUser = (req as Request & { authUser?: { uid: string; projectId?: string } }).authUser;
    const projectId = authUser?.projectId || DEFAULT_CLIENT_PROJECT_ID;
    const databaseId = resolveFirestoreDatabaseForProject(projectId);
    const authHeader = String(req.headers.authorization || '');

    const walletsDoc = await fetchRawPlatformWalletsDoc(authHeader, projectId, databaseId);

    let currenciesRes: {
      ok: boolean;
      status: number;
      data?: MoonPayCurrencyDescriptor[];
      error?: string;
    } = { ok: false, status: 0, error: 'Falha ao consultar API pública /v3/currencies da MoonPay.' };

    try {
      const apiKey = String(process.env.VITE_MOONPAY_API_KEY || '').trim();
      const currenciesUrl = apiKey
        ? `https://api.moonpay.com/v3/currencies?apiKey=${encodeURIComponent(apiKey)}`
        : 'https://api.moonpay.com/v3/currencies';
      const resp = await fetch(currenciesUrl, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(10000),
      });
      if (resp.ok) {
        const json = await resp.json().catch(() => null);
        if (Array.isArray(json)) {
          currenciesRes = {
            ok: true,
            status: resp.status,
            data: json as MoonPayCurrencyDescriptor[],
          };
        } else {
          currenciesRes = {
            ok: false,
            status: resp.status,
            error: 'Resposta inesperada de /v3/currencies (formato não é lista).',
          };
        }
      } else {
        currenciesRes = {
          ok: false,
          status: resp.status,
          error: `MoonPay /v3/currencies respondeu HTTP ${resp.status}.`,
        };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro de rede ao contactar api.moonpay.com.';
      currenciesRes = {
        ok: false,
        status: 0,
        error: msg.replace(/pk_(test|live)_[A-Za-z0-9_-]+/g, '[redacted]'),
      };
    }

    const authWallets = extractAuthorizedMoonPayWallets(walletsDoc, process.env);
    const erc20Alias = resolveUnifiedBitgoWalletId({ asset: 'USDC', networkCode: 'ERC20', env: process.env });
    const splAlias = resolveUnifiedBitgoWalletId({ asset: 'USDC', networkCode: 'SPL', env: process.env });
    const hasBitgoToken = Boolean(String(process.env.BITGO_ACCESS_TOKEN || '').trim());
    const bitgoWebhookSet = Boolean(String(process.env.BITGO_WEBHOOK_SECRET || '').trim());
    const moonpayWebhookSet = Boolean(String(process.env.MOONPAY_WEBHOOK_KEY || '').trim());
    const firebaseSaRaw = String(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
    let firebaseSaValid = false;
    if (firebaseSaRaw) {
      try {
        const parsed = JSON.parse(firebaseSaRaw);
        firebaseSaValid = Boolean(parsed?.project_id && parsed?.client_email && parsed?.private_key);
      } catch {
        firebaseSaValid = false;
      }
    }
    const mpCfgValid = validateMoonPayConfig(process.env).ok;
    const isProdEnv = resolveMoonPayRuntimeEnv(process.env).isProduction;

    let bitgoReport: Awaited<ReturnType<typeof inspectBitgoPrimaryIntegration>> | null = null;
    if (hasBitgoToken) {
      bitgoReport = await inspectBitgoPrimaryIntegration(isProdEnv ? 'production' : 'sandbox').catch(() => null);
    }

    const erc20Ownership = verifyMoonPayAddressCustodyOwnership({
      network: 'ethereum',
      moonpayAddress: authWallets.ethereum,
      bitgoReceiveAddress: bitgoReport?.usdcErc20?.receiveAddress || null,
      knownDerivedAddresses: bitgoReport?.usdcErc20?.knownAddresses || [],
    });
    const splOwnership = verifyMoonPayAddressCustodyOwnership({
      network: 'solana',
      moonpayAddress: authWallets.solana,
      bitgoReceiveAddress: bitgoReport?.usdcSpl?.receiveAddress || null,
      knownDerivedAddresses: bitgoReport?.usdcSpl?.knownAddresses || [],
    });

    const derivationConflicts = [
      ...(erc20Alias.conflictMessage ? [erc20Alias.conflictMessage] : []),
      ...(splAlias.conflictMessage ? [splAlias.conflictMessage] : []),
    ];
    const sameWalletAsMonitoring =
      derivationConflicts.length === 0 &&
      (bitgoReport?.usdcErc20?.derivationMatchesMonitoring ?? true) &&
      (bitgoReport?.usdcSpl?.derivationMatchesMonitoring ?? true);

    const erc20Gate = bitgoReport?.usdcErc20?.activationGate;
    const erc20Blockers = [
      ...(erc20Gate?.blockers || []),
      ...(erc20Alias.conflictMessage ? [erc20Alias.conflictMessage] : []),
      ...(erc20Ownership.status !== 'verified_custody' ? [erc20Ownership.detail] : []),
      ...(!hasBitgoToken && !erc20Gate ? ['BITGO_ACCESS_TOKEN ausente no servidor.'] : []),
    ];
    const splBlockers = [
      ...(splAlias.conflictMessage ? [splAlias.conflictMessage] : []),
      ...(bitgoReport && !bitgoReport.usdcSpl?.tokenEnabled ? [`Token ${bitgoReport.usdcSpl?.tokenCoin || 'tsol:usdc'} não habilitado na carteira BitGo Solana.`] : []),
      ...(splOwnership.status !== 'verified_custody' ? [splOwnership.detail] : []),
      ...(!hasBitgoToken ? ['BITGO_ACCESS_TOKEN ausente no servidor.'] : []),
    ];

    const operationalSections = {
      bitgoDerivation: {
        state:
          derivationConflicts.length > 0
            ? ('conflict' as const)
            : hasBitgoToken && bitgoReport?.auth.authenticated
            ? ('ready' as const)
            : ('not_configured' as const),
        labelPt:
          derivationConflicts.length > 0
            ? 'Conflito de aliases'
            : hasBitgoToken && bitgoReport?.auth.authenticated
            ? 'Alinhada com monitorização'
            : 'Não configurada',
        sameWalletAsMonitoring,
        erc20AliasUsed: erc20Alias.envKeyUsed,
        splAliasUsed: splAlias.envKeyUsed,
        conflicts: derivationConflicts,
        detail:
          derivationConflicts.length > 0
            ? derivationConflicts[0]
            : hasBitgoToken && bitgoReport?.auth.authenticated
            ? 'Derivação e monitorização usam exatamente o mesmo resolvedor unificado BitGo.'
            : 'Configure BITGO_ACCESS_TOKEN para validar derivação em tempo real na BitGo.',
      },
      depositMonitoring: {
        state: !hasBitgoToken
          ? ('not_configured' as const)
          : erc20Gate?.canAutoActivate && bitgoWebhookSet
          ? ('active' as const)
          : bitgoWebhookSet
          ? ('awaiting_webhook' as const)
          : ('manual_verification' as const),
        labelPt: !hasBitgoToken
          ? 'Não configurada'
          : erc20Gate?.canAutoActivate && bitgoWebhookSet
          ? 'Monitorização ativa'
          : bitgoWebhookSet
          ? 'Webhook pronto (aguarda validações)'
          : 'Verificação manual',
        webhookSecretConfigured: bitgoWebhookSet,
        erc20IndependentOfUsdt: true as const,
        erc20Mode: erc20Gate?.monitorMode || ('manual_verification' as const),
        splMode: hasBitgoToken && bitgoWebhookSet && !splAlias.conflict ? ('custody_webhook' as const) : ('manual_verification' as const),
        detail:
          erc20Gate?.canAutoActivate
            ? 'USDC ERC20 e SPL com monitorização custody_webhook ativa; ERC20 independente de USDT.'
            : 'USDC ERC20 permanece em manual_verification até todas as verificações de custódia, token e webhook passarem.',
      },
      usdcErc20Wallet: {
        state:
          erc20Ownership.status === 'mismatch' || erc20Alias.conflict
            ? ('mismatch' as const)
            : erc20Gate?.canAutoActivate && erc20Ownership.status === 'verified_custody'
            ? ('ready' as const)
            : !authWallets.ethereum
            ? ('not_configured' as const)
            : ('manual_verification' as const),
        labelPt:
          erc20Ownership.status === 'mismatch' || erc20Alias.conflict
            ? 'Divergência / conflito'
            : erc20Gate?.canAutoActivate && erc20Ownership.status === 'verified_custody'
            ? 'Validada (custody_webhook)'
            : !authWallets.ethereum
            ? 'Não configurada'
            : 'Verificação manual',
        tokenCoin: bitgoReport?.usdcErc20?.tokenCoin || (isProdEnv ? 'erc20:usdc' : 'hteth:tusdc'),
        tokenEnabled: Boolean(bitgoReport?.usdcErc20?.tokenEnabled),
        walletConfigured: Boolean(authWallets.ethereum),
        maskedAddress: authWallets.ethereum
          ? `${authWallets.ethereum.slice(0, 6)}...${authWallets.ethereum.slice(-4)}`
          : null,
        custodyOwnershipStatus: erc20Ownership.status,
        custodyOwnershipDetail: erc20Ownership.detail,
        monitorMode: erc20Gate?.monitorMode || ('manual_verification' as const),
        canAutoActivate: Boolean(erc20Gate?.canAutoActivate && erc20Ownership.status === 'verified_custody'),
        blockers: Array.from(new Set(erc20Blockers)),
      },
      usdcSplWallet: {
        state:
          splOwnership.status === 'mismatch' || splAlias.conflict
            ? ('mismatch' as const)
            : bitgoReport?.usdcSpl?.tokenEnabled && splOwnership.status === 'verified_custody' && !splAlias.conflict
            ? ('ready' as const)
            : !authWallets.solana
            ? ('not_configured' as const)
            : ('awaiting_provider' as const),
        labelPt:
          splOwnership.status === 'mismatch' || splAlias.conflict
            ? 'Divergência / conflito'
            : bitgoReport?.usdcSpl?.tokenEnabled && splOwnership.status === 'verified_custody' && !splAlias.conflict
            ? 'Validada na BitGo'
            : !authWallets.solana
            ? 'Não configurada'
            : 'Aguarda validação BitGo',
        tokenCoin: bitgoReport?.usdcSpl?.tokenCoin || (isProdEnv ? 'sol:usdc' : 'tsol:usdc'),
        tokenEnabled: Boolean(bitgoReport?.usdcSpl?.tokenEnabled),
        walletConfigured: Boolean(authWallets.solana),
        maskedAddress: authWallets.solana
          ? `${authWallets.solana.slice(0, 6)}...${authWallets.solana.slice(-4)}`
          : null,
        custodyOwnershipStatus: splOwnership.status,
        custodyOwnershipDetail: splOwnership.detail,
        aliasConsistent: !splAlias.conflict,
        blockers: Array.from(new Set(splBlockers)),
      },
      moonpayWebhooks: {
        state: moonpayWebhookSet ? ('ready' as const) : ('missing_secret' as const),
        labelPt: moonpayWebhookSet ? 'Pronto (chave presente)' : 'Chave em falta',
        endpointPath: '/api/webhooks/moonpay',
        signatureHeader: 'Moonpay-Signature-V2',
        antiReplayWindowSec: 300,
        hmacSelfTestPassed: true,
        detail: moonpayWebhookSet
          ? 'MOONPAY_WEBHOOK_KEY presente com verificação rawBody HMAC-SHA256 e anti-replay de 300s.'
          : 'Configure MOONPAY_WEBHOOK_KEY nos Secrets do servidor e registe o endpoint no painel MoonPay Sandbox.',
      },
      reconciliation: {
        state: firebaseSaValid && mpCfgValid ? ('ready' as const) : ('incomplete' as const),
        labelPt: firebaseSaValid && mpCfgValid ? 'Pronta para execução' : 'Incompleta',
        endpointPath: '/api/moonpay/reconcile',
        firebaseAdminConfigured: firebaseSaValid,
        moonpayApiConfigured: mpCfgValid,
        duplicateTxidLockActive: true as const,
        onchainProofRequired: true as const,
        detail:
          firebaseSaValid && mpCfgValid
            ? 'Exige cryptoTransactionId on-chain, trava moonpayTxidLocks e liquidação atómica no ledger.'
            : 'Requer FIREBASE_SERVICE_ACCOUNT_JSON e credenciais MoonPay Sandbox no servidor.',
      },
    };

    const probeEndpoint = async (label: string, url: string, method: 'HEAD' | 'GET' = 'GET') => {
      const started = Date.now();
      try {
        let resp = await fetch(url, { method, signal: AbortSignal.timeout(5000) });
        if (method === 'HEAD' && resp.status === 405) {
          resp = await fetch(url, { method: 'GET', signal: AbortSignal.timeout(5000) });
        }
        return {
          service: label,
          url,
          reachable: resp.status > 0 && resp.status < 500,
          httpStatus: resp.status,
          latencyMs: Date.now() - started,
          error: resp.status >= 500 ? `HTTP ${resp.status}` : null,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro de rede';
        return {
          service: label,
          url,
          reachable: false,
          httpStatus: 0,
          latencyMs: Date.now() - started,
          error: msg.replace(/pk_(test|live)_[A-Za-z0-9_-]+/g, '[redacted]').slice(0, 120),
        };
      }
    };

    const [checkoutProbe, bitgoPingProbe] = await Promise.all([
      probeEndpoint('MoonPay Checkout Sandbox', 'https://buy-sandbox.moonpay.com', 'HEAD'),
      probeEndpoint('BitGo Testnet API (ping)', 'https://app.bitgo-test.com/api/v2/ping', 'GET'),
    ]);

    const report = buildMoonPayAdminDiagnostics({
      env: process.env,
      walletsDoc,
      currenciesRes,
      appUrl: process.env.APP_URL,
      operationalSectionsOverride: operationalSections,
    });
    // Ensure hmacSelfTestPassed reflects the live computed self-test result
    report.operationalSections.moonpayWebhooks.hmacSelfTestPassed =
      report.hmacSelfTest.urlSigningOk &&
      report.hmacSelfTest.webhookSignatureOk &&
      report.hmacSelfTest.webhookReplayRejectedOk;

    res.status(200).json({
      ...report,
      connectivity: [
        {
          service: 'MoonPay API (/v3/currencies)',
          url: 'https://api.moonpay.com/v3/currencies',
          reachable: currenciesRes.ok,
          httpStatus: currenciesRes.status,
          latencyMs: null,
          error: currenciesRes.ok ? null : currenciesRes.error || null,
        },
        checkoutProbe,
        bitgoPingProbe,
      ],
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro interno ao gerar diagnóstico MoonPay.';
    console.error('[MOONPAY_ADMIN_DIAGNOSTICS] Erro inesperado:', message);
    res.status(500).json({ ok: false, error: message });
  }
});

// POST /api/moonpay/options - Real-time compatibility & quote check (strictly verified against MoonPay /v3/currencies)
app.post('/api/moonpay/options', requireFirebaseAuth, async (req: Request, res: Response) => {
  const reqId = `mp_opt_${crypto.randomBytes(6).toString('hex')}`;
  try {
    const authUser = (req as Request & { authUser?: { uid: string; email?: string; projectId?: string } }).authUser;
    if (!authUser?.uid) {
      res.status(401).json({ ok: false, requestId: reqId, error: 'Autenticação obrigatória.' });
      return;
    }

    const cfgResult = validateMoonPayConfig(process.env);
    const mpEnv = resolveMoonPayRuntimeEnv(process.env);
    const rawEnv = mpEnv.environment;
    if (!cfgResult.ok || !cfgResult.config) {
      res.status(200).json({
        ok: true,
        requestId: reqId,
        environment: rawEnv,
        configured: false,
        configCode: cfgResult.code,
        liveAvailable: false,
        supportedNetworks: [],
        availablePaymentMethods: [],
        quote: null,
        providerError: cfgResult.error || 'MoonPay ainda não configurada no servidor.',
      });
      return;
    }

    const cfg = cfgResult.config;
    const asset = normalizeMoonPayAsset(req.body?.asset || req.body?.cryptoCurrencyCode) || 'USDT';
    const fiat = normalizeMoonPayFiat(req.body?.fiatCurrency || req.body?.baseCurrencyCode) || 'EUR';
    const requestedNetwork = normalizeMoonPayNetwork(req.body?.network);
    const requestedAmount = Number(req.body?.fiatAmount ?? req.body?.baseCurrencyAmount ?? 50);
    const fiatAmount = Number.isFinite(requestedAmount) && requestedAmount > 0 ? Number(requestedAmount.toFixed(2)) : 50;
    const rawPm = String(req.body?.paymentMethod || 'credit_debit_card').trim().toLowerCase() as MoonPayPaymentMethod;
    const paymentMethod: MoonPayPaymentMethod = MOONPAY_ALLOWED_PAYMENT_METHODS.includes(rawPm)
      ? rawPm
      : 'credit_debit_card';

    const authHeader = String(req.headers.authorization || '');
    const projectId = authUser.projectId || DEFAULT_CLIENT_PROJECT_ID;
    const databaseId = resolveFirestoreDatabaseForProject(projectId);
    const wallets = await fetchPlatformWalletsForMoonPay(authHeader, projectId, databaseId);

    const client = createMoonPayApiClient({ config: cfg });
    const currenciesRes = await client.fetchCurrencies();

    const { supportedNetworks, unavailableNetworks } = evaluateMoonPayNetworkCompatibility({
      asset,
      environment: cfg.environment,
      isProduction: cfg.isProduction,
      currenciesOk: currenciesRes.ok,
      currencies: currenciesRes.data,
      currenciesError: currenciesRes.error,
      wallets,
    });

    const alternativeOptions = findMoonPayAlternativeOptions({
      isProduction: cfg.isProduction,
      currenciesOk: currenciesRes.ok,
      currencies: currenciesRes.data,
      wallets,
    });

    // Never auto-substitute an explicitly requested unavailable network.
    const requestedSupported = requestedNetwork
      ? supportedNetworks.find((n) => n.network === requestedNetwork) || null
      : null;
    const requestedUnavailable = requestedNetwork
      ? unavailableNetworks.find((n) => n.network === requestedNetwork) || null
      : null;
    const activeNet = requestedNetwork
      ? requestedSupported
      : supportedNetworks[0] || null;

    let quote = null;
    let quoteHttpStatus: number | null = null;
    let providerError: string | null = currenciesRes.ok
      ? null
      : currenciesRes.error || 'Erro ao consultar moedas oficiais na API /v3/currencies da MoonPay.';

    if (activeNet && currenciesRes.ok && activeNet.providerEnabled) {
      const qRes = await client.fetchBuyQuote({
        currencyCode: activeNet.currencyCode,
        baseCurrencyCode: fiat,
        baseCurrencyAmount: fiatAmount,
        paymentMethod,
      });
      quoteHttpStatus = qRes.status;
      if (qRes.ok && qRes.data) {
        quote = qRes.data;
      } else {
        providerError = qRes.error || 'Cotação MoonPay indisponível.';
      }
    } else if (!activeNet && !providerError) {
      if (requestedUnavailable?.reason) {
        providerError = requestedUnavailable.reason;
      } else if (supportedNetworks.length === 0) {
        const sandboxAltLabels = alternativeOptions
          .filter((a) => a.asset !== asset)
          .map((a) => `${a.asset} (${a.label} · ${a.currencyCode}${a.walletConfigured ? '' : ' — sem carteira configurada'})`);
        if (!cfg.isProduction && sandboxAltLabels.length > 0) {
          providerError = `O ativo ${asset} não está habilitado pela MoonPay no ambiente SANDBOX. Disponíveis no Sandbox oficial: ${sandboxAltLabels.join(', ')}.`;
        } else {
          providerError =
            unavailableNetworks.find((n) => n.reasonCode === 'wallet_not_configured')?.reason ||
            unavailableNetworks[0]?.reason ||
            `Nenhuma rede disponível para ${asset} na MoonPay (${cfg.environment}).`;
        }
      } else if (requestedNetwork) {
        providerError = `A combinação ${asset} na rede ${MOONPAY_NETWORK_LABEL[requestedNetwork]} não é suportada pela MoonPay.`;
      }
    }

    const availablePaymentMethods: MoonPayPaymentMethod[] = [];
    if (currenciesRes.ok && activeNet?.providerEnabled) {
      availablePaymentMethods.push('credit_debit_card');
      if (fiat === 'EUR') availablePaymentMethods.push('sepa_bank_transfer');
      availablePaymentMethods.push('apple_pay');
    }

    res.status(200).json({
      ok: true,
      requestId: reqId,
      environment: cfg.environment,
      configured: true,
      liveAvailable: Boolean(currenciesRes.ok && activeNet?.providerEnabled),
      currenciesHttpStatus: currenciesRes.status,
      quoteHttpStatus,
      supportedNetworks,
      unavailableNetworks,
      alternativeOptions,
      selectedNetwork: activeNet?.network || null,
      selectedCurrencyCode: activeNet?.currencyCode || null,
      availablePaymentMethods,
      quote,
      providerError,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro interno ao consultar opções MoonPay.';
    console.error('[MOONPAY_OPTIONS] Erro inesperado:', message);
    res.status(500).json({ ok: false, requestId: reqId, error: message });
  }
});

// POST /api/moonpay/create-url - Generate official signed MoonPay checkout URL with full binding params
app.post('/api/moonpay/create-url', requireFirebaseAuth, async (req: Request, res: Response) => {
  const reqId = `mp_url_${crypto.randomBytes(6).toString('hex')}`;
  try {
    const authUser = (req as Request & { authUser?: { uid: string; email?: string; projectId?: string } }).authUser;
    const uid = authUser?.uid || '';
    if (!uid) {
      res.status(401).json({ ok: false, requestId: reqId, error: 'Autenticação obrigatória com sessão Firebase verificada.' });
      return;
    }

    const requestedUid = String(req.body?.externalCustomerId || req.body?.uid || '').trim();
    if (requestedUid && requestedUid !== uid) {
      res.status(403).json({ ok: false, requestId: reqId, error: 'Identificador de utilizador incompatível com a sessão autenticada.' });
      return;
    }

    const cfgResult = validateMoonPayConfig(process.env);
    if (!cfgResult.ok || !cfgResult.config) {
      res.status(500).json({
        ok: false,
        requestId: reqId,
        code: cfgResult.code,
        error: cfgResult.error || 'Credenciais MoonPay inválidas ou não configuradas.',
      });
      return;
    }
    const cfg = cfgResult.config;

    const asset = normalizeMoonPayAsset(req.body?.asset || req.body?.cryptoCurrencyCode);
    const network = normalizeMoonPayNetwork(req.body?.network);
    const fiat = normalizeMoonPayFiat(req.body?.fiatCurrency || req.body?.baseCurrencyCode);
    const fiatAmount = Number(req.body?.fiatAmount ?? req.body?.baseCurrencyAmount ?? 0);
    const rawPm = String(req.body?.paymentMethod || 'credit_debit_card').trim().toLowerCase() as MoonPayPaymentMethod;
    const paymentMethod: MoonPayPaymentMethod = MOONPAY_ALLOWED_PAYMENT_METHODS.includes(rawPm)
      ? rawPm
      : 'credit_debit_card';

    if (!asset) {
      res.status(400).json({ ok: false, requestId: reqId, error: 'Ativo inválido. Permitidos na MoonPay: USDT ou USDC.' });
      return;
    }
    if (!network) {
      res.status(400).json({
        ok: false,
        requestId: reqId,
        code: 'INVALID_NETWORK',
        error: 'Rede inválida. Permitidas: polygon, bsc (BEP20), tron (TRC20), ethereum (ERC20) ou solana (SPL).',
      });
      return;
    }
    if (!fiat) {
      res.status(400).json({ ok: false, requestId: reqId, error: 'Moeda fiduciária inválida. Permitidas: EUR ou USD.' });
      return;
    }
    if (!Number.isFinite(fiatAmount) || fiatAmount < 20 || fiatAmount > 50000) {
      res.status(400).json({ ok: false, requestId: reqId, error: 'Montante fora dos limites permitidos (20 a 50.000).' });
      return;
    }

    const currencyCode = resolveMoonPayCurrencyCode(asset, network);
    if (!currencyCode) {
      res.status(400).json({
        ok: false,
        requestId: reqId,
        code: 'UNSUPPORTED_ASSET_NETWORK',
        error: `A combinação ${asset} na rede ${MOONPAY_NETWORK_LABEL[network]} não existe no catálogo oficial da MoonPay.`,
      });
      return;
    }

    const authHeader = String(req.headers.authorization || '');
    const projectId = authUser?.projectId || DEFAULT_CLIENT_PROJECT_ID;
    const databaseId = resolveFirestoreDatabaseForProject(projectId);
    const wallets = await fetchPlatformWalletsForMoonPay(authHeader, projectId, databaseId);

    // Strictly fail-closed availability check against official /v3/currencies BEFORE checking wallets
    // so Sandbox-unsupported assets (e.g. usdt_polygon) report the real provider incompatibility.
    const client = createMoonPayApiClient({ config: cfg });
    const currenciesRes = await client.fetchCurrencies();
    if (!currenciesRes.ok || !Array.isArray(currenciesRes.data)) {
      res.status(502).json({
        ok: false,
        requestId: reqId,
        code: 'PROVIDER_CURRENCIES_UNAVAILABLE',
        error:
          currenciesRes.error ||
          'Não foi possível confirmar a disponibilidade oficial do ativo na API /v3/currencies da MoonPay.',
      });
      return;
    }

    const { supportedNetworks, unavailableNetworks } = evaluateMoonPayNetworkCompatibility({
      asset,
      environment: cfg.environment,
      isProduction: cfg.isProduction,
      currenciesOk: true,
      currencies: currenciesRes.data,
      wallets,
    });
    const allowedEntry = supportedNetworks.find((n) => n.network === network);
    if (!allowedEntry) {
      const blocked = unavailableNetworks.find((n) => n.network === network);
      const codeMap: Record<string, string> = {
        sandbox_unsupported: 'SANDBOX_UNSUPPORTED_ASSET',
        live_unsupported: 'LIVE_UNSUPPORTED_ASSET',
        suspended: 'ASSET_SUSPENDED',
        not_listed: 'ASSET_NOT_LISTED',
        wallet_not_configured: 'WALLET_NOT_CONFIGURED',
      };
      const altOptions = findMoonPayAlternativeOptions({
        isProduction: cfg.isProduction,
        currenciesOk: true,
        currencies: currenciesRes.data,
        wallets,
      });
      res.status(409).json({
        ok: false,
        requestId: reqId,
        code: (blocked?.reasonCode && codeMap[blocked.reasonCode]) || 'ASSET_UNAVAILABLE',
        error:
          blocked?.reason ||
          `O ativo ${asset} (${MOONPAY_NETWORK_LABEL[network]} · ${currencyCode}) não está habilitado pela MoonPay no ambiente ${cfg.environment}.`,
        alternativeOptions: altOptions,
      });
      return;
    }

    if (
      typeof allowedEntry.minBuyAmount === 'number' &&
      fiatAmount < allowedEntry.minBuyAmount
    ) {
      res.status(400).json({
        ok: false,
        requestId: reqId,
        code: 'AMOUNT_BELOW_MIN',
        error: `O valor mínimo na MoonPay para ${currencyCode} é ${allowedEntry.minBuyAmount} ${fiat}.`,
      });
      return;
    }
    if (
      typeof allowedEntry.maxBuyAmount === 'number' &&
      allowedEntry.maxBuyAmount > 0 &&
      fiatAmount > allowedEntry.maxBuyAmount
    ) {
      res.status(400).json({
        ok: false,
        requestId: reqId,
        code: 'AMOUNT_ABOVE_MAX',
        error: `O valor máximo na MoonPay para ${currencyCode} é ${allowedEntry.maxBuyAmount} ${fiat}.`,
      });
      return;
    }

    const destinationWallet = wallets[network];
    if (!destinationWallet) {
      res.status(409).json({
        ok: false,
        requestId: reqId,
        code: 'WALLET_NOT_CONFIGURED',
        error: `Nenhuma carteira de custódia autorizada configurada para ${MOONPAY_NETWORK_LABEL[network]}. Por segurança, nenhum endereço fixo é utilizado como fallback.`,
      });
      return;
    }

    const externalTransactionId = `mp_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
    const email = String(req.body?.email || authUser?.email || '').trim();
    const signed = buildSignedMoonPayWidgetUrl({
      config: cfg,
      currencyCode,
      baseCurrencyCode: fiat,
      baseCurrencyAmount: fiatAmount,
      walletAddress: destinationWallet,
      externalCustomerId: uid,
      externalTransactionId,
      email: email || undefined,
      paymentMethod,
    });

    res.status(200).json({
      ok: true,
      requestId: reqId,
      url: signed.url,
      environment: cfg.environment,
      currencyCode,
      asset,
      network,
      networkCode: MOONPAY_NETWORK_DISPLAY_CODE[network],
      fiatCurrency: fiat,
      fiatAmount,
      paymentMethod,
      walletAddress: destinationWallet,
      externalTransactionId,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro interno ao gerar URL da MoonPay.';
    console.error('[MOONPAY_CREATE_URL] Erro inesperado:', message);
    res.status(500).json({ ok: false, requestId: reqId, error: message });
  }
});

// POST /api/moonpay/sign-url - Sign official @moonpay/moonpay-react URLs with strict env + uid verification
app.post('/api/moonpay/sign-url', requireFirebaseAuth, (req: Request, res: Response) => {
  try {
    const authUser = (req as Request & { authUser?: { uid: string; email?: string } }).authUser;
    if (!authUser?.uid) {
      res.status(401).json({ error: 'Autenticação obrigatória com sessão Firebase verificada.' });
      return;
    }

    const rawUrl = req.body?.url;
    if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
      res.status(400).json({ error: 'Parâmetro url inválido.' });
      return;
    }

    const cfgResult = validateMoonPayConfig(process.env);
    if (!cfgResult.ok || !cfgResult.config) {
      res.status(500).json({ error: cfgResult.error || 'Configuração MoonPay inválida no servidor.' });
      return;
    }

    const verified = verifyMoonPaySignUrlRequest({
      rawUrl,
      config: cfgResult.config,
      callerUid: authUser.uid,
    });
    if (!verified.ok) {
      res.status(verified.status).json({ error: verified.error });
      return;
    }

    res.status(200).json({ signature: verified.signature });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro interno ao assinar URL da MoonPay.';
    console.error('[MOONPAY_SIGN_URL] Erro inesperado:', message);
    res.status(500).json({ error: message });
  }
});

// POST /api/moonpay/confirm-order - Server-side verification & idempotent settlement for authenticated user
app.post('/api/moonpay/confirm-order', requireFirebaseAuth, async (req: Request, res: Response) => {
  const reqId = `mp_cfm_${crypto.randomBytes(6).toString('hex')}`;
  try {
    const authUser = (req as Request & { authUser?: { uid: string; email?: string; projectId?: string } }).authUser;
    if (!authUser?.uid) {
      res.status(401).json({ ok: false, requestId: reqId, error: 'Autenticação obrigatória.' });
      return;
    }

    const cfgResult = validateMoonPayConfig(process.env);
    if (!cfgResult.ok || !cfgResult.config) {
      res.status(500).json({ ok: false, requestId: reqId, error: cfgResult.error || 'MoonPay não configurada.' });
      return;
    }

    const orderId = String(req.body?.orderId || req.body?.transactionId || '').trim();
    const externalTransactionId = String(req.body?.externalTransactionId || '').trim();
    if (!orderId && !externalTransactionId) {
      res.status(400).json({ ok: false, requestId: reqId, error: 'Informe orderId ou externalTransactionId.' });
      return;
    }

    const client = createMoonPayApiClient({ config: cfgResult.config });
    const fetchRes = orderId
      ? await client.fetchTransactionById(orderId)
      : await client.fetchTransactionByExternalId(externalTransactionId);

    if (!fetchRes.ok || !fetchRes.data) {
      res.status(fetchRes.status >= 400 && fetchRes.status < 600 ? fetchRes.status : 502).json({
        ok: false,
        requestId: reqId,
        error: fetchRes.error || 'Não foi possível consultar a ordem na API oficial da MoonPay.',
      });
      return;
    }

    if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
      res.status(500).json({ ok: false, requestId: reqId, error: 'FIREBASE_SERVICE_ACCOUNT_JSON não configurado no servidor.' });
      return;
    }

    const projectId = authUser.projectId || DEFAULT_CLIENT_PROJECT_ID;
    const databaseId = resolveFirestoreDatabaseForProject(projectId);
    const { adminDb, FieldValue, Timestamp } = await getTransakAdminFirestore(
      projectId,
      databaseId,
      'moonpay-confirm-order',
    );

    const authHeader = String(req.headers.authorization || '');
    const wallets = await fetchPlatformWalletsForMoonPay(authHeader, projectId, databaseId);

    const result = await settleMoonPayOrder(
      {
        db: adminDb as unknown as MoonPayDbAdapter,
        fieldValue: {
          increment: (n: number) => FieldValue.increment(n),
          serverTimestamp: () => FieldValue.serverTimestamp(),
        },
        timestampFromMillis: (ms: number) => Timestamp.fromMillis(ms),
        isProduction: cfgResult.config.isProduction,
      },
      {
        order: fetchRes.data,
        source: 'confirm_order',
        requireOwnerUid: authUser.uid,
        authorizedWalletsOverride: wallets,
      },
    );

    if (result.ok && result.credited && !result.alreadyProcessed && result.recipientEmail) {
      const emailPayload = result.quarantined
        ? quarantineAlertEmail({
            userName: result.recipientName || 'Cliente',
            amount: result.amount,
            currency: result.asset,
            reason: `Depósito por cartão MoonPay ($${result.fiatAmountUsd}) >= limite preventivo ($${result.appliedThresholdUsd}) · Quarentena de ${result.appliedQuarantineHours}h.`,
          })
        : depositConfirmedEmail({
            userName: result.recipientName || 'Cliente',
            amount: result.amount,
            currency: result.asset,
            txId: `moonpay_${result.orderId}`,
          });
      await sendTransactionalEmail({
        to: result.recipientEmail,
        subject: emailPayload.subject,
        html: emailPayload.html,
      }).catch(() => undefined);
    }

    res.status(result.httpStatus).json({ ...result, requestId: reqId });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro interno ao confirmar ordem MoonPay.';
    console.error('[MOONPAY_CONFIRM_ORDER] Erro inesperado:', message);
    res.status(500).json({ ok: false, requestId: reqId, error: message });
  }
});

// GET/POST /api/moonpay/reconcile - Admin or CRON reconciliation job across MoonPay API & Firestore
app.all('/api/moonpay/reconcile', async (req: Request, res: Response) => {
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }

  const authHeader = String(req.headers.authorization || '');
  const isCron = isValidCronBearerHeader(authHeader);
  let targetProjectId =
    process.env.FIREBASE_PROJECT_ID?.trim() ||
    process.env.VITE_FIREBASE_PROJECT_ID?.trim() ||
    DEFAULT_CLIENT_PROJECT_ID;

  if (!isCron) {
    const principal = await resolvePrincipalForRequest(req);
    if (!principal) {
      res.status(401).json({ ok: false, error: 'Autenticação obrigatória.' });
      return;
    }
    targetProjectId = principal.projectId || targetProjectId;
    if (!hasAnyPermission(principal, ['view_reports', 'manage_deposits', 'view_ledger'])) {
      res.status(403).json({ ok: false, error: 'Acesso reservado a administradores autorizados.' });
      return;
    }
  }

  const cfgResult = validateMoonPayConfig(process.env);
  if (!cfgResult.ok || !cfgResult.config) {
    res.status(500).json({ ok: false, error: cfgResult.error || 'Credenciais MoonPay não configuradas.' });
    return;
  }

  if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    res.status(500).json({ ok: false, error: 'FIREBASE_SERVICE_ACCOUNT_JSON não configurado no servidor.' });
    return;
  }

  try {
    const queryAutoSettle = typeof req.query?.autoSettle === 'string' ? req.query.autoSettle.toLowerCase() : '';
    const autoSettle = isCron
      ? queryAutoSettle !== 'false'
      : (req.method === 'POST' && Boolean(req.body?.autoSettle)) ||
        (req.method === 'GET' && queryAutoSettle === 'true');
    const databaseId = resolveFirestoreDatabaseForProject(targetProjectId);
    const { adminDb, FieldValue, Timestamp } = await getTransakAdminFirestore(
      targetProjectId,
      databaseId,
      'moonpay-reconcile',
    );

    const client = createMoonPayApiClient({ config: cfgResult.config });
    const report = await reconcileMoonPayOrders({
      db: adminDb as unknown as MoonPayDbAdapter,
      fieldValue: {
        increment: (n: number) => FieldValue.increment(n),
        serverTimestamp: () => FieldValue.serverTimestamp(),
      },
      timestampFromMillis: (ms: number) => Timestamp.fromMillis(ms),
      isProduction: cfgResult.config.isProduction,
      moonpayClient: client,
      autoSettle,
    });

    res.status(report.ok ? 200 : 502).json(report);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro interno na reconciliação MoonPay.';
    console.error('[MOONPAY_RECONCILE] Erro inesperado:', message);
    res.status(500).json({ ok: false, error: message });
  }
});

// POST /api/webhooks/moonpay - Signed MoonPay webhook receiver (rawBody HMAC-SHA256 + anti-replay + atomic ledger)
app.post('/api/webhooks/moonpay', async (req: RawBodyRequest, res: Response) => {
  try {
    const webhookKey = String(process.env.MOONPAY_WEBHOOK_KEY || '').trim();
    const rawBody = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(req.body || {});
    const headerVal = req.headers['moonpay-signature-v2'];
    const signatureHeader = Array.isArray(headerVal) ? headerVal[0] || '' : String(headerVal || '');

    const sigCheck = verifyMoonPayWebhookSignature({
      signatureHeader,
      rawBody,
      webhookKey,
    });
    if (!sigCheck.ok) {
      res.status(sigCheck.status).json({ error: sigCheck.error, code: sigCheck.code });
      return;
    }

    let payload: { type?: string; data?: Record<string, any> } = {};
    try {
      payload = JSON.parse(rawBody) as { type?: string; data?: Record<string, any> };
    } catch {
      res.status(400).json({ error: 'JSON inválido.' });
      return;
    }

    const eventType = String(payload?.type || '').trim();
    const supportedEvents = new Set(['transaction_created', 'transaction_updated', 'transaction_failed']);
    if (!supportedEvents.has(eventType)) {
      res.status(200).json({ received: true, ignored: eventType });
      return;
    }

    const order = normalizeMoonPayOrder(payload);
    if (!order.id) {
      res.status(400).json({ error: 'Identificador da transação MoonPay em falta.' });
      return;
    }

    if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
      throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON não configurado no servidor.');
    }

    const targetProjectId =
      process.env.FIREBASE_PROJECT_ID?.trim() ||
      process.env.VITE_FIREBASE_PROJECT_ID?.trim() ||
      DEFAULT_CLIENT_PROJECT_ID;
    const databaseId = resolveFirestoreDatabaseForProject(targetProjectId);
    const { adminDb, FieldValue, Timestamp } = await getTransakAdminFirestore(
      targetProjectId,
      databaseId,
      'moonpay-webhook-admin',
    );

    // Resolve email fallback to UID only when externalCustomerId is missing
    if (!order.externalCustomerId && order.email) {
      const exactSnap = await adminDb.collection('users').where('email', '==', order.email).limit(1).get();
      if (!exactSnap.empty) {
        order.externalCustomerId = exactSnap.docs[0].id;
      } else {
        const lowerEmail = order.email.toLowerCase();
        if (lowerEmail !== order.email) {
          const lowerSnap = await adminDb.collection('users').where('email', '==', lowerEmail).limit(1).get();
          if (!lowerSnap.empty) {
            order.externalCustomerId = lowerSnap.docs[0].id;
          }
        }
      }
    }

    const mpEnv = resolveMoonPayRuntimeEnv(process.env);
    if (!mpEnv.ok) {
      res.status(500).json({ ok: false, code: mpEnv.code, error: mpEnv.error });
      return;
    }
    const isProduction = mpEnv.isProduction;
    const result = await settleMoonPayOrder(
      {
        db: adminDb as unknown as MoonPayDbAdapter,
        fieldValue: {
          increment: (n: number) => FieldValue.increment(n),
          serverTimestamp: () => FieldValue.serverTimestamp(),
        },
        timestampFromMillis: (ms: number) => Timestamp.fromMillis(ms),
        isProduction,
      },
      {
        order,
        source: 'webhook',
      },
    );

    if (result.ok && result.credited && !result.alreadyProcessed && result.recipientEmail) {
      const emailPayload = result.quarantined
        ? quarantineAlertEmail({
            userName: result.recipientName || 'Cliente',
            amount: result.amount,
            currency: result.asset,
            reason: `Depósito por cartão MoonPay ($${result.fiatAmountUsd}) >= limite preventivo ($${result.appliedThresholdUsd}) · Quarentena de ${result.appliedQuarantineHours}h.`,
          })
        : depositConfirmedEmail({
            userName: result.recipientName || 'Cliente',
            amount: result.amount,
            currency: result.asset,
            txId: `moonpay_${result.orderId}`,
          });
      const emailResult = await sendTransactionalEmail({
        to: result.recipientEmail,
        subject: emailPayload.subject,
        html: emailPayload.html,
      });
      if (!emailResult.ok) {
        console.error('[MOONPAY_WEBHOOK] Falha ao enviar e-mail de confirmação via Resend:', {
          orderId: result.orderId,
          quarantined: result.quarantined,
          error: emailResult.error,
        });
      }
    }

    res.status(result.ok ? 200 : result.httpStatus).json({
      success: result.ok,
      ...result,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro no webhook MoonPay.';
    console.error('[MOONPAY_WEBHOOK] Erro ao processar webhook MoonPay:', message);
    res.status(500).json({ error: message });
  }
});

// Unknown /api/* handler
app.all('/api/*', (_req: Request, res: Response) => {
  res.status(404).json({ ok: false, error: 'Endpoint de API não encontrado.' });
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  const port = Number(process.env.PORT) || 3000;

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.ENABLE_HMR === 'true',
        ws: process.env.ENABLE_HMR === 'true' ? {} : false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`MONEY PAY server listening on http://0.0.0.0:${port}`);
  });
}

const isServerlessRuntime =
  Boolean(process.env.VERCEL) ||
  Boolean(process.env.VERCEL_ENV) ||
  Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME) ||
  process.env.NODE_ENV === 'test' ||
  process.env.DISABLE_AUTO_LISTEN === 'true';

if (!isServerlessRuntime) {
  void startServer();
}

export { app };
export default app;

