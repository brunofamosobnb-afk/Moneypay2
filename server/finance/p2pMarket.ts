import {
  DoubleEntryOperation,
  LedgerValidationResult,
  validateDoubleEntryOperation,
} from './ledgerEngine.js';

export type P2POfferType = 'buy' | 'sell';

export type P2POrderStatus =
  | 'awaiting_payment'
  | 'paid'
  | 'released'
  | 'cancelled'
  | 'disputed';

export type P2PAngolaBankCode =
  | 'BAI'
  | 'BFA'
  | 'BIC'
  | 'Banco Atlântico'
  | 'Banco Sol'
  | 'Standard Bank'
  | 'Multicaixa Express'
  | 'Outro Banco';

export interface P2PPaymentMethodItem {
  code: P2PAngolaBankCode;
  bankName: string;
  accountHolder: string;
  iban?: string;
  mcxPhone?: string;
}

export interface P2POfferDto {
  id: string;
  creatorId: string;
  creatorName: string;
  creatorEmail: string;
  type: P2POfferType;
  asset: 'USDT' | 'USD' | 'BTC';
  priceAoa: number;
  totalAmount: number;
  availableAmount: number;
  minAoa: number;
  maxAoa: number;
  paymentMethods: P2PPaymentMethodItem[];
  paymentTimeLimitMin: number;
  terms?: string;
  status: 'active' | 'paused' | 'completed' | 'cancelled';
  environment: 'demo' | 'production';
  tradesCount: number;
  completionRate: number;
  createdAt: string;
  updatedAt: string;
}

export interface P2POrderDto {
  id: string;
  offerId: string;
  orderType: P2POfferType;
  asset: 'USDT' | 'USD' | 'BTC';
  cryptoAmount: number;
  priceAoa: number;
  fiatAmountAoa: number;
  feeAmount: number;
  buyerId: string;
  buyerName: string;
  sellerId: string;
  sellerName: string;
  paymentMethod: P2PPaymentMethodItem;
  status: P2POrderStatus;
  paymentProofRef?: string;
  paymentProofUrl?: string;
  expiresAt: string;
  paidAt?: string | null;
  releasedAt?: string | null;
  cancelledAt?: string | null;
  cancelledReason?: string | null;
  disputedAt?: string | null;
  disputeReason?: string | null;
  disputeResolution?: 'released_to_buyer' | 'refunded_to_seller' | null;
  disputeResolvedBy?: string | null;
  idempotencyKey: string;
  escrowHoldLedgerId?: string;
  environment: 'demo' | 'production';
  createdAt: string;
  updatedAt: string;
}

export interface P2PMessageDto {
  id: string;
  orderId: string;
  senderId: string;
  senderName: string;
  text: string;
  attachmentUrl?: string;
  isProof?: boolean;
  createdAt: string;
}

const P2P_DEFAULT_EXPIRY_MS = 20 * 60 * 1000; // 20 minutes
const P2P_PLATFORM_FEE_PCT = 0.005; // 0.5% escrow service fee

// In-memory runtime state for fast consistency, synchronized with Firestore
const inMemoryOffers = new Map<string, P2POfferDto>();
const inMemoryOrders = new Map<string, P2POrderDto>();
const inMemoryMessages = new Map<string, P2PMessageDto[]>();

