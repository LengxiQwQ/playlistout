import type { AnalyticsSnapshot, FilterDimension, FilterParams } from './types';

export type DashboardLayout = 'notebook' | 'classic';
const preference = 'playlistout_insights_layout';

export function readLayout(): DashboardLayout {
  try { return localStorage.getItem(preference) === 'classic' ? 'classic' : 'notebook'; }
  catch { return 'notebook'; }
}
export function saveLayout(layout: DashboardLayout): void {
  try { localStorage.setItem(preference, layout); } catch { /* optional browser preference */ }
}

const pages = ['overview', 'usage', 'web', 'dau', 'reliability', 'integrations', 'feedback', 'security'] as const;
export type PageId = (typeof pages)[number];
export const isPage = (value: string): value is PageId => (pages as readonly string[]).includes(value);
export const DIMENSIONS: readonly FilterDimension[] = ['channel', 'client', 'platform', 'country', 'region'];
const presets = ['7', '30', 'all', 'today', 'yesterday', 'daybefore', 'day3'];

export function readDashboardRoute(hash: string, today: string, defaultPreset = '7') {
  const [key, raw] = hash.slice(1).split('?');
  const query = new URLSearchParams(raw || '');
  const validDate = (date: string | null): date is string =>
    Boolean(date && /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= today &&
      Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date);
  const from = query.get('from');
  const to = query.get('to');
  const preset = query.get('preset') || '';
  const hasDates = validDate(from) && validDate(to) && from <= to;
  const page: PageId = isPage(key) ? key : 'overview';
  const filters: FilterParams = {
    from: hasDates ? from : '', to: hasDates ? to : '',
    exclude_my: query.get('exclude_my') === '1',
  };
  for (const dim of DIMENSIONS) filters[dim] = query.get(dim) || '';
  return { page, preset: hasDates ? '' : presets.includes(preset) ? preset : defaultPreset, filters, compare: query.get('compare') !== '0' };
}

export function writeDashboardRoute(page: PageId, preset: string, filters: FilterParams, compare: boolean, mode: 'replace' | 'push'): void {
  const query = new URLSearchParams();
  if (preset && preset !== '7') query.set('preset', preset);
  else if (!preset && filters.from && filters.to) {
    query.set('from', filters.from);
    query.set('to', filters.to);
  }
  for (const dim of DIMENSIONS) if (filters[dim]) query.set(dim, filters[dim]!);
  if (filters.exclude_my) query.set('exclude_my', '1');
  if (!compare) query.set('compare', '0');
  const hash = '#' + page + (query.size ? '?' + query : '');
  if (window.location.hash !== hash) history[mode === 'push' ? 'pushState' : 'replaceState'](null, '', hash);
}

export type FeedbackView = {
  status: string;
  sort: 'recent' | 'frequent' | 'oldest_pending';
  errorCode: string;
};

// Only same-page memory is used for the snapshot. Both renderers still use the
// existing auth storage and backend endpoints; layout preference contains no data.
export type DashboardHandoff = { snapshot: AnalyticsSnapshot; feedback: FeedbackView };
export interface DashboardRenderer {
  start(handoff?: DashboardHandoff): Promise<void>;
  handoff(): DashboardHandoff | undefined;
  detach(): void;
}
