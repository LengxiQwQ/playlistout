// Protocol reference: AliAkhtari78/SpotifyScraper, MIT, 9cbf05aa4963bac3684bb941270dcb62fc851ab7.
import { ProviderError, type Playlist, type Track } from '../../models/playlist';
import { RequestBudget, json, requireTotal, setRequestCost } from '../international/http';
import { resolvePartialRetrieval } from '../partial';
import { spotifyId } from './input';
import { normalizeSpotifyTrack } from './normalize';

export const SPOTIFY_HOSTS = new Set(['open.spotify.com', 'api-partner.spotify.com', 'spotify.link', 'spoti.fi']);
let session: { token: string; expires: number } | undefined;
let inflightTokenPromise: Promise<{ token: string; expires: number }> | undefined;
let blockedUntil = 0;
const HASH = 'a65e12194ed5fc443a1cdebed5fabe33ca5b07b987185d63c72483867ad13cb4';
let hashOverride: string | undefined;

export function setSpotifyPlaylistHashOverride(hash?: string): void {
  hashOverride = hash && /^[a-f0-9]{64}$/i.test(hash) ? hash : undefined;
}

function buildSpotifyPageFingerprint(items: readonly any[]): string {
  return items
    .map((item) => {
      const data = item?.itemV2?.data;
      return `${data?.uri || ''}:${data?.name || ''}`;
    })
    .join(';');
}

function isSpotifyNotFoundError(raw: any): boolean {
  const p = raw?.data?.playlistV2;
  if (p?.__typename === 'NotFound' || p?.__typename === 'RestrictedContent') {
    return true;
  }
  if (Array.isArray(raw?.errors)) {
    return raw.errors.some((e: any) => {
      const code = String(e?.extensions?.code || '').toUpperCase();
      const msg = String(e?.message || '');
      return code === 'NOT_FOUND' || /not\s*found|restricted/i.test(msg);
    });
  }
  return false;
}

export async function fetchSpotifyPlaylist(input: string): Promise<Playlist> {
  const queryHash = hashOverride ?? HASH;
  const budget = new RequestBudget(SPOTIFY_HOSTS);
  let host = '';
  try { host = new URL(input).hostname; } catch { /* rejected by ID validator */ }
  if (host === 'spotify.link' || host === 'spoti.fi') { await budget.get(input); input = budget.lastUrl; }
  const id = spotifyId(input);
  if (!id) throw new ProviderError('INVALID_INPUT', '请提供 Spotify 公开歌单长链接。');
  if (Date.now() < blockedUntil) throw new ProviderError('RATE_LIMITED', 'Spotify 暂时限制访问，请稍后再试。', 429, { retryAfterSeconds: Math.ceil((blockedUntil - Date.now()) / 1000) });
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
          const html = await budget.get('https://open.spotify.com/embed/track/4uLU6hMCjMI75M1A2tKUQC');
          const data = html.match(/<script id="__NEXT_DATA__" type="application\/json">(.*?)<\/script>/s)?.[1];
          const s = data ? json(data)?.props?.pageProps?.state?.settings?.session : null;
          if (typeof s?.accessToken !== 'string' || !s.accessToken || !s.isAnonymous ||
              !Number.isFinite(s.accessTokenExpirationTimestampMs) || s.accessTokenExpirationTimestampMs <= Date.now()) {
            throw new ProviderError('PARSE_ERROR', 'Spotify 匿名令牌格式已变化。', 502, { tokenInvalid: true });
          }
          const nextSession = { token: s.accessToken, expires: s.accessTokenExpirationTimestampMs };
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
    let result: Playlist | undefined;
    const tracks: Track[] = [];
    const seenPageFingerprints = new Set<string>();
    let offset = 0;
    let total = 0;
    let expectedTotal = 0;
    let skippedCount = 0;
    let paginationIncomplete = false;
    const authHeaders = { authorization: `Bearer ${activeToken}` };
    for (;;) {
      const url = new URL('https://api-partner.spotify.com/pathfinder/v1/query');
      url.searchParams.set('operationName', 'fetchPlaylist');
      url.searchParams.set('variables', JSON.stringify({ uri: `spotify:playlist:${id}`, offset, limit: 100, enableWatchFeedEntrypoint: false }));
      url.searchParams.set('extensions', JSON.stringify({ persistedQuery: { version: 1, sha256Hash: queryHash } }));
      let raw: any;
      try {
        raw = json(await budget.authorized(url.toString(), authHeaders, () => token(true)));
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
      const p = raw?.data?.playlistV2;
      if (isSpotifyNotFoundError(raw)) {
        if (tracks.length > 0) {
          paginationIncomplete = true;
          break;
        }
        throw new ProviderError('PLAYLIST_NOT_FOUND', 'Spotify 歌单不存在或未公开。', 404);
      }
      if (raw.errors?.length || !p?.content || !p.name) {
        if (tracks.length > 0) {
          paginationIncomplete = true;
          break;
        }
        throw new ProviderError('UPSTREAM_ERROR', 'Spotify 无法返回此公开歌单。', 502);
      }
      total = requireTotal(p.content.totalCount);
      expectedTotal = Math.max(expectedTotal, total);
      result ||= {
        platform: 'spotify', id, name: p.name, description: p.description,
        creator: p.ownerV2?.data?.name ?? p.ownerV2?.data?.displayName,
        coverUrl: p.images?.items?.[0]?.sources?.[0]?.url,
        sourceUrl: `https://open.spotify.com/playlist/${id}`, trackCount: expectedTotal, tracks,
        retrieval: { mode: 'full' },
      };
      const items = p.content.items;
      if (!Array.isArray(items) || (items.length === 0 && offset < total)) {
        if (tracks.length > 0) {
          paginationIncomplete = true;
          break;
        }
        throw new ProviderError('INCOMPLETE_PLAYLIST', 'Spotify 分页提前结束。', 502);
      }
      if (items.length > 0) {
        const fingerprint = buildSpotifyPageFingerprint(items);
        if (seenPageFingerprints.has(fingerprint)) {
          throw new ProviderError('INCOMPLETE_PLAYLIST', 'Spotify 分页返回重复页序列，已中止以防死循环。', 502);
        }
        seenPageFingerprints.add(fingerprint);
      }
      for (const item of items) {
        const track = normalizeSpotifyTrack(item, tracks.length + 1);
        if (track) tracks.push(track);
        else skippedCount++;
      }
      offset += items.length;
      if (offset >= total) break;
    }
    const { trackCount, retrieval } = resolvePartialRetrieval({
      tracks,
      expectedCount: expectedTotal,
      skippedCount,
      paginationIncomplete,
      emptyPlaylistMessage: '歌单中没有可解析的有效曲目。',
    });
    if (result) {
      result.trackCount = trackCount;
      result.retrieval = retrieval;
    }
    setRequestCost(result!, budget.count);
    return result!;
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
