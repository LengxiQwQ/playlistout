import type { Playlist, PlaylistRetrievalInfo, Track } from '../../models/playlist';
import { ProviderError } from '../../models/playlist';
import {
  discardResponseBody,
  fetchControlledUpstream,
  readBoundedResponseJson,
} from '../outbound-http';
import { collectTracksSafely, resolvePartialRetrieval } from '../partial';
import {
  type RawNeteasePlaylistDetailResponse,
  type RawNeteasePrivilege,
  type RawNeteaseSong,
  type RawNeteaseSongDetailResponse,
  normalizeNeteasePlaylist,
  normalizeNeteaseTrack,
} from './normalize';

import {
  type NeteaseAnonymousSession,
  encryptWeapiPayload,
  getNeteaseAnonymousSession,
  invalidateNeteaseAnonymousSession,
} from './weapi';

const UPSTREAM_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

const FETCH_TIMEOUT_MS = 15000;
const BATCH_SIZE = 500;
const MAX_SONG_DETAIL_SUBREQUESTS = 24;
const V1_PUBLISH_TIME_BATCH_SIZE = 200;
const V1_PUBLISH_TIME_MAX_BATCHES = 5;
const V1_PUBLISH_TIME_TIMEOUT_MS = 5000;
const PRIVATE_PLAYLIST_REGEX = /隐私|私密|仅自己可见/i;
const ANTI_BOT_CODES = new Set([-460, -462, 401, 403, 429]);

interface SubrequestBudget {
  used: number;
  max: number;
}

function isRiskControlError(err: unknown): boolean {
  return (
    err instanceof ProviderError &&
    typeof err.details === 'object' &&
    err.details !== null &&
    (err.details as Record<string, unknown>).reason === 'upstream_risk_control'
  );
}

function buildCookieHeader(session: NeteaseAnonymousSession | null): string {
  return session?.cookieHeader || 'os=pc';
}

function appendCsrfQuery(baseUrl: string, csrfToken: string | undefined): string {
  if (!csrfToken) return baseUrl;
  const sep = baseUrl.includes('?') ? '&' : '?';
  return `${baseUrl}${sep}csrf_token=${encodeURIComponent(csrfToken)}`;
}

export const ALLOWED_NETEASE_HOSTS: ReadonlySet<string> = new Set([
  'music.163.com',
  '163cn.tv',
  'y.music.163.com',
  'interface.music.163.com',
  'interface3.music.163.com',
]);

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number = FETCH_TIMEOUT_MS): Promise<Response> {
  return fetchControlledUpstream(url, init, {
    allowedHosts: ALLOWED_NETEASE_HOSTS,
    timeoutMs,
    label: 'NetEase Music',
  });
}

async function mapConcurrentSettled<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<Array<PromiseSettledResult<R>>> {
  const results: Array<PromiseSettledResult<R>> = new Array(items.length);
  let index = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const cur = index++;
      try {
        const value = await fn(items[cur]);
        results[cur] = { status: 'fulfilled', value };
      } catch (reason) {
        results[cur] = { status: 'rejected', reason };
      }
    }
  });
  await Promise.all(workers);
  return results;
}

export interface FetchSongDetailsResult {
  songs: RawNeteaseSong[];
  privileges: RawNeteasePrivilege[];
  hadChunkFailure: boolean;
  lastError?: unknown;
}

/**
 * Batches song details from NetEase api/v3/song/detail with bounded concurrency,
 * settled-chunk isolation (preserving successful batches on partial failures),
 * and an explicit subrequest ceiling.
 */