function nowIso(): string {
  return new Date().toISOString();
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

// Seed initial verified Angola merchant offers so the P2P market is immediately usable
function seedInitialOffers() {
  if (inMemoryOffers.size > 0) return;

  const initialOffers: P2POfferDto[] = [
    {
      id: 'p2p_off_seed_1',
      creatorId: 'merchant_angola_bai',
      creatorName: 'Kwanza Express (BAI / MCX)',
      creatorEmail: 'p2p-bai@moneypay.ao',
      type: 'sell',
      asset: 'USDT',
      priceAoa: 1015,
      totalAmount: 15000,
      availableAmount: 12450,
      minAoa: 25000,
      maxAoa: 5000000,
      paymentMethods: [
        {
          code: 'BAI',
          bankName: 'Banco Angolano de Investimentos (BAI)',
          accountHolder: 'KWANZA EXPRESS COMERCIO E SERVICOS LDA',
          iban: 'AO06.0040.0000.1234.5678.9012.3',
        },
        {
          code: 'Multicaixa Express',
          bankName: 'Multicaixa Express (MCX)',
          accountHolder: 'KWANZA EXPRESS LDA',
          mcxPhone: '+244 923 111 222',
        },
      ],
      paymentTimeLimitMin: 20,
      terms: 'Pagamento rápido via BAI Directo ou Multicaixa Express. Proibido pagamento de contas de terceiros. O nome no comprovativo deve ser idêntico ao titular da conta MONEY PAY.',
      status: 'active',
      environment: 'demo',
      tradesCount: 198,
      completionRate: 99.5,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    },
    {
      id: 'p2p_off_seed_2',
      creatorId: 'merchant_angola_bfa',
      creatorName: 'Luanda Crypto Desk (BFA / Atlântico)',
      creatorEmail: 'p2p-bfa@moneypay.ao',
      type: 'sell',
      asset: 'USDT',
      priceAoa: 1020,
      totalAmount: 8500,
      availableAmount: 7200,
      minAoa: 50000,
      maxAoa: 8000000,
      paymentMethods: [
        {
          code: 'BFA',
          bankName: 'Banco de Fomento Angola (BFA)',
          accountHolder: 'LUANDA CRYPTO DESK UNIPESSOAL',
          iban: 'AO06.0006.0000.9876.5432.1098.7',
        },
        {
          code: 'Banco Atlântico',
          bankName: 'Banco Millennium Atlântico',
          accountHolder: 'LUANDA CRYPTO DESK UNIPESSOAL',
          iban: 'AO06.0055.0000.3344.5566.7788.9',
        },
      ],
      paymentTimeLimitMin: 20,
      terms: 'Libertação imediata após entrada do montante na conta BFA/Atlântico. Envie comprovativo com NRE legível.',
      status: 'active',
      environment: 'demo',
      tradesCount: 142,
      completionRate: 98.8,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    },
    {
      id: 'p2p_off_seed_3',
      creatorId: 'merchant_angola_buy',
      creatorName: 'Benguela OTC Trader (Compra USDT)',
      creatorEmail: 'p2p-buy@moneypay.ao',
      type: 'buy',
      asset: 'USDT',
      priceAoa: 1005,
      totalAmount: 20000,
      availableAmount: 18500,
      minAoa: 30000,
      maxAoa: 10000000,
      paymentMethods: [
        {
          code: 'BAI',
          bankName: 'Banco Angolano de Investimentos (BAI)',
          accountHolder: 'BENGUELA OTC TRADING',
          iban: 'AO06.0040.0000.5544.3322.1100.9',
        },
        {
          code: 'Multicaixa Express',
          bankName: 'Multicaixa Express (MCX)',
          accountHolder: 'BENGUELA OTC TRADING',
          mcxPhone: '+244 931 444 555',
        },
      ],
      paymentTimeLimitMin: 20,
      terms: 'Compro os seus USDT e transfiro Kwanzas de imediato para a sua conta BAI ou MCX. Fundos bloqueados com segurança em Escrow pela MONEY PAY.',
      status: 'active',
      environment: 'demo',
      tradesCount: 86,
      completionRate: 100,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    },
    {
      id: 'p2p_off_seed_4',
      creatorId: 'merchant_btc_desk',
      creatorName: 'Satoshi Angola (BTC / AOA)',
      creatorEmail: 'p2p-btc@moneypay.ao',
      type: 'sell',
      asset: 'BTC',
      priceAoa: 46200000,
      totalAmount: 0.5,
      availableAmount: 0.42,
      minAoa: 100000,
      maxAoa: 5000000,
      paymentMethods: [
        {
          code: 'BAI',
          bankName: 'Banco Angolano de Investimentos (BAI)',
          accountHolder: 'SATOSHI ANGOLA DIGITAL LDA',
          iban: 'AO06.0040.0000.8877.6655.4433.2',
        },
        {
          code: 'BIC',
          bankName: 'Banco BIC Angola',
          accountHolder: 'SATOSHI ANGOLA DIGITAL LDA',
          iban: 'AO06.0051.0000.1122.3344.5566.7',
        },
      ],
      paymentTimeLimitMin: 20,
      terms: 'Venda de frações de Bitcoin via Escrow MONEY PAY. Envie o comprovativo no chat para libertação imediata.',
      status: 'active',
      environment: 'demo',
      tradesCount: 65,
      completionRate: 98.2,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    },
  ];

  for (const off of initialOffers) {
    inMemoryOffers.set(off.id, off);
  }
}

seedInitialOffers();

export function listP2POffers(filters?: {
  type?: P2POfferType;
  asset?: 'USDT' | 'USD' | 'BTC';
  paymentMethod?: string;
  environment?: 'demo' | 'production';
}): P2POfferDto[] {
  seedInitialOffers();
  let list = Array.from(inMemoryOffers.values()).filter((o) => o.status === 'active' && o.availableAmount > 0);

  if (filters?.type) {
    list = list.filter((o) => o.type === filters.type);
  }
  if (filters?.asset) {
    list = list.filter((o) => o.asset === filters.asset);
  }
  if (filters?.paymentMethod && filters.paymentMethod !== 'all') {
    list = list.filter((o) =>
      o.paymentMethods.some((pm) => pm.code.toLowerCase().includes(filters.paymentMethod!.toLowerCase())),
    );
  }
  if (filters?.environment) {
    list = list.filter((o) => o.environment === filters.environment);
  }

  // Sort by price: for buyers, lowest price first; for sellers, highest price first
  if (filters?.type === 'buy') {
    list.sort((a, b) => b.priceAoa - a.priceAoa);
  } else {
    list.sort((a, b) => a.priceAoa - b.priceAoa);
  }

  return list;
}

export function getP2POfferById(id: string): P2POfferDto | null {
  seedInitialOffers();
  return inMemoryOffers.get(id) || null;
}

export function createP2POffer(params: {
  creatorId: string;
  creatorName: string;
  creatorEmail: string;
  type: P2POfferType;
  asset: 'USDT' | 'USD' | 'BTC';
  priceAoa: number;
  totalAmount: number;
  minAoa: number;
  maxAoa: number;
  paymentMethods: P2PPaymentMethodItem[];
  terms?: string;
  environment?: 'demo' | 'production';
}): { ok: boolean; offer?: P2POfferDto; error?: string } {
  seedInitialOffers();
  if (!params.creatorId || !params.creatorName) {
    return { ok: false, error: 'Identificação de utilizador obrigatória.' };
  }
  if (!params.priceAoa || params.priceAoa <= 0) {
    return { ok: false, error: 'Preço em AOA deve ser superior a zero.' };
  }
  if (!params.totalAmount || params.totalAmount <= 0) {
    return { ok: false, error: 'Montante total de cripto deve ser superior a zero.' };
  }
  if (!params.minAoa || params.minAoa <= 0 || params.maxAoa < params.minAoa) {
    return { ok: false, error: 'Limites mínimo e máximo em AOA inválidos.' };
  }
  if (!Array.isArray(params.paymentMethods) || params.paymentMethods.length === 0) {
    return { ok: false, error: 'Selecione pelo menos um método de pagamento local em Angola.' };
  }

  const id = makeId('p2p_off');
  const offer: P2POfferDto = {
    id,
    creatorId: params.creatorId,
    creatorName: params.creatorName,
    creatorEmail: params.creatorEmail,
    type: params.type,
    asset: params.asset,
    priceAoa: params.priceAoa,
    totalAmount: params.totalAmount,
    availableAmount: params.totalAmount,
    minAoa: params.minAoa,
    maxAoa: params.maxAoa,
    paymentMethods: params.paymentMethods,
    paymentTimeLimitMin: 20,
    terms: params.terms || '',
    status: 'active',
    environment: params.environment || 'demo',
    tradesCount: 0,
    completionRate: 100,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };

  inMemoryOffers.set(id, offer);
  return { ok: true, offer };
}

export function updateP2POfferStatus(
  offerId: string,
  userId: string,
  status: 'active' | 'paused' | 'cancelled',
): { ok: boolean; error?: string } {
  const offer = inMemoryOffers.get(offerId);
  if (!offer) return { ok: false, error: 'Anúncio não encontrado.' };
  if (offer.creatorId !== userId) return { ok: false, error: 'Não autorizado a alterar este anúncio.' };

  offer.status = status;
  offer.updatedAt = nowIso();
  inMemoryOffers.set(offerId, offer);
  return { ok: true };
}

/**
 * Opens a new P2P Order and strictly moves seller funds to Escrow Hold.
 * Balanced double-entry operation:
 * Debit:  user:{sellerId}:{asset}
 * Credit: escrow:p2p:{orderId}:{asset}
 */
export function openP2POrder(params: {
  offerId: string;
  buyerId: string;
  buyerName: string;
  sellerId?: string;
  sellerName?: string;
  cryptoAmount: number;
  paymentMethod: P2PPaymentMethodItem;
  callerIsSeller?: boolean;
  sellerAvailableBalance?: number;
  environment?: 'demo' | 'production';
}): {
  ok: boolean;
  order?: P2POrderDto;
  escrowLedger?: DoubleEntryOperation;
  ledgerValidation?: LedgerValidationResult;
  error?: string;
} {
  seedInitialOffers();
  const offer = inMemoryOffers.get(params.offerId);
  if (!offer || offer.status !== 'active') {
    return { ok: false, error: 'Anúncio não disponível ou inativo.' };
  }

  const cryptoAmount = Number(params.cryptoAmount);
  if (!Number.isFinite(cryptoAmount) || cryptoAmount <= 0) {
    return { ok: false, error: 'Montante de cripto inválido.' };
  }
  if (cryptoAmount > offer.availableAmount) {
    return { ok: false, error: `Montante solicitado excede o saldo disponível do anúncio (${offer.availableAmount} ${offer.asset}).` };
  }

  const fiatAmountAoa = Math.round(cryptoAmount * offer.priceAoa);
  if (fiatAmountAoa < offer.minAoa || fiatAmountAoa > offer.maxAoa) {
    return {
      ok: false,
      error: `Valor da ordem (${fiatAmountAoa.toLocaleString('pt-PT')} AOA) fora dos limites (${offer.minAoa.toLocaleString('pt-PT')} – ${offer.maxAoa.toLocaleString('pt-PT')} AOA).`,
    };
  }

  // Determine who is buyer and who is seller
  // If offer is 'sell' (creator is selling crypto): buyer is the caller, seller is the creator
  // If offer is 'buy' (creator is buying crypto): buyer is the creator, seller is the caller
  let buyerId: string;
  let buyerName: string;
  let sellerId: string;
  let sellerName: string;

  if (offer.type === 'sell') {
    buyerId = params.buyerId;
    buyerName = params.buyerName;
    sellerId = offer.creatorId;
    sellerName = offer.creatorName;
  } else {
    buyerId = offer.creatorId;
    buyerName = offer.creatorName;
    sellerId = params.buyerId;
    sellerName = params.buyerName;
  }

  if (buyerId === sellerId) {
    return { ok: false, error: 'Não é permitido abrir uma ordem P2P consigo mesmo.' };
  }

  const orderId = makeId('p2p_ord');
  const feeAmount = Number((cryptoAmount * P2P_PLATFORM_FEE_PCT).toFixed(6));
  const escrowHoldLedgerId = `ldg_escrow_hold_${orderId}`;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + P2P_DEFAULT_EXPIRY_MS).toISOString();

  // Construct balanced double-entry ledger operation:
  // Moving seller's crypto into Escrow Vault account
  const escrowOperation: DoubleEntryOperation = {
    operationId: escrowHoldLedgerId,
    externalRef: orderId,
    userId: sellerId,
    type: 'p2p_escrow_hold',
    provider: 'moneypay_escrow',
    origin: `user:${sellerId}:${offer.asset}`,
    destination: `escrow:p2p:${orderId}:${offer.asset}`,
    state: 'confirmed',
    timestamp: now.toISOString(),
    legs: [
      {
        accountCode: `user:${sellerId}:${offer.asset}`,
        direction: 'debit',
        currency: offer.asset,
        amount: cryptoAmount,
        currentBalanceBefore: params.sellerAvailableBalance,
      },
      {
        accountCode: `escrow:p2p:${orderId}:${offer.asset}`,
        direction: 'credit',
        currency: offer.asset,
        amount: cryptoAmount,
      },
    ],
  };

  const ledgerValidation = validateDoubleEntryOperation(escrowOperation, { recordIdempotency: true });
  if (!ledgerValidation.valid) {
    return {
      ok: false,
      error: `Falha na reserva de Escrow no Ledger: ${ledgerValidation.errors.join('; ')}`,
      ledgerValidation,
    };
  }

  // Deduct available amount from offer
  offer.availableAmount = Math.max(0, Number((offer.availableAmount - cryptoAmount).toFixed(6)));
  offer.updatedAt = nowIso();
  inMemoryOffers.set(offer.id, offer);

  const order: P2POrderDto = {
    id: orderId,
    offerId: offer.id,
    orderType: offer.type,
    asset: offer.asset,
    cryptoAmount,
    priceAoa: offer.priceAoa,
    fiatAmountAoa,
    feeAmount,
    buyerId,
    buyerName,
    sellerId,
    sellerName,
    paymentMethod: params.paymentMethod,
    status: 'awaiting_payment',
    expiresAt,
    idempotencyKey: `p2p:escrow:${orderId}`,
    escrowHoldLedgerId,
    environment: params.environment || offer.environment || 'demo',
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };

  inMemoryOrders.set(orderId, order);

  // Initial system message in chat
  inMemoryMessages.set(orderId, [
    {
      id: makeId('p2p_msg'),
      orderId,
      senderId: 'system',
      senderName: 'Sistema Escrow MONEY PAY',
      text: `Ordem iniciada com garantia de custódia. ${cryptoAmount} ${offer.asset} foram bloqueados com sucesso no Escrow. O comprador dispõe de 20 minutos para efetuar a transferência bancária de ${fiatAmountAoa.toLocaleString('pt-PT')} AOA e clicar em "Já Paguei".`,
      createdAt: now.toISOString(),
    },
  ]);

  return { ok: true, order, escrowLedger: escrowOperation, ledgerValidation };
}

