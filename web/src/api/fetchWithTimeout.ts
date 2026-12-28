export const DEFAULT_API_TIMEOUT_MS = 40_000;
export const SESSION_API_TIMEOUT_MS = 8_000;

export function createTimeoutError(timeoutMs: number): Error {
  const err = new Error(`Request timed out after ${timeoutMs}ms`);
  err.name = 'TimeoutError';
  return err;
}

export function isTimeoutError(err: unknown): boolean {
  return err instanceof Error && err.name === 'TimeoutError';
}

function createAbortError(): Error {
  const err = new Error('The operation was aborted.');
  err.name = 'AbortError';
  return err;
}

/**
 * Lightweight fetch wrapper with timeout support that preserves caller AbortSignal semantics:
 * - External AbortSignal cancellation throws `AbortError`.
 * - Internal timeout expiry throws `TimeoutError` (never mistaken for user cancellation).
 */
export async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs: number = DEFAULT_API_TIMEOUT_MS,
): Promise<Response> {
  const externalSignal = init.signal;
  if (externalSignal?.aborted) {
    throw createAbortError();
  }

  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => {
    controller.abort();
  };

  if (externalSignal) {
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timerId =
    timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : null;

  try {
    return await fetch(input, {
      ...init,
      signal: controller.signal,
    });
  } catch (err: unknown) {
    if (timedOut && !externalSignal?.aborted) {
      throw createTimeoutError(timeoutMs);
    }
    if (externalSignal?.aborted) {
      throw createAbortError();
    }
    throw err;
  } finally {
    if (timerId !== null) {
      clearTimeout(timerId);
    }
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}
