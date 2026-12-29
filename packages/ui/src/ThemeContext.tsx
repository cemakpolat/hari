import React from 'react';
import { lightTheme, themeToCSSVars, type Theme } from './theme';
import { BASE_STYLES } from './baseStyles';

// ─────────────────────────────────────────────────────────────────────────────
// ThemeContext
//
// Usage:
//
//   import { ThemeProvider, useTheme, darkTheme } from '@hari/ui';
//
//   // Wrap your app (or any sub-tree) in a ThemeProvider:
//   <ThemeProvider theme={darkTheme}>
//     <App />
//   </ThemeProvider>
//
//   // Inside any component:
//   const { theme } = useTheme();
//   <div style={{ color: theme.colors.text }}>…</div>
//
// ThemeProvider also injects CSS custom properties (--hari-*) on the root
// wrapper element, so components can optionally use var(--hari-accent) etc.
// in their inline styles without calling useTheme().
// ─────────────────────────────────────────────────────────────────────────────

interface ThemeContextValue {
  theme: Theme;
  setTheme: (theme: Theme) => void;
}

// ponytail: reads the red channel only, and needs a #rrggbb background. Every built-in theme
// has a neutral one; use real luminance if a strongly tinted or non-hex theme is added.
function isDarkTheme(theme: Theme): boolean {
  return parseInt(theme.colors.background.slice(1, 3), 16) < 128;
}

const NO_PROVIDER: ThemeContextValue = {
  theme: lightTheme,
  setTheme: () => undefined,
};

const ThemeContext = React.createContext<ThemeContextValue>(NO_PROVIDER);

// ─────────────────────────────────────────────────────────────────────────────
// ThemeProvider
// ─────────────────────────────────────────────────────────────────────────────

interface ThemeProviderProps {
  /** Initial theme. Defaults to lightTheme. */
  theme?: Theme;
  /** Called whenever the theme changes (useful for persisting the choice). */
  onThemeChange?: (theme: Theme) => void;
  children: React.ReactNode;
}

export function ThemeProvider({ theme: initialTheme, onThemeChange, children }: ThemeProviderProps) {
  const [theme, setThemeState] = React.useState<Theme>(initialTheme ?? lightTheme);

  // Sync when the prop changes externally (controlled usage).
  React.useEffect(() => {
    if (initialTheme) setThemeState(initialTheme);
  }, [initialTheme]);

  const setTheme = React.useCallback(
    (next: Theme) => {
      setThemeState(next);
      onThemeChange?.(next);
    },
    [onThemeChange],
  );

  // Derive CSS custom properties once per theme change.
  const cssVars = React.useMemo(() => themeToCSSVars(theme), [theme]);
  const isDark = isDarkTheme(theme);

  return (
    <ThemeContext.Provider value={{ theme, setTheme }}>
      <div
        data-hari-theme={theme.id}
        style={{
          ...(cssVars as React.CSSProperties),
          // Native pickers, scrollbars and hover shading follow the theme.
          colorScheme: isDark ? 'dark' : 'light',
          ...(isDark && ({ '--hari-hover': 1.15, '--hari-active': 1.25 } as React.CSSProperties)),
          backgroundColor: theme.colors.background,
          color: theme.colors.text,
          fontFamily: theme.typography.family,
        }}
      >
        <style>{BASE_STYLES}</style>
        {children}
      </div>
    </ThemeContext.Provider>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// useTheme hook
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Access the current theme and a setter from any component inside a ThemeProvider.
 *
 * @example
 * const { theme, setTheme } = useTheme();
 * <button onClick={() => setTheme(darkTheme)}>Switch to dark</button>
 */
export function useTheme(): ThemeContextValue {
  return React.useContext(ThemeContext);
}

/** Whether to render dark: follows the active theme, or the OS setting when there is no ThemeProvider. */
export function useIsDark(): boolean {
  const context = React.useContext(ThemeContext);
  const mq = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : null;
  const [osDark, setOsDark] = React.useState(mq?.matches ?? false);
  React.useEffect(() => {
    const query = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!query) return;
    const handler = (e: MediaQueryListEvent) => setOsDark(e.matches);
    query.addEventListener('change', handler);
    return () => query.removeEventListener('change', handler);
  }, []);
  return context === NO_PROVIDER ? osDark : isDarkTheme(context.theme);
}
