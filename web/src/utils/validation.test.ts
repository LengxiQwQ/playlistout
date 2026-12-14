import { describe, it, expect } from 'vitest';
import { validatePlaylistInput, extractCleanUrlOrInput } from './validation';
import { resolveErrorMessage } from './errors';
import { zhCN } from '../i18n/zh-CN';
import { enUS } from '../i18n/en-US';
import { formatDuration } from './format';

describe('Client-Side Input Validation', () => {
  it('validates QQ Music web playlist URLs', () => {
    expect(validatePlaylistInput('https://y.qq.com/n/ryqq/playlist/9044196528').valid).toBe(true);
    expect(validatePlaylistInput('http://y.qq.com/n/ryqq/playlist/12345').valid).toBe(true);
    const resV2 = validatePlaylistInput('https://y.qq.com/n/ryqq_v2/playlist/9044196528?ADTAG=h5_share_playlist');
    expect(resV2.valid).toBe(true);
    expect(resV2.kind).toBe('single_playlist_url');
    expect(resV2.platform).toBe('qqmusic');
  });

  it('validates mobile share taoge and details/playlist URLs', () => {
    expect(
      validatePlaylistInput('https://i.y.qq.com/n2/m/share/details/taoge.html?id=9044196528').valid,
    ).toBe(true);

    const resWx = validatePlaylistInput(
      'https://i2.y.qq.com/n3/other/pages/details/playlist.html?hosteuin=oi6q7iCi7Kci7c**&id=9044196528&appversion=200805&ADTAG=wxfshare&appshare=iphone_wx',
    );
    expect(resWx.valid).toBe(true);
    expect(resWx.kind).toBe('single_playlist_url');
    expect(resWx.platform).toBe('qqmusic');
  });

  it('does not falsely classify playlist URL with sharer uin as user profile', () => {
    const res = validatePlaylistInput('https://y.qq.com/n/ryqq/playlist/9044196528?uin=12345678');
    expect(res.valid).toBe(true);
    expect(res.kind).toBe('single_playlist_url');
    expect(res.platform).toBe('qqmusic');
  });

  it('validates raw numeric playlist IDs and QQ numbers', () => {
    const res1 = validatePlaylistInput('9044196528');
    expect(res1.valid).toBe(true);
    expect(res1.kind).toBe('numeric');
    expect(res1.extractedUin).toBe('9044196528');

    const res2 = validatePlaylistInput('10001');
    expect(res2.valid).toBe(true);
    expect(res2.kind).toBe('numeric');
    expect(res2.extractedUin).toBe('10001');
  });

  it('validates QQ Music user profile URLs and extracts uin', () => {
    const res = validatePlaylistInput('https://y.qq.com/portal/profile.html?uin=10001');
    expect(res.valid).toBe(true);
    expect(res.kind).toBe('user_profile_url');
    expect(res.extractedUin).toBe('10001');

    const res2 = validatePlaylistInput('https://y.qq.com/n/ryqq/profile/like/song?uin=12345678');
    expect(res2.valid).toBe(true);
    expect(res2.kind).toBe('user_profile_url');
    expect(res2.extractedUin).toBe('12345678');
  });

  it('rejects empty or whitespace input', () => {
    const res1 = validatePlaylistInput('');
    expect(res1.valid).toBe(false);
    expect(res1.error).toContain('请输入歌单链接');

    const res2 = validatePlaylistInput('   ');
    expect(res2.valid).toBe(false);
  });

  it('rejects input exceeding 2048 characters', () => {
    const longInput = 'https://y.qq.com/n/ryqq/playlist/' + '1'.repeat(2100);
    const res = validatePlaylistInput(longInput);
    expect(res.valid).toBe(false);
    expect(res.error).toContain('输入内容过长');
  });

  it('accepts NetEase playlist and profile URLs as valid', () => {
    const res1 = validatePlaylistInput('https://music.163.com/playlist?id=2756674066');
    expect(res1.valid).toBe(true);
    expect(res1.kind).toBe('single_playlist_url');
    expect(res1.platform).toBe('netease');

    const res2 = validatePlaylistInput('https://163cn.tv/bgpHWLfw');
    expect(res2.valid).toBe(true);
    expect(res2.kind).toBe('short_link');

    const res3 = validatePlaylistInput('https://music.163.com/user/home?id=1825474783');
    expect(res3.valid).toBe(true);
    expect(res3.kind).toBe('user_profile_url');
    expect(res3.extractedUin).toBe('1825474783');
  });

  it('accepts Kugou playlist URLs and short links as valid', () => {
    const res1 = validatePlaylistInput('https://m.kugou.com/songlist/gcid_3zr52qfrzaz06a/?src_cid=3zr52qfrzaz06a&uid=1425711902');
    expect(res1.valid).toBe(true);
    expect(res1.kind).toBe('single_playlist_url');
    expect(res1.platform).toBe('kugou');

    const res2 = validatePlaylistInput('https://t1.kugou.com/abcdef');
    expect(res2.valid).toBe(true);
    expect(res2.kind).toBe('short_link');
    expect(res2.platform).toBe('kugou');

    const res3 = validatePlaylistInput('gcid_3zr52qfrzaz06a');
    expect(res3.valid).toBe(true);
    expect(res3.kind).toBe('single_playlist_url');
    expect(res3.platform).toBe('kugou');
  });

  it('accepts Qishui playlist URLs and short links as valid', () => {
    const res1 = validatePlaylistInput('https://qishui.douyin.com/s/iXHhmCAW/');
    expect(res1.valid).toBe(true);
    expect(res1.kind).toBe('short_link');
    expect(res1.platform).toBe('qishui');

    const res2 = validatePlaylistInput(
      'https://music.douyin.com/qishui/share/playlist?playlist_id=7087507348697186339',
    );
    expect(res2.valid).toBe(true);
    expect(res2.kind).toBe('single_playlist_url');
    expect(res2.platform).toBe('qishui');

    const res3 = validatePlaylistInput('7087507348697186339');
    expect(res3.valid).toBe(true);
    expect(res3.kind).toBe('numeric');

    // WeChat long share link with multiple tracking parameters
    const wechatRes = validatePlaylistInput(
      'https://www.qishui.com/share/playlist?playlist_id=7087507348697186339&sec_sharer_id=MS4wLjABAAAAZYct8vc_JlP3pHw9TP6-DNJdQ8VUhUUf8mDZyM7bSNxFmcTp3OESS-USD_8hVK0T&hybrid_sdk_version=bullet&auto_play_bgm=1&share_platform=wechat',
    );
    expect(wechatRes.valid).toBe(true);
    expect(wechatRes.kind).toBe('single_playlist_url');
    expect(wechatRes.platform).toBe('qishui');

    // qishui.com domain variants & short link
    const resShortQishui = validatePlaylistInput('https://qishui.com/s/iXHhmCAW/');
    expect(resShortQishui.valid).toBe(true);
    expect(resShortQishui.kind).toBe('short_link');
    expect(resShortQishui.platform).toBe('qishui');

    const resRootQishui = validatePlaylistInput('https://qishui.com/share/playlist?playlist_id=7087507348697186339');
    expect(resRootQishui.valid).toBe(true);
    expect(resRootQishui.kind).toBe('single_playlist_url');
    expect(resRootQishui.platform).toBe('qishui');

    // Protocol-less www.qishui.com
    const resProtocolLess = validatePlaylistInput('www.qishui.com/share/playlist?playlist_id=7087507348697186339');
    expect(resProtocolLess.valid).toBe(true);
    expect(resProtocolLess.kind).toBe('single_playlist_url');
    expect(resProtocolLess.platform).toBe('qishui');

    // WeChat text wrapper
    const resWechatText = validatePlaylistInput(
      '歌单｜钢琴流行曲999首 https://www.qishui.com/share/playlist?playlist_id=7087507348697186339&sec_sharer_id=xxx&share_platform=wechat @汽水音乐',
    );
    expect(resWechatText.valid).toBe(true);
    expect(resWechatText.kind).toBe('single_playlist_url');
    expect(resWechatText.platform).toBe('qishui');
  });

  it('accepts Kuwo playlist URLs as valid', () => {
    const res1 = validatePlaylistInput('https://m.kuwo.cn/newh5app/playlist_detail/2311665489?t=plantform&from=ar');
    expect(res1.valid).toBe(true);
    expect(res1.kind).toBe('single_playlist_url');
    expect(res1.platform).toBe('kuwo');

    const res2 = validatePlaylistInput('https://www.kuwo.cn/playlist_detail/2311665489');
    expect(res2.valid).toBe(true);
    expect(res2.kind).toBe('single_playlist_url');
    expect(res2.platform).toBe('kuwo');

    const res3 = validatePlaylistInput('分享歌单 https://m.kuwo.cn/newh5app/playlist_detail/3003374223?t=plantform 来自酷我音乐');
    expect(res3.valid).toBe(true);
    expect(res3.kind).toBe('single_playlist_url');
    expect(res3.platform).toBe('kuwo');
  });

  it('accepts Migu playlist URLs as valid', () => {
    const res1 = validatePlaylistInput('https://c.migu.cn/0mp9YM?ifrom=33cd5775f04cbe24c3c95a47621c0172');
    expect(res1.valid).toBe(true);
    expect(res1.kind).toBe('short_link');
    expect(res1.platform).toBe('migu');

    const res2 = validatePlaylistInput('https://h5.nf.migu.cn/app/v4/p/share/playlist/index.html?id=236858196');
    expect(res2.valid).toBe(true);
    expect(res2.kind).toBe('single_playlist_url');
    expect(res2.platform).toBe('migu');

    const res3 = validatePlaylistInput('分享歌单 | 歌单1 https://c.migu.cn/0mp9YM?ifrom=33cd5775f04cbe24c3c95a47621c0172 （@咪咕音乐）');
    expect(res3.valid).toBe(true);
    expect(res3.kind).toBe('short_link');
    expect(res3.platform).toBe('migu');
  });

  it('rejects other platforms with friendly notification', () => {
    const res1 = validatePlaylistInput('https://tidal.com/playlist/37i9dQZF1DXcBWIGoYBM5M');
    expect(res1.valid).toBe(false);
    expect(res1.error).toContain('支持 QQ 音乐、网易云音乐、酷狗音乐、汽水音乐、酷我音乐、咪咕音乐、Spotify、Apple Music 与 YouTube Music');

    const res2 = validatePlaylistInput('https://tidal.com/browse/album/example');
    expect(res2.valid).toBe(false);
    expect(res2.error).toContain('支持 QQ 音乐、网易云音乐、酷狗音乐、汽水音乐、酷我音乐、咪咕音乐、Spotify、Apple Music 与 YouTube Music');
  });

  it('rejects completely invalid arbitrary text or URLs', () => {
    const res = validatePlaylistInput('https://example.com/not-music');
    expect(res.valid).toBe(false);
    expect(res.error).toContain('有效的 QQ 音乐、网易云音乐、酷狗音乐、汽水音乐、酷我音乐、咪咕音乐、Spotify、Apple Music 或 YouTube Music 歌单链接');
  });

  it('accepts YouTube Music playlist URLs as valid', () => {
    const res1 = validatePlaylistInput('https://music.youtube.com/playlist?list=PL123456789012345678');
    expect(res1.valid).toBe(true);
    expect(res1.kind).toBe('single_playlist_url');
    expect(res1.platform).toBe('ytmusic');

    const res2 = validatePlaylistInput('https://www.youtube.com/playlist?list=RDCLAK5uy_kmPRjFv6wzAssOnan7Deik0vxDdOxWNmQ');
    expect(res2.valid).toBe(true);
    expect(res2.kind).toBe('single_playlist_url');
    expect(res2.platform).toBe('ytmusic');
  });
});

