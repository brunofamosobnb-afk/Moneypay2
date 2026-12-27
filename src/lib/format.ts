import { CryptoCode, ExchangeConfig, TransactionRecord } from '../types';
import { findCurrency } from './isoCurrencies';

export function formatAOA(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `${new Intl.NumberFormat('pt-AO', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe)} Kz`;
}

export function formatFiat(amount: number, code: string): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const upper = code.toUpperCase();
  if (upper === 'AOA') return formatAOA(safe);
  const digits = upper === 'JPY' || upper === 'KRW' || upper === 'VND' ? 0 : 2;
  return `${new Intl.NumberFormat('pt-PT', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(safe)} ${upper}`;
}

export function formatUSDT(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `${new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe)} USDT`;
}

export function formatCrypto(amount: number, code: CryptoCode): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const maxDigits = code === 'BTC' || code === 'ETH' ? 6 : code === 'SOL' || code === 'BNB' ? 4 : 2;
  const minDigits = code === 'BTC' || code === 'ETH' ? 4 : code === 'SOL' || code === 'BNB' ? 2 : 2;
  return `${new Intl.NumberFormat('en-US', {
    minimumFractionDigits: minDigits,
    maximumFractionDigits: maxDigits,
  }).format(safe)} ${code}`;
}

export function formatRate(rate: number, code = 'AOA'): string {
  const safe = Number.isFinite(rate) ? rate : 0;
  return `${new Intl.NumberFormat('pt-PT', {
    minimumFractionDigits: safe >= 100 ? 0 : 2,
    maximumFractionDigits: safe >= 10 ? 2 : 4,
  }).format(safe)} ${code}`;
}

export function getCryptoUsdPrice(crypto: CryptoCode, config: ExchangeConfig): number {
  switch (crypto) {
    case 'USDT':
      return 1;
    case 'USDC':
      return config.usdcPriceUsd || 1;
    case 'BTC':
      return config.btcPriceUsd || 95000;
    case 'ETH':
      return config.ethPriceUsd || 3250;
    case 'SOL':
      return config.solPriceUsd || 195;
    case 'BNB':
      return config.bnbPriceUsd || 680;
    case 'TRX':
      return config.trxPriceUsd || 0.25;
    case 'XRP':
      return config.xrpPriceUsd || 2.35;
    default:
      return 1;
  }
}

/**
 * Computes unit price of 1 unit of `crypto` expressed in `fiatCode`,
 * applying the platform's configured sell/buy spread accurately.
 */
export function getCryptoPriceInFiat(
  crypto: CryptoCode,
  fiatCode: string,
  config: ExchangeConfig,
  side: 'buy' | 'sell' = 'buy',
): number {
  const cryptoUsd = getCryptoUsdPrice(crypto, config);

  const upper = fiatCode.toUpperCase();
  let fiatPerUsd = 1;
  if (upper === 'AOA') {
    fiatPerUsd = side === 'buy' ? config.sellRateAoa : config.buyRateAoa;
    return Number((cryptoUsd * fiatPerUsd).toFixed(4));
  }
  if (upper === 'EUR') {
    fiatPerUsd = config.eurPerUsd || 0.92;
  } else if (upper === 'GBP') {
    fiatPerUsd = config.gbpPerUsd || 0.79;
  } else if (upper === 'USD') {
    fiatPerUsd = 1;
  } else {
    fiatPerUsd = findCurrency(upper).refPerUsd;
  }

  const spreadPct =
    config.marginType === 'percent'
      ? config.percentMargin
      : config.buyRateAoa > 0
      ? ((config.sellRateAoa - config.buyRateAoa) / config.buyRateAoa) * 100
      : 1.2;
  const factor = side === 'buy' ? 1 + Math.max(0, spreadPct) / 100 : Math.max(0.5, 1 - Math.max(0, spreadPct) / 200);
  return Number((cryptoUsd * fiatPerUsd * factor).toFixed(upper === 'JPY' || upper === 'KRW' ? 0 : 4));
}

