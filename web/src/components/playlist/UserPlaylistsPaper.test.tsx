import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { UserPlaylistsPaper } from './UserPlaylistsPaper';
import { LanguageProvider } from '../../i18n';
import type { Playlist, UserPlaylistsData } from '../../api/types';
import * as batchExportUtils from '../../utils/batchExport';
import * as apiClient from '../../api/client';

describe('UserPlaylistsPaper Component', () => {
  const mockUserData: UserPlaylistsData = {
    platform: 'qqmusic',
    userId: '10001',
    nickname: '音乐爱好者小明',
    total: 2,
    playlists: [
      {
        id: '1001',
        name: '民谣时光',
        trackCount: 25,
        listenNum: 1200,
        sourceUrl: 'https://y.qq.com/n/ryqq/playlist/1001',
      },
      {
        id: '1002',
        name: '经典老歌',
        trackCount: 40,
        listenNum: 5400,
        sourceUrl: 'https://y.qq.com/n/ryqq/playlist/1002',
      },
    ],
  };

  beforeEach(() => {
    window.URL.createObjectURL = vi.fn(() => 'blob:mock-url');
    window.URL.revokeObjectURL = vi.fn();
  });

  it('renders user header, count, playlists, and export options', () => {
    const handleReset = vi.fn();
    const handleSelectSingle = vi.fn();

    render(
      <LanguageProvider defaultLanguage="zh-CN">
        <UserPlaylistsPaper
          userData={mockUserData}
          onReset={handleReset}
          onSelectSinglePlaylist={handleSelectSingle}
        />
      </LanguageProvider>,
    );

    // Check title and sticker
    expect(screen.getByText(/歌单收藏册/)).toBeInTheDocument();
    expect(screen.getByText(/QQ 号: 10001/)).toBeInTheDocument();
    expect(screen.getByText('音乐爱好者小明 的音乐手账')).toBeInTheDocument();
    expect(screen.getByText(/共 2 个公开歌单/)).toBeInTheDocument();
    expect(screen.getByText(/累计 65 首歌曲/)).toBeInTheDocument();

    // Check playlist rows
    expect(screen.getByText('民谣时光')).toBeInTheDocument();
    expect(screen.getByText('经典老歌')).toBeInTheDocument();

    // Check batch export button
    expect(screen.getByText(/一键打包导出选中歌单/)).toBeInTheDocument();
  });

  it('supports selecting single playlist to drilldown', () => {
    const handleSelectSingle = vi.fn();

    render(
      <LanguageProvider defaultLanguage="zh-CN">
        <UserPlaylistsPaper
          userData={mockUserData}
          onReset={vi.fn()}
          onSelectSinglePlaylist={handleSelectSingle}
        />
      </LanguageProvider>,
    );

    const drilldownButtons = screen.getAllByText(/查看歌曲/);
    expect(drilldownButtons.length).toBe(2);
    fireEvent.click(drilldownButtons[0]);
    expect(handleSelectSingle).toHaveBeenCalledWith(
      mockUserData.playlists[0].sourceUrl || mockUserData.playlists[0].id,
      'qqmusic',
    );
  });

  it('renders NetEase user header with NetEase UID and brand sticker', () => {
    const mockNeteaseUser: UserPlaylistsData = {
      platform: 'netease',
      userId: '1825474783',
      nickname: '冷汐QwQ',
      total: 1,
      playlists: [
        {
          id: '2756674066',
          name: '我喜欢的音乐',
          trackCount: 15,
          listenNum: 300,
          sourceUrl: 'https://music.163.com/#/playlist?id=2756674066',
        },
      ],
    };

    render(
      <LanguageProvider defaultLanguage="zh-CN">
        <UserPlaylistsPaper
          userData={mockNeteaseUser}
          onReset={vi.fn()}
          onSelectSinglePlaylist={vi.fn()}
        />
      </LanguageProvider>,
    );

    expect(screen.getByText('网易云音乐 · 歌单收藏册')).toBeInTheDocument();
    expect(screen.getByText(/网易云 UID: 1825474783/)).toBeInTheDocument();
    expect(screen.getByText('冷汐QwQ 的音乐手账')).toBeInTheDocument();
  });

  it('renders KuGou user header with KuGou UID and brand sticker, and drills down with kugou platform', () => {
    const mockKugouUser: UserPlaylistsData = {
      platform: 'kugou',
      userId: '1425711902',
      nickname: '冷汐',
      total: 2,
      playlists: [
        {
          id: '2',
          name: '我喜欢',
          trackCount: 124,
          sourceUrl: 'https://m.kugou.com/songlist/?listid=2',
        },
        {
          id: '4',
          name: '戏愁的私密歌单',
          trackCount: 42,
          sourceUrl: 'https://m.kugou.com/songlist/?listid=4',
        },
      ],
    };

    const handleSelectSingle = vi.fn();

    render(
      <LanguageProvider defaultLanguage="zh-CN">
        <UserPlaylistsPaper
          userData={mockKugouUser}
          onReset={vi.fn()}
          onSelectSinglePlaylist={handleSelectSingle}
        />
      </LanguageProvider>,
    );

    expect(screen.getByText('酷狗音乐 · 歌单收藏册')).toBeInTheDocument();
    expect(screen.getByText(/酷狗 ID: 1425711902/)).toBeInTheDocument();
    expect(screen.getByText('冷汐 的音乐手账')).toBeInTheDocument();
    expect(screen.getByText(/共 2 个公开歌单/)).toBeInTheDocument();
    expect(screen.getByText('戏愁的私密歌单')).toBeInTheDocument();

    const drilldownButtons = screen.getAllByText(/查看歌曲/);
    fireEvent.click(drilldownButtons[1]);
    expect(handleSelectSingle).toHaveBeenCalledWith(
      'https://m.kugou.com/songlist/?listid=4',
      'kugou',
    );
  });

  it('safely recovers when sourceUrl is bare /songlist/ and builds cloudlist listid URL', () => {
    const mockKugouUser: UserPlaylistsData = {
      platform: 'kugou',
      userId: '1425711902',
      nickname: '冷汐',
      total: 1,
      playlists: [
        {
          id: '10',
          name: '冷汐的私密歌单',
          trackCount: 30,
          sourceUrl: 'https://www.kugou.com/songlist/',
        },
      ],
    };

    const handleSelectSingle = vi.fn();

    render(
      <LanguageProvider defaultLanguage="zh-CN">
        <UserPlaylistsPaper
          userData={mockKugouUser}
          onReset={vi.fn()}
          onSelectSinglePlaylist={handleSelectSingle}
        />
      </LanguageProvider>,
    );

    const drilldownButtons = screen.getAllByText(/查看歌曲/);
    fireEvent.click(drilldownButtons[0]);
    expect(handleSelectSingle).toHaveBeenCalledWith(
      'https://m.kugou.com/songlist/?listid=10',
      'kugou',
    );
  });

  it('renders detailed failure banner with error code and playlist info when batch export fails', async () => {
    const batchExportUtils = await import('../../utils/batchExport');
    vi.spyOn(batchExportUtils, 'fetchMultiplePlaylists').mockResolvedValueOnce({
      successfulPlaylists: [],
      failedCount: 1,
      failures: [
        {
          id: '12345',
          name: '失败测试歌单',
          code: 'NETWORK_ERROR',
          message: 'Failed to fetch',
        },
      ],
    });

    render(
      <LanguageProvider defaultLanguage="zh-CN">
        <UserPlaylistsPaper
          userData={mockUserData}
          onReset={vi.fn()}
          onSelectSinglePlaylist={vi.fn()}
        />
      </LanguageProvider>,
    );

    const exportBtn = screen.getByText(/一键打包导出选中歌单/);
    fireEvent.click(exportBtn);

    expect(await screen.findByText(/批量导出失败：所有 2 个歌单均未能获取/)).toBeInTheDocument();
    expect(screen.getByText(/失败测试歌单/)).toBeInTheDocument();
    expect(screen.getByText(/\[NETWORK_ERROR\] Failed to fetch/)).toBeInTheDocument();
  });
});

