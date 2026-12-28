import { listDocs } from './store';
import { isSupabaseConfigured } from '../supabase/admin';
import { orderQuoteProducts, type QuoteSort } from './product-order';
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

/**
 * A product as customers may receive it. Browsers can read everything a page
 * is sent, so the shop's cost price, profit and staff details are left out.
 */
function customerProduct(product: Product): Product {
  const { priceSource: _priceSource, ...rest } = product;
  const { costPaise: _costPaise, profitBps: _profitBps, roundUp: _roundUp, ...pricing } = product.pricing;
  return { ...rest, pricing, createdBy: '' };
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

/**
 * Ids of brands the admin has hidden (Brands → Hide) and of categories set
 * inactive (Categories → Active off). Customers never see or quote products of
 * either. Cached under `catalog`, which every brand and category save
 * revalidates. Throws on failure (errors are never cached).
 */
const getCachedHiddenCatalogIds = unstable_cache(
  async (): Promise<{ brands: string[]; categories: string[] }> => {
    const [brands, categories] = await Promise.all([
      listDocs<Brand>('brands'),
      listDocs<Category>('categories'),
    ]);
    return {
      brands: brands.filter((brand) => brand.isActive === false).map((brand) => brand.id),
      categories: categories.filter((category) => category.isActive === false).map((category) => category.id),
    };
  },
  ['hidden-catalog-ids'],
  { tags: ['catalog'], revalidate: CATALOG_COLLECTIONS_REVALIDATE_SECONDS }
);

/**
 * Test for "customers may see this product as far as its brand and category
 * go": the brand is not hidden and the category is active. (Each product's own
 * isActive / isPublished flags are checked separately.) If the lists cannot be
 * read, nothing is hidden: the catalog stays up rather than going empty.
 */
export async function getBrandVisibilityFilter(): Promise<
  (product: Pick<Product, 'brandId' | 'categoryId'>) => boolean
> {
  const hidden = await getCachedHiddenCatalogIds().catch((error) => {
    unstable_rethrow(error);
    console.warn('Could not load hidden brands/categories; showing everything:', error);
    return { brands: [] as string[], categories: [] as string[] };
  });
  if (hidden.brands.length === 0 && hidden.categories.length === 0) return () => true;
  const hiddenBrands = new Set(hidden.brands);
  const hiddenCategories = new Set(hidden.categories);
  return (product) => !hiddenBrands.has(product.brandId) && !hiddenCategories.has(product.categoryId);
}

async function loadCatalogSnapshot(): Promise<CatalogSnapshot> {
  const [collections, allProducts, taxSettings, companySettings, quoteSettings, brandVisible] = await Promise.all([
    getCachedCatalogCollections(),
    getCachedProducts(),
    getTaxSettings(),
    getCompanySettings(),
    getQuoteSettings(),
    getBrandVisibilityFilter(),
  ]);

  const published = allProducts.filter((product) => product.isPublished === true && brandVisible(product));
  const products = published.filter(
    (product) => product.isActive && product.pricing.priceSet !== false && product.pricing.pricePaise > 0
  ).map(customerProduct);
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

/** Products customers can see per category id, and the spec values they use. */
async function summarizeCustomerVisibleProducts(): Promise<{
  counts: Map<string, number>;
  /** Keys are `category|spec|value`. */
  usedValues: Set<string>;
}> {
  const [products, visible] = await Promise.all([getCachedProducts(), getBrandVisibilityFilter()]);
  const counts = new Map<string, number>();
  const usedValues = new Set<string>();
  for (const product of products) {
    if (product.isActive === true && product.isPublished === true && visible(product)) {
      counts.set(product.categoryId, (counts.get(product.categoryId) ?? 0) + 1);
      for (const [key, value] of Object.entries(product.specs ?? {})) {
        for (const single of Array.isArray(value) ? value : [value]) {
          usedValues.add(`${product.categoryId}|${key}|${single}`);
        }
      }
    }
  }
  return { counts, usedValues };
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

    // The sidebar lists only categories with something to show. The stored
    // productCount counts every product, including unpublished, switched-off and
    // hidden-brand ones, so a category could appear and then show nothing. Count
    // what customers can actually see instead (from the cached shards).
    const visible = await summarizeCustomerVisibleProducts().catch((error) => {
      unstable_rethrow(error);
      console.warn('Could not count visible products; using stored counts:', error);
      return null;
    });
    const withCounts = visible
      ? categories.map((category) => ({ ...category, productCount: visible.counts.get(category.id) ?? 0 }))
      : categories;
    // The admin lists hold every socket and generation ever sold; customers
    // are offered only the choices that find a product.
    const withUsedOptions = visible
      ? attributes.map((attribute) => ({
          ...attribute,
          options: (attribute.options ?? []).filter((option) =>
            visible.usedValues.has(`${attribute.categoryId}|${attribute.key}|${option}`)
          ),
        }))
      : attributes;

    return { categories: withCounts, attributes: withUsedOptions, rules, services, taxSettings };
  } catch (error) {
    unstable_rethrow(error);
    console.warn('Error loading quote catalog metadata:', error);
    return empty;
  }
}

const getCachedQuoteCatalogMetadata = unstable_cache(
  loadQuoteCatalogMetadata,
  ['quote-catalog-metadata'],
  {
    // Product writes refresh it too (every product invalidation clears
    // `products:all-categories`, or `products` when unsure), so the sidebar's
    // category list follows products being added, published or removed.
    tags: ['catalog', PRODUCT_CACHE_TAGS.all, PRODUCT_CACHE_TAGS.allCategories],
    revalidate: 3600,
  }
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
  stock: string,
  sort: QuoteSort = 'random',
  seed?: number,
  brand = 'all'
): Promise<QuoteProductPage> {
  const [source, brandVisible] = await Promise.all([
    getCachedProducts(category !== 'all' ? category : undefined),
    getBrandVisibilityFilter(),
  ]);
  const matching = source.filter(
    (product) =>
      product.isActive === true &&
      product.isPublished === true &&
      brandVisible(product) &&
      (brand === 'all' || product.brandId === brand) &&
      (stock === 'all' || product.stock?.status === stock)
  );

  // Sorted over the whole list, then paged. Browsing everything in the default
  // order mixes the categories together.
  const ordered = orderQuoteProducts(matching, sort, { seed, mixCategories: category === 'all' });

  const products: Product[] = ordered
    .slice((page - 1) * pageSize, page * pageSize)
    .map((product) => ({
      ...customerProduct(product),
      warrantyMonths: product.warrantyMonths > 0 ? product.warrantyMonths : 12,
    }));

  return { products, total: matching.length };
}

export interface QuoteBrandOption {
  id: string;
  name: string;
  /** Products of this brand customers can see in the category. */
  count: number;
}

/** "ant-esports" -> "Ant Esports", for brands with no brand document. */
function brandLabelFromId(id: string): string {
  return id.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

async function loadQuoteCategoryBrands(category: string): Promise<QuoteBrandOption[]> {
  const [source, brandVisible, collections] = await Promise.all([
    getCachedProducts(category),
    getBrandVisibilityFilter(),
    getCachedCatalogCollections().catch((error) => {
      unstable_rethrow(error);
      return null;
    }),
  ]);
  const brandNames = new Map((collections?.brands ?? []).map((b) => [b.id, b.name]));

  const byId = new Map<string, QuoteBrandOption>();
  for (const product of source) {
    if (product.isActive !== true || product.isPublished !== true || !product.brandId || !brandVisible(product)) continue;
    const entry = byId.get(product.brandId);
    if (entry) entry.count++;
    else {
      byId.set(product.brandId, {
        id: product.brandId,
        name: brandNames.get(product.brandId) || product.brandName || brandLabelFromId(product.brandId),
        count: 1,
      });
    }
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The brands with products customers can see in one category, for the quote
 * page's brand dropdown. Cached with the category's products and the brand list.
 */
export function getQuoteCategoryBrands(category: string): Promise<QuoteBrandOption[]> {
  return unstable_cache(() => loadQuoteCategoryBrands(category), ['quote-category-brands', category], {
    tags: ['catalog', PRODUCT_CACHE_TAGS.all, PRODUCT_CACHE_TAGS.category(category)],
    revalidate: 3600,
  })();
}

/**
 * Current copies of specific products, so a cart restored from the session can
 * be repriced. Same cached source and filters as the catalog pages, so the cart
 * shows exactly what the catalog and the quotation will charge.
 */
export async function getQuoteProductsByIds(ids: string[]): Promise<Product[]> {
  const wanted = new Set(ids);
  const [source, brandVisible] = await Promise.all([getCachedProducts(), getBrandVisibilityFilter()]);
  return source
    .filter(
      (product) =>
        wanted.has(product.id) && product.isActive === true && product.isPublished === true && brandVisible(product)
    )
    .map((product) => ({
      ...customerProduct(product),
      warrantyMonths: product.warrantyMonths > 0 ? product.warrantyMonths : 12,
    }));
}

// ---------------------------------------------------------------------------
// Customer search
// ---------------------------------------------------------------------------

/** Words customers use interchangeably. Each group matches any of its members. */
const SEARCH_SYNONYM_GROUPS: string[][] = [
  ['ram', 'memory', 'dimm', 'sodimm'],
  ['gpu', 'graphics', 'graphic', 'vga', 'video'],
  ['cpu', 'processor', 'proccessor', 'processer'],
  ['psu', 'smps', 'power'],
  ['cabinet', 'case', 'chassis'],
  ['motherboard', 'mobo', 'mainboard', 'board'],
  ['hdd', 'harddisk', 'harddrive'],
  ['nvme', 'm2'],
  ['monitor', 'display', 'screen'],
  ['cooler', 'cooling'],
  ['fan', 'fans'],
  ['charger', 'adapter', 'adaptor'],
  ['keyboard', 'kb'],
  ['mouse', 'mice'],
  ['wifi', 'wireless', 'wlan'],
];

const SYNONYMS = new Map<string, string[]>();
for (const group of SEARCH_SYNONYM_GROUPS) {
  for (const word of group) SYNONYMS.set(word, group);
}

/** Lowercase, with punctuation turned into spaces ("M.2-2280" -> "m 2 2280"). */
function normalizeSearchText(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/**
 * The typed words. Punctuation inside a word is dropped rather than splitting
 * it, so "M.2" stays one word ("m2") and "DDR-5" becomes "ddr5".
 */
function searchTokens(query: string): string[] {
  return query
    .toLowerCase()
    .split(/\s+/)
    .map((word) => word.replace(/[^a-z0-9]+/g, ''))
    .filter(Boolean)
    .slice(0, 8);
}

interface SearchVariant {
  text: string;
  /** Typed words may match the start of a word ("sams" finds Samsung); synonyms must match whole words. */
  prefix: boolean;
}

/** Every spelling one typed word may appear as in a product's text. */
function searchVariants(token: string): SearchVariant[] {
  const variants = new Map<string, boolean>([[token, true]]);
  // "ssds" -> "ssd", "fans" -> "fan"
  if (token.length > 3 && token.endsWith('s')) variants.set(token.slice(0, -1), true);
  for (const base of [...variants.keys()]) {
    for (const synonym of SYNONYMS.get(base) ?? []) {
      if (!variants.has(synonym)) variants.set(synonym, false);
    }
  }
  return [...variants].map(([text, prefix]) => ({ text, prefix }));
}

interface SearchIndexEntry {
  /**
   * Space-separated searchable words, with a space at both ends. Holds each
   * word split at punctuation ("m", "2", "2280"), each word with punctuation
   * removed ("m22280"), and each neighbouring pair joined ("1 tb" -> "1tb"),
   * so customers find a product however they space or punctuate a size.
   */
  words: string;
}

function variantMatches(words: string, variant: SearchVariant): boolean {
  return words.includes(variant.prefix ? ` ${variant.text}` : ` ${variant.text} `);
}

function buildSearchEntry(
  product: Product,
  categoryNames: Map<string, string>,
  brandNames: Map<string, string>
): SearchIndexEntry {
  const specValues = Object.values(product.specs ?? {}).flatMap((value) =>
    Array.isArray(value) ? value.map(String) : typeof value === 'boolean' ? [] : [String(value)]
  );
  const raw = [
    product.name,
    product.sku,
    product.brandName,
    brandNames.get(product.brandId),
    product.brandId,
    categoryNames.get(product.categoryId),
    product.categoryId,
    product.condition,
    product.description,
    ...(product.searchKeywords ?? []),
    ...specValues,
  ]
    .filter(Boolean)
    .join(' ');
  return { words: buildWordIndex(raw) };
}

/** See SearchIndexEntry.words. */
function buildWordIndex(text: string): string {
  const lower = text.toLowerCase();
  const split = normalizeSearchText(lower).split(' ').filter(Boolean);
  const unpunctuated = lower
    .split(/\s+/)
    .map((word) => word.replace(/[^a-z0-9]+/g, ''))
    .filter(Boolean);
  const pairs = split.slice(1).map((word, i) => split[i] + word);
  return ` ${[...new Set([...split, ...unpunctuated, ...pairs])].join(' ')} `;
}

/**
 * True when every typed word is found, in any order. A typed word matches
 * the start of a word in the product text, so "ram" does not match "program".
 */
function matchesSearch(entry: SearchIndexEntry, tokens: string[]): boolean {
  return tokens.every((token) => searchVariants(token).some((variant) => variantMatches(entry.words, variant)));
}

export interface QuoteSearchPage extends QuoteProductPage {
  /** True when nothing matched in the chosen category, so all categories were searched. */
  searchedAllCategories: boolean;
}

/**
 * One page of products matching a customer's search. Not stored in the page
 * cache (search text is unbounded); it works from the cached product shards
 * and catalog collections, so it does not read the database when they are warm.
 */
export async function searchQuoteProducts(
  search: string,
  page: number,
  pageSize: number,
  category: string,
  stock: string,
  sort: QuoteSort = 'random',
  brand = 'all'
): Promise<QuoteSearchPage> {
  const tokens = searchTokens(search);

  const collections = await getCachedCatalogCollections().catch((error) => {
    unstable_rethrow(error);
    console.warn('Search: catalog collections unavailable:', error);
    return null;
  });
  const categoryNames = new Map((collections?.categories ?? []).map((c) => [c.id, c.name]));
  const brandNames = new Map((collections?.brands ?? []).map((b) => [b.id, b.name]));
  const brandVisible = await getBrandVisibilityFilter();

  const find = async (categoryId: string) => {
    const source = await getCachedProducts(categoryId !== 'all' ? categoryId : undefined);
    return source.filter(
      (product) =>
        product.isActive === true &&
        product.isPublished === true &&
        brandVisible(product) &&
        (brand === 'all' || product.brandId === brand) &&
        (stock === 'all' || product.stock?.status === stock) &&
        (tokens.length === 0 || matchesSearch(buildSearchEntry(product, categoryNames, brandNames), tokens))
    );
  };

  let matching = await find(category);
  let searchedAllCategories = false;
  // A customer who picked a brand narrowed the list on purpose: no fallback then.
  if (matching.length === 0 && category !== 'all' && brand === 'all' && tokens.length > 0) {
    matching = await find('all');
    searchedAllCategories = true;
  }

  // With no sort chosen, results go by relevance: products whose name holds the
  // words come before ones matched only by specs or description (the sort is
  // stable, so catalog order is kept within each). A chosen sort wins.
  const nameHits = (product: Product) => {
    const name = buildWordIndex(product.name ?? '');
    return tokens.filter((token) => searchVariants(token).some((variant) => variantMatches(name, variant))).length;
  };
  const ranked =
    sort !== 'random'
      ? orderQuoteProducts(matching, sort, { mixCategories: false })
      : matching
          .map((product) => ({ product, score: nameHits(product) }))
          .sort((a, b) => b.score - a.score)
          .map(({ product }) => product);

  const products = ranked.slice((page - 1) * pageSize, page * pageSize).map((product) => ({
    ...customerProduct(product),
    warrantyMonths: product.warrantyMonths > 0 ? product.warrantyMonths : 12,
  }));

  return { products, total: matching.length, searchedAllCategories };
}

export function getQuoteProductPage(
  page: number,
  pageSize: number,
  category: string,
  stock: string,
  {
    sort = 'random',
    seed,
    brand = 'all',
  }: {
    sort?: QuoteSort;
    seed?: number;
    /** A brand id the caller has checked against getQuoteCategoryBrands(category), or 'all'. */
    brand?: string;
  } = {}
): Promise<QuoteProductPage> {
  // A visitor's shuffle is not stored in the page cache: seeds are unbounded and
  // each would add its own entries. It is built from the cached product shards,
  // so it still does not read the database when they are warm.
  if (sort === 'random' && seed !== undefined) {
    return loadQuoteProductPage(page, pageSize, category, stock, sort, seed, brand);
  }
  return unstable_cache(
    () => loadQuoteProductPage(page, pageSize, category, stock, sort, undefined, brand),
    ['quote-products', String(page), String(pageSize), category, stock, sort, brand],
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
