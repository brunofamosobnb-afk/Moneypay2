import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';

export type TransakProxyMode = 'direct' | 'relay_https' | 'http_tunnel' | 'invalid';

export interface TransakProxyConfig {
  mode: TransakProxyMode;
  configured: boolean;
  viaProxy: boolean;
  /** Cleaned base URL for relay_https mode only (never contains credentials). */
  relayBaseUrl?: string;
  /** Parsed proxy metadata for http_tunnel mode only (internal server use; never serialize to clients/logs). */
  tunnel?: {
    protocol: 'http:' | 'https:';
    hostname: string;
    port: number;
    hasAuth: boolean;
    authHeader?: string;
  };
  /** Safe user-facing reason when configuration is invalid (never contains credentials or raw URL). */
  error?: string;
}

const ALLOWED_TRANSAK_HOSTS = new Set([
  'api-stg.transak.com',
  'api.transak.com',
  'api-gateway-stg.transak.com',
  'api-gateway.transak.com',
]);

const KNOWN_TUNNEL_PORTS = new Set([1080, 3128, 8000, 8080, 8443, 8888, 9090, 9292, 9293]);

function cleanEnvString(value?: string): string {
  return String(value || '').replace(/^['"]|['"]$/g, '').trim();
}

export function sanitizeTransportError(raw: unknown): string {
  const text = raw instanceof Error ? raw.message : String(raw || 'Erro de comunicação');
  return text
    .replace(/https?:\/\/[^\s/@]+:[^\s/@]+@/gi, 'https://[redacted]@')
    .replace(/proxy-authorization\s*:\s*[^\r\n,;]+/gi, 'proxy-authorization: [redacted]')
    .replace(/basic\s+[A-Za-z0-9+/=]{8,}/gi, 'Basic [redacted]')
    .slice(0, 240)
    .trim();
}

export function isTransakCloudflareHtml(rawText: string, contentType?: string | null): boolean {
  const ct = String(contentType || '').toLowerCase();
  const sample = String(rawText || '').slice(0, 4000);
  if (
    /cloudflare|attention required|cf-browser-verification|cf-error-details|just a moment|ray id|error 1020|error 1015/i.test(
      sample,
    )
  ) {
    return true;
  }
  return ct.includes('text/html') && /<!doctype html|<html/i.test(sample);
}

/**
 * Classifies TRANSAK_PROXY_URL without ever assuming compatibility between
 * an HTTPS `?target=` relay and a conventional HTTP/HTTPS CONNECT forward proxy.
 *
 * Optional override via `TRANSAK_PROXY_MODE`: `relay` | `proxy`.
 */
export function detectTransakProxyConfig(
  rawProxyUrl?: string,
  rawProxyModeOverride?: string,
): TransakProxyConfig {
  const cleaned = cleanEnvString(rawProxyUrl).replace(/\/+$/, '');
  if (!cleaned) {
    return { mode: 'direct', configured: false, viaProxy: false };
  }

  let parsed: URL;
  try {
    parsed = new URL(cleaned);
  } catch {
    return {
      mode: 'invalid',
      configured: true,
      viaProxy: false,
      error: 'TRANSAK_PROXY_URL inválida (URL malformada).',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      mode: 'invalid',
      configured: true,
      viaProxy: false,
      error: 'TRANSAK_PROXY_URL deve utilizar protocolo http:// ou https://.',
    };
  }

  const hostLower = parsed.hostname.toLowerCase();
  if (
    hostLower === '169.254.169.254' ||
    hostLower === 'metadata.google.internal' ||
    hostLower === 'localhost' ||
    hostLower === '127.0.0.1' ||
    hostLower === '::1' ||
    hostLower === '[::1]'
  ) {
    return {
      mode: 'invalid',
      configured: true,
      viaProxy: false,
      error: 'TRANSAK_PROXY_URL aponta para endereço local ou de metadados não permitido.',
    };
  }

  const override = cleanEnvString(rawProxyModeOverride).toLowerCase();
  const hasAuth = Boolean(parsed.username || parsed.password);
  const explicitPort = parsed.port ? Number(parsed.port) : parsed.protocol === 'https:' ? 443 : 80;
  const hasNonRootPath = parsed.pathname && parsed.pathname !== '/';
  const looksLikeRelayPath = /\/(proxy|relay|transak|forward)(\/|$)/i.test(parsed.pathname || '');
  const looksLikeRelayHost = /workers\.dev|vercel\.app|netlify\.app|run\.app|cloudfunctions\.net/i.test(
    hostLower,
  );
  const looksLikeTunnelHost = /quotaguard|fixie|proxymesh|proxy\.|egress\./i.test(hostLower);

  let mode: TransakProxyMode;
  if (override === 'proxy' || override === 'tunnel' || override === 'http_tunnel') {
    mode = 'http_tunnel';
  } else if (override === 'relay' || override === 'relay_https') {
    if (hasAuth) {
      return {
        mode: 'invalid',
        configured: true,
        viaProxy: false,
        error:
          'TRANSAK_PROXY_URL contém credenciais, incompatível com TRANSAK_PROXY_MODE=relay (use proxy convencional).',
      };
    }
    mode = 'relay_https';
  } else if (hasAuth || KNOWN_TUNNEL_PORTS.has(explicitPort) || (looksLikeTunnelHost && !looksLikeRelayPath)) {
    mode = 'http_tunnel';
  } else if (parsed.protocol === 'https:' && (hasNonRootPath || looksLikeRelayHost || parsed.search.includes('target'))) {
    mode = 'relay_https';
  } else if (parsed.protocol === 'http:') {
    mode = 'http_tunnel';
  } else {
    // Plain https://host without path or credentials: default safely to relay_https (previous contract)
    mode = 'relay_https';
  }

  if (mode === 'relay_https') {
    if (parsed.protocol !== 'https:' && override !== 'relay') {
      return {
        mode: 'invalid',
        configured: true,
        viaProxy: false,
        error: 'Modo relay exige HTTPS em TRANSAK_PROXY_URL.',
      };
    }
    // Strip any trailing ?target=... if operator pasted a full template
    const baseWithoutEmptyTarget = cleaned.replace(/[?&]target=$/i, '');
    return {
      mode: 'relay_https',
      configured: true,
      viaProxy: true,
      relayBaseUrl: baseWithoutEmptyTarget,
    };
  }

  // Conventional HTTP/HTTPS CONNECT forward proxy
  const rawUser = parsed.username ? decodeURIComponent(parsed.username) : '';
  const rawPass = parsed.password ? decodeURIComponent(parsed.password) : '';
  const authHeader = hasAuth
    ? `Basic ${Buffer.from(`${rawUser}:${rawPass}`, 'utf8').toString('base64')}`
    : undefined;

  return {
    mode: 'http_tunnel',
    configured: true,
    viaProxy: true,
    tunnel: {
      protocol: parsed.protocol,
      hostname: parsed.hostname,
      port: explicitPort,
      hasAuth,
      authHeader,
    },
  };
}

function assertAllowedTransakTarget(targetUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(targetUrl);
  } catch {
    throw new Error('URL de destino Transak inválida.');
  }
  if (parsed.protocol !== 'https:' || !ALLOWED_TRANSAK_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error('Destino não autorizado para o transporte Transak.');
  }
  return parsed;
}

function performHttpTunnelRequest(
  proxy: NonNullable<TransakProxyConfig['tunnel']>,
  target: URL,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  return new Promise<Response>((resolve, reject) => {
    let settled = false;
    const finishError = (err: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error(sanitizeTransportError(err)));
    };

    const targetPort = target.port ? Number(target.port) : 443;
    const connectHeaders: Record<string, string> = {
      Host: `${target.hostname}:${targetPort}`,
    };
    if (proxy.authHeader) {
      connectHeaders['Proxy-Authorization'] = proxy.authHeader;
    }

    const proxyClient = proxy.protocol === 'https:' ? https : http;
    const connectReq = proxyClient.request({
      host: proxy.hostname,
      port: proxy.port,
      method: 'CONNECT',
      path: `${target.hostname}:${targetPort}`,
      headers: connectHeaders,
      ...(proxy.protocol === 'https:' ? { rejectUnauthorized: true } : {}),
    });

    const timer = setTimeout(() => {
      connectReq.destroy();
      finishError(new Error('Timeout na ligação através do proxy Transak.'));
    }, timeoutMs);

    const onAbort = () => {
      connectReq.destroy();
      finishError(new Error('Pedido Transak cancelado por timeout.'));
    };
    if (init.signal) {
      if (init.signal.aborted) {
        onAbort();
        return;
      }
      init.signal.addEventListener('abort', onAbort, { once: true });
    }

    const cleanupAbort = () => {
      if (init.signal) init.signal.removeEventListener('abort', onAbort);
    };

    connectReq.on('error', (err) => {
      cleanupAbort();
      finishError(err);
    });

    connectReq.on('connect', (proxyRes, socket) => {
      if ((proxyRes.statusCode || 0) !== 200) {
        socket.destroy();
        cleanupAbort();
        const code = proxyRes.statusCode || 502;
        const msg =
          code === 407
            ? 'Proxy rejeitou autenticação (HTTP 407). Verifique as credenciais em TRANSAK_PROXY_URL.'
            : `Proxy falhou ao abrir túnel CONNECT (HTTP ${code}).`;
        finishError(new Error(msg));
        return;
      }

      const tlsSocket = tls.connect({
        socket,
        servername: target.hostname,
        rejectUnauthorized: true,
      });

      tlsSocket.on('error', (err) => {
        cleanupAbort();
        finishError(err);
      });

      const method = (init.method || 'GET').toUpperCase();
      const outgoingHeaders = new Headers(init.headers);
      outgoingHeaders.set('Host', target.host);
      outgoingHeaders.set('Connection', 'close');

      const bodyBuf =
        init.body === undefined || init.body === null
          ? null
          : typeof init.body === 'string'
          ? Buffer.from(init.body, 'utf8')
          : init.body instanceof Uint8Array
          ? Buffer.from(init.body)
          : Buffer.from(String(init.body), 'utf8');

      if (bodyBuf && !outgoingHeaders.has('content-length')) {
        outgoingHeaders.set('Content-Length', String(bodyBuf.byteLength));
      }

      const reqObj = https.request(
        {
          hostname: target.hostname,
          port: targetPort,
          path: `${target.pathname}${target.search}`,
          method,
          headers: Object.fromEntries(outgoingHeaders.entries()),
          createConnection: () => tlsSocket,
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer) => chunks.push(chunk));
          res.on('end', () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            cleanupAbort();
            const resHeaders = new Headers();
            for (const [k, v] of Object.entries(res.headers)) {
              if (v === undefined) continue;
              if (Array.isArray(v)) {
                for (const item of v) resHeaders.append(k, item);
              } else {
                resHeaders.set(k, v);
              }
            }
            const rawBody = Buffer.concat(chunks);
            resolve(
              new Response(rawBody, {
                status: res.statusCode || 502,
                statusText: res.statusMessage || '',
                headers: resHeaders,
              }),
            );
          });
          res.on('error', (err) => {
            cleanupAbort();
            finishError(err);
          });
        },
      );

      reqObj.on('error', (err) => {
        cleanupAbort();
        finishError(err);
      });

      if (bodyBuf) reqObj.write(bodyBuf);
      reqObj.end();
    });

    connectReq.end();
  });
}

