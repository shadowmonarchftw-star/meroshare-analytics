import { beforeEach, describe, expect, it, vi } from 'vitest';

const MINE = '1301010000000001';
const MOM = '1301010000000002';

let store: Record<string, unknown>;

/** Minimal chrome.storage/runtime. The background worker is not running in these tests. */
beforeEach(() => {
  vi.resetModules();
  store = {};
  sessionStorage.clear();
  sessionStorage.setItem('Authorization', 'test-token');
  // Node ships its own unusable localStorage, which hides the jsdom one
  vi.stubGlobal('localStorage', { getItem: () => null });
  vi.stubGlobal('chrome', {
    runtime: { id: 'test', sendMessage: async () => ({ ok: false }) },
    storage: {
      local: {
        get: async (keys: string[] | null) =>
          Object.fromEntries(Object.entries(store).filter(([k]) => !keys || keys.includes(k))),
        set: async (items: Record<string, unknown>) => void Object.assign(store, items),
        remove: async () => undefined,
      },
    },
  });
});

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const portfolioRows = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    script: `S${i}`,
    currentBalance: 10,
    lastTransactionPrice: '100',
    previousClosingPrice: '99',
  }));

/** Behaves like Mero Share's Transaction History page: 10 numbered rows a page, "no records" on failure. */
let closeHistoryPage = () => {};
function fakeHistoryPage(rows: string[][], options: { boid?: string; failOn?: string } = {}) {
  closeHistoryPage();
  const opened: string[] = [];
  const show = (symbol: string, page: number) => {
    opened.push(`${symbol}:${page}`);
    const found = rows.filter((row) => row[0] === symbol);
    const first = (page - 1) * 10;
    const shown = options.failOn === `${symbol}:${page}` ? [] : found.slice(first, first + 10);
    document.querySelector('#results')!.innerHTML = shown.length === 0
      ? '<app-no-records-found></app-no-records-found>'
      : `<div class="table-wrapper"><table><tbody>${shown
          .map(([scrip, date, credit, debit, text], i) =>
            `<tr>${[first + i + 1, scrip, date, credit, debit, 0, text].map((v) => `<td>${v}</td>`).join('')}</tr>`)
          .join('')}</tbody></table></div>
        <ul><li class="pagination-first"><a>«</a></li>
        <li class="pagination-next ${first + 10 >= found.length ? 'disabled' : ''}"><a>›</a></li></ul>`;
    const go = (selector: string, target: number) =>
      document.querySelector(selector)?.addEventListener('click', (e) => {
        e.preventDefault();
        show(symbol, target);
      });
    go('.pagination-next a', page + 1);
    go('.pagination-first a', 1);
  };
  const route = () => {
    document.body.innerHTML = location.hash === '#/transaction'
      ? `<app-transaction-history><input id="script"><button type="submit">Search</button><div class="print-bottom-header">
         <p>Holder name : Test</p><p>Address: X</p><p>BOID: ${options.boid ?? MINE}</p></div><div id="results"></div></app-transaction-history>`
      : '';
    document.querySelector('button')?.addEventListener('click', () =>
      show(document.querySelector<HTMLInputElement>('#script')!.value, 1)
    );
  };
  window.addEventListener('hashchange', route);
  closeHistoryPage = () => window.removeEventListener('hashchange', route);
  return { opened };
}

describe('Account profiles', () => {
  it('renames an account without switching to it or losing its saved names', async () => {
    const repo = await import('../src/storage/repository');
    await repo.upsertProfile({ userKey: MOM, label: 'Mom', clientName: 'Test Name', dpName: 'Test DP' });
    await repo.setActiveUserKey(MINE);
    await repo.upsertProfile({ userKey: MOM, label: 'Mother', clientName: undefined });

    const state = await repo.loadGlobalState();
    expect(state.activeUserKey).toBe(MINE);
    expect(state.profiles[MOM]).toMatchObject({
      label: 'Mother',
      clientName: 'Test Name',
      dpName: 'Test DP',
    });
  });
});

