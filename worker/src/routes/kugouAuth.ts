import { Hono } from 'hono';
import {
  createKugouQrCode,
  checkKugouQrCode,
  fetchKugouUserPlaylists,
  fetchKugouUserProfile,
} from '../providers/kugou';
import { ProviderError } from '../models/playlist';
import { handleKugouLoginStream, QRCODE_PATTERN } from './kugouStream';
import { getStandardResponseHeaders, methodNotAllowed } from '../utils/response';
import { extractClientAuth, getClientIp } from '../security/client-auth';
import { checkRateLimit } from '../security/rate-limit';
import type { Env } from '../env';

export const kugouAuthRoutes = new Hono<{ Bindings: Env }>();

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store',
  Pragma: 'no-cache',
} as const;

function rateLimitKugouRequest(
  request: Request,
  responseHeaders: Record<string, string>,
  maxRequests: number,
  scope: string,
): Response | null {
  const rateCheck = checkRateLimit(getClientIp(request), maxRequests, 60, scope);
  if (rateCheck.allowed) return null;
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
        ...NO_STORE_HEADERS,
        ...responseHeaders,
      },
    },
  );
}

// GET /api/kugou/login/qr
kugouAuthRoutes.all('/kugou/login/qr', async (c) => {
  const request = c.req.raw;
  const url = new URL(request.url);
  const responseHeaders = getStandardResponseHeaders(request, url.pathname);

  if (request.method !== 'GET') {
    return methodNotAllowed(request, ['GET'], responseHeaders, 'Use GET.');
  }

  const limited = rateLimitKugouRequest(request, responseHeaders, 15, 'kugou_qr');
  if (limited) return limited;

  try {
    const qrSession = await createKugouQrCode();
    return new Response(JSON.stringify({ success: true, data: qrSession }), {
      status: 200,
      headers: { 'Content-Type': 'application/json', ...NO_STORE_HEADERS, ...responseHeaders },
    });
  } catch {
    return new Response(
      JSON.stringify({
        success: false,
        error: {
          code: 'UPSTREAM_ERROR',
          message: 'Failed to generate Kugou QR code.',
        },
      }),
      { status: 502, headers: { 'Content-Type': 'application/json', ...NO_STORE_HEADERS, ...responseHeaders } },
    );
  }
});

// GET /api/kugou/login/check
kugouAuthRoutes.all('/kugou/login/check', async (c) => {
  const request = c.req.raw;
  const url = new URL(request.url);
  const responseHeaders = getStandardResponseHeaders(request, url.pathname);

  if (request.method !== 'GET') {
    return methodNotAllowed(request, ['GET'], responseHeaders, 'Use GET.');
  }

  const limited = rateLimitKugouRequest(request, responseHeaders, 60, 'kugou_check');
  if (limited) return limited;

  const qrcode = url.searchParams.get('qrcode') || '';
  if (!QRCODE_PATTERN.test(qrcode)) {
    return new Response(
      JSON.stringify({
        success: false,
        error: { code: 'INVALID_INPUT', message: 'Missing or invalid qrcode parameter.' },
      }),
      { status: 400, headers: { 'Content-Type': 'application/json', ...NO_STORE_HEADERS, ...responseHeaders } },
    );
  }

  try {
    const statusResult = await checkKugouQrCode(qrcode);
    return new Response(JSON.stringify({ success: true, data: statusResult }), {
      status: 200,
      headers: { 'Content-Type': 'application/json', ...NO_STORE_HEADERS, ...responseHeaders },
    });
  } catch {
    return new Response(
      JSON.stringify({
        success: false,
        error: {
          code: 'UPSTREAM_ERROR',
          message: 'Failed to check Kugou QR status.',
        },
      }),
      { status: 502, headers: { 'Content-Type': 'application/json', ...NO_STORE_HEADERS, ...responseHeaders } },
    );
  }
});

// GET /api/kugou/login/stream
kugouAuthRoutes.all('/kugou/login/stream', (c) => {
  const request = c.req.raw;
  const url = new URL(request.url);
  const responseHeaders = getStandardResponseHeaders(request, url.pathname);

  if (request.method !== 'GET') {
    return methodNotAllowed(request, ['GET'], responseHeaders, 'Use GET.');
  }

  const limited = rateLimitKugouRequest(request, responseHeaders, 10, 'kugou_stream');
  if (limited) return limited;

  return handleKugouLoginStream(request, responseHeaders);
});

