import { sendRuntimeMessage } from '../shared/browser';
import { withPurchaseDates } from '../finance/tradeHistory';
import type { Holding, SyncProgress } from '../shared/types';
import {
  loadAccountData,
  loadGlobalState,
  migrateLegacyPageLocalStorage,
  saveAccountFields,
  setActiveUserKey,
  upsertProfile,
} from '../storage/repository';
import {
  fetchAsbaDataViaApi,
  reasonOf,
  fetchOwnDetail,
  fetchPortfolioViaApi,
  fetchWaccViaApi,
  getMeroShareAuthToken,
} from './meroshareApi';
import { readHistoryPage } from './historyPage';
import { detectBoidFromDomOrSession, syncViaDomFallback } from './domScraper';

export interface SyncResult {
  userKey: string;
  method: 'api' | 'dom';
  holdingsCount: number;
  missingWaccCount: number;
  ipoCount: number;
  historyCount: number;
  problems: string[]; // one line per part that could not be read, with the reason
}

// Global lock flag so content/index.tsx NEVER unmounts the Shadow DOM overlay while DOM fallback runs behind it
let _syncOverlayLocked = false;
export function isSyncOverlayLocked(): boolean {
  return _syncOverlayLocked;
}

/**
 * Orchestrates a silent API-first MeroShare sync (portfolio + WACC/lots + ASBA/IPO + live LTP).
 * If CDSC WAF forces a DOM fallback, keeps the dashboard overlay locked on top so underlying pages NEVER flash into view.
 */
