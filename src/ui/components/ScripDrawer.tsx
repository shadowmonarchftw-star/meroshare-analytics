import { useEffect, useState } from 'preact/hooks';
import type {
  EnrichedHolding,
  NumberFormatMode,
  PurchaseLot,
} from '../../shared/types';
import {
  buildBrokerTmsUrl,
  FALLBACK_NEPSE_IDS,
  RESEARCH_VENDORS,
} from '../../shared/constants';
import { formatCurrency, formatNumber, formatPercent, maskText } from '../../shared/format';
import { CGT_RATES, formatRate } from '../../finance/nepseFees';
import { getKathmanduDateParts } from '../../shared/marketHours';
import { daysBetween, LTCG_THRESHOLD_DAYS } from '../../finance/taxEngine';
import { Drawer } from './Modal';
import { IconBell, IconCalculator, IconExternal, IconPlus, IconTrash } from './Icons';

interface Props {
  holding: EnrichedHolding | null;
  note: string;
  lots: PurchaseLot[];
  brokerNumber: number | null;
  nepseId?: number;
  numberFormat: NumberFormatMode;
  hiddenNumbers: boolean;
  hiddenNames: boolean;
  readOnlyFamilyMode: boolean;
  onClose: () => void;
  onSaveNote: (symbol: string, note: string) => void;
  onSaveBonus: (symbol: string, units: number) => void;
  onAddLot: (lot: PurchaseLot) => void;
  onDeleteLot: (lotId: string) => void;
  onQuickAlert: (symbol: string, ltp: number) => void;
  onOpenCalculator: (symbol: string) => void;
}

const LONG_RATE = formatRate(CGT_RATES.individual_long);
const SHORT_RATE = formatRate(CGT_RATES.individual_short);

