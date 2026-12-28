import { getAppVersion, hasHostPermissions, storageGet, storageSet } from '../shared/browser';
import { DEFAULT_SETTINGS, OPTIONAL_DATA_ORIGINS, SCHEMA_VERSION } from '../shared/constants';
import type {
  AccountData,
  AccountProfile,
  BackupEnvelopeV2,
  CorporateAction,
  DiagnosticsSnapshot,
  GlobalAppState,
  MarketDataCache,
  UserSettings,
} from '../shared/types';
import {
  createEmptyAccountData,
  normalizeAlert,
  normalizeHolding,
  normalizeNetWorthHistory,
  normalizeSettings,
  sanitizeAccountProfile,
  sanitizeUserKey,
  validateBackupEnvelope,
} from './schema';
import {
  createPlainBackupEnvelope,
  decryptBackupEnvelope,
  encryptBackupPayload,
} from './cryptoBackup';

const GLOBAL_KEYS = [
  'schemaVersion',
  'activeUserKey',
  'profiles',
  'settings',
  'marketCache',
  'previous_close_data', // legacy key compatibility
  'corporateActions',
  'lastCorporateUpdate',
  'notifiedActionsByUser',
  'scripDirectory',
  'lastDirectoryUpdate',
  'changelogSeenVersion',
] as const;

const ACCOUNT_FIELDS = [
  'portfolio',
  'waccData',
  'lots',
  'transactions',
  'history',
  'tradePrices',
  'ipoApplications',
  'openIssues',
  'portfolioGoal',
  'priceAlerts',
  'scriptNotes',
  'bonusShares',
  'netWorthHistory',
  'watchlist',
  'vedicProfile',
  'userDOB', // legacy
  'dashboardTheme', // legacy
  'lastUpdated',
] as const;

function parseLegacyMarketCache(raw: unknown): MarketDataCache | null {
  if (!raw) return null;
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    const rawData = (parsed?.data ?? parsed) as Record<string, unknown>;
    if (!rawData || typeof rawData !== 'object') return null;
    const data: MarketDataCache['data'] = {};
    for (const [sym, val] of Object.entries(rawData)) {
      if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
        data[sym.toUpperCase()] = { price: val, prev_close: val };
      } else if (val && typeof val === 'object') {
        const q = val as Record<string, unknown>;
        const price = Number(q.price) || Number(q.ltp) || Number(q.prev_close) || 0;
        const prev = Number(q.prev_close) || Number(q.prevClose) || price;
        if (price > 0 || prev > 0) {
          data[sym.toUpperCase()] = {
            price,
            prev_close: prev,
            sector: typeof q.sector === 'string' ? q.sector : undefined,
          };
        }
      }
    }
    return {
      data,
      source: 'Legacy Cache',
      fetchedAt: '', // age unknown, so the next check refreshes it
      closeOnly: true,
    };
  } catch {
    return null;
  }
}

export async function loadGlobalState(): Promise<GlobalAppState> {
  const raw = await storageGet<Record<string, unknown>>([...GLOBAL_KEYS]);
  const activeUserKey = sanitizeUserKey(raw.activeUserKey as string | undefined);
  const rawProfiles =
    raw.profiles && typeof raw.profiles === 'object'
      ? (raw.profiles as Record<string, unknown>)
      : {};

  const profiles: Record<string, AccountProfile> = {};
  for (const [k, v] of Object.entries(rawProfiles)) {
    const safeKey = sanitizeUserKey(k);
    profiles[safeKey] = sanitizeAccountProfile(v, safeKey);
  }

  // Ensure active user has a profile entry
  if (!profiles[activeUserKey] && activeUserKey !== 'default') {
    profiles[activeUserKey] = sanitizeAccountProfile(undefined, activeUserKey);
  }

  const marketCache =
    (raw.marketCache as MarketDataCache | null) ||
    parseLegacyMarketCache(raw.previous_close_data);

  return {
    schemaVersion: Number(raw.schemaVersion) || SCHEMA_VERSION,
    activeUserKey,
    profiles,
    settings: normalizeSettings(raw.settings),
    marketCache,
    corporateActions: Array.isArray(raw.corporateActions)
      ? (raw.corporateActions as CorporateAction[])
      : [],
    lastCorporateUpdate:
      typeof raw.lastCorporateUpdate === 'string' ? raw.lastCorporateUpdate : null,
    notifiedActionsByUser:
      raw.notifiedActionsByUser && typeof raw.notifiedActionsByUser === 'object'
        ? (raw.notifiedActionsByUser as Record<string, string[]>)
        : {},
    scripDirectory:
      raw.scripDirectory && typeof raw.scripDirectory === 'object'
        ? (raw.scripDirectory as GlobalAppState['scripDirectory'])
        : {},
    lastDirectoryUpdate:
      typeof raw.lastDirectoryUpdate === 'string' ? raw.lastDirectoryUpdate : null,
    changelogSeenVersion:
      typeof raw.changelogSeenVersion === 'string' ? raw.changelogSeenVersion : undefined,
  };
}

