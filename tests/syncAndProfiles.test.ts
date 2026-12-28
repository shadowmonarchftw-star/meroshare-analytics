import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PurchaseLot } from '../src/shared/types';

const MINE = '1301010000000001';
const MOM = '1301010000000002';

let store: Record<string, unknown>;

/** Minimal chrome.storage/runtime. The background worker is not running in these tests. */
beforeEach(() => {
  vi.resetModules();
  store = {};
  sessionStorage.clear();
  sessionStorage.setItem('Authorization', 'test-token');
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
  it('returns nothing, not a partial portfolio, when a later page fails', async () => {
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      const { page } = JSON.parse(String(init.body));
      return page === 1
        ? json({ meroShareMyPortfolio: portfolioRows(200) })
        : new Response('', { status: 500 });
    });
    const api = await import('../src/sync/meroshareApi');
    expect(await api.fetchPortfolioViaApi(MINE, '13700')).toEqual([]);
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

  it('keeps same-day twin lots, and replaces synced lots when the WACC changes', async () => {
    const api = await import('../src/sync/meroshareApi');
    const syncWith = async (wacc: number) => {
      const buy = { scrip: 'NABIL', userWacc: wacc, quantity: 10, transactionDate: '2026-01-05' };
      vi.stubGlobal('fetch', async () => json({ meroShareMyPurchase: [buy, buy] }));
      return (await api.fetchWaccAndLotsViaApi(MINE)).lots;
    };
    const manual: PurchaseLot = {
      id: 'lot_1',
      symbol: 'NABIL',
      purchaseDate: '2020-01-01',
      units: 5,
      rate: 100,
      source: 'Manual',
    };

    const first = await syncWith(500);
    expect(new Set(first.map((l) => l.id)).size).toBe(2);
    const merged = api.mergeSyncedLots([manual, ...first], await syncWith(510));
    expect(merged.map((l) => l.rate)).toEqual([100, 510, 510]);
  });
});
