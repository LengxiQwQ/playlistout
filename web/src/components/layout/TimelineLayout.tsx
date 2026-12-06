import React from 'react';
import { Reveal } from '../motion/Reveal';
import { calculateRunningDays } from '../../utils/uptime';
import { AnimatedCounter } from '../stats/AnimatedCounter';
import { useOffscreenPause } from '../../hooks/useOffscreenPause';
import { useLiveStats } from '../../hooks/useLiveStats';
import { useTranslation } from '../../i18n';
import type { PinboardLayoutSlots } from './PinboardLayout';

const MiniCassetteSvg: React.FC = React.memo(() => (
  <svg className="layout-a-svg-cassette" width="90" height="60" viewBox="0 0 96 64" fill="none" aria-hidden="true">
    <rect x="4" y="6" width="88" height="52" rx="12" fill="var(--tint-strawberry-bg)" stroke="var(--accent-strawberry)" strokeWidth="2" />
    <rect x="14" y="14" width="68" height="24" rx="6" fill="var(--bg-surface)" stroke="var(--accent-strawberry)" strokeWidth="1.6" />
    <rect x="14" y="14" width="68" height="6" rx="3" fill="var(--tint-lemon-bg)" />
    <g className="cassette-reel-l">
      <circle cx="33" cy="28" r="6.5" fill="var(--tint-lemon-bg)" stroke="var(--accent-lemon)" strokeWidth="1.6" />
      <line x1="33" y1="22.5" x2="33" y2="33.5" stroke="var(--accent-lemon)" strokeWidth="1.2" />
      <line x1="27.5" y1="28" x2="38.5" y2="28" stroke="var(--accent-lemon)" strokeWidth="1.2" />
      <circle cx="33" cy="28" r="2.2" fill="var(--bg-surface)" />
    </g>
    <g className="cassette-reel-r">
      <circle cx="63" cy="28" r="6.5" fill="var(--tint-mint-bg)" stroke="var(--status-normal-border)" strokeWidth="1.6" />
      <line x1="63" y1="22.5" x2="63" y2="33.5" stroke="var(--status-normal-border)" strokeWidth="1.2" />
      <line x1="57.5" y1="28" x2="68.5" y2="28" stroke="var(--status-normal-border)" strokeWidth="1.2" />
      <circle cx="63" cy="28" r="2.2" fill="var(--bg-surface)" />
    </g>
    <line x1="40" y1="28" x2="56" y2="28" stroke="var(--text-muted)" strokeWidth="1.6" strokeDasharray="3 2.5" />
    <path d="M24 58L29 45H67L72 58" fill="var(--tint-strawberry-bg-soft)" stroke="var(--accent-strawberry)" strokeWidth="1.6" />
  </svg>
));

const MiniVinylSvg: React.FC = React.memo(() => (
  <svg className="layout-a-svg-vinyl" width="74" height="74" viewBox="0 0 76 76" fill="none" aria-hidden="true">
    <g className="vinyl-disc">
      <circle cx="38" cy="38" r="32" fill="var(--text)" stroke="var(--line-ink)" strokeWidth="2" />
      <circle cx="38" cy="38" r="24" stroke="var(--text-muted)" strokeWidth="1.3" strokeDasharray="6 4" />
      <circle cx="38" cy="38" r="18" stroke="var(--text-faint)" strokeWidth="1" strokeDasharray="3 5" opacity="0.75" />
      <circle cx="38" cy="38" r="12.5" fill="var(--tint-mint-bg)" stroke="var(--status-normal-border)" strokeWidth="1.6" />
      <circle cx="38" cy="38" r="3.6" fill="var(--bg-surface)" />
      <path d="M18 22C22 17 28 14 34 13" stroke="var(--bg-surface)" strokeWidth="2.2" strokeLinecap="round" opacity="0.34" />
      <path d="M56 54C52 59 46 62 40 63" stroke="var(--bg-surface)" strokeWidth="1.8" strokeLinecap="round" opacity="0.22" />
    </g>
  </svg>
));

