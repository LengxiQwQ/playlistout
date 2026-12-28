import { describe, it, expect, vi } from 'vitest';
import type { Playlist, Track } from '../api/types';
import {
  sanitizeFilename,
  sanitizeSpreadsheetCell,
  buildPlaylistStem,
  buildExportBaseName,
  makeUniqueFilename,
  generateTXT,
  generateCSV,
  generateXLSX,
  generateJSON,
  generateM3U8,
  exportPlaylist,
} from './export';

import { formatTracksForClipboard, copyToClipboard } from './clipboard';
import * as XLSX from 'xlsx';

const sampleTracks: Track[] = [
  {
    index: 1,
    id: '001',
    title: '晴天',
    artist: '周杰伦',
    album: '叶惠美',
    isrc: 'TWUM72300001',
    durationMs: 269000,
    coverUrl: 'https://y.gtimg.cn/music/photo_new/T002R300x300M000003ALB.jpg',
    sourceUrl: 'https://y.qq.com/n/ryqq/songDetail/001',
  },
  {
    index: 2,
    id: '002',
    title: 'Shape of You',
    artist: 'Ed Sheeran',
    album: '÷ (Divide)',
    durationMs: 233000,
  },
  {
    index: 3,
    id: '003',
    title: '사랑을 했다 (LOVE SCENARIO)',
    artist: 'iKON (아이콘)',
    album: 'Return',
    durationMs: 209000,
  },
  {
    index: 4,
    id: '004',
    title: 'Lemon',
    artist: '米津玄師',
    album: 'Lemon',
    durationMs: 255000,
  },
  {
    index: 5,
    id: '005',
    title: 'Song with, "Comma" & \nNewline',
    artist: 'Artist A, Artist B',
    album: 'Special Album',
    durationMs: 180000,
  },
  {
    index: 6,
    id: '006',
    title: '=SUM(A1:B1)', // Formula injection test
    artist: '+DangerousArtist, @AtArtist, -MinusArtist',
    album: '=1+1',
    durationMs: 120000,
  },
  {
    index: 7,
    id: '007',
    title: 'No Album Song',
    artist: 'Solo Artist',
    // Missing album and duration
  },
  {
    index: 8,
    id: '001', // Legitimate duplicate track (same as track 1)
    title: '晴天',
    artist: '周杰伦',
    album: '叶惠美',
    durationMs: 269000,
  },
];

const samplePlaylist: Playlist = {
  platform: 'qqmusic',
  id: '9044196528',
  name: '多语言/特殊字符/重复歌单 🎵 <Test>',
  creator: 'MusicMaster / 音乐家',
  coverUrl: 'https://qpic.y.qq.com/music_cover/test/300?n=1',
  trackCount: 8,
  tracks: sampleTracks,
  createTime: 1696904605,
  updateTime: 1771679922,
  description: '这是一个测试歌单简介',
  tags: ['民谣', '流行'],
  playCount: 10516,
  sourceUrl: 'https://y.qq.com/n/ryqq/playlist/9044196528',
};

describe('Filename Sanitization', () => {
  it('removes forbidden characters and trims spaces', () => {
    expect(sanitizeFilename('My: Playlist/ <2026>? * "test" |')).toBe('My Playlist 2026 test');
  });

  it('handles reserved Windows device names safely (including dotted forms)', () => {
    expect(sanitizeFilename('CON')).toBe('CON_file');
    expect(sanitizeFilename('nul')).toBe('nul_file');
    expect(sanitizeFilename('prn')).toBe('prn_file');
    expect(sanitizeFilename('com1')).toBe('com1_file');
    expect(sanitizeFilename('CON.txt')).toBe('CON_file.txt');
    expect(sanitizeFilename('nul.backup')).toBe('nul_file.backup');
    expect(sanitizeFilename('LPT1.json')).toBe('LPT1_file.json');
  });

  it('removes leading and trailing dots and whitespace (including after truncation)', () => {
    expect(sanitizeFilename('  ...my_playlist...  ')).toBe('my_playlist');
    const dottedLong = `${'a'.repeat(99)}...xyz`;
    const sanitized = sanitizeFilename(dottedLong);
    expect(sanitized.length).toBeLessThanOrEqual(100);
    expect(sanitized.endsWith('.')).toBe(false);
    expect(sanitized).toBe('a'.repeat(99));
  });

  it('caps long filenames to 100 characters', () => {
    const longName = 'a'.repeat(150);
    const sanitized = sanitizeFilename(longName);
    expect(sanitized.length).toBeLessThanOrEqual(100);
  });

  it('uses fallback when string is empty or completely illegal', () => {
    expect(sanitizeFilename('')).toBe('playlist');
    expect(sanitizeFilename('   ')).toBe('playlist');
    expect(sanitizeFilename('???')).toBe('playlist');
  });
});

