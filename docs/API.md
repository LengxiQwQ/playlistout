# PlaylistOut Public API Specification (v1)

> v3.1.0 新增 Spotify（`spotify`）、Apple Music（`applemusic`）与 YouTube Music（`ytmusic`）公开歌单支持；新增状态 `unknown`，未知 VIP/可用性保持缺失。输入、字段、格式兼容性和免费额度说明见 [国际平台接入说明](./INTERNATIONAL-PLATFORMS.md)。


> Governed by `docs/PROJECT-CONSTITUTION.md`; international platform behavior is detailed in `docs/INTERNATIONAL-PLATFORMS.md`.

## Apple Music names

`GET /api/playlist`, `/api/v1/playlist`, `/api/resolve` and `/api/v1/resolve` default to `appleNames=original`. Existing callers receive the preferred names in `title`, `artist` and `album`. When names change, the optional track field `appleStorefront` contains the previous `title`, `artist` and optional `album`. Unconfirmed fields retain their regional spelling. IDs and source links stay unchanged.

Append `&appleNames=storefront` to a playlist or resolve query to restore the linked region’s names. Other values for Apple Music return HTTP 400 (`INVALID_INPUT`).

## 1. Overview

The **PlaylistOut Public API** is a high-performance, edge-native Cloudflare Worker API that extracts, parses, and normalizes public music playlists and user profile collections into a unified, platform-agnostic data contract.

- **Production API base URL**: `https://playlistout-api.lengxiqwq.com`
- **Local development API base URL**: `http://localhost:8787`

The Public API v1 powers both the official PlaylistOut web application and external developer integrations (CLI tools, desktop applications, migration utilities, and third-party web apps).

---

## 2. Supported Music Platforms

PlaylistOut supports 9 music platforms:

| Platform Code | Name (ZH) | Name (EN) | Single Playlist | User Playlists | Ephemeral Auth |
| :--- | :--- | :--- | :---: | :---: | :---: |
| `qqmusic` | QQ 音乐 | QQ Music | ✅ Yes (100% full) | ✅ Yes (QQ Number / Profile) | ❌ Not needed |
| `netease` | 网易云音乐 | NetEase Cloud Music | ✅ Yes (100% full) | ✅ Yes (UID / Profile) | ❌ Not needed |
| `kugou` | 酷狗音乐 / 概念版 | KuGou Music / Kugou Lite | • 普通版: ⚠️ 10-track preview (Zero-login) / ✅ 100% full (With Token Header)<br/>• 概念版 (Collection): ✅ Yes (100% full, zero-login) | ✅ Yes (Requires Token & Userid) | ✅ Supported (`Bearer` / `X-Kugou-*`) |
| `kuwo` | 酷我音乐 | Kuwo Music | ✅ Yes (100% full) | ❌ N/A (Platform has no web user export) | ❌ Not needed |
| `qishui` | 汽水音乐 | Soda Music | ✅ Yes (100% full) | ❌ N/A (Platform has no web profiles) | ❌ Not needed |
| `migu` | 咪咕音乐 | Migu Music | ✅ Yes (100% full) | ❌ N/A (Platform has no web user export) | ❌ Not needed |
| `spotify` | Spotify | Spotify | ✅ Public playlists, up to 3000 tracks | ❌ Not supported | ❌ Not needed |
| `applemusic` | Apple Music | Apple Music | ✅ Public playlists with storefront region, up to 3000 tracks | ❌ Not supported | ❌ Not needed |
| `ytmusic` | YouTube Music | YouTube Music | ✅ Public playlists, up to 3000 tracks, preserves `youtube` metadata | ❌ Not supported | ❌ Not needed |


---

## 3. Global API Invariants & Security Boundaries

1. **Tiered CORS Policy**:
   - **Public GET Endpoints** (`/api/v1/resolve`, `/api/v1/playlist`, `/api/v1/user/playlists`, `/api/v1/stats`, `/api/v1/health`, `/api/v1/providers`, `/api/providers`, and legacy query endpoints):
     - `Access-Control-Allow-Origin: *`
     - `Access-Control-Allow-Methods: GET, OPTIONS`
     - `Access-Control-Allow-Headers: Content-Type, Accept, Authorization, X-Kugou-Userid, X-Kugou-Token, X-Sample-Request, X-PlaylistOut-Session, X-PlaylistOut-Client-Type, X-PlaylistOut-Client-Id, X-PlaylistOut-Client-Version, X-PlaylistOut-Host, X-PlaylistOut-Device-Class, X-PlaylistOut-Batch`
     - `Access-Control-Expose-Headers: X-PlaylistOut-Server-Version, X-PlaylistOut-Client-Device, X-PlaylistOut-Client-Id, X-PlaylistOut-Client-Version, X-PlaylistOut-Batch-Ticket, X-PlaylistOut-Batch-Cooldown`
     - Allows third-party web applications running in browsers to call the Public API directly.
   - **Sensitive & Auth Endpoints** (`/api/kugou/*`):
     - Restricted to authorized PlaylistOut domains and localhost development environments.
   - **Maintainer Internal Endpoints** (`/api/internal/analytics/v2`, `/api/internal/analytics/v2/snapshot`, `/api/internal/auth/verify`, `/api/internal/feedback`, `/api/internal/quarantine`):
     - Protected by Bearer token authentication (`INSIGHTS_ADMIN_TOKEN`) with constant-time comparison and brute-force lockout, **and** strictly origin-restricted (`Vary: Origin`, never wildcard `*`): only official trusted production origins (`https://playlistout.com`, `https://www.playlistout.com`, `https://playlistout.lengxiqwq.com`, `https://lengxiqwq.github.io`) are allowed in production (plus approved localhost dev ports in development). Unauthorized origins receive `403 Forbidden` on `OPTIONS` preflight and zero `Access-Control-Allow-Origin` header.
     - Accessible via the loopback Python Dashboard V3 (`scripts/utils/dashboard.py`) or the official maintainer web dashboard (`dashboard.html`).
   - **Client Event Ingestion Endpoint** (`POST /api/event`):
     - Strictly restricted via an exact-match allowlist (`https://playlistout.com`, `https://www.playlistout.com`, `https://playlistout.lengxiqwq.com`, `https://lengxiqwq.github.io`, and approved dev ports).
     - Missing Origin, `Origin: null`, wildcards, and unauthorized subdomains receive `403 Forbidden` before any parsing or DB access.
2. **Zero-Trust Header-Only Authentication**:
   - Authentication tokens and credentials must **never** appear in URLs or query strings (`?token=...`, `?auth=...`, etc.). Any request containing credential query parameters is immediately rejected with `400 INVALID_INPUT`.
   - Third-party credentials (such as KuGou session tokens) are accepted exclusively via standard HTTP headers:
     - `Authorization: Bearer <token>`
     - `X-Kugou-Userid: <userid>`
   - The backend is 100% stateless: credentials are never stored in any server database or analytics record.
