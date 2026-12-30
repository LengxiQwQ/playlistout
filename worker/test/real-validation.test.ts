import { describe, it, expect } from 'vitest';
import type { Playlist } from '../src/models/playlist';
import { ProviderError } from '../src/models/playlist';
import { qqMusicProvider } from '../src/providers/qqmusic';
import { neteaseProvider } from '../src/providers/netease';
import { kugouProvider } from '../src/providers/kugou';
import { qishuiProvider } from '../src/providers/qishui';
import { kuwoProvider } from '../src/providers/kuwo';
import { miguProvider } from '../src/providers/migu';
import { spotifyProvider } from '../src/providers/spotify';
import { appleMusicProvider } from '../src/providers/applemusic';
import { ytmusicProvider } from '../src/providers/ytmusic';

const TRANSIENT_ERROR_CODES = new Set(['UPSTREAM_ERROR', 'UPSTREAM_TIMEOUT', 'RATE_LIMITED']);

function isTransientLiveError(err: unknown): boolean {
  if (err instanceof ProviderError) {
    return TRANSIENT_ERROR_CODES.has(err.code) || err.statusCode >= 500 || err.statusCode === 429;
  }
  const msg = err instanceof Error ? err.message : String(err);
  return /fetch failed|ECONNRESET|ETIMEDOUT|timeout|network|socket|502|503|504|429/i.test(msg);
}

/**
 * Retries transient cross-region network hiccups with stepped backoff while immediately
 * surfacing deterministic logic/contract errors (400/404/validation failures).
 */
async function runLiveWithBackoff<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  const backoffMs = [2500, 5000, 8000];
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt === maxRetries || !isTransientLiveError(err)) {
        throw err;
      }
      const waitMs = backoffMs[attempt] ?? 5000 * (attempt + 1);
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }
  throw lastError;
}

/**
 * Verifies playlist integrity aligned with Constitution §13:
 * - Always requires non-empty tracks, trackCount >= tracks.length, and sequential 1..N indices.
 * - Requires exact tracks.length === trackCount when retrieval mode is full/omitted.
 * - Accepts transparent partial retrieval when upstream omits/drops tracks while still
 *   enforcing a strong lower bound on retrieved track count.
 */
function assertLivePlaylistIntegrity(
  playlist: Playlist,
  options: {
    platform: string;
    id: string;
    minTracks: number;
    sampleCheckCount?: number;
    requireNonEmptyArtist?: boolean;
  },
) {
  const { platform, id, minTracks, sampleCheckCount = 20, requireNonEmptyArtist = false } = options;

  expect(playlist.platform).toBe(platform);
  expect(playlist.id).toBe(id);
  expect(playlist.name).toBeTruthy();
  expect(playlist.trackCount).toBeGreaterThanOrEqual(minTracks);
  expect(playlist.tracks.length).toBeGreaterThanOrEqual(minTracks);
  expect(playlist.tracks.length).toBeLessThanOrEqual(playlist.trackCount);

  if (playlist.retrieval?.mode === 'partial') {
    expect(playlist.retrieval.retrievedCount).toBe(playlist.tracks.length);
    if (playlist.retrieval.expectedCount !== undefined) {
      expect(playlist.retrieval.expectedCount).toBe(playlist.trackCount);
    }
  } else if (playlist.retrieval?.mode !== 'preview') {
    expect(playlist.tracks).toHaveLength(playlist.trackCount);
  }

  const checkSlice =
    sampleCheckCount === Infinity ? playlist.tracks : playlist.tracks.slice(0, sampleCheckCount);
  checkSlice.forEach((track, i) => {
    expect(track.index).toBe(i + 1);
    expect(track.title.length).toBeGreaterThan(0);
    expect(typeof track.artist).toBe('string');
    if (requireNonEmptyArtist) {
      expect(track.artist.length).toBeGreaterThan(0);
    }
  });

  const last = playlist.tracks[playlist.tracks.length - 1];
  expect(last.index).toBe(playlist.tracks.length);
  expect(last.title.length).toBeGreaterThan(0);
}

