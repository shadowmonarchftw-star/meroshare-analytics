import { sendRuntimeMessage } from '../shared/browser';
import { ALLOWED_MEROSHARE_API_PREFIX, resolveSector } from '../shared/constants';
import { getKathmanduDateParts } from '../shared/marketHours';
import type { Holding, IpoApplication, OpenIssue, PurchaseLot } from '../shared/types';

export function getMeroShareAuthToken(): string | null {
  try {
    return (
      sessionStorage.getItem('Authorization') ||
      sessionStorage.getItem('authorization') ||
      sessionStorage.getItem('token') ||
      sessionStorage.getItem('accessToken') ||
      localStorage.getItem('Authorization') ||
      localStorage.getItem('authorization') ||
      localStorage.getItem('token')
    );
  } catch {
    return null;
  }
}

export async function callMeroShareApi<T = Record<string, unknown>>(
  endpoint: string,
  options: { method?: 'GET' | 'POST'; payload?: Record<string, unknown> } = {}
): Promise<T> {
  const token = getMeroShareAuthToken();
  if (!token) {
    throw new Error('Not logged in to Mero Share or session expired.');
  }

  const cleanEndpoint = endpoint.replace(/^\/+/, '');
  const url = `${ALLOWED_MEROSHARE_API_PREFIX}meroShare/${cleanEndpoint}`;
  const method = options.method ?? 'POST';
  const body = method === 'POST' ? JSON.stringify(options.payload ?? {}) : undefined;

  // Attempt 1: Direct fetch inside MeroShare origin (carries browser session cleanly)
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const resp = await fetch(url, {
        method,
        headers: {
          Accept: 'application/json, text/plain, */*',
          Authorization: token,
          ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
        },
        body,
        signal: controller.signal,
      });

      if (resp.ok) {
        return (await resp.json()) as T;
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // Fall back to allowlisted background proxy
  }

  // Attempt 2: Background allowlisted proxy
  const proxyRes = await sendRuntimeMessage<{
    ok: boolean;
    status?: number;
    text?: string;
    error?: string;
  }>({
    type: 'FETCH_MEROSHARE',
    url,
    method,
    headers: { Authorization: token },
    body,
  });

  if (!proxyRes || !proxyRes.ok) {
    throw new Error(
      proxyRes?.error ||
        `MeroShare API HTTP ${proxyRes?.status ?? 'ERR'} on ${cleanEndpoint}`
    );
  }

  return JSON.parse(proxyRes.text || '{}') as T;
}

export interface OwnDetailResult {
  boid: string;
  clientCode: string; // MeroShare DP clientCode (distinct from 16-digit demat/BOID!)
  clientName?: string;
  dpName?: string;
  dob?: string;
}

export async function fetchOwnDetail(): Promise<OwnDetailResult | null> {
  let raw: Record<string, unknown> | null = null;
  try {
    raw = await callMeroShareApi<Record<string, unknown>>('ownDetail/', { method: 'GET' });
  } catch {
    try {
      raw = await callMeroShareApi<Record<string, unknown>>('ownDetail/', {
        method: 'POST',
        payload: {},
      });
    } catch {
      return null;
    }
  }

  if (!raw) return null;
  const obj = (raw.object && typeof raw.object === 'object'
    ? (raw.object as Record<string, unknown>)
    : raw) as Record<string, unknown>;

  const boid = String(obj.demat ?? obj.boid ?? '').trim();
  if (!/^\d{16}$/.test(boid)) return null;

  // MeroShare View/myPortfolio/ expects `clientCode` from ownDetail (e.g. "13700" or DP prefix)
  const rawClientCode = String(obj.clientCode ?? obj.dpCode ?? '').trim();
  const clientCode = rawClientCode || boid.slice(0, 8);

  const dobRaw = obj.dob ?? obj.dateOfBirth ?? obj.birthDate;
  const dob = typeof dobRaw === 'string' && dobRaw.trim() ? dobRaw.trim().slice(0, 10) : undefined;
  const clientName = typeof obj.name === 'string' ? obj.name.trim() : undefined;
  const dpName = typeof obj.dpName === 'string' ? obj.dpName.trim() : undefined;

  return { boid, clientCode, clientName, dpName, dob };
}

