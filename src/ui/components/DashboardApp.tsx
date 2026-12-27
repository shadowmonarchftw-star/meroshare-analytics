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
  openExtensionPage,
  requestHostPermissions,
  sendRuntimeMessage,
  storageSet,
} from '../../shared/browser';
import { OPTIONAL_DATA_ORIGINS } from '../../shared/constants';
import {
  escapeHtml,
  formatCurrency,
  formatNumber,
  formatPercent,
  formatRelativeTime,
  maskText,
  sanitizeCsvCell,
} from '../../shared/format';
import { getNepseMarketStatus } from '../../shared/marketHours';
import {
  computePortfolioMetrics,
  consolidateFamilyAccounts,
} from '../../finance/analytics';
import {
  loadAllAccounts,
  loadGlobalState,
  saveAccountFields,
  saveSettings,
  setActiveUserKey,
  upsertProfile,
} from '../../storage/repository';
import { runSmartSync } from '../../sync/syncEngine';
import { DonutChart } from './DonutChart';
import { EquityCurveChart } from './EquityCurveChart';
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
import {
  IconBell,
  IconCalculator,
  IconClose,
  IconDownload,
  IconExternal,
  IconEye,
  IconEyeOff,
  IconMoon,
  IconSearch,
  IconSettings,
  IconShield,
  IconSparkles,
  IconSun,
  IconSync,
  IconUsers,
} from './Icons';

type TabKey =
  | 'overview'
  | 'holdings'
  | 'analytics'
  | 'corporate'
  | 'calculators'
  | 'alerts'
  | 'vedic';

type SortKey =
  | 'symbol'
  | 'sector'
  | 'units'
  | 'liveLtp'
  | 'dailyChangePct'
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

