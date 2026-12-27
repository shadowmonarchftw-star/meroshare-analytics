import { ext, getAppVersion, storageSet } from '../shared/browser';
import { ALLOWED_MEROSHARE_API_PREFIX } from '../shared/constants';
import { getKathmanduDateParts, getRecommendedLtpTtlMs } from '../shared/marketHours';
import { extractQuoteNumbers, lookupMarketQuote } from '../finance/analytics';
import { fetchResilientMarketData } from '../data/marketData';
import { fetchAllCorporateActions } from '../data/corporateScraper';
import {
  ensureInstallDefaults,
  loadAllAccounts,
  loadGlobalState,
  saveAccountFields,
  setActiveUserKey,
  upsertProfile,
} from '../storage/repository';
import type { CorporateAction, MarketQuote, PriceAlert } from '../shared/types';

const ALARM_LTP = 'ms_refresh_ltp';
const ALARM_SNAPSHOT = 'ms_daily_snapshot';
const ALARM_CORPORATE = 'ms_fetch_corporate';

const CORPORATE_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

async function ensureAlarmsRegistered(): Promise<void> {
  if (!ext?.alarms) return;
  const existing = await new Promise<chrome.alarms.Alarm[]>((resolve) => {
    const p: unknown = ext.alarms.getAll((list) => resolve(list || []));
    if (p && typeof (p as Promise<chrome.alarms.Alarm[]>).then === 'function') {
      (p as Promise<chrome.alarms.Alarm[]>).then(resolve, () => resolve([]));
    }
  });
  const names = new Set(existing.map((a) => a.name));

  // Poll alarm fires every 2 min, but handler enforces market-hours-aware TTL so off-hours do zero network work
  if (!names.has(ALARM_LTP)) {
    ext.alarms.create(ALARM_LTP, { periodInMinutes: 2 });
  }
  if (!names.has(ALARM_SNAPSHOT)) {
    ext.alarms.create(ALARM_SNAPSHOT, { periodInMinutes: 60 });
  }
  if (!names.has(ALARM_CORPORATE)) {
    ext.alarms.create(ALARM_CORPORATE, { periodInMinutes: 360 });
  }
}

async function updateToolbarBadge(): Promise<void> {
  if (!ext?.action?.setBadgeText) return;
  const [global, accounts] = await Promise.all([loadGlobalState(), loadAllAccounts()]);
  if (!global.settings.enableBadgeTicker) {
    ext.action.setBadgeText({ text: '' });
    return;
  }

  const active =
    accounts.find((a) => a.profile.userKey === global.activeUserKey) ?? accounts[0];
  if (!active || active.portfolio.length === 0) {
    ext.action.setBadgeText({ text: '' });
    return;
  }

  const marketMap = global.marketCache?.data ?? {};
  let prevTotal = 0;
  let dayPL = 0;

  for (const h of active.portfolio) {
    const q = lookupMarketQuote(marketMap, h.symbol);
    const { price, prevClose } = extractQuoteNumbers(q);
    const liveLtp = price > 0 ? price : h.ltp;
    const livePrev = prevClose > 0 ? prevClose : h.prevClose || liveLtp;
    if (liveLtp > 0 && livePrev > 0) {
      prevTotal += livePrev * h.units;
      dayPL += (liveLtp - livePrev) * h.units;
    }
  }

  if (prevTotal <= 0) {
    ext.action.setBadgeText({ text: '' });
    return;
  }

  const pct = (dayPL / prevTotal) * 100;
  const sign = pct > 0 ? '+' : '';
  const text = Math.abs(pct) >= 10 ? `${sign}${pct.toFixed(0)}%` : `${sign}${pct.toFixed(1)}%`;

  ext.action.setBadgeText({ text: text.slice(0, 5) });
  ext.action.setBadgeBackgroundColor({
    color: pct > 0.05 ? '#10b981' : pct < -0.05 ? '#ef4444' : '#64748b',
  });
}

