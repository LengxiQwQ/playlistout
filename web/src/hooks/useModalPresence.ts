import { useEffect, useState } from 'react';
import { prefersReducedMotion } from '../utils/scroll';

export const MODAL_EXIT_DURATION_MS = 150;

/**
 * Keeps a modal mounted long enough to play its exit animation when `isOpen`
 * transitions from `true` to `false`. Unmounts immediately under reduced motion.
 */
export function useModalPresence(
  isOpen: boolean,
  durationMs: number = MODAL_EXIT_DURATION_MS,
): { shouldRender: boolean; isClosing: boolean } {
  const [shouldRender, setShouldRender] = useState(isOpen);
  const [isClosing, setIsClosing] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setShouldRender(true);
      setIsClosing(false);
      return;
    }

    if (!shouldRender) {
      setIsClosing(false);
      return;
    }

    if (prefersReducedMotion()) {
      setIsClosing(false);
      setShouldRender(false);
      return;
    }

    setIsClosing(true);
    const timer = window.setTimeout(() => {
      setIsClosing(false);
      setShouldRender(false);
    }, durationMs);

    return () => window.clearTimeout(timer);
  }, [isOpen, shouldRender, durationMs]);

  return { shouldRender, isClosing };
}