describe('Unified Export Naming', () => {
  it('builds 【平台】歌单名 - 作者 base names', () => {
    expect(buildExportBaseName({ platform: 'qqmusic', name: '夜曲精选', creator: '周杰伦' })).toBe(
      '【QQ 音乐】夜曲精选 - 周杰伦',
    );
    expect(buildExportBaseName({ platform: 'netease', name: '华语精选', creator: '音乐研究所' })).toBe(
      '【网易云音乐】华语精选 - 音乐研究所',
    );
    expect(buildExportBaseName({ platform: 'kuwo', name: '经典老歌', creator: '酷我DJ' })).toBe(
      '【酷我音乐】经典老歌 - 酷我DJ',
    );
    expect(buildExportBaseName({ platform: 'migu', name: '动感地带', creator: '咪咕音乐人' })).toBe(
      '【咪咕音乐】动感地带 - 咪咕音乐人',
    );
  });

  it('omits the creator segment when there is no creator', () => {
    expect(buildExportBaseName({ platform: 'kugou', name: '酷狗热歌', creator: '' })).toBe(
      '【酷狗音乐】酷狗热歌',
    );
  });

  it('falls back to a generic platform label for unknown platforms', () => {
    expect(buildExportBaseName({ platform: 'xiami', name: '测试歌单' })).toBe('【音乐平台】测试歌单');
  });

  it('keeps the platform prefix when the name is very long', () => {
    const baseName = buildExportBaseName({ platform: 'qishui', name: '长'.repeat(200) });
    expect(baseName.startsWith('【汽水音乐】')).toBe(true);
    expect(baseName.length).toBeLessThanOrEqual(100);
  });

  it('builds archive-internal stems without platform or index', () => {
    expect(buildPlaylistStem('民谣合集', '歌手A')).toBe('民谣合集 - 歌手A');
    expect(buildPlaylistStem('民谣合集', undefined)).toBe('民谣合集');
  });

  it('deduplicates file names Windows-style: (2), (3), ...', () => {
    const used = new Set<string>();
    expect(makeUniqueFilename('歌单.csv', used)).toBe('歌单.csv');
    expect(makeUniqueFilename('歌单.csv', used)).toBe('歌单 (2).csv');
    expect(makeUniqueFilename('歌单.csv', used)).toBe('歌单 (3).csv');
    expect(makeUniqueFilename('歌单.json', used)).toBe('歌单.json');
  });
});

describe('Spreadsheet Formula Injection Protection', () => {
  it('prepends single quote to formulas starting with =, +, -, @, \\t, \\r', () => {
    expect(sanitizeSpreadsheetCell('=1+1')).toBe("'=1+1");
    expect(sanitizeSpreadsheetCell('+cmd')).toBe("'+cmd");
    expect(sanitizeSpreadsheetCell('-100')).toBe("'-100");
    expect(sanitizeSpreadsheetCell('@SUM')).toBe("'@SUM");
    expect(sanitizeSpreadsheetCell('\tTabStart')).toBe("'\tTabStart");
  });

  it('leaves normal text unchanged', () => {
    expect(sanitizeSpreadsheetCell('晴天')).toBe('晴天');
    expect(sanitizeSpreadsheetCell('Shape of You')).toBe('Shape of You');
  });
});