async function evaluateAllAccountAlerts(marketMap: Record<string, MarketQuote>): Promise<void> {
  const [global, accounts] = await Promise.all([loadGlobalState(), loadAllAccounts()]);
  const { notifyPriceAlerts, notifyCircuitAlerts } = global.settings;
  if (!notifyPriceAlerts && !notifyCircuitAlerts) return;

  for (const acc of accounts) {
    let alertsChanged = false;
    const updatedAlerts: PriceAlert[] = acc.priceAlerts.map((alert) => {
      if (alert.triggered || alert.muted) return alert;
      const quote = lookupMarketQuote(marketMap, alert.symbol);
      const { price, prevClose } = extractQuoteNumbers(quote);
      if (price <= 0) return alert;

      const pctChange = prevClose > 0 ? ((price - prevClose) / prevClose) * 100 : 0;
      let hit = false;
      let reason = '';

      if (alert.condition === 'above' && price >= alert.target && notifyPriceAlerts) {
        hit = true;
        reason = `crossed above target Rs. ${alert.target} (LTP: Rs. ${price})`;
      } else if (alert.condition === 'below' && price <= alert.target && notifyPriceAlerts) {
        hit = true;
        reason = `dropped to target Rs. ${alert.target} (LTP: Rs. ${price})`;
      } else if (alert.condition === 'pct_up' && pctChange >= alert.target && notifyPriceAlerts) {
        hit = true;
        reason = `jumped +${pctChange.toFixed(2)}% today (LTP: Rs. ${price})`;
      } else if (alert.condition === 'pct_down' && pctChange <= -Math.abs(alert.target) && notifyPriceAlerts) {
        hit = true;
        reason = `fell ${pctChange.toFixed(2)}% today (LTP: Rs. ${price})`;
      } else if (alert.condition === 'circuit' && Math.abs(pctChange) >= 9.85 && notifyCircuitAlerts) {
        hit = true;
        reason = `hit ${pctChange > 0 ? '+10% Positive' : '-10% Negative'} Circuit (LTP: Rs. ${price})`;
      }

      if (hit) {
        alertsChanged = true;
        ext.notifications?.create(`ms_alert_${acc.profile.userKey}_${alert.id}_${Date.now()}`, {
          type: 'basic',
          iconUrl: ext.runtime.getURL('assets/icon-128.png'),
          title: `Price Alert (${acc.profile.label}): ${alert.symbol}`,
          message: `${alert.symbol} ${reason}`,
          priority: 2,
        });
        return { ...alert, triggered: true, triggeredAt: new Date().toISOString() };
      }
      return alert;
    });

    if (alertsChanged) {
      await saveAccountFields(acc.profile.userKey, { priceAlerts: updatedAlerts });
    }
  }
}

async function refreshMarketData(force = false): Promise<{ updated: boolean; source?: string }> {
  const global = await loadGlobalState();
  const ttlMs = getRecommendedLtpTtlMs(new Date(), global.settings.customHolidays);

  if (!force && global.marketCache?.fetchedAt) {
    const age = Date.now() - new Date(global.marketCache.fetchedAt).getTime();
    if (age < ttlMs) {
      return { updated: false, source: global.marketCache.source };
    }
  }

  const res = await fetchResilientMarketData();
  if (!res) return { updated: false };

  const mergedDirectory = { ...global.scripDirectory, ...res.directoryUpdates };
  await storageSet({
    marketCache: res.cache,
    scripDirectory: mergedDirectory,
    lastDirectoryUpdate: new Date().toISOString(),
  });

  await evaluateAllAccountAlerts(res.cache.data);
  await updateToolbarBadge();
  return { updated: true, source: res.cache.source };
}

async function takeAllAccountSnapshots(): Promise<void> {
  const [global, accounts] = await Promise.all([loadGlobalState(), loadAllAccounts()]);
  const marketMap = global.marketCache?.data ?? {};
  const nepseIndex = global.marketCache?.nepseIndex?.value;
  const today = getKathmanduDateParts().dateStr;

  for (const acc of accounts) {
    if (!acc.portfolio || acc.portfolio.length === 0) continue;

    let totalValue = 0;
    let totalInvestment = 0;
    for (const h of acc.portfolio) {
      const q = lookupMarketQuote(marketMap, h.symbol);
      const { price } = extractQuoteNumbers(q);
      const liveLtp = price > 0 ? price : h.ltp;
      totalValue += liveLtp > 0 ? liveLtp * h.units : h.value;
      totalInvestment += h.investment || h.cost * h.units;
    }

    if (totalValue <= 0) continue;

    const history = [...acc.netWorthHistory];
    const point = {
      date: today,
      value: Math.round(totalValue),
      investment: Math.round(totalInvestment),
      unrealizedPL: Math.round(totalValue - totalInvestment),
      nepseIndex,
    };

    const existingIdx = history.findIndex((p) => p.date === today);
    if (existingIdx >= 0) {
      history[existingIdx] = point;
    } else {
      history.push(point);
    }

    const trimmed = history.sort((a, b) => a.date.localeCompare(b.date)).slice(-365);
    await saveAccountFields(acc.profile.userKey, { netWorthHistory: trimmed });
  }
}

