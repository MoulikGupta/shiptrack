import { createContext, useContext, useEffect, useState } from 'react';

const STORAGE_KEY = 'shiptrack.theme';
export const THEMES = Object.freeze({ LIGHT: 'light', DARK: 'dark' });

const ThemeContext = createContext(null);

// Stored choice first, else the operating system preference (IMPLEMENTATION.md E-06).
function getInitialTheme() {
  const stored = localStorage.getItem(STORAGE_KEY);
  if (stored === THEMES.LIGHT || stored === THEMES.DARK) {
    return stored;
  }
  const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  return prefersDark ? THEMES.DARK : THEMES.LIGHT;
}

export function ThemeProvider({ children }) {
  const [theme, setTheme] = useState(getInitialTheme);

  // Tokens switch through <html data-theme="...">; the choice survives reloads.
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem(STORAGE_KEY, theme);
  }, [theme]);

  const toggleTheme = () => setTheme((current) => (current === THEMES.DARK ? THEMES.LIGHT : THEMES.DARK));

  return <ThemeContext.Provider value={{ theme, toggleTheme }}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used inside <ThemeProvider>');
  }
  return context;
}
