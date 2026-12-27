import { describe, expect, it } from 'vitest';
import {
  computePortfolioMetrics,
  computeRebalanceDeltas,
  consolidateFamilyAccounts,
} from '../src/finance/analytics';
import { calculateXirr, classifyHoldingTaxLots } from '../src/finance/taxEngine';
import { DEFAULT_SETTINGS } from '../src/shared/constants';
import { createEmptyAccountData } from '../src/storage/schema';

describe('Portfolio analytics, Family consolidation, Tax engine & XIRR', () => {
  it('enriches all rows consistently with live LTP so row sum equals totalValue and computes Day P/L & circuits', () => {
    const metrics = computePortfolioMetrics({
      holdings: [
        {
          symbol: 'NABIL',
          units: 100,
          prevClose: 500,
          ltp: 500, // stale synced ltp
          value: 50_000,
          cost: 450,
          investment: 45_000,
          gainLoss: 5_000,
          sector: 'Commercial Bank',
        },
        {
          symbol: 'UPPER',
          units: 50,
          prevClose: 200,
          ltp: 200,
          value: 10_000,
          cost: 250,
          investment: 12_500,
          gainLoss: -2_500,
          sector: 'Hydropower',
        },
      ],
      marketData: {
        NABIL: { price: 550, prev_close: 500 }, // +10% positive circuit!
        UPPER: { price: 190, prev_close: 200 }, // -5%
      },
      bonusShares: { NABIL: 10 },
      lots: [],
      settings: DEFAULT_SETTINGS,
    });

    const rowSum = metrics.holdings.reduce((s, h) => s + h.liveValue, 0);
    expect(metrics.totalValue).toBe(rowSum);
    expect(metrics.totalValue).toBe(55_000 + 9_500);
    // Day P/L: +50*100 + (-10)*50 = +4500
    expect(metrics.totalDayPL).toBe(4500);
    expect(metrics.circuitUpStocks.map((s) => s.symbol)).toEqual(['NABIL']);
    expect(metrics.holdings.find((h) => h.symbol === 'NABIL')?.adjustedWacc).toBeCloseTo(
      45_000 / 110,
      2
    );
    expect(metrics.hhiIndex).toBeGreaterThan(0);
    expect(metrics.healthScore).toBeGreaterThanOrEqual(0);
    expect(metrics.healthScore).toBeLessThanOrEqual(100);
  });

  it('consolidates multiple family BOIDs with blended weighted WACC', () => {
    const acc1 = createEmptyAccountData('1301010000000001', 'Personal');
    acc1.portfolio = [
      {
        symbol: 'NABIL',
        units: 100,
        prevClose: 500,
        ltp: 520,
        value: 52_000,
        cost: 400,
        investment: 40_000,
        gainLoss: 12_000,
        sector: 'Commercial Bank',
      },
    ];
    const acc2 = createEmptyAccountData('1301010000000002', 'Mom');
    acc2.portfolio = [
      {
        symbol: 'NABIL',
        units: 100,
        prevClose: 500,
        ltp: 520,
        value: 52_000,
        cost: 600,
        investment: 60_000,
        gainLoss: -8_000,
        sector: 'Commercial Bank',
      },
    ];

    const merged = consolidateFamilyAccounts([acc1, acc2]);
    expect(merged.holdings).toHaveLength(1);
    expect(merged.holdings[0].units).toBe(200);
    expect(merged.holdings[0].cost).toBeCloseTo(500, 2);
    expect(merged.accountBreakdownBySymbol.NABIL).toHaveLength(2);
  });

  it('computes sector rebalance deltas accurately', () => {
    const deltas = computeRebalanceDeltas(
      [
        {
          sector: 'Commercial Bank',
          color: '#3b82f6',
          count: 2,
          value: 700_000,
          investment: 600_000,
          profit: 100_000,
          profitPct: 16.7,
          weightPct: 70,
          dailyPL: 0,
        },
        {
          sector: 'Hydropower',
          color: '#14b8a6',
          count: 2,
          value: 300_000,
          investment: 300_000,
          profit: 0,
          profitPct: 0,
          weightPct: 30,
          dailyPL: 0,
        },
      ],
      1_000_000,
      { 'Commercial Bank': 50, Hydropower: 50 }
    );

    const bank = deltas.find((d) => d.sector === 'Commercial Bank')!;
    const hydro = deltas.find((d) => d.sector === 'Hydropower')!;
    expect(bank.actionAmountRs).toBeCloseTo(-200_000, 1);
    expect(hydro.actionAmountRs).toBeCloseTo(200_000, 1);
  });

  it('classifies short-term vs long-term tax lots and calculates LTCG savings', () => {
    const now = new Date('2026-06-01T00:00:00Z');
    const res = classifyHoldingTaxLots(
      200,
      800,
      500,
      [
        { id: '1', symbol: 'NABIL', purchaseDate: '2025-01-01', units: 100, rate: 500 }, // >365d -> 5%
        { id: '2', symbol: 'NABIL', purchaseDate: '2025-06-15', units: 100, rate: 500 }, // 351d -> 15d left
      ],
      'individual_short',
      now
    );

    expect(res.longTermUnits).toBe(100);
    expect(res.shortTermUnits).toBe(100);
    expect(res.nearestLtcgDaysLeft).toBe(15);
    expect(res.nearestLtcgTaxSavings).toBeGreaterThan(700);
  });

  it('computes accurate annualized XIRR', () => {
    const xirr = calculateXirr([
      { date: new Date('2025-01-01T00:00:00Z'), amount: -100_000 },
      { date: new Date('2026-01-01T00:00:00Z'), amount: 120_000 },
    ]);
    expect(xirr).not.toBeNull();
    expect(xirr!).toBeCloseTo(0.2, 2);
  });
});