export async function fetchPortfolioViaApi(
  boid: string,
  clientCode?: string,
  scripDirectory?: Record<string, { sector: string }>
): Promise<Holding[]> {
  const ltpDate = getKathmanduDateParts().dateStr;
  const candidateCodes = Array.from(
    new Set([clientCode, boid.slice(0, 8), boid].filter((c): c is string => Boolean(c)))
  );

  for (const code of candidateCodes) {
    let page = 1;
    const size = 200;
    // Per attempt, so a failure on page 2 can never save page 1 as if it were the whole portfolio
    const results: Holding[] = [];

    try {
      while (page <= 20) {
        const res = await callMeroShareApi<Record<string, unknown>>('View/myPortfolio/', {
          method: 'POST',
          payload: {
            sortBy: 'script',
            demat: [boid],
            clientCode: code,
            page,
            size,
            sortAsc: true,
          },
        });

        const list = (res.meroShareMyPortfolio ?? res.content ?? []) as Array<
          Record<string, unknown>
        >;
        if (!Array.isArray(list) || list.length === 0) break;

        for (const p of list) {
          const symbol = String(p.script ?? p.scrip ?? '').trim().toUpperCase();
          const units = parseFloat(String(p.currentBalance ?? 0)) || 0;
          if (!symbol || units <= 0) continue;

          const ltp = parseFloat(String(p.lastTransactionPrice ?? 0)) || 0;
          const prevClose =
            parseFloat(String(p.previousClosingPrice ?? p.lastTransactionPrice ?? 0)) || ltp;
          const value = parseFloat(String(p.valueOfLastTransPrice ?? 0)) || units * ltp;
          const sector = resolveSector(
            symbol,
            [p.sector as string, p.sectorName as string, p.companyType as string],
            scripDirectory
          );

          results.push({
            symbol,
            companyName: typeof p.scriptDesc === 'string' ? p.scriptDesc.trim() : undefined,
            units,
            prevClose,
            ltp,
            value,
            cost: 0,
            investment: 0,
            gainLoss: 0,
            sector,
            ltpDate,
          });
        }

        if (list.length < size) break;
        page++;
      }

      if (results.length > 0) return results;
    } catch {
      // Try next clientCode format
    }
  }

  return [];
}

/**
 * Combines stored lots with a fresh sync. Synced lots for a scrip replace its earlier synced lots,
 * so a changed WACC no longer duplicates them; lots typed in by hand are always kept.
 */
export function mergeSyncedLots(existing: PurchaseLot[], synced: PurchaseLot[]): PurchaseLot[] {
  const refreshed = new Set(synced.map((l) => l.symbol));
  return [...existing.filter((l) => l.source === 'Manual' || !refreshed.has(l.symbol)), ...synced];
}

export async function fetchWaccAndLotsViaApi(
  boid: string,
  clientCode?: string
): Promise<{
  waccMap: Record<string, number>;
  lots: PurchaseLot[];
}> {
  const waccMap: Record<string, number> = {};
  const lots: PurchaseLot[] = [];
  const lotOccurrences = new Map<string, number>();
  const code = clientCode || boid.slice(0, 8);

  // Try MeroShare's primary WACC summary endpoint first, then myPurchase fallback
  const endpoints = [
    {
      path: 'myPurchase/myWacc/',
      buildPayload: (page: number, size: number) => ({
        demat: boid,
        clientCode: code,
        page,
        size,
        sortAsc: true,
      }),
    },
    {
      path: 'View/myPurchase/',
      buildPayload: (page: number, size: number) => ({
        demat: [boid],
        clientCode: code,
        page,
        size,
        sortAsc: true,
        searchSpec: [],
      }),
    },
  ];

  for (const ep of endpoints) {
    let page = 1;
    const size = 200;
    lots.length = 0;
    lotOccurrences.clear();
    try {
      while (page <= 25) {
        const res = await callMeroShareApi<Record<string, unknown>>(ep.path, {
          method: 'POST',
          payload: ep.buildPayload(page, size),
        });

        const list = (res.meroShareMyPurchase ?? res.object ?? res.content ?? []) as Array<
          Record<string, unknown>
        >;
        if (!Array.isArray(list) || list.length === 0) break;

        for (const item of list) {
          const sym = String(item.scrip ?? item.script ?? '').trim().toUpperCase();
          const rate =
            parseFloat(String(item.userWacc ?? item.wacc ?? item.waccRate ?? item.purchasePrice ?? 0)) ||
            0;
          if (sym && rate > 0) {
            waccMap[sym] = rate;
          }

          const qty =
            parseFloat(String(item.quantity ?? item.units ?? item.currentBalance ?? 0)) || 0;
          const rawDate = String(
            item.transactionDate ?? item.purchaseDate ?? item.createdDate ?? ''
          ).slice(0, 10);
          if (sym && qty > 0 && /^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
            // Two identical buys on one day are two lots. The rate is left out of the ID because
            // Mero Share reports the current WACC here, which changes with every later buy.
            const base = `${sym}_${rawDate}_${qty}`;
            const nth = (lotOccurrences.get(base) ?? 0) + 1;
            lotOccurrences.set(base, nth);
            lots.push({
              id: nth === 1 ? base : `${base}_${nth}`,
              symbol: sym,
              purchaseDate: rawDate,
              units: qty,
              rate, // 0 when Mero Share has no WACC for it
              source: 'Secondary',
            });
          }
        }

        if (list.length < size) break;
        page++;
      }

      if (Object.keys(waccMap).length > 0) break;
    } catch {
      // Half a lot list would replace complete stored lots, so drop it and try the next endpoint
      lots.length = 0;
    }
  }

  return { waccMap, lots };
}

