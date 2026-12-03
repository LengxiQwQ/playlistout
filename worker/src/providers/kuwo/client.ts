import type { Playlist } from '../../models/playlist';
import { ProviderError } from '../../models/playlist';
import { collectTracksSafely, resolvePartialRetrieval } from '../partial';
import type { RawKuwoNplPlaylistResponse, RawKuwoPlaylistResponse, RawKuwoSong } from './types';
import { normalizeKuwoPlaylist, normalizeKuwoTrack } from './normalize';

const UPSTREAM_USER_AGENT =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1';
const DESKTOP_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';
const FETCH_TIMEOUT_MS = 9000;
const PAGE_SIZE = 100;
const MAX_PAGES = 50;
const CONCURRENT_BATCH_SIZE = 5;
const PAGE1_RETRIES = 2;
const PAGINATION_RETRIES = 1;
const KUWO_CSRF_COOKIE_KEY = 'Hm_Iuvt_cdb524f42f23cer9b268564v7y735ewrq2324';
const KUWO_CSRF_TTL_MS = 20 * 60 * 1000;

export const ALLOWED_KUWO_HOSTS: ReadonlySet<string> = new Set([
  'm.kuwo.cn',
  'www.kuwo.cn',
  'kuwo.cn',
  'nplserver.kuwo.cn',
]);

type KuwoTransport = 'm_kuwo' | 'nplserver' | 'www_kuwo';

interface KuwoCsrfSession {
  cookiePair: string;
  token: string;
  obtainedAt: number;
}

let cachedCsrfSession: KuwoCsrfSession | null = null;
let inflightCsrfPromise: Promise<KuwoCsrfSession | null> | null = null;

export function resetKuwoSessionForTest(): void {
  cachedCsrfSession = null;
  inflightCsrfPromise = null;
}

/**
 * Derives Kuwo `Secret` header from the `Hm_Iuvt_*` cookie token.
 */
export function computeKuwoSecret(token: string, cookieKey: string = KUWO_CSRF_COOKIE_KEY): string | null {
  if (!token) return null;
  let n = '';
  for (let i = 0; i < cookieKey.length; i++) {
    n += cookieKey.charCodeAt(i).toString();
  }
  const r = Math.floor(n.length / 5);
  const o = parseInt(
    n.charAt(r) + n.charAt(2 * r) + n.charAt(3 * r) + n.charAt(4 * r) + n.charAt(5 * r),
    10,
  );
  if (!Number.isFinite(o) || o < 2) return null;
  const l = Math.ceil(cookieKey.length / 2);
  const c = 2147483647;
  const d = Math.round(1e9 * Math.random()) % 1e8;
  n += d;
  while (n.length > 10) {
    n = (parseInt(n.substring(0, 10), 10) + parseInt(n.substring(10), 10)).toString();
  }
  let val = (o * parseInt(n, 10) + l) % c;
  let hexStr = '';
  for (let i = 0; i < token.length; i++) {
    const code = token.charCodeAt(i) ^ Math.floor((val / c) * 255);
    let h = code.toString(16);
    if (h.length < 2) h = '0' + h;
    hexStr += h;
    val = (o * val + l) % c;
  }
  return hexStr + d.toString(16).padStart(8, '0');
}