async function notifyCorporateActionsForAllAccounts(actions: CorporateAction[]): Promise<void> {
  const [global, accounts] = await Promise.all([loadGlobalState(), loadAllAccounts()]);
  if (!global.settings.notifyCorporateActions) return;

  const notifiedByUser = { ...global.notifiedActionsByUser };
  let updatedAny = false;

  for (const acc of accounts) {
    if (acc.portfolio.length === 0) continue;
    const heldSymbols = new Set(acc.portfolio.map((h) => h.symbol.trim().toUpperCase()));
    const seen = new Set(notifiedByUser[acc.profile.userKey] ?? []);

    for (const action of actions) {
      if (!heldSymbols.has(action.symbol.toUpperCase())) continue;
      if (seen.has(action.id)) continue;

      seen.add(action.id);
      updatedAny = true;
      const detail =
        action.type === 'Dividend'
          ? `Bonus: ${action.bonusPct ?? 0}% | Cash: ${action.cashPct ?? 0}%${
              action.bookClosure ? ` (BC: ${action.bookClosure})` : ''
            }`
          : `Right Ratio: ${action.ratio ?? 'TBA'} (${action.status ?? 'Active'})`;

      ext.notifications?.create(`ms_corp_${acc.profile.userKey}_${action.id}`, {
        type: 'basic',
        iconUrl: ext.runtime.getURL('assets/icon-128.png'),
        title: `Corporate Action (${acc.profile.label}): ${action.symbol}`,
        message: detail,
        priority: 1,
      });
    }

    // Keep up to 500 seen IDs per user (fixes legacy 50-item eviction re-notification bug)
    notifiedByUser[acc.profile.userKey] = Array.from(seen).slice(-500);
  }

  if (updatedAny) {
    await storageSet({ notifiedActionsByUser: notifiedByUser });
  }
}

async function refreshCorporateActions(force = false): Promise<{ updated: boolean; count: number }> {
  const global = await loadGlobalState();
  if (!force && global.lastCorporateUpdate) {
    const age = Date.now() - new Date(global.lastCorporateUpdate).getTime();
    if (age < CORPORATE_TTL_MS && global.corporateActions.length > 0) {
      return { updated: false, count: global.corporateActions.length };
    }
  }

  const actions = await fetchAllCorporateActions();
  if (actions.length === 0) return { updated: false, count: global.corporateActions.length };

  await storageSet({
    corporateActions: actions,
    lastCorporateUpdate: new Date().toISOString(),
  });
  await notifyCorporateActionsForAllAccounts(actions);
  return { updated: true, count: actions.length };
}

/**
 * Strictly allowlisted MeroShare API proxy:
 * - Verifies sender comes from https://meroshare.cdsc.com.np/
 * - Verifies target URL starts with https://webbackend.cdsc.com.np/api/
 * - Allows only GET/POST and safe headers
 */
async function handleProxyFetch(
  request: { url?: string; method?: string; headers?: Record<string, string>; body?: string },
  sender: chrome.runtime.MessageSender
): Promise<{ ok: boolean; status?: number; text?: string; error?: string }> {
  const senderUrl = sender.tab?.url || sender.url || '';
  if (!senderUrl.startsWith('https://meroshare.cdsc.com.np/')) {
    return { ok: false, error: 'Unauthorized sender origin.' };
  }

  const targetUrl = typeof request.url === 'string' ? request.url : '';
  if (!targetUrl.startsWith(ALLOWED_MEROSHARE_API_PREFIX)) {
    return { ok: false, error: 'Blocked URL outside MeroShare API allowlist.' };
  }

  const method = request.method === 'GET' ? 'GET' : 'POST';
  const safeHeaders: Record<string, string> = {
    Accept: 'application/json, text/plain, */*',
  };
  if (request.headers?.Authorization) {
    safeHeaders.Authorization = request.headers.Authorization;
  }
  if (method === 'POST') {
    safeHeaders['Content-Type'] = 'application/json';
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const resp = await fetch(targetUrl, {
      method,
      headers: safeHeaders,
      body: method === 'POST' ? request.body : undefined,
      signal: controller.signal,
    });
    const text = await resp.text();
    return { ok: resp.ok, status: resp.status, text };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error' };
  } finally {
    clearTimeout(timer);
  }
}