describe('UserPlaylistsPaper batch export cancellation & selection', () => {
  const twoPlaylists: UserPlaylistsData = {
    platform: 'qqmusic',
    userId: '10001',
    nickname: '音乐爱好者小明',
    total: 2,
    playlists: [
      { id: '1001', name: '民谣时光', trackCount: 25, sourceUrl: 'https://y.qq.com/n/ryqq/playlist/1001' },
      { id: '1002', name: '经典老歌', trackCount: 40, sourceUrl: 'https://y.qq.com/n/ryqq/playlist/1002' },
    ],
  };

  const fetchedPlaylists: Playlist[] = [
    {
      platform: 'qqmusic',
      id: '1001',
      name: '民谣时光',
      trackCount: 1,
      tracks: [{ index: 1, title: '南山南', artist: '马頔', album: '孤岛', durationMs: 240000 }],
    },
  ];

  beforeEach(() => {
    window.URL.createObjectURL = vi.fn(() => 'blob:mock-url');
    window.URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const renderPaper = (userData: UserPlaylistsData) =>
    render(
      <LanguageProvider defaultLanguage="zh-CN">
        <UserPlaylistsPaper userData={userData} onReset={vi.fn()} onSelectSinglePlaylist={vi.fn()} />
      </LanguageProvider>,
    );

  it('cancel does not download: no export, no banner, and the cancelled toast stays', async () => {
    let resolveFetch: (value: Awaited<ReturnType<typeof batchExportUtils.fetchMultiplePlaylists>>) => void = () => {};
    vi.spyOn(batchExportUtils, 'fetchMultiplePlaylists').mockImplementationOnce((targets, onProgress) => {
      onProgress?.({
        current: 1,
        total: targets.length,
        currentPlaylistName: targets[0].name,
        status: 'fetching',
        failedCount: 0,
      });
      return new Promise((resolve) => {
        resolveFetch = resolve;
      });
    });
    const xlsxSpy = vi.spyOn(batchExportUtils, 'exportToMultiSheetExcel').mockResolvedValue({ filename: 'x.xlsx' });
    const zipSpy = vi.spyOn(batchExportUtils, 'exportToZip').mockResolvedValue({ filename: 'x.zip' });
    const telemetrySpy = vi.spyOn(apiClient, 'recordBatchExportPlaylists').mockResolvedValue(undefined);

    renderPaper(twoPlaylists);
    fireEvent.click(screen.getByText(/一键打包导出选中歌单/));

    // Progress is shown with a cancel button while fetching.
    const cancelBtn = await screen.findByRole('button', { name: '取消' });
    fireEvent.click(cancelBtn);
    expect(screen.getByText('已取消批量导出')).toBeInTheDocument();

    // The fetch only settles after cancellation, with partial "successful" data.
    await act(async () => {
      resolveFetch({ successfulPlaylists: fetchedPlaylists, failedCount: 0, failures: [] });
    });

    expect(xlsxSpy).not.toHaveBeenCalled();
    expect(zipSpy).not.toHaveBeenCalled();
    expect(telemetrySpy).not.toHaveBeenCalled();
    expect(screen.queryByText(/批量导出完成/)).not.toBeInTheDocument();
    expect(screen.queryByText(/批量导出成功/)).not.toBeInTheDocument();
    expect(screen.getByText('已取消批量导出')).toBeInTheDocument();
  });

  it('cancel during zip packaging skips telemetry and success feedback', async () => {
    vi.spyOn(batchExportUtils, 'fetchMultiplePlaylists').mockImplementationOnce(async (targets, onProgress) => {
      onProgress?.({
        current: targets.length,
        total: targets.length,
        currentPlaylistName: targets[0].name,
        status: 'packaging',
        failedCount: 0,
      });
      return { successfulPlaylists: fetchedPlaylists, failedCount: 0, failures: [] };
    });
    let resolveZip: (value: { filename: string; aborted?: boolean }) => void = () => {};
    let zipSignal: AbortSignal | undefined;
    const zipSpy = vi.spyOn(batchExportUtils, 'exportToZip').mockImplementationOnce((_p, _n, _f, _pl, signal) => {
      zipSignal = signal;
      return new Promise((resolve) => {
        resolveZip = resolve;
      });
    });
    const telemetrySpy = vi.spyOn(apiClient, 'recordBatchExportPlaylists').mockResolvedValue(undefined);

    renderPaper(twoPlaylists);
    const radiogroup = screen.getByRole('radiogroup', { name: '批量打包导出' });
    expect(radiogroup).toBeInTheDocument();
    const jsonRadio = screen.getByRole('radio', { name: 'ZIP 压缩包 (JSON)' });
    expect(jsonRadio).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(jsonRadio);
    expect(jsonRadio).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByText(/一键打包导出选中歌单/));

    await waitFor(() => expect(zipSpy).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    expect(zipSignal?.aborted).toBe(true);

    await act(async () => {
      resolveZip({ filename: 'x.zip', aborted: true });
    });

    expect(telemetrySpy).not.toHaveBeenCalled();
    expect(screen.queryByText(/批量导出成功/)).not.toBeInTheDocument();
    expect(screen.getByText('已取消批量导出')).toBeInTheDocument();
  });

  it('aborts an in-flight batch export on unmount', async () => {
    let capturedSignal: AbortSignal | undefined;
    vi.spyOn(batchExportUtils, 'fetchMultiplePlaylists').mockImplementationOnce((_targets, _onProgress, signal) => {
      capturedSignal = signal;
      return new Promise(() => {});
    });

    const { unmount } = renderPaper(twoPlaylists);
    fireEvent.click(screen.getByText(/一键打包导出选中歌单/));
    await waitFor(() => expect(capturedSignal).toBeDefined());
    expect(capturedSignal?.aborted).toBe(false);

    unmount();
    expect(capturedSignal?.aborted).toBe(true);
  });

  it('select-all toggles correctly with more than 50 playlists', () => {
    const sixty: UserPlaylistsData = {
      platform: 'qqmusic',
      userId: '10001',
      nickname: '大户',
      total: 60,
      playlists: Array.from({ length: 60 }, (_, i) => ({
        id: `p${i + 1}`,
        name: `歌单 ${i + 1}`,
        trackCount: 10,
        sourceUrl: `https://y.qq.com/n/ryqq/playlist/p${i + 1}`,
      })),
    };

    renderPaper(sixty);
    const checkedCount = () =>
      screen.getAllByRole('checkbox').filter((el) => (el as HTMLInputElement).checked).length;

    // Initial state pre-selects the first 50 (the cap), which counts as "all selected".
    expect(checkedCount()).toBe(50);
    expect(screen.getByRole('button', { name: '取消全选' })).toBeInTheDocument();

    // Clear, then select all again: only the first 50 are ticked and the cap toast appears once.
    fireEvent.click(screen.getByRole('button', { name: '取消全选' }));
    expect(checkedCount()).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: /全选/ }));
    expect(checkedCount()).toBe(50);
    expect(screen.getByText('为保障导出稳定性，已自动勾选前 50 个歌单')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '取消全选' })).toBeInTheDocument();

    // A second click on the same button clears the selection (previously stuck at 50 ≠ 60).
    fireEvent.click(screen.getByRole('button', { name: '取消全选' }));
    expect(checkedCount()).toBe(0);
  });

  it('prevents double-click duplicate batch export via isExportingRef and shows packaging progress copy', async () => {
    let resolveFetch: (value: Awaited<ReturnType<typeof batchExportUtils.fetchMultiplePlaylists>>) => void = () => {};
    let resolveExcel: (value: { filename: string }) => void = () => {};
    const fetchSpy = vi
      .spyOn(batchExportUtils, 'fetchMultiplePlaylists')
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFetch = resolve;
          }),
      );
    vi.spyOn(batchExportUtils, 'exportToMultiSheetExcel').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveExcel = resolve;
        }),
    );

    renderPaper(twoPlaylists);
    const btn = screen.getByText(/一键打包导出选中歌单/);
    // Rapid double click before state re-render
    fireEvent.click(btn);
    fireEvent.click(btn);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveFetch({ successfulPlaylists: fetchedPlaylists, failedCount: 0, failures: [] });
    });

    expect(await screen.findByText(/正在打包生成文件/)).toBeInTheDocument();

    await act(async () => {
      resolveExcel({ filename: 'done.xlsx' });
    });
  });

  it('forwards onOpenKugouAuth to inline ParseErrorAlert for KuGou auth errors', () => {
    const onOpenKugouAuth = vi.fn();
    render(
      <LanguageProvider defaultLanguage="zh-CN">
        <UserPlaylistsPaper
          userData={twoPlaylists}
          onReset={vi.fn()}
          onSelectSinglePlaylist={vi.fn()}
          inlineError={{
            code: 'FORBIDDEN',
            message: 'Kugou auth required',
            details: { authRequired: true, platform: 'kugou' },
          }}
          onRetry={vi.fn()}
          onOpenKugouAuth={onOpenKugouAuth}
        />
      </LanguageProvider>,
    );

    const authBtn = screen.getByRole('button', { name: '📱 立即扫码连接' });
    fireEvent.click(authBtn);
    expect(onOpenKugouAuth).toHaveBeenCalledTimes(1);
  });
});


