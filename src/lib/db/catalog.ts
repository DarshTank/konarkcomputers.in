import { listDocs } from './store';
import { isSupabaseConfigured } from '../supabase/admin';
import { interleaveByCategory } from './product-order';
import { unstable_cache } from 'next/cache';
import { unstable_rethrow } from 'next/navigation';
import {
  getQuoteSettings,
  getCompanySettings,
  getTaxSettings,
} from './settings';
import { getCachedProducts, PRODUCT_CACHE_TAGS } from './product-cache';
import type {
  Category,
  Brand,
  AttributeDefinition,
  Product,
  CompatibilityRule,
  ServiceItem,
  TaxSettings,
  CompanySettings,
  QuoteSettings,
} from './types';

export interface CatalogData {
  categories: Category[];
  brands: Brand[];
  attributes: AttributeDefinition[];
  products: Product[];
  rules: CompatibilityRule[];
  services: ServiceItem[];
  taxSettings: TaxSettings;
  companySettings: CompanySettings;
  quoteSettings: QuoteSettings;
}

export interface CatalogSnapshot extends CatalogData {
  catalogVersion: string;
}

/** Non-product collections change only through admin routes that revalidate `catalog`. */
/**
 * Attributes as the quote builder sees them. Firestore's orderBy('displayOrder')
 * left out attributes without a displayOrder, so they never took part in
 * compatibility matching; keep that behaviour so matching is unchanged.
 */
const ATTRIBUTES_IN_DISPLAY_ORDER = { orderBy: 'display_order', notNull: ['display_order'] };

const CATALOG_COLLECTIONS_REVALIDATE_SECONDS = 60 * 60 * 24;

function timestampValue(value: unknown): number {
  if (!value || typeof value !== 'object') return 0;
  const timestamp = value as { seconds?: number; _seconds?: number };
  return timestamp.seconds ?? timestamp._seconds ?? 0;
}

interface CatalogCollections {
  categories: Category[];
  brands: Brand[];
  attributes: AttributeDefinition[];
  rules: CompatibilityRule[];
  services: ServiceItem[];
}

/** Small, rarely-changing collections. Throws on failure (errors are never cached). */
const getCachedCatalogCollections = unstable_cache(
  async (): Promise<CatalogCollections> => {
    const active = { eq: { is_active: true } };
    const [categories, brands, attributes, rules, services] = await Promise.all([
      listDocs<Category>('categories', active),
      listDocs<Brand>('brands', active),
      listDocs<AttributeDefinition>('attribute_definitions', ATTRIBUTES_IN_DISPLAY_ORDER),
      listDocs<CompatibilityRule>('compatibility_rules', active),
      listDocs<ServiceItem>('services', active),
    ]);
    return { categories, brands, attributes, rules, services };
  },
  ['catalog-collections'],
  { tags: ['catalog'], revalidate: CATALOG_COLLECTIONS_REVALIDATE_SECONDS }
);

async function loadCatalogSnapshot(): Promise<CatalogSnapshot> {
  const [collections, allProducts, taxSettings, companySettings, quoteSettings] = await Promise.all([
    getCachedCatalogCollections(),
    getCachedProducts(),
    getTaxSettings(),
    getCompanySettings(),
    getQuoteSettings(),
  ]);

  const published = allProducts.filter((product) => product.isPublished === true);
  const products = published.filter(
    (product) => product.isActive && product.pricing.priceSet !== false && product.pricing.pricePaise > 0
  );
  const versions = published.map((product) => timestampValue(product.updatedAt));

  return {
    ...collections,
    products,
    taxSettings,
    companySettings,
    quoteSettings,
    catalogVersion: String(Math.max(0, ...versions)),
  };
}

export async function getCatalogSnapshot(): Promise<CatalogSnapshot> {
  return loadCatalogSnapshot();
}

/**
 * Get active catalog data.
 * Reads catalog data from the cached catalog.
 * Settings (tax, company, quote) are always loaded via the multi-tier settings store.
 */
export async function getActiveCatalog(): Promise<CatalogData> {
  // Always load settings using the unified multi-tier settings loader
  const [taxSettings, companySettings, quoteSettings] = await Promise.all([
    getTaxSettings(),
    getCompanySettings(),
    getQuoteSettings(),
  ]);

  const empty: CatalogData = {
    categories: [],
    brands: [],
    attributes: [],
    products: [],
    rules: [],
    services: [],
    taxSettings,
    companySettings,
    quoteSettings,
  };

  if (!isSupabaseConfigured()) return empty;

  const [collections, allProducts] = await Promise.all([
    getCachedCatalogCollections().catch((error) => {
      unstable_rethrow(error);
      console.warn('Error fetching catalog collections:', error);
      return null;
    }),
    getCachedProducts().catch((error) => {
      unstable_rethrow(error);
      console.warn('Error fetching products:', error);
      return null;
    }),
  ]);

  return {
    ...empty,
    ...(collections && {
      ...collections,
      categories: [...collections.categories].sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0)),
    }),
    products: allProducts
      ? allProducts.filter((product) => product.isActive === true && product.isPublished === true)
      : [],
  };
}

