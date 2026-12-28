# PlaylistOut Project Constitution

> This document defines the non-negotiable product, architecture, privacy, security, and implementation rules for PlaylistOut. All future product proposals, AI-generated changes, pull requests, and refactors must follow it unless this document is explicitly revised first.

## 1. Project Identity

**Project name:** PlaylistOut  
**Primary domain:** `playlistout.lengxiqwq.com`  
**Repository:** `LengxiQwQ/playlistout`

PlaylistOut is a lightweight, privacy-friendly web tool for exporting public music playlists into structured data files.

The core user journey is intentionally simple:

1. Open PlaylistOut.
2. Paste a supported public playlist URL.
3. Parse the playlist.
4. Preview structured track data.
5. Export or copy the data.

The product principle is:

> **Paste. Parse. Export.**

PlaylistOut is not a music player, downloader, streaming service, account system, or full music-migration SaaS.

---

## 2. Current Production Scope

The original QQ Music-only Web MVP shipped with v2.0.0 and is release history. The current production baseline is the v3.1.x maintenance line (`v3.1.0`).

Current supported product capabilities are:

- public playlist parsing for **9 music platforms**: **QQ Music** (`qqmusic`), **NetEase Cloud Music** (`netease`), **KuGou Music** (`kugou`, including zero-login KuGou Lite collections), **QiShui Music** (`qishui`, with dual `qishui`/`douyin` channels), **KuWo Music** (`kuwo`), **Migu Music** (`migu`), **Spotify** (`spotify`), **Apple Music** (`applemusic`, with `appleNames=original|storefront` preference), and **YouTube Music** (`ytmusic`)
- public user-playlist discovery where a provider exposes a supported, trustworthy path (`qqmusic`, `netease`, and authenticated `kugou`)
- browser-local TXT / CSV / XLSX / JSON / M3U8 / Markdown export via modular plugin pipeline (plus domestic-platform LX Music / Listen 1 export formats)
- standalone cross-platform Python CLI (`cli/main.py` / `python -m cli`) covering all 9 platforms and all 6 standard export formats
- clipboard copy workflows
- Public API v1 for third-party applications, scripts, and migration tools
- the MusicFree integration plugin plus an active interoperability lane for other open-source players
- privacy-preserving aggregate Analytics V2 for public statistics and maintainer diagnostics

The product principle remains:

> **Paste. Parse. Export. Keep moving.**

### Explicit non-goals & boundaries

Do not add any of the following without explicit maintainer approval for a scoped change:

- PlaylistOut user registration, passwords, or user databases
- server-side persistence of music-platform credentials or auth tokens
- permanent user tracking or cross-day fingerprinting
- cookie imports or session hijacking
- cloud synchronization or server-side export-file hosting
- music streaming/playback or media-file downloading
- lyrics scraping or audio extraction
- social features, comments, or algorithmic recommendations
- commercial monetization, payments, or ads
- generic proxy or scraping services
- direct platform-to-platform migration merely to duplicate mature existing tools without a concrete interoperability need

Third-party platform authentication is allowed only when required to access content the user is already authorized to view. KuGou optional QR authorization is the current example: credentials stay in the user's browser, are transmitted only in request headers when needed for the upstream request, and must never be persisted to D1, analytics, logs, or repository files.

**Player-integration boundary (deliberate revision, 2026-10-16).** The non-goals above scope every **PlaylistOut-hosted surface** — website, Worker API, CLI, analytics: those stay parse-only and never stream, proxy, download, or persist media. The **client-side player integration** (`plugins/musicfree/`) runs entirely inside the user's own player on the user's own device and is a consumer of this project, not a hosted service. To keep playlists that the plugin itself imported playable after its native-platform routing migration, that integration may resolve playback and lyric sources for those imported items from public third-party endpoints, strictly as a last-resort fallback after native plugins and cross-plugin rescue, and only under all of these limits:

- client-side only: nothing is proxied, cached, or stored by PlaylistOut servers; no generic `/proxy?url=...` endpoint exists;
- scoped to items the plugin itself imported (explicitly marked via `_playlistoutImported: true` or legacy `_originPlatform`, never merely by third-party `_src` fields); no bulk crawling of catalogs;
- strict matching only: same title + exact artist (unknown/empty artists rejected) + symmetric version tags + verified duration; anything else is skipped rather than played;
- media URLs (including 302 redirect terminal hosts and audio `Content-Type`) are validated against a fixed host allowlist; unknown or fabricated source hosts are never returned;
- no download, export, or offline-media features are added on this boundary.

