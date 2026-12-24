import { describe, it, expect, vi, afterEach } from 'vitest';
import { resolveShortLink } from './shortlink';
import { ProviderError } from '../models/playlist';

describe('Shared Short Link Resolver', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('throws UPSTREAM_ERROR (502) when upstream returns non-3xx status without redirecting', async () => {
    globalThis.fetch = vi.fn().mockResolvedValueOnce(new Response('Too Many Requests', { status: 429 }));

    await expect(
      resolveShortLink('https://163cn.tv/bmuF897x', {
        providerName: 'NetEase',
        isAllowedHost: (h) => h === '163cn.tv' || h.endsWith('.163.com'),
      }),
    ).rejects.toMatchObject({
      code: 'UPSTREAM_ERROR',
      statusCode: 502,
    });
  });

  it('throws UPSTREAM_ERROR (502) when network/timeout fails before first redirect', async () => {
    globalThis.fetch = vi.fn().mockRejectedValueOnce(new Error('network timeout'));

    await expect(
      resolveShortLink('https://c6.y.qq.com/base/fcgi-bin/u?__=abc', {
        providerName: 'QQ Music',
        isAllowedHost: (h) => h.endsWith('.y.qq.com'),
      }),
    ).rejects.toMatchObject({
      code: 'UPSTREAM_ERROR',
      statusCode: 502,
    });
  });

  it('throws FORBIDDEN (403) when redirect points to unauthorized host', async () => {
    globalThis.fetch = vi.fn().mockResolvedValueOnce({
      status: 302,
      headers: new Headers({ location: 'https://evil.example.com/phish' }),
    });

    await expect(
      resolveShortLink('https://t.kuwo.cn/abc', {
        providerName: 'Kuwo Music',
        isAllowedHost: (h) => h.endsWith('.kuwo.cn'),
      }),
    ).rejects.toThrowError(ProviderError);
  });

  it('throws FORBIDDEN (403) before fetching when initial host is unauthorized or carries port/credentials', async () => {
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy;

    await expect(
      resolveShortLink('https://169.254.169.254/latest/meta-data', {
        providerName: 'NetEase',
        isAllowedHost: (h) => h === '163cn.tv' || h.endsWith('.163.com'),
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });

    await expect(
      resolveShortLink('https://163cn.tv:8443/abc', {
        providerName: 'NetEase',
        isAllowedHost: (h) => h === '163cn.tv' || h.endsWith('.163.com'),
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });

    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
