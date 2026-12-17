import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DashboardApp } from '../main';
import { ClassicDashboardApp } from '../historical';
import { readDashboardRoute, readLayout, saveLayout } from '../view-state';
import { buildAnalyticsSlice, buildQuarantineSlice } from '../engine';
import { countDelta, describeCell, rateDelta, snapshotStatus, trendPoints } from '../visuals';
import type { AnalyticsSnapshot, FeedbackRow } from '../types';

const mock = vi.hoisted(() => ({ snapshot: vi.fn(), updateStatus: vi.fn(), token: vi.fn(), verify: vi.fn(), clear: vi.fn() }));
vi.mock('../api', () => ({
  fetchSnapshot: mock.snapshot,
  updateFeedbackStatus: mock.updateStatus,
  DashboardApiError: class extends Error {
    constructor(message: string, _code: string, public status: number) { super(message); }
  },
}));
vi.mock('../auth', () => ({
  getAuthToken: mock.token, verifyAuthToken: mock.verify, clearAuthToken: mock.clear,
  isRemembered: () => false, saveAuthToken: vi.fn(),
}));

function snapshot(): AnalyticsSnapshot {
  const data: AnalyticsSnapshot = {
    version: 2, generatedAt: '2026-12-17T13:05:00.000Z',
    dailyCore: [], hourlyCore: [], geo: [], breakdowns: [], clientEnv: [], quarantine: [], feedback: [],
  };
  for (let day = 3; day <= 16; day++) {
    const date = '2026-12-' + String(day).padStart(2, '0');
    function record(channel: string, client_id: string, platform: string, metric: string, count: number) {
      const row = { date, channel, client_id, platform, metric, count };
      data.dailyCore.push(row);
      data.geo.push({ ...row, country: 'CN', region: 'BJ' });
    }
    record('web', 'official_web', 'none', 'page_view', 10);
    record('web', 'official_web', 'none', 'visitor_unique', 8);
    record('plugin', 'musicfree', 'none', 'active_user', 5);
    record('web', 'official_web', 'spotify', 'resolve_request', 30);
    record('web', 'official_web', 'spotify', 'playlist_success', 27);
    record('web', 'official_web', 'spotify', 'resolve_failure', 3);
    record('api', 'tester', 'spotify', 'resolve_request', 1);
    record('api', 'tester', 'spotify', 'resolve_failure', 1);
    data.clientEnv.push(
      { date, channel: 'web', client_id: 'official_web', device_class: 'desktop', browser_family: 'chrome', os_family: 'windows', count: 100 },
      { date, channel: 'plugin', client_id: 'musicfree', device_class: 'mobile', browser_family: 'safari', os_family: 'ios', count: 900 },
    );
  }
  data.feedback.push({
    id: 1, status: 'pending', error_code: 'PARSE_ERROR', source_url: 'https://example.test/playlist', platform: 'spotify',
    first_reported_at: '2026-12-16T15:03:00Z', last_reported_at: '2026-12-16T15:03:00Z', report_count: 1,
  } satisfies FeedbackRow);
  data.quarantine = Array.from({ length: 35 }, (_, index) => ({
    id: index + 1, incident_date: '2026-12-16T01:00:00Z', count: 2, reason: 'test-fixture',
  }));
  return data;
}

const run = async () => {
  const el = document.createElement('div');
  el.id = 'app';
  document.body.append(el);
  const app = new DashboardApp(el);
  await app.start();
  return app;
};
const click = (selector: string) => document.querySelector<HTMLElement>(selector)!.click();

