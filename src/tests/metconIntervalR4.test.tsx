// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  MetconDomainWorkout,
  MetconIntervalSequenceSpec,
  MetconIntervalStationResult,
} from '../types/metconDomain';
import type {
  MetconResultLog,
  WorkoutRoutine,
  WorkoutSessionLog,
} from '../types/workout';
import {
  resolveCompletionOutcome,
  resolveEffectiveIncludeFinalRest,
  validateDomainWorkoutContracts,
  validateIntervalSequence,
} from '../utils/metconDomainContracts';
import {
  advanceIntervalStateByTime,
  buildIntervalExecutionPlan,
  confirmPrescriptionStation,
  createInitialIntervalExecutionState,
  pauseIntervalState,
  resetIntervalState,
  skipCurrentIntervalStep,
  startOrResumeIntervalState,
} from '../utils/intervalEngine';
import {
  deriveMetconTimerOutcome,
  resolveMetconCompletionRecord,
  resolveMetconElapsedSec,
} from '../utils/calorieCalculator';
import {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  LEGACY_V1_BACKUP_SCHEMA_VERSION,
  createBackupExport,
  executeBackupRestore,
  validateAndParseBackup,
} from '../utils/backupService';
import { METCON_GENERATOR_RULES_VERSION } from '../utils/metconGenerator';
import { DEFAULT_WEEKLY_ROUTINES } from '../data/defaultProgram';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { createMetconInventoryFromPreset } from '../utils/metconInventory';
import { STORAGE_KEYS } from '../utils/storagePersistence';
import { ThemeProvider } from '../context/ThemeContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { MetconSection } from '../components/MetconSection';
import { WorkoutHistoryView } from '../components/WorkoutHistoryView';
import { MetconWorkspaceModal } from '../components/MetconWorkspaceModal';
import { TabUiStateProvider } from '../context/TabUiStateContext';
import { ToastProvider } from '../context/ToastContext';
import { HeartRateProvider } from '../context/HeartRateContext';

vi.mock('../utils/audio', () => ({
  playTimerFinishBeep: vi.fn(),
  playShortBeep: vi.fn(),
  playCountdownWarningBeep: vi.fn(),
}));

const timedStation = (
  id: string,
  order: number,
  name: string,
  workSec: number,
  restAfterSec?: number,
  rounds?: number
) => ({
  id,
  order,
  label: name,
  ...(rounds !== undefined ? { rounds } : {}),
  completionTrigger: 'duration' as const,
  workSec,
  ...(restAfterSec !== undefined ? { restAfterSec } : {}),
  movements: [
    {
      name,
      repsOrDist: `${workSec} secondi`,
      prescriptionUnit: 'secondi' as const,
      durationSec: workSec,
    },
  ],
});

const prescriptionStation = (
  id: string,
  order: number,
  name: string,
  repsNum: number,
  restAfterSec?: number,
  rounds?: number
) => ({
  id,
  order,
  label: name,
  ...(rounds !== undefined ? { rounds } : {}),
  completionTrigger: 'prescription' as const,
  ...(restAfterSec !== undefined ? { restAfterSec } : {}),
  movements: [
    {
      name,
      repsOrDist: `${repsNum} ripetizioni`,
      prescriptionUnit: 'ripetizioni' as const,
      repsNum,
    },
  ],
});

const defaultFallbacks = {
  userProfile: { gender: 'uomo' as const, weightKg: 76, heightCm: 178, age: 30 },
  uiTheme: 'dark' as const,
  playedVolleyballFriday: false,
  prsResetAt: null,
};

function createMemStorage(initial: Record<string, string> = {}): Storage {
  const store = { ...initial };
  return {
    get length() {
      return Object.keys(store).length;
    },
    clear() {
      for (const k of Object.keys(store)) delete store[k];
    },
    getItem(key: string) {
      return key in store ? store[key] : null;
    },
    key(index: number) {
      return Object.keys(store)[index] ?? null;
    },
    removeItem(key: string) {
      delete store[key];
    },
    setItem(key: string, value: string) {
      store[key] = String(value);
    },
  };
}

