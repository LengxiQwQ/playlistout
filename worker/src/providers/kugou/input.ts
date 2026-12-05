/**
 * Kugou Input Recognition and Target Extraction
 */

import { ProviderError } from '../../models/playlist';
import { resolveShortLink } from '../shortlink';

export interface KugouTarget {
  type: 'songlist' | 'special' | 'cloudlist' | 'collection';
  id: string;
  originalUrl: string;
  specialid?: number;
}

/**
 * Checks if the given user input matches Kugou Music patterns.
 */
export function matchesKugouInput(input: string): boolean {
  if (!input) return false;
  const trimmed = input.trim();

  return (
    /kugou\.com/i.test(trimmed) ||
    /t\d?\.kugou\.com/i.test(trimmed) ||
    /gcid_[a-zA-Z0-9]+/i.test(trimmed) ||
    /src_cid=[a-zA-Z0-9]+/i.test(trimmed) ||
    /special\/single\/\d+/i.test(trimmed) ||
    /kugou_cloudlist_\d+/i.test(trimmed) ||
    /[?&]listid=\d+/i.test(trimmed) ||
    /collection_\d+_\d+_\d+_\d+/i.test(trimmed) ||
    /global_specialid=/i.test(trimmed)
  );
}

/**
 * Resolves short links (e.g. t1.kugou.com/...) safely with manual redirect loop, timeout, protocol, and host validation.
 */
async function resolveKugouShortLink(url: string): Promise<string> {
  return resolveShortLink(url, {
    providerName: 'Kugou',
    maxHops: 3,
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 16_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.5 Mobile/15E148 Safari/604.1',
    isAllowedHost: (nextHost) => nextHost === 'kugou.com' || nextHost.endsWith('.kugou.com'),
  });
}

/**
 * Extracts the target playlist type and ID from a Kugou link or raw ID.
 */
export async function extractKugouTarget(input: string): Promise<KugouTarget | null> {
  if (!input) return null;
  let text = input.trim();

  // If input contains a short link, resolve it first
  const shortMatch = text.match(/(?:https?:\/\/)?t\d?\.kugou\.com\/[a-zA-Z0-9_-]+/i);
  if (shortMatch) {
    text = await resolveKugouShortLink(shortMatch[0]);
  }

  // Reject explicit single-song share links with a clear message
  if (/\/share\/song\.html/i.test(text) || /[?&]action=single\b/i.test(text)) {
    throw new ProviderError(
      'INVALID_INPUT',
      '当前链接为酷狗单曲分享，暂不支持单曲解析，请粘贴歌单分享链接。',
      400,
    );
  }

  // 1. Official curated/special playlist (e.g. https://www.kugou.com/yy/special/single/546903.html)
  const specialMatch = text.match(/special\/single\/(\d+)/i);
  if (specialMatch) {
    return {
      type: 'special',
      id: specialMatch[1],
      originalUrl: text,
    };
  }

  // 1b. Collection playlist from Kugou AppLite / Concept Edition / new share page (e.g. global_specialid=collection_3_1504683618_2_0)
  const collectionMatch =
    text.match(/[?&]global_specialid=(collection_\d+_\d+_\d+_\d+)/i) ||
    text.match(/\b(collection_\d+_\d+_\d+_\d+)\b/i);
  if (collectionMatch) {
    const specialidMatch = text.match(/[?&]specialid=(-?\d+)/i);
    return {
      type: 'collection',
      id: collectionMatch[1],
      originalUrl: text,
      specialid: specialidMatch ? parseInt(specialidMatch[1], 10) : 0,
    };
  }

  // 2. User created/shared songlist (e.g. gcid_3zr52qfrzaz06a or src_cid=3zr52qfrzaz06a)
  const gcidMatch = text.match(/(?:songlist\/|src_cid=|gid=)?(gcid_[a-zA-Z0-9]+)/i);
  if (gcidMatch) {
    return {
      type: 'songlist',
      id: gcidMatch[1],
      originalUrl: text,
    };
  }

  // 3. Raw 14-character CID without gcid_ prefix (e.g. src_cid=3zr52qfrzaz06a)
  const rawCidMatch = text.match(/src_cid=([a-zA-Z0-9]{10,20})/i);
  if (rawCidMatch) {
    const cid = rawCidMatch[1];
    const id = cid.startsWith('gcid_') ? cid : `gcid_${cid}`;
    return {
      type: 'songlist',
      id,
      originalUrl: text,
    };
  }

  // 4. Fallback: raw ID matching gcid format
  if (/^gcid_[a-zA-Z0-9]+$/i.test(text)) {
    return {
      type: 'songlist',
      id: text,
      originalUrl: text,
    };
  }

  // 5. Cloudlist listid URL or format (e.g. https://m.kugou.com/songlist/?listid=4 or kugou_cloudlist_4)
  const cloudlistUrlMatch =
    text.match(/[?&]listid=(\d+)/i) ||
    text.match(/kugou_cloudlist_(\d+)/i) ||
    text.match(/songlist\/(\d+)\/?(?:[?#]|$)/i);
  if (cloudlistUrlMatch) {
    return {
      type: 'cloudlist',
      id: cloudlistUrlMatch[1],
      originalUrl: text,
    };
  }

  // 6. Direct numeric ID for cloudlist (when input is pure digits 1-12 chars, e.g. 2, 4, 10, 1425711902)
  if (/^\d{1,12}$/.test(text)) {
    return {
      type: 'cloudlist',
      id: text,
      originalUrl: `https://m.kugou.com/songlist/?listid=${text}`,
    };
  }

  return null;
}
