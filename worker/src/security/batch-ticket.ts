/**
 * PlaylistOut Scoped Batch Ticket (Batch Session Attestation)
 * ============================================================
 * Provides cryptographically signed, edge-stateless, scoped rate-limit exemption
 * for batch export workflows (e.g. exporting 50 user playlists in sequence).
 *
 * Security & Anti-Abuse Guarantees:
 * 1. Closed-Set Resource Whitelist: Bound to the exact playlist IDs returned in user query.
 * 2. IP Hash Fingerprint: Bound to the client IP to prevent ticket stealing or proxy abuse.
 * 3. Tight TTL: Auto-expires in 90-300 seconds based on batch size.
 * 4. Web Crypto HMAC-SHA256: 100% stateless verification across 300+ Cloudflare edge PoPs in <0.2ms CPU.
 */

import { constantTimeCompare } from '../auth';
import { extractCleanUrlOrInput } from '../utils/clean-url';
import { providerRegistry } from '../providers';

export const BATCH_TICKET_PREFIX = 'b1';
export const DEFAULT_BATCH_SALT = 'playlistout_batch_ticket_2026';
export const MAX_BATCH_TICKET_IDS = 60;

export interface BatchTicketTarget {
  platform: string;
  canonicalId: string;
}

export interface BatchTicketClaims {
  v: 1;
  sub: 'batch';
  ipHash: string;
  plt: string;
  ids: string[];
  iat: number;
  exp: number;
  delay?: number;
}

export interface GenerateBatchTicketOptions {
  clientIp: string;
  platform: string;
  playlistIds: string[];
  secret?: string;
  ttlSeconds?: number;
  delayMs?: number;
}

export interface VerifyBatchTicketResult {
  valid: boolean;
  claims?: BatchTicketClaims;
  reason?:
    | 'INVALID_FORMAT'
    | 'INVALID_SIGNATURE'
    | 'INVALID_PAYLOAD'
    | 'EXPIRED'
    | 'FUTURE_TIMESTAMP'
    | 'IP_MISMATCH'
    | 'PLATFORM_MISMATCH'
    | 'RESOURCE_NOT_IN_TICKET';
}

/**
 * Base64URL string encoder (RFC 4648 §5, standard Web Crypto safe)
 */
function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/**
 * Base64URL string decoder
 */
