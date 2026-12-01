import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export interface UseVirtualRowsOptions {
  count: number;
  scrollRoot: HTMLElement | null;
  estimateHeight?: number;
  overscan?: number;
  minVirtualCount?: number;
  fixedRowHeight?: boolean;
}

export interface VirtualRangeResult {
  isVirtualized: boolean;
  startIndex: number;
  endIndex: number;
  visibleStart: number;
  visibleEnd: number;
  scrollTop: number;
  topSpacerHeight: number;
  bottomSpacerHeight: number;
  measureRow: (index: number) => (el: HTMLElement | null) => void;
}

interface RangeSnapshot {
  visibleStart: number;
  visibleEnd: number;
  startIndex: number;
  endIndex: number;
  isAfterThreshold: boolean;
}

const DEFAULT_THRESHOLD_PX = 180;

/**
 * Lightweight, dependency-free virtualizer for table rows.
 * Supports O(1) fixed-row-height mode (zero DOM measurement during scroll)
 * and dynamic-row-height fallback, while rendering all rows in jsdom/small lists.
 *
 * Performance guarantees:
 * - In `fixedRowHeight` mode, scroll events only trigger a React state update when
 *   the visible row index changes (`visibleStart` / `visibleEnd`) or when crossing
 *   the back-to-top threshold (180px), avoiding 60fps re-renders on sub-row pixel ticks.
 * - `measureRow(index)` returns a stable per-index ref callback so `React.memo` on rows
 *   is never broken by inline closure allocations.
 */
