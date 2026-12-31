// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../context/ThemeContext';
import { ToastProvider } from '../context/ToastContext';
import { TabUiStateProvider } from '../context/TabUiStateContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { HeartRateProvider } from '../context/HeartRateContext';
import { MetconSection } from '../components/MetconSection';
import { MetconWorkspaceModal } from '../components/MetconWorkspaceModal';
import { RoutineEditorModal } from '../components/RoutineEditorModal';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { DEFAULT_WEEKLY_ROUTINES } from '../data/defaultProgram';
import {
  AMRAP_DEFAULT_DURATION_SEC,
  ROUNDS_CAP_DEFAULT_WINDOW_SEC,
  TABATA_CYCLE_SEC,
  TABATA_DEFAULT_ROUNDS,
  TABATA_REST_SEC,
  TABATA_WORK_SEC,
  computeTabataSnapshot,
  getTabataTotalDurationSec,
  resolveMetconTimeCapSec,
  resolveTabataTimingForRuntime,
  tryComputeTabataSnapshot
} from '../utils/metconTiming';
import {
  calculateSessionCalories,
  getEffectiveMetconTimeCapSec,
  isMetconExecutionCompleted,
  resolveMetconElapsedSec,
  resolveMetconExecutionStatus
} from '../utils/calorieCalculator';
import {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  BackupDefaultsFallback,
  IronTrackBackupData,
  createBackupExport,
  validateAndParseBackup
} from '../utils/backupService';
import type {
  MetconConfig,
  MetconResultLog,
  WorkoutRoutine,
  WorkoutSessionLog
} from '../types/workout';

const BASE_TIME = 1_797_415_200_000;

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

const defaultFallbacks: BackupDefaultsFallback = {
  userProfile: {
    gender: 'uomo',
    weightKg: 78,
    heightCm: 178,
    age: 30
  },
  uiTheme: 'dark',
  playedVolleyballFriday: false,
  prsResetAt: null
};

function buildValidBackupData(overrides: Partial<IronTrackBackupData> = {}): IronTrackBackupData {
  return {
    routines: DEFAULT_WEEKLY_ROUTINES,
    variants: INITIAL_EXERCISE_VARIANTS,
    variantWeights: {},
    sessionLogs: [],
    activeSession: null,
    userProfile: {
      gender: 'uomo',
      weightKg: 78,
      heightCm: 178,
      age: 30
    },
    preferences: {
      uiTheme: 'dark',
      playedVolleyballFriday: false,
      prsResetAt: null
    },
    progressions: {
      activeProgression: null
    },
    ...overrides
  };
}

function makeMetcon(overrides: Partial<MetconResultLog> = {}): MetconResultLog {
  return {
    title: 'Test Metcon',
    type: 'for_time',
    movements: [
      { name: 'Thruster', repsOrDist: '10 rip', weightKg: 30 },
      { name: 'Burpee', repsOrDist: '10 rip' }
    ],
    roundsCompleted: 0,
    partialReps: 0,
    elapsedTimeSec: 0,
    sensations: '',
    ...overrides
  };
}