export function getMarginPct(config: ExchangeConfig): number {
  if (config.marginType === 'percent') return config.percentMargin;
  if (config.buyRateAoa <= 0) return 0;
  return Number((((config.sellRateAoa - config.buyRateAoa) / config.buyRateAoa) * 100).toFixed(2));
}

export interface PurchaseLimits {
  min: number;
  max: number;
  currency: string;
  label: string;
}

/**
 * Mandatory purchase limits per operation:
 * EUR: 8 € – 15.000 €
 * USD: 8 USD – 15.000 USD
 * AOA: 8.000 Kz – 15.000.000 Kz
 * For other currencies / crypto, equivalent limits are derived from USD 8 – 15.000.
 */
export function getPurchaseLimits(currency: string, config: ExchangeConfig): PurchaseLimits {
  const upper = currency.toUpperCase();
  if (upper === 'EUR') {
    const min = config.minPurchaseEur ?? 8;
    const max = config.maxPurchaseEur ?? 15000;
    return { min, max, currency: 'EUR', label: `${min} € – ${max.toLocaleString('pt-PT')} €` };
  }
  if (upper === 'USD') {
    const min = config.minPurchaseUsd ?? 8;
    const max = config.maxPurchaseUsd ?? 15000;
    return { min, max, currency: 'USD', label: `${min} USD – ${max.toLocaleString('pt-PT')} USD` };
  }
  if (upper === 'AOA') {
    const min = config.minDepositAoa ?? 8000;
    const max = config.maxDepositAoa ?? 15000000;
    return { min, max, currency: 'AOA', label: `${min.toLocaleString('pt-PT')} Kz – ${max.toLocaleString('pt-PT')} Kz` };
  }
  if (upper === 'USDT' || upper === 'USDC') {
    const min = config.minPurchaseUsd ?? 8;
    const max = config.maxPurchaseUsd ?? 15000;
    return { min, max, currency: upper, label: `${min} ${upper} – ${max.toLocaleString('pt-PT')} ${upper}` };
  }
  if (upper === 'BTC' || upper === 'ETH' || upper === 'SOL' || upper === 'BNB' || upper === 'TRX' || upper === 'XRP') {
    const usdPrice = getCryptoUsdPrice(upper as CryptoCode, config);
    const digits = upper === 'BTC' || upper === 'ETH' ? 5 : upper === 'SOL' || upper === 'BNB' ? 3 : 2;
    const min = Number(((config.minPurchaseUsd ?? 8) / usdPrice).toFixed(digits));
    const max = Number(((config.maxPurchaseUsd ?? 15000) / usdPrice).toFixed(digits));
    return { min, max, currency: upper, label: `${min} ${upper} – ${max} ${upper}` };
  }
  const ref = findCurrency(upper).refPerUsd || 1;
  const min = Math.max(1, Number(((config.minPurchaseUsd ?? 8) * ref).toFixed(upper === 'JPY' ? 0 : 2)));
  const max = Math.max(min, Number(((config.maxPurchaseUsd ?? 15000) * ref).toFixed(upper === 'JPY' ? 0 : 2)));
  return {
    min,
    max,
    currency: upper,
    label: `${min.toLocaleString('pt-PT')} ${upper} – ${max.toLocaleString('pt-PT')} ${upper}`,
  };
}

export interface PurchaseBreakdown {
  purchaseAmount: number;
  feePct: number;
  feeAmount: number;
  totalToPay: number;
  finalCredited: number;
}

/**
 * Uniform fixed 3% service fee applied on top of purchase amount (no double charging).
 * Explicitly exposes:
 * (1) Valor da compra
 * (2) Taxa de serviço de 3%
 * (3) Total a pagar
 * (4) Valor final creditado na carteira
 */
export function calculatePurchaseBreakdown(amount: number, feePct = 3, decimals = 2): PurchaseBreakdown {
  const safe = Number.isFinite(amount) && amount > 0 ? amount : 0;
  const pct = Number.isFinite(feePct) && feePct >= 0 ? feePct : 3;
  const feeAmount = Number(((safe * pct) / 100).toFixed(decimals));
  const totalToPay = Number((safe + feeAmount).toFixed(decimals));
  const finalCredited = Number(safe.toFixed(decimals));
  return {
    purchaseAmount: Number(safe.toFixed(decimals)),
    feePct: pct,
    feeAmount,
    totalToPay,
    finalCredited,
  };
}

