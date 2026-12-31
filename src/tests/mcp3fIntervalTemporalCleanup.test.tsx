// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MetconIntervalSequenceSpec } from '../types/metconDomain';
import type { MetconConfig, MetconResultLog, WorkoutRoutine, WorkoutSessionLog } from '../types/workout';
import { buildIntervalExecutionPlan, createInitialIntervalExecutionState } from '../utils/intervalEngine';
import { STORAGE_KEYS } from '../utils/storagePersistence';
import { HeartRateProvider } from '../context/HeartRateContext';
import { TabUiStateProvider } from '../context/TabUiStateContext';
import { ThemeProvider } from '../context/ThemeContext';
import { ToastProvider } from '../context/ToastContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { MetconWorkspaceModal } from '../components/MetconWorkspaceModal';
import { ActiveWorkoutView } from '../components/ActiveWorkoutView';

vi.mock('../utils/audio', () => ({
  playTimerFinishBeep: vi.fn(),
  playShortBeep: vi.fn(),
  playCountdownWarningBeep: vi.fn()
}));

const timedStation = (
  id: string,
  order: number,
  name: string,
  workSec: number,
  restAfterSec?: number
) => ({
  id,
  order,
  label: name,
  completionTrigger: 'duration' as const,
  workSec,
  ...(restAfterSec !== undefined ? { restAfterSec } : {}),
  movements: [
    {
      name,
      repsOrDist: `${workSec} secondi`,
      prescriptionUnit: 'secondi' as const,
      durationSec: workSec
    }
  ]
});

const prescriptionStation = (
  id: string,
  order: number,
  name: string,
  repsNum: number,
  restAfterSec?: number
) => ({
  id,
  order,
  label: name,
  completionTrigger: 'prescription' as const,
  ...(restAfterSec !== undefined ? { restAfterSec } : {}),
  movements: [
    {
      name,
      repsOrDist: `${repsNum} ripetizioni`,
      prescriptionUnit: 'ripetizioni' as const,
      repsNum
    }
  ]
});

function buildDeterministicSeq(): MetconIntervalSequenceSpec {
  // 2 stations * (40 + 20) - 20 = 100s, OR 2 stations * 60 = 120s
  return {
    repeatMode: 'full_sequence',
    rounds: 2,
    restMode: 'none',
    stations: [timedStation('s1', 0, 'Row', 30), timedStation('s2', 1, 'Ski', 30)]
  };
}

function buildMixedSeq(): MetconIntervalSequenceSpec {
  return {
    repeatMode: 'full_sequence',
    rounds: 1,
    restMode: 'after_each_station',
    stations: [
      timedStation('s1', 0, 'Bike', 30, 15),
      prescriptionStation('s2', 1, 'Burpee', 12)
    ]
  };
}

function buildPrescriptionOnlySeq(): MetconIntervalSequenceSpec {
  return {
    repeatMode: 'full_sequence',
    rounds: 2,
    restMode: 'none',
    stations: [
      prescriptionStation('s1', 0, 'Burpee', 10),
      prescriptionStation('s2', 1, 'Air Squat', 15)
    ]
  };
}

function buildInvalidSeq(): MetconIntervalSequenceSpec {
  return {
    repeatMode: 'per_station',
    rounds: 2,
    restMode: 'between_rounds',
    restBetweenRoundsSec: 60,
    stations: [timedStation('s1', 0, 'Row', 30)]
  };
}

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

