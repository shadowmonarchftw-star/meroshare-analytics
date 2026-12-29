import { useMemo, useState } from 'preact/hooks';
import { summarizeRealizedLedger } from '../../finance/taxEngine';
import type { NumberFormatMode, TransactionRecord } from '../../shared/types';
import { formatCurrency, formatNumber, maskText } from '../../shared/format';

interface Props {
  trades: TransactionRecord[]; // derived from the Mero Share history
  numberFormat: NumberFormatMode;
  hiddenNumbers: boolean;
  hiddenNames: boolean;
  readOnly: boolean;
  estimatePrices: boolean;
  onSetPrice: (id: string, price: number) => void;
  onEstimatePrices: () => void;
}

const FILTERS = { all: 'All', SELL: 'Sales', BUY: 'Buys', IPO: 'IPO', BONUS: 'Bonus', RIGHT: 'Rights' };
type Filter = keyof typeof FILTERS;
const TYPE_LABEL: Record<TransactionRecord['type'], string> = {
  BUY: 'Buy',
  SELL: 'Sale',
  IPO: 'IPO',
  BONUS: 'Bonus',
  RIGHT: 'Right',
  TRANSFER: 'Transfer',
  DIVIDEND: 'Dividend',
};
const FIRST_ROWS = 15;

// Outside the component so it runs once per opened box, not on every render
const focusAndSelect = (input: HTMLInputElement | null) => input?.select();

