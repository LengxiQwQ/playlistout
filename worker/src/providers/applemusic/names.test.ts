import { expect, it, vi } from 'vitest';
import type { Track } from '../../models/playlist';
import { enrichAppleNames } from './names';

const source = { id: '1', artists: ['8'], locale: 'ja' };
const songs = new Map([['1', source]]);
const track: Track = { id: '1', index: 1, title: 'Live Together', artist: 'Singer', album: 'Collection',
  isrc: 'JP001', durationMs: 10000 };
const candidate = {
  id: '2',
  attributes: { name: '生きましょうね', audioLocale: 'ja', artistName: '歌手', albumName: '別のアルバム',
    isrc: 'JP001', durationInMillis: 10000 },
  relationships: { artists: { data: [{ id: '8' }] } },
};

it('maps a different ID without taking its album or removing version labels', async () => {
  const fetch = vi.fn(async () => ({ data: [candidate], meta: { filters: { equivalents: { '1': [{ id: '2' }] } } } }));
  const rows = [{ ...track }, { ...track, index: 2, title: 'Song (Live)' }];
  await enrichAppleNames('cn', rows, songs, fetch);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(rows[0]).toMatchObject({ id: '1', title: '生きましょうね', artist: '歌手', album: 'Collection',
    appleStorefront: { title: 'Live Together', artist: 'Singer' } });
  expect(rows[1].title).toBe('Song (Live)');
});

it('keeps the linked release on lookup failure or conflicting duration', async () => {
  const rows = [{ ...track }];
  await enrichAppleNames('cn', rows, songs, async () => { throw Error('offline'); });
  await enrichAppleNames('cn', rows, songs, async () => ({
    data: [{ ...candidate, id: '1', attributes: { ...candidate.attributes, durationInMillis: 13001 } }],
  }));
  expect(rows).toEqual([track]);
});

it.each([7000, 12000, 13000])('accepts a mapped recording at %i ms and keeps source metadata', async durationInMillis => {
  const row = { ...track };
  await enrichAppleNames('cn', [row], songs, async () => ({
    data: [{ ...candidate, attributes: { ...candidate.attributes, durationInMillis } }],
    meta: { filters: { equivalents: { '1': [{ id: '2' }] } } },
  }));
  expect(row).toMatchObject({ ...track, title: '生きましょうね', artist: '歌手' });
});
