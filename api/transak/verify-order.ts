import type { VercelRequest, VercelResponse } from '@vercel/node';
import { cert, getApps, initializeApp, type App, type ServiceAccount } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import fs from 'fs';
import path from 'path';
import { sendTransactionalEmail } from '../_lib/mailer.js';
import { depositConfirmedEmail, quarantineAlertEmail } from '../_lib/emailTemplates.js';

const BOOTSTRAPPED_ADMIN_EMAIL = 'brunofamosobnb@gmail.com';
const DEFAULT_CLIENT_PROJECT_ID = 'brunofamoso-cd74b';
const VALID_ORDER_ID_RE = /^[a-zA-Z0-9_-]{4,128}$/;

const TRANSAK_COMMON_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (compatible; MoneyPay-Server/1.0)',
  Accept: 'application/json',
  'Content-Type': 'application/json',
};

function getFirebaseConfigs(): {
  allowedProjects: string[];
  defaultProjectId: string;
  appletProjectId: string;
  appletDatabaseId: string;
} {
  let appletProjectId = '';
  let appletDatabaseId = '';
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
        projectId?: string;
        firestoreDatabaseId?: string;
      };
      appletProjectId = (parsed.projectId || '').trim();
      appletDatabaseId = (parsed.firestoreDatabaseId || '').trim();
    }
  } catch {
    // ignore
  }

  const envProject =
    process.env.FIREBASE_PROJECT_ID?.trim() || process.env.VITE_FIREBASE_PROJECT_ID?.trim() || '';

  return {
    allowedProjects: Array.from(
      new Set([envProject, DEFAULT_CLIENT_PROJECT_ID, appletProjectId].filter(Boolean)),
    ),
    defaultProjectId: envProject || DEFAULT_CLIENT_PROJECT_ID,
    appletProjectId,
    appletDatabaseId:
      process.env.FIREBASE_DATABASE_ID?.trim() ||
      process.env.VITE_FIREBASE_DATABASE_ID?.trim() ||
      appletDatabaseId ||
      '(default)',
  };
}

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
  const appName = `transak-verify-order-${projectId}`;
  const existing = getApps().find((a) => a.name === appName);
  if (existing) return existing;

  if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    try {
      const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON) as ServiceAccount & { project_id?: string };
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
  allowedProjects: string[],
  defaultProjectId: string,
): Promise<{ decoded: DecodedIdToken; projectId: string } | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;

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

