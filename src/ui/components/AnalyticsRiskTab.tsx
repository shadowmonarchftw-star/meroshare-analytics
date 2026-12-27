import { useMemo, useState } from 'preact/hooks';
import { computeRebalanceDeltas, type PortfolioMetrics } from '../../finance/analytics';
import { calculateXirr, summarizeRealizedLedger, type CashFlow } from '../../finance/taxEngine';
import type {
  InvestorType,
  NumberFormatMode,
  PurchaseLot,
  TransactionRecord,
} from '../../shared/types';
import { formatCurrency, formatPercent, maskText } from '../../shared/format';
import { StressTestCard } from './StressTestCard';
import { IconPlus } from './Icons';

interface Props {
  metrics: PortfolioMetrics;
  lots: PurchaseLot[];
  transactions: TransactionRecord[];
  waccData: Record<string, number>;
  targetSectorWeights: Record<string, number>;
  portfolioGoal: number;
  investorType: InvestorType;
  numberFormat: NumberFormatMode;
  hiddenNumbers: boolean;
  hiddenNames: boolean;
  readOnlyFamilyMode: boolean;
  onSaveTargetWeights: (weights: Record<string, number>) => void;
  onAddTransaction: (tx: TransactionRecord) => void;
}

export function AnalyticsRiskTab({
  metrics,
  lots,
  transactions,
  waccData,
  targetSectorWeights,
  portfolioGoal,
  investorType,
  numberFormat,
  hiddenNumbers,
  hiddenNames,
  readOnlyFamilyMode,
  onSaveTargetWeights,
  onAddTransaction,
}: Props) {
  const [draftWeights, setDraftWeights] = useState<Record<string, number>>(targetSectorWeights);
  const [txSym, setTxSym] = useState('');
  const [txType, setTxType] = useState<'SELL' | 'DIVIDEND'>('SELL');
  const [txDate, setTxDate] = useState(new Date().toISOString().slice(0, 10));
  const [txUnits, setTxUnits] = useState('');
  const [txPrice, setTxPrice] = useState('');

  const realized = useMemo(
    () => summarizeRealizedLedger(transactions, waccData),
    [transactions, waccData]
  );

  // Compute XIRR from recorded lots + realized cashflows + current net walk-away terminal value
  const xirrPct = useMemo(() => {
    const flows: CashFlow[] = [];
    for (const lot of lots) {
      const d = new Date(`${lot.purchaseDate}T00:00:00Z`);
      if (!Number.isNaN(d.getTime()) && lot.units * lot.rate > 0) {
        flows.push({ date: d, amount: -(lot.units * lot.rate) });
      }
    }
    for (const tx of transactions) {
      const d = new Date(`${tx.date}T00:00:00Z`);
      if (Number.isNaN(d.getTime())) continue;
      if (tx.type === 'BUY') {
        flows.push({ date: d, amount: -(tx.units * tx.price + (tx.fees ?? 0)) });
      } else if (tx.type === 'SELL' || tx.type === 'DIVIDEND') {
        flows.push({ date: d, amount: tx.netAmount ?? tx.units * tx.price });
      }
    }
    if (flows.length > 0 && metrics.totalNetWalkAwayValue > 0) {
      flows.push({ date: new Date(), amount: metrics.totalNetWalkAwayValue });
    }
    const rate = calculateXirr(flows);
    return rate !== null ? rate * 100 : null;
  }, [lots, transactions, metrics.totalNetWalkAwayValue]);

  const rebalanceDeltas = useMemo(
    () => computeRebalanceDeltas(metrics.sectors, metrics.totalValue, draftWeights),
    [metrics.sectors, metrics.totalValue, draftWeights]
  );
  const totalTargetPct = Object.values(draftWeights).reduce((s, v) => s + (Number(v) || 0), 0);

  const ltcgOpportunities = metrics.holdings
    .filter((h) => h.nearestLtcgDaysLeft !== null && h.nearestLtcgTaxSavings > 0)
    .sort((a, b) => (a.nearestLtcgDaysLeft ?? 999) - (b.nearestLtcgDaysLeft ?? 999));

  const submitTx = () => {
    const sym = txSym.trim().toUpperCase();
    const u = parseFloat(txUnits) || 0;
    const p = parseFloat(txPrice) || 0;
    if (!sym || u <= 0 || p <= 0) return;
    onAddTransaction({
      id: `tx_${sym}_${txDate}_${Date.now()}`,
      symbol: sym,
      date: txDate,
      type: txType,
      units: u,
      price: p,
      netAmount: txType === 'DIVIDEND' ? u * p : u * p,
    });
    setTxSym('');
    setTxUnits('');
    setTxPrice('');
  };

  const maxRetBucket = Math.max(...Object.values(metrics.returnBuckets), 1);

  return (
    <div>
      {/* Market & Sector Stress Test Simulator */}
      <StressTestCard
        metrics={metrics}
        portfolioGoal={portfolioGoal}
        investorType={investorType}
        numberFormat={numberFormat}
        hiddenNumbers={hiddenNumbers}
      />

      {/* Risk & Health + Tax / XIRR Row */}
      <div className="ms-grid two">
        {/* Quantitative Risk & HHI Card */}
        <div className="ms-card">
          <div className="ms-card-title">
            <span>Quantitative Risk & Portfolio Health</span>
            <span
              className={`ms-badge ${
                metrics.healthScore >= 70 ? 'green' : metrics.healthScore >= 45 ? 'amber' : 'red'
              } ms-num`}
            >
              Score: {metrics.healthScore}/100
            </span>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, 1fr)',
              gap: 10,
              marginBottom: 14,
            }}
            className="ms-num"
          >
            <div style={{ background: 'var(--surface-2)', padding: 12, borderRadius: 10 }}>
              <div style={{ fontSize: '0.66rem', color: 'var(--text-dim)', textTransform: 'uppercase' }}>HHI Index</div>
              <div style={{ fontSize: '1.15rem', fontWeight: 800 }}>{metrics.hhiIndex}</div>
              <div style={{ fontSize: '0.68rem', color: 'var(--text-dim)' }}>
                {metrics.hhiIndex < 1500 ? 'Well Diversified' : metrics.hhiIndex < 2500 ? 'Moderate' : 'Concentrated'}
              </div>
            </div>
            <div style={{ background: 'var(--surface-2)', padding: 12, borderRadius: 10 }}>
              <div style={{ fontSize: '0.66rem', color: 'var(--text-dim)', textTransform: 'uppercase' }}>
                Effective Picks
              </div>
              <div style={{ fontSize: '1.15rem', fontWeight: 800 }}>{metrics.effectivePositions}</div>
              <div style={{ fontSize: '0.68rem', color: 'var(--text-dim)' }}>of {metrics.holdings.length} held</div>
            </div>
            <div style={{ background: 'var(--surface-2)', padding: 12, borderRadius: 10 }}>
              <div style={{ fontSize: '0.66rem', color: 'var(--text-dim)', textTransform: 'uppercase' }}>
                Capital at Risk
              </div>
              <div style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--amber)' }}>
                {formatCurrency(metrics.capitalAtRisk, numberFormat, { compact: true, hidden: hiddenNumbers })}
              </div>
              <div style={{ fontSize: '0.68rem', color: 'var(--text-dim)' }}>
                {metrics.stocksInLoss} losing scrips
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: '0.8rem' }}>
            <div>
              <strong>Sector Concentration:</strong>{' '}
              {metrics.isSectorOverConcentrated && metrics.topSector ? (
                <span className="ms-neg">
                  {maskText(metrics.topSector.sector, hiddenNames)} is{' '}
                  {metrics.topSector.weightPct.toFixed(1)}% of portfolio.
                </span>
              ) : (
                <span className="ms-pos">Balanced across {metrics.sectors.length} sectors.</span>
              )}
            </div>
            <div>
              <strong>Single-Stock Concentration:</strong>{' '}
              {metrics.concentratedStocks.length > 0 ? (
                <span className="ms-warn-text">
                  {metrics.concentratedStocks
                    .map((s) => `${maskText(s.symbol, hiddenNames)} (${s.weightPct.toFixed(1)}%)`)
                    .join(', ')}
                </span>
              ) : (
                <span className="ms-pos">All holdings within safe weight limits.</span>
              )}
            </div>
            <div>
              <strong>Average / Median Return:</strong>{' '}
              <span className="ms-num">
                {formatPercent(metrics.avgReturnPct, { hidden: hiddenNumbers })} /{' '}
                {formatPercent(metrics.medianReturnPct, { hidden: hiddenNumbers })}
              </span>
            </div>
          </div>
        </div>

        {/* Tax Optimization, Realized P/L & XIRR */}
        <div className="ms-card">
          <div className="ms-card-title">
            <span>Tax Optimization, Realized P/L & XIRR</span>
            {xirrPct !== null && (
              <span className={`ms-badge ${xirrPct >= 0 ? 'green' : 'red'} ms-num`}>
                XIRR: {formatPercent(xirrPct, { decimals: 1, hidden: hiddenNumbers })}
              </span>
            )}
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, 1fr)',
              gap: 10,
              marginBottom: 14,
            }}
            className="ms-num"
          >
            <div style={{ background: 'var(--surface-2)', padding: 10, borderRadius: 10 }}>
              <div style={{ fontSize: '0.66rem', color: 'var(--text-dim)', textTransform: 'uppercase' }}>
                Walk-Away Cash
              </div>
              <div style={{ fontSize: '1.0rem', fontWeight: 800 }}>
                {formatCurrency(metrics.totalNetWalkAwayValue, numberFormat, {
                  compact: true,
                  hidden: hiddenNumbers,
                })}
              </div>
              <div style={{ fontSize: '0.66rem', color: 'var(--text-dim)' }}>
                Est. CGT: {formatCurrency(metrics.totalEstimatedCgt, numberFormat, { compact: true, hidden: hiddenNumbers })}
              </div>
            </div>
            <div style={{ background: 'var(--surface-2)', padding: 10, borderRadius: 10 }}>
              <div style={{ fontSize: '0.66rem', color: 'var(--text-dim)', textTransform: 'uppercase' }}>
                Realized P/L
              </div>
              <div
                style={{ fontSize: '1.0rem', fontWeight: 800 }}
                className={realized.totalRealizedPL >= 0 ? 'ms-pos' : 'ms-neg'}
              >
                {formatCurrency(realized.totalRealizedPL, numberFormat, {
                  compact: true,
                  signed: true,
                  hidden: hiddenNumbers,
                })}
              </div>
              <div style={{ fontSize: '0.66rem', color: 'var(--text-dim)' }}>{realized.sellCount} sells logged</div>
            </div>
            <div style={{ background: 'var(--surface-2)', padding: 10, borderRadius: 10 }}>
              <div style={{ fontSize: '0.66rem', color: 'var(--text-dim)', textTransform: 'uppercase' }}>
                Cash Dividends
              </div>
              <div style={{ fontSize: '1.0rem', fontWeight: 800, color: 'var(--green)' }}>
                {formatCurrency(realized.totalCashDividends, numberFormat, {
                  compact: true,
                  hidden: hiddenNumbers,
                })}
              </div>
              <div style={{ fontSize: '0.66rem', color: 'var(--text-dim)' }}>{realized.dividendCount} payouts</div>
            </div>
          </div>

          {ltcgOpportunities.length > 0 && (
            <div style={{ marginBottom: 12 }}>
              <div style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--accent)', marginBottom: 6 }}>
                5% LTCG Countdown Tax Savings
              </div>
              {ltcgOpportunities.slice(0, 4).map((h) => (
                <div
                  key={h.symbol}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: '0.76rem',
                    padding: '6px 8px',
                    background: 'var(--surface-2)',
                    borderRadius: 8,
                    marginBottom: 4,
                  }}
                  className="ms-num"
                >
                  <span>
                    <strong>{maskText(h.symbol, hiddenNames)}</strong> ({h.nearestLtcgDaysLeft}d left)
                  </span>
                  <span className="ms-pos">
                    Save {formatCurrency(h.nearestLtcgTaxSavings, numberFormat, { hidden: hiddenNumbers })}
                  </span>
                </div>
              ))}
            </div>
          )}

          {!readOnlyFamilyMode && (
            <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10 }}>
              <div style={{ fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-dim)', marginBottom: 6 }}>
                Log Realized Sell or Cash Dividend
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '0.9fr 0.9fr 1fr 0.8fr 0.8fr auto', gap: 6 }}>
                <input
                  className="ms-input"
                  style={{ height: 32, padding: '0 8px', fontSize: '0.75rem' }}
                  placeholder="Symbol"
                  value={txSym}
                  onInput={(e) => setTxSym((e.target as HTMLInputElement).value.toUpperCase())}
                />
                <select
                  className="ms-select"
                  style={{ height: 32, padding: '0 6px', fontSize: '0.75rem' }}
                  value={txType}
                  onChange={(e) => setTxType((e.target as HTMLSelectElement).value as 'SELL' | 'DIVIDEND')}
                >
                  <option value="SELL">Sell</option>
                  <option value="DIVIDEND">Cash Div</option>
                </select>
                <input
                  type="date"
                  className="ms-input"
                  style={{ height: 32, padding: '0 6px', fontSize: '0.73rem' }}
                  value={txDate}
                  onInput={(e) => setTxDate((e.target as HTMLInputElement).value)}
                />
                <input
                  type="number"
                  className="ms-input ms-num"
                  style={{ height: 32, padding: '0 6px', fontSize: '0.75rem' }}
                  placeholder={txType === 'DIVIDEND' ? '1' : 'Units'}
                  value={txUnits}
                  onInput={(e) => setTxUnits((e.target as HTMLInputElement).value)}
                />
                <input
                  type="number"
                  className="ms-input ms-num"
                  style={{ height: 32, padding: '0 6px', fontSize: '0.75rem' }}
                  placeholder={txType === 'DIVIDEND' ? 'Net Rs' : 'Price'}
                  value={txPrice}
                  onInput={(e) => setTxPrice((e.target as HTMLInputElement).value)}
                />
                <button type="button" className="ms-btn sm accent" style={{ height: 32 }} onClick={submitTx}>
                  <IconPlus size={14} />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Sector Rebalancer */}
      <div className="ms-card" style={{ marginBottom: 20 }}>
        <div className="ms-card-title" style={{ flexWrap: 'wrap' }}>
          <span>Sector Rebalancing Planner</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className={`ms-badge ${Math.abs(totalTargetPct - 100) < 0.5 ? 'green' : 'amber'} ms-num`}>
              Target Sum: {totalTargetPct.toFixed(0)}%
            </span>
            <button
              type="button"
              className="ms-btn sm accent"
              onClick={() => onSaveTargetWeights(draftWeights)}
            >
              Save Targets
            </button>
          </div>
        </div>

        <div className="ms-table-scroll">
          <table className="ms-table">
            <thead>
              <tr>
                <th>Sector</th>
                <th className="num">Current %</th>
                <th className="num">Target %</th>
                <th className="num">Drift</th>
                <th className="num">Suggested Action</th>
              </tr>
            </thead>
            <tbody>
              {rebalanceDeltas.map((d) => (
                <tr key={d.sector}>
                  <td>
                    <strong>{maskText(d.sector, hiddenNames)}</strong>
                  </td>
                  <td className="num ms-num">{d.currentWeightPct.toFixed(1)}%</td>
                  <td className="num">
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="1"
                      className="ms-input ms-num"
                      style={{ width: 72, height: 28, textAlign: 'right', padding: '0 8px' }}
                      value={draftWeights[d.sector] ?? Math.round(d.currentWeightPct)}
                      onInput={(e) => {
                        const val = parseFloat((e.target as HTMLInputElement).value) || 0;
                        setDraftWeights({ ...draftWeights, [d.sector]: val });
                      }}
                    />
                  </td>
                  <td className={`num ms-num ${d.diffPct >= 0 ? 'ms-pos' : 'ms-neg'}`}>
                    {d.diffPct >= 0 ? '+' : ''}
                    {d.diffPct.toFixed(1)}%
                  </td>
                  <td className="num ms-num">
                    {Math.abs(d.actionAmountRs) < 1000 ? (
                      <span className="ms-badge blue">On Target</span>
                    ) : d.actionAmountRs > 0 ? (
                      <span className="ms-badge green">
                        Buy {formatCurrency(d.actionAmountRs, numberFormat, { compact: true, hidden: hiddenNumbers })}
                      </span>
                    ) : (
                      <span className="ms-badge red">
                        Trim {formatCurrency(Math.abs(d.actionAmountRs), numberFormat, { compact: true, hidden: hiddenNumbers })}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Return Distribution & Top Performers */}
      <div className="ms-grid two">
        <div className="ms-card">
          <div className="ms-card-title">Return Distribution</div>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, height: 120, paddingTop: 12 }}>
            {Object.entries(metrics.returnBuckets).map(([label, count]) => {
              const isNeg = label.includes('-') || label.includes('Below');
              const hPct = (count / maxRetBucket) * 100;
              return (
                <div
                  key={label}
                  style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, height: '100%', justifyContent: 'flex-end' }}
                >
                  <span style={{ fontSize: '0.72rem', fontWeight: 700 }} className="ms-num">
                    {count}
                  </span>
                  <div
                    style={{
                      width: '100%',
                      height: `${Math.max(count > 0 ? 12 : 3, hPct)}%`,
                      borderRadius: '6px 6px 2px 2px',
                      background: count > 0 ? (isNeg ? 'var(--red)' : 'var(--green)') : 'var(--surface-2)',
                    }}
                  />
                  <span style={{ fontSize: '0.62rem', color: 'var(--text-dim)', textAlign: 'center' }}>{label}</span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="ms-card">
          <div className="ms-card-title">Sector Profit Contribution</div>
          {metrics.sectors
            .slice()
            .sort((a, b) => b.profit - a.profit)
            .slice(0, 6)
            .map((s) => {
              const maxP = Math.max(...metrics.sectors.map((x) => Math.abs(x.profit)), 1);
              const w = (Math.abs(s.profit) / maxP) * 100;
              return (
                <div className="ms-bar-row" key={s.sector}>
                  <span style={{ width: 120, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600 }}>
                    {maskText(s.sector, hiddenNames)}
                  </span>
                  <div className="ms-bar-track">
                    <div
                      className="ms-bar-fill"
                      style={{ width: `${w}%`, background: s.profit >= 0 ? 'var(--green)' : 'var(--red)' }}
                    />
                  </div>
                  <span
                    style={{ width: 85, textAlign: 'right', fontWeight: 700 }}
                    className={`ms-num ${s.profit >= 0 ? 'ms-pos' : 'ms-neg'}`}
                  >
                    {formatCurrency(s.profit, numberFormat, { compact: true, signed: true, hidden: hiddenNumbers })}
                  </span>
                </div>
              );
            })}
        </div>
      </div>
    </div>
  );
}
