import { useState } from 'preact/hooks';
import type {
  AlertCondition,
  MarketQuote,
  NumberFormatMode,
  PriceAlert,
  WatchlistItem,
} from '../../shared/types';
import { extractQuoteNumbers, lookupMarketQuote } from '../../finance/analytics';
import { formatCurrency, formatPercent } from '../../shared/format';
import { IconBell, IconPlus, IconTrash } from './Icons';

interface Props {
  initialSymbol?: string;
  alerts: PriceAlert[];
  watchlist: WatchlistItem[];
  marketData: Record<string, MarketQuote>;
  numberFormat: NumberFormatMode;
  hiddenNumbers: boolean;
  readOnlyFamilyMode: boolean;
  onSaveAlerts: (alerts: PriceAlert[]) => void;
  onSaveWatchlist: (items: WatchlistItem[]) => void;
}

const CONDITION_LABELS: Record<AlertCondition, string> = {
  above: 'Price >= Target (Rs.)',
  below: 'Price <= Target (Rs.)',
  pct_up: 'Daily Gain >= (%)',
  pct_down: 'Daily Drop <= (-%)',
  circuit: '±10% Circuit Breaker',
};

export function AlertsCenter({
  initialSymbol,
  alerts,
  watchlist,
  marketData,
  numberFormat,
  hiddenNumbers,
  readOnlyFamilyMode,
  onSaveAlerts,
  onSaveWatchlist,
}: Props) {
  const [symbol, setSymbol] = useState(initialSymbol ?? '');
  const [condition, setCondition] = useState<AlertCondition>('above');
  const [target, setTarget] = useState('');
  const [alertNote, setAlertNote] = useState('');

  const [watchSym, setWatchSym] = useState('');
  const [watchTarget, setWatchTarget] = useState('');
  const [watchNote, setWatchNote] = useState('');

  const addAlert = () => {
    const clean = symbol.trim().toUpperCase();
    const val = condition === 'circuit' ? 10 : parseFloat(target);
    if (!clean || !Number.isFinite(val) || val <= 0) return;

    const next: PriceAlert = {
      id: `alert_${clean}_${condition}_${Date.now()}`,
      symbol: clean,
      condition,
      target: val,
      triggered: false,
      muted: false,
      createdAt: new Date().toISOString(),
      note: alertNote.trim() || undefined,
    };
    onSaveAlerts([next, ...alerts]);
    setSymbol('');
    setTarget('');
    setAlertNote('');
  };

  const toggleRearm = (id: string) => {
    onSaveAlerts(
      alerts.map((a) => (a.id === id ? { ...a, triggered: false, triggeredAt: undefined } : a))
    );
  };

  const toggleMute = (id: string) => {
    onSaveAlerts(alerts.map((a) => (a.id === id ? { ...a, muted: !a.muted } : a)));
  };

  const removeAlert = (id: string) => {
    onSaveAlerts(alerts.filter((a) => a.id !== id));
  };

  const addWatch = () => {
    const clean = watchSym.trim().toUpperCase();
    if (!clean) return;
    if (watchlist.some((w) => w.symbol === clean)) return;
    const targetBuy = parseFloat(watchTarget);
    const next: WatchlistItem = {
      symbol: clean,
      targetBuyPrice: Number.isFinite(targetBuy) && targetBuy > 0 ? targetBuy : undefined,
      note: watchNote.trim() || undefined,
      addedAt: new Date().toISOString(),
    };
    onSaveWatchlist([next, ...watchlist]);
    setWatchSym('');
    setWatchTarget('');
    setWatchNote('');
  };

  const removeWatch = (sym: string) => {
    onSaveWatchlist(watchlist.filter((w) => w.symbol !== sym));
  };

  return (
    <div className="ms-grid two">
      {/* Multi-Alert Manager */}
      <div className="ms-card">
        <div className="ms-card-title">
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <IconBell size={16} /> Price & Circuit Alerts ({alerts.length})
          </span>
          <span className="ms-pill info">Multi-Alert per Scrip</span>
        </div>

        {!readOnlyFamilyMode && (
          <div style={{ background: 'var(--surface-2)', padding: 14, borderRadius: 12, marginBottom: 16 }}>
            <div className="ms-form-row">
              <div className="ms-field" style={{ marginBottom: 8 }}>
                <label>Symbol</label>
                <input
                  className="ms-input"
                  placeholder="e.g. NABIL"
                  value={symbol}
                  onInput={(e) => setSymbol((e.target as HTMLInputElement).value.toUpperCase())}
                />
              </div>
              <div className="ms-field" style={{ marginBottom: 8 }}>
                <label>Condition</label>
                <select
                  className="ms-select"
                  value={condition}
                  onChange={(e) => setCondition((e.target as HTMLSelectElement).value as AlertCondition)}
                >
                  {(Object.keys(CONDITION_LABELS) as AlertCondition[]).map((k) => (
                    <option key={k} value={k}>
                      {CONDITION_LABELS[k]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="ms-form-row">
              <div className="ms-field" style={{ marginBottom: 8 }}>
                <label>{condition === 'circuit' ? 'Threshold (%)' : 'Target Value'}</label>
                <input
                  type="number"
                  step="0.1"
                  className="ms-input ms-num"
                  disabled={condition === 'circuit'}
                  placeholder={condition === 'circuit' ? '10%' : 'Price or %'}
                  value={condition === 'circuit' ? '10' : target}
                  onInput={(e) => setTarget((e.target as HTMLInputElement).value)}
                />
              </div>
              <div className="ms-field" style={{ marginBottom: 8 }}>
                <label>Note (Optional)</label>
                <input
                  className="ms-input"
                  placeholder="Take profit / Stop loss"
                  value={alertNote}
                  onInput={(e) => setAlertNote((e.target as HTMLInputElement).value)}
                />
              </div>
            </div>
            <button type="button" className="ms-btn sm accent" onClick={addAlert}>
              <IconPlus size={14} /> Add Alert
            </button>
          </div>
        )}

        {alerts.length === 0 ? (
          <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-dim)' }}>
            No price alerts configured yet. Add target-high, stop-loss, or ±10% circuit alerts above.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {alerts.map((a) => {
              const q = lookupMarketQuote(marketData, a.symbol);
              const { price } = extractQuoteNumbers(q);
              return (
                <div
                  key={a.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    padding: '10px 12px',
                    borderRadius: 10,
                    background: 'var(--surface-2)',
                    border: `1px solid ${a.triggered ? 'rgba(16,185,129,0.4)' : 'var(--border)'}`,
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <strong>{a.symbol}</strong>
                      <span className="ms-badge blue">
                        {a.condition === 'above'
                          ? `>= Rs. ${a.target}`
                          : a.condition === 'below'
                          ? `<= Rs. ${a.target}`
                          : a.condition === 'circuit'
                          ? '±10% Circuit'
                          : `${a.condition === 'pct_up' ? '+' : '-'}${a.target}%`}
                      </span>
                      {a.triggered && <span className="ms-badge green">Triggered</span>}
                      {a.muted && <span className="ms-badge amber">Muted</span>}
                    </div>
                    <div style={{ fontSize: '0.73rem', color: 'var(--text-dim)', marginTop: 3 }} className="ms-num">
                      {price > 0 ? `${q?.closeOnly ? 'Previous close' : 'LTP'}: Rs. ${price}` : 'LTP pending'}
                      {a.note ? ` • ${a.note}` : ''}
                    </div>
                  </div>
                  {!readOnlyFamilyMode && (
                    <div style={{ display: 'flex', gap: 4 }}>
                      {a.triggered && (
                        <button type="button" className="ms-btn sm" onClick={() => toggleRearm(a.id)}>
                          Re-arm
                        </button>
                      )}
                      <button type="button" className="ms-btn sm" onClick={() => toggleMute(a.id)}>
                        {a.muted ? 'Unmute' : 'Mute'}
                      </button>
                      <button
                        type="button"
                        className="ms-btn sm icon-only danger"
                        onClick={() => removeAlert(a.id)}
                        aria-label="Delete alert"
                      >
                        <IconTrash size={13} />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Watchlist */}
      <div className="ms-card">
        <div className="ms-card-title">
          <span>Watchlist ({watchlist.length})</span>
          <span className="ms-pill">Track Non-Owned Scrips</span>
        </div>

        {!readOnlyFamilyMode && (
          <div style={{ background: 'var(--surface-2)', padding: 14, borderRadius: 12, marginBottom: 16 }}>
            <div className="ms-form-row">
              <div className="ms-field" style={{ marginBottom: 8 }}>
                <label>Scrip Symbol</label>
                <input
                  className="ms-input"
                  placeholder="e.g. SHIVM"
                  value={watchSym}
                  onInput={(e) => setWatchSym((e.target as HTMLInputElement).value.toUpperCase())}
                />
              </div>
              <div className="ms-field" style={{ marginBottom: 8 }}>
                <label>Target Entry Price (Rs.)</label>
                <input
                  type="number"
                  step="0.1"
                  className="ms-input ms-num"
                  placeholder="Optional"
                  value={watchTarget}
                  onInput={(e) => setWatchTarget((e.target as HTMLInputElement).value)}
                />
              </div>
            </div>
            <div className="ms-field" style={{ marginBottom: 8 }}>
              <label>Watch Thesis</label>
              <input
                className="ms-input"
                placeholder="Support level, upcoming dividend, breakout..."
                value={watchNote}
                onInput={(e) => setWatchNote((e.target as HTMLInputElement).value)}
              />
            </div>
            <button type="button" className="ms-btn sm primary" onClick={addWatch}>
              <IconPlus size={14} /> Add to Watchlist
            </button>
          </div>
        )}

        {watchlist.length === 0 ? (
          <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-dim)' }}>
            Your watchlist is empty. Add NEPSE scrips you are monitoring for entry prices.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {watchlist.map((w) => {
              const q = lookupMarketQuote(marketData, w.symbol);
              const { price, prevClose } = extractQuoteNumbers(q);
              const dayPct = prevClose > 0 && price > 0 ? ((price - prevClose) / prevClose) * 100 : 0;
              const distPct =
                w.targetBuyPrice && price > 0 ? ((price - w.targetBuyPrice) / w.targetBuyPrice) * 100 : null;
              return (
                <div
                  key={w.symbol}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    padding: '10px 12px',
                    borderRadius: 10,
                    background: 'var(--surface-2)',
                    border: '1px solid var(--border)',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <strong>{w.symbol}</strong>
                      <span className="ms-num" style={{ fontSize: '0.8rem', fontWeight: 700 }}>
                        {price > 0 ? formatCurrency(price, numberFormat, { decimals: 2 }) : 'N/A'}
                      </span>
                      {price > 0 && (
                        <span className={`ms-badge ${dayPct >= 0 ? 'green' : 'red'} ms-num`}>
                          {formatPercent(dayPct, { decimals: 2 })}
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: '0.73rem', color: 'var(--text-dim)', marginTop: 3 }} className="ms-num">
                      {w.targetBuyPrice
                        ? `Target Buy: Rs. ${w.targetBuyPrice}${
                            distPct !== null ? ` (${distPct <= 0 ? 'IN BUY ZONE!' : `+${distPct.toFixed(1)}% above`})` : ''
                          }`
                        : 'No target set'}
                      {w.note ? ` • ${w.note}` : ''}
                    </div>
                  </div>
                  {!readOnlyFamilyMode && (
                    <div style={{ display: 'flex', gap: 4 }}>
                      {w.targetBuyPrice && (
                        <button
                          type="button"
                          className="ms-btn sm"
                          onClick={() =>
                            onSaveAlerts([
                              {
                                id: `alert_${w.symbol}_below_${Date.now()}`,
                                symbol: w.symbol,
                                condition: 'below',
                                target: w.targetBuyPrice!,
                                triggered: false,
                                createdAt: new Date().toISOString(),
                                note: 'From Watchlist',
                              },
                              ...alerts,
                            ])
                          }
                        >
                          <IconBell size={13} /> Alert
                        </button>
                      )}
                      <button
                        type="button"
                        className="ms-btn sm icon-only danger"
                        onClick={() => removeWatch(w.symbol)}
                        aria-label="Remove from watchlist"
                      >
                        <IconTrash size={13} />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
