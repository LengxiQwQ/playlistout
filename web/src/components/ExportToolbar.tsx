import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { Playlist } from '../api/types';
import { exportPlaylist, prefetchXlsx, scheduleIdlePrefetch } from '../utils/export';
import { formatTracksForClipboard, copyToClipboard, type ClipboardMode } from '../utils/clipboard';
import { recordExportFormats, recordClipboardEvent } from '../api/client';
import { trackClarityEvent, setClarityTag } from '../analytics/clarity';
import { useTranslation } from '../i18n';
import { useToast } from '../hooks/useToast';
import { useViewportLayout } from '../hooks/useViewportLayout';
import { Sticker } from './ui/Sticker';
import { MarkerButton } from './ui/MarkerButton';
import { MigrationPanel } from './migration/MigrationPanel';
import { PlayerExportSection } from './export/PlayerExportSection';

export interface ExportToolbarProps {
  playlist: Playlist | null;
}

export type ExportFormat = 'xlsx' | 'json' | 'txt' | 'csv' | 'm3u8' | 'markdown';

const HandDrawnCheck: React.FC<{ size?: number; color?: string }> = ({
  size = 14,
  color = 'var(--status-normal-text)',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke={color}
    strokeWidth="3.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    style={{
      display: 'block',
      transform: 'rotate(-4deg)',
    }}
  >
    <path d="M4 12.5l5.2 5.5L20 6" />
  </svg>
);

const FORMAT_CONFIG: {
  id: ExportFormat;
  label: string;
  color: 'yellow' | 'pink' | 'green' | 'blue' | 'purple';
  rotateDeg: number;
}[] = [
  { id: 'xlsx', label: 'Excel (.xlsx)', color: 'green', rotateDeg: -1 },
  { id: 'json', label: 'JSON', color: 'blue', rotateDeg: 2 },
  { id: 'txt', label: 'TXT', color: 'yellow', rotateDeg: -2 },
  { id: 'csv', label: 'CSV', color: 'pink', rotateDeg: 1 },
  { id: 'm3u8', label: 'M3U8', color: 'purple', rotateDeg: -1 },
  { id: 'markdown', label: 'Markdown', color: 'blue', rotateDeg: 1 },
];

