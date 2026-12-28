/**
 * Cloudflare Worker Multi-tier Rate Limiter
 * Provides bounded abuse protection against automated scraping, event floods, and brute-force traffic.
 *
 * Tier 1: In-memory sliding window cache (fast local burst guard per worker isolate)
 * Tier 2: D1-backed durable rate bucket (cross-isolate authoritative abuse control for POST /api/event)
 *
 * PRIVACY GUARANTEE:
 * - No raw IP addresses are ever stored in D1.
 * - Rate limit keys are salted one-way SHA-256 hashes with short lifespans.
 * - Ephemeral security state only; never exposed to public stats or insights.
 */

interface RateLimitRecord {
  count: number;
  resetTime: number;
}

// In-memory sliding window cache (per worker isolate) with hard capacity bound to prevent OOM
export const MAX_IP_STORE_SIZE = 10_000;
const ipStore = new Map<string, RateLimitRecord>();

/**
 * Resets the in-memory rate limit store. Primarily used in automated testing
 * and graceful isolate cycling.
 */
export function resetRateLimits(): void {
  ipStore.clear();
}

/**
 * Returns the current number of entries in the isolate in-memory rate limit map (for testing/diagnostics).
 */
export function getRateLimitStoreSize(): number {
  return ipStore.size;
}

// Clean up stale entries periodically to prevent unbounded memory growth
const CLEANUP_INTERVAL_MS = 60000;
let lastCleanup = Date.now();

function cleanupStaleEntries(force = false): void {
  const now = Date.now();
  if (!force && now - lastCleanup < CLEANUP_INTERVAL_MS) return;

  lastCleanup = now;
  for (const [ip, record] of ipStore.entries()) {
    if (now >= record.resetTime) {
      ipStore.delete(ip);
    }
  }
}

function setIpStoreEntry(key: string, record: RateLimitRecord): void {
  if (!ipStore.has(key) && ipStore.size >= MAX_IP_STORE_SIZE) {
    cleanupStaleEntries(true);
    while (ipStore.size >= MAX_IP_STORE_SIZE) {
      const oldestKey = ipStore.keys().next().value;
      if (oldestKey === undefined) break;
      ipStore.delete(oldestKey);
    }
  }
  ipStore.set(key, record);
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetSeconds: number;
  limiterFailed?: boolean;
}

import { isOriginAllowed } from '../cors';
import { verifySessionToken } from './session';
import { REGISTERED_CLIENT_ID_SET } from '../analytics/context';

export type ClientCategory = 'web' | 'plugin' | 'direct_api' | 'bot';

export interface OriginClassification {
  clientCategory: ClientCategory;
  isWebFront: boolean;
  isPlugin: boolean;
  isDirectApi: boolean;
  isBot: boolean;
  rateLimit: number;
}

/**
 * Classifies an incoming request origin into web front, registered player plugin,
 * direct API, or bot/crawler.
 * Used for dual-track rate limiting and real-time telemetry auto-quarantine.
 */
