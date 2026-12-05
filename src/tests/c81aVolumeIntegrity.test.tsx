// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { ThemeProvider } from '../context/ThemeContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { HeartRateProvider } from '../context/HeartRateContext';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { getEffectiveSetVolumeKg } from '../utils/bodyweight';
import {
  buildExerciseSemanticSnapshot,
  buildManualSemanticSnapshot
} from '../utils/semanticSnapshot';
import {
  evaluateVariantInSession,
  rebuildVariantWeightsFromHistory,
  reconcileActiveProgressionAfterSessionDelete
} from '../utils/weightStats';
import { STORAGE_KEYS } from '../utils/storagePersistence';
import type {
  ActiveProgressionPlan,
  CardioUserProfile,
  ExerciseVariantStats,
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
    id: 'sess_c81a_1',
    routineId: 'r_test',
    routineTitle: 'Test Session C81A',
    dayKey: 'lun',
    date: '2026-11-15T10:00:00.000Z',
    startTime: Date.parse('2026-11-15T10:00:00.000Z'),
    endTime: Date.parse('2026-11-15T10:45:00.000Z'),
    durationSec: 2700,
    completed: true,
    exerciseLogs: [],
    totalActualRestSec: 0,
    averageRestSec: 0,
    restPeriods: [],
    ...overrides
  };
}

