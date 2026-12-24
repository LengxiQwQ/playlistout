/**
 * PlaylistOut Analytics & Review Maintainer Dashboard
 * Complete client-side application with authentication, in-memory slice engine,
 * interactive feedback status mutation, and forensic telemetry inspection.
 */

import { fetchSnapshot, updateFeedbackStatus, DashboardApiError } from './api';
import { getAuthToken, saveAuthToken, clearAuthToken, verifyAuthToken, isRemembered } from './auth';
import {
  buildAnalyticsSlice,
  buildFeedbackSlice,
  buildQuarantineSlice,
  normalizeDauCompareMode,
  resolvePageFilterParams,
} from './engine';
import type {
  AnalyticsSnapshot,
  AnalyticsSlice,
  FeedbackRow,
  QuarantineRow,
  CountItem,
  DauCumulativeHourlyPoint,
  DauCompareMode,
  FilterDimension,
  FilterParams,
} from './types';
import { PAGE_FILTER_CAPABILITIES } from './types';

// Historical view: markup, styling and Canvas interactions restored from 166523e.
// The current analytics, URL state and auth modules are shared with the notebook.
import { text as esc, snapshotStatus, webTraffic } from './visuals';
import { safeHttpUrl, attachLogoFallback, fmt, pct, countNamed, COUNTRY_META, PROVINCE_NAMES,
  getBrandColor, formatHumanLabel, formatBrowserLabel, formatDeviceLabel, formatOsLabel, formatReferrerLabel } from './labels';
import { DIMENSIONS, isPage, readDashboardRoute, writeDashboardRoute, type DashboardHandoff, type DashboardRenderer, type PageId } from './view-state';
import base from './base.css?inline';
import narrow from './historical-mobile.css?inline';

const PAGE_SIZE = 25;
const formatCountry = (key: string) => Object.prototype.hasOwnProperty.call(COUNTRY_META, key) ? COUNTRY_META[key].name : formatHumanLabel(key);
const formatRegion = (key: string) => Object.prototype.hasOwnProperty.call(PROVINCE_NAMES, key) ? PROVINCE_NAMES[key] : key === 'UNKNOWN' ? '未记录地区' : key;

export class ClassicDashboardApp implements DashboardRenderer {
  private container: HTMLElement;
  private token: string | null = null;
  private snapshot: AnalyticsSnapshot | null = null;
  private currentSlice: AnalyticsSlice | null = null;
  private excludeMy = false;
  private currentFbStatus = 'pending';
  private currentFbSort: 'recent' | 'frequent' | 'oldest_pending' = 'recent';
  private currentFbErrorCode = '';
  private currentPage: PageId = 'overview';
  private events?: AbortController;
  private comparePeriods = true;
  private feedbackOffset = 0;
  private quarantineOffset = 0;
  private actionsInFlight = 0;
  private fromDate = '';
  private toDate = '';
  private activePreset = 'all';
  private activeTrendIdx = -1;
  private activeDauIdx = -1;
  private activeDauHour = -1;
  private dauActiveSeries: Set<'total' | 'web' | 'plugin' | 'cli' | 'ma7' | 'prevPeriod'> = new Set([
    'total',
    'web',
    'plugin',
    'cli',
    'ma7',
    'prevPeriod',
  ]);
  private dauCompareMode: DauCompareMode = 'auto';
  private activeWebTrendIdx = -1;
  private webCompareMode = false;
  private selectedIntegrationClient = '';
  private dauDrilldownRegion: string | null = null;
  private chartViews: Record<string, string> = {
    trend: 'bar',
    webTrend: 'line',
    platform: 'donut',
    client: 'bar',
    country: 'bar',
    region: 'bar',
    device: 'donut',
    latency: 'bar',
    exportFormat: 'bar',
    clipboard: 'bar',
    requestedType: 'bar',
    webCountry: 'bar',
    webRegion: 'bar',
  };


  constructor(container: HTMLElement, private readonly switchView: () => void = () => {}) {
    this.container = container;
  }

  public async start(handoff?: DashboardHandoff): Promise<void> {
    this.injectStyles();
    this.token = getAuthToken();

    if (!this.token) {
      this.renderLogin();
      return;
    }

    if (handoff) {
      this.snapshot = handoff.snapshot;
      this.currentFbStatus = handoff.feedback.status;
      this.currentFbSort = handoff.feedback.sort;
      this.currentFbErrorCode = handoff.feedback.errorCode;
      this.renderDashboard('7');
      return;
    }
    this.renderLoading('正在同步云端 Analytics 快照…');
    try {
      this.snapshot = await fetchSnapshot(this.token);
      this.renderDashboard();
    } catch (err) {
      if (err instanceof DashboardApiError && (err.status === 401 || err.status === 403)) {
        clearAuthToken();
        this.token = null;
        this.renderLogin('凭据已失效或无权访问，请重新登录。');
      } else {
        this.renderLogin(`连接云端失败：${(err as Error).message}`);
      }
    }
  }

  public handoff(): DashboardHandoff | undefined {
    if (!this.token || !this.snapshot || this.actionsInFlight) return;
    return { snapshot: this.snapshot, feedback: { status: this.currentFbStatus, sort: this.currentFbSort, errorCode: this.currentFbErrorCode } };
  }

  public detach(): void {
    this.events?.abort();
    document.getElementById('dashboard-injected-styles')?.remove();
    this.token = null;
    this.snapshot = null;
    this.currentSlice = null;
    this.container.replaceChildren();
  }

  private exitDashboard(message = ''): void {
    this.events?.abort();
    clearAuthToken();
    this.token = null;
    this.snapshot = null;
    this.currentSlice = null;
    this.renderLogin(message);
  }

  private handleAuthError(error: unknown): boolean {
    if (!(error instanceof DashboardApiError) || ![401, 403].includes(error.status)) return false;
    this.exitDashboard('登录已失效或无权限，请重新验证。');
    return true;
  }

  private notice(message: string): void {
    const target = this.container.querySelector<HTMLElement>('#globalError');
    if (!target) return;
    target.className = message ? 'alert-error' : '';
    target.textContent = message;
  }

  private busy(change: 1 | -1): void {
    this.actionsInFlight += change;
    const button = this.container.querySelector<HTMLButtonElement>('#layoutToggle');
    if (button) button.disabled = this.actionsInFlight > 0;
  }

  private injectStyles(): void {
    if (!document.getElementById('dashboard-injected-styles')) {
      const style = document.createElement('style');
      style.id = 'dashboard-injected-styles';
      style.textContent = base + narrow;
      document.head.appendChild(style);
    }
  }

  private renderLoading(msg: string): void {
    this.container.innerHTML = `
      <div class="login-card-wrap">
        <div class="login-card" style="text-align:center">
          <img src="/logo-64.png?v=3.1.0" data-fallback-src="/favicon.svg?v=3.1.0" class="login-logo" alt="PlaylistOut">
          <div style="font-weight:700;font-size:15px;margin-bottom:8px">PlaylistOut Analytics</div>
          <div class="muted">${esc(msg)}</div>
        </div>
      </div>
    `;
    attachLogoFallback(this.container);
  }

  private renderLogin(errorMsg = ''): void {
    this.container.innerHTML = `
      <div class="login-card-wrap">
        <div class="login-card">
          <div class="login-header">
            <img src="/logo-64.png?v=3.1.0" data-fallback-src="/favicon.svg?v=3.1.0" class="login-logo" alt="PlaylistOut">
            <h2 class="login-title">PlaylistOut Maintainer</h2>
            <p class="login-subtitle">数据与审查控制台 · 身份认证</p>
          </div>
          ${errorMsg ? `<div class="alert-error">${esc(errorMsg)}</div>` : ''}
          <form id="loginForm">
            <div class="login-form-group">
              <label for="adminToken">管理员密码 (Password)</label>
              <input type="password" id="adminToken" class="login-input" placeholder="请输入管理员密码或口令" required autofocus autocomplete="current-password">
            </div>
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:14px">
              <input type="checkbox" id="rememberMe" ${isRemembered() ? 'checked' : ''} style="cursor:pointer">
              <label for="rememberMe" style="font-size:12px;color:var(--m);cursor:pointer;user-select:none">记住此设备（7 天后自动过期，建议仅在个人可信设备勾选）</label>
            </div>
            <button type="submit" id="loginSubmitBtn" class="login-btn">
              <span>🔐</span>
              <span id="loginBtnText">验证并进入控制台</span>
            </button>
          </form>
          <div class="login-notice">
            <strong>🔒 安全提示</strong><br>
            凭据直接与 Cloudflare Worker 进行常量时间安全校验（SHA-256 Digest），只保存在您本机的浏览器本地存储中，退出登录即可完全清除。
          </div>
        </div>
      </div>
    `;
    attachLogoFallback(this.container);

    const form = document.getElementById('loginForm') as HTMLFormElement;
    form.onsubmit = async (e) => {
      e.preventDefault();
      const input = document.getElementById('adminToken') as HTMLInputElement;
      const rememberCheckbox = document.getElementById('rememberMe') as HTMLInputElement;
      const submitBtn = document.getElementById('loginSubmitBtn') as HTMLButtonElement;
      const btnText = document.getElementById('loginBtnText') as HTMLSpanElement;

      const tokenValue = input.value.trim();
      if (!tokenValue) return;

      submitBtn.disabled = true;
      btnText.textContent = '验证中…';

      try {
        const ok = await verifyAuthToken(tokenValue);
        if (!ok) {
          submitBtn.disabled = false;
          btnText.textContent = '验证并进入控制台';
          this.renderLogin('口令错误，请重新输入。');
          return;
        }

        this.token = tokenValue;
        saveAuthToken(tokenValue, rememberCheckbox.checked);
        this.renderLoading('验证通过，正在加载最新快照…');
        this.snapshot = await fetchSnapshot(tokenValue);
        this.renderDashboard();
      } catch (err) {
        submitBtn.disabled = false;
        btnText.textContent = '验证并进入控制台';
        if (!this.handleAuthError(err)) this.renderLogin(`验证异常：${(err as Error).message}`);
      }
    };
  }

