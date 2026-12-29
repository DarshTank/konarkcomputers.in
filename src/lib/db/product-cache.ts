/**
 * Read-efficient product access.
 *
 * Loading every product (~1,300 rows, a few MB) on every request would burn
 * through the database's free monthly egress. Instead, products are cached per
 * category in the Next.js data cache:
 *
 *   - Each category's products form one cache entry ("shard"), tagged
 *     `products:<categoryId>`. Editing a product only re-reads its category.
 *   - Shards stay well under the 2 MB per-entry data cache limit.
 *   - Admin edits invalidate shards through `invalidateProductCaches()`.
 *
 * Shards are deliberately NOT tagged `catalog`. That tag is revalidated by
 * every category, brand, attribute, rule, service and settings save, and
 * tagging shards with it made each such save re-read the entire products
 * collection on each one. Only product writes clear product shards now.
 *
 * Products written outside the app (scripts in /scripts) are picked up when the
 * 24 h revalidation window expires, or immediately via POST /api/admin/cache.
 */
import { unstable_cache, revalidateTag } from 'next/cache';
import { countDocs, listDocs, listSavedTimes } from './store';
import type { Product } from './types';

/** Shards are invalidated explicitly on writes; this is only a safety net. */
const SHARD_REVALIDATE_SECONDS = 60 * 60 * 24;
/** Warn well before the 2 MB Next.js data cache entry limit is reached. */
const SHARD_SIZE_WARN_BYTES = 1.5 * 1024 * 1024;

export const PRODUCT_CACHE_TAGS = {
  /** Every product shard and derived cache. */
  all: 'products',
  /** Derived caches that span every category (e.g. "all" listing pages). */
  allCategories: 'products:all-categories',
  /** Category id list and total product count (changes on create/delete). */
  membership: 'products:membership',
  category: (categoryId: string) => `products:cat:${categoryId}`,
} as const;

const ORPHAN_SHARD_ID = '__orphans__';

function compareIds(a: { id: string }, b: { id: string }): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

async function loadCategoryShard(categoryId: string): Promise<Product[]> {
  const products = (await listDocs<Product>('products', { eq: { category_id: categoryId } })).sort(compareIds);

  const size = JSON.stringify(products).length;
  if (size > SHARD_SIZE_WARN_BYTES) {
    console.warn(
      `[product-cache] Category "${categoryId}" shard is ${Math.round(size / 1024)} KB; ` +
        'entries over 2 MB are not cached by Next.js and would be re-read on every request.'
    );
  }
  return products;
}

function getCategoryShard(categoryId: string): Promise<Product[]> {
  return unstable_cache(
    () => loadCategoryShard(categoryId),
    ['product-shard', categoryId],
    {
      tags: [PRODUCT_CACHE_TAGS.all, PRODUCT_CACHE_TAGS.category(categoryId)],
      revalidate: SHARD_REVALIDATE_SECONDS,
    }
  )();
}

interface ProductMembership {
  categoryIds: string[];
  totalProducts: number;
}

/** Category ids plus the total product count. */
const getProductMembership = unstable_cache(
  async (): Promise<ProductMembership> => {
    const [categories, totalProducts] = await Promise.all([
      listDocs<{ id: string }>('categories'),
      countDocs('products'),
    ]);
    return { categoryIds: categories.map((category) => category.id).sort(), totalProducts };
  },
  ['product-membership'],
  {
    tags: ['catalog', PRODUCT_CACHE_TAGS.all, PRODUCT_CACHE_TAGS.membership],
    revalidate: SHARD_REVALIDATE_SECONDS,
  }
);

/**
 * Products whose categoryId does not match any category document. Only loaded
 * (one full read, then cached) when the shard total disagrees with the count.
 */
function getOrphanShard(knownCategoryIds: string[]): Promise<Product[]> {
  return unstable_cache(
    async () => {
      const known = new Set(knownCategoryIds);
      const orphans = (await listDocs<Product>('products'))
        .filter((product) => !product.categoryId || !known.has(product.categoryId))
        .sort(compareIds);
      if (orphans.length) {
        console.warn(
          `[product-cache] ${orphans.length} product(s) have a categoryId with no matching category document: ` +
            orphans.slice(0, 10).map((p) => p.id).join(', ')
        );
      }
      return orphans;
    },
    ['product-shard', ORPHAN_SHARD_ID, knownCategoryIds.join(',')],
    {
      // No `catalog` tag: this is a full collection read, the most expensive
      // query in the app, and must not rerun on every catalog save.
      tags: [
        PRODUCT_CACHE_TAGS.all,
        PRODUCT_CACHE_TAGS.membership,
        PRODUCT_CACHE_TAGS.allCategories,
      ],
      revalidate: SHARD_REVALIDATE_SECONDS,
    }
  )();
}

/**
 * All products (active or not, published or not), sorted by document id.
 * Pass a categoryId to load only that category's shard.
 */
export async function getCachedProducts(categoryId?: string): Promise<Product[]> {
  if (categoryId) return getCategoryShard(categoryId);

  const { categoryIds, totalProducts } = await getProductMembership();
  const shards = await Promise.all(categoryIds.map((id) => getCategoryShard(id)));
  let products = shards.flat();

  if (products.length < totalProducts) {
    products = products.concat(await getOrphanShard(categoryIds));
  }
  return products.sort(compareIds);
}

/**
 * All products as they are in the database now. The cache of this server does
 * not hear about edits made elsewhere (the live site while working on a
 * computer, a script), so it is compared with the saved times first and read
 * again only when something differs. For route handlers, not for rendering.
 */
export async function getCurrentProducts(): Promise<Product[]> {
  const [cached, saved] = await Promise.all([getCachedProducts(), listSavedTimes('products')]);
  const current = cached.length === saved.size &&
    cached.every((product) => saved.get(product.id) === ((product.updatedAt as { seconds?: number } | undefined)?.seconds ?? null));
  if (current) return cached;
  const products = (await listDocs<Product>('products')).sort(compareIds);
  invalidateProductCaches(null, { membershipChanged: true });
  return products;
}

/** Lookup of product id -> categoryId from the cache (no database reads when warm). */
export async function getCachedProductCategoryMap(): Promise<Map<string, string | undefined>> {
  const products = await getCachedProducts();
  return new Map(products.map((product) => [product.id, product.categoryId]));
}

/**
 * Invalidate caches after products change.
 *
 * @param categoryIds categories whose products changed (old and new category on a move).
 *                    Pass `null` when unknown to clear every product cache.
 * @param membershipChanged true when products were created or deleted.
 */
export function invalidateProductCaches(
  categoryIds: (string | undefined)[] | null,
  { membershipChanged = false }: { membershipChanged?: boolean } = {}
): void {
  try {
    if (categoryIds === null) {
      revalidateTag(PRODUCT_CACHE_TAGS.all);
      return;
    }
    const unique = [...new Set(categoryIds.filter((id): id is string => Boolean(id)))];
    if (unique.length === 0) {
      revalidateTag(PRODUCT_CACHE_TAGS.all);
      return;
    }
    for (const id of unique) revalidateTag(PRODUCT_CACHE_TAGS.category(id));
    revalidateTag(PRODUCT_CACHE_TAGS.allCategories);
    if (membershipChanged) revalidateTag(PRODUCT_CACHE_TAGS.membership);
  } catch (error) {
    console.warn('[product-cache] Failed to invalidate product caches:', error);
  }
}
