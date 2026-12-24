import { describe, it, expect } from 'vitest';
import { runScheduledMaintenance } from './maintenance';

describe('Scheduled D1 Maintenance', () => {
  it('prunes all five bounded ephemeral/aged tables with expected cutoffs', async () => {
    const calls: Array<{ sql: string; binds: unknown[] }> = [];
    const mockDb = {
      prepare(sql: string) {
        const entry = { sql, binds: [] as unknown[] };
        calls.push(entry);
        return {
          bind(...args: unknown[]) {
            entry.binds = args;
            return this;
          },
          async run() {
            return { meta: { changes: 0 } };
          },
        };
      },
    } as unknown as D1Database;

    const fixedNow = Date.UTC(2026, 11, 1, 3, 0, 0); // 2026-12-01T03:00:00Z
    const result = await runScheduledMaintenance(mockDb, fixedNow);

    expect(result.ran).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.prunedTables).toEqual([
      'daily_visitor_hashes',
      'daily_active_hashes',
      'security_rate_limits',
      'analytics_v2_hourly_core',
      'quarantined_stats',
      'parse_feedback',
    ]);
    expect(calls[0].binds[0]).toBe('2026-11-24'); // 7 days ago
    expect(calls[3].binds[0]).toBe('2026-10-02'); // 60 days ago
    expect(calls[4].binds[0]).toBe('2026-09-02'); // 90 days ago
    expect(calls[5].binds[0]).toBe('2026-09-02T03:00:00.000Z'); // 90 days ago
    expect(calls[5].binds[1]).toBe('2026-11-01T03:00:00.000Z'); // 30 days ago
  });
});
