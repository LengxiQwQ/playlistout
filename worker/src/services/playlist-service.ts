import { checkDurableRateLimit, getClientIp } from '../security/rate-limit';
import { getRequestCost } from '../providers/international/http';
/**
 * Shared Playlist Service
 * Encapsulates single playlist fetching, platform resolution, validation,
 * error handling, and anonymous aggregate telemetry.
 */

import { type Playlist, ProviderError } from '../models/playlist';
import { providerRegistry, type MusicProvider, type SupportedPlatform } from '../providers';
import { extractCleanUrlOrInput } from '../utils/clean-url';
import { isPlainNonPlaylistNoise, isSelfOriginInputUrl } from './input-noise';
import { recordResolveV2 } from '../analytics/v2-recorder';
import {
  classifyInputType,
  classifyResolveFailureCode,
  classifyResolveFailureClass,
  extractResolveFailureReason,
} from '../analytics/dimensions';
import { defaultPlaylistPipeline } from '../pipeline';
import { appleInput } from '../providers/applemusic/input';
import {
  buildPlaylistCacheKey,
  getCachedPlaylist,
  putCachedPlaylist,
} from '../utils/playlist-cache';
import {
  isRetryableFallbackError,
  requestVpsFallbackResolve,
} from '../vps/hub-client';

export interface PlaylistServiceOptions {
  rawInput: string;
  appleNames?: string | null;
  platformParam?: string | null;
  channel?: 'qishui' | 'douyin' | string | null;
  auth?: {
    token?: string;
    userid?: string;
  };
  request?: Request;
  db?: D1Database;
  ctx?: ExecutionContext;
  skipAnalytics?: boolean;
  hashSalt?: string;
}

export interface PlaylistServiceResult {
  playlist: Playlist;
  platform: SupportedPlatform;
}

