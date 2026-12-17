import type { AnalyticsSlice, ResolveCell, ResolveCounts } from './types';

export const text = (value: unknown): string => String(value ?? '').replace(/[&<>"']/g, (char) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!
);
const numberFormatter = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 });
export const formatNumber = (value: number) => numberFormatter.format(value);
const DAY = 86_400_000;
const count = (row: Record<string, string | number>, metric: string) => Number(row[metric] || 0);

export function webTraffic(slice: AnalyticsSlice): { page_view: number; visitor_unique: number } {
  return (slice.webTimeseries || []).reduce<{ page_view: number; visitor_unique: number }>((totals, day) => ({
    page_view: totals.page_view + count(day, 'page_view'),
    visitor_unique: totals.visitor_unique + count(day, 'visitor_unique'),
  }), { page_view: 0, visitor_unique: 0 });
}

export function countDelta(current: number, previous?: number): string {
  if (previous === undefined) return '—';
  if (current === previous) return '持平';
  if (previous === 0) return '新增 ' + formatNumber(current);
  const change = 100 * (current - previous) / previous;
  return (change > 0 ? '+' : '') + change.toFixed(1) + '%';
}

export function rateDelta(current: number, previous: number): string {
  const change = current - previous;
  return Math.abs(change) < 0.05 ? '持平' : (change > 0 ? '+' : '') + change.toFixed(1) + ' 个百分点';
}

export function snapshotStatus(generatedAt?: string, latest?: string | null, now = new Date()): 'fresh' | 'stale' | 'unknown' {
  if (!generatedAt || !Number.isFinite(Date.parse(generatedAt)) || !latest || !Number.isFinite(Date.parse(latest))) return 'unknown';
  const utcDay = Date.parse(now.toISOString().slice(0, 10));
  return +now - Date.parse(generatedAt) > DAY * 1.5 || utcDay - Date.parse(latest) > DAY * 2 ? 'stale' : 'fresh';
}

export function platformMovers(cells: ResolveCell[]) {
  const platforms = new Map<string, { category: string; requests: number; previous: number; failures: number }>();
  for (const cell of cells) {
    const current = platforms.get(cell.category) || { category: cell.category, requests: 0, previous: 0, failures: 0 };
    current.requests += cell.requests;
    current.previous += cell.previous?.requests || 0;
    current.failures += cell.failures;
    platforms.set(cell.category, current);
  }
  return Array.from(platforms.values()).map((row) => ({ ...row, delta: row.requests - row.previous }));
}

interface WeightedCount { value: number; secondary?: number; requests?: number; }
export interface PlotPoint {
  label: string;
  axis?: string;
  date?: string;
  value: number | null;
  secondary?: number | null;
  rate?: number | null;
  previous?: number | null;
  requests?: number;
  note?: string;
}

type SeriesRow = Record<string, string | number>;

function byCalendar(
  rows: SeriesRow[],
  previous: SeriesRow[],
  dates: AnalyticsSlice['filters'],
  comp: AnalyticsSlice['comparison'],
  get: (row: SeriesRow) => WeightedCount | null,
): Array<{ start: string; end: string; current: WeightedCount | null; previous: WeightedCount | null; missingDays: number }> {
  const start = Date.parse(dates.from), end = Date.parse(dates.to);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return [];
  const span = Math.round((end - start) / DAY) + 1;
  const step = span <= 112 ? 1 : Math.ceil(span / (112 * 7)) * 7;
  const prevStart = comp ? Date.parse(comp.from) : null;
  const groups = Array.from({ length: Math.ceil(span / step) }, (_, i) => ({
    start: new Date(start + i * step * DAY).toISOString().slice(0, 10),
    end: new Date(Math.min(end, start + (i * step + step - 1) * DAY)).toISOString().slice(0, 10),
    current: null as WeightedCount | null, previous: null as WeightedCount | null,
    missingDays: Math.min(step, span - i * step),
  }));
  const tally = (data: SeriesRow[], base: number, key: 'current' | 'previous') => {
    for (const row of data) {
      const days = Math.round((Date.parse(String(row.date)) - base) / DAY);
      if (!Number.isFinite(days) || days < 0 || days >= span) continue;
      const g = groups[Math.floor(days / step)];
      const counts = get(row);
      if (!counts) continue;
      if (key === 'current') g.missingDays--;
      if (!g[key]) g[key] = { value: 0, secondary: 0, requests: 0 };
      g[key].value += counts.value;
      g[key].secondary = (g[key].secondary || 0) + (counts.secondary || 0);
      g[key].requests = (g[key].requests || 0) + (counts.requests || 0);
    }
  };
  tally(rows, start, 'current');
  if (prevStart !== null) tally(previous, prevStart, 'previous');
  return groups;
}

