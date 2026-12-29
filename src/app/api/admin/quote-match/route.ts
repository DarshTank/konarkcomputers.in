import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminRequest, unauthorizedResponse } from '@/lib/auth/admin';
import { getActiveCatalog, getBrandVisibilityFilter, getCachedCompatConfig } from '@/lib/db/catalog';
import { getCurrentProducts } from '@/lib/db/product-cache';
import { loadCpuModels } from '@/lib/catalog/cpu-models';
import { hardwarePricePaise } from '@/lib/pricing/calculator';
import { createMatcher, isSellable, toCompat, type Candidate } from '@/lib/spec-match/match';
import { parseMessage, wordsOf } from '@/lib/spec-match/parse';
import { buildVocabulary, nameWords } from '@/lib/spec-match/vocabulary';
import type { Product } from '@/lib/db/types';
import type { MatchResponse, OfferedProduct } from '@/lib/spec-match/types';

const MAX_MESSAGE = 20_000;

async function loadCatalog() {
  const [catalog, visible, products] = await Promise.all([getActiveCatalog(), getBrandVisibilityFilter(), getCurrentProducts()]);
  return { ...catalog, products: products.filter((product) => isSellable(product) && visible(product)) };
}

const offer = ({ product, units, differences, unconfirmed }: Candidate): OfferedProduct => ({
  ...toCompat(product),
  pricePaise: hardwarePricePaise(product.pricing),
  units,
  differences,
  unconfirmed,
});

function usualHsnCodes(products: Product[]): Record<string, string> {
  const counts = new Map<string, Map<string, number>>();
  for (const { categoryId, pricing } of products) {
    const codes = counts.get(categoryId) ?? counts.set(categoryId, new Map()).get(categoryId)!;
    codes.set(pricing.hsnCode, (codes.get(pricing.hsnCode) ?? 0) + 1);
  }
  return Object.fromEntries([...counts].map(([id, codes]) => [id, [...codes].sort((a, b) => b[1] - a[1])[0][0]]));
}

/** Reads a customer's message and offers the shop's products for it. Nothing is saved. */
export async function POST(request: NextRequest) {
  try {
    const user = await verifyAdminRequest(request);
    if (!user) return unauthorizedResponse();
    const body = await request.json().catch(() => null);
    const text = typeof body?.text === 'string' ? body.text.trim() : '';
    if (!text) return NextResponse.json({ error: 'Paste the customer\'s message first.' }, { status: 400 });
    if (text.length > MAX_MESSAGE) return NextResponse.json({ error: 'The message is too long. Paste only the part with the specification.' }, { status: 400 });

    const [catalog, compat, cpuModels] = await Promise.all([loadCatalog(), getCachedCompatConfig(), loadCpuModels()]);
    // Without products everything would wrongly be reported as not listed.
    if (catalog.products.length === 0) return NextResponse.json({ error: 'The products could not be loaded. Please try again.' }, { status: 503 });

    const vocabulary = buildVocabulary(catalog.products, catalog.brands);
    const parsed = parseMessage(text, vocabulary);
    const { lines, notices } = createMatcher({ products: catalog.products, vocabulary, cpuModels, ...compat }).match(parsed);
    const { categories, attributes, rules } = compat;
    const response: MatchResponse = {
      lines: lines.map((line) => ({ ...line, candidates: line.candidates.map(offer) })),
      notices,
      ignored: parsed.ignored,
      budgetPaise: parsed.budgetPaise,
      computers: parsed.computers,
      compat: { categories, attributes, rules },
      brands: catalog.brands.map(({ id, name }) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)),
      hsnCodes: usualHsnCodes(catalog.products),
      roundOff: catalog.taxSettings.roundOff,
    };
    return NextResponse.json(response);
  } catch (error) {
    console.error('[admin/quote-match] failed:', error);
    return NextResponse.json({ error: 'The message could not be matched. Please try again.' }, { status: 500 });
  }
}

/** ?search=msi b650m: listed products whose name has every word, cheapest first. */
export async function GET(request: NextRequest) {
  try {
    const user = await verifyAdminRequest(request);
    if (!user) return unauthorizedResponse();
    const search = (request.nextUrl.searchParams.get('search') || '').slice(0, 200);
    const plain = search.toLowerCase().split(/\s+/).filter(Boolean);
    if (plain.length === 0) return NextResponse.json({ products: [] });
    const units = wordsOf(search);

    const { products } = await loadCatalog();
    const found = products.filter((product) => {
      const name = `${product.name} ${product.brandName ?? product.brandId} ${product.categoryId}`.toLowerCase();
      if (plain.every((word) => name.includes(word))) return true;
      const words = nameWords(name);
      return units.length > 0 && units.every((word) => words.some((own) => own.startsWith(word)));
    });
    return NextResponse.json({
      products: found
        .map((product) => offer({ product, units: 1, differences: [], unconfirmed: [] }))
        .sort((a, b) => a.pricePaise - b.pricePaise)
        .slice(0, 40),
    });
  } catch (error) {
    console.error('[admin/quote-match] search failed:', error);
    return NextResponse.json({ error: 'The products could not be searched. Please try again.' }, { status: 500 });
  }
}
