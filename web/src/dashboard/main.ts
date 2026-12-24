/**
 * PlaylistOut Analytics & Review Maintainer Dashboard
 * Complete client-side application with authentication, in-memory slice engine,
 * interactive feedback status mutation, and forensic telemetry inspection.
 */

import { fetchSnapshot, updateFeedbackStatus, DashboardApiError } from './api';
import { getAuthToken, saveAuthToken, clearAuthToken, verifyAuthToken, isRemembered } from './auth';
import {
  buildAnalyticsSlice,
  LATENCY_BUCKET_ORDER,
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
  DauCompareMode,
  FilterDimension,
  FilterParams,
} from './types';
import { PAGE_FILTER_CAPABILITIES } from './types';
import { panel, PAGES, shellStart } from './layout';
import { DIMENSIONS, isPage, readDashboardRoute, writeDashboardRoute, type DashboardHandoff, type DashboardRenderer, type PageId } from './view-state';
import { geoMarker } from './geo';
import { countDelta, rateDelta, columnsForBuckets, describeCell, LOW_SAMPLE, platformMovers, securityPoints, snapshotStatus, text as esc, trendPoints, webTraffic, type PlotPoint } from './visuals';
import { renderPlot } from './plot';
import theme from './theme.css?inline';
import base from './base.css?inline';
import journalTokens from '../design/tokens.css?inline';

import { safeHttpUrl, attachLogoFallback, fmt, pct, countNamed, COUNTRY_META, PROVINCE_NAMES, getBrandColor, formatHumanLabel, formatBrowserLabel, formatDeviceLabel, formatOsLabel, formatReferrerLabel } from './labels';
export { safeHttpUrl, getBrandColor, formatHumanLabel } from './labels';

const PAGE_SIZE = 25;
const channelLabel = (channel: string): string => ['unknown', 'none'].includes(channel) ? '未识别渠道' : formatHumanLabel(channel);

