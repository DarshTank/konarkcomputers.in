'use client';

import React, { useState } from 'react';
import { FileSpreadsheet, Loader2 } from 'lucide-react';
import { INDIAN_STATES } from '@/lib/constants/states';
import admin from '../admin.module.css';
import styles from './quote-message.module.css';

export interface CustomerDetails {
  name: string;
  phone: string;
  email?: string;
  city?: string;
  company?: string;
  stateCode: number;
  stateName: string;
}

/** "98765 43210" or "+91-9876543210" -> "+919876543210" */
function cleanPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, '').replace(/^(?:91|0)(?=\d{10}$)/, '');
  return /^[6-9]\d{9}$/.test(digits) ? `+91${digits}` : null;
}

export default function CustomerCard({
  disabled,
  busy,
  error,
  onCreate,
}: {
  disabled: boolean;
  busy: boolean;
  error: string;
  onCreate: (customer: CustomerDetails, sendEmail: boolean) => void;
}) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [city, setCity] = useState('Rajkot');
  const [company, setCompany] = useState('');
  const [stateCode, setStateCode] = useState(24);
  const [sendEmail, setSendEmail] = useState(false);
  const [problem, setProblem] = useState('');

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const cleaned = cleanPhone(phone);
    const mail = email.trim();
    if (name.trim().length < 2) return setProblem('Enter the customer\'s name.');
    if (!cleaned) return setProblem('Enter a valid 10-digit Indian mobile number.');
    if (mail && !/^\S+@\S+\.\S+$/.test(mail)) return setProblem('Enter a valid email address, or leave it empty.');
    setProblem('');
    onCreate({
      name: name.trim(),
      phone: cleaned,
      email: mail || undefined,
      city: city.trim() || undefined,
      company: company.trim() || undefined,
      stateCode,
      stateName: INDIAN_STATES.find((state) => state.code === stateCode)?.name ?? 'Gujarat',
    }, sendEmail && mail !== '');
  };

  const field = (id: string, label: string, value: string, set: (value: string) => void, more: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className={admin.formGroup}>
      <label className={admin.formLabel} htmlFor={`customer-${id}`}>{label}</label>
      <input id={`customer-${id}`} className={admin.formInput} value={value} onChange={(event) => set(event.target.value)} autoComplete="off" {...more} />
    </div>
  );

  return (
    <section className={admin.settingsCard} aria-labelledby="customer-title">
      <h2 id="customer-title" className={styles.cardTitle}>3. Customer</h2>
      <form onSubmit={submit} noValidate>
        <div className={`${admin.formGrid} ${styles.fields}`}>
          {field('name', 'Name *', name, setName, { maxLength: 100, required: true })}
          {field('phone', 'Mobile number *', phone, setPhone, { type: 'tel', inputMode: 'tel', placeholder: '98765 43210', required: true })}
          {field('email', 'Email', email, setEmail, { type: 'email' })}
          {field('city', 'City', city, setCity, { maxLength: 100 })}
          {field('company', 'Company', company, setCompany, { maxLength: 150 })}
          <div className={admin.formGroup}>
            <label className={admin.formLabel} htmlFor="customer-state">State</label>
            <select id="customer-state" className={admin.formInput} value={stateCode} onChange={(event) => setStateCode(Number(event.target.value))}>
              {INDIAN_STATES.map((state) => <option key={state.code} value={state.code}>{state.name}</option>)}
            </select>
          </div>
        </div>
        <label className={styles.check}>
          <input type="checkbox" checked={sendEmail && email.trim() !== ''} disabled={!email.trim()} onChange={(event) => setSendEmail(event.target.checked)} />
          <span>Email the quotation to the customer<small>{email.trim() ? 'The PDF is sent as soon as the quotation is created.' : 'Enter an email address first.'}</small></span>
        </label>
        {(problem || error) && <div className={admin.loadErrorBanner} role="alert">{problem || error}</div>}
        <div className={styles.actions}>
          <button type="submit" className="btn btn--primary" disabled={disabled || busy}>
            {busy ? <Loader2 size={16} className={styles.spin} aria-hidden="true" /> : <FileSpreadsheet size={16} aria-hidden="true" />}
            {busy ? 'Creating…' : 'Create quotation'}
          </button>
        </div>
      </form>
    </section>
  );
}