export async function saveSettings(partial: Partial<UserSettings>): Promise<UserSettings> {
  const global = await loadGlobalState();
  const merged = normalizeSettings({ ...global.settings, ...partial });
  await storageSet({ settings: merged, schemaVersion: SCHEMA_VERSION });
  return merged;
}

export async function upsertProfile(profile: Partial<AccountProfile> & { userKey: string }): Promise<AccountProfile> {
  const global = await loadGlobalState();
  const safeKey = sanitizeUserKey(profile.userKey);
  const existing = global.profiles[safeKey];
  // Callers often know only the BOID; an undefined name must not erase the stored one
  const known = Object.fromEntries(Object.entries(profile).filter(([, v]) => v !== undefined));
  const merged = sanitizeAccountProfile({ ...existing, ...known, userKey: safeKey }, safeKey);
  const profiles = { ...global.profiles, [safeKey]: merged };
  await storageSet({ profiles, schemaVersion: SCHEMA_VERSION });
  return merged;
}

export async function setActiveUserKey(userKey: string): Promise<string> {
  const safeKey = sanitizeUserKey(userKey);
  await storageSet({ activeUserKey: safeKey });
  return safeKey;
}

export async function loadAccountData(userKey: string): Promise<AccountData> {
  const safeKey = sanitizeUserKey(userKey);
  const prefixed = ACCOUNT_FIELDS.map((f) => `${safeKey}_${f}`);
  const [raw, global] = await Promise.all([
    storageGet<Record<string, unknown>>(prefixed),
    loadGlobalState(),
  ]);

  const get = (field: (typeof ACCOUNT_FIELDS)[number]) => raw[`${safeKey}_${field}`];
  const base = createEmptyAccountData(safeKey, global.profiles[safeKey]?.label);

  const rawPortfolio = Array.isArray(get('portfolio')) ? (get('portfolio') as unknown[]) : [];
  const portfolio = rawPortfolio
    .map(normalizeHolding)
    .filter((h): h is NonNullable<typeof h> => h !== null);

  const rawAlerts = Array.isArray(get('priceAlerts')) ? (get('priceAlerts') as unknown[]) : [];
  const priceAlerts = rawAlerts
    .map(normalizeAlert)
    .filter((a): a is NonNullable<typeof a> => a !== null);

  const legacyDob = typeof get('userDOB') === 'string' ? (get('userDOB') as string) : undefined;
  const rawVedic =
    get('vedicProfile') && typeof get('vedicProfile') === 'object'
      ? (get('vedicProfile') as AccountData['vedicProfile'])
      : {};

  return {
    ...base,
    profile: global.profiles[safeKey] ?? base.profile,
    portfolio,
    waccData:
      get('waccData') && typeof get('waccData') === 'object'
        ? (get('waccData') as Record<string, number>)
        : {},
    lots: Array.isArray(get('lots')) ? (get('lots') as AccountData['lots']) : [],
    transactions: Array.isArray(get('transactions'))
      ? (get('transactions') as AccountData['transactions'])
      : [],
    history: Array.isArray(get('history')) ? (get('history') as AccountData['history']) : [],
    tradePrices:
      get('tradePrices') && typeof get('tradePrices') === 'object'
        ? (get('tradePrices') as AccountData['tradePrices'])
        : {},
    ipoApplications: Array.isArray(get('ipoApplications'))
      ? (get('ipoApplications') as AccountData['ipoApplications'])
      : [],
    openIssues: Array.isArray(get('openIssues'))
      ? (get('openIssues') as AccountData['openIssues'])
      : [],
    portfolioGoal: Number(get('portfolioGoal')) || 5_000_000,
    priceAlerts,
    scriptNotes:
      get('scriptNotes') && typeof get('scriptNotes') === 'object'
        ? (get('scriptNotes') as Record<string, string>)
        : {},
    bonusShares:
      get('bonusShares') && typeof get('bonusShares') === 'object'
        ? (get('bonusShares') as Record<string, number>)
        : {},
    netWorthHistory: normalizeNetWorthHistory(get('netWorthHistory')),
    watchlist: Array.isArray(get('watchlist'))
      ? (get('watchlist') as AccountData['watchlist'])
      : [],
    vedicProfile: {
      ...rawVedic,
      dob: rawVedic.dob || legacyDob,
    },
    lastUpdated: typeof get('lastUpdated') === 'string' ? (get('lastUpdated') as string) : null,
  };
}

