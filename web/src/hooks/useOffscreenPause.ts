import { useEffect, useRef } from 'react';

let offscreenObserver: IntersectionObserver | null = null;
let visibilityListenersCount = 0;

function syncPageVisibility(): void {
  if (typeof document === 'undefined' || !document.documentElement) return;
  if (document.hidden) {
    document.documentElement.setAttribute('data-page-hidden', 'true');
  } else {
    document.documentElement.removeAttribute('data-page-hidden');
  }
}

function getOffscreenObserver(): IntersectionObserver | null {
  if (typeof window === 'undefined' || typeof window.IntersectionObserver !== 'function') {
    return null;
  }
  if (offscreenObserver) return offscreenObserver;
  offscreenObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.removeAttribute('data-offscreen');
        } else {
          entry.target.setAttribute('data-offscreen', 'true');
        }
      }
    },
    { threshold: 0 },
  );
  return offscreenObserver;
}

/** Test helper only: clears cached observer and visibility state between tests. */
export function __resetOffscreenObserverForTests(): void {
  offscreenObserver?.disconnect();
  offscreenObserver = null;
  if (typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', syncPageVisibility);
    document.documentElement?.removeAttribute('data-page-hidden');
  }
  visibilityListenersCount = 0;
}

/**
 * Toggles `data-offscreen="true"` directly on the target DOM element when it
 * leaves the viewport (zero React re-renders) and syncs `data-page-hidden="true"`
 * on `<html>` when `document.hidden` is true.
 */
export function useOffscreenPause<T extends Element>() {
  const ref = useRef<T | null>(null);

  useEffect(() => {
    const el = ref.current;
    const obs = el ? getOffscreenObserver() : null;
    if (el && obs) {
      obs.observe(el);
    }

    if (typeof document !== 'undefined') {
      if (visibilityListenersCount === 0) {
        document.addEventListener('visibilitychange', syncPageVisibility);
      }
      visibilityListenersCount++;
      syncPageVisibility();
    }

    return () => {
      if (el && offscreenObserver) {
        offscreenObserver.unobserve(el);
        el.removeAttribute('data-offscreen');
      }
      if (typeof document !== 'undefined') {
        visibilityListenersCount = Math.max(0, visibilityListenersCount - 1);
        if (visibilityListenersCount === 0) {
          document.removeEventListener('visibilitychange', syncPageVisibility);
        }
      }
    };
  }, []);

  return ref;
}