// ==========================================
// LIFECYCLE EVENT LISTENERS (MV3 SAFE)
// ==========================================

ext.runtime.onInstalled.addListener((details) => {
  console.log(`[MS Background] Installed/Updated (${details.reason}) v${getAppVersion()}`);
  ensureInstallDefaults(details.reason)
    .then(() => ensureAlarmsRegistered())
    .then(() => refreshMarketData(false))
    .then(() => refreshCorporateActions(false))
    .catch((err) => console.warn('[MS Background] Init warning:', err));
});

ext.runtime.onStartup?.addListener(() => {
  ensureAlarmsRegistered()
    .then(() => updateToolbarBadge())
    .catch(() => {});
});

ext.alarms?.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_LTP) {
    refreshMarketData(false).catch(() => {});
  } else if (alarm.name === ALARM_SNAPSHOT) {
    takeAllAccountSnapshots().catch(() => {});
  } else if (alarm.name === ALARM_CORPORATE) {
    refreshCorporateActions(false).catch(() => {});
  }
});

ext.notifications?.onClicked.addListener(() => {
  const url = ext.runtime.getURL('dashboard.html');
  ext.tabs?.create({ url });
});

ext.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (!request || typeof request !== 'object') return false;

  if (request.type === 'FETCH_MEROSHARE') {
    handleProxyFetch(request, sender).then(sendResponse);
    return true;
  }

  if (request.type === 'SET_ACTIVE_USER') {
    const userKey = typeof request.userKey === 'string' ? request.userKey : 'default';
    setActiveUserKey(userKey)
      .then(() => upsertProfile({ userKey, clientName: request.clientName, dpName: request.dpName }))
      .then(() => updateToolbarBadge())
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (request.type === 'REFRESH_MARKET_DATA') {
    refreshMarketData(Boolean(request.force))
      .then((res) => sendResponse({ ok: true, ...res }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (request.type === 'REFRESH_CORPORATE_ACTIONS') {
    refreshCorporateActions(Boolean(request.force))
      .then((res) => sendResponse({ ok: true, ...res }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (request.type === 'RECORD_SNAPSHOT_NOW') {
    takeAllAccountSnapshots()
      .then(() => updateToolbarBadge())
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (request.type === 'UPDATE_BADGE') {
    updateToolbarBadge()
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (request.type === 'CHECK_HOST_PERMISSIONS') {
    const origins = Array.isArray(request.origins)
      ? request.origins.filter((o: unknown): o is string => typeof o === 'string')
      : [];
    if (!ext?.permissions?.contains || origins.length === 0) {
      sendResponse({ granted: true });
      return false;
    }
    try {
      const p: unknown = ext.permissions.contains({ origins }, (granted) => {
        sendResponse({ granted: Boolean(granted) });
      });
      if (p && typeof (p as Promise<boolean>).then === 'function') {
        (p as Promise<boolean>).then(
          (g) => sendResponse({ granted: Boolean(g) }),
          () => sendResponse({ granted: false })
        );
      }
    } catch {
      sendResponse({ granted: false });
    }
    return true;
  }

  if (request.type === 'OPEN_EXTENSION_PAGE') {
    const rawPath = typeof request.path === 'string' ? request.path.replace(/^\/+/, '') : 'dashboard.html';
    const allowedPages = ['dashboard.html', 'options.html', 'popup.html'];
    const basePage = rawPath.split('?')[0].split('#')[0];
    if (!allowedPages.includes(basePage)) {
      sendResponse({ ok: false, error: 'Disallowed extension page' });
      return false;
    }
    const url = ext.runtime.getURL(rawPath);
    ext.tabs?.create({ url });
    sendResponse({ ok: true });
    return false;
  }

  return false;
});
