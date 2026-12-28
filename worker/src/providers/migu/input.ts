import { ProviderError } from '../../models/playlist';
import { resolveShortLink } from '../shortlink';

const MIGU_BARE_HOST_REGEX = /(?:^|[^\w.-])(?:[a-zA-Z0-9-]+\.)*migu\.cn(?:[/:?#]|$)/i;
const ALLOWED_REDIRECT_HOSTS = new Set([
  'c.migu.cn',
  'h5.nf.migu.cn',
  'music.migu.cn',
  'm.music.migu.cn',
  'migu.cn',
]);

function isMiguHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 'migu.cn' || host.endsWith('.migu.cn');
}

function isMiguShortlinkHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 'c.migu.cn' || host.endsWith('.migu.cn');
}

/**
 * Checks if the given input is a Migu Music input (explicit migu.cn domain or valid 咪咕音乐 share link/ID).
 */
export function matchesMiguInput(input: string): boolean {
  if (!input || typeof input !== 'string') return false;
  const trimmed = input.trim();
  if (!trimmed) return false;

  // If input contains an explicit http(s) URL, validate its hostname strictly so other platforms are never hijacked
  const urlMatch = trimmed.match(/https?:\/\/[^\s\u4e00-\u9fa5\u3000-\u303f\uff00-\uffef"'<>`()（）\[\]{}]+/i);
  if (urlMatch) {
    try {
      const parsed = new URL(urlMatch[0].replace(/[.,;:!?，。！？@]+$/, ''));
      return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && isMiguHost(parsed.hostname);
    } catch {
      return false;
    }
  }

  // Protocol-less migu.cn domain
  if (MIGU_BARE_HOST_REGEX.test(trimmed)) {
    return true;
  }

  // Share text labeled with 咪咕音乐 must also carry a numeric playlist ID
  if (trimmed.includes('咪咕音乐') && /\b\d{4,20}\b/.test(trimmed)) {
    return true;
  }

  return false;
}

/**
 * Extracts a URL from potentially text-wrapped share snippets.
 * e.g. "分享歌单 | 歌单1 https://c.migu.cn/0mp9YM?ifrom=... （@咪咕音乐）"
 */
export function extractUrlFromText(text: string): string {
  const match = text.match(/https?:\/\/[^\s\u4e00-\u9fa5\u3000-\u303f\uff00-\uffef"'<>`()（）\[\]{}]+/i);
  if (match) {
    return match[0].replace(/[.,;:!?，。！？@]+$/, '');
  }
  return text.trim();
}

/**
 * Resolves short links like https://c.migu.cn/0mp9YM safely.
 * Enforces redirect: 'manual', max 3 hops, 10000ms timeout, and strict host verification.
 */
export async function resolveShortLinkIfNeeded(urlOrText: string): Promise<string> {
  const candidateUrl = extractUrlFromText(urlOrText);
  let parsed: URL;
  try {
    const urlToParse = /^https?:\/\//i.test(candidateUrl) ? candidateUrl : `https://${candidateUrl}`;
    parsed = new URL(urlToParse);
  } catch {
    return candidateUrl;
  }

  if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !isMiguShortlinkHost(parsed.hostname)) {
    return candidateUrl;
  }

  return resolveShortLink(candidateUrl, {
    providerName: 'Migu Music',
    maxHops: 3,
    isAllowedHost: (targetHost) =>
      ALLOWED_REDIRECT_HOSTS.has(targetHost) ||
      Array.from(ALLOWED_REDIRECT_HOSTS).some((h) => targetHost.endsWith(`.${h}`)),
    shouldStopAtTarget: (targetParsed) =>
      targetParsed.searchParams.has('id') ||
      targetParsed.searchParams.has('playlistId') ||
      targetParsed.searchParams.has('playlist_id') ||
      targetParsed.searchParams.has('musicListId'),
  });
}

/**
 * Extracts Migu Playlist ID from URLs, share text, or raw numeric IDs.
 */
export async function extractMiguPlaylistId(input: string): Promise<string> {
  if (!input || typeof input !== 'string') {
    throw new ProviderError('INVALID_INPUT', 'Playlist input cannot be empty.', 400);
  }

  const trimmed = input.trim();

  // 1. Pure numeric ID (4-20 digits)
  if (/^\d{4,20}$/.test(trimmed)) {
    return trimmed;
  }

  // 2. Direct query / path match on URL string before network if already present
  // e.g. ?id=236858196, playlist/236858196, playlistId=236858196
  const directMatch = trimmed.match(/(?:[?&](?:id|playlistId|playlist_id|musicListId)=|\/playlist\/)(\d{4,20})/i);
  if (directMatch) {
    return directMatch[1];
  }

  // 3. Resolve short link (e.g. c.migu.cn/0mp9YM)
  const resolvedUrl = await resolveShortLinkIfNeeded(trimmed);
  const resolvedMatch = resolvedUrl.match(/(?:[?&](?:id|playlistId|playlist_id|musicListId)=|\/playlist\/)(\d{4,20})/i);
  if (resolvedMatch) {
    return resolvedMatch[1];
  }

  // Fallback regex match for any 5-20 digit sequence in a migu.cn URL
  if (MIGU_BARE_HOST_REGEX.test(resolvedUrl)) {
    const fallbackMatch = resolvedUrl.match(/\b\d{5,20}\b/);
    if (fallbackMatch) {
      return fallbackMatch[0];
    }
  }

  throw new ProviderError(
    'INVALID_INPUT',
    'Could not extract a valid Migu Music playlist ID from the provided input.',
    400,
  );
}
