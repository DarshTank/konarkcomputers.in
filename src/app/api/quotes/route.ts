import { NextRequest, NextResponse } from 'next/server';
import { quoteSubmissionSchema } from '@/lib/db/schemas';
import { isSupabaseConfigured } from '@/lib/supabase/admin';
import { isQuoteEnabled } from '@/lib/db/settings';
import { checkSharedRateLimit, rateLimitKey, QUOTE_API_POLICY } from '@/lib/rate-limit';
import { createQuote, QuoteError } from '@/lib/quotes/create-quote';

export async function POST(request: NextRequest) {
  try {
    const isEnabled = await isQuoteEnabled();
    if (!isEnabled) {
      return NextResponse.json(
        { error: 'Quotation system is currently disabled by administrator.' },
        { status: 403 }
      );
    }

    const limited = await checkSharedRateLimit(rateLimitKey(request, 'quote'), QUOTE_API_POLICY);
    if (!limited.allowed) {
      return NextResponse.json(
        { error: 'Too many quote requests. Please wait a few minutes before trying again.' },
        { status: 429, headers: { 'Retry-After': String(Math.ceil((limited.resetAt - Date.now()) / 1000)) } }
      );
    }

    const body = await request.json();
    const parseResult = quoteSubmissionSchema.safeParse(body);

    if (!parseResult.success) {
      return NextResponse.json(
        { error: 'Invalid submission data', details: parseResult.error.flatten() },
        { status: 400 }
      );
    }

    const submission = parseResult.data;

    // Check honeypot
    if (submission.honeypot && submission.honeypot.length > 0) {
      return NextResponse.json({ error: 'Bot detected' }, { status: 400 });
    }

    // Quotes require the live catalog.
    if (!isSupabaseConfigured()) {
      return NextResponse.json(
        { error: 'Quotation service is temporarily unavailable because the catalog database is not configured.' },
        { status: 503 }
      );
    }

    const { items, customer, deviceContext, budgetPaise, platform, profileId, selectedSwaps, notes } = submission;
    const { quote, emailSent } = await createQuote({
      items,
      customer,
      deviceContext,
      budgetPaise,
      platform,
      profileId,
      selectedSwaps,
      notes,
      createdNote: 'Quote created via customer website.',
      sendEmail: true,
    });

    return NextResponse.json({
      success: true,
      emailSent,
      quoteNumber: quote.quoteNumber,
      publicToken: quote.publicToken,
      quoteId: quote.id,
    });
  } catch (error) {
    if (error instanceof QuoteError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('API /api/quotes POST error:', error);
    return NextResponse.json(
      { error: 'Internal server error processing quote' },
      { status: 500 }
    );
  }
}
