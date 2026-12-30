import type { Playlist } from '../../models/playlist';
import { ProviderError } from '../../models/playlist';
import {
  discardResponseBody,
  fetchControlledUpstream,
  readBoundedResponseJson,
} from '../outbound-http';
import { collectTracksSafely, resolvePartialRetrieval } from '../partial';
import type { RawMiguPlaylistResponse, RawMiguSongItem, RawMiguSongListResponse } from './types';
import { normalizeMiguPlaylist, normalizeMiguTrack } from './normalize';

const UPSTREAM_USER_AGENT =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1';
const FETCH_TIMEOUT_MS = 15000;
const PAGE_SIZE = 50;
const MAX_PAGES = 50;
const CONCURRENT_BATCH_SIZE = 5;
const PAGE1_RETRIES = 2;
const PAGINATION_RETRIES = 1;

function isRetryableMiguError(err: unknown): boolean {
  if (!(err instanceof ProviderError)) return true;
  if (err.code === 'UPSTREAM_TIMEOUT') return true;
  if (err.code === 'UPSTREAM_ERROR') {
    const details = err.details as Record<string, unknown> | undefined;
    return !(details && 'apiCode' in details);
  }
  return false;
}

async function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return;
  await new Promise<void>((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function withMiguRetry<T>(
  fn: () => Promise<T>,
  maxRetries: number,
  signal?: AbortSignal,
): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err) {
      if (signal?.aborted || attempt >= maxRetries || !isRetryableMiguError(err)) {
        throw err;
      }
      const delayMs = 120 * Math.pow(2, attempt) + Math.floor(Math.random() * 80);
      attempt++;
      await sleepWithAbort(delayMs, signal);
      if (signal?.aborted) {
        throw err;
      }
    }
  }
}

export const ALLOWED_MIGU_HOSTS: ReadonlySet<string> = new Set([
  'c.migu.cn',
  'h5.nf.migu.cn',
  'c.musicapp.migu.cn',
  'music.migu.cn',
  'm.music.migu.cn',
  'd.musicapp.migu.cn',
]);

function buildMiguPageFingerprint(songs: readonly RawMiguSongItem[]): string {
  return songs
    .map((s) => `${s.songId || s.contentId || ''}:${s.songName || ''}`)
    .join(';');
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number = FETCH_TIMEOUT_MS,
): Promise<Response> {
  return fetchControlledUpstream(url, init, {
    allowedHosts: ALLOWED_MIGU_HOSTS,
    timeoutMs,
    label: 'Migu Music',
  });
}

/**
 * Fetches playlist metadata from Migu Music API.
 */
async function fetchPlaylistMeta(playlistId: string): Promise<RawMiguPlaylistResponse['data']> {
  const metaUrl = `https://c.musicapp.migu.cn/MIGUM3.0/resource/playlist/v2.0?playlistId=${encodeURIComponent(playlistId)}`;
  const resp = await fetchWithTimeout(metaUrl, {
    method: 'GET',
    headers: {
      'User-Agent': UPSTREAM_USER_AGENT,
      'Referer': 'https://h5.nf.migu.cn/',
    },
  });

  if (!resp.ok) {
    await discardResponseBody(resp);
    if (resp.status === 404) {
      throw new ProviderError('PLAYLIST_NOT_FOUND', `Migu playlist ${playlistId} not found.`, 404);
    }
    throw new ProviderError(
      'UPSTREAM_ERROR',
      `Migu Music returned HTTP ${resp.status} while fetching playlist metadata.`,
      502,
    );
  }

  let body: RawMiguPlaylistResponse;
  try {
    body = await readBoundedResponseJson<RawMiguPlaylistResponse>(resp, 'Migu playlist metadata');
  } catch (err) {
    if (err instanceof ProviderError && err.code === 'UPSTREAM_ERROR') throw err;
    throw new ProviderError(
      'UPSTREAM_ERROR',
      'Failed to parse Migu playlist metadata JSON response.',
      502,
    );
  }

  if (body.code !== '000000') {
    throw new ProviderError(
      'PLAYLIST_NOT_FOUND',
      `Migu Music returned error code ${body.code}: ${body.info || 'Playlist not found or unavailable'}.`,
      404,
    );
  }

  return body.data;
}

/**
 * Fetches a single page of songs from Migu Music API.
 */
