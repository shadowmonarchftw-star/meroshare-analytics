import type {
  HistoryEntry,
  HistoryKind,
  InvestorType,
  PurchaseLot,
  TradePrice,
  TransactionRecord,
} from '../shared/types';
import { getParValue } from '../shared/constants';
import { calculateBuyCost, calculateSellProceeds, cgtRatesOn } from './nepseFees';
import { LTCG_THRESHOLD_DAYS } from './taxEngine';

const MS_PER_DAY = 86_400_000;
const dayNumber = (date: string): number => Date.parse(`${date}T00:00:00Z`) / MS_PER_DAY;
export const addDays = (date: string, days: number): string =>
  new Date((dayNumber(date) + days) * MS_PER_DAY).toISOString().slice(0, 10);

/** Reads Mero Share's history text, e.g. "ON-DR TD:100002 TX:..." or "CA-Bonus 00010745 B-12.5%-80/81 CREDIT". */
export function classifyHistory(description: string, isCredit: boolean): HistoryKind {
  const d = description.trim().toUpperCase();
  if (d.startsWith('ON-CR') && isCredit) return 'BUY';
  if (d.startsWith('ON-DR') && !isCredit) return 'SELL';
  if (d.startsWith('CA-BONUS') && isCredit) return 'BONUS';
  if (d.startsWith('CA-RIGHT') && isCredit) return 'RIGHT';
  if (/^(INITIAL PUBLIC|IPO|FPO|FURTHER PUBLIC)/.test(d) && isCredit) return 'IPO';
  return 'TRANSFER';
}

/** NEPSE closed on Friday and Saturday until 6 April 2026, and on Saturday and Sunday since. */
function isTradingWeekday(date: string): boolean {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return date >= '2026-04-06' ? day !== 0 && day !== 6 : day !== 5 && day !== 6;
}

export function previousTradingWeekday(date: string): string {
  let d = addDays(date, -1);
  while (!isTradingWeekday(d)) d = addDays(d, -1);
  return d;
}

/** Shares move on settlement: T+2, or T+3 before 24 January 2021. Public holidays are not known here. */
export function estimateTradeDate(settledOn: string): string {
  let d = settledOn;
  for (let i = settledOn < '2021-01-24' ? 3 : 2; i > 0; i--) d = previousTradingWeekday(d);
  return d;
}

/** Pairs each credit with the lot Mero Share recorded for it, which carries the real purchase price. */
function matchLots(history: HistoryEntry[], lots: PurchaseLot[]): Map<string, PurchaseLot> {
  const unused = lots.filter((l) => l.rate > 0);
  const matched = new Map<string, PurchaseLot>();
  for (const entry of history) {
    if (entry.credit <= 0) continue;
    let best = -1;
    let bestGap = 8;
    unused.forEach((lot, i) => {
      if (lot.symbol !== entry.symbol || lot.units !== entry.credit) return;
      const gap = Math.abs(dayNumber(lot.purchaseDate) - dayNumber(entry.date));
      if (gap < bestGap) {
        best = i;
        bestGap = gap;
      }
    });
    if (best >= 0) matched.set(entry.id, unused.splice(best, 1)[0]);
  }
  return matched;
}

/**
 * Purchase dates of the units still held, first in first out, for the 365-day tax split. The history has no
 * prices, so the rate stays 0. Scrips with lots typed in by the user keep exactly those.
 */
export function withPurchaseDates(existing: PurchaseLot[], history: HistoryEntry[]): PurchaseLot[] {
  const manual = existing.filter((l) => l.source === 'Manual');
  const typed = new Set(manual.map((l) => l.symbol));
  const open = new Map<string, PurchaseLot[]>();

  const oldestFirst = [...history].sort((a, b) => a.date.localeCompare(b.date) || b.credit - a.credit);
  for (const h of oldestFirst) {
    if (typed.has(h.symbol)) continue;
    const lots = open.get(h.symbol) ?? [];
    open.set(h.symbol, lots);
    if (h.credit > 0) {
      const source =
        h.kind === 'IPO' ? 'IPO' : h.kind === 'BONUS' ? 'Bonus' : h.kind === 'RIGHT' ? 'Right' : 'Secondary';
      lots.push({ id: h.id, symbol: h.symbol, purchaseDate: h.date, units: h.credit, rate: 0, source });
    }
    let left = h.debit;
    while (left > 0 && lots.length > 0) {
      const take = Math.min(left, lots[0].units);
      lots[0].units -= take;
      left -= take;
      if (lots[0].units <= 0) lots.shift();
    }
  }
  return [...manual, ...[...open.values()].flat()];
}

