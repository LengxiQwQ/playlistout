import { describe, it, expect } from 'vitest';
import { isKugouAuthError, resolveErrorMessage } from './errors';
import { zhCN } from '../i18n/zh-CN';

describe('isKugouAuthError', () => {
  it('returns true for explicit authRequired and auth_required/auth_invalid reasons', () => {
    expect(
      isKugouAuthError({
        code: 'FORBIDDEN',
        message: 'Requires auth',
        details: { authRequired: true, platform: 'kugou' },
      }),
    ).toBe(true);
    expect(
      isKugouAuthError({
        code: 'FORBIDDEN',
        message: 'Session invalid',
        details: { reason: 'auth_invalid', platform: 'kugou' },
      }),
    ).toBe(true);
    expect(
      isKugouAuthError({
        code: 'FORBIDDEN',
        message: 'Kugou session expired or rejected by upstream service.',
      }),
    ).toBe(true);
  });

  it('does NOT misclassify non-auth errors that merely include details.platform === kugou', () => {
    expect(
      isKugouAuthError({
        code: 'PLAYLIST_NOT_FOUND',
        message: 'Playlist not found',
        details: { platform: 'kugou' },
      }),
    ).toBe(false);
    expect(
      isKugouAuthError({
        code: 'UPSTREAM_ERROR',
        message: 'Upstream 502',
        details: { platform: 'kugou' },
      }),
    ).toBe(false);
    expect(
      isKugouAuthError({
        code: 'INVALID_INPUT',
        message: 'Missing playlist id',
        details: { reason: 'missing_playlist_id', platform: 'kugou', fallbackUserId: '123' },
      }),
    ).toBe(false);
    expect(
      isKugouAuthError({
        code: 'FORBIDDEN',
        message: 'KuGou private playlist',
        details: { reason: 'private_playlist', platform: 'kugou' },
      }),
    ).toBe(false);

    expect(
      resolveErrorMessage(
        {
          code: 'PLAYLIST_NOT_FOUND',
          message: 'Not found',
          details: { platform: 'kugou' },
        },
        zhCN,
      ),
    ).toBe(zhCN.errors.playlistNotFound);
  });
});
