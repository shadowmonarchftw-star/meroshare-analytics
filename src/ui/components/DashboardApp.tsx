import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type {
  AccountData,
  EnrichedHolding,
  GlobalAppState,
  PriceAlert,
  PurchaseLot,
  SyncProgress,
  TransactionRecord,
  UserSettings,
  VedicProfile,
  WatchlistItem,
} from '../../shared/types';
import {
  getAppVersion,
  hasHostPermissions,
  onStorageChanged,
  openExtensionPage,
  requestHostPermissions,
  sendRuntimeMessage,
} from '../../shared/browser';
import { buildBrokerTmsUrl, OPTIONAL_DATA_ORIGINS } from '../../shared/constants';
import {
  escapeHtml,
  formatCurrency,
  formatNumber,
  formatPercent,
  formatRelativeTime,
  maskText,
  sanitizeCsvCell,
} from '../../shared/format';
import { getKathmanduDateParts, getNepseMarketStatus } from '../../shared/marketHours';
import {
  computePortfolioMetrics,
  consolidateFamilyAccounts,
} from '../../finance/analytics';
import { computeHealthGrade, computePortfolioBreadth } from '../../finance/insights';
import { computeDaysToDate } from '../../finance/corporateMath';
import { buildHistoryLedger } from '../../finance/tradeHistory';
import {
  loadAllAccounts,
  loadGlobalState,
  saveAccountFields,
  saveSettings,
  setActiveUserKey,
  upsertProfile,
} from '../../storage/repository';
import { runSmartSync } from '../../sync/syncEngine';
import { EquityCurveChart } from './EquityCurveChart';
import { PortfolioHeatmap } from './PortfolioHeatmap';
import { CommandPalette } from './CommandPalette';
import { ScripDrawer } from './ScripDrawer';
import {
  ExitPlannerPanel,
  PositionSizingPanel,
  WaccSimulatorPanel,
} from './Simulators';
import { AlertsCenter } from './AlertsCenter';
import { CorporateIpoTab } from './CorporateIpoTab';
import { AnalyticsRiskTab } from './AnalyticsRiskTab';
import { VedicTab } from './VedicTab';
import { BackupSettingsModal } from './BackupSettingsModal';
import { Modal } from './Modal';
import { ToastStack, type ToastItem } from './Toast';
import { printHtmlDocument } from '../printReport';
import {
  IconClose,
  IconEye,
  IconEyeOff,
  IconSearch,
  IconSettings,
  IconSync,
} from './Icons';

type TabKey = 'overview' | 'holdings' | 'heatmap' | 'analytics' | 'corporate' | 'tools' | 'vedic';

type SortKey =
  | 'symbol'
  | 'sector'
  | 'units'
  | 'liveLtp'
  | 'dailyChangePct'
  | 'dailyPL'
  | 'cost'
  | 'investment'
  | 'liveValue'
  | 'weightPct'
  | 'liveGainLoss'
  | 'liveGainLossPct';

interface DashboardProps {
  mode: 'injected' | 'standalone';
  onExitInjected?: () => void;
}

const FAMILY_VIEW_KEY = '__ALL_FAMILY__';
/** The feeds are read page by page, which can outlast the default message timeout. */
const FEED_TIMEOUT_MS = 60_000;

/** Green or red for a known gain or loss, dim when the WACC is missing. */
function plClass(h: EnrichedHolding): string {
  if (h.costedUnits === 0) return 'ms-dim';
  return h.liveGainLoss >= 0 ? 'ms-pos' : 'ms-neg';
}

