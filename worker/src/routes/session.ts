import { Hono } from 'hono';
import { generateSessionToken } from '../security/session';
import { checkRateLimit, getClientIp } from '../security/rate-limit';
import { getStandardResponseHeaders, methodNotAllowed } from '../utils/response';
import { getSessionSigningSecret, type Env } from '../env';

export const sessionRoutes = new Hono<{ Bindings: Env }>();

sessionRoutes.all('/session/token', async (c) => {
  const request = c.req.raw;
  const url = new URL(request.url);
  const responseHeaders = getStandardResponseHeaders(request, url.pathname);

  if (request.method !== 'GET') {
    return methodNotAllowed(request, ['GET'], responseHeaders, 'Use GET.');
  }

  const clientIp = getClientIp(request);
  const rateCheck = checkRateLimit(clientIp, 30, 60, 'session_token');
  if (!rateCheck.allowed) {
    return new Response(
      JSON.stringify({
        success: false,
        error: {
          code: 'RATE_LIMITED',
          message: 'Too many requests. Please wait a moment before trying again.',
        },
      }),
      {
        status: 429,
        headers: {
          'Content-Type': 'application/json',
          'Retry-After': String(rateCheck.resetSeconds),
          ...responseHeaders,
        },
      },
    );
  }

  const sessionToken = await generateSessionToken(getSessionSigningSecret(c.env));
  return new Response(
    JSON.stringify({ success: true, data: { token: sessionToken } }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store, no-cache, must-revalidate',
        ...responseHeaders,
      },
    },
  );
});
