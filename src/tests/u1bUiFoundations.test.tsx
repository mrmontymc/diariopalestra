// @vitest-environment jsdom
import React, { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { BottomSheet } from '../components/ui/BottomSheet';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { FilterChipsBar } from '../components/ui/FilterChipsBar';
import { ModalCloseButton, ModalShell } from '../components/ui/ModalShell';
import { getBodyScrollLockCount } from '../components/ui/modalStack';
import { ToastProvider, useToast } from '../context/ToastContext';
import { STORAGE_KEYS } from '../utils/storagePersistence';

const mockMatchMedia = () => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn()
    }))
  });
};

describe('U.1-B — Fondamenta UI, accessibilità, Settings e preservazione stato', () => {
  beforeEach(() => {
    mockMatchMedia();
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    Object.defineProperty(window, 'scrollY', {
      writable: true,
      configurable: true,
      value: 0
    });
    localStorage.clear();
    document.body.style.overflow = '';
    delete document.documentElement.dataset.uiTheme;
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    localStorage.clear();
  });

  describe('ModalShell', () => {
    it('gestisce apertura, chiusura via bottone ed Escape, focus trap, focus restoration e scroll lock ref-counted', () => {
      const ModalHarness: React.FC = () => {
        const [openPrimary, setOpenPrimary] = useState(false);
        const [openSecondary, setOpenSecondary] = useState(false);

        return (
          <div>
            <button type="button" onClick={() => setOpenPrimary(true)}>
              Apri Modale 1
            </button>
            <ModalShell
              isOpen={openPrimary}
              onClose={() => setOpenPrimary(false)}
              ariaLabel="Prima modale"
            >
              <div>
                <ModalCloseButton onClick={() => setOpenPrimary(false)} ariaLabel="Chiudi prima" />
                <button type="button" onClick={() => setOpenSecondary(true)}>
                  Apri Modale 2
                </button>
              </div>
            </ModalShell>
            <ModalShell
              isOpen={openSecondary}
              onClose={() => setOpenSecondary(false)}
              ariaLabel="Seconda modale"
            >
              <div>
                <ModalCloseButton onClick={() => setOpenSecondary(false)} ariaLabel="Chiudi seconda" />
                <button type="button">Azione finale</button>
              </div>
            </ModalShell>
          </div>
        );
      };

      render(<ModalHarness />);

      const trigger = screen.getByRole('button', { name: 'Apri Modale 1' });
      trigger.focus();
      expect(document.activeElement).toBe(trigger);

      fireEvent.click(trigger);

      const firstDialog = screen.getByRole('dialog', { name: 'Prima modale' });
      expect(firstDialog).toHaveAttribute('aria-modal', 'true');
      expect(document.body.style.overflow).toBe('hidden');
      expect(getBodyScrollLockCount()).toBe(1);

      const closeFirst = within(firstDialog).getByRole('button', { name: 'Chiudi prima' });
      const openSecondBtn = within(firstDialog).getByRole('button', { name: 'Apri Modale 2' });
      expect(document.activeElement).toBe(closeFirst);

      // Focus trap: Tab from last wraps to first, Shift+Tab from first wraps to last
      openSecondBtn.focus();
      fireEvent.keyDown(window, { key: 'Tab' });
      expect(document.activeElement).toBe(closeFirst);

      fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
      expect(document.activeElement).toBe(openSecondBtn);

      // Open stacked second modal: Escape must close ONLY the topmost modal
      fireEvent.click(openSecondBtn);
      const secondDialog = screen.getByRole('dialog', { name: 'Seconda modale' });
      expect(secondDialog).toBeInTheDocument();
      expect(getBodyScrollLockCount()).toBe(2);

      fireEvent.keyDown(window, { key: 'Escape' });
      expect(screen.queryByRole('dialog', { name: 'Seconda modale' })).not.toBeInTheDocument();
      expect(screen.getByRole('dialog', { name: 'Prima modale' })).toBeInTheDocument();
      expect(document.body.style.overflow).toBe('hidden');
      expect(getBodyScrollLockCount()).toBe(1);
      expect(document.activeElement).toBe(openSecondBtn);

      // Escape closes primary modal and restores focus to trigger & body overflow
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(screen.queryByRole('dialog', { name: 'Prima modale' })).not.toBeInTheDocument();
      expect(document.body.style.overflow).toBe('');
      expect(getBodyScrollLockCount()).toBe(0);
      expect(document.activeElement).toBe(trigger);
    });
  });

  describe('BottomSheet', () => {
    it('rende titolo accessibile, chiude con pulsante ed Escape e ripristina il focus', () => {
      const SheetHarness: React.FC = () => {
        const [open, setOpen] = useState(false);
        return (
          <div>
            <button type="button" onClick={() => setOpen(true)}>
              Apri Sheet
            </button>
            <BottomSheet
              isOpen={open}
              onClose={() => setOpen(false)}
              title="Scheda Dettagli"
              subtitle="Contenuto scrollabile"
            >
              <p>Riga informativa del sheet</p>
            </BottomSheet>
          </div>
        );
      };

      render(<SheetHarness />);
      const openBtn = screen.getByRole('button', { name: 'Apri Sheet' });
      openBtn.focus();
      fireEvent.click(openBtn);

      const sheetDialog = screen.getByRole('dialog', { name: 'Scheda Dettagli' });
      expect(sheetDialog).toBeInTheDocument();
      expect(screen.getByText('Riga informativa del sheet')).toBeInTheDocument();

      fireEvent.click(within(sheetDialog).getByRole('button', { name: 'Chiudi' }));
      expect(screen.queryByRole('dialog', { name: 'Scheda Dettagli' })).not.toBeInTheDocument();
      expect(document.activeElement).toBe(openBtn);
    });
  });

  describe('ConfirmDialog', () => {
    it('espone role="alertdialog" e invoca correttamente onConfirm e onCancel', () => {
      const onConfirm = vi.fn();
      const onCancel = vi.fn();

      render(
        <ConfirmDialog
          isOpen={true}
          variant="danger"
          title="Confermi eliminazione?"
          description="Questa azione non è reversibile."
          confirmLabel="Elimina tutto"
          cancelLabel="Indietro"
          onConfirm={onConfirm}
          onCancel={onCancel}
        />
      );

      const alertDialog = screen.getByRole('alertdialog', { name: 'Confermi eliminazione?' });
      expect(alertDialog).toHaveAttribute('aria-modal', 'true');

      fireEvent.click(within(alertDialog).getByRole('button', { name: 'Indietro' }));
      expect(onCancel).toHaveBeenCalledTimes(1);

      fireEvent.click(within(alertDialog).getByRole('button', { name: 'Elimina tutto' }));
      expect(onConfirm).toHaveBeenCalledTimes(1);
    });
  });

  describe('ToastBanner & ToastProvider', () => {
    it('mostra le 4 varianti, supporta dismiss manuale e auto-dismiss con fake timers', () => {
      vi.useFakeTimers();

      const ToastHarness: React.FC = () => {
        const { showToast } = useToast();
        return (
          <div>
            <button
              type="button"
              onClick={() => showToast({ tone: 'success', message: 'Operazione completata', durationMs: 2000 })}
            >
              Trigger Success
            </button>
            <button
              type="button"
              onClick={() => showToast({ tone: 'error', message: 'Errore salvataggio', durationMs: 4000 })}
            >
              Trigger Error
            </button>
            <button
              type="button"
              onClick={() => showToast({ tone: 'info', message: 'Informazione utile', durationMs: 0 })}
            >
              Trigger Info
            </button>
            <button
              type="button"
              onClick={() => showToast({ tone: 'warning', message: 'Attenzione dati', durationMs: 0 })}
            >
              Trigger Warning
            </button>
          </div>
        );
      };

      render(
        <ToastProvider>
          <ToastHarness />
        </ToastProvider>
      );

      fireEvent.click(screen.getByRole('button', { name: 'Trigger Success' }));
      const statusToast = screen.getByRole('status');
      expect(statusToast).toHaveAttribute('aria-live', 'polite');
      expect(within(statusToast).getByText('Operazione completata')).toBeInTheDocument();

      // Auto-dismiss after 2000ms
      act(() => {
        vi.advanceTimersByTime(2100);
      });
      expect(screen.queryByText('Operazione completata')).not.toBeInTheDocument();

      // Error & warning use alert/assertive and can be manually dismissed
      fireEvent.click(screen.getByRole('button', { name: 'Trigger Error' }));
      fireEvent.click(screen.getByRole('button', { name: 'Trigger Info' }));
      fireEvent.click(screen.getByRole('button', { name: 'Trigger Warning' }));

      const alerts = screen.getAllByRole('alert');
      expect(alerts.length).toBe(2);
      expect(screen.getByText('Errore salvataggio')).toBeInTheDocument();
      expect(screen.getByText('Informazione utile')).toBeInTheDocument();
      expect(screen.getByText('Attenzione dati')).toBeInTheDocument();

      const dismissButtons = screen.getAllByRole('button', { name: 'Chiudi notifica' });
      fireEvent.click(dismissButtons[0]);
      expect(screen.queryByText('Errore salvataggio')).not.toBeInTheDocument();
    });

    it('non va in errore quando useToast è invocato senza ToastProvider', () => {
      const Standalone: React.FC = () => {
        const { showToast } = useToast();
        return (
          <button type="button" onClick={() => showToast({ tone: 'info', message: 'noop' })}>
            Ok
          </button>
        );
      };
      render(<Standalone />);
      expect(() => fireEvent.click(screen.getByRole('button', { name: 'Ok' }))).not.toThrow();
    });
  });

  describe('FilterChipsBar', () => {
    it('supporta selezione singola, multipla, aria-pressed e navigazione tastiera ArrowLeft/ArrowRight', () => {
      const FilterHarness: React.FC = () => {
        const [singleVal, setSingleVal] = useState('all');
        const [multiVal, setMultiVal] = useState<string[]>(['petto']);
        return (
          <div>
            <FilterChipsBar
              ariaLabel="Filtro singolo"
              mode="single"
              items={[
                { id: 'all', label: 'Tutti' },
                { id: 'petto', label: 'Petto' },
                { id: 'dorso', label: 'Dorso' }
              ]}
              value={singleVal}
              onChange={setSingleVal}
            />
            <FilterChipsBar
              ariaLabel="Filtro multiplo"
              mode="multiple"
              items={[
                { id: 'petto', label: 'Petto' },
                { id: 'dorso', label: 'Dorso' }
              ]}
              value={multiVal}
              onChange={setMultiVal}
            />
            <div data-testid="single-out">{singleVal}</div>
            <div data-testid="multi-out">{multiVal.join(',')}</div>
          </div>
        );
      };

      render(<FilterHarness />);

      const singleGroup = screen.getByRole('group', { name: 'Filtro singolo' });
      const tuttiBtn = within(singleGroup).getByRole('button', { name: 'Tutti' });
      const pettoBtn = within(singleGroup).getByRole('button', { name: 'Petto' });
      const dorsoBtn = within(singleGroup).getByRole('button', { name: 'Dorso' });

      expect(tuttiBtn).toHaveAttribute('aria-pressed', 'true');
      expect(pettoBtn).toHaveAttribute('aria-pressed', 'false');

      tuttiBtn.focus();
      fireEvent.keyDown(tuttiBtn, { key: 'ArrowRight' });
      expect(document.activeElement).toBe(pettoBtn);

      fireEvent.keyDown(pettoBtn, { key: 'ArrowLeft' });
      expect(document.activeElement).toBe(tuttiBtn);

      fireEvent.click(dorsoBtn);
      expect(screen.getByTestId('single-out')).toHaveTextContent('dorso');
      expect(dorsoBtn).toHaveAttribute('aria-pressed', 'true');

      const multiGroup = screen.getByRole('group', { name: 'Filtro multiplo' });
      const multiDorso = within(multiGroup).getByRole('button', { name: 'Dorso' });
      fireEvent.click(multiDorso);
      expect(screen.getByTestId('multi-out')).toHaveTextContent('petto,dorso');
    });
  });

  describe('App — SettingsModal, tema unico Apple 3D, preservazione stato/scroll e sessione attiva', () => {
    it('rende Impostazioni accessibile nell header con tema unico Apple 3D senza selettore tema e senza alterare i dati utente', () => {
      localStorage.setItem(STORAGE_KEYS.UI_THEME, 'dark');
      localStorage.setItem(
        STORAGE_KEYS.USER_BIOMETRICS,
        JSON.stringify({ gender: 'uomo', weightKg: 82, heightCm: 180, age: 31 })
      );

      render(<App />);

      expect(document.documentElement.dataset.uiTheme).toBe('apple3d');
      expect(document.body.dataset.uiTheme).toBe('apple3d');
      expect(localStorage.getItem(STORAGE_KEYS.UI_THEME)).toBe('apple3d');

      const settingsBtn = screen.getByRole('button', { name: 'Impostazioni' });
      expect(settingsBtn).toBeInTheDocument();

      fireEvent.click(settingsBtn);

      const settingsDialog = screen.getByRole('dialog', { name: 'Impostazioni' });
      expect(within(settingsDialog).getByText(/82 kg · 180 cm · 31 anni/)).toBeInTheDocument();

      expect(within(settingsDialog).queryByText(/Tema grafico/i)).not.toBeInTheDocument();
      expect(within(settingsDialog).queryByRole('button', { name: /Scuro/i })).not.toBeInTheDocument();
      expect(within(settingsDialog).queryByRole('button', { name: /Apple 3D/i })).not.toBeInTheDocument();

      const storedProfile = JSON.parse(localStorage.getItem(STORAGE_KEYS.USER_BIOMETRICS) || '{}');
      expect(storedProfile).toEqual({ gender: 'uomo', weightKg: 82, heightCm: 180, age: 31 });

      fireEvent.keyDown(window, { key: 'Escape' });
      expect(screen.queryByRole('dialog', { name: 'Impostazioni' })).not.toBeInTheDocument();
    });

    it('preserva filtri UI e scroll per tab mantenendo montato un solo tab e senza interrompere activeSession', () => {
      render(<App />);

      const nav = screen.getByRole('navigation', { name: 'Navigazione principale' });

      // Only Allenati mounted initially
      expect(screen.getByRole('heading', { name: 'Allenati' })).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Pesi & PR' })).not.toBeInTheDocument();

      // Switch to Pesi & PR, set search & filter, simulate scrollY
      fireEvent.click(within(nav).getByRole('button', { name: 'Pesi & PR' }));
      expect(screen.getByRole('heading', { name: 'Pesi & PR' })).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Allenati' })).not.toBeInTheDocument();

      const searchInput = screen.getByPlaceholderText(/Cerca esercizio/i);
      fireEvent.change(searchInput, { target: { value: 'Squat' } });
      const muscleGroup = screen.getByRole('group', { name: /Filtra per gruppo muscolare/i });
      fireEvent.click(within(muscleGroup).getByRole('button', { name: 'Gambe' }));

      // Simulate scrolling down inside Pesi & PR before leaving tab
      (window as unknown as { scrollY: number }).scrollY = 420;

      // Switch to Guida and change subtab
      fireEvent.click(within(nav).getByRole('button', { name: 'Guida' }));
      expect(screen.getByRole('heading', { name: 'Guida' })).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Pesi & PR' })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Progressioni' }));

      // Return to Pesi & PR -> UI filters & scroll position restored
      (window as unknown as { scrollY: number }).scrollY = 0;
      fireEvent.click(within(nav).getByRole('button', { name: 'Pesi & PR' }));
      expect(screen.getByPlaceholderText(/Cerca esercizio/i)).toHaveValue('Squat');
      const restoredMuscleGroup = screen.getByRole('group', {
        name: /Filtra per gruppo muscolare/i
      });
      expect(
        within(restoredMuscleGroup).getByRole('button', { name: 'Gambe' })
      ).toHaveAttribute('aria-pressed', 'true');
      expect(window.scrollTo).toHaveBeenCalledWith({ top: 420, behavior: 'instant' });

      // Verify Guida subtab stayed preserved too
      fireEvent.click(within(nav).getByRole('button', { name: 'Guida' }));
      expect(screen.getByRole('button', { name: 'Progressioni' })).toHaveAttribute(
        'aria-pressed',
        'true'
      );

      // Start empty workout in Allenati, navigate away and return -> activeSession must remain intact
      fireEvent.click(within(nav).getByRole('button', { name: 'Allenati' }));
      fireEvent.click(screen.getByRole('button', { name: /Inizia Scheda Vuota/i }));
      expect(screen.getByRole('button', { name: /Termina/i })).toBeInTheDocument();

      fireEvent.click(within(nav).getByRole('button', { name: 'Storico' }));
      expect(screen.getByRole('heading', { name: 'Storico Sedute' })).toBeInTheDocument();
      // Live button visible in global header & Impostazioni available
      expect(screen.getByRole('button', { name: 'Impostazioni' })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Live' }));

      // Active workout still running without interruption
      expect(screen.getByRole('button', { name: /Termina/i })).toBeInTheDocument();
    });
  });
});
