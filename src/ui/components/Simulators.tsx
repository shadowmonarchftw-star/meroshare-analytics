import { useState } from 'preact/hooks';
import type { EnrichedHolding, InvestorType, NumberFormatMode } from '../../shared/types';
import { formatCurrency, formatNumber, formatPercent } from '../../shared/format';
import { calculateSellProceeds, CGT_LABELS, formatRate } from '../../finance/nepseFees';
import { calculatePositionSize, simulateWaccPurchase } from '../../finance/wacc';

interface SimProps {
  holdings: EnrichedHolding[];
  initialSymbol?: string;
  totalPortfolioValue: number;
  defaultInvestorType: InvestorType;
  numberFormat: NumberFormatMode;
  hidden: boolean;
}

export function ExitPlannerPanel({
  holdings,
  initialSymbol,
  defaultInvestorType,
  numberFormat,
  hidden,
}: SimProps) {
  const first = holdings.find((h) => h.symbol === initialSymbol) ?? holdings[0];
  const [symbol, setSymbol] = useState(first?.symbol ?? '');
  const active = holdings.find((h) => h.symbol === symbol) ?? first;

  const [sellPrice, setSellPrice] = useState<string>(String(active?.liveLtp ?? 0));
  const [sellUnits, setSellUnits] = useState<string>(String(active?.units ?? 0));
  const [investorType, setInvestorType] = useState<InvestorType>(
    active && active.longTermUnits > 0 && active.shortTermUnits === 0
      ? 'individual_long'
      : defaultInvestorType
  );

  const onSelectSymbol = (sym: string) => {
    setSymbol(sym);
    const next = holdings.find((h) => h.symbol === sym);
    if (next) {
      setSellPrice(String(next.liveLtp));
      setSellUnits(String(next.units));
    }
  };

  const unitsNum = Math.max(0, parseFloat(sellUnits) || 0);
  const priceNum = Math.max(0, parseFloat(sellPrice) || 0);
  const wacc = active?.cost ?? 0;
  const res = calculateSellProceeds(unitsNum, priceNum, wacc, investorType);
  const costUnknown = wacc <= 0;

  return (
    <div className="ms-card">
      <div className="ms-card-title">
        <span>Exit Planner (NEPSE fees & CGT)</span>
      </div>

      {holdings.length > 0 && (
        <div className="ms-field">
          <label>Select Holding</label>
          <select
            className="ms-select"
            value={active?.symbol ?? ''}
            onChange={(e) => onSelectSymbol((e.target as HTMLSelectElement).value)}
          >
            {holdings.map((h) => (
              <option key={h.symbol} value={h.symbol}>
                {h.symbol} ({h.units} units • WACC Rs. {h.cost.toFixed(2)} • LTP Rs. {h.liveLtp})
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="ms-form-row">
        <div className="ms-field">
          <label>Sell Price (Rs.)</label>
          <input
            type="number"
            step="0.1"
            className="ms-input ms-num"
            value={sellPrice}
            onInput={(e) => setSellPrice((e.target as HTMLInputElement).value)}
          />
        </div>
        <div className="ms-field">
          <label>Units to Sell</label>
          <input
            type="number"
            className="ms-input ms-num"
            value={sellUnits}
            onInput={(e) => setSellUnits((e.target as HTMLInputElement).value)}
          />
        </div>
      </div>

      <div className="ms-field">
        <label>CGT Holding Period / Investor Type</label>
        <select
          className="ms-select"
          value={investorType}
          onChange={(e) => setInvestorType((e.target as HTMLSelectElement).value as InvestorType)}
        >
          {(Object.keys(CGT_LABELS) as InvestorType[]).map((k) => (
            <option key={k} value={k}>
              {CGT_LABELS[k]}
            </option>
          ))}
        </select>
      </div>

      <div
        style={{
          background: 'var(--surface-2)',
          borderRadius: 12,
          padding: 16,
          fontSize: '0.82rem',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
        className="ms-num"
      >
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: 'var(--text-dim)' }}>Gross Turnover</span>
          <strong>{formatCurrency(res.turnover, numberFormat, { decimals: 2, hidden })}</strong>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: 'var(--text-dim)' }}>Broker Commission</span>
          <span className="ms-neg">- {formatCurrency(res.brokerCommission, numberFormat, { decimals: 2, hidden })}</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: 'var(--text-dim)' }}>SEBON Fee (0.015%)</span>
          <span className="ms-neg">- {formatCurrency(res.sebonFee, numberFormat, { decimals: 2, hidden })}</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: 'var(--text-dim)' }}>DP Charge</span>
          <span className="ms-neg">- {formatCurrency(res.dpFee, numberFormat, { hidden })}</span>
        </div>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            paddingTop: 8,
            borderTop: '1px solid var(--border)',
          }}
        >
          <span style={{ color: 'var(--text-dim)' }}>Taxable Capital Gain</span>
          <span>
            {costUnknown ? 'Unknown' : formatCurrency(res.taxableProfit, numberFormat, { decimals: 2, hidden })}
          </span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: 'var(--text-dim)' }}>CGT ({formatRate(res.cgtRate)})</span>
          <span className="ms-neg">
            {costUnknown ? 'Unknown' : `- ${formatCurrency(res.cgt, numberFormat, { decimals: 2, hidden })}`}
          </span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: 'var(--text-dim)' }}>
            {costUnknown ? 'Receivable before CGT' : 'Net Bank Receivable'}
          </span>
          <strong>{formatCurrency(costUnknown ? res.receivableBeforeTax : res.netReceivable, numberFormat, { decimals: 2, hidden })}</strong>
        </div>

        <div
          style={{
            marginTop: 8,
            paddingTop: 12,
            borderTop: '2px dashed var(--border-strong)',
            textAlign: 'center',
          }}
        >
          <div style={{ fontSize: '0.7rem', textTransform: 'uppercase', color: 'var(--text-dim)', fontWeight: 700 }}>
            Net Final Profit / Loss
          </div>
          {costUnknown ? (
            <div style={{ fontSize: '0.8rem', marginTop: 6, color: 'var(--text-dim)' }}>
              This scrip has no WACC yet, so profit and CGT cannot be worked out.
            </div>
          ) : (
            <>
              <div
                style={{ fontSize: '1.55rem', fontWeight: 800, marginTop: 4 }}
                className={res.netProfit >= 0 ? 'ms-pos' : 'ms-neg'}
              >
                {formatCurrency(res.netProfit, numberFormat, { signed: true, decimals: 2, hidden })}
              </div>
              <div style={{ fontSize: '0.82rem', fontWeight: 700 }} className={res.netProfit >= 0 ? 'ms-pos' : 'ms-neg'}>
                ({formatPercent(res.netProfitPct, { hidden })})
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function WaccSimulatorPanel({
  holdings,
  initialSymbol,
  numberFormat,
  hidden,
}: Pick<SimProps, 'holdings' | 'initialSymbol' | 'numberFormat' | 'hidden'>) {
  const first = holdings.find((h) => h.symbol === initialSymbol) ?? holdings[0];
  const [symbol, setSymbol] = useState(first?.symbol ?? '');
  const active = holdings.find((h) => h.symbol === symbol) ?? first;

  const [buyPrice, setBuyPrice] = useState<string>(String(active?.liveLtp ?? 0));
  const [buyUnits, setBuyUnits] = useState<string>('100');

  const onSelect = (sym: string) => {
    setSymbol(sym);
    const next = holdings.find((h) => h.symbol === sym);
    if (next) setBuyPrice(String(next.liveLtp));
  };

  const sim = simulateWaccPurchase(
    active?.units ?? 0,
    active?.cost ?? 0,
    parseFloat(buyUnits) || 0,
    parseFloat(buyPrice) || 0
  );

  return (
    <div className="ms-card">
      <div className="ms-card-title">
        <span>WACC Simulator (Average Down / Add)</span>
        <span className="ms-badge purple">Incl. Buy Fees</span>
      </div>

      {holdings.length > 0 && (
        <div className="ms-field">
          <label>Select Holding</label>
          <select
            className="ms-select"
            value={active?.symbol ?? ''}
            onChange={(e) => onSelect((e.target as HTMLSelectElement).value)}
          >
            {holdings.map((h) => (
              <option key={h.symbol} value={h.symbol}>
                {h.symbol} — {h.units} units @ Rs. {h.cost.toFixed(2)}
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="ms-form-row">
        <div className="ms-field">
          <label>New Buy Price (Rs.)</label>
          <input
            type="number"
            step="0.1"
            className="ms-input ms-num"
            value={buyPrice}
            onInput={(e) => setBuyPrice((e.target as HTMLInputElement).value)}
          />
        </div>
        <div className="ms-field">
          <label>Additional Units</label>
          <input
            type="number"
            className="ms-input ms-num"
            value={buyUnits}
            onInput={(e) => setBuyUnits((e.target as HTMLInputElement).value)}
          />
        </div>
      </div>

      <div
        style={{
          background: 'var(--accent-soft)',
          border: '1px dashed rgba(59,130,246,0.4)',
          borderRadius: 12,
          padding: 16,
          textAlign: 'center',
        }}
        className="ms-num"
      >
        <div style={{ fontSize: '0.7rem', textTransform: 'uppercase', fontWeight: 700, color: 'var(--accent)' }}>
          New Simulated WACC
        </div>
        <div style={{ fontSize: '1.65rem', fontWeight: 800, marginTop: 4 }}>
          {hidden ? 'Rs. ••••' : `Rs. ${sim.newWacc.toFixed(2)}`}
        </div>
        <div
          style={{ fontSize: '0.82rem', fontWeight: 700, marginTop: 4 }}
          className={sim.waccDelta <= 0 ? 'ms-pos' : 'ms-neg'}
        >
          {formatPercent(sim.waccChangePct, { hidden })} ({sim.waccDelta >= 0 ? '+' : ''}
          {hidden ? '••' : sim.waccDelta.toFixed(2)} / unit)
        </div>
        <div style={{ fontSize: '0.76rem', color: 'var(--text-dim)', marginTop: 10 }}>
          Total Units: <strong>{hidden ? '•••' : formatNumber(sim.newTotalUnits, numberFormat)}</strong> • Cash
          Required: <strong>{formatCurrency(sim.totalCashRequired, numberFormat, { hidden })}</strong> (Fees:{' '}
          {formatCurrency(sim.buyFees, numberFormat, { hidden })})
        </div>
      </div>
    </div>
  );
}

export function PositionSizingPanel({
  totalPortfolioValue,
  initialEntry,
  numberFormat,
  hidden,
}: {
  totalPortfolioValue: number;
  initialEntry?: number;
  numberFormat: NumberFormatMode;
  hidden: boolean;
}) {
  const [capital, setCapital] = useState(String(Math.round(totalPortfolioValue || 500_000)));
  const [riskPct, setRiskPct] = useState('1.5');
  const [entry, setEntry] = useState(String(initialEntry || ''));
  const [stopLoss, setStopLoss] = useState('');

  const res = calculatePositionSize(
    parseFloat(capital) || 0,
    parseFloat(riskPct) || 0,
    parseFloat(entry) || 0,
    parseFloat(stopLoss) || 0
  );

  return (
    <div className="ms-card">
      <div className="ms-card-title">
        <span>Position Sizing Calculator</span>
        <span className="ms-badge amber">Risk Management</span>
      </div>

      <div className="ms-form-row">
        <div className="ms-field">
          <label>Total Capital (Rs.)</label>
          <input
            type="number"
            className="ms-input ms-num"
            value={capital}
            onInput={(e) => setCapital((e.target as HTMLInputElement).value)}
          />
        </div>
        <div className="ms-field">
          <label>Max Risk %</label>
          <input
            type="number"
            step="0.1"
            className="ms-input ms-num"
            value={riskPct}
            onInput={(e) => setRiskPct((e.target as HTMLInputElement).value)}
          />
        </div>
      </div>

      <div className="ms-form-row">
        <div className="ms-field">
          <label>Entry Price (Rs.)</label>
          <input
            type="number"
            step="0.1"
            placeholder="e.g. 540"
            className="ms-input ms-num"
            value={entry}
            onInput={(e) => setEntry((e.target as HTMLInputElement).value)}
          />
        </div>
        <div className="ms-field">
          <label>Stop-Loss Price (Rs.)</label>
          <input
            type="number"
            step="0.1"
            placeholder="e.g. 500"
            className="ms-input ms-num"
            value={stopLoss}
            onInput={(e) => setStopLoss((e.target as HTMLInputElement).value)}
          />
        </div>
      </div>

      <div
        style={{
          background: 'var(--teal-soft)',
          border: '1px dashed rgba(20,184,166,0.4)',
          borderRadius: 12,
          padding: 16,
          textAlign: 'center',
        }}
        className="ms-num"
      >
        <div style={{ fontSize: '0.7rem', textTransform: 'uppercase', fontWeight: 700, color: 'var(--teal)' }}>
          Optimal Units to Buy
        </div>
        <div style={{ fontSize: '1.85rem', fontWeight: 800, color: 'var(--teal)', marginTop: 4 }}>
          {formatNumber(res.units, numberFormat)}
        </div>
        <div style={{ fontSize: '0.78rem', color: 'var(--text-dim)', marginTop: 8 }}>
          Total Cost (with fees): <strong>{formatCurrency(res.totalWithFees, numberFormat, { hidden })}</strong> (
          {res.portfolioAllocPct.toFixed(1)}% of capital)
        </div>
        <div style={{ fontSize: '0.76rem', color: 'var(--red)', marginTop: 4, fontWeight: 600 }}>
          {res.units > 0
            ? `Max loss at stop: ${formatCurrency(res.maxRiskAmount, numberFormat, { hidden })}`
            : 'Enter an entry price and a lower stop-loss.'}
        </div>
      </div>
    </div>
  );
}
