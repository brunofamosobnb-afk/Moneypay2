import {
  AdminCopilotContext,
  AiChatTurn,
  runAdminCopilot,
} from '../../server/ai/geminiService.js';
import { resolveAuthorizedPrincipal } from '../_lib/authRbac.js';

interface VercelReq {
  method?: string;
  body?: Record<string, unknown>;
  headers: Record<string, string | string[] | undefined>;
}

interface VercelRes {
  status: (code: number) => VercelRes;
  json: (payload: unknown) => void;
  setHeader: (name: string, value: string) => void;
}

function extractAuthHeader(headers: VercelReq['headers']): string {
  const raw = headers.authorization || headers.Authorization;
  const val = Array.isArray(raw) ? raw[0] : raw;
  return typeof val === 'string' ? val : '';
}

export default async function handler(req: VercelReq, res: VercelRes) {
  res.setHeader('Content-Type', 'application/json');
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Método não permitido. Use POST.' });
    return;
  }

  const authHeader = extractAuthHeader(req.headers);
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ ok: false, error: 'Autenticação obrigatória.' });
    return;
  }

  const principal = await resolveAuthorizedPrincipal(authHeader);
  if (!principal) {
    res.status(401).json({ ok: false, error: 'Token Firebase inválido ou expirado.' });
    return;
  }

  if (!principal.isMasterAdmin) {
    res.status(403).json({
      ok: false,
      error: 'Acesso restrito exclusivamente ao Master Admin.',
    });
    return;
  }

  const body = (req.body || {}) as {
    message?: string;
    history?: AiChatTurn[];
    context?: AdminCopilotContext;
  };

  if (!body.context || typeof body.context !== 'object') {
    res.status(400).json({ ok: false, error: 'Contexto do painel Admin em falta.' });
    return;
  }

  const result = await runAdminCopilot({
    message: String(body.message || ''),
    history: Array.isArray(body.history) ? body.history : [],
    context: body.context,
  });

  res.status(result.httpStatus).json({
    ok: result.ok,
    reply: result.reply,
    proposal: result.proposal ?? null,
    error: result.error,
  });
}
