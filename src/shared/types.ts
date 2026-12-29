export type ThemeMode = 'light' | 'dark';
export type NumberFormatMode = 'nepali' | 'international';
export type InvestorType = 'individual_short' | 'individual_long' | 'institutional';
export type AlertCondition = 'above' | 'below' | 'pct_up' | 'pct_down' | 'circuit';

export interface Holding {
  symbol: string;
  companyName?: string;
  units: number;
  prevClose: number;
  ltp: number;
  value: number;
  cost: number; // WACC per unit
  investment: number;
  gainLoss: number;
  sector: string;
  instrumentType?: 'Equity' | 'Promoter' | 'Mutual Fund' | 'Debenture' | 'Other';
  ltpDate?: string; // Kathmandu date (YYYY-MM-DD) on which `ltp` was read from Mero Share
}

/**
 * One account's slice of a holding. Fees, tax lots and WACC belong to a single BOID,
 * so the family view keeps the slices apart instead of taxing a merged position.
 */
export interface PositionPart {
  units: number;
  cost: number; // WACC per unit, 0 when unknown
  lots: PurchaseLot[];
}

export interface PurchaseLot {
  id: string;
  symbol: string;
  purchaseDate: string; // YYYY-MM-DD
  units: number;
  rate: number;
  source?: 'IPO' | 'Secondary' | 'Bonus' | 'Right' | 'Auction' | 'Manual';
}

export interface TransactionRecord {
  id: string;
  symbol: string;
  date: string; // YYYY-MM-DD
  type: 'BUY' | 'SELL' | 'DIVIDEND' | 'BONUS' | 'RIGHT' | 'IPO' | 'TRANSFER';
  units: number; // negative for a transfer out
  price: number; // 0 when unknown
  fees?: number;
  cgt?: number;
  netAmount?: number;
  costPerUnit?: number; // WACC at the time of sale
  source?: 'MeroShare'; // derived from the demat history rather than typed in
  estimated?: boolean; // price is a closing-price or par-value estimate
  estimatedCost?: boolean; // costPerUnit rests on at least one estimated price
}

export type HistoryKind = 'BUY' | 'SELL' | 'IPO' | 'BONUS' | 'RIGHT' | 'TRANSFER';

/** One row of Mero Share's transaction history. It carries units and settlement dates, never prices. */
export interface HistoryEntry {
  id: string;
  symbol: string;
  date: string; // YYYY-MM-DD, the day the shares moved
  credit: number;
  debit: number;
  balance: number;
  description: string;
  kind: HistoryKind;
}

export interface TradePrice {
  price: number; // 0 when no closing price could be found
  estimated: boolean;
}

export interface EnrichedHolding extends Holding {
  positionParts: PositionPart[];
  costedUnits: number; // units whose WACC is known; P/L covers only these
  liveLtp: number;
  livePrevClose: number;
  liveValue: number;
  liveGainLoss: number;
  liveGainLossPct: number;
  dailyChange: number;
  dailyChangePct: number;
  dailyPL: number;
  weightPct: number;
  isCircuitUp: boolean;
  isCircuitDown: boolean;
  pendingBonusUnits: number;
  adjustedWacc: number;
  projectedUnits: number;
  projectedValue: number;
  breakevenPrice: number;
  goalPrice20: number;
  netWalkAwayValue: number;
  estimatedSellFees: number;
  estimatedCgt: number;
  shortTermUnits: number;
  longTermUnits: number;
  nearestLtcgDaysLeft: number | null;
  nearestLtcgTaxSavings: number;
  hasMissingWacc: boolean;
  accountBreakdown?: Array<{ userKey: string; label: string; units: number; cost: number; value: number }>;
}

export interface PriceAlert {
  id: string;
  symbol: string;
  condition: AlertCondition;
  target: number; // price for above/below, percent for pct_up/pct_down, 10 for circuit
  triggered: boolean;
  muted?: boolean;
  createdAt: string;
  triggeredAt?: string;
  note?: string;
}

export interface WatchlistItem {
  symbol: string;
  targetBuyPrice?: number;
  note?: string;
  addedAt: string;
}

export interface CorporateAction {
  id: string;
  symbol: string;
  companyName?: string;
  type: 'Dividend' | 'Right Share' | 'IPO' | 'FPO' | 'Debenture';
  bonusPct?: number;
  cashPct?: number;
  totalPct?: number;
  ratio?: string; // e.g. "1:0.5" or "50%"
  bookClosure?: string; // YYYY-MM-DD
  issuePrice?: number; // Right share price per unit
  status?: string;
  fiscalYear?: string;
  source: string;
}

export interface IpoApplication {
  id: string;
  companyName: string;
  symbol?: string;
  shareType: string; // IPO, FPO, Right, Debenture, Mutual Fund
  appliedUnits: number;
  allottedUnits: number;
  appliedAmount: number;
  status: 'Allotted' | 'Not Allotted' | 'Pending' | 'Verified' | 'Rejected' | 'Unknown';
  appliedDate?: string;
}

