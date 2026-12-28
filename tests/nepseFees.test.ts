import { describe, expect, it } from 'vitest';
import {
  calculateBrokerCommission,
  calculateBuyCost,
  calculateSellProceeds,
  cgtRatesOn,
  solveTargetSellPrice,
} from '../src/finance/nepseFees';
import {
  calculateBonusAdjustedWacc,
  calculatePositionSize,
  simulateWaccPurchase,
} from '../src/finance/wacc';

describe('NEPSE brokerage slabs, fees, and CGT engine', () => {
  it('enforces Rs. 10 minimum commission and tiered slabs', () => {
    expect(calculateBrokerCommission(0)).toBe(0);
    expect(calculateBrokerCommission(1000)).toBe(10); // 0.36% = 3.6 -> min 10
    expect(calculateBrokerCommission(50_000)).toBeCloseTo(180, 2); // 0.36%
    expect(calculateBrokerCommission(100_000)).toBeCloseTo(330, 2); // 0.33%
    expect(calculateBrokerCommission(1_000_000)).toBeCloseTo(3100, 2); // 0.31%
    expect(calculateBrokerCommission(5_000_000)).toBeCloseTo(13_500, 2); // 0.27%
    expect(calculateBrokerCommission(20_000_000)).toBeCloseTo(48_000, 2); // 0.24%
  });

  it('calculates exact buy cost with SEBON and DP fees', () => {
    const buy = calculateBuyCost(100, 500); // 50,000 turnover
    expect(buy.brokerCommission).toBeCloseTo(180, 2);
    expect(buy.sebonFee).toBeCloseTo(7.5, 2);
    expect(buy.dpFee).toBe(25);
    expect(buy.totalFees).toBeCloseTo(212.5, 2);
    expect(buy.totalPayable).toBeCloseTo(50_212.5, 2);
  });

  it('applies the current CGT rates: 3.75% long-term, 5% short-term, 10% institutional', () => {
    const lt = calculateSellProceeds(100, 800, 500, 'individual_long');
    const st = calculateSellProceeds(100, 800, 500, 'individual_short');
    const inst = calculateSellProceeds(100, 800, 500, 'institutional');

    expect(lt.cgtRate).toBe(0.0375);
    expect(st.cgtRate).toBe(0.05);
    expect(inst.cgtRate).toBe(0.1);
    expect(lt.netProfit).toBeGreaterThan(st.netProfit);
    expect(st.netProfit).toBeGreaterThan(inst.netProfit);

    // Zero CGT when selling at a loss
    const loss = calculateSellProceeds(100, 400, 500, 'individual_short');
    expect(loss.taxableProfit).toBe(0);
    expect(loss.cgt).toBe(0);
  });

  it('taxes a sale at the rate in force on its own date', () => {
    expect(cgtRatesOn('2026-07-16').individual_short).toBe(0.075);
    expect(cgtRatesOn('2026-07-17').individual_short).toBe(0.1);
    expect(cgtRatesOn('2026-09-21').individual_long).toBe(0.075);
    expect(cgtRatesOn('2026-09-22').individual_long).toBe(0.0375);
  });

  it('solves exact breakeven and 20% net target sell prices after all fees & CGT', () => {
    const be = solveTargetSellPrice(100, 500, 0, 'individual_short');
    const beCheck = calculateSellProceeds(100, be, 500, 'individual_short');
    expect(beCheck.netProfit).toBeGreaterThanOrEqual(-1);
    expect(beCheck.netProfit).toBeLessThan(2);

    const goal20 = solveTargetSellPrice(100, 500, 20, 'individual_long');
    const goalCheck = calculateSellProceeds(100, goal20, 500, 'individual_long');
    expect(goalCheck.netProfitPct).toBeCloseTo(20, 1);
  });

  it('simulates WACC averaging, bonus-adjusted WACC, and position sizing', () => {
    const wacc = simulateWaccPurchase(100, 600, 100, 400);
    expect(wacc.newTotalUnits).toBe(200);
    expect(wacc.newWacc).toBeCloseTo((60_000 + 40_000 + wacc.buyFees) / 200, 2);

    expect(calculateBonusAdjustedWacc(100, 500, 25)).toBeCloseTo(400, 2);

    const pos = calculatePositionSize(1_000_000, 1, 500, 450); // 10,000 risk / 50 per share = 200 units
    expect(pos.units).toBe(200);
    expect(pos.maxRiskAmount).toBe(10_000);
  });
});