export function useVirtualRows({
  count,
  scrollRoot,
  estimateHeight = 56,
  overscan = 8,
  minVirtualCount = 80,
  fixedRowHeight = false,
}: UseVirtualRowsOptions): VirtualRangeResult {
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(0);
  const [measureVersion, setMeasureVersion] = useState(0);

  const heightsRef = useRef<Float64Array>(new Float64Array(0));
  const offsetsRef = useRef<Float64Array | null>(null);
  const rafScrollRef = useRef<number | null>(null);
  const rafMeasureRef = useRef<number | null>(null);
  const lastSnapRef = useRef<RangeSnapshot | null>(null);
  const measureCallbacksRef = useRef<Map<number, (el: HTMLElement | null) => void>>(new Map());

  if (!fixedRowHeight && heightsRef.current.length !== count) {
    const next = new Float64Array(count);
    next.fill(estimateHeight);
    heightsRef.current = next;
  }

  // Reset scroll position when dataset size changes (e.g. search/filter)
  useEffect(() => {
    lastSnapRef.current = null;
    if (!scrollRoot) return;
    scrollRoot.scrollTop = 0;
    setScrollTop(0);
  }, [count, scrollRoot]);

  useEffect(() => {
    if (!scrollRoot) {
      setViewportHeight(0);
      return;
    }

    const updateViewport = () => {
      setViewportHeight(scrollRoot.clientHeight);
    };
    updateViewport();

    const handleScroll = () => {
      if (rafScrollRef.current !== null) return;
      rafScrollRef.current = window.requestAnimationFrame(() => {
        rafScrollRef.current = null;
        const nextTop = scrollRoot.scrollTop;
        const vh = scrollRoot.clientHeight > 0 ? scrollRoot.clientHeight : 640;
        const virtualActive = count > minVirtualCount;

        if (fixedRowHeight && virtualActive && estimateHeight > 0) {
          const visibleStart = Math.min(count - 1, Math.max(0, Math.floor(nextTop / estimateHeight)));
          const visibleCount = Math.max(1, Math.ceil(vh / estimateHeight));
          const visibleEnd = Math.min(count - 1, visibleStart + visibleCount - 1);
          const startIndex = Math.max(0, visibleStart - overscan);
          const endIndex = Math.min(count - 1, visibleEnd + overscan);
          const isAfterThreshold = nextTop > DEFAULT_THRESHOLD_PX;

          const prev = lastSnapRef.current;
          if (
            prev &&
            prev.visibleStart === visibleStart &&
            prev.visibleEnd === visibleEnd &&
            prev.startIndex === startIndex &&
            prev.endIndex === endIndex &&
            prev.isAfterThreshold === isAfterThreshold
          ) {
            return;
          }

          lastSnapRef.current = {
            visibleStart,
            visibleEnd,
            startIndex,
            endIndex,
            isAfterThreshold,
          };
        } else if (virtualActive && offsetsRef.current && offsetsRef.current.length === count + 1) {
          const curOffsets = offsetsRef.current;
          let lo = 0;
          let hi = count - 1;
          while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (curOffsets[mid + 1] <= nextTop) {
              lo = mid + 1;
            } else {
              hi = mid;
            }
          }
          const visibleStart = lo;
          const targetBottom = nextTop + vh;
          let visibleEnd = visibleStart;
          while (visibleEnd < count - 1 && curOffsets[visibleEnd + 1] < targetBottom) {
            visibleEnd++;
          }
          const startIndex = Math.max(0, visibleStart - overscan);
          const endIndex = Math.min(count - 1, visibleEnd + overscan);
          const isAfterThreshold = nextTop > DEFAULT_THRESHOLD_PX;

          const prev = lastSnapRef.current;
          if (
            prev &&
            prev.visibleStart === visibleStart &&
            prev.visibleEnd === visibleEnd &&
            prev.startIndex === startIndex &&
            prev.endIndex === endIndex &&
            prev.isAfterThreshold === isAfterThreshold
          ) {
            return;
          }

          lastSnapRef.current = {
            visibleStart,
            visibleEnd,
            startIndex,
            endIndex,
            isAfterThreshold,
          };
        } else if (!virtualActive) {
          const isAfterThreshold = nextTop > DEFAULT_THRESHOLD_PX;
          const prev = lastSnapRef.current;
          if (prev && prev.isAfterThreshold === isAfterThreshold) {
            return;
          }
          lastSnapRef.current = {
            visibleStart: 0,
            visibleEnd: Math.max(0, count - 1),
            startIndex: 0,
            endIndex: Math.max(0, count - 1),
            isAfterThreshold,
          };
        }

        setScrollTop(nextTop);
      });
    };

    scrollRoot.addEventListener('scroll', handleScroll, { passive: true });

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(updateViewport);
      ro.observe(scrollRoot);
    } else {
      window.addEventListener('resize', updateViewport);
    }

    return () => {
      scrollRoot.removeEventListener('scroll', handleScroll);
      if (ro) {
        ro.disconnect();
      } else {
        window.removeEventListener('resize', updateViewport);
      }
      if (rafScrollRef.current !== null) {
        window.cancelAnimationFrame(rafScrollRef.current);
        rafScrollRef.current = null;
      }
      if (rafMeasureRef.current !== null) {
        window.cancelAnimationFrame(rafMeasureRef.current);
        rafMeasureRef.current = null;
      }
    };
  }, [scrollRoot, count, minVirtualCount, fixedRowHeight, estimateHeight, overscan]);

  const isVirtualized = count > minVirtualCount;
  const effectiveViewportHeight = viewportHeight > 0 ? viewportHeight : 640;

  const offsets = useMemo(() => {
    if (!isVirtualized || fixedRowHeight) {
      offsetsRef.current = null;
      return null;
    }
    const arr = new Float64Array(count + 1);
    const heights = heightsRef.current;
    for (let i = 0; i < count; i++) {
      arr[i + 1] = arr[i] + (heights[i] || estimateHeight);
    }
    offsetsRef.current = arr;
    return arr;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isVirtualized, fixedRowHeight, count, estimateHeight, measureVersion]);

  useEffect(() => {
    measureCallbacksRef.current.clear();
  }, [isVirtualized, fixedRowHeight]);

  const measureRow = useCallback(
    (index: number) => {
      let cb = measureCallbacksRef.current.get(index);
      if (cb) return cb;
      cb = (el: HTMLElement | null) => {
        if (!isVirtualized || fixedRowHeight || !el) return;
        const measured = el.getBoundingClientRect().height;
        if (measured <= 0) return;
        const prev = heightsRef.current[index];
        if (Math.abs(measured - prev) > 0.5) {
          heightsRef.current[index] = measured;
          if (rafMeasureRef.current === null) {
            rafMeasureRef.current = window.requestAnimationFrame(() => {
              rafMeasureRef.current = null;
              setMeasureVersion((v) => v + 1);
            });
          }
        }
      };
      measureCallbacksRef.current.set(index, cb);
      return cb;
    },
    [isVirtualized, fixedRowHeight],
  );

  if (!isVirtualized) {
    return {
      isVirtualized: false,
      startIndex: 0,
      endIndex: Math.max(0, count - 1),
      visibleStart: 0,
      visibleEnd: Math.max(0, count - 1),
      scrollTop,
      topSpacerHeight: 0,
      bottomSpacerHeight: 0,
      measureRow,
    };
  }

  if (fixedRowHeight) {
    const visibleStart = Math.min(count - 1, Math.max(0, Math.floor(scrollTop / estimateHeight)));
    const visibleCount = Math.max(1, Math.ceil(effectiveViewportHeight / estimateHeight));
    const visibleEnd = Math.min(count - 1, visibleStart + visibleCount - 1);
    const startIndex = Math.max(0, visibleStart - overscan);
    const endIndex = Math.min(count - 1, visibleEnd + overscan);
    const topSpacerHeight = startIndex * estimateHeight;
    const bottomSpacerHeight = Math.max(0, (count - 1 - endIndex) * estimateHeight);

    return {
      isVirtualized: true,
      startIndex,
      endIndex,
      visibleStart,
      visibleEnd,
      scrollTop,
      topSpacerHeight,
      bottomSpacerHeight,
      measureRow,
    };
  }

  if (!offsets) {
    return {
      isVirtualized: false,
      startIndex: 0,
      endIndex: Math.max(0, count - 1),
      visibleStart: 0,
      visibleEnd: Math.max(0, count - 1),
      scrollTop,
      topSpacerHeight: 0,
      bottomSpacerHeight: 0,
      measureRow,
    };
  }

  let lo = 0;
  let hi = count - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (offsets[mid + 1] <= scrollTop) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  const visibleStart = lo;
  const targetBottom = scrollTop + effectiveViewportHeight;

  let visibleEnd = visibleStart;
  while (visibleEnd < count - 1 && offsets[visibleEnd + 1] < targetBottom) {
    visibleEnd++;
  }

  const startIndex = Math.max(0, visibleStart - overscan);
  const endIndex = Math.min(count - 1, visibleEnd + overscan);
  const totalHeight = offsets[count];
  const topSpacerHeight = offsets[startIndex];
  const bottomSpacerHeight = Math.max(0, totalHeight - offsets[endIndex + 1]);

  return {
    isVirtualized: true,
    startIndex,
    endIndex,
    visibleStart,
    visibleEnd,
    scrollTop,
    topSpacerHeight,
    bottomSpacerHeight,
    measureRow,
  };
}
