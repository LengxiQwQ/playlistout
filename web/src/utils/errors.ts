import type { ApiError } from '../api/types';
import type { Translations } from '../i18n';

interface ErrorDetailsLike {
  authRequired?: unknown;
  platform?: unknown;
  reason?: unknown;
  fallbackUserId?: unknown;
}

function getErrorDetails(error: ApiError): ErrorDetailsLike | null {
  if (typeof error.details === 'object' && error.details !== null && !Array.isArray(error.details)) {
    return error.details as ErrorDetailsLike;
  }
  return null;
}

/**
 * Returns true when an API error indicates that KuGou QR authorization is required.
 * Avoids misclassifying non-auth KuGou errors (e.g. not found, upstream error,
 * missing_playlist_id, private_playlist) purely from `details.platform === 'kugou'`.
 */
export function isKugouAuthError(error: ApiError): boolean {
  const details = getErrorDetails(error);
  if (details?.authRequired === true) {
    return true;
  }
  if (details?.reason === 'auth_required' || details?.reason === 'auth_invalid') {
    return true;
  }

  const message = error.message ?? '';
  const msgLower = message.toLowerCase();
  const isKugouContext =
    details?.platform === 'kugou' ||
    msgLower.includes('kugou') ||
    message.includes('酷狗');

  if (!isKugouContext) {
    return false;
  }

  const hasAuthKeyword =
    msgLower.includes('authorization') ||
    msgLower.includes('token') ||
    msgLower.includes('qr login') ||
    msgLower.includes('auth') ||
    msgLower.includes('session') ||
    message.includes('扫码') ||
    message.includes('登录');

  if (error.code === 'FORBIDDEN' && details?.reason !== 'private_playlist' && hasAuthKeyword) {
    return true;
  }

  if (error.code === 'INVALID_INPUT' && hasAuthKeyword) {
    return true;
  }

  return false;
}

/**
 * Resolves a localized, user-friendly error message from a structured `ApiError`.
 * Falls back to `error.message` only when the error code is unknown.
 */
export function resolveErrorMessage(error: ApiError, t: Translations): string {
  if (isKugouAuthError(error)) {
    return t.errors.kugouAuthRequired;
  }

  const details = getErrorDetails(error);

  switch (error.code) {
    case 'INVALID_INPUT':
      if (details?.reason === 'too_long') {
        return t.errors.inputTooLong;
      }
      if (details?.reason === 'missing_playlist_id') {
        return t.errors.missingPlaylistId;
      }
      if (details?.reason === 'non_playlist_url' && error.message) {
        return error.message;
      }
      return t.errors.invalidInput;
    case 'UNSUPPORTED_URL':
      if (details?.reason === 'non_playlist_url' && error.message) {
        return error.message;
      }
      return t.errors.unsupportedUrl;
    case 'PLAYLIST_NOT_FOUND':
      return t.errors.playlistNotFound;
    case 'USER_NOT_FOUND':
      return t.errors.userNotFound;
    case 'INCOMPLETE_PLAYLIST':
      return t.errors.incompletePlaylist;
    case 'UPSTREAM_TIMEOUT':
      return t.errors.upstreamTimeout;
    case 'UPSTREAM_ERROR':
      if (details?.reason === 'upstream_risk_control') {
        return t.errors.upstreamRiskControl;
      }
      return t.errors.upstreamError;
    case 'RATE_LIMITED':
      if (details?.reason === 'upstream_risk_control') {
        return t.errors.upstreamRiskControl;
      }
      return t.errors.rateLimited;
    case 'NETWORK_ERROR':
      return t.errors.networkError;
    case 'INTERNAL_ERROR':
      return t.errors.internalError;
    case 'METHOD_NOT_ALLOWED':
      return t.errors.methodNotAllowed;
    case 'FORBIDDEN':
      if (details?.reason === 'private_playlist') {
        return t.errors.privatePlaylist;
      }
      return t.errors.forbidden;
    default:
      return error.message || t.errors.genericError;
  }
}
