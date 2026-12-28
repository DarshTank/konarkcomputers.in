import type { Quote, QuoteItemSnapshot } from '../db/types';
import { calculateEstimate } from './calculator';

/** A quotation as the customer may see it: no GST, no service charges, no shop-only fields. */
export type CustomerQuote = Omit<Quote, 'adminPricing' | 'internalNotes' | 'statusHistory' | 'serviceItems'>;

/**
 * The only form in which a saved quotation leaves the shop: every customer view
 * (page, PDF, API) goes through here.
 *
 * Quotations made before prices became hardware-only have GST and service
 * charges in their stored totals. They are worked out again from their own item
 * prices, before GST and without the services. The stored record is not changed.
 */
export function toCustomerQuote(quote: Quote): CustomerQuote {
  const { adminPricing: _pricing, internalNotes: _notes, statusHistory: _history, serviceItems: _services, ...rest } = quote;
  if (rest.pricingBasis === 'hardware-only') return rest;

  const estimate = calculateEstimate(
    rest.items.map((item) => ({
      qty: item.qty,
      pricing: {
        pricePaise: item.unitPricePaise,
        priceIncludesGst: item.priceIncludesGst,
        gstRateBps: item.gstRateBps,
      },
    })),
    rest.taxSnapshot?.roundOff ?? true
  );
  const items: QuoteItemSnapshot[] = rest.items.map((item, index) => ({
    ...item,
    unitPricePaise: estimate.lines[index].unitPricePaise,
    lineTotalPaise: estimate.lines[index].lineTotalPaise,
    taxablePaise: estimate.lines[index].lineTotalPaise,
    priceIncludesGst: false,
    cgstPaise: 0,
    sgstPaise: 0,
    igstPaise: 0,
  }));
  return {
    ...rest,
    pricingBasis: 'hardware-only',
    items,
    totals: {
      subtotalPaise: estimate.subtotalPaise,
      taxablePaise: estimate.subtotalPaise,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      roundOffPaise: estimate.roundOffPaise,
      grandTotalPaise: estimate.grandTotalPaise,
    },
    buildContext: rest.buildContext && {
      ...rest.buildContext,
      overBudget: estimate.grandTotalPaise > rest.buildContext.budgetPaise,
    },
  };
}
