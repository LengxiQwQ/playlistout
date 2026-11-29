import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, within, act } from '@testing-library/react';
import { TrackTable } from './TrackTable';
import { LanguageProvider } from '../i18n';
import type { Playlist, Track } from '../api/types';

const mockTracks: Track[] = [
  {
    id: 'track-1',
    index: 1,
    title: '晴天',
    artist: '周杰伦',
    album: '叶惠美',
    durationMs: 269000,
    coverUrl: 'https://example.com/cover.jpg',
    status: 'playable',
  },
  {
    id: 'track-2',
    index: 2,
    title: '夜曲',
    artist: '周杰伦',
    album: '十一月的萧邦',
    durationMs: 226000,
    status: 'vip',
    isVip: true,
  },
];

describe('TrackTable Component (Mobile view modes)', () => {
  it('renders track list title and defaults to compact mode', () => {
    render(
      <LanguageProvider defaultLanguage="zh-CN">
        <TrackTable tracks={mockTracks} />
      </LanguageProvider>
    );

    expect(screen.getByText('歌曲列表 (2)')).toBeInTheDocument();
    const container = screen.getByTestId('track-table-container');
    expect(container).toHaveClass('is-compact-mobile');

    // Index and cover should be rendered
    expect(screen.getByText('01')).toBeInTheDocument();
    expect(screen.getByAltText('晴天 cover')).toBeInTheDocument();

    // Toggle button should display "显示更多" by default
    const toggleBtn = screen.getByRole('button', { name: '显示更多' });
    expect(toggleBtn).toBeInTheDocument();
    expect(toggleBtn).toHaveTextContent('+显示更多');
  });

  it('toggles to expanded mode on button click and back to compact mode', () => {
    render(
      <LanguageProvider defaultLanguage="zh-CN">
        <TrackTable tracks={mockTracks} />
      </LanguageProvider>
    );

    const container = screen.getByTestId('track-table-container');
    const toggleBtn = screen.getByRole('button', { name: '显示更多' });

    // Click to expand
    fireEvent.click(toggleBtn);
    expect(container).toHaveClass('is-expanded-mobile');
    expect(container).not.toHaveClass('is-compact-mobile');
    expect(screen.getByRole('button', { name: '显示更少' })).toHaveTextContent('−显示更少');

    // Click to collapse
    fireEvent.click(screen.getByRole('button', { name: '显示更少' }));
    expect(container).toHaveClass('is-compact-mobile');
    expect(container).not.toHaveClass('is-expanded-mobile');
    expect(screen.getByRole('button', { name: '显示更多' })).toHaveTextContent('+显示更多');
  });

  it('automatically pads indices and reserves width for large playlists with 3 or 4 digits', { timeout: 60000 }, () => {
    const largePlaylist: Track[] = Array.from({ length: 1000 }, (_, idx) => ({
      id: `track-${idx + 1}`,
      index: idx + 1,
      title: `Song ${idx + 1}`,
      artist: 'Artist',
    }));

    render(
      <LanguageProvider defaultLanguage="zh-CN">
        <TrackTable tracks={largePlaylist} />
      </LanguageProvider>
    );

    const container = screen.getByTestId('track-table-container');
    // 4 digits: --index-width should be 44px
    expect(container).toHaveStyle({ '--index-width': '44px' });
    // First track padded to 4 digits: '0001', 1000th track: '1000'
    expect(screen.getByText('0001')).toBeInTheDocument();
  });

  it('renders badges for original sound and video tracks', () => {
    const specialTracks: Track[] = [
      {
        id: 'track-ugc',
        index: 1,
        title: '@用户创作的原声',
        artist: '创作者',
        isOriginalSound: true,
      },
      {
        id: 'track-video',
        index: 2,
        title: '某影视剪辑片段',
        artist: '电影原声',
        statusText: '视频',
      },
    ];

    render(
      <LanguageProvider defaultLanguage="zh-CN">
        <TrackTable tracks={specialTracks} />
      </LanguageProvider>
    );

    expect(screen.getByText('视频原声')).toBeInTheDocument();
    expect(screen.getByText('视频')).toBeInTheDocument();
  });

  it('opens fullscreen preview mode, filters tracks, syncs mobile view toggle, and exits via button or Escape', () => {
    vi.useFakeTimers();
    try {
      render(
        <LanguageProvider defaultLanguage="zh-CN">
          <TrackTable tracks={mockTracks} playlistName="我最爱的华语歌单" />
        </LanguageProvider>
      );

      const openBtn = screen.getByTestId('track-table-fullscreen-btn');
      fireEvent.click(openBtn);

      const dialog = screen.getByTestId('track-table-fullscreen');
      expect(dialog).toBeInTheDocument();
      expect(dialog).toHaveAttribute('data-clarity-mask', 'true');
      expect(document.body.style.overflow).toBe('hidden');
      expect(document.body).toHaveClass('has-fullscreen-table');
      expect(within(dialog).getByText('我最爱的华语歌单')).toBeInTheDocument();
      expect(within(dialog).getByText('晴天')).toBeInTheDocument();
      expect(within(dialog).getByText('夜曲')).toBeInTheDocument();

      // Filter tracks inside fullscreen preview
      const searchInput = within(dialog).getByPlaceholderText('搜索歌名、歌手或专辑...');
      fireEvent.change(searchInput, { target: { value: '夜曲' } });
      expect(within(dialog).queryByText('晴天')).not.toBeInTheDocument();
      expect(within(dialog).getByText('夜曲')).toBeInTheDocument();
      expect(within(dialog).getByText('匹配 1 / 2 首')).toBeInTheDocument();

      // No match state
      fireEvent.change(searchInput, { target: { value: '不存在的歌曲' } });
      expect(within(dialog).getByText('没有找到匹配的歌曲 ♫')).toBeInTheDocument();

      // Close via Escape key: plays exit animation first, then unmounts
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.getByTestId('track-table-fullscreen')).toHaveClass('is-exiting');
      act(() => {
        vi.advanceTimersByTime(250);
      });
      expect(screen.queryByTestId('track-table-fullscreen')).not.toBeInTheDocument();
      expect(document.body.style.overflow).toBe('');
      expect(document.body).not.toHaveClass('has-fullscreen-table');

      // Reopen and close via exit button
      fireEvent.click(screen.getByTestId('track-table-fullscreen-btn'));
      expect(screen.getByTestId('track-table-fullscreen')).toBeInTheDocument();
      fireEvent.click(screen.getByTestId('track-table-exit-fullscreen'));
      expect(screen.getByTestId('track-table-fullscreen')).toHaveClass('is-exiting');
      act(() => {
        vi.advanceTimersByTime(250);
      });
      expect(screen.queryByTestId('track-table-fullscreen')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('supports fullscreen workbench status filters, sorting, playlist metadata, and export menu', () => {
    const richTracks: Track[] = [
      ...mockTracks,
      {
        id: 'track-3',
        index: 3,
        title: '失落沙洲',
        artist: '徐佳莹',
        album: 'LaLa 首张创作专辑',
        durationMs: 298000,
        status: 'unplayable',
        isAvailable: false,
      },
    ];
    const richPlaylist: Playlist = {
      platform: 'qqmusic',
      id: 'pl-1',
      name: '深夜循环精选',
      creator: '冷汐',
      trackCount: 3,
      tracks: richTracks,
    };

    render(
      <LanguageProvider defaultLanguage="zh-CN">
        <TrackTable tracks={richTracks} playlistName={richPlaylist.name} playlist={richPlaylist} />
      </LanguageProvider>,
    );

    fireEvent.click(screen.getByTestId('track-table-fullscreen-btn'));
    const dialog = screen.getByTestId('track-table-fullscreen');

    expect(within(dialog).getByTestId('fullscreen-total-badge')).toHaveTextContent('3 首');
    expect(within(dialog).getByText('QQ 音乐')).toBeInTheDocument();
    expect(within(dialog).getByText('by 冷汐')).toBeInTheDocument();

    // Filter to VIP only
    fireEvent.click(within(dialog).getByTestId('fullscreen-filter-vip'));
    expect(within(dialog).getByText('夜曲')).toBeInTheDocument();
    expect(within(dialog).queryByText('晴天')).not.toBeInTheDocument();
    expect(within(dialog).getByTestId('fullscreen-match-badge')).toHaveTextContent('匹配 1 / 3 首');

    // Filter to unplayable only
    fireEvent.click(within(dialog).getByTestId('fullscreen-filter-unplayable'));
    expect(within(dialog).getByText('失落沙洲')).toBeInTheDocument();
    expect(within(dialog).queryByText('夜曲')).not.toBeInTheDocument();

    // Reset to all & cycle sort
    fireEvent.click(within(dialog).getByTestId('fullscreen-filter-all'));
    const sortBtn = within(dialog).getByTestId('fullscreen-sort-btn');
    fireEvent.click(sortBtn);
    expect(sortBtn).toHaveTextContent('时长 ↓');

    // Open export menu
    fireEvent.click(within(dialog).getByTestId('fullscreen-export-menu-btn'));
    expect(within(dialog).getByTestId('fullscreen-export-popover')).toBeInTheDocument();
    expect(within(dialog).getByRole('menuitem', { name: 'Excel (.xlsx)' })).toBeInTheDocument();
  });
});