3. **No Arbitrary Proxying**:
   - Outbound requests are strictly allowlisted to official upstream music endpoints.
   - Any attempt to access `/proxy`, `/proxy/*`, or `/api/proxy` is rejected with `403 FORBIDDEN`.
4. **Rate Limiting & Abuse Boundaries**:
   - Public API sliding window (in-memory per isolate):
     - Direct / Unauthenticated Public API callers (cURL, scripts, bots): **6 requests / minute** per client IP.
     - Registered Player Plugins (`X-PlaylistOut-Client-Type: plugin|app` + registered `X-PlaylistOut-Client-Id`): **12 requests / minute** per client IP.
     - Official Web Frontend (verified session token or official web origin): **30 requests / minute** per client IP.
     - Public Statistics (`/api/v1/stats`): **60 requests / minute** per client IP.
   - International Platforms Durable Limit (`spotify`, `applemusic`, `ytmusic`):
     - Additional D1-backed durable rate limit shared across the three international platforms: **6 requests / minute** per client IP (`international_playlist`). Fails closed with `429` if D1 is unavailable.
   - Telemetry & Feedback Ingestion:
     - `POST /api/event`: multi-tier rate limiting (in-memory burst guard + D1-backed durable rate bucket, **60 requests / minute** per client IP). Rate-limited rejections do NOT write to D1 (zero write amplification).
     - `POST /api/feedback`: D1-backed durable rate bucket (**10 submissions / minute** per client IP).
     - Keys are ephemeral salted one-way hashes (no raw IP stored).
   - When exceeded, returns HTTP `429 Too Many Requests` with a `Retry-After: <seconds>` header.
5. **OWASP Security Headers**:
   - All responses include defensive headers:
     - `X-Content-Type-Options: nosniff`
     - `X-Frame-Options: DENY`
     - `Referrer-Policy: strict-origin-when-cross-origin`
     - `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()`

---

## 3.1 Third-Party Client & Plugin Attribution Specification

Registered player plugins and ecosystem clients (such as `musicfree`, `bbplayer`, etc.) should send standardized attribution headers on every PlaylistOut API request (`/api/v1/resolve`, `/api/kugou/auth/status`, etc.) for **aggregate Analytics V2 insights**:

```http
Accept: application/json, text/plain, */*
User-Agent: PlaylistOut-<ClientName>/<version> (<deviceClass>; <os>)
X-PlaylistOut-Client-Type: plugin
X-PlaylistOut-Client-Id: <client-id>
X-PlaylistOut-Client-Version: <version>
X-PlaylistOut-Device-Class: mobile|desktop
X-PlaylistOut-Host: android|ios|windows|macos|linux|unknown
```

### Header Field Reference

| Header | Required | Allowed Values / Format | Purpose in Analytics V2 |
| :--- | :---: | :--- | :--- |
| `User-Agent` | **Yes** | `PlaylistOut-<ClientName>/<version> (<deviceClass>; <os>)`<br/>e.g. `PlaylistOut-BBPlayer/2.7.0 (mobile; android)` or `PlaylistOut-MusicFree/1.3.9 (desktop; windows)` | Parsed by `parsePluginBrowserFamily` into `browser_family = plugin:<client-id>` (e.g. `plugin:bbplayer`, `plugin:musicfree`) in `analytics_v2_client_env`. |
| `X-PlaylistOut-Client-Type` | **Yes** | `plugin` (or `app` for standalone ecosystem apps) | Routes the request into the `plugin` product channel and exempts mobile proxy/VPN cloud-ASN users from false-positive bot quarantine. |
| `X-PlaylistOut-Client-Id` | **Yes** | Registered lowercase ID (`musicfree`, `bbplayer`, etc.) | Maps to `client_id` across `analytics_v2_daily_core`, `analytics_v2_hourly_core`, `analytics_v2_geo`, `analytics_v2_breakdown`, and `analytics_v2_client_env`. Unregistered IDs fall back to `unknown_plugin`. |
| `X-PlaylistOut-Client-Version` | **Yes** | `/^[0-9A-Za-z][0-9A-Za-z._+-]{0,31}$/` (e.g. `2.7.0`, `1.3.9`) | Recorded in the `client_version` breakdown dimension (`analytics_v2_breakdown`). |
| `X-PlaylistOut-Device-Class` | **Yes** | `mobile` \| `desktop` | Authoritative override for `device_class` in `analytics_v2_client_env` when native HTTP runtimes omit browser UA tokens. |
| `X-PlaylistOut-Host` | **Yes** | `android` \| `ios` \| `windows` \| `macos` \| `linux` \| `unknown` | Authoritative source for `os_family` (`analytics_v2_client_env`) and `host_platform` (`analytics_v2_breakdown`). |

### How IP Geolocation (`country` / `region`) Works

- **Clients must NEVER self-report IP addresses or location headers.**
- Cloudflare Edge automatically populates `request.cf.country` (2-letter ISO code, e.g. `CN`, `US`) and `request.cf.region` (province/state name, e.g. `Guangdong`, `Shanghai`) at the network edge.
- Once the client sends valid `X-PlaylistOut-Client-Type` and `X-PlaylistOut-Client-Id` headers, the backend automatically correlates the edge GeoIP with `(channel='plugin', client_id='<client-id>', platform, country, region)` in `analytics_v2_geo`.
- Raw IP addresses are **never** stored in D1.

### Privacy & Security Rules

- Attribution headers are for **aggregate product analytics only**. Do not send installation IDs, user/device identifiers, email addresses, tokens, or other persistent identifiers in attribution headers.
- Identity travels in HTTP headers only (never in URL query parameters, which would fragment CDN caching and leak into logs).
- The official web frontend is attributed separately (`web / official_web`). Public API requests without a registered integration identifier are counted as `api / anonymous_api`.

---

## 4. Response Envelope Contract

### 4.1 Standard Success Envelope (`200 OK`) & Attribution Audit (`meta`)

All successful data queries return a unified JSON envelope, including a `meta` block that echoes back how the server classified the client request:

```json
{
  "success": true,
  "data": { ... },
  "meta": {
    "server": {
      "service": "playlistout-api",
      "version": "3.1.0"
    },
    "client": {
      "channel": "plugin",
      "id": "bbplayer",
      "version": "2.7.0",
      "deviceClass": "mobile",
      "osFamily": "android",
      "rawHost": "android"
    },
    "hints": ["mobile_client_detected"],
    "parseInfo": {
      "resolvedPlatform": "netease",
      "trackCount": 128,
      "mode": "full",
      "timestamp": 1759860000000
    }
  }
}
```

