import React, { useId } from 'react';
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { ModalShell } from './ModalShell';

export type ConfirmDialogVariant = 'danger' | 'warning' | 'primary';

export interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  description: React.ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  variant?: ConfirmDialogVariant;
  icon?: React.ReactNode;
  children?: React.ReactNode;
  onConfirm: () => void;
  onCancel: () => void;
}

const VARIANT_STYLES: Record<
  ConfirmDialogVariant,
  { iconBox: string; confirmBtn: string; defaultIcon: React.ReactNode }
> = {
  danger: {
    iconBox: 'bg-red-500/15 text-red-400',
    confirmBtn: 'bg-red-600 hover:bg-red-500 text-white shadow-lg shadow-red-500/20',
    defaultIcon: <AlertTriangle className="w-5 h-5" />
  },
  warning: {
    iconBox: 'bg-amber-500/20 text-amber-400',
    confirmBtn: 'bg-amber-500 hover:bg-amber-400 text-zinc-950 shadow-lg shadow-amber-500/20',
    defaultIcon: <AlertTriangle className="w-5 h-5" />
  },
  primary: {
    iconBox: 'bg-emerald-500/15 text-emerald-400',
    confirmBtn: 'bg-emerald-500 hover:bg-emerald-400 text-zinc-950 shadow-lg shadow-emerald-500/20',
    defaultIcon: <CheckCircle2 className="w-5 h-5" />
  }
};

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  isOpen,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Annulla',
  variant = 'danger',
  icon,
  children,
  onConfirm,
  onCancel
}) => {
  const titleId = useId();
  const descriptionId = useId();
  const style = VARIANT_STYLES[variant];

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onCancel}
      role="alertdialog"
      ariaLabelledBy={titleId}
      ariaDescribedBy={descriptionId}
      size="sm"
      placement="center"
      panelClassName="bg-zinc-900 border border-zinc-800 rounded-3xl p-5 shadow-2xl space-y-4 modal-panel-enter"
    >
      <div className="flex items-start gap-3">
        <div
          aria-hidden="true"
          className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${style.iconBox}`}
        >
          {icon || style.defaultIcon || <Info className="w-5 h-5" />}
        </div>
        <div className="min-w-0 flex-1">
          <h3 id={titleId} className="text-base font-bold text-white leading-snug">
            {title}
          </h3>
          <div id={descriptionId} className="text-xs text-zinc-400 mt-1 leading-relaxed">
            {description}
          </div>
        </div>
      </div>

      {children}

      <div className="grid grid-cols-2 gap-2.5 pt-1">
        <button
          type="button"
          onClick={onCancel}
          className="min-h-[44px] px-4 py-2.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-2xl text-xs font-bold transition-colors"
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className={`min-h-[44px] px-4 py-2.5 rounded-2xl text-xs font-bold transition-colors flex items-center justify-center gap-1.5 ${style.confirmBtn}`}
        >
          {confirmLabel}
        </button>
      </div>
    </ModalShell>
  );
};
