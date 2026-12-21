/**
 * PlaylistOut Normalized Data Contract
 * Defined in docs/PROJECT-CONSTITUTION.md Section 6
 */

export type TrackAvailability = 'playable' | 'unplayable' | 'geo_blocked' | 'vip' | 'paid' | 'unknown';

export interface YoutubeTrackMeta {
  videoId: string;
  videoUrl: string;
  musicUrl: string;
  videoType?: string;
  isExplicit?: boolean;
  channelId?: string;
  channelUrl?: string;
  setVideoId?: string;
}

export interface Track {
  appleStorefront?: { title: string; artist: string; album?: string };
  index: number;
  title: string;
  artist: string;
  album?: string;
  id?: string;
  isrc?: string;
  durationMs?: number;
  releaseDate?: string;
  trackNumber?: number;
  discNumber?: number;
  sourceUrl?: string;
  playbackUrl?: string;
  coverUrl?: string;
  isOriginalSound?: boolean;
  isVip?: boolean;
  isAvailable?: boolean;
  status?: TrackAvailability;
  statusText?: string;
  maxQuality?: string;
  mvId?: string;
  mvUrl?: string;
  youtube?: YoutubeTrackMeta;
}

export type PlaylistRetrievalMode = 'full' | 'partial' | 'preview';

export type PlaylistRetrievalReason =
  | 'auth_required'
  | 'auth_invalid'
  | 'owner_unconfirmed'
  | 'owner_mismatch'
  | 'identity_unresolved'
  | 'upstream_unavailable'
  | 'platform_preview'
  | 'tracks_omitted'
  | 'pagination_incomplete'
  | 'count_drift';

export interface PlaylistRetrievalInfo {
  mode: PlaylistRetrievalMode;
  reason?: PlaylistRetrievalReason;
  message?: string;
  expectedCount?: number;
  retrievedCount?: number;
  skippedCount?: number;
}

export type PlaylistChannel = 'qishui' | 'douyin';

export interface YoutubePlaylistMeta {
  playlistId: string;
  channelId?: string;
  channelUrl?: string;
  privacy?: 'PUBLIC' | 'UNLISTED';
}

export interface Playlist {
  platform: string;
  id: string;
  name: string;
  creator?: string;
  coverUrl?: string;
  trackCount: number;
  tracks: Track[];
  // Enriched metadata fields
  createTime?: number;
  updateTime?: number;
  description?: string;
  tags?: string[];
  playCount?: number;
  sourceUrl?: string;
  retrieval?: PlaylistRetrievalInfo;
  channel?: PlaylistChannel;
  availableChannels?: PlaylistChannel[];
  youtube?: YoutubePlaylistMeta;
}

export interface UserPlaylistSummary {
  id: string;
  name: string;
  coverUrl?: string;
  trackCount: number;
  listenNum?: number;
  sourceUrl: string;
}

export interface UserPlaylistsData {
  platform: string;
  userId: string;
  nickname: string;
  total: number;
  playlists: UserPlaylistSummary[];
  batchTicket?: string;
  batchCooldownSeconds?: number;
}

export type ApiErrorCode =
  | 'INVALID_INPUT'
  | 'UNSUPPORTED_URL'
  | 'UNSUPPORTED_PLATFORM'
  | 'PLAYLIST_NOT_FOUND'
  | 'USER_NOT_FOUND'
  | 'UPSTREAM_ERROR'
  | 'UPSTREAM_TIMEOUT'
  | 'INCOMPLETE_PLAYLIST'
  | 'PARSE_ERROR'
  | 'METHOD_NOT_ALLOWED'
  | 'FORBIDDEN'
  | 'RATE_LIMITED'
  | 'INTERNAL_ERROR'
  | 'AMBIGUOUS_INPUT';


export interface ApiError {
  code: ApiErrorCode | string;
  message: string;
  retryAfter?: number;
  details?: unknown;
}

export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
}

export interface ApiErrorResponse {
  success: false;
  error: ApiError;
}

export type ApiResponse<T = unknown> = ApiSuccessResponse<T> | ApiErrorResponse;

