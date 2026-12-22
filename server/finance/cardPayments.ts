import crypto from 'crypto';
import { markAndCheckWebhookReplay } from '../custody/security.js';

/**
 * Visa & Mastercard (3DS2) wallet funding backend contract.
 * - ZERO raw PAN / CVV / track data allowed anywhere on this server.
 * - Fail-closed: NEVER simulates approved charges or wallet credits when PSP credentials are missing.
 * - Implements fee/net quoting, 10-step 3DS2 lifecycle contract, HMAC webhook verification,
 *   refund/cancel transitions, and idempotency guards.
 */

export type CardBrand = 'visa' | 'mastercard';

export type CardPaymentState =
  | 'quoted'
  | 'awaiting_3ds'
  | 'authorized'
  | 'captured'
  | 'confirmed'
  | 'rejected'
  | 'cancelled'
  | 'refunded'
  | 'chargeback_hold';

export interface CardGatewayReadiness {
  configured: boolean;
  secretKeyConfigured: boolean;
  webhookSecretConfigured: boolean;
  provider: string | null;
  environment: 'sandbox' | 'production';
  status: 'active' | 'pending_integration' | 'awaiting_external_approval';
  statusLabel: string;
  missingEnvVars: string[];
  pspEvaluation: {
    wipayAngola: {
      url: string;
      supportsMulticaixaExpress: boolean;
      supportsLocalMobileMoney: boolean;
      supportsInternationalVisaMastercard: false;
      supportsCryptoWalletFunding: false;
      verdict: string;
    };
    recommendedPath: string[];
  };
  flowSteps3ds2: string[];
}

export interface CardQuoteResult {
  ok: boolean;
  quoteId: string;
  brand: CardBrand;
  currency: 'EUR' | 'USD' | 'AOA';
  grossAmount: number;
  feePct: number;
  feeAmount: number;
  netCredited: number;
  totalToCharge: number;
  expiresAt: string;
  pspConfigured: boolean;
  note: string;
  error?: string;
}

const FORBIDDEN_CARD_KEYS = [
  'pan',
  'cardnumber',
  'card_number',
  'number',
  'cvv',
  'cvc',
  'cvv2',
  'securitycode',
  'security_code',
  'expiry',
  'expirymonth',
  'expiryyear',
  'exp_month',
  'exp_year',
  'trackdata',
  'track_data',
  'pin',
];

const CARD_ALLOWED_TRANSITIONS: Record<CardPaymentState, CardPaymentState[]> = {
  quoted: ['awaiting_3ds', 'cancelled', 'rejected'],
  awaiting_3ds: ['authorized', 'rejected', 'cancelled'],
  authorized: ['captured', 'cancelled', 'rejected'],
  captured: ['confirmed', 'refunded', 'chargeback_hold'],
  confirmed: ['refunded', 'chargeback_hold'],
  rejected: [],
  cancelled: [],
  refunded: [],
  chargeback_hold: ['refunded', 'confirmed'],
};

const processedIdempotencyKeys = new Map<string, number>();

export function canTransitionCardPayment(from: CardPaymentState, to: CardPaymentState): boolean {
  return (CARD_ALLOWED_TRANSITIONS[from] || []).includes(to);
}

/**
 * Recursively scans request payloads to reject ANY raw PAN, CVV, expiry, or track data.
 * Only tokenized card references (`pspToken`, `brand`, `last4`) may ever reach the backend.
 */
export function rejectSensitiveCardData(payload: unknown): { safe: boolean; forbiddenField?: string } {
  if (!payload || typeof payload !== 'object') return { safe: true };
  if (Array.isArray(payload)) {
    for (const item of payload) {
      const check = rejectSensitiveCardData(item);
      if (!check.safe) return check;
    }
    return { safe: true };
  }
  for (const [rawKey, value] of Object.entries(payload as Record<string, unknown>)) {
    const key = rawKey.toLowerCase().replace(/[^a-z0-9_]/g, '');
    if (FORBIDDEN_CARD_KEYS.includes(key)) {
      return { safe: false, forbiddenField: rawKey };
    }
    if (typeof value === 'string') {
      const digits = value.replace(/[\s-]/g, '');
      // Catch raw 13–19 digit PAN smuggled under an arbitrary field name
      if (/^(?:4\d{12}(?:\d{3})?|5[1-5]\d{14}|2(?:22[1-9]|2[3-9]\d|[3-6]\d{2}|7[01]\d|720)\d{12})$/.test(digits)) {
        return { safe: false, forbiddenField: `${rawKey} (padrão PAN detetado)` };
      }
    } else if (typeof value === 'object' && value !== null) {
      const nested = rejectSensitiveCardData(value);
      if (!nested.safe) return nested;
    }
  }
  return { safe: true };
}

