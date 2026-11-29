import { describe, it, expect } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { TrackArtwork } from './TrackArtwork';
import { resolveDisplayArtworkUrl } from '../../utils/artwork';

describe('TrackArtwork Component (Phase 6)', () => {
  it('renders lazy-loaded image when valid coverUrl is provided', () => {
    render(<TrackArtwork coverUrl="https://example.com/cover.jpg" title="晴天" size={40} />);

    const img = screen.getByRole('img', { name: '晴天 cover' });
    expect(img).toBeInTheDocument();
    expect(img).toHaveAttribute('src', 'https://example.com/cover.jpg');
    expect(img).toHaveAttribute('loading', 'lazy');
    expect(img).toHaveAttribute('referrerpolicy', 'no-referrer');
  });

  it('downsizes Apple Music and Google CDN artwork for small thumbnails and falls back to original on error', () => {
    const originalApple = 'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/aa/bb/cc/600x600bb.jpg';
    expect(resolveDisplayArtworkUrl(originalApple, 38)).toBe(
      'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/aa/bb/cc/100x100bb.jpg',
    );
    expect(
      resolveDisplayArtworkUrl('https://lh3.googleusercontent.com/abc=w544-h544-l90-rj', 38),
    ).toBe('https://lh3.googleusercontent.com/abc=w120-h120-l90-rj');

    render(<TrackArtwork coverUrl={originalApple} title="Apple Track" size={38} />);
    const img = screen.getByRole('img', { name: 'Apple Track cover' });
    expect(img).toHaveAttribute(
      'src',
      'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/aa/bb/cc/100x100bb.jpg',
    );

    // First error falls back to original URL once before showing placeholder
    fireEvent.error(img);
    expect(screen.getByRole('img', { name: 'Apple Track cover' })).toHaveAttribute('src', originalApple);

    // Second error switches to vinyl placeholder
    fireEvent.error(screen.getByRole('img', { name: 'Apple Track cover' }));
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.getByText('💿')).toBeInTheDocument();
  });

  it('resets error state when coverUrl prop changes', () => {
    const { rerender } = render(
      <TrackArtwork coverUrl="https://example.com/broken.jpg" title="Track A" size={40} />,
    );
    fireEvent.error(screen.getByRole('img', { name: 'Track A cover' }));
    expect(screen.getByText('💿')).toBeInTheDocument();

    rerender(<TrackArtwork coverUrl="https://example.com/ok.jpg" title="Track B" size={40} />);
    expect(screen.getByRole('img', { name: 'Track B cover' })).toHaveAttribute(
      'src',
      'https://example.com/ok.jpg',
    );
  });

  it('renders vinyl placeholder when coverUrl is missing', () => {
    render(<TrackArtwork title="No Cover Song" size={40} />);

    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.getByText('💿')).toBeInTheDocument();
    expect(screen.getByLabelText('No Cover Song cover placeholder')).toBeInTheDocument();
  });

  it('falls back to vinyl placeholder when image triggers onError', () => {
    render(<TrackArtwork coverUrl="https://example.com/broken.jpg" title="Broken Cover Song" size={40} />);

    const img = screen.getByRole('img', { name: 'Broken Cover Song cover' });
    expect(img).toBeInTheDocument();

    // Trigger image error (e.g. 404)
    fireEvent.error(img);

    // Should gracefully switch to placeholder without crashing
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.getByText('💿')).toBeInTheDocument();
  });
});
