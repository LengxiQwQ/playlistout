import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, act } from '@testing-library/react';
import React from 'react';
import {
  useOffscreenPause,
  __resetOffscreenObserverForTests,
} from './useOffscreenPause';

const TestAnimatedBox: React.FC = () => {
  const ref = useOffscreenPause<HTMLDivElement>();
  return React.createElement('div', { ref, 'data-testid': 'animated-box' }, 'content');
};

describe('useOffscreenPause', () => {
  beforeEach(() => {
    __resetOffscreenObserverForTests();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    __resetOffscreenObserverForTests();
  });

  it('toggles data-offscreen="true" when element leaves and re-enters viewport', () => {
    const observeMock = vi.fn();
    const unobserveMock = vi.fn();
    let observerCallback: IntersectionObserverCallback | null = null;

    class MockIntersectionObserver {
      constructor(cb: IntersectionObserverCallback) {
        observerCallback = cb;
      }
      observe = observeMock;
      unobserve = unobserveMock;
      disconnect = vi.fn();
      takeRecords = () => [];
      root = null;
      rootMargin = '';
      thresholds = [];
    }

    vi.stubGlobal('IntersectionObserver', MockIntersectionObserver);

    const { unmount } = render(React.createElement(TestAnimatedBox));
    const box = screen.getByTestId('animated-box');
    expect(observeMock).toHaveBeenCalledWith(box);
    expect(box).not.toHaveAttribute('data-offscreen');

    act(() => {
      observerCallback?.(
        [{ isIntersecting: false, target: box } as unknown as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
    });
    expect(box).toHaveAttribute('data-offscreen', 'true');

    act(() => {
      observerCallback?.(
        [{ isIntersecting: true, target: box } as unknown as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
    });
    expect(box).not.toHaveAttribute('data-offscreen');

    unmount();
    expect(unobserveMock).toHaveBeenCalledWith(box);
  });

  it('toggles data-page-hidden="true" on documentElement when document.hidden changes', () => {
    let hidden = false;
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get: () => hidden,
    });

    render(React.createElement(TestAnimatedBox));
    expect(document.documentElement).not.toHaveAttribute('data-page-hidden');

    act(() => {
      hidden = true;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(document.documentElement).toHaveAttribute('data-page-hidden', 'true');

    act(() => {
      hidden = false;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(document.documentElement).not.toHaveAttribute('data-page-hidden');

    // Clean up custom property descriptor
    delete (document as unknown as Record<string, unknown>).hidden;
  });
});
