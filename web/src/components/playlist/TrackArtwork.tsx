import React, { useEffect, useMemo, useRef, useState } from 'react';
import { buildArtworkCandidates } from '../../utils/artwork';

export interface TrackArtworkProps {
  coverUrl?: string;
  title: string;
  size?: number;
  scrollRoot?: Element | null;
  deferLoad?: boolean;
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
  const [isLoaded, setIsLoaded] = useState(false);

  const canObserve = deferLoad && typeof IntersectionObserver !== 'undefined';
  const [isInView, setIsInView] = useState(() => !canObserve);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setAttemptIndex(0);
    setIsLoaded(false);
  }, [coverUrl]);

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

  const currentSrc = candidates[attemptIndex];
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
          onLoad={() => setIsLoaded(true)}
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
            opacity: isLoaded ? 1 : 0.99,
            transition: 'opacity 180ms ease',
          }}
        />
      ) : null}
    </div>
  );
};
