/**
 * How far the suggested-PC slider reaches, worked out from the live catalogue.
 *
 * This happens only when an admin adds a new product that can be part of a PC
 * (`refreshBudgetRangesForNewProduct`), by the shop's choice: edits, deletions and
 * every other admin change leave the range alone. The result is stored in the
 * database, and the quote page only reads it.
 */
import { after } from 'next/server';
import { revalidateTag, unstable_cache } from 'next/cache';
import { getCatalogSnapshot } from '../db/catalog';
import { getDoc, putDoc } from '../db/store';
import type { BuildConfig, Product } from '../db/types';
import { getBuildConfig, getBuildProfiles } from './config';
import { generateBuilds, type CatalogSnapshot } from './generator';
import {
  BASE_BUDGET_RANGE,
  BUDGET_LIMIT_RUPEES,
  BUDGET_STEP_RUPEES,
  DEFAULT_BUDGET_RANGES,
  type BudgetRange,
  type BudgetRanges,
} from './price-points';

const DOC_ID = 'buildBudgetRanges';
export const BUDGET_RANGES_CACHE_TAG = 'build-budget-ranges';

/** The only categories a suggested PC is made of. */
const PC_PART_CATEGORIES = new Set([
  'processor',
  'motherboard',
  'ram-desktop',
  'graphics-card',
  'ssd-nvme',
  'ssd-sata',
  'power-supply',
  'cabinet',
  'cpu-cooler',
]);

/**
 * Grows the standard range one step at a time for as long as a complete,
 * compatible PC exists at the next step. It stops at the first step that cannot
 * be filled, so the slider never has a gap.
 */
export function findBudgetRange(
  platform: 'intel' | 'ryzen',
  catalog: CatalogSnapshot,
  config: BuildConfig
): BudgetRange {
  const canBuild = (rupees: number) =>
    generateBuilds({ platform, budgetPaise: rupees * 100 }, catalog, config, { firstOnly: true }).builds.length > 0;

  let { min, max }: BudgetRange = BASE_BUDGET_RANGE;
  while (min - BUDGET_STEP_RUPEES > 0 && canBuild(min - BUDGET_STEP_RUPEES)) min -= BUDGET_STEP_RUPEES;
  while (max + BUDGET_STEP_RUPEES <= BUDGET_LIMIT_RUPEES && canBuild(max + BUDGET_STEP_RUPEES)) max += BUDGET_STEP_RUPEES;
  return { min, max };
}

function isRange(value: unknown): value is BudgetRange {
  const range = value as BudgetRange | undefined;
  return Boolean(range) &&
    [range!.min, range!.max].every((n) => Number.isInteger(n) && n > 0 && n % BUDGET_STEP_RUPEES === 0) &&
    range!.min <= BASE_BUDGET_RANGE.min &&
    range!.max >= BASE_BUDGET_RANGE.max &&
    range!.max <= BUDGET_LIMIT_RUPEES;
}

async function loadStoredRanges(): Promise<BudgetRanges | null> {
  const stored = await getDoc<BudgetRanges>('settings', DOC_ID);
  return stored && isRange(stored.intel) && isRange(stored.ryzen)
    ? { intel: stored.intel, ryzen: stored.ryzen }
    : null;
}

const getCachedRanges = unstable_cache(loadStoredRanges, [BUDGET_RANGES_CACHE_TAG], { tags: [BUDGET_RANGES_CACHE_TAG], revalidate: 3600 });

/** The saved ranges, for the quote page. Never works them out. */
export async function getBudgetRanges(): Promise<BudgetRanges> {
  try {
    return (await getCachedRanges()) ?? DEFAULT_BUDGET_RANGES;
  } catch (error) {
    console.warn('[budget-ranges] Using the standard range:', error);
    return DEFAULT_BUDGET_RANGES;
  }
}

async function refreshBudgetRanges(): Promise<void> {
  const [snapshot, config, profiles, saved] = await Promise.all([
    getCatalogSnapshot(),
    getBuildConfig(),
    getBuildProfiles(),
    loadStoredRanges(),
  ]);
  const catalog = { ...snapshot, profiles };
  const ranges: BudgetRanges = {
    intel: findBudgetRange('intel', catalog, config),
    ryzen: findBudgetRange('ryzen', catalog, config),
  };
  const same = saved && (['intel', 'ryzen'] as const).every((platform) =>
    saved[platform].min === ranges[platform].min && saved[platform].max === ranges[platform].max);
  if (!same) {
    await putDoc('settings', DOC_ID, {
      ...ranges,
      updatedAt: { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 },
    });
  }
  // Even when nothing changed: this copy of the site may remember an older range.
  revalidateTag(BUDGET_RANGES_CACHE_TAG);
}

/**
 * Call after a new product is stored and its caches are cleared. Runs once the
 * response has been sent, so saving stays quick; if it fails, the saved ranges
 * stay in use. Products that cannot be in a suggested PC are ignored.
 */
export function refreshBudgetRangesForNewProduct(
  product: Pick<Product, 'categoryId' | 'isActive' | 'isPublished'>
): void {
  if (!product.isPublished || !product.isActive || !PC_PART_CATEGORIES.has(product.categoryId)) return;
  after(async () => {
    try {
      await refreshBudgetRanges();
    } catch (error) {
      console.error('[budget-ranges] Refresh failed:', error);
    }
  });
}
