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

/**
 * Staggers multiple low-priority prefetch tasks across sequential idle slices,
 * deferring while the user is actively scrolling so chunk parse/compile never
 * piles onto scroll frames.
 */
export function scheduleStaggeredIdlePrefetch(
  tasks: ReadonlyArray<() => unknown>,
  fallbackDelayMs = 2000,
): () => void {
  if (typeof window === 'undefined' || tasks.length === 0) {
    return () => {};
  }

  let cancelled = false;
  let index = 0;
  let cancelCurrent: (() => void) | null = null;

  const scheduleNext = (delayMs: number) => {
    if (cancelled || index >= tasks.length) return;
    cancelCurrent = scheduleIdlePrefetch(() => {
      if (cancelled) return;
      if (
        typeof document !== 'undefined' &&
        document.documentElement?.hasAttribute('data-scrolling')
      ) {
        const retryId = window.setTimeout(() => scheduleNext(250), 250);
        cancelCurrent = () => window.clearTimeout(retryId);
        return;
      }
      const task = tasks[index++];
      try {
        task?.();
      } catch {
        // Best-effort prefetch
      }
      if (!cancelled && index < tasks.length) {
        const gapId = window.setTimeout(() => scheduleNext(1200), 120);
        cancelCurrent = () => window.clearTimeout(gapId);
      }
    }, delayMs);
  };

  scheduleNext(fallbackDelayMs);

  return () => {
    cancelled = true;
    cancelCurrent?.();
    cancelCurrent = null;
  };
}
