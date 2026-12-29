import crypto from 'crypto';
import { callRpc, getDocs, listDocs } from '@/lib/db/store';
import type {
  AttributeDefinition,
  Category,
  CompatibilityRule,
  Product,
  Quote,
  QuoteCustomer,
  QuoteItemSnapshot,
  ServiceItem,
} from '@/lib/db/types';
import type { QuoteSubmissionInput } from '@/lib/db/schemas';
import { calculateAdminPricing, calculateEstimate, type PricedProduct } from '@/lib/pricing/calculator';
import { resolveAppliedServices } from '@/lib/pricing/applied-services';
import { validateCartConflicts } from '@/lib/compat/engine';
import { generateQuotePdf } from '@/lib/pdf/quote-pdf';
import { sendQuoteEmail } from '@/lib/mailer';
import { shopYear } from '@/lib/shop-date';
import { getCompanySettings, getTaxSettings } from '@/lib/db/settings';
import { saveQuote } from '@/lib/db/quotes';
import { getBrandVisibilityFilter, getCachedCompatConfig, getCatalogSnapshot } from '@/lib/db/catalog';

/** A reason the quotation could not be made, worded for the person asking. */
export class QuoteError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/** Something the shop does not list, typed in by the admin for one quotation. */
export interface CustomQuoteItem {
  name: string;
  /** A catalogue category, when one fits; decides the picture and the services. */
  categoryId?: string;
  /** Before GST. */
  unitPricePaise: number;
  gstRateBps: number;
  hsnCode: string;
  warrantyMonths: number;
}

export type QuoteLineInput = { qty: number } & ({ productId: string; custom?: undefined } | { custom: CustomQuoteItem });

export interface QuoteInput
  extends Pick<QuoteSubmissionInput, 'customer' | 'deviceContext' | 'budgetPaise' | 'platform' | 'profileId' | 'selectedSwaps' | 'notes'> {
  items: QuoteLineInput[];
  internalNotes?: string;
  /** First line of the quote's history. */
  createdNote: string;
  createdBy?: string;
  /** Sends the PDF to customer.email. */
  sendEmail: boolean;
}

type QuotedLine = { product: Product; custom?: undefined } | { custom: CustomQuoteItem; product?: undefined };

/**
 * Prices, numbers and saves a quotation. Used by the customer website and the
 * admin panel, so both make the same kind of quote. Prices of listed products
 * always come from the database. Throws QuoteError when it cannot be made.
 */