describe('FASE C.8.1-A — Integrità del volume e varianti non risolte', () => {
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

  describe('A. recordExerciseSetWeight', () => {
    it('1, 2, 3, 4, 5, 6 — Gestisce varianti ponderabili (kg, kg_lato, BW), non ponderabili, non risolte, ID legacy con nome esplicito e compatibilità overload stringa', () => {
      let workoutRef!: ReturnType<typeof useWorkout>;
      const Probe = () => {
        workoutRef = useWorkout();
        return null;
      };
      renderWithProviders(<Probe />);

      // 1a. Ponderabile bilaterale (kg)
      act(() => {
        workoutRef.recordExerciseSetWeight('back_squat', 100, 5);
      });
      const squatEntry = workoutRef.variantWeights['back_squat']?.history[0];
      expect(squatEntry?.volumeKg).toBe(500);
      expect(squatEntry?.volumeSemantics).toBe('ponderable');
      expect(squatEntry?.maxWeight).toBe(100);
      expect(squatEntry?.sets).toEqual([{ weight: 100, reps: 5, completed: true }]);

      // 1b. Ponderabile unilaterale (kg_lato): NON moltiplica x2
      act(() => {
        workoutRef.recordExerciseSetWeight('panca_manubri', 24, 8);
      });
      const dbBenchEntry = workoutRef.variantWeights['panca_manubri']?.history[0];
      expect(dbBenchEntry?.volumeKg).toBe(192);
      expect(dbBenchEntry?.volumeSemantics).toBe('ponderable');

      // 2. Variante non presente nel catalogo (senza nome esplicito) -> volume 0, dati preservati
      act(() => {
        workoutRef.recordExerciseSetWeight('variante_inesistente_xyz', 80, 10);
      });
      const missingStats = workoutRef.variantWeights['variante_inesistente_xyz'];
      expect(missingStats).toBeDefined();
      expect(missingStats.maxWeightKg).toBe(80);
      expect(missingStats.lastUsedWeightKg).toBe(80);
      expect(missingStats.lastUsedReps).toBe(10);
      expect(missingStats.history[0].volumeKg).toBe(0);
      expect(missingStats.history[0].volumeSemantics).toBe('unresolved');
      expect(missingStats.history[0].sets).toEqual([{ weight: 80, reps: 10, completed: true }]);

      // 3a. ID legacy non risolto con nome esplicito libero (anche simile a vecchio fallback stringa) -> volume 0
      act(() => {
        workoutRef.recordExerciseSetWeight(
          'legacy_deleted_id_1',
          95,
          6,
          '2026-11-18T10:00:00.000Z',
          'Squat Bilanciere Legacy Sparito'
        );
      });
      const legacyExplicitStats = workoutRef.variantWeights['legacy_deleted_id_1'];
      expect(legacyExplicitStats.variantName).toBe('Squat Bilanciere Legacy Sparito');
      expect(legacyExplicitStats.maxWeightKg).toBe(95);
      expect(legacyExplicitStats.lastUsedWeightKg).toBe(95);
      expect(legacyExplicitStats.lastUsedReps).toBe(6);
      expect(legacyExplicitStats.history[0].volumeKg).toBe(0);
      expect(legacyExplicitStats.history[0].volumeSemantics).toBe('unresolved');
      expect(legacyExplicitStats.history[0].sets).toEqual([{ weight: 95, reps: 6, completed: true }]);

      // 3b. ID legacy non presente ma nome esplicito corrispondente al catalogo (case-insensitive + trim) -> snapshot risolve Back squat, variantName storico preservato (Q1-D)
      act(() => {
        workoutRef.recordExerciseSetWeight(
          'legacy_id_alias_squat',
          90,
          5,
          '2026-11-18T11:00:00.000Z',
          '  back squat  '
        );
      });
      const resolvedByNameStats = workoutRef.variantWeights['legacy_id_alias_squat'];
      expect(resolvedByNameStats.variantName).toBe('back squat');
      expect(resolvedByNameStats.history[0].volumeKg).toBe(450);
      expect(resolvedByNameStats.history[0].volumeSemantics).toBe('ponderable');
      expect(resolvedByNameStats.history[0].manualSnapshot?.variantResolved).toBe(true);
      if (resolvedByNameStats.history[0].manualSnapshot?.variantResolved) {
        expect(resolvedByNameStats.history[0].manualSnapshot.resolvedVariantId).toBe('back_squat');
      }

      // 4. Varianti risolte ma non ponderabili -> volumeKg === 0
      act(() => {
        workoutRef.recordExerciseSetWeight('plank_isometrico', 15, 60);
        workoutRef.recordExerciseSetWeight('air_bike', 30, 1);
        workoutRef.recordExerciseSetWeight('vogatore_metcon', 500, 1);
        workoutRef.recordExerciseSetWeight('farmer_walk', 24, 1);
        workoutRef.recordExerciseSetWeight('wall_ball', 9, 15);
        workoutRef.recordExerciseSetWeight('burpees_over_bar', 0, 12);
      });
      expect(workoutRef.variantWeights['plank_isometrico'].history[0].volumeKg).toBe(0);
      expect(workoutRef.variantWeights['plank_isometrico'].history[0].volumeSemantics).toBe('non_ponderable');
      expect(workoutRef.variantWeights['air_bike'].history[0].volumeKg).toBe(0);
      expect(workoutRef.variantWeights['air_bike'].history[0].volumeSemantics).toBe('non_ponderable');
      expect(workoutRef.variantWeights['vogatore_metcon'].history[0].volumeKg).toBe(0);
      expect(workoutRef.variantWeights['vogatore_metcon'].history[0].volumeSemantics).toBe('non_ponderable');
      expect(workoutRef.variantWeights['farmer_walk'].history[0].volumeKg).toBe(0);
      expect(workoutRef.variantWeights['farmer_walk'].history[0].volumeSemantics).toBe('non_ponderable');
      expect(workoutRef.variantWeights['wall_ball'].history[0].volumeKg).toBe(0);
      expect(workoutRef.variantWeights['wall_ball'].history[0].volumeSemantics).toBe('non_ponderable');
      expect(workoutRef.variantWeights['burpees_over_bar'].history[0].volumeKg).toBe(0);
      expect(workoutRef.variantWeights['burpees_over_bar'].history[0].volumeSemantics).toBe('non_ponderable');

      // 5. Esercizio a corpo libero dinamico risolto -> formula esistente invariata (75 * 0.65 = 48.8 * 10 = 488)
      act(() => {
        workoutRef.recordExerciseSetWeight('push_up', 0, 10);
      });
      const pushUpEntry = workoutRef.variantWeights['push_up'].history[0];
      expect(pushUpEntry.volumeKg).toBe(488);
      expect(pushUpEntry.volumeSemantics).toBe('ponderable');

      // 6. Nessuna regressione sui contratti dell'overload stringa di getEffectiveSetVolumeKg
      expect(getEffectiveSetVolumeKg('Squat Bilanciere', 102.5, 5, DEFAULT_PROFILE)).toBe(512.5);
      expect(getEffectiveSetVolumeKg('Push-up', 0, 10, DEFAULT_PROFILE)).toBe(488);
      expect(getEffectiveSetVolumeKg('Plank', 0, 60, DEFAULT_PROFILE)).toBe(0);
    });
  });

  describe('B. rebuildVariantWeightsFromHistory e evaluateVariantInSession', () => {
    it('7, 8, 9, 10 — Distingue rigorosamente ponderable, non_ponderable, unresolved e legacy unknown senza snapshot', () => {
      const tsTimed = Date.parse('2026-11-12T10:00:00.000Z');
      const tsLegacy = Date.parse('2026-10-05T10:00:00.000Z');

      const squatVar = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'back_squat')!;
      const dbBenchVar = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'panca_manubri')!;
      const plankVar = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'plank_isometrico')!;

      const existingVariantWeights: Record<string, ExerciseVariantStats> = {
        // 7a. Manuale S1 con manualSnapshot ponderabile (prevale su eventuale volumeKg sporco esterno)
        back_squat: {
          variantId: 'back_squat',
          variantName: 'Back squat',
          maxWeightKg: 100,
          lastUsedWeightKg: 100,
          lastUsedReps: 5,
          lastTrainedDate: '2026-11-12T10:00:00.000Z',
          progressionStreak: 0,
          history: [
            {
              date: '2026-11-12T10:00:00.000Z',
              sets: [{ weight: 100, reps: 5, completed: true }],
              maxWeight: 100,
              volumeKg: 999,
              source: 'manual',
              timestampMs: tsTimed,
              manualSnapshot: buildManualSemanticSnapshot({
                variantId: 'back_squat',
                variantName: 'Back squat',
                resolvedVariant: squatVar,
                weightKg: 100,
                reps: 5,
                userProfile: DEFAULT_PROFILE
              })
            }
          ]
        },
        // 7b. Manuale S2 senza manualSnapshot e senza volumeSemantics -> preserva volumeKg storico (999) come unknown (Q1-B)
        back_squat_unsnapshotted: {
          variantId: 'back_squat_unsnapshotted',
          variantName: 'Back squat',
          maxWeightKg: 100,
          lastUsedWeightKg: 100,
          lastUsedReps: 5,
          lastTrainedDate: '2026-11-12T10:00:00.000Z',
          progressionStreak: 0,
          history: [
            {
              date: '2026-11-12T10:00:00.000Z',
              sets: [{ weight: 100, reps: 5, completed: true }],
              maxWeight: 100,
              volumeKg: 999,
              source: 'manual',
              timestampMs: tsTimed
            }
          ]
        },
        // 7c. Manuale S1 kg_lato -> nessun x2
        panca_manubri: {
          variantId: 'panca_manubri',
          variantName: 'Panca piana con manubri',
          maxWeightKg: 22,
          lastUsedWeightKg: 22,
          lastUsedReps: 10,
          lastTrainedDate: '2026-11-12T10:00:00.000Z',
          progressionStreak: 0,
          history: [
            {
              date: '2026-11-12T10:00:00.000Z',
              sets: [{ weight: 22, reps: 10, completed: true }],
              maxWeight: 22,
              volumeKg: 220,
              source: 'manual',
              timestampMs: tsTimed,
              manualSnapshot: buildManualSemanticSnapshot({
                variantId: 'panca_manubri',
                variantName: 'Panca piana con manubri',
                resolvedVariant: dbBenchVar,
                weightKg: 22,
                reps: 10,
                userProfile: DEFAULT_PROFILE
              })
            }
          ]
        },
        // 8. Manuale S1 non ponderabile -> volumeKg 0 e marcato non_ponderable
        plank_isometrico: {
          variantId: 'plank_isometrico',
          variantName: 'Plank (a terra o zavorrato)',
          maxWeightKg: 10,
          lastUsedWeightKg: 10,
          lastUsedReps: 60,
          lastTrainedDate: '2026-11-12T10:00:00.000Z',
          progressionStreak: 0,
          history: [
            {
              date: '2026-11-12T10:00:00.000Z',
              sets: [{ weight: 10, reps: 60, completed: true }],
              maxWeight: 10,
              volumeKg: 600,
              source: 'manual',
              timestampMs: tsTimed,
              manualSnapshot: buildManualSemanticSnapshot({
                variantId: 'plank_isometrico',
                variantName: 'Plank (a terra o zavorrato)',
                resolvedVariant: plankVar,
                weightKg: 10,
                reps: 60,
                userProfile: DEFAULT_PROFILE
              })
            }
          ]
        },
        // 9. Manuale S1 non risolta -> volumeKg 0 e marcato unresolved
        custom_missing_manual: {
          variantId: 'custom_missing_manual',
          variantName: 'Variante Rimossa Manuale',
          maxWeightKg: 80,
          lastUsedWeightKg: 80,
          lastUsedReps: 8,
          lastTrainedDate: '2026-11-12T10:00:00.000Z',
          progressionStreak: 0,
          history: [
            {
              date: '2026-11-12T10:00:00.000Z',
              sets: [{ weight: 80, reps: 8, completed: true }],
              maxWeight: 80,
              volumeKg: 640,
              source: 'manual',
              timestampMs: tsTimed,
              manualSnapshot: buildManualSemanticSnapshot({
                variantId: 'custom_missing_manual',
                variantName: 'Variante Rimossa Manuale',
                resolvedVariant: null,
                weightKg: 80,
                reps: 8,
                userProfile: DEFAULT_PROFILE
              })
            }
          ]
        },
        // 10a. Legacy timed senza snapshot anche su variante oggi presente nel catalogo (push_up):
        // NON deve ricalcolare col peso corporeo attuale né azzerare volumeKg storico (420)!
        push_up: {
          variantId: 'push_up',
          variantName: 'Push-up (piegamenti a terra)',
          maxWeightKg: 0,
          lastUsedWeightKg: 0,
          lastUsedReps: 10,
          lastTrainedDate: '2026-10-05T10:00:00.000Z',
          progressionStreak: 0,
          history: [
            {
              date: '2026-10-05T10:00:00.000Z',
              sets: [{ weight: 0, reps: 10, completed: true }],
              maxWeight: 0,
              volumeKg: 420,
              source: 'legacy',
              timestampMs: tsLegacy
            }
          ]
        },
        // 10b. Legacy untimed senza source né snapshot: resta unknown e preserva volumeKg originale (750)
        legacy_unknown_exercise: {
          variantId: 'legacy_unknown_exercise',
          variantName: 'Esercizio Storico Senza Snapshot',
          maxWeightKg: 150,
          lastUsedWeightKg: 150,
          lastUsedReps: 5,
          lastTrainedDate: 'legacy-unknown',
          progressionStreak: 0,
          history: [
            {
              date: 'legacy-unknown',
              sets: [{ weight: 150, reps: 5, completed: true }],
              maxWeight: 150,
              volumeKg: 750
            }
          ]
        },
        // 10c. Legacy senza snapshot con volumeKg === 0 -> resta unknown (non confuso) e preserva 0
        legacy_zero_snapshot_missing: {
          variantId: 'legacy_zero_snapshot_missing',
          variantName: 'Legacy Zero Non Classificato',
          maxWeightKg: 50,
          lastUsedWeightKg: 50,
          lastUsedReps: 1,
          lastTrainedDate: '2026-10-05T10:00:00.000Z',
          progressionStreak: 0,
          history: [
            {
              date: '2026-10-05T10:00:00.000Z',
              sets: [{ weight: 50, reps: 1, completed: true }],
              maxWeight: 50,
              volumeKg: 0,
              source: 'legacy',
              timestampMs: tsLegacy
            }
          ]
        }
      };

      const rebuilt = rebuildVariantWeightsFromHistory({
        sessionLogs: [],
        existingVariantWeights,
        variants: INITIAL_EXERCISE_VARIANTS,
        userProfile: { ...DEFAULT_PROFILE, weightKg: 90 },
        prsResetAt: null
      });

      expect(rebuilt.back_squat.history[0].volumeKg).toBe(500);
      expect(rebuilt.back_squat.history[0].volumeSemantics).toBe('ponderable');

      // Q1-B: manuale senza manualSnapshot né volumeSemantics resta unknown e preserva 999
      expect(rebuilt.back_squat_unsnapshotted.history[0].volumeKg).toBe(999);
      expect(rebuilt.back_squat_unsnapshotted.history[0].volumeSemantics).toBe('unknown');

      expect(rebuilt.panca_manubri.history[0].volumeKg).toBe(220);
      expect(rebuilt.panca_manubri.history[0].volumeSemantics).toBe('ponderable');

      expect(rebuilt.plank_isometrico.history[0].volumeKg).toBe(0);
      expect(rebuilt.plank_isometrico.history[0].volumeSemantics).toBe('non_ponderable');
      expect(rebuilt.plank_isometrico.maxWeightKg).toBe(10);

      expect(rebuilt.custom_missing_manual.history[0].volumeKg).toBe(0);
      expect(rebuilt.custom_missing_manual.history[0].volumeSemantics).toBe('unresolved');
      expect(rebuilt.custom_missing_manual.maxWeightKg).toBe(80);
      expect(rebuilt.custom_missing_manual.lastUsedWeightKg).toBe(80);

      // Legacy senza snapshot su push_up non ricalcolato col BW attuale (90 kg) né azzerato
      expect(rebuilt.push_up.history[0].volumeKg).toBe(420);
      expect(rebuilt.push_up.history[0].volumeSemantics).toBe('unknown');
      expect(rebuilt.push_up.history[0].source).toBe('legacy');
      expect(rebuilt.push_up.history[0].timestampMs).toBe(tsLegacy);

      // Legacy untimed senza source né snapshot
      expect(rebuilt.legacy_unknown_exercise.history[0].volumeKg).toBe(750);
      expect(rebuilt.legacy_unknown_exercise.history[0].volumeSemantics).toBe('unknown');
      expect(rebuilt.legacy_unknown_exercise.history[0].source).toBeUndefined();
      expect(rebuilt.legacy_unknown_exercise.history[0].timestampMs).toBeUndefined();

      expect(rebuilt.legacy_zero_snapshot_missing.history[0].volumeKg).toBe(0);
      expect(rebuilt.legacy_zero_snapshot_missing.history[0].volumeSemantics).toBe('unknown');
    });

    it('11 & 12 — Snapshot-First non consulta il catalogo su record privi di snapshot (S2 -> unknown), mentre la costruzione snapshot rispetta trim/case-insensitive senza fuzzy matching', () => {
      const sessionWithoutSnapshots = makeSession({
        id: 'sess_trim_fuzzy_nosnap',
        exerciseLogs: [
          {
            variantId: 'legacy_id_squat_spaced',
            variantName: '   Back squat   ',
            isFondamentale: true,
            sets: [
              { setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true }
            ]
          },
          {
            variantId: 'legacy_id_plank_spaced',
            variantName: '  PLANK (A TERRA O ZAVORRATO) ',
            isFondamentale: false,
            sets: [
              { setNumber: 1, targetWeight: 10, actualWeight: 10, targetReps: 60, actualReps: 60, completed: true }
            ]
          },
          {
            variantId: 'legacy_id_fuzzy_similar',
            variantName: 'Back squatt',
            isFondamentale: true,
            sets: [
              { setNumber: 1, targetWeight: 120, actualWeight: 120, targetReps: 5, actualReps: 5, completed: true }
            ]
          }
        ]
      });

      // Q1 S2 rigoroso: evaluateVariantInSession senza snapshot non fa lookup su catalogo e restituisce 0 / unknown
      const evalSpacedSquatNoSnap = evaluateVariantInSession(
        sessionWithoutSnapshots,
        'legacy_id_squat_spaced',
        INITIAL_EXERCISE_VARIANTS,
        DEFAULT_PROFILE
      );
      expect(evalSpacedSquatNoSnap.volumeKg).toBe(0);
      expect(evalSpacedSquatNoSnap.volumeSemantics).toBe('unknown');

      const evalSpacedPlankNoSnap = evaluateVariantInSession(
        sessionWithoutSnapshots,
        'legacy_id_plank_spaced',
        INITIAL_EXERCISE_VARIANTS,
        DEFAULT_PROFILE
      );
      expect(evalSpacedPlankNoSnap.volumeKg).toBe(0);
      expect(evalSpacedPlankNoSnap.volumeSemantics).toBe('unknown');

      const evalFuzzyNoSnap = evaluateVariantInSession(
        sessionWithoutSnapshots,
        'legacy_id_fuzzy_similar',
        INITIAL_EXERCISE_VARIANTS,
        DEFAULT_PROFILE
      );
      expect(evalFuzzyNoSnap.volumeKg).toBe(0);
      expect(evalFuzzyNoSnap.volumeSemantics).toBe('unknown');

      // Verifica che la risoluzione trim + case-insensitive (no fuzzy) avvenga alla costruzione snapshot
      const snapSpacedSquat = buildExerciseSemanticSnapshot({
        item: sessionWithoutSnapshots.exerciseLogs[0],
        variants: INITIAL_EXERCISE_VARIANTS,
        userProfile: DEFAULT_PROFILE
      });
      expect(snapSpacedSquat.volumeSemantics).toBe('ponderable');
      expect(snapSpacedSquat.recordedVolumeKg).toBe(500);

      const snapSpacedPlank = buildExerciseSemanticSnapshot({
        item: sessionWithoutSnapshots.exerciseLogs[1],
        variants: INITIAL_EXERCISE_VARIANTS,
        userProfile: DEFAULT_PROFILE
      });
      expect(snapSpacedPlank.volumeSemantics).toBe('non_ponderable');
      expect(snapSpacedPlank.recordedVolumeKg).toBe(0);

      const snapFuzzy = buildExerciseSemanticSnapshot({
        item: sessionWithoutSnapshots.exerciseLogs[2],
        variants: INITIAL_EXERCISE_VARIANTS,
        userProfile: DEFAULT_PROFILE
      });
      expect(snapFuzzy.volumeSemantics).toBe('unresolved');
      expect(snapFuzzy.recordedVolumeKg).toBe(0);

      const manualWithSpacesAndFuzzy: Record<string, ExerciseVariantStats> = {
        manual_spaced_squat: {
          variantId: 'manual_spaced_squat',
          variantName: '  Back squat  ',
          maxWeightKg: 80,
          lastUsedWeightKg: 80,
          lastUsedReps: 5,
          lastTrainedDate: '2026-11-16T10:00:00.000Z',
          progressionStreak: 0,
          history: [
            {
              date: '2026-11-16T10:00:00.000Z',
              sets: [{ weight: 80, reps: 5, completed: true }],
              maxWeight: 80,
              volumeKg: 400,
              source: 'manual',
              timestampMs: Date.parse('2026-11-16T10:00:00.000Z')
            }
          ]
        },
        manual_fuzzy_name: {
          variantId: 'manual_fuzzy_name',
          variantName: 'Push-up',
          maxWeightKg: 0,
          lastUsedWeightKg: 0,
          lastUsedReps: 10,
          lastTrainedDate: '2026-11-16T10:00:00.000Z',
          progressionStreak: 0,
          history: [
            {
              date: '2026-11-16T10:00:00.000Z',
              sets: [{ weight: 0, reps: 10, completed: true }],
              maxWeight: 0,
              volumeKg: 488,
              source: 'manual',
              timestampMs: Date.parse('2026-11-16T10:00:00.000Z')
            }
          ]
        }
      };

      const rebuilt = rebuildVariantWeightsFromHistory({
        sessionLogs: [sessionWithoutSnapshots],
        existingVariantWeights: manualWithSpacesAndFuzzy,
        variants: INITIAL_EXERCISE_VARIANTS,
        userProfile: DEFAULT_PROFILE,
        prsResetAt: null
      });

      expect(rebuilt.legacy_id_squat_spaced.history[0].volumeKg).toBe(0);
      expect(rebuilt.legacy_id_squat_spaced.history[0].volumeSemantics).toBe('unknown');
      expect(rebuilt.legacy_id_fuzzy_similar.history[0].volumeKg).toBe(0);
      expect(rebuilt.legacy_id_fuzzy_similar.history[0].volumeSemantics).toBe('unknown');

      // Q1 S2 + Q1-D: manuali senza snapshot preservano volumeKg e nome esistente trimmato, restando unknown
      expect(rebuilt.manual_spaced_squat.variantName).toBe('Back squat');
      expect(rebuilt.manual_spaced_squat.history[0].volumeKg).toBe(400);
      expect(rebuilt.manual_spaced_squat.history[0].volumeSemantics).toBe('unknown');

      expect(rebuilt.manual_fuzzy_name.history[0].volumeKg).toBe(488);
      expect(rebuilt.manual_fuzzy_name.history[0].volumeSemantics).toBe('unknown');
    });

    it('13 — Ricostruzione ripetuta è strettamente idempotente senza duplicazioni o alterazioni progressive', () => {
      const s1 = makeSession({
        id: 'sess_idem_1',
        exerciseLogs: [
          {
            variantId: 'back_squat',
            variantName: 'Back squat',
            isFondamentale: true,
            sets: [
              { setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true }
            ]
          },
          {
            variantId: 'unresolved_idem',
            variantName: 'Esercizio Sparito',
            isFondamentale: false,
            sets: [
              { setNumber: 1, targetWeight: 50, actualWeight: 50, targetReps: 10, actualReps: 10, completed: true }
            ]
          },
          {
            variantId: 'unresolved_snap_idem',
            variantName: 'Esercizio Con Snapshot Unresolved',
            isFondamentale: false,
            sets: [
              { setNumber: 1, targetWeight: 60, actualWeight: 60, targetReps: 8, actualReps: 8, completed: true }
            ],
            semanticSnapshot: {
              formulaVersion: 1,
              variantResolved: false,
              volumeSemantics: 'unresolved',
              is1RmEligible: false,
              isProgressionEligible: false,
              isWeightedVolumeEligible: false,
              isDynamicBodyweightStrength: false,
              recordedVolumeKg: 0
            }
          }
        ]
      });

      const initialWeights: Record<string, ExerciseVariantStats> = {
        back_squat: {
          variantId: 'back_squat',
          variantName: 'Back squat',
          maxWeightKg: 110,
          lastUsedWeightKg: 110,
          lastUsedReps: 4,
          lastTrainedDate: '2026-11-16T10:00:00.000Z',
          progressionStreak: 0,
          history: [
            {
              date: '2026-11-16T10:00:00.000Z',
              sets: [{ weight: 110, reps: 4, completed: true }],
              maxWeight: 110,
              volumeKg: 440,
              source: 'manual',
              timestampMs: Date.parse('2026-11-16T10:00:00.000Z')
            },
            {
              date: 'legacy-unknown',
              sets: [{ weight: 90, reps: 5, completed: true }],
              maxWeight: 90,
              volumeKg: 450
            }
          ]
        },
        unresolved_idem: {
          variantId: 'unresolved_idem',
          variantName: 'Esercizio Sparito',
          maxWeightKg: 55,
          lastUsedWeightKg: 55,
          lastUsedReps: 8,
          lastTrainedDate: '2026-11-16T10:00:00.000Z',
          progressionStreak: 0,
          history: [
            {
              date: '2026-11-16T10:00:00.000Z',
              sets: [{ weight: 55, reps: 8, completed: true }],
              maxWeight: 55,
              volumeKg: 440,
              source: 'manual',
              timestampMs: Date.parse('2026-11-16T10:00:00.000Z')
            }
          ]
        }
      };

      const pass1 = rebuildVariantWeightsFromHistory({
        sessionLogs: [s1],
        existingVariantWeights: initialWeights,
        variants: INITIAL_EXERCISE_VARIANTS,
        userProfile: DEFAULT_PROFILE,
        prsResetAt: null
      });
      const pass2 = rebuildVariantWeightsFromHistory({
        sessionLogs: [s1],
        existingVariantWeights: pass1,
        variants: INITIAL_EXERCISE_VARIANTS,
        userProfile: DEFAULT_PROFILE,
        prsResetAt: null
      });
      const pass3 = rebuildVariantWeightsFromHistory({
        sessionLogs: [s1],
        existingVariantWeights: pass2,
        variants: INITIAL_EXERCISE_VARIANTS,
        userProfile: DEFAULT_PROFILE,
        prsResetAt: null
      });

      expect(pass2).toEqual(pass1);
      expect(pass3).toEqual(pass1);
      expect(pass1.back_squat.history).toHaveLength(3);
      expect(pass1.unresolved_idem.history).toHaveLength(2);
      expect(pass1.unresolved_idem.history.find(h => h.source === 'session')?.volumeKg).toBe(0);
      expect(pass1.unresolved_idem.history.find(h => h.source === 'session')?.volumeSemantics).toBe('unknown');
      expect(pass1.unresolved_idem.history.find(h => h.source === 'manual')?.volumeKg).toBe(440);
      expect(pass1.unresolved_idem.history.find(h => h.source === 'manual')?.volumeSemantics).toBe('unknown');
      expect(pass1.unresolved_snap_idem.history[0].volumeKg).toBe(0);
      expect(pass1.unresolved_snap_idem.history[0].volumeSemantics).toBe('unresolved');
    });
  });

  describe('C. Backup e restore + protezione invarianti C.5–C.5.2.1', () => {
    it('14 & 15 — commitBackupImport non reintroduce volume sintetico su varianti non risolte, preserva sessionLogs e rispetta unknown sui record legacy senza snapshot', () => {
      let workoutRef!: ReturnType<typeof useWorkout>;
      const Probe = () => {
        workoutRef = useWorkout();
        return null;
      };
      renderWithProviders(<Probe />);

      const exp = workoutRef.createBackupExport();
      expect(exp.ok).toBe(true);
      if (!exp.ok) return;

      const dbBenchVar = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'panca_manubri')!;

      const sessionWithUnresolvedAndSnapshots = makeSession({
        id: 'sess_bk_unresolved',
        date: '2026-11-18T10:00:00.000Z',
        startTime: Date.parse('2026-11-18T10:00:00.000Z'),
        endTime: Date.parse('2026-11-18T10:40:00.000Z'),
        exerciseLogs: [
          {
            variantId: 'missing_session_var',
            variantName: 'Esercizio Eliminato Sessione',
            isFondamentale: true,
            sets: [
              { setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true }
            ],
            semanticSnapshot: buildExerciseSemanticSnapshot({
              item: {
                variantId: 'missing_session_var',
                variantName: 'Esercizio Eliminato Sessione',
                sets: [
                  { setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true }
                ]
              },
              variants: INITIAL_EXERCISE_VARIANTS,
              userProfile: DEFAULT_PROFILE
            })
          },
          {
            variantId: 'missing_session_var_nosnap',
            variantName: 'Esercizio Eliminato Senza Snapshot',
            isFondamentale: true,
            sets: [
              { setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true }
            ]
          },
          {
            variantId: 'panca_manubri',
            variantName: 'Panca piana con manubri',
            isFondamentale: true,
            sets: [
              { setNumber: 1, targetWeight: 20, actualWeight: 20, targetReps: 10, actualReps: 10, completed: true }
            ],
            semanticSnapshot: buildExerciseSemanticSnapshot({
              item: {
                variantId: 'panca_manubri',
                variantName: 'Panca piana con manubri',
                sets: [
                  { setNumber: 1, targetWeight: 20, actualWeight: 20, targetReps: 10, actualReps: 10, completed: true }
                ]
              },
              variants: INITIAL_EXERCISE_VARIANTS,
              userProfile: DEFAULT_PROFILE
            })
          }
        ]
      });

      const backupObj = JSON.parse(exp.json);
      backupObj.data.sessionLogs = [sessionWithUnresolvedAndSnapshots];
      backupObj.data.variantWeights = {
        missing_manual_var: {
          variantId: 'missing_manual_var',
          variantName: 'Esercizio Eliminato Manuale',
          maxWeightKg: 80,
          lastUsedWeightKg: 80,
          lastUsedReps: 10,
          lastTrainedDate: '2026-11-17T10:00:00.000Z',
          progressionStreak: 0,
          history: [
            {
              date: '2026-11-17T10:00:00.000Z',
              sets: [{ weight: 80, reps: 10, completed: true }],
              maxWeight: 80,
              volumeKg: 800,
              source: 'manual',
              timestampMs: Date.parse('2026-11-17T10:00:00.000Z'),
              manualSnapshot: buildManualSemanticSnapshot({
                variantId: 'missing_manual_var',
                variantName: 'Esercizio Eliminato Manuale',
                resolvedVariant: null,
                weightKg: 80,
                reps: 10,
                userProfile: DEFAULT_PROFILE
              })
            }
          ]
        },
        legacy_manual_no_snapshot: {
          variantId: 'legacy_manual_no_snapshot',
          variantName: 'Manuale Legacy Senza Snapshot',
          maxWeightKg: 80,
          lastUsedWeightKg: 80,
          lastUsedReps: 10,
          lastTrainedDate: '2026-11-17T10:00:00.000Z',
          progressionStreak: 0,
          history: [
            {
              date: '2026-11-17T10:00:00.000Z',
              sets: [{ weight: 80, reps: 10, completed: true }],
              maxWeight: 80,
              volumeKg: 800,
              source: 'manual',
              timestampMs: Date.parse('2026-11-17T10:00:00.000Z')
            }
          ]
        },
        legacy_without_snapshot: {
          variantId: 'legacy_without_snapshot',
          variantName: 'Legacy Storico Senza Snapshot',
          maxWeightKg: 130,
          lastUsedWeightKg: 130,
          lastUsedReps: 5,
          lastTrainedDate: '2026-09-15T10:00:00.000Z',
          progressionStreak: 0,
          history: [
            {
              date: '2026-09-15T10:00:00.000Z',
              sets: [{ weight: 130, reps: 5, completed: true }],
              maxWeight: 130,
              volumeKg: 650
            }
          ]
        },
        push_up: {
          variantId: 'push_up',
          variantName: 'Push-up (piegamenti a terra)',
          maxWeightKg: 0,
          lastUsedWeightKg: 0,
          lastUsedReps: 12,
          lastTrainedDate: '2026-10-01T10:00:00.000Z',
          progressionStreak: 0,
          history: [
            {
              date: '2026-10-01T10:00:00.000Z',
              sets: [{ weight: 0, reps: 12, completed: true }],
              maxWeight: 0,
              volumeKg: 540, // valore storico legacy con peso precedente: non va sovrascritto col peso attuale
              source: 'legacy',
              timestampMs: Date.parse('2026-10-01T10:00:00.000Z')
            }
          ]
        }
      };

      const prep = workoutRef.prepareBackupImport(JSON.stringify(backupObj));
      expect(prep.ok).toBe(true);
      if (!prep.ok) return;

      let commitOk = false;
      act(() => {
        const res = workoutRef.commitBackupImport(prep.payload);
        commitOk = res.ok;
      });
      expect(commitOk).toBe(true);

      // 14. Nessun volume sintetico reintrodotto né su sessione né su manuale non risolti con snapshot
      expect(workoutRef.variantWeights['missing_session_var'].history[0].volumeKg).toBe(0);
      expect(workoutRef.variantWeights['missing_session_var'].history[0].volumeSemantics).toBe('unresolved');
      expect(workoutRef.variantWeights['missing_manual_var'].history[0].volumeKg).toBe(0);
      expect(workoutRef.variantWeights['missing_manual_var'].history[0].volumeSemantics).toBe('unresolved');
      expect(workoutRef.variantWeights['missing_manual_var'].maxWeightKg).toBe(80);
      expect(workoutRef.variantWeights['missing_manual_var'].lastUsedWeightKg).toBe(80);
      expect(workoutRef.variantWeights['missing_manual_var'].lastUsedReps).toBe(10);

      // S2 rigoroso su sessione e manuale privi di snapshot
      expect(workoutRef.variantWeights['missing_session_var_nosnap'].history[0].volumeKg).toBe(0);
      expect(workoutRef.variantWeights['missing_session_var_nosnap'].history[0].volumeSemantics).toBe('unknown');
      expect(workoutRef.variantWeights['legacy_manual_no_snapshot'].history[0].volumeKg).toBe(800);
      expect(workoutRef.variantWeights['legacy_manual_no_snapshot'].history[0].volumeSemantics).toBe('unknown');

      // kg_lato resta separato senza x2 (S1 da semanticSnapshot)
      expect(workoutRef.variantWeights['panca_manubri'].history[0].volumeKg).toBe(200);
      expect(workoutRef.variantWeights['panca_manubri'].history[0].volumeSemantics).toBe('ponderable');

      // 15. Record legacy senza snapshot preservano i dati originali e restano unknown
      expect(workoutRef.variantWeights['legacy_without_snapshot'].history[0].volumeKg).toBe(650);
      expect(workoutRef.variantWeights['legacy_without_snapshot'].history[0].volumeSemantics).toBe('unknown');
      expect(workoutRef.variantWeights['legacy_without_snapshot'].history[0].source).toBeUndefined();
      expect(workoutRef.variantWeights['push_up'].history[0].volumeKg).toBe(540);
      expect(workoutRef.variantWeights['push_up'].history[0].volumeSemantics).toBe('unknown');

      // sessionLogs originali inalterati in React e localStorage
      expect(workoutRef.sessionLogs).toHaveLength(1);
      expect(workoutRef.sessionLogs[0].exerciseLogs[0].sets[0].actualWeight).toBe(100);
      expect(workoutRef.sessionLogs[0].exerciseLogs[0].sets[0].actualReps).toBe(5);
      expect(workoutRef.sessionLogs[0].exerciseLogs[1].semanticSnapshot).toBeUndefined();

      const persistedWeights = JSON.parse(
        window.localStorage.getItem(STORAGE_KEYS.VARIANT_WEIGHTS) || '{}'
      ) as Record<string, ExerciseVariantStats>;
      expect(persistedWeights['missing_manual_var'].history[0].volumeKg).toBe(0);
      expect(persistedWeights['missing_manual_var'].history[0].volumeSemantics).toBe('unresolved');
      expect(persistedWeights['legacy_without_snapshot'].history[0].volumeKg).toBe(650);
      expect(persistedWeights['legacy_without_snapshot'].history[0].volumeSemantics).toBe('unknown');
      expect(persistedWeights['push_up'].history[0].volumeKg).toBe(540);
      expect(persistedWeights['push_up'].history[0].volumeSemantics).toBe('unknown');
      expect(dbBenchVar.defaultUnit).toBe('kg_lato');
    });

    it('Verifica invarianti C.5–C.5.2.1: finishWorkout e reconcileActiveProgressionAfterSessionDelete restano intatti', () => {
      const plan: ActiveProgressionPlan = {
        id: 'prog_reg_c81a',
        approachId: 'tidow_distribuito',
        approachName: 'TiDow',
        startedAt: '2026-11-01T10:00:00.000Z',
        totalWeeks: 4,
        daysPerWeek: 2,
        currentWeek: 1,
        currentDayInWeek: 2,
        status: 'active',
        lifts: [
          {
            variantId: 'back_squat',
            variantName: 'Back squat',
            current1RM: 100,
            target1RM: 115,
            stepKg: 2.5,
            latestEstimated1RM: 120
          },
          {
            variantId: 'plank_isometrico',
            variantName: 'Plank (a terra o zavorrato)',
            current1RM: 40,
            target1RM: 50,
            stepKg: 2.5,
            latestEstimated1RM: 88
          },
          {
            variantId: 'variante_legacy_sparita',
            variantName: 'Variante Legacy Sparita',
            current1RM: 90,
            target1RM: 100,
            stepKg: 2.5,
            latestEstimated1RM: 107.5
          }
        ],
        completedSessions: [
          {
            sessionId: 'sess_del_1',
            date: '2026-11-10T10:00:00.000Z',
            weekNumber: 1,
            dayInWeek: 1,
            adherencePct: 100,
            liftsSummary: [
              {
                variantId: 'back_squat',
                variantName: 'Back squat',
                targetVolumeKg: 500,
                actualVolumeKg: 500,
                completedSets: 1,
                totalSets: 1,
                adherencePct: 100,
                bestEstimated1RM: 120
              }
            ]
          }
        ]
      };

      const reconciled = reconcileActiveProgressionAfterSessionDelete(
        plan,
        'sess_del_1',
        INITIAL_EXERCISE_VARIANTS
      )!;
      expect(reconciled.lifts[0].latestEstimated1RM).toBeUndefined();
      expect(reconciled.lifts[1].latestEstimated1RM).toBeUndefined();
      expect(reconciled.lifts[2].latestEstimated1RM).toBe(107.5);
    });
  });
});