### 4.2 Standard Error Envelope (`4xx` / `5xx`)

All errors adhere to a consistent error schema:

```json
{
  "success": false,
  "error": {
    "code": "ERROR_CODE",
    "message": "Human-readable explanation.",
    "details": { ... }
  }
}
```

---

## 5. Stable Error Codes & HTTP Status Mapping

| Error Code | HTTP Status | Meaning / Trigger |
| :--- | :---: | :--- |
| `INVALID_INPUT` | `400` | Missing, empty, or malformed input; query parameter exceeds 2048 chars; or credentials passed via query string. |
| `UNSUPPORTED_URL` | `400` | The input is not recognized as a supported music platform URL. |
| `UNSUPPORTED_PLATFORM` | `400` | Specified platform is not in the supported provider allowlist (`qqmusic`, `netease`, `kugou`, `qishui`, `kuwo`, `migu`, `spotify`, `applemusic`, `ytmusic`). |
| `FORBIDDEN` | `403` | Prohibited arbitrary proxy attempt or unauthorized origin on sensitive endpoints. |
| `PLAYLIST_NOT_FOUND` | `404` | Playlist does not exist, is empty, is private, or could not be found. |
| `USER_NOT_FOUND` | `404` | User profile does not exist or has no public playlists. |
| `NOT_FOUND` | `404` | Requested route does not exist. |
| `METHOD_NOT_ALLOWED` | `405` | HTTP method is not permitted on the target route (use `GET`). |
| `AMBIGUOUS_INPUT` | `409` | Numeric input matched multiple targets across platforms or types. Use `&platform=` or `&type=` to disambiguate. |
| `RATE_LIMITED` | `429` | Request rate limit exceeded. Check `Retry-After` response header. |
| `INTERNAL_ERROR` | `500` | Unexpected internal server error. Safe message returned without stack traces. |
| `INCOMPLETE_PLAYLIST` | `502` | Pagination stalled/replayed, initial track list was empty despite non-zero total, or no valid tracks could be parsed. Partial valid retrievals return `200` with `retrieval.mode = "partial"`. |
| `UPSTREAM_ERROR` | `502` | Upstream music platform returned an error or malformed payload. |
| `PARSE_ERROR` | `502` | Failed to parse upstream response payload. |
| `UPSTREAM_TIMEOUT` | `504` | Upstream request timed out (> 15,000ms). |

---

## 6. Public API v1 Endpoints

### 6.1 Universal Search & Auto Resolver (Core Public API)

```http
GET /api/v1/resolve?q=<input>&type=auto&platform=auto
```

The flagship endpoint of PlaylistOut. It faithfully reproduces the server-side behavior of the website's universal search box:
1. Strips promotional copy, emojis, boundaries, and punctuation from share texts.
2. Identifies the input kind (single playlist, user profile, shortlink, or numeric ID).
3. Detects the platform (QQ Music, NetEase, KuGou, Qishui, Kuwo, Migu, Spotify, Apple Music, YouTube Music).
4. Concurrently probes for ambiguous numeric IDs and returns `409 AMBIGUOUS_INPUT` if multiple candidates match.
5. Returns a normalized result with light metadata wrappers (`kind`, `platform`, `result`).

#### Query Parameters

| Parameter | Type | Default | Required | Description |
| :--- | :--- | :---: | :---: | :--- |
| `q` | `string` | — | **Yes** | User input string (up to 2048 characters). Can be a web URL, mobile share link, shortlink, mixed share text, user profile URL, QQ number, NetEase UID, or raw numeric ID. |
| `type` | `string` | `auto` | No | Intent constraint: `auto`, `playlist` (single playlist), or `user` (user profile collections). |
| `channel` | `string` | — | No | QiShui Music only (`qishui` \| `douyin`; alias: `mode`). Switches between official QiShui tracks and full Douyin original-sound channel. |
| `appleNames` | `string` | `original` | No | Apple Music only. Defaults to `original`; use `storefront` for names from the linked region. Other values return `400 INVALID_INPUT`. |
| `platform` | `string` | `auto` | No | Platform constraint: `auto`, `qqmusic`, `netease`, `kugou`, `qishui`, `kuwo`, `migu`, `spotify`, `applemusic`, or `ytmusic`. |

#### Optional Retrieval Metadata (`result.retrieval`)

When a playlist response includes a `retrieval` object, it explicitly reports completeness without silently dropping tracks:

- `mode`: `"full"` (complete playlist), `"partial"` (valid tracks retrieved despite upstream omissions or mid-pagination truncation), or `"preview"` (platform-limited preview such as unauthenticated KuGou top-10).
- `reason`: optional bounded enum (`"auth_required"`, `"auth_invalid"`, `"owner_unconfirmed"`, `"owner_mismatch"`, `"identity_unresolved"`, `"upstream_unavailable"`, `"platform_preview"`, `"tracks_omitted"`, `"pagination_incomplete"`, `"count_drift"`).
- `expectedCount` / `retrievedCount` / `skippedCount` / `message`: optional transparency fields.

Complete, unauthenticated public playlists (`retrieval.mode === "full"`, `tracks.length > 0`) may be served from a **5-minute read-only Cloudflare Edge Cache (`caches.default`, TTL 300s)**. Authenticated requests, errors, `partial`, and `preview` responses always bypass cache.

#### Response: Single Playlist (`kind: "playlist"`)

```json
{
  "success": true,
  "data": {
    "kind": "playlist",
    "platform": "qqmusic",
    "result": {
      "platform": "qqmusic",
      "id": "9044196528",
      "name": "民谣精选",
      "creator": "民谣小筑",
      "coverUrl": "https://y.gtimg.cn/music/photo_new/...",
      "trackCount": 100,
      "tracks": [
        {
          "index": 1,
          "title": "南山南",
          "artist": "马頔",
          "album": "孤岛",
          "id": "003mN2sZ2...",
          "durationMs": 324000,
          "coverUrl": "https://y.gtimg.cn/music/photo_new/...",
          "isVip": false,
          "isAvailable": true,
          "status": "playable"
        }
      ]
    }
  }
}
```

#### Response: User Playlists (`kind: "user_playlists"`)

```json
{
  "success": true,
  "data": {
    "kind": "user_playlists",
    "platform": "netease",
    "result": {
      "platform": "netease",
      "userId": "1825474783",
      "nickname": "是冷汐呀233",
      "total": 5,
      "playlists": [
        {
          "id": "2756674066",
          "name": "是冷汐呀233喜欢的音乐",
          "coverUrl": "https://p1.music.126.net/...",
          "trackCount": 2984,
          "listenNum": 12500,
          "sourceUrl": "https://music.163.com/#/playlist?id=2756674066"
        }
      ]
    }
  }
}
```

