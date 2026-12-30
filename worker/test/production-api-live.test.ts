import { describe, expect, it } from 'vitest';
import { PLAYLISTOUT_VERSION } from '../src/version';

const API_BASE = 'https://playlistout-api.lengxiqwq.com';
const TEMPORARY_STATUSES = new Set([429, 500, 502, 503, 504]);
const REQUEST_TIMEOUT_MS = 35_000;
// Public direct_api callers on /api/v1/resolve are rate-limited to 6 req/60s per IP.
// Proactively pace resolve calls across the 62s window so smoke tests never pollute D1
// with self-inflicted 429 alerts or burn transient retry slots on rate-limit waits.
const RESOLVE_WINDOW_LIMIT = 6;
const RESOLVE_WINDOW_MS = 62_000;
const resolveRequestTimestamps: number[] = [];

class NonRetryableHttpError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NonRetryableHttpError';
  }
}

async function paceResolveWindowIfNeeded(path: string): Promise<void> {
  if (!path.startsWith('/api/v1/resolve')) return;
  const now = Date.now();
  while (resolveRequestTimestamps.length > 0 && now - resolveRequestTimestamps[0] >= RESOLVE_WINDOW_MS) {
    resolveRequestTimestamps.shift();
  }
  if (resolveRequestTimestamps.length >= RESOLVE_WINDOW_LIMIT) {
    const waitMs = Math.max(250, resolveRequestTimestamps[0] + RESOLVE_WINDOW_MS - now);
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    const afterWait = Date.now();
    while (
      resolveRequestTimestamps.length > 0 &&
      afterWait - resolveRequestTimestamps[0] >= RESOLVE_WINDOW_MS
    ) {
      resolveRequestTimestamps.shift();
    }
  }
  resolveRequestTimestamps.push(Date.now());
}

const commonHeaders = {
  Accept: 'application/json',
  Origin: 'https://github.com',
  'User-Agent': `PlaylistOut-Live-Acceptance/${PLAYLISTOUT_VERSION}`,
  'X-PlaylistOut-Client-Type': 'api',
  'X-PlaylistOut-Client-Id': 'github_live_acceptance',
  'X-PlaylistOut-Client-Version': PLAYLISTOUT_VERSION,
  'X-PlaylistOut-Host': 'github_actions',
};

async function requestJson(path: string, maxRetries = 3): Promise<{ response: Response; body: any }> {
  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      await paceResolveWindowIfNeeded(path);
      const response = await fetch(API_BASE + path, {
        headers: commonHeaders,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const raw = await response.text();
      let body: any = null;
      try {
        body = raw ? JSON.parse(raw) : null;
      } catch {
        throw new Error(`Production API returned non-JSON body for ${path}: ${raw.slice(0, 240)}`);
      }

      if (response.ok) {
        return { response, body };
      }

      const detail = body?.error?.code || body?.error?.message || raw.slice(0, 240);
      if (!TEMPORARY_STATUSES.has(response.status)) {
        throw new NonRetryableHttpError(
          `Production API ${path} failed with HTTP ${response.status}: ${detail}`,
        );
      }
      if (attempt === maxRetries) {
        throw new Error(`Production API ${path} failed with HTTP ${response.status}: ${detail}`);
      }

      const retryAfterSec = Number(
        response.headers.get('retry-after') || body?.error?.details?.retryAfterSeconds || 0,
      );
      const waitMs =
        response.status === 429 && Number.isFinite(retryAfterSec) && retryAfterSec > 0
          ? Math.min(retryAfterSec + 1, 65) * 1000
          : response.status === 429
            ? 62000
            : 2500 * (attempt + 1);
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    } catch (error) {
      if (error instanceof NonRetryableHttpError) {
        throw error;
      }
      lastError = error instanceof Error ? error : new Error(String(error));
      if (attempt === maxRetries) throw lastError;
      await new Promise((resolve) => setTimeout(resolve, 2500 * (attempt + 1)));
    }
  }

  throw lastError || new Error('Production API request failed unexpectedly.');
}

function resolvePath(input: string): string {
  return '/api/v1/resolve?q=' + encodeURIComponent(input) + '&type=playlist';
}