export async function classifyRequestOrigin(
  request: Request,
  sessionSecret: string = '',
): Promise<OriginClassification> {
  const ua = request.headers.get('user-agent')?.trim() || '';
  const origin = request.headers.get('origin')?.trim() || '';
  const referer = request.headers.get('referer')?.trim() || '';
  const secFetchSite = request.headers.get('sec-fetch-site')?.trim() || '';
  const sessionHeader = request.headers.get('x-playlistout-session')?.trim();

  // 1. Check session token attestation (highest trust level)
  if (sessionHeader) {
    const isSessionValid = await verifySessionToken(sessionHeader, sessionSecret);
    if (isSessionValid) {
      return {
        clientCategory: 'web',
        isWebFront: true,
        isPlugin: false,
        isDirectApi: false,
        isBot: false,
        rateLimit: 30, // Official Web Front: 30 req / min
      };
    }
  }

  // 2. Detect explicit automated scraping tools and bots from User-Agent
  const isExplicitBot =
    ua &&
    /bot|spider|crawl|slurp|curl|python|wget|postman|apidog|go-http-client|uptime|headless|github-camo|uptimerobot|lighthouse|insights/i.test(
      ua,
    );

  if (isExplicitBot) {
    return {
      clientCategory: 'bot',
      isWebFront: false,
      isPlugin: false,
      isDirectApi: true,
      isBot: true,
      rateLimit: 6, // Automated bots / tools: 6 req / min
    };
  }

  // 3. Check if request originates from official web front (Origin / Referer + browser fetch context)
  let hasValidOrigin = false;
  if (origin && isOriginAllowed(origin)) {
    hasValidOrigin = true;
  } else if (referer) {
    try {
      const refUrl = new URL(referer);
      if (isOriginAllowed(refUrl.origin)) {
        hasValidOrigin = true;
      }
    } catch {
      hasValidOrigin = false;
    }
  }

  const isBrowserFetch =
    secFetchSite === 'same-origin' ||
    secFetchSite === 'same-site' ||
    secFetchSite === 'cross-site' ||
    Boolean(request.headers.get('accept-language'));

  if (hasValidOrigin && (isBrowserFetch || !ua)) {
    return {
      clientCategory: 'web',
      isWebFront: true,
      isPlugin: false,
      isDirectApi: false,
      isBot: false,
      rateLimit: 30, // Official Web Front: 30 req / min
    };
  }

  // 4. Check registered player plugin / ecosystem clients (e.g. MusicFree, BBPlayer)
  const clientType = request.headers.get('x-playlistout-client-type')?.trim().toLowerCase() || '';
  const clientId = request.headers.get('x-playlistout-client-id')?.trim().toLowerCase() || '';
  if ((clientType === 'plugin' || clientType === 'app') && REGISTERED_CLIENT_ID_SET.has(clientId)) {
    return {
      clientCategory: 'plugin',
      isWebFront: false,
      isPlugin: true,
      isDirectApi: false,
      isBot: false,
      rateLimit: 12, // Registered Player Plugins: 12 req / min (average 1 req / 5s)
    };
  }

  // 5. Detect cloud datacenter / hosting ASNs on unauthenticated callers
  const cf = (request as any).cf;
  const asOrg = String(cf?.asOrganization || '').toLowerCase();
  const isCloudDatacenter =
    asOrg &&
    /amazon|digitalocean|ovh|hetzner|linode|vultr|google cloud|alibaba|tencent cloud|choopa|datacamp|m247|contabo|hostinger/i.test(
      asOrg,
    );

  if (isCloudDatacenter) {
    return {
      clientCategory: 'bot',
      isWebFront: false,
      isPlugin: false,
      isDirectApi: true,
      isBot: true,
      rateLimit: 6, // Cloud/Datacenter scraper: 6 req / min
    };
  }

  // 6. Fallback: Untrusted / Direct API script (missing web credentials or direct programmatic callers)
  return {
    clientCategory: 'direct_api',
    isWebFront: false,
    isPlugin: false,
    isDirectApi: true,
    isBot: false,
    rateLimit: 6, // Direct API: 6 req / min (average 1 req / 10s)
  };
}

export interface DualTrackRateLimitResult extends RateLimitResult {
  classification: OriginClassification;
}

/**
 * Checks rate limit using dual-track boundaries:
 * - Official Web Frontend: 30 requests / minute
 * - Direct API / Bot Script: 6 requests / minute
 */
export async function checkDualTrackRateLimit(
  request: Request,
  clientIp: string,
  scope: string = 'playlist',
  sessionSecret: string = '',
): Promise<DualTrackRateLimitResult> {
  const classification = await classifyRequestOrigin(request, sessionSecret);
  const maxRequests = classification.rateLimit;
  const result = checkRateLimit(clientIp, maxRequests, 60, scope);
  return {
    ...result,
    classification,
  };
}

const RATE_LIMIT_SALT = 'playlistout_rl_salt_2026';

/**
 * Extracts client IP using server-derived headers.
 * In Cloudflare production edge, cf-connecting-ip is trusted and unforgeable by the client.
 * X-Forwarded-For is strictly ignored for event security identity to prevent spoofing.
 */
export function getClientIp(request: Request): string {
  const cfIp = request.headers.get('cf-connecting-ip');
  if (cfIp) {
    return cfIp.trim();
  }
  // Local development / automated test fallback only
  return '127.0.0.1';
}

/**
 * Computes a privacy-preserving, one-way SHA-256 hashed rate limit key for D1 storage.
 * Zero raw IP information is stored in D1.
 */
