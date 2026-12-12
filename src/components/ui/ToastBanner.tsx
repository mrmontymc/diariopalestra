import React from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

export type ToastTone = 'success' | 'error' | 'info' | 'warning';

export interface ToastItem {
  id: string;
  tone: ToastTone;
  message: string;
  title?: string;
}

const TONE_CONFIG: Record<
  ToastTone,
  {
    container: string;
    iconColor: string;
    label: string;
    role: 'status' | 'alert';
    ariaLive: 'polite' | 'assertive';
    Icon: React.ComponentType<{ className?: string }>;
  }
> = {
  success: {
    container: 'bg-zinc-900 border-emerald-500/45 text-zinc-100',
    iconColor: 'text-emerald-400',
    label: 'Conferma',
    role: 'status',
    ariaLive: 'polite',
    Icon: CheckCircle2
  },
  error: {
    container: 'bg-zinc-900 border-red-500/50 text-zinc-100',
    iconColor: 'text-red-400',
    label: 'Errore',
    role: 'alert',
    ariaLive: 'assertive',
    Icon: AlertCircle
  },
  warning: {
    container: 'bg-zinc-900 border-amber-500/50 text-zinc-100',
    iconColor: 'text-amber-400',
    label: 'Attenzione',
    role: 'alert',
    ariaLive: 'assertive',
    Icon: AlertTriangle
  },
  info: {
    container: 'bg-zinc-900 border-sky-500/45 text-zinc-100',
    iconColor: 'text-sky-400',
    label: 'Info',
    role: 'status',
    ariaLive: 'polite',
    Icon: Info
  }
};

export interface ToastBannerProps {
  toast: ToastItem;
  onDismiss: (id: string) => void;
}

export const ToastBanner: React.FC<ToastBannerProps> = ({ toast, onDismiss }) => {
  const cfg = TONE_CONFIG[toast.tone];
  const Icon = cfg.Icon;

  return (
    <div
      role={cfg.role}
      aria-live={cfg.ariaLive}
      aria-atomic="true"
      className={`pointer-events-auto w-full rounded-2xl border px-3.5 py-2.5 shadow-2xl flex items-start gap-2.5 modal-panel-enter ${cfg.container}`}
    >
      <div className={`mt-0.5 shrink-0 ${cfg.iconColor}`} aria-hidden="true">
        <Icon className="w-4 h-4" />
      </div>

      <div className="min-w-0 flex-1">
        <div className="text-[11px] font-bold uppercase tracking-wide text-zinc-300 leading-tight">
          {toast.title || cfg.label}
        </div>
        <p className="text-xs text-zinc-200 leading-snug mt-0.5 break-words">
          {toast.message}
        </p>
      </div>

      <button
        type="button"
        onClick={() => onDismiss(toast.id)}
        aria-label="Chiudi notifica"
        className="min-w-[44px] min-h-[44px] w-11 h-11 -my-1.5 -mr-2 rounded-xl text-zinc-400 hover:text-white hover:bg-zinc-800/80 flex items-center justify-center shrink-0 transition-colors"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
};

export const ToastViewport: React.FC<{
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-label="Notifiche"
      className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] sm:bottom-5 left-3 right-3 sm:left-auto sm:right-5 sm:w-full sm:max-w-sm z-[70] flex flex-col gap-2 pointer-events-none"
    >
      {toasts.map(toast => (
        <ToastBanner key={toast.id} toast={toast} onDismiss={onDismiss} />
      ))}
    </div>
  );
};
