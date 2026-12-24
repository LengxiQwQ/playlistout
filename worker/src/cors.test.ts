import { describe, expect, it } from 'vitest';
import { getCorsHeaders, handleOptions } from './cors';

describe('maintainer analytics snapshot CORS boundary', () => {
  it('does not expose the snapshot endpoint to browser CORS', () => {
    const request = new Request(
      'https://playlistout-api.lengxiqwq.com/api/internal/analytics/v2/snapshot',
      { headers: { Origin: 'http://127.0.0.1:4178' } },
    );
    const headers = getCorsHeaders(request, '/api/internal/analytics/v2/snapshot');
    expect(headers['Access-Control-Allow-Origin']).toBeUndefined();
    expect(headers.Vary).toBe('Origin');
  });

  it('rejects browser preflight for the snapshot endpoint', () => {
    const request = new Request(
      'https://playlistout-api.lengxiqwq.com/api/internal/analytics/v2/snapshot',
      {
        method: 'OPTIONS',
        headers: { Origin: 'http://127.0.0.1:4178' },
      },
    );
    const response = handleOptions(request, '/api/internal/analytics/v2/snapshot');
    expect(response.status).toBe(403);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('allows trusted production origins on production host, and restricts localhost maintainer CORS to dev/local', () => {
    const prodOrigin = 'https://playlistout.lengxiqwq.com';
    const prodGetReq = new Request(
      'https://playlistout-api.lengxiqwq.com/api/internal/analytics/v2/snapshot',
      { headers: { Origin: prodOrigin } },
    );
    const prodHeaders = getCorsHeaders(prodGetReq, '/api/internal/analytics/v2/snapshot');
    expect(prodHeaders['Access-Control-Allow-Origin']).toBe(prodOrigin);
    expect(prodHeaders['Access-Control-Allow-Headers']).toContain('Authorization');

    const prodOptReq = new Request(
      'https://playlistout-api.lengxiqwq.com/api/internal/analytics/v2/snapshot',
      { method: 'OPTIONS', headers: { Origin: prodOrigin } },
    );
    const prodOptRes = handleOptions(prodOptReq, '/api/internal/analytics/v2/snapshot');
    expect(prodOptRes.status).toBe(204);
    expect(prodOptRes.headers.get('Access-Control-Allow-Origin')).toBe(prodOrigin);

    // Localhost origin must NOT be allowed against production API host in production mode
    const localToProdReq = new Request(
      'https://playlistout-api.lengxiqwq.com/api/internal/analytics/v2/snapshot',
      { headers: { Origin: 'http://localhost:5173' } },
    );
    expect(
      getCorsHeaders(localToProdReq, '/api/internal/analytics/v2/snapshot')['Access-Control-Allow-Origin'],
    ).toBeUndefined();
    expect(
      handleOptions(
        new Request('https://playlistout-api.lengxiqwq.com/api/internal/analytics/v2/snapshot', {
          method: 'OPTIONS',
          headers: { Origin: 'http://localhost:5173' },
        }),
        '/api/internal/analytics/v2/snapshot',
      ).status,
    ).toBe(403);

    // Localhost origin IS allowed against local dev Worker or when isDevelopment is true
    const localToLocalReq = new Request(
      'http://127.0.0.1:8787/api/internal/analytics/v2/snapshot',
      { headers: { Origin: 'http://localhost:5173' } },
    );
    expect(
      getCorsHeaders(localToLocalReq, '/api/internal/analytics/v2/snapshot')['Access-Control-Allow-Origin'],
    ).toBe('http://localhost:5173');
    expect(
      getCorsHeaders(localToProdReq, '/api/internal/analytics/v2/snapshot', { isDevelopment: true })[
        'Access-Control-Allow-Origin'
      ],
    ).toBe('http://localhost:5173');
  });

  it('does not expose /api/kugou/login/stream with wildcard CORS', () => {
    const evilReq = new Request('https://playlistout-api.lengxiqwq.com/api/kugou/login/stream?qrcode=12345678', {
      headers: { Origin: 'https://evil.example.com' },
    });
    expect(getCorsHeaders(evilReq, '/api/kugou/login/stream')['Access-Control-Allow-Origin']).toBeUndefined();

    const officialReq = new Request('https://playlistout-api.lengxiqwq.com/api/kugou/login/stream?qrcode=12345678', {
      headers: { Origin: 'https://playlistout.lengxiqwq.com' },
    });
    expect(getCorsHeaders(officialReq, '/api/kugou/login/stream')['Access-Control-Allow-Origin']).toBe(
      'https://playlistout.lengxiqwq.com',
    );
  });

  it('restricts /api/internal/feedback and /api/internal/quarantine CORS to trusted maintainer origins only', () => {
    for (const path of ['/api/internal/feedback', '/api/internal/quarantine']) {
      const untrustedGet = new Request(`https://playlistout-api.lengxiqwq.com${path}`, {
        headers: { Origin: 'https://evil.example.com' },
      });
      expect(getCorsHeaders(untrustedGet, path)['Access-Control-Allow-Origin']).toBeUndefined();

      const noOriginGet = new Request(`https://playlistout-api.lengxiqwq.com${path}`);
      expect(getCorsHeaders(noOriginGet, path)['Access-Control-Allow-Origin']).toBeUndefined();

      const untrustedOpt = new Request(`https://playlistout-api.lengxiqwq.com${path}`, {
        method: 'OPTIONS',
        headers: { Origin: 'https://evil.example.com' },
      });
      const optBlocked = handleOptions(untrustedOpt, path);
      expect(optBlocked.status).toBe(403);
      expect(optBlocked.headers.get('Access-Control-Allow-Origin')).toBeNull();

      const trustedOpt = new Request(`https://playlistout-api.lengxiqwq.com${path}`, {
        method: 'OPTIONS',
        headers: { Origin: 'https://playlistout.lengxiqwq.com' },
      });
      const optAllowed = handleOptions(trustedOpt, path);
      expect(optAllowed.status).toBe(204);
      expect(optAllowed.headers.get('Access-Control-Allow-Origin')).toBe('https://playlistout.lengxiqwq.com');
    }
  });
});