describe('Error Code Mapping', () => {
  it('maps known error codes to localized messages', () => {
    expect(resolveErrorMessage({ code: 'INVALID_INPUT', message: '' }, zhCN)).toContain('输入链接格式不正确');
    expect(
      resolveErrorMessage({ code: 'INVALID_INPUT', message: '', details: { reason: 'too_long' } }, zhCN),
    ).toContain('输入内容过长');
    expect(resolveErrorMessage({ code: 'UNSUPPORTED_URL', message: '' }, zhCN)).toContain('YouTube Music');
    expect(resolveErrorMessage({ code: 'UNSUPPORTED_URL', message: '' }, zhCN)).not.toContain('目前仅支持 QQ 音乐');
    expect(resolveErrorMessage({ code: 'PLAYLIST_NOT_FOUND', message: '' }, zhCN)).toContain('未找到该歌单');
    expect(resolveErrorMessage({ code: 'INCOMPLETE_PLAYLIST', message: '' }, zhCN)).toContain('未能从音乐平台获取到有效曲目');
    expect(
      resolveErrorMessage({ code: 'FORBIDDEN', message: '', details: { reason: 'private_playlist' } }, zhCN),
    ).toContain('设置为隐私');
    expect(
      resolveErrorMessage({ code: 'UPSTREAM_ERROR', message: '', details: { reason: 'upstream_risk_control' } }, zhCN),
    ).toContain('临时访问风控');
    expect(
      resolveErrorMessage({ code: 'INVALID_INPUT', message: '', details: { reason: 'missing_playlist_id' } }, zhCN),
    ).toContain('缺少歌单 ID');
    expect(resolveErrorMessage({ code: 'UPSTREAM_TIMEOUT', message: '' }, zhCN)).toContain('超时');
    expect(resolveErrorMessage({ code: 'UPSTREAM_ERROR', message: '' }, zhCN)).toContain('响应异常');
    expect(resolveErrorMessage({ code: 'RATE_LIMITED', message: '' }, enUS)).toContain('Too many requests');
  });

  it('uses fallback message when code is unknown', () => {
    expect(resolveErrorMessage({ code: 'UNKNOWN_CODE', message: '自定义错误' }, zhCN)).toBe('自定义错误');
    expect(resolveErrorMessage({ code: 'UNKNOWN_CODE', message: '' }, zhCN)).toContain('发生未知错误');
  });
});

