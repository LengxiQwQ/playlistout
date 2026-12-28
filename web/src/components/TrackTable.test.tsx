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
  it('renders track list title, defaults inline view to compact mode, and exposes fullscreen preview button', () => {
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

    // Inline mobile view no longer renders a redundant "显示更多" button (fullscreen handles expanded view)
    expect(screen.queryByRole('button', { name: '显示更多' })).not.toBeInTheDocument();
    expect(screen.getByTestId('track-table-fullscreen-btn')).toBeInTheDocument();
  });

  it('defaults fullscreen preview table to expanded columns and supports mobile search drawer toggle', () => {
    render(
      <LanguageProvider defaultLanguage="zh-CN">
        <TrackTable tracks={mockTracks} />
      </LanguageProvider>
    );

    fireEvent.click(screen.getByTestId('track-table-fullscreen-btn'));
    const dialog = screen.getByTestId('track-table-fullscreen');
    const paper = dialog.querySelector('.table-fullscreen-paper');
    expect(paper).toHaveClass('is-expanded-mobile');

    const searchToggle = within(dialog).getByTestId('fullscreen-mobile-search-toggle');
    expect(searchToggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(searchToggle);
    expect(searchToggle).toHaveAttribute('aria-expanded', 'true');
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
  }, 30000);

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

  it('keeps visible row DOM nodes identical (referential equality) across fullscreen search filtering', () => {
    const threeTracks: Track[] = [
      ...mockTracks,
      {
        id: 'track-3',
        index: 3,
        title: '稻香',
        artist: '周杰伦',
        album: '魔杰座',
        durationMs: 223000,
        status: 'playable',
      },
    ];

    render(
      <LanguageProvider defaultLanguage="zh-CN">
        <TrackTable tracks={threeTracks} playlistName="引用稳定测试" />
      </LanguageProvider>,
    );

    fireEvent.click(screen.getByTestId('track-table-fullscreen-btn'));
    const dialog = screen.getByTestId('track-table-fullscreen');

    const rowBefore = within(dialog).getByText('夜曲').closest('tr');
    expect(rowBefore).not.toBeNull();

    const searchInput = within(dialog).getByPlaceholderText('搜索歌名、歌手或专辑...');
    fireEvent.change(searchInput, { target: { value: '夜曲' } });

    expect(within(dialog).queryByText('晴天')).not.toBeInTheDocument();
    const rowAfter = within(dialog).getByText('夜曲').closest('tr');
    expect(rowAfter).toBe(rowBefore);
  });

  it('virtualizes large (>100) inline and fullscreen playlists, suspends inline rows with placeholder, and restores scroll position on close', () => {
    vi.useFakeTimers();
    try {
      const largeTracks: Track[] = Array.from({ length: 1000 }, (_, idx) => ({
        id: `track-${idx + 1}`,
        index: idx + 1,
        title: `Song ${idx + 1}`,
        artist: `Artist ${idx + 1}`,
      }));

      render(
        <LanguageProvider defaultLanguage="zh-CN">
          <TrackTable tracks={largeTracks} playlistName="千首虚拟化测试" />
        </LanguageProvider>,
      );

      const inlineContainer = screen.getByTestId('track-table-container');
      const inlineScrollEl = inlineContainer.querySelector('.table-responsive') as HTMLDivElement;
      expect(inlineScrollEl).not.toBeNull();
      inlineScrollEl.scrollTop = 240;

      // Open fullscreen
      fireEvent.click(screen.getByTestId('track-table-fullscreen-btn'));

      // Inline table rows are suspended and replaced with a placeholder
      expect(within(inlineContainer).getByTestId('track-table-inline-placeholder')).toBeInTheDocument();
      expect(inlineContainer.querySelectorAll('tbody tr.song-row')).toHaveLength(0);

      // Fullscreen table virtualizes 1000 tracks down to viewport + overscan rows (<< 1000)
      const dialog = screen.getByTestId('track-table-fullscreen');
      const fullscreenRows = dialog.querySelectorAll('tbody tr.song-row');
      expect(fullscreenRows.length).toBeGreaterThan(0);
      expect(fullscreenRows.length).toBeLessThan(100);
      expect(within(dialog).getByText('Song 1')).toBeInTheDocument();
      expect(within(dialog).queryByText('Song 1000')).not.toBeInTheDocument();

      // Close fullscreen and verify inline rows & scroll position restore
      fireEvent.keyDown(document, { key: 'Escape' });
      act(() => {
        vi.advanceTimersByTime(250);
      });

      expect(screen.queryByTestId('track-table-fullscreen')).not.toBeInTheDocument();
      expect(within(inlineContainer).queryByTestId('track-table-inline-placeholder')).not.toBeInTheDocument();
      const restoredInlineRows = inlineContainer.querySelectorAll('tbody tr.song-row');
      expect(restoredInlineRows.length).toBeGreaterThan(0);
      expect(restoredInlineRows.length).toBeLessThan(100);
      expect(within(inlineContainer).queryByText('Song 1000')).not.toBeInTheDocument();
      expect(inlineScrollEl.scrollTop).toBe(240);
    } finally {
      vi.useRealTimers();
    }
  }, 30000);

  it('exposes aria-pressed on fullscreen filter pills and renders empty state when tracks is empty', () => {
    const { rerender } = render(
      <LanguageProvider defaultLanguage="zh-CN">
        <TrackTable tracks={mockTracks} />
      </LanguageProvider>,
    );

    fireEvent.click(screen.getByTestId('track-table-fullscreen-btn'));
    const dialog = screen.getByTestId('track-table-fullscreen');
    const allBtn = within(dialog).getByTestId('fullscreen-filter-all');
    const playableBtn = within(dialog).getByTestId('fullscreen-filter-playable');

    expect(allBtn).toHaveAttribute('aria-pressed', 'true');
    expect(playableBtn).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(playableBtn);
    expect(allBtn).toHaveAttribute('aria-pressed', 'false');
    expect(playableBtn).toHaveAttribute('aria-pressed', 'true');

    rerender(
      <LanguageProvider defaultLanguage="zh-CN">
        <TrackTable tracks={[]} />
      </LanguageProvider>,
    );
    expect(screen.getByTestId('track-table-empty')).toHaveTextContent('该歌单暂无歌曲');
  });

  it('does not steal focus back to exit button when opening fullscreen export menu, and traps Tab focus inside dialog', () => {
    render(
      <LanguageProvider defaultLanguage="zh-CN">
        <TrackTable tracks={mockTracks} playlistName="焦点测试歌单" />
      </LanguageProvider>,
    );

    fireEvent.click(screen.getByTestId('track-table-fullscreen-btn'));
    const dialog = screen.getByTestId('track-table-fullscreen');
    const exitBtn = within(dialog).getByTestId('track-table-exit-fullscreen');
    const exportBtn = within(dialog).getByTestId('fullscreen-export-menu-btn');

    expect(document.activeElement).toBe(exitBtn);

    // Focus export menu trigger and open popover: focus must NOT jump back to exitBtn
    exportBtn.focus();
    fireEvent.click(exportBtn);
    expect(within(dialog).getByTestId('fullscreen-export-popover')).toBeInTheDocument();
    expect(document.activeElement).not.toBe(exitBtn);

    // Pressing Escape closes only the export menu and leaves fullscreen open
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(within(dialog).queryByTestId('fullscreen-export-popover')).not.toBeInTheDocument();
    expect(screen.getByTestId('track-table-fullscreen')).toBeInTheDocument();

    // Shift+Tab from first focusable element wraps around inside fullscreen dialog
    exitBtn.focus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(exitBtn);
  });

  it('does not miscount international status=unknown tracks as playable in fullscreen stats and filters', () => {
    const mixedTracks: Track[] = [
      { id: 'u1', index: 1, title: 'Blinding Lights', artist: 'The Weeknd', status: 'unknown' },
      { id: 'u2', index: 2, title: 'Starboy', artist: 'The Weeknd', status: 'unknown' },
      { id: 'p1', index: 3, title: '晴天', artist: '周杰伦', status: 'playable' },
    ];

    render(
      <LanguageProvider defaultLanguage="zh-CN">
        <TrackTable tracks={mixedTracks} playlistName="混合国际歌单" />
      </LanguageProvider>,
    );

    fireEvent.click(screen.getByTestId('track-table-fullscreen-btn'));
    const dialog = screen.getByTestId('track-table-fullscreen');

    const playableBtn = within(dialog).getByTestId('fullscreen-filter-playable');
    const unknownBtn = within(dialog).getByTestId('fullscreen-filter-unknown');
    expect(playableBtn).toHaveTextContent('1');
    expect(unknownBtn).toHaveTextContent('2');

    // Clicking "可播" must show ONLY the playable track, NOT the unknown tracks
    fireEvent.click(playableBtn);
    expect(within(dialog).getByText('晴天')).toBeInTheDocument();
    expect(within(dialog).queryByText('Blinding Lights')).not.toBeInTheDocument();

    // Clicking "未知" shows the unknown tracks
    fireEvent.click(unknownBtn);
    expect(within(dialog).getByText('Blinding Lights')).toBeInTheDocument();
    expect(within(dialog).queryByText('晴天')).not.toBeInTheDocument();
  });
});
