import { NextRequest, NextResponse } from 'next/server';
import { revalidateTag } from 'next/cache';
import { appendAudit, deleteDoc, getDoc, listDocs, mergeDoc, putDoc } from '@/lib/db/store';
import { readFailureResponse, writeFailureResponse } from '@/lib/db/responses';
import { verifyAdminRequest, unauthorizedResponse } from '@/lib/auth/admin';
import { serviceItemInputSchema, serviceItemUpdateSchema } from '@/lib/db/schemas';
import type { ServiceItem } from '@/lib/db/types';

const now = () => ({ seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 });

export async function GET(request: NextRequest) {
  const user = await verifyAdminRequest(request);
  if (!user) return unauthorizedResponse();
  try {
    return NextResponse.json({ services: await listDocs<ServiceItem>('services') });
  } catch (error) {
    return readFailureResponse('services', error);
  }
}

export async function POST(request: NextRequest) {
  const user = await verifyAdminRequest(request);
  if (!user) return unauthorizedResponse();
  try {
    const body = await request.json();
    // Validated, so a 0% GST rate stays 0% and a bad SAC code is refused
    // (it used to fall back to 18% / be stored as typed).
    const parsed = serviceItemInputSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
    }
    const newId = body.id || `srv-${Date.now()}`;
    const timestamp = now();
    const srvDoc: ServiceItem = { ...parsed.data, id: newId, createdAt: timestamp, updatedAt: timestamp };

    try {
      await putDoc('services', newId, srvDoc as unknown as Record<string, unknown>);
    } catch (error) {
      return writeFailureResponse('the service', error);
    }
    await appendAudit({ who: user.email || 'admin', action: 'create', collection: 'services', docId: newId, after: srvDoc, timestamp });
    try { revalidateTag('catalog'); } catch {}
    return NextResponse.json({ success: true, service: srvDoc });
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

    const parsed = serviceItemUpdateSchema.safeParse(rest);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
    }
    const timestamp = now();
    let before: ServiceItem | null;
    try {
      before = await getDoc<ServiceItem>('services', id);
      if (!before) return NextResponse.json({ error: 'Service not found' }, { status: 404 });
      await mergeDoc('services', id, { ...parsed.data, updatedAt: timestamp });
    } catch (error) {
      return writeFailureResponse('the service', error);
    }
    await appendAudit({ who: user.email || 'admin', action: 'update', collection: 'services', docId: id, before, after: parsed.data, timestamp });
    try { revalidateTag('catalog'); } catch {}
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

/**
 * Delete a service: DELETE /api/admin/services?id=<id>. Quotations already
 * issued keep their own copy of the charge, so deleting is safe for them.
 */
export async function DELETE(request: NextRequest) {
  const user = await verifyAdminRequest(request);
  if (!user) return unauthorizedResponse();
  try {
    const id = request.nextUrl.searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'ID required' }, { status: 400 });

    let before: ServiceItem | null;
    try {
      before = await getDoc<ServiceItem>('services', id);
      if (!before) return NextResponse.json({ error: 'Service not found' }, { status: 404 });
      await deleteDoc('services', id);
    } catch (error) {
      return writeFailureResponse('the service deletion', error);
    }
    await appendAudit({ who: user.email || 'admin', action: 'delete', collection: 'services', docId: id, before, timestamp: now() });
    try { revalidateTag('catalog'); } catch {}
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
