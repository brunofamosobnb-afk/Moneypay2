import type { AppNotification, TransactionRecord } from '../types';

/**
 * Safely converts Firestore Timestamps, serialized { seconds } objects, Dates,
 * ISO strings, or numeric epochs into milliseconds since Unix epoch (0 if invalid).
 */
export function getTimestampMs(value: unknown): number {
  if (!value) return 0;
  if (value instanceof Date) {
    const t = value.getTime();
    return Number.isFinite(t) ? t : 0;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof value === 'object') {
    const obj = value as {
      toMillis?: () => number;
      toDate?: () => Date;
      seconds?: number;
      _seconds?: number;
    };
    if (typeof obj.toMillis === 'function') {
      try {
        const ms = obj.toMillis();
        return Number.isFinite(ms) ? ms : 0;
      } catch {
        return 0;
      }
    }
    if (typeof obj.toDate === 'function') {
      try {
        const ms = obj.toDate().getTime();
        return Number.isFinite(ms) ? ms : 0;
      } catch {
        return 0;
      }
    }
    const sec = typeof obj.seconds === 'number' ? obj.seconds : obj._seconds;
    if (typeof sec === 'number' && Number.isFinite(sec)) {
      return sec * 1000;
    }
  }
  return 0;
}

export function safeString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : value === null || value === undefined ? fallback : String(value);
}

/**
 * Normalizes a Firestore transaction document so legacy/incomplete records never
 * crash UI views that read `.reference`, `.ownerName`, `.ownerEmail`, or `.method`.
 */
export function normalizeTransactionRecord(
  docId: string,
  raw: Record<string, unknown> | undefined,
): TransactionRecord {
  const data = raw || {};
  const id = safeString(data.id, docId).trim() || docId;
  const externalOrderId = typeof data.externalOrderId === 'string' ? data.externalOrderId.trim() : undefined;
  const isMoonPay =
    safeString(data.provider).toUpperCase() === 'MOONPAY' ||
    safeString(data.channel).toUpperCase() === 'MOONPAY_CARD' ||
    docId.startsWith('moonpay_') ||
    id.startsWith('moonpay_');
  const reference =
    safeString(data.reference).trim() ||
    (externalOrderId ? `${isMoonPay ? 'moonpay' : 'transak'}_${externalOrderId}` : '') ||
    id;

  return {
    ...(data as unknown as TransactionRecord),
    id,
    ownerId: safeString(data.ownerId || data.userId),
    ownerName: safeString(data.ownerName, 'Cliente'),
    ownerEmail: safeString(data.ownerEmail),
    method: safeString(data.method, 'unknown'),
    reference,
    ...(externalOrderId ? { externalOrderId } : {}),
    amountAoa: Number.isFinite(Number(data.amountAoa)) ? Number(data.amountAoa) : 0,
    amountUsdt: Number.isFinite(Number(data.amountUsdt)) ? Number(data.amountUsdt) : 0,
    grossUsdt: Number.isFinite(Number(data.grossUsdt)) ? Number(data.grossUsdt) : 0,
    rateApplied: Number.isFinite(Number(data.rateApplied)) ? Number(data.rateApplied) : 0,
    feeAoa: Number.isFinite(Number(data.feeAoa)) ? Number(data.feeAoa) : 0,
    feeUsdt: Number.isFinite(Number(data.feeUsdt)) ? Number(data.feeUsdt) : 0,
    netAmount: Number.isFinite(Number(data.netAmount)) ? Number(data.netAmount) : 0,
    idempotencyKey: safeString(data.idempotencyKey, id),
    status: (safeString(data.status, 'pending').toLowerCase() as TransactionRecord['status']),
  };
}

/**
 * Normalizes a Firestore notification document for full compatibility with both
 * legacy minimal docs and enriched Transak/provider notifications.
 */
export function normalizeNotificationRecord(
  docId: string,
  raw: Record<string, unknown> | undefined,
  fallbackOwnerId = '',
): AppNotification {
  const data = raw || {};
  const id = safeString(data.id, docId).trim() || docId;
  const validCategories = new Set([
    'deposit',
    'conversion',
    'withdrawal',
    'refund',
    'security',
    'system',
    'card',
  ]);
  const rawCat = safeString(data.category, 'system');
  const category = (validCategories.has(rawCat) ? rawCat : 'system') as AppNotification['category'];

  return {
    ...(data as unknown as AppNotification),
    id,
    ownerId: safeString(data.ownerId || data.userId, fallbackOwnerId),
    title: safeString(data.title, 'Notificação').trim() || 'Notificação',
    message: safeString(data.message),
    category,
    read: Boolean(data.read),
    ...(typeof data.transactionId === 'string' && data.transactionId.trim()
      ? { transactionId: data.transactionId.trim() }
      : {}),
    ...(typeof data.orderId === 'string' && data.orderId.trim()
      ? { orderId: data.orderId.trim() }
      : {}),
    ...(typeof data.reference === 'string' && data.reference.trim()
      ? { reference: data.reference.trim() }
      : {}),
  };
}

export function isTransakTransaction(
  tx: Partial<Pick<TransactionRecord, 'provider' | 'reference' | 'id' | 'externalOrderId' | 'channel'>>,
): boolean {
  const provider = safeString(tx.provider).toUpperCase();
  const ref = safeString(tx.reference);
  const id = safeString(tx.id);
  const channel = safeString(tx.channel).toUpperCase();
  return (
    provider === 'TRANSAK' ||
    channel === 'TRANSAK_CARD' ||
    ref.startsWith('transak_') ||
    id.startsWith('transak_')
  );
}

export function getTransakOrderIdFromTx(
  tx: Partial<Pick<TransactionRecord, 'externalOrderId' | 'reference' | 'id'>>,
): string {
  const ext = safeString(tx.externalOrderId).trim();
  if (ext) return ext;
  const ref = safeString(tx.reference).trim();
  if (ref.startsWith('transak_')) return ref.slice('transak_'.length).trim();
  const id = safeString(tx.id).trim();
  if (id.startsWith('transak_')) return id.slice('transak_'.length).trim();
  return '';
}

export function isMoonPayTransaction(
  tx: Partial<Pick<TransactionRecord, 'provider' | 'reference' | 'id' | 'externalOrderId' | 'channel'>>,
): boolean {
  const provider = safeString(tx.provider).toUpperCase();
  const ref = safeString(tx.reference);
  const id = safeString(tx.id);
  const channel = safeString(tx.channel).toUpperCase();
  return (
    provider === 'MOONPAY' ||
    channel === 'MOONPAY_CARD' ||
    ref.startsWith('moonpay_') ||
    id.startsWith('moonpay_')
  );
}

export function getMoonPayOrderIdFromTx(
  tx: Partial<Pick<TransactionRecord, 'externalOrderId' | 'reference' | 'id'>>,
): string {
  const ext = safeString(tx.externalOrderId).trim();
  if (ext) return ext;
  const ref = safeString(tx.reference).trim();
  if (ref.startsWith('moonpay_')) return ref.slice('moonpay_'.length).trim();
  const id = safeString(tx.id).trim();
  if (id.startsWith('moonpay_')) return id.slice('moonpay_'.length).trim();
  return '';
}

