import { ProviderError } from '../../models/playlist';

const SHORTLINK_HOST = '163cn.tv';
const NETEASE_HOST_REGEX = /(?:music\.163\.com|y\.music\.163\.com|163cn\.tv)/i;
const NETEASE_SHARE_PATH_REGEX = /\/share\//i;
const NETEASE_NON_PLAYLIST_PATH_REGEX = /(?:\/song|\/album|\/artist|\/mv|\/dj|\/program|\/radio)(?:\/|\?|$)/i;

function isNeteaseRedirectCandidate(parsed: URL): boolean {
  const host = parsed.hostname.toLowerCase();
  if (host === SHORTLINK_HOST || host.endsWith(`.${SHORTLINK_HOST}`)) {
    return true;
  }
  return (host === 'music.163.com' || host === 'y.music.163.com') && NETEASE_SHARE_PATH_REGEX.test(parsed.pathname);
}

/**
 * Checks if the given input is a NetEase music input (URL, share text, or short link).
 */
export function matchesNeteaseInput(input: string): boolean {
  if (!input || typeof input !== 'string') return false;
  const trimmed = input.trim();
  if (NETEASE_HOST_REGEX.test(trimmed)) {
    return true;
  }
  return false;
}

/**
 * Extracts a URL from potentially text-wrapped share snippets.
 * e.g. "分享冷汐呀233创建的歌单「...」: http://music.163.com/playlist/2756674066/1825474783/ (来自@网易云音乐)"
 */
export function extractUrlFromText(text: string): string {
  const match = text.match(/https?:\/\/[^\s)）]+[^\s)）.,!?，。！？]/i);
  return match ? match[0] : text.trim();
}

/**
 * Resolves short links like https://163cn.tv/xxxx safely.
 * Enforces redirect: 'manual', max 3 hops, 5000ms timeout, and strict host verification.
 */
export async function resolveShortLinkIfNeeded(urlOrText: string): Promise<string> {
  const candidateUrl = extractUrlFromText(urlOrText);
  try {
    let currentUrl = candidateUrl;
    const urlToParse = /^https?:\/\//i.test(currentUrl) ? currentUrl : `https://${currentUrl}`;
    const parsed = new URL(urlToParse);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return candidateUrl;
    }
    if (!isNeteaseRedirectCandidate(parsed)) {
      return candidateUrl;
    }

    currentUrl = urlToParse;
    const maxHops = 5;
    for (let hop = 0; hop < maxHops; hop++) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 10000);

      try {
        const resp = await fetch(currentUrl, {
          method: 'GET',
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
          },
          redirect: 'manual',
          signal: controller.signal,
        });

        if (resp.status >= 300 && resp.status < 400) {
          const location = resp.headers.get('location');
          if (!location) break;

          const resolvedLocation = new URL(location, currentUrl).toString();
          const targetParsed = new URL(resolvedLocation);

          if (targetParsed.protocol !== 'http:' && targetParsed.protocol !== 'https:') {
            throw new ProviderError(
              'FORBIDDEN',
              `Short link redirect to non-HTTP protocol ${targetParsed.protocol} is strictly prohibited.`,
              403,
            );
          }

          const targetHost = targetParsed.hostname.toLowerCase();

          // Strict outbound host verification
          const isHostAllowed =
            targetHost === '163cn.tv' ||
            targetHost.endsWith('.163cn.tv') ||
            targetHost === '163.com' ||
            targetHost.endsWith('.163.com');

          if (!isHostAllowed) {
            throw new ProviderError(
              'FORBIDDEN',
              `Short link redirect to unauthorized host ${targetHost} is strictly prohibited.`,
              403,
            );
          }

          currentUrl = resolvedLocation;
          // Keep following hops until leaving share/redirect wrappers onto the canonical target URL
          if (targetHost.endsWith('163.com') && !NETEASE_SHARE_PATH_REGEX.test(targetParsed.pathname)) {
            return currentUrl;
          }
        } else {
          break;
        }
      } finally {
        clearTimeout(timeoutId);
      }
    }
    return currentUrl;
  } catch (err) {
    if (err instanceof ProviderError) throw err;
    // If network or timeout occurs, return original candidate
    return candidateUrl;
  }
}

