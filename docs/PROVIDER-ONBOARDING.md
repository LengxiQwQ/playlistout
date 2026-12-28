# PlaylistOut 新厂商接入标准范式 (New Vendor Onboarding Guide)

本文档是为开发者和 AI Agent 准备的标准化厂商接入指南。  
在完成 Provider 注册中枢（`ProviderRegistry`）与功能管道（`defaultPlaylistPipeline`）重构后，PlaylistOut 已消除了中心化 if-else 瀑布与上帝分发逻辑。接入一个新音乐平台，需在 **Worker 端** 与 **CLI 端** 同步按本规范接入并保持平台标识与数据模型一致。

---

## 0. 核心宪法红线 (Constitutional Invariants)

接入任何新厂商前，必须严格遵守 [`PROJECT-CONSTITUTION.md`](./PROJECT-CONSTITUTION.md)：
1. **严禁服务端抓取音频流或歌词**（§1 / §2 托管面非目标）：Worker / Web / CLI 仅做歌单与曲单元数据标准化。
2. **严禁任意 URL 代理**（§8 安全策略）：上游网络请求必须走显式白名单域名，严禁开放通用 `/proxy?url=...`；如支持短链跳转，需强制校验 HTTPS、白名单 Host 与最大跳转次数。
3. **导出留在端侧**（§4 架构边界）：Worker 仅返回标准 JSON，绝不生成或托管导出二进制/文本文件；全部导出由浏览器端插件管道或本地 CLI 完成。
4. **状态标定使用元数据管道**（§6 数据契约）：失效、VIP、重复歌曲与检索状态由 Worker 管道 `defaultPlaylistPipeline` 自动标准化；缺失字段保持省略，未知可用性使用 `status: 'unknown'` 而非伪造默认值。

---

## 1. Worker 端接入（4 步走）

```text
worker/src/providers/<vendor-id>/
├── provider.ts      # 实现 MusicProvider 接口（含 meta + capabilities）
├── client.ts        # 上游 HTTP 请求封装（白名单域名、请求头、超时、有界分页）
├── input.ts         # 正则与 URL 匹配器 / ID 提取
├── normalize.ts     # 上游 JSON → PlaylistOut 标准 Playlist / Track 转换
├── index.ts         # 统一导出 provider 实例
└── <vendor>.test.ts # 单元测试与 mock 验证
```

### 步骤 1：在 `worker/src/providers/platforms.ts` 声明平台标识

`platforms.ts` 是全仓 Worker 平台标识的单一真理源（当前包含 9 个平台）。先将新厂商 ID 追加到 `SUPPORTED_PLATFORMS`：

```typescript
export const SUPPORTED_PLATFORMS = [
  'qqmusic',
  'netease',
  'kugou',
  'qishui',
  'kuwo',
  'migu',
  'spotify',
  'applemusic',
  'ytmusic',
  '<vendor-id>',
] as const;
```

### 步骤 2：实现 `MusicProvider` 接口 (`provider.ts`)

类型定义严格对齐 `worker/src/providers/types.ts`（`capabilities` 位于 `meta` 内部，实现 `matches`、`extractPlaylistId` 与 `fetchPlaylist`）：

```typescript
import type {
  MusicProvider,
  ProviderMeta,
  ProviderParseOptions,
  AuthCredentials,
} from '../types';
import type { Playlist } from '../../models/playlist';
import { matchesVendorInput, extractVendorPlaylistId } from './input';
import { fetchVendorPlaylistRaw } from './client';
import { normalizeVendorPlaylist } from './normalize';

export const vendorMeta: ProviderMeta = {
  id: '<vendor-id>', // 必须先声明于 worker/src/providers/platforms.ts
  name: '厂商中文名',
  nameEn: 'Vendor Name',
  themeColor: '#FF6600',
  capabilities: {
    playlist: true,
    userProfile: false,             // 若支持用户公开歌单抓取则为 true
    userProfileRequiresAuth: false, // 用户歌单需要鉴权时为 true（如酷狗）
    numericId: false,               // 若支持纯数字 ID 解析则为 true
    shortLink: true,                // 若支持短链跳转解析则为 true
  },
};

export const vendorProvider: MusicProvider = {
  meta: vendorMeta,

  matches(input: string): boolean {
    return matchesVendorInput(input);
  },

  extractPlaylistId(input: string): string | null {
    return extractVendorPlaylistId(input);
  },

  async fetchPlaylist(
    id: string,
    options?: ProviderParseOptions & AuthCredentials,
  ): Promise<Playlist> {
    const rawData = await fetchVendorPlaylistRaw(id, options);
    return normalizeVendorPlaylist(rawData);
  },
};
```

