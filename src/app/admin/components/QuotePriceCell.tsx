import type { Quote } from '@/lib/db/types';
import { formatPaise } from '@/lib/pricing/calculator';

const amountStyle = { fontSize: '0.9rem', color: '#0f172a' };
const noteStyle = { fontSize: '0.68rem', color: '#64748b', marginTop: '1px' };

/** Hardware only: no GST, no service charges. */
export function QuoteHardwareCell({ quote }: { quote: Quote }) {
  // Older quotes were totalled with GST and services, so their hardware figure
  // comes from the parts' own before-GST amounts.
  const hardwarePaise =
    quote.pricingBasis === 'hardware-only'
      ? quote.totals.grandTotalPaise
      : (quote.items ?? []).reduce((sum, item) => sum + (item.taxablePaise || 0), 0);

  return (
    <>
      <strong style={amountStyle}>{formatPaise(hardwarePaise)}</strong>
      <div style={noteStyle}>without GST / service</div>
    </>
  );
}

/** What the shop would bill: hardware, GST and any services that apply. */
export function QuoteFinalCell({ quote }: { quote: Quote }) {
  const { adminPricing } = quote;
  const hasServices = ((adminPricing ? adminPricing.services : quote.serviceItems)?.length ?? 0) > 0;

  return (
    <>
      <strong style={amountStyle}>
        {formatPaise(adminPricing?.finalTotalPaise ?? quote.totals?.grandTotalPaise ?? 0)}
      </strong>
      <div style={noteStyle}>incl. GST{hasServices ? ' + service' : ''}</div>
    </>
  );
}