  private renderDashboard(defaultPreset = 'all'): void {
    if (!this.snapshot) return;

    this.container.innerHTML = `
      <header class="top" data-dashboard-view="classic">
        <div class="wrap">
          <div class="head">
            <a href="https://playlistout.lengxiqwq.com/" target="_blank" rel="noopener noreferrer" class="brand" title="访问 Playlist Out 官方主页 ↗">
              <img src="/logo-64.png?v=3.1.0" data-fallback-src="/favicon.svg?v=3.1.0" width="32" height="32" class="logo-img" alt="Playlist Out">
              <div class="brand-info">
                <h1>Playlist Out</h1>
                <span class="badge-tag">Analytics</span>
              </div>
            </a>
            <nav class="tabs">
              <button class="tab ${this.currentPage === 'overview' ? 'active' : ''}" data-page="overview">
                <span class="tab-icon">📊</span>
                <span class="tab-text"><span class="tab-title">业务总览</span><span class="tab-sub">Overview</span></span>
              </button>
              <button class="tab ${this.currentPage === 'usage' ? 'active' : ''}" data-page="usage">
                <span class="tab-icon">💡</span>
                <span class="tab-text"><span class="tab-title">使用偏好</span><span class="tab-sub">Usage</span></span>
              </button>
              <button class="tab ${this.currentPage === 'web' ? 'active' : ''}" data-page="web">
                <span class="tab-icon">💻</span>
                <span class="tab-text"><span class="tab-title">官网流量</span><span class="tab-sub">Web</span></span>
              </button>
              <button class="tab ${this.currentPage === 'reliability' ? 'active' : ''}" data-page="reliability">
                <span class="tab-icon">🛡️</span>
                <span class="tab-text"><span class="tab-title">系统稳定</span><span class="tab-sub">Reliability</span></span>
              </button>
              <button class="tab ${this.currentPage === 'integrations' ? 'active' : ''}" data-page="integrations">
                <span class="tab-icon">🔌</span>
                <span class="tab-text"><span class="tab-title">生态集成</span><span class="tab-sub">Integrations</span></span>
              </button>
              <button class="tab ${this.currentPage === 'feedback' ? 'active' : ''}" data-page="feedback">
                <span class="tab-icon">🐛</span>
                <span class="tab-text"><span class="tab-title">待审歌单</span><span class="tab-sub">Feedback</span></span>
                <span id="navPendingBadge" class="tab-badge" style="display:none">0</span>
              </button>
              <button class="tab ${this.currentPage === 'security' ? 'active' : ''}" data-page="security">
                <span class="tab-icon">🔒</span>
                <span class="tab-text"><span class="tab-title">安全风控</span><span class="tab-sub">Security</span></span>
              </button>
              <button class="tab ${this.currentPage === 'dau' ? 'active' : ''}" data-page="dau">
                <span class="tab-icon">📈</span>
                <span class="tab-text"><span class="tab-title">活跃趋势</span><span class="tab-sub">Activity</span></span>
              </button>
            </nav>
            <div class="headright">
              <label class="toggle-switch" title="排除来自马来西亚的流量，不区分开发者；部分无细分地域的数据按比例估算。">
                <input type="checkbox" id="switchExcludeMy" ${this.excludeMy ? 'checked' : ''}>
                <span class="toggle-slider"></span>
                <span class="toggle-switch-text">排除 MY 流量</span>
              </label>
              <div id="updatedTime" style="display:flex;flex-direction:column;align-items:flex-start;font-size:10px;line-height:1.25;color:var(--m);text-align:left">
                <div>快照: <span id="snapTime">—</span></div>
                <div>最新: <span id="latestDate">—</span></div>
              </div>
              <div id="healthBadge" class="health-dot good" title="数据健康 (Data Healthy)"></div>
              <button id="refreshCloudBtn" class="ghost" title="重新从 Cloudflare Worker 提取最新聚合快照">刷新云端数据</button>
              <button id="logoutBtn" class="ghost" style="color:var(--r);border-color:color-mix(in srgb,var(--r) 30%,transparent)" title="清除本地凭据退出">退出</button>
            </div>
          </div>
        </div>
      </header>

      <main class="wrap">
        <div id="globalError" role="status"></div>

        <!-- 维度与时间筛选工具栏 -->
        <div class="card filter-card">
          <div class="filter-card-head">
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
              <div class="filter-card-title"><span>⚙️</span> 维度与时间筛选工具栏 (Filters)</div>
              <div id="filterScopeNote" class="scope-note-pill" style="display:none"></div>
            </div>
            <div style="display:flex;align-items:center;gap:10px;flex-shrink:0">
              <div id="filterChips" class="chips"></div>
              <button type="button" id="layoutToggle" class="ghost" aria-label="切换到手账版" title="切换界面，保留当前筛选">手账版 ↔</button>
            </div>
          </div>
          <div class="filters">
            <div class="field date-field">
              <div class="date-tools">
                <div class="range">
                  <button data-range="today">今天</button>
                  <button data-range="yesterday">昨天</button>
                  <button data-range="daybefore">前天</button>
                  <button data-range="day3">大前天</button>
                  <button data-range="7">近7天</button>
                  <button data-range="30">近30天</button>
                  <button data-range="all" class="active">全部历史</button>
                </div>
                <div class="date-group">
                  <span class="date-label">单日</span>
                  <button id="filterPrevDayBtn" class="ghost btn-sm" title="切换到前一天">◀ 前一天</button>
                  <input id="singleDateInput" type="date" aria-label="查看单日">
                  <button id="filterNextDayBtn" class="ghost btn-sm" title="切换到后一天">后一天 ▶</button>
                  <button id="applySingleDateBtn" class="ghost">查看这一天</button>
                </div>
                <div class="date-group">
                  <span class="date-label">范围</span>
                  <input id="fromDateInput" type="date" aria-label="开始日期">
                  <span class="date-label">至</span>
                  <input id="toDateInput" type="date" aria-label="结束日期">
                  <button id="applyDateRangeBtn" class="ghost">应用范围</button>
                </div>
                <p id="dateError" role="status" hidden></p>
              </div>
            </div>
            <div class="field" data-filter="channel"><label for="filterChannel">来源渠道 Channel</label><select id="filterChannel"><option value="">全部渠道</option><option value="web">网页端 (Web)</option><option value="cli">命令行 (CLI)</option><option value="plugin">播放器插件 (Plugin)</option><option value="api">开放接口 (API)</option><option value="legacy_mixed">历史混合渠道 (Legacy V1)</option></select></div>
            <div class="field" data-filter="client"><label for="filterClient">接入端 Client</label><select id="filterClient"><option value="">全部端</option></select></div>
            <div class="field" data-filter="platform"><label for="filterPlatform">目标平台 Platform</label><select id="filterPlatform"><option value="">全部平台</option><option value="qqmusic">QQ 音乐</option><option value="netease">网易云音乐</option><option value="kugou">酷狗音乐</option><option value="kuwo">酷我音乐</option><option value="qishui">汽水音乐</option><option value="migu">咪咕音乐</option><option value="spotify">Spotify</option><option value="applemusic">Apple Music</option><option value="ytmusic">YouTube Music</option></select></div>
            <div class="field" data-filter="country"><label for="filterCountry">国家 Country</label><select id="filterCountry"><option value="">全部国家</option></select></div>
            <div class="field" data-filter="region"><label for="filterRegion">省份 (中国) Region</label><select id="filterRegion"><option value="">全部省份</option></select></div>
            <div class="field" data-filter="reset" style="display:flex;align-items:end"><button id="resetFiltersBtn" class="ghost" style="width:100%">重置</button></div>
          </div>
        </div>

        <!-- 1. 业务总览 (Overview) -->
        <section class="page ${this.currentPage === 'overview' ? 'active' : ''}" id="page-overview">
          <div class="section">
            <div><h2>业务总览 Overview</h2><div class="muted">全站宏观状态、变化归因 (Movers) 与关键待办事项；完整日支持上一等长周期对比。</div></div>
          </div>
          <div id="overviewAlerts" style="margin-bottom:14px;display:none"></div>
          <div id="overviewKpis" class="kpis"></div>
          <div class="grid2">
            <div class="panel">
              <div class="panel-head">
                <div>
                  <h3>📈 解析请求趋势 (Request Trend)</h3>
                  <div class="muted" style="font-size:11px">单日按小时 · 多日按天</div>
                </div>
                <div style="display:flex;align-items:center;gap:10px">
                  <div class="view-switch" data-target="trend">
                    <button class="active" data-view="bar" title="基线对比柱状图 (Steam 评测风格)">📊 柱形</button>
                    <button data-view="line" title="折线走势图">📈 折线</button>
                  </div>
                  <div class="trend-legend">
                    <span><span class="legend-dot" style="background:var(--g)"></span>成功解析</span>
                    <span><span class="legend-dot" style="background:var(--r)"></span>最终失败</span>
                  </div>
                </div>
              </div>
              <div class="trend-box" id="trendBox">
                <canvas id="trendCanvas"></canvas>
                <div id="trendTip" class="chart-tooltip">
                  <div id="tipTitle" class="chart-tooltip-title"></div>
                  <div class="chart-tooltip-row"><span style="color:var(--g)">● 成功解析:</span><strong id="tipOk"></strong></div>
                  <div class="chart-tooltip-row"><span style="color:var(--r)">● 最终失败:</span><strong id="tipFail"></strong></div>
                  <div class="chart-tooltip-row" style="border-top:1px solid var(--l);padding-top:2px"><span class="muted">成功率:</span><strong id="tipRate"></strong></div>
                </div>
              </div>
            </div>
            <div class="panel">
              <div class="panel-head">
                <div>
                  <h3>🎵 目标平台分布 (Top Movers)</h3>
                  <div class="muted" style="font-size:11px">解析请求次数 (resolve_request)</div>
                </div>
                <div class="view-switch" data-target="platform">
                  <button class="active" data-view="bar" title="横向排行列表">📊 排行</button>
                  <button data-view="donut" title="环形占比分布图">🍩 占比</button>
                </div>
              </div>
              <div id="platformBars" class="bars"></div>
            </div>
          </div>
          <div class="grid2">
            <div class="panel">
              <div class="panel-head">
                <div>
                  <h3>🔌 接入端解析量 (Resolve Clients)</h3>
                  <div class="muted" style="font-size:11px">请求调用总次数</div>
                </div>
                <div class="view-switch" data-target="client">
                  <button class="active" data-view="bar" title="横向排行列表">📊 排行</button>
                  <button data-view="donut" title="环形占比分布图">🍩 占比</button>
                </div>
              </div>
              <div id="clientBars" class="bars"></div>
            </div>
            <div class="panel">
              <div class="panel-head">
                <div>
                  <h3>🩺 数据健康状态 (Data Integrity)</h3>
                  <div class="muted" style="font-size:11px">守恒与闭环核验</div>
                </div>
              </div>
              <div id="qualitySummary"></div>
              <details id="qualityDetails" style="margin-top:10px">
                <summary style="cursor:pointer;font-size:11px;color:var(--t);padding:4px 0">查看守恒核验明细 ▼</summary>
                <div id="qualityChecks" style="margin-top:8px"></div>
              </details>
            </div>
          </div>
          <details class="panel">
            <summary style="cursor:pointer;font-size:12px;font-weight:600;padding:4px 0;color:var(--m)">🌐 来源国家与地区分布 (已降级收起 · 建议前往“官网流量 Web”查看精准访客地域) ▼</summary>
            <div class="grid2" style="margin-top:10px">
              <div>
                <div class="panel-head">
                  <div>
                    <h3>🌍 来源国家</h3>
                    <div class="muted" style="font-size:11px">已记录地域的解析请求</div>
                  </div>
                  <div class="view-switch" data-target="country">
                    <button class="active" data-view="bar" title="横向排行列表">📊 排行</button>
                    <button data-view="table" title="明细数据表">📋 表格</button>
                  </div>
                </div>
                <div id="countryBars" class="bars"></div>
              </div>
              <div>
                <div class="panel-head">
                  <div>
                    <h3>🏙️ 中国省份 / 直辖市</h3>
                    <div class="muted" style="font-size:11px">已记录地域的解析请求</div>
                  </div>
                  <div class="view-switch" data-target="region">
                    <button class="active" data-view="bar" title="横向排行列表">📊 排行</button>
                    <button data-view="table" title="明细数据表">📋 表格</button>
                  </div>
                </div>
                <div id="regionBars" class="bars"></div>
              </div>
            </div>
          </details>
        </section>

        <!-- 2. 使用偏好 (Usage) -->
        <section class="page ${this.currentPage === 'usage' ? 'active' : ''}" id="page-usage">
          <div class="section">
            <div><h2>使用偏好 Usage</h2><div class="muted">解析平台分布、输入方式偏好、导出文件格式、歌单规模与跨端迁移。</div></div>
          </div>
          <div id="usageKpis" class="kpis"></div>
          <div class="grid3">
            <div class="panel">
              <div class="panel-head">
                <div>
                  <h3>🎵 目标平台 Target Platform</h3>
                  <div class="muted" style="font-size:11px">歌单解析请求数</div>
                </div>
              </div>
              <div id="usagePlatformBars" class="bars"></div>
            </div>
            <div class="panel">
              <div class="panel-head">
                <div>
                  <h3>📥 输入方式 Requested Type</h3>
                  <div class="muted" style="font-size:11px">调用次数</div>
                </div>
                <div class="view-switch" data-target="requestedType">
                  <button class="active" data-view="bar" title="横向排行列表">📊 排行</button>
                  <button data-view="donut" title="环形占比分布图">🍩 占比</button>
                </div>
              </div>
              <div id="requestedTypeBars" class="bars"></div>
            </div>
            <div class="panel">
              <div class="panel-head">
                <div>
                  <h3>📊 歌单曲目量 Playlist Size</h3>
                  <div class="muted" style="font-size:11px">导出曲目规模区间</div>
                </div>
              </div>
              <div id="exportSizeBars" class="bars"></div>
            </div>
          </div>
          <div class="grid3">
            <div class="panel">
              <div class="panel-head">
                <div>
                  <h3>📄 导出格式 Export Format</h3>
                  <div class="muted" style="font-size:11px">生成文件格式</div>
                </div>
                <div class="view-switch" data-target="exportFormat">
                  <button class="active" data-view="bar" title="横向排行列表">📊 排行</button>
                  <button data-view="donut" title="环形占比分布图">🍩 占比</button>
                </div>
              </div>
              <div id="exportFormatBars" class="bars"></div>
            </div>
            <div class="panel">
              <div class="panel-head">
                <div>
                  <h3>📋 复制模式 Clipboard</h3>
                  <div class="muted" style="font-size:11px">快捷剪贴板格式</div>
                </div>
                <div class="view-switch" data-target="clipboard">
                  <button class="active" data-view="bar" title="横向排行列表">📊 排行</button>
                  <button data-view="donut" title="环形占比分布图">🍩 占比</button>
                </div>
              </div>
              <div id="clipboardModeBars" class="bars"></div>
            </div>
            <div class="panel">
              <div class="panel-head">
                <div>
                  <h3>🚀 迁移目标 Migration Destination</h3>
                  <div class="muted" style="font-size:11px">跨播放器唤起调用</div>
                </div>
              </div>
              <div id="usageMigrationBars" class="bars"></div>
            </div>
          </div>
        </section>

        <!-- 2. 待审歌单 (Feedback) -->
        <section class="page ${this.currentPage === 'feedback' ? 'active' : ''}" id="page-feedback">
          <div class="section">
            <div>
              <h2>待审歌单与失败排查 (Review & Feedback)</h2>
              <div class="muted">解析失败反馈工作流：审查用户上报的真实失败歌单链接，快速复现、一键标记修复并同步 Cloudflare D1。</div>
            </div>
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
              <div style="display:flex;gap:6px;align-items:center">
                <button class="ghost fb-tab ${this.currentFbStatus === 'pending' ? 'active' : ''}" data-fb-status="pending">待处理 Pending (<span id="fbCountPending">0</span>)</button>
                <button class="ghost fb-tab ${this.currentFbStatus === 'all' ? 'active' : ''}" data-fb-status="all">全部 All (<span id="fbCountAll">0</span>)</button>
                <button class="ghost fb-tab ${this.currentFbStatus === 'resolved' ? 'active' : ''}" data-fb-status="resolved">已修复 Resolved (<span id="fbCountResolved">0</span>)</button>
                <button class="ghost fb-tab ${this.currentFbStatus === 'ignored' ? 'active' : ''}" data-fb-status="ignored">已忽略 Ignored (<span id="fbCountIgnored">0</span>)</button>
              </div>
              <div style="display:flex;gap:6px;align-items:center;margin-left:auto">
                <select id="feedbackSort" class="ghost" style="padding:2px 8px;font-size:12px;border-radius:6px;cursor:pointer">
                  <option value="recent">🕒 最近上报优先</option>
                  <option value="frequent">🔥 高频重复失败优先</option>
                  <option value="oldest_pending">⏳ 最早未处理优先 (倒序排查)</option>
                </select>
                <select id="feedbackErrorCode" class="ghost" style="padding:2px 8px;font-size:12px;border-radius:6px;cursor:pointer">
                  <option value="">全部错误分类 (All Errors)</option>
                </select>
                <button id="reloadFeedbackBtn" class="ghost">刷新列表</button>
              </div>
            </div>
          </div>
          <div id="feedbackKpis" class="kpis"></div>
          <div class="panel">
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th style="width:50px">ID</th>
                    <th style="width:100px">目标平台</th>
                    <th>歌单链接 (Playlist URL) · 支持一键测试复现</th>
                    <th style="width:140px">错误代码分类</th>
                    <th style="width:160px">上报地域 / 城市</th>
                    <th style="width:70px;text-align:center">上报频次</th>
                    <th style="width:140px">最近上报时间</th>
                    <th style="width:70px">处理状态</th>
                    <th style="width:140px;text-align:right">操作</th>
                  </tr>
                </thead>
                <tbody id="feedbackRows"></tbody>
              </table>
            </div>
            <div id="feedbackPager" style="margin-top:8px"></div>
          </div>
        </section>

        <!-- 3. 官网流量 (Web Analytics) -->
        <section class="page ${this.currentPage === 'web' ? 'active' : ''}" id="page-web">
          <div class="section">
            <div>
              <h2>官网访客与流量趋势 Web Analytics</h2>
              <div class="muted">页面访问量 (PV) 走势、日去重访客 (UV)、来源分类渠道与客户端运行环境。</div>
            </div>
          </div>
          <div id="webKpis" class="kpis"></div>

          <!-- 第一层：官网流量走势 Trend -->
          <div class="panel">
            <div class="panel-head" style="align-items:center">
              <div>
                <h3>📈 官网流量趋势 Web Traffic Trend</h3>
                <div class="muted" style="font-size:11px">页面访问量 (PV) 与 日去重访客 (UV) 走势 · 支持上一周期对比</div>
              </div>
              <div style="display:flex;align-items:center;gap:10px">
                <button id="webCompareToggle" class="btn-sm" style="cursor:pointer;padding:3px 10px;border-radius:4px;border:1px solid var(--l);background:var(--p);font-size:12px">⚖️ 对比上期: 关</button>
                <div class="view-switch" data-target="webTrend">
                  <button class="active" data-view="line" title="折线走势图">📈 折线</button>
                  <button data-view="bar" title="柱状图">📊 柱状</button>
                </div>
              </div>
            </div>
            <div class="trend-box" id="webTrendBox" style="position:relative">
              <canvas id="webTrendCanvas" height="220" style="width:100%;height:220px;display:block"></canvas>
              <div id="webTrendTip" class="chart-tooltip" style="display:none"></div>
            </div>
            <div style="display:flex;gap:18px;justify-content:center;margin-top:10px;font-size:12px">
              <span style="display:flex;align-items:center;gap:6px"><span style="width:12px;height:3px;background:#206bc4;display:inline-block;border-radius:2px"></span> 页面访问量 (PV)</span>
              <span style="display:flex;align-items:center;gap:6px"><span style="width:12px;height:3px;background:#10b981;display:inline-block;border-radius:2px"></span> 日去重访客 (UV)</span>
              <span id="webCompareLegend" style="display:none;align-items:center;gap:6px;color:var(--m)"><span style="width:12px;height:2px;background:#94a3b8;border-top:1px dashed #94a3b8;display:inline-block"></span> 上一周期基准 (虚线)</span>
            </div>
          </div>

          <!-- 第二层与第三层：Acquisition 与 Environment -->
          <div class="grid3">
            <div class="panel">
              <div class="panel-head">
                <div>
                  <h3>🔗 访问来源 Referrer (Acquisition)</h3>
                  <div class="muted" style="font-size:11px">渠道与外链分类排行 (PV)</div>
                </div>
              </div>
              <div id="referrerBars" class="bars"></div>
            </div>
            <div class="panel">
              <div class="panel-head">
                <div>
                  <h3>🌐 浏览器 Browser</h3>
                  <div class="muted" style="font-size:11px">请求/事件环境分布 (非访客人数)</div>
                </div>
              </div>
              <div id="browserBars" class="bars"></div>
            </div>
            <div class="panel">
              <div class="panel-head">
                <div>
                  <h3>💻 终端与系统 Device / OS</h3>
                  <div class="muted" style="font-size:11px">请求/事件环境分布 (非访客人数)</div>
                </div>
                <div class="view-switch" data-target="device">
                  <button class="active" data-view="donut" title="设备类型占比分布图">🍩 占比</button>
                  <button data-view="bar" title="横向排行列表">📊 列表</button>
                </div>
              </div>
              <div id="deviceBars" class="bars"></div>
              <hr style="border:0;border-top:1px solid var(--l);margin:10px 0">
              <div id="osBars" class="bars"></div>
            </div>
          </div>

          <!-- 第四层：Geo 访客地域单面板下钻 -->
          <div class="panel">
            <div class="panel-head" style="align-items:center">
              <div>
                <h3>🌍 官网访客地域分布 Web Visitor Geography</h3>
                <div class="muted" style="font-size:11px">仅计官网日去重访客 · 多日为累计人次 · 支持中国省份下钻</div>
              </div>
              <div style="display:flex;align-items:center;gap:10px">
                <div class="drilldown-switch" style="display:flex;gap:4px">
                  <button id="geoTabCountryBtn" class="btn-sm active" style="cursor:pointer;padding:3px 10px;border-radius:4px;border:1px solid var(--l);background:var(--p);font-size:12px">🌍 全球国家 Top N</button>
                  <button id="geoTabRegionBtn" class="btn-sm" style="cursor:pointer;padding:3px 10px;border-radius:4px;border:1px solid var(--l);background:var(--p);font-size:12px">🏙️ 中国省份下钻</button>
                </div>
                <div class="view-switch" data-target="webCountry">
                  <button class="active" data-view="bar" title="横向排行列表">📊 排行</button>
                  <button data-view="table" title="明细数据表">📋 表格</button>
                </div>
              </div>
            </div>
            <div id="webGeoCountryContainer">
              <div id="webCountryBars" class="bars"></div>
            </div>
            <div id="webGeoRegionContainer" style="display:none">
              <div style="display:flex;align-items:center;justify-content:space-between;padding:6px 0;margin-bottom:8px;border-bottom:1px solid var(--l)">
                <span class="muted" style="font-size:12px">📍 正在查看：<strong>中国 (China) 各省份 / 直辖市独立访客分布</strong></span>
                <button id="geoBackToCountryBtn" class="ghost btn-sm" style="cursor:pointer;font-size:11px;color:var(--a)">‹ 返回全球国家列表</button>
              </div>
              <div id="webRegionBars" class="bars"></div>
            </div>
          </div>
        </section>


        <!-- 4. 稳定性与诊断 (Reliability) -->
        <section class="page ${this.currentPage === 'reliability' ? 'active' : ''}" id="page-reliability">
          <div class="section">
            <div><h2>系统稳定性与诊断 Reliability</h2><div class="muted">失败原因、异常触发阶段、通道调度链路与延迟耗时分布；不联动 Geo。</div></div>
          </div>
          <div id="reliabilityKpis" class="kpis"></div>
          <div class="grid3">
            <div class="panel">
              <div class="panel-head"><h3>⚠️ 失败错误码 Failure Code</h3><span class="muted" style="font-size:11px">错误次数</span></div>
              <div id="failureCodeBars" class="bars"></div>
            </div>
            <div class="panel">
              <div class="panel-head"><h3>🚦 异常触发阶段 Failure Stage</h3><span class="muted" style="font-size:11px">触发次数</span></div>
              <div id="failureStageBars" class="bars"></div>
            </div>
            <div class="panel">
              <div class="panel-head">
                <div>
                  <h3>⏱️ 解析耗时 Latency</h3>
                  <div class="muted" style="font-size:11px">耗时区间分布</div>
                </div>
              </div>
              <div id="latencyBars" class="bars"></div>
            </div>
          </div>
          <div class="grid3">
            <div class="panel">
              <div class="panel-head"><h3>🔍 细分失败原因 Failure Reason</h3><span class="muted" style="font-size:11px">风控 / 隐私 / 残缺归因</span></div>
              <div id="failureReasonBars" class="bars"></div>
            </div>
            <div class="panel">
              <div class="panel-head"><h3>🛣️ 通道调度 Provider Path</h3><span class="muted" style="font-size:11px">主备失败与降级路径</span></div>
              <div id="providerBars" class="bars"></div>
            </div>
            <div class="panel">
              <div class="panel-head"><h3>🎯 诊断调用端点 Endpoint</h3><span class="muted" style="font-size:11px">API / Web 端点调用分布</span></div>
              <div id="endpointBars" class="bars"></div>
            </div>
          </div>
        </section>

        <!-- 5. 生态集成与插件接入 (Integrations) -->
        <section class="page ${this.currentPage === 'integrations' ? 'active' : ''}" id="page-integrations">
          <div class="section">
            <div>
              <h2>生态集成与接入端分析 Integrations</h2>
              <div class="muted">客户端生态全貌、端到端解析健康度、版本分布及跨播放器迁移跳转。</div>
            </div>
          </div>
          <div id="integrationKpis" class="kpis"></div>

          <!-- 第一层：全景接入端总表 Dynamic Client Table -->
          <div class="panel">
            <div class="panel-head" style="align-items:center">
              <div>
                <h3>🔌 接入端全景分析 Resolve Clients Overview</h3>
                <div class="muted" style="font-size:11px">全量接入客户端调用统计 · 支持点击单行下钻查看版本与宿主环境分布</div>
              </div>
              <span id="clientTableCountBadge" class="badge" style="background:var(--l);font-size:11px"></span>
            </div>
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th style="width:180px">接入客户端 Client</th>
                    <th style="width:110px">渠道类型 Channel</th>
                    <th style="width:120px;text-align:right">解析请求 Requests</th>
                    <th style="width:120px;text-align:right">成功率 Success</th>
                    <th style="width:140px;text-align:right">环比上期 Delta</th>
                    <th style="width:200px">主要请求版本 / 宿主</th>
                    <th style="width:100px;text-align:right">操作 Action</th>
                  </tr>
                </thead>
                <tbody id="integrationClientRows"></tbody>
              </table>
            </div>
          </div>

          <!-- 第二层：选中 Client 深度下钻分析 Client Drilldown -->
          <div class="panel" id="clientDrilldownPanel">
            <div class="panel-head" style="align-items:center;border-bottom:1px solid var(--l);padding-bottom:10px;margin-bottom:12px">
              <div style="display:flex;align-items:center;gap:10px">
                <span id="drilldownClientDot" class="b-dot" style="width:10px;height:10px"></span>
                <div>
                  <h3 id="drilldownClientTitle" style="margin:0;font-size:14px">客户端深度下钻</h3>
                  <div id="drilldownClientSub" class="muted" style="font-size:11px;margin-top:2px"></div>
                </div>
              </div>
              <div id="drilldownClientBadges" style="display:flex;align-items:center;gap:8px"></div>
            </div>
            <div class="grid2">
              <div>
                <div class="panel-head">
                  <div>
                    <h4 style="margin:0;font-size:13px">📦 请求版本分布 Version Distribution</h4>
                    <div class="muted" style="font-size:11px">基于解析事件统计 · 非安装用户占比</div>
                  </div>
                </div>
                <div id="clientVersionBars" class="bars"></div>
              </div>
              <div>
                <div class="panel-head">
                  <div>
                    <h4 style="margin:0;font-size:13px">📱 请求宿主系统分布 Host Distribution</h4>
                    <div class="muted" style="font-size:11px">客户端运行操作系统环境分布</div>
                  </div>
                </div>
                <div id="clientHostBars" class="bars"></div>
              </div>
            </div>
          </div>

          <!-- 第三层：迁移跳转生态 Migration Ecosystem -->
          <div class="grid2">
            <div class="panel">
              <div class="panel-head">
                <div>
                  <h3>🚀 跨播放器迁移跳转目标 Migration Destinations</h3>
                  <div class="muted" style="font-size:11px">用户从 Web 唤起或导出至第三方播放器</div>
                </div>
              </div>
              <div id="migrationBars" class="bars"></div>
            </div>
            <div class="panel">
              <div class="panel-head">
                <div>
                  <h3>🛤️ 迁移跳转来源渠道 Migration Providers</h3>
                  <div class="muted" style="font-size:11px">发起跨端迁移的歌曲歌单来源渠道</div>
                </div>
              </div>
              <div id="migrationProviderBars" class="bars"></div>
            </div>
          </div>
        </section>

        <!-- 6. 安全风控 (Security) -->
        <section class="page ${this.currentPage === 'security' ? 'active' : ''}" id="page-security">
          <div class="section">
            <div><h2>安全防护与防爬隔离 Security</h2><div class="muted">API 是产品流量；Bot、429、Quarantine 才是安全层 · 速率限流与遥测沙盒隔离。</div></div>
          </div>
          <div id="securityScope" class="scope-note" style="display:none"></div>
          <div id="securityKpis" class="kpis"></div>
          <div class="grid2">
            <div class="panel">
              <div class="panel-head"><h3>📈 安全拦截走势 Security Incident Trend</h3><span class="muted" style="font-size:11px">按日期拦截事件数</span></div>
              <div id="quarantineTrendBars" class="bars"></div>
            </div>
            <div class="panel">
              <div class="panel-head"><h3>🛡️ 隔离原因分布 Quarantine Summary</h3><span class="muted" style="font-size:11px">隔离次数</span></div>
              <div id="quarantineSummary" class="bars"></div>
            </div>
          </div>
          <div class="panel">
            <div class="panel-head"><h3>🛑 429 限流端点 Rate Limits</h3><span class="muted" style="font-size:11px">拦截次数</span></div>
            <div id="rateBars" class="bars"></div>
          </div>
          <div class="panel">
            <div class="panel-head">
              <div>
                <h3>🔍 隔离取证记录 Quarantine Forensics</h3>
                <div class="muted" style="font-size:11px">精确展示触发时间、风控处置规则、地理城市、客户端特征与底层报文。</div>
              </div>
              <span class="badge" style="background:var(--l);font-family:var(--mono)" id="quarantineCountBadge">0 条记录</span>
            </div>
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th style="width:130px">发生时间 (Time)</th>
                    <th style="width:200px">风控原因与处置结论</th>
                    <th style="width:150px">来源地域与城市 (Geo)</th>
                    <th style="width:140px">客户端特征 (UA)</th>
                    <th style="width:130px">目标行为与平台</th>
                    <th style="width:100px;text-align:center">拦截频次</th>
                    <th style="width:90px;text-align:right">操作</th>
                  </tr>
                </thead>
                <tbody id="quarantineRows"></tbody>
              </table>
            </div>
            <div id="quarantinePager" style="margin-top:8px"></div>
          </div>
        </section>

        <!-- 7. 活跃趋势 Activity (Daily Active) -->
        <section class="page ${this.currentPage === 'dau' ? 'active' : ''}" id="page-dau">
          <div class="section" style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:12px">
            <div>
              <div style="display:flex;align-items:center;gap:8px">
                <h2>全端活跃趋势 (Activity Insights)</h2>
                <span id="dauModeBadge" class="badge" style="background:#0284c7;color:#fff;font-size:11px;padding:3px 8px">单日分析模式</span>
              </div>
              <div class="muted" style="margin-top:4px">
                每日活跃人次 · Web / 插件 / CLI 各自每日去重，跨端不做身份关联 · 统计日按 UTC 计算
                <button id="dauSemanticsBtn" class="ghost btn-sm" style="margin-left:8px;padding:2px 8px;font-size:11px;cursor:pointer">ⓘ 指标说明</button>
              </div>
            </div>
            <div id="dauCompareToolbar" style="display:flex;align-items:center;gap:8px"></div>
          </div>

          <div id="dauScopeBanner" style="display:none;margin-bottom:14px;background:var(--p);border:1px solid var(--l);padding:8px 12px;border-radius:6px;font-size:12px;align-items:center;justify-content:space-between"></div>

          <div id="dauKpis" class="kpis"></div>

          <div class="panel">
            <div class="panel-head">
              <div>
                <h3 id="dauMainChartTitle">📈 单日累计活跃趋势 (Cumulative Active by Hour)</h3>
                <div id="dauMainChartSub" class="muted" style="font-size:11px">X 轴为 00:00–23:00 (UTC) · Y 轴为累计每日活跃人次</div>
              </div>
              <div class="trend-legend" id="dauChartLegend"></div>
            </div>
            <div class="trend-box" id="dauTrendBox" style="position:relative;cursor:crosshair">
              <canvas id="dauTrendCanvas"></canvas>
              <div id="dauTrendTip" class="chart-tooltip">
                <div id="dauTipTitle" class="chart-tooltip-title"></div>
                <div id="dauTipContent"></div>
              </div>
            </div>
            <div id="dauChartFootnote" class="muted" style="font-size:11px;padding:8px 14px;border-top:1px solid var(--l);display:none"></div>
          </div>

          <div class="grid2">
            <div class="panel">
              <div class="panel-head">
                <h3 id="dauSubChartHeadTitle">🕐 每小时首次活跃 (First Active by Hour)</h3>
                <span id="dauSubChartHeadSub" class="muted" style="font-size:11px">该小时首次被记录为当天活跃的人次，不代表该小时同时在线人数</span>
              </div>
              <div id="dauSubChartContainer">
                <div id="dauHourBars" class="bars"></div>
              </div>
            </div>
            <div class="panel">
              <div class="panel-head">
                <div style="display:flex;align-items:center;gap:8px">
                  <h3>🧩 接入端表现 Clients</h3>
                  <span class="muted" style="font-size:11px">点击客户端可下钻过滤</span>
                </div>
              </div>
              <div class="table-wrap">
                <table>
                  <thead>
                    <tr id="dauClientHead">
                      <th>接入端 Client</th>
                      <th style="width:80px">渠道</th>
                      <th style="text-align:right;width:105px" id="thDauCol1">当日活跃</th>
                      <th style="text-align:right;width:105px" id="thDauCol2">对比日同期</th>
                      <th style="text-align:right;width:90px" id="thDauCol3">变化 %</th>
                      <th style="text-align:right;width:80px" id="thDauCol4">占比</th>
                      <th style="text-align:center;width:60px">下钻</th>
                    </tr>
                  </thead>
                  <tbody id="dauClientRows"></tbody>
                </table>
              </div>
            </div>
          </div>

          <div class="panel">
            <div class="panel-head">
              <div style="display:flex;align-items:center;gap:10px">
                <h3 id="dauGeoTitle">🌍 活跃地域分布 Geographic</h3>
                <button id="dauGeoBackBtn" class="ghost btn-sm" style="display:none;padding:1px 6px;font-size:11px;cursor:pointer">◀ 返回国家列表</button>
              </div>
              <span id="dauGeoSub" class="muted" style="font-size:11px">点击中国 (CN) 可下钻省份明细</span>
            </div>
            <div id="dauGeoBars" class="bars"></div>
          </div>

          <!-- 指标口径说明抽屉 / 模态框 -->
          <div id="dauSemanticsModal" style="display:none;position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,.5);z-index:99;align-items:center;justify-content:center">
            <div style="background:var(--p);border:1px solid var(--l);border-radius:10px;max-width:680px;width:92%;padding:20px;box-shadow:0 12px 30px rgba(0,0,0,.25);max-height:85vh;display:flex;flex-direction:column">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;border-bottom:1px solid var(--l);padding-bottom:10px">
                <div style="font-weight:700;font-size:15px;display:flex;align-items:center;gap:8px">
                  <span>📐</span> 活跃度统计口径与隐私定义 (Metric Semantics)
                </div>
                <button id="closeDauSemanticsBtn" class="btn-sm" style="font-size:14px;padding:2px 8px;cursor:pointer">✕</button>
              </div>
              <div style="overflow:auto;font-size:12px;line-height:1.9;color:var(--t)">
                <div style="margin-bottom:10px">
                  <strong>• 指标真实语义：</strong>
                  本页面所有活跃指标统一代表<strong>「每日活跃人次」</strong>。Web、Plugin、CLI 各自每日独立去重，跨端不做身份关联。同一个人在同一天若同时使用网页和播放器插件，会分别计入各自端的日活。
                </div>
                <div style="margin-bottom:10px">
                  <strong>• 网页端 (Web)：</strong>
                  网站每日去重访客（基于匿名截断哈希记录 <code>visitor_unique</code>，历史数据全部并入，未另建一套记录）。
                </div>
                <div style="margin-bottom:10px">
                  <strong>• 播放器插件端 (Plugin)：</strong>
                  插件被加载即计入（新版本通过每日一次加载心跳上报；旧版本由服务端使用解析遥测派生计入；两者共享去重键，同天不重复计数）。
                </div>
                <div style="margin-bottom:10px">
                  <strong>• 命令行 (CLI)：</strong>
                  实际解析 / 导出时由服务端派生计入 <code>active_user</code>；使用 <code>--no-telemetry</code> 参数的用户完全不参与统计。
                </div>
                <div style="margin-bottom:10px">
                  <strong>• 统计时区契约：</strong>
                  所有日活以 <strong>UTC 00:00–23:59</strong> 为去重和统计周期。北京时间清晨（08:00）计入新一天。界面小时曲线辅助标注本地换算时间。
                </div>
                <div style="margin-bottom:10px">
                  <strong>• 同日累计比较原理：</strong>
                  小时核心表中的活跃记录为用户当天首次被观测到的时间。因此 <code>00:00 + 01:00 + ... + 当前小时</code> 即为截至该时刻的真实累计日活。
                </div>
                <div style="margin-bottom:10px">
                  <strong>• 统计覆盖边界：</strong>
                  Plugin 与 CLI 活跃统计上线时间晚于网站。数据未覆盖的历史时期显示为「未采集」，两期间比较时若统计覆盖不一致会自动标注「不可直接比较」，杜绝虚假爆发增长。
                </div>
                <div>
                  <strong>• 物理边界与已知局限：</strong>
                  高校/企业 NAT 共享出口可能轻微低估；移动网络冷启动跨 IP 可能微弱高估；跨天不持久化任何用户指纹。
                </div>
              </div>
            </div>
          </div>
        </section>

        <!-- 取证报文模态框 -->
        <div id="forensicModal" style="display:none;position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,.5);z-index:99;align-items:center;justify-content:center">
          <div style="background:var(--p);border:1px solid var(--l);border-radius:10px;max-width:640px;width:92%;padding:18px;box-shadow:0 12px 30px rgba(0,0,0,.25);max-height:85vh;display:flex;flex-direction:column">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;border-bottom:1px solid var(--l);padding-bottom:8px">
              <div style="font-weight:700;font-size:14px;display:flex;align-items:center;gap:6px">
                <span>🛡️</span> 安全风控底层取证报文 (Forensic Details)
              </div>
              <button id="closeForensicModal" class="btn-sm" style="font-size:14px;padding:2px 8px;cursor:pointer">✕</button>
            </div>
            <div id="forensicContent" style="overflow:auto;font-family:var(--mono);font-size:11px;background:var(--bg);padding:12px;border-radius:6px;white-space:pre-wrap;word-break:break-all;line-height:1.5"></div>
          </div>
        </div>

        <footer class="footer">
          <div class="footer-line">
            <a href="https://playlistout.lengxiqwq.com/" target="_blank" rel="noopener noreferrer">Playlist Out</a>
            <span class="footer-sep">·</span>
            <span>把你的歌单带走</span>
            <span class="footer-sep">·</span>
            <span>Paste. Parse. Export.</span>
          </div>
          <div class="footer-line">
            <span>Made with ❤️ by <a href="https://github.com/LengxiQwQ" target="_blank" rel="noopener noreferrer">LengxiQwQ</a></span>
            <span class="footer-sep">·</span>
            <a href="https://github.com/LengxiQwQ/playlistout" target="_blank" rel="noopener noreferrer">GitHub 仓库</a>
            <span class="footer-sep">·</span>
            <a href="https://github.com/LengxiQwQ/playlistout/blob/main/LICENSE" target="_blank" rel="noopener noreferrer">MIT License</a>
            <span class="footer-sep">·</span>
            <span>UI 设计参考 <a href="https://tabler.io" target="_blank" rel="noopener noreferrer">Tabler</a></span>
          </div>
        </footer>
      </main>
    `;

    attachLogoFallback(this.container);
    this.bindEvents();
    this.restoreRoute(defaultPreset);
  }

