// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActiveWorkoutView } from '../components/ActiveWorkoutView';
import { MetconWorkspaceModal } from '../components/MetconWorkspaceModal';
import { MetconSection } from '../components/MetconSection';
import { RoutineEditorModal } from '../components/RoutineEditorModal';
import { getActiveModalStack } from '../components/ui/modalStack';
import { HeartRateProvider } from '../context/HeartRateContext';
import { TabUiStateProvider } from '../context/TabUiStateContext';
import { ThemeProvider } from '../context/ThemeContext';
import { ToastProvider } from '../context/ToastContext';
import { useWorkout, WorkoutProvider } from '../context/WorkoutContext';
import { DEFAULT_WEEKLY_ROUTINES } from '../data/defaultProgram';
import type { MetconContextAnalysis } from '../types/metconContext';
import type { MetconResultLog, WorkoutRoutine, WorkoutSessionLog } from '../types/workout';
import * as metconContextAnalyzerModule from '../utils/metconContextAnalyzer';
import * as metconGeneratorModule from '../utils/metconGenerator';
import { createMetconInventoryFromPreset } from '../utils/metconInventory';
import { writePersistedMetconInventory } from '../utils/metconInventoryStorage';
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

function makeActiveSessionFixture(overrides?: Partial<WorkoutSessionLog>): WorkoutSessionLog {
  return {
    id: 'session_m3273_live',
    routineId: 'custom_free',
    routineTitle: 'Seduta Attiva M.3.2.7.3',
    date: '2026-12-19',
    startTime: Date.now() - 1200_000,
    durationSec: 1200,
    completed: false,
    totalActualRestSec: 90,
    averageRestSec: 90,
    restPeriods: [],
    exerciseLogs: [
      {
        variantId: 'back_squat',
        variantName: 'Back Squat Bilanciere',
        isFondamentale: true,
        isStandalone: true,
        sets: [
          {
            setNumber: 1,
            targetWeight: 100,
            actualWeight: 100,
            targetReps: 5,
            actualReps: 5,
            completed: true
          },
          {
            setNumber: 2,
            targetWeight: 100,
            actualWeight: 100,
            targetReps: 5,
            actualReps: 5,
            completed: false
          }
        ]
      }
    ],
    ...overrides
  };
}

function writeActiveSessionToStorage(session: WorkoutSessionLog) {
  localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION, JSON.stringify(session));
}

function makeRoutineFixture(overrides?: Partial<WorkoutRoutine>): WorkoutRoutine {
  const base = DEFAULT_WEEKLY_ROUTINES[0];
  return {
    ...base,
    id: 'routine_m3273_test',
    title: 'Scheda Test M.3.2.7.3',
    superSets: base.superSets.map(s => ({
      ...s,
      primary: { ...s.primary },
      secondary: { ...s.secondary }
    })),
    standaloneExercises: base.standaloneExercises ? [...base.standaloneExercises] : [],
    ...overrides
  };
}

