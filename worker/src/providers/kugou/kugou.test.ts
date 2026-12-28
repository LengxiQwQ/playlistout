import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { kugouProvider } from './index';
import { matchesKugouInput, extractKugouTarget } from './input';
import { md5, signKugouLoginParams, signKugouGatewayParams, encryptKugouLiteRsaRaw } from './crypto';
import { normalizeKugouTrack, normalizeKugouPlaylist } from './normalize';
import { createKugouQrCode, checkKugouQrCode } from './auth';
import { fetchKugouUserProfile } from './client';

describe('Kugou Provider Unit Tests', () => {
  describe('Crypto & Signatures', () => {
    it('computes correct MD5 hashes for ASCII and UTF-8 strings', () => {
      expect(md5('')).toBe('d41d8cd98f00b204e9800998ecf8427e');
      expect(md5('hello')).toBe('5d41402abc4b2a76b9719d911017c592');
      expect(md5('周杰伦')).toBe('7a8941058aaf4df5147042ce104568da');
    });

    it('generates deterministic login params signature', () => {
      const params = {
        appid: '3116',
        clienttime: '1700000000',
        clientver: '11440',
        mid: 'test_mid',
      };
      const sig1 = signKugouLoginParams(params);
      const sig2 = signKugouLoginParams(params);
      expect(sig1).toBe(sig2);
      expect(sig1).toMatch(/^[a-f0-9]{32}$/);
    });

    it('generates deterministic gateway params signature', () => {
      const params = {
        appid: '3116',
        clienttime: '1700000000',
        userid: '1425711902',
      };
      const sig = signKugouGatewayParams(params, '{"listid":"123"}');
      expect(sig).toMatch(/^[a-f0-9]{32}$/);
    });

    it('matches the raw RSA block expected by Kugou Lite user-center APIs', () => {
      const encrypted = encryptKugouLiteRsaRaw({
        token: 'test_token',
        clienttime: 1700000000,
      });
      expect(encrypted).toBe(
        '7a7a91b32326824eb0da551ebb49e0b857911556eb1a4a639b1d2d704c934f949ac134797894ab26a5c9f0a72e6b5628cd2a7b72af999a083112b361c7065c43f6c1d41c45632a3a6cdaf1542cb8c09796b424e6da2f95ed9cecd660e90d781e2211cd4f62ebd30b4efe276b4602b6c7d838abba40181a79d41445b5b6aabe4f',
      );
    });
  });

  describe('Input Matching & Target Extraction', () => {
    it('matches valid Kugou links and identifiers', () => {
      expect(
        matchesKugouInput('https://m.kugou.com/songlist/gcid_3zr52qfrzaz06a/?src_cid=3zr52qfrzaz06a'),
      ).toBe(true);
      expect(matchesKugouInput('https://www.kugou.com/yy/special/single/546903.html')).toBe(true);
      expect(matchesKugouInput('https://t1.kugou.com/abcdef')).toBe(true);
      expect(matchesKugouInput('gcid_3zr52qfrzaz06a')).toBe(true);
      expect(matchesKugouInput('src_cid=3zr52qfrzaz06a')).toBe(true);
    });

    it('rejects non-Kugou inputs', () => {
      expect(matchesKugouInput('https://y.qq.com/n/ryqq/playlist/12345')).toBe(false);
      expect(matchesKugouInput('https://music.163.com/playlist?id=12345')).toBe(false);
      expect(matchesKugouInput('')).toBe(false);
    });

    it('extracts target for gcid songlist', async () => {
      const target = await extractKugouTarget(
        'https://m.kugou.com/songlist/gcid_3zr52qfrzaz06a/?src_cid=3zr52qfrzaz06a&uid=1425711902',
      );
      expect(target).not.toBeNull();
      expect(target?.type).toBe('songlist');
      expect(target?.id).toBe('gcid_3zr52qfrzaz06a');
    });

    it('extracts target for special curated playlist', async () => {
      const target = await extractKugouTarget('https://www.kugou.com/yy/special/single/546903.html');
      expect(target).not.toBeNull();
      expect(target?.type).toBe('special');
      expect(target?.id).toBe('546903');
    });

    it('extracts target for cloudlist listid and internal alias', async () => {
      const target1 = await extractKugouTarget('https://m.kugou.com/songlist/?listid=4');
      expect(target1).not.toBeNull();
      expect(target1?.type).toBe('cloudlist');
      expect(target1?.id).toBe('4');

      const target2 = await extractKugouTarget('kugou_cloudlist_10');
      expect(target2).not.toBeNull();
      expect(target2?.type).toBe('cloudlist');
      expect(target2?.id).toBe('10');
    });

    it('extracts target for collection playlist (Kugou Lite / Concept Edition)', async () => {
      const target1 = await extractKugouTarget(
        'https://activity.kugou.com/share/v-a00a45b0/index.html?specialid=0&global_specialid=collection_3_1504683618_2_0&cType=0&u=1504683618',
      );
      expect(target1).not.toBeNull();
      expect(target1?.type).toBe('collection');
      expect(target1?.id).toBe('collection_3_1504683618_2_0');
      expect(target1?.specialid).toBe(0);

      const target2 = await extractKugouTarget('collection_3_2160192812_2_0');
      expect(target2).not.toBeNull();
      expect(target2?.type).toBe('collection');
      expect(target2?.id).toBe('collection_3_2160192812_2_0');
    });

    it('extracts ID via kugouProvider.extractId', () => {
      expect(kugouProvider.extractId('https://m.kugou.com/songlist/gcid_3zr52qfrzaz06a/')).toBe(
        'gcid_3zr52qfrzaz06a',
      );
      expect(kugouProvider.extractId('gcid_3zr52qfrzaz06a')).toBe('gcid_3zr52qfrzaz06a');
      expect(kugouProvider.extractId('https://www.kugou.com/yy/special/single/546903.html')).toBe(
        '546903',
      );
      expect(kugouProvider.extractId('https://m.kugou.com/songlist/?listid=4')).toBe('4');
      expect(kugouProvider.extractId('kugou_cloudlist_10')).toBe('10');
      expect(
        kugouProvider.extractId(
          'https://activity.kugou.com/share/v-a00a45b0/index.html?specialid=0&global_specialid=collection_3_1504683618_2_0',
        ),
      ).toBe('collection_3_1504683618_2_0');
      expect(kugouProvider.extractId('collection_3_1504683618_2_0')).toBe(
        'collection_3_1504683618_2_0',
      );
    });
  });

  describe('Track & Playlist Normalization', () => {
    it('derives maxQuality from existing Kugou song-list quality fields without extra requests', () => {
      const flac = normalizeKugouTrack(
        {
          hash: 'BASE_HASH',
          name: '歌手 - 无损歌曲',
          singername: '歌手',
          sqhash: 'SQ_HASH',
          sqfilesize: 30000000,
          '320hash': '320_HASH',
          '320filesize': 10000000,
        },
        1,
      );
      expect(flac.maxQuality).toBe('FLAC');

      const high = normalizeKugouTrack(
        {
          hash: 'BASE_HASH_2',
          name: '歌手 - 高品质歌曲',
          singername: '歌手',
          '320hash': '320_HASH_2',
          '320filesize': 10000000,
        },
        2,
      );
      expect(high.maxQuality).toBe('320kbps');
    });

    it('normalizes Kugou track with singerinfo array and title splitting', () => {
      const raw = {
        hash: 'B55FCC75168E0C8F3EB8AAD347911328',
        name: '周杰伦 - 借口',
        singerinfo: [{ name: '周杰伦' }],
        albuminfo: { name: '七里香', id: 965291 },
        timelen: 265613,
        privilege: 10,
        cover: 'http://imge.kugou.com/stdmusic/{size}/20170728/cover.jpg',
      };

      const track = normalizeKugouTrack(raw, 1);
      expect(track.index).toBe(1);
      expect(track.id).toBe('B55FCC75168E0C8F3EB8AAD347911328');
      expect(track.title).toBe('借口');
      expect(track.artist).toBe('周杰伦');
      expect(track.album).toBe('七里香');
      expect(track.durationMs).toBe(265613);
      expect(track.isVip).toBe(true);
      expect(track.status).toBe('vip');
      expect(track.coverUrl).toBe('https://imge.kugou.com/stdmusic/400/20170728/cover.jpg');
      expect(track.sourceUrl).toBe('https://www.kugou.com/song/#hash=B55FCC75168E0C8F3EB8AAD347911328');
    });

    it('normalizes playlist and appends preview restriction note when partial', () => {
      const playlist = normalizeKugouPlaylist({
        id: 'gcid_3zr52qfrzaz06a',
        listInfo: {
          name: '冷汐的私密歌单',
          list_create_username: '是冷汐呀',
          count: 124,
          heat: 83,
          intro: '我的私藏歌单',
        },
        tracks: [
          { index: 1, title: '借口', artist: '周杰伦' },
          { index: 2, title: '晴天', artist: '周杰伦' },
        ],
        isPartialPreview: true,
      });

      expect(playlist.platform).toBe('kugou');
      expect(playlist.name).toBe('冷汐的私密歌单');
      expect(playlist.creator).toBe('是冷汐呀');
      expect(playlist.trackCount).toBe(124);
      expect(playlist.tracks.length).toBe(2);
      expect(playlist.description).toContain('[平台限制提示]');
      expect(playlist.description).toContain('前 2 首预览');
      expect(playlist.description).toContain('共 124 首');
    });

    it('extracts createTime from publishtime string', () => {
      const playlist = normalizeKugouPlaylist({
        id: 'test_id',
        listInfo: {
          name: '官方精选',
          publishtime: '2019-09-18 00:00:00',
          count: 50,
        },
        tracks: [],
      });
      // createTime must be a positive integer (Unix seconds)
      expect(typeof playlist.createTime).toBe('number');
      expect(playlist.createTime).toBeGreaterThan(0);
      // 2019-09-18 should parse to somewhere in September 2019
      const sep2019Start = Math.floor(new Date('2019-09-01T00:00:00').getTime() / 1000);
      const oct2019Start = Math.floor(new Date('2019-10-01T00:00:00').getTime() / 1000);
      expect(playlist.createTime).toBeGreaterThanOrEqual(sep2019Start);
      expect(playlist.createTime).toBeLessThan(oct2019Start);
    });

    it('falls back to cover URL date when no publishtime', () => {
      const playlist = normalizeKugouPlaylist({
        id: 'test_id',
        listInfo: {
          name: '私人歌单',
          pic: 'http://c1.kgimg.com/stdmusic/{size}/20210314/20210314100214878628.jpg',
          count: 10,
        },
        tracks: [],
      });
      // 2021-03-14 UTC → 1615680000
      expect(playlist.createTime).toBe(1615680000);
    });

    it('returns undefined createTime when no time info available', () => {
      const playlist = normalizeKugouPlaylist({
        id: 'test_id',
        listInfo: { name: '无时间歌单', count: 5 },
        tracks: [],
      });
      expect(playlist.createTime).toBeUndefined();
    });

    it('extracts tags from special playlist tags array', () => {
      const playlist = normalizeKugouPlaylist({
        id: 'test_id',
        listInfo: {
          name: '精选流行',
          tags: [
            { tagid: 9, tagname: '流行' },
            { tagid: 84, tagname: '国语' },
          ],
          count: 20,
        },
        tracks: [],
      });
      expect(playlist.tags).toEqual(['流行', '国语']);
    });

    it('returns undefined tags when musiclib_tags is empty', () => {
      const playlist = normalizeKugouPlaylist({
        id: 'test_id',
        listInfo: {
          name: '用户歌单',
          musiclib_tags: [],
          count: 5,
        },
        tracks: [],
      });
      expect(playlist.tags).toBeUndefined();
    });

    it('reads playCount from playcount field, falls back to heat', () => {
      const pl1 = normalizeKugouPlaylist({
        id: 'a',
        listInfo: { name: 'A', playcount: 282651 },
        tracks: [],
      });
      expect(pl1.playCount).toBe(282651);

      const pl2 = normalizeKugouPlaylist({
        id: 'b',
        listInfo: { name: 'B', heat: 99 },
        tracks: [],
      });
      expect(pl2.playCount).toBe(99);
    });
  });

  describe('QR Code Authentication Flow', () => {
    const originalFetch = globalThis.fetch;

    beforeEach(() => {
      vi.resetAllMocks();
    });

    afterEach(() => {
      globalThis.fetch = originalFetch;
    });

    it('creates QR code session successfully', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          status: 1,
          error_code: 0,
          data: {
            qrcode: 'mock_qr_key_123',
            qrcode_img: 'data:image/png;base64,mockbase64',
          },
        }),
      } as Response);

      const session = await createKugouQrCode();
      expect(session.qrcode).toBe('mock_qr_key_123');
      expect(session.qrcodeImg).toBe('data:image/png;base64,mockbase64');
      expect(session.loginUrl).toContain('qrcode=mock_qr_key_123');
    });

    it('checks QR code status and maps states correctly', async () => {
      // Waiting
      globalThis.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          status: 1,
          data: { status: 1 },
        }),
      } as Response);

      const res1 = await checkKugouQrCode('mock_qr_key');
      expect(res1.status).toBe('waiting');

      // Scanned
      globalThis.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          status: 1,
          data: { status: 2 },
        }),
      } as Response);

      const res2 = await checkKugouQrCode('mock_qr_key');
      expect(res2.status).toBe('scanned');

      // Success
      globalThis.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          status: 1,
          data: {
            status: 4,
            token: 'mock_token_abc',
            userid: 1425711902,
          },
        }),
      } as Response);

      const res3 = await checkKugouQrCode('mock_qr_key');
      expect(res3.status).toBe('success');
      expect(res3.token).toBe('mock_token_abc');
      expect(res3.userid).toBe('1425711902');
    });
  });

  describe('Authenticated User Profile', () => {
    const originalFetch = globalThis.fetch;

    afterEach(() => {
      globalThis.fetch = originalFetch;
    });

    it('fetches and normalizes nickname, avatar, signature and user id', async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          status: 1,
          data: {
            nickname: '冷汐OωO',
            photo: '20261004/avatar.jpg',
            signature: '把喜欢的歌带走',
          },
        }),
      } as Response);
      globalThis.fetch = fetchMock;

      const profile = await fetchKugouUserProfile('test_token', '1425711902');

      expect(profile).toEqual({
        userId: '1425711902',
        nickname: '冷汐OωO',
        avatarUrl: 'https://c1.kgimg.com/v2/kugouicon/20261004/avatar.jpg',
        signature: '把喜欢的歌带走',
      });

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).toContain('https://gateway.kugou.com/v3/get_my_info?');
      expect(url).toContain('appid=3116');
      expect(url).toContain('userid=1425711902');
      expect((init.headers as Record<string, string>)['x-router']).toBe('usercenter.kugou.com');

      const body = JSON.parse(String(init.body));
      expect(body.userid).toBe(1425711902);
      expect(body.usertype).toBe(1);
      expect(body.p).toMatch(/^[A-F0-9]{256}$/);
    });

    it('accepts profile data nested under data.info and normalizes http avatar URLs', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          status: 1,
          data: {
            info: {
              nickname: 'Nested User',
              pic: 'http://img.example.com/{size}/avatar.jpg',
              memo: '签名来自 info',
            },
          },
        }),
      } as Response);

      const profile = await fetchKugouUserProfile('test_token', '90001');
      expect(profile.nickname).toBe('Nested User');
      expect(profile.avatarUrl).toBe('https://img.example.com/240/avatar.jpg');
      expect(profile.signature).toBe('签名来自 info');
    });
  });

  describe('Cloudlist Identity Matching & Safety', () => {
    const originalFetch = globalThis.fetch;

    beforeEach(() => {
      vi.resetAllMocks();
    });

    afterEach(() => {
      globalThis.fetch = originalFetch;
    });

    it('does NOT match wrong playlist by count alone (prevents wrong playlist export)', async () => {
      // User owns Playlist A (100 tracks) and Playlist B (50 tracks)
      // User shares a link for Playlist C (100 tracks)
      // Because names do not match, it must NOT latch onto Playlist A just because count === 100
      const mockHtml = `<html><script>window.$output = {"encode_gic":"gcid_target_c","info":{"listinfo":{"name":"歌单 C","count":100},"songs":[{"name":"预览歌曲 1"}]}};</script></html>`;

      globalThis.fetch = vi.fn()
        // 1. fetchSonglistH5Output
        .mockResolvedValueOnce({
          ok: true,
          text: async () => mockHtml,
        } as Response)
        // 2. fetchKugouUserPlaylists
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            status: 1,
            data: {
              info: [
                { listid: 111, name: '歌单 A', count: 100 },
                { listid: 222, name: '歌单 B', count: 50 },
              ],
            },
          }),
        } as Response);

      const { fetchKugouPlaylist } = await import('./client');
      const playlist = await fetchKugouPlaylist(
        { type: 'songlist', id: 'gcid_target_c', originalUrl: 'https://m.kugou.com/songlist/gcid_target_c/' },
        { token: 'mock_tok', userid: '12345' },
      );

      // Should fall back safely to preview mode (1 song), rather than mistakenly returning Playlist A!
      expect(playlist.name).toBe('歌单 C');
      expect(playlist.tracks).toHaveLength(1);
      expect(playlist.tracks[0].title).toBe('预览歌曲 1');
    });

    it('degrades gracefully to partial export when expected count (100) does not match retrieved count (2) and fails closed on 0 tracks', async () => {
      const mockHtml = `<html><script>window.$output = {"encode_gic":"gcid_target_b","info":{"listinfo":{"name":"歌单 B","count":100,"list_create_userid":"12345"},"songs":[{"name":"预览"}]}};</script></html>`;

      globalThis.fetch = vi.fn()
        // 1. fetchSonglistH5Output
        .mockResolvedValueOnce({
          ok: true,
          text: async () => mockHtml,
        } as Response)
        // 2. fetchKugouUserPlaylists (Playlist B is 100 songs)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            status: 1,
            data: {
              info: [
                { listid: 111, name: '歌单 A', count: 50 },
                { listid: 222, name: '歌单 B', count: 100 },
              ],
            },
          }),
        } as Response)
        // 3. fetchCloudlistAllTracks for listid 222 returns only 2 songs despite expecting 100
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            status: 1,
            data: {
              count: 2,
              info: [
                { name: '歌单B歌曲1', FileHash: 'hash1' },
                { name: '歌单B歌曲2', FileHash: 'hash2' },
              ],
            },
          }),
        } as Response);

      const { fetchKugouPlaylist } = await import('./client');
      const partial = await fetchKugouPlaylist(
        { type: 'songlist', id: 'gcid_target_b', originalUrl: 'https://m.kugou.com/songlist/gcid_target_b/' },
        { token: 'mock_tok', userid: '12345' },
      );
      expect(partial.tracks).toHaveLength(2);
      expect(partial.trackCount).toBe(100);
      expect(partial.retrieval).toEqual({
        mode: 'partial',
        reason: 'count_drift',
        expectedCount: 100,
        retrievedCount: 2,
      });

      globalThis.fetch = vi.fn()
        .mockResolvedValueOnce({ ok: true, text: async () => mockHtml } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ status: 1, data: { info: [{ listid: 222, name: '歌单 B', count: 100 }] } }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ status: 1, data: { count: 0, info: [] } }),
        } as Response);

      await expect(
        fetchKugouPlaylist(
          { type: 'songlist', id: 'gcid_target_b', originalUrl: 'https://m.kugou.com/songlist/gcid_target_b/' },
          { token: 'mock_tok', userid: '12345' },
        ),
      ).rejects.toThrowError(/Incomplete cloudlist/i);
    });

    it('matches exact playlist and returns full tracks when count matches expected and owner is confirmed', async () => {
      const mockHtml = `<html><script>window.$output = {"encode_gic":"gcid_target_b","info":{"listinfo":{"name":"歌单 B","count":2,"list_create_userid":"12345"},"songs":[{"name":"预览"}]}};</script></html>`;

      globalThis.fetch = vi.fn()
        // 1. fetchSonglistH5Output
        .mockResolvedValueOnce({
          ok: true,
          text: async () => mockHtml,
        } as Response)
        // 2. fetchKugouUserPlaylists (Playlist B is 2 songs)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            status: 1,
            data: {
              info: [
                { listid: 111, name: '歌单 A', count: 10 },
                { listid: 222, name: '歌单 B', count: 2 },
              ],
            },
          }),
        } as Response)
        // 3. fetchCloudlistAllTracks for listid 222 returns expected 2 songs
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            status: 1,
            data: {
              count: 2,
              info: [
                { name: '歌单B歌曲1', FileHash: 'hash1' },
                { name: '歌单B歌曲2', FileHash: 'hash2' },
              ],
            },
          }),
        } as Response);

      const { fetchKugouPlaylist } = await import('./client');
      const playlist = await fetchKugouPlaylist(
        { type: 'songlist', id: 'gcid_target_b', originalUrl: 'https://m.kugou.com/songlist/gcid_target_b/?uid=12345' },
        { token: 'mock_tok', userid: '12345' },
      );

      expect(playlist.name).toBe('歌单 B');
      expect(playlist.tracks).toHaveLength(2);
      expect(playlist.tracks[0].title).toBe('歌单B歌曲1');
      expect(playlist.tracks[1].title).toBe('歌单B歌曲2');
    });

    it('directly fetches and normalizes cloudlist playlist without requiring public share link', async () => {
      globalThis.fetch = vi.fn()
        // 1. fetchKugouUserPlaylists (lookup name for listid 4)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            status: 1,
            data: {
              info: [{ listid: 4, name: '戏愁的私密歌单', count: 2 }],
            },
          }),
        } as Response)
        // 2. fetchCloudlistAllTracks for listid 4 (returns actual 2 songs)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            status: 1,
            data: {
              count: 2,
              info: [
                { name: '周杰伦 - 借口', FileHash: 'hash1' },
                { name: '林俊杰 - 江南', FileHash: 'hash2' },
              ],
            },
          }),
        } as Response);

      const { fetchKugouPlaylist } = await import('./client');
      const playlist = await fetchKugouPlaylist(
        { type: 'cloudlist', id: '4', originalUrl: 'https://m.kugou.com/songlist/?listid=4' },
        { token: 'mock_tok', userid: '12345' },
      );

      expect(playlist.name).toBe('戏愁的私密歌单');
      expect(playlist.tracks).toHaveLength(2);
      expect(playlist.retrieval?.mode).toBe('full');
    });

    it('does NOT match user cloudlist by name when owner is unknown (owner unconfirmed -> Preview)', async () => {
      // H5 songlist has no creator userid in listinfo or URL.
      // Even though user has a playlist named "同名歌单" with 10 songs, it must NOT match!
      const mockHtml = `<html><script>window.$output = {"encode_gic":"gcid_unknown_owner","info":{"listinfo":{"name":"同名歌单","count":10},"songs":[{"name":"预览歌曲1"}]}};</script></html>`;

      globalThis.fetch = vi.fn()
        // 1. fetchSonglistH5Output
        .mockResolvedValueOnce({
          ok: true,
          text: async () => mockHtml,
        } as Response)
        // 2. fetchKugouUserPlaylists
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            status: 1,
            data: {
              info: [{ listid: 888, name: '同名歌单', count: 10 }],
            },
          }),
        } as Response);

      const { fetchKugouPlaylist } = await import('./client');
      const playlist = await fetchKugouPlaylist(
        { type: 'songlist', id: 'gcid_unknown_owner', originalUrl: 'https://m.kugou.com/songlist/gcid_unknown_owner/' },
        { token: 'mock_tok', userid: '12345' },
      );

      // Must safely stay in preview mode (1 song), rather than guessing the user's cloudlist!
      expect(playlist.name).toBe('同名歌单');
      expect(playlist.tracks).toHaveLength(1);
      expect(playlist.tracks[0].title).toBe('预览歌曲1');
    });

    it('degrades gracefully to partial export when special/info fails and song API pagination fails on page 3', async () => {
      globalThis.fetch = vi.fn()
        // 1. special/info fails with 500
        .mockResolvedValueOnce({
          ok: false,
          status: 500,
        } as Response)
        // 2. special/song page 1: returns total: 900 and 300 songs
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            status: 1,
            data: {
              total: 900,
              info: Array.from({ length: 300 }, (_, i) => ({
                name: `Song ${i + 1}`,
                FileHash: `hash_${i + 1}`,
              })),
            },
          }),
        } as Response)
        // 3. special/song page 2: returns 300 songs
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            status: 1,
            data: {
              total: 900,
              info: Array.from({ length: 300 }, (_, i) => ({
                name: `Song ${i + 301}`,
                FileHash: `hash_${i + 301}`,
              })),
            },
          }),
        } as Response)
        // 4. special/song page 3: persistent upstream error across retry
        .mockResolvedValueOnce({
          ok: false,
          status: 502,
        } as Response)
        .mockResolvedValueOnce({
          ok: false,
          status: 502,
        } as Response);

      const { fetchKugouPlaylist } = await import('./client');
      const playlist = await fetchKugouPlaylist({
        type: 'special',
        id: '546903',
        originalUrl: 'https://www.kugou.com/yy/special/single/546903.html',
      });

      expect(playlist.trackCount).toBe(900);
      expect(playlist.tracks).toHaveLength(600);
      expect(playlist.retrieval).toEqual({
        mode: 'partial',
        reason: 'pagination_incomplete',
        expectedCount: 900,
        retrievedCount: 600,
      });
    });

    it('does NOT match user cloudlist when H5 creator userid belongs to someone else (owner mismatch)', async () => {
      // H5 songlist was created by user 99999, but current logged-in user is 12345.
      // Even though user 12345 has a playlist named "我喜欢的音乐", it must NOT export user 12345's playlist!
      const mockHtml = `<html><script>window.$output = {"encode_gic":"gcid_target_other","info":{"listinfo":{"name":"我喜欢的音乐","count":50,"list_create_userid":"99999"},"songs":[{"name":"他人分享预览1"}]}};</script></html>`;

      globalThis.fetch = vi.fn()
        // 1. fetchSonglistH5Output
        .mockResolvedValueOnce({
          ok: true,
          text: async () => mockHtml,
        } as Response);

      const { fetchKugouPlaylist } = await import('./client');
      const playlist = await fetchKugouPlaylist(
        { type: 'songlist', id: 'gcid_target_other', originalUrl: 'https://m.kugou.com/songlist/gcid_target_other/?uid=99999' },
        { token: 'mock_tok', userid: '12345' },
      );

      // Must safely stay in preview mode!
      expect(playlist.name).toBe('我喜欢的音乐');
      expect(playlist.tracks).toHaveLength(1);
      expect(playlist.tracks[0].title).toBe('他人分享预览1');
    });

    it('falls back to preview mode instead of guessing when multiple same-name playlists do not match count', async () => {
      // Target playlist is "我的歌单" with 30 songs.
      // Logged in user has two "我的歌单", with 50 and 80 songs.
      // Neither matches 30, so code MUST NOT guess nameMatches[0]!
      const mockHtml = `<html><script>window.$output = {"encode_gic":"gcid_target_ambig","info":{"listinfo":{"name":"我的歌单","count":30},"songs":[{"name":"预览歌曲A"}]}};</script></html>`;

      globalThis.fetch = vi.fn()
        // 1. fetchSonglistH5Output
        .mockResolvedValueOnce({
          ok: true,
          text: async () => mockHtml,
        } as Response)
        // 2. fetchKugouUserPlaylists
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            status: 1,
            data: {
              info: [
                { listid: 101, name: '我的歌单', count: 50 },
                { listid: 102, name: '我的歌单', count: 80 },
              ],
            },
          }),
        } as Response);

      const { fetchKugouPlaylist } = await import('./client');
      const playlist = await fetchKugouPlaylist(
        { type: 'songlist', id: 'gcid_target_ambig', originalUrl: 'https://m.kugou.com/songlist/gcid_target_ambig/' },
        { token: 'mock_tok', userid: '12345' },
      );

      // Must safely fall back to preview mode (1 song), rather than guessing listid 101 or 102!
      expect(playlist.name).toBe('我的歌单');
      expect(playlist.tracks).toHaveLength(1);
      expect(playlist.tracks[0].title).toBe('预览歌曲A');
    });

    it('adversarial: user-controlled URL uid must NOT prove ownership when H5 creator is missing', async () => {
      // Attacker constructs link with ?uid=12345 hoping server trusts ?uid=
      // H5 payload has no creator userid. Logged-in user is 12345 with matching name & count.
      const mockHtml = `<html><script>window.$output = {"encode_gic":"gcid_spoofed_uid","info":{"listinfo":{"name":"秘密歌单","count":50},"songs":[{"name":"预览1"}]}};</script></html>`;

      globalThis.fetch = vi.fn()
        // 1. fetchSonglistH5Output
        .mockResolvedValueOnce({
          ok: true,
          text: async () => mockHtml,
        } as Response)
        // 2. fetchKugouUserPlaylists
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            status: 1,
            data: {
              info: [{ listid: 777, name: '秘密歌单', count: 50 }],
            },
          }),
        } as Response);

      const { fetchKugouPlaylist } = await import('./client');
      const playlist = await fetchKugouPlaylist(
        {
          type: 'songlist',
          id: 'gcid_spoofed_uid',
          originalUrl: 'https://m.kugou.com/songlist/gcid_spoofed_uid/?uid=12345',
        },
        { token: 'valid_tok', userid: '12345' },
      );

      // Must NOT export user's 50 tracks! Must stay in preview mode with owner_unconfirmed.
      expect(playlist.retrieval?.mode).toBe('preview');
      expect(playlist.retrieval?.reason).toBe('owner_unconfirmed');
      expect(playlist.tracks).toHaveLength(1);
    });

    it('adversarial: pagination repeated-page replay must fail closed with INCOMPLETE_PLAYLIST', async () => {
      const mockHtml = `<html><script>window.$output = {"encode_gic":"gcid_replay","info":{"listinfo":{"name":"重放测试歌单","count":600,"list_create_userid":"12345"},"songs":[{"name":"预览1"}]}};</script></html>`;

      const page1Songs = Array.from({ length: 300 }, (_, i) => ({
        name: `歌曲 ${i + 1}`,
        FileHash: `hash_${i + 1}`,
      }));

      globalThis.fetch = vi.fn()
        // 1. fetchSonglistH5Output
        .mockResolvedValueOnce({
          ok: true,
          text: async () => mockHtml,
        } as Response)
        // 2. fetchKugouUserPlaylists
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            status: 1,
            data: {
              info: [{ listid: 999, name: '重放测试歌单', count: 600 }],
            },
          }),
        } as Response)
        // 3. fetchCloudlistAllTracks page 1: returns 300 songs
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            status: 1,
            data: { count: 600, info: page1Songs },
          }),
        } as Response)
        // 4. fetchCloudlistAllTracks page 2: BUG/REPLAY - returns the exact same 300 songs as page 1
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            status: 1,
            data: { count: 600, info: page1Songs },
          }),
        } as Response);

      const { fetchKugouPlaylist } = await import('./client');
      await expect(
        fetchKugouPlaylist(
          {
            type: 'songlist',
            id: 'gcid_replay',
            originalUrl: 'https://m.kugou.com/songlist/gcid_replay/',
          },
          { token: 'valid_tok', userid: '12345' },
        ),
      ).rejects.toThrowError(/duplicate page sequence/i);
    });

    it('preserves legitimate duplicate individual songs in cloudlist without dropping them', async () => {
      const mockHtml = `<html><script>window.$output = {"encode_gic":"gcid_dups","info":{"listinfo":{"name":"重复单曲歌单","count":4,"list_create_userid":"12345"},"songs":[{"name":"预览1"}]}};</script></html>`;

      // Legitimate duplicate songs: same song added twice to playlist
      const cloudSongs = [
        { name: '晴天', FileHash: 'hash_qingtian' },
        { name: '晴天', FileHash: 'hash_qingtian' },
        { name: '七里香', FileHash: 'hash_qilixiang' },
        { name: '夜曲', FileHash: 'hash_yequ' },
      ];

      globalThis.fetch = vi.fn()
        // 1. fetchSonglistH5Output
        .mockResolvedValueOnce({
          ok: true,
          text: async () => mockHtml,
        } as Response)
        // 2. fetchKugouUserPlaylists
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            status: 1,
            data: {
              info: [{ listid: 888, name: '重复单曲歌单', count: 4 }],
            },
          }),
        } as Response)
        // 3. fetchCloudlistAllTracks
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            status: 1,
            data: { count: 4, info: cloudSongs },
          }),
        } as Response);

      const { fetchKugouPlaylist } = await import('./client');
      const playlist = await fetchKugouPlaylist(
        {
          type: 'songlist',
          id: 'gcid_dups',
          originalUrl: 'https://m.kugou.com/songlist/gcid_dups/',
        },
        { token: 'valid_tok', userid: '12345' },
      );

      expect(playlist.retrieval?.mode).toBe('full');
      expect(playlist.tracks).toHaveLength(4);
      expect(playlist.tracks[0].title).toBe('晴天');
      expect(playlist.tracks[0].index).toBe(1);
      expect(playlist.tracks[1].title).toBe('晴天');
      expect(playlist.tracks[1].index).toBe(2);
      expect(playlist.tracks[2].title).toBe('七里香');
      expect(playlist.tracks[2].index).toBe(3);
      expect(playlist.tracks[3].title).toBe('夜曲');
      expect(playlist.tracks[3].index).toBe(4);
    });

    it('correctly handles >300 multi-page pagination (770 songs = 300 + 300 + 170) sequentially', async () => {
      const mockHtml = `<html><script>window.$output = {"encode_gic":"gcid_770","info":{"listinfo":{"name":"超大歌单","count":770,"list_create_userid":"12345"},"songs":[{"name":"预览1"}]}};</script></html>`;

      const page1 = Array.from({ length: 300 }, (_, i) => ({
        name: `歌曲 ${i + 1}`,
        FileHash: `hash_${i + 1}`,
      }));
      const page2 = Array.from({ length: 300 }, (_, i) => ({
        name: `歌曲 ${i + 301}`,
        FileHash: `hash_${i + 301}`,
      }));
      const page3 = Array.from({ length: 170 }, (_, i) => ({
        name: `歌曲 ${i + 601}`,
        FileHash: `hash_${i + 601}`,
      }));

      globalThis.fetch = vi.fn()
        // 1. fetchSonglistH5Output
        .mockResolvedValueOnce({
          ok: true,
          text: async () => mockHtml,
        } as Response)
        // 2. fetchKugouUserPlaylists
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            status: 1,
            data: {
              info: [{ listid: 770, name: '超大歌单', count: 770 }],
            },
          }),
        } as Response)
        // 3. fetchCloudlistAllTracks page 1
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            status: 1,
            data: { count: 770, info: page1 },
          }),
        } as Response)
        // 4. fetchCloudlistAllTracks page 2
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            status: 1,
            data: { count: 770, info: page2 },
          }),
        } as Response)
        // 5. fetchCloudlistAllTracks page 3
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            status: 1,
            data: { count: 770, info: page3 },
          }),
        } as Response);

      const { fetchKugouPlaylist } = await import('./client');
      const playlist = await fetchKugouPlaylist(
        {
          type: 'songlist',
          id: 'gcid_770',
          originalUrl: 'https://m.kugou.com/songlist/gcid_770/',
        },
        { token: 'valid_tok', userid: '12345' },
      );

      expect(playlist.retrieval?.mode).toBe('full');
      expect(playlist.tracks).toHaveLength(770);
      expect(playlist.tracks[0].index).toBe(1);
      expect(playlist.tracks[0].title).toBe('歌曲 1');
      expect(playlist.tracks[299].index).toBe(300);
      expect(playlist.tracks[299].title).toBe('歌曲 300');
      expect(playlist.tracks[300].index).toBe(301);
      expect(playlist.tracks[300].title).toBe('歌曲 301');
      expect(playlist.tracks[599].index).toBe(600);
      expect(playlist.tracks[599].title).toBe('歌曲 600');
      expect(playlist.tracks[600].index).toBe(601);
      expect(playlist.tracks[600].title).toBe('歌曲 601');
      expect(playlist.tracks[769].index).toBe(770);
      expect(playlist.tracks[769].title).toBe('歌曲 770');

      // Verify no gaps or duplicates in indices
      playlist.tracks.forEach((track, i) => {
        expect(track.index).toBe(i + 1);
      });
    });

    it('returns preview with auth_required when credentials are not supplied', async () => {
      const mockHtml = `<html><script>window.$output = {"encode_gic":"gcid_no_auth","info":{"listinfo":{"name":"公开歌单","count":100},"songs":[{"name":"预览歌曲1"}]}};</script></html>`;

      globalThis.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        text: async () => mockHtml,
      } as Response);

      const { fetchKugouPlaylist } = await import('./client');
      const playlist = await fetchKugouPlaylist({
        type: 'songlist',
        id: 'gcid_no_auth',
        originalUrl: 'https://m.kugou.com/songlist/gcid_no_auth/',
      });

      expect(playlist.retrieval?.mode).toBe('preview');
      expect(playlist.retrieval?.reason).toBe('auth_required');
      expect(playlist.tracks).toHaveLength(1);
    });

    it('returns preview with auth_invalid when Kugou API returns authentication error', async () => {
      const mockHtml = `<html><script>window.$output = {"encode_gic":"gcid_exp_token","info":{"listinfo":{"name":"我的歌单","count":100,"list_create_userid":"12345"},"songs":[{"name":"预览歌曲1"}]}};</script></html>`;

      globalThis.fetch = vi.fn()
        // 1. fetchSonglistH5Output
        .mockResolvedValueOnce({
          ok: true,
          text: async () => mockHtml,
        } as Response)
        // 2. fetchKugouUserPlaylists returns error code 20001 (Token expired/invalid)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            status: 0,
            error_code: 20001,
            error: 'User token invalid',
          }),
        } as Response);

      const { fetchKugouPlaylist } = await import('./client');
      const playlist = await fetchKugouPlaylist(
        {
          type: 'songlist',
          id: 'gcid_exp_token',
          originalUrl: 'https://m.kugou.com/songlist/gcid_exp_token/',
        },
        { token: 'expired_token', userid: '12345' },
      );

      expect(playlist.retrieval?.mode).toBe('preview');
      expect(playlist.retrieval?.reason).toBe('auth_invalid');
      expect(playlist.tracks).toHaveLength(1);
    });

    it('returns preview with owner_mismatch when logged-in user does not match H5 creator', async () => {
      const mockHtml = `<html><script>window.$output = {"encode_gic":"gcid_mismatch","info":{"listinfo":{"name":"他人歌单","count":50,"list_create_userid":"99999"},"songs":[{"name":"预览歌曲1"}]}};</script></html>`;

      globalThis.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        text: async () => mockHtml,
      } as Response);

      const { fetchKugouPlaylist } = await import('./client');
      const playlist = await fetchKugouPlaylist(
        {
          type: 'songlist',
          id: 'gcid_mismatch',
          originalUrl: 'https://m.kugou.com/songlist/gcid_mismatch/',
        },
        { token: 'valid_token', userid: '12345' },
      );

      expect(playlist.retrieval?.mode).toBe('preview');
      expect(playlist.retrieval?.reason).toBe('owner_mismatch');
      expect(playlist.tracks).toHaveLength(1);
    });

    it('matches favorite playlist "是冷汐呀喜欢的音乐" with user\'s "我喜欢" playlist and unlocks all songs', async () => {
      const mockHtml = `<html><script>window.$output = {"encode_gic":"gcid_3zr52qfrz2z063","info":{"listinfo":{"name":"是冷汐呀喜欢的音乐","count":417,"list_create_userid":1425711902,"list_create_username":"是冷汐呀","is_def":2},"songs":[{"name":"预览歌曲1"}]}};</script></html>`;

      const songs417 = Array.from({ length: 417 }, (_, i) => ({
        name: `喜欢的歌曲${i + 1}`,
        FileHash: `hash_${i + 1}`,
      }));

      globalThis.fetch = vi.fn()
        // 1. fetchSonglistH5Output
        .mockResolvedValueOnce({
          ok: true,
          text: async () => mockHtml,
        } as Response)
        // 2. fetchKugouUserPlaylists (returns "我喜欢" with 417 songs)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            status: 1,
            data: {
              total: 2,
              info: [
                { listid: 888, name: '我喜欢', count: 417 },
                { listid: 999, name: '其他自建歌单', count: 10 },
              ],
            },
          }),
        } as Response)
        // 3. fetchCloudlistAllTracks page 1 (300 songs)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            status: 1,
            data: {
              count: 417,
              info: songs417.slice(0, 300),
            },
          }),
        } as Response)
        // 4. fetchCloudlistAllTracks page 2 (117 songs)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            status: 1,
            data: {
              count: 417,
              info: songs417.slice(300),
            },
          }),
        } as Response);

      const { fetchKugouPlaylist } = await import('./client');
      const playlist = await fetchKugouPlaylist(
        {
          type: 'songlist',
          id: 'gcid_3zr52qfrz2z063',
          originalUrl: 'https://m.kugou.com/songlist/gcid_3zr52qfrz2z063/?uid=1425711902',
        },
        { token: 'valid_token', userid: '1425711902' },
      );

      expect(playlist.retrieval?.mode).toBe('full');
      expect(playlist.trackCount).toBe(417);
      expect(playlist.tracks).toHaveLength(417);
      expect(playlist.tracks[0].title).toBe('喜欢的歌曲1');
      expect(playlist.tracks[416].title).toBe('喜欢的歌曲417');
    });

    it('marks partial count_drift when natural pagination finishes with minor copyright/catalog drift (415 songs vs 417 expected)', async () => {
      const mockHtml = `<html><script>window.$output = {"encode_gic":"gcid_3zr52qfrz2z063","info":{"listinfo":{"name":"是冷汐呀喜欢的音乐","count":417,"list_create_userid":"1425711902"},"songs":[{"name":"预览歌曲"}]}};</script></html>`;
      const songs415 = Array.from({ length: 415 }, (_, i) => ({
        name: `歌曲_${i + 1}`,
        FileHash: `hash_${i + 1}`,
      }));

      globalThis.fetch = vi.fn()
        // 1. fetchSonglistH5Output
        .mockResolvedValueOnce({
          ok: true,
          text: async () => mockHtml,
        } as Response)
        // 2. fetchKugouUserPlaylists
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            status: 1,
            data: {
              info: [{ listid: 888, name: '我喜欢', count: 417 }],
            },
          }),
        } as Response)
        // 3. fetchCloudlistAllTracks page 1 (300 songs)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            status: 1,
            data: {
              count: 415,
              info: songs415.slice(0, 300),
            },
          }),
        } as Response)
        // 4. fetchCloudlistAllTracks page 2 (115 songs, < 300 so natural completion)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            status: 1,
            data: {
              count: 415,
              info: songs415.slice(300),
            },
          }),
        } as Response);

      const { fetchKugouPlaylist } = await import('./client');
      const playlist = await fetchKugouPlaylist(
        {
          type: 'songlist',
          id: 'gcid_3zr52qfrz2z063',
          originalUrl: 'https://m.kugou.com/songlist/gcid_3zr52qfrz2z063/?uid=1425711902',
        },
        { token: 'valid_token', userid: '1425711902' },
      );

      expect(playlist.retrieval).toEqual({
        mode: 'partial',
        reason: 'count_drift',
        expectedCount: 417,
        retrievedCount: 415,
      });
      expect(playlist.trackCount).toBe(417);
      expect(playlist.tracks).toHaveLength(415);
      expect(playlist.tracks[0].title).toBe('歌曲_1');
      expect(playlist.tracks[414].title).toBe('歌曲_415');
    });

    it('falls back safely to preview mode when cloudlist gateway returns error or is unavailable (never 502 crash)', async () => {
      const mockHtml = `<html><script>window.$output = {"encode_gic":"gcid_3zr52qfrz2z063","info":{"listinfo":{"name":"是冷汐呀喜欢的音乐","count":417,"list_create_userid":"1425711902"},"songs":[{"name":"预览歌曲1"},{"name":"预览歌曲2"}]}};</script></html>`;

      globalThis.fetch = vi.fn()
        // 1. fetchSonglistH5Output
        .mockResolvedValueOnce({
          ok: true,
          text: async () => mockHtml,
        } as Response)
        // 2. fetchKugouUserPlaylists
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            status: 1,
            data: {
              info: [{ listid: 888, name: '我喜欢', count: 417 }],
            },
          }),
        } as Response)
        // 3. fetchCloudlistAllTracks gateway fails with 500
        .mockResolvedValueOnce({
          ok: false,
          status: 500,
        } as Response);

      const { fetchKugouPlaylist } = await import('./client');
      const playlist = await fetchKugouPlaylist(
        {
          type: 'songlist',
          id: 'gcid_3zr52qfrz2z063',
          originalUrl: 'https://m.kugou.com/songlist/gcid_3zr52qfrz2z063/?uid=1425711902',
        },
        { token: 'valid_token', userid: '1425711902' },
      );

      // Must safely fall back to preview mode instead of throwing 502!
      expect(playlist.retrieval?.mode).toBe('preview');
      expect(playlist.retrieval?.reason).toBe('upstream_unavailable');
      expect(playlist.tracks).toHaveLength(2);
      expect(playlist.tracks[0].title).toBe('预览歌曲1');
    });

    it('accurately matches "我喜欢" (listid: 2) over "默认收藏" (listid: 1) for favorite music playlists', async () => {
      const mockHtml = `<html><script>window.$output = {"encode_gic":"gcid_3zr52qfrz2z063","info":{"listinfo":{"name":"是冷汐呀喜欢的音乐","count":417,"is_def":2,"list_create_userid":"1425711902"},"songs":[{"name":"预览歌曲1"}]}};</script></html>`;

      const songs436 = Array.from({ length: 436 }, (_, i) => ({
        hash: `HASH_${i + 1}`,
        name: `歌手_${i + 1} - 歌曲_${i + 1}.mp3`,
      }));

      globalThis.fetch = vi.fn()
        // 1. fetchSonglistH5Output
        .mockResolvedValueOnce({
          ok: true,
          text: async () => mockHtml,
        } as Response)
        // 2. fetchKugouUserPlaylists (returns both 默认收藏 id: 1 and 我喜欢 id: 2)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            status: 1,
            data: {
              info: [
                { listid: 1, name: '默认收藏', count: 0 },
                { listid: 2, name: '我喜欢', count: 436 },
              ],
            },
          }),
        } as Response)
        // 3. fetchCloudlistAllTracks page 1 (300 songs)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            status: 1,
            data: {
              count: 436,
              info: songs436.slice(0, 300),
            },
          }),
        } as Response)
        // 4. fetchCloudlistAllTracks page 2 (136 songs)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            status: 1,
            data: {
              count: 436,
              info: songs436.slice(300),
            },
          }),
        } as Response);

      const { fetchKugouPlaylist } = await import('./client');
      const playlist = await fetchKugouPlaylist(
        {
          type: 'songlist',
          id: 'gcid_3zr52qfrz2z063',
          originalUrl: 'https://m.kugou.com/songlist/gcid_3zr52qfrz2z063/?uid=1425711902',
        },
        { token: 'valid_token', userid: '1425711902' },
      );

      expect(playlist.retrieval?.mode).toBe('full');
      expect(playlist.tracks).toHaveLength(436);
      expect(playlist.tracks[0].title).toBe('歌曲_1');
    });

    it('restores correct song ordering by sorting tracks ascending by sort property', async () => {
      // Kugou returns songs in reverse/storage order, e.g. sort 2, then sort 0, then sort 1
      const unorderedSongs = [
        { hash: 'HASH_3', name: '歌手 - 第三首.mp3', sort: 2, fsort: 2 },
        { hash: 'HASH_1', name: '歌手 - 第一首.mp3', sort: 0, fsort: 0 },
        { hash: 'HASH_2', name: '歌手 - 第二首.mp3', sort: 1, fsort: 1 },
      ];

      globalThis.fetch = vi.fn()
        // 1. fetchKugouUserPlaylists (lookup name for listid 10)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            status: 1,
            data: {
              info: [{ listid: 10, name: '测试歌单', count: 3, type: 0, list_create_userid: 1425711902 }],
            },
          }),
        } as Response)
        // 2. fetchCloudlistAllTracks
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            status: 1,
            data: {
              count: 3,
              info: unorderedSongs,
            },
          }),
        } as Response);

      const { fetchKugouPlaylist } = await import('./client');
      const playlist = await fetchKugouPlaylist(
        {
          type: 'cloudlist',
          id: '10',
          originalUrl: 'https://m.kugou.com/songlist/?listid=10',
        },
        { token: 'valid_token', userid: '1425711902' },
      );

      expect(playlist.tracks).toHaveLength(3);
      expect(playlist.tracks[0].title).toBe('第一首');
      expect(playlist.tracks[0].index).toBe(1);
      expect(playlist.tracks[1].title).toBe('第二首');
      expect(playlist.tracks[1].index).toBe(2);
      expect(playlist.tracks[2].title).toBe('第三首');
      expect(playlist.tracks[2].index).toBe(3);
    });

    it('filters out collected playlists and returns only self-created playlists in fetchKugouUserPlaylists', async () => {
      globalThis.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          status: 1,
          data: {
            total: 3,
            info: [
              { listid: 1, name: '默认收藏', count: 10, type: 0, list_create_userid: 1425711902 },
              { listid: 2, name: '我喜欢', count: 50, type: 0, list_create_userid: 1425711902 },
              { listid: 100, name: '某人收藏的精选集', count: 88, type: 1, list_create_userid: 987654321 },
            ],
          },
        }),
      } as Response);

      const { fetchKugouUserPlaylists } = await import('./client');
      const res = await fetchKugouUserPlaylists('valid_token', '1425711902');

      expect(res.playlists).toHaveLength(2);
      expect(res.playlists.map((p) => p.name)).toEqual(['默认收藏', '我喜欢']);
      expect(res.total).toBe(2);
    });

    it('successfully parses Kugou collection playlist (Kugou Lite / Concept Edition) login-free', async () => {
      const mockInfo = {
        status: 1,
        data: {
          specialname: '概念版歌单测试',
          nickname: '概念版测试用户',
          user_avatar: 'https://imge.kugou.com/kugouicon/avatar.jpg',
          songcount: 2,
          publishtime: '2026-10-06 12:00:00',
        },
      };

      const mockTracks = {
        status: 1,
        data: {
          count: 2,
          info: [
            {
              name: '周杰伦 - 晴天',
              singername: '周杰伦',
              albuminfo: { name: '叶惠美' },
              hash: 'HASH_COLLECTION_1',
              timelen: 269000,
              cover: 'https://imge.kugou.com/cover1.jpg',
            },
            {
              name: '孙燕姿 - 漩涡',
              singername: '孙燕姿',
              albuminfo: { name: '同名专辑' },
              hash: 'HASH_COLLECTION_2',
              timelen: 240000,
              cover: 'https://imge.kugou.com/cover2.jpg',
            },
          ],
        },
      };

      globalThis.fetch = vi.fn().mockImplementation(async (url: string) => {
        if (typeof url === 'string' && url.includes('mobiles.kugou.com')) {
          return {
            ok: true,
            json: async () => mockInfo,
          } as Response;
        }
        if (typeof url === 'string' && url.includes('pubsongscdn.kugou.com')) {
          return {
            ok: true,
            json: async () => mockTracks,
          } as Response;
        }
        return { ok: false, status: 404 } as Response;
      });

      const { fetchKugouPlaylist } = await import('./client');
      const playlist = await fetchKugouPlaylist({
        type: 'collection',
        id: 'collection_3_1504683618_2_0',
        originalUrl:
          'https://activity.kugou.com/share/v-a00a45b0/index.html?specialid=0&global_specialid=collection_3_1504683618_2_0',
        specialid: 0,
      });

      expect(playlist.name).toBe('概念版歌单测试');
      expect(playlist.creator).toBe('概念版测试用户');
      expect(playlist.coverUrl).toBe('https://imge.kugou.com/kugouicon/avatar.jpg');
      expect(playlist.trackCount).toBe(2);
      expect(playlist.tracks).toHaveLength(2);
      expect(playlist.tracks[0].title).toBe('晴天');
      expect(playlist.tracks[0].artist).toBe('周杰伦');
      expect(playlist.tracks[0].id).toBe('HASH_COLLECTION_1');
      expect(playlist.tracks[1].title).toBe('漩涡');
      expect(playlist.tracks[1].artist).toBe('孙燕姿');
    });

    it('rejects fetchUserPlaylists with INVALID_INPUT 400 and authRequired when unauthenticated', async () => {
      await expect(kugouProvider.fetchUserPlaylists!('1425711902')).rejects.toMatchObject({
        code: 'INVALID_INPUT',
        statusCode: 400,
        details: { authRequired: true, platform: 'kugou' },
      });
    });

    it('wraps Kugou gateway network/JSON errors into UPSTREAM_ERROR / PARSE_ERROR instead of 500 INTERNAL_ERROR', async () => {
      const originalFetch = globalThis.fetch;
      try {
        globalThis.fetch = vi.fn().mockRejectedValueOnce(new TypeError('network reset'));
        const { fetchKugouUserPlaylists } = await import('./client');
        await expect(fetchKugouUserPlaylists('tok', '1425711902')).rejects.toMatchObject({
          code: 'UPSTREAM_ERROR',
          statusCode: 502,
        });

        globalThis.fetch = vi.fn().mockResolvedValueOnce({
          ok: true,
          json: async () => {
            throw new SyntaxError('Unexpected token < in JSON');
          },
        } as unknown as Response);
        await expect(fetchKugouUserPlaylists('tok', '1425711902')).rejects.toMatchObject({
          code: 'PARSE_ERROR',
          statusCode: 502,
        });
      } finally {
        globalThis.fetch = originalFetch;
      }
    });

    it('isKugouAuthError returns false for transient/unknown errors and true only for explicit auth errors', async () => {
      const { isKugouAuthError } = await import('./client');
      expect(isKugouAuthError({ status: 1 })).toBe(false);
      expect(isKugouAuthError({ status: 0, error_code: 50000, error: 'server busy' })).toBe(false);
      expect(isKugouAuthError({ status: 0, error_code: 0, msg: 'request failed temporarily' })).toBe(false);
      expect(isKugouAuthError({ status: 0, error_code: 20001 })).toBe(true);
      expect(isKugouAuthError({ status: 0, error_code: 401 })).toBe(true);
      expect(isKugouAuthError({ status: 0, error: 'token expired' })).toBe(true);
      expect(isKugouAuthError({ status: 0, msg: '登录已过期' })).toBe(true);
    });

    it('validates userid format and token length in fetchKugouUserProfile', async () => {
      await expect(fetchKugouUserProfile('valid_token', 'abc')).rejects.toMatchObject({
        code: 'INVALID_INPUT',
        statusCode: 400,
      });
      await expect(fetchKugouUserProfile('valid_token', '12')).rejects.toMatchObject({
        code: 'INVALID_INPUT',
        statusCode: 400,
      });
      await expect(fetchKugouUserProfile('ab', '1425711902')).rejects.toMatchObject({
        code: 'INVALID_INPUT',
        statusCode: 400,
      });
      await expect(fetchKugouUserProfile('a'.repeat(513), '1425711902')).rejects.toMatchObject({
        code: 'INVALID_INPUT',
        statusCode: 400,
      });
    });

    it('fails closed with INCOMPLETE_PLAYLIST when H5 preview reports songs but yields 0 valid tracks', async () => {
      const mockHtml = `<html><script>window.$output = {"encode_gic":"gcid_empty_preview","info":{"listinfo":{"name":"空预览歌单","count":50},"songs":[]}};</script></html>`;

      globalThis.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        text: async () => mockHtml,
      } as Response);

      const { fetchKugouPlaylist } = await import('./client');
      await expect(
        fetchKugouPlaylist({
          type: 'songlist',
          id: 'gcid_empty_preview',
          originalUrl: 'https://m.kugou.com/songlist/gcid_empty_preview/',
        }),
      ).rejects.toMatchObject({
        code: 'INCOMPLETE_PLAYLIST',
        statusCode: 502,
      });
    });
  });
});
