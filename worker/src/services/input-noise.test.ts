import { describe, it, expect } from 'vitest';
import {
  isPlainNonPlaylistNoise,
  isSelfOriginInputUrl,
  isKnownNonPlaylistMusicUrl,
  isReportableAutoFeedback,
} from './input-noise';

describe('input-noise telemetry & auto-feedback guards', () => {
  it('filters plain text noise and self-origin URLs', () => {
    expect(isPlainNonPlaylistNoise('hello world')).toBe(true);
    expect(isPlainNonPlaylistNoise('123456')).toBe(false);
    expect(isSelfOriginInputUrl('https://playlistout.com/?q=123')).toBe(true);
    expect(isReportableAutoFeedback('https://playlistout.com/', 'INVALID_INPUT')).toBe(false);
  });

  it('filters QQ incomplete share links missing playlist id from auto-feedback queue', () => {
    const incompleteQQShare =
      'https://i.y.qq.com/n2/m/share/details/playlist.html?ADTAG=qfshare&hosteuin=ownA7eE57wEF7z';
    expect(
      isReportableAutoFeedback(incompleteQQShare, 'INVALID_INPUT', {
        isMissingPlaylistId: true,
      }),
    ).toBe(false);
  });

  it('continues reporting unexpected playlist URL parse errors', () => {
    expect(
      isReportableAutoFeedback('https://music.apple.com/jp/playlist/foo/pl.u-123', 'INCOMPLETE_PLAYLIST'),
    ).toBe(true);
    expect(isKnownNonPlaylistMusicUrl('https://music.163.com/song?id=123456')).toBe(true);
  });

  it('filters Kugou single-song/channel URLs and QQ listen-together/album URLs from auto-feedback', () => {
    expect(isReportableAutoFeedback('https://m.kugou.com/share/song.html?chain=16GrT29G8V2', 'INVALID_INPUT')).toBe(false);
    expect(isReportableAutoFeedback('https://m.kugou.com/share/?action=single&hash=abc', 'INVALID_INPUT')).toBe(false);
    expect(isReportableAutoFeedback('https://www.kugou.com/songlist/', 'INVALID_INPUT')).toBe(false);
    expect(isReportableAutoFeedback('https://www.kugou.com/yy/html/special.html?id=78803491', 'INVALID_INPUT')).toBe(false);
    expect(isReportableAutoFeedback('https://i.y.qq.com/n2/m/share/listen_together/index.html?songid=123', 'INVALID_INPUT')).toBe(false);
    expect(isReportableAutoFeedback('https://i.y.qq.com/n2/m/share/details/album.html?albumId=63442', 'INVALID_INPUT')).toBe(false);
    // Short links remain reportable if they fail unexpectedly
    expect(isKnownNonPlaylistMusicUrl('https://t.kuwo.cn/abcde')).toBe(false);
    expect(isKnownNonPlaylistMusicUrl('https://v.douyin.com/abcde/')).toBe(false);
  });
});
