import { useMemo, useState } from 'preact/hooks';
import type { EnrichedHolding, NumberFormatMode } from '../../shared/types';
import { formatCurrency, formatPercent, maskText } from '../../shared/format';

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
  holding: EnrichedHolding;
}

/**
 * Clean binary-partition treemap layout that keeps aspect ratios balanced across any portfolio size.
 */
function layoutTreemap(
  items: EnrichedHolding[],
  x: number,
  y: number,
  w: number,
  h: number
): Rect[] {
  if (items.length === 0 || w <= 0 || h <= 0) return [];
  if (items.length === 1) {
    return [{ x, y, w, h, holding: items[0] }];
  }

  const total = items.reduce((s, item) => s + Math.max(1, item.liveValue), 0);
  let acc = 0;
  let splitIdx = 1;
  for (let i = 0; i < items.length - 1; i++) {
    acc += Math.max(1, items[i].liveValue);
    splitIdx = i + 1;
    if (acc >= total / 2) break;
  }

  const left = items.slice(0, splitIdx);
  const right = items.slice(splitIdx);
  const leftSum = left.reduce((s, item) => s + Math.max(1, item.liveValue), 0);
  const ratio = leftSum / total;

  if (w >= h) {
    const leftW = w * ratio;
    return [
      ...layoutTreemap(left, x, y, leftW, h),
      ...layoutTreemap(right, x + leftW, y, w - leftW, h),
    ];
  } else {
    const topH = h * ratio;
    return [
      ...layoutTreemap(left, x, y, w, topH),
      ...layoutTreemap(right, x, y + topH, w, h - topH),
    ];
  }
}

function getHeatmapColor(pct: number, scaleMax: number): string {
  if (Math.abs(pct) < 0.05) return '#334155';
  const intensity = Math.min(1, Math.abs(pct) / scaleMax);
  if (pct > 0) {
    // Deep forest -> vibrant emerald
    const l = Math.round(22 + intensity * 18);
    const s = Math.round(45 + intensity * 35);
    return `hsl(158, ${s}%, ${l}%)`;
  } else {
    // Muted maroon -> strong crimson
    const l = Math.round(24 + intensity * 20);
    const s = Math.round(48 + intensity * 36);
    return `hsl(350, ${s}%, ${l}%)`;
  }
}

interface Props {
  holdings: EnrichedHolding[];
  numberFormat: NumberFormatMode;
  hiddenNumbers: boolean;
  hiddenNames: boolean;
  onSelectSymbol: (symbol: string) => void;
}