export async function parsePlaylistService(
  options: PlaylistServiceOptions,
): Promise<PlaylistServiceResult> {
  const { rawInput, platformParam, auth, request, db, ctx } = options;

  // Sample requests (triggered by website example links) are excluded from analytics
  const isSampleRequest = request?.headers.get('x-sample-request') === '1';
  const shouldSkipAnalytics = options.skipAnalytics || isSampleRequest;

  if (!rawInput || rawInput.trim().length === 0) {
    throw new ProviderError('INVALID_INPUT', 'Missing or empty required playlist input.', 400);
  }

  if (rawInput.length > 2048) {
    throw new ProviderError(
      'INVALID_INPUT',
      'Input parameter exceeds maximum allowed length of 2048 characters.',
      400,
    );
  }

  const playlistInput = extractCleanUrlOrInput(rawInput);
  const isNumeric = /^\d{4,20}$/.test(playlistInput.trim());

  let matchedProvider: MusicProvider | null = null;
  let targetPlatform: SupportedPlatform = 'qqmusic';

  if (!isNumeric) {
    matchedProvider = providerRegistry.resolveByInput(playlistInput);
    if (matchedProvider) {
      targetPlatform = matchedProvider.meta.id;
    }
  } else {
    if (platformParam && platformParam !== 'auto') {
      const explicit = providerRegistry.get(platformParam);
      if (explicit) {
        matchedProvider = explicit;
        targetPlatform = explicit.meta.id;
      }
    } else if (playlistInput.trim().length >= 19) {
      matchedProvider = providerRegistry.get('qishui') || null;
      targetPlatform = 'qishui';
    } else {
      matchedProvider = providerRegistry.get('qqmusic') || null;
      targetPlatform = 'qqmusic';
    }
  }

  if (!matchedProvider) {
    throw new ProviderError(
      'UNSUPPORTED_URL',
      'The provided URL is not a supported QQ Music, NetEase Cloud Music, KuGou Music, Qishui Music, Kuwo Music, Migu Music, Spotify, Apple Music, or YouTube Music playlist URL.',
      400,
    );
  }

  // If a specific platform constraint was passed and the input URL belongs to another platform, reject with 400
  if (
    platformParam &&
    platformParam !== 'auto' &&
    !isNumeric &&
    targetPlatform !== platformParam
  ) {
    throw new ProviderError(
      'INVALID_INPUT',
      `Input URL belongs to "${targetPlatform}", which conflicts with specified platform constraint "${platformParam}".`,
      400,
    );
  }

  const appleNames = options.appleNames ?? 'original';
  if (targetPlatform === 'applemusic' && appleNames !== 'original' && appleNames !== 'storefront') {
    throw new ProviderError('INVALID_INPUT', 'appleNames 仅支持 original 或 storefront。', 400);
  }

  const startTime = Date.now();
  const inputType = classifyInputType(playlistInput);

  // Build short-lived Edge Cache key for public, unauthenticated playlists only.
  const hasAuth = Boolean(auth?.token || auth?.userid);
  const appleMeta = targetPlatform === 'applemusic' ? appleInput(playlistInput) : null;
  const canonicalId = appleMeta?.id ?? matchedProvider.extractPlaylistId(playlistInput);
  const cacheKey = buildPlaylistCacheKey({
    platform: targetPlatform,
    canonicalId,
    hasAuth,
    appleNames: targetPlatform === 'applemusic' ? (appleNames as 'original' | 'storefront') : undefined,
    appleStorefront: appleMeta?.country,
    channel: targetPlatform === 'qishui' ? options.channel : undefined,
  });

  if (cacheKey) {
    const cachedPlaylist = await getCachedPlaylist(cacheKey);
    if (cachedPlaylist) {
      const cachedPlatform = (cachedPlaylist.platform as SupportedPlatform) || targetPlatform;
      const latencyMs = Date.now() - startTime;
      if (!shouldSkipAnalytics && ctx && typeof ctx.waitUntil === 'function' && request) {
        ctx.waitUntil(
          recordResolveV2(db, {
            request,
            platform: cachedPlatform,
            outcome: 'success_playlist',
            trackCount: cachedPlaylist.tracks.length,
            upstreamRequestCount: 0,
            latencyMs,
            inputType,
            requestedType: 'playlist',
            requestedPlatform: platformParam || 'auto',
            endpoint: 'playlist',
            hashSalt: options.hashSalt,
          }),
        );
      }
      return { playlist: cachedPlaylist, platform: cachedPlatform };
    }
  }

  // Enforce international upstream D1 rate limit only on Edge Cache misses and forward ctx + hashSalt
  if (request && ['spotify', 'applemusic', 'ytmusic'].includes(targetPlatform)) {
    const limit = await checkDurableRateLimit(
      db,
      getClientIp(request),
      6,
      60,
      'international_playlist',
      ctx,
      options.hashSalt,
    );
    if (!db || !limit.allowed || limit.limiterFailed) {
      throw new ProviderError('RATE_LIMITED', '解析过于频繁或限流服务不可用，请稍后重试。', 429);
    }
  }

  try {
    let playlist: Playlist;
    let actualPlatform: SupportedPlatform = targetPlatform;
    let providerPath: ('primary' | 'fallback') | undefined;

    try {
      playlist = await matchedProvider.fetchPlaylist(playlistInput, {
        channel: options.channel || undefined,
        ...(targetPlatform === 'applemusic' && appleNames === 'storefront' ? { appleNames } : {}),
        token: auth?.token,
        userid: auth?.userid,
      });
      actualPlatform = (playlist.platform as SupportedPlatform) || targetPlatform;
      providerPath = (playlist as any).__providerPath as ('primary' | 'fallback') | undefined;
    } catch (err: unknown) {
      if (
        !platformParam &&
        isNumeric &&
        targetPlatform === 'qqmusic'
      ) {
        const netease = providerRegistry.get('netease');
        if (netease) {
          playlist = await netease.fetchPlaylist(playlistInput);
          actualPlatform = 'netease';
        } else {
          throw err;
        }
      } else if (isRetryableFallbackError(err)) {
        const vpsFallback = await requestVpsFallbackResolve({
          rawInput: playlistInput,
          platform: targetPlatform,
          channel: options.channel || undefined,
          appleNames: targetPlatform === 'applemusic' ? appleNames : undefined,
          auth,
        });
        if (vpsFallback) {
          playlist = vpsFallback.playlist;
          actualPlatform = vpsFallback.platform;
          providerPath = 'fallback';
          (playlist as any).__providerPath = 'fallback';
        } else {
          throw err;
        }
      } else {
        throw err;
      }
    }

    // Enrich and standardize playlist metadata through pipeline
    playlist = await defaultPlaylistPipeline.execute({
      playlist,
      platform: actualPlatform,
    });

    // Only cache complete, full public playlists (never errors, partial, preview, or authenticated data).
    const writeCacheKey = actualPlatform === targetPlatform
      ? cacheKey
      : buildPlaylistCacheKey({
          platform: actualPlatform,
          canonicalId: playlist.id,
          hasAuth,
        });
    if (writeCacheKey) {
      const writePromise = putCachedPlaylist(writeCacheKey, playlist);
      if (ctx && typeof ctx.waitUntil === 'function') {
        ctx.waitUntil(writePromise);
      } else {
        await writePromise;
      }
    }

    const latencyMs = Date.now() - startTime;

    // Best-effort anonymous statistics recording (success)
    if (!shouldSkipAnalytics && ctx && typeof ctx.waitUntil === 'function' && request) {
      ctx.waitUntil(
        recordResolveV2(db, {
          request,
          platform: actualPlatform,
          outcome: 'success_playlist',
          trackCount: playlist.tracks.length,
          upstreamRequestCount: getRequestCost(playlist),
          latencyMs,
          inputType,
          requestedType: 'playlist',
          requestedPlatform: platformParam || 'auto',
          providerFailurePath: providerPath,
          endpoint: 'playlist',
          hashSalt: options.hashSalt,
        }),
      );
    }

    return { playlist, platform: actualPlatform };
  } catch (err: unknown) {
    const latencyMs = Date.now() - startTime;
    const rawErrorCode = err instanceof ProviderError ? err.code : 'INTERNAL_ERROR';
    const failureCode = classifyResolveFailureCode(rawErrorCode);
    const failureReason = extractResolveFailureReason(err);
    const failureClass = classifyResolveFailureClass(failureCode);

    // Best-effort anonymous statistics recording (failure)
    const isUnattributedNoise =
      (!platformParam || platformParam === 'auto') &&
      (rawErrorCode === 'UNSUPPORTED_URL' || rawErrorCode === 'INVALID_INPUT') &&
      (isPlainNonPlaylistNoise(rawInput) || isSelfOriginInputUrl(rawInput));

    if (!shouldSkipAnalytics && !isUnattributedNoise && ctx && typeof ctx.waitUntil === 'function' && request) {
      ctx.waitUntil(
        recordResolveV2(db, {
          request,
          platform: targetPlatform,
          outcome: 'failure',
          latencyMs,
          inputType,
          requestedType: 'playlist',
          requestedPlatform: platformParam || 'auto',
          failureCode,
          failureReason,
          failureClass,
          failureStage: 'playlist_resolution',
          endpoint: 'playlist',
          hashSalt: options.hashSalt,
        }),
      );
    }

    throw err;
  }
}
