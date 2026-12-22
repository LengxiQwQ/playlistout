export type ThemeMode = 'auto' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';
export type PaletteTone = 'macaron' | 'cream' | 'matcha' | 'dusk' | 'ocean';

export interface ThemeContextValue {
  theme: ThemeMode;
  resolvedTheme: ResolvedTheme;
  palette: PaletteTone;
  setTheme: (mode: ThemeMode) => void;
  setPalette: (tone: PaletteTone) => void;
  toggleTheme: () => void;
}
