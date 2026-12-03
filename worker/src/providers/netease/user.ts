import type { UserPlaylistsData, UserPlaylistSummary } from '../../models/playlist';
import { ProviderError } from '../../models/playlist';
import { ALLOWED_NETEASE_HOSTS } from './client';
import {
  encryptWeapiPayload,
  getNeteaseAnonymousSession,
  invalidateNeteaseAnonymousSession,
} from './weapi';

const UPSTREAM_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

const FETCH_TIMEOUT_MS = 15000;
const PAGE_SIZE = 100;
const MAX_PAGES = 10;
const PRIVATE_USER_REGEX = /隐私|私密|仅自己可见/i;
const ANTI_BOT_CODES = new Set([-460, -462, 401, 403, 429]);

interface RawNeteasePlaylistItem {
  id: number | string;
  name?: string;
  coverImgUrl?: string;
  trackCount?: number;
  playCount?: number;
  privacy?: number;
  userId?: number | string;
  creator?: {
    userId?: number | string;
    nickname?: string;
  };
}

interface RawNeteaseUserPlaylistResponse {
  code?: number;
  more?: boolean;
  msg?: string;
  message?: string;
  playlist?: RawNeteasePlaylistItem[];
}

interface RawNeteaseUserDetailResponse {
  code?: number;
  profile?: {
    userId?: number | string;
    nickname?: string;
    avatarUrl?: string;
    playlistCount?: number;
  };
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number = FETCH_TIMEOUT_MS): Promise<Response> {
  try {
    const parsed = new URL(url);
    if (!ALLOWED_NETEASE_HOSTS.has(parsed.hostname)) {
      throw new ProviderError('FORBIDDEN', `Outbound request to unauthorized host ${parsed.hostname} is prohibited.`, 403);
    }
  } catch (err) {
    if (err instanceof ProviderError) throw err;
    throw new ProviderError('INVALID_INPUT', 'Malformed upstream request URL.', 400);
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      ...init,
      signal: controller.signal,
    });
    return response;
  } catch (err: unknown) {
    if (err instanceof ProviderError) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ProviderError('UPSTREAM_TIMEOUT', `Request to NetEase Music timed out after ${timeoutMs}ms.`, 504);
    }
    throw new ProviderError('UPSTREAM_ERROR', `Failed to connect to NetEase Music: ${err instanceof Error ? err.message : String(err)}`, 502);
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Fetches user playlists from NetEase Cloud Music (both created and subscribed).
 */
