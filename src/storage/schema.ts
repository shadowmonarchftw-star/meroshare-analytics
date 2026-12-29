import { DEFAULT_SETTINGS, SCHEMA_VERSION } from '../shared/constants';
import type {
  AccountData,
  AccountProfile,
  BackupEnvelopeV2,
  Holding,
  NetWorthPoint,
  PriceAlert,
  UserSettings,
} from '../shared/types';

export function sanitizeUserKey(raw: string | undefined | null): string {
  if (!raw || typeof raw !== 'string') return 'default';
  const cleaned = raw.trim();
  if (/^\d{16}$/.test(cleaned)) return cleaned;
  if (/^[a-zA-Z0-9_-]{1,32}$/.test(cleaned)) return cleaned;
  return 'default';
}

export function normalizeSettings(raw: unknown): UserSettings {
  const obj = raw && typeof raw === 'object' ? (raw as Partial<UserSettings>) : {};
  return {
    ...DEFAULT_SETTINGS,
    ...obj,
    theme: obj.theme === 'light' || obj.theme === 'dark' ? obj.theme : DEFAULT_SETTINGS.theme,
    numberFormat:
      obj.numberFormat === 'international' || obj.numberFormat === 'nepali'
        ? obj.numberFormat
        : DEFAULT_SETTINGS.numberFormat,
    defaultInvestorType:
      obj.defaultInvestorType === 'individual_long' ||
      obj.defaultInvestorType === 'individual_short' ||
      obj.defaultInvestorType === 'institutional'
        ? obj.defaultInvestorType
        : DEFAULT_SETTINGS.defaultInvestorType,
    brokerNumber:
      typeof obj.brokerNumber === 'number' &&
      Number.isInteger(obj.brokerNumber) &&
      obj.brokerNumber >= 1 &&
      obj.brokerNumber <= 200
        ? obj.brokerNumber
        : null,
    concentrationThresholdPct:
      typeof obj.concentrationThresholdPct === 'number' &&
      obj.concentrationThresholdPct >= 5 &&
      obj.concentrationThresholdPct <= 100
        ? obj.concentrationThresholdPct
        : DEFAULT_SETTINGS.concentrationThresholdPct,
    sectorConcentrationThresholdPct:
      typeof obj.sectorConcentrationThresholdPct === 'number' &&
      obj.sectorConcentrationThresholdPct >= 10 &&
      obj.sectorConcentrationThresholdPct <= 100
        ? obj.sectorConcentrationThresholdPct
        : DEFAULT_SETTINGS.sectorConcentrationThresholdPct,
    estimatePrices: obj.estimatePrices === true,
    targetSectorWeights:
      obj.targetSectorWeights && typeof obj.targetSectorWeights === 'object'
        ? obj.targetSectorWeights
        : {},
    customHolidays: Array.isArray(obj.customHolidays)
      ? obj.customHolidays.filter((d): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d))
      : [],
  };
}

export function normalizeAlert(raw: unknown): PriceAlert | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const symbol = typeof r.symbol === 'string' ? r.symbol.trim().toUpperCase() : '';
  const target = Number(r.target);
  if (!symbol || !Number.isFinite(target) || target <= 0) return null;

  // Migrate legacy v3 alerts that used `type: 'above' | 'below'` without `id` or `condition`
  const rawCond = (r.condition ?? r.type) as string;
  const condition: PriceAlert['condition'] =
    rawCond === 'above' ||
    rawCond === 'below' ||
    rawCond === 'pct_up' ||
    rawCond === 'pct_down' ||
    rawCond === 'circuit'
      ? rawCond
      : 'above';

  return {
    id:
      typeof r.id === 'string' && r.id
        ? r.id
        : `alert_${symbol}_${condition}_${target}_${Date.now()}`,
    symbol,
    condition,
    target,
    triggered: Boolean(r.triggered),
    muted: Boolean(r.muted),
    createdAt: typeof r.createdAt === 'string' ? r.createdAt : new Date().toISOString(),
    triggeredAt: typeof r.triggeredAt === 'string' ? r.triggeredAt : undefined,
    note: typeof r.note === 'string' ? r.note.slice(0, 200) : undefined,
  };
}

export function normalizeNetWorthHistory(raw: unknown): NetWorthPoint[] {
  if (!Array.isArray(raw)) return [];
  const points: NetWorthPoint[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Record<string, unknown>;
    const date = typeof p.date === 'string' ? p.date : '';
    const value = Number(p.value);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(value) || value < 0) continue;
    const investment = Number.isFinite(Number(p.investment)) ? Number(p.investment) : 0;
    const unrealizedPL = Number.isFinite(Number(p.unrealizedPL))
      ? Number(p.unrealizedPL)
      : investment > 0
      ? value - investment
      : 0;
    points.push({
      date,
      value: Math.round(value),
      investment: Math.round(investment),
      unrealizedPL: Math.round(unrealizedPL),
      realizedPL: Number.isFinite(Number(p.realizedPL)) ? Math.round(Number(p.realizedPL)) : undefined,
      nepseIndex: Number.isFinite(Number(p.nepseIndex)) ? Number(p.nepseIndex) : undefined,
    });
  }
  return points.sort((a, b) => a.date.localeCompare(b.date)).slice(-365);
}

