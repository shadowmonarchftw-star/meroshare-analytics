import { useMemo, useRef, useState, useLayoutEffect } from 'preact/hooks';
import type { NetWorthPoint, NumberFormatMode } from '../../shared/types';
import { getKathmanduDateParts } from '../../shared/marketHours';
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
  const [width, setWidth] = useState(820);
  const chartRef = useRef<HTMLDivElement | null>(null);

  // Drawn at its real pixel width, so it fills the card without stretching the text or lines
  const hasChart = history.length > 0;
  useLayoutEffect(() => {
    const el = chartRef.current;
    if (!el) return;
    const measure = () => setWidth(Math.max(280, el.clientWidth));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasChart]);

  const series = useMemo(() => {
    const today = getKathmanduDateParts().dateStr;
    // Today's saved snapshot can be up to an hour old, so the live value takes its place
    const list = history.filter((p) => currentValue <= 0 || p.date !== today);
    if (currentValue > 0) {
      list.push({
        date: today,
        value: Math.round(currentValue),
        investment: Math.round(currentInvestment),
        unrealizedPL: Math.round(currentValue - currentInvestment),
        nepseIndex: history.find((p) => p.date === today)?.nepseIndex,
      });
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
    const addedCost = last.investment - first.investment;
    return { changeAmt, changePct, maxDrawdown, hasNepse, addedCost };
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

  const height = 210;
  const padX = 8;
  const padY = 16;
  const padRight = hidden ? padX : 72; // room for the value labels

  const allVals = series.flatMap((p) => (p.investment > 0 ? [p.value, p.investment] : [p.value]));
  const minVal = Math.min(...allVals) * 0.98;
  const maxVal = Math.max(...allVals) * 1.02 || 1;
  const span = Math.max(1, maxVal - minVal);

  const xAt = (i: number) => padX + (i / (series.length - 1)) * (width - padX - padRight);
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
    // Days without an index reading are skipped, not drawn back at the starting value
    nepseLine = series
      .flatMap((p, i) =>
        p.nepseIndex ? [`${xAt(i).toFixed(1)},${yAt((p.nepseIndex / baseIdx) * baseVal).toFixed(1)}`] : []
      )
      .map((point, i) => `${i === 0 ? 'M' : 'L'}${point}`)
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
              {!hidden && Math.abs(stats.addedCost) >= 1000 &&
                `includes ${formatCurrency(stats.addedCost, numberFormat, { signed: true, compact: true })} of cost added · `}
              Max drawdown {hidden ? '••%' : `-${stats.maxDrawdown.toFixed(1)}%`}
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

      <div ref={chartRef}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Portfolio value from ${series[0].date} to ${series[series.length - 1].date}`}
        style={{ width: '100%', height, display: 'block', overflow: 'visible' }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {/* Subtle horizontal reference lines */}
        {[0.25, 0.5, 0.75].map((frac) => (
          <g key={frac}>
            <line
              x1={padX}
              x2={width - padRight}
              y1={padY + frac * (height - padY * 2)}
              y2={padY + frac * (height - padY * 2)}
              stroke="var(--border)"
              stroke-width="1"
            />
            {!hidden && (
              <text
                x={width}
                y={padY + frac * (height - padY * 2) + 4}
                text-anchor="end"
                font-size="11"
                fill="var(--text-dim)"
              >
                {formatCurrency(maxVal - frac * span, numberFormat, { compact: true }).replace('Rs. ', '')}
              </text>
            )}
          </g>
        ))}
        {invLine && (
          <path
            d={invLine}
            fill="none"
            stroke="var(--text-dim)"
            stroke-width="1.2"
            stroke-dasharray="3 3"
            opacity="0.65"
          />
        )}
        {nepseLine && (
          <path
            d={nepseLine}
            fill="none"
            stroke="var(--amber)"
            stroke-width="1.3"
            stroke-dasharray="2 3"
          />
        )}
        <path d={valueLine} fill="none" stroke={strokeColor} stroke-width="1.8" />

        {hoverIdx !== null && (
          <>
            <line
              x1={xAt(hoverIdx)}
              x2={xAt(hoverIdx)}
              y1={padY}
              y2={height - padY}
              stroke="var(--border-strong)"
              stroke-width="1"
            />
            <circle
              cx={xAt(hoverIdx)}
              cy={yAt(series[hoverIdx].value)}
              r="4"
              fill={strokeColor}
              stroke="var(--surface)"
              stroke-width="2"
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
      <div
        className="ms-mono"
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          paddingRight: padRight,
          fontSize: '0.7rem',
          color: 'var(--text-dim)',
        }}
      >
        <span>{series[0].date}</span>
        <span>{series[series.length - 1].date}</span>
      </div>
      </div>
    </div>
  );
}
