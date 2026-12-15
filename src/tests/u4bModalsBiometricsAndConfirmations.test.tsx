// @vitest-environment jsdom
import React, { useState } from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { ActiveCardioWorkoutView } from '../components/ActiveCardioWorkoutView';
import { ActiveWorkoutView } from '../components/ActiveWorkoutView';
import { MetconCustomizerModal } from '../components/MetconCustomizerModal';
import { MetconGeneratorModal } from '../components/MetconGeneratorModal';
import { NavySealWodsModal } from '../components/NavySealWodsModal';
import { ProgressionModal } from '../components/ProgressionModal';
import { RoutineEditorModal } from '../components/RoutineEditorModal';
import { RoutinesView } from '../components/RoutinesView';
import { SettingsModal } from '../components/SettingsModal';
import { UserBiometricsModal } from '../components/UserBiometricsModal';
import { WeightTrackingView } from '../components/WeightTrackingView';
import { WorkoutHistoryView } from '../components/WorkoutHistoryView';
import {
  getActiveModalStack,
  getBodyScrollLockCount
} from '../components/ui/modalStack';
import { HeartRateProvider } from '../context/HeartRateContext';
import { TabUiStateProvider } from '../context/TabUiStateContext';
import { ThemeProvider } from '../context/ThemeContext';
import { ToastProvider } from '../context/ToastContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { DEFAULT_WEEKLY_ROUTINES } from '../data/defaultProgram';
import { WorkoutRoutine } from '../types/workout';
import { STORAGE_KEYS } from '../utils/storagePersistence';

