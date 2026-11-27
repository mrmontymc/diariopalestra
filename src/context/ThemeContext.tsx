import React, { createContext, useContext, useState, useEffect } from 'react';
import {
  STORAGE_KEYS,
  safeGetStorageItem,
  safeSetStorageItem
} from '../utils/storagePersistence';

export type UiTheme = 'dark' | 'apple3d';

const STORAGE_KEY = STORAGE_KEYS.UI_THEME;

interface ThemeContextValue {
  uiTheme: UiTheme;
  isApple3D: boolean;
  setUiTheme: (theme: UiTheme) => void;
  toggleUiTheme: () => void;
  themeStorageError: string | null;
  clearThemeStorageError: () => void;
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

const readStoredTheme = (): UiTheme => {
  const res = safeGetStorageItem(STORAGE_KEY);
  if (!res.ok) return 'dark';
  return res.value === 'apple3d' ? 'apple3d' : 'dark';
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
  const [themeStorageError, setThemeStorageError] = useState<string | null>(null);

  useEffect(() => {
    syncDomTheme(uiTheme);
    const res = safeSetStorageItem(STORAGE_KEY, uiTheme);
    if (!res.ok) {
      setThemeStorageError(prev => (prev === res.error.message ? prev : res.error.message));
    } else {
      setThemeStorageError(prev => (prev !== null ? null : prev));
    }
  }, [uiTheme]);

  const setUiTheme = (next: UiTheme) => {
    setUiThemeState(next);
  };

  const toggleUiTheme = () => {
    setUiThemeState(prev => (prev === 'dark' ? 'apple3d' : 'dark'));
  };

  const clearThemeStorageError = () => setThemeStorageError(null);

  return (
    <ThemeContext.Provider
      value={{
        uiTheme,
        isApple3D: uiTheme === 'apple3d',
        setUiTheme,
        toggleUiTheme,
        themeStorageError,
        clearThemeStorageError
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

export const useOptionalTheme = (): ThemeContextValue | undefined => {
  return useContext(ThemeContext);
};
