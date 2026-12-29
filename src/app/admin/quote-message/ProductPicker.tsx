'use client';

import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { formatPaise } from '@/lib/pricing/calculator';
import type { OfferedProduct } from '@/lib/spec-match/types';
import { useDialog } from '@/app/quote/components/useDialog';
import admin from '../admin.module.css';
import styles from './quote-message.module.css';
import { messageOf, readJson } from './rows';

/** Products close to the request, or a search through everything listed. */
export default function ProductPicker({
  title,
  suggestions,
  selectedId,
  onPick,
  onClose,
}: {
  title: string;
  suggestions: OfferedProduct[];
  selectedId?: string;
  onPick: (product: OfferedProduct) => void;
  onClose: () => void;
}) {
  const dialogRef = useDialog(true, onClose);
  const [search, setSearch] = useState('');
  const [found, setFound] = useState<OfferedProduct[] | null>(null);
  const [error, setError] = useState('');
  const query = search.trim();

  useEffect(() => {
    setError('');
    if (query.length < 2) {
      setFound(null);
      return;
    }
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/api/admin/quote-match?search=${encodeURIComponent(query)}`, { signal: abort.signal });
        setFound((await readJson<{ products: OfferedProduct[] }>(response)).products);
      } catch (e) {
        if (!abort.signal.aborted) setError(messageOf(e));
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [query]);

  const list = found ?? suggestions;
  return (
    <div className={admin.modalOverlay} onClick={onClose}>
      <div ref={dialogRef} className={`${admin.modalCard} ${styles.picker}`} role="dialog" aria-modal="true" aria-labelledby="picker-title" tabIndex={-1} onClick={(event) => event.stopPropagation()}>
        <div className={styles.dialogHead}>
          <h3 id="picker-title">{title}</h3>
          <button type="button" className={styles.close} onClick={onClose} aria-label="Close"><X size={20} /></button>
        </div>
        <input
          type="search"
          className={admin.formInput}
          placeholder="Search all your products, e.g. msi b650m"
          aria-label="Search all your products"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        {error && <div className={admin.loadErrorBanner} role="alert">{error}</div>}
        <p className={styles.note} aria-live="polite">
          {found ? `${found.length === 40 ? 'First 40' : found.length} product${found.length === 1 ? '' : 's'} found, lowest price first` : suggestions.length > 0 ? 'Closest to the request first' : 'Type to search your products.'}
        </p>
        <ul className={styles.options}>
          {list.map((product) => (
            <li key={product.id}>
              <button type="button" onClick={() => onPick(product)} aria-current={product.id === selectedId || undefined}>
                <span>
                  <strong>{product.name}</strong>
                  {product.differences.length > 0 && <small className={styles.warn}>{product.differences.join(', ')}</small>}
                  {product.units > 1 && <small>{product.units} pieces needed</small>}
                </span>
                <b>{formatPaise(product.pricePaise)}</b>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
