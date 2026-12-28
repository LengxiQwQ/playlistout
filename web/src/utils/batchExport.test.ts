import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  sanitizeSheetName,
  exportToMultiSheetExcel,
  exportToZip,
  abortableDelay,
} from './batchExport';
import type { Playlist } from '../api/types';

describe('batchExport utilities', () => {
  beforeEach(() => {
    // Mock URL and DOM download triggers
    window.URL.createObjectURL = vi.fn(() => 'blob:mock-url');
    window.URL.revokeObjectURL = vi.fn();
  });

  describe('sanitizeSheetName', () => {
    it('cleans invalid Excel characters, strips leading/trailing single quotes, and controls length', () => {
      expect(sanitizeSheetName('周杰伦:精选/列表*?')).toBe('周杰伦_精选_列表__');
      expect(sanitizeSheetName("'周杰伦精选'")).toBe('周杰伦精选');
      expect(sanitizeSheetName("'''onlyquotes'''")).toBe('onlyquotes');
      expect(sanitizeSheetName("'''")).toBe('歌单');
      expect(sanitizeSheetName('')).toBe('歌单');
      const longName = '这是一个特别特别特别特别特别特别长长长长长长长长长长长长的歌单名字';
      expect(sanitizeSheetName(longName).length).toBeLessThanOrEqual(28);
    });
  });

  describe('abortableDelay', () => {
    it('resolves immediately when AbortSignal aborts', async () => {
      const controller = new AbortController();
      const start = Date.now();
      const delayPromise = abortableDelay(10_000, controller.signal);
      controller.abort();
      await delayPromise;
      expect(Date.now() - start).toBeLessThan(200);
    });
  });

  describe('exportToMultiSheetExcel', () => {
    it('creates workbook with index sheet and playlist sheets', async () => {
      const mockPlaylists: Playlist[] = [
        {
          platform: 'qqmusic',
          id: '101',
          name: '民谣合集',
          creator: '歌手A',
          trackCount: 2,
          tracks: [
            { index: 1, title: '南山南', artist: '马頔', album: '孤岛', durationMs: 240000 },
            { index: 2, title: '安和桥', artist: '宋冬野', album: '安和桥北', durationMs: 260000 },
          ],
        },
        {
          platform: 'qqmusic',
          id: '102',
          name: '摇滚时代',
          creator: '歌手B',
          trackCount: 1,
          tracks: [
            { index: 1, title: '无地自容', artist: '黑豹乐队', album: '黑豹', durationMs: 310000 },
          ],
        },
      ];

      const res = await exportToMultiSheetExcel(mockPlaylists, '测试用户');
      expect(res.filename).toContain('【QQ 音乐歌单合集】测试用户');
      expect(res.filename).toContain('.xlsx');

      const neteaseRes = await exportToMultiSheetExcel(mockPlaylists, '网易云测试', 'netease');
      expect(neteaseRes.filename).toContain('【网易云音乐歌单合集】网易云测试');
    });

    it('escapes formula injection payloads in index sheet and playlist metadata cells', async () => {
      const capturedBlobs: Blob[] = [];
      window.URL.createObjectURL = vi.fn((blob: Blob) => {
        capturedBlobs.push(blob);
        return 'blob:mock-url';
      });

      const formulaName = '=HYPERLINK("https://evil.example","Click")';
      const maliciousPlaylists: Playlist[] = [
        {
          platform: 'qqmusic',
          id: '101',
          name: formulaName,
          creator: '+CMD("calc")',
          tags: ['@SUM(A1:A2)'],
          description: '-1+1',
          sourceUrl: '=IMPORTXML("https://evil.example","//a")',
          trackCount: 1,
          tracks: [
            { index: 1, title: '=1+1', artist: '@Artist', album: '+Album', durationMs: 120000 },
          ],
        },
      ];

      await exportToMultiSheetExcel(maliciousPlaylists, '=EVIL_USER');

      const XLSX = await import('xlsx');
      const wb = XLSX.read(await capturedBlobs[0].arrayBuffer(), { type: 'array' });

      const indexSheet = wb.Sheets['【目录】歌单索引'];
      const indexRows = XLSX.utils.sheet_to_json<(string | number)[]>(indexSheet, { header: 1 });
      expect(indexRows[0][1]).toBe("'=EVIL_USER 的公开歌单合集");
      expect(indexRows[4][1]).toBe(`'${formulaName}`);
      expect(indexRows[4][3]).toBe("'+CMD(\"calc\")");
      expect(indexRows[4][4]).toBe("'@SUM(A1:A2)");
      expect(indexRows[4][6]).toBe('https://y.qq.com/n/ryqq/playlist/101');

      const playlistSheetName = wb.SheetNames[1];
      const playlistRows = XLSX.utils.sheet_to_json<(string | number)[]>(wb.Sheets[playlistSheetName], { header: 1 });
      expect(playlistRows[0][1]).toBe(`'${formulaName}`);
      expect(playlistRows[1][1]).toBe("'+CMD(\"calc\")");
      expect(playlistRows[2][1]).toBe("'@SUM(A1:A2)");
      expect(playlistRows[3][1]).toBe('https://y.qq.com/n/ryqq/playlist/101');
      expect(playlistRows[4][1]).toBe("'-1+1");
    });

    it('deduplicates sheet names case-insensitively and preserves .xlsx extension for long nicknames', async () => {
      const capturedBlobs: Blob[] = [];
      window.URL.createObjectURL = vi.fn((blob: Blob) => {
        capturedBlobs.push(blob);
        return 'blob:mock-url';
      });

      const playlists: Playlist[] = [
        {
          platform: 'qqmusic',
          id: '1',
          name: 'Rock',
          trackCount: 1,
          tracks: [{ index: 1, title: 'Song 1', artist: 'A' }],
        },
        {
          platform: 'qqmusic',
          id: '2',
          name: 'rock',
          trackCount: 1,
          tracks: [{ index: 1, title: 'Song 2', artist: 'B' }],
        },
      ];

      const res = await exportToMultiSheetExcel(playlists, '超长昵称'.repeat(40), 'qqmusic');
      expect(res.filename.endsWith('.xlsx')).toBe(true);

      const XLSX = await import('xlsx');
      const wb = XLSX.read(await capturedBlobs[0].arrayBuffer(), { type: 'array' });
      expect(wb.SheetNames).toEqual(['【目录】歌单索引', 'Rock', 'rock_2']);
    });
  });

  describe('exportToZip', () => {
    it('creates zip file with multiple playlist exports', async () => {
      const mockPlaylists: Playlist[] = [
        {
          platform: 'qqmusic',
          id: '101',
          name: '民谣合集',
          creator: '歌手A',
          trackCount: 1,
          tracks: [
            { index: 1, title: '南山南', artist: '马頔', album: '孤岛', durationMs: 240000 },
          ],
        },
      ];

      const res = await exportToZip(mockPlaylists, '测试用户', 'csv');
      expect(res.filename).toContain('【QQ 音乐歌单合集】测试用户');
      expect(res.filename).toContain('.zip');

      const neteaseRes = await exportToZip(mockPlaylists, '网易云测试', 'csv', 'netease');
      expect(neteaseRes.filename).toContain('【网易云音乐歌单合集】网易云测试');

      const m3u8Res = await exportToZip(mockPlaylists, 'M3U8用户', 'm3u8');
      expect(m3u8Res.filename).toContain('(M3U8)');
      expect(m3u8Res.filename).toContain('.zip');
    });

    it('skips the download when the signal is aborted before the archive is ready', async () => {
      const createObjectURL = vi.fn(() => 'blob:mock-url');
      window.URL.createObjectURL = createObjectURL;
      const controller = new AbortController();
      controller.abort();

      const res = await exportToZip(
        [
          {
            platform: 'qqmusic',
            id: '101',
            name: '民谣合集',
            trackCount: 1,
            tracks: [{ index: 1, title: '南山南', artist: '马頔', album: '孤岛', durationMs: 240000 }],
          },
        ],
        '测试用户',
        'csv',
        undefined,
        controller.signal,
      );

      expect(res.aborted).toBe(true);
      expect(createObjectURL).not.toHaveBeenCalled();
    });

    it('names archive entries 歌单名 - 作者.ext and deduplicates with (2)', async () => {
      const capturedBlobs: Blob[] = [];
      window.URL.createObjectURL = vi.fn((blob: Blob) => {
        capturedBlobs.push(blob);
        return 'blob:mock-url';
      });

      const mockPlaylists: Playlist[] = [
        {
          platform: 'qqmusic',
          id: '101',
          name: '民谣合集',
          creator: '歌手A',
          trackCount: 1,
          tracks: [{ index: 1, title: '南山南', artist: '马頔', durationMs: 240000 }],
        },
        {
          platform: 'qqmusic',
          id: '102',
          name: '民谣合集',
          creator: '歌手A',
          trackCount: 1,
          tracks: [{ index: 1, title: '安和桥', artist: '宋冬野', durationMs: 260000 }],
        },
      ];

      await exportToZip(mockPlaylists, '测试用户', 'csv');

      const JSZip = (await import('jszip')).default;
      const zip = await JSZip.loadAsync(await capturedBlobs[0].arrayBuffer());
      expect(Object.keys(zip.files).sort()).toEqual(['民谣合集 - 歌手A (2).csv', '民谣合集 - 歌手A.csv']);
    });

    it('preserves .zip extension for long nicknames', async () => {
      const res = await exportToZip(
        [
          {
            platform: 'qqmusic',
            id: '101',
            name: '歌单',
            trackCount: 1,
            tracks: [{ index: 1, title: 'Song', artist: 'A' }],
          },
        ],
        '超长昵称'.repeat(40),
        'csv',
        'qqmusic',
      );
      expect(res.filename.endsWith('.zip')).toBe(true);
    });
  });

  describe('fetchMultiplePlaylists', () => {
    it('passes batchTicket to parsePlaylist and collects successful playlists', async () => {
      const { fetchMultiplePlaylists } = await import('./batchExport');
      const playlistApi = await import('../api/playlist');

      const parseSpy = vi.spyOn(playlistApi, 'parsePlaylist').mockResolvedValue({
        success: true,
        data: {
          platform: 'qqmusic',
          id: '101',
          name: '民谣合集',
          trackCount: 1,
          tracks: [{ id: 't1', title: 'Song 1', artist: 'Artist 1' }],
        } as any,
      });

      const summaries = [
        { id: '101', name: '民谣合集', trackCount: 1, sourceUrl: 'https://test.com/101' },
      ];

      const res = await fetchMultiplePlaylists(summaries, undefined, undefined, 'qqmusic', 'mock_batch_ticket_123');

      expect(res.successfulPlaylists.length).toBe(1);
      expect(res.failedCount).toBe(0);
      expect(res.failures).toEqual([]);
      expect(parseSpy).toHaveBeenCalledWith(
        'https://test.com/101',
        undefined,
        'qqmusic',
        undefined,
        false,
        undefined,
        'mock_batch_ticket_123',
      );
    });

    it('collects detailed failures with error code and message on failure', async () => {
      const { fetchMultiplePlaylists } = await import('./batchExport');
      const playlistApi = await import('../api/playlist');

      vi.spyOn(playlistApi, 'parsePlaylist').mockResolvedValueOnce({
        success: false,
        error: {
          code: 'NETWORK_ERROR',
          message: 'Failed to fetch',
        },
      });

      const summaries = [
        { id: '999', name: '失败歌单', trackCount: 5, sourceUrl: 'https://test.com/999' },
      ];

      const res = await fetchMultiplePlaylists(summaries, undefined, undefined, 'netease');

      expect(res.successfulPlaylists.length).toBe(0);
      expect(res.failedCount).toBe(1);
      expect(res.failures.length).toBe(1);
      expect(res.failures[0]).toEqual({
        id: '999',
        name: '失败歌单',
        code: 'NETWORK_ERROR',
        message: 'Failed to fetch',
      });
    });

    it('records empty playlist with EMPTY_PLAYLIST code', async () => {
      const { fetchMultiplePlaylists } = await import('./batchExport');
      const playlistApi = await import('../api/playlist');

      vi.spyOn(playlistApi, 'parsePlaylist').mockResolvedValueOnce({
        success: true,
        data: {
          platform: 'netease',
          id: '888',
          name: '空歌单',
          trackCount: 0,
          tracks: [],
        } as any,
      });

      const summaries = [
        { id: '888', name: '空歌单', trackCount: 0, sourceUrl: 'https://test.com/888' },
      ];

      const res = await fetchMultiplePlaylists(summaries, undefined, undefined, 'netease');

      expect(res.successfulPlaylists.length).toBe(0);
      expect(res.failedCount).toBe(1);
      expect(res.failures[0].code).toBe('EMPTY_PLAYLIST');
    });
  });
});
