import { resolveSector } from '../shared/constants';
import { getKathmanduDateParts } from '../shared/marketHours';
import type { Holding } from '../shared/types';

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export function detectBoidFromDomOrSession(): string | null {
  try {
    for (const key of ['clientCode', 'clientId', 'demat', 'boid']) {
      const val = sessionStorage.getItem(key);
      if (val && /^\d{16}$/.test(val.trim())) return val.trim();
    }
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i);
      if (!k) continue;
      const val = sessionStorage.getItem(k);
      if (val && /^\d{16}$/.test(val.trim())) return val.trim();
    }
  } catch {
    // Ignore storage access errors
  }

  const candidates = document.querySelectorAll(
    '.user-info, .profile-info, .client-code, [class*="boid"], [class*="client"], .header-profile .dropdown-toggle'
  );
  for (const el of candidates) {
    const m = el.textContent?.match(/\b(\d{16})\b/);
    if (m) return m[1];
  }

  return null;
}

async function waitForTableRows(maxWaitMs = 7000, signal?: AbortSignal): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < maxWaitMs) {
    if (signal?.aborted) throw new Error('Sync cancelled by user.');
    if (document.querySelector('table tbody tr td')) return true;
    await sleep(250);
  }
  return false;
}

export function scrapePortfolioTableFromDom(
  scripDirectory?: Record<string, { sector: string }>
): Holding[] {
  const table = document.querySelector('table');
  if (!table) return [];
  const rows = table.querySelectorAll('tbody tr');
  const out: Holding[] = [];
  const ltpDate = getKathmanduDateParts().dateStr;

  rows.forEach((row) => {
    const cells = row.querySelectorAll('td');
    if (cells.length < 7) return;
    const symbol = cells[1]?.textContent?.trim().toUpperCase() || '';
    if (!symbol || symbol.includes('TOTAL') || symbol === 'S.N.') return;

    const units = parseFloat((cells[2]?.textContent || '').replace(/,/g, '')) || 0;
    if (units <= 0) return;

    const prevClose = parseFloat((cells[3]?.textContent || '').replace(/,/g, '')) || 0;
    const ltp = parseFloat((cells[5]?.textContent || '').replace(/,/g, '')) || 0;
    const value = parseFloat((cells[6]?.textContent || '').replace(/,/g, '')) || units * ltp;

    out.push({
      symbol,
      units,
      prevClose: prevClose || ltp,
      ltp,
      value,
      cost: 0,
      investment: 0,
      gainLoss: 0,
      sector: resolveSector(symbol, [], scripDirectory),
      ltpDate,
    });
  });

  return out;
}

async function selectMaxEntries(): Promise<boolean> {
  const selects = document.querySelectorAll<HTMLSelectElement>(
    'select[name*="length"], .dataTables_length select, select.form-control, select'
  );
  for (const sel of selects) {
    let allOpt: HTMLOptionElement | null = null;
    let bestOpt: HTMLOptionElement | null = null;
    let maxVal = 0;

    for (const opt of Array.from(sel.options)) {
      const txt = opt.textContent?.toLowerCase() || '';
      const val = parseInt(opt.value, 10);
      if (txt.includes('all') || val === -1) {
        allOpt = opt;
      } else if (!Number.isNaN(val) && val > maxVal) {
        maxVal = val;
        bestOpt = opt;
      }
    }

    if (allOpt) {
      sel.value = allOpt.value;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }
    if (bestOpt && maxVal >= 50) {
      sel.value = bestOpt.value;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }
  }
  return false;
}

function findNextPageButton(): HTMLElement | null {
  const selectors = [
    '.pagination .next:not(.disabled) a',
    '.pagination li:not(.disabled) a[aria-label="Next"]',
    '.paginate_button.next:not(.disabled)',
    'button[aria-label="Next page"]:not([disabled])',
    'a.page-link[aria-label="Next"]:not(.disabled)',
    '.pagination-next:not(.disabled)',
  ];
  for (const s of selectors) {
    const el = document.querySelector<HTMLElement>(s);
    if (el) return el;
  }
  return null;
}

async function scrapeWaccTableFromDom(signal?: AbortSignal): Promise<Record<string, number>> {
  const table = document.querySelector('table');
  if (!table) return {};

  const waccMap: Record<string, number> = {};
  const changedPageSize = await selectMaxEntries();
  if (changedPageSize) await sleep(700);

  const readPage = () => {
    const rows = table.querySelectorAll('tbody tr');
    rows.forEach((row) => {
      const cells = row.querySelectorAll('td');
      if (cells.length < 4) return;
      const symbol = cells[1]?.textContent?.trim().toUpperCase() || '';
      const wacc = parseFloat((cells[3]?.textContent || '').replace(/,/g, '')) || 0;
      if (symbol && wacc > 0 && !symbol.includes('TOTAL') && symbol !== 'S.N.' && symbol !== 'SCRIPT') {
        waccMap[symbol] = wacc;
      }
    });
  };

  const getSignature = () =>
    Array.from(table.querySelectorAll('tbody tr'))
      .map((r) => r.textContent?.trim() || '')
      .join('|');

  readPage();
  const seen = new Set([getSignature()]);

  for (let page = 1; page < 100; page++) {
    if (signal?.aborted) throw new Error('Sync cancelled by user.');
    const nextBtn = findNextPageButton();
    if (!nextBtn) break;
    nextBtn.click();
    await sleep(550);
    const sig = getSignature();
    if (!sig || seen.has(sig)) break;
    seen.add(sig);
    readPage();
  }

  return waccMap;
}

async function clickWaccTab(maxWaitMs = 4000): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < maxWaitMs) {
    const tabs = document.querySelectorAll<HTMLElement>(
      '.nav-tabs a, .nav-link, [role="tab"], button, a'
    );
    for (const el of tabs) {
      const txt = el.textContent?.toLowerCase() || '';
      if (txt.includes('my wacc') || txt === 'wacc') {
        el.click();
        return true;
      }
    }
    await sleep(200);
  }
  return false;
}

/**
 * Fallback DOM sync used ONLY when CDSC WAF blocks direct API calls.
 */
export async function syncViaDomFallback(
  scripDirectory?: Record<string, { sector: string }>,
  onProgress?: (msg: string) => void,
  signal?: AbortSignal
): Promise<{ portfolio: Holding[]; waccMap: Record<string, number> }> {
  const startHash = window.location.hash;

  onProgress?.('WAF fallback: reading Portfolio table...');
  if (!startHash.includes('/portfolio')) {
    window.location.hash = '#/portfolio';
    await sleep(1600);
  }
  await waitForTableRows(7000, signal);
  await sleep(300);
  const portfolio = scrapePortfolioTableFromDom(scripDirectory);
  if (portfolio.length === 0) {
    throw new Error('Could not read portfolio table. Ensure you are logged in to Mero Share.');
  }

  onProgress?.('WAF fallback: reading My WACC table...');
  window.location.hash = '#/purchase';
  await sleep(1600);
  const clicked = await clickWaccTab(4000);
  if (clicked) await sleep(1200);
  await waitForTableRows(7000, signal);
  await sleep(300);
  const waccMap = await scrapeWaccTableFromDom(signal);

  window.location.hash = '#/dashboard';
  return { portfolio, waccMap };
}
