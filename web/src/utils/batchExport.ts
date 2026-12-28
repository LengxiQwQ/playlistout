import type { Playlist, UserPlaylistSummary } from '../api/types';
import { parsePlaylist } from '../api/playlist';
import {
  buildPlaylistStem,
  generateCSV,
  generateJSON,
  generateM3U8,
  generateTXT,
  generateXLSX,
  makeUniqueFilename,
  sanitizeFilename,
  sanitizeSpreadsheetCell,
  formatArtists,
  formatTotalDuration,
  cleanSingleLine,
  triggerDownload,
} from './export';
import { formatDuration } from './format';
import { getPlatformName, getPlatformPlaylistUrl } from './platform';

export type BatchExportFormat = 'multi_sheet_xlsx' | 'json' | 'xlsx' | 'txt' | 'csv' | 'm3u8';

export interface BatchFetchProgress {
  current: number;
  total: number;
  currentPlaylistName: string;
  status: 'fetching' | 'packaging' | 'done' | 'aborted' | 'error';
  failedCount: number;
}

export interface BatchPlaylistFailure {
  id: string;
  name: string;
  code?: string;
  message?: string;
}

export interface BatchFetchResult {
  successfulPlaylists: Playlist[];
  failedCount: number;
  failures: BatchPlaylistFailure[];
}

/**
 * Resolves after `ms` milliseconds, or immediately if `signal` aborts.
 */
export function abortableDelay(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted || ms <= 0) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    const onAbort = () => {
      clearTimeout(timerId);
      resolve();
    };
    const timerId = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Sanitizes and trims an Excel sheet name (max 31 chars, no forbidden chars: \ / ? * [ ] :,
 * and no leading or trailing single quotes).
 */
export function sanitizeSheetName(name: string, fallback: string = '歌单'): string {
  let clean = (name || fallback)
    .replace(/[\\/?*[\]:]/g, '_')
    .replace(/[\x00-\x1f]/g, '')
    .trim()
    .replace(/^'+|'+$/g, '')
    .trim();

  if (clean.length > 28) {
    clean = clean.substring(0, 28).trim().replace(/^'+|'+$/g, '').trim();
  }

  return clean || fallback;
}

/**
 * Safely fetches multiple playlists sequentially/in small batches to respect rate limits.
 */
export async function fetchMultiplePlaylists(
  playlists: UserPlaylistSummary[],
  onProgress?: (progress: BatchFetchProgress) => void,
  signal?: AbortSignal,
  platform?: 'qqmusic' | 'netease' | 'kugou',
  batchTicket?: string,
): Promise<BatchFetchResult> {
  const successfulPlaylists: Playlist[] = [];
  const failures: BatchPlaylistFailure[] = [];
  let failedCount = 0;
  const total = playlists.length;

  for (let i = 0; i < total; i++) {
    if (signal?.aborted) {
      onProgress?.({
        current: i,
        total,
        currentPlaylistName: '',
        status: 'aborted',
        failedCount,
      });
      break;
    }

    const summary = playlists[i];
    onProgress?.({
      current: i + 1,
      total,
      currentPlaylistName: summary.name,
      status: 'fetching',
      failedCount,
    });

    try {
      const isBareSonglistUrl =
        summary.sourceUrl &&
        (summary.sourceUrl.endsWith('/songlist/') || summary.sourceUrl.endsWith('/songlist'));
      const targetUrl =
        summary.sourceUrl && !isBareSonglistUrl
          ? summary.sourceUrl
          : summary.id
          ? (platform === 'kugou' ? `https://m.kugou.com/songlist/?listid=${summary.id}` : summary.id)
          : summary.sourceUrl || summary.id;
      let res = await parsePlaylist(targetUrl, signal, platform, undefined, false, undefined, batchTicket);

      // Self-healing retry if rate-limited
      if (!res.success && res.error?.code === 'RATE_LIMITED' && !signal?.aborted) {
        const retryAfterSec = Math.min(10, Math.max(1, res.error.retryAfter || 5));
        await abortableDelay(retryAfterSec * 1000, signal);
        if (!signal?.aborted) {
          res = await parsePlaylist(targetUrl, signal, platform, undefined, false, undefined, batchTicket);
        }
      }

      if (!res.success) {
        failedCount++;
        failures.push({
          id: summary.id,
          name: summary.name,
          code: res.error.code,
          message: res.error.message,
        });
      } else if (!res.data.tracks || res.data.tracks.length === 0) {
        failedCount++;
        failures.push({
          id: summary.id,
          name: summary.name,
          code: 'EMPTY_PLAYLIST',
          message: '无法读取歌单或歌单歌曲为空',
        });
      } else {
        successfulPlaylists.push(res.data);
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') {
        break;
      }
      failedCount++;
      failures.push({
        id: summary.id,
        name: summary.name,
        code: 'NETWORK_ERROR',
        message: err instanceof Error ? err.message : '网络请求异常',
      });
    }

    // Courteous smooth pause between items to prevent upstream congestion (450ms + 0~50ms jitter)
    if (i < total - 1 && !signal?.aborted) {
      const jitter = Math.floor(Math.random() * 50);
      await abortableDelay(450 + jitter, signal);
    }
  }

  return { successfulPlaylists, failedCount, failures };
}