/** Trades whose price Mero Share does not give and nobody has filled in yet. */
export function findUnpricedTrades(
  history: HistoryEntry[],
  lots: PurchaseLot[],
  prices: Record<string, TradePrice>
): HistoryEntry[] {
  const matched = matchLots(history, lots);
  return history.filter(
    (h) => !prices[h.id] && (h.kind === 'SELL' || (h.kind === 'BUY' && !matched.has(h.id)))
  );
}

/**
 * Turns the demat history of ONE account into ledger entries. Mero Share gives units and dates only, so
 * prices come from its purchase report, then from what the user typed or a closing-price estimate.
 *
 * Cost is the running weighted average (WACC), while the holding period follows first-in first-out.
 * A price of 0 means it is unknown.
 */
export function buildHistoryLedger(params: {
  history: HistoryEntry[];
  lots: PurchaseLot[];
  prices: Record<string, TradePrice>;
  manual?: TransactionRecord[];
  investorType?: InvestorType;
}): TransactionRecord[] {
  const { history, lots, prices, manual = [], investorType = 'individual_short' } = params;
  const matched = matchLots(history, lots);
  const typedSales = manual.filter((t) => t.type === 'SELL');
  const out: TransactionRecord[] = [];

  const bySymbol = new Map<string, HistoryEntry[]>();
  for (const h of history) bySymbol.set(h.symbol, [...(bySymbol.get(h.symbol) ?? []), h]);

  for (const entries of bySymbol.values()) {
    entries.sort((a, b) => a.date.localeCompare(b.date) || b.credit - a.credit);
    let queue: Array<{ date: string; units: number }> = [];
    let held = 0;
    let cost = 0; // total cost of the units held
    let costKnown = true;
    let costEstimated = false;

    for (const h of entries) {
      const base = { id: h.id, symbol: h.symbol, date: h.date, source: 'MeroShare' as const };

      if (h.credit > 0) {
        const lot = matched.get(h.id);
        const known = prices[h.id];
        let price = 0;
        let fees = 0;
        let estimated = false;
        if (lot) price = lot.rate;
        else if (h.kind === 'BUY' && known?.price) {
          price = known.price;
          fees = calculateBuyCost(h.credit, price).totalFees;
          estimated = known.estimated;
        } else if (h.kind === 'IPO' || h.kind === 'RIGHT' || h.kind === 'BONUS') {
          price = getParValue(h.symbol);
          estimated = h.kind !== 'BONUS';
        }

        queue.push({ date: h.date, units: h.credit });
        held += h.credit;
        cost += h.credit * price + fees;
        if (price <= 0) costKnown = false;
        if (estimated) costEstimated = true;
        out.push({
          ...base,
          type: h.kind === 'SELL' ? 'TRANSFER' : h.kind,
          units: h.credit,
          price,
          fees,
          netAmount: h.kind === 'BONUS' ? 0 : -(h.credit * price + fees),
          estimated,
        });
        continue;
      }

      // A debit larger than the units on record means the history starts partway through
      if (h.debit > held) costKnown = false;
      const average = costKnown && held > 0 ? cost / held : 0;
      let left = h.debit;
      let longUnits = 0;
      while (left > 0 && queue.length > 0) {
        const take = Math.min(left, queue[0].units);
        if (dayNumber(h.date) - dayNumber(queue[0].date) > LTCG_THRESHOLD_DAYS) longUnits += take;
        queue[0].units -= take;
        left -= take;
        if (queue[0].units <= 0) queue.shift();
      }
      const estimatedCost = costEstimated;
      held = Math.max(0, held - h.debit);
      cost = held > 0 ? cost - average * h.debit : 0;
      if (held === 0) {
        queue = [];
        costKnown = true;
        costEstimated = false;
      }

      if (h.kind !== 'SELL') {
        out.push({ ...base, type: 'TRANSFER', units: -h.debit, price: 0 });
        continue;
      }

      // The user already logged this sale by hand, with its real price
      const twin = typedSales.findIndex(
        (t) =>
          t.symbol === h.symbol &&
          t.units === h.debit &&
          Math.abs(dayNumber(t.date) - dayNumber(h.date)) <= 10
      );
      if (twin >= 0) {
        typedSales.splice(twin, 1);
        continue;
      }

      const known = prices[h.id];
      const price = known?.price ?? 0;
      const sale = calculateSellProceeds(h.debit, price, average, investorType);
      const rates = cgtRatesOn(h.date);
      const longShare = longUnits / h.debit;
      const rate =
        investorType === 'institutional'
          ? rates.institutional
          : rates.individual_long * longShare + rates.individual_short * (1 - longShare);
      const cgt = average > 0 ? sale.taxableProfit * rate : 0;
      out.push({
        ...base,
        type: 'SELL',
        units: h.debit,
        price,
        fees: sale.totalFees,
        cgt,
        netAmount: sale.receivableBeforeTax - cgt,
        costPerUnit: average,
        estimated: known?.estimated,
        estimatedCost,
      });
    }
  }
  return out;
}
