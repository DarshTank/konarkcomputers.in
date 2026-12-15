"use client";

import React, { useState, useMemo } from 'react';
import { useQuote } from '@/contexts/QuoteContext';
import { Layers, Filter, ChevronDown, Search, X } from 'lucide-react';
import styles from '../page.module.css';
import type { QuoteBrandOption } from '@/lib/db/catalog';

interface QuoteSidebarProps {
  selectedCategoryId: string;
  onSelectCategory: (id: string) => void;
  specFilters: Record<string, string[]>;
  onToggleSpecFilter: (key: string, value: string) => void;
  inStockOnly: boolean;
  onToggleInStock: (val: boolean) => void;
  /** Brands with products in the selected category (empty for All Categories). */
  brands: QuoteBrandOption[];
  /** Brand id, or 'all' for every brand in the category. */
  selectedBrand: string;
  onSelectBrand: (brandId: string) => void;
}

export function QuoteSidebar({
  selectedCategoryId,
  onSelectCategory,
  specFilters,
  onToggleSpecFilter,
  inStockOnly,
  onToggleInStock,
  brands,
  selectedBrand,
  onSelectBrand,
}: QuoteSidebarProps) {
  const { categories, attributes, showIncompatible, setShowIncompatible } = useQuote();
  const [isMobileExpanded, setIsMobileExpanded] = useState(false);
  const [categoryQuery, setCategoryQuery] = useState('');

  // Only categories that actually hold products are offered. A category with no
  // stock (e.g. a grouping-only parent) would otherwise render as a filter that
  // always returns an empty product list.
  const stockedCategories = useMemo(
    () => categories.filter((cat) => (cat.productCount ?? 0) > 0),
    [categories]
  );

  // The list runs to two dozen entries and scrolls, so "Monitor" or "SSD" is faster
  // typed than hunted for. Matching is loose on purpose: someone typing "gpu" should
  // still land on "Graphics Card (GPU)".
  const visibleCategories = useMemo(() => {
    const needle = categoryQuery.trim().toLowerCase();
    if (!needle) return stockedCategories;
    return stockedCategories.filter((cat) => cat.name.toLowerCase().includes(needle));
  }, [stockedCategories, categoryQuery]);

  // Attributes for currently selected category that are filterable
  const categoryAttributes = attributes.filter(
    (a) => a.categoryId === selectedCategoryId && a.filterable && a.options.length > 0
  );

  const activeCat = categories.find((c) => c.id === selectedCategoryId);
  const activeCatName = activeCat ? activeCat.name : 'All Categories';
  const activeFilterCount =
    Object.values(specFilters).reduce((sum, arr) => sum + (arr?.length || 0), 0) +
    (inStockOnly ? 1 : 0) +
    (selectedBrand !== 'all' ? 1 : 0);

  const brandTotal = brands.reduce((sum, brand) => sum + brand.count, 0);

  const handleCategoryClick = (id: string) => {
    onSelectCategory(id);
    setIsMobileExpanded(false);
  };

  return (
    <aside className={styles.sidebar}>
      {/* Mobile Toggle Bar (Visible on mobile/tablet <= 860px) */}
      <div
        className={styles.mobileSidebarToggle}
        onClick={() => setIsMobileExpanded((prev) => !prev)}
        role="button"
        tabIndex={0}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Filter size={16} color="var(--color-teal)" />
          <span style={{ fontWeight: 700, fontSize: 'var(--text-sm)', color: 'var(--color-dark)' }}>
            Category: {activeCatName}
          </span>
          {activeFilterCount > 0 && (
            <span className={styles.filterBadge}>{activeFilterCount}</span>
          )}
        </div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            fontSize: 'var(--text-xs)',
            color: 'var(--color-teal)',
            fontWeight: 600,
          }}
        >
          <span>{isMobileExpanded ? 'Close Filters' : 'Change Category'}</span>
          <ChevronDown
            size={16}
            style={{
              transform: isMobileExpanded ? 'rotate(180deg)' : 'none',
              transition: 'transform 0.2s ease',
            }}
          />
        </div>
      </div>

      <div className={`${styles.sidebarBody} ${isMobileExpanded ? styles.sidebarBodyOpen : ''}`}>
        {/* Categories */}
        <div className={styles.sidebarSection}>
          <div className={styles.sidebarHeading}>
            <span>Hardware Categories</span>
            <Layers size={14} />
          </div>
          <div className={styles.categorySearch}>
            <Search size={14} className={styles.categorySearchIcon} aria-hidden="true" />
            <input
              type="search"
              value={categoryQuery}
              onChange={(e) => setCategoryQuery(e.target.value)}
              placeholder="Search categories..."
              aria-label="Search hardware categories"
            />
            {categoryQuery && (
              <button
                type="button"
                className={styles.categorySearchClear}
                onClick={() => setCategoryQuery('')}
                aria-label="Clear category search"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div className={styles.categoryList}>
            {/* "All Categories" is a reset, not a match, so searching hides it. */}
            {!categoryQuery.trim() && (
              <button
                type="button"
                className={`${styles.categoryBtn} ${selectedCategoryId === 'all' ? styles.categoryBtnActive : ''}`}
                onClick={() => handleCategoryClick('all')}
              >
                <span>All Categories</span>
              </button>
            )}
            {visibleCategories.length === 0 && (
              <p className={styles.categoryEmpty}>No category matches “{categoryQuery.trim()}”.</p>
            )}
            {visibleCategories.map((cat) => (
              <React.Fragment key={cat.id}>
                <button
                  type="button"
                  className={`${styles.categoryBtn} ${
                    selectedCategoryId === cat.id ? styles.categoryBtnActive : ''
                  }`}
                  onClick={() => handleCategoryClick(cat.id)}
                >
                  <span>{cat.name}</span>
                </button>
                {/* Brand picker for the open category, as on shopping sites. */}
                {selectedCategoryId === cat.id && brands.length > 0 && (
                  <div className={styles.brandFilter}>
                    <label htmlFor="quote-brand-filter" className={styles.brandFilterLabel}>
                      Brand
                    </label>
                    <select
                      id="quote-brand-filter"
                      value={selectedBrand}
                      onChange={(e) => {
                        onSelectBrand(e.target.value);
                        setIsMobileExpanded(false);
                      }}
                      className={styles.brandFilterSelect}
                    >
                      <option value="all">All brands ({brandTotal})</option>
                      {brands.map((brand) => (
                        <option key={brand.id} value={brand.id}>
                          {brand.name} ({brand.count})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </React.Fragment>
            ))}
          </div>
        </div>

        {/* Global & In-Stock Toggles */}
        <div className={styles.sidebarSection}>
          <div className={styles.sidebarHeading}>
            <span>Filter &amp; Visibility</span>
            <Filter size={14} />
          </div>

          <label className={styles.checkboxItem}>
            <input
              type="checkbox"
              checked={inStockOnly}
              onChange={(e) => onToggleInStock(e.target.checked)}
            />
            <span>In Stock Only</span>
          </label>

          <label className={styles.checkboxItem} style={{ marginTop: '8px' }}>
            <input
              type="checkbox"
              checked={showIncompatible}
              onChange={(e) => setShowIncompatible(e.target.checked)}
            />
            <span>Show Incompatible Items</span>
          </label>
        </div>

        {/* Dynamic Spec Attributes for Selected Category */}
        {selectedCategoryId !== 'all' && categoryAttributes.length > 0 && (
          <div className={styles.sidebarSection}>
            <div className={styles.sidebarHeading}>
              <span>Specifications</span>
            </div>

            {categoryAttributes.map((attr) => (
              <div key={attr.id} className={styles.filterGroup}>
                <span className={styles.filterLabel}>{attr.label}</span>
                {attr.options.map((opt) => {
                  const isChecked = specFilters[attr.key]?.includes(opt) || false;
                  return (
                    <label key={opt} className={styles.checkboxItem}>
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => onToggleSpecFilter(attr.key, opt)}
                      />
                      <span>{opt}</span>
                    </label>
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}