#### Response: Ambiguous Numeric Input (`409 Conflict`)

When a numeric ID matches multiple candidates across platforms or types in `auto` mode:

```json
{
  "success": false,
  "error": {
    "code": "AMBIGUOUS_INPUT",
    "message": "Numeric ID matched multiple targets across platforms/types. Please specify &platform= and/or &type= to disambiguate.",
    "details": {
      "candidates": [
        {
          "id": "12345678",
          "kind": "playlist",
          "platform": "qqmusic",
          "title": "古典流行精选",
          "subtitle": "创建者: 乐评人",
          "trackCount": 50,
          "coverUrl": "https://..."
        },
        {
          "id": "12345678",
          "kind": "user_playlists",
          "platform": "netease",
          "title": "网易云用户 (12345678)",
          "subtitle": "包含 8 个公开歌单",
          "trackCount": 8,
          "coverUrl": "https://..."
        }
      ]
    }
  }
}
```

---

### 6.2 Parse Single Playlist

```http
GET /api/v1/playlist?url=<url_or_id>&platform=<optional>
GET /api/v1/playlist?id=<id>&platform=<optional>
```

Parses a single public playlist from a supported music provider and returns the normalized `Playlist` contract.

#### Query Parameters

| Parameter | Type | Required | Description |
| :--- | :--- | :---: | :--- |
| `url` / `id` | `string` | **Yes** | Public playlist URL, shortlink, or raw playlist ID. |
| `channel` | `string` | No | QiShui Music only (`qishui` \| `douyin`; alias: `mode`). |
| `appleNames` | `string` | No | Apple Music only. Defaults to `original`. Use `storefront` to skip original-name lookups. |
| `platform` | `string` | No | Target platform: `qqmusic`, `netease`, `kugou`, `qishui`, `kuwo`, `migu`, `spotify`, `applemusic`, `ytmusic`. Required when passing raw numeric IDs that belong to non-QQ platforms. |

#### Response (`200 OK`)

```json
{
  "success": true,
  "data": {
    "platform": "netease",
    "id": "2756674066",
    "name": "喜欢的音乐",
    "creator": "冷汐",
    "coverUrl": "https://p1.music.126.net/...",
    "trackCount": 50,
    "tracks": [ ... ]
  }
}
```

---

### 6.3 Fetch User Playlists Collection

```http
GET /api/v1/user/playlists?uid=<user_id_or_profile_url>&platform=<optional>
GET /api/v1/user/playlists?uin=<qq_uin>&platform=<optional>
GET /api/v1/user/playlists?id=<user_id>&platform=<optional>
```

Retrieves all public playlists created by a specific user.

#### Query Parameters

| Parameter | Type | Required | Description |
| :--- | :--- | :---: | :--- |
| `uid` / `uin` / `id` / `url` | `string` | **Yes** | User QQ number, NetEase UID, KuGou ID, or user profile URL. |
| `platform` | `string` | No | Target platform: `qqmusic`, `netease`, `kugou`. |

#### Response (`200 OK`)

```json
{
  "success": true,
  "data": {
    "platform": "qqmusic",
    "userId": "3197635836",
    "nickname": "冷汐",
    "total": 3,
    "playlists": [ ... ]
  }
}
```

---

### 6.4 Anonymous Aggregate Statistics

```http
GET /api/v1/stats
```

Returns coarse, privacy-preserving aggregate statistics (parses, tracks, exports, platform distribution, and cross-client activity metrics).

> 🛡️ **Privacy Notice on Activity Metrics**: PlaylistOut deliberately avoids cross-day identity tracking to maximize user privacy. Deduplication is performed strictly within individual UTC days (`visitorsToday`). The cumulative metric (`cumulativeDailyVisitors`, 全端活跃人次) is the sum of daily deduplicated activity: Web daily-unique visitors plus Plugin/CLI daily-active users. The same person may be counted again across different days, and may be counted once per channel on the same day.

> 🎯 **全端活跃人次（按天去重）口径**: Web = 每日去重访客（由服务端匿名哈希去重）；插件 = 加载即计（每日一次，旧版本插件在任意使用行为时由服务端派生计入）；CLI = 实际使用即计（解析/导出等行为时由服务端派生计入，`--no-telemetry` 用户不计入）。

#### Response (`200 OK`)

```json
{
  "success": true,
  "data": {
    "launchedAt": "2026-09-12",
    "cumulativeDailyVisitors": 316,
    "totalVisitors": 316,
    "visitorsToday": 110,
    "totalPageViews": 2297,
    "pageViewsToday": 911,
    "totalPlaylistsParsed": 1250,
    "playlistsParsedToday": 326,
    "totalTracksProcessed": 105400,
    "tracksProcessedToday": 8921,
    "totalExports": 860,
    "exportsToday": 95,
    "exportFormatsBreakdown": {
      "xlsx": 412,
      "txt": 204,
      "csv": 15,
      "json": 10,
      "m3u8": 8,
      "markdown": 14
    },
    "byPlatform": {
      "qqmusic": { "totalSuccess": 600, "todaySuccess": 326 },
      "netease": { "totalSuccess": 450, "todaySuccess": 0 },
      "kugou": { "totalSuccess": 120, "todaySuccess": 0 },
      "qishui": { "totalSuccess": 80, "todaySuccess": 0 },
      "kuwo": { "totalSuccess": 12, "todaySuccess": 0 },
      "migu": { "totalSuccess": 6, "todaySuccess": 0 },
      "spotify": { "totalSuccess": 24, "todaySuccess": 2 },
      "applemusic": { "totalSuccess": 19, "todaySuccess": 1 },
      "ytmusic": { "totalSuccess": 11, "todaySuccess": 1 }
    },
    "recentDays": [
      { "date": "2026-12-27", "parses": 42, "tracks": 5120, "exports": 35 }
    ],
    "generatedAt": "2026-12-28T12:00:00.000Z"
  }
}
```

#### Key Public Stats Field Definitions

| Field | Type | Description |
| :--- | :---: | :--- |
| `cumulativeDailyVisitors` | `number` | **Canonical metric**: 全端活跃人次（按天去重）. Cumulative sum of daily deduplicated activity: Web daily-unique visitors plus Plugin/CLI daily-active users. Does not perform cross-day tracking. |
| `totalVisitors` | `number` | **Deprecated compatibility alias** for `cumulativeDailyVisitors`. Semantically identical; guaranteed equal to `cumulativeDailyVisitors`. NOT an all-time globally unique person count. |
| `visitorsToday` | `number` | 今日全端活跃人次. Deduplicated within the current UTC day via anonymous salted cryptographic hashes (Web visitors + Plugin/CLI active users, 7-day hash retention). |
| `exportFormatsBreakdown` | `Record<string, number>` | Aggregate export totals across `xlsx`, `json`, `csv`, `txt`, `m3u8`, and `markdown`. |
| `byPlatform` | `Record<string, PlatformBreakdown>` | Aggregate parse totals (`totalSuccess`, `todaySuccess`) across all 9 supported platforms. |
| `recentDays` | `PublicDailyTrendEntry[]` | Daily aggregate trend (`date`, `parses`, `tracks`, `exports`) for recent UTC days. |