function fromBase64Url(base64url: string): string {
  let base64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
  while (base64.length % 4) {
    base64 += '=';
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

/**
 * Computes salted client IP hash for ticket binding.
 * Never stores or exposes raw client IP in tickets.
 */
export async function hashClientIpForTicket(clientIp: string, secret: string = ''): Promise<string> {
  const salt = secret || DEFAULT_BATCH_SALT;
  const raw = `batch_ip:${clientIp.trim()}:${salt}`;
  const data = new TextEncoder().encode(raw);
  const hashBuf = await crypto.subtle.digest('SHA-256', data);
  const hashHex = Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return hashHex.slice(0, 16);
}

/**
 * Signs data using HMAC-SHA256 via Web Crypto API.
 */
async function signHmacSha256(data: string, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const keyMaterial = enc.encode(secret || DEFAULT_BATCH_SALT);
  const key = await crypto.subtle.importKey(
    'raw',
    keyMaterial,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sigBuf = await crypto.subtle.sign('HMAC', key, enc.encode(data));
  return Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Resolves raw user playlist input into an exact (platform, canonicalId) target
 * without performing network I/O. Short links are strictly rejected (return null)
 * because their true target cannot be attested prior to upstream redirection.
 */
export function resolveBatchTicketTarget(
  rawInput: string | null | undefined,
  platformParam?: string | null,
): BatchTicketTarget | null {
  if (!rawInput || typeof rawInput !== 'string') {
    return null;
  }

  const cleaned = extractCleanUrlOrInput(rawInput).trim();
  if (!cleaned) {
    return null;
  }

  // Short links must never bypass standard rate limits via batch tickets
  if (providerRegistry.resolveShortLink(cleaned)) {
    return null;
  }

  const normalizedPlatformParam = platformParam?.trim().toLowerCase();
  const hasExplicitPlatform = Boolean(normalizedPlatformParam && normalizedPlatformParam !== 'auto');

  if (/^\d{1,20}$/.test(cleaned)) {
    if (hasExplicitPlatform) {
      const explicitProvider = providerRegistry.get(normalizedPlatformParam!);
      if (!explicitProvider) return null;
      const canonicalId = explicitProvider.extractPlaylistId(cleaned);
      return canonicalId ? { platform: explicitProvider.meta.id, canonicalId } : null;
    }

    if (cleaned.length >= 19) {
      return { platform: 'qishui', canonicalId: cleaned };
    }
    if (cleaned.length >= 5) {
      return { platform: 'qqmusic', canonicalId: cleaned };
    }
    return null;
  }

  const matchedProvider = providerRegistry.resolveByInput(cleaned);
  if (!matchedProvider) {
    return null;
  }

  if (matchedProvider.isShortLink?.(cleaned)) {
    return null;
  }

  if (hasExplicitPlatform && matchedProvider.meta.id !== normalizedPlatformParam) {
    return null;
  }

  const canonicalId = matchedProvider.extractPlaylistId(cleaned);
  if (!canonicalId) {
    return null;
  }

  return {
    platform: matchedProvider.meta.id,
    canonicalId,
  };
}

/**
 * Generates a signed Batch Ticket for user playlist batch export.
 */
export async function generateBatchTicket(options: GenerateBatchTicketOptions): Promise<string> {
  const { clientIp, platform, playlistIds, secret = '', ttlSeconds, delayMs = 450 } = options;

  // Cap allowed IDs to MAX_BATCH_TICKET_IDS (60)
  const boundedIds = playlistIds.slice(0, MAX_BATCH_TICKET_IDS).filter((id): id is string => typeof id === 'string' && id.trim().length > 0);

  const now = Date.now();
  // Dynamic TTL: 2s per playlist + 60s base buffer, bounded between 90s and 300s
  const computedTtl = ttlSeconds ?? Math.max(90, Math.min(300, boundedIds.length * 2 + 60));
  const exp = now + computedTtl * 1000;

  const ipHash = await hashClientIpForTicket(clientIp, secret);

  const claims: BatchTicketClaims = {
    v: 1,
    sub: 'batch',
    ipHash,
    plt: platform,
    ids: boundedIds,
    iat: now,
    exp,
    delay: delayMs,
  };

  const payloadJson = JSON.stringify(claims);
  const payloadB64 = toBase64Url(payloadJson);
  const sigHex = await signHmacSha256(payloadB64, secret);

  return `${BATCH_TICKET_PREFIX}.${payloadB64}.${sigHex}`;
}

/**
 * Verifies a Batch Ticket against the incoming request context.
 * Performs constant-time signature verification, clock skew tolerance,
 * client IP hash validation, and closed-set resource whitelist checking.
 */
export async function verifyBatchTicket(
  ticket: string | null | undefined,
  clientIp: string,
  target: BatchTicketTarget | null | undefined,
  secret: string = '',
): Promise<VerifyBatchTicketResult> {
  if (!ticket || typeof ticket !== 'string') {
    return { valid: false, reason: 'INVALID_FORMAT' };
  }

  const parts = ticket.split('.');
  if (parts.length !== 3 || parts[0] !== BATCH_TICKET_PREFIX) {
    return { valid: false, reason: 'INVALID_FORMAT' };
  }

  const [, payloadB64, providedSigHex] = parts;

  // 1. Verify HMAC-SHA256 signature using constant-time comparison
  const expectedSigHex = await signHmacSha256(payloadB64, secret);
  const isSigValid = await constantTimeCompare(providedSigHex, expectedSigHex);
  if (!isSigValid) {
    return { valid: false, reason: 'INVALID_SIGNATURE' };
  }

  // 2. Decode claims payload
  let claims: BatchTicketClaims;
  try {
    claims = JSON.parse(fromBase64Url(payloadB64));
  } catch {
    return { valid: false, reason: 'INVALID_PAYLOAD' };
  }

  if (
    claims.v !== 1 ||
    claims.sub !== 'batch' ||
    typeof claims.plt !== 'string' ||
    !claims.plt ||
    !Array.isArray(claims.ids)
  ) {
    return { valid: false, reason: 'INVALID_PAYLOAD' };
  }

  // 3. Verify timestamp & expiration (with 5000ms clock skew tolerance)
  const now = Date.now();
  if (now > claims.exp + 5000) {
    return { valid: false, claims, reason: 'EXPIRED' };
  }
  if (claims.iat - now > 5000) {
    return { valid: false, claims, reason: 'FUTURE_TIMESTAMP' };
  }

  // 4. Verify client IP hash match (prevents ticket sharing/proxying)
  const expectedIpHash = await hashClientIpForTicket(clientIp, secret);
  const isIpMatch = await constantTimeCompare(claims.ipHash, expectedIpHash);
  if (!isIpMatch) {
    return { valid: false, claims, reason: 'IP_MISMATCH' };
  }

  // 5. Verify exact resolved platform and exact canonical playlist ID closure
  if (!target || !target.platform || !target.canonicalId) {
    return { valid: false, claims, reason: 'RESOURCE_NOT_IN_TICKET' };
  }
  if (claims.plt !== target.platform) {
    return { valid: false, claims, reason: 'PLATFORM_MISMATCH' };
  }
  if (!claims.ids.includes(target.canonicalId)) {
    return { valid: false, claims, reason: 'RESOURCE_NOT_IN_TICKET' };
  }

  return { valid: true, claims };
}
