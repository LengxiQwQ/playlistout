import app from './router';
import { runScheduledMaintenance } from './analytics/maintenance';
import { getSpotifyPlaylistHash, getVpsHubConfig, type Env } from './env';
import { setSpotifyPlaylistHashOverride } from './providers/spotify/client';
import { setVpsFallbackConfig, withVpsHubEnv } from './vps/hub-client';

export type { Env } from './env';
export { constantTimeCompare, verifyMaintainerAuth } from './auth';

export default {
  fetch: (request: Request, env: Env, ctx: ExecutionContext) => {
    setSpotifyPlaylistHashOverride(getSpotifyPlaylistHash(env));
    setVpsFallbackConfig(getVpsHubConfig(env));
    return app.fetch(request, withVpsHubEnv(env), ctx);
  },
  request: (...args: Parameters<typeof app.request>) => app.request(...args),
  scheduled: (_controller: ScheduledController, env: Env, ctx: ExecutionContext) => {
    const effectiveEnv = withVpsHubEnv(env);
    ctx.waitUntil(runScheduledMaintenance(effectiveEnv.DB));
  },
};
