import React, { useId } from 'react';
import { ModalCloseButton, ModalShell, ModalSize } from './ModalShell';

export interface BottomSheetProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  headerActions?: React.ReactNode;
  footer?: React.ReactNode;
  size?: Extract<ModalSize, 'sm' | 'md' | 'lg'>;
  closeLabel?: string;
  closeOnBackdrop?: boolean;
  children: React.ReactNode;
}

export const BottomSheet: React.FC<BottomSheetProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  icon,
  headerActions,
  footer,
  size = 'md',
  closeLabel = 'Chiudi',
  closeOnBackdrop = true,
  children
}) => {
  const titleId = useId();
  const subtitleId = useId();

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      role="dialog"
      ariaLabelledBy={titleId}
      ariaDescribedBy={subtitle ? subtitleId : undefined}
      size={size}
      placement="bottom-sm-center"
      closeOnBackdrop={closeOnBackdrop}
      panelClassName="bg-zinc-900 border-t sm:border border-zinc-800 rounded-t-3xl sm:rounded-3xl max-h-[92dvh] flex flex-col overflow-hidden shadow-2xl sheet-panel-enter"
    >
      <div
        aria-hidden="true"
        className="sm:hidden w-10 h-1 bg-zinc-700 rounded-full mx-auto mt-2.5 shrink-0"
      />

      <div className="px-5 pt-3.5 pb-3 border-b border-zinc-800/80 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          {icon && <div className="shrink-0">{icon}</div>}
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-bold text-white truncate">
              {title}
            </h2>
            {subtitle && (
              <p id={subtitleId} className="text-[11px] text-zinc-400 truncate">
                {subtitle}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {headerActions}
          <ModalCloseButton onClick={onClose} ariaLabel={closeLabel} />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto overscroll-contain p-5">
        {children}
      </div>

      {footer && (
        <div className="p-4 border-t border-zinc-800/80 shrink-0">
          {footer}
        </div>
      )}
    </ModalShell>
  );
};
