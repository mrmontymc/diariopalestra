// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '../context/ThemeContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { HeartRateProvider } from '../context/HeartRateContext';
import { ActiveWorkoutView } from '../components/ActiveWorkoutView';
import { WeightTrackingView } from '../components/WeightTrackingView';
import { ProgressionModal } from '../components/ProgressionModal';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { DEFAULT_WEEKLY_ROUTINES } from '../data/defaultProgram';
import { STORAGE_KEYS } from '../utils/storagePersistence';
import {
  calculateHistoricalEpley1RM,
  evaluateVariantInSession,
  getBestEstimated1RMFromStats,
  getSessionTimestampMs,
  isSetTargetHit,
  rebuildVariantWeightsFromHistory,
  reconcileActiveProgressionAfterSessionDelete
} from '../utils/weightStats';
import {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  createBackupExport,
  executeBackupRestore,
  validateAndParseBackup
} from '../utils/backupService';
import type {
  ActiveProgressionPlan,
  CardioUserProfile,
  ExerciseVariantStats,
  WorkoutRoutine,
  WorkoutSessionLog
} from '../types/workout';

const DEFAULT_PROFILE: CardioUserProfile = {
  gender: 'uomo',
  weightKg: 75,
  heightCm: 175,
  age: 30
};

function renderWithProviders(ui: React.ReactElement) {
  return render(
    <ThemeProvider>
      <WorkoutProvider>
        <HeartRateProvider>{ui}</HeartRateProvider>
      </WorkoutProvider>
    </ThemeProvider>
  );
}

function makeSession(overrides: Partial<WorkoutSessionLog> = {}): WorkoutSessionLog {
  return {
    id: 'sess_1',
    routineId: 'r_test',
    routineTitle: 'Test Session',
    dayKey: 'lun',
    date: '2026-11-10T10:00:00.000Z',
    startTime: Date.parse('2026-11-10T10:00:00.000Z'),
    endTime: Date.parse('2026-11-10T10:45:00.000Z'),
    durationSec: 2700,
    completed: true,
    exerciseLogs: [],
    totalActualRestSec: 0,
    averageRestSec: 0,
    restPeriods: [],
    ...overrides
  };
}

