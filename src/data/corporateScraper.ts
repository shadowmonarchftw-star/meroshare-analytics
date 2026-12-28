import { SHARESANSAR_BASE_URL } from '../shared/constants';
import { getKathmanduDateParts } from '../shared/marketHours';
import type { CorporateAction } from '../shared/types';
import { stripTags } from './html';

/** ShareSansar returns an empty table when asked for more than this. */
const PAGE_SIZE = 50;
const MAX_PAGES = 8;
/** Keep a dividend visible for a while after book closure, since payout follows weeks later. */
const KEEP_AFTER_BOOK_CLOSURE_DAYS = 60;

type Row = Record<string, unknown>;

const text = (raw: unknown): string => (typeof raw === 'string' ? stripTags(raw) : '');
/** Dates arrive as "2026-01-05 [Closed]", "" or null. */
const isoDate = (raw: unknown): string | undefined => text(raw).match(/\d{4}-\d{2}-\d{2}/)?.[0];
const amount = (raw: unknown): number => {
  const n = parseFloat(text(String(raw ?? '')).replace(/,/g, ''));
  return Number.isFinite(n) && n > 0 ? n : 0;
};
// Covers promoter (ACLBSLP), fund (NIBSF2) and debenture (GBIMEBD86) symbols
const isSymbol = (s: string): boolean => /^[A-Z][A-Z0-9]{1,14}$/.test(s);

function shiftDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

export function parseDividendRows(rows: Row[], today: string): CorporateAction[] {
  const oldestClosure = shiftDays(today, -KEEP_AFTER_BOOK_CLOSURE_DAYS);
  const oldestAnnouncement = shiftDays(today, -365);
  const out: CorporateAction[] = [];

  for (const row of rows) {
    const symbol = text(row.symbol).toUpperCase();
    const bonusPct = amount(row.bonus_share);
    const cashPct = amount(row.cash_dividend);
    if (!isSymbol(symbol) || (bonusPct <= 0 && cashPct <= 0)) continue;

    const bookClosure = isoDate(row.bookclose_date);
    const announced = isoDate(row.announcement_date);
    if (bookClosure ? bookClosure < oldestClosure : announced && announced < oldestAnnouncement) {
      continue;
    }

    const fiscalYear = text(row.year) || undefined;
    out.push({
      id: `div_${symbol}_${bonusPct}_${cashPct}_${bookClosure || fiscalYear || 'na'}`,
      symbol,
      companyName: text(row.companyname) || undefined,
      type: 'Dividend',
      bonusPct,
      cashPct,
      totalPct: amount(row.total_dividend) || bonusPct + cashPct,
      bookClosure,
      fiscalYear,
      source: 'ShareSansar',
    });
  }
  return out;
}

const RIGHT_STATUS: Record<string, string> = { '0': 'Open', '-1': 'Coming soon', '-2': 'Announced' };

export function parseRightShareRows(rows: Row[], page: 'existing' | 'upcoming'): CorporateAction[] {
  const out: CorporateAction[] = [];
  for (const row of rows) {
    const company = (row.company ?? {}) as Row;
    const symbol = text(company.symbol).toUpperCase();
    if (!isSymbol(symbol)) continue;
    // The existing-issues table also lists every past issue back to 2022, marked status 1
    const status = page === 'upcoming' ? 'In pipeline' : RIGHT_STATUS[String(row.status)];
    if (!status) continue;

    const ratio = text(row.ratio_value) || 'TBA';
    out.push({
      id: `right_${symbol}_${ratio}_${page}`,
      symbol,
      companyName: text(company.companyname) || undefined,
      type: 'Right Share',
      ratio,
      status,
      bookClosure: isoDate(row.final_date),
      issuePrice: amount(row.issue_price) || undefined,
      source: 'ShareSansar',
    });
  }
  return out;
}

async function fetchTable(path: string, type: string, maxPages: number): Promise<Row[]> {
  const rows: Row[] = [];
  for (let page = 0; page < maxPages; page++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    try {
      const query = new URLSearchParams({
        draw: '1',
        start: String(page * PAGE_SIZE),
        length: String(PAGE_SIZE),
        type,
      });
      const resp = await fetch(`${SHARESANSAR_BASE_URL}/${path}?${query}`, {
        signal: controller.signal,
        cache: 'no-store',
        // Without this header the site answers with the HTML shell, which has no rows
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
      });
      if (!resp.ok) break;
      const json = (await resp.json()) as { data?: Row[]; recordsTotal?: number };
      const batch = Array.isArray(json.data) ? json.data : [];
      rows.push(...batch);
      if (batch.length < PAGE_SIZE || rows.length >= Number(json.recordsTotal ?? 0)) break;
    } catch {
      break;
    } finally {
      clearTimeout(timer);
    }
  }
  return rows;
}

export async function fetchAllCorporateActions(now = new Date()): Promise<CorporateAction[]> {
  const today = getKathmanduDateParts(now).dateStr;
  const dividends = await fetchTable('proposed-dividend', 'LATEST', MAX_PAGES);
  // Newest first, so active issues are always on the first page
  const existing = await fetchTable('existing-issues', '3', 1);
  const upcoming = await fetchTable('upcoming-issue', '3', 2);

  const active = parseRightShareRows(existing, 'existing');
  const activeSymbols = new Set(active.map((a) => a.symbol));
  const pipeline = parseRightShareRows(upcoming, 'upcoming').filter(
    (a) => !activeSymbols.has(a.symbol)
  );

  const byId = new Map<string, CorporateAction>();
  for (const action of [...parseDividendRows(dividends, today), ...active, ...pipeline]) {
    if (!byId.has(action.id)) byId.set(action.id, action);
  }
  return Array.from(byId.values());
}
