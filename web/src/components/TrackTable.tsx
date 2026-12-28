import React, { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Playlist, Track } from '../api/types';
import { formatDuration, formatTotalDuration } from '../utils/format';
import { useTranslation } from '../i18n';
import { TrackArtwork } from './playlist/TrackArtwork';
import { getFocusableElements } from '../hooks/useDialog';
import { useVirtualRows } from '../hooks/useVirtualRows';
import { useViewportLayout } from '../hooks/useViewportLayout';
import { buildArtworkCandidates } from '../utils/artwork';
import { getPlatformConfig, getPlatformName } from '../utils/platform';
import { copyToClipboard, formatTracksForClipboard } from '../utils/clipboard';
import { exportPlaylist, prefetchXlsx, scheduleIdlePrefetch } from '../utils/export';
import { recordClipboardEvent, recordExportFormats } from '../api/client';
import type { ExportFormat } from './ExportToolbar';
import { scrollBehavior } from '../utils/scroll';

export interface TrackTableProps {
  tracks: Track[];
  playlistName?: string;
  playlist?: Playlist;
  nameToggle?: React.ReactNode;
  orderToggle?: React.ReactNode;
}

type StatusFilter = 'all' | 'playable' | 'vip' | 'unplayable' | 'unknown';
type SortMode = 'default' | 'duration-desc' | 'duration-asc' | 'title-asc';

const FULLSCREEN_EXPORT_FORMATS: { id: ExportFormat; label: string }[] = [
  { id: 'xlsx', label: 'Excel (.xlsx)' },
  { id: 'csv', label: 'CSV' },
  { id: 'json', label: 'JSON' },
  { id: 'txt', label: 'TXT' },
  { id: 'm3u8', label: 'M3U8' },
  { id: 'markdown', label: 'Markdown' },
];

const isTrackUnplayable = (track: Track): boolean =>
  track.status === 'unplayable' || (track.isAvailable === false && track.status !== 'geo_blocked');

const isTrackUnknown = (track: Track): boolean => track.status === 'unknown';

const isTrackVip = (track: Track): boolean => Boolean(track.isVip || track.status === 'vip');

const FullscreenExpandIcon: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.3"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <polyline points="15 3 21 3 21 9" />
    <polyline points="9 21 3 21 3 15" />
    <line x1="21" y1="3" x2="14" y2="10" />
    <line x1="3" y1="21" x2="10" y2="14" />
  </svg>
);

