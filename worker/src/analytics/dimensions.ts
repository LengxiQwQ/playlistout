/**
 * Analytics Dimension Classifiers
 *
 * Pure functions to classify request properties into aggregate dimension values.
 * No side effects, no data persistence, no privacy-sensitive data handling.
 */

import {
  RESOLVE_FAILURE_REASONS,
  type InputType,
  type PlaylistSizeBucket,
  type LatencyBucket,
  type ErrorCategory,
  type ResolveFailureCode,
  type ResolveFailureClass,
  type ResolveFailureReason,
  type ResolveFailureStage,
  type ResolveRequestedType,
  type ResolveRequestedPlatform,
  type AnalyticsPlatform,
  type ProviderFailurePath,
} from './types';
import { ProviderError } from '../models/playlist';
import { isSupportedPlatform } from '../providers/platforms';

/**
 * Classifies the user's input into a coarse input-type category.
 * PRIVACY: The raw input URL/ID is NOT stored — only the classification.
 */
export function classifyInputType(input: string): InputType {
  if (!input) return 'other';
  const trimmed = input.trim();

  // Raw numeric playlist ID
  if (/^\d{5,18}$/.test(trimmed)) {
    return 'raw_id';
  }

  // Mobile share links
  if (
    /i\d*\.y\.qq\.com/i.test(trimmed) ||
    /details\/playlist/i.test(trimmed) ||
    /taoge\.html/i.test(trimmed) ||
    /detail\/taoge/i.test(trimmed) ||
    /fcgi-bin\/u/i.test(trimmed) ||
    /163cn\.tv/i.test(trimmed) ||
    /y\.music\.163\.com/i.test(trimmed) ||
    /m\.kugou\.com/i.test(trimmed) ||
    /t\d?\.kugou\.com/i.test(trimmed) ||
    /(?:qishui\.douyin\.com|(?:[a-zA-Z0-9-]+\.)*qishui\.com)\/s\//i.test(trimmed) ||
    /m\.kuwo\.cn/i.test(trimmed) ||
    /(?:^|[^a-zA-Z0-9])c\.migu\.cn/i.test(trimmed) ||
    /h5\.nf\.migu\.cn/i.test(trimmed)
  ) {
    return 'mobile_share_link';
  }

  // Standard web URLs
  if (
    /y\.qq\.com/i.test(trimmed) ||
    /music\.163\.com/i.test(trimmed) ||
    /kugou\.com/i.test(trimmed) ||
    /qishui\.douyin\.com/i.test(trimmed) ||
    /music\.douyin\.com/i.test(trimmed) ||
    /kuwo\.cn/i.test(trimmed) ||
    /migu\.cn/i.test(trimmed) ||
    /https:\/\/(?:open\.spotify\.com|music\.apple\.com|music\.youtube\.com)\//i.test(trimmed) ||
    /https:\/\/(?:www\.)?youtube\.com\/playlist/i.test(trimmed)
  ) {
    return 'web_url';
  }

  return 'other';
}

/**
 * Classifies a track count into a size bucket for aggregate analysis.
 */
export function classifyPlaylistSize(trackCount: number | undefined): PlaylistSizeBucket | null {
  if (trackCount === undefined || trackCount === null || trackCount < 0) return null;
  if (trackCount <= 50) return '1-50';
  if (trackCount <= 200) return '51-200';
  if (trackCount <= 500) return '201-500';
  if (trackCount <= 1000) return '501-1000';
  return '1000+';
}

/**
 * Classifies request latency (in milliseconds) into a coarse bucket.
 */
export function classifyLatency(ms: number | undefined): LatencyBucket | null {
  if (ms === undefined || ms === null || ms < 0) return null;
  if (ms < 500) return '<500ms';
  if (ms < 1000) return '500-1000ms';
  if (ms < 3000) return '1-3s';
  if (ms < 5000) return '3-5s';
  return '5s+';
}

/**
 * Classifies an error code into a stable analytics error category.
 * Maps ProviderError codes and general error patterns to fixed categories.
 *
 * NOTE (R7): PARSE_ERROR is mapped to 'error_upstream' as upstream response
 * formatting breakages belong to upstream operational errors, not user validation.
 */
export function classifyErrorCategory(errorCode: string | undefined): ErrorCategory {
  if (!errorCode) return 'error_internal';

  switch (errorCode) {
    case 'UPSTREAM_ERROR':
    case 'UPSTREAM_TIMEOUT':
    case 'INCOMPLETE_PLAYLIST':
    case 'PLAYLIST_NOT_FOUND':
    case 'PARSE_ERROR':
      return errorCode === 'UPSTREAM_TIMEOUT' ? 'error_timeout' : 'error_upstream';

    case 'INVALID_INPUT':
    case 'UNSUPPORTED_URL':
      return 'error_validation';

    case 'RATE_LIMITED':
      return 'error_rate_limit';

    default:
      return 'error_internal';
  }
}

// ── R7 Resolve Failure Telemetry Classifiers ──

/**
 * Normalizes an API error code into a bounded lowercase resolve failure token.
 * Unknown codes safely default to 'internal_error'.
 */
