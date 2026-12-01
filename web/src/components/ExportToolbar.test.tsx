import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ExportToolbar } from './ExportToolbar';

import * as exportUtils from '../utils/export';
import * as clipboardUtils from '../utils/clipboard';
import type { Playlist } from '../api/types';

const mockPlaylist: Playlist = {
  platform: 'qqmusic',
  id: '123',
  name: '测试歌单',
  trackCount: 2,
  tracks: [
    { index: 1, title: 'Song 1', artist: 'Artist 1' },
    { index: 2, title: 'Song 2', artist: 'Artist 2' },
  ],
};

describe('ExportToolbar Component (Phase 4)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders disabled buttons when playlist is null', () => {
    render(<ExportToolbar playlist={null} />);

    const txtBtn = screen.getByRole('button', { name: 'TXT' });
    const csvBtn = screen.getByRole('button', { name: 'CSV' });
    const xlsxBtn = screen.getByRole('button', { name: 'Excel (.xlsx)' });
    const jsonBtn = screen.getByRole('button', { name: 'JSON' });
    const m3u8Btn = screen.getByRole('button', { name: 'M3U8' });
    const copyTitleBtn = screen.getByRole('button', { name: '仅歌名' });

    expect(txtBtn).toBeDisabled();
    expect(csvBtn).toBeDisabled();
    expect(xlsxBtn).toBeDisabled();
    expect(jsonBtn).toBeDisabled();
    expect(m3u8Btn).toBeDisabled();
    expect(copyTitleBtn).toBeDisabled();
  });

  it('surfaces the canonical JSON schema beside export formats', () => {
    render(<ExportToolbar playlist={mockPlaylist} />);

    expect(screen.getByText('JSON 可用于播放器、脚本与第三方工具接入。')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '查看 JSON 数据格式规范 ↗' })).toHaveAttribute(
      'href',
      'https://github.com/LengxiQwQ/playlistout/blob/main/docs/JSON-SCHEMA.md',
    );
  });

  it('toggles format selection and triggers export via export action button', async () => {
    const exportSpy = vi.spyOn(exportUtils, 'exportPlaylist').mockResolvedValue({
      filename: '测试歌单.xlsx',
    });

    render(<ExportToolbar playlist={mockPlaylist} />);

    const xlsxBtn = screen.getByRole('button', { name: 'Excel (.xlsx)' });
    expect(xlsxBtn.querySelector('.hand-drawn-checkbox svg')).toHaveAttribute(
      'stroke',
      'var(--status-normal-text)',
    );

    const exportBtn = screen.getByRole('button', { name: /导出/ });
    expect(exportBtn).not.toBeDisabled();

    fireEvent.click(exportBtn);

    await waitFor(() => {
      expect(exportSpy).toHaveBeenCalledWith(mockPlaylist, 'xlsx');
    });
    expect(await screen.findByTestId('export-toast')).toHaveTextContent('已成功导出 测试歌单.xlsx');
  });

  it('disables export button while async export is in progress to prevent double clicks', async () => {
    let resolveExport: (v: { filename: string }) => void = () => {};
    const exportSpy = vi.spyOn(exportUtils, 'exportPlaylist').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveExport = resolve;
        }),
    );

    render(<ExportToolbar playlist={mockPlaylist} />);
    const exportBtn = screen.getByRole('button', { name: /导出/ });

    fireEvent.click(exportBtn);
    expect(exportBtn).toBeDisabled();
    fireEvent.click(exportBtn);
    expect(exportSpy).toHaveBeenCalledTimes(1);

    resolveExport({ filename: '测试歌单.xlsx' });
    await waitFor(() => {
      expect(exportBtn).not.toBeDisabled();
    });
    expect(await screen.findByTestId('export-toast')).toHaveTextContent('已成功导出 测试歌单.xlsx');
  });

  it('supports multi-format selection and batch export', async () => {
    const exportSpy = vi.spyOn(exportUtils, 'exportPlaylist').mockImplementation(async (_, format) => ({
      filename: `测试歌单.${format}`,
    }));

    render(<ExportToolbar playlist={mockPlaylist} />);

    // By default xlsx is selected, click TXT to select it as well
    const txtBtn = screen.getByRole('button', { name: 'TXT' });
    fireEvent.click(txtBtn);

    const exportBtn = screen.getByRole('button', { name: /导出 \(2\)/ });
    expect(exportBtn).not.toBeDisabled();

    fireEvent.click(exportBtn);

    await waitFor(() => {
      expect(exportSpy).toHaveBeenCalledWith(mockPlaylist, 'xlsx');
    });
    await waitFor(() => {
      expect(exportSpy).toHaveBeenCalledWith(mockPlaylist, 'txt');
    });
    expect(await screen.findByTestId('export-toast')).toHaveTextContent('已成功导出 2 份文件');
  });

  it('triggers clipboard copy and displays toast feedback when clicking copy buttons', async () => {
    const copySpy = vi.spyOn(clipboardUtils, 'copyToClipboard').mockResolvedValue(true);

    render(<ExportToolbar playlist={mockPlaylist} />);

    const copyBtn = screen.getByRole('button', { name: '歌名 - 歌手' });
    expect(copyBtn).not.toBeDisabled();

    fireEvent.click(copyBtn);

    expect(copySpy).toHaveBeenCalled();
    expect(await screen.findByTestId('export-toast')).toHaveTextContent('已复制 2 首歌曲（歌名 - 歌手）到剪贴板！');
  });

  it('triggers generic JSON clipboard copy without confusing third-party clipboard guidance', async () => {
    const copySpy = vi.spyOn(clipboardUtils, 'copyToClipboard').mockResolvedValue(true);

    render(<ExportToolbar playlist={mockPlaylist} />);

    const copyJsonBtn = screen.getByRole('button', { name: '📋 复制 JSON 数据' });
    expect(copyJsonBtn).not.toBeDisabled();
    expect(
      screen.queryByText('适用于通过剪贴板导入歌单的第三方插件、播放器或工具。'),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/MusicFree 导入/)).not.toBeInTheDocument();

    fireEvent.click(copyJsonBtn);

    expect(copySpy).toHaveBeenCalled();
    expect(await screen.findByTestId('export-toast')).toHaveTextContent('已复制完整 JSON 歌单数据');
    expect(screen.getByTestId('export-toast')).not.toHaveTextContent('MusicFree');
  });
  it('uses three equally prominent export section titles and removes the legacy MusicFree copy action', () => {
    render(<ExportToolbar playlist={mockPlaylist} />);

    const exportTitle = screen.getByText('选择导出格式（可多选）：');
    const migrationTitle = screen.getByText('第三方歌单迁移 ↗');
    const clipboardTitle = screen.getByText('快捷复制到剪贴板');

    expect(exportTitle).toHaveStyle({ fontSize: '1.5rem', fontWeight: '700' });
    expect(migrationTitle).toHaveStyle({ fontSize: '1.5rem', fontWeight: '700' });
    expect(clipboardTitle).toHaveStyle({ fontSize: '1.5rem', fontWeight: '700' });

    expect(
      screen.queryByText('🎧 一键复制 MusicFree 官方插件链接'),
    ).not.toBeInTheDocument();
  });

  it('labels clipboard actions by plain-text and JSON data type', () => {
    render(<ExportToolbar playlist={mockPlaylist} />);

    expect(screen.getByText('纯文本：')).toBeInTheDocument();
    expect(screen.getByText('JSON 数据：')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '仅歌名' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '歌名 - 歌手' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '歌名 - 歌手 - 专辑' })).toBeEnabled();
    const titleOnly = screen.getByRole('button', { name: '仅歌名' });
    const titleArtist = screen.getByRole('button', { name: '歌名 - 歌手' });
    const titleArtistAlbum = screen.getByRole('button', { name: '歌名 - 歌手 - 专辑' });
    const jsonCopy = screen.getByRole('button', { name: '📋 复制 JSON 数据' });

    expect(titleOnly).toBeEnabled();
    expect(titleArtist).toBeEnabled();
    expect(titleArtistAlbum).toBeEnabled();
    expect(jsonCopy).toBeEnabled();

    expect(titleOnly).toHaveClass('clipboard-copy-button');
    expect(titleArtist).toHaveClass('clipboard-copy-button');
    expect(titleArtistAlbum).toHaveClass('clipboard-copy-button');
    expect(jsonCopy).toHaveClass('clipboard-json-copy-button');

    expect(titleOnly.closest('.clipboard-text-row')).not.toBeNull();
    expect(jsonCopy.closest('.clipboard-json-row')).not.toBeNull();
  });

  it('shows error toast with error variant and without checkmark when clipboard copy fails', async () => {
    vi.spyOn(clipboardUtils, 'copyToClipboard').mockResolvedValue(false);

    render(<ExportToolbar playlist={mockPlaylist} />);
    fireEvent.click(screen.getByRole('button', { name: '仅歌名' }));

    const toast = await screen.findByTestId('export-toast');
    expect(toast).toHaveAttribute('data-variant', 'error');
    expect(toast).not.toHaveTextContent('✓');
    expect(toast).toHaveTextContent('✕');
  });

  it('hides JSON copy action on mobile layout B and coarse pointer devices', () => {
    const originalMatchMedia = window.matchMedia;
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockImplementation((query: string) => ({
        matches: query.includes('max-width: 768px') || query.includes('pointer: coarse'),
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    );
    try {
      render(<ExportToolbar playlist={mockPlaylist} />);
      expect(screen.queryByRole('button', { name: '📋 复制 JSON 数据' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: '仅歌名' })).toBeInTheDocument();
    } finally {
      window.matchMedia = originalMatchMedia;
      delete document.documentElement.dataset.layoutDemo;
    }
  });
});
