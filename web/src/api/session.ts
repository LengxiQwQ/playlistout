import { API_BASE_URL, REMOTE_API_BASE_URL } from './base';
import { fetchWithTimeout, SESSION_API_TIMEOUT_MS } from './fetchWithTimeout';

interface InFlightSessionRequest {
  promise: Promise<string | null>;
  controller: AbortController;
  activeWaiters: number;
}

let cachedSessionToken: string | null = null;
let sessionTokenExpiry: number = 0;
let inFlightSession: InFlightSessionRequest | null = null;

function createAbortError(): Error {
  const err = new Error('The operation was aborted.');
  err.name = 'AbortError';
  return err;
}

function subscribeToSession(
  entry: InFlightSessionRequest,
  signal?: AbortSignal,
): Promise<string | null> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError());
  }

  entry.activeWaiters += 1;

  return new Promise<string | null>((resolve, reject) => {
    let settled = false;

    const cleanup = () => {
      if (signal) {
        signal.removeEventListener('abort', onAbort);
      }
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      entry.activeWaiters = Math.max(0, entry.activeWaiters - 1);
      if (entry.activeWaiters === 0) {
        entry.controller.abort();
        if (inFlightSession === entry) {
          inFlightSession = null;
        }
      }
      reject(createAbortError());
    };

    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }

    entry.promise.then(
      (token) => {
        if (settled) return;
        settled = true;
        cleanup();
        entry.activeWaiters = Math.max(0, entry.activeWaiters - 1);
        resolve(token);
      },
      (err) => {
        if (settled) return;
        settled = true;
        cleanup();
        entry.activeWaiters = Math.max(0, entry.activeWaiters - 1);
        reject(err);
      },
    );
  });
}

/**
 * Retrieves or refreshes an ephemeral client session attestation token.
 * Attached as X-PlaylistOut-Session header to distinguish legitimate web browser
 * sessions from raw direct API scraping tools for dual-track rate limiting.
 * Uses a short 8s timeout and respects external AbortSignal cancellation.
 */
export async function getWebSessionToken(signal?: AbortSignal): Promise<string | null> {
  if (signal?.aborted) {
    throw createAbortError();
  }

  const now = Date.now();
  if (cachedSessionToken && now < sessionTokenExpiry) {
    return cachedSessionToken;
  }

  if (inFlightSession) {
    return subscribeToSession(inFlightSession, signal);
  }

  const controller = new AbortController();
  const entry: InFlightSessionRequest = {
    promise: null as unknown as Promise<string | null>,
    controller,
    activeWaiters: 0,
  };

  entry.promise = (async () => {
    try {
      const response = await fetchWithTimeout(
        `${API_BASE_URL}/api/session/token`,
        {
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        },
        SESSION_API_TIMEOUT_MS,
      );
      if (response.ok && response.headers.get('content-type')?.includes('application/json')) {
        const body = await response.json();
        if (body.success && body.data?.token) {
          cachedSessionToken = body.data.token;
          sessionTokenExpiry = Date.now() + 13 * 60 * 1000;
          return cachedSessionToken;
        }
      }
      if (import.meta.env.DEV && !import.meta.env.VITE_API_BASE_URL && !controller.signal.aborted) {
        const fallbackRes = await fetchWithTimeout(
          `${REMOTE_API_BASE_URL}/api/session/token`,
          {
            headers: { Accept: 'application/json' },
            signal: controller.signal,
          },
          SESSION_API_TIMEOUT_MS,
        );
        if (fallbackRes.ok && fallbackRes.headers.get('content-type')?.includes('application/json')) {
          const body = await fallbackRes.json();
          if (body.success && body.data?.token) {
            cachedSessionToken = body.data.token;
            sessionTokenExpiry = Date.now() + 13 * 60 * 1000;
            return cachedSessionToken;
          }
        }
      }
    } catch {
      // Best-effort attestation: browser Origin and Referer serve as secondary attestation
    } finally {
      if (inFlightSession === entry) {
        inFlightSession = null;
      }
    }
    return null;
  })();

  inFlightSession = entry;
  return subscribeToSession(entry, signal);
}

export function resetSessionToken(): void {
  if (inFlightSession) {
    inFlightSession.controller.abort();
    inFlightSession = null;
  }
  cachedSessionToken = null;
  sessionTokenExpiry = 0;
}