describe('TXT Export', () => {
  it('generates stationery header with createTime first and exportTime second, followed by track list', () => {
    const txt = generateTXT(samplePlaylist);

    expect(txt).toContain('创建时间: 2023-10-10');
    expect(txt).toContain('导出时间: ');
    expect(txt).toContain('导出工具: Playlist Out (https://playlistout.lengxiqwq.com)');
    expect(txt).toContain('歌单名称: 多语言/特殊字符/重复歌单 🎵 <Test>');
    expect(txt).toContain('歌单作者: MusicMaster / 音乐家');
    expect(txt).toContain('风格标签: 民谣 · 流行');
    expect(txt).toContain('总播放量: 10,516 次');
    expect(txt).toContain('歌单简介:');
    expect(txt).toContain('这是一个测试歌单简介');

    // Verify createTime is before exportTime
    const createIdx = txt.indexOf('创建时间:');
    const exportIdx = txt.indexOf('导出时间:');
    expect(createIdx).toBeGreaterThan(-1);
    expect(exportIdx).toBeGreaterThan(createIdx);

    // Track 1
    expect(txt).toContain('晴天 - 周杰伦 - 叶惠美');
    // Track 3 (Korean)
    expect(txt).toContain('사랑을 했다 (LOVE SCENARIO) - iKON (아이콘) - Return');
    // Track 4 (Japanese)
    expect(txt).toContain('Lemon - 米津玄師 - Lemon');
    // Track 6 (Formula raw text preserved faithfully in TXT)
    expect(txt).toContain('=SUM(A1:B1) - +DangerousArtist, @AtArtist, -MinusArtist - =1+1');
    // Track 7 (Missing album)
    expect(txt).toContain('No Album Song - Solo Artist');
    // Track 8 (Legitimate duplicate survives)
    expect(txt).toContain('晴天 - 周杰伦 - 叶惠美');
  });
});

describe('CSV Export', () => {
  it('generates RFC 4180 pure standard CSV table by default (no # comment lines)', () => {
    const csv = generateCSV(samplePlaylist);

    // Verify UTF-8 BOM is present
    expect(csv.charCodeAt(0)).toBe(0xfeff);

    const content = csv.slice(1);
    // Standard RFC 4180: starts directly with language-neutral interoperability headers.
    expect(
      content.startsWith('title,artist,album,isrc,duration,url,index,type,vip,status'),
    ).toBe(true);
    expect(content).not.toContain('# 创建时间');
    expect(content).not.toContain('# 导出工具');

    // Check track with comma and newline escaping
    expect(content).toContain('"Song with, ""Comma"" & \nNewline"');

    // Check formula injection mitigation in CSV
    expect(content).toContain("'=SUM(A1:B1)");
    expect(content).toContain("'+DangerousArtist");

    // Check Korean & Japanese & Unicode
    expect(content).toContain('사랑을 했다 (LOVE SCENARIO)');
    expect(content).toContain('米津玄師');

    // Core migration metadata is normalized and duplicates are preserved.
    expect(content).toContain('晴天,周杰伦,叶惠美,TWUM72300001,269,https://y.qq.com/n/ryqq/songDetail/001,1,track,false,playable');
    expect(content).toContain('晴天,周杰伦,叶惠美,,269,,8,track,false,playable');
  });

  it('includes metadata comments when options.includeMetadata is true', () => {
    const csv = generateCSV(samplePlaylist, { includeMetadata: true });

    expect(csv.charCodeAt(0)).toBe(0xfeff);
    const content = csv.slice(1);
    expect(content).toContain('# 创建时间: 2023-10-10');
    expect(content).toContain('# 导出时间: ');
    expect(content).toContain('# 导出工具: Playlist Out (https://playlistout.lengxiqwq.com)');
    expect(content).toContain('# 歌单名称: 多语言/特殊字符/重复歌单 🎵 <Test>');
    expect(content).toContain('# 歌单作者: MusicMaster / 音乐家');
    expect(content).toContain('title,artist,album,isrc,duration,url,index,type,vip,status');
  });
});

