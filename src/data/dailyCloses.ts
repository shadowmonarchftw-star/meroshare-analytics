import { SHARESANSAR_BASE_URL } from '../shared/constants';
import { parseTableRows } from './html';

const PAGE = `${SHARESANSAR_BASE_URL}/today-share-price`;
const FORM = `${SHARESANSAR_BASE_URL}/ajaxtodayshareprice`;
const TIMEOUT_MS = 25_000;

export type DailyCloses = Record<string, number>;

/** Closing price of every scrip traded on one day. Empty on a holiday, null when the page is not as expected. */
export function parseDailyCloses(html: string, date: string): DailyCloses | null {
  const rows = parseTableRows(html);
  const header = rows.find((r) => r.includes('Symbol') && r.includes('Close'));
  // The site answers an unknown date with the latest day, so the date shown must be the one asked for
  const shown = html.match(/As of\s*:\s*(?:<[^>]*>\s*)*(\d{4}-\d{2}-\d{2})/i)?.[1];
  if (!header || shown !== date) return null;

  const symbolCol = header.indexOf('Symbol');
  const closeCol = header.indexOf('Close');
  const closes: DailyCloses = {};
  for (const row of rows) {
    const close = parseFloat((row[closeCol] ?? '').replace(/,/g, ''));
    if (row[symbolCol] && close > 0) closes[row[symbolCol].toUpperCase()] = close;
  }
  return closes;
}

/**
 * Opens a session with ShareSansar's price-by-date form. It returns the whole market for a day, so the
 * site sees which dates are asked for but never which scrips the user traded. The form is refused without
 * its cookies, so a user signed in to ShareSansar can be recognised there.
 */
export async function openDailyCloses(): Promise<((date: string) => Promise<DailyCloses | null>) | null> {
  const load = async (url: string, init?: RequestInit): Promise<string | null> => {
    try {
      const resp = await fetch(url, {
        ...init,
        credentials: 'include',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      return resp.ok ? await resp.text() : null;
    } catch {
      return null;
    }
  };

  const page = await load(PAGE);
  const token = page?.match(/name="_token"[^>]*(?:content|value)="([^"]+)"/)?.[1];
  if (!token) return null;

  return async (date) => {
    const html = await load(FORM, {
      method: 'POST',
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
      body: new URLSearchParams({ _token: token, sector: 'all_sec', date }),
    });
    return html === null ? null : parseDailyCloses(html, date);
  };
}
