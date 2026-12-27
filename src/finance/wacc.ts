import { calculateBuyCost } from './nepseFees';

export interface WaccSimulationResult {
  newTotalUnits: number;
  newTotalCost: number;
  newWacc: number;
  waccDelta: number;
  waccChangePct: number;
  buyFees: number;
  totalCashRequired: number;
}

/**
 * Simulates averaging down / adding shares to an existing holding including NEPSE buy fees.
 */
export function simulateWaccPurchase(
  currentUnits: number,
  currentWacc: number,
  buyUnits: number,
  buyPrice: number
): WaccSimulationResult {
  const existingCost = Math.max(0, currentUnits) * Math.max(0, currentWacc);
  const buy = calculateBuyCost(Math.max(0, buyUnits), Math.max(0, buyPrice));

  const newTotalUnits = Math.max(0, currentUnits) + Math.max(0, buyUnits);
  const newTotalCost = existingCost + buy.totalPayable;
  const newWacc = newTotalUnits > 0 ? newTotalCost / newTotalUnits : 0;
  const waccDelta = newWacc - currentWacc;
  const waccChangePct = currentWacc > 0 ? (waccDelta / currentWacc) * 100 : 0;

  return {
    newTotalUnits,
    newTotalCost,
    newWacc,
    waccDelta,
    waccChangePct,
    buyFees: buy.totalFees,
    totalCashRequired: buy.totalPayable,
  };
}

/**
 * Computes Adjusted WACC when pending bonus shares are included.
 * Bonus shares have Rs. 0 additional cash outlay in total investment (or Rs. 100 par tax basis in CDSC WACC,
 * here we calculate cash-basis effective WACC = investment / (units + bonusUnits)).
 */
export function calculateBonusAdjustedWacc(
  currentUnits: number,
  currentWacc: number,
  pendingBonusUnits: number
): number {
  const safeUnits = Math.max(0, currentUnits);
  const safeBonus = Math.max(0, pendingBonusUnits);
  const totalUnits = safeUnits + safeBonus;
  if (totalUnits <= 0) return 0;
  return (safeUnits * Math.max(0, currentWacc)) / totalUnits;
}

/**
 * Position sizing calculator for fixed-fractional risk management.
 */
export interface PositionSizeResult {
  maxRiskAmount: number;
  riskPerShare: number;
  units: number;
  grossInvestment: number;
  totalWithFees: number;
  portfolioAllocPct: number;
}

export function calculatePositionSize(
  totalCapital: number,
  riskPct: number,
  entryPrice: number,
  stopLossPrice: number
): PositionSizeResult {
  const maxRiskAmount = Math.max(0, totalCapital) * (Math.max(0, riskPct) / 100);
  const riskPerShare = Math.abs(entryPrice - stopLossPrice);

  if (riskPerShare <= 0 || entryPrice <= 0) {
    return {
      maxRiskAmount,
      riskPerShare: 0,
      units: 0,
      grossInvestment: 0,
      totalWithFees: 0,
      portfolioAllocPct: 0,
    };
  }

  let units = Math.floor(maxRiskAmount / riskPerShare);
  // Cap so total payable does not exceed totalCapital
  if (units * entryPrice > totalCapital && totalCapital > 0) {
    units = Math.floor(totalCapital / entryPrice);
  }

  const buy = calculateBuyCost(units, entryPrice);
  const portfolioAllocPct = totalCapital > 0 ? (buy.totalPayable / totalCapital) * 100 : 0;

  return {
    maxRiskAmount,
    riskPerShare,
    units,
    grossInvestment: buy.turnover,
    totalWithFees: buy.totalPayable,
    portfolioAllocPct,
  };
}
