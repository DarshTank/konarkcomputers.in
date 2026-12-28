import { NextRequest, NextResponse } from 'next/server';
import { appendAudit, deepMerge, deleteDoc, deleteDocs, getDoc, getDocs, listDocs, putDoc, putDocs } from '@/lib/db/store';
import { readFailureResponse, writeFailureResponse } from '@/lib/db/responses';
import {
  getCachedProductCategoryMap,
  getCachedProducts,
  invalidateProductCaches,
} from '@/lib/db/product-cache';
import { verifyAdminRequest, unauthorizedResponse } from '@/lib/auth/admin';
import { refreshBudgetRangesForNewProduct } from '@/lib/builds/budget-ranges';
import { productInputSchema, productPricingSchema } from '@/lib/db/schemas';
import { withBuildFields } from '@/lib/builds/eligibility';
import type { AttributeDefinition, PriceConfidence, Product } from '@/lib/db/types';
import { adjustCategoryProductCount, moveCategoryProduct } from '@/lib/db/category-counts';
import { missingRequiredSpecs } from '@/lib/catalog/pc-specs';
import { platformConflict } from '@/lib/catalog/cpu-platforms';
import { catalogPricing, hardwarePricePaise, withCostAndProfit } from '@/lib/pricing/calculator';

/** Products saved before price sources existed are treated as estimates. */
function priceConfidence(product: Partial<Product>): PriceConfidence {
  return product.priceSource?.confidence ?? 'estimate';
}

/**
 * Spec keys the admin marked Required (Attributes → Required), per category.
 * Read fresh on each publish: it is a small table and must reflect the latest
 * admin edits.
 */
async function adminRequiredSpecs(): Promise<Map<string, string[]>> {
  const attributes = await listDocs<AttributeDefinition>('attribute_definitions');
  const byCategory = new Map<string, string[]>();
  for (const attribute of attributes) {
    if (!attribute.required) continue;
    byCategory.set(attribute.categoryId, [...(byCategory.get(attribute.categoryId) ?? []), attribute.key]);
  }
  return byCategory;
}

/** Reasons a product cannot be shown to customers (empty = publishable). */
function publishBlockers(
  product: Partial<Product> | undefined,
  requiredByCategory: Map<string, string[]> = new Map()
): string[] {
  if (!product) return ['product not found'];
  const blockers: string[] = [];
  // A missing priceSet counts as set, as in the catalog and build generator:
  // products created in the admin form never carry the flag.
  if (product.pricing?.priceSet === false || !((product.pricing?.pricePaise ?? 0) > 0)) blockers.push('an INR price');
  if (priceConfidence(product) === 'unpriced') blockers.push('an Indian price (currently unpriced)');
  if (!['in_stock', 'low'].includes(product.stock?.status || '')) blockers.push('stock status in_stock or low');
  // Built-in compatibility specs plus any attribute the admin marked Required.
  const specs = (product.specs || {}) as Record<string, unknown>;
  const missing = new Set(missingRequiredSpecs(product.categoryId || '', specs));
  for (const key of requiredByCategory.get(product.categoryId || '') ?? []) {
    const value = specs[key];
    if (value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0)) {
      missing.add(key);
    }
  }
  if (missing.size) blockers.push(`required specs: ${[...missing].join(', ')}`);
  return blockers;
}

const PRICE_FILTERS: Record<string, (product: Product) => boolean> = {
  'needs-price': (p) => priceConfidence(p) === 'unpriced',
  unverified: (p) => ['estimate', 'reference'].includes(priceConfidence(p)),
  verified: (p) => priceConfidence(p) === 'verified',
  hidden: (p) => p.isPublished !== true,
};

/**
 * Category ids of the given products, looked up from the product cache.
 * Returns null (meaning "clear every product cache") if any id is unknown.
 */
