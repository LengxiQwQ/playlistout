export const PRODUCTION_ALLOWED_ORIGINS: ReadonlySet<string> = new Set([
  'https://playlistout.com',
  'https://www.playlistout.com',
  'https://playlistout.lengxiqwq.com',
  'https://lengxiqwq.github.io',
]);

export const LOCAL_DEV_ALLOWED_ORIGINS: ReadonlySet<string> = new Set([
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
]);

export const ALLOWED_ORIGINS: ReadonlySet<string> = new Set([
  ...PRODUCTION_ALLOWED_ORIGINS,
  ...LOCAL_DEV_ALLOWED_ORIGINS,
]);

/**
 * Strict exact-match allowlist for POST /api/event and preflight OPTIONS /api/event.
 * Wildcards, hostname suffix matching (*.lengxiqwq.com), and arbitrary localhost ports
 * are strictly prohibited to prevent unauthorized subdomains from polluting analytics.
 *
 * NOTE: Origin validation is a browser trust boundary, NOT cryptographic authentication.
 * Non-browser clients (e.g. curl) can forge the Origin header.
 */
export const EVENT_ALLOWED_ORIGINS: ReadonlySet<string> = new Set([
  'https://playlistout.com',
  'https://www.playlistout.com',
  'https://playlistout.lengxiqwq.com',
  'https://lengxiqwq.github.io',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
]);

export function isEventOriginAllowed(origin: string | null): boolean {
  if (!origin) return false;
  return EVENT_ALLOWED_ORIGINS.has(origin);
}

function isLocalRequestHost(request: Request): boolean {
  try {
    const hostname = new URL(request.url).hostname.toLowerCase();
    return hostname === 'localhost' || hostname === '127.0.0.1';
  } catch {
    return false;
  }
}

export function isMaintainerOriginAllowed(
  origin: string | null,
  options?: { allowLocalhost?: boolean },
): boolean {
  if (!origin) return false;
  if (PRODUCTION_ALLOWED_ORIGINS.has(origin)) return true;
  if (options?.allowLocalhost && LOCAL_DEV_ALLOWED_ORIGINS.has(origin)) return true;
  return false;
}

export function isOriginAllowed(origin: string | null): boolean {
  if (!origin) return false;
  if (ALLOWED_ORIGINS.has(origin)) return true;

  try {
    const url = new URL(origin);
    const hostname = url.hostname.toLowerCase();
    const protocol = url.protocol;

    if (protocol === 'https:') {
      if (
        hostname === 'playlistout.com' ||
        hostname.endsWith('.playlistout.com') ||
        hostname === 'lengxiqwq.com' ||
        hostname.endsWith('.lengxiqwq.com') ||
        hostname === 'lengxiqwq.github.io'
      ) {
        return true;
      }
    }

    if ((protocol === 'http:' || protocol === 'https:') && (hostname === 'localhost' || hostname === '127.0.0.1')) {
      return true;
    }
  } catch {
    return false;
  }

  return false;
}

export function isPublicEndpoint(pathname: string): boolean {
  return (
    pathname === '/health' ||
    pathname === '/api/health' ||
    pathname === '/api/stats' ||
    pathname === '/api/playlist' ||
    pathname === '/api/user/playlists' ||
    pathname === '/api/v1/resolve' ||
    pathname === '/api/v1/playlist' ||
    pathname === '/api/session/token' ||
    pathname === '/api/v1/user/playlists' ||
    pathname === '/api/v1/stats' ||
    pathname === '/api/v1/health' ||
    pathname === '/api/providers' ||
    pathname === '/api/v1/providers'
  );
}

