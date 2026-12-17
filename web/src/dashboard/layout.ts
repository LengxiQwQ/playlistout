import { text as esc } from './visuals';

const paths = {
  overview: 'M3 12h4l3-7 4 14 3-7h4',
  usage: 'M4 4h16v5H4z M4 12h16v3H4z M4 18h10v2H4z',
  web: 'M3 4h18v12H3z M7 20h10 M12 16v4',
  dau: 'M3 20h18 M6 16v-5 M12 16V4 M18 16v-8',
  reliability: 'M12 3l8 4v5c0 4-3 7-8 9-5-2-8-5-8-9V7z M9 12l2 2 4-4',
  integrations: 'M7 7V3m10 4V3M5 7h14v4a7 7 0 0 1-14 0z M12 18v3',
  feedback: 'M4 5h16v11H9l-5 4z M8 9h8 M8 12h5',
  security: 'M6 10h12v10H6z M8 10V7a4 4 0 0 1 8 0v3 M12 14v2',
  menu: 'M4 6h16 M4 12h16 M4 18h16',
  filter: 'M3 5h18l-7 8v5l-4 2v-7z',
  more: 'M5 12h1 M11.5 12h1 M18 12h1',
} as const;

export const PAGES = {
  overview: ['业务总览', '产品现在怎么样？有什么需要处理？', '总览'],
  usage: ['解析与导出', '大家在解析哪些平台，最后怎么带走歌单？', '使用'],
  web: ['官网流量', '官网来了多少访客，他们从哪里来？', '受众'],
  dau: ['活跃趋势', '网页、插件和 CLI 各端的日活跃有什么变化？', '受众'],
  reliability: ['解析质量', '失败集中在哪个平台或接入端？哪些请求慢？', '技术'],
  integrations: ['客户端生态', '有哪些接入端在用，版本和宿主分布如何？', '技术'],
  feedback: ['反馈处理', '查看失败歌单、去重链接和当前处理状态。', '运营'],
  security: ['限流与隔离', '429 与隔离分开看，正常插件和 API 调用不算风控事件。', '运营'],
} as const;

export type PageId = keyof typeof PAGES;

export function isPage(value: string): value is PageId {
  return Object.prototype.hasOwnProperty.call(PAGES, value);
}

function icon(key: keyof typeof paths) {
  return `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[key]}"></path></svg>`;
}

function field(id: string, dimension: string, label: string, defaultOption: string) {
  return `<div class="field" data-filter="${dimension}"><label for="${id}">${label}</label><select id="${id}"><option value="">${defaultOption}</option></select></div>`;
}

export type DashboardLayout = 'notebook' | 'classic';
const layoutPreference = 'playlistout_insights_layout';
export function readLayout(): DashboardLayout {
  try { return localStorage.getItem(layoutPreference) === 'classic' ? 'classic' : 'notebook'; }
  catch { return 'notebook'; }
}
export function saveLayout(layout: DashboardLayout): void {
  try { localStorage.setItem(layoutPreference, layout); } catch { /* working without persistent storage */ }
}

const groupOrder = ['总览', '使用', '受众', '技术', '运营'];
const classicName: Record<PageId, [string, string]> = {
  overview: ['业务总览', 'Overview'], usage: ['使用偏好', 'Usage'], web: ['官网流量', 'Web'],
  reliability: ['系统稳定', 'Reliability'], integrations: ['生态集成', 'Integrations'],
  feedback: ['待审反馈', 'Feedback'], security: ['安全风控', 'Security'], dau: ['活跃趋势', 'Activity'],
};
const classicOrder: PageId[] = ['overview','usage','web','reliability','integrations','feedback','security','dau'];