export async function fetchNeteaseUserPlaylists(uid: string): Promise<UserPlaylistsData> {
  const cleanUid = uid.trim();
  if (!cleanUid || !/^\d{4,18}$/.test(cleanUid)) {
    throw new ProviderError('INVALID_INPUT', `Invalid NetEase user ID: "${uid}". Expected 4-18 digits.`, 400);
  }

  let nickname = `用户_${cleanUid}`;
  const allPlaylists: UserPlaylistSummary[] = [];

  // 1. Fetch user detail first to get accurate nickname
  try {
    const detailRes = await fetchWithTimeout(
      `https://music.163.com/api/v1/user/detail/${encodeURIComponent(cleanUid)}`,
      {
        method: 'GET',
        headers: {
          'User-Agent': UPSTREAM_USER_AGENT,
          Referer: 'https://music.163.com/',
          Origin: 'https://music.163.com',
          Cookie: 'os=pc',
        },
      },
    );
    if (detailRes.ok) {
      const detailData: RawNeteaseUserDetailResponse = await detailRes.json();
      if (detailData.profile?.nickname) {
        nickname = detailData.profile.nickname;
      }
    }
  } catch {
    // Non-fatal, nickname will fall back or be obtained from playlist creator
  }

  const isRiskError = (err: unknown): boolean =>
    err instanceof ProviderError &&
    typeof err.details === 'object' &&
    err.details !== null &&
    (err.details as Record<string, unknown>).reason === 'upstream_risk_control';

  const fetchUserPlaylistPage = async (offsetValue: number): Promise<RawNeteaseUserPlaylistResponse> => {
    const attempts: Array<{ url: string; mode: 'plain' | 'weapi' }> = [
      {
        url: `https://music.163.com/api/user/playlist/?uid=${encodeURIComponent(cleanUid)}&limit=${PAGE_SIZE}&offset=${offsetValue}`,
        mode: 'plain',
      },
      {
        url: `https://interface.music.163.com/api/user/playlist/?uid=${encodeURIComponent(cleanUid)}&limit=${PAGE_SIZE}&offset=${offsetValue}`,
        mode: 'plain',
      },
      { url: 'https://music.163.com/weapi/user/playlist', mode: 'weapi' },
      { url: 'https://interface.music.163.com/weapi/user/playlist', mode: 'weapi' },
    ];

    let lastErr: unknown;
    let refreshedSession = false;

    const tryAttempt = async (
      attempt: { url: string; mode: 'plain' | 'weapi' },
      forceRefresh: boolean,
    ): Promise<RawNeteaseUserPlaylistResponse | null> => {
      let response: Response;
      if (attempt.mode === 'weapi') {
        const session = await getNeteaseAnonymousSession({
          userAgent: UPSTREAM_USER_AGENT,
          forceRefresh,
        });
        const targetUrl = session?.csrfToken
          ? `${attempt.url}?csrf_token=${encodeURIComponent(session.csrfToken)}`
          : attempt.url;
        const body = await encryptWeapiPayload({
          uid: cleanUid,
          limit: PAGE_SIZE,
          offset: offsetValue,
          csrf_token: session?.csrfToken || '',
        });
        response = await fetchWithTimeout(targetUrl, {
          method: 'POST',
          headers: {
            'User-Agent': UPSTREAM_USER_AGENT,
            Referer: 'https://music.163.com/',
            Origin: 'https://music.163.com',
            'Content-Type': 'application/x-www-form-urlencoded',
            Cookie: session?.cookieHeader || 'os=pc',
          },
          body,
        });
      } else {
        response = await fetchWithTimeout(attempt.url, {
          method: 'GET',
          headers: {
            'User-Agent': UPSTREAM_USER_AGENT,
            Referer: 'https://music.163.com/',
            Origin: 'https://music.163.com',
            Cookie: 'os=pc',
          },
        });
      }

      if (!response.ok) {
        if (response.status === 404) {
          throw new ProviderError('USER_NOT_FOUND', `NetEase user "${cleanUid}" was not found.`, 404);
        }
        const riskErr =
          response.status === 429
            ? new ProviderError('RATE_LIMITED', 'NetEase upstream rate limited (HTTP 429)', 429, {
                reason: 'upstream_risk_control',
                upstreamCode: 429,
                retryAfterSeconds: 30,
              })
            : response.status === 401 || response.status === 403
              ? new ProviderError(
                  'UPSTREAM_ERROR',
                  `NetEase user playlist risk control (HTTP ${response.status})`,
                  502,
                  { reason: 'upstream_risk_control', upstreamCode: response.status },
                )
              : new ProviderError(
                  'UPSTREAM_ERROR',
                  `NetEase user playlist API returned HTTP ${response.status}`,
                  502,
                );
        if (attempt.mode === 'weapi' && isRiskError(riskErr)) {
          invalidateNeteaseAnonymousSession();
        }
        if (!isRiskError(lastErr) || isRiskError(riskErr)) {
          lastErr = riskErr;
        }
        return null;
      }

      let data: RawNeteaseUserPlaylistResponse;
      try {
        data = await response.json();
      } catch {
        const parseErr = new ProviderError('PARSE_ERROR', 'Failed to parse NetEase user playlist response.', 502);
        if (!isRiskError(lastErr)) lastErr = parseErr;
        return null;
      }

      const msg = String(data?.msg || data?.message || '').trim();
      if (PRIVATE_USER_REGEX.test(msg)) {
        throw new ProviderError(
          'FORBIDDEN',
          '该用户的歌单已被设为隐私，无法读取。',
          403,
          { reason: 'private_playlist', upstreamCode: data.code },
        );
      }
      if (data.code === 404) {
        throw new ProviderError('USER_NOT_FOUND', `NetEase user "${cleanUid}" was not found.`, 404);
      }
      if (typeof data.code === 'number' && data.code !== 200) {
        const isRisk = ANTI_BOT_CODES.has(data.code);
        const codeErr = new ProviderError(
          'UPSTREAM_ERROR',
          `NetEase user playlist API returned code ${data.code}`,
          502,
          isRisk ? { reason: 'upstream_risk_control', upstreamCode: data.code } : undefined,
        );
        if (attempt.mode === 'weapi' && isRisk) {
          invalidateNeteaseAnonymousSession();
        }
        if (!isRiskError(lastErr) || isRisk) {
          lastErr = codeErr;
        }
        return null;
      }

      return data;
    };

    for (const attempt of attempts) {
      try {
        let data = await tryAttempt(attempt, false);
        if (!data && attempt.mode === 'weapi' && !refreshedSession && isRiskError(lastErr)) {
          refreshedSession = true;
          data = await tryAttempt(attempt, true);
        }
        if (data) return data;
      } catch (err) {
        if (err instanceof ProviderError && (err.code === 'FORBIDDEN' || err.code === 'USER_NOT_FOUND')) {
          throw err;
        }
        if (!isRiskError(lastErr) || isRiskError(err)) {
          lastErr = err;
        }
      }
    }

    throw lastErr instanceof Error
      ? lastErr
      : new ProviderError('UPSTREAM_ERROR', 'NetEase user playlist API failed.', 502);
  };

  // 2. Fetch playlists with pagination
  let offset = 0;
  let hasMore = true;
  let pageCount = 0;

  while (hasMore && pageCount < MAX_PAGES) {
    pageCount++;
    let data: RawNeteaseUserPlaylistResponse;
    try {
      data = await fetchUserPlaylistPage(offset);
    } catch (err) {
      if (pageCount > 1 && allPlaylists.length > 0) {
        break;
      }
      throw err;
    }

    const items = data.playlist || [];

    if (items.length === 0) {
      break;
    }

    for (const item of items) {
      const idStr = String(item.id);
      allPlaylists.push({
        id: idStr,
        name: (item.name || '未命名歌单').trim(),
        coverUrl: item.coverImgUrl ? item.coverImgUrl.replace(/^http:\/\//i, 'https://') : undefined,
        trackCount: typeof item.trackCount === 'number' ? item.trackCount : 0,
        listenNum: typeof item.playCount === 'number' ? item.playCount : 0,
        sourceUrl: `https://music.163.com/#/playlist?id=${idStr}`,
      });

      // Update nickname if found from creator
      if (String(item.userId) === cleanUid && item.creator?.nickname) {
        nickname = item.creator.nickname;
      }
    }

    hasMore = Boolean(data.more) && items.length === PAGE_SIZE;
    offset += items.length;
  }

  return {
    platform: 'netease',
    userId: cleanUid,
    nickname,
    total: allPlaylists.length,
    playlists: allPlaylists,
  };
}
