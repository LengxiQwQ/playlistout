import React, { useState, useEffect, useMemo } from 'react';
import type { ApiError, Playlist } from '../../api/types';
import type { PlatformId } from '../../constants/platforms';
import { useTranslation } from '../../i18n';
import { Paper } from '../ui/Paper';
import { Tape } from '../ui/Tape';
import { PlaylistSummary } from '../PlaylistSummary';
import { TrackTable } from '../TrackTable';
import { ExportToolbar } from '../ExportToolbar';
import { ParseErrorAlert } from './ParseErrorAlert';
import { useOffscreenPause } from '../../hooks/useOffscreenPause';

const APPLE_NAMES_KEY = 'playlistout.appleNames';

export interface ResultPaperProps {
  playlist: Playlist;
  onReset: () => void;
  onReturnToBatch?: () => void;
  onReload?: () => void;
  onSwitchChannel?: (channel: 'qishui' | 'douyin') => void;
  isReloading?: boolean;
  onViewAllUserPlaylists?: () => void;
  inlineError?: ApiError | null;
  onRetry?: () => void;
  onLookupUser?: (userId: string, platform: PlatformId) => void;
  onFeedback?: () => void;
  feedbackSubmitted?: boolean;
}

export const ResultPaper: React.FC<ResultPaperProps> = React.memo(({
  playlist,
  onReset,
  onReturnToBatch,
  onReload,
  onSwitchChannel,
  isReloading,
  onViewAllUserPlaylists,
  inlineError,
  onRetry,
  onLookupUser,
  onFeedback,
  feedbackSubmitted = false,
}) => {
  const { t, language } = useTranslation();
  const resultSectionRef = useOffscreenPause<HTMLElement>();
  const [retryCount, setRetryCount] = useState(0);
  const [originalNames, setOriginalNames] = useState(() => {
    try { return localStorage.getItem(APPLE_NAMES_KEY) !== 'storefront'; }
    catch { return true; }
  });
  const isApple = playlist.platform === 'applemusic';
  const english = language === 'en-US';
  const changes = useMemo(() => isApple ? playlist.tracks.filter(t => t.appleStorefront) : [], [isApple, playlist]);
  const [showChanges, setShowChanges] = useState(false);
  const [isReversed, setIsReversed] = useState(false);

  useEffect(() => {
    setRetryCount(0);
    setIsReversed(false);
  }, [playlist.id]);

  const orderedPlaylist = useMemo<Playlist>(() => {
    const tracks = isApple && !originalNames
      ? playlist.tracks.map(t => t.appleStorefront ? { ...t, ...t.appleStorefront } : t)
      : playlist.tracks;
    if (!isReversed) return tracks === playlist.tracks ? playlist : { ...playlist, tracks };
    return {
      ...playlist,
      tracks: [...tracks].reverse().map((track, idx) => ({
        ...track,
        index: idx + 1,
      })),
    };
  }, [playlist, isReversed, isApple, originalNames]);

  const isKugouUnlockReload =
    playlist.platform === 'kugou' && playlist.retrieval?.mode === 'preview';

  return (
    <div>
      {/* Transitional journal hint or Back button */}
      <div
        className="font-note result-transition-hint"
        style={{
          maxWidth: 'var(--search-note-width)',
          margin: '0 auto calc(var(--ruled-line-height, 38px) * 1.15)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: onReturnToBatch ? 'flex-start' : 'center',
          flexWrap: 'wrap',
          textAlign: onReturnToBatch ? 'left' : 'center',
          gap: '0.65rem',
          fontSize: 'clamp(1.2rem, 2.6vw, 1.65rem)',
          color: 'var(--text-faint)',
          minHeight: 'var(--ruled-line-height, 38px)',
          lineHeight: 1.4,
        }}
      >
        {onReturnToBatch ? (
          <button
            type="button"
            onClick={onReturnToBatch}
            className="ui-hitbox result-return-btn"
            style={{ cursor: 'pointer' }}
          >
            <span
              className="ui-face result-return-btn-face"
              style={{
                backgroundColor: 'var(--tint-strawberry-bg-soft)',
                border: '1.75px solid var(--line-ink)',
                borderRadius: '999px',
                boxShadow: '2px 2px 0 var(--shadow-color)',
                padding: '0.2rem 0.9rem',
                color: 'var(--text)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.45rem',
                fontFamily: 'inherit',
                fontSize: '1.25rem',
                lineHeight: 1.3,
                fontWeight: 700,
              }}
            >
              <span aria-hidden="true">←</span>
              <span>{t.userPlaylists.returnToCollection}</span>
            </span>
          </button>
        ) : (
          <span>{t.result.doneParsingHint}</span>
        )}
      </div>

      <section
        ref={resultSectionRef}
        id="result"
        className="result-paper-section"
        style={{
          maxWidth: 'var(--result-paper-width)',
          margin: '0 auto',
          position: 'relative',
        }}
      >
        {/* Decorative 4-pointed star on top right (Act 1: 1 decoration) */}
        <div
          className="result-doodle result-star-reveal"
          style={{
            position: 'absolute',
            right: '1rem',
            top: '-2rem',
            color: 'var(--accent-lemon)',
            fontSize: '2.5rem',
            userSelect: 'none',
            zIndex: 15,
            '--rot': '12deg',
          }}
          aria-hidden="true"
        >
          ✦
        </div>

        {/* Decorative green washi tape — pinned to the paper edge, clear of the cover art */}
        <div
          className="result-corner-tape"
          style={{
            position: 'absolute',
            top: '-0.7rem',
            left: '1.1rem',
            zIndex: 20,
            pointerEvents: 'none',
          }}
        >
          <Tape
            color="green"
            rotateDeg={-5}
            className="result-tape-reveal"
            style={{
              width: '6.5rem',
              height: '1.55rem',
              '--rot': '-5deg',
            }}
          />
        </div>

        <Paper
          color="white"
          borderVariant="default"
          shadow="paper"
          className="result-paper-card"
          interactive={false}
          style={{ padding: '2.5rem', position: 'relative' }}
        >
          {isReloading && (
            <div
              className="reloading-overlay"
              style={{
                position: 'absolute',
                inset: 0,
                backgroundColor: 'color-mix(in srgb, var(--bg-surface) 82%, transparent)',
                backdropFilter: 'blur(2px)',
                WebkitBackdropFilter: 'blur(2px)',
                borderRadius: 'inherit',
                zIndex: 50,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'flex-start',
                paddingTop: '6rem',
                pointerEvents: 'all',
                transition: 'opacity 0.25s ease',
              }}
              aria-live="polite"
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.85rem',
                  padding: '1rem 1.75rem',
                  backgroundColor: 'var(--bg-surface)',
                  border: '2px dashed var(--accent-strawberry)',
                  borderRadius: '14px',
                  boxShadow: 'var(--shadow-sticker)',
                }}
              >
                <div
                  className="animate-spin"
                  style={{
                    width: '1.5rem',
                    height: '1.5rem',
                    border: '2.5px solid var(--accent-strawberry)',
                    borderTopColor: 'var(--accent-strawberry)',
                    borderRadius: '50%',
                  }}
                />
                <span
                  className="font-note"
                  style={{
                    fontSize: '1.35rem',
                    color: 'var(--tint-strawberry-fg)',
                    fontWeight: 700,
                  }}
                >
                  {isKugouUnlockReload ? t.result.reloadingKugouUnlockHint : t.result.reloadingHint}
                </span>
              </div>
            </div>
          )}
          {inlineError && onRetry && !isReloading && (
            <div style={{ marginBottom: '1.5rem' }}>
              <ParseErrorAlert
                error={inlineError}
                onRetry={onRetry}
                retryCount={retryCount}
                onRetryCountIncrement={() => setRetryCount((prev) => prev + 1)}
                onLookupUser={onLookupUser}
                onReturnToBatch={onReturnToBatch}
                onFeedback={onFeedback}
                feedbackSubmitted={feedbackSubmitted}
              />
            </div>
          )}
          <div data-clarity-mask="true">
            <PlaylistSummary
              playlist={orderedPlaylist}
              onReset={onReset}
              onReturnToBatch={onReturnToBatch}
              onReload={onReload}
              onSwitchChannel={onSwitchChannel}
              isSwitchingChannel={isReloading}
              onViewAllUserPlaylists={onViewAllUserPlaylists}
            />
            {isApple && (
              <div style={{ marginBottom: '0.75rem', fontSize: '0.94rem' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', minHeight: 40, cursor: 'pointer' }}>
                  <input type="checkbox" checked={originalNames} onChange={event => {
                    const enabled = event.target.checked;
                    setOriginalNames(enabled);
                    try { localStorage.setItem(APPLE_NAMES_KEY, enabled ? 'original' : 'storefront'); }
                    catch { /* Keep the choice for this view when storage is unavailable. */ }
                  }} />
                  {english ? 'Prefer original names' : '优先使用原名'}
                </label>
                <div style={{ color: 'var(--text-muted)', fontSize: '0.86rem' }} aria-live="polite">
                  {originalNames
                    ? (english ? 'Unconfirmed names keep the linked region’s spelling.' : '无法确认的歌名、歌手和专辑名保留链接地区的写法。')
                    : (english ? 'Using names from the linked region.' : '当前名称跟随链接地区。')}
                </div>
                {changes.length > 0 && (
                  <details key={playlist.id} onToggle={e => setShowChanges(e.currentTarget.open)} style={{ marginTop: '0.35rem' }}>
                    <summary style={{ cursor: 'pointer' }}>
                      {english ? 'Compare names' : '查看名称差异'}（{changes.length}）
                    </summary>
                    <div style={{ maxHeight: '16rem', overflowY: 'auto', overflowWrap: 'anywhere' }}>
                      {showChanges && changes.map(track => (
                        <div key={track.index} style={{ padding: '0.5rem 0', borderBottom: '1px solid var(--line)' }}>
                          <strong>#{track.index} · {track.title}</strong>
                          {(['title', 'artist', 'album'] as const).map((field, i) =>
                            track.appleStorefront![field] !== track[field] && (
                              <div key={field}>
                                {(english ? ['Title', 'Artist', 'Album'] : ['歌名', '歌手', '专辑'])[i]} · {track.appleStorefront![field]} → {track[field]}
                              </div>
                            ))}
                        </div>
                      ))}
                    </div>
                  </details>
                )}
              </div>
            )}
            {playlist.tracks.length > 1 && (
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'flex-end',
                  marginBottom: '0.65rem',
                }}
              >
                <button
                  type="button"
                  data-testid="track-order-toggle"
                  aria-pressed={isReversed}
                  onClick={() => setIsReversed((prev) => !prev)}
                  className="ui-hitbox"
                  style={{ cursor: 'pointer' }}
                >
                  <span
                    className="ui-face font-handwriting"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      padding: '0.22rem 0.78rem',
                      fontSize: '0.96rem',
                      fontWeight: 600,
                      color: 'var(--text)',
                      backgroundColor: isReversed ? 'var(--tint-lemon-bg-soft)' : 'var(--bg-sunken)',
                      border: '1.5px solid var(--line-strong)',
                      borderRadius: '999px',
                      boxShadow: '1.5px 1.5px 0 var(--shadow-color)',
                    }}
                  >
                    <span aria-hidden="true">⇅</span>
                    <span>
                      {language === 'en-US'
                        ? isReversed
                          ? 'Order: Reversed'
                          : 'Order: Original'
                        : isReversed
                          ? '曲目顺序：倒序'
                          : '曲目顺序：原序'}
                    </span>
                  </span>
                </button>
              </div>
            )}
            <TrackTable key={playlist.id} tracks={orderedPlaylist.tracks} playlistName={orderedPlaylist.name} playlist={orderedPlaylist} />
          </div>
          <ExportToolbar playlist={orderedPlaylist} />
        </Paper>
      </section>
    </div>
  );
});
ResultPaper.displayName = 'ResultPaper';
