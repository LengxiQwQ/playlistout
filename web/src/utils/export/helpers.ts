import { getPlatformName } from '../platform';

export const DOMESTIC_PLAYER_EXPORT_PLATFORMS = [
  'qqmusic',
  'qq',
  'netease',
  '163',
  'kugou',
  'kuwo',
  'migu',
] as const;

export function isDomesticPlayerExportPlatform(platform?: string): boolean {
  if (!platform) return false;
  return (DOMESTIC_PLAYER_EXPORT_PLATFORMS as readonly string[]).includes(platform.toLowerCase());
}

/**
 * Returns true when a playlist only contains a subset of its tracks
 * (explicit partial/preview retrieval mode or fewer loaded tracks than total).
 */
export function isPartialPlaylist(playlist: {
  tracks: { length: number };
  trackCount: number;
  retrieval?: { mode?: string };
}): boolean {
  return (
    playlist.tracks.length < playlist.trackCount ||
    playlist.retrieval?.mode === 'partial' ||
    playlist.retrieval?.mode === 'preview'
  );
}

/**
 * Windows / macOS / Linux filename sanitization.
 * Replaces invalid characters (< > : " / \ | ? *) with empty or space,
 * handles reserved Windows device names (including dotted forms like CON.txt),
 * trims whitespace and dots (including after length truncation),
 * and limits length safely.
 */