export function getCrossRate(
  fromCode: string,
  toCode: string,
  config: ExchangeConfig,
): number {
  const from = fromCode.toUpperCase();
  const to = toCode.toUpperCase();
  if (from === to) return 1;
  const toUsd = (code: string): number => {
    if (code === 'USD' || code === 'USDT') return 1;
    if (code === 'USDT' || code === 'USDC' || code === 'BTC' || code === 'ETH' || code === 'SOL' || code === 'BNB' || code === 'TRX' || code === 'XRP') {
      return getCryptoUsdPrice(code as CryptoCode, config);
    }
    if (code === 'EUR') return 1 / (config.eurPerUsd || 0.92);
    if (code === 'GBP') return 1 / (config.gbpPerUsd || 0.79);
    if (code === 'AOA') return 1 / ((config.buyRateAoa + config.sellRateAoa) / 2 || 960);
    return 1 / (findCurrency(code).refPerUsd || 1);
  };
  const usdValue = toUsd(from);
  const targetUsd = toUsd(to);
  if (targetUsd <= 0) return 0;
  return Number((usdValue / targetUsd).toFixed(to === 'ETH' ? 8 : 6));
}

export function downloadTransactionReceipt(tx: TransactionRecord): void {
  const lines = [
    '================================================',
    '           MONEY PAY — COMPROVATIVO             ',
    '  O teu dinheiro, as tuas moedas, a tua liberdade',
    '================================================',
    '',
    `ID da Operação:     ${tx.id}`,
    `Referência:         ${tx.reference}`,
    `Tipo:               ${txTypeLabelPt(tx.type)}`,
    `Estado:             ${statusLabelPt(tx.status)}`,
    `Ambiente:           ${tx.environment === 'production' ? 'Produção' : 'Demonstração'}`,
    `Data / Hora:        ${formatDateTime(tx.createdAt)}`,
    `Cliente:            ${tx.ownerName} (${tx.ownerEmail})`,
    '',
    '--- Detalhes Financeiros ---',
    `Método:             ${tx.method}`,
    `Moeda de origem:    ${tx.fromCurrency || '—'}`,
    `Moeda de destino:   ${tx.toCurrency || '—'}`,
    `Valor de origem:    ${tx.amountFrom !== undefined ? `${tx.amountFrom} ${tx.fromCurrency || ''}` : formatAOA(tx.amountAoa)}`,
    `Taxa aplicada:      ${tx.feePctApplied !== undefined ? `${tx.feePctApplied}%` : 'Conforme preçário'}`,
    tx.totalCharged !== undefined ? `Total a pagar:      ${tx.totalCharged} ${tx.fromCurrency || ''}` : null,
    `Valor líquido:      ${tx.netAmount} ${tx.toCurrency || (tx.type === 'deposit' ? 'AOA' : 'USDT')}`,
    `Cotação aplicada:   ${tx.rateApplied}`,
    tx.networkCode ? `Rede blockchain:    ${tx.networkCode}` : null,
    tx.destinationAddress ? `Endereço destino:   ${tx.destinationAddress}` : null,
    tx.walletProvider ? `Carteira externa:   ${tx.walletProvider}` : null,
    tx.iban ? `IBAN destino:       ${tx.iban}` : null,
    tx.beneficiaryName ? `Beneficiário:       ${tx.beneficiaryName}` : null,
    tx.txid ? `TXID / Hash:        ${tx.txid}` : null,
    tx.failureReason ? `Motivo da recusa:   ${tx.failureReason}` : null,
    tx.proofNote ? `Nota / Referência:  ${tx.proofNote}` : null,
    tx.notes ? `Observações:        ${tx.notes}` : null,
    '',
    'Documento gerado eletronicamente pela plataforma MONEY PAY.',
    tx.environment === 'demo' ? 'AVISO: Operação simulada em Modo Demonstração.' : 'Sujeito a confirmação real do prestador financeiro/bancário.',
    '================================================',
  ].filter(Boolean) as string[];

  const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `MONEYPAY-${tx.reference || tx.id}.txt`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function toDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'object' && value !== null) {
    if ('toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
      try {
        const d = (value as { toDate: () => Date }).toDate();
        return Number.isNaN(d.getTime()) ? null : d;
      } catch {
        return null;
      }
    }
    const sec = (value as { seconds?: number; _seconds?: number }).seconds ?? (value as { _seconds?: number })._seconds;
    if (typeof sec === 'number' && Number.isFinite(sec)) {
      const parsed = new Date(sec * 1000);
      return Number.isNaN(parsed.getTime()) ? null : parsed;
    }
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

export function formatDateTime(value: unknown): string {
  const d = toDate(value);
  if (!d) return 'Agora';
  return new Intl.DateTimeFormat('pt-PT', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export function makeSafeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '_');
}

export function makePaymentReference(prefix: string): string {
  const num = Math.floor(100000000 + Math.random() * 899999999);
  return `${prefix}-${num}`;
}

export function generatePayId(): string {
  return String(Math.floor(10000000 + Math.random() * 90000000));
}

export function maskPersonName(fullName: string): string {
  const clean = (fullName || '').trim();
  if (!clean) return 'C*****o';
  return clean
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 4)
    .map((part) => {
      if (part.length <= 1) return `${part}*`;
      if (part.length === 2) return `${part[0]}*`;
      const stars = '*'.repeat(Math.min(4, part.length - 2));
      return `${part[0]}${stars}${part[part.length - 1]}`;
    })
    .join(' ');
}