export function ScripDrawer({
  holding,
  note,
  lots,
  brokerNumber,
  nepseId,
  numberFormat,
  hiddenNumbers,
  hiddenNames,
  readOnlyFamilyMode,
  onClose,
  onSaveNote,
  onSaveBonus,
  onAddLot,
  onDeleteLot,
  onQuickAlert,
  onOpenCalculator,
}: Props) {
  const [draftNote, setDraftNote] = useState(note);
  const [draftBonus, setDraftBonus] = useState(String(holding?.pendingBonusUnits ?? 0));
  const [lotDate, setLotDate] = useState(() => getKathmanduDateParts().dateStr);
  const [lotUnits, setLotUnits] = useState('');
  const [lotRate, setLotRate] = useState('');

  useEffect(() => {
    setDraftNote(note);
    setDraftBonus(String(holding?.pendingBonusUnits ?? 0));
    setLotUnits(holding ? String(holding.units) : '');
    setLotRate(holding?.cost ? holding.cost.toFixed(2) : '');
  }, [holding?.symbol, note, holding?.pendingBonusUnits]);

  if (!holding) return null;

  const tmsUrl = buildBrokerTmsUrl(brokerNumber);
  const resolvedNepseId = nepseId ?? FALLBACK_NEPSE_IDS[holding.symbol];
  const stockLots = lots.filter((l) => l.symbol.toUpperCase() === holding.symbol);

  const handleAddLot = () => {
    const u = parseFloat(lotUnits);
    const r = parseFloat(lotRate);
    if (!lotDate || !Number.isFinite(u) || u <= 0 || !Number.isFinite(r) || r <= 0) return;
    onAddLot({
      id: `lot_${holding.symbol}_${lotDate}_${Date.now()}`,
      symbol: holding.symbol,
      purchaseDate: lotDate,
      units: u,
      rate: r,
      source: 'Manual',
    });
    setLotUnits('');
  };

  return (
    <Drawer
      open={Boolean(holding)}
      title={maskText(holding.symbol, hiddenNames)}
      subtitle={`${maskText(holding.sector, hiddenNames)} • ${holding.instrumentType || 'Equity'}`}
      onClose={onClose}
    >
      {/* Live Valuation Summary */}
      <div className="ms-grid two" style={{ gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 16 }}>
        <div style={{ background: 'var(--surface-2)', padding: 12, borderRadius: 10 }} className="ms-num">
          <div style={{ fontSize: '0.68rem', color: 'var(--text-dim)', textTransform: 'uppercase', fontWeight: 700 }}>
            Live Value ({formatNumber(holding.units, numberFormat)} units)
          </div>
          <div style={{ fontSize: '1.15rem', fontWeight: 800, marginTop: 4 }}>
            {formatCurrency(holding.liveValue, numberFormat, { hidden: hiddenNumbers })}
          </div>
          {holding.costedUnits > 0 ? (
            <div style={{ fontSize: '0.74rem', marginTop: 2 }} className={holding.liveGainLoss >= 0 ? 'ms-pos' : 'ms-neg'}>
              {formatCurrency(holding.liveGainLoss, numberFormat, { signed: true, hidden: hiddenNumbers })} (
              {formatPercent(holding.liveGainLossPct, { hidden: hiddenNumbers })})
            </div>
          ) : (
            <div style={{ fontSize: '0.74rem', marginTop: 2, color: 'var(--text-dim)' }}>
              P/L unknown: no WACC yet
            </div>
          )}
        </div>

        <div style={{ background: 'var(--surface-2)', padding: 12, borderRadius: 10 }} className="ms-num">
          <div style={{ fontSize: '0.68rem', color: 'var(--text-dim)', textTransform: 'uppercase', fontWeight: 700 }}>
            Net Walk-Away (After Fees & CGT)
          </div>
          <div style={{ fontSize: '1.15rem', fontWeight: 800, marginTop: 4 }}>
            {formatCurrency(holding.netWalkAwayValue, numberFormat, { hidden: hiddenNumbers })}
          </div>
          <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)', marginTop: 2 }}>
            Fees: {formatCurrency(holding.estimatedSellFees, numberFormat, { hidden: hiddenNumbers })} • CGT:{' '}
            {formatCurrency(holding.estimatedCgt, numberFormat, { hidden: hiddenNumbers })}
          </div>
        </div>
      </div>

      {/* Price Targets & Day Change */}
      <div
        style={{
          background: 'var(--surface-2)',
          padding: 12,
          borderRadius: 10,
          marginBottom: 16,
          display: 'grid',
          gridTemplateColumns: 'repeat(3, 1fr)',
          gap: 8,
          fontSize: '0.76rem',
        }}
        className="ms-num"
      >
        <div>
          <div style={{ color: 'var(--text-dim)' }}>LTP / Today</div>
          <div style={{ fontWeight: 700, marginTop: 2 }}>
            Rs. {holding.liveLtp.toFixed(2)}{' '}
            <span className={holding.dailyChange >= 0 ? 'ms-pos' : 'ms-neg'}>
              ({formatPercent(holding.dailyChangePct, { decimals: 1 })})
            </span>
          </div>
        </div>
        <div>
          <div style={{ color: 'var(--text-dim)' }}>True Breakeven</div>
          <div style={{ fontWeight: 700, marginTop: 2, color: 'var(--amber)' }}>
            {holding.costedUnits > 0 ? `Rs. ${holding.breakevenPrice.toFixed(2)}` : '—'}
          </div>
        </div>
        <div>
          <div style={{ color: 'var(--text-dim)' }}>20% Net Goal</div>
          <div style={{ fontWeight: 700, marginTop: 2, color: 'var(--green)' }}>
            {holding.costedUnits > 0 ? `Rs. ${holding.goalPrice20.toFixed(2)}` : '—'}
          </div>
        </div>
      </div>

      {/* Quick Actions & Research / TMS */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
        <button type="button" className="ms-btn sm accent" onClick={() => onOpenCalculator(holding.symbol)}>
          <IconCalculator size={14} /> Exit & WACC Sim
        </button>
        {!readOnlyFamilyMode && (
          <button
            type="button"
            className="ms-btn sm"
            onClick={() => onQuickAlert(holding.symbol, holding.liveLtp)}
          >
            <IconBell size={14} /> Add Alert
          </button>
        )}
        {tmsUrl && (
          <a
            href={tmsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="ms-btn sm primary"
          >
            Trade on TMS #{brokerNumber} <IconExternal size={13} />
          </a>
        )}
      </div>

      <div style={{ marginBottom: 18 }}>
        <div style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-dim)', marginBottom: 8 }}>
          Research & Charts
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {RESEARCH_VENDORS.map((v) => (
            <a
              key={v.key}
              href={v.buildUrl(holding.symbol, resolvedNepseId)}
              target="_blank"
              rel="noopener noreferrer"
              className="ms-btn sm"
            >
              {v.name} <IconExternal size={12} />
            </a>
          ))}
        </div>
      </div>

      {/* Family Account Breakdown (when consolidated) */}
      {holding.accountBreakdown && holding.accountBreakdown.length > 1 && (
        <div style={{ marginBottom: 18 }}>
          <div style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-dim)', marginBottom: 8 }}>
            Family BOID Breakdown
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {holding.accountBreakdown.map((acc) => (
              <div
                key={acc.userKey}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  padding: '8px 10px',
                  background: 'var(--surface-2)',
                  borderRadius: 8,
                  fontSize: '0.78rem',
                }}
                className="ms-num"
              >
                <strong>{acc.label}</strong>
                <span>
                  {formatNumber(acc.units, numberFormat)} u @ Rs. {acc.cost.toFixed(2)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Pending Bonus Shares & Adjusted WACC */}
      {!readOnlyFamilyMode && (
        <div style={{ marginBottom: 18, padding: 12, background: 'var(--surface-2)', borderRadius: 10 }}>
          <div style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-dim)', marginBottom: 8 }}>
            Pending Bonus Shares & Adjusted WACC
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input
              type="number"
              min="0"
              className="ms-input ms-num"
              style={{ flex: 1, height: 34 }}
              value={draftBonus}
              onInput={(e) => setDraftBonus((e.target as HTMLInputElement).value)}
            />
            <button
              type="button"
              className="ms-btn sm accent"
              onClick={() => onSaveBonus(holding.symbol, Math.max(0, parseInt(draftBonus, 10) || 0))}
            >
              Save Bonus
            </button>
          </div>
          {holding.pendingBonusUnits > 0 && (
            <div style={{ fontSize: '0.76rem', marginTop: 8, color: 'var(--amber)' }} className="ms-num">
              Adjusted WACC: <strong>Rs. {holding.adjustedWacc.toFixed(2)}</strong> • Projected Value:{' '}
              <strong>{formatCurrency(holding.projectedValue, numberFormat, { hidden: hiddenNumbers })}</strong>
            </div>
          )}
        </div>
      )}

      {/* Purchase Lots & CGT Tracker */}
      <div style={{ marginBottom: 18, padding: 12, background: 'var(--surface-2)', borderRadius: 10 }}>
        <div style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-dim)', marginBottom: 8 }}>
          Purchase Lots & CGT Holding Period ({LONG_RATE} vs {SHORT_RATE})
        </div>

        {holding.nearestLtcgDaysLeft !== null && holding.nearestLtcgTaxSavings > 0 && (
          <div className="ms-banner info" style={{ padding: '8px 10px', marginBottom: 10, fontSize: '0.75rem' }}>
            <span>
              Hold {holding.nearestLtcgDaysLeft} more days for {LONG_RATE} CGT to save{' '}
              <strong>{formatCurrency(holding.nearestLtcgTaxSavings, numberFormat, { hidden: hiddenNumbers })}</strong>.
            </span>
          </div>
        )}

        {stockLots.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 10 }}>
            {stockLots.map((lot) => {
              const held = daysBetween(lot.purchaseDate);
              const isLt = held > LTCG_THRESHOLD_DAYS;
              return (
                <div
                  key={lot.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    fontSize: '0.75rem',
                    padding: '6px 8px',
                    background: 'var(--surface)',
                    borderRadius: 8,
                  }}
                  className="ms-num"
                >
                  <div>
                    <strong>{lot.purchaseDate}</strong> • {lot.units} u{lot.rate > 0 ? ` @ Rs. ${lot.rate}` : ''}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span className={`ms-badge ${isLt ? 'green' : 'amber'}`}>
                      {isLt ? LONG_RATE : `${SHORT_RATE} (${LTCG_THRESHOLD_DAYS - held + 1}d left)`}
                    </span>
                    {!readOnlyFamilyMode && (
                      <button
                        type="button"
                        className="ms-btn sm icon-only"
                        onClick={() => onDeleteLot(lot.id)}
                        title="Remove lot"
                      >
                        <IconTrash size={12} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p style={{ margin: '0 0 10px', fontSize: '0.75rem', color: 'var(--text-dim)' }}>
            No purchase dates recorded yet. Add a lot below to see when each one reaches the {LONG_RATE} rate.
          </p>
        )}

        {!readOnlyFamilyMode && (
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.3fr) minmax(0, 0.8fr) minmax(0, 0.8fr) auto', gap: 6 }}>
            <input
              type="date"
              className="ms-input"
              style={{ height: 32, padding: '0 6px', fontSize: '0.74rem' }}
              value={lotDate}
              onInput={(e) => setLotDate((e.target as HTMLInputElement).value)}
            />
            <input
              type="number"
              placeholder="Units"
              className="ms-input ms-num"
              style={{ height: 32, padding: '0 8px', fontSize: '0.74rem' }}
              value={lotUnits}
              onInput={(e) => setLotUnits((e.target as HTMLInputElement).value)}
            />
            <input
              type="number"
              placeholder="Rate"
              className="ms-input ms-num"
              style={{ height: 32, padding: '0 8px', fontSize: '0.74rem' }}
              value={lotRate}
              onInput={(e) => setLotRate((e.target as HTMLInputElement).value)}
            />
            <button type="button" className="ms-btn sm accent" style={{ height: 32 }} onClick={handleAddLot}>
              <IconPlus size={14} />
            </button>
          </div>
        )}
      </div>

      {/* Personal Notes */}
      {!readOnlyFamilyMode && (
        <div className="ms-field">
          <label>Strategy & Thesis Notes</label>
          <textarea
            rows={4}
            className="ms-input"
            style={{ height: 'auto', padding: 10, resize: 'vertical' }}
            placeholder="Entry thesis, exit targets, dividend expectations..."
            value={draftNote}
            onInput={(e) => setDraftNote((e.target as HTMLTextAreaElement).value)}
          />
          <button
            type="button"
            className="ms-btn sm accent"
            style={{ alignSelf: 'flex-end', marginTop: 6 }}
            onClick={() => onSaveNote(holding.symbol, draftNote.trim())}
          >
            Save Note
          </button>
        </div>
      )}
    </Drawer>
  );
}
