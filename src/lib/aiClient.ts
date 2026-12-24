import { auth } from './firebase';

export interface AiTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface AdminCopilotProposalClient {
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

export interface AdminCopilotContextClient {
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

const SUPPORT_SYSTEM_INSTRUCTION = `És o Assistente Virtual Oficial IA 24/7 da plataforma fintech **MONEY PAY**.
Responde sempre em Português claro, profissional, objetivo e acolhedor.

Base de conhecimento oficial:
1. KYC/AML: 3 fotos (frente, verso, selfie com documento). Análise em até 24 horas.
2. Redes cripto suportadas: TRC20 (Tron), BEP20 (BNB Smart Chain), ERC20 (Ethereum) e Solana (SPL). Transferências blockchain são irreversíveis; confira sempre a rede correta.
3. Depósitos: Cartão Visa/Mastercard/PayPal (checkout externo + comprovativo), Multicaixa Express / IBAN Angola (AOA), SEPA / Malta (EUR) e Cripto Multi-Rede.
4. Cartão Cripto Virtual & Físico: congelar/descongelar, limites diários e revelação de dados via PIN de 6 dígitos.
5. MONEY PAY Pay: transferências internas instantâneas sem taxas com PIN de 6 dígitos.
6. Mercado P2P com Escrow automático (cronómetro de 15 min) e resolução de disputas.
7. Simple Earn & Crédito Cripto.
8. Plataforma oficial usemoneypay.site, conformidade AML/KYC, quarentena preventiva de cartão e contacto oficial suporte@usemoneypay.site.
Nunca peças palavras-passe, códigos 2FA, PIN ou PAN/CVV completos. Para análise manual, indica a aba "Atendimento Humano (Tickets)".`;

const ADMIN_SYSTEM_INSTRUCTION = `És o Copiloto IA Admin exclusivo do Super Administrador da MONEY PAY.
Responde sempre em Português executivo e devolve JSON estrito:
- Perguntas informativas -> hasProposal: false, usa exatamente os números do snapshot.
- Comandos para alterar taxas/configurações -> hasProposal: true, preenche proposalSummary e apenas os objetos alterados (exchangeUpdates, ratesUpdates, earnUpdates, feesUpdates). Nunca digas que já gravaste no Firestore; diz que preparaste o Cartão de Confirmação.`;

function clampNum(val: unknown, min: number, max: number): number | undefined {
  const n = Number(val);
  if (!Number.isFinite(n) || n < min || n > max) return undefined;
  return Number(n.toFixed(4));
}

function sanitizeProposalClient(parsed: Record<string, unknown>): AdminCopilotProposalClient | null {
  if (!parsed.hasProposal) return null;
  const ex = (parsed.exchangeUpdates || {}) as Record<string, unknown>;
  const rt = (parsed.ratesUpdates || {}) as Record<string, unknown>;
  const er = (parsed.earnUpdates || {}) as Record<string, unknown>;
  const fe = (parsed.feesUpdates || {}) as Record<string, unknown>;

  const exchangeUpdates: NonNullable<AdminCopilotProposalClient['exchangeUpdates']> = {};
  const sellRateAoa = clampNum(ex.sellRateAoa, 1, 100000);
  if (sellRateAoa !== undefined) exchangeUpdates.sellRateAoa = sellRateAoa;
  const buyRateAoa = clampNum(ex.buyRateAoa, 1, 100000);
  if (buyRateAoa !== undefined) exchangeUpdates.buyRateAoa = buyRateAoa;
  const conversionFeePct = clampNum(ex.conversionFeePct, 0, 50);
  if (conversionFeePct !== undefined) exchangeUpdates.conversionFeePct = conversionFeePct;
  const feeSepaPct = clampNum(ex.feeSepaPct, 0, 50);
  if (feeSepaPct !== undefined) exchangeUpdates.feeSepaPct = feeSepaPct;
  const feeVisaPct = clampNum(ex.feeVisaPct, 0, 50);
  if (feeVisaPct !== undefined) exchangeUpdates.feeVisaPct = feeVisaPct;
  const feeMastercardPct = clampNum(ex.feeMastercardPct, 0, 50);
  if (feeMastercardPct !== undefined) exchangeUpdates.feeMastercardPct = feeMastercardPct;

  const ratesUpdates: NonNullable<AdminCopilotProposalClient['ratesUpdates']> = {};
  const spreadPercent = clampNum(rt.spreadPercent, 0, 20);
  if (spreadPercent !== undefined) ratesUpdates.spreadPercent = spreadPercent;

  const earnUpdates: NonNullable<AdminCopilotProposalClient['earnUpdates']> = {};
  const usdtFlexibleApy = clampNum(er.usdtFlexibleApy, 0, 100);
  if (usdtFlexibleApy !== undefined) earnUpdates.usdtFlexibleApy = usdtFlexibleApy;
  const usdtLocked30dApy = clampNum(er.usdtLocked30dApy, 0, 100);
  if (usdtLocked30dApy !== undefined) earnUpdates.usdtLocked30dApy = usdtLocked30dApy;
  const usdcFlexibleApy = clampNum(er.usdcFlexibleApy, 0, 100);
  if (usdcFlexibleApy !== undefined) earnUpdates.usdcFlexibleApy = usdcFlexibleApy;
  const usdcLocked30dApy = clampNum(er.usdcLocked30dApy, 0, 100);
  if (usdcLocked30dApy !== undefined) earnUpdates.usdcLocked30dApy = usdcLocked30dApy;
  const loanInterestAprPct = clampNum(er.loanInterestAprPct, 0, 100);
  if (loanInterestAprPct !== undefined) earnUpdates.loanInterestAprPct = loanInterestAprPct;

  const feesUpdates: NonNullable<AdminCopilotProposalClient['feesUpdates']> = {};
  const withdrawFeeTrc20 = clampNum(fe.withdrawFeeTrc20, 0, 500);
  if (withdrawFeeTrc20 !== undefined) feesUpdates.withdrawFeeTrc20 = withdrawFeeTrc20;
  const withdrawFeeBep20 = clampNum(fe.withdrawFeeBep20, 0, 500);
  if (withdrawFeeBep20 !== undefined) feesUpdates.withdrawFeeBep20 = withdrawFeeBep20;
  const withdrawFeeErc20 = clampNum(fe.withdrawFeeErc20, 0, 500);
  if (withdrawFeeErc20 !== undefined) feesUpdates.withdrawFeeErc20 = withdrawFeeErc20;
  const withdrawFeeSolana = clampNum(fe.withdrawFeeSolana, 0, 500);
  if (withdrawFeeSolana !== undefined) feesUpdates.withdrawFeeSolana = withdrawFeeSolana;
  const withdrawFeeFiatPercent = clampNum(fe.withdrawFeeFiatPercent, 0, 50);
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
        : 'Atualização solicitada pelo Super Admin',
    exchangeUpdates: Object.keys(exchangeUpdates).length ? exchangeUpdates : undefined,
    ratesUpdates: Object.keys(ratesUpdates).length ? ratesUpdates : undefined,
    earnUpdates: Object.keys(earnUpdates).length ? earnUpdates : undefined,
    feesUpdates: Object.keys(feesUpdates).length ? feesUpdates : undefined,
  };
}

async function tryServerJsonPost(
  url: string,
  payload: Record<string, unknown>,
  idToken?: string | null,
): Promise<{ status: 'ok'; data: Record<string, unknown> } | { status: 'missing' } | { status: 'error'; error: string }> {
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (idToken) headers.Authorization = `Bearer ${idToken}`;
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    const contentType = res.headers.get('content-type') || '';
    if (res.status === 404 || res.status === 405 || !contentType.includes('application/json')) {
      return { status: 'missing' };
    }

    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!data) return { status: 'missing' };

