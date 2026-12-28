// Protocol reference: omkarcloud/apple-music-scraper, MIT, f7606f84e63b4d07249c8531eb2b68fe20ca23c3.
import { ProviderError, type Playlist, type Track } from '../../models/playlist';
import { RequestBudget, json, requireTotal, setRequestCost } from '../international/http';
import { resolvePartialRetrieval } from '../partial';
import type { ProviderParseOptions } from '../types';
import { enrichAppleNames, songInfo, type AppleSong } from './names';
import { appleInput } from './input';
import { formatAppleArtworkUrl, normalizeAppleTrack } from './normalize';
import { appleTokenPayload, createAppleTokenExtractor } from './token';

const HOSTS = new Set(['music.apple.com', 'amp-api.music.apple.com', 'geo.music.apple.com']);
let session: { token: string; expires: number } | undefined;
let inflightTokenPromise: Promise<{ token: string; expires: number }> | undefined;
let blockedUntil = 0;

export async function fetchApplePlaylist(input: string, options: ProviderParseOptions = {}): Promise<Playlist> {
  const budget = new RequestBudget(HOSTS);
  let host = '';
  try { host = new URL(input).hostname; } catch { /* rejected below */ }
  if (host === 'geo.music.apple.com') { await budget.get(input); input = budget.lastUrl; }
  const ref = appleInput(input);
  if (!ref) throw new ProviderError('INVALID_INPUT', '请提供包含地区代码的 Apple Music 公开歌单长链接。');
  if (Date.now() < blockedUntil) throw new ProviderError('RATE_LIMITED', 'Apple Music 暂时限制访问，请稍后再试。', 429, { retryAfterSeconds: Math.ceil((blockedUntil - Date.now()) / 1000) });
  try {
    const token = async (force = false): Promise<string> => {
      if (!force && session && session.expires >= Date.now() + 60_000) {
        return session.token;
      }
      if (force) {
        session = undefined;
      }
      if (!inflightTokenPromise) {
        inflightTokenPromise = (async () => {
          const html = await budget.get('https://music.apple.com/us/404', {}, true);
          const asset = html.match(/src="(\/assets\/index~[^\"]+\.js)"/)?.[1];
          if (!asset) throw new ProviderError('PARSE_ERROR', 'Apple Music 网页格式已变化。', 502, { tokenInvalid: true });
          const nextToken = await budget.get('https://music.apple.com' + asset, {}, false, createAppleTokenExtractor());
          if (!nextToken) throw new ProviderError('PARSE_ERROR', 'Apple Music 令牌格式已变化。', 502, { tokenInvalid: true });
          const nextSession = { token: nextToken, expires: appleTokenPayload(nextToken).exp! * 1000 };
          session = nextSession;
          return nextSession;
        })().finally(() => {
          inflightTokenPromise = undefined;
        });
      }
      const resolved = await inflightTokenPromise;
      return resolved.token;
    };
    const activeToken = await token();
    const headers = { authorization: `Bearer ${activeToken}`, origin: 'https://music.apple.com', referer: 'https://music.apple.com/' };
    const original = options.appleNames !== 'storefront';
    const artists = original ? '&include[songs]=artists&fields[artists]=name' : '';
    const songs = new Map<string, AppleSong>();
    const raw = json(await budget.authorized(`https://amp-api.music.apple.com/v1/catalog/${ref.country}/playlists/${ref.id}?include=tracks&extend=trackCount${artists}`, headers, () => token(true)));
    const p = raw?.data?.[0];
    if (!p?.attributes?.name) throw new ProviderError('PLAYLIST_NOT_FOUND', '歌单未公开或在此地区不可用。', 404);
    const total = requireTotal(p.attributes.trackCount);
    const tracks: Track[] = [];
    let skippedCount = 0;
    let paginationIncomplete = false;
    let block = p.relationships?.tracks;
    const seen = new Set<string>();
    for (;;) {
      if (!Array.isArray(block?.data)) {
        if (tracks.length > 0) {
          paginationIncomplete = true;
          break;
        }
        throw new ProviderError('INCOMPLETE_PLAYLIST', '缺少歌单歌曲数据。', 502);
      }
      for (const t of block.data) {
        const normalized = normalizeAppleTrack(t, tracks.length + 1);
        if (normalized) {
          tracks.push(normalized);
          if (original && t.type === 'songs' && t.attributes.audioLocale) {
            songs.set(t.id, songInfo(t));
          }
        } else skippedCount++;
      }
      if (!block.next) break;
      if (seen.has(block.next)) throw new ProviderError('INCOMPLETE_PLAYLIST', 'Apple Music 分页异常。', 502);
      if (!block.data.length) {
        if (tracks.length > 0) {
          paginationIncomplete = true;
          break;
        }
        throw new ProviderError('INCOMPLETE_PLAYLIST', 'Apple Music 分页异常。', 502);
      }
      seen.add(block.next);
      const next = new URL(block.next, 'https://amp-api.music.apple.com');
      if (next.origin !== 'https://amp-api.music.apple.com' || next.pathname !== `/v1/catalog/${ref.country}/playlists/${ref.id}/tracks`) {
        if (tracks.length > 0) {
          paginationIncomplete = true;
          break;
        }
        throw new ProviderError('PARSE_ERROR', 'Apple Music 分页地址异常。', 502);
      }
      next.searchParams.set('limit', '100');
      if (original) {
        next.searchParams.set('include[songs]', 'artists');
        next.searchParams.set('fields[artists]', 'name');
      }
      try {
        block = json(await budget.authorized(next.toString(), headers, () => token(true)));
      } catch (pageErr) {
        if (pageErr instanceof ProviderError && pageErr.code === 'RATE_LIMITED') {
          blockedUntil = Date.now() + ((pageErr.details as any)?.retryAfterSeconds || 60) * 1000;
        }
        if (tracks.length > 0) {
          paginationIncomplete = true;
          break;
        }
        throw pageErr;
      }
    }
    const { trackCount, retrieval } = resolvePartialRetrieval({
      tracks,
      expectedCount: total,
      skippedCount,
      paginationIncomplete,
      emptyPlaylistMessage: '未取得任何有效的 Apple Music 曲目，请稍后重试。',
    });
    if (songs.size && !paginationIncomplete) {
      await enrichAppleNames(ref.country, tracks, songs, async url => {
        if (budget.count >= 40 || Date.now() + 500 >= budget.deadline) return;
        return json(await budget.authorized(url, headers, () => token(true)));
      });
    }
    const result: Playlist = {
      platform: 'applemusic', id: ref.id, name: p.attributes.name, creator: p.attributes.curatorName,
      description: p.attributes.description?.standard ?? p.attributes.description?.short,
      sourceUrl: `https://music.apple.com/${ref.country}/playlist/${ref.id}`,
      updateTime: p.attributes.lastModifiedDate ? Date.parse(p.attributes.lastModifiedDate) : undefined,
      coverUrl: formatAppleArtworkUrl(p.attributes.artwork?.url, 600),
      trackCount, tracks, retrieval,
    };
    setRequestCost(result, budget.count);
    return result;
  } catch (error) {
    if (error instanceof ProviderError && error.code === 'RATE_LIMITED') {
      blockedUntil = Date.now() + ((error.details as any)?.retryAfterSeconds || 60) * 1000;
    }
    const details = error instanceof ProviderError && typeof error.details === 'object' && error.details !== null
      ? (error.details as Record<string, unknown>)
      : undefined;
    if (details?.upstreamStatus === 401 || details?.tokenInvalid === true) {
      session = undefined;
    }
    throw error;
  }
}
