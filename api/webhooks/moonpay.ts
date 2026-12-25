import type { VercelRequest, VercelResponse } from '@vercel/node';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { cert, getApp, getApps, initializeApp, type ServiceAccount } from 'firebase-admin/app';
import { FieldValue, getFirestore, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { sendTransactionalEmail } from '../_lib/mailer.js';
import { depositConfirmedEmail, quarantineAlertEmail } from '../_lib/emailTemplates.js';

export const config = {
  api: {
    bodyParser: false,
  },
};

function getWebhookFirestore(): Firestore {
  const databaseId =
    process.env.FIREBASE_DATABASE_ID?.trim() ||
    (() => {
      try {
        const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
        if (fs.existsSync(cfgPath)) {
          const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
            firestoreDatabaseId?: string;
            projectId?: string;
          };
          const envProj =
            process.env.FIREBASE_PROJECT_ID?.trim() || process.env.VITE_FIREBASE_PROJECT_ID?.trim();
          if (!envProj || envProj === parsed.projectId) {
            return (parsed.firestoreDatabaseId || '').trim();
          }
        }
      } catch {
        // ignore
      }
      return '';
    })();

  if (!getApps().length) {
    if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
      throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON não configurado no servidor.');
    }
    const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON) as ServiceAccount;
    initializeApp({ credential: cert(serviceAccount) });
  }

  const app = getApp();
  return databaseId && databaseId !== '(default)' ? getFirestore(app, databaseId) : getFirestore(app);
}

async function readRawRequestBody(req: VercelRequest): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req as AsyncIterable<Buffer | string>) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk);
  }
  if (chunks.length > 0) {
    return Buffer.concat(chunks).toString('utf8');
  }
  const maybeRaw = (req as VercelRequest & { rawBody?: Buffer | string }).rawBody;
  if (typeof maybeRaw === 'string') return maybeRaw;
  if (Buffer.isBuffer(maybeRaw)) return maybeRaw.toString('utf8');
  if (req.body && typeof req.body === 'object') {
    return JSON.stringify(req.body);
  }
  return '';
}

