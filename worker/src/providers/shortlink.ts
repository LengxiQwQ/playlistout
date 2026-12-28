import { ProviderError } from '../models/playlist';

export interface ShortLinkOptions {
  /** Human-readable provider name for error messages (e.g. 'NetEase', 'QQ Music'). */
  providerName: string;
  /** Maximum number of redirect hops to follow (default 3). */
  maxHops?: number;
  /** Request timeout per hop in milliseconds (default 10000). */
  timeoutMs?: number;
  /** Custom User-Agent header. */
  userAgent?: string;
  /** Returns true if a redirect target hostname is allowed. */
  isAllowedHost: (hostname: string) => boolean;
  /** Optional early-stop predicate once a canonical target URL is reached. */
  shouldStopAtTarget?: (targetUrl: URL) => boolean;
  /** Message used when an unauthorized host is encountered. */
  unauthorizedHostMessage?: (hostname: string) => string;
}

const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

/**
 * Resolves a short-link URL via manual HTTP redirects with strict protocol/host validation.
 * Throws UPSTREAM_ERROR (502) if the short link cannot be resolved to a redirect target,
 * preventing upstream/network failures from being misclassified as INVALID_INPUT.
 */
export async function resolveShortLink(
  shortUrl: string,
  options: ShortLinkOptions,
): Promise<string> {
  const {
    providerName,
    maxHops = 3,
    timeoutMs = 10000,
    userAgent = DEFAULT_USER_AGENT,
    isAllowedHost,
    shouldStopAtTarget,
    unauthorizedHostMessage,
  } = options;

  let currentUrl = /^https?:\/\//i.test(shortUrl) ? shortUrl : `https://${shortUrl}`;
  const parsedInitial = new URL(currentUrl);
  if (parsedInitial.protocol !== 'http:' && parsedInitial.protocol !== 'https:') {
    return shortUrl;
  }
  if (parsedInitial.username || parsedInitial.password || parsedInitial.port) {
    throw new ProviderError(
      'FORBIDDEN',
      `Short link URL with embedded credentials or custom port is strictly prohibited.`,
      403,
    );
  }
  const initialHost = parsedInitial.hostname.toLowerCase();
  if (!isAllowedHost(initialHost)) {
    const msg = unauthorizedHostMessage
      ? unauthorizedHostMessage(initialHost)
      : `Short link host is not allowed: ${initialHost}`;
    throw new ProviderError('FORBIDDEN', msg, 403);
  }

  let redirectedAtLeastOnce = false;

  for (let hop = 0; hop < maxHops; hop++) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const resp = await fetch(currentUrl, {
        method: 'GET',
        headers: { 'User-Agent': userAgent },
        redirect: 'manual',
        signal: controller.signal,
      });

      if (resp.status >= 300 && resp.status < 400) {
        const location = resp.headers.get('location');
        await resp.body?.cancel?.().catch(() => {});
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

        if (targetParsed.username || targetParsed.password || targetParsed.port) {
          throw new ProviderError(
            'FORBIDDEN',
            `Short link redirect with embedded credentials or custom port is strictly prohibited.`,
            403,
          );
        }

        const targetHost = targetParsed.hostname.toLowerCase();
        if (!isAllowedHost(targetHost)) {
          const msg = unauthorizedHostMessage
            ? unauthorizedHostMessage(targetHost)
            : `Short link redirected to unauthorized domain: ${targetHost}`;
          throw new ProviderError('FORBIDDEN', msg, 403);
        }

        currentUrl = resolvedLocation;
        redirectedAtLeastOnce = true;

        if (shouldStopAtTarget?.(targetParsed)) {
          return currentUrl;
        }
      } else {
        await resp.body?.cancel?.().catch(() => {});
        if (!redirectedAtLeastOnce) {
          throw new ProviderError(
            'UPSTREAM_ERROR',
            `${providerName} short link resolution failed (upstream HTTP ${resp.status}). Please retry or paste the full playlist URL.`,
            502,
          );
        }
        break;
      }
    } catch (err) {
      if (err instanceof ProviderError) throw err;
      if (!redirectedAtLeastOnce) {
        throw new ProviderError(
          'UPSTREAM_ERROR',
          `${providerName} short link resolution timed out or failed. Please retry or paste the full playlist URL.`,
          502,
        );
      }
      break;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  if (!redirectedAtLeastOnce) {
    throw new ProviderError(
      'UPSTREAM_ERROR',
      `${providerName} short link did not return a valid redirect target. Please retry or paste the full playlist URL.`,
      502,
    );
  }

  return currentUrl;
}