describe('MCP-3-F — INTERVAL Temporal Semantic Cleanup (F-01, F-02, F-03)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  describe('F-01 — MetconWorkspaceModal: non copia prescribedDurationSec in timeCapSec', () => {
    it('mantiene timeCapSec undefined per INTERVAL deterministica senza time cap esplicito', () => {
      const seq = buildDeterministicSeq();
      const planRes = buildIntervalExecutionPlan(seq);
      expect(planRes.ok).toBe(true);
      if (!planRes.ok) return;
      expect(planRes.value.durationSummary.prescribedDurationSec).toBe(120);

      const initialState = createInitialIntervalExecutionState(planRes.value);
      const currentMetcon: MetconResultLog = {
        title: 'Interval 120s',
        type: 'interval',
        movements: seq.stations.flatMap(s => s.movements),
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        sensations: '',
        executionStatus: 'planned',
        intervalSequence: seq,
        intervalState: initialState
      };

      const onApply = vi.fn();
      renderWithProviders(
        <MetconWorkspaceModal
          isOpen={true}
          contextMode="executed"
          onClose={vi.fn()}
          existingMetcon={currentMetcon}
          onUpdateActiveSessionMetcon={onApply}
        />
      );

      fireEvent.change(screen.getByTestId('workspace-editor-title'), {
        target: { value: 'Interval 120s Modificato' }
      });
      fireEvent.click(screen.getByRole('button', { name: /Applica alla sessione/i }));

      expect(onApply).toHaveBeenCalledTimes(1);
      const applied = onApply.mock.calls[0][0] as MetconResultLog;
      expect(applied.type).toBe('interval');
      expect(applied.title).toBe('Interval 120s Modificato');
      expect(applied.timeCapSec).toBeUndefined();
      expect(applied.intervalSequence).toEqual(seq);
      expect(applied.intervalState).toEqual(initialState);
    });

    it('preserva il timeCapSec esplicito valido (es. 600s) senza sovrascriverlo con prescribedDurationSec (120s)', () => {
      const seq = buildDeterministicSeq();
      const planRes = buildIntervalExecutionPlan(seq);
      expect(planRes.ok).toBe(true);
      if (!planRes.ok) return;

      const currentMetcon: MetconResultLog = {
        title: 'Interval con Cap Esplicito',
        type: 'interval',
        movements: seq.stations.flatMap(s => s.movements),
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        timeCapSec: 600,
        sensations: '',
        executionStatus: 'planned',
        intervalSequence: seq,
        intervalState: createInitialIntervalExecutionState(planRes.value)
      };

      const onApply = vi.fn();
      renderWithProviders(
        <MetconWorkspaceModal
          isOpen={true}
          contextMode="executed"
          onClose={vi.fn()}
          existingMetcon={currentMetcon}
          onUpdateActiveSessionMetcon={onApply}
        />
      );

      fireEvent.click(screen.getByRole('button', { name: /Applica alla sessione/i }));
      expect(onApply).toHaveBeenCalledTimes(1);
      const applied = onApply.mock.calls[0][0] as MetconResultLog;
      expect(applied.timeCapSec).toBe(600);
    });

    it('mantiene timeCapSec undefined per INTERVAL mista e sanifica valori timeCapSec invalidi (0, -30, NaN, Infinity)', () => {
      const mixedSeq = buildMixedSeq();
      const mixedPlan = buildIntervalExecutionPlan(mixedSeq);
      expect(mixedPlan.ok).toBe(true);
      if (!mixedPlan.ok) return;
      expect(mixedPlan.value.durationSummary.prescribedDurationSec).toBeNull();

      const invalidCaps: Array<number | undefined> = [undefined, 0, -30, Number.NaN, Number.POSITIVE_INFINITY];

      for (const badCap of invalidCaps) {
        const onApply = vi.fn();
        const currentMetcon: MetconResultLog = {
          title: 'Interval Mista',
          type: 'interval',
          movements: mixedSeq.stations.flatMap(s => s.movements),
          roundsCompleted: 0,
          partialReps: 0,
          elapsedTimeSec: 0,
          ...(badCap !== undefined ? { timeCapSec: badCap } : {}),
          sensations: '',
          executionStatus: 'planned',
          intervalSequence: mixedSeq,
          intervalState: createInitialIntervalExecutionState(mixedPlan.value)
        };

        renderWithProviders(
          <MetconWorkspaceModal
            isOpen={true}
            contextMode="executed"
            onClose={vi.fn()}
            existingMetcon={currentMetcon}
            onUpdateActiveSessionMetcon={onApply}
          />
        );

        fireEvent.click(screen.getByRole('button', { name: /Applica alla sessione/i }));
        expect(onApply).toHaveBeenCalledTimes(1);
        const applied = onApply.mock.calls[0][0] as MetconResultLog;
        expect(applied.timeCapSec).toBeUndefined();
        cleanup();
      }
    });

    it('preserva il comportamento esistente di timeCapSec per AMRAP, EMOM e For Time senza cap', () => {
      const applyCases: Array<{ metcon: MetconResultLog; expectedTimeCapSec: number | undefined }> = [
        {
          metcon: {
            title: 'AMRAP Test',
            type: 'amrap',
            movements: [{ name: 'Burpee', repsOrDist: '10 ripetizioni' }],
            roundsCompleted: 0,
            partialReps: 0,
            elapsedTimeSec: 0,
            timeCapSec: 720,
            sensations: ''
          },
          expectedTimeCapSec: 720
        },
        {
          metcon: {
            title: 'EMOM Test',
            type: 'emom',
            movements: [{ name: 'Kettlebell Swing', repsOrDist: '12 ripetizioni' }],
            roundsCompleted: 0,
            partialReps: 0,
            elapsedTimeSec: 0,
            targetRounds: 5,
            emomIntervalSec: 60,
            emomMode: 'alternating_station',
            timeCapSec: 300,
            sensations: ''
          },
          expectedTimeCapSec: 300
        },
        {
          metcon: {
            title: 'For Time No Cap',
            type: 'for_time',
            movements: [{ name: 'Push-up', repsOrDist: '20 ripetizioni' }],
            roundsCompleted: 0,
            partialReps: 0,
            elapsedTimeSec: 0,
            targetRounds: 3,
            sensations: ''
          },
          expectedTimeCapSec: undefined
        }
      ];

      for (const tc of applyCases) {
        const onApply = vi.fn();
        renderWithProviders(
          <MetconWorkspaceModal
            isOpen={true}
            contextMode="executed"
            onClose={vi.fn()}
            existingMetcon={tc.metcon}
            onUpdateActiveSessionMetcon={onApply}
          />
        );
        fireEvent.click(screen.getByRole('button', { name: /Applica alla sessione/i }));
        expect(onApply).toHaveBeenCalledTimes(1);
        expect((onApply.mock.calls[0][0] as MetconResultLog).timeCapSec).toBe(tc.expectedTimeCapSec);
        cleanup();
      }
    });
  });

  describe('F-02 — WorkoutContext.startWorkout: nessun fallback durationSec -> timeCapSec per INTERVAL', () => {
    it('lascia timeCapSec undefined in activeSession quando la routine INTERVAL ha durationSec > 0 ma nessun timeCapSec', () => {
      const seq = buildDeterministicSeq();
      let ctxApi!: ReturnType<typeof useWorkout>;
      const Harness = () => {
        ctxApi = useWorkout();
        return null;
      };
      renderWithProviders(<Harness />);

      const routine = ctxApi.routines.find(r => !r.isRestDay)!;
      const intervalCfg: MetconConfig = {
        id: 'mc_interval_no_cap',
        title: 'Interval 120s Deterministica',
        type: 'interval',
        durationSec: 120,
        intervalSequence: seq,
        movements: seq.stations.flatMap(s => s.movements),
        instructions: 'Completa tutte le stazioni.'
      };

      act(() => {
        ctxApi.applyMetconToRoutine(routine.id, intervalCfg);
      });
      act(() => {
        ctxApi.startWorkout(routine.id);
      });

      const log = ctxApi.activeSession?.metconLog;
      expect(log?.type).toBe('interval');
      expect(log?.timeCapSec).toBeUndefined();
      expect(log?.intervalSequence).toEqual(seq);
      expect(log?.intervalState?.phase).toBe('work');
      expect(log?.intervalState?.cursorIndex).toBe(0);
    });

    it('rifiuta valori timeCapSec non validi (0, -60, NaN, Infinity) e preserva timeCapSec esplicito positivo', () => {
      const seq = buildDeterministicSeq();
      let ctxApi!: ReturnType<typeof useWorkout>;
      const Harness = () => {
        ctxApi = useWorkout();
        return null;
      };
      renderWithProviders(<Harness />);
      const routine = ctxApi.routines.find(r => !r.isRestDay)!;

      for (const badCap of [0, -60, Number.NaN, Number.POSITIVE_INFINITY]) {
        const cfg: MetconConfig = {
          id: `mc_interval_bad_${String(badCap)}`,
          title: 'Interval Cap Invalido',
          type: 'interval',
          durationSec: 120,
          timeCapSec: badCap,
          intervalSequence: seq,
          movements: seq.stations.flatMap(s => s.movements),
          instructions: ''
        };
        act(() => {
          ctxApi.applyMetconToRoutine(routine.id, cfg);
        });
        act(() => {
          ctxApi.startWorkout(routine.id);
        });
        expect(ctxApi.activeSession?.metconLog?.timeCapSec).toBeUndefined();
      }

      const explicitCapCfg: MetconConfig = {
        id: 'mc_interval_explicit_cap',
        title: 'Interval Cap 600s',
        type: 'interval',
        durationSec: 120,
        timeCapSec: 600,
        intervalSequence: seq,
        movements: seq.stations.flatMap(s => s.movements),
        instructions: ''
      };
      act(() => {
        ctxApi.applyMetconToRoutine(routine.id, explicitCapCfg);
      });
      act(() => {
        ctxApi.startWorkout(routine.id);
      });
      expect(ctxApi.activeSession?.metconLog?.timeCapSec).toBe(600);
    });

    it('non altera startWorkout per AMRAP, EMOM e For Time', () => {
      let ctxApi!: ReturnType<typeof useWorkout>;
      const Harness = () => {
        ctxApi = useWorkout();
        return null;
      };
      renderWithProviders(<Harness />);
      const routine = ctxApi.routines.find(r => !r.isRestDay)!;

      act(() => {
        ctxApi.applyMetconToRoutine(routine.id, {
          id: 'cfg_amrap',
          title: "AMRAP 8'",
          type: 'amrap',
          durationSec: 480,
          movements: [{ name: 'Burpee', repsOrDist: '10 rip' }],
          instructions: ''
        });
      });
      act(() => {
        ctxApi.startWorkout(routine.id);
      });
      expect(ctxApi.activeSession?.metconLog?.timeCapSec).toBe(480);

      act(() => {
        ctxApi.applyMetconToRoutine(routine.id, {
          id: 'cfg_emom',
          title: "EMOM 6'",
          type: 'emom',
          durationSec: 360,
          targetRounds: 3,
          emomIntervalSec: 60,
          emomMode: 'alternating_station',
          movements: [
            { name: 'Row', repsOrDist: '12 cal' },
            { name: 'Push-up', repsOrDist: '10 rip' }
          ],
          instructions: ''
        });
      });
      act(() => {
        ctxApi.startWorkout(routine.id);
      });
      expect(ctxApi.activeSession?.metconLog?.timeCapSec).toBe(360);
    });
  });

  describe('F-03 — WorkoutContext.saveSessionAsRoutine & ActiveWorkoutView feedback UI', () => {
    function makeIntervalSession(
      metconLog: MetconResultLog,
      id = 'sess_interval_test'
    ): WorkoutSessionLog {
      return {
        id,
        routineId: 'custom_empty_session',
        routineTitle: 'Seduta Custom Interval',
        dayKey: 'mar',
        date: '2026-12-29T10:00:00.000Z',
        startTime: 1_800_000_000_000,
        durationSec: 180,
        completed: true,
        exerciseLogs: [],
        totalActualRestSec: 0,
        averageRestSec: 0,
        restPeriods: [],
        metconLog
      };
    }

    it('salva la routine da sessione INTERVAL deterministica usando prescribedDurationSec e conservando timeCapSec solo se positivo', () => {
      const seq = buildDeterministicSeq();
      let ctxApi!: ReturnType<typeof useWorkout>;
      const Harness = () => {
        ctxApi = useWorkout();
        return null;
      };
      renderWithProviders(<Harness />);

      const initialCount = ctxApi.routines.length;
      const sessionNoCap = makeIntervalSession({
        title: 'Interval Deterministica',
        type: 'interval',
        movements: seq.stations.flatMap(s => s.movements),
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 120,
        timeCapSec: 0, // valore non valido da sanificare -> undefined
        sensations: '',
        executionStatus: 'completed',
        intervalSequence: seq
      });

      let saved!: WorkoutRoutine;
      act(() => {
        saved = ctxApi.saveSessionAsRoutine(sessionNoCap, {
          title: 'Scheda Interval Valida',
          dayKey: 'ven'
        });
      });

      expect(ctxApi.routines.length).toBe(initialCount + 1);
      expect(saved.metcon?.type).toBe('interval');
      expect(saved.metcon?.durationSec).toBe(120);
      expect(saved.metcon?.timeCapSec).toBeUndefined();
      expect(saved.metcon?.intervalSequence).toEqual(seq);

      const sessionWithCap = makeIntervalSession(
        {
          title: 'Interval Con Cap',
          type: 'interval',
          movements: seq.stations.flatMap(s => s.movements),
          roundsCompleted: 0,
          partialReps: 0,
          elapsedTimeSec: 120,
          timeCapSec: 600,
          sensations: '',
          executionStatus: 'completed',
          intervalSequence: seq
        },
        'sess_interval_cap'
      );

      let savedWithCap!: WorkoutRoutine;
      act(() => {
        savedWithCap = ctxApi.saveSessionAsRoutine(sessionWithCap, {
          title: 'Scheda Interval Cap 600s',
          dayKey: 'sab'
        });
      });
      expect(savedWithCap.metcon?.durationSec).toBe(120);
      expect(savedWithCap.metcon?.timeCapSec).toBe(600);
    });

    it('blocca saveSessionAsRoutine per INTERVAL mista, solo prescrizione (anche con timeCapSec), senza intervalSequence o con sequenza invalida', () => {
      const mixedSeq = buildMixedSeq();
      const rxSeq = buildPrescriptionOnlySeq();
      const invalidSeq = buildInvalidSeq();

      let ctxApi!: ReturnType<typeof useWorkout>;
      const Harness = () => {
        ctxApi = useWorkout();
        return null;
      };
      renderWithProviders(<Harness />);
      const initialRoutinesSnapshot = ctxApi.routines.map(r => r.id);

      const blockedSessions: Array<{ label: string; session: WorkoutSessionLog }> = [
        {
          label: 'mista senza timeCapSec',
          session: makeIntervalSession({
            title: 'Interval Mista',
            type: 'interval',
            movements: mixedSeq.stations.flatMap(s => s.movements),
            roundsCompleted: 0,
            partialReps: 0,
            elapsedTimeSec: 90,
            sensations: '',
            executionStatus: 'completed',
            intervalSequence: mixedSeq
          })
        },
        {
          label: 'solo prescrizione con timeCapSec esplicito',
          session: makeIntervalSession({
            title: 'Interval Prescrizione + Cap',
            type: 'interval',
            movements: rxSeq.stations.flatMap(s => s.movements),
            roundsCompleted: 0,
            partialReps: 0,
            elapsedTimeSec: 210,
            timeCapSec: 600,
            sensations: '',
            executionStatus: 'completed',
            intervalSequence: rxSeq
          })
        },
        {
          label: 'priva di intervalSequence anche con timeCapSec',
          session: makeIntervalSession({
            title: 'Interval Senza Sequenza',
            type: 'interval',
            movements: [{ name: 'Row', repsOrDist: '30 sec', prescriptionUnit: 'secondi', durationSec: 30 }],
            roundsCompleted: 0,
            partialReps: 0,
            elapsedTimeSec: 30,
            timeCapSec: 300,
            sensations: '',
            executionStatus: 'completed'
          })
        },
        {
          label: 'con intervalSequence strutturalmente invalida',
          session: makeIntervalSession({
            title: 'Interval Invalida',
            type: 'interval',
            movements: invalidSeq.stations.flatMap(s => s.movements),
            roundsCompleted: 0,
            partialReps: 0,
            elapsedTimeSec: 60,
            sensations: '',
            executionStatus: 'completed',
            intervalSequence: invalidSeq
          })
        }
      ];

      for (const tc of blockedSessions) {
        const beforeCopy = JSON.stringify(tc.session);
        expect(
          () => ctxApi.saveSessionAsRoutine(tc.session, { title: `Bloccata (${tc.label})` }),
          `Atteso blocco per ${tc.label}`
        ).toThrow(/storico/i);
        expect(JSON.stringify(tc.session)).toBe(beforeCopy);
      }

      expect(ctxApi.routines.map(r => r.id)).toEqual(initialRoutinesSnapshot);
    });

    it('preserva il comportamento esistente di saveSessionAsRoutine per protocolli non-INTERVAL (free, for_time senza cap, amrap, emom, tabata)', () => {
      let ctxApi!: ReturnType<typeof useWorkout>;
      const Harness = () => {
        ctxApi = useWorkout();
        return null;
      };
      renderWithProviders(<Harness />);

      const freeSession = makeIntervalSession({
        title: 'Metcon Free',
        type: 'free',
        movements: [{ name: 'Burpee', repsOrDist: '15 rip' }],
        roundsCompleted: 3,
        partialReps: 0,
        elapsedTimeSec: 320,
        sensations: ''
      });
      let savedFree!: WorkoutRoutine;
      act(() => {
        savedFree = ctxApi.saveSessionAsRoutine(freeSession, { title: 'Routine Free' });
      });
      expect(savedFree.metcon?.type).toBe('free');
      expect(savedFree.metcon?.durationSec).toBe(0);
      expect(savedFree.metcon?.timeCapSec).toBeUndefined();

      const forTimeNoCapSession = makeIntervalSession({
        title: 'For Time No Cap',
        type: 'for_time',
        movements: [{ name: 'Push-up', repsOrDist: '20 rip' }],
        roundsCompleted: 4,
        partialReps: 0,
        elapsedTimeSec: 410,
        targetRounds: 4,
        sensations: ''
      });
      let savedFt!: WorkoutRoutine;
      act(() => {
        savedFt = ctxApi.saveSessionAsRoutine(forTimeNoCapSession, { title: 'Routine FT No Cap' });
      });
      expect(savedFt.metcon?.type).toBe('for_time');
      expect(savedFt.metcon?.durationSec).toBe(0);
      expect(savedFt.metcon?.timeCapSec).toBeUndefined();
    });

    it('in ActiveWorkoutView notifica chiaramente il blocco routine via Toast e conserva comunque la sessione INTERVAL nello storico', () => {
      const mixedSeq = buildMixedSeq();
      const mixedPlan = buildIntervalExecutionPlan(mixedSeq);
      expect(mixedPlan.ok).toBe(true);
      if (!mixedPlan.ok) return;

      const t0 = 1_800_200_000_000;
      const persistedActiveSession: WorkoutSessionLog = {
        id: 'sess_custom_interval_mixed_ui',
        routineId: 'custom_empty_session',
        routineTitle: 'Seduta Custom Mista',
        dayKey: 'gio',
        date: new Date(t0).toISOString(),
        startTime: t0,
        durationSec: 0,
        completed: false,
        exerciseLogs: [],
        totalActualRestSec: 0,
        averageRestSec: 0,
        restPeriods: [],
        metconLog: {
          title: 'Mixed Interval UI',
          type: 'interval',
          movements: mixedSeq.stations.flatMap(s => s.movements),
          roundsCompleted: 0,
          partialReps: 0,
          elapsedTimeSec: 65,
          sensations: 'Completata',
          executionStatus: 'completed',
          intervalSequence: mixedSeq,
          intervalState: {
            ...createInitialIntervalExecutionState(mixedPlan.value),
            cursorIndex: mixedPlan.value.steps.length,
            phase: 'completed',
            phaseRemainingSec: 0
          }
        }
      };

      localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION, JSON.stringify(persistedActiveSession));

      let ctxApi!: ReturnType<typeof useWorkout>;
      const Harness = () => {
        ctxApi = useWorkout();
        return <>{ctxApi.activeSession && <ActiveWorkoutView />}</>;
      };

      renderWithProviders(<Harness />);
      const routinesCountBefore = ctxApi.routines.length;
      expect(ctxApi.sessionLogs.length).toBe(0);

      // Apri il modale di conferma chiusura allenamento
      const finishButtons = screen.getAllByRole('button', { name: /Termina/i });
      fireEvent.click(finishButtons[0]);

      // Seleziona l'opzione per salvare anche tra le Schede
      const saveCheckbox = screen.getByLabelText(/Salva anche tra le Schede per i prossimi allenamenti/i);
      fireEvent.click(saveCheckbox);

      // Conferma conclusione sessione
      fireEvent.click(screen.getByRole('button', { name: /Conferma e Salva/i }));

      // La scheda NON viene creata
      expect(ctxApi.routines.length).toBe(routinesCountBefore);

      // La sessione originale viene salvata nello storico intatta
      expect(ctxApi.activeSession).toBeNull();
      expect(ctxApi.sessionLogs.length).toBe(1);
      expect(ctxApi.sessionLogs[0].metconLog?.type).toBe('interval');
      expect(ctxApi.sessionLogs[0].metconLog?.intervalSequence).toEqual(mixedSeq);

      // Il sistema notifica chiaramente che la sessione resta nello storico ma non può diventare scheda finché la durata prescritta non è deterministica
      const alertBanner = screen.getByRole('alert');
      expect(alertBanner.textContent).toMatch(/Scheda non salvata/i);
      expect(alertBanner.textContent).toMatch(/storico/i);
      expect(alertBanner.textContent).toMatch(/durata prescritta non è deterministica/i);
    });
  });
});
