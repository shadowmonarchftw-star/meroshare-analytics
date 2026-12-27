import type { UserSettings } from './types';

export const SCHEMA_VERSION = 2;

export const ALLOWED_MEROSHARE_API_PREFIX = 'https://webbackend.cdsc.com.np/api/';

export const MARKET_MIRROR_URLS = [
  'https://fix-previous-ltp.vercel.app/ltp.json',
  'https://fixes.netlify.app/public/ltp.json',
  'https://fixes-5elg.onrender.com/ltp.json',
] as const;

export const SHARESANSAR_URLS = [
  { url: 'https://www.sharesansar.com/proposed-dividend', type: 'dividend' as const },
  { url: 'https://www.sharesansar.com/upcoming-issue', type: 'upcoming_right' as const },
  { url: 'https://www.sharesansar.com/existing-issues', type: 'existing_right' as const },
] as const;

export const OPTIONAL_DATA_ORIGINS = [
  'https://fix-previous-ltp.vercel.app/*',
  'https://fixes.netlify.app/*',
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

export const FALLBACK_SECTORS: Record<string, string> = {
  // Commercial Banks
  ADBL: 'Commercial Bank', CZBIL: 'Commercial Bank', EBL: 'Commercial Bank', GBIME: 'Commercial Bank',
  HBL: 'Commercial Bank', KBL: 'Commercial Bank', LSL: 'Commercial Bank', MBL: 'Commercial Bank',
  NABIL: 'Commercial Bank', NBL: 'Commercial Bank', NICA: 'Commercial Bank', NIMB: 'Commercial Bank',
  NMB: 'Commercial Bank', PCBL: 'Commercial Bank', PRVU: 'Commercial Bank', SANIMA: 'Commercial Bank',
  SBI: 'Commercial Bank', SBL: 'Commercial Bank', SCB: 'Commercial Bank',
  // Development Banks
  CORBL: 'Development Bank', EDBL: 'Development Bank', GBBL: 'Development Bank', GRDBL: 'Development Bank',
  JBBL: 'Development Bank', KRBL: 'Development Bank', KSBBL: 'Development Bank', LBBL: 'Development Bank',
  MDB: 'Development Bank', MLBL: 'Development Bank', MNBBL: 'Development Bank', NABBC: 'Development Bank',
  SADBL: 'Development Bank', SAPDBL: 'Development Bank', SHINE: 'Development Bank', SINDU: 'Development Bank',
  // Finance
  BFC: 'Finance', CFCL: 'Finance', GFCL: 'Finance', GMFIL: 'Finance', GUFL: 'Finance',
  ICFC: 'Finance', JFL: 'Finance', MFIL: 'Finance', MPFL: 'Finance', NFS: 'Finance',
  PFL: 'Finance', PROFL: 'Finance', RLFL: 'Finance', SFCL: 'Finance', SIFC: 'Finance',
  // Microfinance
  ACLBSL: 'Microfinance', ALBSL: 'Microfinance', ANLB: 'Microfinance', AVYAN: 'Microfinance',
  CBBL: 'Microfinance', CYCL: 'Microfinance', DDBL: 'Microfinance', DLBS: 'Microfinance',
  FMDBL: 'Microfinance', FOWAD: 'Microfinance', GBLBS: 'Microfinance', GILB: 'Microfinance',
  GLBSL: 'Microfinance', GMFBS: 'Microfinance', HLBSL: 'Microfinance', ILBS: 'Microfinance',
  JBLB: 'Microfinance', JSLBB: 'Microfinance', KMCDB: 'Microfinance', MATRI: 'Microfinance',
  MLBBL: 'Microfinance', MLBS: 'Microfinance', MLBSL: 'Microfinance', MSLB: 'Microfinance',
  NADEP: 'Microfinance', NESDO: 'Microfinance', NICLBSL: 'Microfinance', NMBMF: 'Microfinance',
  NMFBS: 'Microfinance', NMLBBL: 'Microfinance', NUBL: 'Microfinance', RSDC: 'Microfinance',
  SAMAJ: 'Microfinance', SHLB: 'Microfinance', SKBBL: 'Microfinance', SLBBL: 'Microfinance',
  SLBSL: 'Microfinance', SMATA: 'Microfinance', SMB: 'Microfinance', SMFBS: 'Microfinance',
  SMPDA: 'Microfinance', SWBBL: 'Microfinance', SWMF: 'Microfinance', ULBSL: 'Microfinance',
  UNLB: 'Microfinance', USLB: 'Microfinance', VLBS: 'Microfinance', WNLB: 'Microfinance',
  // Life Insurance
  ALICL: 'Life Insurance', CLI: 'Life Insurance', CREST: 'Life Insurance', GMLI: 'Life Insurance',
  HLI: 'Life Insurance', ILI: 'Life Insurance', LICN: 'Life Insurance', NLIC: 'Life Insurance',
  NLICL: 'Life Insurance', PMLI: 'Life Insurance', RNLI: 'Life Insurance', SJLIC: 'Life Insurance',
  SNLI: 'Life Insurance', SRLI: 'Life Insurance',
  // Non-Life Insurance
  HEI: 'Non-Life Insurance', IGI: 'Non-Life Insurance', NICL: 'Non-Life Insurance',
  NIL: 'Non-Life Insurance', NLG: 'Non-Life Insurance', NMIC: 'Non-Life Insurance',
  PRIN: 'Non-Life Insurance', RBCL: 'Non-Life Insurance', SALICO: 'Non-Life Insurance',
  SGIC: 'Non-Life Insurance', SICL: 'Non-Life Insurance', SPIL: 'Non-Life Insurance',
  UAIL: 'Non-Life Insurance',
  // Hydropower
  AHPC: 'Hydropower', AKJCL: 'Hydropower', AKPL: 'Hydropower', API: 'Hydropower',
  BARUN: 'Hydropower', BEDC: 'Hydropower', BGWT: 'Hydropower', BHDC: 'Hydropower',
  BHL: 'Hydropower', BHPL: 'Hydropower', BNHC: 'Hydropower', BPCL: 'Hydropower',
  CHCL: 'Hydropower', CHL: 'Hydropower', CKHL: 'Hydropower', DHPL: 'Hydropower',
  DOLTI: 'Hydropower', DORDI: 'Hydropower', EHPL: 'Hydropower', GHL: 'Hydropower',
  GLH: 'Hydropower', GVL: 'Hydropower', HDHPC: 'Hydropower', HHL: 'Hydropower',
  HPPL: 'Hydropower', HURJA: 'Hydropower', IHL: 'Hydropower', JOSHI: 'Hydropower',
  KKHC: 'Hydropower', KPCL: 'Hydropower', LEC: 'Hydropower', MAKAR: 'Hydropower',
  MANDU: 'Hydropower', MBJC: 'Hydropower', MCHL: 'Hydropower', MEHL: 'Hydropower',
  MEL: 'Hydropower', MEN: 'Hydropower', MHCL: 'Hydropower', MHL: 'Hydropower',
  MHNL: 'Hydropower', MKCL: 'Hydropower', MKHC: 'Hydropower', MKHL: 'Hydropower',
  MKJC: 'Hydropower', MMKJL: 'Hydropower', MSHL: 'Hydropower', NGPL: 'Hydropower',
  NHDL: 'Hydropower', NHPC: 'Hydropower', NYADI: 'Hydropower', PHCL: 'Hydropower',
  PMHPL: 'Hydropower', PPCL: 'Hydropower', PPL: 'Hydropower', RADHI: 'Hydropower',
  RAWA: 'Hydropower', RFPL: 'Hydropower', RHGCL: 'Hydropower', RHPL: 'Hydropower',
  RIDI: 'Hydropower', RURU: 'Hydropower', SAHAS: 'Hydropower', SGHC: 'Hydropower',
  SHEL: 'Hydropower', SHPC: 'Hydropower', SIKLES: 'Hydropower', SJCL: 'Hydropower',
  SMH: 'Hydropower', SMHL: 'Hydropower', SMJC: 'Hydropower', SPC: 'Hydropower',
  SPDL: 'Hydropower', SPHL: 'Hydropower', SPL: 'Hydropower', SSHL: 'Hydropower',
  TAMOR: 'Hydropower', TPC: 'Hydropower', TSHL: 'Hydropower', TVCL: 'Hydropower',
  UHEWA: 'Hydropower', ULHC: 'Hydropower', UMHL: 'Hydropower', UMRH: 'Hydropower',
  UNHPL: 'Hydropower', UPCL: 'Hydropower', UPPER: 'Hydropower', USHEC: 'Hydropower',
  USHL: 'Hydropower', VLUCL: 'Hydropower',
  // Hotels & Tourism
  CGH: 'Hotels', CITY: 'Hotels', KDL: 'Hotels', OHL: 'Hotels', SHL: 'Hotels', TRH: 'Hotels',
  // Manufacturing & Processing
  BNL: 'Manufacturing', BNT: 'Manufacturing', GCIL: 'Manufacturing', HDL: 'Manufacturing',
  NLO: 'Manufacturing', OMPL: 'Manufacturing', SARBTM: 'Manufacturing', SHIVM: 'Manufacturing',
  SONA: 'Manufacturing', UNL: 'Manufacturing',
  // Trading
  BBC: 'Trading', STC: 'Trading',
  // Telecom & Others
  HRL: 'Others', MKCL_OTHER: 'Others', NRIC: 'Others', NRM: 'Others', NTC: 'Telecom',
  NWCL: 'Others',
  // Investment
  CHDC: 'Investment', CIT: 'Investment', ENL: 'Investment', HATHY: 'Investment',
  HIDCL: 'Investment', NIFRA: 'Investment', NRN: 'Investment',
};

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
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim() && c.trim().toLowerCase() !== 'others') {
      return normalizeSectorLabel(c.trim());
    }
  }
  const dirEntry = directory?.[cleanSym];
  if (dirEntry?.sector) return normalizeSectorLabel(dirEntry.sector);
  if (FALLBACK_SECTORS[cleanSym]) return FALLBACK_SECTORS[cleanSym];

  const inst = inferInstrumentType(cleanSym);
  if (inst === 'Mutual Fund') return 'Mutual Fund';
  if (inst === 'Debenture') return 'Debenture';
  if (inst === 'Promoter') {
    const base = cleanSym.replace(/PO$|P$/, '');
    if (FALLBACK_SECTORS[base]) return FALLBACK_SECTORS[base];
  }
  return 'Others';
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