> Privacy boundary: `GET /api/stats` / `GET /api/v1/stats` exposes **only** the public-safe fields above. Hourly traffic (`hourlyTimeseries`), geography (`countries` / `regions`), client environments, and failure diagnostics are strictly maintainer-only and are served exclusively via authenticated Analytics V2 endpoints (§10.2).

---

### 6.5 Provider Registry & Capabilities Metadata

```http
GET /api/v1/providers
GET /api/providers
```

Returns self-describing metadata, visual themes, and capability flags for all registered music providers managed by `ProviderRegistry`. Enables frontend and third-party clients to dynamically render provider switchers, input badges, and feature toggles without hardcoding vendor IDs.

#### Response (`200 OK`)

```json
{
  "success": true,
  "data": [
    {
      "id": "qqmusic",
      "name": "QQ 音乐",
      "nameEn": "QQ Music",
      "themeColor": "#12B886",
      "capabilities": {
        "playlist": true,
        "userProfile": true,
        "numericId": true
      }
    },
    {
      "id": "netease",
      "name": "网易云音乐",
      "nameEn": "NetEase Cloud Music",
      "themeColor": "#FA5252",
      "capabilities": {
        "playlist": true,
        "userProfile": true,
        "numericId": true,
        "shortLink": true
      }
    },
    {
      "id": "kugou",
      "name": "酷狗音乐",
      "nameEn": "KuGou Music",
      "themeColor": "#228BE6",
      "capabilities": {
        "playlist": true,
        "userProfile": true,
        "userProfileRequiresAuth": true,
        "shortLink": true
      }
    },
    {
      "id": "qishui",
      "name": "汽水音乐",
      "nameEn": "QiShui Music",
      "themeColor": "#FAB005",
      "capabilities": {
        "playlist": true,
        "userProfile": false,
        "numericId": true,
        "shortLink": true
      }
    },
    {
      "id": "kuwo",
      "name": "酷我音乐",
      "nameEn": "KuWo Music",
      "themeColor": "#FD7E14",
      "capabilities": {
        "playlist": true,
        "userProfile": false,
        "shortLink": true
      }
    },
    {
      "id": "migu",
      "name": "咪咕音乐",
      "nameEn": "Migu Music",
      "themeColor": "#E64980",
      "capabilities": {
        "playlist": true,
        "userProfile": false,
        "numericId": true,
        "shortLink": true
      }
    },
    {
      "id": "spotify",
      "name": "Spotify",
      "nameEn": "Spotify",
      "themeColor": "#1db954",
      "capabilities": {
        "playlist": true,
        "userProfile": false,
        "shortLink": true
      }
    },
    {
      "id": "applemusic",
      "name": "Apple Music",
      "nameEn": "Apple Music",
      "themeColor": "#fa243c",
      "capabilities": {
        "playlist": true,
        "userProfile": false,
        "shortLink": true
      }
    },
    {
      "id": "ytmusic",
      "name": "YouTube Music",
      "nameEn": "YouTube Music",
      "themeColor": "#ff0000",
      "capabilities": {
        "playlist": true,
        "userProfile": false,
        "shortLink": true
      }
    }
  ]
}
```

---

### 6.6 Health Check

```http
GET /api/v1/health
```

#### Response (`200 OK`)

```json
{
  "status": "ok",
  "service": "playlistout-api",
  "version": "3.1.0"
}
```

---

## 7. Backward-Compatible Endpoints

For backward compatibility with existing frontends, bookmarks, and automated scripts, the following legacy routes remain permanently supported with identical logic:

- `GET /api/playlist` ➔ Alias to `GET /api/v1/playlist`
- `GET /api/user/playlists` ➔ Alias to `GET /api/v1/user/playlists`
- `GET /api/stats` ➔ Alias to `GET /api/v1/stats`
- `GET /health` & `GET /api/health` ➔ Alias to `GET /api/v1/health`

---

## 7.5 Frontend Event Ingestion & Client Trust Boundary (`POST /api/event`)

### Overview
`POST /api/event` is an internal telemetry ingestion endpoint used exclusively by official PlaylistOut frontend clients for recording aggregate anonymous statistics (export formats, clipboard copy modes, page visits, resolve telemetry, and daily-active heartbeats).

### Event Payload Types

| `type` | Payload schema | Typical clients |
| :--- | :--- | :--- |
| `visit` | `{ "type": "visit", "referrerSource"?: <enum> }` | Web |
| `export` | `{ "type": "export", "platform": <enum>, "format": <enum>, "trackCount"?: number }` | Web / CLI |
| `clipboard` | `{ "type": "clipboard", "platform": <enum>, "format": <enum>, "trackCount"?: number }` | Web |
| `resolve` | `{ "type": "resolve", "platform": <enum>, "outcome": <enum>, "trackCount"?, "latencyMs"?, "failureCode"? }` | CLI / plugins |
| `active` | `{ "type": "active" }` — strictly no other fields | Plugins (daily heartbeat) / CLI |
| `batch` | `{ "type": "batch", "events": [...] }` — up to 200 items | Official CLI |

The `active` heartbeat carries no client-supplied data. The server derives channel, client id, country/region, UTC hour, and a truncated one-way dedup hash (`date + scope + IP + version-stripped UA + salt`); raw IP / UA are never stored, and dedup hashes are retained for 7 days (cross-client DAU).

### Client Event Trust Boundary & Analytics Trust Levels
In public Single Page Applications (SPAs) without mandatory user login or hardware attestation, browser telemetry cannot achieve absolute cryptographic authenticity. PlaylistOut enforces a realistic, honest trust model:

