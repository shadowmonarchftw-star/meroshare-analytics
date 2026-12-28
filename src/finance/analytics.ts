import type {
  AccountData,
  EnrichedHolding,
  Holding,
  InvestorType,
  MarketQuote,
  PositionPart,
  PurchaseLot,
  UserSettings,
} from '../shared/types';
import { inferInstrumentType, resolveSector, SECTOR_COLORS } from '../shared/constants';
import { solveTargetSellPrice } from './nepseFees';
import { calculateBonusAdjustedWacc } from './wacc';
import { estimateLiquidation } from './taxEngine';

export interface SectorSummary {
  sector: string;
  color: string;
  count: number;
  value: number;
  investment: number;
  profit: number;
  profitPct: number;
  weightPct: number;
  dailyPL: number;
}

export interface RebalanceDelta {
  sector: string;
  currentWeightPct: number;
  targetWeightPct: number;
  diffPct: number;
  actionAmountRs: number; // Positive = buy, Negative = trim
}

export interface PortfolioMetrics {
  holdings: EnrichedHolding[];
  totalValue: number;
  totalInvestment: number;
  totalPL: number;
  totalPLPct: number;
  totalDayPL: number;
  totalDayPLPct: number;
  totalNetWalkAwayValue: number;
  totalEstimatedFees: number;
  totalEstimatedCgt: number;
  totalPotentialLtcgSavings: number;
  projectedValueWithBonus: number;
  stocksInProfit: number;
  stocksInLoss: number;
  stocksBreakeven: number;
  profitAmount: number;
  lossAmount: number;
  capitalAtRisk: number;
  avgReturnPct: number;
  medianReturnPct: number;
  bestPerformer: EnrichedHolding | null;
  worstPerformer: EnrichedHolding | null;
  heavyweights: EnrichedHolding[];
  concentratedStocks: EnrichedHolding[];
  missingWaccStocks: EnrichedHolding[];
  circuitUpStocks: EnrichedHolding[];
  circuitDownStocks: EnrichedHolding[];
  dailyGainers: EnrichedHolding[];
  dailyLosers: EnrichedHolding[];
  topGainers: EnrichedHolding[];
  topLosers: EnrichedHolding[];
  sectors: SectorSummary[];
  hhiIndex: number; // 0-10000 Herfindahl-Hirschman Index (lower = more diversified)
  effectivePositions: number; // 10000 / HHI
  healthScore: number;
  isSectorOverConcentrated: boolean;
  topSector: SectorSummary | null;
  returnBuckets: Record<string, number>;
  valueBuckets: Record<string, number>;
}

export function extractQuoteNumbers(
  quote: MarketQuote | number | undefined | null
): { price: number; prevClose: number } {
  if (typeof quote === 'number' && Number.isFinite(quote)) {
    return { price: quote, prevClose: quote };
  }
  if (quote && typeof quote === 'object') {
    const p = Number(quote.price);
    const pc = Number(quote.prev_close);
    const safePrice = Number.isFinite(p) && p > 0 ? p : Number.isFinite(pc) && pc > 0 ? pc : 0;
    const safePrev = Number.isFinite(pc) && pc > 0 ? pc : safePrice;
    return { price: safePrice, prevClose: safePrev };
  }
  return { price: 0, prevClose: 0 };
}

export function lookupMarketQuote(
  marketMap: Record<string, MarketQuote>,
  symbol: string
): MarketQuote | undefined {
  const key = symbol.trim().toUpperCase();
  if (marketMap[key]) return marketMap[key];
  const foundKey = Object.keys(marketMap).find((k) => k.trim().toUpperCase() === key);
  return foundKey ? marketMap[foundKey] : undefined;
}

/**
 * The one place that decides a holding's price. A close-only feed has no traded price, so an LTP
 * synced from Mero Share on the same trading day beats it.
 */
