import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fetchControlledUpstream,
  readBoundedResponseJson,
  readBoundedResponseText,
} from './outbound-http';
import { ProviderError } from '../models/playlist';

describe('Controlled Outbound HTTP Safety Guard', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('enforces host allowlist, HTTPS-only by default, and rejects embedded credentials or custom ports', async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock;
    const allowedHosts = new Set(['api.example.com']);

    await expect(
      fetchControlledUpstream('https://evil.example.com/path', { method: 'GET' }, { allowedHosts, label: 'Test' }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });

    await expect(
      fetchControlledUpstream('http://api.example.com/path', { method: 'GET' }, { allowedHosts, label: 'Test' }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });

    await expect(
      fetchControlledUpstream('https://user:pass@api.example.com/path', { method: 'GET' }, { allowedHosts, label: 'Test' }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });

    await expect(
      fetchControlledUpstream('https://api.example.com:8443/path', { method: 'GET' }, { allowedHosts, label: 'Test' }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('forces redirect: manual, cancels response body, and throws FORBIDDEN on 3xx redirects', async () => {
    const cancel = vi.fn().mockResolvedValue(undefined);
    const fetchMock = vi.fn().mockResolvedValue({
      status: 302,
      ok: false,
      headers: new Headers({ location: 'https://evil.example.com/' }),
      body: { cancel },
    });
    globalThis.fetch = fetchMock;

    await expect(
      fetchControlledUpstream(
        'https://api.example.com/resource',
        { method: 'GET' },
        { allowedHosts: new Set(['api.example.com']), label: 'Test' },
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });

    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.example.com/resource',
      expect.objectContaining({ redirect: 'manual' }),
    );
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('enforces streaming response byte cap and cancels reader on oversized payloads', async () => {
    const cancel = vi.fn().mockResolvedValue(undefined);
    const bigChunk = new Uint8Array(600);
    const read = vi
      .fn()
      .mockResolvedValueOnce({ done: false, value: bigChunk })
      .mockResolvedValueOnce({ done: false, value: bigChunk });
    const mockResp = {
      ok: true,
      status: 200,
      headers: new Headers(),
      body: { getReader: () => ({ read, cancel }) },
    } as unknown as Response;

    await expect(readBoundedResponseText(mockResp, 'Test', 1024)).rejects.toMatchObject({
      code: 'UPSTREAM_ERROR',
      statusCode: 502,
    });
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('parses bounded JSON responses and maps invalid JSON to PARSE_ERROR', async () => {
    const okResp = new Response(JSON.stringify({ ok: true, count: 3 }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
    await expect(readBoundedResponseJson<{ ok: boolean; count: number }>(okResp, 'Test')).resolves.toEqual({
      ok: true,
      count: 3,
    });

    const badResp = new Response('<html>not json</html>', { status: 200 });
    await expect(readBoundedResponseJson(badResp, 'Test')).rejects.toBeInstanceOf(ProviderError);
    await expect(readBoundedResponseJson(new Response('not-json'), 'Test')).rejects.toMatchObject({
      code: 'PARSE_ERROR',
      statusCode: 502,
    });
  });

  it('preserves sanitized network cause codes (including AggregateError) without leaking arbitrary strings', async () => {
    const connReset = Object.assign(new TypeError('fetch failed'), {
      cause: Object.assign(new Error('socket reset'), { code: 'ECONNRESET' }),
    });
    globalThis.fetch = vi.fn().mockRejectedValueOnce(connReset);

    await expect(
      fetchControlledUpstream(
        'https://api.example.com/resource',
        { method: 'GET' },
        { allowedHosts: new Set(['api.example.com']), label: 'Migu Music' },
      ),
    ).rejects.toMatchObject({
      code: 'UPSTREAM_ERROR',
      statusCode: 502,
      message: 'Failed to connect to Migu Music: fetch failed (ECONNRESET)',
      details: { causeCode: 'ECONNRESET' },
    });

    const aggCause = Object.assign(new Error('aggregate'), {
      errors: [Object.assign(new Error('v6 timeout'), { code: 'ETIMEDOUT' })],
    });
    const happyEyeballsErr = Object.assign(new TypeError('fetch failed'), { cause: aggCause });
    globalThis.fetch = vi.fn().mockRejectedValueOnce(happyEyeballsErr);

    await expect(
      fetchControlledUpstream(
        'https://api.example.com/resource',
        { method: 'GET' },
        { allowedHosts: new Set(['api.example.com']), label: 'Migu Music' },
      ),
    ).rejects.toMatchObject({
      code: 'UPSTREAM_ERROR',
      details: { causeCode: 'ETIMEDOUT' },
    });

    const unsafeCause = Object.assign(new TypeError('fetch failed'), {
      cause: { code: 'secret:10.0.0.1/token' },
    });
    globalThis.fetch = vi.fn().mockRejectedValueOnce(unsafeCause);

    await expect(
      fetchControlledUpstream(
        'https://api.example.com/resource',
        { method: 'GET' },
        { allowedHosts: new Set(['api.example.com']), label: 'Migu Music' },
      ),
    ).rejects.toMatchObject({
      code: 'UPSTREAM_ERROR',
      message: 'Failed to connect to Migu Music: fetch failed',
      details: undefined,
    });
  });
});
