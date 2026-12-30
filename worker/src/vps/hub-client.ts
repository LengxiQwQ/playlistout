import { ProviderError, type Playlist } from '../models/playlist';
import type { SupportedPlatform } from '../providers';
import { getVpsHubConfig, type Env, type VpsHubConfig } from '../env';

const DB_EXEC_TIMEOUT_MS = 8_000;
const FALLBACK_RESOLVE_TIMEOUT_MS = 12_000;

let activeVpsFallbackConfig: VpsHubConfig | null = null;

export function setVpsFallbackConfig(config: VpsHubConfig | null): void {
  activeVpsFallbackConfig = config;
}

export function getActiveVpsFallbackConfig(): VpsHubConfig | null {
  return activeVpsFallbackConfig;
}

interface RemoteDbOp {
  sql: string;
  params: unknown[];
  mode: 'first' | 'all' | 'run';
}

interface RemoteDbMeta {
  duration: number;
  changes: number;
  last_row_id: number;
  changed_db: boolean;
  rows_read: number;
  rows_written: number;
  size_after?: number;
}

interface RemoteDbResult {
  success: true;
  results: unknown[];
  first?: unknown;
  meta: RemoteDbMeta;
}

async function postHubJson<T>(
  config: VpsHubConfig,
  path: string,
  body: unknown,
  timeoutMs: number,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${config.url}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-Secret': config.secret,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`VPS Hub ${path} failed with HTTP ${res.status}: ${text.slice(0, 200)}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

class RemoteD1PreparedStatement {
  public readonly sql: string;
  public readonly params: unknown[];
  private readonly config: VpsHubConfig;

  constructor(config: VpsHubConfig, sql: string, params: unknown[] = []) {
    this.config = config;
    this.sql = sql;
    this.params = params;
  }

  bind(...values: unknown[]): D1PreparedStatement {
    return new RemoteD1PreparedStatement(
      this.config,
      this.sql,
      values,
    ) as unknown as D1PreparedStatement;
  }

  async first<T = unknown>(colName?: string): Promise<T | null> {
    const resp = await postHubJson<{ success: boolean; result?: RemoteDbResult }>(
      this.config,
      '/internal/db/exec',
      {
        batch: false,
        op: { sql: this.sql, params: this.params, mode: 'first' } satisfies RemoteDbOp,
      },
      DB_EXEC_TIMEOUT_MS,
    );
    const row = resp.result?.first ?? null;
    if (row === null || row === undefined) return null;
    if (colName && typeof row === 'object') {
      const val = (row as Record<string, unknown>)[colName];
      return (val === undefined ? null : val) as T | null;
    }
    return row as T;
  }

  async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    const resp = await postHubJson<{ success: boolean; result?: RemoteDbResult }>(
      this.config,
      '/internal/db/exec',
      {
        batch: false,
        op: { sql: this.sql, params: this.params, mode: 'all' } satisfies RemoteDbOp,
      },
      DB_EXEC_TIMEOUT_MS,
    );
    const result = resp.result!;
    return {
      success: true,
      results: (result.results || []) as T[],
      meta: {
        size_after: 0,
        ...result.meta,
      },
    };
  }

  async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    const resp = await postHubJson<{ success: boolean; result?: RemoteDbResult }>(
      this.config,
      '/internal/db/exec',
      {
        batch: false,
        op: { sql: this.sql, params: this.params, mode: 'run' } satisfies RemoteDbOp,
      },
      DB_EXEC_TIMEOUT_MS,
    );
    const result = resp.result!;
    return {
      success: true,
      results: (result.results || []) as T[],
      meta: {
        size_after: 0,
        ...result.meta,
      },
    };
  }

  async raw<T = unknown[]>(options?: { columnNames?: boolean }): Promise<T[]> {
    const allRes = await this.all<Record<string, unknown>>();
    const rows = allRes.results || [];
    if (rows.length === 0) return [];
    const cols = Object.keys(rows[0]);
    const data = rows.map((row) => cols.map((col) => row[col]));
    if (options?.columnNames) {
      return [cols, ...data] as unknown as T[];
    }
    return data as unknown as T[];
  }
}

