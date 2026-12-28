import { useRef, useCallback } from 'react';
import type { Playlist } from '../api/types';

export const MAX_CHANNEL_CACHE_ENTRIES = 20;

export interface UseChannelCacheReturn {
  getCachedChannel: (playlistId: string, channel: string) => Playlist | undefined;
  setCachedChannel: (playlist: Playlist) => void;
  clearChannelCache: () => void;
}

export function useChannelCache(
  maxEntries: number = MAX_CHANNEL_CACHE_ENTRIES,
): UseChannelCacheReturn {
  const cacheRef = useRef<Map<string, Playlist>>(new Map());

  const getCachedChannel = useCallback(
    (playlistId: string, channel: string): Playlist | undefined => {
      const key = `${playlistId}:${channel || 'qishui'}`;
      const entry = cacheRef.current.get(key);
      if (entry !== undefined) {
        // Refresh LRU recency
        cacheRef.current.delete(key);
        cacheRef.current.set(key, entry);
      }
      return entry;
    },
    [],
  );

  const setCachedChannel = useCallback(
    (playlist: Playlist) => {
      // Only cache Qishui/Douyin dual-channel playlists to avoid holding large playlists
      // from other platforms in memory unnecessarily.
      if (playlist.platform !== 'qishui') {
        return;
      }
      const key = `${playlist.id}:${playlist.channel || 'qishui'}`;
      const cache = cacheRef.current;
      if (cache.has(key)) {
        cache.delete(key);
      } else if (cache.size >= maxEntries) {
        const oldestKey = cache.keys().next().value;
        if (oldestKey !== undefined) {
          cache.delete(oldestKey);
        }
      }
      cache.set(key, playlist);
    },
    [maxEntries],
  );

  const clearChannelCache = useCallback(() => {
    cacheRef.current.clear();
  }, []);

  return {
    getCachedChannel,
    setCachedChannel,
    clearChannelCache,
  };
}
