"use client";

import React, { useEffect, useRef } from 'react';
import { ArrowDown, Cpu, PackageOpen, RefreshCw } from 'lucide-react';
import { formatPaise } from '@/lib/pricing/calculator';
import styles from './ReplaceBuildDialog.module.css';

export interface ReplaceBuildSummary {
  /** e.g. "Intel complete PC" */
  title: string;
  /** Profile label such as "Essential". */
  profile: string;
  partCount: number;
  totalPaise: number;
}

/**
 * Asks before a suggested PC replaces the parts already in the quote, showing
 * what is there now and what it will become so the change is plain to see.
 */
export function ReplaceBuildDialog({
  current,
  next,
  onConfirm,
  onCancel,
}: {
  current: { itemCount: number; totalPaise: number };
  next: ReplaceBuildSummary;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const keepButtonRef = useRef<HTMLButtonElement>(null);

  // Focus the safe choice, close on Escape, and stop the page scrolling behind.
  useEffect(() => {
    keepButtonRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel();
    };
    document.addEventListener('keydown', onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [onCancel]);

  const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

  return (
    <div className={styles.overlay} onClick={onCancel}>
      <div
        className={styles.dialog}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="replace-build-title"
        aria-describedby="replace-build-text"
        onClick={(event) => event.stopPropagation()}
      >
        <span className={styles.icon} aria-hidden="true">
          <RefreshCw size={24} />
        </span>
        <h2 id="replace-build-title" className={styles.title}>Switch to this PC?</h2>
        <p id="replace-build-text" className={styles.text}>
          Your quote already has parts in it. Choosing this PC will <strong>replace them</strong> with
          the suggested build.
        </p>

        <div className={styles.compare}>
          <div className={`${styles.row} ${styles.rowOld}`}>
            <span className={styles.rowIcon}><PackageOpen size={18} /></span>
            <div className={styles.rowBody}>
              <span className={styles.rowLabel}>Current quote · will be removed</span>
              <strong>{plural(current.itemCount, 'item')}</strong>
            </div>
            <span className={styles.rowPrice}>{formatPaise(current.totalPaise)}</span>
          </div>

          <span className={styles.arrow} aria-hidden="true"><ArrowDown size={16} /></span>

          <div className={`${styles.row} ${styles.rowNew}`}>
            <span className={styles.rowIcon}><Cpu size={18} /></span>
            <div className={styles.rowBody}>
              <span className={styles.rowLabel}>New selection · {next.profile}</span>
              <strong>{next.title} <span className={styles.muted}>({plural(next.partCount, 'part')})</span></strong>
            </div>
            <span className={styles.rowPrice}>{formatPaise(next.totalPaise)}</span>
          </div>
        </div>

        <div className={styles.actions}>
          <button ref={keepButtonRef} type="button" className={styles.keepButton} onClick={onCancel}>
            Keep my current parts
          </button>
          <button type="button" className={styles.switchButton} onClick={onConfirm}>
            <RefreshCw size={16} /> Yes, switch PC
          </button>
        </div>
      </div>
    </div>
  );
}
