'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ImagePlus, Loader2, Search, Trash2 } from 'lucide-react';
import admin from '../admin.module.css';
import styles from './quote-message.module.css';
import { messageOf } from './rows';

interface Picture {
  url: string;
  name: string;
}

/** The customer's message: typed, pasted, or read from pictures. */
export default function MessageBox({
  text,
  onText,
  onMatch,
  matching,
}: {
  text: string;
  onText: (update: (text: string) => string) => void;
  onMatch: () => void;
  matching: boolean;
}) {
  const [pictures, setPictures] = useState<Picture[]>([]);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const urls = useRef<string[]>([]);

  useEffect(() => () => {
    urls.current.forEach((url) => URL.revokeObjectURL(url));
    import('@/lib/spec-match/read-image').then(({ closeReader }) => closeReader()).catch(() => {});
  }, []);

  const addPictures = async (files: File[]) => {
    if (files.length === 0 || progress !== null) return;
    setError('');
    setProgress(0);
    const problems: string[] = [];
    try {
      const { readImage } = await import('@/lib/spec-match/read-image');
      for (const [index, file] of files.entries()) {
        try {
          const found = await readImage(file, (done) => setProgress((index + done) / files.length));
          const url = URL.createObjectURL(file);
          urls.current.push(url);
          setPictures((list) => [...list, { url, name: file.name || 'Pasted picture' }]);
          if (found) onText((before) => (before.trim() ? `${before.trimEnd()}\n${found}` : found));
          else problems.push(`No text was found in ${file.name || 'the picture'}.`);
        } catch (e) {
          problems.push(`${file.name ? `${file.name}: ` : ''}${messageOf(e)}`);
        }
      }
    } catch (e) {
      problems.push(messageOf(e));
    } finally {
      setProgress(null);
      setError(problems.join(' '));
    }
  };

  const picturesIn = (list: FileList | null) => [...(list ?? [])].filter((file) => file.type.startsWith('image/') || /\.(?:heic|heif)$/i.test(file.name));

  const clear = () => {
    onText(() => '');
    urls.current.forEach((url) => URL.revokeObjectURL(url));
    urls.current = [];
    setPictures([]);
    setError('');
  };

  return (
    <section
      className={`${admin.settingsCard} ${dragging ? styles.dropping : ''}`}
      aria-labelledby="message-title"
      onPaste={(event) => {
        const files = picturesIn(event.clipboardData.files);
        // Copied table cells bring a picture along with their text: the text is better.
        if (files.length === 0 || event.clipboardData.getData('text/plain')) return;
        event.preventDefault();
        void addPictures(files);
      }}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        setDragging(false);
        const files = picturesIn(event.dataTransfer.files);
        if (files.length > 0) void addPictures(files);
        else setError('Only pictures can be dropped here: JPG, PNG or WebP.');
      }}
    >
      <h2 id="message-title" className={styles.cardTitle}>1. Customer&apos;s message</h2>
      <p className={admin.fieldHint}>Paste the text, or add a picture of the specification. You can also paste a screenshot with Ctrl+V.</p>

      <div className={pictures.length > 0 ? styles.messageWithPictures : undefined}>
        <textarea
          className={`${admin.formInput} ${styles.message}`}
          aria-label="Customer's message"
          rows={pictures.length > 0 ? 14 : 9}
          maxLength={20000}
          value={text}
          onChange={(event) => onText(() => event.target.value)}
          placeholder={'Example:\ni5 12400f, B760 motherboard, 16GB DDR4\n512GB NVMe SSD, RTX 5060, 650W SMPS, cabinet'}
        />
        {pictures.length > 0 && (
          <div className={styles.pictures}>
            {pictures.map((picture) => (
              <a key={picture.url} href={picture.url} target="_blank" rel="noreferrer" title="Open the picture in full size">
                {/* A local preview, never uploaded, so next/image has nothing to optimise. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={picture.url} alt={`Customer's picture: ${picture.name}`} />
              </a>
            ))}
          </div>
        )}
      </div>
      {pictures.length > 0 && progress === null && (
        <p className={styles.note}>Text read from a picture can have mistakes. Compare it with the picture and correct it before finding products.</p>
      )}

      <div aria-live="polite">
        {progress !== null && (
          <div className={styles.progress}>
            <Loader2 size={16} className={styles.spin} aria-hidden="true" />
            <span>Reading the picture… {Math.round(progress * 100)}%</span>
            <span className={styles.bar}><span style={{ width: `${Math.round(progress * 100)}%` }} /></span>
          </div>
        )}
      </div>
      {error && <div className={admin.loadErrorBanner} role="alert">{error}</div>}

      <div className={styles.actions}>
        <button type="button" className="btn btn--primary" onClick={onMatch} disabled={!text.trim() || matching || progress !== null}>
          {matching ? <Loader2 size={16} className={styles.spin} aria-hidden="true" /> : <Search size={16} aria-hidden="true" />}
          {matching ? 'Finding…' : 'Find products'}
        </button>
        <button type="button" className={admin.btnSecondary} onClick={() => fileInput.current?.click()} disabled={progress !== null}>
          <ImagePlus size={16} aria-hidden="true" /> Add picture
        </button>
        {(text || pictures.length > 0) && (
          <button type="button" className={admin.btnCancel} onClick={clear} disabled={progress !== null}>
            <Trash2 size={16} aria-hidden="true" /> Clear
          </button>
        )}
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(event) => {
            void addPictures([...(event.target.files ?? [])]);
            event.target.value = '';
          }}
        />
      </div>
    </section>
  );
}
