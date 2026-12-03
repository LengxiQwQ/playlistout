import React from 'react';
import type { Playlist } from '../../api/types';
import { useTranslation } from '../../i18n';
import { MarkerButton } from '../ui/MarkerButton';

export interface PartialRetrievalBannerProps {
  playlist: Playlist;
  onReload?: () => void;
}

export const PartialRetrievalBanner: React.FC<PartialRetrievalBannerProps> = ({
  playlist,
  onReload,
}) => {
  const { t, format } = useTranslation();

  if (playlist.retrieval?.mode !== 'partial') {
    return null;
  }

  const expectedCount =
    typeof playlist.retrieval.expectedCount === 'number' && playlist.retrieval.expectedCount > 0
      ? playlist.retrieval.expectedCount
      : Math.max(playlist.trackCount, playlist.tracks.length);
  const retrievedCount =
    typeof playlist.retrieval.retrievedCount === 'number' && playlist.retrieval.retrievedCount >= 0
      ? playlist.retrieval.retrievedCount
      : playlist.tracks.length;
  const skippedCount =
    typeof playlist.retrieval.skippedCount === 'number' && playlist.retrieval.skippedCount > 0
      ? playlist.retrieval.skippedCount
      : Math.max(0, expectedCount - retrievedCount);

  const reason = playlist.retrieval.reason;
  const reasonText =
    reason === 'tracks_omitted'
      ? format(t.result.partialReasonTracksOmitted, { skippedCount })
      : reason === 'count_drift'
      ? t.result.partialReasonCountDrift
      : t.result.partialReasonPagination;

  return (
    <div
      data-testid="partial-retrieval-banner"
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '0.75rem',
        padding: '0.85rem 1.25rem',
        backgroundColor: 'var(--tint-sky-bg-soft)',
        border: '2px dashed var(--accent-sky)',
        borderRadius: '6px',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          gap: '0.55rem',
          flex: '1 1 auto',
          minWidth: '240px',
        }}
      >
        <span style={{ fontSize: '1.2rem', lineHeight: 1.3 }}>ℹ️</span>
        <div
          className="font-sans"
          style={{
            fontFamily:
              'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
            fontSize: '0.92rem',
            color: 'var(--tint-sky-fg)',
            fontWeight: 500,
            lineHeight: 1.45,
          }}
        >
          <div>
            <strong>{t.result.partialBannerTitle}：</strong>
            {format(t.result.partialCountSummary, { retrievedCount, expectedCount })}
          </div>
          <div style={{ marginTop: '0.2rem', opacity: 0.92 }}>{reasonText}</div>
        </div>
      </div>

      {onReload && reason === 'pagination_incomplete' && (
        <div style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
          <MarkerButton
            variant="paper"
            onClick={() => onReload()}
            style={{ padding: '0.45rem 0.85rem' }}
          >
            {t.result.kugouReparseBtn}
          </MarkerButton>
        </div>
      )}
    </div>
  );
};

export default PartialRetrievalBanner;
