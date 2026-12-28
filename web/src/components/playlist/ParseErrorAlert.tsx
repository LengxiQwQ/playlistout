import React, { useState, useEffect } from 'react';
import type { ApiError } from '../../api/types';
import { type PlatformId, isSupportedPlatform } from '../../constants/platforms';
import { useTranslation } from '../../i18n';
import { StatusAlert } from '../StatusAlert';
import { isKugouAuthError, resolveErrorMessage } from '../../utils/errors';

export interface ParseErrorAlertProps {
  error: ApiError;
  onRetry: () => void;
  retryCount?: number;
  onRetryCountIncrement?: () => void;
  onOpenKugouAuth?: () => void;
  onLookupUser?: (userId: string, platform: PlatformId) => void;
  onReturnToBatch?: () => void;
  onFeedback?: () => void;
  feedbackSubmitted?: boolean;
}

/**
 * Unified error alert for playlist parsing failures (used by SearchNote, ResultPaper,
 * and UserPlaylistsPaper). Handles i18n error mapping, KuGou auth prompt,
 * 429 retry-after countdown, and optional return-to-collection action.
 */
export const ParseErrorAlert: React.FC<ParseErrorAlertProps> = ({
  error,
  onRetry,
  retryCount = 0,
  onRetryCountIncrement,
  onOpenKugouAuth,
  onLookupUser,
  onReturnToBatch,
  onFeedback,
  feedbackSubmitted = false,
}) => {
  const { t, format } = useTranslation();

  const initialCooldown =
    error.code === 'RATE_LIMITED' ? Math.max(1, Math.ceil(error.retryAfter ?? 5)) : 0;
  const [countdown, setCountdown] = useState<number>(initialCooldown);

  useEffect(() => {
    setCountdown(
      error.code === 'RATE_LIMITED' ? Math.max(1, Math.ceil(error.retryAfter ?? 5)) : 0,
    );
  }, [error]);

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = window.setInterval(() => {
      setCountdown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [countdown > 0]);

  const isKugouAuth = isKugouAuthError(error);
  const errorDetails =
    typeof error.details === 'object' && error.details !== null && !Array.isArray(error.details)
      ? (error.details as { reason?: unknown; platform?: unknown; fallbackUserId?: unknown })
      : undefined;
  const errorReason = errorDetails?.reason;
  const isUpstreamError = error.code === 'UPSTREAM_ERROR' || error.code === 'UPSTREAM_TIMEOUT';
  const isUpstreamOrBusyError =
    isUpstreamError ||
    error.code === 'RATE_LIMITED' ||
    error.code === 'NETWORK_ERROR' ||
    errorReason === 'upstream_risk_control';

  const fallbackUserId =
    errorReason === 'missing_playlist_id' && typeof errorDetails?.fallbackUserId === 'string'
      ? errorDetails.fallbackUserId.trim()
      : '';
  const fallbackPlatform: PlatformId = isSupportedPlatform(
    typeof errorDetails?.platform === 'string' ? errorDetails.platform : undefined,
  )
    ? (errorDetails!.platform as PlatformId)
    : 'qqmusic';

  const isClientInvalidNoise =
    errorReason === 'empty' ||
    errorReason === 'too_long' ||
    errorReason === 'invalid_text' ||
    errorReason === 'non_playlist_url' ||
    errorReason === 'missing_playlist_id';

  const showFeedback =
    Boolean(onFeedback) &&
    !isClientInvalidNoise &&
    error.code !== 'RATE_LIMITED' &&
    error.code !== 'NETWORK_ERROR' &&
    !isKugouAuth &&
    (!isUpstreamError || retryCount > 0);

  let feedbackNotice: string | undefined;
  if (showFeedback) {
    feedbackNotice = isUpstreamError
      ? t.errors.feedbackNoticeUpstreamRetry
      : t.errors.feedbackNotice;
  } else if (isUpstreamError && Boolean(onFeedback)) {
    feedbackNotice = t.errors.feedbackNoticeUpstreamInitial;
  }

  const isRateLimitedWaiting = error.code === 'RATE_LIMITED' && countdown > 0;
  const retryLabel = isRateLimitedWaiting
    ? format(t.errors.rateLimitedCountdown, { seconds: countdown })
    : isUpstreamError
    ? t.errors.retryUpstream
    : t.errors.retry;

  const handleRetryClick = () => {
    if (isRateLimitedWaiting) return;
    onRetryCountIncrement?.();
    onRetry();
  };

  const hasLookupUserFallback = Boolean(fallbackUserId && onLookupUser);
  const actionHandler =
    isKugouAuth && onOpenKugouAuth
      ? onOpenKugouAuth
      : hasLookupUserFallback
      ? () => onLookupUser!(fallbackUserId, fallbackPlatform)
      : undefined;
  const actionText =
    isKugouAuth && onOpenKugouAuth
      ? t.errors.kugouAuthAction
      : hasLookupUserFallback
      ? t.errors.lookupUserPlaylistsAction
      : undefined;

  return (
    <StatusAlert
      type="error"
      message={resolveErrorMessage(error, t)}
      onAction={actionHandler}
      actionLabel={actionText}
      onRetry={isKugouAuth && onOpenKugouAuth ? undefined : handleRetryClick}
      retryLabel={retryLabel}
      retryDisabled={isRateLimitedWaiting}
      secondaryAction={
        onReturnToBatch
          ? { label: t.userPlaylists.returnToCollection, onClick: onReturnToBatch }
          : undefined
      }
      onFeedback={showFeedback ? onFeedback : undefined}
      feedbackLabel={t.errors.feedbackButton}
      feedbackSubmittedLabel={t.errors.feedbackSubmitted}
      feedbackNotice={feedbackNotice}
      feedbackSubmitted={feedbackSubmitted}
      desktopCliHint={
        isUpstreamOrBusyError && !isKugouAuth
          ? {
              prefix: t.errors.desktopCliPrefix,
              linkText: t.errors.desktopCliLinkText,
              suffix: t.errors.desktopCliSuffix,
              url: 'https://github.com/LengxiQwQ/playlistout/releases/latest',
            }
          : undefined
      }
    />
  );
};
