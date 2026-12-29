import { PAR_VALUE_OVERRIDES, PROMOTER_SHARES, SCRIP_SECTORS } from './scripReference';
import type { UserSettings } from './types';

export const SCHEMA_VERSION = 2;

export const ALLOWED_MEROSHARE_API_PREFIX = 'https://webbackend.cdsc.com.np/api/';

/** Primary price source: real LTP, previous close and NEPSE index for every traded scrip. */
export const LIVE_MARKET_URL = 'https://www.sharesansar.com/live-trading';

/** Fallback only: these mirrors publish the previous close, NOT a live price. */
export const PREVIOUS_CLOSE_MIRROR_URLS = [
  'https://fix-previous-ltp.vercel.app/ltp.json',
  'https://fixes-5elg.onrender.com/ltp.json',
] as const;

export const SHARESANSAR_BASE_URL = 'https://www.sharesansar.com';

export const OPTIONAL_DATA_ORIGINS = [
  'https://fix-previous-ltp.vercel.app/*',
  'https://fixes-5elg.onrender.com/*',
  'https://www.sharesansar.com/*',
];

export const DEFAULT_SETTINGS: UserSettings = {
  theme: 'dark',
  numberFormat: 'nepali',
  defaultInvestorType: 'individual_short',
  brokerNumber: null,
  concentrationThresholdPct: 15,
  sectorConcentrationThresholdPct: 40,
  notifyPriceAlerts: true,
  notifyCorporateActions: true,
  notifyCircuitAlerts: true,
  enableVedicTab: false,
  enableBadgeTicker: true,
  estimatePrices: false,
  targetSectorWeights: {},
  customHolidays: [],
};

export const SECTOR_COLORS: Record<string, string> = {
  'Commercial Bank': '#3b82f6',
  'Development Bank': '#6366f1',
  Finance: '#8b5cf6',
  Microfinance: '#a855f7',
  'Life Insurance': '#ec4899',
  'Non-Life Insurance': '#f43f5e',
  Hydropower: '#14b8a6',
  Hotels: '#f59e0b',
  Manufacturing: '#84cc16',
  Trading: '#06b6d4',
  Telecom: '#0ea5e9',
  Investment: '#0284c7',
  'Mutual Fund': '#10b981',
  Debenture: '#64748b',
  Others: '#94a3b8',
};

export interface ResearchVendor {
  key: string;
  name: string;
  buildUrl: (symbol: string, nepseId?: number) => string;
}

export const RESEARCH_VENDORS: ResearchVendor[] = [
  {
    key: 'nepsense',
    name: 'Nepsense Chart',
    buildUrl: (symbol) => `https://nepsense.com/charts/${encodeURIComponent(symbol)}`,
  },
  {
    key: 'nepalstock',
    name: 'NEPSE Official',
    buildUrl: (symbol, nepseId) =>
      nepseId
        ? `https://www.nepalstock.com.np/company/detail/${nepseId}`
        : `https://www.nepalstock.com.np/company?symbol=${encodeURIComponent(symbol)}`,
  },
  {
    key: 'sharesansar',
    name: 'ShareSansar',
    buildUrl: (symbol) => `https://www.sharesansar.com/company/${encodeURIComponent(symbol)}`,
  },
  {
    key: 'nepsealpha',
    name: 'NepseAlpha',
    buildUrl: (symbol) => `https://nepsealpha.com/stocks/${encodeURIComponent(symbol)}/info`,
  },
  {
    key: 'chukul',
    name: 'Chukul',
    buildUrl: (symbol) => `https://chukul.com/stock-profile?symbol=${encodeURIComponent(symbol)}`,
  },
];

export function buildBrokerTmsUrl(brokerNumber: number | null): string | null {
  if (!brokerNumber || !Number.isInteger(brokerNumber) || brokerNumber < 1 || brokerNumber > 200) {
    return null;
  }
  const padded = brokerNumber < 10 ? `0${brokerNumber}` : `${brokerNumber}`;
  return `https://tms${padded}.nepsetms.com.np/tms/me/memberclientorderentry`;
}

