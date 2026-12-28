"use client";

import React, { useState, useEffect, useMemo } from 'react';
import type { Product, Category, Brand, AttributeDefinition } from '@/lib/db/types';
import { bpsToPercent, catalogPricing, finalPricePaise, formatPaise, hardwarePricePaise, rupeesToPaise, withCostAndProfit } from '@/lib/pricing/calculator';
import {
  Plus,
  Search,
  Download,
  Upload,
  Copy,
  Edit2,
  Trash2,
  Check,
  X,
  RefreshCw,
} from 'lucide-react';
import styles from '../admin.module.css';
import { applyPlatformChoice, compatibleMemory, socketHint } from '@/lib/catalog/cpu-platforms';
import {
  applyCpuModel,
  clearCpuModel,
  findCpuModel,
  loadCpuModels,
  missingFromModel,
  type CpuModel,
} from '@/lib/catalog/cpu-models';
import {
  applyBoardModel,
  boardFromName,
  clearBoardModel,
  findBoardModel,
  loadBoardModels,
  missingFromBoard,
  type BoardModel,
} from '@/lib/catalog/board-models';
import { chipsetSockets } from '@/lib/catalog/chipsets';
import ModelSearchField from '../components/ModelSearchField';
import PriceFields from '../components/PriceFields';
import Pagination from '../components/Pagination';
import { useDialog } from '@/components/Dialog/DialogProvider';

const slugify = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

/** Sockets are shown with what fits them; every other option as it is. */
function optionLabel(option: string): string {
  const hint = socketHint(option) ?? chipsetSockets(option)?.join(' or ');
  return hint ? `${option} (${hint})` : option;
}

/** A brand and the categories the shop has its products in. */
type BrandWithCategories = Brand & { categoryIds?: string[] };

const SHOW_ALL_BRANDS = '__all__';

/** Visible brands with products in a category; all of them if there are none yet. */
function brandsInCategory(brands: BrandWithCategories[], categoryId: string | undefined): BrandWithCategories[] {
  const visible = brands.filter((brand) => brand.isActive !== false);
  const used = visible.filter((brand) => categoryId && brand.categoryIds?.includes(categoryId));
  return used.length > 0 ? used : visible;
}

type CategoryWithProductCount = Category & { productCount?: number };

