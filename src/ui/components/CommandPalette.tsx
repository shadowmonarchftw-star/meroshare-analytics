import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { EnrichedHolding, WatchlistItem } from '../../shared/types';
import { formatPercent } from '../../shared/format';
import { IconSearch } from './Icons';

export interface CommandAction {
  id: string;
  group: 'Stocks' | 'Navigation' | 'Actions';
  label: string;
  sublabel?: string;
  badge?: string;
  badgeClass?: string;
  run: () => void;
}

interface Props {
  open: boolean;
  holdings: EnrichedHolding[];
  watchlist: WatchlistItem[];
  onClose: () => void;
  onSelectHolding: (symbol: string) => void;
  onNavigateTab: (tab: string) => void;
  onRunAction: (action: 'sync' | 'refresh_ltp' | 'toggle_privacy' | 'toggle_theme' | 'pdf' | 'csv' | 'settings') => void;
}

export function CommandPalette({
  open,
  holdings,
  watchlist,
  onClose,
  onSelectHolding,
  onNavigateTab,
  onRunAction,
}: Props) {
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIdx(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const allItems = useMemo<CommandAction[]>(() => {
    const stockItems: CommandAction[] = holdings.map((h) => ({
      id: `stock_${h.symbol}`,
      group: 'Stocks',
      label: h.symbol,
      sublabel: `${h.sector} • ${h.units} units • LTP Rs. ${h.liveLtp.toFixed(2)}`,
      badge: formatPercent(h.dailyChangePct, { decimals: 1 }),
      badgeClass: h.dailyChangePct >= 0 ? 'green' : 'red',
      run: () => onSelectHolding(h.symbol),
    }));

    const watchItems: CommandAction[] = watchlist
      .filter((w) => !holdings.some((h) => h.symbol === w.symbol))
      .map((w) => ({
        id: `watch_${w.symbol}`,
        group: 'Stocks',
        label: w.symbol,
        sublabel: `Watchlist${w.targetBuyPrice ? ` • Target Rs. ${w.targetBuyPrice}` : ''}`,
        badge: 'Watch',
        badgeClass: 'blue',
        run: () => onNavigateTab('alerts'),
      }));

    const navItems: CommandAction[] = [
      { id: 'nav_overview', group: 'Navigation', label: 'Go to Overview & Equity Curve', run: () => onNavigateTab('overview') },
      { id: 'nav_holdings', group: 'Navigation', label: 'Go to Holdings Table', run: () => onNavigateTab('holdings') },
      { id: 'nav_heatmap', group: 'Navigation', label: 'Go to Portfolio Treemap Heatmap', run: () => onNavigateTab('heatmap') },
      { id: 'nav_analytics', group: 'Navigation', label: 'Go to Analytics, Stress Test, Tax & Rebalancer', run: () => onNavigateTab('analytics') },
      { id: 'nav_corporate', group: 'Navigation', label: 'Go to Corporate Actions & IPO/ASBA', run: () => onNavigateTab('corporate') },
      { id: 'nav_calc', group: 'Navigation', label: 'Go to NEPSE Calculators (Exit, WACC, Sizing)', run: () => onNavigateTab('calculators') },
      { id: 'nav_alerts', group: 'Navigation', label: 'Go to Price Alerts & Watchlist', run: () => onNavigateTab('alerts') },
    ];

    const actionItems: CommandAction[] = [
      { id: 'act_sync', group: 'Actions', label: 'Sync Mero Share Portfolio & ASBA', run: () => onRunAction('sync') },
      { id: 'act_ltp', group: 'Actions', label: 'Refresh Live NEPSE LTP Prices', run: () => onRunAction('refresh_ltp') },
      { id: 'act_privacy', group: 'Actions', label: 'Toggle Privacy Mode (Hide Numbers)', badge: 'H', run: () => onRunAction('toggle_privacy') },
      { id: 'act_theme', group: 'Actions', label: 'Toggle Dark / Light Terminal Theme', badge: 'D', run: () => onRunAction('toggle_theme') },
      { id: 'act_pdf', group: 'Actions', label: 'Export Portfolio Report (PDF)', run: () => onRunAction('pdf') },
      { id: 'act_csv', group: 'Actions', label: 'Export Holdings Spreadsheet (CSV)', run: () => onRunAction('csv') },
      { id: 'act_settings', group: 'Actions', label: 'Open Settings & AES-GCM Encrypted Backup', run: () => onRunAction('settings') },
    ];

    return [...stockItems, ...watchItems, ...navItems, ...actionItems];
  }, [holdings, watchlist, onSelectHolding, onNavigateTab, onRunAction]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allItems.slice(0, 14);
    return allItems
      .filter(
        (item) =>
          item.label.toLowerCase().includes(q) ||
          (item.sublabel?.toLowerCase().includes(q) ?? false) ||
          item.group.toLowerCase().includes(q)
      )
      .slice(0, 14);
  }, [allItems, query]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIdx((i) => Math.min(filtered.length - 1, i + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIdx((i) => Math.max(0, i - 1));
      } else if (e.key === 'Enter' && filtered[selectedIdx]) {
        e.preventDefault();
        filtered[selectedIdx].run();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, filtered, selectedIdx, onClose]);

  if (!open) return null;

  return (
    <div
      className="ms-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="ms-cmd-modal" role="dialog" aria-modal="true" aria-label="Command Palette">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '12px 16px',
            borderBottom: '1px solid var(--border)',
          }}
        >
          <IconSearch size={16} />
          <input
            ref={inputRef}
            type="text"
            placeholder="Jump to any scrip, calculator, tab, or action..."
            style={{
              flex: 1,
              border: 'none',
              background: 'transparent',
              color: 'var(--text)',
              fontSize: '0.9rem',
              outline: 'none',
              fontFamily: 'inherit',
            }}
            value={query}
            onInput={(e) => {
              setQuery((e.target as HTMLInputElement).value);
              setSelectedIdx(0);
            }}
          />
          <span className="ms-kbd">ESC</span>
        </div>

        <div style={{ maxHeight: 380, overflowY: 'auto', padding: '6px 0' }}>
          {filtered.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-dim)', fontSize: '0.82rem' }}>
              No matching scrips or commands.
            </div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                className={`ms-cmd-item ${idx === selectedIdx ? 'selected' : ''}`}
                onMouseEnter={() => setSelectedIdx(idx)}
                onClick={() => {
                  item.run();
                  onClose();
                }}
              >
                <div>
                  <div style={{ fontWeight: 700 }}>{item.label}</div>
                  {item.sublabel && (
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>{item.sublabel}</div>
                  )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  {item.badge && (
                    <span className={`ms-badge ${item.badgeClass || 'blue'} ms-num`}>
                      {item.badge}
                    </span>
                  )}
                  <span style={{ fontSize: '0.68rem', color: 'var(--text-dim)' }}>{item.group}</span>
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
