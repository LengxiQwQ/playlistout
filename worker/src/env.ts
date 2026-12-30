export interface Env {
  ENVIRONMENT?: string;
  DB?: D1Database;
  INSIGHTS_ADMIN_TOKEN?: string;
  DASHBOARD_PASSWORD?: string;
  SESSION_SIGNING_SECRET?: string;
  BATCH_TICKET_SECRET?: string;
  ANALYTICS_HASH_SALT?: string;
  SPOTIFY_PLAYLIST_HASH?: string;
  VPS_HUB_URL?: string;
  VPS_HUB_SECRET?: string;
}

export interface VpsHubConfig {
  url: string;
  secret: string;
}

/**
 * Returns the configured VPS Hub endpoint and shared secret when both are set.
 * When present, analytics/stats D1 calls and upstream wind-control fallbacks
 * are routed to the self-hosted VPS Hub instead of Cloudflare D1.
 */
export function getVpsHubConfig(
  env: Pick<Env, 'VPS_HUB_URL' | 'VPS_HUB_SECRET'> | undefined,
): VpsHubConfig | null {
  const rawUrl = env?.VPS_HUB_URL?.trim().replace(/\/+$/, '');
  const secret = env?.VPS_HUB_SECRET?.trim();
  if (!rawUrl || !secret) return null;
  if (!/^https?:\/\/.+/i.test(rawUrl)) return null;
  return { url: rawUrl, secret };
}

/**
 * Returns the secret used to sign ephemeral web session tokens.
 * Uses a domain-separated derivation if falling back to INSIGHTS_ADMIN_TOKEN
 * so the raw admin credential is never directly reused as an HMAC/hash key.
 */
export function getSessionSigningSecret(
  env: Pick<Env, 'SESSION_SIGNING_SECRET' | 'INSIGHTS_ADMIN_TOKEN'>,
): string {
  const dedicated = env.SESSION_SIGNING_SECRET?.trim();
  if (dedicated) return dedicated;
  const admin = env.INSIGHTS_ADMIN_TOKEN?.trim();
  return admin ? `session_v1:${admin}` : '';
}

/**
 * Returns the secret used to sign scoped batch tickets.
 * Uses a domain-separated derivation if falling back to INSIGHTS_ADMIN_TOKEN
 * so the raw admin credential is never directly reused across security domains.
 */
export function getBatchTicketSecret(
  env: Pick<Env, 'BATCH_TICKET_SECRET' | 'INSIGHTS_ADMIN_TOKEN'>,
): string {
  const dedicated = env.BATCH_TICKET_SECRET?.trim();
  if (dedicated) return dedicated;
  const admin = env.INSIGHTS_ADMIN_TOKEN?.trim();
  return admin ? `batch_ticket_v1:${admin}` : '';
}

/**
 * Returns the configured analytics hash salt when provided via Worker secrets,
 * or a domain-separated fallback derived from INSIGHTS_ADMIN_TOKEN to avoid
 * relying on a public hardcoded salt in production.
 */
export function getAnalyticsHashSalt(
  env: Pick<Env, 'ANALYTICS_HASH_SALT' | 'INSIGHTS_ADMIN_TOKEN'>,
): string | undefined {
  const dedicated = env.ANALYTICS_HASH_SALT?.trim();
  if (dedicated) return dedicated;
  const admin = env.INSIGHTS_ADMIN_TOKEN?.trim();
  return admin ? `analytics_hash_v1:${admin}` : undefined;
}

/** Returns an optional 64-char hex override for Spotify Pathfinder persistedQuery sha256Hash. */
export function getSpotifyPlaylistHash(
  env: Pick<Env, 'SPOTIFY_PLAYLIST_HASH'>,
): string | undefined {
  const hash = env.SPOTIFY_PLAYLIST_HASH?.trim();
  return hash && /^[a-f0-9]{64}$/i.test(hash) ? hash : undefined;
}