export class DashboardApp implements DashboardRenderer {
  private container: HTMLElement;
  private token: string | null = null;
  private snapshot: AnalyticsSnapshot | null = null;
  private currentSlice: AnalyticsSlice | null = null;
  private sliceSnapshot: AnalyticsSnapshot | null = null;
  private sliceKey = '';
  private excludeMy = false;
  private currentFbStatus = 'pending';
  private currentFbSort: 'recent' | 'frequent' | 'oldest_pending' = 'recent';
  private currentFbErrorCode = '';
  private currentPage: PageId = 'overview';
  private routeListeners?: AbortController;
  private activePreset = '7';
  private themeListener?: AbortController;
  private matrixMetric = 'success';
  private clientSort = 'requests';
  private fromDate = '';
  private toDate = '';
  private comparePeriods = true;
  private dauCompareMode: DauCompareMode = 'auto';
  private selectedIntegrationClient = '';
  private actionsInFlight = 0;
  private feedbackOffset = 0;
  private quarantineOffset = 0;
  private quarantineReason = '';
  private choice = {
    input: 'requested_type',
    output: 'export_format',
    environment: 'devices',
    webGeo: 'country',
    webGeoView: 'bar',
    requestGeo: 'country',
    dauGeo: 'country',
    failure: 'failure_code',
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
      this.renderDashboard();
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
    this.routeListeners?.abort();
    this.themeListener?.abort();
    document.getElementById('dashboard-injected-styles')?.remove();
    delete document.documentElement.dataset.theme;
    this.token = null;
    this.snapshot = null;
    this.sliceSnapshot = null;
    this.currentSlice = null;
    this.container.replaceChildren();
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
      style.textContent = journalTokens + base + theme;
      if (typeof window.matchMedia === 'function') {
        const dark = window.matchMedia('(prefers-color-scheme: dark)');
        const applyScheme = () => { document.documentElement.dataset.theme = dark.matches ? 'dark' : 'light'; };
        applyScheme();
        this.themeListener = new AbortController();
        dark.addEventListener('change', applyScheme, { signal: this.themeListener.signal });
      }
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
        this.renderLogin(`验证异常：${(err as Error).message}`);
      }
    };
  }

  private renderDashboard(): void {
    if (!this.snapshot) return;

    this.container.innerHTML = `
      ${shellStart()}



        <section class="page" id="page-overview" aria-labelledby="pageTitle">
          <div id="overviewSummary" class="summary-line"></div>
          <div id="overviewKpis" class="kpis"></div>
          <div class="grid2">
            ${panel('解析结果与失败率', '零线上方成功、下方失败 · 两侧同一计数尺度', '<div id="overviewTrend"></div>', { className: 'plot-panel' })}
            ${panel('需要关注', '可直接打开诊断或处理队列', '<div id="overviewAlerts" class="event-list"></div>')}
          </div>
          <div class="grid2">
            ${panel('平台 × 接入渠道', '成功率和请求量 · 点选一个组合查看失败原因', '<div id="resolveMatrix"></div>', {
              action: '<label class="muted">显示 <select id="matrixMetric" class="mini"><option value="success">成功率</option><option value="requests">请求数</option><option value="failures">失败数</option></select></label>',
            })}
            ${panel('平台变化', '按对整体变化的贡献排序', '<div id="platformMovers"></div>')}
          </div>
          <details class="panel" id="qualityDetails">
            <summary>数据健康检查 <span id="qualitySummary" class="muted"></span></summary>
            <div id="qualityChecks" class="plot-spaced"></div>
          </details>
        </section>




        <section class="page" id="page-usage" aria-labelledby="pageTitle">
          <div id="usageKpis" class="kpis"></div>
          <div class="grid2 equal">
            ${panel('音乐平台排行', '按解析请求计数', '<div id="usagePlatformBars" class="bars"></div>')}
            ${panel('提供了什么输入？', '请求对象类型与实际输入方式分别统计', '<div id="requestedTypeBars" class="bars"></div>', {
              action: '<div class="view-switch" data-choice="input"><button class="active" data-key="requested_type">请求对象</button><button data-key="input_type">输入方式</button></div>',
            })}
          </div>
          <div class="grid2 equal">
            ${panel('导出歌单规模', '仅包含记录了曲目数的导出动作', '<div id="exportSizePlot" class="viz-compact"></div>')}
            ${panel('导出与复制偏好', '格式按各自操作统计，可重复', '<div id="outputFormatBars" class="bars"></div>', {
              action: '<div class="view-switch" data-choice="output"><button class="active" data-key="export_format">文件格式</button><button data-key="clipboard_mode">复制模式</button></div>',
            })}
          </div>
          ${panel('跨平台迁移跳转', '仅记录唤起或交接动作，不代表对方已导入', '<div class="grid2 equal"><div><h4>跳转目的地</h4><div id="usageMigrationBars" class="bars"></div></div><div><h4>来源服务商</h4><div id="usageMigrationProviderBars" class="bars"></div></div></div>', { id: 'migrationPanel' })}
          ${panel('解析请求来自哪里？', '按有地域记录的解析请求计数，不是官网访客', '<div id="requestGeoBars" class="bars"></div>', {
            action: '<div class="view-switch" data-choice="requestGeo"><button class="active" data-key="country">国家 / 地区</button><button data-key="region">中国省级地区</button></div>',
          })}
        </section>


        <!-- 2. 待审歌单 (Feedback) -->
        <section class="page ${this.currentPage === 'feedback' ? 'active' : ''}" id="page-feedback">
          <div class="section">
            <div>
              <h2>上报队列</h2>
              <div class="muted">选择状态或错误分类。筛选日期按最近一次上报计算。</div>
            </div>
            <div class="list-tools">
              <div class="list-tools" aria-label="反馈状态">
                <button class="ghost fb-tab ${this.currentFbStatus === 'pending' ? 'active' : ''}" data-fb-status="pending">待处理 (<span id="fbCountPending">0</span>)</button>
                <button class="ghost fb-tab ${this.currentFbStatus === 'all' ? 'active' : ''}" data-fb-status="all">全部 (<span id="fbCountAll">0</span>)</button>
                <button class="ghost fb-tab ${this.currentFbStatus === 'resolved' ? 'active' : ''}" data-fb-status="resolved">已修复 (<span id="fbCountResolved">0</span>)</button>
                <button class="ghost fb-tab ${this.currentFbStatus === 'ignored' ? 'active' : ''}" data-fb-status="ignored">已忽略 (<span id="fbCountIgnored">0</span>)</button>
              </div>
              <div class="list-tools">
                <select id="feedbackSort" aria-label="反馈排序" class="ghost" style="padding:2px 8px;font-size:12px;border-radius:6px;cursor:pointer">
                  <option value="recent">最近上报</option>
                  <option value="frequent">上报最频繁</option>
                  <option value="oldest_pending">最早未处理</option>
                </select>
                <select id="feedbackErrorCode" aria-label="反馈错误分类" class="ghost" style="padding:2px 8px;font-size:12px;border-radius:6px;cursor:pointer">
                  <option value="">全部错误分类 (All Errors)</option>
                </select>
                <button id="reloadFeedbackBtn" class="ghost">刷新列表</button>
              </div>
            </div>
          </div>
          <div id="feedbackKpis" class="kpis"></div>
          <div id="feedbackPriority" class="list-tools plot-spaced"></div>
          <div class="panel">
            <div class="table-wrap mobile-records">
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
            <div class="pager" id="feedbackPager"></div>
          </div>
        </section>



        <section class="page" id="page-web" aria-labelledby="pageTitle">
          <div id="webKpis" class="kpis"></div>
          ${panel('官网流量趋势', '页面浏览量与日去重访客 · 只计 Web 渠道', '<div id="websiteTrend"></div><p class="muted" id="webHourNote" hidden>小时访客数表示该小时首次计入当日的访客，不是小时独立访客或在线人数。</p>', { className: 'plot-panel' })}
          <div class="grid2 equal">
            ${panel('访问来源', '按访问事件，不按独立访客计数', '<p id="webReferrerScope" class="muted" hidden>该分布只按日期筛选，不与所选地区交叉统计。</p><div id="referrerBars" class="bars"></div>')}
            ${panel('访问环境', 'Web 请求和事件的环境分布，不等于访客人数', '<p id="webEnvironmentScope" class="muted" hidden>该分布只按日期筛选，不与所选地区交叉统计。</p><div id="webEnvironmentBars" class="bars"></div>', {
              action: '<div class="view-switch" data-choice="environment"><button class="active" data-key="devices">设备</button><button data-key="browsers">浏览器</button><button data-key="operatingSystems">系统</button></div>',
            })}
          </div>
          ${panel('访客地区', '仅计官网日去重访客 · 多日为累计访客人次', '<div id="webGeoBars" class="bars"></div>', {
            action: '<div class="view-switch" data-choice="webGeo"><button class="active" data-key="country">国家 / 地区</button><button data-key="region">中国省级地区</button></div><div class="view-switch" data-choice="webGeoView"><button class="active" data-key="bar">排行</button><button data-key="table">表格</button></div>',
          })}
        </section>




        <section class="page" id="page-reliability" aria-labelledby="pageTitle">
          <div id="reliabilityKpis" class="kpis"></div>
          <div class="grid2">
            ${panel('解析质量走势', '看失败次数和失败率是否在同一时间变化', '<div id="reliabilityTrend"></div>', { className: 'plot-panel' })}
            ${panel('解析失败诊断', '分类口径各自独立，不能相加', '<div id="failureBreakdownBars" class="bars"></div>', {
              action: '<div class="view-switch" data-choice="failure"><button class="active" data-key="failure_code">错误码</button><button data-key="failure_reason">原因</button><button data-key="failure_stage">阶段</button></div>',
            })}
          </div>
          <div class="grid2 equal">
            ${panel('解析耗时分布', '仅统计有耗时记录的解析请求 · 固定耗时区间', '<div id="latencyPlot" class="viz-compact"></div>')}
            ${panel('最先查哪些平台？', '按失败数排序，点击缩小诊断范围', '<div id="failurePlatforms"></div>')}
          </div>
          <details class="panel">
            <summary>调度路径与调用端点</summary>
            <div class="grid2 equal">
              <div><h4>服务商失败路径</h4><div id="providerBars" class="bars"></div></div>
              <div><h4>解析端点调用量（含成功）</h4><div id="endpointBars" class="bars"></div></div>
            </div>
          </details>
        </section>



        <section class="page" id="page-integrations" aria-labelledby="pageTitle">
          <div id="integrationKpis" class="kpis"></div>
          ${panel('接入客户端', '按渠道和客户端区分 · 点查看版本与宿主', `
            <div class="table-wrap mobile-records">
              <table aria-label="接入端解析表现">
                <thead><tr><th>客户端</th><th>渠道</th><th>解析请求</th><th>成功率</th><th>失败</th><th>对比上期</th><th>操作</th></tr></thead>
                <tbody id="integrationClientRows"></tbody>
              </table>
            </div>`, {
              action: '<label class="muted">排序 <select id="clientSort" class="mini"><option value="requests">解析量</option><option value="failures">失败量</option><option value="rate">成功率（低到高）</option></select></label>',
            })}
          ${panel('选中客户端的环境', '仅含实际记录到版本或宿主的事件，并非安装数', `
            <div id="clientDrilldownLabel" class="summary-line"></div>
            <div class="grid2 equal">
              <div><h4>版本</h4><div id="clientVersionBars" class="bars"></div></div>
              <div><h4>宿主系统</h4><div id="clientHostBars" class="bars"></div></div>
            </div>`, { id: 'clientDrilldownPanel', action: '<button type="button" id="diagnoseClient" class="mini">查看该端解析质量 →</button>' })}
          <button type="button" id="seeMigration" class="mini">查看跨平台跳转 →</button>
        </section>

        <!-- 6. 安全风控 (Security) -->
        <section class="page ${this.currentPage === 'security' ? 'active' : ''}" id="page-security">
          <div id="securityScope" class="scope-note" hidden></div>
          <div id="securityKpis" class="kpis"></div>
          <div class="grid2">
            ${panel('隔离事件趋势', '按 UTC 统计每个时间段的事件次数', '<div id="quarantinePlot" class="viz-compact"></div>')}
            ${panel('隔离原因', '按拦截事件计数', '<div id="quarantineSummary" class="bars"></div>', {
              action: '<label class="muted">原因 <select id="quarantineReason" class="mini" aria-label="隔离原因"></select></label>',
            })}
          </div>
          ${panel('429 限流端点', '端点和地域没有联合记录，地区筛选不作用于本图', '<div id="rateBars" class="bars"></div>')}
          ${panel('隔离记录', '来自当前快照；记录条数与拦截次数不是同一指标', `
            <div class="table-wrap mobile-records"><table aria-label="隔离取证记录">
              <thead><tr><th>发生时间 · UTC</th><th>原因</th><th>来源地区</th><th>客户端</th><th>目标平台或端点</th><th>次数</th><th>操作</th></tr></thead>
              <tbody id="quarantineRows"></tbody>
            </table></div>
            <div class="pager" id="quarantinePager"></div>`, {
              action: '<span class="muted" id="quarantineCountBadge"></span>',
            })}
        </section>

        <section class="page" id="page-dau" aria-labelledby="pageTitle">
          <div id="dauKpis" class="kpis"></div>
          ${panel('每日活跃趋势', 'Web、插件、CLI 按各自作用域每日去重，跨端不合并身份', '<div id="dauTrend"></div><div id="dauScopeBanner" class="muted plot-spaced"></div>', {
            action: '<label class="muted">基准 <select id="dauCompareSelect" class="mini" aria-label="活跃对比基准"></select></label><button class="mini" id="dauSemanticsBtn" type="button">统计口径</button>',
          })}
          <div class="grid2 equal">
            ${panel('活跃渠道构成', '不是平台用户人数，API 不计入活跃', '<div id="dauComposition" class="bars"></div>')}
            ${panel('首次活跃小时', '首次计入当天活跃的小时，并非同时在线', '<div id="dauHourPlot" class="viz-compact"></div>')}
          </div>
          ${panel('各接入端活跃', '点查看接入端可联动趋势和地域', `
            <div class="table-wrap mobile-records"><table aria-label="各端活跃表现">
            <thead><tr><th>接入端</th><th>渠道</th><th id="dauColLabel">活跃人次</th><th id="dauCompareCol">前一期</th><th>占比</th><th>操作</th></tr></thead>
            <tbody id="dauClientRows"></tbody></table></div>`)}
          ${panel('活跃地区', '仅含已记录地区的活跃人次；多日相加，跨端不去重', '<div id="dauGeoBars" class="bars"></div>', {
            action: '<div class="view-switch" data-choice="dauGeo"><button class="active" data-key="country">国家 / 地区</button><button data-key="region">中国省级地区</button></div>',
          })}
          <dialog id="dauSemanticsModal" aria-labelledby="dauSemanticsTitle">
            <div class="modal-title"><h3 id="dauSemanticsTitle">如何解读活跃人次</h3><form method="dialog"><button class="mini">关闭</button></form></div>
            <ul>
              <li>Web 按 UTC 日去重访客；CLI 与插件按 UTC 日和接入作用域去重。跨天、跨端都不能认定为同一个人。</li>
              <li>同一用户可能先后被计入网页与插件，两端相加显示为“人次”。开放 API 没有相同口径，不计入。</li>
              <li>CLI 与插件可由约定的活跃事件或实际使用触发统计；未上报或统计上线前的活动不在其中。</li>
              <li>今日同期优先使用最后一个已完成的 UTC 小时作为比较点。按地区筛选时没有小时时序。</li>
              <li>首次活跃时段不是上线人数。多日平均只概括已完整记录的统计日。</li>
            </ul>
          </dialog>
        </section>

        <dialog id="forensicModal" aria-labelledby="forensicTitle">
          <div class="modal-title"><h3 id="forensicTitle">隔离取证明细</h3><form method="dialog"><button class="mini">关闭</button></form></div>
          <pre id="forensicContent" style="white-space:pre-wrap;overflow-wrap:anywhere;font:11px/1.6 var(--mono)"></pre>
        </dialog>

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
      </div>
      </div>
    `;

    attachLogoFallback(this.container);
    this.bindEvents();
    this.restoreRoute();
  }


  private bindEvents(): void {
    this.routeListeners?.abort();
    const { signal } = (this.routeListeners = new AbortController());
    window.addEventListener('hashchange', () => this.restoreRoute(), { signal });

    document.querySelectorAll<HTMLAnchorElement>('.tab[data-page]').forEach((link) => {
      link.onclick = (event) => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        const page = link.dataset.page || '';
        if (isPage(page)) this.switchPage(page);
      };
    });

    const nav = document.getElementById('navMenu') as HTMLButtonElement;
    nav.onclick = () => this.toggleNavigation(nav.getAttribute('aria-expanded') !== 'true');
    document.getElementById('navBackdrop')!.onclick = () => this.toggleNavigation(false);
    window.addEventListener('resize', () => {
      if (window.innerWidth > 760) this.toggleNavigation(false, false);
    }, { signal });
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      if (nav.getAttribute('aria-expanded') === 'true') this.toggleNavigation(false);
      this.container.querySelectorAll<HTMLDetailsElement>('.insights-popover[open]').forEach((menu) => {
        menu.open = false;
        menu.querySelector('summary')?.focus();
      });
    }, { signal });
    document.addEventListener('click', (event) => {
      this.container.querySelectorAll<HTMLDetailsElement>('.insights-popover[open]').forEach((menu) => {
        if (event.target instanceof Node && !menu.contains(event.target)) menu.open = false;
      });
    }, { signal });

    document.querySelectorAll<HTMLButtonElement>('[data-range]').forEach((btn) => {
      btn.onclick = () => {
        this.setPreset(btn.dataset.range || '7');
        this.closeMenu('dateMenu');
      };
    });
    document.getElementById('comparePeriods')!.onclick = () => {
      this.comparePeriods = !this.comparePeriods;
      this.applyFilters();
    };

    const dateMenu = document.getElementById('dateMenu') as HTMLDetailsElement;
    dateMenu.ontoggle = () => {
      if (dateMenu.open) this.setDateInputs(this.fromDate, this.toDate);
    };
    const single = document.getElementById('singleDateInput') as HTMLInputElement;
    single.onchange = () => {
      if (single.value && single.checkValidity()) {
        this.setDateInputs(single.value, single.value);
        this.markPreset('');
        this.applyFilters();
        this.closeMenu('dateMenu');
      }
    };
    document.getElementById('filterPrevDayBtn')!.onclick = () => this.stepDay(-1);
    document.getElementById('filterNextDayBtn')!.onclick = () => this.stepDay(1);
    document.getElementById('applyDateRangeBtn')!.onclick = () => {
      const from = document.getElementById('fromDateInput') as HTMLInputElement;
      const to = document.getElementById('toDateInput') as HTMLInputElement;
      const error = document.getElementById('dateError')!;
      error.hidden = true;
      if (!from.value || !to.value || !from.checkValidity() || !to.checkValidity() || from.value > to.value) {
        error.textContent = '请选择有效的开始日与结束日，开始不得晚于结束。';
        error.hidden = false;
        return;
      }
      this.setDateInputs(from.value, to.value);
      this.markPreset('');
      this.applyFilters();
      this.closeMenu('dateMenu');
    };
    this.bindDimensionControls();
    document.getElementById('finishFiltersBtn')!.onclick = () => this.closeMenu('dimensionMenu');
    document.getElementById('resetFiltersBtn')!.onclick = () => {
      this.clearDimensions();
      this.excludeMy = false;
      this.applyFilters();
    };
    const exclude = document.getElementById('switchExcludeMy') as HTMLInputElement;
    exclude.onchange = () => {
      this.excludeMy = exclude.checked;
      if (this.excludeMy && this.dimension('country').value === 'MY') {
        this.dimension('country').value = '';
        this.dimension('region').value = '';
      }
      this.applyFilters();
    };

    const refresh = document.getElementById('refreshCloudBtn') as HTMLButtonElement;
    refresh.onclick = async () => {
      if (!this.token || refresh.disabled) return;
      const token = this.token;
      refresh.disabled = true;
      refresh.textContent = '同步中…';
      this.busy(1);
      this.notice('');
      try {
        const snapshot = await fetchSnapshot(token);
        if (this.token !== token) return;
        this.snapshot = snapshot;
        this.applyFilters();
        this.closeMenu('dataMenu');
      } catch (err) {
        if (this.token === token && !this.handleAuthError(err)) this.notice('刷新失败，仍显示上一次快照：' + (err as Error).message);
      } finally {
        this.busy(-1);
        refresh.disabled = false;
        refresh.textContent = '刷新云端数据';
      }
    };
    document.getElementById('logoutBtn')!.onclick = () => this.exitDashboard();

    document.querySelectorAll<HTMLButtonElement>('.fb-tab').forEach((btn) => {
      btn.onclick = () => {
        this.currentFbStatus = btn.dataset.fbStatus || 'pending';
        this.feedbackOffset = 0;
        this.renderFeedbackView();
      };
    });
    const fbSort = document.getElementById('feedbackSort') as HTMLSelectElement;
    fbSort.onchange = () => {
      this.currentFbSort = fbSort.value as typeof this.currentFbSort;
      this.feedbackOffset = 0;
      this.renderFeedbackView();
    };
    const fbErr = document.getElementById('feedbackErrorCode') as HTMLSelectElement;
    fbErr.onchange = () => {
      this.currentFbErrorCode = fbErr.value;
      this.feedbackOffset = 0;
      this.renderFeedbackView();
    };
    document.getElementById('reloadFeedbackBtn')!.onclick = () => refresh.click();
    const reason = document.getElementById('quarantineReason') as HTMLSelectElement;
    reason.onchange = () => {
      this.quarantineReason = reason.value;
      this.quarantineOffset = 0;
      this.renderSecurityView();
    };

    for (const id of ['forensicModal', 'dauSemanticsModal']) {
      const modal = document.getElementById(id) as HTMLDialogElement;
      modal.onclick = (event) => {
        if (event.target === modal) {
          const box = modal.getBoundingClientRect();
          if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) modal.close();
        }
      };
    }
    document.getElementById('dauSemanticsBtn')!.onclick = () =>
      (document.getElementById('dauSemanticsModal') as HTMLDialogElement).showModal();

    this.container.querySelectorAll<HTMLButtonElement>('[data-choice] button').forEach((btn) => {
      btn.onclick = () => {
        const group = btn.closest<HTMLElement>('[data-choice]')!;
        const key = group.dataset.choice as keyof typeof this.choice;
        if (btn.dataset.key) this.choice[key] = btn.dataset.key;
        this.syncChoice(key);
        this.renderActiveView();
        btn.focus({ preventScroll: true });
      };
    });
    const matrix = document.getElementById('matrixMetric') as HTMLSelectElement | null;
    if (matrix) {
      matrix.value = this.matrixMetric;
      matrix.onchange = () => { this.matrixMetric = matrix.value; this.renderMatrix(); };
    }
    const clientSort = document.getElementById('clientSort') as HTMLSelectElement;
    clientSort.value = this.clientSort;
    clientSort.onchange = () => { this.clientSort = clientSort.value; this.renderIntegrationsTab(); };
    document.getElementById('layoutToggle')!.onclick = this.switchView;
    document.getElementById('seeMigration')!.onclick = () => {
      this.switchPage('usage');
      document.getElementById('migrationPanel')?.scrollIntoView({ block: 'start' });
    };

  }

  private toggleNavigation(open: boolean, restoreFocus = true): void {
    const shell = this.container.querySelector<HTMLElement>('.insights-shell');
    const body = this.container.querySelector<HTMLElement>('.insights-body');
    const menu = document.getElementById('navMenu');
    if (!shell || !body || !menu) return;
    const wasOpen = menu.getAttribute('aria-expanded') === 'true';
    shell.classList.toggle('nav-open', open);
    menu.setAttribute('aria-expanded', String(open));
    body.inert = open;
    if (open) shell.querySelector<HTMLElement>('.tab.active')?.focus();
    else if (wasOpen && restoreFocus) menu.focus();
  }

  private closeMenu(id: string): void {
    const menu = document.getElementById(id) as HTMLDetailsElement | null;
    if (menu?.open) {
      menu.open = false;
      menu.querySelector('summary')?.focus({ preventScroll: true });
    }
  }

  private notice(message: string, kind: 'error' | 'success' = 'error'): void {
    const error = document.getElementById('globalError');
    if (error) {
      error.textContent = message;
      error.className = message ? (kind === 'error' ? 'alert-error' : 'operation-success') : '';
    }
  }

  private exitDashboard(message = ''): void {
    this.routeListeners?.abort();
    clearAuthToken();
    this.token = null;
    this.snapshot = null;
    this.currentSlice = null;
    this.sliceSnapshot = null;
    this.renderLogin(message);
  }

  private handleAuthError(err: unknown): boolean {
    if (!(err instanceof DashboardApiError) || (err.status !== 401 && err.status !== 403)) return false;
    this.exitDashboard('登录已失效或无权限，请重新验证。');
    return true;
  }

  private dimension(dim: FilterDimension): HTMLSelectElement {
    return document.getElementById('filter' + dim[0].toUpperCase() + dim.slice(1)) as HTMLSelectElement;
  }

  private selectDimension(dim: FilterDimension, value: string): void {
    const select = this.dimension(dim);
    if (value && !Array.from(select.options).some((o) => o.value === value)) select.add(new Option(formatHumanLabel(value), value));
    select.value = value;
  }

  private clearDimensions(): void {
    for (const dim of DIMENSIONS) this.dimension(dim).value = '';
  }

  private bindDimensionControls(): void {
    for (const dim of DIMENSIONS) {
      const select = this.dimension(dim);
      select.onchange = () => {
        if (dim === 'channel') this.dimension('client').value = '';
        if (dim === 'country') {
          this.dimension('region').value = '';
          if (select.value === 'MY') this.excludeMy = false;
        }
        if (dim === 'region' && select.value) this.selectDimension('country', 'CN');
        this.applyFilters();
      };
    }
  }

  private restoreRoute(): void {
    const route = readDashboardRoute(window.location.hash, this.isoDayOffset(0));
    if (route.preset) this.setPreset(route.preset, false);
    else {
      this.setDateInputs(route.filters.from || '', route.filters.to || '');
      this.markPreset('');
    }
    this.comparePeriods = route.compare;
    this.excludeMy = route.filters.exclude_my === true;
    this.clearDimensions();
    for (const dim of DIMENSIONS) this.selectDimension(dim, route.filters[dim] || '');
    if (this.dimension('country').value === 'MY') this.excludeMy = false;
    this.switchPage(route.page, 'replace');
  }

  private writeRoute(mode: 'replace' | 'push'): void {
    writeDashboardRoute(this.currentPage, this.activePreset, this.getFilterParams(), this.comparePeriods, mode);
  }

  private switchPage(page: PageId, mode: 'replace' | 'push' = 'push'): void {
    if (this.currentPage !== page) this.notice('');
    this.currentPage = page;
    this.toggleNavigation(false, false);
    const caps = PAGE_FILTER_CAPABILITIES[page];
    for (const dim of DIMENSIONS) {
      const field = this.container.querySelector<HTMLElement>(`.field[data-filter="${dim}"]`);
      if (field) field.hidden = !caps.supportedDimensions.includes(dim);
      if (!caps.supportedDimensions.includes(dim)) this.dimension(dim).value = '';
    }
    if (page === 'dau' && !['', 'web', 'cli', 'plugin'].includes(this.dimension('channel').value)) {
      this.dimension('channel').value = '';
      this.dimension('client').value = '';
    }
    const [title, question, group] = PAGES[page];
    document.title = `${title} · Playlist Out 洞察`;
    document.getElementById('pageTitle')!.textContent = title;
    document.getElementById('pageQuestion')!.textContent = question;
    document.getElementById('pageGroup')!.textContent = '洞察 / ' + group;
    document.getElementById('filterScopeNote')!.textContent = caps.scopeNote;
    document.getElementById('comparePeriods')!.hidden = !['overview', 'web', 'integrations', 'reliability'].includes(page);
    this.container.querySelectorAll<HTMLAnchorElement>('.tab').forEach((tab) => {
      const active = tab.dataset.page === page;
      tab.classList.toggle('active', active);
      if (active) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
    });
    this.container.querySelectorAll('.page').forEach((pg) => pg.classList.toggle('active', pg.id === 'page-' + page));
    this.applyFilters(mode);
    if (mode === 'push') window.scrollTo({ top: 0 });
  }

  private drillTo(page: PageId, params: FilterParams, date?: string): void {
    this.clearDimensions();
    for (const dim of DIMENSIONS) if (params[dim]) this.selectDimension(dim, params[dim]!);
    if (date) {
      this.setDateInputs(date, date);
      this.markPreset('');
    }
    this.switchPage(page);
  }

  private markPreset(name: string): void {
    this.activePreset = name;
    document.querySelectorAll('[data-range]').forEach((b) => {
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
    const f = this.fromDate;
    const t = this.toDate;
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
    } else if (name === 'daybefore' || name === 'day3') {
      from = to = this.isoDayOffset(name === 'daybefore' ? -2 : -3);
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
    const key = JSON.stringify(params);
    if (!this.currentSlice || this.sliceSnapshot !== this.snapshot || this.sliceKey !== key) {
      this.currentSlice = buildAnalyticsSlice(this.snapshot, params);
      this.sliceSnapshot = this.snapshot;
      this.sliceKey = key;
      this.feedbackOffset = 0;
      this.quarantineOffset = 0;
    }
    const slice = this.currentSlice;
    const state = snapshotStatus(this.snapshot.generatedAt, slice.dataQuality.latestDate);
    const badge = document.getElementById('snapshotBadge')!;
    badge.dataset.state = slice.dataQuality.status === 'error' ? 'error' : state;
    document.getElementById('snapshotLabel')!.textContent = badge.dataset.state === 'error' ? '数据待核对' :
      state === 'stale' ? '快照较旧' : state === 'unknown' ? '无快照日期' : '数据状态';
    const timestamp = this.snapshot.generatedAt ? new Date(this.snapshot.generatedAt) : null;
    document.getElementById('snapTime')!.textContent = timestamp && Number.isFinite(+timestamp)
      ? timestamp.toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : '—';
    document.getElementById('latestDate')!.textContent = slice.dataQuality.latestDate || '—';
    document.getElementById('comparePeriods')!.setAttribute('aria-pressed', String(this.comparePeriods));
    (document.getElementById('switchExcludeMy') as HTMLInputElement).checked = this.excludeMy;
    (document.getElementById('dateMenuBtn') as HTMLElement).classList.toggle('active', !['7', '30'].includes(this.activePreset));

    const auxRows = this.currentPage === 'feedback' ? this.snapshot.feedback || [] :
      this.currentPage === 'security' ? this.snapshot.quarantine || [] : [];
    const choicesFrom = (names: (string | null | undefined)[]) =>
      Array.from(new Set(names.filter((n): n is string => Boolean(n && n !== 'UNKNOWN')))).map((name) => ({ name, count: 0 }));
    const filters = slice.availableFilters;
    const fixedChannels = this.currentPage === 'dau' ? ['web', 'plugin', 'cli'] :
      ['web', 'cli', 'plugin', 'api', 'legacy_mixed', ...filters.channels.map((x) => x.name)];
    this.populateSelect('channel', choicesFrom(fixedChannels), params.channel);
    this.populateSelect('client', this.currentPage === 'dau' ? filters.dauClients : filters.clients, params.client);
    this.populateSelect('platform', choicesFrom(['netease', 'qqmusic', 'kugou', 'kuwo', 'qishui', 'migu',
      'spotify', 'applemusic', 'ytmusic', ...filters.platforms.map((x) => x.name), ...auxRows.map((x) => x.platform)]), params.platform);
    this.populateSelect('country', [...filters.countries, ...choicesFrom(auxRows.map((x) => x.country))], params.country);
    this.populateSelect('region', [...filters.regions, ...choicesFrom(auxRows.filter((x) => x.country === 'CN').map((x) => x.region))], params.region);
    this.dimension('region').disabled = Boolean(params.country && params.country !== 'CN');
    this.renderChips(params);
    this.updatePendingBadge();
    this.writeRoute(mode);
    this.renderActiveView();
  }

  private renderActiveView(): void {
    switch (this.currentPage) {
      case 'overview': this.renderOverviewTab(); break;
      case 'usage': this.renderUsageTab(); break;
      case 'web': this.renderWebTab(); break;
      case 'reliability': this.renderReliabilityTab(); break;
      case 'integrations': this.renderIntegrationsTab(); break;
      case 'feedback': this.renderFeedbackView(); break;
      case 'security': this.renderSecurityView(); break;
      case 'dau': this.renderDauTab(); break;
    }
  }

  private populateSelect(id: FilterDimension, items: CountItem[], currentVal = ''): void {
    const select = this.dimension(id);
    const names = Array.from(new Set(items.map((it) => it.name)));
    if (currentVal && !names.includes(currentVal)) names.push(currentVal);
    select.replaceChildren(new Option('全部', ''), ...names.map((value) => new Option(id === 'channel' ? channelLabel(value) : formatHumanLabel(value), value)));
    select.value = currentVal;
  }

  private renderChips(params: FilterParams): void {
    const slice = this.currentSlice!;
    const chips = document.getElementById('filterChips')!;
    const { from, to } = slice.filters;
    const utcToday = this.isoDayOffset(0);
    const items = [!from || !to ? '暂无日期 · UTC' : from === to ? from + ' · UTC' : from + ' 至 ' + to + ' · UTC'];
    if (this.activePreset === 'all') items.push('全部历史');
    if (to === utcToday) items.push('今日未结束');
    if (params.channel) items.push(channelLabel(params.channel));
    if (params.client) items.push(formatHumanLabel(params.client));
    if (params.platform) items.push(formatHumanLabel(params.platform));
    if (params.country) items.push(formatHumanLabel(params.country));
    if (params.region) items.push(formatHumanLabel(params.region));
    if (params.exclude_my) items.push('已排除马来西亚 · 部分维度为估算');
    chips.innerHTML = items.map((t) => `<span class="chip">${esc(t)}</span>`).join('');
    if (this.comparePeriods && ['overview', 'web', 'reliability', 'integrations'].includes(this.currentPage)) {
      const compare = document.createElement('span');
      compare.className = 'compare-note';
      compare.textContent = slice.comparison ?
        `对比 ${slice.comparison.from} 至 ${slice.comparison.to}` : '无可比完整上期';
      chips.append(compare);
    }
  }

  private syncChoice(key: keyof typeof this.choice): void {
    this.container.querySelectorAll<HTMLButtonElement>(`[data-choice="${key}"] button`).forEach((btn) => {
      const on = btn.dataset.key === this.choice[key];
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', String(on));
    });
  }

  private updatePendingBadge(): void {
    const pending = (this.snapshot?.feedback || []).filter((row) => row.status === 'pending' && (!this.excludeMy || row.country !== 'MY')).length;
    const badge = document.getElementById('navPendingBadge');
    if (badge) {
      badge.hidden = pending === 0;
      badge.textContent = fmt(pending);
    }
  }

  private renderBars(
    targetId: string,
    items: CountItem[],
    totalOverride?: number,
    colorOverride?: string,
    labelFormatter?: (name: string) => string,
    geoKind?: 'country' | 'region',
  ): void {
    const el = document.getElementById(targetId);
    if (!el) return;
    el.className = 'bars';
    if (!items || items.length === 0) {
      el.innerHTML = '<div style="color:var(--m);padding:8px 0;font-size:12px">暂无匹配数据</div>';
      return;
    }

    const total = totalOverride || items.reduce((acc, it) => acc + it.count, 0) || 1;
    const max = Math.max(1, ...items.map((item) => item.count));
    const html = items
      .map((it) => {
        const p = Math.min(100, Math.round((it.count / total) * 1000) / 10);
        const color = colorOverride || getBrandColor(it.name);
        const label = labelFormatter ? labelFormatter(it.name) : formatHumanLabel(it.name);
        return `
          <div class="bar">
            <div class="bn" title="${esc(label)}">
              ${geoKind ? '<span class="geo-name">' + geoMarker(it.name, geoKind) + '<span>' + esc(label) + '</span></span>' :
                '<span class="b-dot" aria-hidden="true" style="background:' + color + '"></span><span>' + esc(label) + '</span>'}
            </div>
            <div class="track"><div class="fill" style="width:${100 * it.count / max}%;background:${color}"></div></div>
            <div class="num"><span class="val">${fmt(it.count)}</span><span class="pct">${p}%</span></div>
          </div>
        `;
      })
      .join('');
    el.innerHTML = html;
  }

  private rankedTable(
    targetId: string,
    items: CountItem[],
    valLabel = '数量',
    labelFormatter?: (name: string) => string,
    geoKind?: 'country' | 'region',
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
        const c = geoKind ? 'var(--visit)' : getBrandColor(x.name);
        const lbl = labelFormatter ? labelFormatter(x.name) : formatHumanLabel(x.name);
        const count = Number(x.count || 0);
        const p = (count / total * 100).toFixed(1) + '%';
        const trackW = Math.max(2, Math.round((count / max) * 100));
        return `
          <tr>
            <td style="width:36px;text-align:center"><span class="rank-badge ${badgeCls}">#${rank}</span></td>
            <td><div style="display:flex;align-items:center;gap:6px">${geoKind ? '<span class="geo-name">' + geoMarker(x.name, geoKind) + '<strong>' + esc(lbl) + '</strong></span>' :
              '<span class="b-dot" aria-hidden="true" style="background:' + c + '"></span><strong>' + esc(lbl) + '</strong>'}</div></td>
            <td style="width:130px"><div style="display:flex;align-items:center;gap:6px"><div class="track" style="flex:1;height:6px"><div class="fill" style="width:${trackW}%;background:${c}"></div></div><span class="muted" style="font-size:10.5px;font-family:var(--mono);min-width:38px;text-align:right">${p}</span></div></td>
            <td style="width:90px;text-align:right;font-family:var(--mono);font-weight:700">${fmt(count)}</td>
          </tr>
        `;
      })
      .join('');
    el.innerHTML = `
      <div class="ranked-table-wrap"><table class="ranked-table">
        <thead><tr><th style="width:36px;text-align:center">#</th><th>${geoKind === 'country' ? '国家 / 地区' : geoKind === 'region' ? '中国省级地区' : '名称'}</th><th style="width:130px">占比分布</th><th style="width:90px;text-align:right">${esc(valLabel)}</th></tr></thead>
        <tbody>${rowsHtml}</tbody>
      </table></div>
    `;
  }



  private renderGeo(id: string, rows: CountItem[], kind: 'country' | 'region', mode = 'bar', unit = '次数', tone = 'var(--visit)'): void {
    const label = (name: string) => {
      const code = name.trim().toUpperCase();
      if (kind === 'region') return PROVINCE_NAMES[code] || (['UNKNOWN', ''].includes(code) ? '未记录省份' : name);
      return COUNTRY_META[code]?.name || (['UNKNOWN', ''].includes(code) ? '未记录国家或地区' : name);
    };
    if (mode === 'table') this.rankedTable(id, rows, unit, label, kind);
    else this.renderBars(id, rows, undefined, tone, label, kind);
  }

  private metricCards(id: string, items: { label: string; value: string; note: string; delta?: string; tone?: string; spark?: (number | null)[] }[]): void {
    const node = document.getElementById(id)!;
    node.innerHTML = items.map((item) => {
      const samples = item.spark || [];
      const max = Math.max(1, ...samples.map((p) => p ?? 0));
      const spark = samples.length > 1 && samples.some((p) => p !== null && p > 0)
        ? `<svg class="mini-trend" viewBox="0 0 64 18" aria-hidden="true"><polyline fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" points="${samples.map((p, i) => p === null ? '' : `${i / (samples.length - 1) * 64},${17 - 15 * p / max}`).join(' ')}"/></svg>` : '';
      return `<div class="card kpi-card">
        <div class="kpi-label">${esc(item.label)}</div>
        <div class="kpi-val">${esc(item.value)}</div>
        <div class="kpi-caption"><span class="kpi-sub">${esc(item.note)}</span>${spark}</div>
        ${item.delta ? `<span class="metric-note ${item.tone || ''}">${esc(item.delta)}</span>` : ''}
      </div>`;
    }).join('');
  }

  private renderOverviewTab(): void {
    const slice = this.currentSlice!;
    const o = slice.overview;
    const completeComparison = this.comparePeriods ? slice.comparison : undefined;
    const prev = completeComparison ? slice.previousOverview : undefined;
    const current = slice.timeseries;
    const success = o.playlist_success + o.user_success;
    const successRate = o.resolve_request && success <= o.resolve_request ? pct(o.success_rate) : '—';
    const validRequests = (r: Record<string, string | number>) => 'resolve_request' in r;
    const delta = (now: number, before?: number) => !prev || before === undefined ? '' : countDelta(now, before);
    const rateChange = prev?.resolve_request && successRate !== '—' ? rateDelta(o.success_rate, prev.success_rate) : '';
    this.metricCards('overviewKpis', [
      { label: '解析请求', value: fmt(o.resolve_request), note: '全端请求次数', delta: delta(o.resolve_request, prev?.resolve_request),
        spark: current.slice(-16).map((r) => validRequests(r) ? Number(r.resolve_request) : null) },
      { label: '解析成功率', value: successRate, note: fmt(o.resolve_failure) + ' 次失败', delta: rateChange,
        tone: o.success_rate >= (prev?.success_rate ?? 0) ? 'best' : 'risk' },
      { label: '处理曲目', value: fmt(o.tracks_processed), note: '成功解析的曲目累计', delta: delta(o.tracks_processed, prev?.tracks_processed) },
      { label: '导出与复制', value: fmt(o.export + o.clipboard),
        note: `${fmt(o.export)} 导出 · ${fmt(o.clipboard)} 复制`,
        delta: delta(o.export + o.clipboard, prev ? prev.export + prev.clipboard : undefined),
        spark: current.slice(-16).map((r) => Number(r.export || 0) + Number(r.clipboard || 0)) },
    ]);

    const withFailures = slice.resolveMatrix
      .filter((row) => row.requests >= LOW_SAMPLE && row.failures > 0)
      .sort((a, b) => (prev ? (b.failures - (b.previous?.failures || 0)) - (a.failures - (a.previous?.failures || 0)) : 0)
        || b.failures - a.failures);
    const top = withFailures[0];
    const increase = top ? top.failures - (top.previous?.failures || 0) : 0;
    const summary = document.getElementById('overviewSummary')!;
    if (!o.resolve_request) {
      summary.textContent = '所选时段没有已记录的解析请求。可换一个日期范围查看。';
    } else {
      summary.innerHTML = `所选时段共解析 <strong>${fmt(o.resolve_request)}</strong> 次，成功率 <strong>${successRate}</strong>。` +
        (prev && top && increase > 0 ? ` 失败增量最多的是 <strong>${esc(formatHumanLabel(top.category))} · ${esc(formatHumanLabel(top.channel))}</strong>（+${fmt(increase)} 次）。` : '');
    }
    this.renderResolvePlot('overviewTrend', true);

    const tasks: { title: string; detail: string; tone: string; go: () => void }[] = [];
    if (top && (!prev || increase > 0)) {
      tasks.push({
        title: formatHumanLabel(top.category) + ' · ' + formatHumanLabel(top.channel),
        detail: `${fmt(top.failures)} 次失败 / ${fmt(top.requests)} 次请求${prev && increase > 0 ? '，比上期多 ' + fmt(increase) + ' 次' : ''}`,
        tone: 'risk', go: () => this.drillTo('reliability', { platform: top.category, channel: top.channel }),
      });
    }
    if (o.pending_feedback > 0) tasks.push({
      title: fmt(o.pending_feedback) + ' 条反馈待处理', detail: '当前积压，不受总览日期限制', tone: 'warn',
      go: () => {
        this.currentFbStatus = 'pending';
        this.currentFbErrorCode = '';
        this.setPreset('all', false);
        this.drillTo('feedback', {});
      },
    });
    if (o.rate_limited > 0) tasks.push({
      title: fmt(o.rate_limited) + ' 次 429 限流', detail: '打开限流与隔离查看端点；不代表全是异常流量', tone: 'normal',
      go: () => this.drillTo('security', {}),
    });
    const stale = snapshotStatus(slice.generatedAt, slice.dataQuality.latestDate);
    if (stale === 'stale') tasks.push({
      title: '当前快照较旧', detail: '查看统计日或手动刷新快照', tone: 'warn', go: () => {
        const menu = document.getElementById('dataMenu') as HTMLDetailsElement;
        menu.open = true;
        menu.querySelector('summary')?.focus();
        menu.scrollIntoView({ block: 'start' });
      },
    });
    if (slice.dataQuality.status === 'error') tasks.push({
      title: '统计口径需要核对', detail: '核心计数或数据完整性检查未通过', tone: 'risk', go: () => {
        const quality = document.getElementById('qualityDetails') as HTMLDetailsElement;
        quality.open = true;
        quality.querySelector('summary')?.focus();
        quality.scrollIntoView({ block: 'start' });
      },
    });
    const alerts = document.getElementById('overviewAlerts')!;
    alerts.innerHTML = tasks.length ? tasks.map((task) => `<button type="button" class="signal" data-tone="${task.tone}">
      <i aria-hidden="true"></i><span><strong>${esc(task.title)}</strong><small>${esc(task.detail)}</small></span><span class="signal-arrow" aria-hidden="true">↗</span>
    </button>`).join('') : `<div class="insights-empty">${current.length ? '暂无需要处理的事项' : '当前范围无统计，暂无可判断的异常'}</div>`;
    alerts.querySelectorAll<HTMLButtonElement>('button').forEach((button, i) => {
      button.onclick = (event) => { event.stopPropagation(); tasks[i].go(); };
    });

    this.renderMatrix();
    this.renderMovers();
    const qualityLabels: Record<string, string> = {
      resolve_invariant: '解析请求与终态合计', export_breakdown: '导出量与格式合计',
      clipboard_breakdown: '复制量与模式合计', forbidden_rollups: '原始汇总键检查',
    };
    const checks = slice.dataQuality.checks;
    document.getElementById('qualitySummary')!.textContent = current.length || slice.dataQuality.status === 'error'
      ? `· ${checks.filter((x) => x.ok && !x.skipped).length} 项通过 · ${checks.filter((x) => !x.ok && !x.skipped).length} 项待核对 · ${checks.filter((x) => x.skipped).length} 项跳过`
      : '· 当前无统计';
    document.getElementById('qualityChecks')!.innerHTML = checks.map((item) =>
      `<p class="muted"><strong>${esc(qualityLabels[item.id] || item.id)}</strong> · ${item.skipped ? '当前筛选下不检查' : item.ok ? '计数一致' :
        '预期 ' + fmt(item.expected) + '，记录 ' + fmt(item.actual)}</p>`).join('');
  }

  private renderResolvePlot(id: string, drill = false): void {
    const slice = this.currentSlice!;
    const points = trendPoints(slice, 'resolve', this.comparePeriods);
    renderPlot(document.getElementById(id)!, points, {
      label: '解析结果：零线上方成功、下方失败', primary: '成功（向上）', secondary: '失败（向下）',
      diverging: true, quality: true, color: 'usage',
      previous: points.some((p) => p.previous != null) ? '上期请求' : undefined,
      onDay: drill ? (date) => this.drillTo('reliability', {}, date) : undefined,
    });
  }

  private renderMatrix(): void {
    const slice = this.currentSlice!;
    const known = ['web', 'cli', 'plugin', 'api'];
    const others = Array.from(new Set(slice.resolveMatrix
      .filter((row) => row.requests > 0 && !known.includes(row.channel))
      .map((row) => row.channel)));
    const channels = [...known, ...others];
    const platforms = platformMovers(slice.resolveMatrix).filter((p) => p.requests > 0)
      .sort((a, b) => b.requests - a.requests);
    const cells = new Map(slice.resolveMatrix.map((row) => [JSON.stringify([row.category, row.channel]), row]));
    const select = document.getElementById('matrixMetric') as HTMLSelectElement | null;
    const target = document.getElementById('resolveMatrix');
    if (!select || !target) return;
    if (!platforms.length) {
      target.innerHTML = '<div class="insights-empty">没有可对比的平台请求</div>';
      return;
    }
    target.innerHTML = `<table class="matrix">
      <caption>色块按成功率分段（98% / 93%）；少于 ${LOW_SAMPLE} 次不着色，“—”表示无请求。</caption>
      <thead><tr><th scope="col">音乐平台</th>${channels.map((c) => `<th scope="col">${esc(channelLabel(c))}</th>`).join('')}</tr></thead>
      <tbody>${platforms.map((p) => `<tr><th scope="row">${esc(formatHumanLabel(p.category))}</th>${channels.map((channel) => {
        const entry = cells.get(JSON.stringify([p.category, channel]));
        const desc = describeCell(entry);
        const label = channelLabel(channel);
        if (!entry?.requests) return `<td data-label="${esc(label)}"><span class="cell absent">—</span></td>`;
        const value = select.value === 'requests' ? fmt(entry.requests) : select.value === 'failures' ? fmt(entry.failures) : desc.label;
        const note = select.value === 'requests' ? desc.label : fmt(entry.requests) + ' 次';
        const title = `${formatHumanLabel(p.category)} · ${label}：${fmt(entry.requests)} 请求 / ${fmt(entry.success)} 成功 / ${fmt(entry.failures)} 失败` +
          (entry.requests < LOW_SAMPLE ? ' · 低样本' : '') +
          (this.comparePeriods && slice.comparison ? ` · 上期 ${fmt(entry.previous?.requests)} 请求` : '');
        return `<td data-label="${esc(label)}"><button type="button" class="cell ${desc.kind}" title="${esc(title)}"
          aria-label="${esc(title)}，查看解析质量" data-platform="${esc(p.category)}" data-channel="${esc(channel)}">
          <strong>${value}</strong><small>${note}</small></button></td>`;
      }).join('')}</tr>`).join('')}</tbody>
    </table>`;
    target.querySelectorAll<HTMLButtonElement>('button').forEach((btn) => {
      btn.onclick = () => this.drillTo('reliability', { platform: btn.dataset.platform, channel: btn.dataset.channel });
    });
  }

  private renderMovers(): void {
    const slice = this.currentSlice!;
    const canCompare = Boolean(this.comparePeriods && slice.comparison);
    const rows = platformMovers(slice.resolveMatrix)
      .filter((p) => canCompare ? p.delta !== 0 : p.failures > 0)
      .sort((a, b) => (canCompare ? Math.abs(b.delta) - Math.abs(a.delta) : b.failures - a.failures))
      .slice(0, 6);
    const host = document.getElementById('platformMovers')!;
    if (!rows.length) {
      host.innerHTML = `<div class="insights-empty">${canCompare ? '未出现平台请求量变化' : '无可比上期或没有失败记录'}</div>`;
      return;
    }
    const max = Math.max(1, ...rows.map((p) => canCompare ? Math.abs(p.delta) : p.failures));
    host.innerHTML = `<p class="muted">${canCompare ? '解析请求相对上期的增减' : '没有可比上期时，显示当前失败次数。'}</p>` +
      rows.map((p) => {
        const count = canCompare ? p.delta : p.failures;
        return `<div class="mover" data-drop="${canCompare && count < 0}">
          <button type="button" class="rank-action" data-mover="${esc(p.category)}">${esc(formatHumanLabel(p.category))}</button>
          <strong>${count > 0 && canCompare ? '+' : ''}${fmt(count)}</strong>
          <div class="track" aria-hidden="true"><div class="fill" style="width:${100 * Math.abs(count) / max}%"></div></div>
        </div>`;
      }).join('');
    host.querySelectorAll<HTMLButtonElement>('[data-mover]').forEach((btn) => {
      btn.onclick = () => this.drillTo(canCompare ? 'usage' : 'reliability', { platform: btn.dataset.mover });
    });
  }


  private renderWebTab(): void {
    const slice = this.currentSlice!;
    const { page_view: pv, visitor_unique: uv } = webTraffic(slice);
    const single = slice.filters.from === slice.filters.to;
    const base = this.comparePeriods && slice.comparison ? slice.previousWebOverview : undefined;
    const baseHasCoverage = base && Boolean(slice.previousWebTimeseries?.length);
    this.metricCards('webKpis', [
      { label: '页面浏览量 (PV)', value: fmt(pv), note: '官网页面被浏览的次数', delta: baseHasCoverage ? countDelta(pv, base.page_view) : '' },
      { label: single ? '当日独立访客 (UV)' : '官网访客人次', value: fmt(uv), note: single ? '当日 Web 去重' : '按日去重后相加，跨日可能重复',
        delta: baseHasCoverage ? countDelta(uv, base.visitor_unique) : '' },
      { label: '平均浏览页数', value: uv > 0 ? (pv / uv).toFixed(2) : '—', note: single ? '页面浏览量 ÷ 当日访客' : '页面浏览量 ÷ 访客人次' },
    ]);
    const points = trendPoints(slice, 'web', Boolean(baseHasCoverage));
    document.getElementById('webHourNote')!.hidden = !single || !slice.webHourlyTimeseries?.length;
    renderPlot(document.getElementById('websiteTrend')!, points, {
      label: '官网访问与日去重访客', primary: '页面浏览量 (PV)', secondary: single ? '访客 (UV)' : '日去重访客',
      previous: points.some((p) => p.previous != null) ? '上期访客' : undefined,
      color: 'visit',
    });
    const isRegion = this.choice.webGeo === 'region' || Boolean(slice.filters.region);
    const noProvince = Boolean(slice.filters.country && slice.filters.country !== 'CN');
    const geography = this.container.querySelector<HTMLButtonElement>('[data-choice="webGeo"] button[data-key="region"]');
    if (geography) geography.disabled = noProvince;
    this.choice.webGeo = isRegion && !noProvince ? 'region' : 'country';
    const kind = this.choice.webGeo === 'region' ? 'region' : 'country';
    this.renderGeo('webGeoBars', kind === 'region' ? slice.webGeo.regions : slice.webGeo.countries, kind,
      this.choice.webGeoView, single ? '当日访客 (UV)' : '访客人次');

    const environment = slice.webEnvironment!;
    const mode = this.choice.environment;
    if (mode === 'devices') this.renderComposition('webEnvironmentBars', environment.devices, '事件', formatDeviceLabel);
    else this.renderBars('webEnvironmentBars', mode === 'browsers' ? environment.browsers : environment.operatingSystems,
      undefined, mode === 'browsers' ? 'var(--visit)' : 'var(--active)', mode === 'browsers' ? formatBrowserLabel : formatOsLabel);
    this.renderBars('referrerBars', slice.webReferrers, undefined, 'var(--visit)', formatReferrerLabel);
    document.getElementById('webReferrerScope')!.hidden = !(slice.filters.country || slice.filters.region);
    document.getElementById('webEnvironmentScope')!.hidden = !(slice.filters.country || slice.filters.region);
    for (const key of ['webGeo', 'webGeoView', 'environment'] as const) this.syncChoice(key);
  }

  private renderUsageTab(): void {
    const slice = this.currentSlice!;
    const o = slice.overview;
    const b = slice.breakdowns;
    this.metricCards('usageKpis', [
      { label: '导出文件', value: fmt(o.export), note: '记录到的导出操作' },
      { label: '快捷复制', value: fmt(o.clipboard), note: '记录到的复制操作' },
      { label: '处理曲目', value: fmt(o.tracks_processed), note: '不做歌曲去重' },
      { label: '迁移跳转', value: fmt(o.migration_handoff), note: '交接或唤起次数' },
    ]);
    this.renderBars('usagePlatformBars', slice.distributions.platforms, undefined, 'var(--usage)');
    this.renderBars('requestedTypeBars', b[this.choice.input] || [], undefined, 'var(--visit)');
    this.renderBars('outputFormatBars', b[this.choice.output] || [], undefined, 'var(--usage)');
    this.renderBars('usageMigrationProviderBars', b.migration_provider || [], undefined, 'var(--visit)');
    this.renderBars('usageMigrationBars', b.migration_destination || [], undefined, 'var(--active)');
    const kind = this.choice.requestGeo === 'region' ? 'region' : 'country';
    this.renderGeo('requestGeoBars', kind === 'country' ? slice.requestGeo.countries : slice.requestGeo.regions, kind,
      'bar', '解析请求', 'var(--usage)');
    const sizes = b.export_playlist_size || [];
    renderPlot(document.getElementById('exportSizePlot')!, sizes.length ?
      columnsForBuckets(['1-50', '51-200', '201-500', '501-1000', '1000+'], sizes) : [],
      { label: '导出曲目数分布', primary: '导出次数', color: 'usage' });
    for (const key of ['input', 'output', 'requestGeo'] as const) this.syncChoice(key);
  }

  private renderReliabilityTab(): void {
    const slice = this.currentSlice!;
    const o = slice.overview;
    const b = slice.breakdowns;
    const latency = b.latency_bucket || [];
    const measured = latency.reduce((total, r) => total + r.count, 0);
    const slow = countNamed(latency, '3-5s') + countNamed(latency, '5s+');
    const previous = this.comparePeriods && slice.comparison ? slice.previousOverview : undefined;
    this.metricCards('reliabilityKpis', [
      { label: '解析失败', value: fmt(o.resolve_failure), note: fmt(o.resolve_request) + ' 次请求',
        delta: previous ? countDelta(o.resolve_failure, previous.resolve_failure) : '' },
      { label: '解析成功率', value: o.resolve_request && o.playlist_success + o.user_success <= o.resolve_request ? pct(o.success_rate) : '—',
        note: fmt(o.playlist_success + o.user_success) + ' 次成功',
        delta: previous?.resolve_request && o.resolve_request ? rateDelta(o.success_rate, previous.success_rate) : '' },
      { label: '耗时 ≥3 秒的比例', value: measured ? pct(100 * slow / measured) : '—', note: `${fmt(slow)} 次慢请求 / ${fmt(measured)} 条耗时样本` },
    ]);
    this.renderResolvePlot('reliabilityTrend');
    this.renderBars('failureBreakdownBars', b[this.choice.failure] || [], undefined, 'var(--fail)');
    this.renderBars('providerBars', b.provider_failure_path || [], undefined, 'var(--volume)');
    this.renderBars('endpointBars', b.endpoint || [], undefined, 'var(--volume)');
    this.syncChoice('failure');
    renderPlot(document.getElementById('latencyPlot')!, measured ? columnsForBuckets(LATENCY_BUCKET_ORDER, latency) : [],
      { label: '解析耗时区间', primary: '请求样本', color: 'security', formatAxis: (x) => x.replace('500-1000ms', '0.5–1s') });
    const platforms = platformMovers(slice.resolveMatrix).filter((x) => x.failures).sort((x, y) => y.failures - x.failures);
    const target = document.getElementById('failurePlatforms');
    if (!target) return;
    target.innerHTML = platforms.length ? platforms.map((p) =>
      `<button type="button" class="signal" data-tone="risk" data-platform="${esc(p.category)}"><i aria-hidden="true"></i>
      <span><strong>${esc(formatHumanLabel(p.category))}</strong><small>${fmt(p.failures)} 次失败 / ${fmt(p.requests)} 次请求</small></span>
      <span class="signal-arrow" aria-hidden="true">↗</span></button>`).join('') : '<div class="insights-empty">所选范围没有解析失败</div>';
    target.className = 'event-list';
    target.querySelectorAll<HTMLButtonElement>('button').forEach((btn) => {
      btn.onclick = () => {
        this.selectDimension('platform', btn.dataset.platform || '');
        this.applyFilters();
      };
    });
  }

  private renderIntegrationsTab(): void {
    const slice = this.currentSlice!;
    const sort = this.clientSort;
    const clients = [...slice.integrationClients || []].sort((a, b) => sort === 'failures' ? b.failures - a.failures :
      sort === 'rate' ? a.successRate - b.successRate : b.requests - a.requests);
    const channels = slice.distributions.channels;
    this.metricCards('integrationKpis', [
      { label: '有请求的接入端', value: fmt(clients.length), note: '按渠道及客户端区分' },
      { label: '插件解析请求', value: fmt(countNamed(channels, 'plugin')), note: '业务调用，不是活跃人数' },
      { label: 'API 解析请求', value: fmt(countNamed(channels, 'api')), note: '不算入日活' },
    ]);
    const body = document.getElementById('integrationClientRows')!;
    const panel = document.getElementById('clientDrilldownPanel')!;
    const id = (client: (typeof clients)[number]) => JSON.stringify([client.clientId, client.channel]);
    const selected = clients.find((client) => id(client) === this.selectedIntegrationClient);
    panel.hidden = !selected;
    const show = Boolean(this.comparePeriods && slice.comparison);
    body.innerHTML = clients.length ? clients.map((client) => {
      const key = id(client);
      const lowSample = client.requests < LOW_SAMPLE;
      return `<tr${selected && key === id(selected) ? ' class="item-selected"' : ''}>
        <td data-label="客户端"><strong>${esc(formatHumanLabel(client.clientId))}</strong></td>
        <td data-label="渠道">${esc(formatHumanLabel(client.channel))}</td>
        <td data-label="解析请求">${fmt(client.requests)}</td>
        <td data-label="成功率">${client.successRate <= 100 ? pct(client.successRate) : '待核对'}${lowSample ? ' <small class="muted">低样本</small>' : ''}</td>
        <td data-label="失败">${fmt(client.failures)}</td>
        <td data-label="对比上期">${show ? esc(client.requestDeltaText) : '—'}</td>
        <td><button class="mini client-detail" type="button" data-key="${esc(key)}" aria-expanded="${key === this.selectedIntegrationClient}">查看环境</button></td>
      </tr>`;
    }).join('') : '<tr><td colspan="7" class="muted">所选范围内没有客户端解析记录</td></tr>';
    body.querySelectorAll<HTMLButtonElement>('.client-detail').forEach((button) => {
      button.onclick = () => {
        this.selectedIntegrationClient = button.dataset.key === this.selectedIntegrationClient ? '' : button.dataset.key || '';
        this.renderIntegrationsTab();
        const key = this.selectedIntegrationClient;
        if (key) {
          document.getElementById('diagnoseClient')?.focus({ preventScroll: true });
          panel.scrollIntoView({ block: 'nearest' });
        }
      };
    });
    if (selected) {
      document.getElementById('clientDrilldownLabel')!.textContent =
        formatHumanLabel(selected.clientId) + ' · ' + formatHumanLabel(selected.channel);
      this.renderBars('clientVersionBars', selected.versionDistribution, undefined, 'var(--volume)');
      this.renderBars('clientHostBars', selected.hostDistribution, undefined, 'var(--volume)');
      document.getElementById('diagnoseClient')!.onclick = () =>
        this.drillTo('reliability', { client: selected.clientId, channel: selected.channel });
    }
  }


  private renderDauTab(): void {
    const slice = this.currentSlice!;
    const d = slice.dau;
    const single = d.singleDay;
    const compareSelect = document.getElementById('dauCompareSelect') as HTMLSelectElement;
    const siteDay = slice.generatedAt?.slice(0, 10) || this.isoDayOffset(0);
    const observed = new Set(slice.recordedDays);
    const geoActive = Boolean(slice.filters.country || slice.filters.region);
    const availableHours = new Set((geoActive ? [] : this.snapshot?.hourlyCore || []).filter((row) =>
      ((row.metric === 'active_user' && (row.channel === 'cli' || row.channel === 'plugin')) ||
        (row.metric === 'visitor_unique' && row.channel === 'web')) &&
      (!slice.filters.channel || row.channel === slice.filters.channel) &&
      (!slice.filters.client || row.client_id === slice.filters.client),
    ).map((row) => row.date));
    const chooseCompare = normalizeDauCompareMode(this.dauCompareMode, d.isSingleDay);
    const options = d.isSingleDay ? [
      ['auto', '前一天'], ['seven_day_baseline', '近 7 日同期'], ['none', '不对比'],
    ] : [['auto', '上一等长周期'], ['none', '不对比']];
    compareSelect.replaceChildren(...options.map(([key, name]) => new Option(name, key)));
    compareSelect.value = options.some((x) => x[0] === chooseCompare) ? chooseCompare : 'auto';
    compareSelect.onchange = () => {
      this.dauCompareMode = compareSelect.value as DauCompareMode;
      this.renderDauTab();
      compareSelect.focus({ preventScroll: true });
    };

    const requestedCompare = compareSelect.value !== 'none';
    const chan = slice.filters.channel;
    const subtotal = (day: (typeof d.series)[number]) =>
      chan === 'web' ? !day.webUncollected : chan === 'plugin' ? !day.pluginUncollected :
        chan === 'cli' ? !day.cliUncollected : !(day.webUncollected && day.pluginUncollected && day.cliUncollected);
    const collected = d.series.filter((day) => observed.has(day.date) && subtotal(day));
    const complete = collected.filter((day) => day.date < siteDay);
    const latest = complete[complete.length - 1];
    const mean = complete.length ? complete.reduce((total, row) => total + row.total, 0) / complete.length : null;
    const top = complete.reduce<typeof latest | undefined>((p, row) => !p || row.total > p.total ? row : p, undefined);
    const baselineDays = single ? Array.from({ length: 7 }, (_, index) => this.shiftDateStr(single.targetDate, -1 - index)) : [];
    const baseline = compareSelect.value === 'seven_day_baseline';
    const hasHours = Boolean(single && availableHours.has(single.targetDate));
    const comparable = Boolean(requestedCompare && d.comparison?.comparable && (
      single ? observed.has(single.targetDate) &&
        (single.isToday ? hasHours && d.comparison.hasFullHour : observed.has(single.targetDate)) &&
        (baseline ? baselineDays.every((date) => availableHours.has(date)) :
          single.isToday ? availableHours.has(single.comparisonDate) : observed.has(single.comparisonDate))
      : Boolean(slice.comparison && complete.length === d.multiDay?.fullDayCount)
    ));
    const comparativeCount = comparable ? (baseline ? d.comparison?.baselineCount : d.comparison?.comparisonCount) : undefined;
    const currentCount = single ? d.comparison?.targetCount ?? d.today.total : mean;
    const hourly = single ? single.targetCumulative : [];
    const activeTitle = single ? single.isToday ? '今日已记录的活跃' : '当日活跃' : '日均活跃';
    const cutoff = single && comparable && single.isToday && d.comparison?.effectiveHour != null ?
      `截至 UTC ${String(d.comparison.effectiveHour + 1).padStart(2, '0')}:00` : '';
    this.metricCards('dauKpis', [
      { label: activeTitle, value: single ? (observed.has(single.targetDate) ? fmt(d.today.total) : '—') : mean == null ? '—' : fmt(Math.round(mean)),
        note: single ? 'Web / 插件 / CLI · 人次' : complete.length + ' 个有记录的完整日' },
      { label: single ? '同期变化' : '较上期日均', value: currentCount != null && comparativeCount != null ? countDelta(currentCount, comparativeCount) : '—',
        note: comparativeCount != null ? (cutoff || (baseline ? '近 7 日同期基准 ' : '基准人次 ') + fmt(comparativeCount)) : '无可比数据或未启用' },
      { label: single ? '首次活跃最多的小时' : '最近一个完整日',
        value: single ? hasHours && single.peakHour ? String(single.peakHour.hour).padStart(2, '0') + ':00' : '—' :
          latest ? fmt(latest.total) : '—',
        note: single ? hasHours && single.peakHour ? fmt(single.peakHour.count) + ' 人次 · UTC' : '没有小时记录' : latest?.date || '没有完整日' },
      ...(!single ? [{ label: '区间单日峰值', value: top ? fmt(top.total) : '—', note: top?.date || '没有完整日' }] : []),
    ]);
    const plot = document.getElementById('dauTrend')!;
    let points: PlotPoint[];
    if (single) {
      points = hasHours ? hourly.map((point) => ({
        label: String(point.hour).padStart(2, '0') + ':00',
        value: point.targetTotal,
        previous: comparable && (baseline || availableHours.has(single.comparisonDate)) &&
          (!single.isToday || point.hour <= (d.comparison?.effectiveHour ?? -1)) ?
          (baseline ? point.baselineTotal ?? null : point.comparisonTotal) : null,
        note: point.isFuture ? '快照之后，尚未采集' : undefined,
      })) : [];
    } else {
      const previous = d.multiDay?.previousPeriodSeries || [];
      points = d.series.map((day, i) => ({
        label: day.date, axis: day.date.slice(5), date: day.date,
        value: observed.has(day.date) && subtotal(day) ? day.total : null,
        secondary: observed.has(day.date) && day.date < siteDay &&
          Array.from({ length: 7 }, (_, offset) => this.shiftDateStr(day.date, -offset)).every((date) => observed.has(date))
          ? day.ma7 ?? null : null,
        previous: comparable ? previous[i]?.total ?? null : null,
        note: day.date === siteDay ? '快照中的当日数据尚未完整' : undefined,
      }));
    }
    renderPlot(plot, points, {
      color: 'active',
      label: single ? '单日累计活跃' : '每日活跃趋势', primary: single ? '累计活跃人次' : '每日活跃人次',
      secondary: points.some((p) => p.secondary != null) ? '7 日均线' : undefined,
      previous: points.some((p) => p.previous != null) ? (baseline ? '7 日同期基准' : single ? '前一日同期' : '上期') : undefined,
      onDay: single ? undefined : (day) => this.drillTo('dau', { channel: chan, client: slice.filters.client,
        country: slice.filters.country, region: slice.filters.region }, day),
    });

    const scope = document.getElementById('dauScopeBanner')!;
    const coverageNotes = d.coverage ?
      `采集起始：Web ${d.coverage.web.earliestDate || '未采集'} · 插件 ${d.coverage.plugin.earliestDate || '未采集'} · CLI ${d.coverage.cli.earliestDate || '未采集'}。` : '';
    scope.textContent = (geoActive ? '地区维度只有日汇总，不展示小时。' :
      requestedCompare && !comparable ? (d.comparison?.incomparableReason || '缺少可比较的完整同期记录。') : '') + ' ' + coverageNotes;
    const totals = single ? d.today : d.windowTotals;
    const composition = [
      { name: 'web', count: totals.web }, { name: 'plugin', count: totals.plugin }, { name: 'cli', count: totals.cli },
    ].filter((item) => item.count > 0);
    this.renderComposition('dauComposition', composition, '活跃人次');
    renderPlot(document.getElementById('dauHourPlot')!, hasHours ?
      (single?.hourlyIncrements || []).map((hour) => ({
        label: String(hour.hour).padStart(2, '0') + ':00', value: hour.isFuture ? null : hour.total,
      })) : [], { label: '首次活跃时段', primary: '此小时首次活跃', color: 'active' });
    if (!single) {
      document.getElementById('dauHourPlot')!.innerHTML = '<div class="viz-empty">在趋势上点选一天，可查看该日首次活跃时段。</div>';
    }

    const list = document.getElementById('dauClientRows')!;
    document.getElementById('dauColLabel')!.textContent = single ? '当日活跃' : '累计活跃';
    document.getElementById('dauCompareCol')!.textContent = single ? '前一期' : '上期日均';
    const clients = d.clients.filter((x) => Boolean(single ? x.today || x.yesterday : x.total));
    list.innerHTML = clients.length ? clients.map((client) =>
      `<tr>
        <td data-label="接入端"><strong>${esc(formatHumanLabel(client.client))}</strong></td>
        <td data-label="渠道">${esc(formatHumanLabel(client.channel))}</td>
        <td data-label="${single ? '当日活跃' : '累计活跃'}">${fmt(single ? client.today : client.total)}</td>
        <td data-label="${single ? '前一期' : '上期日均'}">${comparable && !baseline ? fmt(single ? client.comparisonCount : client.previousPeriodDailyAvg) : '—'}</td>
        <td data-label="人次占比">${totals.total > 0 ? pct((single ? client.today : client.total) / totals.total * 100) : '—'}</td>
        <td><button class="mini btn-drill-client" type="button" data-client="${esc(client.client)}" data-channel="${esc(client.channel)}">仅看该端</button></td>
      </tr>`).join('') : '<tr><td colspan="6" class="muted">当前区间没有接入端活跃记录</td></tr>';
    list.querySelectorAll<HTMLButtonElement>('.btn-drill-client').forEach((btn) => {
      btn.onclick = () => this.drillTo('dau', {
        channel: btn.dataset.channel, client: btn.dataset.client,
        country: slice.filters.country, region: slice.filters.region,
      });
    });
    const region = this.container.querySelector<HTMLButtonElement>('[data-choice="dauGeo"] button[data-key="region"]')!;
    const noProvince = Boolean(slice.filters.country && slice.filters.country !== 'CN');
    region.disabled = noProvince;
    if (noProvince) this.choice.dauGeo = 'country';
    const geoKind = this.choice.dauGeo === 'region' || slice.filters.region ? 'region' : 'country';
    this.renderGeo('dauGeoBars', geoKind === 'region' ? d.regions : d.countries, geoKind, 'bar', '活跃人次', 'var(--active)');
    this.syncChoice('dauGeo');
  }

  private renderComposition(id: string, items: CountItem[], unit: string, label: (name: string) => string = formatHumanLabel): void {
    const host = document.getElementById(id)!;
    const entries = items.filter((row) => row.count > 0);
    const total = entries.reduce((acc, row) => acc + row.count, 0);
    if (!total) {
      host.innerHTML = '<div class="insights-empty">当前范围无记录</div>';
      return;
    }
    const tones = ['var(--volume)', 'var(--chart-alt)', 'var(--fail)', 'var(--w)'];
    host.innerHTML = `<div class="composition" aria-hidden="true">${entries.map((row, i) =>
      `<i style="width:${row.count / total * 100}%;background:${tones[i % tones.length]}"></i>`).join('')}</div>
      <div class="composition-key">${entries.map((row, i) =>
        `<span><i class="b-dot" style="background:${tones[i % tones.length]}"></i><strong>${esc(label(row.name))}</strong>
          <span>${fmt(row.count)} ${esc(unit)} · ${pct(row.count / total * 100)}</span></span>`).join('')}</div>`;
  }

  private renderFeedbackView(): void {
    if (!this.snapshot) return;
    const params = this.getFilterParams('feedback');
    const query = {
      ...params, status: this.currentFbStatus, error_code: this.currentFbErrorCode,
      sort_by: this.currentFbSort, limit: PAGE_SIZE,
    };
    let fbSlice = buildFeedbackSlice(this.snapshot, { ...query, offset: this.feedbackOffset });
    if (this.feedbackOffset >= fbSlice.total && this.feedbackOffset > 0) {
      this.feedbackOffset = Math.max(0, Math.floor((fbSlice.total - 1) / PAGE_SIZE) * PAGE_SIZE);
      fbSlice = buildFeedbackSlice(this.snapshot, { ...query, offset: this.feedbackOffset });
    }
    this.renderPager('feedbackPager', fbSlice.total, this.feedbackOffset, (offset) => {
      this.feedbackOffset = offset;
      this.renderFeedbackView();
    });
    this.container.querySelectorAll<HTMLButtonElement>('.fb-tab').forEach((btn) => {
      const active = btn.dataset.fbStatus === this.currentFbStatus;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    const pendingCountEl = document.getElementById('fbCountPending');
    const allCountEl = document.getElementById('fbCountAll');
    const resolvedCountEl = document.getElementById('fbCountResolved');
    const ignoredCountEl = document.getElementById('fbCountIgnored');

    if (pendingCountEl) pendingCountEl.textContent = String(fbSlice.counts.pending);
    if (allCountEl) allCountEl.textContent = String(fbSlice.counts.all);
    if (resolvedCountEl) resolvedCountEl.textContent = String(fbSlice.counts.resolved);
    if (ignoredCountEl) ignoredCountEl.textContent = String(fbSlice.counts.ignored);

    this.metricCards('feedbackKpis', [
      { label: '区间待处理', value: fmt(fbSlice.counts.pending), note: '最近上报在所选范围' },
      { label: '反馈上报次数', value: fmt(fbSlice.stats?.totalReports), note: '匹配日期和地区的记录累计' },
      { label: '独立失败链接', value: fmt(fbSlice.stats?.uniqueUrls), note: '匹配日期和地区的去重链接' },
    ]);

    const priority = document.getElementById('feedbackPriority')!;
    const topPlatform = fbSlice.stats?.topPlatform;
    const topError = fbSlice.stats?.topErrorCode;
    priority.innerHTML = (topPlatform && topPlatform !== '—' && !params.platform ?
      `<button type="button" class="mini" data-fb-priority="platform">最多反馈：${esc(formatHumanLabel(topPlatform))} →</button>` : '') +
      (topError && topError !== '—' && !this.currentFbErrorCode ?
      `<button type="button" class="mini" data-fb-priority="error">高频错误：${esc(formatHumanLabel(topError))} →</button>` : '');
    priority.querySelectorAll<HTMLButtonElement>('button').forEach((button) => {
      button.onclick = () => {
        if (button.dataset.fbPriority === 'platform') {
          this.selectDimension('platform', topPlatform || '');
          this.applyFilters();
        } else {
          this.currentFbErrorCode = topError || '';
          this.feedbackOffset = 0;
          this.renderFeedbackView();
        }
      };
    });

    // Populate error code dropdown
    const errSelect = document.getElementById('feedbackErrorCode') as HTMLSelectElement;
    if (errSelect && fbSlice.availableErrorCodes) {
      const oldVal = this.currentFbErrorCode;
      errSelect.innerHTML = `<option value="">全部错误分类</option>` +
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
        if (x.country && x.country !== 'UNKNOWN') geoParts.push(formatHumanLabel(x.country));
        if (x.region && x.region !== 'UNKNOWN') geoParts.push(formatHumanLabel(x.region));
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
            <td data-label="记录" style="font-family:var(--mono)">#${esc(x.id)}</td>
            <td data-label="目标平台"><span style="font-weight:600;color:${getBrandColor(x.platform || 'unknown')}">${esc(formatHumanLabel(x.platform || 'unknown'))}</span></td>
            <td>
              <div style="display:flex;align-items:center;gap:6px">
                ${urlCellHtml}
                <button class="btn-sm cp-btn" data-url="${esc(targetUrl)}" style="font-size:10px;padding:1px 5px">复制</button>
              </div>
            </td>
            <td data-label="错误分类"><span class="badge" style="background:var(--l);font-family:var(--mono)">${esc(x.error_code || '—')}</span></td>
            <td data-label="上报地域" style="font-size:11px;color:var(--m)"><span title="${esc(geoStr)}">${esc(geoStr)}</span></td>
            <td data-label="上报次数" style="text-align:center;font-weight:700;font-family:var(--mono)">${fmt(x.report_count)}</td>
            <td data-label="最近上报 · UTC" class="muted" style="font-size:11px">${esc(String(x.last_reported_at || x.first_reported_at || '').replace('T', ' ').slice(0, 19))}</td>
            <td data-label="处理状态"><span class="badge ${stCls}">${stTxt}</span></td>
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
        if (!this.token) return;

        const statusLabel = status === 'resolved' ? '已修复' : status === 'ignored' ? '已忽略' : '待处理';
        if (
          typeof window !== 'undefined' &&
          typeof window.confirm === 'function' &&
          !window.confirm(`确认将反馈 #${id} 的状态修改为「${statusLabel}」吗？`)
        ) {
          return;
        }

        const token = this.token;
        const rowButtons = btn.closest('tr')?.querySelectorAll<HTMLButtonElement>('.status-btn');
        rowButtons?.forEach((button) => { button.disabled = true; });
        const origText = btn.textContent;
        btn.textContent = '同步中…';
        this.busy(1);

        try {
          await updateFeedbackStatus(token, id, status);
          if (this.token !== token || !this.snapshot) return;
          const target = this.snapshot.feedback.find((row) => row.id === id);
          if (target) {
            target.status = status as 'pending' | 'resolved' | 'ignored';
            target.resolved_at = status === 'resolved' ? new Date().toISOString() : null;
          }
          this.sliceSnapshot = null;
          this.updatePendingBadge();
          this.notice(`反馈 #${id} 已标记为「${statusLabel}」。`, 'success');
          if (this.currentPage === 'feedback') this.renderFeedbackView();
          else this.applyFilters();
        } catch (err) {
          if (this.token === token && !this.handleAuthError(err)) this.notice('更新反馈失败：' + (err as Error).message);
        } finally {
          this.busy(-1);
          btn.textContent = origText;
          rowButtons?.forEach((button) => { button.disabled = false; });
        }
      };
    });

    // Copy URL
    tbody.querySelectorAll('.cp-btn').forEach((btn) => {
      (btn as HTMLElement).onclick = () => {
        const url = (btn as HTMLElement).dataset.url || '';
        if (!navigator.clipboard || !url) {
          this.notice('当前无法访问剪贴板，可从链接单元格手动复制。');
          return;
        }
        navigator.clipboard.writeText(url).then(() => {
          const o = btn.textContent;
          btn.textContent = '已复制';
          setTimeout(() => { btn.textContent = o; }, 1200);
        }).catch(() => this.notice('未能写入剪贴板，可从链接单元格手动复制。'));
      };
    });
  }


  private renderPager(id: string, total: number, offset: number, onPage: (offset: number) => void): void {
    const el = document.getElementById(id)!;
    el.innerHTML = `<span role="status">${total ? `${fmt(offset + 1)}–${fmt(Math.min(offset + PAGE_SIZE, total))} / ${fmt(total)} 条快照记录` : '0 条记录'}</span>
      <div><button type="button" class="mini" data-dir="prev" ${offset <= 0 ? 'disabled' : ''}>上一页</button>
      <button type="button" class="mini" data-dir="next" ${offset + PAGE_SIZE >= total ? 'disabled' : ''}>下一页</button></div>`;
    el.querySelectorAll<HTMLButtonElement>('button').forEach((btn) => {
      btn.onclick = () => {
        const dir = btn.dataset.dir;
        onPage(offset + (dir === 'next' ? PAGE_SIZE : -PAGE_SIZE));
        el.querySelector<HTMLButtonElement>(`[data-dir="${dir}"]:not([disabled])`)?.focus();
      };
    });
  }

  private renderSecurityView(): void {
    const snapshot = this.snapshot!;
    const slice = this.currentSlice!;
    const params = this.getFilterParams('security');
    const scope = buildQuarantineSlice(snapshot, { ...params, limit: PAGE_SIZE, offset: this.quarantineOffset });
    const select = document.getElementById('quarantineReason') as HTMLSelectElement;
    if (!(scope.reasons || []).some((r) => r.name === this.quarantineReason)) this.quarantineReason = '';
    select.replaceChildren(new Option('全部原因', ''), ...(scope.reasons || []).map((r) => new Option(formatHumanLabel(r.name), r.name)));
    select.value = this.quarantineReason;
    let q = this.quarantineReason ? buildQuarantineSlice(snapshot, {
      ...params, reason: this.quarantineReason, limit: PAGE_SIZE, offset: this.quarantineOffset,
    }) : scope;
    if (this.quarantineOffset >= q.totalRecords && this.quarantineOffset > 0) {
      this.quarantineOffset = Math.max(0, Math.floor((q.totalRecords - 1) / PAGE_SIZE) * PAGE_SIZE);
      q = buildQuarantineSlice(snapshot, { ...params, reason: this.quarantineReason, limit: PAGE_SIZE, offset: this.quarantineOffset });
    }
    this.renderPager('quarantinePager', q.totalRecords, this.quarantineOffset, (offset) => {
      this.quarantineOffset = offset;
      this.renderSecurityView();
    });

    const hasGeo = Boolean(params.country || params.region);
    this.metricCards('securityKpis', [
      { label: '429 限流', value: fmt(slice.overview.rate_limited), note: hasGeo ? '仅该地区有记录的限流事件' : '所有有记录的限流端点' },
      { label: '隔离事件次数', value: fmt(q.totalEvents), note: '相同记录可汇总多次拦截' },
      { label: '隔离记录条数', value: fmt(q.totalRecords), note: '当前快照中的记录' },
    ]);
    const banner = document.getElementById('securityScope')!;
    banner.hidden = !hasGeo;
    banner.textContent = '地域筛选影响隔离记录与限流计数。下面的 429 端点排行不按地区筛选。';
    document.getElementById('quarantineCountBadge')!.textContent = `${fmt(q.totalRecords)} 条记录 · ${fmt(q.totalEvents)} 次隔离事件`;
    renderPlot(document.getElementById('quarantinePlot')!, securityPoints(q.timeseries || [], { from: params.from || '', to: params.to || '' }),
      { label: '隔离事件时序', primary: '隔离事件次数', color: 'security' });
    this.renderBars('quarantineSummary', scope.reasons || [], undefined, 'var(--fail)');
    this.renderBars('rateBars', slice.breakdowns.rate_limit_endpoint || [], undefined, 'var(--volume)');

    const list = document.getElementById('quarantineRows')!;
    list.innerHTML = q.quarantine.length ? q.quarantine.map((row: QuarantineRow) => {
      const geo = [row.country, row.region, row.city]
        .filter((v): v is string => Boolean(v && v !== 'UNKNOWN'))
        .map(formatHumanLabel).join(' · ') || '—';
      const device = row.client_info || row.user_agent || '—';
      return `<tr>
        <td data-label="时间 · UTC">${esc(String(row.incident_date).replace('T', ' ').slice(0, 19))}</td>
        <td data-label="原因">${esc(formatHumanLabel(row.reason))}</td>
        <td data-label="来源地区">${esc(geo)}</td>
        <td data-label="客户端" class="clip-record" title="${esc(device)}">${esc(device)}</td>
        <td data-label="目标平台或端点">${esc(formatHumanLabel(row.platform || row.endpoint || '—'))}</td>
        <td data-label="次数">${fmt(row.count)}</td>
        <td><button class="mini view-forensic-btn" type="button" data-id="${esc(row.id)}">查看明细</button></td>
      </tr>`;
    }).join('') : '<tr><td colspan="7" class="muted">当前筛选范围内无隔离记录</td></tr>';
    list.querySelectorAll<HTMLButtonElement>('.view-forensic-btn').forEach((btn) => {
      btn.onclick = () => {
        const row = q.quarantine.find((record) => Number(btn.dataset.id) === record.id);
        if (row) this.openForensicModal(row);
      };
    });
  }

  private openForensicModal(row: QuarantineRow): void {
    const modal = document.getElementById('forensicModal') as HTMLDialogElement | null;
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
    modal.showModal();
  }
}
