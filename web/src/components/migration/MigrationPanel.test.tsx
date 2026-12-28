import { afterEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Playlist } from '../../api/types';
import { MigrationPanel } from './MigrationPanel';
import { createSoundiizMigration } from '../../services/migration/soundiiz';

vi.mock('../../services/migration/soundiiz', () => ({
  SOUNDIIZ_MAX_TRACKS: 200,
  createSoundiizMigration: vi.fn(),
}));

const playlist: Playlist = {
  platform: 'qqmusic',
  id: '123',
  name: '测试歌单',
  trackCount: 2,
  tracks: [
    { index: 1, title: 'Song 1', artist: 'Artist 1' },
    { index: 2, title: 'Song 2', artist: 'Artist 2' },
  ],
};

describe('MigrationPanel', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it('shows compact migration services instead of destination music platforms', () => {
    render(<MigrationPanel playlist={playlist} />);

    expect(screen.getByText('Soundiiz')).toBeInTheDocument();
    expect(screen.getByText('TuneMyMusic')).toBeInTheDocument();
    expect(screen.getByText('FreeYourMusic')).toBeInTheDocument();
    expect(screen.queryByText('Spotify')).not.toBeInTheDocument();
    expect(screen.queryByText('支持直传')).not.toBeInTheDocument();
    expect(screen.getAllByText(/前往迁移/)).toHaveLength(3);

    const soundiizName = screen.getByText('Soundiiz');
    const soundiizRow = soundiizName.closest('.migration-service-row');
    expect(soundiizRow).not.toBeNull();
    expect(soundiizRow?.querySelector('.migration-service-name')).toContainElement(soundiizName);
    expect(soundiizRow?.querySelector('.migration-service-actions')).toContainElement(
      screen.getByRole('button', { name: '一键迁移' }),
    );
  });

  it('sends the tracklist to Soundiiz without preselecting a destination', async () => {
    const replace = vi.fn();
    const close = vi.fn();
    const popup = {
      opener: null,
      document: {
        title: '',
        body: { textContent: '' },
      },
      closed: false,
      location: { replace },
      close,
    } as unknown as Window;

    vi.spyOn(window, 'open').mockReturnValue(popup);
    vi.mocked(createSoundiizMigration).mockResolvedValue({
      shareUrl: 'https://soundiiz.com/go/import-playlist/abc123',
      nbTracks: 2,
    });

    render(<MigrationPanel playlist={playlist} />);
    fireEvent.click(screen.getByRole('button', { name: '一键迁移' }));

    await waitFor(() => {
      expect(createSoundiizMigration).toHaveBeenCalledWith(playlist, null);
    });
    expect(replace).toHaveBeenCalledWith('https://soundiiz.com/go/import-playlist/abc123');
  });

  it('disables one-click transfer above 200 parsed tracks but keeps provider links available', () => {
    const largePlaylist: Playlist = {
      ...playlist,
      trackCount: 201,
      tracks: Array.from({ length: 201 }, (_, index) => ({
        index: index + 1,
        title: `Song ${index + 1}`,
        artist: 'Artist',
      })),
    };

    render(<MigrationPanel playlist={largePlaylist} />);

    expect(screen.getByRole('button', { name: '一键迁移' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '前往 Soundiiz 迁移' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '前往 TuneMyMusic 迁移' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '前往 FreeYourMusic 迁移' })).toBeEnabled();
    expect(screen.getByText(/超过 Soundiiz 一键迁移的 200 首限制/)).toBeInTheDocument();
  });

  it('reveals concise import guidance from the question-mark help button', () => {
    render(<MigrationPanel playlist={playlist} />);

    const help = screen.getByRole('button', { name: '查看 TuneMyMusic 使用说明' });
    fireEvent.mouseEnter(help);

    expect(
      screen.getByText(/推荐导出 M3U8 或 CSV/),
    ).toBeInTheDocument();
  });
  it('uses the system font for provider names and question-mark guidance', () => {
    render(<MigrationPanel playlist={playlist} />);

    const providerName = screen.getByText('Soundiiz');
    expect(providerName).toHaveStyle({
      fontFamily:
        'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", "Helvetica Neue", Arial, sans-serif',
    });

    const help = screen.getByRole('button', { name: '查看 Soundiiz 使用说明' });
    fireEvent.mouseEnter(help);

    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveStyle({
      fontFamily:
        'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", "Helvetica Neue", Arial, sans-serif',
    });
  });

  it('keeps HelpTooltip open on mobile focus+click tap and closes on Escape', () => {
    render(<MigrationPanel playlist={playlist} />);

    const help = screen.getByRole('button', { name: '查看 Soundiiz 使用说明' });

    // Simulate mobile tap firing focus immediately before click
    fireEvent.focus(help);
    fireEvent.click(help);
    expect(screen.getByRole('tooltip')).toBeInTheDocument();

    // Pressing Escape closes the tooltip
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

    // Pointer click opens and second click toggles closed
    fireEvent.pointerDown(help, { pointerType: 'touch' });
    fireEvent.focus(help);
    fireEvent.click(help);
    expect(screen.getByRole('tooltip')).toBeInTheDocument();

    fireEvent.click(help);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('clears errorMessage when switching to a different playlist', async () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    vi.mocked(createSoundiizMigration).mockRejectedValueOnce(new Error('Service down'));

    const { rerender } = render(<MigrationPanel playlist={playlist} />);
    fireEvent.click(screen.getByRole('button', { name: '一键迁移' }));

    expect(await screen.findByRole('alert')).toBeInTheDocument();

    rerender(
      <MigrationPanel
        playlist={{
          ...playlist,
          id: '456',
          name: '新歌单',
        }}
      />,
    );

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

});