export async function saveAccountFields(
  userKey: string,
  partial: Partial<Omit<AccountData, 'profile'>>
): Promise<void> {
  const safeKey = sanitizeUserKey(userKey);
  const toSave: Record<string, unknown> = { schemaVersion: SCHEMA_VERSION };
  for (const [k, v] of Object.entries(partial)) {
    if (v !== undefined) {
      toSave[`${safeKey}_${k}`] = v;
    }
  }
  await storageSet(toSave);
}

/**
 * Discovers all saved BOID accounts (including legacy v3 keys that weren't registered in `profiles`).
 */
export async function loadAllAccounts(): Promise<AccountData[]> {
  const [allRaw, global] = await Promise.all([
    storageGet<Record<string, unknown>>(null),
    loadGlobalState(),
  ]);

  const userKeys = new Set<string>(Object.keys(global.profiles));
  for (const key of Object.keys(allRaw)) {
    if (key.endsWith('_portfolio')) {
      const prefix = sanitizeUserKey(key.slice(0, -'_portfolio'.length));
      if (prefix) userKeys.add(prefix);
    }
  }
  if (userKeys.size === 0) {
    userKeys.add(global.activeUserKey || 'default');
  }

  const accounts = await Promise.all(Array.from(userKeys).map((k) => loadAccountData(k)));
  return accounts.sort((a, b) => a.profile.label.localeCompare(b.profile.label));
}

/**
 * Migrates any one-time page-level `localStorage` Vedic fields (from v3) into per-BOID extension storage,
 * then clears them from `localStorage` so accounts never leak into each other.
 */
export async function migrateLegacyPageLocalStorage(userKey: string): Promise<void> {
  if (typeof localStorage === 'undefined') return;
  const dob = localStorage.getItem('ms_user_dob');
  const birthTime = localStorage.getItem('ms_user_birth_time');
  const birthLocation = localStorage.getItem('ms_user_birth_location');
  const manualRashi = localStorage.getItem('ms_user_vedic_rashi');
  const manualNakshatra = localStorage.getItem('ms_user_nakshatra');
  const manualPada = localStorage.getItem('ms_user_nakshatra_pada');
  const manualLagna = localStorage.getItem('ms_user_lagna');

  if (!dob && !birthTime && !birthLocation && !manualRashi && !manualNakshatra && !manualLagna) {
    return;
  }

  const existing = await loadAccountData(userKey);
  await saveAccountFields(userKey, {
    vedicProfile: {
      dob: existing.vedicProfile.dob || dob || undefined,
      birthTime: existing.vedicProfile.birthTime || birthTime || undefined,
      birthLocation: existing.vedicProfile.birthLocation || birthLocation || undefined,
      manualRashi: existing.vedicProfile.manualRashi || manualRashi || undefined,
      manualNakshatra: existing.vedicProfile.manualNakshatra || manualNakshatra || undefined,
      manualPada: existing.vedicProfile.manualPada || (manualPada ? parseInt(manualPada, 10) : undefined),
      manualLagna: existing.vedicProfile.manualLagna || manualLagna || undefined,
    },
  });

  [
    'ms_user_dob',
    'ms_user_birth_time',
    'ms_user_birth_location',
    'ms_user_vedic_rashi',
    'ms_user_nakshatra',
    'ms_user_nakshatra_pada',
    'ms_user_lagna',
  ].forEach((k) => localStorage.removeItem(k));
}

