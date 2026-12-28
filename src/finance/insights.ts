import type { CorporateAction, EnrichedHolding, InvestorType, NumberFormatMode } from '../shared/types';
import type { PortfolioMetrics } from './analytics';
import { CGT_RATES, formatRate } from './nepseFees';
import { estimateLiquidation } from './taxEngine';
import { computeDaysToDate } from './corporateMath';
import { formatCurrency, maskText } from '../shared/format';

export interface SmartInsight {
  id: string;
  severity: 'positive' | 'warning' | 'info' | 'danger';
  tag: string;
  headline: string;
  detail: string;
  actionTab?: 'holdings' | 'analytics' | 'corporate' | 'alerts';
  actionSymbol?: string;
}

export interface PortfolioBreadth {
  advancers: number;
  unchanged: number;
  decliners: number;
  total: number;
}

export function computeHealthGrade(score: number): string {
  if (score >= 88) return 'A+';
  if (score >= 78) return 'A';
  if (score >= 68) return 'B+';
  if (score >= 56) return 'B';
  if (score >= 42) return 'C';
  return 'D';
}

export function computePortfolioBreadth(holdings: EnrichedHolding[]): PortfolioBreadth {
  let advancers = 0;
  let unchanged = 0;
  let decliners = 0;
  for (const h of holdings) {
    if (h.dailyChangePct > 0.05) advancers++;
    else if (h.dailyChangePct < -0.05) decliners++;
    else unchanged++;
  }
  return { advancers, unchanged, decliners, total: holdings.length };
}

export function generateSmartInsights(params: {
  metrics: PortfolioMetrics;
  corporateActions: CorporateAction[];
  numberFormat: NumberFormatMode;
  hiddenNumbers: boolean;
  hiddenNames: boolean;
  now?: Date;
}): SmartInsight[] {
  const { metrics, corporateActions, numberFormat, hiddenNumbers, hiddenNames, now = new Date() } = params;
  const insights: SmartInsight[] = [];

  if (metrics.holdings.length === 0) return insights;

  // 1. Biggest Intraday Driver
  const sortedByDayPL = [...metrics.holdings].sort((a, b) => Math.abs(b.dailyPL) - Math.abs(a.dailyPL));
  const topDriver = sortedByDayPL[0];
  if (topDriver && Math.abs(topDriver.dailyPL) >= 100) {
    const share =
      Math.abs(metrics.totalDayPL) > 10
        ? Math.min(100, Math.round((Math.abs(topDriver.dailyPL) / Math.abs(metrics.totalDayPL)) * 100))
        : null;
    insights.push({
      id: 'intraday_driver',
      severity: topDriver.dailyPL >= 0 ? 'positive' : 'danger',
      tag: 'Intraday Driver',
      headline: `${maskText(topDriver.symbol, hiddenNames)} moved ${formatCurrency(topDriver.dailyPL, numberFormat, {
        signed: true,
        compact: true,
        hidden: hiddenNumbers,
      })} today`,
      detail: share
        ? `Accounts for ~${share}% of today's net portfolio swing (${topDriver.dailyChangePct >= 0 ? '+' : ''}${topDriver.dailyChangePct.toFixed(2)}%).`
        : `${topDriver.dailyChangePct >= 0 ? '+' : ''}${topDriver.dailyChangePct.toFixed(2)}% on ${topDriver.units} units.`,
      actionSymbol: topDriver.symbol,
    });
  }

  // 2. Urgent Book Closure (< 10 days)
  const heldSet = new Set(metrics.holdings.map((h) => h.symbol));
  const urgentActions = corporateActions
    .filter((a) => heldSet.has(a.symbol.toUpperCase()))
    .map((a) => ({ action: a, days: computeDaysToDate(a.bookClosure, now) }))
    .filter((x) => x.days !== null && x.days >= 0 && x.days <= 10)
    .sort((a, b) => (a.days ?? 99) - (b.days ?? 99));

  if (urgentActions.length > 0) {
    const first = urgentActions[0];
    insights.push({
      id: 'urgent_book_closure',
      severity: 'warning',
      tag: 'Book Closure',
      headline: `${maskText(first.action.symbol, hiddenNames)} closes in ${first.days === 0 ? 'TODAY' : `${first.days}d`}`,
      detail:
        first.action.type === 'Dividend'
          ? `${first.action.bonusPct ?? 0}% bonus + ${first.action.cashPct ?? 0}% cash dividend.`
          : `Right share ratio ${first.action.ratio || 'TBA'}.`,
      actionTab: 'corporate',
    });
  }

  // 3. LTCG Tax Alpha
  if (metrics.totalPotentialLtcgSavings >= 500) {
    const soonest = [...metrics.holdings]
      .filter((h) => h.nearestLtcgDaysLeft !== null && h.nearestLtcgTaxSavings > 0)
      .sort((a, b) => (a.nearestLtcgDaysLeft ?? 999) - (b.nearestLtcgDaysLeft ?? 999))[0];
    insights.push({
      id: 'tax_alpha',
      severity: 'info',
      tag: 'Tax Alpha',
      headline: `Save ${formatCurrency(metrics.totalPotentialLtcgSavings, numberFormat, {
        compact: true,
        hidden: hiddenNumbers,
      })} via ${formatRate(CGT_RATES.individual_long)} long-term CGT`,
      detail: soonest
        ? `Hold ${maskText(soonest.symbol, hiddenNames)} ${soonest.nearestLtcgDaysLeft} more days to cut CGT from ${formatRate(CGT_RATES.individual_short)} to ${formatRate(CGT_RATES.individual_long)}.`
        : 'Short-term profitable lots approaching 365-day threshold.',
      actionTab: 'analytics',
    });
  }

  // 4. Top-3 Concentration Check
  const top3Weight = [...metrics.holdings]
    .sort((a, b) => b.weightPct - a.weightPct)
    .slice(0, 3)
    .reduce((s, h) => s + h.weightPct, 0);
  if (metrics.holdings.length >= 4) {
    insights.push({
      id: 'top3_concentration',
      severity: top3Weight > 60 ? 'warning' : 'info',
      tag: `Grade ${computeHealthGrade(metrics.healthScore)}`,
      headline: `Top 3 scrips = ${top3Weight.toFixed(1)}% of portfolio`,
      detail: `HHI ${metrics.hhiIndex} (${metrics.effectivePositions} effective equal-weight positions across ${metrics.sectors.length} sectors).`,
      actionTab: 'analytics',
    });
  }

  // 5. Pending Bonus Uplift
  const bonusDelta = metrics.projectedValueWithBonus - metrics.totalValue;
  if (bonusDelta > 0) {
    insights.push({
      id: 'bonus_uplift',
      severity: 'positive',
      tag: 'Pending Bonus',
      headline: `+${formatCurrency(bonusDelta, numberFormat, { compact: true, hidden: hiddenNumbers })} incoming bonus value`,
      detail: `Projected portfolio value reaches ${formatCurrency(metrics.projectedValueWithBonus, numberFormat, {
        compact: true,
        hidden: hiddenNumbers,
      })} once credited.`,
      actionTab: 'holdings',
    });
  }

  return insights.slice(0, 4);
}

