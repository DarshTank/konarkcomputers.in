"use client";

import React, { useState, useMemo, useEffect, useRef, useCallback, type CSSProperties } from 'react';
import { useQuote } from '@/contexts/QuoteContext';
import type { Product } from '@/lib/db/types';
import { QuoteSidebar } from './QuoteSidebar';
import { ProductCard } from './ProductCard';
import { QuoteSummary } from './QuoteSummary';
import { QuoteSubmissionModal } from './QuoteSubmissionModal';
import { ReportIssue } from './ReportIssue';
import { ReplaceBuildDialog } from './ReplaceBuildDialog';
import { EditCartDialog } from './EditCartDialog';
import { FloatingCartButton } from './FloatingCartButton';
import { ProductDetailsDialog } from './ProductDetailsDialog';
import {
  BUDGET_STEP_RUPEES,
  type BudgetRanges,
} from '@/lib/builds/price-points';
import { ArrowRight, Pencil, Search, ArrowUpDown, RefreshCw, X } from 'lucide-react';
import type { QuoteSort } from '@/lib/db/product-order';
import type { QuoteBrandOption } from '@/lib/db/catalog';
import { PageHero } from '@/components/PageHero/PageHero';
import { formatPaise, hardwarePricePaise } from '@/lib/pricing/calculator';
import styles from '../page.module.css';
import { PRODUCTS_PER_PAGE } from '../constants';

/** Nine fills the three-column catalogue grid exactly, leaving no ragged last row. */


type RecommendedBuild = {
  id: string;
  profileId: string;
  /** Full products, so a selected build can go straight into the quote cart. */
  parts: Product[];
  /** Parts only (the budget is measured against this). */
  totals: { grandTotalPaise: number };
  budgetUsePct: number;
  isStretch: boolean;
};

/** Where a chosen build goes: the edit card first, or straight to the details form. */
type BuildStep = 'edit' | 'details';

/** A build's id is reused for other budgets; its parts say which PC it really is. */
const buildKey = (build: RecommendedBuild) => build.parts.map((part) => part.id).join('|');