async function verifyAdminAccess(params: {
  uid: string;
  email: string;
  authHeader: string;
  projectId: string;
  databaseId: string;
}): Promise<boolean> {
  const { uid, email, authHeader, projectId, databaseId } = params;
  if (email.trim().toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL) return true;

  if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    try {
      const adminApp = getOrCreateAdminApp(projectId);
      const fsDb =
        databaseId && databaseId !== '(default)' ? getFirestore(adminApp, databaseId) : getFirestore(adminApp);
      for (const col of ['admins', 'users']) {
        const snap = await fsDb.collection(col).doc(uid).get();
        if (!snap.exists) continue;
        const data = snap.data() as { role?: string; status?: string } | undefined;
        const role = (data?.role || '').toLowerCase();
        const status = (data?.status || '').toLowerCase();
        if (col === 'admins' ? (role === 'admin' || role === 'super_admin') && status === 'active' : role === 'admin' || role === 'super_admin') {
          return true;
        }
      }
    } catch {
      // Fallback to REST check below
    }
  }

  const base = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId,
  )}/databases/${encodeURIComponent(databaseId)}/documents`;

  for (const col of ['admins', 'users']) {
    try {
      const docRes = await fetch(`${base}/${col}/${encodeURIComponent(uid)}`, {
        headers: { Authorization: authHeader },
      });
      if (!docRes.ok) continue;
      const docJson = (await docRes.json().catch(() => ({}))) as {
        fields?: Record<string, { stringValue?: string }>;
      };
      const role = (docJson.fields?.role?.stringValue || '').toLowerCase();
      const status = (docJson.fields?.status?.stringValue || '').toLowerCase();
      if (col === 'admins' ? (role === 'admin' || role === 'super_admin') && status === 'active' : role === 'admin' || role === 'super_admin') {
        return true;
      }
    } catch {
      // continue
    }
  }

  return false;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST' && req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  try {
    const { allowedProjects, defaultProjectId, appletProjectId, appletDatabaseId } = getFirebaseConfigs();
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';

    const verified = await verifyBearerWithFirebaseAdmin(authHeader, allowedProjects, defaultProjectId);
    if (!verified) {
      return res.status(401).json({
        ok: false,
        error: 'Autenticação obrigatória com sessão Firebase verificada.',
      });
    }

    const rawOrderId =
      req.method === 'GET' ? String(req.query?.orderId || '').trim() : String(req.body?.orderId || '').trim();

    if (!rawOrderId || !VALID_ORDER_ID_RE.test(rawOrderId)) {
      return res.status(400).json({
        ok: false,
        error: 'Identificador da ordem Transak (orderId) inválido ou em falta.',
      });
    }

    const apiKey = process.env.VITE_TRANSAK_API_KEY?.trim();
    const apiSecret = process.env.TRANSAK_API_SECRET?.trim();
    const requestedEnv = String(
      (req.method === 'GET' ? req.query?.environment : req.body?.environment) ||
        process.env.VITE_TRANSAK_ENV ||
        'STAGING',
    ).toUpperCase();
    const isProd = requestedEnv === 'PRODUCTION';
    const environment = isProd ? 'PRODUCTION' : 'STAGING';
    const apiBaseUrl = isProd ? 'https://api.transak.com' : 'https://api-stg.transak.com';

    if (!apiKey || !apiSecret) {
      return res.status(500).json({
        ok: false,
        environment,
        error: 'Credenciais Transak (VITE_TRANSAK_API_KEY / TRANSAK_API_SECRET) não configuradas no servidor.',
      });
    }

    const tokenRes = await fetch(`${apiBaseUrl}/partners/api/v2/refresh-token`, {
      method: 'POST',
      headers: {
        ...TRANSAK_COMMON_HEADERS,
        'x-api-key': apiKey,
        'api-secret': apiSecret,
      },
      body: JSON.stringify({ apiKey }),
    });

    const tokenRawText = await tokenRes.text();
    let tokenData: { data?: { accessToken?: string }; message?: string; error?: { message?: string } } = {};
    try {
      tokenData = tokenRawText ? JSON.parse(tokenRawText) : {};
    } catch {
      tokenData = {};
    }
    const accessToken = tokenData?.data?.accessToken;

    if (!tokenRes.ok || !accessToken) {
      const exactErr =
        tokenData?.error?.message ||
        tokenData?.message ||
        tokenRawText.trim() ||
        'Falha ao autenticar na Transak.';
      return res.status(502).json({
        ok: false,
        environment,
        transakStatus: tokenRes.status,
        error: `Transak refresh-token HTTP ${tokenRes.status}: ${exactErr}`,
        transakResponse: tokenRawText || tokenData,
      });
    }

    const orderRes = await fetch(`${apiBaseUrl}/partners/api/v2/order/${encodeURIComponent(rawOrderId)}`, {
      method: 'GET',
      headers: {
        ...TRANSAK_COMMON_HEADERS,
        'access-token': accessToken,
        'x-api-key': apiKey,
      },
    });

    const orderRawText = await orderRes.text();
    let orderJson: Record<string, any> = {};
    try {
      orderJson = orderRawText ? (JSON.parse(orderRawText) as Record<string, any>) : {};
    } catch {
      orderJson = {};
    }

    if (!orderRes.ok) {
      const exactOrderErr =
        orderJson?.error?.message ||
        orderJson?.message ||
        orderRawText.trim() ||
        'Falha ao consultar ordem na Transak.';
      return res.status(orderRes.status >= 400 && orderRes.status < 500 ? orderRes.status : 502).json({
        ok: false,
        environment,
        orderId: rawOrderId,
        transakStatus: orderRes.status,
        error: `Transak HTTP ${orderRes.status}: ${exactOrderErr}`,
        transakResponse: orderRawText || orderJson,
      });
    }

    const orderData = (orderJson?.data || orderJson) as Record<string, any>;
    const orderId = String(orderData?.id || rawOrderId);
    const uid = String(orderData?.partnerCustomerId || '').trim();
    const orderStatus = String(orderData?.status || '').trim().toUpperCase();
    const cryptoCurrency = String(orderData?.cryptoCurrency || '').trim().toUpperCase();
    const cryptoAmount = Number(orderData?.cryptoAmount || 0);
    const fiatAmountUsd = Number(orderData?.fiatAmountInUsd || orderData?.fiatAmount || 0);

    const databaseId =
      verified.projectId === DEFAULT_CLIENT_PROJECT_ID
        ? '(default)'
        : verified.projectId === appletProjectId
        ? appletDatabaseId
        : process.env.FIREBASE_DATABASE_ID?.trim() || '(default)';

    const decodedEmail = (verified.decoded.email || '').trim().toLowerCase();
    const isOwner = Boolean(uid && uid === verified.decoded.uid);
    const isAdmin =
      isOwner ||
      (await verifyAdminAccess({
        uid: verified.decoded.uid,
        email: decodedEmail,
        authHeader,
        projectId: verified.projectId,
        databaseId,
      }));

    if (!isOwner && !isAdmin) {
      return res.status(403).json({
        ok: false,
        error: 'Acesso negado: esta ordem Transak não pertence à sua conta.',
      });
    }

    if (orderStatus !== 'COMPLETED') {
      return res.status(200).json({
        ok: true,
        completed: false,
        alreadyProcessed: false,
        environment,
        orderId,
        status: orderStatus || 'PENDING',
        message: `Ordem ${orderId} ainda em processamento na Transak (estado: ${orderStatus || 'PENDING'}).`,
      });
    }

    const targetUid = uid || verified.decoded.uid;
    if (!targetUid || !cryptoCurrency || !Number.isFinite(cryptoAmount) || cryptoAmount <= 0) {
      return res.status(400).json({
        ok: false,
        orderId,
        error: 'Dados da ordem concluída incompletos para crédito.',
      });
    }

    if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
      return res.status(500).json({
        ok: false,
        orderId,
        error: 'FIREBASE_SERVICE_ACCOUNT_JSON não configurado no servidor para reconciliação transacional.',
      });
    }

    const adminApp = getOrCreateAdminApp(verified.projectId);
    const adminDb =
      databaseId && databaseId !== '(default)' ? getFirestore(adminApp, databaseId) : getFirestore(adminApp);

    const txRef = adminDb.collection('transactions').doc(`transak_${orderId}`);
    const feesRef = adminDb.collection('platformSettings').doc('fees');
    const userRef = adminDb.collection('users').doc(targetUid);

    let alreadyProcessed = false;
    let resultingStatus: 'COMPLETED' | 'QUARANTINED' = 'COMPLETED';
    let quarantined = false;
    let appliedThresholdUsd = 100;
    let appliedQuarantineHours = 24;
    let recipientEmail = String(orderData?.email || (isOwner ? verified.decoded.email : '') || '').trim();
    let recipientName = 'Cliente';

    await adminDb.runTransaction(async (t) => {
      const existingTx = await t.get(txRef);
      if (existingTx.exists) {
        alreadyProcessed = true;
        const existingStatus = String(existingTx.data()?.status || 'COMPLETED').toUpperCase();
        resultingStatus = existingStatus === 'QUARANTINED' ? 'QUARANTINED' : 'COMPLETED';
        quarantined = resultingStatus === 'QUARANTINED';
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
        resultingStatus = 'QUARANTINED';
        const releaseAt = Timestamp.fromMillis(now + quarantineHours * 3600 * 1000);

        t.set(txRef, {
          userId: targetUid,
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

        t.set(adminDb.collection('auditLogs').doc(), {
          action: 'FRAUD_HOLD',
          targetUserId: targetUid,
          transactionId: `transak_${orderId}`,
          reason: `Depósito por cartão ($${fiatAmountUsd}) >= limite ($${thresholdUsd})`,
          quarantineHours,
          performedBy: 'SYSTEM_AUTO',
          createdAt: FieldValue.serverTimestamp(),
        });

        t.set(adminDb.collection('notifications').doc(), {
          userId: targetUid,
          title: 'Depósito em Verificação de Segurança',
          message: `O teu depósito de ${cryptoAmount} ${cryptoCurrency} está em quarentena preventiva por ${quarantineHours}h.`,
          read: false,
          createdAt: FieldValue.serverTimestamp(),
        });
      } else {
        quarantined = false;
        resultingStatus = 'COMPLETED';

        t.set(txRef, {
          userId: targetUid,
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

        t.set(adminDb.collection('ledgerEntries').doc(), {
          userId: targetUid,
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

    return res.status(200).json({
      ok: true,
      completed: true,
      alreadyProcessed,
      environment,
      orderId,
      status: resultingStatus,
      quarantined,
      asset: cryptoCurrency,
      amount: cryptoAmount,
      fiatAmountUsd,
      message: alreadyProcessed
        ? `Ordem ${orderId} já se encontrava processada (${resultingStatus}).`
        : quarantined
        ? `Ordem ${orderId} concluída e colocada em quarentena preventiva.`
        : `Ordem ${orderId} concluída e creditada com sucesso (${cryptoAmount} ${cryptoCurrency}).`,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro interno ao verificar ordem Transak.';
    return res.status(500).json({ ok: false, error: message });
  }
}