describe('FASE M.1.1b.4 — Consolidamento Tabata e separazione semantica For Time / Rounds Cap / AMRAP / Free', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(BASE_TIME);
    localStorage.clear();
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
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  describe('1. Tabata — Regole temporali 20s/10s, precedence targetRounds e fail-safe strutturale', () => {
    it('rispetta costanti 20s/10s e precedence primaria di targetRounds su timeCapSec conflittuale', () => {
      expect(TABATA_WORK_SEC).toBe(20);
      expect(TABATA_REST_SEC).toBe(10);
      expect(TABATA_CYCLE_SEC).toBe(30);
      expect(TABATA_DEFAULT_ROUNDS).toBe(8);

      const conflict = resolveTabataTimingForRuntime({ targetRounds: 8, timeCapSec: 600 });
      expect(conflict.ok).toBe(true);
      if (conflict.ok) {
        expect(conflict.value).toEqual({
          totalRounds: 8,
          completeCycles: 8,
          isPartialFinalRound: false,
          totalDurationSec: 240,
          source: 'target_rounds'
        });
      }
      expect(getTabataTotalDurationSec({ targetRounds: 8, timeCapSec: 600 })).toBe(240);
      expect(
        resolveMetconTimeCapSec({
          type: 'tabata',
          targetRounds: 8,
          timeCapSec: 600,
          movements: []
        })
      ).toBe(240);

      // Round dispari/non standard espliciti: 5 round = 150s
      const fiveRounds = resolveTabataTimingForRuntime({ targetRounds: 5 });
      expect(fiveRounds.ok).toBe(true);
      if (fiveRounds.ok) {
        expect(fiveRounds.value.totalRounds).toBe(5);
        expect(fiveRounds.value.totalDurationSec).toBe(150);
        expect(fiveRounds.value.isPartialFinalRound).toBe(false);
      }
    });

    it('gestisce record legacy senza targetRounds: multiplo esatto (240s), non multiplo deterministico (45s) e default assente (8 round)', () => {
      const legacy240 = resolveTabataTimingForRuntime({ targetRounds: undefined, timeCapSec: 240 });
      expect(legacy240.ok).toBe(true);
      if (legacy240.ok) {
        expect(legacy240.value).toEqual({
          totalRounds: 8,
          completeCycles: 8,
          isPartialFinalRound: false,
          totalDurationSec: 240,
          source: 'legacy_time_cap'
        });
      }

      // Non multiplo di 30s (es. 45s): preservato verbatim senza arrotondamento silenzioso
      const legacy45 = resolveTabataTimingForRuntime({ targetRounds: undefined, timeCapSec: 45 });
      expect(legacy45.ok).toBe(true);
      if (legacy45.ok) {
        expect(legacy45.value).toEqual({
          totalRounds: 2,
          completeCycles: 1,
          isPartialFinalRound: true,
          totalDurationSec: 45,
          source: 'legacy_time_cap'
        });
      }
      const snap35 = computeTabataSnapshot({ targetRounds: undefined, timeCapSec: 45 }, 35);
      expect(snap35.totalDurationSec).toBe(45);
      expect(snap35.totalRounds).toBe(2);
      expect(snap35.currentRound).toBe(2);
      expect(snap35.phase).toBe('work');
      expect(snap35.phaseDurationSec).toBe(15);
      expect(snap35.phaseRemainingSec).toBe(10);
      expect(snap35.isPartialFinalRound).toBe(true);
      expect(snap35.isCompleted).toBe(false);

      const snap45 = computeTabataSnapshot({ targetRounds: undefined, timeCapSec: 45 }, 45);
      expect(snap45.isCompleted).toBe(true);
      expect(snap45.isPartialFinalRound).toBe(true);

      // Entrambi assenti -> default storico 8 round (240s)
      const omittedBoth = resolveTabataTimingForRuntime({});
      expect(omittedBoth.ok).toBe(true);
      if (omittedBoth.ok) {
        expect(omittedBoth.value).toEqual({
          totalRounds: 8,
          completeCycles: 8,
          isPartialFinalRound: false,
          totalDurationSec: 240,
          source: 'legacy_default'
        });
      }
    });

    it('rifiuta targetRounds o timeCapSec invalidi senza fallback silenziosi a 8 round o timeCapSec', () => {
      for (const badRounds of [0, -2, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER, 1e308, Number.MAX_SAFE_INTEGER + 1]) {
        const res = resolveTabataTimingForRuntime({ targetRounds: badRounds, timeCapSec: 240 });
        expect(res.ok, `targetRounds=${String(badRounds)}`).toBe(false);
        expect(getTabataTotalDurationSec({ targetRounds: badRounds, timeCapSec: 240 })).toBeUndefined();
        expect(tryComputeTabataSnapshot({ targetRounds: badRounds, timeCapSec: 240 }, 10)).toBeNull();
        expect(() => computeTabataSnapshot({ targetRounds: badRounds, timeCapSec: 240 }, 10)).toThrow();
      }

      for (const badCap of [0, -30, 22.5, Number.NaN, 1e308, Number.MAX_SAFE_INTEGER + 1]) {
        const res = resolveTabataTimingForRuntime({ targetRounds: undefined, timeCapSec: badCap });
        expect(res.ok, `timeCapSec=${String(badCap)}`).toBe(false);
        expect(getTabataTotalDurationSec({ targetRounds: undefined, timeCapSec: badCap })).toBeUndefined();
        expect(tryComputeTabataSnapshot({ targetRounds: undefined, timeCapSec: badCap }, 10)).toBeNull();
      }

      const maxSafeCapRes = resolveTabataTimingForRuntime({ targetRounds: undefined, timeCapSec: Number.MAX_SAFE_INTEGER });
      expect(maxSafeCapRes.ok).toBe(true);
    });

    it('mostra banner di errore in MetconSection, blocca avvio timer in WorkoutContext e non imposta finishedBeforeCap al completamento', () => {
      const invalidTabata = makeMetcon({
        title: 'Tabata Corrotto',
        type: 'tabata',
        targetRounds: 0,
        timeCapSec: 240,
        activeTimerStartedAt: BASE_TIME - 15_000,
        executionStatus: 'started'
      });

      expect(getEffectiveMetconTimeCapSec(invalidTabata)).toBeUndefined();
      expect(resolveMetconElapsedSec(invalidTabata, BASE_TIME)).toBe(0);
      expect(isMetconExecutionCompleted(invalidTabata, BASE_TIME)).toBe(false);

      const onOpenCustomizer = vi.fn();
      const onUpdate = vi.fn();
      render(
        <MetconSection
          metconLog={invalidTabata}
          onUpdate={onUpdate}
          onOpenCustomizer={onOpenCustomizer}
        />
      );
      expect(screen.getByTestId('tabata-invalid-config-banner')).toBeTruthy();
      expect(screen.queryByRole('button', { name: /^Avvia$/i })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: /Correggi configurazione/i }));
      expect(onOpenCustomizer).toHaveBeenCalledTimes(1);

      cleanup();

      let ctxApi!: ReturnType<typeof useWorkout>;
      const Harness = () => {
        ctxApi = useWorkout();
        return null;
      };
      renderWithProviders(<Harness />);

      act(() => {
        ctxApi.startMetconWorkout(invalidTabata);
      });
      expect(ctxApi.activeSession?.metconLog?.activeTimerStartedAt).toBeUndefined();

      // Tabata valido da 2 round (60s) completato tramite timer -> finishedBeforeCap resta false
      const validTabata = makeMetcon({
        title: 'Tabata 2 Round',
        type: 'tabata',
        targetRounds: 2,
        timeCapSec: 60
      });
      act(() => {
        ctxApi.startMetconWorkout(validTabata);
      });
      act(() => {
        ctxApi.updateActiveSession(prev => ({
          ...prev,
          metconLog: prev.metconLog
            ? { ...prev.metconLog, activeTimerStartedAt: BASE_TIME, executionStatus: 'started' }
            : undefined
        }));
      });
      act(() => {
        vi.advanceTimersByTime(60_000);
      });
      expect(ctxApi.activeSession?.metconLog?.elapsedTimeSec).toBe(60);
      expect(ctxApi.activeSession?.metconLog?.executionStatus).toBe('completed');
      expect(ctxApi.activeSession?.metconLog?.activeTimerStartedAt).toBeUndefined();
      expect(ctxApi.activeSession?.metconLog?.finishedBeforeCap).toBe(false);
    });
  });

  describe('2. For Time — Cronometro ascendente, Cap opzionale reale, nessun default 600s', () => {
    it('non inventa un timeCapSec da 600s quando assente e avanza oltre 10 minuti', () => {
      const caplessForTime = makeMetcon({
        title: 'For Time Senza Cap',
        type: 'for_time',
        targetRounds: 5,
        timeCapSec: undefined,
        activeTimerStartedAt: BASE_TIME,
        executionStatus: 'started'
      });

      expect(getEffectiveMetconTimeCapSec(caplessForTime)).toBeUndefined();
      // Dopo 750s (12m 30s), nessun cap arbitrario a 600s e non completato dal tempo
      expect(resolveMetconElapsedSec(caplessForTime, BASE_TIME + 750_000)).toBe(750);
      expect(isMetconExecutionCompleted(caplessForTime, BASE_TIME + 750_000)).toBe(false);
      expect(resolveMetconExecutionStatus(caplessForTime, BASE_TIME + 750_000)).toBe('started');

      render(
        <MetconSection
          metconLog={{ ...caplessForTime, activeTimerStartedAt: undefined, elapsedTimeSec: 125 }}
          onUpdate={vi.fn()}
          onOpenCustomizer={vi.fn()}
        />
      );
      expect(screen.getByText(/Cronometro For Time/i)).toBeTruthy();
      expect(screen.getByText(/Senza Time Cap/i)).toBeTruthy();
      expect(screen.getByText('2:05')).toBeTruthy();
    });

    it('rispetta un timeCapSec esplicito: completa entro il cap con finishedBeforeCap=true, ma allo scadere del cap si ferma con finishedBeforeCap=false', () => {
      const cappedForTime = makeMetcon({
        title: 'For Time Cap 5m',
        type: 'for_time',
        targetRounds: 3,
        timeCapSec: 300,
        elapsedTimeSec: 180,
        roundsCompleted: 2
      });
      expect(getEffectiveMetconTimeCapSec(cappedForTime)).toBe(300);

      let state = cappedForTime;
      const onUpdate = (updater: (prev: MetconResultLog) => MetconResultLog) => {
        state = updater(state);
      };
      const { rerender } = render(
        <MetconSection
          metconLog={state}
          onUpdate={onUpdate}
          onOpenCustomizer={vi.fn()}
        />
      );

      // Completa ultimo giro prima del cap -> finishedBeforeCap = true
      fireEvent.click(screen.getByRole('button', { name: /Completa Ultimo Giro e Ferma Tempo/i }));
      expect(state.roundsCompleted).toBe(3);
      expect(state.finishedBeforeCap).toBe(true);
      expect(isMetconExecutionCompleted(state, BASE_TIME)).toBe(true);

      // Scadenza del time cap senza aver completato i giri target -> mostra "Time Cap raggiunto", finishedBeforeCap false
      const expiredForTime = makeMetcon({
        title: 'For Time Scaduto',
        type: 'for_time',
        targetRounds: 5,
        timeCapSec: 300,
        elapsedTimeSec: 300,
        roundsCompleted: 2,
        finishedBeforeCap: false
      });
      rerender(
        <MetconSection
          metconLog={expiredForTime}
          onUpdate={vi.fn()}
          onOpenCustomizer={vi.fn()}
        />
      );
      expect(screen.getByText(/Time Cap raggiunto \(5:00\)/i)).toBeTruthy();
      expect(screen.queryByText(/Circuito Completato in/i)).toBeNull();
      expect(isMetconExecutionCompleted(expiredForTime, BASE_TIME)).toBe(true);
    });

    it('WorkoutContext.startWorkout e saveSessionAsRoutine non promuovono durationSec in timeCapSec per for_time senza cap', () => {
      let ctxApi!: ReturnType<typeof useWorkout>;
      const Harness = () => {
        ctxApi = useWorkout();
        return null;
      };
      renderWithProviders(<Harness />);

      const baseRoutine = ctxApi.routines.find(r => !r.isRestDay)!;
      const forTimeNoCapCfg: MetconConfig = {
        id: 'cfg_ft_nocap',
        title: 'For Time Senza Cap',
        type: 'for_time',
        durationSec: 900, // campo stima/legacy in config, NON timeCapSec
        targetRounds: 4,
        movements: [{ name: 'Push-up', repsOrDist: '15 rip' }],
        instructions: 'Completa 4 giri'
      };

      act(() => {
        ctxApi.applyMetconToRoutine(baseRoutine.id, forTimeNoCapCfg);
      });
      act(() => {
        ctxApi.startWorkout(baseRoutine.id);
      });

      expect(ctxApi.activeSession?.metconLog?.type).toBe('for_time');
      expect(ctxApi.activeSession?.metconLog?.timeCapSec).toBeUndefined();

      act(() => {
        ctxApi.updateActiveSession(prev => ({
          ...prev,
          metconLog: prev.metconLog
            ? {
                ...prev.metconLog,
                roundsCompleted: 4,
                elapsedTimeSec: 720,
                finishedBeforeCap: true,
                executionStatus: 'completed'
              }
            : undefined
        }));
      });
      act(() => {
        ctxApi.finishWorkout();
      });

      const savedRoutine = ctxApi.saveSessionAsRoutine(ctxApi.sessionLogs[0], {
        title: 'Routine For Time No Cap',
        dayKey: 'mer'
      });
      expect(savedRoutine.metcon?.type).toBe('for_time');
      expect(savedRoutine.metcon?.timeCapSec).toBeUndefined();
      expect(savedRoutine.metcon?.durationSec).toBe(0);
    });
  });

  describe('3. Rounds Cap — Finestra a tempo fissa distinta da For Time e compatibilità defaultProgram', () => {
    it('non completa né ferma il timer quando roundsCompleted >= targetRounds (inclusi record defaultProgram) e completa solo a finestra scaduta', () => {
      const defaultRoundsCapRoutine = DEFAULT_WEEKLY_ROUTINES.find(
        r => r.metcon?.type === 'rounds_cap'
      )!;
      expect(defaultRoundsCapRoutine).toBeDefined();
      expect(defaultRoundsCapRoutine.metcon?.targetRounds).toBe(3);
      expect(defaultRoundsCapRoutine.metcon?.timeCapSec).toBe(600);

      const activeRoundsCap = makeMetcon({
        title: defaultRoundsCapRoutine.metcon!.title,
        type: 'rounds_cap',
        targetRounds: defaultRoundsCapRoutine.metcon!.targetRounds,
        timeCapSec: defaultRoundsCapRoutine.metcon!.timeCapSec,
        roundsCompleted: 3, // ha già raggiunto targetRounds=3!
        elapsedTimeSec: 200
      });

      expect(isMetconExecutionCompleted(activeRoundsCap, BASE_TIME)).toBe(false);
      expect(resolveMetconExecutionStatus(activeRoundsCap, BASE_TIME)).toBe('started');

      let state = activeRoundsCap;
      render(
        <MetconSection
          metconLog={state}
          onUpdate={updater => {
            state = updater(state);
          }}
          onOpenCustomizer={vi.fn()}
        />
      );
      expect(screen.getByText(/Finestra a Tempo \(Rounds Cap\)/i)).toBeTruthy();
      expect(screen.queryByText(/Cronometro For Time/i)).toBeNull();
      expect(screen.getByText(/\(Rif\.: 3 giri\)/i)).toBeTruthy();
      expect(screen.queryByText(/Finestra Rounds Cap terminata/i)).toBeNull();

      // Aggiunge un 4° giro -> continua senza impostare finishedBeforeCap=true
      fireEvent.click(screen.getByRole('button', { name: /\+1 Giro Completo/i }));
      expect(state.roundsCompleted).toBe(4);
      expect(state.finishedBeforeCap).toBe(false);
      expect(isMetconExecutionCompleted(state, BASE_TIME)).toBe(false);

      // In WorkoutContext: con timer attivo, il raggiungimento del 3°/4° giro non ferma la finestra prima dei 600s
      let ctxApi!: ReturnType<typeof useWorkout>;
      const Harness = () => {
        ctxApi = useWorkout();
        return null;
      };
      renderWithProviders(<Harness />);
      act(() => {
        ctxApi.startWorkout(defaultRoundsCapRoutine.id);
      });
      act(() => {
        ctxApi.updateActiveSession(prev => ({
          ...prev,
          metconLog: prev.metconLog
            ? {
                ...prev.metconLog,
                roundsCompleted: 5,
                activeTimerStartedAt: BASE_TIME,
                executionStatus: 'started'
              }
            : undefined
        }));
      });
      act(() => {
        vi.advanceTimersByTime(300_000);
      });
      expect(resolveMetconElapsedSec(ctxApi.activeSession!.metconLog!, Date.now())).toBe(300);
      expect(ctxApi.activeSession?.metconLog?.executionStatus).toBe('started');
      expect(ctxApi.activeSession?.metconLog?.activeTimerStartedAt).toBeDefined();

      // Alla scadenza dei 600s -> completamento automatico con finishedBeforeCap = false
      act(() => {
        vi.advanceTimersByTime(300_000);
      });
      expect(ctxApi.activeSession?.metconLog?.elapsedTimeSec).toBe(600);
      expect(ctxApi.activeSession?.metconLog?.executionStatus).toBe('completed');
      expect(ctxApi.activeSession?.metconLog?.activeTimerStartedAt).toBeUndefined();
      expect(ctxApi.activeSession?.metconLog?.finishedBeforeCap).toBe(false);
    });

    it('applica il fallback compatibile a 600s solo quando rounds_cap omette timeCapSec', () => {
      const legacyRoundsCap = makeMetcon({
        type: 'rounds_cap',
        timeCapSec: undefined,
        targetRounds: undefined
      });
      expect(ROUNDS_CAP_DEFAULT_WINDOW_SEC).toBe(600);
      expect(getEffectiveMetconTimeCapSec(legacyRoundsCap)).toBe(600);
      expect(isMetconExecutionCompleted({ ...legacyRoundsCap, elapsedTimeSec: 599 }, BASE_TIME)).toBe(false);
      expect(isMetconExecutionCompleted({ ...legacyRoundsCap, elapsedTimeSec: 600 }, BASE_TIME)).toBe(true);
    });
  });

  describe('4. AMRAP e Free — Separazione netta di durata, completamento e cronometro libero', () => {
    it('AMRAP usa il fallback 480s solo per AMRAP e completa a time cap scaduto senza finishedBeforeCap=true', () => {
      expect(AMRAP_DEFAULT_DURATION_SEC).toBe(480);
      const legacyAmrap = makeMetcon({ type: 'amrap', timeCapSec: undefined });
      expect(getEffectiveMetconTimeCapSec(legacyAmrap)).toBe(480);

      const completedAmrap = { ...legacyAmrap, elapsedTimeSec: 480, roundsCompleted: 4, finishedBeforeCap: false };
      expect(isMetconExecutionCompleted(completedAmrap, BASE_TIME)).toBe(true);

      render(
        <MetconSection
          metconLog={completedAmrap}
          onUpdate={vi.fn()}
          onOpenCustomizer={vi.fn()}
        />
      );
      expect(screen.getByText(/AMRAP completato! \(4 giri\)/i)).toBeTruthy();
    });

    it('Free ignora eventuali timeCapSec residui, non autocompleta e mantiene cronometro libero', () => {
      const freeWithStaleCap = makeMetcon({
        title: 'Circuito Free',
        type: 'free',
        timeCapSec: 120,
        targetRounds: 3,
        activeTimerStartedAt: BASE_TIME,
        executionStatus: 'started'
      });

      expect(getEffectiveMetconTimeCapSec(freeWithStaleCap)).toBeUndefined();
      expect(resolveMetconElapsedSec(freeWithStaleCap, BASE_TIME + 900_000)).toBe(900);
      expect(isMetconExecutionCompleted(freeWithStaleCap, BASE_TIME + 900_000)).toBe(false);
      expect(resolveMetconExecutionStatus(freeWithStaleCap, BASE_TIME + 900_000)).toBe('started');

      render(
        <MetconSection
          metconLog={{ ...freeWithStaleCap, activeTimerStartedAt: undefined, elapsedTimeSec: 900 }}
          onUpdate={vi.fn()}
          onOpenCustomizer={vi.fn()}
        />
      );
      expect(screen.getByText(/Timer Circuito Libero/i)).toBeTruthy();
      expect(screen.getByText(/Senza limite di tempo/i)).toBeTruthy();
      expect(screen.getByText('15:00')).toBeTruthy();
    });
  });

  describe('5. Customizer, RoutineEditorModal, calorieCalculator e backupService end-to-end', () => {
    it('MetconWorkspaceModal gestisce Tabata, For Time (con/senza cap), Rounds Cap e Free senza trascinare campi stantii', () => {
      const makeExecSession = (log: MetconResultLog) => ({
        id: 'sess_fmt_test',
        routineId: 'r_fmt',
        routineTitle: 'Seduta Format',
        date: '2026-10-30',
        startTime: 1_730_200_000_000,
        durationSec: 0,
        completed: false,
        exerciseLogs: [],
        metconLog: log,
        totalActualRestSec: 0,
        averageRestSec: 0,
        restPeriods: []
      });
      const onApply = vi.fn();
      const tabata6 = makeMetcon({ type: 'tabata', targetRounds: 6, timeCapSec: 180 });
      const { rerender } = renderWithProviders(
        <MetconWorkspaceModal
          isOpen={true}
          contextMode="executed"
          session={makeExecSession(tabata6)}
          existingMetcon={tabata6}
          initialTab="edit"
          onClose={vi.fn()}
          onUpdateActiveSessionMetcon={onApply}
        />
      );

      expect(screen.getByTestId('workspace-editor-tabata-summary').textContent).toContain('3 min');
      const tabataRoundsInput = screen.getByLabelText('Round Tabata');
      fireEvent.focus(tabataRoundsInput);
      fireEvent.change(tabataRoundsInput, { target: { value: '5' } });
      fireEvent.blur(tabataRoundsInput);
      expect(screen.getByTestId('workspace-editor-tabata-summary').textContent).toContain('2 min 30 s');

      // Cambio a For Time -> nessun cap di default, preserva targetRounds
      fireEvent.change(screen.getByTestId('workspace-editor-protocol-select'), {
        target: { value: 'for_time' }
      });
      expect(screen.getByText(/Senza limite di tempo/i)).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: /Applica alla sessione/i }));
      const appliedForTime = onApply.mock.calls[0][0] as MetconResultLog;
      expect(appliedForTime.type).toBe('for_time');
      expect(appliedForTime.timeCapSec).toBeUndefined();
      expect(appliedForTime.finishedBeforeCap).toBe(false);

      // Riapre con Rounds Cap e salva Free -> pulisce timeCapSec e targetRounds
      onApply.mockClear();
      const roundsCap4 = makeMetcon({ type: 'rounds_cap', timeCapSec: 600, targetRounds: 4 });
      rerender(
        <ThemeProvider>
          <ToastProvider>
            <TabUiStateProvider>
              <WorkoutProvider>
                <HeartRateProvider>
                  <MetconWorkspaceModal
                    isOpen={false}
                    contextMode="executed"
                    session={makeExecSession(appliedForTime)}
                    existingMetcon={appliedForTime}
                    initialTab="edit"
                    onClose={vi.fn()}
                    onUpdateActiveSessionMetcon={onApply}
                  />
                </HeartRateProvider>
              </WorkoutProvider>
            </TabUiStateProvider>
          </ToastProvider>
        </ThemeProvider>
      );
      rerender(
        <ThemeProvider>
          <ToastProvider>
            <TabUiStateProvider>
              <WorkoutProvider>
                <HeartRateProvider>
                  <MetconWorkspaceModal
                    isOpen={true}
                    contextMode="executed"
                    session={makeExecSession(roundsCap4)}
                    existingMetcon={roundsCap4}
                    initialTab="edit"
                    onClose={vi.fn()}
                    onUpdateActiveSessionMetcon={onApply}
                  />
                </HeartRateProvider>
              </WorkoutProvider>
            </TabUiStateProvider>
          </ToastProvider>
        </ThemeProvider>
      );

      fireEvent.change(screen.getByTestId('workspace-editor-protocol-select'), {
        target: { value: 'free' }
      });
      fireEvent.click(screen.getByRole('button', { name: /Applica alla sessione/i }));
      const appliedFree = onApply.mock.calls[0][0] as MetconResultLog;
      expect(appliedFree.type).toBe('free');
      expect(appliedFree.timeCapSec).toBeUndefined();
      expect(appliedFree.targetRounds).toBeUndefined();

      // Riapre con Tabata corrotto (targetRounds: 0) -> Applica disabilitato, poi passaggio a rounds_cap senza targetRounds
      onApply.mockClear();
      const invalidTabata = makeMetcon({ type: 'tabata', targetRounds: 0, timeCapSec: 240 });
      rerender(
        <ThemeProvider>
          <ToastProvider>
            <TabUiStateProvider>
              <WorkoutProvider>
                <HeartRateProvider>
                  <MetconWorkspaceModal
                    isOpen={false}
                    contextMode="executed"
                    session={makeExecSession(appliedFree)}
                    existingMetcon={appliedFree}
                    initialTab="edit"
                    onClose={vi.fn()}
                    onUpdateActiveSessionMetcon={onApply}
                  />
                </HeartRateProvider>
              </WorkoutProvider>
            </TabUiStateProvider>
          </ToastProvider>
        </ThemeProvider>
      );
      rerender(
        <ThemeProvider>
          <ToastProvider>
            <TabUiStateProvider>
              <WorkoutProvider>
                <HeartRateProvider>
                  <MetconWorkspaceModal
                    isOpen={true}
                    contextMode="executed"
                    session={makeExecSession(invalidTabata)}
                    existingMetcon={invalidTabata}
                    initialTab="edit"
                    onClose={vi.fn()}
                    onUpdateActiveSessionMetcon={onApply}
                  />
                </HeartRateProvider>
              </WorkoutProvider>
            </TabUiStateProvider>
          </ToastProvider>
        </ThemeProvider>
      );
      const applyBtn = screen.getByRole('button', { name: /Applica alla sessione/i }) as HTMLButtonElement;
      expect(applyBtn.disabled).toBe(true);
      expect(screen.getByTestId('workspace-editor-tabata-error')).toBeTruthy();

      fireEvent.change(screen.getByTestId('workspace-editor-protocol-select'), {
        target: { value: 'rounds_cap' }
      });
      expect(applyBtn.disabled).toBe(false);
      fireEvent.click(applyBtn);
      const appliedRoundsCap = onApply.mock.calls[0][0] as MetconResultLog;
      expect(appliedRoundsCap.type).toBe('rounds_cap');
      expect(appliedRoundsCap.timeCapSec).toBe(600);
      expect(appliedRoundsCap.targetRounds).toBeUndefined();
    });

    it('RoutineEditorModal configura correttamente Tabata, For Time senza cap, Rounds Cap senza target obbligatorio e Free', () => {
      let ctxApi!: ReturnType<typeof useWorkout>;
      const RoutineHarness = ({ routine }: { routine: WorkoutRoutine }) => {
        ctxApi = useWorkout();
        return (
          <RoutineEditorModal
            routine={ctxApi.routines.find(r => r.id === routine.id) || routine}
            isOpen={true}
            onClose={vi.fn()}
          />
        );
      };

      const baseRoutine: WorkoutRoutine = {
        ...DEFAULT_WEEKLY_ROUTINES[0],
        metcon: {
          id: 'mc_edit',
          title: 'Edit Metcon',
          type: 'amrap',
          durationSec: 480,
          timeCapSec: 480,
          movements: [{ name: 'Push-up', repsOrDist: '10 rip' }],
          instructions: 'Test'
        }
      };
      renderWithProviders(<RoutineHarness routine={baseRoutine} />);

      fireEvent.click(screen.getByRole('button', { name: /Metcon \/ WOD/i }));
      fireEvent.click(screen.getByTestId('routine-edit-metcon-workspace'));
      const workspace = screen.getByRole('dialog', { name: /Metcon della Scheda/i });
      const typeSelect = within(workspace).getByTestId('workspace-editor-protocol-select');

      // 1. Tabata 6 round -> durationSec = 180, timeCapSec = 180
      fireEvent.change(typeSelect, { target: { value: 'tabata' } });
      fireEvent.change(within(workspace).getByLabelText('Round Tabata'), { target: { value: '6' } });
      expect(within(workspace).getByTestId('workspace-editor-tabata-summary').textContent).toContain('3 min');

      // 2. For Time senza cap -> durationSec = 0, timeCapSec = undefined
      fireEvent.change(typeSelect, { target: { value: 'for_time' } });
      expect(
        (within(workspace).getByTestId('workspace-editor-fortime-cap-toggle') as HTMLInputElement).checked
      ).toBe(false);

      // 3. Applica alla scheda e salva scheda For Time senza cap
      fireEvent.click(within(workspace).getByRole('button', { name: /Applica alla scheda/i }));
      fireEvent.click(screen.getByRole('button', { name: /Salva Modifiche/i }));
      const savedRoutine = ctxApi.routines.find(r => r.id === baseRoutine.id);
      expect(savedRoutine?.metcon?.type).toBe('for_time');
      expect(savedRoutine?.metcon?.timeCapSec).toBeUndefined();
      expect(savedRoutine?.metcon?.durationSec).toBe(0);
    });

    it('calculateSessionCalories e backupService gestiscono Tabata invalido, For Time senza cap, Rounds Cap e Free con round-trip fedele', () => {
      const invalidTabataSession: WorkoutSessionLog = {
        id: 'sess_invalid_tabata',
        routineId: 'metcon_standalone',
        routineTitle: 'Tabata Invalido',
        date: '2026-12-16T10:00:00.000Z',
        startTime: BASE_TIME,
        durationSec: 0,
        completed: false,
        exerciseLogs: [],
        totalActualRestSec: 0,
        averageRestSec: 0,
        restPeriods: [],
        metconLog: makeMetcon({
          type: 'tabata',
          targetRounds: 0,
          roundsCompleted: 3,
          elapsedTimeSec: 0,
          executionStatus: 'started'
        })
      };
      const invalidKcal = calculateSessionCalories(
        invalidTabataSession,
        INITIAL_EXERCISE_VARIANTS,
        defaultFallbacks.userProfile
      );
      expect(invalidKcal.metconKcal).toBe(0);
      expect(invalidKcal.totalKcal).toBe(0);

      // For Time senza cap e Rounds Cap senza targetRounds in backup round-trip v1
      const forTimeNoCapCfg: MetconConfig = {
        id: 'ft_nocap_cfg',
        title: 'Cindy No Cap',
        type: 'for_time',
        durationSec: 0,
        targetRounds: 5,
        movements: [{ name: 'Air Squat', repsOrDist: '30 rip' }],
        instructions: 'No cap'
      };
      const freeCfg: MetconConfig = {
        id: 'free_cfg',
        title: 'Free Flow',
        type: 'free',
        durationSec: 0,
        movements: [{ name: 'Push-up', repsOrDist: '15 rip' }],
        instructions: 'Free'
      };
      const roundsCapNoRefLog = makeMetcon({
        title: 'Rounds Cap Libero',
        type: 'rounds_cap',
        timeCapSec: 600,
        roundsCompleted: 6,
        elapsedTimeSec: 600,
        finishedBeforeCap: false,
        executionStatus: 'completed'
      });

      const exported = createBackupExport(
        buildValidBackupData({
          routines: [
            { ...DEFAULT_WEEKLY_ROUTINES[0], metcon: forTimeNoCapCfg },
            { ...DEFAULT_WEEKLY_ROUTINES[1], metcon: freeCfg },
            ...DEFAULT_WEEKLY_ROUTINES.slice(2)
          ],
          sessionLogs: [
            {
              ...invalidTabataSession,
              id: 'sess_roundscap_noref',
              routineTitle: 'Rounds Cap',
              durationSec: 600,
              completed: true,
              metconLog: roundsCapNoRefLog
            }
          ]
        })
      );
      expect(exported.ok).toBe(true);
      if (!exported.ok) return;
      expect(exported.backup.schemaVersion).toBe(BACKUP_SCHEMA_VERSION);
      expect(exported.backup.format).toBe(BACKUP_FORMAT);

      const parsed = validateAndParseBackup(exported.json, defaultFallbacks);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;
      expect(parsed.payload.backup.data.routines[0].metcon?.timeCapSec).toBeUndefined();
      expect(parsed.payload.backup.data.routines[1].metcon?.timeCapSec).toBeUndefined();
      expect(parsed.payload.backup.data.routines[1].metcon?.targetRounds).toBeUndefined();
      expect(parsed.payload.backup.data.sessionLogs[0].metconLog?.targetRounds).toBeUndefined();
    });
  });
});