describe('Duration Formatting', () => {
  it('formats milliseconds to mm:ss', () => {
    expect(formatDuration(180000)).toBe('3:00');
    expect(formatDuration(215000)).toBe('3:35');
    expect(formatDuration(65000)).toBe('1:05');
  });

  it('handles missing or zero durations with dash', () => {
    expect(formatDuration(undefined)).toBe('—');
    expect(formatDuration(0)).toBe('—');
  });
});

describe('Share Text URL Auto-Cleaning (extractCleanUrlOrInput)', () => {
  const example1 = '歌单｜钢琴流行曲999首：轻音乐钢琴曲｜钢琴纯音乐放松大脑缓解焦虑 https://qishui.douyin.com/s/iXHhKHhY/ @汽水音乐';
  const example2 = '歌单｜抖音收藏的音乐 https://qishui.douyin.com/s/iXHhmCAW/ @汽水音乐';
  const example3 = '发现一个很不错的歌单哦《测试大量歌单》你也来听听吧!（来自 @酷狗音乐 海量曲库，极致音质）https://m.kugou.com/songlist/gcid_3zr52qfrzwz02f/?src_cid=3zr52qfrzwz02f&uid=1425711902&chl=message&iszlist=1';
  const example4 = '发现一个很不错的歌单哦《是冷汐呀喜欢的音乐》你也来听听吧!（来自 @酷狗音乐 海量曲库，极致音质）https://m.kugou.com/songlist/gcid_3zr52qfrz2z063/?src_cid=3zr52qfrz2z063&uid=1425711902&chl=message&cover=http://imge.kugou.com/stdmusic/20210314/20210314100214878628.jpg&iszlist=1';
  const example5 = '【推荐】来自网易云音乐的是冷汐呀233 听过2984首歌，拥有11位粉丝 https://163cn.tv/bgpHWLfw';
  const example6 = '分享歌单: 是冷汐呀233喜欢的音乐 是冷汐呀233 https://music.163.com/m/playlist?id=2756674066&creatorId=1825474783';
  const example7 = '分享酷我歌单 https://m.kuwo.cn/newh5app/playlist_detail/2311665489?t=plantform&from=ar 赶紧去听听吧';
  const example8 = '分享歌单 | 歌单1 https://c.migu.cn/0mp9YM?ifrom=33cd5775f04cbe24c3c95a47621c0172 （@咪咕音乐）';

  it('extracts exact URLs from all 8 real-world platform share text samples', () => {
    expect(extractCleanUrlOrInput(example1)).toBe('https://qishui.douyin.com/s/iXHhKHhY/');
    expect(extractCleanUrlOrInput(example2)).toBe('https://qishui.douyin.com/s/iXHhmCAW/');
    expect(extractCleanUrlOrInput(example3)).toBe(
      'https://m.kugou.com/songlist/gcid_3zr52qfrzwz02f/?src_cid=3zr52qfrzwz02f&uid=1425711902&chl=message&iszlist=1',
    );
    expect(extractCleanUrlOrInput(example4)).toBe(
      'https://m.kugou.com/songlist/gcid_3zr52qfrz2z063/?src_cid=3zr52qfrz2z063&uid=1425711902&chl=message&cover=http://imge.kugou.com/stdmusic/20210314/20210314100214878628.jpg&iszlist=1',
    );
    expect(extractCleanUrlOrInput(example5)).toBe('https://163cn.tv/bgpHWLfw');
    expect(extractCleanUrlOrInput(example6)).toBe(
      'https://music.163.com/m/playlist?id=2756674066&creatorId=1825474783',
    );
    expect(extractCleanUrlOrInput(example7)).toBe(
      'https://m.kuwo.cn/newh5app/playlist_detail/2311665489?t=plantform&from=ar',
    );
    expect(extractCleanUrlOrInput(example8)).toBe(
      'https://c.migu.cn/0mp9YM?ifrom=33cd5775f04cbe24c3c95a47621c0172',
    );
  });

  it('extracts QQ numbers from labeled text', () => {
    expect(extractCleanUrlOrInput('qq：3197635836')).toBe('3197635836');
    expect(extractCleanUrlOrInput('QQ: 3197635836')).toBe('3197635836');
    expect(extractCleanUrlOrInput('QQ号：3197635836')).toBe('3197635836');
    expect(extractCleanUrlOrInput(' 3197635836 ')).toBe('3197635836');
  });

  it('handles protocol-less music domains surrounded by text', () => {
    expect(extractCleanUrlOrInput('分享 y.qq.com/n/ryqq/playlist/9044196528 给你听')).toBe(
      'https://y.qq.com/n/ryqq/playlist/9044196528',
    );
  });

  it('validates mixed share text directly via validatePlaylistInput', () => {
    const res1 = validatePlaylistInput(example1);
    expect(res1.valid).toBe(true);
    expect(res1.kind).toBe('short_link');
    expect(res1.platform).toBe('qishui');
    expect(res1.cleanedInput).toBe('https://qishui.douyin.com/s/iXHhKHhY/');

    const res2 = validatePlaylistInput(example2);
    expect(res2.valid).toBe(true);
    expect(res2.kind).toBe('short_link');
    expect(res2.platform).toBe('qishui');
    expect(res2.cleanedInput).toBe('https://qishui.douyin.com/s/iXHhmCAW/');

    const res3 = validatePlaylistInput(example3);
    expect(res3.valid).toBe(true);
    expect(res3.kind).toBe('single_playlist_url');
    expect(res3.platform).toBe('kugou');
    expect(res3.cleanedInput).toBe(
      'https://m.kugou.com/songlist/gcid_3zr52qfrzwz02f/?src_cid=3zr52qfrzwz02f&uid=1425711902&chl=message&iszlist=1',
    );

    const res4 = validatePlaylistInput(example4);
    expect(res4.valid).toBe(true);
    expect(res4.kind).toBe('single_playlist_url');
    expect(res4.platform).toBe('kugou');
    expect(res4.cleanedInput).toBe(
      'https://m.kugou.com/songlist/gcid_3zr52qfrz2z063/?src_cid=3zr52qfrz2z063&uid=1425711902&chl=message&cover=http://imge.kugou.com/stdmusic/20210314/20210314100214878628.jpg&iszlist=1',
    );

    const res5 = validatePlaylistInput(example5);
    expect(res5.valid).toBe(true);
    expect(res5.kind).toBe('short_link');
    expect(res5.platform).toBe('netease');
    expect(res5.cleanedInput).toBe('https://163cn.tv/bgpHWLfw');

    const res6 = validatePlaylistInput(example6);
    expect(res6.valid).toBe(true);
    expect(res6.kind).toBe('single_playlist_url');
    expect(res6.platform).toBe('netease');
    expect(res6.cleanedInput).toBe(
      'https://music.163.com/m/playlist?id=2756674066&creatorId=1825474783',
    );

    const res7 = validatePlaylistInput(example7);
    expect(res7.valid).toBe(true);
    expect(res7.kind).toBe('single_playlist_url');
    expect(res7.platform).toBe('kuwo');
    expect(res7.cleanedInput).toBe(
      'https://m.kuwo.cn/newh5app/playlist_detail/2311665489?t=plantform&from=ar',
    );

    const res8 = validatePlaylistInput(example8);
    expect(res8.valid).toBe(true);
    expect(res8.kind).toBe('short_link');
    expect(res8.platform).toBe('migu');
    expect(res8.cleanedInput).toBe(
      'https://c.migu.cn/0mp9YM?ifrom=33cd5775f04cbe24c3c95a47621c0172',
    );
  });

  it('validates QQ Music shortlink and protocol-less variants', () => {
    const res1 = validatePlaylistInput('https://c6.y.qq.com/base/fcgi-bin/u?__=AquwZhhuBYZI');
    expect(res1.valid).toBe(true);
    expect(res1.kind).toBe('short_link');
    expect(res1.platform).toBe('qqmusic');
    expect(res1.cleanedInput).toBe('https://c6.y.qq.com/base/fcgi-bin/u?__=AquwZhhuBYZI');

    const res2 = validatePlaylistInput('c6.y.qq.com/base/fcgi-bin/u?__=AquwZhhuBYZI');
    expect(res2.valid).toBe(true);
    expect(res2.kind).toBe('short_link');
    expect(res2.platform).toBe('qqmusic');
    expect(res2.cleanedInput).toBe('https://c6.y.qq.com/base/fcgi-bin/u?__=AquwZhhuBYZI');

    const res3 = validatePlaylistInput('分享歌单 https://c6.y.qq.com/base/fcgi-bin/u?__=AquwZhhuBYZI 欢迎收听');
    expect(res3.valid).toBe(true);
    expect(res3.kind).toBe('short_link');
    expect(res3.platform).toBe('qqmusic');
    expect(res3.cleanedInput).toBe('https://c6.y.qq.com/base/fcgi-bin/u?__=AquwZhhuBYZI');
  });

  it('validates NetEase short link bhsHbRfW and protocol-less variants', () => {
    const res1 = validatePlaylistInput('https://163cn.tv/bhsHbRfW');
    expect(res1.valid).toBe(true);
    expect(res1.kind).toBe('short_link');
    expect(res1.platform).toBe('netease');

    const res2 = validatePlaylistInput('163cn.tv/bhsHbRfW');
    expect(res2.valid).toBe(true);
    expect(res2.kind).toBe('short_link');
    expect(res2.platform).toBe('netease');
    expect(res2.cleanedInput).toBe('https://163cn.tv/bhsHbRfW');
  });

  it('recognizes QQ Music encrypted ow* UIN profile URLs as user_profile_url', () => {
    const res1 = validatePlaylistInput('https://y.qq.com/n/ryqq_v2/profile?uin=owEk7ins7K-soc');
    expect(res1.valid).toBe(true);
    expect(res1.kind).toBe('user_profile_url');
    expect(res1.platform).toBe('qqmusic');
    expect(res1.extractedUin).toBe('owEk7ins7K-soc');

    const res2 = validatePlaylistInput('https://y.qq.com/n/ryqq_v2/profile/like/song?uin=owEk7ins7K-soc');
    expect(res2.valid).toBe(true);
    expect(res2.kind).toBe('user_profile_url');
    expect(res2.platform).toBe('qqmusic');
    expect(res2.extractedUin).toBe('owEk7ins7K-soc');
  });

  it('rejects self-origin plugin URLs, bare music homepages, single tracks, and plain text locally', () => {
    const pluginRes = validatePlaylistInput('https://playlistout.lengxiqwq.com/plugins/musicfree/把你的歌单带走-PlaylistOut.js');
    expect(pluginRes.valid).toBe(false);
    expect(pluginRes.reason).toBe('non_playlist_url');

    const homeRes = validatePlaylistInput('https://music.163.com/');
    expect(homeRes.valid).toBe(false);
    expect(homeRes.reason).toBe('non_playlist_url');

    const albumRes = validatePlaylistInput('https://open.spotify.com/album/5xEgbxKk8f0VYkoCuuFZaX');
    expect(albumRes.valid).toBe(false);
    expect(albumRes.reason).toBe('non_playlist_url');

    const trackRes = validatePlaylistInput('https://music.douyin.com/qishui/share/track?track_id=7701914950638536730');
    expect(trackRes.valid).toBe(false);
    expect(trackRes.reason).toBe('non_playlist_url');

    const activityRes = validatePlaylistInput('https://activity.kugou.com/share/v-c7b4da67/index.html?id=8baea95b425d5284a7453ce984c80ea5');
    expect(activityRes.valid).toBe(false);
    expect(activityRes.reason).toBe('non_playlist_url');

    const kuwoSongRes = validatePlaylistInput('http://www.kuwo.cn/yinyue/204740760');
    expect(kuwoSongRes.valid).toBe(false);
    expect(kuwoSongRes.reason).toBe('non_playlist_url');

    const bodianRes = validatePlaylistInput('https://h5app.kuwo.cn/m/bodian/collection.html?uid=20931810&playlistId=59292698');
    expect(bodianRes.valid).toBe(false);
    expect(bodianRes.reason).toBe('non_playlist_url');

    const doubanfmRes = validatePlaylistInput('https://doubanfm.kuwo.cn/m/playlist.html?id=8590588821');
    expect(doubanfmRes.valid).toBe(false);
    expect(doubanfmRes.reason).toBe('non_playlist_url');

    const kuwoShortRes = validatePlaylistInput('https://t.kuwo.cn/abc123');
    expect(kuwoShortRes.valid).toBe(true);
    expect(kuwoShortRes.kind).toBe('short_link');
    expect(kuwoShortRes.platform).toBe('kuwo');

    const plainTextRes = validatePlaylistInput('我为仙帝');
    expect(plainTextRes.valid).toBe(false);
    expect(plainTextRes.reason).toBe('invalid_text');
  });
});

