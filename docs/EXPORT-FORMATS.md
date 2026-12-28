# Playlist Out Web 导出格式规范

> v3.1.0 新增 Spotify（`spotify`）、Apple Music（`applemusic`）与 YouTube Music（`ytmusic`）公开歌单支持；新增状态 `unknown`，未知 VIP/可用性保持缺失。输入、字段、格式兼容性和免费额度说明见 [国际平台接入说明](./INTERNATIONAL-PLATFORMS.md)。


本文档描述 **Playlist Out 网页版** 当前生成的导出文件结构，以及这些格式各自适合的使用场景。

> 注意：Web 端已全面升级为基于 `web/src/utils/export/` 的插件化注册制架构（`ExportPlugin` 接口与 `ExportRegistry`），`web/src/utils/export.ts` 作为统一门面提供 100% 向后兼容。CLI 工具共享 `cli/core/exporters.py`。本文档规定 Web 导出插件生成的规范。

## 设计原则

Web 导出遵循以下原则：

- 优先使用跨语言、跨工具都容易识别的字段名。
- 通用迁移字段放在前面，Playlist Out 自己的扩展字段放在后面。
- 不为了某一家迁移服务设计私有格式。
- 保留原始歌曲顺序与合法重复歌曲。
- CSV / XLSX 保留表格公式注入防护。
- 文件全部在浏览器本地生成。
- TXT 偏向人类阅读；JSON 偏向程序接入；CSV / XLSX / M3U8 优先考虑跨工具互操作。

## 文件命名（网页端与 CLI 统一）

单歌单导出的文件名统一为：

```text
【平台】歌单名 - 作者.ext
```

例如：`【QQ 音乐】夜曲精选 - 周杰伦.xlsx`、`【网易云音乐】华语精选 - 音乐研究所.csv`。

- 平台使用规范名称（`QQ 音乐`、`网易云音乐`、`酷狗音乐`、`酷我音乐`、`汽水音乐`、`咪咕音乐`、`Spotify`、`Apple Music`、`YouTube Music`；未知平台回退为 `音乐平台`）。
- 没有作者信息时省略 ` - 作者`，例如 `【汽水音乐】热歌榜.txt`。
- 平台前缀放在最前面：文件管理器按名称排序时自动按平台分组，且文件名因超长截断时来源信息不会丢失。
- 重名保护：CLI 在目标目录已存在同名文件时自动追加 ` (2)`、` (3)` ……，绝不静默覆盖；网页端单文件下载由浏览器自身的重名机制兜底。
- 多歌单「歌单合集」ZIP 的包内成员使用 `歌单名 - 作者.ext`（不带序号、不带平台，成员地位平等），包内重名同样追加 ` (2)`；合集 ZIP 本身沿用 `【平台歌单合集】昵称 - 共N个歌单 (格式)_日期.zip`。

## CSV

编码：UTF-8 with BOM

默认 CSV 是标准 RFC 4180 表格，不在表头前插入歌单说明行，第一行固定为：

```text
title,artist,album,isrc,duration,url,index,type,vip,status
```

字段说明：

| 字段 | 含义 |
|---|---|
| `title` | 歌曲标题 |
| `artist` | 歌手；多位歌手使用 `, ` 连接 |
| `album` | 专辑名称 |
| `isrc` | ISRC；来源平台没有提供时为空 |
| `duration` | 时长，单位为秒；未知时为空 |
| `url` | 来源平台歌曲详情 URL |
| `index` | 原歌单中的序号 |
| `type` | `track` / `original_sound` / `video` |
| `vip` | `true` / `false`；来源平台未知 VIP 信息（如 `status = unknown`）时为空 |
| `status` | `playable` / `vip` / `paid` / `unplayable` / `geo_blocked` / `unknown` |

前六列属于优先面向通用导入器的核心字段；后四列是 Playlist Out 的扩展信息。第三方工具可以忽略自己不认识的列。

当内部调用显式启用 `includeMetadata` 时，CSV 可以在表格前附加以 `#` 开头的歌单说明；网页默认下载不使用这一模式，以保持最大导入兼容性。

## Excel (.xlsx)

单歌单 Excel 固定包含两个工作表：

### 1. `Tracks`

第一张工作表，专门给表格软件和第三方导入器读取。

第一行直接是：

```text
title | artist | album | isrc | duration | url | index | type | vip | status
```

之后每行一首歌曲，不在上方插入歌单标题、作者或说明卡片。

`Tracks` 必须保持为工作簿的第一张表，因为部分外部工具只读取首个工作表。

### 2. `Playlist Info`

第二张工作表保存歌单级元数据，采用 `field | value` 两列：

- `name`
- `creator`
- `platform`
- `id`
- `sourceUrl`
- `trackCount`
- `loadedTrackCount`
- `isPartial`
- `createTime`
- `updateTime`
- `exportedAt`
- `totalDuration`
- `playCount`
- `tags`
- `description`
- `generator`
- `generatorUrl`

这样既保留完整的歌单信息，又不会让迁移工具把元数据行误当成歌曲。

> 多歌单“多 Sheet Excel”由 `web/src/utils/batchExport.ts` 单独生成，结构与单歌单 XLSX 不同，主要用于人工整理和归档，不应假设它等同于上述单歌单交换格式。

## JSON

JSON 是 Playlist Out 面向程序、脚本、开源播放器和 API 生态的主要结构化格式。

根对象继续使用 Playlist Out 自己的稳定 schema，例如：

- `name`
- `platform`
- `id`
- `sourceUrl`
- `trackCount`
- `tracks`

每首歌曲采用单一表达、平铺通用的标准规范：

