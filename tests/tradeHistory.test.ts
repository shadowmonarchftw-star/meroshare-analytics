import { describe, expect, it } from 'vitest';
import type { HistoryEntry, PurchaseLot } from '../src/shared/types';
import {
  buildHistoryLedger,
  classifyHistory,
  estimateTradeDate,
  findUnpricedTrades,
  withPurchaseDates,
} from '../src/finance/tradeHistory';
import { buildXirrInputs, summarizeRealizedLedger } from '../src/finance/taxEngine';
import { parseDailyCloses } from '../src/data/dailyCloses';

const entry = (
  id: string,
  date: string,
  kind: HistoryEntry['kind'],
  units: number,
  symbol = 'NABIL'
): HistoryEntry => {
  const out = kind === 'SELL';
  return { id, symbol, date, kind, credit: out ? 0 : units, debit: out ? units : 0, balance: 0, description: '' };
};
const lot = (date: string, units: number, rate: number): PurchaseLot => ({
  id: `${date}_${units}`,
  symbol: 'NABIL',
  purchaseDate: date,
  units,
  rate,
});
const typed = (price: number) => ({ price, estimated: false });

describe('Mero Share history text', () => {
  it.each([
    ['ON-CR TD:100001 TX:200001 1301010000000001 SET:3000000000001', true, 'BUY'],
    ['ON-DR TD:100002 TX:200002 1301010000000001 SET:3000000000002', false, 'SELL'],
    ['CA-Bonus                  00010745    B-12.5%-80/81 CREDIT', true, 'BONUS'],
    ['CA-Rights                 00011980    R-20% 81/82 CREDIT', true, 'RIGHT'],
    ['INITIAL PUBLIC OFFERING   00010512         IPO-2081 CREDIT', true, 'IPO'],
    ['CA-Merger 00011', false, 'TRANSFER'],
  ])('%s', (text, isCredit, kind) => expect(classifyHistory(text, isCredit)).toBe(kind));
});