export async function runSmartSync(options?: {
  onProgress?: (p: SyncProgress) => void;
  signal?: AbortSignal;
}): Promise<SyncResult> {
  const { onProgress, signal } = options ?? {};
  const report = (p: SyncProgress) => onProgress?.(p);

  const token = getMeroShareAuthToken();
  if (!token) {
    throw new Error('Please log in to Mero Share before syncing.');
  }

  _syncOverlayLocked = true;
  try {
    report({ step: 'auth', message: 'Reading Mero Share session...', percent: 12 });
    const global = await loadGlobalState();

    const ownDetail = await fetchOwnDetail();
    const detectedBoid = ownDetail?.boid || detectBoidFromDomOrSession();
    const realProfiles = Object.keys(global.profiles).filter((k) => k !== 'default');
    if (!detectedBoid && realProfiles.length > 0) {
      // Even with one saved profile, someone else may be logged in; guessing could overwrite it
      throw new Error('Could not tell which account is logged in, so nothing was saved. Try again.');
    }
    const userKey = detectedBoid || 'default';
    const clientCode = ownDetail?.clientCode;

    await upsertProfile({
      userKey,
      clientName: ownDetail?.clientName,
      dpName: ownDetail?.dpName,
      lastSyncedAt: new Date().toISOString(),
    });
    await setActiveUserKey(userKey);
    await migrateLegacyPageLocalStorage(userKey);

    sendRuntimeMessage({ type: 'REFRESH_MARKET_DATA', force: true }).catch(() => {});

    if (signal?.aborted) throw new Error('Sync cancelled.');

    let portfolio: Holding[] = [];
    let waccMap: Record<string, number> = {};
    let method: 'api' | 'dom' = 'api';
    const problems: string[] = [];
    if (!ownDetail) problems.push('Account details: not readable, so the client code is a guess');

    try {
      report({
        step: 'portfolio',
        message: 'Fetching portfolio silently via API...',
        percent: 32,
        method: 'api',
      });
      portfolio = await fetchPortfolioViaApi(userKey, clientCode, global.scripDirectory);
      if (portfolio.length === 0) {
        throw new Error('Empty API portfolio response');
      }
    } catch (err) {
      if (signal?.aborted) throw new Error('Sync cancelled.');
      problems.push(`Portfolio, read from the page instead: ${reasonOf(err)}`);
      method = 'dom';
      report({
        step: 'portfolio',
        message: 'Syncing portfolio in background (hidden)...',
        percent: 40,
        method: 'dom',
      });
      const domRes = await syncViaDomFallback(
        global.scripDirectory,
        (msg) => report({ step: 'wacc', message: msg, percent: 50, method: 'dom' }),
        signal
      );
      portfolio = domRes.portfolio;
      waccMap = domRes.waccMap;
    }

    if (signal?.aborted) throw new Error('Sync cancelled.');

    report({ step: 'wacc', message: 'Fetching WACC...', percent: 58, method });
    try {
      waccMap = { ...waccMap, ...(await fetchWaccViaApi(userKey)) };
    } catch (err) {
      problems.push(`WACC: ${reasonOf(err)}`);
      // The page reading below still gives the WACC, without purchase dates
    }

    if (Object.keys(waccMap).length === 0 && method === 'api') {
      report({
        step: 'wacc',
        message: 'Reading WACC in background (hidden)...',
        percent: 65,
        method: 'dom',
      });
      try {
        waccMap = (
          await syncViaDomFallback(
            global.scripDirectory,
            (msg) => report({ step: 'wacc', message: msg, percent: 66, method: 'dom' }),
            signal
          )
        ).waccMap;
      } catch {
        // The portfolio itself was read, so save it with the WACC from the last sync
      }
    }

    if (signal?.aborted) throw new Error('Sync cancelled.');

    const existingAccount = await loadAccountData(userKey);
    report({ step: 'asba', message: 'Syncing IPO results...', percent: 68, method });
    const asba = await fetchAsbaDataViaApi(existingAccount.ipoApplications);
    problems.push(...asba.problems);

    if (signal?.aborted) throw new Error('Sync cancelled.');

    // Scrips sold before the first sync are only found if they came from an IPO
    const held = portfolio.map((h) => h.symbol);
    const allotted = (asba.applications ?? existingAccount.ipoApplications).flatMap((a) =>
      a.status === 'Allotted' && a.symbol ? [a.symbol] : []
    );
    const symbols = [
      ...new Set([...held, ...existingAccount.history.map((h) => h.symbol), ...allotted]),
    ];
    const { history, empty, error } = await readHistoryPage({
      boid: userKey,
      symbols,
      known: existingAccount.history,
      onProgress: (symbol, done) =>
        report({
          step: 'lots',
          message: `Reading history of ${symbol} (${done + 1} of ${symbols.length})...`,
          percent: 72 + Math.round((20 * done) / symbols.length),
          method,
        }),
      signal,
    });
    if (error) problems.push(`History: ${error}`);
    const missing = empty.filter((symbol) => held.includes(symbol));
    if (!error && missing.length > 0) problems.push(`History: nothing shown for ${missing.join(', ')}`);

    if (signal?.aborted) throw new Error('Sync cancelled.');

    report({ step: 'saving', message: 'Saving locally...', percent: 94, method });

    const mergedWacc = { ...existingAccount.waccData, ...waccMap };

    const processedPortfolio: Holding[] = portfolio.map((h) => {
      const cost = mergedWacc[h.symbol] || 0;
      const investment = h.units * cost;
      return {
        ...h,
        cost,
        investment,
        gainLoss: cost > 0 ? h.value - investment : 0,
      };
    });

    const nextVedic = ownDetail?.dob
      ? { ...existingAccount.vedicProfile, dob: existingAccount.vedicProfile.dob || ownDetail.dob }
      : existingAccount.vedicProfile;

    await saveAccountFields(userKey, {
      portfolio: processedPortfolio,
      waccData: mergedWacc,
      ...(history.length > 0
        ? { history, lots: withPurchaseDates(existingAccount.lots, history) }
        : {}),
      ipoApplications: asba.applications ?? existingAccount.ipoApplications,
      openIssues: asba.openIssues ?? existingAccount.openIssues,
      vedicProfile: nextVedic,
      lastUpdated: new Date().toISOString(),
    });

    sendRuntimeMessage({
      type: 'SET_ACTIVE_USER',
      userKey,
      clientName: ownDetail?.clientName,
      dpName: ownDetail?.dpName,
    }).catch(() => {});
    sendRuntimeMessage({ type: 'RECORD_SNAPSHOT_NOW' }).catch(() => {});
    sendRuntimeMessage({ type: 'PRICE_TRADES' }).catch(() => {});

    const missingWaccCount = processedPortfolio.filter((h) => h.cost <= 0).length;
    report({ step: 'done', message: 'Sync complete', percent: 100, method });

    return {
      userKey,
      method,
      holdingsCount: processedPortfolio.length,
      missingWaccCount,
      ipoCount: asba.applications?.length ?? 0,
      historyCount: history.length,
      problems,
    };
  } finally {
    // Ensure hash is back on #/dashboard before releasing the overlay lock
    if (!window.location.hash.includes('/dashboard')) {
      window.location.hash = '#/dashboard';
      await new Promise((r) => setTimeout(r, 150));
    }
    _syncOverlayLocked = false;
  }
}
