import { describe, expect, it } from 'vitest';
import { parseShareSansarHtml } from '../src/data/corporateScraper';
import { parseMarketPayload } from '../src/data/marketData';
import { projectCorporateAction } from '../src/finance/corporateMath';
import { getNepseMarketStatus } from '../src/shared/marketHours';

describe('Corporate scraper, corporate payout math, market parser & market hours', () => {
  it('parses 7+ char symbols and ignores 0.00 / dash dividends in ShareSansar HTML', () => {
    const html = `
      <table>
        <tr><td>1</td><td>ACLBSLP</td><td>Aarambha Chautari</td><td>15.00</td><td>5.00</td><td>20.00</td><td>2026-12-31</td><td>82/83</td></tr>
        <tr><td>2</td><td>NICLBSL</td><td>NIC Asia Laghubitta</td><td>0.00</td><td>-</td><td>0.00</td><td>-</td><td>82/83</td></tr>
        <tr><td>3</td><td>GBIMEBD86</td><td>Global IME Debenture</td><td>0</td><td>8.5</td><td>8.5</td><td>2027-01-15</td><td>82/83</td></tr>
      </table>
    `;
    const actions = parseShareSansarHtml(html, 'dividend');
    expect(actions).toHaveLength(2);
    expect(actions[0].symbol).toBe('ACLBSLP');
    expect(actions[0].bonusPct).toBe(15);
    expect(actions[0].cashPct).toBe(5);
    expect(actions[1].symbol).toBe('GBIMEBD86');
    expect(actions[1].cashPct).toBe(8.5);
  });

  it('projects expected bonus units, net cash dividend after 5% tax, and post-adjustment price', () => {
    const proj = projectCorporateAction(
      {
        id: 'div_1',
        symbol: 'NABIL',
        type: 'Dividend',
        bonusPct: 20,
        cashPct: 10,
        bookClosure: '2026-12-31',
        source: 'ShareSansar',
      },
      100,
      600,
      new Date('2026-12-26T00:00:00Z')
    );

    expect(proj.expectedBonusUnits).toBe(20);
    expect(proj.expectedGrossCash).toBe(1000);
    expect(proj.expectedNetCash).toBe(950); // after 5% dividend tax
    expect(proj.postAdjustmentPrice).toBeCloseTo(500, 2); // 600 / 1.2
    expect(proj.daysToBookClosure).toBe(5);
  });

  it('handles zero/object market quotes safely without NaN', () => {
    const parsed = parseMarketPayload(
      {
        data: {
          NABIL: { price: 540, prev_close: 520, sector: 'Commercial Banks' },
          BROKEN: { price: 0, prev_close: 0 },
          NTC: 900,
        },
        nepseIndex: { value: 2650.5, change: 15.2, changePct: 0.58 },
      },
      'test-mirror'
    );

    expect(parsed).not.toBeNull();
    expect(parsed!.cache.data.NABIL.price).toBe(540);
    expect(parsed!.cache.data.BROKEN).toBeUndefined();
    expect(parsed!.cache.data.NTC.price).toBe(900);
    expect(parsed!.cache.nepseIndex?.value).toBe(2650.5);
  });

  it('detects NEPSE open vs weekend/holiday in Asia/Kathmandu', () => {
    // 2026-12-27 is Sunday; 06:00 UTC = 11:45 NST (NEPSE Continuous Open)
    const open = getNepseMarketStatus(new Date('2026-12-27T06:00:00Z'));
    expect(open.isOpen).toBe(true);
    expect(open.session).toBe('CONTINUOUS');

    // Holiday override on that same Sunday
    const holiday = getNepseMarketStatus(new Date('2026-12-27T06:00:00Z'), ['2026-12-27']);
    expect(holiday.isOpen).toBe(false);
    expect(holiday.session).toBe('CLOSED_HOLIDAY');

    // 2026-12-26 is Saturday (Weekend in Nepal)
    const sat = getNepseMarketStatus(new Date('2026-12-26T06:00:00Z'));
    expect(sat.isOpen).toBe(false);
    expect(sat.session).toBe('CLOSED_WEEKEND');
  });
});