export function getCardGatewayReadiness(environment: 'sandbox' | 'production' = 'sandbox'): CardGatewayReadiness {
  const secretKey = process.env.CARD_GATEWAY_SECRET_KEY?.trim() || '';
  const webhookSecret = process.env.CARD_GATEWAY_WEBHOOK_SECRET?.trim() || '';
  const provider = process.env.CARD_GATEWAY_PROVIDER?.trim() || null;
  const missingEnvVars: string[] = [];
  if (!secretKey) missingEnvVars.push('CARD_GATEWAY_SECRET_KEY');
  if (!webhookSecret) missingEnvVars.push('CARD_GATEWAY_WEBHOOK_SECRET');

  const configured = Boolean(secretKey && webhookSecret);
  return {
    configured,
    secretKeyConfigured: Boolean(secretKey),
    webhookSecretConfigured: Boolean(webhookSecret),
    provider,
    environment,
    status: configured ? 'active' : 'awaiting_external_approval',
    statusLabel: configured ? 'Credenciais presentes' : 'Aguardando aprovação externa',
    missingEnvVars,
    pspEvaluation: {
      wipayAngola: {
        url: 'https://wipay.ao',
        supportsMulticaixaExpress: true,
        supportsLocalMobileMoney: true,
        supportsInternationalVisaMastercard: false,
        supportsCryptoWalletFunding: false,
        verdict:
          'WiPay Angola foca-se em pagamentos locais (Multicaixa/Express, é-Kwanza, Unitel Money, Afrimoney, PayPay). Não fornece acquiring internacional Visa/Mastercard nem aprovação declarada para carregamento de carteiras com conversão cripto.',
      },
      recommendedPath: [
        'Para Angola (AOA): integrar adquirente bancário local licenciado / rede EMIS GPO (ou WiPay Angola exclusivamente para recargas locais AOA em moeda fiduciária).',
        'Para Visa/Mastercard internacional + 3DS2 com elegibilidade crypto/on-ramp: contratar PSP/on-ramp licenciado com aprovação explícita MCC 6051/6012 (ex.: Adyen, Checkout.com, MoonPay/Ramp/Transak/Banxa) via sociedade elegível na UE/Reino Unido.',
      ],
    },
    flowSteps3ds2: [
      '1. Cotação com montante, taxa fixa 3% e total a cobrar no servidor',
      '2. Tokenização no iframe/SDK PCI-DSS do adquirente (zero PAN/CVV no servidor)',
      '3. Criação de tentativa com idempotencyKey única',
      '4. Autenticação obrigatória 3D Secure 2 (challenge/frictionless)',
      '5. Verificação de resultado 3DS2 e autorização do emissor',
      '6. Captura (auth/capture) após validação antifraude e limites KYC',
      '7. Receção de webhook assinado (HMAC-SHA256 + anti-replay)',
      '8. Lançamento duplo equilibrado no ledger interno (pending -> confirmed)',
      '9. Crédito único atómico na carteira do cliente',
      '10. Suporte a estorno/reembolso/cancelamento com trilha de auditoria',
    ],
  };
}

export function buildCardFundingQuote(params: {
  brand: string;
  currency: string;
  amount: number;
  feePct?: number;
}): CardQuoteResult {
  const brandNorm = String(params.brand || '').trim().toLowerCase();
  const brand: CardBrand = brandNorm === 'mastercard' ? 'mastercard' : 'visa';
  const currencyRaw = String(params.currency || 'EUR').trim().toUpperCase();
  const currency: 'EUR' | 'USD' | 'AOA' =
    currencyRaw === 'USD' ? 'USD' : currencyRaw === 'AOA' ? 'AOA' : 'EUR';
  const grossAmount = Number(params.amount);
  const feePct = Number.isFinite(params.feePct) && (params.feePct as number) >= 0 ? Number(params.feePct) : 3.0;
  const quoteId = `cq_${Date.now()}_${crypto.randomBytes(5).toString('hex')}`;
  const readiness = getCardGatewayReadiness();

  const limits =
    currency === 'AOA'
      ? { min: 8000, max: 15_000_000 }
      : { min: 8, max: 15_000 };

  if (!Number.isFinite(grossAmount) || grossAmount < limits.min || grossAmount > limits.max) {
    return {
      ok: false,
      quoteId,
      brand,
      currency,
      grossAmount: 0,
      feePct,
      feeAmount: 0,
      netCredited: 0,
      totalToCharge: 0,
      expiresAt: new Date(Date.now() + 45_000).toISOString(),
      pspConfigured: readiness.configured,
      note: 'Valor fora dos limites permitidos.',
      error: `Montante inválido para ${currency}. Limites: ${limits.min.toLocaleString('pt-PT')} – ${limits.max.toLocaleString('pt-PT')} ${currency}.`,
    };
  }

  const feeAmount = Number(((grossAmount * feePct) / 100).toFixed(2));
  const totalToCharge = Number((grossAmount + feeAmount).toFixed(2));
  return {
    ok: true,
    quoteId,
    brand,
    currency,
    grossAmount: Number(grossAmount.toFixed(2)),
    feePct,
    feeAmount,
    netCredited: Number(grossAmount.toFixed(2)),
    totalToCharge,
    expiresAt: new Date(Date.now() + 45_000).toISOString(),
    pspConfigured: readiness.configured,
    note: readiness.configured
      ? 'Cotação calculada. Pronto para iniciar sessão 3DS2 no adquirente.'
      : 'Cobrança real bloqueada: adquirente Visa/Mastercard 3DS2 ainda não aprovado/configurado no servidor.',
  };
}

