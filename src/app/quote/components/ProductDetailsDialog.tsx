"use client";

import React, { useEffect, useState } from 'react';
import { ArrowLeft, X } from 'lucide-react';
import { useQuote } from '@/contexts/QuoteContext';
import type { Product, StockStatus } from '@/lib/db/types';
import { formatPaise, hardwarePricePaise } from '@/lib/pricing/calculator';
import { ProductThumb } from './ProductThumb';
import { buildFullSpecs } from './spec-display';
import { useDialog } from './useDialog';
import styles from './QuoteDialogs.module.css';

const STOCK_LABELS: Record<StockStatus, string> = {
  in_stock: 'In stock',
  low: 'Only a few left',
  out_of_stock: 'Out of stock',
  on_order: 'Available on order',
};

/**
 * One product with its full details from the database, on top of the cart. The
 * description is left out: many of them are the shop's own notes to its staff.
 */
export function ProductDetailsDialog({ product, onClose }: { product: Product; onClose: () => void }) {
  const { categories, attributes } = useQuote();
  const dialogRef = useDialog(true, onClose);
  const [latest, setLatest] = useState<Product | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');

  // The cart's copy may be from earlier in the visit, so ask for the current one.
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/quote/products?ids=${encodeURIComponent(product.id)}`, { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error('failed'))))
      .then((data) => {
        const found: Product | undefined = data.products?.[0];
        if (!found) throw new Error('not found');
        setLatest(found);
        setStatus('ready');
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus('failed');
      });
    return () => controller.abort();
  }, [product.id]);

  const shown = latest ?? product;
  const facts: [string, string | undefined][] = [
    ['Category', categories.find((c) => c.id === shown.categoryId)?.name ?? shown.categoryId],
    ['Brand', shown.brandName || shown.brandId],
    ['Condition', shown.condition],
    ['Warranty', shown.warrantyMonths > 0 ? `${shown.warrantyMonths} months` : undefined],
    ['Availability', STOCK_LABELS[shown.stock?.status]],
    ['Product code', shown.sku],
  ];
  const specs = buildFullSpecs(shown.specs ?? {}, attributes.filter((a) => a.categoryId === shown.categoryId));

  return (
    <div className={`${styles.overlay} ${styles.overlayTop}`} onClick={onClose}>
      <div
        ref={dialogRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="product-details-title"
        aria-busy={status === 'loading'}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <header className={styles.header}>
          <span className={styles.eyebrow}>Product details</span>
          <h2 id="product-details-title">{shown.name}</h2>
          <button type="button" className={styles.close} onClick={onClose} aria-label="Close product details">
            <X size={20} />
          </button>
        </header>

        <div className={styles.body}>
          <div className={styles.photo}>
            <ProductThumb product={shown} sizes="(max-width: 640px) 90vw, 560px" />
          </div>
          <p className={styles.price}>
            <strong>{formatPaise(hardwarePricePaise(shown.pricing))}</strong> + GST extra
          </p>
          {status === 'loading' && <p className={styles.note} role="status">Loading the latest details…</p>}
          {status === 'failed' && (
            <p className={styles.note} role="status">
              The latest details could not be loaded, so these are the ones saved in your quote.
            </p>
          )}

          <h3>Overview</h3>
          <dl className={styles.facts}>
            {facts.map(([label, value]) => value && (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{label === 'Condition' ? value.charAt(0).toUpperCase() + value.slice(1) : value}</dd>
              </div>
            ))}
          </dl>

          {specs.length > 0 && (
            <>
              <h3>Specifications</h3>
              <dl className={styles.facts}>
                {specs.map(({ key, label, value }) => (
                  <div key={key}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            </>
          )}
        </div>

        <footer className={styles.footer}>
          <button type="button" className={styles.primaryButton} onClick={onClose}>
            <ArrowLeft size={18} aria-hidden="true" /> Back to my items
          </button>
        </footer>
      </div>
    </div>
  );
}
