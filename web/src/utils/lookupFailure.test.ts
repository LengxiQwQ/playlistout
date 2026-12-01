import { describe, it, expect } from 'vitest';
import type { ApiResponse } from '../api/types';
import { pickLookupFailure, isNotFoundClassError } from './lookupFailure';

const notFound = { code: 'PLAYLIST_NOT_FOUND', message: '均未找到' };
const fail = (code: string, extra: Record<string, unknown> = {}): ApiResponse<unknown> => ({
  success: false,
  error: { code, message: code, ...extra },
});

describe('pickLookupFailure', () => {
  it('returns the not-found message only when every failure is a not-found class error', () => {
    expect(pickLookupFailure([fail('PLAYLIST_NOT_FOUND'), fail('USER_NOT_FOUND'), fail('INVALID_INPUT')], notFound)).toBe(notFound);
    // Successful-but-empty responses also count as not found.
    expect(pickLookupFailure([{ success: true, data: {} }, fail('USER_NOT_FOUND')], notFound)).toBe(notFound);
  });

  it('prefers RATE_LIMITED over everything else and keeps the longest retryAfter', () => {
    const picked = pickLookupFailure(
      [fail('PLAYLIST_NOT_FOUND'), fail('RATE_LIMITED', { retryAfter: 5 }), fail('NETWORK_ERROR'), fail('RATE_LIMITED', { retryAfter: 30 })],
      notFound,
    );
    expect(picked.code).toBe('RATE_LIMITED');
    expect((picked as { retryAfter?: number }).retryAfter).toBe(30);
  });

  it('prefers UPSTREAM_* / NETWORK_ERROR over not-found', () => {
    expect(pickLookupFailure([fail('USER_NOT_FOUND'), fail('UPSTREAM_TIMEOUT')], notFound).code).toBe('UPSTREAM_TIMEOUT');
    expect(pickLookupFailure([fail('PLAYLIST_NOT_FOUND'), fail('NETWORK_ERROR')], notFound).code).toBe('NETWORK_ERROR');
  });

  it('surfaces other non-not-found errors instead of claiming nothing exists', () => {
    expect(pickLookupFailure([fail('PLAYLIST_NOT_FOUND'), fail('FORBIDDEN')], notFound).code).toBe('FORBIDDEN');
  });

  it('treats unexpected thrown lookups (null) as network failures', () => {
    expect(pickLookupFailure([null, fail('PLAYLIST_NOT_FOUND')], notFound).code).toBe('NETWORK_ERROR');
  });

  it('classifies not-found codes', () => {
    expect(isNotFoundClassError({ code: 'USER_NOT_FOUND', message: '' })).toBe(true);
    expect(isNotFoundClassError({ code: 'RATE_LIMITED', message: '' })).toBe(false);
  });
});