> 若支持用户主页歌单抓取，补充实现可选方法 `isUserProfileUrl?(input)`、`extractUserId?(input)`、`fetchUserPlaylists?(userId, auth)`；若存在纯数字 ID 跨平台消歧需求，按需实现 `probeAsPlaylist?` / `probeAsUser?`。

### 步骤 3：注册到注册中枢 (`worker/src/providers/index.ts`)

在 `worker/src/providers/index.ts` 中注册新厂商实例：

```typescript
import { vendorProvider } from './<vendor-id>';

providerRegistry.register(vendorProvider);
```

### 步骤 4：编写提供商单元测试 (`<vendor-id>.test.ts`)

覆盖 URL/ID 提取、合法/非法输入校验、分页截断与部分结果（`retrieval.mode = 'partial'`）、空歌单或上游异常的 fail-closed 行为。

**完成上述步骤后：**
- `GET /api/providers` 与 `GET /api/v1/providers` 自动暴露新厂商元数据。
- `/api/playlist` 与 `/api/v1/resolve` 自动支持该厂商输入解析与路由分发。
- `defaultPlaylistPipeline` 自动执行状态/VIP/重复曲目标定。
- `resolve-service.ts`、`playlist-service.ts`、`router.ts` 通常**无需修改**（除非需要类似国际平台的专属持久限流或参数校验）。

---

## 2. CLI 端接入（4 步走）

CLI 端与 Worker 端保持平台 ID、数据契约和导出能力对齐：

### 步骤 1：创建适配器 (`cli/platforms/<vendor_id>.py`)

继承 `BasePlatformAdapter`（`cli/platforms/base.py`）并使用 `@register_platform` 装饰器注册：

```python
from typing import Optional
from .base import BasePlatformAdapter
from .registry import register_platform
from ..core.models import NormalizedPlaylist, NormalizedTrack


@register_platform
class VendorAdapter(BasePlatformAdapter):
    platform_id = "vendor_id"
    display_name = "厂商中文名"
    description = "歌单链接 / 分享短链"
    aliases = ["vendor", "v"]

    supports_playlist = True
    supports_user_playlists = False
    requires_user_auth = False

    def fetch_playlist(self, raw_input: str, **options) -> Optional[NormalizedPlaylist]:
        # 实现抓取并构建标准 NormalizedPlaylist
        ...
```

> `BasePlatformAdapter.can_handle(text)` 默认统一委托给 `SmartDetector.detect(text, resolve_redirect=False)`，无需在适配器内重复维护 URL 正则。

### 步骤 2：在 `cli/platforms/__init__.py` 显式导入

在 `cli/platforms/__init__.py` 中导入并导出新适配器类（确保模块加载触发 `@register_platform`，并让 PyInstaller 打包静态依赖图追踪到该模块）。

### 步骤 3：扩展识别器与离线自检

- 在 `cli/core/detector.py` 的 `PlatformType` 枚举与 `SmartDetector.detect()` 中补充新平台的域名与 ID 识别规则。
- 在 `cli/core/self_test.py` 的必选平台列表中加入新厂商 ID，保证 `python cli/main.py --self-test` 校验全量注册。

### 步骤 4：（可选）传统独立脚本兼容

如果同时在 `cli/<vendor>/` 下保留可直接 `cd cli/<vendor> && python <script>.py` 运行的独立脚本，顶部需加入两行路径前置：

```python
import os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
```

---

## 3. 配套同步检查项

新增平台后，核对以下同步点：
- **统计与对账脚本**：`scripts/d1/verify-production-public-stats.js`、`scripts/utils/collect.py`、`scripts/utils/dashboard.py`（名称/品牌色）；
- **播放器插件与文档**：`plugins/musicfree/` 平台推断与文档、`docs/API.md`、`docs/JSON-SCHEMA.md`、`docs/EXPORT-FORMATS.md`、`cli/README.md`、`README.md`。

---

## 4. 自动化验证与质量门禁

```bash
# 1. Worker 单元测试与类型检查
npm --prefix worker run typecheck
npm --prefix worker test

# 2. Python CLI 单元测试与确定性离线自检
python -m pytest cli/ -q
python cli/main.py --self-test

# 3. 推送前必须通过全量 8 步 CI 门禁
npm run gate
```

门禁 8 项 100% 绿灯，并补充针对真实公开歌单的实测验证（遵循宪法 §12）后，即表示新平台接入完成。