This deliberately restores (and upgrades) the client-side fallback capability that plugin v2.0.0 had temporarily removed, and supersedes the blanket reading of the "music streaming/playback" and "lyrics scraping" bullets **for this client-side plugin lane only**.

---

## 3. Locked Technical Direction

The initial architecture is fixed as follows.

### Frontend

- React
- TypeScript
- Vite
- static deployment
- **Cloudflare Pages** (primary production target) and **GitHub Pages** (secondary mirror / initial target), both deployed from `.github/workflows/deploy-pages.yml`
- custom domain: `playlistout.lengxiqwq.com`

Do not replace this with Next.js, Nuxt, SSR, a Node server, or another full-stack framework without first revising this constitution.

### API / Network layer

- Cloudflare Workers
- TypeScript
- public API domain target: `playlistout-api.lengxiqwq.com`

The Worker exists only because browsers cannot reliably request every music-platform endpoint directly due to CORS, protected headers, signing rules, or platform-specific restrictions.

### Database / analytics

- No application database is allowed for persisted playlist or track content.
- Cloudflare D1 may store only privacy-preserving aggregate Analytics V2 data and bounded operational state required for rate limiting, security quarantine, feedback workflow, migration metadata, or short-lived daily-visitor deduplication.
- Raw playlist/song content, credentials, raw IP addresses, complete User-Agent strings, and cross-day user identities must never be persisted.
- Analytics V2 is the only production analytics backend. Public statistics and maintainer-only analytics remain separate contracts.
- Cloudflare Web Analytics may be used for site-level traffic where it avoids duplicating detailed tracking in D1.

### Python CLI

The unified CLI entrypoint (`cli/main.py` / `cli/playlistout.py`) with platform adapters under `cli/platforms/` (covering all 9 platforms) and shared `cli/core/`, together with the legacy standalone per-vendor scripts (`cli/<vendor>/`), remain first-class standalone tools and technical references.

They must stay independently testable and must never become a hidden runtime dependency of the Worker.

---

## 4. Architectural Boundary

The system must preserve a strict separation of responsibilities.

### Browser / frontend responsibilities

The frontend is responsible for:

- URL input and validation UX
- platform identification UX
- calling PlaylistOut API endpoints
- loading/error/success states
- rendering playlist metadata and track tables
- sorting/filtering/searching when later required
- TXT generation
- CSV generation
- XLSX generation
- JSON generation
- M3U8 generation
- Markdown generation
- clipboard copy operations
- downloads directly to the user's device

The frontend must **not** directly depend on unstable platform-specific response shapes.

It consumes only PlaylistOut's normalized API model.

### Cloudflare Worker responsibilities

The Worker is responsible for:

- validating the requested platform and playlist identifier
- invoking only approved music-platform endpoints
- handling required platform headers/request formats
- pagination when needed
- parsing platform-specific responses
- detecting incomplete or invalid responses
- converting source data into the normalized PlaylistOut model
- returning structured JSON
- recording minimal anonymous aggregate counters when enabled

The Worker must **not**:

- generate XLSX/CSV/TXT/JSON/M3U8/Markdown files
- store exported files
- persist playlist contents or song lists to D1 or any application database
- maintain user accounts
- become a general-purpose HTTP proxy

**Short-lived public Edge Cache boundary (deliberate revision, v3.1.0).** To protect free-tier upstream budgets and reduce duplicate upstream fetches for viral public playlists, the Worker may store **read-only, unauthenticated, complete public playlists** (`HTTP 200`, `retrieval.mode === 'full'`, `tracks.length > 0`) in Cloudflare Edge Cache (`caches.default`) with a fixed **5-minute TTL (`300s`)** (`worker/src/utils/playlist-cache.ts`). This is strictly a short-lived HTTP response cache, not persistent storage:

- requests carrying any credentials (`Authorization` / `X-Kugou-Token` / `X-Kugou-Userid`) bypass cache completely (never read, never written);
- error responses, empty playlists, `partial` retrievals, and `preview` retrievals are never cached;
- cache keys contain only normalized public identifiers (`platform`, canonical playlist ID, and public formatting parameters such as `appleNames`/`storefront`/`channel`), never user identifiers;
- all cache operations fail open and never persist data into D1 or user histories.

---

## 5. Provider Architecture

Every music platform must be isolated behind a provider implementation.

Current production providers (9 platforms, single source of truth in `worker/src/providers/platforms.ts`):

- `qqmusic`
- `netease`
- `kugou`
- `qishui`
- `kuwo`
- `migu`
- `spotify`
- `applemusic`
- `ytmusic`

Additional providers may be added only when there is a concrete user or integration need. Provider count is not a product goal.