export async function fetchSongDetails(
  songIds: Array<number | string>,
  batchSize: number = BATCH_SIZE,
  budget: SubrequestBudget = { used: 0, max: MAX_SONG_DETAIL_SUBREQUESTS },
): Promise<FetchSongDetailsResult> {
  if (songIds.length === 0) {
    return { songs: [], privileges: [], hadChunkFailure: false };
  }

  const chunks: Array<Array<number | string>> = [];
  for (let i = 0; i < songIds.length; i += batchSize) {
    chunks.push(songIds.slice(i, i + batchSize));
  }

  const settledResults = await mapConcurrentSettled(chunks, 4, async (chunk) => {
    const cParam = JSON.stringify(chunk.map((id) => ({ id: Number(id) })));
    const postBody = new URLSearchParams({ c: cParam }).toString();

    const detailEndpoints: Array<{ url: string; mode: 'plain' | 'weapi' }> = [
      { url: 'https://music.163.com/api/v3/song/detail', mode: 'plain' },
      { url: 'https://interface.music.163.com/api/v3/song/detail', mode: 'plain' },
      { url: 'https://music.163.com/weapi/v3/song/detail', mode: 'weapi' },
      { url: 'https://interface.music.163.com/weapi/v3/song/detail', mode: 'weapi' },
    ];
    let lastChunkErr: unknown;
    let sessionRefreshedForChunk = false;

    for (const endpoint of detailEndpoints) {
      const attemptOnce = async (forceRefresh: boolean): Promise<{ songs: RawNeteaseSong[]; privileges: RawNeteasePrivilege[] } | null> => {
        if (budget.used >= budget.max) {
          lastChunkErr = new ProviderError(
            'UPSTREAM_TIMEOUT',
            'NetEase song detail subrequest budget exceeded.',
            504,
          );
          return null;
        }
        budget.used++;

        const session =
          endpoint.mode === 'weapi'
            ? await getNeteaseAnonymousSession({ userAgent: UPSTREAM_USER_AGENT, forceRefresh })
            : null;
        const targetUrl =
          endpoint.mode === 'weapi'
            ? appendCsrfQuery(endpoint.url, session?.csrfToken)
            : endpoint.url;
        const requestBody =
          endpoint.mode === 'weapi'
            ? await encryptWeapiPayload({
                c: cParam,
                csrf_token: session?.csrfToken || '',
              })
            : postBody;

        const response = await fetchWithTimeout(targetUrl, {
          method: 'POST',
          headers: {
            'User-Agent': UPSTREAM_USER_AGENT,
            Referer: 'https://music.163.com/',
            Origin: 'https://music.163.com',
            Accept: 'application/json, text/plain, */*',
            'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
            'Content-Type': 'application/x-www-form-urlencoded',
            Cookie: buildCookieHeader(session),
          },
          body: requestBody,
        });

        if (!response.ok) {
          await discardResponseBody(response);
          const isRiskStatus = response.status === 401 || response.status === 403 || response.status === 429;
          lastChunkErr = new ProviderError(
            response.status === 429 ? 'RATE_LIMITED' : 'UPSTREAM_ERROR',
            `NetEase song detail API returned HTTP ${response.status}`,
            response.status === 429 ? 429 : 502,
            isRiskStatus ? { reason: 'upstream_risk_control', upstreamCode: response.status } : undefined,
          );
          if (endpoint.mode === 'weapi' && isRiskStatus) {
            invalidateNeteaseAnonymousSession();
          }
          return null;
        }

        let data: RawNeteaseSongDetailResponse & { code?: number; msg?: string; message?: string };
        try {
          data = await readBoundedResponseJson(response, 'NetEase song detail');
        } catch {
          lastChunkErr = new ProviderError(
            'PARSE_ERROR',
            'Failed to parse NetEase song detail response as JSON.',
            502,
          );
          return null;
        }
        if (typeof data.code === 'number' && data.code !== 200) {
          const isRiskCode = ANTI_BOT_CODES.has(data.code);
          lastChunkErr = new ProviderError(
            'UPSTREAM_ERROR',
            `NetEase song detail API returned code ${data.code}`,
            502,
            isRiskCode ? { reason: 'upstream_risk_control', upstreamCode: data.code } : undefined,
          );
          if (endpoint.mode === 'weapi' && isRiskCode) {
            invalidateNeteaseAnonymousSession();
          }
          return null;
        }
        return {
          songs: Array.isArray(data.songs) ? data.songs : [],
          privileges: Array.isArray(data.privileges) ? data.privileges : [],
        };
      };

      try {
        if (budget.used >= budget.max) break;
        let chunkData = await attemptOnce(false);
        if (
          !chunkData &&
          endpoint.mode === 'weapi' &&
          !sessionRefreshedForChunk &&
          isRiskControlError(lastChunkErr) &&
          budget.used < budget.max
        ) {
          sessionRefreshedForChunk = true;
          chunkData = await attemptOnce(true);
        }
        if (chunkData) {
          return chunkData;
        }
      } catch (err) {
        lastChunkErr = err;
      }
    }

    throw lastChunkErr instanceof Error
      ? lastChunkErr
      : new ProviderError('UPSTREAM_ERROR', 'NetEase song detail API failed.', 502);
  });

  const allSongs: RawNeteaseSong[] = [];
  const allPrivileges: RawNeteasePrivilege[] = [];
  let hadChunkFailure = false;
  let lastError: unknown;

  for (const settled of settledResults) {
    if (settled.status === 'fulfilled') {
      allSongs.push(...settled.value.songs);
      allPrivileges.push(...settled.value.privileges);
    } else {
      hadChunkFailure = true;
      lastError = settled.reason;
    }
  }

  return { songs: allSongs, privileges: allPrivileges, hadChunkFailure, lastError };
}

