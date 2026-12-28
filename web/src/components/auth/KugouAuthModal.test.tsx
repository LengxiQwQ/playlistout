import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { KugouAuthModal } from './KugouAuthModal';
import * as apiClient from '../../api/client';
import * as kugouAuthUtil from '../../utils/kugouAuth';

describe('KugouAuthModal Component State Machine & UX Loop', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    kugouAuthUtil.clearKugouAuth();
    vi.spyOn(apiClient, 'fetchKugouProfile').mockResolvedValue({
      success: false,
      error: { code: 'UPSTREAM_ERROR', message: 'profile unavailable' },
    });
  });

  afterEach(() => {
    kugouAuthUtil.clearKugouAuth();
  });

  it('does not render when isOpen is false', () => {
    const { container } = render(<KugouAuthModal isOpen={false} onClose={vi.fn()} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders QR code scan flow when no credentials exist (authState: none)', async () => {
    vi.spyOn(apiClient, 'fetchKugouQrCode').mockResolvedValue({
      success: true,
      data: {
        qrcode: 'test-qr-key',
        qrcodeImg: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==',
        loginUrl: 'https://h5.kugou.com/test',
        expiresAt: Date.now() + 300000,
      },
    });

    render(<KugouAuthModal isOpen={true} onClose={vi.fn()} />);

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('酷狗音乐 · 扫码解锁')).toBeInTheDocument();

    await waitFor(() => {
      const img = screen.getByAltText('Kugou Login QR Code');
      expect(img).toBeInTheDocument();
      expect(img).toHaveAttribute('src', 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==');
    });
  });

  it('shows checking state when opened with existing credentials', async () => {
    kugouAuthUtil.setKugouAuth('mock_token', 'mock_uid');

    // Return a pending promise so checking state remains visible
    vi.spyOn(apiClient, 'validateKugouAuth').mockReturnValue(new Promise(() => {}));

    render(<KugouAuthModal isOpen={true} onClose={vi.fn()} />);

    expect(screen.getByTestId('kugou-auth-checking')).toBeInTheDocument();
    expect(screen.getByText('正在验证登录状态...')).toBeInTheDocument();
  });

  it('shows valid state when session validation succeeds', async () => {
    kugouAuthUtil.setKugouAuth('mock_token', 'mock_uid');

    vi.spyOn(apiClient, 'validateKugouAuth').mockResolvedValue({
      success: true,
      data: { status: 'valid', userid: 'mock_uid' },
    });

    const handleClose = vi.fn();

    render(<KugouAuthModal isOpen={true} onClose={handleClose} />);

    await waitFor(() => {
      expect(screen.getByTestId('kugou-auth-valid')).toBeInTheDocument();
    });

    await waitFor(() => {
      expect(screen.getByTestId('kugou-profile-card')).toBeInTheDocument();
      expect(screen.getByText('酷狗账号')).toBeInTheDocument();
    });
    expect(screen.queryByText('✓ 已登录')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '使用当前登录状态重新解析' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '退出' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '完成' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '取消' })).not.toBeInTheDocument();
    expect(screen.getByTestId('kugou-modal-close-btn')).toBeInTheDocument();

    // Clicking top-right "✕" close button calls onClose
    fireEvent.click(screen.getByTestId('kugou-modal-close-btn'));
    expect(handleClose).toHaveBeenCalledTimes(1);
  });

  it('shows avatar, nickname, signature and user id when profile is available', async () => {
    kugouAuthUtil.setKugouAuth('profile_token', '1425711902');

    vi.spyOn(apiClient, 'validateKugouAuth').mockResolvedValue({
      success: true,
      data: { status: 'valid', userid: '1425711902' },
    });
    vi.mocked(apiClient.fetchKugouProfile).mockResolvedValue({
      success: true,
      data: {
        userId: '1425711902',
        nickname: '冷汐OωO',
        avatarUrl: 'https://c1.kgimg.com/v2/kugouicon/avatar.jpg',
        signature: '音乐会跟着我走',
      },
    });

    render(<KugouAuthModal isOpen={true} onClose={vi.fn()} />);

    const card = await screen.findByTestId('kugou-profile-card');
    expect(card).toHaveTextContent('冷汐OωO');
    expect(card).not.toHaveTextContent('已登录');
    expect(card).toHaveTextContent('音乐会跟着我走');
    expect(card).toHaveTextContent('用户 ID：1425711902');

    const avatar = screen.getByAltText('冷汐OωO');
    expect(avatar).toHaveAttribute(
      'src',
      'https://c1.kgimg.com/v2/kugouicon/avatar.jpg',
    );
    expect(apiClient.fetchKugouProfile).toHaveBeenCalledWith(
      'profile_token',
      '1425711902',
    );
  });

  it('instantly renders cached Kugou profile from localStorage on valid session without waiting for profile API', async () => {
    kugouAuthUtil.setKugouAuth('cached_token', '1425711902');
    kugouAuthUtil.setStoredKugouProfile({
      userId: '1425711902',
      nickname: '缓存冷汐',
      avatarUrl: 'https://c1.kgimg.com/v2/kugouicon/cached.jpg',
      signature: '秒开不闪白',
    });
    vi.spyOn(apiClient, 'validateKugouAuth').mockResolvedValue({
      success: true,
      data: { status: 'valid' },
    });
    // fetchKugouProfile is slow or pending
    vi.spyOn(apiClient, 'fetchKugouProfile').mockImplementation(() => new Promise(() => {}));

    render(<KugouAuthModal isOpen={true} onClose={vi.fn()} />);

    // As soon as session is validated, cached profile renders immediately without waiting for fetchKugouProfile
    const card = await screen.findByTestId('kugou-profile-card');
    expect(card).toHaveTextContent('缓存冷汐');
    const avatar = screen.getByAltText('缓存冷汐');
    expect(avatar).toHaveAttribute('src', 'https://c1.kgimg.com/v2/kugouicon/cached.jpg');
    expect(avatar).toHaveAttribute('loading', 'eager');
  });

  it('keeps the modal open after QR login, shows the profile, and refreshes only after user closes it', async () => {
    vi.useFakeTimers();
    try {
      vi.spyOn(apiClient, 'fetchKugouQrCode').mockResolvedValue({
        success: true,
        data: {
          qrcode: 'login-qr-key',
          qrcodeImg: 'data:image/png;base64,login_qr',
          loginUrl: 'https://h5.kugou.com/test',
          expiresAt: Date.now() + 300000,
        },
      });
      vi.spyOn(apiClient, 'checkKugouQrCode').mockResolvedValue({
        success: true,
        data: {
          status: 'success',
          token: 'fresh_login_token',
          userid: '1425711902',
        },
      });
      vi.mocked(apiClient.fetchKugouProfile).mockResolvedValue({
        success: true,
        data: {
          userId: '1425711902',
          nickname: '扫码后的冷汐',
          avatarUrl: 'https://c1.kgimg.com/v2/kugouicon/fresh-avatar.jpg',
          signature: '扫码成功后直接看到我',
        },
      });

      const handleClose = vi.fn();
      const handleSuccess = vi.fn();
      render(
        <KugouAuthModal
          isOpen={true}
          onClose={handleClose}
          onSuccess={handleSuccess}
        />,
      );

      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(screen.getByAltText('Kugou Login QR Code')).toBeInTheDocument();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(2000);
        await Promise.resolve();
        await Promise.resolve();
      });

      const card = screen.getByTestId('kugou-profile-card');
      expect(card).toHaveTextContent('扫码后的冷汐');
      expect(card).toHaveTextContent('扫码成功后直接看到我');
      expect(card).not.toHaveTextContent('已登录');
      expect(screen.getByAltText('扫码后的冷汐')).toHaveAttribute(
        'src',
        'https://c1.kgimg.com/v2/kugouicon/fresh-avatar.jpg',
      );

      expect(handleClose).not.toHaveBeenCalled();
      expect(handleSuccess).not.toHaveBeenCalled();
      expect(kugouAuthUtil.getKugouAuth()).toEqual({
        token: 'fresh_login_token',
        userid: '1425711902',
      });

      fireEvent.click(screen.getByTestId('kugou-modal-close-btn'));
      expect(handleClose).toHaveBeenCalledTimes(1);
      expect(handleSuccess).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows unknown state when validation encounters network error and retains credentials', async () => {
    kugouAuthUtil.setKugouAuth('mock_token', 'mock_uid');

    vi.spyOn(apiClient, 'validateKugouAuth').mockResolvedValue({
      success: false,
      error: { code: 'UPSTREAM_ERROR', message: '502 Bad Gateway' },
    });

    render(<KugouAuthModal isOpen={true} onClose={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByTestId('kugou-auth-unknown')).toBeInTheDocument();
    });

    expect(screen.getByText('暂时无法验证酷狗登录状态')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '重试验证' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '重新登录' })).toBeInTheDocument();

    // Credentials must NOT be wiped on network error!
    expect(kugouAuthUtil.getKugouAuth()).toEqual({
      token: 'mock_token',
      userid: 'mock_uid',
    });
  });

  it('shows invalid state, clears credentials and loads QR code when token is expired', async () => {
    kugouAuthUtil.setKugouAuth('mock_token', 'mock_uid');

    vi.spyOn(apiClient, 'validateKugouAuth').mockResolvedValue({
      success: true,
      data: { status: 'invalid', message: 'Token expired' },
    });

    vi.spyOn(apiClient, 'fetchKugouQrCode').mockResolvedValue({
      success: true,
      data: {
        qrcode: 'fresh-qr-key',
        qrcodeImg: 'data:image/png;base64,fresh_qr_base64',
        loginUrl: 'https://h5.kugou.com/test',
        expiresAt: Date.now() + 300000,
      },
    });

    render(<KugouAuthModal isOpen={true} onClose={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByText('酷狗登录已过期，请重新登录')).toBeInTheDocument();
    });

    // Invalid token should be removed
    expect(kugouAuthUtil.getKugouAuth()).toBeNull();

    // QR code is loaded for re-login
    await waitFor(() => {
      const img = screen.getByAltText('Kugou Login QR Code');
      expect(img).toBeInTheDocument();
      expect(img).toHaveAttribute('src', 'data:image/png;base64,fresh_qr_base64');
    });
  });

  it('clears credentials and switches to QR code when user clicks logout', async () => {
    kugouAuthUtil.setKugouAuth('mock_token', 'mock_uid');

    vi.spyOn(apiClient, 'validateKugouAuth').mockResolvedValue({
      success: true,
      data: { status: 'valid', userid: 'mock_uid' },
    });

    vi.spyOn(apiClient, 'fetchKugouQrCode').mockResolvedValue({
      success: true,
      data: {
        qrcode: 'fresh-qr-key',
        qrcodeImg: 'data:image/png;base64,fresh_qr',
        loginUrl: 'https://h5.kugou.com/test',
        expiresAt: Date.now() + 300000,
      },
    });

    render(<KugouAuthModal isOpen={true} onClose={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByTestId('kugou-auth-valid')).toBeInTheDocument();
    });

    const logoutBtn = screen.getByRole('button', { name: '退出' });
    fireEvent.click(logoutBtn);

    // Credentials should be cleared
    expect(kugouAuthUtil.getKugouAuth()).toBeNull();

    // Should switch to QR code
    await waitFor(() => {
      expect(screen.getByAltText('Kugou Login QR Code')).toBeInTheDocument();
    });
  });

  it('calls onClose when clicking backdrop or cancel button', async () => {
    vi.spyOn(apiClient, 'fetchKugouQrCode').mockResolvedValue({
      success: true,
      data: {
        qrcode: 'test-qr-key',
        qrcodeImg: 'data:image/png;base64,test',
        loginUrl: 'https://h5.kugou.com/test',
        expiresAt: Date.now() + 300000,
      },
    });

    const handleClose = vi.fn();
    render(<KugouAuthModal isOpen={true} onClose={handleClose} />);

    const cancelBtn = screen.getByText('取消');
    fireEvent.click(cancelBtn);
    expect(handleClose).toHaveBeenCalledTimes(1);

    const backdrop = screen.getByTestId('kugou-auth-modal-backdrop');
    fireEvent.click(backdrop);
    expect(handleClose).toHaveBeenCalledTimes(2);
  });

  it('renders jump to KuGou App button with loginUrl and mobile tips', async () => {
    vi.spyOn(apiClient, 'fetchKugouQrCode').mockResolvedValue({
      success: true,
      data: {
        qrcode: 'test-qr-key',
        qrcodeImg: 'data:image/png;base64,test',
        loginUrl: 'https://h5.kugou.com/apps/loginQRCode/html/index.html?qrcode=test-qr-key',
        expiresAt: Date.now() + 300000,
      },
    });

    render(<KugouAuthModal isOpen={true} onClose={vi.fn()} />);

    await waitFor(() => {
      const jumpBtn = screen.getByTestId('kugou-jump-app-btn');
      expect(jumpBtn).toBeInTheDocument();
      expect(jumpBtn).toHaveAttribute(
        'href',
        'https://h5.kugou.com/apps/loginQRCode/html/index.html?qrcode=test-qr-key',
      );
      expect(jumpBtn).toHaveAttribute('target', '_blank');
      expect(screen.getByText(/手机\/平板无法扫码/)).toBeInTheDocument();
    });
  });

  it('renders developer API credentials card in valid state and allows copying credentials', async () => {
    kugouAuthUtil.setKugouAuth('test_token_1234567890abcdef', '1425711902');

    vi.spyOn(apiClient, 'validateKugouAuth').mockResolvedValue({
      success: true,
      data: { status: 'valid', userid: '1425711902' },
    });

    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, {
      clipboard: {
        writeText: writeTextMock,
      },
    });

    render(<KugouAuthModal isOpen={true} onClose={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByTestId('kugou-api-credentials')).toBeInTheDocument();
    });

    const credentials = screen.getByTestId('kugou-api-credentials');
    expect(credentials).toHaveTextContent('1425711902');
    expect(credentials).toHaveTextContent('test_token');
    const copyButtons = Array.from(credentials.querySelectorAll('button'));
    expect(copyButtons.map((button) => button.getAttribute('data-testid'))).toEqual([
      'copy-kugou-token-btn',
      'copy-kugou-userid-btn',
    ]);
    expect(screen.queryByTestId('copy-kugou-plugin-btn')).not.toBeInTheDocument();
    expect(screen.queryByTestId('copy-kugou-curl-btn')).not.toBeInTheDocument();

    // Copy Token first
    const copyTokenBtn = screen.getByTestId('copy-kugou-token-btn');
    fireEvent.click(copyTokenBtn);
    expect(writeTextMock).toHaveBeenCalledWith('test_token_1234567890abcdef');
    // Must not expose plaintext token via title attribute tooltip
    expect(credentials.querySelector('[title="test_token_1234567890abcdef"]')).toBeNull();

    // Copy User ID second
    const copyUserIdBtn = screen.getByTestId('copy-kugou-userid-btn');
    fireEvent.click(copyUserIdBtn);
    expect(writeTextMock).toHaveBeenCalledWith('1425711902');
  });

  it('falls back to polling after 3 consecutive SSE connection errors even after receiving status events', async () => {
    vi.useFakeTimers();
    const origEventSource = globalThis.EventSource;
    (globalThis as any).EventSource = class MockES {};
    try {
      let capturedHandlers: apiClient.KugouStreamHandlers | null = null;
      const closeStreamSpy = vi.fn();
      vi.spyOn(apiClient, 'streamKugouQrStatus').mockImplementation((_qr, handlers) => {
        capturedHandlers = handlers;
        return closeStreamSpy;
      });
      vi.spyOn(apiClient, 'fetchKugouQrCode').mockResolvedValue({
        success: true,
        data: {
          qrcode: 'sse-fallback-qr',
          qrcodeImg: 'data:image/png;base64,sse',
          loginUrl: 'https://h5.kugou.com/test',
          expiresAt: Date.now() + 300000,
        },
      });
      const pollSpy = vi.spyOn(apiClient, 'checkKugouQrCode').mockResolvedValue({
        success: true,
        data: { status: 'waiting' },
      });

      render(<KugouAuthModal isOpen={true} onClose={vi.fn()} />);
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(capturedHandlers).not.toBeNull();
      // Receive a status event first (previously blocked future fallback!)
      act(() => {
        capturedHandlers!.onStatus({ status: 'waiting' });
        capturedHandlers!.onConnectionError();
        capturedHandlers!.onConnectionError();
      });
      expect(closeStreamSpy).not.toHaveBeenCalled();

      // Third consecutive error triggers smooth polling fallback
      act(() => {
        capturedHandlers!.onConnectionError();
      });
      expect(closeStreamSpy).toHaveBeenCalledTimes(1);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(2000);
      });
      expect(pollSpy).toHaveBeenCalledWith('sse-fallback-qr');
    } finally {
      (globalThis as any).EventSource = origEventSource;
      vi.useRealTimers();
    }
  });

  it('clicking refresh button on expired QR code calls fetchKugouQrCode once (no bubble double-fire)', async () => {
    vi.useFakeTimers();
    try {
      const fetchQrSpy = vi
        .spyOn(apiClient, 'fetchKugouQrCode')
        .mockResolvedValue({
          success: true,
          data: {
            qrcode: 'exp-qr',
            qrcodeImg: 'data:image/png;base64,exp',
            loginUrl: 'https://h5.kugou.com/test',
            expiresAt: Date.now() + 300000,
          },
        });
      vi.spyOn(apiClient, 'checkKugouQrCode').mockResolvedValue({
        success: true,
        data: { status: 'expired' },
      });

      render(<KugouAuthModal isOpen={true} onClose={vi.fn()} />);
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(fetchQrSpy).toHaveBeenCalledTimes(1);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(2000);
        await Promise.resolve();
      });

      const refreshBtn = screen.getByRole('button', { name: '刷新二维码' });
      fetchQrSpy.mockClear();
      fireEvent.click(refreshBtn);
      await act(async () => {
        await Promise.resolve();
      });
      expect(fetchQrSpy).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('checkKugouSession does not wipe newer credentials if token changed while validation was in flight', async () => {
    kugouAuthUtil.setKugouAuth('old_token', 'uid_1');
    let resolveValidate: (v: any) => void = () => {};
    vi.spyOn(apiClient, 'validateKugouAuth').mockImplementationOnce(
      () => new Promise((resolve) => { resolveValidate = resolve; }),
    );

    const validationPromise = kugouAuthUtil.checkKugouSession();

    // User logs in with a brand new token while old validation is still pending
    kugouAuthUtil.setKugouAuth('fresh_token', 'uid_1');

    // Old validation resolves as invalid
    resolveValidate({ success: true, data: { status: 'invalid' } });
    const resultState = await validationPromise;

    expect(resultState).toBe('valid');
    expect(kugouAuthUtil.getKugouAuth()).toEqual({
      token: 'fresh_token',
      userid: 'uid_1',
    });
  });
});
