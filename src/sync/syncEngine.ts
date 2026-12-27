import { sendRuntimeMessage } from '../shared/browser';
import type { Holding, IpoApplication, OpenIssue, PurchaseLot, SyncProgress } from '../shared/types';
import {
  loadAccountData,
  loadGlobalState,
  migrateLegacyPageLocalStorage,
  saveAccountFields,
  upsertProfile,
} from '../storage/repository';
import {
  fetchAsbaDataViaApi,
  fetchOwnDetail,
  fetchPortfolioViaApi,
  fetchWaccAndLotsViaApi,
  getMeroShareAuthToken,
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

/**
 * Orchestrates an API-first MeroShare sync (portfolio + WACC/lots + ASBA/IPO + live LTP)
 * with automatic fallback to DOM scraping if CDSC WAF rejects API calls.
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

  report({ step: 'auth', message: 'Identifying Mero Share account...', percent: 10 });
  const global = await loadGlobalState();

  const ownDetail = await fetchOwnDetail();
  const userKey = ownDetail?.boid || detectBoidFromDomOrSession() || global.activeUserKey || 'default';

  await upsertProfile({
    userKey,
    clientName: ownDetail?.clientName,
    dpName: ownDetail?.dpName,
    lastSyncedAt: new Date().toISOString(),
  });
  await migrateLegacyPageLocalStorage(userKey);

  // Trigger non-blocking market refresh in background
  sendRuntimeMessage({ type: 'REFRESH_MARKET_DATA', force: true }).catch(() => {});

  if (signal?.aborted) throw new Error('Sync cancelled.');

  let portfolio: Holding[] = [];
  let waccMap: Record<string, number> = {};
  let lots: PurchaseLot[] = [];
  let ipoApplications: IpoApplication[] = [];
  let openIssues: OpenIssue[] = [];
  let method: 'api' | 'dom' = 'api';

  try {
    report({ step: 'portfolio', message: 'Fetching portfolio via Mero Share API...', percent: 28, method: 'api' });
    portfolio = await fetchPortfolioViaApi(userKey, global.scripDirectory);
    if (portfolio.length === 0) {
      throw new Error('Empty API portfolio response');
    }

    if (signal?.aborted) throw new Error('Sync cancelled.');

    report({ step: 'wacc', message: 'Fetching WACC & purchase source lots...', percent: 55, method: 'api' });
    const waccRes = await fetchWaccAndLotsViaApi(userKey);
    waccMap = waccRes.waccMap;
    lots = waccRes.lots;
  } catch (apiErr) {
    if (signal?.aborted) throw new Error('Sync cancelled.');
    method = 'dom';
    report({
      step: 'portfolio',
      message: 'API blocked by WAF — switching to DOM fallback...',
      percent: 35,
      method: 'dom',
    });
    const domRes = await syncViaDomFallback(
      global.scripDirectory,
      (msg) => report({ step: 'wacc', message: msg, percent: 60, method: 'dom' }),
      signal
    );
    portfolio = domRes.portfolio;
    waccMap = domRes.waccMap;
  }

  if (signal?.aborted) throw new Error('Sync cancelled.');

  // Best-effort ASBA / IPO sync (never fails main portfolio sync)
  report({ step: 'asba', message: 'Syncing IPO / ASBA applications & open issues...', percent: 78, method });
  try {
    const asba = await fetchAsbaDataViaApi();
    ipoApplications = asba.applications;
    openIssues = asba.openIssues;
  } catch {
    // Non-fatal
  }

  report({ step: 'saving', message: 'Computing metrics & saving locally...', percent: 90, method });

  const existingAccount = await loadAccountData(userKey);
  const mergedWacc = { ...existingAccount.waccData, ...waccMap };

  const processedPortfolio: Holding[] = portfolio.map((h) => {
    const cost = mergedWacc[h.symbol] || 0;
    const investment = h.units * cost;
    return {
      ...h,
      cost,
      investment,
      gainLoss: h.value - investment,
    };
  });

  // Merge newly discovered lots without clobbering manual user lots
  const existingLotMap = new Map(existingAccount.lots.map((l) => [l.id, l]));
  for (const lot of lots) {
    existingLotMap.set(lot.id, lot);
  }

  const nextVedic = ownDetail?.dob
    ? { ...existingAccount.vedicProfile, dob: existingAccount.vedicProfile.dob || ownDetail.dob }
    : existingAccount.vedicProfile;

  await saveAccountFields(userKey, {
    portfolio: processedPortfolio,
    waccData: mergedWacc,
    lots: Array.from(existingLotMap.values()),
    ipoApplications:
      ipoApplications.length > 0 ? ipoApplications : existingAccount.ipoApplications,
    openIssues: openIssues.length > 0 ? openIssues : existingAccount.openIssues,
    vedicProfile: nextVedic,
    lastUpdated: new Date().toISOString(),
  });

  // Notify background worker to record today's snapshot & refresh toolbar badge
  sendRuntimeMessage({
    type: 'SET_ACTIVE_USER',
    userKey,
    clientName: ownDetail?.clientName,
    dpName: ownDetail?.dpName,
  }).catch(() => {});
  sendRuntimeMessage({ type: 'RECORD_SNAPSHOT_NOW' }).catch(() => {});

  const missingWaccCount = processedPortfolio.filter((h) => h.cost <= 0).length;
  report({ step: 'done', message: 'Sync complete!', percent: 100, method });

  return {
    userKey,
    method,
    holdingsCount: processedPortfolio.length,
    missingWaccCount,
    ipoCount: ipoApplications.length,
    openIssuesCount: openIssues.length,
  };
}
