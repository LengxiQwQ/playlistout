import { ProviderError, type Track } from '../../models/playlist';

const MAX_DURATION_DELTA_MS = 3000;

function matchesDuration(source: number | undefined, candidate: number): boolean {
  return typeof source === 'number' && source > 0 && Number.isFinite(candidate) && candidate > 0 &&
    Math.abs(source - candidate) <= MAX_DURATION_DELTA_MS;
}

export interface AppleSong {
  id: string;
  locale: string;
  artists: string[];
}

interface CatalogSong {
  id: string;
  attributes: {
    audioLocale: string;
    isrc: string;
    durationInMillis: number;
    name?: string;
    artistName?: string;
    albumName?: string;
  };
  relationships?: { artists?: { data?: Array<{ id: string; attributes?: { name?: string } }> } };
}

interface CatalogResponse {
  data: CatalogSong[];
  meta?: { filters?: { equivalents?: Record<string, { id: string }[]> } };
}

export function songInfo(song: CatalogSong): AppleSong {
  const artists = song?.relationships?.artists?.data;
  return { id: song?.id, locale: song?.attributes?.audioLocale,
    artists: Array.isArray(artists) ? artists.map(art => art?.id) : [] };
}

const regions: Record<string, string> = {
  ja: 'jp', ko: 'kr', en: 'us', fr: 'fr', de: 'de', it: 'it', es: 'es',
  pt: 'br', th: 'th', vi: 'vn', id: 'id', hi: 'in', tr: 'tr', pl: 'pl',
  nl: 'nl', sv: 'se', ru: 'ru', ar: 'sa', uk: 'ua', ms: 'my', fi: 'fi',
};

function target(country: string, locale: string) {
  const lang = locale.toLowerCase().split('-')[0];
  const region = lang === 'zh' || lang === 'yue'
    ? (/hant|tw|hk|mo|yue/i.test(locale) ? 'tw' : 'cn')
    : regions[lang];
  if (typeof region !== 'string' || region === country) return;
  // Preserve the exact release when the source catalog offers English.
  if (lang === 'en' && ['cn','tw','hk','kr','jp'].includes(country)) {
    return country + ':' + (country === 'jp' ? 'en-US' : 'en-GB');
  }
  return region + ':';
}

export async function enrichAppleNames(
  country: string, tracks: Track[], songs: Map<string, AppleSong>,
  fetchBatch: (url: string) => Promise<CatalogResponse | undefined>,
) {
  const groups = new Map<string, string[]>();
  for (const {id,locale} of songs.values()) {
    if (typeof locale !== 'string' || !/^\d+$/.test(id)) continue;
    const key = target(country, locale);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(id);
  }
  const candidates = new Map<string, CatalogSong>();
  // Only keep catalog fields, never the artwork/preview payloads of an entire playlist.
  batches: for (const [key, ids] of groups) {
    const [region, language] = key.split(':');
    for (let i = 0; i < ids.length; i += 300) {
      const batch = ids.slice(i, i + 300);
      const query = language ? 'l=' + language + '&ids=' : 'filter[equivalents]=';
      try {
        const response = await fetchBatch('https://amp-api.music.apple.com/v1/catalog/' + region +
          '/songs?' + query + batch.join(',') +
          '&include=artists&fields[artists]=name&fields[songs]=name,artistName,albumName,audioLocale,isrc,durationInMillis');
        if (!response) break batches;
        const byId = new Map(response.data.map(s => [s.id, s]));
        for (const id of batch) {
          const mapped = response.meta?.filters?.equivalents?.[id];
          const song = byId.get(id) ?? (mapped?.length === 1 ? byId.get(mapped[0]?.id) : undefined);
          if (song?.attributes) candidates.set(id, song);
        }
      } catch (error) {
        // A catalog-specific error must not prevent other languages from resolving.
        if (error instanceof ProviderError && ['RATE_LIMITED', 'UPSTREAM_TIMEOUT'].includes(error.code)) break batches;
      }
    }
  }

  const aliases = new Map<string, Map<string, Set<string>>>();
  const accepted = new Map<Track, CatalogSong>();
  for (const track of tracks) {
    const id = track.id!;
    const source = songs.get(id);
    const song = candidates.get(id);
    if (!source || !song) continue;
    const info = songInfo(song);
    const a = song.attributes;
    if (typeof info.locale !== 'string' || source.locale !== info.locale || !track.isrc || track.isrc !== a.isrc ||
        !matchesDuration(track.durationMs, a.durationInMillis) ||
        !source.artists.length || source.artists.length !== info.artists.length ||
        source.artists.some((val,i) => !val || val !== info.artists[i])) continue;
    accepted.set(track, song);
    if (id !== song.id || !/^ja\b/.test(info.locale)) continue;
    for (const artist of song.relationships?.artists?.data ?? []) {
      const name = artist.attributes?.name;
      if (typeof name !== 'string' || !/[ぁ-ヿ]/.test(name)) continue;
      if (!aliases.has(artist.id)) aliases.set(artist.id, new Map());
      const names = aliases.get(artist.id)!;
      if (!names.has(name)) names.set(name, new Set());
      names.get(name)!.add(id);
    }
  }

  for (const track of tracks) {
    const id = track.id!;
    const song = accepted.get(track);
    if (!song) continue;
    const a = song.attributes;
    const before = { title: track.title, artist: track.artist, album: track.album };
    // "Live Together" is a title. "(Live)" is a version.
    const version = /\b(original ver|live|remix|cover|remaster(?:ed)?|acoustic|instrumental|karaoke)\b/g;
    const suffix = track.title.toLowerCase().match(/(?:[(\[（]| - ).*$/)?.[0];
    const markers = suffix?.match(version) ?? [];
    const title = a.name;
    if (typeof title === 'string' && title.trim() &&
        markers.every(m => title.toLowerCase().includes(m))) track.title = title;
    if (typeof a.artistName === 'string' && a.artistName.trim()) track.artist = a.artistName;
    if (song.id === id && typeof a.albumName === 'string' && a.albumName.trim()) track.album = a.albumName;
    // Only substitute an unambiguous credited artist, supported by two distinct tracks.
    if (/^en\b/.test(a.audioLocale)) {
      for (const artist of song.relationships?.artists?.data ?? []) {
        const names = aliases.get(artist.id);
        const current = artist.attributes?.name;
        if (names?.size !== 1 || typeof current !== 'string' || !/^[a-z0-9 .-]+$/i.test(current)) continue;
        const [name, evidence] = [...names][0];
        if (evidence.size >= 2) track.artist = track.artist.split(/(, | & )/).map(v => v === current ? name : v).join('');
      }
    }
    if (track.title !== before.title || track.artist !== before.artist || track.album !== before.album) {
      track.appleStorefront = before;
    }
  }
}
