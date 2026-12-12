import { NextRequest, NextResponse } from 'next/server';
import { revalidateTag } from 'next/cache';
import { listDocs, mergeDoc, putDoc } from '@/lib/db/store';
import { readFailureResponse, writeFailureResponse } from '@/lib/db/responses';
import { verifyAdminRequest, unauthorizedResponse } from '@/lib/auth/admin';
import type { ServiceItem } from '@/lib/db/types';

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
    const newId = body.id || `srv-${Date.now()}`;
    const nowSec = Math.floor(Date.now() / 1000);

    const srvDoc: ServiceItem = {
      id: newId,
      name: body.name,
      sacCode: body.sacCode || '998713',
      pricePaise: Number(body.pricePaise) || 0,
      priceIncludesGst: body.priceIncludesGst ?? true,
      gstRateBps: Number(body.gstRateBps) || 1800,
      isActive: body.isActive ?? true,
      createdAt: { seconds: nowSec, nanoseconds: 0 },
      updatedAt: { seconds: nowSec, nanoseconds: 0 },
    };

    try {
      await putDoc('services', newId, srvDoc as unknown as Record<string, unknown>);
    } catch (error) {
      return writeFailureResponse('the service', error);
    }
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

    try {
      await mergeDoc('services', id, rest);
    } catch (error) {
      return writeFailureResponse('the service', error);
    }
    try { revalidateTag('catalog'); } catch {}
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
