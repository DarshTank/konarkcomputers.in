import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getQuoteCatalogMetadata, getQuoteCategoryBrands, getQuoteProductPage } from '@/lib/db/catalog';
import { isQuoteEnabled } from '@/lib/db/settings';
import { getBudgetRanges } from '@/lib/builds/budget-ranges';
import { QuoteProvider } from '@/contexts/QuoteContext';
import { QuoteBuilder } from './components/QuoteBuilder';
import { PcBuilderIntro, PcBuilderSeoContent } from './components/PcBuilderSeoContent';
import { BUSINESS } from '@/lib/business';
import { PRODUCTS_PER_PAGE } from './constants';
import { OG_IMAGES } from '@/lib/seo';

export const metadata: Metadata = {
  metadataBase: new URL(BUSINESS.siteUrl),
  title: 'PC Builder Rajkot: Build Your Custom PC Online',
  description: `Build your custom PC online in Rajkot with the Konark Computers PC Builder: pick parts or a build for your budget, with compatibility checks, hardware price estimates and a PDF quote.`,
  keywords: [
    'PC builder Rajkot',
    'custom PC build Rajkot',
    'gaming PC Rajkot',
    'PC build price Rajkot',
    'computer parts price Rajkot',
    'online PC builder India',
    'Konark Computers PC Builder',
  ],
  alternates: {
    canonical: '/quote',
  },
  openGraph: {
    images: OG_IMAGES,
    title: 'PC Builder Rajkot: Build Your Custom PC Online',
    description: `Choose parts or a recommended PC build for your budget, with compatibility checks, live hardware price estimates and an instant PDF quotation from Konark Computers, Rajkot.`,
    url: '/quote',
  },
};

// Rendered per request so the admin's quote on/off switch takes effect quickly.
// `revalidate = 0` and `fetchCache = 'force-no-store'` are deliberately NOT set:
// they also opt the cached catalog reads out of the data cache, which made this
// page re-read every product shard from the database on each visit (~1.2 s vs the
// ~20 ms the same query takes through /api/quote/products). Cached catalog data
// is invalidated explicitly by admin writes via revalidateTag.
export const dynamic = 'force-dynamic';



export default async function QuotePage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string | string[] }>;
}) {
  // ?category=<id> opens the builder on one category (the products page links
  // here that way). Only ids of categories the catalog actually shows are used:
  // product pages are cached per category, so an unchecked value would let
  // anyone create cache entries at will.
  const requested = (await searchParams).category;
  const requestedCategory = typeof requested === 'string' ? requested.trim() : '';

  // One shuffle per visit for the default ("Sort by") order. The client keeps
  // this seed for later pages, so paging never repeats or skips a product.
  const seed = 1 + Math.floor(Math.random() * (2 ** 31 - 2));
  const pageOptions = { sort: 'random' as const, seed };

  // Run together: the catalog is needed either way, and serialising these costs
  // an extra database round trip on every request.
  const [isEnabled, catalog, budgetRanges, allFirstPage] = await Promise.all([
    isQuoteEnabled(),
    getQuoteCatalogMetadata(),
    getBudgetRanges(),
    requestedCategory ? null : getQuoteProductPage(1, PRODUCTS_PER_PAGE, 'all', 'all', pageOptions),
  ]);

  if (!isEnabled) {
    notFound();
  }

  const initialCategoryId =
    requestedCategory && catalog.categories.some((category) => category.id === requestedCategory)
      ? requestedCategory
      : 'all';
  const [firstPage, initialBrands] = await Promise.all([
    allFirstPage ?? getQuoteProductPage(1, PRODUCTS_PER_PAGE, initialCategoryId, 'all', pageOptions),
    initialCategoryId !== 'all' ? getQuoteCategoryBrands(initialCategoryId) : [],
  ]);

  return (
    <QuoteProvider
      initialCategories={catalog.categories}
      initialAttributes={catalog.attributes}
      initialRules={catalog.rules}
      initialTaxSettings={catalog.taxSettings}
    >
      {/* The first page is rendered on the server, so the grid is filled in the
          initial HTML instead of after hydration plus an API round trip. */}
      <QuoteBuilder
        products={firstPage.products}
        initialTotal={firstPage.total}
        initialPageSize={PRODUCTS_PER_PAGE}
        initialCategoryId={initialCategoryId}
        shuffleSeed={seed}
        initialBrands={initialBrands}
        budgetRanges={budgetRanges}
        intro={<PcBuilderIntro />}
      />
      <PcBuilderSeoContent />
    </QuoteProvider>
  );
}