const CopyIcon: React.FC<{ size?: number }> = ({ size = 13 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.1"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <rect x="9" y="9" width="13" height="13" rx="2.5" />
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
  </svg>
);

const DownloadIcon: React.FC<{ size?: number }> = ({ size = 13 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="7 10 12 15 17 10" />
    <line x1="12" y1="15" x2="12" y2="3" />
  </svg>
);

interface TrackRowProps {
  track: Track;
  rowIndex: number;
  indexDigits: number;
  scrollRoot: HTMLDivElement | null;
  isVirtualized: boolean;
  isFullscreen: boolean;
  isCopied: boolean;
  rowRef?: (el: HTMLElement | null) => void;
  onCopyTrack?: (track: Track, key: string) => void;
}

const INDEX_CELL_STYLE: React.CSSProperties = {
  textAlign: 'center',
  color: 'var(--text-faint)',
  padding: '0.55rem 0.5rem',
  fontFamily: 'var(--font-mono, monospace)',
  fontSize: '0.84rem',
  width: 'var(--index-width)',
  whiteSpace: 'nowrap',
};

const COVER_CELL_STYLE: React.CSSProperties = { padding: '0.5rem 0.5rem' };
const TITLE_CELL_NORMAL_STYLE: React.CSSProperties = { padding: '0.55rem 0.75rem', color: 'var(--text)' };
const TITLE_CELL_GREY_STYLE: React.CSSProperties = { padding: '0.55rem 0.75rem', color: 'var(--text-faint)' };
const TITLE_TEXT_NORMAL_STYLE: React.CSSProperties = {
  fontWeight: 600,
  fontSize: '0.94rem',
  fontFamily: 'var(--font-sans, sans-serif)',
  color: 'inherit',
};
const TITLE_TEXT_GREY_STYLE: React.CSSProperties = {
  fontWeight: 600,
  fontSize: '0.94rem',
  fontFamily: 'var(--font-sans, sans-serif)',
  color: 'var(--text-faint)',
};
const ORIGINAL_SOUND_BADGE_STYLE: React.CSSProperties = {
  fontSize: '0.7rem',
  fontWeight: 600,
  padding: '0.1rem 0.35rem',
  borderRadius: '4px',
  backgroundColor: 'var(--tint-sky-bg-soft)',
  color: 'var(--tint-sky-fg)',
  border: '1px solid var(--tint-sky-line)',
  display: 'inline-block',
  lineHeight: '1.2',
  whiteSpace: 'nowrap',
  flexShrink: 0,
};
const VIDEO_BADGE_STYLE: React.CSSProperties = {
  fontSize: '0.7rem',
  fontWeight: 600,
  padding: '0.1rem 0.35rem',
  borderRadius: '4px',
  backgroundColor: 'var(--status-pay-bg)',
  color: 'var(--status-pay-text)',
  border: '1px solid var(--status-pay-border)',
  display: 'inline-block',
  lineHeight: '1.2',
  whiteSpace: 'nowrap',
  flexShrink: 0,
};
const ARTIST_CELL_NORMAL_STYLE: React.CSSProperties = {
  color: 'var(--text)',
  padding: '0.55rem 0.75rem',
  fontSize: '0.915rem',
  fontFamily: 'var(--font-sans, sans-serif)',
};
const ARTIST_CELL_GREY_STYLE: React.CSSProperties = {
  color: 'var(--text-faint)',
  padding: '0.55rem 0.75rem',
  fontSize: '0.915rem',
  fontFamily: 'var(--font-sans, sans-serif)',
};
const ALBUM_CELL_NORMAL_STYLE: React.CSSProperties = {
  color: 'var(--text-muted)',
  padding: '0.55rem 0.75rem',
  fontSize: '0.89rem',
  fontFamily: 'var(--font-sans, sans-serif)',
};
const ALBUM_CELL_GREY_STYLE: React.CSSProperties = {
  color: 'var(--text-faint)',
  padding: '0.55rem 0.75rem',
  fontSize: '0.89rem',
  fontFamily: 'var(--font-sans, sans-serif)',
};
const VIP_CELL_STYLE: React.CSSProperties = { textAlign: 'center', padding: '0.55rem 0.5rem' };
const VIP_BADGE_STYLE: React.CSSProperties = {
  fontSize: '0.725rem',
  fontWeight: 700,
  padding: '0.15rem 0.55rem',
  borderRadius: '999px',
  backgroundColor: 'var(--status-pay-bg)',
  color: 'var(--status-pay-text)',
  border: '1px solid var(--status-pay-border)',
  display: 'inline-block',
  whiteSpace: 'nowrap',
};
const STATUS_CELL_STYLE: React.CSSProperties = { textAlign: 'center', padding: '0.55rem 0.5rem' };
const STATUS_BADGE_BASE: React.CSSProperties = {
  fontSize: '0.725rem',
  fontWeight: 600,
  padding: '0.15rem 0.55rem',
  borderRadius: '999px',
  display: 'inline-block',
  whiteSpace: 'nowrap',
};
const STATUS_BADGE_STYLES = {
  playable: {
    ...STATUS_BADGE_BASE,
    backgroundColor: 'var(--status-normal-bg)',
    color: 'var(--status-normal-text)',
    border: '1px solid var(--status-normal-border)',
  },
  unknown: {
    ...STATUS_BADGE_BASE,
    backgroundColor: 'var(--status-unknown-bg)',
    color: 'var(--status-unknown-text)',
    border: '1px solid var(--status-unknown-border)',
  },
  unplayable: {
    ...STATUS_BADGE_BASE,
    backgroundColor: 'var(--status-error-bg)',
    color: 'var(--status-error-text)',
    border: '1px solid var(--status-error-border)',
  },
  paid: {
    ...STATUS_BADGE_BASE,
    backgroundColor: 'var(--status-vip-bg)',
    color: 'var(--status-vip-text)',
    border: '1px solid var(--status-vip-border)',
  },
} as const;
const DURATION_CELL_STYLE: React.CSSProperties = {
  textAlign: 'right',
  color: 'var(--text-faint)',
  fontVariantNumeric: 'tabular-nums',
  fontFamily: 'var(--font-mono, monospace)',
  fontSize: '0.84rem',
  padding: '0.55rem 0.75rem',
};
const ROW_NORMAL_STYLE: React.CSSProperties = {
  borderBottom: '1px solid var(--line)',
  opacity: 1,
  backgroundColor: 'transparent',
};
const ROW_GREY_STYLE: React.CSSProperties = {
  borderBottom: '1px solid var(--line)',
  opacity: 0.65,
  backgroundColor: 'var(--bg-sunken)',
};

const TrackRow: React.FC<TrackRowProps> = memo(
  ({
    track,
    rowIndex,
    indexDigits,
    scrollRoot,
    isVirtualized,
    isFullscreen,
    isCopied,
    rowRef,
    onCopyTrack,
  }) => {
    const { t } = useTranslation();
    const formattedIndex = String(track.index).padStart(indexDigits, '0');
    const artistsText = track.artist?.trim() ? track.artist : t.table.noArtist;
    const albumText = track.album?.trim() ? track.album : t.table.noAlbum;
    const durationText = formatDuration(track.durationMs);
    const isUnplayable = isTrackUnplayable(track);
    const isGreyedOut = isUnplayable;
    const isVipTrack = isTrackVip(track);
    const rowKey = `${track.id || track.title}-${track.index}`;

    let statusLabel = track.status === 'unknown' ? t.search.statusUnknown : t.table.statusPlayable;
    let statusStyle: React.CSSProperties =
      track.status === 'unknown' ? STATUS_BADGE_STYLES.unknown : STATUS_BADGE_STYLES.playable;

    if (isUnplayable) {
      statusLabel = t.table.statusUnplayable;
      statusStyle = STATUS_BADGE_STYLES.unplayable;
    } else if (track.status === 'paid') {
      statusLabel = t.table.statusPaid;
      statusStyle = STATUS_BADGE_STYLES.paid;
    }

    const shouldRevealRow = rowIndex < 12 && !isFullscreen && !isVirtualized;
    const baseRowStyle = isGreyedOut ? ROW_GREY_STYLE : ROW_NORMAL_STYLE;
    const rowStyle = shouldRevealRow
      ? ({ ...baseRowStyle, '--i': rowIndex } as React.CSSProperties)
      : baseRowStyle;

    return (
      <tr
        ref={rowRef}
        className={`song-row track-row ${shouldRevealRow ? 'song-row-reveal' : ''} ${rowIndex % 2 === 1 ? 'is-even-row' : ''} ${isGreyedOut ? 'track-greyed-out' : ''}`}
        style={rowStyle}
      >
        <td className="col-index" style={INDEX_CELL_STYLE}>
          {formattedIndex}
        </td>
        <td className="col-cover" style={COVER_CELL_STYLE}>
          <TrackArtwork
            coverUrl={track.coverUrl}
            title={track.title}
            size={36}
            scrollRoot={scrollRoot}
            deferLoad={false}
          />
        </td>
        <td className="col-title" style={isGreyedOut ? TITLE_CELL_GREY_STYLE : TITLE_CELL_NORMAL_STYLE}>
          <div className="track-title-cell">
            <div className="track-title-main">
              <span
                className="track-title-text"
                title={track.title}
                style={isGreyedOut ? TITLE_TEXT_GREY_STYLE : TITLE_TEXT_NORMAL_STYLE}
              >
                {track.title}
              </span>
              {track.isOriginalSound ? (
                <span className="track-badge-original-sound" style={ORIGINAL_SOUND_BADGE_STYLE}>
                  {t.table.typeOriginalSound}
                </span>
              ) : track.statusText === '视频' ? (
                <span className="track-badge-video" style={VIDEO_BADGE_STYLE}>
                  {t.table.typeVideo}
                </span>
              ) : null}
            </div>

            {isFullscreen && onCopyTrack && (
              <div className="track-row-quick-actions">
                <button
                  type="button"
                  onClick={() => onCopyTrack(track, rowKey)}
                  className={`track-row-quick-btn font-mono ${isCopied ? 'is-copied' : ''}`}
                  aria-label={`${t.table.copySingleTrack}: ${track.title}`}
                  title={t.table.copySingleTrack}
                >
                  {isCopied ? `✓ ${t.table.copiedSingleTrack}` : <CopyIcon size={12} />}
                </button>
                {track.sourceUrl && (
                  <a
                    href={track.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="track-row-quick-btn font-mono"
                    aria-label={`${t.table.openOriginalLink}: ${track.title}`}
                    title={t.table.openOriginalLink}
                  >
                    ↗
                  </a>
                )}
              </div>
            )}
          </div>
        </td>
        <td
          className="col-artist"
          style={isGreyedOut ? ARTIST_CELL_GREY_STYLE : ARTIST_CELL_NORMAL_STYLE}
          title={artistsText}
        >
          {artistsText}
        </td>
        <td
          className="col-album hide-mobile"
          style={isGreyedOut ? ALBUM_CELL_GREY_STYLE : ALBUM_CELL_NORMAL_STYLE}
          title={albumText}
        >
          {albumText}
        </td>
        <td className="col-vip" style={VIP_CELL_STYLE}>
          {isVipTrack ? <span style={VIP_BADGE_STYLE}>VIP</span> : null}
        </td>
        <td className="col-status" style={STATUS_CELL_STYLE}>
          <span style={statusStyle}>{statusLabel}</span>
        </td>
        <td className="col-duration hide-mobile" style={DURATION_CELL_STYLE}>
          {durationText}
        </td>
      </tr>
    );
  },
);
TrackRow.displayName = 'TrackRow';

interface TrackTableGridProps {
  tracks: Track[];
  indexDigits: number;
  scrollRoot: HTMLDivElement | null;
  ariaLabel: string;
  isFullscreen?: boolean;
  copiedRowKey?: string | null;
  onCopyTrack?: (track: Track, key: string) => void;
  onScrollMetrics?: (metrics: {
    visibleStart: number;
    visibleEnd: number;
    showBackToTop: boolean;
    isVirtualized: boolean;
  }) => void;
}

const TrackTableGrid: React.FC<TrackTableGridProps> = ({
  tracks,
  indexDigits,
  scrollRoot,
  ariaLabel,
  isFullscreen = false,
  copiedRowKey = null,
  onCopyTrack,
  onScrollMetrics,
}) => {
  const { t } = useTranslation();
  const isDesktopLayout = useViewportLayout() === 'a';
  // Spanning hidden columns would reserve empty space on the right in compact mode.
  const visibleColumnCount = isDesktopLayout || isFullscreen ? 8 : 4;
  const {
    isVirtualized,
    startIndex,
    endIndex,
    visibleStart,
    visibleEnd,
    scrollTop,
    topSpacerHeight,
    bottomSpacerHeight,
    measureRow,
  } = useVirtualRows({
    count: tracks.length,
    scrollRoot,
    estimateHeight: 54,
    overscan: 16,
    minVirtualCount: 100,
    fixedRowHeight: isDesktopLayout,
  });

  const showBackToTop = scrollTop > 180;

  useEffect(() => {
    onScrollMetrics?.({ visibleStart, visibleEnd, showBackToTop, isVirtualized });
  }, [onScrollMetrics, visibleStart, visibleEnd, showBackToTop, isVirtualized]);

  const visibleTracks = useMemo(
    () => (isVirtualized ? tracks.slice(startIndex, endIndex + 1) : tracks),
    [isVirtualized, tracks, startIndex, endIndex],
  );

  return (
    <table
      className="track-table"
      aria-label={ariaLabel}
      style={{
        width: '100%',
        borderCollapse: 'collapse',
        textAlign: 'left',
        fontSize: '0.925rem',
        fontFamily: 'var(--font-sans, sans-serif)',
      }}
    >
      <thead>
        <tr
          style={{
            borderBottom: '2px dashed var(--line)',
            position: 'sticky',
            top: 0,
            backgroundColor: 'var(--bg-surface)',
            zIndex: 10,
          }}
        >
          <th
            scope="col"
            className="col-index"
            style={{
              width: 'var(--index-width)',
              minWidth: 'var(--index-width)',
              padding: '0.7rem 0.5rem',
              color: 'var(--text-muted)',
              fontWeight: 600,
              fontFamily: 'var(--font-sans, sans-serif)',
              textAlign: 'center',
            }}
          >
            {t.table.colIndex}
          </th>
          <th
            scope="col"
            className="col-cover"
            style={{
              width: '52px',
              padding: '0.7rem 0.5rem',
              color: 'var(--text-muted)',
              fontWeight: 600,
              fontFamily: 'var(--font-sans, sans-serif)',
            }}
          >
            {t.table.colCover}
          </th>
          <th
            scope="col"
            className="col-title"
            style={{
              padding: '0.7rem 0.75rem',
              color: 'var(--text-muted)',
              fontWeight: 600,
              fontFamily: 'var(--font-sans, sans-serif)',
            }}
          >
            {t.table.colTitle}
          </th>
          <th
            scope="col"
            className="col-artist"
            style={{
              padding: '0.7rem 0.75rem',
              color: 'var(--text-muted)',
              fontWeight: 600,
              fontFamily: 'var(--font-sans, sans-serif)',
            }}
          >
            {t.table.colArtist}
          </th>
          <th
            scope="col"
            className="col-album hide-mobile"
            style={{
              padding: '0.7rem 0.75rem',
              color: 'var(--text-muted)',
              fontWeight: 600,
              fontFamily: 'var(--font-sans, sans-serif)',
            }}
          >
            {t.table.colAlbum}
          </th>
          <th
            scope="col"
            className="col-vip"
            style={{
              width: '64px',
              textAlign: 'center',
              padding: '0.7rem 0.5rem',
              color: 'var(--text-muted)',
              fontWeight: 600,
              fontFamily: 'var(--font-sans, sans-serif)',
            }}
          >
            {t.table.colVip}
          </th>
          <th
            scope="col"
            className="col-status"
            style={{
              width: '95px',
              textAlign: 'center',
              padding: '0.7rem 0.5rem',
              color: 'var(--text-muted)',
              fontWeight: 600,
              fontFamily: 'var(--font-sans, sans-serif)',
            }}
          >
            {t.table.colStatus}
          </th>
          <th
            scope="col"
            className="col-duration hide-mobile"
            style={{
              width: '70px',
              textAlign: 'right',
              padding: '0.7rem 0.75rem',
              color: 'var(--text-muted)',
              fontWeight: 600,
              fontFamily: 'var(--font-sans, sans-serif)',
            }}
          >
            {t.table.colDuration}
          </th>
        </tr>
      </thead>
      <tbody>
        {isVirtualized && topSpacerHeight > 0 && (
          <tr aria-hidden="true" className="virtual-spacer-row">
            <td colSpan={visibleColumnCount} style={{ height: `${topSpacerHeight}px`, padding: 0, border: 'none' }} />
          </tr>
        )}
        {visibleTracks.map((track, localIdx) => {
          const i = isVirtualized ? startIndex + localIdx : localIdx;
          const rowKey = `${track.id || track.title}-${track.index}`;
          return (
            <TrackRow
              key={rowKey}
              track={track}
              rowIndex={i}
              indexDigits={indexDigits}
              scrollRoot={scrollRoot}
              isVirtualized={isVirtualized}
              isFullscreen={isFullscreen}
              isCopied={copiedRowKey === rowKey}
              rowRef={isVirtualized && !isDesktopLayout ? measureRow(i) : undefined}
              onCopyTrack={onCopyTrack}
            />
          );
        })}
        {isVirtualized && bottomSpacerHeight > 0 && (
          <tr aria-hidden="true" className="virtual-spacer-row">
            <td colSpan={visibleColumnCount} style={{ height: `${bottomSpacerHeight}px`, padding: 0, border: 'none' }} />
          </tr>
        )}
      </tbody>
    </table>
  );
};

export const TrackTable: React.FC<TrackTableProps> = memo(({ tracks, playlistName, playlist, nameToggle, orderToggle }) => {
  const { t, format, language } = useTranslation();
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isClosingFullscreen, setIsClosingFullscreen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [inlinePlaceholderHeight, setInlinePlaceholderHeight] = useState(0);
  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sortMode, setSortMode] = useState<SortMode>('default');
  const [isExportMenuOpen, setIsExportMenuOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const isExportingRef = useRef(false);
  const [copiedRowKey, setCopiedRowKey] = useState<string | null>(null);
  const [fullscreenToast, setFullscreenToast] = useState<{
    message: string;
    variant: 'success' | 'error' | 'info';
  } | null>(null);
  const [coverAttempt, setCoverAttempt] = useState(0);
  const [scrollRoot, setScrollRoot] = useState<HTMLDivElement | null>(null);
  const [fullscreenScrollRoot, setFullscreenScrollRoot] = useState<HTMLDivElement | null>(null);
  const [scrollMetrics, setScrollMetrics] = useState({
    visibleStart: 0,
    visibleEnd: 0,
    showBackToTop: false,
    isVirtualized: false,
  });

  const handleScrollMetrics = useCallback(
    (next: { visibleStart: number; visibleEnd: number; showBackToTop: boolean; isVirtualized: boolean }) => {
      setScrollMetrics((prev) => {
        if (
          prev.visibleStart === next.visibleStart &&
          prev.visibleEnd === next.visibleEnd &&
          prev.showBackToTop === next.showBackToTop &&
          prev.isVirtualized === next.isVirtualized
        ) {
          return prev;
        }
        return next;
      });
    },
    [],
  );

  const fullscreenBtnRef = useRef<HTMLButtonElement>(null);
  const fullscreenDialogRef = useRef<HTMLDivElement>(null);
  const exitFullscreenBtnRef = useRef<HTMLButtonElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const exportMenuBtnRef = useRef<HTMLButtonElement>(null);
  const isExportMenuOpenRef = useRef(isExportMenuOpen);
  isExportMenuOpenRef.current = isExportMenuOpen;
  const closeTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const rowCopyTimerRef = useRef<number | null>(null);
  const savedInlineScrollTopRef = useRef(0);
  const wasFullscreenRef = useRef(false);

  const totalTracks = tracks.length;
  const indexDigits = Math.max(2, String(totalTracks).length);
  const indexColWidth = `${Math.max(28, 28 + (indexDigits - 2) * 8)}px`;
  const listTitle = format(t.table.listTitle, { count: tracks.length });

  const coverCandidates = useMemo(
    () => buildArtworkCandidates(playlist?.coverUrl, 48),
    [playlist?.coverUrl],
  );

  useEffect(() => {
    setCoverAttempt(0);
  }, [playlist?.coverUrl]);

  // Aggregate status & duration stats once per track list
  const trackStats = useMemo(() => {
    let playable = 0;
    let vip = 0;
    let unplayable = 0;
    let unknown = 0;
    let totalDurationMs = 0;

    for (const track of tracks) {
      if (track.durationMs && track.durationMs > 0) {
        totalDurationMs += track.durationMs;
      }
      if (isTrackUnplayable(track)) {
        unplayable++;
      } else if (isTrackUnknown(track)) {
        unknown++;
      } else if (isTrackVip(track)) {
        vip++;
      } else {
        playable++;
      }
    }

    return { playable, vip, unplayable, unknown, totalDurationMs };
  }, [tracks]);

  const filteredTracks = useMemo(() => {
    const q = deferredSearchQuery.trim().toLowerCase();
    let result = tracks;

    if (statusFilter !== 'all') {
      result = result.filter((track) => {
        if (statusFilter === 'unplayable') return isTrackUnplayable(track);
        if (statusFilter === 'unknown') return !isTrackUnplayable(track) && isTrackUnknown(track);
        if (statusFilter === 'vip') {
          return !isTrackUnplayable(track) && !isTrackUnknown(track) && isTrackVip(track);
        }
        return !isTrackUnplayable(track) && !isTrackUnknown(track) && !isTrackVip(track);
      });
    }

    if (q) {
      result = result.filter((track) => {
        const title = track.title?.toLowerCase() ?? '';
        const artist = track.artist?.toLowerCase() ?? '';
        const album = track.album?.toLowerCase() ?? '';
        return title.includes(q) || artist.includes(q) || album.includes(q);
      });
    }

    if (sortMode !== 'default') {
      result = [...result].sort((a, b) => {
        if (sortMode === 'duration-desc') {
          return (b.durationMs ?? 0) - (a.durationMs ?? 0);
        }
        if (sortMode === 'duration-asc') {
          return (a.durationMs ?? 0) - (b.durationMs ?? 0);
        }
        return (a.title || '').localeCompare(b.title || '', language === 'zh-CN' ? 'zh-Hans-CN' : 'en');
      });
    }

    return result;
  }, [tracks, statusFilter, deferredSearchQuery, sortMode, language]);

  const showToast = useCallback((message: string, variant: 'success' | 'error' | 'info' = 'info') => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setFullscreenToast({ message, variant });
    toastTimerRef.current = window.setTimeout(() => {
      setFullscreenToast(null);
      toastTimerRef.current = null;
    }, 2200);
  }, []);

  const finishCloseFullscreen = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setIsClosingFullscreen(false);
    setIsFullscreen(false);
    setIsExportMenuOpen(false);
    setIsMobileSearchOpen(false);
    setSearchQuery('');
    setStatusFilter('all');
    setSortMode('default');
    requestAnimationFrame(() => {
      fullscreenBtnRef.current?.focus({ preventScroll: true });
    });
  }, []);

  const openFullscreen = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (scrollRoot) {
      savedInlineScrollTopRef.current = scrollRoot.scrollTop;
      const measuredHeight = scrollRoot.scrollHeight || scrollRoot.clientHeight;
      setInlinePlaceholderHeight(measuredHeight > 0 ? measuredHeight : Math.min(tracks.length * 54 + 44, 520));
    } else {
      savedInlineScrollTopRef.current = 0;
      setInlinePlaceholderHeight(Math.min(tracks.length * 54 + 44, 520));
    }
    setIsClosingFullscreen(false);
    setIsFullscreen(true);
  };

  useEffect(() => {
    if (wasFullscreenRef.current && !isFullscreen && scrollRoot) {
      const targetScrollTop = savedInlineScrollTopRef.current;
      scrollRoot.scrollTop = targetScrollTop;
      const rafId = window.requestAnimationFrame(() => {
        if (scrollRoot) {
          scrollRoot.scrollTop = targetScrollTop;
        }
      });
      wasFullscreenRef.current = false;
      return () => window.cancelAnimationFrame(rafId);
    }
    wasFullscreenRef.current = isFullscreen;
  }, [isFullscreen, scrollRoot]);

  const closeFullscreen = useCallback(() => {
    if (!isFullscreen || isClosingFullscreen) return;
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) {
      finishCloseFullscreen();
      return;
    }
    setIsExportMenuOpen(false);
    setIsClosingFullscreen(true);
    closeTimerRef.current = window.setTimeout(finishCloseFullscreen, 220);
  }, [isFullscreen, isClosingFullscreen, finishCloseFullscreen]);

  const closeFullscreenRef = useRef(closeFullscreen);
  closeFullscreenRef.current = closeFullscreen;

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      if (rowCopyTimerRef.current !== null) window.clearTimeout(rowCopyTimerRef.current);
    };
  }, []);

  // Fullscreen lifecycle: body scroll lock + initial focus ONLY on fullscreen open/close
  useEffect(() => {
    if (!isFullscreen) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.body.classList.add('has-fullscreen-table');
    exitFullscreenBtnRef.current?.focus({ preventScroll: true });

    return () => {
      document.body.classList.remove('has-fullscreen-table');
      document.body.style.overflow = prevOverflow;
    };
  }, [isFullscreen]);

  // Fullscreen keyboard shortcuts & Tab focus trap (decoupled from export menu state)
  useEffect(() => {
    if (!isFullscreen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isExportMenuOpenRef.current) {
          setIsExportMenuOpen(false);
          exportMenuBtnRef.current?.focus({ preventScroll: true });
          return;
        }
        closeFullscreenRef.current();
        return;
      }

      if (e.key === 'Tab') {
        const dialogEl = fullscreenDialogRef.current;
        if (!dialogEl) return;
        const focusables = getFocusableElements(dialogEl);
        if (focusables.length === 0) {
          e.preventDefault();
          dialogEl.focus({ preventScroll: true });
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        if (!active || !dialogEl.contains(active)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus({ preventScroll: true });
          return;
        }
        if (e.shiftKey) {
          if (active === first || active === dialogEl) {
            e.preventDefault();
            last.focus({ preventScroll: true });
          }
        } else if (active === last) {
          e.preventDefault();
          first.focus({ preventScroll: true });
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      if (
        e.key === '/' &&
        document.activeElement &&
        !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isFullscreen]);

  useEffect(() => {
    if (!isFullscreen) return;
    return scheduleIdlePrefetch(prefetchXlsx);
  }, [isFullscreen]);

  useEffect(() => {
    if (!isExportMenuOpen) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setIsExportMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [isExportMenuOpen]);

  const buildScopedPlaylist = useCallback((): Playlist => {
    if (playlist) {
      return {
        ...playlist,
        trackCount: filteredTracks.length,
        tracks: filteredTracks,
      };
    }
    return {
      platform: 'playlistout',
      id: 'preview',
      name: playlistName || listTitle,
      trackCount: filteredTracks.length,
      tracks: filteredTracks,
    };
  }, [playlist, playlistName, listTitle, filteredTracks]);

  const handleCopyFilteredList = async () => {
    if (filteredTracks.length === 0) return;
    const scoped = buildScopedPlaylist();
    const text = formatTracksForClipboard(scoped, 'title-artist');
    const ok = await copyToClipboard(text);
    if (ok) {
      recordClipboardEvent('title-artist', filteredTracks.length, scoped.platform || 'qqmusic');
      showToast(
        format(t.export.toastCopySuccess, {
          count: filteredTracks.length,
          mode: t.export.copyTitleArtist,
        }),
        'success',
      );
    } else {
      showToast(t.export.toastCopyFailed, 'error');
    }
  };

  const handleExportFormat = async (fmt: ExportFormat) => {
    if (filteredTracks.length === 0 || isExportingRef.current) return;
    isExportingRef.current = true;
    setIsExporting(true);
    setIsExportMenuOpen(false);
    try {
      const scoped = buildScopedPlaylist();
      const { filename } = await exportPlaylist(scoped, fmt);
      recordExportFormats([fmt], filteredTracks.length, scoped.platform || 'qqmusic');
      showToast(format(t.export.toastExportSuccess, { filename }), 'success');
    } catch {
      showToast(t.export.toastExportFailed, 'error');
    } finally {
      isExportingRef.current = false;
      setIsExporting(false);
    }
  };

  const handleCopySingleTrack = useCallback(
    async (track: Track, key: string) => {
      const line = track.artist?.trim() ? `${track.title} - ${track.artist}` : track.title;
      const ok = await copyToClipboard(line);
      if (ok) {
        if (rowCopyTimerRef.current !== null) window.clearTimeout(rowCopyTimerRef.current);
        setCopiedRowKey(key);
        rowCopyTimerRef.current = window.setTimeout(() => {
          setCopiedRowKey(null);
          rowCopyTimerRef.current = null;
        }, 1400);
      }
    },
    [],
  );

  const cycleSortMode = () => {
    setSortMode((prev) => {
      if (prev === 'default') return 'duration-desc';
      if (prev === 'duration-desc') return 'duration-asc';
      if (prev === 'duration-asc') return 'title-asc';
      return 'default';
    });
  };

  const sortLabel =
    sortMode === 'duration-desc'
      ? t.table.sortDurationDesc
      : sortMode === 'duration-asc'
        ? t.table.sortDurationAsc
        : sortMode === 'title-asc'
          ? t.table.sortTitleAsc
          : t.table.sortDefault;

  const platformConfig = playlist ? getPlatformConfig(playlist.platform) : null;
  const platformName = playlist
    ? playlist.platform === 'qishui' && playlist.channel === 'douyin'
      ? language === 'zh-CN'
        ? '抖音 · 汽水歌单'
        : 'Douyin · Soda'
      : getPlatformName(playlist.platform, language)
    : null;

  const isFiltered = deferredSearchQuery.trim().length > 0 || statusFilter !== 'all';
  const isSearchDrawerActive = isMobileSearchOpen || searchQuery.trim().length > 0;
  const totalCount = Math.max(1, tracks.length);
  const playablePct = (trackStats.playable / totalCount) * 100;
  const vipPct = (trackStats.vip / totalCount) * 100;
  const unplayablePct = (trackStats.unplayable / totalCount) * 100;

  const handleToggleMobileSearch = () => {
    if (isSearchDrawerActive) {
      setIsMobileSearchOpen(false);
      setSearchQuery('');
    } else {
      setIsMobileSearchOpen(true);
      requestAnimationFrame(() => {
        searchInputRef.current?.focus();
      });
    }
  };

  const fullscreenOverlay = isFullscreen && (
    <div
      ref={fullscreenDialogRef}
      tabIndex={-1}
      className={`table-fullscreen-overlay${isClosingFullscreen ? ' is-exiting' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={playlistName || listTitle}
      data-testid="track-table-fullscreen"
      data-clarity-mask="true"
    >
      <div className="table-fullscreen-header">
        <div className="table-fullscreen-top-row">
          <div className="table-fullscreen-identity">
            {playlist?.coverUrl && coverAttempt < coverCandidates.length ? (
              <img
                src={coverCandidates[coverAttempt]}
                alt={playlistName || listTitle}
                className="table-fullscreen-mini-cover"
                width={46}
                height={46}
                referrerPolicy="no-referrer"
                onError={() => setCoverAttempt((prev) => prev + 1)}
              />
            ) : (
              <div className="table-fullscreen-mini-cover is-placeholder" aria-hidden="true">
                ♫
              </div>
            )}

            <div className="table-fullscreen-title-block">
              <div className="table-fullscreen-meta-row">
                {platformName && platformConfig && (
                  <span
                    className="table-fullscreen-platform-tag font-handwriting"
                    data-color={playlist?.channel === 'douyin' ? 'pink' : platformConfig.color}
                  >
                    {platformName}
                  </span>
                )}
                {playlist?.creator && (
                  <span className="table-fullscreen-creator" title={playlist.creator}>
                    by {playlist.creator}
                  </span>
                )}
              </div>
              <h3 className="table-fullscreen-title">{playlistName || listTitle}</h3>
            </div>
          </div>

          <div className="table-fullscreen-hero-actions">
            <div className="table-fullscreen-hero-stats">
              <span className="table-fullscreen-hero-count font-mono" data-testid="fullscreen-total-badge">
                {format(t.table.totalTracksHero, { count: tracks.length })}
              </span>
              {trackStats.totalDurationMs > 0 && (
                <span className="table-fullscreen-duration-pill font-mono">
                  {format(t.table.totalDurationLabel, {
                    duration: formatTotalDuration(trackStats.totalDurationMs, language),
                  })}
                </span>
              )}
            </div>

            <div className="table-fullscreen-controls">
              <button
                ref={exitFullscreenBtnRef}
                type="button"
                onClick={closeFullscreen}
                className="table-fullscreen-close-btn font-handwriting"
                aria-label={t.table.exitFullscreen}
                data-testid="track-table-exit-fullscreen"
              >
                <span className="table-fullscreen-close-x" aria-hidden="true">
                  ✕
                </span>
                <span>{t.table.exitFullscreen}</span>
                <kbd className="table-fullscreen-kbd font-mono" aria-hidden="true">
                  ESC
                </kbd>
              </button>
            </div>
          </div>
        </div>

        <div className={`table-fullscreen-toolbar-row${isSearchDrawerActive ? ' is-search-open' : ''}`}>
          <div className="table-fullscreen-search-box">
            <span aria-hidden="true" style={{ fontSize: '0.9rem', opacity: 0.7 }}>
              🔍
            </span>
            <input
              ref={searchInputRef}
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t.table.searchTracksPlaceholder}
              aria-label={t.table.searchTracksPlaceholder}
              className="table-fullscreen-search-input"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="table-fullscreen-search-clear"
                aria-label={t.search.clearInput}
              >
                ✕
              </button>
            ) : (
              <kbd className="table-fullscreen-search-shortcut font-mono" aria-hidden="true">
                /
              </kbd>
            )}
          </div>

          {nameToggle}
          {/* When both filters show the same songs, leave that space for the name toggle. */}
          {(!nameToggle || (trackStats.playable !== tracks.length && trackStats.unknown !== tracks.length)) && (
            <div className="table-fullscreen-filter-group" role="group" aria-label={t.table.colStatus}>
              <button
                type="button"
                onClick={() => setStatusFilter('all')}
                aria-pressed={statusFilter === 'all'}
                className={`table-filter-pill ${statusFilter === 'all' ? 'is-active' : ''}`}
                data-testid="fullscreen-filter-all"
              >
                <span>{t.table.filterAll}</span>
                <span className="table-filter-count font-mono">{tracks.length}</span>
              </button>
              {trackStats.playable > 0 && (
                <button
                  type="button"
                  onClick={() => setStatusFilter('playable')}
                  aria-pressed={statusFilter === 'playable'}
                  className={`table-filter-pill is-playable ${statusFilter === 'playable' ? 'is-active' : ''}`}
                  data-testid="fullscreen-filter-playable"
                >
                  <span>{t.table.filterPlayable}</span>
                  <span className="table-filter-count font-mono">{trackStats.playable}</span>
                </button>
              )}
              {trackStats.vip > 0 && (
                <button
                  type="button"
                  onClick={() => setStatusFilter('vip')}
                  aria-pressed={statusFilter === 'vip'}
                  className={`table-filter-pill is-vip ${statusFilter === 'vip' ? 'is-active' : ''}`}
                  data-testid="fullscreen-filter-vip"
                >
                  <span>{t.table.filterVip}</span>
                  <span className="table-filter-count font-mono">{trackStats.vip}</span>
                </button>
              )}
              {trackStats.unplayable > 0 && (
                <button
                  type="button"
                  onClick={() => setStatusFilter('unplayable')}
                  aria-pressed={statusFilter === 'unplayable'}
                  className={`table-filter-pill is-unplayable ${statusFilter === 'unplayable' ? 'is-active' : ''}`}
                  data-testid="fullscreen-filter-unplayable"
                >
                  <span>{t.table.filterUnplayable}</span>
                  <span className="table-filter-count font-mono">{trackStats.unplayable}</span>
                </button>
              )}
              {trackStats.unknown > 0 && (
                <button
                  type="button"
                  onClick={() => setStatusFilter('unknown')}
                  aria-pressed={statusFilter === 'unknown'}
                  className={`table-filter-pill is-unknown ${statusFilter === 'unknown' ? 'is-active' : ''}`}
                  data-testid="fullscreen-filter-unknown"
                >
                  <span>{t.search.statusUnknown}</span>
                  <span className="table-filter-count font-mono">{trackStats.unknown}</span>
                </button>
              )}
            </div>
          )}

          <div className="table-fullscreen-workbench-actions">
            {isFiltered && (
              <span className="table-fullscreen-match-badge font-mono" data-testid="fullscreen-match-badge">
                {format(t.table.filteredTracksCount, {
                  shown: filteredTracks.length,
                  total: tracks.length,
                })}
              </span>
            )}

            <button
              type="button"
              onClick={handleToggleMobileSearch}
              className={`table-workbench-btn table-mobile-search-toggle mobile-only ${isSearchDrawerActive ? 'is-active' : ''}`}
              aria-label={t.table.searchTracksPlaceholder}
              aria-expanded={isSearchDrawerActive}
              data-testid="fullscreen-mobile-search-toggle"
            >
              <span aria-hidden="true">🔍</span>
            </button>

            <button
              type="button"
              onClick={cycleSortMode}
              className={`table-workbench-btn font-mono ${sortMode !== 'default' ? 'is-active' : ''}`}
              data-testid="fullscreen-sort-btn"
              title={sortLabel}
            >
              <span>⇅</span>
              <span>{sortLabel}</span>
            </button>

            <button
              type="button"
              onClick={handleCopyFilteredList}
              disabled={filteredTracks.length === 0}
              className="table-workbench-btn"
              data-testid="fullscreen-copy-list-btn"
            >
              <CopyIcon size={13} />
              <span>{t.table.copyCurrentList}</span>
            </button>

            <div className="table-export-dropdown" ref={exportMenuRef}>
              <button
                ref={exportMenuBtnRef}
                type="button"
                onClick={() => setIsExportMenuOpen((prev) => !prev)}
                onMouseEnter={prefetchXlsx}
                onFocus={prefetchXlsx}
                disabled={filteredTracks.length === 0 || isExporting}
                aria-busy={isExporting}
                className="table-workbench-btn is-primary"
                aria-expanded={isExportMenuOpen}
                data-testid="fullscreen-export-menu-btn"
              >
                <DownloadIcon size={13} />
                <span>{t.table.exportCurrentList}</span>
                <span aria-hidden="true" style={{ fontSize: '0.72rem' }}>
                  ▾
                </span>
              </button>

              {isExportMenuOpen && (
                <div className="table-export-popover" role="menu" data-testid="fullscreen-export-popover">
                  {FULLSCREEN_EXPORT_FORMATS.map((fmt) => (
                    <button
                      key={fmt.id}
                      type="button"
                      role="menuitem"
                      disabled={isExporting}
                      onClick={() => handleExportFormat(fmt.id)}
                      className="table-export-popover-item font-mono"
                    >
                      {fmt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="table-fullscreen-body">
        <div className="table-fullscreen-stage">
          {/* Symmetric corner washi tapes pinning the journal sheet (thin 18px strips, zero text overlap) */}
          <div className="table-fullscreen-decor table-fullscreen-tape-tl" aria-hidden="true">
            <div
              className="journal-washi-tape is-green"
              style={{ width: '5.5rem', height: '1.15rem', transform: 'rotate(-4deg)' }}
            />
          </div>
          <div className="table-fullscreen-decor table-fullscreen-tape-tr" aria-hidden="true">
            <div
              className="journal-washi-tape is-pink"
              style={{ width: '5.5rem', height: '1.15rem', transform: 'rotate(4deg)' }}
            />
          </div>

          <div
            className="track-table-container is-expanded-mobile table-fullscreen-paper"
            style={{ '--index-width': indexColWidth }}
          >
            {/* Thin 3-color playlist availability meter along top edge of paper */}
            <div className="table-fullscreen-health-bar" aria-hidden="true">
              {playablePct > 0 && <span className="health-seg-playable" style={{ width: `${playablePct}%` }} />}
              {vipPct > 0 && <span className="health-seg-vip" style={{ width: `${vipPct}%` }} />}
              {unplayablePct > 0 && <span className="health-seg-unplayable" style={{ width: `${unplayablePct}%` }} />}
            </div>

            {/* Subtle left notebook margin line */}
            <div className="table-fullscreen-notebook-margin" aria-hidden="true" />

            <div ref={setFullscreenScrollRoot} className="table-responsive table-fullscreen-scroll">
              {filteredTracks.length > 0 ? (
                <TrackTableGrid
                  tracks={filteredTracks}
                  indexDigits={indexDigits}
                  scrollRoot={fullscreenScrollRoot}
                  ariaLabel={listTitle}
                  isFullscreen
                  copiedRowKey={copiedRowKey}
                  onCopyTrack={handleCopySingleTrack}
                  onScrollMetrics={handleScrollMetrics}
                />
              ) : (
                <div
                  className="font-handwriting"
                  style={{
                    padding: '3.5rem 1.25rem',
                    textAlign: 'center',
                    fontSize: '1.3rem',
                    color: 'var(--text-faint)',
                  }}
                >
                  {t.table.noSearchResults}
                </div>
              )}
            </div>

            {/* Structured journal footer bar: left stationery pill, center range, right back-to-top / stamp */}
            {filteredTracks.length > 0 && (
              <div className="table-fullscreen-paper-footer font-mono">
                <div className="table-fullscreen-footer-left" aria-hidden="true">
                  <span className="table-fullscreen-footer-sticker font-handwriting">
                    ♥ keep your mixtape
                  </span>
                </div>

                <div className="table-fullscreen-footer-center">
                  <span className="table-fullscreen-range-text">
                    {scrollMetrics.isVirtualized
                      ? format(t.table.browsingRange, {
                          start: scrollMetrics.visibleStart + 1,
                          end: Math.min(filteredTracks.length, scrollMetrics.visibleEnd + 1),
                          total: filteredTracks.length,
                        })
                      : format(t.table.totalTracksHero, { count: filteredTracks.length })}
                  </span>
                  <button
                    type="button"
                    onClick={() => fullscreenScrollRoot?.scrollTo({ top: 0, behavior: scrollBehavior() })}
                    className={`table-fullscreen-top-btn${scrollMetrics.showBackToTop ? '' : ' is-hidden'}`}
                    tabIndex={scrollMetrics.showBackToTop ? 0 : -1}
                    aria-hidden={!scrollMetrics.showBackToTop}
                  >
                    ↑ {t.table.backToTop}
                  </button>
                </div>

                <div className="table-fullscreen-footer-right" aria-hidden="true">
                  <span className="table-fullscreen-footer-stamp">
                    ♫ PLAYLISTOUT
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {fullscreenToast && (
        <div
          className="table-fullscreen-toast font-handwriting"
          role="status"
          aria-live="polite"
          data-variant={fullscreenToast.variant}
        >
          {fullscreenToast.message}
        </div>
      )}
    </div>
  );

  return (
    <div
      className="track-table-container is-compact-mobile"
      data-testid="track-table-container"
      style={{
        marginTop: '1.5rem',
        '--index-width': indexColWidth,
      }}
    >
      <div
        className="table-header-info"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          paddingBottom: '0.75rem',
          borderBottom: '2px dashed var(--line)',
          gap: '0.5rem',
        }}
      >
        <h3
          style={{
            fontSize: '1.15rem',
            fontWeight: 700,
            color: 'var(--text)',
            margin: 0,
            fontFamily: 'var(--font-sans, sans-serif)',
          }}
        >
          {listTitle}
        </h3>

        {nameToggle && (
          <div className="track-display-options">
            {nameToggle}
            {orderToggle}
          </div>
        )}

        <div className="table-header-actions">
          <button
            ref={fullscreenBtnRef}
            type="button"
            onClick={openFullscreen}
            className="table-action-pill table-fullscreen-btn font-handwriting"
            aria-label={t.table.fullscreenPreview}
            data-testid="track-table-fullscreen-btn"
          >
            <FullscreenExpandIcon size={17} />
            <span>{t.table.fullscreenPreview}</span>
          </button>
        </div>
      </div>

      <div
        ref={setScrollRoot}
        className="table-responsive"
        style={{ maxHeight: 'clamp(300px, 58dvh, 620px)', overflowY: 'auto', overflowX: 'auto' }}
      >
        {tracks.length === 0 ? (
          <div
            data-testid="track-table-empty"
            className="font-handwriting"
            style={{
              padding: '2.5rem 1rem',
              textAlign: 'center',
              fontSize: '1.25rem',
              color: 'var(--text-faint)',
            }}
          >
            {t.table.emptyPlaylist}
          </div>
        ) : isFullscreen ? (
          <div
            data-testid="track-table-inline-placeholder"
            aria-hidden="true"
            style={{ height: `${inlinePlaceholderHeight}px`, width: '100%' }}
          />
        ) : (
          <TrackTableGrid
            tracks={tracks}
            indexDigits={indexDigits}
            scrollRoot={scrollRoot}
            ariaLabel={listTitle}
          />
        )}
      </div>

      {fullscreenOverlay &&
        (typeof document !== 'undefined' ? createPortal(fullscreenOverlay, document.body) : fullscreenOverlay)}
    </div>
  );
});
TrackTable.displayName = 'TrackTable';