async function categoriesForIds(ids: string[]): Promise<(string | undefined)[] | null> {
  try {
    const categoryById = await getCachedProductCategoryMap();
    if (!ids.every((id) => categoryById.has(id))) return null;
    return ids.map((id) => categoryById.get(id));
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  const user = await verifyAdminRequest(request);
  if (!user) return unauthorizedResponse();
  try {
    const params = request.nextUrl.searchParams;
    const page = Math.max(1, Number(params.get('page') || 1));
    const pageSize = Math.min(100, Math.max(1, Number(params.get('pageSize') || 25)));
    const search = (params.get('search') || '').trim().toLowerCase();
    const category = params.get('category') || 'all';
    const stock = params.get('stock') || 'all';
    const priceFilter = PRICE_FILTERS[params.get('price') || ''];

    // Served from the per-category product cache (invalidated by every product
    // write below) instead of reading the collection on each request/keystroke.
    const source = await getCachedProducts(category !== 'all' ? category : undefined);
    const filtered: Product[] = source.filter((product) => {
      if (stock !== 'all' && product.stock?.status !== stock) return false;
      if (priceFilter && !priceFilter(product)) return false;
      if (!search) return true;
      const haystack = `${product.name ?? ''} ${product.sku ?? ''} ${product.brandName || ''}`.toLowerCase();
      return haystack.includes(search);
    });
    const total = filtered.length;

    if (params.get('format') === 'csv') {
      const csvEscape = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`;
      const csv = [
        'id,sku,name,categoryId,brandId,costPrice,profitPercent,gstRate,hsnCode,condition,warranty,status',
        ...filtered.map((p) => {
          const pricing = catalogPricing(p.pricing);
          return [
            p.id, p.sku, p.name, p.categoryId, p.brandId, (pricing.costPaise / 100).toFixed(2), pricing.profitBps / 100,
            `${pricing.gstRateBps / 100}%`, pricing.hsnCode, p.condition, p.warrantyMonths, p.stock.status,
          ].map(csvEscape).join(',');
        }),
      ].join('\r\n');
      return new NextResponse(csv, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="konark-products.csv"' } });
    }
    return NextResponse.json({
      products: filtered.slice((page - 1) * pageSize, page * pageSize),
      pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
    });
  } catch (error) {
    return readFailureResponse('products', error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await verifyAdminRequest(request);
    if (!user) return unauthorizedResponse();
    // Staff and Admin are permitted to create products

    const body = await request.json();
    if (body.action === 'bulk') {
      const ids = Array.isArray(body.ids) ? body.ids.filter((id: unknown): id is string => typeof id === 'string').slice(0, 500) : [];
      if (!ids.length || !['activate', 'deactivate', 'publish', 'unpublish', 'delete', 'verify'].includes(body.operation)) {
        return NextResponse.json({ error: 'A valid bulk operation and product IDs are required' }, { status: 400 });
      }
      const nowSec = Math.floor(Date.now() / 1000);
      const who = user.email || 'admin';
      const existing = await getDocs<Product>('products', ids);

      if (body.operation === 'publish') {
        const requiredSpecs = await adminRequiredSpecs();
        const byId = new Map(existing.map((product) => [product.id, product]));
        for (const id of ids) {
          const blockers = publishBlockers(byId.get(id), requiredSpecs);
          if (blockers.length) {
            return NextResponse.json({
              error: `Product ${id} cannot be published yet. It needs ${blockers.join('; ')}.`,
            }, { status: 400 });
          }
        }
      }

      try {
        if (body.operation === 'delete') {
          await deleteDocs('products', ids);
          await Promise.all(existing.map((product) => adjustCategoryProductCount(product.categoryId, -1)));
        } else {
          const patch = {
            ...(body.operation === 'activate' ? { isActive: true } :
              body.operation === 'deactivate' ? { isActive: false } :
              body.operation === 'publish' ? { isPublished: true } :
              body.operation === 'verify'
                // Merge keeps the retailer/url evidence already recorded.
                ? { priceSource: { confidence: 'verified', checkedAt: { seconds: nowSec, nanoseconds: 0 }, note: `Verified in admin by ${who}` } }
                : { isPublished: false }),
            updatedAt: { seconds: nowSec, nanoseconds: 0 },
          };
          // Only existing products are touched: a bulk action never creates one.
          await putDocs('products', existing.map((product) => ({ ...deepMerge(product as never, patch), id: product.id })));
        }
      } catch (error) {
        return writeFailureResponse(`the bulk ${body.operation}`, error);
      }

      await appendAudit({ who, action: `bulk_${body.operation}`, collection: 'products', docIds: ids, timestamp: { seconds: nowSec, nanoseconds: 0 } });
      if (body.operation === 'delete') {
        invalidateProductCaches(existing.map((product) => product.categoryId), { membershipChanged: true });
      } else {
        invalidateProductCaches(await categoriesForIds(ids));
      }
      return NextResponse.json({ success: true, affected: ids.length });
    }
    if (body.action === 'import') {
      const csv = typeof body.csv === 'string' ? body.csv : '';
      if (!csv || csv.length > 2_000_000) return NextResponse.json({ error: 'CSV is required and must be smaller than 2 MB' }, { status: 400 });
      const lines = csv.split(/\r?\n/).filter(Boolean);
      if (lines.length < 2 || lines.length > 1001) return NextResponse.json({ error: 'CSV must contain 1-1000 data rows' }, { status: 400 });
      const headers = lines[0].split(',').map((header: string) => header.trim());
      const index = (name: string) => headers.indexOf(name);
      if (index('id') < 0 || index('sku') < 0 || index('name') < 0) return NextResponse.json({ error: 'CSV requires id, sku, and name columns' }, { status: 400 });
      // Older exports hold one price, which may include GST or profit.
      if (index('priceRupees') >= 0 || index('priceWithoutGst') >= 0) return NextResponse.json({ error: 'This is an old CSV file. Export a new CSV first: it has the cost price (without GST) and the profit % in separate columns.' }, { status: 400 });
      const nowSec = Math.floor(Date.now() / 1000);
      const updates = new Map<string, Record<string, unknown>>();
      const priceChanges = new Map<string, { costPaise?: number; profitBps?: number }>();
      for (const line of lines.slice(1)) {
        const values = line.match(/(?:^|,)("([^"]|"")*"|[^,]*)/g)?.slice(0, headers.length).map((value: string) => value.replace(/^,/, '').replace(/^"|"$/g, '').replace(/""/g, '"')) || [];
        const id = values[index('id')];
        if (!id) continue;
        const [sku, name] = [values[index('sku')]?.trim(), values[index('name')]?.trim()];
        if (!sku || !name) return NextResponse.json({ error: `The SKU or name of ${id} is empty. Nothing was imported.` }, { status: 400 });
        const update: Record<string, unknown> = { sku, name };
        const change: { costPaise?: number; profitBps?: number } = {};
        const cost = index('costPrice') >= 0 ? values[index('costPrice')] : '';
        if (cost) {
          change.costPaise = Math.round(Number(cost) * 100);
          if (!(change.costPaise > 0)) return NextResponse.json({ error: `The cost price "${cost}" of ${id} is not a valid amount. Nothing was imported.` }, { status: 400 });
        }
        const profit = index('profitPercent') >= 0 ? values[index('profitPercent')]?.replace('%', '') : '';
        if (profit) {
          change.profitBps = Math.round(Number(profit) * 100);
          if (!(change.profitBps >= 0 && change.profitBps <= 100000)) return NextResponse.json({ error: `The profit "${profit}" of ${id} must be a percentage from 0 to 1000. Nothing was imported.` }, { status: 400 });
        }
        if (cost || profit) priceChanges.set(id, change);
        updates.set(id, { ...update, updatedAt: { seconds: nowSec, nanoseconds: 0 } });
      }
      const importedIds = [...updates.keys()];
      const imported = importedIds.length;
      try {
        const existing = new Map((await getDocs<Product>('products', importedIds)).map((product) => [product.id, product]));
        // A row for an unknown product would be saved without a category, stock or GST rate.
        const unknown = importedIds.filter((id) => !existing.has(id));
        if (unknown.length) {
          return NextResponse.json({
            error: `The file has ${unknown.length} product id${unknown.length === 1 ? '' : 's'} not in the catalogue (${unknown.slice(0, 3).join(', ')}). Import only changes existing products; add new ones with "New Product". Nothing was imported.`,
          }, { status: 400 });
        }
        await putDocs('products', importedIds.map((id) => {
          const change = priceChanges.get(id);
          const current = existing.get(id)?.pricing ?? { pricePaise: 0, priceIncludesGst: false, gstRateBps: 1800 };
          return {
            ...deepMerge((existing.get(id) ?? {}) as never, {
              ...updates.get(id)!,
              ...(change ? { pricing: withCostAndProfit(current, change) } : {}),
            }),
            id,
          };
        }));
      } catch (error) {
        return writeFailureResponse('the imported products', error);
      }
      const affected = await categoriesForIds(importedIds);
      invalidateProductCaches(affected, { membershipChanged: affected === null });
      return NextResponse.json({ success: true, imported });
    }
    const parsed = productInputSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
    }

    // Prices are always kept before GST, whatever the sender used.
    const data = { ...parsed.data, pricing: catalogPricing(parsed.data.pricing) };
    const conflict = platformConflict(data);
    if (conflict) return NextResponse.json({ error: conflict }, { status: 400 });
    const nowSec = Math.floor(Date.now() / 1000);
    const newId = body.id || `prod-${Date.now()}`;
    if (data.isPublished) {
      const blockers = publishBlockers(data as Partial<Product>, await adminRequiredSpecs());
      if (blockers.length) {
        return NextResponse.json({
          error: `Cannot create as published. The product needs ${blockers.join('; ')}.`,
        }, { status: 400 });
      }
    }

    const newProduct: Product = withBuildFields({
      ...(data as any),
      id: newId,
      createdAt: { seconds: nowSec, nanoseconds: 0 },
      updatedAt: { seconds: nowSec, nanoseconds: 0 },
      createdBy: user?.email || 'admin',
    } as Product);

    try {
      await putDoc('products', newId, newProduct as unknown as Record<string, unknown>);
      await adjustCategoryProductCount(newProduct.categoryId, 1);
    } catch (error) {
      return writeFailureResponse('the product', error);
    }
    await appendAudit({
      who: user.email || 'admin',
      action: 'create',
      collection: 'products',
      docId: newId,
      after: newProduct,
      timestamp: { seconds: nowSec, nanoseconds: 0 },
    });

    invalidateProductCaches([newProduct.categoryId], { membershipChanged: true });
    refreshBudgetRangesForNewProduct(newProduct);

    return NextResponse.json({ success: true, product: newProduct });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const user = await verifyAdminRequest(request);
    if (!user) return unauthorizedResponse();

    const body = await request.json();
    const { id, ...rest } = body;
    // Prices are always kept before GST, whatever the sender used.
    if (rest.pricing?.pricePaise !== undefined) {
      const pricing = productPricingSchema.partial({ hsnCode: true }).safeParse(rest.pricing);
      if (!pricing.success) return NextResponse.json({ error: 'Check the cost price, profit % (0 to 1000) and GST rate.' }, { status: 400 });
      rest.pricing = catalogPricing(pricing.data);
    }

    if (!id) {
      return NextResponse.json({ error: 'Product ID required' }, { status: 400 });
    }

    const nowSec = Math.floor(Date.now() / 1000);
    // null = unknown, which clears every product cache.
    let affectedCategories: (string | undefined)[] | null = null;
    let createdByUpdate = false;

    let beforeData: Product | null;
    try {
      beforeData = await getDoc<Product>('products', id);
    } catch (error) {
      return writeFailureResponse('the product', error);
    }
    createdByUpdate = !beforeData;
    affectedCategories = [
      beforeData?.categoryId,
      (rest.categoryId as string | undefined) ?? beforeData?.categoryId,
    ];
    // A price typed in by the shop is the shop's own (verified) price.
    const priceChanged = rest.pricing?.pricePaise !== undefined &&
      (!beforeData?.pricing || rest.pricing.pricePaise !== hardwarePricePaise(beforeData.pricing));
    const priceSourceUpdate = priceChanged && !rest.priceSource
      ? { priceSource: { confidence: 'verified', checkedAt: { seconds: nowSec, nanoseconds: 0 }, note: `Price set in admin by ${user.email || 'admin'}` } }
      : {};
    const patch = { ...rest, ...priceSourceUpdate, updatedAt: { seconds: nowSec, nanoseconds: 0 } };
    const merged = deepMerge((beforeData ?? {}) as never, patch);
    // The form sends all specs at once, so one it leaves out was cleared.
    // Merging alone would bring the old value back.
    if (rest.specs) merged.specs = rest.specs;
    if (rest.compat) merged.compat = rest.compat;
    const nextData = withBuildFields(merged as unknown as Product);
    if (['specs', 'categoryId', 'brandId'].some((key) => key in rest)) {
      const conflict = platformConflict(nextData);
      if (conflict) return NextResponse.json({ error: conflict }, { status: 400 });
    }
    const touchesPublishedData = beforeData?.isPublished === true && rest.isPublished !== false &&
      ['specs', 'pricing', 'stock', 'categoryId', 'priceSource'].some((key) => key in rest);
    if (rest.isPublished === true || touchesPublishedData) {
      const blockers = publishBlockers(nextData, await adminRequiredSpecs());
      if (blockers.length) {
        return NextResponse.json({
          error: `Cannot save as published. The product needs ${blockers.join('; ')}.`,
        }, { status: 400 });
      }
    }

    try {
      await putDoc('products', id, nextData as unknown as Record<string, unknown>);
      if (createdByUpdate) await adjustCategoryProductCount(nextData.categoryId, 1);
      // An edit that does not mention categoryId leaves the product where it is.
      else await moveCategoryProduct(beforeData?.categoryId, nextData.categoryId);
    } catch (error) {
      return writeFailureResponse('the product', error);
    }

    // Audit log entry (price/stock changes)
    await appendAudit({
      who: user.email || 'admin',
      action: 'update',
      collection: 'products',
      docId: id,
      before: beforeData,
      after: rest,
      timestamp: { seconds: nowSec, nanoseconds: 0 },
    });

    invalidateProductCaches(affectedCategories, { membershipChanged: createdByUpdate });
    if (createdByUpdate) refreshBudgetRangesForNewProduct(nextData);

    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const user = await verifyAdminRequest(request);
    if (!user) return unauthorizedResponse();
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');

    if (!id) {
      return NextResponse.json({ error: 'ID required' }, { status: 400 });
    }

    const nowSec = Math.floor(Date.now() / 1000);
    let deletedCategoryId: string | undefined;
    try {
      const product = await getDoc<Product>('products', id);
      if (!product) return NextResponse.json({ error: 'Product not found' }, { status: 404 });
      deletedCategoryId = product.categoryId;
      await deleteDoc('products', id);
      await adjustCategoryProductCount(deletedCategoryId, -1);
    } catch (error) {
      return writeFailureResponse('the product deletion', error);
    }
    await appendAudit({
      who: user.email || 'admin',
      action: 'delete',
      collection: 'products',
      docId: id,
      timestamp: { seconds: nowSec, nanoseconds: 0 },
    });

    // An undefined category (unknown or failed read) falls back to clearing every product cache.
    invalidateProductCaches(deletedCategoryId ? [deletedCategoryId] : null, { membershipChanged: true });

    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
