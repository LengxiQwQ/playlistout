# Playlist Out 隐私政策 / Privacy Policy

> 适用于 Playlist Out 官方网站、CLI 工具及官方提供的相关接口与插件。  
> Applies to the official Playlist Out website, CLI, and official related APIs and integrations.

更新日期 / Last updated: 2026-12-28

## 中文

### 1. 使用范围和歌单处理

Playlist Out 用于解析和导出用户有权访问的音乐平台歌单。解析时，歌单链接、标识符及必要的元数据可能临时发送给 Playlist Out 的 Cloudflare Workers 接口，或由 CLI 请求对应音乐平台。服务端为完成请求临时处理这些数据，不将歌单链接、曲目清单、歌曲标题、歌手、专辑或导出文件作为用户历史记录持久化保存到数据库（D1）。为降低上游重复抓取压力，对**不含登录凭据且完整解析的公开歌单**，Cloudflare Workers 可能在边缘响应缓存（`caches.default`）中做最多 5 分钟（300 秒）的只读临时缓存；含凭据请求、错误响应、部分/预览结果均完全绕过缓存。网页版生成导出文件和复制内容的操作在浏览器本地完成；CLI 导出文件保存在用户设备上。

如果用户主动选择第三方歌单迁移操作，完成该操作所需的歌单与曲目资料可能发送给相应第三方服务，其处理方式由第三方决定；仅打开第三方站点不等于自动传输歌单。

### 2. 使用统计与运行数据

为了了解使用情况和排查产品问题，Playlist Out 的自建统计系统记录汇总或粗粒度的使用与运行指标，例如使用端类型、软件版本、操作系统类别、音乐平台、解析或导出次数、导出格式、曲目数量区间、耗时和错误类别。CLI 可能向官方统计接口发送这些事件。统计事件不包含歌单链接、歌单内容、登录 Token、密码或酷狗 UserID。

服务端可能使用短期、不可直接还原的散列值进行按天去重，并保存汇总统计及必要的限流和安全运行状态；不以此建立跨天用户行为档案，不在自建统计数据库中持久化原始 IP 或完整 User-Agent。

CLI 用户可以在命令中加入 `--no-telemetry`，或设置环境变量 `DO_NOT_TRACK=1`、`PLAYLISTOUT_NO_TELEMETRY=1`，关闭 CLI 向自建统计接口发送使用事件。

官方网站还可能使用 Microsoft Clarity 分析网页交互体验，包括热力图、会话回放及错误诊断。该第三方服务可能使用 Cookie、会话标识或根据 IP 派生的粗粒度信息。网站对输入框、歌单内容和授权区域采取遮罩处理，不主动通过 Clarity identify API 关联用户账户。有关第三方处理方式，请参阅 Microsoft 的相关隐私说明。

### 3. 酷狗登录凭据

部分酷狗音乐功能需要用户授权。使用 CLI 扫码登录或显式保存凭据功能时，酷狗 Token、UserID 等授权资料会存入用户设备上的本地 JSON 配置文件（通常为 `~/.playlistout/kugou_auth.json`），供后续向酷狗音乐验证身份并访问用户获授权的内容。文件可能包含昵称等必要的本地账户信息。该文件不是云端账户保险箱：请妥善保护本机和相关文件，不要分享 Token。

可使用 CLI 的 `--logout` 清除本地保存的酷狗凭据，也可以手动删除相应文件。网页版酷狗授权信息可能保留在浏览器本地存储中供会话复用。为完成授权或歌单请求，凭据可能在必要时传输至相应音乐平台或解析接口，但不会作为分析数据存入 Playlist Out 的统计数据库。

### 4. 第三方服务与数据安全

官方网站使用 Cloudflare Pages（主站）与 GitHub Pages（镜像）托管静态前端，Cloudflare Workers 提供解析 API，数据请求可能涉及音乐平台及其网络服务。第三方服务按照各自的隐私条款处理其收到的数据。Playlist Out 不出售用户的歌单内容或登录凭据。本项目公开源代码，用户可以查阅实际的数据处理逻辑。

### 5. 联系与政策更新

有关隐私问题、数据处理或本政策的反馈，请通过 [GitHub Issues](https://github.com/LengxiQwQ/playlistout/issues) 联系项目维护者。政策可能随功能调整而更新，并在此固定地址公开最新版本。

---

## English

### 1. Scope and playlist processing

Playlist Out parses and exports music playlists the user is authorized to access. Playlist URLs, identifiers, and necessary metadata may be processed temporarily by its Cloudflare Workers API or requested directly from music providers by the CLI. Playlist Out does not persist playlist URLs, track lists, song titles, artists, albums, or exported files to D1 or any server-side user history. To protect upstream rate budgets, complete unauthenticated public playlists (`retrieval.mode === "full"`) may be temporarily held in Cloudflare Edge Cache (`caches.default`) for up to 5 minutes (300 seconds); requests with credentials, error responses, partial results, and preview results always bypass cache. Web exports are generated in the browser, while CLI exports are saved on the user's device.

If a user explicitly invokes a third-party playlist-migration action, the playlist name and required track metadata may be passed to that service. Simply opening a third-party migration website does not automatically transfer playlist data.

### 2. Aggregate usage and diagnostics

Playlist Out's first-party analytics records aggregated or coarse product metrics, such as client type, version, operating-system category, music provider, parse/export counts, export format, track-count ranges, latency, and bounded error categories. The CLI may send these usage events to the official analytics endpoint. These events do not contain playlist URLs or contents, authentication tokens, passwords, or KuGou UserIDs.

Short-lived, non-reversible hashes may be used to deduplicate daily activity. Aggregate statistics and bounded operational states (such as rate limiting and security controls) may be retained. First-party analytics do not retain raw IP addresses or full User-Agent strings in the analytics database or build cross-day user profiles.

To disable CLI usage telemetry, pass `--no-telemetry` or set `DO_NOT_TRACK=1` or `PLAYLISTOUT_NO_TELEMETRY=1`.

The website may use Microsoft Clarity for interaction analytics, heatmaps, session replay, and frontend diagnostics. This third-party service may use cookies, pseudonymous session identifiers, or coarse IP-derived information. Playlist Out masks input fields, playlist details, and authentication surfaces and does not call Clarity's identify API to associate analytics with user accounts. Microsoft's privacy terms govern its processing.

### 3. KuGou authentication credentials

Some KuGou functionality requires authorization. When the user signs in through the CLI or explicitly saves authentication, the KuGou Token, UserID, and optionally a nickname are kept in a local JSON configuration file, typically `~/.playlistout/kugou_auth.json`, to reuse the authorized session. This is a local file, not a hosted credential vault; users should protect it and avoid sharing tokens.

Use the CLI's `--logout` option or manually delete the relevant local file to remove saved credentials. The website may also retain KuGou authorization information in browser-local storage. Credentials may be transmitted to the relevant music provider or parsing endpoint as needed to perform an authorized request, but are not stored as analytics records by Playlist Out.

### 4. Third-party services and security

The static frontend is hosted on Cloudflare Pages (primary) and GitHub Pages (mirror), the parsing API runs on Cloudflare Workers, and requests may involve music platforms and their network services. Third parties process information under their own privacy terms. Playlist Out does not sell playlist contents or authentication credentials. Source code is public for inspection.

### 5. Contact and updates

For privacy questions or requests, contact the maintainers through [GitHub Issues](https://github.com/LengxiQwQ/playlistout/issues). This policy may be revised as product features change; the latest version is available at this stable URL.
