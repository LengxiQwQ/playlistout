import React, { useEffect, useMemo, useRef, useState } from 'react';
import { buildArtworkCandidates } from '../../utils/artwork';

export interface TrackArtworkProps {
  coverUrl?: string;
  title: string;
  size?: number;
  scrollRoot?: Element | null;
  deferLoad?: boolean;
}

const MAX_LOADED_CACHE = 2000;
const loadedSrcCache = new Set<string>();

function rememberLoadedSrc(src?: string): void {
  if (!src) return;
  if (loadedSrcCache.size >= MAX_LOADED_CACHE) {
    const first = loadedSrcCache.values().next().value;
    if (first) loadedSrcCache.delete(first);
  }
  loadedSrcCache.add(src);
}

export const TrackArtwork: React.FC<TrackArtworkProps> = ({
  coverUrl,
  title,
  size = 40,
  scrollRoot,
  deferLoad = false,
}) => {
  const candidates = useMemo(() => buildArtworkCandidates(coverUrl, size), [coverUrl, size]);
  const [attemptIndex, setAttemptIndex] = useState(0);
  const currentSrc = candidates[attemptIndex];
  const [isLoaded, setIsLoaded] = useState(() => Boolean(currentSrc && loadedSrcCache.has(currentSrc)));

  const canObserve = deferLoad && typeof IntersectionObserver !== 'undefined';
  const [isInView, setIsInView] = useState(() => !canObserve);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setAttemptIndex(0);
    const firstSrc = candidates[0];
    setIsLoaded(Boolean(firstSrc && loadedSrcCache.has(firstSrc)));
  }, [coverUrl, candidates]);

  useEffect(() => {
    if (!canObserve) {
      setIsInView(true);
      return;
    }
    if (isInView) return;
    const node = containerRef.current;
    if (!node) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setIsInView(true);
          observer.disconnect();
        }
      },
      {
        root: scrollRoot ?? null,
        rootMargin: '240px 0px',
      },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [canObserve, isInView, scrollRoot]);

  const showPlaceholder = !coverUrl || candidates.length === 0 || attemptIndex >= candidates.length;

  if (showPlaceholder) {
    return (
      <div
        className="track-artwork-placeholder track-artwork-thumb"
        aria-label={title ? `${title} cover placeholder` : 'Album artwork placeholder'}
        style={{
          width: `${size}px`,
          height: `${size}px`,
          minWidth: `${size}px`,
          borderRadius: '4px',
          border: '1.5px solid var(--line-ink)',
          backgroundColor: 'var(--bg-sunken)',
          display: 'grid',
          placeItems: 'center',
          fontSize: `${Math.round(size * 0.45)}px`,
          color: 'var(--text-muted)',
          userSelect: 'none',
          boxShadow: '1.5px 1.5px 0 var(--shadow-color)',
        }}
      >
        <span aria-hidden="true">💿</span>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="track-artwork-thumb"
      style={{
        position: 'relative',
        width: `${size}px`,
        height: `${size}px`,
        minWidth: `${size}px`,
        borderRadius: '4px',
        border: '1.5px solid var(--line-ink)',
        backgroundColor: 'var(--bg-sunken)',
        boxShadow: '1.5px 1.5px 0 var(--shadow-color)',
        overflow: 'hidden',
      }}
    >
      {!isLoaded && (
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            display: 'grid',
            placeItems: 'center',
            fontSize: `${Math.round(size * 0.4)}px`,
            color: 'var(--text-faint)',
            opacity: 0.65,
            userSelect: 'none',
          }}
        >
          ♫
        </span>
      )}
      {isInView && currentSrc ? (
        <img
          src={currentSrc}
          alt={title ? `${title} cover` : 'Album artwork'}
          width={size}
          height={size}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={() => {
            rememberLoadedSrc(currentSrc);
            setIsLoaded(true);
          }}
          onError={() => {
            setIsLoaded(false);
            setAttemptIndex((prev) => prev + 1);
          }}
          style={{
            position: 'relative',
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            display: 'block',
          }}
        />
      ) : null}
    </div>
  );
};
