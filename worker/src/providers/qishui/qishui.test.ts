import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { matchesQishuiInput, extractUrlFromText, extractQishuiPlaylistId } from './input';
import {
  buildQishuiImageUrl,
  determineQishuiTrackStatus,
  normalizeQishuiTrack,
  normalizeQishuiPlaylist,
  normalizeAwemeMusicTrack,
  type RawAwemeMusic,
  type RawQishuiMediaResource,
  type RawQishuiTrack,
  type RawQishuiPlaylist,
} from './normalize';
import { qishuiProvider } from './index';
import { ProviderError } from '../../models/playlist';

describe('Qishui Provider Input & Matching', () => {
  it('identifies valid Qishui inputs', () => {
    expect(matchesQishuiInput('https://qishui.douyin.com/s/iXHhmCAW/')).toBe(true);
    expect(matchesQishuiInput('https://v.douyin.com/iXHhmCAW/')).toBe(true);
    expect(qishuiProvider.isShortLink?.('https://v.douyin.com/iXHhmCAW/')).toBe(true);
    expect(matchesQishuiInput('https://qishui.com/s/iXHhmCAW/')).toBe(true);
    expect(matchesQishuiInput('https://www.qishui.com/s/iXHhmCAW/')).toBe(true);
    expect(
      matchesQishuiInput(
        'https://music.douyin.com/qishui/share/playlist?playlist_id=7087507348697186339&sec_sharer_id=xxx',
      ),
    ).toBe(true);
    expect(
      matchesQishuiInput(
        'https://www.qishui.com/share/playlist?playlist_id=7087507348697186339&sec_sharer_id=MS4wLjABAAAAZYct8vc_JlP3pHw9TP6-DNJdQ8VUhUUf8mDZyM7bSNxFmcTp3OESS-USD_8hVK0T&hybrid_sdk_version=bullet&auto_play_bgm=1&share_platform=wechat',
      ),
    ).toBe(true);
    expect(
      matchesQishuiInput(
        'https://qishui.com/share/playlist?playlist_id=7087507348697186339',
      ),
    ).toBe(true);
    expect(
      matchesQishuiInput(
        'www.qishui.com/share/playlist?playlist_id=7087507348697186339',
      ),
    ).toBe(true);
    expect(
      matchesQishuiInput(
        '「冷汐OωO在抖音收藏的音乐」https://qishui.douyin.com/s/iXHhmCAW/ 复制链接，打开【汽水音乐】直接收听！',
      ),
    ).toBe(true);
  });

  it('rejects non-Qishui inputs', () => {
    expect(matchesQishuiInput('https://y.qq.com/n/ryqq/playlist/9044196528')).toBe(false);
    expect(matchesQishuiInput('https://music.163.com/playlist?id=2756674066')).toBe(false);
    expect(matchesQishuiInput('https://www.kugou.com/songlist/123/')).toBe(false);
    expect(matchesQishuiInput('')).toBe(false);
  });

  it('extracts URL from share text', () => {
    const text = '「冷汐OωO在抖音收藏的音乐」https://qishui.douyin.com/s/iXHhmCAW/ 复制链接，打开【汽水音乐】直接收听！';
    expect(extractUrlFromText(text)).toBe('https://qishui.douyin.com/s/iXHhmCAW/');

    const wechatText =
      '歌单｜钢琴流行曲999首 https://www.qishui.com/share/playlist?playlist_id=7087507348697186339&sec_sharer_id=xxx&share_platform=wechat @汽水音乐';
    expect(extractUrlFromText(wechatText)).toBe(
      'https://www.qishui.com/share/playlist?playlist_id=7087507348697186339&sec_sharer_id=xxx&share_platform=wechat',
    );
  });

  it('extracts playlist ID from direct URLs and numeric IDs', async () => {
    expect(await extractQishuiPlaylistId('7087507348697186339')).toBe('7087507348697186339');
    expect(
      await extractQishuiPlaylistId(
        'https://music.douyin.com/qishui/share/playlist?playlist_id=7087507348697186339',
      ),
    ).toBe('7087507348697186339');

    // WeChat long share link with multiple tracking parameters
    const wechatLongUrl =
      'https://www.qishui.com/share/playlist?playlist_id=7087507348697186339&sec_sharer_id=MS4wLjABAAAAZYct8vc_JlP3pHw9TP6-DNJdQ8VUhUUf8mDZyM7bSNxFmcTp3OESS-USD_8hVK0T&hybrid_sdk_version=bullet&auto_play_bgm=1&share_platform=wechat';
    expect(await extractQishuiPlaylistId(wechatLongUrl)).toBe('7087507348697186339');
    expect(qishuiProvider.extractId(wechatLongUrl)).toBe('7087507348697186339');

    // Qishui.com variants
    expect(
      await extractQishuiPlaylistId('https://qishui.com/share/playlist?playlist_id=7087507348697186339'),
    ).toBe('7087507348697186339');
    expect(
      await extractQishuiPlaylistId('https://www.qishui.com/share/playlist?playlistId=7087507348697186339'),
    ).toBe('7087507348697186339');
    expect(
      await extractQishuiPlaylistId('https://www.qishui.com/share/playlist?id=7087507348697186339'),
    ).toBe('7087507348697186339');
    expect(
      await extractQishuiPlaylistId('https://www.qishui.com/share/playlist/7087507348697186339'),
    ).toBe('7087507348697186339');
    expect(
      await extractQishuiPlaylistId('https://www.qishui.com/playlist/7087507348697186339'),
    ).toBe('7087507348697186339');
  });

  it('throws on invalid playlist inputs', async () => {
    await expect(extractQishuiPlaylistId('invalid-url-or-id')).rejects.toThrow();
  });
});

