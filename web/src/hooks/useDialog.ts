import { useEffect, useRef } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'details > summary',
  '[tabindex]:not([tabindex="-1"])',
  '[contenteditable="true"]',
].join(', ');

const openDialogStack: symbol[] = [];
let savedBodyOverflow: string | null = null;

function isElementFocusable(el: HTMLElement, container: HTMLElement): boolean {
  if (el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') {
    return false;
  }

  let current: HTMLElement | null = el;
  while (current && current !== container) {
    if (
      current.hasAttribute('hidden') ||
      current.hasAttribute('inert') ||
      current.getAttribute('aria-hidden') === 'true'
    ) {
      return false;
    }
    const style = window.getComputedStyle(current);
    if (style.display === 'none' || style.visibility === 'hidden') {
      return false;
    }
    current = current.parentElement;
  }

  return true;
}

export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const candidates = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  candidates.sort((a, b) => {
    if (a === b) return 0;
    const pos = a.compareDocumentPosition(b);
    return pos & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
  });
  return candidates.filter((el) => isElementFocusable(el, container));
}

function setRootInert(rootSelector: string, inert: boolean): void {
  const rootEl = document.querySelector<HTMLElement>(rootSelector);
  if (!rootEl) return;

  if (inert) {
    rootEl.setAttribute('inert', '');
    if ('inert' in rootEl) {
      (rootEl as HTMLElement & { inert: boolean }).inert = true;
    }
  } else {
    rootEl.removeAttribute('inert');
    if ('inert' in rootEl) {
      (rootEl as HTMLElement & { inert: boolean }).inert = false;
    }
  }
}

export interface UseDialogOptions {
  /** Whether the dialog is currently active/open (pass `isOpen && shouldRender` when using exit animations). */
  isOpen: boolean;
  onClose: () => void;
  dialogRef: React.RefObject<HTMLElement | null>;
  initialFocusRef?: React.RefObject<HTMLElement | null>;
  rootSelector?: string;
}

/**
 * Manages modal dialog accessibility:
 * - Moves focus into the dialog when opened
 * - Traps Tab / Shift+Tab focus within the dialog
 * - Closes on Escape (topmost dialog only)
 * - Marks `#root` as `inert` while open
 * - Restores focus to the triggering element when closed
 */
export function useDialog({
  isOpen,
  onClose,
  dialogRef,
  initialFocusRef,
  rootSelector = '#root',
}: UseDialogOptions): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;
    const dialogEl = dialogRef.current;
    if (!dialogEl) return;

    const dialogToken = Symbol('dialog');
    openDialogStack.push(dialogToken);

    const activeOnOpen = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousFocus = activeOnOpen && !dialogEl.contains(activeOnOpen) ? activeOnOpen : null;

    if (openDialogStack.length === 1) {
      setRootInert(rootSelector, true);
      savedBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }

    const focusables = getFocusableElements(dialogEl);
    const preferredInitial =
      initialFocusRef?.current && isElementFocusable(initialFocusRef.current, dialogEl)
        ? initialFocusRef.current
        : null;
    const initialTarget = preferredInitial ?? focusables[0] ?? dialogEl;
    initialTarget.focus({ preventScroll: true });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (openDialogStack[openDialogStack.length - 1] !== dialogToken) {
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
        return;
      }

      if (e.key !== 'Tab') {
        return;
      }

      const currentFocusables = getFocusableElements(dialogEl);
      if (currentFocusables.length === 0) {
        e.preventDefault();
        dialogEl.focus({ preventScroll: true });
        return;
      }

      const first = currentFocusables[0];
      const last = currentFocusables[currentFocusables.length - 1];
      const active = document.activeElement;

      if (!active || !dialogEl.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus({ preventScroll: true });
        return;
      }

      if (e.shiftKey) {
        if (active === first || active === dialogEl) {
          e.preventDefault();
          last.focus({ preventScroll: true });
        }
      } else if (active === last) {
        e.preventDefault();
        first.focus({ preventScroll: true });
      }
    };

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);

      const idx = openDialogStack.lastIndexOf(dialogToken);
      if (idx !== -1) {
        openDialogStack.splice(idx, 1);
      }

      if (openDialogStack.length === 0) {
        setRootInert(rootSelector, false);
        document.body.style.overflow = savedBodyOverflow ?? '';
        savedBodyOverflow = null;
      }

      if (previousFocus && previousFocus.isConnected && typeof previousFocus.focus === 'function') {
        previousFocus.focus({ preventScroll: true });
      }
    };
  }, [isOpen, dialogRef, initialFocusRef, rootSelector]);
}
