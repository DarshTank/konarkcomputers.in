"use client";

import React, { useState, useEffect, useMemo } from 'react';
import type { AttributeDefinition, Category } from '@/lib/db/types';
import { Plus, Search, Edit2, Trash2 } from 'lucide-react';
import styles from '../admin.module.css';
import Pagination from '../components/Pagination';
import { useDialog } from '@/components/Dialog/DialogProvider';

const ATTRIBUTE_TYPES: { value: AttributeDefinition['type']; label: string }[] = [
  { value: 'enum', label: 'Choice (one of the options)' },
  { value: 'multi', label: 'Multiple choice (several options)' },
  { value: 'number', label: 'Number' },
  { value: 'boolean', label: 'Yes / No' },
  { value: 'text', label: 'Free text' },
];

/** First validation message from an API error response, for the alert. */
function apiErrorMessage(data: any, fallback: string): string {
  const fieldErrors = data?.details?.fieldErrors as Record<string, string[]> | undefined;
  const firstField = fieldErrors && Object.entries(fieldErrors).find(([, messages]) => messages?.length);
  if (firstField) return `${firstField[0]}: ${firstField[1][0]}`;
  return data?.error || fallback;
}

export default function AdminAttributesPage() {
  const dialog = useDialog();
  const [attributes, setAttributes] = useState<AttributeDefinition[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingAttr, setEditingAttr] = useState<Partial<AttributeDefinition> | null>(null);
  /** Raw text of the options box, so typing a comma is not swallowed. */
  const [optionsText, setOptionsText] = useState('');
  const [saving, setSaving] = useState(false);
  const isEditing = Boolean(editingAttr?.id);

  const loadData = async () => {
    try {
      setLoading(true);
      const [attrRes, catRes] = await Promise.all([
        fetch('/api/admin/attributes'),
        fetch('/api/admin/categories'),
      ]);
      const attrData = await attrRes.json();
      const catData = await catRes.json();
      if (attrData.attributes) setAttributes(attrData.attributes);
      if (catData.categories) setCategories(catData.categories);
    } catch {} finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const filteredAttrs = useMemo(() => {
    let result = attributes;
    if (selectedCategory !== 'all') {
      result = result.filter((a) => a.categoryId === selectedCategory);
    }
    if (searchTerm.trim()) {
      const s = searchTerm.toLowerCase();
      result = result.filter(
        (a) =>
          a.key.toLowerCase().includes(s) ||
          a.label.toLowerCase().includes(s) ||
          a.categoryId.toLowerCase().includes(s) ||
          a.options?.some((opt) => opt.toLowerCase().includes(s))
      );
    }
    return result;
  }, [attributes, selectedCategory, searchTerm]);

  useEffect(() => {
    setCurrentPage(1);
  }, [selectedCategory, searchTerm]);

  const paginatedAttrs = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredAttrs.slice(start, start + pageSize);
  }, [filteredAttrs, currentPage, pageSize]);

  /** Flip one yes/no flag straight from the table; the change is undone if saving fails. */
  const handleToggle = async (attr: AttributeDefinition, field: 'filterable' | 'compatKey' | 'required') => {
    const nextVal = !attr[field];
    setAttributes((prev) => prev.map((a) => (a.id === attr.id ? { ...a, [field]: nextVal } : a)));
    try {
      const res = await fetch('/api/admin/attributes', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: attr.id, [field]: nextVal }),
      });
      if (!res.ok) throw new Error(apiErrorMessage(await res.json().catch(() => null), 'Could not save the change.'));
    } catch (err: any) {
      setAttributes((prev) => prev.map((a) => (a.id === attr.id ? { ...a, [field]: attr[field] } : a)));
      await dialog.alert({ title: 'Attribute not updated', message: err.message, tone: 'error' });
    }
  };

  const openNew = () => {
    setEditingAttr({
      categoryId: selectedCategory === 'all' ? (categories[0]?.id || '') : selectedCategory,
      key: '',
      label: '',
      type: 'enum',
      options: [],
      unit: '',
      filterable: true,
      compatKey: false,
      required: false,
      displayOrder: filteredAttrs.length + 1,
    });
    setOptionsText('');
    setIsModalOpen(true);
  };

  const openEdit = (attr: AttributeDefinition) => {
    setEditingAttr({ ...attr });
    setOptionsText(attr.options.join(', '));
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAttr) return;
    const options = optionsText.split(',').map((s) => s.trim()).filter(Boolean);
    const fields = {
      label: editingAttr.label,
      type: editingAttr.type,
      options,
      unit: editingAttr.unit || undefined,
      filterable: editingAttr.filterable ?? false,
      compatKey: editingAttr.compatKey ?? false,
      required: editingAttr.required ?? false,
      displayOrder: Number(editingAttr.displayOrder) || 0,
    };
    // Category and key identify the attribute (product specs are stored under
    // the key), so they are only sent when adding.
    const body = isEditing
      ? { id: editingAttr.id, ...fields }
      : { categoryId: editingAttr.categoryId, key: editingAttr.key, ...fields };

    setSaving(true);
    try {
      const res = await fetch('/api/admin/attributes', {
        method: isEditing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        await dialog.alert({
          title: 'Attribute not saved',
          message: apiErrorMessage(await res.json().catch(() => null), 'Failed to save the attribute.'),
          tone: 'error',
        });
        return;
      }
      setIsModalOpen(false);
      setEditingAttr(null);
      await loadData();
    } catch {
      await dialog.alert({ title: 'Attribute not saved', message: 'Check your connection and try again.', tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (attr: AttributeDefinition) => {
    const confirmed = await dialog.confirm({
      title: `Delete ${attr.label}?`,
      message:
        'The attribute will be removed from the product form and the quote page filters. Values already saved on products are kept.',
      confirmLabel: 'Delete attribute',
      tone: 'danger',
    });
    if (!confirmed) return;
    try {
      const res = await fetch(`/api/admin/attributes?id=${encodeURIComponent(attr.id)}`, { method: 'DELETE' });
      if (!res.ok) {
        await dialog.alert({
          title: 'Attribute not deleted',
          message: apiErrorMessage(await res.json().catch(() => null), 'Failed to delete the attribute.'),
          tone: 'error',
        });
        return;
      }
      setAttributes((prev) => prev.filter((a) => a.id !== attr.id));
    } catch {
      await dialog.alert({ title: 'Attribute not deleted', message: 'Check your connection and try again.', tone: 'error' });
    }
  };

  const usesOptions = editingAttr?.type === 'enum' || editingAttr?.type === 'multi';

  return (
    <div>
      <div className={styles.topBar}>
        <div>
          <h1 className={styles.pageTitle}>Specification Attributes</h1>
          <p className={styles.pageSubtitle}>
            Configure technical specs and toggle <strong>compatKey</strong> flags for automatic hardware compatibility.
          </p>
        </div>
        <button
          type="button"
          onClick={openNew}
          className="btn btn--primary"
          style={{ minHeight: '38px', padding: '6px 14px', fontSize: 'var(--text-xs)' }}
        >
          <Plus size={14} />
          Add Attribute
        </button>
      </div>

      <div className={styles.adminContent}>
        <div className={styles.tableCard}>
          {/* Card Header & Toolbar */}
          <div className={styles.cardHeader}>
            <div className={styles.tableToolbar}>
              <div className={styles.searchInputWrapper}>
                <Search size={14} className={styles.searchInputIcon} />
                <input
                  type="text"
                  placeholder="Search attributes..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className={styles.searchInput}
                />
              </div>

              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className={styles.filterSelect}
                style={{ minWidth: '180px' }}
              >
                <option value="all">All Categories ({categories.length})</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div style={{ fontSize: 'var(--text-xs)', color: '#64748b' }}>
              Total: <strong>{filteredAttrs.length}</strong> attributes
            </div>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table className={`${styles.dataTable} ${styles.attributesTable}`}>
              <colgroup>
                <col className={styles.attributeCategoryColumn} />
                <col className={styles.attributeKeyColumn} />
                <col className={styles.attributeLabelColumn} />
                <col className={styles.attributeTypeColumn} />
                <col className={styles.attributeOptionsColumn} />
                <col className={styles.attributeFilterColumn} />
                <col className={styles.attributeCompatColumn} />
                <col className={styles.attributeRequiredColumn} />
                <col className={styles.attributeActionsColumn} />
              </colgroup>
              <thead>
                <tr>
                  <th>Category</th>
                  <th>Attribute Key</th>
                  <th>Label</th>
                  <th>Type</th>
                  <th>Options</th>
                  <th>Filterable</th>
                  <th>Compat Engine Key</th>
                  <th>Required</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginatedAttrs.length === 0 ? (
                  <tr>
                    <td colSpan={9} style={{ textAlign: 'center', padding: '32px', color: '#94a3b8' }}>
                      {loading ? 'Loading attributes...' : 'No attributes found matching filters.'}
                    </td>
                  </tr>
                ) : (
                  paginatedAttrs.map((a) => (
                    <tr key={a.id}>
                      <td data-label="Category">
                        <span style={{ fontSize: '0.75rem', fontWeight: 600, color: '#0f766e', textTransform: 'capitalize' }}>
                          {categories.find((c) => c.id === a.categoryId)?.name || a.categoryId}
                        </span>
                      </td>
                      <td data-label="Attribute Key">
                        <code>{a.key}</code>
                      </td>
                      <td data-cell="title">
                        <strong>{a.label}</strong>
                        {a.unit && <span style={{ color: '#64748b', fontSize: '0.7rem' }}> ({a.unit})</span>}
                      </td>
                      <td data-label="Type">{a.type}</td>
                      <td data-cell="wide" data-label="Options">
                        <span style={{ fontSize: '0.7rem', color: '#64748b' }}>
                          {a.options.join(', ') || '-'}
                        </span>
                      </td>
                      <td data-label="Filterable">
                        <button
                          type="button"
                          onClick={() => handleToggle(a, 'filterable')}
                          className={`${styles.statusPill} ${a.filterable ? styles.statusActive : styles.statusInactive}`}
                          title="Show this spec as a filter in the quote page sidebar"
                        >
                          {a.filterable ? 'Yes' : 'No'}
                        </button>
                      </td>
                      <td data-label="Compat Engine Key">
                        <button
                          type="button"
                          onClick={() => handleToggle(a, 'compatKey')}
                          className={`${styles.statusPill} ${a.compatKey ? styles.statusActive : styles.statusInactive}`}
                          style={{
                            background: a.compatKey ? '#dcfce7' : '#f1f5f9',
                            color: a.compatKey ? '#166534' : '#64748b',
                            fontWeight: a.compatKey ? 'bold' : 'normal',
                          }}
                          title="Click to toggle compatibility check on this key"
                        >
                          {a.compatKey ? 'Active Compat Key' : 'Standard Spec'}
                        </button>
                      </td>
                      <td data-label="Required">
                        <button
                          type="button"
                          onClick={() => handleToggle(a, 'required')}
                          className={`${styles.statusPill} ${a.required ? styles.statusActive : styles.statusInactive}`}
                          title="Products in this category need this spec before they can be published"
                        >
                          {a.required ? 'Yes' : 'No'}
                        </button>
                      </td>
                      <td data-cell="actions">
                        <div style={{ display: 'flex', gap: '4px' }}>
                          <button type="button" onClick={() => openEdit(a)} className={styles.actionBtn} title="Edit">
                            <Edit2 size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(a)}
                            className={styles.actionBtn}
                            title="Delete"
                            aria-label={`Delete ${a.label}`}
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
            totalItems={filteredAttrs.length}
            pageSize={pageSize}
            onPageChange={setCurrentPage}
            onPageSizeChange={setPageSize}
            pageSizeOptions={[10, 15, 25, 50]}
            itemName="attributes"
          />
        </div>
      </div>

      {isModalOpen && editingAttr && (
        <div className={styles.modalOverlay}>
          <div className={styles.modalCard} style={{ maxWidth: '520px' }}>
            <h3 style={{ marginBottom: '18px', fontWeight: 'bold', fontFamily: 'var(--font-display)', fontSize: 'var(--text-xl)' }}>
              {isEditing ? 'Edit Spec Attribute' : 'Add Spec Attribute'}
            </h3>
            <form onSubmit={handleSave}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div>
                  <label className={styles.formLabel}>Category</label>
                  <select
                    required
                    disabled={isEditing}
                    value={editingAttr.categoryId || ''}
                    onChange={(e) => setEditingAttr({ ...editingAttr, categoryId: e.target.value })}
                    className={styles.formInput}
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={styles.formLabel}>Key (letters, numbers and _ only)</label>
                  <input
                    type="text"
                    required
                    disabled={isEditing}
                    pattern="[A-Za-z0-9_]+"
                    title="Letters, numbers and underscores only"
                    placeholder="e.g. memoryType, wattage, pinCount"
                    value={editingAttr.key || ''}
                    onChange={(e) => setEditingAttr({ ...editingAttr, key: e.target.value })}
                    className={styles.formInput}
                  />
                  {isEditing && (
                    <span style={{ fontSize: '0.7rem', color: '#64748b' }}>
                      Category and key cannot change: products store their values under this key.
                    </span>
                  )}
                </div>
                <div>
                  <label className={styles.formLabel}>Label</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Memory Generation, Adapter Wattage"
                    value={editingAttr.label || ''}
                    onChange={(e) => setEditingAttr({ ...editingAttr, label: e.target.value })}
                    className={styles.formInput}
                  />
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))', gap: '12px' }}>
                  <div>
                    <label className={styles.formLabel}>Type</label>
                    <select
                      value={editingAttr.type || 'enum'}
                      onChange={(e) =>
                        setEditingAttr({ ...editingAttr, type: e.target.value as AttributeDefinition['type'] })
                      }
                      className={styles.formInput}
                    >
                      {ATTRIBUTE_TYPES.map((t) => (
                        <option key={t.value} value={t.value}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={styles.formLabel}>Unit</label>
                    <input
                      type="text"
                      placeholder="e.g. GB, W"
                      value={editingAttr.unit || ''}
                      onChange={(e) => setEditingAttr({ ...editingAttr, unit: e.target.value })}
                      className={styles.formInput}
                    />
                  </div>
                </div>
                {usesOptions && (
                  <div>
                    <label className={styles.formLabel}>Options (comma separated)</label>
                    <input
                      type="text"
                      placeholder="DDR3, DDR4, DDR5"
                      value={optionsText}
                      onChange={(e) => setOptionsText(e.target.value)}
                      className={styles.formInput}
                    />
                  </div>
                )}
                <div>
                  <label className={styles.formLabel}>Display order</label>
                  <input
                    type="number"
                    value={editingAttr.displayOrder ?? 0}
                    onChange={(e) => setEditingAttr({ ...editingAttr, displayOrder: Number(e.target.value) })}
                    className={styles.formInput}
                  />
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px 20px', marginTop: '4px' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: 'var(--text-xs)' }}>
                    <input
                      type="checkbox"
                      checked={editingAttr.filterable ?? true}
                      onChange={(e) => setEditingAttr({ ...editingAttr, filterable: e.target.checked })}
                    />
                    <span>Filterable in Sidebar</span>
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: 'var(--text-xs)' }}>
                    <input
                      type="checkbox"
                      checked={editingAttr.compatKey ?? false}
                      onChange={(e) => setEditingAttr({ ...editingAttr, compatKey: e.target.checked })}
                    />
                    <span>Use as Compat Key</span>
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: 'var(--text-xs)' }}>
                    <input
                      type="checkbox"
                      checked={editingAttr.required ?? false}
                      onChange={(e) => setEditingAttr({ ...editingAttr, required: e.target.checked })}
                    />
                    <span>Required to publish</span>
                  </label>
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '20px' }}>
                <button type="button" onClick={() => setIsModalOpen(false)} className={styles.btnCancel}>
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="btn btn--primary"
                  style={{ minHeight: '36px', padding: '6px 14px' }}
                >
                  {saving ? 'Saving…' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
