// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '../context/ThemeContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { HeartRateProvider } from '../context/HeartRateContext';
import { WeightTrackingView } from '../components/WeightTrackingView';
import { WorkoutHistoryView } from '../components/WorkoutHistoryView';
import { VariantSelectorModal } from '../components/VariantSelectorModal';
import { ActiveWorkoutView } from '../components/ActiveWorkoutView';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { buildWorkoutPdfReportData } from '../utils/pdfExport';
import { STORAGE_KEYS } from '../utils/storagePersistence';
import {
  buildExerciseSemanticSnapshot,
  buildManualSemanticSnapshot
} from '../utils/semanticSnapshot';
import {
  evaluateVariantInSession,
  isSetTargetHit,
  isValidExerciseSemanticSnapshot,
  rebuildVariantWeightsFromHistory
} from '../utils/weightStats';
import {
  resolveHistoryEntryVolumePresentation,
  resolveSessionBlocksVolumePresentation,
  summarizeHistoryVolumeSemantics
} from '../utils/volumePresentation';
import {
  buildVariantPresentation,
  formatExpandedHistoryPrimaryValue,
  resolveExpandedHistoryPrimaryMetric
} from '../utils/weightTrackingPresentation';
import {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  createBackupExport,
  validateAndParseBackup
} from '../utils/backupService';
import type {
  CardioUserProfile,
  EquipmentType,
  ExerciseVariantStats,
  ResolvedExerciseSemanticSnapshot,
  WorkoutSessionLog
} from '../types/workout';

const BACKUP_DEFAULTS = {
  activeSession: null,
  userProfile: { gender: 'uomo' as const, weightKg: 75, heightCm: 175, age: 30 },
  uiTheme: 'dark' as const,
  playedVolleyballFriday: false,
  prsResetAt: null,
  activeProgression: null
};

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

function getVariant(id: string) {
  const found = INITIAL_EXERCISE_VARIANTS.find(v => v.id === id);
  if (!found) throw new Error(`Variant not found: ${id}`);
  return found;
}

function makeSession(overrides: Partial<WorkoutSessionLog> = {}): WorkoutSessionLog {
  return {
    id: 'sess_c82c_1',
    routineId: 'r_c82c',
    routineTitle: 'Seduta C82-C',
    dayKey: 'lun',
    date: '2026-11-28T10:00:00.000Z',
    startTime: Date.parse('2026-11-28T10:00:00.000Z'),
    endTime: Date.parse('2026-11-28T10:45:00.000Z'),
    durationSec: 2700,
    completed: true,
    exerciseLogs: [],
    totalActualRestSec: 0,
    averageRestSec: 0,
    restPeriods: [],
    ...overrides
  };
}

