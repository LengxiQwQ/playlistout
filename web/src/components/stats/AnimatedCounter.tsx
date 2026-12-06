import React, { useEffect, useRef } from 'react';

export interface AnimatedCounterProps {
  value: number;
  start?: boolean;
}

export const AnimatedCounter: React.FC<AnimatedCounterProps> = React.memo(({ value, start = true }) => {
  const isTestMode = typeof import.meta !== 'undefined' && import.meta.env?.MODE === 'test';
  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const effectiveStart = isTestMode || prefersReducedMotion || start;

  const spanRef = useRef<HTMLSpanElement | null>(null);
  const latestDisplayRef = useRef<number>(effectiveStart ? value : 0);

  useEffect(() => {
    const el = spanRef.current;
    if (typeof window === 'undefined' || isTestMode || prefersReducedMotion) {
      latestDisplayRef.current = value;
      if (el) el.textContent = value.toLocaleString();
      return;
    }
    if (!effectiveStart) {
      latestDisplayRef.current = 0;
      if (el) el.textContent = '0';
      return;
    }
    const startVal = latestDisplayRef.current;
    if (startVal === value) {
      if (el) el.textContent = value.toLocaleString();
      return;
    }
    let startTimestamp: number | null = null;
    const duration = 750;

    let frameId: number;
    const step = (timestamp: number) => {
      if (!startTimestamp) startTimestamp = timestamp;
      const progress = Math.min((timestamp - startTimestamp) / duration, 1);
      const ease = 1 - Math.pow(1 - progress, 3);
      const nextVal = Math.round(startVal + (value - startVal) * ease);
      if (nextVal !== latestDisplayRef.current) {
        latestDisplayRef.current = nextVal;
        if (spanRef.current) {
          spanRef.current.textContent = nextVal.toLocaleString();
        }
      }
      if (progress < 1) {
        frameId = window.requestAnimationFrame(step);
      }
    };
    frameId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(frameId);
  }, [value, effectiveStart, isTestMode, prefersReducedMotion]);

  const initialText = (
    isTestMode || prefersReducedMotion
      ? value
      : effectiveStart
        ? latestDisplayRef.current
        : 0
  ).toLocaleString();

  return <span ref={spanRef}>{initialText}</span>;
});
AnimatedCounter.displayName = 'AnimatedCounter';

export default AnimatedCounter;
