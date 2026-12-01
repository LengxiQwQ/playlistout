import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useToast } from './useToast';

describe('useToast', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('defaults to info variant and auto-hides after the duration', () => {
    const { result } = renderHook(() => useToast(3000));
    expect(result.current.message).toBeNull();

    act(() => result.current.show('hello'));
    expect(result.current.message).toBe('hello');
    expect(result.current.variant).toBe('info');

    act(() => {
      vi.advanceTimersByTime(2999);
    });
    expect(result.current.message).toBe('hello');

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current.message).toBeNull();
  });

  it('does not let the first timer dismiss a second toast shown later', () => {
    const { result } = renderHook(() => useToast(3000));

    act(() => result.current.show('first'));
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    act(() => result.current.show('second', 'error'));
    expect(result.current.message).toBe('second');
    expect(result.current.variant).toBe('error');

    // The first toast's timer would have fired here (t = 3000ms).
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(result.current.message).toBe('second');

    // The second toast's own timer expires at t = 5000ms.
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(result.current.message).toBeNull();
  });

  it('hide() clears the toast immediately and cancels the timer', () => {
    const { result } = renderHook(() => useToast(3000));
    act(() => result.current.show('bye', 'success'));
    act(() => result.current.hide());
    expect(result.current.message).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('clears the pending timer on unmount', () => {
    const { result, unmount } = renderHook(() => useToast(3000));
    act(() => result.current.show('pending'));
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
