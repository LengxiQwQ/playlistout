import React, { useState, useEffect } from 'react';
import type { ApiError } from '../../api/types';
import { useTranslation } from '../../i18n';
import { StatusAlert } from '../StatusAlert';
import { isKugouAuthError, resolveErrorMessage } from '../../utils/errors';

export interface ParseErrorAlertProps {
  error: ApiError;
  onRetry: () => void;
  retryCount?: number;
  onRetryCountIncrement?: () => void;
  onOpenKugouAuth?: () => void;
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
  const isUpstreamError = error.code === 'UPSTREAM_ERROR' || error.code === 'UPSTREAM_TIMEOUT';
  const isUpstreamOrBusyError =
    isUpstreamError || error.code === 'RATE_LIMITED' || error.code === 'NETWORK_ERROR';

  const errorReason =
    typeof error.details === 'object' && error.details !== null && !Array.isArray(error.details)
      ? (error.details as { reason?: unknown }).reason
      : undefined;
  const isClientInvalidNoise =
    errorReason === 'empty' ||
    errorReason === 'too_long' ||
    errorReason === 'invalid_text' ||
    errorReason === 'non_playlist_url';

  const showFeedback =
    Boolean(onFeedback) &&
    !isClientInvalidNoise &&
    error.code !== 'RATE_LIMITED' &&
    error.code !== 'NETWORK_ERROR' &&
    !isKugouAuth &&
    (!isUpstreamError || retryCount > 0);

  let feedbackNotice = t.errors.feedbackNotice;
  if (isUpstreamError) {
    feedbackNotice =
      retryCount > 0
        ? t.errors.feedbackNoticeUpstreamRetry
        : t.errors.feedbackNoticeUpstreamInitial;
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

  return (
    <StatusAlert
      type="error"
      message={resolveErrorMessage(error, t)}
      onAction={isKugouAuth && onOpenKugouAuth ? onOpenKugouAuth : undefined}
      actionLabel={isKugouAuth && onOpenKugouAuth ? t.errors.kugouAuthAction : undefined}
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
