import { sendRuntimeMessage } from '../shared/browser';
import type { Holding, IpoApplication, OpenIssue, PurchaseLot, SyncProgress } from '../shared/types';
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
  fetchOwnDetail,
  fetchPortfolioViaApi,
  fetchWaccAndLotsViaApi,
  getMeroShareAuthToken,
  mergeSyncedLots,
} from './meroshareApi';
import { detectBoidFromDomOrSession, syncViaDomFallback } from './domScraper';

export interface SyncResult {
  userKey: string;
  method: 'api' | 'dom';
  holdingsCount: number;
  missingWaccCount: number;
  ipoCount: number;
  openIssuesCount: number;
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
    if (!detectedBoid && realProfiles.length > 1) {
      // Guessing here could overwrite one family member's portfolio with another's
      throw new Error('Could not tell which account is logged in, so nothing was saved. Try again.');
    }
    const userKey = detectedBoid || global.activeUserKey || 'default';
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
    let lots: PurchaseLot[] = [];
    let ipoApplications: IpoApplication[] = [];
    let openIssues: OpenIssue[] = [];
    let method: 'api' | 'dom' = 'api';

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

      if (signal?.aborted) throw new Error('Sync cancelled.');

      report({
        step: 'wacc',
        message: 'Fetching WACC & purchase lots...',
        percent: 58,
        method: 'api',
      });
      const waccRes = await fetchWaccAndLotsViaApi(userKey, clientCode);
      waccMap = waccRes.waccMap;
      lots = waccRes.lots;

      // If API got portfolio cleanly but returned empty WACC, silently read WACC behind the locked overlay
      if (Object.keys(waccMap).length === 0) {
        report({
          step: 'wacc',
          message: 'Reading WACC in background (hidden)...',
          percent: 65,
          method: 'dom',
        });
        const domRes = await syncViaDomFallback(
          global.scripDirectory,
          (msg) => report({ step: 'wacc', message: msg, percent: 70, method: 'dom' }),
          signal
        );
        waccMap = domRes.waccMap;
      }
    } catch {
      if (signal?.aborted) throw new Error('Sync cancelled.');
      method = 'dom';
      report({
        step: 'portfolio',
        message: 'Syncing portfolio in background (hidden)...',
        percent: 40,
        method: 'dom',
      });
      const domRes = await syncViaDomFallback(
        global.scripDirectory,
        (msg) => report({ step: 'wacc', message: msg, percent: 65, method: 'dom' }),
        signal
      );
      portfolio = domRes.portfolio;
      waccMap = domRes.waccMap;
    }

    if (signal?.aborted) throw new Error('Sync cancelled.');

    report({ step: 'asba', message: 'Syncing IPO / ASBA records...', percent: 82, method });
    try {
      const asba = await fetchAsbaDataViaApi();
      ipoApplications = asba.applications;
      openIssues = asba.openIssues;
    } catch {
      // Non-fatal
    }

    report({ step: 'saving', message: 'Saving locally...', percent: 94, method });

    const existingAccount = await loadAccountData(userKey);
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
      lots: mergeSyncedLots(existingAccount.lots, lots),
      ipoApplications:
        ipoApplications.length > 0 ? ipoApplications : existingAccount.ipoApplications,
      openIssues: openIssues.length > 0 ? openIssues : existingAccount.openIssues,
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

    const missingWaccCount = processedPortfolio.filter((h) => h.cost <= 0).length;
    report({ step: 'done', message: 'Sync complete', percent: 100, method });

    return {
      userKey,
      method,
      holdingsCount: processedPortfolio.length,
      missingWaccCount,
      ipoCount: ipoApplications.length,
      openIssuesCount: openIssues.length,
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