export interface OpenIssue {
  id: string;
  companyName: string;
  symbol?: string;
  shareType: string;
  shareGroup?: string;
  issueOpenDate?: string;
  issueCloseDate?: string;
  minUnit?: number;
  maxUnit?: number;
  shareValue?: number;
}

export interface MarketQuote {
  price: number;
  prev_close: number;
  open?: number;
  high?: number;
  low?: number;
  volume?: number;
  sector?: string;
  companyName?: string;
  nepseId?: number;
  closeOnly?: boolean; // Feed gave the previous close but no traded price
  date?: string; // Trading date the quote belongs to (YYYY-MM-DD)
}

export interface MarketDataCache {
  data: Record<string, MarketQuote>;
  nepseIndex?: {
    value: number;
    change: number;
    changePct: number;
  };
  source: string;
  fetchedAt: string;
  asOf?: string; // Trading date of the feed (YYYY-MM-DD)
  closeOnly?: boolean; // True when no live prices were available
}

export interface NetWorthPoint {
  date: string; // YYYY-MM-DD
  value: number;
  investment: number;
  unrealizedPL: number;
  realizedPL?: number;
  nepseIndex?: number;
}

export interface VedicProfile {
  dob?: string; // YYYY-MM-DD
  birthTime?: string; // HH:MM:SS
  birthLocation?: string;
  manualRashi?: string;
  manualNakshatra?: string;
  manualPada?: number;
  manualLagna?: string;
}

export interface AccountProfile {
  userKey: string; // 16-digit BOID
  label: string; // e.g. "Personal", "Mom", or auto BOID suffix
  dpName?: string;
  clientName?: string;
  lastSyncedAt?: string;
}

export interface UserSettings {
  theme: ThemeMode;
  numberFormat: NumberFormatMode;
  defaultInvestorType: InvestorType;
  brokerNumber: number | null; // e.g. 58 -> tms58.nepsetms.com.np
  concentrationThresholdPct: number; // default 15
  sectorConcentrationThresholdPct: number; // default 40
  notifyPriceAlerts: boolean;
  notifyCorporateActions: boolean;
  notifyCircuitAlerts: boolean;
  enableVedicTab: boolean; // opt-in feature flag
  enableBadgeTicker: boolean;
  estimatePrices: boolean; // opt-in: ShareSansar sees the user's trade dates
  targetSectorWeights: Record<string, number>;
  customHolidays: string[]; // YYYY-MM-DD
}

export interface AccountData {
  profile: AccountProfile;
  portfolio: Holding[];
  waccData: Record<string, number>;
  lots: PurchaseLot[];
  transactions: TransactionRecord[]; // typed in by the user
  history: HistoryEntry[];
  tradePrices: Record<string, TradePrice>; // by HistoryEntry id
  ipoApplications: IpoApplication[];
  openIssues: OpenIssue[];
  portfolioGoal: number;
  priceAlerts: PriceAlert[];
  scriptNotes: Record<string, string>;
  bonusShares: Record<string, number>;
  netWorthHistory: NetWorthPoint[];
  watchlist: WatchlistItem[];
  vedicProfile: VedicProfile;
  lastUpdated: string | null;
}

export interface GlobalAppState {
  schemaVersion: number;
  activeUserKey: string;
  profiles: Record<string, AccountProfile>;
  settings: UserSettings;
  marketCache: MarketDataCache | null;
  corporateActions: CorporateAction[];
  lastCorporateUpdate: string | null;
  notifiedActionsByUser: Record<string, string[]>;
  scripDirectory: Record<string, { sector: string; companyName?: string; nepseId?: number }>;
  lastDirectoryUpdate: string | null;
  changelogSeenVersion?: string;
}

export interface BackupEnvelopeV2 {
  format: 'meroshare-analytics-backup';
  schemaVersion: 2;
  appVersion: string;
  exportedAt: string;
  encrypted: boolean;
  payload?: {
    settings: UserSettings;
    profiles: Record<string, AccountProfile>;
    accounts: Record<string, AccountData>;
  };
  crypto?: {
    alg: 'AES-GCM';
    kdf: 'PBKDF2';
    hash: 'SHA-256';
    iterations: number;
    saltB64: string;
    ivB64: string;
    ciphertextB64: string;
  };
}

export interface SyncProgress {
  step: 'auth' | 'portfolio' | 'wacc' | 'lots' | 'asba' | 'market' | 'saving' | 'done' | 'error';
  message: string;
  percent: number;
  method?: 'api' | 'dom';
}

export interface DiagnosticsSnapshot {
  appVersion: string;
  userAgent: string;
  timestamp: string;
  profileCount: number;
  activeAccountHoldingsCount: number;
  missingWaccCount: number;
  lastSyncAt: string | null;
  marketCacheSource: string | null;
  marketCacheAt: string | null;
  corporateActionsCount: number;
  lastCorporateUpdate: string | null;
  hasOptionalHostPermissions: boolean;
  settingsSummary: Pick<
    UserSettings,
    'theme' | 'numberFormat' | 'enableVedicTab' | 'notifyPriceAlerts' | 'notifyCorporateActions'
  >;
}
