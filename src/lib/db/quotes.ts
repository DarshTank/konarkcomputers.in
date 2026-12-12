import { appendAudit, getDoc, listDocs, putDoc } from './store';
import type { Quote, QuoteStatus, QuoteStatusEntry } from './types';

/**
 * Save a generated quotation. Throws if it could not be stored: the caller
 * must not hand the customer a link to a quote that does not exist.
 */
export async function saveQuote(quote: Quote): Promise<void> {
  await putDoc('quotes', quote.id, quote as unknown as Record<string, unknown>);
}

/** A quote by its public (unguessable) token, or null. */
export async function getQuoteByToken(token: string): Promise<Quote | null> {
  const [quote] = await listDocs<Quote>('quotes', { eq: { public_token: token }, limit: 1 });
  return quote ?? null;
}

/** A quote by its internal id, or null. */
export async function getQuoteById(id: string): Promise<Quote | null> {
  return getDoc<Quote>('quotes', id);
}

/** Update a quote's status and internal shop notes, recording the change. */
export async function updateQuote(
  id: string,
  updates: { status?: QuoteStatus; internalNotes?: string },
  changedBy = 'admin'
): Promise<Quote | null> {
  const quote = await getQuoteById(id);
  if (!quote) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  const history: QuoteStatusEntry[] = [...(quote.statusHistory || [])];

  if (updates.status && updates.status !== quote.status) {
    history.push({
      status: updates.status,
      timestamp: { seconds: nowSec, nanoseconds: 0 },
      changedBy,
      note: updates.internalNotes,
    });
  }

  const updated: Quote = {
    ...quote,
    status: updates.status || quote.status,
    internalNotes: updates.internalNotes !== undefined ? updates.internalNotes : quote.internalNotes,
    statusHistory: history,
  };

  await putDoc('quotes', id, updated as unknown as Record<string, unknown>);
  await appendAudit({
    who: changedBy,
    action: 'update_quote_status',
    collection: 'quotes',
    docId: id,
    after: { status: updated.status, internalNotes: updated.internalNotes },
    timestamp: { seconds: nowSec, nanoseconds: 0 },
  });

  return updated;
}

/** Most recent quotes first, for the admin backoffice. */
export async function listQuotes(limitCount = 50): Promise<Quote[]> {
  return listDocs<Quote>('quotes', { orderBy: 'created_at', ascending: false, limit: limitCount });
}
