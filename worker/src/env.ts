export interface Env {
  ENVIRONMENT?: string;
  DB?: D1Database;
  INSIGHTS_ADMIN_TOKEN?: string;
  DASHBOARD_PASSWORD?: string;
  SESSION_SIGNING_SECRET?: string;
  BATCH_TICKET_SECRET?: string;
  ANALYTICS_HASH_SALT?: string;
  SPOTIFY_PLAYLIST_HASH?: string;
}

/** Returns the secret used to sign ephemeral web session tokens (falls back to admin token for compatibility). */
export function getSessionSigningSecret(
  env: Pick<Env, 'SESSION_SIGNING_SECRET' | 'INSIGHTS_ADMIN_TOKEN'>,
): string {
  return env.SESSION_SIGNING_SECRET?.trim() || env.INSIGHTS_ADMIN_TOKEN?.trim() || '';
}

/** Returns the secret used to sign scoped batch tickets (falls back to admin token for compatibility). */
export function getBatchTicketSecret(
  env: Pick<Env, 'BATCH_TICKET_SECRET' | 'INSIGHTS_ADMIN_TOKEN'>,
): string {
  return env.BATCH_TICKET_SECRET?.trim() || env.INSIGHTS_ADMIN_TOKEN?.trim() || '';
}

/** Returns the configured analytics hash salt when provided via Worker secrets. */
export function getAnalyticsHashSalt(
  env: Pick<Env, 'ANALYTICS_HASH_SALT'>,
): string | undefined {
  return env.ANALYTICS_HASH_SALT?.trim() || undefined;
}

/** Returns an optional 64-char hex override for Spotify Pathfinder persistedQuery sha256Hash. */
export function getSpotifyPlaylistHash(
  env: Pick<Env, 'SPOTIFY_PLAYLIST_HASH'>,
): string | undefined {
  const hash = env.SPOTIFY_PLAYLIST_HASH?.trim();
  return hash && /^[a-f0-9]{64}$/i.test(hash) ? hash : undefined;
}
