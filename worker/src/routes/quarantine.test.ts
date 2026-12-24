import { describe, it, expect, beforeEach } from 'vitest';
import { handleInternalQuarantine } from './quarantine';
import { resetRateLimits } from '../security/rate-limit';
import type { Env } from '../index';

async function mockCompare(a: string, b: string): Promise<boolean> {
  return a === b;
}

describe('handleInternalQuarantine', () => {
  const adminToken = 'secret-test-token-12345';

  beforeEach(() => {
    resetRateLimits();
  });

  it('returns 503 if INSIGHTS_ADMIN_TOKEN is missing in env', async () => {
    const req = new Request('https://api.playlistout.com/api/internal/quarantine', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const env: Env = {};
    const res = await handleInternalQuarantine(req, env, {}, mockCompare);
    expect(res.status).toBe(503);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe('SERVICE_UNAVAILABLE');
  });

  it('returns 401 if Authorization header is missing', async () => {
    const req = new Request('https://api.playlistout.com/api/internal/quarantine');
    const env: Env = { INSIGHTS_ADMIN_TOKEN: adminToken };
    const res = await handleInternalQuarantine(req, env, {}, mockCompare);
    expect(res.status).toBe(401);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe('UNAUTHORIZED');
  });

  it('returns 401 if Authorization token is invalid', async () => {
    const req = new Request('https://api.playlistout.com/api/internal/quarantine', {
      headers: { Authorization: 'Bearer wrong-token' },
    });
    const env: Env = { INSIGHTS_ADMIN_TOKEN: adminToken };
    const res = await handleInternalQuarantine(req, env, {}, mockCompare);
    expect(res.status).toBe(401);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe('UNAUTHORIZED');
  });

  it('returns 405 if HTTP method is not GET', async () => {
    const req = new Request('https://api.playlistout.com/api/internal/quarantine', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const env: Env = { INSIGHTS_ADMIN_TOKEN: adminToken };
    const res = await handleInternalQuarantine(req, env, {}, mockCompare);
    expect(res.status).toBe(405);
  });

  it('returns empty list if DB is undefined or table does not exist', async () => {
    const req = new Request('https://api.playlistout.com/api/internal/quarantine', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const env: Env = { INSIGHTS_ADMIN_TOKEN: adminToken };
    const res = await handleInternalQuarantine(req, env, {}, mockCompare);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { success: boolean; data: { quarantine: unknown[]; totalRecords: number } };
    expect(body.success).toBe(true);
    expect(body.data.quarantine).toEqual([]);
    expect(body.data.totalRecords).toBe(0);
  });

  it('returns quarantined records when table exists', async () => {
    const mockRows = [
      {
        id: 1,
        incident_date: '2026-10-02',
        batch_id: 'crawler_quarantine_20261002_001',
        source_table: 'daily_geo_stats',
        original_record_id: 'geo_123',
        reason: 'crawler_script_abuse_chengdu_api',
        count: 425,
        raw_payload: '{"country":"CN","city":"Chengdu"}',
        quarantined_at: '2026-10-02T21:00:00Z',
      },
    ];

    const mockSummary = [
      {
        incident_date: '2026-10-02',
        batch_id: 'crawler_quarantine_20261002_001',
        reason: 'crawler_script_abuse_chengdu_api',
        source_table: 'daily_geo_stats',
        records_count: 1,
        total_events: 425,
      },
    ];

    const mockDb: any = {
      prepare(sql: string) {
        return {
          bind(..._args: any[]) {
            return this;
          },
          async first<T = any>() {
            if (sql.includes('sqlite_master')) {
              return { name: 'quarantined_stats' } as T;
            }
            if (sql.includes('SELECT count(*) as total_records')) {
              return { total_records: 1, total_events: 425 } as T;
            }
            return null;
          },
          async all() {
            if (sql.includes('GROUP BY')) {
              return { results: mockSummary };
            }
            return { results: mockRows };
          },
        };
      },
    };

    const req = new Request('https://api.playlistout.com/api/internal/quarantine?reason=crawler_script_abuse_chengdu_api', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const env: Env = { INSIGHTS_ADMIN_TOKEN: adminToken, DB: mockDb };
    const res = await handleInternalQuarantine(req, env, {}, mockCompare);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      success: boolean;
      data: {
        quarantine: typeof mockRows;
        summary: typeof mockSummary;
        totalRecords: number;
        totalEvents: number;
      };
    };
    expect(body.success).toBe(true);
    expect(body.data.quarantine.length).toBe(1);
    expect(body.data.quarantine[0].id).toBe(1);
    expect(body.data.totalRecords).toBe(1);
    expect(body.data.totalEvents).toBe(425);
  });

  it('applies from/to dates to rows, summary, and totals', async () => {
    const seen: Array<{ sql: string; binds: unknown[] }> = [];
    const mockDb: any = {
      prepare(sql: string) {
        let binds: unknown[] = [];
        return {
          bind(...args: unknown[]) {
            binds = args;
            return this;
          },
          async first<T = any>() {
            seen.push({ sql, binds });
            if (sql.includes('sqlite_master')) {
              return { name: 'quarantined_stats' } as T;
            }
            return { total_records: 0, total_events: 0 } as T;
          },
          async all() {
            seen.push({ sql, binds });
            return { results: [] };
          },
        };
      },
    };

    const req = new Request(
      'https://api.playlistout.com/api/internal/quarantine?from=2026-10-03&to=2026-10-01',
      { headers: { Authorization: `Bearer ${adminToken}` } },
    );
    const env: Env = { INSIGHTS_ADMIN_TOKEN: adminToken, DB: mockDb };
    const res = await handleInternalQuarantine(req, env, {}, mockCompare);
    expect(res.status).toBe(200);

    const filtered = seen.filter((entry) => entry.sql.includes('incident_date >= ?'));
    expect(filtered.length).toBe(3);
    for (const entry of filtered) {
      expect(entry.sql).toContain('incident_date <= ?');
      if (entry.sql.includes('LIMIT ?')) {
        expect(entry.binds).toEqual(['2026-10-01', '2026-10-03', 200]);
      } else {
        expect(entry.binds).toEqual(['2026-10-01', '2026-10-03']);
      }
    }
  });

  it('safely defaults non-numeric limit and does not leak raw database errors', async () => {
    const seenLimits: unknown[] = [];
    const mockDb: any = {
      prepare(sql: string) {
        return {
          bind(...args: unknown[]) {
            if (sql.includes('LIMIT ?')) {
              seenLimits.push(args[args.length - 1]);
            }
            return this;
          },
          async first() {
            if (sql.includes('sqlite_master')) return { name: 'quarantined_stats' };
            return { total_records: 0, total_events: 0 };
          },
          async all() {
            return { results: [] };
          },
        };
      },
    };

    const nanReq = new Request('https://api.playlistout.com/api/internal/quarantine?limit=abc', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const nanRes = await handleInternalQuarantine(nanReq, { INSIGHTS_ADMIN_TOKEN: adminToken, DB: mockDb }, {}, mockCompare);
    expect(nanRes.status).toBe(200);
    expect(seenLimits).toEqual([200]);

    const brokenDb: any = {
      prepare() {
        throw new Error('SQLITE_ERROR: internal schema detail');
      },
    };
    const errReq = new Request('https://api.playlistout.com/api/internal/quarantine', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const errRes = await handleInternalQuarantine(errReq, { INSIGHTS_ADMIN_TOKEN: adminToken, DB: brokenDb }, {}, mockCompare);
    expect(errRes.status).toBe(500);
    const errBody = (await errRes.json()) as { error: { message: string } };
    expect(errBody.error.message).not.toContain('SQLITE_ERROR');
  });

  it('authenticates successfully with DASHBOARD_PASSWORD when INSIGHTS_ADMIN_TOKEN is omitted', async () => {
    const customPassword = 'my-custom-dashboard-pass-2026';
    const req = new Request('https://api.playlistout.com/api/internal/quarantine', {
      headers: { Authorization: `Bearer ${customPassword}` },
    });
    const env: Env = { DASHBOARD_PASSWORD: customPassword };
    const res = await handleInternalQuarantine(req, env, {}, mockCompare);
    expect(res.status).toBe(200);
  });

  it('locks out an IP with 429 and Retry-After after 10 failed auth attempts', async () => {
    const env: Env = { INSIGHTS_ADMIN_TOKEN: adminToken };
    const attackerIp = '198.51.100.250';

    for (let i = 0; i < 10; i++) {
      const badReq = new Request('https://api.playlistout.com/api/internal/quarantine', {
        headers: {
          'cf-connecting-ip': attackerIp,
          Authorization: 'Bearer wrong-token',
        },
      });
      const badRes = await handleInternalQuarantine(badReq, env, {}, mockCompare);
      expect(badRes.status).toBe(401);
    }

    // Even a valid token from the locked-out IP is rejected with 429 during cooldown
    const lockedReq = new Request('https://api.playlistout.com/api/internal/quarantine', {
      headers: {
        'cf-connecting-ip': attackerIp,
        Authorization: `Bearer ${adminToken}`,
      },
    });
    const lockedRes = await handleInternalQuarantine(lockedReq, env, {}, mockCompare);
    expect(lockedRes.status).toBe(429);
    expect(Number(lockedRes.headers.get('Retry-After'))).toBeGreaterThan(0);
  });
});
