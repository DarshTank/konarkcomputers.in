/**
 * The budgets offered on the suggested-PC slider. Plain values only, so the
 * browser can import them; working the range out is in budget-ranges.ts.
 */
export const BUDGET_STEP_RUPEES = 10_000;
/** Always offered, whatever the catalogue holds. */
export const BASE_BUDGET_RANGE = { min: 40_000, max: 150_000 } as const;
/** The slider never goes above this, whatever the catalogue could fill. */
export const BUDGET_LIMIT_RUPEES = 200_000;

/** Both ends in rupees, always whole steps. */
export interface BudgetRange {
  min: number;
  max: number;
}

export type BudgetRanges = Record<'intel' | 'ryzen', BudgetRange>;

export const DEFAULT_BUDGET_RANGES: BudgetRanges = { intel: BASE_BUDGET_RANGE, ryzen: BASE_BUDGET_RANGE };