    if (!res.ok || !data.ok) {
      return {
        status: 'error',
        error: typeof data.error === 'string' ? data.error : 'Não foi possível obter resposta da IA.',
      };
    }

    return { status: 'ok', data };
  } catch {
    return { status: 'missing' };
  }
}

export async function askSupportAI(params: {
  message: string;
  history: AiTurn[];
  userContext?: { displayName?: string; kycStatus?: string; cardStatus?: string };
}): Promise<{ ok: boolean; reply?: string; error?: string }> {
  const idToken = await auth.currentUser?.getIdToken().catch(() => null);
  const body = {
    mode: 'support' as const,
    message: params.message,
    history: params.history,
    userContext: params.userContext,
  };

  // 1. Primary server-side route (Express server.ts or Vercel /api/ai/support.ts)
  const primary = await tryServerJsonPost('/api/ai/support', body, idToken);
  if (primary.status === 'ok' && typeof primary.data.reply === 'string') {
    return { ok: true, reply: primary.data.reply };
  }
  if (primary.status === 'error') {
    return { ok: false, error: primary.error };
  }

  // 2. Fallback serverless route (/api/chat)
  const fallback = await tryServerJsonPost('/api/chat', body, idToken);
  if (fallback.status === 'ok' && typeof fallback.data.reply === 'string') {
    return { ok: true, reply: fallback.data.reply };
  }
  if (fallback.status === 'error') {
    return { ok: false, error: fallback.error };
  }

  // 3. Explicit static Vite fallback using VITE_GEMINI_API_KEY (only if server routes are absent)
  const viteKey = (import.meta.env.VITE_GEMINI_API_KEY as string | undefined)?.trim();
  if (viteKey && viteKey !== 'MY_GEMINI_API_KEY') {
    try {
      const { GoogleGenAI } = await import('@google/genai');
      const ai = new GoogleGenAI({ apiKey: viteKey });
      const transcript = params.history
        .slice(-8)
        .map((h) => `${h.role === 'user' ? 'Cliente' : 'Assistente'}: ${h.text}`)
        .join('\n');
      const prompt = [
        params.userContext?.kycStatus ? `[KYC: ${params.userContext.kycStatus}]` : '',
        transcript ? `[Histórico]\n${transcript}` : '',
        `[Pergunta]\n${params.message}`,
      ]
        .filter(Boolean)
        .join('\n\n');

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: prompt,
        system_instruction: SUPPORT_SYSTEM_INSTRUCTION,
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const reply = interaction.output_text?.trim();
      if (reply) return { ok: true, reply };
      return { ok: false, error: 'O Assistente IA não retornou resposta neste momento.' };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, error: `Erro ao consultar Gemini: ${msg.slice(0, 180)}` };
    }
  }

  return {
    ok: false,
    error:
      'Endpoint de IA indisponível neste deploy. Configure GEMINI_API_KEY nas variáveis do servidor Vercel (ou VITE_GEMINI_API_KEY para deploy estático).',
  };
}