function extractCookieValue(headers: Headers, targetName: string): string | null {
  const getSetCookie = (headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
  const entries: string[] =
    typeof getSetCookie === 'function'
      ? getSetCookie.call(headers)
      : (() => {
          const single = headers.get('set-cookie');
          return single ? single.split(/,\s*(?=[A-Za-z0-9_.-]+=)/) : [];
        })();

  const prefix = `${targetName}=`;
  for (const entry of entries) {
    const pair = entry.split(';', 1)[0]?.trim();
    if (pair && pair.startsWith(prefix)) {
      const value = pair.slice(prefix.length).trim();
      if (value) return value;
    }
  }
  return null;
}

async function getKuwoCsrfSession(forceRefresh = false): Promise<KuwoCsrfSession | null> {
  if (!forceRefresh && cachedCsrfSession && Date.now() - cachedCsrfSession.obtainedAt < KUWO_CSRF_TTL_MS) {
    return cachedCsrfSession;
  }
  if (inflightCsrfPromise) {
    return inflightCsrfPromise;
  }

  inflightCsrfPromise = (async () => {
    try {
      const res = await fetchWithTimeout(
        'https://www.kuwo.cn/',
        {
          method: 'GET',
          headers: {
            'User-Agent': DESKTOP_USER_AGENT,
            Accept: 'text/html,application/xhtml+xml,*/*',
          },
        },
        6000,
      );
      if (!res?.headers) return null;
      const token = extractCookieValue(res.headers, KUWO_CSRF_COOKIE_KEY);
      if (!token) return null;
      const session: KuwoCsrfSession = {
        cookiePair: `${KUWO_CSRF_COOKIE_KEY}=${token}`,
        token,
        obtainedAt: Date.now(),
      };
      cachedCsrfSession = session;
      return session;
    } catch {
      return null;
    } finally {
      inflightCsrfPromise = null;
    }
  })();

  return inflightCsrfPromise;
}

/**
 * Fetch helper with host allowlist and timeout protection against SSRF.
 */
async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number = FETCH_TIMEOUT_MS,
): Promise<Response> {
  try {
    const parsed = new URL(url);
    if (!ALLOWED_KUWO_HOSTS.has(parsed.hostname)) {
      throw new ProviderError(
        'FORBIDDEN',
        `Outbound request to unauthorized host ${parsed.hostname} is strictly prohibited.`,
        403,
      );
    }
  } catch (err) {
    if (err instanceof ProviderError) throw err;
    throw new ProviderError('INVALID_INPUT', 'Malformed upstream request URL.', 400);
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      ...init,
      signal: controller.signal,
    });
    return response;
  } catch (err: unknown) {
    if (err instanceof ProviderError) {
      throw err;
    }
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ProviderError(
        'UPSTREAM_TIMEOUT',
        `Request to Kuwo Music timed out after ${timeoutMs}ms.`,
        504,
      );
    }
    throw new ProviderError(
      'UPSTREAM_ERROR',
      `Failed to connect to Kuwo Music: ${err instanceof Error ? err.message : String(err)}`,
      502,
    );
  } finally {
    clearTimeout(timeoutId);
  }
}

const ALL_TRANSPORTS: readonly KuwoTransport[] = ['m_kuwo', 'nplserver', 'www_kuwo'];

function parseKuwoJsonResponse(playlistId: string, data: RawKuwoPlaylistResponse): RawKuwoPlaylistResponse {
  if (data.code !== 200 || !data.data) {
    const errorMsg = String(data.msg || data.message || '');
    if (/不存在|未找到|not found/i.test(errorMsg)) {
      throw new ProviderError('PLAYLIST_NOT_FOUND', `Kuwo playlist ${playlistId} not found.`, 404);
    }
    throw new ProviderError(
      'UPSTREAM_ERROR',
      `Kuwo API error (code ${data.code ?? 'unknown'}): ${errorMsg || 'Unknown error'}`,
      502,
      { apiCode: data.code },
    );
  }
  return data;
}

/**
 * Fetches single page of Kuwo playlist from primary m.kuwo.cn H5 WAPI.
 */
async function fetchKuwoH5Page(
  playlistId: string,
  page: number,
  pageSize: number = PAGE_SIZE,
): Promise<RawKuwoPlaylistResponse> {
  const url = `https://m.kuwo.cn/newh5app/wapi/api/www/playlist/playListInfo?pid=${encodeURIComponent(playlistId)}&pn=${page}&rn=${pageSize}`;
  const response = await fetchWithTimeout(url, {
    method: 'GET',
    headers: {
      'User-Agent': UPSTREAM_USER_AGENT,
      Accept: 'application/json, text/plain, */*',
      'Accept-Language': 'zh-CN,zh;q=0.9',
      Referer: `https://m.kuwo.cn/newh5app/playlist_detail/${playlistId}`,
    },
  });

  if (!response.ok) {
    if (response.status === 404) {
      throw new ProviderError('PLAYLIST_NOT_FOUND', `Kuwo playlist ${playlistId} not found.`, 404);
    }
    throw new ProviderError(
      'UPSTREAM_ERROR',
      `Kuwo upstream returned HTTP ${response.status}`,
      502,
      { status: response.status },
    );
  }

  let data: RawKuwoPlaylistResponse;
  try {
    data = (await response.json()) as RawKuwoPlaylistResponse;
  } catch {
    throw new ProviderError('PARSE_ERROR', 'Failed to parse Kuwo response as JSON.', 502);
  }

  return parseKuwoJsonResponse(playlistId, data);
}

