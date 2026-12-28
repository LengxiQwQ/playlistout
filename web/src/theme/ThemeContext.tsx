import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import type { ThemeMode, ResolvedTheme, PaletteTone, ThemeContextValue } from './types';

export const THEME_STORAGE_KEY = 'playlistout-theme';
export const PALETTE_STORAGE_KEY = 'playlistout-palette';

function getSystemTheme(): ResolvedTheme {
  if (typeof window === 'undefined' || !window.matchMedia) {
    return 'light';
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function getInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') {
    return 'auto';
  }
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light' || saved === 'auto') {
      return saved;
    }
  } catch {
    // Ignore localStorage errors
  }
  return 'auto';
}

const VALID_PALETTES: readonly PaletteTone[] = ['macaron', 'cream', 'matcha', 'dusk', 'ocean'];

function getInitialPalette(): PaletteTone {
  if (typeof window === 'undefined') {
    return 'macaron';
  }
  try {
    const saved = localStorage.getItem(PALETTE_STORAGE_KEY);
    if (saved && (VALID_PALETTES as readonly string[]).includes(saved)) {
      return saved as PaletteTone;
    }
  } catch {
    // Ignore localStorage errors
  }
  return 'macaron';
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export const ThemeProvider: React.FC<{
  children: React.ReactNode;
  defaultTheme?: ThemeMode;
  defaultPalette?: PaletteTone;
}> = ({ children, defaultTheme, defaultPalette }) => {
  const [theme, setThemeState] = useState<ThemeMode>(() => defaultTheme || getInitialTheme());
  const [palette, setPaletteState] = useState<PaletteTone>(() => defaultPalette || getInitialPalette());
  const [systemTheme, setSystemTheme] = useState<ResolvedTheme>(() => getSystemTheme());
  const hasMountedRef = useRef(false);

  // Listen to system preference changes
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (e?: MediaQueryListEvent) => {
      const matches = e && typeof e.matches === 'boolean'
        ? e.matches
        : (window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)').matches : false);
      setSystemTheme(matches ? 'dark' : 'light');
    };

    type LegacyMediaQueryList = MediaQueryList & {
      addListener?: (listener: (ev: MediaQueryListEvent) => void) => void;
      removeListener?: (listener: (ev: MediaQueryListEvent) => void) => void;
    };
    const legacyMediaQuery = mediaQuery as LegacyMediaQueryList;

    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', handleChange);
      return () => mediaQuery.removeEventListener('change', handleChange);
    } else if (typeof legacyMediaQuery.addListener === 'function') {
      legacyMediaQuery.addListener(handleChange);
      return () => legacyMediaQuery.removeListener?.(handleChange);
    }
  }, []);

  const resolvedTheme: ResolvedTheme = useMemo(() => {
    if (theme === 'auto') {
      return systemTheme;
    }
    return theme;
  }, [theme, systemTheme]);

  // Synchronize DOM attributes and meta theme-color
  useEffect(() => {
    if (typeof document === 'undefined') return;

    const root = document.documentElement;
    const isSwitch = hasMountedRef.current;
    hasMountedRef.current = true;

    let raf1: number | null = null;
    let raf2: number | null = null;

    if (isSwitch) {
      root.classList.add('theme-switching');
    }

    root.dataset.theme = resolvedTheme;
    root.dataset.themeMode = theme;
    root.dataset.palette = palette;
    root.style.colorScheme = resolvedTheme;

    // Synchronize browser header color with active palette's computed --bg-page
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    const computed = getComputedStyle(root);
    const metaColor =
      computed.getPropertyValue('--bg-page').trim() ||
      computed
        .getPropertyValue(resolvedTheme === 'dark' ? '--theme-meta-dark' : '--theme-meta-light')
        .trim();
    if (metaTheme && metaColor) {
      metaTheme.setAttribute('content', metaColor);
    }

    if (isSwitch) {
      if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
        raf1 = window.requestAnimationFrame(() => {
          raf2 = window.requestAnimationFrame(() => {
            root.classList.remove('theme-switching');
          });
        });
      } else {
        root.classList.remove('theme-switching');
      }
    }

    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
      localStorage.setItem(PALETTE_STORAGE_KEY, palette);
    } catch {
      // Ignore storage errors in restricted environments
    }

    return () => {
      if (raf1 !== null && typeof window !== 'undefined') window.cancelAnimationFrame(raf1);
      if (raf2 !== null && typeof window !== 'undefined') window.cancelAnimationFrame(raf2);
      root.classList.remove('theme-switching');
    };
  }, [theme, resolvedTheme, palette]);

  const setTheme = useCallback((mode: ThemeMode) => {
    setThemeState(mode);
  }, []);

  const setPalette = useCallback((tone: PaletteTone) => {
    setPaletteState(tone);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      if (prev === 'auto') return 'dark';
      if (prev === 'dark') return 'light';
      return 'auto';
    });
  }, []);

  const value = useMemo(
    () => ({
      theme,
      resolvedTheme,
      palette,
      setTheme,
      setPalette,
      toggleTheme,
    }),
    [theme, resolvedTheme, palette, setTheme, setPalette, toggleTheme],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) {
    // Graceful fallback if used outside of provider (e.g. isolated test)
    return {
      theme: 'auto',
      resolvedTheme: 'light',
      palette: 'macaron',
      setTheme: () => {},
      setPalette: () => {},
      toggleTheme: () => {},
    };
  }
  return context;
}
