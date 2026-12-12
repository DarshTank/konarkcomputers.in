import { NextRequest, NextResponse } from 'next/server';
import { revalidateTag } from 'next/cache';
import { listDocs, putDoc } from '@/lib/db/store';
import { readFailureResponse, writeFailureResponse } from '@/lib/db/responses';
import { verifyAdminRequest, unauthorizedResponse } from '@/lib/auth/admin';
import { brandInputSchema } from '@/lib/db/schemas';
import type { Brand } from '@/lib/db/types';

export async function GET(request: NextRequest) {
  const user = await verifyAdminRequest(request);
  if (!user) return unauthorizedResponse();
  try {
    return NextResponse.json({ brands: await listDocs<Brand>('brands') });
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
    try { revalidateTag('catalog'); } catch {}
    return NextResponse.json({ success: true, brand: brandDoc });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