export interface StressTestResult {
  shockedValue: number;
  valueDelta: number;
  shockedPL: number;
  shockedPLPct: number;
  shockedWalkAway: number;
  shockedGoalPct: number;
}

/**
 * Simulates portfolio impact under a broad NEPSE shock % plus optional per-sector shocks %.
 */
export function computeMarketStressTest(
  metrics: PortfolioMetrics,
  marketShockPct: number,
  sectorShockPct: Record<string, number>,
  portfolioGoal: number,
  investorType: InvestorType
): StressTestResult {
  let shockedValue = 0;
  let shockedWalkAway = 0;
  let shockedPL = 0;

  for (const h of metrics.holdings) {
    const secAdj = sectorShockPct[h.sector] ?? 0;
    const combinedFactor = Math.max(0.05, 1 + (marketShockPct + secAdj) / 100);
    const shockedLtp = h.liveLtp * combinedFactor;
    shockedValue += shockedLtp * h.units;
    if (h.costedUnits > 0) shockedPL += shockedLtp * h.costedUnits - h.investment;
    shockedWalkAway += estimateLiquidation(h.positionParts, shockedLtp, investorType).netWalkAwayValue;
  }

  const valueDelta = shockedValue - metrics.totalValue;
  const shockedPLPct = metrics.totalInvestment > 0 ? (shockedPL / metrics.totalInvestment) * 100 : 0;
  const shockedGoalPct = portfolioGoal > 0 ? Math.min(100, (shockedValue / portfolioGoal) * 100) : 0;

  return {
    shockedValue,
    valueDelta,
    shockedPL,
    shockedPLPct,
    shockedWalkAway,
    shockedGoalPct,
  };
}
