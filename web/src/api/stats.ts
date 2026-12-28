import type { ApiResponse } from './types';
import { API_BASE_URL, REMOTE_API_BASE_URL } from './base';
import { DEFAULT_API_TIMEOUT_MS, fetchWithTimeout } from './fetchWithTimeout';
import { devOnlyHint, NETWORK_FAILURE_MESSAGE, serviceUnavailableMessage } from './devHint';

export interface PlatformBreakdown {
  totalSuccess: number;
  todaySuccess?: number;
}

export interface DailyTrendEntry {
  date: string;
  parses: number;
  tracks: number;
  exports: number;
}

export interface StatsResponse {
  launchedAt: string;
  cumulativeDailyVisitors?: number;
  totalVisitors: number;
  visitorsToday: number;
  totalPageViews: number;
  pageViewsToday: number;
  totalPlaylistsParsed: number;
  playlistsParsedToday: number;
  totalTracksProcessed: number;
  tracksProcessedToday: number;
  totalExports: number;
  exportsToday: number;
  exportFormatsBreakdown: Record<string, number>;
  byPlatform: Record<string, PlatformBreakdown>;
  recentDays: DailyTrendEntry[];
  generatedAt: string;
}

export type StatsIncrementDetail =
  | { kind: 'visit' }
  | { kind: 'parse'; trackCount?: number }
  | { kind: 'export'; format: string };

/**
 * Pure helper shared by StatsJournal and TimelineLayout to keep displayed counters in sync.
 */
export function applyStatsIncrement(
  prev: StatsResponse | null,
  detail: StatsIncrementDetail,
): StatsResponse | null {
  if (!prev) return prev;
  const next = { ...prev };
  if (detail.kind === 'visit') {
    next.visitorsToday = prev.visitorsToday + 1;
    next.cumulativeDailyVisitors = (prev.cumulativeDailyVisitors ?? 0) + 1;
    next.totalVisitors = prev.totalVisitors + 1;
    next.pageViewsToday = prev.pageViewsToday + 1;
    next.totalPageViews = prev.totalPageViews + 1;
  } else if (detail.kind === 'parse') {
    next.playlistsParsedToday = prev.playlistsParsedToday + 1;
    next.totalPlaylistsParsed = prev.totalPlaylistsParsed + 1;
    const addedTracks = detail.trackCount ?? 0;
    next.tracksProcessedToday = prev.tracksProcessedToday + addedTracks;
    next.totalTracksProcessed = prev.totalTracksProcessed + addedTracks;
  } else if (detail.kind === 'export') {
    next.exportsToday = prev.exportsToday + 1;
    next.totalExports = prev.totalExports + 1;
  }
  return next;
}

/**
 * Tells stats listeners to bump their displayed counters locally after a recorded event,
 * without sending another GET /api/stats request. The event itself has already been
 * persisted server-side.
 */
export function notifyStatsIncrement(detail: StatsIncrementDetail): void {
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent('playlistout:stats-increment', { detail }));
    } catch {
      // ignore if window is torn down
    }
  }
}

const STATS_CACHE_TTL_MS = 30_000;
let inFlightStatsPromise: Promise<ApiResponse<StatsResponse>> | null = null;
let cachedStatsEntry: { response: ApiResponse<StatsResponse>; fetchedAt: number } | null = null;

export function _resetStatsCacheForTesting(): void {
  inFlightStatsPromise = null;
  cachedStatsEntry = null;
}

async function performFetchStats(force: boolean): Promise<ApiResponse<StatsResponse>> {
  const url = force
    ? `${API_BASE_URL}/api/stats?_t=${Date.now()}`
    : `${API_BASE_URL}/api/stats`;
  try {
    const res = await fetchWithTimeout(
      url,
      {
        headers: { Accept: 'application/json' },
        ...(force ? { cache: 'no-store' } : {}),
      },
      DEFAULT_API_TIMEOUT_MS,
    );
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      return await res.json();
    }
    if (import.meta.env.DEV && !import.meta.env.VITE_API_BASE_URL) {
      const fallbackUrl = force
        ? `${REMOTE_API_BASE_URL}/api/stats?_t=${Date.now()}`
        : `${REMOTE_API_BASE_URL}/api/stats`;
      const fallbackRes = await fetchWithTimeout(
        fallbackUrl,
        {
          headers: { Accept: 'application/json' },
          ...(force ? { cache: 'no-store' } : {}),
        },
        DEFAULT_API_TIMEOUT_MS,
      );
      if (fallbackRes.headers.get('content-type')?.includes('application/json')) {
        return await fallbackRes.json();
      }
    }
    return {
      success: false,
      error: {
        code: 'NETWORK_ERROR',
        message: devOnlyHint(
          serviceUnavailableMessage(res.status),
          `获取统计数据失败 (${res.status} ${res.statusText})`,
        ),
      },
    };
  } catch (err: unknown) {
    if (import.meta.env.DEV && !import.meta.env.VITE_API_BASE_URL) {
      try {
        const fallbackUrl = force
          ? `${REMOTE_API_BASE_URL}/api/stats?_t=${Date.now()}`
          : `${REMOTE_API_BASE_URL}/api/stats`;
        const fallbackRes = await fetchWithTimeout(
          fallbackUrl,
          {
            headers: { Accept: 'application/json' },
            ...(force ? { cache: 'no-store' } : {}),
          },
          DEFAULT_API_TIMEOUT_MS,
        );
        if (fallbackRes.headers.get('content-type')?.includes('application/json')) {
          return await fallbackRes.json();
        }
      } catch {
        // Fallback failed
      }
    }
    return {
      success: false,
      error: {
        code: 'NETWORK_ERROR',
        message: devOnlyHint(
          NETWORK_FAILURE_MESSAGE,
          err instanceof Error ? err.message : '获取统计数据失败',
        ),
      },
    };
  }
}

export async function fetchStats(options: { force?: boolean } = {}): Promise<ApiResponse<StatsResponse>> {
  const force = Boolean(options.force);

  if (!force) {
    if (cachedStatsEntry && Date.now() - cachedStatsEntry.fetchedAt < STATS_CACHE_TTL_MS) {
      return cachedStatsEntry.response;
    }
    if (inFlightStatsPromise) {
      return inFlightStatsPromise;
    }
  }

  const req = performFetchStats(force).then((result) => {
    if (result.success) {
      cachedStatsEntry = { response: result, fetchedAt: Date.now() };
    }
    return result;
  });

  if (!force) {
    inFlightStatsPromise = req;
  }

  try {
    return await req;
  } finally {
    if (inFlightStatsPromise === req) {
      inFlightStatsPromise = null;
    }
  }
}
