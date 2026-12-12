import { NextRequest, NextResponse } from 'next/server';
import { revalidateTag } from 'next/cache';
import { listDocs, mergeDoc, putDoc } from '@/lib/db/store';
import { readFailureResponse, writeFailureResponse } from '@/lib/db/responses';
import { verifyAdminRequest, unauthorizedResponse } from '@/lib/auth/admin';
import { attributeDefinitionInputSchema } from '@/lib/db/schemas';
import type { AttributeDefinition } from '@/lib/db/types';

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
    const nowSec = Math.floor(Date.now() / 1000);
    const attrDoc: AttributeDefinition = {
      ...parsed.data,
      id: newId,
      createdAt: { seconds: nowSec, nanoseconds: 0 },
      updatedAt: { seconds: nowSec, nanoseconds: 0 },
    };

    try {
      await putDoc('attribute_definitions', newId, attrDoc as unknown as Record<string, unknown>);
    } catch (error) {
      return writeFailureResponse('the attribute', error);
    }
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

    try {
      await mergeDoc('attribute_definitions', id, rest);
    } catch (error) {
      return writeFailureResponse('the attribute', error);
    }
    try { revalidateTag('catalog'); } catch {}
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