const MiniEnvelopeSvg: React.FC = React.memo(() => (
  <svg className="layout-a-svg-envelope" width="80" height="58" viewBox="0 0 84 62" fill="none" aria-hidden="true">
    <rect x="4" y="8" width="76" height="48" rx="11" fill="var(--tint-lemon-bg)" stroke="var(--accent-lemon)" strokeWidth="2" />
    <path d="M6 14L42 36L78 14" stroke="var(--accent-lemon)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <g className="envelope-seal">
      <circle cx="42" cy="35" r="9.5" fill="var(--tint-strawberry-bg)" stroke="var(--accent-strawberry)" strokeWidth="1.7" />
      <text x="42" y="38.5" textAnchor="middle" fill="var(--tint-strawberry-fg)" fontSize="9.5" fontWeight="700" fontFamily="Space Mono, monospace">&lt;/&gt;</text>
    </g>
  </svg>
));

const DieCutHeadphonesSvg: React.FC = React.memo(() => (
  <svg width="58" height="54" viewBox="0 0 64 60" fill="none" aria-hidden="true">
    <path d="M12 34C12 19 20 10 32 10C44 10 52 19 52 34" stroke="var(--bg-surface)" strokeWidth="11" strokeLinecap="round" />
    <path d="M12 34C12 19 20 10 32 10C44 10 52 19 52 34" stroke="var(--tint-taro-bg)" strokeWidth="5.5" strokeLinecap="round" />
    <rect x="6" y="29" width="13" height="22" rx="6.5" fill="var(--tint-strawberry-bg)" stroke="var(--bg-surface)" strokeWidth="3.5" />
    <rect x="45" y="29" width="13" height="22" rx="6.5" fill="var(--tint-mint-bg)" stroke="var(--bg-surface)" strokeWidth="3.5" />
    <rect x="8" y="31" width="9" height="18" rx="4.5" fill="var(--tint-strawberry-bg)" stroke="var(--accent-strawberry)" strokeWidth="1.6" />
    <rect x="47" y="31" width="9" height="18" rx="4.5" fill="var(--tint-mint-bg)" stroke="var(--status-normal-border)" strokeWidth="1.6" />
  </svg>
));

const DieCutPaperPlaneSvg: React.FC = React.memo(() => (
  <svg width="62" height="46" viewBox="0 0 68 50" fill="none" aria-hidden="true">
    <path d="M8 24L58 8L42 42L29 30L8 24Z" fill="var(--bg-surface)" stroke="var(--bg-surface)" strokeWidth="7" strokeLinejoin="round" />
    <path d="M8 24L58 8L42 42L29 30L8 24Z" fill="var(--tint-sky-bg)" stroke="var(--accent-sky)" strokeWidth="1.8" strokeLinejoin="round" />
    <path d="M58 8L29 30V41L36 34" fill="var(--tint-sky-bg)" stroke="var(--accent-sky)" strokeWidth="1.6" strokeLinejoin="round" />
  </svg>
));

const DieCutCoffeeSvg: React.FC = React.memo(() => (
  <svg width="54" height="52" viewBox="0 0 58 56" fill="none" aria-hidden="true">
    <path d="M22 13C22 9 25 9 25 5M31 13C31 9 34 9 34 5" stroke="var(--accent-strawberry)" strokeWidth="2.2" strokeLinecap="round" />
    <rect x="10" y="18" width="32" height="28" rx="9" fill="var(--bg-surface)" stroke="var(--bg-surface)" strokeWidth="6" />
    <path d="M42 23H46C49.5 23 51.5 25.5 51.5 28.5C51.5 31.5 49.5 34 46 34H42" stroke="var(--bg-surface)" strokeWidth="6" strokeLinecap="round" />
    <rect x="10" y="18" width="32" height="28" rx="9" fill="var(--tint-lemon-bg)" stroke="var(--accent-lemon)" strokeWidth="1.8" />
    <path d="M42 23H46C49 23 51 25.2 51 28.5C51 31.8 49 34 46 34H42" stroke="var(--accent-lemon)" strokeWidth="2" strokeLinecap="round" />
    <path d="M26 27.5C24.5 25.5 21 26.8 22 29.8C22.8 32.2 26 34.5 26 34.5C26 34.5 29.2 32.2 30 29.8C31 26.8 27.5 25.5 26 27.5Z" fill="var(--accent-strawberry)" />
  </svg>
));

