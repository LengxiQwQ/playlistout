import { describe, it, expect, vi } from 'vitest';
import { matchesNeteaseInput, extractNeteasePlaylistId, extractNeteaseUserId } from './input';
import {
  determineNeteaseTrackStatus,
  normalizeNeteaseTrack,
  normalizeNeteasePlaylist,
  type RawNeteaseSong,
  type RawNeteasePrivilege,
} from './normalize';

describe('NetEase Provider Input & Matching', () => {
  it('identifies valid NetEase inputs', () => {
    expect(matchesNeteaseInput('https://music.163.com/playlist?id=2756674066')).toBe(true);
    expect(matchesNeteaseInput('https://music.163.com/#/playlist?id=2756674066')).toBe(true);
    expect(matchesNeteaseInput('https://music.163.com/m/playlist?id=2756674066&creatorId=1825474783')).toBe(true);
    expect(matchesNeteaseInput('https://163cn.tv/bgpHWLfw')).toBe(true);
    expect(matchesNeteaseInput('https://y.music.163.com/m/playlist?id=2756674066')).toBe(true);
    expect(matchesNeteaseInput('分享歌单 https://music.163.com/playlist?id=2756674066 (来自网易云音乐)')).toBe(true);
  });

  it('rejects non-NetEase inputs', () => {
    expect(matchesNeteaseInput('https://y.qq.com/n/ryqq/playlist/9044196528')).toBe(false);
    expect(matchesNeteaseInput('https://open.spotify.com/playlist/123')).toBe(false);
    expect(matchesNeteaseInput('')).toBe(false);
  });

  it('extracts playlist ID from direct URLs and numeric IDs', async () => {
    expect(await extractNeteasePlaylistId('2756674066')).toBe('2756674066');
    expect(await extractNeteasePlaylistId('https://music.163.com/playlist?id=2756674066')).toBe('2756674066');
    expect(await extractNeteasePlaylistId('https://music.163.com/#/playlist?id=2756674066')).toBe('2756674066');
    expect(await extractNeteasePlaylistId('https://music.163.com/m/playlist?id=2756674066&creatorId=1825474783')).toBe('2756674066');
  });

  it('extracts playlist ID from shortlinks with and without protocol', async () => {
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = vi.fn().mockResolvedValue({
        status: 302,
        headers: new Headers({
          location: 'https://music.163.com/playlist?id=18429425523',
        }),
      });

      expect(await extractNeteasePlaylistId('https://163cn.tv/bhsHbRfW')).toBe('18429425523');
      expect(await extractNeteasePlaylistId('163cn.tv/bhsHbRfW')).toBe('18429425523');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('throws on invalid playlist inputs and user profile URLs', async () => {
    await expect(extractNeteasePlaylistId('not-a-link')).rejects.toThrow();
    await expect(extractNeteasePlaylistId('https://music.163.com/user?id=1825474783')).rejects.toThrow();
    await expect(extractNeteasePlaylistId('https://music.163.com/user/home?id=1825474783')).rejects.toThrow();
  });

  it('extracts user ID from direct profile URLs and rejects /song and /album URLs', async () => {
    expect(await extractNeteaseUserId('1825474783')).toBe('1825474783');
    expect(await extractNeteaseUserId('https://music.163.com/user/home?id=1825474783')).toBe('1825474783');
    expect(await extractNeteaseUserId('https://music.163.com/#/user/home?id=1825474783')).toBe('1825474783');
    expect(await extractNeteaseUserId('https://music.163.com/user?id=1825474783')).toBe('1825474783');
    expect(await extractNeteaseUserId('https://music.163.com/song?id=1825474783')).toBeNull();
    expect(await extractNeteaseUserId('https://music.163.com/#/song?id=1825474783')).toBeNull();
    expect(await extractNeteaseUserId('https://music.163.com/album?id=1825474783')).toBeNull();
    expect(await extractNeteaseUserId('https://music.163.com/#/album?id=1825474783')).toBeNull();
    expect(await extractNeteaseUserId('https://music.163.com/playlist?id=2756674066')).toBeNull();
  });
});

describe('NetEase Song Status & Normalization', () => {
  it('correctly classifies greyed out / unplayable / copyright expired tracks', () => {
    // 1. With takedown recommendation
    const takedownSong1: RawNeteaseSong = {
      id: 1,
      name: '我们的歌',
      fee: 0,
      noCopyrightRcmd: { type: 3, typeDesc: 'MV可播' },
    };
    const takedownPriv1: RawNeteasePrivilege = { id: 1, st: -100, pl: 0, cp: 0, subp: 0 };
    const status1 = determineNeteaseTrackStatus(takedownSong1, takedownPriv1);
    expect(status1.isAvailable).toBe(false);
    expect(status1.status).toBe('unplayable');
    expect(status1.statusText).toBe('下架/无版权');

    // 2. With cp === 0 and subp === 0 (without recommendation)
    const takedownSong2: RawNeteaseSong = { id: 2, name: '长安姑娘', fee: 0 };
    const takedownPriv2: RawNeteasePrivilege = { id: 2, st: -200, pl: 0, cp: 0, subp: 0 };
    const status2 = determineNeteaseTrackStatus(takedownSong2, takedownPriv2);
    expect(status2.isAvailable).toBe(false);
    expect(status2.status).toBe('unplayable');
    expect(status2.statusText).toBe('下架/无版权');

    // 3. With explicit st === -1
    const takedownSong3: RawNeteaseSong = { id: 3, name: '删除歌曲', fee: 0 };
    const takedownPriv3: RawNeteasePrivilege = { id: 3, st: -1, pl: 0 };
    const status3 = determineNeteaseTrackStatus(takedownSong3, takedownPriv3);
    expect(status3.isAvailable).toBe(false);
    expect(status3.status).toBe('unplayable');
    expect(status3.statusText).toBe('下架/无版权');
  });

  it('correctly classifies overseas geo-restricted tracks as normal playable domestically', () => {
    // Even if overseas IP receives st: -100 / st: -200 and pl: 0, if cp: 1 or subp: 1 it is playable domestically
    const geoSong: RawNeteaseSong = { id: 10, name: '大陆限定歌曲', fee: 0 };
    const geoPriv: RawNeteasePrivilege = { id: 10, st: -100, pl: 0, cp: 1, subp: 1 };
    const status = determineNeteaseTrackStatus(geoSong, geoPriv);
    expect(status.isAvailable).toBe(true);
    expect(status.isVip).toBe(false);
    expect(status.status).toBe('playable');
    expect(status.statusText).toBe('正常');

    // Or explicit geo rcmd
    const geoSong2: RawNeteaseSong = {
      id: 11,
      name: '地区限制歌曲',
      fee: 0,
      noCopyrightRcmd: { type: 1, typeDesc: '因国家或地区限制无法播放' },
    };
    const geoPriv2: RawNeteasePrivilege = { id: 11, st: -200, pl: 0 };
    const status2 = determineNeteaseTrackStatus(geoSong2, geoPriv2);
    expect(status2.isAvailable).toBe(true);
    expect(status2.isVip).toBe(false);
    expect(status2.status).toBe('playable');
    expect(status2.statusText).toBe('正常');
  });

  it('correctly classifies VIP tracks even when queried unauthenticated (st: -100)', () => {
    const vipSong: RawNeteaseSong = { id: 2, name: 'Skyfall', fee: 1 };
    const vipPriv: RawNeteasePrivilege = { id: 2, st: -100, pl: 0, cp: 1, subp: 1 };
    const status = determineNeteaseTrackStatus(vipSong, vipPriv);
    expect(status.isAvailable).toBe(true);
    expect(status.isVip).toBe(true);
    expect(status.status).toBe('vip');
    expect(status.statusText).toBe('VIP专享');
  });

  it('correctly classifies paid album tracks', () => {
    const paidSong: RawNeteaseSong = { id: 3, name: '数字专辑歌曲', fee: 4 };
    const paidPriv: RawNeteasePrivilege = { id: 3, st: 0, pl: 320000 };
    const status = determineNeteaseTrackStatus(paidSong, paidPriv);
    expect(status.isAvailable).toBe(true);
    expect(status.status).toBe('paid');
    expect(status.statusText).toBe('付费专辑');
  });

  it('correctly classifies standard playable tracks', () => {
    const normalSong: RawNeteaseSong = { id: 4, name: '普通免费歌曲', fee: 0 };
    const normalPriv: RawNeteasePrivilege = { id: 4, st: 0, pl: 320000 };
    const status = determineNeteaseTrackStatus(normalSong, normalPriv);
    expect(status.isAvailable).toBe(true);
    expect(status.status).toBe('playable');
    expect(status.statusText).toBe('正常');
  });

  it('normalizes track fields completely', () => {
    const rawSong: RawNeteaseSong = {
      id: 2123827852,
      name: 'みなごろし',
      ar: [{ id: 101, name: 'なきそ' }, { id: 102, name: '歌愛ユキ' }],
      al: { id: 201, name: 'みなごろし', picUrl: 'http://p4.music.126.net/test.jpg' },
      dt: 125294,
      fee: 8,
      noCopyrightRcmd: { type: 2, typeDesc: '其它版本可播' },
    };
    const priv: RawNeteasePrivilege = { id: 2123827852, st: -100, pl: 0, cp: 0, subp: 0 };

    const track = normalizeNeteaseTrack(rawSong, 1, priv);
    expect(track.index).toBe(1);
    expect(track.id).toBe('2123827852');
    expect(track.title).toBe('みなごろし');
    expect(track.artist).toBe('なきそ, 歌愛ユキ');
    expect(track.album).toBe('みなごろし');
    expect(track.durationMs).toBe(125294);
    expect(track.sourceUrl).toBe('https://music.163.com/#/song?id=2123827852');
    expect(track.coverUrl).toBe('https://p4.music.126.net/test.jpg');
    expect(track.isAvailable).toBe(false);
    expect(track.status).toBe('unplayable');
    expect(track.statusText).toBe('下架/无版权');
  });

  it('normalizes playlist metadata completely', () => {
    const detail = {
      id: 2756674066,
      name: '是冷汐呀233喜欢的音乐',
      creator: { userId: 1825474783, nickname: '是冷汐呀233' },
      coverImgUrl: 'http://p1.music.126.net/cover.jpg',
      trackCount: 613,
      playCount: 5857,
      createTime: 1555304659510,
      updateTime: 1727861572110,
      description: '测试简介',
      tags: ['流行', '二次元'],
    };

    const playlist = normalizeNeteasePlaylist(detail, []);
    expect(playlist.platform).toBe('netease');
    expect(playlist.id).toBe('2756674066');
    expect(playlist.name).toBe('是冷汐呀233喜欢的音乐');
    expect(playlist.creator).toBe('是冷汐呀233');
    expect(playlist.coverUrl).toBe('https://p1.music.126.net/cover.jpg');
    expect(playlist.trackCount).toBe(613);
    expect(playlist.playCount).toBe(5857);
    expect(playlist.tags).toEqual(['流行', '二次元']);
    expect(playlist.description).toBe('测试简介');
    // Timestamps converted to seconds (10 digits)
    expect(playlist.createTime).toBe(1555304659);
    expect(playlist.updateTime).toBe(1727861572);
  });

  describe('NetEase Completeness Verification', () => {
    it('throws FORBIDDEN with friendly message when playlist is set to private (code 401)', async () => {
      const originalFetch = globalThis.fetch;
      try {
        globalThis.fetch = vi.fn().mockResolvedValue({
          ok: true,
          json: async () => ({
            code: 401,
            message: '该歌单已被创建者设置为隐私',
          }),
        } as Response);

        const { fetchNeteasePlaylist } = await import('./client');
        await expect(fetchNeteasePlaylist('18476287173')).rejects.toThrowError(
          /该歌单已被创建者设置为隐私/
        );
      } finally {
        globalThis.fetch = originalFetch;
      }
    });
    it('skips missing tracks as partial (tracks_omitted) without fabricating placeholders and fails closed on 0 real tracks', async () => {
      const originalFetch = globalThis.fetch;
      try {
        globalThis.fetch = vi.fn()
          // 1. Playlist detail returns 2 trackIds: [101, 102]
          .mockResolvedValueOnce({
            ok: true,
            json: async () => ({
              code: 200,
              playlist: {
                id: 12345,
                name: '测试完整性歌单',
                trackCount: 2,
                trackIds: [{ id: 101 }, { id: 102 }],
              },
            }),
          } as Response)
          // 2. Song detail returns only 1 song: [101]
          .mockResolvedValueOnce({
            ok: true,
            json: async () => ({
              code: 200,
              songs: [{ id: 101, name: 'Song 101', ar: [{ name: 'Artist' }] }],
              privileges: [{ id: 101, fee: 0, st: 0, pl: 320000 }],
            }),
          } as Response)
          // 3. Retry on missing ID 102 still returns empty
          .mockResolvedValueOnce({
            ok: true,
            json: async () => ({
              code: 200,
              songs: [],
              privileges: [],
            }),
          } as Response)
          // 4. Fallback 2 (v1 detail returns empty)
          .mockResolvedValueOnce({
            ok: true,
            json: async () => ({
              code: 200,
              songs: [],
            }),
          } as Response)
          // 5. Fallback 3 (legacy playlist detail returns empty)
          .mockResolvedValueOnce({
            ok: true,
            json: async () => ({
              code: 200,
              result: { tracks: [] },
            }),
          } as Response);

        const { fetchNeteasePlaylist } = await import('./client');
        const playlist = await fetchNeteasePlaylist('12345');
        expect(playlist.tracks).toHaveLength(1);
        expect(playlist.tracks[0].title).toBe('Song 101');
        expect(playlist.trackCount).toBe(2);
        expect(playlist.retrieval).toEqual({
          mode: 'partial',
          reason: 'tracks_omitted',
          expectedCount: 2,
          retrievedCount: 1,
          skippedCount: 1,
        });

        // When 0 real tracks can be retrieved for non-empty trackIds, MUST fail closed with INCOMPLETE_PLAYLIST
        globalThis.fetch = vi.fn().mockImplementation(async (url: string) => {
          if (url.includes('/playlist/detail')) {
            return new Response(
              JSON.stringify({
                code: 200,
                playlist: {
                  id: 12346,
                  name: '零有效曲目歌单',
                  trackCount: 2,
                  trackIds: [{ id: 101 }, { id: 102 }],
                },
                result: { tracks: [] },
              }),
              { status: 200 },
            );
          }
          return new Response(JSON.stringify({ code: 200, songs: [], privileges: [] }), { status: 200 });
        });

        await expect(fetchNeteasePlaylist('12346')).rejects.toMatchObject({
          code: 'INCOMPLETE_PLAYLIST',
          statusCode: 502,
        });
      } finally {
        globalThis.fetch = originalFetch;
      }
    });

    it('gracefully handles NetEase cached trackCount discrepancy when all trackIds are retrieved', async () => {
      const originalFetch = globalThis.fetch;
      try {
        globalThis.fetch = vi.fn()
          // 1. Playlist detail returns 2 trackIds, but trackCount was 3 (1 purged song desync)
          .mockResolvedValueOnce({
            ok: true,
            json: async () => ({
              code: 200,
              playlist: {
                id: 99999,
                name: '计数不一致歌单',
                trackCount: 3,
                trackIds: [{ id: 101 }, { id: 102 }],
              },
            }),
          } as Response)
          // 2. Song detail returns both songs
          .mockResolvedValueOnce({
            ok: true,
            json: async () => ({
              code: 200,
              songs: [
                { id: 101, name: 'Song 101', ar: [{ name: 'Artist A' }] },
                { id: 102, name: 'Song 102', ar: [{ name: 'Artist B' }] },
              ],
              privileges: [
                { id: 101, fee: 0, st: 0, pl: 320000 },
                { id: 102, fee: 0, st: 0, pl: 320000 },
              ],
            }),
          } as Response);

        const { fetchNeteasePlaylist } = await import('./client');
        const playlist = await fetchNeteasePlaylist('99999');
        expect(playlist.trackCount).toBe(2);
        expect(playlist.tracks).toHaveLength(2);
        expect(playlist.tracks[0].title).toBe('Song 101');
        expect(playlist.tracks[1].title).toBe('Song 102');
      } finally {
        globalThis.fetch = originalFetch;
      }
    });

    it('throws UPSTREAM_TIMEOUT instead of false PLAYLIST_NOT_FOUND when upstream times out', async () => {
      const originalFetch = globalThis.fetch;
      try {
        const timeoutErr = new Error('Aborted');
        timeoutErr.name = 'AbortError';
        globalThis.fetch = vi.fn().mockRejectedValue(timeoutErr);

        const { fetchNeteasePlaylist } = await import('./client');
        await expect(fetchNeteasePlaylist('12345')).rejects.toThrowError(
          /Request to NetEase Music timed out/,
        );
      } finally {
        globalThis.fetch = originalFetch;
      }
    });

    it('degrades gracefully to partial export when only truncated inline tracks are present (Level 1 fallback)', async () => {
      const originalFetch = globalThis.fetch;
      try {
        globalThis.fetch = vi.fn().mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            code: 200,
            playlist: {
              id: 88888,
              name: '仅截断内联歌曲歌单',
              trackCount: 500,
              tracks: Array.from({ length: 10 }, (_, i) => ({
                id: i + 1,
                name: `Song ${i + 1}`,
                ar: [{ name: 'Artist' }],
              })),
            },
          }),
        } as Response);

        const { fetchNeteasePlaylist } = await import('./client');
        const playlist = await fetchNeteasePlaylist('88888');
        expect(playlist.trackCount).toBe(500);
        expect(playlist.tracks).toHaveLength(10);
        expect(playlist.retrieval).toEqual({
          mode: 'partial',
          reason: 'pagination_incomplete',
          expectedCount: 500,
          retrievedCount: 10,
        });

        globalThis.fetch = vi.fn().mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            code: 200,
            playlist: {
              id: 88889,
              name: '零内联歌曲歌单',
              trackCount: 500,
              tracks: [],
            },
          }),
        } as Response);

        await expect(fetchNeteasePlaylist('88889')).rejects.toMatchObject({
          code: 'INCOMPLETE_PLAYLIST',
          statusCode: 502,
        });
      } finally {
        globalThis.fetch = originalFetch;
      }
    });

    it('marks partial tracks_omitted when upstream omits a small percentage of tracks in large playlists', async () => {
      const originalFetch = globalThis.fetch;
      try {
        const totalTracks = 100;
        const trackIds = Array.from({ length: totalTracks }, (_, i) => ({ id: i + 1 }));
        const returnedSongs = trackIds.slice(0, 98).map((t) => ({
          id: t.id,
          name: `Song ${t.id}`,
          ar: [{ name: 'Artist' }],
        }));
        const returnedPrivs = trackIds.slice(0, 98).map((t) => ({
          id: t.id,
          fee: 0,
          st: 0,
          pl: 320000,
        }));

        globalThis.fetch = vi.fn()
          .mockResolvedValueOnce({
            ok: true,
            json: async () => ({
              code: 200,
              playlist: {
                id: 77777,
                name: '大型容错歌单',
                trackCount: totalTracks,
                trackIds,
              },
            }),
          } as Response)
          .mockResolvedValueOnce({
            ok: true,
            json: async () => ({
              code: 200,
              songs: returnedSongs,
              privileges: returnedPrivs,
            }),
          } as Response)
          .mockResolvedValueOnce({
            ok: true,
            json: async () => ({
              code: 200,
              songs: [],
              privileges: [],
            }),
          } as Response)
          .mockResolvedValueOnce({
            ok: true,
            json: async () => ({
              code: 200,
              songs: [],
            }),
          } as Response)
          .mockResolvedValueOnce({
            ok: true,
            json: async () => ({
              code: 200,
              result: { tracks: [] },
            }),
          } as Response);

        const { fetchNeteasePlaylist } = await import('./client');
        const playlist = await fetchNeteasePlaylist('77777');
        expect(playlist.tracks).toHaveLength(98);
        expect(playlist.trackCount).toBe(100);
        expect(playlist.retrieval).toEqual({
          mode: 'partial',
          reason: 'tracks_omitted',
          expectedCount: 100,
          retrievedCount: 98,
          skippedCount: 2,
        });
      } finally {
        globalThis.fetch = originalFetch;
      }
    });

    it('preserves successful chunks via Promise.allSettled when one detail batch fails and bounds subrequests', async () => {
      const originalFetch = globalThis.fetch;
      try {
        const trackIds = Array.from({ length: 600 }, (_, i) => ({ id: i + 1 }));
        let fetchCalls = 0;

        globalThis.fetch = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
          fetchCalls++;
          if (url.includes('/api/v6/playlist/detail')) {
            return new Response(
              JSON.stringify({
                code: 200,
                playlist: {
                  id: 77778,
                  name: '分批容错歌单',
                  trackCount: 600,
                  trackIds,
                },
              }),
              { status: 200 },
            );
          }
          if (url.includes('/v3/song/detail')) {
            const body = decodeURIComponent(String(init?.body || ''));
            // First 500-song chunk succeeds; second 100-song chunk (id 501..) fails
            if (body.includes('{"id":1}')) {
              return new Response(
                JSON.stringify({
                  code: 200,
                  songs: Array.from({ length: 500 }, (_, i) => ({
                    id: i + 1,
                    name: `Song ${i + 1}`,
                    ar: [{ name: 'Artist' }],
                  })),
                  privileges: Array.from({ length: 500 }, (_, i) => ({
                    id: i + 1,
                    fee: 0,
                    st: 0,
                    pl: 320000,
                  })),
                }),
                { status: 200 },
              );
            }
            return new Response('Upstream Error', { status: 502 });
          }
          return new Response('Upstream Error', { status: 502 });
        });

        const { fetchNeteasePlaylist } = await import('./client');
        const playlist = await fetchNeteasePlaylist('77778');
        expect(playlist.tracks).toHaveLength(500);
        expect(playlist.trackCount).toBe(600);
        expect(playlist.retrieval?.mode).toBe('partial');
        expect(playlist.retrieval?.reason).toBe('pagination_incomplete');
        expect(fetchCalls).toBeLessThanOrEqual(30);
      } finally {
        globalThis.fetch = originalFetch;
      }
    });

    it('directly uses complete inline tracks and privileges from v6 detail API without secondary fetchSongDetails calls', async () => {
      const originalFetch = globalThis.fetch;
      try {
        const totalTracks = 3;
        const trackIds = [{ id: 101 }, { id: 102 }, { id: 103 }];
        const inlineTracks = [
          { id: 101, name: 'Inline Song 1', ar: [{ name: 'Artist A' }], al: { name: 'Album A' }, dt: 180000 },
          { id: 102, name: 'Inline Song 2', ar: [{ name: 'Artist B' }], al: { name: 'Album B' }, dt: 200000 },
          { id: 103, name: 'Inline Song 3', ar: [{ name: 'Artist C' }], al: { name: 'Album C' }, dt: 220000 },
        ];
        const inlinePrivileges = [
          { id: 101, fee: 0, st: 0, pl: 320000 },
          { id: 102, fee: 1, st: 0, pl: 320000 },
          { id: 103, fee: 0, st: 0, pl: 320000 },
        ];

        const mockFetch = vi.fn().mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            code: 200,
            playlist: {
              id: 99999,
              name: '完整内联歌单',
              trackCount: totalTracks,
              trackIds,
              tracks: inlineTracks,
            },
            privileges: inlinePrivileges,
          }),
        } as Response);

        globalThis.fetch = mockFetch;

        const { fetchNeteasePlaylist } = await import('./client');
        const playlist = await fetchNeteasePlaylist('99999');

        expect(playlist.tracks).toHaveLength(3);
        expect(playlist.tracks[0].title).toBe('Inline Song 1');
        expect(playlist.tracks[1].isVip).toBe(true);
        expect(playlist.tracks[2].artist).toBe('Artist C');
        // Critical verification: exactly 1 upstream request was made (no secondary batch song detail calls)
        expect(mockFetch).toHaveBeenCalledTimes(1);
      } finally {
        globalThis.fetch = originalFetch;
      }
    });

    it('throws UPSTREAM_ERROR instead of false PLAYLIST_NOT_FOUND on HTTP 403 or anti-bot code -460', async () => {
      const originalFetch = globalThis.fetch;
      try {
        globalThis.fetch = vi.fn().mockResolvedValue({
          ok: true,
          status: 200,
          json: async () => ({
            code: -460,
            message: 'Cheating',
          }),
        } as Response);

        const { fetchNeteasePlaylist } = await import('./client');
        await expect(fetchNeteasePlaylist('2462402644')).rejects.toMatchObject({
          code: 'UPSTREAM_ERROR',
          statusCode: 502,
        });

        globalThis.fetch = vi.fn().mockResolvedValue({
          ok: false,
          status: 403,
        } as Response);

        await expect(fetchNeteasePlaylist('2462402644')).rejects.toMatchObject({
          code: 'UPSTREAM_ERROR',
          statusCode: 502,
          details: { reason: 'upstream_risk_control', upstreamCode: 403 },
        });

        // Verify risk-control detail is preserved even if later fallbacks fail with HTTP 500
        globalThis.fetch = vi.fn()
          .mockResolvedValueOnce({
            ok: true,
            status: 200,
            json: async () => ({ code: 401, message: 'Cheating' }),
          } as Response)
          .mockResolvedValue({ ok: false, status: 500 } as Response);

        await expect(fetchNeteasePlaylist('2462402644')).rejects.toMatchObject({
          code: 'UPSTREAM_ERROR',
          statusCode: 502,
          details: { reason: 'upstream_risk_control', upstreamCode: 401 },
        });
      } finally {
        globalThis.fetch = originalFetch;
      }
    });

    it('separates bare 401 anti-bot challenge from private playlist and recovers via interface.music.163.com fallback', async () => {
      const originalFetch = globalThis.fetch;
      try {
        const fetchMock = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
          const headers = (init?.headers || {}) as Record<string, string>;
          expect(headers['X-Real-IP']).toBeUndefined();
          expect(headers['X-Forwarded-For']).toBeUndefined();

          if (url.startsWith('https://music.163.com/api/v6/playlist/detail')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({ code: 401, message: 'Cheating / Need Login' }),
            } as Response;
          }
          if (url.startsWith('https://interface.music.163.com/api/v6/playlist/detail')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                code: 200,
                playlist: {
                  id: 2462402644,
                  name: '风控回退成功歌单',
                  trackCount: 1,
                  trackIds: [{ id: 101 }],
                  tracks: [{ id: 101, name: 'Recovered Song', ar: [{ name: 'Artist' }] }],
                },
                privileges: [{ id: 101, fee: 0, st: 0, pl: 320000 }],
              }),
            } as Response;
          }
          return { ok: false, status: 500 } as Response;
        });

        globalThis.fetch = fetchMock;
        const { fetchNeteasePlaylist } = await import('./client');
        const playlist = await fetchNeteasePlaylist('2462402644');
        expect(playlist.name).toBe('风控回退成功歌单');
        expect(playlist.tracks).toHaveLength(1);
        expect(fetchMock).toHaveBeenCalledTimes(2);
      } finally {
        globalThis.fetch = originalFetch;
      }
    });

    it('resolves Weibo direct share links (/share/sina/direct/) and rejects non-playlist redirect targets', async () => {
      const originalFetch = globalThis.fetch;
      try {
        globalThis.fetch = vi.fn()
          .mockResolvedValueOnce({
            status: 302,
            headers: new Headers({ location: 'https://music.163.com/share/sina/direct/13/13729122905' }),
          } as unknown as Response)
          .mockResolvedValueOnce({
            status: 302,
            headers: new Headers({ location: 'http://music.163.com/playlist?id=13729122905' }),
          } as unknown as Response);

        const { extractNeteasePlaylistId } = await import('./input');
        const { neteaseProvider } = await import('./provider');

        const weiboUrl = 'http://music.163.com/share/sina/direct/13/13729122905?uid=4149965231';
        expect(neteaseProvider.isShortLink?.(weiboUrl)).toBe(true);
        await expect(extractNeteasePlaylistId(weiboUrl)).resolves.toBe('13729122905');

        globalThis.fetch = vi.fn().mockResolvedValueOnce({
          status: 302,
          headers: new Headers({ location: 'https://music.163.com/song?id=123456' }),
        } as unknown as Response);

        await expect(extractNeteasePlaylistId('http://music.163.com/share/sina/direct/13/123456')).rejects.toMatchObject({
          code: 'INVALID_INPUT',
        });
      } finally {
        globalThis.fetch = originalFetch;
      }
    });

    it('recovers via weapi encrypted endpoint + anonymous MUSIC_A session when plain API hits risk control', async () => {
      const originalFetch = globalThis.fetch;
      try {
        const { resetNeteaseAnonymousSessionForTest } = await import('./weapi');
        resetNeteaseAnonymousSessionForTest();

        let sawWeapiWithAnonCookie = false;
        let sawCsrfQuery = false;

        globalThis.fetch = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
          const headers = (init?.headers || {}) as Record<string, string>;
          if (url.includes('/weapi/register/anonimous')) {
            const resp = new Response(JSON.stringify({ code: 200, userId: 123456 }), { status: 200 });
            (resp.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie = () => [
              'MUSIC_A=anon_music_a_token; Path=/',
              'NMTID=anon_nmtid_token; Path=/',
              '__csrf=anon_csrf_token; Path=/',
            ];
            return resp;
          }
          if (url.includes('/api/v6/playlist/detail')) {
            return new Response(JSON.stringify({ code: -460, message: 'Cheating' }), { status: 200 });
          }
          if (url.includes('/weapi/v6/playlist/detail')) {
            sawCsrfQuery = url.includes('csrf_token=anon_csrf_token');
            const cookie = headers.Cookie || headers.cookie || '';
            const body = String(init?.body || '');
            sawWeapiWithAnonCookie =
              cookie.includes('MUSIC_A=anon_music_a_token') &&
              cookie.includes('NMTID=anon_nmtid_token') &&
              body.includes('params=') &&
              body.includes('encSecKey=');
            return new Response(
              JSON.stringify({
                code: 200,
                playlist: {
                  id: 2462402644,
                  name: '匿名会话 weapi 恢复歌单',
                  trackCount: 1,
                  trackIds: [{ id: 202 }],
                  tracks: [{ id: 202, name: 'Weapi Track', ar: [{ name: 'Artist W' }] }],
                },
                privileges: [{ id: 202, fee: 0, st: 0, pl: 320000 }],
              }),
              { status: 200 },
            );
          }
          return new Response('err', { status: 500 });
        });

        const { fetchNeteasePlaylist } = await import('./client');
        const playlist = await fetchNeteasePlaylist('2462402644');
        expect(playlist.name).toBe('匿名会话 weapi 恢复歌单');
        expect(playlist.tracks).toHaveLength(1);
        expect((playlist as any).__providerPath).toBe('fallback');
        expect(sawWeapiWithAnonCookie).toBe(true);
        expect(sawCsrfQuery).toBe(true);
      } finally {
        const { resetNeteaseAnonymousSessionForTest } = await import('./weapi');
        resetNeteaseAnonymousSessionForTest();
        globalThis.fetch = originalFetch;
      }
    });

    it('separates user playlist risk control vs private errors and falls back to weapi user endpoint', async () => {
      const originalFetch = globalThis.fetch;
      try {
        const { resetNeteaseAnonymousSessionForTest } = await import('./weapi');
        resetNeteaseAnonymousSessionForTest();

        globalThis.fetch = vi.fn().mockImplementation(async (url: string) => {
          if (url.includes('/api/v1/user/detail/')) {
            return new Response(JSON.stringify({ code: 200, profile: { nickname: '测试用户' } }), { status: 200 });
          }
          if (url.includes('/weapi/register/anonimous')) {
            const resp = new Response(JSON.stringify({ code: 200 }), { status: 200 });
            (resp.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie = () => [
              'MUSIC_A=u_music_a; Path=/',
              '__csrf=u_csrf; Path=/',
            ];
            return resp;
          }
          if (url.includes('/api/user/playlist/')) {
            return new Response(JSON.stringify({ code: 401, message: 'Cheating' }), { status: 200 });
          }
          if (url.includes('/weapi/user/playlist')) {
            return new Response(
              JSON.stringify({
                code: 200,
                more: false,
                playlist: [{ id: 777, name: 'recovered_user_list', trackCount: 5, userId: 12345 }],
              }),
              { status: 200 },
            );
          }
          return new Response('err', { status: 500 });
        });

        const { fetchNeteaseUserPlaylists } = await import('./user');
        const userResult = await fetchNeteaseUserPlaylists('12345');
        expect(userResult.playlists).toHaveLength(1);
        expect(userResult.playlists[0].name).toBe('recovered_user_list');

        // Verify pure risk-control failure emits upstream_risk_control reason instead of generic error
        resetNeteaseAnonymousSessionForTest();
        globalThis.fetch = vi.fn().mockImplementation(async (url: string) => {
          if (url.includes('/api/v1/user/detail/')) {
            return new Response('err', { status: 500 });
          }
          return new Response(JSON.stringify({ code: -460, message: 'Cheating' }), { status: 200 });
        });
        await expect(fetchNeteaseUserPlaylists('12345')).rejects.toMatchObject({
          code: 'UPSTREAM_ERROR',
          details: { reason: 'upstream_risk_control', upstreamCode: -460 },
        });
      } finally {
        const { resetNeteaseAnonymousSessionForTest } = await import('./weapi');
        resetNeteaseAnonymousSessionForTest();
        globalThis.fetch = originalFetch;
      }
    });

    it('falls back to al.publishTime and album.publishTime when track publishTime is 0 or missing', () => {
      const trackWithOwnDate = normalizeNeteaseTrack(
        {
          id: 1,
          name: 'Own Date',
          publishTime: 1704067200000, // 2024-01-01
          al: { id: 10, name: 'Al', publishTime: 1609459200000 },
        },
        1,
      );
      expect(trackWithOwnDate.releaseDate).toBe('2024-01-01');

      const trackWithAlDate = normalizeNeteaseTrack(
        {
          id: 2,
          name: 'Al Date',
          publishTime: 0,
          al: { id: 11, name: 'Al', publishTime: 1704067200000 },
        },
        2,
      );
      expect(trackWithAlDate.releaseDate).toBe('2024-01-01');

      const trackWithAlbumDate = normalizeNeteaseTrack(
        {
          id: 3,
          name: 'Album Date',
          publishTime: 0,
          al: { id: 12, name: 'Al' },
          album: { id: 12, name: 'Al', publishTime: 1722960000000 }, // 2024-08-06
        },
        3,
      );
      expect(trackWithAlbumDate.releaseDate).toBe('2024-08-06');

      const trackWithNoDate = normalizeNeteaseTrack(
        {
          id: 4,
          name: 'No Date',
          publishTime: 0,
          al: { id: 0, name: '' },
        },
        4,
      );
      expect(trackWithNoDate.releaseDate).toBeUndefined();
    });

    it('backfills missing releaseDate via v1 batch /api/song/detail and skips dated or albumless tracks', async () => {
      const originalFetch = globalThis.fetch;
      try {
        let capturedV1Body = '';
        globalThis.fetch = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
          if (url.startsWith('https://music.163.com/api/v6/playlist/detail')) {
            return new Response(
              JSON.stringify({
                code: 200,
                playlist: {
                  id: 300001,
                  name: '补全测试歌单',
                  trackCount: 3,
                  trackIds: [{ id: 1001 }, { id: 1002 }, { id: 1003 }],
                  tracks: [
                    { id: 1001, name: 'Has Date', ar: [{ name: 'A' }], al: { id: 501, name: 'Alb1' }, publishTime: 1704067200000 },
                    { id: 1002, name: 'Missing Date With Album', ar: [{ name: 'B' }], al: { id: 502, name: 'Alb2' }, publishTime: 0 },
                    { id: 1003, name: 'No Album Live', ar: [{ name: 'C' }], al: { id: 0, name: '' }, publishTime: 0 },
                  ],
                },
                privileges: [
                  { id: 1001, fee: 0, st: 0, pl: 320000 },
                  { id: 1002, fee: 0, st: 0, pl: 320000 },
                  { id: 1003, fee: 0, st: 0, pl: 320000 },
                ],
              }),
              { status: 200 },
            );
          }
          if (url === 'https://music.163.com/api/song/detail') {
            capturedV1Body = String(init?.body || '');
            return new Response(
              JSON.stringify({
                code: 200,
                songs: [
                  {
                    id: 1002,
                    name: 'Missing Date With Album',
                    album: { id: 502, name: 'Alb2', publishTime: 1722960000000 },
                  },
                ],
              }),
              { status: 200 },
            );
          }
          return new Response('err', { status: 500 });
        });

        const { fetchNeteasePlaylist } = await import('./client');
        const playlist = await fetchNeteasePlaylist('300001');

        expect(decodeURIComponent(capturedV1Body)).toBe('ids=[1002]');
        expect(playlist.tracks).toHaveLength(3);
        expect(playlist.tracks[0].releaseDate).toBe('2024-01-01');
        expect(playlist.tracks[1].releaseDate).toBe('2024-08-06');
        expect(playlist.tracks[2].releaseDate).toBeUndefined();
      } finally {
        globalThis.fetch = originalFetch;
      }
    });

    it('fails open when v1 releaseDate backfill endpoint errors or times out', async () => {
      const originalFetch = globalThis.fetch;
      try {
        globalThis.fetch = vi.fn().mockImplementation(async (url: string) => {
          if (url.startsWith('https://music.163.com/api/v6/playlist/detail')) {
            return new Response(
              JSON.stringify({
                code: 200,
                playlist: {
                  id: 300002,
                  name: '降级测试歌单',
                  trackCount: 1,
                  trackIds: [{ id: 2001 }],
                  tracks: [
                    { id: 2001, name: 'Song', ar: [{ name: 'A' }], al: { id: 601, name: 'Alb' }, publishTime: 0 },
                  ],
                },
                privileges: [{ id: 2001, fee: 0, st: 0, pl: 320000 }],
              }),
              { status: 200 },
            );
          }
          if (url === 'https://music.163.com/api/song/detail') {
            throw new Error('Upstream timeout');
          }
          return new Response('err', { status: 500 });
        });

        const { fetchNeteasePlaylist } = await import('./client');
        const playlist = await fetchNeteasePlaylist('300002');
        expect(playlist.tracks).toHaveLength(1);
        expect(playlist.tracks[0].title).toBe('Song');
        expect(playlist.tracks[0].releaseDate).toBeUndefined();
      } finally {
        globalThis.fetch = originalFetch;
      }
    });
  });
});
