import { describe, it, expect, vi, afterEach } from 'vitest';
import { updateFeedbackStatus } from '../api';
import { REMOTE_API_BASE_URL } from '../../api/client';

describe('dashboard API safety', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.unstubAllEnvs();
  });

  it('does NOT fall back PUT updateFeedbackStatus to REMOTE_API_BASE_URL in DEV when local API fails', async () => {
    vi.stubEnv('DEV', true);
    const requestedUrls: string[] = [];
    globalThis.fetch = (async (url: unknown) => {
      requestedUrls.push(String(url));
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;

    await expect(updateFeedbackStatus('secret-token', 42, 'resolved')).rejects.toThrow();

    expect(requestedUrls).toHaveLength(1);
    expect(requestedUrls[0]).not.toContain(REMOTE_API_BASE_URL);
  });
});
