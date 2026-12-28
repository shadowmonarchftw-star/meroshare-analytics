import type { InvestorType, PositionPart, PurchaseLot, TransactionRecord } from '../shared/types';
import { getKathmanduDateParts } from '../shared/marketHours';
import { calculateSellProceeds, CGT_RATES, cgtRatesOn } from './nepseFees';

const MS_PER_DAY = 86_400_000;
export const LTCG_THRESHOLD_DAYS = 365;

export interface LotTaxClassification {
  shortTermUnits: number;
  longTermUnits: number;
  unclassifiedUnits: number;
  nearestLtcgDaysLeft: number | null;
  nearestLtcgUnits: number;
  nearestLtcgTaxSavings: number;
  estimatedCgtAtLtp: number;
  estimatedSellFeesAtLtp: number;
  netWalkAwayValue: number;
}

export function daysBetween(startDateStr: string, referenceDate = new Date()): number {
  const start = new Date(`${startDateStr}T00:00:00Z`).getTime();
  if (Number.isNaN(start)) return 0;
  const today = getKathmanduDateParts(referenceDate);
  const ref = Date.UTC(today.year, today.month - 1, today.day);
  return Math.max(0, Math.floor((ref - start) / MS_PER_DAY));
}

/**
 * Splits a holding's lots into long-term (>365 days) and short-term, and works out the tax saved
 * by holding the nearest short-term lot until it turns long-term.
 *
 * Shares leave a demat account first-in first-out, so when the recorded lots add up to more than the
 * units still held, the units left are the NEWEST lots. A holding with no WACC has an unknown gain,
 * so no CGT is estimated for it.
 */
export function classifyHoldingTaxLots(
  totalUnits: number,
  liveLtp: number,
  waccPerUnit: number,
  lots: PurchaseLot[],
  defaultInvestorType: InvestorType = 'individual_short',
  now = new Date()
): LotTaxClassification {
  if (totalUnits <= 0) {
    return {
      shortTermUnits: 0,
      longTermUnits: 0,
      unclassifiedUnits: 0,
      nearestLtcgDaysLeft: null,
      nearestLtcgUnits: 0,
      nearestLtcgTaxSavings: 0,
      estimatedCgtAtLtp: 0,
      estimatedSellFeesAtLtp: 0,
      netWalkAwayValue: 0,
    };
  }

  let shortTermUnits = 0;
  let longTermUnits = 0;
  let nearestLtcgDaysLeft: number | null = null;
  let nearestLtcgUnits = 0;

  let remaining = totalUnits;
  const newestFirst = [...lots].sort((a, b) => b.purchaseDate.localeCompare(a.purchaseDate));
  for (const lot of newestFirst) {
    if (remaining <= 0) break;
    const take = Math.min(remaining, Math.max(0, lot.units));
    if (take <= 0) continue;
    remaining -= take;

    const heldDays = daysBetween(lot.purchaseDate, now);
    if (heldDays > LTCG_THRESHOLD_DAYS) {
      longTermUnits += take;
    } else {
      shortTermUnits += take;
      const daysLeft = LTCG_THRESHOLD_DAYS - heldDays + 1;
      if (nearestLtcgDaysLeft === null || daysLeft < nearestLtcgDaysLeft) {
        nearestLtcgDaysLeft = daysLeft;
        nearestLtcgUnits = take;
      } else if (daysLeft === nearestLtcgDaysLeft) {
        nearestLtcgUnits += take;
      }
    }
  }

  const unclassifiedUnits = Math.max(0, remaining);
  const fullSell = calculateSellProceeds(totalUnits, liveLtp, waccPerUnit, defaultInvestorType);

  const unitTaxableGain = waccPerUnit > 0 ? fullSell.taxableProfit / totalUnits : 0;

  let estimatedCgt = unitTaxableGain * totalUnits * CGT_RATES[defaultInvestorType];
  if (defaultInvestorType !== 'institutional') {
    estimatedCgt =
      unitTaxableGain *
      (longTermUnits * CGT_RATES.individual_long +
        shortTermUnits * CGT_RATES.individual_short +
        unclassifiedUnits * CGT_RATES[defaultInvestorType]);
  }

  const nearestLtcgTaxSavings =
    defaultInvestorType !== 'institutional'
      ? nearestLtcgUnits *
        unitTaxableGain *
        (CGT_RATES.individual_short - CGT_RATES.individual_long)
      : 0;

  const netWalkAwayValue = Math.max(0, fullSell.receivableBeforeTax - estimatedCgt);

  return {
    shortTermUnits,
    longTermUnits,
    unclassifiedUnits,
    nearestLtcgDaysLeft,
    nearestLtcgUnits,
    nearestLtcgTaxSavings,
    estimatedCgtAtLtp: estimatedCgt,
    estimatedSellFeesAtLtp: fullSell.totalFees,
    netWalkAwayValue,
  };
}

