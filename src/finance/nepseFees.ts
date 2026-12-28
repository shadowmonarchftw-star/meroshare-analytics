import type { InvestorType } from '../shared/types';

export const SEBON_FEE_RATE = 0.00015; // 0.015%
export const DP_FEE_FLAT = 25; // Rs. 25 per transaction per scrip
export const MIN_BROKER_COMMISSION = 10; // Rs. 10 minimum

/**
 * CGT on listed shares by sale date. When the rate changes, append a period; do not edit old ones,
 * because logged sales are taxed at the rate in force on their own date.
 */
export const CGT_SCHEDULE: Array<{ from: string; rates: Record<InvestorType, number> }> = [
  // Income Tax Act as amended by Finance Act 2082
  { from: '0000-00-00', rates: { individual_long: 0.05, individual_short: 0.075, institutional: 0.1 } },
  // Finance Act 2083, effective 1 Shrawan 2083
  { from: '2026-07-17', rates: { individual_long: 0.075, individual_short: 0.1, institutional: 0.1 } },
  // Nepal Gazette notice under s.18(1) of the Finance Act 2083
  { from: '2026-09-22', rates: { individual_long: 0.0375, individual_short: 0.05, institutional: 0.1 } },
];

export function cgtRatesOn(date: string): Record<InvestorType, number> {
  const period = [...CGT_SCHEDULE].reverse().find((p) => p.from <= date);
  return (period ?? CGT_SCHEDULE[0]).rates;
}

/** Rates in force now. */
export const CGT_RATES: Record<InvestorType, number> = CGT_SCHEDULE[CGT_SCHEDULE.length - 1].rates;

/** 0.0375 -> "3.75%", 0.05 -> "5%" */
export function formatRate(rate: number): string {
  return `${parseFloat((rate * 100).toFixed(2))}%`;
}

export const CGT_LABELS: Record<InvestorType, string> = {
  individual_long: `Individual, held over 365 days (${formatRate(CGT_RATES.individual_long)})`,
  individual_short: `Individual, held 365 days or less (${formatRate(CGT_RATES.individual_short)})`,
  institutional: `Institutional (${formatRate(CGT_RATES.institutional)})`,
};

/**
 * NEPSE equity broker commission slabs (SEBON revised rates):
 * - Up to Rs. 50,000: 0.36%
 * - Rs. 50,001 – 5,00,000: 0.33%
 * - Rs. 5,00,001 – 20,00,000: 0.31%
 * - Rs. 20,00,001 – 1,00,00,000: 0.27%
 * - Above Rs. 1,00,00,000: 0.24%
 * Minimum commission: Rs. 10 (when turnover > 0)
 */
export function calculateBrokerCommission(turnover: number): number {
  if (!Number.isFinite(turnover) || turnover <= 0) return 0;
  let rate = 0.0024;
  if (turnover <= 50_000) rate = 0.0036;
  else if (turnover <= 500_000) rate = 0.0033;
  else if (turnover <= 2_000_000) rate = 0.0031;
  else if (turnover <= 10_000_000) rate = 0.0027;
  return Math.max(MIN_BROKER_COMMISSION, turnover * rate);
}

export interface BuyBreakdown {
  turnover: number;
  brokerCommission: number;
  sebonFee: number;
  dpFee: number;
  totalFees: number;
  totalPayable: number;
  effectiveRatePerUnit: number;
}

export function calculateBuyCost(units: number, buyPrice: number): BuyBreakdown {
  if (units <= 0 || buyPrice <= 0) {
    return {
      turnover: 0,
      brokerCommission: 0,
      sebonFee: 0,
      dpFee: 0,
      totalFees: 0,
      totalPayable: 0,
      effectiveRatePerUnit: 0,
    };
  }
  const turnover = units * buyPrice;
  const brokerCommission = calculateBrokerCommission(turnover);
  const sebonFee = turnover * SEBON_FEE_RATE;
  const dpFee = DP_FEE_FLAT;
  const totalFees = brokerCommission + sebonFee + dpFee;
  const totalPayable = turnover + totalFees;
  return {
    turnover,
    brokerCommission,
    sebonFee,
    dpFee,
    totalFees,
    totalPayable,
    effectiveRatePerUnit: totalPayable / units,
  };
}

