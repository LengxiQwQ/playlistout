import { describe, it, expect, beforeEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ThemeSwitcher } from './ThemeSwitcher';
import { ThemeProvider, PALETTE_STORAGE_KEY } from '../../theme';
import { LanguageProvider } from '../../i18n';

describe('ThemeSwitcher Component', () => {
  beforeEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset.theme;
    delete document.documentElement.dataset.palette;
  });

  it('opens dropdown menu with Auto first and 5 curated palettes', () => {
    render(
      <ThemeProvider defaultTheme="auto">
        <LanguageProvider defaultLanguage="zh-CN">
          <ThemeSwitcher />
        </LanguageProvider>
      </ThemeProvider>
    );

    const btn = screen.getByRole('button', { name: /外观与主题色：自动 · 马卡龙/i });
    expect(btn).toBeInTheDocument();
    expect(btn).toHaveTextContent('外观');
    expect(btn).toHaveAttribute('aria-expanded', 'false');

    // Open menu
    fireEvent.click(btn);
    expect(btn).toHaveAttribute('aria-expanded', 'true');
    expect(btn).toHaveTextContent('外观');

    const menu = screen.getByRole('menu');
    const items = screen.getAllByRole('menuitemradio');
    expect(items.map((el) => el.textContent)).toEqual([
      '自动',
      '浅色',
      '深色',
      '马卡龙',
      '奶油纸',
      '春茶集',
      '晚风莓',
      '海盐汽',
    ]);

    // Defaults: 自动 & 马卡龙
    expect(screen.getByRole('menuitemradio', { name: '自动' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('menuitemradio', { name: '马卡龙' })).toHaveAttribute('aria-checked', 'true');
    expect(menu.textContent).not.toContain('老版');
    expect(menu.textContent).not.toContain('新版');
    expect(menu.textContent).not.toContain('深一点');
    expect(menu.textContent).not.toContain('淡一点');

    // Switch theme mode
    const darkItem = screen.getByRole('menuitemradio', { name: '深色' });
    fireEvent.click(darkItem);
    expect(btn).toHaveAttribute('aria-label', expect.stringContaining('深色'));
    expect(darkItem).toHaveAttribute('aria-checked', 'true');

    // Switch palette
    const matchaItem = screen.getByRole('menuitemradio', { name: '春茶集' });
    fireEvent.click(matchaItem);
    expect(matchaItem).toHaveAttribute('aria-checked', 'true');
    expect(btn).toHaveAttribute('aria-label', expect.stringContaining('春茶集'));
    expect(document.documentElement.dataset.palette).toBe('matcha');
    expect(localStorage.getItem(PALETTE_STORAGE_KEY)).toBe('matcha');

    // Escape closes menu
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('closes menu when clicking outside', () => {
    render(
      <ThemeProvider defaultTheme="auto">
        <LanguageProvider defaultLanguage="zh-CN">
          <div>
            <div data-testid="outside">outside</div>
            <ThemeSwitcher />
          </div>
        </LanguageProvider>
      </ThemeProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: /外观与主题色：自动 · 马卡龙/i }));
    expect(screen.getByRole('menu')).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByTestId('outside'));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('renders theme switcher and menu in English', () => {
    render(
      <ThemeProvider defaultTheme="auto">
        <LanguageProvider defaultLanguage="en-US">
          <ThemeSwitcher />
        </LanguageProvider>
      </ThemeProvider>
    );

    const btn = screen.getByRole('button', { name: /Appearance & color tone: Auto · Macaron/i });
    expect(btn).toBeInTheDocument();
    expect(btn).toHaveTextContent('Theme');

    fireEvent.click(btn);
    expect(screen.getAllByRole('menuitemradio').map((el) => el.textContent)).toEqual([
      'Auto',
      'Light',
      'Dark',
      'Macaron',
      'Cream',
      'Matcha',
      'Berry Dusk',
      'Sea Salt',
    ]);
  });

  it('supports ArrowDown, ArrowUp, Home, and End keyboard navigation inside menu', () => {
    render(
      <ThemeProvider defaultTheme="auto">
        <LanguageProvider defaultLanguage="zh-CN">
          <ThemeSwitcher />
        </LanguageProvider>
      </ThemeProvider>
    );

    const btn = screen.getByRole('button', { name: /外观与主题色：自动 · 马卡龙/i });
    fireEvent.click(btn);

    const menu = screen.getByRole('menu');
    const items = screen.getAllByRole('menuitemradio');

    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items[0]);

    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items[1]);

    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(items[0]);

    fireEvent.keyDown(menu, { key: 'End' });
    expect(document.activeElement).toBe(items[items.length - 1]);

    fireEvent.keyDown(menu, { key: 'Home' });
    expect(document.activeElement).toBe(items[0]);
  });
});
