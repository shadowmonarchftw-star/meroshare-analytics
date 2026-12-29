import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HistoryEntry } from '../src/shared/types';

const USER = '1301010000000001';
const SALE: HistoryEntry = {
  id: 'sale',
  symbol: 'NABIL',
  date: '2026-06-17',
  credit: 0,
  debit: 10,
  balance: 0,
  description: 'ON-DR TD:100002',
  kind: 'SELL',
};

type Handler = (request: unknown, sender: unknown, reply: (response: unknown) => void) => boolean;
let onMessage: Handler;
let onAlarm: (alarm: { name: string }) => void;

/** ShareSansar with a session token and one scrip. Records every request it gets. */
const requests: string[] = [];
const shareSansar = async (url: string, init?: RequestInit) => {
  const date = (init?.body as URLSearchParams | undefined)?.get('date');
  requests.push(date ? `prices of ${date}` : url);
  return new Response(
    date
      ? `<h5>As of : <span>${date}</span></h5><table><tr><th>Symbol</th><th>Close</th></tr><tr><td>NABIL</td><td>531.50</td></tr></table>`
      : '<input name="_token" value="t">'
  );
};

beforeEach(async () => {
  vi.resetModules();
  requests.length = 0;
  const store: Record<string, unknown> = {};
  const ignored = { addListener: () => {} };
  vi.stubGlobal('fetch', shareSansar);
  vi.stubGlobal('chrome', {
    runtime: {
      id: 'test',
      onInstalled: ignored,
      onStartup: ignored,
      onMessage: { addListener: (fn: Handler) => (onMessage = fn) },
    },
    alarms: { onAlarm: { addListener: (fn: typeof onAlarm) => (onAlarm = fn) } },
    storage: {
      local: {
        get: async (keys: string[] | null) =>
          Object.fromEntries(Object.entries(store).filter(([k]) => !keys || keys.includes(k))),
        set: async (items: Record<string, unknown>) => void Object.assign(store, items),
        remove: async () => undefined,
      },
    },
  });
  await import('../src/background/index');
  const { saveAccountFields, upsertProfile } = await import('../src/storage/repository');
  await upsertProfile({ userKey: USER });
  await saveAccountFields(USER, { history: [SALE] });
});

const askForPrices = () => new Promise((reply) => onMessage({ type: 'PRICE_TRADES' }, {}, reply));

describe('Estimating missing prices', () => {
  it('sends nothing to ShareSansar until the user turns it on', async () => {
    const { saveSettings } = await import('../src/storage/repository');
    // Fresh corporate actions, so the shared alarm has nothing else to download
    await chrome.storage.local.set({ corporateActions: [{}], lastCorporateUpdate: new Date().toISOString() });

    expect(await askForPrices()).toEqual({ ok: true, priced: 0 });
    onAlarm({ name: 'ms_fetch_corporate' });
    await new Promise((resolve) => setTimeout(resolve, 50));
    // A damaged or hand-edited setting is not consent
    await saveSettings({ estimatePrices: 'yes' as unknown as boolean });
    await askForPrices();
    expect(requests).toEqual([]);
  });

  it('fills in the closing price once turned on, asking only for dates', async () => {
    const { loadAccountData, saveSettings } = await import('../src/storage/repository');
    await saveSettings({ estimatePrices: true });

    expect(await askForPrices()).toEqual({ ok: true, priced: 1 });
    expect(requests).toEqual(['https://www.sharesansar.com/today-share-price', 'prices of 2026-06-15']);
    expect((await loadAccountData(USER)).tradePrices).toEqual({ sale: { price: 531.5, estimated: true } });
  });
});
