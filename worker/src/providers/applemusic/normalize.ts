import type { Track } from '../../models/playlist';

export function formatAppleArtworkUrl(url?: string, size = 600): string | undefined {
  if (!url || typeof url !== 'string') return undefined;
  const dim = String(size);
  return url
    .replace('{w}', dim)
    .replace('{h}', dim)
    .replace('{c}', 'bb')
    .replace('{f}', 'jpg');
}

export function normalizeAppleTrack(t: any, index: number): Track | null {
  const a = t?.attributes;
  const supportedType = t?.type === 'songs' || t?.type === 'music-videos';
  if (!supportedType || !a?.name || !a.artistName || !t.id) return null;
  return {
    index, id: t.id, title: a.name, artist: a.artistName, album: a.albumName,
    isrc: a.isrc, durationMs: a.durationInMillis, releaseDate: a.releaseDate,
    trackNumber: a.trackNumber, discNumber: a.discNumber, sourceUrl: a.url,
    coverUrl: formatAppleArtworkUrl(a.artwork?.url, 600),
    status: 'unknown', statusText: '未知',
  };
}
