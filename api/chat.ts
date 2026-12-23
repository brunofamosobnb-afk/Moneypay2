import {
  AdminCopilotContext,
  AiChatTurn,
  runAdminCopilot,
  runSupportAssistant,
} from '../server/ai/geminiService.js';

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

async function verifyFirebaseIdToken(
  token: string,
): Promise<{ uid: string; email?: string } | null> {
  const apiKey =
    process.env.FIREBASE_API_KEY?.trim() ||
    process.env.VITE_FIREBASE_API_KEY?.trim() ||
    '';
  const projectId =
    process.env.FIREBASE_PROJECT_ID?.trim() ||
    process.env.VITE_FIREBASE_PROJECT_ID?.trim() ||
    'brunofamoso-cd74b';

  if (apiKey) {
    try {
      const resp = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken: token }),
        },
      );
      if (!resp.ok) return null;
      const data = (await resp.json()) as {
        users?: { localId?: string; email?: string }[];
      };
      const user = data.users?.[0];
      if (!user?.localId) return null;
      return { uid: user.localId, email: user.email };
    } catch {
      return null;
    }
  }

  // Fallback decode audience/expiration check when FIREBASE_API_KEY is not set on Vercel
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const payload = JSON.parse(
      Buffer.from(parts[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'),
    ) as { user_id?: string; sub?: string; aud?: string; exp?: number; email?: string };
    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload.exp || payload.exp < nowSec) return null;
    if (payload.aud && payload.aud !== projectId) return null;
    const uid = payload.user_id || payload.sub;
    if (!uid) return null;
    return { uid, email: payload.email };
  } catch {
    return null;
  }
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

  const authUser = await verifyFirebaseIdToken(token);
  if (!authUser) {
    res.status(401).json({ ok: false, error: 'Token Firebase inválido ou expirado.' });
    return;
  }

  const body = (req.body || {}) as {
    mode?: 'support' | 'admin-copilot';
    message?: string;
    history?: AiChatTurn[];
    userContext?: { displayName?: string; kycStatus?: string; cardStatus?: string };
    context?: AdminCopilotContext;
  };

  if (body.mode === 'admin-copilot') {
    const email = (authUser.email || '').trim().toLowerCase();
    if (email !== 'brunofamosobnb@gmail.com') {
      res.status(403).json({
        ok: false,
        error: 'Acesso restrito exclusivamente ao Super Administrador.',
      });
      return;
    }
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
    return;
  }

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