describe('Cross-Platform Compatibility: NetEase Millisecond Timestamps & Partial Playlists', () => {
  it('defensively normalizes NetEase millisecond timestamps (> 1e11) to valid date strings', () => {
    const neteasePlaylist: Playlist = {
      platform: 'netease',
      id: '2756674066',
      name: '网易云测试歌单',
      trackCount: 1,
      tracks: [sampleTracks[0]],
      createTime: 1555304659510, // Milliseconds timestamp
      updateTime: 1727861572110,
    };

    const txt = generateTXT(neteasePlaylist);
    expect(txt).toContain('创建时间: 2019-04-15');
    expect(txt).not.toContain('5120'); // Must not be 50000+ years in the future

    const jsonStr = generateJSON(neteasePlaylist);
    const parsedJson = JSON.parse(jsonStr);
    expect(parsedJson.createTime).toContain('2019-04-15');
  });

  it('accurately handles partial playlists (e.g. Kugou preview mode: 10 of 124 songs)', () => {
    const partialPlaylist: Playlist = {
      platform: 'kugou',
      id: 'gcid_preview_123',
      name: '酷狗预览歌单',
      trackCount: 124,
      tracks: [sampleTracks[0], sampleTracks[1]], // Only 2 loaded
      createTime: 1696904605,
    };

    // TXT check
    const txt = generateTXT(partialPlaylist);
    expect(txt).toContain('已解析歌曲: 2 / 124 首');
    expect(txt).toContain('已解析部分总时长');
    expect(txt).not.toContain('歌曲总数: 124 首 (总时长');

    // CSV with metadata check
    const csv = generateCSV(partialPlaylist, { includeMetadata: true });
    expect(csv).toContain('# 已解析歌曲: 2 / 124 首');

    // JSON check
    const jsonStr = generateJSON(partialPlaylist);
    const parsed = JSON.parse(jsonStr);
    expect(parsed.trackCount).toBe(124);
    expect(parsed.loadedTrackCount).toBe(2);
    expect(parsed.isPartial).toBe(true);
    expect(parsed.totalDuration).toBeUndefined();
    expect(parsed.loadedDuration).toBeTruthy();
  });

  it('treats retrieval.mode === preview as partial across all five text/table/json/markdown exporters', async () => {
    const { generateMarkdown } = await import('./export');
    const previewPlaylist: Playlist = {
      platform: 'kugou',
      id: 'gcid_preview_equal',
      name: '预览模式歌单',
      trackCount: 2,
      tracks: [sampleTracks[0], sampleTracks[1]],
      retrieval: {
        mode: 'preview',
        reason: 'auth_required',
        expectedCount: 100,
        retrievedCount: 2,
      },
    };

    const jsonParsed = JSON.parse(generateJSON(previewPlaylist));
    expect(jsonParsed.isPartial).toBe(true);
    expect(jsonParsed.retrieval).toEqual(previewPlaylist.retrieval);

    expect(generateTXT(previewPlaylist)).toContain('已解析歌曲: 2 / 2 首');
    expect(generateCSV(previewPlaylist, { includeMetadata: true })).toContain('# 已解析歌曲: 2 / 2 首');
    expect(generateMarkdown(previewPlaylist)).toContain('**已解析歌曲**: 2 / 2 首');

    const wb = XLSX.read(await generateXLSX(previewPlaylist), { type: 'array' });
    const infoRows = XLSX.utils.sheet_to_json<any[]>(wb.Sheets['Playlist Info'], { header: 1 });
    expect(infoRows).toContainEqual(['isPartial', true]);
  });

  it('maps unknown, geo_blocked, and vip track statuses accurately without [正常] contradictions in TXT', () => {
    const statusPlaylist: Playlist = {
      platform: 'qqmusic',
      id: 'status_test',
      name: '状态测试歌单',
      trackCount: 4,
      tracks: [
        { index: 1, id: 's1', title: '未知歌', artist: 'A', status: 'unknown' },
        { index: 2, id: 's2', title: '海外歌', artist: 'B', status: 'geo_blocked', statusText: '仅海外受限' },
        { index: 3, id: 's3', title: 'VIP歌', artist: 'C', status: 'vip' },
        { index: 4, id: 's4', title: '正常歌', artist: 'D', status: 'playable' },
      ],
    };

    const txt = generateTXT(statusPlaylist);
    expect(txt).toContain('未知歌 - A [未知]');
    expect(txt).toContain('海外歌 - B [仅海外受限]');
    expect(txt).toContain('VIP歌 - C [VIP专享]');
    expect(txt).not.toContain('[正常]');

    const json = JSON.parse(generateJSON(statusPlaylist));
    expect(json.tracks[0].statusText).toBe('未知');
    expect(json.tracks[1].statusText).toBe('仅海外受限');
    expect(json.tracks[2].statusText).toBe('VIP专享');
    expect(json.tracks[3].statusText).toBe('正常');
  });
});