const HeroVinylDoodle: React.FC<{ size?: number; labelColor?: string; className?: string }> = React.memo(({
  size = 58,
  labelColor = 'var(--tint-mint-bg)',
  className = '',
}) => (
  <svg className={`hv-vinyl ${className}`.trim()} width={size} height={size} viewBox="0 0 76 76" fill="none" aria-hidden="true">
    <g className="hv-spin">
      <circle cx="38" cy="38" r="34" fill="var(--text)" stroke="var(--line-ink)" strokeWidth="2" />
      <circle cx="38" cy="38" r="26" stroke="var(--text-muted)" strokeWidth="1.2" strokeDasharray="6 4" />
      <circle cx="38" cy="38" r="19" stroke="var(--text-faint)" strokeWidth="1" strokeDasharray="3 5" opacity="0.8" />
      <circle cx="38" cy="38" r="13" fill={labelColor} stroke="var(--bg-surface)" strokeWidth="1.6" />
      <circle cx="38" cy="38" r="3" fill="var(--bg-surface)" />
      <path d="M16 22C21 16 27 13 34 12" stroke="var(--bg-surface)" strokeWidth="2.2" strokeLinecap="round" opacity="0.32" />
    </g>
  </svg>
));

const HeroCassetteDoodle: React.FC<{ className?: string }> = React.memo(({ className = '' }) => (
  <svg className={className} width="92" height="62" viewBox="0 0 96 64" fill="none" aria-hidden="true">
    <rect x="4" y="6" width="88" height="52" rx="12" fill="var(--tint-strawberry-bg)" stroke="var(--accent-strawberry)" strokeWidth="2" />
    <rect x="14" y="14" width="68" height="24" rx="6" fill="var(--bg-surface)" stroke="var(--accent-strawberry)" strokeWidth="1.6" />
    <g className="hv-spin">
      <circle cx="33" cy="26" r="6.5" fill="var(--tint-lemon-bg)" stroke="var(--accent-lemon)" strokeWidth="1.6" />
    </g>
    <g className="hv-spin">
      <circle cx="63" cy="26" r="6.5" fill="var(--tint-mint-bg)" stroke="var(--status-normal-border)" strokeWidth="1.6" />
    </g>
    <line x1="40" y1="26" x2="56" y2="26" stroke="var(--text-muted)" strokeWidth="1.6" strokeDasharray="3 2.5" />
    <path d="M24 58L29 45H67L72 58" fill="var(--tint-strawberry-bg-soft)" stroke="var(--accent-strawberry)" strokeWidth="1.6" />
  </svg>
));

const SparkleDoodle: React.FC<{ className?: string; color?: string; size?: number }> = React.memo(({
  className = '',
  color = 'var(--accent-lemon)',
  size = 22,
}) => (
  <svg className={`hv-sparkle ${className}`.trim()} width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
    <path d="M10 0L12 8L20 10L12 12L10 20L8 12L0 10L8 8Z" fill={color} />
  </svg>
));

