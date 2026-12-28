import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { kuwoProvider } from './index';
import { matchesKuwoInput, extractKuwoPlaylistId, extractKuwoPlaylistIdAsync, isKuwoShortLink } from './input';
import { normalizeKuwoTrack, normalizeKuwoPlaylist } from './normalize';
import { fetchKuwoPlaylist } from './client';
import { ProviderError } from '../../models/playlist';
import type { RawKuwoPlaylistResponse, RawKuwoSong } from './types';

describe('Kuwo Music Provider — Input Matching & ID Extraction', () => {
  it('matches valid Kuwo Web & H5 URLs', () => {
    expect(matchesKuwoInput('https://www.kuwo.cn/playlist_detail/2311665489')).toBe(true);
    expect(matchesKuwoInput('http://kuwo.cn/playlist_detail/3003374223')).toBe(true);
    expect(matchesKuwoInput('https://m.kuwo.cn/newh5app/playlist_detail/2311665489?t=plantform&from=ar')).toBe(true);
    expect(matchesKuwoInput('https://m.kuwo.cn/playlist_detail/2311665489')).toBe(true);
    expect(matchesKuwoInput('【歌单】我喜欢听 https://m.kuwo.cn/newh5app/playlist_detail/2311665489 来自酷我音乐')).toBe(true);
  });

  it('rejects unrelated URLs', () => {
    expect(matchesKuwoInput('https://music.163.com/#/playlist?id=123')).toBe(false);
    expect(matchesKuwoInput('https://y.qq.com/n/ryqq/playlist/123')).toBe(false);
    expect(matchesKuwoInput('https://www.kugou.com/songlist/123/')).toBe(false);
    expect(matchesKuwoInput('')).toBe(false);
  });

  it('extracts playlist ID accurately', () => {
    expect(extractKuwoPlaylistId('https://www.kuwo.cn/playlist_detail/2311665489')).toBe('2311665489');
    expect(extractKuwoPlaylistId('https://m.kuwo.cn/newh5app/playlist_detail/3003374223?t=plantform&from=ar')).toBe('3003374223');
    expect(extractKuwoPlaylistId('http://kuwo.cn/api/www/playlist/playListInfo?pid=2311665489')).toBe('2311665489');
    expect(extractKuwoPlaylistId('2311665489')).toBe('2311665489');
    expect(extractKuwoPlaylistId('【歌单】我喜欢听 https://m.kuwo.cn/newh5app/playlist_detail/2311665489 来自酷我音乐')).toBe('2311665489');
  });

  it('provider extractId returns string or null gracefully', () => {
    expect(kuwoProvider.extractId('https://www.kuwo.cn/playlist_detail/2311665489')).toBe('2311665489');
    expect(kuwoProvider.extractId('invalid-url-without-id')).toBeNull();
  });

  it('rejects Kuwo single songs, Bodian Music, and Douban FM URLs as non-playlist resources', () => {
    expect(() => extractKuwoPlaylistId('http://www.kuwo.cn/yinyue/204740760')).toThrowError(ProviderError);
    expect(() =>
      extractKuwoPlaylistId('https://h5app.kuwo.cn/m/bodian/collection.html?uid=20931810&playlistId=59292698'),
    ).toThrowError(ProviderError);
    expect(() =>
      extractKuwoPlaylistId('https://doubanfm.kuwo.cn/m/playlist.html?id=8590588821'),
    ).toThrowError(ProviderError);
  });

  it('recognizes and resolves t.kuwo.cn short links', async () => {
    expect(isKuwoShortLink('https://t.kuwo.cn/abc123')).toBe(true);
    expect(kuwoProvider.isShortLink?.('https://t.kuwo.cn/abc123')).toBe(true);

    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockResolvedValueOnce({
      status: 302,
      headers: new Headers({ location: 'https://www.kuwo.cn/playlist_detail/2311665489' }),
    });
    try {
      const id = await extractKuwoPlaylistIdAsync('https://t.kuwo.cn/abc123');
      expect(id).toBe('2311665489');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe('Kuwo Music Provider — Data Normalization', () => {
  it('normalizes raw tracks correctly with HTML unescaping and VIP detection', () => {
    const rawSong: RawKuwoSong = {
      rid: 332106,
      name: '你若成风 &amp; 晴天',
      artist: '许嵩 &amp; 莫诗旎',
      album: '许嵩&lt;早期单曲集&gt;',
      duration: 221,
      pic: 'https://img.kuwo.cn/pic.jpg',
      releaseDate: '2007-06-02',
      isListenFee: true,
      online: 1,
    };

    const track = normalizeKuwoTrack(rawSong, 1);
    expect(track.index).toBe(1);
    expect(track.id).toBe('332106');
    expect(track.title).toBe('你若成风 & 晴天');
    expect(track.artist).toBe('许嵩 & 莫诗旎');
    expect(track.album).toBe('许嵩<早期单曲集>');
    expect(track.durationMs).toBe(221000);
    expect(track.coverUrl).toBe('https://img.kuwo.cn/pic.jpg');
    expect(track.releaseDate).toBe('2007-06-02');
    expect(track.isVip).toBe(true);
    expect(track.isAvailable).toBe(true);
    expect(track.status).toBe('vip');
    expect(track.statusText).toBe('VIP专享');
    expect(track.sourceUrl).toBe('https://www.kuwo.cn/play_detail/332106');
  });

  it('marks offline songs as unplayable and playable songs with statusText', () => {
    const rawSong: RawKuwoSong = {
      rid: 99999,
      name: '下架曲目',
      artist: '测试歌手',
      online: 0,
    };

    const track = normalizeKuwoTrack(rawSong, 2);
    expect(track.isAvailable).toBe(false);
    expect(track.status).toBe('unplayable');
    expect(track.statusText).toBe('下架/无版权');

    const playableTrack = normalizeKuwoTrack(
      { rid: 100000, name: '免费曲目', artist: '歌手', online: 1 },
      3,
    );
    expect(playableTrack.status).toBe('playable');
    expect(playableTrack.statusText).toBe('正常');
  });

  it('normalizes playlist metadata properly', () => {
    const rawData = {
      name: '我喜欢听 &amp; 流行精选',
      uname: '冷汐O&amp;O',
      total: 100,
      img: 'https://img.kuwo.cn/cover.jpg',
      info: '这是歌单描述 &lt;简介&gt;',
      listencnt: 8888,
    };

    const playlist = normalizeKuwoPlaylist('2311665489', rawData, []);
    expect(playlist.platform).toBe('kuwo');
    expect(playlist.id).toBe('2311665489');
    expect(playlist.name).toBe('我喜欢听 & 流行精选');
    expect(playlist.creator).toBe('冷汐O&O');
    expect(playlist.trackCount).toBe(100);
    expect(playlist.coverUrl).toBe('https://img.kuwo.cn/cover.jpg');
    expect(playlist.description).toBe('这是歌单描述 <简介>');
    expect(playlist.playCount).toBe(8888);
    expect(playlist.sourceUrl).toBe('https://www.kuwo.cn/playlist_detail/2311665489');
  });

  it('aligns trackCount upward when actual fetched tracks exceed stale upstream raw.total', () => {
    const tracks = [
      normalizeKuwoTrack({ rid: 1, name: 'Song 1', artist: 'Artist 1' }, 1),
      normalizeKuwoTrack({ rid: 2, name: 'Song 2', artist: 'Artist 2' }, 2),
      normalizeKuwoTrack({ rid: 3, name: 'Song 3', artist: 'Artist 3' }, 3),
    ];
    const playlist = normalizeKuwoPlaylist('2311665489', { name: 'Drift Test', total: 2 }, tracks);
    expect(playlist.trackCount).toBe(3);
    expect(playlist.tracks).toHaveLength(3);
  });
});

describe('Kuwo Music Provider — Upstream Client & Fetch Flow', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    globalThis.fetch = originalFetch;
  });

  it('fetches and normalizes a single-page playlist successfully', async () => {
    const mockResponse: RawKuwoPlaylistResponse = {
      code: 200,
      curTime: Date.now(),
      data: {
        name: '单页测试歌单',
        uname: '测试创建者',
        total: 2,
        img: 'https://img.kuwo.cn/p.jpg',
        musicList: [
          { rid: 101, name: '歌曲1', artist: '歌手1', duration: 180, online: 1 },
          { rid: 102, name: '歌曲2', artist: '歌手2', duration: 200, online: 1 },
        ],
      },
    };

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => mockResponse,
    } as unknown as Response);

    const playlist = await fetchKuwoPlaylist('2311665489');
    expect(playlist.platform).toBe('kuwo');
    expect(playlist.name).toBe('单页测试歌单');
    expect(playlist.trackCount).toBe(2);
    expect(playlist.tracks).toHaveLength(2);
    expect(playlist.tracks[0].title).toBe('歌曲1');
    expect(playlist.tracks[1].title).toBe('歌曲2');
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });

  it('handles multi-page pagination for playlists with > 100 tracks', async () => {
    const page1Songs: RawKuwoSong[] = Array.from({ length: 100 }, (_, i) => ({
      rid: 1000 + i,
      name: `歌曲_${i + 1}`,
      artist: '歌手',
      duration: 180,
      online: 1,
    }));

    const page2Songs: RawKuwoSong[] = Array.from({ length: 50 }, (_, i) => ({
      rid: 2000 + i,
      name: `歌曲_${100 + i + 1}`,
      artist: '歌手',
      duration: 180,
      online: 1,
    }));

    globalThis.fetch = vi.fn().mockImplementation(async (url: string) => {
      const parsed = new URL(url);
      const pn = parsed.searchParams.get('pn');
      if (pn === '1') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            code: 200,
            data: {
              name: '大歌单测试',
              uname: '达人',
              total: 150,
              musicList: page1Songs,
            },
          }),
        };
      } else if (pn === '2') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            code: 200,
            data: {
              name: '大歌单测试',
              uname: '达人',
              total: 150,
              musicList: page2Songs,
            },
          }),
        };
      }
      return { ok: false, status: 404 };
    });

    const playlist = await kuwoProvider.parse('2311665489');
    expect(playlist.trackCount).toBe(150);
    expect(playlist.tracks).toHaveLength(150);
    expect(playlist.tracks[0].title).toBe('歌曲_1');
    expect(playlist.tracks[99].title).toBe('歌曲_100');
    expect(playlist.tracks[100].title).toBe('歌曲_101');
    expect(playlist.tracks[149].title).toBe('歌曲_150');
    expect(globalThis.fetch).toHaveBeenCalledTimes(2);
  });

  it('throws PLAYLIST_NOT_FOUND when upstream returns empty or non-existent playlist', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        code: 200,
        data: {
          name: '',
          uname: '',
          total: 0,
          musicList: [],
        },
      }),
    } as unknown as Response);

    await expect(fetchKuwoPlaylist('9999999999')).rejects.toThrow(ProviderError);
    await expect(fetchKuwoPlaylist('9999999999')).rejects.toMatchObject({
      code: 'PLAYLIST_NOT_FOUND',
      statusCode: 404,
    });
  });

  it('throws UPSTREAM_ERROR when network fails or returns 500', async () => {
    vi.useFakeTimers();
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
    } as unknown as Response);

    const p1 = fetchKuwoPlaylist('2311665489');
    const a1 = expect(p1).rejects.toMatchObject({
      code: 'UPSTREAM_ERROR',
      statusCode: 502,
    });
    await vi.runAllTimersAsync();
    await a1;
  });

  it('throws PARSE_ERROR when JSON is malformed', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => {
        throw new Error('Unexpected token < in JSON');
      },
    } as unknown as Response);

    await expect(fetchKuwoPlaylist('2311665489')).rejects.toThrow(ProviderError);
    await expect(fetchKuwoPlaylist('2311665489')).rejects.toMatchObject({
      code: 'PARSE_ERROR',
      statusCode: 502,
    });
  });

  it('recovers from transient 502 on page 1 via retry and degrades cleanly when page 2 fails', async () => {
    vi.useFakeTimers();
    const page1Songs: RawKuwoSong[] = Array.from({ length: 100 }, (_, i) => ({
      rid: 1000 + i,
      name: `歌曲_${i + 1}`,
      artist: '歌手',
      duration: 180,
      online: 1,
    }));

    let page1Attempts = 0;
    globalThis.fetch = vi.fn().mockImplementation(async (url: string) => {
      const parsed = new URL(url);
      if (parsed.hostname === 'm.kuwo.cn' && parsed.searchParams.get('pn') === '1') {
        page1Attempts++;
        if (page1Attempts === 1) {
          return { ok: false, status: 502 } as unknown as Response;
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            code: 200,
            data: { name: '海外波动测试歌单', uname: '测试', total: 150, musicList: page1Songs },
          }),
        } as unknown as Response;
      }
      return { ok: false, status: 502 } as unknown as Response;
    });

    const playlistPromise = fetchKuwoPlaylist('2311665489');
    await vi.runAllTimersAsync();
    const playlist = await playlistPromise;
    expect(page1Attempts).toBe(2);
    expect(playlist.trackCount).toBe(150);
    expect(playlist.tracks).toHaveLength(100);
    expect(playlist.retrieval).toEqual({
      mode: 'partial',
      reason: 'pagination_incomplete',
      expectedCount: 150,
      retrievedCount: 100,
    });
  });

  it('recovers cleanly via nplserver.kuwo.cn fallback (with 0-based paging) when m.kuwo.cn fails', async () => {
    vi.useFakeTimers();
    const { resetKuwoSessionForTest } = await import('./client');
    resetKuwoSessionForTest();

    const page1Npl = Array.from({ length: 100 }, (_, i) => ({
      id: String(1000 + i),
      name: `备用曲目_${i + 1}`,
      artist: '酷我歌手',
      duration: '180',
      online: '1',
    }));
    const page2Npl = Array.from({ length: 20 }, (_, i) => ({
      id: String(2000 + i),
      name: `备用曲目_${101 + i}`,
      artist: '酷我歌手',
      duration: '200',
      online: '1',
    }));

    let h5Calls = 0;
    const seenNplPns: string[] = [];
    globalThis.fetch = vi.fn().mockImplementation(async (url: string) => {
      const parsed = new URL(url);
      if (parsed.hostname === 'm.kuwo.cn') {
        h5Calls++;
        return { ok: false, status: 502 } as unknown as Response;
      }
      if (parsed.hostname === 'nplserver.kuwo.cn') {
        const pn = parsed.searchParams.get('pn') || '';
        seenNplPns.push(pn);
        if (pn === '0') {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              result: 'ok',
              title: '备用通道测试歌单',
              uname: '创建者',
              total: 120,
              musiclist: page1Npl,
            }),
          } as unknown as Response;
        }
        if (pn === '1') {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              result: 'ok',
              title: '备用通道测试歌单',
              uname: '创建者',
              total: 120,
              musiclist: page2Npl,
            }),
          } as unknown as Response;
        }
      }
      return { ok: false, status: 500 } as unknown as Response;
    });

    const playlistPromise = fetchKuwoPlaylist('2311665489');
    await vi.runAllTimersAsync();
    const playlist = await playlistPromise;
    expect(playlist.name).toBe('备用通道测试歌单');
    expect(playlist.trackCount).toBe(120);
    expect(playlist.tracks).toHaveLength(120);
    expect(playlist.tracks[100].title).toBe('备用曲目_101');
    expect((playlist as any).__providerPath).toBe('fallback');
    // Sticky session: page 2 goes straight to nplserver without re-burning m.kuwo.cn retries
    expect(seenNplPns).toEqual(['0', '1']);
    expect(h5Calls).toBe(3);
  });

  it('recovers via www.kuwo.cn CSRF + Secret fallback when m.kuwo.cn and nplserver fail', async () => {
    vi.useFakeTimers();
    const { resetKuwoSessionForTest, computeKuwoSecret } = await import('./client');
    resetKuwoSessionForTest();

    expect(computeKuwoSecret('testToken123')).toMatch(/^[0-9a-f]+$/);

    globalThis.fetch = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      const parsed = new URL(url);
      if (parsed.hostname === 'm.kuwo.cn' || parsed.hostname === 'nplserver.kuwo.cn') {
        return { ok: false, status: 502 } as unknown as Response;
      }
      if (parsed.hostname === 'www.kuwo.cn' && parsed.pathname === '/') {
        const headers = new Headers();
        (headers as unknown as { getSetCookie?: () => string[] }).getSetCookie = () => [
          'Hm_Iuvt_cdb524f42f23cer9b268564v7y735ewrq2324=mockCsrfToken123; Path=/',
        ];
        return { ok: true, status: 200, headers } as unknown as Response;
      }
      if (parsed.hostname === 'www.kuwo.cn' && parsed.pathname.includes('/api/www/playlist/playListInfo')) {
        const reqHeaders = (init?.headers || {}) as Record<string, string>;
        expect(reqHeaders.Cookie).toContain('Hm_Iuvt_cdb524f42f23cer9b268564v7y735ewrq2324=mockCsrfToken123');
        expect(reqHeaders.Secret).toBeTruthy();
        return {
          ok: true,
          status: 200,
          json: async () => ({
            code: 200,
            data: {
              name: '桌面CSRF通道恢复歌单',
              uname: '测试',
              total: 1,
              musicList: [{ rid: 501, name: 'Recovered Desktop Song', artist: 'Singer', online: 1 }],
            },
          }),
        } as unknown as Response;
      }
      return { ok: false, status: 500 } as unknown as Response;
    });

    const playlistPromise = fetchKuwoPlaylist('2311665489');
    await vi.runAllTimersAsync();
    const playlist = await playlistPromise;
    expect(playlist.name).toBe('桌面CSRF通道恢复歌单');
    expect(playlist.tracks).toHaveLength(1);
    expect((playlist as any).__providerPath).toBe('fallback');
    resetKuwoSessionForTest();
  });

  it('fails closed with INCOMPLETE_PLAYLIST on duplicate pagination replay', async () => {
    const page1Songs: RawKuwoSong[] = Array.from({ length: 100 }, (_, i) => ({
      rid: 1000 + i,
      name: `歌曲_${i + 1}`,
      artist: '歌手',
      duration: 180,
      online: 1,
    }));

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        code: 200,
        data: { name: '重放歌单', uname: '测试', total: 200, musicList: page1Songs },
      }),
    } as unknown as Response);

    await expect(fetchKuwoPlaylist('2311665489')).rejects.toMatchObject({
      code: 'INCOMPLETE_PLAYLIST',
      statusCode: 502,
    });
  });
});
