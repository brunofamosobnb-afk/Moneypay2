/**
 * Live FX and Crypto spot rates engine.
 * - Fetches real external market rates from public read-only endpoints (CoinGecko + Open Exchange Rates API).
 * - Never invents silent fake rates: explicitly reports `isLive`, `stale`, `source`, `fetchedAt`, and errors.
 * - Supports configurable platform spread/margin and fee preview before confirmation.
 */

export interface LiveRatesSnapshot {
  ok: boolean;
  isLive: boolean;
  stale: boolean;
  fetchedAt: string;
  cacheExpiresAt: string;
  sources: {
    crypto: string;
    fiat: string;
  };
  cryptoUsd: {
    USDT: number | null;
    USDC: number | null;
    BTC: number | null;
    ETH: number | null;
    SOL: number | null;
    BNB: number | null;
    TRX: number | null;
    XRP: number | null;
  };
  fiatPerUsd: {
    USD: number;
    EUR: number | null;
    GBP: number | null;
    AOA: number | null;
    BRL: number | null;
    ZAR: number | null;
    MZN: number | null;
  };
  errors: string[];
}

export interface ConversionQuoteRequest {
  fromCurrency: string;
  toCurrency: string;
  amountFrom: number;
  spreadPct: number;
  feePct: number;
}

export interface ConversionQuoteResult {
  ok: boolean;
  fromCurrency: string;
  toCurrency: string;
  amountFrom: number;
  marketRate: number;
  spreadPct: number;
  appliedRate: number;
  feePct: number;
  feeAmountFrom: number;
  netAmountFrom: number;
  amountTo: number;
  isLive: boolean;
  stale: boolean;
  sources: { crypto: string; fiat: string };
  quotedAt: string;
  expiresAt: string;
  quoteId: string;
  error?: string;
}

const CACHE_TTL_MS = 60_000;
const FETCH_TIMEOUT_MS = 8_000;

let cachedSnapshot: LiveRatesSnapshot | null = null;
let cachedAtMs = 0;

async function fetchJsonWithTimeout<T>(url: string): Promise<{ ok: boolean; data: T | null; error?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) {
      return { ok: false, data: null, error: `HTTP ${res.status} (${url})` };
    }
    const data = (await res.json()) as T;
    return { ok: true, data };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: err instanceof Error ? err.message : `Erro de rede (${url})`,
    };
  } finally {
    clearTimeout(timer);
  }
}

interface CoinGeckoPriceMap {
  tether?: { usd?: number };
  'usd-coin'?: { usd?: number };
  bitcoin?: { usd?: number };
  ethereum?: { usd?: number };
  solana?: { usd?: number };
  binancecoin?: { usd?: number };
  tron?: { usd?: number };
  ripple?: { usd?: number };
}

interface OpenErResponse {
  result?: string;
  time_last_update_utc?: string;
  rates?: Record<string, number>;
}

function asPositive(val: unknown): number | null {
  const num = Number(val);
  return Number.isFinite(num) && num > 0 ? num : null;
}

/**
 * Retrieves live FX + crypto spot rates with a 60s server-side cache.
 * If an upstream provider fails, returns the last cached real value flagged with `stale: true`,
 * or `null` entries with explicit errors if no real rate has ever been fetched.
 */
export async function getLiveRates(forceRefresh = false): Promise<LiveRatesSnapshot> {
  const now = Date.now();
  if (!forceRefresh && cachedSnapshot && now - cachedAtMs < CACHE_TTL_MS && cachedSnapshot.isLive) {
    return cachedSnapshot;
  }

  const cryptoUrl =
    'https://api.coingecko.com/api/v3/simple/price?ids=tether,usd-coin,bitcoin,ethereum,solana,binancecoin,tron,ripple&vs_currencies=usd';
  const fiatUrl = 'https://open.er-api.com/v6/latest/USD';

  const [cgRes, fxRes] = await Promise.all([
    fetchJsonWithTimeout<CoinGeckoPriceMap>(cryptoUrl),
    fetchJsonWithTimeout<OpenErResponse>(fiatUrl),
  ]);

  const errors: string[] = [];
  if (!cgRes.ok) errors.push(`Cripto (CoinGecko): ${cgRes.error || 'indisponível'}`);
  if (!fxRes.ok || fxRes.data?.result !== 'success') {
    errors.push(`FX (open.er-api.com): ${fxRes.error || 'resposta inválida'}`);
  }

  const cg = cgRes.ok && cgRes.data ? cgRes.data : null;
  const fx = fxRes.ok && fxRes.data?.rates ? fxRes.data.rates : null;

  const cryptoUsd = {
    USDT: asPositive(cg?.tether?.usd) ?? cachedSnapshot?.cryptoUsd.USDT ?? null,
    USDC: asPositive(cg?.['usd-coin']?.usd) ?? cachedSnapshot?.cryptoUsd.USDC ?? null,
    BTC: asPositive(cg?.bitcoin?.usd) ?? cachedSnapshot?.cryptoUsd.BTC ?? null,
    ETH: asPositive(cg?.ethereum?.usd) ?? cachedSnapshot?.cryptoUsd.ETH ?? null,
    SOL: asPositive(cg?.solana?.usd) ?? cachedSnapshot?.cryptoUsd.SOL ?? null,
    BNB: asPositive(cg?.binancecoin?.usd) ?? cachedSnapshot?.cryptoUsd.BNB ?? null,
    TRX: asPositive(cg?.tron?.usd) ?? cachedSnapshot?.cryptoUsd.TRX ?? null,
    XRP: asPositive(cg?.ripple?.usd) ?? cachedSnapshot?.cryptoUsd.XRP ?? null,
  };

  const fiatPerUsd = {
    USD: 1,
    EUR: asPositive(fx?.EUR) ?? cachedSnapshot?.fiatPerUsd.EUR ?? null,
    GBP: asPositive(fx?.GBP) ?? cachedSnapshot?.fiatPerUsd.GBP ?? null,
    AOA: asPositive(fx?.AOA) ?? cachedSnapshot?.fiatPerUsd.AOA ?? null,
    BRL: asPositive(fx?.BRL) ?? cachedSnapshot?.fiatPerUsd.BRL ?? null,
    ZAR: asPositive(fx?.ZAR) ?? cachedSnapshot?.fiatPerUsd.ZAR ?? null,
    MZN: asPositive(fx?.MZN) ?? cachedSnapshot?.fiatPerUsd.MZN ?? null,
  };

  const hasFreshCrypto = Boolean(cg?.bitcoin?.usd && cg?.tether?.usd);
  const hasFreshFiat = Boolean(fx?.EUR && fx?.AOA);
  const isLive = hasFreshCrypto && hasFreshFiat;
  const stale = !isLive && Boolean(cachedSnapshot);

  const fetchedAt = new Date(now).toISOString();
  const snapshot: LiveRatesSnapshot = {
    ok: isLive || Boolean(cryptoUsd.USDT || fiatPerUsd.EUR),
    isLive,
    stale,
    fetchedAt,
    cacheExpiresAt: new Date(now + CACHE_TTL_MS).toISOString(),
    sources: {
      crypto: hasFreshCrypto ? 'CoinGecko API (live)' : cachedSnapshot ? 'CoinGecko API (cache)' : 'indisponível',
      fiat: hasFreshFiat ? 'open.er-api.com (live)' : cachedSnapshot ? 'open.er-api.com (cache)' : 'indisponível',
    },
    cryptoUsd,
    fiatPerUsd,
    errors,
  };

  if (hasFreshCrypto || hasFreshFiat) {
    cachedSnapshot = snapshot;
    cachedAtMs = now;
  }

  return snapshot;
}