export function getCorsHeaders(
  request: Request,
  pathname?: string,
  options?: { isDevelopment?: boolean },
): Record<string, string> {
  const path = pathname ?? (() => {
    try {
      return new URL(request.url).pathname;
    } catch {
      return '';
    }
  })();
  const allowLocalMaintainer = Boolean(options?.isDevelopment) || isLocalRequestHost(request);

  if (isPublicEndpoint(path)) {
    return {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers':
        'Content-Type, Accept, Authorization, X-Kugou-Userid, X-Kugou-Token, X-Sample-Request, X-PlaylistOut-Session, X-PlaylistOut-Client-Type, X-PlaylistOut-Client-Id, X-PlaylistOut-Client-Version, X-PlaylistOut-Host, X-PlaylistOut-Device-Class, X-PlaylistOut-Batch',
      'Access-Control-Expose-Headers':
        'X-PlaylistOut-Server-Version, X-PlaylistOut-Client-Device, X-PlaylistOut-Client-Id, X-PlaylistOut-Client-Version, X-PlaylistOut-Batch-Ticket, X-PlaylistOut-Batch-Cooldown',
      'Access-Control-Max-Age': '86400',
    };
  }

  // Maintainer endpoints: token-protected and origin-restricted to trusted domains
  if (
    path === '/api/internal/analytics/v2' ||
    path === '/api/internal/analytics/v2/snapshot' ||
    path === '/api/internal/auth/verify'
  ) {
    const origin = request.headers.get('Origin');
    const headers: Record<string, string> = {
      Vary: 'Origin',
    };
    if (origin && isMaintainerOriginAllowed(origin, { allowLocalhost: allowLocalMaintainer })) {
      headers['Access-Control-Allow-Origin'] = origin;
      headers['Access-Control-Allow-Methods'] = 'GET, OPTIONS';
      headers['Access-Control-Allow-Headers'] = 'Content-Type, Accept, Authorization';
      headers['Access-Control-Max-Age'] = '86400';
    }
    return headers;
  }

  // Internal feedback & quarantine endpoints: token-protected and origin-restricted to trusted domains
  if (path === '/api/internal/feedback' || path === '/api/internal/quarantine') {
    const origin = request.headers.get('Origin');
    const headers: Record<string, string> = {
      Vary: 'Origin',
    };
    if (origin && isMaintainerOriginAllowed(origin, { allowLocalhost: allowLocalMaintainer })) {
      headers['Access-Control-Allow-Origin'] = origin;
      headers['Access-Control-Allow-Methods'] = path === '/api/internal/feedback' ? 'GET, PUT, OPTIONS' : 'GET, OPTIONS';
      headers['Access-Control-Allow-Headers'] = 'Content-Type, Accept, Authorization';
      headers['Access-Control-Max-Age'] = '86400';
    }
    return headers;
  }

  if (path === '/api/event' || path === '/api/feedback') {
    const origin = request.headers.get('Origin');
    const headers: Record<string, string> = {
      Vary: 'Origin',
    };

    if (origin && isEventOriginAllowed(origin)) {
      headers['Access-Control-Allow-Origin'] = origin;
      headers['Access-Control-Allow-Methods'] = 'POST, OPTIONS';
      headers['Access-Control-Allow-Headers'] = 'Content-Type, Accept';
      headers['Access-Control-Max-Age'] = '86400';
    }

    return headers;
  }

  const origin = request.headers.get('Origin');
  const headers: Record<string, string> = {
    Vary: 'Origin',
  };

  if (origin && isOriginAllowed(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
    headers['Access-Control-Allow-Headers'] =
      'Content-Type, Accept, Authorization, X-Kugou-Userid, X-Kugou-Token, X-Sample-Request, X-PlaylistOut-Client-Type, X-PlaylistOut-Client-Id, X-PlaylistOut-Client-Version, X-PlaylistOut-Host, X-PlaylistOut-Device-Class';
    headers['Access-Control-Expose-Headers'] =
      'X-PlaylistOut-Server-Version, X-PlaylistOut-Client-Device, X-PlaylistOut-Client-Id, X-PlaylistOut-Client-Version';
    headers['Access-Control-Max-Age'] = '86400';
  }

  return headers;
}

export function handleOptions(
  request: Request,
  pathname?: string,
  options?: { isDevelopment?: boolean },
): Response {
  const path = pathname ?? (() => {
    try {
      return new URL(request.url).pathname;
    } catch {
      return '';
    }
  })();
  const allowLocalMaintainer = Boolean(options?.isDevelopment) || isLocalRequestHost(request);

  // Maintainer endpoints: allow preflight only from trusted origins
  if (
    path === '/api/internal/analytics/v2' ||
    path === '/api/internal/analytics/v2/snapshot' ||
    path === '/api/internal/auth/verify'
  ) {
    const origin = request.headers.get('Origin');
    if (origin && isMaintainerOriginAllowed(origin, { allowLocalhost: allowLocalMaintainer })) {
      return new Response(null, {
        status: 204,
        headers: getCorsHeaders(request, path, options),
      });
    }
    return new Response(null, {
      status: 403,
      headers: { Vary: 'Origin' },
    });
  }

  // Internal feedback & quarantine endpoints: allow preflight only from trusted maintainer origins
  if (path === '/api/internal/feedback' || path === '/api/internal/quarantine') {
    const origin = request.headers.get('Origin');
    if (origin && isMaintainerOriginAllowed(origin, { allowLocalhost: allowLocalMaintainer })) {
      return new Response(null, {
        status: 204,
        headers: getCorsHeaders(request, path, options),
      });
    }
    return new Response(null, {
      status: 403,
      headers: { Vary: 'Origin' },
    });
  }

  if (isPublicEndpoint(path)) {
    return new Response(null, {
      status: 204,
      headers: getCorsHeaders(request, path),
    });
  }

  if (path === '/api/event' || path === '/api/feedback') {
    const origin = request.headers.get('Origin');
    if (!origin || !isEventOriginAllowed(origin)) {
      return new Response(null, {
        status: 403,
        headers: { Vary: 'Origin' },
      });
    }
    return new Response(null, {
      status: 204,
      headers: getCorsHeaders(request, path),
    });
  }

  const origin = request.headers.get('Origin');
  if (origin && !isOriginAllowed(origin)) {
    return new Response(null, {
      status: 403,
      headers: { Vary: 'Origin' },
    });
  }
  return new Response(null, {
    status: 204,
    headers: getCorsHeaders(request, path),
  });
}