export function createRemoteD1Adapter(config: VpsHubConfig): D1Database {
  const adapter = {
    prepare(query: string): D1PreparedStatement {
      return new RemoteD1PreparedStatement(config, query) as unknown as D1PreparedStatement;
    },
    async batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
      if (!statements.length) return [];
      const ops: RemoteDbOp[] = statements.map((stmt) => {
        const remote = stmt as unknown as RemoteD1PreparedStatement;
        return {
          sql: remote.sql,
          params: remote.params,
          mode: 'run',
        };
      });
      const resp = await postHubJson<{ success: boolean; results?: RemoteDbResult[] }>(
        config,
        '/internal/db/exec',
        { batch: true, ops },
        DB_EXEC_TIMEOUT_MS,
      );
      return (resp.results || []).map((r) => ({
        success: true,
        results: (r.results || []) as T[],
        meta: {
          size_after: 0,
          ...r.meta,
        },
      }));
    },
    async exec(query: string): Promise<D1ExecResult> {
      const resp = await postHubJson<{ success: boolean; result?: RemoteDbResult }>(
        config,
        '/internal/db/exec',
        {
          batch: false,
          op: { sql: query, params: [], mode: 'run' } satisfies RemoteDbOp,
        },
        DB_EXEC_TIMEOUT_MS,
      );
      return {
        count: 1,
        duration: resp.result?.meta.duration ?? 0,
      };
    },
    async dump(): Promise<ArrayBuffer> {
      throw new Error('D1 dump() is not supported on RemoteD1Adapter.');
    },
  };

  return adapter as unknown as D1Database;
}

/**
 * Returns an Env whose `DB` binding transparently targets the self-hosted VPS
 * SQLite hub when VPS_HUB_URL + VPS_HUB_SECRET are configured. Falls back to
 * the original env (D1 or test mock) otherwise.
 */
export function withVpsHubEnv(env: Env): Env {
  const config = getVpsHubConfig(env);
  if (!config) return env;
  return {
    ...env,
    DB: createRemoteD1Adapter(config),
  };
}

const NON_RETRYABLE_ERROR_CODES = new Set([
  'INVALID_INPUT',
  'UNSUPPORTED_URL',
  'UNSUPPORTED_PLATFORM',
  'PLAYLIST_NOT_FOUND',
  'USER_NOT_FOUND',
  'AMBIGUOUS_INPUT',
  'AUTH_REQUIRED',
  'PRIVATE_PLAYLIST',
  'FORBIDDEN',
]);

/**
 * Decides whether a primary Worker provider failure looks like upstream
 * rate-limiting, wind-control, or transient network trouble that warrants
 * a single retry via the VPS fallback egress.
 */
export function isRetryableFallbackError(err: unknown): boolean {
  if (err instanceof ProviderError) {
    if (NON_RETRYABLE_ERROR_CODES.has(err.code)) return false;
    if (err.statusCode === 400 || err.statusCode === 401 || err.statusCode === 404 || err.statusCode === 409) {
      return false;
    }
    return (
      err.code === 'UPSTREAM_ERROR' ||
      err.code === 'UPSTREAM_TIMEOUT' ||
      err.code === 'RATE_LIMITED' ||
      err.code === 'PARSE_ERROR' ||
      err.statusCode === 403 ||
      err.statusCode === 412 ||
      err.statusCode === 429 ||
      err.statusCode >= 500
    );
  }
  return err instanceof Error;
}

export interface VpsFallbackResolvePayload {
  rawInput: string;
  platform: SupportedPlatform;
  channel?: string | null;
  appleNames?: string | null;
  auth?: {
    token?: string;
    userid?: string;
  };
}

export async function requestVpsFallbackResolve(
  payload: VpsFallbackResolvePayload,
  configOverride?: VpsHubConfig | null,
): Promise<{ playlist: Playlist; platform: SupportedPlatform } | null> {
  const config = configOverride !== undefined ? configOverride : activeVpsFallbackConfig;
  if (!config) return null;

  try {
    const resp = await postHubJson<{
      success?: boolean;
      data?: { playlist: Playlist; platform: SupportedPlatform };
    }>(config, '/internal/fallback/resolve', payload, FALLBACK_RESOLVE_TIMEOUT_MS);

    if (resp?.success && resp.data?.playlist) {
      return {
        playlist: resp.data.playlist,
        platform: resp.data.platform || payload.platform,
      };
    }
    return null;
  } catch (err: unknown) {
    console.warn(
      '[vps-fallback] Fallback resolve failed:',
      err instanceof Error ? err.message : String(err),
    );
    return null;
  }
}
