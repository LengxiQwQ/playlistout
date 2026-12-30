import { ProviderError } from '../models/playlist';

export const DEFAULT_UPSTREAM_TIMEOUT_MS = 15_000;
export const DEFAULT_MAX_UPSTREAM_BYTES = 8 * 1024 * 1024; // 8 MiB

export interface ControlledUpstreamOptions {
  /** Exact lowercase hostnames permitted for this upstream request. */
  allowedHosts: ReadonlySet<string>;
  /**
   * Explicit host-scoped HTTP exceptions for legacy upstream APIs that do not support HTTPS
   * (e.g. mobilecdn.kugou.com). All other hosts MUST use HTTPS.
   */
  allowHttpHosts?: ReadonlySet<string>;
  /** Request timeout in milliseconds (default: 15000). */
  timeoutMs?: number;
  /** Human-readable provider/service name for sanitized error messages. */
  label: string;
}

function extractSanitizedCauseCode(err: unknown): string | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const candidates: unknown[] = [];
  const cause = (err as { cause?: unknown }).cause;
  if (cause && typeof cause === 'object') {
    candidates.push((cause as { code?: unknown }).code);
    const subErrors = (cause as { errors?: unknown }).errors;
    if (Array.isArray(subErrors)) {
      for (const sub of subErrors) {
        if (sub && typeof sub === 'object') {
          candidates.push((sub as { code?: unknown }).code);
        }
      }
    }
    const nestedCause = (cause as { cause?: unknown }).cause;
    if (nestedCause && typeof nestedCause === 'object') {
      candidates.push((nestedCause as { code?: unknown }).code);
    }
  }
  candidates.push((err as { code?: unknown }).code);

  for (const candidate of candidates) {
    if (typeof candidate === 'string' && /^[A-Z][A-Z0-9_]{1,47}$/.test(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

/**
 * Validates and executes a controlled outbound HTTP request:
 * 1. Enforces strict host allowlist (no SSRF / open proxy).
 * 2. Enforces HTTPS (unless explicitly exempted per-host via `allowHttpHosts`).
 * 3. Rejects embedded credentials and custom ports.
 * 4. Forces `redirect: 'manual'` and cancels body + throws FORBIDDEN on any 3xx redirect.
 * 5. Enforces `AbortController` timeout with guaranteed `clearTimeout` in `finally`.
 */
export async function fetchControlledUpstream(
  url: string,
  init: RequestInit,
  options: ControlledUpstreamOptions,
): Promise<Response> {
  const { allowedHosts, allowHttpHosts, timeoutMs = DEFAULT_UPSTREAM_TIMEOUT_MS, label } = options;

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new ProviderError('INVALID_INPUT', 'Malformed upstream request URL.', 400);
  }

  if (parsed.username || parsed.password || parsed.port) {
    throw new ProviderError(
      'FORBIDDEN',
      'Outbound request with embedded credentials or custom port is strictly prohibited.',
      403,
    );
  }

  const host = parsed.hostname.toLowerCase();
  const isHttps = parsed.protocol === 'https:';
  const isAllowedHttp = parsed.protocol === 'http:' && Boolean(allowHttpHosts?.has(host));

  if (!isHttps && !isAllowedHttp) {
    throw new ProviderError(
      'FORBIDDEN',
      `Outbound request protocol "${parsed.protocol}" is strictly prohibited for host ${host}.`,
      403,
    );
  }

  if (!allowedHosts.has(host)) {
    throw new ProviderError(
      'FORBIDDEN',
      `Outbound request to unauthorized host ${host} is strictly prohibited.`,
      403,
    );
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      ...init,
      signal: controller.signal,
      redirect: 'manual',
    });

    if (
      response &&
      typeof response.status === 'number' &&
      response.status >= 300 &&
      response.status < 400
    ) {
      await response.body?.cancel?.().catch(() => {});
      throw new ProviderError('FORBIDDEN', 'Upstream redirects are not permitted.', 403);
    }

    return response;
  } catch (err: unknown) {
    if (err instanceof ProviderError) {
      throw err;
    }
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ProviderError(
        'UPSTREAM_TIMEOUT',
        `Request to ${label} timed out after ${timeoutMs}ms.`,
        504,
      );
    }
    const causeCode = extractSanitizedCauseCode(err);
    const baseMsg = err instanceof Error ? err.message : String(err);
    throw new ProviderError(
      'UPSTREAM_ERROR',
      `Failed to connect to ${label}: ${baseMsg}${causeCode ? ` (${causeCode})` : ''}`,
      502,
      causeCode ? { causeCode } : undefined,
    );
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Cancels an unconsumed upstream response body to avoid leaking sockets/connections.
 */
export async function discardResponseBody(response: Response | null | undefined): Promise<void> {
  try {
    await response?.body?.cancel?.();
  } catch {
    // Ignore cancellation failures on already-closed streams or mock objects
  }
}

/**
 * Reads an upstream response body as UTF-8 text with a strict byte ceiling,
 * protecting the Worker isolate from OOM on chunked or oversized responses.
 */
export async function readBoundedResponseText(
  response: Response,
  label: string,
  maxBytes: number = DEFAULT_MAX_UPSTREAM_BYTES,
): Promise<string> {
  const contentLengthHeader =
    response.headers && typeof response.headers.get === 'function'
      ? response.headers.get('content-length')
      : null;
  if (contentLengthHeader) {
    const declaredBytes = parseInt(contentLengthHeader, 10);
    if (Number.isFinite(declaredBytes) && declaredBytes > maxBytes) {
      await discardResponseBody(response);
      throw new ProviderError(
        'UPSTREAM_ERROR',
        `${label} response exceeded ${maxBytes} byte safety limit.`,
        502,
      );
    }
  }

  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const chunks: string[] = [];
    let totalBytes = 0;

    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > maxBytes) {
            await reader.cancel('response_too_large').catch(() => {});
            throw new ProviderError(
              'UPSTREAM_ERROR',
              `${label} response exceeded ${maxBytes} byte safety limit.`,
              502,
            );
          }
          chunks.push(decoder.decode(value, { stream: true }));
        }
      }
      chunks.push(decoder.decode());
      return chunks.join('');
    } catch (err: unknown) {
      if (err instanceof ProviderError) throw err;
      throw new ProviderError(
        'UPSTREAM_ERROR',
        `Failed to read response body from ${label}.`,
        502,
      );
    }
  }

  // Fallback for lightweight mock objects in unit tests without a ReadableStream body
  if (typeof response.text === 'function') {
    let text: string;
    try {
      text = await response.text();
    } catch {
      throw new ProviderError('UPSTREAM_ERROR', `Failed to read response body from ${label}.`, 502);
    }
    if (new TextEncoder().encode(text).byteLength > maxBytes) {
      throw new ProviderError(
        'UPSTREAM_ERROR',
        `${label} response exceeded ${maxBytes} byte safety limit.`,
        502,
      );
    }
    return text;
  }

  throw new ProviderError('PARSE_ERROR', `${label} returned an empty response body.`, 502);
}

/**
 * Reads and parses an upstream JSON response with a strict byte ceiling.
 * Preserves compatibility with lightweight test Response mocks exposing `.json()`.
 */
export async function readBoundedResponseJson<T = unknown>(
  response: Response,
  label: string,
  maxBytes: number = DEFAULT_MAX_UPSTREAM_BYTES,
): Promise<T> {
  if (response.body && typeof response.body.getReader === 'function') {
    const text = await readBoundedResponseText(response, label, maxBytes);
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new ProviderError('PARSE_ERROR', `Failed to parse ${label} response as JSON.`, 502);
    }
  }

  // Fallback for lightweight unit-test mocks that only provide .json()
  if (typeof response.json === 'function') {
    try {
      return (await response.json()) as T;
    } catch {
      throw new ProviderError('PARSE_ERROR', `Failed to parse ${label} response as JSON.`, 502);
    }
  }

  const text = await readBoundedResponseText(response, label, maxBytes);
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ProviderError('PARSE_ERROR', `Failed to parse ${label} response as JSON.`, 502);
  }
}