describe('FASE M.4.3.4-R4 — Protocollo generico INTERVAL', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  describe('8.1 Dominio e validazione', () => {
    it('supporta full_sequence, per_station, override station.rounds e rifiuta station.rounds in full_sequence (D1)', () => {
      const fullSeq: MetconIntervalSequenceSpec = {
        repeatMode: 'full_sequence',
        rounds: 3,
        restMode: 'none',
        stations: [
          timedStation('s1', 0, 'Row Sprint', 30),
          timedStation('s2', 1, 'Plank Hold', 20),
        ],
      };
      expect(validateIntervalSequence(fullSeq, { requireStationIds: true })).toEqual([]);
      const fullPlan = buildIntervalExecutionPlan(fullSeq);
      expect(fullPlan.ok).toBe(true);
      if (fullPlan.ok) {
        expect(fullPlan.value.steps.map(s => (s.kind === 'work' ? `${s.stationId}:r${s.roundNumber}` : 'rest'))).toEqual([
          's1:r1',
          's2:r1',
          's1:r2',
          's2:r2',
          's1:r3',
          's2:r3',
        ]);
        expect(fullPlan.value.durationSummary.prescribedDurationSec).toBe(150);
      }

      // per_station con override su station 1: nessun recupero implicito tra ripetizioni consecutive
      const perStationSeq: MetconIntervalSequenceSpec = {
        repeatMode: 'per_station',
        rounds: 2,
        restMode: 'after_each_station',
        stations: [
          timedStation('s1', 0, 'Assault Bike', 20, 40, 3),
          timedStation('s2', 1, 'Hollow Hold', 30, 30),
        ],
      };
      expect(validateIntervalSequence(perStationSeq, { requireStationIds: true })).toEqual([]);
      const perStationPlan = buildIntervalExecutionPlan(perStationSeq);
      expect(perStationPlan.ok).toBe(true);
      if (perStationPlan.ok) {
        expect(
          perStationPlan.value.steps.map(s =>
            s.kind === 'work'
              ? `${s.stationId}#${s.stationRepetition}/${s.totalStationRepetitions}`
              : s.kind === 'rest'
              ? `rest:${s.durationSec}`
              : `${s.stationId}:rx`
          )
        ).toEqual([
          's1#1/3',
          's1#2/3',
          's1#3/3',
          'rest:40', // D2: una volta sola dopo le ripetizioni consecutive di s1
          's2#1/2',
          's2#2/2',
        ]);
        expect(perStationPlan.value.durationSummary.prescribedDurationSec).toBe(20 * 3 + 40 + 30 * 2);
      }

      // D1: rifiuta station.rounds quando repeatMode='full_sequence'
      const invalidFullOverride: MetconIntervalSequenceSpec = {
        ...fullSeq,
        stations: [timedStation('s1', 0, 'Row', 30, undefined, 2), timedStation('s2', 1, 'Plank', 20)],
      };
      expect(
        validateIntervalSequence(invalidFullOverride, { requireStationIds: true }).some(e =>
          e.includes('per_station')
        )
      ).toBe(true);
    });

    it('rispetta la matrice restMode (D2) e le regole/default di includeFinalRest (D3)', () => {
      const baseStations = [
        timedStation('s1', 0, 'SkiErg', 30, 15),
        timedStation('s2', 1, 'Bike', 30, 20),
      ];

      // Rifiuta per_station + between_rounds
      expect(
        validateIntervalSequence(
          {
            repeatMode: 'per_station',
            rounds: 3,
            restMode: 'between_rounds',
            restBetweenRoundsSec: 60,
            stations: [timedStation('s1', 0, 'SkiErg', 30), timedStation('s2', 1, 'Bike', 30)],
          },
          { requireStationIds: true }
        ).some(e => e.includes('between_rounds'))
      ).toBe(true);

      // Defaults includeFinalRest
      expect(resolveEffectiveIncludeFinalRest({ restMode: 'none' })).toBe(false);
      expect(resolveEffectiveIncludeFinalRest({ restMode: 'after_each_station' })).toBe(false);
      expect(
        resolveEffectiveIncludeFinalRest({ restMode: 'after_each_station', includeFinalRest: true })
      ).toBe(true);
      expect(resolveEffectiveIncludeFinalRest({ restMode: 'after_sequence' })).toBe(true);
      expect(
        resolveEffectiveIncludeFinalRest({ restMode: 'after_sequence', includeFinalRest: false })
      ).toBe(false);
      expect(resolveEffectiveIncludeFinalRest({ restMode: 'between_rounds' })).toBe(false);

      // D3: none e between_rounds rifiutano includeFinalRest=true; after_each_station lo consente
      expect(
        validateIntervalSequence(
          {
            repeatMode: 'full_sequence',
            rounds: 2,
            restMode: 'none',
            includeFinalRest: true,
            stations: [timedStation('s1', 0, 'Ski', 30)],
          },
          { requireStationIds: true }
        ).some(e => e.includes('includeFinalRest=true'))
      ).toBe(true);

      expect(
        validateIntervalSequence(
          {
            repeatMode: 'full_sequence',
            rounds: 2,
            restMode: 'between_rounds',
            restBetweenRoundsSec: 60,
            includeFinalRest: true,
            stations: [timedStation('s1', 0, 'Ski', 30)],
          },
          { requireStationIds: true }
        ).some(e => e.includes('includeFinalRest=true'))
      ).toBe(true);

      const withFinalStationRest = buildIntervalExecutionPlan({
        repeatMode: 'full_sequence',
        rounds: 2,
        restMode: 'after_each_station',
        includeFinalRest: true,
        stations: baseStations,
      });
      expect(withFinalStationRest.ok).toBe(true);
      if (withFinalStationRest.ok) {
        const lastStep = withFinalStationRest.value.steps[withFinalStationRest.value.steps.length - 1];
        expect(lastStep.kind).toBe('rest');
        if (lastStep.kind === 'rest') {
          expect(lastStep.isFinalRest).toBe(true);
          expect(lastStep.durationSec).toBe(20);
        }
        expect(withFinalStationRest.value.durationSummary.includesFinalRest).toBe(true);
        expect(withFinalStationRest.value.durationSummary.finalRestSec).toBe(20);
      }
    });

    it('rifiuta ID mancanti/duplicati, prescrizioni invalide, durate incoerenti e mantiene indipendenti i 3 assi di validazione', () => {
      // ID duplicati o mancanti in runtime
      expect(
        validateIntervalSequence(
          {
            repeatMode: 'full_sequence',
            rounds: 2,
            restMode: 'none',
            stations: [
              { order: 0, completionTrigger: 'duration', workSec: 30, movements: [{ name: 'Run', repsOrDist: '30s' }] },
            ],
          },
          { requireStationIds: true }
        ).some(e => e.includes('.id'))
      ).toBe(true);

      expect(
        validateIntervalSequence(
          {
            repeatMode: 'full_sequence',
            rounds: 2,
            restMode: 'none',
            stations: [timedStation('dup', 0, 'A', 30), timedStation('dup', 1, 'B', 30)],
          },
          { requireStationIds: true }
        ).some(e => e.includes('duplicato'))
      ).toBe(true);

      // Prescrizione manuale non accetta unità secondi o durationSec
      expect(
        validateIntervalSequence({
          repeatMode: 'full_sequence',
          rounds: 1,
          restMode: 'none',
          stations: [
            {
              id: 'bad_rx',
              order: 0,
              completionTrigger: 'prescription',
              movements: [
                { name: 'Dead Hang', repsOrDist: '30 secondi', prescriptionUnit: 'secondi', durationSec: 30 },
              ],
            },
          ],
        }).some(e => e.includes('secondi'))
      ).toBe(true);

      // Stazione mista -> partially_evaluable, nessuna stima inventata
      const mixedSeq: MetconIntervalSequenceSpec = {
        repeatMode: 'full_sequence',
        rounds: 2,
        restMode: 'after_each_station',
        stations: [
          timedStation('s1', 0, 'Assault Bike', 40, 20),
          prescriptionStation('s2', 1, 'Wall Ball', 15, 20),
        ],
      };
      const mixedPlan = buildIntervalExecutionPlan(mixedSeq);
      expect(mixedPlan.ok).toBe(true);
      if (mixedPlan.ok) {
        expect(mixedPlan.value.durationSummary.durationEvaluability).toBe('partially_evaluable');
        expect(mixedPlan.value.durationSummary.prescribedDurationSec).toBeNull();
        expect(mixedPlan.value.durationSummary.estimatedDurationSec).toBeNull();
        expect(mixedPlan.value.durationSummary.deterministicKnownDurationSec).toBe(140);
      }

      // 3 assi indipendenti in validateDomainWorkoutContracts
      const domainWorkout: MetconDomainWorkout = {
        id: 'w_interval_axes',
        title: 'Interval con movimento troppo lungo per workSec',
        origin: { originKind: 'custom' },
        protocolKind: 'interval',
        timerStrategy: 'structured_intervals',
        blocks: [
          {
            order: 0,
            role: 'main',
            protocolKind: 'interval',
            rounds: 2,
            movements: [{ name: 'Plank', repsOrDist: '45 secondi', prescriptionUnit: 'secondi', durationSec: 45 }],
            intervalSequence: {
              repeatMode: 'full_sequence',
              rounds: 2,
              restMode: 'none',
              stations: [
                {
                  id: 's1',
                  order: 0,
                  completionTrigger: 'duration',
                  workSec: 30,
                  movements: [
                    { name: 'Plank', repsOrDist: '45 secondi', prescriptionUnit: 'secondi', durationSec: 45 },
                  ],
                },
              ],
            },
          },
        ],
        timing: {
          estimatedDurationSec: 60,
          prescribedDurationSec: 60,
          durationEvaluability: 'evaluable',
        },
        instructions: 'Test indipendenza assi',
      };
      const contractReport = validateDomainWorkoutContracts(domainWorkout);
      expect(contractReport.structuralValidity.ok).toBe(true);
      expect(contractReport.temporalFeasibility.status).toBe('not_feasible');
      expect(contractReport.durationEvaluability).toBe('evaluable');
    });
  });

  describe('8.2 Esecuzione runtime, timer deterministico, ripresa dopo ricaricamento e UI', () => {
    it('esegue una sequenza con 2 stazioni temporizzate + recupero tracciando totalRestSecExecuted e completamento oggettivo', () => {
      const seq: MetconIntervalSequenceSpec = {
        repeatMode: 'full_sequence',
        rounds: 2,
        restMode: 'after_each_station',
        stations: [
          timedStation('s1', 0, 'Row', 20, 10),
          timedStation('s2', 1, 'Ski', 15, 10),
        ],
      };
      const planRes = buildIntervalExecutionPlan(seq);
      expect(planRes.ok).toBe(true);
      if (!planRes.ok) return;
      const plan = planRes.value;

      const t0 = 1_800_000_000_000;
      let st = startOrResumeIntervalState(plan, createInitialIntervalExecutionState(plan), t0);
      expect(st.phase).toBe('work');
      expect(st.currentStationId).toBe('s1');

      // Dopo 22s -> completata s1 (20s), in rest da 10s con 8s rimanenti
      st = advanceIntervalStateByTime(plan, st, t0 + 22_000);
      expect(st.phase).toBe('rest');
      expect(st.phaseRemainingSec).toBe(8);
      expect(st.stationResults[0].status).toBe('completed_by_timer');
      expect(st.stationResults[1].status).toBe('pending');

      // Pausa a 24s e ripresa dopo 60s offline -> pausa mantiene 6s rimanenti
      st = pauseIntervalState(plan, st, t0 + 24_000);
      expect(st.phaseRemainingSec).toBe(6);
      expect(st.phaseStartedAtMs).toBeUndefined();

      const tResume = t0 + 84_000;
      st = startOrResumeIntervalState(plan, st, tResume);
      expect(st.phaseRemainingSec).toBe(6);

      // Avanza fino alla fine completa (rest rimanente 6 + s2 15 + rest 10 + s1 20 + rest 10 + s2 15 = 76s; finale default false quindi no rest finale)
      st = advanceIntervalStateByTime(plan, st, tResume + 100_000);
      expect(st.phase).toBe('completed');
      expect(st.totalRestSecExecuted).toBe(30); // 10 after s1 r1 + 10 after s2 r1 + 10 after s1 r2
      expect(st.stationResults.every(s => s.status === 'completed_by_timer')).toBe(true);
    });

    it('gestisce sequenza mista (duration + prescription): non completa mai automaticamente la prescrizione anche su salti temporali enormi', () => {
      const seq: MetconIntervalSequenceSpec = {
        repeatMode: 'full_sequence',
        rounds: 1,
        restMode: 'after_each_station',
        stations: [
          timedStation('s1', 0, 'Assault Bike', 20, 10),
          prescriptionStation('s2', 1, 'Burpee', 15, 10),
          timedStation('s3', 2, 'Plank', 20),
        ],
      };
      const planRes = buildIntervalExecutionPlan(seq);
      expect(planRes.ok).toBe(true);
      if (!planRes.ok) return;
      const plan = planRes.value;

      const t0 = 1_800_000_000_000;
      let st = startOrResumeIntervalState(plan, createInitialIntervalExecutionState(plan), t0);

      // Salto temporale di 10 minuti -> deve fermarsi ESATTAMENTE su awaiting_prescription (s2)
      st = advanceIntervalStateByTime(plan, st, t0 + 600_000);
      expect(st.phase).toBe('awaiting_prescription');
      expect(st.phaseRemainingSec).toBeNull();
      expect(st.phaseStartedAtMs).toBeUndefined();
      expect(st.currentStationId).toBe('s2');
      expect(st.stationResults[0].status).toBe('completed_by_timer');
      expect(st.stationResults[1].status).toBe('pending');
      expect(st.stationResults[2].status).toBe('pending');

      // Tentativo di riavvio timer su awaiting_prescription è bloccato
      expect(startOrResumeIntervalState(plan, st, t0 + 601_000)).toEqual(st);

      // Conferma esplicita della stazione a prescrizione -> passa al recupero 10s
      st = confirmPrescriptionStation(plan, st, t0 + 605_000, true);
      expect(st.stationResults[1].status).toBe('confirmed_manual');
      expect(st.phase).toBe('rest');
      expect(st.phaseRemainingSec).toBe(10);

      // Doppio confirm su fase rest deve essere no-op
      expect(confirmPrescriptionStation(plan, st, t0 + 605_100, true)).toEqual(st);

      // Salta pausa -> passa subito a s3 work
      st = skipCurrentIntervalStep(plan, st, t0 + 606_000, true);
      expect(st.phase).toBe('work');
      expect(st.currentStationId).toBe('s3');
      expect(st.stationResults[2].status).toBe('pending');
    });

    it('ripristina dopo ricaricamento durante work/rest, ferma su awaiting_prescription, supporta skip, interrupt, reset e WorkoutHistoryView', () => {
      const seq: MetconIntervalSequenceSpec = {
        repeatMode: 'full_sequence',
        rounds: 1,
        restMode: 'after_each_station',
        stations: [
          timedStation('s1', 0, 'Row Sprint', 15, 10),
          prescriptionStation('s2', 1, 'Goblet Squat', 12, 10),
          timedStation('s3', 2, 'Farmers Carry', 20),
        ],
      };

      const tSaved = 1_800_100_000_000;
      vi.useFakeTimers();
      vi.setSystemTime(tSaved);

      const planRes = buildIntervalExecutionPlan(seq);
      expect(planRes.ok).toBe(true);
      if (!planRes.ok) return;
      const initialState = createInitialIntervalExecutionState(planRes.value);
      const startedState = startOrResumeIntervalState(planRes.value, initialState, tSaved);

      const persistedActive: WorkoutSessionLog = {
        id: 'sess_interval_reload',
        routineId: 'metcon_standalone',
        routineTitle: 'Interval Reload Test',
        date: new Date(tSaved).toISOString(),
        startTime: tSaved,
        durationSec: 0,
        completed: false,
        exerciseLogs: [],
        totalActualRestSec: 0,
        averageRestSec: 0,
        restPeriods: [],
        metconLog: {
          title: 'Mixed Interval',
          type: 'interval',
          movements: seq.stations.flatMap(s => s.movements),
          roundsCompleted: 0,
          partialReps: 0,
          elapsedTimeSec: 0,
          sensations: '',
          executionStatus: 'started',
          activeTimerStartedAt: tSaved,
          intervalSequence: seq,
          intervalState: startedState,
        },
      };
      localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION, JSON.stringify(persistedActive));

      // Simula ricaricamento dell'app 20s dopo -> s1 completata (15s), rest 10s a metà (5s rimasti)
      vi.setSystemTime(tSaved + 20_000);

      let workoutCtx!: ReturnType<typeof useWorkout>;
      const Harness = () => {
        workoutCtx = useWorkout();
        return (
          <div>
            {workoutCtx.activeSession?.metconLog && (
              <MetconSection
                metconLog={workoutCtx.activeSession.metconLog}
                onUpdate={updater =>
                  workoutCtx.updateActiveSession(prev =>
                    prev.metconLog ? { ...prev, metconLog: updater(prev.metconLog) } : prev
                  )
                }
                onOpenCustomizer={vi.fn()}
              />
            )}
            <WorkoutHistoryView />
          </div>
        );
      };

      render(
        <ThemeProvider>
          <WorkoutProvider>
            <Harness />
          </WorkoutProvider>
        </ThemeProvider>
      );

      // Tick effect di syncMetconTimer porta in awaiting_prescription dopo altri 6s
      act(() => {
        vi.advanceTimersByTime(6_000);
      });

      expect(workoutCtx.activeSession?.metconLog?.intervalState?.phase).toBe('awaiting_prescription');
      expect(workoutCtx.activeSession?.metconLog?.activeTimerStartedAt).toBeUndefined();
      expect(screen.getByTestId('interval-phase-card').getAttribute('data-interval-phase')).toBe(
        'awaiting_prescription'
      );

      // Conferma s2 dalla UI -> entra in rest
      fireEvent.click(screen.getByRole('button', { name: /Conferma stazione/i }));
      expect(workoutCtx.activeSession?.metconLog?.intervalState?.stationResults[1].status).toBe(
        'confirmed_manual'
      );
      expect(workoutCtx.activeSession?.metconLog?.intervalState?.phase).toBe('rest');

      // Salta pausa -> passa a s3 work
      fireEvent.click(screen.getByRole('button', { name: /Salta pausa/i }));
      expect(workoutCtx.activeSession?.metconLog?.intervalState?.currentStationId).toBe('s3');
      expect(workoutCtx.activeSession?.metconLog?.intervalState?.phase).toBe('work');

      // Salta s3 -> completa sequenza in stato PARZIALE (2 completate, 1 saltata)
      fireEvent.click(screen.getByRole('button', { name: /Salta stazione/i }));
      expect(workoutCtx.activeSession?.metconLog?.intervalState?.phase).toBe('completed');
      expect(workoutCtx.activeSession?.metconLog?.completionRecord?.completionState).toBe('partial');
      expect(screen.getByTestId('interval-partial-banner')).toBeTruthy();
      expect(screen.queryByRole('button', { name: /Conferma completamento/i })).toBeNull();

      // Finisci sessione -> salva in storico e mostra conteggio stazioni in WorkoutHistoryView
      act(() => {
        workoutCtx.finishWorkout();
      });

      expect(workoutCtx.sessionLogs.length).toBe(1);
      const savedLog = workoutCtx.sessionLogs[0].metconLog!;
      expect(savedLog.type).toBe('interval');
      expect(savedLog.activeTimerStartedAt).toBeUndefined();
      expect(savedLog.intervalState?.phaseStartedAtMs).toBeUndefined();
      expect(savedLog.completionRecord?.completionState).toBe('partial');

      // Test reset su una nuova istanza standalone
      act(() => {
        workoutCtx.startMetconWorkout({
          title: 'Resettable Interval',
          type: 'interval',
          movements: seq.stations.flatMap(s => s.movements),
          roundsCompleted: 0,
          partialReps: 0,
          elapsedTimeSec: 12,
          sensations: '',
          executionStatus: 'started',
          intervalSequence: seq,
          intervalState: {
            ...startedState,
            cursorIndex: 1,
            phase: 'rest',
          },
        });
      });

      expect(resetIntervalState(seq)?.cursorIndex).toBe(0);
      fireEvent.click(screen.getByLabelText('Azzera timer Metcon'));
      fireEvent.click(screen.getByRole('button', { name: /Conferma azzeramento/i }));
      expect(workoutCtx.activeSession?.metconLog?.intervalState?.cursorIndex).toBe(0);
      expect(workoutCtx.activeSession?.metconLog?.elapsedTimeSec).toBe(0);
      expect(workoutCtx.activeSession?.metconLog?.completionRecord).toBeUndefined();
    });

    it('aggiorna elapsedTimeSec senza inventare durate su stazioni a prescrizione e supporta interruzione manuale esplicita', () => {
      const seq: MetconIntervalSequenceSpec = {
        repeatMode: 'full_sequence',
        rounds: 1,
        restMode: 'none',
        stations: [
          timedStation('s1', 0, 'Row', 30),
          prescriptionStation('s2', 1, 'Burpee', 20),
        ],
      };
      const planRes = buildIntervalExecutionPlan(seq);
      expect(planRes.ok).toBe(true);
      if (!planRes.ok) return;

      const t0 = 1_800_200_000_000;
      const metcon: MetconResultLog = {
        title: 'Interrupt Interval',
        type: 'interval',
        movements: seq.stations.flatMap(s => s.movements),
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 10,
        activeTimerStartedAt: t0,
        sensations: '',
        executionStatus: 'started',
        intervalSequence: seq,
        intervalState: {
          ...createInitialIntervalExecutionState(planRes.value),
          phaseRemainingSec: 20,
          phaseStartedAtMs: t0,
        },
      };

      // Sequenza mista non ha timeCap totale -> elapsed non viene cappato artificialmente a 30s
      expect(resolveMetconElapsedSec(metcon, t0 + 15_000)).toBe(25);
      expect(deriveMetconTimerOutcome(metcon, t0 + 15_000)).toBe('running');
      const interrupted = resolveMetconCompletionRecord(metcon, t0 + 15_000, {
        timerOutcomeOverride: 'interrupted',
      });
      expect(interrupted.timerOutcome).toBe('interrupted');
      expect(interrupted.completionState).toBe('partial');
      expect(interrupted.evidenceKind).toBe('objective_incomplete');
    });
  });

  describe('8.3 Invarianti completamento, cursor != completion, conferma manuale e regressione R3.1', () => {
    it('cursor alla fine NON basta per completed, pending/skipped bloccano objective_complete e rifiutano conferma manuale', () => {
      const pendingResults: MetconIntervalStationResult[] = [
        {
          stepIndex: 0,
          stationId: 's1',
          stationOrder: 0,
          roundNumber: 1,
          stationRepetition: 1,
          totalStationRepetitions: 1,
          completionTrigger: 'duration',
          status: 'completed_by_timer',
          actualWorkSec: 30,
        },
        {
          stepIndex: 1,
          stationId: 's2',
          stationOrder: 1,
          roundNumber: 1,
          stationRepetition: 1,
          totalStationRepetitions: 1,
          completionTrigger: 'prescription',
          status: 'pending',
        },
      ];

      const withPendingAtEnd = resolveCompletionOutcome({
        protocolKind: 'interval',
        timerOutcome: 'protocol_finished',
        stationResults: pendingResults,
        userConfirmedComplete: true,
      });
      expect(withPendingAtEnd.completionState).toBe('partial');
      expect(withPendingAtEnd.evidenceKind).toBe('objective_incomplete');
      expect(withPendingAtEnd.manualConfirmationApplied).toBe(false);
      expect(withPendingAtEnd.confirmationRejectedReason).toBeTruthy();

      const withSkipped: MetconIntervalStationResult[] = [
        pendingResults[0],
        { ...pendingResults[1], status: 'skipped' },
      ];
      const skippedRes = resolveCompletionOutcome({
        protocolKind: 'interval',
        timerOutcome: 'protocol_finished',
        stationResults: withSkipped,
        userConfirmedComplete: true,
      });
      expect(skippedRes.completionState).toBe('partial');
      expect(skippedRes.evidenceKind).toBe('objective_incomplete');
      expect(skippedRes.manualConfirmationApplied).toBe(false);

      const allCompleted: MetconIntervalStationResult[] = [
        pendingResults[0],
        { ...pendingResults[1], status: 'confirmed_manual' },
      ];
      const okRes = resolveCompletionOutcome({
        protocolKind: 'interval',
        timerOutcome: 'protocol_finished',
        stationResults: allCompleted,
        userConfirmedComplete: false,
      });
      expect(okRes.completionState).toBe('completed');
      expect(okRes.evidenceKind).toBe('objective_complete');
      expect(okRes.manualConfirmationApplied).toBe(false);
    });

    it('sostituzione in MetconWorkspaceModal invalida intervalState e completionRecord obsoleti', () => {
      const seq: MetconIntervalSequenceSpec = {
        repeatMode: 'full_sequence',
        rounds: 1,
        restMode: 'none',
        stations: [timedStation('s1', 0, 'Row', 30), timedStation('s2', 1, 'Bike', 30)],
      };
      const planRes = buildIntervalExecutionPlan(seq);
      expect(planRes.ok).toBe(true);
      if (!planRes.ok) return;

      const completedMetcon: MetconResultLog = {
        title: 'Interval Vecchio',
        type: 'interval',
        movements: seq.stations.flatMap(s => s.movements),
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 60,
        sensations: '',
        executionStatus: 'completed',
        intervalSequence: seq,
        intervalState: {
          ...createInitialIntervalExecutionState(planRes.value),
          cursorIndex: 2,
          phase: 'completed',
          phaseRemainingSec: 0,
          stationResults: planRes.value.stationSlots.map(s => ({
            ...s,
            status: 'completed_by_timer' as const,
            actualWorkSec: 30,
          })),
        },
        completionRecord: {
          timerOutcome: 'protocol_finished',
          completionState: 'completed',
          evidenceKind: 'objective_complete',
          manualConfirmationApplied: false,
        },
      };

      const onApply = vi.fn();
      render(
        <ThemeProvider>
          <ToastProvider>
            <TabUiStateProvider>
              <WorkoutProvider>
                <HeartRateProvider>
                  <MetconWorkspaceModal
                    isOpen={true}
                    contextMode="executed"
                    onClose={vi.fn()}
                    existingMetcon={completedMetcon}
                    onUpdateActiveSessionMetcon={onApply}
                  />
                </HeartRateProvider>
              </WorkoutProvider>
            </TabUiStateProvider>
          </ToastProvider>
        </ThemeProvider>
      );

      // Sostituzione interval -> amrap via Catalogo WOD: deve richiedere conferma e invalidare completionRecord precedente
      fireEvent.click(screen.getByRole('tab', { name: /Catalogo WOD/i }));
      fireEvent.click(screen.getByTestId('catalog-wod-card-cf_cindy'));
      fireEvent.click(screen.getByRole('button', { name: /Usa questo WOD/i }));
      const confirmSelect = screen.getByTestId('workspace-overwrite-confirm');
      fireEvent.click(
        confirmSelect.querySelectorAll('button')[1] as HTMLButtonElement
      );

      fireEvent.click(screen.getByRole('button', { name: /Applica alla sessione/i }));
      const confirmApply = screen.getByTestId('workspace-overwrite-confirm');
      fireEvent.click(
        confirmApply.querySelectorAll('button')[1] as HTMLButtonElement
      );

      expect(onApply).toHaveBeenCalledTimes(1);
      const applied = onApply.mock.calls[0][0] as MetconResultLog;
      expect(applied.type).toBe('amrap');
      expect(applied.intervalSequence).toBeUndefined();
      expect(applied.intervalState).toBeUndefined();
      expect(applied.completionRecord).toBeUndefined();
    });

    it('mantiene METCON_GENERATOR_RULES_VERSION = "2.3.0" e invariati AMRAP/ForTime/RoundsCap', () => {
      expect(METCON_GENERATOR_RULES_VERSION).toBe('2.3.0');

      const amrap: MetconResultLog = {
        title: "AMRAP 8'",
        type: 'amrap',
        movements: [{ name: 'Burpee', repsOrDist: '10 ripetizioni' }],
        roundsCompleted: 4,
        partialReps: 3,
        elapsedTimeSec: 480,
        timeCapSec: 480,
        sensations: '',
      };
      const amrapRec = resolveMetconCompletionRecord(amrap, 1_800_000_000_000);
      expect(amrapRec.timerOutcome).toBe('protocol_finished');
      expect(amrapRec.completionState).toBe('completed');

      const roundsCap: MetconResultLog = {
        title: 'Rounds Cap 4 giri',
        type: 'rounds_cap',
        movements: [{ name: 'Air Squat', repsOrDist: '15 ripetizioni' }],
        roundsCompleted: 2,
        partialReps: 0,
        targetRounds: 4,
        elapsedTimeSec: 480,
        timeCapSec: 480,
        sensations: '',
      };
      const rcRec = resolveMetconCompletionRecord(roundsCap, 1_800_000_000_000);
      expect(rcRec.timerOutcome).toBe('time_cap_reached');
      expect(rcRec.completionState).toBe('partial');
      expect(rcRec.evidenceKind).toBe('objective_incomplete');
    });
  });

  describe('8.4 Persistenza e Backup Schema V2 + Migrazione esplicita V1 → V2 (D5)', () => {
    it('esporta backup v2 con intervalSequence e intervalState e li ripristina in roundtrip completo', () => {
      const seq: MetconIntervalSequenceSpec = {
        repeatMode: 'per_station',
        rounds: 2,
        restMode: 'after_each_station',
        stations: [
          timedStation('s1', 0, 'Row', 30, 15, 3),
          prescriptionStation('s2', 1, 'Pull-up', 10),
        ],
      };
      const planRes = buildIntervalExecutionPlan(seq);
      expect(planRes.ok).toBe(true);
      if (!planRes.ok) return;

      const routineInterval: WorkoutRoutine = {
        ...DEFAULT_WEEKLY_ROUTINES[0],
        metcon: {
          id: 'mc_interval_rt',
          title: 'Row + Pull-up Interval',
          type: 'interval',
          durationSec: 0,
          intervalSequence: seq,
          movements: seq.stations.flatMap(s => s.movements),
          instructions: 'Mantieni ritmo alto sul Row.',
        },
      };

      const logInterval: WorkoutSessionLog = {
        id: 'sess_interval_rt',
        routineId: routineInterval.id,
        routineTitle: routineInterval.title,
        dayKey: 'lun',
        date: '2026-12-26T10:00:00.000Z',
        startTime: 1_800_000_000_000,
        endTime: 1_800_000_300_000,
        durationSec: 300,
        completed: true,
        exerciseLogs: [],
        totalActualRestSec: 0,
        averageRestSec: 0,
        restPeriods: [],
        metconLog: {
          title: routineInterval.metcon!.title,
          type: 'interval',
          movements: seq.stations.flatMap(s => s.movements),
          roundsCompleted: 0,
          partialReps: 0,
          elapsedTimeSec: 160,
          sensations: 'Buona tenuta',
          executionStatus: 'completed',
          intervalSequence: seq,
          intervalState: {
            ...createInitialIntervalExecutionState(planRes.value),
            cursorIndex: planRes.value.steps.length,
            phase: 'completed',
            phaseRemainingSec: 0,
            stationResults: planRes.value.stationSlots.map(slot => ({
              ...slot,
              status:
                slot.completionTrigger === 'duration'
                  ? ('completed_by_timer' as const)
                  : ('confirmed_manual' as const),
            })),
          },
          completionRecord: {
            timerOutcome: 'protocol_finished',
            completionState: 'completed',
            evidenceKind: 'objective_complete',
            manualConfirmationApplied: false,
            stationResults: planRes.value.stationSlots.map(slot => ({
              ...slot,
              status:
                slot.completionTrigger === 'duration'
                  ? ('completed_by_timer' as const)
                  : ('confirmed_manual' as const),
            })),
          },
        },
      };

      const exported = createBackupExport({
        routines: [routineInterval, ...DEFAULT_WEEKLY_ROUTINES.slice(1)],
        variants: INITIAL_EXERCISE_VARIANTS,
        variantWeights: {},
        sessionLogs: [logInterval],
        activeSession: null,
        userProfile: defaultFallbacks.userProfile,
        preferences: {
          uiTheme: 'dark',
          playedVolleyballFriday: false,
          prsResetAt: null,
          metconInventory: createMetconInventoryFromPreset('full_gym'),
        },
        progressions: { activeProgression: null },
      });

      expect(exported.ok).toBe(true);
      if (!exported.ok) return;
      expect(BACKUP_SCHEMA_VERSION).toBe(2);
      expect(exported.backup.schemaVersion).toBe(2);
      expect(exported.summary.sourceKind).toBe('v2');

      const parsed = validateAndParseBackup(exported.json, defaultFallbacks);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;
      expect(parsed.payload.summary.sourceKind).toBe('v2');
      expect(parsed.payload.backup.data.routines[0].metcon?.type).toBe('interval');
      expect(parsed.payload.backup.data.routines[0].metcon?.intervalSequence).toEqual(seq);
      expect(parsed.payload.backup.data.sessionLogs[0].metconLog?.intervalState?.phase).toBe(
        'completed'
      );

      const mem = createMemStorage();
      const restored = executeBackupRestore(parsed.payload, mem);
      expect(restored.ok).toBe(true);
      const restoredLogs = JSON.parse(mem.getItem(STORAGE_KEYS.SESSION_LOGS)!) as WorkoutSessionLog[];
      expect(restoredLogs[0].metconLog?.type).toBe('interval');
      expect(restoredLogs[0].metconLog?.completionRecord?.completionState).toBe('completed');
    });

    it('migra esplicitamente backup V1 validi a V2 preservando dati storici senza inventare INTERVAL o completionRecord', () => {
      const legacyV1Session: WorkoutSessionLog = {
        id: 'sess_v1_legacy',
        routineId: 'r_v1',
        routineTitle: 'Storico V1',
        dayKey: 'mer',
        date: '2026-10-15T09:00:00.000Z',
        startTime: 1_792_054_800_000,
        endTime: 1_792_055_800_000,
        durationSec: 1000,
        completed: true,
        exerciseLogs: [],
        totalActualRestSec: 0,
        averageRestSec: 0,
        restPeriods: [],
        metconLog: {
          title: 'AMRAP Storico',
          type: 'amrap',
          movements: [{ name: 'Burpee', repsOrDist: '10 ripetizioni' }],
          roundsCompleted: 5,
          partialReps: 4,
          elapsedTimeSec: 480,
          timeCapSec: 480,
          sensations: 'Storico pre-R3',
        },
      };

      const v1Payload = JSON.stringify({
        format: BACKUP_FORMAT,
        schemaVersion: LEGACY_V1_BACKUP_SCHEMA_VERSION,
        appVersion: '0.0.0',
        exportedAt: '2026-10-15T10:00:00.000Z',
        data: {
          routines: DEFAULT_WEEKLY_ROUTINES,
          variants: INITIAL_EXERCISE_VARIANTS,
          variantWeights: {},
          sessionLogs: [legacyV1Session],
          activeSession: null,
          userProfile: defaultFallbacks.userProfile,
          preferences: {
            uiTheme: 'dark',
            playedVolleyballFriday: false,
            prsResetAt: null,
          },
          progressions: { activeProgression: null },
        },
      });

      const res = validateAndParseBackup(v1Payload, defaultFallbacks);
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.payload.summary.sourceKind).toBe('v1_migrated');
      expect(res.payload.backup.schemaVersion).toBe(2);
      const migratedLog = res.payload.backup.data.sessionLogs[0].metconLog!;
      expect(migratedLog.type).toBe('amrap');
      expect(migratedLog.intervalSequence).toBeUndefined();
      expect(migratedLog.intervalState).toBeUndefined();
      expect(migratedLog.completionRecord).toBeUndefined();
    });

    it('rifiuta payload V1 contaminati con campi V2 (interval) o record V2 corrotti senza corruzione parziale', () => {
      const seq: MetconIntervalSequenceSpec = {
        repeatMode: 'full_sequence',
        rounds: 1,
        restMode: 'none',
        stations: [timedStation('s1', 0, 'Row', 30)],
      };

      // V1 che dichiara illegalmente type='interval'
      const contaminatedV1 = JSON.stringify({
        format: BACKUP_FORMAT,
        schemaVersion: 1,
        appVersion: '0.0.0',
        exportedAt: '2026-12-26T10:00:00.000Z',
        data: {
          routines: [
            {
              ...DEFAULT_WEEKLY_ROUTINES[0],
              metcon: {
                id: 'mc_illegal_v1',
                title: 'Illegal V1 Interval',
                type: 'interval',
                durationSec: 30,
                intervalSequence: seq,
                movements: seq.stations[0].movements,
                instructions: '',
              },
            },
            ...DEFAULT_WEEKLY_ROUTINES.slice(1),
          ],
          variants: INITIAL_EXERCISE_VARIANTS,
          variantWeights: {},
          sessionLogs: [],
          activeSession: null,
          userProfile: defaultFallbacks.userProfile,
          preferences: {
            uiTheme: 'dark',
            playedVolleyballFriday: false,
            prsResetAt: null,
          },
          progressions: { activeProgression: null },
        },
      });
      const v1Res = validateAndParseBackup(contaminatedV1, defaultFallbacks);
      expect(v1Res.ok).toBe(false);
      if (!v1Res.ok) {
        expect(v1Res.code).toBe('VALIDATION_ERROR');
      }

      // V2 con intervalSequence invalida (per_station + between_rounds) o intervalState incoerente
      const corruptV2 = JSON.stringify({
        format: BACKUP_FORMAT,
        schemaVersion: 2,
        appVersion: '0.0.0',
        exportedAt: '2026-12-26T10:00:00.000Z',
        data: {
          routines: DEFAULT_WEEKLY_ROUTINES,
          variants: INITIAL_EXERCISE_VARIANTS,
          variantWeights: {},
          sessionLogs: [
            {
              id: 'sess_corrupt_v2',
              routineId: 'r1',
              routineTitle: 'Corrupt V2',
              dayKey: 'lun',
              date: '2026-12-26T10:00:00.000Z',
              startTime: 1_800_000_000_000,
              endTime: 1_800_000_060_000,
              durationSec: 60,
              completed: true,
              exerciseLogs: [],
              totalActualRestSec: 0,
              averageRestSec: 0,
              restPeriods: [],
              metconLog: {
                title: 'Corrupt Interval',
                type: 'interval',
                movements: seq.stations[0].movements,
                roundsCompleted: 0,
                partialReps: 0,
                elapsedTimeSec: 30,
                sensations: '',
                intervalSequence: {
                  repeatMode: 'per_station',
                  rounds: 2,
                  restMode: 'between_rounds',
                  restBetweenRoundsSec: 60,
                  stations: seq.stations,
                },
              },
            },
          ],
          activeSession: null,
          userProfile: defaultFallbacks.userProfile,
          preferences: {
            uiTheme: 'dark',
            playedVolleyballFriday: false,
            prsResetAt: null,
          },
          progressions: { activeProgression: null },
        },
      });
      const v2Res = validateAndParseBackup(corruptV2, defaultFallbacks);
      expect(v2Res.ok).toBe(false);
    });
  });
});
