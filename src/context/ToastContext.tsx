import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ToastItem, ToastTone, ToastViewport } from '../components/ui/ToastBanner';

export interface ShowToastOptions {
  tone: ToastTone;
  message: string;
  title?: string;
  durationMs?: number;
}

export interface ToastContextValue {
  showToast: (options: ShowToastOptions) => string;
  dismissToast: (id: string) => void;
  clearToasts: () => void;
}

const DEFAULT_DURATIONS: Record<ToastTone, number> = {
  success: 3600,
  info: 3600,
  warning: 4800,
  error: 5500
};

const NOOP_TOAST_CONTEXT: ToastContextValue = {
  showToast: () => '',
  dismissToast: () => {},
  clearToasts: () => {}
};

const ToastContext = createContext<ToastContextValue | null>(null);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const nextIdRef = useRef(0);

  const clearTimer = useCallback((id: string) => {
    const existing = timersRef.current.get(id);
    if (existing) {
      clearTimeout(existing);
      timersRef.current.delete(id);
    }
  }, []);

  const dismissToast = useCallback(
    (id: string) => {
      clearTimer(id);
      setToasts(prev => prev.filter(item => item.id !== id));
    },
    [clearTimer]
  );

  const clearToasts = useCallback(() => {
    timersRef.current.forEach(timer => clearTimeout(timer));
    timersRef.current.clear();
    setToasts([]);
  }, []);

  const showToast = useCallback(
    ({ tone, message, title, durationMs }: ShowToastOptions): string => {
      nextIdRef.current += 1;
      const id = `toast_${nextIdRef.current}`;
      const effectiveDuration = durationMs !== undefined ? durationMs : DEFAULT_DURATIONS[tone];

      setToasts(prev => {
        const next = [...prev, { id, tone, message, title }];
        if (next.length > 3) {
          const evicted = next.slice(0, next.length - 3);
          evicted.forEach(item => clearTimer(item.id));
          return next.slice(-3);
        }
        return next;
      });

      if (effectiveDuration > 0) {
        const timer = setTimeout(() => {
          dismissToast(id);
        }, effectiveDuration);
        timersRef.current.set(id, timer);
      }

      return id;
    },
    [clearTimer, dismissToast]
  );

  useEffect(() => {
    return () => {
      timersRef.current.forEach(timer => clearTimeout(timer));
      timersRef.current.clear();
    };
  }, []);

  return (
    <ToastContext.Provider value={{ showToast, dismissToast, clearToasts }}>
      {children}
      <ToastViewport toasts={toasts} onDismiss={dismissToast} />
    </ToastContext.Provider>
  );
};

export const useToast = (): ToastContextValue => {
  return useContext(ToastContext) ?? NOOP_TOAST_CONTEXT;
};