export function validateCryptoAddress(address: string, networkCode: string): { valid: boolean; message: string } {
  const clean = address.trim();
  if (!clean) {
    return { valid: false, message: 'Introduz o endereço da carteira de destino.' };
  }
  switch (networkCode.toUpperCase()) {
    case 'TRC20':
      if (/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(clean)) {
        return { valid: true, message: 'Formato TRON (TRC20) válido.' };
      }
      return { valid: false, message: 'Endereço TRC20 inválido. Deve começar por "T" e ter 34 caracteres.' };
    case 'BEP20':
    case 'ERC20':
    case 'BASE':
    case 'POLYGON':
    case 'ARBITRUM':
      if (/^0x[a-fA-F0-9]{40}$/.test(clean)) {
        return { valid: true, message: `Formato EVM (${networkCode}) válido.` };
      }
      return { valid: false, message: `Endereço ${networkCode} inválido. Deve começar por "0x" e ter 42 caracteres hexadecimais.` };
    case 'SPL':
      if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(clean)) {
        return { valid: true, message: 'Formato Solana (SPL) válido.' };
      }
      return { valid: false, message: 'Endereço Solana (SPL) inválido. Deve conter entre 32 e 44 caracteres Base58.' };
    case 'BTC':
      if (/^(bc1[ac-hj-np-z02-9]{25,87}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/.test(clean)) {
        return { valid: true, message: 'Formato Bitcoin (BTC) válido.' };
      }
      return { valid: false, message: 'Endereço BTC inválido. Deve começar por bc1, 1 ou 3.' };
    case 'XRP':
      if (/^r[1-9A-HJ-NP-Za-km-z]{24,34}$/.test(clean)) {
        return { valid: true, message: 'Formato XRP Ledger válido.' };
      }
      return { valid: false, message: 'Endereço XRP inválido. Deve começar por "r" (25–35 caracteres).' };
    default:
      return { valid: clean.length >= 16 && clean.length <= 128, message: 'Formato genérico validado.' };
  }
}

export function formatCardNumberInput(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 16);
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ');
}

export function detectCardBrand(number: string): 'Visa' | 'Mastercard' | 'Desconhecido' {
  const digits = number.replace(/\D/g, '');
  if (digits.startsWith('4')) return 'Visa';
  if (/^(5[1-5]|222[1-9]|22[3-9]|2[3-6]|27[01]|2720)/.test(digits)) return 'Mastercard';
  return 'Desconhecido';
}

export function validateCardLuhn(number: string): boolean {
  const digits = number.replace(/\D/g, '');
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = Number(digits[i]);
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}