describe('M.3.2.7.3 — Generazione contestuale executed in seduta attiva, separazione modalità e rifinitura UX mobile', () => {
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
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('T1: ActiveWorkoutView -> MetconWorkspaceModal usa analyzeMetconContext con mode="executed" e applica il WOD generato senza alterare le serie eseguite', () => {
    writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
    writeActiveSessionToStorage(makeActiveSessionFixture());
    const analyzeSpy = vi.spyOn(metconContextAnalyzerModule, 'analyzeMetconContext');
    const genSpy = vi.spyOn(metconGeneratorModule, 'generateRandomMetcon');

    let latestSession: WorkoutSessionLog | null = null;
    const Harness: React.FC = () => {
      const { activeSession } = useWorkout();
      latestSession = activeSession;
      if (!activeSession) return null;
      return <ActiveWorkoutView />;
    };

    renderWithProviders(<Harness />);

    fireEvent.click(screen.getByRole('button', { name: /Metcon/i }));
    fireEvent.click(screen.getByRole('button', { name: /Crea o Configura Metcon/i }));

    const dialog = screen.getByRole('dialog', { name: /Metcon della Sessione/i });
    fireEvent.click(within(dialog).getByRole('button', { name: /Genera proposta/i }));

    expect(analyzeSpy).toHaveBeenCalledTimes(1);
    const [contextInput] = analyzeSpy.mock.calls[0];
    expect(contextInput.mode).toBe('executed');
    if (contextInput.mode === 'executed') {
      expect(contextInput.session.id).toBe('session_m3273_live');
      expect(contextInput.context?.inventory?.presetId).toBe('full_gym');
    }

    expect(genSpy).toHaveBeenCalledTimes(1);
    const genOptions = genSpy.mock.calls[0]?.[0];
    expect(genOptions?.contextAnalysis?.identity.mode).toBe('executed');
    expect(genOptions?.contextAnalysis?.exercises).toHaveLength(1);
    expect(genOptions?.contextAnalysis?.exercises[0]?.variantId).toBe('back_squat');
    expect(genOptions?.contextAnalysis?.exercises[0]?.setsCompleted).toBe(1);

    const genResult = genSpy.mock.results[0]?.value as metconGeneratorModule.GeneratedMetcon;
    expect(genResult.status).toBe('complete');

    fireEvent.click(within(dialog).getByRole('button', { name: /Applica alla sessione/i }));
    const updatedSession = latestSession as WorkoutSessionLog | null;
    expect(updatedSession?.metconLog?.title).toBe(genResult.title);
    expect(updatedSession?.exerciseLogs[0]?.sets[0]?.completed).toBe(true);
    expect(updatedSession?.exerciseLogs[0]?.sets[0]?.actualWeight).toBe(100);
    expect(updatedSession?.exerciseLogs[0]?.sets[1]?.completed).toBe(false);
  });

  it('T2: MetconWorkspaceModal riceve lo stato aggiornato della seduta sia dopo completamento serie in ActiveWorkoutView sia su rerender a modale aperta', () => {
    writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
    const analyzeSpy = vi.spyOn(metconContextAnalyzerModule, 'analyzeMetconContext');

    // 2A: Completamento di una nuova serie in ActiveWorkoutView prima di generare
    writeActiveSessionToStorage(
      makeActiveSessionFixture({
        exerciseLogs: [
          {
            variantId: 'back_squat',
            variantName: 'Back Squat Bilanciere',
            isFondamentale: true,
            isStandalone: true,
            sets: [
              { setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: false },
              { setNumber: 2, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: false }
            ]
          }
        ]
      })
    );

    renderWithProviders(<ActiveWorkoutView />);

    fireEvent.click(screen.getByRole('button', { name: /Conferma Serie 1/i }));

    fireEvent.click(screen.getByRole('button', { name: /Metcon/i }));
    fireEvent.click(screen.getByRole('button', { name: /Crea o Configura Metcon/i }));
    const dialog = screen.getByRole('dialog', { name: /Metcon della Sessione/i });
    fireEvent.click(within(dialog).getByRole('button', { name: /Genera proposta/i }));

    expect(analyzeSpy).toHaveBeenCalledTimes(1);
    const analysisA = analyzeSpy.mock.results[0]?.value as MetconContextAnalysis;
    expect(analysisA.identity.mode).toBe('executed');
    expect(analysisA.exercises).toHaveLength(1);
    expect(analysisA.exercises[0]?.setsCompleted).toBe(1);

    // 2B: Aggiornamento della prop session mentre la modale MetconWorkspaceModal è già aperta
    cleanup();
    analyzeSpy.mockClear();
    const sessionBefore = makeActiveSessionFixture({
      exerciseLogs: [
        {
          variantId: 'back_squat',
          variantName: 'Back Squat Bilanciere',
          isFondamentale: true,
          isStandalone: true,
          sets: [{ setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: false }]
        }
      ]
    });
    const sessionAfter = makeActiveSessionFixture({
      exerciseLogs: [
        {
          variantId: 'back_squat',
          variantName: 'Back Squat Bilanciere',
          isFondamentale: true,
          isStandalone: true,
          sets: [{ setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true }]
        },
        {
          variantId: 'panca_piana',
          variantName: 'Panca Piana Bilanciere',
          isFondamentale: true,
          isStandalone: true,
          sets: [{ setNumber: 1, targetWeight: 80, actualWeight: 80, targetReps: 6, actualReps: 6, completed: true }]
        }
      ]
    });

    const view = renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        contextMode="executed"
        session={sessionBefore}
        onClose={vi.fn()}
        onUpdateActiveSessionMetcon={vi.fn()}
      />
    );

    view.rerender(
      <ThemeProvider>
        <ToastProvider>
          <TabUiStateProvider>
            <WorkoutProvider>
              <HeartRateProvider>
                <MetconWorkspaceModal
                  isOpen={true}
                  contextMode="executed"
                  session={sessionAfter}
                  onClose={vi.fn()}
                  onUpdateActiveSessionMetcon={vi.fn()}
                />
              </HeartRateProvider>
            </WorkoutProvider>
          </TabUiStateProvider>
        </ToastProvider>
      </ThemeProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: /Genera proposta/i }));
    expect(analyzeSpy).toHaveBeenCalledTimes(1);
    const analysisB = analyzeSpy.mock.results[0]?.value as MetconContextAnalysis;
    expect(analysisB.identity.mode).toBe('executed');
    expect(analysisB.exercises.map(e => e.variantId)).toEqual(['back_squat', 'panca_piana']);
  });

  it('T3: Flussi standalone in MetconWorkspaceModal usano mode="standalone" e MAI mode="executed"', () => {
    writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
    const analyzeSpy = vi.spyOn(metconContextAnalyzerModule, 'analyzeMetconContext');
    const genSpy = vi.spyOn(metconGeneratorModule, 'generateRandomMetcon');

    // 1. Apertura standalone (tab Genera)
    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        contextMode="standalone"
        onClose={vi.fn()}
        onStartStandaloneSession={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Genera proposta/i }));
    expect(analyzeSpy).toHaveBeenCalledTimes(1);
    expect(analyzeSpy.mock.calls[0]?.[0]?.mode).toBe('standalone');
    expect(genSpy).toHaveBeenCalledTimes(1);
    expect(genSpy.mock.calls[0]?.[0]?.contextAnalysis?.identity.mode).toBe('standalone');

    // 2. Passaggio a Catalogo -> Edit -> ritorno a Genera conserva mode="standalone"
    fireEvent.click(screen.getByRole('tab', { name: /Catalogo WOD/i }));
    fireEvent.click(screen.getByRole('tab', { name: /Crea \/ Modifica/i }));
    fireEvent.click(screen.getByRole('tab', { name: /Genera/i }));
    fireEvent.click(screen.getByRole('button', { name: /Rigenera proposta/i }));
    expect(analyzeSpy).toHaveBeenCalledTimes(2);
    for (const call of analyzeSpy.mock.calls) {
      expect(call[0]?.mode).toBe('standalone');
    }
    for (const call of genSpy.mock.calls) {
      expect(call[0]?.contextAnalysis?.identity.mode).toBe('standalone');
    }
  });

  it('T4: RoutineEditorModal continua a usare esclusivamente mode="planned" e non "executed"', () => {
    writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
    const analyzeSpy = vi.spyOn(metconContextAnalyzerModule, 'analyzeMetconContext');
    const genSpy = vi.spyOn(metconGeneratorModule, 'generateRandomMetcon');

    renderWithProviders(
      <RoutineEditorModal
        routine={makeRoutineFixture({ metcon: undefined })}
        isOpen={true}
        onClose={vi.fn()}
      />
    );

    const dialog = screen.getByRole('dialog', { name: /Scheda Test M\.3\.2\.7\.3/i });
    fireEvent.click(within(dialog).getByRole('button', { name: /Metcon \/ WOD/i }));
    fireEvent.click(within(dialog).getByTestId('routine-open-metcon-workspace'));
    const workspace = screen.getByRole('dialog', { name: /Metcon della Scheda/i });
    fireEvent.click(within(workspace).getByRole('button', { name: /Genera proposta/i }));

    expect(analyzeSpy).toHaveBeenCalledTimes(1);
    expect(analyzeSpy.mock.calls[0]?.[0]?.mode).toBe('planned');
    expect(genSpy).toHaveBeenCalledTimes(1);
    expect(genSpy.mock.calls[0]?.[0]?.contextAnalysis?.identity.mode).toBe('planned');
  });

  it('T5: In seduta attiva, errori o blocco inventario su METCON non avviato preservano WOD e bozza, mentre un METCON avviato blocca la rigenerazione', () => {
    const plannedMetcon: MetconResultLog = {
      title: 'AMRAP Live Pianificato',
      type: 'amrap',
      timeCapSec: 600,
      roundsCompleted: 0,
      partialReps: 0,
      elapsedTimeSec: 0,
      sensations: '',
      movements: [{ name: 'Air squat', repsOrDist: '15 ripetizioni', repsNum: 15 }],
      instructions: 'Istruzioni originali',
      executionStatus: 'planned'
    };

    const startedMetcon: MetconResultLog = {
      title: 'AMRAP Live Protetto',
      type: 'amrap',
      timeCapSec: 600,
      roundsCompleted: 2,
      partialReps: 4,
      elapsedTimeSec: 120,
      sensations: '',
      movements: [{ name: 'Air squat', repsOrDist: '15 ripetizioni', repsNum: 15 }],
      instructions: 'Istruzioni originali',
      executionStatus: 'started'
    };

    let latestSession: WorkoutSessionLog | null = null;
    const Harness: React.FC = () => {
      const { activeSession } = useWorkout();
      latestSession = activeSession;
      if (!activeSession) return null;
      return <ActiveWorkoutView />;
    };

    // Caso 1: inventario unspecified su METCON pianificato (non avviato) -> preserva WOD e modifiche non applicate
    writeActiveSessionToStorage(makeActiveSessionFixture({ metconLog: plannedMetcon }));
    renderWithProviders(<Harness />);
    fireEvent.click(screen.getAllByRole('button', { name: /^Metcon$/i })[0]);
    fireEvent.click(screen.getByRole('button', { name: /Modifica/i }));

    const dialog = screen.getByRole('dialog', { name: /Metcon della Sessione/i });
    const titleInput = within(dialog).getByDisplayValue('AMRAP Live Pianificato');
    fireEvent.change(titleInput, { target: { value: 'Titolo In Modifica Non Applicato' } });
    fireEvent.click(within(dialog).getByRole('tab', { name: /Genera/i }));

    const invBlock = within(dialog).getByTestId('workspace-inventory-block');
    expect(within(invBlock).getByRole('button', { name: 'Configura inventario' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /Genera proposta/i })).toBeDisabled();
    fireEvent.click(within(dialog).getByRole('tab', { name: /Crea \/ Modifica/i }));
    expect(within(dialog).getByDisplayValue('Titolo In Modifica Non Applicato')).toBeInTheDocument();
    const preservedSession = latestSession as WorkoutSessionLog | null;
    expect(preservedSession?.metconLog?.title).toBe('AMRAP Live Pianificato');
    expect(preservedSession?.metconLog?.roundsCompleted).toBe(0);

    // Caso 2: errore non-inventario (missing_cardio) su METCON pianificato -> nessuna CTA inventario e preservazione intatta
    cleanup();
    writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
    writeActiveSessionToStorage(makeActiveSessionFixture({ metconLog: plannedMetcon }));
    const genSpy = vi.spyOn(metconGeneratorModule, 'generateRandomMetcon').mockReturnValue({
      id: 'fail_mc',
      title: 'RAW_FAIL',
      type: 'amrap',
      durationMin: 10,
      timeCapSec: 600,
      functionalMovements: [],
      allMovements: [],
      instructions: '',
      status: 'missing_cardio',
      error: 'Nessun cardio'
    });

    renderWithProviders(<Harness />);
    fireEvent.click(screen.getAllByRole('button', { name: /^Metcon$/i })[0]);
    fireEvent.click(screen.getByRole('button', { name: /Modifica/i }));
    const dialog2 = screen.getByRole('dialog', { name: /Metcon della Sessione/i });
    fireEvent.click(within(dialog2).getByRole('tab', { name: /Genera/i }));
    fireEvent.click(within(dialog2).getByRole('button', { name: /Genera proposta/i }));

    const alertBox = within(dialog2).getByTestId('workspace-generation-error');
    expect(alertBox).toHaveTextContent(/movimento cardio compatibile/i);
    expect(within(alertBox).queryByRole('button', { name: 'Configura inventario' })).not.toBeInTheDocument();
    expect(within(dialog2).getByText('AMRAP Live Pianificato')).toBeInTheDocument();
    genSpy.mockRestore();

    // Caso 3: METCON già avviato -> richiede conferma esplicita prima di sovrascrivere bozza/evidenze
    cleanup();
    writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
    writeActiveSessionToStorage(makeActiveSessionFixture({ metconLog: startedMetcon }));

    renderWithProviders(<Harness />);
    fireEvent.click(screen.getAllByRole('button', { name: /^Metcon$/i })[0]);
    fireEvent.click(screen.getByRole('button', { name: /Modifica/i }));
    const dialog3 = screen.getByRole('dialog', { name: /Metcon della Sessione/i });
    fireEvent.click(within(dialog3).getByRole('tab', { name: /Genera/i }));
    fireEvent.click(within(dialog3).getByRole('button', { name: /Genera proposta/i }));

    const overwriteConfirm = within(dialog3).getByTestId('workspace-overwrite-confirm');
    expect(overwriteConfirm).toHaveTextContent(/dati di esecuzione/i);
    expect((latestSession as WorkoutSessionLog | null)?.metconLog?.title).toBe('AMRAP Live Protetto');
    expect((latestSession as WorkoutSessionLog | null)?.metconLog?.roundsCompleted).toBe(2);
    expect((latestSession as WorkoutSessionLog | null)?.metconLog?.elapsedTimeSec).toBe(120);

    fireEvent.click(within(overwriteConfirm).getByRole('button', { name: 'Annulla' }));
    expect(within(dialog3).getByText('AMRAP Live Protetto')).toBeInTheDocument();
  });

  it('T7: Controlli principali rispettano target touch mobile (>=44px), wrapping sicuro, a11y e stack LIFO delle modali', () => {
    writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));

    // 1. MetconSection controlli mobile e aria-label
    renderWithProviders(
      <MetconSection
        metconLog={{
          title: 'AMRAP Lungo Titolo Test Mobile Responsiveness 360px',
          type: 'amrap',
          timeCapSec: 600,
          roundsCompleted: 1,
          partialReps: 3,
          elapsedTimeSec: 0,
          sensations: '',
          movements: [{ name: 'Push-up', repsOrDist: '10 reps' }],
          executionStatus: 'started'
        }}
        onUpdate={vi.fn()}
        onOpenCustomizer={vi.fn()}
      />
    );
    expect(screen.getByRole('button', { name: /Modifica/i }).className).toContain('min-h-[44px]');
    expect(screen.getByRole('button', { name: 'Azzera timer Metcon' }).className).toContain('min-h-[44px]');
    expect(screen.getByRole('button', { name: 'Azzera timer Metcon' }).className).toContain('min-w-[44px]');
    expect(screen.getByRole('button', { name: /Avvia AMRAP/i }).className).toContain('min-h-[44px]');
    expect(screen.getByRole('button', { name: '+1 Giro Completo' }).className).toContain('min-h-[44px]');
    expect(screen.getByRole('button', { name: 'Diminuisci ripetizioni parziali' }).className).toContain('min-h-[44px]');
    expect(screen.getByRole('button', { name: 'Aumenta ripetizioni parziali' }).className).toContain('min-h-[44px]');

    cleanup();

    // 2. MetconWorkspaceModal controlli mobile + stack LIFO su Configura inventario
    localStorage.clear(); // unspecified -> abilita CTA Configura inventario
    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        contextMode="executed"
        session={makeActiveSessionFixture()}
        existingMetcon={{
          title: 'AMRAP Test Touch',
          type: 'amrap',
          timeCapSec: 600,
          roundsCompleted: 0,
          partialReps: 0,
          elapsedTimeSec: 0,
          sensations: '',
          movements: [{ name: 'Push-up', repsOrDist: '10 rip' }]
        }}
        initialTab="edit"
        onClose={vi.fn()}
        onUpdateActiveSessionMetcon={vi.fn()}
      />
    );

    const workspaceDialog = screen.getByRole('dialog', { name: /Metcon della Sessione/i });
    expect(within(workspaceDialog).getByRole('tab', { name: /Genera/i }).className).toContain('min-h-[44px]');
    expect(within(workspaceDialog).getByRole('tab', { name: /Catalogo WOD/i }).className).toContain('min-h-[44px]');
    expect(within(workspaceDialog).getByRole('tab', { name: /Crea \/ Modifica/i }).className).toContain('min-h-[44px]');
    expect(within(workspaceDialog).getByRole('button', { name: 'Rimuovi movimento 1' }).className).toContain('min-h-[44px]');
    expect(within(workspaceDialog).getByRole('button', { name: /Applica alla sessione/i }).className).toContain('min-h-[44px]');

    fireEvent.click(within(workspaceDialog).getByRole('tab', { name: /Genera/i }));
    const invCta = within(workspaceDialog).getByRole('button', { name: 'Configura inventario' });
    expect(invCta.className).toContain('min-h-[44px]');
    fireEvent.click(invCta);

    expect(getActiveModalStack()).toHaveLength(2);
    const invDialog = screen.getByRole('dialog', { name: 'Inventario METCON' });
    fireEvent.click(within(invDialog).getByRole('button', { name: 'Annulla' }));
    expect(getActiveModalStack()).toHaveLength(1);
    expect(screen.getByRole('dialog', { name: /Metcon della Sessione/i })).toBeInTheDocument();

    cleanup();

    // 3. RoutineEditorModal tab & button touch targets
    renderWithProviders(
      <RoutineEditorModal
        routine={makeRoutineFixture()}
        isOpen={true}
        onClose={vi.fn()}
      />
    );
    const routineDialog = screen.getByRole('dialog', { name: /Scheda Test M\.3\.2\.7\.3/i });
    expect(within(routineDialog).getByRole('button', { name: /Struttura/i }).className).toContain('min-h-[44px]');
    expect(within(routineDialog).getByRole('button', { name: /Metcon \/ WOD/i }).className).toContain('min-h-[44px]');
    expect(within(routineDialog).getByRole('button', { name: /Cardio & Info/i }).className).toContain('min-h-[44px]');
    fireEvent.click(within(routineDialog).getByRole('button', { name: /Metcon \/ WOD/i }));
    expect(within(routineDialog).getByTestId('routine-edit-metcon-workspace').className).toContain('min-h-[44px]');
    expect(within(routineDialog).getByTestId('routine-remove-metcon').className).toContain('min-h-[44px]');
  });
});