function hasValidPublishTime(song: RawNeteaseSong): boolean {
  return (
    (typeof song.publishTime === 'number' && song.publishTime > 0) ||
    (typeof song.al?.publishTime === 'number' && song.al.publishTime > 0) ||
    (typeof song.album?.publishTime === 'number' && song.album.publishTime > 0)
  );
}

function hasPositiveNumericId(value: number | string | undefined): boolean {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return /^\d+$/.test(trimmed) && Number(trimmed) > 0;
  }
  return false;
}

/**
 * Best-effort, fail-open backfill of missing track publishTime values using
 * NetEase's batch v1 song detail endpoint (which returns album.publishTime).
 * Only queries tracks that lack publishTime yet have a positive album ID.
 */
export async function backfillMissingPublishTimes(songs: Iterable<RawNeteaseSong>): Promise<void> {
  const targets = new Map<string, RawNeteaseSong>();
  for (const song of songs) {
    if (!song || typeof song !== 'object') continue;
    if (!hasPositiveNumericId(song.id)) continue;
    if (hasValidPublishTime(song)) continue;
    if (!hasPositiveNumericId(song.al?.id) && !hasPositiveNumericId(song.album?.id)) continue;
    targets.set(String(song.id).trim(), song);
  }

  if (targets.size === 0) {
    return;
  }

  const targetIds = Array.from(targets.keys());
  const chunks: string[][] = [];
  for (let i = 0; i < targetIds.length && chunks.length < V1_PUBLISH_TIME_MAX_BATCHES; i += V1_PUBLISH_TIME_BATCH_SIZE) {
    chunks.push(targetIds.slice(i, i + V1_PUBLISH_TIME_BATCH_SIZE));
  }

  const postHeaders = {
    'User-Agent': UPSTREAM_USER_AGENT,
    Referer: 'https://music.163.com/',
    Origin: 'https://music.163.com',
    Accept: 'application/json, text/plain, */*',
    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
    'Content-Type': 'application/x-www-form-urlencoded',
    Cookie: 'os=pc',
  };

  await mapConcurrentSettled(chunks, 3, async (chunk) => {
    const idsJson = `[${chunk.join(',')}]`;
    const body = new URLSearchParams({ ids: idsJson }).toString();

    try {
      const response = await fetchWithTimeout(
        'https://music.163.com/api/song/detail',
        { method: 'POST', headers: postHeaders, body },
        V1_PUBLISH_TIME_TIMEOUT_MS,
      );
      if (!response || !response.ok) {
        await discardResponseBody(response);
        return;
      }
      const data = await readBoundedResponseJson<{ code?: number; songs?: RawNeteaseSong[] }>(
        response,
        'NetEase v1 song detail',
      );
      if (!data || (typeof data.code === 'number' && data.code !== 200) || !Array.isArray(data.songs)) {
        return;
      }
      for (const v1Song of data.songs) {
        if (!v1Song || v1Song.id === undefined || v1Song.id === null) continue;
        const target = targets.get(String(v1Song.id).trim());
        if (!target) continue;
        const resolvedPublishTime =
          typeof v1Song.publishTime === 'number' && v1Song.publishTime > 0
            ? v1Song.publishTime
            : typeof v1Song.album?.publishTime === 'number' && v1Song.album.publishTime > 0
              ? v1Song.album.publishTime
              : undefined;
        if (resolvedPublishTime !== undefined) {
          target.album = {
            ...(target.album || {}),
            publishTime: resolvedPublishTime,
          };
        }
      }
    } catch {
      // Fail open: skip silently without affecting primary playlist parsing
    }
  });
}