export function resolveLivePrice(
  holding: Pick<Holding, 'ltp' | 'prevClose' | 'ltpDate'>,
  quote: MarketQuote | undefined
): { price: number; prevClose: number } {
  const q = extractQuoteNumbers(quote);
  const syncedLtpIsCurrent =
    holding.ltp > 0 && Boolean(quote?.date) && (holding.ltpDate ?? '') >= (quote?.date ?? '');
  if (quote?.closeOnly && syncedLtpIsCurrent) {
    return { price: holding.ltp, prevClose: q.prevClose };
  }
  if (q.price > 0) return q;
  const price = Math.max(0, holding.ltp);
  return { price, prevClose: holding.prevClose > 0 ? holding.prevClose : price };
}

/** Totals for background work (badge, snapshots) that does not need full metrics. */
export function valuePortfolio(
  holdings: Holding[],
  marketData: Record<string, MarketQuote>
): { value: number; investment: number; unrealizedPL: number; dayPL: number; prevValue: number } {
  const total = { value: 0, investment: 0, unrealizedPL: 0, dayPL: 0, prevValue: 0 };
  for (const h of holdings) {
    const { price, prevClose } = resolveLivePrice(h, lookupMarketQuote(marketData, h.symbol));
    const value = price > 0 ? price * h.units : h.value;
    total.value += value;
    if (h.cost > 0) {
      total.investment += h.cost * h.units;
      total.unrealizedPL += value - h.cost * h.units;
    }
    if (price > 0 && prevClose > 0) {
      total.dayPL += (price - prevClose) * h.units;
      total.prevValue += prevClose * h.units;
    }
  }
  return total;
}

/**
 * Single-source-of-truth portfolio analytics computation.
 * All cards, tables, charts, weights, and exports consume this exact live-enriched dataset.
 */
