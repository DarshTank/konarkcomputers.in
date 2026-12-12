"use client";

import React, { createContext, useContext, useState, useMemo, useEffect, useCallback } from 'react';
import type { Product, Category, AttributeDefinition, CompatibilityRule, TaxSettings, QuoteSwapSnapshot, ServiceItem } from '@/lib/db/types';
import type { DeviceContext, CompatResult } from '@/lib/compat/types';
import { evaluateProductCompatibility, validateCartConflicts } from '@/lib/compat/engine';
import { calculateTotals, type LineItem } from '@/lib/pricing/calculator';
import { resolveAppliedServices } from '@/lib/pricing/applied-services';

export interface CartItem {
  product: Product;
  qty: number;
}

interface QuoteContextValue {
  cart: CartItem[];
  deviceContext: DeviceContext;
  setDeviceContext: React.Dispatch<React.SetStateAction<DeviceContext>>;
  addToQuote: (product: Product, qty?: number) => void;
  removeFromQuote: (productId: string) => void;
  updateQty: (productId: string, qty: number) => void;
  clearQuote: () => void;
  showIncompatible: boolean;
  setShowIncompatible: (show: boolean) => void;
  customerStateCode: number;
  setCustomerStateCode: (code: number) => void;
  getCompatibility: (candidate: Product) => CompatResult;
  cartConflicts: string[];
  /** Parts only. Drives the sidebar figure and the budget check. */
  totals: ReturnType<typeof calculateTotals>;
  /** Parts + the selected service charges. Shown at checkout only. */
  totalsWithServices: ReturnType<typeof calculateTotals>;
  services: ServiceItem[];
  /** The service charges applied to every quotation. Not customer-selectable. */
  appliedServices: ServiceItem[];
  serviceChargePaise: number;
  categories: Category[];
  attributes: AttributeDefinition[];
  rules: CompatibilityRule[];
  taxSettings: TaxSettings;
  budgetPaise?: number;
  setBudgetPaise: (budget: number | undefined) => void;
  overBudget: boolean;
  swapProduct: (productId: string, replacement: Product) => boolean;
  refreshProducts: (products: Product[]) => void;
  selectedSwaps: QuoteSwapSnapshot[];
}

const QuoteContext = createContext<QuoteContextValue | null>(null);