export async function askAdminCopilotAI(params: {
  message: string;
  history: AiTurn[];
  context: AdminCopilotContextClient;
}): Promise<{ ok: boolean; reply?: string; proposal?: AdminCopilotProposalClient | null; error?: string }> {
  const idToken = await auth.currentUser?.getIdToken().catch(() => null);
  const body = {
    mode: 'admin-copilot' as const,
    message: params.message,
    history: params.history,
    context: params.context,
  };

  // 1. Primary server-side route
  const primary = await tryServerJsonPost('/api/ai/admin-copilot', body, idToken);
  if (primary.status === 'ok' && typeof primary.data.reply === 'string') {
    return {
      ok: true,
      reply: primary.data.reply,
      proposal: (primary.data.proposal as AdminCopilotProposalClient | null) ?? null,
    };
  }
  if (primary.status === 'error') {
    return { ok: false, error: primary.error };
  }

  // 2. Fallback serverless route (/api/chat)
  const fallback = await tryServerJsonPost('/api/chat', body, idToken);
  if (fallback.status === 'ok' && typeof fallback.data.reply === 'string') {
    return {
      ok: true,
      reply: fallback.data.reply,
      proposal: (fallback.data.proposal as AdminCopilotProposalClient | null) ?? null,
    };
  }
  if (fallback.status === 'error') {
    return { ok: false, error: fallback.error };
  }

  // 3. Explicit static Vite fallback using VITE_GEMINI_API_KEY
  const viteKey = (import.meta.env.VITE_GEMINI_API_KEY as string | undefined)?.trim();
  if (viteKey && viteKey !== 'MY_GEMINI_API_KEY') {
    try {
      const { GoogleGenAI } = await import('@google/genai');
      const ai = new GoogleGenAI({ apiKey: viteKey });
      const transcript = params.history
        .slice(-6)
        .map((h) => `${h.role === 'user' ? 'Admin' : 'Copiloto'}: ${h.text}`)
        .join('\n');
      const prompt = [
        `[Snapshot Admin]\n${JSON.stringify(params.context, null, 2)}`,
        transcript ? `[Histórico]\n${transcript}` : '',
        `[Pedido]\n${params.message}`,
      ]
        .filter(Boolean)
        .join('\n\n');

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: prompt,
        system_instruction: ADMIN_SYSTEM_INSTRUCTION,
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              reply: { type: 'string' },
              hasProposal: { type: 'boolean' },
              proposalSummary: { type: 'string' },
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

      const raw = interaction.output_text?.trim() || '';
      if (!raw) return { ok: false, error: 'O Copiloto IA não retornou resposta.' };
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      return {
        ok: true,
        reply: typeof parsed.reply === 'string' ? parsed.reply.trim() : 'Análise concluída.',
        proposal: sanitizeProposalClient(parsed),
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, error: `Erro ao consultar Gemini: ${msg.slice(0, 180)}` };
    }
  }

  return {
    ok: false,
    error:
      'Endpoint de IA indisponível neste deploy. Configure GEMINI_API_KEY nas variáveis do servidor Vercel (ou VITE_GEMINI_API_KEY para deploy estático).',
  };
}
