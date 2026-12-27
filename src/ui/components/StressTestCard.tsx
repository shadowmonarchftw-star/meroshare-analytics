import { useMemo, useState } from 'preact/hooks';
import type { PortfolioMetrics } from '../../finance/analytics';
import { computeMarketStressTest } from '../../finance/insights';
import type { InvestorType, NumberFormatMode } from '../../shared/types';
import { formatCurrency, formatPercent } from '../../shared/format';

interface Props {
  metrics: PortfolioMetrics;
  portfolioGoal: number;
  investorType: InvestorType;
  numberFormat: NumberFormatMode;
  hiddenNumbers: boolean;
}

export function StressTestCard({
  metrics,
  portfolioGoal,
  investorType,
  numberFormat,
  hiddenNumbers,
}: Props) {
  const [marketShock, setMarketShock] = useState(0);
  const [sectorShocks, setSectorShocks] = useState<Record<string, number>>({});

  const topSectors = metrics.sectors.slice(0, 4);

  const sim = useMemo(
    () =>
      computeMarketStressTest(
        metrics,
        marketShock,
        sectorShocks,
        portfolioGoal,
        investorType
      ),
    [metrics, marketShock, sectorShocks, portfolioGoal, investorType]
  );

  const resetAll = () => {
    setMarketShock(0);
    setSectorShocks({});
  };

  return (
    <div className="ms-card" style={{ marginBottom: 18 }}>
      <div className="ms-card-title" style={{ flexWrap: 'wrap' }}>
        <div>
          <span>NEPSE Market & Sector Stress Test</span>
          <span style={{ marginLeft: 10, fontSize: '0.73rem', color: 'var(--text-dim)', fontWeight: 500 }}>
            Simulate bull/bear shocks on Net Worth & Walk-Away Cash
          </span>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {[-20, -10, 0, 10, 20].map((preset) => (
            <button
              key={preset}
              type="button"
              className={`ms-btn sm ${marketShock === preset && Object.keys(sectorShocks).length === 0 ? 'accent' : ''}`}
              onClick={() => {
                setMarketShock(preset);
                if (preset === 0) setSectorShocks({});
              }}
            >
              {preset === 0 ? 'Reset' : `${preset > 0 ? '+' : ''}${preset}%`}
            </button>
          ))}
        </div>
      </div>

      <div className="ms-grid two" style={{ marginBottom: 0, alignItems: 'start' }}>
        <div>
          <div style={{ marginBottom: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', marginBottom: 4 }}>
              <strong>Broad NEPSE Market Shock</strong>
              <strong className={`ms-num ${marketShock >= 0 ? 'ms-pos' : 'ms-neg'}`}>
                {marketShock >= 0 ? '+' : ''}
                {marketShock}%
              </strong>
            </div>
            <input
              type="range"
              min="-30"
              max="30"
              step="1"
              className="ms-range"
              value={marketShock}
              onInput={(e) => setMarketShock(parseInt((e.target as HTMLInputElement).value, 10))}
            />
          </div>

          {topSectors.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: '0.68rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-dim)' }}>
                Additional Sector Shocks (Top Sectors)
              </div>
              {topSectors.map((sec) => {
                const val = sectorShocks[sec.sector] ?? 0;
                return (
                  <div key={sec.sector}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem', marginBottom: 2 }}>
                      <span>
                        {sec.sector} <span style={{ color: 'var(--text-dim)' }}>({sec.weightPct.toFixed(0)}%)</span>
                      </span>
                      <span className={`ms-num ${val > 0 ? 'ms-pos' : val < 0 ? 'ms-neg' : ''}`}>
                        {val > 0 ? '+' : ''}
                        {val}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min="-25"
                      max="25"
                      step="1"
                      className="ms-range"
                      value={val}
                      onInput={(e) =>
                        setSectorShocks({
                          ...sectorShocks,
                          [sec.sector]: parseInt((e.target as HTMLInputElement).value, 10),
                        })
                      }
                    />
                  </div>
                );
              })}
              {Object.values(sectorShocks).some((v) => v !== 0) && (
                <button type="button" className="ms-btn sm" style={{ alignSelf: 'flex-start' }} onClick={resetAll}>
                  Reset All Shocks
                </button>
              )}
            </div>
          )}
        </div>

        {/* Simulated Output Grid */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 10,
            background: 'var(--surface-2)',
            padding: 14,
            borderRadius: 12,
            border: '1px solid var(--border)',
          }}
          className="ms-num"
        >
          <div>
            <div style={{ fontSize: '0.66rem', color: 'var(--text-dim)', textTransform: 'uppercase', fontWeight: 700 }}>
              Simulated Value
            </div>
            <div style={{ fontSize: '1.15rem', fontWeight: 800, marginTop: 3 }}>
              {formatCurrency(sim.shockedValue, numberFormat, { compact: true, hidden: hiddenNumbers })}
            </div>
            <div style={{ fontSize: '0.74rem', marginTop: 2 }} className={sim.valueDelta >= 0 ? 'ms-pos' : 'ms-neg'}>
              {formatCurrency(sim.valueDelta, numberFormat, { signed: true, compact: true, hidden: hiddenNumbers })} vs now
            </div>
          </div>

          <div>
            <div style={{ fontSize: '0.66rem', color: 'var(--text-dim)', textTransform: 'uppercase', fontWeight: 700 }}>
              Simulated P/L
            </div>
            <div
              style={{ fontSize: '1.15rem', fontWeight: 800, marginTop: 3 }}
              className={sim.shockedPL >= 0 ? 'ms-pos' : 'ms-neg'}
            >
              {formatCurrency(sim.shockedPL, numberFormat, { signed: true, compact: true, hidden: hiddenNumbers })}
            </div>
            <div style={{ fontSize: '0.74rem', marginTop: 2 }} className={sim.shockedPL >= 0 ? 'ms-pos' : 'ms-neg'}>
              {formatPercent(sim.shockedPLPct, { hidden: hiddenNumbers })}
            </div>
          </div>

          <div>
            <div style={{ fontSize: '0.66rem', color: 'var(--text-dim)', textTransform: 'uppercase', fontWeight: 700 }}>
              Net Walk-Away Cash
            </div>
            <div style={{ fontSize: '1.02rem', fontWeight: 800, marginTop: 3 }}>
              {formatCurrency(sim.shockedWalkAway, numberFormat, { compact: true, hidden: hiddenNumbers })}
            </div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>After NEPSE fees & CGT</div>
          </div>

          <div>
            <div style={{ fontSize: '0.66rem', color: 'var(--text-dim)', textTransform: 'uppercase', fontWeight: 700 }}>
              Goal Progress
            </div>
            <div style={{ fontSize: '1.02rem', fontWeight: 800, marginTop: 3 }}>
              {hiddenNumbers ? '••%' : `${sim.shockedGoalPct.toFixed(1)}%`}
            </div>
            <div className="ms-progress-track">
              <div className="ms-progress-fill" style={{ width: `${sim.shockedGoalPct}%` }} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