// Real-source validation timeout is set to 90s per test to allow real network round-trips + stepped backoff retries
describe('Real Public QQ Music Playlist Live Validation', { timeout: 90000 }, () => {
  it('validates small public playlist (ID: 9547521556)', async () => {
    const playlist = await runLiveWithBackoff(() =>
      qqMusicProvider.parse('https://y.qq.com/n/ryqq/playlist/9547521556'),
    );

    assertLivePlaylistIntegrity(playlist, {
      platform: 'qqmusic',
      id: '9547521556',
      minTracks: 35,
      sampleCheckCount: Infinity,
      requireNonEmptyArtist: true,
    });

    // Check multi-artist presence
    const multiArtistSongs = playlist.tracks.filter((t) => t.artist.includes(', '));
    expect(multiArtistSongs.length).toBeGreaterThan(0);
  });

  it('validates medium public playlist (ID: 8079931214 - Jay Chou)', async () => {
    const playlist = await runLiveWithBackoff(() => qqMusicProvider.parse('8079931214'));

    assertLivePlaylistIntegrity(playlist, {
      platform: 'qqmusic',
      id: '8079931214',
      minTracks: 140,
      requireNonEmptyArtist: true,
    });
    expect(playlist.tracks.some((t) => t.artist.includes('周杰伦'))).toBe(true);
  });

  it('validates Unicode & multi-artist public playlist (ID: 7684752768 - Japan & Korea)', async () => {
    const playlist = await runLiveWithBackoff(() =>
      qqMusicProvider.parse('https://y.qq.com/n/ryqq/playlist/7684752768'),
    );

    assertLivePlaylistIntegrity(playlist, {
      platform: 'qqmusic',
      id: '7684752768',
      minTracks: 200,
    });

    // Check Unicode characters in track titles and artists
    const koreanOrJapaneseTracks = playlist.tracks.filter(
      (t) =>
        /[\uac00-\ud7af\u3040-\u30ff]/.test(t.title) ||
        /[\uac00-\ud7af\u3040-\u30ff]/.test(t.artist),
    );
    expect(koreanOrJapaneseTracks.length).toBeGreaterThan(0);
  });

  it('validates large public playlist (ID: 9044196528 - Folk & Pop)', async () => {
    const playlist = await runLiveWithBackoff(() =>
      qqMusicProvider.parse('https://y.qq.com/n/ryqq/playlist/9044196528'),
    );

    assertLivePlaylistIntegrity(playlist, {
      platform: 'qqmusic',
      id: '9044196528',
      minTracks: 600,
      requireNonEmptyArtist: true,
    });
    expect(playlist.creator).toBeTruthy();
  });

  it('validates 1000-song large playlist (ID: 4177812546)', async () => {
    const playlist = await runLiveWithBackoff(() => qqMusicProvider.parse('4177812546'));

    assertLivePlaylistIntegrity(playlist, {
      platform: 'qqmusic',
      id: '4177812546',
      minTracks: 900,
    });
  });

  it('validates >1000 multi-page live public playlist (ID: 7729596131)', async () => {
    const playlist = await runLiveWithBackoff(() =>
      qqMusicProvider.parse('https://y.qq.com/n/ryqq/playlist/7729596131'),
    );

    assertLivePlaylistIntegrity(playlist, {
      platform: 'qqmusic',
      id: '7729596131',
      minTracks: 1150,
      sampleCheckCount: Infinity,
    });

    // Verify continuous 1-based ordering across page boundary (page 1: 1..1000, page 2: 1001..)
    expect(playlist.tracks[999].index).toBe(1000);
    expect(playlist.tracks[999].title).toBeTruthy();
    expect(playlist.tracks[1000].index).toBe(1001);
    expect(playlist.tracks[1000].title).toBeTruthy();
  });

  it('fails with PLAYLIST_NOT_FOUND on non-existent playlist ID', async () => {
    const caught = await runLiveWithBackoff(async () => {
      try {
        await qqMusicProvider.parse('999999999999999');
        return null;
      } catch (err) {
        if (isTransientLiveError(err)) {
          throw err;
        }
        return err;
      }
    });
    expect(caught).toBeInstanceOf(ProviderError);
    expect((caught as ProviderError).code).toBe('PLAYLIST_NOT_FOUND');
  });
});

