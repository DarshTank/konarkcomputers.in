import { NextRequest, NextResponse } from 'next/server';
import { appendAudit, deepMerge, deleteDoc, deleteDocs, getDoc, getDocs, listDocs, putDoc, putDocs } from '@/lib/db/store';
import { readFailureResponse, writeFailureResponse } from '@/lib/db/responses';
import {
  getCachedProductCategoryMap,
  getCachedProducts,
  invalidateProductCaches,
} from '@/lib/db/product-cache';
import { verifyAdminRequest, unauthorizedResponse } from '@/lib/auth/admin';
import { productInputSchema } from '@/lib/db/schemas';
import { withBuildFields } from '@/lib/builds/eligibility';
import type { AttributeDefinition, PriceConfidence, Product } from '@/lib/db/types';
import { adjustCategoryProductCount, moveCategoryProduct } from '@/lib/db/category-counts';
import { missingRequiredSpecs } from '@/lib/catalog/pc-specs';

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
        'id,sku,name,categoryId,brandId,priceRupees,gstRate,hsnCode,condition,warranty,status',
        ...filtered.map((p) => [
          p.id, p.sku, p.name, p.categoryId, p.brandId, (p.pricing.pricePaise / 100).toFixed(2),
          `${p.pricing.gstRateBps / 100}%`, p.pricing.hsnCode, p.condition, p.warrantyMonths, p.stock.status,
        ].map(csvEscape).join(',')),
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
      const nowSec = Math.floor(Date.now() / 1000);
      const updates = new Map<string, Record<string, unknown>>();
      for (const line of lines.slice(1)) {
        const values = line.match(/("([^"]|"")*"|[^,]*)/g)?.slice(0, headers.length).map((value: string) => value.replace(/^"|"$/g, '').replace(/""/g, '"')) || [];
        const id = values[index('id')];
        if (!id) continue;
        const update: Record<string, unknown> = { sku: values[index('sku')], name: values[index('name')] };
        if (index('priceRupees') >= 0 && values[index('priceRupees')]) update['pricing'] = { pricePaise: Math.round(Number(values[index('priceRupees')]) * 100) };
        updates.set(id, { ...update, updatedAt: { seconds: nowSec, nanoseconds: 0 } });
      }
      const importedIds = [...updates.keys()];
      const imported = importedIds.length;
      try {
        const existing = new Map((await getDocs<Product>('products', importedIds)).map((product) => [product.id, product]));
        await putDocs('products', importedIds.map((id) => ({
          ...deepMerge((existing.get(id) ?? {}) as never, updates.get(id)!),
          id,
        })));
      } catch (error) {
        return writeFailureResponse('the imported products', error);
      }
      // Unknown ids create new products, so categoriesForIds() falls back to a full invalidation.
      const affected = await categoriesForIds(importedIds);
      invalidateProductCaches(affected, { membershipChanged: affected === null });
      return NextResponse.json({ success: true, imported });
    }
    const parsed = productInputSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
    }

    const data = parsed.data;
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
      rest.pricing.pricePaise !== beforeData?.pricing?.pricePaise;
    const priceSourceUpdate = priceChanged && !rest.priceSource
      ? { priceSource: { confidence: 'verified', checkedAt: { seconds: nowSec, nanoseconds: 0 }, note: `Price set in admin by ${user.email || 'admin'}` } }
      : {};
    const patch = { ...rest, ...priceSourceUpdate, updatedAt: { seconds: nowSec, nanoseconds: 0 } };
    const nextData = withBuildFields(deepMerge((beforeData ?? {}) as never, patch) as unknown as Product);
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
