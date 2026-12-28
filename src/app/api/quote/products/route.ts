import { NextRequest, NextResponse } from 'next/server';
import {
  getQuoteCatalogMetadata,
  getQuoteCategoryBrands,
  getQuoteProductPage,
  getQuoteProductsByIds,
  searchQuoteProducts,
} from '@/lib/db/catalog';
import { isQuoteEnabled } from '@/lib/db/settings';
import { parseQuoteSort } from '@/lib/db/product-order';

const PAGE_SIZE = 24;
const MAX_PAGE = 1000;

/** Only real categories get a (cached) brand list. */
async function isKnownCategory(category: string): Promise<boolean> {
  const { categories } = await getQuoteCatalogMetadata();
  return categories.some((c) => c.id === category);
}

export async function GET(request: NextRequest) {
  try {
    if (!(await isQuoteEnabled())) {
      return NextResponse.json({ error: 'Quotation builder is temporarily unavailable.' }, { status: 404 });
    }

    const params = request.nextUrl.searchParams;

    // ?ids=a,b,c: reprice a cart restored from the session.
    const idsParam = params.get('ids');
    if (idsParam !== null) {
      const ids = [...new Set(idsParam.split(',').map((id) => id.trim()).filter(Boolean))].slice(0, 100);
      return NextResponse.json({ products: ids.length ? await getQuoteProductsByIds(ids) : [] });
    }

    const page = Math.min(MAX_PAGE, Math.max(1, Math.floor(Number(params.get('page'))) || 1));
    const pageSize = Math.min(48, Math.max(1, Math.floor(Number(params.get('pageSize'))) || PAGE_SIZE));
    // Pages are cached per category and stock filter, so made-up values must not
    // reach the cache's keys: an unknown category has no products anyway.
    const category = params.get('category') || 'all';
    if (category !== 'all' && !(await isKnownCategory(category))) {
      return NextResponse.json({
        products: [],
        searchedAllCategories: false,
        brands: [],
        brand: 'all',
        pagination: { page: 1, pageSize, total: 0, totalPages: 1 },
      });
    }
    const stock = params.get('stock') === 'in_stock' ? 'in_stock' : 'all';

    const search = (params.get('search') || '').trim().slice(0, 100);
    const sort = parseQuoteSort(params.get('sort'));
    const seedParam = Number(params.get('seed'));
    const seed = Number.isInteger(seedParam) && seedParam > 0 && seedParam < 2 ** 31 ? seedParam : undefined;

    // In a category, the brands that have products there (for the brand
    // dropdown). Only a brand from this list is accepted as a filter, so made-up
    // values never reach the page cache's keys.
    const brands = category !== 'all' ? await getQuoteCategoryBrands(category) : [];
    const requestedBrand = params.get('brand') || 'all';
    const brand = brands.some((option) => option.id === requestedBrand) ? requestedBrand : 'all';

    // Search, sort and brand run over the whole catalog (or the chosen
    // category), not just the page on screen.
    const { products, total, searchedAllCategories } = search
      ? await searchQuoteProducts(search, page, pageSize, category, stock, sort, brand)
      : {
          ...(await getQuoteProductPage(page, pageSize, category, stock, { sort, seed, brand })),
          searchedAllCategories: false,
        };

    return NextResponse.json({
      products,
      searchedAllCategories,
      brands,
      brand,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    });
  } catch (error) {
    const message = 'The product catalog could not be loaded. Please try again shortly.';
    console.warn('Quote product query failed:', error);
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
