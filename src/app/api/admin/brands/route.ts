import { NextRequest, NextResponse } from 'next/server';
import { revalidateTag } from 'next/cache';
import { appendAudit, countDocs, deleteDoc, getDoc, listDocs, putDoc, putDocs } from '@/lib/db/store';
import { readFailureResponse, writeFailureResponse } from '@/lib/db/responses';
import { verifyAdminRequest, unauthorizedResponse } from '@/lib/auth/admin';
import { brandInputSchema, brandUpdateSchema } from '@/lib/db/schemas';
import { getCachedProducts, invalidateProductCaches } from '@/lib/db/product-cache';
import type { Brand, Product } from '@/lib/db/types';

/** Every brand, with the categories it has products in (`categoryIds`). */
export async function GET(request: NextRequest) {
  const user = await verifyAdminRequest(request);
  if (!user) return unauthorizedResponse();
  try {
    const [brands, products] = await Promise.all([listDocs<Brand>('brands'), getCachedProducts()]);
    const categoriesByBrand = new Map<string, Set<string>>();
    for (const { brandId, categoryId } of products) {
      const ids = categoriesByBrand.get(brandId) ?? new Set<string>();
      categoriesByBrand.set(brandId, ids.add(categoryId));
    }
    return NextResponse.json({
      brands: brands.map((brand) => ({ ...brand, categoryIds: [...(categoriesByBrand.get(brand.id) ?? [])] })),
    });
  } catch (error) {
    return readFailureResponse('brands', error);
  }
}