function verifyMoonpaySignatureV2(params: {
  signatureHeader: string;
  rawBody: string;
  webhookKey: string;
}): { valid: boolean; reason?: string } {
  const { signatureHeader, rawBody, webhookKey } = params;
  if (!signatureHeader) {
    return { valid: false, reason: 'Cabeçalho Moonpay-Signature-V2 ausente.' };
  }

  const parts = signatureHeader.split(',').map((item) => item.trim());
  let timestamp = '';
  let signatureHex = '';
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key === 't') timestamp = val;
    if (key === 's') signatureHex = val;
  }

  if (!timestamp || !signatureHex || !/^\d+$/.test(timestamp) || !/^[a-fA-F0-9]+$/.test(signatureHex)) {
    return { valid: false, reason: 'Formato de Moonpay-Signature-V2 inválido.' };
  }

  const signedPayload = `${timestamp}.${rawBody}`;
  const expectedHex = crypto
    .createHmac('sha256', webhookKey)
    .update(signedPayload, 'utf8')
    .digest('hex');

  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const providedBuf = Buffer.from(signatureHex, 'hex');
  if (expectedBuf.length !== providedBuf.length) {
    return { valid: false, reason: 'Assinatura MoonPay inválida (tamanho incompatível).' };
  }

  const matched = crypto.timingSafeEqual(expectedBuf, providedBuf);
  if (!matched) {
    return { valid: false, reason: 'Assinatura MoonPay inválida.' };
  }
  return { valid: true };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const webhookKey = process.env.MOONPAY_WEBHOOK_KEY?.trim();
    if (!webhookKey) {
      console.error('[MOONPAY_WEBHOOK] MOONPAY_WEBHOOK_KEY ausente no servidor.');
      return res.status(500).json({ error: 'MOONPAY_WEBHOOK_KEY ausente.' });
    }

    const rawBody = await readRawRequestBody(req);
    if (!rawBody) {
      console.error('[MOONPAY_WEBHOOK] Corpo da requisição vazio.');
      return res.status(400).json({ error: 'Payload vazio.' });
    }

    const headerVal = req.headers['moonpay-signature-v2'];
    const signatureHeader = Array.isArray(headerVal) ? headerVal[0] || '' : String(headerVal || '');

    const verification = verifyMoonpaySignatureV2({
      signatureHeader,
      rawBody,
      webhookKey,
    });
    if (!verification.valid) {
      console.error('[MOONPAY_WEBHOOK] Falha na verificação Moonpay-Signature-V2:', {
        reason: verification.reason,
      });
      return res.status(401).json({ error: verification.reason || 'Assinatura inválida.' });
    }

    let payload: { type?: string; data?: Record<string, any> } = {};
    try {
      payload = JSON.parse(rawBody) as { type?: string; data?: Record<string, any> };
    } catch {
      console.error('[MOONPAY_WEBHOOK] JSON inválido no payload.');
      return res.status(400).json({ error: 'JSON inválido.' });
    }

    const eventType = String(payload?.type || '').trim();
    const data = payload?.data || {};
    const status = String(data?.status || '').trim().toLowerCase();

    if (eventType !== 'transaction_updated' || status !== 'completed') {
      return res.status(200).json({ received: true, ignored: `${eventType}:${status}` });
    }

    const orderId = String(data?.id || '').trim();
    const externalUid = String(data?.externalCustomerId || '').trim();
    const buyerEmail = String(data?.customer?.email || data?.email || '').trim();
    const cryptoAmount = Number(data?.quoteCurrencyAmount || 0);
    const fiatAmountUsd = Number(data?.baseCurrencyAmount || 0);

    if (!orderId || (!externalUid && !buyerEmail) || !Number.isFinite(cryptoAmount) || cryptoAmount <= 0) {
      console.error('[MOONPAY_WEBHOOK] Dados da transação concluída incompletos:', {
        orderId: orderId || null,
        hasExternalCustomerId: Boolean(externalUid),
        hasBuyerEmail: Boolean(buyerEmail),
        cryptoAmount,
        fiatAmountUsd,
      });
      return res.status(400).json({ error: 'Dados da transação incompletos.' });
    }

    const asset = 'USDT';
    const db = getWebhookFirestore();
    let uid = externalUid;
    if (!uid && buyerEmail) {
      const exactSnap = await db.collection('users').where('email', '==', buyerEmail).limit(1).get();
      if (!exactSnap.empty) {
        uid = exactSnap.docs[0].id;
      } else {
        const lowerEmail = buyerEmail.toLowerCase();
        if (lowerEmail !== buyerEmail) {
          const lowerSnap = await db.collection('users').where('email', '==', lowerEmail).limit(1).get();
          if (!lowerSnap.empty) {
            uid = lowerSnap.docs[0].id;
          }
        }
      }
    }

    if (!uid) {
      console.error('[MOONPAY_WEBHOOK] Nenhum utilizador encontrado para transação concluída:', {
        orderId,
        hasExternalCustomerId: Boolean(externalUid),
        hasBuyerEmail: Boolean(buyerEmail),
      });
      return res.status(404).json({ error: 'Utilizador correspondente não encontrado.' });
    }

    const txRef = db.collection('transactions').doc(`moonpay_${orderId}`);
    const feesRef = db.collection('platformSettings').doc('fees');
    const userRef = db.collection('users').doc(uid);

    let alreadyProcessed = false;
    let quarantined = false;
    let appliedThresholdUsd = 100;
    let appliedQuarantineHours = 24;
    let recipientEmail = buyerEmail;
    let recipientName = 'Cliente';

    await db.runTransaction(async (t) => {
      const existingTx = await t.get(txRef);
      if (existingTx.exists) {
        alreadyProcessed = true;
        return;
      }

      const [feesSnap, userSnap] = await Promise.all([t.get(feesRef), t.get(userRef)]);
      const fees = feesSnap.exists ? feesSnap.data() : {};
      const userData = userSnap.exists ? (userSnap.data() as Record<string, any>) : undefined;

      const userDocEmail = String(userData?.email || '').trim();
      if (userDocEmail) recipientEmail = userDocEmail;
      const userDocName = String(
        userData?.displayName || userData?.fullName || userData?.name || '',
      ).trim();
      if (userDocName) recipientName = userDocName;

      const quarantineEnabled = Boolean(fees?.cardQuarantineEnabled);
      const thresholdUsd = Number(fees?.cardQuarantineThresholdUsd ?? 100);
      const quarantineHours = Number(fees?.cardQuarantineHours ?? 24);
      appliedThresholdUsd = thresholdUsd;
      appliedQuarantineHours = quarantineHours;

      const shouldQuarantine = quarantineEnabled && fiatAmountUsd >= thresholdUsd;
      const now = Date.now();

      if (shouldQuarantine) {
        quarantined = true;
        const releaseAt = Timestamp.fromMillis(now + quarantineHours * 3600 * 1000);

        t.set(txRef, {
          userId: uid,
          type: 'CARD_DEPOSIT',
          provider: 'MOONPAY',
          externalOrderId: orderId,
          asset,
          amount: cryptoAmount,
          fiatAmountUsd,
          status: 'QUARANTINED',
          fraudReason: 'AUTO_CARD_QUARANTINE',
          quarantineReleaseAt: releaseAt,
          createdAt: FieldValue.serverTimestamp(),
        });

        t.set(db.collection('auditLogs').doc(), {
          action: 'FRAUD_HOLD',
          targetUserId: uid,
          transactionId: `moonpay_${orderId}`,
          reason: `Depósito por cartão MoonPay ($${fiatAmountUsd}) >= limite ($${thresholdUsd})`,
          quarantineHours,
          performedBy: 'SYSTEM_AUTO',
          createdAt: FieldValue.serverTimestamp(),
        });

        t.set(db.collection('notifications').doc(), {
          userId: uid,
          title: 'Depósito em Verificação de Segurança',
          message: `O teu depósito de ${cryptoAmount} ${asset} está em quarentena preventiva por ${quarantineHours}h.`,
          read: false,
          createdAt: FieldValue.serverTimestamp(),
        });
      } else {
        quarantined = false;
        t.set(txRef, {
          userId: uid,
          type: 'CARD_DEPOSIT',
          provider: 'MOONPAY',
          externalOrderId: orderId,
          asset,
          amount: cryptoAmount,
          fiatAmountUsd,
          status: 'COMPLETED',
          createdAt: FieldValue.serverTimestamp(),
        });

        t.set(
          userRef,
          { balances: { USDT: FieldValue.increment(cryptoAmount) } },
          { merge: true },
        );

        t.set(db.collection('ledgerEntries').doc(), {
          userId: uid,
          type: 'CREDIT',
          source: 'MOONPAY_CARD',
          referenceId: `moonpay_${orderId}`,
          asset,
          amount: cryptoAmount,
          createdAt: FieldValue.serverTimestamp(),
        });
      }
    });

    if (!alreadyProcessed && recipientEmail) {
      const emailPayload = quarantined
        ? quarantineAlertEmail({
            userName: recipientName,
            amount: cryptoAmount,
            currency: asset,
            reason: `Depósito por cartão MoonPay ($${fiatAmountUsd}) >= limite preventivo ($${appliedThresholdUsd}) · Quarentena de ${appliedQuarantineHours}h.`,
          })
        : depositConfirmedEmail({
            userName: recipientName,
            amount: cryptoAmount,
            currency: asset,
            txId: `moonpay_${orderId}`,
          });
      const emailResult = await sendTransactionalEmail({
        to: recipientEmail,
        subject: emailPayload.subject,
        html: emailPayload.html,
      });
      if (!emailResult.ok) {
        console.error('[MOONPAY_WEBHOOK] Falha ao enviar e-mail de confirmação via Resend:', {
          orderId,
          quarantined,
          skipped: Boolean(emailResult.skipped),
          error: emailResult.error,
        });
      }
    }

    return res.status(200).json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro no webhook MoonPay.';
    console.error('[MOONPAY_WEBHOOK] Erro ao processar webhook MoonPay:', {
      name: error instanceof Error ? error.name : 'Error',
      message,
    });
    return res.status(500).json({ error: message });
  }
}