const DesktopHeroStage: React.FC<{ hero: React.ReactNode; search: React.ReactNode }> = React.memo(({ hero, search }) => {
  const { t, format } = useTranslation();
  const { stats } = useLiveStats();
  const days = calculateRunningDays(stats?.launchedAt);
  const heroStageRef = useOffscreenPause<HTMLDivElement>();

  const exportFormats = [
    { ext: 'XLSX', tone: 'mint', hint: t.timeline.formatHintXlsx },
    { ext: 'CSV', tone: 'lemon', hint: t.timeline.formatHintCsv },
    { ext: 'JSON', tone: 'sky', hint: t.timeline.formatHintJson },
    { ext: 'TXT', tone: 'pink', hint: t.timeline.formatHintTxt },
    { ext: 'M3U8', tone: 'taro', hint: t.timeline.formatHintM3u8 },
    { ext: 'MD', tone: 'lime', hint: t.timeline.formatHintMd },
  ] as const;
  const playerTargets = ['MusicFree', t.export.lxMusicName, 'Listen1'];

  return (
    <div ref={heroStageRef} className="hv-stage">
      <div className="hv-root hv-v1">
        <aside className="hv-v1-side is-left" aria-label={t.timeline.heroStatsAria}>
          <div className="hv-card hv-card-lemon hv-tilt-l">
            <span className="hv-pill is-lemon font-marker">{t.timeline.popularBadge}</span>

            <div className="hv-v1-stat-hero">
              <div className="hv-v1-stat-hero-top">
                <span className="hv-v1-stat-hero-num font-marker">
                  {stats ? <AnimatedCounter value={stats.totalPlaylistsParsed} /> : '—'}
                </span>
                {t.timeline.playlistsUnit && (
                  <span className="hv-v1-stat-hero-unit font-handwriting">{t.timeline.playlistsUnit}</span>
                )}
              </div>
              <div className="hv-v1-stat-hero-sub font-note">{t.timeline.totalParsedLabel}</div>
            </div>

            <div className="hv-v1-stat-grid">
              <div className="hv-v1-stat-chip is-pink">
                <b className="font-note">{stats ? <AnimatedCounter value={stats.totalTracksProcessed} /> : '—'}</b>
                <small>{t.timeline.tracksLabel}</small>
              </div>
              <div className="hv-v1-stat-chip is-mint">
                <b className="font-note">{stats ? <AnimatedCounter value={stats.totalExports} /> : '—'}</b>
                <small>{t.timeline.exportsLabel}</small>
              </div>
              <div className="hv-v1-stat-chip is-sky">
                <b className="font-note">
                  {stats ? <AnimatedCounter value={stats.cumulativeDailyVisitors ?? stats.totalVisitors} /> : '—'}
                </b>
                <small>{t.timeline.visitorsLabel}</small>
              </div>
              <div className="hv-v1-stat-chip is-taro">
                <b className="font-note">{days ? format(t.timeline.daysUnit, { days }) : '—'}</b>
                <small>{t.timeline.uptimeLabel}</small>
              </div>
            </div>

            <div className="hv-divider" />
            <p className="hv-small-label font-note">{t.timeline.todayActivityLabel}</p>
            <div className="hv-player-row">
              <span className="hv-v1-live-badge">
                <span className="hv-v1-live-dot" aria-hidden="true" />
                {t.timeline.todayParsedPrefix}
                {stats ? <AnimatedCounter value={stats.playlistsParsedToday} /> : '...'}
                {t.timeline.todayParsedSuffix}
              </span>
              <span className="hv-player-chip">{t.timeline.noQueueChip}</span>
              <span className="hv-player-chip">{t.timeline.instantChip}</span>
            </div>
            <HeroCassetteDoodle className="hv-v1-cassette" />
          </div>
          <span className="hv-mini-tag is-pink hv-v1-tag-a font-note">{t.timeline.backupTag}</span>
        </aside>

        <div className="hv-center">
          {hero}
          {search}
        </div>

        <aside className="hv-v1-side is-right" aria-label={t.timeline.exportFormatsAria}>
          <div className="hv-card hv-card-mint hv-tilt-r">
            <span className="hv-pill is-mint font-marker">{t.timeline.exportBadge}</span>
            <div className="hv-format-grid">
              {exportFormats.map((f) => (
                <span key={f.ext} className={`hv-file-chip is-${f.tone}`}>
                  <b className="font-mono">.{f.ext.toLowerCase()}</b>
                  <small>{f.hint}</small>
                </span>
              ))}
            </div>
            <div className="hv-divider" />
            <p className="hv-small-label font-note">{t.timeline.directImportLabel}</p>
            <div className="hv-player-row">
              {playerTargets.map((p) => (
                <span key={p} className="hv-player-chip">
                  {p}
                </span>
              ))}
            </div>
            <HeroVinylDoodle size={58} className="hv-v1-vinyl" />
          </div>
          <span className="hv-mini-tag is-sky hv-v1-tag-b font-note">{t.timeline.localGenTag}</span>
        </aside>

        <SparkleDoodle className="hv-v1-spark-1" color="var(--accent-strawberry)" />
        <SparkleDoodle className="hv-v1-spark-2" color="var(--accent-mint)" size={16} />
      </div>
    </div>
  );
});
DesktopHeroStage.displayName = 'DesktopHeroStage';

const PATH_SEGMENTS = [
  {
    id: 'seg-1',
    viewBox: '0 0 1000 400',
    heightPct: '25%',
    d: 'M 500 0 C 830 130, 840 270, 670 400',
    phase: 0,
  },
  {
    id: 'seg-2',
    viewBox: '0 400 1000 360',
    heightPct: '22.5%',
    d: 'M 670 400 C 500 530, 160 580, 270 760',
    phase: 11.58,
  },
  {
    id: 'seg-3',
    viewBox: '0 760 1000 400',
    heightPct: '25%',
    d: 'M 270 760 C 380 940, 820 960, 690 1160',
    phase: 0.6,
  },
  {
    id: 'seg-4',
    viewBox: '0 1160 1000 440',
    heightPct: '27.5%',
    d: 'M 690 1160 C 560 1360, 240 1380, 500 1600',
    phase: 15.46,
  },
] as const;

