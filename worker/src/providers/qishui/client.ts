import type { Playlist } from '../../models/playlist';
import { ProviderError } from '../../models/playlist';
import {
  discardResponseBody,
  fetchControlledUpstream,
  readBoundedResponseJson,
} from '../outbound-http';
import { collectTracksSafely, resolvePartialRetrieval } from '../partial';
import {
  type RawQishuiMediaResource,
  type RawQishuiPlaylist,
  type RawAwemeMusic,
  normalizeQishuiPlaylist,
  normalizeQishuiTrack,
  normalizeAwemeMusicTrack,
} from './normalize';

const UPSTREAM_USER_AGENT = 'Luna/19.1.0 Android';
const AWEME_USER_AGENT = 'com.ss.android.ugc.aweme/280001 (Linux; U; Android 13; zh_CN;)';
const FETCH_TIMEOUT_MS = 15000;
const MAX_PAGES = 50;
const PAGE_COUNT = 200;
const AWEME_PAGE_COUNT = 30;
const MAX_AWEME_PAGES = 45;

export const ALLOWED_QISHUI_HOSTS: ReadonlySet<string> = new Set([
  'qishui.douyin.com',
  'music.douyin.com',
  'beta-luna.douyin.com',
  'aweme.snssdk.com',
]);

interface RawQishuiDetailResponse {
  status_info?: {
    log_id?: string;
    now?: number;
  };
  has_more?: boolean;
  next_cursor?: string | number;
  playlist?: RawQishuiPlaylist;
  media_resources?: RawQishuiMediaResource[];
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number = FETCH_TIMEOUT_MS,
): Promise<Response> {
  return fetchControlledUpstream(url, init, {
    allowedHosts: ALLOWED_QISHUI_HOSTS,
    timeoutMs,
    label: 'Qishui Music',
  });
}

/**
 * Fetches a Qishui playlist with pagination.
 * Supports dual-channel parsing for Douyin-synced playlists (type === 4):
 * - 'qishui': Luna API (official clean tracks with genuine titles)
 * - 'douyin': Douyin Aweme user music collect API (full collection including UGC video sounds)
 */
