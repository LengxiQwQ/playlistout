import { PLAYLISTOUT_USER_AGENT } from '../version';
import { isOriginAllowed } from '../cors';
import { checkDualTrackRateLimit, getClientIp } from '../security/rate-limit';
import { recordProductEventV2 } from '../analytics/v2-recorder';
import { getAnalyticsHashSalt, getSessionSigningSecret } from '../env';
import { readBoundedBody } from './event';
import { fetchControlledUpstream, readBoundedResponseJson } from '../providers/outbound-http';

const SOUNDIIZ_ENDPOINT = 'https://soundiiz.com/go/import-playlist';
const SOUNDIIZ_HOSTS: ReadonlySet<string> = new Set(['soundiiz.com']);
const SOUNDIIZ_TIMEOUT_MS = 15_000;
const SOUNDIIZ_MAX_RESPONSE_BYTES = 1024 * 1024;
const SOUNDIIZ_MAX_TRACKS = 200;
const MAX_BODY_BYTES = 256 * 1024;

const ALLOWED_DESTINATIONS = new Set(['spotify', 'apple', 'youtube', 'deezer', 'tidal']);

interface MigrationEnv {
  DB?: D1Database;
  INSIGHTS_ADMIN_TOKEN?: string;
  SESSION_SIGNING_SECRET?: string;
  ANALYTICS_HASH_SALT?: string;
}

interface MigrationTrackInput {
  title?: unknown;
  artist?: unknown;
  artists?: unknown;
  album?: unknown;
  isrc?: unknown;
}

interface MigrationRequestBody {
  title?: unknown;
  description?: unknown;
  destination?: unknown;
  sourcePlatform?: unknown;
  trackCount?: unknown;
  loadedTrackCount?: unknown;
  isPartial?: unknown;
  tracks?: unknown;
}

function jsonResponse(
  body: unknown,
  status: number,
  headers: Record<string, string>,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      ...headers,
      ...extraHeaders,
    },
  });
}

