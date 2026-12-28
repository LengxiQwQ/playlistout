import { getAnalyticsHashSalt, type Env } from './env';
import {
  checkRateLimit,
  getClientIp,
  isMaintainerAuthLockedOut,
  recordMaintainerAuthFailure,
} from './security/rate-limit';

/**
 * Constant-time comparison for token verification using SHA-256 digests.
 * Prevents timing side-channel leaks and never exposes token details.
 */
export async function constantTimeCompare(a: string, b: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const hashA = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(a)));
  const hashB = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(b)));
  if (hashA.length !== hashB.length) return false;
  let diff = 0;
  for (let i = 0; i < hashA.length; i++) {
    diff |= hashA[i] ^ hashB[i];
  }
  return diff === 0;
}

/**
 * Verifies maintainer authorization against configured secrets (INSIGHTS_ADMIN_TOKEN or DASHBOARD_PASSWORD).
 */
export async function verifyMaintainerAuth(
  providedToken: string,
  env: Env,
  compareFn: (a: string, b: string) => Promise<boolean> = constantTimeCompare,
): Promise<boolean> {
  const cleanToken = providedToken.trim();
  if (!cleanToken) return false;
  const configuredSecrets = [env.DASHBOARD_PASSWORD?.trim(), env.INSIGHTS_ADMIN_TOKEN?.trim()].filter(
    (s): s is string => Boolean(s),
  );
  if (configuredSecrets.length === 0) return false;
  for (const secret of configuredSecrets) {
    if (await compareFn(cleanToken, secret)) {
      return true;
    }
  }
  return false;
}

function authErrorResponse(
  status: number,
  code: string,
  message: string,
  responseHeaders: Record<string, string>,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(
    JSON.stringify({ success: false, error: { code, message } }),
    {
      status,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store, no-cache, must-revalidate',
        Pragma: 'no-cache',
        ...responseHeaders,
        ...extraHeaders,
      },
    },
  );
}

/**
 * Authenticates an internal maintainer request with rate limiting, brute-force lockout,
 * secret configuration verification, and constant-time Bearer token validation.
 * Returns null when authorized, or an error Response ready to return to the client.
 */
export async function authenticateMaintainerRequest(
  request: Request,
  env: Env,
  responseHeaders: Record<string, string>,
  options?: {
    ctx?: ExecutionContext;
    compareFn?: (a: string, b: string) => Promise<boolean>;
  },
): Promise<Response | null> {
  const clientIp = getClientIp(request);

  const apiLimit = checkRateLimit(clientIp, 60, 60, 'internal_api');
  if (!apiLimit.allowed) {
    return authErrorResponse(
      429,
      'RATE_LIMITED',
      'Too many internal requests. Please wait a moment before trying again.',
      responseHeaders,
      { 'Retry-After': String(apiLimit.resetSeconds) },
    );
  }

  const hashSalt = getAnalyticsHashSalt(env);
  const lockout = await isMaintainerAuthLockedOut(env.DB, clientIp, 10, 900, hashSalt);
  if (lockout.locked) {
    return authErrorResponse(
      429,
      'RATE_LIMITED',
      'Too many failed authentication attempts. Please try again later.',
      responseHeaders,
      { 'Retry-After': String(lockout.resetSeconds) },
    );
  }

  const hasConfiguredSecret = Boolean(env.INSIGHTS_ADMIN_TOKEN?.trim() || env.DASHBOARD_PASSWORD?.trim());
  if (!hasConfiguredSecret) {
    return authErrorResponse(
      503,
      'SERVICE_UNAVAILABLE',
      'Maintainer authentication secret is not configured on server.',
      responseHeaders,
    );
  }

  const rawAuth = request.headers.get('authorization') || '';
  const bearerMatch = rawAuth.match(/^Bearer\s+(.+)$/i);
  const providedToken = bearerMatch ? bearerMatch[1].trim() : '';
  if (!providedToken) {
    return authErrorResponse(
      401,
      'UNAUTHORIZED',
      'Missing or invalid maintainer authorization token.',
      responseHeaders,
    );
  }

  const compareFn = options?.compareFn || constantTimeCompare;
  if (!(await verifyMaintainerAuth(providedToken, env, compareFn))) {
    const failureResult = await recordMaintainerAuthFailure(env.DB, clientIp, options?.ctx, 10, 900, hashSalt);
    if (!failureResult.allowed) {
      return authErrorResponse(
        429,
        'RATE_LIMITED',
        'Too many failed authentication attempts. Please try again later.',
        responseHeaders,
        { 'Retry-After': String(failureResult.resetSeconds) },
      );
    }
    return authErrorResponse(
      401,
      'UNAUTHORIZED',
      'Missing or invalid maintainer authorization token.',
      responseHeaders,
    );
  }

  return null;
}
