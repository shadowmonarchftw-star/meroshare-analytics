import { useMemo, useState } from 'preact/hooks';
import type { NetWorthPoint, NumberFormatMode } from '../../shared/types';
import { formatCurrency, formatPercent } from '../../shared/format';

type RangeKey = '7D' | '1M' | '3M' | '6M' | '1Y' | 'ALL';

const RANGE_DAYS: Record<RangeKey, number> = {
  '7D': 7,
  '1M': 30,
  '3M': 90,
  '6M': 180,
  '1Y': 365,
  ALL: 9999,
};

interface Props {
  history: NetWorthPoint[];
  currentValue: number;
  currentInvestment: number;
  numberFormat: NumberFormatMode;
  hidden: boolean;
}

export function EquityCurveChart({
  history,
  currentValue,
  currentInvestment,
  numberFormat,
  hidden,
}: Props) {
  const [range, setRange] = useState<RangeKey>('3M');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [showNepse, setShowNepse] = useState(false);

  const series = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const list = [...history];
    if (currentValue > 0) {
      const last = list[list.length - 1];
      if (!last || last.date !== today) {
        list.push({
          date: today,
          value: Math.round(currentValue),
          investment: Math.round(currentInvestment),
          unrealizedPL: Math.round(currentValue - currentInvestment),
        });
      }
    }
    if (list.length === 0) return [];
    const maxDays = RANGE_DAYS[range];
    if (maxDays >= 9999) return list;
    const cutoff = Date.now() - maxDays * 86_400_000;
    const filtered = list.filter((p) => new Date(`${p.date}T00:00:00Z`).getTime() >= cutoff);
    return filtered.length >= 2 ? filtered : list.slice(-Math.min(list.length, 2));
  }, [history, currentValue, currentInvestment, range]);

  const stats = useMemo(() => {
    if (series.length < 2) return null;
    const first = series[0];
    const last = series[series.length - 1];
    const changeAmt = last.value - first.value;
    const changePct = first.value > 0 ? (changeAmt / first.value) * 100 : 0;

    // Max drawdown
    let peak = series[0].value;
    let maxDrawdown = 0;
    for (const p of series) {
      if (p.value > peak) peak = p.value;
      if (peak > 0) {
        const dd = ((peak - p.value) / peak) * 100;
        if (dd > maxDrawdown) maxDrawdown = dd;
      }
    }

    const hasNepse = series.filter((p) => p.nepseIndex && p.nepseIndex > 0).length >= 2;
    return { changeAmt, changePct, maxDrawdown, hasNepse };
  }, [series]);

  if (series.length < 2) {
    return (
      <div className="ms-card" style={{ marginBottom: 20 }}>
        <div className="ms-card-title">
          <span>Portfolio Equity Curve</span>
          <span className="ms-pill info">Auto-recorded daily</span>
        </div>
        <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-dim)' }}>
          Daily net worth snapshots are captured automatically each day. Sync again tomorrow (or
          import a backup) to see your Value vs. Invested Capital curve and Max Drawdown.
        </p>
      </div>
    );
  }

  const width = 760;
  const height = 210;
  const padX = 14;
  const padY = 18;

  const allVals = series.flatMap((p) => (p.investment > 0 ? [p.value, p.investment] : [p.value]));
  const minVal = Math.min(...allVals) * 0.97;
  const maxVal = Math.max(...allVals) * 1.03 || 1;
  const span = Math.max(1, maxVal - minVal);

  const xAt = (i: number) => padX + (i / (series.length - 1)) * (width - padX * 2);
  const yAt = (v: number) => height - padY - ((v - minVal) / span) * (height - padY * 2);

  const valueLine = series.map((p, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(p.value).toFixed(1)}`).join(' ');
  const valueArea = `${valueLine} L${xAt(series.length - 1).toFixed(1)},${height - padY} L${xAt(0).toFixed(1)},${height - padY} Z`;

  const hasInv = series.some((p) => p.investment > 0);
  const invLine = hasInv
    ? series
        .map((p, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(p.investment || p.value).toFixed(1)}`)
        .join(' ')
    : '';

  // Optional normalized NEPSE index overlay scaled to starting portfolio value
  let nepseLine = '';
  if (showNepse && stats?.hasNepse) {
    const baseIdx = series.find((p) => p.nepseIndex)?.nepseIndex || 1;
    const baseVal = series[0].value || 1;
    nepseLine = series
      .map((p, i) => {
        const scaled = p.nepseIndex ? (p.nepseIndex / baseIdx) * baseVal : baseVal;
        return `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(scaled).toFixed(1)}`;
      })
      .join(' ');
  }

  const isUp = (stats?.changeAmt ?? 0) >= 0;
  const strokeColor = isUp ? '#10b981' : '#ef4444';
  const activePoint = hoverIdx !== null ? series[hoverIdx] : series[series.length - 1];

  return (
    <div className="ms-card" style={{ marginBottom: 20 }}>
      <div className="ms-card-title" style={{ flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span>Equity Curve ({range})</span>
          {stats && (
            <span className={`ms-badge ${isUp ? 'green' : 'red'} ms-num`}>
              {formatCurrency(stats.changeAmt, numberFormat, { signed: true, compact: true, hidden })}{' '}
              ({formatPercent(stats.changePct, { hidden })})
            </span>
          )}
          {stats && (
            <span className="ms-pill ms-num">
              Max DD: {hidden ? '••%' : `-${stats.maxDrawdown.toFixed(1)}%`}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
          {stats?.hasNepse && (
            <button
              type="button"
              className={`ms-btn sm ${showNepse ? 'accent' : ''}`}
              onClick={() => setShowNepse(!showNepse)}
            >
              NEPSE Overlay
            </button>
          )}
          {(['7D', '1M', '3M', '6M', '1Y', 'ALL'] as RangeKey[]).map((k) => (
            <button
              key={k}
              type="button"
              className={`ms-btn sm ${range === k ? 'accent' : ''}`}
              onClick={() => setRange(k)}
            >
              {k}
            </button>
          ))}
        </div>
      </div>

      <div
        style={{
          display: 'flex',
          gap: 18,
          flexWrap: 'wrap',
          fontSize: '0.76rem',
          color: 'var(--text-dim)',
          marginBottom: 8,
        }}
        className="ms-num"
      >
        <span>
          Date: <strong style={{ color: 'var(--text)' }}>{activePoint.date}</strong>
        </span>
        <span>
          Value:{' '}
          <strong style={{ color: strokeColor }}>
            {formatCurrency(activePoint.value, numberFormat, { hidden })}
          </strong>
        </span>
        {activePoint.investment > 0 && (
          <span>
            Invested:{' '}
            <strong style={{ color: 'var(--text-muted)' }}>
              {formatCurrency(activePoint.investment, numberFormat, { hidden })}
            </strong>
          </span>
        )}
        {activePoint.nepseIndex && (
          <span>
            NEPSE: <strong style={{ color: 'var(--amber)' }}>{activePoint.nepseIndex.toFixed(2)}</strong>
          </span>
        )}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', height: 210, display: 'block', overflow: 'visible' }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        <defs>
          <linearGradient id="msEqGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={strokeColor} stopOpacity="0.28" />
            <stop offset="100%" stopColor={strokeColor} stopOpacity="0.01" />
          </linearGradient>
        </defs>
        <path d={valueArea} fill="url(#msEqGrad)" />
        {invLine && (
          <path
            d={invLine}
            fill="none"
            stroke="#64748b"
            strokeWidth="1.5"
            strokeDasharray="4 4"
          />
        )}
        {nepseLine && (
          <path d={nepseLine} fill="none" stroke="#f59e0b" strokeWidth="1.6" strokeDasharray="2 3" />
        )}
        <path d={valueLine} fill="none" stroke={strokeColor} strokeWidth="2.4" />

        {hoverIdx !== null && (
          <>
            <line
              x1={xAt(hoverIdx)}
              x2={xAt(hoverIdx)}
              y1={padY}
              y2={height - padY}
              stroke="var(--border-strong)"
              strokeDasharray="3 3"
            />
            <circle
              cx={xAt(hoverIdx)}
              cy={yAt(series[hoverIdx].value)}
              r="5"
              fill={strokeColor}
              stroke="var(--surface)"
              strokeWidth="2"
            />
          </>
        )}

        {series.map((p, i) => (
          <rect
            key={p.date}
            x={xAt(i) - (width / series.length) / 2}
            y={0}
            width={Math.max(8, width / series.length)}
            height={height}
            fill="transparent"
            onMouseEnter={() => setHoverIdx(i)}
          />
        ))}
      </svg>
    </div>
  );
}
