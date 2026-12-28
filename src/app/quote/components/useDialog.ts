import { useEffect, useRef, type RefObject } from 'react';

/** Open dialogs, newest last: only the top one reacts to the keyboard. */
const openDialogs: symbol[] = [];

/**
 * What every dialog of the quote page needs while it is open: focus moves into
 * it and back, Escape closes it, Tab stays inside, and the page behind it does
 * not scroll. Dialogs may be opened on top of each other.
 */
export function useDialog(isOpen: boolean, onClose: () => void): RefObject<HTMLDivElement | null> {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  useEffect(() => {
    if (!isOpen) return;
    const id = Symbol('dialog');
    openDialogs.push(id);
    const previousFocus = document.activeElement as HTMLElement | null;
    ref.current?.focus({ preventScroll: true });

    const onKey = (event: KeyboardEvent) => {
      if (openDialogs[openDialogs.length - 1] !== id) return;
      if (event.key === 'Escape') {
        close.current();
        return;
      }
      if (event.key !== 'Tab' || !ref.current) return;
      const focusable = ref.current.querySelectorAll<HTMLElement>(
        'a[href], button:not(:disabled), input:not(:disabled):not([tabindex="-1"]), select, textarea'
      );
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey ? active === first || active === ref.current : active === last) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    };
    document.addEventListener('keydown', onKey);

    // The gutter of the hidden scrollbar is replaced with padding, so the page
    // underneath does not shift sideways.
    const { body } = document;
    const previousOverflow = body.style.overflow;
    const previousPadding = body.style.paddingRight;
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
    body.style.overflow = 'hidden';
    if (scrollbarWidth > 0) body.style.paddingRight = `${scrollbarWidth}px`;

    return () => {
      openDialogs.splice(openDialogs.indexOf(id), 1);
      document.removeEventListener('keydown', onKey);
      body.style.overflow = previousOverflow;
      body.style.paddingRight = previousPadding;
      previousFocus?.focus?.({ preventScroll: true });
    };
  }, [isOpen]);

  return ref;
}