export async function exportFullBackup(passphrase?: string): Promise<BackupEnvelopeV2> {
  const [global, accounts] = await Promise.all([loadGlobalState(), loadAllAccounts()]);
  const accountMap: Record<string, AccountData> = {};
  const profiles: Record<string, AccountProfile> = { ...global.profiles };
  for (const acc of accounts) {
    accountMap[acc.profile.userKey] = acc;
    profiles[acc.profile.userKey] = acc.profile;
  }
  const payload = {
    settings: global.settings,
    profiles,
    accounts: accountMap,
  };
  const version = getAppVersion();
  if (passphrase && passphrase.trim()) {
    return encryptBackupPayload(payload, passphrase.trim(), version);
  }
  return createPlainBackupEnvelope(payload, version);
}

export async function importBackupJson(
  rawJson: unknown,
  passphrase?: string
): Promise<{ importedAccounts: number; encrypted: boolean }> {
  const check = validateBackupEnvelope(rawJson);
  if (!check.valid) {
    throw new Error(check.error || 'Invalid backup file.');
  }

  if (check.envelope) {
    const payload = check.envelope.encrypted
      ? await decryptBackupEnvelope(check.envelope, passphrase || '')
      : check.envelope.payload!;

    const settings = normalizeSettings(payload.settings);
    const profiles: Record<string, AccountProfile> = {};
    const toWrite: Record<string, unknown> = {
      schemaVersion: SCHEMA_VERSION,
      settings,
    };

    let count = 0;
    for (const [rawKey, acc] of Object.entries(payload.accounts || {})) {
      const safeKey = sanitizeUserKey(rawKey);
      profiles[safeKey] = sanitizeAccountProfile(
        payload.profiles?.[rawKey] ?? acc.profile,
        safeKey
      );
      toWrite[`${safeKey}_portfolio`] = (acc.portfolio || [])
        .map(normalizeHolding)
        .filter((h): h is NonNullable<typeof h> => h !== null);
      toWrite[`${safeKey}_waccData`] = acc.waccData || {};
      toWrite[`${safeKey}_lots`] = Array.isArray(acc.lots) ? acc.lots : [];
      toWrite[`${safeKey}_transactions`] = Array.isArray(acc.transactions) ? acc.transactions : [];
      toWrite[`${safeKey}_history`] = Array.isArray(acc.history) ? acc.history : [];
      toWrite[`${safeKey}_tradePrices`] = acc.tradePrices || {};
      toWrite[`${safeKey}_ipoApplications`] = Array.isArray(acc.ipoApplications)
        ? acc.ipoApplications
        : [];
      toWrite[`${safeKey}_openIssues`] = Array.isArray(acc.openIssues) ? acc.openIssues : [];
      toWrite[`${safeKey}_portfolioGoal`] = Number(acc.portfolioGoal) || 5_000_000;
      toWrite[`${safeKey}_priceAlerts`] = (acc.priceAlerts || [])
        .map(normalizeAlert)
        .filter((a): a is NonNullable<typeof a> => a !== null);
      toWrite[`${safeKey}_scriptNotes`] = acc.scriptNotes || {};
      toWrite[`${safeKey}_bonusShares`] = acc.bonusShares || {};
      toWrite[`${safeKey}_netWorthHistory`] = normalizeNetWorthHistory(acc.netWorthHistory);
      toWrite[`${safeKey}_watchlist`] = Array.isArray(acc.watchlist) ? acc.watchlist : [];
      toWrite[`${safeKey}_vedicProfile`] = acc.vedicProfile || {};
      toWrite[`${safeKey}_lastUpdated`] = acc.lastUpdated || null;
      count++;
    }

    toWrite.profiles = profiles;
    const firstKey = Object.keys(profiles)[0];
    if (firstKey) toWrite.activeUserKey = firstKey;

    await storageSet(toWrite);
    return { importedAccounts: count, encrypted: check.envelope.encrypted };
  }

  // Legacy v3 restore
  if (check.legacyAccountMap) {
    const global = await loadGlobalState();
    const profiles = { ...global.profiles };
    const toWrite: Record<string, unknown> = { schemaVersion: SCHEMA_VERSION };
    let count = 0;

    for (const [safeKey, fields] of Object.entries(check.legacyAccountMap)) {
      profiles[safeKey] = sanitizeAccountProfile(profiles[safeKey], safeKey);
      if (Array.isArray(fields.portfolio)) {
        toWrite[`${safeKey}_portfolio`] = fields.portfolio
          .map(normalizeHolding)
          .filter((h): h is NonNullable<typeof h> => h !== null);
      }
      if (fields.waccData && typeof fields.waccData === 'object') {
        toWrite[`${safeKey}_waccData`] = fields.waccData;
      }
      if (Array.isArray(fields.priceAlerts)) {
        toWrite[`${safeKey}_priceAlerts`] = fields.priceAlerts
          .map(normalizeAlert)
          .filter((a): a is NonNullable<typeof a> => a !== null);
      }
      if (fields.scriptNotes && typeof fields.scriptNotes === 'object') {
        toWrite[`${safeKey}_scriptNotes`] = fields.scriptNotes;
      }
      if (fields.bonusShares && typeof fields.bonusShares === 'object') {
        toWrite[`${safeKey}_bonusShares`] = fields.bonusShares;
      }
      if (Array.isArray(fields.netWorthHistory)) {
        toWrite[`${safeKey}_netWorthHistory`] = normalizeNetWorthHistory(fields.netWorthHistory);
      }
      if (fields.portfolioGoal) {
        toWrite[`${safeKey}_portfolioGoal`] = Number(fields.portfolioGoal) || 5_000_000;
      }
      if (typeof fields.userDOB === 'string') {
        toWrite[`${safeKey}_vedicProfile`] = { dob: fields.userDOB };
      }
      if (typeof fields.lastUpdated === 'string') {
        toWrite[`${safeKey}_lastUpdated`] = fields.lastUpdated;
      }
      count++;
    }
    toWrite.profiles = profiles;
    await storageSet(toWrite);
    return { importedAccounts: count, encrypted: false };
  }

  throw new Error('Could not restore backup.');
}

