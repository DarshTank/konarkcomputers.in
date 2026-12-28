// Quotation pricing — server-authoritative
//
// Two figures, never mixed:
//   calculateEstimate      what the customer sees: hardware only, before GST.
//   calculateAdminPricing  shop reference: hardware + GST + applicable services.
//
// All money in INTEGER PAISE (1 rupee = 100 paise). NEVER use floats for money.
// GST rates in basis points (BPS): 1800 = 18%

import type { ProductPricing, QuoteAdminPricing, ServiceItem } from '../db/types';

export interface LineItem {
  productId: string;
  qty: number;
  unitPricePaise: number;
  priceIncludesGst: boolean;
  gstRateBps: number;
  hsnCode: string;
}

export interface CalculatedLine {
  productId: string;
  qty: number;
  unitPricePaise: number;
  priceIncludesGst: boolean;
  gstRateBps: number;
  hsnCode: string;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  lineTotalPaise: number;
}

/** The pricing fields of a catalog product that decide its price. */
export type PricedProduct = Pick<ProductPricing, 'pricePaise' | 'priceIncludesGst' | 'gstRateBps'>;

export interface EstimateItem {
  qty: number;
  pricing: PricedProduct;
}

export interface EstimateLine {
  qty: number;
  /** Before GST. */
  unitPricePaise: number;
  /** Before GST: always exactly unit price x qty. */
  lineTotalPaise: number;
}

/** Hardware only, before GST and without service charges. */
export interface EstimateTotals {
  lines: EstimateLine[];
  subtotalPaise: number;
  roundOffPaise: number;
  grandTotalPaise: number;
}

/**
 * Calculate GST for a single line item.
 *
 * If price INCLUDES GST (inclusive):
 *   taxable = round(price * qty * 10000 / (10000 + rateBps))
 *   gst = (price * qty) - taxable
 *
 * If price EXCLUDES GST (exclusive):
 *   taxable = price * qty
 *   gst = round(taxable * rateBps / 10000)
 *
 * Same state: CGST = SGST = gst/2 (round CGST down, SGST = gst - CGST)
 * Different state: IGST = gst
 */
export function calculateLine(
  item: LineItem,
  isSameState: boolean
): CalculatedLine {
  const lineAmount = item.unitPricePaise * item.qty;

  let taxablePaise: number;
  let gstPaise: number;

  if (item.priceIncludesGst) {
    // Inclusive: extract tax from the price
    // taxable = lineAmount * 10000 / (10000 + rateBps)
    taxablePaise = Math.round((lineAmount * 10000) / (10000 + item.gstRateBps));
    gstPaise = lineAmount - taxablePaise;
  } else {
    // Exclusive: add tax on top
    taxablePaise = lineAmount;
    gstPaise = Math.round((taxablePaise * item.gstRateBps) / 10000);
  }

  let cgstPaise = 0;
  let sgstPaise = 0;
  let igstPaise = 0;

  if (isSameState) {
    // Split equally: CGST + SGST
    cgstPaise = Math.floor(gstPaise / 2);
    sgstPaise = gstPaise - cgstPaise; // ensures cgst + sgst = gst exactly
  } else {
    // Interstate: full IGST
    igstPaise = gstPaise;
  }

  // Line total is always the amount the customer pays
  const lineTotalPaise = taxablePaise + gstPaise;

  return {
    productId: item.productId,
    qty: item.qty,
    unitPricePaise: item.unitPricePaise,
    priceIncludesGst: item.priceIncludesGst,
    gstRateBps: item.gstRateBps,
    hsnCode: item.hsnCode,
    taxablePaise,
    cgstPaise,
    sgstPaise,
    igstPaise,
    lineTotalPaise,
  };
}

/** Adjustment that brings an amount to the nearest whole rupee (50 paise rounds down). */
function roundOffFor(paise: number, enabled: boolean): number {
  const remainder = paise % 100;
  if (!enabled || remainder === 0) return 0;
  return remainder <= 50 ? -remainder : 100 - remainder;
}

/** A product's price before GST, whichever way the catalog stores it. */
export function hardwarePricePaise(pricing: PricedProduct): number {
  return pricing.priceIncludesGst
    ? Math.round((pricing.pricePaise * 10000) / (10000 + pricing.gstRateBps))
    : pricing.pricePaise;
}

/**
 * Cost price + profit = the selling price before GST. With `roundUp` it goes up
 * to the next full rupee; a price that is already a full rupee stays the same.
 */
export function sellingPricePaise(costPaise: number, profitBps: number, roundUp = false): number {
  const pricePaise = costPaise + Math.round((costPaise * profitBps) / 10000);
  return roundUp ? Math.ceil(pricePaise / 100) * 100 : pricePaise;
}

/**
 * Pricing the way the catalog keeps it: before GST, with the cost price and
 * profit that make up the price. When those are missing, or the price was
 * changed without them, the price itself is the cost and the profit is 0%.
 */
