import React from 'react';
import { Sticker } from './ui/Sticker';

export interface StatusAlertProps {
  type: 'error' | 'info';
  message: string;
  code?: string;
  onRetry?: () => void;
  title?: string;
  retryLabel?: string;
  onAction?: () => void;
  actionLabel?: string;
  onFeedback?: () => void;
  feedbackLabel?: string;
  feedbackSubmittedLabel?: string;
  feedbackNotice?: string;
  feedbackSubmitted?: boolean;
  desktopCliHint?: {
    prefix: string;
    linkText: string;
    suffix: string;
    url?: string;
  };
}

export const StatusAlert: React.FC<StatusAlertProps> = ({
  type,
  message,
  onRetry,
  onAction,
  actionLabel,
  onFeedback,
  feedbackLabel = '一键反馈',
  feedbackSubmittedLabel = '已反馈 ✓',
  feedbackNotice,
  feedbackSubmitted = false,
  retryLabel = '重试',
  desktopCliHint,
}) => {
  const isError = type === 'error';
  const hasActions = onRetry || onFeedback || Boolean(onAction && actionLabel);

  return (
    <div
      className={`status-alert status-alert-${type} hand-drawn-border-alt shadow-cutout-sm`}
      role="alert"
      data-testid={`status-alert-${type}`}
      style={{
        backgroundColor: isError ? 'var(--tint-error-bg)' : 'var(--tint-sky-bg)',
        padding: '1rem 1.25rem',
        marginTop: '1.25rem',
        ['--rot' as any]: '-0.5deg',
        position: 'relative',
      }}
    >
      {/* Row 1: icon + message */}
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem' }}>
        <span style={{ fontSize: '1.25rem', lineHeight: 1.4, flexShrink: 0 }} aria-hidden="true">
          {isError ? '⚠️' : 'ℹ️'}
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <p
            className="alert-message font-handwriting"
            style={{
              fontSize: '1.15rem',
              color: 'var(--text)',
              lineHeight: 1.4,
              margin: 0,
            }}
          >
            {message}
          </p>

          {desktopCliHint && (
            <div
              className="alert-cli-hint font-handwriting"
              style={{
                marginTop: '0.5rem',
                fontSize: '0.95rem',
                color: 'var(--text-muted)',
                lineHeight: 1.4,
              }}
            >
              {desktopCliHint.prefix}
              <a
                href={desktopCliHint.url || 'https://github.com/LengxiQwQ/playlistout/releases/latest'}
                target="_blank"
                rel="noopener noreferrer"
                className="alert-cli-link"
                style={{
                  color: 'var(--text)',
                  fontWeight: 700,
                  textDecoration: 'underline',
                }}
              >
                {desktopCliHint.linkText}
              </a>
              {desktopCliHint.suffix}
            </div>
          )}
        </div>
      </div>

      {/* Bottom action bar */}
      {hasActions && (
        <div
          style={{
            paddingTop: '0.75rem',
            marginTop: '0.75rem',
            borderTop: '1px dashed var(--line)',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: '0.5rem 0.75rem',
          }}
        >
          {feedbackNotice && (
            <span
              className="font-handwriting"
              style={{
                flex: '1 1 0',
                minWidth: 0,
                fontSize: '0.82rem',
                color: 'var(--text-muted)',
                lineHeight: 1.5,
              }}
            >
              {feedbackNotice}
            </span>
          )}
          <span className="status-alert-actions" style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', flexShrink: 0 }}>
            {onAction && actionLabel && (
              <Sticker
                type="button"
                color="blue"
                rotateDeg={-0.6}
                onClick={onAction}
                className="btn-action font-handwriting"
                style={{
                  backgroundColor: 'var(--accent-sky)',
                  color: 'var(--text-on-accent)',
                  padding: '0.35rem 1rem',
                  fontSize: '1.05rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                  border: 'none',
                }}
              >
                {actionLabel}
              </Sticker>
            )}
            {onRetry && (
              <Sticker
                type="button"
                color="white"
                rotateDeg={0.5}
                onClick={onRetry}
                className="btn-retry font-handwriting"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  padding: '0.35rem 1rem',
                  fontSize: '1.05rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                {retryLabel}
              </Sticker>
            )}
            {onFeedback && (
              <Sticker
                type="button"
                color="green"
                rotateDeg={-0.5}
                onClick={onFeedback}
                disabled={feedbackSubmitted}
                className="btn-feedback font-handwriting"
                style={{
                  backgroundColor: feedbackSubmitted ? 'var(--status-normal-border)' : 'var(--status-normal-bg)',
                  padding: '0.35rem 1rem',
                  fontSize: '1rem',
                  fontWeight: 700,
                  cursor: feedbackSubmitted ? 'not-allowed' : 'pointer',
                  whiteSpace: 'nowrap',
                  border: '1px solid var(--status-normal-border)',
                  color: 'var(--status-normal-text)',
                }}
              >
                {feedbackSubmitted ? feedbackSubmittedLabel : feedbackLabel}
              </Sticker>
            )}
          </span>
        </div>
      )}
    </div>
  );
};
