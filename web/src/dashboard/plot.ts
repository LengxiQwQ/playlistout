import { formatNumber, text, type PlotPoint } from './visuals';

type Series = {
  label: string;
  values: (number | null)[];
  color: 'web' | 'cli' | 'plugin';
};

type PlotOptions = {
  label: string;
  primary: string;
  secondary?: string;
  previous?: string;
  diverging?: boolean;
  lines?: boolean;
  quality?: boolean;
  color?: 'visit' | 'active' | 'usage' | 'security';
  series?: Series[];
  formatAxis?: (s: string) => string;
  onDay?: (date: string) => void;
};

const roundedCeiling = (max: number) => {
  if (max < 2) return 2;
  const magnitude = 10 ** Math.floor(Math.log10(max));
  return Math.ceil(max / magnitude) * magnitude;
};

function line(points: (number | null)[], max: number, baseline = 100, span = 100) {
  let previous = false;
  return points.map((p, i) => {
    if (p === null) {
      previous = false;
      return '';
    }
    const x = ((i + 0.5) / points.length * 1000).toFixed(2);
    const y = (baseline - p / max * span).toFixed(2);
    const segment = previous ? 'L' + x + ' ' + y : 'M' + x + ' ' + y + ' h.4';
    previous = true;
    return segment;
  }).join(' ');
}

function path(points: (number | null)[], max: number, cls: string, baseline?: number, span?: number) {
  return `<path class="${cls}" vector-effect="non-scaling-stroke" d="${line(points, max, baseline, span)}" />`;
}

