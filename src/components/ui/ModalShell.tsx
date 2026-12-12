import React, { useId, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import {
  getModalStackSnapshot,
  isTopModal,
  lockBodyScroll,
  registerModal,
  setModalBackdropElement,
  subscribeModalStack,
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
  'area[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'audio[controls]',
  'video[controls]',
  '[contenteditable]:not([contenteditable="false"])',
  'details > summary:first-of-type',
  '[tabindex]:not([tabindex="-1"])'
].join(', ');

function isElementFocusable(el: HTMLElement, container: HTMLElement): boolean {
  if (
    (el as HTMLButtonElement | HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement)
      .disabled
  ) {
    return false;
  }

  const disabledFieldset = el.closest('fieldset[disabled]');
  if (disabledFieldset) {
    const firstLegend = disabledFieldset.querySelector('legend');
    if (!firstLegend || !firstLegend.contains(el)) {
      return false;
    }
  }

  const tabindexAttr = el.getAttribute('tabindex');
  if (tabindexAttr !== null) {
    const parsed = Number.parseInt(tabindexAttr, 10);
    if (!Number.isNaN(parsed) && parsed < 0) {
      return false;
    }
  }

  let current: HTMLElement | null = el;
  while (current) {
    if (current.hidden) return false;
    if (
      current.hasAttribute('inert') ||
      (current as HTMLElement & { inert?: boolean }).inert === true
    ) {
      return false;
    }
    if (current.getAttribute('aria-hidden') === 'true') return false;
    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
      const style = window.getComputedStyle(current);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
    }
    if (current === container) break;
    current = current.parentElement;
  }

  return true;
}

function getFocusableElements(container: HTMLElement | null): HTMLElement[] {
  if (!container) return [];
  const nodes = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return nodes.filter(el => isElementFocusable(el, container));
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
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const stack = useSyncExternalStore(
    subscribeModalStack,
    getModalStackSnapshot,
    getModalStackSnapshot
  );

  useLayoutEffect(() => {
    if (!isOpen) return;

    previousFocusRef.current =
      typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;

    registerModal(modalId, backdropRef.current);
    setModalBackdropElement(modalId, backdropRef.current);

    if (lockScroll) {
      lockBodyScroll();
    }

    const panel = panelRef.current;
    if (panel) {
      const requestedTarget = initialFocusRef?.current;
      const target =
        requestedTarget &&
        panel.contains(requestedTarget) &&
        isElementFocusable(requestedTarget, panel)
          ? requestedTarget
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
        if (focusables.length === 1) {
          event.preventDefault();
          first.focus({ preventScroll: true });
          return;
        }

        const active = document.activeElement as HTMLElement | null;
        const activeIndex = active ? focusables.indexOf(active) : -1;

        if (activeIndex === -1) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus({ preventScroll: true });
          return;
        }

        if (event.shiftKey && activeIndex === 0) {
          event.preventDefault();
          last.focus({ preventScroll: true });
        } else if (!event.shiftKey && activeIndex === focusables.length - 1) {
          event.preventDefault();
          first.focus({ preventScroll: true });
        }
      }
    };

    const handleFocusIn = (event: FocusEvent) => {
      if (!isTopModal(modalId)) return;
      const container = panelRef.current;
      if (!container) return;
      const target = event.target as HTMLElement | null;
      if (!target || !container.contains(target)) {
        const focusables = getFocusableElements(container);
        const fallback = focusables[0] || container;
        if (typeof fallback.focus === 'function') {
          fallback.focus({ preventScroll: true });
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('focusin', handleFocusIn, true);

    return () => {
      document.removeEventListener('focusin', handleFocusIn, true);
      window.removeEventListener('keydown', handleKeyDown, true);
      unregisterModal(modalId);
      if (lockScroll) {
        unlockBodyScroll();
      }
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (
        prev &&
        typeof prev.focus === 'function' &&
        document.contains(prev) &&
        !prev.closest('[inert]')
      ) {
        prev.focus({ preventScroll: true });
      }
    };
  }, [isOpen, modalId, lockScroll, closeOnEscape, initialFocusRef]);

  if (!isOpen) return null;

  const registeredIndex = stack.indexOf(modalId);
  const stackIndex = registeredIndex !== -1 ? registeredIndex : stack.length;
  const zIndex = 50 + stackIndex * 10;
  const isTop = stack.length === 0 ? true : stack[stack.length - 1] === modalId;

  const modalContent = (
    <div
      ref={backdropRef}
      data-modal-shell-id={modalId}
      data-modal-shell-backdrop="true"
      aria-hidden={!isTop ? 'true' : undefined}
      style={{ zIndex }}
      className={`fixed inset-0 bg-black/80 backdrop-blur-md flex ${PLACEMENT_CLASSES[placement]} modal-backdrop-enter ${backdropClassName}`}
      onClick={e => {
        if (closeOnBackdrop && isTop && e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={panelRef}
        role={role}
        aria-modal={isTop ? 'true' : undefined}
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

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalContent, document.body);
  }

  return modalContent;
};