describe('Qishui ImageX URL Builder', () => {
  it('correctly constructs ImageX CDN URLs with template_prefix', () => {
    const cover = {
      uri: 'tos-cn-v-2774c002/abc12345',
      urls: ['https://p3-luna.douyinpic.com/img/', 'https://p6-luna.douyinpic.com/img/'],
      template_prefix: 'tplv-b829550vbb',
    };
    const url = buildQishuiImageUrl(cover);
    expect(url).toBe(
      'https://p3-luna.douyinpic.com/img/tos-cn-v-2774c002/abc12345~tplv-b829550vbb-crop-center:720:720.jpg',
    );
  });

  it('handles covers without template_prefix', () => {
    const cover = {
      uri: 'tos-cn-v-2774c002/abc12345',
      urls: ['https://p3-luna.douyinpic.com/img/'],
    };
    const url = buildQishuiImageUrl(cover);
    expect(url).toBe('https://p3-luna.douyinpic.com/img/tos-cn-v-2774c002/abc12345');
  });

  it('handles direct string URL covers', () => {
    expect(buildQishuiImageUrl('https://example.com/cover.jpg')).toBe('https://example.com/cover.jpg');
    expect(buildQishuiImageUrl(undefined)).toBeUndefined();
  });
});

describe('Qishui Song Status & Normalization', () => {
  it('correctly identifies VIP tracks', () => {
    const vipTrack: RawQishuiTrack = {
      id: '123',
      name: 'VIP Song',
      label_info: {
        only_vip_playable: true,
      },
    };
    const status = determineQishuiTrackStatus(vipTrack);
    expect(status.isAvailable).toBe(true);
    expect(status.isVip).toBe(true);
    expect(status.status).toBe('vip');
    expect(status.statusText).toBe('VIP专享');
  });

  it('correctly identifies paid album tracks', () => {
    const paidTrack: RawQishuiTrack = {
      id: '124',
      name: 'Paid Album Song',
      label_info: {
        quality_map: {
          medium: {
            play_detail: {
              need_purchase: true,
            },
          },
        },
      },
    };
    const status = determineQishuiTrackStatus(paidTrack);
    expect(status.isAvailable).toBe(true);
    expect(status.isVip).toBe(false);
    expect(status.status).toBe('paid');
    expect(status.statusText).toBe('付费专辑');
  });

  it('correctly identifies regular playable tracks', () => {
    const normalTrack: RawQishuiTrack = {
      id: '125',
      name: 'Normal Playable Song',
      duration: 180000,
    };
    const status = determineQishuiTrackStatus(normalTrack);
    expect(status.isAvailable).toBe(true);
    expect(status.isVip).toBe(false);
    expect(status.status).toBe('playable');
    expect(status.statusText).toBe('正常');
  });

  it('normalizes a full Qishui track with artist, album, and duration', () => {
    const mediaResource: RawQishuiMediaResource = {
      id: '7646305796047603758',
      type: 'track',
      index: 0,
      entity: {
        track_wrapper: {
          track: {
            id: '7646305796047603758',
            name: "If I Ain't Got You",
            duration: 219325,
            artists: [
              {
                id: '7588811838609524736',
                name: '多喝热水',
              },
            ],
            album: {
              id: '7646305796047570990',
              name: "If I Ain't Got You",
              url_cover: {
                uri: 'tos-cn-v-2774c002/sample-cover',
                urls: ['https://p3-luna.douyinpic.com/img/'],
                template_prefix: 'tplv-b829550vbb',
              },
            },
          },
        },
      },
    };

    const track = normalizeQishuiTrack(mediaResource, 1);
    expect(track).not.toBeNull();
    if (!track) return;
    expect(track.index).toBe(1);
    expect(track.id).toBe('7646305796047603758');
    expect(track.title).toBe("If I Ain't Got You");
    expect(track.artist).toBe('多喝热水');
    expect(track.album).toBe("If I Ain't Got You");
    expect(track.durationMs).toBe(219325);
    expect(track.coverUrl).toBe(
      'https://p3-luna.douyinpic.com/img/tos-cn-v-2774c002/sample-cover~tplv-b829550vbb-crop-center:720:720.jpg',
    );
    expect(track.isAvailable).toBe(true);
    expect(track.isVip).toBe(false);
    expect(track.status).toBe('playable');
  });

  it('normalizes a playlist object with metadata and timestamps', () => {
    const rawPlaylist: RawQishuiPlaylist = {
      id: '7087507348697186339',
      title: '冷汐OωO在抖音收藏的音乐',
      count_tracks: 136,
      owner: {
        id: '3205799962753340',
        nickname: '冷汐OωO',
      },
      url_cover: {
        uri: 'tos-cn-i-b829550vbb/playlist-cover',
        urls: ['https://p3-luna.douyinpic.com/img/'],
        template_prefix: 'tplv-b829550vbb',
      },
      create_time: 1650192638,
      update_time: 1789628813,
    };

    const playlist = normalizeQishuiPlaylist(rawPlaylist, []);
    expect(playlist.platform).toBe('qishui');
    expect(playlist.id).toBe('7087507348697186339');
    expect(playlist.name).toBe('冷汐OωO在抖音收藏的音乐');
    expect(playlist.creator).toBe('冷汐OωO');
    expect(playlist.trackCount).toBe(136);
    expect(playlist.createTime).toBe(1650192638);
    expect(playlist.updateTime).toBe(1789628813);
    expect(playlist.sourceUrl).toBe(
      'https://music.douyin.com/qishui/share/playlist?playlist_id=7087507348697186339',
    );
  });
});