// Shop time, whatever the computer's own time zone is.
const UPDATED_DATE = { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' } as const;
const UPDATED_TIME = { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' } as const;

/** For showing a change at once, before the list is loaded again. */
const justNow = () => ({ seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 });

export default function AdminProductsPage() {
  const dialog = useDialog();
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<CategoryWithProductCount[]>([]);
  const [brands, setBrands] = useState<BrandWithCategories[]>([]);
  /** The brand list is limited to the product's category until this is on. */
  const [showAllBrands, setShowAllBrands] = useState(false);
  const [attributes, setAttributes] = useState<AttributeDefinition[]>([]);

  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedStock, setSelectedStock] = useState('all');

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [totalProducts, setTotalProducts] = useState(0);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Modal State
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Partial<Product> | null>(null);
  const [saving, setSaving] = useState(false);

  // Quick edit price modal
  const [quickEditId, setQuickEditId] = useState<string | null>(null);
  // Set when categories/brands/attributes fail to load, so an outage is not
  // mistaken for an empty catalog ("All Categories (0)").
  const [metaError, setMetaError] = useState<string | null>(null);
  const [quickRupees, setQuickRupees] = useState('');

  // Search is sent to the server only after typing pauses, not on every keystroke.
  const [debouncedSearch, setDebouncedSearch] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchTerm.trim()), 350);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  // Categories, brands and attributes rarely change: load them on mount and
  // after mutations that can change category product counts, not per page/search.
  const loadMeta = async () => {
    try {
      const [catRes, brandRes, attrRes] = await Promise.all([
        fetch('/api/admin/categories'),
        fetch('/api/admin/brands'),
        fetch('/api/admin/attributes'),
      ]);
      const [catData, brandData, attrData] = await Promise.all([
        catRes.json(),
        brandRes.json(),
        attrRes.json(),
      ]);
      if (catData.categories) setCategories(catData.categories);
      if (brandData.brands) setBrands(brandData.brands);
      if (attrData.attributes) setAttributes(attrData.attributes);
      const failed = [catRes, brandRes, attrRes].findIndex((res) => !res.ok);
      setMetaError(failed === -1 ? null : ([catData, brandData, attrData][failed].error || 'Could not load catalog data.'));
    } catch (err) {
      console.warn('Failed to fetch catalog metadata:', err);
      setMetaError('Could not load catalog data. Check your connection and reload.');
    }
  };

  // Fetch the current page of products
  const loadProducts = async () => {
    try {
      const query = new URLSearchParams({ page: String(currentPage), pageSize: String(pageSize), search: debouncedSearch, category: selectedCategory, stock: selectedStock });
      const res = await fetch(`/api/admin/products?${query}`);
      const data = await res.json();
      if (data.products) setProducts(data.products);
      if (data.pagination) setTotalProducts(data.pagination.total);
    } catch (err) {
      console.warn('Failed to fetch data:', err);
    } finally {
    }
  };

  // Reload products and metadata (used after saves, imports and bulk actions)
  const loadData = async () => {
    await Promise.all([loadProducts(), loadMeta()]);
  };

  useEffect(() => {
    loadMeta();
  }, []);

  useEffect(() => {
    loadProducts();
  }, [currentPage, pageSize, debouncedSearch, selectedCategory, selectedStock]);

  // Reset page when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearch, selectedCategory, selectedStock]);

  // The API applies these filters server-side; this memo keeps compatibility with
  // older deployments that still return the complete catalog.
  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      const matchCat = selectedCategory === 'all' || p.categoryId === selectedCategory;
      const matchStock = selectedStock === 'all' || p.stock.status === selectedStock;
      const matchSearch =
        !searchTerm.trim() ||
        p.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        p.sku.toLowerCase().includes(searchTerm.toLowerCase());
      return matchCat && matchStock && matchSearch;
    });
  }, [products, selectedCategory, selectedStock, searchTerm]);

  // The API already returns the requested page. Keep the local filter only as
  // a compatibility fallback for older deployments that return all products.
  const paginatedProducts = useMemo(() => {
    const serverReturnedPage = totalProducts > products.length ||
      (currentPage > 1 && products.length > 0);
    if (serverReturnedPage) return filteredProducts;
    const start = (currentPage - 1) * pageSize;
    return filteredProducts.slice(start, start + pageSize);
  }, [filteredProducts, totalProducts, products.length, currentPage, pageSize]);

  const filterCategories = useMemo(
    () => categories.filter((category) => (category.productCount || 0) > 0),
    [categories]
  );

  const handleBulk = async (operation: 'activate' | 'deactivate' | 'publish' | 'unpublish' | 'delete') => {
    if (!selectedIds.length) return;
    if (operation === 'delete') {
      const count = selectedIds.length;
      const confirmed = await dialog.confirm({
        title: `Delete ${count} product${count === 1 ? '' : 's'}?`,
        message: 'The selected products will be removed permanently. This cannot be undone.',
        confirmLabel: 'Delete products',
        tone: 'danger',
      });
      if (!confirmed) return;
    }
    const res = await fetch('/api/admin/products', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'bulk', operation, ids: selectedIds }) });
    if (res.ok) { setSelectedIds([]); await loadData(); }
    else {
      const data = await res.json().catch(() => ({}));
      await dialog.alert({ title: `Bulk ${operation} failed`, message: data.error, tone: 'error' });
    }
  };

  const handleImportCSV = async (file: File) => {
    const csv = await file.text();
    const res = await fetch('/api/admin/products', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'import', csv }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      await dialog.alert({ title: 'CSV import failed', message: data.error, tone: 'error' });
      return;
    }
    await loadData();
    await dialog.alert({
      title: 'CSV imported',
      message: `${data.imported ?? 0} product row${data.imported === 1 ? '' : 's'} imported.`,
      tone: 'success',
    });
  };

  // Quick Price Save
  const handleQuickPriceSave = async (id: string) => {
    const product = products.find((p) => p.id === id);
    if (!product) return;
    // The cost price changes; the product keeps its profit %.
    const pricing = withCostAndProfit(product.pricing, { costPaise: rupeesToPaise(quickRupees) });
    try {
      const res = await fetch('/api/admin/products', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id,
          pricing,
        }),
      });
      if (res.ok) {
        setProducts((prev) =>
          prev.map((p) =>
            p.id === id ? { ...p, pricing, updatedAt: justNow() } : p
          )
        );
        setQuickEditId(null);
      } else {
        const data = await res.json().catch(() => ({}));
        await dialog.alert({ title: 'Price not updated', message: data.error || 'Failed to update the price.', tone: 'error' });
      }
    } catch (e) {
      await dialog.alert({ title: 'Price not updated', message: 'Check your connection and try again.', tone: 'error' });
    }
  };

  // Toggle Active
  const handleToggleActive = async (product: Product) => {
    const nextState = !product.isActive;
    try {
      const res = await fetch('/api/admin/products', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: product.id, isActive: nextState }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        await dialog.alert({ title: 'Status not changed', message: data.error || 'Please try again.', tone: 'error' });
        return;
      }
      setProducts((prev) =>
        prev.map((p) => (p.id === product.id ? { ...p, isActive: nextState, updatedAt: justNow() } : p))
      );
    } catch {}
  };

  // Delete Product
  const handleDelete = async (id: string) => {
    const name = products.find((p) => p.id === id)?.name;
    const confirmed = await dialog.confirm({
      title: 'Delete this product?',
      message: `${name ? `"${name}" will be` : 'The product will be'} removed permanently. This cannot be undone.`,
      confirmLabel: 'Delete product',
      tone: 'danger',
    });
    if (!confirmed) return;
    try {
      const res = await fetch(`/api/admin/products?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        await dialog.alert({ title: 'Product not deleted', message: data.error || 'Failed to delete the product.', tone: 'error' });
        return;
      }
      setProducts((prev) => prev.filter((p) => p.id !== id));
    } catch {
      await dialog.alert({ title: 'Product not deleted', message: 'Check your connection and try again.', tone: 'error' });
    }
  };

  // Duplicate Product
  const handleDuplicate = async (p: Product) => {
    const duplicated: Partial<Product> = {
      ...p,
      id: `prod-${Date.now()}`,
      sku: `${p.sku}-COPY`,
      name: `${p.name} (Copy)`,
      slug: `${p.slug}-copy`,
      // A copy still needs its own name and price, so customers must not see it yet.
      isPublished: false,
    };
    try {
      const res = await fetch('/api/admin/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(duplicated),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.product) throw new Error(data.error || 'Failed to copy the product.');
      setProducts((prev) => [data.product, ...prev]);
      await dialog.alert({
        title: 'Copy created',
        message: 'The copy is hidden from customers. Edit its name and price, then tick "Show on the quote page".',
        tone: 'success',
      });
    } catch (err: any) {
      await dialog.alert({ title: 'Product not copied', message: err.message || 'Check your connection and try again.', tone: 'error' });
    }
  };

  // Processor and motherboard models, each loaded the first time one is opened.
  const [cpuModels, setCpuModels] = useState<CpuModel[]>([]);
  const [boardModels, setBoardModels] = useState<BoardModel[]>([]);
  const [modelText, setModelText] = useState('');
  /** The name last filled in from a model, so the next model may replace it. */
  const [modelName, setModelName] = useState('');
  const editingId = editingProduct?.id;
  useEffect(() => setShowAllBrands(false), [editingId, isEditModalOpen]);
  const editingCategory = isEditModalOpen ? editingProduct?.categoryId : undefined;
  useEffect(() => {
    if (editingCategory === 'processor' && cpuModels.length === 0) loadCpuModels().then(setCpuModels).catch(() => {});
    if (editingCategory === 'motherboard' && boardModels.length === 0) loadBoardModels().then(setBoardModels).catch(() => {});
  }, [editingCategory, cpuModels.length, boardModels.length]);
  // A product named after a known model opens with that model shown.
  useEffect(() => {
    const name = products.find((p) => p.id === editingId)?.name ?? '';
    const known = editingCategory === 'motherboard' ? findBoardModel(boardModels, name) : findCpuModel(cpuModels, name);
    setModelText(known?.name ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when another product is opened
  }, [editingId, editingCategory, cpuModels, boardModels]);

  /** Takes over a picked model: its specs, its brand and, unless the shop wrote its own, its name. */
  const chooseModel = (text: string, model: CpuModel | BoardModel | undefined, specs?: Product['specs']) => {
    setModelText(text);
    if (!editingProduct || !model || !specs) return;
    const brand = brands.find((b) => b.id === model.name.split(' ')[0].toLowerCase());
    const ownName =
      editingProduct.name &&
      editingProduct.name !== modelName &&
      ![...cpuModels, ...boardModels].some((m) => m.name === editingProduct.name);
    const name = ownName ? editingProduct.name! : model.name;
    setModelName(name);
    setEditingProduct({
      ...withSpecs(editingProduct, specs),
      name,
      slug: ownName ? editingProduct.slug : slugify(name),
      // A model of a brand the shop does not have yet must not keep the old brand.
      brandId: brand?.id ?? '',
      brandName: brand?.name ?? '',
    });
  };

  // Spec inputs keep each attribute's stored type: yes/no fields stay
  // true/false, numbers stay numbers and multi-choice fields stay lists, so
  // the compatibility engine and build generator read them correctly.
  const setSpec = (key: string, value: Product['specs'][string] | undefined) => {
    if (!editingProduct) return;
    const specs = { ...editingProduct.specs };
    if (value === undefined) delete specs[key];
    else specs[key] = value;
    let product = editingProduct;
    // A new product's name and brand came from the model too, so they go with it.
    const dropModel = (name: string) => {
      setModelText('');
      if (product.id) return;
      product = { ...product, brandId: '', brandName: '', ...(product.name === name ? { name: '', slug: '' } : {}) };
    };
    let next = applyPlatformChoice(editingProduct.categoryId, specs, key, editingProduct.specs);

    // Another generation or socket means another processor: the old model's
    // cores, clocks and TDP must not stay behind.
    if (editingProduct.categoryId === 'processor' && (key === 'generation' || key === 'socket')) {
      const model = findCpuModel(cpuModels, modelText);
      if (model && ((next.generation && next.generation !== model.generation) || next.socket !== model.socket)) {
        next = clearCpuModel(next);
        dropModel(model.name);
      }
    }
    // Likewise a board: its slots and size do not carry over to another socket.
    if (editingProduct.categoryId === 'motherboard' && (key === 'chipset' || key === 'socket')) {
      const model = findBoardModel(boardModels, modelText) ?? (modelText ? boardFromName(modelText) : undefined);
      if (model && next.socket !== model.socket) {
        next = applyPlatformChoice('motherboard', { ...clearBoardModel(next), ...(next.chipset ? { chipset: next.chipset } : {}) }, 'socket');
        dropModel(model.name);
      }
    }
    setEditingProduct(withSpecs(product, next));
  };

  /** Single-choice compat keys are mirrored from the specs onto `compat`. */
  const withSpecs = (product: Partial<Product>, specs: Product['specs']): Partial<Product> => {
    const compat = { ...product.compat };
    for (const attr of attributes) {
      if (attr.categoryId !== product.categoryId || attr.type !== 'enum' || !attr.compatKey) continue;
      if (specs[attr.key] === undefined) delete compat[attr.key];
      else compat[attr.key] = specs[attr.key];
    }
    return { ...product, specs, compat };
  };

  const renderSpecInput = (attr: AttributeDefinition) => {
    const value = editingProduct?.specs?.[attr.key];

    if (attr.type === 'boolean') {
      return (
        <select
          value={value === true ? 'yes' : value === false ? 'no' : ''}
          onChange={(e) =>
            setSpec(attr.key, e.target.value === '' ? undefined : e.target.value === 'yes')
          }
          className={styles.formInput}
        >
          <option value="">Select...</option>
          <option value="yes">Yes</option>
          <option value="no">No</option>
        </select>
      );
    }

    if (attr.type === 'number') {
      return (
        <input
          type="number"
          step="any"
          min="0"
          value={typeof value === 'number' || typeof value === 'string' ? String(value) : ''}
          onChange={(e) =>
            setSpec(attr.key, e.target.value === '' ? undefined : Number(e.target.value))
          }
          placeholder={attr.unit ? `in ${attr.unit}` : undefined}
          className={styles.formInput}
        />
      );
    }

    if (attr.type === 'multi') {
      const selected = Array.isArray(value)
        ? value.map(String)
        : typeof value === 'string'
          ? value.split(',').map((v) => v.trim()).filter(Boolean)
          : [];
      const options = Array.from(new Set([...attr.options, ...selected]));
      if (options.length > 0) {
        const compatible = compatibleMemory(editingProduct?.categoryId, attr.key, editingProduct?.specs);
        return (
          <>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 16px', paddingTop: '6px' }}>
            {options.map((opt) => (
              <label
                key={opt}
                className={
                  !compatible ? undefined : compatible.includes(opt) ? styles.optionCompatible : styles.optionIncompatible
                }
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.9rem' }}
              >
                <input
                  type="checkbox"
                  checked={selected.includes(opt)}
                  // A wrong value already ticked can still be unticked.
                  disabled={!!compatible && !compatible.includes(opt) && !selected.includes(opt)}
                  onChange={(e) => {
                    const next = e.target.checked
                      ? options.filter((o) => o === opt || selected.includes(o))
                      : selected.filter((o) => o !== opt);
                    setSpec(attr.key, next.length > 0 ? next : undefined);
                  }}
                />
                {optionLabel(opt)}
              </label>
            ))}
          </div>
          {compatible && compatible.length > 1 && (
            <p className={styles.optionNote}>
              {compatible.join(' and ')} both work with this socket. Tick every type this product supports.
            </p>
          )}
          </>
        );
      }
      return (
        <input
          type="text"
          defaultValue={selected.join(', ')}
          onBlur={(e) => {
            const next = e.target.value.split(',').map((v) => v.trim()).filter(Boolean);
            setSpec(attr.key, next.length > 0 ? next : undefined);
          }}
          placeholder="Comma separated"
          className={styles.formInput}
        />
      );
    }

    return (
      <input
        type="text"
        value={typeof value === 'string' || typeof value === 'number' ? String(value) : ''}
        onChange={(e) => setSpec(attr.key, e.target.value === '' ? undefined : e.target.value)}
        className={styles.formInput}
      />
    );
  };

  // Save Modal Product
  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;
    // The browser does not check a locked field, so an empty brand is caught here.
    if (!editingProduct.brandId) {
      await dialog.alert({
        title: 'Brand missing',
        message: brandFromModel ? 'Choose the model first: it fills in the brand.' : 'Choose a brand for this product.',
        tone: 'error',
      });
      return;
    }
    setSaving(true);

    try {
      const isNew = !editingProduct.id || !products.some((p) => p.id === editingProduct.id);
      const url = '/api/admin/products';
      const method = isNew ? 'POST' : 'PUT';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editingProduct),
      });

      if (res.ok) {
        setIsEditModalOpen(false);
        setEditingProduct(null);
        await loadData();
      } else {
        const data = await res.json().catch(() => ({}));
        await dialog.alert({ title: 'Product not saved', message: data.error || 'Failed to save the product.', tone: 'error' });
      }
    } catch (err: any) {
      await dialog.alert({ title: 'Product not saved', message: err.message || 'Check your connection and try again.', tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  // Clear the site's cached catalog so changes made directly in the database
  // (scripts, Supabase dashboard) show up now instead of within 24 hours.
  const [clearingCache, setClearingCache] = useState(false);
  const handleClearCache = async () => {
    setClearingCache(true);
    try {
      const res = await fetch('/api/admin/cache', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not clear the cache');
      await loadData();
      await dialog.alert({
        title: 'Cache cleared',
        message: 'The website now shows the latest products, brands and categories.',
        tone: 'success',
      });
    } catch (err: any) {
      await dialog.alert({ title: 'Cache not cleared', message: err.message || 'Could not clear the cache.', tone: 'error' });
    } finally {
      setClearingCache(false);
    }
  };

  // CSV Export
  const handleExportCSV = async () => {
    try {
      const response = await fetch('/api/admin/products?format=csv');
      if (response.ok) {
        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `konark-products-${new Date().toISOString().slice(0, 10)}.csv`;
        link.click();
        URL.revokeObjectURL(url);
        return;
      }
    } catch {}
    // Keep the local fallback for offline/demo mode.
    const headers = ['id', 'sku', 'name', 'categoryId', 'brandId', 'costPrice', 'profitPercent', 'gstRate', 'hsnCode', 'condition', 'warranty', 'status'];
    const rows = products.map((p) => [
      p.id,
      p.sku,
      `"${p.name.replace(/"/g, '""')}"`,
      p.categoryId,
      p.brandId,
      (catalogPricing(p.pricing).costPaise / 100).toFixed(2),
      catalogPricing(p.pricing).profitBps / 100,
      `${p.pricing.gstRateBps / 100}%`,
      p.pricing.hsnCode,
      p.condition,
      p.warrantyMonths,
      p.stock.status,
    ]);

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `konark-products-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
  };

  // Processors and motherboards take their brand from the chosen model. It can
  // be set by hand only when the text typed there gives no brand.
  const brandFromModel = editingProduct?.categoryId === 'processor' || editingProduct?.categoryId === 'motherboard';
  const modelChosen =
    modelText !== '' &&
    (modelText === modelName ||
      Boolean(
        editingProduct?.categoryId === 'motherboard'
          ? findBoardModel(boardModels, modelText)
          : findCpuModel(cpuModels, modelText)
      ));
  const brandLocked = brandFromModel && (modelText === '' || (modelChosen && Boolean(editingProduct?.brandId)));

  const visibleBrands = brands.filter((b) => b.isActive !== false);
  const brandChoices = showAllBrands ? visibleBrands : brandsInCategory(brands, editingProduct?.categoryId);

  return (
    <div>
      <div className={styles.topBar}>
        <div>
          <h1 className={styles.pageTitle}>Product Management</h1>
          <p className={styles.pageSubtitle}>
            Add, update pricing, manage stock, and edit compatibility attributes.
          </p>
          {metaError && (
            <p role="alert" className={styles.loadErrorBanner}>
              {metaError}
            </p>
          )}
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            type="button"
            onClick={handleClearCache}
            disabled={clearingCache}
            className={styles.btnSecondary}
            title="Make the website show the latest database data now (use after editing the database directly)"
          >
            <RefreshCw size={14} />
            {clearingCache ? 'Clearing…' : 'Clear Cache'}
          </button>
          <button type="button" onClick={handleExportCSV} className={styles.btnSecondary}>
            <Download size={14} />
            Export CSV
          </button>
          <button
            type="button"
            // The form starts on the first category and brand, so they must be loaded.
            disabled={categories.length === 0 || brands.length === 0}
            onClick={() => {
              setEditingProduct({
                sku: `SKU-${Math.floor(1000 + Math.random() * 9000)}`,
                name: '',
                slug: '',
                categoryId: categories[0]?.id || 'ram',
                // Chosen by the admin: a preset brand is easily saved by mistake.
                brandId: '',
                description: '',
                specs: {},
                compat: {},
                condition: 'new',
                warrantyMonths: 12,
                pricing: {
                  // Empty on purpose: a preset price is easily published by mistake.
                  pricePaise: 0,
                  costPaise: 0,
                  profitBps: 0,
                  priceIncludesGst: false,
                  gstRateBps: 1800,
                  hsnCode: '847330',
                },
                stock: { status: 'in_stock', qty: 10 },
                isActive: true,
                isPublished: true,
                searchKeywords: [],
                images: [],
              });
              setIsEditModalOpen(true);
            }}
            className="btn btn--primary"
            style={{ minHeight: '38px', padding: '6px 14px', fontSize: 'var(--text-xs)' }}
          >
            <Plus size={14} />
            New Product
          </button>
        </div>
      </div>

      <div className={styles.adminContent}>
        <div className={styles.tableCard}>
          {/* Toolbar */}
          <div className={styles.cardHeader}>
            <div className={styles.tableToolbar}>
              <input type="file" accept=".csv,text/csv" style={{ display: 'none' }} id="product-csv-import" onChange={(e) => e.target.files?.[0] && handleImportCSV(e.target.files[0])} />
              <button type="button" className={styles.btnSecondary} onClick={() => document.getElementById('product-csv-import')?.click()}><Upload size={14} /> Import CSV</button>
              {selectedIds.length > 0 && <>
                <button type="button" className={styles.btnSecondary} onClick={() => handleBulk('activate')}>Activate selected</button>
                <button type="button" className={styles.btnSecondary} onClick={() => handleBulk('deactivate')}>Deactivate selected</button>
                <button type="button" className={styles.btnSecondary} onClick={() => handleBulk('publish')}>Publish selected</button>
                <button type="button" className={styles.btnSecondary} onClick={() => handleBulk('unpublish')}>Unpublish selected</button>
                <button type="button" className={styles.btnSecondary} onClick={() => handleBulk('delete')}>Delete selected</button>
              </>}
              <div className={styles.searchInputWrapper}>
                <Search size={14} className={styles.searchInputIcon} />
                <input
                  type="text"
                  placeholder="Search by name or SKU..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className={styles.searchInput}
                />
              </div>

              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className={styles.filterSelect}
                style={{ minWidth: '170px' }}
              >
                <option value="all">All Categories ({filterCategories.length})</option>
                {filterCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.productCount})
                  </option>
                ))}
              </select>

              <select
                value={selectedStock}
                onChange={(e) => setSelectedStock(e.target.value)}
                className={styles.filterSelect}
                style={{ minWidth: '150px' }}
              >
                <option value="all">All Stock Status</option>
                <option value="in_stock">In Stock</option>
                <option value="low">Low Stock</option>
                <option value="out_of_stock">Out of Stock</option>
              </select>
            </div>

            <span style={{ fontSize: 'var(--text-xs)', color: '#64748b' }}>
              Showing {filteredProducts.length} of {totalProducts || products.length} products
            </span>
          </div>

          {/* Table */}
          <div style={{ overflowX: 'auto' }}>
            <table className={styles.dataTable}>
              <thead>
                <tr>
                  <th data-cell="select"><input type="checkbox" aria-label="Select all visible products" checked={paginatedProducts.length > 0 && paginatedProducts.every((p) => selectedIds.includes(p.id))} onChange={(e) => setSelectedIds(e.target.checked ? paginatedProducts.map((p) => p.id) : [])} /></th>
                  <th>SKU</th>
                  <th>Product Name</th>
                  <th style={{ whiteSpace: 'nowrap' }}>Category</th>
                  <th>Price without GST</th>
                  <th>Stock</th>
                  <th>Status</th>
                  <th style={{ whiteSpace: 'nowrap' }}>Last Updated</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginatedProducts.map((p) => {
                  const isQuickEditing = quickEditId === p.id;
                  return (
                    <tr key={p.id}>
                      <td data-cell="select"><input type="checkbox" aria-label={`Select ${p.name}`} checked={selectedIds.includes(p.id)} onChange={(e) => setSelectedIds((ids) => e.target.checked ? [...new Set([...ids, p.id])] : ids.filter((id) => id !== p.id))} /></td>
                      <td data-cell="wide" data-label="SKU">
                        <code>{p.sku}</code>
                      </td>
                      <td data-cell="title">
                        <strong>{p.name}</strong>
                        <div style={{ color: '#64748b', fontSize: '0.7rem' }}>
                          Brand: {p.brandId} | {p.condition} | {p.warrantyMonths}m war.
                        </div>
                      </td>
                      <td data-label="Category" style={{ whiteSpace: 'nowrap' }}>{p.categoryId}</td>
                      <td data-label="Price without GST" style={{ whiteSpace: 'nowrap' }}>
                        {isQuickEditing ? (
                          <>
                          <span style={{ fontSize: '0.65rem', color: '#64748b' }}>Cost price</span>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <input
                              type="number"
                              aria-label="Cost price without GST"
                              title="Cost price without GST"
                              value={quickRupees}
                              onChange={(e) => setQuickRupees(e.target.value)}
                              style={{ width: '80px', padding: '2px 4px', fontSize: 'var(--text-xs)' }}
                            />
                            <button
                              type="button"
                              onClick={() => handleQuickPriceSave(p.id)}
                              style={{ color: 'green' }}
                            >
                              <Check size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setQuickEditId(null)}
                              style={{ color: 'red' }}
                            >
                              <X size={14} />
                            </button>
                          </div>
                          </>
                        ) : (
                          <span
                            onClick={() => {
                              setQuickEditId(p.id);
                              setQuickRupees(String(catalogPricing(p.pricing).costPaise / 100));
                            }}
                            title="Click to change the cost price (without GST)"
                            style={{ cursor: 'pointer', borderBottom: '1px dotted #94a3b8' }}
                          >
                            <strong>{formatPaise(hardwarePricePaise(p.pricing))}</strong>
                            <span style={{ fontSize: '0.65rem', color: '#64748b', display: 'block' }}>
                              {formatPaise(finalPricePaise(p.pricing))} with GST
                            </span>
                            <span style={{ fontSize: '0.65rem', color: '#64748b', display: 'block' }}>
                              Profit {bpsToPercent(catalogPricing(p.pricing).profitBps)}%
                            </span>
                          </span>
                        )}
                      </td>
                      <td data-label="Stock">
                        <span
                          className={styles.statusPill}
                          style={{
                            background: p.stock.status === 'in_stock' ? '#dcfce7' : '#fee2e2',
                            color: p.stock.status === 'in_stock' ? '#166534' : '#991b1b',
                          }}
                        >
                          {p.stock.status}
                        </span>
                      </td>
                      <td data-label="Status">
                        <button
                          type="button"
                          onClick={() => handleToggleActive(p)}
                          className={`${styles.statusPill} ${
                            p.isActive ? styles.statusActive : styles.statusInactive
                          }`}
                        >
                          {p.isActive ? 'Active' : 'Inactive'}
                        </button>
                        <div
                          title={p.isPublished ? 'Shown on the quote page' : 'Hidden from the quote page: select it and use "Publish selected"'}
                          style={{ fontSize: '0.65rem', marginTop: '4px', color: p.isPublished ? '#166534' : '#b45309' }}
                        >
                          {p.isPublished ? 'Published' : 'Not published'}
                        </div>
                      </td>
                      <td data-label="Last Updated" style={{ whiteSpace: 'nowrap' }}>
                        {p.updatedAt?.seconds ? (
                          <>
                            {new Date(p.updatedAt.seconds * 1000).toLocaleDateString('en-IN', UPDATED_DATE)}
                            <div style={{ color: '#64748b', fontSize: '0.7rem' }}>
                              {new Date(p.updatedAt.seconds * 1000).toLocaleTimeString('en-IN', UPDATED_TIME)}
                            </div>
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td data-cell="actions">
                        <div style={{ display: 'flex', gap: '4px' }}>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingProduct(p);
                              setIsEditModalOpen(true);
                            }}
                            className={styles.actionBtn}
                            title="Edit"
                          >
                            <Edit2 size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDuplicate(p)}
                            className={styles.actionBtn}
                            title="Duplicate"
                          >
                            <Copy size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(p.id)}
                            className={styles.actionBtn}
                            style={{ color: '#ef4444' }}
                            title="Delete"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <Pagination
            currentPage={currentPage}
            totalItems={totalProducts || filteredProducts.length}
            pageSize={pageSize}
            onPageChange={setCurrentPage}
            onPageSizeChange={setPageSize}
            pageSizeOptions={[10, 25, 50, 100]}
            itemName="products"
          />
        </div>
      </div>

      {/* Full Edit Modal */}
      {isEditModalOpen && editingProduct && (
        <div className={styles.modalOverlay}>
          <div className={styles.modalCard} style={{ maxWidth: '750px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '16px' }}>
              <h2 style={{ fontSize: '1.2rem', fontWeight: 'bold' }}>
                {editingProduct.id && products.some((p) => p.id === editingProduct.id)
                  ? 'Edit Product'
                  : 'New Hardware Product'}
              </h2>
              <button type="button" onClick={() => setIsEditModalOpen(false)}>
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSaveProduct}>
              <div className={styles.formGrid}>
                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>SKU *</label>
                  <input
                    type="text"
                    required
                    value={editingProduct.sku || ''}
                    onChange={(e) =>
                      setEditingProduct({ ...editingProduct, sku: e.target.value.toUpperCase() })
                    }
                    className={styles.formInput}
                  />
                </div>

                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>Product Name *</label>
                  <input
                    type="text"
                    required
                    value={editingProduct.name || ''}
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        name: e.target.value,
                        slug: slugify(e.target.value),
                      })
                    }
                    className={styles.formInput}
                  />
                </div>

                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>Category *</label>
                  <select
                    value={editingProduct.categoryId || ''}
                    onChange={(e) => {
                      const categoryId = e.target.value;
                      const keepsBrand = brandsInCategory(brands, categoryId).some((b) => b.id === editingProduct.brandId);
                      setShowAllBrands(false);
                      setEditingProduct({
                        ...editingProduct,
                        categoryId,
                        ...(keepsBrand ? {} : { brandId: '', brandName: '' }),
                      });
                    }}
                    className={styles.formInput}
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>Brand *</label>
                  <select
                    required
                    disabled={brandLocked}
                    value={editingProduct.brandId || ''}
                    onChange={(e) => {
                      if (e.target.value === SHOW_ALL_BRANDS) {
                        setShowAllBrands(true);
                        return;
                      }
                      const brand = brands.find((b) => b.id === e.target.value);
                      setEditingProduct({ ...editingProduct, brandId: e.target.value, brandName: brand?.name ?? '' });
                    }}
                    className={styles.formInput}
                  >
                    <option value="">{brandLocked ? 'Choose the model below' : 'Select brand...'}</option>
                    {/* Hidden brands cannot be chosen; a product already on one keeps it, marked. */}
                    {brands
                      .filter((b) => b.id === editingProduct.brandId || brandChoices.includes(b))
                      .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}{b.isActive === false ? ' (hidden)' : ''}
                      </option>
                    ))}
                    {brandChoices.length < visibleBrands.length && (
                      <option value={SHOW_ALL_BRANDS}>Other brand (show all {visibleBrands.length})...</option>
                    )}
                  </select>
                  {brandFromModel && (
                    <p className={styles.fieldHint}>
                      {brandLocked
                        ? 'Filled in from the model below.'
                        : 'The model below gives no brand yet. Pick a model, or choose the brand here.'}
                    </p>
                  )}
                </div>

                <PriceFields
                  key={editingProduct.id ?? 'new'}
                  pricing={editingProduct.pricing!}
                  onChange={(pricing) => setEditingProduct({ ...editingProduct, pricing })}
                />

                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>HSN Code *</label>
                  <input
                    type="text"
                    required
                    value={editingProduct.pricing?.hsnCode || '847330'}
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        pricing: {
                          ...editingProduct.pricing!,
                          hsnCode: e.target.value,
                        },
                      })
                    }
                    className={styles.formInput}
                  />
                </div>

                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>Warranty (Months)</label>
                  <input
                    type="number"
                    value={editingProduct.warrantyMonths || 12}
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        warrantyMonths: Number(e.target.value),
                      })
                    }
                    className={styles.formInput}
                  />
                </div>

                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>Stock Status</label>
                  <select
                    value={editingProduct.stock?.status || 'in_stock'}
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        stock: {
                          ...editingProduct.stock,
                          status: e.target.value as any,
                        },
                      })
                    }
                    className={styles.formInput}
                  >
                    <option value="in_stock">In Stock</option>
                    <option value="low">Low Stock</option>
                    <option value="out_of_stock">Out of Stock</option>
                    <option value="on_order">On Order</option>
                  </select>
                </div>

                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>Condition</label>
                  <select
                    value={editingProduct.condition || 'new'}
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        condition: e.target.value as any,
                      })
                    }
                    className={styles.formInput}
                  >
                    <option value="new">New</option>
                    <option value="original">Original OEM</option>
                    <option value="compatible">Compatible Grade A</option>
                    <option value="refurbished">Refurbished</option>
                  </select>
                </div>

                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>Quote Page</label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', minHeight: '38px' }}>
                    <input
                      type="checkbox"
                      checked={editingProduct.isPublished === true}
                      onChange={(e) =>
                        setEditingProduct({ ...editingProduct, isPublished: e.target.checked })
                      }
                    />
                    Show on the quote page
                  </label>
                </div>

                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>Suggested PC builds</label>
                  <label
                    style={{ display: 'flex', alignItems: 'center', gap: '8px', minHeight: '38px' }}
                    title="When ticked, the build suggester may pick this part if it is published, in stock, compatible and fits the budget."
                  >
                    <input
                      type="checkbox"
                      checked={editingProduct.buildEligibleOverride !== false}
                      onChange={(e) =>
                        setEditingProduct({ ...editingProduct, buildEligibleOverride: e.target.checked })
                      }
                    />
                    Use in suggested builds
                  </label>
                </div>
              </div>

              {/* Dynamic Specifications for Selected Category */}
              <div style={{ marginTop: '20px', borderTop: '1px solid #e2e8f0', paddingTop: '16px' }}>
                <h3 style={{ fontSize: '0.9rem', fontWeight: 'bold', marginBottom: '10px' }}>
                  Specifications &amp; Compatibility Flags
                </h3>
                <div className={styles.formGrid}>
                  {editingProduct.categoryId === 'processor' && (
                    <ModelSearchField
                      key="processor"
                      label="Processor model"
                      placeholder="Search Intel or AMD, e.g. i5 14400F or Ryzen 5600"
                      brands={['Intel', 'AMD']}
                      models={cpuModels}
                      group={
                        editingProduct.specs?.generation
                          ? {
                              name: String(editingProduct.specs.generation),
                              includes: (m) => m.generation === editingProduct.specs?.generation,
                            }
                          : undefined
                      }
                      value={modelText}
                      onChange={(text, model) =>
                        chooseModel(text, model, model && applyCpuModel(editingProduct.specs ?? {}, model, editingProduct.name ?? ''))
                      }
                      find={findCpuModel}
                      describe={(m) => `${m.generation} · ${m.socket} · ${m.cores} cores, ${m.threads} threads`}
                      missing={missingFromModel}
                    />
                  )}
                  {editingProduct.categoryId === 'motherboard' && (
                    <ModelSearchField
                      key="motherboard"
                      label="Motherboard model"
                      placeholder="Search or type the full name, e.g. MSI PRO B760M-E DDR4"
                      brands={['Asus', 'Gigabyte', 'MSI', 'ASRock']}
                      models={boardModels}
                      group={
                        editingProduct.specs?.socket
                          ? {
                              name: String(editingProduct.specs.socket),
                              includes: (m) => m.socket === editingProduct.specs?.socket,
                            }
                          : undefined
                      }
                      value={modelText}
                      onChange={(text, model) =>
                        chooseModel(text, model, model && applyBoardModel(editingProduct.specs ?? {}, model, editingProduct.name ?? ''))
                      }
                      find={findBoardModel}
                      describe={(m) => [m.chipset, m.socket, m.memoryType, m.boardFormFactor].filter(Boolean).join(' · ')}
                      missing={missingFromBoard}
                      fromText={boardFromName}
                    />
                  )}
                  {attributes
                    .filter((a) => a.categoryId === editingProduct.categoryId)
                    .map((attr) => (
                      <div key={attr.id} className={styles.formGroup}>
                        <label className={styles.formLabel}>
                          {attr.label} {attr.compatKey ? '(Compat Key)' : ''}
                        </label>
                        {attr.type === 'enum' ? (
                          <select
                            value={(editingProduct.specs?.[attr.key] as string) || ''}
                            onChange={(e) => setSpec(attr.key, e.target.value || undefined)}
                            className={styles.formInput}
                          >
                            <option value="">Select...</option>
                            {/* A stored value that is no longer an option stays visible. */}
                            {Array.from(
                              new Set([...attr.options, ...[editingProduct.specs?.[attr.key] ?? []].flat().map(String).filter(Boolean)])
                            ).map((opt) => (
                              <option
                                key={opt}
                                value={opt}
                                disabled={
                                  compatibleMemory(editingProduct.categoryId, attr.key, editingProduct.specs)?.includes(opt) === false
                                }
                              >
                                {optionLabel(opt)}
                                {compatibleMemory(editingProduct.categoryId, attr.key, editingProduct.specs)?.includes(opt)
                                  ? ' (works with this socket)'
                                  : ''}
                              </option>
                            ))}
                          </select>
                        ) : (
                          renderSpecInput(attr)
                        )}
                      </div>
                    ))}
                </div>
              </div>

              <div style={{ marginTop: '24px', display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button
                  type="button"
                  onClick={() => setIsEditModalOpen(false)}
                  className={styles.btnCancel}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="btn btn--primary"
                  style={{ minHeight: '38px', padding: '6px 14px', fontSize: 'var(--text-xs)' }}
                >
                  {saving ? 'Saving...' : 'Save Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
