import { render } from 'preact';
import { useCallback, useEffect, useMemo, useState } from 'preact/hooks';
import '../ui/styles/theme.css';
import type { AccountData, GlobalAppState } from '../shared/types';
import {
  hasHostPermissions,
  onStorageChanged,
  openExtensionPage,
  requestHostPermissions,
  sendRuntimeMessage,
} from '../shared/browser';
import { OPTIONAL_DATA_ORIGINS } from '../shared/constants';
import { formatCurrency, formatPercent, formatRelativeTime } from '../shared/format';
import { getNepseMarketStatus } from '../shared/marketHours';
import { computePortfolioMetrics, consolidateFamilyAccounts } from '../finance/analytics';
import { loadAllAccounts, loadGlobalState, setActiveUserKey } from '../storage/repository';
import { IconEye, IconEyeOff, IconSettings, IconSync } from '../ui/components/Icons';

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
    return onStorageChanged(load);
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
        positionPartsBySymbol: merged.positionPartsBySymbol,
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
          <span style={{ color: 'var(--text-dim)', fontSize: '0.8rem' }}>Loading…</span>
        </div>
      </div>
    );
  }

  const nf = global.settings.numberFormat;
  const status = getNepseMarketStatus(new Date(), global.settings.customHolidays);
  const asOf = global.marketCache?.asOf;
  const session = !asOf || asOf === status.kathmanduDateStr ? 'today' : `on ${asOf}`;
  const topMovers = [...metrics.holdings]
    .filter((h) => Math.abs(h.dailyChangePct) > 0.05)
    .sort((a, b) => Math.abs(b.dailyPL) - Math.abs(a.dailyPL))
    .slice(0, 4);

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
        {/* Minimal header */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingBottom: 12,
            borderBottom: '1px solid var(--border)',
            marginBottom: 14,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <strong style={{ fontSize: '0.88rem', letterSpacing: '-0.02em' }}>MeroShare</strong>
            <span className={`ms-status-dot ${status.isOpen ? 'live' : ''}`} />
            <span style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }} className="ms-mono">
              {status.isOpen ? status.countdownLabel : 'Closed'}
            </span>
          </div>
          <div style={{ display: 'flex', gap: 2 }}>
            <button
              type="button"
              className="ms-btn sm ghost icon-only"
              onClick={() => setHidden((v) => !v)}
              title="Privacy"
            >
              {hidden ? <IconEyeOff size={14} /> : <IconEye size={14} />}
            </button>
            <button
              type="button"
              className="ms-btn sm ghost icon-only"
              disabled={refreshing}
              onClick={handleRefresh}
              title="Refresh LTP"
            >
              <IconSync size={13} className={refreshing ? 'ms-spin' : ''} />
            </button>
            <button
              type="button"
              className="ms-btn sm ghost icon-only"
              onClick={() => openExtensionPage('options.html')}
              title="Settings"
            >
              <IconSettings size={14} />
            </button>
          </div>
        </div>

        {accounts.length > 1 && (
          <div style={{ marginBottom: 12 }}>
            <select
              className="ms-select"
              style={{ width: '100%', height: 30, fontSize: '0.76rem' }}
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
              <option value={FAMILY_KEY}>All Family Accounts ({accounts.length})</option>
              {accounts.map((a) => (
                <option key={a.profile.userKey} value={a.profile.userKey}>
                  {a.profile.label}
                </option>
              ))}
            </select>
          </div>
        )}

        {!hasPerms && (
          <div className="ms-notice" style={{ padding: '8px 10px', marginBottom: 12, fontSize: '0.74rem' }}>
            <span>Enable live LTP feeds</span>
            <button
              type="button"
              className="ms-btn sm primary"
              onClick={async () => {
                const ok = await requestHostPermissions(OPTIONAL_DATA_ORIGINS);
                setHasPerms(ok);
                if (ok) handleRefresh();
              }}
            >
              Allow
            </button>
          </div>
        )}

        {/* Open Ledger Net Worth */}
        <div style={{ paddingBottom: 14, borderBottom: '1px solid var(--border)', marginBottom: 14 }}>
          <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>
            Portfolio · {metrics.holdings.length} scrips
          </div>
          <div
            style={{ fontSize: '1.65rem', fontWeight: 600, letterSpacing: '-0.04em', marginTop: 3 }}
            className="ms-num"
          >
            {formatCurrency(metrics.totalValue, nf, { hidden })}
          </div>
          <div
            style={{ display: 'flex', gap: 14, marginTop: 8, fontSize: '0.76rem' }}
            className="ms-mono"
          >
            <span className={metrics.totalDayPL >= 0 ? 'ms-pos' : 'ms-neg'}>
              {formatCurrency(metrics.totalDayPL, nf, { signed: true, compact: true, hidden })} (
              {formatPercent(metrics.totalDayPLPct, { decimals: 1, hidden })}) {session}
            </span>
            <span className={metrics.totalPL >= 0 ? 'ms-pos' : 'ms-neg'}>
              {formatPercent(metrics.totalPLPct, { decimals: 1, hidden })} total
            </span>
          </div>
        </div>

        {/* Movers */}
        {topMovers.length > 0 && (
          <div style={{ marginBottom: 14 }}>
            <div style={{ fontSize: '0.71rem', color: 'var(--text-dim)', marginBottom: 6 }}>
              Top movers {session}
            </div>
            {topMovers.map((h) => (
              <div
                key={h.symbol}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  padding: '5px 0',
                  borderBottom: '1px solid var(--border)',
                  fontSize: '0.78rem',
                }}
                className="ms-mono"
              >
                <span>{h.symbol}</span>
                <span className={h.dailyPL >= 0 ? 'ms-pos' : 'ms-neg'}>
                  {formatCurrency(h.dailyPL, nf, { signed: true, compact: true, hidden })} (
                  {formatPercent(h.dailyChangePct, { decimals: 1 })})
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Actions */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <button
            type="button"
            className="ms-btn primary"
            onClick={() => openExtensionPage('dashboard.html')}
          >
            Open Dashboard
          </button>
          <a
            href="https://meroshare.cdsc.com.np/#/dashboard"
            target="_blank"
            rel="noopener noreferrer"
            className="ms-btn"
          >
            Mero Share
          </a>
        </div>

        <div style={{ marginTop: 10, fontSize: '0.68rem', color: 'var(--text-dim)', textAlign: 'center' }} className="ms-mono">
          Synced {formatRelativeTime(active?.lastUpdated)} · LTP{' '}
          {formatRelativeTime(global.marketCache?.fetchedAt)}
        </div>
      </div>
    </div>
  );
}

render(<PopupApp />, document.getElementById('app')!);
