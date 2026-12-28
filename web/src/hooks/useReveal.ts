import { useEffect, useRef, useState } from 'react';
import { isRevealEnabled } from '../motion/revealEnv';

type Callback = (visible: boolean) => void;
const callbacks = new WeakMap<Element, Callback>();
let observer: IntersectionObserver | null = null;

function getObserver(): IntersectionObserver {
  if (observer) return observer;
  const isCompactViewport =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(max-width: 768px)')?.matches);
  observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          callbacks.get(entry.target)?.(true);
          observer?.unobserve(entry.target);
          callbacks.delete(entry.target);
        }
      }
    },
    { threshold: 0, rootMargin: isCompactViewport ? '0px 0px 120px 0px' : '0px 0px -8% 0px' },
  );
  return observer;
}

/** Test helper only: clears cached observer instance across stubbed globals. */
export function __resetRevealObserverForTests(): void {
  observer?.disconnect();
  observer = null;
}

export function useReveal<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const [revealed, setRevealed] = useState(() => !isRevealEnabled());

  useEffect(() => {
    const el = ref.current;
    if (!el || revealed) return;
    // Keyboard users: reveal immediately if focus lands inside a hidden block.
    const onFocus = () => setRevealed(true);
    el.addEventListener('focusin', onFocus);
    callbacks.set(el, () => setRevealed(true));
    getObserver().observe(el);
    return () => {
      el.removeEventListener('focusin', onFocus);
      observer?.unobserve(el);
      callbacks.delete(el);
    };
  }, [revealed]);

  return { ref, revealed };
}

/**
 * Zero-re-render variant for pure CSS `[data-revealed="true"]` reveal wrappers:
 * mutates `data-revealed` directly on the DOM node when the element intersects
 * or receives keyboard focus, avoiding React state updates during scroll frames.
 * A ref tracks the revealed state so subsequent parent re-renders never revert
 * `data-revealed` back to `"false"`.
 */
export function useRevealDom<T extends HTMLElement>(onReveal?: () => void) {
  const ref = useRef<T | null>(null);
  const revealedRef = useRef(!isRevealEnabled());
  const onRevealRef = useRef(onReveal);
  onRevealRef.current = onReveal;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (revealedRef.current) {
      if (el.getAttribute('data-revealed') !== 'true') {
        el.setAttribute('data-revealed', 'true');
      }
      return;
    }

    const revealNow = () => {
      if (revealedRef.current) return;
      revealedRef.current = true;
      el.setAttribute('data-revealed', 'true');
      el.removeEventListener('focusin', revealNow);
      observer?.unobserve(el);
      callbacks.delete(el);
      onRevealRef.current?.();
    };

    // Keyboard users: reveal immediately if focus lands inside a hidden block.
    el.addEventListener('focusin', revealNow);
    callbacks.set(el, revealNow);
    getObserver().observe(el);
    return () => {
      el.removeEventListener('focusin', revealNow);
      observer?.unobserve(el);
      callbacks.delete(el);
    };
  }, []);

  return { ref, revealedRef };
}