export const ExportToolbar: React.FC<ExportToolbarProps> = ({ playlist }) => {
  const { t, format: formatString } = useTranslation();
  const layoutMode = useViewportLayout();
  const isCoarsePointer =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(pointer: coarse)')?.matches);
  const hideJsonCopy = layoutMode === 'b' || isCoarsePointer;
  const [selectedFormats, setSelectedFormats] = useState<ExportFormat[]>(['xlsx']);
  const [isExporting, setIsExporting] = useState(false);
  const isExportingRef = useRef(false);
  const { message: toastMessage, variant: toastVariant, show: showToast } = useToast(2500);

  const isDisabled = !playlist || playlist.tracks.length === 0;

  useEffect(() => {
    if (isDisabled) return;
    return scheduleIdlePrefetch(prefetchXlsx);
  }, [isDisabled]);

  const toggleFormat = (format: ExportFormat) => {
    if (isDisabled || isExporting) return;
    setSelectedFormats((prev) => {
      if (prev.includes(format)) {
        return prev.filter((f) => f !== format);
      } else {
        return [...prev, format];
      }
    });
  };

  const handleBatchExport = async () => {
    if (isExportingRef.current) return;
    if (!playlist || selectedFormats.length === 0) {
      if (selectedFormats.length === 0) {
        showToast(t.export.selectFormatHint, 'info');
      }
      return;
    }

    isExportingRef.current = true;
    setIsExporting(true);

    const exportedFiles: string[] = [];
    const exportedFormatsLabels: string[] = [];
    const successfulFormats: ExportFormat[] = [];

    try {
      for (let i = 0; i < selectedFormats.length; i++) {
        const fmt = selectedFormats[i];
        if (i > 0) {
          // Stagger multi-file downloads by 350ms so browser download pipeline doesn't suppress them
          await new Promise((resolve) => setTimeout(resolve, 350));
        }
        try {
          const { filename } = await exportPlaylist(playlist, fmt);
          exportedFiles.push(filename);
          exportedFormatsLabels.push(fmt.toUpperCase());
          successfulFormats.push(fmt);
          setClarityTag('export_format', fmt);
          trackClarityEvent('playlist_export');
        } catch (err) {
          console.error(`Failed to export format ${fmt}:`, err);
        }
      }

      if (successfulFormats.length > 0) {
        recordExportFormats(successfulFormats, playlist.tracks.length, playlist.platform || 'qqmusic');
      }

      if (exportedFiles.length === 0) {
        showToast(t.export.toastExportFailed, 'error');
      } else if (exportedFiles.length === 1) {
        showToast(formatString(t.export.toastExportSuccess, { filename: exportedFiles[0] }), 'success');
      } else {
        showToast(
          formatString(t.export.toastExportMultipleSuccess, {
            count: exportedFiles.length,
            formats: exportedFormatsLabels.join(', '),
          }),
          'success',
        );
      }
    } finally {
      isExportingRef.current = false;
      setIsExporting(false);
    }
  };

  const handleCopy = async (mode: ClipboardMode, label: string) => {
    if (!playlist) return;
    const text = formatTracksForClipboard(playlist, mode);
    const ok = await copyToClipboard(text);
    if (ok) {
      if (mode === 'json') {
        showToast(t.export.toastCopyJsonSuccess, 'success');
      } else {
        showToast(
          formatString(t.export.toastCopySuccess, {
            count: playlist.tracks.length,
            mode: label,
          }),
          'success',
        );
      }
      recordClipboardEvent(mode, playlist.tracks.length, playlist.platform || 'qqmusic');
      setClarityTag('clipboard_mode', mode);
      trackClarityEvent('clipboard_copy');
    } else {
      showToast(t.export.toastCopyFailed, 'error');
    }
  };

  return (
    <div
      className="export-toolbar-container"
      data-testid="export-toolbar"
      style={{
        marginTop: '2rem',
        paddingTop: '1.75rem',
        borderTop: '2px dashed var(--line)',
        position: 'relative',
      }}
    >
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '1.5rem',
        }}
      >
        {/* Main Export Section */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '0.85rem',
            paddingBottom: '1.25rem',
          }}
        >
          <div className="export-main-row">
            <div style={{ minWidth: 0 }}>
              <div
                className="font-handwriting"
                style={{
                  fontSize: '1.5rem',
                  fontWeight: 700,
                  marginBottom: '0.65rem',
                  color: 'var(--text)',
                }}
              >
                {t.export.pickFormat}
              </div>

              <div className="export-format-chips" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.65rem' }}>
                {FORMAT_CONFIG.map((item) => {
                  const isSelected = selectedFormats.includes(item.id);
                  return (
                    <Sticker
                      key={item.id}
                      type="button"
                      color={item.color}
                      rotateDeg={item.rotateDeg}
                      disabled={isDisabled}
                      onClick={() => toggleFormat(item.id)}
                      aria-pressed={isSelected}
                      className={`font-mono format-toggle-sticker ${isSelected ? 'active' : ''}`}
                      style={{
                        padding: '0.45rem 0.85rem',
                        fontSize: '0.92rem',
                        cursor: isDisabled ? 'not-allowed' : 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.4rem',
                        whiteSpace: 'nowrap',
                        outline: isSelected ? '2px solid var(--line-ink)' : undefined,
                        boxShadow: isSelected
                          ? 'var(--shadow-cutout)'
                          : 'var(--shadow-card)',
                        opacity: isDisabled ? 0.6 : isSelected ? 1 : 0.75,
                      }}
                      aria-label={item.label}
                    >
                      <span
                        className="hand-drawn-checkbox"
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          width: '1.25rem',
                          height: '1.25rem',
                          borderRadius: '4px',
                          border: isSelected
                            ? '2px solid var(--line-ink)'
                            : '1.5px dashed var(--line-strong)',
                          backgroundColor: isSelected
                            ? 'var(--tint-mint-bg)'
                            : 'color-mix(in srgb, var(--bg-surface) 70%, transparent)',
                          boxShadow: isSelected ? '1px 1px 0 var(--shadow-color)' : 'none',
                          flexShrink: 0,
                        }}
                      >
                        {isSelected ? <HandDrawnCheck size={14} color="var(--status-normal-text)" /> : null}
                      </span>
                      <span>{item.label}</span>
                    </Sticker>
                  );
                })}
              </div>
            </div>

            {/* Big Export Action Button */}
            <div
              className="export-action-btn-wrap"
              style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexShrink: 0 }}
            >
              <span
                className="font-note export-take-with-you desktop-only hidden-on-mobile"
                style={{ fontSize: '1.45rem', color: 'var(--text-faint)', transform: 'rotate(-2deg)', whiteSpace: 'nowrap' }}
              >
                {t.export.takeListWithYou}
              </span>
              <MarkerButton
                type="button"
                variant="ink"
                rotateDeg={-1}
                disabled={isDisabled || isExporting}
                aria-busy={isExporting}
                onMouseEnter={prefetchXlsx}
                onFocus={prefetchXlsx}
                onClick={handleBatchExport}
                style={{
                  fontSize: '1.25rem',
                  padding: '0.75rem 1.85rem',
                  whiteSpace: 'nowrap',
                  opacity: isDisabled || isExporting || selectedFormats.length === 0 ? 0.65 : 1,
                  cursor: isDisabled || isExporting ? 'not-allowed' : 'pointer',
                }}
              >
                {selectedFormats.length === 1
                  ? `${t.export.exportAction.replace('↓', '').trim()} (${
                      selectedFormats[0] === 'xlsx' ? 'Excel' : selectedFormats[0].toUpperCase()
                    }) ↓`
                  : selectedFormats.length > 1
                    ? `${t.export.exportAction.replace('↓', '').trim()} (${selectedFormats.length}) ↓`
                    : t.export.exportAction}
              </MarkerButton>
            </div>
          </div>

          {/* JSON Schema Hint Line — clean spacing, subtle stationery caption */}
          <div
            className="export-json-schema-hint"
            style={{
              display: 'inline-flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: '0.45rem',
              marginTop: '0.75rem',
              marginBottom: '0.25rem',
              padding: '0.45rem 0.85rem',
              backgroundColor: 'color-mix(in srgb, var(--bg-surface) 70%, transparent)',
              border: '1px dashed var(--line)',
              borderRadius: '6px',
              fontSize: '0.84rem',
              color: 'var(--text-faint)',
              lineHeight: 1.5,
              alignSelf: 'flex-start',
              fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
              <span style={{ color: 'var(--accent-sky)', fontWeight: 700 }} aria-hidden="true">ℹ</span>
              {t.export.jsonSchemaHint}
            </span>
            <a
              href="https://github.com/LengxiQwQ/playlistout/blob/main/docs/JSON-SCHEMA.md"
              target="_blank"
              rel="noopener noreferrer"
              style={{
                color: 'var(--accent-sky)',
                fontWeight: 600,
                textDecoration: 'underline',
                textUnderlineOffset: '2px',
              }}
            >
              {t.export.jsonSchemaLink}
            </a>
          </div>
        </div>

        {/* Dedicated Open Source Music Player Export Section */}
        <PlayerExportSection
          playlist={playlist}
          onExportSuccess={(filename) =>
            showToast(formatString(t.export.toastExportSuccess, { filename }), 'success')
          }
          onExportError={() => showToast(t.export.toastExportFailed, 'error')}
        />

        <MigrationPanel playlist={playlist} />

        {/* Clipboard Copy Actions */}
        <div
          style={{
            paddingTop: '1.25rem',
            borderTop: '1px dashed var(--line)',
          }}
        >
          <div
            className="font-handwriting"
            style={{
              fontSize: '1.5rem',
              color: 'var(--text)',
              fontWeight: 700,
              marginBottom: '0.65rem',
            }}
          >
            {t.export.quickCopyTitle}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
            <div
              className="clipboard-text-row"
              style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem' }}
            >
              <span
                style={{
                  fontFamily:
                    'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", "Helvetica Neue", Arial, sans-serif',
                  fontSize: '0.9rem',
                  fontWeight: 600,
                  color: 'var(--text-faint)',
                  flexShrink: 0,
                }}
              >
                {t.export.clipboardTextLabel}
              </span>
              <Sticker
              type="button"
              color="yellow"
              rotateDeg={-0.5}
              disabled={isDisabled}
              onClick={() => handleCopy('title', t.export.copyTitleOnly)}
              className="font-handwriting clipboard-copy-button"
              style={{ padding: '0.35rem 0.75rem', fontSize: '1.05rem', cursor: isDisabled ? 'not-allowed' : 'pointer' }}
            >
              {t.export.copyTitleOnly}
            </Sticker>

            <Sticker
              type="button"
              color="pink"
              rotateDeg={1}
              disabled={isDisabled}
              onClick={() => handleCopy('title-artist', t.export.copyTitleArtist)}
              className="font-handwriting clipboard-copy-button"
              style={{ padding: '0.35rem 0.75rem', fontSize: '1.05rem', cursor: isDisabled ? 'not-allowed' : 'pointer' }}
            >
              {t.export.copyTitleArtist}
            </Sticker>

            <Sticker
              type="button"
              color="green"
              rotateDeg={-1}
              disabled={isDisabled}
              onClick={() => handleCopy('title-artist-album', t.export.copyTitleArtistAlbum)}
              className="font-handwriting clipboard-copy-button"
              style={{ padding: '0.35rem 0.75rem', fontSize: '1.05rem', cursor: isDisabled ? 'not-allowed' : 'pointer' }}
            >
              {t.export.copyTitleArtistAlbum}
            </Sticker>
            </div>

            {!hideJsonCopy && (
              <div
                className="clipboard-json-section"
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'flex-start',
                  gap: '0.35rem',
                }}
              >
                <div
                  className="clipboard-json-row"
                  style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem' }}
                >
                  <span
                    style={{
                      fontFamily:
                        'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", "Helvetica Neue", Arial, sans-serif',
                      fontSize: '0.9rem',
                      fontWeight: 600,
                      color: 'var(--text-faint)',
                      flexShrink: 0,
                    }}
                  >
                    {t.export.clipboardJsonLabel}
                  </span>
                <Sticker
                  type="button"
                  color="blue"
                  rotateDeg={1}
                  disabled={isDisabled}
                  onClick={() => handleCopy('json', t.export.copyJson)}
                  className="font-handwriting clipboard-copy-button clipboard-json-copy-button"
                  style={{
                    padding: '0.35rem 0.85rem',
                    fontSize: '1.05rem',
                    cursor: isDisabled ? 'not-allowed' : 'pointer',
                    fontWeight: 700,
                    border: '1.5px solid var(--line-ink)',
                  }}
                >
                  📋 {t.export.copyJson}
                </Sticker>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Journal Paper Toast Feedback */}
      {toastMessage && (() => {
        const isErrorToast = toastVariant === 'error';
        const isInfoToast = toastVariant === 'info';
        const toastIcon = isErrorToast ? '✕' : isInfoToast ? 'ℹ' : '✓';
        const toastIconColor = isErrorToast
          ? 'var(--status-error-text)'
          : isInfoToast
          ? 'var(--tint-sky-fg)'
          : 'var(--status-normal-text)';
        const toastNode = (
          <div
            className="export-toast sticker font-handwriting"
            role="status"
            aria-live="polite"
            data-testid="export-toast"
            data-variant={toastVariant}
            style={{
              position: 'fixed',
              bottom: '2rem',
              left: '50%',
              transform: 'translateX(-50%)',
              backgroundColor: isErrorToast ? 'var(--status-error-bg)' : 'var(--bg-surface)',
              color: isErrorToast ? 'var(--status-error-text)' : 'var(--text)',
              padding: '0.65rem 1.35rem',
              borderRadius: '9999px',
              maxWidth: 'calc(100vw - 2rem)',
              fontSize: '1.15rem',
              fontWeight: 700,
              zIndex: 1300,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.5rem',
              textAlign: 'center',
              animation: 'toastSlideUp 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
              boxShadow: 'var(--shadow-cutout)',
              border: `2.5px solid ${isErrorToast ? 'var(--status-error-border)' : 'var(--line-ink)'}`,
              whiteSpace: 'nowrap',
            }}
          >
            <span className="export-toast-icon" style={{ color: toastIconColor, flexShrink: 0 }} aria-hidden="true">
              {toastIcon}
            </span>
            <span>{toastMessage}</span>
          </div>
        );
        return typeof document !== 'undefined' ? createPortal(toastNode, document.body) : toastNode;
      })()}
    </div>
  );
};