  private restoreRoute(defaultPreset = '7'): void {
    const route = readDashboardRoute(window.location.hash, this.isoDayOffset(0), defaultPreset);
    this.excludeMy = route.filters.exclude_my === true && route.filters.country !== 'MY';
    this.comparePeriods = route.compare;
    if (!this.comparePeriods) this.webCompareMode = false;
    (document.getElementById('switchExcludeMy') as HTMLInputElement).checked = this.excludeMy;
    if (route.preset) this.setPreset(route.preset, false);
    else {
      this.setDateInputs(route.filters.from || '', route.filters.to || '');
      this.markPreset('');
    }
    for (const dim of DIMENSIONS) {
      const id = 'filter' + dim[0].toUpperCase() + dim.slice(1);
      const value = route.filters[dim] || '';
      const node = document.getElementById(id) as HTMLSelectElement;
      if (value && !Array.from(node.options).some((option) => option.value === value)) node.add(new Option(formatHumanLabel(value), value));
      node.value = value;
    }
    this.switchPage(route.page, 'replace');
  }

  private bindEvents(): void {
    this.events?.abort();
    const { signal } = (this.events = new AbortController());
    window.addEventListener('hashchange', () => this.restoreRoute(), { signal });
    document.getElementById('layoutToggle')!.onclick = this.switchView;
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') document.getElementById('closeForensicModal')?.click();
    }, { signal });

    // Tab switching
    const tabBtns = document.querySelectorAll('.tab');
    tabBtns.forEach((btn) => {
      (btn as HTMLElement).onclick = () => {
        const page = (btn as HTMLElement).dataset.page || 'overview';
        if (isPage(page)) this.switchPage(page);
      };
    });

    // Feedback tab switching
    const fbBtns = document.querySelectorAll('.fb-tab');
    fbBtns.forEach((btn) => {
      (btn as HTMLElement).onclick = () => {
        this.currentFbStatus = (btn as HTMLElement).dataset.fbStatus || 'pending';
        this.feedbackOffset = 0;
        fbBtns.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.renderFeedbackView();
      };
    });

    // Feedback sort & error code filter
    const fbSortSel = document.getElementById('feedbackSort') as HTMLSelectElement;
    if (fbSortSel) {
      fbSortSel.onchange = () => {
        this.currentFbSort = fbSortSel.value as 'recent' | 'frequent' | 'oldest_pending';
        this.feedbackOffset = 0;
        this.renderFeedbackView();
      };
    }
    const fbErrSel = document.getElementById('feedbackErrorCode') as HTMLSelectElement;
    if (fbErrSel) {
      fbErrSel.onchange = () => {
        this.currentFbErrorCode = fbErrSel.value;
        this.feedbackOffset = 0;
        this.renderFeedbackView();
      };
    }

    // Exclude MY checkbox
    const excludeMySwitch = document.getElementById('switchExcludeMy') as HTMLInputElement;
    if (excludeMySwitch) {
      excludeMySwitch.onchange = () => {
        this.excludeMy = excludeMySwitch.checked;
        const countrySelect = document.getElementById('filterCountry') as HTMLSelectElement;
        if (this.excludeMy && countrySelect?.value === 'MY') {
          countrySelect.value = '';
        }
        this.applyFilters();
      };
    }

    // Presets
    document.querySelectorAll('.range button').forEach((btn) => {
      (btn as HTMLElement).onclick = () => {
        const r = (btn as HTMLElement).dataset.range || 'all';
        this.setPreset(r);
      };
    });

    // Single Date
    const applySingleDateBtn = document.getElementById('applySingleDateBtn');
    const singleDateInput = document.getElementById('singleDateInput') as HTMLInputElement;
    if (applySingleDateBtn && singleDateInput) {
      applySingleDateBtn.onclick = () => {
        const d = singleDateInput.value;
        if (!d) return;
        this.setDateInputs(d, d);
        this.markPreset('');
        this.applyFilters();
      };
      singleDateInput.onchange = () => {
        const d = singleDateInput.value;
        if (!d) return;
        this.setDateInputs(d, d);
        this.markPreset('');
        this.applyFilters();
      };
    }

    // Filter prev / next day
    const filterPrevBtn = document.getElementById('filterPrevDayBtn');
    if (filterPrevBtn) filterPrevBtn.onclick = () => this.stepDay(-1);
    const filterNextBtn = document.getElementById('filterNextDayBtn');
    if (filterNextBtn) filterNextBtn.onclick = () => this.stepDay(1);

    // Date Range
    const applyDateRangeBtn = document.getElementById('applyDateRangeBtn');
    if (applyDateRangeBtn) {
      applyDateRangeBtn.onclick = () => {
        const from = document.getElementById('fromDateInput') as HTMLInputElement;
        const to = document.getElementById('toDateInput') as HTMLInputElement;
        const error = document.getElementById('dateError')!;
        error.hidden = !(!from.value || !to.value || from.value > to.value || !from.checkValidity() || !to.checkValidity());
        if (!error.hidden) {
          error.textContent = '请选择有效的开始日与结束日，开始不得晚于结束。';
          return;
        }
        this.setDateInputs(from.value, to.value);
        this.markPreset('');
        this.applyFilters();
      };
    }

    // Dropdowns
    ['filterChannel', 'filterClient', 'filterPlatform', 'filterCountry', 'filterRegion'].forEach((id) => {
      const el = document.getElementById(id) as HTMLSelectElement;
      if (el) {
        el.onchange = () => {
          if (id === 'filterChannel') (document.getElementById('filterClient') as HTMLSelectElement).value = '';
          if (id === 'filterCountry') {
            (document.getElementById('filterRegion') as HTMLSelectElement).value = '';
            if (el.value === 'MY') {
              this.excludeMy = false;
              (document.getElementById('switchExcludeMy') as HTMLInputElement).checked = false;
            }
          }
          if (id === 'filterRegion' && el.value) {
            const select = document.getElementById('filterCountry') as HTMLSelectElement;
            if (!Array.from(select.options).some((item) => item.value === 'CN')) select.add(new Option('中国', 'CN'));
            select.value = 'CN';
          }
          this.applyFilters();
        };
      }
    });

    // Reset button
    const resetBtn = document.getElementById('resetFiltersBtn');
    if (resetBtn) {
      resetBtn.onclick = () => {
        ['filterChannel', 'filterClient', 'filterPlatform', 'filterCountry', 'filterRegion'].forEach((id) => {
          const el = document.getElementById(id) as HTMLSelectElement;
          if (el) el.value = '';
        });
        this.excludeMy = false;
        const sw = document.getElementById('switchExcludeMy') as HTMLInputElement;
        if (sw) sw.checked = false;
        this.setPreset('all');
      };
    }

    // Refresh Cloud Snapshot button
    const refreshBtn = document.getElementById('refreshCloudBtn') as HTMLButtonElement;
    if (refreshBtn) {
      refreshBtn.onclick = async () => {
        if (!this.token || refreshBtn.disabled) return;
        const token = this.token;
        refreshBtn.disabled = true;
        refreshBtn.textContent = '同步中…';
        this.busy(1);
        this.notice('');
        try {
          const snapshot = await fetchSnapshot(token);
          if (this.token !== token) return;
          this.snapshot = snapshot;
          this.applyFilters();
        } catch (err) {
          if (this.token === token && !this.handleAuthError(err)) this.notice('刷新失败，仍显示上一次快照：' + (err as Error).message);
        } finally {
          this.busy(-1);
          refreshBtn.disabled = false;
          refreshBtn.textContent = '刷新云端数据';
        }
      };
    }

    // Reload Feedback button
    const reloadFbBtn = document.getElementById('reloadFeedbackBtn');
    if (reloadFbBtn) {
      reloadFbBtn.onclick = () => refreshBtn.click();
    }

    // Logout button
    const logoutBtn = document.getElementById('logoutBtn');
    if (logoutBtn) {
      logoutBtn.onclick = () => this.exitDashboard();
    }

    // Forensic Modal
    const modal = document.getElementById('forensicModal');
    const closeBtn = document.getElementById('closeForensicModal');
    if (closeBtn && modal) {
      closeBtn.onclick = () => {
        modal.style.display = 'none';
      };
    }
    if (modal) {
      modal.onclick = (e) => {
        if (e.target === modal) modal.style.display = 'none';
      };
    }

    // View switches
    document.querySelectorAll('.view-switch').forEach((sw) => {
      const target = (sw as HTMLElement).dataset.target;
      if (!target) return;
      sw.querySelectorAll('button').forEach((btn) => {
        btn.onclick = (e) => {
          e.stopPropagation();
          const view = (btn as HTMLElement).dataset.view;
          if (!view || this.chartViews[target] === view) return;
          this.chartViews[target] = view;
          sw.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
          this.renderComponent(target);
        };
      });
    });

    // Trend interaction
    const trendBox = document.getElementById('trendBox');
    const trendCanvas = document.getElementById('trendCanvas') as HTMLCanvasElement | null;
    const trendTip = document.getElementById('trendTip');
    if (trendBox && trendCanvas && trendTip) {
      trendBox.addEventListener('pointermove', (e) => {
        const slice = this.currentSlice;
        if (!slice) return;
        const data = slice.hourlyTimeseries.length > 0 ? slice.hourlyTimeseries : slice.timeseries;
        if (!data || data.length === 0) return;

        const rect = trendBox.getBoundingClientRect();
        const padLeft = 40;
        const padRight = 20;
        const plotW = rect.width - padLeft - padRight;
        const mouseX = e.clientX - rect.left;

        if (mouseX < padLeft - 15 || mouseX > rect.width - padRight + 15) {
          trendTip.style.display = 'none';
          this.activeTrendIdx = -1;
          this.drawCanvasChart();
          return;
        }

        const ratio = Math.max(0, Math.min(1, (mouseX - padLeft) / Math.max(1, plotW)));
        const idx = data.length === 1 ? 0 : Math.round(ratio * (data.length - 1));
        this.activeTrendIdx = idx;

        const row = data[idx];
        const ok = Number(row.playlist_success || 0) + Number(row.user_success || 0);
        const fail = Number(row.resolve_failure || 0);
        const total = Number(row.resolve_request || 0);
        const rate = total > 0 && ok <= total ? pct(100 * ok / total) : '—';

        const tipTitle = document.getElementById('tipTitle');
        const tipOk = document.getElementById('tipOk');
        const tipFail = document.getElementById('tipFail');
        const tipRate = document.getElementById('tipRate');

        const label = row.hour !== undefined ? `${row.date || ''} ${row.hour}:00` : String(row.date || '');
        if (tipTitle) tipTitle.textContent = label;
        if (tipOk) tipOk.textContent = fmt(ok);
        if (tipFail) tipFail.textContent = fmt(fail);
        if (tipRate) tipRate.textContent = rate;

        const snapX = data.length === 1 ? padLeft + plotW / 2 : padLeft + (idx / (data.length - 1)) * plotW;
        const mouseY = e.clientY - rect.top;
        trendTip.style.left = `${snapX}px`;
        trendTip.style.top = `${Math.max(20, Math.min(rect.height - 70, mouseY - 15))}px`;
        trendTip.style.display = 'block';

        this.drawCanvasChart();
      });

      trendBox.addEventListener('pointerleave', () => {
        trendTip.style.display = 'none';
        this.activeTrendIdx = -1;
        this.drawCanvasChart();
      });
    }

    // Web Trend interaction
    const webTrendBox = document.getElementById('webTrendBox');
    const webTrendCanvas = document.getElementById('webTrendCanvas') as HTMLCanvasElement | null;
    const webTrendTip = document.getElementById('webTrendTip');
    if (webTrendBox && webTrendCanvas && webTrendTip) {
      webTrendBox.addEventListener('pointermove', (e) => {
        const slice = this.currentSlice;
        if (!slice) return;
        const hasHourly = (slice.webHourlyTimeseries?.length ?? 0) > 0;
        const data = hasHourly ? slice.webHourlyTimeseries! : slice.webTimeseries;
        if (!data || data.length === 0) return;

        const rect = webTrendBox.getBoundingClientRect();
        const padLeft = 45;
        const padRight = 20;
        const plotW = rect.width - padLeft - padRight;
        const mouseX = e.clientX - rect.left;

        if (mouseX < padLeft - 15 || mouseX > rect.width - padRight + 15) {
          webTrendTip.style.display = 'none';
          this.activeWebTrendIdx = -1;
          this.drawWebTrendChart();
          return;
        }

        const ratio = Math.max(0, Math.min(1, (mouseX - padLeft) / Math.max(1, plotW)));
        const idx = data.length === 1 ? 0 : Math.round(ratio * (data.length - 1));
        this.activeWebTrendIdx = idx;

        const row = data[idx];
        const prevData = slice.comparison && !hasHourly ? slice.previousWebTimeseries : undefined;
        const prevRow = prevData && prevData[idx];

        const pv = Number(row.page_view || 0);
        const uv = Number(row.visitor_unique || 0);
        const prevPv = prevRow ? Number(prevRow.page_view || 0) : null;
        const prevUv = prevRow ? Number(prevRow.visitor_unique || 0) : null;

        const label = row.hour !== undefined ? `${row.date || ''} ${row.hour}:00` : String(row.date || '');

        let compHtml = '';
        if (this.webCompareMode && prevRow) {
          const pvDiff = pv - (prevPv ?? 0);
          const uvDiff = uv - (prevUv ?? 0);
          compHtml = `
            <div style="border-top:1px solid var(--l);margin-top:6px;padding-top:6px;font-size:11px">
              <div class="chart-tooltip-row"><span class="muted">上期基准 PV:</span><strong>${fmt(prevPv ?? 0)} (${pvDiff >= 0 ? '+' : ''}${fmt(pvDiff)})</strong></div>
              <div class="chart-tooltip-row"><span class="muted">上期基准 UV:</span><strong>${fmt(prevUv ?? 0)} (${uvDiff >= 0 ? '+' : ''}${fmt(uvDiff)})</strong></div>
            </div>
          `;
        }

        webTrendTip.innerHTML = `
          <div style="font-weight:700;margin-bottom:4px;color:var(--t)">${esc(label)} 官网流量</div>
          <div class="chart-tooltip-row"><span style="color:#206bc4">● 页面访问量 (PV):</span><strong>${fmt(pv)}</strong></div>
          <div class="chart-tooltip-row"><span style="color:#10b981">● 日去重访客 (UV):</span><strong>${fmt(uv)}</strong></div>
          ${compHtml}
        `;

        const snapX = data.length === 1 ? padLeft + plotW / 2 : padLeft + (idx / (data.length - 1)) * plotW;
        const mouseY = e.clientY - rect.top;
        webTrendTip.style.left = `${snapX}px`;
        webTrendTip.style.top = `${Math.max(20, Math.min(rect.height - 70, mouseY - 15))}px`;
        webTrendTip.style.display = 'block';

        this.drawWebTrendChart();
      });

      webTrendBox.addEventListener('pointerleave', () => {
        webTrendTip.style.display = 'none';
        this.activeWebTrendIdx = -1;
        this.drawWebTrendChart();
      });
    }

    // Web Compare Toggle
    const webCompareToggle = document.getElementById('webCompareToggle');
    const webCompareLegend = document.getElementById('webCompareLegend');
    if (webCompareToggle) {
      webCompareToggle.onclick = () => {
        this.webCompareMode = !this.webCompareMode;
        this.comparePeriods = this.webCompareMode;
        writeDashboardRoute(this.currentPage, this.activePreset, this.getFilterParams(), this.comparePeriods, 'replace');
        webCompareToggle.textContent = `⚖️ 对比上期: ${this.webCompareMode ? '开' : '关'}`;
        webCompareToggle.style.background = this.webCompareMode ? 'color-mix(in srgb,var(--a) 15%,var(--p))' : 'var(--p)';
        webCompareToggle.style.borderColor = this.webCompareMode ? 'var(--a)' : 'var(--l)';
        if (webCompareLegend) {
          webCompareLegend.style.display = this.webCompareMode ? 'inline-flex' : 'none';
        }
        this.drawWebTrendChart();
      };
    }

    // Web Geo Drilldown Tabs
    const geoCountryBtn = document.getElementById('geoTabCountryBtn');
    const geoRegionBtn = document.getElementById('geoTabRegionBtn');
    const geoBackBtn = document.getElementById('geoBackToCountryBtn');
    const geoCountryCont = document.getElementById('webGeoCountryContainer');
    const geoRegionCont = document.getElementById('webGeoRegionContainer');

    const switchGeoView = (toRegion: boolean) => {
      if (geoCountryBtn) geoCountryBtn.classList.toggle('active', !toRegion);
      if (geoRegionBtn) geoRegionBtn.classList.toggle('active', toRegion);
      if (geoCountryCont) geoCountryCont.style.display = toRegion ? 'none' : 'block';
      if (geoRegionCont) geoRegionCont.style.display = toRegion ? 'block' : 'none';
    };

    if (geoCountryBtn) geoCountryBtn.onclick = () => switchGeoView(false);
    if (geoRegionBtn) geoRegionBtn.onclick = () => switchGeoView(true);
    if (geoBackBtn) geoBackBtn.onclick = () => switchGeoView(false);

    // DAU Trend interaction
    const dauBox = document.getElementById('dauTrendBox');
    const dauTip = document.getElementById('dauTrendTip');
    if (dauBox && dauTip) {
      dauBox.addEventListener('pointermove', (e) => {
        const slice = this.currentSlice;
        if (!slice) return;
        const dau = slice.dau;

        const rect = dauBox.getBoundingClientRect();
        const padLeft = 45;
        const padRight = 25;
        const plotW = rect.width - padLeft - padRight;
        const mouseX = e.clientX - rect.left;
        const mouseY = e.clientY - rect.top;

        if (mouseX < padLeft - 10 || mouseX > rect.width - padRight + 10) {
          dauTip.style.display = 'none';
          this.activeDauIdx = -1;
          this.activeDauHour = -1;
          this.drawDauChart();
          return;
        }

        const ratio = Math.max(0, Math.min(1, (mouseX - padLeft) / Math.max(1, plotW)));
        const tipTitle = document.getElementById('dauTipTitle');
        const tipContent = document.getElementById('dauTipContent');

        if (dau.isSingleDay) {
          const hour = Math.round(ratio * 23);
          this.activeDauHour = hour;
          this.activeDauIdx = -1;

          const targetPts = dau.singleDay?.targetCumulative || dau.targetCumulative || [];
          const pt = targetPts[hour];
          const localHour = (hour + 8) % 24;

          if (tipTitle) {
            tipTitle.textContent = `UTC ${String(hour).padStart(2, '0')}:00 (北京时间 ${String(localHour).padStart(2, '0')}:00)`;
          }

          if (tipContent) {
            let compDeltaStr = '';
            if (pt?.targetTotal != null && pt?.comparisonTotal != null) {
              const diff = pt.targetTotal - pt.comparisonTotal;
              const pct = pt.comparisonTotal > 0 ? ((diff / pt.comparisonTotal) * 100).toFixed(1) : '—';
              compDeltaStr = `<div class="chart-tooltip-row"><span class="muted">同期对比:</span><strong style="color:${diff >= 0 ? 'var(--g)' : 'var(--r)'}">${diff >= 0 ? '+' : ''}${fmt(diff)} (${diff >= 0 ? '+' : ''}${pct}%)</strong></div>`;
            }

            tipContent.innerHTML = `
              <div class="chart-tooltip-row"><span style="color:#0284c7">当日累计:</span><strong>${pt?.targetTotal != null ? fmt(pt.targetTotal) + ' 人次' : '未发生 (未来时段)'}</strong></div>
              <div class="chart-tooltip-row"><span style="color:#64748b">对比同期:</span><strong>${pt?.comparisonTotal != null ? fmt(pt.comparisonTotal) + ' 人次' : '—'}</strong></div>
              ${compDeltaStr}
              ${
                pt?.targetTotal != null
                  ? `
                <div style="border-top:1px solid var(--l);margin-top:4px;padding-top:4px;font-size:10px;color:var(--m)">
                  Web: ${fmt(pt.targetWeb ?? 0)} · 插件: ${fmt(pt.targetPlugin ?? 0)} · CLI: ${fmt(pt.targetCli ?? 0)}
                </div>
              `
                  : ''
              }
            `;
          }

          const snapX = padLeft + (hour / 23) * plotW;
          dauTip.style.left = `${snapX}px`;
          dauTip.style.top = `${Math.max(20, Math.min(rect.height - 70, mouseY - 15))}px`;
          dauTip.style.display = 'block';
          this.drawDauChart();
        } else {
          const data = dau.series;
          if (data.length === 0) return;
          const idx = data.length === 1 ? 0 : Math.round(ratio * (data.length - 1));
          this.activeDauIdx = idx;
          this.activeDauHour = -1;

          const row = data[idx];
          const prevPt = dau.multiDay?.previousPeriodSeries?.[idx];
          if (tipTitle) tipTitle.textContent = `${row.date} 活跃人次`;
          if (tipContent) {
            tipContent.innerHTML = `
              <div class="chart-tooltip-row"><span style="color:#f97316">总活跃:</span><strong>${fmt(row.total)} 人次</strong></div>
              <div class="chart-tooltip-row"><span style="color:#0284c7">网页端:</span><strong>${row.webUncollected ? '未采集' : fmt(row.web)}</strong></div>
              <div class="chart-tooltip-row"><span style="color:#8b5cf6">插件端:</span><strong>${row.pluginUncollected ? '未采集' : fmt(row.plugin)}</strong></div>
              <div class="chart-tooltip-row"><span style="color:#10b981">CLI 终端:</span><strong>${row.cliUncollected ? '未采集' : fmt(row.cli)}</strong></div>
              ${row.ma7 != null ? `<div class="chart-tooltip-row"><span style="color:#f59e0b">7日均线:</span><strong>${fmt(row.ma7)}</strong></div>` : ''}
              ${prevPt ? `<div class="chart-tooltip-row"><span style="color:#64748b">上一周期:</span><strong>${fmt(prevPt.total)} (${prevPt.date})</strong></div>` : ''}
              <div style="font-size:10px;color:#0284c7;margin-top:6px;border-top:1px solid var(--l);padding-top:3px">💡 点击下钻查看此单日详情</div>
            `;
          }

          const snapX = data.length === 1 ? padLeft + plotW / 2 : padLeft + (idx / (data.length - 1)) * plotW;
          dauTip.style.left = `${snapX}px`;
          dauTip.style.top = `${Math.max(20, Math.min(rect.height - 70, mouseY - 15))}px`;
          dauTip.style.display = 'block';
          this.drawDauChart();
        }
      });

      dauBox.addEventListener('pointerleave', () => {
        dauTip.style.display = 'none';
        this.activeDauIdx = -1;
        this.activeDauHour = -1;
        this.drawDauChart();
      });

      dauBox.addEventListener('click', () => {
        const slice = this.currentSlice;
        if (!slice || slice.dau.isSingleDay) return;
        const data = slice.dau.series;
        if (this.activeDauIdx >= 0 && this.activeDauIdx < data.length) {
          const clickedDate = data[this.activeDauIdx]?.date;
          if (clickedDate) {
            this.setDateInputs(clickedDate, clickedDate);
            this.markPreset('');
            this.applyFilters();
          }
        }
      });
    }

    // Semantics Modal
    const semanticsBtn = document.getElementById('dauSemanticsBtn');
    const semanticsModal = document.getElementById('dauSemanticsModal');
    const closeSemanticsBtn = document.getElementById('closeDauSemanticsBtn');
    if (semanticsBtn && semanticsModal) {
      semanticsBtn.onclick = () => {
        semanticsModal.style.display = 'flex';
      };
    }
    if (closeSemanticsBtn && semanticsModal) {
      closeSemanticsBtn.onclick = () => {
        semanticsModal.style.display = 'none';
      };
    }
    if (semanticsModal) {
      semanticsModal.onclick = (e) => {
        if (e.target === semanticsModal) semanticsModal.style.display = 'none';
      };
    }

    window.addEventListener('resize', () => {
      if (this.currentPage === 'overview') {
        this.drawCanvasChart();
      } else if (this.currentPage === 'web') {
        this.drawWebTrendChart();
      } else if (this.currentPage === 'dau') {
        this.drawDauChart();
      }
    }, { signal });
  }

  private switchPage(page: PageId, mode: 'replace' | 'push' = 'push'): void {
    if (this.currentPage !== page) this.notice('');
    this.currentPage = page;
    document.querySelectorAll('.tab').forEach((tab) => {
      tab.classList.toggle('active', (tab as HTMLElement).dataset.page === page);
    });
    document.querySelectorAll('.page').forEach((pg) => {
      pg.classList.toggle('active', pg.id === `page-${page}`);
    });

    if (window.scrollY > 150) {
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }

    const caps = PAGE_FILTER_CAPABILITIES[page] || { supportedDimensions: [], scopeNote: '' };
    const supported = new Set(caps.supportedDimensions);

    // Update Scope Note
    const scopeNoteEl = document.getElementById('filterScopeNote');
    if (scopeNoteEl) {
      scopeNoteEl.textContent = caps.scopeNote || '';
      scopeNoteEl.style.display = caps.scopeNote ? 'inline-block' : 'none';
    }


    // Toggle filter fields based on page capabilities and clear unsupported values
    const filterFields: Record<FilterDimension, { field: HTMLElement | null; select: HTMLSelectElement | null }> = {
      channel: {
        field: document.querySelector('.field[data-filter="channel"]'),
        select: document.getElementById('filterChannel') as HTMLSelectElement | null,
      },
      client: {
        field: document.querySelector('.field[data-filter="client"]'),
        select: document.getElementById('filterClient') as HTMLSelectElement | null,
      },
      platform: {
        field: document.querySelector('.field[data-filter="platform"]'),
        select: document.getElementById('filterPlatform') as HTMLSelectElement | null,
      },
      country: {
        field: document.querySelector('.field[data-filter="country"]'),
        select: document.getElementById('filterCountry') as HTMLSelectElement | null,
      },
      region: {
        field: document.querySelector('.field[data-filter="region"]'),
        select: document.getElementById('filterRegion') as HTMLSelectElement | null,
      },
    };

    for (const [dim, { field, select }] of Object.entries(filterFields) as [FilterDimension, { field: HTMLElement | null; select: HTMLSelectElement | null }][]) {
      const isSupported = supported.has(dim);
      if (field) {
        field.style.display = isSupported ? '' : 'none';
      }
      if (!isSupported && select && select.value) {
        select.value = '';
      }
    }

    // Reset button visibility
    const resetField = document.querySelector('.field[data-filter="reset"]') as HTMLElement | null;
    if (resetField) {
      resetField.style.display = caps.supportedDimensions.length > 0 ? '' : 'none';
    }

    // Preserve DAU's special channel options
    const channelSelect = filterFields.channel.select;
    if (page === 'dau') {
      if (channelSelect) {
        const curVal = channelSelect.value;
        channelSelect.innerHTML = `
          <option value="">全部渠道 (活跃度有效)</option>
          <option value="web" ${curVal === 'web' ? 'selected' : ''}>网页端 (Web)</option>
          <option value="plugin" ${curVal === 'plugin' ? 'selected' : ''}>播放器插件 (Plugin)</option>
          <option value="cli" ${curVal === 'cli' ? 'selected' : ''}>命令行 (CLI)</option>
        `;
        if (curVal !== '' && curVal !== 'web' && curVal !== 'plugin' && curVal !== 'cli') {
          channelSelect.value = '';
          }
      }
    } else {
      if (channelSelect && channelSelect.options.length <= 4) {
        const curVal = channelSelect.value;
        channelSelect.innerHTML = `
          <option value="">全部渠道</option>
          <option value="web" ${curVal === 'web' ? 'selected' : ''}>网页端 (Web)</option>
          <option value="cli" ${curVal === 'cli' ? 'selected' : ''}>命令行 (CLI)</option>
          <option value="plugin" ${curVal === 'plugin' ? 'selected' : ''}>播放器插件 (Plugin)</option>
          <option value="api" ${curVal === 'api' ? 'selected' : ''}>开放接口 (API)</option>
          <option value="legacy_mixed" ${curVal === 'legacy_mixed' ? 'selected' : ''}>历史混合渠道 (Legacy V1)</option>
        `;
      }
    }

    this.applyFilters(mode);
  }

  private markPreset(name: string): void {
    this.activePreset = name;
    document.querySelectorAll('.range button').forEach((b) => {
      b.classList.toggle('active', (b as HTMLElement).dataset.range === name);
    });
  }

  private isoDayOffset(offset: number): string {
    const d = new Date();
    d.setUTCHours(0, 0, 0, 0);
    d.setUTCDate(d.getUTCDate() + offset);
    return d.toISOString().slice(0, 10);
  }

  private shiftDateStr(dateStr: string, offsetDays: number): string {
    if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return this.isoDayOffset(offsetDays);
    const [y, m, d] = dateStr.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    dt.setUTCDate(dt.getUTCDate() + offsetDays);
    return dt.toISOString().slice(0, 10);
  }

  private stepDay(offset: number): void {
    const f = (document.getElementById('fromDateInput') as HTMLInputElement)?.value || '';
    const t = (document.getElementById('toDateInput') as HTMLInputElement)?.value || '';
    const curSingle = (document.getElementById('singleDateInput') as HTMLInputElement)?.value || '';
    const range = this.currentSlice?.availableDateRange;
    let baseDate = '';
    if (curSingle) {
      baseDate = curSingle;
    } else if (f && t && f === t) {
      baseDate = f;
    } else if (offset > 0) {
      baseDate = f || range?.from || this.isoDayOffset(-1);
    } else {
      baseDate = t || range?.to || this.isoDayOffset(0);
    }
    let target = this.shiftDateStr(baseDate, offset);
    if (range?.from && target < range.from) target = range.from;
    const maxDay = this.isoDayOffset(0);
    if (target > maxDay) target = maxDay;
    this.setDateInputs(target, target);
    if (target === this.isoDayOffset(0)) this.markPreset('today');
    else if (target === this.isoDayOffset(-1)) this.markPreset('yesterday');
    else if (target === this.isoDayOffset(-2)) this.markPreset('daybefore');
    else if (target === this.isoDayOffset(-3)) this.markPreset('day3');
    else this.markPreset('');
    this.applyFilters();
  }

  private setDateInputs(from: string, to: string): void {
    this.fromDate = from;
    this.toDate = to;
    const f = document.getElementById('fromDateInput') as HTMLInputElement;
    const t = document.getElementById('toDateInput') as HTMLInputElement;
    const s = document.getElementById('singleDateInput') as HTMLInputElement;
    const max = this.isoDayOffset(0);

    if (f) { f.max = max; f.value = from || ''; }
    if (t) { t.max = max; t.value = to || ''; }
    if (s) { s.max = max; s.value = (from && from === to) ? from : ''; }
  }

  private setPreset(name: string, render = true): void {
    let to = this.isoDayOffset(0);
    let from = to;
    if (name === 'today') {
      from = to = this.isoDayOffset(0);
    } else if (name === 'yesterday') {
      from = to = this.isoDayOffset(-1);
    } else if (name === 'daybefore') {
      from = to = this.isoDayOffset(-2);
    } else if (name === 'day3') {
      from = to = this.isoDayOffset(-3);
    } else if (name === '7' || name === '30') {
      from = this.isoDayOffset(-Number(name));
      to = this.isoDayOffset(-1);
    } else if (name === 'all') {
      from = '';
      to = '';
    }

    this.setDateInputs(from, to);
    this.markPreset(name);
    if (render) this.applyFilters();
  }

  private getFilterParams(page = this.currentPage) {
    const f = this.fromDate;
    const t = this.toDate;
    const raw = {
      from: f,
      to: t,
      channel: (document.getElementById('filterChannel') as HTMLSelectElement)?.value || '',
      client: (document.getElementById('filterClient') as HTMLSelectElement)?.value || '',
      platform: (document.getElementById('filterPlatform') as HTMLSelectElement)?.value || '',
      country: (document.getElementById('filterCountry') as HTMLSelectElement)?.value || '',
      region: (document.getElementById('filterRegion') as HTMLSelectElement)?.value || '',
      exclude_my: this.excludeMy,
    };
    return resolvePageFilterParams(raw, page);
  }

  private applyFilters(mode: 'replace' | 'push' = 'replace'): void {
    if (!this.snapshot) return;

    const params = this.getFilterParams();
    this.currentSlice = buildAnalyticsSlice(this.snapshot, params);
    this.feedbackOffset = this.quarantineOffset = 0;
    writeDashboardRoute(this.currentPage, this.activePreset, params, this.comparePeriods, mode);

    // Update updated time string and health dot
    const dq = this.currentSlice.dataQuality;
    const snapEl = document.getElementById('snapTime');
    const latestEl = document.getElementById('latestDate');
    if (snapEl && latestEl) {
      snapEl.textContent = this.snapshot.generatedAt ? new Date(this.snapshot.generatedAt).toLocaleString() : '—';
      latestEl.textContent = dq?.latestDate || '—';
    } else {
      const updatedEl = document.getElementById('updatedTime');
      if (updatedEl) {
        const genAt = this.snapshot.generatedAt;
        updatedEl.textContent = genAt ? `快照时间: ${new Date(genAt).toLocaleString()}` : '快照已载入';
      }
    }

    const healthBadge = document.getElementById('healthBadge');
    if (healthBadge) {
      const state = snapshotStatus(this.snapshot.generatedAt, dq.latestDate);
      const isGood = dq.status === 'healthy';
      healthBadge.className = 'health-dot ' + (!isGood ? 'bad' : state === 'fresh' ? 'good' : 'loading');
      healthBadge.title = !isGood ? '数据完整性待核对' : state === 'fresh' ? '数据健康 (Data Healthy)' :
        state === 'stale' ? '快照较旧，请查看最新统计日' : '当前没有足够数据判断快照状态';
    }

    // Populate dynamic filter options if select is empty
    const data = this.currentSlice.availableFilters;
    this.populateSelect('filterClient', this.currentPage === 'dau' ? data.dauClients : data.clients, params.client || '');
    this.populateSelect('filterCountry', this.currentSlice.availableFilters.countries, params.country || '');
    this.populateSelect('filterRegion', this.currentSlice.availableFilters.regions, params.region || '');

    this.renderChips(params);
    this.updatePendingBadge(this.currentSlice.overview.pending_feedback);
    switch (this.currentPage) {
      case 'overview': this.renderOverviewTab(); break;
      case 'usage': this.renderUsageTab(); break;
      case 'web': this.renderWebTab(); break;
      case 'reliability': this.renderReliabilityTab(); break;
      case 'integrations': this.renderIntegrationsTab(); break;
      case 'dau': this.renderDauTab(); break;
      case 'feedback': this.renderFeedbackView(); break;
      case 'security': this.renderSecurityView(); break;
    }

    if (this.currentPage === 'overview') {
      requestAnimationFrame(() => this.drawCanvasChart());
    } else if (this.currentPage === 'web') {
      requestAnimationFrame(() => this.drawWebTrendChart());
    } else if (this.currentPage === 'dau') {
      requestAnimationFrame(() => this.drawDauChart());
    }
  }

  private populateSelect(id: string, items: CountItem[], currentVal: string): void {
    const el = document.getElementById(id) as HTMLSelectElement;
    if (!el) return;
    const selected = currentVal || el.value;
    const opts = ['<option value="">全部</option>'];
    for (const it of items) {
      const isSel = it.name === selected ? 'selected' : '';
      const label = formatHumanLabel(it.name);
      opts.push(`<option value="${esc(it.name)}" ${isSel}>${esc(label)} (${fmt(it.count)})</option>`);
    }
    el.innerHTML = opts.join('');
  }

  private renderChips(params: FilterParams): void {
    const chipsDiv = document.getElementById('filterChips');
    if (!chipsDiv || !this.currentSlice) return;

    const items: string[] = [];
    if (params.from && params.to) {
      items.push(`📅 ${params.from} ~ ${params.to}`);
    }
    if (params.channel) items.push(`渠道: ${formatHumanLabel(String(params.channel))}`);
    if (params.client) items.push(`端: ${formatHumanLabel(String(params.client))}`);
    if (params.platform) items.push(`平台: ${formatHumanLabel(String(params.platform))}`);
    if (params.country) items.push(`国家: ${formatHumanLabel(String(params.country))}`);
    if (params.region) items.push(`地区: ${formatHumanLabel(String(params.region))}`);

    const headDateDisp = document.getElementById('headDateDisplay');
    if (headDateDisp) {
      if (this.activePreset === 'all') {
        headDateDisp.textContent = '全部历史';
      } else if (params.from && params.to && params.from === params.to) {
        headDateDisp.textContent = String(params.from);
      } else if (params.from && params.to) {
        headDateDisp.textContent = `${String(params.from).slice(5)} ~ ${String(params.to).slice(5)}`;
      } else {
        headDateDisp.textContent = '全部历史';
      }
    }

    chipsDiv.innerHTML = items.map((t) => `<span class="chip">${esc(t)}</span>`).join('');
  }

  private renderBars(
    targetId: string,
    items: CountItem[],
    totalOverride?: number,
    colorOverride?: string,
    labelFormatter?: (name: string) => string,
  ): void {
    const el = document.getElementById(targetId);
    if (!el) return;
    el.className = 'bars';
    if (!items || items.length === 0) {
      el.innerHTML = '<div style="color:var(--m);padding:8px 0;font-size:12px">暂无匹配数据</div>';
      return;
    }

    const total = totalOverride || items.reduce((acc, it) => acc + it.count, 0) || 1;
    const html = items
      .map((it) => {
        const p = Math.min(100, Math.round((it.count / total) * 1000) / 10);
        const color = colorOverride || getBrandColor(it.name);
        const label = labelFormatter ? labelFormatter(it.name) : formatHumanLabel(it.name);
        return `
          <div class="bar" data-name="${esc(it.name)}">
            <div class="bn" title="${esc(label)}">
              <span class="b-dot" style="background:${color}"></span>
              <span>${esc(label)}</span>
            </div>
            <div class="track"><div class="fill" style="width:${p}%;background:${color}"></div></div>
            <div class="num"><span class="val">${fmt(it.count)}</span><span class="pct">${p}%</span></div>
          </div>
        `;
      })
      .join('');
    el.innerHTML = html;
  }

  private donutChart(
    targetId: string,
    items: CountItem[],
    totalOverride?: number,
    colorOverride?: string,
    labelFormatter?: (name: string) => string,
  ): void {
    const el = document.getElementById(targetId);
    if (!el) return;
    el.className = '';
    const a = (items || []).filter((x) => Number(x.count || 0) > 0);
    if (a.length === 0) {
      el.innerHTML = '<div style="color:var(--m);padding:14px 0;font-size:12px;text-align:center">暂无数据</div>';
      return;
    }
    const total = totalOverride || a.reduce((s, x) => s + Number(x.count || 0), 0) || 1;
    const r = 55;
    const circ = 2 * Math.PI * r;
    let currentAngle = 0;
    let slicesHtml = '';
    let legendHtml = '';

    a.forEach((item, idx) => {
      const count = Number(item.count || 0);
      const ratio = count / total;
      const strokeDash = (ratio * circ).toFixed(2);
      const startAngle = currentAngle;
      currentAngle += ratio * 360;
      const c = colorOverride || getBrandColor(item.name);
      const rawLbl = labelFormatter ? labelFormatter(item.name) : formatHumanLabel(item.name);
      const pctStr = (ratio * 100).toFixed(1) + '%';
      slicesHtml += `<circle class="donut-slice" cx="80" cy="80" r="${r}" fill="none" stroke="${c}" stroke-width="22" stroke-dasharray="${strokeDash} ${circ.toFixed(2)}" transform="rotate(${startAngle.toFixed(2)} 80 80)" data-idx="${idx}" data-val="${fmt(count)}" data-pct="${pctStr}" data-lbl="${esc(rawLbl)}"></circle>`;
      legendHtml += `
        <div class="donut-item" data-idx="${idx}" data-val="${fmt(count)}" data-pct="${pctStr}" data-lbl="${esc(rawLbl)}">
          <div class="donut-item-left" title="${esc(item.name)}"><span class="b-dot" style="background:${c}"></span><span>${esc(rawLbl)}</span></div>
          <div class="donut-item-right"><span class="val">${fmt(count)}</span><span class="pct">${pctStr}</span></div>
        </div>
      `;
    });

    el.innerHTML = `
      <div class="donut-wrap">
        <div class="donut-graphic">
          <svg class="donut-svg" viewBox="0 0 160 160">
            <circle cx="80" cy="80" r="${r}" fill="none" stroke="var(--l)" stroke-width="22" opacity="0.35"></circle>
            ${slicesHtml}
          </svg>
          <div class="donut-center">
            <div class="donut-center-val">${fmt(total)}</div>
            <div class="donut-center-lbl">总计</div>
          </div>
        </div>
        <div class="donut-legend">${legendHtml}</div>
      </div>
    `;

    const centerVal = el.querySelector('.donut-center-val') as HTMLElement;
    const centerLbl = el.querySelector('.donut-center-lbl') as HTMLElement;
    const slices = el.querySelectorAll('.donut-slice') as NodeListOf<SVGCircleElement>;
    const legItems = el.querySelectorAll('.donut-item') as NodeListOf<HTMLElement>;
    const legendEl = el.querySelector('.donut-legend') as HTMLElement | null;

    const setFocus = (val: string, p: string, lbl: string) => {
      if (centerVal) centerVal.textContent = p;
      if (centerLbl) centerLbl.textContent = `${lbl} · ${val}`;
    };
    const resetFocus = () => {
      if (centerVal) centerVal.textContent = fmt(total);
      if (centerLbl) centerLbl.textContent = '总计';
      slices.forEach((s) => {
        s.style.opacity = '1';
        s.style.strokeWidth = '22';
      });
      legItems.forEach((it) => (it.style.background = 'transparent'));
    };

    slices.forEach((s) => {
      s.addEventListener('mouseenter', () => {
        slices.forEach((o) => {
          o.style.opacity = o === s ? '1' : '0.4';
          o.style.strokeWidth = o === s ? '26' : '22';
        });
        legItems.forEach((it) => (it.style.background = it.dataset.idx === s.dataset.idx ? 'color-mix(in srgb,var(--p) 85%,var(--a))' : 'transparent'));
        setFocus(s.dataset.val || '', s.dataset.pct || '', s.dataset.lbl || '');
      });
      s.addEventListener('pointerleave', resetFocus);
    });

    legItems.forEach((it) => {
      it.addEventListener('mouseenter', () => {
        const idx = it.dataset.idx;
        slices.forEach((s) => {
          s.style.opacity = s.dataset.idx === idx ? '1' : '0.4';
          s.style.strokeWidth = s.dataset.idx === idx ? '26' : '22';
        });
        legItems.forEach((other) => {
          other.style.background = other === it ? 'color-mix(in srgb,var(--p) 85%,var(--a))' : 'transparent';
        });
        setFocus(it.dataset.val || '', it.dataset.pct || '', it.dataset.lbl || '');
      });
    });

    if (legendEl) {
      legendEl.addEventListener('pointerleave', () => {
        slices.forEach((s) => (s.style.strokeWidth = '22'));
        resetFocus();
      });
    }
  }


  private rankedTable(
    targetId: string,
    items: CountItem[],
    valLabel = '数量',
    labelFormatter?: (name: string) => string,
  ): void {
    const el = document.getElementById(targetId);
    if (!el) return;
    el.className = '';
    const a = items || [];
    if (a.length === 0) {
      el.innerHTML = '<div style="color:var(--m);padding:14px 0;text-align:center;font-size:12px">暂无数据</div>';
      return;
    }
    const total = a.reduce((s, x) => s + Number(x.count || 0), 0) || 1;
    const max = Math.max(...a.map((x) => Number(x.count || 0)), 1);
    const rowsHtml = a
      .map((x, idx) => {
        const rank = idx + 1;
        const badgeCls = rank === 1 ? 'top1' : rank === 2 ? 'top2' : rank === 3 ? 'top3' : '';
        const c = getBrandColor(x.name);
        const lbl = labelFormatter ? labelFormatter(x.name) : formatHumanLabel(x.name);
        const count = Number(x.count || 0);
        const p = (count / total * 100).toFixed(1) + '%';
        const trackW = Math.max(2, Math.round((count / max) * 100));
        return `
          <tr data-name="${esc(x.name)}">
            <td style="width:36px;text-align:center"><span class="rank-badge ${badgeCls}">#${rank}</span></td>
            <td><div style="display:flex;align-items:center;gap:6px"><span class="b-dot" style="background:${c}"></span><span style="font-weight:600;color:var(--t)">${esc(lbl)}</span><span class="muted" style="font-size:10.5px;font-family:var(--mono)">${esc(x.name)}</span></div></td>
            <td style="width:130px"><div style="display:flex;align-items:center;gap:6px"><div class="track" style="flex:1;height:6px"><div class="fill" style="width:${trackW}%;background:${c}"></div></div><span class="muted" style="font-size:10.5px;font-family:var(--mono);min-width:38px;text-align:right">${p}</span></div></td>
            <td style="width:90px;text-align:right;font-family:var(--mono);font-weight:700">${fmt(count)}</td>
          </tr>
        `;
      })
      .join('');
    el.innerHTML = `
      <div class="ranked-table-wrap"><table class="ranked-table">
        <thead><tr><th style="width:36px;text-align:center">#</th><th>对象名称</th><th style="width:130px">占比分布</th><th style="width:90px;text-align:right">${esc(valLabel)}</th></tr></thead>
        <tbody>${rowsHtml}</tbody>
      </table></div>
    `;
  }

  private renderComponent(key: string): void {
    if (!this.currentSlice) return;
    const b = this.currentSlice.breakdowns;
    const env = this.currentSlice.webEnvironment;
    const d = this.currentSlice.distributions;
    const geo = this.currentSlice.requestGeo;

    if (key === 'trend') {
      this.drawCanvasChart();
    } else if (key === 'webTrend') {
      this.drawWebTrendChart();
    } else if (key === 'platform') {
      if (this.chartViews['platform'] === 'donut') this.donutChart('platformBars', d.platforms);
      else this.renderBars('platformBars', d.platforms);
    } else if (key === 'client') {
      if (this.chartViews['client'] === 'donut') this.donutChart('clientBars', d.clients);
      else this.renderBars('clientBars', d.clients);
    } else if (key === 'country') {
      if (this.chartViews['country'] === 'table') this.rankedTable('countryBars', geo.countries, '解析请求数', formatCountry);
      else this.renderBars('countryBars', geo.countries, undefined, undefined, formatCountry);
    } else if (key === 'region') {
      if (this.chartViews['region'] === 'table') this.rankedTable('regionBars', geo.regions, '解析请求数', formatRegion);
      else this.renderBars('regionBars', geo.regions, undefined, undefined, formatRegion);
    } else if (key === 'device') {
      if (this.chartViews['device'] === 'donut') this.donutChart('deviceBars', env.devices, undefined, undefined, formatDeviceLabel);
      else this.renderBars('deviceBars', env.devices, undefined, undefined, formatDeviceLabel);
    } else if (key === 'latency') {
      if (this.chartViews['latency'] === 'donut') this.donutChart('latencyBars', b['latency_bucket'] || []);
      else this.renderBars('latencyBars', b['latency_bucket'] || []);
    } else if (key === 'exportFormat') {
      if (this.chartViews['exportFormat'] === 'donut') this.donutChart('exportFormatBars', b['export_format'] || []);
      else this.renderBars('exportFormatBars', b['export_format'] || []);
    } else if (key === 'clipboard') {
      if (this.chartViews['clipboard'] === 'donut') this.donutChart('clipboardModeBars', b['clipboard_mode'] || []);
      else this.renderBars('clipboardModeBars', b['clipboard_mode'] || []);
    } else if (key === 'requestedType') {
      if (this.chartViews['requestedType'] === 'donut') this.donutChart('requestedTypeBars', b['requested_type'] || []);
      else this.renderBars('requestedTypeBars', b['requested_type'] || []);
    } else if (key === 'webCountry' || key === 'webRegion') {
      this.renderWebGeo(key);
    }
  }

  private renderWebGeo(key: 'webCountry' | 'webRegion'): void {
    const slice = this.currentSlice!;
    const isCountry = key === 'webCountry';
    const data = isCountry ? slice.webGeo.countries : slice.webGeo.regions;
    const geoFormat = isCountry ? formatCountry : formatRegion;
    const id = key + 'Bars';
    const single = slice.filters.from === slice.filters.to;
    if (this.chartViews[key] === 'table') this.rankedTable(id, data, single ? '当日访客 (UV)' : '日去重访客累计人次', geoFormat);
    else this.renderBars(id, data, undefined, undefined, geoFormat);
    if (!isCountry) return;
    const china = document.querySelector<HTMLElement>('#webCountryBars [data-name="CN"]');
    if (!china) return;
    china.style.cursor = 'pointer';
    china.title = '点击查看中国各省级地区';
    china.tabIndex = 0;
    china.onclick = () => document.getElementById('geoTabRegionBtn')?.click();
    china.onkeydown = (event) => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); china.click(); }
    };
  }

  private updatePendingBadge(pending: number): void {
    const badge = document.getElementById('navPendingBadge');
    if (!badge) return;
    badge.style.display = pending > 0 ? 'inline-block' : 'none';
    badge.textContent = fmt(pending);
  }

  private renderOverviewTab(): void {
    if (!this.currentSlice) return;
    const ov = this.currentSlice.overview;
    const dq = this.currentSlice.dataQuality;
    const prev = this.comparePeriods && this.currentSlice.comparison ? this.currentSlice.previousOverview : undefined;
    const currentWeb = webTraffic(this.currentSlice);
    const previousWeb = prev && this.currentSlice.previousWebTimeseries?.length ? this.currentSlice.previousWebOverview : undefined;
    const isSingle = this.currentSlice.filters.from === this.currentSlice.filters.to;
    const showWeb = !this.currentSlice.filters.channel || this.currentSlice.filters.channel === 'web';
    const validRate = ov.resolve_request > 0 && ov.playlist_success + ov.user_success <= ov.resolve_request;

    // 1. Action Alerts Banner
    const alertsEl = document.getElementById('overviewAlerts');
    if (alertsEl) {
      const alertItems: string[] = [];
      if (ov.pending_feedback > 0) {
        alertItems.push(`
          <div class="card" style="display:flex;align-items:center;justify-content:space-between;padding:10px 14px;background:color-mix(in srgb,var(--r) 10%,var(--p));border:1px solid var(--r);border-radius:6px">
            <div style="display:flex;align-items:center;gap:8px">
              <span style="font-size:16px">🐛</span>
              <span><strong>待审歌单待处理:</strong> 发现 <strong>${ov.pending_feedback}</strong> 条用户上报失败歌单，需排查修复。</span>
            </div>
            <button class="ghost btn-sm" data-action-jump="feedback" style="cursor:pointer;color:var(--r);font-weight:600">前往排查处理 ▶</button>
          </div>
        `);
      }
      if (dq.status === 'error') {
        const badCount = dq.checks.filter((c) => !c.skipped && !c.ok).length;
        alertItems.push(`
          <div class="card" style="display:flex;align-items:center;justify-content:space-between;padding:10px 14px;background:color-mix(in srgb,var(--w) 12%,var(--p));border:1px solid var(--w);border-radius:6px">
            <div style="display:flex;align-items:center;gap:8px">
              <span style="font-size:16px">🚨</span>
              <span><strong>数据守恒告警:</strong> 发现 <strong>${badCount}</strong> 项守恒校验未通过，数据可能存在断层或双重统计。</span>
            </div>
            <button class="ghost btn-sm" data-action-expand-dq="true" style="cursor:pointer;color:var(--w);font-weight:600">展开核验详情 ▼</button>
          </div>
        `);
      }
      if (validRate && ov.success_rate < 80) {
        alertItems.push(`
          <div class="card" style="display:flex;align-items:center;justify-content:space-between;padding:10px 14px;background:color-mix(in srgb,var(--w) 10%,var(--p));border:1px solid var(--w);border-radius:6px">
            <div style="display:flex;align-items:center;gap:8px">
              <span style="font-size:16px">⚠️</span>
              <span><strong>解析成功率偏低:</strong> 当前成功率仅 <strong>${pct(ov.success_rate)}</strong>，低于 80% 预警阈值。</span>
            </div>
            <button class="ghost btn-sm" data-action-jump="reliability" style="cursor:pointer;color:var(--w);font-weight:600">查看失败链路 ▶</button>
          </div>
        `);
      }
      alertsEl.innerHTML = alertItems.join('');
      alertsEl.style.display = alertItems.length > 0 ? 'flex' : 'none';
      alertsEl.style.flexDirection = 'column';
      alertsEl.style.gap = '8px';

      alertsEl.querySelectorAll('[data-action-jump]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const target = (btn as HTMLElement).dataset.actionJump;
          if (target && isPage(target)) {
            if (target === 'feedback') {
              this.setPreset('all', false);
              this.currentFbStatus = 'pending';
              this.currentFbErrorCode = '';
            }
            this.switchPage(target);
          }
        });
      });
      alertsEl.querySelectorAll('[data-action-expand-dq]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const details = document.getElementById('qualityDetails') as HTMLDetailsElement | null;
          if (details) details.open = true;
        });
      });
    }

    // 2. Actionable KPIs with Period Comparison Deltas
    const calcDelta = (curr: number, prevVal: number | undefined, isRate = false): { text: string; color: string } => {
      if (prevVal === undefined || prevVal === null) return { text: '—', color: 'var(--m)' };
      const diff = curr - prevVal;
      if (diff === 0) return { text: '— 持平', color: 'var(--m)' };
      const sign = diff > 0 ? '+' : '';
      if (isRate) {
        const text = `${sign}${diff.toFixed(1)} 个百分点`;
        return { text, color: diff > 0 ? 'var(--g)' : 'var(--r)' };
      }
      const pctVal = prevVal > 0 ? ((diff / prevVal) * 100).toFixed(1) + '%' : null;
      const text = pctVal ? `${sign}${pctVal} vs 上期` : `${sign}${diff} vs 上期`;
      return { text, color: diff > 0 ? 'var(--g)' : 'var(--r)' };
    };

    const reqDelta = calcDelta(ov.resolve_request, prev?.resolve_request);
    const succRateDelta = validRate && prev?.resolve_request ? calcDelta(ov.success_rate, prev.success_rate, true) : { text: '—', color: 'var(--m)' };
    const exportTotal = ov.export + ov.clipboard;
    const prevExportTotal = prev ? prev.export + prev.clipboard : undefined;
    const exportDelta = calcDelta(exportTotal, prevExportTotal);
    const uvDelta = calcDelta(currentWeb.visitor_unique, showWeb ? previousWeb?.visitor_unique : undefined);
    const rateLimitDelta = calcDelta(ov.rate_limited, prev?.rate_limited);

    const kpiItems = [
      {
        label: '解析请求总量',
        val: fmt(ov.resolve_request),
        sub: '歌单解析总请求',
        delta: reqDelta.text,
        deltaColor: reqDelta.color,
        color: 'var(--t)',
        jump: 'usage',
        actionHint: '使用偏好 →',
      },
      {
        label: '端到端成功率',
        val: validRate ? pct(ov.success_rate) : '—',
        sub: `失败 ${fmt(ov.resolve_failure)} 次`,
        delta: succRateDelta.text,
        deltaColor: succRateDelta.color,
        color: ov.success_rate >= 80 ? 'var(--g)' : 'var(--w)',
        jump: 'reliability',
        actionHint: '排查异常 →',
      },
      {
        label: '导出与快速复制',
        val: fmt(exportTotal),
        sub: `${fmt(ov.export)} 导出 · ${fmt(ov.clipboard)} 剪贴`,
        delta: exportDelta.text,
        deltaColor: exportDelta.color,
        color: 'var(--a)',
        jump: 'usage',
        actionHint: '格式偏好 →',
      },
      {
        label: isSingle ? '官网当日访客 (UV)' : '官网访客人次',
        val: showWeb ? fmt(currentWeb.visitor_unique) : '—',
        sub: showWeb ? `${fmt(currentWeb.page_view)} 浏览量 (PV)` : '当前未选官网渠道',
        delta: uvDelta.text,
        deltaColor: uvDelta.color,
        color: 'var(--a)',
        jump: 'web',
        actionHint: '官网流量 →',
      },
      {
        label: '待排查歌单反馈',
        val: fmt(ov.pending_feedback),
        sub: ov.pending_feedback > 0 ? '当前积压，不限所选日期' : '暂无待处理',
        delta: '',
        deltaColor: ov.pending_feedback > 0 ? 'var(--r)' : 'var(--g)',
        color: ov.pending_feedback > 0 ? 'var(--r)' : 'var(--g)',
        jump: 'feedback',
        actionHint: '处理工作台 →',
      },
      {
        label: '429 限流次数',
        val: fmt(ov.rate_limited),
        sub: ov.rate_limited > 0 ? '触发 429 频控' : '未触发限流',
        delta: rateLimitDelta.text,
        deltaColor: ov.rate_limited > (prev?.rate_limited || 0) ? 'var(--w)' : 'var(--g)',
        color: ov.rate_limited > 0 ? 'var(--w)' : 'var(--t)',
        jump: 'security',
        actionHint: '风控日志 →',
      },
    ];

    const kpiEl = document.getElementById('overviewKpis');
    if (kpiEl) {
      kpiEl.innerHTML = kpiItems
        .map(
          (k) => `
          <div class="card kpi-card" data-jump="${k.jump}" style="cursor:pointer;transition:transform 0.15s, border-color 0.15s" title="点击进入 ${k.jump} 详情">
            <div style="display:flex;justify-content:space-between;align-items:center">
              <div class="kpi-label">${esc(k.label)}</div>
              <div style="font-size:11px;font-weight:600;color:${k.deltaColor}">${esc(k.delta)}</div>
            </div>
            <div class="kpi-val" style="color:${k.color}">${esc(k.val)}</div>
            <div style="display:flex;justify-content:space-between;align-items:center;font-size:11px">
              <span class="kpi-sub">${esc(k.sub)}</span>
              <span style="color:var(--t);font-size:10px">${esc(k.actionHint)}</span>
            </div>
          </div>
        `,
        )
        .join('');

      kpiEl.querySelectorAll('.kpi-card[data-jump]').forEach((el) => {
        el.addEventListener('click', () => {
          const target = (el as HTMLElement).dataset.jump;
          if (target && isPage(target)) this.switchPage(target);
        });
      });
    }

    // Multi-view charts
    this.renderComponent('platform');
    this.renderComponent('client');
    this.renderComponent('country');
    this.renderComponent('region');

    // 3. Compact Data Quality Summary & Collapsible Details
    const qSumEl = document.getElementById('qualitySummary');
    const qDetails = document.getElementById('qualityDetails') as HTMLDetailsElement | null;
    const isHealthy = dq.status === 'healthy';
    if (qSumEl) {
      if (isHealthy) {
        qSumEl.innerHTML = `
          <div style="padding:10px 12px;background:color-mix(in srgb,var(--g) 8%,var(--p));border:1px solid color-mix(in srgb,var(--g) 25%,transparent);border-radius:6px;font-size:12px;color:var(--g);display:flex;align-items:center;gap:8px">
            <span style="font-size:16px">✅</span>
            <span>${dq.checks.filter((c) => !c.skipped && c.ok).length} 项核验通过 · ${dq.checks.filter((c) => c.skipped).length} 项按口径跳过</span>
          </div>
        `;
        if (qDetails) qDetails.open = false;
      } else {
        const badCount = dq.checks.filter((c) => !c.skipped && !c.ok).length;
        qSumEl.innerHTML = `
          <div style="padding:10px 12px;background:color-mix(in srgb,var(--r) 10%,var(--p));border:1px solid var(--r);border-radius:6px;font-size:12px;color:var(--r);display:flex;align-items:center;gap:8px">
            <span style="font-size:16px">⚠️</span>
            <span>发现 <strong>${badCount}</strong> 项守恒异常，已自动展开下方校验明细</span>
          </div>
        `;
        if (qDetails) qDetails.open = true;
      }
    }

    const qEl = document.getElementById('qualityChecks');
    if (qEl) {
      qEl.innerHTML = dq.checks
        .map(
          (c) => `
          <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px solid var(--l);font-size:12px">
            <div>
              <span style="font-weight:600;font-family:var(--mono)">${esc(c.id)}</span>
              <div class="muted" style="font-size:11px">${esc(c.note)}</div>
            </div>
            <span class="badge ${c.ok ? 'resolved' : 'pending'}" style="font-size:11px">${c.skipped ? '— SKIPPED' : c.ok ? '✔ PASSED' : '✖ MISMATCH'}</span>
          </div>
        `,
        )
        .join('');
    }
  }

  private drawCanvasChart(): void {
    if (!this.currentSlice) return;
    const canvas = document.getElementById('trendCanvas') as HTMLCanvasElement;
    if (!canvas) return;

    const data =
      this.currentSlice.hourlyTimeseries.length > 0
        ? this.currentSlice.hourlyTimeseries
        : this.currentSlice.timeseries;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);

    const w = rect.width;
    const h = rect.height;
    ctx.clearRect(0, 0, w, h);

    if (data.length === 0) {
      ctx.fillStyle = '#94a3b8';
      ctx.font = '12px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText('当前时间范围无趋势数据', w / 2, h / 2);
      return;
    }

    const padLeft = 40;
    const padRight = 20;
    const padTop = 20;
    const padBottom = 30;

    const isBarView = this.chartViews['trend'] === 'bar';
    let maxVal = 1;
    for (const d of data) {
      const ok = Number(d.playlist_success || 0) + Number(d.user_success || 0);
      const fail = Number(d.resolve_failure || 0);
      const ref = Math.max(ok, fail);
      if (ref > maxVal) maxVal = ref;
    }
    maxVal = Math.ceil(maxVal * 1.15);

    const plotW = w - padLeft - padRight;
    const plotH = h - padTop - padBottom;
    const halfH = plotH / 2;
    const yBase = padTop + halfH;

    const getX = (i: number) => {
      if (data.length <= 1) return padLeft + plotW / 2;
      return padLeft + (plotW / (data.length - 1)) * i;
    };
    const getY = (val: number) => padTop + plotH - (val / maxVal) * plotH;

    if (isBarView) {
      // Draw grid lines: 2 dashed levels above baseline, 1 solid baseline, 2 dashed levels below baseline
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.6)';
      ctx.lineWidth = 1;
      ctx.fillStyle = '#94a3b8';
      ctx.font = '10px monospace';
      ctx.textAlign = 'right';

      ctx.setLineDash([3, 3]);
      const levels = [
        { y: padTop, label: String(maxVal) },
        { y: padTop + halfH / 2, label: String(Math.round(maxVal / 2)) },
        { y: yBase + halfH / 2, label: String(Math.round(maxVal / 2)) },
        { y: padTop + plotH, label: String(maxVal) },
      ];
      levels.forEach((l) => {
        ctx.beginPath();
        ctx.moveTo(padLeft, l.y);
        ctx.lineTo(w - padRight, l.y);
        ctx.stroke();
        ctx.fillText(l.label, padLeft - 6, l.y + 3);
      });
      ctx.setLineDash([]);

      // Central baseline
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.75)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(padLeft, yBase);
      ctx.lineTo(w - padRight, yBase);
      ctx.stroke();
      ctx.fillText('0', padLeft - 6, yBase + 3);

      const stepX = plotW / Math.max(1, data.length);
      const barW = Math.max(4, Math.min(22, stepX * 0.65));
      data.forEach((d, i) => {
        const ok = Number(d.playlist_success || 0) + Number(d.user_success || 0);
        const fail = Number(d.resolve_failure || 0);
        const cx = getX(i);
        const x0 = cx - barW / 2;
        const okH = (ok / maxVal) * halfH;
        const failH = (fail / maxVal) * halfH;

        // Success: green bar extends UP from yBase
        if (okH > 0) {
          ctx.fillStyle = '#10b981';
          ctx.fillRect(x0, yBase - okH, barW, okH);
        }
        // Failure: red bar extends DOWN from yBase
        if (failH > 0) {
          ctx.fillStyle = '#ef4444';
          ctx.fillRect(x0, yBase, barW, failH);
        }

        if (this.activeTrendIdx === i) {
          ctx.strokeStyle = '#3b82f6';
          ctx.lineWidth = 1.5;
          const boxTop = okH > 0 ? yBase - okH : yBase;
          const boxHeight = (okH > 0 ? okH : 0) + (failH > 0 ? failH : 0);
          ctx.strokeRect(x0 - 2, boxTop - 2, barW + 4, Math.max(4, boxHeight + 4));
        }
      });
    } else {
      // Draw grid lines
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.6)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i <= 4; i++) {
        const y = padTop + (plotH / 4) * i;
        ctx.moveTo(padLeft, y);
        ctx.lineTo(w - padRight, y);

        ctx.fillStyle = '#94a3b8';
        ctx.font = '10px monospace';
        ctx.textAlign = 'right';
        const labelVal = Math.round(maxVal * (1 - i / 4));
        ctx.fillText(String(labelVal), padLeft - 6, y + 3);
      }
      ctx.stroke();

      // Draw Success Line
      ctx.strokeStyle = '#10b981';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      data.forEach((d, i) => {
        const ok = Number(d.playlist_success || 0) + Number(d.user_success || 0);
        const x = getX(i);
        const y = getY(ok);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();

      // Draw Failure Line
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      data.forEach((d, i) => {
        const fail = Number(d.resolve_failure || 0);
        const x = getX(i);
        const y = getY(fail);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();

      if (this.activeTrendIdx >= 0 && this.activeTrendIdx < data.length) {
        const snapX = getX(this.activeTrendIdx);
        ctx.strokeStyle = '#3b82f6';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(snapX, padTop);
        ctx.lineTo(snapX, padTop + plotH);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // Draw X-axis labels
    ctx.fillStyle = '#94a3b8';
    ctx.font = '10px system-ui';
    ctx.textAlign = 'center';
    const step = Math.ceil(data.length / 8);
    data.forEach((d, i) => {
      if (i % step === 0 || i === data.length - 1) {
        const x = getX(i);
        const label = d.hour !== undefined ? `${d.hour}:00` : String(d.date || '').slice(5);
        ctx.fillText(label, x, h - 8);
      }
    });
  }

  private drawWebTrendChart(): void {
    if (!this.currentSlice) return;
    const canvas = document.getElementById('webTrendCanvas') as HTMLCanvasElement | null;
    if (!canvas) return;

    const isSingleDay = this.currentSlice.filters.from === this.currentSlice.filters.to;
    const hourly = this.currentSlice.webHourlyTimeseries || [];
    const data = isSingleDay && hourly.length ? hourly : (this.currentSlice.webTimeseries || []);
    const prevData = this.currentSlice.comparison && !hourly.length
      ? (this.currentSlice.previousWebTimeseries || []) : [];

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);

    const w = rect.width;
    const h = rect.height;
    ctx.clearRect(0, 0, w, h);

    if (data.length === 0) {
      ctx.fillStyle = '#94a3b8';
      ctx.font = '12px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText('当前时间范围无官网流量趋势数据', w / 2, h / 2);
      return;
    }

    const padLeft = 45;
    const padRight = 20;
    const padTop = 20;
    const padBottom = 30;
    const plotW = w - padLeft - padRight;
    const plotH = h - padTop - padBottom;

    let maxVal = 1;
    for (const d of data) {
      const pv = Number(d.page_view || 0);
      const uv = Number(d.visitor_unique || 0);
      if (pv > maxVal) maxVal = pv;
      if (uv > maxVal) maxVal = uv;
    }
    if (this.webCompareMode && prevData) {
      for (const d of prevData) {
        const pv = Number(d.page_view || 0);
        const uv = Number(d.visitor_unique || 0);
        if (pv > maxVal) maxVal = pv;
        if (uv > maxVal) maxVal = uv;
      }
    }
    maxVal = Math.ceil(maxVal * 1.15);

    const getX = (i: number, len = data.length) => {
      if (len <= 1) return padLeft + plotW / 2;
      return padLeft + (plotW / (len - 1)) * i;
    };
    const getY = (val: number) => padTop + plotH - (val / maxVal) * plotH;

    // Grid lines
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.6)';
    ctx.lineWidth = 1;
    ctx.fillStyle = '#94a3b8';
    ctx.font = '10px monospace';
    ctx.textAlign = 'right';

    for (let i = 0; i <= 4; i++) {
      const y = padTop + (plotH / 4) * i;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(w - padRight, y);
      ctx.stroke();

      const labelVal = Math.round(maxVal * (1 - i / 4));
      ctx.fillText(String(labelVal), padLeft - 6, y + 3);
    }

    const isBar = this.chartViews['webTrend'] === 'bar';

    if (isBar) {
      const stepX = plotW / Math.max(1, data.length);
      const barW = Math.max(2, Math.min(14, stepX * 0.38));
      data.forEach((d, i) => {
        const pv = Number(d.page_view || 0);
        const uv = Number(d.visitor_unique || 0);
        const cx = getX(i);
        const pvH = (pv / maxVal) * plotH;
        const uvH = (uv / maxVal) * plotH;

        // PV bar (blue)
        ctx.fillStyle = '#206bc4';
        ctx.fillRect(cx - barW - 1, padTop + plotH - pvH, barW, pvH);

        // UV bar (green)
        ctx.fillStyle = '#10b981';
        ctx.fillRect(cx + 1, padTop + plotH - uvH, barW, uvH);

        if (this.activeWebTrendIdx === i) {
          ctx.strokeStyle = '#3b82f6';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(cx - barW - 3, padTop, barW * 2 + 6, plotH);
        }
      });
    } else {
      // Line view
      if (this.webCompareMode && prevData.length > 0) {
        ctx.setLineDash([4, 4]);

        // Previous PV
        ctx.strokeStyle = 'rgba(32, 107, 196, 0.4)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        prevData.forEach((d, i) => {
          const val = Number(d.page_view || 0);
          const x = getX(i, prevData.length);
          const y = getY(val);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();

        // Previous UV
        ctx.strokeStyle = 'rgba(16, 185, 129, 0.4)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        prevData.forEach((d, i) => {
          const val = Number(d.visitor_unique || 0);
          const x = getX(i, prevData.length);
          const y = getY(val);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();

        ctx.setLineDash([]);
      }

      // Current PV Line (Blue)
      ctx.strokeStyle = '#206bc4';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      data.forEach((d, i) => {
        const val = Number(d.page_view || 0);
        const x = getX(i);
        const y = getY(val);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();

      // Current UV Line (Green)
      ctx.strokeStyle = '#10b981';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      data.forEach((d, i) => {
        const val = Number(d.visitor_unique || 0);
        const x = getX(i);
        const y = getY(val);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();

      // Active Hover crosshair
      if (this.activeWebTrendIdx >= 0 && this.activeWebTrendIdx < data.length) {
        const snapX = getX(this.activeWebTrendIdx);
        ctx.strokeStyle = '#3b82f6';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(snapX, padTop);
        ctx.lineTo(snapX, padTop + plotH);
        ctx.stroke();
        ctx.setLineDash([]);

        const d = data[this.activeWebTrendIdx];
        const pvY = getY(Number(d.page_view || 0));
        const uvY = getY(Number(d.visitor_unique || 0));

        ctx.fillStyle = '#206bc4';
        ctx.beginPath();
        ctx.arc(snapX, pvY, 4, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#10b981';
        ctx.beginPath();
        ctx.arc(snapX, uvY, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // X-axis labels
    ctx.fillStyle = '#94a3b8';
    ctx.font = '10px system-ui';
    ctx.textAlign = 'center';
    const step = Math.max(1, Math.ceil(data.length / (isSingleDay ? 8 : 7)));
    data.forEach((d, i) => {
      if (i % step === 0 || i === data.length - 1) {
        const x = getX(i);
        const label = d.hour !== undefined ? `${d.hour}:00` : String(d.date || '').slice(5);
        ctx.fillText(label, x, h - 8);
      }
    });
  }

  private renderWebTab(): void {
    if (!this.currentSlice) return;
    const slice = this.currentSlice;
    const referrers = slice.webReferrers;
    const prevWeb = this.comparePeriods && slice.comparison && slice.previousWebTimeseries?.length ? slice.previousWebOverview : undefined;
    const isSingleDay = slice.filters.from === slice.filters.to;
    const { page_view: pv, visitor_unique: uv } = webTraffic(slice);
    const depth = uv > 0 ? (pv / uv).toFixed(1) : '—';

    const calcDelta = (curr: number, prevVal: number | undefined): { text: string; color: string } => {
      if (prevVal === undefined || prevVal === null) return { text: '—', color: 'var(--m)' };
      const diff = curr - prevVal;
      if (diff === 0) return { text: '— 持平', color: 'var(--m)' };
      const sign = diff > 0 ? '+' : '';
      const pctVal = prevVal > 0 ? ((diff / prevVal) * 100).toFixed(1) + '%' : null;
      const text = pctVal ? `${sign}${pctVal} vs 上期` : `${sign}${diff} vs 上期`;
      return { text, color: diff > 0 ? 'var(--g)' : 'var(--r)' };
    };

    const pvDelta = calcDelta(pv, prevWeb?.page_view);
    const uvDelta = calcDelta(uv, prevWeb?.visitor_unique);
    const prevDepth = uv > 0 && prevWeb && prevWeb.visitor_unique > 0 ? (prevWeb.page_view / prevWeb.visitor_unique).toFixed(1) : undefined;
    const depthDelta = prevDepth !== undefined ? (Number(depth) - Number(prevDepth)).toFixed(1) : undefined;
    const depthDeltaText = depthDelta !== undefined ? `${Number(depthDelta) >= 0 ? '+' : ''}${depthDelta} vs 上期` : '—';
    const depthDeltaColor = depthDelta !== undefined && Number(depthDelta) !== 0 ? (Number(depthDelta) > 0 ? 'var(--g)' : 'var(--r)') : 'var(--m)';

    const uvLabel = isSingleDay ? '当日独立访客 (UV)' : '日去重访客累计人次';
    const uvSub = isSingleDay ? '官网当日去重访客' : '多日去重访客求和（跨日可能重复）';
    const depthLabel = isSingleDay ? '当日人均浏览深度' : '人均浏览深度 (PV / visitor-day)';
    const depthSub = isSingleDay ? '平均每位访客浏览量' : '平均每个 visitor-day 浏览量';

    const webCountries = slice.webGeo.countries;
    const webRegions = slice.webGeo.regions;
    const webEnv = slice.webEnvironment;

    const webKpiItems = [
      { label: '页面访问总量 (PV)', val: fmt(pv), sub: '官网页面浏览量', delta: pvDelta.text, deltaColor: pvDelta.color, color: 'var(--t)' },
      { label: uvLabel, val: fmt(uv), sub: uvSub, delta: uvDelta.text, deltaColor: uvDelta.color, color: 'var(--a)' },
      { label: depthLabel, val: depth, sub: depthSub, delta: depthDeltaText, deltaColor: depthDeltaColor, color: 'var(--g)' },
      { label: '访问来源种类', val: String(referrers.length), sub: 'Referrer 渠道', delta: '—', deltaColor: 'var(--m)', color: 'var(--t)' },
      { label: '覆盖国家分布', val: String(webCountries.length), sub: '全球访问国家', delta: '—', deltaColor: 'var(--m)', color: 'var(--t)' },
      { label: '覆盖省州地区', val: String(webRegions.length), sub: '全球省份/州级地域', delta: '—', deltaColor: 'var(--m)', color: 'var(--t)' },
    ];
    const webKpiEl = document.getElementById('webKpis');
    if (webKpiEl) {
      webKpiEl.innerHTML = webKpiItems
        .map(
          (k) => `
          <div class="card kpi-card">
            <div class="kpi-label">${esc(k.label)}</div>
            <div class="kpi-val" style="color:${k.color}">${esc(k.val)}</div>
            ${k.delta !== '—' ? `<div style="font-size:11px;font-weight:600;color:${k.deltaColor};margin-top:2px">${esc(k.delta)}</div>` : ''}
            <div class="kpi-sub">${esc(k.sub)}</div>
          </div>
        `,
        )
        .join('');
    }

    const cCountEl = document.getElementById('webCountryCount');
    if (cCountEl) cCountEl.textContent = String(webCountries.length);
    const rCountEl = document.getElementById('webRegionCount');
    if (rCountEl) rCountEl.textContent = String(webRegions.length);

    this.drawWebTrendChart();

    const webBrowsers = (webEnv.browsers || []).filter((x) => {
      const n = String(x.name || '').toLowerCase();
      return !n.startsWith('plugin:') && !['musicfree', 'bbplayer', 'anonymous_api', 'official_cli', 'internal'].includes(n);
    });

    this.renderBars('referrerBars', referrers, undefined, undefined, formatReferrerLabel);
    this.renderBars('browserBars', webBrowsers, undefined, undefined, formatBrowserLabel);
    if (this.chartViews['device'] === 'donut') this.donutChart('deviceBars', webEnv.devices, undefined, undefined, formatDeviceLabel);
    else this.renderBars('deviceBars', webEnv.devices, undefined, undefined, formatDeviceLabel);
    this.renderBars('osBars', webEnv.operatingSystems, undefined, undefined, formatOsLabel);

    this.renderWebGeo('webCountry');
    this.renderWebGeo('webRegion');
  }

  private renderUsageTab(): void {
    if (!this.currentSlice) return;
    const ov = this.currentSlice.overview;
    const b = this.currentSlice.breakdowns;
    const d = this.currentSlice.distributions;

    const conversionRate = ov.resolve_request > 0
      ? ((ov.export + ov.clipboard) / ov.resolve_request * 100).toFixed(1) + '%'
      : '—';

    const usageKpiItems = [
      { label: '解析请求总量', val: fmt(ov.resolve_request), sub: '歌曲/歌单解析调用', color: 'var(--t)' },
      { label: '本地文件导出', val: fmt(ov.export), sub: 'XLSX/CSV/TXT/JSON等', color: 'var(--a)' },
      { label: '剪贴板快捷复制', val: fmt(ov.clipboard), sub: '一键文本复制', color: 'var(--a)' },
      { label: '迁移跳转调用', val: fmt(ov.migration_handoff), sub: '仅计唤起或交接', color: 'var(--g)' },
      { label: '处理曲目总量', val: fmt(ov.tracks_processed), sub: '成功解析总曲目', color: 'var(--t)' },
      { label: '导出与复制动作比', val: conversionRate, sub: '动作 / 请求，可多次操作', color: 'var(--g)' },
    ];

    const kpiEl = document.getElementById('usageKpis');
    if (kpiEl) {
      kpiEl.innerHTML = usageKpiItems
        .map(
          (k) => `
          <div class="card kpi-card">
            <div class="kpi-label">${esc(k.label)}</div>
            <div class="kpi-val" style="color:${k.color}">${esc(k.val)}</div>
            <div class="kpi-sub">${esc(k.sub)}</div>
          </div>
        `,
        )
        .join('');
    }

    this.renderBars('usagePlatformBars', d.platforms);
    this.renderComponent('requestedType');
    this.renderBars('exportSizeBars', b['export_playlist_size'] || []);
    this.renderComponent('exportFormat');
    this.renderComponent('clipboard');
    this.renderBars('usageMigrationBars', b['migration_destination'] || []);
  }

  private renderReliabilityTab(): void {
    if (!this.currentSlice) return;
    const b = this.currentSlice.breakdowns;
    const ov = this.currentSlice.overview;

    const latencyBuckets = b['latency_bucket'] || [];
    let totalLatency = 0;
    let slowLatency = 0;
    for (const item of latencyBuckets) {
      totalLatency += item.count;
      if (item.name === '3-5s' || item.name === '5s+') {
        slowLatency += item.count;
      }
    }
    const slowPct = totalLatency > 0 ? ((slowLatency / totalLatency) * 100).toFixed(1) + '%' : '—';
    const topFailure = b['failure_code']?.[0]?.name || '无';

    const relKpiItems = [
      { label: '解析请求总量', val: fmt(ov.resolve_request), sub: '总解析调用', color: 'var(--t)' },
      { label: '端到端成功率', val: ov.resolve_request && ov.playlist_success + ov.user_success <= ov.resolve_request ? pct(ov.success_rate) : '—', sub: '成功请求占比', color: ov.success_rate >= 80 ? 'var(--g)' : 'var(--w)' },
      { label: '解析失败量', val: fmt(ov.resolve_failure), sub: '最终未成功解析', color: ov.resolve_failure > 0 ? 'var(--r)' : 'var(--g)' },
      { label: '慢请求占比 (≥3s)', val: slowPct, sub: '高耗时延迟请求比例', color: slowLatency > 0 ? 'var(--w)' : 'var(--g)' },
      { label: '最频发错误', val: formatHumanLabel(topFailure), sub: '主要异常错误码', color: 'var(--m)' },
      { label: '429 限流次数', val: fmt(ov.rate_limited), sub: 'HTTP 429 限流保护', color: ov.rate_limited > 0 ? 'var(--w)' : 'var(--t)' },
    ];
    const relKpiEl = document.getElementById('reliabilityKpis');
    if (relKpiEl) {
      relKpiEl.innerHTML = relKpiItems
        .map(
          (k) => `
          <div class="card kpi-card">
            <div class="kpi-label">${esc(k.label)}</div>
            <div class="kpi-val" style="color:${k.color}">${esc(k.val)}</div>
            <div class="kpi-sub">${esc(k.sub)}</div>
          </div>
        `,
        )
        .join('');
    }

    this.renderBars('failureCodeBars', b['failure_code'] || []);
    this.renderBars('failureReasonBars', b['failure_reason'] || []);
    this.renderBars('failureStageBars', b['failure_stage'] || []);
    this.renderComponent('latency');
    this.renderBars('providerBars', b['provider_failure_path'] || []);
    this.renderBars('endpointBars', b['endpoint'] || []);
  }

  private renderIntegrationsTab(): void {
    if (!this.currentSlice) return;
    const b = this.currentSlice.breakdowns;
    const ov = this.currentSlice.overview;
    const clients = this.currentSlice.integrationClients || [];
    const clientKey = (client: (typeof clients)[number]) => JSON.stringify([client.clientId, client.channel]);
    const canCompare = this.comparePeriods && Boolean(this.currentSlice.comparison);

    // 1. KPI cards
    const pluginReq = clients.filter((c) => c.channel === 'plugin').reduce((acc, c) => acc + c.requests, 0);
    const apiReq = clients.filter((c) => c.channel === 'api').reduce((acc, c) => acc + c.requests, 0);
    const migrationCount = ov.migration_handoff || (b['migration_destination'] || []).reduce((acc, c) => acc + c.count, 0);

    const intKpiItems = [
      { label: '活跃接入端类别', val: String(clients.length), sub: '调用过解析的 Client', color: 'var(--t)' },
      { label: '插件生态请求', val: fmt(pluginReq), sub: 'MusicFree 等播放器插件', color: '#8b5cf6' },
      { label: 'API 开放调用', val: fmt(apiReq), sub: '开发与开放接口调用', color: 'var(--a)' },
      { label: '跨端迁移跳转', val: fmt(migrationCount), sub: '唤起第三方播放器', color: 'var(--g)' },
    ];
    const kpiEl = document.getElementById('integrationKpis');
    if (kpiEl) {
      kpiEl.innerHTML = intKpiItems
        .map(
          (k) => `
          <div class="card kpi-card">
            <div class="kpi-label">${esc(k.label)}</div>
            <div class="kpi-val" style="color:${k.color}">${esc(k.val)}</div>
            <div class="kpi-sub">${esc(k.sub)}</div>
          </div>
        `,
        )
        .join('');
    }

    // 2. Count badge
    const badgeEl = document.getElementById('clientTableCountBadge');
    if (badgeEl) badgeEl.textContent = `共 ${clients.length} 个接入端`;

    // 3. Dynamic Client Table
    const tbody = document.getElementById('integrationClientRows');
    if (tbody) {
      if (clients.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:24px;color:var(--m)">暂无客户端接入调用记录</td></tr>';
      } else {
        // Ensure selected client is valid
        if (!this.selectedIntegrationClient || !clients.some((c) => clientKey(c) === this.selectedIntegrationClient)) {
          this.selectedIntegrationClient = clientKey(clients[0]);
        }

        tbody.innerHTML = clients
          .map((c) => {
            const isSelected = clientKey(c) === this.selectedIntegrationClient;
            const brandColor = getBrandColor(c.clientId);
            const clientLabel = formatHumanLabel(c.clientId);
            const succColor = c.requests === 0 ? 'var(--m)' : (c.successRate >= 80 ? 'var(--g)' : (c.successRate >= 50 ? 'var(--w)' : 'var(--r)'));

            let channelBadge = '<span class="badge" style="background:var(--l)">' + esc(formatHumanLabel(c.channel)) + '</span>';
            if (c.channel === 'web') channelBadge = '<span class="badge" style="background:color-mix(in srgb,#206bc4 15%,var(--p));color:#206bc4">网页端</span>';
            else if (c.channel === 'plugin') channelBadge = '<span class="badge" style="background:color-mix(in srgb,#8b5cf6 15%,var(--p));color:#8b5cf6">播放器插件</span>';
            else if (c.channel === 'cli') channelBadge = '<span class="badge" style="background:color-mix(in srgb,#10b981 15%,var(--p));color:#10b981">CLI 终端</span>';

            const topMeta = [c.topVersion ? `v: ${c.topVersion}` : '', c.topHost ? `os: ${c.topHost}` : ''].filter(Boolean).join(' · ') || '—';

            return `
              <tr class="client-row ${isSelected ? 'selected-row' : ''}" data-client-id="${esc(clientKey(c))}" style="cursor:pointer;background:${isSelected ? 'color-mix(in srgb,var(--a) 8%,var(--p))' : 'transparent'}">
                <td>
                  <div style="display:flex;align-items:center;gap:6px">
                    <span class="b-dot" style="background:${brandColor}"></span>
                    <div>
                      <strong style="color:var(--t)">${esc(clientLabel)}</strong>
                      <div class="muted" style="font-size:10.5px;font-family:var(--mono)">${esc(c.clientId)}</div>
                    </div>
                  </div>
                </td>
                <td>${channelBadge}</td>
                <td style="text-align:right;font-family:var(--mono);font-weight:700">${fmt(c.requests)}</td>
                <td style="text-align:right;font-family:var(--mono);font-weight:700;color:${succColor}">${c.successRate <= 100 ? pct(c.successRate) : '待核对'}</td>
                <td style="text-align:right;font-size:11px;font-weight:600;color:${c.requestDeltaColor}">${canCompare ? esc(c.requestDeltaText) : '—'}</td>
                <td style="font-size:11px;color:var(--m)"><span title="${esc(topMeta)}">${esc(topMeta)}</span></td>
                <td style="text-align:right">
                  <button class="btn-sm client-select-btn" data-client-id="${esc(clientKey(c))}" style="${isSelected ? 'background:var(--a);color:#fff;border-color:var(--a)' : ''}">${isSelected ? '当前查看 ✔' : '查看详情 🔍'}</button>
                </td>
              </tr>
            `;
          })
          .join('');

        tbody.querySelectorAll('.client-row').forEach((row) => {
          row.addEventListener('click', () => {
            const id = (row as HTMLElement).dataset.clientId;
            if (id && id !== this.selectedIntegrationClient) {
              this.selectedIntegrationClient = id;
              this.renderIntegrationsTab();
            }
          });
        });
      }
    }

    // 4. Drilldown Panel for Selected Client
    const activeClient = clients.find((c) => clientKey(c) === this.selectedIntegrationClient) || clients[0];
    const drilldown = document.getElementById('clientDrilldownPanel');
    if (drilldown) drilldown.hidden = !activeClient;
    if (activeClient) {
      const dotEl = document.getElementById('drilldownClientDot');
      if (dotEl) dotEl.style.background = getBrandColor(activeClient.clientId);

      const titleEl = document.getElementById('drilldownClientTitle');
      if (titleEl) {
        titleEl.textContent = `${formatHumanLabel(activeClient.clientId)} (${activeClient.clientId}) 深度下钻分析`;
      }

      const subEl = document.getElementById('drilldownClientSub');
      if (subEl) {
        subEl.textContent = `渠道: ${formatHumanLabel(activeClient.channel)} · 解析请求量: ${fmt(activeClient.requests)} · 成功率: ${activeClient.successRate <= 100 ? pct(activeClient.successRate) : '待核对'} · 环比: ${canCompare ? activeClient.requestDeltaText : '—'}`;
      }

      const badgesEl = document.getElementById('drilldownClientBadges');
      if (badgesEl) {
        badgesEl.innerHTML = `
          <span class="badge" style="background:var(--l);font-size:11px">${esc(activeClient.channel)}</span>
          <span class="badge" style="background:color-mix(in srgb,var(--a) 15%,var(--p));color:var(--a);font-size:11px">${activeClient.successRate <= 100 ? pct(activeClient.successRate) : '待核对'} 成功率</span>
        `;
      }

      this.renderBars('clientVersionBars', activeClient.versionDistribution);
      this.renderBars('clientHostBars', activeClient.hostDistribution);
    }

    // 5. Migration Ecosystem
    this.renderBars('migrationBars', b['migration_destination'] || []);
    this.renderBars('migrationProviderBars', b['migration_provider'] || []);
  }

  private normalizeDauCompareMode(isSingle: boolean): void {
    this.dauCompareMode = normalizeDauCompareMode(this.dauCompareMode, isSingle);
    if (!isSingle && this.dauCompareMode === 'none') {
      this.dauActiveSeries.delete('prevPeriod');
    }
  }

  private renderDauTab(): void {
    if (!this.currentSlice) return;
    const dau = this.currentSlice.dau;
    const isSingle = dau.isSingleDay;
    this.normalizeDauCompareMode(isSingle);

    // 1. Mode Badge
    const modeBadge = document.getElementById('dauModeBadge');
    if (modeBadge) {
      if (isSingle) {
        const isToday = dau.targetDate === this.isoDayOffset(0);
        modeBadge.textContent = isToday ? `单日分析模式 · 今日 (${dau.targetDate})` : `单日分析模式 · (${dau.targetDate})`;
        modeBadge.style.background = '#0284c7';
      } else {
        modeBadge.textContent = `趋势分析模式 · 近 ${dau.series.length} 天 (${dau.series[0]?.date || ''} ~ ${dau.series[dau.series.length - 1]?.date || ''})`;
        modeBadge.style.background = '#8b5cf6';
      }
    }

    // 1.5 Compare Toolbar (Interactive Selector)
    const compareToolbar = document.getElementById('dauCompareToolbar');
    if (compareToolbar) {
      if (isSingle) {
        compareToolbar.innerHTML = `
          <div style="display:flex;align-items:center;gap:6px;font-size:12px">
            <span class="muted">对比基准:</span>
            <select id="dauCompareSelect" style="padding:2px 8px;border-radius:4px;border:1px solid var(--l);background:var(--p);font-size:12px">
              <option value="auto" ${this.dauCompareMode === 'auto' ? 'selected' : ''}>自动 (昨日同期)</option>
              <option value="seven_day_baseline" ${this.dauCompareMode === 'seven_day_baseline' ? 'selected' : ''}>近 7 日同期基准</option>
              <option value="none" ${this.dauCompareMode === 'none' ? 'selected' : ''}>不对比</option>
            </select>
          </div>
        `;
      } else {
        compareToolbar.innerHTML = `
          <div style="display:flex;align-items:center;gap:6px;font-size:12px">
            <span class="muted">对比基准:</span>
            <select id="dauCompareSelect" style="padding:2px 8px;border-radius:4px;border:1px solid var(--l);background:var(--p);font-size:12px">
              <option value="auto" ${this.dauCompareMode === 'auto' || this.dauCompareMode === 'prev_period' ? 'selected' : ''}>上一等长周期</option>
              <option value="none" ${this.dauCompareMode === 'none' ? 'selected' : ''}>不对比</option>
            </select>
          </div>
        `;
      }
      const cmpSelect = document.getElementById('dauCompareSelect') as HTMLSelectElement | null;
      if (cmpSelect) {
        cmpSelect.onchange = () => {
          const val = cmpSelect.value;
          if (val === 'auto' || val === 'seven_day_baseline' || val === 'prev_period' || val === 'none') {
            this.dauCompareMode = val;
          }
          if (this.dauCompareMode === 'none') {
            this.dauActiveSeries.delete('prevPeriod');
          } else if (this.dauCompareMode === 'auto' && !isSingle) {
            this.dauActiveSeries.add('prevPeriod');
          }
          this.renderDauTab();
          this.drawDauChart();
        };
      }
    }

    // 2. Scope Banner
    const scopeBanner = document.getElementById('dauScopeBanner');
    if (scopeBanner) {
      const activeFilters: string[] = [];
      const params = this.getFilterParams();
      if (params.channel) activeFilters.push(`渠道: <strong>${esc(formatHumanLabel(params.channel))}</strong>`);
      if (params.client) activeFilters.push(`接入端: <strong>${esc(formatHumanLabel(params.client))}</strong>`);
      if (params.country) activeFilters.push(`国家: <strong>${esc(formatHumanLabel(params.country))}</strong>`);
      if (params.region) activeFilters.push(`地区: <strong>${esc(formatHumanLabel(params.region))}</strong>`);

      if (activeFilters.length > 0) {
        scopeBanner.style.display = 'flex';
        scopeBanner.innerHTML = `
          <div style="display:flex;align-items:center;gap:8px">
            <span>🔍 当前生效过滤：</span>
            <span>${activeFilters.join(' · ')}</span>
          </div>
          <button id="dauClearScopeBtn" class="ghost btn-sm" style="padding:2px 8px;font-size:11px;cursor:pointer">✕ 清除筛选</button>
        `;
        const clearBtn = document.getElementById('dauClearScopeBtn');
        if (clearBtn) {
          clearBtn.onclick = () => {
            ['filterChannel', 'filterClient', 'filterCountry', 'filterRegion'].forEach((id) => {
              const el = document.getElementById(id) as HTMLSelectElement;
              if (el) el.value = '';
            });
            this.applyFilters();
          };
        }
      } else {
        scopeBanner.style.display = 'none';
      }
    }

    // 3. Core KPIs (Controlled at 4 cards, decision-oriented)
    const comp = dau.comparison;
    const sStats = dau.singleDay;
    const mStats = dau.multiDay;
    const isToday = isSingle && dau.targetDate === this.isoDayOffset(0);
    const effH = comp?.effectiveHour ?? sStats?.effectiveHour ?? null;
    const effHStr = effH != null ? (String(effH).padStart(2, '0') + ':00') : null;

    let kpiItems: Array<{ label: string; val: string; sub: string; color: string }>;

    if (isSingle) {
      const card1Label = isToday
        ? (effHStr ? `今日活跃人次 (截至 ${effHStr})` : '今日活跃人次 (进行中)')
        : `当日活跃人次 (${dau.targetDate.slice(5)})`;
      const card1Val = fmt(comp?.targetCount ?? dau.today.total);
      const card1Sub = isToday
        ? (effH != null
            ? `Web ${fmt(sStats?.targetCumulative[effH]?.targetWeb ?? dau.today.web)} · 插件 ${fmt(sStats?.targetCumulative[effH]?.targetPlugin ?? dau.today.plugin)} · CLI ${fmt(sStats?.targetCumulative[effH]?.targetCli ?? dau.today.cli)}`
            : '今日首个完整小时进行中，暂无整点累计')
        : `网页: ${fmt(dau.today.web)} · 插件: ${fmt(dau.today.plugin)} · CLI: ${fmt(dau.today.cli)}`;

      const peakHourCard = {
        label: '首次活跃峰值时段 (UTC)',
        val: sStats?.peakHour != null ? `${String(sStats.peakHour.hour).padStart(2, '0')}:00` : '—',
        sub: sStats?.peakHour != null
          ? `新增 ${fmt(sStats.peakHour.count)} 人次 (北京时间 ${((sStats.peakHour.hour + 8) % 24).toString().padStart(2, '0')}:00)`
          : '当日各小时平稳',
        color: 'var(--g)',
      };

      if (this.dauCompareMode === 'none') {
        kpiItems = [
          { label: card1Label, val: card1Val, sub: card1Sub, color: '#0284c7' },
          {
            label: '数据比较模式',
            val: '已停用',
            sub: '可在右上角对比工具栏重新启用对比基准',
            color: 'var(--m)',
          },
          peakHourCard,
          {
            label: '当日活跃客户端',
            val: `${dau.clients.filter((c) => (c.targetCount ?? c.today) > 0).length} 种客户端`,
            sub: '跨端独立去重 · Web / Plugin / CLI',
            color: 'var(--t)',
          },
        ];
      } else if (this.dauCompareMode === 'seven_day_baseline') {
        kpiItems = [
          { label: card1Label, val: card1Val, sub: card1Sub, color: '#0284c7' },
          {
            label: isToday && effHStr ? `近 7 日同期基准 (00:00~${effHStr})` : '近 7 日同期基准 (均值)',
            val: comp?.baselineCount != null && (effH != null || !isToday) ? fmt(comp.baselineCount) : '—',
            sub: comp?.baselineDeltaPercent != null && (effH != null || !isToday)
              ? `波动 ${comp.baselineDeltaPercent >= 0 ? '+' : ''}${comp.baselineDeltaPercent.toFixed(1)}% · 同步小时平均`
              : '所选日缺少足够历史同期',
            color: '#f59e0b',
          },
          {
            label: isToday ? (effHStr ? `昨日同期参考 (00:00~${effHStr})` : '昨日同期对比') : `前一天参考 (${dau.comparisonDate.slice(5)})`,
            val: (effH != null || !isToday) ? fmt(comp?.comparisonCount ?? dau.yesterday.total) : '—',
            sub: (effH != null || !isToday)
              ? `较同期 ${comp?.deltaPercent != null ? (comp.deltaPercent >= 0 ? '+' : '') + comp.deltaPercent.toFixed(1) + '%' : '—'} (${comp?.deltaCount != null ? (comp.deltaCount >= 0 ? '+' : '') + fmt(comp.deltaCount) : '—'})`
              : '今日首个完整小时进行中',
            color: 'var(--t)',
          },
          peakHourCard,
        ];
      } else {
        // 'auto' / 'prev_day'
        kpiItems = [
          { label: card1Label, val: card1Val, sub: card1Sub, color: '#0284c7' },
          {
            label: isToday ? (effHStr ? `昨日同期 (00:00~${effHStr})` : '昨日同期对比') : `前一天对比 (${dau.comparisonDate.slice(5)})`,
            val: (effH != null || !isToday) ? fmt(comp?.comparisonCount ?? dau.yesterday.total) : '—',
            sub: (effH != null || !isToday)
              ? (comp?.comparable === false
                  ? '<span style="color:var(--r)">⚠️ 覆盖范围变化不可直接比较</span>'
                  : `较同期 ${comp?.deltaPercent != null ? (comp.deltaPercent >= 0 ? '+' : '') + comp.deltaPercent.toFixed(1) + '%' : '—'} (${comp?.deltaCount != null ? (comp.deltaCount >= 0 ? '+' : '') + fmt(comp.deltaCount) : '—'})`)
              : '今日首个完整小时进行中，暂无同期可比',
            color: 'var(--t)',
          },
          {
            label: '近 7 日同期基准 (均值)',
            val: comp?.baselineCount != null && (effH != null || !isToday) ? fmt(comp.baselineCount) : '—',
            sub: comp?.baselineDeltaPercent != null && (effH != null || !isToday)
              ? `波动 ${comp.baselineDeltaPercent >= 0 ? '+' : ''}${comp.baselineDeltaPercent.toFixed(1)}% · 同步小时平均`
              : '所选日缺少足够历史同期',
            color: '#f59e0b',
          },
          peakHourCard,
        ];
      }
    } else {
      // Multi-day
      const multiCompCard = this.dauCompareMode === 'none'
        ? {
            label: '周期对比',
            val: '已停用',
            sub: '在右上角对比工具栏重新启用周期基准',
            color: 'var(--m)',
          }
        : {
            label: '与上一等长周期相比',
            val: comp?.deltaPercent != null ? `${comp.deltaPercent >= 0 ? '+' : ''}${comp.deltaPercent.toFixed(1)}%` : '—',
            sub: comp?.comparable === false
              ? '<span style="color:var(--r)">⚠️ 覆盖范围变化不可直接比较</span>'
              : `前一周期日均 ${comp?.comparisonCount != null ? fmt(comp.comparisonCount) : '—'} 人次`,
            color: 'var(--g)',
          };

      kpiItems = [
        {
          label: '区间日均活跃人次',
          val: fmt(mStats?.dailyAverage ?? Math.round(dau.windowTotals.total / Math.max(1, dau.series.length))),
          sub: mStats?.rangeIncludesToday
            ? `基于 ${mStats.fullDayCount} 个完整日均值 (已排除今日残缺日)`
            : `跨端独立去重 · 周期累计 ${fmt(dau.windowTotals.total)} 人次`,
          color: '#0284c7',
        },
        {
          label: '最新完整日活跃',
          val: mStats?.latestFullDay != null ? fmt(mStats.latestFullDay.total) : '—',
          sub: `日期 ${mStats?.latestFullDay?.date || '—'} (UTC 完整天)`,
          color: 'var(--t)',
        },
        multiCompCard,
        {
          label: '区间最高日活峰值',
          val: mStats?.peakDay != null ? fmt(mStats.peakDay.total) : '—',
          sub: `日期 ${mStats?.peakDay?.date || '—'} · 单日最高活跃`,
          color: '#f59e0b',
        },
      ];
    }

    const kpiEl = document.getElementById('dauKpis');
    if (kpiEl) {
      kpiEl.innerHTML = kpiItems
        .map(
          (k) => `
          <div class="card kpi-card">
            <div class="kpi-label">${esc(k.label)}</div>
            <div class="kpi-val" style="color:${k.color}">${esc(k.val)}</div>
            <div class="kpi-sub">${k.sub}</div>
          </div>
        `,
        )
        .join('');
    }

    // 4. Main Chart Head & Legend
    const mainTitle = document.getElementById('dauMainChartTitle');
    const mainSub = document.getElementById('dauMainChartSub');
    if (mainTitle && mainSub) {
      if (isSingle) {
        mainTitle.textContent = `📈 单日累计活跃趋势 (${dau.targetDate})`;
        mainSub.textContent = 'X 轴为 00:00–23:00 (UTC) · Y 轴为截至该小时的累计去重活跃人次 · 实线为所选日，虚线为对比日同期';
      } else {
        mainTitle.textContent = `📈 每日活跃趋势 (Daily Active Trends)`;
        mainSub.textContent = '点击图表上任意日期直接下钻进入单日分析模式 · 点击右上方图例可显示/隐藏对应数据流';
      }
    }

    const legendEl = document.getElementById('dauChartLegend');
    if (legendEl) {
      if (isSingle) {
        const hasBase = (sStats?.sevenDayBaseline && sStats.sevenDayBaseline.length > 0) || (dau.sevenDayBaseline && dau.sevenDayBaseline.length > 0);
        const isAuto = this.dauCompareMode === 'auto' || this.dauCompareMode === 'prev_period';
        const isBase = this.dauCompareMode === 'seven_day_baseline';
        legendEl.innerHTML = `
          <div style="display:flex;align-items:center;gap:12px;font-size:11px">
            <span style="display:inline-flex;align-items:center;gap:5px"><span style="width:14px;height:3px;background:#0284c7;display:inline-block;border-radius:2px"></span> 所选日累计</span>
            ${isAuto ? '<span style="display:inline-flex;align-items:center;gap:5px"><span style="width:14px;height:2px;border-top:2px dashed #64748b;display:inline-block"></span> 昨日同期</span>' : ''}
            ${(isBase && hasBase) ? '<span style="display:inline-flex;align-items:center;gap:5px"><span style="width:14px;height:2px;border-top:2px dotted #f59e0b;display:inline-block"></span> 近7日同期基准</span>' : ''}
          </div>
        `;
      } else {
        const seriesDefs: Array<{ key: 'total' | 'web' | 'plugin' | 'cli' | 'ma7' | 'prevPeriod'; label: string; color: string }> = [
          { key: 'total', label: '总活跃', color: '#f97316' },
          { key: 'web', label: '网页端', color: '#0284c7' },
          { key: 'plugin', label: '插件端', color: '#8b5cf6' },
          { key: 'cli', label: 'CLI 终端', color: '#10b981' },
          { key: 'ma7', label: '7日均线', color: '#f59e0b' },
          { key: 'prevPeriod', label: '上一周期', color: '#64748b' },
        ];
        legendEl.innerHTML = `
          <div style="display:flex;align-items:center;gap:6px;font-size:11px">
            ${seriesDefs
              .map((s) => {
                const active = this.dauActiveSeries.has(s.key);
                const isBlocked = s.key === 'prevPeriod' && this.dauCompareMode === 'none';
                const opacity = isBlocked ? '0.2' : (active ? '1' : '0.35');
                const cursor = isBlocked ? 'not-allowed' : 'pointer';
                const titleAttr = isBlocked ? 'title="对比基准已设为不对比，可在右上角切换对比基准"' : '';
                return `
                  <button type="button" class="btn-toggle-series ghost btn-sm" data-series="${s.key}" ${titleAttr} style="padding:1px 7px;font-size:11px;cursor:${cursor};opacity:${opacity};border-color:${active && !isBlocked ? s.color : 'var(--l)'}">
                    <span style="width:8px;height:8px;border-radius:50%;background:${s.color};display:inline-block;margin-right:4px"></span>${s.label}
                  </button>
                `;
              })
              .join('')}
          </div>
        `;
        legendEl.querySelectorAll('.btn-toggle-series').forEach((btn) => {
          (btn as HTMLElement).onclick = (e) => {
            e.stopPropagation();
            const sKey = (btn as HTMLElement).dataset.series as 'total' | 'web' | 'plugin' | 'cli' | 'ma7' | 'prevPeriod';
            if (sKey) {
              if (sKey === 'prevPeriod' && this.dauCompareMode === 'none') {
                return; // Cannot enable previous period when compare is none
              }
              if (this.dauActiveSeries.has(sKey)) {
                if (this.dauActiveSeries.size > 1) {
                  this.dauActiveSeries.delete(sKey);
                }
              } else {
                this.dauActiveSeries.add(sKey);
              }
              this.renderDauTab();
              this.drawDauChart();
            }
          };
        });
      }
    }

    // 5. Chart Footnote (Coverage & Annotations)
    const footnote = document.getElementById('dauChartFootnote');
    if (footnote) {
      footnote.style.display = 'block';
      const parts: string[] = [];
      const cov = dau.coverage;
      if (cov) {
        parts.push(`📡 <strong>统计覆盖追踪：</strong>网页端自 <code>${cov.web?.earliestDate || '初始'}</code> 起 · 播放器插件自 <code>${cov.plugin?.earliestDate || '—'}</code> 起 · CLI 终端自 <code>${cov.cli?.earliestDate || '—'}</code> 起`);
      }
      if (comp && comp.comparable === false) {
        parts.push(`<span style="color:var(--r);font-weight:600">⚠️ 跨期对比提醒：${esc(comp.incomparableReason || '对比周期跨越统计上线节点，不可直接做百分比比较。')}</span>`);
      }
      if (dau.annotations && dau.annotations.length > 0) {
        const annStrs = dau.annotations.map(
          (a) => `📌 <strong>${a.date}</strong> ${esc(a.title)}: ${esc(a.description)}`,
        );
        parts.push(`<strong>事件标注：</strong>${annStrs.join('；')}`);
      }
      footnote.innerHTML = parts.join('<div style="height:4px"></div>');
    }

    // 6. Sub-chart (Single-day: Hourly First-Active; Multi-day: Channel Composition)
    const subTitle = document.getElementById('dauSubChartHeadTitle');
    const subSub = document.getElementById('dauSubChartHeadSub');
    const subContainer = document.getElementById('dauSubChartContainer');
    if (subTitle && subSub && subContainer) {
      if (isSingle) {
        subTitle.textContent = '🕐 每小时首次活跃 (First Active by Hour)';
        subSub.textContent = '该小时首次被记录为当天活跃的人次，不代表该小时同时在线人数';
        const hours = dau.hours;
        if (hours.length === 0) {
          subContainer.innerHTML = '<div style="color:var(--m);padding:8px 0;font-size:12px">暂无小时分布数据</div>';
        } else {
          const max = Math.max(...hours.map((h) => h.total), 1);
          subContainer.innerHTML = `
            <div id="dauHourBars" class="bars">
              ${hours
                .map((h) => {
                  const p = Math.min(100, Math.round((h.total / max) * 1000) / 10);
                  const localHour = (h.hour + 8) % 24;
                  return `
                    <div class="bar">
                      <div class="bn" title="UTC ${String(h.hour).padStart(2, '0')}:00 / 北京时间 ${String(localHour).padStart(2, '0')}:00">
                        <span>${String(h.hour).padStart(2, '0')}:00</span>
                        <span class="muted" style="font-size:10px;margin-left:4px">(${String(localHour).padStart(2, '0')}h)</span>
                      </div>
                      <div class="track"><div class="fill" style="width:${p}%;background:var(--a)"></div></div>
                      <div class="num" title="Web: ${fmt(h.web || 0)} · Plugin: ${fmt(h.plugin || 0)} · CLI: ${fmt(h.cli || 0)}">
                        <span class="val">${fmt(h.total)}</span>
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>
          `;
        }
      } else {
        subTitle.textContent = '📊 各渠道活跃贡献构成 (Channel Composition)';
        subSub.textContent = '所选时间区间内 Web、Plugin、CLI 去重人次累计与占比贡献';
        const tot = Math.max(1, dau.windowTotals.total);
        const webPct = Math.round((dau.windowTotals.web / tot) * 1000) / 10;
        const plugPct = Math.round((dau.windowTotals.plugin / tot) * 1000) / 10;
        const cliPct = Math.round((dau.windowTotals.cli / tot) * 1000) / 10;
        const days = Math.max(1, dau.series.length);
        subContainer.innerHTML = `
          <div style="display:flex;flex-direction:column;gap:14px;padding:12px 0">
            <div class="bar">
              <div class="bn" style="width:130px"><span class="b-dot" style="background:#0284c7"></span><span>网页端 (Web)</span></div>
              <div class="track"><div class="fill" style="width:${webPct}%;background:#0284c7"></div></div>
              <div class="num"><span class="val">${fmt(dau.windowTotals.web)}</span><span class="pct">${webPct}%</span><span class="muted" style="font-size:11px;margin-left:6px">日均 ${fmt(Math.round(dau.windowTotals.web / days))}</span></div>
            </div>
            <div class="bar">
              <div class="bn" style="width:130px"><span class="b-dot" style="background:#8b5cf6"></span><span>播放器插件 (Plugin)</span></div>
              <div class="track"><div class="fill" style="width:${plugPct}%;background:#8b5cf6"></div></div>
              <div class="num"><span class="val">${fmt(dau.windowTotals.plugin)}</span><span class="pct">${plugPct}%</span><span class="muted" style="font-size:11px;margin-left:6px">日均 ${fmt(Math.round(dau.windowTotals.plugin / days))}</span></div>
            </div>
            <div class="bar">
              <div class="bn" style="width:130px"><span class="b-dot" style="background:#10b981"></span><span>命令行 (CLI)</span></div>
              <div class="track"><div class="fill" style="width:${cliPct}%;background:#10b981"></div></div>
              <div class="num"><span class="val">${fmt(dau.windowTotals.cli)}</span><span class="pct">${cliPct}%</span><span class="muted" style="font-size:11px;margin-left:6px">日均 ${fmt(Math.round(dau.windowTotals.cli / days))}</span></div>
            </div>
          </div>
        `;
      }
    }

    // 7. Client Table
    const thCol1 = document.getElementById('thDauCol1');
    const thCol2 = document.getElementById('thDauCol2');
    if (thCol1) {
      thCol1.textContent = isSingle
        ? (isToday ? `当日活跃 (至 ${effHStr})` : `当日活跃 (${dau.targetDate.slice(5)})`)
        : '本周期日均';
    }
    if (thCol2) {
      thCol2.textContent = isSingle
        ? (isToday ? `对比同期 (至 ${effHStr})` : `前日同期 (${dau.comparisonDate.slice(5)})`)
        : '上周期日均';
    }

    const tbody = document.getElementById('dauClientRows');
    if (tbody) {
      const rows = dau.clients
        .map((c) => {
          const deltaStr =
            c.deltaPercent != null
              ? `<span style="color:${c.deltaPercent >= 0 ? 'var(--g)' : 'var(--r)'};font-weight:600">${c.deltaPercent >= 0 ? '+' : ''}${c.deltaPercent.toFixed(1)}%</span>`
              : '<span class="muted">—</span>';
          const shareStr = c.sharePercent != null ? `${c.sharePercent.toFixed(1)}%` : '—';
          const channelLabel =
            c.channel === 'web'
              ? '网页端'
              : c.channel === 'plugin'
                ? '插件端'
                : c.channel === 'cli'
                  ? 'CLI 终端'
                  : formatHumanLabel(c.channel);
          const col1Val = isSingle ? (c.targetCount ?? c.today) : (c.currentPeriodDailyAvg ?? c.total);
          const col2Val = isSingle ? (c.comparisonCount ?? c.yesterday) : (c.previousPeriodDailyAvg ?? 0);
          return `
            <tr>
              <td>
                <span style="font-weight:600;color:${getBrandColor(c.client)}">${esc(formatHumanLabel(c.client))}</span>
                <div class="muted" style="font-size:11px;font-family:var(--mono)">${esc(c.client)}</div>
              </td>
              <td><span class="badge" style="background:var(--l)">${esc(channelLabel)}</span></td>
              <td style="text-align:right;font-family:var(--mono);font-weight:700">${fmt(col1Val)}</td>
              <td style="text-align:right;font-family:var(--mono)">${fmt(col2Val)}</td>
              <td style="text-align:right;font-family:var(--mono)">${deltaStr}</td>
              <td style="text-align:right;font-family:var(--mono)">${shareStr}</td>
              <td style="text-align:center">
                <button class="ghost btn-sm btn-drill-client" data-client="${esc(c.client)}" title="过滤仅看此客户端" style="padding:1px 6px;font-size:11px;cursor:pointer">下钻</button>
              </td>
            </tr>
          `;
        })
        .join('');
      tbody.innerHTML =
        rows ||
        '<tr><td colspan="7" style="text-align:center;padding:14px;color:var(--m)">暂无客户端活跃记录</td></tr>';

      tbody.querySelectorAll('.btn-drill-client').forEach((btn) => {
        (btn as HTMLElement).onclick = (e) => {
          e.stopPropagation();
          const targetClient = (btn as HTMLElement).dataset.client;
          if (targetClient) {
            const select = document.getElementById('filterClient') as HTMLSelectElement;
            if (select) {
              select.value = targetClient;
              this.applyFilters();
            }
          }
        };
      });
    }

    // 8. Geographic Distribution
    const geoEl = document.getElementById('dauGeoBars');
    const geoTitle = document.getElementById('dauGeoTitle');
    const geoSub = document.getElementById('dauGeoSub');
    const geoBackBtn = document.getElementById('dauGeoBackBtn');
    if (geoEl) {
      if (this.dauDrilldownRegion === 'CN') {
        if (geoTitle) geoTitle.textContent = '🏙️ 中国省份 / 地区活跃分布 (Provinces)';
        if (geoSub) geoSub.textContent = '中国境内各省份独立活跃分布 (UV)';
        if (geoBackBtn) geoBackBtn.style.display = 'inline-block';
        this.renderBars('dauGeoBars', dau.regions);
      } else {
        if (geoTitle) geoTitle.textContent = '🌍 活跃地域分布 (Top Countries)';
        if (geoSub) geoSub.textContent = '点击中国 (CN) 可下钻省份明细';
        if (geoBackBtn) geoBackBtn.style.display = 'none';
        this.renderBars('dauGeoBars', dau.countries);

        geoEl.querySelectorAll('.bar').forEach((barEl) => {
          const text = barEl.textContent || '';
          if (text.includes('中国') || text.includes('CN')) {
            (barEl as HTMLElement).style.cursor = 'pointer';
            (barEl as HTMLElement).title = '点击下钻查看中国各省份分布';
            (barEl as HTMLElement).onclick = () => {
              this.dauDrilldownRegion = 'CN';
              this.renderDauTab();
            };
          }
        });
      }
    }
    if (geoBackBtn) {
      geoBackBtn.onclick = () => {
        this.dauDrilldownRegion = null;
        this.renderDauTab();
      };
    }
  }

  private drawDauChart(): void {
    if (!this.currentSlice) return;
    const canvas = document.getElementById('dauTrendCanvas') as HTMLCanvasElement;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dau = this.currentSlice.dau;
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);

    const w = rect.width;
    const h = rect.height;
    ctx.clearRect(0, 0, w, h);

    const padLeft = 45;
    const padRight = 25;
    const padTop = 20;
    const padBottom = 30;
    const plotW = w - padLeft - padRight;
    const plotH = h - padTop - padBottom;

    if (dau.isSingleDay) {
      // === SINGLE-DAY CUMULATIVE ACTIVE CHART ===
      const targetPts: DauCumulativeHourlyPoint[] =
        dau.singleDay?.targetCumulative || dau.targetCumulative || [];
      const basePts: { hour: number; total: number }[] =
        dau.singleDay?.sevenDayBaseline || dau.sevenDayBaseline || [];

      let maxVal = 1;
      for (const p of targetPts) {
        if (p.targetTotal != null && p.targetTotal > maxVal) maxVal = p.targetTotal;
        if (p.comparisonTotal != null && p.comparisonTotal > maxVal) maxVal = p.comparisonTotal;
        if (p.baselineTotal != null && p.baselineTotal > maxVal) maxVal = p.baselineTotal;
      }
      for (const p of basePts) {
        if (p.total != null && p.total > maxVal) maxVal = p.total;
      }
      maxVal = Math.ceil(maxVal * 1.15);

      // Y-grid & labels
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.6)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i <= 4; i++) {
        const y = padTop + (plotH / 4) * i;
        ctx.moveTo(padLeft, y);
        ctx.lineTo(w - padRight, y);
        ctx.fillStyle = '#94a3b8';
        ctx.font = '10px monospace';
        ctx.textAlign = 'right';
        ctx.fillText(String(Math.round(maxVal * (1 - i / 4))), padLeft - 6, y + 3);
      }
      ctx.stroke();

      const stepX = plotW / 23;

      // 1. Seven-day Baseline (dotted amber)
      const drawBaseline = this.dauCompareMode === 'seven_day_baseline';
      if (drawBaseline && basePts.length === 24) {
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([2, 3]);
        ctx.beginPath();
        let started = false;
        basePts.forEach((p: { hour: number; total: number }, i: number) => {
          if (p.total != null) {
            const x = padLeft + i * stepX;
            const y = padTop + plotH - (p.total / maxVal) * plotH;
            if (!started) {
              ctx.moveTo(x, y);
              started = true;
            } else {
              ctx.lineTo(x, y);
            }
          }
        });
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // 2. Comparison Day (dashed slate)
      const drawYesterday = this.dauCompareMode === 'auto' || this.dauCompareMode === 'prev_period';
      if (drawYesterday && targetPts.length === 24) {
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 1.8;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        let started = false;
        targetPts.forEach((p: DauCumulativeHourlyPoint, i: number) => {
          if (p.comparisonTotal != null) {
            const x = padLeft + i * stepX;
            const y = padTop + plotH - (p.comparisonTotal / maxVal) * plotH;
            if (!started) {
              ctx.moveTo(x, y);
              started = true;
            } else {
              ctx.lineTo(x, y);
            }
          }
        });
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // 3. Target Day Cumulative (solid blue line + gradient fill)
      const validTargetPts: Array<{ x: number; y: number; total: number; hour: number }> = [];
      targetPts.forEach((p: DauCumulativeHourlyPoint, i: number) => {
        if (p.targetTotal != null) {
          const x = padLeft + i * stepX;
          const y = padTop + plotH - (p.targetTotal / maxVal) * plotH;
          validTargetPts.push({ x, y, total: p.targetTotal, hour: p.hour });
        }
      });

      if (validTargetPts.length > 0) {
        // Gradient fill
        const grad = ctx.createLinearGradient(0, padTop, 0, padTop + plotH);
        grad.addColorStop(0, 'rgba(2, 132, 199, 0.22)');
        grad.addColorStop(1, 'rgba(2, 132, 199, 0.01)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(validTargetPts[0].x, padTop + plotH);
        validTargetPts.forEach((pt) => ctx.lineTo(pt.x, pt.y));
        ctx.lineTo(validTargetPts[validTargetPts.length - 1].x, padTop + plotH);
        ctx.closePath();
        ctx.fill();

        // Stroke line
        ctx.strokeStyle = '#0284c7';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        validTargetPts.forEach((pt, idx) => {
          if (idx === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        });
        ctx.stroke();

        // Points
        ctx.fillStyle = '#0284c7';
        validTargetPts.forEach((pt) => {
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 2.5, 0, Math.PI * 2);
          ctx.fill();
        });

        // Glow on latest recorded hour
        const lastPt = validTargetPts[validTargetPts.length - 1];
        ctx.strokeStyle = 'rgba(2, 132, 199, 0.4)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(lastPt.x, lastPt.y, 5, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 4. Hover active hour vertical guideline
      if (this.activeDauHour >= 0 && this.activeDauHour <= 23) {
        const hx = padLeft + this.activeDauHour * stepX;
        ctx.strokeStyle = 'rgba(2, 132, 199, 0.5)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(hx, padTop);
        ctx.lineTo(hx, padTop + plotH);
        ctx.stroke();
        ctx.setLineDash([]);

        const targetPt = targetPts[this.activeDauHour];
        if (targetPt && targetPt.targetTotal != null) {
          const hy = padTop + plotH - (targetPt.targetTotal / maxVal) * plotH;
          ctx.fillStyle = '#0284c7';
          ctx.beginPath();
          ctx.arc(hx, hy, 5, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // X-axis Hour labels (00, 04, 08, 12, 16, 20, 23)
      ctx.fillStyle = '#94a3b8';
      ctx.font = '10px monospace';
      ctx.textAlign = 'center';
      [0, 4, 8, 12, 16, 20, 23].forEach((hr) => {
        const x = padLeft + hr * stepX;
        ctx.fillText(`${String(hr).padStart(2, '0')}:00`, x, h - 8);
      });
    } else {
      // === MULTI-DAY TREND CHART ===
      const data = dau.series;
      if (data.length === 0) {
        ctx.fillStyle = '#94a3b8';
        ctx.font = '12px system-ui';
        ctx.textAlign = 'center';
        ctx.fillText('当前筛选无活跃数据', w / 2, h / 2);
        return;
      }

      let maxVal = 1;
      for (const d of data) {
        if (this.dauActiveSeries.has('total') && d.total > maxVal) maxVal = d.total;
        if (this.dauActiveSeries.has('web') && d.web > maxVal) maxVal = d.web;
        if (this.dauActiveSeries.has('plugin') && d.plugin > maxVal) maxVal = d.plugin;
        if (this.dauActiveSeries.has('cli') && d.cli > maxVal) maxVal = d.cli;
        if (this.dauActiveSeries.has('ma7') && d.ma7 != null && d.ma7 > maxVal) maxVal = d.ma7;
      }
      if (this.dauActiveSeries.has('prevPeriod') && dau.multiDay?.previousPeriodSeries) {
        for (const pd of dau.multiDay.previousPeriodSeries) {
          if (pd.total > maxVal) maxVal = pd.total;
        }
      }
      maxVal = Math.ceil(maxVal * 1.15);

      // Y-grid & labels
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.6)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i <= 4; i++) {
        const y = padTop + (plotH / 4) * i;
        ctx.moveTo(padLeft, y);
        ctx.lineTo(w - padRight, y);
        ctx.fillStyle = '#94a3b8';
        ctx.font = '10px monospace';
        ctx.textAlign = 'right';
        ctx.fillText(String(Math.round(maxVal * (1 - i / 4))), padLeft - 6, y + 3);
      }
      ctx.stroke();

      const stepX = data.length === 1 ? 0 : plotW / (data.length - 1);
      const getX = (idx: number) => (data.length === 1 ? padLeft + plotW / 2 : padLeft + idx * stepX);

      // Annotations (vertical markers on matching dates)
      if (dau.annotations && dau.annotations.length > 0) {
        for (const ann of dau.annotations) {
          const annIdx = data.findIndex((d) => d.date === ann.date);
          if (annIdx >= 0) {
            const ax = getX(annIdx);
            ctx.strokeStyle = '#a855f7';
            ctx.lineWidth = 1.2;
            ctx.setLineDash([4, 3]);
            ctx.beginPath();
            ctx.moveTo(ax, padTop);
            ctx.lineTo(ax, padTop + plotH);
            ctx.stroke();
            ctx.setLineDash([]);

            // Marker badge
            ctx.fillStyle = '#a855f7';
            ctx.font = '9px system-ui';
            ctx.textAlign = 'center';
            ctx.fillText('📌 ' + ann.title, ax, padTop - 6);
          }
        }
      }

      // Draw series lines
      const drawLine = (
        key: 'total' | 'web' | 'plugin' | 'cli' | 'ma7',
        color: string,
        lineWidth: number,
        dashed = false,
      ) => {
        if (!this.dauActiveSeries.has(key)) return;
        ctx.strokeStyle = color;
        ctx.lineWidth = lineWidth;
        if (dashed) ctx.setLineDash([4, 3]);
        else ctx.setLineDash([]);

        ctx.beginPath();
        let started = false;
        data.forEach((d, i) => {
          let val: number | null = null;
          if (key === 'ma7') {
            val = d.ma7 ?? null;
          } else if (key === 'web' && d.webUncollected) {
            val = null;
          } else if (key === 'plugin' && d.pluginUncollected) {
            val = null;
          } else if (key === 'cli' && d.cliUncollected) {
            val = null;
          } else {
            val = Number(d[key] || 0);
          }

          if (val != null) {
            const x = getX(i);
            const y = padTop + plotH - (val / maxVal) * plotH;
            if (!started) {
              ctx.moveTo(x, y);
              started = true;
            } else {
              ctx.lineTo(x, y);
            }
          }
        });
        ctx.stroke();
        ctx.setLineDash([]);

        // Points
        ctx.fillStyle = color;
        data.forEach((d, i) => {
          let val: number | null = null;
          if (key === 'ma7') {
            val = d.ma7 ?? null;
          } else if (key === 'web' && d.webUncollected) {
            val = null;
          } else if (key === 'plugin' && d.pluginUncollected) {
            val = null;
          } else if (key === 'cli' && d.cliUncollected) {
            val = null;
          } else {
            val = Number(d[key] || 0);
          }
          if (val != null) {
            const x = getX(i);
            const y = padTop + plotH - (val / maxVal) * plotH;
            ctx.beginPath();
            ctx.arc(x, y, 2.2, 0, Math.PI * 2);
            ctx.fill();
          }
        });
      };

      const prevData = dau.multiDay?.previousPeriodSeries || [];
      if (this.dauActiveSeries.has('prevPeriod') && prevData.length > 0) {
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 1.8;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        let started = false;
        prevData.forEach((pd, i) => {
          if (i < data.length) {
            const val = Number(pd.total || 0);
            const x = getX(i);
            const y = padTop + plotH - (val / maxVal) * plotH;
            if (!started) {
              ctx.moveTo(x, y);
              started = true;
            } else {
              ctx.lineTo(x, y);
            }
          }
        });
        ctx.stroke();
        ctx.setLineDash([]);

        // Points
        ctx.fillStyle = '#64748b';
        prevData.forEach((pd, i) => {
          if (i < data.length) {
            const val = Number(pd.total || 0);
            const x = getX(i);
            const y = padTop + plotH - (val / maxVal) * plotH;
            ctx.beginPath();
            ctx.arc(x, y, 2.2, 0, Math.PI * 2);
            ctx.fill();
          }
        });
      }

      drawLine('ma7', '#f59e0b', 1.8, true);
      drawLine('cli', '#10b981', 1.8);
      drawLine('plugin', '#8b5cf6', 1.8);
      drawLine('web', '#0284c7', 1.8);
      drawLine('total', '#f97316', 2.4);

      // Active Hover Guideline
      if (this.activeDauIdx >= 0 && this.activeDauIdx < data.length) {
        const hx = getX(this.activeDauIdx);
        ctx.strokeStyle = '#3b82f6';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(hx, padTop);
        ctx.lineTo(hx, padTop + plotH);
        ctx.stroke();
        ctx.setLineDash([]);

        const row = data[this.activeDauIdx];
        if (this.dauActiveSeries.has('total')) {
          const hy = padTop + plotH - (Number(row.total || 0) / maxVal) * plotH;
          ctx.fillStyle = '#f97316';
          ctx.beginPath();
          ctx.arc(hx, hy, 5, 0, Math.PI * 2);
          ctx.fill();
        }

        if (this.dauActiveSeries.has('prevPeriod') && prevData[this.activeDauIdx]) {
          const py = padTop + plotH - (Number(prevData[this.activeDauIdx].total || 0) / maxVal) * plotH;
          ctx.fillStyle = '#64748b';
          ctx.beginPath();
          ctx.arc(hx, py, 4, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // X-axis Date labels
      ctx.fillStyle = '#94a3b8';
      ctx.font = '10px system-ui';
      ctx.textAlign = 'center';
      const step = Math.ceil(data.length / 8);
      data.forEach((d, i) => {
        if (i % step === 0 || i === data.length - 1) {
          ctx.fillText(String(d.date || '').slice(5), getX(i), h - 8);
        }
      });
    }
  }

  private renderFeedbackView(): void {
    if (!this.snapshot) return;
    const params = this.getFilterParams('feedback');
    const fbSlice = buildFeedbackSlice(this.snapshot, {
      ...params,
      status: this.currentFbStatus,
      error_code: this.currentFbErrorCode,
      sort_by: this.currentFbSort,
      limit: PAGE_SIZE, offset: this.feedbackOffset,
    });
    const lastOffset = Math.floor(Math.max(0, fbSlice.total - 1) / PAGE_SIZE) * PAGE_SIZE;
    if (this.feedbackOffset > lastOffset) {
      this.feedbackOffset = lastOffset;
      this.renderFeedbackView();
      return;
    }
    this.pageButtons('feedbackPager', this.feedbackOffset, fbSlice.total, (next) => {
      this.feedbackOffset = next;
      this.renderFeedbackView();
    });
    this.container.querySelectorAll<HTMLElement>('.fb-tab').forEach((tab) =>
      tab.classList.toggle('active', tab.dataset.fbStatus === this.currentFbStatus));


    const pendingCountEl = document.getElementById('fbCountPending');
    const allCountEl = document.getElementById('fbCountAll');
    const resolvedCountEl = document.getElementById('fbCountResolved');
    const ignoredCountEl = document.getElementById('fbCountIgnored');

    if (pendingCountEl) pendingCountEl.textContent = String(fbSlice.counts.pending);
    if (allCountEl) allCountEl.textContent = String(fbSlice.counts.all);
    if (resolvedCountEl) resolvedCountEl.textContent = String(fbSlice.counts.resolved);
    if (ignoredCountEl) ignoredCountEl.textContent = String(fbSlice.counts.ignored);

    // Render Feedback KPIs / stats
    const kpiEl = document.getElementById('feedbackKpis');
    if (kpiEl && fbSlice.stats) {
      const topPlatformStr = fbSlice.stats.topPlatform !== '—' ? formatHumanLabel(fbSlice.stats.topPlatform) : '—';
      const items = [
        { label: '待处理歌单', val: fmt(fbSlice.counts.pending), sub: '等待复现与核验', color: fbSlice.counts.pending > 0 ? 'var(--r)' : 'var(--g)' },
        { label: '累计报错人次', val: fmt(fbSlice.stats.totalReports), sub: '包含重复提交，不是人数', color: 'var(--t)' },
        { label: '独立失败链接', val: fmt(fbSlice.stats.uniqueUrls), sub: '去重歌单 URL 条数', color: 'var(--a)' },
        { label: '最频发平台', val: topPlatformStr, sub: '主要失败集中源', color: 'var(--a)' },
        { label: '主要错误分类', val: fbSlice.stats.topErrorCode, sub: '最频发报错原因', color: 'var(--w)' },
      ];
      kpiEl.innerHTML = items
        .map(
          (k) => `
          <div class="card kpi-card">
            <div class="kpi-label">${esc(k.label)}</div>
            <div class="kpi-val" style="color:${k.color}">${esc(k.val)}</div>
            <div class="kpi-sub">${esc(k.sub)}</div>
          </div>
        `,
        )
        .join('');
    }

    // Populate error code dropdown
    const errSelect = document.getElementById('feedbackErrorCode') as HTMLSelectElement;
    if (errSelect && fbSlice.availableErrorCodes) {
      const oldVal = this.currentFbErrorCode;
      errSelect.innerHTML = `<option value="">全部错误分类 (All Errors · ${fbSlice.total})</option>` +
        fbSlice.availableErrorCodes
          .map((c) => `<option value="${esc(c.name)}" ${c.name === oldVal ? 'selected' : ''}>${esc(c.name)} (${c.count} 条)</option>`)
          .join('');
    }

    const sortSelect = document.getElementById('feedbackSort') as HTMLSelectElement;
    if (sortSelect) {
      sortSelect.value = this.currentFbSort;
    }

    const tbody = document.getElementById('feedbackRows');
    if (!tbody) return;

    if (fbSlice.entries.length === 0) {
      tbody.innerHTML = '<tr><td colspan="9" style="text-align:center;padding:24px;color:var(--m)">当前分类无反馈记录</td></tr>';
      return;
    }

    tbody.innerHTML = fbSlice.entries
      .map((x: FeedbackRow) => {
        let stCls = 'pending';
        let stTxt = '待处理';
        if (x.status === 'resolved') {
          stCls = 'resolved';
          stTxt = '已修复';
        } else if (x.status === 'ignored') {
          stCls = 'ignored';
          stTxt = '已忽略';
        }

        const geoParts: string[] = [];
        if (x.country && x.country !== 'UNKNOWN') geoParts.push(formatCountry(x.country));
        if (x.region && x.region !== 'UNKNOWN') geoParts.push(formatRegion(x.region));
        if (x.city && x.city !== 'UNKNOWN') geoParts.push(String(x.city));
        const geoStr = geoParts.length ? geoParts.join(' · ') : '—';

        let actions = '';
        if (x.status === 'pending') {
          actions = `
            <button class="btn-sm ok status-btn" data-id="${esc(x.id)}" data-status="resolved">标记已修复</button>
            <button class="btn-sm status-btn" data-id="${esc(x.id)}" data-status="ignored" style="margin-left:4px">忽略</button>
          `;
        } else if (x.status === 'resolved') {
          actions = `<button class="btn-sm status-btn" data-id="${esc(x.id)}" data-status="pending">重置为待处理</button>`;
        } else {
          actions = `
            <button class="btn-sm ok status-btn" data-id="${esc(x.id)}" data-status="resolved">标记已修复</button>
            <button class="btn-sm status-btn" data-id="${esc(x.id)}" data-status="pending" style="margin-left:4px">重置</button>
          `;
        }

        const targetUrl = x.source_url || (x as { url?: string }).url || '';
        const safeUrl = safeHttpUrl(targetUrl);
        const urlCellHtml = safeUrl
          ? `<a href="${esc(safeUrl)}" target="_blank" rel="noopener noreferrer" class="url-cell" title="${esc(targetUrl)}">${esc(targetUrl)}</a>`
          : `<span class="url-cell" title="${esc(targetUrl)}">${esc(targetUrl)}</span>`;
        return `
          <tr>
            <td style="font-family:var(--mono)">#${esc(x.id)}</td>
            <td><span style="font-weight:600;color:${getBrandColor(x.platform || 'unknown')}">${esc(formatHumanLabel(x.platform || 'unknown'))}</span></td>
            <td>
              <div style="display:flex;align-items:center;gap:6px">
                ${urlCellHtml}
                <button class="btn-sm cp-btn" data-url="${esc(targetUrl)}" style="font-size:10px;padding:1px 5px">复制</button>
              </div>
            </td>
            <td><span class="badge" style="background:var(--l);font-family:var(--mono)">${esc(x.error_code || '—')}</span></td>
            <td style="font-size:11px;color:var(--m)"><span title="${esc(geoStr)}">${esc(geoStr)}</span></td>
            <td style="text-align:center;font-weight:700;font-family:var(--mono)">${fmt(x.report_count)}</td>
            <td class="muted" style="font-size:11px">${esc(String(x.last_reported_at || x.first_reported_at || '').replace('T', ' ').slice(0, 19))}</td>
            <td><span class="badge ${stCls}">${stTxt}</span></td>
            <td style="text-align:right;white-space:nowrap">${actions}</td>
          </tr>
        `;
      })
      .join('');

    // Bind Feedback Status Update Actions
    tbody.querySelectorAll('.status-btn').forEach((btn) => {
      (btn as HTMLButtonElement).onclick = async () => {
        const id = Number((btn as HTMLElement).dataset.id);
        const status = (btn as HTMLElement).dataset.status || 'pending';
        const token = this.token;
        if (!token || !Number.isSafeInteger(id) || !['resolved', 'ignored', 'pending'].includes(status)) return;

        const statusLabel = status === 'resolved' ? '已修复' : status === 'ignored' ? '已忽略' : '待处理';
        if (
          typeof window !== 'undefined' &&
          typeof window.confirm === 'function' &&
          !window.confirm(`确认将反馈 #${id} 的状态修改为「${statusLabel}」吗？`)
        ) {
          return;
        }

        (btn as HTMLButtonElement).disabled = true;
        const origText = btn.textContent;
        btn.textContent = '同步中…';
        const rowButtons = btn.closest('tr')?.querySelectorAll<HTMLButtonElement>('.status-btn');
        rowButtons?.forEach((button) => { button.disabled = true; });
        this.busy(1);

        try {
          await updateFeedbackStatus(token, id, status);
          if (this.token !== token || !this.snapshot) return;
          if (this.snapshot.feedback) {
            const target = this.snapshot.feedback.find((r) => r.id === id);
            if (target) {
              target.status = status as 'pending' | 'resolved' | 'ignored';
              target.resolved_at = status === 'resolved' ? new Date().toISOString() : null;
            }
          }
          this.updatePendingBadge(buildFeedbackSlice(this.snapshot, {}).counts.pending);
          this.renderFeedbackView();
        } catch (err) {
          btn.textContent = origText;
          (btn as HTMLButtonElement).disabled = false;
          if (this.token === token && !this.handleAuthError(err)) this.notice('更新反馈失败：' + (err as Error).message);
        } finally {
          rowButtons?.forEach((button) => { button.disabled = false; });
          this.busy(-1);
        }
      };
    });

    // Copy URL
    tbody.querySelectorAll('.cp-btn').forEach((btn) => {
      (btn as HTMLElement).onclick = () => {
        const url = (btn as HTMLElement).dataset.url || '';
        if (!navigator.clipboard || !url) { this.notice('当前无法访问剪贴板，可从链接单元格手动复制。'); return; }
        navigator.clipboard.writeText(url).then(() => {
          const o = btn.textContent;
          btn.textContent = '已复制';
          setTimeout(() => { btn.textContent = o; }, 1200);
        }).catch(() => this.notice('复制失败，请手动选中链接。'));
      };
    });
  }

  private pageButtons(id: string, offset: number, total: number, turn: (offset: number) => void): void {
    const bar = document.getElementById(id)!;
    bar.hidden = total <= PAGE_SIZE;
    if (bar.hidden) { bar.replaceChildren(); return; }
    bar.innerHTML = '<button type="button" class="ghost btn-sm">上一页</button> ' +
      '<span class="muted">' + fmt(offset + 1) + '–' + fmt(Math.min(offset + PAGE_SIZE, total)) + ' / ' + fmt(total) + '</span> ' +
      '<button type="button" class="ghost btn-sm">下一页</button>';
    const [previous, next] = bar.querySelectorAll('button');
    previous.disabled = offset === 0;
    next.disabled = offset + PAGE_SIZE >= total;
    previous.onclick = () => { turn(Math.max(0, offset - PAGE_SIZE)); bar.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus(); };
    next.onclick = () => { turn(offset + PAGE_SIZE); bar.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus(); };
  }

  private renderSecurityView(): void {
    if (!this.snapshot) return;
    const params = this.getFilterParams('security');
    const qSlice = buildQuarantineSlice(this.snapshot, { ...params, limit: PAGE_SIZE, offset: this.quarantineOffset });
    this.pageButtons('quarantinePager', this.quarantineOffset, qSlice.totalRecords, (next) => {
      this.quarantineOffset = next;
      this.renderSecurityView();
    });
    const ov = this.currentSlice?.overview;
    const b = this.currentSlice?.breakdowns || {};
    const d = this.currentSlice?.distributions;

    const rateLimitedCount = ov?.rate_limited ?? 0;
    const resolveReq = ov?.resolve_request || 0;
    const normalizedRate = resolveReq > 0 ? (rateLimitedCount / resolveReq * 1000).toFixed(1) : undefined;

    const apiReq = d ? countNamed(d.channels, 'api') : 0;
    const pluginReq = d ? countNamed(d.channels, 'plugin') : 0;

    // Security KPIs
    const kpiEl = document.getElementById('securityKpis');
    if (kpiEl) {
      const secKpis = [
        { label: '429 速率拦截 (Count)', val: fmt(rateLimitedCount), sub: 'HTTP 429 限流事件', color: rateLimitedCount > 0 ? 'var(--w)' : 'var(--t)' },
        { label: '429 拦截率 (Normalized)', val: normalizedRate ? `${normalizedRate} / 1k req` : '—', sub: '429 与解析请求量的比值', color: Number(normalizedRate) > 5 ? 'var(--r)' : 'var(--g)' },
        { label: '隔离存证拦截 (Events)', val: fmt(qSlice.totalEvents), sub: '进入隔离的事件次数', color: 'var(--r)' },
        { label: '隔离取证日志 (Records)', val: fmt(qSlice.totalRecords), sub: '沉淀至风控沙盒的记录条目', color: 'var(--a)' },
        { label: '开放 API 调用 (Product)', val: fmt(apiReq), sub: '正常产品流量 · 非安全攻击', color: 'var(--t)' },
        { label: '播放器插件流量 (Product)', val: fmt(pluginReq), sub: '正常插件调用 · 非安全攻击', color: 'var(--t)' },
      ];
      kpiEl.innerHTML = secKpis
        .map(
          (k) => `
          <div class="card kpi-card">
            <div class="kpi-label">${esc(k.label)}</div>
            <div class="kpi-val" style="color:${k.color}">${esc(k.val)}</div>
            <div class="kpi-sub">${esc(k.sub)}</div>
          </div>
        `,
        )
        .join('');
    }

    const scopeEl = document.getElementById('securityScope');
    if (scopeEl) {
      scopeEl.textContent = '安全风控与隔离取证仅支持日期、目标平台及地域筛选；Channel 与 Client 为正常产品流量维度，不作用于安全防护层。';
      scopeEl.style.display = 'block';
    }

    const badge = document.getElementById('quarantineCountBadge');
    if (badge) badge.textContent = `${fmt(qSlice.totalRecords)} 条记录 · ${fmt(qSlice.totalEvents)} 次拦截`;

    // Render timeseries trend bars
    const trendItems = (qSlice.timeseries || []).map((t) => ({ name: t.date, count: t.events }));
    this.renderBars('quarantineTrendBars', trendItems);

    // Summary bars by reason
    this.renderBars('quarantineSummary', qSlice.reasons || []);
    this.renderBars('rateBars', b['rate_limit_endpoint'] || []);

    const tbody = document.getElementById('quarantineRows');
    if (!tbody) return;

    if (qSlice.quarantine.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:24px;color:var(--m)">当前筛选范围内无拦截记录</td></tr>';
      return;
    }

    tbody.innerHTML = qSlice.quarantine
      .map((row: QuarantineRow) => {
        const geoParts: string[] = [];
        if (row.country && row.country !== 'UNKNOWN') geoParts.push(formatCountry(row.country));
        if (row.region && row.region !== 'UNKNOWN') geoParts.push(formatRegion(row.region));
        if (row.city && row.city !== 'UNKNOWN') geoParts.push(String(row.city));
        const geoStr = geoParts.length ? geoParts.join(' · ') : '—';
        const clientSummary = row.client_info || row.user_agent || '—';

        return `
          <tr>
            <td style="font-family:var(--mono);font-size:11px">${esc(row.incident_date)}</td>
            <td><span class="badge" style="background:color-mix(in srgb,var(--r) 15%,var(--p));color:var(--r)">${esc(row.reason)}</span></td>
            <td style="font-size:11px;color:var(--m)">${esc(geoStr)}</td>
            <td style="font-family:var(--mono);font-size:11px;max-width:140px;overflow:hidden;text-overflow:ellipsis" title="${esc(clientSummary)}">${esc(clientSummary)}</td>
            <td><span style="font-weight:600;color:${getBrandColor(row.platform || '')}">${esc(row.platform || row.endpoint || '—')}</span></td>
            <td style="text-align:center;font-weight:700;font-family:var(--mono)">${fmt(row.count)}</td>
            <td style="text-align:right">
              <button class="btn-sm view-forensic-btn" data-id="${esc(row.id)}">查看报文</button>
            </td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll('.view-forensic-btn').forEach((btn) => {
      (btn as HTMLElement).onclick = () => {
        const id = Number((btn as HTMLElement).dataset.id);
        const target = qSlice.quarantine.find((r) => r.id === id);
        if (target) {
          this.openForensicModal(target);
        }
      };
    });
  }

  private openForensicModal(row: QuarantineRow): void {
    const modal = document.getElementById('forensicModal');
    const content = document.getElementById('forensicContent');
    if (!modal || !content) return;

    let details = row.details_json || row.forensic_details;
    if (details) {
      try {
        const parsed = JSON.parse(details);
        details = JSON.stringify(parsed, null, 2);
      } catch {
        // Keep raw text
      }
    } else {
      details = JSON.stringify(row, null, 2);
    }

    content.textContent = details;
    modal.style.display = 'flex';
  }
}