const ZigzagPathSegment: React.FC<{
  viewBox: string;
  heightPct: string;
  d: string;
  phase: number;
}> = React.memo(({ viewBox, heightPct, d, phase }) => {
  const segRef = useOffscreenPause<SVGSVGElement>();
  return (
    <svg
      ref={segRef}
      className="layout-a-path-svg"
      viewBox={viewBox}
      preserveAspectRatio="none"
      aria-hidden="true"
      style={{ height: heightPct, '--path-phase': phase } as React.CSSProperties}
    >
      <path
        d={d}
        fill="none"
        stroke="var(--accent-strawberry)"
        strokeWidth="2.5"
        strokeDasharray="8 10"
        strokeLinecap="round"
        opacity="0.38"
      />
    </svg>
  );
});
ZigzagPathSegment.displayName = 'ZigzagPathSegment';

/**
 * Default desktop zigzag timeline layout (Layout A: 之字形日记).
 */
export const TimelineLayout: React.FC<{ slots: PinboardLayoutSlots }> = React.memo(({ slots }) => {
  const { t } = useTranslation();
  const doodle1Ref = useOffscreenPause<HTMLDivElement>();
  const doodle2Ref = useOffscreenPause<HTMLDivElement>();
  const doodle4Ref = useOffscreenPause<HTMLDivElement>();

  return (
    <div className="layout-a-root">
      {slots.header}
      <main>
        <DesktopHeroStage hero={slots.hero} search={slots.search} />

        {slots.result && <div className="layout-a-result-wrap">{slots.result}</div>}

        <div className="layout-a-zigzag">
          <div className="layout-a-path-track" aria-hidden="true">
            {PATH_SEGMENTS.map((seg) => (
              <ZigzagPathSegment
                key={seg.id}
                viewBox={seg.viewBox}
                heightPct={seg.heightPct}
                d={seg.d}
                phase={seg.phase}
              />
            ))}
          </div>

          {/* Row 1: Left Story Card + Right Macaron Cassette Rack */}
          <div className="layout-a-row layout-a-row-right">
            <div className="layout-a-aside-slot">
              <div className="layout-a-aside-hit">
                <Reveal effect="toss-left" rot={-1.5} className="layout-a-aside">
                  <span className="layout-a-step-pill font-marker">{t.timeline.step1Title}</span>
                  <div ref={doodle1Ref} className="layout-a-aside-doodle">
                    <MiniCassetteSvg />
                  </div>
                  <p className="layout-a-aside-text">
                    {t.timeline.step1Desc}
                  </p>
                  <span className="layout-a-arrow font-note" aria-hidden="true">{t.timeline.step1Arrow}</span>
                </Reveal>
              </div>
              <Reveal effect="pop" delay={680} rot={-8} data-deco-mobile="hide" className="layout-a-pop-sticker is-ch1-left" aria-hidden="true">
                <span className="layout-a-mini-tag is-lemon">✦ replay</span>
              </Reveal>
            </div>
            <div className="layout-a-main">
              {slots.ecosystem}
              <Reveal effect="pop" delay={560} rot={7} data-deco-mobile="hide" className="layout-a-pop-sticker is-ch1-right" aria-hidden="true">
                <span className="layout-a-mini-tag is-pink">♪ mixtape</span>
              </Reveal>
            </div>
          </div>

          {/* Row 2: Left Bespoke Stationery Trio + Right Story Card */}
          <div className="layout-a-row layout-a-row-left">
            <div className="layout-a-main">{slots.infoNotes}</div>
            <div className="layout-a-aside-slot">
              <Reveal effect="pop" delay={580} rot={-6} data-deco-mobile="hide" className="layout-a-pop-sticker is-ch2-top" aria-hidden="true">
                <span className="layout-a-mini-tag is-pink">♡ keep safe</span>
              </Reveal>
              <div className="layout-a-aside-hit">
                <Reveal effect="toss-right" rot={1.5} className="layout-a-aside layout-a-aside-right">
                  <span className="layout-a-step-pill is-mint font-marker">{t.timeline.step2Title}</span>
                  <div ref={doodle2Ref} className="layout-a-aside-doodle">
                    <MiniVinylSvg />
                  </div>
                  <p className="layout-a-aside-text">
                    {t.timeline.step2Desc}
                  </p>
                  <span className="layout-a-arrow font-note" aria-hidden="true">{t.timeline.step2Arrow}</span>
                </Reveal>
              </div>
              <Reveal effect="pop" delay={760} rot={9} data-deco-mobile="hide" className="layout-a-pop-sticker is-ch2-bottom" aria-hidden="true">
                <span className="layout-a-mini-tag is-mint">✿ pure local</span>
              </Reveal>
            </div>
          </div>

          {/* Row 3: Left Postage Stamp + Right Silky Bento Stats */}
          <div className="layout-a-row layout-a-row-right">
            <div className="layout-a-aside-slot">
              <Reveal effect="pop" delay={520} rot={-10} data-deco-mobile="hide" className="layout-a-pop-sticker is-ch3-headphones" aria-hidden="true">
                <DieCutHeadphonesSvg />
              </Reveal>
              <div className="layout-a-aside-hit">
                <Reveal effect="pop" rot={-2} className="layout-a-aside">
                  <span className="layout-a-step-pill is-taro font-marker">{t.timeline.step3Title}</span>
                  <div className="layout-a-stamp-slot">{slots.stamp}</div>
                  <p className="layout-a-aside-text">
                    {t.timeline.step3Desc}
                  </p>
                </Reveal>
              </div>
              <Reveal effect="pop" delay={760} rot={6} data-deco-mobile="hide" className="layout-a-pop-sticker is-ch3-tag" aria-hidden="true">
                <span className="layout-a-mini-tag is-taro">♫ good vibes</span>
              </Reveal>
            </div>
            <div className="layout-a-main">
              {slots.stats}
              <Reveal effect="pop" delay={660} rot={8} data-deco-mobile="hide" className="layout-a-pop-sticker is-ch3-coffee" aria-hidden="true">
                <DieCutCoffeeSvg />
              </Reveal>
              <Reveal effect="pop" delay={900} rot={-5} data-deco-mobile="hide" className="layout-a-pop-sticker is-ch3-stars" aria-hidden="true">
                <span className="layout-a-mini-tag is-sky">✦ daily note ⋆</span>
              </Reveal>
            </div>
          </div>

          {/* Row 4: Left Cream Folder (DeveloperPanel) + Right Story Card */}
          <div className="layout-a-row layout-a-row-left">
            <div className="layout-a-main">
              {slots.developer}
              <Reveal effect="pop" delay={540} rot={7} data-deco-mobile="hide" className="layout-a-pop-sticker is-ch4-code" aria-hidden="true">
                <span className="layout-a-mini-tag is-mint">&lt;/&gt; open API</span>
              </Reveal>
              <Reveal effect="pop" delay={720} rot={-9} data-deco-mobile="hide" className="layout-a-pop-sticker is-ch4-plane" aria-hidden="true">
                <DieCutPaperPlaneSvg />
              </Reveal>
            </div>
            <div className="layout-a-aside-slot">
              <div className="layout-a-aside-hit">
                <Reveal effect="toss-right" rot={1.5} className="layout-a-aside layout-a-aside-right">
                  <span className="layout-a-step-pill is-lemon font-marker">{t.timeline.step4Title}</span>
                  <div ref={doodle4Ref} className="layout-a-aside-doodle">
                    <MiniEnvelopeSvg />
                  </div>
                  <p className="layout-a-aside-text">
                    {t.timeline.step4Desc}
                  </p>
                </Reveal>
              </div>
              <Reveal effect="pop" delay={840} rot={-6} data-deco-mobile="hide" className="layout-a-pop-sticker is-ch4-mail" aria-hidden="true">
                <span className="layout-a-mini-tag is-pink">✉ hello dev!</span>
              </Reveal>
            </div>
          </div>
        </div>
      </main>
      <div className="layout-a-footer-wrap">
        <Reveal effect="pop" delay={420} rot={-10} data-deco-mobile="hide" className="layout-a-pop-sticker is-footer-left" aria-hidden="true">
          <span className="layout-a-mini-tag is-pink">✿ thank you</span>
        </Reveal>
        <Reveal effect="pop" delay={560} rot={8} data-deco-mobile="hide" className="layout-a-pop-sticker is-footer-right" aria-hidden="true">
          <span className="layout-a-mini-tag is-lemon">♪ see you</span>
        </Reveal>
        {slots.footer}
      </div>
    </div>
  );
});
TimelineLayout.displayName = 'TimelineLayout';