export async function createQuote(input: QuoteInput): Promise<{ quote: Quote; emailSent: boolean }> {
  const [taxSettings, companySettings, catalogSnapshot] = await Promise.all([
    getTaxSettings(),
    getCompanySettings(),
    getCatalogSnapshot().catch(() => ({ catalogVersion: 'unknown' })),
  ]);

  const ids = [...new Set(input.items.flatMap((item) => (item.custom ? [] : [item.productId])))];
  let productsById = new Map<string, Product>();
  try {
    if (ids.length > 0) productsById = new Map((await getDocs<Product>('products', ids)).map((product) => [product.id, product]));
  } catch (e) {
    console.error('Failed to load quoted products:', e);
    throw new QuoteError('Quotation service is temporarily unavailable. Please try again shortly.', 503);
  }

  // Products of a brand hidden in the admin cannot be quoted.
  const brandVisible = await getBrandVisibilityFilter();
  const lines = input.items.map((item): QuotedLine => {
    if (item.custom) return { custom: item.custom };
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
      throw new QuoteError(`Product ${item.productId} is no longer available.`, 400);
    }
    return { product };
  });

  let categories: Category[] = [];
  let attributes: AttributeDefinition[] = [];
  let rules: CompatibilityRule[] = [];
  try {
    // Cached; product prices above are still read fresh from the database.
    ({ categories, attributes, rules } = await getCachedCompatConfig());
  } catch (e) {
    console.error('Error fetching compatibility configuration:', e);
    throw new QuoteError('Quotation service is temporarily unavailable because catalog configuration could not be loaded.', 503);
  }

  // Items typed in by hand have no specs, so only listed products are checked.
  const compatCart = lines.flatMap(({ product: p }, idx) => (p ? [{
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
    qty: input.items[idx].qty,
  }] : []));
  const { warnings } = validateCartConflicts(compatCart, categories, attributes, rules);

  // This estimate, for hardware before GST, is the only price the customer is given.
  const pricedItems = lines.map((line, idx): { qty: number; pricing: PricedProduct } => ({
    qty: input.items[idx].qty,
    pricing: line.product
      ? line.product.pricing
      : { pricePaise: line.custom.unitPricePaise, priceIncludesGst: false, gstRateBps: line.custom.gstRateBps },
  }));
  const estimate = calculateEstimate(pricedItems, taxSettings.roundOff);

  // Services only feed the admin's final price, and only when they apply: a
  // complete PC needs assembly, a keyboard on its own does not.
  let services: ServiceItem[] = [];
  try {
    services = resolveAppliedServices(
      await listDocs<ServiceItem>('services', { eq: { is_active: true } }),
      lines.map((line) => (line.product ? line.product.categoryId : line.custom.categoryId ?? ''))
    );
  } catch (e) {
    // Fail rather than store a final price that silently misses a service.
    console.error('Failed to load service charges:', e);
    throw new QuoteError('Quotation service is temporarily unavailable because service charges could not be loaded.', 503);
  }

  const adminPricing = calculateAdminPricing(pricedItems, services, {
    isSameState: (taxSettings.shopStateCode || 24) === input.customer.stateCode,
    roundOff: taxSettings.roundOff,
  });

  const categoryName = (id: string) => categories.find((c) => c.id === id)?.name || id;
  const items: QuoteItemSnapshot[] = estimate.lines.map((line, idx) => {
    const { product, custom } = lines[idx];
    const amounts = {
      qty: line.qty,
      unitPricePaise: line.unitPricePaise,
      priceIncludesGst: false,
      taxablePaise: line.lineTotalPaise,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      lineTotalPaise: line.lineTotalPaise,
    };
    if (custom) {
      return {
        productId: `custom-${idx + 1}`,
        sku: '',
        name: custom.name,
        imageUrl: '',
        ...(custom.categoryId ? { categoryId: custom.categoryId } : {}),
        categoryName: custom.categoryId ? categoryName(custom.categoryId) : 'Other',
        brandName: '',
        specsSummary: '',
        condition: 'new',
        warrantyMonths: custom.warrantyMonths,
        gstRateBps: custom.gstRateBps,
        hsnCode: custom.hsnCode,
        ...amounts,
      };
    }
    const primaryImage = product!.images?.find((img) => img.isPrimary) || product!.images?.[0];
    return {
      productId: product!.id,
      sku: product!.sku,
      name: product!.name,
      imageUrl: primaryImage?.url || '',
      categoryId: product!.categoryId,
      categoryName: categoryName(product!.categoryId),
      brandName: product!.brandId,
      specsSummary: Object.entries(product!.specs)
        .slice(0, 3)
        .map(([k, v]) => `${k}: ${v}`)
        .join(' | '),
      condition: product!.condition,
      warrantyMonths: product!.warrantyMonths,
      gstRateBps: product!.pricing.gstRateBps,
      hsnCode: product!.pricing.hsnCode,
      ...amounts,
    };
  });

  // KQ-{YYYY}-{0001}: atomic and gap-free per year (see supabase/migrations).
  // Never invent a number on failure: quote numbers are unique, and a guess
  // could collide.
  let quoteNumber: string;
  try {
    quoteNumber = await callRpc<string>('next_quote_number', { p_year: shopYear() });
  } catch (e) {
    console.error('Could not allocate a quote number:', e);
    throw new QuoteError('Quotation service is temporarily unavailable. Please try again shortly.', 503);
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const now = { seconds: nowSec, nanoseconds: 0 };
  const validityDays = taxSettings.quoteValidityDays || 7;
  const selectedSwaps = (input.selectedSwaps || []).map((swap) => ({ ...swap, selectedAt: now }));

  const { name, phone, email, city, stateCode, stateName, company, gstin } = input.customer;
  const customer: QuoteCustomer = {
    name,
    phone,
    email: email || undefined,
    city: city || undefined,
    stateCode,
    stateName,
    company: company || undefined,
    gstin: gstin || undefined,
  };

  const quote: Quote = {
    id: crypto.randomUUID(),
    quoteNumber,
    publicToken: crypto.randomBytes(24).toString('hex'),
    status: 'new',
    customer,
    items,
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
    deviceContext: input.deviceContext,
    catalogVersion: catalogSnapshot.catalogVersion,
    selectedSwaps,
    buildContext: input.budgetPaise !== undefined ? {
      platform: input.platform || 'intel',
      budgetPaise: input.budgetPaise,
      profileId: input.profileId,
      baseBuildTotalPaise: estimate.grandTotalPaise,
      overBudget: estimate.grandTotalPaise > input.budgetPaise,
      catalogVersion: catalogSnapshot.catalogVersion,
      selectedSwaps,
    } : undefined,
    warnings,
    validUntil: { seconds: nowSec + validityDays * 24 * 60 * 60, nanoseconds: 0 },
    notes: input.notes || undefined,
    ...(input.internalNotes ? { internalNotes: input.internalNotes } : {}),
    createdAt: now,
    statusHistory: [
      { status: 'new', timestamp: now, ...(input.createdBy ? { changedBy: input.createdBy } : {}), note: input.createdNote },
    ],
  };

  // Save before replying: the customer gets a link to this quote.
  await saveQuote(quote);

  // Awaited, not fire-and-forget: a serverless function is frozen the moment it
  // responds, so a detached send is killed mid-SMTP-handshake and the customer never
  // gets the PDF. The quote is already saved, so a send failure only costs the email.
  let emailSent = false;
  if (input.sendEmail && customer.email) {
    try {
      const pdfBuffer = await generateQuotePdf(quote);
      emailSent = await sendQuoteEmail({ quote, pdfBuffer, recipientEmail: customer.email });
    } catch (err) {
      console.error('Quote PDF/email delivery failed:', err);
    }
  }
  return { quote, emailSent };
}