async function fetchSongPage(
  playlistId: string,
  pageNo: number,
): Promise<RawMiguSongListResponse['data']> {
  const songUrl = `https://c.musicapp.migu.cn/MIGUM3.0/resource/playlist/song/v2.0?playlistId=${encodeURIComponent(playlistId)}&pageNo=${pageNo}&pageSize=${PAGE_SIZE}`;
  const resp = await fetchWithTimeout(songUrl, {
    method: 'GET',
    headers: {
      'User-Agent': UPSTREAM_USER_AGENT,
      'Referer': 'https://h5.nf.migu.cn/',
    },
  });

  if (!resp.ok) {
    await discardResponseBody(resp);
    throw new ProviderError(
      'UPSTREAM_ERROR',
      `Migu Music returned HTTP ${resp.status} while fetching songs page ${pageNo}.`,
      502,
    );
  }

  let body: RawMiguSongListResponse;
  try {
    body = await readBoundedResponseJson<RawMiguSongListResponse>(resp, `Migu song list page ${pageNo}`);
  } catch (err) {
    if (err instanceof ProviderError && err.code === 'UPSTREAM_ERROR') throw err;
    throw new ProviderError(
      'UPSTREAM_ERROR',
      `Failed to parse Migu song list page ${pageNo} response.`,
      502,
    );
  }

  if (body.code !== '000000') {
    throw new ProviderError(
      'UPSTREAM_ERROR',
      `Migu Music returned error code ${body.code} while fetching songs page ${pageNo}: ${body.info || 'Unknown error'}.`,
      502,
      { apiCode: body.code },
    );
  }

  return body.data;
}

/**
 * Fetches a complete Migu Music playlist by ID.
 * Automatically paginates through all songs up to MAX_PAGES with duplicate-page replay detection.
 */
export async function fetchMiguPlaylist(playlistId: string): Promise<Playlist> {
  const cleanId = String(playlistId).trim();
  if (!cleanId) {
    throw new ProviderError('INVALID_INPUT', 'Playlist ID cannot be empty.', 400);
  }

  // 1. Fetch metadata and first page of songs in parallel (each with bounded transient retry;
  //    abort sibling retries immediately if either branch fails fast, e.g. 404).
  const initialAbort = new AbortController();
  let meta: RawMiguPlaylistResponse['data'];
  let page1Data: RawMiguSongListResponse['data'];
  try {
    [meta, page1Data] = await Promise.all([
      withMiguRetry(() => fetchPlaylistMeta(cleanId), PAGE1_RETRIES, initialAbort.signal),
      withMiguRetry(() => fetchSongPage(cleanId, 1), PAGE1_RETRIES, initialAbort.signal),
    ]);
  } finally {
    initialAbort.abort();
  }

  const rawSongList = [...(page1Data?.songList || [])];
  const seenPageFingerprints = new Set<string>();
  if (rawSongList.length > 0) {
    seenPageFingerprints.add(buildMiguPageFingerprint(rawSongList));
  }
  const totalCount = page1Data?.totalCount ?? meta?.musicNum ?? rawSongList.length;
  let paginationIncomplete = false;

  // 2. Paginate if playlist has more than PAGE_SIZE songs
  if (totalCount > PAGE_SIZE && rawSongList.length >= PAGE_SIZE) {
    const totalPagesNeeded = Math.min(MAX_PAGES, Math.ceil(totalCount / PAGE_SIZE));
    const remainingPages = Array.from({ length: totalPagesNeeded - 1 }, (_, i) => i + 2);

    for (let i = 0; i < remainingPages.length; i += CONCURRENT_BATCH_SIZE) {
      const batch = remainingPages.slice(i, i + CONCURRENT_BATCH_SIZE);
      const batchResults = await Promise.all(
        batch.map((pageNo) =>
          withMiguRetry(() => fetchSongPage(cleanId, pageNo), PAGINATION_RETRIES).catch((err) => {
            if (rawSongList.length > 0) {
              paginationIncomplete = true;
              return null;
            }
            throw err;
          }),
        ),
      );

      for (let idx = 0; idx < batchResults.length; idx++) {
        const pageData = batchResults[idx];
        const pageNo = batch[idx];
        if (!pageData) {
          paginationIncomplete = true;
          continue;
        }
        if (pageData.songList && pageData.songList.length > 0) {
          const fp = buildMiguPageFingerprint(pageData.songList);
          if (seenPageFingerprints.has(fp)) {
            throw new ProviderError(
              'INCOMPLETE_PLAYLIST',
              `Pagination made no trustworthy progress: Migu playlist returned duplicate page sequence at page ${pageNo}.`,
              502,
              { page: pageNo, expectedCount: totalCount, actualCount: rawSongList.length },
            );
          }
          seenPageFingerprints.add(fp);
          rawSongList.push(...pageData.songList);
        }
      }
    }

    if (Math.ceil(totalCount / PAGE_SIZE) > MAX_PAGES && rawSongList.length < totalCount) {
      paginationIncomplete = true;
    }
  }

  // 3. Normalize all songs and playlist meta safely
  const { tracks, skippedCount } = collectTracksSafely(rawSongList, normalizeMiguTrack);
  const { trackCount, retrieval } = resolvePartialRetrieval({
    tracks,
    expectedCount: totalCount,
    skippedCount,
    paginationIncomplete,
    emptyPlaylistMessage: `未取得有效的咪咕歌单曲目，请稍后重试。`,
  });
  return normalizeMiguPlaylist(meta, tracks, cleanId, { trackCount, retrieval });
}
