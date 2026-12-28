import { describe, expect, it } from 'vitest';
import { computePortfolioMetrics } from '../src/finance/analytics';
import {
  computeHealthGrade,
  computeMarketStressTest,
  computePortfolioBreadth,
  generateSmartInsights,
} from '../src/finance/insights';
import { DEFAULT_SETTINGS } from '../src/shared/constants';
import { getNepseMarketStatus } from '../src/shared/marketHours';

describe('Smart insights, breadth, health grades, stress test & session countdown', () => {
  const sampleMetrics = computePortfolioMetrics({
    holdings: [
      {
        symbol: 'NABIL',
        units: 200,
        prevClose: 500,
        ltp: 525,
        value: 105_000,
        cost: 450,
        investment: 90_000,
        gainLoss: 15_000,
        sector: 'Commercial Bank',
      },
      {
        symbol: 'UPPER',
        units: 100,
        prevClose: 200,
        ltp: 190,
        value: 19_000,
        cost: 220,
        investment: 22_000,
        gainLoss: -3_000,
        sector: 'Hydropower',
      },
    ],
    marketData: {
      NABIL: { price: 525, prev_close: 500 },
      UPPER: { price: 190, prev_close: 200 },
    },
    bonusShares: { NABIL: 20 },
    lots: [],
    settings: DEFAULT_SETTINGS,
  });

  it('computes portfolio intraday breadth and health letter grades', () => {
    const breadth = computePortfolioBreadth(sampleMetrics.holdings);
    expect(breadth).toEqual({ advancers: 1, unchanged: 0, decliners: 1, total: 2 });
    expect(computeHealthGrade(90)).toBe('A+');
    expect(computeHealthGrade(72)).toBe('B+');
    expect(computeHealthGrade(35)).toBe('D');
  });

  it('generates actionable smart insights including intraday driver and urgent book closure', () => {
    const insights = generateSmartInsights({
      metrics: sampleMetrics,
      corporateActions: [
        {
          id: 'div_nabil',
          symbol: 'NABIL',
          type: 'Dividend',
          bonusPct: 15,
          cashPct: 10,
          bookClosure: '2026-12-30',
          source: 'ShareSansar',
        },
      ],
      numberFormat: 'nepali',
      hiddenNumbers: false,
      hiddenNames: false,
      now: new Date('2026-12-27T00:00:00Z'),
    });

    expect(insights.some((i) => i.id === 'intraday_driver')).toBe(true);
    expect(insights.some((i) => i.id === 'urgent_book_closure')).toBe(true);
    expect(insights.some((i) => i.id === 'bonus_uplift')).toBe(true);
  });

  it('simulates market and sector shocks accurately in Stress Test', () => {
    const down10 = computeMarketStressTest(
      sampleMetrics,
      -10,
      {},
      500_000,
      'individual_short'
    );
    expect(down10.shockedValue).toBeCloseTo(sampleMetrics.totalValue * 0.9, 1);
    expect(down10.valueDelta).toBeCloseTo(-sampleMetrics.totalValue * 0.1, 1);

    const sectorShock = computeMarketStressTest(
      sampleMetrics,
      0,
      { Hydropower: -20 },
      500_000,
      'individual_short'
    );
    expect(sectorShock.shockedValue).toBeCloseTo(105_000 + 19_000 * 0.8, 1);
  });

  it('matches the header walk-away figure when no shock is applied', () => {
    const none = computeMarketStressTest(sampleMetrics, 0, {}, 500_000, 'individual_short');
    expect(none.shockedWalkAway).toBeCloseTo(sampleMetrics.totalNetWalkAwayValue, 6);
    expect(none.shockedPL).toBeCloseTo(sampleMetrics.totalPL, 6);
  });

  it('returns readable NEPSE countdown labels', () => {
    const open = getNepseMarketStatus(new Date('2026-12-28T06:00:00Z')); // Mon 11:45 NST
    expect(open.countdownLabel).toContain('Closes in');

    const sat = getNepseMarketStatus(new Date('2026-12-26T06:00:00Z')); // Sat
    expect(sat.countdownLabel).toBe('Opens Mon 11:00 NST');
  });
});
