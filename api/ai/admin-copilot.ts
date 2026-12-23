import {
  AdminCopilotContext,
  AiChatTurn,
  runAdminCopilot,
} from '../../server/ai/geminiService.js';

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

function getEmailFromBearer(headers: VercelReq['headers']): string {
  const raw = headers.authorization || headers.Authorization;
  const val = Array.isArray(raw) ? raw[0] : raw;
  if (!val || !val.startsWith('Bearer ')) return '';
  const token = val.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3) return '';
  try {
    const payload = JSON.parse(
      Buffer.from(parts[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'),
    ) as { email?: string; exp?: number };
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return '';
    return (payload.email || '').trim().toLowerCase();
  } catch {
    return '';
  }
}

export default async function handler(req: VercelReq, res: VercelRes) {
  res.setHeader('Content-Type', 'application/json');
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Método não permitido. Use POST.' });
    return;
  }

  const email = getEmailFromBearer(req.headers);
  if (email !== 'brunofamosobnb@gmail.com') {
    res.status(403).json({
      ok: false,
      error: 'Acesso restrito exclusivamente ao Super Administrador.',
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
