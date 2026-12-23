import { describe, it, expect, vi } from 'vitest';
import type { Playlist } from '../models/playlist';
import {
  buildPlaylistCacheKey,
  getCachedPlaylist,
  isCacheablePlaylist,
  putCachedPlaylist,
} from './playlist-cache';

function makePlaylist(overrides: Partial<Playlist> = {}): Playlist {
  return {
    platform: 'spotify',
    id: '37i9dQZF1DX8vGhrN5nt0R',
    name: 'Test Playlist',
    trackCount: 1,
    tracks: [
      {
        index: 1,
        title: 'Track 1',
        artist: 'Artist 1',
        status: 'unknown',
      },
    ],
    retrieval: { mode: 'full' },
    ...overrides,
  };
}

function createMockCache() {
  const store = new Map<string, Response>();
  const cache = {
    match: vi.fn(async (req: RequestInfo | URL) => {
      const key = typeof req === 'string' ? req : req instanceof URL ? req.toString() : req.url;
      const found = store.get(key);
      return found ? found.clone() : undefined;
    }),
    put: vi.fn(async (req: RequestInfo | URL, res: Response) => {
      const key = typeof req === 'string' ? req : req instanceof URL ? req.toString() : req.url;
      store.set(key, res.clone());
    }),
    delete: vi.fn(async () => false),
  } as unknown as Cache;
  return { cache, store };
}

describe('Public Playlist Edge Cache (Fail-Safe Guarantees)', () => {
  it('accepts only full non-empty playlists as cacheable', () => {
    expect(isCacheablePlaylist(makePlaylist())).toBe(true);
    expect(isCacheablePlaylist(makePlaylist({ tracks: [] }))).toBe(false);
    expect(isCacheablePlaylist(makePlaylist({ id: '' }))).toBe(false);
    expect(isCacheablePlaylist(makePlaylist({ retrieval: { mode: 'partial', expectedCount: 100 } }))).toBe(false);
    expect(isCacheablePlaylist(makePlaylist({ retrieval: { mode: 'preview', reason: 'auth_required' } }))).toBe(false);
    expect(isCacheablePlaylist(makePlaylist({ retrieval: undefined }))).toBe(false);
    expect(isCacheablePlaylist(null)).toBe(false);
  });

  it('bypasses cache completely for authenticated requests or missing IDs', () => {
    expect(
      buildPlaylistCacheKey({
        platform: 'kugou',
        canonicalId: 'gcid_123',
        hasAuth: true,
      }),
    ).toBeNull();

    expect(
      buildPlaylistCacheKey({
        platform: 'spotify',
        canonicalId: null,
        hasAuth: false,
      }),
    ).toBeNull();
  });

  it('isolates cache keys by appleNames, Apple storefront, and Qishui channel', () => {
    const kOriginalUs = buildPlaylistCacheKey({
      platform: 'applemusic',
      canonicalId: 'pl.u-123',
      hasAuth: false,
      appleNames: 'original',
      appleStorefront: 'us',
    });
    const kStorefrontUs = buildPlaylistCacheKey({
      platform: 'applemusic',
      canonicalId: 'pl.u-123',
      hasAuth: false,
      appleNames: 'storefront',
      appleStorefront: 'us',
    });
    const kStorefrontJp = buildPlaylistCacheKey({
      platform: 'applemusic',
      canonicalId: 'pl.u-123',
      hasAuth: false,
      appleNames: 'storefront',
      appleStorefront: 'jp',
    });

    expect(kOriginalUs?.url).not.toBe(kStorefrontUs?.url);
    expect(kStorefrontUs?.url).not.toBe(kStorefrontJp?.url);

    const kQishui = buildPlaylistCacheKey({
      platform: 'qishui',
      canonicalId: '7123456789',
      hasAuth: false,
      channel: 'qishui',
    });
    const kDouyin = buildPlaylistCacheKey({
      platform: 'qishui',
      canonicalId: '7123456789',
      hasAuth: false,
      channel: 'douyin',
    });
    expect(kQishui?.url).not.toBe(kDouyin?.url);
  });

  it('stores and retrieves complete playlists with 5-minute TTL', async () => {
    const { cache, store } = createMockCache();
    const key = buildPlaylistCacheKey({
      platform: 'spotify',
      canonicalId: '37i9dQZF1DX8vGhrN5nt0R',
      hasAuth: false,
    });
    const playlist = makePlaylist();

    await putCachedPlaylist(key, playlist, cache);
    expect(store.size).toBe(1);
    const storedRes = store.get(key!.url)!;
    expect(storedRes.headers.get('Cache-Control')).toBe('public, max-age=300');

    const hit = await getCachedPlaylist(key, cache);
    expect(hit).toEqual(playlist);
  });

  it('refuses to cache partial, preview, or empty playlists', async () => {
    const { cache, store } = createMockCache();
    const key = buildPlaylistCacheKey({
      platform: 'spotify',
      canonicalId: '37i9dQZF1DX8vGhrN5nt0R',
      hasAuth: false,
    });

    await putCachedPlaylist(key, makePlaylist({ retrieval: { mode: 'partial', expectedCount: 100 } }), cache);
    await putCachedPlaylist(key, makePlaylist({ retrieval: { mode: 'preview', reason: 'auth_required' } }), cache);
    await putCachedPlaylist(key, makePlaylist({ tracks: [] }), cache);

    expect(store.size).toBe(0);
    expect(await getCachedPlaylist(key, cache)).toBeNull();
  });

  it('fails open gracefully when cache throws or contains malformed/non-200 entries', async () => {
    const key = buildPlaylistCacheKey({
      platform: 'ytmusic',
      canonicalId: 'PL12345',
      hasAuth: false,
    });

    const brokenCache = {
      match: vi.fn(async () => {
        throw new Error('Edge cache unavailable');
      }),
      put: vi.fn(async () => {
        throw new Error('Edge cache write failed');
      }),
    } as unknown as Cache;

    await expect(putCachedPlaylist(key, makePlaylist(), brokenCache)).resolves.toBeUndefined();
    await expect(getCachedPlaylist(key, brokenCache)).resolves.toBeNull();

    const poisonedCache = {
      match: vi.fn(async () => new Response('{"error":"bad"}', { status: 500 })),
    } as unknown as Cache;
    await expect(getCachedPlaylist(key, poisonedCache)).resolves.toBeNull();
  });
});
