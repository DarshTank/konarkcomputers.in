"use client";

import React from 'react';
import { Eye, Minus, Plus, Trash2 } from 'lucide-react';
import { useQuote } from '@/contexts/QuoteContext';
import type { Product } from '@/lib/db/types';
import { formatPaise, hardwarePricePaise } from '@/lib/pricing/calculator';
import { ProductThumb } from './ProductThumb';
import styles from './QuoteDialogs.module.css';

/** The products in the quote. `editable` adds the quantity and remove buttons. */
export function CartItemList({
  editable = false,
  onViewDetails,
}: {
  editable?: boolean;
  onViewDetails: (product: Product) => void;
}) {
  const { cart, updateQty, removeFromQuote, categories } = useQuote();

  return (
    <ul className={styles.items}>
      {cart.map(({ product, qty }) => {
        const unitPrice = hardwarePricePaise(product.pricing);
        return (
          <li key={product.id} className={`${styles.item} ${editable ? '' : styles.itemCompact}`}>
            <span className={styles.thumb}>
              <ProductThumb product={product} sizes="56px" />
            </span>

            <div className={styles.itemText}>
              <span className={styles.itemCategory}>
                {categories.find((c) => c.id === product.categoryId)?.name ?? product.categoryId}
              </span>
              <strong>{product.name}</strong>
              <span className={styles.itemUnit}>
                {editable ? `${formatPaise(unitPrice)} each` : `Qty ${qty} × ${formatPaise(unitPrice)}`}
              </span>
            </div>

            <strong className={styles.itemTotal}>{formatPaise(unitPrice * qty)}</strong>

            <div className={styles.itemActions}>
              {editable && (
                <div className={styles.stepper} role="group" aria-label={`Quantity of ${product.name}`}>
                  <button
                    type="button"
                    onClick={() => updateQty(product.id, qty - 1)}
                    disabled={qty <= 1}
                    aria-label="Decrease quantity"
                  >
                    <Minus size={16} aria-hidden="true" />
                  </button>
                  <span aria-live="polite">{qty}</span>
                  <button
                    type="button"
                    onClick={() => updateQty(product.id, qty + 1)}
                    disabled={qty >= 100}
                    aria-label="Increase quantity"
                  >
                    <Plus size={16} aria-hidden="true" />
                  </button>
                </div>
              )}
              <button
                type="button"
                className={styles.detailsButton}
                onClick={() => onViewDetails(product)}
                aria-label={`View details of ${product.name}`}
              >
                <Eye size={15} aria-hidden="true" /> View details
              </button>
              {editable && (
                <button
                  type="button"
                  className={styles.removeButton}
                  onClick={() => removeFromQuote(product.id)}
                  aria-label={`Remove ${product.name}`}
                >
                  <Trash2 size={15} aria-hidden="true" className={styles.removeIcon} /> Remove
                </button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
