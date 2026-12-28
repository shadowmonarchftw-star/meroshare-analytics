import { describe, expect, it } from 'vitest';
import { parseDividendRows, parseRightShareRows } from '../src/data/corporateScraper';
import {
  parseLiveTradingHtml,
  parseMarketPayload,
  shouldReplaceMarketCache,
} from '../src/data/marketData';
import { projectCorporateAction } from '../src/finance/corporateMath';
import { getNepseMarketStatus, isMarketCacheStale } from '../src/shared/marketHours';
import type { CorporateAction, MarketDataCache } from '../src/shared/types';

const link = (label: string) => `<a href='https://www.sharesansar.com/company/x'>${label}</a>`;

// Trimmed from https://www.sharesansar.com/live-trading
const LIVE_PAGE = `
  <h5>As of : <span id="dDate" class="text-org">2026-12-28 15:00:00</span>
  <div class="mu-list"><h4>NEPSE Index</h4><p class="mu-price">4,983,488,506</p>
    <p><span class="mu-value text-red pull-left" > 2,576.29</span>
    <span class="mu-percent text-red pull-right" > -0.10% <i class="fa fa-caret-down" ></i></span></p></div>
  <table><thead><tr><th width="10px">S.No</th><th>Symbol</th><th class="text-center">LTP</th>
    <th>Point Change</th><th>% Change</th><th>Open</th><th>High</th><th>Low</th><th>Volume</th>
    <th class="text-center">Prev. Close</th></tr></thead><tbody>
    <tr><td class="danger-index"> 1</td><td> <a href="x" title="ACLBSL">ACLBSL</a> </td><td> 687.00</td>
      <td>-13.00</td><td>-1.86</td><td>700.00</td><td>705.00</td><td>686.00</td><td>1,234.00</td><td>1,700.00</td></tr>
  </tbody></table>`;

describe('Live price feed', () => {
  it('reads the traded price, previous close, date and signed index move', () => {
    const { cache } = parseLiveTradingHtml(LIVE_PAGE)!;
    expect(cache.data.ACLBSL).toMatchObject({ price: 687, prev_close: 1700, volume: 1234 });
    expect(cache.asOf).toBe('2026-12-28');
    expect(cache.closeOnly).toBe(false);
    expect(cache.nepseIndex?.value).toBe(2576.29);
    expect(cache.nepseIndex?.change).toBeCloseTo(-2.58, 2);
  });

  it('returns null when the table is missing or its columns were renamed', () => {
    expect(parseLiveTradingHtml('<html><body>Maintenance</body></html>')).toBeNull();
    expect(parseLiveTradingHtml(LIVE_PAGE.replace('Prev. Close', 'Previous'))).toBeNull();
  });

  it('marks a mirror that has only previous closes, and drops empty quotes', () => {
    const { cache } = parseMarketPayload(
      { data: { NABIL: { prev_close: 520, date: '2026-12-28' }, BROKEN: { price: 0, prev_close: 0 } } },
      'mirror'
    )!;
    expect(cache.closeOnly).toBe(true);
    expect(cache.data.NABIL).toMatchObject({ price: 520, prev_close: 520, closeOnly: true });
    expect(cache.data.BROKEN).toBeUndefined();
  });

  it('never replaces live prices with previous closes from the same day', () => {
    const cache = (over: Partial<MarketDataCache>): MarketDataCache => ({
      data: {},
      source: 'x',
      fetchedAt: '',
      ...over,
    });
    const live = cache({ closeOnly: false, asOf: '2026-12-28' });
    expect(shouldReplaceMarketCache(live, cache({ closeOnly: true, asOf: '2026-12-28' }))).toBe(false);
    expect(shouldReplaceMarketCache(live, cache({ closeOnly: true, asOf: '2026-12-29' }))).toBe(true);
    expect(shouldReplaceMarketCache(null, cache({ closeOnly: true }))).toBe(true);
    // Caches written by v4.2 and older have no flag and held closes labelled as prices
    expect(shouldReplaceMarketCache(cache({}), cache({ closeOnly: true }))).toBe(true);
  });
});

