import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import {
  usePlaylistParser,
  resolveSinglePlatform,
  resolveUserPlatform,
  resolveShortLinkUserFallbackPlatform,
  type UsePlaylistParserOptions,
} from './usePlaylistParser';
import { PLATFORM_IDS, isSupportedPlatform, isUserPlaylistPlatform } from '../constants/platforms';
import * as client from '../api/client';
import type { Playlist, UserPlaylistsData } from '../api/types';

function createMockOptions(): UsePlaylistParserOptions {
  return {
    scrollToTop: vi.fn(),
    scrollToElement: vi.fn(),
    setCachedChannel: vi.fn(),
    getCachedChannel: vi.fn(),
    setViewMode: vi.fn(),
    openDisambiguation: vi.fn(),
    closeDisambiguation: vi.fn(),
    resetDisambiguation: vi.fn(),
    resetViewMode: vi.fn(),
    clearChannelCache: vi.fn(),
    saveScrollPosition: vi.fn(),
  };
}

describe('platform constants & usePlaylistParser helpers (A5.1 / A5.2)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('validates supported platforms and user-playlist platforms via single source of truth', () => {
    expect(PLATFORM_IDS).toEqual([
      'qqmusic',
      'netease',
      'kugou',
      'qishui',
      'kuwo',
      'migu',
      'spotify',
      'applemusic',
      'ytmusic',
    ]);
    for (const id of PLATFORM_IDS) {
      expect(isSupportedPlatform(id)).toBe(true);
    }
    expect(isSupportedPlatform('numeric')).toBe(false);
    expect(isSupportedPlatform('unknown')).toBe(false);
    expect(isSupportedPlatform(undefined)).toBe(false);

    expect(isUserPlaylistPlatform('qqmusic')).toBe(true);
    expect(isUserPlaylistPlatform('netease')).toBe(true);
    expect(isUserPlaylistPlatform('kugou')).toBe(true);
    expect(isUserPlaylistPlatform('qishui')).toBe(false);
    expect(isUserPlaylistPlatform('spotify')).toBe(false);
  });

  it('maps platforms cleanly via helper functions', () => {
    expect(resolveSinglePlatform('qishui')).toBe('qishui');
    expect(resolveSinglePlatform('ytmusic')).toBe('ytmusic');
    expect(resolveSinglePlatform('unknown')).toBeUndefined();
    expect(resolveSinglePlatform('unknown', 'qqmusic')).toBe('qqmusic');

    expect(resolveUserPlatform('netease')).toBe('netease');
    expect(resolveUserPlatform('kugou')).toBe('kugou');
    expect(resolveUserPlatform('spotify')).toBe('qqmusic');

    expect(resolveShortLinkUserFallbackPlatform('qqmusic')).toBe('qqmusic');
    expect(resolveShortLinkUserFallbackPlatform('netease')).toBe('netease');
    expect(resolveShortLinkUserFallbackPlatform('kugou')).toBe('kugou');
    expect(resolveShortLinkUserFallbackPlatform('qishui')).toBeNull();
    expect(resolveShortLinkUserFallbackPlatform('spotify')).toBeNull();
    expect(resolveShortLinkUserFallbackPlatform('applemusic')).toBeNull();
    expect(resolveShortLinkUserFallbackPlatform('migu')).toBeNull();
    expect(resolveShortLinkUserFallbackPlatform(undefined)).toBeNull();
  });

  it('does NOT fallback to NetEase user playlists when non-user short links fail', async () => {
    const parseSpy = vi.spyOn(client, 'parsePlaylist').mockResolvedValue({
      success: false,
      error: { code: 'PLAYLIST_NOT_FOUND', message: 'Not found' },
    });
    const userSpy = vi.spyOn(client, 'fetchUserPlaylists');
    const options = createMockOptions();

    const { result } = renderHook(() => usePlaylistParser(options));

    await act(async () => {
      await result.current.handleParse('https://qishui.douyin.com/s/iXHhKHhY/');
    });

    expect(parseSpy).toHaveBeenCalledTimes(1);
    expect(userSpy).not.toHaveBeenCalled();
    expect(result.current.state).toBe('error');
    expect(result.current.error?.code).toBe('PLAYLIST_NOT_FOUND');

    parseSpy.mockClear();
    await act(async () => {
      await result.current.handleParse('https://spotify.link/abcDEF');
    });
    expect(parseSpy).toHaveBeenCalledTimes(1);
    expect(userSpy).not.toHaveBeenCalled();

    parseSpy.mockClear();
    await act(async () => {
      await result.current.handleParse('https://c.migu.cn/0mp9YM');
    });
    expect(parseSpy).toHaveBeenCalledTimes(1);
    expect(userSpy).not.toHaveBeenCalled();
  });

  it('falls back to user playlists when a NetEase short link fails single parse', async () => {
    vi.spyOn(client, 'parsePlaylist').mockResolvedValueOnce({
      success: false,
      error: { code: 'PLAYLIST_NOT_FOUND', message: 'Not found' },
    });
    const mockUserData: UserPlaylistsData = {
      platform: 'netease',
      userId: '1825474783',
      nickname: '测试用户',
      total: 1,
      playlists: [
        {
          id: '101',
          name: '测试歌单',
          trackCount: 10,
          sourceUrl: 'https://music.163.com/#/playlist?id=101',
        },
      ],
    };
    const userSpy = vi.spyOn(client, 'fetchUserPlaylists').mockResolvedValueOnce({
      success: true,
      data: mockUserData,
    });
    const options = createMockOptions();

    const { result } = renderHook(() => usePlaylistParser(options));

    await act(async () => {
      await result.current.handleParse('https://163cn.tv/abcDEF');
    });

    expect(userSpy).toHaveBeenCalledWith('https://163cn.tv/abcDEF', expect.any(AbortSignal), 'netease');
    expect(result.current.state).toBe('success');
    expect(result.current.userPlaylists).toEqual(mockUserData);
    expect(options.setViewMode).toHaveBeenCalledWith('batch');
    expect(options.scrollToElement).toHaveBeenCalledWith('user-playlists');
  });

  it('preserves userPlaylists on drilldown and omits dead state and unused refs/setters', async () => {
    const mockUserData: UserPlaylistsData = {
      platform: 'qqmusic',
      userId: '10001',
      nickname: '合集用户',
      total: 1,
      playlists: [
        {
          id: '9044196528',
          name: '单曲合集',
          trackCount: 1,
          sourceUrl: 'https://y.qq.com/n/ryqq/playlist/9044196528',
        },
      ],
    };
    const mockPlaylist: Playlist = {
      platform: 'qqmusic',
      id: '9044196528',
      name: '单曲合集',
      trackCount: 1,
      tracks: [{ index: 1, title: '晴天', artist: '周杰伦' }],
    };

    vi.spyOn(client, 'fetchUserPlaylists').mockResolvedValueOnce({
      success: true,
      data: mockUserData,
    });
    vi.spyOn(client, 'parsePlaylist').mockResolvedValueOnce({
      success: true,
      data: mockPlaylist,
    });

    const options = createMockOptions();
    const { result } = renderHook(() => usePlaylistParser(options));

    // Verify dead state and unused refs/setters are not exposed
    expect(result.current).not.toHaveProperty('hasCollision');
    expect(result.current).not.toHaveProperty('setHasCollision');
    expect(result.current).not.toHaveProperty('setPlaylist');
    expect(result.current).not.toHaveProperty('setUserPlaylists');
    expect(result.current).not.toHaveProperty('setError');
    expect(result.current).not.toHaveProperty('setFeedbackSubmitted');
    expect(result.current).not.toHaveProperty('abortControllerRef');
    expect(result.current).not.toHaveProperty('requestIdRef');

    await act(async () => {
      await result.current.handleParse('https://y.qq.com/portal/profile.html?uin=10001');
    });
    expect(result.current.userPlaylists).toEqual(mockUserData);

    await act(async () => {
      await result.current.handleDrilldownToSingle('9044196528', 'qqmusic');
    });
    expect(result.current.playlist).toEqual(mockPlaylist);
    expect(result.current.userPlaylists).toEqual(mockUserData);
    expect(options.setViewMode).toHaveBeenLastCalledWith('single');
    expect(options.scrollToElement).toHaveBeenLastCalledWith('result');
  });

  it('silences 4-way numeric probes with isSample=true and records 1 authoritative resolve event', async () => {
    const parseSpy = vi.spyOn(client, 'parsePlaylist').mockImplementation(async (_id, _sig, platform) => {
      if (platform === 'qqmusic') {
        return {
          success: true,
          data: {
            platform: 'qqmusic',
            id: '9044196528',
            name: '唯一匹配歌单',
            trackCount: 1,
            tracks: [{ index: 1, title: '晴天', artist: '周杰伦' }],
          },
        };
      }
      return { success: false, error: { code: 'PLAYLIST_NOT_FOUND', message: 'Not found' } };
    });
    const userSpy = vi.spyOn(client, 'fetchUserPlaylists').mockResolvedValue({
      success: false,
      error: { code: 'USER_NOT_FOUND', message: 'Not found' },
    });
    const resolveEventSpy = vi.spyOn(client, 'recordResolveEvent').mockResolvedValue();

    const options = createMockOptions();
    const { result } = renderHook(() => usePlaylistParser(options));

    await act(async () => {
      await result.current.handleParse('9044196528');
    });

    expect(parseSpy).toHaveBeenCalledWith('9044196528', expect.any(AbortSignal), 'qqmusic', undefined, true);
    expect(parseSpy).toHaveBeenCalledWith('9044196528', expect.any(AbortSignal), 'netease', undefined, true);
    expect(userSpy).toHaveBeenCalledWith('9044196528', expect.any(AbortSignal), 'qqmusic', undefined, true);
    expect(userSpy).toHaveBeenCalledWith('9044196528', expect.any(AbortSignal), 'netease', undefined, true);
    expect(resolveEventSpy).toHaveBeenCalledTimes(1);
    expect(resolveEventSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        platform: 'qqmusic',
        outcome: 'success_playlist',
        trackCount: 1,
      }),
    );
  });

  it('does not record errors or allow feedback submission on plain invalid text', async () => {
    const feedbackSpy = vi.spyOn(client, 'submitFeedback').mockResolvedValue({ success: true });
    const options = createMockOptions();
    const { result } = renderHook(() => usePlaylistParser(options));

    await act(async () => {
      await result.current.handleParse('我为仙帝');
    });

    expect(result.current.state).toBe('error');
    expect(result.current.error?.details).toEqual({ reason: 'invalid_text' });

    await act(async () => {
      await result.current.handleFeedback();
    });
    expect(feedbackSpy).not.toHaveBeenCalled();
  });
});
