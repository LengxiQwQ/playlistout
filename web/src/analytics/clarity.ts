/**
 * Microsoft Clarity Analytics Adapter for PlaylistOut
 *
 * GOVERNANCE:
 * - Parallel, lightweight, non-invasive UX observation layer.
 * - Does NOT alter, replace, or depend on existing Worker / D1 / /api/event statistics.
 * - ZERO IDENTIFICATION: Never calls Clarity.identify(); zero user tracking or cross-day fingerprinting.
 * - STRICT PRIVACY: Playlist URLs, IDs, song titles, artists, albums, auth tokens,
 *   and raw queries/errors are strictly prohibited from being passed to Clarity.
 * - BEST-EFFORT: All invocations fail silently; Clarity errors NEVER break user flows.
 */

import { PLATFORM_IDS, type PlatformId } from '../constants/platforms';

interface ClarityApi {
  init: (projectId: string) => void;
  event: (eventName: string) => void;
  setTag: (key: string, value: string) => void;
}

export const CLARITY_PROJECT_ID =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_CLARITY_PROJECT_ID) ||
  'yloiqvw5lu';

export const CANONICAL_CLARITY_HOST = 'playlistout.lengxiqwq.com';

export const CLARITY_EVENTS = [
  'playlist_parse_success',
  'playlist_parse_failure',
  'playlist_export',
  'clipboard_copy',
] as const;
export type ClarityEvent = (typeof CLARITY_EVENTS)[number];

export interface ClarityTagMap {
  platform: PlatformId;
  export_format: 'txt' | 'csv' | 'xlsx' | 'json' | 'm3u8' | 'markdown';
  clipboard_mode:
    | 'title'
    | 'title-artist'
    | 'title-artist-album'
    | 'title_artist'
    | 'title_artist_album'
    | 'json';
  playlist_size_bucket: '1-50' | '51-200' | '201-500' | '501-1000' | '1000+';
  language: 'zh-CN' | 'en-US';
}
export type ClarityTagKey = keyof ClarityTagMap;

export const CLARITY_TAG_KEYS = Object.keys({
  platform: true,
  export_format: true,
  clipboard_mode: true,
  playlist_size_bucket: true,
  language: true,
}) as ClarityTagKey[];

/**
 * Strict runtime whitelist mapping every tag key to allowed canonical values.
 * Prevents unknown strings, URLs, song titles, or IDs from leaking into Clarity.
 */
export const CLARITY_TAG_VALUE_WHITELIST: {
  readonly [K in ClarityTagKey]: readonly ClarityTagMap[K][];
} = {
  platform: PLATFORM_IDS,
  export_format: ['txt', 'csv', 'xlsx', 'json', 'm3u8', 'markdown'],
  clipboard_mode: [
    'title',
    'title-artist',
    'title-artist-album',
    'title_artist',
    'title_artist_album',
    'json',
  ],
  playlist_size_bucket: ['1-50', '51-200', '201-500', '501-1000', '1000+'],
  language: ['zh-CN', 'en-US'],
};

export const PLAYLIST_SIZE_BUCKETS = [
  '1-50',
  '51-200',
  '201-500',
  '501-1000',
  '1000+',
] as const;
export type PlaylistSizeBucket = (typeof PLAYLIST_SIZE_BUCKETS)[number];

/**
 * Reuses the canonical playlist size bucket classifier matching backend dimensions.
 */
export function classifyPlaylistSize(trackCount: number | undefined): PlaylistSizeBucket | null {
  if (trackCount === undefined || trackCount === null || trackCount < 0) return null;
  if (trackCount <= 50) return '1-50';
  if (trackCount <= 200) return '51-200';
  if (trackCount <= 500) return '201-500';
  if (trackCount <= 1000) return '501-1000';
  return '1000+';
}

type PendingClarityAction =
  | { type: 'event'; event: ClarityEvent }
  | { type: 'tag'; key: ClarityTagKey; value: string };

const MAX_PENDING_QUEUE = 50;

let isInitialized = false;
let initPromise: Promise<boolean> | null = null;
let claritySdk: ClarityApi | null = null;
let pendingQueue: PendingClarityAction[] = [];

export function isClarityInitialized(): boolean {
  return isInitialized;
}

/**
 * Evaluates whether Clarity should run in the current runtime environment.
 * Default:
 * - Disabled in server/headless environments
 * - Disabled in test environments
 * - Disabled in localhost/dev environments
 * - Disabled on non-canonical hosts (Vite preview, GitHub Pages, etc.)
 * - Enabled strictly on canonical production host (playlistout.lengxiqwq.com)
 * - Can be explicitly overridden in dev/test via localStorage debug flag
 */
export function isCanonicalClarityHost(hostname?: string): boolean {
  if (!hostname || typeof hostname !== 'string') return false;
  return hostname.trim().toLowerCase() === CANONICAL_CLARITY_HOST;
}

/**
 * Evaluates whether Clarity should run in the current runtime environment.
 * Default:
 * - Disabled in server/headless environments
 * - Disabled in test environments
 * - Disabled in localhost/dev environments
 * - Disabled on non-canonical hosts (Vite preview, GitHub Pages, etc.)
 * - Enabled strictly on canonical production host (playlistout.lengxiqwq.com)
 * - Can be explicitly overridden in dev/test via localStorage debug flag
 */