export function TradeHistoryCard({
  trades,
  numberFormat,
  hiddenNumbers,
  hiddenNames,
  readOnly,
  estimatePrices,
  onSetPrice,
  onEstimatePrices,
}: Props) {
  const [filter, setFilter] = useState<Filter>('all');
  const [showAll, setShowAll] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);

  const rows = useMemo(
    () =>
      trades
        .filter((t) => filter === 'all' || t.type === filter)
        .sort((a, b) => b.date.localeCompare(a.date)),
    [trades, filter]
  );
  const summary = useMemo(() => summarizeRealizedLedger(trades), [trades]);
  const money = (n: number, signed = false) =>
    formatCurrency(n, numberFormat, { hidden: hiddenNumbers, signed });

  const savePrice = (trade: TransactionRecord, typed: string) => {
    const price = parseFloat(typed);
    if (price > 0 && price !== trade.price) onSetPrice(trade.id, price);
    setEditing(null);
  };

  const missingPrices = trades.filter(
    (t) => (t.type === 'SELL' || t.type === 'BUY') && t.price <= 0
  ).length;
  const left = summary.sellsMissingPrice + summary.sellsMissingCost;

  return (
    <div className="ms-card" style={{ marginBottom: 20 }}>
      <div className="ms-card-title" style={{ flexWrap: 'wrap' }}>
        <span>Trade History ({trades.length})</span>
        <div className="ms-seg">
          {(Object.keys(FILTERS) as Filter[]).map((key) => (
            <button
              key={key}
              type="button"
              className={filter === key ? 'active' : ''}
              onClick={() => setFilter(key)}
            >
              {FILTERS[key]}
            </button>
          ))}
        </div>
      </div>

      {trades.length === 0 ? (
        <p className="ms-dim" style={{ margin: 0, fontSize: '0.82rem' }}>
          Press Sync on Mero Share to bring in the past trades of every stock you hold.
        </p>
      ) : (
        <>
          <p className="ms-dim" style={{ margin: '0 0 10px', fontSize: '0.76rem' }}>
            {summary.sellCount > 0 && (
              <>
                Profit on {summary.sellCount - left} {summary.sellCount - left === 1 ? 'sale' : 'sales'} after
                fees and CGT:{' '}
                <strong className={summary.totalRealizedPL >= 0 ? 'ms-pos' : 'ms-neg'}>
                  {money(summary.totalRealizedPL, true)}
                </strong>
                .{left > 0 ? ` ${left} left out because a price or cost is unknown.` : ''}{' '}
              </>
            )}
            Mero Share does not record prices, so those marked "est." are that day's closing price, or face
            value for IPO and right shares.{readOnly ? '' : ' Click the price of a sale or buy to enter the real one.'}
          </p>
          {!estimatePrices && !readOnly && missingPrices > 0 && (
            <div className="ms-price-consent">
              <button type="button" className="ms-btn sm accent" onClick={onEstimatePrices}>
                Estimate missing prices
              </button>
              <span className="ms-dim">
                Fills in {missingPrices} {missingPrices === 1 ? 'price' : 'prices'} from ShareSansar, now and for
                later trades. ShareSansar sees the dates you traded, and can link them to your ShareSansar account if you
                are signed in there. It never gets your scrips, units or Mero Share account. You can turn this off in
                Settings.
              </span>
            </div>
          )}
          <div className="ms-table-scroll">
            <table className="ms-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Scrip</th>
                  <th>Type</th>
                  <th className="num">Units</th>
                  <th className="num">Price</th>
                  <th className="num">Amount</th>
                  <th className="num">Profit</th>
                </tr>
              </thead>
              <tbody>
                {(showAll ? rows : rows.slice(0, FIRST_ROWS)).map((t) => {
                  // A buy priced from Mero Share's own purchase report is already exact
                  const editable =
                    !readOnly &&
                    (t.type === 'SELL' || (t.type === 'BUY' && (t.estimated || t.price <= 0)));
                  const profit =
                    t.type === 'SELL' && t.price > 0 && t.costPerUnit
                      ? (t.netAmount ?? 0) - t.costPerUnit * t.units
                      : null;
                  const label = t.price > 0 ? formatNumber(t.price, numberFormat, 2) : 'Add price';
                  return (
                    <tr key={t.id}>
                      <td className="ms-mono" style={{ whiteSpace: 'nowrap' }}>
                        {t.date}
                      </td>
                      <td>
                        <strong>{maskText(t.symbol, hiddenNames)}</strong>
                      </td>
                      <td>{TYPE_LABEL[t.type]}</td>
                      <td className="num ms-mono">
                        {hiddenNumbers ? '•••' : formatNumber(t.units, numberFormat)}
                      </td>
                      <td className="num ms-mono">
                        {editing === t.id ? (
                          <input
                            type="number"
                            className="ms-input ms-num"
                            style={{ width: 96, textAlign: 'right' }}
                            aria-label={`Real price of ${t.symbol} on ${t.date}`}
                            ref={focusAndSelect}
                            defaultValue={t.price > 0 ? String(t.price) : ''}
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') e.currentTarget.value = '';
                              if (e.key === 'Escape' || e.key === 'Enter') e.currentTarget.blur();
                            }}
                            onBlur={(e) => savePrice(t, e.currentTarget.value)}
                          />
                        ) : editable ? (
                          <button
                            type="button"
                            className="ms-price-edit"
                            title="Enter the real price"
                            onClick={() => setEditing(t.id)}
                          >
                            {label}
                          </button>
                        ) : t.price > 0 ? (
                          label
                        ) : (
                          '—'
                        )}
                        {t.estimated && t.price > 0 && <span className="ms-dim"> est.</span>}
                      </td>
                      <td className="num ms-mono">
                        {t.type === 'BONUS' || t.type === 'TRANSFER' || t.price <= 0
                          ? '—'
                          : money(Math.abs(t.netAmount ?? 0))}
                      </td>
                      <td className="num ms-mono">
                        {profit === null ? (
                          '—'
                        ) : (
                          <>
                            <span className={profit >= 0 ? 'ms-pos' : 'ms-neg'}>{money(profit, true)}</span>
                            {(t.estimated || t.estimatedCost) && <span className="ms-dim"> est.</span>}
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {rows.length > FIRST_ROWS && (
            <button
              type="button"
              className="ms-btn sm"
              style={{ marginTop: 10 }}
              onClick={() => setShowAll(!showAll)}
            >
              {showAll ? 'Show fewer' : `Show all ${rows.length}`}
            </button>
          )}
        </>
      )}
    </div>
  );
}
