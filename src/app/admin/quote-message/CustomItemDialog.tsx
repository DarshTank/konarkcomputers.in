'use client';

import React, { useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { rupeesToPaise } from '@/lib/pricing/calculator';
import type { CategoryForCompat } from '@/lib/compat/types';
import { useDialog } from '@/app/quote/components/useDialog';
import admin from '../admin.module.css';
import styles from './quote-message.module.css';
import { messageOf, readJson, type CustomItem } from './rows';

const slugify = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);

/** Adds something the shop does not list to this quotation, and to the products if wanted. */
export default function CustomItemDialog({
  initial,
  categories,
  brands,
  hsnCodes,
  onSave,
  onClose,
}: {
  initial: Partial<CustomItem>;
  categories: CategoryForCompat[];
  brands: { id: string; name: string }[];
  /** The HSN code the shop uses in each category. */
  hsnCodes: Record<string, string>;
  /** `saved` tells whether it was also stored as a product. */
  onSave: (item: CustomItem, saved: boolean) => void;
  onClose: () => void;
}) {
  const dialogRef = useDialog(true, onClose);
  const [name, setName] = useState(initial.name ?? '');
  const [categoryId, setCategoryId] = useState(initial.categoryId ?? '');
  const [price, setPrice] = useState(initial.unitPricePaise ? String(initial.unitPricePaise / 100) : '');
  const [gstRateBps, setGstRateBps] = useState(initial.gstRateBps ?? 1800);
  const [warranty, setWarranty] = useState(String(initial.warrantyMonths ?? 12));
  const [alsoProduct, setAlsoProduct] = useState(false);
  const [brandId, setBrandId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const unitPricePaise = rupeesToPaise(Math.max(0, Number(price) || 0));
    if (name.trim().length < 2) return setError('Enter the name of the item.');
    if (!(unitPricePaise > 0)) return setError('Enter the price without GST.');
    if (alsoProduct && (!categoryId || !brandId)) return setError('Choose a category and a brand to save it to your products.');
    const item: CustomItem = {
      name: name.trim(),
      ...(categoryId ? { categoryId } : {}),
      unitPricePaise,
      gstRateBps,
      hsnCode: initial.categoryId === categoryId && initial.hsnCode ? initial.hsnCode : hsnCodes[categoryId] ?? '847330',
      warrantyMonths: Math.max(0, Math.min(240, Math.round(Number(warranty)) || 0)),
    };
    setError('');
    if (alsoProduct) {
      setBusy(true);
      try {
        const stamp = Date.now().toString(36);
        await readJson(await fetch('/api/admin/products', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sku: `SKU-${stamp.toUpperCase()}`,
            name: item.name,
            slug: `${slugify(item.name) || 'item'}-${stamp}`,
            categoryId,
            brandId,
            brandName: brands.find((brand) => brand.id === brandId)?.name,
            condition: 'new',
            warrantyMonths: item.warrantyMonths,
            pricing: { pricePaise: unitPricePaise, costPaise: unitPricePaise, profitBps: 0, priceIncludesGst: false, gstRateBps, hsnCode: item.hsnCode },
            stock: { status: 'in_stock' },
            isActive: true,
            // Stays hidden from customers until its details are filled in.
            isPublished: false,
            priceSource: { confidence: 'verified', note: 'Price entered in admin while making a quotation' },
          }),
        }));
      } catch (e) {
        setError(`It could not be saved to your products: ${messageOf(e)} Untick that box to add it to this quotation only.`);
        return;
      } finally {
        setBusy(false);
      }
    }
    onSave(item, alsoProduct);
  };

  return (
    <div className={admin.modalOverlay} onClick={onClose}>
      <div ref={dialogRef} className={`${admin.modalCard} ${styles.customDialog}`} role="dialog" aria-modal="true" aria-labelledby="custom-title" tabIndex={-1} onClick={(event) => event.stopPropagation()}>
        <div className={styles.dialogHead}>
          <h3 id="custom-title">Item not listed in your store</h3>
          <button type="button" className={styles.close} onClick={onClose} aria-label="Close"><X size={20} /></button>
        </div>
        <form onSubmit={submit} noValidate>
          <div className={admin.formGroup}>
            <label className={admin.formLabel} htmlFor="custom-name">Name *</label>
            <input id="custom-name" className={admin.formInput} value={name} maxLength={200} onChange={(e) => setName(e.target.value)} />
            <span className={admin.fieldHint}>The customer sees this name on the quotation.</span>
          </div>
          <div className={`${admin.formGrid} ${styles.fields}`}>
            <div className={admin.formGroup}>
              <label className={admin.formLabel} htmlFor="custom-price">Price without GST (₹) *</label>
              <input id="custom-price" type="number" inputMode="decimal" min="0.01" step="0.01" className={admin.formInput} value={price} onChange={(e) => setPrice(e.target.value)} />
            </div>
            <div className={admin.formGroup}>
              <label className={admin.formLabel} htmlFor="custom-gst">GST rate</label>
              <select id="custom-gst" className={admin.formInput} value={gstRateBps} onChange={(e) => setGstRateBps(Number(e.target.value))}>
                {[1800, 1200, 2800, 500, 0].map((bps) => <option key={bps} value={bps}>{bps / 100}%</option>)}
              </select>
            </div>
            <div className={admin.formGroup}>
              <label className={admin.formLabel} htmlFor="custom-category">Category{alsoProduct ? ' *' : ''}</label>
              <select id="custom-category" className={admin.formInput} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">Other</option>
                {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
              </select>
            </div>
            <div className={admin.formGroup}>
              <label className={admin.formLabel} htmlFor="custom-warranty">Warranty (months)</label>
              <input id="custom-warranty" type="number" inputMode="numeric" min="0" max="240" className={admin.formInput} value={warranty} onChange={(e) => setWarranty(e.target.value)} />
            </div>
          </div>
          <label className={styles.check}>
            <input type="checkbox" checked={alsoProduct} onChange={(e) => setAlsoProduct(e.target.checked)} />
            <span>Also save to my products<small>It stays hidden from customers until you complete it and publish it on the Products page.</small></span>
          </label>
          {alsoProduct && (
            <div className={admin.formGroup}>
              <label className={admin.formLabel} htmlFor="custom-brand">Brand *</label>
              <select id="custom-brand" className={admin.formInput} value={brandId} onChange={(e) => setBrandId(e.target.value)}>
                <option value="">Choose a brand</option>
                {brands.map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}
              </select>
            </div>
          )}
          {error && <div className={admin.loadErrorBanner} role="alert">{error}</div>}
          <div className={styles.actions}>
            <button type="submit" className="btn btn--primary" disabled={busy}>
              {busy && <Loader2 size={16} className={styles.spin} aria-hidden="true" />} {busy ? 'Saving…' : 'Add to quotation'}
            </button>
            <button type="button" className={admin.btnCancel} onClick={onClose}>Cancel</button>
          </div>
        </form>
      </div>
    </div>
  );
}