describe('Qishui Provider Parse with Mocked Upstream', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('handles multi-page pagination seamlessly', async () => {
    const page1Response = {
      has_more: true,
      next_cursor: '1',
      playlist: {
        id: '7087507348697186339',
        title: '测试歌单',
        count_tracks: 2,
        owner: { nickname: '冷汐' },
      },
      media_resources: [
        {
          id: '1',
          type: 'track',
          entity: {
            track_wrapper: {
              track: { id: '1', name: '歌曲 1', artists: [{ name: '歌手 1' }] },
            },
          },
        },
      ],
    };

    const page2Response = {
      has_more: false,
      next_cursor: '2',
      media_resources: [
        {
          id: '2',
          type: 'track',
          entity: {
            track_wrapper: {
              track: { id: '2', name: '歌曲 2', artists: [{ name: '歌手 2' }] },
            },
          },
        },
      ],
    };

    let callCount = 0;
    globalThis.fetch = vi.fn().mockImplementation(async (url: string) => {
      callCount++;
      const resData = callCount === 1 ? page1Response : page2Response;
      return new Response(JSON.stringify(resData), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const playlist = await qishuiProvider.parse('7087507348697186339');
    expect(playlist.tracks.length).toBe(2);
    expect(playlist.tracks[0].index).toBe(1);
    expect(playlist.tracks[1].index).toBe(2);
    expect(playlist.tracks[0].title).toBe('歌曲 1');
    expect(playlist.tracks[1].title).toBe('歌曲 2');
    expect(callCount).toBe(2);
  });

  it('normalizes UGC video items seamlessly within a playlist', async () => {
    const videoResource: RawQishuiMediaResource = {
      id: '7324660489924005174',
      type: 'video',
      entity: {
        video: {
          video_id: '7324660489924005174',
          title: '聆听一曲《瞬间的永恒》，平静舒缓，空灵唯美',
          duration: 162367,
          artists: [
            {
              user_info: {
                nickname: '天籁音曲',
              },
            },
          ],
          cover_url: {
            urls: ['https://p26-sign.douyinpic.com/tos-cn-i-0026/sample.jpeg'],
          },
        },
      },
    };

    const track = normalizeQishuiTrack(videoResource, 13);
    expect(track).not.toBeNull();
    if (!track) return;
    expect(track.index).toBe(13);
    expect(track.id).toBe('7324660489924005174');
    expect(track.title).toBe('聆听一曲《瞬间的永恒》，平静舒缓，空灵唯美');
    expect(track.artist).toBe('天籁音曲');
    expect(track.durationMs).toBe(162367);
    expect(track.coverUrl).toBe('https://p26-sign.douyinpic.com/tos-cn-i-0026/sample.jpeg');
    expect(track.isAvailable).toBe(true);
    expect(track.statusText).toBe('视频');
  });

  it('returns null for unknown media entities so collectTracksSafely records skippedCount', () => {
    const unknownResource: RawQishuiMediaResource = {
      id: '999999999',
      type: 'unknown_ad_or_deleted',
      entity: {},
    };

    const track = normalizeQishuiTrack(unknownResource, 6);
    expect(track).toBeNull();
  });

  it('throws PARSE_ERROR when media resource is null or non-object', () => {
    expect(() => normalizeQishuiTrack(null as any, 1)).toThrowError(ProviderError);
    expect(() => normalizeQishuiTrack(undefined as any, 1)).toThrowError(ProviderError);
  });

  it('normalizes Douyin original soundtrack item with isOriginalSound=true', () => {
    const raw: RawAwemeMusic = {
      id_str: '7657409429382204211',
      title: '@雷姆必拓牢实人创作的原声',
      author: '雷姆必拓牢实人',
      duration: 21,
      is_original_sound: true,
      status: 1,
      cover_large: {
        url_list: ['https://p3.douyinpic.com/aweme/1080x1080/sample.jpeg'],
      },
    };

    const track = normalizeAwemeMusicTrack(raw, 1);
    expect(track.index).toBe(1);
    expect(track.id).toBe('7657409429382204211');
    expect(track.title).toBe('@雷姆必拓牢实人创作的原声');
    expect(track.artist).toBe('雷姆必拓牢实人');
    expect(track.durationMs).toBe(21000);
    expect(track.isOriginalSound).toBe(true);
    expect(track.statusText).toBe('原声');
    expect(track.sourceUrl).toBe('https://www.douyin.com/music/7657409429382204211');
    expect(track.isAvailable).toBe(true);
  });

  it('normalizes Douyin regular song item with isOriginalSound=false', () => {
    const raw: RawAwemeMusic = {
      id_str: '7646305796047636526',
      title: "If I Ain't Got You（剪辑版）",
      author: '多喝热水',
      duration: 27,
      is_original_sound: false,
      status: 1,
    };

    const track = normalizeAwemeMusicTrack(raw, 2);
    expect(track.index).toBe(2);
    expect(track.title).toBe("If I Ain't Got You（剪辑版）");
    expect(track.artist).toBe('多喝热水');
    expect(track.isOriginalSound).toBe(false);
    expect(track.statusText).toBe('歌曲');
  });

  it('prioritizes unified_music_group title over generic original sound title', () => {
    const raw: RawAwemeMusic = {
      id_str: '7646305796047636599',
      title: '@某某创作的原声',
      author: '原作者',
      duration: 30,
      is_original_sound: true,
      status: 1,
      unified_music_group: {
        title: '真实的歌曲名字',
        author: '真实歌手',
      },
    };

    const track = normalizeAwemeMusicTrack(raw, 3);
    expect(track.index).toBe(3);
    expect(track.title).toBe('真实的歌曲名字');
    expect(track.artist).toBe('真实歌手');
  });

  it('throws PARSE_ERROR when Aweme music item is null or non-object', () => {
    expect(() => normalizeAwemeMusicTrack(null as any, 1)).toThrowError(ProviderError);
  });

  it('successfully fetches and normalizes a multi-page playlist with UGC videos (mocked upstream)', async () => {
    const page1Medias: RawQishuiMediaResource[] = Array.from({ length: 200 }, (_, i) => ({
      id: `t_${i + 1}`,
      type: 'track',
      entity: {
        track_wrapper: {
          track: {
            id: `t_${i + 1}`,
            name: `钢琴曲_${i + 1}`,
            artists: [{ name: '戒烟求生' }],
          },
        },
      },
    }));
    const page2Medias: RawQishuiMediaResource[] = [
      {
        id: '7324660489924005174',
        type: 'video',
        entity: {
          video: {
            video_id: '7324660489924005174',
            title: '聆听一曲《瞬间的永恒》',
            duration: 162367,
            artists: [{ user_info: { nickname: '天籁音曲' } }],
          },
        },
      },
    ];

    globalThis.fetch = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.includes('qishui.douyin.com/s/iXHhKHhY')) {
        return new Response(null, {
          status: 302,
          headers: { location: 'https://music.douyin.com/qishui/share/playlist?playlist_id=7087507348697186339' },
        });
      }
      const body = JSON.parse(String(init?.body || '{}'));
      if (body.cursor === '0') {
        return new Response(
          JSON.stringify({
            has_more: true,
            next_cursor: '200',
            playlist: {
              id: '7087507348697186339',
              title: '钢琴流行曲精选',
              count_tracks: 201,
              owner: { nickname: '戒烟求生' },
            },
            media_resources: page1Medias,
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          has_more: false,
          next_cursor: '',
          media_resources: page2Medias,
        }),
        { status: 200 },
      );
    });

    const playlist = await qishuiProvider.parse('https://qishui.douyin.com/s/iXHhKHhY/');
    expect(playlist.name).toContain('钢琴流行曲');
    expect(playlist.creator).toBe('戒烟求生');
    expect(playlist.tracks.length).toBe(201);
    expect(playlist.trackCount).toBe(201);
    expect(playlist.tracks[0].index).toBe(1);

    const videoTrack = playlist.tracks.find((t) => t.id === '7324660489924005174');
    expect(videoTrack).toBeDefined();
    expect(videoTrack?.artist).toBe('天籁音曲');
    expect(videoTrack?.statusText).toBe('视频');
    expect(videoTrack?.isAvailable).toBe(true);
    expect(videoTrack?.durationMs).toBe(162367);
  });

  it('extracts Douyin sync favorites playlist on qishui channel with clean track titles (mocked upstream)', async () => {
    globalThis.fetch = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes('qishui.douyin.com/s/iXHhmCAW')) {
        return new Response(null, {
          status: 302,
          headers: { location: 'https://music.douyin.com/qishui/share/playlist?playlist_id=7087507348697186339' },
        });
      }
      return new Response(
        JSON.stringify({
          has_more: false,
          next_cursor: '',
          playlist: {
            id: '7087507348697186339',
            title: '冷汐OωO在抖音收藏的音乐',
            type: 4,
            count_tracks: 120,
            owner: { id: '3205799962753340', nickname: '冷汐OωO' },
          },
          media_resources: [
            {
              id: '1',
              type: 'track',
              entity: {
                track_wrapper: {
                  track: { id: '1', name: '我李逍遥可以对天发誓', artists: [{ name: 'Watch with Caution' }] },
                },
              },
            },
            {
              id: '2',
              type: 'track',
              entity: {
                track_wrapper: {
                  track: { id: '2', name: "If I Ain't Got You", artists: [{ name: '多喝热水' }] },
                },
              },
            },
            {
              id: '3',
              type: 'track',
              entity: {
                track_wrapper: {
                  track: { id: '3', name: '迷人的危险', artists: [{ name: '歌手' }] },
                },
              },
            },
          ],
        }),
        { status: 200 },
      );
    });

    const playlist = await qishuiProvider.parse('https://qishui.douyin.com/s/iXHhmCAW/');
    expect(playlist.name).toBe('冷汐OωO在抖音收藏的音乐');
    expect(playlist.creator).toBe('冷汐OωO');
    expect(playlist.tracks).toHaveLength(3);
    // Uses resolvePartialRetrieval's trackCount (3 for full douyin-sync qishui channel)
    expect(playlist.trackCount).toBe(3);
    expect(playlist.retrieval?.mode).toBe('full');
    expect(playlist.channel).toBe('qishui');
    expect(playlist.availableChannels).toEqual(['qishui', 'douyin']);
  });

  it('extracts Douyin full collection channel when channel=douyin is requested and handles exact page 45 finish', async () => {
    let awemeCalls = 0;
    globalThis.fetch = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes('qishui.douyin.com/s/iXHhmCAW')) {
        return new Response(null, {
          status: 302,
          headers: { location: 'https://music.douyin.com/qishui/share/playlist?playlist_id=7087507348697186339' },
        });
      }
      if (url.includes('beta-luna.douyin.com')) {
        return new Response(
          JSON.stringify({
            has_more: false,
            playlist: {
              id: '7087507348697186339',
              title: '冷汐OωO在抖音收藏的音乐',
              type: 4,
              count_tracks: 45,
              owner: { id: '3205799962753340', nickname: '冷汐OωO' },
            },
            media_resources: [],
          }),
          { status: 200 },
        );
      }
      if (url.includes('aweme.snssdk.com')) {
        awemeCalls++;
        const isLast = awemeCalls === 45;
        return new Response(
          JSON.stringify({
            has_more: !isLast,
            cursor: isLast ? 0 : awemeCalls * 30,
            mc_list: [
              {
                id_str: `aweme_${awemeCalls}`,
                title: awemeCalls % 2 === 0 ? `@创作者${awemeCalls}创作的原声` : `歌曲_${awemeCalls}`,
                author: `作者_${awemeCalls}`,
                duration: 30,
                is_original_sound: awemeCalls % 2 === 0,
                status: 1,
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response('Not Found', { status: 404 });
    });

    const playlist = await qishuiProvider.parse('https://qishui.douyin.com/s/iXHhmCAW/', { channel: 'douyin' });
    expect(awemeCalls).toBe(45);
    expect(playlist.channel).toBe('douyin');
    expect(playlist.tracks).toHaveLength(45);
    expect(playlist.trackCount).toBe(45);
    // Exact 45th page with has_more=false MUST NOT be misclassified as partial!
    expect(playlist.retrieval?.mode).toBe('full');
    expect(playlist.tracks.some((t) => t.isOriginalSound)).toBe(true);
  });

  it('fails closed with INCOMPLETE_PLAYLIST on cursor replay/stagnation and empty douyin collection', async () => {
    // 1. Qishui channel cursor replay loop (0 -> c1 -> c2 -> c1)
    let qCall = 0;
    globalThis.fetch = vi.fn().mockImplementation(async () => {
      qCall++;
      const nextCursor = qCall === 1 ? 'c1' : qCall === 2 ? 'c2' : 'c1';
      return new Response(
        JSON.stringify({
          has_more: true,
          next_cursor: nextCursor,
          playlist: { id: '7087507348697186339', title: '游标重放歌单', count_tracks: 10 },
          media_resources: [
            { id: `t_${qCall}`, type: 'track', entity: { track_wrapper: { track: { id: `t_${qCall}`, name: `Song ${qCall}` } } } },
          ],
        }),
        { status: 200 },
      );
    });
    await expect(qishuiProvider.parse('7087507348697186339')).rejects.toMatchObject({
      code: 'INCOMPLETE_PLAYLIST',
      statusCode: 502,
    });

    // 2. Douyin channel returns 0 tracks despite playlistMeta.count_tracks > 0 -> fail closed
    globalThis.fetch = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes('beta-luna.douyin.com')) {
        return new Response(
          JSON.stringify({
            has_more: false,
            playlist: {
              id: '7087507348697186339',
              title: '空抖音收藏',
              type: 4,
              count_tracks: 25,
              owner: { id: '3205799962753340', nickname: '冷汐OωO' },
            },
            media_resources: [],
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ has_more: false, cursor: 0, mc_list: [] }), { status: 200 });
    });
    await expect(
      qishuiProvider.parse('7087507348697186339', { channel: 'douyin' }),
    ).rejects.toMatchObject({
      code: 'INCOMPLETE_PLAYLIST',
      statusCode: 502,
    });
  });

  it('accounts unknown entities into skippedCount as partial tracks_omitted', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          has_more: false,
          playlist: { id: '7087507348697186339', title: '含未知实体歌单', count_tracks: 2 },
          media_resources: [
            { id: '1', type: 'track', entity: { track_wrapper: { track: { id: '1', name: 'Valid Song', artists: [{ name: 'Artist' }] } } } },
            { id: '2', type: 'unknown_ad', entity: {} },
          ],
        }),
        { status: 200 },
      ),
    );

    const playlist = await qishuiProvider.parse('7087507348697186339');
    expect(playlist.tracks).toHaveLength(1);
    expect(playlist.trackCount).toBe(2);
    expect(playlist.retrieval).toEqual({
      mode: 'partial',
      reason: 'tracks_omitted',
      expectedCount: 2,
      retrievedCount: 1,
      skippedCount: 1,
    });
  });

  it('recovers from transient network errors on initial detail request via bounded retry', async () => {
    vi.useFakeTimers();
    try {
      let attempts = 0;
      globalThis.fetch = vi.fn().mockImplementation(async () => {
        attempts++;
        if (attempts === 1) {
          throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } });
        }
        return new Response(
          JSON.stringify({
            has_more: false,
            playlist: { id: '7087507348697186339', title: '重试恢复汽水歌单', count_tracks: 1 },
            media_resources: [
              { id: '1', type: 'track', entity: { track_wrapper: { track: { id: '1', name: '恢复曲目', artists: [{ name: '歌手' }] } } } },
            ],
          }),
          { status: 200 },
        );
      });

      const promise = qishuiProvider.parse('7087507348697186339');
      await vi.runAllTimersAsync();
      const playlist = await promise;
      expect(attempts).toBe(2);
      expect(playlist.name).toBe('重试恢复汽水歌单');
      expect(playlist.tracks).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });
});