/**
 * Builds and downloads a multi-sheet Excel (.xlsx) file containing all playlists.
 */
export async function exportToMultiSheetExcel(
  playlists: Playlist[],
  nickname: string,
  platform?: string,
): Promise<{ filename: string }> {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  const dateStr = new Date().toISOString().split('T')[0];

  // 1. Index Sheet (Catalog)
  const safeOrDash = (val: string): string => (val ? sanitizeSpreadsheetCell(val) : '-');
  const catalogHeader = ['序号', '歌单名称', '曲目总数', '歌单作者', '风格标签', '总播放量', '歌单链接'];
  const catalogRows = playlists.map((pl, idx) => [
    idx + 1,
    sanitizeSpreadsheetCell(pl.name || ''),
    pl.trackCount,
    safeOrDash(pl.creator || nickname || ''),
    safeOrDash((pl.tags || []).join(', ')),
    pl.playCount ? pl.playCount.toLocaleString() : '-',
    sanitizeSpreadsheetCell(getPlatformPlaylistUrl(pl.platform || platform, pl.id, pl.sourceUrl)),
  ]);

  const indexWs = XLSX.utils.aoa_to_sheet([
    ['【歌单手账目录】', sanitizeSpreadsheetCell(`${nickname} 的公开歌单合集`), '', ''],
    ['整理时间', sanitizeSpreadsheetCell(new Date().toLocaleString()), '歌单总数', `${playlists.length} 个`],
    [],
    catalogHeader,
    ...catalogRows,
  ]);

  indexWs['!cols'] = [
    { wch: 8 },
    { wch: 32 },
    { wch: 12 },
    { wch: 18 },
    { wch: 22 },
    { wch: 15 },
    { wch: 45 },
  ];

  XLSX.utils.book_append_sheet(wb, indexWs, '【目录】歌单索引');

  // 2. Individual Playlist Sheets (Excel sheet names are case-insensitive)
  const usedSheetNames = new Set<string>(['【目录】歌单索引'.toLowerCase()]);

  playlists.forEach((pl, pIdx) => {
    const baseSheet = sanitizeSheetName(pl.name, `歌单_${pIdx + 1}`);
    let finalSheet = baseSheet;
    let counter = 2;
    while (usedSheetNames.has(finalSheet.toLowerCase())) {
      const suffix = `_${counter}`;
      const maxBaseLen = Math.max(1, 31 - suffix.length);
      const trimmedBase =
        baseSheet
          .substring(0, maxBaseLen)
          .trim()
          .replace(/^'+|'+$/g, '')
          .trim() || `歌单_${pIdx + 1}`;
      finalSheet = `${trimmedBase}${suffix}`;
      counter++;
    }
    usedSheetNames.add(finalSheet.toLowerCase());

    const durationStr = formatTotalDuration(pl.tracks);
    const metaRows: (string | number)[][] = [
      ['歌单名称', sanitizeSpreadsheetCell(pl.name || ''), '', ''],
      ['歌单作者', sanitizeSpreadsheetCell(pl.creator || nickname || '未知'), '歌曲总数', `${pl.trackCount} 首${durationStr ? ` (${durationStr})` : ''}`],
      ['风格标签', safeOrDash((pl.tags || []).join(', ')), '总播放量', pl.playCount ? `${pl.playCount.toLocaleString()} 次` : '-'],
      ['歌单链接', sanitizeSpreadsheetCell(getPlatformPlaylistUrl(pl.platform || platform, pl.id, pl.sourceUrl)), '', ''],
    ];

    if (pl.description) {
      metaRows.push(['歌单简介', sanitizeSpreadsheetCell(cleanSingleLine(pl.description)), '', '']);
    }

    metaRows.push([]); // blank line

    const tableHeader = ['序号', '歌曲标题', '歌手', '专辑', '时长'];
    const songRows = pl.tracks.map((t) => [
      t.index,
      sanitizeSpreadsheetCell(t.title || ''),
      sanitizeSpreadsheetCell(formatArtists(t.artist || (t as { artists?: string[] | string }).artists)),
      sanitizeSpreadsheetCell(t.album || ''),
      formatDuration(t.durationMs),
    ]);

    const ws = XLSX.utils.aoa_to_sheet([...metaRows, tableHeader, ...songRows]);
    ws['!cols'] = [
      { wch: 8 },
      { wch: 32 },
      { wch: 24 },
      { wch: 24 },
      { wch: 12 },
    ];

    XLSX.utils.book_append_sheet(wb, ws, finalSheet);
  });

  const rawBytes = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const targetPlatform = platform || playlists[0]?.platform;
  const platformName = getPlatformName(targetPlatform);
  const baseFilename = sanitizeFilename(`【${platformName}歌单合集】${nickname} - 共${playlists.length}个歌单_${dateStr}`);
  const filename = `${baseFilename}.xlsx`;
  triggerDownload(rawBytes, filename, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');

  return { filename };
}

/**
 * Packages all playlists into a single .zip file.
 *
 * When `signal` is aborted while the archive is being generated, the download
 * is skipped and `{ filename, aborted: true }` is returned.
 */
export async function exportToZip(
  playlists: Playlist[],
  nickname: string,
  format: 'xlsx' | 'csv' | 'txt' | 'json' | 'm3u8',
  platform?: string,
  signal?: AbortSignal,
): Promise<{ filename: string; aborted?: boolean }> {
  const dateStr = new Date().toISOString().split('T')[0];
  const targetPlatform = platform || playlists[0]?.platform;
  const platformName = getPlatformName(targetPlatform);
  const zipBaseName = sanitizeFilename(
    `【${platformName}歌单合集】${nickname} - 共${playlists.length}个歌单 (${format.toUpperCase()})_${dateStr}`,
  );
  const zipFilename = `${zipBaseName}.zip`;

  if (signal?.aborted) {
    return { filename: zipFilename, aborted: true };
  }

  const JSZip = (await import('jszip')).default;
  if (signal?.aborted) {
    return { filename: zipFilename, aborted: true };
  }

  const zip = new JSZip();
  const usedEntryNames = new Set<string>();

  for (const pl of playlists) {
    if (signal?.aborted) {
      return { filename: zipFilename, aborted: true };
    }

    // Inside the archive every playlist is an equal peer: `歌单名 - 作者.ext`,
    // no index prefix and no platform prefix (the archive name already carries it).
    const baseName = buildPlaylistStem(pl.name, pl.creator);
    const entryName = (ext: string): string =>
      makeUniqueFilename(`${baseName}.${ext}`, usedEntryNames);

    switch (format) {
      case 'xlsx': {
        const xlsxBytes = await generateXLSX(pl);
        if (signal?.aborted) {
          return { filename: zipFilename, aborted: true };
        }
        zip.file(entryName('xlsx'), xlsxBytes);
        break;
      }
      case 'csv': {
        const csvContent = generateCSV(pl);
        zip.file(entryName('csv'), csvContent);
        break;
      }
      case 'txt': {
        const txtContent = generateTXT(pl);
        zip.file(entryName('txt'), txtContent);
        break;
      }
      case 'json': {
        const jsonContent = generateJSON(pl);
        zip.file(entryName('json'), jsonContent);
        break;
      }
      case 'm3u8': {
        const m3u8Content = generateM3U8(pl);
        zip.file(entryName('m3u8'), m3u8Content);
        break;
      }
    }
  }

  if (signal?.aborted) {
    return { filename: zipFilename, aborted: true };
  }

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  // The user may cancel while the archive is being compressed: never download after abort.
  if (signal?.aborted) {
    return { filename: zipFilename, aborted: true };
  }
  triggerDownload(blob, zipFilename, 'application/zip');

  return { filename: zipFilename };
}