| Data Element | Source | Trust Level | Description |
| :--- | :--- | :--- | :--- |
| **Client IP** | Cloudflare Edge (`CF-Connecting-IP`) | **Server-derived** | Determined by the edge network. `X-Forwarded-For` is strictly ignored for security identity. |
| **User-Agent** | Request Header | **Server-observed** | Inspected by the server and parsed into coarse categories (desktop/mobile, browser family). Full UA strings are never persisted. |
| **Geography** | Cloudflare (`request.cf`) | **Server-derived** | Country, region, and city derived by Cloudflare GeoIP at ingestion time. |
| **Platform** | Client JSON payload | **Validated Client-Reported** | Strictly validated against allowlist (`qqmusic`, `netease`, `kugou`, `qishui`, `kuwo`, `migu`, `spotify`, `applemusic`, `ytmusic`). |
| **Format / Mode** | Client JSON payload | **Validated Client-Reported** | Strictly validated against platform/format schemas. |
| **Track Count** | Client JSON payload | **Bounded Client-Reported** | Bounded integer between `0` and `50,000`. Telemetry metric only, not server truth. |
| **Referrer Source** | Browser Client Classifier | **Validated Client-Reported** | Coarse acquisition category classified client-side before transmission (`chatgpt`, `google`, `github`, `direct`, `other_web`, etc.). Raw `document.referrer` URLs, paths, search queries, fragments, and raw campaign values are NEVER transmitted in telemetry. Unknown or invalid categories are rejected with `400 INVALID_INPUT`. |

### Security Invariants for `/api/event`
1. **Event Origin Gate (Browser Boundary)**:
   - Only exact official origins (`https://playlistout.com`, `https://www.playlistout.com`, `https://playlistout.lengxiqwq.com`, `https://lengxiqwq.github.io`, and approved local dev ports) are permitted.
   - Missing Origin, `Origin: null`, wildcards, or unauthorized subdomains (e.g. `foo.lengxiqwq.com`, `fake.playlistout.com`) receive `403 FORBIDDEN` before any database access or body parsing.
   - Exemptions for non-browser clients: the official CLI (`X-PlaylistOut-Client-Type: cli` + `official_cli`) and registered plugin/ecosystem integrations (`plugin`/`app` + a client id from the committed plugin registry, e.g. `musicfree`) may omit `Origin`. This matches the existing attribution trust model (declared headers; no new trust boundary) — unregistered ids still require a valid Origin.
   - When an `Origin` header is present, it must pass validation regardless of client headers.
   - *Note*: Origin validation is a browser cross-origin boundary, not cryptographic authentication.
2. **No Client-Driven UV Inflation**:
   - Client `deviceId` is strictly prohibited and rejected with `400 INVALID_INPUT` if present.
   - Daily unique visitors are deduplicated strictly via server-derived connection IP, server-observed UA signal, date, and salt.
   - Daily-active users (plugin/CLI) use the same pattern: a truncated one-way hash of `date + scope + IP + version-stripped UA + salt` with 7-day retention; the `active` event itself carries no fields, and `active` from non-plugin/CLI channels is a silent no-op.
3. **Data Minimization Before Transmission (Referrer Minimization)**:
   - Full `document.referrer` URLs, paths, search queries, fragments, and raw campaign parameters NEVER cross the network boundary.
   - Client performs coarse classification in-browser and transmits only `referrerSource` from a strict finite enum allowlist.
   - Legacy `referrer` field is strictly rejected with `400 INVALID_INPUT`.
   - Unknown/unrecognized categories are rejected with generic `400 INVALID_INPUT` without echoing invalid inputs.
4. **Strict JSON & Schema Guard**:
   - `Content-Type` must be `application/json`.
   - Body size must not exceed 1024 bytes for standard single events (official CLI `batch` payloads: 65536 bytes max), verified by a chunked streaming reader.
   - Any unknown/extra fields trigger `400 INVALID_INPUT` (the `active` heartbeat allows only `type`).
5. **Cross-Isolate Durable Abuse Control**:
   - Fast in-memory burst guard + D1-backed ephemeral rate bucket (`60 requests / minute`).
   - Rate limit keys are short-lived salted one-way hashes (no raw IP stored).
   - Rate-limited rejections (429) do not write to D1 (zero write amplification).
6. **Fail-Safe Operation**:
   - Analytics ingestion failures never disrupt user actions (returns `204 No Content`).
   - If the rate limiter database experiences an outage, it fails closed on telemetry writes (0 events recorded) while returning `204` to the client.

---

## 8. KuGou Ephemeral Authentication & Upstream Constraints

### 8.1 Upstream Constraint Background

Unlike QQ Music and NetEase Cloud Music, KuGou Music enforces strict anti-scraping and app-funneling measures on its web ecosystem:
1. **Public H5 Share Pages (`m.kugou.com/songlist/...`)**: KuGou embeds only the **first 10 tracks** in the SSR HTML (`window.$output.info.songs`). All pagination and AJAX APIs (e.g. `mobilecdn.kugou.com/api/v3/songlist/...`) return `Access Deny !!!` to unauthenticated clients, intentionally forcing users to open their mobile App to view further songs.
2. **User Profile Playlists**: KuGou provides no public, unauthenticated web profile pages for user playlist collections. The user playlist API (`cloudlist.service.kugou.com`) resides on KuGou's authenticated mobile gateway.

### 8.2 PlaylistOut Retrieval Model for KuGou

To handle this restriction gracefully without breaking or crashing:
- **Zero-Login Public Preview**: When queried without credentials, PlaylistOut returns the 10 preview tracks, marks `trackCount` with the true total count (e.g. `417`), and tags the response envelope with:
  ```json
  "retrieval": {
    "mode": "preview",
    "reason": "auth_required"
  }
  ```
- **Full Unlock via Token**: When the creator's session credentials (`token` and `userid`) are attached, PlaylistOut authenticates against KuGou's mobile cloudlist gateway, retrieving **100% of all tracks** (up to 15,000 tracks with automatic batch pagination).

### 8.3 Providing Credentials in API Calls

Credentials must be supplied exclusively via standard HTTP headers. **Never pass tokens in query strings** (`?token=...` is rejected with `400 INVALID_INPUT`):

- `Authorization: Bearer <kugou_token>` (or `X-Kugou-Token: <kugou_token>`)
- `X-Kugou-Userid: <kugou_userid>`

### 8.4 Obtaining KuGou Credentials

- **In the Web UI**:
  - **Desktop / Tablets**: Click "连接酷狗账号" to display a dynamic QR code. Scan using the official KuGou App on your phone.
  - **Mobile Phones**: Directly click "跳转酷狗 App 一键登录" (One-click App Jump). This opens the KuGou mobile app via deep link (`kugouURL://...`) to confirm login immediately on the same device without needing a second screen.
  - **Developer API Credentials Panel**: Once connected, the modal displays a "开发者 API 凭证" card where you can one-click copy:
    - Ready-to-run **cURL Command** (including `Authorization: Bearer ...` and `X-Kugou-Userid: ...`)
    - Raw **Token** string
    - Raw **UserID** string
- **In Third-Party Client Applications**:
  1. `GET /api/kugou/login/qr` — Requests a new QR code session (`qrcode`, `qrcode_img`).
  2. `GET /api/kugou/login/check?qrcode=<qrcode>` — Polls until scan confirmed (`status: 4`), returning `{ token, userid }`.
  3. Pass `{ token, userid }` in subsequent request headers.


