import { version as applicationVersion } from '../../package.json';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import worker from './index';
import { qqMusicProvider } from './providers/qqmusic';
import { neteaseProvider } from './providers/netease';
import { ProviderError } from './models/playlist';
import { resetRateLimits } from './security/rate-limit';
import { resetStatsMemoryCache } from './routes/stats';
import { installMockCaches, type MockCachesHandle } from './test-utils/caches-mock';

interface HealthResponseBody {
  status: string;
  service: string;
  version: string;
}

interface ErrorResponseBody {
  success: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

function createMockCtx(): ExecutionContext {
  return {
    waitUntil(p: Promise<any>) {
      p.catch(() => {});
    },
    passThroughOnException() {},
  } as ExecutionContext;
}

describe('Worker Endpoints (Phase 2 Public API Contract & Reliability)', () => {
  let cachesHandle: MockCachesHandle;
  beforeEach(() => {
    resetRateLimits();
    resetStatsMemoryCache();
    cachesHandle = installMockCaches();
  });
  afterEach(() => {
    cachesHandle.restore();
  });
  it('responds with ok to /health and returns minimal payload', async () => {
    const request = new Request('https://playlistout-api.lengxiqwq.com/health');
    const response = await worker.fetch(request, {}, createMockCtx());
    expect(response.status).toBe(200);
    const body = (await response.json()) as HealthResponseBody;
    expect(body.status).toBe('ok');
    expect(body.service).toBe('playlistout-api');
    expect(body.version).toBe(applicationVersion);
  });

  it('rejects non-GET methods on /health with 405 Method Not Allowed', async () => {
    const request = new Request('https://playlistout-api.lengxiqwq.com/health', { method: 'POST' });
    const response = await worker.fetch(request, {}, createMockCtx());
    expect(response.status).toBe(405);
    const body = (await response.json()) as ErrorResponseBody;
    expect(body.error.code).toBe('METHOD_NOT_ALLOWED');
  });

  it('responds with public CORS header (*) to /api/health', async () => {
    const request = new Request('https://playlistout-api.lengxiqwq.com/api/health', {
      headers: { Origin: 'https://third-party-app.com' },
    });
    const response = await worker.fetch(request, {}, createMockCtx());
    expect(response.status).toBe(200);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
  });

  it('allows public GET endpoints like /api/playlist for any origin with *', async () => {
    const request = new Request('https://playlistout-api.lengxiqwq.com/api/playlist?url=https://y.qq.com/n/ryqq/playlist/123', {
      headers: { Origin: 'https://third-party-app.com' },
    });
    const response = await worker.fetch(request, {}, createMockCtx());
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
  });

  it('handles CORS OPTIONS preflight for public endpoints with *', async () => {
    const request = new Request('https://playlistout-api.lengxiqwq.com/api/playlist', {
      method: 'OPTIONS',
      headers: { Origin: 'https://third-party-app.com' },
    });
    const response = await worker.fetch(request, {}, createMockCtx());
    expect(response.status).toBe(204);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(response.headers.get('Access-Control-Allow-Methods')).toContain('GET');

    const allowedHeaders = response.headers.get('Access-Control-Allow-Headers') || '';
    expect(allowedHeaders).toContain('X-PlaylistOut-Client-Type');
    expect(allowedHeaders).toContain('X-PlaylistOut-Client-Id');
    expect(allowedHeaders).toContain('X-PlaylistOut-Client-Version');
    expect(allowedHeaders).toContain('X-PlaylistOut-Host');
  });

  it('strictly rejects CORS OPTIONS preflight on sensitive endpoints for unauthorized origin with 403', async () => {
    const request = new Request('https://playlistout-api.lengxiqwq.com/api/kugou/login/qr', {
      method: 'OPTIONS',
      headers: { Origin: 'https://malicious-domain.com' },
    });
    const response = await worker.fetch(request, {}, createMockCtx());
    expect(response.status).toBe(403);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('allows sensitive endpoint OPTIONS preflight for authorized origin', async () => {
    const request = new Request('https://playlistout-api.lengxiqwq.com/api/kugou/login/qr', {
      method: 'OPTIONS',
      headers: { Origin: 'https://playlistout.lengxiqwq.com' },
    });
    const response = await worker.fetch(request, {}, createMockCtx());
    expect(response.status).toBe(204);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('https://playlistout.lengxiqwq.com');
  });

  it('edge-caches /api/stats for 600 seconds on a cache miss', async () => {
    const request = new Request('https://playlistout-api.lengxiqwq.com/api/stats');
    const response = await worker.fetch(request, {}, createMockCtx());
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=600, s-maxage=600');
    expect(cachesHandle.cache.put).toHaveBeenCalledTimes(1);
  });

  it('serves /api/stats from in-memory isolate cache on subsequent calls without touching edge cache', async () => {
    const request = new Request('https://playlistout-api.lengxiqwq.com/api/stats');
    const firstResponse = await worker.fetch(request, {}, createMockCtx());
    expect(firstResponse.status).toBe(200);
    expect(cachesHandle.cache.put).toHaveBeenCalledTimes(1);

    // Second call should hit in-memory isolate cache directly
    cachesHandle.cache.match.mockClear();
    cachesHandle.cache.put.mockClear();

    const secondResponse = await worker.fetch(request, {}, createMockCtx());
    expect(secondResponse.status).toBe(200);
    expect(cachesHandle.cache.match).not.toHaveBeenCalled();
    expect(cachesHandle.cache.put).not.toHaveBeenCalled();
  });

  it('serves /api/stats from edge cache without recomputing when memory cache is cold', async () => {
    cachesHandle.cache.match.mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: { cached: true } }), {
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    const request = new Request('https://playlistout-api.lengxiqwq.com/api/stats');
    const response = await worker.fetch(request, {}, createMockCtx());
    expect(response.status).toBe(200);
    const body = (await response.json()) as { data: { cached: boolean } };
    expect(body.data.cached).toBe(true);
    expect(cachesHandle.cache.put).not.toHaveBeenCalled();
  });

  it('ignores unauthenticated ?verify and only bypasses cache with valid maintainer auth', async () => {
    cachesHandle.cache.match.mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: { cached: true } }), {
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    // Unauthenticated ?verify must NOT bypass cache (prevents D1 read amplification DoS)
    const unauthReq = new Request('https://playlistout-api.lengxiqwq.com/api/stats?verify=123');
    const unauthRes = await worker.fetch(unauthReq, { INSIGHTS_ADMIN_TOKEN: 'secret-admin-token' }, createMockCtx());
    expect(unauthRes.status).toBe(200);
    const unauthBody = (await unauthRes.json()) as { data: { cached?: boolean } };
    expect(unauthBody.data.cached).toBe(true);
    expect(cachesHandle.cache.match).toHaveBeenCalledTimes(1);

    // Authenticated maintainer ?verify DOES bypass cache
    cachesHandle.cache.match.mockClear();
    const authReq = new Request('https://playlistout-api.lengxiqwq.com/api/stats?verify=123', {
      headers: { Authorization: 'Bearer secret-admin-token' },
    });
    const authRes = await worker.fetch(authReq, { INSIGHTS_ADMIN_TOKEN: 'secret-admin-token' }, createMockCtx());
    expect(authRes.status).toBe(200);
    expect(authRes.headers.get('Cache-Control')).toBe('no-cache, no-store, must-revalidate');
    expect(cachesHandle.cache.match).not.toHaveBeenCalled();
    expect(cachesHandle.cache.put).not.toHaveBeenCalled();
  });

  it('rate-limits /api/kugou/login/stream and blocks untrusted cross-origin requests', async () => {
    const blockedOriginReq = new Request(
      'https://playlistout-api.lengxiqwq.com/api/kugou/login/stream?qrcode=abcdefgh1234',
      { headers: { Origin: 'https://evil.example.com', 'cf-connecting-ip': '203.0.113.77' } },
    );
    const blockedOriginRes = await worker.fetch(blockedOriginReq, {}, createMockCtx());
    expect(blockedOriginRes.status).toBe(403);

    // Exhaust 10 req/min limit with invalid qrcode (fast path before upstream poll)
    const ip = '203.0.113.78';
    for (let i = 0; i < 10; i++) {
      const req = new Request('https://playlistout-api.lengxiqwq.com/api/kugou/login/stream?qrcode=bad', {
        headers: { 'cf-connecting-ip': ip },
      });
      const res = await worker.fetch(req, {}, createMockCtx());
      expect(res.status).toBe(400);
    }

    const limitedReq = new Request('https://playlistout-api.lengxiqwq.com/api/kugou/login/stream?qrcode=bad', {
      headers: { 'cf-connecting-ip': ip },
    });
    const limitedRes = await worker.fetch(limitedReq, {}, createMockCtx());
    expect(limitedRes.status).toBe(429);
    expect(limitedRes.headers.get('Cache-Control')).toContain('no-store');
  });

  it('rejects non-GET methods on /api/playlist with 405 Method Not Allowed', async () => {
    const request = new Request('https://playlistout-api.lengxiqwq.com/api/playlist?url=https://y.qq.com/n/ryqq/playlist/123', {
      method: 'POST',
    });
    const response = await worker.fetch(request, {}, createMockCtx());
    expect(response.status).toBe(405);
    const body = (await response.json()) as ErrorResponseBody;
    expect(body.success).toBe(false);
    expect(body.error.code).toBe('METHOD_NOT_ALLOWED');
  });

  it('returns 400 when /api/playlist is missing url parameter', async () => {
    const request = new Request('https://playlistout-api.lengxiqwq.com/api/playlist');
    const response = await worker.fetch(request, {}, createMockCtx());
    expect(response.status).toBe(400);
    const body = (await response.json()) as ErrorResponseBody;
    expect(body.success).toBe(false);
    expect(body.error.code).toBe('INVALID_INPUT');
  });

  it('returns 400 when /api/playlist has empty or whitespace url parameter', async () => {
    const request = new Request('https://playlistout-api.lengxiqwq.com/api/playlist?url=%20%20%20');
    const response = await worker.fetch(request, {}, createMockCtx());
    expect(response.status).toBe(400);
    const body = (await response.json()) as ErrorResponseBody;
    expect(body.success).toBe(false);
    expect(body.error.code).toBe('INVALID_INPUT');
  });

  it('returns 400 when /api/playlist url parameter exceeds 2048 characters', async () => {
    const oversizedUrl = 'https://y.qq.com/n/ryqq/playlist/' + 'a'.repeat(2100);
    const request = new Request(`https://playlistout-api.lengxiqwq.com/api/playlist?url=${encodeURIComponent(oversizedUrl)}`);
    const response = await worker.fetch(request, {}, createMockCtx());
    expect(response.status).toBe(400);
    const body = (await response.json()) as ErrorResponseBody;
    expect(body.success).toBe(false);
    expect(body.error.code).toBe('INVALID_INPUT');
    expect(body.error.message).toContain('2048 characters');
  });

  it('returns 400 when /api/playlist is queried with unsupported music platform', async () => {
    const request = new Request('https://playlistout-api.lengxiqwq.com/api/playlist?url=https://unsupported.example/playlist/37i9dQZF1DXcBWIGoYBM5M');
    const response = await worker.fetch(request, {}, createMockCtx());
    expect(response.status).toBe(400);
    const body = (await response.json()) as ErrorResponseBody;
    expect(body.success).toBe(false);
    expect(body.error.code).toBe('UNSUPPORTED_URL');
  });

  it('strictly blocks generic /proxy, /proxy/..., and /api/proxy attempts with 403 Forbidden', async () => {
    const proxyPaths = [
      'https://playlistout-api.lengxiqwq.com/proxy?url=https://example.com',
      'https://playlistout-api.lengxiqwq.com/proxy/subpath?target=10.0.0.1',
      'https://playlistout-api.lengxiqwq.com/api/proxy?url=https://qq.com',
    ];

    for (const p of proxyPaths) {
      const request = new Request(p);
      const response = await worker.fetch(request, {}, createMockCtx());
      expect(response.status).toBe(403);
      const body = (await response.json()) as ErrorResponseBody;
      expect(body.success).toBe(false);
      expect(body.error.code).toBe('FORBIDDEN');
    }
  });

  it('maps ProviderError correctly to HTTP status and clean error body', async () => {
    const parseSpy = vi.spyOn(qqMusicProvider, 'parse').mockRejectedValueOnce(
      new ProviderError('UPSTREAM_TIMEOUT', 'Request to QQ Music timed out after 15000ms.', 504),
    );

    const request = new Request('https://playlistout-api.lengxiqwq.com/api/playlist?url=https://y.qq.com/n/ryqq/playlist/12345');
    const response = await worker.fetch(request, {}, createMockCtx());
    expect(response.status).toBe(504);
    const body = (await response.json()) as ErrorResponseBody;
    expect(body.success).toBe(false);
    expect(body.error.code).toBe('UPSTREAM_TIMEOUT');
    expect(body.error.message).toBe('Request to QQ Music timed out after 15000ms.');

    parseSpy.mockRestore();
  });

  it('safely handles unexpected internal errors without leaking stack traces or sensitive info', async () => {
    const parseSpy = vi.spyOn(qqMusicProvider, 'parse').mockRejectedValueOnce(
      new Error('SecretDatabaseConnectionFailed: pass=hunter2 at Object.<anonymous> (/internal/app.ts:42)'),
    );

    const request = new Request('https://playlistout-api.lengxiqwq.com/api/playlist?url=https://y.qq.com/n/ryqq/playlist/12345');
    const response = await worker.fetch(request, {}, createMockCtx());
    expect(response.status).toBe(500);
    const body = (await response.json()) as ErrorResponseBody;
    expect(body.success).toBe(false);
    expect(body.error.code).toBe('INTERNAL_ERROR');
    expect(body.error.message).not.toContain('hunter2');
    expect(body.error.message).not.toContain('SecretDatabaseConnectionFailed');

    parseSpy.mockRestore();
  });

  it('falls back from QQ Music to NetEase when numeric ID without platform parameter is not found on QQ', async () => {
    const qqSpy = vi.spyOn(qqMusicProvider, 'parse').mockRejectedValueOnce(
      new ProviderError('PLAYLIST_NOT_FOUND', 'Playlist not found on QQ Music'),
    );
    const neteaseSpy = vi.spyOn(neteaseProvider, 'parse').mockResolvedValueOnce({
      platform: 'netease',
      id: '2756674066',
      name: '网易云兜底歌单',
      trackCount: 1,
      tracks: [
        { index: 1, title: '测试歌曲', artist: '测试歌手' },
      ],
    });

    const request = new Request('https://playlistout-api.lengxiqwq.com/api/playlist?url=2756674066');
    const response = await worker.fetch(request, {}, createMockCtx());
    expect(response.status).toBe(200);

    const body = (await response.json()) as any;
    expect(body.success).toBe(true);
    expect(body.data.platform).toBe('netease');
    expect(body.data.name).toBe('网易云兜底歌单');

    qqSpy.mockRestore();
    neteaseSpy.mockRestore();
  });

  it('returns 404 for unknown routes', async () => {
    const request = new Request('https://playlistout-api.lengxiqwq.com/unknown');
    const response = await worker.fetch(request, {}, createMockCtx());
    expect(response.status).toBe(404);
  });

  describe('/api/user/playlists', () => {
    it('rejects non-GET methods with 405 Method Not Allowed', async () => {
      const request = new Request('https://playlistout-api.lengxiqwq.com/api/user/playlists?uin=10001', { method: 'POST' });
      const response = await worker.fetch(request, {}, createMockCtx());
      expect(response.status).toBe(405);
      const body = (await response.json()) as ErrorResponseBody;
      expect(body.error.code).toBe('METHOD_NOT_ALLOWED');
    });

    it('rejects missing uin query parameter with 400 INVALID_INPUT', async () => {
      const request = new Request('https://playlistout-api.lengxiqwq.com/api/user/playlists');
      const response = await worker.fetch(request, {}, createMockCtx());
      expect(response.status).toBe(400);
      const body = (await response.json()) as ErrorResponseBody;
      expect(body.error.code).toBe('INVALID_INPUT');
    });

    it('rejects invalid uin format with 400 INVALID_INPUT', async () => {
      const request = new Request('https://playlistout-api.lengxiqwq.com/api/user/playlists?uin=not-valid');
      const response = await worker.fetch(request, {}, createMockCtx());
      expect(response.status).toBe(400);
      const body = (await response.json()) as ErrorResponseBody;
      expect(body.error.code).toBe('INVALID_INPUT');
    });
  });

  describe('/api/kugou/auth/status', () => {
    it('rejects non-GET methods with 405 Method Not Allowed', async () => {
      const request = new Request('https://playlistout-api.lengxiqwq.com/api/kugou/auth/status', {
        method: 'POST',
      });
      const response = await worker.fetch(request, {}, createMockCtx());
      expect(response.status).toBe(405);
    });

    it('rejects token passed via query parameter with 400 INVALID_INPUT', async () => {
      const request = new Request('https://playlistout-api.lengxiqwq.com/api/kugou/auth/status?token=leaked_secret', {
        headers: {
          'X-Kugou-Userid': '12345',
        },
      });
      const response = await worker.fetch(request, {}, createMockCtx());
      expect(response.status).toBe(400);
      const body = (await response.json()) as ErrorResponseBody;
      expect(body.error.code).toBe('INVALID_INPUT');
      expect(body.error.message).toContain('query parameters is strictly forbidden');
    });

    it('rejects missing Authorization or X-Kugou-Userid with 400 INVALID_INPUT', async () => {
      const req1 = new Request('https://playlistout-api.lengxiqwq.com/api/kugou/auth/status', {
        headers: {
          Authorization: 'Bearer my_token',
          // missing X-Kugou-Userid
        },
      });
      const res1 = await worker.fetch(req1, {}, createMockCtx());
      expect(res1.status).toBe(400);

      const req2 = new Request('https://playlistout-api.lengxiqwq.com/api/kugou/auth/status', {
        headers: {
          'X-Kugou-Userid': '12345',
          // missing token
        },
      });
      const res2 = await worker.fetch(req2, {}, createMockCtx());
      expect(res2.status).toBe(400);
    });

    it('returns status: valid when credentials are valid', async () => {
      const originalFetch = globalThis.fetch;
      globalThis.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          status: 1,
          data: { info: [{ listid: 1, name: 'My List', count: 10 }] },
        }),
      } as Response);

      const request = new Request('https://playlistout-api.lengxiqwq.com/api/kugou/auth/status', {
        headers: {
          Authorization: 'Bearer valid_tok',
          'X-Kugou-Userid': '12345',
        },
      });
      const response = await worker.fetch(request, {}, createMockCtx());
      expect(response.status).toBe(200);
      const body = (await response.json()) as any;
      expect(body.success).toBe(true);
      expect(body.data.status).toBe('valid');
      expect(body.data.userid).toBe('12345');

      globalThis.fetch = originalFetch;
    });

