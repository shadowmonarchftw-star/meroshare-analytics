import { sendRuntimeMessage } from '../shared/browser';
import { ALLOWED_MEROSHARE_API_PREFIX, resolveSector } from '../shared/constants';
import { getKathmanduDateParts } from '../shared/marketHours';
import type { Holding, IpoApplication, OpenIssue } from '../shared/types';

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

/** Reads a reply, or throws the reason it is unusable. Account numbers never end up in the message. */
function parseReply<T>(status: number, text: string): T {
  // The firewall answers with an HTML page and status 200
  if (text.includes('Request Rejected')) throw new Error("blocked by Mero Share's firewall");
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    data = undefined;
  }
  if (status >= 200 && status < 300 && data !== undefined) return data as T;
  const message = (data as { message?: unknown } | undefined)?.message;
  const detail = typeof message === 'string' ? `, ${message.replace(/\d{6,}/g, '[number]').slice(0, 120)}` : '';
  throw new Error(`HTTP ${status}${detail || (data === undefined ? ', not JSON' : '')}`);
}

export const reasonOf = (err: unknown): string =>
  err instanceof Error ? err.message : 'unknown error';

/** `endpoint` is the path below /api/, spelled exactly as Mero Share's own site calls it. */
export async function callMeroShareApi<T = Record<string, unknown>>(
  endpoint: string,
  options: { method?: 'GET' | 'POST'; payload?: Record<string, unknown> } = {}
): Promise<T> {
  const token = getMeroShareAuthToken();
  if (!token) {
    throw new Error('Not logged in to Mero Share or session expired.');
  }

  const cleanEndpoint = endpoint.replace(/^\/+/, '');
  const url = `${ALLOWED_MEROSHARE_API_PREFIX}${cleanEndpoint}`;
  const method = options.method ?? 'POST';
  const body = method === 'POST' ? JSON.stringify(options.payload ?? {}) : undefined;

  let directError: unknown;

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

      return parseReply<T>(resp.status, await resp.text());
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    directError = err; // Fall back to allowlisted background proxy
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

  // Without a reply through the proxy, the first attempt knows the reason best
  if (proxyRes?.status === undefined) {
    throw directError instanceof Error ? directError : new Error(proxyRes?.error || 'no reply');
  }
  return parseReply<T>(proxyRes.status, proxyRes.text ?? '');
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
    raw = await callMeroShareApi<Record<string, unknown>>('meroShare/ownDetail/', { method: 'GET' });
  } catch {
    try {
      raw = await callMeroShareApi<Record<string, unknown>>('meroShare/ownDetail/', {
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

  // meroShareView/myPortfolio/ expects `clientCode` from ownDetail (e.g. "13700" or DP prefix)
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
  let lastError: unknown;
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
        const res = await callMeroShareApi<Record<string, unknown>>('meroShareView/myPortfolio/', {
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
    } catch (err) {
      lastError = err; // Try next clientCode format
    }
  }

  if (lastError) throw lastError;
  return [];
}

const toNumber = (raw: unknown): number => {
  const n = parseFloat(String(raw ?? '').replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};

/** Mero Share mixes plain dates, zoned timestamps and epoch milliseconds. Returns a Kathmandu date. */
export function toKathmanduDate(raw: unknown): string | undefined {
  if (typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}/.test(raw) && !/T.*(Z|[+-]\d{2}:?\d{2})$/.test(raw)) {
    return raw.slice(0, 10);
  }
  const moment = new Date(typeof raw === 'number' ? raw : String(raw ?? ''));
  return Number.isNaN(moment.getTime()) ? undefined : getKathmanduDateParts(moment).dateStr;
}

/** Runs a few requests at a time, since Mero Share's firewall blocks bursts. A failed item gives null. */
async function mapGently<T, R>(items: T[], run: (item: T) => Promise<R>): Promise<Array<R | null>> {
  const results: Array<R | null> = new Array(items.length).fill(null);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await run(items[i]).catch(() => null);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  return results;
}

/** WACC of every scrip. */
export async function fetchWaccViaApi(boid: string): Promise<Record<string, number>> {
  const report = await callMeroShareApi('myPurchase/waccReport/', { payload: { demat: boid } });
  const rows = Array.isArray(report.waccReportResponse)
    ? (report.waccReportResponse as Array<Record<string, unknown>>)
    : [];
  const waccMap: Record<string, number> = {};
  for (const row of rows) {
    const symbol = String(row.scrip ?? '').trim().toUpperCase();
    const wacc = toNumber(row.averageBuyRate);
    if (symbol && wacc > 0) waccMap[symbol] = wacc;
  }
  return waccMap;
}

function normalizeIpoStatus(raw: string): IpoApplication['status'] {
  const s = raw.toLowerCase().replace(/_/g, ' ');
  if (s.includes('not allot') || s.includes('unallot')) return 'Not Allotted';
  if (s.includes('allot')) return 'Allotted';
  if (/reject|fail/.test(s)) return 'Rejected';
  if (/verif|success|approve/.test(s)) return 'Verified'; // the bank has blocked the money
  if (s.includes('pend') || s.includes('submit')) return 'Pending';
  return 'Unknown';
}

const isFinal = (a: IpoApplication): boolean =>
  a.appliedUnits > 0 && ['Allotted', 'Not Allotted', 'Rejected'].includes(a.status);

/** Units and results are only on each application's own page, so finished ones are not asked for again. */
async function withResult(app: IpoApplication, today: string): Promise<IpoApplication> {
  const detail = await callMeroShareApi(`meroShare/applicantForm/report/detail/${app.id}`, {
    method: 'GET',
  });
  const allottedUnits = toNumber(detail.receivedKitta);
  const appliedDate = toKathmanduDate(detail.appliedDate) ?? app.appliedDate;
  let status = normalizeIpoStatus(String(detail.statusName ?? ''));
  // Mero Share holds back the units until the result is published
  const published = detail.stageName !== 'ALLOTMENT_RESULT_UPLOADED';
  if (published && allottedUnits > 0) status = 'Allotted';
  const ageDays = appliedDate ? (Date.parse(today) - Date.parse(appliedDate)) / 86_400_000 : 0;
  // Banks release the money within weeks, so an old "blocked" status is just a missing result
  if ((status === 'Pending' || status === 'Verified') && ageDays > 60) status = 'Unknown';
  return {
    ...app,
    status,
    appliedDate,
    appliedUnits: toNumber(detail.appliedKitta),
    allottedUnits: published ? allottedUnits : 0,
    appliedAmount: toNumber(detail.amount),
  };
}

/** A list is null when it could not be read, and empty when Mero Share has nothing to show. */
export async function fetchAsbaDataViaApi(known: IpoApplication[] = []): Promise<{
  applications: IpoApplication[] | null;
  openIssues: OpenIssue[] | null;
  problems: string[];
}> {
  const problems: string[] = [];
  let applications: IpoApplication[] | null = null;
  let openIssues: OpenIssue[] | null = null;

  try {
    const issueRes = await callMeroShareApi<Record<string, unknown>>(
      'meroShare/companyShare/applicableIssue/',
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

    const list = (issueRes.object ?? issueRes.content) as Array<Record<string, unknown>>;
    if (Array.isArray(list)) {
      openIssues = [];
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
  } catch (err) {
    problems.push(`Open issues: ${reasonOf(err)}`);
  }

  try {
    const appRes = await callMeroShareApi<Record<string, unknown>>(
      'meroShare/applicantForm/active/search/',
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

    const list = (appRes.object ?? appRes.content) as Array<Record<string, unknown>>;
    if (Array.isArray(list)) {
      const finished = new Map(known.filter(isFinal).map((a) => [a.id, a]));
      const listed = list
        .filter((item) => item.applicantFormId && item.companyName)
        .map(
          (item): IpoApplication => ({
            id: String(item.applicantFormId),
            companyName: String(item.companyName).trim(),
            symbol: typeof item.scrip === 'string' ? item.scrip.toUpperCase() : undefined,
            shareType: String(item.shareTypeName ?? 'IPO'),
            appliedUnits: 0,
            allottedUnits: 0,
            appliedAmount: 0,
            status: 'Unknown',
          })
        );
      const today = getKathmanduDateParts().dateStr;
      let failed = 0;
      let failure = '';
      const results = await mapGently(listed, async (app) => {
        const done = finished.get(app.id);
        if (done) return done;
        try {
          // Once the firewall has refused, asking for the others only annoys it
          if (failure.includes('firewall')) throw new Error(failure);
          return await withResult(app, today);
        } catch (err) {
          failed++;
          failure = reasonOf(err);
          return app;
        }
      });
      applications = listed.map((app, i) => results[i] ?? app);
      if (failed > 0) problems.push(`Results of ${failed} of ${listed.length} IPOs: ${failure}`);
    }
  } catch (err) {
    problems.push(`IPO applications: ${reasonOf(err)}`);
  }

  return { applications, openIssues, problems };
}