export function computePortfolioMetrics(params: {
  holdings: Holding[];
  marketData: Record<string, MarketQuote>;
  bonusShares: Record<string, number>;
  lots: PurchaseLot[];
  settings: UserSettings;
  scripDirectory?: Record<string, { sector: string; companyName?: string; nepseId?: number }>;
  accountBreakdownBySymbol?: Record<
    string,
    Array<{ userKey: string; label: string; units: number; cost: number; value: number }>
  >;
  positionPartsBySymbol?: Record<string, PositionPart[]>; // set for the family view
  now?: Date;
}): PortfolioMetrics {
  const {
    holdings,
    marketData,
    bonusShares,
    lots,
    settings,
    scripDirectory,
    accountBreakdownBySymbol,
    positionPartsBySymbol,
    now = new Date(),
  } = params;

  const investorType: InvestorType = settings.defaultInvestorType || 'individual_short';

  // Pass 1: Live price enrichment
  const preliminary = holdings
    .filter((h) => h.units > 0 && h.symbol)
    .map((h) => {
      const symbol = h.symbol.trim().toUpperCase();
      const quote = lookupMarketQuote(marketData, symbol);
      const { price: liveLtp, prevClose: livePrevClose } = resolveLivePrice(h, quote);
      const liveValue = liveLtp > 0 ? liveLtp * h.units : h.value || 0;

      const positionParts = positionPartsBySymbol?.[symbol] ?? [
        {
          units: h.units,
          cost: h.cost > 0 ? h.cost : 0,
          lots: lots.filter((l) => l.symbol.trim().toUpperCase() === symbol),
        },
      ];

      // Units with no WACC have an unknown gain. They count towards value but never towards P/L;
      // treating their cost as zero would report the whole holding as profit.
      const costedParts = positionParts.filter((p) => p.cost > 0);
      const costedUnits = costedParts.reduce((s, p) => s + p.units, 0);
      const investment = costedParts.reduce((s, p) => s + p.units * p.cost, 0);
      const cost = costedUnits > 0 ? investment / costedUnits : 0;
      const liveGainLoss =
        costedUnits > 0 ? liveValue * (costedUnits / h.units) - investment : 0;
      const liveGainLossPct = investment > 0 ? (liveGainLoss / investment) * 100 : 0;

      const dailyChange = livePrevClose > 0 && liveLtp > 0 ? liveLtp - livePrevClose : 0;
      const dailyChangePct = livePrevClose > 0 ? (dailyChange / livePrevClose) * 100 : 0;
      const dailyPL = dailyChange * h.units;

      const isCircuitUp = dailyChangePct >= 9.85;
      const isCircuitDown = dailyChangePct <= -9.85;

      const pendingBonusUnits = Math.max(0, bonusShares[symbol] || 0);
      const adjustedWacc = calculateBonusAdjustedWacc(h.units, cost, pendingBonusUnits);
      const projectedUnits = h.units + pendingBonusUnits;
      const projectedValue = liveLtp > 0 ? projectedUnits * liveLtp : liveValue;

      const sector = resolveSector(symbol, [h.sector, quote?.sector], scripDirectory);
      const instrumentType = h.instrumentType ?? inferInstrumentType(symbol);

      const breakevenPrice = solveTargetSellPrice(h.units, cost, 0, investorType);
      const goalPrice20 = solveTargetSellPrice(h.units, cost, 20, investorType);

      const taxInfo = estimateLiquidation(positionParts, liveLtp, investorType, now);

      return {
        ...h,
        symbol,
        sector,
        instrumentType,
        cost,
        investment,
        liveLtp,
        livePrevClose,
        liveValue,
        liveGainLoss,
        liveGainLossPct,
        dailyChange,
        dailyChangePct,
        dailyPL,
        weightPct: 0,
        isCircuitUp,
        isCircuitDown,
        pendingBonusUnits,
        adjustedWacc,
        projectedUnits,
        projectedValue,
        breakevenPrice,
        goalPrice20,
        netWalkAwayValue: taxInfo.netWalkAwayValue,
        estimatedSellFees: taxInfo.estimatedSellFeesAtLtp,
        estimatedCgt: taxInfo.estimatedCgtAtLtp,
        shortTermUnits: taxInfo.shortTermUnits,
        longTermUnits: taxInfo.longTermUnits,
        nearestLtcgDaysLeft: taxInfo.nearestLtcgDaysLeft,
        nearestLtcgTaxSavings: taxInfo.nearestLtcgTaxSavings,
        positionParts,
        costedUnits,
        hasMissingWacc: costedUnits < h.units,
        accountBreakdown: accountBreakdownBySymbol?.[symbol],
      } satisfies EnrichedHolding;
    });

  const totalValue = preliminary.reduce((s, h) => s + h.liveValue, 0);
  const totalInvestment = preliminary.reduce((s, h) => s + h.investment, 0);
  const totalPL = preliminary.reduce((s, h) => s + h.liveGainLoss, 0);
  const totalPLPct = totalInvestment > 0 ? (totalPL / totalInvestment) * 100 : 0;

  const totalPrevValue = preliminary.reduce((s, h) => s + h.livePrevClose * h.units, 0);
  const totalDayPL = preliminary.reduce((s, h) => s + h.dailyPL, 0);
  const totalDayPLPct = totalPrevValue > 0 ? (totalDayPL / totalPrevValue) * 100 : 0;

  const totalNetWalkAwayValue = preliminary.reduce((s, h) => s + h.netWalkAwayValue, 0);
  const totalEstimatedFees = preliminary.reduce((s, h) => s + h.estimatedSellFees, 0);
  const totalEstimatedCgt = preliminary.reduce((s, h) => s + h.estimatedCgt, 0);
  const totalPotentialLtcgSavings = preliminary.reduce((s, h) => s + h.nearestLtcgTaxSavings, 0);
  const projectedValueWithBonus = preliminary.reduce((s, h) => s + h.projectedValue, 0);

  // Pass 2: Assign weights
  const enriched = preliminary.map((h) => ({
    ...h,
    weightPct: totalValue > 0 ? (h.liveValue / totalValue) * 100 : 0,
  }));

  // Sectors
  const sectorMap = new Map<
    string,
    { count: number; value: number; investment: number; profit: number; dailyPL: number }
  >();
  for (const h of enriched) {
    const entry = sectorMap.get(h.sector) ?? {
      count: 0,
      value: 0,
      investment: 0,
      profit: 0,
      dailyPL: 0,
    };
    entry.count += 1;
    entry.value += h.liveValue;
    entry.investment += h.investment;
    entry.profit += h.liveGainLoss;
    entry.dailyPL += h.dailyPL;
    sectorMap.set(h.sector, entry);
  }

  const sectors: SectorSummary[] = Array.from(sectorMap.entries())
    .map(([sector, d]) => ({
      sector,
      color: SECTOR_COLORS[sector] ?? '#64748b',
      count: d.count,
      value: d.value,
      investment: d.investment,
      profit: d.profit,
      profitPct: d.investment > 0 ? (d.profit / d.investment) * 100 : 0,
      weightPct: totalValue > 0 ? (d.value / totalValue) * 100 : 0,
      dailyPL: d.dailyPL,
    }))
    .sort((a, b) => b.value - a.value);

  const topSector = sectors[0] ?? null;
  const isSectorOverConcentrated =
    Boolean(topSector) && topSector.weightPct > settings.sectorConcentrationThresholdPct;

  // Risk & Concentration (HHI)
  const hhiIndex = Math.round(
    enriched.reduce((sum, h) => sum + h.weightPct * h.weightPct, 0)
  );
  const effectivePositions = hhiIndex > 0 ? Math.round((10_000 / hhiIndex) * 10) / 10 : 0;

  const concentratedStocks = enriched
    .filter((h) => h.weightPct > settings.concentrationThresholdPct)
    .sort((a, b) => b.weightPct - a.weightPct);

  const missingWaccStocks = enriched.filter((h) => h.hasMissingWacc);
  const circuitUpStocks = enriched.filter((h) => h.isCircuitUp);
  const circuitDownStocks = enriched.filter((h) => h.isCircuitDown);

  const costed = enriched.filter((h) => h.costedUnits > 0);
  const stocksInProfit = enriched.filter((h) => h.liveGainLoss > 0).length;
  const stocksInLoss = enriched.filter((h) => h.liveGainLoss < 0).length;
  const stocksBreakeven = costed.filter((h) => h.liveGainLoss === 0).length;

  const profitAmount = enriched
    .filter((h) => h.liveGainLoss > 0)
    .reduce((s, h) => s + h.liveGainLoss, 0);
  const lossAmount = Math.abs(
    enriched.filter((h) => h.liveGainLoss < 0).reduce((s, h) => s + h.liveGainLoss, 0)
  );
  const capitalAtRisk = enriched
    .filter((h) => h.liveGainLoss < 0)
    .reduce((s, h) => s + h.liveValue, 0);

  const returns = costed.map((h) => h.liveGainLossPct);
  const avgReturnPct =
    returns.length > 0 ? returns.reduce((a, b) => a + b, 0) / returns.length : 0;
  const sortedReturns = [...returns].sort((a, b) => a - b);
  const mid = Math.floor(sortedReturns.length / 2);
  const medianReturnPct =
    sortedReturns.length === 0
      ? 0
      : sortedReturns.length % 2 === 1
        ? sortedReturns[mid]
        : (sortedReturns[mid - 1] + sortedReturns[mid]) / 2;

  const bestPerformer =
    costed.length > 0
      ? [...costed].sort((a, b) => b.liveGainLossPct - a.liveGainLossPct)[0]
      : null;
  const worstPerformer =
    costed.length > 0
      ? [...costed].sort((a, b) => a.liveGainLossPct - b.liveGainLossPct)[0]
      : null;

  const heavyweights = [...enriched].sort((a, b) => b.liveValue - a.liveValue).slice(0, 5);
  const topGainers = [...enriched]
    .filter((h) => h.liveGainLoss > 0)
    .sort((a, b) => b.liveGainLoss - a.liveGainLoss)
    .slice(0, 5);
  const topLosers = [...enriched]
    .filter((h) => h.liveGainLoss < 0)
    .sort((a, b) => a.liveGainLoss - b.liveGainLoss)
    .slice(0, 5);

  const dailyGainers = [...enriched]
    .filter((h) => h.dailyChange > 0.01)
    .sort((a, b) => b.dailyChangePct - a.dailyChangePct)
    .slice(0, 5);
  const dailyLosers = [...enriched]
    .filter((h) => h.dailyChange < -0.01)
    .sort((a, b) => a.dailyChangePct - b.dailyChangePct)
    .slice(0, 5);

  // Upgraded Quantitative Health Score (0-100):
  // - 35% Profitability breadth
  // - 25% HHI diversification score (HHI <= 1000 = 100%, HHI >= 5000 = 0%)
  // - 20% Sector spread (up to 6+ sectors)
  // - 20% Weighted return health
  // - Penalties for single-stock concentration and sector over-concentration
  const profitRatio = costed.length > 0 ? stocksInProfit / costed.length : 0;
  const hhiScore =
    enriched.length === 0
      ? 0
      : Math.max(0, Math.min(1, (5000 - hhiIndex) / 4000));
  const sectorSpreadScore = Math.min(1, sectors.length / 6);
  const returnScore = Math.max(0, Math.min(1, (totalPLPct + 20) / 50));
  const concentrationPenalty =
    concentratedStocks.length * 6 + (isSectorOverConcentrated ? 10 : 0);

  // With no WACC at all the two return-based parts are unknown, so score diversification alone
  const rawScore =
    costed.length > 0
      ? profitRatio * 35 + hhiScore * 25 + sectorSpreadScore * 20 + returnScore * 20
      : ((hhiScore * 25 + sectorSpreadScore * 20) / 45) * 100;
  const healthScore =
    enriched.length === 0
      ? 0
      : Math.round(
          Math.max(
            0,
            Math.min(
              100,
              rawScore - concentrationPenalty
            )
          )
        );

  const returnBuckets: Record<string, number> = {
    'Below -20%': costed.filter((h) => h.liveGainLossPct < -20).length,
    '-20% to -10%': costed.filter(
      (h) => h.liveGainLossPct >= -20 && h.liveGainLossPct < -10
    ).length,
    '-10% to 0%': costed.filter(
      (h) => h.liveGainLossPct >= -10 && h.liveGainLossPct < 0
    ).length,
    '0% to 10%': costed.filter(
      (h) => h.liveGainLossPct >= 0 && h.liveGainLossPct < 10
    ).length,
    '10% to 25%': costed.filter(
      (h) => h.liveGainLossPct >= 10 && h.liveGainLossPct < 25
    ).length,
    'Above 25%': costed.filter((h) => h.liveGainLossPct >= 25).length,
  };

  const valueBuckets: Record<string, number> = {
    'Under 25K': enriched.filter((h) => h.liveValue < 25_000).length,
    '25K - 50K': enriched.filter(
      (h) => h.liveValue >= 25_000 && h.liveValue < 50_000
    ).length,
    '50K - 1L': enriched.filter(
      (h) => h.liveValue >= 50_000 && h.liveValue < 100_000
    ).length,
    '1L - 2.5L': enriched.filter(
      (h) => h.liveValue >= 100_000 && h.liveValue < 250_000
    ).length,
    'Above 2.5L': enriched.filter((h) => h.liveValue >= 250_000).length,
  };

  return {
    holdings: enriched,
    totalValue,
    totalInvestment,
    totalPL,
    totalPLPct,
    totalDayPL,
    totalDayPLPct,
    totalNetWalkAwayValue,
    totalEstimatedFees,
    totalEstimatedCgt,
    totalPotentialLtcgSavings,
    projectedValueWithBonus,
    stocksInProfit,
    stocksInLoss,
    stocksBreakeven,
    profitAmount,
    lossAmount,
    capitalAtRisk,
    avgReturnPct,
    medianReturnPct,
    bestPerformer,
    worstPerformer,
    heavyweights,
    concentratedStocks,
    missingWaccStocks,
    circuitUpStocks,
    circuitDownStocks,
    dailyGainers,
    dailyLosers,
    topGainers,
    topLosers,
    sectors,
    hhiIndex,
    effectivePositions,
    healthScore,
    isSectorOverConcentrated,
    topSector,
    returnBuckets,
    valueBuckets,
  };
}