function assertPlaylistEnvelope(body: any, platform: string) {
  expect(body?.success).toBe(true);
  expect(body?.data?.kind).toBe('playlist');
  expect(body?.data?.platform).toBe(platform);

  const playlist = body?.data?.result;
  expect(playlist).toBeTruthy();
  expect(playlist.platform).toBe(platform);
  expect(typeof playlist.id).toBe('string');
  expect(playlist.id.length).toBeGreaterThan(0);
  expect(typeof playlist.name).toBe('string');
  expect(playlist.name.length).toBeGreaterThan(0);
  expect(Array.isArray(playlist.tracks)).toBe(true);
  expect(playlist.tracks.length).toBeGreaterThan(0);
  expect(Number(playlist.trackCount)).toBeGreaterThanOrEqual(playlist.tracks.length);

  playlist.tracks.slice(0, 10).forEach((track: any, index: number) => {
    expect(track.index).toBe(index + 1);
    expect(typeof track.title).toBe('string');
    expect(track.title.length).toBeGreaterThan(0);
    expect(typeof track.artist).toBe('string');
  });
  expect(
    playlist.tracks.slice(0, 10).some((track: any) => typeof track.artist === 'string' && track.artist.length > 0),
  ).toBe(true);

  return playlist;
}

describe('Production Public API live smoke', { timeout: 180000 }, () => {
  it('serves the current API version with public CORS', async () => {
    const { response, body } = await requestJson('/api/v1/health');
    expect(response.status).toBe(200);
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    expect(body.status).toBe('ok');
    expect(body.service).toBe('playlistout-api');
    expect(body.version).toBe(PLAYLISTOUT_VERSION);
  });

  it('resolves a real QQ Music playlist through production', async () => {
    const { response, body } = await requestJson(
      resolvePath('https://y.qq.com/n/ryqq/playlist/9547521556'),
    );
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    const playlist = assertPlaylistEnvelope(body, 'qqmusic');
    expect(playlist.tracks.length).toBeGreaterThanOrEqual(35);
    if (playlist.retrieval?.mode !== 'partial') {
      expect(playlist.tracks.length).toBe(playlist.trackCount);
    }
  });

  it('resolves a real NetEase playlist through production', async () => {
    const { response, body } = await requestJson(
      resolvePath('https://music.163.com/playlist?id=3778678'),
    );
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    const playlist = assertPlaylistEnvelope(body, 'netease');
    expect(playlist.tracks.length).toBeGreaterThanOrEqual(100);
    if (playlist.retrieval?.mode !== 'partial') {
      expect(playlist.tracks.length).toBe(playlist.trackCount);
    }
  });

  it('resolves a real KuGou preview through production without credentials', async () => {
    const { response, body } = await requestJson(
      resolvePath('https://m.kugou.com/songlist/gcid_3zr52qfrzaz06a/'),
    );
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    const playlist = assertPlaylistEnvelope(body, 'kugou');
    expect(playlist.retrieval?.mode).toBe('preview');
    expect(playlist.retrieval?.reason).toBe('auth_required');
    expect(playlist.tracks.length).toBeLessThanOrEqual(playlist.trackCount);
  });

  it('resolves a real Kuwo playlist through production', async () => {
    const { response, body } = await requestJson(
      resolvePath('https://m.kuwo.cn/newh5app/playlist_detail/2311665489'),
    );
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    const playlist = assertPlaylistEnvelope(body, 'kuwo');
    expect(playlist.tracks.length).toBeGreaterThanOrEqual(200);
  });

  it('resolves a real Qishui playlist through production', async () => {
    const { response, body } = await requestJson(
      resolvePath('https://www.qishui.com/share/playlist?playlist_id=7087507348697186339'),
    );
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    const playlist = assertPlaylistEnvelope(body, 'qishui');
    expect(playlist.tracks.length).toBeGreaterThan(0);
  });

  it('resolves a real Migu playlist through production', async () => {
    const { response, body } = await requestJson(
      resolvePath('https://music.migu.cn/v5/#/playlist/236858196'),
    );
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    const playlist = assertPlaylistEnvelope(body, 'migu');
    expect(playlist.tracks.length).toBeGreaterThan(0);
  });

  it('resolves a real Spotify playlist through production', async () => {
    const { response, body } = await requestJson(
      resolvePath('https://open.spotify.com/playlist/37i9dQZEVXbMDoHDwVN2tF'),
    );
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    const playlist = assertPlaylistEnvelope(body, 'spotify');
    expect(playlist.tracks.length).toBeGreaterThanOrEqual(30);
  });

  it('resolves a real Apple Music playlist through production', async () => {
    const { response, body } = await requestJson(
      resolvePath('https://music.apple.com/us/playlist/pl.f4d106fed2bd41149aaacabb233eb5eb'),
    );
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    const playlist = assertPlaylistEnvelope(body, 'applemusic');
    expect(playlist.tracks.length).toBeGreaterThanOrEqual(20);
  });

  it('resolves a real YouTube Music playlist through production', async () => {
    const { response, body } = await requestJson(
      resolvePath('https://music.youtube.com/playlist?list=PLMC9KNkIncKtPzgY-5rmhvj7fax8fdxoj'),
    );
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    const playlist = assertPlaylistEnvelope(body, 'ytmusic');
    expect(playlist.tracks.length).toBeGreaterThanOrEqual(20);
  });
});

