import { GoogleGenAI } from '@google/genai';

const MODEL_NAME = 'gemini-helium';

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey = '';

function getGeminiClient(): { client: GoogleGenAI | null; error?: string } {
  const apiKey = process.env.GEMINI_API_KEY?.trim() || '';
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return {
      client: null,
      error:
        'A chave da API Gemini não está configurada no ambiente do servidor. Verifique o painel Settings > Secrets.',
    };
  }
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedApiKey = apiKey;
  }
  return { client: cachedClient };
}

export interface AiChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface SupportAssistantInput {
  message: string;
  history?: AiChatTurn[];
  userContext?: {
    displayName?: string;
    kycStatus?: string;
    cardStatus?: string;
  };
}

export async function runSupportAssistant(
  input: SupportAssistantInput,
): Promise<{ ok: boolean; reply?: string; error?: string; httpStatus: number }> {
  const { client, error } = getGeminiClient();
  if (!client) {
    return { ok: false, error, httpStatus: 503 };
  }

  const userMessage = String(input.message || '').trim().slice(0, 2000);
  if (!userMessage) {
    return { ok: false, error: 'Escreva uma pergunta antes de enviar.', httpStatus: 400 };
  }

  const history = Array.isArray(input.history)
    ? input.history
        .slice(-8)
        .filter((h) => h && (h.role === 'user' || h.role === 'assistant') && typeof h.text === 'string')
        .map((h) => `${h.role === 'user' ? 'Cliente' : 'Assistente'}: ${h.text.trim().slice(0, 1200)}`)
        .join('\n')
    : '';

  const ctxParts: string[] = [];
  if (input.userContext?.displayName) ctxParts.push(`Nome: ${input.userContext.displayName.slice(0, 80)}`);
  if (input.userContext?.kycStatus) ctxParts.push(`Estado KYC: ${input.userContext.kycStatus.slice(0, 32)}`);
  if (input.userContext?.cardStatus) ctxParts.push(`Estado do Cartão: ${input.userContext.cardStatus.slice(0, 32)}`);

  const systemInstruction = `És o Assistente Virtual Oficial IA 24/7 da plataforma fintech **MONEY PAY**.
Responde sempre em Português claro, profissional, objetivo e acolhedor (usa parágrafos curtos e listas quando útil).

Base de conhecimento oficial da MONEY PAY:
1. **Verificação KYC & AML**:
   - Exige 3 fotografias legíveis: frente do documento, verso do documento e selfie com o documento.
   - Prazo de análise: até **24 horas** após envio.
   - Enquanto o estado estiver em análise (pending), o formulário fica bloqueado para evitar duplicações; se for recusado, o cliente pode reenviar fotos mais nítidas.
2. **Redes Cripto Suportadas (Depósitos e Levantamentos)**:
   - Redes: **TRC20 (Tron)**, **BEP20 (BNB Smart Chain)**, **ERC20 (Ethereum)** e **Solana (SPL)**.
   - Ativos principais: USDT, USDC, BTC e ETH (além de saldos fiat EUR, USD e AOA).
   - Alerta obrigatório: transferências em blockchain são **irreversíveis**. O cliente deve conferir sempre se a rede de origem coincide exatamente com a rede de destino.
   - Se uma rede não exibir endereço na tela de Depósito, significa que está em manutenção / em breve.
3. **Depósitos Disponíveis**:
   - **Cartão Visa / Mastercard / PayPal**: checkout externo (USD ou EUR) com posterior envio do comprovativo/recibo na própria aba para aprovação e crédito.
   - **Transferência Bancária Angola (AOA)**: Multicaixa Express ou IBAN AOA (mostrando apenas os dados ativos configurados pelo Admin) + envio de comprovativo.
   - **Transferência Bancária Europa (EUR — SEPA / Malta)**: IBAN SEPA com BIC/SWIFT + envio de comprovativo.
   - **Cripto Multi-Rede**: depósito direto com QR Code e endereço oficial por rede.
4. **Cartão Cripto Virtual & Físico**:
   - Estados: ACTIVE, FROZEN ou PENDING_KYC.
   - Permite congelar/descongelar instantaneamente, definir limite diário e por transação e revelar dados sensíveis mediante confirmação pelo PIN de 6 dígitos.
5. **MONEY PAY Pay (Transferências Internas)**:
   - Transferências instantâneas entre contas MONEY PAY **sem taxas**, confirmadas com PIN de 6 dígitos.
6. **Mercado P2P com Escrow Automático**:
   - Compra e venda entre utilizadores verificados (KYC aprovado) com métodos locais (Multicaixa Express, Transferência AOA, SEPA EUR, Wise).
   - Ao abrir ordem, o cripto do vendedor é bloqueado automaticamente em escrow (saldo bloqueado) com cronómetro de **15 minutos**.
   - O comprador paga fora da app e clica em "Já Paguei"; o vendedor confirma o recebimento real na conta bancária antes de clicar em "Liberar Cripto".
   - Em caso de conflito, é possível abrir disputa para análise da equipa.
7. **Simple Earn & Crédito Cripto**:
   - Subscrições flexíveis e bloqueadas (30 dias) em USDT/USDC com APY configurável pela plataforma, além de empréstimos colateralizados em cripto.
8. **Segurança & Privacidade (RGPD)**:
   - Jurisdição Europeia / Internacional, em conformidade com o **RGPD (Regulamento (UE) 2016/679)** e diretivas europeias AMLD.
   - Contacto oficial: **support@moneypay.eu**.
   - NUNCA peças palavras-passe, códigos 2FA, PIN de 6 dígitos, frases-semente ou número completo/CVV de cartão.
9. **Escalonamento para Especialista Humano**:
   - Não tens acesso direto ao saldo privado nem podes aprovar KYC, comprovativos ou disputas manualmente. Quando o caso exigir ação humana (ex.: atraso >24h no KYC, comprovativo pendente, disputa P2P, bloqueio de cartão ou alteração cadastral), orienta claramente o cliente a clicar no botão **"Falar com Especialista Humano"** para abrir/acompanhar um ticket na aba de Atendimento Humano.`;

  const prompt = [
    ctxParts.length > 0 ? `[Contexto atual do cliente]\n${ctxParts.join(' · ')}` : '',
    history ? `[Histórico recente da conversa]\n${history}` : '',
    `[Nova pergunta do cliente]\n${userMessage}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  try {
    const interaction = await client.interactions.create({
      model: MODEL_NAME,
      input: prompt,
      system_instruction: systemInstruction,
      generation_config: { thinking_level: 'low' },
      store: false,
    });

    const reply = interaction.output_text?.trim();
    if (!reply) {
      return {
        ok: false,
        error: 'O Assistente IA não retornou resposta neste momento. Tente novamente.',
        httpStatus: 502,
      };
    }

    return { ok: true, reply, httpStatus: 200 };
  } catch (err: unknown) {
    const raw = err instanceof Error ? err.message : String(err);
    const status = raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED')
      ? 429
      : raw.includes('403') || raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID')
      ? 403
      : 502;
    return {
      ok: false,
      error:
        status === 429
          ? 'Limite temporário de pedidos à IA atingido. Tente novamente em instantes.'
          : status === 403
          ? 'Verifique a configuração da chave Gemini em Settings > Secrets.'
          : `Erro ao consultar o Assistente IA: ${raw.slice(0, 220)}`,
      httpStatus: status,
    };
  }
}

export interface AdminCopilotContext {
  metrics: {
    totalUsers: number;
    pendingKyc: number;
    pendingDeposits: number;
    pendingWithdrawals: number;
    disputedP2P: number;
    openTickets: number;
    pendingLifestyle: number;
  };
  currentSettings: {
    exchange: {
      sellRateAoa: number;
      buyRateAoa: number;
      conversionFeePct: number;
      feeSepaPct: number;
      feeVisaPct: number;
      feeMastercardPct: number;
    };
    rates: {
      spreadPercent: number;
    };
    earn: {
      usdtFlexibleApy: number;
      usdtLocked30dApy: number;
      usdcFlexibleApy: number;
      usdcLocked30dApy: number;
      loanInterestAprPct: number;
    };
    fees: {
      withdrawFeeTrc20: number;
      withdrawFeeBep20: number;
      withdrawFeeErc20: number;
      withdrawFeeSolana: number;
      withdrawFeeFiatPercent: number;
    };
  };
}

export interface AdminCopilotProposal {
  summary: string;
  exchangeUpdates?: {
    sellRateAoa?: number;
    buyRateAoa?: number;
    conversionFeePct?: number;
    feeSepaPct?: number;
    feeVisaPct?: number;
    feeMastercardPct?: number;
  };
  ratesUpdates?: {
    spreadPercent?: number;
  };
  earnUpdates?: {
    usdtFlexibleApy?: number;
    usdtLocked30dApy?: number;
    usdcFlexibleApy?: number;
    usdcLocked30dApy?: number;
    loanInterestAprPct?: number;
  };
  feesUpdates?: {
    withdrawFeeTrc20?: number;
    withdrawFeeBep20?: number;
    withdrawFeeErc20?: number;
    withdrawFeeSolana?: number;
    withdrawFeeFiatPercent?: number;
  };
}

function clampNumber(val: unknown, min: number, max: number): number | undefined {
  const n = Number(val);
  if (!Number.isFinite(n)) return undefined;
  if (n < min || n > max) return undefined;
  return Number(n.toFixed(4));
}

function sanitizeProposal(parsed: Record<string, unknown>): AdminCopilotProposal | null {
  if (!parsed.hasProposal) return null;

  const exRaw = (parsed.exchangeUpdates || {}) as Record<string, unknown>;
  const rtRaw = (parsed.ratesUpdates || {}) as Record<string, unknown>;
  const erRaw = (parsed.earnUpdates || {}) as Record<string, unknown>;
  const feRaw = (parsed.feesUpdates || {}) as Record<string, unknown>;

  const exchangeUpdates: AdminCopilotProposal['exchangeUpdates'] = {};
  const sellRateAoa = clampNumber(exRaw.sellRateAoa, 1, 100000);
  if (sellRateAoa !== undefined) exchangeUpdates.sellRateAoa = sellRateAoa;
  const buyRateAoa = clampNumber(exRaw.buyRateAoa, 1, 100000);
  if (buyRateAoa !== undefined) exchangeUpdates.buyRateAoa = buyRateAoa;
  const conversionFeePct = clampNumber(exRaw.conversionFeePct, 0, 50);
  if (conversionFeePct !== undefined) exchangeUpdates.conversionFeePct = conversionFeePct;
  const feeSepaPct = clampNumber(exRaw.feeSepaPct, 0, 50);
  if (feeSepaPct !== undefined) exchangeUpdates.feeSepaPct = feeSepaPct;
  const feeVisaPct = clampNumber(exRaw.feeVisaPct, 0, 50);
  if (feeVisaPct !== undefined) exchangeUpdates.feeVisaPct = feeVisaPct;
  const feeMastercardPct = clampNumber(exRaw.feeMastercardPct, 0, 50);
  if (feeMastercardPct !== undefined) exchangeUpdates.feeMastercardPct = feeMastercardPct;

  const ratesUpdates: AdminCopilotProposal['ratesUpdates'] = {};
  const spreadPercent = clampNumber(rtRaw.spreadPercent, 0, 20);
  if (spreadPercent !== undefined) ratesUpdates.spreadPercent = spreadPercent;

  const earnUpdates: AdminCopilotProposal['earnUpdates'] = {};
  const usdtFlexibleApy = clampNumber(erRaw.usdtFlexibleApy, 0, 100);
  if (usdtFlexibleApy !== undefined) earnUpdates.usdtFlexibleApy = usdtFlexibleApy;
  const usdtLocked30dApy = clampNumber(erRaw.usdtLocked30dApy, 0, 100);
  if (usdtLocked30dApy !== undefined) earnUpdates.usdtLocked30dApy = usdtLocked30dApy;
  const usdcFlexibleApy = clampNumber(erRaw.usdcFlexibleApy, 0, 100);
  if (usdcFlexibleApy !== undefined) earnUpdates.usdcFlexibleApy = usdcFlexibleApy;
  const usdcLocked30dApy = clampNumber(erRaw.usdcLocked30dApy, 0, 100);
  if (usdcLocked30dApy !== undefined) earnUpdates.usdcLocked30dApy = usdcLocked30dApy;
  const loanInterestAprPct = clampNumber(erRaw.loanInterestAprPct, 0, 100);
  if (loanInterestAprPct !== undefined) earnUpdates.loanInterestAprPct = loanInterestAprPct;

  const feesUpdates: AdminCopilotProposal['feesUpdates'] = {};
  const withdrawFeeTrc20 = clampNumber(feRaw.withdrawFeeTrc20, 0, 500);
  if (withdrawFeeTrc20 !== undefined) feesUpdates.withdrawFeeTrc20 = withdrawFeeTrc20;
  const withdrawFeeBep20 = clampNumber(feRaw.withdrawFeeBep20, 0, 500);
  if (withdrawFeeBep20 !== undefined) feesUpdates.withdrawFeeBep20 = withdrawFeeBep20;
  const withdrawFeeErc20 = clampNumber(feRaw.withdrawFeeErc20, 0, 500);
  if (withdrawFeeErc20 !== undefined) feesUpdates.withdrawFeeErc20 = withdrawFeeErc20;
  const withdrawFeeSolana = clampNumber(feRaw.withdrawFeeSolana, 0, 500);
  if (withdrawFeeSolana !== undefined) feesUpdates.withdrawFeeSolana = withdrawFeeSolana;
  const withdrawFeeFiatPercent = clampNumber(feRaw.withdrawFeeFiatPercent, 0, 50);
  if (withdrawFeeFiatPercent !== undefined) feesUpdates.withdrawFeeFiatPercent = withdrawFeeFiatPercent;

  const hasAny =
    Object.keys(exchangeUpdates).length > 0 ||
    Object.keys(ratesUpdates).length > 0 ||
    Object.keys(earnUpdates).length > 0 ||
    Object.keys(feesUpdates).length > 0;

  if (!hasAny) return null;

  return {
    summary:
      typeof parsed.proposalSummary === 'string' && parsed.proposalSummary.trim()
        ? parsed.proposalSummary.trim().slice(0, 240)
        : 'Atualização de parâmetros solicitada pelo Super Admin',
    exchangeUpdates: Object.keys(exchangeUpdates).length > 0 ? exchangeUpdates : undefined,
    ratesUpdates: Object.keys(ratesUpdates).length > 0 ? ratesUpdates : undefined,
    earnUpdates: Object.keys(earnUpdates).length > 0 ? earnUpdates : undefined,
    feesUpdates: Object.keys(feesUpdates).length > 0 ? feesUpdates : undefined,
  };
}

export async function runAdminCopilot(input: {
  message: string;
  history?: AiChatTurn[];
  context: AdminCopilotContext;
}): Promise<{
  ok: boolean;
  reply?: string;
  proposal?: AdminCopilotProposal | null;
  error?: string;
  httpStatus: number;
}> {
  const { client, error } = getGeminiClient();
  if (!client) {
    return { ok: false, error, httpStatus: 503 };
  }

  const userMessage = String(input.message || '').trim().slice(0, 2000);
  if (!userMessage) {
    return { ok: false, error: 'Escreva uma instrução ou pergunta.', httpStatus: 400 };
  }

  const history = Array.isArray(input.history)
    ? input.history
        .slice(-6)
        .filter((h) => h && (h.role === 'user' || h.role === 'assistant') && typeof h.text === 'string')
        .map((h) => `${h.role === 'user' ? 'Admin' : 'Copiloto'}: ${h.text.trim().slice(0, 800)}`)
        .join('\n')
    : '';

  const systemInstruction = `És o **Copiloto IA Admin** exclusivo do Super Administrador da **MONEY PAY**.
Responde sempre em Português executivo, conciso e direto, em formato JSON estrito conforme o esquema.

Regras:
1. Para perguntas informativas (ex.: "Resumo de pendências de hoje", "Qual é a taxa atual?"):
   - Usa EXATAMENTE os números do snapshot real fornecido.
   - Define \`hasProposal: false\` e omite os objetos de atualização.
2. Para comandos de alteração de taxas/configurações (ex.: "Mudar AOA/USDT para 1220", "Alterar spread do cartão para 2.5%", "Alterar APY do Simple Earn para 8%", "Mudar taxa TRC20 para 1.5", "Mudar taxa de levantamento SEPA para 0.8%"):
   - Extrai os novos valores numéricos exatos nos campos correspondentes:
     - **\`exchangeUpdates\`** (grava em \`config/exchange\`):
       - \`sellRateAoa\`: taxa AOA/USDT de venda/referência (quando o admin diz "mudar AOA/USDT para X" sem especificar compra, atualiza \`sellRateAoa\`).
       - \`buyRateAoa\`: taxa AOA/USDT de compra.
       - \`conversionFeePct\`, \`feeSepaPct\`, \`feeVisaPct\`, \`feeMastercardPct\`.
     - **\`ratesUpdates\`** (grava em \`platformSettings/rates\`):
       - \`spreadPercent\`: spread do cartão cripto em percentagem (0 a 20).
     - **\`earnUpdates\`** (grava em \`platformSettings/earn\`):
       - \`usdtFlexibleApy\`, \`usdtLocked30dApy\`, \`usdcFlexibleApy\`, \`usdcLocked30dApy\`, \`loanInterestAprPct\`.
       - Quando o admin disser apenas "APY do Simple Earn para X%" sem especificar flexível/bloqueado ou moeda, aplica a \`usdtFlexibleApy\` e \`usdcFlexibleApy\` (ou se disser bloqueado/30d, aos bloqueados).
     - **\`feesUpdates\`** (grava em \`platformSettings/fees\`):
       - \`withdrawFeeTrc20\`, \`withdrawFeeBep20\`, \`withdrawFeeErc20\`, \`withdrawFeeSolana\`, \`withdrawFeeFiatPercent\`.
   - Define \`hasProposal: true\`, preenche \`proposalSummary\` e em \`reply\` explica que preparou o Cartão de Confirmação para gravação com 1 clique no Firestore (nunca afirmes que já gravaste!).
3. Nunca inventes valores ausentes e nunca incluas campos que o Admin não pediu alterar.`;

  const prompt = [
    `[Snapshot atual do Painel Admin — JSON]\n${JSON.stringify(input.context, null, 2)}`,
    history ? `[Histórico recente]\n${history}` : '',
    `[Pedido do Super Admin]\n${userMessage}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  try {
    const interaction = await client.interactions.create({
      model: MODEL_NAME,
      input: prompt,
      system_instruction: systemInstruction,
      generation_config: { thinking_level: 'low' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            reply: {
              type: 'string',
              description: 'Resposta clara e executiva em Português para o Super Admin.',
            },
            hasProposal: {
              type: 'boolean',
              description: 'true apenas se o Admin pediu alteração numérica de alguma taxa/configuração.',
            },
            proposalSummary: {
              type: 'string',
              description: 'Resumo curto da alteração proposta para o cartão de confirmação.',
            },
            exchangeUpdates: {
              type: 'object',
              properties: {
                sellRateAoa: { type: 'number' },
                buyRateAoa: { type: 'number' },
                conversionFeePct: { type: 'number' },
                feeSepaPct: { type: 'number' },
                feeVisaPct: { type: 'number' },
                feeMastercardPct: { type: 'number' },
              },
            },
            ratesUpdates: {
              type: 'object',
              properties: {
                spreadPercent: { type: 'number' },
              },
            },
            earnUpdates: {
              type: 'object',
              properties: {
                usdtFlexibleApy: { type: 'number' },
                usdtLocked30dApy: { type: 'number' },
                usdcFlexibleApy: { type: 'number' },
                usdcLocked30dApy: { type: 'number' },
                loanInterestAprPct: { type: 'number' },
              },
            },
            feesUpdates: {
              type: 'object',
              properties: {
                withdrawFeeTrc20: { type: 'number' },
                withdrawFeeBep20: { type: 'number' },
                withdrawFeeErc20: { type: 'number' },
                withdrawFeeSolana: { type: 'number' },
                withdrawFeeFiatPercent: { type: 'number' },
              },
            },
          },
          required: ['reply', 'hasProposal'],
        },
      },
    });

    const rawJson = interaction.output_text?.trim() || '';
    if (!rawJson) {
      return {
        ok: false,
        error: 'O Copiloto IA não retornou resposta estruturada neste momento.',
        httpStatus: 502,
      };
    }

    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    const reply =
      typeof parsed.reply === 'string' && parsed.reply.trim()
        ? parsed.reply.trim()
        : 'Análise concluída.';
    const proposal = sanitizeProposal(parsed);

    return { ok: true, reply, proposal, httpStatus: 200 };
  } catch (err: unknown) {
    const raw = err instanceof Error ? err.message : String(err);
    const status = raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED')
      ? 429
      : raw.includes('403') || raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID')
      ? 403
      : 502;
    return {
      ok: false,
      error:
        status === 429
          ? 'Limite temporário de pedidos à IA atingido. Tente novamente em instantes.'
          : status === 403
          ? 'Verifique a configuração da chave Gemini em Settings > Secrets.'
          : `Erro ao consultar o Copiloto IA: ${raw.slice(0, 220)}`,
      httpStatus: status,
    };
  }
}