/**
 * Computes exact rupee buy/sell deltas to rebalance portfolio into user's target sector weights.
 */
export function computeRebalanceDeltas(
  sectors: SectorSummary[],
  totalValue: number,
  targetWeights: Record<string, number>
): RebalanceDelta[] {
  const allSectors = new Set([...sectors.map((s) => s.sector), ...Object.keys(targetWeights)]);
  const bySector = new Map(sectors.map((s) => [s.sector, s]));

  return Array.from(allSectors)
    .map((sector) => {
      const current = bySector.get(sector);
      const currentWeightPct = current?.weightPct ?? 0;
      // A sector with no target set stays where it is instead of being flagged for a full sell-off
      const targetWeightPct = targetWeights[sector] ?? currentWeightPct;
      const diffPct = targetWeightPct - currentWeightPct;
      const actionAmountRs = (diffPct / 100) * totalValue;
      return {
        sector,
        currentWeightPct,
        targetWeightPct,
        diffPct,
        actionAmountRs,
      };
    })
    .filter((d) => d.currentWeightPct > 0 || d.targetWeightPct > 0)
    .sort((a, b) => Math.abs(b.actionAmountRs) - Math.abs(a.actionAmountRs));
}

/**
 * Consolidates multiple family BOID accounts into one merged portfolio. Per-account slices are kept
 * so that fees, CGT and missing WACC are still worked out one account at a time.
 */
