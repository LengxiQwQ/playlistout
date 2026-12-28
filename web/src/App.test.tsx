import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { App } from './App';
import * as client from './api/client';
import type { Playlist } from './api/types';



const mockSamplePlaylist: Playlist = {
  platform: 'qqmusic',
  id: '9044196528',
  name: '测试精选歌单',
  creator: '歌单达人',
  coverUrl: 'https://example.com/cover.jpg',
  trackCount: 3,
  tracks: [
    {
      index: 1,
      id: 'song_1',
      title: '晴天',
      artist: '周杰伦',
      album: '叶惠美',
      durationMs: 269000,
    },
    {
      index: 2,
      id: 'song_2',
      title: '珊瑚海',
      artist: '周杰伦, Lara梁心颐',
      album: '十一月的萧邦',
      durationMs: 256000,
    },
    {
      index: 3,
      id: 'song_1', // Legitimate duplicate track
      title: '晴天',
      artist: '周杰伦',
      album: '叶惠美',
      durationMs: 269000,
    },
  ],
};

describe('App Frontend Parse Flow (Phase 3)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders initial idle state with heading, input and sample links', () => {
    render(<App />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Playlist Out');
    expect(screen.getByPlaceholderText(/粘贴公开歌单链接/)).toBeInTheDocument();
    expect(screen.getByText('QQ音乐批量')).toBeInTheDocument();
  });

  it('shows client validation error when submitting empty or invalid input', async () => {
    const parse = vi.spyOn(client, 'parsePlaylist').mockRejectedValue(new Error('Unsupported input must not reach the API'));
    render(<App />);
    const input = screen.getByPlaceholderText(/粘贴公开歌单链接/);
    const submitBtn = screen.getByRole('button', { name: '解析' });

    // Try submitting unsupported link
    fireEvent.change(input, { target: { value: 'https://tidal.com/browse/playlist/example' } });
    fireEvent.click(submitBtn);

    const alert = await screen.findByTestId('status-alert-error');
    expect(alert).toBeInTheDocument();
    expect(alert).toHaveTextContent(/QQ 音乐.*YouTube Music/);
    expect(parse).not.toHaveBeenCalled();
  });

  it('renders loading state and successful playlist preview with repeated tracks preserved', async () => {
    vi.spyOn(client, 'parsePlaylist').mockResolvedValueOnce({
      success: true,
      data: mockSamplePlaylist,
    });

    render(<App />);
    const input = screen.getByPlaceholderText(/粘贴公开歌单链接/);
    fireEvent.change(input, { target: { value: 'https://y.qq.com/n/ryqq/playlist/9044196528' } });

    const submitBtn = screen.getByRole('button', { name: '解析' });
    fireEvent.click(submitBtn);

    // Verify summary card appears (allow extra time for first lazy ResultPaper chunk load under parallel test load)
    expect(await screen.findByTestId('playlist-summary', {}, { timeout: 10000 })).toBeInTheDocument();
    expect(screen.getByText('测试精选歌单')).toBeInTheDocument();
    expect(screen.getByText('创建者：')).toBeInTheDocument();
    expect(screen.getByText('歌单达人')).toBeInTheDocument();
    expect(screen.getByText('共 3 首歌曲')).toBeInTheDocument();

    // Verify track list table
    const tableContainer = screen.getByTestId('track-table-container');
    expect(tableContainer).toBeInTheDocument();

    // Multi-artist display
    expect(screen.getByText('周杰伦, Lara梁心颐')).toBeInTheDocument();

    // Both copies of legitimate duplicate '晴天' survive
    const qingtianRows = screen.getAllByText('晴天');
    expect(qingtianRows).toHaveLength(2);
  });

  it('handles API errors and supports retry', async () => {
    const parseSpy = vi
      .spyOn(client, 'parsePlaylist')
      .mockResolvedValueOnce({
        success: false,
        error: {
          code: 'PLAYLIST_NOT_FOUND',
          message: 'Playlist not found',
        },
      })
      .mockResolvedValueOnce({
        success: true,
        data: mockSamplePlaylist,
      });

    render(<App />);
    const input = screen.getByPlaceholderText(/粘贴公开歌单链接/);
    fireEvent.change(input, { target: { value: 'https://y.qq.com/n/ryqq/playlist/9044196528' } });

    fireEvent.click(screen.getByRole('button', { name: '解析' }));

    // Verify friendly error message
    expect(await screen.findByTestId('status-alert-error')).toBeInTheDocument();
    expect(screen.getByText(/未找到该歌单/)).toBeInTheDocument();

    // Click retry
    const retryBtn = screen.getByRole('button', { name: '重试' });
    fireEvent.click(retryBtn);

    // Should succeed on retry
    expect(await screen.findByTestId('playlist-summary')).toBeInTheDocument();
    expect(parseSpy).toHaveBeenCalledTimes(2);
  });

  it('prevents stale slower responses from overwriting newer requests', async () => {
    let resolveFirst: (val: any) => void;
    const firstPromise = new Promise((resolve) => {
      resolveFirst = resolve;
    });

    vi.spyOn(client, 'parsePlaylist').mockImplementation(async (url: string) => {
      if (url.includes('9044196528')) {
        return firstPromise as any;
      }
      return {
        success: true,
        data: {
          ...mockSamplePlaylist,
          name: '最新快速解析结果',
        },
      };
    });

    render(<App />);
    const input = screen.getByPlaceholderText(/粘贴公开歌单链接/);

    // Request 1 (slow)
    fireEvent.change(input, { target: { value: 'https://y.qq.com/n/ryqq/playlist/9044196528' } });
    fireEvent.click(screen.getByRole('button', { name: '解析' }));

    // Request 2 (fast, e.g. pressing Enter with a new URL while Request 1 is loading)
    fireEvent.change(input, { target: { value: 'https://y.qq.com/n/ryqq/playlist/8079931214' } });
    fireEvent.submit(input.closest('form')!);

    // Request 2 completes and displays
    expect(await screen.findByText('最新快速解析结果')).toBeInTheDocument();

    // Now Request 1 resolves later
    resolveFirst!({
      success: true,
      data: {
        ...mockSamplePlaylist,
        name: '过期的旧结果',
      },
    });

    // Wait slightly to ensure it doesn't overwrite
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText('过期的旧结果')).not.toBeInTheDocument();
    expect(screen.getByText('最新快速解析结果')).toBeInTheDocument();
  });

  it('numeric input: directly displays when exactly 1 match is found', async () => {
    vi.spyOn(client, 'parsePlaylist').mockImplementation(async (_id, _sig, platform) => {
      if (platform === 'netease') {
        return {
          success: true,
          data: {
            ...mockSamplePlaylist,
            platform: 'netease',
            name: '网易云唯一歌单',
          },
        };
      }
      return {
        success: false,
        error: { code: 'PLAYLIST_NOT_FOUND', message: 'Not found' },
      };
    });

    vi.spyOn(client, 'fetchUserPlaylists').mockResolvedValue({
      success: false,
      error: { code: 'USER_NOT_FOUND', message: 'Not found' },
    });

    render(<App />);
    const input = screen.getByPlaceholderText(/粘贴公开歌单链接/);
    fireEvent.change(input, { target: { value: '2756674066' } });
    fireEvent.click(screen.getByRole('button', { name: '解析' }));

    // Expect direct load without modal
    expect(await screen.findByText('网易云唯一歌单')).toBeInTheDocument();
    expect(screen.queryByTestId('disambiguation-modal')).not.toBeInTheDocument();
  });

  it('numeric input: opens disambiguation modal when multiple targets match and allows selection', async () => {
    vi.spyOn(client, 'parsePlaylist').mockImplementation(async (_id, _sig, platform) => {
      if (platform === 'qqmusic') {
        return {
          success: true,
          data: {
            ...mockSamplePlaylist,
            platform: 'qqmusic',
            name: 'QQ冲突歌单',
          },
        };
      }
      return {
        success: true,
        data: {
          ...mockSamplePlaylist,
          platform: 'netease',
          name: '网易云冲突歌单',
        },
      };
    });

    vi.spyOn(client, 'fetchUserPlaylists').mockResolvedValue({
      success: false,
      error: { code: 'USER_NOT_FOUND', message: 'Not found' },
    });

    render(<App />);
    const input = screen.getByPlaceholderText(/粘贴公开歌单链接/);
    fireEvent.change(input, { target: { value: '1825474783' } });
    fireEvent.click(screen.getByRole('button', { name: '解析' }));

    // Modal appears with candidates (shell appears immediately, content resolves lazily)
    expect(await screen.findByRole('dialog', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(await screen.findByText('发现多个匹配目标', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText('QQ冲突歌单')).toBeInTheDocument();
    expect(screen.getByText('网易云冲突歌单')).toBeInTheDocument();

    // User selects NetEase candidate
    const neteaseCard = screen.getByTestId('disambiguation-card-netease-playlist');
    fireEvent.click(neteaseCard);

    // Modal closes (after exit animation) and selected playlist is rendered
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(await screen.findByText('网易云冲突歌单')).toBeInTheDocument();
  });


  it('renders large lists (1000 tracks) responsibly', { timeout: 60000 }, async () => {
    const largeTracks = Array.from({ length: 1000 }, (_, i) => ({
      index: i + 1,
      id: `song_${i + 1}`,
      title: `Song ${i + 1}`,
      artist: `Artist ${i + 1}`,
      album: `Album ${i + 1}`,
      durationMs: 180000,
    }));

    const largePlaylist: Playlist = {
      platform: 'qqmusic',
      id: '4177812546',
      name: '1000 首大型歌单',
      trackCount: 1000,
      tracks: largeTracks,
    };

    vi.spyOn(client, 'parsePlaylist').mockResolvedValueOnce({
      success: true,
      data: largePlaylist,
    });

    render(<App />);
    const input = screen.getByPlaceholderText(/粘贴公开歌单链接/);
    fireEvent.change(input, { target: { value: 'https://y.qq.com/n/ryqq/playlist/4177812546' } });
    fireEvent.click(screen.getByRole('button', { name: '解析' }));

    expect(await screen.findByText('1000 首大型歌单')).toBeInTheDocument();
    expect(screen.getByText('共 1000 首歌曲')).toBeInTheDocument();
    expect(screen.getByText('歌曲列表 (1000)')).toBeInTheDocument();
    expect(screen.getByText('Song 1')).toBeInTheDocument();
    const renderedRows = document.querySelectorAll('tbody tr.song-row');
    expect(renderedRows.length).toBeGreaterThan(0);
    expect(renderedRows.length).toBeLessThan(100);
    expect(screen.queryByText('Song 1000')).not.toBeInTheDocument();
  });

  it('allows opening and closing the Privacy Policy modal via footer', async () => {
    render(<App />);

    expect(screen.getByText(/跨平台公开歌单解析/)).toBeInTheDocument();

    // 1. Open via footer link
    const footerLink = screen.getByText(/Privacy Policy|隐私政策/i);
    fireEvent.click(footerLink);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(await screen.findByText('隐私政策与数据说明', {}, { timeout: 5000 })).toBeInTheDocument();

    // Close via modal confirm button
    fireEvent.click(screen.getByText('我知道了'));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // 2. Re-open via footer link
    fireEvent.click(footerLink);
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    // Close via Escape key
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('scrolls to top on collection drilldown to show loading and restores collection smoothly without jumping to top', async () => {
    const scrollToSpy = vi.fn();
    window.scrollTo = scrollToSpy;
    Element.prototype.scrollIntoView = vi.fn();

    vi.spyOn(client, 'fetchUserPlaylists').mockResolvedValueOnce({
      success: true,
      data: {
        platform: 'netease',
        userId: '1825474783',
        nickname: '冷汐QwQ',
        total: 1,
        playlists: [
          {
            id: '2756674066',
            name: '我喜欢的音乐',
            trackCount: 15,
            sourceUrl: 'https://music.163.com/playlist?id=2756674066',
          },
        ],
      },
    });

    vi.spyOn(client, 'parsePlaylist').mockResolvedValueOnce({
      success: true,
      data: mockSamplePlaylist,
    });

    render(<App />);
    const input = screen.getByPlaceholderText(/粘贴公开歌单链接/);
    fireEvent.change(input, { target: { value: 'https://music.163.com/user/home?id=1825474783' } });
    fireEvent.click(screen.getByRole('button', { name: '解析' }));

    // 1. Collection view is shown
    expect(await screen.findByText('我喜欢的音乐', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText('冷汐QwQ 的音乐手账')).toBeInTheDocument();

    // Reset spy before drilldown
    scrollToSpy.mockClear();

    // 2. Click drilldown "查看歌曲"
    const drilldownBtn = screen.getByText(/查看歌曲/);
    fireEvent.click(drilldownBtn);

    // Should have smoothly scrolled to top to show loading progress
    expect(scrollToSpy).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });

    // 3. Single playlist view lands
    expect(await screen.findByTestId('playlist-summary')).toBeInTheDocument();
    expect(screen.getByText('测试精选歌单')).toBeInTheDocument();

    // 4. Return to collection
    scrollToSpy.mockClear();
    const returnBtn = screen.getAllByText(/返回歌单合集/)[0];
    fireEvent.click(returnBtn);

    // Collection view should be visible again
    expect(await screen.findByText('冷汐QwQ 的音乐手账')).toBeInTheDocument();
    // Must NOT jump to top: 0
    expect(scrollToSpy).not.toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
  });

  it('automatically clears Kugou localStorage credentials when backend returns auth_invalid', async () => {
    localStorage.setItem('kugou_token', 'stale_token_123');
    localStorage.setItem('kugou_userid', 'user_456');

    vi.spyOn(client, 'parsePlaylist').mockResolvedValueOnce({
      success: true,
      data: {
        ...mockSamplePlaylist,
        platform: 'kugou',
        retrieval: {
          mode: 'preview',
          reason: 'auth_invalid',
          message: 'Token expired',
        },
      },
    });

    render(<App />);
    const input = screen.getByPlaceholderText(/粘贴公开歌单链接/);
    fireEvent.change(input, { target: { value: 'https://m.kugou.com/songlist/gcid_test/' } });
    fireEvent.click(screen.getByRole('button', { name: '解析' }));

    // Verify summary is rendered
    expect(await screen.findByTestId('playlist-summary')).toBeInTheDocument();

    // Verify localStorage was cleared
    expect(localStorage.getItem('kugou_token')).toBeNull();
    expect(localStorage.getItem('kugou_userid')).toBeNull();
  });

  it('preserves ResultPaper during reload with loading overlay and scrolls to top smoothly', async () => {
    const scrollToSpy = vi.fn();
    window.scrollTo = scrollToSpy;
    Element.prototype.scrollIntoView = vi.fn();

    let resolveSecondParse: (val: any) => void;
    const secondParsePromise = new Promise((resolve) => {
      resolveSecondParse = resolve;
    });

    vi.spyOn(client, 'parsePlaylist')
      .mockResolvedValueOnce({
        success: true,
        data: {
          ...mockSamplePlaylist,
          platform: 'kugou',
          retrieval: {
            mode: 'preview',
            reason: 'auth_required',
          },
        },
      })
      .mockImplementationOnce(() => secondParsePromise as any);

    render(<App />);
    const input = screen.getByPlaceholderText(/粘贴公开歌单链接/);
    fireEvent.change(input, { target: { value: 'https://m.kugou.com/songlist/gcid_kugou_preview/' } });
    fireEvent.click(screen.getByRole('button', { name: '解析' }));

    // 1. First parse lands in preview mode
    expect(await screen.findByTestId('playlist-summary')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '连接酷狗账号' })).toBeInTheDocument();

    // Clear spy and simulate user scrolled down
    scrollToSpy.mockClear();
    Object.defineProperty(window, 'scrollY', { value: 600, writable: true });

    // 2. Trigger re-parse / reload (click Parse button or reload)
    fireEvent.click(screen.getByRole('button', { name: '解析' }));

    // Verify it smoothly scrolled to top to show search note loading state
    expect(scrollToSpy).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });

    // CRITICAL: ResultPaper MUST NOT be unmounted (no layout collapse)
    expect(screen.getByTestId('playlist-summary')).toBeInTheDocument();
    // And reloading overlay is active
    expect(screen.getByText('正在为您重新解析并解锁完整歌单...')).toBeInTheDocument();

    // 3. Complete second parse
    resolveSecondParse!({
      success: true,
      data: {
        ...mockSamplePlaylist,
        platform: 'kugou',
        trackCount: 500,
        retrieval: {
          mode: 'full',
        },
      },
    });

    // Verify overlay disappears and updated data is present
    await waitFor(() => {
      expect(screen.queryByText('正在为您重新解析并解锁完整歌单...')).not.toBeInTheDocument();
    });
    expect(screen.getByText('共 500 首歌曲')).toBeInTheDocument();
  });

  it('triggers quick sample presets directly without URL prefix concatenation', async () => {
    const userSpy = vi.spyOn(client, 'fetchUserPlaylists').mockResolvedValue({
      success: true,
      data: {
        platform: 'qqmusic',
        userId: '3197635836',
        nickname: '琴心月满',
        total: 1,
        playlists: [
          {
            id: '9636714353',
            name: '琴心月满的2025年度音乐歌单',
            trackCount: 50,
            listenNum: 2,
            sourceUrl: 'https://y.qq.com/n/ryqq/playlist/9636714353',
          },
        ],
      },
    });

    const parseSpy = vi.spyOn(client, 'parsePlaylist').mockResolvedValue({
      success: true,
      data: {
        ...mockSamplePlaylist,
        platform: 'qishui',
        name: '汽水音乐精选',
      },
    });

    render(<App />);

    // 1. QQ Music Batch Sample
    const qqSampleBtn = screen.getByText('QQ音乐批量');
    fireEvent.click(qqSampleBtn);

    expect(userSpy).toHaveBeenCalledWith('3197635836', expect.any(AbortSignal), 'qqmusic');
    expect(await screen.findByTestId('user-playlists')).toBeInTheDocument();
    expect(screen.getAllByText(/琴心月满/).length).toBeGreaterThanOrEqual(1);

    // 2. Qishui Music Sample
    const qishuiSampleBtn = screen.getByText('汽水音乐示例');
    fireEvent.click(qishuiSampleBtn);

    expect(parseSpy).toHaveBeenCalledWith(
      'https://qishui.douyin.com/s/iXHhKHhY/',
      expect.any(AbortSignal),
      'qishui',
      undefined,
      true,
    );
    expect(await screen.findByTestId('playlist-summary')).toBeInTheDocument();
    expect(screen.getByText('汽水音乐精选')).toBeInTheDocument();
  });

  const makeAbortError = () => {
    const err = new Error('The operation was aborted.');
    err.name = 'AbortError';
    return err;
  };

  it('reset during parsing does not surface a network error and returns to the initial input', async () => {
    let rejectParse: (reason: unknown) => void = () => {};
    const parseSpy = vi.spyOn(client, 'parsePlaylist').mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectParse = reject;
        }),
    );

    render(<App />);
    expect(screen.queryAllByRole('alert')).toHaveLength(0);

    const input = screen.getByPlaceholderText(/粘贴公开歌单链接/) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'https://y.qq.com/n/ryqq/playlist/9044196528' } });
    fireEvent.click(screen.getByRole('button', { name: '解析' }));
    await waitFor(() => expect(parseSpy).toHaveBeenCalledTimes(1));

    // 2. Reset via the Header brand link while the request is still pending.
    fireEvent.click(screen.getByRole('link', { name: 'Playlist Out' }));

    // 3. The aborted fetch now rejects with AbortError.
    await act(async () => {
      rejectParse(makeAbortError());
    });
    await new Promise((r) => setTimeout(r, 20));

    // 4. No error alert, back to the initial idle input.
    expect(screen.queryAllByRole('alert')).toHaveLength(0);
    expect(screen.queryByTestId('status-alert-error')).not.toBeInTheDocument();
    expect((screen.getByPlaceholderText(/粘贴公开歌单链接/) as HTMLInputElement).value).toBe('');
    expect(screen.getByRole('button', { name: '解析' })).toBeInTheDocument();
    expect(screen.queryByTestId('playlist-summary')).not.toBeInTheDocument();
  });

  it('reset during short-link parsing does not continue to the user fallback or report not found', async () => {
    let rejectParse: (reason: unknown) => void = () => {};
    const parseSpy = vi.spyOn(client, 'parsePlaylist').mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectParse = reject;
        }),
    );
    const userSpy = vi.spyOn(client, 'fetchUserPlaylists').mockResolvedValue({
      success: false,
      error: { code: 'USER_NOT_FOUND', message: 'Not found' },
    });

    render(<App />);
    const input = screen.getByPlaceholderText(/粘贴公开歌单链接/);
    fireEvent.change(input, { target: { value: 'https://163cn.tv/abcDEF' } });
    fireEvent.click(screen.getByRole('button', { name: '解析' }));
    await waitFor(() => expect(parseSpy).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('link', { name: 'Playlist Out' }));
    await act(async () => {
      rejectParse(makeAbortError());
    });
    await new Promise((r) => setTimeout(r, 20));

    // The swallowed abort (`.catch(() => null)`) must not fall through to the user lookup.
    expect(userSpy).not.toHaveBeenCalled();
    expect(screen.queryAllByRole('alert')).toHaveLength(0);
    expect((screen.getByPlaceholderText(/粘贴公开歌单链接/) as HTMLInputElement).value).toBe('');
    expect(screen.getByRole('button', { name: '解析' })).toBeInTheDocument();
  });

  it('numeric input: reports rate limiting instead of "not found" when some platforms return 429', async () => {
    vi.spyOn(client, 'parsePlaylist').mockImplementation(async (_id, _sig, platform) => {
      if (platform === 'qqmusic') {
        return {
          success: false,
          error: Object.assign({ code: 'RATE_LIMITED', message: 'Too many requests' }, { retryAfter: 30 }),
        };
      }
      return { success: false, error: { code: 'PLAYLIST_NOT_FOUND', message: 'Not found' } };
    });
    vi.spyOn(client, 'fetchUserPlaylists').mockImplementation(async (_id, _sig, platform) => {
      if (platform === 'qqmusic') {
        return { success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests' } };
      }
      return { success: false, error: { code: 'USER_NOT_FOUND', message: 'Not found' } };
    });

    render(<App />);
    const input = screen.getByPlaceholderText(/粘贴公开歌单链接/);
    fireEvent.change(input, { target: { value: '2756674066' } });
    fireEvent.click(screen.getByRole('button', { name: '解析' }));

    expect(await screen.findByTestId('status-alert-error')).toBeInTheDocument();
    expect(screen.getByText('请求过于频繁，请稍候再试。')).toBeInTheDocument();
    expect(screen.queryByText(/未找到/)).not.toBeInTheDocument();
  });

  it('canceling parse returns to idle without error, and canceling reload preserves existing playlist', async () => {
    let resolvePending: (val: any) => void = () => {};
    const parseSpy = vi
      .spyOn(client, 'parsePlaylist')
      .mockImplementationOnce(() => new Promise(() => {}))
      .mockResolvedValueOnce({
        success: true,
        data: mockSamplePlaylist,
      })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolvePending = resolve;
          }),
      );

    render(<App />);
    const input = screen.getByPlaceholderText(/粘贴公开歌单链接/);
    fireEvent.change(input, { target: { value: 'https://y.qq.com/n/ryqq/playlist/9044196528' } });
    fireEvent.click(screen.getByRole('button', { name: '解析' }));

    await waitFor(() => expect(parseSpy).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: '取消当前请求' }));

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByTestId('loading-indicator')).not.toBeInTheDocument();

    // Parse succeeds
    fireEvent.click(screen.getByRole('button', { name: '解析' }));
    expect(await screen.findByText('测试精选歌单')).toBeInTheDocument();

    // Start reload, then cancel
    fireEvent.click(screen.getByRole('button', { name: '解析' }));
    expect(screen.getByRole('button', { name: '取消当前请求' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '取消当前请求' }));

    // Resolve stale promise late — should be ignored
    await act(async () => {
      resolvePending({
        success: false,
        error: { code: 'UPSTREAM_ERROR', message: 'late fail' },
      });
    });

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('测试精选歌单')).toBeInTheDocument();
  });

  it('retains existing playlist and shows inline StatusAlert with retry when re-parse fails', async () => {
    vi.spyOn(client, 'parsePlaylist')
      .mockResolvedValueOnce({
        success: true,
        data: mockSamplePlaylist,
      })
      .mockResolvedValueOnce({
        success: false,
        error: { code: 'UPSTREAM_ERROR', message: 'Temporary error' },
      })
      .mockResolvedValueOnce({
        success: true,
        data: { ...mockSamplePlaylist, name: '重试恢复后的歌单' },
      });

    render(<App />);
    const input = screen.getByPlaceholderText(/粘贴公开歌单链接/);
    fireEvent.change(input, { target: { value: 'https://y.qq.com/n/ryqq/playlist/9044196528' } });
    fireEvent.click(screen.getByRole('button', { name: '解析' }));

    expect(await screen.findByText('测试精选歌单')).toBeInTheDocument();

    // Re-parse fails
    fireEvent.click(screen.getByRole('button', { name: '解析' }));

    const alert = await screen.findByTestId('status-alert-error');
    expect(alert).toBeInTheDocument();
    // Old playlist title stays visible inside ResultPaper
    expect(screen.getByText('测试精选歌单')).toBeInTheDocument();

    // Retry from inline StatusAlert recovers
    fireEvent.click(screen.getByRole('button', { name: '🔄 点击重试' }));
    expect(await screen.findByText('重试恢复后的歌单')).toBeInTheDocument();
    expect(screen.queryByTestId('status-alert-error')).not.toBeInTheDocument();
  });

  it('retains collection and preserves platform on drilldown failure retry without falling into disambiguation', async () => {
    vi.spyOn(client, 'fetchUserPlaylists').mockResolvedValueOnce({
      success: true,
      data: {
        platform: 'netease',
        userId: '1825474783',
        nickname: '冷汐QwQ',
        total: 1,
        playlists: [
          {
            id: '2756674066',
            name: '我喜欢的音乐',
            trackCount: 15,
            sourceUrl: '',
          },
        ],
      },
    });

    const parseSpy = vi
      .spyOn(client, 'parsePlaylist')
      .mockResolvedValueOnce({
        success: false,
        error: { code: 'UPSTREAM_TIMEOUT', message: 'Timeout' },
      })
      .mockResolvedValueOnce({
        success: true,
        data: { ...mockSamplePlaylist, platform: 'netease', name: '钻取成功歌单' },
      });

    render(<App />);
    const input = screen.getByPlaceholderText(/粘贴公开歌单链接/) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'https://music.163.com/user/home?id=1825474783' } });
    fireEvent.click(screen.getByRole('button', { name: '解析' }));

    expect(await screen.findByText('冷汐QwQ 的音乐手账', {}, { timeout: 5000 })).toBeInTheDocument();

    fireEvent.click(screen.getByText(/查看歌曲/));
    expect(await screen.findByTestId('status-alert-error')).toBeInTheDocument();
    // Collection stays visible and inputUrl is not overwritten by bare numeric id
    expect(screen.getByText('冷汐QwQ 的音乐手账')).toBeInTheDocument();
    expect(input.value).toBe('https://music.163.com/user/home?id=1825474783');

    // Retry preserves 'netease' platform instead of numeric disambiguation
    fireEvent.click(screen.getByRole('button', { name: '🔄 点击重试' }));
    expect(await screen.findByText('钻取成功歌单')).toBeInTheDocument();
    expect(parseSpy).toHaveBeenNthCalledWith(2, '2756674066', expect.any(AbortSignal), 'netease');
  });

  it('[P0-6] resets UserPlaylistsPaper internal selection state when switching to a different user', async () => {
    vi.spyOn(client, 'fetchUserPlaylists')
      .mockResolvedValueOnce({
        success: true,
        data: {
          platform: 'qqmusic',
          userId: '10001',
          nickname: '用户A',
          total: 2,
          playlists: [
            { id: 'a1', name: '歌单A1', trackCount: 5, sourceUrl: 'https://y.qq.com/n/ryqq/playlist/111' },
            { id: 'a2', name: '歌单A2', trackCount: 5, sourceUrl: 'https://y.qq.com/n/ryqq/playlist/222' },
          ],
        },
      })
      .mockResolvedValueOnce({
        success: true,
        data: {
          platform: 'qqmusic',
          userId: '20002',
          nickname: '用户B',
          total: 1,
          playlists: [
            { id: 'b1', name: '歌单B1', trackCount: 8, sourceUrl: 'https://y.qq.com/n/ryqq/playlist/333' },
          ],
        },
      });

    render(<App />);
    const input = screen.getByPlaceholderText(/粘贴公开歌单链接/);

    fireEvent.change(input, { target: { value: 'https://y.qq.com/portal/profile.html?uin=10001' } });
    fireEvent.click(screen.getByRole('button', { name: '解析' }));
    expect(await screen.findByText('用户A 的音乐手账', {}, { timeout: 5000 })).toBeInTheDocument();

    // Deselect all for user A
    fireEvent.click(screen.getByRole('button', { name: '取消全选' }));
    expect(screen.getByRole('button', { name: /一键打包导出选中歌单 \(0\)/ })).toBeDisabled();

    // Switch to user B: component key changes so selection resets cleanly to user B's playlists
    fireEvent.change(input, { target: { value: 'https://y.qq.com/portal/profile.html?uin=20002' } });
    fireEvent.click(screen.getByRole('button', { name: '解析' }));
    expect(await screen.findByText('用户B 的音乐手账', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /一键打包导出选中歌单 \(1\)/ })).toBeEnabled();
  });

  it('[P0-7] shows KuGou QR login button on inline error when ResultPaper already exists and retries after auth', async () => {
    localStorage.clear();
    vi.spyOn(client, 'parsePlaylist').mockResolvedValueOnce({
      success: true,
      data: mockSamplePlaylist,
    });
    vi.spyOn(client, 'fetchKugouQrCode').mockResolvedValue({
      success: true,
      data: {
        qrcode: 'qr-inline',
        qrcodeImg: 'data:image/png;base64,inline_qr',
        loginUrl: 'https://h5.kugou.com/test',
        expiresAt: Date.now() + 300000,
      },
    });
    const fetchUserSpy = vi.spyOn(client, 'fetchUserPlaylists').mockResolvedValueOnce({
      success: true,
      data: {
        platform: 'kugou',
        userId: '1425711902',
        nickname: '酷狗用户',
        total: 1,
        playlists: [
          { id: '2', name: '酷狗我喜欢', trackCount: 10, sourceUrl: 'https://m.kugou.com/songlist/?listid=2' },
        ],
      },
    });

    render(<App />);
    const input = screen.getByPlaceholderText(/粘贴公开歌单链接/);

    // 1. Load an existing playlist first
    fireEvent.change(input, { target: { value: 'https://y.qq.com/n/ryqq/playlist/9044196528' } });
    fireEvent.click(screen.getByRole('button', { name: '解析' }));
    expect(await screen.findByTestId('playlist-summary')).toBeInTheDocument();

    // 2. Submit KuGou user URL while logged out -> inline error inside ResultPaper must expose QR button
    fireEvent.change(input, { target: { value: 'https://m.kugou.com/user?uid=1425711902' } });
    fireEvent.click(screen.getByRole('button', { name: '解析' }));

    const authBtn = await screen.findByRole('button', { name: '📱 立即扫码连接' });
    expect(authBtn).toBeInTheDocument();

    // 3. Clicking opens the KuGou auth modal
    fireEvent.click(authBtn);
    expect(await screen.findByText('酷狗音乐 · 扫码解锁', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(fetchUserSpy).not.toHaveBeenCalled();
  });

  it('return to batch cancels in-flight single-playlist reload so late response does not hijack view', async () => {
    let resolveLateReload: (val: any) => void = () => {};
    vi.spyOn(client, 'fetchUserPlaylists').mockResolvedValueOnce({
      success: true,
      data: {
        platform: 'netease',
        userId: '1825474783',
        nickname: '冷汐QwQ',
        total: 1,
        playlists: [
          {
            id: '2756674066',
            name: '我喜欢的音乐',
            trackCount: 15,
            sourceUrl: 'https://music.163.com/playlist?id=2756674066',
          },
        ],
      },
    });

    vi.spyOn(client, 'parsePlaylist')
      .mockResolvedValueOnce({
        success: true,
        data: mockSamplePlaylist,
      })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveLateReload = resolve;
          }),
      );

    render(<App />);
    const input = screen.getByPlaceholderText(/粘贴公开歌单链接/);
    fireEvent.change(input, { target: { value: 'https://music.163.com/user/home?id=1825474783' } });
    fireEvent.click(screen.getByRole('button', { name: '解析' }));

    expect(await screen.findByText('冷汐QwQ 的音乐手账', {}, { timeout: 5000 })).toBeInTheDocument();

    // Drill down to single
    fireEvent.click(screen.getByText(/查看歌曲/));
    expect(await screen.findByTestId('playlist-summary')).toBeInTheDocument();

    // Start a new parse while on single view, then immediately return to batch
    fireEvent.click(screen.getByRole('button', { name: '解析' }));
    const returnBtn = screen.getAllByText(/返回歌单合集/)[0];
    fireEvent.click(returnBtn);

    expect(await screen.findByText('冷汐QwQ 的音乐手账')).toBeInTheDocument();

    // Late resolution must be ignored and must not switch back to single view
    await act(async () => {
      resolveLateReload({
        success: true,
        data: { ...mockSamplePlaylist, name: '迟到的劫持歌单' },
      });
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText('迟到的劫持歌单')).not.toBeInTheDocument();
    expect(screen.getByText('冷汐QwQ 的音乐手账')).toBeInTheDocument();
  });
});