/** Taxes each account's slice on its own (separate broker bill, DP fee and lots), then adds them up. */
export function estimateLiquidation(
  parts: PositionPart[],
  liveLtp: number,
  investorType: InvestorType = 'individual_short',
  now = new Date()
): LotTaxClassification {
  const results = parts.map((p) =>
    classifyHoldingTaxLots(p.units, liveLtp, p.cost, p.lots, investorType, now)
  );
  const sum = (pick: (r: LotTaxClassification) => number) =>
    results.reduce((s, r) => s + pick(r), 0);
  const nearest = results
    .filter((r) => r.nearestLtcgDaysLeft !== null)
    .sort((a, b) => a.nearestLtcgDaysLeft! - b.nearestLtcgDaysLeft!)[0];

  return {
    shortTermUnits: sum((r) => r.shortTermUnits),
    longTermUnits: sum((r) => r.longTermUnits),
    unclassifiedUnits: sum((r) => r.unclassifiedUnits),
    nearestLtcgDaysLeft: nearest?.nearestLtcgDaysLeft ?? null,
    nearestLtcgUnits: nearest?.nearestLtcgUnits ?? 0,
    nearestLtcgTaxSavings: nearest?.nearestLtcgTaxSavings ?? 0,
    estimatedCgtAtLtp: sum((r) => r.estimatedCgtAtLtp),
    estimatedSellFeesAtLtp: sum((r) => r.estimatedSellFeesAtLtp),
    netWalkAwayValue: sum((r) => r.netWalkAwayValue),
  };
}

/** Builds a ledger entry for a sale, net of fees and of the CGT rate in force on the sale date. */
export function buildSellTransaction(params: {
  id: string;
  symbol: string;
  date: string;
  units: number;
  price: number;
  costPerUnit: number;
  investorType: InvestorType;
}): TransactionRecord {
  const { id, symbol, date, units, price, costPerUnit, investorType } = params;
  const sale = calculateSellProceeds(units, price, costPerUnit, investorType, cgtRatesOn(date));
  const cgt = costPerUnit > 0 ? sale.cgt : 0;
  return {
    id,
    symbol,
    date,
    type: 'SELL',
    units,
    price,
    fees: sale.totalFees,
    cgt,
    netAmount: sale.receivableBeforeTax - cgt,
    costPerUnit: costPerUnit > 0 ? costPerUnit : undefined,
  };
}

/** Sales logged before fees and CGT were recorded stored the gross amount; rebuild those. */
function withSaleCosts(
  tx: TransactionRecord,
  waccFallback: Record<string, number>
): TransactionRecord {
  if (tx.type !== 'SELL' || tx.fees !== undefined) return tx;
  return buildSellTransaction({
    ...tx,
    costPerUnit: tx.costPerUnit ?? waccFallback[tx.symbol] ?? 0,
    investorType: 'individual_short',
  });
}

export interface RealizedSummary {
  totalRealizedPL: number;
  totalCashDividends: number;
  totalCgtPaid: number;
  sellCount: number;
  dividendCount: number;
  sellsMissingCost: number; // left out of totalRealizedPL because their cost is unknown
  sellsMissingPrice: number; // left out for the same reason
  estimatedSells: number;
}

export function summarizeRealizedLedger(
  transactions: TransactionRecord[],
  waccFallback: Record<string, number> = {}
): RealizedSummary {
  const summary: RealizedSummary = {
    totalRealizedPL: 0,
    totalCashDividends: 0,
    totalCgtPaid: 0,
    sellCount: 0,
    dividendCount: 0,
    sellsMissingCost: 0,
    sellsMissingPrice: 0,
    estimatedSells: 0,
  };

  for (const raw of transactions) {
    const tx = withSaleCosts(raw, waccFallback);
    if (tx.type === 'DIVIDEND') {
      summary.dividendCount++;
      summary.totalCashDividends += tx.netAmount ?? tx.price * tx.units;
    } else if (tx.type === 'SELL') {
      summary.sellCount++;
      if (tx.price <= 0) {
        summary.sellsMissingPrice++;
        continue;
      }
      if (tx.estimated || tx.estimatedCost) summary.estimatedSells++;
      summary.totalCgtPaid += tx.cgt ?? 0;
      const cost = tx.costPerUnit ?? waccFallback[tx.symbol] ?? 0;
      if (cost <= 0) {
        summary.sellsMissingCost++;
        continue;
      }
      const net = tx.netAmount ?? tx.price * tx.units - (tx.fees ?? 0) - (tx.cgt ?? 0);
      summary.totalRealizedPL += net - cost * tx.units;
    }
  }

  return summary;
}

export interface XirrInputs {
  flows: CashFlow[];
  coveredSymbols: number;
  totalSymbols: number;
}

/**
 * Collects cash flows for XIRR. A scrip counts only when its recorded buys minus sells equal the
 * units held and every buy has a known cost; otherwise its value would show up as profit with no
 * matching outlay.
 */
