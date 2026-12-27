import { SHARESANSAR_URLS } from '../shared/constants';
import type { CorporateAction } from '../shared/types';

function decodeEntities(str: string): string {
  return str
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripTags(html: string): string {
  return decodeEntities(html.replace(/<[^>]*>/g, ' '));
}

function parsePercent(raw: string): number {
  const cleaned = raw.replace(/[%,\s]/g, '');
  if (!cleaned || cleaned === '-' || cleaned.toLowerCase() === 'n/a') return 0;
  const num = parseFloat(cleaned);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

function isValidNepseSymbol(symbol: string): boolean {
  // Supports ordinary equities, 7-8 char microfinance/promoter symbols (ACLBSLP, NICLBSL),
  // mutual funds (NIBSF2), and debentures (GBIMEBD86, NICAD8283)
  return /^[A-Z][A-Z0-9]{1,14}$/.test(symbol);
}

/**
 * Pure parser function for ShareSansar HTML pages (unit-testable with fixtures,
 * safe in MV3 service workers where DOMParser is unavailable).
 */
export function parseShareSansarHtml(
  html: string,
  pageType: 'dividend' | 'upcoming_right' | 'existing_right'
): CorporateAction[] {
  const results: CorporateAction[] = [];
  const rows = html.match(/<tr[^>]*>([\s\S]*?)<\/tr>/gi) || [];

  for (const row of rows) {
    const cols = row.match(/<td[^>]*>([\s\S]*?)<\/td>/gi) || [];
    if (cols.length < 5) continue;

    const cleanCols = cols.map(stripTags);
    const symbol = cleanCols[1]?.toUpperCase() || '';
    if (!isValidNepseSymbol(symbol)) continue;

    if (pageType === 'dividend') {
      // Expected columns: S.N., Symbol, Company, Bonus%, Cash%, Total%, BookClosure, ...
      const companyName = cleanCols[2] || undefined;
      const bonusPct = parsePercent(cleanCols[3] || '');
      const cashPct = parsePercent(cleanCols[4] || '');
      const totalPct = parsePercent(cleanCols[5] || '') || bonusPct + cashPct;
      const bookClosure = cleanCols[6] && cleanCols[6] !== '-' ? cleanCols[6] : undefined;
      const fiscalYear = cleanCols[7] && /\d{2,4}\/\d{2,4}/.test(cleanCols[7]) ? cleanCols[7] : undefined;

      if (bonusPct <= 0 && cashPct <= 0) continue;

      const id = `div_${symbol}_${bonusPct}_${cashPct}_${bookClosure || fiscalYear || 'na'}`;
      results.push({
        id,
        symbol,
        companyName,
        type: 'Dividend',
        bonusPct,
        cashPct,
        totalPct,
        bookClosure,
        fiscalYear,
        source: 'ShareSansar',
      });
    } else {
      // Right share table: S.N., Symbol, Company, Ratio, Units, Price, Open/Close/Status
      const companyName = cleanCols[2] || undefined;
      const ratio = cleanCols[3] || '';
      const status = cleanCols[cleanCols.length - 1] || (pageType === 'upcoming_right' ? 'Upcoming' : 'Open');
      // Try to extract any YYYY-MM-DD date in columns as bookClosure
      const dateCol = cleanCols.find((c) => /\d{4}-\d{2}-\d{2}/.test(c));

      const id = `right_${symbol}_${ratio}_${pageType}`;
      results.push({
        id,
        symbol,
        companyName,
        type: 'Right Share',
        ratio: ratio || 'TBA',
        status,
        bookClosure: dateCol,
        source: 'ShareSansar',
      });
    }
  }

  return results;
}

export async function fetchAllCorporateActions(): Promise<CorporateAction[]> {
  const deduped = new Map<string, CorporateAction>();

  for (const item of SHARESANSAR_URLS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const resp = await fetch(item.url, { signal: controller.signal, cache: 'no-store' });
      if (!resp.ok) continue;
      const html = await resp.text();
      const parsed = parseShareSansarHtml(html, item.type);
      for (const action of parsed) {
        if (!deduped.has(action.id)) {
          deduped.set(action.id, action);
        }
      }
    } catch {
      // Continue with remaining sources
    } finally {
      clearTimeout(timer);
    }
  }

  return Array.from(deduped.values());
}
