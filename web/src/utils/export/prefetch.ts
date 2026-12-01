let xlsxPromise: Promise<unknown> | null = null;
let jszipPromise: Promise<unknown> | null = null;

/**
 * Prefetches the xlsx chunk on hover or idle so first export responds quickly.
 */
export function prefetchXlsx(): void {
  if (!xlsxPromise) {
    xlsxPromise = import('xlsx').catch(() => {
      xlsxPromise = null;
    });
  }
}

/**
 * Prefetches the jszip chunk on hover or idle for batch archive exports.
 */
export function prefetchJszip(): void {
  if (!jszipPromise) {
    jszipPromise = import('jszip').catch(() => {
      jszipPromise = null;
    });
  }
}

/**
 * Schedules a prefetch callback during browser idle time with a 2s timeout fallback.
 */
export function scheduleIdlePrefetch(task: () => void, fallbackDelayMs = 2000): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }

  const win = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };

  if (typeof win.requestIdleCallback === 'function') {
    const idleId = win.requestIdleCallback(() => task(), { timeout: fallbackDelayMs });
    return () => {
      if (typeof win.cancelIdleCallback === 'function') {
        win.cancelIdleCallback(idleId);
      }
    };
  }

  const timerId = window.setTimeout(task, fallbackDelayMs);
  return () => window.clearTimeout(timerId);
}
