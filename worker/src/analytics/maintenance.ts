/**
 * Scheduled D1 Maintenance Task
 *
 * Prunes ephemeral deduplication hashes, expired rate-limit buckets,
 * high-volume hourly telemetry older than 60 days, and aged quarantine rows.
 */

function utcDateDaysAgo(nowMs: number, days: number): string {
  return new Date(nowMs - days * 86400 * 1000).toISOString().slice(0, 10);
}

export interface MaintenanceSummary {
  ran: boolean;
  prunedTables: string[];
  errors: Array<{ table: string; message: string }>;
}

export async function runScheduledMaintenance(
  db: D1Database | undefined,
  nowMs: number = Date.now(),
): Promise<MaintenanceSummary> {
  if (!db) {
    return { ran: false, prunedTables: [], errors: [] };
  }

  const nowSec = Math.floor(nowMs / 1000);
  const visitorCutoff = utcDateDaysAgo(nowMs, 7);
  const activeCutoff = utcDateDaysAgo(nowMs, 7);
  const rateLimitCutoff = nowSec - 300;
  const hourlyCutoff = utcDateDaysAgo(nowMs, 60);
  const quarantineCutoff = utcDateDaysAgo(nowMs, 90);
  const feedbackClosedCutoff = new Date(nowMs - 30 * 86400 * 1000).toISOString();
  const feedbackMaxCutoff = new Date(nowMs - 90 * 86400 * 1000).toISOString();

  const tasks: Array<{ table: string; sql: string; bindVals: Array<string | number> }> = [
    {
      table: 'daily_visitor_hashes',
      sql: 'DELETE FROM daily_visitor_hashes WHERE date < ?1',
      bindVals: [visitorCutoff],
    },
    {
      table: 'daily_active_hashes',
      sql: 'DELETE FROM daily_active_hashes WHERE date < ?1',
      bindVals: [activeCutoff],
    },
    {
      table: 'security_rate_limits',
      sql: 'DELETE FROM security_rate_limits WHERE reset_at < ?1',
      bindVals: [rateLimitCutoff],
    },
    {
      table: 'analytics_v2_hourly_core',
      sql: 'DELETE FROM analytics_v2_hourly_core WHERE date < ?1',
      bindVals: [hourlyCutoff],
    },
    {
      table: 'quarantined_stats',
      sql: 'DELETE FROM quarantined_stats WHERE incident_date < ?1',
      bindVals: [quarantineCutoff],
    },
    {
      table: 'parse_feedback',
      sql: "DELETE FROM parse_feedback WHERE last_reported_at < ?1 OR (status IN ('resolved', 'ignored') AND last_reported_at < ?2)",
      bindVals: [feedbackMaxCutoff, feedbackClosedCutoff],
    },
  ];

  const prunedTables: string[] = [];
  const errors: Array<{ table: string; message: string }> = [];

  for (const task of tasks) {
    try {
      await db.prepare(task.sql).bind(...task.bindVals).run();
      prunedTables.push(task.table);
    } catch (err: unknown) {
      errors.push({
        table: task.table,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return {
    ran: true,
    prunedTables,
    errors,
  };
}
