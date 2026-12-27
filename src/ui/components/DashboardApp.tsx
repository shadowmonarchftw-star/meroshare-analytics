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
import { getNepseMarketStatus } from '../../shared/marketHours';
import {
  computePortfolioMetrics,
  consolidateFamilyAccounts,
} from '../../finance/analytics';
import {
  computeHealthGrade,
  computePortfolioBreadth,
  generateSmartInsights,
} from '../../finance/insights';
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
import {
  IconActivity,
  IconBell,
  IconCalculator,
  IconClose,
  IconCommand,
  IconDownload,
  IconExternal,
  IconEye,
  IconEyeOff,
  IconGrid,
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
  | 'heatmap'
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
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'profit' | 'loss' | 'zero_wacc' | 'circuit'
  >('all');
  const [sortCol, setSortCol] = useState<SortKey>('liveValue');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const [drawerSymbol, setDrawerSymbol] = useState<string | null>(null);
  const [calcSymbol, setCalcSymbol] = useState<string | undefined>(undefined);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [goalDraft, setGoalDraft] = useState('');
  const [refreshingLtp, setRefreshingLtp] = useState(false);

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

  // Keyboard shortcuts: Ctrl/Cmd+K Command Palette, / Search, H Privacy, D Theme
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
        return;
      }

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

  const breadth = useMemo(
    () => computePortfolioBreadth(metrics?.holdings ?? []),
    [metrics?.holdings]
  );

  const smartInsights = useMemo(() => {
    if (!metrics || !settings) return [];
    return generateSmartInsights({
      metrics,
      corporateActions: globalState?.corporateActions ?? [],
      numberFormat: settings.numberFormat,
      hiddenNumbers,
      hiddenNames,
    });
  }, [metrics, settings, globalState?.corporateActions, hiddenNumbers, hiddenNames]);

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
    const gainLoss = liveValue - investment;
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
    setRefreshingLtp(true);
    try {
      const res = await sendRuntimeMessage<{ ok?: boolean; updated?: boolean; source?: string }>({
        type: 'REFRESH_MARKET_DATA',
        force: true,
      });
      await reloadAll();
      if (res?.updated) toast(`Live LTP refreshed from ${res.source || 'market feed'}`, 'success');
      else toast('Market mirrors unreachable right now — using latest cached prices.', 'info');
    } finally {
      setRefreshingLtp(false);
    }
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
    if (granted) {
      setHasOptPerms(true);
      toast('Live market & ShareSansar feeds enabled!', 'success');
      await Promise.all([handleRefreshMarket(), handleRefreshCorporate()]);
    } else if (mode === 'injected') {
      toast('Opening Settings tab so your browser can display the permission prompt.', 'info');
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
      body { font-family: system-ui, -apple-system, sans-serif; padding: 32px; color: #0b1220; background: #fff; }
      h1 { margin: 0 0 6px; font-size: 1.6rem; letter-spacing: -0.02em; }
      .sub { color: #64748b; font-size: 0.85rem; margin-bottom: 24px; }
      .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 24px; }
      .card { border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px; }
      .lbl { font-size: 0.7rem; text-transform: uppercase; color: #64748b; font-weight: 700; }
      .val { font-size: 1.25rem; font-weight: 800; margin-top: 4px; }
      .pos { color: #059669; } .neg { color: #e11d48; }
      table { width: 100%; border-collapse: collapse; font-size: 0.8rem; }
      th, td { padding: 8px 10px; border-bottom: 1px solid #e2e8f0; text-align: left; }
      th { background: #f8fafc; font-size: 0.7rem; text-transform: uppercase; color: #64748b; }
      .num { text-align: right; font-variant-numeric: tabular-nums; }
      .btn { padding: 10px 20px; background: #059669; color: #fff; border: 0; border-radius: 8px; font-weight: 700; cursor: pointer; margin-bottom: 20px; }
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
          <p style={{ color: 'var(--text-dim)', fontSize: '0.86rem' }}>Initializing Terminal...</p>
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
  const tmsUrl = buildBrokerTmsUrl(settings.brokerNumber);
  const healthGrade = computeHealthGrade(metrics.healthScore);

  const saveAccount = async (partial: Partial<Omit<AccountData, 'profile'>>) => {
    if (!activeAccount || isFamilyView) return;
    await saveAccountFields(activeAccount.profile.userKey, partial);
    await reloadAll();
  };

  return (
    <div className="ms-root" data-theme={settings.theme}>
      <div className="ms-shell">
        {/* Sticky Top Market Ticker Strip */}
        <div className="ms-ticker-strip">
          <div className="ms-ticker-inner">
            <div className="ms-ticker-group">
              <span className={`ms-pill ${marketStatus.isOpen ? 'open' : 'closed'}`}>
                <span className="ms-dot" />
                {marketStatus.label}
              </span>
              <span className="ms-mono" style={{ color: 'var(--text-muted)' }}>
                {marketStatus.kathmanduTimeStr} • {marketStatus.countdownLabel}
              </span>

              {globalState.marketCache?.nepseIndex && (
                <>
                  <span className="ms-ticker-sep" />
                  <span className="ms-mono">
                    NEPSE <strong>{globalState.marketCache.nepseIndex.value.toFixed(2)}</strong>{' '}
                    <span
                      className={
                        globalState.marketCache.nepseIndex.change >= 0 ? 'ms-pos' : 'ms-neg'
                      }
                    >
                      ({globalState.marketCache.nepseIndex.change >= 0 ? '+' : ''}
                      {globalState.marketCache.nepseIndex.changePct.toFixed(2)}%)
                    </span>
                  </span>
                </>
              )}

              {breadth.total > 0 && (
                <>
                  <span className="ms-ticker-sep" />
                  <div className="ms-breadth-bar ms-num" title="Intraday portfolio breadth">
                    <span className="ms-pos">{breadth.advancers}↑</span>
                    <div className="ms-breadth-track">
                      <div
                        style={{
                          width: `${(breadth.advancers / breadth.total) * 100}%`,
                          background: 'var(--green)',
                        }}
                      />
                      <div
                        style={{
                          width: `${(breadth.unchanged / breadth.total) * 100}%`,
                          background: 'var(--text-dim)',
                          opacity: 0.4,
                        }}
                      />
                      <div
                        style={{
                          width: `${(breadth.decliners / breadth.total) * 100}%`,
                          background: 'var(--red)',
                        }}
                      />
                    </div>
                    <span className="ms-neg">{breadth.decliners}↓</span>
                  </div>
                </>
              )}
            </div>

            <div className="ms-ticker-group">
              <span style={{ color: 'var(--text-dim)' }}>
                LTP {formatRelativeTime(globalState.marketCache?.fetchedAt)}
                {globalState.marketCache?.source ? ` (${globalState.marketCache.source})` : ''}
              </span>
              <button
                type="button"
                className="ms-btn sm"
                disabled={refreshingLtp}
                onClick={handleRefreshMarket}
                title="Refresh Live Market LTP"
              >
                <IconSync size={13} className={refreshingLtp ? 'ms-spin' : ''} />
                LTP
              </button>
              <button
                type="button"
                className="ms-btn sm"
                onClick={() => setCmdOpen(true)}
                title="Open Command Palette (Ctrl+K / Cmd+K)"
              >
                <IconCommand size={13} />
                <span>Jump</span>
                <span className="ms-kbd">⌘K</span>
              </button>
            </div>
          </div>
        </div>

        <div className="ms-container">
          {/* Main Header & Controls */}
          <header className="ms-header">
            <div className="ms-title-block">
              <h1>
                <span>Mero Share Analytics</span>
                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-dim)' }} className="ms-mono">
                  v{currentVersion}
                </span>
              </h1>
              <div className="ms-meta-row">
                <span>{metrics.holdings.length} Holdings</span>
                <span>•</span>
                <span>Synced {formatRelativeTime(activeAccount?.lastUpdated)}</span>
                {isFamilyView && (
                  <>
                    <span>•</span>
                    <span style={{ color: 'var(--accent-strong)', fontWeight: 700 }}>
                      Consolidated across {accounts.length} BOIDs
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="ms-toolbar">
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
                {hiddenNumbers ? <IconEyeOff size={15} /> : <IconEye size={15} />}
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
                <IconDownload size={14} /> PDF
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
                {settings.theme === 'dark' ? <IconSun size={15} /> : <IconMoon size={15} />}
              </button>

              <button
                type="button"
                className="ms-btn icon-only"
                title="Settings & Encrypted Backup"
                onClick={() => setSettingsOpen(true)}
              >
                <IconSettings size={15} />
              </button>

              {mode === 'injected' ? (
                <>
                  <button
                    type="button"
                    className="ms-btn primary"
                    disabled={Boolean(syncProgress)}
                    onClick={handleSync}
                  >
                    <IconSync size={14} className={syncProgress ? 'ms-spin' : ''} />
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
                      <IconClose size={15} />
                    </button>
                  )}
                </>
              ) : (
                <button type="button" className="ms-btn primary" onClick={handleSync}>
                  Open Mero Share <IconExternal size={14} />
                </button>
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

          {/* What's New Banner */}
          {showWhatsNew && (
            <div className="ms-banner info">
              <div>
                <strong>Upgraded to v{currentVersion} Terminal UI!</strong> New: Interactive Portfolio
                Treemap Heatmap, <code>⌘K</code> Command Palette, NEPSE Stress-Test Simulator, Live
                Session Countdown & Portfolio Breadth Ribbon, Smart Insights, and fixed Brave/Chrome
                live feed permissions.
              </div>
              <button
                type="button"
                className="ms-btn sm"
                onClick={async () => {
                  await storageSet({ changelogSeenVersion: currentVersion });
                  await reloadAll();
                }}
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Only shown if browser actually lacks host permissions (e.g. Firefox user revoked them) */}
          {!hasOptPerms && (
            <div className="ms-banner warn">
              <div>
                <strong>Live Market LTP & ShareSansar Access Disabled</strong> — allow read-only host
                access so prices and dividend alerts refresh automatically.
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

          {/* Executive Hero Portfolio Panel */}
          <section className="ms-hero" aria-label="Portfolio summary">
            <div>
              <p className="ms-hero-eyebrow">
                {isFamilyView ? 'Consolidated Family Net Worth' : 'Live Portfolio Valuation'}
              </p>
              <p className="ms-hero-value ms-num">
                {formatCurrency(metrics.totalValue, nf, { hidden: hiddenNumbers })}
              </p>
              <div className="ms-hero-deltas ms-num">
                <span className={`ms-delta-chip ${metrics.totalDayPL >= 0 ? 'pos' : 'neg'}`}>
                  Today {formatCurrency(metrics.totalDayPL, nf, { signed: true, compact: true, hidden: hiddenNumbers })} (
                  {formatPercent(metrics.totalDayPLPct, { hidden: hiddenNumbers })})
                </span>
                <span className={`ms-delta-chip ${metrics.totalPL >= 0 ? 'pos' : 'neg'}`}>
                  Total {formatCurrency(metrics.totalPL, nf, { signed: true, compact: true, hidden: hiddenNumbers })} (
                  {formatPercent(metrics.totalPLPct, { hidden: hiddenNumbers })})
                </span>
                {metrics.projectedValueWithBonus > metrics.totalValue && (
                  <span className="ms-delta-chip" style={{ color: 'var(--amber)' }}>
                    Incl. Bonus:{' '}
                    {formatCurrency(metrics.projectedValueWithBonus, nf, {
                      compact: true,
                      hidden: hiddenNumbers,
                    })}
                  </span>
                )}
              </div>
            </div>

            <div className="ms-hero-stats ms-num">
              <div className="ms-hero-stat">
                <div className="ms-hero-stat-lbl">Net Walk-Away Cash</div>
                <div className="ms-hero-stat-val">
                  {formatCurrency(metrics.totalNetWalkAwayValue, nf, {
                    compact: true,
                    hidden: hiddenNumbers,
                  })}
                </div>
                <div className="ms-hero-stat-sub">
                  After{' '}
                  {formatCurrency(metrics.totalEstimatedFees + metrics.totalEstimatedCgt, nf, {
                    compact: true,
                    hidden: hiddenNumbers,
                  })}{' '}
                  fees & CGT
                </div>
              </div>

              <div className="ms-hero-stat">
                <div className="ms-hero-stat-lbl">Invested Capital</div>
                <div className="ms-hero-stat-val">
                  {formatCurrency(metrics.totalInvestment, nf, {
                    compact: true,
                    hidden: hiddenNumbers,
                  })}
                </div>
                <div className="ms-hero-stat-sub">
                  <span className="ms-pos">{metrics.stocksInProfit} Winners</span> •{' '}
                  <span className="ms-neg">{metrics.stocksInLoss} Losers</span>
                </div>
              </div>

              <div
                className="ms-hero-stat clickable"
                onClick={() => setActiveTab('analytics')}
                title="Inspect HHI, Risk & Stress Test"
              >
                <div className="ms-hero-stat-lbl">Health & HHI Grade</div>
                <div
                  className="ms-hero-stat-val"
                  style={{
                    color:
                      metrics.healthScore >= 70
                        ? 'var(--green)'
                        : metrics.healthScore >= 45
                        ? 'var(--amber)'
                        : 'var(--red)',
                  }}
                >
                  {healthGrade} • {metrics.healthScore}/100
                </div>
                <div className="ms-hero-stat-sub">
                  HHI {metrics.hhiIndex} • {metrics.sectors.length} sectors
                </div>
              </div>

              <div
                className="ms-hero-stat clickable"
                onClick={() => {
                  if (!isFamilyView) {
                    setGoalDraft(String(activeGoal));
                    setGoalModalOpen(true);
                  }
                }}
                title={isFamilyView ? 'Combined family target' : 'Click to edit target'}
              >
                <div className="ms-hero-stat-lbl">Goal Progress</div>
                <div className="ms-hero-stat-val">
                  {hiddenNumbers ? '••%' : `${goalPct.toFixed(1)}%`}
                </div>
                <div className="ms-hero-stat-sub">
                  of {formatCurrency(activeGoal, nf, { compact: true, hidden: hiddenNumbers })}
                </div>
                <div className="ms-progress-track">
                  <div className="ms-progress-fill" style={{ width: `${goalPct}%` }} />
                </div>
              </div>
            </div>
          </section>

          {/* Smart Actionable Insights Strip */}
          {smartInsights.length > 0 && (
            <div className="ms-insights-grid">
              {smartInsights.map((ins) => (
                <button
                  key={ins.id}
                  type="button"
                  className={`ms-insight-card ${ins.severity}`}
                  onClick={() => {
                    if (ins.actionSymbol) setDrawerSymbol(ins.actionSymbol);
                    else if (ins.actionTab) setActiveTab(ins.actionTab);
                  }}
                >
                  <div className="ms-insight-tag">{ins.tag}</div>
                  <div className="ms-insight-title">{ins.headline}</div>
                  <div className="ms-insight-detail">{ins.detail}</div>
                </button>
              ))}
            </div>
          )}

          {/* Tabs Navigation */}
          <nav className="ms-tabs" aria-label="Dashboard sections">
            <button
              type="button"
              className={`ms-tab ${activeTab === 'overview' ? 'active' : ''}`}
              onClick={() => setActiveTab('overview')}
            >
              <IconActivity size={15} /> Overview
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
              className={`ms-tab ${activeTab === 'heatmap' ? 'active' : ''}`}
              onClick={() => setActiveTab('heatmap')}
            >
              <IconGrid size={14} /> Heatmap
            </button>
            <button
              type="button"
              className={`ms-tab ${activeTab === 'analytics' ? 'active' : ''}`}
              onClick={() => setActiveTab('analytics')}
            >
              Stress Test, Tax & Rebalance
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

              <div className="ms-grid two">
                <div className="ms-card">
                  <div className="ms-card-title">
                    <span>Sector Allocation</span>
                    <span style={{ fontSize: '0.73rem', color: 'var(--text-dim)' }}>
                      Click slice to filter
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
                    <p style={{ margin: 0, color: 'var(--text-dim)', fontSize: '0.82rem' }}>
                      No portfolio synced yet. Open Mero Share and click <strong>Sync</strong>.
                    </p>
                  )}
                </div>

                <div className="ms-card">
                  <div className="ms-card-title">
                    <span>Top 5 Portfolio Heavyweights</span>
                    <button
                      type="button"
                      className="ms-btn sm"
                      onClick={() => setActiveTab('heatmap')}
                    >
                      Full Heatmap
                    </button>
                  </div>
                  {metrics.heavyweights.length === 0 ? (
                    <p style={{ margin: 0, color: 'var(--text-dim)', fontSize: '0.82rem' }}>
                      No holdings yet.
                    </p>
                  ) : (
                    metrics.heavyweights.map((h, i) => {
                      const maxW = metrics.heavyweights[0]?.weightPct || 1;
                      const fillPct = (h.weightPct / maxW) * 100;
                      return (
                        <div
                          className="ms-bar-row"
                          key={h.symbol}
                          style={{ cursor: 'pointer' }}
                          onClick={() => setDrawerSymbol(h.symbol)}
                        >
                          <span style={{ width: 20, color: 'var(--text-dim)', fontWeight: 700 }} className="ms-mono">
                            #{i + 1}
                          </span>
                          <span style={{ width: 72, fontWeight: 700 }} className="ms-mono">
                            {maskText(h.symbol, hiddenNames)}
                          </span>
                          <div className="ms-bar-track">
                            <div
                              className="ms-bar-fill"
                              style={{ width: `${fillPct}%`, background: 'var(--accent)' }}
                            />
                          </div>
                          <span style={{ width: 88, textAlign: 'right', fontWeight: 700 }} className="ms-num">
                            {formatCurrency(h.liveValue, nf, { compact: true, hidden: hiddenNumbers })}
                          </span>
                          <span style={{ width: 46, textAlign: 'right', color: 'var(--text-dim)' }} className="ms-num">
                            {hiddenNumbers ? '••%' : `${h.weightPct.toFixed(1)}%`}
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="ms-grid two">
                <div className="ms-card">
                  <div className="ms-card-title">Today's Intraday Movers</div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                    <div>
                      <div style={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--green)', textTransform: 'uppercase', marginBottom: 8 }}>
                        Top Gainers
                      </div>
                      {metrics.dailyGainers.length === 0 ? (
                        <p style={{ margin: 0, fontSize: '0.76rem', color: 'var(--text-dim)' }}>No gainers</p>
                      ) : (
                        metrics.dailyGainers.map((h) => (
                          <div
                            key={h.symbol}
                            style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, fontSize: '0.78rem', cursor: 'pointer' }}
                            onClick={() => setDrawerSymbol(h.symbol)}
                            className="ms-num"
                          >
                            <strong className="ms-mono">{maskText(h.symbol, hiddenNames)}</strong>
                            <span className="ms-pos">{formatPercent(h.dailyChangePct)}</span>
                          </div>
                        ))
                      )}
                    </div>
                    <div>
                      <div style={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--red)', textTransform: 'uppercase', marginBottom: 8 }}>
                        Top Losers
                      </div>
                      {metrics.dailyLosers.length === 0 ? (
                        <p style={{ margin: 0, fontSize: '0.76rem', color: 'var(--text-dim)' }}>No losers</p>
                      ) : (
                        metrics.dailyLosers.map((h) => (
                          <div
                            key={h.symbol}
                            style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, fontSize: '0.78rem', cursor: 'pointer' }}
                            onClick={() => setDrawerSymbol(h.symbol)}
                            className="ms-num"
                          >
                            <strong className="ms-mono">{maskText(h.symbol, hiddenNames)}</strong>
                            <span className="ms-neg">{formatPercent(h.dailyChangePct)}</span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>

                <div className="ms-card">
                  <div className="ms-card-title">Overall Portfolio Leaders & Drags</div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                    <div>
                      <div style={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--green)', textTransform: 'uppercase', marginBottom: 8 }}>
                        Biggest Winners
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
                            <strong className="ms-mono">{maskText(h.symbol, hiddenNames)}</strong>
                            <span className="ms-pos">
                              {formatCurrency(h.liveGainLoss, nf, { compact: true, signed: true, hidden: hiddenNumbers })}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                    <div>
                      <div style={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--red)', textTransform: 'uppercase', marginBottom: 8 }}>
                        Biggest Losers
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
                            <strong className="ms-mono">{maskText(h.symbol, hiddenNames)}</strong>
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

          {/* TAB: HOLDINGS */}
          {activeTab === 'holdings' && (
            <div>
              <div className="ms-filter-bar">
                <div className="ms-search-wrap">
                  <IconSearch size={15} />
                  <input
                    ref={searchInputRef}
                    className="ms-input"
                    placeholder="Filter by symbol or sector... (Press /)"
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
                          Total Return
                        </th>
                        <th className="num">Breakeven / 20%</th>
                        <th className="num">Quick</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredHoldings.length === 0 ? (
                        <tr>
                          <td colSpan={11} style={{ textAlign: 'center', padding: 36, color: 'var(--text-dim)' }}>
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
                          const railPct =
                            h.goalPrice20 > 0
                              ? Math.max(4, Math.min(100, (h.liveLtp / h.goalPrice20) * 100))
                              : 0;
                          return (
                            <tr
                              key={h.symbol}
                              className="clickable-row"
                              onClick={() => setDrawerSymbol(h.symbol)}
                            >
                              <td>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                  <strong className="ms-mono">{maskText(h.symbol, hiddenNames)}</strong>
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
                                <span style={{ fontSize: '0.73rem', color: 'var(--text-dim)' }}>
                                  {maskText(h.sector, hiddenNames)}
                                </span>
                              </td>
                              <td className="num ms-mono">
                                {hiddenNumbers ? '••••' : formatNumber(h.units, nf)}
                                {h.pendingBonusUnits > 0 && (
                                  <div style={{ fontSize: '0.66rem', color: 'var(--amber)' }}>
                                    +{h.pendingBonusUnits} bonus
                                  </div>
                                )}
                              </td>
                              <td className="num ms-mono" style={{ fontWeight: 700, color: 'var(--accent-strong)' }}>
                                {hiddenNumbers ? '••••' : h.liveLtp.toFixed(2)}
                              </td>
                              <td
                                className={`num ms-mono ${
                                  h.dailyPL > 0 ? 'ms-pos' : h.dailyPL < 0 ? 'ms-neg' : ''
                                }`}
                              >
                                <div style={{ fontWeight: 700 }}>
                                  {formatPercent(h.dailyChangePct, { decimals: 2 })}
                                </div>
                                <div style={{ fontSize: '0.67rem', opacity: 0.85 }}>
                                  {formatCurrency(h.dailyPL, nf, {
                                    signed: true,
                                    compact: true,
                                    hidden: hiddenNumbers,
                                  })}
                                </div>
                              </td>
                              <td className="num ms-mono">
                                {hiddenNumbers ? '•••' : h.cost.toFixed(2)}
                                {h.pendingBonusUnits > 0 && (
                                  <div style={{ fontSize: '0.66rem', color: 'var(--amber)' }}>
                                    Adj {hiddenNumbers ? '•••' : h.adjustedWacc.toFixed(2)}
                                  </div>
                                )}
                              </td>
                              <td className="num ms-mono" style={{ fontWeight: 700 }}>
                                {formatCurrency(h.liveValue, nf, { hidden: hiddenNumbers })}
                              </td>
                              <td
                                className="num ms-mono"
                                style={{
                                  fontWeight: 700,
                                  color:
                                    h.weightPct > settings.concentrationThresholdPct
                                      ? 'var(--red)'
                                      : 'var(--text-muted)',
                                }}
                              >
                                {hiddenNumbers ? '••%' : `${h.weightPct.toFixed(1)}%`}
                              </td>
                              <td className="num ms-mono">
                                <span className={`ms-badge ${h.liveGainLoss >= 0 ? 'green' : 'red'}`}>
                                  {formatCurrency(h.liveGainLoss, nf, {
                                    signed: true,
                                    compact: true,
                                    hidden: hiddenNumbers,
                                  })}{' '}
                                  ({formatPercent(h.liveGainLossPct, { decimals: 1, hidden: hiddenNumbers })})
                                </span>
                              </td>
                              <td className="num ms-mono" style={{ fontSize: '0.72rem' }}>
                                <div>
                                  {h.liveGainLoss < 0 ? (
                                    <span style={{ color: 'var(--amber)', fontWeight: 700 }}>
                                      BE {hiddenNumbers ? '•••' : h.breakevenPrice.toFixed(1)}
                                    </span>
                                  ) : (
                                    <span className="ms-pos" style={{ fontWeight: 700 }}>
                                      In Profit
                                    </span>
                                  )}
                                  <span style={{ color: 'var(--text-dim)', marginLeft: 5 }}>
                                    / {hiddenNumbers ? '•••' : h.goalPrice20.toFixed(0)}
                                  </span>
                                </div>
                                <div className="ms-price-rail">
                                  <div
                                    className="ms-price-rail-fill"
                                    style={{
                                      width: `${railPct}%`,
                                      background: h.liveGainLoss >= 0 ? 'var(--green)' : 'var(--amber)',
                                    }}
                                  />
                                </div>
                              </td>
                              <td
                                className="num"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="ms-row-actions">
                                  <button
                                    type="button"
                                    className="ms-btn sm icon-only"
                                    title="Exit & WACC Calculator"
                                    onClick={() => {
                                      setCalcSymbol(h.symbol);
                                      setActiveTab('calculators');
                                    }}
                                  >
                                    <IconCalculator size={13} />
                                  </button>
                                  {tmsUrl && (
                                    <a
                                      href={tmsUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="ms-btn sm"
                                      title={`Open Broker TMS #${settings.brokerNumber}`}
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
                          <td colSpan={2}>
                            Filtered Total ({filteredHoldings.length} scrips)
                          </td>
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
              <p style={{ fontSize: '0.73rem', color: 'var(--text-dim)', marginTop: 10 }}>
                Click any row for Lots, 5%/7.5% CGT countdown, Bonus WACC, Research links & Notes •
                Shortcuts: <span className="ms-kbd">⌘K</span> Command Palette •{' '}
                <span className="ms-kbd">/</span> Search • <span className="ms-kbd">H</span> Privacy •{' '}
                <span className="ms-kbd">D</span> Theme
              </p>
            </div>
          )}

          {/* TAB: STRESS TEST, ANALYTICS, TAX & REBALANCER */}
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
              portfolioGoal={activeGoal}
              investorType={settings.defaultInvestorType}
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

      {/* Command Palette (Ctrl/Cmd + K) */}
      <CommandPalette
        open={cmdOpen}
        holdings={metrics.holdings}
        watchlist={activeWatchlist}
        onClose={() => setCmdOpen(false)}
        onSelectHolding={(sym) => setDrawerSymbol(sym)}
        onNavigateTab={(tab) => setActiveTab(tab as TabKey)}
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

      {/* Goal Editor Modal */}
      <Modal
        open={goalModalOpen}
        title="Set Portfolio Value Goal"
        subtitle="Track your milestone progress in the executive banner."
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
