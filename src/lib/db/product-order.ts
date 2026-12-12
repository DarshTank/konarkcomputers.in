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
 * Round-robins products across categories so the "All Categories" view shows a
 * mix on every page, instead of two dozen cabinets in a row.
 *
 * This MUST be deterministic. Pages are cached independently by page number, so
 * an order that varied per call (Math.random(), Date.now()) would make products
 * repeat on one page and vanish from another. Variety comes from the
 * interleave, and from hashing ids to pick the order within each category, not
 * from actual randomness.
 */
export function interleaveByCategory(products: Product[]): Product[] {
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
  let longest = 0;
  for (const key of keys) {
    const bucket = buckets.get(key)!;
    bucket.sort((a, b) => hashId(a.id) - hashId(b.id) || a.id.localeCompare(b.id));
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