/**
 * Generates zero-PII redacted diagnostics for GitHub bug reports.
 */
export async function buildRedactedDiagnostics(): Promise<DiagnosticsSnapshot> {
  const [global, accounts, granted] = await Promise.all([
    loadGlobalState(),
    loadAllAccounts(),
    hasHostPermissions(OPTIONAL_DATA_ORIGINS),
  ]);
  const active =
    accounts.find((a) => a.profile.userKey === global.activeUserKey) ?? accounts[0];

  return {
    appVersion: getAppVersion(),
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown',
    timestamp: new Date().toISOString(),
    profileCount: accounts.length,
    activeAccountHoldingsCount: active?.portfolio.length ?? 0,
    missingWaccCount: active ? active.portfolio.filter((h) => h.cost <= 0).length : 0,
    lastSyncAt: active?.lastUpdated ?? null,
    marketCacheSource: global.marketCache?.source ?? null,
    marketCacheAt: global.marketCache?.fetchedAt ?? null,
    corporateActionsCount: global.corporateActions.length,
    lastCorporateUpdate: global.lastCorporateUpdate,
    hasOptionalHostPermissions: granted,
    settingsSummary: {
      theme: global.settings.theme,
      numberFormat: global.settings.numberFormat,
      enableVedicTab: global.settings.enableVedicTab,
      notifyPriceAlerts: global.settings.notifyPriceAlerts,
      notifyCorporateActions: global.settings.notifyCorporateActions,
    },
  };
}

export async function ensureInstallDefaults(reason: string): Promise<void> {
  const existing = await storageGet<Record<string, unknown>>(['settings', 'schemaVersion']);
  if (reason === 'install' || !existing.settings) {
    await storageSet({
      schemaVersion: SCHEMA_VERSION,
      settings: normalizeSettings(existing.settings ?? DEFAULT_SETTINGS),
    });
  } else {
    // Non-destructive merge on update: preserve every user setting, only fill newly added keys
    await storageSet({
      schemaVersion: SCHEMA_VERSION,
      settings: normalizeSettings(existing.settings),
    });
  }
}