export function PortfolioHeatmap({
  holdings,
  numberFormat,
  hiddenNumbers,
  hiddenNames,
  onSelectSymbol,
}: Props) {
  const [metricMode, setMetricMode] = useState<'daily' | 'total'>('daily');
  const [hovered, setHovered] = useState<EnrichedHolding | null>(null);

  const sorted = useMemo(
    () => [...holdings].filter((h) => h.liveValue > 0).sort((a, b) => b.liveValue - a.liveValue),
    [holdings]
  );

  const rects = useMemo(() => layoutTreemap(sorted, 0, 0, 100, 100), [sorted]);
  const scaleMax = metricMode === 'daily' ? 6 : 30;

  if (sorted.length === 0) {
    return (
      <div className="ms-card">
        <div className="ms-card-title">Portfolio Heatmap</div>
        <p style={{ margin: 0, color: 'var(--text-dim)', fontSize: '0.82rem' }}>
          Sync your Mero Share portfolio to visualize weighted holdings on an interactive heatmap.
        </p>
      </div>
    );
  }

  return (
    <div className="ms-card" style={{ marginBottom: 18 }}>
      <div className="ms-card-title" style={{ flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span>Portfolio Weight Heatmap</span>
          <span style={{ fontSize: '0.73rem', color: 'var(--text-dim)', fontWeight: 500 }}>
            Area = Portfolio Weight • Color = {metricMode === 'daily' ? 'Today %' : 'Total Return %'}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            className={`ms-btn sm ${metricMode === 'daily' ? 'accent' : ''}`}
            onClick={() => setMetricMode('daily')}
          >
            Intraday %
          </button>
          <button
            type="button"
            className={`ms-btn sm ${metricMode === 'total' ? 'accent' : ''}`}
            onClick={() => setMetricMode('total')}
          >
            Total Return %
          </button>
        </div>
      </div>

      {/* Live Hover Inspection Strip */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 10,
          marginBottom: 10,
          padding: '8px 12px',
          borderRadius: 8,
          background: 'var(--surface-2)',
          fontSize: '0.76rem',
          minHeight: 36,
        }}
        className="ms-num"
      >
        {hovered ? (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: '0.84rem' }}>{maskText(hovered.symbol, hiddenNames)}</strong>
              <span style={{ color: 'var(--text-dim)' }}>{maskText(hovered.sector, hiddenNames)}</span>
              <span>
                Weight: <strong>{hovered.weightPct.toFixed(1)}%</strong>
              </span>
              <span>
                Value: <strong>{formatCurrency(hovered.liveValue, numberFormat, { compact: true, hidden: hiddenNumbers })}</strong>
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span className={hovered.dailyChangePct >= 0 ? 'ms-pos' : 'ms-neg'}>
                Today: <strong>{formatPercent(hovered.dailyChangePct)}</strong> (
                {formatCurrency(hovered.dailyPL, numberFormat, { signed: true, compact: true, hidden: hiddenNumbers })})
              </span>
              <span className={hovered.liveGainLossPct >= 0 ? 'ms-pos' : 'ms-neg'}>
                Total: <strong>{formatPercent(hovered.liveGainLossPct, { hidden: hiddenNumbers })}</strong>
              </span>
            </div>
          </>
        ) : (
          <span style={{ color: 'var(--text-dim)' }}>
            Hover any tile to inspect • Click any tile to open its Scrip Detail Drawer
          </span>
        )}
      </div>

      {/* Treemap Stage */}
      <div className="ms-heatmap-stage" onMouseLeave={() => setHovered(null)}>
        {rects.map(({ x, y, w, h, holding }) => {
          const pct = metricMode === 'daily' ? holding.dailyChangePct : holding.liveGainLossPct;
          const bg = getHeatmapColor(pct, scaleMax);
          const area = w * h;
          const showSymbol = w >= 6.5 && h >= 7;
          const showPct = w >= 8 && h >= 12;
          const showWeight = area >= 120;

          return (
            <button
              key={holding.symbol}
              type="button"
              className="ms-heatmap-tile"
              style={{
                left: `${x}%`,
                top: `${y}%`,
                width: `${w}%`,
                height: `${h}%`,
                background: bg,
              }}
              onMouseEnter={() => setHovered(holding)}
              onClick={() => onSelectSymbol(holding.symbol)}
              title={`${holding.symbol}: ${pct >= 0 ? '+' : ''}${pct.toFixed(2)}% • Weight ${holding.weightPct.toFixed(1)}%`}
            >
              {showSymbol && (
                <div
                  style={{
                    fontWeight: 800,
                    fontSize: area > 280 ? '0.95rem' : area > 120 ? '0.8rem' : '0.68rem',
                    letterSpacing: '-0.01em',
                    lineHeight: 1.15,
                  }}
                >
                  {maskText(holding.symbol, hiddenNames)}
                </div>
              )}
              {showPct && (
                <div
                  className="ms-num"
                  style={{
                    fontSize: area > 280 ? '0.82rem' : '0.68rem',
                    fontWeight: 700,
                    opacity: 0.95,
                    marginTop: 2,
                  }}
                >
                  {formatPercent(pct, { decimals: 1, hidden: hiddenNumbers && metricMode === 'total' })}
                </div>
              )}
              {showWeight && (
                <div style={{ fontSize: '0.64rem', opacity: 0.78, marginTop: 2 }} className="ms-num">
                  {holding.weightPct.toFixed(1)}%
                </div>
              )}
            </button>
          );
        })}
      </div>

      {/* Color Scale Legend */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-end',
          gap: 6,
          marginTop: 10,
          fontSize: '0.68rem',
          color: 'var(--text-dim)',
        }}
        className="ms-num"
      >
        <span>-{scaleMax}%</span>
        {[-1, -0.5, 0, 0.5, 1].map((step) => (
          <span
            key={step}
            style={{
              width: 18,
              height: 10,
              borderRadius: 3,
              background: getHeatmapColor(step * scaleMax, scaleMax),
              display: 'inline-block',
            }}
          />
        ))}
        <span>+{scaleMax}%</span>
      </div>
    </div>
  );
}