export function sanitizeFilename(name: string, fallback: string = 'playlist'): string {
  if (!name) return fallback;

  // Remove control characters (0-31)
  let clean = name.replace(/[\x00-\x1f\x7f]/g, '');

  // Replace forbidden filesystem characters with space
  clean = clean.replace(/[<>:"/\\|?*]/g, ' ');

  // Collapse multiple spaces
  clean = clean.replace(/\s+/g, ' ').trim();

  // Strip leading and trailing dots/whitespace
  clean = clean.replace(/^[\s.]+|[\s.]+$/g, '');

  // Cap length to 100 characters to prevent path length issues,
  // then strip trailing dots/whitespace introduced by truncation
  if (clean.length > 100) {
    clean = clean.substring(0, 100).replace(/[\s.]+$/g, '');
  }

  // Check Windows reserved device names (including dotted variants like CON.txt or nul.json)
  const reservedRegex = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i;
  if (reservedRegex.test(clean)) {
    clean = clean.replace(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?=\.|$)/i, '$1_file');
    if (clean.length > 100) {
      clean = clean.substring(0, 100).replace(/[\s.]+$/g, '');
    }
  }

  return clean || fallback;
}

/**
 * Builds the playlist identity stem without platform info: `歌单名 - 作者`.
 * Used for files that live inside an already platform-labeled archive.
 */
export function buildPlaylistStem(name?: string, creator?: string): string {
  const safeName = (name || '').trim() || 'playlist';
  const safeCreator = (creator || '').trim();
  return sanitizeFilename(safeCreator ? `${safeName} - ${safeCreator}` : safeName);
}

/**
 * Builds the unified export base name: `【平台】歌单名 - 作者`.
 * The platform prefix keeps files from different platforms distinguishable
 * and survives the length cap.
 */
export function buildExportBaseName(playlist: {
  name?: string;
  creator?: string;
  platform?: string;
}): string {
  const platformName = getPlatformName(playlist.platform);
  return sanitizeFilename(`【${platformName}】${buildPlaylistStem(playlist.name, playlist.creator)}`);
}

/**
 * Returns a filename that is unique within `used`.
 * Existing duplicates are suffixed Windows-style: `name (2).ext`, `name (3).ext`, ...
 * Used inside ZIP archives, where silent overwrites cannot be tolerated.
 */
export function makeUniqueFilename(filename: string, used: Set<string>): string {
  if (!used.has(filename)) {
    used.add(filename);
    return filename;
  }

  const dot = filename.lastIndexOf('.');
  const stem = dot > 0 ? filename.slice(0, dot) : filename;
  const ext = dot > 0 ? filename.slice(dot) : '';

  let counter = 2;
  let candidate = `${stem} (${counter})${ext}`;
  while (used.has(candidate)) {
    counter++;
    candidate = `${stem} (${counter})${ext}`;
  }
  used.add(candidate);
  return candidate;
}

/**
 * Mitigates spreadsheet formula injection (CSV Injection / Formula Injection).
 * If a cell string starts with =, +, -, @, \t, or \r, prepends a single quote (').
 */
export function sanitizeSpreadsheetCell(value: string): string {
  if (!value) return '';
  if (/^[\s]*[=+\-@\t\r]/.test(value)) {
    return `'${value}`;
  }
  return value;
}

/**
 * Formats artist into readable string.
 */
export function formatArtists(artists?: string[] | string): string {
  if (!artists) return '';
  if (Array.isArray(artists)) {
    return artists.join(', ');
  }
  return String(artists).trim();
}

export function getTrackIsrc(track: { isrc?: string }): string {
  if (track.isrc && typeof track.isrc === 'string' && track.isrc.trim()) {
    return track.isrc.trim().toUpperCase();
  }
  return '';
}

export function getTrackDurationSeconds(durationMs?: number): string {
  if (!durationMs || durationMs <= 0) return '';
  return String(Math.round(durationMs / 1000));
}

export function getTrackTypeCode(track: { isOriginalSound?: boolean; statusText?: string }): string {
  if (track.isOriginalSound) return 'original_sound';
  if (track.statusText === '视频') return 'video';
  return 'track';
}

export function getTrackStatusCode(track: {
  status?: string;
  isAvailable?: boolean;
  isVip?: boolean;
}): string {
  if (track.status) return track.status;
  if (track.isAvailable === false) return 'unplayable';
  if (track.isVip) return 'vip';
  return 'playable';
}

export function cleanSingleLine(str: string): string {
  return (str || '').replace(/[\r\n]+/g, ' ').trim();
}

/**
 * Formats a Unix timestamp (seconds) into standard YYYY-MM-DD HH:mm:ss.
 */
export function formatTimestamp(seconds?: number): string {
  if (!seconds || seconds <= 0) return '';
  const sec = seconds > 1e11 ? Math.floor(seconds / 1000) : seconds;
  const d = new Date(sec * 1000);
  if (isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const h = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  const s = String(d.getSeconds()).padStart(2, '0');
  return `${y}-${m}-${day} ${h}:${min}:${s}`;
}

/**
 * Formats a Date into standard YYYY-MM-DD HH:mm:ss.
 */
export function formatDateTime(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const h = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  const s = String(date.getSeconds()).padStart(2, '0');
  return `${y}-${m}-${day} ${h}:${min}:${s}`;
}

/**
 * Formats total playlist duration in readable Chinese/English.
 */
export function formatTotalDuration(tracks: { durationMs?: number }[]): string {
  const totalMs = tracks.reduce((acc, t) => acc + (t.durationMs || 0), 0);
  if (totalMs <= 0) return '';
  const totalMinutes = Math.floor(totalMs / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) {
    return `${hours} 小时 ${minutes} 分钟`;
  }
  return `${minutes} 分钟`;
}

/**
 * Returns user-friendly status text for a track.
 */
export function getTrackStatusText(track: { statusText?: string; isAvailable?: boolean; status?: string }): string {
  if (track.status === 'geo_blocked') return '仅海外受限';
  if (track.isAvailable === false || track.status === 'unplayable') return '下架/无版权';
  if (track.status === 'paid') return '付费专辑';
  if (track.status === 'vip') return 'VIP专享';
  if (track.status === 'unknown') return '未知';
  if (track.statusText) return track.statusText;
  return '正常';
}

export function getTrackIsVip(track: { isVip?: boolean; status?: string }): boolean | undefined {
  if (track.status === 'unknown' && track.isVip === undefined) return undefined;
  return Boolean(track.isVip || track.status === 'vip');
}

/**
 * Returns user-friendly track type text (e.g. 视频原声, 视频片段, 歌曲).
 */
export function getTrackTypeText(track: { isOriginalSound?: boolean; statusText?: string }): string {
  if (track.isOriginalSound) return '视频原声';
  if (track.statusText === '视频') return '视频片段';
  return '歌曲';
}

/**
 * Triggers a browser file download without sending anything to a server.
 */
export function triggerDownload(content: BlobPart, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.style.display = 'none';
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);

  // Delay revoking the object URL so the browser download manager
  // has ample time to resolve the blob stream before it is freed.
  setTimeout(() => {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // Best-effort cleanup
    }
  }, 5000);
}
