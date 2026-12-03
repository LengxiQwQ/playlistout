import React, { Suspense, useState, useEffect } from 'react';
import { useTranslation } from '../../i18n';
import { StickyNote } from '../ui/StickyNote';
import { PaperInput } from '../ui/PaperInput';
import { MarkerButton } from '../ui/MarkerButton';
import { Sticker } from '../ui/Sticker';
import { LoadingNote } from './LoadingNote';
import { ParseErrorAlert } from './ParseErrorAlert';
import type { ApiError } from '../../api/types';
import type { PlatformId } from '../../constants/platforms';
import { LazyKugouAuthModal } from '../auth/LazyKugouAuthModal';
import { ModalShellFallback } from '../ui/ModalShellFallback';
import { hasKugouAuth } from '../../utils/kugouAuth';
import { extractCleanUrlOrInput } from '../../utils/validation';
import { getPlatformConfig } from '../../utils/platform';
import { SamplePresetsGrid } from './SamplePresetsGrid';
import { useOffscreenPause } from '../../hooks/useOffscreenPause';

export interface SearchNoteProps {
  inputUrl: string;
  onInputChange: (val: string) => void;
  onClear: () => void;
  onParse: () => void;
  onCancel?: () => void;
  isLoading: boolean;
  error: ApiError | null;
  onRetry: () => void;
  onLookupUser?: (userId: string, platform: PlatformId) => void;
  onFeedback?: () => void;
  feedbackSubmitted?: boolean;
  onSelectSample: (
    sampleId: string,
    platformHint?: PlatformId,
    modeHint?: 'user' | 'playlist',
  ) => void;
}

const platformStickerStyle: React.CSSProperties = {
  padding: '0.28rem 0.85rem',
  fontSize: '1.02rem',
  fontFamily: 'var(--font-handwriting, cursive)',
  fontWeight: 600,
  color: 'var(--text)',
};

const internationalStickerStyle: React.CSSProperties = {
  ...platformStickerStyle,
};

function shouldOpenKugouLoginFromUrl(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('login')?.toLowerCase() === 'kugou';
  } catch {
    return false;
  }
}

function clearKugouLoginFromUrl(): void {
  if (typeof window === 'undefined' || !window.history?.replaceState) return;
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.get('login')?.toLowerCase() === 'kugou') {
      url.searchParams.delete('login');
      const nextUrl = `${url.pathname}${url.search}${url.hash}`;
      window.history.replaceState(window.history.state, '', nextUrl);
    }
  } catch {
    // Ignore URL manipulation errors in restricted environments
  }
}

