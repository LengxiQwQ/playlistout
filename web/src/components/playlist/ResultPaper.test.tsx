import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../i18n';
import { ResultPaper } from './ResultPaper';

afterEach(() => localStorage.removeItem('playlistout.appleNames'));

it('shares the Apple Music name preference between the list and fullscreen preview', async () => {
  const playlist = {
    platform: 'applemusic',
    id: 'test',
    name: 'FICTION',
    trackCount: 1,
    tracks: [{
      index: 1,
      title: '打上花火',
      artist: '米津玄師',
      album: '花火',
      appleStorefront: { title: 'Uchiagehanabi', artist: 'Kenshi Yonezu', album: 'Hanabi' },
    }],
  };
  const view = (
    <LanguageProvider defaultLanguage="zh-CN">
      <ResultPaper playlist={playlist} onReset={vi.fn()} />
    </LanguageProvider>
  );
  const { unmount } = render(view);
  const list = within(screen.getByTestId('track-table-container'));
  const toggle = list.getByRole('checkbox', { name: '优先使用原名' });
  expect(toggle).toBeChecked();
  expect(screen.queryByText(/查看名称差异/)).not.toBeInTheDocument();
  fireEvent.click(toggle);
  fireEvent.click(list.getByTestId('track-table-fullscreen-btn'));

  const dialog = within(screen.getByTestId('track-table-fullscreen'));
  const fullscreenToggle = dialog.getByRole('checkbox', { name: '优先使用原名' });
  expect(fullscreenToggle).not.toBeChecked();
  expect(dialog.getByText('Uchiagehanabi')).toBeInTheDocument();
  expect(dialog.getByText('Kenshi Yonezu')).toBeInTheDocument();
  expect(dialog.getByText('Hanabi')).toBeInTheDocument();

  fireEvent.click(fullscreenToggle);
  expect(dialog.getByText('打上花火')).toBeInTheDocument();
  fireEvent.click(dialog.getByTestId('track-table-exit-fullscreen'));
  expect(await list.findByText('打上花火')).toBeInTheDocument();
  expect(toggle).toBeChecked();

  fireEvent.click(toggle);
  unmount();
  render(view);
  expect(screen.getByRole('checkbox', { name: '优先使用原名' })).not.toBeChecked();
  expect(screen.getByText('Uchiagehanabi')).toBeInTheDocument();
});
