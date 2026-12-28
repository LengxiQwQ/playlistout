import { describe, it, expect, vi, afterEach } from 'vitest';
import { devOnlyHint, serviceUnavailableMessage, NETWORK_FAILURE_MESSAGE } from './devHint';

const DEV_MARKERS = /8787|start-dev|npm run dev|wrangler|Worker/;

describe('devOnlyHint', () => {
  it('returns the neutral production message when not in dev mode', () => {
    const msg = devOnlyHint('服务暂时不可用', '请启动 Worker (端口 8787)，运行 start-dev.bat', false);
    expect(msg).toBe('服务暂时不可用');
    expect(msg).not.toMatch(DEV_MARKERS);
  });

  it('returns the developer message in dev mode', () => {
    expect(devOnlyHint('prod', 'dev', true)).toBe('dev');
  });

  it('builds neutral production copy that keeps the HTTP status', () => {
    expect(serviceUnavailableMessage(502)).toBe('服务暂时不可用（HTTP 502），请稍后重试。');
    expect(NETWORK_FAILURE_MESSAGE).toBe('网络连接异常，请检查网络后重试。');
  });
});

describe('API clients in production mode', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.unstubAllEnvs();
  });

  it('fetchUserPlaylists hides dev hints and keeps NETWORK_ERROR for non-JSON responses', async () => {
    vi.stubEnv('DEV', false);
    globalThis.fetch = (async (url: unknown) => {
      if (String(url).includes('/api/session/token')) {
        return new Response('{}', { status: 500, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('<html>Bad Gateway</html>', { status: 502, headers: { 'Content-Type': 'text/html' } });
    }) as typeof fetch;

    const { fetchUserPlaylists } = await import('./user');
    const res = await fetchUserPlaylists('10001', undefined, 'qqmusic');
    expect(res.success).toBe(false);
    if (res.success) return;
    expect(res.error.code).toBe('NETWORK_ERROR');
    expect(res.error.message).toBe('服务暂时不可用（HTTP 502），请稍后重试。');
    expect(res.error.message).not.toMatch(DEV_MARKERS);
  });

  it('fetchUserPlaylists hides dev hints when the network request throws', async () => {
    vi.stubEnv('DEV', false);
    globalThis.fetch = (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;

    const { fetchUserPlaylists } = await import('./user');
    const res = await fetchUserPlaylists('10001', undefined, 'qqmusic');
    expect(res.success).toBe(false);
    if (res.success) return;
    expect(res.error.code).toBe('NETWORK_ERROR');
    expect(res.error.message).toBe('网络连接异常，请检查网络后重试。');
  });

  it('parsePlaylist hides dev hints for non-JSON responses and network failures', async () => {
    vi.stubEnv('DEV', false);
    const { parsePlaylist, clearParseCache } = await import('./playlist');
    clearParseCache();

    globalThis.fetch = (async (url: unknown) => {
      if (String(url).includes('/api/session/token')) {
        return new Response('{}', { status: 500, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('<html>oops</html>', { status: 503, statusText: 'Service Unavailable', headers: { 'Content-Type': 'text/html' } });
    }) as typeof fetch;

    const nonJson = await parsePlaylist('https://y.qq.com/n/ryqq/playlist/prod_hint_1');
    expect(nonJson.success).toBe(false);
    if (!nonJson.success) {
      expect(nonJson.error.code).toBe('NETWORK_ERROR');
      expect(nonJson.error.message).toBe('服务暂时不可用（HTTP 503），请稍后重试。');
      expect(nonJson.error.message).not.toMatch(DEV_MARKERS);
    }

    globalThis.fetch = (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;

    const failed = await parsePlaylist('https://y.qq.com/n/ryqq/playlist/prod_hint_2');
    expect(failed.success).toBe(false);
    if (!failed.success) {
      expect(failed.error.code).toBe('NETWORK_ERROR');
      expect(failed.error.message).toBe('网络连接异常，请检查网络后重试。');
    }
    clearParseCache();
  });

  it('fetchUserPlaylists extracts Retry-After header on 429 RATE_LIMITED responses', async () => {
    globalThis.fetch = (async (url: unknown) => {
      if (String(url).includes('/api/session/token')) {
        return new Response(JSON.stringify({ success: true, data: { token: 'tok' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({ success: false, error: { code: 'RATE_LIMITED', message: 'Slow down' } }),
        {
          status: 429,
          headers: { 'Content-Type': 'application/json', 'Retry-After': '17' },
        },
      );
    }) as typeof fetch;

    const { fetchUserPlaylists } = await import('./user');
    const res = await fetchUserPlaylists('10001', undefined, 'qqmusic');
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error.code).toBe('RATE_LIMITED');
      expect(res.error.retryAfter).toBe(17);
    }
  });

  it('kugouAuth and stats hide raw network error text via devOnlyHint in production mode', async () => {
    vi.stubEnv('DEV', false);
    globalThis.fetch = (async () => {
      throw new TypeError('Failed to fetch: ECONNREFUSED 127.0.0.1:8787');
    }) as typeof fetch;

    const { fetchKugouQrCode } = await import('./kugouAuth');
    const { fetchStats, _resetStatsCacheForTesting } = await import('./stats');
    _resetStatsCacheForTesting();

    const qrRes = await fetchKugouQrCode();
    expect(qrRes.success).toBe(false);
    if (!qrRes.success) {
      expect(qrRes.error.message).toBe(NETWORK_FAILURE_MESSAGE);
      expect(qrRes.error.message).not.toMatch(DEV_MARKERS);
    }

    const statsRes = await fetchStats({ force: true });
    expect(statsRes.success).toBe(false);
    if (!statsRes.success) {
      expect(statsRes.error.message).toBe(NETWORK_FAILURE_MESSAGE);
      expect(statsRes.error.message).not.toMatch(DEV_MARKERS);
    }
    _resetStatsCacheForTesting();
  });

  it('fetchWithTimeout throws TimeoutError on expiry and preserves AbortError on external signal abort', async () => {
    vi.useFakeTimers();
    try {
      globalThis.fetch = ((_input: unknown, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('Aborted');
            err.name = 'AbortError';
            reject(err);
          });
        })) as typeof fetch;

      const { fetchWithTimeout, isTimeoutError } = await import('./fetchWithTimeout');

      // 1. Timeout expiry
      const timedOutPromise = fetchWithTimeout('https://example.test/slow', {}, 500);
      const caughtTimeout = timedOutPromise.catch((err) => err);
      await vi.advanceTimersByTimeAsync(600);
      const timeoutErr = await caughtTimeout;
      expect(isTimeoutError(timeoutErr)).toBe(true);
      expect(timeoutErr.name).toBe('TimeoutError');

      // 2. External abort signal
      const controller = new AbortController();
      const abortedPromise = fetchWithTimeout('https://example.test/cancel', { signal: controller.signal }, 5000);
      const caughtAbort = abortedPromise.catch((err) => err);
      controller.abort();
      const abortErr = await caughtAbort;
      expect(abortErr.name).toBe('AbortError');
      expect(isTimeoutError(abortErr)).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('getWebSessionToken honors external AbortSignal cancellation', async () => {
    const { getWebSessionToken, resetSessionToken } = await import('./session');
    resetSessionToken();
    let capturedSignal: AbortSignal | undefined;
    globalThis.fetch = ((_url: unknown, init?: RequestInit) => {
      capturedSignal = init?.signal ?? undefined;
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    }) as typeof fetch;

    const controller = new AbortController();
    const tokenPromise = getWebSessionToken(controller.signal);
    controller.abort();

    await expect(tokenPromise).rejects.toMatchObject({ name: 'AbortError' });
    expect(capturedSignal?.aborted).toBe(true);
    resetSessionToken();
  });
});
