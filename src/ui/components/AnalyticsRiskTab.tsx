import { useMemo, useState } from 'preact/hooks';
import { computeRebalanceDeltas, type PortfolioMetrics } from '../../finance/analytics';
import { CGT_RATES, formatRate } from '../../finance/nepseFees';
import {
  buildSellTransaction,
  buildXirrInputs,
  calculateXirr,
  summarizeRealizedLedger,
} from '../../finance/taxEngine';
import { getKathmanduDateParts } from '../../shared/marketHours';
import type {
  InvestorType,
  NumberFormatMode,
  PurchaseLot,
  TransactionRecord,
} from '../../shared/types';
import { formatCurrency, formatPercent, maskText } from '../../shared/format';
import { StressTestCard } from './StressTestCard';
import { TradeHistoryCard } from './TradeHistoryCard';
import { IconPlus, IconTrash } from './Icons';

interface Props {
  metrics: PortfolioMetrics;
  lots: PurchaseLot[];
  transactions: TransactionRecord[]; // typed in by the user
  trades: TransactionRecord[]; // from the Mero Share history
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
  onDeleteTransaction: (id: string) => void;
  estimatePrices: boolean;
  onSetTradePrice: (id: string, price: number) => void;
  onEstimatePrices: () => void;
}

export function AnalyticsRiskTab({
  metrics,
  lots,
  transactions,
  trades,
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
  onDeleteTransaction,
  estimatePrices,
  onSetTradePrice,
  onEstimatePrices,
}: Props) {
  const [draftWeights, setDraftWeights] = useState<Record<string, number>>(targetSectorWeights);
  const [txSym, setTxSym] = useState('');
  const [txType, setTxType] = useState<'SELL' | 'DIVIDEND'>('SELL');
  const [txDate, setTxDate] = useState(() => getKathmanduDateParts().dateStr);
  const [txUnits, setTxUnits] = useState('');
  const [txPrice, setTxPrice] = useState('');
  const [txCost, setTxCost] = useState('');
  const [txTier, setTxTier] = useState<InvestorType>(investorType);

  const realized = useMemo(
    () => summarizeRealizedLedger([...transactions, ...trades], waccData),
    [transactions, trades, waccData]
  );

  const xirr = useMemo(() => {
    const inputs = buildXirrInputs({
      lots,
      transactions: [...transactions, ...trades],
      holdings: metrics.holdings,
    });
    const rate = calculateXirr(inputs.flows);
    return { ...inputs, pct: rate !== null ? rate * 100 : null };
  }, [lots, transactions, trades, metrics.holdings]);

  const rebalanceDeltas = useMemo(
    () => computeRebalanceDeltas(metrics.sectors, metrics.totalValue, draftWeights),
    [metrics.sectors, metrics.totalValue, draftWeights]
  );
  const totalTargetPct = rebalanceDeltas.reduce((s, d) => s + d.targetWeightPct, 0);

  const ltcgOpportunities = metrics.holdings
    .filter((h) => h.nearestLtcgDaysLeft !== null && h.nearestLtcgTaxSavings > 0)
    .sort((a, b) => (a.nearestLtcgDaysLeft ?? 999) - (b.nearestLtcgDaysLeft ?? 999));

  const cleanSym = txSym.trim().toUpperCase();
  const knownCost =
    metrics.holdings.find((h) => h.symbol === cleanSym)?.cost || waccData[cleanSym] || 0;

  const submitTx = () => {
    const amount = parseFloat(txPrice) || 0;
    const units = txType === 'DIVIDEND' ? 1 : parseFloat(txUnits) || 0;
    if (!cleanSym || !txDate || units <= 0 || amount <= 0) return;
    const id = `tx_${cleanSym}_${txDate}_${Date.now()}`;
    onAddTransaction(
      txType === 'DIVIDEND'
        ? { id, symbol: cleanSym, date: txDate, type: 'DIVIDEND', units, price: amount, netAmount: amount }
        : buildSellTransaction({
            id,
            symbol: cleanSym,
            date: txDate,
            units,
            price: amount,
            costPerUnit: parseFloat(txCost) || knownCost,
            investorType: txTier,
          })
    );
    setTxSym('');
    setTxUnits('');
    setTxPrice('');
    setTxCost('');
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
            {xirr.pct !== null && (
              <span className={`ms-badge ${xirr.pct >= 0 ? 'green' : 'red'} ms-num`}
                title={`Based on the ${xirr.coveredSymbols} of ${xirr.totalSymbols} holdings whose recorded buys match the units held`}
              >
                XIRR {formatPercent(xirr.pct, { decimals: 1, hidden: hiddenNumbers })} ({xirr.coveredSymbols}/{xirr.totalSymbols} scrips)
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
              <div style={{ fontSize: '0.66rem', color: 'var(--text-dim)' }}>{realized.sellCount} {realized.sellCount === 1 ? 'sale' : 'sales'}
                {realized.estimatedSells > 0 ? `, ${realized.estimatedSells} at est. prices` : ''}
                {realized.sellsMissingCost + realized.sellsMissingPrice > 0
                  ? `, ${realized.sellsMissingCost + realized.sellsMissingPrice} left out`
                  : ''}</div>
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
                Wait for {formatRate(CGT_RATES.individual_long)} CGT (now {formatRate(CGT_RATES.individual_short)})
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
              <div className="ms-tx-form">
                <input
                  className="ms-input"
                  placeholder="Symbol"
                  aria-label="Symbol"
                  value={txSym}
                  onInput={(e) => setTxSym((e.target as HTMLInputElement).value.toUpperCase())}
                />
                <select
                  className="ms-select"
                  aria-label="Entry type"
                  value={txType}
                  onChange={(e) => setTxType((e.target as HTMLSelectElement).value as 'SELL' | 'DIVIDEND')}
                >
                  <option value="SELL">Sell</option>
                  <option value="DIVIDEND">Cash dividend</option>
                </select>
                <input
                  type="date"
                  className="ms-input"
                  aria-label="Date"
                  value={txDate}
                  onInput={(e) => setTxDate((e.target as HTMLInputElement).value)}
                />
                {txType === 'SELL' && (
                  <input
                    type="number"
                    className="ms-input ms-num"
                    placeholder="Units"
                    aria-label="Units sold"
                    value={txUnits}
                    onInput={(e) => setTxUnits((e.target as HTMLInputElement).value)}
                  />
                )}
                <input
                  type="number"
                  className="ms-input ms-num"
                  placeholder={txType === 'DIVIDEND' ? 'Net Rs. received' : 'Sell price'}
                  aria-label={txType === 'DIVIDEND' ? 'Net rupees received' : 'Sell price per unit'}
                  value={txPrice}
                  onInput={(e) => setTxPrice((e.target as HTMLInputElement).value)}
                />
                {txType === 'SELL' && (
                  <>
                    <input
                      type="number"
                      className="ms-input ms-num"
                      placeholder={knownCost > 0 ? `WACC ${knownCost.toFixed(2)}` : 'WACC'}
                      aria-label="WACC per unit at the time of sale"
                      value={txCost}
                      onInput={(e) => setTxCost((e.target as HTMLInputElement).value)}
                    />
                    <select
                      className="ms-select"
                      aria-label="Holding period"
                      value={txTier}
                      onChange={(e) => setTxTier((e.target as HTMLSelectElement).value as InvestorType)}
                    >
                      <option value="individual_short">Held up to 365 days</option>
                      <option value="individual_long">Held over 365 days</option>
                      <option value="institutional">Institutional</option>
                    </select>
                  </>
                )}
                <button type="button" className="ms-btn accent" onClick={submitTx}>
                  <IconPlus size={14} /> Add
                </button>
              </div>
              {txType === 'SELL' && (
                <p style={{ margin: '6px 0 0', fontSize: '0.7rem', color: 'var(--text-dim)' }}>
                  Broker fees and the CGT rate in force on the sale date are deducted for you.
                </p>
              )}
            </div>
          )}
          {transactions.length > 0 && (
            <div style={{ marginTop: 12, maxHeight: 180, overflowY: 'auto' }}>
              {[...transactions]
                .sort((a, b) => b.date.localeCompare(a.date))
                .map((tx) => (
                  <div key={tx.id} className="ms-tx-row ms-num">
                    <span>
                      <strong>{maskText(tx.symbol, hiddenNames)}</strong>{' '}
                      {tx.type === 'DIVIDEND' ? 'dividend' : `${tx.type.toLowerCase()} ${tx.units}`}
                      <span style={{ color: 'var(--text-dim)' }}> · {tx.date}</span>
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      {formatCurrency(tx.netAmount ?? tx.units * tx.price, numberFormat, { hidden: hiddenNumbers })}
                      {!readOnlyFamilyMode && (
                        <button
                          type="button"
                          className="ms-btn sm ghost icon-only"
                          aria-label={`Remove ${tx.symbol} entry`}
                          onClick={() => onDeleteTransaction(tx.id)}
                        >
                          <IconTrash size={12} />
                        </button>
                      )}
                    </span>
                  </div>
                ))}
            </div>
          )}
        </div>
      </div>

      <TradeHistoryCard
        trades={trades}
        numberFormat={numberFormat}
        hiddenNumbers={hiddenNumbers}
        hiddenNames={hiddenNames}
        readOnly={readOnlyFamilyMode}
        estimatePrices={estimatePrices}
        onSetPrice={onSetTradePrice}
        onEstimatePrices={onEstimatePrices}
      />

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
