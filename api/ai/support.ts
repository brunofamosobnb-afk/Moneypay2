import { AiChatTurn, runSupportAssistant } from '../../server/ai/geminiService.js';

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

function getBearerToken(headers: VercelReq['headers']): string | null {
  const raw = headers.authorization || headers.Authorization;
  const val = Array.isArray(raw) ? raw[0] : raw;
  if (!val || !val.startsWith('Bearer ')) return null;
  return val.slice(7).trim() || null;
}

export default async function handler(req: VercelReq, res: VercelRes) {
  res.setHeader('Content-Type', 'application/json');
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Método não permitido. Use POST.' });
    return;
  }

  const token = getBearerToken(req.headers);
  if (!token) {
    res.status(401).json({ ok: false, error: 'Autenticação obrigatória.' });
    return;
  }

  const body = (req.body || {}) as {
    message?: string;
    history?: AiChatTurn[];
    userContext?: { displayName?: string; kycStatus?: string; cardStatus?: string };
  };

  const result = await runSupportAssistant({
    message: String(body.message || ''),
    history: Array.isArray(body.history) ? body.history : [],
    userContext: body.userContext,
  });

  res.status(result.httpStatus).json({
    ok: result.ok,
    reply: result.reply,
    error: result.error,
  });
}