describe('Real Public NetEase Playlist Live Validation', { timeout: 90000 }, () => {
  it('validates public chart playlist (ID: 3778678 - 热歌榜)', async () => {
    const playlist = await runLiveWithBackoff(() => neteaseProvider.parse('3778678'));

    expect(playlist.name).toContain('热歌榜');
    assertLivePlaylistIntegrity(playlist, {
      platform: 'netease',
      id: '3778678',
      minTracks: 100,
      sampleCheckCount: Infinity,
      requireNonEmptyArtist: true,
    });

    // Verify timestamp normalization: createTime and updateTime should be seconds (< 1e11), not ms
    if (playlist.createTime) {
      expect(playlist.createTime).toBeLessThan(1e11);
      expect(playlist.createTime).toBeGreaterThan(0);
    }
    if (playlist.updateTime) {
      expect(playlist.updateTime).toBeLessThan(1e11);
      expect(playlist.updateTime).toBeGreaterThan(0);
    }
  });

  it('validates public playlist via full URL (ID: 3779629 - 新歌榜)', async () => {
    const playlist = await runLiveWithBackoff(() =>
      neteaseProvider.parse('https://music.163.com/#/playlist?id=3779629'),
    );

    expect(playlist.name).toContain('新歌榜');
    assertLivePlaylistIntegrity(playlist, {
      platform: 'netease',
      id: '3779629',
      minTracks: 50,
      requireNonEmptyArtist: true,
    });
  });
});

describe('Real Public Kugou Playlist Live Validation', { timeout: 90000 }, () => {
  it('validates public special playlist (ID: 546903)', async () => {
    const playlist = await runLiveWithBackoff(() =>
      kugouProvider.parse('https://www.kugou.com/yy/special/single/546903.html'),
    );

    assertLivePlaylistIntegrity(playlist, {
      platform: 'kugou',
      id: '546903',
      minTracks: 1,
      sampleCheckCount: Infinity,
    });
  });

  it('validates public songlist preview without login credentials', async () => {
    const playlist = await runLiveWithBackoff(() =>
      kugouProvider.parse('https://m.kugou.com/songlist/gcid_3zr52qfrzaz06a/'),
    );

    expect(playlist.retrieval?.mode).toBe('preview');
    expect(playlist.retrieval?.reason).toBe('auth_required');
    assertLivePlaylistIntegrity(playlist, {
      platform: 'kugou',
      id: 'gcid_3zr52qfrzaz06a',
      minTracks: 1,
      sampleCheckCount: Infinity,
    });
  });

  it('validates large (600+ songs) public songlist preview without login credentials', async () => {
    const playlist = await runLiveWithBackoff(() =>
      kugouProvider.parse(
        'https://m.kugou.com/songlist/gcid_3zr52qfrzwz02f/?src_cid=3zr52qfrzwz02f&uid=1425711902&chl=message&iszlist=1',
      ),
    );

    expect(playlist.trackCount).toBeGreaterThanOrEqual(600);
    expect(playlist.tracks.length).toBeLessThanOrEqual(30);
    expect(playlist.description).toContain('预览');
    expect(playlist.retrieval?.mode).toBe('preview');
    expect(playlist.retrieval?.reason).toBe('auth_required');
    assertLivePlaylistIntegrity(playlist, {
      platform: 'kugou',
      id: 'gcid_3zr52qfrzwz02f',
      minTracks: 1,
      sampleCheckCount: Infinity,
    });
  });

  it('validates live Kugou QR login code creation from official Kugou auth service', async () => {
    const { createKugouQrCode } = await import('../src/providers/kugou/auth');
    const session = await runLiveWithBackoff(() => createKugouQrCode());

    expect(session.qrcode).toBeTruthy();
    expect(session.qrcode.length).toBeGreaterThan(10);
    expect(session.loginUrl).toContain('kugou.com');
    expect(session.expiresAt).toBeGreaterThan(Date.now());
  });
});

