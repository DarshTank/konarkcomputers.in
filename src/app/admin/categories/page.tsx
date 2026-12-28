"use client";

import React, { useState, useEffect, useMemo, useRef } from 'react';
import NextImage from 'next/image';
import { uploadImage } from '@/lib/storage/supabase-client';
import type { Category, CategoryImage } from '@/lib/db/types';
import { resolveCategoryImage } from '@/lib/catalog/category-images';
import { Plus, Edit2, Trash2, Search, Upload, X as XIcon, ImageOff } from 'lucide-react';
import styles from '../admin.module.css';
import Pagination from '../components/Pagination';
import { useDialog } from '@/components/Dialog/DialogProvider';

/** Small preview of whatever image a category currently resolves to. */
function CategoryThumb({ category, size = 44 }: { category: Partial<Category>; size?: number }) {
  const resolved = resolveCategoryImage(category, category.id);
  if (!resolved) {
    return (
      <div
        style={{
          width: size, height: size, borderRadius: 6, background: '#f1f5f9',
          display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#94a3b8',
        }}
        title="No image"
      >
        <ImageOff size={16} />
      </div>
    );
  }
  return (
    <div
      style={{
        position: 'relative', width: size, height: size, borderRadius: 6,
        overflow: 'hidden', background: '#fff', border: '1px solid #e2e8f0',
      }}
      title={category.image?.url ? `Custom image (${category.image.source})` : 'Default image'}
    >
      <NextImage
        src={resolved.url}
        alt=""
        fill
        sizes="88px"
        unoptimized={resolved.unoptimized}
        style={{ objectFit: 'contain' }}
      />
    </div>
  );
}