export async function hashRateLimitKey(
  scope: string,
  windowBucket: number,
  clientIp: string,
  hashSalt?: string,
): Promise<string> {
  const salt = hashSalt?.trim() || RATE_LIMIT_SALT;
  const raw = `${scope}:${windowBucket}:${clientIp}:${salt}`;
  const data = new TextEncoder().encode(raw);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  const hex = hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  return `rl_${scope}_${hex.slice(0, 24)}`;
}

/**
 * Checks and increments the in-memory rate limit for a client IP and endpoint scope (Tier 1).
 * @param clientIp Client IP address
 * @param maxRequests Maximum allowed requests in the time window (default: 30)
 * @param windowSeconds Duration of window in seconds (default: 60)
 * @param scope Rate limit scope/endpoint to isolate limits (default: 'default')
 */
export function checkRateLimit(
  clientIp: string,
  maxRequests: number = 30,
  windowSeconds: number = 60,
  scope: string = 'default',
): RateLimitResult {
  cleanupStaleEntries();

  const now = Date.now();
  const windowMs = windowSeconds * 1000;
  const ip = clientIp || 'unknown';
  const key = `${scope}:${ip}`;

  let record = ipStore.get(key);

  if (!record || now >= record.resetTime) {
    record = {
      count: 1,
      resetTime: now + windowMs,
    };
    setIpStoreEntry(key, record);

    return {
      allowed: true,
      limit: maxRequests,
      remaining: maxRequests - 1,
      resetSeconds: windowSeconds,
    };
  }

  record.count += 1;
  const resetSeconds = Math.max(1, Math.ceil((record.resetTime - now) / 1000));

  if (record.count > maxRequests) {
    return {
      allowed: false,
      limit: maxRequests,
      remaining: 0,
      resetSeconds,
    };
  }

  return {
    allowed: true,
    limit: maxRequests,
    remaining: maxRequests - record.count,
    resetSeconds,
  };
}

/**
 * Checks durable abuse control across multiple Worker isolates using D1 (Tier 2).
 * Privacy: Client IP is never stored directly — only an ephemeral salted hash.
 * 
 * SECURITY INVARIANT (Non-amplifying mutation):
 * The database counter is bounded at the SQL engine level:
 * `WHERE count < :limit` ensures that once the limit is reached,
 * subsequent requests cause ZERO row updates, completely eliminating write amplification.
 *
 * If D1 fails, fails closed for telemetry writes (limiterFailed = true) to protect D1.
 */
export async function checkDurableRateLimit(
  db: D1Database | undefined,
  clientIp: string,
  maxRequests: number = 60,
  windowSeconds: number = 60,
  scope: string = 'event',
  ctx?: ExecutionContext,
  hashSalt?: string,
): Promise<RateLimitResult> {
  // 1. In-memory fast burst guard (Tier 1)
  const localCheck = checkRateLimit(clientIp, maxRequests, windowSeconds, scope);
  if (!localCheck.allowed) {
    return localCheck;
  }

  if (!db) {
    return localCheck;
  }

  // 2. Authoritative cross-isolate check in D1 (Tier 2)
  try {
    const nowSec = Math.floor(Date.now() / 1000);
    const windowBucket = Math.floor(nowSec / windowSeconds);
    const resetAt = (windowBucket + 1) * windowSeconds;
    const resetSeconds = Math.max(1, resetAt - nowSec);
    const key = await hashRateLimitKey(scope, windowBucket, clientIp, hashSalt);

    // Atomic bounded upsert:
    // If key does not exist: insert count=1.
    // If key exists and count < maxRequests: increment count by 1.
    // If key exists and count >= maxRequests: DO UPDATE is skipped via WHERE condition.
    // No row is modified, zero disk writes occur, and RETURNING yields 0 rows (null).
    const upsertSql = `
      INSERT INTO security_rate_limits (key, count, reset_at)
      VALUES (?1, 1, ?2)
      ON CONFLICT (key)
      DO UPDATE SET count = count + 1
      WHERE count < ?3
      RETURNING count, reset_at;
    `;

    const row = await db.prepare(upsertSql).bind(key, resetAt, maxRequests).first<{ count: number; reset_at: number }>();

    if (!row) {
      // Counter was already at or above limit. 0 rows modified in D1.
      // Cache this block in local memory store so subsequent requests on this isolate skip D1 entirely
      const ipKey = `${scope}:${clientIp}`;
      setIpStoreEntry(ipKey, {
        count: maxRequests + 1,
        resetTime: resetAt * 1000,
      });

      return {
        allowed: false,
        limit: maxRequests,
        remaining: 0,
        resetSeconds,
      };
    }

    // Periodic cleanup of expired buckets only runs for allowed requests,
    // guaranteeing ZERO D1 writes on 429 rate-limited requests.
    if (Math.random() < 0.05) {
      const pruneSql = `
        DELETE FROM security_rate_limits
        WHERE reset_at < ?1;
      `;
      const prunePromise = db.prepare(pruneSql).bind(nowSec - windowSeconds).run().catch((err) => {
        console.error('Failed to prune security_rate_limits:', err);
      });

      if (ctx && typeof ctx.waitUntil === 'function') {
        ctx.waitUntil(prunePromise);
      } else {
        await prunePromise;
      }
    }

    const count = row.count;

    return {
      allowed: true,
      limit: maxRequests,
      remaining: Math.max(0, maxRequests - count),
      resetSeconds,
    };
  } catch (err: unknown) {
    console.error('Durable rate limit check encountered error:', err);
    // Fail-closed on telemetry writes: skip recording telemetry, return 204 to user
    return {
      allowed: false,
      limit: maxRequests,
      remaining: 0,
      resetSeconds: windowSeconds,
      limiterFailed: true,
    };
  }
}