export function getP2POrderById(orderId: string): P2POrderDto | null {
  return inMemoryOrders.get(orderId) || null;
}

export function listUserP2POrders(userId: string): P2POrderDto[] {
  return Array.from(inMemoryOrders.values())
    .filter((o) => o.buyerId === userId || o.sellerId === userId)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

/**
 * Buyer marks order as paid.
 */
export function markP2POrderAsPaid(params: {
  orderId: string;
  callerId: string;
  paymentProofRef?: string;
  paymentProofUrl?: string;
}): { ok: boolean; order?: P2POrderDto; error?: string } {
  const order = inMemoryOrders.get(params.orderId);
  if (!order) return { ok: false, error: 'Ordem não encontrada.' };
  if (order.buyerId !== params.callerId) {
    return { ok: false, error: 'Apenas o comprador pode marcar a ordem como paga.' };
  }
  if (order.status !== 'awaiting_payment') {
    return { ok: false, error: `Estado atual (${order.status}) não permite marcar como pago.` };
  }

  const now = new Date();
  if (now.getTime() > new Date(order.expiresAt).getTime()) {
    order.status = 'cancelled';
    order.cancelledAt = now.toISOString();
    order.cancelledReason = 'Tempo limite de 20 minutos excedido.';
    order.updatedAt = now.toISOString();
    return { ok: false, error: 'O tempo limite de 20 minutos expirou antes da confirmação do pagamento.' };
  }

  order.status = 'paid';
  order.paidAt = now.toISOString();
  order.paymentProofRef = params.paymentProofRef?.trim();
  order.paymentProofUrl = params.paymentProofUrl?.trim();
  order.updatedAt = now.toISOString();
  inMemoryOrders.set(order.id, order);

  // Add system message
  const msgs = inMemoryMessages.get(order.id) || [];
  msgs.push({
    id: makeId('p2p_msg'),
    orderId: order.id,
    senderId: 'system',
    senderName: 'Sistema Escrow MONEY PAY',
    text: `O comprador indicou que efetuou o pagamento${order.paymentProofRef ? ` (Ref: ${order.paymentProofRef})` : ''}. Vendedor: verifique o extrato do seu banco em Angola e clique em "Libertar Fundos" apenas após confirmar a receção real dos Kwanzas.`,
    isProof: Boolean(order.paymentProofRef || order.paymentProofUrl),
    createdAt: now.toISOString(),
  });
  inMemoryMessages.set(order.id, msgs);

  return { ok: true, order };
}

/**
 * Seller (or Admin) releases escrow funds to Buyer.
 * Balanced double-entry operation:
 * Debit:  escrow:p2p:{orderId}:{asset} (cryptoAmount)
 * Credit: user:{buyerId}:{asset}      (netAmount)
 * Credit: fee:revenue:{asset}         (feeAmount)
 */
export function releaseP2POrderEscrow(params: {
  orderId: string;
  callerId: string;
  isStaffOverride?: boolean;
}): {
  ok: boolean;
  order?: P2POrderDto;
  escrowLedger?: DoubleEntryOperation;
  ledgerValidation?: LedgerValidationResult;
  error?: string;
} {
  const order = inMemoryOrders.get(params.orderId);
  if (!order) return { ok: false, error: 'Ordem não encontrada.' };

  const isSeller = order.sellerId === params.callerId;
  if (!isSeller && !params.isStaffOverride) {
    return { ok: false, error: 'Apenas o vendedor ou a administração pode libertar os fundos do Escrow.' };
  }
  if (order.status !== 'paid' && !(order.status === 'disputed' && params.isStaffOverride)) {
    return { ok: false, error: `Não é possível libertar fundos no estado atual (${order.status}). A ordem deve estar paga.` };
  }

  const now = new Date();
  const netAmount = Number((order.cryptoAmount - order.feeAmount).toFixed(6));
  const releaseLedgerId = `ldg_escrow_rel_${order.id}`;

  const releaseOperation: DoubleEntryOperation = {
    operationId: releaseLedgerId,
    externalRef: order.id,
    userId: order.buyerId,
    type: 'p2p_escrow_release',
    provider: 'moneypay_escrow',
    origin: `escrow:p2p:${order.id}:${order.asset}`,
    destination: `user:${order.buyerId}:${order.asset}`,
    state: 'completed',
    timestamp: now.toISOString(),
    legs: [
      {
        accountCode: `escrow:p2p:${order.id}:${order.asset}`,
        direction: 'debit',
        currency: order.asset,
        amount: order.cryptoAmount,
      },
      {
        accountCode: `user:${order.buyerId}:${order.asset}`,
        direction: 'credit',
        currency: order.asset,
        amount: netAmount,
      },
      ...(order.feeAmount > 0
        ? [
            {
              accountCode: `fee:revenue:${order.asset}`,
              direction: 'credit' as const,
              currency: order.asset,
              amount: order.feeAmount,
            },
          ]
        : []),
    ],
  };

  const ledgerValidation = validateDoubleEntryOperation(releaseOperation, { recordIdempotency: true });
  if (!ledgerValidation.valid) {
    return {
      ok: false,
      error: `Erro ao validar lançamento contábil de libertação: ${ledgerValidation.errors.join('; ')}`,
      ledgerValidation,
    };
  }

  order.status = 'released';
  order.releasedAt = now.toISOString();
  order.updatedAt = now.toISOString();
  inMemoryOrders.set(order.id, order);

  // Chat announcement
  const msgs = inMemoryMessages.get(order.id) || [];
  msgs.push({
    id: makeId('p2p_msg'),
    orderId: order.id,
    senderId: 'system',
    senderName: 'Sistema Escrow MONEY PAY',
    text: `Transação concluída com sucesso! ${netAmount} ${order.asset} foram creditados no saldo da carteira do comprador. A garantia de Escrow foi finalizada.`,
    createdAt: now.toISOString(),
  });
  inMemoryMessages.set(order.id, msgs);

  return { ok: true, order, escrowLedger: releaseOperation, ledgerValidation };
}

/**
 * Cancels an order and refunds seller's escrow hold back to available balance.
 * Balanced double-entry operation:
 * Debit:  escrow:p2p:{orderId}:{asset} (cryptoAmount)
 * Credit: user:{sellerId}:{asset}      (cryptoAmount)
 */
export function cancelP2POrder(params: {
  orderId: string;
  callerId: string;
  reason?: string;
  isStaffOverride?: boolean;
}): {
  ok: boolean;
  order?: P2POrderDto;
  escrowLedger?: DoubleEntryOperation;
  ledgerValidation?: LedgerValidationResult;
  error?: string;
} {
  const order = inMemoryOrders.get(params.orderId);
  if (!order) return { ok: false, error: 'Ordem não encontrada.' };

  const now = new Date();
  const isExpired = now.getTime() > new Date(order.expiresAt).getTime();
  const isBuyer = order.buyerId === params.callerId;
  const isSeller = order.sellerId === params.callerId;

  const canCancel =
    (order.status === 'awaiting_payment' && (isBuyer || isExpired)) ||
    params.isStaffOverride;

  if (!canCancel) {
    return { ok: false, error: 'Não é possível cancelar a ordem no estado atual.' };
  }

  const cancelLedgerId = `ldg_escrow_cnc_${order.id}`;
  const cancelOperation: DoubleEntryOperation = {
    operationId: cancelLedgerId,
    externalRef: order.id,
    userId: order.sellerId,
    type: 'p2p_escrow_cancel',
    provider: 'moneypay_escrow',
    origin: `escrow:p2p:${order.id}:${order.asset}`,
    destination: `user:${order.sellerId}:${order.asset}`,
    state: 'completed',
    timestamp: now.toISOString(),
    legs: [
      {
        accountCode: `escrow:p2p:${order.id}:${order.asset}`,
        direction: 'debit',
        currency: order.asset,
        amount: order.cryptoAmount,
      },
      {
        accountCode: `user:${order.sellerId}:${order.asset}`,
        direction: 'credit',
        currency: order.asset,
        amount: order.cryptoAmount,
      },
    ],
  };

  const ledgerValidation = validateDoubleEntryOperation(cancelOperation, { recordIdempotency: true });
  if (!ledgerValidation.valid) {
    return {
      ok: false,
      error: `Erro ao validar lançamento contábil de cancelamento: ${ledgerValidation.errors.join('; ')}`,
      ledgerValidation,
    };
  }

  // Restore available amount in offer
  const offer = inMemoryOffers.get(order.offerId);
  if (offer) {
    offer.availableAmount = Math.min(offer.totalAmount, Number((offer.availableAmount + order.cryptoAmount).toFixed(6)));
    offer.updatedAt = nowIso();
    inMemoryOffers.set(offer.id, offer);
  }

  order.status = 'cancelled';
  order.cancelledAt = now.toISOString();
  order.cancelledReason = params.reason || (isExpired ? 'Tempo limite expirado' : 'Cancelado pelo comprador');
  order.updatedAt = now.toISOString();
  inMemoryOrders.set(order.id, order);

  const msgs = inMemoryMessages.get(order.id) || [];
  msgs.push({
    id: makeId('p2p_msg'),
    orderId: order.id,
    senderId: 'system',
    senderName: 'Sistema Escrow MONEY PAY',
    text: `Ordem cancelada (${order.cancelledReason}). Os ${order.cryptoAmount} ${order.asset} foram devolvidos ao saldo disponível do vendedor.`,
    createdAt: now.toISOString(),
  });
  inMemoryMessages.set(order.id, msgs);

  return { ok: true, order, escrowLedger: cancelOperation, ledgerValidation };
}

/**
 * Dispute raising
 */
export function raiseP2POrderDispute(params: {
  orderId: string;
  callerId: string;
  reason: string;
}): { ok: boolean; order?: P2POrderDto; error?: string } {
  const order = inMemoryOrders.get(params.orderId);
  if (!order) return { ok: false, error: 'Ordem não encontrada.' };
  if (order.buyerId !== params.callerId && order.sellerId !== params.callerId) {
    return { ok: false, error: 'Apenas os participantes da ordem podem abrir disputa.' };
  }
  if (order.status !== 'paid') {
    return { ok: false, error: 'Apenas ordens pagas podem entrar em disputa.' };
  }

  const now = new Date();
  order.status = 'disputed';
  order.disputedAt = now.toISOString();
  order.disputeReason = params.reason;
  order.updatedAt = now.toISOString();
  inMemoryOrders.set(order.id, order);

  const msgs = inMemoryMessages.get(order.id) || [];
  msgs.push({
    id: makeId('p2p_msg'),
    orderId: order.id,
    senderId: 'system',
    senderName: 'Mediação MONEY PAY',
    text: `Disputa aberta: "${params.reason}". O moderador/compliance da MONEY PAY foi notificado e irá analisar o comprovativo bancário e a transação para resolução justa e segura.`,
    createdAt: now.toISOString(),
  });
  inMemoryMessages.set(order.id, msgs);

  return { ok: true, order };
}

/**
 * Admin resolves dispute
 */
export function resolveP2PDispute(params: {
  orderId: string;
  adminUid: string;
  resolution: 'released_to_buyer' | 'refunded_to_seller';
  reason: string;
}): { ok: boolean; order?: P2POrderDto; error?: string } {
  const order = inMemoryOrders.get(params.orderId);
  if (!order) return { ok: false, error: 'Ordem não encontrada.' };
  if (order.status !== 'disputed') {
    return { ok: false, error: 'Apenas ordens em disputa podem ser resolvidas.' };
  }

  if (params.resolution === 'released_to_buyer') {
    const res = releaseP2POrderEscrow({
      orderId: order.id,
      callerId: params.adminUid,
      isStaffOverride: true,
    });
    if (res.ok && res.order) {
      res.order.disputeResolution = 'released_to_buyer';
      res.order.disputeResolvedBy = params.adminUid;
    }
    return res;
  } else {
    const res = cancelP2POrder({
      orderId: order.id,
      callerId: params.adminUid,
      reason: `Disputa resolvida pelo Administrador a favor do vendedor: ${params.reason}`,
      isStaffOverride: true,
    });
    if (res.ok && res.order) {
      res.order.disputeResolution = 'refunded_to_seller';
      res.order.disputeResolvedBy = params.adminUid;
    }
    return res;
  }
}

/**
 * Real-time Order Chat
 */
export function listP2PMessages(orderId: string, callerId: string, isAdmin = false): P2PMessageDto[] {
  const order = inMemoryOrders.get(orderId);
  if (!order && !isAdmin) return [];
  if (order && !isAdmin && order.buyerId !== callerId && order.sellerId !== callerId) {
    return [];
  }
  return inMemoryMessages.get(orderId) || [];
}

export function sendP2PMessage(params: {
  orderId: string;
  senderId: string;
  senderName: string;
  text: string;
  attachmentUrl?: string;
  isProof?: boolean;
}): { ok: boolean; message?: P2PMessageDto; error?: string } {
  const order = inMemoryOrders.get(params.orderId);
  if (!order) return { ok: false, error: 'Ordem não encontrada.' };

  const isParticipant = order.buyerId === params.senderId || order.sellerId === params.senderId;
  if (!isParticipant && params.senderId !== 'system' && params.senderId !== 'admin') {
    return { ok: false, error: 'Não autorizado a enviar mensagens nesta ordem.' };
  }

  const msg: P2PMessageDto = {
    id: makeId('p2p_msg'),
    orderId: params.orderId,
    senderId: params.senderId,
    senderName: params.senderName,
    text: params.text.trim(),
    attachmentUrl: params.attachmentUrl?.trim(),
    isProof: Boolean(params.isProof),
    createdAt: nowIso(),
  };

  const msgs = inMemoryMessages.get(params.orderId) || [];
  msgs.push(msg);
  inMemoryMessages.set(params.orderId, msgs);

  return { ok: true, message: msg };
}