export async function getQuoteCatalogMetadata(): Promise<QuoteCatalogMetadata> {
  return getCachedQuoteCatalogMetadata();
}

export interface QuoteCatalogMetadata {
  categories: Category[];
  attributes: AttributeDefinition[];
  rules: CompatibilityRule[];
  taxSettings: TaxSettings;
  services: ServiceItem[];
}

async function loadQuoteCatalogMetadata(): Promise<QuoteCatalogMetadata> {
  const taxSettings = await getTaxSettings();
  const empty = { categories: [], attributes: [], rules: [], taxSettings, services: [] };
  if (!isSupabaseConfigured()) return empty;

  try {
    const active = { eq: { is_active: true } };
    const [categories, attributes, rules, services] = await Promise.all([
      // In the admin's sort order (Categories → Sort order), not by id, which
      // listed the quote sidebar alphabetically.
      listDocs<Category>('categories', { ...active, orderBy: 'sort_order' }),
      listDocs<AttributeDefinition>('attribute_definitions', ATTRIBUTES_IN_DISPLAY_ORDER),
      listDocs<CompatibilityRule>('compatibility_rules', active),
      listDocs<ServiceItem>('services', active),
    ]);
    return { categories, attributes, rules, services, taxSettings };
  } catch (error) {
    unstable_rethrow(error);
    console.warn('Error loading quote catalog metadata:', error);
    return empty;
  }
}

const getCachedQuoteCatalogMetadata = unstable_cache(
  loadQuoteCatalogMetadata,
  ['quote-catalog-metadata'],
  { tags: ['catalog'], revalidate: 3600 }
);

export interface CompatConfig {
  categories: Category[];
  attributes: AttributeDefinition[];
  rules: CompatibilityRule[];
}

/**
 * Compatibility configuration used to verify submitted quotes server-side.
 * Same queries as before (all attribute definitions, active categories and
 * rules), cached under the `catalog` tag that every admin edit of these
 * collections revalidates. Throws on failure; errors are never cached.
 */
export const getCachedCompatConfig = unstable_cache(
  async (): Promise<CompatConfig> => {
    const [categories, attributes, rules] = await Promise.all([
      listDocs<Category>('categories', { eq: { is_active: true } }),
      listDocs<AttributeDefinition>('attribute_definitions'),
      listDocs<CompatibilityRule>('compatibility_rules', { eq: { is_active: true } }),
    ]);
    return { categories, attributes, rules };
  },
  ['quote-compat-config'],
  { tags: ['catalog'], revalidate: CATALOG_COLLECTIONS_REVALIDATE_SECONDS }
);

export interface QuoteProductPage {
  products: Product[];
  total: number;
}

/**
 * Builds one page of the public quote catalog from the cached product shards.
 * No database reads happen here when the shards are warm.
 */
async function loadQuoteProductPage(
  page: number,
  pageSize: number,
  category: string,
  stock: string
): Promise<QuoteProductPage> {
  const source = await getCachedProducts(category !== 'all' ? category : undefined);
  const matching = source.filter(
    (product) =>
      product.isActive === true &&
      product.isPublished === true &&
      (stock === 'all' || product.stock?.status === stock)
  );

  // Browsing everything: mix the categories together. Within one category the
  // catalog's own order is the useful one, so leave it alone.
  const ordered = category === 'all' ? interleaveByCategory(matching) : matching;

  const products: Product[] = ordered
    .slice((page - 1) * pageSize, page * pageSize)
    .map((product) => ({
      ...product,
      warrantyMonths: product.warrantyMonths > 0 ? product.warrantyMonths : 12,
    }));

  return { products, total: matching.length };
}

/**
 * Current copies of specific products, so a cart restored from the session can
 * be repriced. Same cached source and filters as the catalog pages, so the cart
 * shows exactly what the catalog and the quotation will charge.
 */
export async function getQuoteProductsByIds(ids: string[]): Promise<Product[]> {
  const wanted = new Set(ids);
  const source = await getCachedProducts();
  return source
    .filter((product) => wanted.has(product.id) && product.isActive === true && product.isPublished === true)
    .map((product) => ({
      ...product,
      warrantyMonths: product.warrantyMonths > 0 ? product.warrantyMonths : 12,
    }));
}

export function getQuoteProductPage(
  page: number,
  pageSize: number,
  category: string,
  stock: string
): Promise<QuoteProductPage> {
  return unstable_cache(
    () => loadQuoteProductPage(page, pageSize, category, stock),
    ['quote-products', String(page), String(pageSize), category, stock],
    {
      tags: [
        'catalog',
        PRODUCT_CACHE_TAGS.all,
        category === 'all' ? PRODUCT_CACHE_TAGS.allCategories : PRODUCT_CACHE_TAGS.category(category),
      ],
      revalidate: 3600,
    }
  )();
}