/**
 * Checks whether a client IP is currently locked out from maintainer auth due to
 * repeated failed attempts (in-memory fast check + D1 cross-isolate check).
 */
export async function isMaintainerAuthLockedOut(
  db: D1Database | undefined,
  clientIp: string,
  maxFailures: number = 10,
  windowSeconds: number = 900,
  hashSalt?: string,
): Promise<{ locked: boolean; resetSeconds: number }> {
  cleanupStaleEntries();

  const now = Date.now();
  const ip = clientIp || 'unknown';
  const memKey = `internal_auth_fail:${ip}`;
  const memRecord = ipStore.get(memKey);
  if (memRecord && now < memRecord.resetTime && memRecord.count >= maxFailures) {
    return {
      locked: true,
      resetSeconds: Math.max(1, Math.ceil((memRecord.resetTime - now) / 1000)),
    };
  }

  if (!db) {
    return { locked: false, resetSeconds: 0 };
  }

  try {
    const nowSec = Math.floor(now / 1000);
    const windowBucket = Math.floor(nowSec / windowSeconds);
    const key = await hashRateLimitKey('internal_auth_fail', windowBucket, ip, hashSalt);
    const stmt = db.prepare(`SELECT count, reset_at FROM security_rate_limits WHERE key = ?1`).bind(key);
    const row =
      typeof (stmt as any).first === 'function'
        ? await stmt.first<{ count?: number; reset_at?: number }>()
        : (await stmt.all<{ count?: number; reset_at?: number }>())?.results?.[0];

    if (
      row &&
      typeof row.count === 'number' &&
      typeof row.reset_at === 'number' &&
      row.count >= maxFailures &&
      row.reset_at > nowSec
    ) {
      setIpStoreEntry(memKey, {
        count: row.count,
        resetTime: row.reset_at * 1000,
      });
      return {
        locked: true,
        resetSeconds: Math.max(1, row.reset_at - nowSec),
      };
    }
  } catch {
    // Fail-open on read error so transient D1 issues do not falsely lock out maintainers
  }

  return { locked: false, resetSeconds: 0 };
}

/**
 * Records a failed maintainer authentication attempt against the durable rate-limit bucket.
 */
export async function recordMaintainerAuthFailure(
  db: D1Database | undefined,
  clientIp: string,
  ctx?: ExecutionContext,
  maxFailures: number = 10,
  windowSeconds: number = 900,
  hashSalt?: string,
): Promise<RateLimitResult> {
  return checkDurableRateLimit(db, clientIp, maxFailures, windowSeconds, 'internal_auth_fail', ctx, hashSalt);
}

/**
 * Helper to reset rate limit store in tests.
 */
export function resetRateLimitStore(): void {
  ipStore.clear();
}

