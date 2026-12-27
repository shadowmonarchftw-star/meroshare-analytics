import { render } from 'preact';
import { useCallback, useEffect, useMemo, useState } from 'preact/hooks';
import '../ui/styles/theme.css';
import type { AccountData, GlobalAppState } from '../shared/types';
import {
  getAppVersion,
  hasHostPermissions,
  openExtensionPage,
  requestHostPermissions,
  sendRuntimeMessage,
} from '../shared/browser';
import { OPTIONAL_DATA_ORIGINS } from '../shared/constants';
import { formatCurrency, formatPercent, formatRelativeTime } from '../shared/format';
import { getNepseMarketStatus } from '../shared/marketHours';
import { computePortfolioMetrics, consolidateFamilyAccounts } from '../finance/analytics';
import { computePortfolioBreadth } from '../finance/insights';
import { loadAllAccounts, loadGlobalState, setActiveUserKey } from '../storage/repository';
import {
  IconBell,
  IconExternal,
  IconEye,
  IconEyeOff,
  IconSettings,
  IconShield,
  IconSync,
} from '../ui/components/Icons';

const FAMILY_KEY = '__FAMILY__';

function PopupApp() {
  const [global, setGlobal] = useState<GlobalAppState | null>(null);
  const [accounts, setAccounts] = useState<AccountData[]>([]);
  const [selected, setSelected] = useState<string>('default');
  const [hidden, setHidden] = useState(false);
  const [hasPerms, setHasPerms] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const [g, accs, perms] = await Promise.all([
      loadGlobalState(),
      loadAllAccounts(),
      hasHostPermissions(OPTIONAL_DATA_ORIGINS),
    ]);
    setGlobal(g);
    setAccounts(accs);
    setHasPerms(perms);
    setSelected((prev) => {
      if (prev === FAMILY_KEY && accs.length > 1) return FAMILY_KEY;
      if (accs.some((a) => a.profile.userKey === prev)) return prev;
      return accs.some((a) => a.profile.userKey === g.activeUserKey)
        ? g.activeUserKey
        : accs[0]?.profile.userKey ?? 'default';
    });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const isFamily = selected === FAMILY_KEY && accounts.length > 1;
  const active = accounts.find((a) => a.profile.userKey === selected) ?? accounts[0] ?? null;

  const metrics = useMemo(() => {
    if (!global) return null;
    const marketData = global.marketCache?.data ?? {};
    if (isFamily) {
      const merged = consolidateFamilyAccounts(accounts);
      return computePortfolioMetrics({
        holdings: merged.holdings,
        marketData,
        bonusShares: merged.bonusShares,
        lots: merged.lots,
        settings: global.settings,
        scripDirectory: global.scripDirectory,
      });
    }
    return computePortfolioMetrics({
      holdings: active?.portfolio ?? [],
      marketData,
      bonusShares: active?.bonusShares ?? {},
      lots: active?.lots ?? [],
      settings: global.settings,
      scripDirectory: global.scripDirectory,
    });
  }, [global, accounts, active, isFamily]);

  if (!global || !metrics) {
    return (
      <div className="ms-root" data-theme="dark">
        <div className="ms-popup" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <span style={{ color: 'var(--text-dim)', fontSize: '0.8rem' }}>Loading...</span>
        </div>
      </div>
    );
  }

  const nf = global.settings.numberFormat;
  const status = getNepseMarketStatus(new Date(), global.settings.customHolidays);
  const breadth = computePortfolioBreadth(metrics.holdings);
  const heldSet = new Set(metrics.holdings.map((h) => h.symbol));
  const matchedCorp = global.corporateActions.filter((c) => heldSet.has(c.symbol.toUpperCase()));
  const activeAlerts = (
    isFamily ? accounts.flatMap((a) => a.priceAlerts) : active?.priceAlerts ?? []
  ).filter((a) => !a.triggered && !a.muted);

  const topMovers = [...metrics.holdings]
    .filter((h) => Math.abs(h.dailyChangePct) > 0.05)
    .sort((a, b) => Math.abs(b.dailyPL) - Math.abs(a.dailyPL))
    .slice(0, 3);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await sendRuntimeMessage({ type: 'REFRESH_MARKET_DATA', force: true });
      await load();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="ms-root" data-theme={global.settings.theme}>
      <div className="ms-popup">
        {/* Top bar */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <div>
            <div style={{ fontWeight: 800, fontSize: '0.94rem', letterSpacing: '-0.02em' }}>
              Mero Share Analytics
            </div>
            <div style={{ fontSize: '0.68rem', color: 'var(--text-dim)' }} className="ms-mono">
              v{getAppVersion()} • {status.countdownLabel}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 5 }}>
            <button
              type="button"
              className="ms-btn sm icon-only"
              title="Privacy Mode"
              onClick={() => setHidden((v) => !v)}
            >
              {hidden ? <IconEyeOff size={14} /> : <IconEye size={14} />}
            </button>
            <button
              type="button"
              className="ms-btn sm icon-only"
              title="Refresh Live LTP"
              disabled={refreshing}
              onClick={handleRefresh}
            >
              <IconSync size={14} className={refreshing ? 'ms-spin' : ''} />
            </button>
            <button
              type="button"
              className="ms-btn sm icon-only"
              title="Settings"
              onClick={() => openExtensionPage('options.html')}
            >
              <IconSettings size={14} />
            </button>
          </div>
        </div>

        {/* Status + Account Switcher */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 12 }}>
          <span className={`ms-pill ${status.isOpen ? 'open' : 'closed'}`}>
            <span className="ms-dot" />
            {status.label}
          </span>
          <select
            className="ms-select"
            style={{ height: 29, fontSize: '0.73rem', maxWidth: 190 }}
            value={selected}
            onChange={async (e) => {
              const val = (e.target as HTMLSelectElement).value;
              setSelected(val);
              if (val !== FAMILY_KEY) {
                await setActiveUserKey(val);
                sendRuntimeMessage({ type: 'UPDATE_BADGE' }).catch(() => {});
              }
            }}
          >
            {accounts.length > 1 && <option value={FAMILY_KEY}>All Family ({accounts.length})</option>}
            {accounts.map((a) => (
              <option key={a.profile.userKey} value={a.profile.userKey}>
                {a.profile.label}
              </option>
            ))}
          </select>
        </div>

        {!hasPerms && (
          <div className="ms-banner warn" style={{ padding: '8px 10px', marginBottom: 12, fontSize: '0.73rem' }}>
            <span>Allow live LTP & ShareSansar</span>
            <button
              type="button"
              className="ms-btn sm primary"
              onClick={async () => {
                const ok = await requestHostPermissions(OPTIONAL_DATA_ORIGINS);
                setHasPerms(ok);
                if (ok) handleRefresh();
              }}
            >
              <IconShield size={12} /> Grant
            </button>
          </div>
        )}

        {/* Valuation Card */}
        <div className="ms-card" style={{ padding: 14, marginBottom: 12 }}>
          <div className="ms-card-label" style={{ marginBottom: 4 }}>
            <span>Net Worth</span>
            <span>{metrics.holdings.length} scrips</span>
          </div>
          <div style={{ fontSize: '1.5rem', fontWeight: 800, letterSpacing: '-0.03em' }} className="ms-num">
            {formatCurrency(metrics.totalValue, nf, { hidden })}
          </div>

          {breadth.total > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, fontSize: '0.7rem' }} className="ms-num">
              <span className="ms-pos">{breadth.advancers}↑</span>
              <div className="ms-breadth-track" style={{ flex: 1 }}>
                <div style={{ width: `${(breadth.advancers / breadth.total) * 100}%`, background: 'var(--green)' }} />
                <div style={{ width: `${(breadth.unchanged / breadth.total) * 100}%`, background: 'var(--text-dim)', opacity: 0.35 }} />
                <div style={{ width: `${(breadth.decliners / breadth.total) * 100}%`, background: 'var(--red)' }} />
              </div>
              <span className="ms-neg">{breadth.decliners}↓</span>
            </div>
          )}

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: 10,
              marginTop: 12,
              paddingTop: 10,
              borderTop: '1px solid var(--border)',
              fontSize: '0.75rem',
            }}
            className="ms-num"
          >
            <div>
              <div style={{ color: 'var(--text-dim)', fontSize: '0.66rem', fontWeight: 700 }}>TODAY'S P/L</div>
              <div style={{ fontWeight: 700 }} className={metrics.totalDayPL >= 0 ? 'ms-pos' : 'ms-neg'}>
                {formatCurrency(metrics.totalDayPL, nf, { signed: true, compact: true, hidden })} (
                {formatPercent(metrics.totalDayPLPct, { decimals: 1, hidden })})
              </div>
            </div>
            <div>
              <div style={{ color: 'var(--text-dim)', fontSize: '0.66rem', fontWeight: 700 }}>TOTAL P/L</div>
              <div style={{ fontWeight: 700 }} className={metrics.totalPL >= 0 ? 'ms-pos' : 'ms-neg'}>
                {formatCurrency(metrics.totalPL, nf, { signed: true, compact: true, hidden })} (
                {formatPercent(metrics.totalPLPct, { decimals: 1, hidden })})
              </div>
            </div>
          </div>
        </div>

        {/* Top 3 Intraday Drivers */}
        {topMovers.length > 0 && (
          <div className="ms-card" style={{ padding: '10px 12px', marginBottom: 12 }}>
            <div style={{ fontSize: '0.66rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-dim)', marginBottom: 6 }}>
              Top Intraday Drivers
            </div>
            {topMovers.map((h) => (
              <div
                key={h.symbol}
                style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.76rem', padding: '3px 0' }}
                className="ms-mono"
              >
                <strong>{h.symbol}</strong>
                <span className={h.dailyPL >= 0 ? 'ms-pos' : 'ms-neg'}>
                  {formatCurrency(h.dailyPL, nf, { signed: true, compact: true, hidden })} (
                  {formatPercent(h.dailyChangePct, { decimals: 1 })})
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Quick Status Tiles */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 12 }}>
          <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, padding: 10 }}>
            <div style={{ fontSize: '0.66rem', color: 'var(--text-dim)', display: 'flex', alignItems: 'center', gap: 4 }}>
              <IconBell size={12} /> Active Alerts
            </div>
            <div style={{ fontWeight: 800, fontSize: '1.02rem', marginTop: 2 }} className="ms-num">
              {activeAlerts.length}
            </div>
          </div>
          <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, padding: 10 }}>
            <div style={{ fontSize: '0.66rem', color: 'var(--text-dim)' }}>Dividends / Rights</div>
            <div
              style={{
                fontWeight: 800,
                fontSize: '1.02rem',
                marginTop: 2,
                color: matchedCorp.length > 0 ? 'var(--amber)' : 'var(--text)',
              }}
              className="ms-num"
            >
              {matchedCorp.length}
            </div>
          </div>
        </div>

        {/* Actions */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
          <button
            type="button"
            className="ms-btn accent"
            style={{ width: '100%' }}
            onClick={() => openExtensionPage('dashboard.html')}
          >
            Open Full Terminal Dashboard <IconExternal size={14} />
          </button>
          <a
            href="https://meroshare.cdsc.com.np/#/dashboard"
            target="_blank"
            rel="noopener noreferrer"
            className="ms-btn primary"
            style={{ width: '100%' }}
          >
            Open Mero Share to Sync <IconExternal size={14} />
          </a>
        </div>

        <div style={{ marginTop: 9, fontSize: '0.67rem', color: 'var(--text-dim)', textAlign: 'center' }}>
          Sync: {formatRelativeTime(active?.lastUpdated)} • LTP: {formatRelativeTime(global.marketCache?.fetchedAt)}
        </div>
      </div>
    </div>
  );
}

render(<PopupApp />, document.getElementById('app')!);
