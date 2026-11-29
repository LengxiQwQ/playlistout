import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { StatusAlert } from './StatusAlert';

describe('StatusAlert', () => {
  it('renders action, retry, and feedback buttons with interactive Sticker hitbox structure', () => {
    const onAction = vi.fn();
    const onRetry = vi.fn();
    const onFeedback = vi.fn();

    render(
      <StatusAlert
        type="error"
        title="平台响应超时"
        message="上游服务超时，请稍后重试"
        onAction={onAction}
        actionLabel="立即扫码连接"
        onRetry={onRetry}
        retryLabel="🔄 点击重试"
        onFeedback={onFeedback}
        feedbackLabel="一键反馈"
      />,
    );

    const actionBtn = screen.getByRole('button', { name: '立即扫码连接' });
    const retryBtn = screen.getByRole('button', { name: '🔄 点击重试' });
    const feedbackBtn = screen.getByRole('button', { name: '一键反馈' });

    for (const [btn, expectedClass] of [
      [actionBtn, 'btn-action'],
      [retryBtn, 'btn-retry'],
      [feedbackBtn, 'btn-feedback'],
    ] as const) {
      expect(btn).toHaveClass('ui-hitbox', 'sticker-hitbox', expectedClass);
      const face = btn.querySelector('.ui-face.sticker-face.sticker');
      expect(face).toBeInTheDocument();
    }

    fireEvent.click(actionBtn);
    fireEvent.click(retryBtn);
    fireEvent.click(feedbackBtn);

    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(onFeedback).toHaveBeenCalledTimes(1);
  });

  it('disables the feedback Sticker cleanly after submission', () => {
    const onFeedback = vi.fn();

    render(
      <StatusAlert
        type="error"
        message="请求超时"
        onFeedback={onFeedback}
        feedbackLabel="一键反馈"
        feedbackSubmittedLabel="已反馈 ✓"
        feedbackSubmitted={true}
      />,
    );

    const feedbackBtn = screen.getByRole('button', { name: '已反馈 ✓' });
    expect(feedbackBtn).toBeDisabled();
    expect(feedbackBtn).toHaveClass('ui-hitbox', 'sticker-hitbox', 'btn-feedback');
    fireEvent.click(feedbackBtn);
    expect(onFeedback).not.toHaveBeenCalled();
  });
});