export async function transakOutboundFetch(
  targetUrl: string,
  init: RequestInit,
  options?: {
    proxyUrl?: string;
    proxyModeOverride?: string;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
  },
): Promise<{ response: Response; proxy: TransakProxyConfig }> {
  const target = assertAllowedTransakTarget(targetUrl);
  const proxy = detectTransakProxyConfig(
    options?.proxyUrl ?? process.env.TRANSAK_PROXY_URL,
    options?.proxyModeOverride ?? process.env.TRANSAK_PROXY_MODE,
  );
  const fetchFn = options?.fetchImpl || fetch;
  const timeoutMs = options?.timeoutMs ?? 15_000;

  if (proxy.mode === 'invalid') {
    throw new Error(proxy.error || 'TRANSAK_PROXY_URL inválida.');
  }

  if (proxy.mode === 'http_tunnel' && proxy.tunnel) {
    const response = await performHttpTunnelRequest(proxy.tunnel, target, init, timeoutMs);
    return { response, proxy };
  }

  const finalUrl =
    proxy.mode === 'relay_https' && proxy.relayBaseUrl
      ? `${proxy.relayBaseUrl}?target=${encodeURIComponent(target.toString())}`
      : target.toString();

  const response = await fetchFn(finalUrl, init);
  return { response, proxy };
}

export function buildTransakPublicEndpointUrls(apiBaseUrl: string, queryString?: string) {
  const qs = queryString ? `?${queryString}` : '';
  return {
    fiat: {
      v1: `${apiBaseUrl}/fiat/public/v1/currencies/fiat-currencies`,
      v2Fallback: `${apiBaseUrl}/api/v2/currencies/fiat-currencies`,
    },
    quotes: {
      v1: `${apiBaseUrl}/api/v1/pricing/public/quotes${qs}`,
      v2Fallback: `${apiBaseUrl}/api/v2/pricing/public/quotes${qs}`,
    },
  };
}
