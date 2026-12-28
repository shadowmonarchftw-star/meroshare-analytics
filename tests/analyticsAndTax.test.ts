import { describe, expect, it } from 'vitest';
import {
  computePortfolioMetrics,
  computeRebalanceDeltas,
  consolidateFamilyAccounts,
} from '../src/finance/analytics';
import {
  buildSellTransaction,
  buildXirrInputs,
  calculateXirr,
  classifyHoldingTaxLots,
  summarizeRealizedLedger,
} from '../src/finance/taxEngine';
import type { Holding } from '../src/shared/types';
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
        { id: '1', symbol: 'NABIL', purchaseDate: '2025-01-01', units: 100, rate: 500 }, // >365d
        { id: '2', symbol: 'NABIL', purchaseDate: '2025-06-15', units: 100, rate: 500 }, // 351d -> 15d left
      ],
      'individual_short',
      now
    );

    expect(res.longTermUnits).toBe(100);
    expect(res.shortTermUnits).toBe(100);
    expect(res.nearestLtcgDaysLeft).toBe(15);
    // 160,000 turnover: 528 broker + 24 SEBON + 25 DP leaves a gain of 59,423, or 297.115 a unit.
    // 100 units x 297.115 x (5% - 3.75%)
    expect(res.nearestLtcgTaxSavings).toBeCloseTo(371.39, 1);
  });

  it('computes accurate annualized XIRR', () => {
    const xirr = calculateXirr([
      { date: new Date('2025-01-01T00:00:00Z'), amount: -100_000 },
      { date: new Date('2026-01-01T00:00:00Z'), amount: 120_000 },
    ]);
    expect(xirr).not.toBeNull();
    expect(xirr!).toBeCloseTo(0.2, 2);
  });

  const holding = (over: Partial<Holding>): Holding => ({
    symbol: 'NABIL',
    units: 100,
    prevClose: 500,
    ltp: 500,
    value: 50_000,
    cost: 400,
    investment: 40_000,
    gainLoss: 10_000,
    sector: 'Commercial Bank',
    ...over,
  });

  it('counts a holding with no WACC in value but never as profit', () => {
    const metrics = computePortfolioMetrics({
      holdings: [holding({}), holding({ symbol: 'NTC', cost: 0, investment: 0 })],
      marketData: {},
      bonusShares: {},
      lots: [],
      settings: DEFAULT_SETTINGS,
    });
    expect(metrics.totalValue).toBe(100_000);
    expect(metrics.totalPL).toBe(10_000);
    expect(metrics.totalPLPct).toBeCloseTo(25, 6);
    expect(metrics.stocksInProfit).toBe(1);
    expect(metrics.bestPerformer?.symbol).toBe('NABIL');
    expect(metrics.holdings.find((h) => h.symbol === 'NTC')?.estimatedCgt).toBe(0);
  });

  it('taxes family accounts separately and leaves an uncosted share out of P/L', () => {
    const withHolding = (key: string, h: Holding) => ({
      ...createEmptyAccountData(key, key),
      portfolio: [h],
    });
    const solo = (h: Holding) =>
      computePortfolioMetrics({
        holdings: [h],
        marketData: {},
        bonusShares: {},
        lots: [],
        settings: DEFAULT_SETTINGS,
      });
    const gain = holding({ cost: 400 });
    const loss = holding({ cost: 600 });
    const unknown = holding({ cost: 0 });
    const merged = consolidateFamilyAccounts([
      withHolding('1301010000000001', gain),
      withHolding('1301010000000002', loss),
      withHolding('1301010000000003', unknown),
    ]);
    const family = computePortfolioMetrics({
      ...merged,
      marketData: {},
      settings: DEFAULT_SETTINGS,
    });

    expect(family.totalPL).toBeCloseTo(0, 6);
    expect(family.holdings[0].cost).toBeCloseTo(500, 6);
    expect(family.holdings[0].hasMissingWacc).toBe(true);
    // The loss in one BOID does not cancel the CGT due in another
    expect(family.totalEstimatedCgt).toBeGreaterThan(0);
    expect(family.totalNetWalkAwayValue).toBeCloseTo(
      [gain, loss, unknown].reduce((s, h) => s + solo(h).totalNetWalkAwayValue, 0),
      6
    );
  });

  it('prefers a same-day synced price over a feed that only has the previous close', () => {
    const run = (ltpDate: string) =>
      computePortfolioMetrics({
        holdings: [holding({ ltp: 520, ltpDate })],
        marketData: {
          NABIL: { price: 500, prev_close: 500, closeOnly: true, date: '2026-12-28' },
        },
        bonusShares: {},
        lots: [],
        settings: DEFAULT_SETTINGS,
      });
    expect(run('2026-12-28').holdings[0].liveLtp).toBe(520);
    expect(run('2026-12-28').totalDayPL).toBe(2_000);
    expect(run('2026-12-25').holdings[0].liveLtp).toBe(500);
  });

  it('keeps sectors without a target at their current weight', () => {
    const metrics = computePortfolioMetrics({
      holdings: [holding({})],
      marketData: {},
      bonusShares: {},
      lots: [],
      settings: DEFAULT_SETTINGS,
    });
    const [delta] = computeRebalanceDeltas(metrics.sectors, metrics.totalValue, {});
    expect(delta.actionAmountRs).toBe(0);
  });

  it('treats the newest lots as the ones still held', () => {
    const res = classifyHoldingTaxLots(
      100,
      800,
      500,
      [
        { id: '1', symbol: 'NABIL', purchaseDate: '2020-01-01', units: 100, rate: 500 }, // sold since
        { id: '2', symbol: 'NABIL', purchaseDate: '2026-12-01', units: 100, rate: 500 },
      ],
      'individual_short',
      new Date('2026-12-28T00:00:00Z')
    );
    expect(res.shortTermUnits).toBe(100);
    expect(res.longTermUnits).toBe(0);
  });

  it('logs sales net of fees and CGT, and flags the ones with no cost', () => {
    const sale = buildSellTransaction({
      id: 'a',
      symbol: 'NABIL',
      date: '2026-12-01',
      units: 100,
      price: 500,
      costPerUnit: 400,
      investorType: 'individual_short',
    });
    // 50,000 - 180 - 7.5 - 25 = 49,787.50; CGT 5% of 9,787.50
    expect(sale.fees).toBeCloseTo(212.5, 6);
    expect(sale.cgt).toBeCloseTo(489.375, 6);
    const ledger = summarizeRealizedLedger([
      sale,
      { ...sale, id: 'b', symbol: 'XYZ', costPerUnit: undefined },
    ]);
    expect(ledger.totalRealizedPL).toBeCloseTo(9_787.5 - 489.375, 6);
    expect(ledger.sellsMissingCost).toBe(1);
  });

  it('leaves scrips with incomplete buy history out of XIRR', () => {
    const lot = (symbol: string, units: number, rate: number) => ({
      id: symbol,
      symbol,
      purchaseDate: '2025-12-28',
      units,
      rate,
    });
    const inputs = buildXirrInputs({
      lots: [lot('FULL', 100, 500), lot('PART', 10, 500), lot('NOCOST', 100, 0)],
      transactions: [],
      holdings: ['FULL', 'PART', 'NOCOST'].map((symbol) => ({
        symbol,
        units: 100,
        netWalkAwayValue: 55_000,
      })),
      now: new Date('2026-12-28T06:00:00Z'),
    });
    expect(inputs.coveredSymbols).toBe(1);
    expect(calculateXirr(inputs.flows)!).toBeCloseTo(0.1, 2);
  });
});