---

## 9. Code Examples for Developers

### 9.1 cURL

#### Universal Resolver — Single Playlist
```bash
curl -s "https://playlistout-api.lengxiqwq.com/api/v1/resolve?q=https://y.qq.com/n/ryqq/playlist/9044196528"
```

#### Universal Resolver — NetEase Playlist via App Share Text
```bash
curl -s "https://playlistout-api.lengxiqwq.com/api/v1/resolve?q=%E5%88%86%E4%BA%AB%E6%AD%8C%E5%8D%95%20https://163cn.tv/bgpHWLfw"
```

#### Universal Resolver — Soda Music (汽水音乐) Share Link
```bash
curl -s "https://playlistout-api.lengxiqwq.com/api/v1/resolve?q=https://qishui.douyin.com/s/iXHhKHhY/"
```

#### Universal Resolver — Numeric ID with Explicit Disambiguation
```bash
curl -s "https://playlistout-api.lengxiqwq.com/api/v1/resolve?q=2756674066&type=playlist&platform=netease"
```

#### KuGou Playlist with Ephemeral Token Headers (Universal Resolver)
```bash
curl -s "https://playlistout-api.lengxiqwq.com/api/v1/resolve?q=https://www.kugou.com/songlist/gcid_3zr52qfrzaz06a/" \
  -H "Authorization: Bearer YOUR_KUGOU_TOKEN" \
  -H "X-Kugou-Userid: YOUR_KUGOU_USERID"
```

#### KuGou User Profile Playlists Collection
```bash
curl -s "https://playlistout-api.lengxiqwq.com/api/v1/user/playlists?uid=YOUR_KUGOU_USERID&platform=kugou" \
  -H "Authorization: Bearer YOUR_KUGOU_TOKEN" \
  -H "X-Kugou-Userid: YOUR_KUGOU_USERID"
```

#### KuGou Single Playlist (Direct Endpoint)
```bash
curl -s "https://playlistout-api.lengxiqwq.com/api/v1/playlist?url=https://m.kugou.com/songlist/gcid_3zr52qfrz2z063/?src_cid=1000&uid=YOUR_KUGOU_USERID&platform=kugou" \
  -H "Authorization: Bearer YOUR_KUGOU_TOKEN" \
  -H "X-Kugou-Userid: YOUR_KUGOU_USERID"
```

---

### 9.2 JavaScript / TypeScript (`fetch`)

```typescript
interface ResolveResponse<T = unknown> {
  success: boolean;
  data?: {
    kind: 'playlist' | 'user_playlists';
    platform: 'qqmusic' | 'netease' | 'kugou' | 'qishui' | 'kuwo' | 'migu' | 'spotify' | 'applemusic' | 'ytmusic';
    result: T;
  };
  error?: {
    code: string;
    message: string;
    details?: unknown;
  };
}

async function resolveMusicInput(input: string): Promise<void> {
  const url = new URL('https://playlistout-api.lengxiqwq.com/api/v1/resolve');
  url.searchParams.set('q', input);

  const response = await fetch(url.toString(), {
    method: 'GET',
    headers: {
      Accept: 'application/json',
    },
  });

  const data: ResolveResponse = await response.json();

  if (!data.success) {
    if (data.error?.code === 'AMBIGUOUS_INPUT') {
      console.warn('Multiple candidates matched:', data.error.details);
      // Prompt user to specify platform or type
    } else {
      console.error('Resolution error:', data.error?.message);
    }
    return;
  }

  if (data.data?.kind === 'playlist') {
    const playlist = data.data.result as any;
    console.log(`[${data.data.platform}] ${playlist.name} (${playlist.tracks.length} tracks)`);
  } else if (data.data?.kind === 'user_playlists') {
    const user = data.data.result as any;
    console.log(`[${data.data.platform}] User ${user.nickname} has ${user.playlists.length} playlists`);
  }
}

// Example calls
resolveMusicInput('https://music.163.com/#/playlist?id=2756674066');
resolveMusicInput('QQ: 3197635836');
```

---

### 9.3 Python (`requests`)

```python
import requests

API_BASE = "https://playlistout-api.lengxiqwq.com/api/v1"

def resolve_input(query: str, target_type: str = "auto", platform: str = "auto"):
    params = {
        "q": query,
        "type": target_type,
        "platform": platform,
    }
    response = requests.get(f"{API_BASE}/resolve", params=params, timeout=15)
    data = response.json()
    
    if not data.get("success"):
        error = data.get("error", {})
        code = error.get("code")
        if code == "AMBIGUOUS_INPUT":
            print("Ambiguous input! Candidates:", error.get("details", {}).get("candidates"))
        else:
            print(f"Error [{code}]: {error.get('message')}")
        return None
        
    result_data = data["data"]
    kind = result_data["kind"]
    platform_name = result_data["platform"]
    result = result_data["result"]
    
    if kind == "playlist":
        print(f"[{platform_name}] Playlist: '{result.get('name')}' ({len(result.get('tracks', []))} tracks)")
    elif kind == "user_playlists":
        print(f"[{platform_name}] User: '{result.get('nickname')}' ({len(result.get('playlists', []))} playlists)")
        
    return result

if __name__ == "__main__":
    # 1. Parse QQ Music Playlist
    resolve_input("https://y.qq.com/n/ryqq/playlist/9044196528")
    
    # 2. Parse Qishui Shortlink
    resolve_input("https://qishui.douyin.com/s/iXHhKHhY/")
    
    # 3. Disambiguate Numeric ID
    resolve_input("2756674066", target_type="playlist", platform="netease")

    # 4. Parse KuGou Playlist with Token to unlock 100% full tracks
    headers = {
        "Authorization": "Bearer YOUR_KUGOU_TOKEN",
        "X-Kugou-Userid": "YOUR_KUGOU_USERID"
    }
    res = requests.get(
        f"{API_BASE}/resolve",
        params={"q": "https://m.kugou.com/songlist/gcid_3zr52qfrz2z063/?src_cid=1000&uid=1425711902"},
        headers=headers,
        timeout=15
    )
    print("KuGou Full Response:", res.json())
```

---

## 10. Product Statistics & Maintainer Analytics Specification

Governed by `docs/PROJECT-CONSTITUTION.md` Sections 7 & 9.

PlaylistOut enforces a strict separation between **Public Product Statistics** (intended for public transparency, the open web frontend, and GitHub README stats) and **Private Maintainer Analytics** (intended strictly for operational engineering diagnostics and capacity planning).

### 10.1 Public Statistics (`GET /api/stats` & `GET /api/v1/stats`)

