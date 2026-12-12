import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import {
  getModalStackIndex,
  isTopModal,
  lockBodyScroll,
  registerModal,
  unlockBodyScroll,
  unregisterModal
} from './modalStack';

export type ModalSize = 'sm' | 'md' | 'lg' | 'xl';
export type ModalPlacement = 'center' | 'bottom-sm-center' | 'bottom';

export interface ModalShellProps {
  isOpen: boolean;
  onClose: () => void;
  role?: 'dialog' | 'alertdialog';
  ariaLabelledBy?: string;
  ariaDescribedBy?: string;
  ariaLabel?: string;
  size?: ModalSize;
  placement?: ModalPlacement;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  lockScroll?: boolean;
  initialFocusRef?: React.RefObject<HTMLElement | null>;
  backdropClassName?: string;
  panelClassName?: string;
  children: React.ReactNode;
}

const SIZE_CLASSES: Record<ModalSize, string> = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-lg',
  xl: 'max-w-2xl'
};

const PLACEMENT_CLASSES: Record<ModalPlacement, string> = {
  center: 'items-center justify-center p-4',
  'bottom-sm-center': 'items-end sm:items-center justify-center p-0 sm:p-4',
  bottom: 'items-end justify-center p-0'
};

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])'
].join(', ');

function getFocusableElements(container: HTMLElement | null): HTMLElement[] {
  if (!container) return [];
  const nodes = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return nodes.filter(el => {
    if (el.getAttribute('aria-hidden') === 'true') return false;
    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
    }
    return true;
  });
}

export const ModalCloseButton: React.FC<{
  onClick: () => void;
  ariaLabel?: string;
  className?: string;
}> = ({ onClick, ariaLabel = 'Chiudi', className = '' }) => (
  <button
    type="button"
    onClick={onClick}
    aria-label={ariaLabel}
    className={`min-w-[44px] min-h-[44px] w-11 h-11 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white flex items-center justify-center shrink-0 transition-colors ${className}`}
  >
    <X className="w-4 h-4" />
  </button>
);

export const ModalShell: React.FC<ModalShellProps> = ({
  isOpen,
  onClose,
  role = 'dialog',
  ariaLabelledBy,
  ariaDescribedBy,
  ariaLabel,
  size = 'md',
  placement = 'center',
  closeOnBackdrop = true,
  closeOnEscape = true,
  lockScroll = true,
  initialFocusRef,
  backdropClassName = '',
  panelClassName = '',
  children
}) => {
  const modalId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;

    previousFocusRef.current =
      typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;

    registerModal(modalId);
    if (lockScroll) {
      lockBodyScroll();
    }

    const panel = panelRef.current;
    if (panel) {
      const target =
        initialFocusRef?.current && panel.contains(initialFocusRef.current)
          ? initialFocusRef.current
          : getFocusableElements(panel)[0] || panel;
      if (typeof target.focus === 'function') {
        target.focus({ preventScroll: true });
      }
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (!isTopModal(modalId)) return;

      if (event.key === 'Escape' && closeOnEscape) {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }

      if (event.key === 'Tab') {
        const container = panelRef.current;
        if (!container) return;
        const focusables = getFocusableElements(container);
        if (focusables.length === 0) {
          event.preventDefault();
          container.focus({ preventScroll: true });
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;

        if (event.shiftKey) {
          if (!active || active === first || !container.contains(active)) {
            event.preventDefault();
            last.focus({ preventScroll: true });
          }
        } else {
          if (!active || active === last || !container.contains(active)) {
            event.preventDefault();
            first.focus({ preventScroll: true });
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);

    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      unregisterModal(modalId);
      if (lockScroll) {
        unlockBodyScroll();
      }
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && typeof prev.focus === 'function' && document.contains(prev)) {
        prev.focus({ preventScroll: true });
      }
    };
  }, [isOpen, modalId, lockScroll, closeOnEscape, initialFocusRef]);

  if (!isOpen) return null;

  const stackIndex = getModalStackIndex(modalId);
  const zIndex = 50 + stackIndex * 10;

  return (
    <div
      style={{ zIndex }}
      className={`fixed inset-0 bg-black/80 backdrop-blur-md flex ${PLACEMENT_CLASSES[placement]} modal-backdrop-enter ${backdropClassName}`}
      onClick={e => {
        if (closeOnBackdrop && e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={panelRef}
        role={role}
        aria-modal="true"
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        aria-label={!ariaLabelledBy ? ariaLabel : undefined}
        tabIndex={-1}
        onClick={e => e.stopPropagation()}
        className={`w-full ${SIZE_CLASSES[size]} outline-none ${panelClassName}`}
      >
        {children}
      </div>
    </div>
  );
};