describe('XLSX Export', () => {
  it('generates an importer-friendly Tracks sheet plus separate playlist metadata', async () => {
    const bytes = await generateXLSX(samplePlaylist);
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(bytes.length).toBeGreaterThan(0);

    const wb = XLSX.read(bytes, { type: 'array' });
    expect(wb.SheetNames).toEqual(['Tracks', 'Playlist Info']);

    const tracksRows = XLSX.utils.sheet_to_json<any[]>(wb.Sheets['Tracks'], { header: 1 });
    expect(tracksRows[0]).toEqual([
      'title',
      'artist',
      'album',
      'isrc',
      'duration',
      'url',
      'index',
      'type',
      'vip',
      'status',
    ]);
    expect(tracksRows[1][0]).toBe('晴天');
    expect(tracksRows[1][1]).toBe('周杰伦');
    expect(tracksRows[1][2]).toBe('叶惠美');
    expect(tracksRows[1][3]).toBe('TWUM72300001');
    expect(tracksRows[1][4]).toBe('269');
    expect(tracksRows[1][6]).toBe(1);
    expect(tracksRows[1][7]).toBe('track');
    expect(tracksRows[1][8]).toBe(false);
    expect(tracksRows[1][9]).toBe('playable');

    const infoRows = XLSX.utils.sheet_to_json<any[]>(wb.Sheets['Playlist Info'], { header: 1 });
    expect(infoRows[0]).toEqual(['field', 'value']);
    expect(infoRows).toContainEqual(['name', '多语言/特殊字符/重复歌单 🎵 <Test>']);
    expect(infoRows).toContainEqual(['creator', 'MusicMaster / 音乐家']);
    expect(infoRows).toContainEqual(['platform', 'qqmusic']);
    expect(infoRows).toContainEqual(['generator', 'Playlist Out']);
  });
});

