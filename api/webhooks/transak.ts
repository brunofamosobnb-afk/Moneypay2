import type { VercelRequest, VercelResponse } from '@vercel/node';
import { cert, getApps, initializeApp, type ServiceAccount } from 'firebase-admin/app';
import { FieldValue, getFirestore, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { sendTransactionalEmail } from '../_lib/mailer.js';
import { depositConfirmedEmail, quarantineAlertEmail } from '../_lib/emailTemplates.js';
import {
  createTransakApiClient,
  getTransakFirebaseTargets,
  resolveTransakDatabaseId,
  settleTransakOrder,
  verifyTransakWebhookJwt,
  type TransakDbAdapter,
} from '../_lib/transakCore.js';

function getWebhookFirestore(): Firestore {
  const targets = getTransakFirebaseTargets();
  const projectId = targets.defaultProjectId;
  const databaseId = resolveTransakDatabaseId(projectId, targets);
  const appName = `transak-webhook-${projectId}`;
  const existing = getApps().find((a) => a.name === appName);

  const app =
    existing ||
    (() => {
      if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
        throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON não configurado no servidor.');
      }
      const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON) as ServiceAccount;
      return initializeApp({ credential: cert(sa), projectId }, appName);
    })();

  return databaseId && databaseId !== '(default)' ? getFirestore(app, databaseId) : getFirestore(app);
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  try {
    const apiKey = process.env.VITE_TRANSAK_API_KEY?.trim();
    const apiSecret = process.env.TRANSAK_API_SECRET?.trim();
    const isProd = String(process.env.VITE_TRANSAK_ENV || 'STAGING').toUpperCase() === 'PRODUCTION';

    if (!apiKey || !apiSecret) {
      console.error('[TRANSAK_WEBHOOK] Credenciais Transak ausentes no servidor.');
      return res.status(500).json({ ok: false, error: 'Credenciais Transak ausentes no servidor.' });
    }

    const transakClient = createTransakApiClient({
      apiKey,
      apiSecret,
      isProduction: isProd,
      proxyBaseUrl: process.env.TRANSAK_PROXY_URL,
    });

    // 1. Obtain live accessToken directly from official Transak refresh-token endpoint.
    const tokenRes = await transakClient.getAccessToken();
    if (!tokenRes.ok || !tokenRes.data) {
      console.error('[TRANSAK_WEBHOOK] Não foi possível obter accessToken para validar JWT:', {
        status: tokenRes.status,
        error: tokenRes.error,
      });
      return res.status(502).json({
        ok: false,
        error: tokenRes.error || 'Falha ao obter accessToken oficial da Transak.',
      });
    }

    // 2. Strictly verify webhook JWT with HS256 using live accessToken ONLY (no raw secret fallback).
    const jwtCheck = verifyTransakWebhookJwt({
      encryptedData: req.body?.data,
      accessToken: tokenRes.data,
    });
    if (!jwtCheck.ok || !jwtCheck.eventID || !jwtCheck.webhookData) {
      console.error('[TRANSAK_WEBHOOK] Webhook rejeitado por assinatura/payload inválido:', {
        code: jwtCheck.code,
        error: jwtCheck.error,
      });
      return res.status(jwtCheck.code === 'MISSING_DATA' || jwtCheck.code === 'MALFORMED_PAYLOAD' ? 400 : 401).json({
        ok: false,
        code: jwtCheck.code,
        error: jwtCheck.error || 'Assinatura do webhook Transak inválida.',
      });
    }

    const orderId = String(jwtCheck.webhookData.id || '').trim();

    // 3. Re-fetch authoritative order state directly from official Transak API (never trust webhook body alone).
    const orderRes = await transakClient.fetchOrderById(orderId, tokenRes.data);
    if (!orderRes.ok || !orderRes.data) {
      console.error('[TRANSAK_WEBHOOK] Falha ao revalidar ordem na API oficial Transak:', {
        orderId,
        status: orderRes.status,
        error: orderRes.error,
      });
      return res.status(502).json({
        ok: false,
        orderId,
        error: orderRes.error || 'Falha ao revalidar ordem na API oficial da Transak.',
      });
    }

    const db = getWebhookFirestore();
    const outcome = await settleTransakOrder(
      {
        db: db as unknown as TransakDbAdapter,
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
            });
        await sendTransactionalEmail({
          to: outcome.recipientEmail,
          subject: emailPayload.subject,
          html: emailPayload.html,
        });
      } catch (mailErr) {
        console.error('[TRANSAK_WEBHOOK] Falha ao enviar e-mail via Resend:', {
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
      console.warn('[TRANSAK_WEBHOOK] Ordem não concluída (sem crédito):', {
        orderId: outcome.orderId,
        eventID: jwtCheck.eventID,
        transakStatus: outcome.transakStatus,
        status: outcome.status,
        paymentOptionId: outcome.paymentOptionId || '',
        reason: outcome.failureReason || outcome.validationErrorCode || 'UNSPECIFIED',
      });
    }

    // If validation failed on COMPLETED order, return 422 so Transak/monitoring sees the rejection clearly.
    if (!outcome.ok) {
      return res.status(outcome.httpStatus).json({
        ok: false,
        received: true,
        orderId: outcome.orderId,
        eventID: jwtCheck.eventID,
        code: outcome.validationErrorCode,
        error: outcome.error,
      });
    }

    return res.status(200).json({
      ok: true,
      success: true,
      received: true,
      eventID: jwtCheck.eventID,
      orderId: outcome.orderId,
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
    console.error('[TRANSAK_WEBHOOK] Erro inesperado:', message);
    return res.status(500).json({ ok: false, error: message });
  }
}