    it('returns status: invalid when upstream rejects credentials with auth error', async () => {
      const originalFetch = globalThis.fetch;
      globalThis.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          status: 0,
          error_code: 20001,
          error: 'token expired',
        }),
      } as Response);

      const request = new Request('https://playlistout-api.lengxiqwq.com/api/kugou/auth/status', {
        headers: {
          Authorization: 'Bearer expired_tok',
          'X-Kugou-Userid': '12345',
        },
      });
      const response = await worker.fetch(request, {}, createMockCtx());
      expect(response.status).toBe(200);
      const body = (await response.json()) as any;
      expect(body.success).toBe(true);
      expect(body.data.status).toBe('invalid');

      globalThis.fetch = originalFetch;
    });

    it('returns 502 UPSTREAM_ERROR when upstream network or service fails', async () => {
      const originalFetch = globalThis.fetch;
      globalThis.fetch = vi.fn().mockResolvedValueOnce({
        ok: false,
        status: 502,
        statusText: 'Bad Gateway',
      } as Response);

      const request = new Request('https://playlistout-api.lengxiqwq.com/api/kugou/auth/status', {
        headers: {
          Authorization: 'Bearer any_tok',
          'X-Kugou-Userid': '12345',
        },
      });
      const response = await worker.fetch(request, {}, createMockCtx());
      expect(response.status).toBe(502);
      const body = (await response.json()) as any;
      expect(body.success).toBe(false);
      expect(body.error.code).toBe('UPSTREAM_ERROR');

      globalThis.fetch = originalFetch;
    });
  });

  describe('/api/kugou/profile', () => {
    it('rejects missing credentials with 400 INVALID_INPUT', async () => {
      const request = new Request('https://playlistout-api.lengxiqwq.com/api/kugou/profile', {
        headers: { Origin: 'https://playlistout.lengxiqwq.com' },
      });
      const response = await worker.fetch(request, {}, createMockCtx());
      expect(response.status).toBe(400);
      const body = (await response.json()) as ErrorResponseBody;
      expect(body.error.code).toBe('INVALID_INPUT');
    });

    it('returns a no-store profile response for valid credentials', async () => {
      const originalFetch = globalThis.fetch;
      globalThis.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          status: 1,
          data: {
            nickname: '冷汐OωO',
            photo: 'avatar.jpg',
            signature: '音乐会跟着我走',
          },
        }),
      } as Response);

      try {
        const request = new Request('https://playlistout-api.lengxiqwq.com/api/kugou/profile', {
          headers: {
            Origin: 'https://playlistout.lengxiqwq.com',
            Authorization: 'Bearer valid_tok',
            'X-Kugou-Userid': '1425711902',
          },
        });
        const response = await worker.fetch(request, {}, createMockCtx());
        expect(response.status).toBe(200);
        expect(response.headers.get('Cache-Control')).toBe('no-store');

        const body = (await response.json()) as any;
        expect(body.success).toBe(true);
        expect(body.data).toEqual({
          userId: '1425711902',
          nickname: '冷汐OωO',
          avatarUrl: 'https://c1.kgimg.com/v2/kugouicon/avatar.jpg',
          signature: '音乐会跟着我走',
        });
      } finally {
        globalThis.fetch = originalFetch;
      }
    });

    it('rejects browser preflight from an unauthorized origin', async () => {
      const request = new Request('https://playlistout-api.lengxiqwq.com/api/kugou/profile', {
        method: 'OPTIONS',
        headers: { Origin: 'https://malicious-domain.com' },
      });
      const response = await worker.fetch(request, {}, createMockCtx());
      expect(response.status).toBe(403);
      expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
    });
  });

  describe('GET /api/playlist - Qishui Provider Support', () => {
    it('dispatches Qishui URL and successfully returns normalized playlist', async () => {
      const originalFetch = globalThis.fetch;
      const mockQishuiData = {
        has_more: false,
        next_cursor: '',
        playlist: {
          id: '7087507348697186339',
          title: '冷汐的汽水歌单',
          count_tracks: 1,
          owner: { nickname: '冷汐' },
        },
        media_resources: [
          {
            id: '1001',
            type: 'track',
            entity: {
              track_wrapper: {
                track: {
                  id: '1001',
                  name: '汽水歌曲',
                  artists: [{ name: '汽水歌手' }],
                },
              },
            },
          },
        ],
      };

      globalThis.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => mockQishuiData,
      } as unknown as Response);

      const request = new Request(
        'https://playlistout-api.lengxiqwq.com/api/playlist?url=https%3A%2F%2Fmusic.douyin.com%2Fqishui%2Fshare%2Fplaylist%3Fplaylist_id%3D7087507348697186339',
      );
      const response = await worker.fetch(request, {}, createMockCtx());
      expect(response.status).toBe(200);
      const body = (await response.json()) as any;
      expect(body.success).toBe(true);
      expect(body.data.platform).toBe('qishui');
      expect(body.data.id).toBe('7087507348697186339');
      expect(body.data.name).toBe('冷汐的汽水歌单');
      expect(body.data.tracks.length).toBe(1);
      expect(body.data.tracks[0].title).toBe('汽水歌曲');

      globalThis.fetch = originalFetch;
    });
  });

  describe('Security & Resilience Hardening (Feedback, Kugou Login, D1 Error Fallback)', () => {
    it('rejects oversized chunked /api/feedback payloads without Content-Length and rejects non-http(s) URLs', async () => {
      const origin = 'https://playlistout.lengxiqwq.com';
      const hugePayload = JSON.stringify({
        url: 'https://y.qq.com/n/ryqq/playlist/' + '9'.repeat(3000),
        errorCode: 'PARSE_ERROR',
      });
      const hugeReq = new Request('https://playlistout-api.lengxiqwq.com/api/feedback', {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: hugePayload,
      });
      const hugeRes = await worker.fetch(hugeReq, {}, createMockCtx());
      expect(hugeRes.status).toBe(413);

      const numericReq = new Request('https://playlistout-api.lengxiqwq.com/api/feedback', {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: '123456789', errorCode: 'INVALID_INPUT' }),
      });
      const numericRes = await worker.fetch(numericReq, {}, createMockCtx());
      expect(numericRes.status).toBe(400);
    });

    it('validates QRCODE_PATTERN on /api/kugou/login/check and sanitizes upstream error messages', async () => {
      const badRes = await worker.fetch(
        new Request('https://playlistout-api.lengxiqwq.com/api/kugou/login/check?qrcode=bad!'),
        {},
        createMockCtx(),
      );
      expect(badRes.status).toBe(400);

      const originalFetch = globalThis.fetch;
      try {
        globalThis.fetch = vi.fn().mockRejectedValueOnce(new Error('secret upstream stack detail'));
        const errRes = await worker.fetch(
          new Request('https://playlistout-api.lengxiqwq.com/api/kugou/login/check?qrcode=valid_qr_code_12345'),
          {},
          createMockCtx(),
        );
        expect(errRes.status).toBe(502);
        const body = (await errRes.json()) as ErrorResponseBody;
        expect(body.error.code).toBe('UPSTREAM_ERROR');
        expect(body.error.message).not.toContain('secret upstream stack detail');
      } finally {
        globalThis.fetch = originalFetch;
      }
    });

    it('immediately stops polling /api/kugou/login/stream when client cancels the stream', async () => {
      const originalFetch = globalThis.fetch;
      let pollCount = 0;
      try {
        globalThis.fetch = vi.fn().mockImplementation(async () => {
          pollCount++;
          return new Response(JSON.stringify({ status: 1, data: { status: 1 } }), { status: 200 });
        });

        const res = await worker.fetch(
          new Request('https://playlistout-api.lengxiqwq.com/api/kugou/login/stream?qrcode=valid_qr_code_12345', {
            headers: { 'cf-connecting-ip': '203.0.113.177' },
          }),
          {},
          createMockCtx(),
        );
        expect(res.status).toBe(200);
        const reader = res.body!.getReader();
        const firstChunk = await reader.read();
        expect(firstChunk.done).toBe(false);
        expect(pollCount).toBe(1);

        // Cancel stream — waiting timer must be woken/cleared immediately without additional polls
        await reader.cancel();
        await new Promise((r) => setTimeout(r, 20));
        expect(pollCount).toBe(1);
      } finally {
        globalThis.fetch = originalFetch;
      }
    });

    it('returns sanitized 500 JSON with security & CORS headers when D1 throws in /api/stats', async () => {
      const failingDb = {
        prepare() {
          throw new Error('D1_INTERNAL_SECRET_CONNECTION_FAILURE');
        },
      } as unknown as D1Database;

      const res = await worker.fetch(
        new Request('https://playlistout-api.lengxiqwq.com/api/stats', {
          headers: { Origin: 'https://third-party-app.com' },
        }),
        { DB: failingDb },
        createMockCtx(),
      );
      expect(res.status).toBe(500);
      expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
      expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
      const body = (await res.json()) as ErrorResponseBody;
      expect(body.error.code).toBe('INTERNAL_ERROR');
      expect(body.error.message).not.toContain('D1_INTERNAL_SECRET_CONNECTION_FAILURE');
    });
  });
});


