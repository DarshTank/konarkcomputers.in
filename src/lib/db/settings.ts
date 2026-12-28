// Shop settings: quote visibility, company details and tax rules.
//
// One row each in the `settings` table (ids quote, company, tax). Reads are
// memoised in-process for a few seconds because the catalog, quote page and
// every public quote API call read them; the instance that saves a change sees
// it at once, and other instances within SETTINGS_MEMO_MS.
//
// Settings are never written anywhere else. They used to be mirrored to a
// storage bucket, which is public: company bank details must not live there.

import { unstable_rethrow } from 'next/navigation';
import { appendAudit, getDoc, putDoc } from './store';
import { isSupabaseConfigured } from '../supabase/admin';
import type { QuoteSettings, CompanySettings, TaxSettings } from './types';
import { PUBLIC_QUOTES_TEMPORARILY_DISABLED } from '../feature-flags';

// Defaults, used until the admin saves each setting for the first time.
const SEED_TAX_SETTINGS: TaxSettings = {
  shopStateCode: 24,
  defaultGstRateBps: 1800,
  displayMode: 'inclusive',
  roundOff: true,
  quoteValidityDays: 7,
};

const SEED_COMPANY_SETTINGS: CompanySettings = {
  legalName: 'Konark Computers',
  address: '234-Vitt Bhavan, Near Gondal Road Flyover, Rajkot, Gujarat 360002, India',
  phone: '+91 942 642 9416',
  email: 'omesh_tank@yahoo.com',
  bankName: 'State Bank of India',
  bankAccountNo: '12345678901234',
  bankIfsc: 'SBIN0001234',
  upiId: 'konarkcomputers@upi',
  termsAndConditions:
    '1. Quotation valid for 7 days from issue date.\n2. Prices subject to stock availability.\n3. Hardware warranty as per OEM manufacturer terms.\n4. Disputes subject to Rajkot jurisdiction.',
  footerNote: 'Konark Computers — Serving Rajkot Since 1999.',
};

const SEED_QUOTE_SETTINGS: QuoteSettings = { enabled: true };

type SettingId = 'quote' | 'company' | 'tax';

const SETTINGS_MEMO_MS = 10_000;

declare global {
  var __KONARK_SETTINGS_MEMO__: Map<SettingId, { value: unknown; expiresAt: number }> | undefined;
  /** Last value successfully read or written, served if the database is unreachable. */
  var __KONARK_SETTINGS_LAST_KNOWN__: Map<SettingId, unknown> | undefined;
}

const memo = (globalThis.__KONARK_SETTINGS_MEMO__ ??= new Map());
const lastKnown = (globalThis.__KONARK_SETTINGS_LAST_KNOWN__ ??= new Map());

function remember(id: SettingId, value: unknown) {
  memo.set(id, { value, expiresAt: Date.now() + SETTINGS_MEMO_MS });
  lastKnown.set(id, value);
}

/** The stored row merged over `seed`, or `seed` when there is no row. Throws if it cannot be read. */
async function loadSetting<T extends object>(id: SettingId, seed: T): Promise<T> {
  const stored = await getDoc<T & { id?: string }>('settings', id);
  let value = seed;
  if (stored) {
    const { id: _id, ...fields } = stored;
    value = { ...seed, ...fields } as T;
  }
  remember(id, value);
  return value;
}

/** For customer pages: cached for a moment, and never throws. */
async function readSetting<T extends object>(id: SettingId, seed: T): Promise<T> {
  const cached = memo.get(id);
  if (cached && cached.expiresAt > Date.now()) return cached.value as T;
  if (!isSupabaseConfigured()) return (lastKnown.get(id) as T | undefined) ?? seed;

  try {
    return await loadSetting(id, seed);
  } catch (error) {
    unstable_rethrow(error); // Next.js control flow (e.g. dynamic rendering), not a failure
    // Pages should keep rendering through a brief outage with the last value
    // this instance saw (or the defaults); admin saves still fail loudly.
    console.warn(`Could not read ${id} settings; using the last known value:`, error);
    return (lastKnown.get(id) as T | undefined) ?? seed;
  }
}

/** Merges `partial` into the stored row and returns the full result. Throws on failure. */
async function writeSetting<T extends object>(
  id: SettingId,
  seed: T,
  partial: Partial<T>,
  audit?: { who: string; action: string }
): Promise<T> {
  // Not readSetting: merging into its fallback would overwrite the real values.
  const current = await loadSetting(id, seed);
  const merged = { ...current, ...partial } as T;
  await putDoc('settings', id, merged as Record<string, unknown>);
  remember(id, merged);
  if (audit) {
    await appendAudit({
      who: audit.who,
      action: audit.action,
      collection: 'settings',
      docId: id,
      after: merged,
      timestamp: { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 },
    });
  }
  return merged;
}

// ---------------------------------------------------------------------------
// Quote settings (visibility of /quote)
// ---------------------------------------------------------------------------

export async function getQuoteSettings(): Promise<QuoteSettings> {
  const settings = await readSetting<QuoteSettings>('quote', SEED_QUOTE_SETTINGS);
  return { ...settings, enabled: settings.enabled !== false };
}

export async function setQuoteSettings(settings: QuoteSettings): Promise<void> {
  await writeSetting<QuoteSettings>('quote', SEED_QUOTE_SETTINGS, settings);
}

export async function isQuoteEnabled(): Promise<boolean> {
  if (PUBLIC_QUOTES_TEMPORARILY_DISABLED) {
    return false;
  }
  return (await getQuoteSettings()).enabled;
}

// ---------------------------------------------------------------------------
// Company settings (header details, logo, terms, footer note)
// ---------------------------------------------------------------------------

export async function getCompanySettings(): Promise<CompanySettings> {
  return readSetting<CompanySettings>('company', SEED_COMPANY_SETTINGS);
}

export async function setCompanySettings(
  partial: Partial<CompanySettings>,
  updatedBy = 'admin'
): Promise<CompanySettings> {
  return writeSetting('company', SEED_COMPANY_SETTINGS, partial, { who: updatedBy, action: 'update_company_settings' });
}

// ---------------------------------------------------------------------------
// Tax settings (GST calculation, state code, round off, validity days)
// ---------------------------------------------------------------------------

/** The saved settings for the admin's edit form. Throws rather than offer defaults to save. */
export async function getEditableSettings(): Promise<{ tax: TaxSettings; company: CompanySettings }> {
  const [tax, company] = await Promise.all([
    loadSetting<TaxSettings>('tax', SEED_TAX_SETTINGS),
    loadSetting<CompanySettings>('company', SEED_COMPANY_SETTINGS),
  ]);
  return { tax, company };
}

export async function getTaxSettings(): Promise<TaxSettings> {
  return readSetting<TaxSettings>('tax', SEED_TAX_SETTINGS);
}

export async function setTaxSettings(
  partial: Partial<TaxSettings>,
  updatedBy = 'admin'
): Promise<TaxSettings> {
  return writeSetting('tax', SEED_TAX_SETTINGS, partial, { who: updatedBy, action: 'update_tax_settings' });
}
