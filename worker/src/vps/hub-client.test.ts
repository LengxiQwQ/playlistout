import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  createRemoteD1Adapter,
  isRetryableFallbackError,
  requestVpsFallbackResolve,
  setVpsFallbackConfig,
  withVpsHubEnv,
} from './hub-client';
import { ProviderError } from '../models/playlist';
import type { Env } from '../env';

describe('VPS Hub client & RemoteD1Adapter', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    setVpsFallbackConfig(null);
  });

  it('returns original env when VPS_HUB_URL or VPS_HUB_SECRET is missing', () => {
    const mockDb = {} as D1Database;
    const env: Env = { DB: mockDb };
    expect(withVpsHubEnv(env)).toBe(env);
    expect(withVpsHubEnv({ DB: mockDb, VPS_HUB_URL: 'https://hub.example.com' }).DB).toBe(mockDb);
  });

  it('replaces DB binding with RemoteD1Adapter when VPS hub config is valid', () => {
    const mockDb = {} as D1Database;
    const env: Env = {
      DB: mockDb,
      VPS_HUB_URL: 'https://hub.example.com/',
      VPS_HUB_SECRET: 'super-secret',
    };
    const effective = withVpsHubEnv(env);
    expect(effective.DB).not.toBe(mockDb);
    expect(typeof effective.DB?.prepare).toBe('function');
    expect(typeof effective.DB?.batch).toBe('function');
  });

  it('executes first(), all(), run(), and batch() via /internal/db/exec', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body || '{}'));
      if (body.batch) {
        return new Response(
          JSON.stringify({
            success: true,
            results: body.ops.map(() => ({
              success: true,
              results: [],
              meta: { duration: 0.5, changes: 1, last_row_id: 1, changed_db: true, rows_read: 0, rows_written: 1 },
            })),
          }),
          { status: 200 },
        );
      }
      if (body.op?.mode === 'first') {
        return new Response(
          JSON.stringify({
            success: true,
            result: {
              success: true,
              results: [{ count: 42 }],
              first: { count: 42 },
              meta: { duration: 0.3, changes: 0, last_row_id: 0, changed_db: false, rows_read: 1, rows_written: 0 },
            },
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          success: true,
          result: {
            success: true,
            results: [{ id: 1 }, { id: 2 }],
            meta: { duration: 0.4, changes: 0, last_row_id: 0, changed_db: false, rows_read: 2, rows_written: 0 },
          },
        }),
        { status: 200 },
      );
    });

    const db = createRemoteD1Adapter({ url: 'https://hub.example.com', secret: 'sec' });

    const firstRow = await db.prepare('SELECT count FROM t WHERE id = ?1').bind(1).first<{ count: number }>();
    expect(firstRow).toEqual({ count: 42 });

    const firstCol = await db.prepare('SELECT count FROM t WHERE id = ?1').bind(1).first<number>('count');
    expect(firstCol).toBe(42);

    const allRes = await db.prepare('SELECT id FROM t').all<{ id: number }>();
    expect(allRes.results).toEqual([{ id: 1 }, { id: 2 }]);

    const batchRes = await db.batch([
      db.prepare('INSERT INTO t VALUES (?1)').bind('a'),
      db.prepare('INSERT INTO t VALUES (?1)').bind('b'),
    ]);
    expect(batchRes).toHaveLength(2);
    expect(batchRes[0].meta.changes).toBe(1);
    expect(fetchSpy).toHaveBeenCalledTimes(4);
  });

  it('classifies retryable upstream/wind-control errors vs non-retryable client errors', () => {
    expect(isRetryableFallbackError(new ProviderError('UPSTREAM_ERROR', 'blocked', 502))).toBe(true);
    expect(isRetryableFallbackError(new ProviderError('RATE_LIMITED', '429', 429))).toBe(true);
    expect(isRetryableFallbackError(new ProviderError('UPSTREAM_TIMEOUT', 'timeout', 504))).toBe(true);
    expect(isRetryableFallbackError(new ProviderError('PARSE_ERROR', 'empty', 502))).toBe(true);

    expect(isRetryableFallbackError(new ProviderError('PLAYLIST_NOT_FOUND', '404', 404))).toBe(false);
    expect(isRetryableFallbackError(new ProviderError('INVALID_INPUT', 'bad', 400))).toBe(false);
    expect(isRetryableFallbackError(new ProviderError('FORBIDDEN', '403', 403))).toBe(false);
  });

  it('requests VPS fallback resolve when configured', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            platform: 'netease',
            playlist: {
              id: '123',
              name: 'Test',
              platform: 'netease',
              tracks: [],
            },
          },
        }),
        { status: 200 },
      ),
    );

    setVpsFallbackConfig({ url: 'https://hub.example.com', secret: 'sec' });
    const res = await requestVpsFallbackResolve({
      rawInput: 'https://music.163.com/playlist?id=123',
      platform: 'netease',
    });
    expect(res?.platform).toBe('netease');
    expect(res?.playlist.id).toBe('123');
  });
});
