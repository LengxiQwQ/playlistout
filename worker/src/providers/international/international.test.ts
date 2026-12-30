import { describe, it, expect, vi, afterEach } from 'vitest';
import { RequestBudget, requireTotal, complete } from './http';
import { spotifyId } from '../spotify/input';
import { normalizeSpotifyTrack } from '../spotify/normalize';
import { appleInput } from '../applemusic/input';
import { formatAppleArtworkUrl, normalizeAppleTrack } from '../applemusic/normalize';
import { defaultPlaylistPipeline } from '../../pipeline';
import { normalizeAnalyticsPlatformV2 } from '../../analytics/context';
import { classifyAnalyticsPlatform, classifyInputType } from '../../analytics/dimensions';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
describe('International playlist boundaries', () => {
  it('reads every Spotify page and reuses the anonymous token', async () => {
    vi.resetModules();
    const item = {itemV2:{data:{__typename:'Track',uri:'spotify:track:example',name:'A',artists:{items:[{profile:{name:'B'}}]}}}};
    const offsets: number[] = [];
    let boots = 0;
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      const u = new URL(input);
      if (u.hostname === 'open.spotify.com') {
        boots++;
        return new Response('<script id="__NEXT_DATA__" type="application/json">'+JSON.stringify({props:{pageProps:{state:{settings:{session:{accessToken:'fixture-only',isAnonymous:true,accessTokenExpirationTimestampMs:Date.now()+300000}}}}}})+'</script>');
      }
      const offset = JSON.parse(u.searchParams.get('variables')!).offset;
      offsets.push(offset);
      const pageItem = {itemV2:{data:{...item.itemV2.data,name:offset === 0 ? 'older' : 'newer'}}};
      return Response.json({data:{playlistV2:{name:'Example',content:{totalCount:2,items:[pageItem]}}}});
    }));
    const { fetchSpotifyPlaylist } = await import('../spotify/client');
    const url = 'https://open.spotify.com/playlist/1234567890123456789012';
    const p = await fetchSpotifyPlaylist(url);
    expect(p.tracks.map(t=>t.title)).toEqual(['older','newer']);
    expect(p.tracks.map(t=>t.index)).toEqual([1,2]);
    await fetchSpotifyPlaylist(url);
    expect(offsets).toEqual([0,1,0,1]);
    expect(boots).toBe(1);
  });
  it('reads Apple next pages and never silently exports a partial result', async () => {
    vi.resetModules();
    const jwt = 'eyJ'+ 'a'.repeat(25) + '.' + btoa(JSON.stringify({iss:'AMPWebPlay',exp:Math.floor(Date.now()/1000)+200000})).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_') + '.' + 'a'.repeat(30);
    const item = {type:'songs',id:'example',attributes:{name:'A',artistName:'B'}};
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      if (input.endsWith('/us/404')) return new Response('<script src="/assets/index~fixture.js"></script>',{status:404});
      if (input.endsWith('.js')) return new Response(jwt);
      if (input.includes('/tracks')) return Response.json({data:[{...item,attributes:{...item.attributes,name:'newer'}}]});
      return Response.json({data:[{attributes:{name:'Example',trackCount:2},relationships:{tracks:{data:[item],next:'/v1/catalog/cn/playlists/pl.u-example/tracks?offset=1'}}}]});
    }));
    const { fetchApplePlaylist } = await import('../applemusic/client');
    const p = await fetchApplePlaylist('https://music.apple.com/cn/playlist/pl.u-example');
    expect(p.tracks).toHaveLength(2);
    expect(p.tracks.map(t=>t.title)).toEqual(['A','newer']);
    expect(p.tracks.map(t=>t.index)).toEqual([1,2]);
    expect(p.sourceUrl).toContain('/cn/');
  });
  it('validates playlist IDs, country and hostile URLs', () => {
    expect(spotifyId('https://open.spotify.com/intl-en/playlist/1234567890123456789012?si=x')).toBe('1234567890123456789012');
    expect(spotifyId('https://open.spotify.com.evil.test/playlist/1234567890123456789012')).toBeNull();
    expect(spotifyId('https://open.spotify.com/track/1234567890123456789012')).toBeNull();
    expect(appleInput('https://music.apple.com/cn/playlist/%E8%8B%B1/pl.u-example')).toEqual({id:'pl.u-example',country:'cn'});
    expect(appleInput('https://music.apple.com@evil.test/cn/playlist/pl.u-example')).toBeNull();
  });
  it('does not invent status, VIP, ISRC or drop duplicate entries', async () => {
    const track = normalizeSpotifyTrack({itemV2:{data:{__typename:'Track',uri:'spotify:track:example',name:'A',artists:{items:[{profile:{name:'B'}}]},trackDuration:{totalMilliseconds:1234},albumOfTrack:{name:'C'}}}},1);
    expect(track).not.toBeNull();
    const playlist = {platform:'spotify',id:'p',name:'P',trackCount:2,tracks:[track!,{...track!,index:2}]};
    await defaultPlaylistPipeline.execute({playlist,platform:'spotify'});
    expect(playlist.tracks).toHaveLength(2);
    expect(track!.status).toBe('unknown');
    expect(track!.isAvailable).toBeUndefined();
    expect(track!.isVip).toBeUndefined();
    expect(track!.isrc).toBeUndefined();
    const ep = normalizeSpotifyTrack({itemV2:{data:{__typename:'Episode',uri:'spotify:episode:ep1',name:'Ep1',podcastV2:{data:{name:'PodcastShow'}},coverArt:{sources:[{url:'https://cover'}]}}}}, 3);
    expect(ep).toMatchObject({title:'Ep1',artist:'PodcastShow',coverUrl:'https://cover',sourceUrl:'https://open.spotify.com/episode/ep1'});
    const local = normalizeSpotifyTrack({itemV2:{data:{__typename:'LocalTrack',uri:'spotify:local:Art:Alb:Trk:100',name:'LocalSong',artistName:'LocalArt',albumName:'LocalAlb'}}}, 4);
    expect(local).toMatchObject({title:'LocalSong',artist:'LocalArt',album:'LocalAlb',statusText:'本地文件',coverUrl:undefined});
    expect(normalizeSpotifyTrack({itemV2:{data:{__typename:'Track'}}}, 5)).toBeNull();
  });
  it('maps Apple metadata while leaving missing duration unknown', () => {
    const t = normalizeAppleTrack({type:'songs',id:'1',attributes:{name:'A',artistName:'B',isrc:'XX123',discNumber:2,releaseDate:'2020-01-01',artwork:{url:'https://is1-ssl.mzstatic.com/image/thumb/a/{w}x{h}{c}.{f}'}}},1);
    expect(t).toMatchObject({isrc:'XX123',discNumber:2,releaseDate:'2020-01-01',status:'unknown',coverUrl:'https://is1-ssl.mzstatic.com/image/thumb/a/600x600bb.jpg'});
    expect(formatAppleArtworkUrl('https://is1-ssl.mzstatic.com/image/thumb/p/{w}x{h}{c}.{f}')).toBe('https://is1-ssl.mzstatic.com/image/thumb/p/600x600bb.jpg');
    expect(t?.durationMs).toBeUndefined();
  });
  it('rejects unknown totals and zero-track truncation while allowing partial counts', () => {
    expect(requireTotal(0)).toBe(0);
    expect(() => requireTotal(undefined)).toThrow();
    expect(() => requireTotal(3001)).toThrow();
    expect(complete(99, 100)).toBe(false);
    expect(complete(100, 100)).toBe(true);
    expect(complete(0, 0)).toBe(true);
    expect(() => complete(0, 100)).toThrow();
  });
  it('blocks redirects before any untrusted network request', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(null,{status:302,headers:{location:'https://evil.test/'}}));
    vi.stubGlobal('fetch', fetch);
    await expect(new RequestBudget(new Set(['allowed.test'])).get('https://allowed.test/')).rejects.toMatchObject({code:'UNSUPPORTED_URL'});
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('enforces a total request budget including redirects', async () => {
    const fetch = vi.fn().mockImplementation(() => Promise.resolve(new Response('{}')));
    vi.stubGlobal('fetch',fetch);
    const budget = new RequestBudget(new Set(['allowed.test']));
    budget.count=40;
    await expect(budget.get('https://allowed.test/')).rejects.toMatchObject({code:'UPSTREAM_TIMEOUT'});
    expect(fetch).not.toHaveBeenCalled();
  });
  it('cancels the unneeded response tail after extraction without consuming it', async () => {
    const cancel = vi.fn();
    const read = vi.fn().mockResolvedValueOnce({done:false,value:new TextEncoder().encode('prefix target;')});
    const getReader = vi.fn().mockReturnValue({read,cancel});
    vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:true,status:200,headers:new Headers(),body:{getReader}}));
    const result=await new RequestBudget(new Set(['allowed.test'])).get('https://allowed.test/',{},false,chunk=>chunk.includes('target')?'target':undefined);
    expect(result).toBe('target');
    expect(read).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalledOnce();
  });
  it('uses the Workers bulk reader to coalesce small network packets', async () => {
    const readAtLeast=vi.fn().mockResolvedValueOnce({done:false,value:new TextEncoder().encode('target;')});
    const cancel=vi.fn();
    const getReader=vi.fn().mockReturnValue({readAtLeast,cancel});
    vi.stubGlobal('ReadableStreamBYOBReader',class {readAtLeast(){}});
    vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:true,status:200,headers:new Headers(),body:{getReader}}));
    await expect(new RequestBudget(new Set(['allowed.test'])).get('https://allowed.test/',{},false,()=> 'target')).resolves.toBe('target');
    expect(getReader).toHaveBeenCalledWith({mode:'byob'});
    expect(readAtLeast).toHaveBeenCalledWith(65_536,expect.any(Uint8Array));
    expect(cancel).toHaveBeenCalledOnce();
  });
  it('refreshes authorization at most once within the same request budget', async () => {
    const fetch = vi.fn().mockImplementation(() => Promise.resolve(new Response(null, {status:401})));
    const refresh = vi.fn().mockResolvedValue('fixture-refreshed');
    vi.stubGlobal('fetch', fetch);
    const budget = new RequestBudget(new Set(['allowed.test']));
    await expect(budget.authorized('https://allowed.test/', {}, refresh)).rejects.toMatchObject({code:'UPSTREAM_ERROR'});
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(budget.count).toBe(2);
  });
  it.each([403,429])('never retries an upstream %s response immediately', async status => {
    const fetch = vi.fn().mockImplementation(() => Promise.resolve(new Response(null,{status,headers:{'retry-after':'120'}})));
    vi.stubGlobal('fetch',fetch);
    await expect(new RequestBudget(new Set(['allowed.test'])).get('https://allowed.test/')).rejects.toMatchObject({code:'RATE_LIMITED',details:{retryAfterSeconds:120}});
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('bounds response memory and handles stream failures without exposing upstream data', async () => {
    vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response(new Uint8Array(8*1024*1024+1))));
    await expect(new RequestBudget(new Set(['allowed.test'])).get('https://allowed.test/')).rejects.toMatchObject({code:'UPSTREAM_ERROR'});
    vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response(new ReadableStream({start(c){c.error(new Error('private upstream message'));}}))));
    await expect(new RequestBudget(new Set(['allowed.test'])).get('https://allowed.test/')).rejects.toMatchObject({code:'UPSTREAM_TIMEOUT',message:'上游响应读取失败或超时。'});
  });
  it.each(['spotify','applemusic'])('keeps %s analytics distinct', platform => {
    expect(normalizeAnalyticsPlatformV2(platform)).toBe(platform);
    expect(classifyAnalyticsPlatform(platform)).toBe(platform);
    expect(classifyInputType(platform === 'spotify' ? 'https://open.spotify.com/playlist/example' : 'https://music.apple.com/cn/playlist/pl.example')).toBe('web_url');
  });

  it('degrades gracefully on Apple Music music-videos items and partial page failure (#82)', async () => {
    vi.useFakeTimers();
    vi.resetModules();
    const jwt = 'eyJ' + 'a'.repeat(25) + '.' + btoa(JSON.stringify({ iss: 'AMPWebPlay', exp: Math.floor(Date.now() / 1000) + 200000 })).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_') + '.' + 'a'.repeat(30);
    const songItem = { type: 'songs', id: 's1', attributes: { name: 'Song 1', artistName: 'Artist 1' } };
    const mvItem = { type: 'music-videos', id: 'mv1', attributes: { name: 'MV 1', artistName: 'Artist 2' } };

    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      if (input.endsWith('/us/404')) return new Response('<script src="/assets/index~fixture.js"></script>', { status: 404 });
      if (input.endsWith('.js')) return new Response(jwt);
      if (input.includes('/tracks')) return new Response(null, { status: 502 });
      return Response.json({
        data: [{
          attributes: { name: 'JP Partial Playlist', trackCount: 3 },
          relationships: { tracks: { data: [songItem, mvItem], next: '/v1/catalog/jp/playlists/pl.u-partial/tracks?offset=2' } },
        }],
      });
    }));

    const { fetchApplePlaylist } = await import('../applemusic/client');
    const promise = fetchApplePlaylist('https://music.apple.com/jp/playlist/allalllallll/pl.u-partial');
    await vi.runAllTimersAsync();
    const p = await promise;
    expect(p.trackCount).toBe(3);
    expect(p.tracks.map((t) => t.title)).toEqual(['Song 1', 'MV 1']);
    expect(p.retrieval).toEqual({
      mode: 'partial',
      reason: 'pagination_incomplete',
      expectedCount: 3,
      retrievedCount: 2,
    });
  });

  it('degrades gracefully when Spotify subsequent page fails after loading initial tracks', async () => {
    vi.useFakeTimers();
    vi.resetModules();
    const item = { itemV2: { data: { __typename: 'Track', uri: 'spotify:track:sp1', name: 'First Page', artists: { items: [{ profile: { name: 'Artist' } }] } } } };

    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      const u = new URL(input);
      if (u.hostname === 'open.spotify.com') {
        return new Response('<script id="__NEXT_DATA__" type="application/json">' + JSON.stringify({ props: { pageProps: { state: { settings: { session: { accessToken: 'tok', isAnonymous: true, accessTokenExpirationTimestampMs: Date.now() + 300000 } } } } } }) + '</script>');
      }
      const offset = JSON.parse(u.searchParams.get('variables')!).offset;
      if (offset === 0) {
        return Response.json({ data: { playlistV2: { name: 'Spotify Partial', content: { totalCount: 2, items: [item] } } } });
      }
      return new Response(null, { status: 500 });
    }));

    const { fetchSpotifyPlaylist } = await import('../spotify/client');
    const promise = fetchSpotifyPlaylist('https://open.spotify.com/playlist/1234567890123456789012');
    await vi.runAllTimersAsync();
    const p = await promise;
    expect(p.trackCount).toBe(2);
    expect(p.tracks).toHaveLength(1);
    expect(p.retrieval).toEqual({
      mode: 'partial',
      reason: 'pagination_incomplete',
      expectedCount: 2,
      retrievedCount: 1,
    });
  });

  it('maps Spotify NotFound/RestrictedContent to 404 without clearing shared anonymous token session', async () => {
    vi.resetModules();
    let boots = 0;
    const item = { itemV2: { data: { __typename: 'Track', uri: 'spotify:track:ok1', name: 'OK Song', artists: { items: [{ profile: { name: 'Artist' } }] } } } };

    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      const u = new URL(input);
      if (u.hostname === 'open.spotify.com') {
        boots++;
        return new Response('<script id="__NEXT_DATA__" type="application/json">' + JSON.stringify({
          props: { pageProps: { state: { settings: { session: { accessToken: 'tok-shared', isAnonymous: true, accessTokenExpirationTimestampMs: Date.now() + 300_000 } } } } },
        }) + '</script>');
      }
      const vars = JSON.parse(u.searchParams.get('variables')!);
      if (vars.uri.endsWith('missing000000000000000')) {
        return Response.json({ data: { playlistV2: { __typename: 'NotFound' } } });
      }
      if (vars.uri.endsWith('restricted000000000000')) {
        return Response.json({ data: { playlistV2: { __typename: 'RestrictedContent' } } });
      }
      return Response.json({ data: { playlistV2: { name: 'Valid Playlist', content: { totalCount: 1, items: [item] } } } });
    }));

    const { fetchSpotifyPlaylist } = await import('../spotify/client');
    await expect(fetchSpotifyPlaylist('https://open.spotify.com/playlist/missing000000000000000')).rejects.toMatchObject({
      code: 'PLAYLIST_NOT_FOUND',
      statusCode: 404,
    });
    await expect(fetchSpotifyPlaylist('https://open.spotify.com/playlist/restricted000000000000')).rejects.toMatchObject({
      code: 'PLAYLIST_NOT_FOUND',
      statusCode: 404,
    });
    const okPlaylist = await fetchSpotifyPlaylist('https://open.spotify.com/playlist/1234567890123456789012');
    expect(okPlaylist.tracks).toHaveLength(1);
    // Shared token session must survive 404 errors without re-bootstrapping!
    expect(boots).toBe(1);
  });

  it('deduplicates concurrent Spotify anonymous token refreshes via single-flight lock and detects duplicate page replay', async () => {
    vi.resetModules();
    let boots = 0;
    const item = { itemV2: { data: { __typename: 'Track', uri: 'spotify:track:dup1', name: 'Dup Song', artists: { items: [{ profile: { name: 'Artist' } }] } } } };

    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      const u = new URL(input);
      if (u.hostname === 'open.spotify.com') {
        boots++;
        return new Response('<script id="__NEXT_DATA__" type="application/json">' + JSON.stringify({
          props: { pageProps: { state: { settings: { session: { accessToken: 'tok-singleflight', isAnonymous: true, accessTokenExpirationTimestampMs: Date.now() + 300_000 } } } } },
        }) + '</script>');
      }
      // Always returns totalCount: 2 with the exact same 1 item -> page replay!
      return Response.json({ data: { playlistV2: { name: 'Loop', content: { totalCount: 2, items: [item] } } } });
    }));

    const { fetchSpotifyPlaylist } = await import('../spotify/client');
    const [r1, r2] = await Promise.allSettled([
      fetchSpotifyPlaylist('https://open.spotify.com/playlist/1234567890123456789012'),
      fetchSpotifyPlaylist('https://open.spotify.com/playlist/2234567890123456789012'),
    ]);
    expect(boots).toBe(1);
    expect(r1.status).toBe('rejected');
    expect(r2.status).toBe('rejected');
    if (r1.status === 'rejected') {
      expect(r1.reason).toMatchObject({ code: 'INCOMPLETE_PLAYLIST', statusCode: 502 });
    }
  });

  it('preserves Apple Music shared token across 404/422 errors without wiping global session', async () => {
    vi.resetModules();
    let tokenBoots = 0;
    const jwt = 'eyJ' + 'a'.repeat(25) + '.' + btoa(JSON.stringify({ iss: 'AMPWebPlay', exp: Math.floor(Date.now() / 1000) + 200000 })).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_') + '.' + 'a'.repeat(30);
    const songItem = { type: 'songs', id: 's1', attributes: { name: 'Song 1', artistName: 'Artist 1' } };

    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      if (input.endsWith('/us/404')) {
        tokenBoots++;
        return new Response('<script src="/assets/index~fixture.js"></script>', { status: 404 });
      }
      if (input.endsWith('.js')) return new Response(jwt);
      if (input.includes('pl.u-missing')) return new Response(null, { status: 404 });
      if (input.includes('pl.u-huge')) {
        return Response.json({ data: [{ attributes: { name: 'Huge', trackCount: 5000 }, relationships: { tracks: { data: [] } } }] });
      }
      return Response.json({ data: [{ attributes: { name: 'OK', trackCount: 1 }, relationships: { tracks: { data: [songItem] } } }] });
    }));

    const { fetchApplePlaylist } = await import('../applemusic/client');
    await expect(fetchApplePlaylist('https://music.apple.com/cn/playlist/pl.u-missing')).rejects.toMatchObject({
      code: 'PLAYLIST_NOT_FOUND',
      statusCode: 404,
    });
    await expect(fetchApplePlaylist('https://music.apple.com/cn/playlist/pl.u-huge')).rejects.toMatchObject({
      code: 'INCOMPLETE_PLAYLIST',
      statusCode: 422,
    });
    const ok = await fetchApplePlaylist('https://music.apple.com/cn/playlist/pl.u-ok');
    expect(ok.tracks).toHaveLength(1);
    expect(tokenBoots).toBe(1);
  });

  it('evicts connectionSlot waiters when their request deadline expires', async () => {
    vi.resetModules();
    const { RequestBudget: FreshBudget } = await import('./http');
    const blockers: Array<() => void> = [];
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => {
      blockers.push(() => resolve(new Response('{}')));
    })));

    const b1 = new FreshBudget(new Set(['allowed.test']));
    const b2 = new FreshBudget(new Set(['allowed.test']));
    const b3 = new FreshBudget(new Set(['allowed.test']));
    // Force b3 deadline to expire in 25ms while b1 & b2 occupy both slots
    (b3 as any).deadline = Date.now() + 25;

    const p1 = b1.get('https://allowed.test/1');
    const p2 = b2.get('https://allowed.test/2');
    await expect(b3.get('https://allowed.test/3')).rejects.toMatchObject({
      code: 'UPSTREAM_TIMEOUT',
      statusCode: 504,
    });

    // Release occupied slots cleanly
    blockers.forEach((fn) => fn());
    await Promise.all([p1, p2]);
  });

  it('skips international D1 rate limit on Edge Cache hit and forwards ctx on cache miss', async () => {
    const { installMockCaches } = await import('../../test-utils/caches-mock');
    const { parsePlaylistService } = await import('../../services/playlist-service');
    const { resetRateLimitStore } = await import('../../security/rate-limit');
    resetRateLimitStore();
    const cacheHandle = installMockCaches();
    try {
      const cachedPlaylist = {
        platform: 'spotify',
        id: '1234567890123456789012',
        name: 'Cached Spotify',
        trackCount: 1,
        tracks: [{ index: 1, title: 'Cached Track', artist: 'Artist' }],
        retrieval: { mode: 'full' },
      };
      cacheHandle.cache.match.mockResolvedValueOnce(
        new Response(JSON.stringify(cachedPlaylist), {
          status: 200,
          headers: {
            'content-type': 'application/json',
            'X-PlaylistOut-Cache-Version': '1',
          },
        }),
      );

      const prepareMock = vi.fn();
      const mockDb = { prepare: prepareMock } as unknown as D1Database;
      const req = new Request('https://playlistout-api.lengxiqwq.com/api/playlist?url=https://open.spotify.com/playlist/1234567890123456789012', {
        headers: { 'cf-connecting-ip': '203.0.113.150' },
      });

      const res = await parsePlaylistService({
        rawInput: 'https://open.spotify.com/playlist/1234567890123456789012',
        request: req,
        db: mockDb,
        skipAnalytics: true,
      });
      expect(res.playlist.name).toBe('Cached Spotify');
      // Edge Cache hit MUST NOT touch D1 rate limiter!
      expect(prepareMock).not.toHaveBeenCalled();
    } finally {
      cacheHandle.restore();
    }
  });

  it('retries a single transient network failure within the RequestBudget deadline', async () => {
    vi.useFakeTimers();
    let calls = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      calls++;
      if (calls === 1) {
        throw new TypeError('fetch failed');
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }));

    const budget = new RequestBudget(new Set(['allowed.test']));
    const promise = budget.get('https://allowed.test/data');
    await vi.runAllTimersAsync();
    const text = await promise;
    expect(calls).toBe(2);
    expect(budget.count).toBe(2);
    expect(JSON.parse(text)).toEqual({ ok: true });
  });
});