export default function AdminCategoriesPage() {
  const dialog = useDialog();
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCat, setEditingCat] = useState<Partial<Category> | null>(null);
  const [uploading, setUploading] = useState(false);
  const [imageError, setImageError] = useState('');
  const [linkDraft, setLinkDraft] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const filtered = useMemo(() => {
    if (!searchTerm.trim()) return categories;
    const s = searchTerm.toLowerCase();
    return categories.filter((c) => c.name.toLowerCase().includes(s) || c.slug.toLowerCase().includes(s));
  }, [categories, searchTerm]);

  const existingGroups = useMemo(
    () =>
      Array.from(
        new Set(categories.map((c) => c.group?.trim()).filter((g): g is string => Boolean(g)))
      ).sort((a, b) => a.localeCompare(b)),
    [categories]
  );

  const groupedCategories = useMemo(() => {
    const groups = new Map<string, Category[]>();
    for (const category of filtered) {
      const groupName = category.group?.trim() || 'Uncategorized';
      const group = groups.get(groupName) || [];
      group.push(category);
      groups.set(groupName, group);
    }

    return Array.from(groups.entries())
      .sort(([, a], [, b]) => {
        const orderDifference = (a[0]?.sortOrder || 0) - (b[0]?.sortOrder || 0);
        return orderDifference || (a[0]?.name || '').localeCompare(b[0]?.name || '');
      })
      .flatMap(([, group]) =>
        group.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
      );
  }, [filtered]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm]);

  const paginated = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return groupedCategories.slice(start, start + pageSize);
  }, [groupedCategories, currentPage, pageSize]);

  const loadCategories = async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/admin/categories');
      const data = await res.json();
      if (data.categories) setCategories(data.categories);
    } catch {} finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCategories();
  }, []);

  const setImage = (image: CategoryImage | null) => {
    setEditingCat((prev) => (prev ? { ...prev, image: image ?? undefined } : prev));
  };

  /** Uploads the chosen file to Vercel Blob and points the category at it. */
  const handleFile = async (file: File) => {
    setImageError('');
    if (!file.type.startsWith('image/')) {
      setImageError('That file is not an image.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setImageError('Images must be 5 MB or smaller.');
      return;
    }
    setUploading(true);
    try {
      const ext = (file.name.split('.').pop() || 'jpg').toLowerCase();
      const slug = (editingCat?.slug || editingCat?.id || 'category').replace(/[^a-z0-9-]/gi, '');
      const uploaded = await uploadImage(`categories/${slug}-${Date.now()}.${ext}`, file);
      setImage({ url: uploaded.url, source: 'upload', pathname: uploaded.pathname });
    } catch (err: any) {
      setImageError(err?.message || 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  /** Accepts a pasted image URL. Rendered unoptimized, since the host is unknown. */
  const handleUseLink = () => {
    setImageError('');
    const url = linkDraft.trim();
    if (!url) return;
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      setImageError('That does not look like a valid URL.');
      return;
    }
    if (parsed.protocol !== 'https:') {
      setImageError('Image links must start with https://');
      return;
    }
    setImage({ url, source: 'link' });
    setLinkDraft('');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCat) return;

    const isNew = !editingCat.id || !categories.some((c) => c.id === editingCat.id);
    const method = isNew ? 'POST' : 'PUT';

    // image must be sent explicitly: JSON.stringify drops undefined, and the
    // update is a merge, so an omitted key would leave a removed image in place.
    const payload = { ...editingCat, image: editingCat.image ?? null };

    const res = await fetch('/api/admin/categories', {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (res.ok) {
      setIsModalOpen(false);
      setEditingCat(null);
      await loadCategories();
    } else {
      const data = await res.json().catch(() => null);
      await dialog.alert({ title: 'Category not saved', message: data?.error || 'Failed to save the category.', tone: 'error' });
    }
  };

  const handleDelete = async (category: Category) => {
    const confirmed = await dialog.confirm({
      title: `Delete ${category.name}?`,
      message: 'The category will be removed permanently. This cannot be undone.',
      confirmLabel: 'Delete category',
      tone: 'danger',
    });
    if (!confirmed) return;

    const res = await fetch(`/api/admin/categories?id=${encodeURIComponent(category.id)}`, {
      method: 'DELETE',
    });

    if (res.ok) {
      await loadCategories();
    } else {
      const data = await res.json().catch(() => null);
      await dialog.alert({ title: 'Category not deleted', message: data?.error || 'Failed to delete the category.', tone: 'error' });
    }
  };

  return (
    <div>
      <div className={styles.topBar}>
        <div>
          <h1 className={styles.pageTitle}>Hardware Categories</h1>
          <p className={styles.pageSubtitle}>
            Administer product categories, device scope (desktop/laptop/both), and icons.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setEditingCat({
              name: '',
              slug: '',
              deviceScope: 'both',
              iconKey: 'Box',
              sortOrder: categories.length + 1,
              isActive: true,
            });
            setIsModalOpen(true);
          }}
          className="btn btn--primary"
          style={{ minHeight: '38px', padding: '6px 14px', fontSize: 'var(--text-xs)' }}
        >
          <Plus size={14} />
          Add Category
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
                  placeholder="Search categories..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className={styles.searchInput}
                />
              </div>
            </div>
            <div style={{ fontSize: 'var(--text-xs)', color: '#64748b' }}>
              Total: <strong>{filtered.length}</strong> categories
            </div>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table className={styles.dataTable}>
              <thead>
                <tr>
                  <th>Group</th>
                  <th>Image</th>
                  <th>Category Name</th>
                  <th>Slug</th>
                  <th>Device Scope</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginated.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', padding: '32px', color: '#94a3b8' }}>
                      {loading ? 'Loading categories...' : 'No categories found.'}
                    </td>
                  </tr>
                ) : (
                  (() => {
                    let previousGroup: string | undefined;
                    return paginated.flatMap((c) => {
                      const groupName = c.group?.trim() || 'Uncategorized';
                      const isFirstInGroup = groupName !== previousGroup;
                      previousGroup = groupName;
                      const rows: React.ReactNode[] = [];

                      if (isFirstInGroup) {
                        const groupSize = groupedCategories.filter(
                          (category) => (category.group?.trim() || 'Uncategorized') === groupName
                        ).length;
                        rows.push(
                          <tr key={`group-${groupName}`} style={{ background: '#f8fafc' }}>
                            <td colSpan={7} style={{ padding: '9px 16px', color: '#475569', fontWeight: 700, fontSize: '0.75rem' }}>
                              {groupName}
                              <span style={{ marginLeft: '8px', color: '#94a3b8', fontWeight: 500 }}>
                                {groupSize} {groupSize === 1 ? 'category' : 'categories'}
                              </span>
                            </td>
                          </tr>
                        );
                      }

                      rows.push(
                        <tr key={c.id}>
                          <td data-label="Group">
                            <span style={{ color: '#64748b', fontWeight: 600 }}>
                              {groupName}
                            </span>
                          </td>
                          <td data-label="Image">
                            <CategoryThumb category={c} />
                          </td>
                          <td data-cell="title">
                            <strong>{c.name}</strong>
                          </td>
                          <td data-label="Slug">
                            <code>{c.slug}</code>
                          </td>
                          <td data-label="Device Scope">
                            <span style={{ textTransform: 'capitalize' }}>{c.deviceScope}</span>
                          </td>
                          <td data-label="Status">
                            <span
                              className={`${styles.statusPill} ${
                                c.isActive ? styles.statusActive : styles.statusInactive
                              }`}
                            >
                              {c.isActive ? 'Active' : 'Inactive'}
                            </span>
                          </td>
                          <td data-cell="actions">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingCat(c);
                                setIsModalOpen(true);
                              }}
                              className={styles.actionBtn}
                            >
                              <Edit2 size={14} />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(c)}
                              className={styles.actionBtn}
                              style={{ color: '#ef4444', marginLeft: '8px' }}
                              title="Delete category"
                            >
                              <Trash2 size={14} />
                              Delete
                            </button>
                          </td>
                        </tr>
                      );
                      return rows;
                    });
                  })()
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
            pageSizeOptions={[10, 20, 50]}
            itemName="categories"
          />
        </div>
      </div>

      {isModalOpen && editingCat && (
        <div className={styles.modalOverlay}>
          <div className={styles.modalCard} style={{ maxWidth: '480px' }}>
            <h3 style={{ marginBottom: '18px', fontWeight: 'bold', fontFamily: 'var(--font-display)', fontSize: 'var(--text-xl)' }}>
              {editingCat.id ? 'Edit Category' : 'New Category'}
            </h3>
            <form onSubmit={handleSave}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div>
                  <label className={styles.formLabel}>Name</label>
                  <input
                    type="text"
                    required
                    value={editingCat.name || ''}
                    onChange={(e) =>
                      setEditingCat({
                        ...editingCat,
                        name: e.target.value,
                        slug: e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, ''),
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
                    value={editingCat.slug || ''}
                    onChange={(e) => setEditingCat({ ...editingCat, slug: e.target.value })}
                    className={styles.formInput}
                  />
                </div>
                <div>
                  <label className={styles.formLabel}>Device Scope</label>
                  <select
                    value={editingCat.deviceScope || 'both'}
                    onChange={(e) =>
                      setEditingCat({ ...editingCat, deviceScope: e.target.value as any })
                    }
                    className={styles.formInput}
                  >
                    <option value="both">Both (Desktop &amp; Laptop)</option>
                    <option value="laptop">Laptop Only</option>
                    <option value="desktop">Desktop Only</option>
                  </select>
                </div>
                <div>
                  <label className={styles.formLabel}>Sort Order</label>
                  <input
                    type="number"
                    value={editingCat.sortOrder || 1}
                    onChange={(e) => setEditingCat({ ...editingCat, sortOrder: Number(e.target.value) })}
                    className={styles.formInput}
                  />
                </div>
                <div>
                  <label className={styles.formLabel}>Group</label>
                  <input
                    type="text"
                    list="category-group-options"
                    value={editingCat.group || ''}
                    onChange={(e) => setEditingCat({ ...editingCat, group: e.target.value })}
                    className={styles.formInput}
                    placeholder="e.g. Desktop Build"
                  />
                  <datalist id="category-group-options">
                    {existingGroups.map((g) => (
                      <option key={g} value={g} />
                    ))}
                  </datalist>
                </div>
                <div style={{ gridColumn: '1 / -1' }}>
                  <label className={styles.formLabel}>Category Image</label>
                  <div style={{ display: 'flex', gap: '14px', alignItems: 'flex-start', flexWrap: 'wrap' }}>
                    <CategoryThumb category={editingCat} size={88} />
                    <div style={{ flex: '1 1 260px', minWidth: 0 }}>
                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '8px' }}>
                        <button
                          type="button"
                          className={styles.actionBtn}
                          onClick={() => fileInputRef.current?.click()}
                          disabled={uploading}
                          style={{ border: '1px solid #cbd5e1' }}
                        >
                          <Upload size={14} />
                          {uploading ? 'Uploading…' : 'Upload image'}
                        </button>
                        {editingCat.image?.url && (
                          <button
                            type="button"
                            className={styles.actionBtn}
                            onClick={() => { setImage(null); setImageError(''); }}
                            style={{ color: '#ef4444', border: '1px solid #fecaca' }}
                          >
                            <XIcon size={14} />
                            Remove
                          </button>
                        )}
                      </div>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        style={{ display: 'none' }}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) handleFile(file);
                          e.target.value = '';
                        }}
                      />
                      <div style={{ display: 'flex', gap: '6px', alignItems: 'stretch' }}>
                        <input
                          type="url"
                          value={linkDraft}
                          onChange={(e) => setLinkDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') { e.preventDefault(); handleUseLink(); }
                          }}
                          className={styles.formInput}
                          placeholder="Paste an image URL (https://)"
                          // An input will not shrink below its intrinsic width
                          // without this, which pushes the button out of view.
                          style={{ flex: '1 1 auto', minWidth: 0 }}
                        />
                        <button
                          type="button"
                          className={styles.actionBtn}
                          onClick={handleUseLink}
                          style={{
                            border: '1px solid #cbd5e1',
                            whiteSpace: 'nowrap',
                            flexShrink: 0,
                            justifyContent: 'center',
                          }}
                        >
                          Use link
                        </button>
                      </div>
                      {imageError && (
                        <p style={{ color: '#ef4444', fontSize: '0.75rem', marginTop: '6px' }}>{imageError}</p>
                      )}
                      <p style={{ color: '#94a3b8', fontSize: '0.72rem', marginTop: '6px' }}>
                        {editingCat.image?.url
                          ? editingCat.image.source === 'upload'
                            ? 'Uploaded image. Shown on every product card in this category.'
                            : 'External link. Shown as-is, not resized by the site.'
                          : 'No custom image — the built-in default for this category is used.'}
                      </p>
                    </div>
                  </div>
                </div>
                <div style={{ gridColumn: '1 / -1' }}>
                  <label className={styles.formLabel}>Description</label>
                  <textarea
                    rows={2}
                    value={editingCat.description || ''}
                    onChange={(e) => setEditingCat({ ...editingCat, description: e.target.value })}
                    className={styles.formInput}
                    placeholder="Short description shown in the admin catalog"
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