export function initiateCardPaymentFailClosed(params: {
  userId: string;
  idempotencyKey: string;
  brand: string;
  currency: string;
  amount: number;
  pspToken?: string;
}): {
  ok: boolean;
  httpStatus: number;
  code: string;
  state?: CardPaymentState;
  error?: string;
  missingEnvVars?: string[];
  pspReadiness: CardGatewayReadiness;
} {
  const readiness = getCardGatewayReadiness();
  const key = String(params.idempotencyKey || '').trim();
  if (!key || key.length < 8) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'missing_idempotency_key',
      error: 'idempotencyKey obrigatória (mínimo 8 caracteres) para evitar cobranças duplicadas.',
      pspReadiness: readiness,
    };
  }

  const existing = processedIdempotencyKeys.get(key);
  if (existing && Date.now() - existing < 10 * 60_000) {
    return {
      ok: false,
      httpStatus: 409,
      code: 'duplicate_payment_attempt',
      error: 'Tentativa duplicada bloqueada pela proteção de idempotência.',
      pspReadiness: readiness,
    };
  }

  if (!readiness.configured) {
    return {
      ok: false,
      httpStatus: 503,
      code: 'awaiting_psp_approval',
      error:
        'Nenhum adquirente Visa/Mastercard 3DS2 está aprovado e configurado no servidor. Nenhuma cobrança foi simulada nem creditada.',
      missingEnvVars: readiness.missingEnvVars,
      pspReadiness: readiness,
    };
  }

  if (!params.pspToken || !String(params.pspToken).startsWith('tok_')) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'psp_token_required',
      error: 'Tokenização obrigatória via SDK do adquirente (campo pspToken). Dados brutos de cartão nunca são aceites.',
      pspReadiness: readiness,
    };
  }

  processedIdempotencyKeys.set(key, Date.now());
  return {
    ok: false,
    httpStatus: 501,
    code: 'psp_adapter_pending_certification',
    state: 'awaiting_3ds',
    error: 'Credenciais detetadas, mas o adaptador HTTP específico do PSP contratado ainda aguarda certificação 3DS2.',
    pspReadiness: readiness,
  };
}

export function verifyCardWebhookSignature(params: {
  rawBody: Buffer;
  signatureHeader: string | string[] | undefined;
  eventId: string;
}): { valid: boolean; httpStatus: number; code: string; reason: string } {
  const secret = process.env.CARD_GATEWAY_WEBHOOK_SECRET?.trim();
  if (!secret) {
    return {
      valid: false,
      httpStatus: 401,
      code: 'webhook_secret_not_configured',
      reason: 'CARD_GATEWAY_WEBHOOK_SECRET ausente no servidor. Webhook recusado (fail-closed).',
    };
  }
  const providedRaw = Array.isArray(params.signatureHeader)
    ? params.signatureHeader[0]
    : params.signatureHeader || '';
  const provided = providedRaw.trim().replace(/^sha256=/i, '');
  if (!/^[a-fA-F0-9]{64}$/.test(provided)) {
    return {
      valid: false,
      httpStatus: 401,
      code: 'invalid_signature_format',
      reason: 'Assinatura HMAC-SHA256 ausente ou em formato inválido.',
    };
  }

  const expected = crypto.createHmac('sha256', secret).update(params.rawBody).digest('hex');
  const match = crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(provided, 'hex'));
  if (!match) {
    return {
      valid: false,
      httpStatus: 401,
      code: 'signature_mismatch',
      reason: 'Assinatura HMAC-SHA256 do webhook de cartões inválida.',
    };
  }

  const eventKey = `card_wh:${String(params.eventId || '').trim()}`;
  if (!params.eventId || markAndCheckWebhookReplay(eventKey)) {
    return {
      valid: false,
      httpStatus: 409,
      code: 'replay_detected',
      reason: 'Evento de webhook duplicado ou sem identificador único.',
    };
  }

  return {
    valid: true,
    httpStatus: 202,
    code: 'verified',
    reason: 'Assinatura e proteção anti-replay validadas.',
  };
}
