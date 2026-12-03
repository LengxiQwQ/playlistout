import {
  ProviderError,
  type PlaylistRetrievalInfo,
  type PlaylistRetrievalReason,
  type Track,
} from '../models/playlist';

export interface PartialRetrievalOptions {
  tracks: Track[];
  expectedCount?: number;
  skippedCount?: number;
  paginationIncomplete?: boolean;
  emptyPlaylistMessage?: string;
}

export interface PartialRetrievalResult {
  trackCount: number;
  retrieval: PlaylistRetrievalInfo;
}

/**
 * Normalizes a list of raw upstream items safely, skipping null or malformed entries
 * instead of aborting the whole playlist on a single corrupted track.
 */
export function collectTracksSafely<T>(
  rawItems: readonly T[],
  normalizeItem: (item: T, index: number) => Track | null | undefined,
): { tracks: Track[]; skippedCount: number } {
  const tracks: Track[] = [];
  let skippedCount = 0;

  for (const item of rawItems) {
    try {
      const normalized = normalizeItem(item, tracks.length + 1);
      if (normalized) {
        tracks.push(normalized);
      } else {
        skippedCount++;
      }
    } catch {
      skippedCount++;
    }
  }

  return { tracks, skippedCount };
}

/**
 * Re-indexes retrieved tracks 1..N in place and produces standardized retrieval metadata.
 * Fails closed with INCOMPLETE_PLAYLIST only when a non-empty playlist yields zero valid tracks.
 */
export function resolvePartialRetrieval(options: PartialRetrievalOptions): PartialRetrievalResult {
  const {
    tracks,
    expectedCount,
    skippedCount = 0,
    paginationIncomplete = false,
    emptyPlaylistMessage = '未取得任何有效曲目，请稍后重试。',
  } = options;

  const hasExpected =
    typeof expectedCount === 'number' && Number.isFinite(expectedCount) && expectedCount > 0;

  if (tracks.length === 0 && hasExpected) {
    throw new ProviderError('INCOMPLETE_PLAYLIST', emptyPlaylistMessage, 502, {
      expectedCount,
      actualCount: 0,
    });
  }

  for (let i = 0; i < tracks.length; i++) {
    tracks[i].index = i + 1;
  }

  const nominalTotal = hasExpected ? Math.max(expectedCount, tracks.length) : tracks.length;

  let reason: PlaylistRetrievalReason | undefined;
  if (paginationIncomplete) {
    reason = 'pagination_incomplete';
  } else if (skippedCount > 0) {
    reason = 'tracks_omitted';
  } else if (hasExpected && tracks.length < expectedCount) {
    reason = 'count_drift';
  }

  if (!reason) {
    return {
      trackCount: nominalTotal,
      retrieval: { mode: 'full' },
    };
  }

  return {
    trackCount: nominalTotal,
    retrieval: {
      mode: 'partial',
      reason,
      expectedCount: nominalTotal,
      retrievedCount: tracks.length,
      ...(skippedCount > 0 ? { skippedCount } : {}),
    },
  };
}
