import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { quoteSubmissionSchema } from '@/lib/db/schemas';
import { callRpc, getDocs, listDocs } from '@/lib/db/store';
import { isSupabaseConfigured } from '@/lib/supabase/admin';
import type {
  Quote,
  QuoteItemSnapshot,
  Product,
  Category,
  AttributeDefinition,
  CompatibilityRule,
  ServiceItem,
} from '@/lib/db/types';
import { calculateAdminPricing, calculateEstimate } from '@/lib/pricing/calculator';
import { resolveAppliedServices } from '@/lib/pricing/applied-services';
import {
  validateCartConflicts,
} from '@/lib/compat/engine';
import { generateQuotePdf } from '@/lib/pdf/quote-pdf';
import { sendQuoteEmail } from '@/lib/mailer';
import { shopYear } from '@/lib/shop-date';
import { isQuoteEnabled, getCompanySettings, getTaxSettings } from '@/lib/db/settings';
import { saveQuote } from '@/lib/db/quotes';
import { checkSharedRateLimit, rateLimitKey, QUOTE_API_POLICY } from '@/lib/rate-limit';
import { getBrandVisibilityFilter, getCachedCompatConfig, getCatalogSnapshot } from '@/lib/db/catalog';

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

    // Load tax & company settings
    const [taxSettings, companySettings, catalogSnapshot] = await Promise.all([
      getTaxSettings(),
      getCompanySettings(),
      getCatalogSnapshot().catch(() => ({ catalogVersion: 'unknown' })),
    ]);

    // Fetch products by IDs
    let productsById: Map<string, Product>;
    try {
      const found = await getDocs<Product>('products', [...new Set(submission.items.map((item) => item.productId))]);
      productsById = new Map(found.map((product) => [product.id, product]));
    } catch (e) {
      console.error('Failed to load quoted products:', e);
      return NextResponse.json(
        { error: 'Quotation service is temporarily unavailable. Please try again shortly.' },
        { status: 503 }
      );
    }

    // Products of a brand hidden in the admin cannot be quoted.
    const brandVisible = await getBrandVisibilityFilter();
    const productSnapshots: Product[] = [];
    for (const item of submission.items) {
      const product = productsById.get(item.productId);

      // The same products the catalogue offers: an id alone must not get a price
      // for one that is hidden, unpublished or not priced yet.
      if (
        !product ||
        !product.isActive ||
        product.isPublished !== true ||
        product.pricing.priceSet === false ||
        !(product.pricing.pricePaise > 0) ||
        !brandVisible(product)
      ) {
        return NextResponse.json(
          { error: `Product ${item.productId} is no longer available.` },
          { status: 400 }
        );
      }

      productSnapshots.push(product);
    }

    // Fetch Categories, Attributes, Rules for server-side compat verification
    let categories: Category[] = [];
    let attributes: AttributeDefinition[] = [];
    let rules: CompatibilityRule[] = [];

    try {
      // Cached; product prices above are still read fresh from the database.
      ({ categories, attributes, rules } = await getCachedCompatConfig());
    } catch (e) {
      console.error('Error fetching compatibility configuration:', e);
      return NextResponse.json(
        { error: 'Quotation service is temporarily unavailable because catalog configuration could not be loaded.' },
        { status: 503 }
      );
    }

    // Run Server-Side Compatibility Check
    const compatCart = productSnapshots.map((p, idx) => ({
      product: {
        id: p.id,
        name: p.name,
        categoryId: p.categoryId,
        brandId: p.brandId,
        brandName: p.brandId,
        specs: p.specs,
        compat: p.compat,
        condition: p.condition,
      },
      qty: submission.items[idx].qty,
    }));

    const cartConflictResult = validateCartConflicts(compatCart, categories, attributes, rules);
    const warnings: string[] = [...cartConflictResult.warnings];

    // Priced from the database (client prices are ignored). This estimate, for
    // hardware before GST, is the only price the customer is given.
    const pricedItems = productSnapshots.map((p, idx) => ({
      qty: submission.items[idx].qty,
      pricing: p.pricing,
    }));
    const estimate = calculateEstimate(pricedItems, taxSettings.roundOff);

    // Services only feed the admin's final price, and only when they apply: a
    // complete PC needs assembly, a keyboard on its own does not.
    let serviceSnapshots: ServiceItem[] = [];
    try {
      serviceSnapshots = resolveAppliedServices(
        await listDocs<ServiceItem>('services', { eq: { is_active: true } }),
        productSnapshots.map((p) => p.categoryId)
      );
    } catch (e) {
      // Fail rather than store a final price that silently misses a service.
      console.error('Failed to load service charges:', e);
      return NextResponse.json(
        { error: 'Quotation service is temporarily unavailable because service charges could not be loaded.' },
        { status: 503 }
      );
    }

    const adminPricing = calculateAdminPricing(pricedItems, serviceSnapshots, {
      isSameState: (taxSettings.shopStateCode || 24) === submission.customer.stateCode,
      roundOff: taxSettings.roundOff,
    });

    // Build frozen item snapshots
    const itemsSnapshot: QuoteItemSnapshot[] = estimate.lines.map((line, idx) => {
      const prod = productSnapshots[idx];
      const cat = categories.find((c) => c.id === prod.categoryId);
      const specsSummary = Object.entries(prod.specs)
        .slice(0, 3)
        .map(([k, v]) => `${k}: ${v}`)
        .join(' | ');

      const primaryImage = prod.images?.find((img) => img.isPrimary) || prod.images?.[0];
      const imageUrl = primaryImage?.url || '';

      return {
        productId: prod.id,
        sku: prod.sku,
        name: prod.name,
        imageUrl,
        categoryId: prod.categoryId,
        categoryName: cat?.name || prod.categoryId,
        brandName: prod.brandId,
        specsSummary,
        condition: prod.condition,
        warrantyMonths: prod.warrantyMonths,
        qty: line.qty,
        unitPricePaise: line.unitPricePaise,
        priceIncludesGst: false,
        gstRateBps: prod.pricing.gstRateBps,
        hsnCode: prod.pricing.hsnCode,
        taxablePaise: line.lineTotalPaise,
        cgstPaise: 0,
        sgstPaise: 0,
        igstPaise: 0,
        lineTotalPaise: line.lineTotalPaise,
      };
    });

    // Generate Quote Number: KQ-{YYYY}-{0001}
    const currentYear = shopYear();
    // Atomic and gap-free per year (see supabase/migrations). Never invent a
    // number on failure: quote numbers are unique, and a guess could collide.
    let quoteNumber: string;
    try {
      quoteNumber = await callRpc<string>('next_quote_number', { p_year: currentYear });
    } catch (e) {
      console.error('Could not allocate a quote number:', e);
      return NextResponse.json(
        { error: 'Quotation service is temporarily unavailable. Please try again shortly.' },
        { status: 503 }
      );
    }

    const publicToken = crypto.randomBytes(24).toString('hex');
    const nowSec = Math.floor(Date.now() / 1000);
    const validityDays = taxSettings.quoteValidityDays || 7;
    const validUntilSec = nowSec + validityDays * 24 * 60 * 60;
    const overBudget = submission.budgetPaise !== undefined &&
      estimate.grandTotalPaise > submission.budgetPaise;
    const selectedSwaps = (submission.selectedSwaps || []).map((swap) => ({
      ...swap,
      selectedAt: { seconds: nowSec, nanoseconds: 0 },
    }));

    const quoteDoc: Quote = {
      id: crypto.randomUUID(),
      quoteNumber,
      publicToken,
      status: 'new',
      customer: {
        name: submission.customer.name,
        phone: submission.customer.phone,
        email: submission.customer.email || undefined,
        city: submission.customer.city || undefined,
        stateCode: submission.customer.stateCode,
        stateName: submission.customer.stateName,
        company: submission.customer.company || undefined,
        gstin: submission.customer.gstin || undefined,
      },
      items: itemsSnapshot,
      pricingBasis: 'hardware-only',
      adminPricing,
      taxSnapshot: taxSettings,
      companySnapshot: companySettings,
      totals: {
        subtotalPaise: estimate.subtotalPaise,
        taxablePaise: estimate.subtotalPaise,
        cgstPaise: 0,
        sgstPaise: 0,
        igstPaise: 0,
        roundOffPaise: estimate.roundOffPaise,
        grandTotalPaise: estimate.grandTotalPaise,
      },
      deviceContext: submission.deviceContext,
      catalogVersion: catalogSnapshot.catalogVersion,
      selectedSwaps,
      buildContext: submission.budgetPaise !== undefined ? {
        platform: submission.platform || 'intel',
        budgetPaise: submission.budgetPaise,
        profileId: submission.profileId,
        baseBuildTotalPaise: estimate.grandTotalPaise,
        overBudget,
        catalogVersion: catalogSnapshot.catalogVersion,
        selectedSwaps,
      } : undefined,
      warnings,
      validUntil: { seconds: validUntilSec, nanoseconds: 0 },
      notes: submission.notes || undefined,
      createdAt: { seconds: nowSec, nanoseconds: 0 },
      statusHistory: [
        {
          status: 'new',
          timestamp: { seconds: nowSec, nanoseconds: 0 },
          note: 'Quote created via customer website.',
        },
      ],
    };

    // Save before replying: the customer gets a link to this quote.
    await saveQuote(quoteDoc);

    // Awaited, not fire-and-forget: a serverless function is frozen the moment it
    // responds, so a detached send is killed mid-SMTP-handshake and the customer never
    // gets the PDF. The quote is already saved, so a send failure only costs the email.
    let emailSent = false;
    if (submission.customer.email) {
      try {
        const pdfBytes = await generateQuotePdf(quoteDoc);
        emailSent = await sendQuoteEmail({
          quote: quoteDoc,
          pdfBuffer: pdfBytes,
          recipientEmail: submission.customer.email,
        });
      } catch (err) {
        console.error('Quote PDF/email delivery failed:', err);
      }
    }

    return NextResponse.json({
      success: true,
      emailSent,
      quoteNumber: quoteDoc.quoteNumber,
      publicToken: quoteDoc.publicToken,
      quoteId: quoteDoc.id,
    });
  } catch (error) {
    console.error('API /api/quotes POST error:', error);
    return NextResponse.json(
      { error: 'Internal server error processing quote' },
      { status: 500 }
    );
  }
}
