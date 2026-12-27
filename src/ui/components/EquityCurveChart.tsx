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
          <span>Performance</span>
          <span style={{ fontSize: '0.73rem', color: 'var(--text-dim)', fontWeight: 400 }}>
            Recorded daily
          </span>
        </div>
        <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-dim)' }}>
          Daily net worth snapshots are saved automatically. Your equity curve will render once at
          least two daily data points exist.
        </p>
      </div>
    );
  }

  const width = 820;
  const height = 190;
  const padX = 8;
  const padY = 16;

  const allVals = series.flatMap((p) => (p.investment > 0 ? [p.value, p.investment] : [p.value]));
  const minVal = Math.min(...allVals) * 0.98;
  const maxVal = Math.max(...allVals) * 1.02 || 1;
  const span = Math.max(1, maxVal - minVal);

  const xAt = (i: number) => padX + (i / (series.length - 1)) * (width - padX * 2);
  const yAt = (v: number) => height - padY - ((v - minVal) / span) * (height - padY * 2);

  const valueLine = series
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(p.value).toFixed(1)}`)
    .join(' ');

  const hasInv = series.some((p) => p.investment > 0);
  const invLine = hasInv
    ? series
        .map(
          (p, i) =>
            `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(p.investment || p.value).toFixed(1)}`
        )
        .join(' ')
    : '';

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
  const strokeColor = isUp ? 'var(--green)' : 'var(--red)';
  const activePoint = hoverIdx !== null ? series[hoverIdx] : series[series.length - 1];

  return (
    <div className="ms-card" style={{ marginBottom: 20 }}>
      <div className="ms-card-title" style={{ flexWrap: 'wrap', marginBottom: 10 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
          <span>Performance</span>
          {stats && (
            <span
              className={`ms-mono ${isUp ? 'ms-pos' : 'ms-neg'}`}
              style={{ fontSize: '0.8rem', fontWeight: 500 }}
            >
              {formatCurrency(stats.changeAmt, numberFormat, {
                signed: true,
                compact: true,
                hidden,
              })}{' '}
              ({formatPercent(stats.changePct, { hidden })})
            </span>
          )}
          {stats && (
            <span style={{ fontSize: '0.73rem', color: 'var(--text-dim)', fontWeight: 400 }} className="ms-mono">
              Max DD {hidden ? '••%' : `-${stats.maxDrawdown.toFixed(1)}%`}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {stats?.hasNepse && (
            <button
              type="button"
              className={`ms-btn sm ${showNepse ? 'accent' : ''}`}
              onClick={() => setShowNepse(!showNepse)}
            >
              NEPSE
            </button>
          )}
          <div className="ms-seg">
            {(['7D', '1M', '3M', '6M', '1Y', 'ALL'] as RangeKey[]).map((k) => (
              <button
                key={k}
                type="button"
                className={range === k ? 'active' : ''}
                onClick={() => setRange(k)}
              >
                {k}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div
        style={{
          display: 'flex',
          gap: 16,
          flexWrap: 'wrap',
          fontSize: '0.74rem',
          color: 'var(--text-dim)',
          marginBottom: 8,
        }}
        className="ms-mono"
      >
        <span>{activePoint.date}</span>
        <span>
          Value <strong style={{ color: 'var(--text)' }}>{formatCurrency(activePoint.value, numberFormat, { hidden })}</strong>
        </span>
        {activePoint.investment > 0 && (
          <span>
            Cost {formatCurrency(activePoint.investment, numberFormat, { hidden })}
          </span>
        )}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', height: 190, display: 'block', overflow: 'visible' }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {/* Subtle horizontal reference lines */}
        {[0.25, 0.5, 0.75].map((frac) => (
          <line
            key={frac}
            x1={padX}
            x2={width - padX}
            y1={padY + frac * (height - padY * 2)}
            y2={padY + frac * (height - padY * 2)}
            stroke="var(--border)"
            strokeWidth="1"
          />
        ))}
        {invLine && (
          <path
            d={invLine}
            fill="none"
            stroke="var(--text-dim)"
            strokeWidth="1.2"
            strokeDasharray="3 3"
            opacity="0.65"
          />
        )}
        {nepseLine && (
          <path
            d={nepseLine}
            fill="none"
            stroke="var(--amber)"
            strokeWidth="1.3"
            strokeDasharray="2 3"
          />
        )}
        <path d={valueLine} fill="none" stroke={strokeColor} strokeWidth="1.8" />

        {hoverIdx !== null && (
          <>
            <line
              x1={xAt(hoverIdx)}
              x2={xAt(hoverIdx)}
              y1={padY}
              y2={height - padY}
              stroke="var(--border-strong)"
              strokeWidth="1"
            />
            <circle
              cx={xAt(hoverIdx)}
              cy={yAt(series[hoverIdx].value)}
              r="4"
              fill={strokeColor}
              stroke="var(--surface)"
              strokeWidth="2"
            />
          </>
        )}

        {series.map((p, i) => (
          <rect
            key={p.date}
            x={xAt(i) - width / series.length / 2}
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