export function QuoteBuilder({
  products: initialProducts,
  initialTotal = 0,
  initialCategoryId = 'all',
  shuffleSeed,
  initialBrands = [],
  budgetRanges,
  intro,
}: {
  /** Server-rendered "how it works" block shown between the page hero and the builder. */
  /** How far the suggested-PC slider reaches for each processor family. */
  budgetRanges: BudgetRanges;
  intro?: React.ReactNode;
  /** Brands in the starting category (empty for All Categories). */
  initialBrands?: QuoteBrandOption[];
  products: Product[];
  initialTotal?: number;
  initialPageSize?: number;
  /** Category the server rendered the first page for (from ?category=). */
  initialCategoryId?: string;
  /** This visit's shuffle for the default order; sent with every page request. */
  shuffleSeed?: number;
}) {
  const {
    cart,
    addToQuote,
    clearQuote,
    showIncompatible,
    getCompatibility,
    setBudgetPaise,
    refreshProducts,
    totals,
  } = useQuote();

  const [products, setProducts] = useState<Product[]>(initialProducts);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>(initialCategoryId);
  const [searchTerm, setSearchTerm] = useState<string>('');
  /** searchTerm once typing pauses; this is what is sent to the server. */
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');
  const [searchedAllCategories, setSearchedAllCategories] = useState(false);
  /** Brand filter within the selected category; 'all' shows every brand. */
  const [selectedBrand, setSelectedBrand] = useState<string>('all');
  const [categoryBrands, setCategoryBrands] = useState<QuoteBrandOption[]>(initialBrands);
  const [inStockOnly, setInStockOnly] = useState<boolean>(false);
  // 'random' is the default "Sort by" (nothing chosen): a shuffled mix.
  const [sortBy, setSortBy] = useState<QuoteSort>('random');
  const [specFilters, setSpecFilters] = useState<Record<string, string[]>>({});
  /** The open step on the way to a quotation: the items (`edit` or `cart`), then the details form. */
  const [openStep, setOpenStep] = useState<BuildStep | 'cart' | null>(null);
  const closeStep = () => setOpenStep(null);
  /** Product shown in the details card, on top of either step. */
  const [detailsProduct, setDetailsProduct] = useState<Product | null>(null);
  /** The suggested PC now in the cart, perhaps edited since. */
  const [cartBuildKey, setCartBuildKey] = useState<string | null>(null);
  const catalogueRef = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(1);
  const [totalProducts, setTotalProducts] = useState(initialTotal);
  const [totalPages, setTotalPages] = useState(
    Math.max(1, Math.ceil(initialTotal / PRODUCTS_PER_PAGE))
  );
  // Nothing to wait for when the server already sent the first page.
  const [productsLoading, setProductsLoading] = useState(initialProducts.length === 0);
  const [productsError, setProductsError] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);
  /** True until the effect has decided whether it can reuse the server's page. */
  const hasServerPage = useRef(initialProducts.length > 0);
  const [platform, setPlatform] = useState<'intel' | 'ryzen'>('intel');
  const [recommendedBuilds, setRecommendedBuilds] = useState<RecommendedBuild[]>([]);
  const [buildLoading, setBuildLoading] = useState(false);
  const [buildError, setBuildError] = useState<string | null>(null);
  // Suggestions are opt-in. Someone who came to browse parts should not have a whole
  // PC generated at them just because they nudged the budget slider.
  const [showSuggestions, setShowSuggestions] = useState(false);
  /** A suggested PC waiting for the customer to confirm it may replace their parts. */
  const [pendingBuild, setPendingBuild] = useState<{ build: RecommendedBuild; step: BuildStep } | null>(null);
  const cancelPendingBuild = useCallback(() => setPendingBuild(null), []);
  // Worked out when the catalogue changes, not here (see lib/builds/budget-ranges.ts).
  // Both ends are whole steps, so the slider can always reach them.
  const { min: budgetMinRupees, max: budgetMaxRupees } = budgetRanges[platform];
  const budgetStepRupees = BUDGET_STEP_RUPEES;
  const budgetOptions = Array.from(
    { length: Math.round((budgetMaxRupees - budgetMinRupees) / budgetStepRupees) + 1 },
    (_, index) => budgetMinRupees + index * budgetStepRupees
  );
  // The slider only steers the suggestions. It becomes the quote's budget when the
  // customer selects one of the suggested PCs, never before, so someone picking
  // parts by hand gets no budget at all.
  // Until the customer moves it, it stands at the lowest price of the range.
  const [chosenBudgetRupees, setTargetBudgetRupees] = useState<number | null>(null);
  const targetBudgetRupees = chosenBudgetRupees ?? budgetMinRupees;
  const selectedBudgetRupees = Math.min(
    budgetMaxRupees,
    Math.max(
      budgetMinRupees,
      budgetMinRupees +
        Math.round((targetBudgetRupees - budgetMinRupees) / budgetStepRupees) * budgetStepRupees
    )
  );
  const targetBudgetPaise = selectedBudgetRupees * 100;

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchTerm.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  useEffect(() => {
    // The server rendered page 1 of the starting category. Refetching it on
    // mount would throw that away and leave the grid empty until it returned.
    if (hasServerPage.current) {
      hasServerPage.current = false;
      if (page === 1 && selectedCategoryId === initialCategoryId && !inStockOnly && !debouncedSearch && sortBy === 'random' && selectedBrand === 'all' && refreshToken === 0) {
        refreshProducts(initialProducts);
        return;
      }
    }

    let cancelled = false;
    setProductsLoading(true);
    setProductsError(null);
    const query = new URLSearchParams({
      page: String(page),
      pageSize: String(PRODUCTS_PER_PAGE),
      category: selectedCategoryId,
      stock: inStockOnly ? 'in_stock' : 'all',
    });
    if (debouncedSearch) query.set('search', debouncedSearch);
    query.set('sort', sortBy);
    if (selectedCategoryId !== 'all' && selectedBrand !== 'all') query.set('brand', selectedBrand);
    if (sortBy === 'random' && shuffleSeed) query.set('seed', String(shuffleSeed));

    fetch(`/api/quote/products?${query}`)
      .then(async (response) => {
        if (!response.ok) {
          const data = await response.json().catch(() => null);
          throw new Error(data?.error || 'Unable to load products');
        }
        return response.json();
      })
      .then((data) => {
        if (cancelled) return;
        const nextProducts = data.products || [];
        setProducts(nextProducts);
        setSearchedAllCategories(data.searchedAllCategories === true);
        setCategoryBrands(Array.isArray(data.brands) ? data.brands : []);
        refreshProducts(nextProducts);
        setTotalProducts(data.pagination?.total || 0);
        setTotalPages(data.pagination?.totalPages || 1);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setProducts([]);
          setProductsError(error instanceof Error ? error.message : 'Unable to load products');
        }
      })
      .finally(() => {
        if (!cancelled) setProductsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [page, selectedCategoryId, initialCategoryId, inStockOnly, debouncedSearch, sortBy, selectedBrand, shuffleSeed, refreshToken, refreshProducts]);

  useEffect(() => {
    setPage(1);
  }, [selectedCategoryId, inStockOnly, debouncedSearch, sortBy, selectedBrand]);

  useEffect(() => {
    if (!showSuggestions) {
      setRecommendedBuilds([]);
      setBuildError(null);
      return;
    }

    const controller = new AbortController();
    setBuildLoading(true);
    setBuildError(null);
    fetch('/api/builds', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform, budgetPaise: targetBudgetPaise }),
      signal: controller.signal,
    })
      .then(async (response) => {
        const data = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(data?.message || 'Unable to generate a matching PC build.');
        }
        return data;
      })
      .then((data) => {
        if (!controller.signal.aborted) {
          setRecommendedBuilds(data.builds || []);
          if (!data.builds?.length) {
            setBuildError('No complete build is available in this price range for the selected processor family.');
          }
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setRecommendedBuilds([]);
          setBuildError(error instanceof Error ? error.message : 'Unable to generate a matching PC build.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setBuildLoading(false);
      });

    return () => controller.abort();
  }, [targetBudgetPaise, platform, showSuggestions]);

  // Live real-time response if quote page is disabled while active
  useEffect(() => {
    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel('konark_settings_channel');
      bc.onmessage = (event) => {
        if (event.data?.type === 'QUOTE_VISIBILITY_CHANGED' && event.data.enabled === false) {
          window.location.reload();
        }
      };
    }
    const handleStorage = (e: StorageEvent) => {
      if (e.key === 'konark_quote_enabled' && e.newValue === 'false') {
        window.location.reload();
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => {
      if (bc) bc.close();
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const handleToggleSpecFilter = (key: string, value: string) => {
    setSpecFilters((prev) => {
      const existing = prev[key] || [];
      const next = existing.includes(value)
        ? existing.filter((v) => v !== value)
        : [...existing, value];
      return { ...prev, [key]: next };
    });
  };

  /**
   * Puts a suggested build into the quote cart and opens the edit card, or the same
   * details form a hand-picked selection uses, so every route produces one quote and
   * one emailed PDF.
   */
  const handleChooseBuild = (build: RecommendedBuild, step: BuildStep) => {
    // This PC is already in the cart: go on editing it rather than start over.
    const isInCart = cart.length > 0 && cartBuildKey === buildKey(build);
    const isUnchanged =
      isInCart &&
      cart.length === build.parts.length &&
      cart.every((item) => item.qty === 1 && build.parts.some((part) => part.id === item.product.id));
    if (isInCart && (step === 'edit' || isUnchanged)) {
      setOpenStep(step);
      return;
    }
    // A complete PC replaces the cart rather than piling on top of it, but the
    // customer's own picks are theirs to lose, so never discard them silently.
    if (cart.length > 0) {
      setPendingBuild({ build, step });
      return;
    }
    applyBuild(build, step);
  };

  const applyBuild = (build: RecommendedBuild, step: BuildStep) => {
    setPendingBuild(null);
    clearQuote();
    build.parts.forEach((part) => addToQuote(part, 1));
    // Picking a suggested PC is what fixes the budget for this quotation.
    setBudgetPaise(targetBudgetPaise);
    setCartBuildKey(buildKey(build));
    setOpenStep(step);
  };

  // An emptied cart no longer holds the suggested PC.
  useEffect(() => {
    if (cart.length === 0 && openStep === null) setCartBuildKey(null);
  }, [cart.length, openStep]);

  /** Closes the open card and brings the customer to the parts catalogue. */
  const goToCatalogue = () => {
    closeStep();
    // After the card has closed and the page can scroll again.
    setTimeout(() => catalogueRef.current?.scrollIntoView({ block: 'start' }), 50);
  };

  /** From the cart: stay at the same product, unless the catalogue is still further down. */
  const continueShopping = () => {
    const top = catalogueRef.current?.getBoundingClientRect().top ?? 0;
    if (top > window.innerHeight / 2) goToCatalogue();
    else closeStep();
  };

  // Filter & Sort Products
  const displayedProducts = useMemo(() => {
    let result = products.filter((p) => p.isActive);

    // Category filter (skipped when the search found nothing in this category
    // and the server answered with matches from every category instead)
    if (selectedCategoryId !== 'all' && !searchedAllCategories) {
      result = result.filter((p) => p.categoryId === selectedCategoryId);
    }

    // In-Stock filter
    if (inStockOnly) {
      result = result.filter((p) => p.stock.status === 'in_stock');
    }

    // Search is done on the server across the whole catalog (see
    // searchQuoteProducts), not here: filtering here only saw the current page.

    // Spec attributes filter
    for (const [key, values] of Object.entries(specFilters)) {
      if (values && values.length > 0 && !searchedAllCategories) {
        result = result.filter((p) => {
          const specVal = p.specs[key];
          if (specVal === undefined) return false;
          return values.includes(String(specVal));
        });
      }
    }

    // Map with compatibility status
    const mapped = result.map((p) => {
      const compat = getCompatibility(p);
      return { product: p, compat };
    });

    // Incompatible filter: hide unless showIncompatible is toggled
    const filteredByCompat = showIncompatible
      ? mapped
      : mapped.filter((item) => item.compat.status !== 'incompatible');

    // Compatible products first, incompatible last. Within each group the order
    // is the server's (the chosen sort, applied across the whole catalog); the
    // sort is stable, so it is kept.
    filteredByCompat.sort((a, b) => {
      const orderMap = { compatible: 1, check: 2, neutral: 3, incompatible: 4 };
      return (orderMap[a.compat.status] || 3) - (orderMap[b.compat.status] || 3);
    });

    return filteredByCompat.map((item) => item.product);
  }, [
    products,
    selectedCategoryId,
    inStockOnly,
    searchedAllCategories,
    specFilters,
    showIncompatible,
    getCompatibility,
  ]);

  return (
    <div className={styles.quotePage}>
      <PageHero
        title="PC Builder: Build Your Custom PC Online"
        breadcrumb={[
          { label: 'Home', href: '/' },
          { label: 'PC Builder' },
        ]}
      >
        <ReportIssue />
      </PageHero>

      {intro}

      {/* Main 3-Column Workspace */}
      <div className={styles.quoteWorkspace}>
        <div className={styles.quoteSetup}>
            <section
              className={`${styles.buildRecommendations} ${showSuggestions ? '' : styles.buildPromo}`}
              aria-labelledby="build-recommendations-title"
            >
              <div className={styles.buildRecommendationHeader}>
                <div>
                  <span className={styles.sectionEyebrow}>Complete PC suggestions</span>
                  <h2 id="build-recommendations-title">Build around your processor</h2>
                  <p>
                    {showSuggestions
                      ? 'Every suggestion includes the required parts and stays within the selected budget range.'
                      : 'Want a ready-made PC? We can put together complete, compatible builds for your budget. Or just search the catalogue below and pick parts yourself.'}
                  </p>
                </div>
                {showSuggestions && (
                  <div className={styles.platformToggle} role="group" aria-label="Processor family">
                    <button
                      type="button"
                      className={platform === 'intel' ? styles.platformActive : ''}
                      onClick={() => setPlatform('intel')}
                    >
                      Intel
                    </button>
                    <button
                      type="button"
                      className={platform === 'ryzen' ? styles.platformActive : ''}
                      onClick={() => setPlatform('ryzen')}
                    >
                      Ryzen
                    </button>
                  </div>
                )}
              </div>

              {!showSuggestions ? (
                <div className={styles.buildOptIn}>
                  <button
                    type="button"
                    className={styles.suggestButton}
                    onClick={() => setShowSuggestions(true)}
                  >
                    Suggest complete PCs
                    <ArrowRight size={20} aria-hidden="true" />
                  </button>
                  <span>Prefer to choose your own parts? Carry on to the catalogue below.</span>
                </div>
              ) : (
                <>
                  {/* The budget only means anything once suggestions are on, so the slider
                      lives here rather than above the whole page. */}
                  <div className={styles.budgetBar}>
                    <div>
                      <strong>Set a build budget</strong>
                      <span>
                        Choose a target from ₹{budgetMinRupees.toLocaleString('en-IN')} to ₹{budgetMaxRupees.toLocaleString('en-IN')}. It is set on your quote when you pick a PC.
                      </span>
                    </div>
                    <div className={styles.budgetControls}>
                      <div className={styles.budgetSliderGroup}>
                        <label htmlFor="quote-budget" className={styles.srOnly}>Budget in rupees</label>
                        <input
                          id="quote-budget"
                          type="range"
                          min={budgetMinRupees}
                          max={budgetMaxRupees}
                          step={budgetStepRupees}
                          value={selectedBudgetRupees}
                          onChange={(event) => setTargetBudgetRupees(Number(event.target.value))}
                          className={styles.budgetInput}
                        />
                        <div className={styles.budgetBreakpoints} aria-hidden="true">
                          {budgetOptions.map((amount) => (
                            <span
                              key={amount}
                              // Positioned by value, not by array index, so a tick sits under
                              // the thumb when the slider is on that amount. The CSS insets each
                              // tick by half the thumb so the ends line up with the thumb's stops.
                              style={{
                                '--tick': `${(amount - budgetMinRupees) / (budgetMaxRupees - budgetMinRupees)}`,
                              } as CSSProperties}
                            >
                              {amount / 1000}k
                            </span>
                          ))}
                        </div>
                      </div>
                      <output className={styles.budgetOutput} htmlFor="quote-budget">
                        {formatPaise(selectedBudgetRupees * 100)}
                      </output>
                    </div>
                  </div>

                  {buildLoading ? (
                    <p className={styles.buildMessage}>Finding compatible {platform === 'intel' ? 'Intel' : 'Ryzen'} builds...</p>
                  ) : buildError ? (
                    <p className={styles.buildMessage}>{buildError}</p>
                  ) : (
                    <div className={styles.buildGrid}>
                      {recommendedBuilds.map((build) => (
                        <article key={build.id} className={styles.buildCard}>
                          <div className={styles.buildCardTop}>
                            <div>
                              <span className={styles.buildProfile}>{build.profileId}</span>
                              <h3>{platform === 'intel' ? 'Intel' : 'Ryzen'} complete PC</h3>
                            </div>
                            {/* The same total the cart and the quotation will show. */}
                            <div className={styles.buildPrice}>
                              <strong>{formatPaise(build.totals.grandTotalPaise)}</strong>
                            </div>
                          </div>
                          <p className={styles.buildRange}>
                            {build.isStretch ? 'Stretch option' : 'Within target'} · {Math.round(build.budgetUsePct)}% of budget
                          </p>
                          <ul className={styles.buildParts}>
                            {build.parts.map((part) => (
                              <li key={part.id}>
                                <span>{part.name}</span>
                                <strong>{formatPaise(hardwarePricePaise(part.pricing))}</strong>
                              </li>
                            ))}
                          </ul>
                          <div className={styles.buildActions}>
                            <button
                              type="button"
                              className={styles.editBuildButton}
                              onClick={() => handleChooseBuild(build, 'edit')}
                            >
                              <Pencil size={16} aria-hidden="true" /> Edit this PC
                            </button>
                            <button
                              type="button"
                              className={styles.selectBuildButton}
                              onClick={() => handleChooseBuild(build, 'details')}
                            >
                              Select this PC &amp; get quotation
                            </button>
                          </div>
                        </article>
                      ))}
                    </div>
                  )}

                  <button
                    type="button"
                    className={styles.hideSuggestionsButton}
                    onClick={() => setShowSuggestions(false)}
                  >
                    Hide suggestions and browse parts instead
                  </button>
                </>
              )}
            </section>

        </div>

        <div className={styles.mainContainer} ref={catalogueRef}>
          {/* Left Sidebar */}
          <QuoteSidebar
            selectedCategoryId={selectedCategoryId}
            onSelectCategory={(id) => {
              if (id !== selectedCategoryId) {
                // A brand belongs to its category; the new one loads its own list.
                setSelectedBrand('all');
                setCategoryBrands([]);
              }
              setSelectedCategoryId(id);
              setSpecFilters({});
            }}
            brands={categoryBrands}
            selectedBrand={selectedBrand}
            onSelectBrand={setSelectedBrand}
            specFilters={specFilters}
            onToggleSpecFilter={handleToggleSpecFilter}
            inStockOnly={inStockOnly}
            onToggleInStock={setInStockOnly}
          />

          {/* Center Product Catalog */}
          <main className={styles.catalogArea}>
            <div className={styles.catalogToolbar}>
              <div className={styles.searchWrap}>
                <Search size={16} className={styles.searchIcon} />
                <input
                  type="search"
                  placeholder="Search by product, brand or spec: e.g. 16GB RAM, Samsung SSD, RTX 5060"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') setSearchTerm('');
                  }}
                  className={styles.searchInput}
                  aria-label="Search hardware catalog"
                  autoComplete="off"
                  enterKeyHint="search"
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    aria-label="Clear search"
                    title="Clear search"
                    style={{
                      position: 'absolute',
                      right: '10px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      color: 'var(--color-text-muted)',
                      display: 'flex',
                      padding: '4px',
                    }}
                  >
                    <X size={16} />
                  </button>
                )}
              </div>

              <div className={styles.toolbarToggles}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <ArrowUpDown size={14} color="var(--color-text-secondary)" />
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as QuoteSort)}
                    className={styles.selectInput}
                    style={{ background: 'var(--color-surface)', color: 'var(--color-dark)', borderColor: 'var(--color-border)' }}
                    aria-label="Sort products"
                  >
                    <option value="random">Sort by</option>
                    <option value="price_asc">Price: Low to High</option>
                    <option value="price_desc">Price: High to Low</option>
                    <option value="name">Product Name (A-Z)</option>
                  </select>
                </div>

                <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>
                  {totalProducts} items
                </span>
                <button
                  type="button"
                  className={styles.refreshButton}
                  onClick={() => setRefreshToken((current) => current + 1)}
                  disabled={productsLoading}
                  aria-label="Refresh product catalog"
                  title="Refresh product catalog"
                >
                  <RefreshCw size={14} className={productsLoading ? styles.refreshing : ''} />
                  Refresh
                </button>
              </div>
            </div>

            {!productsLoading && !productsError && debouncedSearch && searchedAllCategories && totalProducts > 0 && (
              <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)', margin: '0 0 12px' }}>
                No matches for &ldquo;{debouncedSearch}&rdquo; in this category, so we&rsquo;re showing matches from all categories.
              </p>
            )}

            {/* Products Grid */}
            {productsLoading ? (
              <div className={styles.emptyState}>Loading products...</div>
            ) : productsError ? (
              <div className={styles.emptyState}>
                <p>{productsError}</p>
                <button
                  type="button"
                  className="btn btn--outline"
                  onClick={() => window.location.reload()}
                  style={{ marginTop: '16px', color: 'var(--color-dark)', borderColor: 'var(--color-border)' }}
                >
                  Retry
                </button>
              </div>
            ) : displayedProducts.length > 0 ? (
              <div className={styles.productGrid}>
                {displayedProducts.map((product) => (
                  <ProductCard key={product.id} product={product} />
                ))}
              </div>
            ) : (
              <div
                style={{
                  background: 'var(--color-white)',
                  padding: '40px',
                  borderRadius: 'var(--radius-lg)',
                  textAlign: 'center',
                  border: '1px solid var(--color-border)',
                }}
              >
                <p style={{ color: 'var(--color-text-muted)' }}>
                  {debouncedSearch
                    ? <>No products found for &ldquo;{debouncedSearch}&rdquo;. Try fewer words, a brand name, or a size like &ldquo;1TB&rdquo;.</>
                    : 'No products matched your active filters or compatibility criteria.'}
                </p>
                <button
                  type="button"
                  className="btn btn--outline"
                  onClick={() => {
                    setSelectedCategoryId('all');
                    setSelectedBrand('all');
                    setCategoryBrands([]);
                    setSearchTerm('');
                    setSpecFilters({});
                  }}
                  style={{ marginTop: '16px', color: 'var(--color-dark)', borderColor: 'var(--color-border)' }}
                >
                  Reset All Filters
                </button>
              </div>
            )}

            {!productsLoading && totalPages > 1 && (
              <div className={styles.pagination}>
                <button
                  type="button"
                  className="btn btn--outline"
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                  disabled={page === 1}
                >
                  Previous
                </button>
                <span>Page {page} of {totalPages}</span>
                <button
                  type="button"
                  className="btn btn--outline"
                  onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
                  disabled={page === totalPages}
                >
                  Next
                </button>
              </div>
            )}
          </main>

          {/* Right Sticky Summary Drawer */}
          <QuoteSummary onOpenForm={() => setOpenStep('details')} />
        </div>
      </div>

      <FloatingCartButton onOpen={() => setOpenStep('cart')} />

      {/* Step 1: check or edit the items */}
      <EditCartDialog
        isOpen={openStep === 'edit' || openStep === 'cart'}
        asCart={openStep === 'cart'}
        onClose={closeStep}
        onAddMore={openStep === 'cart' ? continueShopping : goToCatalogue}
        onContinue={() => setOpenStep('details')}
        onViewDetails={setDetailsProduct}
      />

      {/* Step 2: the customer's details */}
      <QuoteSubmissionModal
        isOpen={openStep === 'details'}
        onClose={closeStep}
        onEditItems={() => setOpenStep('edit')}
        onViewDetails={setDetailsProduct}
      />

      {detailsProduct && (
        <ProductDetailsDialog
          key={detailsProduct.id}
          product={detailsProduct}
          onClose={() => setDetailsProduct(null)}
        />
      )}

      {pendingBuild && (
        <ReplaceBuildDialog
          current={{
            itemCount: cart.reduce((sum, item) => sum + item.qty, 0),
            totalPaise: totals.grandTotalPaise,
          }}
          next={{
            title: `${platform === 'intel' ? 'Intel' : 'Ryzen'} complete PC`,
            profile: pendingBuild.build.profileId,
            partCount: pendingBuild.build.parts.length,
            totalPaise: pendingBuild.build.totals.grandTotalPaise,
          }}
          onConfirm={() => applyBuild(pendingBuild.build, pendingBuild.step)}
          onCancel={cancelPendingBuild}
        />
      )}
    </div>
  );
}

