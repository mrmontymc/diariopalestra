// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import React, { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActiveWorkoutView } from '../components/ActiveWorkoutView';
import { CardioSetupModal } from '../components/CardioSetupModal';
import { HeartRateModal } from '../components/HeartRateModal';
import { RoutinesView } from '../components/RoutinesView';
import { SettingsModal } from '../components/SettingsModal';
import { ModalCloseButton, ModalShell } from '../components/ui/ModalShell';
import {
  getActiveModalStack,
  getBodyScrollLockCount
} from '../components/ui/modalStack';
import { HeartRateProvider, useHeartRate } from '../context/HeartRateContext';
import { ThemeProvider } from '../context/ThemeContext';
import { ToastProvider } from '../context/ToastContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { STORAGE_KEYS } from '../utils/storagePersistence';

function relativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const num = Number.parseInt(clean, 16);
  const channel = (shift: number) => {
    const srgb = ((num >> shift) & 255) / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(16) + 0.7152 * channel(8) + 0.0722 * channel(0);
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function blendHex(fgHex: string, alpha: number, bgHex: string): string {
  const f = Number.parseInt(fgHex.replace('#', ''), 16);
  const b = Number.parseInt(bgHex.replace('#', ''), 16);
  const r = Math.round(((f >> 16) & 255) * alpha + ((b >> 16) & 255) * (1 - alpha));
  const g = Math.round(((f >> 8) & 255) * alpha + ((b >> 8) & 255) * (1 - alpha));
  const bl = Math.round((f & 255) * alpha + (b & 255) * (1 - alpha));
  return '#' + [r, g, bl].map(n => n.toString(16).padStart(2, '0')).join('');
}

function getBackdropByTitle(label: string): HTMLElement {
  const heading = document.body.querySelector(`[aria-label="${label}"], [role="dialog"], [role="alertdialog"]`);
  if (!heading) {
    throw new Error(`Backdrop not found for ${label}`);
  }
  const matches = Array.from(document.body.querySelectorAll<HTMLElement>('[data-modal-shell-backdrop="true"]'));
  const found = matches.find(el => {
    const dialog = el.querySelector<HTMLElement>('[role="dialog"], [role="alertdialog"]');
    if (!dialog) return false;
    if (dialog.getAttribute('aria-label') === label) return true;
    const labelledBy = dialog.getAttribute('aria-labelledby');
    return labelledBy ? document.getElementById(labelledBy)?.textContent === label : false;
  });
  if (!found) {
    throw new Error(`Modal backdrop for "${label}" not found`);
  }
  return found;
}

describe('U.1-B.1 — Consolidamento accessibilità e modal lifecycle', () => {
  beforeEach(() => {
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
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    localStorage.clear();
    document.body.style.overflow = '';
    delete document.documentElement.dataset.uiTheme;
    delete document.body.dataset.uiTheme;
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.useRealTimers();
    document.body.style.overflow = '';
  });

  describe('U1B.1-A & U1B.1-B — Stack LIFO, z-index sincronizzato e isolamento inert/ARIA', () => {
    it('assegna z-index univoci crescenti su 3 modali, isola sottostanti e ripristina tutto alla chiusura', () => {
      const ThreeModalHarness: React.FC = () => {
        const [m1, setM1] = useState(false);
        const [m2, setM2] = useState(false);
        const [m3, setM3] = useState(false);

        return (
          <div data-testid="app-shell">
            <button type="button" onClick={() => setM1(true)}>
              Apri M1
            </button>

            <ModalShell isOpen={m1} onClose={() => setM1(false)} ariaLabel="Modale Uno">
              <div>
                <button type="button" onClick={() => setM2(true)}>
                  Apri M2
                </button>
                <ModalCloseButton onClick={() => setM1(false)} ariaLabel="Chiudi M1" />
              </div>
            </ModalShell>

            <ModalShell isOpen={m2} onClose={() => setM2(false)} ariaLabel="Modale Due">
              <div>
                <button type="button" onClick={() => setM3(true)}>
                  Apri M3
                </button>
                <button type="button" onClick={() => setM2(false)}>
                  Chiudi M2
                </button>
              </div>
            </ModalShell>

            <ModalShell isOpen={m3} onClose={() => setM3(false)} ariaLabel="Modale Tre">
              <div>
                <button type="button" onClick={() => setM2(false)}>
                  Forza Chiusura M2
                </button>
                <ModalCloseButton onClick={() => setM3(false)} ariaLabel="Chiudi M3" />
              </div>
            </ModalShell>
          </div>
        );
      };

      const { container } = render(<ThreeModalHarness />);
      const openM1Btn = screen.getByRole('button', { name: 'Apri M1' });
      openM1Btn.focus();

      // Initially no isolation
      expect(container).not.toHaveAttribute('inert');
      expect(getActiveModalStack()).toHaveLength(0);

      // 1. Open M1
      fireEvent.click(openM1Btn);
      const b1 = getBackdropByTitle('Modale Uno');
      const d1 = b1.querySelector('[role="dialog"]')!;
      expect(b1.style.zIndex).toBe('50');
      expect(d1).toHaveAttribute('aria-modal', 'true');
      expect(b1).not.toHaveAttribute('inert');
      expect(b1).not.toHaveAttribute('aria-hidden');
      expect(container).toHaveAttribute('inert');
      expect(getBodyScrollLockCount()).toBe(1);

      // 2. Open M2 on top of M1
      const openM2Btn = screen.getByRole('button', { name: 'Apri M2' });
      fireEvent.click(openM2Btn);
      const b2 = getBackdropByTitle('Modale Due');
      const d2 = b2.querySelector('[role="dialog"]')!;
      expect(b1.style.zIndex).toBe('50');
      expect(b2.style.zIndex).toBe('60');
      expect(b1).toHaveAttribute('inert');
      expect(b1).toHaveAttribute('aria-hidden', 'true');
      expect(d1).not.toHaveAttribute('aria-modal');
      expect(d2).toHaveAttribute('aria-modal', 'true');
      expect(b2).not.toHaveAttribute('inert');
      expect(container).toHaveAttribute('inert');
      // Only topmost dialog is exposed to accessibility tree
      expect(screen.getAllByRole('dialog')).toHaveLength(1);
      expect(screen.getByRole('dialog', { name: 'Modale Due' })).toBe(d2);

      // 3. Open M3 on top of M2 & M1
      fireEvent.click(screen.getByRole('button', { name: 'Apri M3' }));
      const b3 = getBackdropByTitle('Modale Tre');
      const d3 = b3.querySelector('[role="dialog"]')!;
      expect(b1.style.zIndex).toBe('50');
      expect(b2.style.zIndex).toBe('60');
      expect(b3.style.zIndex).toBe('70');
      expect(b1).toHaveAttribute('inert');
      expect(b2).toHaveAttribute('inert');
      expect(b2).toHaveAttribute('aria-hidden', 'true');
      expect(d2).not.toHaveAttribute('aria-modal');
      expect(d3).toHaveAttribute('aria-modal', 'true');
      expect(b3).not.toHaveAttribute('inert');
      expect(getActiveModalStack()).toHaveLength(3);
      expect(getBodyScrollLockCount()).toBe(3);

      // Close M2 while M3 stays open -> M3 re-indexes cleanly to 60 and remains top
      fireEvent.click(screen.getByRole('button', { name: 'Forza Chiusura M2' }));
      expect(b1.style.zIndex).toBe('50');
      expect(b3.style.zIndex).toBe('60');
      expect(d3).toHaveAttribute('aria-modal', 'true');
      expect(b3).not.toHaveAttribute('inert');
      expect(b1).toHaveAttribute('inert');
      expect(getActiveModalStack()).toHaveLength(2);
      expect(getBodyScrollLockCount()).toBe(2);

      // Escape closes ONLY M3 (topmost) and restores M1 active state
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(screen.queryByRole('dialog', { name: 'Modale Tre' })).not.toBeInTheDocument();
      expect(b1.style.zIndex).toBe('50');
      expect(b1).not.toHaveAttribute('inert');
      expect(b1).not.toHaveAttribute('aria-hidden');
      expect(d1).toHaveAttribute('aria-modal', 'true');
      expect(container).toHaveAttribute('inert');

      // Escape closes M1 -> document completely restored
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(container).not.toHaveAttribute('inert');
      expect(getActiveModalStack()).toHaveLength(0);
      expect(getBodyScrollLockCount()).toBe(0);
      expect(document.body.style.overflow).toBe('');
      expect(document.activeElement).toBe(openM1Btn);
    });

    it('ripristina inert, aria-modal, preesistente stato inert e scroll lock anche dopo smontaggio inatteso', () => {
      const UnmountHarness: React.FC = () => {
        const [mounted, setMounted] = useState(true);
        return (
          <div>
            {mounted && (
              <ModalShell isOpen={true} onClose={() => setMounted(false)} ariaLabel="Modale Temporanea">
                <button type="button" onClick={() => setMounted(false)}>
                  Smonta subito
                </button>
              </ModalShell>
            )}
          </div>
        );
      };

      const preExistingInertDiv = document.createElement('div');
      preExistingInertDiv.setAttribute('inert', '');
      (preExistingInertDiv as HTMLElement & { inert?: boolean }).inert = true;
      document.body.appendChild(preExistingInertDiv);

      const { container } = render(<UnmountHarness />);
      expect(container).toHaveAttribute('inert');
      expect(getBodyScrollLockCount()).toBe(1);

      // Unmount modal abruptly
      fireEvent.click(screen.getByRole('button', { name: 'Smonta subito' }));

      expect(container).not.toHaveAttribute('inert');
      expect(getBodyScrollLockCount()).toBe(0);
      expect(getActiveModalStack()).toHaveLength(0);
      expect(document.body.style.overflow).toBe('');
      // Pre-existing inert outside modal stack must stay intact
      expect(preExistingInertDiv).toHaveAttribute('inert');
      preExistingInertDiv.remove();
    });
  });

  describe('U1B.1-C — HeartRateModal integrata in ModalShell', () => {
    it('supporta Escape, focus restoration, stacking su altra modale e non altera sessione attiva o BLE', () => {
      const HeartRateStackHarness: React.FC = () => {
        const [parentOpen, setParentOpen] = useState(false);
        const [hrOpen, setHrOpen] = useState(false);
        const hr = useHeartRate();
        const workout = useWorkout();

        return (
          <div>
            <button type="button" onClick={() => setParentOpen(true)}>
              Apri Modale Genitore
            </button>
            <button type="button" onClick={() => setHrOpen(true)}>
              Apri HR Diretto
            </button>
            <button type="button" onClick={() => workout.startEmptyWorkout()}>
              Avvia Sessione Test
            </button>
            <span data-testid="hr-connected">{String(hr.isConnected)}</span>
            <span data-testid="hr-sim">{String(hr.isSimulated)}</span>
            <span data-testid="active-session">{workout.activeSession?.id ?? 'none'}</span>

            <ModalShell
              isOpen={parentOpen}
              onClose={() => setParentOpen(false)}
              ariaLabel="Modale Genitore"
            >
              <div>
                <button type="button" onClick={() => setHrOpen(true)}>
                  Apri Fascia da Genitore
                </button>
                <ModalCloseButton onClick={() => setParentOpen(false)} />
              </div>
            </ModalShell>

            <HeartRateModal isOpen={hrOpen} onClose={() => setHrOpen(false)} />
          </div>
        );
      };

      render(
        <ThemeProvider>
          <ToastProvider>
            <WorkoutProvider>
              <HeartRateProvider>
                <HeartRateStackHarness />
              </HeartRateProvider>
            </WorkoutProvider>
          </ToastProvider>
        </ThemeProvider>
      );

      // Start active workout session first
      fireEvent.click(screen.getByRole('button', { name: 'Avvia Sessione Test' }));
      const sessionIdBefore = screen.getByTestId('active-session').textContent;
      expect(sessionIdBefore).not.toBe('none');

      // Open parent modal, then open HeartRateModal stacked above it
      const openParentBtn = screen.getByRole('button', { name: 'Apri Modale Genitore' });
      openParentBtn.focus();
      fireEvent.click(openParentBtn);

      const openHrFromParent = screen.getByRole('button', { name: 'Apri Fascia da Genitore' });
      openHrFromParent.focus();
      fireEvent.click(openHrFromParent);

      const hrDialog = screen.getByRole('dialog', { name: 'Fascia Cardio Bluetooth' });
      expect(hrDialog).toHaveAttribute('aria-modal', 'true');

      const parentBackdrop = getBackdropByTitle('Modale Genitore');
      const hrBackdrop = getBackdropByTitle('Fascia Cardio Bluetooth');
      expect(parentBackdrop.style.zIndex).toBe('50');
      expect(hrBackdrop.style.zIndex).toBe('60');
      expect(parentBackdrop).toHaveAttribute('inert');
      expect(parentBackdrop).toHaveAttribute('aria-hidden', 'true');

      // Enable simulated HR inside HeartRateModal, then close with Escape
      fireEvent.click(within(hrDialog).getByRole('button', { name: /Attiva Simulazione Battiti/i }));
      expect(screen.getByTestId('hr-connected')).toHaveTextContent('true');
      expect(screen.getByTestId('hr-sim')).toHaveTextContent('true');

      fireEvent.keyDown(window, { key: 'Escape' });

      // HeartRateModal closed, parent restored & focused, BLE connection & activeSession preserved!
      expect(screen.queryByRole('dialog', { name: 'Fascia Cardio Bluetooth' })).not.toBeInTheDocument();
      expect(parentBackdrop).not.toHaveAttribute('inert');
      expect(document.activeElement).toBe(openHrFromParent);
      expect(screen.getByTestId('hr-connected')).toHaveTextContent('true');
      expect(screen.getByTestId('active-session')).toHaveTextContent(sessionIdBefore!);

      // Close parent modal
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(document.activeElement).toBe(openParentBtn);
    });

    it('apre e chiude HeartRateModal correttamente anche dal contesto CardioSetupModal senza toccare BLE', () => {
      render(
        <ThemeProvider>
          <ToastProvider>
            <WorkoutProvider>
              <HeartRateProvider>
                <CardioSetupModal isOpen={true} onClose={vi.fn()} />
              </HeartRateProvider>
            </WorkoutProvider>
          </ToastProvider>
        </ThemeProvider>
      );

      // Click BLE "Dettagli" / "Configura" button in CardioSetupModal to open HeartRateModal
      const bleDetailsBtn = screen.getByRole('button', { name: /Connetti|Dettagli|Fascia|BLE/i });
      bleDetailsBtn.focus();
      fireEvent.click(bleDetailsBtn);

      const hrDialog = screen.getByRole('dialog', { name: 'Fascia Cardio Bluetooth' });
      expect(hrDialog).toHaveAttribute('aria-modal', 'true');
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(screen.queryByRole('dialog', { name: 'Fascia Cardio Bluetooth' })).not.toBeInTheDocument();
      expect(document.activeElement).toBe(bleDetailsBtn);
    });
  });

  describe('U1B.1-D — Focus trap completo', () => {
    it('gestisce focus su elemento non focalizzabile, focus esterno, controlli disabilitati/nascosti, 0 e 1 controllo', () => {
      const FocusHarness: React.FC = () => {
        const [mode, setMode] = useState<'none' | 'zero' | 'one' | 'multi'>('none');

        return (
          <div>
            <button type="button" onClick={() => setMode('zero')}>
              Apri Zero
            </button>
            <button type="button" onClick={() => setMode('one')}>
              Apri Uno
            </button>
            <button type="button" onClick={() => setMode('multi')}>
              Apri Multi
            </button>
            <button type="button" data-testid="outside-btn">
              Esterno
            </button>

            <ModalShell isOpen={mode === 'zero'} onClose={() => setMode('none')} ariaLabel="Modale Vuota">
              <p>Solo testo informativo</p>
            </ModalShell>

            <ModalShell isOpen={mode === 'one'} onClose={() => setMode('none')} ariaLabel="Modale Singola">
              <button type="button" onClick={() => setMode('none')}>
                Unico Bottone
              </button>
            </ModalShell>

            <ModalShell isOpen={mode === 'multi'} onClose={() => setMode('none')} ariaLabel="Modale Complessa">
              <div>
                <p tabIndex={-1} data-testid="non-focusable-p">
                  Testo cliccato
                </p>
                <button type="button" data-testid="first-btn">
                  Primo Attivo
                </button>
                <button type="button" disabled>
                  Disabilitato
                </button>
                <div style={{ display: 'none' }}>
                  <button type="button">Dentro Display None</button>
                </div>
                <fieldset disabled>
                  <button type="button">Dentro Fieldset Disabled</button>
                </fieldset>
                <button type="button" data-testid="last-btn">
                  Ultimo Attivo
                </button>
              </div>
            </ModalShell>
          </div>
        );
      };

      render(<FocusHarness />);

      // 1. Zero focusables: Tab & Shift+Tab stay on dialog panel
      fireEvent.click(screen.getByRole('button', { name: 'Apri Zero' }));
      const zeroDialog = screen.getByRole('dialog', { name: 'Modale Vuota' });
      expect(document.activeElement).toBe(zeroDialog);
      fireEvent.keyDown(window, { key: 'Tab' });
      expect(document.activeElement).toBe(zeroDialog);
      fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
      expect(document.activeElement).toBe(zeroDialog);
      fireEvent.keyDown(window, { key: 'Escape' });

      // 2. Single focusable: Tab & Shift+Tab stay on that single button
      fireEvent.click(screen.getByRole('button', { name: 'Apri Uno' }));
      const singleBtn = screen.getByRole('button', { name: 'Unico Bottone' });
      expect(document.activeElement).toBe(singleBtn);
      fireEvent.keyDown(window, { key: 'Tab' });
      expect(document.activeElement).toBe(singleBtn);
      fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
      expect(document.activeElement).toBe(singleBtn);
      fireEvent.keyDown(window, { key: 'Escape' });

      // 3. Multi: skips disabled & hidden ancestors; handles non-focusable activeElement & external focusin
      fireEvent.click(screen.getByRole('button', { name: 'Apri Multi' }));
      const firstBtn = screen.getByTestId('first-btn');
      const lastBtn = screen.getByTestId('last-btn');
      const nonFocusableP = screen.getByTestId('non-focusable-p');
      expect(document.activeElement).toBe(firstBtn);

      // Focus lands on non-focusable paragraph inside modal -> Tab -> first, Shift+Tab -> last
      nonFocusableP.focus();
      expect(document.activeElement).toBe(nonFocusableP);
      fireEvent.keyDown(window, { key: 'Tab' });
      expect(document.activeElement).toBe(firstBtn);

      nonFocusableP.focus();
      fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
      expect(document.activeElement).toBe(lastBtn);

      // Wrapping from last -> first (skips disabled, display:none ancestor, fieldset[disabled])
      lastBtn.focus();
      fireEvent.keyDown(window, { key: 'Tab' });
      expect(document.activeElement).toBe(firstBtn);

      // Wrapping from first -> last
      fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
      expect(document.activeElement).toBe(lastBtn);

      // External focus attempt is redirected back into active modal
      const outsideBtn = screen.getByTestId('outside-btn');
      fireEvent.focusIn(outsideBtn);
      expect(document.activeElement).toBe(firstBtn);
    });
  });

  describe('U1B.1-E — Contrasto Apple 3D WCAG AA', () => {
    it('garantisce rapporto >= 4.5:1 per ambra, arancione e accenti semantici su tutte le superfici chiare Apple 3D', () => {
      const css = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');

      const readToken = (name: string): string => {
        const match = css.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`));
        expect(match, `Token ${name} mancante in src/index.css`).not.toBeNull();
        return match![1].toLowerCase();
      };

      const warningInk = readToken('--apple3d-ink-warning');
      const warningHoverInk = readToken('--apple3d-ink-warning-hover');
      const orangeInk = readToken('--apple3d-ink-orange');
      const orangeHoverInk = readToken('--apple3d-ink-orange-hover');
      const successInk = readToken('--apple3d-ink-success');
      const cyanInk = readToken('--apple3d-ink-cyan');
      const infoInk = readToken('--apple3d-ink-info');
      const dangerInk = readToken('--apple3d-ink-danger');

      // Apple 3D is now the permanent single theme in :root
      expect(css).toContain('--canvas-bg: #e7ecf4;');
      expect(css).toContain('--canvas-ink: #1d1d1f;');
      expect(css).not.toContain('--canvas-bg: #09090b;');

      // Semantic hue distinction preserved (warning != orange != danger != info)
      expect(new Set([warningInk, orangeInk, dangerInk, infoInk]).size).toBe(4);

      const surfaces = {
        porcelainWhite: '#ffffff',
        canvasMain: '#e7ecf4',
        canvasBottom: '#e0e7f1',
        recessedWell: '#e6edf6',
        amberBanner: '#fef4db',
        amberTintOnWell: blendHex('#f59e0b', 0.18, '#e6edf6'),
        orangeBanner: '#ffeedf',
        orangeTintOnWell: blendHex('#f97316', 0.17, '#e6edf6'),
        emeraldTintOnWell: blendHex('#10b981', 0.17, '#e6edf6'),
        cyanTintOnWell: blendHex('#0ea5e9', 0.16, '#e6edf6')
      };

      for (const fg of [
        warningInk,
        warningHoverInk,
        orangeInk,
        orangeHoverInk,
        successInk,
        cyanInk,
        infoInk,
        dangerInk
      ]) {
        for (const [surfaceName, bg] of Object.entries(surfaces)) {
          const ratio = contrastRatio(fg, bg);
          expect(
            ratio,
            `Contrasto insufficiente ${fg} su ${surfaceName} (${bg}): ${ratio.toFixed(2)}:1`
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    });
  });

  describe('U1B.1-F — Coerenza etichette deload pallavolo (-25% / 0.75)', () => {
    it('allinea SettingsModal, RoutinesView e ActiveWorkoutView a -25% lasciando invariata la logica 0.75', () => {
      localStorage.setItem(STORAGE_KEYS.VOLLEYBALL_FRIDAY, 'true');
      localStorage.setItem(
        STORAGE_KEYS.SESSION_LOGS,
        JSON.stringify([
          {
            id: 'sess-prev-hip',
            routineId: 'routine_sab_seduta_b',
            routineTitle: 'Seduta B',
            date: '2026-12-01T10:00:00.000Z',
            startTime: Date.parse('2026-12-01T10:00:00.000Z'),
            durationSec: 1800,
            completed: true,
            exerciseLogs: [
              {
                variantId: 'hip_thrust',
                variantName: 'Hip Thrust',
                isFondamentale: false,
                sets: [
                  {
                    setNumber: 1,
                    targetWeight: 80,
                    actualWeight: 80,
                    targetReps: 8,
                    actualReps: 8,
                    completed: true
                  }
                ]
              }
            ]
          }
        ])
      );

      const RoutinesAndSettings = () => {
        const [settingsOpen, setSettingsOpen] = useState(true);
        const { startWorkout, activeSession } = useWorkout();
        return (
          <div>
            <button type="button" onClick={() => startWorkout('routine_sab_seduta_b')}>
              Avvia Sabato Test
            </button>
            <RoutinesView onStartSession={vi.fn()} />
            <SettingsModal
              isOpen={settingsOpen}
              onClose={() => setSettingsOpen(false)}
              onOpenBiometrics={vi.fn()}
            />
            {activeSession && <ActiveWorkoutView />}
          </div>
        );
      };

      render(
        <ThemeProvider>
          <ToastProvider>
            <WorkoutProvider>
              <HeartRateProvider>
                <RoutinesAndSettings />
              </HeartRateProvider>
            </WorkoutProvider>
          </ToastProvider>
        </ThemeProvider>
      );

      // 1. RoutinesView & SettingsModal show -25% and NO -20%
      expect(
        screen.getByText('Alleggerisce Squat e Hip Thrust al sabato (-25%)')
      ).toBeInTheDocument();
      expect(
        screen.getByText('Attiva (-25% Squat/Hip Thrust sabato)')
      ).toBeInTheDocument();
      expect(screen.queryByText(/-20%/)).not.toBeInTheDocument();

      // Close SettingsModal so root becomes un-inert, then start Saturday routine
      fireEvent.keyDown(window, { key: 'Escape' });
      fireEvent.click(screen.getByRole('button', { name: 'Avvia Sabato Test' }));
      expect(screen.getByText('Carichi adattati post-pallavolo (-25%)')).toBeInTheDocument();
      expect(screen.queryByText(/-20%/)).not.toBeInTheDocument();

      // Verify actual applied Saturday target weight matches 0.75 multiplier (80 * 0.75 = 60kg)
      const persistedActive = JSON.parse(
        localStorage.getItem(STORAGE_KEYS.ACTIVE_SESSION) || '{}'
      );
      expect(persistedActive.fatigueAdjustmentsApplied).toBe(true);
      const hipThrustLog = persistedActive.exerciseLogs?.find(
        (ex: { variantId: string }) => ex.variantId === 'hip_thrust'
      );
      expect(hipThrustLog).toBeDefined();
      expect(hipThrustLog.sets[0].targetWeight).toBe(60);
    });
  });
});