function getUsdValueForAsset(code: string, rates: LiveRatesSnapshot): number | null {
  const c = code.trim().toUpperCase();
  if (c === 'USD') return 1;
  if (c in rates.cryptoUsd) {
    return rates.cryptoUsd[c as keyof LiveRatesSnapshot['cryptoUsd']];
  }
  if (c in rates.fiatPerUsd) {
    const perUsd = rates.fiatPerUsd[c as keyof LiveRatesSnapshot['fiatPerUsd']];
    return perUsd && perUsd > 0 ? 1 / perUsd : null;
  }
  return null;
}

/**
 * Computes a server-authoritative conversion preview using live rates (never invented numbers).
 * Applies configurable spread and percentage fee explicitly before confirmation.
 */
export async function buildConversionQuote(req: ConversionQuoteRequest): Promise<ConversionQuoteResult> {
  const from = String(req.fromCurrency || '').trim().toUpperCase();
  const to = String(req.toCurrency || '').trim().toUpperCase();
  const amountFrom = Number(req.amountFrom);
  const spreadPct = Math.max(0, Math.min(20, Number(req.spreadPct) || 0));
  const feePct = Math.max(0, Math.min(15, Number(req.feePct) || 0));
  const now = Date.now();
  const quoteId = `q_${now}_${Math.random().toString(36).slice(2, 10)}`;

  if (!from || !to || !Number.isFinite(amountFrom) || amountFrom <= 0) {
    return {
      ok: false,
      fromCurrency: from,
      toCurrency: to,
      amountFrom: 0,
      marketRate: 0,
      spreadPct,
      appliedRate: 0,
      feePct,
      feeAmountFrom: 0,
      netAmountFrom: 0,
      amountTo: 0,
      isLive: false,
      stale: false,
      sources: { crypto: 'n/a', fiat: 'n/a' },
      quotedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + 45_000).toISOString(),
      quoteId,
      error: 'Par de moedas ou montante inválido para cotação.',
    };
  }

  const rates = await getLiveRates(false);
  const fromUsd = getUsdValueForAsset(from, rates);
  const toUsd = getUsdValueForAsset(to, rates);

  if (!fromUsd || !toUsd) {
    return {
      ok: false,
      fromCurrency: from,
      toCurrency: to,
      amountFrom,
      marketRate: 0,
      spreadPct,
      appliedRate: 0,
      feePct,
      feeAmountFrom: 0,
      netAmountFrom: 0,
      amountTo: 0,
      isLive: rates.isLive,
      stale: rates.stale,
      sources: rates.sources,
      quotedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + 45_000).toISOString(),
      quoteId,
      error: `Taxa real indisponível para o par ${from}/${to}. ${rates.errors.join(' | ') || 'Tente novamente em breve.'}`,
    };
  }

  const marketRate = fromUsd / toUsd;
  const appliedRate = from === to ? 1 : marketRate * (1 - spreadPct / 100);
  const feeAmountFrom = Number(((amountFrom * feePct) / 100).toFixed(6));
  const netAmountFrom = Number((amountFrom - feeAmountFrom).toFixed(6));
  const precision = ['BTC', 'ETH', 'SOL', 'BNB'].includes(to) ? 8 : 2;
  const amountTo = Number((netAmountFrom * appliedRate).toFixed(precision));

  return {
    ok: true,
    fromCurrency: from,
    toCurrency: to,
    amountFrom,
    marketRate: Number(marketRate.toFixed(8)),
    spreadPct,
    appliedRate: Number(appliedRate.toFixed(8)),
    feePct,
    feeAmountFrom,
    netAmountFrom,
    amountTo,
    isLive: rates.isLive,
    stale: rates.stale,
    sources: rates.sources,
    quotedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 45_000).toISOString(),
    quoteId,
  };
}