export function DashboardApp({ mode, onExitInjected }: DashboardProps) {
  const [globalState, setGlobalState] = useState<GlobalAppState | null>(null);
  const [accounts, setAccounts] = useState<AccountData[]>([]);
  const [selectedKey, setSelectedKey] = useState<string>('default');
  const [hasOptPerms, setHasOptPerms] = useState<boolean>(true);

  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [toolsSubTab, setToolsSubTab] = useState<'calculators' | 'alerts'>('calculators');
  const [hiddenNumbers, setHiddenNumbers] = useState(false);
  const [hiddenNames, setHiddenNames] = useState(false);

  const [search, setSearch] = useState('');
  const [sectorFilter, setSectorFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'profit' | 'loss' | 'zero_wacc' | 'circuit'
  >('all');
  const [sortCol, setSortCol] = useState<SortKey>('liveValue');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const [drawerSymbol, setDrawerSymbol] = useState<string | null>(null);
  const [alertSymbol, setAlertSymbol] = useState<string | undefined>(undefined);
  const [now, setNow] = useState(() => new Date());
  const [calcSymbol, setCalcSymbol] = useState<string | undefined>(undefined);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [goalDraft, setGoalDraft] = useState('');
  const [refreshingLtp, setRefreshingLtp] = useState(false);

  const [syncProgress, setSyncProgress] = useState<SyncProgress | null>(null);
  const syncAbortRef = useRef<AbortController | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toast = useCallback((message: string, kind: ToastItem['kind'] = 'info', ms = 3400) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, message, kind }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, ms);
  }, []);

  const reloadAll = useCallback(async () => {
    const [g, accs, perms] = await Promise.all([
      loadGlobalState(),
      loadAllAccounts(),
      hasHostPermissions(OPTIONAL_DATA_ORIGINS),
    ]);
    setGlobalState(g);
    setAccounts(accs);
    setHasOptPerms(perms);
    setSelectedKey((prev) => {
      if (prev === FAMILY_VIEW_KEY && accs.length > 1) return FAMILY_VIEW_KEY;
      if (accs.some((a) => a.profile.userKey === prev)) return prev;
      return accs.some((a) => a.profile.userKey === g.activeUserKey)
        ? g.activeUserKey
        : accs[0]?.profile.userKey ?? 'default';
    });
  }, []);

  useEffect(() => {
    reloadAll();
    return onStorageChanged(reloadAll);
  }, [reloadAll]);

  // Keeps the market countdown and the "x ago" labels moving
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const settings = globalState?.settings;
  const isFamilyView = selectedKey === FAMILY_VIEW_KEY && accounts.length > 1;
  const activeAccount = useMemo(
    () => accounts.find((a) => a.profile.userKey === selectedKey) ?? accounts[0] ?? null,
    [accounts, selectedKey]
  );

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
        return;
      }
      if (e.key === 'Escape') {
        setMenuOpen(false);
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // Inside Mero Share this app lives in a shadow root, where e.target is the host element and
      // not the field being typed in
      const target = e.composedPath()[0];
      if (target instanceof HTMLElement && target.closest('input, textarea, select')) return;

      if (e.key === '/') {
        e.preventDefault();
        setActiveTab('holdings');
        setTimeout(() => searchInputRef.current?.focus(), 30);
      } else if (e.key.toLowerCase() === 'h') {
        setHiddenNumbers((v) => !v);
      } else if (e.key.toLowerCase() === 'd' && settings) {
        const nextTheme = settings.theme === 'dark' ? 'light' : 'dark';
        saveSettings({ theme: nextTheme }).then(() => reloadAll());
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settings, reloadAll]);

  const marketData = globalState?.marketCache?.data ?? {};
  const marketStatus = useMemo(
    () => getNepseMarketStatus(now, settings?.customHolidays ?? []),
    [now, settings?.customHolidays]
  );

  const metrics = useMemo(() => {
    if (!settings) return null;
    if (isFamilyView) {
      const merged = consolidateFamilyAccounts(accounts);
      return computePortfolioMetrics({
        holdings: merged.holdings,
        marketData,
        bonusShares: merged.bonusShares,
        lots: merged.lots,
        settings,
        scripDirectory: globalState?.scripDirectory,
        accountBreakdownBySymbol: merged.accountBreakdownBySymbol,
        positionPartsBySymbol: merged.positionPartsBySymbol,
      });
    }
    return computePortfolioMetrics({
      holdings: activeAccount?.portfolio ?? [],
      marketData,
      bonusShares: activeAccount?.bonusShares ?? {},
      lots: activeAccount?.lots ?? [],
      settings,
      scripDirectory: globalState?.scripDirectory,
    });
  }, [settings, isFamilyView, accounts, activeAccount, marketData, globalState?.scripDirectory]);

  // Worked out per account, since cost and holding period belong to a single BOID
  const trades = useMemo(
    () =>
      (isFamilyView ? accounts : activeAccount ? [activeAccount] : []).flatMap((a) =>
        buildHistoryLedger({
          history: a.history,
          lots: a.lots,
          prices: a.tradePrices,
          manual: a.transactions,
          investorType: settings?.defaultInvestorType,
        })
      ),
    [isFamilyView, accounts, activeAccount, settings?.defaultInvestorType]
  );

  const breadth = useMemo(
    () => computePortfolioBreadth(metrics?.holdings ?? []),
    [metrics?.holdings]
  );

  const activeHistory = useMemo(() => {
    if (!isFamilyView) return activeAccount?.netWorthHistory ?? [];
    const byDate = new Map<
      string,
      { value: number; investment: number; unrealizedPL: number; nepseIndex?: number }
    >();
    for (const acc of accounts) {
      for (const pt of acc.netWorthHistory) {
        const cur = byDate.get(pt.date) ?? {
          value: 0,
          investment: 0,
          unrealizedPL: 0,
          nepseIndex: pt.nepseIndex,
        };
        cur.value += pt.value;
        cur.investment += pt.investment;
        cur.unrealizedPL += pt.unrealizedPL;
        if (pt.nepseIndex) cur.nepseIndex = pt.nepseIndex;
        byDate.set(pt.date, cur);
      }
    }
    return Array.from(byDate.entries())
      .map(([date, d]) => ({
        date,
        value: d.value,
        investment: d.investment,
        unrealizedPL: d.unrealizedPL,
        nepseIndex: d.nepseIndex,
      }))
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [isFamilyView, accounts, activeAccount]);

  const activeGoal = isFamilyView
    ? accounts.reduce((s, a) => s + (a.portfolioGoal || 0), 0)
    : activeAccount?.portfolioGoal || 5_000_000;

  const activeAlerts = isFamilyView
    ? accounts.flatMap((a) => a.priceAlerts)
    : activeAccount?.priceAlerts ?? [];

  const activeWatchlist = isFamilyView
    ? accounts.flatMap((a) => a.watchlist)
    : activeAccount?.watchlist ?? [];

  const activeIpos = isFamilyView
    ? accounts.flatMap((a) => a.ipoApplications)
    : activeAccount?.ipoApplications ?? [];

  const activeOpenIssues = activeAccount?.openIssues ?? [];
  const corporateActions = globalState?.corporateActions ?? [];

  // Actions on held scrips whose book is still open, or whose closure date is not announced
  const matchedCorporate = useMemo(() => {
    if (!metrics) return [];
    const held = new Set(metrics.holdings.map((h) => h.symbol));
    return corporateActions.filter(
      (a) => held.has(a.symbol.toUpperCase()) && (computeDaysToDate(a.bookClosure, now) ?? 0) >= 0
    );
  }, [metrics, corporateActions, now]);

  // Single quiet factual notice (only when there's an actual action needed)
  const urgentBookClosure = useMemo(() => {
    const items = matchedCorporate
      .map((a) => ({ action: a, days: computeDaysToDate(a.bookClosure) }))
      .filter((x) => x.days !== null && x.days >= 0 && x.days <= 7)
      .sort((a, b) => (a.days ?? 99) - (b.days ?? 99));
    return items[0] ?? null;
  }, [matchedCorporate]);

  const filteredHoldings = useMemo(() => {
    if (!metrics) return [];
    const q = search.trim().toLowerCase();
    const list = metrics.holdings.filter((h) => {
      if (q && !h.symbol.toLowerCase().includes(q) && !h.sector.toLowerCase().includes(q)) {
        return false;
      }
      if (sectorFilter !== 'all' && h.sector !== sectorFilter) return false;
      if (statusFilter === 'profit' && h.liveGainLoss <= 0) return false;
      if (statusFilter === 'loss' && h.liveGainLoss >= 0) return false;
      if (statusFilter === 'zero_wacc' && !h.hasMissingWacc) return false;
      if (statusFilter === 'circuit' && !h.isCircuitUp && !h.isCircuitDown) return false;
      return true;
    });

    list.sort((a, b) => {
      const av = a[sortCol];
      const bv = b[sortCol];
      if (typeof av === 'string' && typeof bv === 'string') {
        return sortDir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
      }
      return sortDir === 'asc' ? Number(av) - Number(bv) : Number(bv) - Number(av);
    });
    return list;
  }, [metrics, search, sectorFilter, statusFilter, sortCol, sortDir]);

  const filteredTotals = useMemo(() => {
    const units = filteredHoldings.reduce((s, h) => s + h.units, 0);
    const investment = filteredHoldings.reduce((s, h) => s + h.investment, 0);
    const liveValue = filteredHoldings.reduce((s, h) => s + h.liveValue, 0);
    const dailyPL = filteredHoldings.reduce((s, h) => s + h.dailyPL, 0);
    const gainLoss = filteredHoldings.reduce((s, h) => s + h.liveGainLoss, 0);
    const gainLossPct = investment > 0 ? (gainLoss / investment) * 100 : 0;
    return { units, investment, liveValue, dailyPL, gainLoss, gainLossPct };
  }, [filteredHoldings]);

  const toggleSort = (col: SortKey) => {
    if (sortCol === col) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortCol(col);
      setSortDir(col === 'symbol' || col === 'sector' ? 'asc' : 'desc');
    }
  };

  const handleSync = async () => {
    if (mode !== 'injected') {
      window.open('https://meroshare.cdsc.com.np/#/dashboard', '_blank', 'noopener,noreferrer');
      return;
    }
    const ctrl = new AbortController();
    syncAbortRef.current = ctrl;
    try {
      const res = await runSmartSync({
        onProgress: setSyncProgress,
        signal: ctrl.signal,
      });
      await reloadAll();
      toast(
        `Synced ${res.holdingsCount} holdings and ${res.historyCount} past transactions.`,
        'success'
      );
      // Left up long enough to read or screenshot
      if (res.problems.length > 0) toast(`Not read. ${res.problems.join('. ')}.`, 'info', 30_000);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Sync failed.', 'error');
    } finally {
      syncAbortRef.current = null;
      setTimeout(() => setSyncProgress(null), 700);
    }
  };

  const handleRefreshMarket = async () => {
    setRefreshingLtp(true);
    try {
      const res = await sendRuntimeMessage<{ ok?: boolean; updated?: boolean; source?: string }>({
        type: 'REFRESH_MARKET_DATA',
        force: true,
      }, FEED_TIMEOUT_MS);
      await reloadAll();
      if (res?.updated) toast(`Prices updated from ${res.source || 'the live feed'}.`, 'success');
      else toast('Could not reach the price feed. Showing the last saved prices.', 'info');
    } catch {
      toast('Could not reach the price feed. Showing the last saved prices.', 'error');
    } finally {
      setRefreshingLtp(false);
    }
  };

  const handleRefreshCorporate = async () => {
    try {
      const res = await sendRuntimeMessage<{ ok?: boolean; count?: number }>(
        { type: 'REFRESH_CORPORATE_ACTIONS', force: true },
        FEED_TIMEOUT_MS
      );
      await reloadAll();
      toast(`Checked ${res?.count ?? 0} dividends and right shares.`, 'info');
    } catch {
      toast('Could not reach ShareSansar. Try again in a minute.', 'error');
    }
  };

  const handleEnableFeeds = async () => {
    const granted = await requestHostPermissions(OPTIONAL_DATA_ORIGINS);
    if (granted) {
      setHasOptPerms(true);
      toast('Live market feeds enabled.', 'success');
      await Promise.all([handleRefreshMarket(), handleRefreshCorporate()]);
    }
  };

  const handleExportCsv = () => {
    if (!metrics) return;
    const headers = [
      'Symbol',
      'Sector',
      'Units',
      'Live LTP',
      'Day %',
      'Day P/L',
      'WACC',
      'Adj WACC',
      'Investment',
      'Live Value',
      'Unrealized P/L',
      'P/L %',
      'Weight %',
      'Net Walk-Away Value',
    ];
    const rows = metrics.holdings.map((h) => [
      sanitizeCsvCell(hiddenNames ? 'REDACTED' : h.symbol),
      sanitizeCsvCell(hiddenNames ? 'REDACTED' : h.sector),
      sanitizeCsvCell(hiddenNumbers ? '' : h.units),
      sanitizeCsvCell(hiddenNumbers ? '' : h.liveLtp.toFixed(2)),
      sanitizeCsvCell(h.dailyChangePct.toFixed(2)),
      sanitizeCsvCell(hiddenNumbers ? '' : Math.round(h.dailyPL)),
      sanitizeCsvCell(hiddenNumbers || !h.costedUnits ? '' : h.cost.toFixed(2)),
      sanitizeCsvCell(hiddenNumbers || !h.costedUnits ? '' : h.adjustedWacc.toFixed(2)),
      sanitizeCsvCell(hiddenNumbers || !h.costedUnits ? '' : Math.round(h.investment)),
      sanitizeCsvCell(hiddenNumbers ? '' : Math.round(h.liveValue)),
      sanitizeCsvCell(hiddenNumbers || !h.costedUnits ? '' : Math.round(h.liveGainLoss)),
      sanitizeCsvCell(hiddenNumbers || !h.costedUnits ? '' : h.liveGainLossPct.toFixed(2)),
      sanitizeCsvCell(h.weightPct.toFixed(2)),
      sanitizeCsvCell(hiddenNumbers ? '' : Math.round(h.netWalkAwayValue)),
    ]);

    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `MS_Portfolio_${getKathmanduDateParts().dateStr}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 500);
    toast('CSV exported.', 'success');
  };

  const handleExportPdf = () => {
    if (!metrics || !settings) return;
    const nf = settings.numberFormat;
    const dateStr = new Date().toLocaleString('en-NP', { dateStyle: 'full', timeStyle: 'short' });
    const rowsHtml = metrics.holdings
      .map(
        (h) => `<tr>
          <td><strong>${escapeHtml(maskText(h.symbol, hiddenNames))}</strong></td>
          <td>${escapeHtml(maskText(h.sector, hiddenNames))}</td>
          <td class="num">${hiddenNumbers ? '••••' : formatNumber(h.units, nf)}</td>
          <td class="num">${hiddenNumbers ? '••••' : h.liveLtp.toFixed(2)}</td>
          <td class="num">${hiddenNumbers ? '••••' : h.costedUnits ? h.cost.toFixed(2) : '—'}</td>
          <td class="num">${escapeHtml(formatCurrency(h.investment, nf, { hidden: hiddenNumbers }))}</td>
          <td class="num">${escapeHtml(formatCurrency(h.liveValue, nf, { hidden: hiddenNumbers }))}</td>
          <td class="num ${h.liveGainLoss >= 0 ? 'pos' : 'neg'}">${
            h.costedUnits
              ? `${escapeHtml(
                  formatCurrency(h.liveGainLoss, nf, { signed: true, hidden: hiddenNumbers })
                )} (${escapeHtml(formatPercent(h.liveGainLossPct, { hidden: hiddenNumbers }))})`
              : '—'
          }</td>
        </tr>`
      )
      .join('');

    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Portfolio Report</title>
    <style>
      body { font-family: -apple-system, BlinkMacSystemFont, "Inter", sans-serif; padding: 36px; color: #09090b; background: #fff; }
      h1 { margin: 0 0 4px; font-size: 1.5rem; font-weight: 600; letter-spacing: -0.03em; }
      .sub { color: #71717a; font-size: 0.82rem; margin-bottom: 24px; }
      .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; padding: 16px 0; border-top: 1px solid #e4e4e7; border-bottom: 1px solid #e4e4e7; margin-bottom: 24px; }
      .lbl { font-size: 0.72rem; color: #71717a; }
      .val { font-size: 1.15rem; font-weight: 600; margin-top: 4px; font-variant-numeric: tabular-nums; }
      .pos { color: #16a34a; } .neg { color: #dc2626; }
      table { width: 100%; border-collapse: collapse; font-size: 0.8rem; }
      th, td { padding: 8px 8px; border-bottom: 1px solid #e4e4e7; text-align: left; }
      th { font-size: 0.7rem; color: #71717a; font-weight: 500; }
      .num { text-align: right; font-variant-numeric: tabular-nums; }
    </style></head><body>
      <h1>Portfolio Report${isFamilyView ? ' — Family Consolidated' : ''}</h1>
      <div class="sub">${metrics.holdings.length} holdings · ${escapeHtml(dateStr)} · v${escapeHtml(getAppVersion())}</div>
      <div class="grid">
        <div><div class="lbl">Portfolio Value</div><div class="val">${escapeHtml(formatCurrency(metrics.totalValue, nf, { hidden: hiddenNumbers }))}</div></div>
        <div><div class="lbl">Invested</div><div class="val">${escapeHtml(formatCurrency(metrics.totalInvestment, nf, { hidden: hiddenNumbers }))}</div></div>
        <div><div class="lbl">Unrealized P/L</div><div class="val ${metrics.totalPL >= 0 ? 'pos' : 'neg'}">${escapeHtml(formatCurrency(metrics.totalPL, nf, { signed: true, hidden: hiddenNumbers }))} (${escapeHtml(formatPercent(metrics.totalPLPct, { hidden: hiddenNumbers }))})</div></div>
        <div><div class="lbl">Net Walk-Away</div><div class="val">${escapeHtml(formatCurrency(metrics.totalNetWalkAwayValue, nf, { hidden: hiddenNumbers }))}</div></div>
      </div>
      <table><thead><tr><th>Scrip</th><th>Sector</th><th class="num">Units</th><th class="num">LTP</th><th class="num">WACC</th><th class="num">Cost</th><th class="num">Value</th><th class="num">Return</th></tr></thead>
      <tbody>${rowsHtml}</tbody></table>
    </body></html>`;

    printHtmlDocument(html);
  };

  if (!globalState || !settings || !metrics) {
    return (
      <div className="ms-root" data-theme="dark">
        <div className="ms-shell" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <span style={{ color: 'var(--text-dim)', fontSize: '0.82rem' }}>Loading...</span>
        </div>
      </div>
    );
  }

  const nf = settings.numberFormat;
  const drawerHolding: EnrichedHolding | null =
    drawerSymbol ? metrics.holdings.find((h) => h.symbol === drawerSymbol) ?? null : null;

  const goalPct = activeGoal > 0 ? Math.min(100, (metrics.totalValue / activeGoal) * 100) : 0;
  const tmsUrl = buildBrokerTmsUrl(settings.brokerNumber);
  const healthGrade = computeHealthGrade(metrics.healthScore);

  const cache = globalState.marketCache;
  const isTodaysSession = !cache?.asOf || cache.asOf === marketStatus.kathmanduDateStr;
  const sessionLabel = isTodaysSession ? 'today' : `on ${cache?.asOf}`;
  // The family total is only as fresh as its least recently synced account
  const lastSynced = isFamilyView
    ? accounts.map((a) => a.lastUpdated).sort((a, b) => (a ?? '').localeCompare(b ?? ''))[0]
    : activeAccount?.lastUpdated;

  const saveAccount = async (partial: Partial<Omit<AccountData, 'profile'>>) => {
    if (!activeAccount || isFamilyView) return;
    await saveAccountFields(activeAccount.profile.userKey, partial);
    await reloadAll();
  };

  return (
    <div
      className="ms-root"
      data-theme={settings.theme}
      onClick={() => {
        if (menuOpen) setMenuOpen(false);
      }}
    >
      <div className="ms-shell">
        {/* Single Minimal 52px Top Navigation Bar */}
        <header className="ms-topbar">
          <div className="ms-topbar-inner">
            <div className="ms-brand">
              <span className="ms-brand-name">MeroShare</span>
              <span
                title={`${marketStatus.label} · ${marketStatus.kathmanduTimeStr} · ${marketStatus.countdownLabel}`}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: '0.73rem',
                  color: 'var(--text-dim)',
                }}
              >
                <span className={`ms-status-dot ${marketStatus.isOpen ? 'live' : ''}`} />
                <span className="ms-mono">{marketStatus.isOpen ? marketStatus.countdownLabel : 'Closed'}</span>
              </span>
              {accounts.length > 1 && (
                <select
                  className="ms-select"
                  style={{ height: 27, fontSize: '0.74rem', marginLeft: 4 }}
                  aria-label="Account"
                  value={selectedKey}
                  onChange={async (e) => {
                    const val = (e.target as HTMLSelectElement).value;
                    setSelectedKey(val);
                    if (val !== FAMILY_VIEW_KEY) {
                      await setActiveUserKey(val);
                      sendRuntimeMessage({ type: 'UPDATE_BADGE' }).catch(() => {});
                    }
                  }}
                >
                  <option value={FAMILY_VIEW_KEY}>All Family ({accounts.length})</option>
                  {accounts.map((a) => (
                    <option key={a.profile.userKey} value={a.profile.userKey}>
                      {a.profile.label}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <nav className="ms-nav" aria-label="Main navigation">
              <button
                type="button"
                className={`ms-nav-item ${activeTab === 'overview' ? 'active' : ''}`}
                onClick={() => setActiveTab('overview')}
              >
                Overview
              </button>
              <button
                type="button"
                className={`ms-nav-item ${activeTab === 'holdings' ? 'active' : ''}`}
                onClick={() => setActiveTab('holdings')}
              >
                Holdings <span className="ms-nav-count">{metrics.holdings.length}</span>
              </button>
              <button
                type="button"
                className={`ms-nav-item ${activeTab === 'heatmap' ? 'active' : ''}`}
                onClick={() => setActiveTab('heatmap')}
              >
                Heatmap
              </button>
              <button
                type="button"
                className={`ms-nav-item ${activeTab === 'analytics' ? 'active' : ''}`}
                onClick={() => setActiveTab('analytics')}
              >
                Analytics
              </button>
              <button
                type="button"
                className={`ms-nav-item ${activeTab === 'corporate' ? 'active' : ''}`}
                onClick={() => setActiveTab('corporate')}
              >
                Corporate
                {matchedCorporate.length > 0 && (
                  <span className="ms-nav-count">{matchedCorporate.length}</span>
                )}
              </button>
              <button
                type="button"
                className={`ms-nav-item ${activeTab === 'tools' ? 'active' : ''}`}
                onClick={() => setActiveTab('tools')}
              >
                Tools
              </button>
              {settings.enableVedicTab && (
                <button
                  type="button"
                  className={`ms-nav-item ${activeTab === 'vedic' ? 'active' : ''}`}
                  onClick={() => setActiveTab('vedic')}
                >
                  Vedic
                </button>
              )}
            </nav>

            <div className="ms-top-actions">
              <button
                type="button"
                className="ms-btn ghost"
                onClick={() => setCmdOpen(true)}
                title="Search or jump (Ctrl+K / Cmd+K)"
              >
                <IconSearch size={14} />
                <span className="ms-kbd ms-wide-only">⌘K</span>
              </button>

              <button
                type="button"
                className="ms-btn ghost icon-only"
                title="Toggle Privacy (H)"
                onClick={() => setHiddenNumbers((v) => !v)}
              >
                {hiddenNumbers ? <IconEyeOff size={15} /> : <IconEye size={15} />}
              </button>

              <button
                type="button"
                className="ms-btn primary"
                disabled={Boolean(syncProgress)}
                onClick={handleSync}
              >
                <IconSync size={13} className={syncProgress ? 'ms-spin' : ''} />
                {syncProgress ? 'Syncing' : mode === 'injected' ? 'Sync' : 'MeroShare'}
              </button>

              {/* Clean overflow menu for secondary actions */}
              <div className="ms-menu-wrap" onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  className="ms-btn icon-only"
                  aria-label="More options"
                  onClick={() => setMenuOpen((v) => !v)}
                >
                  <IconSettings size={15} />
                </button>
                {menuOpen && (
                  <div className="ms-menu-pop">
                    <button
                      type="button"
                      className="ms-menu-item"
                      disabled={refreshingLtp}
                      onClick={() => {
                        setMenuOpen(false);
                        handleRefreshMarket();
                      }}
                    >
                      <span>Refresh Live LTP</span>
                      <span className="ms-mono" style={{ fontSize: '0.68rem', color: 'var(--text-dim)' }}>
                        {formatRelativeTime(globalState.marketCache?.fetchedAt)}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="ms-menu-item"
                      onClick={async () => {
                        setMenuOpen(false);
                        await saveSettings({
                          theme: settings.theme === 'dark' ? 'light' : 'dark',
                        });
                        await reloadAll();
                      }}
                    >
                      <span>{settings.theme === 'dark' ? 'Switch to Light' : 'Switch to Dark'}</span>
                      <span className="ms-kbd">D</span>
                    </button>
                    <button
                      type="button"
                      className="ms-menu-item"
                      onClick={() => {
                        setMenuOpen(false);
                        setHiddenNames((v) => !v);
                      }}
                    >
                      <span>{hiddenNames ? 'Show Scrip Names' : 'Hide Scrip Names'}</span>
                    </button>
                    <div className="ms-menu-div" />
                    <button
                      type="button"
                      className="ms-menu-item"
                      onClick={() => {
                        setMenuOpen(false);
                        handleExportPdf();
                      }}
                    >
                      <span>Export PDF Report</span>
                    </button>
                    <button
                      type="button"
                      className="ms-menu-item"
                      onClick={() => {
                        setMenuOpen(false);
                        handleExportCsv();
                      }}
                    >
                      <span>Export CSV</span>
                    </button>
                    {mode === 'injected' && (
                      <button
                        type="button"
                        className="ms-menu-item"
                        onClick={() => {
                          setMenuOpen(false);
                          openExtensionPage('dashboard.html');
                        }}
                      >
                        <span>Open Standalone Tab</span>
                      </button>
                    )}
                    <div className="ms-menu-div" />
                    <button
                      type="button"
                      className="ms-menu-item"
                      onClick={() => {
                        setMenuOpen(false);
                        setSettingsOpen(true);
                      }}
                    >
                      <span>Settings & Backup</span>
                    </button>
                  </div>
                )}
              </div>

              {mode === 'injected' && onExitInjected && (
                <button
                  type="button"
                  className="ms-btn ghost icon-only"
                  title="Return to Mero Share"
                  onClick={onExitInjected}
                >
                  <IconClose size={15} />
                </button>
              )}
            </div>
          </div>
        </header>

        <main className="ms-container">
          {/* Quiet Sync Progress Bar (Overlay stays locked during DOM fallback so nothing flashes behind!) */}
          {syncProgress && (
            <div className="ms-notice">
              <div style={{ flex: 1 }}>
                <span>{syncProgress.message}</span>
                <div className="ms-progress-track">
                  <div className="ms-progress-fill" style={{ width: `${syncProgress.percent}%` }} />
                </div>
              </div>
              <button
                type="button"
                className="ms-btn sm"
                onClick={() => syncAbortRef.current?.abort()}
              >
                Cancel
              </button>
            </div>
          )}

          {/* Only render permission notice if browser genuinely revoked host access */}
          {!hasOptPerms && (
            <div className="ms-notice">
              <span>Live market LTP & ShareSansar host access is disabled.</span>
              <button type="button" className="ms-btn sm primary" onClick={handleEnableFeeds}>
                Enable Feeds
              </button>
            </div>
          )}

          {metrics.holdings.length === 0 && (
            <section className="ms-card ms-empty">
              <h1>No holdings here yet</h1>
              <ol>
                {mode === 'injected' ? (
                  <li>Press Sync. It reads your shares, WACC and IPO history from this Mero Share session.</li>
                ) : (
                  <>
                    <li>Open Mero Share and log in.</li>
                    <li>On its dashboard page, press Sync.</li>
                  </>
                )}
                <li>For family accounts, log in to each one and sync it once.</li>
              </ol>
              <button
                type="button"
                className="ms-btn primary"
                disabled={Boolean(syncProgress)}
                onClick={handleSync}
              >
                {mode === 'injected' ? 'Sync now' : 'Open Mero Share'}
              </button>
              <p>Your portfolio is stored only in this browser.</p>
            </section>
          )}

          {/* Portfolio summary */}
          {metrics.holdings.length > 0 && (
          <section className="ms-ledger-head" aria-label="Portfolio summary">
            <div>
              <p className="ms-ledger-label">
                <span>
                  {isFamilyView
                    ? `Family Portfolio (${accounts.length} accounts)`
                    : activeAccount?.profile.label || 'Portfolio'}
                </span>
                <span>·</span>
                <span>Synced {formatRelativeTime(lastSynced)}</span>
                {globalState.marketCache?.nepseIndex && (
                  <>
                    <span>·</span>
                    <span className="ms-mono">
                      NEPSE {globalState.marketCache.nepseIndex.value.toFixed(2)} (
                      {globalState.marketCache.nepseIndex.change >= 0 ? '+' : ''}
                      {globalState.marketCache.nepseIndex.changePct.toFixed(2)}%)
                    </span>
                  </>
                )}
              </p>

              <h1 className="ms-ledger-figure ms-num">
                {formatCurrency(metrics.totalValue, nf, { hidden: hiddenNumbers })}
              </h1>

              <div className="ms-ledger-sub ms-num">
                <span className={metrics.totalDayPL >= 0 ? 'ms-pos' : 'ms-neg'}>
                  <strong>
                    {formatCurrency(metrics.totalDayPL, nf, {
                      signed: true,
                      hidden: hiddenNumbers,
                    })}
                  </strong>{' '}
                  ({formatPercent(metrics.totalDayPLPct, { hidden: hiddenNumbers })}) {sessionLabel}
                </span>
                <span className="ms-sep">|</span>
                <span className={metrics.totalPL >= 0 ? 'ms-pos' : 'ms-neg'}>
                  {formatCurrency(metrics.totalPL, nf, { signed: true, hidden: hiddenNumbers })} (
                  {formatPercent(metrics.totalPLPct, { hidden: hiddenNumbers })}) all time
                </span>
                {breadth.total > 0 && (
                  <>
                    <span className="ms-sep">|</span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.76rem', color: 'var(--text-dim)' }}>
                      <span className="ms-pos">{breadth.advancers}↑</span>
                      <span className="ms-breadth-track">
                        <span style={{ width: `${(breadth.advancers / breadth.total) * 100}%`, background: 'var(--green)' }} />
                        <span style={{ width: `${(breadth.unchanged / breadth.total) * 100}%`, background: 'var(--text-dim)', opacity: 0.3 }} />
                        <span style={{ width: `${(breadth.decliners / breadth.total) * 100}%`, background: 'var(--red)' }} />
                      </span>
                      <span className="ms-neg">{breadth.decliners}↓</span>
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="ms-ledger-metrics ms-num">
              <div className="ms-ledger-stat">
                <div className="ms-ledger-stat-lbl">Invested</div>
                <div className="ms-ledger-stat-val">
                  {formatCurrency(metrics.totalInvestment, nf, { compact: true, hidden: hiddenNumbers })}
                </div>
                <div className="ms-ledger-stat-note">
                  {metrics.stocksInProfit}W · {metrics.stocksInLoss}L
                </div>
              </div>

              <div className="ms-ledger-stat">
                <div className="ms-ledger-stat-lbl">Net Walk-Away</div>
                <div className="ms-ledger-stat-val">
                  {formatCurrency(metrics.totalNetWalkAwayValue, nf, {
                    compact: true,
                    hidden: hiddenNumbers,
                  })}
                </div>
                <div className="ms-ledger-stat-note">After fees & CGT</div>
              </div>

              <div
                className="ms-ledger-stat clickable"
                onClick={() => setActiveTab('analytics')}
              >
                <div className="ms-ledger-stat-lbl">Portfolio Health</div>
                <div className="ms-ledger-stat-val">
                  {healthGrade} ({metrics.healthScore})
                </div>
                <div className="ms-ledger-stat-note">HHI {metrics.hhiIndex}</div>
              </div>

              <div
                className="ms-ledger-stat clickable"
                onClick={() => {
                  if (!isFamilyView) {
                    setGoalDraft(String(activeGoal));
                    setGoalModalOpen(true);
                  }
                }}
              >
                <div className="ms-ledger-stat-lbl">Goal</div>
                <div className="ms-ledger-stat-val">
                  {hiddenNumbers ? '••%' : `${goalPct.toFixed(1)}%`}
                </div>
                <div className="ms-ledger-stat-note">
                  {formatCurrency(activeGoal, nf, { compact: true, hidden: hiddenNumbers })}
                </div>
              </div>
            </div>
          </section>
          )}

          {metrics.holdings.length > 0 && cache?.closeOnly && (
            <div className="ms-notice">
              <span>
                <strong>Live prices are unavailable.</strong> Showing previous closing prices, so
                today's change may read as zero.
              </span>
              <button
                type="button"
                className="ms-btn sm"
                disabled={refreshingLtp}
                onClick={handleRefreshMarket}
              >
                Try again
              </button>
            </div>
          )}

          {/* Factual notices (only if actionable) */}
          {activeTab === 'overview' && metrics.missingWaccStocks.length > 0 && (
            <div className="ms-notice">
              <span>
                <strong>
                  {metrics.missingWaccStocks.length}{' '}
                  {metrics.missingWaccStocks.length === 1 ? 'scrip has' : 'scrips have'} no WACC
                </strong> (
                {metrics.missingWaccStocks
                  .slice(0, 5)
                  .map((s) => maskText(s.symbol, hiddenNames))
                  .join(', ')}
                {metrics.missingWaccStocks.length > 5 ? '…' : ''}). Left out of P/L
                until you complete My Purchase Source in Mero Share and sync again.
              </span>
              <button
                type="button"
                className="ms-btn sm"
                onClick={() => {
                  setStatusFilter('zero_wacc');
                  setActiveTab('holdings');
                }}
              >
                Filter
              </button>
            </div>
          )}
          {activeTab === 'overview' && urgentBookClosure && (
            <div className="ms-notice">
              <span>
                <strong>{maskText(urgentBookClosure.action.symbol, hiddenNames)}</strong> book
                closure {urgentBookClosure.days === 0 ? 'today' : `in ${urgentBookClosure.days}d`}
                {urgentBookClosure.action.type === 'Dividend'
                  ? ` (${urgentBookClosure.action.bonusPct ?? 0}% bonus, ${urgentBookClosure.action.cashPct ?? 0}% cash)`
                  : ` (${urgentBookClosure.action.ratio || 'Right share'})`}
                .
              </span>
              <button type="button" className="ms-btn sm" onClick={() => setActiveTab('corporate')}>
                View
              </button>
            </div>
          )}

          {/* TAB: OVERVIEW */}
          {activeTab === 'overview' && metrics.holdings.length > 0 && (
            <div>
              <EquityCurveChart
                history={activeHistory}
                currentValue={metrics.totalValue}
                currentInvestment={metrics.totalInvestment}
                numberFormat={nf}
                hidden={hiddenNumbers}
              />

              {/* Clean Stacked Sector Bar + Table (Zero Chunky Donut) */}
              {metrics.sectors.length > 0 && (
                <div className="ms-card" style={{ marginBottom: 20 }}>
                  <div className="ms-card-title">
                    <span>Sector Exposure</span>
                    <span style={{ fontSize: '0.73rem', color: 'var(--text-dim)', fontWeight: 400 }}>
                      {metrics.sectors.length} sectors · click row to filter
                    </span>
                  </div>

                  <div className="ms-sector-strip">
                    {metrics.sectors.map((s) => (
                      <div
                        key={s.sector}
                        title={`${s.sector}: ${s.weightPct.toFixed(1)}%`}
                        style={{
                          width: `${Math.max(1, s.weightPct)}%`,
                          background: s.color,
                          cursor: 'pointer',
                        }}
                        onClick={() => {
                          setSectorFilter(s.sector);
                          setActiveTab('holdings');
                        }}
                      />
                    ))}
                  </div>

                  <div className="ms-table-scroll">
                    <table className="ms-table">
                      <thead>
                        <tr>
                          <th>Sector</th>
                          <th className="num">Scrips</th>
                          <th className="num">Value</th>
                          <th className="num">Weight</th>
                          <th className="num">Today</th>
                          <th className="num">Total P/L</th>
                        </tr>
                      </thead>
                      <tbody>
                        {metrics.sectors.map((s) => (
                          <tr
                            key={s.sector}
                            className="clickable-row"
                            onClick={() => {
                              setSectorFilter(s.sector);
                              setActiveTab('holdings');
                            }}
                          >
                            <td>
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                                <span
                                  style={{
                                    width: 8,
                                    height: 8,
                                    borderRadius: 2,
                                    background: s.color,
                                  }}
                                />
                                <span>{maskText(s.sector, hiddenNames)}</span>
                              </span>
                            </td>
                            <td className="num ms-mono">{s.count}</td>
                            <td className="num ms-mono">
                              {formatCurrency(s.value, nf, { compact: true, hidden: hiddenNumbers })}
                            </td>
                            <td className="num ms-mono">
                              {hiddenNumbers ? '••%' : `${s.weightPct.toFixed(1)}%`}
                            </td>
                            <td
                              className={`num ms-mono ${
                                s.dailyPL > 0 ? 'ms-pos' : s.dailyPL < 0 ? 'ms-neg' : ''
                              }`}
                            >
                              {formatCurrency(s.dailyPL, nf, {
                                signed: true,
                                compact: true,
                                hidden: hiddenNumbers,
                              })}
                            </td>
                            <td className={`num ms-mono ${s.profit >= 0 ? 'ms-pos' : 'ms-neg'}`}>
                              {formatCurrency(s.profit, nf, {
                                signed: true,
                                compact: true,
                                hidden: hiddenNumbers,
                              })}{' '}
                              ({formatPercent(s.profitPct, { decimals: 1, hidden: hiddenNumbers })})
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Movers & Heavyweights */}
              <div className="ms-grid two">
                <div className="ms-card">
                  <div className="ms-card-title">{isTodaysSession ? "Today's Movers" : `Movers ${sessionLabel}`}</div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
                    <div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)', marginBottom: 8 }}>
                        Gainers
                      </div>
                      {metrics.dailyGainers.length === 0 ? (
                        <span style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>—</span>
                      ) : (
                        metrics.dailyGainers.map((h) => (
                          <div
                            key={h.symbol}
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              padding: '5px 0',
                              borderBottom: '1px solid var(--border)',
                              fontSize: '0.8rem',
                              cursor: 'pointer',
                            }}
                            onClick={() => setDrawerSymbol(h.symbol)}
                            className="ms-mono"
                          >
                            <span>{maskText(h.symbol, hiddenNames)}</span>
                            <span className="ms-pos">{formatPercent(h.dailyChangePct)}</span>
                          </div>
                        ))
                      )}
                    </div>
                    <div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)', marginBottom: 8 }}>
                        Losers
                      </div>
                      {metrics.dailyLosers.length === 0 ? (
                        <span style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>—</span>
                      ) : (
                        metrics.dailyLosers.map((h) => (
                          <div
                            key={h.symbol}
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              padding: '5px 0',
                              borderBottom: '1px solid var(--border)',
                              fontSize: '0.8rem',
                              cursor: 'pointer',
                            }}
                            onClick={() => setDrawerSymbol(h.symbol)}
                            className="ms-mono"
                          >
                            <span>{maskText(h.symbol, hiddenNames)}</span>
                            <span className="ms-neg">{formatPercent(h.dailyChangePct)}</span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>

                <div className="ms-card">
                  <div className="ms-card-title">
                    <span>Largest Positions</span>
                    <button
                      type="button"
                      className="ms-btn sm ghost"
                      onClick={() => setActiveTab('holdings')}
                    >
                      View all
                    </button>
                  </div>
                  {metrics.heavyweights.length === 0 ? (
                    <span style={{ fontSize: '0.8rem', color: 'var(--text-dim)' }}>
                      Click Sync while logged into Mero Share to load holdings.
                    </span>
                  ) : (
                    metrics.heavyweights.map((h) => (
                      <div
                        key={h.symbol}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '6px 0',
                          borderBottom: '1px solid var(--border)',
                          fontSize: '0.8rem',
                          cursor: 'pointer',
                        }}
                        onClick={() => setDrawerSymbol(h.symbol)}
                        className="ms-mono"
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <strong>{maskText(h.symbol, hiddenNames)}</strong>
                          <span style={{ color: 'var(--text-dim)', fontSize: '0.73rem' }}>
                            {hiddenNumbers ? '••%' : `${h.weightPct.toFixed(1)}%`}
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                          <span>{formatCurrency(h.liveValue, nf, { compact: true, hidden: hiddenNumbers })}</span>
                          <span
                            style={{ width: 64, textAlign: 'right' }}
                            className={plClass(h)}
                          >
                            {h.costedUnits
                              ? formatPercent(h.liveGainLossPct, { decimals: 1, hidden: hiddenNumbers })
                              : '—'}
                          </span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB: HOLDINGS */}
          {activeTab === 'holdings' && (
            <div>
              <div className="ms-filter-bar">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, flexWrap: 'wrap' }}>
                  <div className="ms-search-wrap">
                    <IconSearch size={14} />
                    <input
                      ref={searchInputRef}
                      className="ms-input"
                      placeholder="Filter symbol or sector…"
                      value={search}
                      onInput={(e) => setSearch((e.target as HTMLInputElement).value)}
                    />
                  </div>

                  <select
                    className="ms-select"
                    value={sectorFilter}
                    onChange={(e) => setSectorFilter((e.target as HTMLSelectElement).value)}
                  >
                    <option value="all">All sectors</option>
                    {metrics.sectors.map((s) => (
                      <option key={s.sector} value={s.sector}>
                        {maskText(s.sector, hiddenNames)} ({s.count})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="ms-seg">
                  {(
                    [
                      ['all', 'All'],
                      ['profit', 'Profit'],
                      ['loss', 'Loss'],
                      ['zero_wacc', 'No WACC'],
                      ['circuit', 'Circuit'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      className={statusFilter === key ? 'active' : ''}
                      onClick={() => setStatusFilter(key)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="ms-table-wrap">
                <div className="ms-table-scroll">
                  <table className="ms-table">
                    <thead>
                      <tr>
                        <th className="sortable" onClick={() => toggleSort('symbol')}>
                          Scrip {sortCol === 'symbol' ? (sortDir === 'asc' ? '↑' : '↓') : ''}
                        </th>
                        <th className="num sortable" onClick={() => toggleSort('units')}>
                          Units
                        </th>
                        <th className="num sortable" onClick={() => toggleSort('liveLtp')}>
                          LTP
                        </th>
                        <th className="num sortable" onClick={() => toggleSort('dailyPL')}>
                          Today
                        </th>
                        <th className="num sortable" onClick={() => toggleSort('cost')}>
                          WACC
                        </th>
                        <th className="num sortable" onClick={() => toggleSort('liveValue')}>
                          Value
                        </th>
                        <th className="num sortable" onClick={() => toggleSort('weightPct')}>
                          Wt %
                        </th>
                        <th className="num sortable" onClick={() => toggleSort('liveGainLoss')}>
                          P/L
                        </th>
                        <th className="num">Breakeven</th>
                        <th className="num" />
                      </tr>
                    </thead>
                    <tbody>
                      {filteredHoldings.length === 0 ? (
                        <tr>
                          <td colSpan={10} style={{ textAlign: 'center', padding: 36, color: 'var(--text-dim)' }}>
                            No holdings match your filter.{' '}
                            <button
                              type="button"
                              className="ms-btn sm"
                              style={{ marginLeft: 8 }}
                              onClick={() => {
                                setSearch('');
                                setSectorFilter('all');
                                setStatusFilter('all');
                              }}
                            >
                              Reset
                            </button>
                          </td>
                        </tr>
                      ) : (
                        filteredHoldings.map((h) => {
                          const corp = matchedCorporate.filter(
                            (c) => c.symbol.toUpperCase() === h.symbol
                          );
                          return (
                            <tr
                              key={h.symbol}
                              className="clickable-row"
                              onClick={() => setDrawerSymbol(h.symbol)}
                            >
                              <td>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                  <strong className="ms-mono">{maskText(h.symbol, hiddenNames)}</strong>
                                  {h.isCircuitUp && <span className="ms-badge green">+10%</span>}
                                  {h.isCircuitDown && <span className="ms-badge red">-10%</span>}
                                  {h.hasMissingWacc && <span className="ms-badge amber">No WACC</span>}
                                  {corp.slice(0, 1).map((c) => (
                                    <span key={c.id} className="ms-badge">
                                      {c.type === 'Dividend' ? 'DIV' : 'RIGHT'}
                                    </span>
                                  ))}
                                </div>
                                <div style={{ fontSize: '0.71rem', color: 'var(--text-dim)' }}>
                                  {maskText(h.sector, hiddenNames)}
                                </div>
                              </td>
                              <td className="num ms-mono">
                                {hiddenNumbers ? '••••' : formatNumber(h.units, nf)}
                                {h.pendingBonusUnits > 0 && (
                                  <div style={{ fontSize: '0.68rem', color: 'var(--text-dim)' }}>
                                    +{h.pendingBonusUnits}
                                  </div>
                                )}
                              </td>
                              <td className="num ms-mono">
                                {hiddenNumbers ? '••••' : h.liveLtp.toFixed(2)}
                              </td>
                              <td
                                className={`num ms-mono ${
                                  h.dailyPL > 0 ? 'ms-pos' : h.dailyPL < 0 ? 'ms-neg' : ''
                                }`}
                              >
                                <div>{formatPercent(h.dailyChangePct, { decimals: 2 })}</div>
                                <div style={{ fontSize: '0.69rem', opacity: 0.8 }}>
                                  {formatCurrency(h.dailyPL, nf, {
                                    signed: true,
                                    compact: true,
                                    hidden: hiddenNumbers,
                                  })}
                                </div>
                              </td>
                              <td className="num ms-mono" style={{ color: 'var(--text-muted)' }}>
                                {!h.costedUnits ? '—' : hiddenNumbers ? '•••' : h.cost.toFixed(2)}
                                {h.costedUnits > 0 && h.pendingBonusUnits > 0 && (
                                  <div style={{ fontSize: '0.68rem', color: 'var(--amber)' }}>
                                    {hiddenNumbers ? '•••' : h.adjustedWacc.toFixed(2)} adj
                                  </div>
                                )}
                              </td>
                              <td className="num ms-mono" style={{ fontWeight: 600 }}>
                                {formatCurrency(h.liveValue, nf, { hidden: hiddenNumbers })}
                              </td>
                              <td
                                className="num ms-mono"
                                style={{
                                  color:
                                    h.weightPct > settings.concentrationThresholdPct
                                      ? 'var(--amber)'
                                      : 'var(--text-muted)',
                                }}
                              >
                                {hiddenNumbers ? '••%' : `${h.weightPct.toFixed(1)}%`}
                              </td>
                              <td
                                className={`num ms-mono ${plClass(h)}`}
                              >
                                {h.costedUnits === 0 ? (
                                  '—'
                                ) : (
                                  <>
                                    <div style={{ fontWeight: 600 }}>
                                      {formatCurrency(h.liveGainLoss, nf, {
                                        signed: true,
                                        compact: true,
                                        hidden: hiddenNumbers,
                                      })}
                                    </div>
                                    <div style={{ fontSize: '0.69rem' }}>
                                      {formatPercent(h.liveGainLossPct, {
                                        decimals: 1,
                                        hidden: hiddenNumbers,
                                      })}
                                    </div>
                                  </>
                                )}
                              </td>
                              <td className="num ms-mono" style={{ color: 'var(--text-dim)', fontSize: '0.75rem' }}>
                                {h.liveGainLoss < 0
                                  ? hiddenNumbers
                                    ? '•••'
                                    : h.breakevenPrice.toFixed(1)
                                  : '—'}
                              </td>
                              <td className="num" onClick={(e) => e.stopPropagation()}>
                                <div className="ms-row-actions">
                                  <button
                                    type="button"
                                    className="ms-btn sm"
                                    onClick={() => {
                                      setCalcSymbol(h.symbol);
                                      setToolsSubTab('calculators');
                                      setActiveTab('tools');
                                    }}
                                  >
                                    Sim
                                  </button>
                                  {tmsUrl && (
                                    <a
                                      href={tmsUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="ms-btn sm"
                                    >
                                      TMS
                                    </a>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                    {filteredHoldings.length > 0 && (
                      <tfoot>
                        <tr className="ms-mono">
                          <td>Total ({filteredHoldings.length})</td>
                          <td className="num">
                            {hiddenNumbers ? '••••' : formatNumber(filteredTotals.units, nf)}
                          </td>
                          <td className="num">—</td>
                          <td
                            className={`num ${
                              filteredTotals.dailyPL >= 0 ? 'ms-pos' : 'ms-neg'
                            }`}
                          >
                            {formatCurrency(filteredTotals.dailyPL, nf, {
                              signed: true,
                              compact: true,
                              hidden: hiddenNumbers,
                            })}
                          </td>
                          <td className="num">—</td>
                          <td className="num">
                            {formatCurrency(filteredTotals.liveValue, nf, { hidden: hiddenNumbers })}
                          </td>
                          <td className="num">
                            {metrics.totalValue > 0
                              ? `${((filteredTotals.liveValue / metrics.totalValue) * 100).toFixed(1)}%`
                              : '0%'}
                          </td>
                          <td
                            className={`num ${
                              filteredTotals.gainLoss >= 0 ? 'ms-pos' : 'ms-neg'
                            }`}
                          >
                            {formatCurrency(filteredTotals.gainLoss, nf, {
                              signed: true,
                              compact: true,
                              hidden: hiddenNumbers,
                            })}{' '}
                            ({formatPercent(filteredTotals.gainLossPct, { decimals: 1, hidden: hiddenNumbers })})
                          </td>
                          <td colSpan={2} />
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB: HEATMAP */}
          {activeTab === 'heatmap' && (
            <PortfolioHeatmap
              holdings={metrics.holdings}
              numberFormat={nf}
              hiddenNumbers={hiddenNumbers}
              hiddenNames={hiddenNames}
              onSelectSymbol={(sym) => setDrawerSymbol(sym)}
            />
          )}

          {/* TAB: ANALYTICS */}
          {activeTab === 'analytics' && (
            <AnalyticsRiskTab
              metrics={metrics}
              lots={isFamilyView ? accounts.flatMap((a) => a.lots) : activeAccount?.lots ?? []}
              transactions={
                isFamilyView
                  ? accounts.flatMap((a) => a.transactions)
                  : activeAccount?.transactions ?? []
              }
              trades={trades}
              estimatePrices={settings.estimatePrices}
              onEstimatePrices={async () => {
                await saveSettings({ estimatePrices: true });
                await reloadAll();
                // Takes a few seconds per trading day; prices appear as they are saved
                sendRuntimeMessage({ type: 'PRICE_TRADES' }).catch(() => {});
                toast('Estimating prices. They will fill in over the next few minutes.', 'success');
              }}
              onSetTradePrice={async (id, price) => {
                await saveAccount({
                  tradePrices: {
                    ...activeAccount?.tradePrices,
                    [id]: { price, estimated: false },
                  },
                });
              }}
              waccData={isFamilyView ? {} : activeAccount?.waccData ?? {}}
              targetSectorWeights={settings.targetSectorWeights}
              portfolioGoal={activeGoal}
              investorType={settings.defaultInvestorType}
              numberFormat={nf}
              hiddenNumbers={hiddenNumbers}
              hiddenNames={hiddenNames}
              readOnlyFamilyMode={isFamilyView}
              onSaveTargetWeights={async (weights) => {
                await saveSettings({ targetSectorWeights: weights });
                await reloadAll();
                toast('Rebalance targets saved.', 'success');
              }}
              onAddTransaction={async (tx: TransactionRecord) => {
                await saveAccount({
                  transactions: [tx, ...(activeAccount?.transactions ?? [])],
                });
                toast(`Logged ${tx.type === 'SELL' ? 'sale' : 'dividend'} for ${tx.symbol}.`, 'success');
              }}
              onDeleteTransaction={async (id: string) => {
                await saveAccount({
                  transactions: (activeAccount?.transactions ?? []).filter((t) => t.id !== id),
                });
                toast('Entry removed.', 'info');
              }}
            />
          )}

          {/* TAB: CORPORATE & IPOS */}
          {activeTab === 'corporate' && (
            <CorporateIpoTab
              holdings={metrics.holdings}
              corporateActions={corporateActions}
              ipoApplications={activeIpos}
              openIssues={activeOpenIssues}
              numberFormat={nf}
              hiddenNumbers={hiddenNumbers}
              readOnlyFamilyMode={isFamilyView}
              onApplyPendingBonus={async (sym, units) => {
                const next = { ...(activeAccount?.bonusShares ?? {}), [sym]: units };
                await saveAccount({ bonusShares: next });
                toast(`Added +${units} pending bonus for ${sym}.`, 'success');
              }}
              onRefreshCorporate={handleRefreshCorporate}
            />
          )}

          {/* TAB: TOOLS (Calculators + Alerts & Watchlist) */}
          {activeTab === 'tools' && (
            <div>
              <div style={{ marginBottom: 18 }}>
                <div className="ms-seg">
                  <button
                    type="button"
                    className={toolsSubTab === 'calculators' ? 'active' : ''}
                    onClick={() => setToolsSubTab('calculators')}
                  >
                    Calculators (Exit, WACC, Sizing)
                  </button>
                  <button
                    type="button"
                    className={toolsSubTab === 'alerts' ? 'active' : ''}
                    onClick={() => setToolsSubTab('alerts')}
                  >
                    Price Alerts & Watchlist ({activeAlerts.filter((a) => !a.triggered).length})
                  </button>
                </div>
              </div>

              {toolsSubTab === 'calculators' ? (
                <div className="ms-grid three" key={calcSymbol}>
                  <ExitPlannerPanel
                    holdings={metrics.holdings}
                    initialSymbol={calcSymbol}
                    totalPortfolioValue={metrics.totalValue}
                    defaultInvestorType={settings.defaultInvestorType}
                    numberFormat={nf}
                    hidden={hiddenNumbers}
                  />
                  <WaccSimulatorPanel
                    holdings={metrics.holdings}
                    initialSymbol={calcSymbol}
                    numberFormat={nf}
                    hidden={hiddenNumbers}
                  />
                  <PositionSizingPanel
                    totalPortfolioValue={metrics.totalValue}
                    initialEntry={
                      calcSymbol
                        ? metrics.holdings.find((h) => h.symbol === calcSymbol)?.liveLtp
                        : undefined
                    }
                    numberFormat={nf}
                    hidden={hiddenNumbers}
                  />
                </div>
              ) : (
                <AlertsCenter
                  key={alertSymbol}
                  initialSymbol={alertSymbol}
                  alerts={activeAlerts}
                  watchlist={activeWatchlist}
                  marketData={marketData}
                  numberFormat={nf}
                  hiddenNumbers={hiddenNumbers}
                  readOnlyFamilyMode={isFamilyView}
                  onSaveAlerts={async (alerts: PriceAlert[]) => {
                    await saveAccount({ priceAlerts: alerts });
                    toast('Alerts updated.', 'success');
                  }}
                  onSaveWatchlist={async (watchlist: WatchlistItem[]) => {
                    await saveAccount({ watchlist });
                    toast('Watchlist updated.', 'success');
                  }}
                />
              )}
            </div>
          )}

          {/* TAB: OPT-IN VEDIC */}
          {activeTab === 'vedic' && settings.enableVedicTab && (
            <VedicTab
              profile={activeAccount?.vedicProfile ?? {}}
              holdings={metrics.holdings}
              hiddenNames={hiddenNames}
              readOnlyFamilyMode={isFamilyView}
              onSaveProfile={async (vedicProfile: VedicProfile) => {
                await saveAccount({ vedicProfile });
                toast('Birth chart updated.', 'success');
              }}
            />
          )}
        </main>
      </div>

      {/* Command Palette */}
      <CommandPalette
        open={cmdOpen}
        holdings={metrics.holdings}
        watchlist={activeWatchlist}
        onClose={() => setCmdOpen(false)}
        onSelectHolding={(sym) => setDrawerSymbol(sym)}
        onNavigateTab={(tab) => {
          if (tab === 'calculators') {
            setToolsSubTab('calculators');
            setActiveTab('tools');
          } else if (tab === 'alerts') {
            setToolsSubTab('alerts');
            setActiveTab('tools');
          } else {
            setActiveTab(tab as TabKey);
          }
        }}
        onRunAction={(act) => {
          if (act === 'sync') handleSync();
          else if (act === 'refresh_ltp') handleRefreshMarket();
          else if (act === 'toggle_privacy') setHiddenNumbers((v) => !v);
          else if (act === 'toggle_theme') {
            saveSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' }).then(() =>
              reloadAll()
            );
          } else if (act === 'pdf') handleExportPdf();
          else if (act === 'csv') handleExportCsv();
          else if (act === 'settings') setSettingsOpen(true);
        }}
      />

      {/* Scrip Slide-Over Drawer */}
      <ScripDrawer
        holding={drawerHolding}
        note={drawerHolding ? activeAccount?.scriptNotes[drawerHolding.symbol] || '' : ''}
        lots={isFamilyView ? accounts.flatMap((a) => a.lots) : activeAccount?.lots ?? []}
        brokerNumber={settings.brokerNumber}
        nepseId={
          drawerHolding
            ? globalState.scripDirectory[drawerHolding.symbol]?.nepseId
            : undefined
        }
        numberFormat={nf}
        hiddenNumbers={hiddenNumbers}
        hiddenNames={hiddenNames}
        readOnlyFamilyMode={isFamilyView}
        onClose={() => setDrawerSymbol(null)}
        onSaveNote={async (sym, text) => {
          const next = { ...(activeAccount?.scriptNotes ?? {}) };
          if (text) next[sym] = text;
          else delete next[sym];
          await saveAccount({ scriptNotes: next });
          toast(`Saved note for ${sym}.`, 'success');
        }}
        onSaveBonus={async (sym, units) => {
          const next = { ...(activeAccount?.bonusShares ?? {}) };
          if (units > 0) next[sym] = units;
          else delete next[sym];
          await saveAccount({ bonusShares: next });
          toast(`Updated pending bonus for ${sym}.`, 'success');
        }}
        onAddLot={async (lot: PurchaseLot) => {
          await saveAccount({ lots: [...(activeAccount?.lots ?? []), lot] });
          toast(`Added lot for ${lot.symbol}.`, 'success');
        }}
        onDeleteLot={async (lotId) => {
          await saveAccount({
            lots: (activeAccount?.lots ?? []).filter((l) => l.id !== lotId),
          });
          toast('Lot removed.', 'info');
        }}
        onQuickAlert={(sym) => {
          setDrawerSymbol(null);
          setToolsSubTab('alerts');
          setActiveTab('tools');
          setAlertSymbol(sym);
        }}
        onOpenCalculator={(sym) => {
          setCalcSymbol(sym);
          setDrawerSymbol(null);
          setToolsSubTab('calculators');
          setActiveTab('tools');
        }}
      />

      {/* Goal Editor Modal */}
      <Modal
        open={goalModalOpen}
        title="Portfolio Goal"
        subtitle="Target portfolio value in Nepali Rupees."
        onClose={() => setGoalModalOpen(false)}
      >
        <div className="ms-field">
          <label>Target (Rs.)</label>
          <input
            type="number"
            className="ms-input ms-mono"
            value={goalDraft}
            onInput={(e) => setGoalDraft((e.target as HTMLInputElement).value)}
          />
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="ms-btn" onClick={() => setGoalModalOpen(false)}>
            Cancel
          </button>
          <button
            type="button"
            className="ms-btn primary"
            onClick={async () => {
              const val = parseFloat(goalDraft);
              if (Number.isFinite(val) && val > 0) {
                await saveAccount({ portfolioGoal: val });
                toast('Goal updated.', 'success');
              }
              setGoalModalOpen(false);
            }}
          >
            Save
          </button>
        </div>
      </Modal>

      {/* Settings & Encrypted Backup Modal */}
      <BackupSettingsModal
        open={settingsOpen}
        settings={settings}
        profiles={accounts.map((a) => a.profile)}
        hasOptionalPermissions={hasOptPerms}
        onClose={() => setSettingsOpen(false)}
        onSaveSettings={async (partial: Partial<UserSettings>) => {
          await saveSettings(partial);
          await reloadAll();
          sendRuntimeMessage({ type: 'UPDATE_BADGE' }).catch(() => {});
        }}
        onRenameProfile={async (userKey, label) => {
          await upsertProfile({ userKey, label });
          await reloadAll();
        }}
        onPermissionsGranted={() => {
          setHasOptPerms(true);
          handleRefreshMarket();
          handleRefreshCorporate();
        }}
        onRestored={reloadAll}
        onToast={toast}
      />

      <ToastStack toasts={toasts} />
    </div>
  );
}
