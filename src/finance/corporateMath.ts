import type { CorporateAction } from '../shared/types';
import { getParValue } from '../shared/constants';
import { getKathmanduDateParts } from '../shared/marketHours';

export const DIVIDEND_TAX_RATE = 0.05; // 5% dividend withholding tax in Nepal

export interface CorporateProjection {
  action: CorporateAction;
  heldUnits: number;
  expectedBonusUnits: number;
  expectedGrossCash: number;
  expectedNetCash: number;
  expectedRightUnits: number;
  expectedRightCost: number;
  daysToBookClosure: number | null;
  bookClosurePassed: boolean;
  postAdjustmentPrice: number | null;
}

/**
 * Parses ratio strings such as "1:0.5", "1:1", "2:1", "50%", "0.45" into a decimal right-share ratio per held unit.
 */
export function parseRightRatio(ratioStr?: string): number {
  if (!ratioStr) return 0;
  const cleaned = ratioStr.trim();
  if (cleaned.includes(':')) {
    const [baseRaw, rightRaw] = cleaned.split(':').map((s) => parseFloat(s.replace(/[^\d.]/g, '')));
    if (Number.isFinite(baseRaw) && Number.isFinite(rightRaw) && baseRaw > 0) {
      return rightRaw / baseRaw;
    }
  }
  if (cleaned.includes('%')) {
    const pct = parseFloat(cleaned.replace(/[^\d.]/g, ''));
    return Number.isFinite(pct) ? pct / 100 : 0;
  }
  const num = parseFloat(cleaned.replace(/[^\d.]/g, ''));
  if (!Number.isFinite(num)) return 0;
  return num > 10 ? num / 100 : num;
}

export function computeDaysToDate(dateStr?: string, now = new Date()): number | null {
  if (!dateStr) return null;
  const match = dateStr.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const targetUtc = Date.UTC(
    parseInt(match[1], 10),
    parseInt(match[2], 10) - 1,
    parseInt(match[3], 10)
  );
  const kt = getKathmanduDateParts(now);
  const todayUtc = Date.UTC(kt.year, kt.month - 1, kt.day);
  return Math.round((targetUtc - todayUtc) / 86_400_000);
}

/**
 * Computes exact user-specific corporate action payouts, book-closure countdown, and post-adjustment theoretical price.
 */
export function projectCorporateAction(
  action: CorporateAction,
  heldUnits: number,
  currentLtp: number,
  now = new Date()
): CorporateProjection {
  const safeUnits = Math.max(0, heldUnits);
  const bonusPct = action.bonusPct ?? 0;
  const cashPct = action.cashPct ?? 0;
  const parValue = getParValue(action.symbol);

  const expectedBonusUnits =
    action.type === 'Dividend' && bonusPct > 0 ? Math.floor((safeUnits * bonusPct) / 100) : 0;
  const expectedGrossCash =
    action.type === 'Dividend' && cashPct > 0
      ? (safeUnits * parValue * cashPct) / 100
      : 0;
  // Tax is due on the bonus at par as well, and it is taken out of the cash part. Companies often
  // declare a small cash % that covers only this tax, leaving nothing to be paid out.
  const bonusAtPar =
    action.type === 'Dividend' ? (safeUnits * parValue * Math.max(0, bonusPct)) / 100 : 0;
  const expectedNetCash = Math.max(
    0,
    expectedGrossCash - (expectedGrossCash + bonusAtPar) * DIVIDEND_TAX_RATE
  );

  const rightRatio = action.type === 'Right Share' ? parseRightRatio(action.ratio) : 0;
  const expectedRightUnits = rightRatio > 0 ? Math.floor(safeUnits * rightRatio) : 0;
  const rightPrice = action.issuePrice ?? parValue;
  const expectedRightCost = expectedRightUnits * rightPrice;

  const daysToBookClosure = computeDaysToDate(action.bookClosure, now);
  const bookClosurePassed = daysToBookClosure !== null && daysToBookClosure < 0;

  let postAdjustmentPrice: number | null = null;
  if (currentLtp > 0) {
    if (action.type === 'Dividend' && bonusPct > 0) {
      postAdjustmentPrice = Math.round((currentLtp / (1 + bonusPct / 100)) * 100) / 100;
    } else if (action.type === 'Right Share' && rightRatio > 0) {
      postAdjustmentPrice =
        Math.round(((currentLtp + rightRatio * rightPrice) / (1 + rightRatio)) * 100) / 100;
    }
  }

  return {
    action,
    heldUnits: safeUnits,
    expectedBonusUnits,
    expectedGrossCash,
    expectedNetCash,
    expectedRightUnits,
    expectedRightCost,
    daysToBookClosure,
    bookClosurePassed,
    postAdjustmentPrice,
  };
}