export function catalogPricing<T extends PricedProduct & Pick<ProductPricing, 'costPaise' | 'profitBps' | 'roundUp'>>(
  pricing: T
): T & { costPaise: number; profitBps: number; roundUp: boolean } {
  const pricePaise = hardwarePricePaise(pricing);
  const { costPaise = pricePaise, profitBps = 0, roundUp = false } = pricing;
  const agrees = sellingPricePaise(costPaise, profitBps, roundUp) === pricePaise;
  return {
    ...pricing,
    pricePaise,
    costPaise: agrees ? costPaise : pricePaise,
    profitBps: agrees ? profitBps : 0,
    roundUp: agrees && roundUp,
    priceIncludesGst: false,
  };
}

/** Pricing with a new cost price, profit or rounding, and the price that follows. */
export function withCostAndProfit<T extends PricedProduct & Pick<ProductPricing, 'costPaise' | 'profitBps' | 'roundUp'>>(
  pricing: T,
  change: { costPaise?: number; profitBps?: number; roundUp?: boolean }
): T & { costPaise: number; profitBps: number; roundUp: boolean } {
  const next = { ...catalogPricing(pricing), ...change };
  return { ...next, pricePaise: sellingPricePaise(next.costPaise, next.profitBps, next.roundUp) };
}

/** What one unit costs once GST is added: the shop's final price. */
export function finalPricePaise(pricing: PricedProduct): number {
  return pricing.priceIncludesGst
    ? pricing.pricePaise
    : pricing.pricePaise + Math.round((pricing.pricePaise * pricing.gstRateBps) / 10000);
}

/**
 * The customer's estimate. The cart, the suggested builds and the quote API all
 * use this, so every screen and document shows the same figure.
 */
export function calculateEstimate(items: EstimateItem[], roundOff: boolean): EstimateTotals {
  const lines = items.map(({ qty, pricing }) => {
    const unitPricePaise = hardwarePricePaise(pricing);
    return { qty, unitPricePaise, lineTotalPaise: unitPricePaise * qty };
  });
  const subtotalPaise = lines.reduce((sum, line) => sum + line.lineTotalPaise, 0);
  const roundOffPaise = roundOffFor(subtotalPaise, roundOff);
  return { lines, subtotalPaise, roundOffPaise, grandTotalPaise: subtotalPaise + roundOffPaise };
}

/**
 * The final price the shop would bill: the hardware estimate, the services that
 * apply, and GST on both. Shop reference only; never shown to the customer.
 */
export function calculateAdminPricing(
  items: EstimateItem[],
  services: ServiceItem[],
  config: { isSameState: boolean; roundOff: boolean }
): QuoteAdminPricing {
  const hardwarePaise = calculateEstimate(items, false).subtotalPaise;
  const withGst = ({ qty, pricing }: EstimateItem) =>
    calculateLine(
      { ...pricing, qty, productId: '', unitPricePaise: pricing.pricePaise, hsnCode: '' },
      config.isSameState
    );

  // GST is the difference from the shown estimate, so the rows always add up
  // to the catalog's GST-inclusive price with no stray paise.
  const hardwareWithGst = items.reduce((sum, item) => sum + withGst(item).lineTotalPaise, 0);

  const serviceLines = services.map((service) => ({
    name: service.name,
    line: withGst({ qty: 1, pricing: service }),
  }));
  const servicePaise = serviceLines.reduce((sum, { line }) => sum + line.taxablePaise, 0);
  const servicesWithGst = serviceLines.reduce((sum, { line }) => sum + line.lineTotalPaise, 0);

  const beforeRounding = hardwareWithGst + servicesWithGst;
  const roundOffPaise = roundOffFor(beforeRounding, config.roundOff);

  return {
    hardwarePaise,
    services: serviceLines.map(({ name, line }) => ({ name, amountPaise: line.taxablePaise })),
    gstPaise: beforeRounding - hardwarePaise - servicePaise,
    gstType: config.isSameState ? 'CGST + SGST' : 'IGST',
    roundOffPaise,
    finalTotalPaise: beforeRounding + roundOffPaise,
  };
}

/**
 * Format paise as rupees string for display.
 * e.g. 12345 → "₹123.45", 10000 → "₹100.00"
 */
export function formatPaise(paise: number): string {
  const rupees = paise / 100;
  return `₹${rupees.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Convert rupees (user input) to paise. Input should be a string or number.
 * Handles up to 2 decimal places.
 */
export function rupeesToPaise(rupees: number | string): number {
  const num = typeof rupees === 'string' ? parseFloat(rupees) : rupees;
  if (isNaN(num) || num < 0) {
    throw new Error('Invalid rupee amount');
  }
  return Math.round(num * 100);
}

/**
 * Convert paise to rupees number (for display in form inputs).
 */
export function paiseToRupees(paise: number): number {
  return paise / 100;
}

/**
 * Get GST rate as a percentage from BPS.
 * e.g. 1800 → 18, 500 → 5
 */
export function bpsToPercent(bps: number): number {
  return bps / 100;
}

/**
 * Convert percentage to BPS.
 * e.g. 18 → 1800, 5 → 500
 */
export function percentToBps(percent: number): number {
  return Math.round(percent * 100);
}