export function DashboardApp({ mode, onExitInjected }: DashboardProps) {
  const [globalState, setGlobalState] = useState<GlobalAppState | null>(null);
  const [accounts, setAccounts] = useState<AccountData[]>([]);
  const [selectedKey, setSelectedKey] = useState<string>('default');
  const [hasOptPerms, setHasOptPerms] = useState<boolean>(true);

  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [hiddenNumbers, setHiddenNumbers] = useState(false);
  const [hiddenNames, setHiddenNames] = useState(false);

  const [search, setSearch] = useState('');
  const [sectorFilter, setSectorFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'profit' | 'loss' | 'zero_wacc' | 'circuit'>('all');
  const [sortCol, setSortCol] = useState<SortKey>('liveValue');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const [drawerSymbol, setDrawerSymbol] = useState<string | null>(null);
  const [calcSymbol, setCalcSymbol] = useState<string | undefined>(undefined);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [goalDraft, setGoalDraft] = useState('');

  const [syncProgress, setSyncProgress] = useState<SyncProgress | null>(null);
  const syncAbortRef = useRef<AbortController | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toast = useCallback((message: string, kind: 'success' | 'error' | 'info' = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, message, kind }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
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
  }, [reloadAll]);

  const settings = globalState?.settings;
  const isFamilyView = selectedKey === FAMILY_VIEW_KEY && accounts.length > 1;
  const activeAccount = useMemo(
    () => accounts.find((a) => a.profile.userKey === selectedKey) ?? accounts[0] ?? null,
    [accounts, selectedKey]
  );

  // Keyboard shortcuts: / search, H hide numbers, D toggle dark mode
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');
      if (isTyping) return;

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
    () => getNepseMarketStatus(new Date(), settings?.customHolidays ?? []),
    [settings?.customHolidays]
  );

  // Compute live unified metrics (single account OR consolidated family)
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

  // Combined history for Family View or Active Account
  const activeHistory = useMemo(() => {
    if (!isFamilyView) return activeAccount?.netWorthHistory ?? [];
    const byDate = new Map<string, { value: number; investment: number; nepseIndex?: number }>();
    for (const acc of accounts) {
      for (const pt of acc.netWorthHistory) {
        const cur = byDate.get(pt.date) ?? { value: 0, investment: 0, nepseIndex: pt.nepseIndex };
        cur.value += pt.value;
        cur.investment += pt.investment;
        if (pt.nepseIndex) cur.nepseIndex = pt.nepseIndex;
        byDate.set(pt.date, cur);
      }
    }
    return Array.from(byDate.entries())
      .map(([date, d]) => ({
        date,
        value: d.value,
        investment: d.investment,
        unrealizedPL: d.value - d.investment,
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

  const matchedCorporateCount = useMemo(() => {
    if (!metrics) return 0;
    const held = new Set(metrics.holdings.map((h) => h.symbol));
    return corporateActions.filter((a) => held.has(a.symbol.toUpperCase())).length;
  }, [metrics, corporateActions]);

  // Filtered & sorted holdings table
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

  const toggleSort = (col: SortKey) => {
    if (sortCol === col) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortCol(col);
      setSortDir(col === 'symbol' || col === 'sector' ? 'asc' : 'desc');
    }
  };

  // Sync handler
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
        `Synced ${res.holdingsCount} scrips via ${res.method.toUpperCase()}${
          res.missingWaccCount > 0 ? ` (${res.missingWaccCount} missing WACC)` : ''
        }`,
        'success'
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Sync failed.', 'error');
    } finally {
      syncAbortRef.current = null;
      setTimeout(() => setSyncProgress(null), 1000);
    }
  };

  const handleRefreshMarket = async () => {
    const res = await sendRuntimeMessage<{ ok?: boolean; updated?: boolean; source?: string }>({
      type: 'REFRESH_MARKET_DATA',
      force: true,
    });
    await reloadAll();
    if (res?.updated) toast(`LTP updated from ${res.source || 'mirror'}`, 'success');
    else toast('Could not reach LTP mirrors. Check optional host permissions in Settings.', 'info');
  };

  const handleRefreshCorporate = async () => {
    const res = await sendRuntimeMessage<{ ok?: boolean; count?: number }>({
      type: 'REFRESH_CORPORATE_ACTIONS',
      force: true,
    });
    await reloadAll();
    toast(`Corporate actions refreshed (${res?.count ?? 0} total items).`, 'info');
  };

  const handleEnableFeeds = async () => {
    const granted = await requestHostPermissions(OPTIONAL_DATA_ORIGINS);
    setHasOptPerms(granted);
    if (granted) {
      toast('Live market & ShareSansar feeds enabled!', 'success');
      await Promise.all([handleRefreshMarket(), handleRefreshCorporate()]);
    }
  };

  // Exports (Privacy-safe PDF & CSV formula-sanitized)
  const handleExportCsv = () => {
    if (!metrics) return;
    const headers = [
      'Symbol',
      'Sector',
      'Units',
      'Live LTP',
      'Day %',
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
      sanitizeCsvCell(hiddenNumbers ? '' : h.cost.toFixed(2)),
      sanitizeCsvCell(hiddenNumbers ? '' : h.adjustedWacc.toFixed(2)),
      sanitizeCsvCell(hiddenNumbers ? '' : Math.round(h.investment)),
      sanitizeCsvCell(hiddenNumbers ? '' : Math.round(h.liveValue)),
      sanitizeCsvCell(hiddenNumbers ? '' : Math.round(h.liveGainLoss)),
      sanitizeCsvCell(hiddenNumbers ? '' : h.liveGainLossPct.toFixed(2)),
      sanitizeCsvCell(h.weightPct.toFixed(2)),
      sanitizeCsvCell(hiddenNumbers ? '' : Math.round(h.netWalkAwayValue)),
    ]);

    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `MS_Portfolio_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 500);
    toast('CSV exported (formula-sanitized).', 'success');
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
          <td class="num">${hiddenNumbers ? '••••' : h.cost.toFixed(2)}</td>
          <td class="num">${escapeHtml(formatCurrency(h.investment, nf, { hidden: hiddenNumbers }))}</td>
          <td class="num">${escapeHtml(formatCurrency(h.liveValue, nf, { hidden: hiddenNumbers }))}</td>
          <td class="num ${h.liveGainLoss >= 0 ? 'pos' : 'neg'}">${escapeHtml(
            formatCurrency(h.liveGainLoss, nf, { signed: true, hidden: hiddenNumbers })
          )} (${escapeHtml(formatPercent(h.liveGainLossPct, { hidden: hiddenNumbers }))})</td>
        </tr>`
      )
      .join('');

    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Mero Share Portfolio Report</title>
    <style>
      body { font-family: system-ui, -apple-system, sans-serif; padding: 32px; color: #0f172a; background: #fff; }
      h1 { margin: 0 0 6px; font-size: 1.6rem; }
      .sub { color: #64748b; font-size: 0.85rem; margin-bottom: 24px; }
      .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 24px; }
      .card { border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px; }
      .lbl { font-size: 0.7rem; text-transform: uppercase; color: #64748b; font-weight: 700; }
      .val { font-size: 1.25rem; font-weight: 800; margin-top: 4px; }
      .pos { color: #059669; } .neg { color: #dc2626; }
      table { width: 100%; border-collapse: collapse; font-size: 0.8rem; }
      th, td { padding: 8px 10px; border-bottom: 1px solid #e2e8f0; text-align: left; }
      th { background: #f8fafc; font-size: 0.7rem; text-transform: uppercase; color: #64748b; }
      .num { text-align: right; font-variant-numeric: tabular-nums; }
      .btn { padding: 10px 20px; background: #10b981; color: #fff; border: 0; border-radius: 8px; font-weight: 700; cursor: pointer; margin-bottom: 20px; }
      @media print { .no-print { display: none; } }
    </style></head><body>
      <div class="no-print"><button class="btn" id="printBtn">Print / Save as PDF</button></div>
      <h1>Portfolio Analytics Report${isFamilyView ? ' (Family Consolidated)' : ''}</h1>
      <div class="sub">${metrics.holdings.length} Scrips • Generated ${escapeHtml(dateStr)} • Mero Share Analytics v${escapeHtml(getAppVersion())}</div>
      <div class="grid">
        <div class="card"><div class="lbl">Portfolio Value</div><div class="val">${escapeHtml(formatCurrency(metrics.totalValue, nf, { hidden: hiddenNumbers }))}</div></div>
        <div class="card"><div class="lbl">Total Investment</div><div class="val">${escapeHtml(formatCurrency(metrics.totalInvestment, nf, { hidden: hiddenNumbers }))}</div></div>
        <div class="card"><div class="lbl">Unrealized P/L</div><div class="val ${metrics.totalPL >= 0 ? 'pos' : 'neg'}">${escapeHtml(formatCurrency(metrics.totalPL, nf, { signed: true, hidden: hiddenNumbers }))} (${escapeHtml(formatPercent(metrics.totalPLPct, { hidden: hiddenNumbers }))})</div></div>
        <div class="card"><div class="lbl">Net Walk-Away Cash</div><div class="val">${escapeHtml(formatCurrency(metrics.totalNetWalkAwayValue, nf, { hidden: hiddenNumbers }))}</div></div>
      </div>
      <table><thead><tr><th>Symbol</th><th>Sector</th><th class="num">Units</th><th class="num">LTP</th><th class="num">WACC</th><th class="num">Investment</th><th class="num">Value</th><th class="num">Return</th></tr></thead>
      <tbody>${rowsHtml}</tbody></table>
      <script>document.getElementById('printBtn').addEventListener('click',()=>window.print());</script>
    </body></html>`;

    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    window.open(url, '_blank', 'noopener,noreferrer');
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  if (!globalState || !settings || !metrics) {
    return (
      <div className="ms-root" data-theme="dark">
        <div className="ms-shell" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <p style={{ color: 'var(--text-dim)' }}>Loading Portfolio Analytics...</p>
        </div>
      </div>
    );
  }

  const nf = settings.numberFormat;
  const drawerHolding: EnrichedHolding | null =
    drawerSymbol ? metrics.holdings.find((h) => h.symbol === drawerSymbol) ?? null : null;

  const goalPct = activeGoal > 0 ? Math.min(100, (metrics.totalValue / activeGoal) * 100) : 0;
  const currentVersion = getAppVersion();
  const showWhatsNew = globalState.changelogSeenVersion !== currentVersion;

  const saveAccount = async (partial: Partial<Omit<AccountData, 'profile'>>) => {
    if (!activeAccount || isFamilyView) return;
    await saveAccountFields(activeAccount.profile.userKey, partial);
    await reloadAll();
  };

  return (
    <div className="ms-root" data-theme={settings.theme}>
      <div className="ms-shell">
        <div className="ms-container">
          {/* Header */}
          <header className="ms-header">
            <div className="ms-title-block">
              <h1>
                <span>Mero Share Analytics</span>
                <span className="ms-pill info">v{currentVersion}</span>
              </h1>
              <div className="ms-meta-row">
                <span className={`ms-pill ${marketStatus.isOpen ? 'open' : 'closed'}`}>
                  <span className="ms-dot" />
                  {marketStatus.label} ({marketStatus.kathmanduTimeStr})
                </span>
                <span>
                  {metrics.holdings.length} Scrips • Synced{' '}
                  {formatRelativeTime(activeAccount?.lastUpdated)}
                </span>
                {globalState.marketCache && (
                  <span>
                    • LTP {formatRelativeTime(globalState.marketCache.fetchedAt)} (
                    {globalState.marketCache.source})
                  </span>
                )}
              </div>
            </div>

            <div className="ms-toolbar">
              {/* Account / Family Switcher */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <IconUsers size={15} />
                <select
                  className="ms-select"
                  aria-label="Select Mero Share account"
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
                  {accounts.length > 1 && (
                    <option value={FAMILY_VIEW_KEY}>
                      All Family Accounts ({accounts.length})
                    </option>
                  )}
                  {accounts.map((a) => (
                    <option key={a.profile.userKey} value={a.profile.userKey}>
                      {a.profile.label} ({a.portfolio.length})
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                className="ms-btn icon-only"
                title="Hide/Show Numbers (Shortcut: H)"
                onClick={() => setHiddenNumbers((v) => !v)}
              >
                {hiddenNumbers ? <IconEyeOff size={16} /> : <IconEye size={16} />}
              </button>

              <button
                type="button"
                className="ms-btn"
                title="Mask/Unmask Scrip & Sector Names"
                onClick={() => setHiddenNames((v) => !v)}
              >
                {hiddenNames ? 'Show Names' : 'Hide Names'}
              </button>

              <button type="button" className="ms-btn" onClick={handleExportPdf} title="Export PDF">
                <IconDownload size={15} /> PDF
              </button>
              <button type="button" className="ms-btn" onClick={handleExportCsv} title="Export CSV">
                CSV
              </button>

              <button
                type="button"
                className="ms-btn icon-only"
                title="Toggle Dark/Light Theme (Shortcut: D)"
                onClick={async () => {
                  await saveSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' });
                  await reloadAll();
                }}
              >
                {settings.theme === 'dark' ? <IconSun size={16} /> : <IconMoon size={16} />}
              </button>

              <button
                type="button"
                className="ms-btn icon-only"
                title="Settings & Encrypted Backup"
                onClick={() => setSettingsOpen(true)}
              >
                <IconSettings size={16} />
              </button>

              {mode === 'injected' ? (
                <>
                  <button
                    type="button"
                    className="ms-btn primary"
                    disabled={Boolean(syncProgress)}
                    onClick={handleSync}
                  >
                    <IconSync size={15} className={syncProgress ? 'ms-spin' : ''} />
                    {syncProgress ? 'Syncing...' : 'Sync'}
                  </button>
                  <button
                    type="button"
                    className="ms-btn"
                    title="Open Standalone Extension Dashboard"
                    onClick={() => openExtensionPage('dashboard.html')}
                  >
                    <IconExternal size={14} /> Pop Out
                  </button>
                  {onExitInjected && (
                    <button
                      type="button"
                      className="ms-btn icon-only"
                      title="Exit to Mero Share"
                      onClick={onExitInjected}
                    >
                      <IconClose size={16} />
                    </button>
                  )}
                </>
              ) : (
                <>
                  <button type="button" className="ms-btn accent" onClick={handleRefreshMarket}>
                    <IconSync size={15} /> Refresh LTP
                  </button>
                  <button type="button" className="ms-btn primary" onClick={handleSync}>
                    Open Mero Share <IconExternal size={14} />
                  </button>
                </>
              )}
            </div>
          </header>

          {/* Sync Progress Banner */}
          {syncProgress && (
            <div className="ms-banner info">
              <div style={{ flex: 1 }}>
                <strong>{syncProgress.message}</strong>
                <div className="ms-progress-track">
                  <div className="ms-progress-fill" style={{ width: `${syncProgress.percent}%` }} />
                </div>
              </div>
              <button
                type="button"
                className="ms-btn sm danger"
                onClick={() => syncAbortRef.current?.abort()}
              >
                Cancel
              </button>
            </div>
          )}

          {/* What's New v4.0 Banner */}
          {showWhatsNew && (
            <div className="ms-banner info">
              <div>
                <strong>Welcome to v{currentVersion}!</strong> New: Family Consolidated View, Today's
                Portfolio P/L, Equity Curve, 5%/7.5% CGT LTCG Countdown, IPO/ASBA Analytics, Multi-Alert
                Center, Sector Rebalancer & AES-GCM Encrypted Backups.
              </div>
              <button
                type="button"
                className="ms-btn sm"
                onClick={async () => {
                  await storageSet({ changelogSeenVersion: currentVersion });
                  await reloadAll();
                }}
              >
                Got it
              </button>
            </div>
          )}

          {/* Optional Host Permission Prompt */}
          {!hasOptPerms && (
            <div className="ms-banner warn">
              <div>
                <strong>Enable Live LTP & ShareSansar Corporate Actions</strong> — grant optional
                read-only access to public market mirrors & ShareSansar for live pricing and
                dividend alerts.
              </div>
              <button type="button" className="ms-btn sm primary" onClick={handleEnableFeeds}>
                <IconShield size={14} /> Grant Access
              </button>
            </div>
          )}

          {/* Missing WACC Detector */}
          {metrics.missingWaccStocks.length > 0 && (
            <div className="ms-banner warn">
              <div>
                <strong>{metrics.missingWaccStocks.length} scrip(s) have Rs. 0 WACC</strong> (
                {metrics.missingWaccStocks
                  .slice(0, 6)
                  .map((s) => maskText(s.symbol, hiddenNames))
                  .join(', ')}
                {metrics.missingWaccStocks.length > 6 ? '...' : ''}). Complete{' '}
                <em>My Purchase Source</em> in Mero Share for accurate P/L.
              </div>
              <button
                type="button"
                className="ms-btn sm"
                onClick={() => {
                  setStatusFilter('zero_wacc');
                  setActiveTab('holdings');
                }}
              >
                Filter Zero-WACC
              </button>
            </div>
          )}

          {/* KPI Bar */}
          <div className="ms-grid kpi">
            <div className="ms-card">
              <p className="ms-card-label">Portfolio Value</p>
              <p className="ms-kpi-val ms-num">
                {formatCurrency(metrics.totalValue, nf, { hidden: hiddenNumbers })}
              </p>
              <p className="ms-kpi-sub ms-num">
                {metrics.projectedValueWithBonus > metrics.totalValue ? (
                  <span className="ms-warn-text">
                    Incl. Bonus:{' '}
                    {formatCurrency(metrics.projectedValueWithBonus, nf, {
                      compact: true,
                      hidden: hiddenNumbers,
                    })}
                  </span>
                ) : (
                  <span>
                    Invested:{' '}
                    {formatCurrency(metrics.totalInvestment, nf, {
                      compact: true,
                      hidden: hiddenNumbers,
                    })}
                  </span>
                )}
              </p>
            </div>

            <div className="ms-card">
              <p className="ms-card-label">
                <span>Today's P/L</span>
                {(metrics.circuitUpStocks.length > 0 || metrics.circuitDownStocks.length > 0) && (
                  <span className="ms-badge amber">
                    {metrics.circuitUpStocks.length + metrics.circuitDownStocks.length} Circuit
                  </span>
                )}
              </p>
              <p
                className={`ms-kpi-val ms-num ${metrics.totalDayPL >= 0 ? 'ms-pos' : 'ms-neg'}`}
              >
                {formatCurrency(metrics.totalDayPL, nf, { signed: true, hidden: hiddenNumbers })}
              </p>
              <p className="ms-kpi-sub ms-num">
                <span className={metrics.totalDayPL >= 0 ? 'ms-pos' : 'ms-neg'}>
                  {formatPercent(metrics.totalDayPLPct, { hidden: hiddenNumbers })}
                </span>
                <span>vs prev close</span>
              </p>
            </div>

            <div className="ms-card">
              <p className="ms-card-label">Unrealized P/L</p>
              <p className={`ms-kpi-val ms-num ${metrics.totalPL >= 0 ? 'ms-pos' : 'ms-neg'}`}>
                {formatCurrency(metrics.totalPL, nf, { signed: true, hidden: hiddenNumbers })}
              </p>
              <p className="ms-kpi-sub ms-num">
                <span className={metrics.totalPL >= 0 ? 'ms-pos' : 'ms-neg'}>
                  {formatPercent(metrics.totalPLPct, { hidden: hiddenNumbers })}
                </span>
                <span>
                  • {metrics.stocksInProfit}W / {metrics.stocksInLoss}L
                </span>
              </p>
            </div>

            <div className="ms-card">
              <p className="ms-card-label">Net Walk-Away Cash</p>
              <p className="ms-kpi-val ms-num">
                {formatCurrency(metrics.totalNetWalkAwayValue, nf, { hidden: hiddenNumbers })}
              </p>
              <p className="ms-kpi-sub ms-num">
                After {formatCurrency(metrics.totalEstimatedFees + metrics.totalEstimatedCgt, nf, { compact: true, hidden: hiddenNumbers })}{' '}
                fees + CGT
              </p>
            </div>

            <div
              className="ms-card clickable"
              onClick={() => setActiveTab('analytics')}
              title="Open Risk & Health Breakdown"
            >
              <p className="ms-card-label">Health & HHI</p>
              <p
                className="ms-kpi-val ms-num"
                style={{
                  color:
                    metrics.healthScore >= 70
                      ? 'var(--green)'
                      : metrics.healthScore >= 45
                      ? 'var(--amber)'
                      : 'var(--red)',
                }}
              >
                {metrics.healthScore}/100
              </p>
              <p className="ms-kpi-sub ms-num">
                HHI {metrics.hhiIndex} • {metrics.sectors.length} sectors
              </p>
            </div>

            <div
              className="ms-card clickable"
              onClick={() => {
                if (!isFamilyView) {
                  setGoalDraft(String(activeGoal));
                  setGoalModalOpen(true);
                }
              }}
              title={isFamilyView ? 'Combined family goal' : 'Click to edit portfolio goal'}
            >
              <p className="ms-card-label">Goal Progress</p>
              <p className="ms-kpi-val ms-num">
                {hiddenNumbers ? '••%' : `${goalPct.toFixed(1)}%`}
              </p>
              <p className="ms-kpi-sub ms-num">
                Target {formatCurrency(activeGoal, nf, { compact: true, hidden: hiddenNumbers })}
              </p>
              <div className="ms-progress-track">
                <div className="ms-progress-fill" style={{ width: `${goalPct}%` }} />
              </div>
            </div>
          </div>

          {/* Tabs Navigation */}
          <nav className="ms-tabs" aria-label="Dashboard sections">
            <button
              type="button"
              className={`ms-tab ${activeTab === 'overview' ? 'active' : ''}`}
              onClick={() => setActiveTab('overview')}
            >
              Overview
            </button>
            <button
              type="button"
              className={`ms-tab ${activeTab === 'holdings' ? 'active' : ''}`}
              onClick={() => setActiveTab('holdings')}
            >
              Holdings <span className="ms-tab-badge">{metrics.holdings.length}</span>
            </button>
            <button
              type="button"
              className={`ms-tab ${activeTab === 'analytics' ? 'active' : ''}`}
              onClick={() => setActiveTab('analytics')}
            >
              Analytics, Tax & Rebalance
            </button>
            <button
              type="button"
              className={`ms-tab ${activeTab === 'corporate' ? 'active' : ''}`}
              onClick={() => setActiveTab('corporate')}
            >
              Corporate & IPOs
              {matchedCorporateCount > 0 && (
                <span className="ms-tab-badge">{matchedCorporateCount}</span>
              )}
            </button>
            <button
              type="button"
              className={`ms-tab ${activeTab === 'calculators' ? 'active' : ''}`}
              onClick={() => setActiveTab('calculators')}
            >
              <IconCalculator size={15} /> Calculators
            </button>
            <button
              type="button"
              className={`ms-tab ${activeTab === 'alerts' ? 'active' : ''}`}
              onClick={() => setActiveTab('alerts')}
            >
              <IconBell size={15} /> Alerts & Watchlist
              {activeAlerts.filter((a) => !a.triggered).length > 0 && (
                <span className="ms-tab-badge">
                  {activeAlerts.filter((a) => !a.triggered).length}
                </span>
              )}
            </button>
            {settings.enableVedicTab && (
              <button
                type="button"
                className={`ms-tab ${activeTab === 'vedic' ? 'active' : ''}`}
                onClick={() => setActiveTab('vedic')}
              >
                <IconSparkles size={15} /> Vedic Jyotish
              </button>
            )}
          </nav>

          {/* TAB: OVERVIEW */}
          {activeTab === 'overview' && (
            <div>
              <EquityCurveChart
                history={activeHistory}
                currentValue={metrics.totalValue}
                currentInvestment={metrics.totalInvestment}
                numberFormat={nf}
                hidden={hiddenNumbers}
              />

              <div className="ms-card" style={{ marginBottom: 20 }}>
                <div className="ms-card-title">
                  <span>Sector Allocation (Click to filter Holdings)</span>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>
                    {metrics.sectors.length} Sectors
                  </span>
                </div>
                {metrics.sectors.length > 0 ? (
                  <DonutChart
                    sectors={metrics.sectors}
                    numberFormat={nf}
                    hiddenNumbers={hiddenNumbers}
                    hiddenNames={hiddenNames}
                    onSelectSector={(sec) => {
                      setSectorFilter(sec);
                      setActiveTab('holdings');
                    }}
                  />
                ) : (
                  <p style={{ margin: 0, color: 'var(--text-dim)', fontSize: '0.84rem' }}>
                    No portfolio synced yet. Log into Mero Share and hit <strong>Sync</strong>.
                  </p>
                )}
              </div>

              <div className="ms-grid two">
                {/* Today's Gainers & Losers */}
                <div className="ms-card">
                  <div className="ms-card-title">Today's Top Movers</div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                    <div>
                      <div style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--green)', textTransform: 'uppercase', marginBottom: 8 }}>
                        Daily Gainers
                      </div>
                      {metrics.dailyGainers.length === 0 ? (
                        <p style={{ margin: 0, fontSize: '0.76rem', color: 'var(--text-dim)' }}>None</p>
                      ) : (
                        metrics.dailyGainers.map((h) => (
                          <div
                            key={h.symbol}
                            style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, fontSize: '0.78rem', cursor: 'pointer' }}
                            onClick={() => setDrawerSymbol(h.symbol)}
                            className="ms-num"
                          >
                            <strong>{maskText(h.symbol, hiddenNames)}</strong>
                            <span className="ms-pos">{formatPercent(h.dailyChangePct)}</span>
                          </div>
                        ))
                      )}
                    </div>
                    <div>
                      <div style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--red)', textTransform: 'uppercase', marginBottom: 8 }}>
                        Daily Losers
                      </div>
                      {metrics.dailyLosers.length === 0 ? (
                        <p style={{ margin: 0, fontSize: '0.76rem', color: 'var(--text-dim)' }}>None</p>
                      ) : (
                        metrics.dailyLosers.map((h) => (
                          <div
                            key={h.symbol}
                            style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, fontSize: '0.78rem', cursor: 'pointer' }}
                            onClick={() => setDrawerSymbol(h.symbol)}
                            className="ms-num"
                          >
                            <strong>{maskText(h.symbol, hiddenNames)}</strong>
                            <span className="ms-neg">{formatPercent(h.dailyChangePct)}</span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>

                {/* Overall Top Gainers & Losers */}
                <div className="ms-card">
                  <div className="ms-card-title">Overall Top Winners & Drag</div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                    <div>
                      <div style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--green)', textTransform: 'uppercase', marginBottom: 8 }}>
                        Top Gainers
                      </div>
                      {metrics.topGainers.length === 0 ? (
                        <p style={{ margin: 0, fontSize: '0.76rem', color: 'var(--text-dim)' }}>None</p>
                      ) : (
                        metrics.topGainers.map((h) => (
                          <div
                            key={h.symbol}
                            style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, fontSize: '0.78rem', cursor: 'pointer' }}
                            onClick={() => setDrawerSymbol(h.symbol)}
                            className="ms-num"
                          >
                            <strong>{maskText(h.symbol, hiddenNames)}</strong>
                            <span className="ms-pos">
                              {formatCurrency(h.liveGainLoss, nf, { compact: true, signed: true, hidden: hiddenNumbers })}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                    <div>
                      <div style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--red)', textTransform: 'uppercase', marginBottom: 8 }}>
                        Top Losers
                      </div>
                      {metrics.topLosers.length === 0 ? (
                        <p style={{ margin: 0, fontSize: '0.76rem', color: 'var(--text-dim)' }}>None</p>
                      ) : (
                        metrics.topLosers.map((h) => (
                          <div
                            key={h.symbol}
                            style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, fontSize: '0.78rem', cursor: 'pointer' }}
                            onClick={() => setDrawerSymbol(h.symbol)}
                            className="ms-num"
                          >
                            <strong>{maskText(h.symbol, hiddenNames)}</strong>
                            <span className="ms-neg">
                              {formatCurrency(h.liveGainLoss, nf, { compact: true, hidden: hiddenNumbers })}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB: HOLDINGS */}
          {activeTab === 'holdings' && (
            <div>
              <div className="ms-filter-bar">
                <div className="ms-search-wrap">
                  <IconSearch size={15} />
                  <input
                    ref={searchInputRef}
                    className="ms-input"
                    placeholder="Search symbol or sector... (Press /)"
                    value={search}
                    onInput={(e) => setSearch((e.target as HTMLInputElement).value)}
                  />
                </div>

                <select
                  className="ms-select"
                  value={sectorFilter}
                  onChange={(e) => setSectorFilter((e.target as HTMLSelectElement).value)}
                >
                  <option value="all">All Sectors</option>
                  {metrics.sectors.map((s) => (
                    <option key={s.sector} value={s.sector}>
                      {maskText(s.sector, hiddenNames)} ({s.count})
                    </option>
                  ))}
                </select>

                {(
                  [
                    ['all', 'All'],
                    ['profit', 'Profit'],
                    ['loss', 'Loss'],
                    ['zero_wacc', 'Zero WACC'],
                    ['circuit', 'Circuit ±10%'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={`ms-btn sm ${statusFilter === key ? 'accent' : ''}`}
                    onClick={() => setStatusFilter(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="ms-table-wrap">
                <div className="ms-table-scroll">
                  <table className="ms-table">
                    <thead>
                      <tr>
                        <th className="sortable" onClick={() => toggleSort('symbol')}>
                          Scrip {sortCol === 'symbol' ? (sortDir === 'asc' ? '↑' : '↓') : ''}
                        </th>
                        <th className="sortable" onClick={() => toggleSort('sector')}>
                          Sector
                        </th>
                        <th className="num sortable" onClick={() => toggleSort('units')}>
                          Units
                        </th>
                        <th className="num sortable" onClick={() => toggleSort('liveLtp')}>
                          LTP
                        </th>
                        <th className="num sortable" onClick={() => toggleSort('dailyChangePct')}>
                          Day %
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
                          Return
                        </th>
                        <th className="num">True Breakeven</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredHoldings.length === 0 ? (
                        <tr>
                          <td colSpan={10} style={{ textAlign: 'center', padding: 36, color: 'var(--text-dim)' }}>
                            No holdings match your current filter.{' '}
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
                              Clear filters
                            </button>
                          </td>
                        </tr>
                      ) : (
                        filteredHoldings.map((h) => {
                          const corp = corporateActions.filter(
                            (c) => c.symbol.toUpperCase() === h.symbol
                          );
                          return (
                            <tr
                              key={h.symbol}
                              className="clickable-row"
                              onClick={() => setDrawerSymbol(h.symbol)}
                            >
                              <td>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                  <strong>{maskText(h.symbol, hiddenNames)}</strong>
                                  {h.isCircuitUp && <span className="ms-badge green">+10%</span>}
                                  {h.isCircuitDown && <span className="ms-badge red">-10%</span>}
                                  {h.hasMissingWacc && <span className="ms-badge amber">0 WACC</span>}
                                  {corp.slice(0, 2).map((c) => (
                                    <span
                                      key={c.id}
                                      className={`ms-badge ${c.type === 'Dividend' ? 'green' : 'amber'}`}
                                    >
                                      {c.type === 'Dividend' ? 'DIV' : 'RIGHT'}
                                    </span>
                                  ))}
                                </div>
                              </td>
                              <td>
                                <span style={{ fontSize: '0.74rem', color: 'var(--text-dim)' }}>
                                  {maskText(h.sector, hiddenNames)}
                                </span>
                              </td>
                              <td className="num ms-num">
                                {hiddenNumbers ? '••••' : formatNumber(h.units, nf)}
                                {h.pendingBonusUnits > 0 && (
                                  <div style={{ fontSize: '0.68rem', color: 'var(--amber)' }}>
                                    +{h.pendingBonusUnits} bonus
                                  </div>
                                )}
                              </td>
                              <td className="num ms-num" style={{ fontWeight: 700, color: 'var(--cyan)' }}>
                                {hiddenNumbers ? '••••' : h.liveLtp.toFixed(2)}
                              </td>
                              <td
                                className={`num ms-num ${
                                  h.dailyChangePct > 0
                                    ? 'ms-pos'
                                    : h.dailyChangePct < 0
                                    ? 'ms-neg'
                                    : ''
                                }`}
                              >
                                {formatPercent(h.dailyChangePct, { decimals: 2 })}
                              </td>
                              <td className="num ms-num">
                                {hiddenNumbers ? '•••' : h.cost.toFixed(2)}
                                {h.pendingBonusUnits > 0 && (
                                  <div style={{ fontSize: '0.68rem', color: 'var(--amber)' }}>
                                    Adj: {hiddenNumbers ? '•••' : h.adjustedWacc.toFixed(2)}
                                  </div>
                                )}
                              </td>
                              <td className="num ms-num" style={{ fontWeight: 700 }}>
                                {formatCurrency(h.liveValue, nf, { hidden: hiddenNumbers })}
                              </td>
                              <td
                                className="num ms-num"
                                style={{
                                  fontWeight: 700,
                                  color:
                                    h.weightPct > settings.concentrationThresholdPct
                                      ? 'var(--red)'
                                      : 'var(--purple)',
                                }}
                              >
                                {hiddenNumbers ? '••%' : `${h.weightPct.toFixed(1)}%`}
                              </td>
                              <td className="num ms-num">
                                <span className={`ms-badge ${h.liveGainLoss >= 0 ? 'green' : 'red'}`}>
                                  {formatCurrency(h.liveGainLoss, nf, {
                                    signed: true,
                                    compact: true,
                                    hidden: hiddenNumbers,
                                  })}{' '}
                                  ({formatPercent(h.liveGainLossPct, { decimals: 1, hidden: hiddenNumbers })})
                                </span>
                              </td>
                              <td className="num ms-num" style={{ fontSize: '0.74rem' }}>
                                {h.liveGainLoss < 0 ? (
                                  <span style={{ color: 'var(--amber)', fontWeight: 700 }}>
                                    Rs. {hiddenNumbers ? '•••' : h.breakevenPrice.toFixed(2)}
                                  </span>
                                ) : (
                                  <span className="ms-pos" style={{ fontWeight: 700 }}>
                                    Profitable
                                  </span>
                                )}
                                <div style={{ fontSize: '0.66rem', color: 'var(--text-dim)' }}>
                                  20%: Rs. {hiddenNumbers ? '•••' : h.goalPrice20.toFixed(2)}
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
              <p style={{ fontSize: '0.74rem', color: 'var(--text-dim)', marginTop: 10 }}>
                Tip: Click any row to open the Scrip Detail Drawer (Lots, 5% vs 7.5% CGT countdown,
                Bonus Shares, Research links, Broker TMS & Notes). Shortcuts: <code>/</code> Search •{' '}
                <code>H</code> Privacy • <code>D</code> Dark/Light
              </p>
            </div>
          )}

          {/* TAB: ANALYTICS, TAX & REBALANCER */}
          {activeTab === 'analytics' && (
            <AnalyticsRiskTab
              metrics={metrics}
              lots={isFamilyView ? accounts.flatMap((a) => a.lots) : activeAccount?.lots ?? []}
              transactions={
                isFamilyView
                  ? accounts.flatMap((a) => a.transactions)
                  : activeAccount?.transactions ?? []
              }
              waccData={activeAccount?.waccData ?? {}}
              targetSectorWeights={settings.targetSectorWeights}
              numberFormat={nf}
              hiddenNumbers={hiddenNumbers}
              hiddenNames={hiddenNames}
              readOnlyFamilyMode={isFamilyView}
              onSaveTargetWeights={async (weights) => {
                await saveSettings({ targetSectorWeights: weights });
                await reloadAll();
                toast('Sector rebalance targets saved.', 'success');
              }}
              onAddTransaction={async (tx: TransactionRecord) => {
                await saveAccount({
                  transactions: [tx, ...(activeAccount?.transactions ?? [])],
                });
                toast(`Logged ${tx.type} for ${tx.symbol}.`, 'success');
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
                toast(`Added +${units} pending bonus shares for ${sym}.`, 'success');
              }}
              onRefreshCorporate={handleRefreshCorporate}
            />
          )}

          {/* TAB: CALCULATORS */}
          {activeTab === 'calculators' && (
            <div className="ms-grid three">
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
          )}

          {/* TAB: ALERTS & WATCHLIST */}
          {activeTab === 'alerts' && (
            <AlertsCenter
              alerts={activeAlerts}
              watchlist={activeWatchlist}
              marketData={marketData}
              numberFormat={nf}
              hiddenNumbers={hiddenNumbers}
              readOnlyFamilyMode={isFamilyView}
              onSaveAlerts={async (alerts: PriceAlert[]) => {
                await saveAccount({ priceAlerts: alerts });
                toast('Price alerts updated.', 'success');
              }}
              onSaveWatchlist={async (watchlist: WatchlistItem[]) => {
                await saveAccount({ watchlist });
                toast('Watchlist updated.', 'success');
              }}
            />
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
                toast('Vedic birth chart updated.', 'success');
              }}
            />
          )}
        </div>
      </div>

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
          toast(`Note saved for ${sym}.`, 'success');
        }}
        onSaveBonus={async (sym, units) => {
          const next = { ...(activeAccount?.bonusShares ?? {}) };
          if (units > 0) next[sym] = units;
          else delete next[sym];
          await saveAccount({ bonusShares: next });
          toast(`Pending bonus updated for ${sym}.`, 'success');
        }}
        onAddLot={async (lot: PurchaseLot) => {
          await saveAccount({ lots: [...(activeAccount?.lots ?? []), lot] });
          toast(`Added purchase lot for ${lot.symbol}.`, 'success');
        }}
        onDeleteLot={async (lotId) => {
          await saveAccount({
            lots: (activeAccount?.lots ?? []).filter((l) => l.id !== lotId),
          });
          toast('Lot removed.', 'info');
        }}
        onQuickAlert={(sym) => {
          setDrawerSymbol(null);
          setActiveTab('alerts');
          toast(`Add your target or stop-loss alert for ${sym}.`, 'info');
        }}
        onOpenCalculator={(sym) => {
          setCalcSymbol(sym);
          setDrawerSymbol(null);
          setActiveTab('calculators');
        }}
      />

      {/* Goal Editor Modal (replaces window.prompt) */}
      <Modal
        open={goalModalOpen}
        title="Set Portfolio Value Goal"
        subtitle="Track your milestone progress on the dashboard."
        onClose={() => setGoalModalOpen(false)}
      >
        <div className="ms-field">
          <label>Target Portfolio Value (Rs.)</label>
          <input
            type="number"
            className="ms-input ms-num"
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
            className="ms-btn accent"
            onClick={async () => {
              const val = parseFloat(goalDraft);
              if (Number.isFinite(val) && val > 0) {
                await saveAccount({ portfolioGoal: val });
                toast('Portfolio goal updated!', 'success');
              }
              setGoalModalOpen(false);
            }}
          >
            Save Goal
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
