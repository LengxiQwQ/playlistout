import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Track } from '../api/types';
import { formatDuration } from '../utils/format';
import { useTranslation } from '../i18n';
import { TrackArtwork } from './playlist/TrackArtwork';

export interface TrackTableProps {
  tracks: Track[];
  playlistName?: string;
}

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

interface TrackTableGridProps {
  tracks: Track[];
  indexDigits: number;
  scrollRoot: HTMLDivElement | null;
  ariaLabel: string;
}

const TrackTableGrid: React.FC<TrackTableGridProps> = ({
  tracks,
  indexDigits,
  scrollRoot,
  ariaLabel,
}) => {
  const { t } = useTranslation();
  const formatTrackIndex = (index: number) => String(index).padStart(indexDigits, '0');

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
              padding: '0.75rem 0.5rem',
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
              padding: '0.75rem 0.5rem',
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
              padding: '0.75rem 0.75rem',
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
              padding: '0.75rem 0.75rem',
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
              padding: '0.75rem 0.75rem',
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
              padding: '0.75rem 0.5rem',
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
              padding: '0.75rem 0.5rem',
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
              padding: '0.75rem 0.75rem',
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
        {tracks.map((track, i) => {
          const artistsText = track.artist?.trim() ? track.artist : t.table.noArtist;
          const albumText = track.album?.trim() ? track.album : t.table.noAlbum;
          const durationText = formatDuration(track.durationMs);
          const isUnplayable =
            track.status === 'unplayable' || (track.isAvailable === false && track.status !== 'geo_blocked');
          const isGreyedOut = isUnplayable;
          const isVipTrack = Boolean(track.isVip || track.status === 'vip');

          let statusLabel = track.status === 'unknown' ? t.search.statusUnknown : t.table.statusPlayable;
          let statusBg = track.status === 'unknown' ? 'var(--status-unknown-bg)' : 'var(--status-normal-bg)';
          let statusColor = track.status === 'unknown' ? 'var(--status-unknown-text)' : 'var(--status-normal-text)';
          let statusBorder = track.status === 'unknown' ? 'var(--status-unknown-border)' : 'var(--status-normal-border)';

          if (isUnplayable) {
            statusLabel = t.table.statusUnplayable;
            statusBg = 'var(--status-error-bg)';
            statusColor = 'var(--status-error-text)';
            statusBorder = 'var(--status-error-border)';
          } else if (track.status === 'paid') {
            statusLabel = t.table.statusPaid;
            statusBg = 'var(--status-vip-bg)';
            statusColor = 'var(--status-vip-text)';
            statusBorder = 'var(--status-vip-border)';
          }

          return (
            <tr
              key={`${track.id || track.title}-${track.index}-${i}`}
              className={`song-row track-row ${i < 12 ? 'song-row-reveal' : ''} ${isGreyedOut ? 'track-greyed-out' : ''}`}
              style={{
                borderBottom: '1px solid var(--line)',
                opacity: isGreyedOut ? 0.65 : 1,
                backgroundColor: isGreyedOut ? 'var(--bg-sunken)' : 'transparent',
                transition: 'background-color 0.15s ease',
                ...(i < 12 ? { ['--i' as any]: i } : {}),
              }}
            >
              <td
                className="col-index"
                style={{
                  textAlign: 'center',
                  color: 'var(--text-faint)',
                  padding: '0.65rem 0.5rem',
                  fontFamily: 'var(--font-mono, monospace)',
                  fontSize: '0.85rem',
                  width: 'var(--index-width)',
                  whiteSpace: 'nowrap',
                }}
              >
                {formatTrackIndex(track.index)}
              </td>
              <td className="col-cover" style={{ padding: '0.65rem 0.5rem' }}>
                <TrackArtwork
                  coverUrl={track.coverUrl}
                  title={track.title}
                  size={38}
                  scrollRoot={scrollRoot}
                  deferLoad={i >= 12}
                />
              </td>
              <td
                className="col-title"
                style={{ padding: '0.65rem 0.75rem', color: isGreyedOut ? 'var(--text-faint)' : 'var(--text)' }}
              >
                <div style={{ display: 'inline-flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.35rem' }}>
                  <span
                    className="track-title-text"
                    title={track.title}
                    style={{
                      fontWeight: 600,
                      fontSize: '0.95rem',
                      display: 'inline-block',
                      fontFamily: 'var(--font-sans, sans-serif)',
                      color: isGreyedOut ? 'var(--text-faint)' : 'inherit',
                    }}
                  >
                    {track.title}
                  </span>
                  {track.isOriginalSound ? (
                    <span
                      className="track-badge-original-sound"
                      style={{
                        fontSize: '0.7rem',
                        fontWeight: 600,
                        padding: '0.1rem 0.35rem',
                        borderRadius: '4px',
                        backgroundColor: 'var(--tint-sky-bg-soft)',
                        color: 'var(--accent-sky)',
                        border: '1px solid var(--accent-sky)',
                        display: 'inline-block',
                        lineHeight: '1.2',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {t.table.typeOriginalSound}
                    </span>
                  ) : track.statusText === '视频' ? (
                    <span
                      className="track-badge-video"
                      style={{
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
                      }}
                    >
                      {t.table.typeVideo}
                    </span>
                  ) : null}
                </div>
              </td>
              <td
                className="col-artist"
                style={{
                  color: isGreyedOut ? 'var(--text-faint)' : 'var(--text)',
                  padding: '0.65rem 0.75rem',
                  fontSize: '0.925rem',
                  fontFamily: 'var(--font-sans, sans-serif)',
                }}
                title={artistsText}
              >
                {artistsText}
              </td>
              <td
                className="col-album hide-mobile"
                style={{
                  color: isGreyedOut ? 'var(--text-faint)' : 'var(--text-muted)',
                  padding: '0.65rem 0.75rem',
                  fontSize: '0.9rem',
                  fontFamily: 'var(--font-sans, sans-serif)',
                }}
                title={albumText}
              >
                {albumText}
              </td>
              <td
                className="col-vip"
                style={{
                  textAlign: 'center',
                  padding: '0.65rem 0.5rem',
                }}
              >
                {isVipTrack ? (
                  <span
                    style={{
                      fontSize: '0.725rem',
                      fontWeight: 700,
                      padding: '0.15rem 0.55rem',
                      borderRadius: '999px',
                      backgroundColor: 'var(--status-pay-bg)',
                      color: 'var(--status-pay-text)',
                      border: '1px solid var(--status-pay-border)',
                      display: 'inline-block',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    VIP
                  </span>
                ) : null}
              </td>
              <td
                className="col-status"
                style={{
                  textAlign: 'center',
                  padding: '0.65rem 0.5rem',
                }}
              >
                <span
                  style={{
                    fontSize: '0.725rem',
                    fontWeight: 600,
                    padding: '0.15rem 0.55rem',
                    borderRadius: '999px',
                    backgroundColor: statusBg,
                    color: statusColor,
                    border: `1px solid ${statusBorder}`,
                    display: 'inline-block',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {statusLabel}
                </span>
              </td>
              <td
                className="col-duration hide-mobile"
                style={{
                  textAlign: 'right',
                  color: 'var(--text-faint)',
                  fontVariantNumeric: 'tabular-nums',
                  fontFamily: 'var(--font-mono, monospace)',
                  fontSize: '0.85rem',
                  padding: '0.65rem 0.75rem',
                }}
              >
                {durationText}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
};

export const TrackTable: React.FC<TrackTableProps> = ({ tracks, playlistName }) => {
  const { t, format } = useTranslation();
  const [showMoreMobile, setShowMoreMobile] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [scrollRoot, setScrollRoot] = useState<HTMLDivElement | null>(null);
  const [fullscreenScrollRoot, setFullscreenScrollRoot] = useState<HTMLDivElement | null>(null);
  const fullscreenBtnRef = useRef<HTMLButtonElement>(null);
  const exitFullscreenBtnRef = useRef<HTMLButtonElement>(null);

  const totalTracks = tracks.length;
  const indexDigits = Math.max(2, String(totalTracks).length);
  const indexColWidth = `${Math.max(28, 28 + (indexDigits - 2) * 8)}px`;
  const listTitle = format(t.table.listTitle, { count: tracks.length });

  const filteredTracks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return tracks;
    return tracks.filter((track) => {
      const title = track.title?.toLowerCase() ?? '';
      const artist = track.artist?.toLowerCase() ?? '';
      const album = track.album?.toLowerCase() ?? '';
      return title.includes(q) || artist.includes(q) || album.includes(q);
    });
  }, [tracks, searchQuery]);

  const closeFullscreen = () => {
    setIsFullscreen(false);
    setSearchQuery('');
    requestAnimationFrame(() => {
      fullscreenBtnRef.current?.focus({ preventScroll: true });
    });
  };

  useEffect(() => {
    if (!isFullscreen) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    exitFullscreenBtnRef.current?.focus({ preventScroll: true });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeFullscreen();
      }
    };
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [isFullscreen]);

  const mobileViewToggle = (
    <button
      type="button"
      onClick={() => setShowMoreMobile(!showMoreMobile)}
      className="table-action-pill table-view-toggle mobile-only font-handwriting"
      style={{
        backgroundColor: showMoreMobile ? 'var(--status-pay-bg)' : 'var(--status-normal-bg)',
        color: showMoreMobile ? 'var(--status-pay-text)' : 'var(--status-normal-text)',
        border: `1.5px solid ${showMoreMobile ? 'var(--status-pay-border)' : 'var(--status-normal-border)'}`,
      }}
      aria-label={showMoreMobile ? t.table.showLess : t.table.showMore}
    >
      <span>{showMoreMobile ? '−' : '+'}</span>
      <span>{showMoreMobile ? t.table.showLess : t.table.showMore}</span>
    </button>
  );

  const fullscreenOverlay = isFullscreen && (
    <div
      className="table-fullscreen-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={playlistName || listTitle}
      data-testid="track-table-fullscreen"
      data-clarity-mask="true"
    >
      <div className="table-fullscreen-header">
        <div className="table-fullscreen-top-row">
          <div className="table-fullscreen-title-wrap">
            <h3 className="table-fullscreen-title">{playlistName || listTitle}</h3>
            <span className="table-fullscreen-count-badge font-mono">
              {searchQuery.trim()
                ? format(t.table.filteredTracksCount, {
                    shown: filteredTracks.length,
                    total: tracks.length,
                  })
                : listTitle}
            </span>
          </div>

          <div className="table-fullscreen-controls">
            {mobileViewToggle}
            <button
              ref={exitFullscreenBtnRef}
              type="button"
              onClick={closeFullscreen}
              className="table-action-pill table-fullscreen-close font-handwriting"
              aria-label={t.table.exitFullscreen}
              data-testid="track-table-exit-fullscreen"
            >
              <span aria-hidden="true">✕</span>
              <span>{t.table.exitFullscreen}</span>
            </button>
          </div>
        </div>

        <div className="table-fullscreen-toolbar-row">
          <div className="table-fullscreen-search-box">
            <span aria-hidden="true" style={{ fontSize: '0.9rem', opacity: 0.7 }}>
              🔍
            </span>
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t.table.searchTracksPlaceholder}
              aria-label={t.table.searchTracksPlaceholder}
              className="table-fullscreen-search-input"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="table-fullscreen-search-clear"
                aria-label={t.search.clearInput}
              >
                ✕
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="table-fullscreen-body">
        <div
          className={`track-table-container ${showMoreMobile ? 'is-expanded-mobile' : 'is-compact-mobile'} table-fullscreen-paper`}
          style={{ ['--index-width' as any]: indexColWidth }}
        >
          <div ref={setFullscreenScrollRoot} className="table-responsive table-fullscreen-scroll">
            {filteredTracks.length > 0 ? (
              <TrackTableGrid
                tracks={filteredTracks}
                indexDigits={indexDigits}
                scrollRoot={fullscreenScrollRoot}
                ariaLabel={listTitle}
              />
            ) : (
              <div
                className="font-handwriting"
                style={{
                  padding: '3rem 1.25rem',
                  textAlign: 'center',
                  fontSize: '1.25rem',
                  color: 'var(--text-faint)',
                }}
              >
                {t.table.noSearchResults}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div
      className={`track-table-container ${showMoreMobile ? 'is-expanded-mobile' : 'is-compact-mobile'}`}
      data-testid="track-table-container"
      style={{
        marginTop: '1.5rem',
        ['--index-width' as any]: indexColWidth,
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

        <div className="table-header-actions">
          {mobileViewToggle}
          <button
            ref={fullscreenBtnRef}
            type="button"
            onClick={() => setIsFullscreen(true)}
            className="table-action-pill table-fullscreen-btn font-handwriting"
            aria-label={t.table.fullscreenPreview}
            data-testid="track-table-fullscreen-btn"
          >
            <FullscreenExpandIcon size={14} />
            <span>{t.table.fullscreenPreview}</span>
          </button>
        </div>
      </div>

      <div
        ref={setScrollRoot}
        className="table-responsive"
        style={{ maxHeight: 'clamp(300px, 58dvh, 620px)', overflowY: 'auto', overflowX: 'auto' }}
      >
        <TrackTableGrid
          tracks={tracks}
          indexDigits={indexDigits}
          scrollRoot={scrollRoot}
          ariaLabel={listTitle}
        />
      </div>

      {fullscreenOverlay &&
        (typeof document !== 'undefined' ? createPortal(fullscreenOverlay, document.body) : fullscreenOverlay)}
    </div>
  );
};