export function buildXirrInputs(params: {
  lots: PurchaseLot[];
  transactions: TransactionRecord[];
  holdings: Array<{ symbol: string; units: number; netWalkAwayValue: number }>;
  now?: Date;
}): XirrInputs {
  const { lots, transactions, holdings, now = new Date() } = params;
  const perSymbol = new Map<string, { units: number; flows: CashFlow[] }>();
  const entry = (symbol: string) => {
    const key = symbol.trim().toUpperCase();
    if (!perSymbol.has(key)) perSymbol.set(key, { units: 0, flows: [] });
    return perSymbol.get(key)!;
  };
  const add = (symbol: string, date: string, units: number, amount: number) => {
    const d = new Date(`${date}T00:00:00Z`);
    if (Number.isNaN(d.getTime())) return;
    const e = entry(symbol);
    e.units += units;
    if (amount !== 0) e.flows.push({ date: d, amount });
  };

  // A scrip with a demat history already has its purchases in `transactions`
  const inHistory = new Set(
    transactions.filter((t) => t.source === 'MeroShare').map((t) => t.symbol)
  );
  const buyLots = lots.filter((l) => !inHistory.has(l.symbol));
  const missingCost = new Set(
    buyLots.filter((l) => l.rate <= 0).map((l) => l.symbol.trim().toUpperCase())
  );

  for (const lot of buyLots) add(lot.symbol, lot.purchaseDate, lot.units, -(lot.units * lot.rate));
  for (const raw of transactions) {
    const tx = withSaleCosts(raw, {});
    const gross = tx.units * tx.price;
    if (tx.type === 'TRANSFER' || (tx.price <= 0 && tx.type !== 'BONUS')) {
      missingCost.add(tx.symbol.trim().toUpperCase());
    } else if (tx.type === 'BUY' || tx.type === 'IPO' || tx.type === 'RIGHT') {
      add(tx.symbol, tx.date, tx.units, -(gross + (tx.fees ?? 0)));
    } else if (tx.type === 'BONUS') add(tx.symbol, tx.date, tx.units, 0);
    else if (tx.type === 'SELL') add(tx.symbol, tx.date, -tx.units, tx.netAmount ?? gross);
    else if (tx.type === 'DIVIDEND') add(tx.symbol, tx.date, 0, tx.netAmount ?? gross);
  }

  const held = new Map(holdings.map((h) => [h.symbol, h]));
  const flows: CashFlow[] = [];
  let coveredSymbols = 0;
  for (const [symbol, e] of perSymbol) {
    const holding = held.get(symbol);
    if (missingCost.has(symbol) || Math.abs(e.units - (holding?.units ?? 0)) > 0.01) continue;
    flows.push(...e.flows);
    if (holding) {
      coveredSymbols++;
      flows.push({ date: now, amount: holding.netWalkAwayValue });
    }
  }
  return { flows, coveredSymbols, totalSymbols: holdings.length };
}

export interface CashFlow {
  date: Date;
  amount: number; // Negative = outflow (buy), Positive = inflow (sell, dividend, terminal value)
}

/**
 * Computes annualized XIRR (Extended Internal Rate of Return) using Newton-Raphson with bisection fallback.
 * Returns decimal rate (e.g. 0.185 = 18.5% annualized), or null if cashflows are invalid.
 */
export function calculateXirr(cashFlows: CashFlow[]): number | null {
  if (cashFlows.length < 2) return null;
  const hasPos = cashFlows.some((c) => c.amount > 0);
  const hasNeg = cashFlows.some((c) => c.amount < 0);
  if (!hasPos || !hasNeg) return null;

  const sorted = [...cashFlows].sort((a, b) => a.date.getTime() - b.date.getTime());
  const t0 = sorted[0].date.getTime();
  const years = sorted.map((c) => (c.date.getTime() - t0) / (365.25 * MS_PER_DAY));
  if (years[years.length - 1] < 1 / 365) return null; // Need at least 1 day span

  const npv = (r: number) =>
    sorted.reduce((sum, cf, idx) => sum + cf.amount / Math.pow(1 + r, years[idx]), 0);

  const dNpv = (r: number) =>
    sorted.reduce(
      (sum, cf, idx) =>
        years[idx] === 0 ? sum : sum - (years[idx] * cf.amount) / Math.pow(1 + r, years[idx] + 1),
      0
    );

  // Try Newton-Raphson first
  let rate = 0.1;
  for (let i = 0; i < 60; i++) {
    if (rate <= -0.9999) break;
    const f = npv(rate);
    const df = dNpv(rate);
    if (Math.abs(f) < 1e-6) return rate;
    if (Math.abs(df) < 1e-10) break;
    const next = rate - f / df;
    if (!Number.isFinite(next) || next <= -0.9999 || next > 100) break;
    if (Math.abs(next - rate) < 1e-7) return next;
    rate = next;
  }

  // Fallback: Bisection over [-0.95, 10.0]
  let lo = -0.95;
  let hi = 10.0;
  const fLo = npv(lo);
  const fHi = npv(hi);
  if (fLo * fHi > 0) return null;

  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    const fMid = npv(mid);
    if (Math.abs(fMid) < 1e-6) return mid;
    if (fLo * fMid <= 0) hi = mid;
    else lo = mid;
  }
  return (lo + hi) / 2;
}
