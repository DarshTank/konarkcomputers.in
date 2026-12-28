import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminRequest, unauthorizedResponse } from '@/lib/auth/admin';
import type { Quote, QuoteStatus } from '@/lib/db/types';
import { deleteQuote, listQuotes, updateQuote } from '@/lib/db/quotes';

const QUOTE_STATUSES: QuoteStatus[] = ['new', 'contacted', 'converted', 'expired', 'cancelled'];
/** The admin list never holds more than this many quotes. */
const MAX_BULK = 100;
const BULK_CONCURRENCY = 10;

export async function GET(request: NextRequest) {
  try {
    const user = await verifyAdminRequest(request);
    if (!user) return unauthorizedResponse();
    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status');

    let quotes: Quote[] = await listQuotes(100);

    if (status && status !== 'all') {
      quotes = quotes.filter((q) => q.status === status);
    }

    return NextResponse.json({ quotes });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

/** Bulk actions: { operation: 'status', status, ids } or { operation: 'delete', ids }. */
export async function POST(request: NextRequest) {
  try {
    const user = await verifyAdminRequest(request);
    if (!user) return unauthorizedResponse();
    const { operation, status, ids: rawIds } = await request.json();

    const ids: string[] = Array.isArray(rawIds)
      ? [...new Set(rawIds.filter((id): id is string => typeof id === 'string' && id !== ''))]
      : [];
    if (!ids.length || ids.length > MAX_BULK) {
      return NextResponse.json({ error: `Select between 1 and ${MAX_BULK} quotations.` }, { status: 400 });
    }
    const isDelete = operation === 'delete';
    if (!isDelete && !(operation === 'status' && QUOTE_STATUSES.includes(status))) {
      return NextResponse.json({ error: 'A valid bulk operation is required.' }, { status: 400 });
    }

    // One by one through the same functions as single edits, so every quote gets
    // its own status history and audit entry, and one failure stops no others.
    const who = user.email || 'admin';
    let failed = 0;
    for (let i = 0; i < ids.length; i += BULK_CONCURRENCY) {
      const results = await Promise.allSettled(
        ids.slice(i, i + BULK_CONCURRENCY).map((id) =>
          isDelete ? deleteQuote(id, who) : updateQuote(id, { status }, who)
        )
      );
      for (const result of results) {
        if (result.status === 'rejected') console.error('[admin/quotes] bulk item failed:', result.reason);
        if (result.status === 'rejected' || !result.value) failed++;
      }
    }
    return NextResponse.json({ success: failed === 0, done: ids.length - failed, failed });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const user = await verifyAdminRequest(request);
    if (!user) return unauthorizedResponse();
    const id = request.nextUrl.searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'ID required' }, { status: 400 });

    if (!(await deleteQuote(id, user.email || 'admin'))) {
      return NextResponse.json({ error: 'Quotation not found' }, { status: 404 });
    }
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const user = await verifyAdminRequest(request);
    if (!user) return unauthorizedResponse();
    const body = await request.json();
    const { id, status, internalNotes } = body;

    if (!id) return NextResponse.json({ error: 'ID required' }, { status: 400 });
    if (status !== undefined && !QUOTE_STATUSES.includes(status)) {
      return NextResponse.json({ error: 'Unknown quotation status' }, { status: 400 });
    }
    if (internalNotes !== undefined && (typeof internalNotes !== 'string' || internalNotes.length > 5000)) {
      return NextResponse.json({ error: 'Notes must be text of at most 5000 characters' }, { status: 400 });
    }

    const updated = await updateQuote(
      id,
      { status, internalNotes },
      user?.email || 'admin'
    );

    if (!updated) {
      return NextResponse.json({ error: 'Quotation not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true, quote: updated });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
