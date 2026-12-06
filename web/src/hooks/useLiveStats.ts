import { useCallback, useEffect, useSyncExternalStore } from 'react';
import {
  fetchStats,
  applyStatsIncrement,
  type StatsResponse,
  type StatsIncrementDetail,
} from '../api/client';

interface LiveStatsSnapshot {
  stats: StatsResponse | null;
  settled: boolean;
}

const INITIAL_SNAPSHOT: LiveStatsSnapshot = { stats: null, settled: false };

let snapshot: LiveStatsSnapshot = INITIAL_SNAPSHOT;
const listeners = new Set<() => void>();
let incrementListenerAttached = false;
let initialFetchTriggered = false;
let activeEpoch = 0;

function emit(): void {
  for (const listener of listeners) {
    listener();
  }
}

function handleStatsIncrement(event: Event): void {
  const detail = (event as CustomEvent<StatsIncrementDetail>).detail;
  if (!detail) return;
  const nextStats = applyStatsIncrement(snapshot.stats, detail);
  if (nextStats !== snapshot.stats) {
    snapshot = { stats: nextStats, settled: snapshot.settled };
    emit();
  }
}

function triggerFetch(force = false): void {
  if (typeof window === 'undefined') return;
  const epoch = activeEpoch;
  fetchStats(force ? { force: true } : undefined)
    .then((res) => {
      if (epoch !== activeEpoch || listeners.size === 0) return;
      if (res?.success && res.data) {
        snapshot = { stats: res.data, settled: true };
        window.dispatchEvent(
          new CustomEvent('playlistout:stats-launched-at', {
            detail: { launchedAt: res.data.launchedAt },
          }),
        );
      } else {
        snapshot = { ...snapshot, settled: true };
      }
      emit();
    })
    .catch(() => {
      if (epoch !== activeEpoch || listeners.size === 0) return;
      snapshot = { ...snapshot, settled: true };
      emit();
    });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (typeof window !== 'undefined') {
    if (!incrementListenerAttached) {
      window.addEventListener('playlistout:stats-increment', handleStatsIncrement);
      incrementListenerAttached = true;
    }
    if (!initialFetchTriggered) {
      initialFetchTriggered = true;
      triggerFetch(false);
    }
  }

  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      activeEpoch += 1;
      initialFetchTriggered = false;
      snapshot = INITIAL_SNAPSHOT;
      if (typeof window !== 'undefined' && incrementListenerAttached) {
        window.removeEventListener('playlistout:stats-increment', handleStatsIncrement);
        incrementListenerAttached = false;
      }
    }
  };
}

function getSnapshot(): LiveStatsSnapshot {
  return snapshot;
}

export interface UseLiveStatsOptions {
  enableBackgroundPoll?: boolean;
}

/**
 * Shared live stats store backed by a single `playlistout:stats-increment`
 * listener and deduplicated `/api/stats` fetch across DesktopHeroStage and
 * StatsJournal. Automatically resets when all subscribers unmount.
 */
export function useLiveStats(options?: UseLiveStatsOptions) {
  const enableBackgroundPoll = options?.enableBackgroundPoll ?? false;
  const current = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  const refreshStats = useCallback((force = false) => {
    triggerFetch(force);
  }, []);

  useEffect(() => {
    if (!enableBackgroundPoll || typeof document === 'undefined') return;
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        triggerFetch(true);
      }
    }, 5 * 60 * 1000);
    return () => window.clearInterval(interval);
  }, [enableBackgroundPoll]);

  return {
    stats: current.stats,
    statsSettled: current.settled,
    refreshStats,
  };
}