describe('JSON Export', () => {
  it('generates faithful normalized JSON aligned with Canonical Schema root order and metadata', () => {
    const jsonStr = generateJSON(samplePlaylist);
    const parsed = JSON.parse(jsonStr);

    expect(parsed.generator).toBe('PlaylistOut');
    expect(parsed.generatorUrl).toBe('https://playlistout.lengxiqwq.com');
    expect(parsed.exportedFrom).toBe('PlaylistOutWeb');
    expect(parsed.exportedAt).toBeTruthy();
    expect(parsed.createTime).toContain('2023-10-10');
    expect(parsed.name).toBe('多语言/特殊字符/重复歌单 🎵 <Test>');
    expect(parsed.creator).toBe('MusicMaster / 音乐家');
    expect(parsed.updateTime).toBeTruthy();
    expect(parsed.tags).toEqual(['民谣', '流行']);
    expect(parsed.playCount).toBe(10516);
    expect(parsed.platform).toBe('qqmusic');
    expect(parsed.id).toBe('9044196528');
    expect(parsed.trackCount).toBe(8);
    expect(parsed.retrieval).toBeUndefined();
    expect(parsed.tracks).toHaveLength(8);
    expect(parsed.tracks[0].artist).toBe('周杰伦');
    expect(parsed.tracks[0].isrc).toBe('TWUM72300001');
    expect(parsed.tracks[0].artists).toBeUndefined();
    expect(parsed.tracks[0].artistList).toBeUndefined();
    expect(parsed.tracks[0].albumObj).toBeUndefined();
    expect(parsed.tracks[0].rawIds).toBeUndefined();

    // Verify canonical root key order
    const rootKeys = Object.keys(parsed);
    const expectedRootOrder = [
      'generator', 'generatorUrl', 'exportedFrom', 'exportedAt', 'name',
      'creator', 'coverUrl', 'platform', 'id', 'sourceUrl', 'trackCount',
      'loadedTrackCount', 'isPartial', 'createTime', 'updateTime',
      'totalDuration', 'totalDurationMs', 'loadedDuration', 'loadedDurationMs',
      'playCount', 'tags', 'description', 'retrieval', 'youtube', 'tracks',
    ];
    let lastRootIdx = -1;
    for (const key of rootKeys) {
      const orderIdx = expectedRootOrder.indexOf(key);
      expect(orderIdx).toBeGreaterThan(lastRootIdx);
      lastRootIdx = orderIdx;
    }

    // Verify canonical track key order
    const keys = Object.keys(parsed.tracks[0]);
    const expectedOrder = [
      'index', 'title', 'artist', 'album', 'id', 'isrc', 'durationMs',
      'releaseDate', 'trackNumber', 'discNumber', 'sourceUrl', 'playbackUrl',
      'coverUrl', 'isOriginalSound', 'isVip', 'isAvailable', 'status',
      'statusText', 'maxQuality', 'mvId', 'mvUrl',
    ];
    let lastIndex = -1;
    for (const key of keys) {
      const orderIdx = expectedOrder.indexOf(key);
      expect(orderIdx).toBeGreaterThan(lastIndex);
      lastIndex = orderIdx;
    }

    // Raw source text preserved faithfully without formula quote prefix
    expect(parsed.tracks[5].title).toBe('=SUM(A1:B1)');
    expect(parsed.tracks[5].album).toBe('=1+1');

    expect(parsed.coverUrl).toBe('https://qpic.y.qq.com/music_cover/test/300?n=1');
    expect(parsed.tracks[0].coverUrl).toBe('https://y.gtimg.cn/music/photo_new/T002R300x300M000003ALB.jpg');

    // Both copies of duplicate track survive
    expect(parsed.tracks[0].title).toBe('晴天');
    expect(parsed.tracks[7].title).toBe('晴天');
    expect(parsed.tracks[7].index).toBe(8);
  });
});

describe('Original Sound Export Handling', () => {
  it('includes [视频原声] in TXT, 类型 in CSV and XLSX, and isOriginalSound in JSON', async () => {
    const ugcPlaylist: Playlist = {
      platform: 'qishui',
      id: 'ugc_123',
      name: '抖音收藏音乐',
      trackCount: 1,
      tracks: [
        {
          index: 1,
          id: 'sound_001',
          title: '@创作者创作的原声',
          artist: '创作者',
          isOriginalSound: true,
        },
      ],
    };

    const txt = generateTXT(ugcPlaylist);
    expect(txt).toContain('@创作者创作的原声 - 创作者 [视频原声]');

    const csv = generateCSV(ugcPlaylist);
    expect(csv).toContain("title,artist,album,isrc,duration,url,index,type,vip,status");
    expect(csv).toContain("'@创作者创作的原声,创作者,,,,,1,original_sound,false,playable");

    const bytes = await generateXLSX(ugcPlaylist);
    const wb = XLSX.read(bytes, { type: 'array' });
    const rows = XLSX.utils.sheet_to_json<any[]>(wb.Sheets['Tracks'], { header: 1 });
    expect(rows[0]).toContain('type');
    expect(rows[1]).toContain('original_sound');

    const json = JSON.parse(generateJSON(ugcPlaylist));
    expect(json.tracks[0].isOriginalSound).toBe(true);
  });
});