describe('C.2.2 — Storico pesi, PR, progressionStreak, Estimated 1RM e cancellazione coerente', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse('2026-11-20T12:00:00.000Z'));
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('Scenario 1, 2, 3: nessuna scrittura prematura su variantWeights durante modifiche/spunte/deselezioni e discard della seduta', () => {
    let workoutRef!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      workoutRef = useWorkout();
      return <ActiveWorkoutView />;
    };

    renderWithProviders(<Probe />);

    // Installazione pulita -> variantWeights vuoto
    expect(workoutRef.variantWeights).toEqual({});

    // Avvia la routine di default
    act(() => {
      workoutRef.startWorkout(DEFAULT_WEEKLY_ROUTINES[0].id);
    });

    // Scenario 1: Modifica carico su serie non completata (bottoni UI "Aumenta peso")
    const plusBtns = screen.getAllByRole('button', { name: /Aumenta peso/i });
    expect(plusBtns.length).toBeGreaterThan(0);
    fireEvent.click(plusBtns[0]);
    expect(workoutRef.activeSession?.exerciseLogs[0].sets[0].actualWeight).toBeGreaterThan(0);
    expect(workoutRef.variantWeights).toEqual({});

    // Scenario 2: Spunta una serie e poi deselezionala durante la seduta
    const completeSetBtns = screen.getAllByRole('button', { name: /Completa serie/i });
    fireEvent.click(completeSetBtns[0]);
    expect(workoutRef.activeSession?.exerciseLogs[0].sets[0].completed).toBe(true);
    // Nessuna mutazione prematura su variantWeights durante la seduta attiva
    expect(workoutRef.variantWeights).toEqual({});

    // Deseleziona la serie appena spuntata
    const uncheckBtn = screen.getByRole('button', { name: /Serie completata/i });
    fireEvent.click(uncheckBtn);
    expect(workoutRef.activeSession?.exerciseLogs[0].sets[0].completed).toBe(false);
    expect(workoutRef.variantWeights).toEqual({});

    // Scenario 3: Completa un giro e poi esegui discardActiveWorkout -> nessuna traccia in variantWeights o sessionLogs
    fireEvent.click(screen.getByRole('button', { name: /Completa Giro 1/i }));
    expect(workoutRef.activeSession?.exerciseLogs[0].sets[0].completed).toBe(true);
    act(() => {
      workoutRef.discardActiveWorkout();
    });
    expect(workoutRef.activeSession).toBeNull();
    expect(workoutRef.variantWeights).toEqual({});
    expect(workoutRef.sessionLogs).toEqual([]);
  });

  it('Scenario 4, 5, 6, 7: regole D1 (target hit +1, mancante/sotto target reset a 0 registrando eseguito, non eseguito invariato, blocchi multipli max +1)', () => {
    const s1 = makeSession({
      id: 's1',
      date: '2026-11-01T10:00:00.000Z',
      startTime: 1000,
      endTime: 2000,
      exerciseLogs: [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: [
            { setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true },
            { setNumber: 2, targetWeight: 100, actualWeight: 102.5, targetReps: 5, actualReps: 5, completed: true }
          ]
        }
      ]
    });

    // Scenario 4: tutte le serie prescritte in target -> streak = 1
    let rebuilt = rebuildVariantWeightsFromHistory({
      sessionLogs: [s1],
      existingVariantWeights: {},
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null
    });
    expect(rebuilt.back_squat.progressionStreak).toBe(1);

    // Scenario 7 (positivo): esercizio ripetuto in due blocchi della stessa seduta, tutti in target -> +1 solo (da 1 a 2)
    const s2 = makeSession({
      id: 's2',
      date: '2026-11-03T10:00:00.000Z',
      startTime: 3000,
      endTime: 4000,
      exerciseLogs: [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 100, actualWeight: 105, targetReps: 5, actualReps: 5, completed: true }]
        },
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 100, actualWeight: 105, targetReps: 5, actualReps: 6, completed: true }]
        }
      ]
    });
    rebuilt = rebuildVariantWeightsFromHistory({
      sessionLogs: [s2, s1],
      existingVariantWeights: {},
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null
    });
    expect(rebuilt.back_squat.progressionStreak).toBe(2);

    // Scenario 6: esercizio NON eseguito nella seduta (assente o tutte serie completed: false) -> streak resta 2
    const s3NotExecuted = makeSession({
      id: 's3',
      date: '2026-11-05T10:00:00.000Z',
      startTime: 5000,
      endTime: 6000,
      exerciseLogs: [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 105, actualWeight: 105, targetReps: 5, actualReps: 5, completed: false }]
        }
      ]
    });
    rebuilt = rebuildVariantWeightsFromHistory({
      sessionLogs: [s3NotExecuted, s2, s1],
      existingVariantWeights: {},
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null
    });
    expect(rebuilt.back_squat.progressionStreak).toBe(2);
    expect(rebuilt.back_squat.history).toHaveLength(2);

    // Scenario 5: serie sotto target (4 reps < 5 target) -> streak azzerato a 0, ma carico 110kg registrato
    const s4MissedReps = makeSession({
      id: 's4',
      date: '2026-11-07T10:00:00.000Z',
      startTime: 7000,
      endTime: 8000,
      exerciseLogs: [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: [
            { setNumber: 1, targetWeight: 105, actualWeight: 110, targetReps: 5, actualReps: 5, completed: true },
            { setNumber: 2, targetWeight: 105, actualWeight: 110, targetReps: 5, actualReps: 4, completed: true }
          ]
        }
      ]
    });
    rebuilt = rebuildVariantWeightsFromHistory({
      sessionLogs: [s4MissedReps, s3NotExecuted, s2, s1],
      existingVariantWeights: {},
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null
    });
    expect(rebuilt.back_squat.progressionStreak).toBe(0);
    expect(rebuilt.back_squat.maxWeightKg).toBe(110);
    expect(rebuilt.back_squat.lastUsedWeightKg).toBe(110);
    expect(rebuilt.back_squat.lastUsedReps).toBe(4);

    // Scenario 7 (negativo): blocco 1 ok, blocco 2 mancato -> streak torna a 0 dopo una seduta buona
    const s5Good = makeSession({
      id: 's5',
      date: '2026-11-08T10:00:00.000Z',
      startTime: 9000,
      endTime: 10000,
      exerciseLogs: [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true }]
        }
      ]
    });
    const s6SplitFail = makeSession({
      id: 's6',
      date: '2026-11-09T10:00:00.000Z',
      startTime: 11000,
      endTime: 12000,
      exerciseLogs: [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true }]
        },
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: false }]
        }
      ]
    });
    const evalSplit = evaluateVariantInSession(s6SplitFail, 'back_squat', INITIAL_EXERCISE_VARIANTS, DEFAULT_PROFILE);
    expect(evalSplit.executed).toBe(true);
    expect(evalSplit.targetHit).toBe(false);

    rebuilt = rebuildVariantWeightsFromHistory({
      sessionLogs: [s6SplitFail, s5Good],
      existingVariantWeights: {},
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null
    });
    expect(rebuilt.back_squat.progressionStreak).toBe(0);
  });

  it('Scenario 8: sedute archiviate fuori ordine cronologico producono output deterministico indipendente dall’ordine array', () => {
    const olderSession = makeSession({
      id: 'sess_older',
      date: '2026-11-01T10:00:00.000Z',
      startTime: Date.parse('2026-11-01T10:00:00.000Z'),
      endTime: Date.parse('2026-11-01T11:00:00.000Z'),
      exerciseLogs: [
        {
          variantId: 'panca_piana',
          variantName: 'Panca piana bilanciere',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 60, actualWeight: 90, targetReps: 5, actualReps: 3, completed: true }]
        }
      ]
    });
    const newerSession = makeSession({
      id: 'sess_newer',
      date: '2026-11-15T10:00:00.000Z',
      startTime: Date.parse('2026-11-15T10:00:00.000Z'),
      endTime: Date.parse('2026-11-15T11:00:00.000Z'),
      exerciseLogs: [
        {
          variantId: 'panca_piana',
          variantName: 'Panca piana bilanciere',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 70, actualWeight: 75, targetReps: 5, actualReps: 6, completed: true }]
        }
      ]
    });

    // Passiamo prima la vecchia e poi la nuova nell'array (ordine inverso!)
    const outA = rebuildVariantWeightsFromHistory({
      sessionLogs: [olderSession, newerSession],
      existingVariantWeights: {},
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null
    });
    const outB = rebuildVariantWeightsFromHistory({
      sessionLogs: [newerSession, olderSession],
      existingVariantWeights: {},
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null
    });

    expect(outA).toEqual(outB);
    expect(outA.panca_piana.lastUsedWeightKg).toBe(75);
    expect(outA.panca_piana.lastUsedReps).toBe(6);
    expect(outA.panca_piana.maxWeightKg).toBe(90);
    expect(outA.panca_piana.lastTrainedDate).toBe('2026-11-15T10:00:00.000Z');
  });

  it('Scenario 9: esercizio a corpo libero con zavorra 0 kg viene registrato, raggiunge target (H3) e viene recuperato da getLastRecordedWeightForVariant', () => {
    expect(
      isSetTargetHit({ completed: true, targetWeight: 0, actualWeight: 0, targetReps: 8, actualReps: 8 })
    ).toBe(true);

    // Prima una seduta con zavorra +10 kg, poi una seduta successiva a 0 kg
    const sWeighted = makeSession({
      id: 'pull_weighted',
      date: '2026-11-05T10:00:00.000Z',
      startTime: Date.parse('2026-11-05T10:00:00.000Z'),
      endTime: Date.parse('2026-11-05T10:40:00.000Z'),
      exerciseLogs: [
        {
          variantId: 'trazioni_sbarra',
          variantName: 'Trazioni alla sbarra',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 10, actualWeight: 10, targetReps: 5, actualReps: 5, completed: true }]
        }
      ]
    });

    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([sWeighted]));

    let workoutRef!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      workoutRef = useWorkout();
      return null;
    };
    renderWithProviders(<Probe />);

    // Fallback da sessionLogs per 10 kg
    expect(workoutRef.getLastRecordedWeightForVariant('trazioni_sbarra', 'Trazioni alla sbarra')).toBe(10);

    // Avvia seduta, esegui Trazioni con zavorra 0 kg (target 0 kg, reps 8) e finalizza
    act(() => {
      workoutRef.startEmptyWorkout('Trazioni BW');
    });
    act(() => {
      workoutRef.updateActiveSession(prev => ({
        ...prev,
        exerciseLogs: [
          {
            variantId: 'trazioni_sbarra',
            variantName: 'Trazioni alla sbarra',
            isFondamentale: true,
            sets: [
              { setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 8, actualReps: 8, completed: true }
            ]
          }
        ]
      }));
    });
    act(() => {
      workoutRef.finishWorkout();
    });

    expect(workoutRef.variantWeights.trazioni_sbarra.lastUsedWeightKg).toBe(0);
    expect(workoutRef.variantWeights.trazioni_sbarra.lastUsedReps).toBe(8);
    expect(workoutRef.variantWeights.trazioni_sbarra.progressionStreak).toBe(2);
    // Deve restituire 0 (il carico reale più recente), NON 10 né un fallback fittizio!
    expect(workoutRef.getLastRecordedWeightForVariant('trazioni_sbarra', 'Trazioni alla sbarra')).toBe(0);
  });

  it('Scenario 10, 11, 14: cancellazione seduta rimuove derivati, ricalcola PR e miglior Estimated 1RM distinto dall’ultimo carico', () => {
    const sBest1RM = makeSession({
      id: 'sess_best_1rm',
      date: '2026-11-01T10:00:00.000Z',
      startTime: Date.parse('2026-11-01T10:00:00.000Z'),
      endTime: Date.parse('2026-11-01T10:45:00.000Z'),
      exerciseLogs: [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: [
            // 100 kg x 10 -> Epley = 133.3 kg
            { setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 10, actualReps: 10, completed: true }
          ]
        },
        {
          variantId: 'curl_bilanciere',
          variantName: 'Curl bilanciere',
          isFondamentale: false,
          sets: [
            { setNumber: 1, targetWeight: 35, actualWeight: 35, targetReps: 10, actualReps: 10, completed: true }
          ]
        }
      ]
    });
    const sRecentLighter = makeSession({
      id: 'sess_recent_lighter',
      date: '2026-11-10T10:00:00.000Z',
      startTime: Date.parse('2026-11-10T10:00:00.000Z'),
      endTime: Date.parse('2026-11-10T10:45:00.000Z'),
      exerciseLogs: [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: [
            // 90 kg x 5 -> Epley = 105.0 kg (più recente, ma PR e 1RM più bassi!)
            { setNumber: 1, targetWeight: 90, actualWeight: 90, targetReps: 5, actualReps: 5, completed: true }
          ]
        }
      ]
    });

    const initialWeights = rebuildVariantWeightsFromHistory({
      sessionLogs: [sRecentLighter, sBest1RM],
      existingVariantWeights: {},
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null
    });
    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([sRecentLighter, sBest1RM]));
    window.localStorage.setItem(STORAGE_KEYS.VARIANT_WEIGHTS, JSON.stringify(initialWeights));

    let workoutRef!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      workoutRef = useWorkout();
      return (
        <div>
          <WeightTrackingView />
          <ProgressionModal isOpen={true} mode="setup" onClose={() => {}} />
        </div>
      );
    };
    renderWithProviders(<Probe />);

    // Scenario 14: miglior 1RM storico (133.3 kg) distinto dall'ultimo carico (90 kg x 5 -> 105 kg)
    expect(workoutRef.variantWeights.back_squat.lastUsedWeightKg).toBe(90);
    expect(workoutRef.variantWeights.back_squat.maxWeightKg).toBe(100);
    expect(
      getBestEstimated1RMFromStats(
        workoutRef.variantWeights.back_squat,
        INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'back_squat'),
        DEFAULT_PROFILE,
        null
      )
    ).toBe(133.3);
    // Verifica osservabile nella card di WeightTrackingView
    expect(screen.getByText(/133\.3 kg/)).toBeInTheDocument();

    // Scenario 10 & 11: cancella sess_best_1rm -> curl_bilanciere viene rimosso da variantWeights (nessun record fittizio a 0),
    // mentre back_squat aggiorna PR a 90 kg e 1RM stimato a 105 kg
    act(() => {
      workoutRef.deleteSessionLog('sess_best_1rm');
    });

    expect(workoutRef.sessionLogs.map(s => s.id)).toEqual(['sess_recent_lighter']);
    expect(workoutRef.variantWeights.curl_bilanciere).toBeUndefined();
    expect(workoutRef.variantWeights.back_squat.maxWeightKg).toBe(90);
    expect(workoutRef.variantWeights.back_squat.lastUsedWeightKg).toBe(90);
    expect(
      getBestEstimated1RMFromStats(
        workoutRef.variantWeights.back_squat,
        INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'back_squat'),
        DEFAULT_PROFILE,
        null
      )
    ).toBe(105);
    expect(screen.queryByText(/133\.3 kg/)).not.toBeInTheDocument();
  });

  it('Scenario 12, 18, 19: gestione record manuali, legacy senza timestamp e resetAllPRs seguito da cancellazione', () => {
    const preResetSession = makeSession({
      id: 'sess_pre_reset',
      date: '2026-10-15T10:00:00.000Z',
      startTime: Date.parse('2026-10-15T10:00:00.000Z'),
      endTime: Date.parse('2026-10-15T10:45:00.000Z'),
      exerciseLogs: [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 140, actualWeight: 140, targetReps: 5, actualReps: 5, completed: true }]
        }
      ]
    });

    const untimedLegacyEntry: ExerciseVariantStats['history'][number] = {
      date: 'legacy-unknown',
      sets: [{ weight: 150, reps: 5, completed: true }],
      maxWeight: 150,
      volumeKg: 750
    };

    const newerTimedSession = makeSession({
      id: 'sess_post_timed',
      date: '2026-11-10T10:00:00.000Z',
      startTime: Date.parse('2026-11-10T10:00:00.000Z'),
      endTime: Date.parse('2026-11-10T10:45:00.000Z'),
      exerciseLogs: [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 80, actualWeight: 80, targetReps: 5, actualReps: 5, completed: true }]
        }
      ]
    });

    // Scenario 18 (senza reset): legacy senza timestamp resta conservato, non riceve timestampMs artificiale,
    // e non sovrascrive lastUsedWeightKg della seduta con cronologia attendibile
    const withoutReset = rebuildVariantWeightsFromHistory({
      sessionLogs: [newerTimedSession],
      existingVariantWeights: {
        back_squat: {
          variantId: 'back_squat',
          variantName: 'Back squat',
          maxWeightKg: 150,
          lastUsedWeightKg: 150,
          lastUsedReps: 5,
          lastTrainedDate: 'legacy-unknown',
          progressionStreak: 0,
          history: [untimedLegacyEntry]
        }
      },
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null
    });
    expect(withoutReset.back_squat.lastUsedWeightKg).toBe(80);
    expect(withoutReset.back_squat.lastTrainedDate).toBe('2026-11-10T10:00:00.000Z');
    const preservedLegacy = withoutReset.back_squat.history.find(h => h.date === 'legacy-unknown');
    expect(preservedLegacy).toBeDefined();
    expect(preservedLegacy?.timestampMs).toBeUndefined();
    expect(preservedLegacy?.source).toBeUndefined();

    // Scenario 12 (con prsResetAt, record manuali validi e legacy senza timestamp):
    const resetTs = Date.parse('2026-11-05T00:00:00.000Z');
    const manualPostResetTs = Date.parse('2026-11-12T09:00:00.000Z');
    const withResetAndManual = rebuildVariantWeightsFromHistory({
      sessionLogs: [newerTimedSession, preResetSession],
      existingVariantWeights: {
        back_squat: {
          variantId: 'back_squat',
          variantName: 'Back squat',
          maxWeightKg: 150,
          lastUsedWeightKg: 150,
          lastUsedReps: 5,
          lastTrainedDate: 'legacy-unknown',
          progressionStreak: 0,
          history: [
            {
              date: '2026-11-12T09:00:00.000Z',
              sets: [{ weight: 85, reps: 3, completed: true }],
              maxWeight: 85,
              volumeKg: 255,
              source: 'manual',
              timestampMs: manualPostResetTs
            },
            untimedLegacyEntry
          ]
        }
      },
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: resetTs,
      deletedSessionIds: new Set(['sess_post_timed'])
    });

    // Legacy senza timestamp è conservato ma NON usato post-reset; preResetSession NON riesumata; manuale 85 kg conservato
    expect(withResetAndManual.back_squat.maxWeightKg).toBe(85);
    expect(withResetAndManual.back_squat.lastUsedWeightKg).toBe(85);
    expect(withResetAndManual.back_squat.progressionStreak).toBe(0);
    expect(withResetAndManual.back_squat.history.some(h => h.date === 'legacy-unknown')).toBe(true);
    expect(withResetAndManual.back_squat.history.some(h => h.sessionId === 'sess_pre_reset')).toBe(false);
    expect(
      getBestEstimated1RMFromStats(
        withResetAndManual.back_squat,
        INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'back_squat'),
        DEFAULT_PROFILE,
        resetTs
      )
    ).toBe(93.5); // 85 * (1 + 3/30) = 93.5, NON 150*(1+5/30)=175!

    // Scenario 19: flusso Context resetAllPRs() -> nuova seduta -> deleteSessionLog()
    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([preResetSession]));
    let workoutRef!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      workoutRef = useWorkout();
      return null;
    };
    renderWithProviders(<Probe />);

    // Reset PR: variantWeights={}, prsResetAt impostato, sessionLogs storico intatto!
    act(() => {
      workoutRef.resetAllPRs();
    });
    expect(workoutRef.variantWeights).toEqual({});
    expect(workoutRef.prsResetAt).not.toBeNull();
    expect(workoutRef.sessionLogs.map(s => s.id)).toEqual(['sess_pre_reset']);
    expect(workoutRef.getLastRecordedWeightForVariant('back_squat', 'Back squat')).toBe(0);

    // Avanza il tempo dopo reset e registra una seduta post-reset
    vi.setSystemTime(Date.now() + 60_000);
    act(() => {
      workoutRef.startEmptyWorkout('Post Reset');
    });
    act(() => {
      workoutRef.updateActiveSession(prev => ({
        ...prev,
        exerciseLogs: [
          {
            variantId: 'back_squat',
            variantName: 'Back squat',
            isFondamentale: true,
            sets: [
              { setNumber: 1, targetWeight: 70, actualWeight: 70, targetReps: 5, actualReps: 5, completed: true }
            ]
          }
        ]
      }));
    });
    act(() => {
      workoutRef.finishWorkout();
    });
    const postResetId = workoutRef.sessionLogs[0].id;
    expect(postResetId).not.toBe('sess_pre_reset');
    expect(workoutRef.variantWeights.back_squat.maxWeightKg).toBe(70);

    // Cancella la seduta post-reset -> preResetSession (140 kg) NON deve riemergere!
    act(() => {
      workoutRef.deleteSessionLog(postResetId);
    });
    expect(workoutRef.variantWeights.back_squat).toBeUndefined();
    expect(workoutRef.getLastRecordedWeightForVariant('back_squat', 'Back squat')).toBe(0);
    expect(workoutRef.sessionLogs.map(s => s.id)).toEqual(['sess_pre_reset']);
  });

  it('Scenario 13: cancellazione seduta collegata a activeProgression riconcilia completedSessions, latestEstimated1RM, cursore, status e lastFeedback', () => {
    const basePlan: ActiveProgressionPlan = {
      id: 'prog_1',
      approachId: 'tidow_distribuito',
      approachName: 'Metodo Distribuito (Tidow)',
      startedAt: '2026-11-01T09:00:00.000Z',
      totalWeeks: 2,
      daysPerWeek: 2,
      currentWeek: 2,
      currentDayInWeek: 2,
      status: 'completed',
      lifts: [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          current1RM: 120,
          target1RM: 130,
          stepKg: 2.5,
          latestEstimated1RM: 140
        }
      ],
      completedSessions: [
        {
          sessionId: 'p_w2_d2',
          date: '2026-11-12T10:00:00.000Z',
          weekNumber: 2,
          dayInWeek: 2,
          adherencePct: 105,
          liftsSummary: [
            {
              variantId: 'back_squat',
              variantName: 'Back squat',
              targetVolumeKg: 1000,
              actualVolumeKg: 1050,
              completedSets: 4,
              totalSets: 4,
              adherencePct: 105,
              bestEstimated1RM: 140
            }
          ]
        },
        {
          sessionId: 'p_w2_d1',
          date: '2026-11-10T10:00:00.000Z',
          weekNumber: 2,
          dayInWeek: 1,
          adherencePct: 95,
          liftsSummary: [
            {
              variantId: 'back_squat',
              variantName: 'Back squat',
              targetVolumeKg: 1000,
              actualVolumeKg: 950,
              completedSets: 4,
              totalSets: 4,
              adherencePct: 95,
              bestEstimated1RM: 125
            }
          ]
        }
      ],
      lastFeedback: {
        date: '2026-11-12T10:00:00.000Z',
        adherencePct: 105,
        tone: 'positive',
        message: 'Ciclo completato',
        suggestion: 'Ricomincia'
      }
    };

    // Unrelated session ID leaves progression untouched
    expect(reconcileActiveProgressionAfterSessionDelete(basePlan, 'unrelated_id')).toBe(basePlan);

    // Deleting p_w2_d2 reverts status to 'active', cursor to 2/2, latestEstimated1RM to 125, feedback to 95% on_track
    const afterFirstDelete = reconcileActiveProgressionAfterSessionDelete(basePlan, 'p_w2_d2')!;
    expect(afterFirstDelete.completedSessions).toHaveLength(1);
    expect(afterFirstDelete.status).toBe('active');
    expect(afterFirstDelete.currentWeek).toBe(2);
    expect(afterFirstDelete.currentDayInWeek).toBe(2);
    expect(afterFirstDelete.lifts[0].latestEstimated1RM).toBe(125);
    expect(afterFirstDelete.lastFeedback?.adherencePct).toBe(95);
    expect(afterFirstDelete.lastFeedback?.tone).toBe('on_track');

    // Deleting the last progression session resets cleanly to Week 1 Day 1, no latestEstimated1RM or lastFeedback
    const afterSecondDelete = reconcileActiveProgressionAfterSessionDelete(afterFirstDelete, 'p_w2_d1')!;
    expect(afterSecondDelete.completedSessions).toEqual([]);
    expect(afterSecondDelete.status).toBe('active');
    expect(afterSecondDelete.currentWeek).toBe(1);
    expect(afterSecondDelete.currentDayInWeek).toBe(1);
    expect(afterSecondDelete.lifts[0].latestEstimated1RM).toBeUndefined();
    expect(afterSecondDelete.lastFeedback).toBeUndefined();

    // Atomic check inside WorkoutContext.deleteSessionLog
    window.localStorage.setItem(STORAGE_KEYS.ACTIVE_PROGRESSION, JSON.stringify(basePlan));
    window.localStorage.setItem(
      STORAGE_KEYS.SESSION_LOGS,
      JSON.stringify([
        makeSession({ id: 'p_w2_d2', date: '2026-11-12T10:00:00.000Z' }),
        makeSession({ id: 'p_w2_d1', date: '2026-11-10T10:00:00.000Z' })
      ])
    );

    let workoutRef!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      workoutRef = useWorkout();
      return null;
    };
    renderWithProviders(<Probe />);

    act(() => {
      workoutRef.deleteSessionLog('p_w2_d2');
    });
    expect(workoutRef.sessionLogs.map(s => s.id)).toEqual(['p_w2_d1']);
    expect(workoutRef.activeProgression?.status).toBe('active');
    expect(workoutRef.activeProgression?.currentWeek).toBe(2);
    expect(workoutRef.activeProgression?.currentDayInWeek).toBe(2);
    expect(workoutRef.activeProgression?.lifts[0].latestEstimated1RM).toBe(125);
  });

  it('Scenario 15: installazione pulita (variantWeights={}, addVariant non scrive history, lookup=0) e compatibilità backup v0/v1 con nuovi campi opzionali', () => {
    let workoutRef!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      workoutRef = useWorkout();
      return null;
    };
    renderWithProviders(<Probe />);

    // Clean install -> empty variantWeights and zero fallback for non-recorded variants
    expect(workoutRef.variantWeights).toEqual({});
    expect(workoutRef.getLastRecordedWeightForVariant('back_squat', 'Back squat')).toBe(0);
    expect(workoutRef.getLastRecordedWeightForVariant('curl_manubri', 'Curl con manubri')).toBe(0);

    // addVariant with initialWeightKg must NOT synthesize PR/history/streak
    let createdId = '';
    act(() => {
      const created = workoutRef.addVariant(
        {
          name: 'Custom Bench',
          parentPattern: 'bench',
          category: 'fondamentale',
          muscleGroup: 'petto',
          equipment: 'bilanciere',
          defaultUnit: 'kg',
          progressionRule: 'Aumenta 2.5',
          suggestedStepKg: 2.5,
          isDefaultInPdf: false
        },
        77.5
      );
      createdId = created.id;
    });
    expect(workoutRef.variantWeights[createdId]).toBeUndefined();

    // Backup v1 WITH new optional fields (source, sessionId, timestampMs, targetHit, isExtra)
    const exp = createBackupExport({
      routines: DEFAULT_WEEKLY_ROUTINES,
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {
        back_squat: {
          variantId: 'back_squat',
          variantName: 'Back squat',
          maxWeightKg: 100,
          lastUsedWeightKg: 100,
          lastUsedReps: 5,
          lastTrainedDate: '2026-11-15T10:00:00.000Z',
          progressionStreak: 1,
          history: [
            {
              date: '2026-11-15T10:00:00.000Z',
              sets: [{ weight: 100, reps: 5, completed: true }],
              maxWeight: 100,
              volumeKg: 500,
              source: 'session',
              sessionId: 'sess_bk_1',
              timestampMs: 1_794_736_800_000,
              targetHit: true
            }
          ]
        }
      },
      sessionLogs: [
        makeSession({
          id: 'sess_bk_1',
          exerciseLogs: [
            {
              variantId: 'back_squat',
              variantName: 'Back squat',
              isFondamentale: true,
              sets: [
                { setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true },
                { setNumber: 2, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true, isExtra: true }
              ]
            }
          ]
        })
      ],
      activeSession: null,
      userProfile: DEFAULT_PROFILE,
      preferences: { uiTheme: 'dark', playedVolleyballFriday: false, prsResetAt: null },
      progressions: { activeProgression: null }
    });
    expect(exp.ok).toBe(true);
    if (!exp.ok) return;
    expect(exp.backup.format).toBe(BACKUP_FORMAT);
    expect(exp.backup.schemaVersion).toBe(BACKUP_SCHEMA_VERSION);

    const parsedV1 = validateAndParseBackup(exp.json, {
      userProfile: DEFAULT_PROFILE,
      uiTheme: 'dark',
      playedVolleyballFriday: false,
      prsResetAt: null
    });
    expect(parsedV1.ok).toBe(true);
    if (parsedV1.ok) {
      const h = parsedV1.payload.backup.data.variantWeights.back_squat.history[0];
      expect(h.source).toBe('session');
      expect(h.sessionId).toBe('sess_bk_1');
      expect(h.timestampMs).toBe(1_794_736_800_000);
      expect(h.targetHit).toBe(true);
      expect(parsedV1.payload.backup.data.sessionLogs[0].exerciseLogs[0].sets[1].isExtra).toBe(true);
    }

    // Legacy v0 WITHOUT optional fields still passes and does NOT get invented metadata
    const legacyV0Json = JSON.stringify({
      routines: DEFAULT_WEEKLY_ROUTINES,
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {
        back_squat: {
          variantId: 'back_squat',
          variantName: 'Back squat',
          maxWeightKg: 95,
          lastUsedWeightKg: 95,
          lastUsedReps: 5,
          lastTrainedDate: '2026-10-01',
          progressionStreak: 1,
          history: [
            {
              date: '2026-10-01',
              sets: [{ weight: 95, reps: 5, completed: true }],
              maxWeight: 95,
              volumeKg: 475
            }
          ]
        }
      },
      sessionLogs: [],
      activeProgression: null
    });
    const parsedV0 = validateAndParseBackup(legacyV0Json, {
      userProfile: DEFAULT_PROFILE,
      uiTheme: 'dark',
      playedVolleyballFriday: false,
      prsResetAt: null
    });
    expect(parsedV0.ok).toBe(true);
    if (parsedV0.ok) {
      const h0 = parsedV0.payload.backup.data.variantWeights.back_squat.history[0];
      expect(h0.source).toBeUndefined();
      expect(h0.timestampMs).toBeUndefined();
      const mem = {
        store: new Map<string, string>(),
        getItem: (k: string) => mem.store.get(k) ?? null,
        setItem: (k: string, v: string) => void mem.store.set(k, v),
        removeItem: (k: string) => void mem.store.delete(k)
      };
      expect(executeBackupRestore(parsedV0.payload, mem).ok).toBe(true);
    }

    // Invalid provenance metadata is rejected cleanly
    const badSource = JSON.parse(exp.json);
    badSource.data.variantWeights.back_squat.history[0].source = 'hacked';
    expect(
      validateAndParseBackup(JSON.stringify(badSource), {
        userProfile: DEFAULT_PROFILE,
        uiTheme: 'dark',
        playedVolleyballFriday: false,
        prsResetAt: null
      }).ok
    ).toBe(false);
  });

  it('Scenario 16 & 17: record manuale ha source="manual" senza sessionId né effetto su streak; record seduta creato solo a finishWorkout senza duplicati', () => {
    let workoutRef!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      workoutRef = useWorkout();
      return null;
    };
    renderWithProviders(<Probe />);

    // Avanza tempo e completa una seduta con due blocchi della stessa variante -> 1 solo record 'session' con sessionId
    act(() => {
      workoutRef.startEmptyWorkout('Multi Block');
    });
    const sessionId = workoutRef.activeSession!.id;
    act(() => {
      workoutRef.updateActiveSession(prev => ({
        ...prev,
        exerciseLogs: [
          {
            variantId: 'back_squat',
            variantName: 'Back squat',
            isFondamentale: true,
            sets: [{ setNumber: 1, targetWeight: 80, actualWeight: 80, targetReps: 5, actualReps: 5, completed: true }]
          },
          {
            variantId: 'back_squat',
            variantName: 'Back squat',
            isFondamentale: true,
            sets: [{ setNumber: 1, targetWeight: 80, actualWeight: 85, targetReps: 5, actualReps: 5, completed: true }]
          }
        ]
      }));
    });
    // Prima di finishWorkout non esiste ancora nulla in variantWeights
    expect(workoutRef.variantWeights).toEqual({});

    vi.setSystemTime(Date.now() + 60_000);
    act(() => {
      workoutRef.finishWorkout();
    });

    const squatAfterSession = workoutRef.variantWeights.back_squat;
    expect(squatAfterSession.history).toHaveLength(1);
    expect(squatAfterSession.history[0].source).toBe('session');
    expect(squatAfterSession.history[0].sessionId).toBe(sessionId);
    expect(squatAfterSession.history[0].targetHit).toBe(true);
    expect(typeof squatAfterSession.history[0].timestampMs).toBe('number');
    expect(squatAfterSession.progressionStreak).toBe(1);

    // Scenario 16: record manuale dal Tracker non altera progressionStreak, ha source='manual' e nessun sessionId
    vi.setSystemTime(Date.now() + 60_000);
    act(() => {
      workoutRef.recordExerciseSetWeight('back_squat', 95, 3);
    });

    const squatAfterManual = workoutRef.variantWeights.back_squat;
    expect(squatAfterManual.history).toHaveLength(2);
    expect(squatAfterManual.history[0].source).toBe('manual');
    expect(squatAfterManual.history[0].sessionId).toBeUndefined();
    expect(squatAfterManual.history[0].timestampMs).toBeGreaterThan(0);
    expect(squatAfterManual.maxWeightKg).toBe(95);
    expect(squatAfterManual.lastUsedWeightKg).toBe(95);
    expect(squatAfterManual.lastUsedReps).toBe(3);
    expect(squatAfterManual.progressionStreak).toBe(1);
  });

  it('Scenario 20: serie aggiunte dinamicamente (+ Serie / isExtra) non mascherano una serie prescritta saltata in D1', () => {
    let workoutRef!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      workoutRef = useWorkout();
      return <ActiveWorkoutView />;
    };

    renderWithProviders(<Probe />);

    // Prepara una seduta libera con 1 esercizio standalone con 2 serie prescritte
    act(() => {
      workoutRef.startEmptyWorkout('Dynamic Sets Test');
    });
    act(() => {
      workoutRef.updateActiveSession(prev => ({
        ...prev,
        exerciseLogs: [
          {
            variantId: 'back_squat',
            variantName: 'Back squat',
            isFondamentale: true,
            isStandalone: true,
            sets: [
              { setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: false },
              { setNumber: 2, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: false }
            ]
          }
        ]
      }));
    });

    // Seleziona la tab dell'esercizio singolo Back squat
    fireEvent.click(screen.getByRole('button', { name: /Back squat/i }));

    // Completa solo la Serie 1 prescritta (lascia Serie 2 prescritta NON completata!)
    fireEvent.click(screen.getByRole('button', { name: /Conferma Serie 1/i }));
    // Aggiungi dinamicamente Serie 3 via UI (Focus mode: pulsante '+ Serie' con title "Aggiungi una nuova serie")
    fireEvent.click(screen.getByTitle('Aggiungi una nuova serie'));

    // La nuova serie aggiunta dinamicamente deve avere isExtra: true
    expect(workoutRef.activeSession?.exerciseLogs[0].sets).toHaveLength(3);
    expect(workoutRef.activeSession?.exerciseLogs[0].sets[2].isExtra).toBe(true);

    // Completa la Serie 3 dinamica (lasciando la Serie 2 prescritta ancora incompleta!)
    fireEvent.click(screen.getByRole('button', { name: /Conferma Serie 3/i }));

    vi.setSystemTime(Date.now() + 60_000);
    act(() => {
      workoutRef.finishWorkout();
    });

    // Anche se 2 serie sono completate su 2, la prescrizione originale aveva Serie 2 mancante -> streak = 0!
    expect(workoutRef.variantWeights.back_squat.progressionStreak).toBe(0);
    expect(workoutRef.variantWeights.back_squat.history[0].sets).toHaveLength(2);

    // Verifica caso opposto: tutte le prescritte completate in target + serie extra NON completata -> streak cresce a 1
    const allPrescribedDoneWithIncompleteExtra = makeSession({
      id: 'sess_extra_ok',
      date: '2026-11-22T10:00:00.000Z',
      startTime: Date.parse('2026-11-22T10:00:00.000Z'),
      endTime: Date.parse('2026-11-22T10:30:00.000Z'),
      exerciseLogs: [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: [
            { setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true },
            { setNumber: 2, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true },
            { setNumber: 3, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: false, isExtra: true }
          ]
        }
      ]
    });
    const rebuiltOk = rebuildVariantWeightsFromHistory({
      sessionLogs: [allPrescribedDoneWithIncompleteExtra],
      existingVariantWeights: {},
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null
    });
    expect(rebuiltOk.back_squat.progressionStreak).toBe(1);
  });

  it('Casi extra: 1RM storico Epley 0.1kg senza cap a 15 reps, bodyweight-aware 1RM migliore e storico > 30 voci non troncato', () => {
    // H1: Epley 0.1kg senza cap a 15 reps
    expect(calculateHistoricalEpley1RM(100, 20)).toBe(166.7);
    expect(getSessionTimestampMs(makeSession({ endTime: undefined, startTime: 0, date: 'invalid' }))).toBeNull();

    // Storico > 35 sedute conservato integralmente senza troncamento a 30 e con PR migliore nella prima seduta
    const sessions: WorkoutSessionLog[] = Array.from({ length: 35 }, (_, idx) => {
      const ts = Date.parse('2026-09-01T10:00:00.000Z') + idx * 86_400_000;
      const weight = idx === 0 ? 140 : 80;
      return makeSession({
        id: `s_many_${idx}`,
        date: new Date(ts).toISOString(),
        startTime: ts,
        endTime: ts + 1_800_000,
        exerciseLogs: [
          {
            variantId: 'back_squat',
            variantName: 'Back squat',
            isFondamentale: true,
            sets: [{ setNumber: 1, targetWeight: 80, actualWeight: weight, targetReps: 5, actualReps: 5, completed: true }]
          }
        ]
      });
    });

    const rebuiltMany = rebuildVariantWeightsFromHistory({
      sessionLogs: sessions,
      existingVariantWeights: {},
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null
    });

    expect(rebuiltMany.back_squat.history).toHaveLength(35);
    expect(rebuiltMany.back_squat.maxWeightKg).toBe(140);
    expect(rebuiltMany.back_squat.lastUsedWeightKg).toBe(80);
    expect(
      getBestEstimated1RMFromStats(
        rebuiltMany.back_squat,
        INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'back_squat'),
        DEFAULT_PROFILE,
        null
      )
    ).toBe(163.3);
  });
});
