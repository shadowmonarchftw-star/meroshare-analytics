import type { InvestorType, PurchaseLot, TransactionRecord } from '../shared/types';
import { calculateSellProceeds } from './nepseFees';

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
  const ref = Date.UTC(
    referenceDate.getUTCFullYear(),
    referenceDate.getUTCMonth(),
    referenceDate.getUTCDate()
  );
  return Math.max(0, Math.floor((ref - start) / MS_PER_DAY));
}

/**
 * Classifies a holding's lots into Long-Term (>365 days -> 5% CGT) vs Short-Term (<=365 days -> 7.5% CGT)
 * and calculates exact tax savings if the nearest short-term lot is held until LTCG eligibility.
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
  // FIFO lot allocation
  const sortedLots = [...lots].sort((a, b) => a.purchaseDate.localeCompare(b.purchaseDate));
  for (const lot of sortedLots) {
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

  let estimatedCgt = fullSell.cgt;
  if (defaultInvestorType !== 'institutional' && (shortTermUnits > 0 || longTermUnits > 0)) {
    const unitTaxableGain = fullSell.taxableProfit / totalUnits;
    const defaultRate = defaultInvestorType === 'individual_long' ? 0.05 : 0.075;
    estimatedCgt =
      longTermUnits * unitTaxableGain * 0.05 +
      shortTermUnits * unitTaxableGain * 0.075 +
      unclassifiedUnits * unitTaxableGain * defaultRate;
  }

  // Tax saved by holding the nearest short-term lot past 365 days (2.5% difference on taxable profit)
  const unitTaxableGain = totalUnits > 0 ? fullSell.taxableProfit / totalUnits : 0;
  const nearestLtcgTaxSavings =
    defaultInvestorType !== 'institutional' && nearestLtcgUnits > 0 && unitTaxableGain > 0
      ? nearestLtcgUnits * unitTaxableGain * 0.025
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

export interface RealizedSummary {
  totalRealizedPL: number;
  totalCashDividends: number;
  totalCgtPaid: number;
  sellCount: number;
  dividendCount: number;
}

export function summarizeRealizedLedger(
  transactions: TransactionRecord[],
  waccFallback: Record<string, number> = {}
): RealizedSummary {
  let totalRealizedPL = 0;
  let totalCashDividends = 0;
  let totalCgtPaid = 0;
  let sellCount = 0;
  let dividendCount = 0;

  for (const tx of transactions) {
    if (tx.type === 'DIVIDEND') {
      dividendCount++;
      totalCashDividends += tx.netAmount ?? tx.price * tx.units;
    } else if (tx.type === 'SELL') {
      sellCount++;
      const cgt = tx.cgt ?? 0;
      totalCgtPaid += cgt;
      if (tx.netAmount !== undefined) {
        const costBasis = (waccFallback[tx.symbol] ?? 0) * tx.units;
        totalRealizedPL += tx.netAmount - costBasis;
      } else {
        const gross = tx.price * tx.units - (tx.fees ?? 0) - cgt;
        const costBasis = (waccFallback[tx.symbol] ?? 0) * tx.units;
        totalRealizedPL += gross - costBasis;
      }
    }
  }

  return {
    totalRealizedPL,
    totalCashDividends,
    totalCgtPaid,
    sellCount,
    dividendCount,
  };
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