export const FALLBACK_NEPSE_IDS: Record<string, number> = {
  ADBL: 397, AHPC: 360, AKPL: 2757, API: 697, BARUN: 686, BBC: 156, BFC: 227,
  BNL: 195, BNT: 213, BPCL: 153, CBBL: 164, CFCL: 245, CGH: 2917, CHCL: 154,
  CHDC: 3946, CIT: 210, CLI: 9209, CORBL: 450, CZBIL: 348, DDBL: 163, EBL: 137,
  EDBL: 274, FMDBL: 490, FOWAD: 2758, GBBL: 417, GBIME: 341, GCIL: 9193, GFCL: 232,
  GMFIL: 263, GUFL: 204, HATHY: 9213, HBL: 134, HDL: 235, HEI: 179, HIDCL: 2742,
  HLI: 393, HRL: 9234, ICFC: 273, IGI: 186, ILI: 9184, JBBL: 418, JFL: 250,
  KBL: 142, KDL: 9151, KSBBL: 459, LBBL: 358, LICN: 188, MBL: 140, MDB: 371,
  MFIL: 516, MLBL: 401, MNBBL: 474, MPFL: 471, NABIL: 131, NBL: 517, NFS: 194,
  NHPC: 152, NICA: 139, NICL: 176, NIFRA: 2919, NIL: 183, NIMB: 132, NLG: 559,
  NLIC: 187, NLICL: 178, NMB: 238, NRIC: 2881, NRN: 2898, NTC: 307, NUBL: 163,
  OHL: 149, PCBL: 357, PFL: 236, PMLI: 2915, PRIN: 184, PROFL: 338, PRVU: 255,
  RADHI: 2776, RBCL: 177, RIDI: 610, RLFL: 587, RNLI: 9199, RSDC: 2748, RURU: 2935,
  SADBL: 472, SAHAS: 8021, SALICO: 185, SANIMA: 171, SARBTM: 9242, SBI: 135, SBL: 145,
  SCB: 133, SFCL: 256, SGIC: 2908, SHINE: 473, SHIVM: 2809, SHL: 147, SHPC: 591,
  SICL: 192, SIFC: 244, SINDU: 561, SJLIC: 403, SKBBL: 574, SLBBL: 545, SNLI: 9201,
  SONA: 9216, SPIL: 182, SRLI: 5982, STC: 155, SWBBL: 268, TRH: 148, UAIL: 180,
  UNL: 219, UPCL: 2810, UPPER: 2792,
};

export function inferInstrumentType(
  symbol: string
): 'Equity' | 'Promoter' | 'Mutual Fund' | 'Debenture' | 'Other' {
  const s = symbol.trim().toUpperCase();
  if (!s) return 'Other';
  // The reference list wins over name patterns: NMBMF and SWMF are microfinance equities, not funds
  const knownSector = SCRIP_SECTORS[s];
  if (knownSector === 'Mutual Fund' || knownSector === 'Debenture') return knownSector;
  if (knownSector) return 'Equity';
  if (PROMOTER_SHARES.has(s)) return 'Promoter';
  // Debentures typically end in 2-digit maturity year or D84/D86/BD87/SBD87 etc.
  if (/(?:D|BD|LD|SB|CD)\d{2,4}$/.test(s) || /\d{2}\/\d{2}/.test(s)) return 'Debenture';
  // Promoter shares often end in P or PO (except standard symbols like API, BPCL, etc.)
  if (s.endsWith('PO') || /^[A-Z]{4,}P$/.test(s)) return 'Promoter';
  // Mutual funds commonly end in F, MF, BF, EF, GF, SF, VF or contain digit+F (e.g. NIBSF2, SEF, NBF2)
  if (/(?:MF|SF|BF|EF|GF|VF|CF)\d?$/.test(s) || /^[A-Z]{2,5}F\d$/.test(s)) return 'Mutual Fund';
  return 'Equity';
}

export function resolveSector(
  symbol: string,
  candidates: Array<string | undefined | null>,
  directory?: Record<string, { sector: string }>
): string {
  const cleanSym = symbol.trim().toUpperCase();
  if (SCRIP_SECTORS[cleanSym]) return SCRIP_SECTORS[cleanSym];

  const inst = inferInstrumentType(cleanSym);
  if (inst === 'Promoter') {
    const baseSector = SCRIP_SECTORS[cleanSym.replace(/PO$|P$/, '')];
    if (baseSector) return baseSector;
  }

  for (const c of candidates) {
    if (typeof c === 'string' && c.trim() && c.trim().toLowerCase() !== 'others') {
      return normalizeSectorLabel(c.trim());
    }
  }
  const dirEntry = directory?.[cleanSym];
  if (dirEntry?.sector) return normalizeSectorLabel(dirEntry.sector);

  if (inst === 'Mutual Fund') return 'Mutual Fund';
  if (inst === 'Debenture') return 'Debenture';
  return 'Others';
}

/** Face value per unit. Dividends are declared as a % of this, so funds (Rs. 10) differ from equity. */
export function getParValue(symbol: string): number {
  const s = symbol.trim().toUpperCase();
  if (PAR_VALUE_OVERRIDES[s]) return PAR_VALUE_OVERRIDES[s];
  const inst = inferInstrumentType(s);
  if (inst === 'Mutual Fund') return 10;
  if (inst === 'Debenture') return 1000;
  return 100;
}

export function normalizeSectorLabel(raw: string): string {
  const lower = raw.toLowerCase();
  if (lower.includes('commercial')) return 'Commercial Bank';
  if (lower.includes('development')) return 'Development Bank';
  if (lower.includes('microfinance')) return 'Microfinance';
  if (lower.includes('finance')) return 'Finance';
  if (lower.includes('non-life') || lower.includes('non life')) return 'Non-Life Insurance';
  if (lower.includes('life')) return 'Life Insurance';
  if (lower.includes('hydro')) return 'Hydropower';
  if (lower.includes('hotel')) return 'Hotels';
  if (lower.includes('manufactur')) return 'Manufacturing';
  if (lower.includes('trad')) return 'Trading';
  if (lower.includes('telecom')) return 'Telecom';
  if (lower.includes('invest')) return 'Investment';
  if (lower.includes('mutual')) return 'Mutual Fund';
  if (lower.includes('debenture') || lower.includes('bond')) return 'Debenture';
  return raw;
}
