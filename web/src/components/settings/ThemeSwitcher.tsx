import React, { useState, useRef, useEffect } from 'react';
import { useTheme } from '../../theme';
import type { ThemeMode, PaletteTone } from '../../theme';
import { useTranslation } from '../../i18n';
import { Sticker } from '../ui/Sticker';

const ThemeIcon: React.FC<{ mode: ThemeMode; size?: number }> = ({ mode, size = 16 }) => {
  if (mode === 'light') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
      </svg>
    );
  }
  if (mode === 'dark') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 3v18" />
      <path d="M12 8l4-4M12 13l6-6M12 18l5-5" />
    </svg>
  );
};

const PaletteIcon: React.FC<{ size?: number }> = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z" />
    <circle cx="13.5" cy="6.5" r=".5" fill="currentColor" />
    <circle cx="17.5" cy="10.5" r=".5" fill="currentColor" />
    <circle cx="6.5" cy="12.5" r=".5" fill="currentColor" />
    <circle cx="8.5" cy="7.5" r=".5" fill="currentColor" />
  </svg>
);

const ChevronDownIcon: React.FC<{ open: boolean }> = ({ open }) => (
  <svg
    className={`theme-trigger-chevron${open ? ' is-open' : ''}`}
    width={13}
    height={13}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.4"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="m6 9 6 6 6-6" />
  </svg>
);

const CheckIcon: React.FC = () => (
  <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M20 6 9 17l-5-5" />
  </svg>
);

export const ThemeSwitcher: React.FC = () => {
  const { theme, palette, setTheme, setPalette } = useTheme();
  const { language } = useTranslation();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const isZh = language === 'zh-CN';

  const modeLabels: Record<ThemeMode, string> = {
    auto: isZh ? '自动' : 'Auto',
    light: isZh ? '浅色' : 'Light',
    dark: isZh ? '深色' : 'Dark',
  };

  const paletteLabels: Record<PaletteTone, string> = {
    macaron: isZh ? '马卡龙' : 'Macaron',
    cream: isZh ? '奶油纸' : 'Cream',
    matcha: isZh ? '春茶集' : 'Matcha',
    dusk: isZh ? '晚风莓' : 'Berry Dusk',
    ocean: isZh ? '海盐汽' : 'Sea Salt',
  };

  const modeOptions: ThemeMode[] = ['auto', 'light', 'dark'];
  const paletteOptions: PaletteTone[] = ['macaron', 'cream', 'matcha', 'dusk', 'ocean'];

  const triggerLabel = isZh ? '外观' : 'Theme';

  const ariaLabel = isZh
    ? `外观与主题色：${modeLabels[theme]} · ${paletteLabels[palette]}，点击打开菜单`
    : `Appearance & color tone: ${modeLabels[theme]} · ${paletteLabels[palette]}, click to open menu`;

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: PointerEvent | MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        rootRef.current?.querySelector<HTMLButtonElement>('button.header-theme-btn')?.focus();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const handleMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End'];
    if (!keys.includes(e.key)) return;
    const items = menuRef.current
      ? Array.from(menuRef.current.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'))
      : [];
    if (items.length === 0) return;

    e.preventDefault();
    const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
    let nextIndex = 0;
    if (e.key === 'ArrowDown') {
      nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % items.length;
    } else if (e.key === 'ArrowUp') {
      nextIndex = currentIndex <= 0 ? items.length - 1 : currentIndex - 1;
    } else if (e.key === 'Home') {
      nextIndex = 0;
    } else if (e.key === 'End') {
      nextIndex = items.length - 1;
    }
    items[nextIndex]?.focus();
  };

  return (
    <div ref={rootRef} className="theme-switcher">
      <Sticker
        type="button"
        color="yellow"
        rotateDeg={1}
        onClick={() => setOpen((prev) => !prev)}
        className="header-theme-btn"
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        title={ariaLabel}
        style={{
          padding: '0.42rem 0.85rem',
          fontSize: '1.05rem',
          fontFamily: 'var(--font-handwriting, cursive)',
          fontWeight: 700,
          display: 'inline-flex',
          alignItems: 'center',
          gap: '5px',
          cursor: 'pointer',
          lineHeight: 1.2,
        }}
      >
        <PaletteIcon />
        <span className="header-theme-label" style={{ color: 'var(--text)' }}>
          {triggerLabel}
        </span>
        <ChevronDownIcon open={open} />
      </Sticker>

      {open && (
        <div
          ref={menuRef}
          className="theme-menu"
          role="menu"
          aria-label={isZh ? '外观与主题色设置' : 'Appearance and color tone'}
          onKeyDown={handleMenuKeyDown}
        >
          <div className="theme-menu-section" role="group" aria-label={isZh ? '外观' : 'Appearance'}>
            <div className="theme-menu-heading">{isZh ? '外观' : 'Appearance'}</div>
            {modeOptions.map((mode) => {
              const active = theme === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  className={`theme-menu-item${active ? ' is-active' : ''}`}
                  onClick={() => setTheme(mode)}
                >
                  <span className="theme-menu-item-main">
                    <ThemeIcon mode={mode} size={15} />
                    <span>{modeLabels[mode]}</span>
                  </span>
                  <span className="theme-menu-check" aria-hidden="true">
                    {active ? <CheckIcon /> : null}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="theme-menu-divider" role="separator" />

          <div className="theme-menu-section" role="group" aria-label={isZh ? '主题色' : 'Color tone'}>
            <div className="theme-menu-heading">{isZh ? '主题色' : 'Color tone'}</div>
            {paletteOptions.map((tone) => {
              const active = palette === tone;
              return (
                <button
                  key={tone}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  className={`theme-menu-item${active ? ' is-active' : ''}`}
                  onClick={() => setPalette(tone)}
                >
                  <span className="theme-menu-item-main">
                    <span className={`theme-swatches is-${tone}`} aria-hidden="true">
                      <span className="theme-swatch theme-swatch-1" />
                      <span className="theme-swatch theme-swatch-2" />
                      <span className="theme-swatch theme-swatch-3" />
                    </span>
                    <span>{paletteLabels[tone]}</span>
                  </span>
                  <span className="theme-menu-check" aria-hidden="true">
                    {active ? <CheckIcon /> : null}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
