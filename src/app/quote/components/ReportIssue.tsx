"use client";

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, Loader2, MessageSquareWarning, Send, X } from 'lucide-react';
import { useQuote } from '@/contexts/QuoteContext';
import { ISSUE_CATEGORIES, type IssueCategory } from '@/lib/issue-report';
import styles from './ReportIssue.module.css';

type Status = 'idle' | 'sending' | 'sent' | 'error';

/**
 * The "we're still fine-tuning this page" notice on /quote, with a form that
 * emails a problem report to the developer and the shop owner.
 */
export function ReportIssue() {
  const { cart } = useQuote();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<Status>('idle');
  const [error, setError] = useState<string | null>(null);

  const [category, setCategory] = useState<IssueCategory>(ISSUE_CATEGORIES[0]);
  const [description, setDescription] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');

  const firstFieldRef = useRef<HTMLSelectElement>(null);

  // Escape closes; the page behind does not scroll while the form is open.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && status !== 'sending') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    const root = document.documentElement;
    const previous = { html: root.style.overflow, body: document.body.style.overflow };
    root.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    firstFieldRef.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      root.style.overflow = previous.html;
      document.body.style.overflow = previous.body;
    };
  }, [open, status]);

  const openForm = () => {
    if (status === 'sent') {
      // Start a fresh report after a successful one.
      setStatus('idle');
      setDescription('');
    }
    setError(null);
    setOpen(true);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (description.trim().length < 10) {
      setError('Please describe the problem in a little more detail.');
      return;
    }
    setStatus('sending');
    setError(null);
    try {
      const response = await fetch('/api/report-issue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category,
          description,
          name,
          email,
          phone,
          pagePath: `${window.location.pathname}${window.location.search}`.slice(0, 300),
          quoteItems: cart.slice(0, 30).map((item) => `${item.qty} × ${item.product.name}`.slice(0, 200)),
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.success) throw new Error(data?.error || 'Your report could not be sent. Please try again.');
      setStatus('sent');
    } catch (err) {
      setStatus('error');
      setError(err instanceof Error ? err.message : 'Your report could not be sent. Please try again.');
    }
  };

  return (
    <>
      <aside className={styles.notice} aria-label="Help us improve this page">
        <MessageSquareWarning size={16} className={styles.noticeIcon} aria-hidden="true" />
        <span className={styles.noticeText}>
          We&apos;re still fine-tuning this quote builder. Spotted a wrong price, a mismatch or an error?
        </span>
        <button type="button" className={styles.noticeButton} onClick={openForm}>
          Report a problem
        </button>
      </aside>

      {/* Rendered into <body>: the notice lives inside the page hero, whose
          stacking context would otherwise put the site's sticky navbar on top of
          the form and centre its text. */}
      {open && createPortal(
        <div
          className={styles.overlay}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && status !== 'sending') setOpen(false);
          }}
        >
          <div className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="report-issue-title">
            <button
              type="button"
              className={styles.close}
              onClick={() => setOpen(false)}
              disabled={status === 'sending'}
              aria-label="Close"
            >
              <X size={20} />
            </button>

            {status === 'sent' ? (
              <div className={styles.success}>
                <CheckCircle2 size={44} />
                <h2 id="report-issue-title">Thank you!</h2>
                <p>
                  Your report has reached our team. {email.trim() ? "We'll reply by email if we need more details." : ''}
                </p>
                <button type="button" className={styles.submit} onClick={() => setOpen(false)}>
                  Back to the quote builder
                </button>
              </div>
            ) : (
              <form onSubmit={submit} noValidate>
                <span className={styles.eyebrow}>Help us improve</span>
                <h2 id="report-issue-title" className={styles.title}>Report a problem</h2>
                <p className={styles.intro}>
                  Tell us what went wrong. Your message goes straight to our developer and the shop.
                </p>

                <label className={styles.field}>
                  <span>What kind of problem is it?</span>
                  <select
                    ref={firstFieldRef}
                    value={category}
                    onChange={(e) => setCategory(e.target.value as IssueCategory)}
                  >
                    {ISSUE_CATEGORIES.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                </label>

                <label className={styles.field}>
                  <span>
                    What happened? <em>*</em>
                  </span>
                  <textarea
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    rows={5}
                    maxLength={3000}
                    required
                    placeholder="For example: the price shown for the Samsung 980 SSD is different from the shop price, or the Add button does nothing."
                  />
                  <small>{description.length}/3000</small>
                </label>

                <div className={styles.row}>
                  <label className={styles.field}>
                    <span>Your name</span>
                    <input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} autoComplete="name" />
                  </label>
                  <label className={styles.field}>
                    <span>Phone</span>
                    <input
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      maxLength={20}
                      inputMode="tel"
                      autoComplete="tel"
                    />
                  </label>
                </div>

                <label className={styles.field}>
                  <span>Email (so we can reply)</span>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    maxLength={200}
                    autoComplete="email"
                  />
                </label>


                <p className={styles.hint}>
                  The page address and the items in your quote are included automatically to help us find the problem.
                </p>

                {error && (
                  <div className={styles.error} role="alert">
                    <AlertTriangle size={16} />
                    <span>{error}</span>
                  </div>
                )}

                <button type="submit" className={styles.submit} disabled={status === 'sending'}>
                  {status === 'sending' ? (
                    <>
                      <Loader2 size={18} className="animate-spin" /> Sending...
                    </>
                  ) : (
                    <>
                      <Send size={16} /> Send report
                    </>
                  )}
                </button>
              </form>
            )}
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