export const SearchNote: React.FC<SearchNoteProps> = ({
  inputUrl,
  onInputChange,
  onClear,
  onParse,
  onCancel,
  isLoading,
  error,
  onRetry,
  onLookupUser,
  onFeedback,
  feedbackSubmitted = false,
  onSelectSample,
}) => {
  const { t } = useTranslation();
  const searchSectionRef = useOffscreenPause<HTMLElement>();
  const [isKugouModalOpen, setIsKugouModalOpen] = useState<boolean>(() =>
    shouldOpenKugouLoginFromUrl(),
  );
  const [hasOpenedKugouModal, setHasOpenedKugouModal] = useState<boolean>(() =>
    shouldOpenKugouLoginFromUrl(),
  );
  const [hasKugou, setHasKugou] = useState(false);
  const [retryCount, setRetryCount] = useState<number>(0);

  useEffect(() => {
    setRetryCount(0);
  }, [inputUrl]);

  useEffect(() => {
    setHasKugou(hasKugouAuth());
    const handleAuthChange = () => setHasKugou(hasKugouAuth());
    window.addEventListener('playlistout:kugou-auth-changed', handleAuthChange);
    return () => window.removeEventListener('playlistout:kugou-auth-changed', handleAuthChange);
  }, []);

  const showCancelAction = isLoading && Boolean(onCancel);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (inputUrl.trim()) {
      onParse();
    }
  };

  return (
    <section
      ref={searchSectionRef}
      id="search-box"
      className={`search-note-section${inputUrl.trim().length > 0 ? ' has-input' : ''}`}
      style={{
        maxWidth: 'var(--search-note-width)',
        margin: '0 auto',
        position: 'relative',
      }}
    >
      <StickyNote color="yellow" rotateDeg={0} showTapes={true} className="search-note-reveal" style={{ padding: '2.25rem 2.5rem' }}>
        <form onSubmit={handleSubmit}>
          <div
            className="search-note-header-row"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '0.45rem 0.75rem',
              marginBottom: '1rem',
            }}
          >
            <div
              className="font-handwriting"
              style={{
                fontSize: '1.5rem',
                fontWeight: 700,
                color: 'var(--text)',
              }}
            >
              {t.search.inputLabel}
            </div>
            <span
              className="brand-badge sticker font-mono"
              style={{
                backgroundColor: 'var(--tint-taro-bg-soft)',
                fontSize: '0.75rem',
                padding: '0.22rem 0.65rem',
                color: 'var(--tint-taro-fg)',
              }}
            >
              {t.search.badge}
            </span>
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '1rem',
            }}
          >
            <div
              className="search-input-row"
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: '1rem',
                alignItems: 'center',
              }}
            >
              <div className="search-input-wrapper" style={{ flex: '1 1 300px', width: '100%' }}>
                <PaperInput
                  value={inputUrl}
                  onChange={(e) => onInputChange(e.target.value)}
                  onPaste={(e) => {
                    const text = e.clipboardData.getData('text');
                    if (text) {
                      const cleaned = extractCleanUrlOrInput(text);
                      if (cleaned && cleaned !== text) {
                        e.preventDefault();
                        onInputChange(cleaned);
                      }
                    }
                  }}
                  onClear={onClear}
                  placeholder={t.search.placeholder}
                  aria-label={t.search.placeholder}
                />
              </div>

              <MarkerButton
                type={showCancelAction ? 'button' : 'submit'}
                variant="ink"
                rotateDeg={-1}
                disabled={showCancelAction ? false : !inputUrl.trim()}
                onClick={
                  showCancelAction
                    ? (e) => {
                        e.preventDefault();
                        onCancel?.();
                      }
                    : undefined
                }
                aria-busy={isLoading ? 'true' : undefined}
                aria-label={showCancelAction ? t.search.cancelParseAria : t.search.parseButton}
                style={{ flexShrink: 0 }}
              >
                {showCancelAction
                  ? t.search.cancelParseButton
                  : isLoading
                    ? t.search.parsingButton
                    : t.search.parseButton}
              </MarkerButton>
            </div>
          </div>
        </form>

        {/* Supported Platforms (directly below search form, no title text) */}
        <div
          className="search-platforms-row font-handwriting"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.65rem',
            flexWrap: 'wrap',
            marginTop: '1.25rem',
          }}
        >
          <Sticker
            as="span"
            color="green"
            rotateDeg={-1.5}
            style={platformStickerStyle}
            title={t.search.platformQQDesc}
          >
            {t.search.platformQQ}
          </Sticker>
          <Sticker
            as="span"
            color="red"
            rotateDeg={1.5}
            style={platformStickerStyle}
            title={t.search.platformNeteaseDesc}
          >
            {t.search.platformNetease}
          </Sticker>
          <Sticker
            as="span"
            color="lime"
            rotateDeg={-1}
            style={platformStickerStyle}
            title={t.search.platformQishuiDesc}
          >
            {t.search.platformQishui}
          </Sticker>
          <Sticker
            as="span"
            color="yellow"
            rotateDeg={-0.5}
            style={platformStickerStyle}
            title={t.search.platformKuwoDesc}
          >
            {t.search.platformKuwo}
          </Sticker>
          <Sticker
            as="span"
            color="pink"
            rotateDeg={0.5}
            style={platformStickerStyle}
            title={t.search.platformMiguDesc}
          >
            {t.search.platformMigu}
          </Sticker>
          <Sticker as="span" color="green" rotateDeg={-0.5} style={internationalStickerStyle} title={t.search.internationalPlaylistDesc}>{t.search.platformSpotify}</Sticker>
          <Sticker as="span" color="red" rotateDeg={0.5} style={internationalStickerStyle} title={t.search.internationalPlaylistDesc}>{t.search.platformAppleMusic}</Sticker>
          <Sticker as="span" color="red" rotateDeg={-0.5} style={internationalStickerStyle} title={t.search.internationalPlaylistDesc}>{t.search.platformYouTubeMusic}</Sticker>
          {/* Kugou: single unified sticker showing login state — placed last */}
          <Sticker
            type="button"
            color={getPlatformConfig('kugou').color}
            rotateDeg={1}
            onClick={() => {
              setHasOpenedKugouModal(true);
              setIsKugouModalOpen(true);
            }}
            style={{
              ...platformStickerStyle,
              cursor: 'pointer',
            }}
            title={hasKugou ? t.search.kugouLoggedInBadge : t.search.platformKugouDesc}
          >
            {hasKugou ? t.search.kugouLoggedIn : t.search.kugouNotLoggedIn}
          </Sticker>
        </div>

        {/* Loading Feedback */}
        {isLoading && <LoadingNote />}

        {/* Error Feedback */}
        {error && !isLoading && (
          <ParseErrorAlert
            error={error}
            onRetry={onRetry}
            retryCount={retryCount}
            onRetryCountIncrement={() => setRetryCount((prev) => prev + 1)}
            onLookupUser={onLookupUser}
            onOpenKugouAuth={() => {
              setHasOpenedKugouModal(true);
              setIsKugouModalOpen(true);
            }}
            onFeedback={onFeedback}
            feedbackSubmitted={feedbackSubmitted}
          />
        )}

        {/* Quick Samples Section */}
        <SamplePresetsGrid onSelectSample={onSelectSample} />
      </StickyNote>
      {(isKugouModalOpen || hasOpenedKugouModal) && (
        <Suspense fallback={isKugouModalOpen ? <ModalShellFallback maxWidth="480px" /> : null}>
          <LazyKugouAuthModal
            isOpen={isKugouModalOpen}
            onClose={() => {
              setIsKugouModalOpen(false);
              clearKugouLoginFromUrl();
            }}
            onSuccess={() => {
              if (inputUrl && inputUrl.trim()) {
                onParse();
              }
            }}
          />
        </Suspense>
      )}
    </section>
  );
};