> **Analytics V2 cutover:** The public response contract is unchanged. Lifetime counters are continuity-bridged at the production cutover point: the exact legacy public value at cutover is preserved, and only post-cutover Analytics V2 deltas are added. Earlier trend days remain read-only historical data; new days are sourced directly from V2. This prevents visible counters from resetting or jumping when storage architecture changes.


- **Authentication**: None (open public endpoint).
- **CORS**: `Access-Control-Allow-Origin: *` (unrestricted browser access).
- **Cache-Control**: Edge cached (`public, max-age=600, s-maxage=600`) with a 5-minute in-memory isolate cache. Verified maintainers may pass `?verify` with Bearer authentication to bypass cache during reconciliation.
- **Privacy Boundary**: Executes zero private queries. Leaks zero geographic, provincial, client-device, hourly, or internal operational dimensions.
- **Response Schema (`PublicStatsResponse`)**:
  ```json
  {
    "success": true,
    "data": {
      "launchedAt": "2026-09-12",
      "cumulativeDailyVisitors": 343,
      "totalVisitors": 343,
      "visitorsToday": 15,
      "totalPageViews": 2655,
      "pageViewsToday": 147,
      "totalPlaylistsParsed": 190,
      "playlistsParsedToday": 5,
      "totalTracksProcessed": 64893,
      "tracksProcessedToday": 1602,
      "totalExports": 649,
      "exportsToday": 36,
      "exportFormatsBreakdown": { "xlsx": 412, "txt": 204, "csv": 15, "json": 10, "m3u8": 8, "markdown": 14 },
      "byPlatform": {
        "qqmusic": { "totalSuccess": 134, "todaySuccess": 3 },
        "netease": { "totalSuccess": 20, "todaySuccess": 1 },
        "kugou": { "totalSuccess": 28, "todaySuccess": 1 },
        "qishui": { "totalSuccess": 8, "todaySuccess": 0 },
        "kuwo": { "totalSuccess": 12, "todaySuccess": 0 },
        "migu": { "totalSuccess": 6, "todaySuccess": 0 },
        "spotify": { "totalSuccess": 18, "todaySuccess": 1 },
        "applemusic": { "totalSuccess": 14, "todaySuccess": 1 },
        "ytmusic": { "totalSuccess": 9, "todaySuccess": 0 }
      },
      "recentDays": [
        { "date": "2026-12-27", "parses": 5, "tracks": 1602, "exports": 36 }
      ],
      "generatedAt": "2026-12-28T14:30:00.000Z"
    }
  }
  ```

### 10.2 Maintainer Analytics V2

The retired `GET /api/internal/stats` endpoint returns `404 NOT_FOUND`. Analytics V2 exposes two token-protected maintainer reads:

- `GET /api/internal/analytics/v2` — filtered/aggregated query endpoint for diagnostics and tests.
- `GET /api/internal/analytics/v2/snapshot` — full bounded aggregate snapshot used by the local Dashboard. It returns the V2 aggregate cubes plus maintainer quarantine/feedback rows in one authenticated response.

Both endpoints:

- **Authentication**: require `Authorization: Bearer <INSIGHTS_ADMIN_TOKEN>` (with brute-force lockout protection).
- **CORS**: strictly origin-restricted (`Vary: Origin`, never `*`) — allowed only from official trusted PlaylistOut origins in production (`PRODUCTION_ALLOWED_ORIGINS`) and approved localhost dev ports in development; unauthorized origins receive `403` on preflight and no `Access-Control-Allow-Origin`.
- **Cache-Control**: `no-store, no-cache, must-revalidate`.

Dashboard V3 calls the snapshot endpoint **once when the Python process starts**. All date, channel, client, platform, geography, environment, reliability, and quarantine browsing after that is computed from the in-memory local snapshot. Reloading the browser page does not hit the Worker again. The only read-side action that fetches a new cloud snapshot is the explicit **刷新云端数据 / Refresh cloud data** control.

The filtered query endpoint supports:
  - `from=YYYY-MM-DD`
  - `to=YYYY-MM-DD`
  - `channel=web|plugin|api|internal|legacy_mixed`
  - `client=official_web|musicfree|anonymous_api|internal|legacy_unknown|unknown_plugin`
  - `platform=qqmusic|netease|kugou|qishui|kuwo|migu|spotify|applemusic|ytmusic|unknown|none`
  - `country=XX`
  - `region=<bounded value>`
- **Maximum range**: 366 days.
- **Response**: aggregate-only overview, daily timeseries, single-day hourly timeseries, bounded breakdowns, coarse geography/environment, available filter values, and data-quality checks. `hourlyTimeseries` is returned only for a single UTC day without geography filters; dashboards may convert those UTC hour labels for display without reordering buckets.

Important dimensions include:

- resolver outcome / failure code / failure class / failure stage
- requested type / requested platform / input type
- provider failure path
- latency bucket
- export format / clipboard mode / export playlist-size bucket
- client version / host platform
- referrer source
- rate-limit endpoint
- migration destination / migration provider

No raw analytics query, token, cookie, raw IP, complete User-Agent, song metadata, or raw exception message is stored or returned. The snapshot may contain the same maintainer-only feedback rows already available from `/api/internal/feedback` (including user-submitted failed playlist URLs) and quarantined aggregate records; it remains Bearer-authenticated, no-CORS, and localhost-only in normal Dashboard use.

Filter-scope rules are intentional privacy boundaries: geography filters affect the overview/timeseries/geo cube but do not retroactively correlate failure/latency breakdowns; environment data supports date/channel/client filters but not platform/geography filters. Dashboard V3 surfaces these scope limitations explicitly instead of implying correlations that are not stored.

### 10.3 Resolve Failure Telemetry

Every invocation of `GET /api/v1/resolve` records exactly one authoritative terminal outcome in Analytics V2:

- `success_playlist`
- `success_user`
- `failure`

Internal multi-provider/disambiguation probes are silent and do not inflate request/failure counters.

The canonical storage model is:

- `analytics_v2_daily_core` / `analytics_v2_hourly_core` for bounded counters
- `analytics_v2_breakdown` for failure/result/latency/provider-path dimensions
- `analytics_v2_geo` for coarse country/region aggregates
- `analytics_v2_client_env` for coarse browser/device/OS aggregates

The core invariant is:

```
resolve_request = playlist_success + user_success + resolve_failure
```

The public `/api/stats` contract exposes only safe product totals and never exposes maintainer-only failure/geography/environment breakdowns.

### 10.4 Analytics V1 Retirement

Analytics V1 fact tables and the `/api/internal/stats` compatibility endpoint have been permanently retired. Historical public daily trend needed by `/api/stats` is compactly preserved in `analytics_v2_public_history`; public lifetime continuity is preserved by the cutover baseline.

Current deployments fail closed if the retired V1 fact tables reappear or if the public API no longer matches the production D1 continuity bridge.
