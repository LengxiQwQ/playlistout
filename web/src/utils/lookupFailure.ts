import type { ApiError, ApiResponse } from '../api/types';

/**
 * Error codes meaning "this ID does not exist / is not valid on this platform".
 * Only when every failed lookup falls into this class may the UI say "not found".
 */
const NOT_FOUND_CLASS_CODES = new Set<string>([
  'PLAYLIST_NOT_FOUND',
  'USER_NOT_FOUND',
  'INVALID_INPUT',
  'UNSUPPORTED_URL',
  'UNSUPPORTED_PLATFORM',
]);

const NETWORK_FAILURE: ApiError = {
  code: 'NETWORK_ERROR',
  message: '网络连接异常，请检查网络后重试。',
};

function retryAfterOf(error: ApiError): number {
  const value = (error as ApiError & { retryAfter?: unknown }).retryAfter;
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function isTransientCode(code: string): boolean {
  return code === 'NETWORK_ERROR' || code.startsWith('UPSTREAM_');
}

export function isNotFoundClassError(error: ApiError): boolean {
  return NOT_FOUND_CLASS_CODES.has(error.code);
}

/**
 * Picks the most actionable error after every candidate lookup has failed.
 *
 * Priority: `RATE_LIMITED` (keeps the longest `retryAfter`) > `UPSTREAM_*` / `NETWORK_ERROR`
 * > any other non-"not found" error > `notFoundError`.
 *
 * `null` entries are lookups that threw unexpectedly (aborts must be filtered out by the
 * caller beforehand); they count as network failures. Successful-but-empty responses
 * count as "not found".
 */
export function pickLookupFailure(
  results: ReadonlyArray<ApiResponse<unknown> | null>,
  notFoundError: ApiError,
): ApiError {
  const errors: ApiError[] = [];
  for (const res of results) {
    if (res === null) {
      errors.push(NETWORK_FAILURE);
    } else if (!res.success) {
      errors.push(res.error);
    }
  }

  const rateLimited = errors.filter((e) => e.code === 'RATE_LIMITED');
  if (rateLimited.length > 0) {
    return rateLimited.reduce((best, e) => (retryAfterOf(e) > retryAfterOf(best) ? e : best));
  }

  const transient = errors.find((e) => isTransientCode(e.code));
  if (transient) return transient;

  const other = errors.find((e) => !isNotFoundClassError(e));
  if (other) return other;

  return notFoundError;
}
