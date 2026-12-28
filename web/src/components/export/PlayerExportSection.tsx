import React, { useState, useRef } from 'react';
import type { Playlist } from '../../api/types';
import { exportPlaylist, isDomesticPlayerExportPlatform } from '../../utils/export';
import { recordExportFormats } from '../../api/client';
import { trackClarityEvent, setClarityTag } from '../../analytics/clarity';
import { useTranslation } from '../../i18n';
import { scrollBehavior } from '../../utils/scroll';
import { Sticker } from '../ui/Sticker';

export interface PlayerExportSectionProps {
  playlist: Playlist | null;
  onExportSuccess: (filename: string) => void;
  onExportError: (msg?: string) => void;
}

export const PlayerExportSection: React.FC<PlayerExportSectionProps> = ({
  playlist,
  onExportSuccess,
  onExportError,
}) => {
  const { t, language } = useTranslation();
  const [isExporting, setIsExporting] = useState(false);
  const isExportingRef = useRef(false);
  const incompatible = !!playlist && !isDomesticPlayerExportPlatform(playlist.platform);
  const isDisabled = !playlist || playlist.tracks.length === 0;
  const playerDisabled = isDisabled || incompatible;

  const handleExport = async (formatId: string) => {
    if (isExportingRef.current) return;
    if (!playlist || isDisabled || (incompatible && formatId !== 'json')) return;
    isExportingRef.current = true;
    setIsExporting(true);
    try {
      const { filename } = await exportPlaylist(playlist, formatId);
      setClarityTag('export_format', 'json');
      trackClarityEvent('playlist_export');
      // Record analytics
      recordExportFormats(['json'], playlist.tracks.length, playlist.platform || 'qqmusic');
      onExportSuccess(filename);
    } catch (err) {
      console.error(`Failed to export format ${formatId}:`, err);
      onExportError();
    } finally {
      isExportingRef.current = false;
      setIsExporting(false);
    }
  };

  return (
    <div
      className="player-export-section"
      data-testid="player-export-section"
      style={{
        padding: '1.35rem',
        borderRadius: '12px',
        background: 'linear-gradient(135deg, var(--tint-strawberry-bg-soft) 0%, var(--tint-mint-bg-soft) 100%)',
        border: '1.75px dashed var(--line-strong)',
        boxShadow: 'inset 0 1px 0 var(--gloss), var(--shadow-sticker)',
        display: 'flex',
        flexDirection: 'column',
        gap: '0.95rem',
      }}
    >
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: '0.65rem',
        }}
      >
        <div>
          <div
            className="font-handwriting"
            style={{
              fontSize: '1.45rem',
              fontWeight: 700,
              color: 'var(--text)',
              marginBottom: '0.25rem',
              display: 'flex',
              alignItems: 'center',
              gap: '0.4rem',
            }}
          >
            <span>🎵</span> {t.export.playerExportTitle}
          </div>
          <div
            style={{
              fontFamily:
                'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", "Helvetica Neue", Arial, sans-serif',
              fontSize: '0.85rem',
              lineHeight: 1.45,
              color: 'var(--text-faint)',
            }}
          >
            {incompatible ? t.search.incompatiblePlayerFormat : t.export.playerExportSubtitle}
          </div>
        </div>

        <a
          href="#ecosystem"
          onClick={(e) => {
            e.preventDefault();
            const el = document.getElementById('ecosystem');
            if (el) {
              el.scrollIntoView({ behavior: scrollBehavior() });
              if (window.history && window.history.pushState) {
                window.history.pushState(null, '', '#ecosystem');
              } else {
                window.location.hash = '#ecosystem';
              }
            }
          }}
          className="font-handwriting player-ecosystem-guide-link"
          style={{
            fontSize: '1.05rem',
            color: 'var(--accent-sky)',
            textDecoration: 'none',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.25rem',
            fontWeight: 700,
            padding: '0.25rem 0.65rem',
            backgroundColor: 'var(--tint-sky-bg-soft)',
            borderRadius: '10px',
            border: '1.5px dashed var(--accent-sky)',
            transition: 'background-color 0.15s ease, border-color 0.15s ease',
            maxWidth: '100%',
            lineHeight: 1.35,
          }}
        >
          {t.export.viewEcosystemGuide} ↓
        </a>
      </div>

      <div
        className="player-export-grid"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))',
          gap: '1rem',
        }}
      >
        {/* LX Music (洛雪音乐) */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            padding: '1.05rem 1.15rem',
            backgroundColor: 'var(--tint-taro-bg-soft)',
            borderRadius: '10px',
            border: '1.5px solid var(--tint-taro-line)',
            borderTop: '4px solid var(--accent-taro)',
            boxShadow: 'var(--shadow-sticker)',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.65rem',
              marginBottom: '0.75rem',
            }}
          >
            <span
              style={{
                fontWeight: 700,
                color: 'var(--text)',
                fontSize: '1rem',
                whiteSpace: 'nowrap',
              }}
            >
              {t.export.lxMusicName}
            </span>
            <Sticker
              type="button"
              color="purple"
              rotateDeg={-1}
              disabled={playerDisabled || isExporting}
              onClick={() => handleExport('lx-music')}
              className="font-mono"
              style={{
                padding: '0.35rem 0.75rem',
                fontSize: '0.88rem',
                fontWeight: 600,
                cursor: playerDisabled || isExporting ? 'not-allowed' : 'pointer',
                opacity: playerDisabled || isExporting ? 0.6 : 1,
                whiteSpace: 'nowrap',
              }}
              aria-label={`${t.export.lxMusicAction} - ${t.export.lxMusicName}`}
            >
              {t.export.lxMusicAction}
            </Sticker>
          </div>
          <div
            style={{
              fontSize: '0.82rem',
              color: 'var(--text-faint)',
              lineHeight: 1.5,
              paddingTop: '0.6rem',
              borderTop: '1px dashed var(--line)',
              fontFamily:
                'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", "Helvetica Neue", Arial, sans-serif',
            }}
          >
            {t.export.lxMusicDesc}
          </div>
        </div>

        {/* Listen 1 */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            padding: '1.05rem 1.15rem',
            backgroundColor: 'var(--tint-mint-bg-soft)',
            borderRadius: '10px',
            border: '1.5px solid var(--tint-mint-line)',
            borderTop: '4px solid var(--accent-mint)',
            boxShadow: 'var(--shadow-sticker)',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.65rem',
              marginBottom: '0.75rem',
            }}
          >
            <span
              style={{
                fontWeight: 700,
                color: 'var(--text)',
                fontSize: '1rem',
                whiteSpace: 'nowrap',
              }}
            >
              Listen 1
            </span>
            <Sticker
              type="button"
              color="green"
              rotateDeg={1}
              disabled={playerDisabled || isExporting}
              onClick={() => handleExport('listen1')}
              className="font-mono"
              style={{
                padding: '0.35rem 0.75rem',
                fontSize: '0.88rem',
                fontWeight: 600,
                cursor: playerDisabled || isExporting ? 'not-allowed' : 'pointer',
                opacity: playerDisabled || isExporting ? 0.6 : 1,
                whiteSpace: 'nowrap',
              }}
              aria-label={`${t.export.listen1Action} - Listen 1`}
            >
              {t.export.listen1Action}
            </Sticker>
          </div>
          <div
            style={{
              fontSize: '0.82rem',
              color: 'var(--text-faint)',
              lineHeight: 1.5,
              paddingTop: '0.6rem',
              borderTop: '1px dashed var(--line)',
              fontFamily:
                'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", "Helvetica Neue", Arial, sans-serif',
            }}
          >
            {t.export.listen1Desc}
            <div style={{ marginTop: '0.3rem', color: 'var(--status-pay-text)' }}>
              {language === 'en-US'
                ? 'Note: Restoring overwrites existing custom playlists index; back up in Listen 1 first.'
                : '注意：导入恢复会覆盖原有自建歌单索引，建议先在 Listen 1 内备份。'}
            </div>
          </div>
        </div>

        {/* MusicFree */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            padding: '1.05rem 1.15rem',
            backgroundColor: 'var(--tint-lemon-bg-soft)',
            borderRadius: '10px',
            border: '1.5px solid var(--tint-lemon-line)',
            borderTop: '4px solid var(--accent-lemon)',
            boxShadow: 'var(--shadow-sticker)',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.65rem',
              marginBottom: '0.75rem',
            }}
          >
            <span
              style={{
                fontWeight: 700,
                color: 'var(--text)',
                fontSize: '1rem',
                whiteSpace: 'nowrap',
              }}
            >
              MusicFree
            </span>
            <Sticker
              type="button"
              color="yellow"
              rotateDeg={-1}
              disabled={isDisabled || isExporting}
              onClick={() => handleExport('json')}
              className="font-mono"
              style={{
                padding: '0.35rem 0.75rem',
                fontSize: '0.88rem',
                fontWeight: 600,
                cursor: isDisabled || isExporting ? 'not-allowed' : 'pointer',
                opacity: isDisabled || isExporting ? 0.6 : 1,
                whiteSpace: 'nowrap',
              }}
              aria-label={`${t.export.musicFreeAction} - MusicFree`}
            >
              {t.export.musicFreeAction}
            </Sticker>
          </div>
          <div
            style={{
              fontSize: '0.82rem',
              color: 'var(--text-faint)',
              lineHeight: 1.5,
              paddingTop: '0.6rem',
              borderTop: '1px dashed var(--line)',
              fontFamily:
                'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", "Helvetica Neue", Arial, sans-serif',
            }}
          >
            {t.export.musicFreeDesc}
          </div>
        </div>
      </div>
    </div>
  );
};
