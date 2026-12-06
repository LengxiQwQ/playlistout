import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { SearchNote } from './SearchNote';
import { LanguageProvider } from '../../i18n';
import * as apiClient from '../../api/client';

describe('SearchNote Component (Phase 4)', () => {
  it('renders input, parse button, samples, and platform indicators', () => {
    const handleInputChange = vi.fn();
    const handleParse = vi.fn();
    const handleClear = vi.fn();
    const handleSelectSample = vi.fn();

    render(
      <LanguageProvider defaultLanguage="zh-CN">
        <SearchNote
          inputUrl="https://y.qq.com/n/ryqq/playlist/9044196528"
          onInputChange={handleInputChange}
          onClear={handleClear}
          onParse={handleParse}
          isLoading={false}
          error={null}
          onRetry={vi.fn()}
          onSelectSample={handleSelectSample}
        />
      </LanguageProvider>,
    );

    expect(screen.getByText('在这里粘贴歌单链接 ↓')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '解析' })).toBeEnabled();
    expect(screen.getByText('跨平台公开歌单解析')).toBeInTheDocument();
    expect(screen.getByText('QQ 音乐')).toBeInTheDocument();
    expect(screen.getByText('网易云音乐')).toBeInTheDocument();
    expect(screen.getByText('酷狗音乐（未登录）')).toBeInTheDocument();
    expect(screen.getByText('酷我音乐')).toBeInTheDocument();
    expect(screen.getByText('咪咕音乐')).toBeInTheDocument();

    // Click sample
    const sampleQQ = screen.getByText('QQ音乐批量');
    fireEvent.click(sampleQQ);
    expect(handleSelectSample).toHaveBeenCalledWith('3197635836', 'qqmusic', 'user');

    const sampleKuwo = screen.getByText('酷我音乐示例');
    fireEvent.click(sampleKuwo);
    expect(handleSelectSample).toHaveBeenCalledWith(
      'https://m.kuwo.cn/newh5app/playlist_detail/2311665489',
      'kuwo',
      'playlist',
    );

    const sampleMigu = screen.getByText('咪咕音乐示例');
    fireEvent.click(sampleMigu);
    expect(handleSelectSample).toHaveBeenCalledWith(
      'https://c.migu.cn/0mp9YM',
      'migu',
      'playlist',
    );

    // Click parse
    const parseBtn = screen.getByRole('button', { name: '解析' });
    fireEvent.click(parseBtn);
    expect(handleParse).toHaveBeenCalled();
  });

  it('renders loading note when isLoading is true', () => {
    render(
      <LanguageProvider defaultLanguage="zh-CN">
        <SearchNote
          inputUrl=""
          onInputChange={vi.fn()}
          onClear={vi.fn()}
          onParse={vi.fn()}
          isLoading={true}
          error={null}
          onRetry={vi.fn()}
          onSelectSample={vi.fn()}
        />
      </LanguageProvider>,
    );

    expect(screen.getByTestId('loading-indicator')).toBeInTheDocument();
    expect(screen.getByText(/正在/)).toBeInTheDocument();
  });

  it('renders error paper note and allows retry when error is provided', () => {
    const handleRetry = vi.fn();
    render(
      <LanguageProvider defaultLanguage="zh-CN">
        <SearchNote
          inputUrl="invalid-link"
          onInputChange={vi.fn()}
          onClear={vi.fn()}
          onParse={vi.fn()}
          isLoading={false}
          error={{ code: 'UNSUPPORTED_URL', message: 'Unsupported' }}
          onRetry={handleRetry}
          onSelectSample={vi.fn()}
        />
      </LanguageProvider>,
    );

    expect(screen.getByTestId('status-alert-error')).toBeInTheDocument();
    expect(screen.getByText(/QQ 音乐.*YouTube Music/)).toBeInTheDocument();

    const retryBtn = screen.getByRole('button', { name: '重试' });
    fireEvent.click(retryBtn);
    expect(handleRetry).toHaveBeenCalled();
  });

  it('renders Kugou logged in status when authenticated', () => {
    localStorage.setItem('kugou_token', 'test_token');
    localStorage.setItem('kugou_userid', 'test_uid');

    render(
      <LanguageProvider defaultLanguage="zh-CN">
        <SearchNote
          inputUrl=""
          onInputChange={vi.fn()}
          onClear={vi.fn()}
          onParse={vi.fn()}
          isLoading={false}
          error={null}
          onRetry={vi.fn()}
          onSelectSample={vi.fn()}
        />
      </LanguageProvider>,
    );

    const kugouBadge = screen.getByText('酷狗音乐（已登录）');
    expect(kugouBadge).toBeInTheDocument();
    expect(kugouBadge).toHaveStyle({ backgroundColor: 'var(--tint-sky-bg)' });
    localStorage.clear();
  });

  it('automatically opens KugouAuthModal when URL has ?login=kugou and cleans URL on close', async () => {
    window.history.replaceState({}, '', '/?login=kugou');
    vi.spyOn(apiClient, 'fetchKugouQrCode').mockResolvedValue({
      success: true,
      data: {
        qrcode: 'test-qr-key',
        qrcodeImg: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==',
        loginUrl: 'https://h5.kugou.com/test',
        expiresAt: Date.now() + 300000,
      },
    });

    render(
      <LanguageProvider defaultLanguage="zh-CN">
        <SearchNote
          inputUrl=""
          onInputChange={vi.fn()}
          onClear={vi.fn()}
          onParse={vi.fn()}
          isLoading={false}
          error={null}
          onRetry={vi.fn()}
          onSelectSample={vi.fn()}
        />
      </LanguageProvider>,
    );

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(await screen.findByText('酷狗音乐 · 扫码解锁', {}, { timeout: 5000 })).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('kugou-modal-close-btn'));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(window.location.search).toBe('');
  });

  it('renders Kugou auth required error with action button and opens login modal', async () => {
    vi.spyOn(apiClient, 'fetchKugouQrCode').mockResolvedValue({
      success: true,
      data: {
        qrcode: 'test-qr-key',
        qrcodeImg: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==',
        loginUrl: 'https://h5.kugou.com/test',
        expiresAt: Date.now() + 300000,
      },
    });

    render(
      <LanguageProvider defaultLanguage="zh-CN">
        <SearchNote
          inputUrl="https://m.kugou.com/user?uid=1425711902"
          onInputChange={vi.fn()}
          onClear={vi.fn()}
          onParse={vi.fn()}
          isLoading={false}
          error={{
            code: 'FORBIDDEN',
            message: 'KuGou user playlists require both token and userid passed via Authorization / X-kugou-* headers from QR login.',
            details: { authRequired: true, platform: 'kugou' },
          }}
          onRetry={vi.fn()}
          onSelectSample={vi.fn()}
        />
      </LanguageProvider>,
    );

    expect(screen.getByText('酷狗音乐批量导出需要先扫码连接酷狗账号。请点击下方「立即扫码连接」登录后重试。')).toBeInTheDocument();
    const actionBtn = screen.getByRole('button', { name: '📱 立即扫码连接' });
    expect(actionBtn).toBeInTheDocument();

    fireEvent.click(actionBtn);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(await screen.findByText('酷狗音乐 · 扫码解锁', {}, { timeout: 5000 })).toBeInTheDocument();
  });

  it('selects Kugou sample when clicking Kugou sample sticker', () => {
    const handleSelectSample = vi.fn();
    render(
      <LanguageProvider defaultLanguage="zh-CN">
        <SearchNote
          inputUrl=""
          onInputChange={vi.fn()}
          onClear={vi.fn()}
          onParse={vi.fn()}
          isLoading={false}
          error={null}
          onRetry={vi.fn()}
          onSelectSample={handleSelectSample}
        />
      </LanguageProvider>,
    );

    const kugouSample = screen.getByText('酷狗音乐示例');
    fireEvent.click(kugouSample);

    expect(handleSelectSample).toHaveBeenCalledWith(
      'https://m.kugou.com/songlist/gcid_3zr52qfrz2z063/?src_cid=3zr52qfrz2z063&uid=1425711902&chl=message&cover=http://imge.kugou.com/stdmusic/20210314/20210314100214878628.jpg&iszlist=1',
      'kugou',
      'playlist',
    );
  });

  it('renders helpful rate-limit explanation for UPSTREAM_ERROR, promotes retry, and delays feedback button', () => {
    const handleRetry = vi.fn();
    const handleFeedback = vi.fn();

    const { rerender } = render(
      <LanguageProvider defaultLanguage="zh-CN">
        <SearchNote
          inputUrl="https://music.163.com/playlist?id=12345"
          onInputChange={vi.fn()}
          onClear={vi.fn()}
          onParse={vi.fn()}
          isLoading={false}
          error={{ code: 'UPSTREAM_ERROR', message: 'NetEase anti-bot' }}
          onRetry={handleRetry}
          onFeedback={handleFeedback}
          onSelectSample={vi.fn()}
        />
      </LanguageProvider>,
    );

    // 1. First failure: Shows clear message explaining it's not unparseable, but due to platform traffic/rate limit
    expect(screen.getByText(/并非无法解析/)).toBeInTheDocument();
    expect(screen.getByText(/接口正常，建议稍等 3~5 秒后点击「重试」/)).toBeInTheDocument();

    // Notice guides to retry first
    expect(screen.getByText(/上游接口频控或网络抖动通常稍等片刻即可自动恢复/)).toBeInTheDocument();

    // Retry button is prominently labeled "🔄 点击重试"
    const retryBtn = screen.getByRole('button', { name: '🔄 点击重试' });
    expect(retryBtn).toBeInTheDocument();

    // Feedback button is NOT shown on initial failure to prevent premature feedback
    expect(screen.queryByRole('button', { name: '一键反馈' })).not.toBeInTheDocument();

    // 2. User clicks retry
    fireEvent.click(retryBtn);
    expect(handleRetry).toHaveBeenCalledTimes(1);

    // 3. If retry still fails with UPSTREAM_ERROR, re-render with the same error (simulating retry response)
    rerender(
      <LanguageProvider defaultLanguage="zh-CN">
        <SearchNote
          inputUrl="https://music.163.com/playlist?id=12345"
          onInputChange={vi.fn()}
          onClear={vi.fn()}
          onParse={vi.fn()}
          isLoading={false}
          error={{ code: 'UPSTREAM_ERROR', message: 'NetEase anti-bot' }}
          onRetry={handleRetry}
          onFeedback={handleFeedback}
          onSelectSample={vi.fn()}
        />
      </LanguageProvider>,
    );

    // Feedback button is now unlocked after at least 1 retry attempt
    const feedbackBtn = screen.getByRole('button', { name: '一键反馈' });
    expect(feedbackBtn).toBeInTheDocument();
    expect(screen.getByText(/多次重试仍响应异常/)).toBeInTheDocument();

    // User can now report if it persistently fails
    fireEvent.click(feedbackBtn);
    expect(handleFeedback).toHaveBeenCalledTimes(1);
  });

  it('renders desktop CLI recommendation link for upstream, timeout, rate-limited, and network errors, but not for input errors', () => {
    // 1. Upstream timeout error: should show concise desktop CLI recommendation link to GitHub Releases
    const { rerender } = render(
      <LanguageProvider defaultLanguage="zh-CN">
        <SearchNote
          inputUrl="https://music.163.com/playlist?id=12345"
          onInputChange={vi.fn()}
          onClear={vi.fn()}
          onParse={vi.fn()}
          isLoading={false}
          error={{ code: 'UPSTREAM_TIMEOUT', message: 'Timeout' }}
          onRetry={vi.fn()}
          onSelectSample={vi.fn()}
        />
      </LanguageProvider>,
    );

    expect(screen.getByText(/不受网络或上游风控影响/)).toBeInTheDocument();
    const cliLink = screen.getByRole('link', { name: /桌面 CLI 独立版 ↗/ });
    expect(cliLink).toBeInTheDocument();
    expect(cliLink).toHaveAttribute('href', 'https://github.com/LengxiQwQ/playlistout/releases/latest');
    expect(cliLink).toHaveAttribute('target', '_blank');

    // 2. Client input error (INVALID_INPUT): should NOT show desktop CLI recommendation
    rerender(
      <LanguageProvider defaultLanguage="zh-CN">
        <SearchNote
          inputUrl="invalid"
          onInputChange={vi.fn()}
          onClear={vi.fn()}
          onParse={vi.fn()}
          isLoading={false}
          error={{ code: 'INVALID_INPUT', message: 'Invalid URL' }}
          onRetry={vi.fn()}
          onSelectSample={vi.fn()}
        />
      </LanguageProvider>,
    );

    expect(screen.queryByText(/不受网络或上游风控影响/)).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /桌面 CLI 独立版/ })).not.toBeInTheDocument();
  });

  it('morphs parse button into cancel button with aria-busy while loading, and stops LoadingNote at final step', () => {
    vi.useFakeTimers();
    try {
      const handleParse = vi.fn();
      const handleCancel = vi.fn();
      render(
        <LanguageProvider defaultLanguage="zh-CN">
          <SearchNote
            inputUrl="https://y.qq.com/n/ryqq/playlist/9044196528"
            onInputChange={vi.fn()}
            onClear={vi.fn()}
            onParse={handleParse}
            onCancel={handleCancel}
            isLoading={true}
            error={null}
            onRetry={vi.fn()}
            onSelectSample={vi.fn()}
          />
        </LanguageProvider>,
      );

      expect(screen.queryByRole('button', { name: '解析' })).not.toBeInTheDocument();

      const cancelBtn = screen.getByRole('button', { name: '取消当前请求' });
      expect(cancelBtn).toHaveAttribute('aria-busy', 'true');
      expect(cancelBtn).toHaveAttribute('type', 'button');
      expect(cancelBtn).toHaveTextContent('取消');
      const notPrevented = fireEvent.click(cancelBtn);
      expect(notPrevented).toBe(false);
      expect(handleCancel).toHaveBeenCalledTimes(1);
      expect(handleParse).not.toHaveBeenCalled();

      const loadingStatus = screen.getByTestId('loading-indicator');
      expect(loadingStatus).toHaveAttribute('role', 'status');
      expect(loadingStatus).toHaveAttribute('aria-live', 'polite');
      expect(loadingStatus).toHaveTextContent('正在翻开歌单...');

      act(() => {
        vi.advanceTimersByTime(1400);
      });
      expect(loadingStatus).toHaveTextContent('正在记下歌曲...');

      act(() => {
        vi.advanceTimersByTime(1400);
      });
      expect(loadingStatus).toHaveTextContent('马上就好...');

      // Must stop at step 3 and not cycle back to step 1
      act(() => {
        vi.advanceTimersByTime(5000);
      });
      expect(loadingStatus).toHaveTextContent('马上就好...');
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows countdown and disables retry button on RATE_LIMITED, then re-enables when countdown reaches 0', () => {
    vi.useFakeTimers();
    try {
      const handleRetry = vi.fn();
      render(
        <LanguageProvider defaultLanguage="zh-CN">
          <SearchNote
            inputUrl="https://y.qq.com/n/ryqq/playlist/9044196528"
            onInputChange={vi.fn()}
            onClear={vi.fn()}
            onParse={vi.fn()}
            isLoading={false}
            error={{ code: 'RATE_LIMITED', message: 'Too many requests', retryAfter: 3 }}
            onRetry={handleRetry}
            onSelectSample={vi.fn()}
          />
        </LanguageProvider>,
      );

      const countdownBtn = screen.getByRole('button', { name: '请 3 秒后重试' });
      expect(countdownBtn).toBeDisabled();
      fireEvent.click(countdownBtn);
      expect(handleRetry).not.toHaveBeenCalled();

      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(screen.getByRole('button', { name: '请 2 秒后重试' })).toBeDisabled();

      act(() => {
        vi.advanceTimersByTime(2000);
      });
      const enabledRetryBtn = screen.getByRole('button', { name: '重试' });
      expect(enabledRetryBtn).toBeEnabled();
      fireEvent.click(enabledRetryBtn);
      expect(handleRetry).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('renders separate risk-control and private-playlist error copy, and offers sharer lookup for missing_playlist_id (#70)', () => {
    const handleLookupUser = vi.fn();

    const { rerender } = render(
      <LanguageProvider defaultLanguage="zh-CN">
        <SearchNote
          inputUrl="https://i.y.qq.com/n2/m/share/details/playlist.html?ADTAG=qfshare&hosteuin=ownA7eE57wEF7z"
          onInputChange={vi.fn()}
          onClear={vi.fn()}
          onParse={vi.fn()}
          isLoading={false}
          error={{
            code: 'INVALID_INPUT',
            message: 'Missing playlist id',
            details: {
              reason: 'missing_playlist_id',
              platform: 'qqmusic',
              fallbackUserId: 'ownA7eE57wEF7z',
            },
          }}
          onRetry={vi.fn()}
          onLookupUser={handleLookupUser}
          onFeedback={vi.fn()}
          onSelectSample={vi.fn()}
        />
      </LanguageProvider>,
    );

    const lookupBtn = screen.getByRole('button', { name: '🔍 查找分享者的公开歌单' });
    fireEvent.click(lookupBtn);
    expect(handleLookupUser).toHaveBeenCalledWith('ownA7eE57wEF7z', 'qqmusic');
    expect(screen.queryByRole('button', { name: '一键反馈' })).not.toBeInTheDocument();

    rerender(
      <LanguageProvider defaultLanguage="zh-CN">
        <SearchNote
          inputUrl="https://music.163.com/playlist?id=2462402644"
          onInputChange={vi.fn()}
          onClear={vi.fn()}
          onParse={vi.fn()}
          isLoading={false}
          error={{
            code: 'UPSTREAM_ERROR',
            message: 'Risk control',
            details: { reason: 'upstream_risk_control', upstreamCode: 401 },
          }}
          onRetry={vi.fn()}
          onSelectSample={vi.fn()}
        />
      </LanguageProvider>,
    );
    expect(screen.getByText(/临时访问风控/)).toBeInTheDocument();

    rerender(
      <LanguageProvider defaultLanguage="zh-CN">
        <SearchNote
          inputUrl="https://music.163.com/playlist?id=6860214927"
          onInputChange={vi.fn()}
          onClear={vi.fn()}
          onParse={vi.fn()}
          isLoading={false}
          error={{
            code: 'FORBIDDEN',
            message: 'Private playlist',
            details: { reason: 'private_playlist', upstreamCode: 401 },
          }}
          onRetry={vi.fn()}
          onSelectSample={vi.fn()}
        />
      </LanguageProvider>,
    );
    expect(screen.getByText(/设置为隐私/)).toBeInTheDocument();
  });
});
