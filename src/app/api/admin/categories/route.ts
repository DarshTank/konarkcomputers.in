import { NextRequest, NextResponse } from 'next/server';
import { revalidateTag } from 'next/cache';
import { appendAudit, countDocs, deleteDoc, getDoc, listDocs, mergeDoc, putDoc } from '@/lib/db/store';
import { readFailureResponse, writeFailureResponse } from '@/lib/db/responses';
import { verifyAdminRequest, unauthorizedResponse } from '@/lib/auth/admin';
import { categoryInputSchema, categoryUpdateSchema } from '@/lib/db/schemas';
import type { Category, CompatibilityRule } from '@/lib/db/types';

export async function GET(request: NextRequest) {
  const user = await verifyAdminRequest(request);
  if (!user) return unauthorizedResponse();
  try {
    return NextResponse.json({ categories: await listDocs<Category>('categories', { orderBy: 'sort_order' }) });
  } catch (error) {
    return readFailureResponse('categories', error);
  }
}

export async function POST(request: NextRequest) {
  const user = await verifyAdminRequest(request);
  if (!user) return unauthorizedResponse();
  try {
    const body = await request.json();
    const parsed = categoryInputSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
    }

    const newId = body.id || parsed.data.slug;
    // Adding must never silently replace an existing category and its settings.
    if (await getDoc<Category>('categories', newId)) {
      return NextResponse.json(
        { error: `A category with the slug "${newId}" already exists. Edit that category instead.` },
        { status: 409 }
      );
    }
    const nowSec = Math.floor(Date.now() / 1000);
    // `image: null` is how the client clears an image; a new category simply has
    // none, so drop the key rather than storing a null.
    const { image, ...rest } = parsed.data;
    const categoryDoc: Category = {
      ...rest,
      ...(image ? { image } : {}),
      id: newId,
      createdAt: { seconds: nowSec, nanoseconds: 0 },
      updatedAt: { seconds: nowSec, nanoseconds: 0 },
    };

    try {
      await putDoc('categories', newId, categoryDoc as unknown as Record<string, unknown>);
    } catch (error) {
      return writeFailureResponse('the category', error);
    }
    await appendAudit({
      who: user.email || 'admin',
      action: 'create',
      collection: 'categories',
      docId: newId,
      after: categoryDoc,
      timestamp: { seconds: nowSec, nanoseconds: 0 },
    });
    try { revalidateTag('catalog'); } catch {}
    return NextResponse.json({ success: true, category: categoryDoc });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  const user = await verifyAdminRequest(request);
  if (!user) return unauthorizedResponse();
  try {
    const { id, ...rest } = await request.json();
    if (!id) return NextResponse.json({ error: 'ID required' }, { status: 400 });

    // Validate before merging: an unchecked merge lets any field shape reach
    // the stored record and silently corrupt the category.
    const parsed = categoryUpdateSchema.safeParse(rest);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
    }
    const nowSec = Math.floor(Date.now() / 1000);
    const { image, ...fields } = parsed.data;
    const update: Record<string, unknown> = {
      ...fields,
      ...(image ? { image } : {}),
      updatedAt: { seconds: nowSec, nanoseconds: 0 },
    };

    try {
      // mergeDoc would otherwise create a half-empty category for an unknown id.
      if (!(await getDoc<Category>('categories', id))) {
        return NextResponse.json({ error: 'Category not found' }, { status: 404 });
      }
      // An explicit null means "remove the image": delete the key, don't store null.
      await mergeDoc('categories', id, update, { remove: image === null ? ['image'] : [] });
    } catch (error) {
      return writeFailureResponse('the category', error);
    }
    await appendAudit({
      who: user.email || 'admin',
      action: 'update',
      collection: 'categories',
      docId: id,
      after: image === null ? { ...update, image: null } : update,
      timestamp: { seconds: nowSec, nanoseconds: 0 },
    });
    try { revalidateTag('catalog'); } catch {}
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const user = await verifyAdminRequest(request);
  if (!user) return unauthorizedResponse();
  try {
    const id = request.nextUrl.searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'ID required' }, { status: 400 });

    const [productCount, attributeCount, rules] = await Promise.all([
      countDocs('products', { category_id: id }),
      countDocs('attribute_definitions', { category_id: id }),
      listDocs<CompatibilityRule>('compatibility_rules'),
    ]);

    if (rules.some((rule) => rule.sourceCategoryId === id || rule.targetCategoryId === id)) {
      return NextResponse.json(
        { error: 'This category is used by compatibility rules. Remove those rules first.' },
        { status: 409 }
      );
    }
    if (productCount > 0 || attributeCount > 0) {
      return NextResponse.json(
        { error: 'This category is still used by products or attributes. Reassign them first.' },
        { status: 409 }
      );
    }

    await deleteDoc('categories', id);
    await appendAudit({
      who: user.email || 'admin',
      action: 'delete',
      collection: 'categories',
      docId: id,
      timestamp: { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 },
    });
    try { revalidateTag('catalog'); } catch {}
    return NextResponse.json({ success: true });
  } catch (error) {
    return writeFailureResponse('the category deletion', error);
  }
}
