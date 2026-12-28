import { classifyHistory } from '../finance/tradeHistory';
import type { HistoryEntry } from '../shared/types';

const PAGE = 'app-transaction-history';
const LOAD_TIMEOUT_MS = 12_000;
const pause = () => new Promise((r) => setTimeout(r, 100));

/** Waits until `check` gives something. Throws `reason` when it takes too long. */
async function waitFor<T>(
  check: () => T | null | undefined | false,
  reason: string,
  signal?: AbortSignal
): Promise<T> {
  const deadline = Date.now() + LOAD_TIMEOUT_MS;
  for (;;) {
    if (signal?.aborted) throw new Error('Sync cancelled.');
    const found = check();
    if (found) return found;
    if (Date.now() > deadline) throw new Error(reason);
    await pause();
  }
}

const textOf = (el: Element | null | undefined): string =>
  (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
const unitsOf = (el: Element | undefined): number =>
  parseFloat(textOf(el).replace(/,/g, '')) || 0; // "-" when empty

/** Rows of the table that starts at row number `first`, or null while that page is still loading. */
function readRows(first: number): Element[][] | null {
  const rows = [...document.querySelectorAll(`${PAGE} .table-wrapper tbody tr`)];
  if (rows.length === 0 || Number(textOf(rows[0].children[0])) !== first) return null;
  return rows.map((row) => [...row.children]);
}

/**
 * Searches one scrip and reads all its pages. Pages are newest first, so once one holds nothing new the
 * rest is taken from `known`, the complete history of that scrip from an earlier sync.
 */
async function readScrip(
  symbol: string,
  known: HistoryEntry[],
  signal?: AbortSignal
): Promise<HistoryEntry[]> {
  const stopped = `Mero Share's history page stopped at ${symbol}`;
  const input = document.querySelector<HTMLInputElement>(`${PAGE} #script`);
  if (!input) throw new Error(stopped);
  input.value = symbol;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  // The button is replaced by "Processing" while an earlier search is still running
  const search = await waitFor(
    () => document.querySelector<HTMLButtonElement>(`${PAGE} button[type="submit"]`),
    stopped,
    signal
  );
  search.click();
  await pause();

  const knownIds = new Set(known.map((h) => h.id));
  const entries: HistoryEntry[] = [];
  const occurrences = new Map<string, number>();
  let newestFirst = true;
  let read = 0;
  let pages = 0;

  for (;;) {
    const rows = await waitFor(
      () => readRows(read + 1) ?? (document.querySelector(`${PAGE} app-no-records-found`) && []),
      stopped,
      signal
    );
    // The page also says "no records" when a request fails, and a history never gets shorter
    if (rows.length === 0 && (read > 0 || known.length > 0)) throw new Error(stopped);

    let sawNew = false;
    for (const [, scrip, day, creditQty, debitQty, balance, text] of rows) {
      if (textOf(scrip).toUpperCase() !== symbol) continue;
      const date = textOf(day);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('unexpected history table');
      const credit = unitsOf(creditQty);
      const debit = unitsOf(debitQty);
      const description = textOf(text);
      const base = [symbol, date, credit, debit, description].join('|');
      const nth = (occurrences.get(base) ?? 0) + 1;
      occurrences.set(base, nth);
      const previous = entries[entries.length - 1];
      if (previous && date > previous.date) newestFirst = false;
      const id = `${base}|${nth}`;
      if (!knownIds.has(id)) sawNew = true;
      entries.push({
        id,
        symbol,
        date,
        credit,
        debit,
        balance: unitsOf(balance),
        description,
        kind: classifyHistory(description, credit > 0),
      });
    }
    read += rows.length;
    pages++;

    const next = document.querySelector(`${PAGE} li.pagination-next`);
    const isLast = rows.length === 0 || !next || next.classList.contains('disabled');
    if (isLast || (!sawNew && newestFirst && known.length > 0)) break;
    next.querySelector('a')?.click();
    await pause();
  }

  if (pages > 1) {
    // From a later page, the next search would send its request twice and could mix up the replies
    document.querySelector<HTMLElement>(`${PAGE} li.pagination-first a`)?.click();
    await pause();
    await waitFor(() => readRows(1), stopped, signal);
  }
  const readIds = new Set(entries.map((h) => h.id));
  return [...entries, ...known.filter((h) => !readIds.has(h.id))];
}

/**
 * Reads the demat history of each scrip from Mero Share's own Transaction History page, which the caller
 * keeps hidden behind the dashboard. The history cannot be requested directly.
 *
 * `history` holds every scrip either complete or as it was in `known`. `error` says why reading stopped
 * early, and `empty` lists the scrips Mero Share showed nothing for.
 */
export async function readHistoryPage(params: {
  boid: string;
  symbols: string[];
  known: HistoryEntry[];
  onProgress?: (symbol: string, done: number) => void;
  signal?: AbortSignal;
}): Promise<{ history: HistoryEntry[]; empty: string[]; error?: string }> {
  const { boid, symbols, known, onProgress, signal } = params;
  const bySymbol = new Map<string, HistoryEntry[]>();
  for (const h of known) bySymbol.set(h.symbol, [...(bySymbol.get(h.symbol) ?? []), h]);
  const empty: string[] = [];
  let error: string | undefined;

  try {
    if (document.querySelector(PAGE)) {
      // Leave first, or the page would still show the rows and choices of an earlier visit
      window.location.hash = '#/dashboard';
      await waitFor(() => !document.querySelector(PAGE), 'Mero Share did not leave its history page', signal);
    }
    window.location.hash = '#/transaction';
    // The page can only search once it has loaded the account, which it prints in its report header
    const header = await waitFor(
      () => {
        const lines = [...document.querySelectorAll(`${PAGE} .print-bottom-header p`)].map(textOf);
        return lines[0]?.replace(/^Holder name :/, '').trim() ? lines.join(' ') : null;
      },
      "Mero Share's history page did not open",
      signal
    );
    const shownBoid = header.match(/BOID: (\d{16})/)?.[1];
    if (shownBoid && shownBoid !== boid) throw new Error('the history page shows another account');

    for (const [done, symbol] of symbols.entries()) {
      onProgress?.(symbol, done);
      const entries = await readScrip(symbol, bySymbol.get(symbol) ?? [], signal);
      if (entries.length > 0) bySymbol.set(symbol, entries);
      else empty.push(symbol);
      // Nothing at all for the first few means the searches are failing, not that there is no history
      if (empty.length === 3 && done === 2) throw new Error('Mero Share showed no records');
    }
  } catch (err) {
    error = err instanceof Error ? err.message : 'unknown error';
  } finally {
    window.location.hash = '#/dashboard';
  }
  return { history: [...bySymbol.values()].flat(), empty, error };
}