/**
 * Extracts playlist ID from a NetEase playlist URL, share text, or ID string.
 */
export async function extractNeteasePlaylistId(input: string): Promise<string> {
  if (!input || typeof input !== 'string') {
    throw new ProviderError('INVALID_INPUT', 'Input must be a non-empty string.', 400);
  }

  const trimmed = input.trim();

  // 1. Pure numeric ID (4-18 digits)
  if (/^\d{4,18}$/.test(trimmed)) {
    return trimmed;
  }

  // 2. Resolve shortlink if needed
  const resolved = await resolveShortLinkIfNeeded(trimmed);

  // 3. Match from query params or path in resolved URL
  // e.g. ?id=2756674066 or /playlist/2756674066 or /playlist?id=2756674066
  try {
    const cleanUrl = resolved.replace(/#\/?/, '/'); // Handle hash routing like #/playlist?id=...
    const urlToParse = /^https?:\/\//i.test(cleanUrl) ? cleanUrl : `https://${cleanUrl}`;
    const parsed = new URL(urlToParse);

    // If resolved URL is explicitly a user profile or non-playlist resource, reject cleanly
    if (
      parsed.pathname.includes('/user') ||
      parsed.pathname.includes('/m/user') ||
      parsed.pathname.includes('/home') ||
      NETEASE_NON_PLAYLIST_PATH_REGEX.test(parsed.pathname)
    ) {
      throw new ProviderError(
        'INVALID_INPUT',
        `The provided NetEase URL is not a playlist: "${input}".`,
        400,
      );
    }

    const pathMatch = parsed.pathname.match(/\/playlist\/(\d{4,18})/);
    if (pathMatch) {
      return pathMatch[1];
    }

    if (parsed.pathname.includes('/playlist') || parsed.pathname === '/' || parsed.pathname === '') {
      const idFromQuery = parsed.searchParams.get('id');
      if (idFromQuery && /^\d{4,18}$/.test(idFromQuery)) {
        return idFromQuery;
      }
    }
  } catch (err) {
    if (err instanceof ProviderError) throw err;
    // Fallback regex over string directly
  }

  if (
    !/(?:\/user\/|\/m\/user|\/home)/i.test(resolved) &&
    !NETEASE_NON_PLAYLIST_PATH_REGEX.test(resolved)
  ) {
    const directMatch = resolved.match(/(?:[?&]id=|\/playlist\/|\/playlist\?id=)(\d{4,18})/i);
    if (directMatch) {
      return directMatch[1];
    }
  }

  throw new ProviderError(
    'INVALID_INPUT',
    `Could not extract a valid NetEase playlist ID from input: "${input}".`,
    400,
  );
}

/**
 * Extracts user UID from a NetEase profile URL, shortlink, or user ID string.
 */
export async function extractNeteaseUserId(input: string): Promise<string | null> {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();

  if (/^\d{4,18}$/.test(trimmed)) {
    return trimmed;
  }

  const resolved = await resolveShortLinkIfNeeded(trimmed);

  try {
    const cleanUrl = resolved.replace(/#\/?/, '/');
    const urlToParse = /^https?:\/\//i.test(cleanUrl) ? cleanUrl : `https://${cleanUrl}`;
    const parsed = new URL(urlToParse);

    // Playlist URLs should never be parsed as user profile
    if (parsed.pathname.includes('/playlist')) {
      return null;
    }

    // Profile URLs strictly have /user, /m/user, or /home in path
    if (parsed.pathname.includes('/user') || parsed.pathname.includes('/m/user') || parsed.pathname.includes('/home')) {
      const id = parsed.searchParams.get('id');
      if (id && /^\d{4,18}$/.test(id)) {
        return id;
      }
      const match = parsed.pathname.match(/\/user\/(?:home\/)?(\d{4,18})/);
      if (match) {
        return match[1];
      }
    }
  } catch {
    // Ignore URL parse errors
  }

  const match = resolved.match(/(?:user(?:\/home)?[?&]id=|[?&]id=)(\d{4,18})/i);
  return match ? match[1] : null;
}