Adding or maintaining a provider must not require redesigning the frontend or normalized playlist model.

Every provider must:

1. recognize and validate only inputs it intentionally supports
2. extract or validate provider identifiers
3. fetch only allowlisted upstream endpoints
4. use bounded pagination and explicit completeness / partial-retrieval disclosure
5. normalize source fields into the shared PlaylistOut model
6. preserve original track order and legitimate duplicates
7. fail clearly and safely when source data cannot be trusted or yields zero valid tracks
8. include deterministic regression tests and real-source validation for production-facing changes

Provider-specific source shapes must not leak into generic frontend components or public API consumers.

---

## 6. Normalized Data Contract

The normalized model must remain platform-independent across all current and future providers.

A playlist should conceptually contain:

```ts
interface Playlist {
  platform: string;
  id: string;
  name: string;
  creator?: string;
  coverUrl?: string;
  trackCount: number;
  tracks: Track[];
  retrieval?: PlaylistRetrievalInfo;
  channel?: 'qishui' | 'douyin';
  availableChannels?: ('qishui' | 'douyin')[];
  youtube?: YoutubePlaylistMeta;
}

interface Track {
  index: number;
  title: string;
  artist: string;
  album?: string;
  id?: string;
  isrc?: string;
  durationMs?: number;
  sourceUrl?: string;
  status?: 'playable' | 'unplayable' | 'geo_blocked' | 'vip' | 'paid' | 'unknown';
  appleStorefront?: { title: string; artist: string; album?: string };
  youtube?: YoutubeTrackMeta;
}
```

Exact implementation details may evolve, but the following invariants must remain:

- track order is explicit
- multiple artists are represented correctly
- UI/export code is platform-neutral
- missing optional metadata is represented safely, not fabricated (for example, `status: 'unknown'` must never fabricate `isVip: false` or `isAvailable: true`)
- platform-specific extensions (such as `youtube`, `bilibili`, `appleStorefront`) stay cleanly namespaced and optional
- source data must never be silently replaced with guessed values

---

## 7. Privacy Rules

PlaylistOut is privacy-first by design.

The application must not persist:

- playlist URLs
- playlist IDs as user-history records
- song titles
- artist names
- album names
- exported files
- QQ numbers
- login cookies
- account credentials
- user profiles

Analytics may store only bounded, privacy-preserving aggregate or short-lived helper data needed for documented product/operational questions. Approved dimensions include date/hour buckets, product channel/client category, platform, coarse geography, bounded failure/latency categories (including bounded `failure_reason` sub-classification: `upstream_risk_control`, `private_playlist`, `missing_playlist_id`, maintainer-only), export/copy format, and coarse client environment.

Playlist contents are transient processing data and must not become a server-side dataset. Raw IP addresses, full referrer URLs, complete User-Agent strings, raw queries, playlist/song identifiers as user history, and persistent user/device identifiers are prohibited.

No telemetry system or new dimension may be added silently. New analytics must document its purpose, privacy boundary, retention model, and public/private exposure before deployment.

Raw D1 exports/backups must never be committed to the public repository. Production recovery uses D1 Time Travel and/or private external backups; public repository fixtures must contain only synthetic or explicitly public-safe data.

---

## 8. Security Rules

### No arbitrary proxying

The API must never expose an endpoint equivalent to:

```text
/proxy?url=<arbitrary-user-controlled-url>
```

Users must not be able to make PlaylistOut Workers fetch arbitrary hosts.

Provider code must use an explicit allowlist of expected upstream domains and internally construct upstream requests.

### Input validation

- validate playlist IDs and expected URL shapes
- reject unsupported platforms cleanly
- apply reasonable input-length limits
- never execute user-provided code or templates

### Outbound requests

- use timeouts where supported
- use bounded pagination
- cap response size / track count reasonably
- fail closed when upstream responses are malformed, stall in pagination loops, or yield zero valid tracks for non-empty playlists; surface partial results transparently via `retrieval` when valid tracks are retrieved despite upstream omissions or mid-pagination truncation

### Abuse control

Rate limiting may be added at the Worker/Cloudflare layer.

It should protect the free infrastructure without collecting unnecessary personal data.

---

## 9. Analytics Rules

Analytics must remain useful without becoming user tracking.

### Public product statistics

`GET /api/stats` / `GET /api/v1/stats` may expose only public-safe aggregate product counters and recent aggregate trends. It must not leak maintainer-only geography, environment, security, or failure-diagnostic dimensions.

### Maintainer Analytics V2