/**
 * Fetches single page from nplserver.kuwo.cn client playlist service (0-based `pn`).
 */
async function fetchKuwoNplPage(
  playlistId: string,
  page: number,
  pageSize: number = PAGE_SIZE,
): Promise<RawKuwoPlaylistResponse> {
  const zeroBasedPage = Math.max(0, page - 1);
  const url =
    `https://nplserver.kuwo.cn/pl.svc?op=getlistinfo&pid=${encodeURIComponent(playlistId)}` +
    `&pn=${zeroBasedPage}&rn=${pageSize}&encode=utf8&keyset=pl2012&identity=kuwo&pcmp4=1&vipver=MUSIC_9.0.5.0_W1&newver=1`;
  const response = await fetchWithTimeout(url, {
    method: 'GET',
    headers: {
      'User-Agent': DESKTOP_USER_AGENT,
      Accept: 'application/json, text/plain, */*',
    },
  });

  if (!response.ok) {
    if (response.status === 404) {
      throw new ProviderError('PLAYLIST_NOT_FOUND', `Kuwo playlist ${playlistId} not found.`, 404);
    }
    throw new ProviderError('UPSTREAM_ERROR', `Kuwo nplserver returned HTTP ${response.status}`, 502, {
      status: response.status,
    });
  }

  let nplData: RawKuwoNplPlaylistResponse;
  try {
    nplData = (await response.json()) as RawKuwoNplPlaylistResponse;
  } catch {
    throw new ProviderError('PARSE_ERROR', 'Failed to parse Kuwo nplserver response as JSON.', 502);
  }

  if (nplData.result !== 'ok' || !Array.isArray(nplData.musiclist)) {
    throw new ProviderError('UPSTREAM_ERROR', 'Kuwo nplserver returned unexpected payload.', 502);
  }

  const musicList: RawKuwoSong[] = nplData.musiclist.map((item) => {
    const pic = String(item.pic || item.albumpic || '').trim().replace(/^http:\/\//i, 'https://') || undefined;
    const online = item.online === 0 || item.online === '0' ? 0 : 1;
    const isListenFee = item.payInfo?.feeType?.vip === '1' || item.payInfo?.feeType?.song === '1';
    return {
      rid: item.id ?? '',
      name: String(item.name || ''),
      artist: String(item.artist || ''),
      album: item.album ? String(item.album) : undefined,
      duration: item.duration,
      pic,
      online,
      isListenFee,
      payInfo: item.payInfo,
    };
  });

  return {
    code: 200,
    data: {
      name: typeof nplData.title === 'string' ? nplData.title : '',
      uname: typeof nplData.uname === 'string' ? nplData.uname : '',
      total: nplData.total ?? 0,
      img: typeof nplData.pic === 'string' ? nplData.pic.replace(/^http:\/\//i, 'https://') : undefined,
      info: typeof nplData.info === 'string' ? nplData.info : undefined,
      listencnt: typeof nplData.playnum === 'number' ? nplData.playnum : Number(nplData.playnum || 0) || undefined,
      musicList,
    },
  };
}

/**
 * Fetches single page from www.kuwo.cn desktop WAPI using CSRF cookie + Secret header.
 */
async function fetchKuwoWebPage(
  playlistId: string,
  page: number,
  pageSize: number = PAGE_SIZE,
): Promise<RawKuwoPlaylistResponse | null> {
  const attemptWebFetch = async (forceRefresh: boolean): Promise<{ res: RawKuwoPlaylistResponse | null; retryAuth: boolean }> => {
    const session = await getKuwoCsrfSession(forceRefresh);
    if (!session) {
      return { res: null, retryAuth: false };
    }
    const secret = computeKuwoSecret(session.token);
    if (!secret) {
      return { res: null, retryAuth: false };
    }
    const reqId = typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : String(Date.now());
    const url =
      `https://www.kuwo.cn/api/www/playlist/playListInfo?pid=${encodeURIComponent(playlistId)}` +
      `&pn=${page}&rn=${pageSize}&httpsStatus=1&reqId=${encodeURIComponent(reqId)}`;
    const response = await fetchWithTimeout(url, {
      method: 'GET',
      headers: {
        'User-Agent': DESKTOP_USER_AGENT,
        Accept: 'application/json, text/plain, */*',
        Referer: `https://www.kuwo.cn/playlist_detail/${playlistId}`,
        Cookie: session.cookiePair,
        Secret: secret,
      },
    });

    if (!response.ok) {
      if (response.status === 404) {
        throw new ProviderError('PLAYLIST_NOT_FOUND', `Kuwo playlist ${playlistId} not found.`, 404);
      }
      if (response.status === 403 || response.status === 401) {
        cachedCsrfSession = null;
        return { res: null, retryAuth: true };
      }
      throw new ProviderError('UPSTREAM_ERROR', `Kuwo desktop WAPI returned HTTP ${response.status}`, 502, {
        status: response.status,
      });
    }

    let data: RawKuwoPlaylistResponse;
    try {
      data = (await response.json()) as RawKuwoPlaylistResponse;
    } catch {
      throw new ProviderError('PARSE_ERROR', 'Failed to parse Kuwo desktop WAPI response.', 502);
    }

    if (data.success === false) {
      cachedCsrfSession = null;
      return { res: null, retryAuth: true };
    }

    return { res: parseKuwoJsonResponse(playlistId, data), retryAuth: false };
  };

  let attempt = await attemptWebFetch(false);
  if (attempt.retryAuth) {
    attempt = await attemptWebFetch(true);
  }
  if (!attempt.res && attempt.retryAuth) {
    throw new ProviderError('UPSTREAM_ERROR', 'Kuwo desktop WAPI rejected session token.', 502);
  }
  return attempt.res;
}

function isRetryableKuwoError(err: unknown): boolean {
  if (!(err instanceof ProviderError)) return true;
  return err.code === 'UPSTREAM_TIMEOUT' || err.code === 'UPSTREAM_ERROR';
}

async function fetchBySingleTransport(
  transport: KuwoTransport,
  playlistId: string,
  page: number,
  pageSize: number,
): Promise<RawKuwoPlaylistResponse | null> {
  if (transport === 'm_kuwo') {
    return fetchKuwoH5Page(playlistId, page, pageSize);
  }
  if (transport === 'nplserver') {
    return fetchKuwoNplPage(playlistId, page, pageSize);
  }
  return fetchKuwoWebPage(playlistId, page, pageSize);
}

async function fetchWithRetryForTransport(
  transport: KuwoTransport,
  playlistId: string,
  page: number,
  pageSize: number,
  maxRetries: number,
): Promise<RawKuwoPlaylistResponse | null> {
  let attempt = 0;
  while (true) {
    try {
      return await fetchBySingleTransport(transport, playlistId, page, pageSize);
    } catch (err) {
      if (attempt >= maxRetries || !isRetryableKuwoError(err)) {
        throw err;
      }
      const delayMs = 100 * Math.pow(2, attempt) + Math.floor(Math.random() * 80);
      attempt++;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

async function fetchKuwoPageWithFallback(
  playlistId: string,
  page: number,
  pageSize: number,
  maxPrimaryRetries: number,
  preferredTransport: KuwoTransport,
): Promise<{ response: RawKuwoPlaylistResponse; usedTransport: KuwoTransport }> {
  const order: KuwoTransport[] = [
    preferredTransport,
    ...ALL_TRANSPORTS.filter((t) => t !== preferredTransport),
  ];

  let lastErr: unknown;
  for (let idx = 0; idx < order.length; idx++) {
    const transport = order[idx];
    const retries = idx === 0 ? maxPrimaryRetries : 0;
    try {
      const res = await fetchWithRetryForTransport(transport, playlistId, page, pageSize, retries);
      if (res) {
        return { response: res, usedTransport: transport };
      }
    } catch (err) {
      if (err instanceof ProviderError && err.code === 'PLAYLIST_NOT_FOUND') {
        throw err;
      }
      lastErr = err;
    }
  }

  throw lastErr instanceof Error
    ? lastErr
    : new ProviderError('UPSTREAM_ERROR', 'All Kuwo upstream transports failed.', 502);
}

/**
 * Fetches a full Kuwo playlist by ID, handling automatic multi-page pagination
 * with transient retries, multi-transport fallbacks, and partial export safety.
 */
export async function fetchKuwoPlaylist(playlistId: string): Promise<Playlist> {
  let activeTransport: KuwoTransport = 'm_kuwo';
  let usedFallback = false;

  // 1. Fetch first page with bounded retry and fallback across independent transports
  const page1Outcome = await fetchKuwoPageWithFallback(
    playlistId,
    1,
    PAGE_SIZE,
    PAGE1_RETRIES,
    activeTransport,
  );
  if (page1Outcome.usedTransport !== 'm_kuwo') {
    usedFallback = true;
    activeTransport = page1Outcome.usedTransport;
  }
  const playlistData = page1Outcome.response.data!;

  // Empty playlist validation: if no name, no songs, and total === 0
  const initialSongs = playlistData.musicList || [];
  const rawTotal = typeof playlistData.total === 'number'
    ? playlistData.total
    : Number(playlistData.total || 0);

  if (!playlistData.name && initialSongs.length === 0 && rawTotal === 0) {
    throw new ProviderError('PLAYLIST_NOT_FOUND', `Kuwo playlist ${playlistId} not found or is empty.`, 404);
  }

  const allSongs = [...initialSongs];
  const totalTracks = rawTotal > 0 ? rawTotal : initialSongs.length;
  const totalPages = Math.ceil(totalTracks / PAGE_SIZE);
  let paginationIncomplete = totalPages > MAX_PAGES;

  // 2. Paginate subsequent pages if playlist contains more than PAGE_SIZE tracks
  if (totalPages > 1) {
    const targetPages = Math.min(totalPages, MAX_PAGES);
    const remainingPageNumbers: number[] = [];
    for (let p = 2; p <= targetPages; p++) {
      remainingPageNumbers.push(p);
    }

    // Process in concurrent batches to prevent socket saturation
    for (let i = 0; i < remainingPageNumbers.length; i += CONCURRENT_BATCH_SIZE) {
      const batch = remainingPageNumbers.slice(i, i + CONCURRENT_BATCH_SIZE);
      const batchResults = await Promise.all(
        batch.map((p) =>
          fetchKuwoPageWithFallback(playlistId, p, PAGE_SIZE, PAGINATION_RETRIES, activeTransport).catch((err) => {
            paginationIncomplete = true;
            console.warn(`[Kuwo Provider] Failed to fetch page ${p} for playlist ${playlistId}:`, err);
            return null;
          }),
        ),
      );

      for (const outcome of batchResults) {
        if (outcome && outcome.response.data && Array.isArray(outcome.response.data.musicList)) {
          if (outcome.usedTransport !== 'm_kuwo') {
            usedFallback = true;
            activeTransport = outcome.usedTransport;
          }
          allSongs.push(...outcome.response.data.musicList);
        } else {
          paginationIncomplete = true;
        }
      }
    }
  }

  // 3. Safely normalize tracks and resolve retrieval completeness
  const { tracks: normalizedTracks, skippedCount } = collectTracksSafely(allSongs, (song, idx) =>
    normalizeKuwoTrack(song, idx),
  );
  const retrievalSummary = resolvePartialRetrieval({
    tracks: normalizedTracks,
    expectedCount: totalTracks,
    skippedCount,
    paginationIncomplete,
  });

  // 4. Return normalized Playlist
  const playlist = normalizeKuwoPlaylist(playlistId, playlistData, normalizedTracks, retrievalSummary.retrieval);
  Object.defineProperty(playlist, '__providerPath', {
    value: usedFallback ? 'fallback' : 'primary',
    enumerable: false,
    writable: true,
  });
  return playlist;
}
