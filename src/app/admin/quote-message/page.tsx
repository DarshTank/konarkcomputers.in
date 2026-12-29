'use client';

import React, { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2, Download, ExternalLink, Info, PackagePlus, Plus } from 'lucide-react';
import { validateCartConflicts } from '@/lib/compat/engine';
import { calculateEstimate, formatPaise } from '@/lib/pricing/calculator';
import type { MatchResponse, OfferedProduct } from '@/lib/spec-match/types';
import { useDialog } from '@/components/Dialog/DialogProvider';
import admin from '../admin.module.css';
import styles from './quote-message.module.css';
import MessageBox from './MessageBox';
import RequestCard from './RequestCard';
import ProductPicker from './ProductPicker';
import CustomItemDialog from './CustomItemDialog';
import CustomerCard, { type CustomerDetails } from './CustomerCard';
import { clampQty, messageOf, newRowId, readJson, rowsFrom, unitPrice, type Row } from './rows';

interface Created {
  quoteNumber: string;
  publicToken: string;
  emailSent: boolean;
  emailWanted: boolean;
}

const NEW_ROW = 'new';

export default function QuoteFromMessagePage() {
  const dialog = useDialog();
  const [text, setText] = useState('');
  const [matching, setMatching] = useState(false);
  const [matchError, setMatchError] = useState('');
  const [result, setResult] = useState<MatchResponse | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [edited, setEdited] = useState(false);
  const [multiplied, setMultiplied] = useState(false);
  /** The row a dialog is open for, or NEW_ROW. */
  const [picking, setPicking] = useState<string | null>(null);
  const [typing, setTyping] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');
  const [created, setCreated] = useState<Created | null>(null);
  const resultRef = useRef<HTMLElement>(null);

  const change = (update: (rows: Row[]) => Row[]) => {
    setRows(update);
    setEdited(true);
  };
  const quoted = useMemo(() => rows.filter((row) => row.product || row.custom), [rows]);
  const open = rows.length - quoted.length;
  const total = useMemo(
    () => calculateEstimate(quoted.map((row) => ({ qty: Math.max(1, row.qty), pricing: { pricePaise: unitPrice(row), priceIncludesGst: false, gstRateBps: 1800 } })), result?.roundOff ?? true),
    [quoted, result]
  );
  const conflicts = useMemo(() => {
    if (!result) return [];
    const cart = quoted.flatMap((row) => (row.product && !row.custom ? [{ product: row.product, qty: row.qty }] : []));
    return validateCartConflicts(cart, result.compat.categories, result.compat.attributes, result.compat.rules).warnings;
  }, [quoted, result]);

  const findProducts = async () => {
    if (edited && !(await dialog.confirm({ title: 'Find products again?', message: 'The changes you made to the list below will be replaced.', confirmLabel: 'Find again', tone: 'warning' }))) return;
    setMatching(true);
    setMatchError('');
    try {
      const response = await fetch('/api/admin/quote-match', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) });
      const data = await readJson<MatchResponse>(response);
      setResult(data);
      setRows(rowsFrom(data.lines));
      setEdited(false);
      setMultiplied(false);
      setCreateError('');
      requestAnimationFrame(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    } catch (e) {
      setMatchError(messageOf(e));
    } finally {
      setMatching(false);
    }
  };

  const pick = (product: OfferedProduct) => {
    if (picking === NEW_ROW) change((list) => [...list, { id: newRowId(), product, qty: 1 }]);
    else change((list) => list.map((row) => {
      if (row.id !== picking) return row;
      // "16GB" as two 8GB sticks: the number of pieces follows the product.
      const sets = Math.max(1, Math.round(row.qty / (row.product?.units ?? 1)));
      return { ...row, product, custom: undefined, qty: clampQty(sets * product.units), changed: product.id !== row.line?.selectedId };
    }));
    setPicking(null);
  };

  const createQuotation = async (customer: CustomerDetails, sendEmail: boolean) => {
    const problems = [
      ...(open > 0 ? [`${open} requested item${open === 1 ? ' has' : 's have'} no product and will be left out: ${rows.filter((row) => !row.product && !row.custom).map((row) => row.line?.label).join(', ')}.`] : []),
      ...(conflicts.length > 0 ? ['Some parts do not work together. See the warnings above the list.'] : []),
    ];
    if (problems.length > 0 && !(await dialog.confirm({ title: 'Create the quotation anyway?', message: problems.join('\n'), confirmLabel: 'Create anyway', tone: 'warning' }))) return;
    setCreating(true);
    setCreateError('');
    try {
      const response = await fetch('/api/admin/quotes/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: quoted.map((row) => (row.custom ? { custom: row.custom, qty: clampQty(row.qty) } : { productId: row.product!.id, qty: clampQty(row.qty) })),
          customer,
          message: text,
          sendEmail,
        }),
      });
      setCreated({ ...(await readJson<Omit<Created, 'emailWanted'>>(response)), emailWanted: sendEmail });
      window.scrollTo({ top: 0 });
    } catch (e) {
      const message = messageOf(e);
      const gone = quoted.find((row) => row.product && message.includes(row.product.id))?.product;
      setCreateError(gone ? `"${gone.name}" was deleted or hidden after you searched. Change or remove it, or press Find products again.` : message);
    } finally {
      setCreating(false);
    }
  };

  const startAgain = () => {
    setText('');
    setResult(null);
    setRows([]);
    setEdited(false);
    setCreated(null);
    setCreateError('');
  };

  const typedRow = rows.find((row) => row.id === typing);
  const pickedRow = rows.find((row) => row.id === picking);

  return (
    <>
      <div className={admin.topBar}>
        <div style={{ display: 'block' }}>
          <h1 className={admin.pageTitle}>Find Products</h1>
          <p className={admin.pageSubtitle}>Turn a customer&apos;s message or picture into a quotation.</p>
        </div>
      </div>

      <div className={admin.adminContent}>
        {created ? (
          <section className={`${admin.settingsCard} ${styles.done}`} role="status">
            <CheckCircle2 size={36} aria-hidden="true" />
            <h2>Quotation {created.quoteNumber} is ready</h2>
            <p>
              {created.emailSent ? 'It was emailed to the customer.' : created.emailWanted ? 'It was saved, but the email could not be sent. Share the link or the PDF instead.' : 'Share the link or the PDF with the customer.'}
            </p>
            <div className={styles.actions}>
              <Link href={`/quote/${created.publicToken}`} target="_blank" className="btn btn--primary"><ExternalLink size={16} aria-hidden="true" /> Open quotation</Link>
              <a href={`/api/quotes/${created.publicToken}/pdf`} target="_blank" rel="noreferrer" className={admin.btnSecondary}><Download size={16} aria-hidden="true" /> PDF</a>
              <Link href="/admin/quotes" className={admin.btnSecondary}>All quotes</Link>
              <button type="button" className={admin.btnSecondary} onClick={startAgain}><Plus size={16} aria-hidden="true" /> New message</button>
            </div>
          </section>
        ) : (
          <>
            <MessageBox text={text} onText={setText} onMatch={findProducts} matching={matching} />
            {matchError && <div className={admin.loadErrorBanner} role="alert">{matchError}</div>}

            {result && (
              <section ref={resultRef} className={admin.settingsCard} aria-labelledby="products-title">
                <h2 id="products-title" className={styles.cardTitle}>2. Check the products</h2>

                {result.budgetPaise !== undefined && (
                  <p className={`${styles.notice} ${total.grandTotalPaise > result.budgetPaise ? styles.noticeWarn : ''}`}>
                    <Info size={16} aria-hidden="true" />
                    <span>The customer&apos;s budget is {formatPaise(result.budgetPaise)}{total.grandTotalPaise > result.budgetPaise ? `. This list is ${formatPaise(total.grandTotalPaise - result.budgetPaise)} over it, before GST.` : '.'}</span>
                  </p>
                )}
                {result.notices.map((notice) => (
                  <p key={notice} className={styles.notice}><Info size={16} aria-hidden="true" /><span>{notice}</span></p>
                ))}
                {result.computers && result.computers > 1 && !multiplied && rows.length > 0 && (
                  <button
                    type="button"
                    className={admin.btnSecondary}
                    onClick={() => {
                      // A quantity the customer wrote for an item already counts all of them.
                      // "1" does too, unless every item has one: then it is a list for one computer.
                      const listed = rows.every((row) => !row.line || row.line.qtyGiven);
                      const final = (row: Row) => (row.line?.qty ?? 1) > 1 || (row.line?.qtyGiven && !listed);
                      change((list) => list.map((row) => (final(row) ? row : { ...row, qty: clampQty(row.qty * result.computers!) })));
                      setMultiplied(true);
                    }}
                  >
                    Set quantities for {result.computers} computers
                  </button>
                )}
                {result.ignored.length > 0 && (
                  <p className={`${styles.notice} ${styles.noticeWarn}`}>
                    <AlertTriangle size={16} aria-hidden="true" />
                    <span>Not understood: {result.ignored.map((line) => `“${line}”`).join(', ')}</span>
                  </p>
                )}
                <div aria-live="polite">
                  {conflicts.map((conflict) => (
                    <p key={conflict} className={`${styles.notice} ${styles.noticeBad}`}><AlertTriangle size={16} aria-hidden="true" /><span>{conflict}</span></p>
                  ))}
                </div>

                <ul className={styles.requests}>
                  {rows.map((row) => (
                    <RequestCard
                      key={row.id}
                      row={row}
                      showSource={new Set(result.lines.map((line) => line.sourceText)).size > 1 || result.lines.length === 1}
                      onChange={(next) => change((list) => list.map((other) => (other.id === row.id ? next : other)))}
                      onRemove={() => change((list) => list.filter((other) => other.id !== row.id))}
                      onPick={() => setPicking(row.id)}
                      onCustom={() => setTyping(row.id)}
                    />
                  ))}
                </ul>

                <div className={styles.actions}>
                  <button type="button" className={admin.btnSecondary} onClick={() => setPicking(NEW_ROW)}><Plus size={16} aria-hidden="true" /> Add product</button>
                  <button type="button" className={admin.btnSecondary} onClick={() => setTyping(NEW_ROW)}><PackagePlus size={16} aria-hidden="true" /> Add unlisted item</button>
                </div>

                <div className={styles.total}>
                  <span>Hardware total, before GST{open > 0 && <small>{open} requested item{open === 1 ? '' : 's'} not included</small>}</span>
                  <strong>{formatPaise(total.grandTotalPaise)}</strong>
                </div>
              </section>
            )}

            {result && <CustomerCard disabled={quoted.length === 0} busy={creating} error={createError} onCreate={createQuotation} />}
          </>
        )}
      </div>

      {picking && result && (
        <ProductPicker
          title={pickedRow?.line ? `Choose a product: ${pickedRow.line.label}` : 'Add a product'}
          suggestions={pickedRow?.line?.candidates ?? []}
          selectedId={pickedRow?.product?.id}
          onPick={pick}
          onClose={() => setPicking(null)}
        />
      )}
      {typing && result && (
        <CustomItemDialog
          initial={typedRow?.custom ?? (typedRow?.line ? { name: typedRow.line.understood ? `${typedRow.line.understood.replace(/ · /g, ' ')} ${typedRow.line.label}` : typedRow.line.label, categoryId: result.compat.categories.some((c) => c.id === typedRow.line!.categoryId) ? typedRow.line.categoryId : undefined } : {})}
          categories={result.compat.categories}
          brands={result.brands}
          hsnCodes={result.hsnCodes}
          onSave={(custom, saved) => {
            if (typedRow) change((list) => list.map((row) => (row.id === typedRow.id ? { ...row, custom, product: undefined, qty: row.product ? Math.max(1, Math.round(row.qty / row.product.units)) : row.qty } : row)));
            else change((list) => [...list, { id: newRowId(), custom, qty: 1 }]);
            setTyping(null);
            if (saved) void dialog.alert({ title: 'Saved to your products', message: `"${custom.name}" was added to this quotation and to your products. It is hidden from customers until you publish it.`, tone: 'success' });
          }}
          onClose={() => setTyping(null)}
        />
      )}
    </>
  );
}
