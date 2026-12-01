/**
 * Single source of truth for all supported music platforms in PlaylistOut Web.
 * Must stay manually aligned with `worker/src/providers/platforms.ts`
 * (web code must never import worker code directly).
 */
export const PLATFORM_IDS = [
  'qqmusic',
  'netease',
  'kugou',
  'qishui',
  'kuwo',
  'migu',
  'spotify',
  'applemusic',
  'ytmusic',
] as const;

export type PlatformId = (typeof PLATFORM_IDS)[number];

export function isSupportedPlatform(value: unknown): value is PlatformId {
  return typeof value === 'string' && (PLATFORM_IDS as readonly string[]).includes(value);
}

/**
 * Platforms that currently support fetching a user's public playlists.
 */
export const USER_PLAYLIST_PLATFORM_IDS = ['qqmusic', 'netease', 'kugou'] as const;

export type UserPlaylistPlatformId = (typeof USER_PLAYLIST_PLATFORM_IDS)[number];

export function isUserPlaylistPlatform(value: unknown): value is UserPlaylistPlatformId {
  return typeof value === 'string' && (USER_PLAYLIST_PLATFORM_IDS as readonly string[]).includes(value);
}
