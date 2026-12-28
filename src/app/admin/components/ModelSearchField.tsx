'use client';

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { searchModels } from '@/lib/catalog/search-models';
import styles from '../admin.module.css';

/** Thousands of rows would make typing slow; a search narrows them quickly. */
const MAX_SHOWN = 200;

/**
 * Searchable list of processor or motherboard models; picking one fills in the
 * specs below it. Not a <datalist>: Chrome shows at most 512 of its options,
 * which hid every AMD processor.
 */
export default function ModelSearchField<T extends { name: string }>({
  label,
  placeholder,
  brands,
  models,
  group,
  value,
  onChange,
  find,
  describe,
  missing: missingFrom,
  fromText,
}: {
  label: string;
  placeholder: string;
  /** First words of the names that get a filter button. */
  brands: string[];
  models: T[];
  /** Listed first, and on its own until something is typed. */
  group?: { name: string; includes: (model: T) => boolean };
  value: string;
  onChange: (text: string, model: T | undefined) => void;
  find: (models: T[], text: string) => T | undefined;
  /** The grey text beside a name; it can be searched as well. */
  describe: (model: T) => string;
  /** What is not known about a model, in words. */
  missing: (model: T) => string[];
  /** Makes a model out of text that is not in the list, if it says enough. */
  fromText?: (text: string) => T | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [brand, setBrand] = useState('All');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  // A name worked out from text stays chosen only if it was picked.
  const [picked, setPicked] = useState<T>();
  const model = find(models, value) ?? (picked?.name === value ? picked : undefined);
  const missing = model ? missingFrom(model) : [];
  // With a model already chosen, opening the list offers the others again.
  const query = model?.name === value ? '' : value.trim();

  const results = useMemo(() => {
    const ofBrand = brand === 'All' ? models : models.filter((m) => m.name.startsWith(`${brand} `));
    if (!query && group && brand === 'All') return ofBrand.filter(group.includes);
    const found = searchModels(ofBrand, query, describe);
    if (!query || !group) return found;
    return [...found.filter(group.includes), ...found.filter((m) => !group.includes(m))];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the functions only depend on the group's name
  }, [models, brand, query, group?.name]);
  const made = query && !find(models, query) ? fromText?.(query) : undefined;
  const shown = made ? [...results.slice(0, MAX_SHOWN), made] : results.slice(0, MAX_SHOWN);

  useEffect(() => {
    if (open) listRef.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  const pick = (chosen: T) => {
    setPicked(chosen);
    onChange(chosen.name, chosen);
    setOpen(false);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) setOpen(true);
      else setActive((i) => Math.max(0, Math.min(shown.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))));
    } else if (e.key === 'Enter') {
      // Never submits the product form from the search box.
      e.preventDefault();
      if (open && shown[active]) pick(shown[active]);
    } else if (e.key === 'Escape' && open) {
      e.stopPropagation();
      setOpen(false);
    }
  };

  return (
    <div className={styles.formGroup} style={{ gridColumn: '1 / -1', position: 'relative' }}>
      <label className={styles.formLabel} htmlFor="model-search">
        {label} (fills in the specs below)
      </label>
      <input
        id="model-search"
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls="model-search-list"
        aria-activedescendant={open && shown[active] ? `model-search-${active}` : undefined}
        autoComplete="off"
        value={value}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onChange={(e) => {
          onChange(e.target.value, undefined);
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={handleKeyDown}
        placeholder={models.length ? placeholder : 'Loading models...'}
        className={styles.formInput}
      />

      {open && models.length > 0 && (
        // Keeps the focus in the box, so a click is not taken as leaving it.
        <div className={styles.modelPanel} onMouseDown={(e) => e.preventDefault()}>
          <div className={styles.modelPanelHead}>
            {['All', ...brands].map((name) => (
              <button
                key={name}
                type="button"
                aria-pressed={brand === name}
                className={brand === name ? styles.modelBrandActive : styles.modelBrand}
                onClick={() => {
                  setBrand(name);
                  setActive(0);
                }}
              >
                {name}
              </button>
            ))}
            <span>
              {results.length} {results.length === 1 ? 'model' : 'models'}
              {!query && group && brand === 'All' ? ` for ${group.name}` : ''}
              {results.length > MAX_SHOWN ? `, first ${MAX_SHOWN} shown` : ''}
            </span>
          </div>
          <ul id="model-search-list" role="listbox" aria-label={label} ref={listRef} className={styles.modelList}>
            {shown.map((m, index) => (
              <li
                key={m === made ? 'from-text' : m.name}
                id={`model-search-${index}`}
                role="option"
                aria-selected={index === active}
                className={index === active ? styles.modelOptionActive : styles.modelOption}
                onMouseMove={() => index !== active && setActive(index)}
                onClick={() => pick(m)}
              >
                <strong>{m === made ? `Use "${m.name}"` : m.name}</strong>
                <span>{m === made ? `Not in the list. From its name: ${describe(m)}` : describe(m)}</span>
              </li>
            ))}
          </ul>
          {shown.length === 0 && (
            <p className={styles.modelEmpty}>No model found. Check the spelling, or fill in the specs below by hand.</p>
          )}
        </div>
      )}

      {!open && model && (
        <p className={styles.optionNote}>
          <button
            type="button"
            onClick={() => onChange(model.name, model)}
            style={{ textDecoration: 'underline', fontWeight: 600, color: 'inherit' }}
          >
            Fill in the specs of {model.name}
          </button>
          {missing.length > 0 && (
            <span style={{ display: 'block', color: '#b45309' }}>
              We have no information on: {missing.join(', ')}. Please fill this in yourself.
            </span>
          )}
        </p>
      )}
      {!open && query && !model && (
        <p className={styles.optionNote} style={{ color: '#b45309' }}>
          {shown.length > 0
            ? 'No model chosen yet. Click the box and pick one from the list.'
            : 'This model is not in the list. Fill in the specs below by hand.'}
        </p>
      )}
    </div>
  );
}
