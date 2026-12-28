import { Hono } from 'hono';
import { authenticateMaintainerRequest } from '../auth';
import { getAnalyticsV2, getAnalyticsV2Snapshot, parseAnalyticsV2Filters } from '../stats/v2';
import { getStandardResponseHeaders, methodNotAllowed } from '../utils/response';
import type { Env } from '../env';

export const internalRoutes = new Hono<{ Bindings: Env }>();

function getExecutionContextSafe(c: any): ExecutionContext | undefined {
  try {
    return c.executionCtx;
  } catch {
    return undefined;
  }
}

// GET /api/internal/auth/verify
internalRoutes.all('/internal/auth/verify', async (c) => {
  const request = c.req.raw;
  const url = new URL(request.url);
  const env: Env = c.env;
  const responseHeaders = getStandardResponseHeaders(request, url.pathname, {
    isDevelopment: env?.ENVIRONMENT === 'development',
  });

  if (request.method !== 'GET') {
    return methodNotAllowed(request, ['GET'], responseHeaders, 'Use GET.');
  }

  const authError = await authenticateMaintainerRequest(request, env, responseHeaders, {
    ctx: getExecutionContextSafe(c),
  });
  if (authError) {
    return authError;
  }

  return new Response(
    JSON.stringify({ success: true, data: { ok: true, verifiedAt: new Date().toISOString() } }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store, no-cache, must-revalidate',
        Pragma: 'no-cache',
        ...responseHeaders,
      },
    },
  );
});

// GET /api/internal/analytics/v2 and /api/internal/analytics/v2/snapshot
const handleAnalytics = async (c: any) => {
  const request = c.req.raw;
  const url = new URL(request.url);
  const env: Env = c.env;
  const responseHeaders = getStandardResponseHeaders(request, url.pathname, {
    isDevelopment: env?.ENVIRONMENT === 'development',
  });

  if (request.method !== 'GET') {
    return methodNotAllowed(request, ['GET'], responseHeaders, 'Use GET.');
  }

  const authError = await authenticateMaintainerRequest(request, env, responseHeaders, {
    ctx: getExecutionContextSafe(c),
  });
  if (authError) {
    return authError;
  }

  if (url.pathname.endsWith('/snapshot')) {
    const rawDays = parseInt(url.searchParams.get('days') || '', 10);
    const snapshotOptions = Number.isFinite(rawDays) ? { days: rawDays } : undefined;
    try {
      const analytics = await getAnalyticsV2Snapshot(env.DB, snapshotOptions);

      let quarantine: unknown[] = [];
      let feedback: unknown[] = [];
      if (env.DB) {
        const [quarantineResult, feedbackResult] = await Promise.all([
          (async () => {
            try {
              const table = await env.DB!.prepare(
                "SELECT name FROM sqlite_master WHERE type='table' AND name='quarantined_stats';",
              ).first();
              if (!table) return [];
              const rows = await env.DB!.prepare(
                'SELECT * FROM quarantined_stats ORDER BY incident_date DESC, id DESC LIMIT 1000',
              ).all();
              return rows.results || [];
            } catch {
              return [];
            }
          })(),
          (async () => {
            try {
              const table = await env.DB!.prepare(
                "SELECT name FROM sqlite_master WHERE type='table' AND name='parse_feedback';",
              ).first();
              if (!table) return [];
              const rows = await env.DB!.prepare(
                'SELECT * FROM parse_feedback ORDER BY last_reported_at DESC, id DESC LIMIT 1000',
              ).all();
              return rows.results || [];
            } catch {
              return [];
            }
          })(),
        ]);
        quarantine = quarantineResult;
        feedback = feedbackResult;
      }

      return new Response(
        JSON.stringify({
          success: true,
          data: {
            ...analytics,
            quarantine,
            feedback,
          },
        }),
        {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store, no-cache, must-revalidate',
            Pragma: 'no-cache',
            ...responseHeaders,
          },
        },
      );
    } catch {
      return new Response(
        JSON.stringify({
          success: false,
          error: { code: 'INTERNAL_ERROR', message: 'Failed to query analytics snapshot.' },
        }),
        {
          status: 500,
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store, no-cache, must-revalidate',
            Pragma: 'no-cache',
            ...responseHeaders,
          },
        },
      );
    }
  }

  try {
    const analytics = await getAnalyticsV2(env.DB, parseAnalyticsV2Filters(url));
    return new Response(JSON.stringify({ success: true, data: analytics }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store, no-cache, must-revalidate',
        Pragma: 'no-cache',
        ...responseHeaders,
      },
    });
  } catch {
    return new Response(
      JSON.stringify({
        success: false,
        error: { code: 'INTERNAL_ERROR', message: 'Failed to query analytics metrics.' },
      }),
      {
        status: 500,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store, no-cache, must-revalidate',
          Pragma: 'no-cache',
          ...responseHeaders,
        },
      },
    );
  }
};

internalRoutes.all('/internal/analytics/v2', handleAnalytics);
internalRoutes.all('/internal/analytics/v2/snapshot', handleAnalytics);
