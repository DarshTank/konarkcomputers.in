"use client";

import React, { useState, useEffect } from 'react';
import type { TaxSettings, CompanySettings, BuildConfig } from '@/lib/db/types';
import { Save, CheckCircle2, Eye, EyeOff } from 'lucide-react';
import styles from '../admin.module.css';
import { PUBLIC_QUOTES_TEMPORARILY_DISABLED } from '@/lib/feature-flags';
import { useDialog } from '@/components/Dialog/DialogProvider';

export default function AdminSettingsPage() {
  const dialog = useDialog();
  // Empty until the saved settings arrive. Nothing can be saved before that, so
  // example values can never replace the shop's real ones.
  const [tax, setTax] = useState<Partial<TaxSettings>>({});
  const [company, setCompany] = useState<Partial<CompanySettings>>({});
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'failed'>('loading');

  const [saving, setSaving] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [quoteEnabled, setQuoteEnabled] = useState(!PUBLIC_QUOTES_TEMPORARILY_DISABLED);
  const [buildConfig, setBuildConfig] = useState<BuildConfig | null>(null);

  useEffect(() => {
    const load = async (url: string) => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Could not load ${url}`);
      return res.json();
    };
    Promise.all([load('/api/admin/settings'), load('/api/admin/settings/quote'), load('/api/admin/builds/config')])
      .then(([settings, quote, builds]) => {
        setTax(settings.tax);
        setCompany(settings.company);
        if (!PUBLIC_QUOTES_TEMPORARILY_DISABLED && typeof quote.enabled === 'boolean') setQuoteEnabled(quote.enabled);
        if (builds.config) setBuildConfig(builds.config);
        setLoadState('ready');
      })
      .catch(() => setLoadState('failed'));
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedSuccess(false);

    try {
      // The admin session cookie authenticates the request.
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };

      const [resSettings, resQuote, resBuilds] = await Promise.all([
        fetch('/api/admin/settings', {
          method: 'POST',
          headers,
          credentials: 'include',
          body: JSON.stringify({ tax, company }),
        }),
        !PUBLIC_QUOTES_TEMPORARILY_DISABLED ? fetch('/api/admin/settings/quote', {
          method: 'POST',
          headers,
          credentials: 'include',
          body: JSON.stringify({ enabled: quoteEnabled }),
        }) : Promise.resolve(new Response(null, { status: 200 })),
        buildConfig ? fetch('/api/admin/builds/config', {
          method: 'PUT',
          headers,
          credentials: 'include',
          body: JSON.stringify({ config: buildConfig }),
        }) : Promise.resolve(new Response(null, { status: 200 })),
      ]);

      if (resSettings.ok && resQuote.ok && resBuilds.ok) {
        setSavedSuccess(true);
        try {
          localStorage.setItem('konark_quote_enabled', String(quoteEnabled));
          window.dispatchEvent(new CustomEvent('konark:quote-visibility', { detail: { enabled: quoteEnabled } }));
          if (typeof BroadcastChannel !== 'undefined') {
            const bc = new BroadcastChannel('konark_settings_channel');
            bc.postMessage({ type: 'QUOTE_VISIBILITY_CHANGED', enabled: quoteEnabled });
            bc.close();
          }
        } catch {}
        setTimeout(() => setSavedSuccess(false), 4000);
      } else {
        const err1 = !resSettings.ok ? await resSettings.json().catch(() => ({})) : {};
        const err2 = !resQuote.ok ? await resQuote.json().catch(() => ({})) : {};
        const err3 = !resBuilds.ok ? await resBuilds.json().catch(() => ({})) : {};
        const msg = err1.error || err2.error || err3.error || 'Failed to save settings.';
        await dialog.alert({ title: 'Settings not saved', message: msg, tone: 'error' });
      }
    } catch {
      await dialog.alert({ title: 'Settings not saved', message: 'Network error. Check your connection and try again.', tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <div className={styles.topBar}>
        <div>
          <h1 className={styles.pageTitle}>Tax &amp; Company Settings</h1>
          <p className={styles.pageSubtitle}>
            GST calculation rules, legal address, banking details, and PDF terms.
          </p>
        </div>
      </div>

      <div className={styles.adminContent}>
        {loadState === 'failed' && (
          <p role="alert" className={styles.loadErrorBanner}>
            The saved settings could not be loaded, so nothing can be changed now. Check your connection and refresh the page.
          </p>
        )}
        {savedSuccess && (
          <div
            style={{
              background: '#dcfce7',
              border: '1px solid #bbf7d0',
              color: '#166534',
              padding: '12px 16px',
              borderRadius: '8px',
              marginBottom: '20px',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              fontSize: 'var(--text-xs)',
              fontWeight: 'bold',
            }}
          >
            <CheckCircle2 size={16} />
            Settings saved and live catalog cache revalidated successfully!
          </div>
        )}

        <form onSubmit={handleSave}>
          {/* Tax Calculation Settings */}
          <div className={styles.settingsCard}>
            <h2 style={{ fontSize: '1.1rem', fontWeight: 'bold', marginBottom: '16px', color: 'var(--color-dark)' }}>
              GST &amp; Pricing Computation
            </h2>
            <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginBottom: '16px' }}>
              Customers see hardware prices before GST. The final price with GST and any service charges is shown only
              in the admin Quotes list.
            </p>

            <div className={styles.formGrid}>
              <div className={styles.formGroup}>
                <label className={styles.formLabel}>Shop GST State Code (24 = Gujarat)</label>
                <input
                  type="number"
                  value={tax.shopStateCode || 24}
                  onChange={(e) => setTax({ ...tax, shopStateCode: Number(e.target.value) })}
                  className={styles.formInput}
                />
              </div>

              <div className={styles.formGroup}>
                <label className={styles.formLabel}>Default Hardware GST Rate (BPS)</label>
                <select
                  value={tax.defaultGstRateBps || 1800}
                  onChange={(e) => setTax({ ...tax, defaultGstRateBps: Number(e.target.value) })}
                  className={styles.formInput}
                >
                  <option value={1800}>1800 BPS (18% GST)</option>
                  <option value={1200}>1200 BPS (12% GST)</option>
                  <option value={2800}>2800 BPS (28% GST)</option>
                </select>
              </div>

              <div className={styles.formGroup}>
                <label className={styles.formLabel}>Quotation Validity Period (Days)</label>
                <input
                  type="number"
                  value={tax.quoteValidityDays || 7}
                  onChange={(e) => setTax({ ...tax, quoteValidityDays: Number(e.target.value) })}
                  className={styles.formInput}
                />
              </div>

              <div className={styles.formGroup} style={{ gridColumn: '1 / -1' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={tax.roundOff ?? true}
                    onChange={(e) => setTax({ ...tax, roundOff: e.target.checked })}
                  />
                  <span style={{ fontSize: 'var(--text-xs)', fontWeight: 600 }}>
                    Round the total to the nearest whole rupee
                  </span>
                </label>
              </div>
            </div>
          </div>

          {/* Company Legal Profile */}
          <div className={styles.settingsCard}>
            <h2 style={{ fontSize: '1.1rem', fontWeight: 'bold', marginBottom: '16px', color: 'var(--color-dark)' }}>
              Company Profile &amp; Banking Details
            </h2>

            <div className={styles.formGrid}>
              <div className={styles.formGroup}>
                <label className={styles.formLabel}>Shop Legal Name</label>
                <input
                  type="text"
                  required
                  value={company.legalName || ''}
                  onChange={(e) => setCompany({ ...company, legalName: e.target.value })}
                  className={styles.formInput}
                />
              </div>

              <div className={styles.formGroup}>
                <label className={styles.formLabel}>Official Phone</label>
                <input
                  type="text"
                  value={company.phone || ''}
                  onChange={(e) => setCompany({ ...company, phone: e.target.value })}
                  className={styles.formInput}
                />
              </div>

              <div className={styles.formGroup}>
                <label className={styles.formLabel}>Official Email</label>
                <input
                  type="email"
                  value={company.email || ''}
                  onChange={(e) => setCompany({ ...company, email: e.target.value })}
                  className={styles.formInput}
                />
              </div>

              <div className={styles.formGroup} style={{ gridColumn: '1 / -1' }}>
                <label className={styles.formLabel}>Shop Address</label>
                <input
                  type="text"
                  value={company.address || ''}
                  onChange={(e) => setCompany({ ...company, address: e.target.value })}
                  className={styles.formInput}
                />
              </div>

              <div className={styles.formGroup}>
                <label className={styles.formLabel}>Bank Name (Optional)</label>
                <input
                  type="text"
                  value={company.bankName || ''}
                  onChange={(e) => setCompany({ ...company, bankName: e.target.value })}
                  className={styles.formInput}
                />
              </div>

              <div className={styles.formGroup}>
                <label className={styles.formLabel}>Account Number (Optional)</label>
                <input
                  type="text"
                  value={company.bankAccountNo || ''}
                  onChange={(e) => setCompany({ ...company, bankAccountNo: e.target.value })}
                  className={styles.formInput}
                />
              </div>

              <div className={styles.formGroup}>
                <label className={styles.formLabel}>IFSC Code (Optional)</label>
                <input
                  type="text"
                  value={company.bankIfsc || ''}
                  onChange={(e) => setCompany({ ...company, bankIfsc: e.target.value })}
                  className={styles.formInput}
                />
              </div>

              <div className={styles.formGroup}>
                <label className={styles.formLabel}>UPI ID (Optional)</label>
                <input
                  type="text"
                  value={company.upiId || ''}
                  onChange={(e) => setCompany({ ...company, upiId: e.target.value })}
                  className={styles.formInput}
                />
              </div>

              <div className={styles.formGroup} style={{ gridColumn: '1 / -1' }}>
                <label className={styles.formLabel}>Quotation Terms &amp; Conditions</label>
                <textarea
                  rows={4}
                  value={company.termsAndConditions || ''}
                  onChange={(e) => setCompany({ ...company, termsAndConditions: e.target.value })}
                  className={styles.formInput}
                />
              </div>

              <div className={styles.formGroup} style={{ gridColumn: '1 / -1' }}>
                <label className={styles.formLabel}>Quotation PDF Footer Note</label>
                <input
                  type="text"
                  value={company.footerNote || ''}
                  onChange={(e) => setCompany({ ...company, footerNote: e.target.value })}
                  className={styles.formInput}
                />
              </div>
            </div>
          </div>

          {buildConfig && (
            <div className={styles.settingsCard}>
              <h2 style={{ fontSize: '1.1rem', fontWeight: 'bold', marginBottom: '16px' }}>Build Generator Settings</h2>
              <p style={{ color: '#64748b', fontSize: 'var(--text-xs)' }}>Control budget tolerance and the number of generated build alternatives.</p>
              <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap' }}>
                <label>Budget tolerance (%)
                  <input type="number" min="0" max="100" value={buildConfig.tolerancePct} onChange={(e) => setBuildConfig({ ...buildConfig, tolerancePct: Number(e.target.value) })} />
                </label>
                <label>Stretch (%)
                  <input type="number" min="0" max="100" value={buildConfig.stretchPct} onChange={(e) => setBuildConfig({ ...buildConfig, stretchPct: Number(e.target.value) })} />
                </label>
                <label>Max builds shown
                  <input type="number" min="1" max="20" value={buildConfig.maxBuildsShown} onChange={(e) => setBuildConfig({ ...buildConfig, maxBuildsShown: Number(e.target.value) })} />
                </label>
              </div>
            </div>
          )}

          {/* Public Quotation System Visibility */}
          <div className={styles.settingsCard}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px', flexWrap: 'wrap' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px', flexWrap: 'wrap' }}>
                  <h2 style={{ fontSize: '1.05rem', fontWeight: 700, margin: 0, color: 'var(--color-dark)' }}>
                    Public Quotation System
                  </h2>
                  <code className={styles.featureSlugTag}>/quote</code>
                  <span
                    className={`${styles.featureStatusBadge} ${
                      quoteEnabled ? styles.featureStatusActive : styles.featureStatusInactive
                    }`}
                  >
                    <span
                      className={`${styles.featureStatusDot} ${
                        quoteEnabled ? styles.featureStatusDotActive : styles.featureStatusDotInactive
                      }`}
                    />
                    {PUBLIC_QUOTES_TEMPORARILY_DISABLED
                      ? 'Temporarily Offline'
                      : quoteEnabled ? 'Live on Website' : 'Hidden from Website (404)'}
                  </span>
                </div>
                <p style={{ fontSize: 'var(--text-xs)', color: '#64748b', margin: 0, lineHeight: 1.5 }}>
                  {PUBLIC_QUOTES_TEMPORARILY_DISABLED
                    ? 'Quotation builder is temporarily unavailable. Re-enable it in the feature flag when maintenance is complete.'
                    : quoteEnabled
                    ? 'Quotation builder link is visible in the main Navbar. URL /quote is active.'
                    : 'Quotation builder is hidden from the Navbar. Anyone entering /quote in the URL bar gets 404 (Not Found).'}
                </p>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={quoteEnabled}
                aria-label="Toggle Public Quotation Page"
                onClick={() => setQuoteEnabled((prev) => !prev)}
                disabled={PUBLIC_QUOTES_TEMPORARILY_DISABLED}
                className={styles.switchToggleWrap}
              >
                <div
                  className={`${styles.switchTrack} ${
                    quoteEnabled ? styles.switchTrackActive : styles.switchTrackInactive
                  }`}
                >
                  <div
                    className={`${styles.switchThumb} ${
                      quoteEnabled ? styles.switchThumbActive : styles.switchThumbInactive
                    }`}
                  >
                    {quoteEnabled ? (
                      <Eye size={12} color="var(--color-teal)" />
                    ) : (
                      <EyeOff size={12} color="#94a3b8" />
                    )}
                  </div>
                </div>
                <span className={styles.switchLabel}>
                  {quoteEnabled ? 'Enabled' : 'Disabled'}
                </span>
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button
              type="submit"
              disabled={saving || loadState !== 'ready'}
              className="btn btn--primary"
              style={{ minHeight: '44px', padding: '0 28px' }}
            >
              <Save size={16} />
              {loadState === 'loading' ? 'Loading Settings...' : saving ? 'Saving Settings...' : 'Save Settings'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