export function shellStart(layout: DashboardLayout) {
  const classic = layout === 'classic';
  const tab = (id: PageId, title: string, subtitle?: string) =>
    `<a href="#${id}" class="tab" data-page="${id}">${icon(id)}
      <span>${title}${subtitle ? '<small>' + subtitle + '</small>' : ''}</span>${id === 'feedback' ? '<span class="nav-pending" id="navPendingBadge" hidden></span>' : ''}
    </a>`;
  const navigation = classic ? classicOrder.map((id) => tab(id, ...classicName[id])).join('') :
    groupOrder.map((group) => `<div class="nav-group"><div class="nav-group-title">${group}</div>
      ${Object.entries(PAGES).filter(([, v]) => v[2] === group).map(([id, v]) => tab(id as PageId, v[0])).join('')}
    </div>`).join('');
  return `
    <div class="insights-shell" data-layout="${layout}">
      <aside class="insights-side" id="insightsNav" aria-label="洞察导航">
        <a href="/" class="brand insights-brand" aria-label="Playlist Out 官网">
          <img src="/logo-64.png?v=3.1.0" data-fallback-src="/favicon.svg?v=3.1.0" class="logo-img" width="35" height="35" alt="">
          <span><strong>Playlist Out</strong><small>洞察工作台</small></span>
        </a>
        <nav class="insights-nav">${navigation}</nav>
        <div class="side-note">管理控制台 · UTC 统计</div>
      </aside>
      <button type="button" class="nav-backdrop" id="navBackdrop" aria-label="关闭导航" tabindex="-1"></button>
      <div class="insights-body">
        <header class="insights-top">
          <div class="insights-header">
            <div class="insights-heading">
              <button type="button" class="icon-btn insights-mobile" id="navMenu" aria-label="打开导航" aria-controls="insightsNav" aria-expanded="false">${icon('menu')}</button>
              <div>
                <p class="insights-eyebrow" id="pageGroup">洞察 / 总览</p>
                <h1 id="pageTitle">业务总览</h1>
                <p class="insights-subtitle" id="pageQuestion"></p>
              </div>
            </div>
            <div class="insights-tools" aria-label="日期和数据筛选">
              ${classic ? '<span class="classic-filter-label">日期筛选</span>' : ''}
              <div class="range" aria-label="快捷日期">
                ${classic ? '<button type="button" data-range="today">今天</button><button type="button" data-range="yesterday">昨天</button><button type="button" data-range="daybefore">前天</button><button type="button" data-range="day3">大前天</button>' : ''}
                <button type="button" data-range="7">近 7 天</button><button type="button" data-range="30">近 30 天</button>
                ${classic ? '<button type="button" data-range="all">全部历史</button>' : ''}
              </div>
              <details class="insights-popover" id="dateMenu">
                <summary class="mini" id="dateMenuBtn">日期</summary>
                <div class="popup">
                  <p>按 UTC 统计。近 7 天、近 30 天默认不含今天。</p>
                  <div class="popup-actions"><button class="mini" type="button" data-range="today">今天</button><button class="mini" type="button" data-range="yesterday">昨天</button><button class="mini" type="button" data-range="all">全部历史</button></div>
                  <div class="single-date">
                    <button id="filterPrevDayBtn" type="button" class="mini" aria-label="前一天">‹</button>
                    <div class="field"><label for="singleDateInput">查看某一天</label><input id="singleDateInput" type="date"></div>
                    <button id="filterNextDayBtn" type="button" class="mini" aria-label="后一天">›</button>
                  </div>
                  <div class="date-range">
                    <div class="field"><label for="fromDateInput">区间开始</label><input id="fromDateInput" type="date"></div>
                    <div class="field"><label for="toDateInput">区间结束</label><input id="toDateInput" type="date"></div>
                  </div>
                  <button id="applyDateRangeBtn" type="button" class="mini">应用区间</button>
                  <p id="dateError" role="status" hidden></p>
                </div>
              </details>
              <button type="button" class="mini" id="comparePeriods" aria-pressed="true" title="上一等长完整周期">对比上期</button>
              <details class="insights-popover" id="dimensionMenu">
                <summary class="icon-btn" aria-label="维度筛选" title="维度筛选">${icon('filter')}<span class="tool-text">筛选</span></summary>
                <div class="popup">
                  <p id="filterScopeNote"></p>
                  <div class="filter-grid">
                    ${field('filterChannel', 'channel', '接入渠道', '全部渠道')}
                    ${field('filterClient', 'client', '客户端', '全部客户端')}
                    ${field('filterPlatform', 'platform', '音乐平台', '全部平台')}
                    ${field('filterCountry', 'country', '国家或地区', '全部国家或地区')}
                    ${field('filterRegion', 'region', '中国省级地区', '全部省级地区')}
                  </div>
                  <label class="checkbox-line"><input type="checkbox" id="switchExcludeMy"> <span>排除马来西亚流量<br><small class="muted">不区分开发者；无地域明细的部分图表按比例估算。</small></span></label>
                  <div class="popup-actions"><button id="resetFiltersBtn" class="mini" type="button">重置维度</button><button id="finishFiltersBtn" class="mini active" type="button">完成</button></div>
                </div>
              </details>
              <button type="button" class="mini layout-toggle" id="layoutToggle" aria-label="切换到${classic ? '手账版' : '经典版'}" title="只切换展示，保留当前页面、日期与筛选">${classic ? '手账版' : '经典版'} ↔</button>
              <details class="insights-popover" id="dataMenu">
                <summary class="icon-btn snapshot-control" id="snapshotBadge" aria-label="数据状态、刷新和退出" title="数据状态、刷新和退出"><i class="snapshot-dot"></i><span class="tool-text" id="snapshotLabel">数据状态</span>${icon('more')}</summary>
                <div class="popup">
                  <p>快照更新时间：<time id="snapTime">—</time><br>最新统计日：<time id="latestDate">—</time></p>
                  <div class="popup-actions"><button id="refreshCloudBtn" type="button" class="mini active">刷新云端数据</button><button id="logoutBtn" type="button" class="mini">退出登录</button></div>
                </div>
              </details>
            </div>
          </div>
        </header>
        <main class="wrap insights-wrap" id="dashboardMain">
          <div id="globalError" role="status"></div>
          <div class="chips" id="filterChips" aria-label="当前筛选"></div>`;
}

export function panel(heading: string, note: string, inner: string, options: { action?: string; className?: string; id?: string } = {}): string {
  return `<section class="panel ${options.className || ''}"${options.id ? ' id="' + options.id + '"' : ''}>
    <div class="panel-head"><div><h3>${esc(heading)}</h3>${note ? '<div class="muted">' + esc(note) + '</div>' : ''}</div>${options.action || ''}</div>
    ${inner}</section>`;
}
