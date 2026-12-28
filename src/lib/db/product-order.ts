import { hardwarePricePaise } from '../pricing/calculator';
import type { Product } from './types';

/** Small stable string hash, used to scatter products within a category. */
export function hashId(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * hashId with a final avalanche step. hashId alone barely changes for ids that
 * differ only in their last characters ("...-500gb" / "...-1tb"), which kept
 * sibling products next to each other in a shuffle.
 */
function seededHash(salt: string, id: string): number {
  let h = hashId(salt + id);
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * Round-robins products across categories so the "All Categories" view shows a
 * mix on every page, instead of two dozen cabinets in a row.
 *
 * This MUST be deterministic. Pages are cached independently by page number, so
 * an order that varied per call (Math.random(), Date.now()) would make products
 * repeat on one page and vanish from another. Variety comes from the
 * interleave, and from hashing ids to pick the order within each category, not
 * from actual randomness.
 *
 * Pass a `seed` for a different (but still repeatable) shuffle: the quote page
 * gives each visitor one seed, so every visitor sees their own mix while paging
 * through it never repeats or skips a product.
 */
export function interleaveByCategory(products: Product[], seed?: number): Product[] {
  const salt = seed === undefined ? '' : `${seed}:`;
  const buckets = new Map<string, Product[]>();
  for (const product of products) {
    const key = product.categoryId || '';
    const bucket = buckets.get(key);
    if (bucket) bucket.push(product);
    else buckets.set(key, [product]);
  }

  // Sort category keys so the rotation itself is stable, and scatter inside each
  // bucket so the same handful of products are not always the ones on page 1.
  const keys = [...buckets.keys()].sort();
  if (salt) keys.sort((a, b) => seededHash(salt, a) - seededHash(salt, b) || a.localeCompare(b));
  // Without a seed the original order is kept exactly (other callers rely on it).
  const rank = (id: string) => (salt ? seededHash(salt, id) : hashId(id));
  let longest = 0;
  for (const key of keys) {
    const bucket = buckets.get(key)!;
    bucket.sort((a, b) => rank(a.id) - rank(b.id) || a.id.localeCompare(b.id));
    if (bucket.length > longest) longest = bucket.length;
  }

  const out: Product[] = [];
  for (let i = 0; i < longest; i++) {
    for (const key of keys) {
      const bucket = buckets.get(key)!;
      if (i < bucket.length) out.push(bucket[i]);
    }
  }
  return out;
}

/** How customers can order the quote catalog. 'random' is the default ("Sort by"). */
export const QUOTE_SORTS = ['random', 'price_asc', 'price_desc', 'name'] as const;
export type QuoteSort = (typeof QUOTE_SORTS)[number];

export function parseQuoteSort(value: string | null | undefined): QuoteSort {
  return (QUOTE_SORTS as readonly string[]).includes(value ?? '') ? (value as QuoteSort) : 'random';
}

/**
 * Orders products for the quote catalog. Applied to the whole matching list
 * before it is cut into pages, so "Price: Low to High" means across every page.
 * 'random' with a seed shuffles repeatably (categories mixed when browsing all);
 * without a seed it falls back to the stable default order.
 */
export function orderQuoteProducts(
  products: Product[],
  sort: QuoteSort,
  { seed, mixCategories }: { seed?: number; mixCategories: boolean }
): Product[] {
  const byName = (a: Product, b: Product) => (a.name ?? '').localeCompare(b.name ?? '') || a.id.localeCompare(b.id);
  switch (sort) {
    case 'price_asc':
      return [...products].sort((a, b) => hardwarePricePaise(a.pricing) - hardwarePricePaise(b.pricing) || byName(a, b));
    case 'price_desc':
      return [...products].sort((a, b) => hardwarePricePaise(b.pricing) - hardwarePricePaise(a.pricing) || byName(a, b));
    case 'name':
      return [...products].sort(byName);
    default: {
      if (mixCategories) return interleaveByCategory(products, seed);
      if (seed === undefined) return products;
      const salt = `${seed}:`;
      return [...products].sort((a, b) => seededHash(salt, a.id) - seededHash(salt, b.id) || a.id.localeCompare(b.id));
    }
  }
}