The maintainer Analytics V2 surface consists of the Bearer-authenticated, origin-restricted internal endpoints (`/api/internal/analytics/v2`, `/api/internal/analytics/v2/snapshot`, `/api/internal/auth/verify`, `/api/internal/feedback`, `/api/internal/quarantine`).

**Maintainer Dashboard CORS boundary (deliberate revision, v3.1.0).** To support both the loopback Python Dashboard V3 (`scripts/utils/dashboard.py`) and the official maintainer web dashboard (`web/dashboard.html`) without exposing internal endpoints to arbitrary websites:

- Maintainer endpoints enforce **Bearer token authentication** with constant-time comparison and brute-force lockout (`worker/src/auth.ts`).
- Browser CORS is **strictly origin-restricted** (`worker/src/cors.ts`, `Vary: Origin`, never wildcard `*`): only exact trusted production origins (`PRODUCTION_ALLOWED_ORIGINS`: `https://playlistout.com`, `https://www.playlistout.com`, `https://playlistout.lengxiqwq.com`, `https://lengxiqwq.github.io`) are allowed in production, with `LOCAL_DEV_ALLOWED_ORIGINS` permitted only in local development (`ENVIRONMENT === 'development'` or loopback request host). Any other origin receives `403 Forbidden` on `OPTIONS` preflight and zero `Access-Control-Allow-Origin` header.
- Dashboard V3 remains snapshot-first for normal viewing: one cloud fetch at startup (or explicit manual refresh), followed by local in-memory filtering so routine date/tab/filter navigation does not consume additional Worker requests.

Analytics V2 stores bounded aggregate cubes. It must not introduce request/session/user identities merely to make dimensions joinable. Geography, environment, and reliability data may intentionally remain separate privacy cubes; the dashboard must explain filter-scope boundaries instead of fabricating correlations.

### Security and operational state

Rate-limit state, security quarantine, migration audit metadata, feedback workflow state, and short-lived daily visitor hashes may exist in D1 only within their documented bounded purpose and retention rules. They must not become a shadow playlist/user history.

A parse is counted as successful only after provider success/completeness checks pass. Analytics failures must never change the success or failure of the user's playlist/export action.

---

## 10. Repository Direction

PlaylistOut is a monorepo containing the website, Worker, standalone CLIs, player integrations, documentation, analytics maintenance tooling, and automation.

Current top-level structure:

```text
playlistout/
├── web/                  # React + TypeScript + Vite frontend (Cloudflare Pages + GitHub Pages)
├── worker/               # Cloudflare Worker API + D1 migrations + 9 platform providers
├── cli/
│   ├── core/             # shared detector, models, exporters, version, self-test
│   ├── platforms/        # 9 registered platform adapters (@register_platform)
│   └── <vendor>/         # legacy standalone per-vendor Python scripts
├── plugins/
│   └── musicfree/        # MusicFree integration
├── distribution/         # npm / scoop / winget packaging metadata
├── docs/                 # API/data contracts/governance and implementation guides
├── insights/             # public-safe repository traffic snapshots only; never raw D1 dumps
├── scripts/              # build, CI, D1, dashboard, release, maintenance tools
├── .github/workflows/    # CI, Pages, Worker, CLI release, live acceptance, insights
├── README.md
└── LICENSE
```

The exact internal subfolders may evolve, but the top-level separation between product surfaces, provider/runtime code, CLIs, integrations, documentation, and maintenance tooling should remain clear.

---

## 11. Python CLI Rules

The unified Python CLI (covering all 9 platforms via `cli/platforms/`) and the legacy standalone per-vendor Python scripts are independent user tools and behavioral references.

Rules:

- keep their dependencies, tests, and READMEs functional
- preserve CLI-specific behavior unless deliberately changed
- do not make the Worker import, execute, or shell out to Python
- use CLI implementations as behavioral references, not hidden production backends
- do not assume Web export schemas and CLI export schemas are identical unless explicitly documented and tested

Web, Public API, plugins, and Python CLIs may evolve independently as long as user-visible claims in README/docs match the real supported behavior.

---

## 12. Testing and Acceptance Philosophy

"Code exists" is not completion.

"Tests pass" is not sufficient if tests only validate mocks.

Every production-facing provider phase must include real-world validation against public playlists.

For every production provider or major provider change, validation should include representative real public playlists covering the cases relevant to that provider, including where practical:

- small and medium playlists
- large playlist / pagination cases
- multi-artist tracks
- multilingual and Unicode titles
- special characters
- legitimate duplicate entries
- missing optional metadata
- provider-specific partial/authenticated paths when supported

Acceptance must verify at minimum:

- playlist identity
- track count
- track order
- track title
- artist(s)
- album where source provides it
- export correctness
- error behavior

Mock tests are useful but cannot replace real-source acceptance tests for production-facing provider support. Dependency advisories must also be evaluated by reachability; an accepted advisory must have a documented boundary and a regression/policy check preventing the vulnerable code path from becoming reachable without review.

---

## 13. Failure Behavior

PlaylistOut must never **silently** drop tracks or pretend a truncated response is complete.

**Partial-retrieval boundary (deliberate revision, 2026-12-03).** When an upstream platform omits region-locked/delisted/non-song items, drifts in nominal `trackCount`, or fails mid-pagination *after* valid tracks have already been retrieved (`tracks.length > 0`), PlaylistOut prefers **transparent degraded export** over hard-failing the entire playlist:

- Providers must skip unparseable/omitted items rather than aborting the whole playlist, preserve the nominal `trackCount` when known, and tag `retrieval: { mode: 'partial', reason, expectedCount, retrievedCount, skippedCount }`.
- Web UI, CLI, and export artifacts must surface the partial state (`retrieval` / `isPartial`) to the user instead of claiming full completeness.
- Catastrophic or untrustworthy failures **still fail closed** with `INCOMPLETE_PLAYLIST` or an upstream error:
  - `tracks.length === 0` when the playlist reports `trackCount > 0`
  - initial metadata / first-page retrieval failure
  - stalled or replayed pagination loops (`seen` / offset replay)
  - malformed or unparseable upstream payloads

Examples of acceptable hard failures:

- unsupported URL
- playlist not public or unavailable
- source platform response changed
- upstream request timed out
- initial page or pagination loop stalled with zero trustworthy progress
- playlist reported non-zero tracks yet zero valid tracks could be parsed

The UI should explain failures in normal user language without exposing internal secrets or stack traces.

---

## 14. Simplicity Rule

PlaylistOut should remain small and understandable.

Do not introduce infrastructure merely because it is common in larger SaaS products.

Specifically avoid without demonstrated need:

- microservices
- Kubernetes
- Redis
- queues
- ORM layers
- server-side rendering
- complex global state managers
- account/auth frameworks
- heavyweight backend frameworks

Prefer the smallest architecture that correctly solves the approved task scope.

---

## 15. AI / Contributor Working Rules

Any AI agent or contributor working on PlaylistOut must:

1. Read this constitution and the relevant subsystem documentation before changing production code.
2. Inspect existing implementation before proposing replacements.
3. Stay within the approved scope of the task.
4. Avoid adding unrequested features.
5. Preserve existing working functionality unless the phase explicitly replaces it.
6. Never claim a phase complete without evidence matching its acceptance criteria.
7. Clearly distinguish mocks, unit tests, integration tests, and real-source validation.
8. Update documentation when architectural behavior changes.
9. Never silently change the locked technology stack.
10. Stop and document a blocker rather than inventing fake compatibility or fabricating success.

---

## 16. Change Control

If future requirements conflict with this constitution, do not work around it implicitly.

First revise this document deliberately, record why the architecture/product boundary changed, and then update the affected implementation and explanatory documents.

Until then, this document is the source of truth for PlaylistOut's product and architectural direction.

### Deliberate Revision Log

- **2026-10-16 (§2 Player-integration boundary)**: Scoped the hosted-surface non-goals cleanly and allowed the client-side `plugins/musicfree/` integration to perform strict-matched, allowlisted fallback resolution exclusively for items it imported itself.
- **2026-12-03 (§13 Partial-retrieval boundary)**: Adopted transparent degraded export (`retrieval.mode = 'partial'`) when valid tracks are retrieved despite upstream omissions or mid-pagination failures, while keeping fail-closed errors for zero-track, stalled, or malformed responses.
- **2026-12-28 (v3.1.0 Constitutional Synchronization — §2, §3, §4, §5, §6, §9, §10, §11)**: Synchronized production scope to all 9 platforms (`qqmusic`, `netease`, `kugou`, `qishui`, `kuwo`, `migu`, `spotify`, `applemusic`, `ytmusic`), documented Cloudflare Pages alongside GitHub Pages as frontend deployment targets, codified the 5-minute (`300s`) read-only Cloudflare Edge Cache (`caches.default`) boundary exclusively for unauthenticated complete public playlists, codified the origin-restricted Maintainer Dashboard CORS allowlist (`PRODUCTION_ALLOWED_ORIGINS`, never wildcard `*`), and tightened §2 plugin-import isolation (`_playlistoutImported` / `_originPlatform`, never raw `_src`).