function cleanString(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

function cleanArtists(value: unknown, singleArtist?: unknown): string[] | undefined {
  if (Array.isArray(value)) {
    const artists = value
      .slice(0, 10)
      .map((artist) => cleanString(artist, 200))
      .filter(Boolean);
    if (artists.length > 0) return artists;
  }
  if (typeof singleArtist === 'string' && singleArtist.trim()) {
    const list = singleArtist
      .split(',')
      .map((s) => cleanString(s, 200))
      .filter(Boolean)
      .slice(0, 10);
    if (list.length > 0) return list;
  }
  return undefined;
}

function cleanIsrc(value: unknown): string | undefined {
  const isrc = cleanString(value, 20).replace(/[-\s]/g, '').toUpperCase();
  return /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(isrc) ? isrc : undefined;
}

function isTrustedWebRequest(request: Request): boolean {
  const origin = request.headers.get('Origin');
  if (origin) return isOriginAllowed(origin);

  const referer = request.headers.get('Referer');
  if (!referer) return false;
  try {
    return isOriginAllowed(new URL(referer).origin);
  } catch {
    return false;
  }
}

function validateShareUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value) return null;

  try {
    const url = new URL(value);
    const hostname = url.hostname.toLowerCase();
    const allowedHost = hostname === 'soundiiz.com' || hostname.endsWith('.soundiiz.com');
    if (
      url.protocol !== 'https:' ||
      !allowedHost ||
      !url.pathname.startsWith('/go/import-playlist/')
    ) {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
}

export async function handleSoundiizMigration(
  request: Request,
  env: MigrationEnv,
  responseHeaders: Record<string, string>,
  ctx?: ExecutionContext,
): Promise<Response> {
  if (request.method !== 'POST') {
    return jsonResponse(
      {
        success: false,
        error: { code: 'METHOD_NOT_ALLOWED', message: 'Use POST.' },
      },
      405,
      responseHeaders,
      { Allow: 'POST, OPTIONS' },
    );
  }

  if (!isTrustedWebRequest(request)) {
    return jsonResponse(
      {
        success: false,
        error: { code: 'FORBIDDEN', message: 'This migration endpoint is only available from the Playlist Out web app.' },
      },
      403,
      responseHeaders,
    );
  }

  const clientIp = getClientIp(request);
  const rate = await checkDualTrackRateLimit(
    request,
    clientIp,
    'migration_soundiiz',
    getSessionSigningSecret(env),
  );
  if (!rate.allowed) {
    return jsonResponse(
      {
        success: false,
        error: { code: 'RATE_LIMITED', message: 'Too many migration requests. Please wait a moment and try again.' },
      },
      429,
      responseHeaders,
      { 'Retry-After': String(rate.resetSeconds) },
    );
  }

  const bounded = await readBoundedBody(request, MAX_BODY_BYTES);
  if (!bounded.ok) {
    const isTooLarge = bounded.message.includes('too large');
    return jsonResponse(
      {
        success: false,
        error: {
          code: 'INVALID_INPUT',
          message: isTooLarge ? 'Migration request is too large.' : bounded.message,
        },
      },
      isTooLarge ? 413 : 400,
      responseHeaders,
    );
  }

  let parsedJson: unknown;
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bounded.buffer);
    parsedJson = JSON.parse(text);
  } catch {
    return jsonResponse(
      {
        success: false,
        error: { code: 'INVALID_INPUT', message: 'Invalid JSON body.' },
      },
      400,
      responseHeaders,
    );
  }

  if (!parsedJson || typeof parsedJson !== 'object' || Array.isArray(parsedJson)) {
    return jsonResponse(
      {
        success: false,
        error: { code: 'INVALID_INPUT', message: 'Request body must be a JSON object.' },
      },
      400,
      responseHeaders,
    );
  }

  const body = parsedJson as MigrationRequestBody;

  const title = cleanString(body.title, 200);
  const description = cleanString(body.description, 800);
  const sourcePlatform = cleanString(body.sourcePlatform, 24) || 'all';
  const destination =
    typeof body.destination === 'string' && ALLOWED_DESTINATIONS.has(body.destination)
      ? body.destination
      : undefined;

  if (!title) {
    return jsonResponse(
      {
        success: false,
        error: { code: 'INVALID_INPUT', message: 'Missing playlist title.' },
      },
      400,
      responseHeaders,
    );
  }

  if (!Array.isArray(body.tracks) || body.tracks.length < 1 || body.tracks.length > SOUNDIIZ_MAX_TRACKS) {
    return jsonResponse(
      {
        success: false,
        error: {
          code: 'INVALID_INPUT',
          message: `Soundiiz migration supports between 1 and ${SOUNDIIZ_MAX_TRACKS} tracks.`,
        },
      },
      400,
      responseHeaders,
    );
  }

  const normalizedTracks = (body.tracks as MigrationTrackInput[]).map((track) => {
    const trackTitle = cleanString(track?.title, 300);
    if (!trackTitle) return null;

    const artists = cleanArtists(track?.artists, track?.artist);
    const album = cleanString(track?.album, 300);
    const isrc = cleanIsrc(track?.isrc);

    return {
      title: trackTitle,
      ...(artists ? { artists } : {}),
      ...(album ? { album } : {}),
      ...(isrc ? { isrc } : {}),
    };
  });

  const missingTitleIndex = normalizedTracks.findIndex((track) => track === null);
  if (missingTitleIndex >= 0) {
    return jsonResponse(
      {
        success: false,
        error: {
          code: 'INVALID_INPUT',
          message: `Missing track title at index ${missingTitleIndex}.`,
        },
      },
      400,
      responseHeaders,
    );
  }

  const tracklist = normalizedTracks.filter(
    (track): track is NonNullable<typeof track> => track !== null,
  );

  try {
    const upstreamResponse = await fetchControlledUpstream(
      SOUNDIIZ_ENDPOINT,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': PLAYLISTOUT_USER_AGENT,
        },
        body: JSON.stringify({
          title,
          sourceName: 'Playlist Out',
          sourceLogo: 'https://playlistout.lengxiqwq.com/logo-180.png',
          ...(description ? { description } : {}),
          ...(destination ? { destination } : {}),
          tracklist,
        }),
      },
      {
        allowedHosts: SOUNDIIZ_HOSTS,
        timeoutMs: SOUNDIIZ_TIMEOUT_MS,
        label: 'Soundiiz',
      },
    );

    let upstreamBody: any = null;
    try {
      upstreamBody = await readBoundedResponseJson(
        upstreamResponse,
        'Soundiiz',
        SOUNDIIZ_MAX_RESPONSE_BYTES,
      );
    } catch {
      upstreamBody = null;
    }

    if (!upstreamResponse.ok || upstreamBody?.status !== 'success') {
      return jsonResponse(
        {
          success: false,
          error: {
            code: 'UPSTREAM_ERROR',
            message: cleanString(upstreamBody?.message, 300) || 'Soundiiz could not create the migration page.',
          },
        },
        502,
        responseHeaders,
      );
    }

    const shareUrl = validateShareUrl(upstreamBody?.shareUrl);
    if (!shareUrl) {
      return jsonResponse(
        {
          success: false,
          error: { code: 'UPSTREAM_ERROR', message: 'Soundiiz returned an invalid migration URL.' },
        },
        502,
        responseHeaders,
      );
    }

    const statsTask = recordProductEventV2(env.DB, {
      request,
      type: 'migration',
      platform: sourcePlatform,
      destination: destination || 'other',
      provider: 'soundiiz',
      endpoint: 'migration_soundiiz',
      hashSalt: getAnalyticsHashSalt(env),
    });
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(statsTask);
    } else {
      await statsTask;
    }

    return jsonResponse(
      {
        success: true,
        data: {
          shareUrl,
          nbTracks: Number(upstreamBody?.nbTracks) || tracklist.length,
          expiresAt:
            typeof upstreamBody?.expiresAt === 'number' ? upstreamBody.expiresAt : undefined,
        },
      },
      200,
      responseHeaders,
    );
  } catch (error) {
    console.error('Soundiiz migration request failed:', error);
    return jsonResponse(
      {
        success: false,
        error: { code: 'UPSTREAM_ERROR', message: 'Unable to reach Soundiiz right now.' },
      },
      502,
      responseHeaders,
    );
  }
}