// GET /api/kugou/auth/status
kugouAuthRoutes.all('/kugou/auth/status', async (c) => {
  const request = c.req.raw;
  const url = new URL(request.url);
  const responseHeaders = getStandardResponseHeaders(request, url.pathname);

  if (request.method !== 'GET') {
    return methodNotAllowed(request, ['GET'], responseHeaders, 'Use GET.');
  }

  const limited = rateLimitKugouRequest(request, responseHeaders, 30, 'kugou_status');
  if (limited) return limited;

  const auth = extractClientAuth(request);
  const token = auth?.token;
  const userid = auth?.userid;

  if (!token || !userid) {
    return new Response(
      JSON.stringify({
        success: false,
        error: {
          code: 'INVALID_INPUT',
          message: 'Missing Authorization Bearer token or X-Kugou-Userid header.',
        },
      }),
      { status: 400, headers: { 'Content-Type': 'application/json', ...NO_STORE_HEADERS, ...responseHeaders } },
    );
  }

  try {
    await fetchKugouUserPlaylists(token, userid);
    return new Response(
      JSON.stringify({
        success: true,
        data: {
          status: 'valid',
          userid,
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json', ...NO_STORE_HEADERS, ...responseHeaders } },
    );
  } catch (err: unknown) {
    if (err instanceof ProviderError && err.code === 'INVALID_INPUT') {
      return new Response(
        JSON.stringify({
          success: false,
          error: { code: 'INVALID_INPUT', message: err.message },
        }),
        { status: 400, headers: { 'Content-Type': 'application/json', ...NO_STORE_HEADERS, ...responseHeaders } },
      );
    }
    if (
      err instanceof ProviderError &&
      (err.code === 'FORBIDDEN' || (err.details as any)?.authInvalid)
    ) {
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            status: 'invalid',
            message: 'Kugou session expired or rejected by upstream service.',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json', ...NO_STORE_HEADERS, ...responseHeaders } },
      );
    }

    return new Response(
      JSON.stringify({
        success: false,
        error: {
          code: 'UPSTREAM_ERROR',
          message: 'Kugou upstream service temporarily unavailable. Could not verify session status.',
        },
      }),
      { status: 502, headers: { 'Content-Type': 'application/json', ...NO_STORE_HEADERS, ...responseHeaders } },
    );
  }
});

// GET /api/kugou/profile
kugouAuthRoutes.all('/kugou/profile', async (c) => {
  const request = c.req.raw;
  const url = new URL(request.url);
  const responseHeaders = getStandardResponseHeaders(request, url.pathname);

  if (request.method !== 'GET') {
    return methodNotAllowed(request, ['GET'], responseHeaders, 'Use GET.');
  }

  const limited = rateLimitKugouRequest(request, responseHeaders, 30, 'kugou_profile');
  if (limited) return limited;

  const auth = extractClientAuth(request);
  const token = auth?.token;
  const userid = auth?.userid;

  if (!token || !userid) {
    return new Response(
      JSON.stringify({
        success: false,
        error: {
          code: 'INVALID_INPUT',
          message: 'Missing Authorization Bearer token or X-Kugou-Userid header.',
        },
      }),
      { status: 400, headers: { 'Content-Type': 'application/json', ...NO_STORE_HEADERS, ...responseHeaders } },
    );
  }

  try {
    const profile = await fetchKugouUserProfile(token, userid);
    return new Response(
      JSON.stringify({ success: true, data: profile }),
      { status: 200, headers: { 'Content-Type': 'application/json', ...NO_STORE_HEADERS, ...responseHeaders } },
    );
  } catch (err: unknown) {
    if (err instanceof ProviderError && err.code === 'INVALID_INPUT') {
      return new Response(
        JSON.stringify({
          success: false,
          error: { code: 'INVALID_INPUT', message: err.message },
        }),
        { status: 400, headers: { 'Content-Type': 'application/json', ...NO_STORE_HEADERS, ...responseHeaders } },
      );
    }
    if (
      err instanceof ProviderError &&
      (err.code === 'FORBIDDEN' || (err.details as any)?.authInvalid)
    ) {
      return new Response(
        JSON.stringify({
          success: false,
          error: { code: 'FORBIDDEN', message: 'Kugou session expired or rejected by upstream service.' },
        }),
        { status: 401, headers: { 'Content-Type': 'application/json', ...NO_STORE_HEADERS, ...responseHeaders } },
      );
    }
    return new Response(
      JSON.stringify({
        success: false,
        error: {
          code: 'UPSTREAM_ERROR',
          message: 'Kugou user profile is temporarily unavailable.',
        },
      }),
      { status: 502, headers: { 'Content-Type': 'application/json', ...NO_STORE_HEADERS, ...responseHeaders } },
    );
  }
});