export function normalizeHolding(raw: unknown): Holding | null {
  if (!raw || typeof raw !== 'object') return null;
  const h = raw as Record<string, unknown>;
  const symbol = typeof h.symbol === 'string' ? h.symbol.trim().toUpperCase() : '';
  const units = Number(h.units);
  if (!symbol || !Number.isFinite(units) || units <= 0) return null;
  const ltp = Number(h.ltp) || 0;
  const prevClose = Number(h.prevClose) || ltp;
  const cost = Number(h.cost) || 0;
  const investment = Number(h.investment) || units * cost;
  const value = Number(h.value) || units * ltp;
  return {
    symbol,
    companyName: typeof h.companyName === 'string' ? h.companyName : undefined,
    units,
    prevClose,
    ltp,
    value,
    cost,
    investment,
    gainLoss: value - investment,
    sector: typeof h.sector === 'string' && h.sector.trim() ? h.sector.trim() : 'Others',
    ltpDate: typeof h.ltpDate === 'string' ? h.ltpDate : undefined,
  };
}

export function createEmptyAccountData(userKey: string, label?: string): AccountData {
  const safeKey = sanitizeUserKey(userKey);
  const defaultLabel =
    label ||
    (safeKey === 'default'
      ? 'Primary Account'
      : `BOID ••••${safeKey.slice(-4)}`);
  return {
    profile: {
      userKey: safeKey,
      label: defaultLabel,
    },
    portfolio: [],
    waccData: {},
    lots: [],
    transactions: [],
    history: [],
    tradePrices: {},
    ipoApplications: [],
    openIssues: [],
    portfolioGoal: 5_000_000,
    priceAlerts: [],
    scriptNotes: {},
    bonusShares: {},
    netWorthHistory: [],
    watchlist: [],
    vedicProfile: {},
    lastUpdated: null,
  };
}

export function validateBackupEnvelope(raw: unknown): {
  valid: boolean;
  error?: string;
  envelope?: BackupEnvelopeV2;
  legacyAccountMap?: Record<string, Record<string, unknown>>;
} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, error: 'Backup file must be a JSON object.' };
  }
  const obj = raw as Record<string, unknown>;

  // Modern v2 envelope
  if (obj.format === 'meroshare-analytics-backup' && obj.schemaVersion === SCHEMA_VERSION) {
    if (obj.encrypted === true) {
      const crypto = obj.crypto as BackupEnvelopeV2['crypto'] | undefined;
      if (
        !crypto ||
        crypto.alg !== 'AES-GCM' ||
        !crypto.saltB64 ||
        !crypto.ivB64 ||
        !crypto.ciphertextB64
      ) {
        return { valid: false, error: 'Encrypted backup is missing required cryptographic fields.' };
      }
      return { valid: true, envelope: obj as unknown as BackupEnvelopeV2 };
    }

    const payload = obj.payload as BackupEnvelopeV2['payload'] | undefined;
    if (!payload || typeof payload !== 'object' || !payload.accounts) {
      return { valid: false, error: 'Backup payload is missing accounts data.' };
    }
    return { valid: true, envelope: obj as unknown as BackupEnvelopeV2 };
  }

  // Legacy v3 flat key-value backup (e.g. { "1301..._portfolio": [...], "1301..._scriptNotes": {...} })
  const allowedSuffixes = new Set([
    'portfolio',
    'waccData',
    'lastUpdated',
    'dashboardTheme',
    'portfolioGoal',
    'priceAlerts',
    'scriptNotes',
    'netWorthHistory',
    'bonusShares',
    'userDOB',
  ]);
  const legacyByUser: Record<string, Record<string, unknown>> = {};
  let validKeys = 0;

  for (const [k, v] of Object.entries(obj)) {
    const idx = k.indexOf('_');
    if (idx <= 0) continue;
    const prefix = k.slice(0, idx);
    const suffix = k.slice(idx + 1);
    if (!allowedSuffixes.has(suffix)) continue;
    const safeUser = sanitizeUserKey(prefix);
    if (!legacyByUser[safeUser]) legacyByUser[safeUser] = {};
    legacyByUser[safeUser][suffix] = v;
    validKeys++;
  }

  if (validKeys > 0) {
    return { valid: true, legacyAccountMap: legacyByUser };
  }

  return {
    valid: false,
    error: 'Unrecognized backup format. Expected Meroshare Analytics v2 or legacy v3 JSON.',
  };
}

export function sanitizeAccountProfile(raw: unknown, fallbackKey: string): AccountProfile {
  const safeKey = sanitizeUserKey(fallbackKey);
  const obj = raw && typeof raw === 'object' ? (raw as Partial<AccountProfile>) : {};
  return {
    userKey: safeKey,
    label:
      typeof obj.label === 'string' && obj.label.trim()
        ? obj.label.trim().slice(0, 40)
        : safeKey === 'default'
        ? 'Primary Account'
        : `BOID ••••${safeKey.slice(-4)}`,
    dpName: typeof obj.dpName === 'string' ? obj.dpName.slice(0, 80) : undefined,
    clientName: typeof obj.clientName === 'string' ? obj.clientName.slice(0, 80) : undefined,
    lastSyncedAt: typeof obj.lastSyncedAt === 'string' ? obj.lastSyncedAt : undefined,
  };
}
