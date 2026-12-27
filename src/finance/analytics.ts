import type {
  AccountData,
  EnrichedHolding,
  Holding,
  InvestorType,
  MarketQuote,
  PurchaseLot,
  UserSettings,
} from '../shared/types';
import { inferInstrumentType, resolveSector, SECTOR_COLORS } from '../shared/constants';
import { solveTargetSellPrice } from './nepseFees';
import { calculateBonusAdjustedWacc } from './wacc';
import { classifyHoldingTaxLots } from './taxEngine';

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
    now = new Date(),
  } = params;

  const investorType: InvestorType = settings.defaultInvestorType || 'individual_short';

  // Pass 1: Live price enrichment
  const preliminary = holdings
    .filter((h) => h.units > 0 && h.symbol)
    .map((h) => {
      const symbol = h.symbol.trim().toUpperCase();
      const quote = lookupMarketQuote(marketData, symbol);
      const { price: quoteLtp, prevClose: quotePrev } = extractQuoteNumbers(quote);

      const liveLtp = quoteLtp > 0 ? quoteLtp : h.ltp > 0 ? h.ltp : 0;
      const livePrevClose =
        quotePrev > 0 ? quotePrev : h.prevClose > 0 ? h.prevClose : liveLtp;

      const liveValue = liveLtp > 0 ? liveLtp * h.units : h.value || 0;
      const cost = h.cost > 0 ? h.cost : 0;
      const investment = cost > 0 ? cost * h.units : h.investment || 0;
      const liveGainLoss = liveValue - investment;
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

      const stockLots = lots.filter((l) => l.symbol.trim().toUpperCase() === symbol);
      const taxInfo = classifyHoldingTaxLots(
        h.units,
        liveLtp,
        cost,
        stockLots,
        investorType,
        now
      );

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
        hasMissingWacc: cost <= 0,
        accountBreakdown: accountBreakdownBySymbol?.[symbol],
      } satisfies EnrichedHolding;
    });

  const totalValue = preliminary.reduce((s, h) => s + h.liveValue, 0);
  const totalInvestment = preliminary.reduce((s, h) => s + h.investment, 0);
  const totalPL = totalValue - totalInvestment;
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

  const stocksInProfit = enriched.filter((h) => h.liveGainLoss > 0).length;
  const stocksInLoss = enriched.filter((h) => h.liveGainLoss < 0).length;
  const stocksBreakeven = enriched.filter((h) => h.liveGainLoss === 0).length;

  const profitAmount = enriched
    .filter((h) => h.liveGainLoss > 0)
    .reduce((s, h) => s + h.liveGainLoss, 0);
  const lossAmount = Math.abs(
    enriched.filter((h) => h.liveGainLoss < 0).reduce((s, h) => s + h.liveGainLoss, 0)
  );
  const capitalAtRisk = enriched
    .filter((h) => h.liveGainLoss < 0)
    .reduce((s, h) => s + h.liveValue, 0);

  const returns = enriched.map((h) => h.liveGainLossPct);
  const avgReturnPct =
    returns.length > 0 ? returns.reduce((a, b) => a + b, 0) / returns.length : 0;
  const sortedReturns = [...returns].sort((a, b) => a - b);
  const medianReturnPct =
    sortedReturns.length > 0 ? sortedReturns[Math.floor(sortedReturns.length / 2)] : 0;

  const bestPerformer =
    enriched.length > 0
      ? [...enriched].sort((a, b) => b.liveGainLossPct - a.liveGainLossPct)[0]
      : null;
  const worstPerformer =
    enriched.length > 0
      ? [...enriched].sort((a, b) => a.liveGainLossPct - b.liveGainLossPct)[0]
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
  // - Penalties for single-stock concentration, sector over-concentration, and missing WACC data
  const profitRatio = enriched.length > 0 ? stocksInProfit / enriched.length : 0;
  const hhiScore =
    enriched.length === 0
      ? 0
      : Math.max(0, Math.min(1, (5000 - hhiIndex) / 4000));
  const sectorSpreadScore = Math.min(1, sectors.length / 6);
  const returnScore = Math.max(0, Math.min(1, (totalPLPct + 20) / 50));
  const concentrationPenalty =
    concentratedStocks.length * 6 + (isSectorOverConcentrated ? 10 : 0);

  const healthScore =
    enriched.length === 0
      ? 0
      : Math.round(
          Math.max(
            0,
            Math.min(
              100,
              profitRatio * 35 +
                hhiScore * 25 +
                sectorSpreadScore * 20 +
                returnScore * 20 -
                concentrationPenalty
            )
          )
        );

  const returnBuckets: Record<string, number> = {
    'Below -20%': enriched.filter((h) => h.liveGainLossPct < -20).length,
    '-20% to -10%': enriched.filter(
      (h) => h.liveGainLossPct >= -20 && h.liveGainLossPct < -10
    ).length,
    '-10% to 0%': enriched.filter(
      (h) => h.liveGainLossPct >= -10 && h.liveGainLossPct < 0
    ).length,
    '0% to 10%': enriched.filter(
      (h) => h.liveGainLossPct >= 0 && h.liveGainLossPct < 10
    ).length,
    '10% to 25%': enriched.filter(
      (h) => h.liveGainLossPct >= 10 && h.liveGainLossPct < 25
    ).length,
    'Above 25%': enriched.filter((h) => h.liveGainLossPct >= 25).length,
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
      const targetWeightPct = targetWeights[sector] ?? 0;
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
 * Consolidates multiple family BOID accounts into one merged portfolio with blended weighted WACC
 * and per-account breakdown per symbol.
 */
export function consolidateFamilyAccounts(accounts: AccountData[]): {
  holdings: Holding[];
  bonusShares: Record<string, number>;
  lots: PurchaseLot[];
  accountBreakdownBySymbol: Record<
    string,
    Array<{ userKey: string; label: string; units: number; cost: number; value: number }>
  >;
} {
  const merged = new Map<string, Holding>();
  const bonusShares: Record<string, number> = {};
  const lots: PurchaseLot[] = [];
  const breakdown: Record<
    string,
    Array<{ userKey: string; label: string; units: number; cost: number; value: number }>
  > = {};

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

      const existing = merged.get(sym);
      if (!existing) {
        merged.set(sym, { ...h, symbol: sym });
      } else {
        const totalUnits = existing.units + h.units;
        const totalInv = existing.investment + h.investment;
        const blendedCost = totalUnits > 0 ? totalInv / totalUnits : 0;
        const totalVal = existing.value + h.value;
        merged.set(sym, {
          ...existing,
          units: totalUnits,
          investment: totalInv,
          cost: blendedCost,
          value: totalVal,
          gainLoss: totalVal - totalInv,
          ltp: h.ltp || existing.ltp,
          prevClose: h.prevClose || existing.prevClose,
        });
      }
    }
  }

  return {
    holdings: Array.from(merged.values()),
    bonusShares,
    lots,
    accountBreakdownBySymbol: breakdown,
  };
}
