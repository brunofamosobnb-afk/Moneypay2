import type { VercelRequest, VercelResponse } from '@vercel/node';
import { cert, getApp, getApps, initializeApp, type ServiceAccount } from 'firebase-admin/app';
import { FieldValue, getFirestore, Timestamp, type Firestore } from 'firebase-admin/firestore';
import jwt from 'jsonwebtoken';
import fs from 'fs';
import path from 'path';
import { sendTransactionalEmail } from '../_lib/mailer.js';
import { depositConfirmedEmail, quarantineAlertEmail } from '../_lib/emailTemplates.js';

function getWebhookFirestore(): Firestore {
  const databaseId = process.env.FIREBASE_DATABASE_ID?.trim() || (() => {
    try {
      const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
      if (fs.existsSync(cfgPath)) {
        const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
          firestoreDatabaseId?: string;
          projectId?: string;
        };
        const envProj = process.env.FIREBASE_PROJECT_ID?.trim() || process.env.VITE_FIREBASE_PROJECT_ID?.trim();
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

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const apiSecret = process.env.TRANSAK_API_SECRET;
    if (!apiSecret) {
      return res.status(500).json({ error: 'TRANSAK_API_SECRET ausente.' });
    }

    const encryptedData = req.body?.data;
    if (!encryptedData) {
      return res.status(400).json({ error: 'Payload inválido.' });
    }

    const decoded = jwt.verify(encryptedData, apiSecret) as {
      eventID?: string;
      webhookData?: Record<string, any>;
    };
    const { eventID, webhookData } = decoded;

    if (eventID !== 'ORDER_COMPLETED') {
      return res.status(200).json({ received: true, ignored: eventID });
    }

    const orderId = String(webhookData?.id || '').trim();
    const uid = String(webhookData?.partnerCustomerId || '').trim();
    const cryptoCurrency = String(webhookData?.cryptoCurrency || '').trim().toUpperCase();
    const cryptoAmount = Number(webhookData?.cryptoAmount || 0);
    const fiatAmountUsd = Number(webhookData?.fiatAmountInUsd || webhookData?.fiatAmount || 0);

    if (!uid || !orderId || !cryptoCurrency || !Number.isFinite(cryptoAmount) || cryptoAmount <= 0) {
      return res.status(400).json({ error: 'Dados da ordem incompletos.' });
    }

    const db = getWebhookFirestore();
    const txRef = db.collection('transactions').doc(`transak_${orderId}`);
    const feesRef = db.collection('platformSettings').doc('fees');
    const userRef = db.collection('users').doc(uid);

    let alreadyProcessed = false;
    let quarantined = false;
    let appliedThresholdUsd = 100;
    let appliedQuarantineHours = 24;
    let recipientEmail = String(webhookData?.email || '').trim();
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
          provider: 'TRANSAK',
          externalOrderId: orderId,
          asset: cryptoCurrency,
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
          transactionId: `transak_${orderId}`,
          reason: `Depósito por cartão ($${fiatAmountUsd}) >= limite ($${thresholdUsd})`,
          quarantineHours,
          performedBy: 'SYSTEM_AUTO',
          createdAt: FieldValue.serverTimestamp(),
        });

        t.set(db.collection('notifications').doc(), {
          userId: uid,
          title: 'Depósito em Verificação de Segurança',
          message: `O teu depósito de ${cryptoAmount} ${cryptoCurrency} está em quarentena preventiva por ${quarantineHours}h.`,
          read: false,
          createdAt: FieldValue.serverTimestamp(),
        });
      } else {
        quarantined = false;
        t.set(txRef, {
          userId: uid,
          type: 'CARD_DEPOSIT',
          provider: 'TRANSAK',
          externalOrderId: orderId,
          asset: cryptoCurrency,
          amount: cryptoAmount,
          fiatAmountUsd,
          status: 'COMPLETED',
          createdAt: FieldValue.serverTimestamp(),
        });

        t.set(
          userRef,
          { balances: { [cryptoCurrency]: FieldValue.increment(cryptoAmount) } },
          { merge: true },
        );

        t.set(db.collection('ledgerEntries').doc(), {
          userId: uid,
          type: 'CREDIT',
          source: 'TRANSAK_CARD',
          referenceId: `transak_${orderId}`,
          asset: cryptoCurrency,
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
            currency: cryptoCurrency,
            reason: `Depósito por cartão ($${fiatAmountUsd}) >= limite preventivo ($${appliedThresholdUsd}) · Quarentena de ${appliedQuarantineHours}h.`,
          })
        : depositConfirmedEmail({
            userName: recipientName,
            amount: cryptoAmount,
            currency: cryptoCurrency,
            txId: `transak_${orderId}`,
          });
      await sendTransactionalEmail({
        to: recipientEmail,
        subject: emailPayload.subject,
        html: emailPayload.html,
      });
    }

    return res.status(200).json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro no webhook Transak.';
    return res.status(500).json({ error: message });
  }
}
