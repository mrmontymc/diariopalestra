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
import { ActiveWorkoutView } from '../components/ActiveWorkoutView';
import { MetconWorkspaceModal } from '../components/MetconWorkspaceModal';
import { MetconSection } from '../components/MetconSection';
import { RoutineEditorModal } from '../components/RoutineEditorModal';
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
import {
  ALL_CROSSFIT_WODS,
  NAVY_SEAL_WORKOUTS,
  toNavySealMetconConfig,
  toNavySealMetconResultLog
} from '../data/navySealWorkouts';
import {
  MetconResultLog,
  WorkoutRoutine,
  WorkoutSessionLog
} from '../types/workout';
import { validateAndParseBackup } from '../utils/backupService';
import { generateRandomMetcon, toMetconConfig, toMetconResultLog } from '../utils/metconGenerator';
import {
  computeTabataSnapshot,
  formatMetconMovementMeta,
  getTabataTotalDurationSec,
  syncMovementWeightInRepsText
} from '../utils/metconTiming';
import { STORAGE_KEYS } from '../utils/storagePersistence';
import { createMetconInventoryFromPreset } from '../utils/metconInventory';
import { writePersistedMetconInventory } from '../utils/metconInventoryStorage';

const BASE_TIME = 1_730_300_000_000;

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

