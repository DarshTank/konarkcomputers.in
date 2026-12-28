"use client";

import React, { useState, useEffect, useMemo } from 'react';
import type { Brand } from '@/lib/db/types';
import { Plus, Search, Eye, EyeOff, Trash2, Edit2 } from 'lucide-react';
import styles from '../admin.module.css';
import Pagination from '../components/Pagination';
import { useDialog } from '@/components/Dialog/DialogProvider';

export default function AdminBrandsPage() {
  const [brands, setBrands] = useState<Brand[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingBrand, setEditingBrand] = useState<Partial<Brand> | null>(null);
  const dialog = useDialog();

  const loadBrands = async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/admin/brands');
      const data = await res.json();
      if (data.brands) setBrands(data.brands);
    } catch {} finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBrands();
  }, []);

  const filtered = useMemo(() => {
    if (!searchTerm.trim()) return brands;
    const s = searchTerm.toLowerCase();
    return brands.filter((b) => b.name.toLowerCase().includes(s) || b.slug.toLowerCase().includes(s));
  }, [brands, searchTerm]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm]);

  const paginated = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, currentPage, pageSize]);

  const [togglingId, setTogglingId] = useState<string | null>(null);

  // Hide stops the brand being used: its products leave the quote page, search
  // and suggested builds, and it cannot be picked for products. Show undoes it.
  const handleToggleVisibility = async (brand: Brand) => {
    const nextActive = !brand.isActive;
    if (
      !nextActive &&
      !(await dialog.confirm({
        title: `Hide ${brand.name}?`,
        message:
          'Its products will no longer be shown on the quote page or included in quotations, and the brand cannot be chosen for products.\n\nNothing is deleted. You can show it again at any time.',
        confirmLabel: 'Hide brand',
        tone: 'warning',
      }))
    ) {
      return;
    }
    setTogglingId(brand.id);
    try {
      const res = await fetch('/api/admin/brands', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: brand.id, isActive: nextActive }),
      });
      if (res.ok) {
        setBrands((prev) => prev.map((b) => (b.id === brand.id ? { ...b, isActive: nextActive } : b)));
      } else {
        const data = await res.json().catch(() => ({}));
        await dialog.alert({ title: 'Could not update the brand', message: data.error, tone: 'error' });
      }
    } catch {
      await dialog.alert({ title: 'Could not update the brand', message: 'Check your connection and try again.', tone: 'error' });
    } finally {
      setTogglingId(null);
    }
  };

  // Only brands no product uses can be deleted; the server checks this live
  // and explains what to do otherwise.
  const handleDelete = async (brand: Brand) => {
    const confirmed = await dialog.confirm({
      title: `Delete ${brand.name}?`,
      message: 'The brand will be removed permanently. This cannot be undone.',
      confirmLabel: 'Delete brand',
      tone: 'danger',
    });
    if (!confirmed) return;
    setTogglingId(brand.id);
    try {
      const res = await fetch(`/api/admin/brands?id=${encodeURIComponent(brand.id)}`, { method: 'DELETE' });
      if (res.ok) {
        setBrands((prev) => prev.filter((b) => b.id !== brand.id));
      } else {
        const data = await res.json().catch(() => ({}));
        await dialog.alert({ title: 'Brand not deleted', message: data.error || 'Could not delete the brand.', tone: 'error' });
      }
    } catch {
      await dialog.alert({ title: 'Brand not deleted', message: 'Check your connection and try again.', tone: 'error' });
    } finally {
      setTogglingId(null);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBrand) return;

    const isEdit = Boolean(editingBrand.id);
    const { id, name, slug, isActive } = editingBrand;
    try {
      const res = await fetch('/api/admin/brands', {
        method: isEdit ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(isEdit ? { id, name, slug } : { name, slug, isActive }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        const fieldErrors = data?.details?.fieldErrors as Record<string, string[]> | undefined;
        const first = fieldErrors && Object.entries(fieldErrors).find(([, m]) => m?.length);
        await dialog.alert({
          title: 'Brand not saved',
          message: first ? `${first[0]}: ${first[1][0]}` : data?.error || 'Failed to save the brand.',
          tone: 'error',
        });
        return;
      }
      setIsModalOpen(false);
      setEditingBrand(null);
      await loadBrands();
    } catch {
      await dialog.alert({ title: 'Brand not saved', message: 'Check your connection and try again.', tone: 'error' });
    }
  };

  return (
    <div>
      <div className={styles.topBar}>
        <div>
          <h1 className={styles.pageTitle}>Hardware Brands</h1>
          <p className={styles.pageSubtitle}>OEMs and peripheral manufacturers catalog.</p>
        </div>
        <button
          type="button"
          onClick={() => {
            setEditingBrand({ name: '', slug: '', isActive: true });
            setIsModalOpen(true);
          }}
          className="btn btn--primary"
          style={{ minHeight: '38px', padding: '6px 14px', fontSize: 'var(--text-xs)' }}
        >
          <Plus size={14} />
          Add Brand
        </button>
      </div>

      <div className={styles.adminContent}>
        <div className={styles.tableCard}>
          <div className={styles.cardHeader}>
            <div className={styles.tableToolbar}>
              <div className={styles.searchInputWrapper}>
                <Search size={14} className={styles.searchInputIcon} />
                <input
                  type="text"
                  placeholder="Search brands..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className={styles.searchInput}
                />
              </div>
            </div>
            <div style={{ fontSize: 'var(--text-xs)', color: '#64748b' }}>
              Total: <strong>{filtered.length}</strong> brands
            </div>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table className={styles.dataTable}>
              <thead>
                <tr>
                  <th style={{ width: '70px' }}>S.No.</th>
                  <th>Brand Name</th>
                  <th>Slug</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginated.length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ textAlign: 'center', padding: '32px', color: '#94a3b8' }}>
                      {loading ? 'Loading brands...' : 'No brands found.'}
                    </td>
                  </tr>
                ) : (
                  paginated.map((b, index) => (
                    <tr key={b.id} style={b.isActive ? undefined : { opacity: 0.6 }}>
                      <td data-label="S.No." style={{ color: '#64748b' }}>{(currentPage - 1) * pageSize + index + 1}</td>
                      <td data-cell="title">
                        <strong>{b.name}</strong>
                      </td>
                      <td data-label="Slug">
                        <code>{b.slug}</code>
                      </td>
                      <td data-label="Status">
                        <span className={`${styles.statusPill} ${b.isActive ? styles.statusActive : styles.statusInactive}`}>
                          {b.isActive ? 'Visible' : 'Hidden'}
                        </span>
                      </td>
                      <td data-cell="actions">
                        <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                        <button
                          type="button"
                          onClick={() => handleToggleVisibility(b)}
                          disabled={togglingId === b.id}
                          className={styles.btnSecondary}
                          title={b.isActive ? 'Hide this brand from customers' : 'Show this brand to customers again'}
                          style={{ minWidth: '84px', justifyContent: 'center' }}
                        >
                          {b.isActive ? <EyeOff size={14} /> : <Eye size={14} />}
                          {togglingId === b.id ? 'Saving…' : b.isActive ? 'Hide' : 'Show'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingBrand({ ...b });
                            setIsModalOpen(true);
                          }}
                          className={styles.actionBtn}
                          title="Edit this brand"
                          aria-label={`Edit ${b.name}`}
                        >
                          <Edit2 size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(b)}
                          disabled={togglingId === b.id}
                          className={styles.actionBtn}
                          title="Delete this brand (only possible when no product uses it)"
                          aria-label={`Delete ${b.name}`}
                          style={{ color: '#dc2626' }}
                        >
                          <Trash2 size={14} />
                        </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <Pagination
            currentPage={currentPage}
            totalItems={filtered.length}
            pageSize={pageSize}
            onPageChange={setCurrentPage}
            onPageSizeChange={setPageSize}
            pageSizeOptions={[10, 25, 50]}
            itemName="brands"
          />
        </div>
      </div>

      {isModalOpen && editingBrand && (
        <div className={styles.modalOverlay}>
          <div className={styles.modalCard} style={{ maxWidth: '440px' }}>
            <h3 style={{ marginBottom: '18px', fontWeight: 'bold', fontFamily: 'var(--font-display)', fontSize: 'var(--text-xl)' }}>
              {editingBrand.id ? 'Edit Brand' : 'Add Brand'}
            </h3>
            <form onSubmit={handleSave}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div>
                  <label className={styles.formLabel}>Brand Name</label>
                  <input
                    type="text"
                    required
                    value={editingBrand.name || ''}
                    onChange={(e) =>
                      setEditingBrand({
                        ...editingBrand,
                        name: e.target.value,
                        // A new brand's slug follows its name; an existing brand keeps its own.
                        ...(editingBrand.id
                          ? {}
                          : { slug: e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') }),
                      })
                    }
                    className={styles.formInput}
                  />
                </div>
                <div>
                  <label className={styles.formLabel}>Slug</label>
                  <input
                    type="text"
                    required
                    value={editingBrand.slug || ''}
                    onChange={(e) => setEditingBrand({ ...editingBrand, slug: e.target.value })}
                    className={styles.formInput}
                  />
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '20px' }}>
                <button type="button" onClick={() => setIsModalOpen(false)} className={styles.btnCancel}>
                  Cancel
                </button>
                <button type="submit" className="btn btn--primary" style={{ minHeight: '36px', padding: '6px 14px' }}>
                  Save
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

