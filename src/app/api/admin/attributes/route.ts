import { NextRequest, NextResponse } from 'next/server';
import { revalidateTag } from 'next/cache';
import { appendAudit, deleteDoc, getDoc, listDocs, mergeDoc, putDoc } from '@/lib/db/store';
import { readFailureResponse, writeFailureResponse } from '@/lib/db/responses';
import { verifyAdminRequest, unauthorizedResponse } from '@/lib/auth/admin';
import { attributeDefinitionInputSchema, attributeDefinitionUpdateSchema } from '@/lib/db/schemas';
import type { AttributeDefinition, CompatibilityRule } from '@/lib/db/types';

const now = () => ({ seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 });

export async function GET(request: NextRequest) {
  const user = await verifyAdminRequest(request);
  if (!user) return unauthorizedResponse();
  try {
    const attributes = await listDocs<AttributeDefinition>('attribute_definitions', { orderBy: 'display_order' });
    return NextResponse.json({ attributes });
  } catch (error) {
    return readFailureResponse('attributes', error);
  }
}

export async function POST(request: NextRequest) {
  const user = await verifyAdminRequest(request);
  if (!user) return unauthorizedResponse();
  try {
    const body = await request.json();
    const parsed = attributeDefinitionInputSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
    }

    const newId = body.id || `${parsed.data.categoryId}-${parsed.data.key}`;
    // Adding must never silently replace an existing attribute.
    if (!body.id && (await getDoc<AttributeDefinition>('attribute_definitions', newId))) {
      return NextResponse.json(
        { error: `This category already has an attribute with the key "${parsed.data.key}". Edit that one instead.` },
        { status: 409 }
      );
    }
    const timestamp = now();
    const attrDoc: AttributeDefinition = {
      ...parsed.data,
      id: newId,
      createdAt: timestamp,
      updatedAt: timestamp,
    };

    try {
      await putDoc('attribute_definitions', newId, attrDoc as unknown as Record<string, unknown>);
    } catch (error) {
      return writeFailureResponse('the attribute', error);
    }
    await appendAudit({
      who: user.email || 'admin',
      action: 'create',
      collection: 'attribute_definitions',
      docId: newId,
      after: attrDoc,
      timestamp,
    });
    try { revalidateTag('catalog'); } catch {}
    return NextResponse.json({ success: true, attribute: attrDoc });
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

    // Validated before merging, so no malformed field reaches the stored record.
    // The key and category cannot change: product specs are stored under the
    // key, so renaming it would orphan every product's value.
    const parsed = attributeDefinitionUpdateSchema.safeParse(rest);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
    }

    const timestamp = now();
    let before: AttributeDefinition | null;
    try {
      before = await getDoc<AttributeDefinition>('attribute_definitions', id);
      if (!before) return NextResponse.json({ error: 'Attribute not found' }, { status: 404 });
      await mergeDoc('attribute_definitions', id, { ...parsed.data, updatedAt: timestamp });
    } catch (error) {
      return writeFailureResponse('the attribute', error);
    }
    await appendAudit({
      who: user.email || 'admin',
      action: 'update',
      collection: 'attribute_definitions',
      docId: id,
      before,
      after: parsed.data,
      timestamp,
    });
    try { revalidateTag('catalog'); } catch {}
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

/**
 * Delete an attribute: DELETE /api/admin/attributes?id=<id>. Refused while a
 * compatibility rule checks this spec, since the rule would then compare a
 * field that no longer exists. Values already stored on products are kept
 * (harmless, and restored to use if the attribute is added back).
 */
export async function DELETE(request: NextRequest) {
  const user = await verifyAdminRequest(request);
  if (!user) return unauthorizedResponse();
  try {
    const id = request.nextUrl.searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'ID required' }, { status: 400 });

    let before: AttributeDefinition | null;
    try {
      before = await getDoc<AttributeDefinition>('attribute_definitions', id);
      if (!before) return NextResponse.json({ error: 'Attribute not found' }, { status: 404 });

      const field = `specs.${before.key}`;
      const rules = await listDocs<CompatibilityRule>('compatibility_rules');
      const usedBy = rules.filter((rule) =>
        rule.constraints?.some(
          (c) =>
            (c.sourceField === field && rule.sourceCategoryId === before!.categoryId) ||
            (c.targetField === field && rule.targetCategoryId === before!.categoryId)
        )
      );
      if (usedBy.length) {
        return NextResponse.json(
          {
            error: `"${before.label}" is used by ${usedBy.length} compatibility rule${usedBy.length === 1 ? '' : 's'}. Delete or change those rules first.`,
          },
          { status: 409 }
        );
      }

      await deleteDoc('attribute_definitions', id);
    } catch (error) {
      return writeFailureResponse('the attribute deletion', error);
    }
    await appendAudit({
      who: user.email || 'admin',
      action: 'delete',
      collection: 'attribute_definitions',
      docId: id,
      before,
      timestamp: now(),
    });
    try { revalidateTag('catalog'); } catch {}
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