export function renderPlot(el: HTMLElement, points: PlotPoint[], options: PlotOptions): void {
  if (!points.some((p) => p.value !== null || p.previous != null)) {
    el.innerHTML = '<div class="viz-empty">所选范围没有可绘制的记录</div>';
    return;
  }
  const n = points.length;
  const { diverging = false, lines = false, series = [] } = options;
  const maximum = roundedCeiling(Math.max(...points.map((p, i) =>
    Math.max(p.value ?? 0, p.secondary ?? 0, p.previous ?? 0, ...series.map((s) => s.values[i] ?? 0)),
  )));
  const rates = points.map((p) => p.rate ?? null);
  const qualityMax = roundedCeiling(Math.max(...rates.map((rate) => rate ?? 0)));
  const scale = diverging ? 50 : 100;
  const percentHeight = (value: number) => `${scale * value / maximum}%`;
  const ticks = n <= 7 ? Array.from({ length: n }, (_, i) => i) :
    [0, Math.round((n - 1) / 4), Math.round((n - 1) / 2), Math.round((n - 1) * 3 / 4), n - 1];
  const legend = (name: string, kind: string) => `<span><i class="${kind}"></i>${text(name)}</span>`;
  const chartLabel = (p: PlotPoint, index: number) => [
    p.label,
    p.value === null ? (p.note || '无记录') : options.primary + ' ' + formatNumber(p.value),
    p.secondary != null && options.secondary ? options.secondary + ' ' + formatNumber(p.secondary) : '',
    p.requests != null && p.requests !== (p.value || 0) + (p.secondary || 0) ? '请求总数 ' + formatNumber(p.requests) + ' · 终态待核对' : '',
    p.rate != null ? '失败率 ' + p.rate.toFixed(1) + '%' : '',
    p.previous != null && options.previous ? options.previous + ' ' + formatNumber(p.previous) : '',
    ...series.filter((s) => s.values[index] != null).map((s) => s.label + ' ' + formatNumber(s.values[index]!)),
  ].filter(Boolean).join(' · ');
  const scaleValues = diverging ? [maximum, maximum / 2, 0, -maximum / 2, -maximum] : [maximum, maximum / 2, 0];
  const lineAxis = diverging ? 50 : 100;
  const secondary = points.map((p) => p.secondary ?? null);
  const previous = points.map((p) => p.previous ?? null);
  const initial = points.map((p, i) => ({ p, i })).reverse().find(({ p }) => p.value !== null);
  el.innerHTML = `
    <div class="viz-root" data-series-color="${options.color || 'visit'}">
      <div class="viz-legend">${legend(options.primary, 'key-volume')}
        ${options.secondary ? legend(options.secondary, diverging ? 'key-fail' : 'key-line') : ''}
        ${options.previous ? legend(options.previous, 'key-previous') : ''}
        ${series.map((s) => legend(s.label, 'key-' + s.color)).join('')}
      </div>
      <div class="viz-layout" aria-label="${text(options.label)}">
        <div class="viz-scale" aria-hidden="true">${scaleValues.map((v) => `<span>${formatNumber(v)}</span>`).join('')}</div>
        <div class="viz-plot ${diverging ? 'viz-diverging' : ''}" role="group" aria-label="使用方向键浏览数据">
          ${points.map((p, i) => `<button class="viz-slot" type="button" data-index="${i}" tabindex="${i === 0 ? 0 : -1}"
            aria-label="${text(chartLabel(p, i))}" aria-pressed="false" title="${text(chartLabel(p, i))}">
            ${p.value === null ? '<i class="viz-missing" aria-hidden="true"></i>' : lines ? '' : `
              <i class="viz-volume" aria-hidden="true" style="height:${percentHeight(p.value)}"></i>
              ${diverging && p.secondary ? `<i class="viz-fail" aria-hidden="true" style="height:${percentHeight(p.secondary)}"></i>` : ''}
            `}
          </button>`).join('')}
          ${diverging ? '<i class="viz-zero" data-zero-baseline aria-hidden="true"></i>' : ''}
          <svg class="viz-lines" viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
            ${lines ? path(points.map((p) => p.value), maximum, 'viz-line-primary', lineAxis, scale) : ''}
            ${options.secondary && (!diverging || lines) ? path(secondary, maximum, diverging ? 'viz-line-quality' : 'viz-line-secondary', lineAxis, diverging ? -scale : scale) : ''}
            ${options.previous ? path(previous, maximum, 'viz-line-previous', lineAxis, scale) : ''}
            ${series.map((s) => path(s.values, maximum, 'viz-line-' + s.color, lineAxis, scale)).join('')}
          </svg>
        </div>
        ${options.quality && rates.some((rate) => rate != null) ? `<div class="viz-scale viz-scale-quality" aria-hidden="true"><span>${qualityMax}%</span><span>0%</span></div>
          <div class="viz-quality">
            <span>失败率 · 独立百分比轴</span><svg class="viz-lines" viewBox="0 0 1000 100" preserveAspectRatio="none" aria-label="失败率趋势">
            ${path(rates, qualityMax, 'viz-line-quality')}</svg>
          </div>` : ''}
        <div></div><div class="viz-ticks" aria-hidden="true">
          ${ticks.map((i, j) => {
            const p = points[i];
            return `<span style="left:${(i + 0.5) / n * 100}%" class="${j === 0 ? 'first' : j === ticks.length - 1 ? 'last' : ''}">
              ${text(options.formatAxis?.(p.axis || p.label) || p.axis || p.label)}</span>`;
          }).join('')}
        </div>
      </div>
      <div class="viz-caption">
        <span data-plot-caption>${points.some((p) => p.value === null) ? '虚线短标记表示无记录，不等于零。' : initial ? text(chartLabel(initial.p, initial.i)) : ''}</span>
        ${options.onDay ? '<button type="button" class="mini" data-plot-day hidden>查看这一天 →</button>' : ''}
      </div>
    </div>`;
  const buttons = Array.from(el.querySelectorAll<HTMLButtonElement>('.viz-slot'));
  const caption = el.querySelector<HTMLElement>('[data-plot-caption]')!;
  const day = el.querySelector<HTMLButtonElement>('[data-plot-day]');
  let active = 0;
  function present(i: number, select: boolean) {
    const p = points[i];
    caption.textContent = chartLabel(p, i) + (p.note && p.value !== null ? ' · ' + p.note : '');
    if (!select) return;
    buttons[active].tabIndex = -1;
    buttons[active].setAttribute('aria-pressed', 'false');
    active = i;
    buttons[i].tabIndex = 0;
    buttons[i].setAttribute('aria-pressed', 'true');
    if (day) day.hidden = !p.date || p.value === null;
  }
  for (const [i, button] of buttons.entries()) {
    button.onpointerenter = () => present(i, false);
    button.onfocus = () => present(i, true);
    button.onclick = () => present(i, true);
    button.onkeydown = (event) => {
      let next: number;
      if (event.key === 'ArrowRight') next = i + 1;
      else if (event.key === 'ArrowLeft') next = i - 1;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = n - 1;
      else return;
      event.preventDefault();
      buttons[Math.max(0, Math.min(n - 1, next))].focus();
    };
  }
  if (day) day.onclick = () => {
    const date = points[active].date;
    if (date) options.onDay?.(date);
  };
}