export interface SellBreakdown {
  turnover: number;
  brokerCommission: number;
  sebonFee: number;
  dpFee: number;
  totalFees: number;
  receivableBeforeTax: number;
  totalCost: number;
  grossProfit: number;
  taxableProfit: number;
  cgtRate: number;
  cgt: number;
  netReceivable: number;
  netProfit: number;
  netProfitPct: number;
}

export function calculateSellProceeds(
  units: number,
  sellPrice: number,
  waccPerUnit: number,
  investorType: InvestorType = 'individual_short',
  rates: Record<InvestorType, number> = CGT_RATES
): SellBreakdown {
  const totalCost = Math.max(0, units * waccPerUnit);
  if (units <= 0 || sellPrice <= 0) {
    return {
      turnover: 0,
      brokerCommission: 0,
      sebonFee: 0,
      dpFee: 0,
      totalFees: 0,
      receivableBeforeTax: 0,
      totalCost,
      grossProfit: -totalCost,
      taxableProfit: 0,
      cgtRate: rates[investorType],
      cgt: 0,
      netReceivable: 0,
      netProfit: -totalCost,
      netProfitPct: totalCost > 0 ? -100 : 0,
    };
  }

  const turnover = units * sellPrice;
  const brokerCommission = calculateBrokerCommission(turnover);
  const sebonFee = turnover * SEBON_FEE_RATE;
  const dpFee = DP_FEE_FLAT;
  const totalFees = brokerCommission + sebonFee + dpFee;
  const receivableBeforeTax = turnover - totalFees;
  const grossProfit = receivableBeforeTax - totalCost;
  const taxableProfit = Math.max(0, grossProfit);
  const cgtRate = rates[investorType];
  const cgt = taxableProfit * cgtRate;
  const netReceivable = receivableBeforeTax - cgt;
  const netProfit = grossProfit - cgt;
  const netProfitPct = totalCost > 0 ? (netProfit / totalCost) * 100 : 0;

  return {
    turnover,
    brokerCommission,
    sebonFee,
    dpFee,
    totalFees,
    receivableBeforeTax,
    totalCost,
    grossProfit,
    taxableProfit,
    cgtRate,
    cgt,
    netReceivable,
    netProfit,
    netProfitPct,
  };
}

/**
 * Solves for the exact sell price per unit required to achieve a target net return %
 * AFTER tiered NEPSE broker commission, SEBON fee, DP fee, and CGT.
 * Pass targetNetReturnPct = 0 for exact breakeven.
 */
export function solveTargetSellPrice(
  units: number,
  waccPerUnit: number,
  targetNetReturnPct = 0,
  investorType: InvestorType = 'individual_short'
): number {
  if (units <= 0 || waccPerUnit <= 0) return 0;

  const totalCost = units * waccPerUnit;
  const targetNetProfit = totalCost * (targetNetReturnPct / 100);

  // Monotonic binary search over price per unit
  let lo = 0;
  let hi = Math.max(waccPerUnit * (1 + Math.max(0, targetNetReturnPct) / 100) * 1.5 + 100, 100);
  while (calculateSellProceeds(units, hi, waccPerUnit, investorType).netProfit < targetNetProfit) {
    hi *= 2;
    if (hi > 1e9) break;
  }

  for (let i = 0; i < 48; i++) {
    const mid = (lo + hi) / 2;
    const { netProfit } = calculateSellProceeds(units, mid, waccPerUnit, investorType);
    if (netProfit < targetNetProfit) lo = mid;
    else hi = mid;
  }

  return Math.round(hi * 100) / 100;
}