export function trendPoints(slice: AnalyticsSlice, kind: 'resolve' | 'web', compare: boolean): PlotPoint[] {
  const isWeb = kind === 'web';
  const compareWindow = compare ? slice.comparison : undefined;
  const rows = isWeb ? slice.webTimeseries || [] : slice.timeseries;
  const hours = isWeb ? slice.webHourlyTimeseries || [] : slice.hourlyTimeseries;
  const previous = isWeb ? slice.previousWebTimeseries || [] : slice.previousTimeseries || [];
  const read = (row: SeriesRow): WeightedCount | null => {
    if (isWeb) {
      if (!('page_view' in row) && !('visitor_unique' in row)) return null;
      return { value: count(row, 'page_view'), secondary: count(row, 'visitor_unique') };
    }
    if (!('resolve_request' in row) && !('resolve_failure' in row) &&
        !('playlist_success' in row) && !('user_success' in row)) return null;
    return { value: count(row, 'playlist_success') + count(row, 'user_success'),
      secondary: count(row, 'resolve_failure'), requests: count(row, 'resolve_request') };
  };
  const point = (current: WeightedCount | null, prior: WeightedCount | null): Omit<PlotPoint, 'label'> => {
    if (!current) return { value: null, previous: prior ? (isWeb ? prior.secondary : prior.requests) : null };
    return {
      value: current.value,
      secondary: current.secondary || 0,
      requests: isWeb ? undefined : current.requests,
      rate: !isWeb && current.requests && (current.secondary || 0) <= current.requests ?
        (100 * (current.secondary || 0)) / current.requests : null,
      previous: prior ? (isWeb ? prior.secondary : prior.requests) : null,
    };
  };
  const single = slice.filters.from && slice.filters.from === slice.filters.to;
  const checkedHours = hours.filter((r) => read(r) !== null);
  if (single && checkedHours.length) {
    const snapshot = new Date(slice.generatedAt || Date.now());
    const today = Number.isFinite(+snapshot) && slice.filters.to === snapshot.toISOString().slice(0, 10);
    const hoursByKey = new Map(checkedHours.map((r) => [Number(r.hour), r]));
    const previousRows = isWeb && compareWindow ? slice.previousWebHourlyTimeseries || [] : [];
    const prevByKey = new Map(previousRows.map((r) => [Number(r.hour), r]));
    return Array.from({ length: 24 }, (_, i) => {
      const hour = String(i).padStart(2, '0') + ':00';
      const future = today && i > snapshot.getUTCHours();
      // Request-hour rows were introduced later than the daily rollup. Fill zero
      // within a day only if real hourly data exists for that selected metric.
      const current = !future ? (hoursByKey.has(i) ? read(hoursByKey.get(i)!) : { value: 0, secondary: 0, requests: 0 }) : null;
      return { ...point(current, prevByKey.has(i) ? read(prevByKey.get(i)!) : null), label: hour,
        note: future ? '快照之后，尚未采集' : undefined };
    });
  }
  return byCalendar(rows, previous, slice.filters, compareWindow, read)
    .map((g) => ({
      ...point(g.current, g.previous),
      label: g.start === g.end ? g.start : g.start + ' 至 ' + g.end,
      axis: g.start.slice(5),
      date: g.start === g.end ? g.start : undefined,
      note: !g.current ? '无记录' : g.missingDays > 0 ? g.missingDays + ' 天无记录' : undefined,
    }));
}

export function securityPoints(events: { date: string; events: number }[], filters: AnalyticsSlice['filters']): PlotPoint[] {
  if (!events.length) return [];
  const window = { ...filters, from: filters.from || events[0].date, to: filters.to || events[events.length - 1].date };
  return byCalendar(events, [], window, undefined, (row) => ({ value: count(row, 'events') }))
    .map((p) => ({
      label: p.start === p.end ? p.start : p.start + ' 至 ' + p.end,
      axis: p.start.slice(5),
      value: p.current?.value ?? 0,
    }));
}

export function columnsForBuckets(order: readonly string[], values: { name: string; count: number }[]): PlotPoint[] {
  const mapped = new Map(values.map((item) => [item.name, item.count]));
  const known = new Set(order);
  return [...order, ...values.filter((item) => !known.has(item.name)).map((item) => item.name)]
    .map((label) => ({ label, value: mapped.get(label) || 0 }));
}

export const LOW_SAMPLE = 20;
export function describeCell(cell?: ResolveCounts): { label: string; kind: string } {
  if (!cell?.requests) return { label: '—', kind: 'absent' };
  if (cell.success + cell.failures > cell.requests) return { label: '待核对', kind: 'small' };
  const ratio = cell.success / cell.requests;
  return {
    label: (ratio * 100).toFixed(1) + '%',
    kind: cell.requests < LOW_SAMPLE ? 'small' : ratio >= 0.98 ? 'good' : ratio >= 0.93 ? 'fair' : 'bad',
  };
}
