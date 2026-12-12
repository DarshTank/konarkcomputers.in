"use client";

import React from 'react';
import { useQuote } from '@/contexts/QuoteContext';
import { formatPaise } from '@/lib/pricing/calculator';
import { Trash2, ArrowRight, ShoppingCart, Minus, Plus } from 'lucide-react';
import styles from '../page.module.css';

export function QuoteSummary({ onOpenForm }: { onOpenForm: () => void }) {
  const {
    cart,
    removeFromQuote,
    updateQty,
    totals,
    clearQuote,
    customerStateCode,
    budgetPaise,
    overBudget,
    appliedServices,
  } = useQuote();

  const isSameState = customerStateCode === 24;

  if (cart.length === 0) {
    return (
      <aside className={styles.quoteSummary}>
        <div className={styles.summaryHeader}>
          <span className={styles.summaryTitle}>Your Quotation</span>
          <ShoppingCart size={18} color="var(--color-accent)" />
        </div>
        <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', textAlign: 'center', padding: '20px 0' }}>
          Select hardware components from the catalog to build your custom quotation estimate.
        </p>
      </aside>
    );
  }

  return (
    <>
      <aside className={styles.quoteSummary}>
        <div className={styles.summaryHeader}>
          <span className={styles.summaryTitle}>Quotation Items</span>
          <button
            type="button"
            onClick={clearQuote}
            style={{ fontSize: 'var(--text-xs)', color: 'var(--color-error)', display: 'flex', alignItems: 'center', gap: '4px' }}
          >
            <Trash2 size={12} />
            Clear
          </button>
        </div>

        {/* Everything between the header and the CTA scrolls as one region, so
            the item list keeps its natural height instead of being squeezed to
            a sliver by the totals, budget box and note below it. */}
        <div className={styles.summaryScroll}>
        <div className={styles.summaryItemList}>
          {cart.map((item) => {
            const lineTotal = item.product.pricing.pricePaise * item.qty;
            return (
              <div key={item.product.id} className={styles.summaryItem}>
                <div className={styles.summaryItemTop}>
                  <span className={styles.summaryItemName}>{item.product.name}</span>
                  <span className={styles.summaryItemPrice}>{formatPaise(lineTotal)}</span>
                </div>
                <div className={styles.summaryItemBottom}>
                  <div className={styles.qtyStepper}>
                    <button
                      type="button"
                      className={styles.qtyBtn}
                      onClick={() => updateQty(item.product.id, item.qty - 1)}
                      aria-label={`Decrease quantity of ${item.product.name}`}
                    >
                      <Minus size={12} aria-hidden="true" />
                    </button>
                    <span className={styles.qtyValue} aria-live="polite">{item.qty}</span>
                    <button
                      type="button"
                      className={styles.qtyBtn}
                      onClick={() => updateQty(item.product.id, item.qty + 1)}
                      disabled={item.qty >= 100}
                      aria-label={`Increase quantity of ${item.product.name}`}
                    >
                      <Plus size={12} aria-hidden="true" />
                    </button>
                  </div>
                  <span className={styles.summaryItemUnit}>
                    {formatPaise(item.product.pricing.pricePaise)} each
                  </span>
                  <button
                    type="button"
                    className={styles.summaryItemRemove}
                    onClick={() => removeFromQuote(item.product.id)}
                  >
                    Remove
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* GST Totals Breakdown */}
        <div className={styles.summaryTotals}>
          <div className={styles.totalRow}>
            <span>Taxable Amount:</span>
            <span>{formatPaise(totals.taxablePaise)}</span>
          </div>

          {isSameState ? (
            <>
              <div className={styles.totalRow}>
                <span>CGST (9%):</span>
                <span>{formatPaise(totals.cgstPaise)}</span>
              </div>
              <div className={styles.totalRow}>
                <span>SGST (9%):</span>
                <span>{formatPaise(totals.sgstPaise)}</span>
              </div>
            </>
          ) : (
            <div className={styles.totalRow}>
              <span>IGST (18%):</span>
              <span>{formatPaise(totals.igstPaise)}</span>
            </div>
          )}

          {totals.roundOffPaise !== 0 && (
            <div className={styles.totalRow}>
              <span>Round Off:</span>
              <span>
                {totals.roundOffPaise > 0 ? '+' : ''}
                {formatPaise(totals.roundOffPaise)}
              </span>
            </div>
          )}

          <div className={styles.grandTotalRow}>
            <span>Estimated Total:</span>
            <span>{formatPaise(totals.grandTotalPaise)}</span>
          </div>
        </div>

        {budgetPaise !== undefined && (
          <div className={`${styles.budgetStatus} ${overBudget ? styles.budgetStatusOver : ''}`}>
            <span>{overBudget ? 'Over budget' : 'Within budget'}</span>
            <strong>{formatPaise(Math.abs(budgetPaise - totals.grandTotalPaise))} {overBudget ? 'over' : 'remaining'}</strong>
          </div>
        )}

        {appliedServices.length > 0 && (
          <p className={styles.serviceNote}>
            This is the parts total{budgetPaise !== undefined ? ', and the budget check above covers parts only' : ''}.
            Fitting, assembly and installation are charged separately — you will see the
            service charges and the final grand total at checkout.
          </p>
        )}

        </div>

        <button type="button" className={styles.getQuoteBtn} onClick={onOpenForm}>
          <span>Get Official Quote</span>
          <ArrowRight size={16} />
        </button>
      </aside>

      {/* Mobile Sticky Bar */}
      <div className={styles.mobileBottomBar} data-quote-bottom-bar>
        <div>
          <div style={{ fontSize: 'var(--text-xs)', opacity: 0.8 }}>
            {cart.reduce((sum, i) => sum + i.qty, 0)} items in quote
          </div>
          <div style={{ fontSize: 'var(--text-base)', fontWeight: 'bold' }}>
            {formatPaise(totals.grandTotalPaise)}
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenForm}
          className="btn btn--primary"
          style={{ minHeight: '38px', padding: '6px 16px', fontSize: 'var(--text-xs)' }}
        >
          Proceed
          <ArrowRight size={14} />
        </button>
      </div>
    </>
  );
}