describe('M3U8 Generation', () => {
  it('generates standard Extended M3U8 with playlist tag and track metadata', () => {
    const m3u8 = generateM3U8(samplePlaylist);
    const lines = m3u8.trim().split('\n');

    expect(lines[0]).toBe('#EXTM3U');
    expect(lines[1]).toBe('#PLAYLIST:多语言/特殊字符/重复歌单 🎵 <Test>');

    // Track 1: 晴天 (269s)
    expect(m3u8).toContain('#EXTINF:269,周杰伦 - 晴天');
    expect(m3u8).toContain('周杰伦 - 晴天.mp3');

    // Track 2: Shape of You (233s)
    expect(m3u8).toContain('#EXTINF:233,Ed Sheeran - Shape of You');
    expect(m3u8).toContain('Ed Sheeran - Shape of You.mp3');

    // Track 7: No Album Song (missing durationMs -> -1)
    expect(m3u8).toContain('#EXTINF:-1,Solo Artist - No Album Song');
    expect(m3u8).toContain('Solo Artist - No Album Song.mp3');
  });

  it('triggers m3u8 download with platform-prefixed filename and correct mime type', async () => {
    const createObjectURLMock = vi.fn(() => 'blob:mock-url');
    const revokeObjectURLMock = vi.fn();
    window.URL.createObjectURL = createObjectURLMock;
    window.URL.revokeObjectURL = revokeObjectURLMock;

    const res = await exportPlaylist(samplePlaylist, 'm3u8');
    expect(res.filename).toBe('【QQ 音乐】多语言 特殊字符 重复歌单 🎵 Test - MusicMaster 音乐家.m3u8');
    expect(createObjectURLMock).toHaveBeenCalled();
  });
});

describe('Clipboard Copying Modes', () => {
  it('formats title only', () => {
    const text = formatTracksForClipboard(samplePlaylist, 'title');
    const lines = text.split('\n');
    expect(lines).toHaveLength(8);
    expect(lines[0]).toBe('晴天');
    expect(lines[1]).toBe('Shape of You');
    expect(lines[7]).toBe('晴天');
  });

  it('formats title - artist', () => {
    const text = formatTracksForClipboard(samplePlaylist, 'title-artist');
    const lines = text.split('\n');
    expect(lines).toHaveLength(8);
    expect(lines[0]).toBe('晴天 - 周杰伦');
    expect(lines[1]).toBe('Shape of You - Ed Sheeran');
    expect(lines[4]).toBe('Song with, "Comma" &  Newline - Artist A, Artist B');
  });


  it('formats title - artist - album', () => {
    const text = formatTracksForClipboard(samplePlaylist, 'title-artist-album');
    const lines = text.split('\n');
    expect(lines).toHaveLength(8);
    expect(lines[0]).toBe('晴天 - 周杰伦 - 叶惠美');
    expect(lines[6]).toBe('No Album Song - Solo Artist'); // Missing album handled cleanly
  });

  it('copies to clipboard via navigator.clipboard when available', async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, {
      clipboard: {
        writeText: writeTextMock,
      },
    });
    // Set isSecureContext
    (window as any).isSecureContext = true;

    const ok = await copyToClipboard('test copy content');
    expect(ok).toBe(true);
    expect(writeTextMock).toHaveBeenCalledWith('test copy content');
  });
});
