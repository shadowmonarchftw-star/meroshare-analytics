import { useState } from 'preact/hooks';
import type { SectorSummary } from '../../finance/analytics';
import type { NumberFormatMode } from '../../shared/types';
import { formatCurrency, maskText } from '../../shared/format';

interface Props {
  sectors: SectorSummary[];
  numberFormat: NumberFormatMode;
  hiddenNumbers: boolean;
  hiddenNames: boolean;
  onSelectSector?: (sector: string) => void;
}

export function DonutChart({
  sectors,
  numberFormat,
  hiddenNumbers,
  hiddenNames,
  onSelectSector,
}: Props) {
  const [hovered, setHovered] = useState<string | null>(null);

  let offset = 0;
  const active = sectors.find((s) => s.sector === hovered);

  return (
    <div style={{ display: 'flex', gap: 28, alignItems: 'center', flexWrap: 'wrap' }}>
      <div style={{ position: 'relative', width: 185, height: 185, flexShrink: 0 }}>
        <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%', transform: 'rotate(-90deg)' }}>
          {sectors.map((s) => {
            const pct = Math.max(0.4, s.weightPct);
            const dash = `${pct} ${100 - pct}`;
            const cur = offset;
            offset += pct;
            const isActive = hovered === s.sector;
            return (
              <circle
                key={s.sector}
                cx="50"
                cy="50"
                r="39"
                fill="none"
                stroke={s.color}
                stroke-width={isActive ? 21 : 17}
                stroke-dasharray={dash}
                stroke-dashoffset={-cur}
                pathLength={100}
                style={{ cursor: 'pointer', transition: 'stroke-width 0.15s' }}
                onMouseEnter={() => setHovered(s.sector)}
                onMouseLeave={() => setHovered(null)}
                onClick={() => onSelectSector?.(s.sector)}
              />
            );
          })}
        </svg>
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            pointerEvents: 'none',
            textAlign: 'center',
            padding: 16,
          }}
        >
          <div style={{ fontSize: active ? '1.1rem' : '1.4rem', fontWeight: 800 }} className="ms-num">
            {active ? (hiddenNumbers ? '••%' : `${active.weightPct.toFixed(1)}%`) : sectors.length}
          </div>
          <div style={{ fontSize: '0.68rem', color: 'var(--text-dim)', maxWidth: 105, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {active ? maskText(active.sector, hiddenNames) : 'Sectors'}
          </div>
        </div>
      </div>

      <div
        style={{
          flex: 1,
          minWidth: 240,
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(195px, 1fr))',
          gap: 8,
        }}
      >
        {sectors.map((s) => (
          <button
            key={s.sector}
            type="button"
            onMouseEnter={() => setHovered(s.sector)}
            onMouseLeave={() => setHovered(null)}
            onClick={() => onSelectSector?.(s.sector)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '8px 10px',
              borderRadius: 10,
              border: `1px solid ${hovered === s.sector ? s.color : 'var(--border)'}`,
              background: 'var(--surface-2)',
              color: 'var(--text)',
              cursor: 'pointer',
              textAlign: 'left',
              fontFamily: 'inherit',
            }}
          >
            <span
              style={{
                width: 10,
                height: 10,
                borderRadius: 3,
                background: s.color,
                flexShrink: 0,
              }}
            />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, fontSize: '0.76rem', fontWeight: 700 }}>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {maskText(s.sector, hiddenNames)}
                </span>
                <span style={{ color: s.color }} className="ms-num">
                  {hiddenNumbers ? '••%' : `${s.weightPct.toFixed(1)}%`}
                </span>
              </div>
              <div style={{ fontSize: '0.68rem', color: 'var(--text-dim)' }} className="ms-num">
                {s.count} {s.count === 1 ? 'scrip' : 'scrips'} •{' '}
                {formatCurrency(s.value, numberFormat, { compact: true, hidden: hiddenNumbers })}
              </div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