export function QuoteProvider({
  children,
  initialCategories,
  initialAttributes,
  initialRules,
  initialTaxSettings,
  initialServices = [],
}: {
  children: React.ReactNode;
  initialCategories: Category[];
  initialAttributes: AttributeDefinition[];
  initialRules: CompatibilityRule[];
  initialTaxSettings: TaxSettings;
  initialServices?: ServiceItem[];
}) {
  const [cart, setCart] = useState<CartItem[]>([]);
  const [deviceContext, setDeviceContext] = useState<DeviceContext>({});
  const [showIncompatible, setShowIncompatible] = useState<boolean>(false);
  const [customerStateCode, setCustomerStateCode] = useState<number>(initialTaxSettings.shopStateCode || 24);
  const [budgetPaise, setBudgetPaise] = useState<number | undefined>(4000000);
  const [selectedSwaps, setSelectedSwaps] = useState<QuoteSwapSnapshot[]>([]);

  // Service charges the shop adds to every quotation. The customer does not
  // choose these, so the same rule runs here and in the quote API and the two
  // cannot disagree about what is billed.
  const appliedServices = useMemo(
    () => resolveAppliedServices(initialServices),
    [initialServices]
  );

  // Load cart from sessionStorage on client mount
  useEffect(() => {
    try {
      const savedCart = sessionStorage.getItem('konark_quote_cart');
      const savedContext = sessionStorage.getItem('konark_device_context');
      if (savedCart) setCart(JSON.parse(savedCart));
      if (savedContext) setDeviceContext(JSON.parse(savedContext));
      const savedBudget = sessionStorage.getItem('konark_quote_budget');
      if (savedBudget) setBudgetPaise(Number(savedBudget));
      const savedSwaps = sessionStorage.getItem('konark_quote_swaps');
      if (savedSwaps) setSelectedSwaps(JSON.parse(savedSwaps));
    } catch {}
  }, []);

  // Save cart to sessionStorage
  useEffect(() => {
    try {
      sessionStorage.setItem('konark_quote_cart', JSON.stringify(cart));
      sessionStorage.setItem('konark_device_context', JSON.stringify(deviceContext));
      if (budgetPaise === undefined) sessionStorage.removeItem('konark_quote_budget');
      else sessionStorage.setItem('konark_quote_budget', String(budgetPaise));
      sessionStorage.setItem('konark_quote_swaps', JSON.stringify(selectedSwaps));
    } catch {}
  }, [cart, deviceContext, budgetPaise, selectedSwaps]);

  const swapProduct = (productId: string, replacement: Product): boolean => {
    const result = getCompatibility(replacement);
    if (result.status === 'incompatible') return false;
    setCart((prev) => prev.map((item) =>
      item.product.id === productId ? { ...item, product: replacement } : item
    ));
    setSelectedSwaps((prev) => [
      ...prev.filter((swap) => swap.originalProductId !== productId),
      {
        originalProductId: productId,
        replacementProductId: replacement.id,
        replacementName: replacement.name,
        selectedAt: { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 },
      },
    ]);
    return true;
  };

  const refreshProducts = useCallback((products: Product[]) => {
    const byId = new Map(products.map((product) => [product.id, product]));
    setCart((prev) => prev.map((item) => {
      const current = byId.get(item.product.id);
      return current ? { ...item, product: current } : item;
    }));
  }, []);

  const addToQuote = (product: Product, qty = 1) => {
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.product.id === product.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: next[idx].qty + qty };
        return next;
      }
      return [...prev, { product, qty }];
    });
  };

  const removeFromQuote = (productId: string) => {
    setCart((prev) => prev.filter((i) => i.product.id !== productId));
  };

  const updateQty = (productId: string, qty: number) => {
    if (qty <= 0) {
      removeFromQuote(productId);
      return;
    }
    setCart((prev) =>
      prev.map((i) => (i.product.id === productId ? { ...i, qty: Math.min(100, qty) } : i))
    );
  };

  const clearQuote = () => {
    setCart([]);
  };

  // Convert for compatibility engine
  const compatCart = useMemo(() => {
    return cart.map((i) => ({
      product: {
        id: i.product.id,
        name: i.product.name,
        categoryId: i.product.categoryId,
        brandId: i.product.brandId,
        brandName: i.product.brandName || i.product.brandId,
        specs: i.product.specs,
        compat: i.product.compat,
        condition: i.product.condition,
      },
      qty: i.qty,
    }));
  }, [cart]);

  const getCompatibility = (candidate: Product): CompatResult => {
    const candidateCompat = {
      id: candidate.id,
      name: candidate.name,
      categoryId: candidate.categoryId,
      brandId: candidate.brandId,
      brandName: candidate.brandName || candidate.brandId,
      specs: candidate.specs,
      compat: candidate.compat,
      condition: candidate.condition,
    };

    return evaluateProductCompatibility({
      cart: compatCart,
      candidate: candidateCompat,
      categories: initialCategories,
      attributes: initialAttributes,
      rules: initialRules,
      deviceContext,
    });
  };

  const cartConflicts = useMemo(() => {
    const res = validateCartConflicts(compatCart, initialCategories, initialAttributes, initialRules);
    return res.warnings;
  }, [compatCart, initialCategories, initialAttributes, initialRules]);

  // Live Pricing Totals
  const totals = useMemo(() => {
    const lineItems: LineItem[] = cart.map((i) => ({
      productId: i.product.id,
      qty: i.qty,
      unitPricePaise: i.product.pricing.pricePaise,
      priceIncludesGst: i.product.pricing.priceIncludesGst,
      gstRateBps: i.product.pricing.gstRateBps,
      hsnCode: i.product.pricing.hsnCode,
    }));

    return calculateTotals(lineItems, {
      shopStateCode: initialTaxSettings.shopStateCode || 24,
      customerStateCode,
      roundOff: initialTaxSettings.roundOff,
    });
  }, [cart, customerStateCode, initialTaxSettings]);

  const serviceLineItems = useMemo<LineItem[]>(
    () =>
      appliedServices
        .map((service) => ({
          productId: service.id,
          qty: 1,
          unitPricePaise: service.pricePaise,
          priceIncludesGst: service.priceIncludesGst,
          gstRateBps: service.gstRateBps,
          hsnCode: service.sacCode,
        })),
    [appliedServices]
  );

  // Recomputed over parts + services together rather than by adding two
  // rounded grand totals, so the round-off is applied once to the real sum.
  const totalsWithServices = useMemo(() => {
    if (serviceLineItems.length === 0) return totals;
    const partLineItems: LineItem[] = cart.map((i) => ({
      productId: i.product.id,
      qty: i.qty,
      unitPricePaise: i.product.pricing.pricePaise,
      priceIncludesGst: i.product.pricing.priceIncludesGst,
      gstRateBps: i.product.pricing.gstRateBps,
      hsnCode: i.product.pricing.hsnCode,
    }));
    return calculateTotals([...partLineItems, ...serviceLineItems], {
      shopStateCode: initialTaxSettings.shopStateCode || 24,
      customerStateCode,
      roundOff: initialTaxSettings.roundOff,
    });
  }, [cart, serviceLineItems, totals, customerStateCode, initialTaxSettings]);

  const serviceChargePaise = totalsWithServices.grandTotalPaise - totals.grandTotalPaise;

  // Budget is checked against parts only: the sidebar shows a parts figure, so
  // basing the verdict on anything else would contradict the number beside it.
  const overBudget = budgetPaise !== undefined && totals.grandTotalPaise > budgetPaise;

  return (
    <QuoteContext.Provider
      value={{
        cart,
        deviceContext,
        setDeviceContext,
        addToQuote,
        removeFromQuote,
        updateQty,
        clearQuote,
        showIncompatible,
        setShowIncompatible,
        customerStateCode,
        setCustomerStateCode,
        getCompatibility,
        cartConflicts,
        totals,
        totalsWithServices,
        services: initialServices,
        appliedServices,
        serviceChargePaise,
        categories: initialCategories,
        attributes: initialAttributes,
        rules: initialRules,
        taxSettings: initialTaxSettings,
        budgetPaise,
        setBudgetPaise,
        overBudget,
        swapProduct,
        refreshProducts,
        selectedSwaps,
      }}
    >
      {children}
    </QuoteContext.Provider>
  );
}

export function useQuote() {
  const ctx = useContext(QuoteContext);
  if (!ctx) {
    throw new Error('useQuote must be used within a QuoteProvider');
  }
  return ctx;
}