export async function fetchQishuiPlaylist(
  playlistId: string,
  options?: { channel?: 'qishui' | 'douyin' },
): Promise<Playlist> {
  let cursor = '0';
  let page = 0;
  let playlistMeta: RawQishuiPlaylist | undefined;
  const allMediaResources: RawQishuiMediaResource[] = [];

  // 1. Fetch first page to inspect playlist metadata & channel capability
  const firstPayload = {
    playlist_id: playlistId,
    cursor,
    count: PAGE_COUNT,
  };

  const response = await fetchWithTimeout(
    'https://beta-luna.douyin.com/luna/playlist/detail',
    {
      method: 'POST',
      headers: {
        'User-Agent': UPSTREAM_USER_AGENT,
        'Content-Type': 'application/json; charset=utf-8',
      },
      body: JSON.stringify(firstPayload),
    },
    FETCH_TIMEOUT_MS,
  );

  if (!response.ok) {
    await discardResponseBody(response);
    if (response.status === 404) {
      throw new ProviderError(
        'PLAYLIST_NOT_FOUND',
        `Qishui playlist ${playlistId} was not found or is private.`,
        404,
      );
    }
    throw new ProviderError(
      'UPSTREAM_ERROR',
      `Qishui API returned HTTP ${response.status}`,
      502,
    );
  }

  const data = await readBoundedResponseJson<RawQishuiDetailResponse>(response, 'Qishui');

  if (!data.playlist) {
    throw new ProviderError(
      'PLAYLIST_NOT_FOUND',
      `Qishui playlist ${playlistId} could not be retrieved.`,
      404,
    );
  }

  playlistMeta = data.playlist;

  const isDouyinSync = Boolean(playlistMeta.type === 4 && playlistMeta.owner?.id);
  const availableChannels: ('qishui' | 'douyin')[] = isDouyinSync ? ['qishui', 'douyin'] : ['qishui'];
  const targetChannel = (options?.channel === 'douyin' && isDouyinSync) ? 'douyin' : 'qishui';

  // 2. Channel: Douyin full user collection (including UGC original sounds)
  if (targetChannel === 'douyin') {
    const ownerId = String(playlistMeta.owner!.id).trim();
    const allAwemeItems: RawAwemeMusic[] = [];
    const seenCursors = new Set<string>(['0']);
    let awemeCursor = '0';
    let awemePage = 0;
    let paginationIncomplete = false;
    let reachedNaturalEnd = false;
    let awemeReportedTotal = 0;

    while (awemePage < MAX_AWEME_PAGES) {
      awemePage++;
      const awemeUrl = `https://aweme.snssdk.com/aweme/v1/user/music/collect/?user_id=${encodeURIComponent(ownerId)}&cursor=${encodeURIComponent(awemeCursor)}&count=${AWEME_PAGE_COUNT}`;
      let awemeRes: Response;
      try {
        awemeRes = await fetchWithTimeout(
          awemeUrl,
          {
            method: 'GET',
            headers: {
              'User-Agent': AWEME_USER_AGENT,
            },
          },
          FETCH_TIMEOUT_MS,
        );
      } catch (err) {
        if (allAwemeItems.length > 0) {
          paginationIncomplete = true;
          break;
        }
        throw err;
      }

      if (!awemeRes.ok) {
        await discardResponseBody(awemeRes);
        if (allAwemeItems.length > 0) {
          paginationIncomplete = true;
          break;
        }
        throw new ProviderError(
          'UPSTREAM_ERROR',
          `Douyin collection API returned HTTP ${awemeRes.status}`,
          502,
        );
      }

      let awemeData: any;
      try {
        awemeData = await readBoundedResponseJson(awemeRes, 'Douyin');
      } catch (err) {
        if (allAwemeItems.length > 0) {
          paginationIncomplete = true;
          break;
        }
        if (err instanceof ProviderError) throw err;
        throw new ProviderError('PARSE_ERROR', 'Failed to parse Douyin upstream JSON response.', 502);
      }

      if (typeof awemeData?.total === 'number' && awemeData.total > awemeReportedTotal) {
        awemeReportedTotal = awemeData.total;
      }

      const items: RawAwemeMusic[] = Array.isArray(awemeData?.mc_list) ? awemeData.mc_list : [];
      allAwemeItems.push(...items);

      const hasMore = Boolean(awemeData?.has_more);
      const nextCursor =
        awemeData?.cursor !== undefined && awemeData?.cursor !== null ? String(awemeData.cursor) : '';

      if (!hasMore) {
        reachedNaturalEnd = true;
        break;
      }

      if (!nextCursor || seenCursors.has(nextCursor) || items.length === 0) {
        throw new ProviderError(
          'INCOMPLETE_PLAYLIST',
          '抖音收藏分页游标停滞或重放，已中止以防死循环。',
          502,
          { page: awemePage, cursor: nextCursor, actualCount: allAwemeItems.length },
        );
      }

      seenCursors.add(nextCursor);
      awemeCursor = nextCursor;
    }

    if (!reachedNaturalEnd && !paginationIncomplete) {
      paginationIncomplete = true;
    }

    const metaExpected =
      typeof playlistMeta.count_tracks === 'number' && playlistMeta.count_tracks > 0
        ? playlistMeta.count_tracks
        : 0;
    const expectedCount = Math.max(awemeReportedTotal, metaExpected, allAwemeItems.length);

    const { tracks, skippedCount } = collectTracksSafely(allAwemeItems, normalizeAwemeMusicTrack);
    const { trackCount, retrieval } = resolvePartialRetrieval({
      tracks,
      expectedCount,
      skippedCount,
      paginationIncomplete,
      emptyPlaylistMessage: '未取得有效的抖音收藏曲目。',
    });
    const normalized = normalizeQishuiPlaylist(playlistMeta, tracks);
    return {
      ...normalized,
      channel: 'douyin',
      availableChannels,
      trackCount,
      retrieval,
    };
  }

  // 3. Channel: Qishui official licensed tracks (pure clean titles)
  const firstMedias = Array.isArray(data.media_resources) ? data.media_resources : [];
  allMediaResources.push(...firstMedias);

  const seenCursors = new Set<string>(['0']);
  let hasMore = Boolean(data.has_more);
  let nextCursor = data.next_cursor !== undefined && data.next_cursor !== null ? String(data.next_cursor) : '';
  let paginationIncomplete = false;

  if (hasMore && (!nextCursor || seenCursors.has(nextCursor) || firstMedias.length === 0)) {
    throw new ProviderError(
      'INCOMPLETE_PLAYLIST',
      '汽水音乐分页游标停滞或重放，已中止以防死循环。',
      502,
      { page: 1, cursor: nextCursor, actualCount: allMediaResources.length },
    );
  }

  while (hasMore && page < MAX_PAGES) {
    seenCursors.add(nextCursor);
    cursor = nextCursor;
    page++;

    const payload = {
      playlist_id: playlistId,
      cursor,
      count: PAGE_COUNT,
    };

    let nextResponse: Response;
    try {
      nextResponse = await fetchWithTimeout(
        'https://beta-luna.douyin.com/luna/playlist/detail',
        {
          method: 'POST',
          headers: {
            'User-Agent': UPSTREAM_USER_AGENT,
            'Content-Type': 'application/json; charset=utf-8',
          },
          body: JSON.stringify(payload),
        },
        FETCH_TIMEOUT_MS,
      );
    } catch (err) {
      if (allMediaResources.length > 0) {
        paginationIncomplete = true;
        break;
      }
      throw err;
    }

    if (!nextResponse.ok) {
      await discardResponseBody(nextResponse);
      if (allMediaResources.length > 0) {
        paginationIncomplete = true;
        break;
      }
      throw new ProviderError(
        'UPSTREAM_ERROR',
        `Qishui API returned HTTP ${nextResponse.status}`,
        502,
      );
    }

    let nextData: RawQishuiDetailResponse;
    try {
      nextData = await readBoundedResponseJson<RawQishuiDetailResponse>(nextResponse, 'Qishui');
    } catch (err) {
      if (allMediaResources.length > 0) {
        paginationIncomplete = true;
        break;
      }
      if (err instanceof ProviderError) throw err;
      throw new ProviderError('PARSE_ERROR', 'Failed to parse Qishui upstream JSON response.', 502);
    }

    const medias = Array.isArray(nextData.media_resources) ? nextData.media_resources : [];
    allMediaResources.push(...medias);

    hasMore = Boolean(nextData.has_more);
    nextCursor = nextData.next_cursor !== undefined && nextData.next_cursor !== null ? String(nextData.next_cursor) : '';

    if (hasMore && (!nextCursor || seenCursors.has(nextCursor) || medias.length === 0)) {
      throw new ProviderError(
        'INCOMPLETE_PLAYLIST',
        '汽水音乐分页游标停滞或重放，已中止以防死循环。',
        502,
        { page, cursor: nextCursor, actualCount: allMediaResources.length },
      );
    }
  }

  if (hasMore && page >= MAX_PAGES) {
    paginationIncomplete = true;
  }

  const { tracks, skippedCount } = collectTracksSafely(allMediaResources, normalizeQishuiTrack);
  const normalized = normalizeQishuiPlaylist(playlistMeta, tracks);
  const expectedForMode = isDouyinSync
    ? tracks.length === 0 || paginationIncomplete || skippedCount > 0
      ? normalized.trackCount
      : tracks.length
    : normalized.trackCount;
  const { trackCount, retrieval } = resolvePartialRetrieval({
    tracks,
    expectedCount: expectedForMode,
    skippedCount,
    paginationIncomplete,
    emptyPlaylistMessage: '未取得有效的汽水音乐曲目。',
  });
  return {
    ...normalized,
    channel: 'qishui',
    availableChannels,
    trackCount,
    retrieval,
  };
}