describe('Mero Share sync', () => {
  it('fails, rather than return a partial portfolio, when a later page fails', async () => {
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      const { page } = JSON.parse(String(init.body));
      return page === 1
        ? json({ meroShareMyPortfolio: portfolioRows(200) })
        : new Response('', { status: 500 });
    });
    const api = await import('../src/sync/meroshareApi');
    await expect(api.fetchPortfolioViaApi(MINE, '13700')).rejects.toThrow('HTTP 500');
  });

  it.each([[[MINE]], [[MINE, MOM]]])('refuses to guess the account when %j is saved', async (saved) => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 500 }));
    const repo = await import('../src/storage/repository');
    for (const userKey of saved) await repo.upsertProfile({ userKey, label: 'Saved' });
    await repo.setActiveUserKey(MINE);
    const before = JSON.stringify(store);

    const { runSmartSync } = await import('../src/sync/syncEngine');
    await expect(runSmartSync()).rejects.toThrow('which account');
    expect(JSON.stringify(store)).toBe(before);
  });

  it('reads portfolio, purchase dates, history and IPO results from the addresses Mero Share uses', async () => {
    const calls: string[] = [];
    const replies: Record<string, unknown> = {
      'meroShare/ownDetail/': { demat: MINE, clientCode: '13700', name: 'Test' },
      'meroShareView/myPortfolio/': { meroShareMyPortfolio: portfolioRows(1) },
      'myPurchase/waccReport/': { waccReportResponse: [{ scrip: 'S0', averageBuyRate: '1,090.50' }] },
      'meroShare/companyShare/applicableIssue/': { object: [] },
      'meroShare/applicantForm/active/search/': {
        object: [{ applicantFormId: 7, companyName: 'Test Hydro', scrip: 'TEST' }],
      },
      'meroShare/applicantForm/report/detail/7': {
        appliedKitta: 10,
        receivedKitta: 10,
        amount: 1000,
        statusName: 'Alloted',
      },
    };
    vi.stubGlobal('fetch', async (url: string) => {
      const path = url.replace('https://webbackend.cdsc.com.np/api/', '');
      calls.push(path);
      return path in replies ? json(replies[path]) : new Response('Request Rejected', { status: 200 });
    });
    fakeHistoryPage([['S0', '2026-01-05', '10', '-', 'ON-CR TD:1']]);
    // An issue that has since closed must not stay listed as open
    store[`${MINE}_openIssues`] = [{ id: 'old', companyName: 'Closed issue', shareType: 'IPO' }];

    const { runSmartSync } = await import('../src/sync/syncEngine');
    expect(await runSmartSync()).toMatchObject({ method: 'api', holdingsCount: 1, historyCount: 1, problems: [] });
    expect(calls.filter((path) => !(path in replies))).toEqual([]);

    expect(store[`${MINE}_lots`]).toMatchObject([{ purchaseDate: '2026-01-05', units: 10 }]);
    expect(store[`${MINE}_portfolio`]).toMatchObject([{ symbol: 'S0', cost: 1090.5 }]);
    expect(store[`${MINE}_history`]).toMatchObject([{ kind: 'BUY', credit: 10, debit: 0 }]);
    expect(store[`${MINE}_ipoApplications`]).toMatchObject([{ status: 'Allotted', allottedUnits: 10, appliedAmount: 1000 }]);
    expect(store[`${MINE}_openIssues`]).toEqual([]);
  });

  it('says why a part of the sync failed, and keeps what it already had', async () => {
    fakeHistoryPage([], { boid: MOM });
    store[`${MINE}_history`] = [{ id: 'old', symbol: 'S0' }];
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.endsWith('/ownDetail/')) return json({ demat: MINE, clientCode: '13700' });
      if (url.endsWith('/myPortfolio/')) return json({ meroShareMyPortfolio: portfolioRows(9) });
      if (url.endsWith('/waccReport/')) {
        return json({
          waccReportResponse: portfolioRows(9).map((r) => ({ scrip: r.script, averageBuyRate: 100 })),
        });
      }
      if (url.endsWith('/applicableIssue/')) {
        return new Response('<html><title>Request Rejected</title></html>', { status: 200 });
      }
      if (url.endsWith('/active/search/')) {
        return json({ object: [{ applicantFormId: 7, companyName: 'Test Hydro' }] });
      }
      // The IPO's own page
      return new Response(JSON.stringify({ message: `Not permitted for ${MINE}` }), { status: 403 });
    });

    const { runSmartSync } = await import('../src/sync/syncEngine');
    const result = await runSmartSync();
    expect(result.holdingsCount).toBe(9);
    expect(result.problems).toEqual([
      "Open issues: blocked by Mero Share's firewall",
      'Results of 1 of 1 IPOs: HTTP 403, Not permitted for [number]',
      'History: the history page shows another account',
    ]);
    expect(store[`${MINE}_history`]).toHaveLength(1);
    expect(store[`${MINE}_waccData`]).toMatchObject({ S0: 100 });
  });

  it('reads each scrip in full once, then only what is new', async () => {
    const day = (i: number) => `2026-01-${String(28 - i).padStart(2, '0')}`;
    const rows = [
      ...Array.from({ length: 25 }, (_, i) => ['S0', day(i), '10', '-', `ON-CR TD:${i}`]),
      ['S1', day(0), '-', '5', 'ON-DR TD:50'],
    ];
    const symbols = ['S0', 'S1'];
    const { readHistoryPage } = await import('../src/sync/historyPage');

    fakeHistoryPage(rows);
    const first = await readHistoryPage({ boid: MINE, symbols, known: [] });
    expect(first.history).toHaveLength(26);

    const page = fakeHistoryPage([['S0', '2026-02-01', '1,200', '-', 'ON-CR TD:99'], ...rows]);
    const second = await readHistoryPage({ boid: MINE, symbols, known: first.history });
    expect(second.history).toHaveLength(27);
    expect(second.history[0]).toMatchObject({ date: '2026-02-01', credit: 1200, kind: 'BUY' });
    expect(page.opened).toEqual(['S0:1', 'S0:2', 'S0:1', 'S1:1']);
  });

  it('never saves half a scrip, forgets a known one, or reads another account', async () => {
    const rows = Array.from({ length: 12 }, (_, i) => ['S1', '2026-01-05', '10', '-', `ON-CR TD:${i}`]);
    rows.push(['S0', '2026-01-05', '10', '-', 'ON-CR TD:90']);
    const { readHistoryPage } = await import('../src/sync/historyPage');

    fakeHistoryPage(rows, { failOn: 'S1:2' });
    const partial = await readHistoryPage({ boid: MINE, symbols: ['S0', 'S1'], known: [] });
    expect(partial.history.map((h) => h.symbol)).toEqual(['S0']);
    expect(partial.error).toContain('stopped at S1');

    fakeHistoryPage(rows, { failOn: 'S0:1' });
    const kept = await readHistoryPage({ boid: MINE, symbols: ['S0'], known: partial.history });
    expect(kept).toMatchObject({ history: partial.history, error: expect.stringContaining('stopped at S0') });

    fakeHistoryPage(rows, { boid: MOM });
    const other = await readHistoryPage({ boid: MINE, symbols: ['S0'], known: [] });
    expect(other).toMatchObject({ history: [], error: 'the history page shows another account' });
  });
});