describe('Real Public Qishui Playlist Live Validation', { timeout: 90000 }, () => {
  it('validates public Qishui playlist via stable playlist_id URL', async () => {
    const playlist = await runLiveWithBackoff(() =>
      qishuiProvider.parse(
        'https://www.qishui.com/share/playlist?playlist_id=7087507348697186339',
      ),
    );

    expect(playlist.channel).toBe('qishui');
    expect(playlist.availableChannels).toContain('qishui');
    assertLivePlaylistIntegrity(playlist, {
      platform: 'qishui',
      id: '7087507348697186339',
      minTracks: 50,
    });
  });
});

describe('Real Public Kuwo Playlist Live Validation', { timeout: 90000 }, () => {
  it('validates public Kuwo playlist via H5 URL', async () => {
    const playlist = await runLiveWithBackoff(() =>
      kuwoProvider.parse('https://m.kuwo.cn/newh5app/playlist_detail/2311665489'),
    );

    assertLivePlaylistIntegrity(playlist, {
      platform: 'kuwo',
      id: '2311665489',
      minTracks: 200,
    });
  });
});

describe('Real Public Migu Playlist Live Validation', { timeout: 90000 }, () => {
  it('validates public Migu playlist via stable web URL', async () => {
    const playlist = await runLiveWithBackoff(() =>
      miguProvider.parse('https://music.migu.cn/v5/#/playlist/236858196'),
    );

    assertLivePlaylistIntegrity(playlist, {
      platform: 'migu',
      id: '236858196',
      minTracks: 1,
    });
  });
});

describe('Real Public Spotify Playlist Live Validation', { timeout: 90000 }, () => {
  it('validates public Spotify playlist (Global Top 50)', async () => {
    const url = 'https://open.spotify.com/playlist/37i9dQZEVXbMDoHDwVN2tF';
    expect(spotifyProvider.matches(url)).toBe(true);
    const playlist = await runLiveWithBackoff(() => spotifyProvider.fetchPlaylist(url));

    assertLivePlaylistIntegrity(playlist, {
      platform: 'spotify',
      id: '37i9dQZEVXbMDoHDwVN2tF',
      minTracks: 30,
    });
  });
});

describe('Real Public Apple Music Playlist Live Validation', { timeout: 90000 }, () => {
  it('validates public Apple Music playlist', async () => {
    const url = 'https://music.apple.com/us/playlist/pl.f4d106fed2bd41149aaacabb233eb5eb';
    expect(appleMusicProvider.matches(url)).toBe(true);
    const playlist = await runLiveWithBackoff(() => appleMusicProvider.fetchPlaylist(url));

    assertLivePlaylistIntegrity(playlist, {
      platform: 'applemusic',
      id: 'pl.f4d106fed2bd41149aaacabb233eb5eb',
      minTracks: 20,
    });
  });
});

describe('Real Public YouTube Music Playlist Live Validation', { timeout: 90000 }, () => {
  it('validates public YouTube Music playlist', async () => {
    const url = 'https://music.youtube.com/playlist?list=PLMC9KNkIncKtPzgY-5rmhvj7fax8fdxoj';
    expect(ytmusicProvider.matches(url)).toBe(true);
    const playlist = await runLiveWithBackoff(() => ytmusicProvider.fetchPlaylist(url));

    assertLivePlaylistIntegrity(playlist, {
      platform: 'ytmusic',
      id: 'PLMC9KNkIncKtPzgY-5rmhvj7fax8fdxoj',
      minTracks: 20,
    });
  });
});
