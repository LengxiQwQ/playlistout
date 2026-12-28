import { describe, it, expect, vi } from 'vitest';
import {
  isPlainNonPlaylistNoise,
  isSelfOriginInputUrl,
  isKnownNonPlaylistMusicUrl,
  isReportableAutoFeedback,
} from './input-noise';
import { submitFeedback, sanitizeFeedbackUrl } from './feedback-service';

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
    expect(isReportableAutoFeedback('http://www.kuwo.cn/yinyue/204740760', 'INVALID_INPUT')).toBe(false);
    expect(isReportableAutoFeedback('https://h5app.kuwo.cn/m/bodian/collection.html?uid=20931810&playlistId=59292698', 'INVALID_INPUT')).toBe(false);
    expect(isReportableAutoFeedback('https://doubanfm.kuwo.cn/m/playlist.html?id=8590588821', 'INVALID_INPUT')).toBe(false);
    expect(
      isReportableAutoFeedback('https://163cn.tv/bm1PyWLG', 'INVALID_INPUT', {
        isNonPlaylistResource: true,
      }),
    ).toBe(false);
    // Short links remain reportable if they fail unexpectedly
    expect(isKnownNonPlaylistMusicUrl('https://t.kuwo.cn/abcde')).toBe(false);
    expect(isKnownNonPlaylistMusicUrl('https://v.douyin.com/abcde/')).toBe(false);
  });

  it('never records risk-control, rate-limit, or upstream errors into parse_feedback', async () => {
    expect(
      isReportableAutoFeedback('https://y.qq.com/n/ryqq/playlist/9044196528', 'UPSTREAM_ERROR', {
        failureClass: 'upstream',
      }),
    ).toBe(false);
    expect(
      isReportableAutoFeedback('https://y.qq.com/n/ryqq/playlist/9044196528', 'PARSE_ERROR', {
        failureClass: 'rate_limit',
      }),
    ).toBe(false);
    expect(
      isReportableAutoFeedback('https://music.163.com/playlist?id=123456', 'PARSE_ERROR', {
        errorMessage: '上游触发风控限制，请稍后重试',
      }),
    ).toBe(false);

    const mockPrepare = vi.fn();
    const mockDb = { prepare: mockPrepare } as unknown as D1Database;
    const res = await submitFeedback(mockDb, 'https://y.qq.com/n/ryqq/playlist/9044196528', 'UPSTREAM_ERROR', 'qqmusic');
    expect(res).toEqual({ alreadyReported: false, reportCount: 0 });
    expect(mockPrepare).not.toHaveBeenCalled();
  });

  it('sanitizes share-text wrappers, redacts user identifiers/tokens, and omits city in parse_feedback', async () => {
    const cleaned = sanitizeFeedbackUrl(
      '分享用户昵称创建的歌单「私密列表」: https://i.y.qq.com/n2/m/share/details/taoge.html?id=123&hostuin=987654321&token=secret_abc (来自@QQ音乐)',
    );
    expect(cleaned).toBe(
      'https://i.y.qq.com/n2/m/share/details/taoge.html?id=123&hostuin=[REDACTED]&token=[REDACTED]',
    );

    const binds: unknown[][] = [];
    const mockDb = {
      prepare() {
        return {
          bind(...args: unknown[]) {
            binds.push(args);
            return this;
          },
          async first() {
            return null;
          },
          async run() {
            return { meta: { changes: 1 } };
          },
        };
      },
    } as unknown as D1Database;

    await submitFeedback(
      mockDb,
      'https://m.kugou.com/songlist/?listid=1&userid=556677&kugou_token=abc123',
      'PARSE_ERROR',
      'kugou',
      { country: 'CN', region: 'Guangdong', city: 'Shenzhen' },
    );

    const insertBinds = binds[1];
    expect(insertBinds[0]).toBe(
      'https://m.kugou.com/songlist/?listid=1&userid=[REDACTED]&kugou_token=[REDACTED]',
    );
    expect(insertBinds[4]).toBe('CN');
    expect(insertBinds[5]).toBe('Guangdong');
    expect(insertBinds[6]).toBe('UNKNOWN');
  });

  it('rejects bare text, numeric QQ numbers, and encrypted UINs in sanitizeFeedbackUrl and redacts user/profile path segments', async () => {
    expect(sanitizeFeedbackUrl('123456789')).toBe('');
    expect(sanitizeFeedbackUrl('owEk7ins7K-soc')).toBe('');
    expect(sanitizeFeedbackUrl('hello world plain text')).toBe('');
    expect(sanitizeFeedbackUrl('javascript:alert(1)')).toBe('');

    expect(sanitizeFeedbackUrl('https://music.163.com/user/home/1825474783')).toBe(
      'https://music.163.com/user/home/[REDACTED]',
    );
    expect(sanitizeFeedbackUrl('https://music.163.com/#/user/home?id=1825474783')).toBe(
      'https://music.163.com/#/user/home?id=[REDACTED]',
    );
    expect(sanitizeFeedbackUrl('https://y.qq.com/n/ryqq/profile/owEk7ins7K-soc?uin=123456')).toBe(
      'https://y.qq.com/n/ryqq/profile/[REDACTED]?uin=[REDACTED]',
    );
    expect(sanitizeFeedbackUrl('https://alice:secret@music.163.com/playlist?id=2756674066')).toBe(
      'https://music.163.com/playlist?id=2756674066',
    );

    const mockPrepare = vi.fn();
    const mockDb = { prepare: mockPrepare } as unknown as D1Database;
    const res = await submitFeedback(mockDb, '123456789', 'INVALID_INPUT', 'qqmusic');
    expect(res).toEqual({ alreadyReported: false, reportCount: 0 });
    expect(mockPrepare).not.toHaveBeenCalled();
  });
});
