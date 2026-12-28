import {
  LIVE_MARKET_URL,
  normalizeSectorLabel,
  PREVIOUS_CLOSE_MIRROR_URLS,
} from '../shared/constants';
import type { MarketDataCache, MarketQuote } from '../shared/types';
import { stripTags } from './html';

type ScripDirectory = Record<string, { sector: string; companyName?: string; nepseId?: number }>;

export interface MarketFetchResult {
  cache: MarketDataCache;
  directoryUpdates: ScripDirectory;
}

async function fetchWithTimeout(url: string, timeoutMs = 10_000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal, cache: 'no-store' });
  } finally {
    clearTimeout(timer);
  }
}

function positive(raw: unknown): number | undefined {
  const n = typeof raw === 'string' ? parseFloat(raw.replace(/,/g, '')) : Number(raw);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/**
 * Parses ShareSansar's live-trading page. Regex-based because MV3 service workers have no DOMParser.
 * Columns are located by header text, so a reordered table still parses and a renamed one returns null.
 */
export function parseLiveTradingHtml(html: string): MarketFetchResult | null {
  const rows = html.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) ?? [];
  const cellsOf = (row: string) =>
    (row.match(/<t[hd][^>]*>[\s\S]*?<\/t[hd]>/gi) ?? []).map(stripTags);

  const headerIdx = rows.findIndex((r) => {
    const cells = cellsOf(r);
    return cells.includes('Symbol') && cells.includes('LTP');
  });
  if (headerIdx < 0) return null;
  const header = cellsOf(rows[headerIdx]);
  const col = (name: string) => header.indexOf(name);
  const symbolCol = col('Symbol');
  const ltpCol = col('LTP');
  const prevCol = col('Prev. Close');
  if (prevCol < 0) return null;

  const asOf = html.match(/As of\s*:\s*(?:<[^>]*>\s*)*(\d{4}-\d{2}-\d{2})/i)?.[1];

  const data: Record<string, MarketQuote> = {};
  for (const row of rows.slice(headerIdx + 1)) {
    const cells = cellsOf(row);
    const symbol = cells[symbolCol]?.toUpperCase();
    const price = positive(cells[ltpCol]);
    if (!symbol || !price) continue;
    data[symbol] = {
      price,
      prev_close: positive(cells[prevCol]) ?? price,
      open: positive(cells[col('Open')]),
      high: positive(cells[col('High')]),
      low: positive(cells[col('Low')]),
      volume: positive(cells[col('Volume')]),
      date: asOf,
    };
  }
  if (Object.keys(data).length === 0) return null;

  let nepseIndex: MarketDataCache['nepseIndex'];
  const block = html.match(/<h4>\s*NEPSE Index\s*<\/h4>([\s\S]*?)<\/div>/i)?.[1];
  if (block) {
    const value = positive(stripTags(block.match(/mu-value[^>]*>([\s\S]*?)<\/span>/i)?.[1] ?? ''));
    const pct = parseFloat(stripTags(block.match(/mu-percent[^>]*>([\s\S]*?)<\/span>/i)?.[1] ?? ''));
    if (value && Number.isFinite(pct)) {
      nepseIndex = { value, changePct: pct, change: value - value / (1 + pct / 100) };
    }
  }

  return {
    cache: {
      data,
      nepseIndex,
      source: 'ShareSansar',
      fetchedAt: new Date().toISOString(),
      asOf,
      closeOnly: false,
    },
    directoryUpdates: {},
  };
}

export function parseMarketPayload(json: unknown, source: string): MarketFetchResult | null {
  if (!json || typeof json !== 'object') return null;
  const obj = json as Record<string, unknown>;
  const rawMap = (obj.data && typeof obj.data === 'object' ? obj.data : obj) as Record<
    string,
    unknown
  >;

  const quotes: Record<string, MarketQuote> = {};
  const directoryUpdates: ScripDirectory = {};

  for (const [rawSym, rawVal] of Object.entries(rawMap)) {
    const sym = rawSym.trim().toUpperCase();
    if (!sym || sym.length > 20 || ['NEPSE', 'INDEX', 'UPDATEDAT', 'DATE'].includes(sym)) continue;

    if (typeof rawVal === 'number' && Number.isFinite(rawVal) && rawVal > 0) {
      quotes[sym] = { price: rawVal, prev_close: rawVal, closeOnly: true };
    } else if (rawVal && typeof rawVal === 'object') {
      const q = rawVal as Record<string, unknown>;
      const traded = positive(q.price ?? q.ltp ?? q.lastTradedPrice);
      const prev = positive(q.prev_close ?? q.previousClose ?? q.prevClose);
      const price = traded ?? prev;
      if (!price) continue;

      const sectorRaw = [q.sector, q.sectorName].find((s) => typeof s === 'string' && s.trim());
      const sector = sectorRaw ? normalizeSectorLabel(String(sectorRaw).trim()) : undefined;
      const nameRaw = [q.companyName, q.name].find((s) => typeof s === 'string');
      const companyName = nameRaw ? String(nameRaw).trim() : undefined;
      const id = Number(q.id ?? q.nepseId);
      const nepseId = Number.isInteger(id) && id > 0 ? id : undefined;

      quotes[sym] = {
        price,
        prev_close: prev ?? price,
        open: positive(q.open),
        high: positive(q.high),
        low: positive(q.low),
        volume: positive(q.volume),
        sector,
        companyName,
        nepseId,
        date: typeof q.date === 'string' ? q.date.slice(0, 10) : undefined,
        closeOnly: traded === undefined,
      };

      if (sector || companyName || nepseId) {
        directoryUpdates[sym] = { sector: sector || 'Others', companyName, nepseId };
      }
    }
  }

  const all = Object.values(quotes);
  if (all.length === 0) return null;

  let nepseIndex: MarketDataCache['nepseIndex'];
  const idxRaw = (obj.nepse ?? obj.nepseIndex ?? rawMap.NEPSE) as
    | Record<string, unknown>
    | undefined;
  if (idxRaw && typeof idxRaw === 'object') {
    const value = positive(idxRaw.value ?? idxRaw.index ?? idxRaw.price);
    if (value) {
      nepseIndex = {
        value,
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
      asOf: typeof obj.date === 'string' ? obj.date.slice(0, 10) : undefined,
      closeOnly: all.every((q) => q.closeOnly),
    },
    directoryUpdates,
  };
}

/** Real prices from ShareSansar first; previous-close mirrors only when that page is unavailable. */
export async function fetchResilientMarketData(): Promise<MarketFetchResult | null> {
  try {
    const resp = await fetchWithTimeout(LIVE_MARKET_URL, 15_000);
    if (resp.ok) {
      const parsed = parseLiveTradingHtml(await resp.text());
      if (parsed) return parsed;
    }
  } catch {
    // Fall through to the mirrors
  }

  for (const url of PREVIOUS_CLOSE_MIRROR_URLS) {
    try {
      const resp = await fetchWithTimeout(url, 9000);
      if (!resp.ok) continue;
      const parsed = parseMarketPayload(await resp.json(), new URL(url).hostname);
      if (parsed) return parsed;
    } catch {
      // Try next mirror
    }
  }
  return null;
}

/** A close-only fallback must not overwrite real prices already held for the same trading day. */
export function shouldReplaceMarketCache(
  current: MarketDataCache | null,
  next: MarketDataCache
): boolean {
  if (!next.closeOnly || !current || current.closeOnly !== false) return true;
  return Boolean(next.asOf && current.asOf && next.asOf > current.asOf);
}