function normalizeIpoStatus(raw: string): IpoApplication['status'] {
  const s = raw.toLowerCase();
  if (s.includes('not allot') || s.includes('unallot')) return 'Not Allotted';
  if (s.includes('allot')) return 'Allotted';
  if (s.includes('reject') || s.includes('block failed')) return 'Rejected';
  if (s.includes('verif')) return 'Verified';
  if (s.includes('pend') || s.includes('submit')) return 'Pending';
  return 'Unknown';
}

export async function fetchAsbaDataViaApi(): Promise<{
  applications: IpoApplication[];
  openIssues: OpenIssue[];
}> {
  const applications: IpoApplication[] = [];
  const openIssues: OpenIssue[] = [];

  try {
    const issueRes = await callMeroShareApi<Record<string, unknown>>(
      'companyShare/applicableIssue/',
      {
        method: 'POST',
        payload: {
          filterFieldParams: [
            { key: 'companyIssue.companyISIN.script', alias: 'Scrip' },
            { key: 'companyIssue.companyISIN.company.name', alias: 'Company Name' },
          ],
          page: 1,
          size: 50,
          searchRoleViewConstants: 'VIEW_APPLICABLE_SHARE',
          filterDateParams: [],
        },
      }
    );

    const list = (issueRes.object ?? issueRes.content ?? []) as Array<Record<string, unknown>>;
    if (Array.isArray(list)) {
      for (const item of list) {
        const companyName = String(item.companyName ?? '').trim();
        if (!companyName) continue;
        openIssues.push({
          id: String(item.companyShareId ?? item.id ?? companyName),
          companyName,
          symbol: typeof item.scrip === 'string' ? item.scrip.toUpperCase() : undefined,
          shareType: String(item.shareTypeName ?? item.subGroup ?? 'IPO'),
          shareGroup: typeof item.shareGroupName === 'string' ? item.shareGroupName : undefined,
          issueOpenDate: typeof item.issueOpenDate === 'string' ? item.issueOpenDate : undefined,
          issueCloseDate: typeof item.issueCloseDate === 'string' ? item.issueCloseDate : undefined,
          minUnit: Number(item.minUnit) || undefined,
          maxUnit: Number(item.maxUnit) || undefined,
          shareValue: Number(item.shareValue) || 100,
        });
      }
    }
  } catch {
    // Non-fatal
  }

  try {
    const appRes = await callMeroShareApi<Record<string, unknown>>(
      'applicantForm/active/search/',
      {
        method: 'POST',
        payload: {
          filterFieldParams: [
            { key: 'companyShare.companyIssue.companyISIN.script', alias: 'Scrip' },
            { key: 'companyShare.companyIssue.companyISIN.company.name', alias: 'Company Name' },
          ],
          page: 1,
          size: 100,
          searchRoleViewConstants: 'VIEW_APPLICANT_FORM_COMPLETE',
          filterDateParams: [],
        },
      }
    );

    const list = (appRes.object ?? appRes.content ?? []) as Array<Record<string, unknown>>;
    if (Array.isArray(list)) {
      for (const item of list) {
        const companyName = String(item.companyName ?? '').trim();
        if (!companyName) continue;
        const statusName = String(item.statusName ?? item.meroshareRemark ?? '');
        const appliedUnits = Number(item.appliedKitta) || 0;
        const allottedUnits = Number(item.receivedKitta) || 0;
        const appliedAmount = Number(item.amount) || appliedUnits * 100;
        applications.push({
          id: String(item.applicantFormId ?? `${companyName}_${item.appliedDate ?? ''}`),
          companyName,
          symbol: typeof item.scrip === 'string' ? item.scrip.toUpperCase() : undefined,
          shareType: String(item.shareTypeName ?? 'IPO'),
          appliedUnits,
          allottedUnits,
          appliedAmount,
          status: allottedUnits > 0 ? 'Allotted' : normalizeIpoStatus(statusName),
          appliedDate:
            typeof item.appliedDate === 'string' ? item.appliedDate.slice(0, 10) : undefined,
        });
      }
    }
  } catch {
    // Non-fatal
  }

  return { applications, openIssues };
}
