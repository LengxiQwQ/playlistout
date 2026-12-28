import { describe, it, expect, vi, beforeEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Header } from './Header';
import { LanguageProvider } from '../../i18n';
import { ThemeProvider } from '../../theme';

describe('Header Component', () => {
  beforeEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset.layoutDemo;
  });

  it('renders brand title and tagline with font-handwriting in Chinese', () => {
    const handleBrandClick = vi.fn();
    render(
      <LanguageProvider defaultLanguage="zh-CN">
        <Header onBrandClick={handleBrandClick} />
      </LanguageProvider>
    );

    const title = screen.getByRole('heading', { level: 1, name: 'Playlist Out' });
    expect(title).toBeInTheDocument();
    expect(title).toHaveClass('font-marker');

    fireEvent.click(title);
    expect(handleBrandClick).toHaveBeenCalled();
  });

  it('renders brand title in English', () => {
    render(
      <LanguageProvider defaultLanguage="en-US">
        <Header />
      </LanguageProvider>
    );

    const title = screen.getByRole('heading', { level: 1, name: 'Playlist Out' });
    expect(title).toBeInTheDocument();
    expect(title).toHaveClass('font-marker');
  });

  it('renders logo link, github star button, and switchers', () => {
    render(
      <LanguageProvider defaultLanguage="en-US">
        <Header />
      </LanguageProvider>
    );

    const logoImg = screen.getByAltText('Playlist Out Logo');
    expect(logoImg).toBeInTheDocument();

    const githubLink = screen.getByRole('link', { name: /Star on GitHub/i });
    expect(githubLink).toHaveAttribute('href', 'https://github.com/LengxiQwQ/playlistout');
    expect(githubLink).not.toHaveClass('desktop-only');

    expect(screen.queryByRole('button', { name: /Pinboard Wall/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Journal Drawer|手账百宝箱/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Toggle language/i })).toBeInTheDocument();
  });

  it('renders separate desktop/mobile download links and exposes language switcher & Star directly without a drawer', () => {
    render(
      <LanguageProvider defaultLanguage="zh-CN">
        <Header />
      </LanguageProvider>
    );

    // Desktop download button: 5 characters "下载桌面版", desktop-only
    const desktopLink = screen.getByRole('link', { name: '下载桌面版' });
    expect(desktopLink).toBeInTheDocument();
    expect(desktopLink).toHaveTextContent('下载桌面版');
    expect(desktopLink).toHaveClass('header-desktop-btn');
    expect(desktopLink).toHaveClass('desktop-only');
    expect(desktopLink).toHaveAttribute('href', 'https://github.com/LengxiQwQ/playlistout/releases/latest');
    expect(desktopLink).toHaveAttribute('target', '_blank');

    // Mobile download button: 2 characters "下载", mobile-only
    const mobileLink = screen.getByRole('link', { name: '下载' });
    expect(mobileLink).toBeInTheDocument();
    expect(mobileLink).toHaveTextContent('下载');
    expect(mobileLink).toHaveClass('header-desktop-btn');
    expect(mobileLink).toHaveClass('mobile-only');
    expect(mobileLink).toHaveAttribute('href', 'https://github.com/LengxiQwQ/playlistout/releases/latest');
    expect(mobileLink).toHaveAttribute('target', '_blank');

    // GitHub Star link and Language switcher are directly accessible (no drawer)
    expect(screen.getByRole('link', { name: /Star on GitHub/i })).toBeInTheDocument();
    expect(screen.queryByTestId('mobile-settings-drawer')).not.toBeInTheDocument();

    const langBtn = screen.getByRole('button', { name: /Toggle language/i });
    fireEvent.click(langBtn);
    expect(document.documentElement.lang).toBe('en-US');
    expect(desktopLink).toHaveTextContent('Download Desktop');
    expect(mobileLink).toHaveTextContent('Download');

    fireEvent.click(langBtn);
    expect(document.documentElement.lang).toBe('zh-CN');
    expect(desktopLink).toHaveTextContent('下载桌面版');
    expect(mobileLink).toHaveTextContent('下载');
  });

  it('switches brand wordmark SVG between light and dark themes', () => {
    const { unmount } = render(
      <ThemeProvider defaultTheme="light">
        <LanguageProvider defaultLanguage="zh-CN">
          <Header />
        </LanguageProvider>
      </ThemeProvider>
    );

    const lightImg = document.querySelector('.header-brand-wordmark') as HTMLImageElement | null;
    expect(lightImg).not.toBeNull();
    expect(lightImg).toHaveAttribute('src', '/brand-wordmark-light.svg');

    unmount();

    render(
      <ThemeProvider defaultTheme="dark">
        <LanguageProvider defaultLanguage="zh-CN">
          <Header />
        </LanguageProvider>
      </ThemeProvider>
    );

    const darkImg = document.querySelector('.header-brand-wordmark') as HTMLImageElement | null;
    expect(darkImg).not.toBeNull();
    expect(darkImg).toHaveAttribute('src', '/brand-wordmark-dark.svg');
  });

  it('prevents default navigation on plain left click when onBrandClick is provided, but allows modified clicks', () => {
    const handleBrandClick = vi.fn();
    render(
      <LanguageProvider defaultLanguage="zh-CN">
        <Header onBrandClick={handleBrandClick} />
      </LanguageProvider>
    );

    const brandLink = screen.getByRole('link', { name: 'Playlist Out' });

    // Plain left click calls e.preventDefault() and onBrandClick
    const plainClickNotPrevented = fireEvent.click(brandLink, { button: 0 });
    expect(plainClickNotPrevented).toBe(false);
    expect(handleBrandClick).toHaveBeenCalledTimes(1);

    // Ctrl+click does not hijack new-tab navigation
    const ctrlClickNotPrevented = fireEvent.click(brandLink, { button: 0, ctrlKey: true });
    expect(ctrlClickNotPrevented).toBe(true);
    expect(handleBrandClick).toHaveBeenCalledTimes(1);
  });
});
