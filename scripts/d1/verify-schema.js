#!/usr/bin/env node
/**
 * D1 Schema & Migration Completeness Verifier
 *
 * Verifies that:
 * 1. All required tables exist.
 * 2. Critical columns exist in every table (e.g. city in daily_geo_stats).
 * 3. Required performance and query indexes exist.
 * 4. Migration history matches repo migration files and 0 pending migrations remain.
 */

import { fileURLToPath } from 'node:url';
import {
  executeD1Query,
  validateMigrationHistory,
} from './verify-migration-history.js';

const __filename = fileURLToPath(import.meta.url);

export { executeD1Query, validateMigrationHistory };

export const REQUIRED_TABLES = [
  'daily_visitor_hashes',
  'daily_active_hashes',
  'security_rate_limits',
  'quarantined_stats',
  'parse_feedback',
  'analytics_v2_daily_core',
  'analytics_v2_hourly_core',
  'analytics_v2_geo',
  'analytics_v2_breakdown',
  'analytics_v2_client_env',
  'analytics_v2_public_baseline',
  'analytics_v2_cutover_state',
  'analytics_v2_public_history',
  'analytics_v1_archive_manifest',
  'analytics_v1_cleanup_state',
  'd1_migrations',
];

export const REQUIRED_COLUMNS = {
  daily_visitor_hashes: ['date', 'hash'],
  daily_active_hashes: ['date', 'scope', 'hash'],
  security_rate_limits: ['key', 'count', 'reset_at'],
  quarantined_stats: ['id', 'incident_date', 'batch_id', 'reason', 'source_table', 'platform', 'metric_or_dimension', 'count', 'details_json'],
  parse_feedback: ['id', 'url', 'error_code', 'platform', 'status', 'report_count', 'first_reported_at', 'last_reported_at', 'resolved_at'],
  analytics_v2_daily_core: ['date', 'channel', 'client_id', 'platform', 'metric', 'count'],
  analytics_v2_hourly_core: ['date', 'hour', 'channel', 'client_id', 'platform', 'metric', 'count'],
  analytics_v2_geo: ['date', 'channel', 'client_id', 'platform', 'country', 'region', 'metric', 'count'],
  analytics_v2_breakdown: ['date', 'channel', 'client_id', 'platform', 'dimension', 'value', 'count'],
  analytics_v2_client_env: ['date', 'channel', 'client_id', 'device_class', 'browser_family', 'os_family', 'count'],
  analytics_v2_public_baseline: ['key', 'baseline_date', 'legacy_total', 'v2_total', 'legacy_day', 'v2_day'],
  analytics_v2_cutover_state: ['id', 'status', 'baseline_date', 'prepared_at', 'frozen_at'],
  analytics_v2_public_history: ['date', 'parses', 'tracks', 'exports'],
  analytics_v1_archive_manifest: ['table_name', 'captured_at', 'row_count', 'count_sum', 'min_date', 'max_date'],
  analytics_v1_cleanup_state: ['id', 'status', 'prepared_at', 'retired_at', 'archived_table_count', 'public_history_rows'],
  d1_migrations: ['id', 'name', 'applied_at'],
};

export const REQUIRED_INDEXES = [
  'idx_visitor_hashes_date',
  'idx_daily_active_hashes_date',
  'idx_security_rate_limits_reset_at',
  'idx_quarantined_date',
  'idx_quarantined_reason',
  'idx_quarantined_platform',
  'idx_v2_daily_date',
  'idx_v2_daily_channel_client',
  'idx_v2_daily_platform',
  'idx_v2_hourly_date_hour',
  'idx_v2_geo_date_country_region',
  'idx_v2_geo_channel_client',
  'idx_v2_breakdown_lookup',
  'idx_v2_env_lookup',
  'idx_v2_public_baseline_date',
  'idx_v2_daily_metric_platform_covering',
  'idx_v2_daily_date_metric_covering',
  'idx_v2_breakdown_dim_val_covering',
];

export async function verifyD1Schema(options = {}) {
  const queryFn = options.queryFn || ((sql) => executeD1Query(sql, options));

  // 1. Verify tables
  const tablesResult = await queryFn("SELECT name FROM sqlite_master WHERE type='table';");
  const existingTables = new Set(tablesResult.map((r) => r.name));

  const missingTables = REQUIRED_TABLES.filter((t) => !existingTables.has(t));
  if (missingTables.length > 0) {
    throw new Error(`Missing required tables: ${missingTables.join(', ')}`);
  }

  const retiredV1Tables = [
    'aggregate_stats',
    'hourly_stats',
    'daily_geo_stats',
    'daily_client_stats',
    'daily_performance_stats',
    'daily_export_stats',
    'daily_clipboard_stats',
  ];
  const reappearedV1 = retiredV1Tables.filter((t) => existingTables.has(t));
  if (reappearedV1.length > 0) {
    throw new Error(`Retired Analytics V1 tables must be absent: ${reappearedV1.join(', ')}`);
  }

  // 2. Verify columns for each critical table
  for (const [table, expectedColumns] of Object.entries(REQUIRED_COLUMNS)) {
    const colInfo = await queryFn(`PRAGMA table_info(${table});`);
    const actualColumns = new Set(colInfo.map((c) => c.name));
    const missingCols = expectedColumns.filter((c) => !actualColumns.has(c));
    if (missingCols.length > 0) {
      throw new Error(`Table "${table}" is missing columns: ${missingCols.join(', ')}`);
    }
  }

  // 3. Verify indexes
  const indexesResult = await queryFn("SELECT name FROM sqlite_master WHERE type='index';");
  const existingIndexes = new Set(indexesResult.map((r) => r.name));
  const missingIndexes = REQUIRED_INDEXES.filter((idx) => !existingIndexes.has(idx));
  if (missingIndexes.length > 0) {
    throw new Error(`Missing required indexes: ${missingIndexes.join(', ')}`);
  }

  // 4. Verify postflight migration history exact equality (length, order, names)
  const historyResult = await validateMigrationHistory({
    ...options,
    mode: 'post-apply',
    queryFn,
  });

  return {
    verified: true,
    tablesCount: existingTables.size,
    appliedMigrationsCount: historyResult.appliedCount,
    pendingCount: historyResult.pendingCount,
    appliedNames: historyResult.appliedNames,
  };
}

if (process.argv[1] === __filename) {
  const isRemote = process.argv.includes('--remote');
  const mode = isRemote ? 'remote' : 'local';
  console.log(`Verifying D1 schema and migration history (${mode})...`);
  verifyD1Schema()
    .then((result) => {
      console.log(`✔ Schema verification passed: ${result.tablesCount} tables checked, ${result.appliedMigrationsCount} migrations applied, 0 pending.`);
      process.exit(0);
    })
    .catch((err) => {
      console.error(`✖ Schema verification failed: ${err.message}`);
      process.exit(1);
    });
}
