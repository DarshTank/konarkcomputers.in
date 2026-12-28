"use client";

import React from 'react';
import { ShoppingCart } from 'lucide-react';
import { useQuote } from '@/contexts/QuoteContext';
import styles from './FloatingCartButton.module.css';

/** Opens the cart from anywhere on the page, on screens where its panel is far below. */
export function FloatingCartButton({ onOpen }: { onOpen: () => void }) {
  const { cart } = useQuote();
  const count = cart.reduce((sum, item) => sum + item.qty, 0);

  return (
    <button
      type="button"
      className={styles.button}
      onClick={onOpen}
      aria-haspopup="dialog"
      aria-label={count === 0 ? 'Open your cart, empty' : `Open your cart, ${count} ${count === 1 ? 'item' : 'items'}`}
    >
      <ShoppingCart size={21} aria-hidden="true" />
      {count > 0 && <span className={styles.count} aria-hidden="true">{count > 99 ? '99+' : count}</span>}
    </button>
  );
}