- `artist`：唯一的歌手字段（字符串），多位歌手使用 `, ` 连接
- `album`：纯字符串专辑名称，无可靠数据时省略，不再输出 `albumObj`
- `isrc`：如来源可靠提供，直接作为一级可选字段
- 彻底移除 `artists` 数组、`artistList`、`albumObj`、`publishTime` 与调试用的 `rawIds`
- 缺失或不可靠的可选字段直接省略，不填充 `null` 或伪造空值

完整字段定义见 [JSON 数据格式规范](JSON-SCHEMA.md)。

## M3U8

Playlist Out 生成标准 Extended M3U8：

```text
#EXTM3U
#PLAYLIST:歌单名称
#EXTINF:269,周杰伦 - 晴天
周杰伦 - 晴天.mp3
```

其中 `#EXTINF` 使用：

```text
歌手 - 歌名
```

用于向播放器或支持 Extended M3U/M3U8 的迁移工具提供可识别的曲目信息。

M3U8 中的 `.mp3` 行是逻辑播放列表条目名称，不代表 Playlist Out 下载或提供音频文件。

## TXT

TXT 的定位是“人类可读备份”，不是严格的第三方交换 schema。

文件前部保留歌单信息，歌曲区域采用：

```text
歌名 - 歌手 - 专辑
```

因此不要假定任意迁移工具都可以无损解析 Playlist Out TXT。需要跨工具导入时，优先使用 CSV、M3U8 或 XLSX。

## Markdown (.md)

Markdown 的定位是“知识库笔记与优雅社区发布”，原生支持 GitHub Flavored Markdown (GFM) 表格语法，完美兼容 Obsidian、Notion、Logseq 及个人博客。

文件结构：
- **歌单信纸信息头**：歌单名称（一级标题）、作者、平台、创建时间、导出时间、歌曲总数、歌单外链。
- **歌单简介**：二级标题与简介内容（若存在）。
- **曲目列表表格**：包含列 `# | 歌曲名 | 歌手 | 专辑 | 时长 | 状态`。

示例预览：
```markdown
# 晴天精选集

> **作者**: 音乐爱好者  
> **平台**: qqmusic  
> **创建时间**: 2026-09-12 14:00:00  
> **导出时间**: 2026-10-15 01:25:00  
> **歌曲总数**: 2 首 (8 分钟)  
> **歌单链接**: [点击跳转](https://y.qq.com/n/ryqq/playlist/123456)  

## 曲目列表

| # | 歌曲名 | 歌手 | 专辑 | 时长 | 状态 |
| :-: | :--- | :--- | :--- | :-: | :-: |
| 1 | 晴天 | 周杰伦 | 叶惠美 | 269s | 正常 |
| 2 | 搁浅 | 周杰伦 | 七里香 | 239s | 下架/无版权 |
```

## 开源播放器专用格式 (Open-Source Players)

为了让开源播放器用户免除跨格式手动转换或等待主程序 PR 的困扰，Web 端原生提供了针对主流播放器私有格式的一键导出能力：

### 1. 洛雪音乐 (LX Music)
- **格式 ID**: `lx-music`
- **生成文件**: `【洛雪音乐】歌单名 - 作者.json`
- `type` 为 `playListPart`，`data` 为单个歌单对象。歌单保留曲目顺序，并映射平台音源码（`tx`、`wy`、`kg`、`kw`、`mg`）和 `mm:ss` 时长。曲目包含洛雪读取旧格式所需的 `types: []` 和 `_types: {}`。
- 在洛雪音乐桌面版的「我的列表」中，右键点击侧栏中的一个列表（例如「我的收藏」），选择「导入」，再打开下载的 `.json` 文件。
- 旧版 PlaylistOut 导出的【洛雪音乐】JSON 可以从原歌单重新导出，以获得可直接导入的文件。

### 2. Listen 1
- **格式 ID**: `listen1`
- **生成文件**: `【Listen 1】歌单名 - 作者.json`
- **数据结构**: Listen 1 的本地恢复字典规范，以 `myplaylist_<id>` 为根键名，自动为歌曲附加对应的平台前缀 ID（如 `qqtrack_...`、`netrack_...`、`kgtrack_...`、`kwtrack_...`、`mgtrack_...`）。
- **导入方法**: Listen 1 客户端或扩展 ➜「设置」➜「备份与恢复」➜ 点击「从本地文件恢复」➜ 选择下载的 `.json` 即可直接合并到用户自建歌单中。

## 推荐选择

| 场景 | 推荐格式 |
|---|---|
| 程序 / API / 开源播放器接入 | JSON |
| 通用迁移工具交换 | CSV |
| 支持 M3U/M3U8 的播放器或迁移工具 | M3U8 |
| Excel / 表格分析与部分迁移工具 | XLSX |
| 知识库笔记 (Obsidian / Notion) 与社区/博客分享 | Markdown (.md) |
| 人工阅读与简单记事本备份 | TXT |

## 插件化扩展与兼容性约定

Web 端导出采用插件化注册制，实现 `ExportPlugin` 接口即可在秒级扩展任意新格式：

```typescript
// web/src/utils/export/types.ts
export interface ExportPlugin {
  readonly id: string;
  readonly name: string;
  readonly fileExtension: string;
  readonly mimeType: string;
  readonly description?: string;
  export(ctx: ExportContext): ExportResult | Promise<ExportResult>;
}
```

如果未来需要调整 Web 导出字段或扩展新格式：

1. 优先增加字段或新增插件，不随意删除现有通用字段。
2. 避免改变 `title / artist / album / isrc` 的语义。
3. 保持 CSV 第一行和 XLSX `Tracks` 第一行可直接作为表头。
4. JSON 的破坏性 schema 变更必须同步更新 [JSON-SCHEMA.md](JSON-SCHEMA.md)。
5. 所有格式结构变更都必须同步更新本文档、README 以及相关测试。