describe('Trade ledger', () => {
  it('prices a sale with fees, WACC and CGT split by first-in first-out holding period', () => {
    const [, , sale] = buildHistoryLedger({
      history: [
        entry('a', '2025-01-06', 'BUY', 100),
        entry('b', '2026-10-05', 'BUY', 100),
        entry('c', '2026-12-01', 'SELL', 150),
      ],
      lots: [lot('2025-01-06', 100, 400), lot('2026-10-05', 100, 500)],
      prices: { c: typed(600) },
    });
    // 90,000 turnover: commission 0.33% = 297, SEBON 0.015% = 13.5, DP 25
    expect(sale.costPerUnit).toBe(450);
    expect(sale.fees).toBeCloseTo(335.5, 2);
    // Gain 22,164.5, of which 100/150 is long-term at 3.75% and 50/150 short-term at 5%
    expect(sale.cgt).toBeCloseTo(22_164.5 * (0.0375 * (2 / 3) + 0.05 / 3), 2);
    expect(summarizeRealizedLedger([sale]).totalRealizedPL).toBeCloseTo(22_164.5 - sale.cgt!, 2);
  });

  it('never invents a profit when a price or a cost is unknown', () => {
    const ledger = buildHistoryLedger({
      history: [
        entry('noPrice', '2026-01-05', 'BUY', 10),
        entry('sale1', '2026-02-05', 'SELL', 10),
        // More sold than ever recorded coming in
        entry('sale2', '2026-03-05', 'SELL', 10, 'NICA'),
      ],
      lots: [],
      prices: { sale1: typed(500), sale2: typed(500) },
    });
    expect(summarizeRealizedLedger(ledger)).toMatchObject({ totalRealizedPL: 0, sellCount: 2, sellsMissingCost: 2 });
    expect(summarizeRealizedLedger(buildHistoryLedger({ history: [entry('s', '2026-01-05', 'SELL', 1)], lots: [], prices: {} }))).toMatchObject({
      totalRealizedPL: 0,
      sellsMissingPrice: 1,
    });
  });

  it('does not count a sale twice when the user already logged it', () => {
    const ledger = buildHistoryLedger({
      history: [entry('a', '2025-01-06', 'BUY', 10), entry('b', '2026-06-03', 'SELL', 10)],
      lots: [lot('2025-01-06', 10, 400)],
      prices: { b: typed(500) },
      manual: [{ id: 'm', symbol: 'NABIL', date: '2026-06-01', type: 'SELL', units: 10, price: 505 }],
    });
    expect(ledger.map((t) => t.type)).toEqual(['BUY']);
  });

  it('gives XIRR each purchase once, and bonus shares as units that cost no cash', () => {
    const lots = [lot('2025-01-06', 100, 400)];
    const trades = buildHistoryLedger({
      history: [entry('a', '2025-01-06', 'BUY', 100), entry('b', '2025-06-02', 'BONUS', 10)],
      lots,
      prices: {},
    });
    const { flows, coveredSymbols } = buildXirrInputs({
      lots,
      transactions: trades,
      holdings: [{ symbol: 'NABIL', units: 110, netWalkAwayValue: 50_000 }],
    });
    expect(coveredSymbols).toBe(1);
    expect(flows.map((f) => f.amount)).toEqual([-40_000, 50_000]);
  });

  it('dates the units still held first in first out, leaving scrips with typed lots alone', () => {
    const history = [
      entry('late', '2026-06-01', 'BONUS', 20),
      entry('sold', '2026-02-02', 'SELL', 120),
      entry('mid', '2025-06-02', 'BUY', 50),
      entry('early', '2025-01-06', 'BUY', 100),
      entry('other', '2025-01-06', 'BUY', 10, 'NICA'),
    ];
    const manual: PurchaseLot = { ...lot('2020-01-01', 5, 100), symbol: 'NICA', source: 'Manual' };
    const lots = withPurchaseDates([manual, lot('2024-01-01', 1, 1)], history);
    expect(lots.map((l) => [l.symbol, l.purchaseDate, l.units])).toEqual([
      ['NICA', '2020-01-01', 5],
      ['NABIL', '2025-06-02', 30],
      ['NABIL', '2026-06-01', 20],
    ]);
  });

  it('marks a profit as estimated when only the buying price was a guess', () => {
    const ledger = buildHistoryLedger({
      history: [entry('a', '2025-01-06', 'BUY', 10), entry('b', '2026-06-03', 'SELL', 10)],
      lots: [],
      prices: { a: { price: 400, estimated: true }, b: typed(500) },
    });
    expect(ledger[1]).toMatchObject({ estimated: false, estimatedCost: true });
    expect(summarizeRealizedLedger(ledger).estimatedSells).toBe(1);
  });

  it('asks for estimates only where Mero Share has no price', () => {
    const history = [
      entry('a', '2025-01-06', 'BUY', 100),
      entry('b', '2025-02-06', 'BUY', 50),
      entry('c', '2026-12-01', 'SELL', 150),
      entry('d', '2025-06-02', 'BONUS', 10),
    ];
    const ids = findUnpricedTrades(history, [lot('2025-01-06', 100, 400)], { c: typed(600) }).map((h) => h.id);
    expect(ids).toEqual(['b']);
  });
});

describe('Closing price estimates', () => {
  it('steps back two trading days, using the weekend in force at the time', () => {
    expect(estimateTradeDate('2026-12-29')).toBe('2026-12-25'); // Tue -> Mon -> Fri
    expect(estimateTradeDate('2025-12-29')).toBe('2025-12-25'); // Mon -> Sun -> Thu
  });

  const page = (date: string, rows: string) =>
    `<h5>As of : <span class="text-org">${date}</span></h5><table><tr><th>S.No</th><th>Symbol</th><th>Close</th></tr>${rows}</table>`;

  it('reads a day, tells a holiday from a wrong page', () => {
    const row = '<tr><td>1</td><td><a href="#">NABIL</a></td><td>1,531.50</td></tr>';
    expect(parseDailyCloses(page('2026-06-15', row), '2026-06-15')).toEqual({ NABIL: 1531.5 });
    expect(parseDailyCloses(page('2026-12-26', ''), '2026-12-26')).toEqual({});
    expect(parseDailyCloses(page('2026-12-28', row), '2026-06-15')).toBeNull();
    expect(parseDailyCloses('<h1>Maintenance</h1>', '2026-06-15')).toBeNull();
  });
});