function renderWithProviders(ui: React.ReactElement) {
  return render(
    <ThemeProvider>
      <ToastProvider>
        <TabUiStateProvider>
          <WorkoutProvider>
            <HeartRateProvider>{ui}</HeartRateProvider>
          </WorkoutProvider>
        </TabUiStateProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}

function getAllBackdrops(): HTMLElement[] {
  return Array.from(
    document.body.querySelectorAll<HTMLElement>('[data-modal-shell-backdrop="true"]')
  );
}

function makeTestRoutine(overrides?: Partial<WorkoutRoutine>): WorkoutRoutine {
  const base = DEFAULT_WEEKLY_ROUTINES[0];
  return {
    ...base,
    id: 'routine_u4b_test',
    title: 'Scheda Test U4B',
    dayKey: 'lun',
    dayLabel: 'Lunedì',
    isRestDay: false,
    superSets: base.superSets.map(s => ({
      ...s,
      primary: { ...s.primary },
      secondary: { ...s.secondary }
    })),
    standaloneExercises: base.standaloneExercises ? [...base.standaloneExercises] : [],
    ...overrides
  };
}

describe('IRONTRACK U.4-B — Consolidamento modali, conferme e biometria draft', () => {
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
    vi.restoreAllMocks();
    document.body.style.overflow = '';
  });

  describe('A. Modali legacy migrate a ModalShell (lifecycle, focus, inert, scroll lock, LIFO)', () => {
    it('MetconGeneratorModal usa ModalShell, supporta close button, Escape, backdrop, focus trap/restore, inert e scroll lock', () => {
      const GeneratorHarness: React.FC = () => {
        const [isOpen, setIsOpen] = useState(false);
        return (
          <div data-testid="app-root">
            <button type="button" onClick={() => setIsOpen(true)}>
              Apri Generatore
            </button>
            <MetconGeneratorModal isOpen={isOpen} onClose={() => setIsOpen(false)} />
          </div>
        );
      };

      const { container } = renderWithProviders(<GeneratorHarness />);
      const opener = screen.getByRole('button', { name: 'Apri Generatore' });
      opener.focus();
      fireEvent.click(opener);

      const dialog = screen.getByRole('dialog', { name: 'Cardio & Funzionale' });
      expect(dialog).toHaveAttribute('aria-modal', 'true');
      expect(container).toHaveAttribute('inert');
      expect(getBodyScrollLockCount()).toBe(1);
      expect(getActiveModalStack()).toHaveLength(1);
      expect(dialog.contains(document.activeElement)).toBe(true);

      // Focus trap wraps around from last focusable back to first focusable
      const focusables = dialog.querySelectorAll<HTMLElement>(
        'button:not([disabled]), select:not([disabled]), input:not([disabled])'
      );
      expect(focusables.length).toBeGreaterThan(2);
      focusables[focusables.length - 1].focus();
      fireEvent.keyDown(window, { key: 'Tab' });
      expect(document.activeElement).toBe(focusables[0]);

      // Close via Escape restores focus and inert
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(container).not.toHaveAttribute('inert');
      expect(getBodyScrollLockCount()).toBe(0);
      expect(document.activeElement).toBe(opener);

      // Reopen & close via backdrop
      fireEvent.click(opener);
      const backdrop = getAllBackdrops()[0];
      fireEvent.click(backdrop);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(getBodyScrollLockCount()).toBe(0);
      expect(document.activeElement).toBe(opener);

      // Reopen & close via X button
      fireEvent.click(opener);
      fireEvent.click(screen.getByRole('button', { name: 'Chiudi finestra' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('NavySealWodsModal -> MetconCustomizerModal gestisce stack LIFO: chiudere la figlia non chiude la genitore e ripristina il focus', () => {
      const NestedWodHarness: React.FC = () => {
        const [showWods, setShowWods] = useState(false);
        const [customizing, setCustomizing] = useState<Parameters<
          NonNullable<React.ComponentProps<typeof NavySealWodsModal>['onCustomize']>
        >[0] | null>(null);
        const { activeSession, startMetconWorkout } = useWorkout();

        return (
          <div>
            <button type="button" onClick={() => setShowWods(true)}>
              Apri Catalogo WOD
            </button>
            <span data-testid="session-title">{activeSession?.routineTitle ?? 'none'}</span>
            <NavySealWodsModal
              isOpen={showWods}
              onClose={() => setShowWods(false)}
              onCustomize={log => setCustomizing(log)}
            />
            {customizing && (
              <MetconCustomizerModal
                isOpen={true}
                currentMetcon={customizing}
                onClose={() => setCustomizing(null)}
                onApply={finalLog => {
                  startMetconWorkout(finalLog);
                  setCustomizing(null);
                  setShowWods(false);
                }}
              />
            )}
          </div>
        );
      };

      const { container } = renderWithProviders(<NestedWodHarness />);
      const opener = screen.getByRole('button', { name: 'Apri Catalogo WOD' });
      opener.focus();
      fireEvent.click(opener);

      const wodDialog = screen.getByRole('dialog', { name: 'Catalogo Completo WOD CrossFit' });
      const modifyBtns = within(wodDialog).getAllByRole('button', { name: /Modifica/i });
      modifyBtns[0].focus();
      fireEvent.click(modifyBtns[0]);

      // Both modals open in LIFO stack
      expect(getActiveModalStack()).toHaveLength(2);
      expect(getBodyScrollLockCount()).toBe(2);
      const backdrops = getAllBackdrops();
      expect(backdrops).toHaveLength(2);
      expect(backdrops[0].style.zIndex).toBe('50');
      expect(backdrops[1].style.zIndex).toBe('60');
      expect(backdrops[0]).toHaveAttribute('inert');
      expect(backdrops[0]).toHaveAttribute('aria-hidden', 'true');
      expect(backdrops[1]).not.toHaveAttribute('inert');

      // Only child dialog is accessible
      expect(screen.getAllByRole('dialog')).toHaveLength(1);
      expect(screen.getByRole('dialog', { name: 'Crea o Modifica Metcon' })).toBeInTheDocument();

      // Close child via Escape -> parent stays open & focused on the "Modifica" trigger
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(getActiveModalStack()).toHaveLength(1);
      expect(getBodyScrollLockCount()).toBe(1);
      expect(container).toHaveAttribute('inert');
      expect(
        screen.getByRole('dialog', { name: 'Catalogo Completo WOD CrossFit' })
      ).toBeInTheDocument();
      expect(backdrops[0]).not.toHaveAttribute('inert');
      expect(document.activeElement).toBe(modifyBtns[0]);

      // Open child again & close via "Annulla" button -> parent still open
      fireEvent.click(modifyBtns[0]);
      expect(getActiveModalStack()).toHaveLength(2);
      fireEvent.click(screen.getByRole('button', { name: 'Annulla' }));
      expect(getActiveModalStack()).toHaveLength(1);
      expect(
        screen.getByRole('dialog', { name: 'Catalogo Completo WOD CrossFit' })
      ).toBeInTheDocument();

      // Open child again & apply -> both close and session starts
      fireEvent.click(modifyBtns[0]);
      fireEvent.click(screen.getByRole('button', { name: /Applica alla Seduta/i }));
      expect(getActiveModalStack()).toHaveLength(0);
      expect(getBodyScrollLockCount()).toBe(0);
      expect(container).not.toHaveAttribute('inert');
      expect(screen.getByTestId('session-title')).not.toHaveTextContent('none');
    });

    it('ProgressionModal usa ModalShell e ConfirmDialog per interrompere la progressione con LIFO sicuro', () => {
      const ProgressionHarness: React.FC = () => {
        const [isOpen, setIsOpen] = useState(false);
        const { activeProgression, startProgressionPlan } = useWorkout();

        return (
          <div>
            <button
              type="button"
              onClick={() =>
                startProgressionPlan({
                  approachId: 'tidow_distribuito',
                  daysPerWeek: 2,
                  durationWeeks: 6,
                  lifts: [
                    {
                      variantId: 'back_squat',
                      variantName: 'Back squat con bilanciere',
                      current1RM: 100,
                      target1RM: 110,
                      stepKg: 2.5,
                      roundingMode: 'auto'
                    }
                  ]
                })
              }
            >
              Crea Progressione
            </button>
            <button type="button" onClick={() => setIsOpen(true)}>
              Apri ProgressionModal
            </button>
            <span data-testid="prog-state">{activeProgression ? 'active' : 'none'}</span>
            <ProgressionModal
              isOpen={isOpen}
              mode="overview"
              onClose={() => setIsOpen(false)}
            />
          </div>
        );
      };

      renderWithProviders(<ProgressionHarness />);
      fireEvent.click(screen.getByRole('button', { name: 'Crea Progressione' }));
      expect(screen.getByTestId('prog-state')).toHaveTextContent('active');

      const opener = screen.getByRole('button', { name: 'Apri ProgressionModal' });
      opener.focus();
      fireEvent.click(opener);

      const progDialog = screen.getByRole('dialog');
      expect(progDialog).toHaveAttribute('aria-modal', 'true');
      const stopBtn = within(progDialog).getByRole('button', {
        name: /Interrompi progressione attiva/i
      });
      stopBtn.focus();
      fireEvent.click(stopBtn);

      // ConfirmDialog stacks on top of ProgressionModal
      const alertDialog = screen.getByRole('alertdialog', {
        name: 'Interrompere la progressione?'
      });
      expect(alertDialog).toHaveAttribute('aria-modal', 'true');
      expect(getActiveModalStack()).toHaveLength(2);

      // Cancel via Escape keeps ProgressionModal open and progression active
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(screen.getByTestId('prog-state')).toHaveTextContent('active');
      expect(getActiveModalStack()).toHaveLength(1);
      expect(document.activeElement).toBe(stopBtn);

      // Confirm stops progression and closes both
      fireEvent.click(stopBtn);
      fireEvent.click(screen.getByRole('button', { name: 'Sì, Interrompi' }));
      expect(screen.getByTestId('prog-state')).toHaveTextContent('none');
      expect(getActiveModalStack()).toHaveLength(0);
      expect(document.activeElement).toBe(opener);
    });
  });

  describe('B. UserBiometricsModal — Modello draft esplicito, validazione, chiusura e touch target', () => {
    it('copre apertura, modifiche isolate su draft, Annulla/X/Esc/backdrop, riapertura pulita, validazione, Salva e target >= 44px', () => {
      localStorage.setItem(
        STORAGE_KEYS.USER_BIOMETRICS,
        JSON.stringify({ gender: 'uomo', weightKg: 80, heightCm: 180, age: 30 })
      );

      const BiometricsHarness: React.FC = () => {
        const [isOpen, setIsOpen] = useState(false);
        const { userProfile } = useWorkout();
        return (
          <div>
            <button type="button" onClick={() => setIsOpen(true)}>
              Apri Biometria
            </button>
            <span data-testid="saved-profile">
              {`${userProfile.gender}|${userProfile.weightKg}|${userProfile.heightCm}|${userProfile.age}`}
            </span>
            <UserBiometricsModal isOpen={isOpen} onClose={() => setIsOpen(false)} />
          </div>
        );
      };

      const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
      renderWithProviders(<BiometricsHarness />);
      setItemSpy.mockClear();

      const opener = screen.getByRole('button', { name: 'Apri Biometria' });
      opener.focus();

      // 1. Opening does not write to userProfile or localStorage
      fireEvent.click(opener);
      expect(screen.getByTestId('saved-profile')).toHaveTextContent('uomo|80|180|30');
      expect(setItemSpy).not.toHaveBeenCalled();

      // 12. Touch targets >= 44px on interactive controls & inputs
      const dialog = screen.getByRole('dialog', { name: 'Profilo Atleta & Kcal' });
      const uomoBtn = within(dialog).getByRole('button', { name: 'Uomo' });
      const donnaBtn = within(dialog).getByRole('button', { name: 'Donna' });
      const weightInput = within(dialog).getByLabelText('Peso corporeo in kg') as HTMLInputElement;
      const heightInput = within(dialog).getByLabelText('Altezza in cm') as HTMLInputElement;
      const ageInput = within(dialog).getByLabelText('Età in anni') as HTMLInputElement;
      const cancelBtn = within(dialog).getByRole('button', { name: 'Annulla' });
      const saveBtn = within(dialog).getByRole('button', { name: 'Salva' });
      const closeBtn = within(dialog).getByRole('button', { name: 'Chiudi' });

      for (const el of [
        uomoBtn,
        donnaBtn,
        weightInput,
        heightInput,
        ageInput,
        cancelBtn,
        saveBtn,
        closeBtn
      ]) {
        expect(el.className).toMatch(/min-h-\[44px\]|h-11/);
      }

      // 2, 3, 4, 5. Editing gender, weight, height, age updates draft only — ZERO persistence
      fireEvent.click(donnaBtn);
      expect(donnaBtn).toHaveAttribute('aria-pressed', 'true');
      fireEvent.focus(weightInput);
      fireEvent.change(weightInput, { target: { value: '64.5' } });
      fireEvent.blur(weightInput);
      fireEvent.focus(heightInput);
      fireEvent.change(heightInput, { target: { value: '168' } });
      fireEvent.blur(heightInput);
      fireEvent.focus(ageInput);
      fireEvent.change(ageInput, { target: { value: '27' } });
      fireEvent.blur(ageInput);

      expect(screen.getByTestId('saved-profile')).toHaveTextContent('uomo|80|180|30');
      expect(setItemSpy).not.toHaveBeenCalled();

      // 6. Cancel button discards draft without saving
      fireEvent.click(cancelBtn);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.getByTestId('saved-profile')).toHaveTextContent('uomo|80|180|30');
      expect(setItemSpy).not.toHaveBeenCalled();

      // 8. Reopening starts cleanly from persisted userProfile (never recovers abandoned draft)
      fireEvent.click(opener);
      let d = screen.getByRole('dialog', { name: 'Profilo Atleta & Kcal' });
      expect(within(d).getByRole('button', { name: 'Uomo' })).toHaveAttribute(
        'aria-pressed',
        'true'
      );
      expect((within(d).getByLabelText('Peso corporeo in kg') as HTMLInputElement).value).toBe('80');
      expect((within(d).getByLabelText('Altezza in cm') as HTMLInputElement).value).toBe('180');
      expect((within(d).getByLabelText('Età in anni') as HTMLInputElement).value).toBe('30');

      // 7a. X close discards draft
      fireEvent.click(within(d).getByRole('button', { name: 'Donna' }));
      fireEvent.click(within(d).getByRole('button', { name: 'Chiudi' }));
      expect(screen.getByTestId('saved-profile')).toHaveTextContent('uomo|80|180|30');
      expect(setItemSpy).not.toHaveBeenCalled();

      // 7b. Escape discards draft
      fireEvent.click(opener);
      d = screen.getByRole('dialog', { name: 'Profilo Atleta & Kcal' });
      fireEvent.change(within(d).getByLabelText('Peso corporeo in kg'), {
        target: { value: '99' }
      });
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(screen.getByTestId('saved-profile')).toHaveTextContent('uomo|80|180|30');
      expect(setItemSpy).not.toHaveBeenCalled();

      // 7c. Backdrop click discards draft
      fireEvent.click(opener);
      d = screen.getByRole('dialog', { name: 'Profilo Atleta & Kcal' });
      fireEvent.change(within(d).getByLabelText('Età in anni'), {
        target: { value: '45' }
      });
      fireEvent.click(getAllBackdrops()[0]);
      expect(screen.getByTestId('saved-profile')).toHaveTextContent('uomo|80|180|30');
      expect(setItemSpy).not.toHaveBeenCalled();

      // 9. Missing / out-of-range inputs on Save never coerce to 0 and respect existing clamp rules
      fireEvent.click(opener);
      d = screen.getByRole('dialog', { name: 'Profilo Atleta & Kcal' });
      const wIn = within(d).getByLabelText('Peso corporeo in kg') as HTMLInputElement;
      fireEvent.focus(wIn);
      fireEvent.change(wIn, { target: { value: '' } });
      fireEvent.blur(wIn); // fallbackValue = 75, never 0
      expect(wIn.value).toBe('75');

      const hIn = within(d).getByLabelText('Altezza in cm') as HTMLInputElement;
      fireEvent.focus(hIn);
      fireEvent.change(hIn, { target: { value: '50' } }); // < 120, clamp on Save without blur -> 120
      const aIn = within(d).getByLabelText('Età in anni') as HTMLInputElement;
      fireEvent.focus(aIn);
      fireEvent.change(aIn, { target: { value: '5' } }); // < 14, clamp on Save -> 14

      fireEvent.click(within(d).getByRole('button', { name: 'Salva' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.getByTestId('saved-profile')).toHaveTextContent('uomo|75|120|14');

      // 9b. Max clamp without blur
      fireEvent.click(opener);
      d = screen.getByRole('dialog', { name: 'Profilo Atleta & Kcal' });
      fireEvent.change(within(d).getByLabelText('Peso corporeo in kg'), {
        target: { value: '999' }
      });
      fireEvent.change(within(d).getByLabelText('Altezza in cm'), {
        target: { value: '300' }
      });
      fireEvent.change(within(d).getByLabelText('Età in anni'), {
        target: { value: '150' }
      });
      fireEvent.click(within(d).getByRole('button', { name: 'Salva' }));
      expect(screen.getByTestId('saved-profile')).toHaveTextContent('uomo|220|230|99');

      // 10. Explicit Save persists complete valid profile once to localStorage
      setItemSpy.mockClear();
      fireEvent.click(opener);
      d = screen.getByRole('dialog', { name: 'Profilo Atleta & Kcal' });
      fireEvent.click(within(d).getByRole('button', { name: 'Donna' }));
      fireEvent.change(within(d).getByLabelText('Peso corporeo in kg'), {
        target: { value: '62.5' }
      });
      fireEvent.change(within(d).getByLabelText('Altezza in cm'), {
        target: { value: '170' }
      });
      fireEvent.change(within(d).getByLabelText('Età in anni'), {
        target: { value: '28' }
      });
      fireEvent.click(within(d).getByRole('button', { name: 'Salva' }));

      expect(screen.getByTestId('saved-profile')).toHaveTextContent('donna|62.5|170|28');
      expect(setItemSpy).toHaveBeenCalledTimes(1);
      expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.USER_BIOMETRICS) || '{}')).toEqual({
        gender: 'donna',
        weightKg: 62.5,
        heightCm: 170,
        age: 28
      });
    });

    it('funziona da tutti i punti di apertura: App (Allenati + SettingsModal) e ActiveWorkoutView (stacking LIFO + aggiornamento stima)', () => {
      localStorage.setItem(
        STORAGE_KEYS.USER_BIOMETRICS,
        JSON.stringify({ gender: 'uomo', weightKg: 75, heightCm: 175, age: 30 })
      );

      // Opening point 1 & 2: App (Allenati card + SettingsModal -> UserBiometricsModal)
      render(<App />);
      fireEvent.click(screen.getByRole('button', { name: /Profilo Kcal/i }));
      let bioDialog = screen.getByRole('dialog', { name: 'Profilo Atleta & Kcal' });
      fireEvent.change(within(bioDialog).getByLabelText('Peso corporeo in kg'), {
        target: { value: '88' }
      });
      fireEvent.click(within(bioDialog).getByRole('button', { name: 'Annulla' }));
      expect(screen.getByRole('button', { name: /Profilo Kcal/i })).toHaveTextContent('75 kg');

      // Open Settings -> open UserBiometricsModal stacked above SettingsModal
      fireEvent.click(screen.getByRole('button', { name: 'Impostazioni' }));
      const settingsDialog = screen.getByRole('dialog', { name: 'Impostazioni' });
      const settingsBtn = within(settingsDialog).getByRole('button', {
        name: 'Modifica dati biometrici'
      });
      settingsBtn.focus();
      fireEvent.click(settingsBtn);
      expect(getActiveModalStack()).toHaveLength(2);
      bioDialog = screen.getByRole('dialog', { name: 'Profilo Atleta & Kcal' });
      fireEvent.change(within(bioDialog).getByLabelText('Peso corporeo in kg'), {
        target: { value: '84' }
      });
      fireEvent.click(within(bioDialog).getByRole('button', { name: 'Salva' }));

      // SettingsModal remains open & reflects saved profile
      expect(getActiveModalStack()).toHaveLength(1);
      expect(
        within(screen.getByRole('dialog', { name: 'Impostazioni' })).getByText(/84 kg/)
      ).toBeInTheDocument();

      cleanup();
      localStorage.setItem(
        STORAGE_KEYS.USER_BIOMETRICS,
        JSON.stringify({ gender: 'uomo', weightKg: 75, heightCm: 175, age: 30 })
      );

      // Opening point 3: ActiveWorkoutView (Finish Confirm -> Dettaglio kcal -> UserBiometricsModal)
      const ActiveHarness: React.FC = () => {
        const { startEmptyWorkout, activeSession } = useWorkout();
        return (
          <div>
            <button type="button" onClick={() => startEmptyWorkout()}>
              Avvia Vuota
            </button>
            {activeSession && <ActiveWorkoutView />}
          </div>
        );
      };

      renderWithProviders(<ActiveHarness />);
      fireEvent.click(screen.getByRole('button', { name: 'Avvia Vuota' }));
      fireEvent.click(screen.getByRole('button', { name: /^Termina$/i }));
      const finishAlert = screen.getByRole('alertdialog', { name: 'Ottimo lavoro!' });
      fireEvent.click(within(finishAlert).getByRole('button', { name: /Dettaglio kcal/i }));

      expect(getActiveModalStack()).toHaveLength(2);
      const activeBioDialog = screen.getByRole('dialog', { name: 'Stima Consumo Calorico' });
      fireEvent.change(within(activeBioDialog).getByLabelText('Peso corporeo in kg'), {
        target: { value: '95' }
      });
      fireEvent.click(within(activeBioDialog).getByRole('button', { name: 'Annulla' }));
      expect(getActiveModalStack()).toHaveLength(1);
      expect(screen.getByRole('button', { name: /Dettaglio kcal/i })).toHaveTextContent('75kg');

      // Save weight = 95 updates Finish dialog summary immediately
      fireEvent.click(screen.getByRole('button', { name: /Dettaglio kcal/i }));
      fireEvent.change(screen.getByLabelText('Peso corporeo in kg'), {
        target: { value: '95' }
      });
      fireEvent.click(screen.getByRole('button', { name: 'Salva' }));
      expect(screen.getByRole('button', { name: /Dettaglio kcal/i })).toHaveTextContent('95kg');
    });
  });

  describe('C. RoutineEditorModal — Bugfix pulsante cestino header e integrità tab/struttura', () => {
    it('non cambia editorTab al click sul cestino, preserva tab e contenuto su Annulla/Esc ed elimina solo su conferma', () => {
      const routine = makeTestRoutine({ title: 'Scheda Forza Lunedì' });
      const initialSuperSetOrder = routine.superSets.map(s => s.id);
      const onClose = vi.fn();

      const EditorHarness: React.FC = () => {
        const [isOpen, setIsOpen] = useState(true);
        const { routines } = useWorkout();
        return (
          <div>
            <span data-testid="routine-exists">
              {String(routines.some(r => r.id === DEFAULT_WEEKLY_ROUTINES[0].id))}
            </span>
            <RoutineEditorModal
              isOpen={isOpen}
              routine={DEFAULT_WEEKLY_ROUTINES[0]}
              onClose={() => {
                setIsOpen(false);
                onClose();
              }}
            />
          </div>
        );
      };

      renderWithProviders(<EditorHarness />);

      // User edits title while on "Struttura" tab
      const dialog = screen.getByRole('dialog');
      const titleInput = dialog.querySelector('input[type="text"]') as HTMLInputElement;
      expect(titleInput).toBeTruthy();
      fireEvent.change(titleInput, { target: { value: 'Titolo Modificato Struttura' } });

      // Click header trash button while on "Struttura"
      const headerDeleteBtn = within(dialog).getByRole('button', { name: 'Elimina scheda' });
      headerDeleteBtn.focus();
      fireEvent.click(headerDeleteBtn);

      // ConfirmDialog opens WITHOUT switching away from "Struttura"
      const confirmDialog = screen.getByRole('alertdialog', { name: 'Eliminare questa scheda?' });
      expect(confirmDialog).toHaveAttribute('aria-modal', 'true');
      expect(getActiveModalStack()).toHaveLength(2);

      // Cancel keeps editor open on "Struttura" with modified title intact and original tab content visible
      fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Annulla' }));
      expect(getActiveModalStack()).toHaveLength(1);
      expect(document.activeElement).toBe(headerDeleteBtn);
      const titleInputAfterCancel = screen
        .getByRole('dialog')
        .querySelector('input[type="text"]') as HTMLInputElement;
      expect(titleInputAfterCancel.value).toBe('Titolo Modificato Struttura');
      // Still on Struttura tab (NOT switched to Cardio)
      expect(screen.queryByText(/Modulo Cardio Settimanale/i)).not.toBeInTheDocument();

      // Switch to Metcon tab, click header trash, cancel with Escape -> stays on Metcon
      fireEvent.click(screen.getByRole('button', { name: /Metcon \/ SEAL/i }));
      expect(screen.getByText(/Circuito Metcon \/ Conditioning/i)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Elimina scheda' }));
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(screen.getByText(/Circuito Metcon \/ Conditioning/i)).toBeInTheDocument();

      // Confirm deletion actually deletes routine and closes editor
      fireEvent.click(screen.getByRole('button', { name: 'Elimina scheda' }));
      fireEvent.click(screen.getByRole('button', { name: 'Sì, Elimina' }));
      expect(screen.getByTestId('routine-exists')).toHaveTextContent('false');
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(initialSuperSetOrder.length).toBeGreaterThan(0);
    });
  });

  describe('D. Pulizia timer/lifecycle e conferme unificate (ActiveWorkout, Cardio, Routines, App)', () => {
    it('pulisce i timer su chiusura/smontaggio senza warning React né notifiche persistenti/duplicate', () => {
      vi.useFakeTimers();
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      // 1. MetconGeneratorModal timers cleared on unmount/close
      const { unmount: unmountGen } = renderWithProviders(
        <MetconGeneratorModal isOpen={true} onClose={vi.fn()} />
      );
      fireEvent.click(screen.getByRole('button', { name: /Genera Nuovo/i }));
      fireEvent.click(screen.getByRole('button', { name: 'Salva' }));
      unmountGen();
      act(() => {
        vi.advanceTimersByTime(5000);
      });

      // 2. NavySealWodsModal timer cleared on unmount
      const { unmount: unmountWods } = renderWithProviders(
        <NavySealWodsModal isOpen={true} onClose={vi.fn()} />
      );
      fireEvent.click(screen.getAllByRole('button', { name: /In Scheda/i })[0]);
      unmountWods();
      act(() => {
        vi.advanceTimersByTime(5000);
      });

      // 3. RoutineEditorModal banner timer cleared on close/unmount
      const { unmount: unmountEditor } = renderWithProviders(
        <RoutineEditorModal
          isOpen={true}
          routine={DEFAULT_WEEKLY_ROUTINES[0]}
          onClose={vi.fn()}
        />
      );
      fireEvent.click(screen.getByRole('button', { name: /Aggiungi Coppia Super Serie/i }));
      unmountEditor();
      act(() => {
        vi.advanceTimersByTime(5000);
      });

      // No React state-update-after-unmount warnings
      const reactUnmountWarnings = consoleErrorSpy.mock.calls.filter(args =>
        args.join(' ').toLowerCase().includes('unmounted')
      );
      expect(reactUnmountWarnings).toHaveLength(0);
    });

    it('ActiveCardioWorkoutView, RoutinesView e App usano ConfirmDialog accessibile per le azioni critiche', () => {
      // 1. ActiveCardioWorkoutView Finish & Discard ConfirmDialog
      const CardioHarness: React.FC = () => {
        const { startCardioWorkout, activeSession } = useWorkout();
        return (
          <div>
            <button
              type="button"
              onClick={() =>
                startCardioWorkout({
                  activity: 'vogatore',
                  activityLabel: 'Vogatore',
                  mode: 'steady',
                  targetDurationMin: 20
                })
              }
            >
              Avvia Cardio
            </button>
            <span data-testid="cardio-active">{String(Boolean(activeSession))}</span>
            {activeSession && <ActiveCardioWorkoutView />}
          </div>
        );
      };

      renderWithProviders(<CardioHarness />);
      fireEvent.click(screen.getByRole('button', { name: 'Avvia Cardio' }));
      expect(screen.getByTestId('cardio-active')).toHaveTextContent('true');

      fireEvent.click(screen.getByRole('button', { name: /Termina/i }));
      const cardioFinishDialog = screen.getByRole('alertdialog', {
        name: 'Terminare la Seduta Cardio?'
      });
      expect(cardioFinishDialog).toHaveAttribute('aria-modal', 'true');
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /Annulla/i }));
      const cardioDiscardDialog = screen.getByRole('alertdialog', {
        name: 'Annullare questo allenamento?'
      });
      fireEvent.click(within(cardioDiscardDialog).getByRole('button', { name: 'Elimina Sessione' }));
      expect(screen.getByTestId('cardio-active')).toHaveTextContent('false');

      cleanup();

      // 2. RoutinesView delete routine ConfirmDialog
      renderWithProviders(<RoutinesView onStartSession={vi.fn()} />);
      const firstRoutineTitle = DEFAULT_WEEKLY_ROUTINES[0].title;
      const deleteBtn = screen.getByRole('button', { name: `Elimina ${firstRoutineTitle}` });
      deleteBtn.focus();
      fireEvent.click(deleteBtn);
      const deleteRoutineDialog = screen.getByRole('alertdialog', {
        name: 'Eliminare questa scheda?'
      });
      fireEvent.click(within(deleteRoutineDialog).getByRole('button', { name: 'Annulla' }));
      expect(document.activeElement).toBe(deleteBtn);
      expect(screen.getByText(firstRoutineTitle)).toBeInTheDocument();

      cleanup();

      // 3. App inline Stop Progression uses ConfirmDialog
      localStorage.setItem(
        STORAGE_KEYS.ACTIVE_PROGRESSION,
        JSON.stringify({
          id: 'prog_test_u4b',
          approachId: 'tidow_distribuito',
          approachName: 'Thibaudeau — Ciclo Forza Distribuito',
          startedAt: new Date().toISOString(),
          totalWeeks: 6,
          daysPerWeek: 2,
          currentWeek: 1,
          currentDayInWeek: 1,
          status: 'active',
          lifts: [
            {
              variantId: 'back_squat',
              variantName: 'Back squat con bilanciere',
              current1RM: 100,
              target1RM: 110,
              stepKg: 2.5,
              roundingMode: 'auto'
            }
          ],
          completedSessions: []
        })
      );

      render(<App />);
      const stopCardBtn = screen.getByRole('button', { name: /^Interrompi$/i });
      fireEvent.click(stopCardBtn);
      const stopDialog = screen.getByRole('alertdialog', {
        name: 'Interrompere la progressione?'
      });
      fireEvent.click(within(stopDialog).getByRole('button', { name: 'Annulla' }));
      expect(screen.getByText(/Piano & Obiettivi/i)).toBeInTheDocument();
    });
  });

  describe('STOR-01 — Rimozione duplicato Azzera PR da Storico e pulizia timer backup', () => {
    it('rimuove Azzera PR e copy 0 kg da WorkoutHistoryView Backup modal, mantiene Backup/Restore e pulisce il timer su unmount', () => {
      const historyRender = renderWithProviders(<WorkoutHistoryView />);

      fireEvent.click(screen.getByRole('button', { name: /Backup/i }));
      const backupModal = screen.getByRole('dialog', { name: 'Backup e ripristino' });
      expect(backupModal).toBeInTheDocument();

      // Duplicato rimosso completamente
      expect(within(backupModal).queryByRole('button', { name: /Azzera tutti i record/i })).not.toBeInTheDocument();
      expect(within(backupModal).queryByText(/Azzera tutti i record \(PR\)/i)).not.toBeInTheDocument();
      expect(screen.queryByRole('alertdialog', { name: /Azzerare tutti i PR/i })).not.toBeInTheDocument();
      expect(screen.queryByText(/0 kg/)).not.toBeInTheDocument();

      // Export backup continua a funzionare nella modale
      let exportedJson = '';
      const Probe = () => {
        const { createBackupExport } = useWorkout();
        React.useEffect(() => {
          const res = createBackupExport();
          if (res.ok) exportedJson = res.json;
        }, [createBackupExport]);
        return null;
      };
      const probeRender = renderWithProviders(<Probe />);
      expect(exportedJson.length).toBeGreaterThan(20);
      probeRender.unmount();

      // Ripristino backup: avvia timer 1500ms, ma unmount prima della scadenza lo annulla senza errori
      vi.useFakeTimers();
      const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
      const textarea = within(backupModal).getByPlaceholderText(/Seleziona un file \.json/i);
      fireEvent.change(textarea, { target: { value: exportedJson } });
      fireEvent.click(within(backupModal).getByRole('button', { name: /Verifica backup prima del ripristino/i }));
      fireEvent.click(within(backupModal).getByRole('button', { name: /Sostituisci dati/i }));

      expect(
        within(backupModal).getByText(/Backup ripristinato con successo: dati e stato app aggiornati\./i)
      ).toBeInTheDocument();

      historyRender.unmount();
      expect(clearTimeoutSpy).toHaveBeenCalled();

      act(() => {
        vi.advanceTimersByTime(2000);
      });
      clearTimeoutSpy.mockRestore();
      vi.useRealTimers();

      // Pesi & PR resta l'unico punto autorevole per Azzera PR
      renderWithProviders(<WeightTrackingView />);
      expect(screen.getByRole('button', { name: /Azzera PR/i })).toBeInTheDocument();
    });
  });
});
