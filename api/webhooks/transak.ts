import type { VercelRequest, VercelResponse } from '@vercel/node';
import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getFirestore, FieldValue, Timestamp } from 'firebase-admin/firestore';
import jwt from 'jsonwebtoken';

if (!getApps().length && process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
  const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
  initializeApp({ credential: cert(serviceAccount) });
}

const db = getFirestore();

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

    const decoded: any = jwt.verify(encryptedData, apiSecret);
    const { eventID, webhookData } = decoded;

    if (eventID !== 'ORDER_COMPLETED') {
      return res.status(200).json({ received: true, ignored: eventID });
    }

    const orderId = webhookData.id;
    const uid = webhookData.partnerCustomerId;
    const cryptoCurrency = webhookData.cryptoCurrency;
    const cryptoAmount = Number(webhookData.cryptoAmount || 0);
    const fiatAmountUsd = Number(webhookData.fiatAmountInUsd || webhookData.fiatAmount || 0);

    if (!uid || !orderId || cryptoAmount <= 0) {
      return res.status(400).json({ error: 'Dados da ordem incompletos.' });
    }

    const txRef = db.collection('transactions').doc(`transak_${orderId}`);
    const feesRef = db.collection('platformSettings').doc('fees');
    const userRef = db.collection('users').doc(uid);

    await db.runTransaction(async (t) => {
      const existingTx = await t.get(txRef);
      if (existingTx.exists) return;

      const feesSnap = await t.get(feesRef);
      const fees = feesSnap.exists ? feesSnap.data() : {};

      const quarantineEnabled = Boolean(fees?.cardQuarantineEnabled);
      const thresholdUsd = Number(fees?.cardQuarantineThresholdUsd ?? 100);
      const quarantineHours = Number(fees?.cardQuarantineHours ?? 24);

      const shouldQuarantine = quarantineEnabled && fiatAmountUsd >= thresholdUsd;
      const now = Date.now();

      if (shouldQuarantine) {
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
          { merge: true }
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

    return res.status(200).json({ success: true });
  } catch (error: any) {
    return res.status(500).json({ error: error.message || 'Erro no webhook Transak.' });
  }
}
