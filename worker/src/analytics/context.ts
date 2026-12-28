import { isOriginAllowed } from '../cors';
import { parseUserAgent } from './ua-parser';
import {
  REGISTERED_PLUGIN_ID_SET,
  type RegisteredPluginId,
} from './generated/registered-plugins';
import type { BrowserFamily, DeviceClass, OsFamily } from './types';
import { PLAYLISTOUT_VERSION } from '../version';
import type { ResponseMetadata } from '../models/playlist';

export const ANALYTICS_CHANNELS = ['web', 'plugin', 'api', 'internal', 'legacy_mixed', 'cli'] as const;
export type AnalyticsChannel = (typeof ANALYTICS_CHANNELS)[number];

/**
 * Registered standalone app / ecosystem integrations outside `plugins/*`
 * that participate in the official plugin/integration attribution channel.
 */
export const REGISTERED_ECOSYSTEM_CLIENT_IDS = ['bbplayer'] as const;
export type RegisteredEcosystemClientId = (typeof REGISTERED_ECOSYSTEM_CLIENT_IDS)[number];

export const REGISTERED_CLIENT_ID_SET: ReadonlySet<string> = new Set([
  ...REGISTERED_PLUGIN_ID_SET,
  ...REGISTERED_ECOSYSTEM_CLIENT_IDS,
]);

/**
 * Non-plugin and registered ecosystem client IDs. Registered plugin IDs are
 * appended via the generated registry; AnalyticsClientId is the union of both.
 */
export const ANALYTICS_CLIENT_IDS = [
  'official_web',
  'official_cli',
  'anonymous_api',
  'internal',
  'legacy_unknown',
  'unknown_plugin',
  ...REGISTERED_ECOSYSTEM_CLIENT_IDS,
] as const;
export type AnalyticsClientId =
  | (typeof ANALYTICS_CLIENT_IDS)[number]
  | RegisteredPluginId;

export const ANALYTICS_PLATFORMS_V2 = [
  'qqmusic',
  'netease',
  'kugou',
  'qishui',
  'kuwo',
  'migu',
  'spotify',
  'applemusic',
  'ytmusic',
  'unknown',
  'none',
] as const;
export type AnalyticsPlatformV2 = (typeof ANALYTICS_PLATFORMS_V2)[number];

export interface AnalyticsRequestContextV2 {
  date: string;
  hour: number;
  channel: AnalyticsChannel;
  clientId: AnalyticsClientId;
  clientVersion: string | null;
  hostPlatform: string | null;
  country: string;
  region: string;
  deviceClass: DeviceClass;
  browserFamily: BrowserFamily;
  osFamily: OsFamily;
  isAutomated: boolean;
}

const HOST_PLATFORMS = new Set(['android', 'windows', 'macos', 'linux', 'ios', 'unknown']);

/**
 * Maps a declared plugin host platform to coarse environment categories.
 * Plugin runtimes (especially on Android) do not send a device-bearing UA,
 * so the explicit Host header is authoritative for plugin traffic.
 */
export function mapHostPlatformToEnv(
  hostPlatform: string | null,
): { deviceClass: DeviceClass; osFamily: OsFamily } | null {
  switch (hostPlatform) {
    case 'android':
      return { deviceClass: 'mobile', osFamily: 'android' };
    case 'ios':
      return { deviceClass: 'mobile', osFamily: 'ios' };
    case 'windows':
      return { deviceClass: 'desktop', osFamily: 'windows' };
    case 'macos':
      return { deviceClass: 'desktop', osFamily: 'macos' };
    case 'linux':
      return { deviceClass: 'desktop', osFamily: 'linux' };
    default:
      return null;
  }
}

function normalizeCountry(value: unknown): string {
  const raw = typeof value === 'string' ? value.trim().toUpperCase() : '';
  return /^[A-Z]{2}$/.test(raw) ? raw : 'UNKNOWN';
}

function normalizeRegion(value: unknown): string {
  if (typeof value !== 'string') return 'UNKNOWN';
  const cleaned = value.trim().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 50);
  return cleaned || 'UNKNOWN';
}

function normalizeVersion(value: string | null): string | null {
  if (!value) return null;
  const cleaned = value.trim();
  if (cleaned.length > 24) return null;
  return /^v?\d{1,3}\.\d{1,3}(?:\.\d{1,4})?(?:-(?:alpha|beta|rc)\.\d{1,3})?$/.test(cleaned)
    ? cleaned
    : null;
}

function normalizeHostPlatform(value: string | null): string | null {
  if (!value) return null;
  const cleaned = value.trim().toLowerCase();
  return HOST_PLATFORMS.has(cleaned) ? cleaned : 'unknown';
}

function requestLooksAutomated(request: Request): boolean {
  const ua = request.headers.get('user-agent')?.trim() || '';
  if (/bot|spider|crawler|crawl|slurp|uptimerobot|github-camo|headless|lighthouse/i.test(ua)) {
    return true;
  }
  const cf = (request as any).cf;
  const asOrg = String(cf?.asOrganization || '').toLowerCase();
  const declaredType = request.headers.get('x-playlistout-client-type')?.trim().toLowerCase() || '';
  const isDeclaredIntegration = declaredType === 'plugin' || declaredType === 'app' || declaredType === 'cli';
  if (
    !hasOfficialWebOrigin(request) &&
    !isDeclaredIntegration &&
    asOrg &&
    /amazon|digitalocean|ovh|hetzner|linode|vultr|google cloud|alibaba|tencent cloud|choopa|datacamp|m247|contabo|hostinger/i.test(asOrg)
  ) {
    return true;
  }
  return false;
}