describe('IRONTRACK U.4-C — Consolidamento Metcon/WOD, timer persistente e integrità esecuzione', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(BASE_TIME);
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

  describe('A. Punto di accesso unico Metcon/WOD, hub 3 strumenti, LIFO e chiusura coordinata', () => {
    it('espone un solo ingresso Metcon & WOD in Allenati, nessun duplicato in Schede, e tutti e 3 gli strumenti nell hub', () => {
      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
      renderWithProviders(<App />);

      // In Allenati è presente il punto d'ingresso unificato Metcon & WOD
      const hubTrigger = screen.getByRole('button', { name: 'Apri Metcon & WOD' });
      expect(hubTrigger).toBeInTheDocument();

      // Verifica che in Schede non ci sia più la doppia barra WOD/Genera Metcon
      fireEvent.click(screen.getByRole('button', { name: 'Schede' }));
      expect(screen.queryByText('Catalogo WOD')).not.toBeInTheDocument();
      expect(screen.queryByText('Genera Metcon')).not.toBeInTheDocument();

      // Torna su Allenati e apri Workspace unificato
      fireEvent.click(screen.getByRole('button', { name: 'Allenati' }));
      fireEvent.click(screen.getByRole('button', { name: 'Apri Metcon & WOD' }));

      const workspace = screen.getByRole('dialog', { name: 'Metcon & WOD' });
      expect(within(workspace).getByRole('tab', { name: /Genera/i })).toBeInTheDocument();
      expect(within(workspace).getByRole('tab', { name: /Catalogo WOD/i })).toBeInTheDocument();
      expect(within(workspace).getByRole('tab', { name: /Crea \/ Modifica/i })).toBeInTheDocument();
      expect(getActiveModalStack()).toHaveLength(1);

      // Apertura Inventario METCON spinge un layer LIFO e Escape ritorna pulito al Workspace
      fireEvent.click(within(workspace).getByRole('button', { name: /Modifica/i }));
      expect(getActiveModalStack()).toHaveLength(2);
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(getActiveModalStack()).toHaveLength(1);

      // Genera una proposta, passa in Crea / Modifica e avvia sessione -> chiusura pulita
      fireEvent.click(within(workspace).getByRole('button', { name: /Genera proposta/i }));
      fireEvent.click(within(workspace).getByRole('tab', { name: /Crea \/ Modifica/i }));
      expect(getActiveModalStack()).toHaveLength(1);
      fireEvent.click(within(workspace).getByRole('button', { name: /Avvia sessione/i }));

      expect(getActiveModalStack()).toHaveLength(0);
      expect(getAllBackdrops()).toHaveLength(0);
      expect(getBodyScrollLockCount()).toBe(0);
      expect(document.body.style.overflow).toBe('');
      expect(document.querySelector('[inert]')).toBeNull();
      expect(screen.getByText('Termina')).toBeInTheDocument();
    });

    it('avvia dal Catalogo WOD dentro MetconWorkspaceModal chiudendo tutto lo stack in modo pulito e senza mutazioni parziali su annulla', () => {
      renderWithProviders(<App />);

      // Flusso Catalogo -> Usa WOD -> Crea / Modifica -> Chiudi senza avviare
      fireEvent.click(screen.getByRole('button', { name: 'Apri Metcon & WOD' }));
      let workspace = screen.getByRole('dialog', { name: 'Metcon & WOD' });
      fireEvent.click(within(workspace).getByRole('tab', { name: /Catalogo WOD/i }));
      expect(getActiveModalStack()).toHaveLength(1);

      fireEvent.click(within(workspace).getByTestId('catalog-wod-card-cf_fran'));
      fireEvent.click(within(workspace).getByRole('button', { name: /Usa questo WOD/i }));
      fireEvent.click(within(workspace).getByRole('tab', { name: /Crea \/ Modifica/i }));
      expect(within(workspace).getByTestId('workspace-editor-title')).toHaveValue('CrossFit: Fran');

      // Chiudi prima di avviare: nessuna seduta creata
      fireEvent.click(within(workspace).getByRole('button', { name: 'Chiudi Metcon' }));
      expect(getActiveModalStack()).toHaveLength(0);
      expect(localStorage.getItem(STORAGE_KEYS.ACTIVE_SESSION)).toBeNull();

      // Riapri, seleziona un WOD dal Catalogo e avvia sessione
      fireEvent.click(screen.getByRole('button', { name: 'Apri Metcon & WOD' }));
      workspace = screen.getByRole('dialog', { name: 'Metcon & WOD' });
      fireEvent.click(within(workspace).getByRole('tab', { name: /Catalogo WOD/i }));
      fireEvent.click(within(workspace).getByTestId('catalog-wod-card-cf_cindy'));
      fireEvent.click(within(workspace).getByRole('button', { name: /Usa questo WOD/i }));
      fireEvent.click(within(workspace).getByRole('button', { name: /Avvia sessione/i }));

      expect(getActiveModalStack()).toHaveLength(0);
      expect(getAllBackdrops()).toHaveLength(0);
      expect(getBodyScrollLockCount()).toBe(0);
      expect(screen.getByText('Termina')).toBeInTheDocument();
    });

    it('non crea un metconLog fantasma in ActiveWorkoutView finché il circuito non viene applicato', () => {
      let workoutRef: ReturnType<typeof useWorkout> | null = null;
      const Harness: React.FC = () => {
        const workout = useWorkout();
        workoutRef = workout;
        return (
          <div>
            <button type="button" onClick={() => workout.startEmptyWorkout('Sessione Vuota')}>
              Avvia Vuota
            </button>
            {workout.activeSession && <ActiveWorkoutView />}
          </div>
        );
      };

      renderWithProviders(<Harness />);
      fireEvent.click(screen.getByText('Avvia Vuota'));
      fireEvent.click(screen.getByText('Metcon'));
      fireEvent.click(screen.getByText('Crea o Configura Metcon'));

      expect(screen.getByRole('dialog', { name: 'Metcon della Sessione' })).toBeInTheDocument();
      expect(workoutRef!.activeSession?.metconLog).toBeUndefined();

      // Chiudi senza applicare -> metconLog resta undefined
      fireEvent.click(screen.getByRole('button', { name: 'Chiudi Metcon' }));
      expect(workoutRef!.activeSession?.metconLog).toBeUndefined();
    });
  });

  describe('B. Timer Metcon persistente tra tab principali, zero write continui su localStorage e cleanup', () => {
    it('continua a scorrere attraversando Allenati -> Schede -> Pesi & PR -> Storico -> Guida -> Allenati senza scritture al secondo in localStorage', () => {
      renderWithProviders(<App />);

      // Avvia un AMRAP 10' dal Workspace -> Crea / Modifica
      fireEvent.click(screen.getByRole('button', { name: 'Apri Metcon & WOD' }));
      const workspace = screen.getByRole('dialog', { name: 'Metcon & WOD' });
      fireEvent.click(within(workspace).getByRole('tab', { name: /Crea \/ Modifica/i }));
      fireEvent.click(within(workspace).getByTestId('workspace-editor-create-draft'));
      fireEvent.change(within(workspace).getByLabelText('Durata in minuti'), {
        target: { value: '10' }
      });
      fireEvent.click(within(workspace).getByTestId('workspace-editor-add-movement'));
      const picker = screen.getByRole('dialog', { name: /Aggiungi esercizio al Metcon/i });
      const firstExercise = within(picker).getAllByRole('button').find(b =>
        /Squat|Push|Burpee|Panca|Trazioni|Rematore/i.test(b.textContent || '')
      );
      fireEvent.click(firstExercise!);
      fireEvent.click(within(workspace).getByRole('button', { name: /Avvia sessione/i }));

      // Vai al sub-tab Metcon e avvia AMRAP
      fireEvent.click(screen.getByText('Metcon'));
      fireEvent.click(screen.getByText('Avvia AMRAP'));

      act(() => {
        vi.advanceTimersByTime(10_000);
      });
      expect(screen.getByText('9:50')).toBeInTheDocument();

      // Spy su localStorage.setItem mentre il timer gira attraverso tutte le tab principali
      const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
      const countActiveSessionWrites = () =>
        setItemSpy.mock.calls.filter(([key]) => key === STORAGE_KEYS.ACTIVE_SESSION).length;
      const writesBeforeNav = countActiveSessionWrites();

      fireEvent.click(screen.getByRole('button', { name: 'Schede' }));
      act(() => {
        vi.advanceTimersByTime(20_000);
      });

      fireEvent.click(screen.getByRole('button', { name: 'Pesi & PR' }));
      act(() => {
        vi.advanceTimersByTime(20_000);
      });

      fireEvent.click(screen.getByRole('button', { name: 'Storico' }));
      act(() => {
        vi.advanceTimersByTime(20_000);
      });

      fireEvent.click(screen.getByRole('button', { name: 'Guida' }));
      act(() => {
        vi.advanceTimersByTime(20_000);
      });

      // Zero scritture per-secondo su activeSession durante 80s di background navigation
      expect(countActiveSessionWrites() - writesBeforeNav).toBe(0);

      // Torna su Allenati -> sub-tab Metcon: 10s + 80s = 90s trascorsi -> 8:30 rimanenti
      fireEvent.click(screen.getByRole('button', { name: 'Allenati' }));
      fireEvent.click(screen.getByText('Metcon'));
      expect(screen.getByText('Pausa')).toBeInTheDocument();
      expect(screen.getByText('8:30')).toBeInTheDocument();

      // Pausa e ripresa senza salti o intervalli duplicati
      fireEvent.click(screen.getByText('Pausa'));
      act(() => {
        vi.advanceTimersByTime(30_000);
      });
      expect(screen.getByText('8:30')).toBeInTheDocument();

      fireEvent.click(screen.getByText('Avvia AMRAP'));
      act(() => {
        vi.advanceTimersByTime(5_000);
      });
      expect(screen.getByText('8:25')).toBeInTheDocument();
    });

    it('completa automaticamente il timer al raggiungimento del time cap anche mentre utente è su un altro tab principale e termina pulito', () => {
      renderWithProviders(<App />);

      // Avvia un AMRAP da 5 minuti dal Workspace
      fireEvent.click(screen.getByRole('button', { name: 'Apri Metcon & WOD' }));
      const workspace = screen.getByRole('dialog', { name: 'Metcon & WOD' });
      fireEvent.click(within(workspace).getByRole('tab', { name: /Crea \/ Modifica/i }));
      fireEvent.click(within(workspace).getByTestId('workspace-editor-create-draft'));
      fireEvent.change(within(workspace).getByLabelText('Durata in minuti'), {
        target: { value: '5' }
      });
      fireEvent.click(within(workspace).getByTestId('workspace-editor-add-movement'));
      const picker = screen.getByRole('dialog', { name: /Aggiungi esercizio al Metcon/i });
      const firstExercise = within(picker).getAllByRole('button').find(b =>
        /Squat|Push|Burpee|Panca|Trazioni|Rematore/i.test(b.textContent || '')
      );
      fireEvent.click(firstExercise!);
      fireEvent.click(within(workspace).getByRole('button', { name: /Avvia sessione/i }));

      fireEvent.click(screen.getByText('Metcon'));
      fireEvent.click(screen.getByText('Avvia AMRAP'));

      // Naviga fuori su Storico e lascia scadere i 300 secondi
      fireEvent.click(screen.getByRole('button', { name: 'Storico' }));
      act(() => {
        vi.advanceTimersByTime(305_000);
      });

      // Torna su Allenati -> Metcon: auto-completato e timer fermo a 0:00
      fireEvent.click(screen.getByRole('button', { name: 'Allenati' }));
      fireEvent.click(screen.getByText('Metcon'));
      expect(screen.getByText('0:00')).toBeInTheDocument();
      expect(screen.getByText('Avvia AMRAP')).toBeInTheDocument();

      // Abbandona allenamento: nessuna scrittura fantasma dopo la chiusura
      const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
      fireEvent.click(screen.getByTitle('Abbandona allenamento'));
      fireEvent.click(screen.getByRole('button', { name: 'Abbandona' }));
      const callsAfterDiscard = setItemSpy.mock.calls.length;

      act(() => {
        vi.advanceTimersByTime(10_000);
      });
      expect(setItemSpy.mock.calls.length).toBe(callsAfterDiscard);
    });
  });

  describe('C1. EMOM e emomIntervalSec end-to-end e compatibilità legacy', () => {
    it('propaga emomIntervalSec da generatore, catalogo, RoutineEditorModal, ActiveSession, Customizer, saveSessionAsRoutine e backup', () => {
      // 1. Generatore -> Config & ResultLog (e preserva undefined se non valorizzato)
      const generated = generateRandomMetcon({
        preferredType: 'emom',
        durationMin: 12,
        inventory: createMetconInventoryFromPreset('full_gym')
      });
      const genWithInterval = { ...generated, emomIntervalSec: 45 };
      expect(toMetconConfig(genWithInterval).emomIntervalSec).toBe(45);
      expect(toMetconConfig({ ...generated, emomIntervalSec: undefined }).emomIntervalSec).toBeUndefined();
      expect(toMetconResultLog(genWithInterval).emomIntervalSec).toBe(45);

      // 2. Catalogo WOD -> Config & ResultLog
      const chelsea = ALL_CROSSFIT_WODS.find(w => w.type === 'emom')!;
      expect(chelsea.emomIntervalSec).toBe(60);
      expect(toNavySealMetconConfig(chelsea).emomIntervalSec).toBe(60);
      expect(toNavySealMetconResultLog(chelsea).emomIntervalSec).toBe(60);

      // 3. Backup validator accetta sia legacy senza emomIntervalSec sia con emomIntervalSec
      const defaultsFallback = {
        userProfile: { weightKg: 80, heightCm: 180, age: 30, gender: 'uomo' as const },
        uiTheme: 'dark' as const,
        playedVolleyballFriday: false,
        prsResetAt: null
      };
      const legacyPayload = {
        format: 'irontrack-backup',
        schemaVersion: 1,
        exportedAt: new Date(BASE_TIME).toISOString(),
        appVersion: '0.0.0',
        data: {
          routines: [
            {
              ...DEFAULT_WEEKLY_ROUTINES[0],
              metcon: {
                id: 'm_legacy',
                title: 'Legacy EMOM',
                type: 'emom',
                durationSec: 540,
                targetRounds: 3,
                instructions: '',
                movements: [{ name: 'Swing', repsOrDist: '12 reps' }]
              }
            }
          ],
          variants: [],
          variantWeights: {},
          sessionLogs: [],
          activeSession: null,
          userProfile: { weightKg: 80, heightCm: 180, age: 30, gender: 'uomo' },
          preferences: { uiTheme: 'dark', playedVolleyballFriday: false, prsResetAt: null },
          progressions: { activeProgression: null }
        }
      };
      const legacyValidation = validateAndParseBackup(JSON.stringify(legacyPayload), defaultsFallback);
      expect(legacyValidation.ok).toBe(true);

      const enrichedPayload = {
        ...legacyPayload,
        data: {
          ...legacyPayload.data,
          routines: [
            {
              ...legacyPayload.data.routines[0],
              metcon: { ...legacyPayload.data.routines[0].metcon, emomIntervalSec: 90 }
            }
          ]
        }
      };
      const enrichedValidation = validateAndParseBackup(
        JSON.stringify(enrichedPayload),
        defaultsFallback
      );
      expect(enrichedValidation.ok).toBe(true);
      if (enrichedValidation.ok) {
        expect(enrichedValidation.payload.backup.data.routines[0].metcon?.emomIntervalSec).toBe(90);
      }
    });

    it('salva e riusa emomIntervalSec in RoutineEditorModal, startWorkout, MetconCustomizerModal e saveSessionAsRoutine senza inventare default arbitrari', () => {
      let workoutRef: ReturnType<typeof useWorkout> | null = null;
      const baseRoutine: WorkoutRoutine = {
        ...DEFAULT_WEEKLY_ROUTINES[0],
        id: 'routine_emom_test',
        title: 'EMOM Personalizzata',
        metcon: {
          id: 'mc_emom_1',
          title: 'EMOM 45s',
          type: 'emom',
          durationSec: 240,
          targetRounds: 4,
          instructions: 'Ritmo costante',
          movements: [{ name: 'Kettlebell Swing', repsOrDist: '12 reps', weightKg: 20 }]
        }
      };

      const Harness: React.FC = () => {
        const workout = useWorkout();
        workoutRef = workout;
        const [editingOpen, setEditingOpen] = useState(true);
        const [customizerOpen, setCustomizerOpen] = useState(false);

        return (
          <div>
            <RoutineEditorModal
              isOpen={editingOpen}
              routine={baseRoutine}
              onClose={() => setEditingOpen(false)}
            />
            <button
              type="button"
              onClick={() => {
                workout.startWorkout('routine_emom_test');
              }}
            >
              Start EMOM Routine
            </button>
            <button type="button" onClick={() => setCustomizerOpen(true)}>
              Open Customizer
            </button>
            {workout.activeSession?.metconLog && (
              <MetconWorkspaceModal
                isOpen={customizerOpen}
                contextMode="executed"
                session={workout.activeSession}
                existingMetcon={workout.activeSession.metconLog}
                initialTab="edit"
                onClose={() => setCustomizerOpen(false)}
                onUpdateActiveSessionMetcon={updated => {
                  workout.updateActiveSession(prev => ({ ...prev, metconLog: updated }));
                  setCustomizerOpen(false);
                }}
              />
            )}
          </div>
        );
      };

      renderWithProviders(<Harness />);
      act(() => {
        workoutRef!.addRoutine(baseRoutine);
      });

      // Nel RoutineEditorModal -> MetconWorkspaceModal, imposta frazione 90s, applica e salva scheda
      fireEvent.click(screen.getByRole('button', { name: /Metcon \/ WOD/i }));
      fireEvent.click(screen.getByTestId('routine-edit-metcon-workspace'));
      const workspace = screen.getByRole('dialog', { name: 'Metcon della Scheda' });
      const editorSelect = within(workspace).getByLabelText('Frazione intervallo EMOM') as HTMLSelectElement;
      expect(editorSelect.value).toBe('60');

      fireEvent.change(editorSelect, { target: { value: '90' } });
      fireEvent.click(within(workspace).getByRole('button', { name: 'Applica alla scheda' }));
      fireEvent.click(screen.getByRole('button', { name: 'Salva Modifiche' }));

      expect(workoutRef!.routines.find(r => r.id === 'routine_emom_test')?.metcon?.emomIntervalSec).toBe(90);

      // Avvia sessione da scheda -> activeSession.metconLog.emomIntervalSec === 90
      fireEvent.click(screen.getByText('Start EMOM Routine'));
      expect(workoutRef!.activeSession?.metconLog?.emomIntervalSec).toBe(90);

      // Riapri nel Workspace -> preserva 90s -> cambia a 45s -> applica
      fireEvent.click(screen.getByText('Open Customizer'));
      const customizerSelect = screen.getByLabelText('Frazione intervallo EMOM') as HTMLSelectElement;
      expect(customizerSelect.value).toBe('90');
      fireEvent.change(customizerSelect, { target: { value: '45' } });
      fireEvent.click(screen.getByRole('button', { name: 'Applica alla sessione' }));
      expect(workoutRef!.activeSession?.metconLog?.emomIntervalSec).toBe(45);

      // saveSessionAsRoutine conserva emomIntervalSec === 45 nella nuova scheda
      let savedRoutine: WorkoutRoutine | null = null;
      act(() => {
        savedRoutine = workoutRef!.saveSessionAsRoutine(workoutRef!.activeSession!, {
          title: 'EMOM Salvata',
          dayKey: 'sab'
        });
      });
      expect(savedRoutine!.metcon?.emomIntervalSec).toBe(45);
    });
  });

  describe('C2. Tabata reale 20s lavoro / 10s recupero', () => {
    it('alterna lavoro 20s e recupero 10s con round accurati e durata coerente nei calcoli puri', () => {
      const defaultTabata = { timeCapSec: undefined, targetRounds: undefined };
      expect(getTabataTotalDurationSec(defaultTabata)).toBe(240);

      const t0 = computeTabataSnapshot(defaultTabata, 0);
      expect(t0.phase).toBe('work');
      expect(t0.phaseRemainingSec).toBe(20);
      expect(t0.currentRound).toBe(1);
      expect(t0.totalRounds).toBe(8);
      expect(t0.isCompleted).toBe(false);

      const t19 = computeTabataSnapshot(defaultTabata, 19);
      expect(t19.phase).toBe('work');
      expect(t19.phaseRemainingSec).toBe(1);
      expect(t19.currentRound).toBe(1);

      const t20 = computeTabataSnapshot(defaultTabata, 20);
      expect(t20.phase).toBe('rest');
      expect(t20.phaseRemainingSec).toBe(10);
      expect(t20.currentRound).toBe(1);

      const t29 = computeTabataSnapshot(defaultTabata, 29);
      expect(t29.phase).toBe('rest');
      expect(t29.phaseRemainingSec).toBe(1);
      expect(t29.currentRound).toBe(1);

      const t30 = computeTabataSnapshot(defaultTabata, 30);
      expect(t30.phase).toBe('work');
      expect(t30.phaseRemainingSec).toBe(20);
      expect(t30.currentRound).toBe(2);

      const tEnd = computeTabataSnapshot(defaultTabata, 240);
      expect(tEnd.isCompleted).toBe(true);
      expect(tEnd.phaseRemainingSec).toBe(0);
    });

    it('aggiorna la UI da lavoro 20s a recupero 10s, sopravvive al cambio tab e si ferma al completamento', () => {
      let workoutRef: ReturnType<typeof useWorkout> | null = null;
      const Harness: React.FC = () => {
        const workout = useWorkout();
        workoutRef = workout;
        return (
          <div>
            <button
              type="button"
              onClick={() =>
                workout.startMetconWorkout({
                  title: 'Tabata Sprint',
                  type: 'tabata',
                  movements: [{ name: 'Air Squat', repsOrDist: 'Max reps' }],
                  roundsCompleted: 0,
                  partialReps: 0,
                  elapsedTimeSec: 0,
                  timeCapSec: 60, // 2 round da 30s (20s/10s)
                  sensations: ''
                })
              }
            >
              Start Tabata
            </button>
            {workout.activeSession && <ActiveWorkoutView />}
          </div>
        );
      };

      renderWithProviders(<Harness />);
      fireEvent.click(screen.getByText('Start Tabata'));
      fireEvent.click(screen.getByText('Metcon'));

      expect(screen.getByText('Fase Lavoro · 20s')).toBeInTheDocument();
      expect(screen.getByText('Round 1 di 2')).toBeInTheDocument();
      expect(screen.getByTestId('tabata-phase-remaining').textContent).toBe('20s');

      fireEvent.click(screen.getByText('Avvia'));
      act(() => {
        vi.advanceTimersByTime(20_000);
      });

      expect(screen.getByText('Fase Recupero · 10s')).toBeInTheDocument();
      expect(screen.getByTestId('tabata-phase-remaining').textContent).toBe('10s');

      // Cambio tab su Cardio per 10s -> al ritorno su Metcon è già iniziato Round 2 in Fase Lavoro
      fireEvent.click(screen.getAllByText('Cardio')[0]);
      act(() => {
        vi.advanceTimersByTime(10_000);
      });
      fireEvent.click(screen.getByText('Metcon'));

      expect(screen.getByText('Fase Lavoro · 20s')).toBeInTheDocument();
      expect(screen.getByText('Round 2 di 2')).toBeInTheDocument();
      expect(screen.getByTestId('tabata-phase-remaining').textContent).toBe('20s');

      // Arrivo a completamento (altri 30s -> totale 60s)
      act(() => {
        vi.advanceTimersByTime(30_000);
      });

      expect(screen.getByText('Timer Tabata terminato')).toBeInTheDocument();
      expect(screen.getByText('Timer Terminato')).toBeInTheDocument();
      expect(workoutRef!.activeSession?.metconLog?.executionStatus).toBe('completed');
      expect(workoutRef!.activeSession?.metconLog?.activeTimerStartedAt).toBeUndefined();
      expect(workoutRef!.activeSession?.metconLog?.completionRecord).toMatchObject({
        timerOutcome: 'protocol_finished',
        completionState: 'unverified',
        evidenceKind: 'insufficient_evidence',
        manualConfirmationApplied: false
      });

      fireEvent.click(screen.getByRole('button', { name: 'Conferma completamento' }));
      expect(screen.getByText('Tabata confermato manualmente')).toBeInTheDocument();
      expect(workoutRef!.activeSession?.metconLog?.completionRecord).toMatchObject({
        timerOutcome: 'protocol_finished',
        completionState: 'completed',
        evidenceKind: 'user_confirmed',
        manualConfirmationApplied: true
      });
    });
  });

  describe('C3. Isolamento delle sensazioni dell atleta dalle note del template', () => {
    it('mantiene sensations vuoto su nuove sedute, non le sovrascrive a fine For Time e non le copia in instructions al salvataggio scheda', () => {
      const gen = generateRandomMetcon({
        durationMin: 10,
        inventory: createMetconInventoryFromPreset('full_gym')
      });
      const fromGen = toMetconResultLog(gen);
      expect(fromGen.sensations).toBe('');
      expect(fromGen.instructions).toBe(gen.instructions);

      const murph = NAVY_SEAL_WORKOUTS.find(w => w.id === 'seal_murph')!;
      const fromSeal = toNavySealMetconResultLog(murph);
      expect(fromSeal.sensations).toBe('');
      expect(fromSeal.instructions).toContain(murph.honoree);

      let workoutRef: ReturnType<typeof useWorkout> | null = null;
      const routineWithInstructions: WorkoutRoutine = {
        ...DEFAULT_WEEKLY_ROUTINES[0],
        id: 'routine_instr_test',
        title: 'For Time Test',
        metcon: {
          id: 'ft_1',
          title: '21-15-9 Test',
          type: 'for_time',
          durationSec: 600,
          targetRounds: 2,
          timeCapSec: 600,
          instructions: 'Mantieni tecnica pulita su tutti i giri',
          movements: [{ name: 'Thruster', repsOrDist: '10 reps', weightKg: 30 }]
        }
      };

      const Harness: React.FC = () => {
        const workout = useWorkout();
        workoutRef = workout;
        return (
          <div>
            <button type="button" onClick={() => workout.startWorkout('routine_instr_test')}>
              Avvia For Time
            </button>
            {workout.activeSession && <ActiveWorkoutView />}
          </div>
        );
      };

      renderWithProviders(<Harness />);
      act(() => {
        workoutRef!.addRoutine(routineWithInstructions);
      });

      fireEvent.click(screen.getByText('Avvia For Time'));
      fireEvent.click(screen.getByText('Metcon'));

      // Il campo sensazioni è vuoto e le note circuito sono renderizzate separatamente
      const sensationsInput = screen.getByPlaceholderText(
        'Es. 4 giri unbroken con 30kg sui thruster, fiato ok...'
      ) as HTMLInputElement;
      expect(sensationsInput.value).toBe('');
      expect(screen.getByText('Mantieni tecnica pulita su tutti i giri')).toBeInTheDocument();

      // L'atleta inserisce le sue sensazioni
      fireEvent.change(sensationsInput, { target: { value: 'Ottimo ritmo ma avambracci stanchi' } });

      // Completa tutti e 2 i giri For Time -> sensations NON viene sovrascritto!
      fireEvent.click(screen.getByText('Avvia Cronometro'));
      act(() => {
        vi.advanceTimersByTime(45_000);
      });
      fireEvent.click(screen.getByText('Completa Giro 1 di 2'));
      act(() => {
        vi.advanceTimersByTime(45_000);
      });
      fireEvent.click(screen.getByText(/Completa Ultimo Giro e Ferma Tempo/));

      expect(workoutRef!.activeSession?.metconLog?.finishedBeforeCap).toBe(true);
      expect(workoutRef!.activeSession?.metconLog?.sensations).toBe('Ottimo ritmo ma avambracci stanchi');

      // saveSessionAsRoutine non copia sensations in instructions della scheda!
      let savedRoutine: WorkoutRoutine | null = null;
      act(() => {
        savedRoutine = workoutRef!.saveSessionAsRoutine(workoutRef!.activeSession!, {
          title: 'Nuova For Time',
          dayKey: 'dom'
        });
      });
      expect(savedRoutine!.metcon?.instructions).toBe('Mantieni tecnica pulita su tutti i giri');
      expect(savedRoutine!.metcon?.instructions).not.toContain('avambracci stanchi');
    });

    it('non forza a completed un For Time incompleto quando applicato da MetconWorkspaceModal e preserva le sensations correnti', () => {
      let applied: MetconResultLog | null = null;
      const incomplete: MetconResultLog = {
        title: 'For Time Incompleto',
        type: 'for_time',
        movements: [{ name: 'Burpee', repsOrDist: '10 reps' }],
        roundsCompleted: 1,
        partialReps: 0,
        elapsedTimeSec: 60,
        targetRounds: 5,
        finishedBeforeCap: false,
        executionStatus: 'started',
        instructions: 'Note circuito originarie',
        sensations: 'Sensazioni atleta in corso'
      };

      renderWithProviders(
        <MetconWorkspaceModal
          isOpen={true}
          contextMode="executed"
          session={{
            id: 'sess_incomplete_ft',
            routineId: 'r_inc',
            routineTitle: 'Seduta Inc',
            date: '2026-10-30',
            startTime: BASE_TIME,
            durationSec: 0,
            completed: false,
            exerciseLogs: [],
            metconLog: incomplete,
            totalActualRestSec: 0,
            averageRestSec: 0,
            restPeriods: []
          }}
          existingMetcon={incomplete}
          initialTab="edit"
          onClose={() => {}}
          onUpdateActiveSessionMetcon={res => {
            applied = res;
          }}
        />
      );

      fireEvent.click(screen.getByRole('button', { name: 'Applica alla sessione' }));
      expect(applied).not.toBeNull();
      expect(applied!.executionStatus).toBe('started');
      expect(applied!.sensations).toBe('Sensazioni atleta in corso');
      expect(applied!.instructions).toBe('Note circuito originarie');
    });
  });

  describe('C4. Movimenti Metcon senza duplicazioni, sincronia testo/struttura e variantId sicuro', () => {
    it('non duplica peso, calorie o distanza in formatMetconMovementMeta, MetconSection e WorkoutHistoryView', () => {
      expect(
        formatMetconMovementMeta({
          repsOrDist: '12 rip (35 kg)',
          weightKg: 35
        })
      ).toBe('12 rip (35 kg)');

      expect(
        formatMetconMovementMeta({
          repsOrDist: '15 calorie',
          caloriesKcal: 15
        })
      ).toBe('15 calorie');

      expect(
        formatMetconMovementMeta(
          {
            repsOrDist: '1600 m',
            distanceMeters: 1600
          },
          { calorieUnit: 'kcal' }
        )
      ).toBe('1600 m');

      expect(
        formatMetconMovementMeta({
          repsOrDist: '10 ripetizioni',
          weightKg: 30
        })
      ).toBe('10 ripetizioni · 30 kg');

      const log: MetconResultLog = {
        title: 'Test No Dup',
        type: 'emom',
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        targetRounds: 3,
        emomIntervalSec: 60,
        sensations: 'Storico sensazioni',
        movements: [
          { name: 'Kettlebell Swing', repsOrDist: '12 rip (35 kg)', weightKg: 35 },
          { name: 'Air bike', repsOrDist: '15 calorie', caloriesKcal: 15 },
          { name: 'Corsa', repsOrDist: '1600 m', distanceMeters: 1600 }
        ]
      };

      renderWithProviders(
        <MetconSection metconLog={log} onUpdate={() => {}} onOpenCustomizer={() => {}} />
      );

      expect(screen.queryByText(/35 kg.*35 kg/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/15 calorie.*15 cal/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/1600 m.*1600 m/i)).not.toBeInTheDocument();
      expect(screen.getAllByText('12 rip (35 kg)').length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText('15 calorie')).toBeInTheDocument();
      expect(screen.getByText('1600 m')).toBeInTheDocument();

      cleanup();

      const legacySession: WorkoutSessionLog = {
        id: 'sess_nodup',
        routineId: 'metcon_custom',
        routineTitle: 'Metcon Storico',
        date: '2026-10-15',
        startTime: BASE_TIME - 10_000,
        endTime: BASE_TIME,
        durationSec: 900,
        completed: true,
        exerciseLogs: [],
        metconLog: {
          ...log,
          executionStatus: 'completed',
          roundsCompleted: 3
        },
        totalActualRestSec: 0,
        averageRestSec: 0,
        restPeriods: []
      };
      localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([legacySession]));

      renderWithProviders(<WorkoutHistoryView />);
      fireEvent.click(screen.getByText('Metcon Storico'));

      expect(screen.queryByText(/35 kg.*35 kg/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/15 calorie.*15 cal/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/1600 m.*1600 m/i)).not.toBeInTheDocument();
      expect(screen.getByText('"Storico sensazioni"')).toBeInTheDocument();
    });

    it('sincronizza il peso dentro repsOrDist, azzera variantId stantio al rename e gestisce variantId fuori catalogo senza reinterpretazioni', () => {
      // Sincronia diretta utility
      expect(
        syncMovementWeightInRepsText(
          { name: 'Swing', repsOrDist: '12 rip (35 kg)', weightKg: 35 },
          40
        )
      ).toBe('12 rip (40 kg)');

      // Nel Customizer: modifica peso su "12 rip (35 kg)" -> aggiorna testo a "12 rip (40 kg)";
      // rename manuale del movimento -> azzera variantId stantio;
      // movimento con variantId inesistente -> mostra badge "Fuori catalogo" e preserva variantId se non rinominato
      let applied: MetconResultLog | null = null;
      const syncMetcon: MetconResultLog = {
        title: 'Variant Sync Test',
        type: 'amrap',
        timeCapSec: 600,
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        sensations: '',
        movements: [
          {
            variantId: 'thruster_bilanciere',
            name: 'Thruster con bilanciere',
            repsOrDist: '12 rip (35 kg)',
            weightKg: 35
          },
          {
            variantId: 'legacy_deleted_variant_id',
            name: 'Movimento Storico Archiviato',
            repsOrDist: '10 reps'
          }
        ]
      };
      renderWithProviders(
        <MetconWorkspaceModal
          isOpen={true}
          contextMode="executed"
          session={{
            id: 'sess_sync',
            routineId: 'r_sync',
            routineTitle: 'Seduta Sync',
            date: '2026-10-30',
            startTime: BASE_TIME,
            durationSec: 0,
            completed: false,
            exerciseLogs: [],
            metconLog: syncMetcon,
            totalActualRestSec: 0,
            averageRestSec: 0,
            restPeriods: []
          }}
          existingMetcon={syncMetcon}
          initialTab="edit"
          onClose={() => {}}
          onUpdateActiveSessionMetcon={res => {
            applied = res;
          }}
        />
      );

      expect(screen.getByText('Fuori catalogo')).toBeInTheDocument();

      // Aggiorna peso del primo movimento da 35 a 40
      const weightInput = screen.getByLabelText('Carico movimento 1');
      fireEvent.focus(weightInput);
      fireEvent.change(weightInput, { target: { value: '40' } });
      fireEvent.blur(weightInput);
      expect(screen.getByDisplayValue('12 rip (40 kg)')).toBeInTheDocument();

      // Rinomina il primo movimento manualmente -> azzera variantId stantio
      const nameInput = screen.getByDisplayValue('Thruster con bilanciere');
      fireEvent.change(nameInput, { target: { value: 'Dumbbell Snatch Custom' } });

      fireEvent.click(screen.getByRole('button', { name: 'Applica alla sessione' }));
      expect(applied).not.toBeNull();
      expect(applied!.movements[0].name).toBe('Dumbbell Snatch Custom');
      expect(applied!.movements[0].weightKg).toBe(40);
      expect(applied!.movements[0].repsOrDist).toBe('12 rip (40 kg)');
      expect(applied!.movements[0].variantId).toBeUndefined();

      // Il secondo movimento fuori catalogo mantiene il suo nome e variantId originale senza reinterpretazioni
      expect(applied!.movements[1].name).toBe('Movimento Storico Archiviato');
      expect(applied!.movements[1].variantId).toBe('legacy_deleted_variant_id');
    });
  });
});