export async function POST(request: NextRequest) {
  const user = await verifyAdminRequest(request);
  if (!user) return unauthorizedResponse();
  try {
    const body = await request.json();
    const parsed = brandInputSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
    }

    const newId = body.id || parsed.data.slug;
    // Adding must never silently replace an existing brand (it used to, and
    // reset that brand's visibility and creation date).
    if (await getDoc<Brand>('brands', newId)) {
      return NextResponse.json(
        { error: `A brand with the slug "${newId}" already exists. Edit that brand instead.` },
        { status: 409 }
      );
    }
    const nowSec = Math.floor(Date.now() / 1000);
    const brandDoc: Brand = {
      ...parsed.data,
      id: newId,
      createdAt: { seconds: nowSec, nanoseconds: 0 },
      updatedAt: { seconds: nowSec, nanoseconds: 0 },
    };

    try {
      await putDoc('brands', newId, brandDoc as unknown as Record<string, unknown>);
    } catch (error) {
      return writeFailureResponse('the brand', error);
    }
    await appendAudit({
      who: user.email || 'admin',
      action: 'create',
      collection: 'brands',
      docId: newId,
      after: brandDoc,
      timestamp: brandDoc.createdAt,
    });
    try { revalidateTag('catalog'); } catch {}
    return NextResponse.json({ success: true, brand: brandDoc });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

/**
 * Edit a brand: { id, name?, slug?, isActive? }. The id stays the same (products
 * point at it). A new name is copied onto the brand's products, which keep a
 * copy of it, so the quote page, search and quotations show the new name.
 */
export async function PUT(request: NextRequest) {
  const user = await verifyAdminRequest(request);
  if (!user) return unauthorizedResponse();
  try {
    const { id, ...rest } = await request.json();
    if (typeof id !== 'string' || !id) return NextResponse.json({ error: 'Brand id is required' }, { status: 400 });
    const parsed = brandUpdateSchema.safeParse(rest);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
    }

    const timestamp = { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 };
    let before: Brand | null;
    let renamedProducts = 0;
    try {
      before = await getDoc<Brand>('brands', id);
      if (!before) return NextResponse.json({ error: 'Brand not found' }, { status: 404 });
      await putDoc('brands', id, { ...before, ...parsed.data, updatedAt: timestamp } as unknown as Record<string, unknown>);

      const newName = parsed.data.name;
      if (newName && newName !== before.name) {
        const products = await listDocs<Product>('products', { eq: { brand_id: id } });
        const stale = products.filter((product) => product.brandName !== newName);
        if (stale.length) {
          await putDocs('products', stale.map((product) => ({ ...product, brandName: newName, updatedAt: timestamp })));
          renamedProducts = stale.length;
        }
      }
    } catch (error) {
      return writeFailureResponse('the brand', error);
    }

    await appendAudit({
      who: user.email || 'admin',
      action: 'update',
      collection: 'brands',
      docId: id,
      before,
      after: parsed.data,
      timestamp,
    });
    try { revalidateTag('catalog'); } catch {}
    if (renamedProducts) invalidateProductCaches(null);
    return NextResponse.json({ success: true, renamedProducts });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

/**
 * Show or hide a brand: { id, isActive }. A hidden brand's products disappear
 * from the quote page, search and suggested builds, and cannot be quoted. The
 * products themselves are left untouched, so showing the brand restores them.
 */
export async function PATCH(request: NextRequest) {
  const user = await verifyAdminRequest(request);
  if (!user) return unauthorizedResponse();
  try {
    const body = await request.json();
    if (typeof body?.id !== 'string' || !body.id || typeof body.isActive !== 'boolean') {
      return NextResponse.json({ error: 'A brand id and isActive (true/false) are required' }, { status: 400 });
    }

    const nowSec = Math.floor(Date.now() / 1000);
    let before: Brand | null;
    try {
      before = await getDoc<Brand>('brands', body.id);
      if (!before) return NextResponse.json({ error: 'Brand not found' }, { status: 404 });
      await putDoc('brands', body.id, {
        ...before,
        isActive: body.isActive,
        updatedAt: { seconds: nowSec, nanoseconds: 0 },
      } as unknown as Record<string, unknown>);
    } catch (error) {
      return writeFailureResponse('the brand', error);
    }

    await appendAudit({
      who: user.email || 'admin',
      action: body.isActive ? 'show_brand' : 'hide_brand',
      collection: 'brands',
      docId: body.id,
      before: { isActive: before.isActive },
      after: { isActive: body.isActive },
      timestamp: { seconds: nowSec, nanoseconds: 0 },
    });

    // The quote pages, the hidden-brand list and the build snapshot all carry this tag.
    try { revalidateTag('catalog'); } catch {}
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

/**
 * Delete a brand: DELETE /api/admin/brands?id=<brandId>.
 * Refused while any product still uses the brand (counted live in the
 * database, not from the cache): those products would be left pointing at a
 * brand that no longer exists. Move them to another brand first, or Hide the
 * brand instead.
 */
export async function DELETE(request: NextRequest) {
  const user = await verifyAdminRequest(request);
  if (!user) return unauthorizedResponse();
  try {
    const id = request.nextUrl.searchParams.get('id')?.trim();
    if (!id) return NextResponse.json({ error: 'Brand id is required' }, { status: 400 });

    let before: Brand | null;
    try {
      before = await getDoc<Brand>('brands', id);
      if (!before) return NextResponse.json({ error: 'Brand not found' }, { status: 404 });

      const productCount = await countDocs('products', { brand_id: id });
      if (productCount > 0) {
        return NextResponse.json(
          {
            error:
              `"${before.name}" is still used by ${productCount} product${productCount === 1 ? '' : 's'}. ` +
              'Move those products to another brand first, or use Hide to stop the brand being used.',
            productCount,
          },
          { status: 409 }
        );
      }

      await deleteDoc('brands', id);
    } catch (error) {
      return writeFailureResponse('the brand', error);
    }

    const nowSec = Math.floor(Date.now() / 1000);
    await appendAudit({
      who: user.email || 'admin',
      action: 'delete',
      collection: 'brands',
      docId: id,
      before,
      timestamp: { seconds: nowSec, nanoseconds: 0 },
    });

    try { revalidateTag('catalog'); } catch {}
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
