import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { timingSafeEqual } from 'node:crypto';
import { HubDatabase, type DbExecOp } from './db';
import { executeFallbackResolve, type FallbackResolveRequest } from './fallback';
import { ProviderError } from '../../worker/src/models/playlist';

const PORT = Number(process.env.PORT || 8788);
const DB_PATH = process.env.DB_PATH || '/data/playlistout-stats.db';
const HUB_SECRET = (process.env.HUB_SECRET || '').trim();

if (!HUB_SECRET) {
  console.error('[playlistout-hub] FATAL: HUB_SECRET environment variable is required.');
  process.exit(1);
}

const startedAt = Date.now();
const hubDb = new HubDatabase(DB_PATH);

function verifySecret(provided: string | undefined): boolean {
  if (!provided) return false;
  const a = Buffer.from(provided.trim(), 'utf8');
  const b = Buffer.from(HUB_SECRET, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

const app = new Hono();

app.get('/health', (c) => {
  const dbOk = hubDb.ping();
  return c.json(
    {
      ok: dbOk,
      db: dbOk ? 'ok' : 'error',
      uptimeSec: Math.floor((Date.now() - startedAt) / 1000),
    },
    dbOk ? 200 : 503,
  );
});

app.use('/internal/*', async (c, next) => {
  const secret = c.req.header('x-hub-secret');
  if (!verifySecret(secret)) {
    return c.json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Invalid hub secret.' } }, 401);
  }
  return next();
});

app.post('/internal/db/exec', async (c) => {
  try {
    const body = (await c.req.json()) as {
      batch?: boolean;
      op?: DbExecOp;
      ops?: DbExecOp[];
    };

    if (body.batch) {
      if (!Array.isArray(body.ops) || body.ops.length > 200) {
        return c.json(
          { success: false, error: { code: 'INVALID_INPUT', message: 'Invalid batch ops.' } },
          400,
        );
      }
      const results = hubDb.executeBatch(body.ops);
      return c.json({ success: true, results });
    }

    if (!body.op || typeof body.op.sql !== 'string') {
      return c.json(
        { success: false, error: { code: 'INVALID_INPUT', message: 'Missing SQL op.' } },
        400,
      );
    }

    const result = hubDb.executeOne(body.op);
    return c.json({ success: true, result });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[playlistout-hub] DB exec error:', message);
    return c.json(
      { success: false, error: { code: 'DB_ERROR', message } },
      500,
    );
  }
});

app.post('/internal/fallback/resolve', async (c) => {
  try {
    const body = (await c.req.json()) as FallbackResolveRequest;
    const data = await executeFallbackResolve(body);
    return c.json({ success: true, data });
  } catch (err: unknown) {
    if (err instanceof ProviderError) {
      return c.json(
        {
          success: false,
          error: {
            code: err.code,
            message: err.message,
            details: err.details,
          },
        },
        err.statusCode as any,
      );
    }
    const message = err instanceof Error ? err.message : String(err);
    console.error('[playlistout-hub] Fallback resolve error:', message);
    return c.json(
      { success: false, error: { code: 'INTERNAL_ERROR', message: 'Fallback resolution failed.' } },
      500,
    );
  }
});

const server = serve(
  {
    fetch: app.fetch,
    hostname: '0.0.0.0',
    port: PORT,
  },
  (info) => {
    console.log(`[playlistout-hub] Listening on http://0.0.0.0:${info.port} (db: ${DB_PATH})`);
  },
);

const shutdown = (signal: string) => {
  console.log(`[playlistout-hub] Received ${signal}, closing gracefully...`);
  server.close(() => {
    hubDb.close();
    process.exit(0);
  });
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
