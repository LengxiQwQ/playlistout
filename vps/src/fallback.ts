import { ProviderError, type Playlist } from '../../worker/src/models/playlist';
import { providerRegistry, type SupportedPlatform } from '../../worker/src/providers';
import { extractCleanUrlOrInput } from '../../worker/src/utils/clean-url';
import { SUPPORTED_PLATFORMS } from '../../worker/src/providers/platforms';

export interface FallbackResolveRequest {
  rawInput: string;
  platform: string;
  channel?: string | null;
  appleNames?: string | null;
  auth?: {
    token?: string;
    userid?: string;
  };
}

export interface FallbackResolveResult {
  playlist: Playlist;
  platform: SupportedPlatform;
  via: 'vps' | 'home_node';
}

const HOME_NODE_TIMEOUT_MS = 10_000;

async function tryHomeNodeFallback(
  payload: FallbackResolveRequest,
): Promise<FallbackResolveResult | null> {
  const homeUrl = process.env.HOME_NODE_URL?.trim().replace(/\/+$/, '');
  const homeSecret = process.env.HOME_NODE_SECRET?.trim();
  if (!homeUrl || !homeSecret) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HOME_NODE_TIMEOUT_MS);
  try {
    const res = await fetch(`${homeUrl}/internal/fallback/resolve`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-Secret': homeSecret,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      success?: boolean;
      data?: { playlist: Playlist; platform: SupportedPlatform };
    };
    if (json?.success && json.data?.playlist) {
      return {
        playlist: json.data.playlist,
        platform: json.data.platform,
        via: 'home_node',
      };
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function executeFallbackResolve(
  payload: FallbackResolveRequest,
): Promise<FallbackResolveResult> {
  const rawInput = typeof payload.rawInput === 'string' ? payload.rawInput.trim() : '';
  const platform = typeof payload.platform === 'string' ? payload.platform.trim().toLowerCase() : '';

  if (!rawInput || rawInput.length > 2048) {
    throw new ProviderError('INVALID_INPUT', 'Invalid rawInput for fallback resolve.', 400);
  }
  if (!(SUPPORTED_PLATFORMS as readonly string[]).includes(platform)) {
    throw new ProviderError('UNSUPPORTED_PLATFORM', `Unsupported fallback platform: ${platform}`, 400);
  }

  // Optional future residential/home node (e.g., Raspberry Pi over Tailscale/WireGuard)
  const homeResult = await tryHomeNodeFallback(payload);
  if (homeResult) {
    return homeResult;
  }

  const provider = providerRegistry.get(platform);
  if (!provider) {
    throw new ProviderError('UNSUPPORTED_PLATFORM', `Provider not registered: ${platform}`, 400);
  }

  const cleanInput = extractCleanUrlOrInput(rawInput);
  const playlist = await provider.fetchPlaylist(cleanInput, {
    channel: payload.channel || undefined,
    ...(platform === 'applemusic' && payload.appleNames === 'storefront'
      ? { appleNames: 'storefront' }
      : {}),
    token: payload.auth?.token,
    userid: payload.auth?.userid,
  });

  return {
    playlist,
    platform: (playlist.platform as SupportedPlatform) || (platform as SupportedPlatform),
    via: 'vps',
  };
}