describe('Corporate action feed', () => {
  const dividend = (over: Record<string, unknown>) => ({
    symbol: link('HIGHLAND'),
    companyname: link('Highland Distillery Limited'),
    bonus_share: '25.00',
    cash_dividend: '1.3158',
    total_dividend: '26.3158',
    announcement_date: '2026-12-01',
    bookclose_date: '',
    year: '2082/2083',
    ...over,
  });

  it('reads dividends and skips empty, long-closed and stale ones', () => {
    const actions = parseDividendRows(
      [
        dividend({}),
        dividend({ symbol: link('GBIMEBD86'), bookclose_date: '2027-01-15' }),
        dividend({ symbol: link('ZERO'), bonus_share: '0.00', cash_dividend: '0.00' }),
        dividend({ symbol: link('OLD'), bookclose_date: '2026-01-05 [Closed]' }),
        dividend({ symbol: link('STALE'), announcement_date: '2025-01-21' }),
      ],
      '2026-12-28'
    );
    expect(actions.map((a) => a.symbol)).toEqual(['HIGHLAND', 'GBIMEBD86']);
    expect(actions[0]).toMatchObject({ bonusPct: 25, cashPct: 1.3158, bookClosure: undefined });
    expect(actions[1].bookClosure).toBe('2027-01-15');
  });

  it('keeps open and announced right shares and drops finished ones', () => {
    const row = (symbol: string, status: number) => ({
      company: { symbol: link(symbol), companyname: link(symbol) },
      ratio_value: '1:0.5',
      issue_price: '100.00',
      final_date: '2027-01-10',
      status,
    });
    const actions = parseRightShareRows([row('OPEN', 0), row('DONE', 1)], 'existing');
    expect(actions).toHaveLength(1);
    expect(actions[0]).toMatchObject({ symbol: 'OPEN', status: 'Open', issuePrice: 100 });
  });

  it('takes 5% tax on cash and on the bonus at par out of the cash dividend', () => {
    const action = (over: Partial<CorporateAction>): CorporateAction => ({
      id: 'd',
      symbol: 'NABIL',
      type: 'Dividend',
      bonusPct: 20,
      cashPct: 10,
      bookClosure: '2026-12-31',
      source: 'ShareSansar',
      ...over,
    });
    const now = new Date('2026-12-26T00:00:00Z');
    const p = projectCorporateAction(action({}), 100, 600, now);
    expect(p.expectedBonusUnits).toBe(20);
    expect(p.expectedGrossCash).toBe(1000);
    expect(p.expectedNetCash).toBe(850); // 1,000 - 5% of (1,000 cash + 2,000 bonus at par)
    expect(p.postAdjustmentPrice).toBeCloseTo(500, 2);
    expect(p.daysToBookClosure).toBe(5);

    // A 1.3158% cash part exists only to pay the tax on a 25% bonus
    const taxOnly = projectCorporateAction(action({ bonusPct: 25, cashPct: 1.3158 }), 1000, 600, now);
    expect(taxOnly.expectedNetCash).toBeCloseTo(0, 0);
  });
});

describe('Market calendar', () => {
  const status = (iso: string, holidays: string[] = []) => getNepseMarketStatus(new Date(iso), holidays);

  it('trades Monday to Friday, 11:00 to 15:00 Kathmandu time', () => {
    expect(status('2026-12-28T06:00:00Z').session).toBe('CONTINUOUS'); // Mon 11:45
    expect(status('2027-01-01T06:00:00Z').session).toBe('CONTINUOUS'); // Fri 11:45
    expect(status('2026-12-26T06:00:00Z').session).toBe('CLOSED_WEEKEND'); // Sat
    expect(status('2026-12-27T06:00:00Z').session).toBe('CLOSED_WEEKEND'); // Sun
    expect(status('2026-12-28T05:05:00Z').session).toBe('PRE_OPEN'); // 10:50
    expect(status('2026-12-28T09:15:00Z').isOpen).toBe(false); // 15:00
    expect(status('2026-12-28T06:00:00Z', ['2026-12-28']).session).toBe('CLOSED_HOLIDAY');
    expect(status('2027-01-01T10:00:00Z').countdownLabel).toBe('Opens Mon 11:00 NST');
  });

  it('refreshes prices saved before the last close, then leaves them alone', () => {
    const evening = new Date('2026-12-28T12:00:00Z'); // Mon 17:45
    expect(isMarketCacheStale('2026-12-28T09:00:00Z', evening)).toBe(true); // 14:45, mid-session
    expect(isMarketCacheStale('2026-12-28T09:30:00Z', evening)).toBe(false); // 15:15, after close
    expect(isMarketCacheStale('', evening)).toBe(true);
  });
});
