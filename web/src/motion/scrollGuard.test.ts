import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { initScrollMotionGuard, __resetScrollMotionGuardForTests } from './scrollGuard';

describe('scrollGuard', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    __resetScrollMotionGuardForTests();
    document.documentElement.removeAttribute('data-scrolling');
  });

  afterEach(() => {
    __resetScrollMotionGuardForTests();
    document.documentElement.removeAttribute('data-scrolling');
    vi.useRealTimers();
  });

  it('sets data-scrolling on window scroll and clears it after idle debounce', () => {
    initScrollMotionGuard();
    expect(document.documentElement.getAttribute('data-scrolling')).toBeNull();

    window.dispatchEvent(new Event('scroll'));
    expect(document.documentElement.getAttribute('data-scrolling')).toBe('true');

    vi.advanceTimersByTime(80);
    expect(document.documentElement.getAttribute('data-scrolling')).toBe('true');

    // Continued scroll extends the idle window
    window.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(80);
    expect(document.documentElement.getAttribute('data-scrolling')).toBe('true');

    vi.advanceTimersByTime(60);
    expect(document.documentElement.getAttribute('data-scrolling')).toBeNull();
  });

  it('clears data-scrolling immediately on intentional pointer movement (>4px)', () => {
    initScrollMotionGuard();
    window.dispatchEvent(new Event('scroll'));
    expect(document.documentElement.getAttribute('data-scrolling')).toBe('true');

    const PointerEvt = typeof PointerEvent !== 'undefined' ? PointerEvent : MouseEvent;
    window.dispatchEvent(new PointerEvt('pointermove', { clientX: 100, clientY: 100 }));
    expect(document.documentElement.getAttribute('data-scrolling')).toBe('true');

    // Tiny jitter (<= 4px) keeps guard active
    window.dispatchEvent(new PointerEvt('pointermove', { clientX: 101, clientY: 102 }));
    expect(document.documentElement.getAttribute('data-scrolling')).toBe('true');

    // Deliberate movement (> 4px) resumes hover immediately
    window.dispatchEvent(new PointerEvt('pointermove', { clientX: 112, clientY: 105 }));
    expect(document.documentElement.getAttribute('data-scrolling')).toBeNull();
  });
});