export function classifyResolveFailureCode(errorCode: string | undefined): ResolveFailureCode {
  if (!errorCode) return 'internal_error';
  const clean = errorCode.trim().toLowerCase();
  switch (clean) {
    case 'invalid_input':
      return 'invalid_input';
    case 'unsupported_url':
      return 'unsupported_url';
    case 'unsupported_platform':
      return 'unsupported_platform';
    case 'playlist_not_found':
      return 'playlist_not_found';
    case 'user_not_found':
      return 'user_not_found';
    case 'upstream_error':
      return 'upstream_error';
    case 'upstream_timeout':
      return 'upstream_timeout';
    case 'incomplete_playlist':
      return 'incomplete_playlist';
    case 'parse_error':
      return 'parse_error';
    case 'forbidden':
      return 'forbidden';
    case 'rate_limited':
      return 'rate_limited';
    case 'ambiguous_input':
      return 'ambiguous_input';
    case 'internal_error':
      return 'internal_error';
    default:
      return 'internal_error';
  }
}

/**
 * Classifies a resolve failure code into a high-level stable failure class.
 */
export function classifyResolveFailureClass(
  codeOrClass: ResolveFailureCode | string | undefined,
): ResolveFailureClass {
  const code = classifyResolveFailureCode(codeOrClass);
  switch (code) {
    case 'invalid_input':
    case 'unsupported_url':
    case 'unsupported_platform':
      return 'input';
    case 'playlist_not_found':
    case 'user_not_found':
      return 'not_found';
    case 'ambiguous_input':
      return 'ambiguous';
    case 'forbidden':
      return 'auth';
    case 'upstream_error':
      return 'upstream';
    case 'upstream_timeout':
      return 'timeout';
    case 'incomplete_playlist':
      return 'incomplete';
    case 'parse_error':
      return 'parse';
    case 'rate_limited':
      return 'upstream';
    case 'internal_error':
    default:
      return 'internal';
  }
}

/**
 * Normalizes user-specified 'type' parameter into bounded enum.
 * Invalid values normalize to 'unknown' rather than leaking.
 */
export function classifyResolveRequestedType(
  rawType: string | null | undefined,
): ResolveRequestedType {
  if (!rawType) return 'auto';
  const clean = rawType.trim().toLowerCase();
  if (clean === 'playlist') return 'playlist';
  if (clean === 'user' || clean === 'user_playlists') return 'user';
  if (clean === 'auto') return 'auto';
  return 'unknown';
}

/**
 * Normalizes user-specified 'platform' parameter into bounded enum.
 * Invalid values normalize to 'unknown' rather than leaking.
 */
export function classifyResolveRequestedPlatform(
  rawPlatform: string | null | undefined,
): ResolveRequestedPlatform {
  if (!rawPlatform) return 'auto';
  const clean = rawPlatform.trim().toLowerCase();
  if (clean === 'auto') return 'auto';
  if (isSupportedPlatform(clean)) {
    return clean;
  }
  return 'unknown';
}

/**
 * Normalizes internal analytics platform into bounded enum.
 */
export function classifyAnalyticsPlatform(
  platform: string | null | undefined,
): AnalyticsPlatform {
  if (!platform) return 'unknown';
  const clean = platform.trim().toLowerCase();
  if (isSupportedPlatform(clean)) {
    return clean;
  }
  return 'unknown';
}

/**
 * Normalizes provider failure path metadata into bounded enum.
 */
export function classifyProviderFailurePath(
  path: string | undefined,
): ProviderFailurePath {
  if (!path) return 'not_applicable';
  const clean = path.trim().toLowerCase();
  if (clean === 'primary' || clean === 'fallback' || clean === 'both' || clean === 'not_applicable') {
    return clean as ProviderFailurePath;
  }
  return 'unknown';
}

/**
 * Normalizes a resolve failure stage into a strictly bounded enum value.
 * Unrecognized or invalid stage names safely fall back to 'finalization'.
 */
export function classifyResolveFailureStage(
  rawStage: string | null | undefined,
): ResolveFailureStage {
  if (!rawStage) return 'finalization';
  const clean = rawStage.trim().toLowerCase();
  switch (clean) {
    case 'input_validation':
    case 'routing':
    case 'short_link_resolution':
    case 'playlist_resolution':
    case 'user_resolution':
    case 'disambiguation_probe':
    case 'provider_fetch':
    case 'finalization':
      return clean;
    default:
      return 'finalization';
  }
}

/**
 * Normalizes a failure sub-reason into a strictly bounded enum value.
 * Returns undefined for absent or unrecognized tokens so unlisted strings never pollute D1.
 */
export function classifyResolveFailureReason(rawReason: unknown): ResolveFailureReason | undefined {
  if (typeof rawReason !== 'string') return undefined;
  const clean = rawReason.trim().toLowerCase();
  if ((RESOLVE_FAILURE_REASONS as readonly string[]).includes(clean)) {
    return clean as ResolveFailureReason;
  }
  return undefined;
}

/**
 * Extracts and bounds the structured failure reason from a thrown ProviderError.
 */
export function extractResolveFailureReason(err: unknown): ResolveFailureReason | undefined {
  if (!(err instanceof ProviderError)) return undefined;
  if (typeof err.details !== 'object' || err.details === null) return undefined;
  return classifyResolveFailureReason((err.details as Record<string, unknown>).reason);
}