export function formatExpiryInput(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}/${digits.slice(2)}`;
}

export function validateExpiry(value: string): boolean {
  if (!/^\d{2}\/\d{2}$/.test(value)) return false;
  const [mm, yy] = value.split('/').map(Number);
  if (mm < 1 || mm > 12) return false;
  const now = new Date();
  const fullYear = 2000 + yy;
  const endOfMonth = new Date(fullYear, mm, 0, 23, 59, 59);
  return endOfMonth >= now;
}

export function validateIbanFormat(iban: string): boolean {
  const clean = iban.replace(/\s+/g, '').toUpperCase();
  return /^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(clean);
}

export function statusLabelPt(status: string): string {
  switch (status) {
    case 'completed':
      return 'Concluída';
    case 'pending':
      return 'Pendente';
    case 'processing':
      return 'Em processamento';
    case 'failed':
      return 'Falhada';
    case 'rejected':
      return 'Recusada';
    case 'returned':
      return 'Devolvida';
    case 'refunded':
      return 'Reembolsada';
    case 'approved':
      return 'Aprovado';
    case 'under_review':
      return 'Em análise';
    case 'info_requested':
      return 'Info solicitada';
    case 'additional_docs':
      return 'Doc. adicional';
    case 'open':
      return 'Aberto';
    case 'in_progress':
      return 'Em atendimento';
    case 'resolved':
      return 'Resolvido';
    case 'closed':
      return 'Fechado';
    case 'verified':
      return 'Aprovado';
    case 'unverified':
      return 'Não verificado';
    case 'cancelled':
      return 'Cancelado';
    case 'expired':
    case 'EXPIRED':
      return 'Expirada';
    case 'PENDING':
    case 'AWAITING_PAYMENT_FROM_USER':
    case 'ORDER_CREATED':
    case 'PAYMENT_DONE_MARKED_BY_USER':
      return 'Pendente';
    case 'ORDER_PAYMENT_VERIFYING':
      return 'A verificar pagamento';
    case 'PENDING_DELIVERY_FROM_TRANSAK':
      return 'A aguardar entrega cripto';
    case 'ON_HOLD_PENDING_DELIVERY_FROM_TRANSAK':
      return 'Em análise (pré-entrega)';
    case 'UNDER_REVIEW':
    case 'ORDER_UNDER_REVIEW':
    case 'PENDING_REVIEW':
      return 'Em análise';
    case 'COMPLETED':
      return 'Concluída';
    case 'REFUNDED':
      return 'Reembolsada';
    case 'DECLINED':
      return 'Recusada';
    case 'FAILED':
    case 'PAYMENT_FAILED':
      return 'Falhada';
    case 'available':
      return 'Disponível';
    case 'connected':
      return 'Ativo e ligado';
    case 'not_configured':
      return 'Não configurado';
    case 'disabled':
      return 'Desativado';
    case 'error':
      return 'Erro de ligação';
    case 'pending_integration':
      return 'Pendente de integração';
    case 'auth_failed':
      return 'Erro de autenticação';
    case 'wallet_not_found':
      return 'Carteira não encontrada';
    case 'asset_unsupported':
      return 'Ativo não suportado';
    case 'demo':
      return 'Em demonstração';
    case 'unavailable':
      return 'Indisponível';
    case 'detected':
      return 'Detetado';
    case 'confirming':
      return 'A confirmar';
    case 'confirmed_credited':
      return 'Confirmado e creditado';
    case 'wrong_network':
      return 'Rede incorreta';
    case 'duplicate_blocked':
      return 'Duplicado bloqueado';
    case 'unmatched':
      return 'Por associar';
    case 'awaiting_provider':
      return 'A aguardar prestador';
    case 'active':
      return 'Ativa';
    case 'pending_approval':
      return 'Pendente de aprovação';
    case 'blocked_no_provider':
      return 'Bloqueada (sem custódia)';
    case 'executed':
      return 'Executada';
    case 'AWAITING_PAYMENT':
      return 'Aguarda pagamento';
    case 'PAID_CONFIRMED':
      return 'Pago — aguarda libertação';
    case 'RELEASED':
      return 'Libertado';
    case 'CANCELLED':
      return 'Cancelado';
    case 'DISPUTED':
      return 'Em disputa';
    case 'PROCESSING':
      return 'Em processamento';
    case 'DELIVERED':
      return 'Entregue';
    default:
      return status;
  }
}

export function ledgerEntryLabelPt(type: string): string {
  switch (type) {
    case 'deposit':
      return 'Depósito';
    case 'withdrawal':
      return 'Levantamento';
    case 'conversion':
      return 'Conversão';
    case 'buy':
      return 'Compra';
    case 'sell':
      return 'Venda';
    case 'commission':
      return 'Comissão';
    case 'network_fee':
      return 'Taxa de rede';
    case 'refund':
      return 'Estorno';
    case 'authorized_adjustment':
      return 'Ajuste autorizado';
    case 'internal_transfer':
      return 'Transferência interna';
    case 'pay_transfer':
      return 'MONEY PAY Pay';
    case 'card_purchase':
      return 'Compra no cartão';
    case 'card_refund':
      return 'Estorno no cartão';
    case 'card_fee':
      return 'Taxa do cartão';
    case 'card_authorization':
      return 'Autorização no cartão';
    case 'p2p_escrow_hold':
      return 'Bloqueio Escrow P2P';
    case 'p2p_escrow_release':
      return 'Libertação Escrow P2P';
    case 'p2p_escrow_cancel':
      return 'Devolução Escrow P2P';
    case 'lifestyle_purchase':
      return 'Compra Loja Lifestyle';
    default:
      return type;
  }
}

export function txTypeLabelPt(type: string): string {
  switch (type) {
    case 'deposit':
      return 'Depósito';
    case 'buy_crypto':
      return 'Compra cripto';
    case 'sell_crypto':
      return 'Venda cripto';
    case 'conversion':
      return 'Conversão';
    case 'withdrawal_usdt':
      return 'Levantamento USDT';
    case 'withdrawal_usdc':
      return 'Levantamento USDC';
    case 'withdrawal_btc':
      return 'Levantamento BTC';
    case 'withdrawal_eth':
      return 'Levantamento ETH';
    case 'withdrawal_sol':
      return 'Levantamento SOL';
    case 'withdrawal_bnb':
      return 'Levantamento BNB';
    case 'withdrawal_trx':
      return 'Levantamento TRX';
    case 'withdrawal_xrp':
      return 'Levantamento XRP';
    case 'withdrawal_eur':
      return 'Levantamento EUR (SEPA)';
    case 'pay_transfer':
      return 'MONEY PAY Pay';
    case 'refund':
      return 'Reembolso';
    case 'card_purchase':
      return 'Compra com Cartão';
    case 'card_refund':
      return 'Estorno no Cartão';
    case 'card_fee':
      return 'Taxa de Cartão';
    case 'lifestyle_purchase':
      return 'Compra Lifestyle';
    default:
      return type;
  }
}

export function getAssetUsdValue(code: string, config: ExchangeConfig): number {
  const upper = code.toUpperCase();
  if (upper === 'USD' || upper === 'USDT') return 1;
  if (upper === 'USDC') return config.usdcPriceUsd || 1;
  if (upper === 'BTC') return config.btcPriceUsd || 95000;
  if (upper === 'ETH') return config.ethPriceUsd || 3250;
  if (upper === 'SOL') return config.solPriceUsd || 195;
  if (upper === 'BNB') return config.bnbPriceUsd || 680;
  if (upper === 'TRX') return config.trxPriceUsd || 0.25;
  if (upper === 'XRP') return config.xrpPriceUsd || 2.35;
  if (upper === 'EUR') return 1 / (config.eurPerUsd || 0.92);
  if (upper === 'GBP') return 1 / (config.gbpPerUsd || 0.79);
  if (upper === 'AOA') {
    const mid = ((config.buyRateAoa || 920) + (config.sellRateAoa || 1000)) / 2;
    return mid > 0 ? 1 / mid : 1 / 960;
  }
  const ref = findCurrency(upper).refPerUsd || 1;
  return ref > 0 ? 1 / ref : 1;
}
