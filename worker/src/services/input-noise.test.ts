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
});
