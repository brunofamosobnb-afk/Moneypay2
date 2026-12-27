import type { VercelRequest, VercelResponse } from '@vercel/node';
import { cert, getApps, initializeApp, type App, type ServiceAccount } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { sendTransactionalEmail } from '../_lib/mailer.js';
import { depositConfirmedEmail, quarantineAlertEmail } from '../_lib/emailTemplates.js';
import {
  createTransakApiClient,
  getTransakFirebaseTargets,
  resolveTransakDatabaseId,
  settleTransakOrder,
  VALID_TRANSAK_ORDER_ID_RE,
  type TransakDbAdapter,
} from '../_lib/transakCore.js';

function peekJwtAudience(token: string): string {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return '';
    const pad = parts[1].length % 4 === 0 ? '' : '='.repeat(4 - (parts[1].length % 4));
    const json = Buffer.from(parts[1].replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64').toString('utf8');
    return ((JSON.parse(json) as { aud?: string }).aud || '').trim();
  } catch {
    return '';
  }
}

function getOrCreateAdminApp(projectId: string): App {
  const appName = `transak-confirm-order-${projectId}`;
  const existing = getApps().find((a) => a.name === appName);
  if (existing) return existing;

  if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    try {
      const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON) as ServiceAccount & {
        project_id?: string;
      };
      const saProjectId = (sa.projectId || sa.project_id || '').trim();
      if (!saProjectId || saProjectId === projectId) {
        return initializeApp({ credential: cert(sa), projectId }, appName);
      }
    } catch {
      // fall through
    }
  }

  return initializeApp({ projectId }, appName);
}

async function verifyBearerWithFirebaseAdmin(
  authHeader: string,
): Promise<{ decoded: DecodedIdToken; projectId: string } | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  const { allowedProjects, defaultProjectId } = getTransakFirebaseTargets();
  const aud = peekJwtAudience(token);
  const targetProjectId = aud && allowedProjects.includes(aud) ? aud : defaultProjectId;
  if (!allowedProjects.includes(targetProjectId)) return null;

  try {
    const adminApp = getOrCreateAdminApp(targetProjectId);
    const decoded = await getAuth(adminApp).verifyIdToken(token);
    return { decoded, projectId: targetProjectId };
  } catch {
    return null;
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  try {
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
    const verified = await verifyBearerWithFirebaseAdmin(authHeader);
    if (!verified?.decoded?.uid) {
      return res.status(401).json({
        ok: false,
        error: 'Autenticação obrigatória com sessão Firebase verificada.',
      });
    }

    const rawOrderId = String(req.body?.orderId || '').trim();
    if (!rawOrderId || !VALID_TRANSAK_ORDER_ID_RE.test(rawOrderId)) {
      return res.status(400).json({
        ok: false,
        error: 'Identificador da ordem Transak (orderId) inválido ou em falta.',
      });
    }

    const apiKey = process.env.VITE_TRANSAK_API_KEY?.trim();
    const apiSecret = process.env.TRANSAK_API_SECRET?.trim();
    const isProd = String(process.env.VITE_TRANSAK_ENV || 'STAGING').toUpperCase() === 'PRODUCTION';
    const environment = isProd ? 'PRODUCTION' : 'STAGING';

    if (!apiKey || !apiSecret) {
      return res.status(500).json({
        ok: false,
        environment,
        error: 'Credenciais Transak não configuradas no servidor.',
      });
    }

    if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
      return res.status(500).json({
        ok: false,
        orderId: rawOrderId,
        error: 'FIREBASE_SERVICE_ACCOUNT_JSON não configurado no servidor para liquidação atómica.',
      });
    }

    const transakClient = createTransakApiClient({
      apiKey,
      apiSecret,
      isProduction: isProd,
      proxyBaseUrl: process.env.TRANSAK_PROXY_URL,
    });

    // Always fetch authoritative order status, asset, network, wallet & amounts from Transak API.
    const orderRes = await transakClient.fetchOrderById(rawOrderId);
    if (!orderRes.ok || !orderRes.data) {
      const statusCode =
        orderRes.status >= 400 && orderRes.status < 500 ? orderRes.status : 502;
      return res.status(statusCode).json({
        ok: false,
        environment,
        orderId: rawOrderId,
        transakStatus: orderRes.status,
        error: orderRes.error || 'Falha ao consultar ordem oficial na Transak.',
      });
    }

    const databaseId = resolveTransakDatabaseId(verified.projectId);
    const adminApp = getOrCreateAdminApp(verified.projectId);
    const adminDb =
      databaseId && databaseId !== '(default)' ? getFirestore(adminApp, databaseId) : getFirestore(adminApp);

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
        requireOwnerUid: verified.decoded.uid,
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

    return res.status(outcome.httpStatus).json({
      ok: outcome.ok,
      credited: outcome.credited,
      completed: outcome.completed,
      alreadyProcessed: outcome.alreadyProcessed,
      quarantined: outcome.quarantined,
      environment,
      orderId: outcome.orderId,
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
    return res.status(500).json({ ok: false, error: message });
  }
}
