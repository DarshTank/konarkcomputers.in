import { NextRequest, NextResponse } from 'next/server';
import { getQuoteByToken } from '@/lib/db/quotes';

export const dynamic = 'force-dynamic';

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await params;
    if (!token) {
      return NextResponse.json({ error: 'Token missing' }, { status: 400 });
    }

    const quote = await getQuoteByToken(token);

    if (!quote) {
      return NextResponse.json({ error: 'Quotation not found or link expired.' }, { status: 404 });
    }

    // An explicit list: the shop's tax and bank details and the GST working stay private.
    const { quoteNumber, publicToken, customer, status, createdAt, items, totals } = quote;
    return NextResponse.json({
      quote: {
        quoteNumber,
        publicToken,
        customer,
        status,
        createdAt,
        items: items.map((item) => ({
          productId: item.productId,
          sku: item.sku,
          name: item.name,
          categoryName: item.categoryName,
          brandName: item.brandName,
          specsSummary: item.specsSummary,
          condition: item.condition,
          warrantyMonths: item.warrantyMonths,
          qty: item.qty,
          unitPricePaise: item.unitPricePaise,
          lineTotalPaise: item.lineTotalPaise,
        })),
        totals: {
          grandTotalPaise: totals.grandTotalPaise,
        },
      },
    });
  } catch (error) {
    console.error('[quotes/token] lookup failed:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