beforeEach(() => {
  vi.setSystemTime(new Date('2026-12-17T14:00:00.000Z'));
  history.replaceState(null, '', '/');
  localStorage.removeItem('playlistout_insights_layout');
  mock.token.mockReturnValue('test fixture');
  mock.snapshot.mockImplementation(async () => snapshot());
  mock.updateStatus.mockResolvedValue(undefined);
  mock.verify.mockResolvedValue(true);
  vi.stubGlobal('confirm', () => true);
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => {
  document.getElementById('logoutBtn')?.click();
  document.body.replaceChildren();
  document.getElementById('dashboard-injected-styles')?.remove();
  history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe('dashboard charts and filters', () => {
  it('uses separate client+channel, counts real changes, and leaves gaps for unavailable days', () => {
    const data = snapshot();
    const slice = buildAnalyticsSlice(data, { from: '2026-12-10', to: '2026-12-16' });
    expect(slice.comparison).toEqual({ from: '2026-12-03', to: '2026-12-09' });
    expect(slice.resolveMatrix.map((r) => r.requests).sort((a, b) => a - b)).toEqual([7, 210]);
    expect(describeCell(slice.resolveMatrix.find((r) => r.channel === 'api')).kind).toBe('small');
    expect(describeCell()).toEqual({ label: '—', kind: 'absent' });
    const first = trendPoints(slice, 'resolve', true)[0];
    expect(first).toMatchObject({ value: 27, secondary: 4, requests: 31, previous: 31 });
    const missing = buildAnalyticsSlice(data, { from: '2026-12-14', to: '2026-12-17' });
    expect(missing.comparison).toBeUndefined();
    const points = trendPoints(missing, 'resolve', true);
    expect(points[points.length - 1]?.value).toBeNull();
    expect(countDelta(12, 0)).toBe('新增 12');
    expect(rateDelta(96, 94)).toBe('+2.0 个百分点');
    expect(snapshotStatus('2026-12-13T14:00:00.000Z', '2026-12-13')).toBe('stale');
  });

  it('loads usage deep links, keeps inactive pages idle, and drills matrix cells with exact filters', async () => {
    history.replaceState(null, '', '#usage');
    await run();
    expect(document.querySelector('.page.active')?.id).toBe('page-usage');
    expect(document.getElementById('overviewKpis')?.children).toHaveLength(0);
    click('[data-page="overview"]');
    click('#resolveMatrix [data-platform="spotify"][data-channel="api"]');
    expect(document.querySelector('.page.active')?.id).toBe('page-reliability');
    expect(location.hash).toContain('platform=spotify');
    expect(location.hash).toContain('channel=api');
    expect(document.getElementById('reliabilityKpis')?.textContent).toContain('7 次请求');
  });

  it('does not mix plugin devices into Web or relabel request counts as visitor counts', async () => {
    history.replaceState(null, '', '#web');
    await run();
    expect(document.getElementById('webEnvironmentBars')?.textContent).toContain('桌面电脑');
    expect(document.getElementById('webEnvironmentBars')?.textContent).not.toContain('移动手机');
    click('[data-choice="environment"] [data-key="browsers"]');
    expect(document.getElementById('webEnvironmentBars')?.textContent).not.toContain('Safari');
    click('[data-choice="webGeoView"] [data-key="table"]');
    expect(document.getElementById('webGeoBars')?.textContent).toContain('访客人次');
    expect(document.getElementById('webGeoBars')?.textContent).toContain('56');
  });

  it('applies client drilldown on the active view', async () => {
    history.replaceState(null, '', '#dau');
    await run();
    click('.btn-drill-client[data-client="musicfree"]');
    expect((document.getElementById('filterClient') as HTMLSelectElement).value).toBe('musicfree');
    expect(location.hash).toContain('channel=plugin');
  });


  it('draws success above and failures below a labeled zero line without negating the numbers', async () => {
    await run();
    const el = document.getElementById('overviewTrend')!;
    expect(el.querySelector('.viz-diverging [data-zero-baseline]')).not.toBeNull();
    const day = el.querySelector<HTMLButtonElement>('.viz-slot')!;
    expect(day.getAttribute('aria-label')).toContain('成功（向上） 27');
    expect(day.getAttribute('aria-label')).toContain('失败（向下） 4');
    expect(day.getAttribute('aria-label')).not.toMatch(/失败[^\d]*-4/);
    const expectedRatio = 27 / 4;
    const success = parseFloat(day.querySelector<HTMLElement>('i.viz-volume')!.style.height);
    const failure = parseFloat(day.querySelector<HTMLElement>('i.viz-fail')!.style.height);
    expect(success / failure).toBeCloseTo(expectedRatio);
    expect(el.querySelector('.viz-quality')?.textContent).toContain('独立百分比轴');
  });

  it('hands off the same authorized snapshot to the historical DOM without a second snapshot request', async () => {
    history.replaceState(null, '', '#web?country=CN&from=2026-12-10&to=2026-12-16');
    const app = await run();
    const oldStyles = document.getElementById('dashboard-injected-styles');
    const shared = app.handoff();
    const root = document.getElementById('app')!;
    app.detach();
    expect(oldStyles?.isConnected).toBe(false);

    const classic = new ClassicDashboardApp(root);
    await classic.start(shared);
    expect(document.querySelector('.insights-shell')).toBeNull();
    expect(document.querySelector('header.top .tab-icon')?.textContent).toBe('📊');
    expect(document.querySelector('main .filter-card .date-tools')).not.toBeNull();
    expect(document.querySelector('#webTrendCanvas')).toBeInstanceOf(HTMLCanvasElement);
    expect(document.querySelector('.page.active')?.id).toBe('page-web');
    expect((document.getElementById('filterCountry') as HTMLSelectElement).value).toBe('CN');
    expect((document.getElementById('fromDateInput') as HTMLInputElement).value).toBe('2026-12-10');
    expect(location.hash).toContain('to=2026-12-16');
    expect(mock.snapshot).toHaveBeenCalledTimes(1);
    expect(mock.verify).not.toHaveBeenCalled();
    expect(document.getElementById('browserBars')?.textContent).toContain('Chrome');
    expect(document.getElementById('browserBars')?.textContent).not.toContain('Safari');
    click('[data-target="webCountry"] [data-view="table"]');
    expect(document.querySelector('#webCountryBars table')?.textContent).toContain('累计人次');
    click('#webCountryBars [data-name="CN"]');
    expect(document.getElementById('webGeoRegionContainer')?.style.display).not.toBe('none');
    expect(document.getElementById('webRegionBars')?.textContent).toContain('BJ');
    expect(document.getElementById('webRegionBars')?.textContent).not.toContain('贝宁');

    click('[data-page="overview"]');
    expect(document.querySelectorAll('#overviewKpis .card.kpi-card')).toHaveLength(6);
    expect(document.getElementById('trendCanvas')).toBeInstanceOf(HTMLCanvasElement);
    click('[data-target="platform"] [data-view="donut"]');
    expect(document.querySelector('#platformBars .donut-slice')).not.toBeNull();

    click('[data-page="feedback"]');
    click('.status-btn[data-status="resolved"]');
    await vi.waitFor(() => expect(document.getElementById('fbCountResolved')?.textContent).toBe('1'));
    const edited = classic.handoff();
    classic.detach();
    expect(edited?.snapshot).toBe(shared?.snapshot);
    const notebook = new DashboardApp(root);
    await notebook.start(edited);
    expect(document.querySelector('.insights-shell')?.getAttribute('data-layout')).toBe('notebook');
    expect(document.querySelector('.page.active')?.id).toBe('page-feedback');
    expect(document.getElementById('fbCountResolved')?.textContent).toBe('1');
    expect(mock.snapshot).toHaveBeenCalledTimes(1);
  });

  it('keeps the local mode preference separate from valid shared date and filter links', () => {
    expect(readLayout()).toBe('notebook');
    saveLayout('classic');
    expect(readLayout()).toBe('classic');
    expect(readDashboardRoute('#usage?from=2026-12-10&to=2026-12-16&channel=cli&compare=0', '2026-12-17'))
      .toMatchObject({ page: 'usage', preset: '', filters: { channel: 'cli', from: '2026-12-10' }, compare: false });
    expect(readDashboardRoute('#web?from=2026-02-29&to=2026-03-01', '2026-12-17', 'all').preset).toBe('all');
  });

  it('keeps flags in notebook rankings and separates countries from province codes', async () => {
    history.replaceState(null, '', '#web?country=CN');
    await run();
    expect(document.querySelector('#webGeoBars [data-flag="cn"]')).not.toBeNull();
    click('[data-choice="webGeoView"] [data-key="table"]');
    expect(document.querySelector('#webGeoBars tr [data-flag="cn"]')).not.toBeNull();
    click('[data-choice="webGeo"] [data-key="region"]');
    expect(document.querySelector('#webGeoBars [data-flag="bj"]')).toBeNull();
    expect(document.querySelector('#webGeoBars .geo-fallback')).not.toBeNull();
  });

  it('keeps feedback writes and quarantine paging scoped to the authorized dashboard', async () => {
    await run();
    click('[data-page="feedback"]');
    click('.status-btn[data-status="resolved"]');
    await vi.waitFor(() => expect(mock.updateStatus).toHaveBeenCalledWith('test fixture', 1, 'resolved'));
    await vi.waitFor(() => expect(document.getElementById('fbCountResolved')?.textContent).toBe('1'));
    click('[data-page="security"]');
    expect(document.querySelectorAll('#quarantineRows tr')).toHaveLength(25);
    click('#quarantinePager [data-dir="next"]');
    expect(document.querySelectorAll('#quarantineRows tr')).toHaveLength(10);
    expect(mock.updateStatus).toHaveBeenCalledTimes(1);
    expect(buildQuarantineSlice(snapshot(), { from: '2026-12-16', to: '2026-12-16', offset: 26 }).quarantine).toHaveLength(9);
  });
});
