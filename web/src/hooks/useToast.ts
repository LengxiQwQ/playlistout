import { useCallback, useEffect, useRef, useState } from 'react';

export type ToastVariant = 'success' | 'error' | 'info';

export interface UseToastResult {
  /** Current toast text, or null when no toast is visible. */
  message: string | null;
  /** Variant of the current toast (defaults to 'info'). */
  variant: ToastVariant;
  /** Show a toast. Any previous toast and its pending auto-hide timer are replaced. */
  show: (message: string, variant?: ToastVariant) => void;
  /** Hide the current toast immediately and cancel its auto-hide timer. */
  hide: () => void;
}

interface ToastState {
  message: string;
  variant: ToastVariant;
}

/**
 * Lightweight transient toast state with a single owned timer.
 *
 * - A new `show()` clears the previous timer, so an older timer can never
 *   dismiss a newer toast.
 * - The timer is cleared on unmount, so no state update fires after unmount.
 */
export function useToast(durationMs: number = 3000): UseToastResult {
  const [toast, setToast] = useState<ToastState | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const hide = useCallback(() => {
    clearTimer();
    setToast(null);
  }, [clearTimer]);

  const show = useCallback(
    (message: string, variant: ToastVariant = 'info') => {
      clearTimer();
      setToast({ message, variant });
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        setToast(null);
      }, durationMs);
    },
    [clearTimer, durationMs],
  );

  useEffect(() => clearTimer, [clearTimer]);

  return {
    message: toast ? toast.message : null,
    variant: toast ? toast.variant : 'info',
    show,
    hide,
  };
}
