"use client";

import React from 'react';
import { ArrowRight, PackageOpen, Plus, X } from 'lucide-react';
import { useQuote } from '@/contexts/QuoteContext';
import type { Product } from '@/lib/db/types';
import { formatPaise } from '@/lib/pricing/calculator';
import { CHARGES_NOTICE_SHORT } from '@/lib/quote-notice';
import { CartItemList } from './CartItemList';
import { QuoteStepHeader } from './QuoteStepHeader';
import { useDialog } from './useDialog';
import styles from './QuoteDialogs.module.css';

/**
 * Step 1: change quantities, remove parts, then add more or continue. Opened from
 * the cart button (`asCart`) it is worded as the cart.
 */
export function EditCartDialog({
  isOpen,
  asCart = false,
  onClose,
  onAddMore,
  onContinue,
  onViewDetails,
}: {
  isOpen: boolean;
  asCart?: boolean;
  onClose: () => void;
  /** Closes the card and goes on choosing parts. */
  onAddMore: () => void;
  /** Goes on to the customer details. */
  onContinue: () => void;
  onViewDetails: (product: Product) => void;
}) {
  const { cart, totals } = useQuote();
  const dialogRef = useDialog(isOpen, onClose);
  if (!isOpen) return null;

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div
        ref={dialogRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-cart-title"
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <header className={styles.header}>
          <QuoteStepHeader step={1} />
          <h2 id="edit-cart-title">{asCart ? 'Your cart' : 'Edit your items'}</h2>
          <p>Change the quantity, remove a part, or add more parts from the catalogue.</p>
          <button type="button" className={styles.close} onClick={onClose} aria-label="Close">
            <X size={20} />
          </button>
        </header>

        <div className={styles.body}>
          {cart.length > 0 ? (
            <CartItemList editable onViewDetails={onViewDetails} />
          ) : (
            <div className={styles.empty}>
              <PackageOpen size={32} aria-hidden="true" />
              <strong>{asCart ? 'Your cart is empty' : 'No parts left'}</strong>
              <span>Add parts from the catalogue to continue.</span>
            </div>
          )}
        </div>

        <footer className={styles.footer}>
          <div className={styles.total} aria-live="polite">
            <span>Hardware estimate</span>
            <strong>{formatPaise(totals.grandTotalPaise)}</strong>
          </div>
          <p className={styles.note}>{CHARGES_NOTICE_SHORT}</p>
          <div className={styles.buttons}>
            <button type="button" className={styles.secondaryButton} onClick={onAddMore}>
              <Plus size={18} aria-hidden="true" /> {asCart ? 'Continue shopping' : 'Add more from catalogue'}
            </button>
            <button type="button" className={styles.primaryButton} onClick={onContinue} disabled={cart.length === 0}>
              {asCart ? 'Get official quote' : 'Save changes & continue'} <ArrowRight size={18} aria-hidden="true" />
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
