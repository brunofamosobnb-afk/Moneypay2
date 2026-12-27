import type { IncomingMessage, ServerResponse } from 'node:http';
import app from '../server.js';

export const config = {
  api: {
    bodyParser: false,
  },
};

type VercelIncomingRequest = IncomingMessage & {
  url?: string;
  headers: Record<string, string | string[] | undefined>;
};

export default function handler(req: VercelIncomingRequest, res: ServerResponse) {
  if (req.url && req.url.startsWith('/api/index')) {
    const orig = req.headers['x-vercel-original-url'] || req.headers['x-forwarded-uri'];
    const origStr = Array.isArray(orig) ? orig[0] : orig;
    if (typeof origStr === 'string' && origStr.startsWith('/api/')) {
      req.url = origStr;
    }
  }
  return app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
}
