/**
 * Lightweight passive scroll-state guard.
 *
 * Sets `data-scrolling="true"` on `<html>` while the window is actively scrolling
 * and clears it ~120ms after the last scroll event — or immediately if the user
 * intentionally moves their pointer (> 4px).
 *
 * Why:
 * - Prevents cards sweeping underneath a stationary mouse cursor during wheel
 *   scrolling from firing overlapping main-thread `@property` hover transitions
 *   and multi-layer box-shadow repaints.
 * - Pauses the full-page `stroke-dashoffset` SVG path repaint while the page is
 *   moving rapidly, resuming seamlessly in place once scrolling settles.
 * - Never uses `pointer-events: none`, so clicks, inputs, and inner scroll
 *   containers remain 100% responsive at all times.
 */

const SCROLL_IDLE_MS = 135;
const POINTER_RESUME_PX = 10;

let initialized = false;
let cleanupFn: (() => void) | null = null;

export function initScrollMotionGuard(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }
  if (initialized && cleanupFn) {
    return cleanupFn;
  }

  const root = document.documentElement;
  let timerId: number | null = null;
  let isScrolling = false;
  let lastPointerX: number | null = null;
  let lastPointerY: number | null = null;

  const clearScrolling = () => {
    if (timerId !== null) {
      window.clearTimeout(timerId);
      timerId = null;
    }
    if (isScrolling) {
      isScrolling = false;
      root.removeAttribute('data-scrolling');
      window.removeEventListener('pointermove', handlePointerMove);
    }
    lastPointerX = null;
    lastPointerY = null;
  };

  const handleScroll = () => {
    if (!isScrolling) {
      isScrolling = true;
      root.setAttribute('data-scrolling', 'true');
      window.addEventListener('pointermove', handlePointerMove, { passive: true });
    }
    if (timerId !== null) {
      window.clearTimeout(timerId);
    }
    timerId = window.setTimeout(clearScrolling, SCROLL_IDLE_MS);
  };

  const handlePointerMove = (e: PointerEvent) => {
    if (!isScrolling) return;
    if (lastPointerX === null || lastPointerY === null) {
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
      return;
    }
    const dx = Math.abs(e.clientX - lastPointerX);
    const dy = Math.abs(e.clientY - lastPointerY);
    if (dx + dy > POINTER_RESUME_PX) {
      clearScrolling();
    }
  };

  window.addEventListener('scroll', handleScroll, { passive: true });

  initialized = true;
  cleanupFn = () => {
    clearScrolling();
    window.removeEventListener('scroll', handleScroll);
    window.removeEventListener('pointermove', handlePointerMove);
    initialized = false;
    cleanupFn = null;
  };
  return cleanupFn;
}

export function __resetScrollMotionGuardForTests(): void {
  cleanupFn?.();
}
