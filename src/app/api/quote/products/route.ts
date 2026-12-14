import { NextRequest, NextResponse } from 'next/server';
import { getQuoteProductPage, getQuoteProductsByIds } from '@/lib/db/catalog';
import { isQuoteEnabled } from '@/lib/db/settings';

const PAGE_SIZE = 24;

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

    const page = Math.max(1, Math.floor(Number(params.get('page'))) || 1);
    const pageSize = Math.min(48, Math.max(1, Math.floor(Number(params.get('pageSize'))) || PAGE_SIZE));
    const category = params.get('category') || 'all';
    const stock = params.get('stock') || 'all';

    const { products, total } = await getQuoteProductPage(page, pageSize, category, stock);

    return NextResponse.json({
      products,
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