/**
 * Primary fetcher for NetEase playlists
 */
export async function fetchNeteasePlaylist(playlistId: string): Promise<Playlist> {
  const cleanId = playlistId.trim();
  if (!cleanId) {
    throw new ProviderError('INVALID_INPUT', 'Playlist ID must not be empty.', 400);
  }

  const commonHeaders = {
    'User-Agent': UPSTREAM_USER_AGENT,
    Referer: 'https://music.163.com/',
    Accept: 'application/json, text/plain, */*',
    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
    Cookie: 'os=pc',
  };

  const postHeaders = {
    ...commonHeaders,
    Origin: 'https://music.163.com',
    'Content-Type': 'application/x-www-form-urlencoded',
  };

  const postBody = new URLSearchParams({ id: cleanId, n: '100000', s: '8' }).toString();

  let rawJson: RawNeteasePlaylistDetailResponse | undefined;
  let lastUpstreamError: unknown;

  const pickPreferredError = (prev: unknown, next: unknown): unknown => {
    if (isRiskControlError(prev) && !isRiskControlError(next)) {
      return prev;
    }
    return next;
  };

  const inspectDetailResponse = async (
    response: Response,
    isLegacy = false,
  ): Promise<RawNeteasePlaylistDetailResponse | null> => {
    if (!response.ok) {
      await discardResponseBody(response);
      if (response.status === 404) {
        return { code: 404 };
      }
      if (response.status === 429) {
        lastUpstreamError = pickPreferredError(
          lastUpstreamError,
          new ProviderError(
            'RATE_LIMITED',
            'NetEase upstream rate limited (HTTP 429)',
            429,
            { reason: 'upstream_risk_control', upstreamCode: 429, retryAfterSeconds: 30 },
          ),
        );
      } else if (response.status === 403 || response.status === 401) {
        lastUpstreamError = pickPreferredError(
          lastUpstreamError,
          new ProviderError(
            'UPSTREAM_ERROR',
            `NetEase upstream risk control or rejected request (HTTP ${response.status})`,
            502,
            { reason: 'upstream_risk_control', upstreamCode: response.status },
          ),
        );
      } else {
        lastUpstreamError = pickPreferredError(
          lastUpstreamError,
          new ProviderError(
            'UPSTREAM_ERROR',
            `NetEase upstream service error (HTTP ${response.status})`,
            502,
          ),
        );
      }
      return null;
    }

    let payload: Record<string, any>;
    try {
      payload = await readBoundedResponseJson<Record<string, any>>(response, 'NetEase playlist detail');
    } catch {
      lastUpstreamError = pickPreferredError(
        lastUpstreamError,
        new ProviderError(
          'PARSE_ERROR',
          'Failed to parse NetEase playlist detail response as JSON.',
          502,
        ),
      );
      return null;
    }

    const playlistBody = isLegacy ? payload?.result : payload?.playlist;
    if (payload && payload.code === 200 && playlistBody) {
      return isLegacy
        ? {
            code: payload.code,
            playlist: playlistBody as RawNeteasePlaylistDetailResponse['playlist'],
            privileges: payload.privileges,
          }
        : (payload as RawNeteasePlaylistDetailResponse);
    }

    const payloadMsg = String(payload?.msg || payload?.message || '').trim();
    if (payload && PRIVATE_PLAYLIST_REGEX.test(payloadMsg)) {
      throw new ProviderError(
        'FORBIDDEN',
        '该歌单已被创建者设置为隐私。若是您的歌单，请在网易云 App 中将歌单设为公开后再试。',
        403,
        { reason: 'private_playlist', upstreamCode: payload.code },
      );
    }

    if (payload && payload.code === 404) {
      return { code: 404 };
    }

    if (payload && typeof payload.code === 'number' && payload.code !== 200) {
      const codeNum = payload.code;
      const isRiskControl = ANTI_BOT_CODES.has(codeNum);
      lastUpstreamError = pickPreferredError(
        lastUpstreamError,
        new ProviderError(
          'UPSTREAM_ERROR',
          `NetEase upstream anti-bot or error (code ${codeNum})`,
          502,
          isRiskControl ? { reason: 'upstream_risk_control', upstreamCode: codeNum } : undefined,
        ),
      );
    } else if (payload && !playlistBody) {
      lastUpstreamError = pickPreferredError(
        lastUpstreamError,
        new ProviderError(
          'UPSTREAM_ERROR',
          'NetEase upstream returned empty playlist payload.',
          502,
        ),
      );
    }
    return null;
  };

  let usedFallbackAttempt = false;
  let sessionRefreshed = false;

  const detailAttempts: Array<{
    url: string;
    method: 'POST' | 'GET';
    mode: 'plain' | 'weapi';
    isLegacy?: boolean;
  }> = [
    { url: 'https://music.163.com/api/v6/playlist/detail', method: 'POST', mode: 'plain' },
    { url: 'https://interface.music.163.com/api/v6/playlist/detail', method: 'POST', mode: 'plain' },
    { url: 'https://music.163.com/weapi/v6/playlist/detail', method: 'POST', mode: 'weapi' },
    { url: 'https://interface.music.163.com/weapi/v6/playlist/detail', method: 'POST', mode: 'weapi' },
    { url: 'https://music.163.com/api/v3/playlist/detail', method: 'POST', mode: 'plain' },
    { url: 'https://interface3.music.163.com/api/v6/playlist/detail', method: 'POST', mode: 'plain' },
    { url: `https://music.163.com/api/playlist/detail?id=${encodeURIComponent(cleanId)}`, method: 'GET', mode: 'plain', isLegacy: true },
    { url: `https://music.163.com/api/v6/playlist/detail?id=${encodeURIComponent(cleanId)}`, method: 'GET', mode: 'plain' },
  ];

  const executeDetailAttempt = async (
    attempt: { url: string; method: 'POST' | 'GET'; mode: 'plain' | 'weapi'; isLegacy?: boolean },
    forceRefreshSession: boolean,
  ): Promise<{ parsed: RawNeteasePlaylistDetailResponse | null; hitRiskControl: boolean }> => {
    const prevErr = lastUpstreamError;
    if (attempt.mode === 'weapi') {
      const session = await getNeteaseAnonymousSession({
        userAgent: UPSTREAM_USER_AGENT,
        forceRefresh: forceRefreshSession,
      });
      const encryptedBody = await encryptWeapiPayload({
        id: cleanId,
        n: 100000,
        s: 8,
        csrf_token: session?.csrfToken || '',
      });
      const response = await fetchWithTimeout(appendCsrfQuery(attempt.url, session?.csrfToken), {
        method: 'POST',
        headers: {
          ...postHeaders,
          Cookie: buildCookieHeader(session),
        },
        body: encryptedBody,
      });
      const parsed = await inspectDetailResponse(response, Boolean(attempt.isLegacy));
      const hitRiskControl = !parsed && isRiskControlError(lastUpstreamError) && lastUpstreamError !== prevErr;
      if (hitRiskControl) {
        invalidateNeteaseAnonymousSession();
      }
      return { parsed, hitRiskControl };
    }

    const response = await fetchWithTimeout(
      attempt.url,
      attempt.method === 'POST'
        ? { method: 'POST', headers: postHeaders, body: postBody }
        : { method: 'GET', headers: commonHeaders },
    );
    const parsed = await inspectDetailResponse(response, Boolean(attempt.isLegacy));
    return { parsed, hitRiskControl: false };
  };

  for (let i = 0; i < detailAttempts.length; i++) {
    const attempt = detailAttempts[i];
    try {
      let { parsed, hitRiskControl } = await executeDetailAttempt(attempt, false);
      if (!parsed && attempt.mode === 'weapi' && hitRiskControl && !sessionRefreshed) {
        sessionRefreshed = true;
        ({ parsed } = await executeDetailAttempt(attempt, true));
      }
      if (parsed) {
        rawJson = parsed;
        if (rawJson.playlist || rawJson.code === 404) {
          usedFallbackAttempt = i > 0;
          break;
        }
      }
    } catch (err) {
      if (err instanceof ProviderError && err.code === 'FORBIDDEN') throw err;
      lastUpstreamError = pickPreferredError(lastUpstreamError, err);
    }
  }

  if (rawJson?.code === 404) {
    throw new ProviderError('PLAYLIST_NOT_FOUND', `Playlist with ID "${cleanId}" was not found or is private.`, 404);
  }

  if (!rawJson || !rawJson.playlist) {
    if (lastUpstreamError instanceof ProviderError) {
      throw lastUpstreamError;
    }
    throw new ProviderError('PLAYLIST_NOT_FOUND', `Playlist with ID "${cleanId}" was not found or is private.`, 404);
  }

  const playlistDetail = rawJson.playlist;
  const expectedTotal = Number(playlistDetail.trackCount || 0);
  let trackIdList = (playlistDetail.trackIds || []).map((t) => t.id);

  // Augment trackIdList with any missing IDs found in inline tracks (e.g. Yunpan songs dropped from trackIds)
  if (trackIdList.length > 0 && trackIdList.length < expectedTotal && Array.isArray(playlistDetail.tracks)) {
    const existingIds = new Set(trackIdList.map(String));
    for (const inlineSong of playlistDetail.tracks) {
      if (inlineSong && inlineSong.id && !existingIds.has(String(inlineSong.id))) {
        trackIdList.push(inlineSong.id);
        existingIds.add(String(inlineSong.id));
      }
    }
  }

  // Level 1: Metadata ↔ IDs Completeness Check
  // In NetEase, playlist.trackCount is a denormalized cached field that frequently lags behind deletions
  // or regional purges (e.g., trackCount: 3120 while trackIds has 3113 valid songs).
  // When trackIds is present, it serves as the authoritative source of existing tracks in the playlist.
  // Level 1: Metadata ↔ IDs Completeness Check
  // In NetEase, playlist.trackCount is a denormalized cached field that frequently lags behind deletions
  // or regional purges (e.g., trackCount: 3120 while trackIds has 3113 valid songs).
  // When trackIds is present, it serves as the authoritative source of existing tracks in the playlist.
  let level1PartialExpected = 0;
  if (expectedTotal > 0 && trackIdList.length === 0) {
    const inlineCount = Array.isArray(playlistDetail.tracks) ? playlistDetail.tracks.length : 0;
    if (inlineCount === 0) {
      throw new ProviderError(
        'INCOMPLETE_PLAYLIST',
        `Incomplete playlist: NetEase metadata reported ${expectedTotal} tracks, but only 0 inline tracks were provided.`,
        502,
        { expectedCount: expectedTotal, actualCount: 0 },
      );
    }
    if (inlineCount < expectedTotal) {
      level1PartialExpected = expectedTotal;
    }
  }

  let tracks: Track[] = [];
  let retrievalInfo: PlaylistRetrievalInfo | undefined;

  if (trackIdList.length > 0) {
    // Map by song ID for fast lookup
    const songMap = new Map<string, RawNeteaseSong>();
    const privMap = new Map<string, RawNeteasePrivilege>();

    // 1. First seed with inline tracks & privileges if already provided (e.g. from v6 detail API with n: 100000)
    if (Array.isArray(playlistDetail.tracks)) {
      for (const inlineSong of playlistDetail.tracks) {
        if (inlineSong && inlineSong.id !== undefined && inlineSong.id !== null) {
          songMap.set(String(inlineSong.id), inlineSong);
        }
      }
    }

    if (Array.isArray(rawJson.privileges)) {
      for (const p of rawJson.privileges) {
        if (p && p.id !== undefined && p.id !== null) {
          privMap.set(String(p.id), p);
        }
      }
    }

    // 2. Only batch fetch song details for IDs not present in inline tracks (e.g. when tracks > 1000 or truncated to 10)
    const detailBudget: SubrequestBudget = { used: 0, max: MAX_SONG_DETAIL_SUBREQUESTS };
    let hadSongDetailChunkFailure = false;
    const unpopulatedIds = trackIdList.filter((id) => !songMap.has(String(id)));
    if (unpopulatedIds.length > 0) {
      const detailRes = await fetchSongDetails(unpopulatedIds, BATCH_SIZE, detailBudget);
      for (const s of detailRes.songs) {
        if (s.id !== undefined && s.id !== null) {
          songMap.set(String(s.id), s);
        }
      }
      for (const p of detailRes.privileges) {
        if (p.id !== undefined && p.id !== null) {
          privMap.set(String(p.id), p);
        }
      }
      if (detailRes.hadChunkFailure) {
        hadSongDetailChunkFailure = true;
      }
    }

    // Completeness verification: retry missing IDs in bounded smaller chunks (100 per batch)
    const missingIds = trackIdList.filter((id) => !songMap.has(String(id)));
    if (missingIds.length > 0 && detailBudget.used < detailBudget.max) {
      const retryIds = missingIds.slice(0, 300);
      const retryRes = await fetchSongDetails(retryIds, 100, detailBudget);
      for (const s of retryRes.songs) {
        if (s.id !== undefined && s.id !== null) {
          songMap.set(String(s.id), s);
        }
      }
      for (const p of retryRes.privileges) {
        if (p.id !== undefined && p.id !== null) {
          privMap.set(String(p.id), p);
        }
      }
      if (retryRes.hadChunkFailure) {
        hadSongDetailChunkFailure = true;
      }
    }

    let stillMissingIds = trackIdList.filter((id) => !songMap.has(String(id)));

    // Fallback: Check if missing songs are available in the inline tracks from playlist detail
    // (This handles Cloud Drive / Yunpan songs that are dropped by v3/song/detail but present inline)
    if (stillMissingIds.length > 0 && Array.isArray(playlistDetail.tracks)) {
      for (const inlineSong of playlistDetail.tracks) {
        if (inlineSong && inlineSong.id !== undefined && inlineSong.id !== null) {
          const idStr = String(inlineSong.id);
          if (!songMap.has(idStr)) {
            songMap.set(idStr, inlineSong);

            // Try to find corresponding privilege
            if (Array.isArray(rawJson.privileges)) {
              const inlinePriv = rawJson.privileges.find((p: any) => p && String(p.id) === idStr);
              if (inlinePriv) {
                privMap.set(idStr, inlinePriv);
              }
            }
          }
        }
      }
      stillMissingIds = trackIdList.filter((id) => !songMap.has(String(id)));
    }

    // Fallback 2: NetEase v1 song detail API (GET /api/song/detail?ids=[...]), strictly bounded
    if (stillMissingIds.length > 0 && detailBudget.used < detailBudget.max) {
      try {
        const v1BatchSize = 100;
        const maxV1Batches = Math.min(3, detailBudget.max - detailBudget.used);
        for (let b = 0; b < maxV1Batches && b * v1BatchSize < stillMissingIds.length; b++) {
          detailBudget.used++;
          const chunk = stillMissingIds.slice(b * v1BatchSize, (b + 1) * v1BatchSize);
          const v1Url = `https://music.163.com/api/song/detail?ids=[${chunk.join(',')}]`;
          const v1Res = await fetchWithTimeout(v1Url, { method: 'GET', headers: commonHeaders });
          if (v1Res && v1Res.ok) {
            const v1Json = await readBoundedResponseJson<{ songs?: RawNeteaseSong[] }>(
              v1Res,
              'NetEase v1 fallback',
            );
            if (v1Json && Array.isArray(v1Json.songs)) {
              for (const s of v1Json.songs) {
                if (s && s.id !== undefined && s.id !== null) {
                  songMap.set(String(s.id), s);
                }
              }
            }
          } else {
            await discardResponseBody(v1Res);
          }
        }
        stillMissingIds = trackIdList.filter((id) => !songMap.has(String(id)));
      } catch {
        // v1 fallback failed; proceed to next fallback
      }
    }

    // Fallback 3: Query legacy playlist detail API if inline tracks were missing
    if (stillMissingIds.length > 0 && detailBudget.used < detailBudget.max) {
      try {
        detailBudget.used++;
        const legacyUrl = `https://music.163.com/api/playlist/detail?id=${encodeURIComponent(cleanId)}`;
        const legacyRes = await fetchWithTimeout(legacyUrl, { method: 'GET', headers: commonHeaders });
        if (legacyRes && legacyRes.ok) {
          const legacyJson = await readBoundedResponseJson<Record<string, any>>(
            legacyRes,
            'NetEase legacy playlist detail',
          );
          const legacyTracks: RawNeteaseSong[] = legacyJson.result?.tracks || [];
          for (const lt of legacyTracks) {
            if (lt && lt.id !== undefined && lt.id !== null) {
              const idStr = String(lt.id);
              if (!songMap.has(idStr)) {
                songMap.set(idStr, lt);
              }
            }
          }
          stillMissingIds = trackIdList.filter((id) => !songMap.has(String(id)));
        } else {
          await discardResponseBody(legacyRes);
        }
      } catch {
        // Legacy fallback failed; handled fail-closed / partial below
      }
    }

    // Best-effort backfill of missing releaseDate via v1 batch album.publishTime
    await backfillMissingPublishTimes(songMap.values());

    // Constitution §13: NEVER fabricate placeholder tracks to fake mode: 'full'.
    // Skip genuinely missing tracks into skippedCount (mode: 'partial'), and fail closed
    // with INCOMPLETE_PLAYLIST when 0 real tracks are retrieved for a non-empty trackIdList.
    const orderedIds = trackIdList.filter((id) => songMap.has(String(id)));
    const omittedCount = trackIdList.length - orderedIds.length;

    const { tracks: normalizedTracks, skippedCount: normalizeSkipped } = collectTracksSafely(
      orderedIds,
      (id, idx) => {
        const idStr = String(id);
        const rawSong = songMap.get(idStr)!;
        const priv = privMap.get(idStr);
        return normalizeNeteaseTrack(rawSong, idx, priv);
      },
    );

    const totalSkipped = omittedCount + normalizeSkipped;
    const summary = resolvePartialRetrieval({
      tracks: normalizedTracks,
      expectedCount: trackIdList.length,
      skippedCount: totalSkipped,
      paginationIncomplete: hadSongDetailChunkFailure && orderedIds.length < trackIdList.length,
      emptyPlaylistMessage: `Incomplete playlist: NetEase reported ${trackIdList.length} tracks, but 0 valid tracks could be retrieved.`,
    });
    tracks = normalizedTracks;
    playlistDetail.trackCount = summary.trackCount;
    retrievalInfo = summary.retrieval;
  } else if (Array.isArray(playlistDetail.tracks) && playlistDetail.tracks.length > 0) {
    // Fallback to inline tracks if trackIds array wasn't provided
    await backfillMissingPublishTimes(playlistDetail.tracks);
    const { tracks: normalizedTracks, skippedCount } = collectTracksSafely(
      playlistDetail.tracks,
      (song, idx) => {
        const idStr = song?.id !== undefined && song?.id !== null ? String(song.id) : undefined;
        const priv =
          (idStr && rawJson?.privileges?.find((p) => p && String(p.id) === idStr)) ||
          rawJson?.privileges?.[idx - 1];
        return normalizeNeteaseTrack(song, idx, priv);
      },
    );
    const summary = resolvePartialRetrieval({
      tracks: normalizedTracks,
      expectedCount: level1PartialExpected > 0 ? level1PartialExpected : normalizedTracks.length,
      skippedCount,
      paginationIncomplete: level1PartialExpected > 0,
    });
    tracks = normalizedTracks;
    playlistDetail.trackCount = summary.trackCount;
    retrievalInfo = summary.retrieval;
  }

  const result = normalizeNeteasePlaylist(playlistDetail, tracks, retrievalInfo);
  Object.defineProperty(result, '__providerPath', {
    value: usedFallbackAttempt ? 'fallback' : 'primary',
    enumerable: false,
    writable: true,
  });
  return result;
}
