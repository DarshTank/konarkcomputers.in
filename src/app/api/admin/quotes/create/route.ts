import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { verifyAdminRequest, unauthorizedResponse } from '@/lib/auth/admin';
import { hsnSchema, quoteCustomerSchema } from '@/lib/db/schemas';
import { appendAudit } from '@/lib/db/store';
import { isSupabaseConfigured } from '@/lib/supabase/admin';
import { createQuote, QuoteError } from '@/lib/quotes/create-quote';

const qty = z.number().int().min(1).max(100);
const adminQuoteSchema = z.object({
  items: z
    .array(
      z.union([
        z.object({ productId: z.string().min(1), qty }),
        z.object({
          custom: z.object({
            name: z.string().trim().min(2).max(200),
            categoryId: z.string().max(100).optional(),
            unitPricePaise: z.number().int().min(1).max(1_000_000_000),
            gstRateBps: z.number().int().min(0).max(10000),
            hsnCode: hsnSchema,
            warrantyMonths: z.number().int().min(0).max(240),
          }),
          qty,
        }),
      ])
    )
    .min(1, 'Add at least one item')
    .max(50),
  customer: quoteCustomerSchema,
  /** What the customer sent, kept as a note only the shop sees. */
  message: z.string().max(20_000).optional(),
  sendEmail: z.boolean().default(false),
});

/** A quotation made by the shop from a customer's message. */
export async function POST(request: NextRequest) {
  try {
    const user = await verifyAdminRequest(request);
    if (!user) return unauthorizedResponse();

    const parsed = adminQuoteSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return NextResponse.json({ error: `Check the details: ${issue.path.join(' ')} - ${issue.message}` }, { status: 400 });
    }
    if (!isSupabaseConfigured()) {
      return NextResponse.json({ error: 'The database is not configured.' }, { status: 503 });
    }

    const { items, customer, message, sendEmail } = parsed.data;
    const who = user.email || 'admin';
    const { quote, emailSent } = await createQuote({
      items,
      customer,
      internalNotes: message?.trim() ? `Customer's message:\n${message.trim()}`.slice(0, 5000) : undefined,
      createdNote: 'Quote created in admin from a customer message.',
      createdBy: who,
      sendEmail,
    });
    await appendAudit({
      who,
      action: 'create',
      collection: 'quotes',
      docId: quote.id,
      after: { quoteNumber: quote.quoteNumber, items: quote.items.length, totalPaise: quote.totals.grandTotalPaise },
      timestamp: quote.createdAt,
    });

    return NextResponse.json({ success: true, emailSent, quoteNumber: quote.quoteNumber, publicToken: quote.publicToken, warnings: quote.warnings });
  } catch (error) {
    if (error instanceof QuoteError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('[admin/quotes/create] failed:', error);
    return NextResponse.json({ error: 'The quotation could not be created. Please try again.' }, { status: 500 });
  }
}
