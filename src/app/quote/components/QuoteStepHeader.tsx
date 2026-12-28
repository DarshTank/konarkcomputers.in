import React from 'react';
import { Check } from 'lucide-react';
import styles from './QuoteDialogs.module.css';

const STEPS = ['Check your items', 'Your details'];

/** Shows which of the two steps to a quotation the customer is on. */
export function QuoteStepHeader({ step }: { step: 1 | 2 }) {
  return (
    <ol className={styles.steps} aria-label="Steps to your quotation">
      {STEPS.map((label, index) => {
        const number = index + 1;
        const done = number < step;
        return (
          <li
            key={label}
            className={number === step ? styles.stepCurrent : done ? styles.stepDone : ''}
            aria-current={number === step ? 'step' : undefined}
          >
            <span>{done ? <Check size={14} aria-label="Done" /> : number}</span>
            {label}
          </li>
        );
      })}
    </ol>
  );
}