export function shouldEnableClarity(hostname?: string): boolean {
  if (typeof window === 'undefined') return false;

  // Allow explicit debug override in dev or test environments
  try {
    if (window.localStorage?.getItem('playlistout_clarity_debug') === 'true') {
      return true;
    }
  } catch {
    // ignore
  }

  // If an explicit hostname is provided to check (e.g. host guard validation)
  if (hostname) {
    return isCanonicalClarityHost(hostname);
  }

  if (typeof import.meta !== 'undefined' && import.meta.env?.MODE === 'test') {
    return false;
  }

  if (typeof import.meta !== 'undefined' && import.meta.env?.DEV) {
    return false;
  }

  const currentHost = ((window.location && window.location.hostname) || '').toLowerCase();
  return isCanonicalClarityHost(currentHost);
}

function isValidClarityEvent(event: ClarityEvent): boolean {
  return (CLARITY_EVENTS as readonly string[]).includes(event);
}

function isValidClarityTag<K extends ClarityTagKey>(key: K, value: ClarityTagMap[K]): boolean {
  const allowed = CLARITY_TAG_VALUE_WHITELIST[key] as readonly string[] | undefined;
  return Boolean(allowed && typeof value === 'string' && allowed.includes(value));
}

function flushPendingQueue(): void {
  if (!isInitialized || !claritySdk || pendingQueue.length === 0) return;

  const queued = pendingQueue;
  pendingQueue = [];

  for (const item of queued) {
    try {
      if (item.type === 'event') {
        if (isValidClarityEvent(item.event)) {
          claritySdk.event(item.event);
        }
      } else if (isValidClarityTag(item.key, item.value as ClarityTagMap[typeof item.key])) {
        claritySdk.setTag(item.key, item.value);
      }
    } catch {
      // Fail silently
    }
  }
}

/**
 * Initializes Microsoft Clarity once on canonical production domains via dynamic import.
 * Protected against duplicate concurrent/sequential calls from React StrictMode, HMR, or remounts.
 */
export async function initClarity(customProjectId?: string, customHost?: string): Promise<boolean> {
  if (isInitialized) {
    return true;
  }

  if (initPromise) {
    return initPromise;
  }

  if (!shouldEnableClarity(customHost)) {
    return false;
  }

  const projectId = customProjectId || CLARITY_PROJECT_ID;
  if (!projectId || typeof projectId !== 'string' || projectId.trim().length === 0) {
    return false;
  }

  const trimmedId = projectId.trim();

  initPromise = (async () => {
    try {
      const mod = await import('@microsoft/clarity');
      const clarity = (mod.default ?? mod) as ClarityApi;
      clarity.init(trimmedId);
      claritySdk = clarity;
      isInitialized = true;
      flushPendingQueue();
      return true;
    } catch (err) {
      // Best-effort: fail silently and do NOT mark initialized
      if (typeof import.meta !== 'undefined' && import.meta.env?.DEV) {
        console.warn('[Clarity] Initialization failed:', err);
      }
      claritySdk = null;
      isInitialized = false;
      return false;
    } finally {
      initPromise = null;
    }
  })();

  return initPromise;
}

/**
 * Schedules Clarity initialization after window load and during browser idle time.
 */
export function scheduleClarityInit(): () => void {
  if (typeof window === 'undefined' || !shouldEnableClarity()) {
    return () => {};
  }

  let cancelled = false;
  let cancelIdle: (() => void) | null = null;

  const runOnIdle = () => {
    if (cancelled) return;
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    if (typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(() => {
        if (!cancelled) {
          void initClarity();
        }
      }, { timeout: 2000 });
      cancelIdle = () => {
        if (typeof win.cancelIdleCallback === 'function') {
          win.cancelIdleCallback(id);
        }
      };
    } else {
      const timer = window.setTimeout(() => {
        if (!cancelled) {
          void initClarity();
        }
      }, 2000);
      cancelIdle = () => window.clearTimeout(timer);
    }
  };

  if (typeof document !== 'undefined' && document.readyState === 'complete') {
    runOnIdle();
    return () => {
      cancelled = true;
      cancelIdle?.();
    };
  }

  const onLoad = () => {
    runOnIdle();
  };
  window.addEventListener('load', onLoad, { once: true });

  return () => {
    cancelled = true;
    window.removeEventListener('load', onLoad);
    cancelIdle?.();
  };
}

/**
 * Fires a lightweight product event to Clarity.
 * Queues valid events before Clarity finishes loading and replays them once initialized.
 * Best-effort and fails silently if Clarity is unavailable or blocked.
 */
export function trackClarityEvent(event: ClarityEvent): void {
  if (!isValidClarityEvent(event)) return;

  if (!isInitialized || !claritySdk) {
    if (pendingQueue.length < MAX_PENDING_QUEUE) {
      pendingQueue.push({ type: 'event', event });
    }
    return;
  }

  try {
    claritySdk.event(event);
  } catch {
    // Fail silently
  }
}

/**
 * Attaches a low-sensitivity dimension tag to the Clarity session.
 * Queues valid tags before Clarity finishes loading and replays them once initialized.
 * Runtime-validated against strict value whitelist; any arbitrary or sensitive string is rejected.
 */
export function setClarityTag<K extends ClarityTagKey>(key: K, value: ClarityTagMap[K]): void {
  if (!isValidClarityTag(key, value)) {
    return;
  }

  if (!isInitialized || !claritySdk) {
    if (pendingQueue.length < MAX_PENDING_QUEUE) {
      pendingQueue.push({ type: 'tag', key, value });
    }
    return;
  }

  try {
    claritySdk.setTag(key, value);
  } catch {
    // Fail silently
  }
}

/**
 * Resets adapter internal state strictly for unit tests.
 */
export function _resetClarityForTesting(): void {
  isInitialized = false;
  initPromise = null;
  claritySdk = null;
  pendingQueue = [];
}
