import { ProviderError } from '../../models/playlist';
import { resolveShortLink } from '../shortlink';

const KUWO_SHORTLINK_HOST = 't.kuwo.cn';

/**
 * Checks if the input is a Kuwo short link (e.g. https://t.kuwo.cn/xxxxx).
 */
export function isKuwoShortLink(input: string): boolean {
  if (!input || typeof input !== 'string') return false;
  return /(?:https?:\/\/)?t\.kuwo\.cn\/[a-zA-Z0-9_-]+/i.test(input.trim());
}

/**
 * Resolves Kuwo short links (t.kuwo.cn/...) safely via manual redirect loop.
 */
export async function resolveKuwoShortLinkIfNeeded(urlOrText: string): Promise<string> {
  const match = urlOrText.trim().match(/https?:\/\/t\.kuwo\.cn\/[^\s\u4e00-\u9fa5\u3000-\u303f\uff00-\uffef"'<>`()\[\]{}]+/i)
    || urlOrText.trim().match(/\bt\.kuwo\.cn\/[^\s\u4e00-\u9fa5\u3000-\u303f\uff00-\uffef"'<>`()\[\]{}]+/i);
  if (!match) {
    return urlOrText;
  }

  return resolveShortLink(match[0], {
    providerName: 'Kuwo Music',
    maxHops: 3,
    isAllowedHost: (host) => host === KUWO_SHORTLINK_HOST || host === 'kuwo.cn' || host.endsWith('.kuwo.cn'),
    shouldStopAtTarget: (targetParsed) =>
      /(?:playlist_detail\/|\d{4,20})/i.test(targetParsed.pathname) ||
      targetParsed.searchParams.has('pid') ||
      targetParsed.searchParams.has('playlistId') ||
      targetParsed.searchParams.has('id'),
  });
}

/**
 * Checks if the input matches any known Kuwo Music playlist URL pattern or domain.
 */
export function matchesKuwoInput(input: string): boolean {
  if (!input) return false;
  const trimmed = input.trim();

  // 1. Matches Kuwo Web / H5 playlist URL
  if (/(?:(?:[a-zA-Z0-9-]+\.)*kuwo\.cn)\/(?:newh5app\/)?(?:playlist_detail\/|playlist\/|playListInfo\?)/i.test(trimmed)) {
    return true;
  }

  // 2. Matches general Kuwo domain
  if (/(?:[a-zA-Z0-9-]+\.)*kuwo\.cn/i.test(trimmed)) {
    return true;
  }

  return false;
}

const KUWO_NON_PLAYLIST_PATH_REGEX =
  /\/(?:yinyue|play_detail|album_detail|singer_detail|song|album|artist|singer|mv)(?:\/|\?|$)/i;

/**
 * Extracts Kuwo Playlist ID (pid) from URLs, share text, or raw IDs.
 */
export function extractKuwoPlaylistId(input: string): string {
  if (!input) {
    throw new ProviderError('INVALID_INPUT', 'Playlist input cannot be empty.', 400);
  }

  const trimmed = input.trim();

  if (/(?:^|\/\/)doubanfm\.kuwo\.cn/i.test(trimmed)) {
    throw new ProviderError(
      'INVALID_INPUT',
      '当前链接为豆瓣 FM 页面，暂不支持解析，请粘贴酷我音乐歌单链接。',
      400,
      { reason: 'non_playlist_resource' },
    );
  }

  if (/kuwo\.cn\/m\/bodian\b/i.test(trimmed)) {
    throw new ProviderError(
      'INVALID_INPUT',
      '当前链接为波点音乐歌单链接，暂不支持波点音乐，请粘贴酷我音乐歌单链接。',
      400,
      { reason: 'non_playlist_resource' },
    );
  }

  if (/(?:[a-zA-Z0-9-]+\.)*kuwo\.cn/i.test(trimmed) && KUWO_NON_PLAYLIST_PATH_REGEX.test(trimmed)) {
    throw new ProviderError(
      'INVALID_INPUT',
      '当前链接为酷我音乐单曲、专辑或歌手页面，暂不支持解析，请粘贴歌单分享链接。',
      400,
      { reason: 'non_playlist_resource' },
    );
  }

  // 1. Direct path / query match: playlist_detail/12345 or pid=12345
  const directMatch = trimmed.match(/(?:playlist_detail\/|[?&](?:pid|playlistId|id)=)(\d{4,20})/i);
  if (directMatch) {
    return directMatch[1];
  }

  // 2. Pure numeric ID (4-20 digits)
  if (/^\d{4,20}$/.test(trimmed)) {
    return trimmed;
  }

  // 3. Fallback any number sequence in Kuwo URLs
  if (/(?:[a-zA-Z0-9-]+\.)*kuwo\.cn/i.test(trimmed)) {
    const fallbackMatch = trimmed.match(/\b\d{5,20}\b/);
    if (fallbackMatch) {
      return fallbackMatch[0];
    }
  }

  throw new ProviderError(
    'INVALID_INPUT',
    'Could not extract a valid Kuwo playlist ID from the provided input.',
    400,
  );
}

/**
 * Asynchronously extracts Kuwo Playlist ID, resolving t.kuwo.cn short links if present.
 */
export async function extractKuwoPlaylistIdAsync(input: string): Promise<string> {
  if (!input) {
    throw new ProviderError('INVALID_INPUT', 'Playlist input cannot be empty.', 400);
  }
  const resolved = await resolveKuwoShortLinkIfNeeded(input);
  return extractKuwoPlaylistId(resolved);
}
