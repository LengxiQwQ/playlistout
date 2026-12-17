import { panel } from './layout';

// The panel order and chart choices come from the pre-refactor 166523e workbench.
// Only presentation varies; the current snapshot and action handlers are shared.
const bars = (id: string) => `<div id="${id}" class="bars"></div>`;
function choice(key: string, items: [string, string][]) {
  return `<div class="view-switch" data-choice="${key}">${items.map(([value, label]) =>
    `<button type="button" data-key="${value}">${label}</button>`).join('')}</div>`;
}
const share = (key: string) => choice(key, [['bar', '排行'], ['ring', '占比']]);
const geo = (key: string) => choice(key, [['bar', '排行'], ['table', '表格']]);

export function classicOverview() {
  return `<section class="page" id="page-overview" aria-labelledby="pageTitle">
    <div id="overviewSummary" class="summary-line"></div>
    <div id="overviewAlerts" class="event-list classic-alerts"></div>
    <div id="overviewKpis" class="kpis" data-kpi-density="six"></div>
    <div class="grid2">
      ${panel('解析请求趋势 · Request Trend', '零线上方成功，下方失败，使用相同计数尺度。', bars('overviewTrend'), {
        action: choice('classicTrend', [['bar', '柱形'], ['line', '折线']]),
      })}
      ${panel('目标平台分布 · Platforms', '当前区间请求占比，不是增减榜。', bars('classicPlatforms'), { action: share('classicPlatforms') })}
    </div>
    <div class="grid2">
      ${panel('接入端解析量 · Resolve Clients', '按接入客户端计解析次数', bars('classicClients'), { action: share('classicClients') })}
      ${panel('数据健康 · Data Integrity', '按实际执行的核验项目统计', '<details id="qualityDetails" open><summary id="qualitySummary"></summary><div id="qualityChecks" class="plot-spaced"></div></details>')}
    </div>
    <details class="panel classic-geography">
      <summary>解析请求地域分布 · Geography</summary>
      <p class="muted">只有已记录地区的解析请求计入，不是独立访客。</p>
      <div class="grid2 equal">
        <div><h4>来源国家 / 地区</h4>${geo('classicCountry')}${bars('classicCountry')}</div>
        <div><h4>中国省份 / 直辖市</h4>${geo('classicRegion')}${bars('classicRegion')}</div>
      </div>
    </details>
  </section>`;
}

export function classicUsage() {
  return `<section class="page" id="page-usage" aria-labelledby="pageTitle">
    <div id="usageKpis" class="kpis" data-kpi-density="six"></div>
    <div class="grid3">
      ${panel('目标平台 · Platform', '解析请求次数', bars('usagePlatformBars'))}
      ${panel('请求与输入 · Input', '请求对象与输入方式各自计数', bars('requestedTypeBars'), {
        action: choice('input', [['requested_type', '请求对象'], ['input_type', '输入方式']]),
      })}
      ${panel('导出曲目规模 · Size', '仅含已记录曲目数的导出动作', '<div id="exportSizePlot" class="viz-compact"></div>')}
    </div>
    <div class="grid3">
      ${panel('文件格式 · Export', '每次导出动作的格式', bars('classicExport'), { action: share('classicExport') })}
      ${panel('复制模式 · Clipboard', '每次复制的内容模式', bars('classicClipboard'), { action: share('classicClipboard') })}
      ${panel('迁移跳转 · Migration', '唤起或交接，不代表导入完成', bars('usageMigrationBars'), { id: 'migrationPanel' })}
    </div>
    ${panel('解析请求地域分布 · Geography', '按已记录地区的请求次数', bars('requestGeoBars'), {
      action: choice('requestGeo', [['country', '国家 / 地区'], ['region', '中国省份']]),
    })}
  </section>`;
}

export function classicWeb() {
  return `<section class="page" id="page-web" aria-labelledby="pageTitle">
    <div id="webKpis" class="kpis" data-kpi-density="six"></div>
    ${panel('官网流量趋势 · Web Traffic', 'PV 和日去重访客，共用数量轴。', '<div id="websiteTrend"></div><p id="webHourNote" class="muted" hidden>小时访客数仅计该小时首次出现的当日访客。</p>')}
    <div class="grid3">
      ${panel('访问来源 · Referrer', '浏览事件次数', '<p id="webReferrerScope" class="muted" hidden>仅按日期，不跟随地区筛选。</p>' + bars('referrerBars'))}
      ${panel('浏览器 · Browser', '仅计 Web 环境事件', bars('classicBrowser'))}
      ${panel('终端与系统 · Device / OS', '仅计 Web 环境事件，不等于人数', '<p id="webEnvironmentScope" class="muted" hidden>环境分布只按日期，不跟随地区筛选。</p>' +
        bars('webEnvironmentBars') + '<h4>操作系统</h4>' + bars('classicOs'), { action: share('classicDevice') })}
    </div>
    ${panel('官网访客地域分布 · Geography', '只计 Web 日去重访客，多日为累计人次。', bars('webGeoBars'), {
      action: choice('webGeo', [['country', '来源国家'], ['region', '中国省份']]) + geo('webGeoView'),
    })}
  </section>`;
}

export function classicReliability() {
  return `<section class="page" id="page-reliability" aria-labelledby="pageTitle">
    <div id="reliabilityKpis" class="kpis" data-kpi-density="six"></div>
    <div class="grid3">
      ${panel('失败错误码 · Failure Code', '错误分类的记录次数', bars('failureBreakdownBars'))}
      ${panel('触发阶段 · Stage', '各阶段的失败记录', bars('classicStage'))}
      ${panel('解析耗时 · Latency', '只统计有记录的耗时区间', '<div id="latencyPlot" class="viz-compact"></div>')}
    </div>
    <div class="grid3">
      ${panel('细分原因 · Reason', '与错误码、阶段不同维度，不相加。', bars('classicReason'))}
      ${panel('服务商路径 · Provider', '服务商调度失败路径', bars('providerBars'))}
      ${panel('诊断端点 · Endpoint', '全部解析端点调用，含成功。', bars('endpointBars'))}
    </div>
  </section>`;
}

export function classicMigration() {
  return `<div class="grid2 equal">
    ${panel('迁移跳转目标 · Destinations', '只计唤起与交接', bars('classicIntegrationDestinations'))}
    ${panel('迁移跳转来源 · Providers', '服务商分类分布', bars('classicIntegrationProviders'))}
  </div>`;
}
