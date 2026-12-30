import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export type DbExecMode = 'first' | 'all' | 'run';

export interface DbExecOp {
  sql: string;
  params?: unknown[];
  mode: DbExecMode;
}

export interface DbExecResult {
  success: true;
  results: unknown[];
  first?: unknown;
  meta: {
    duration: number;
    changes: number;
    last_row_id: number;
    changed_db: boolean;
    rows_read: number;
    rows_written: number;
  };
}

const FORBIDDEN_SQL_PATTERNS = [
  /\bATTACH\s+DATABASE\b/i,
  /\bDETACH\s+DATABASE\b/i,
  /\bLOAD_EXTENSION\b/i,
  /\bVACUUM\s+INTO\b/i,
];

function assertSafeSql(sql: string): void {
  const trimmed = sql.trim();
  if (!trimmed) {
    throw new Error('Empty SQL statement.');
  }
  for (const pattern of FORBIDDEN_SQL_PATTERNS) {
    if (pattern.test(trimmed)) {
      throw new Error('Forbidden SQL operation.');
    }
  }
}

function normalizeParams(params?: unknown[]): unknown[] {
  if (!Array.isArray(params) || params.length === 0) return [];
  return params.map((value) => {
    if (value === undefined) return null;
    if (typeof value === 'boolean') return value ? 1 : 0;
    return value;
  });
}

/**
 * Rewrites SQLite numbered positional placeholders (?1, ?2, ...) into plain `?`
 * placeholders and expands the parameter array accordingly, because better-sqlite3
 * rejects numbered `?NNN` placeholders with "Too many parameter values were provided".
 * Safely skips single-quoted strings, double-quoted identifiers, and SQL comments.
 */
export function rewriteNumberedPlaceholders(
  sql: string,
  params: unknown[],
): { sql: string; params: unknown[] } {
  let out = '';
  const expanded: unknown[] = [];
  let seqIndex = 0;
  let i = 0;
  const len = sql.length;

  while (i < len) {
    const ch = sql[i];

    // Single-quoted string literal
    if (ch === "'") {
      out += ch;
      i += 1;
      while (i < len) {
        out += sql[i];
        if (sql[i] === "'") {
          if (i + 1 < len && sql[i + 1] === "'") {
            out += sql[i + 1];
            i += 2;
            continue;
          }
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }

    // Double-quoted identifier
    if (ch === '"') {
      out += ch;
      i += 1;
      while (i < len) {
        out += sql[i];
        if (sql[i] === '"') {
          if (i + 1 < len && sql[i + 1] === '"') {
            out += sql[i + 1];
            i += 2;
            continue;
          }
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }

    // Line comment --
    if (ch === '-' && i + 1 < len && sql[i + 1] === '-') {
      while (i < len && sql[i] !== '\n') {
        out += sql[i];
        i += 1;
      }
      continue;
    }

    // Block comment /* ... */
    if (ch === '/' && i + 1 < len && sql[i + 1] === '*') {
      out += '/*';
      i += 2;
      while (i < len) {
        if (sql[i] === '*' && i + 1 < len && sql[i + 1] === '/') {
          out += '*/';
          i += 2;
          break;
        }
        out += sql[i];
        i += 1;
      }
      continue;
    }

    // Placeholder ? or ?NNN
    if (ch === '?') {
      let j = i + 1;
      while (j < len && sql[j] >= '0' && sql[j] <= '9') {
        j += 1;
      }
      if (j > i + 1) {
        const num = parseInt(sql.slice(i + 1, j), 10);
        expanded.push(num >= 1 && num <= params.length ? params[num - 1] : null);
        out += '?';
        i = j;
        continue;
      }
      expanded.push(seqIndex < params.length ? params[seqIndex] : null);
      seqIndex += 1;
      out += '?';
      i += 1;
      continue;
    }

    out += ch;
    i += 1;
  }

  return { sql: out, params: expanded };
}

export class HubDatabase {
  private readonly db: Database.Database;

  constructor(dbPath: string) {
    mkdirSync(dirname(dbPath), { recursive: true });
    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('synchronous = NORMAL');
    this.db.pragma('busy_timeout = 5000');
    this.db.pragma('temp_store = MEMORY');
    this.db.pragma('foreign_keys = ON');
  }

  public ping(): boolean {
    const row = this.db.prepare('SELECT 1 AS ok').get() as { ok?: number } | undefined;
    return row?.ok === 1;
  }

  public executeOne(op: DbExecOp): DbExecResult {
    assertSafeSql(op.sql);
    const start = performance.now();
    const rawParams = normalizeParams(op.params);
    const rewritten = rewriteNumberedPlaceholders(op.sql, rawParams);
    const stmt = this.db.prepare(rewritten.sql);
    const params = rewritten.params;

    let results: unknown[] = [];
    let first: unknown = null;
    let changes = 0;
    let lastRowId = 0;

    if (op.mode === 'first') {
      if (stmt.reader) {
        const row = stmt.get(...params);
        first = row === undefined ? null : row;
        results = first === null ? [] : [first];
      } else {
        const info = stmt.run(...params);
        changes = info.changes;
        lastRowId = Number(info.lastInsertRowid || 0);
        first = null;
      }
    } else if (op.mode === 'all') {
      if (stmt.reader) {
        results = stmt.all(...params);
      } else {
        const info = stmt.run(...params);
        changes = info.changes;
        lastRowId = Number(info.lastInsertRowid || 0);
      }
    } else {
      if (stmt.reader) {
        results = stmt.all(...params);
      } else {
        const info = stmt.run(...params);
        changes = info.changes;
        lastRowId = Number(info.lastInsertRowid || 0);
      }
    }

    const duration = Number((performance.now() - start).toFixed(3));
    return {
      success: true,
      results,
      ...(op.mode === 'first' ? { first } : {}),
      meta: {
        duration,
        changes,
        last_row_id: lastRowId,
        changed_db: changes > 0,
        rows_read: results.length,
        rows_written: changes,
      },
    };
  }

  public executeBatch(ops: DbExecOp[]): DbExecResult[] {
    if (!Array.isArray(ops) || ops.length === 0) return [];
    const runTx = this.db.transaction((items: DbExecOp[]) => {
      const out: DbExecResult[] = [];
      for (const item of items) {
        out.push(this.executeOne(item));
      }
      return out;
    });
    return runTx(ops);
  }

  public close(): void {
    this.db.close();
  }
}
