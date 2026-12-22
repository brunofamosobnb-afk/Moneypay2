/**
 * Internal double-entry ledger validation engine.
 * Guarantees:
 * - Strict balanced entries: sum(debits) === sum(credits) per operation & currency (within integer micro-units)
 * - Unique operation ID & idempotency guard (prevents double credits / duplicate legs)
 * - Non-negative user wallet balance invariant
 * - Explicit lifecycle state machine: pending -> processing -> confirmed -> completed (plus rejected / cancelled / refunded)
 */

export type LedgerState =
  | 'pending'
  | 'processing'
  | 'confirmed'
  | 'completed'
  | 'rejected'
  | 'cancelled'
  | 'refunded';

export type LedgerDirection = 'debit' | 'credit';

export interface LedgerLeg {
  accountCode: string; // e.g., user:{uid}:USDT, fee:revenue:USDT, clearing:bitgo:USDT
  direction: LedgerDirection;
  currency: string;
  amount: number;
  currentBalanceBefore?: number; // If provided for user:* accounts, enforces non-negative invariant
}

export interface DoubleEntryOperation {
  operationId: string;
  externalRef?: string;
  userId: string;
  type:
    | 'deposit'
    | 'withdrawal'
    | 'conversion'
    | 'buy'
    | 'sell'
    | 'commission'
    | 'network_fee'
    | 'refund'
    | 'internal_transfer'
    | 'p2p_escrow_hold'
    | 'p2p_escrow_release'
    | 'p2p_escrow_cancel'
    | 'p2p_fee';
  provider: string;
  origin: string;
  destination: string;
  feeAmount?: number;
  fxRateApplied?: number;
  state: LedgerState;
  timestamp: string;
  legs: LedgerLeg[];
}

export interface LedgerValidationResult {
  valid: boolean;
  operationId: string;
  errors: string[];
  totalsByCurrency: Record<string, { debitMicros: number; creditMicros: number; balanced: boolean }>;
  idempotencyKey: string;
  duplicateBlocked: boolean;
}

const VALID_STATES: LedgerState[] = [
  'pending',
  'processing',
  'confirmed',
  'completed',
  'rejected',
  'cancelled',
  'refunded',
];

const ALLOWED_STATE_TRANSITIONS: Record<LedgerState, LedgerState[]> = {
  pending: ['processing', 'confirmed', 'rejected', 'cancelled'],
  processing: ['confirmed', 'completed', 'rejected', 'cancelled', 'refunded'],
  confirmed: ['completed', 'refunded'],
  completed: ['refunded'],
  rejected: [],
  cancelled: [],
  refunded: [],
};

// In-memory idempotency guard for server-side validation endpoints
const seenLedgerKeys = new Set<string>();
const SCALE = 1_000_000; // 6 decimal micro-units avoids floating-point drift

function toMicros(value: number): number {
  return Math.round(value * SCALE);
}

export function canTransitionLedgerState(from: LedgerState, to: LedgerState): boolean {
  return (ALLOWED_STATE_TRANSITIONS[from] || []).includes(to);
}

export function validateDoubleEntryOperation(
  op: DoubleEntryOperation,
  options?: { recordIdempotency?: boolean },
): LedgerValidationResult {
  const errors: string[] = [];
  const totalsByCurrency: Record<string, { debitMicros: number; creditMicros: number; balanced: boolean }> = {};

  const operationId = String(op?.operationId || '').trim();
  if (!operationId || operationId.length < 6) {
    errors.push('operationId único obrigatório (mínimo 6 caracteres).');
  }
  if (!op?.userId || !String(op.userId).trim()) {
    errors.push('userId obrigatório para trilha de auditoria.');
  }
  if (!VALID_STATES.includes(op?.state)) {
    errors.push(`Estado inválido: "${String(op?.state)}". Permitidos: ${VALID_STATES.join(', ')}.`);
  }
  if (!Array.isArray(op?.legs) || op.legs.length < 2) {
    errors.push('Um lançamento de dupla entrada exige no mínimo 2 pernas (débito e crédito).');
  }

  const externalRef = String(op?.externalRef || '').trim();
  const idempotencyKey = externalRef
    ? `ledger:${op.provider || 'internal'}:${externalRef}:${op.type}`
    : `ledger:${operationId}`;

  let duplicateBlocked = false;
  if (options?.recordIdempotency && seenLedgerKeys.has(idempotencyKey)) {
    duplicateBlocked = true;
    errors.push(`Operação duplicada bloqueada por idempotência (${idempotencyKey}).`);
  }

  if (Array.isArray(op?.legs)) {
    for (const [idx, leg] of op.legs.entries()) {
      const currency = String(leg?.currency || '').trim().toUpperCase();
      const amount = Number(leg?.amount);
      if (!leg?.accountCode || !String(leg.accountCode).trim()) {
        errors.push(`Perna #${idx + 1}: accountCode obrigatório.`);
      }
      if (leg?.direction !== 'debit' && leg?.direction !== 'credit') {
        errors.push(`Perna #${idx + 1}: direção inválida (use "debit" ou "credit").`);
      }
      if (!currency) {
        errors.push(`Perna #${idx + 1}: moeda/ativo obrigatório.`);
      }
      if (!Number.isFinite(amount) || amount <= 0) {
        errors.push(`Perna #${idx + 1}: montante deve ser positivo.`);
        continue;
      }

      const micros = toMicros(amount);
      if (!totalsByCurrency[currency]) {
        totalsByCurrency[currency] = { debitMicros: 0, creditMicros: 0, balanced: false };
      }
      if (leg.direction === 'debit') {
        totalsByCurrency[currency].debitMicros += micros;
        // Enforce non-negative balance invariant for customer wallet accounts
        if (
          String(leg.accountCode).startsWith('user:') &&
          typeof leg.currentBalanceBefore === 'number' &&
          Number.isFinite(leg.currentBalanceBefore)
        ) {
          const afterMicros = toMicros(leg.currentBalanceBefore) - micros;
          if (afterMicros < 0) {
            errors.push(
              `Saldo insuficiente em ${leg.accountCode}: saldo atual ${leg.currentBalanceBefore} ${currency} não cobre débito de ${amount} ${currency} (saldo negativo proibido).`,
            );
          }
        }
      } else {
        totalsByCurrency[currency].creditMicros += micros;
      }
    }
  }

  for (const [currency, totals] of Object.entries(totalsByCurrency)) {
    totals.balanced = totals.debitMicros === totals.creditMicros;
    if (!totals.balanced) {
      errors.push(
        `Lançamento desequilibrado em ${currency}: débitos=${(totals.debitMicros / SCALE).toFixed(6)} != créditos=${(totals.creditMicros / SCALE).toFixed(6)}.`,
      );
    }
  }

  const valid = errors.length === 0;
  if (valid && options?.recordIdempotency) {
    seenLedgerKeys.add(idempotencyKey);
  }

  return {
    valid,
    operationId,
    errors,
    totalsByCurrency,
    idempotencyKey,
    duplicateBlocked,
  };
}