describe('IRONTRACK C.8.2-C — Integrità dati mancanti vs zero (C82A-03) & coerenza unità non ponderabili (C82A-04)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse('2026-11-29T12:00:00.000Z'));
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  // =========================================================================
  // C82A-03 — Zero esplicito vs dato mancante (null / undefined / NaN)
  // =========================================================================

  it('C82A-03.1: distingue 0 esplicito da null/mancante in snapshot e evaluateVariantInSession', () => {
    // 1. Back squat con un set completo (100x5=500) e un set parziale (peso 80, rip null)
    const partialWeightOnly = makeSession({
      id: 's_partial_w',
      exerciseLogs: [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: [
            { setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true },
            { setNumber: 2, targetWeight: 80, actualWeight: 80, targetReps: 5, actualReps: null, completed: true }
          ]
        }
      ]
    });

    const partialSnap = buildExerciseSemanticSnapshot({
      item: partialWeightOnly.exerciseLogs[0],
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: DEFAULT_PROFILE
    });
    expect(isValidExerciseSemanticSnapshot(partialSnap)).toBe(true);
    expect(partialSnap.variantResolved).toBe(true);
    if (partialSnap.variantResolved) {
      expect(partialSnap.volumeSemantics).toBe('ponderable');
      expect(partialSnap.hasIncompleteVolumeData).toBe(true);
      expect(partialSnap.recordedVolumeKg).toBeNull();
    }

    const withSnapSession: WorkoutSessionLog = {
      ...partialWeightOnly,
      exerciseLogs: [{ ...partialWeightOnly.exerciseLogs[0], semanticSnapshot: partialSnap }]
    };

    const evalPartial = evaluateVariantInSession(
      withSnapSession,
      'back_squat',
      INITIAL_EXERCISE_VARIANTS,
      DEFAULT_PROFILE
    );
    expect(evalPartial.executed).toBe(true);
    expect(evalPartial.maxWeight).toBe(100);
    expect(evalPartial.volumeKg).toBeNull();
    expect(evalPartial.hasIncompleteVolumeData).toBe(true);
    expect(evalPartial.completedHistorySets).toEqual([
      { weight: 100, reps: 5, completed: true },
      { weight: 80, reps: null, completed: true }
    ]);

    // 2. Set con solo ripetizioni valide e carico null (es. actualWeight: null, actualReps: 10)
    const partialRepsOnly = makeSession({
      id: 's_partial_r',
      exerciseLogs: [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: [
            { setNumber: 1, targetWeight: 80, actualWeight: null, targetReps: 10, actualReps: 10, completed: true }
          ]
        }
      ]
    });
    const repsOnlySnap = buildExerciseSemanticSnapshot({
      item: partialRepsOnly.exerciseLogs[0],
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: DEFAULT_PROFILE
    });
    if (repsOnlySnap.variantResolved) {
      expect(repsOnlySnap.hasIncompleteVolumeData).toBe(true);
      expect(repsOnlySnap.recordedVolumeKg).toBeNull();
    }

    const evalRepsOnly = evaluateVariantInSession(
      {
        ...partialRepsOnly,
        exerciseLogs: [{ ...partialRepsOnly.exerciseLogs[0], semanticSnapshot: repsOnlySnap }]
      },
      'back_squat',
      INITIAL_EXERCISE_VARIANTS,
      DEFAULT_PROFILE
    );
    expect(evalRepsOnly.maxWeight).toBeNull();
    expect(evalRepsOnly.volumeKg).toBeNull();
    expect(evalRepsOnly.hasIncompleteVolumeData).toBe(true);
    expect(evalRepsOnly.completedHistorySets).toEqual([{ weight: null, reps: 10, completed: true }]);

    // 3. Back squat con 0 kg esplicito x 5 rip = volume valido 0 kg (NON incompleto!)
    const explicitZeroSquat = makeSession({
      id: 's_zero_squat',
      exerciseLogs: [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: [
            { setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 5, actualReps: 5, completed: true }
          ]
        }
      ]
    });
    const zeroSnap = buildExerciseSemanticSnapshot({
      item: explicitZeroSquat.exerciseLogs[0],
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: DEFAULT_PROFILE
    });
    if (zeroSnap.variantResolved) {
      expect(zeroSnap.volumeSemantics).toBe('ponderable');
      expect(zeroSnap.hasIncompleteVolumeData).toBeUndefined();
      expect(zeroSnap.recordedVolumeKg).toBe(0);
    }

    // 4. Trazioni sbarra (BW dynamic strength, factor 0.95 -> 75*0.95 = 71.25 kg): zavorra 0 esplicita vs null mancante
    const trazioniZeroBallast = makeSession({
      id: 's_traz_zero',
      exerciseLogs: [
        {
          variantId: 'trazioni_sbarra',
          variantName: 'Trazioni alla sbarra',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 8, actualReps: 8, completed: true }]
        }
      ]
    });
    const trazZeroSnap = buildExerciseSemanticSnapshot({
      item: trazioniZeroBallast.exerciseLogs[0],
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: DEFAULT_PROFILE
    });
    if (trazZeroSnap.variantResolved) {
      expect(trazZeroSnap.hasIncompleteVolumeData).toBeUndefined();
      expect(trazZeroSnap.recordedVolumeKg).toBe(570);
    }

    const trazioniMissingBallast = makeSession({
      id: 's_traz_missing',
      exerciseLogs: [
        {
          variantId: 'trazioni_sbarra',
          variantName: 'Trazioni alla sbarra',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 0, actualWeight: null, targetReps: 8, actualReps: 8, completed: true }]
        }
      ]
    });
    const trazMissingSnap = buildExerciseSemanticSnapshot({
      item: trazioniMissingBallast.exerciseLogs[0],
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: DEFAULT_PROFILE
    });
    if (trazMissingSnap.variantResolved) {
      expect(trazMissingSnap.hasIncompleteVolumeData).toBe(true);
      expect(trazMissingSnap.recordedVolumeKg).toBeNull();
    }

    // 5. Isometrici, cardio, med-ball, BW non ponderabili con campi mancanti non fabbricano 0 in completedHistorySets
    const isoMissingDur = makeSession({
      id: 's_plank_missing',
      exerciseLogs: [
        {
          variantId: 'plank_isometrico',
          variantName: 'Plank (a terra o zavorrato)',
          isFondamentale: false,
          sets: [{ setNumber: 1, targetWeight: 10, actualWeight: 10, targetReps: 60, actualReps: null, completed: true }]
        }
      ]
    });
    const plankSnap = buildExerciseSemanticSnapshot({
      item: isoMissingDur.exerciseLogs[0],
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: DEFAULT_PROFILE
    });
    if (plankSnap.variantResolved) {
      expect(plankSnap.volumeSemantics).toBe('non_ponderable');
      expect(plankSnap.hasIncompleteVolumeData).toBeUndefined();
      expect(plankSnap.recordedVolumeKg).toBe(0);
    }
    const evalPlank = evaluateVariantInSession(
      {
        ...isoMissingDur,
        exerciseLogs: [{ ...isoMissingDur.exerciseLogs[0], semanticSnapshot: plankSnap }]
      },
      'plank_isometrico',
      INITIAL_EXERCISE_VARIANTS,
      DEFAULT_PROFILE
    );
    expect(evalPlank.completedHistorySets).toEqual([{ weight: 10, reps: null, completed: true }]);
    expect(evalPlank.maxWeight).toBe(10);
  });

  it('C82A-03.2: isSetTargetHit rifiuta set con actualReps o actualWeight mancanti / null / NaN', () => {
    expect(
      isSetTargetHit({
        targetWeight: 100,
        actualWeight: 100,
        targetReps: 5,
        actualReps: 5,
        completed: true
      })
    ).toBe(true);

    expect(
      isSetTargetHit({
        targetWeight: 0,
        actualWeight: 0,
        targetReps: 5,
        actualReps: 5,
        completed: true
      })
    ).toBe(true);

    expect(
      isSetTargetHit({
        targetWeight: 100,
        actualWeight: null,
        targetReps: 5,
        actualReps: 5,
        completed: true
      })
    ).toBe(false);

    expect(
      isSetTargetHit({
        targetWeight: 100,
        actualWeight: 100,
        targetReps: 5,
        actualReps: null,
        completed: true
      })
    ).toBe(false);

    expect(
      isSetTargetHit({
        targetWeight: 0,
        actualWeight: Number.NaN,
        targetReps: 0,
        actualReps: 0,
        completed: true
      })
    ).toBe(false);
  });

  it('C82A-03.3: volumePresentation espone "Vol —" e hasIncompleteVolumeData senza mai sommare parziali nei totali verificati', () => {
    const completeBlock = {
      variantId: 'back_squat',
      variantName: 'Back squat',
      isFondamentale: true,
      sets: [{ setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true }]
    };
    const completeSnap = buildExerciseSemanticSnapshot({
      item: completeBlock,
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: DEFAULT_PROFILE
    });

    const incompleteBlock = {
      variantId: 'back_squat',
      variantName: 'Back squat',
      isFondamentale: true,
      sets: [
        { setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true },
        { setNumber: 2, targetWeight: 80, actualWeight: 80, targetReps: 5, actualReps: null, completed: true }
      ]
    };
    const incompleteSnap = buildExerciseSemanticSnapshot({
      item: incompleteBlock,
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: DEFAULT_PROFILE
    });

    const completePres = resolveSessionBlocksVolumePresentation(
      [{ ...completeBlock, semanticSnapshot: completeSnap }],
      {
        date: '2026-11-28T10:00:00.000Z',
        sets: [{ weight: 100, reps: 5, completed: true }],
        maxWeight: 100,
        volumeKg: 500
      }
    );
    const incompletePres = resolveSessionBlocksVolumePresentation(
      [{ ...incompleteBlock, semanticSnapshot: incompleteSnap }],
      {
        date: '2026-11-28T10:00:00.000Z',
        sets: [
          { weight: 100, reps: 5, completed: true },
          { weight: 80, reps: null, completed: true }
        ],
        maxWeight: 100,
        volumeKg: null,
        hasIncompleteVolumeData: true
      }
    );

    expect(completePres.verifiedVolumeKg).toBe(500);
    expect(incompletePres.snapshotStatus).toBe('s1');
    expect(incompletePres.kind).toBe('s1_ponderable');
    expect(incompletePres.verifiedVolumeKg).toBeNull();
    expect(incompletePres.valueText).toBe('—');
    expect(incompletePres.compactText).toBe('Vol —');
    expect(incompletePres.tone).toBe('caution');
    expect(incompletePres.statusLabel).toBe('Dati set incompleti');

    // Anche il summary aggregato deve sommare solo il blocco completo (500), mai il parziale
    const summary = summarizeHistoryVolumeSemantics([completePres, incompletePres]);
    expect(summary.verifiedVolumeKg).toBe(500);
    expect(summary.s1PonderableCount).toBe(2);

    // Verifica resolveHistoryEntryVolumePresentation con manualSnapshot incompleto
    const benchVariant = getVariant('panca_piana');
    const manualIncompleteSnap = buildManualSemanticSnapshot({
      variantId: benchVariant.id,
      variantName: benchVariant.name,
      resolvedVariant: benchVariant,
      weightKg: 80,
      reps: null,
      userProfile: DEFAULT_PROFILE
    });
    const manualPres = resolveHistoryEntryVolumePresentation({
      entry: {
        date: '2026-11-28T10:00:00.000Z',
        sets: [{ weight: 80, reps: null, completed: true }],
        maxWeight: 80,
        volumeKg: null,
        hasIncompleteVolumeData: true,
        volumeSemantics: 'ponderable',
        source: 'manual',
        manualSnapshot: manualIncompleteSnap
      },
      variantId: 'panca_piana'
    });
    expect(manualPres.verifiedVolumeKg).toBeNull();
    expect(manualPres.compactText).toBe('Vol —');
    expect(manualPres.statusLabel).toBe('Dati set incompleti');
  });

  it('C82A-03.4: pipeline E2E finishWorkout -> sessionLogs -> rebuildVariantWeightsFromHistory -> WeightTrackingView preserva singoli campi validi e 0 espliciti', () => {
    const active: WorkoutSessionLog = {
      id: 'active_e2e_partial',
      routineId: 'r_e2e',
      routineTitle: 'E2E Dati Parziali',
      dayKey: 'lun',
      date: '2026-11-29T09:00:00.000Z',
      startTime: Date.parse('2026-11-29T09:00:00.000Z'),
      durationSec: 0,
      completed: false,
      totalActualRestSec: 0,
      averageRestSec: 0,
      restPeriods: [],
      exerciseLogs: [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: [
            { setNumber: 1, targetWeight: 80, actualWeight: 80, targetReps: 5, actualReps: null, completed: true }
          ]
        },
        {
          variantId: 'panca_piana',
          variantName: 'Panca piana bilanciere',
          isFondamentale: true,
          sets: [
            { setNumber: 1, targetWeight: 60, actualWeight: null, targetReps: 10, actualReps: 10, completed: true }
          ]
        },
        {
          variantId: 'trazioni_sbarra',
          variantName: 'Trazioni alla sbarra',
          isFondamentale: true,
          sets: [
            { setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 8, actualReps: 8, completed: true }
          ]
        }
      ]
    };

    window.localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION, JSON.stringify(active));

    let ctx!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      ctx = useWorkout();
      return <WeightTrackingView />;
    };
    renderWithProviders(<Probe />);

    act(() => {
      ctx.finishWorkout();
    });

    const squatStats = ctx.variantWeights.back_squat;
    expect(squatStats.maxWeightKg).toBe(80);
    expect(squatStats.lastUsedWeightKg).toBe(80);
    expect(squatStats.lastUsedReps).toBeNull();
    expect(squatStats.history[0].volumeKg).toBeNull();
    expect(squatStats.history[0].hasIncompleteVolumeData).toBe(true);
    expect(squatStats.history[0].sets[0]).toEqual({ weight: 80, reps: null, completed: true });

    const benchStats = ctx.variantWeights.panca_piana;
    expect(benchStats.maxWeightKg).toBeNull();
    expect(benchStats.lastUsedWeightKg).toBeNull();
    expect(benchStats.lastUsedReps).toBe(10);
    expect(benchStats.history[0].volumeKg).toBeNull();
    expect(benchStats.history[0].hasIncompleteVolumeData).toBe(true);
    expect(benchStats.history[0].sets[0]).toEqual({ weight: null, reps: 10, completed: true });

    const trazStats = ctx.variantWeights.trazioni_sbarra;
    expect(trazStats.maxWeightKg).toBe(0);
    expect(trazStats.lastUsedWeightKg).toBe(0);
    expect(trazStats.lastUsedReps).toBe(8);
    expect(trazStats.history[0].volumeKg).toBe(570);
    expect(trazStats.history[0].hasIncompleteVolumeData).toBeUndefined();

    // UI WeightTrackingView: back_squat mostra 80 kg senza fabbricare rip=0; panca_piana mostra -- senza fabbricare 0 kg; trazioni mostra 0 kg zavorra
    const squatCard = screen.getByRole('article', { name: 'Back squat' });
    expect(within(squatCard).getAllByText('80 kg')).toHaveLength(2);
    expect(within(squatCard).queryByText(/× 0 rip/)).not.toBeInTheDocument();

    const benchCard = screen.getByRole('article', { name: 'Panca piana bilanciere' });
    expect(within(benchCard).queryByText('0 kg')).not.toBeInTheDocument();
    expect(within(benchCard).getAllByText(/10 rip/).length).toBeGreaterThanOrEqual(1);

    const trazCard = screen.getByRole('article', { name: 'Trazioni alla sbarra' });
    expect(within(trazCard).getAllByText(/0 kg zavorra/).length).toBeGreaterThanOrEqual(1);

    // Rebuild puro dai sessionLogs produce esattamente gli stessi risultati
    const rebuilt = rebuildVariantWeightsFromHistory({
      sessionLogs: ctx.sessionLogs,
      existingVariantWeights: {},
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null
    });
    expect(rebuilt.back_squat.lastUsedWeightKg).toBe(80);
    expect(rebuilt.back_squat.lastUsedReps).toBeNull();
    expect(rebuilt.panca_piana.lastUsedWeightKg).toBeNull();
    expect(rebuilt.panca_piana.lastUsedReps).toBe(10);
    expect(rebuilt.trazioni_sbarra.lastUsedWeightKg).toBe(0);
  });

  it('C82A-03.5: backupService accetta v0/v1, preserva 0 vs null in round-trip e rifiuta invarianti hasIncompleteVolumeData invalidi', () => {
    const validExport = createBackupExport({
      routines: [],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {
        back_squat: {
          variantId: 'back_squat',
          variantName: 'Back squat',
          maxWeightKg: 80,
          lastUsedWeightKg: 80,
          lastUsedReps: null,
          lastTrainedDate: '2026-11-28T10:00:00.000Z',
          progressionStreak: 0,
          history: [
            {
              date: '2026-11-28T10:00:00.000Z',
              sets: [{ weight: 80, reps: null, completed: true }],
              maxWeight: 80,
              volumeKg: null,
              hasIncompleteVolumeData: true,
              volumeSemantics: 'ponderable',
              source: 'manual',
              timestampMs: Date.parse('2026-11-28T10:00:00.000Z')
            }
          ]
        },
        trazioni_sbarra: {
          variantId: 'trazioni_sbarra',
          variantName: 'Trazioni alla sbarra',
          maxWeightKg: 0,
          lastUsedWeightKg: 0,
          lastUsedReps: 8,
          lastTrainedDate: '2026-11-28T10:00:00.000Z',
          progressionStreak: 0,
          history: [
            {
              date: '2026-11-28T10:00:00.000Z',
              sets: [{ weight: 0, reps: 8, completed: true }],
              maxWeight: 0,
              volumeKg: 570,
              volumeSemantics: 'ponderable',
              source: 'manual',
              timestampMs: Date.parse('2026-11-28T10:00:00.000Z')
            }
          ]
        }
      },
      sessionLogs: [],
      activeSession: null,
      userProfile: DEFAULT_PROFILE,
      preferences: { uiTheme: 'dark', playedVolleyballFriday: false, prsResetAt: null },
      progressions: { activeProgression: null }
    });

    expect(validExport.ok).toBe(true);
    if (!validExport.ok) return;

    const parsedExport = JSON.parse(validExport.json);
    expect(parsedExport.schemaVersion).toBe(BACKUP_SCHEMA_VERSION);
    expect(BACKUP_SCHEMA_VERSION).toBe(1);

    const revalidated = validateAndParseBackup(validExport.json, BACKUP_DEFAULTS);
    expect(revalidated.ok).toBe(true);
    if (!revalidated.ok) return;

    const rtSquat = revalidated.payload.backup.data.variantWeights.back_squat;
    expect(rtSquat.lastUsedWeightKg).toBe(80);
    expect(rtSquat.lastUsedReps).toBeNull();
    expect(rtSquat.history[0].volumeKg).toBeNull();
    expect(rtSquat.history[0].hasIncompleteVolumeData).toBe(true);
    expect(rtSquat.history[0].sets[0]).toEqual({ weight: 80, reps: null, completed: true });

    const rtTraz = revalidated.payload.backup.data.variantWeights.trazioni_sbarra;
    expect(rtTraz.maxWeightKg).toBe(0);
    expect(rtTraz.lastUsedWeightKg).toBe(0);
    expect(rtTraz.history[0].sets[0]).toEqual({ weight: 0, reps: 8, completed: true });

    // Rifiuta hasIncompleteVolumeData: true con recordedVolumeKg non-null
    const invalidIncompleteSnap = {
      format: BACKUP_FORMAT,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt: '2026-11-28T10:00:00.000Z',
      data: {
        routines: [],
        variants: INITIAL_EXERCISE_VARIANTS,
        variantWeights: {},
        sessionLogs: [
          makeSession({
            exerciseLogs: [
              {
                variantId: 'back_squat',
                variantName: 'Back squat',
                isFondamentale: true,
                sets: [{ setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true }],
                semanticSnapshot: {
                  formulaVersion: 1,
                  variantResolved: true,
                  resolvedVariantId: 'back_squat',
                  metricKind: 'weighted_bilateral',
                  defaultUnit: 'kg',
                  volumeSemantics: 'ponderable',
                  is1RmEligible: true,
                  isProgressionEligible: true,
                  isWeightedVolumeEligible: true,
                  isDynamicBodyweightStrength: false,
                  recordedVolumeKg: 500,
                  hasIncompleteVolumeData: true
                }
              }
            ]
          })
        ],
        activeSession: null,
        userProfile: DEFAULT_PROFILE,
        preferences: { uiTheme: 'dark', playedVolleyballFriday: false, prsResetAt: null },
        progressions: { activeProgression: null }
      }
    };
    const rejectedSnap = validateAndParseBackup(JSON.stringify(invalidIncompleteSnap), BACKUP_DEFAULTS);
    expect(rejectedSnap.ok).toBe(false);

    // Rifiuta hasIncompleteVolumeData: true su entry non_ponderable
    const invalidHistoryNonPonderable = {
      ...parsedExport,
      data: {
        ...parsedExport.data,
        variantWeights: {
          wall_ball: {
            variantId: 'wall_ball',
            variantName: 'Wall ball shot (Palla medica 9/6kg)',
            maxWeightKg: 9,
            lastUsedWeightKg: 9,
            lastUsedReps: 15,
            lastTrainedDate: '2026-11-28T10:00:00.000Z',
            progressionStreak: 0,
            history: [
              {
                date: '2026-11-28T10:00:00.000Z',
                sets: [{ weight: 9, reps: 15, completed: true }],
                maxWeight: 9,
                volumeKg: null,
                hasIncompleteVolumeData: true,
                volumeSemantics: 'non_ponderable'
              }
            ]
          }
        }
      }
    };
    const rejectedHistory = validateAndParseBackup(JSON.stringify(invalidHistoryNonPonderable), BACKUP_DEFAULTS);
    expect(rejectedHistory.ok).toBe(false);
  });

  // =========================================================================
  // C82A-04 — Unità non ponderabili senza 'kg' fabbricati
  // =========================================================================

  it('C82A-04.1: wall_ball, slam_ball e bodyweight_non_ponderable mostrano rip come metrica primaria e mai kg su PR/Ultimo/storico', () => {
    const wallBallStats: ExerciseVariantStats = {
      variantId: 'wall_ball',
      variantName: 'Wall ball shot (Palla medica 9/6kg)',
      maxWeightKg: 9,
      lastUsedWeightKg: 9,
      lastUsedReps: 20,
      lastTrainedDate: '2026-11-28T10:00:00.000Z',
      progressionStreak: 0,
      history: [
        {
          date: '2026-11-28T10:00:00.000Z',
          timestampMs: Date.parse('2026-11-28T10:00:00.000Z'),
          source: 'manual',
          sets: [{ weight: 9, reps: 20, completed: true }],
          maxWeight: 9,
          volumeKg: 0,
          volumeSemantics: 'non_ponderable'
        }
      ]
    };

    const slamBallStats: ExerciseVariantStats = {
      variantId: 'slam_ball',
      variantName: 'Slam ball (Palla medica)',
      maxWeightKg: 0,
      lastUsedWeightKg: 0,
      lastUsedReps: 12,
      lastTrainedDate: '2026-11-28T10:00:00.000Z',
      progressionStreak: 0,
      history: [
        {
          date: '2026-11-28T10:00:00.000Z',
          timestampMs: Date.parse('2026-11-28T10:00:00.000Z'),
          source: 'manual',
          sets: [{ weight: 0, reps: 12, completed: true }],
          maxWeight: 0,
          volumeKg: 0,
          volumeSemantics: 'non_ponderable'
        }
      ]
    };

    // Caso legacy/residuo con weight > 0 su BW non ponderabile (burpees_over_bar, sit_up)
    const burpeesResidualWeightStats: ExerciseVariantStats = {
      variantId: 'burpees_over_bar',
      variantName: 'Burpees over the bar',
      maxWeightKg: 10,
      lastUsedWeightKg: 10,
      lastUsedReps: 18,
      lastTrainedDate: '2026-11-28T10:00:00.000Z',
      progressionStreak: 0,
      history: [
        {
          date: '2026-11-28T10:00:00.000Z',
          timestampMs: Date.parse('2026-11-28T10:00:00.000Z'),
          source: 'manual',
          sets: [{ weight: 10, reps: 18, completed: true }],
          maxWeight: 10,
          volumeKg: 0,
          volumeSemantics: 'non_ponderable'
        }
      ]
    };

    const sitUpZeroStats: ExerciseVariantStats = {
      variantId: 'sit_up',
      variantName: 'Sit-up / AbMat sit-up',
      maxWeightKg: 0,
      lastUsedWeightKg: 0,
      lastUsedReps: 25,
      lastTrainedDate: '2026-11-28T10:00:00.000Z',
      progressionStreak: 0,
      history: [
        {
          date: '2026-11-28T10:00:00.000Z',
          timestampMs: Date.parse('2026-11-28T10:00:00.000Z'),
          source: 'manual',
          sets: [{ weight: 0, reps: 25, completed: true }],
          maxWeight: 0,
          volumeKg: 0,
          volumeSemantics: 'non_ponderable'
        }
      ]
    };

    // Verifica presentation adapter
    const wbPres = buildVariantPresentation({
      variant: getVariant('wall_ball'),
      stats: wallBallStats,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null,
      estimated1RM: 0
    });
    expect(wbPres.isMedBallReps).toBe(true);
    expect(wbPres.isNonPonderableReps).toBe(true);
    expect(wbPres.kpi1Value).toBe('20 rip');
    expect(wbPres.kpi2Value).toBe('20 rip');
    expect(wbPres.kpi3Label).toBe('Attrezzo');
    expect(wbPres.kpi3Value).toBe('9 kg');

    const burpeesPres = buildVariantPresentation({
      variant: getVariant('burpees_over_bar'),
      stats: burpeesResidualWeightStats,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null,
      estimated1RM: 0
    });
    expect(burpeesPres.isNonPonderableReps).toBe(true);
    expect(burpeesPres.kpi1Value).toBe('18 rip');
    expect(burpeesPres.kpi2Value).toBe('18 rip');
    expect(burpeesPres.kpi3Label).toBe('Metrica');
    expect(burpeesPres.kpi3Value).toBe('Corpo libero');
    expect(burpeesPres.lastPerformanceLine).not.toContain('kg');

    // Verifica expanded history formatting con snapshot S1
    const burpeesVariant = getVariant('burpees_over_bar');
    const burpeesSnap = buildManualSemanticSnapshot({
      variantId: burpeesVariant.id,
      variantName: burpeesVariant.name,
      resolvedVariant: burpeesVariant,
      weightKg: 10,
      reps: 18,
      userProfile: DEFAULT_PROFILE
    }) as ResolvedExerciseSemanticSnapshot;
    expect(
      formatExpandedHistoryPrimaryValue(burpeesResidualWeightStats.history[0], {
        status: 's1_resolved',
        snapshot: burpeesSnap
      })
    ).toBe('18 rip');
    const burpeesExpandedMetric = resolveExpandedHistoryPrimaryMetric(
      burpeesResidualWeightStats.history[0],
      { status: 's1_resolved', snapshot: burpeesSnap }
    );
    expect(burpeesExpandedMetric.text).toBe('18 rip');

    const wbVariant = getVariant('wall_ball');
    const wbSnap = buildManualSemanticSnapshot({
      variantId: wbVariant.id,
      variantName: wbVariant.name,
      resolvedVariant: wbVariant,
      weightKg: 9,
      reps: 20,
      userProfile: DEFAULT_PROFILE
    }) as ResolvedExerciseSemanticSnapshot;
    expect(
      formatExpandedHistoryPrimaryValue(wallBallStats.history[0], {
        status: 's1_resolved',
        snapshot: wbSnap
      })
    ).toBe('20 rip · attrezzo 9 kg');

    // Render WeightTrackingView reale e verifica card + Dettagli & storico
    const wallBallStatsWithSnap: ExerciseVariantStats = {
      ...wallBallStats,
      history: [{ ...wallBallStats.history[0], manualSnapshot: wbSnap }]
    };
    const burpeesStatsWithSnap: ExerciseVariantStats = {
      ...burpeesResidualWeightStats,
      history: [{ ...burpeesResidualWeightStats.history[0], manualSnapshot: burpeesSnap }]
    };
    window.localStorage.setItem(
      STORAGE_KEYS.VARIANT_WEIGHTS,
      JSON.stringify({
        wall_ball: wallBallStatsWithSnap,
        slam_ball: slamBallStats,
        burpees_over_bar: burpeesStatsWithSnap,
        sit_up: sitUpZeroStats
      })
    );

    renderWithProviders(<WeightTrackingView />);

    const wbCard = screen.getByRole('article', { name: 'Wall ball shot (Palla medica 9/6kg)' });
    expect(within(wbCard).getAllByText('20 rip')).toHaveLength(2);
    expect(within(wbCard).getByText('Attrezzo')).toBeInTheDocument();
    expect(within(wbCard).getAllByText('9 kg')).toHaveLength(1);
    fireEvent.click(within(wbCard).getByRole('button', { name: /Dettagli & storico/i }));
    expect(within(wbCard).getByText('20 rip · attrezzo 9 kg')).toBeInTheDocument();

    const sbCard = screen.getByRole('article', { name: 'Slam ball a terra esplosiva' });
    expect(within(sbCard).getAllByText('12 rip')).toHaveLength(2);
    expect(within(sbCard).getByText('Senza carico')).toBeInTheDocument();
    expect(within(sbCard).queryByText(/0 kg/)).not.toBeInTheDocument();

    const burpeesCard = screen.getByRole('article', { name: 'Burpees over the bar / manubrio' });
    expect(within(burpeesCard).getAllByText('18 rip')).toHaveLength(2);
    expect(within(burpeesCard).queryByText(/10 kg/i)).not.toBeInTheDocument();
    fireEvent.click(within(burpeesCard).getByRole('button', { name: /Dettagli & storico/i }));
    expect(within(burpeesCard).getAllByText('18 rip').length).toBeGreaterThanOrEqual(3);
    expect(within(burpeesCard).queryByText(/10 kg/i)).not.toBeInTheDocument();

    const sitUpCard = screen.getByRole('article', { name: 'Sit-up a terra' });
    expect(within(sitUpCard).getAllByText('25 rip')).toHaveLength(2);
    expect(within(sitUpCard).queryByText(/0 kg/)).not.toBeInTheDocument();
  });

  it('C82A-04.2: VariantSelectorModal e ActiveWorkoutView mostrano rip nel quick-pick/PR badge senza rompere la colonna kg in live workout', () => {
    window.localStorage.setItem(
      STORAGE_KEYS.VARIANT_WEIGHTS,
      JSON.stringify({
        wall_ball: {
          variantId: 'wall_ball',
          variantName: 'Wall ball shot (Palla medica 9/6kg)',
          maxWeightKg: 9,
          lastUsedWeightKg: 9,
          lastUsedReps: 15,
          lastTrainedDate: '2026-11-28T10:00:00.000Z',
          progressionStreak: 0,
          history: [
            {
              date: '2026-11-28T10:00:00.000Z',
              timestampMs: Date.parse('2026-11-28T10:00:00.000Z'),
              source: 'manual',
              sets: [{ weight: 9, reps: 15, completed: true }],
              maxWeight: 9,
              volumeKg: 0,
              volumeSemantics: 'non_ponderable'
            }
          ]
        },
        burpees_over_bar: {
          variantId: 'burpees_over_bar',
          variantName: 'Burpees over the bar',
          maxWeightKg: 10,
          lastUsedWeightKg: 10,
          lastUsedReps: 18,
          lastTrainedDate: '2026-11-28T10:00:00.000Z',
          progressionStreak: 0,
          history: [
            {
              date: '2026-11-28T10:00:00.000Z',
              timestampMs: Date.parse('2026-11-28T10:00:00.000Z'),
              source: 'manual',
              sets: [{ weight: 10, reps: 18, completed: true }],
              maxWeight: 10,
              volumeKg: 0,
              volumeSemantics: 'non_ponderable'
            }
          ]
        }
      })
    );

    renderWithProviders(
      <VariantSelectorModal
        currentVariantId="wall_ball"
        pattern=""
        isOpen={true}
        mode="add_standalone"
        onClose={vi.fn()}
        onSelect={vi.fn()}
      />
    );

    // Quick-pick (prima di filtrare) mostra "15 rip (9 kg)" e "18 rip" senza "Ultimo: 9 kg"
    expect(screen.getAllByText(/15 rip \(9 kg\)/).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText(/Ultimo 9 kg/)).not.toBeInTheDocument();

    const searchInput = screen.getByPlaceholderText(/Cerca nome, muscolo/i);
    fireEvent.change(searchInput, { target: { value: 'Wall ball' } });
    expect(screen.getByText(/Ultimo 15 rip · attrezzo 9 kg/)).toBeInTheDocument();
    expect(screen.getByText(/PR 15 rip/)).toBeInTheDocument();

    fireEvent.change(searchInput, { target: { value: 'Burpees over the bar' } });
    expect(screen.getByText(/Ultimo 18 rip/)).toBeInTheDocument();
    expect(screen.getByText(/PR 18 rip/)).toBeInTheDocument();
    expect(screen.queryByText(/10 kg/)).not.toBeInTheDocument();

    cleanup();

    // Verifica ActiveWorkoutView con standalone wall_ball + burpees_over_bar + back_squat
    const liveSession: WorkoutSessionLog = {
      id: 'active_c82c_ui',
      routineId: 'r_c82c_ui',
      routineTitle: 'Live C82A-04',
      dayKey: 'lun',
      date: '2026-11-29T11:00:00.000Z',
      startTime: Date.parse('2026-11-29T11:00:00.000Z'),
      durationSec: 0,
      completed: false,
      totalActualRestSec: 0,
      averageRestSec: 0,
      restPeriods: [],
      exerciseLogs: [
        {
          variantId: 'wall_ball',
          variantName: 'Wall ball shot (Palla medica 9/6kg)',
          isFondamentale: false,
          isStandalone: true,
          sets: [{ setNumber: 1, targetWeight: 9, actualWeight: 9, targetReps: 15, actualReps: 15, completed: false }]
        },
        {
          variantId: 'burpees_over_bar',
          variantName: 'Burpees over the bar',
          isFondamentale: false,
          isStandalone: true,
          sets: [{ setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 18, actualReps: 18, completed: false }]
        },
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          isStandalone: true,
          sets: [{ setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: false }]
        }
      ]
    };
    window.localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION, JSON.stringify(liveSession));

    renderWithProviders(<ActiveWorkoutView />);

    // Tab 1: wall_ball -> PR 15 rip (mai PR 9 kg!), colonna sinistra = Attrezzo (kg)
    expect(screen.getByText(/PR 15 rip/)).toBeInTheDocument();
    expect(screen.queryByText(/PR 9 kg/)).not.toBeInTheDocument();
    expect(screen.getByText('Attrezzo (kg)')).toBeInTheDocument();

    // Tab 2: burpees_over_bar -> PR 18 rip (mai PR 10 kg!)
    const burpeesTabs = screen.getAllByRole('button', { name: /Burpees over the bar/i });
    fireEvent.click(burpeesTabs[0]);
    expect(screen.getByText(/PR 18 rip/)).toBeInTheDocument();
    expect(screen.queryByText(/PR 10 kg/)).not.toBeInTheDocument();
    expect(screen.getByText('Carico agg. (kg)')).toBeInTheDocument();

    // Tab 3: back_squat -> colonna sinistra invariata = Carico (kg)
    const squatTabs = screen.getAllByRole('button', { name: /Back squat/i });
    fireEvent.click(squatTabs[0]);
    expect(screen.getByText('Carico (kg)')).toBeInTheDocument();
  });

  it('C82A-04.3: protezione regressioni — plank_isometrico, custom_iso_hold, farmer_walk, back_squat e panca_manubri restano invariati', () => {
    const plankStats: ExerciseVariantStats = {
      variantId: 'plank_isometrico',
      variantName: 'Plank (a terra o zavorrato)',
      maxWeightKg: 0,
      lastUsedWeightKg: 0,
      lastUsedReps: 60,
      lastTrainedDate: '2026-11-28T10:00:00.000Z',
      progressionStreak: 0,
      history: [
        {
          date: '2026-11-28T10:00:00.000Z',
          timestampMs: Date.parse('2026-11-28T10:00:00.000Z'),
          source: 'manual',
          sets: [{ weight: 0, reps: 60, completed: true }],
          maxWeight: 0,
          volumeKg: 0,
          volumeSemantics: 'non_ponderable'
        }
      ]
    };

    const customIsoVariant = {
      id: 'custom_iso_hold',
      name: 'Squat Isometrico con bilanciere',
      parentPattern: 'squat',
      category: 'accessorio' as const,
      muscleGroup: 'gambe' as const,
      equipment: 'bilanciere' as EquipmentType,
      isBodyweight: false,
      defaultUnit: 'secondi' as const,
      progressionRule: 'aumenta durata',
      isDefaultInPdf: false
    };
    const customIsoStats: ExerciseVariantStats = {
      variantId: 'custom_iso_hold',
      variantName: 'Squat Isometrico con bilanciere',
      maxWeightKg: 40,
      lastUsedWeightKg: 40,
      lastUsedReps: 30,
      lastTrainedDate: '2026-11-28T10:00:00.000Z',
      progressionStreak: 0,
      history: [
        {
          date: '2026-11-28T10:00:00.000Z',
          timestampMs: Date.parse('2026-11-28T10:00:00.000Z'),
          source: 'manual',
          sets: [{ weight: 40, reps: 30, completed: true }],
          maxWeight: 40,
          volumeKg: 0,
          volumeSemantics: 'non_ponderable'
        }
      ]
    };

    const farmerStats: ExerciseVariantStats = {
      variantId: 'farmer_walk',
      variantName: "Farmer's walk",
      maxWeightKg: 60,
      lastUsedWeightKg: 60,
      lastUsedReps: 40,
      lastTrainedDate: '2026-11-28T10:00:00.000Z',
      progressionStreak: 0,
      history: [
        {
          date: '2026-11-28T10:00:00.000Z',
          timestampMs: Date.parse('2026-11-28T10:00:00.000Z'),
          source: 'manual',
          sets: [{ weight: 60, reps: 40, completed: true }],
          maxWeight: 60,
          volumeKg: 0,
          volumeSemantics: 'non_ponderable'
        }
      ]
    };

    const pancaManubriStats: ExerciseVariantStats = {
      variantId: 'panca_manubri',
      variantName: 'Spinte manubri su panca piana',
      maxWeightKg: 30,
      lastUsedWeightKg: 30,
      lastUsedReps: 10,
      lastTrainedDate: '2026-11-28T10:00:00.000Z',
      progressionStreak: 0,
      history: [
        {
          date: '2026-11-28T10:00:00.000Z',
          timestampMs: Date.parse('2026-11-28T10:00:00.000Z'),
          source: 'manual',
          sets: [{ weight: 30, reps: 10, completed: true }],
          maxWeight: 30,
          volumeKg: 600,
          volumeSemantics: 'ponderable'
        }
      ]
    };

    const plankPres = buildVariantPresentation({
      variant: getVariant('plank_isometrico'),
      stats: plankStats,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null,
      estimated1RM: 0
    });
    expect(plankPres.kpi1Value).toBe('39 kg');
    expect(plankPres.kpi3Value).toBe('60 s');
    expect(plankPres.lastPerformanceLine).toContain('0 kg zavorra × 60 s');

    const customIsoPres = buildVariantPresentation({
      variant: customIsoVariant,
      stats: customIsoStats,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null,
      estimated1RM: 0
    });
    expect(customIsoPres.kpi1Value).toBe('40 kg');
    expect(customIsoPres.kpi3Value).toBe('30 s');
    expect(customIsoPres.lastPerformanceLine).toContain('40 kg × 30 s');

    const farmerPres = buildVariantPresentation({
      variant: getVariant('farmer_walk'),
      stats: farmerStats,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null,
      estimated1RM: 0
    });
    expect(farmerPres.kpi1Value).toBe('60 kg/lato');
    expect(farmerPres.lastPerformanceLine).toContain('60 kg/lato × 40 rip');

    const dbPres = buildVariantPresentation({
      variant: getVariant('panca_manubri'),
      stats: pancaManubriStats,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null,
      estimated1RM: 40
    });
    expect(dbPres.kpi1Value).toBe('30 kg/lato');
    expect(dbPres.kpi2Value).toBe('30 kg/lato');
    expect(dbPres.kpi3Value).toBe('40 kg/lato');
  });

  // =========================================================================
  // C.8.2-C.1 — Consumatori WorkoutHistoryView & pdfExport su campi nullable
  // =========================================================================

  it('C82C1-01: WorkoutHistoryView gestisce recordedVolumeKg=null vs 0 e bodyweight S1 incompleto senza crash né falsi 0 kg', () => {
    const squatIncompleteBlock = {
      variantId: 'back_squat',
      variantName: 'Back squat',
      isFondamentale: true,
      sets: [
        { setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true },
        { setNumber: 2, targetWeight: 80, actualWeight: 80, targetReps: 5, actualReps: null, completed: true }
      ]
    };
    const trazioniIncompleteBlock = {
      variantId: 'trazioni_sbarra',
      variantName: 'Trazioni alla sbarra',
      isFondamentale: true,
      sets: [
        { setNumber: 1, targetWeight: 10, actualWeight: 10, targetReps: 8, actualReps: null, completed: true }
      ]
    };
    const benchZeroBlock = {
      variantId: 'panca_piana',
      variantName: 'Panca piana bilanciere',
      isFondamentale: true,
      sets: [
        { setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 5, actualReps: 5, completed: true }
      ]
    };

    const incompleteSession = makeSession({
      id: 'sess_c82c1_incomplete',
      routineTitle: 'Seduta S1 Incompleta',
      date: '2026-11-28T10:00:00.000Z',
      exerciseLogs: [
        {
          ...squatIncompleteBlock,
          semanticSnapshot: buildExerciseSemanticSnapshot({
            item: squatIncompleteBlock,
            variants: INITIAL_EXERCISE_VARIANTS,
            userProfile: DEFAULT_PROFILE
          })
        },
        {
          ...trazioniIncompleteBlock,
          semanticSnapshot: buildExerciseSemanticSnapshot({
            item: trazioniIncompleteBlock,
            variants: INITIAL_EXERCISE_VARIANTS,
            userProfile: DEFAULT_PROFILE
          })
        }
      ]
    });

    const explicitZeroSession = makeSession({
      id: 'sess_c82c1_zero',
      routineTitle: 'Seduta Zero Esplicito',
      date: '2026-11-27T10:00:00.000Z',
      startTime: Date.parse('2026-11-27T10:00:00.000Z'),
      exerciseLogs: [
        {
          ...benchZeroBlock,
          semanticSnapshot: buildExerciseSemanticSnapshot({
            item: benchZeroBlock,
            variants: INITIAL_EXERCISE_VARIANTS,
            userProfile: DEFAULT_PROFILE
          })
        }
      ]
    });

    // 1. Solo seduta incompleta: Diario non mostra "0 kg", espansione trazioni non crasha su recordedVolumeKg=null, Statistiche non mostra "0 kg"
    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([incompleteSession]));
    const firstRender = renderWithProviders(<WorkoutHistoryView />);

    const incompleteCard = screen.getByText('Seduta S1 Incompleta').closest('article')!;
    expect(within(incompleteCard).getByText('—')).toBeInTheDocument();
    expect(within(incompleteCard).getByText('Dati set incompleti')).toBeInTheDocument();
    expect(within(incompleteCard).queryByText('0 kg')).not.toBeInTheDocument();

    fireEvent.click(within(incompleteCard).getByRole('button', { name: /Mostra dettagli/i }));
    expect(within(incompleteCard).getByText('100kg×5')).toBeInTheDocument();
    expect(within(incompleteCard).getByText('80kg×—')).toBeInTheDocument();
    expect(
      within(incompleteCard).getByText(/Volume storico: — \(dati set incompleti\)/)
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Statistiche' }));
    const volCardOnlyIncomplete = screen.getByText('Volume sollevato').closest('div')!.parentElement!;
    expect(within(volCardOnlyIncomplete).getByText('—')).toBeInTheDocument();
    expect(within(volCardOnlyIncomplete).getByText(/Dati set incompleti · 3 serie/)).toBeInTheDocument();
    expect(within(volCardOnlyIncomplete).queryByText('0 kg')).not.toBeInTheDocument();
    expect(screen.queryByText('0 kg vol')).not.toBeInTheDocument();

    firstRender.unmount();

    // 2. Seduta con 0 kg espliciti (0 kg × 5 rip): 0 kg valido e distinto da null
    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([explicitZeroSession]));
    const secondRender = renderWithProviders(<WorkoutHistoryView />);

    const zeroCard = screen.getByText('Seduta Zero Esplicito').closest('article')!;
    expect(within(zeroCard).getByText('0 kg')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Statistiche' }));
    const volCardZero = screen.getByText('Volume sollevato').closest('div')!.parentElement!;
    expect(within(volCardZero).getByText('0 kg')).toBeInTheDocument();
    expect(screen.getByText('0 kg vol')).toBeInTheDocument();

    secondRender.unmount();

    // 3. Combinazione seduta completa (500 kg) + seduta incompleta (null) sullo stesso esercizio:
    // il bucket esercizio in Statistiche non somma un parziale come completo ('—')
    const squatCompleteBlock = {
      variantId: 'back_squat',
      variantName: 'Back squat',
      isFondamentale: true,
      sets: [{ setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true }]
    };
    const completeSquatSession = makeSession({
      id: 'sess_c82c1_complete_squat',
      routineTitle: 'Squat Completo',
      date: '2026-11-26T10:00:00.000Z',
      startTime: Date.parse('2026-11-26T10:00:00.000Z'),
      exerciseLogs: [
        {
          ...squatCompleteBlock,
          semanticSnapshot: buildExerciseSemanticSnapshot({
            item: squatCompleteBlock,
            variants: INITIAL_EXERCISE_VARIANTS,
            userProfile: DEFAULT_PROFILE
          })
        }
      ]
    });

    window.localStorage.setItem(
      STORAGE_KEYS.SESSION_LOGS,
      JSON.stringify([incompleteSession, completeSquatSession])
    );
    renderWithProviders(<WorkoutHistoryView />);
    fireEvent.click(screen.getByRole('button', { name: 'Statistiche' }));

    const squatStatsRow = screen.getByText('Back squat').closest('div')!.parentElement!.parentElement!.parentElement!;
    expect(within(squatStatsRow).getByText('—')).toBeInTheDocument();
    expect(within(squatStatsRow).queryByText('500 kg vol')).not.toBeInTheDocument();
  });

  it('C82C1-02: pdfExport gestisce recordedVolumeKg=null vs 0 e blocchi incompleti senza attribuire 0 kg', () => {
    const squatComplete = {
      variantId: 'back_squat',
      variantName: 'Back squat',
      isFondamentale: true,
      sets: [{ setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true }]
    };
    const squatIncomplete = {
      variantId: 'back_squat',
      variantName: 'Back squat',
      isFondamentale: true,
      sets: [
        { setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true },
        { setNumber: 2, targetWeight: 80, actualWeight: 80, targetReps: 5, actualReps: null, completed: true }
      ]
    };
    const benchZero = {
      variantId: 'panca_piana',
      variantName: 'Panca piana bilanciere',
      isFondamentale: true,
      sets: [{ setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 5, actualReps: 5, completed: true }]
    };

    const sessIncompleteOnly = makeSession({
      id: 'pdf_inc_only',
      date: '2026-11-28T10:00:00.000Z',
      exerciseLogs: [
        {
          ...squatIncomplete,
          semanticSnapshot: buildExerciseSemanticSnapshot({
            item: squatIncomplete,
            variants: INITIAL_EXERCISE_VARIANTS,
            userProfile: DEFAULT_PROFILE
          })
        }
      ]
    });

    const reportIncOnly = buildWorkoutPdfReportData({
      sessionLogs: [sessIncompleteOnly],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: DEFAULT_PROFILE
    });

    expect(reportIncOnly.hasIncompletePonderableData).toBe(true);
    expect(reportIncOnly.verifiedVolumeKg).toBe(0);
    const pdfSquatInc = reportIncOnly.exercises.find(e => e.variantId === 'back_squat')!;
    expect(pdfSquatInc.hasIncompleteVolumeData).toBe(true);
    expect(pdfSquatInc.volumeOrMetricLabel).toBe('—');
    expect(pdfSquatInc.history[0].secondaryLabel).toBe('—');
    expect(pdfSquatInc.history[0].secondaryChartValue).toBe(0);
    expect(pdfSquatInc.history[0].verifiedVolumeKg).toBeNull();

    // Mixed complete + incomplete sul medesimo esercizio
    const sessCompleteSquat = makeSession({
      id: 'pdf_comp_squat',
      date: '2026-11-26T10:00:00.000Z',
      startTime: Date.parse('2026-11-26T10:00:00.000Z'),
      endTime: Date.parse('2026-11-26T10:45:00.000Z'),
      exerciseLogs: [
        {
          ...squatComplete,
          semanticSnapshot: buildExerciseSemanticSnapshot({
            item: squatComplete,
            variants: INITIAL_EXERCISE_VARIANTS,
            userProfile: DEFAULT_PROFILE
          })
        }
      ]
    });

    const reportMixed = buildWorkoutPdfReportData({
      sessionLogs: [sessIncompleteOnly, sessCompleteSquat],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: DEFAULT_PROFILE
    });
    expect(reportMixed.verifiedVolumeKg).toBe(500);
    const mixedSquat = reportMixed.exercises.find(e => e.variantId === 'back_squat')!;
    expect(mixedSquat.hasIncompleteVolumeData).toBe(true);
    expect(mixedSquat.volumeOrMetricLabel).toBe('—');
    expect(mixedSquat.history[0].secondaryLabel).toBe('500 kg');
    expect(mixedSquat.history[1].secondaryLabel).toBe('—');

    // Zero esplicito valido -> '0 kg'
    const sessZero = makeSession({
      id: 'pdf_zero',
      date: '2026-11-25T10:00:00.000Z',
      exerciseLogs: [
        {
          ...benchZero,
          semanticSnapshot: buildExerciseSemanticSnapshot({
            item: benchZero,
            variants: INITIAL_EXERCISE_VARIANTS,
            userProfile: DEFAULT_PROFILE
          })
        }
      ]
    });
    const reportZero = buildWorkoutPdfReportData({
      sessionLogs: [sessZero],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: DEFAULT_PROFILE
    });
    expect(reportZero.hasIncompletePonderableData).toBe(false);
    const pdfBenchZero = reportZero.exercises.find(e => e.variantId === 'panca_piana')!;
    expect(pdfBenchZero.hasIncompleteVolumeData).toBeUndefined();
    expect(pdfBenchZero.volumeOrMetricLabel).toBe('0 kg');
    expect(pdfBenchZero.history[0].secondaryLabel).toBe('0 kg');
  });
});
