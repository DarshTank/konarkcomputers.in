'use client';

import React from 'react';
import { PackagePlus, Repeat, Trash2 } from 'lucide-react';
import { formatPaise } from '@/lib/pricing/calculator';
import styles from './quote-message.module.css';
import admin from '../admin.module.css';
import { clampQty, MAX_QTY, unitPrice, type Row } from './rows';

function statusOf(row: Row): { text: string; tone: string } {
  if (row.custom) return { text: 'Added by you', tone: styles.toneChosen };
  if (!row.product) return { text: 'Not listed in your store', tone: styles.toneMissing };
  if (row.changed || !row.line) return { text: 'Chosen by you', tone: styles.toneChosen };
  return row.line.status === 'matched' ? { text: 'Matched', tone: styles.toneMatched } : { text: 'Suggested, please check', tone: styles.toneCheck };
}

/** One thing the customer asked for, and what will be quoted for it. */
export default function RequestCard({
  row,
  showSource,
  onChange,
  onRemove,
  onPick,
  onCustom,
}: {
  row: Row;
  /** Off when the whole message was one line: every card would repeat it. */
  showSource: boolean;
  onChange: (row: Row) => void;
  onRemove: () => void;
  onPick: () => void;
  onCustom: () => void;
}) {
  const { line, product, custom } = row;
  const status = statusOf(row);
  const name = custom?.name ?? product?.name;
  const label = line?.label ?? (custom ? 'Extra item' : 'Extra product');
  return (
    <li className={`${styles.request} ${name ? '' : styles.requestOpen}`}>
      <div className={styles.asked}>
        <strong>{label}</strong>
        {line?.understood && <span>{line.understood}</span>}
        {line && showSource && <q>{line.sourceText}</q>}
      </div>

      <div className={styles.offered}>
        <span className={`${admin.statusPill} ${status.tone}`}>{status.text}</span>
        {name ? (
          <>
            <strong className={styles.productName}>{name}</strong>
            {product && product.differences.length > 0 && <p className={styles.warn}>Different from the request: {product.differences.join(', ')}</p>}
            {product && product.unconfirmed.length > 0 && <p className={styles.warn}>Not confirmed, please check: {product.unconfirmed.join(', ')}</p>}
            {product && product.units > 1 && <p className={styles.note}>{product.units} pieces make up what was asked for.</p>}
            {custom && <p className={styles.note}>Compatibility cannot be checked for items you type in.</p>}
          </>
        ) : null}
        {line?.message && !custom && !row.changed && <p className={styles.note}>{line.message}</p>}
        <div className={styles.rowActions}>
          <button type="button" className={styles.linkButton} onClick={onPick}>
            <Repeat size={14} aria-hidden="true" /> {name ? 'Change product' : 'Pick a similar product'}
          </button>
          <button type="button" className={styles.linkButton} onClick={onCustom}>
            <PackagePlus size={14} aria-hidden="true" /> {custom ? 'Edit item' : 'Add as new item'}
          </button>
          <button type="button" className={`${styles.linkButton} ${styles.removeButton}`} onClick={onRemove} aria-label={`Remove ${label}`}>
            <Trash2 size={14} aria-hidden="true" /> Remove
          </button>
        </div>
      </div>

      {name && (
        <div className={styles.amounts}>
          <label>
            Qty
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={MAX_QTY}
              value={row.qty || ''}
              aria-label={`Quantity of ${name}`}
              onChange={(event) => onChange({ ...row, qty: event.target.value === '' ? 0 : clampQty(Number(event.target.value)) })}
              onBlur={() => row.qty < 1 && onChange({ ...row, qty: 1 })}
            />
          </label>
          <span className={styles.each}>{formatPaise(unitPrice(row))} each</span>
          <strong>{formatPaise(unitPrice(row) * Math.max(1, row.qty))}</strong>
        </div>
      )}
    </li>
  );
}
