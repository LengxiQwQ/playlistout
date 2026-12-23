import type { Playlist } from '../models/playlist';
import type { SupportedPlatform } from '../providers/platforms';

/**
 * Short-lived Cloudflare Edge Cache (caches.default) for public playlists.
 *
 * SAFETY GUARANTEES (Never Cache Failures or Private Data):
 * 1. Only HTTP-200 complete public playlists (`retrieval.mode === 'full'` and `tracks.length > 0`)
 *    are ever written to cache. Partial/preview/empty/error results are strictly excluded.
 * 2. Requests carrying user credentials (`auth.token` / `auth.userid`) bypass cache completely.
 * 3. Every cache read/write is fail-open: if `caches.default` is unavailable (e.g. unit tests)
 *    or throws, requests proceed directly to upstream without failing.
 */

export const PLAYLIST_CACHE_TTL_SECONDS = 300; // 5 minutes
const PLAYLIST_CACHE_VERSION = '1';
const PLAYLIST_CACHE_ORIGIN = 'https://cache.playlistout.internal';

export interface PlaylistCacheKeyParams {
  platform: SupportedPlatform;
  canonicalId: string | null | undefined;
  hasAuth: boolean;
  appleNames?: 'original' | 'storefront';
  appleStorefront?: string;
  channel?: string | null;
}

/**
 * Validates that a playlist is complete and safe to cache.
 * Explicitly rejects empty lists, partial pagination failures, and preview (e.g. KuGou top-10) results.
 */
export function isCacheablePlaylist(playlist: Playlist | null | undefined): playlist is Playlist {
  if (!playlist || typeof playlist !== 'object') return false;
  if (typeof playlist.id !== 'string' || playlist.id.trim().length === 0) return false;
  if (!Array.isArray(playlist.tracks) || playlist.tracks.length === 0) return false;
  return playlist.retrieval?.mode === 'full';
}

/**
 * Builds a deterministic synthetic HTTPS Request key for Cloudflare Cache API.
 * Returns null when the request must bypass caching (authenticated or unresolved ID).
 */
export function buildPlaylistCacheKey(params: PlaylistCacheKeyParams): Request | null {
  if (params.hasAuth) return null;
  const id = params.canonicalId?.trim();
  if (!id) return null;

  const url = new URL('/v1/playlist', PLAYLIST_CACHE_ORIGIN);
  url.searchParams.set('v', PLAYLIST_CACHE_VERSION);
  url.searchParams.set('platform', params.platform);
  url.searchParams.set('id', id);

  if (params.platform === 'applemusic') {
    url.searchParams.set('appleNames', params.appleNames === 'storefront' ? 'storefront' : 'original');
    if (params.appleStorefront) {
      url.searchParams.set('storefront', params.appleStorefront.toLowerCase());
    }
  } else if (params.platform === 'qishui' && params.channel) {
    url.searchParams.set('channel', params.channel.trim().toLowerCase());
  }

  return new Request(url.toString(), { method: 'GET' });
}

function getDefaultCache(override?: Cache): Cache | null {
  if (override) return override;
  try {
    if (typeof caches !== 'undefined' && caches && 'default' in caches && caches.default) {
      return caches.default;
    }
  } catch {
    // Non-Worker environment
  }
  return null;
}

/**
 * Reads a cached public playlist. Always returns null on miss, corruption, or cache error.
 */
export async function getCachedPlaylist(
  cacheKey: Request | null,
  cacheOverride?: Cache,
): Promise<Playlist | null> {
  if (!cacheKey) return null;
  const cache = getDefaultCache(cacheOverride);
  if (!cache) return null;

  try {
    const cached = await cache.match(cacheKey);
    if (!cached || cached.status !== 200) return null;
    if (cached.headers.get('X-PlaylistOut-Cache-Version') !== PLAYLIST_CACHE_VERSION) {
      return null;
    }
    const parsed = (await cached.json()) as Playlist;
    return isCacheablePlaylist(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Writes a complete public playlist to Cloudflare Edge Cache.
 * No-ops if the playlist fails cacheability checks or if cache storage is unavailable.
 */
export async function putCachedPlaylist(
  cacheKey: Request | null,
  playlist: Playlist,
  cacheOverride?: Cache,
  ttlSeconds: number = PLAYLIST_CACHE_TTL_SECONDS,
): Promise<void> {
  if (!cacheKey || !isCacheablePlaylist(playlist)) return;
  const cache = getDefaultCache(cacheOverride);
  if (!cache) return;

  try {
    const response = new Response(JSON.stringify(playlist), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': `public, max-age=${Math.max(1, Math.floor(ttlSeconds))}`,
        'X-PlaylistOut-Cache-Version': PLAYLIST_CACHE_VERSION,
      },
    });
    await cache.put(cacheKey, response);
  } catch {
    // Best-effort cache write; never fail the user request
  }
}
