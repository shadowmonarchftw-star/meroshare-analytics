import { MARKET_MIRROR_URLS, normalizeSectorLabel } from '../shared/constants';
import type { MarketDataCache, MarketQuote } from '../shared/types';

async function fetchWithTimeout(url: string, timeoutMs = 10_000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal, cache: 'no-store' });
  } finally {
    clearTimeout(timer);
  }
}

export function parseMarketPayload(
  json: unknown,
  source: string
): { cache: MarketDataCache; directoryUpdates: Record<string, { sector: string; companyName?: string; nepseId?: number }> } | null {
  if (!json || typeof json !== 'object') return null;
  const obj = json as Record<string, unknown>;
  const rawMap = (obj.data && typeof obj.data === 'object' ? obj.data : obj) as Record<
    string,
    unknown
  >;

  const quotes: Record<string, MarketQuote> = {};
  const directoryUpdates: Record<string, { sector: string; companyName?: string; nepseId?: number }> = {};

  for (const [rawSym, rawVal] of Object.entries(rawMap)) {
    const sym = rawSym.trim().toUpperCase();
    if (!sym || sym.length > 20 || sym === 'NEPSE' || sym === 'INDEX' || sym === 'UPDATEDAT') {
      continue;
    }

    if (typeof rawVal === 'number' && Number.isFinite(rawVal) && rawVal > 0) {
      quotes[sym] = { price: rawVal, prev_close: rawVal };
    } else if (rawVal && typeof rawVal === 'object') {
      const q = rawVal as Record<string, unknown>;
      const priceNum = Number(q.price ?? q.ltp ?? q.lastTradedPrice ?? 0);
      const prevNum = Number(q.prev_close ?? q.previousClose ?? q.prevClose ?? 0);
      const price = Number.isFinite(priceNum) && priceNum > 0 ? priceNum : Number.isFinite(prevNum) && prevNum > 0 ? prevNum : 0;
      const prev_close = Number.isFinite(prevNum) && prevNum > 0 ? prevNum : price;

      if (price <= 0 && prev_close <= 0) continue;

      const sectorRaw = typeof q.sector === 'string' ? q.sector.trim() : typeof q.sectorName === 'string' ? q.sectorName.trim() : '';
      const sector = sectorRaw ? normalizeSectorLabel(sectorRaw) : undefined;
      const companyName = typeof q.companyName === 'string' ? q.companyName.trim() : typeof q.name === 'string' ? q.name.trim() : undefined;
      const nepseId = Number.isInteger(Number(q.id ?? q.nepseId)) && Number(q.id ?? q.nepseId) > 0 ? Number(q.id ?? q.nepseId) : undefined;

      quotes[sym] = {
        price,
        prev_close,
        open: Number.isFinite(Number(q.open)) ? Number(q.open) : undefined,
        high: Number.isFinite(Number(q.high)) ? Number(q.high) : undefined,
        low: Number.isFinite(Number(q.low)) ? Number(q.low) : undefined,
        volume: Number.isFinite(Number(q.volume)) ? Number(q.volume) : undefined,
        sector,
        companyName,
        nepseId,
      };

      if (sector || companyName || nepseId) {
        directoryUpdates[sym] = {
          sector: sector || 'Others',
          companyName,
          nepseId,
        };
      }
    }
  }

  if (Object.keys(quotes).length === 0) return null;

  // Optional NEPSE index extraction if present in mirror payload
  let nepseIndex: MarketDataCache['nepseIndex'];
  const idxRaw = (obj.nepse ?? obj.nepseIndex ?? rawMap.NEPSE) as Record<string, unknown> | undefined;
  if (idxRaw && typeof idxRaw === 'object') {
    const val = Number(idxRaw.value ?? idxRaw.index ?? idxRaw.price);
    if (Number.isFinite(val) && val > 0) {
      nepseIndex = {
        value: val,
        change: Number(idxRaw.change ?? idxRaw.pointChange) || 0,
        changePct: Number(idxRaw.changePct ?? idxRaw.percentChange) || 0,
      };
    }
  }

  return {
    cache: {
      data: quotes,
      nepseIndex,
      source,
      fetchedAt: new Date().toISOString(),
    },
    directoryUpdates,
  };
}

export async function fetchResilientMarketData(): Promise<{
  cache: MarketDataCache;
  directoryUpdates: Record<string, { sector: string; companyName?: string; nepseId?: number }>;
} | null> {
  for (const url of MARKET_MIRROR_URLS) {
    try {
      const resp = await fetchWithTimeout(url, 9000);
      if (!resp.ok) continue;
      const json = await resp.json();
      const host = new URL(url).hostname;
      const parsed = parseMarketPayload(json, host);
      if (parsed) return parsed;
    } catch {
      // Try next mirror
    }
  }
  return null;
}