export function consolidateFamilyAccounts(accounts: AccountData[]): {
  holdings: Holding[];
  bonusShares: Record<string, number>;
  lots: PurchaseLot[];
  accountBreakdownBySymbol: Record<
    string,
    Array<{ userKey: string; label: string; units: number; cost: number; value: number }>
  >;
  positionPartsBySymbol: Record<string, PositionPart[]>;
} {
  const merged = new Map<string, Holding>();
  const bonusShares: Record<string, number> = {};
  const lots: PurchaseLot[] = [];
  const breakdown: Record<
    string,
    Array<{ userKey: string; label: string; units: number; cost: number; value: number }>
  > = {};

  const parts: Record<string, PositionPart[]> = {};

  for (const acc of accounts) {
    for (const lot of acc.lots || []) {
      lots.push(lot);
    }
    for (const [sym, units] of Object.entries(acc.bonusShares || {})) {
      const key = sym.trim().toUpperCase();
      bonusShares[key] = (bonusShares[key] || 0) + (Number(units) || 0);
    }
    for (const h of acc.portfolio || []) {
      if (!h.symbol || h.units <= 0) continue;
      const sym = h.symbol.trim().toUpperCase();
      if (!breakdown[sym]) breakdown[sym] = [];
      breakdown[sym].push({
        userKey: acc.profile.userKey,
        label: acc.profile.label,
        units: h.units,
        cost: h.cost,
        value: h.value,
      });

      (parts[sym] ??= []).push({
        units: h.units,
        cost: h.cost > 0 ? h.cost : 0,
        lots: (acc.lots || []).filter((l) => l.symbol.trim().toUpperCase() === sym),
      });

      const existing = merged.get(sym);
      if (!existing) {
        merged.set(sym, { ...h, symbol: sym });
      } else {
        const totalUnits = existing.units + h.units;
        const totalInv = existing.investment + h.investment;
        const costedUnits = parts[sym].reduce((s, p) => s + (p.cost > 0 ? p.units : 0), 0);
        const blendedCost = costedUnits > 0 ? totalInv / costedUnits : 0;
        const newer = (h.ltpDate ?? '') >= (existing.ltpDate ?? '') && h.ltp > 0 ? h : existing;
        const totalVal = existing.value + h.value;
        merged.set(sym, {
          ...existing,
          units: totalUnits,
          investment: totalInv,
          cost: blendedCost,
          value: totalVal,
          gainLoss: totalVal - totalInv,
          ltp: newer.ltp,
          prevClose: newer.prevClose,
          ltpDate: newer.ltpDate,
        });
      }
    }
  }

  return {
    holdings: Array.from(merged.values()),
    bonusShares,
    lots,
    accountBreakdownBySymbol: breakdown,
    positionPartsBySymbol: parts,
  };
}
