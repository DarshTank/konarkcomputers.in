'use client';

import { useState } from 'react';
import type { ProductPricing } from '@/lib/db/types';
import { bpsToPercent, calculateLine, catalogPricing, formatPaise, rupeesToPaise, sellingPricePaise, withCostAndProfit } from '@/lib/pricing/calculator';
import styles from '../admin.module.css';

const GST_RATES = [
  { bps: 1800, label: '18% (Standard IT Hardware)' },
  { bps: 1200, label: '12%' },
  { bps: 2800, label: '28%' },
  { bps: 500, label: '5%' },
  { bps: 0, label: '0% (Exempt)' },
];

/** Cost price, profit and GST rate, with the final price worked out as you type. */
export default function PriceFields({
  pricing: stored,
  onChange,
}: {
  pricing: ProductPricing;
  onChange: (pricing: ProductPricing) => void;
}) {
  const pricing = catalogPricing(stored);
  // The text as typed: formatting it on every key would move the cursor.
  const [cost, setCost] = useState(pricing.costPaise ? (pricing.costPaise / 100).toFixed(2) : '');
  const [profit, setProfit] = useState(String(bpsToPercent(pricing.profitBps)));

  const beforeRoundingPaise = sellingPricePaise(pricing.costPaise, pricing.profitBps);
  const isFullRupee = pricing.pricePaise % 100 === 0;

  // The same calculation the quotations use, so the figures always agree.
  const line = calculateLine(
    {
      productId: '',
      qty: 1,
      unitPricePaise: pricing.pricePaise || 0,
      priceIncludesGst: false,
      gstRateBps: pricing.gstRateBps,
      hsnCode: pricing.hsnCode,
    },
    true
  );

  return (
    <section className={styles.priceBox} aria-labelledby="price-calculator">
      <h4 id="price-calculator" className={styles.priceBoxTitle}>
        Price Calculator
      </h4>

      <div className={styles.formGroup}>
        <label className={styles.formLabel} htmlFor="product-price">
          Cost price without GST (₹) *
        </label>
        <input
          id="product-price"
          type="number"
          step="0.01"
          min="0.01"
          required
          value={cost}
          onChange={(e) => {
            setCost(e.target.value);
            onChange(withCostAndProfit(pricing, { costPaise: rupeesToPaise(e.target.value || 0) }));
          }}
          placeholder="What you pay, before GST"
          className={styles.formInput}
        />
      </div>

      <div className={styles.formGroup}>
        <label className={styles.formLabel} htmlFor="product-profit">
          Profit (%) *
        </label>
        <input
          id="product-profit"
          type="number"
          step="0.01"
          min="0"
          max="1000"
          required
          value={profit}
          onChange={(e) => {
            setProfit(e.target.value);
            onChange(withCostAndProfit(pricing, { profitBps: Math.round(Number(e.target.value || 0) * 100) }));
          }}
          placeholder="0"
          className={styles.formInput}
        />
      </div>

      <div className={styles.formGroup}>
        <label className={styles.formLabel} htmlFor="product-customer-price">
          Price shown to customers (₹)
        </label>
        <div className={styles.customerPriceRow}>
          <input
            id="product-customer-price"
            type="text"
            disabled
            value={(pricing.pricePaise / 100).toFixed(2)}
            className={`${styles.formInput} ${styles.customerPrice}`}
          />
          <button
            type="button"
            className={styles.btnSecondary}
            disabled={!pricing.roundUp && isFullRupee}
            title={pricing.roundUp ? 'Go back to the exact price' : 'Round up to the next full rupee'}
            onClick={() => onChange(withCostAndProfit(pricing, { roundUp: !pricing.roundUp }))}
          >
            {pricing.roundUp ? 'Undo' : 'Round off'}
          </button>
        </div>
        <span className={styles.fieldHint}>
          {pricing.roundUp
            ? 'Rounded up to the full rupee, without GST.'
            : isFullRupee
              ? 'Cost price + profit, without GST. Already a full rupee.'
              : 'Cost price + profit, without GST.'}
        </span>
      </div>

      <div className={styles.formGroup}>
        <label className={styles.formLabel} htmlFor="product-gst">
          GST Rate *
        </label>
        <select
          id="product-gst"
          value={pricing.gstRateBps}
          onChange={(e) => onChange({ ...pricing, gstRateBps: Number(e.target.value) })}
          className={styles.formInput}
        >
          {GST_RATES.map(({ bps, label }) => (
            <option key={bps} value={bps}>
              {label}
            </option>
          ))}
        </select>
      </div>

      <div className={styles.priceSummary} aria-live="polite">
        <dl>
          <div>
            <dt>Cost price</dt>
            <dd>{formatPaise(pricing.costPaise)}</dd>
          </div>
          <div>
            <dt>Profit {bpsToPercent(pricing.profitBps)}%</dt>
            <dd>{formatPaise(beforeRoundingPaise - pricing.costPaise)}</dd>
          </div>
          {pricing.roundUp && (
            <div>
              <dt>Round off</dt>
              <dd>+{formatPaise(pricing.pricePaise - beforeRoundingPaise)}</dd>
            </div>
          )}
          <div>
            <dt>Price shown to customers (without GST)</dt>
            <dd>{formatPaise(line.taxablePaise)}</dd>
          </div>
          <div>
            <dt>GST {bpsToPercent(pricing.gstRateBps)}%</dt>
            <dd>{formatPaise(line.lineTotalPaise - line.taxablePaise)}</dd>
          </div>
          <div className={styles.priceFinal}>
            <dt>Final price with GST</dt>
            <dd>{formatPaise(line.lineTotalPaise)}</dd>
          </div>
        </dl>
      </div>
    </section>
  );
}
