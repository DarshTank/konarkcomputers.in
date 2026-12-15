"use client";

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, Trash2, XCircle } from 'lucide-react';
import styles from './Dialog.module.css';

/**
 * Themed replacements for window.confirm() and window.alert().
 *
 *   const dialog = useDialog();
 *   if (!(await dialog.confirm({ title: 'Delete brand?', message: '…', tone: 'danger' }))) return;
 *   await dialog.alert({ title: 'Could not save', message: error, tone: 'error' });
 *
 * Both return promises, so they drop in where the browser popups were used.
 */

export type DialogTone = 'danger' | 'warning' | 'info' | 'success' | 'error';

export interface ConfirmOptions {
  title: string;
  /** Text under the title; line breaks (\n) are kept. */
  message?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** 'danger' for deletes and other changes that cannot be undone. */
  tone?: DialogTone;
}

export interface AlertOptions {
  title: string;
  message?: React.ReactNode;
  buttonLabel?: string;
  tone?: DialogTone;
}

interface DialogApi {
  confirm: (options: ConfirmOptions) => Promise<boolean>;
  alert: (options: AlertOptions) => Promise<void>;
}

type OpenDialog = { id: number } & (
  | { kind: 'confirm'; options: ConfirmOptions; resolve: (value: boolean) => void }
  | { kind: 'alert'; options: AlertOptions; resolve: () => void }
);

let nextDialogId = 1;

const DialogContext = createContext<DialogApi | null>(null);

const TONE_ICONS: Record<DialogTone, React.ElementType> = {
  danger: Trash2,
  warning: AlertTriangle,
  info: Info,
  success: CheckCircle2,
  error: XCircle,
};

export function DialogProvider({ children }: { children: React.ReactNode }) {
  // One dialog at a time; any that arrive meanwhile wait their turn.
  const [queue, setQueue] = useState<OpenDialog[]>([]);
  const current = queue[0];

  const confirm = useCallback(
    (options: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        const id = nextDialogId++;
        setQueue((q) => [...q, { id, kind: 'confirm', options, resolve }]);
      }),
    []
  );
  const alert = useCallback(
    (options: AlertOptions) =>
      new Promise<void>((resolve) => {
        const id = nextDialogId++;
        setQueue((q) => [...q, { id, kind: 'alert', options, resolve }]);
      }),
    []
  );

  const close = useCallback(
    (confirmed: boolean) => {
      if (!current) return;
      if (current.kind === 'confirm') current.resolve(confirmed);
      else current.resolve();
      setQueue((q) => q.slice(1));
    },
    [current]
  );

  return (
    <DialogContext.Provider value={{ confirm, alert }}>
      {children}
      {current && <DialogView key={current.id} dialog={current} onClose={close} />}
    </DialogContext.Provider>
  );
}

function DialogView({ dialog, onClose }: { dialog: OpenDialog; onClose: (confirmed: boolean) => void }) {
  const isConfirm = dialog.kind === 'confirm';
  const tone: DialogTone = dialog.options.tone ?? (isConfirm ? 'warning' : 'info');
  const Icon = TONE_ICONS[tone];
  const safeButtonRef = useRef<HTMLButtonElement>(null);

  // Focus the safe choice (Cancel, or OK for an alert), close on Escape, and
  // keep the page behind from scrolling.
  useEffect(() => {
    safeButtonRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose(false);
    };
    document.addEventListener('keydown', onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);

  const { title, message } = dialog.options;

  return (
    <div className={styles.overlay} onClick={() => onClose(false)}>
      <div
        className={styles.dialog}
        role={isConfirm || tone === 'error' ? 'alertdialog' : 'dialog'}
        aria-modal="true"
        aria-labelledby="app-dialog-title"
        aria-describedby={message ? 'app-dialog-text' : undefined}
        onClick={(event) => event.stopPropagation()}
      >
        <span className={`${styles.icon} ${styles[`icon_${tone}`]}`} aria-hidden="true">
          <Icon size={26} />
        </span>
        <h2 id="app-dialog-title" className={styles.title}>
          {title}
        </h2>
        {message && (
          <div id="app-dialog-text" className={styles.text}>
            {message}
          </div>
        )}

        <div className={styles.actions}>
          {isConfirm ? (
            <>
              <button ref={safeButtonRef} type="button" className={styles.cancelButton} onClick={() => onClose(false)}>
                {dialog.options.cancelLabel ?? 'Cancel'}
              </button>
              <button
                type="button"
                className={`${styles.confirmButton} ${styles[`confirm_${tone}`]}`}
                onClick={() => onClose(true)}
              >
                {tone === 'danger' && <Trash2 size={16} />}
                {dialog.options.confirmLabel ?? 'Confirm'}
              </button>
            </>
          ) : (
            <button
              ref={safeButtonRef}
              type="button"
              className={`${styles.confirmButton} ${styles[`confirm_${tone}`]}`}
              onClick={() => onClose(true)}
            >
              {dialog.options.buttonLabel ?? 'OK'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function useDialog(): DialogApi {
  const api = useContext(DialogContext);
  if (!api) throw new Error('useDialog() must be used inside <DialogProvider>.');
  return api;
}