function hasOfficialWebOrigin(request: Request): boolean {
  const origin = request.headers.get('origin')?.trim() || '';
  if (origin && isOriginAllowed(origin)) return true;

  const referer = request.headers.get('referer')?.trim() || '';
  if (referer) {
    try {
      return isOriginAllowed(new URL(referer).origin);
    } catch {
      return false;
    }
  }
  return false;
}

export function normalizeAnalyticsPlatformV2(value: unknown): AnalyticsPlatformV2 {
  const raw = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return (ANALYTICS_PLATFORMS_V2 as readonly string[]).includes(raw)
    ? (raw as AnalyticsPlatformV2)
    : 'unknown';
}

export function createAnalyticsRequestContextV2(request: Request): AnalyticsRequestContextV2 {
  const cf = (request as any).cf;
  const parsedUA = parseUserAgent(request.headers.get('user-agent'));

  const declaredType = request.headers.get('x-playlistout-client-type')?.trim().toLowerCase() || '';
  const declaredId = request.headers.get('x-playlistout-client-id')?.trim().toLowerCase() || '';
  const declaredVersion = normalizeVersion(request.headers.get('x-playlistout-client-version'));
  const hostPlatform = normalizeHostPlatform(request.headers.get('x-playlistout-host'));

  let channel: AnalyticsChannel;
  let clientId: AnalyticsClientId;

  if (declaredType === 'plugin' || declaredType === 'app') {
    channel = 'plugin';
    clientId = REGISTERED_CLIENT_ID_SET.has(declaredId)
      ? (declaredId as AnalyticsClientId)
      : 'unknown_plugin';
  } else if (declaredType === 'cli') {
    channel = 'cli';
    clientId = declaredId === 'official_cli' ? 'official_cli' : 'anonymous_api';
  } else if (hasOfficialWebOrigin(request)) {
    channel = 'web';
    clientId = 'official_web';
  } else {
    channel = 'api';
    clientId = 'anonymous_api';
  }

  // Plugin and CLI UAs may carry no device/OS hints; the explicit Host / Device-Class headers
  // are authoritative when they map to a known environment.
  const declaredDeviceClassRaw = request.headers.get('x-playlistout-device-class')?.trim().toLowerCase();
  const declaredDeviceClass: DeviceClass | null =
    declaredDeviceClassRaw === 'desktop' || declaredDeviceClassRaw === 'mobile'
      ? (declaredDeviceClassRaw as DeviceClass)
      : null;

  let deviceClass = parsedUA.deviceClass;
  let osFamily = parsedUA.osFamily;
  if (channel === 'plugin' || channel === 'cli') {
    const hostEnv = mapHostPlatformToEnv(hostPlatform);
    if (hostEnv) {
      deviceClass = hostEnv.deviceClass;
      osFamily = hostEnv.osFamily;
    }
    if (declaredDeviceClass) {
      deviceClass = declaredDeviceClass;
    }
  }

  const now = new Date();
  return {
    date: now.toISOString().slice(0, 10),
    hour: now.getUTCHours(),
    channel,
    clientId,
    clientVersion: (channel === 'plugin' || channel === 'cli') ? declaredVersion : null,
    hostPlatform: (channel === 'plugin' || channel === 'cli') ? hostPlatform : null,
    country: normalizeCountry(cf?.country),
    region: normalizeRegion(cf?.region),
    deviceClass,
    browserFamily: parsedUA.browserFamily,
    osFamily,
    isAutomated: requestLooksAutomated(request),
  };
}

export function buildResponseMetadata(
  request: Request,
  parseInfo?: {
    resolvedPlatform: string;
    trackCount?: number;
    mode?: string;
  },
): ResponseMetadata | undefined {
  try {
    const ctx = createAnalyticsRequestContextV2(request);
    const hints: string[] = [];

    if (ctx.channel === 'plugin') {
      if (ctx.deviceClass === 'mobile') {
        hints.push('mobile_client_detected');
      } else if (ctx.deviceClass === 'desktop') {
        hints.push('desktop_client_detected');
      }
    }

    const meta: ResponseMetadata = {
      server: {
        service: 'playlistout-api',
        version: PLAYLISTOUT_VERSION,
      },
      client: {
        channel: ctx.channel,
        id: ctx.clientId,
        version: ctx.clientVersion,
        deviceClass: ctx.deviceClass,
        osFamily: ctx.osFamily,
        rawHost: ctx.hostPlatform,
      },
      hints: hints.length > 0 ? hints : undefined,
    };

    if (parseInfo) {
      meta.parseInfo = {
        resolvedPlatform: parseInfo.resolvedPlatform,
        trackCount: parseInfo.trackCount,
        mode: parseInfo.mode,
        timestamp: Date.now(),
      };
    }

    return meta;
  } catch (_) {
    return undefined;
  }
}
