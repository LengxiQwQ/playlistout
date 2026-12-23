import app from './router';
import { runScheduledMaintenance } from './analytics/maintenance';
import { getSpotifyPlaylistHash, type Env } from './env';
import { setSpotifyPlaylistHashOverride } from './providers/spotify/client';

export type { Env } from './env';
export { constantTimeCompare, verifyMaintainerAuth } from './auth';

export default {
  fetch: (request: Request, env: Env, ctx: ExecutionContext) => {
    setSpotifyPlaylistHashOverride(getSpotifyPlaylistHash(env));
    return app.fetch(request, env, ctx);
  },
  request: (...args: Parameters<typeof app.request>) => app.request(...args),
  scheduled: (_controller: ScheduledController, env: Env, ctx: ExecutionContext) => {
    ctx.waitUntil(runScheduledMaintenance(env.DB));
  },
};
