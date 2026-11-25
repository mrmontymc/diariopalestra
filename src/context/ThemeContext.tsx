import React, { createContext, useContext, useState, useEffect } from 'react';

export type UiTheme = 'dark' | 'apple3d';

const STORAGE_KEY = 'irontrack_ui_theme_v1';

interface ThemeContextValue {
  uiTheme: UiTheme;
  isApple3D: boolean;
  setUiTheme: (theme: UiTheme) => void;
  toggleUiTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

const readStoredTheme = (): UiTheme => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw === 'apple3d' ? 'apple3d' : 'dark';
  } catch {
    return 'dark';
  }
};

const syncDomTheme = (theme: UiTheme) => {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.uiTheme = theme;
  if (document.body) {
    document.body.dataset.uiTheme = theme;
  }

  const themeColorMeta = document.querySelector('meta[name="theme-color"]');
  if (themeColorMeta) {
    themeColorMeta.setAttribute('content', theme === 'apple3d' ? '#edf1f7' : '#09090b');
  }

  const appleBarMeta = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
  if (appleBarMeta) {
    appleBarMeta.setAttribute('content', theme === 'apple3d' ? 'default' : 'black-translucent');
  }
};

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [uiTheme, setUiThemeState] = useState<UiTheme>(() => {
    const initial = readStoredTheme();
    syncDomTheme(initial);
    return initial;
  });

  useEffect(() => {
    syncDomTheme(uiTheme);
    try {
      localStorage.setItem(STORAGE_KEY, uiTheme);
    } catch {
      // Ignore storage write errors in restricted contexts
    }
  }, [uiTheme]);

  const setUiTheme = (next: UiTheme) => {
    setUiThemeState(next);
  };

  const toggleUiTheme = () => {
    setUiThemeState(prev => (prev === 'dark' ? 'apple3d' : 'dark'));
  };

  return (
    <ThemeContext.Provider
      value={{
        uiTheme,
        isApple3D: uiTheme === 'apple3d',
        setUiTheme,
        toggleUiTheme
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = (): ThemeContextValue => {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return ctx;
};
