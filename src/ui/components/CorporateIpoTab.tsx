import type {
  CorporateAction,
  EnrichedHolding,
  IpoApplication,
  NumberFormatMode,
  OpenIssue,
} from '../../shared/types';
import { projectCorporateAction, type CorporateProjection } from '../../finance/corporateMath';
import { formatCurrency, formatNumber } from '../../shared/format';

interface Props {
  holdings: EnrichedHolding[];
  corporateActions: CorporateAction[];
  ipoApplications: IpoApplication[];
  openIssues: OpenIssue[];
  numberFormat: NumberFormatMode;
  hiddenNumbers: boolean;
  readOnlyFamilyMode: boolean;
  onApplyPendingBonus: (symbol: string, bonusUnits: number) => void;
  onRefreshCorporate: () => void;
}

function closureOrder(p: CorporateProjection): number {
  if (p.daysToBookClosure === null) return 10_000;
  return p.bookClosurePassed ? 20_000 - p.daysToBookClosure : p.daysToBookClosure;
}

export function CorporateIpoTab({
  holdings,
  corporateActions,
  ipoApplications,
  openIssues,
  numberFormat,
  hiddenNumbers,
  readOnlyFamilyMode,
  onApplyPendingBonus,
  onRefreshCorporate,
}: Props) {
  const holdingBySym = new Map(holdings.map((h) => [h.symbol, h]));

  const myProjections = corporateActions
    .filter((a) => holdingBySym.has(a.symbol.toUpperCase()))
    .map((a) => {
      const h = holdingBySym.get(a.symbol.toUpperCase())!;
      return projectCorporateAction(a, h.units, h.liveLtp);
    })
    // Nearest closure first, then undated ones, then closures that already passed
    .sort((a, b) => closureOrder(a) - closureOrder(b));
  const upcoming = myProjections.filter((p) => !p.bookClosurePassed);

  const totalExpectedNetCash = upcoming.reduce((s, p) => s + p.expectedNetCash, 0);
  const totalExpectedBonusUnits = upcoming.reduce((s, p) => s + p.expectedBonusUnits, 0);

  // IPO / ASBA analytics
  const completedApps = ipoApplications.filter(
    (a) => a.status === 'Allotted' || a.status === 'Not Allotted'
  );
  const allottedApps = ipoApplications.filter((a) => a.status === 'Allotted');
  const hitRate = completedApps.length > 0 ? (allottedApps.length / completedApps.length) * 100 : 0;
  const blockedCash = ipoApplications
    .filter((a) => a.status === 'Pending' || a.status === 'Verified')
    .reduce((s, a) => s + a.appliedAmount, 0);

  return (
    <div>
      {/* Smart Corporate Actions */}
      <div className="ms-card" style={{ marginBottom: 20 }}>
        <div className="ms-card-title" style={{ flexWrap: 'wrap' }}>
          <span>Corporate Actions for Your Holdings ({myProjections.length})</span>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            {totalExpectedNetCash > 0 && (
              <span className="ms-badge green ms-num">
                Est. Net Cash Div: {formatCurrency(totalExpectedNetCash, numberFormat, { hidden: hiddenNumbers })}
              </span>
            )}
            {totalExpectedBonusUnits > 0 && (
              <span className="ms-badge amber ms-num">
                Est. Bonus: +{formatNumber(totalExpectedBonusUnits, numberFormat)} units
              </span>
            )}
            <button type="button" className="ms-btn sm" onClick={onRefreshCorporate}>
              Refresh Feed
            </button>
          </div>
        </div>

        {myProjections.length === 0 ? (
          <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-dim)' }}>
            No proposed dividends or right shares for the scrips you hold. The ShareSansar list is
            checked every six hours.
          </p>
        ) : (
          <div className="ms-grid two" style={{ marginBottom: 0 }}>
            {myProjections.map((p) => (
              <div
                key={p.action.id}
                style={{
                  background: 'var(--surface-2)',
                  border: '1px solid var(--border)',
                  borderRadius: 12,
                  padding: 14,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <strong style={{ fontSize: '0.95rem' }}>{p.action.symbol}</strong>
                    <span className={`ms-badge ${p.action.type === 'Dividend' ? 'green' : 'amber'}`}>
                      {p.action.type}
                    </span>
                  </div>
                  {p.daysToBookClosure !== null && (
                    <span className={`ms-badge ${p.bookClosurePassed ? 'blue' : p.daysToBookClosure <= 5 ? 'red' : 'amber'}`}>
                      {p.bookClosurePassed
                        ? `BC passed (${p.action.bookClosure})`
                        : p.daysToBookClosure === 0
                        ? 'Book Closure TODAY'
                        : `${p.daysToBookClosure}d to Book Closure`}
                    </span>
                  )}
                </div>

                {p.action.type === 'Dividend' ? (
                  <div style={{ fontSize: '0.78rem', display: 'flex', flexDirection: 'column', gap: 4 }} className="ms-num">
                    <div>
                      Declared: <strong>{p.action.bonusPct ?? 0}% Bonus</strong> +{' '}
                      <strong>{p.action.cashPct ?? 0}% Cash</strong>
                    </div>
                    <div>
                      Your Payout ({formatNumber(p.heldUnits, numberFormat)} u):{' '}
                      <strong className="ms-pos">+{formatNumber(p.expectedBonusUnits, numberFormat)} bonus</strong> •{' '}
                      <strong className="ms-pos">
                        {formatCurrency(p.expectedNetCash, numberFormat, { hidden: hiddenNumbers })}
                      </strong>{' '}
                      net cash (after 5% tax on cash and bonus)
                    </div>
                    {p.postAdjustmentPrice && (
                      <div style={{ color: 'var(--text-dim)' }}>
                        Post-Adjustment Theoretical Price: <strong>Rs. {p.postAdjustmentPrice}</strong>
                      </div>
                    )}
                    {!readOnlyFamilyMode && p.expectedBonusUnits > 0 && (
                      <button
                        type="button"
                        className="ms-btn sm accent"
                        style={{ alignSelf: 'flex-start', marginTop: 6 }}
                        onClick={() => onApplyPendingBonus(p.action.symbol, p.expectedBonusUnits)}
                      >
                        Add +{p.expectedBonusUnits} to Pending Bonus
                      </button>
                    )}
                  </div>
                ) : (
                  <div style={{ fontSize: '0.78rem', display: 'flex', flexDirection: 'column', gap: 4 }} className="ms-num">
                    <div>
                      Ratio: <strong>{p.action.ratio}</strong> • Status: <strong>{p.action.status}</strong>
                    </div>
                    <div>
                      Entitlement: <strong>{formatNumber(p.expectedRightUnits, numberFormat)} units</strong> • Cash
                      Needed:{' '}
                      <strong>{formatCurrency(p.expectedRightCost, numberFormat, { hidden: hiddenNumbers })}</strong>
                    </div>
                    {p.postAdjustmentPrice && (
                      <div style={{ color: 'var(--text-dim)' }}>
                        Post-Right Theoretical Price: <strong>Rs. {p.postAdjustmentPrice}</strong>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* IPO / ASBA Intelligence */}
      <div className="ms-grid two">
        <div className="ms-card">
          <div className="ms-card-title">
            <span>Open IPO / FPO / Right Issues ({openIssues.length})</span>
            <span className="ms-pill info">From Mero Share ASBA</span>
          </div>
          {openIssues.length === 0 ? (
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-dim)' }}>
              No active issues synced yet. Click <strong>Sync</strong> while logged into Mero Share to fetch open ASBA issues.
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {openIssues.map((issue) => (
                <div
                  key={issue.id}
                  style={{
                    padding: 12,
                    borderRadius: 10,
                    background: 'var(--surface-2)',
                    border: '1px solid var(--border)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <strong style={{ fontSize: '0.84rem' }}>{issue.companyName}</strong>
                    <span className="ms-badge green">{issue.shareType}</span>
                  </div>
                  <div style={{ fontSize: '0.74rem', color: 'var(--text-dim)', marginTop: 4 }}>
                    {issue.shareGroup ? `${issue.shareGroup} • ` : ''}
                    {issue.issueOpenDate && issue.issueCloseDate
                      ? `${issue.issueOpenDate} → ${issue.issueCloseDate}`
                      : 'Check Mero Share My ASBA'}
                    {issue.shareValue ? ` • Rs. ${issue.shareValue}/unit` : ''}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="ms-card">
          <div className="ms-card-title">
            <span>IPO / ASBA Allotment Analytics</span>
            <span className="ms-badge purple ms-num">Hit Rate: {hitRate.toFixed(1)}%</span>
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
              <div style={{ fontSize: '0.66rem', color: 'var(--text-dim)', textTransform: 'uppercase' }}>Applied</div>
              <div style={{ fontSize: '1.1rem', fontWeight: 800 }}>{ipoApplications.length}</div>
            </div>
            <div style={{ background: 'var(--surface-2)', padding: 10, borderRadius: 10 }}>
              <div style={{ fontSize: '0.66rem', color: 'var(--text-dim)', textTransform: 'uppercase' }}>Allotted</div>
              <div style={{ fontSize: '1.1rem', fontWeight: 800, color: 'var(--green)' }}>{allottedApps.length}</div>
            </div>
            <div style={{ background: 'var(--surface-2)', padding: 10, borderRadius: 10 }}>
              <div style={{ fontSize: '0.66rem', color: 'var(--text-dim)', textTransform: 'uppercase' }}>Cash Blocked</div>
              <div style={{ fontSize: '1.0rem', fontWeight: 800, color: 'var(--amber)' }}>
                {formatCurrency(blockedCash, numberFormat, { compact: true, hidden: hiddenNumbers })}
              </div>
            </div>
          </div>

          {ipoApplications.length === 0 ? (
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-dim)' }}>
              No ASBA application history synced yet. Sync from Mero Share to compute your real IPO allotment hit rate.
            </p>
          ) : (
            <div style={{ maxHeight: 260, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {ipoApplications.slice(0, 25).map((app) => (
                <div
                  key={app.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                    padding: '8px 10px',
                    background: 'var(--surface-2)',
                    borderRadius: 8,
                    fontSize: '0.76rem',
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {app.companyName}
                    </div>
                    <div style={{ color: 'var(--text-dim)', fontSize: '0.7rem' }} className="ms-num">
                      Applied: {app.appliedUnits} u ({formatCurrency(app.appliedAmount, numberFormat, { hidden: hiddenNumbers })})
                      {app.allottedUnits > 0 ? ` • Allotted: ${app.allottedUnits} u` : ''}
                    </div>
                  </div>
                  <span
                    className={`ms-badge ${
                      app.status === 'Allotted'
                        ? 'green'
                        : app.status === 'Not Allotted' || app.status === 'Rejected'
                        ? 'red'
                        : 'amber'
                    }`}
                  >
                    {app.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
