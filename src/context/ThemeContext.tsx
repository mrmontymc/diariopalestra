import React, { createContext, useContext, useState, useEffect } from 'react';
import {
  STORAGE_KEYS,
  safeGetStorageItem,
  safeSetStorageItem
} from '../utils/storagePersistence';

/**
 * Union type retained solely for Backup V2 schema compatibility (`backupService.ts`).
 * At runtime IronTrack always renders the single light `apple3d` theme.
 */
export type UiTheme = 'dark' | 'apple3d';

const SINGLE_THEME = 'apple3d' as const;
const STORAGE_KEY = STORAGE_KEYS.UI_THEME;

interface ThemeContextValue {
  uiTheme: typeof SINGLE_THEME;
  isApple3D: true;
  /** Retained as a safe no-op for protected backup restore callers (`WorkoutContext`). */
  setUiTheme: (_theme: UiTheme) => void;
  themeStorageError: string | null;
  clearThemeStorageError: () => void;
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

const noopSetUiTheme = (_theme: UiTheme) => {};

const syncDomTheme = () => {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.uiTheme = SINGLE_THEME;
  if (document.body) {
    document.body.dataset.uiTheme = SINGLE_THEME;
  }

  const themeColorMeta = document.querySelector('meta[name="theme-color"]');
  if (themeColorMeta) {
    themeColorMeta.setAttribute('content', '#edf1f7');
  }

  const appleBarMeta = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
  if (appleBarMeta) {
    appleBarMeta.setAttribute('content', 'default');
  }
};

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Synchronize DOM immediately before first paint (even when localStorage is unavailable)
  useState(() => {
    syncDomTheme();
    return SINGLE_THEME;
  });
  const [themeStorageError, setThemeStorageError] = useState<string | null>(null);

  useEffect(() => {
    syncDomTheme();

    // Safely normalize any legacy 'dark' value without crashing if storage is unavailable
    const existing = safeGetStorageItem(STORAGE_KEY);
    if (!existing.ok) {
      setThemeStorageError(prev =>
        prev === existing.error.message ? prev : existing.error.message
      );
      return;
    }

    if (existing.value !== SINGLE_THEME) {
      const writeRes = safeSetStorageItem(STORAGE_KEY, SINGLE_THEME);
      if (!writeRes.ok) {
        setThemeStorageError(prev =>
          prev === writeRes.error.message ? prev : writeRes.error.message
        );
      } else {
        setThemeStorageError(prev => (prev !== null ? null : prev));
      }
      return;
    }

    setThemeStorageError(prev => (prev !== null ? null : prev));
  }, []);

  const clearThemeStorageError = () => setThemeStorageError(null);

  return (
    <ThemeContext.Provider
      value={{
        uiTheme: SINGLE_THEME,
        isApple3D: true,
        setUiTheme: noopSetUiTheme,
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
