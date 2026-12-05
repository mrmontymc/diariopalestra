// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { ThemeProvider } from '../context/ThemeContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { HeartRateProvider } from '../context/HeartRateContext';
import {
  BACKUP_SCHEMA_VERSION,
  createBackupExport,
  validateAndParseBackup
} from '../utils/backupService';
import { getEffectiveSetVolumeKg } from '../utils/bodyweight';
import { STORAGE_KEYS } from '../utils/storagePersistence';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { DEFAULT_WEEKLY_ROUTINES } from '../data/defaultProgram';
import type {
  CardioUserProfile,
  ExerciseLogItem,
  ExerciseSemanticSnapshot,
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
    id: 'sess_a21_base',
    routineId: 'r_a21',
    routineTitle: 'Test Session A21',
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

function startActiveSessionWithLogs(
  workout: ReturnType<typeof useWorkout>,
  exerciseLogs: ExerciseLogItem[],
  startTimeMs = Date.parse('2026-11-20T11:30:00.000Z')
) {
  workout.startWorkout('routine_lun_seduta_a');
  workout.updateActiveSession(prev => ({
    ...prev,
    id: `sess_${startTimeMs}`,
    startTime: startTimeMs,
    date: new Date(startTimeMs).toISOString(),
    exerciseLogs
  }));
}

describe('FASE C.8.1-A2.1 — Modello dati, snapshot storico e fix R-02', () => {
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

  it('1, 2, 3, 4, 5 — Genera semanticSnapshot accurati su finishWorkout per bilaterale kg, kg_lato, BW dinamico, non ponderabili e unresolved', () => {
    let workoutRef!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      workoutRef = useWorkout();
      return null;
    };
    renderWithProviders(<Probe />);

    act(() => {
      workoutRef.updateUserProfile({
        gender: 'uomo',
        weightKg: 82,
        heightCm: 184,
        age: 31
      });
    });

    const pullupsVariant = workoutRef.variants.find(v => v.id === 'trazioni_sbarra')!;
    expect(pullupsVariant).toBeDefined();
    const expectedPullupsVol =
      getEffectiveSetVolumeKg(
        pullupsVariant,
        10,
        8,
        { gender: 'uomo', weightKg: 82, heightCm: 184, age: 31 },
        pullupsVariant
      ) +
      getEffectiveSetVolumeKg(
        pullupsVariant,
        10,
        6,
        { gender: 'uomo', weightKg: 82, heightCm: 184, age: 31 },
        pullupsVariant
      );

    act(() => {
      startActiveSessionWithLogs(workoutRef, [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: [
            { setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true },
            { setNumber: 2, targetWeight: 100, actualWeight: 105, targetReps: 5, actualReps: 5, completed: true }
          ]
        },
        {
          variantId: 'panca_manubri',
          variantName: 'Panca piana con manubri',
          isFondamentale: false,
          sets: [
            { setNumber: 1, targetWeight: 24, actualWeight: 24, targetReps: 8, actualReps: 8, completed: true }
          ]
        },
        {
          variantId: 'trazioni_sbarra',
          variantName: 'Trazioni alla sbarra',
          isFondamentale: false,
          sets: [
            { setNumber: 1, targetWeight: 10, actualWeight: 10, targetReps: 8, actualReps: 8, completed: true },
            { setNumber: 2, targetWeight: 10, actualWeight: 10, targetReps: 8, actualReps: 6, completed: true }
          ]
        },
        {
          variantId: 'plank_isometrico',
          variantName: 'Plank Isometrico',
          isFondamentale: false,
          sets: [
            { setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 60, actualReps: 60, completed: true }
          ]
        },
        {
          variantId: 'farmer_walk',
          variantName: 'Farmer walk manubri',
          isFondamentale: false,
          sets: [
            { setNumber: 1, targetWeight: 28, actualWeight: 28, targetReps: 40, actualReps: 40, completed: true }
          ]
        },
        {
          variantId: 'vogatore_metcon',
          variantName: 'Vogatore (Metri)',
          isFondamentale: false,
          sets: [
            { setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 500, actualReps: 500, completed: true }
          ]
        },
        {
          variantId: 'wall_ball',
          variantName: 'Wall Ball',
          isFondamentale: false,
          sets: [
            { setNumber: 1, targetWeight: 9, actualWeight: 9, targetReps: 15, actualReps: 15, completed: true }
          ]
        },
        {
          variantId: 'variante_rimossa_legacy',
          variantName: 'Squat Sparito Custom',
          isFondamentale: false,
          sets: [
            { setNumber: 1, targetWeight: 80, actualWeight: 80, targetReps: 8, actualReps: 8, completed: true }
          ]
        }
      ]);
    });

    // Prima di finishWorkout non deve esistere semanticSnapshot su activeSession
    expect(workoutRef.activeSession?.exerciseLogs.every(l => l.semanticSnapshot === undefined)).toBe(true);

    act(() => {
      workoutRef.finishWorkout();
    });

    const saved = workoutRef.sessionLogs[0];
    expect(saved).toBeDefined();

    // 1. Bilaterale kg
    const squatSnap = saved.exerciseLogs[0].semanticSnapshot;
    expect(squatSnap).toEqual({
      formulaVersion: 1,
      variantResolved: true,
      resolvedVariantId: 'back_squat',
      volumeSemantics: 'ponderable',
      metricKind: 'weighted_bilateral',
      defaultUnit: 'kg',
      category: 'fondamentale',
      equipment: 'bilanciere',
      parentPattern: 'squat',
      is1RmEligible: true,
      isProgressionEligible: true,
      isWeightedVolumeEligible: true,
      isDynamicBodyweightStrength: false,
      recordedVolumeKg: 1025
    });

    // 2. Unilaterale kg_lato (non moltiplicato x2)
    const dbBenchSnap = saved.exerciseLogs[1].semanticSnapshot;
    expect(dbBenchSnap).toMatchObject({
      formulaVersion: 1,
      variantResolved: true,
      resolvedVariantId: 'panca_manubri',
      volumeSemantics: 'ponderable',
      metricKind: 'weighted_per_side',
      defaultUnit: 'kg_lato',
      isWeightedVolumeEligible: true,
      isDynamicBodyweightStrength: false,
      recordedVolumeKg: 192
    });
    if (dbBenchSnap?.variantResolved) {
      expect(dbBenchSnap.bodyweightKgUsed).toBeUndefined();
      expect(dbBenchSnap.heightCmUsed).toBeUndefined();
    }

    // 3. Bodyweight forza dinamica -> biometrici usati registrati
    const pullupsSnap = saved.exerciseLogs[2].semanticSnapshot;
    expect(pullupsSnap).toMatchObject({
      formulaVersion: 1,
      variantResolved: true,
      resolvedVariantId: 'trazioni_sbarra',
      volumeSemantics: 'ponderable',
      metricKind: 'bodyweight_dynamic_strength',
      defaultUnit: pullupsVariant.defaultUnit,
      is1RmEligible: true,
      isProgressionEligible: false,
      isWeightedVolumeEligible: true,
      isDynamicBodyweightStrength: true,
      bodyweightKgUsed: 82,
      heightCmUsed: 184,
      recordedVolumeKg: expectedPullupsVol
    });

    // 4. Non ponderabili: isometric, carry, cardio, med_ball_reps
    const plankSnap = saved.exerciseLogs[3].semanticSnapshot;
    const carrySnap = saved.exerciseLogs[4].semanticSnapshot;
    const cardioSnap = saved.exerciseLogs[5].semanticSnapshot;
    const wallBallSnap = saved.exerciseLogs[6].semanticSnapshot;

    expect(plankSnap).toMatchObject({
      variantResolved: true,
      volumeSemantics: 'non_ponderable',
      metricKind: 'isometric',
      isWeightedVolumeEligible: false,
      is1RmEligible: false,
      isProgressionEligible: false,
      isDynamicBodyweightStrength: false,
      recordedVolumeKg: 0
    });
    expect(carrySnap).toMatchObject({
      variantResolved: true,
      volumeSemantics: 'non_ponderable',
      metricKind: 'carry',
      recordedVolumeKg: 0
    });
    expect(cardioSnap).toMatchObject({
      variantResolved: true,
      volumeSemantics: 'non_ponderable',
      metricKind: 'cardio',
      recordedVolumeKg: 0
    });
    expect(wallBallSnap).toMatchObject({
      variantResolved: true,
      volumeSemantics: 'non_ponderable',
      metricKind: 'med_ball_reps',
      recordedVolumeKg: 0
    });

    // 5. Unresolved: nessun metadato inventato e tutti i flag false
    const unresolvedSnap = saved.exerciseLogs[7].semanticSnapshot;
    expect(unresolvedSnap).toEqual({
      formulaVersion: 1,
      variantResolved: false,
      volumeSemantics: 'unresolved',
      is1RmEligible: false,
      isProgressionEligible: false,
      isWeightedVolumeEligible: false,
      isDynamicBodyweightStrength: false,
      recordedVolumeKg: 0
    });
  });

  it('6, 7, 8 — Gestisce serie incomplete/0 reps, swap variante in corso di seduta, progressione guidata e preserva campi esistenti', () => {
    let workoutRef!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      workoutRef = useWorkout();
      return null;
    };
    renderWithProviders(<Probe />);

    // 6. Mix serie completate e non completate + BW con 0 reps
    act(() => {
      startActiveSessionWithLogs(workoutRef, [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: [
            { setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true },
            { setNumber: 2, targetWeight: 120, actualWeight: 120, targetReps: 5, actualReps: 5, completed: false }
          ]
        },
        {
          variantId: 'trazioni_sbarra',
          variantName: 'Trazioni alla sbarra',
          isFondamentale: false,
          sets: [
            { setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 8, actualReps: 0, completed: true }
          ]
        }
      ]);
    });

    act(() => {
      workoutRef.finishWorkout();
    });

    const partialSession = workoutRef.sessionLogs[0];
    expect(partialSession.exerciseLogs[0].semanticSnapshot?.recordedVolumeKg).toBe(500);
    // Serie con 0 reps -> biomeccanica non valutata -> volume 0 e biometrici omessi
    const zeroRepsBwSnap = partialSession.exerciseLogs[1].semanticSnapshot;
    expect(zeroRepsBwSnap?.recordedVolumeKg).toBe(0);
    if (zeroRepsBwSnap?.variantResolved) {
      expect(zeroRepsBwSnap.bodyweightKgUsed).toBeUndefined();
      expect(zeroRepsBwSnap.heightCmUsed).toBeUndefined();
    }

    // 7. Swap variante durante seduta attiva: snapshot calcolato sulla variante finale dopo lo swap
    act(() => {
      workoutRef.startWorkout('routine_lun_seduta_a');
    });
    const originalFirstId = workoutRef.activeSession!.exerciseLogs[0].variantId;
    act(() => {
      workoutRef.updateActiveSession(prev => ({
        ...prev,
        exerciseLogs: prev.exerciseLogs.map((log, idx) =>
          idx === 0
            ? {
                ...log,
                variantId: 'front_squat',
                variantName: 'Front squat',
                sets: log.sets.map((s, sIdx) => (sIdx === 0 ? { ...s, completed: true } : s))
              }
            : log
        )
      }));
    });
    // Nessuno snapshot intermedio prima di finishWorkout
    expect(workoutRef.activeSession!.exerciseLogs[0].variantId).toBe('front_squat');
    expect(workoutRef.activeSession!.exerciseLogs[0].variantId).not.toBe(originalFirstId);
    expect(workoutRef.activeSession!.exerciseLogs[0].semanticSnapshot).toBeUndefined();

    act(() => {
      workoutRef.finishWorkout();
    });
    const swappedSession = workoutRef.sessionLogs[0];
    expect(swappedSession.exerciseLogs[0].variantId).toBe('front_squat');
    expect(swappedSession.exerciseLogs[0].semanticSnapshot).toMatchObject({
      variantResolved: true,
      resolvedVariantId: 'front_squat',
      volumeSemantics: 'ponderable',
      metricKind: 'weighted_bilateral'
    });

    // 8. Sessione di progressione guidata: semanticSnapshot presente senza alterare liftsSummary/1RM
    act(() => {
      workoutRef.startProgressionPlan({
        approachId: 'lineare_forza',
        daysPerWeek: 2,
        lifts: [
          {
            variantId: 'back_squat',
            variantName: 'Back squat',
            current1RM: 120,
            target1RM: 135,
            stepKg: 2.5
          }
        ]
      });
    });
    act(() => {
      workoutRef.startProgressionSession();
    });
    act(() => {
      workoutRef.updateActiveSession(prev => ({
        ...prev,
        exerciseLogs: prev.exerciseLogs.map((log, idx) =>
          idx === 0
            ? {
                ...log,
                sets: log.sets.map((s, sIdx) => (sIdx === 0 ? { ...s, completed: true } : s))
              }
            : log
        )
      }));
    });
    act(() => {
      workoutRef.finishWorkout();
    });

    const progSession = workoutRef.sessionLogs[0];
    expect(progSession.progressionMeta).toBeDefined();
    expect(progSession.exerciseLogs[0].semanticSnapshot).toMatchObject({
      variantResolved: true,
      resolvedVariantId: 'back_squat',
      volumeSemantics: 'ponderable'
    });
    expect(workoutRef.activeProgression?.completedSessions.length).toBe(1);
    expect(workoutRef.activeProgression?.completedSessions[0].liftsSummary[0].completedSets).toBe(1);
  });

  it('9, 10 — recordExerciseSetWeight crea manualSnapshot coerente (bilaterale, unilaterale, BW, non ponderabile, unresolved) e sopravvive al rebuild immediato', () => {
    let workoutRef!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      workoutRef = useWorkout();
      return null;
    };
    renderWithProviders(<Probe />);

    act(() => {
      workoutRef.updateUserProfile({
        gender: 'donna',
        weightKg: 62,
        heightCm: 168,
        age: 28
      });
    });

    act(() => {
      workoutRef.recordExerciseSetWeight('back_squat', 90, 5, '2026-11-18T10:00:00.000Z');
      workoutRef.recordExerciseSetWeight('panca_manubri', 22, 8, '2026-11-18T11:00:00.000Z');
      workoutRef.recordExerciseSetWeight('trazioni_sbarra', 5, 10, '2026-11-18T12:00:00.000Z');
      workoutRef.recordExerciseSetWeight('plank_isometrico', 0, 75, '2026-11-18T13:00:00.000Z');
      workoutRef.recordExerciseSetWeight(
        'id_non_presente',
        50,
        10,
        '2026-11-18T14:00:00.000Z',
        'Esercizio Custom Sparito'
      );
    });

    const pullupsVar = workoutRef.variants.find(v => v.id === 'trazioni_sbarra')!;
    const expectedManualBwVol = getEffectiveSetVolumeKg(
      pullupsVar,
      5,
      10,
      { gender: 'donna', weightKg: 62, heightCm: 168, age: 28 },
      pullupsVar
    );

    expect(workoutRef.variantWeights['back_squat'].history[0].manualSnapshot).toMatchObject({
      formulaVersion: 1,
      variantResolved: true,
      resolvedVariantId: 'back_squat',
      volumeSemantics: 'ponderable',
      metricKind: 'weighted_bilateral',
      recordedVolumeKg: 450
    });
    expect(workoutRef.variantWeights['panca_manubri'].history[0].manualSnapshot).toMatchObject({
      variantResolved: true,
      resolvedVariantId: 'panca_manubri',
      volumeSemantics: 'ponderable',
      metricKind: 'weighted_per_side',
      recordedVolumeKg: 176
    });
    expect(workoutRef.variantWeights['trazioni_sbarra'].history[0].manualSnapshot).toMatchObject({
      variantResolved: true,
      resolvedVariantId: 'trazioni_sbarra',
      volumeSemantics: 'ponderable',
      metricKind: 'bodyweight_dynamic_strength',
      bodyweightKgUsed: 62,
      heightCmUsed: 168,
      recordedVolumeKg: expectedManualBwVol
    });
    expect(workoutRef.variantWeights['plank_isometrico'].history[0].manualSnapshot).toMatchObject({
      variantResolved: true,
      resolvedVariantId: 'plank_isometrico',
      volumeSemantics: 'non_ponderable',
      metricKind: 'isometric',
      recordedVolumeKg: 0
    });
    expect(workoutRef.variantWeights['id_non_presente'].history[0].manualSnapshot).toEqual({
      formulaVersion: 1,
      variantResolved: false,
      volumeSemantics: 'unresolved',
      is1RmEligible: false,
      isProgressionEligible: false,
      isWeightedVolumeEligible: false,
      isDynamicBodyweightStrength: false,
      recordedVolumeKg: 0
    });
  });

  it('11, 12, 13 — Fix R-02: preserva variantName da prevEntry, usa prevEntry in resolveVariantForSemantics e normalizza whitespace', () => {
    const preseededWeights: Record<string, ExerciseVariantStats> = {
      legacy_alias_squat: {
        variantId: 'legacy_alias_squat',
        variantName: 'Back squat', // esattamente corrispondente a Back squat nel catalogo
        maxWeightKg: 100,
        lastUsedWeightKg: 100,
        lastUsedReps: 5,
        lastTrainedDate: '2026-11-10T10:00:00.000Z',
        progressionStreak: 0,
        history: [
          {
            date: '2026-11-10T10:00:00.000Z',
            sets: [{ weight: 100, reps: 5, completed: true }],
            maxWeight: 100,
            volumeKg: 500,
            volumeSemantics: 'ponderable',
            source: 'manual',
            timestampMs: Date.parse('2026-11-10T10:00:00.000Z')
          }
        ]
      },
      custom_unresolved_only: {
        variantId: 'custom_unresolved_only',
        variantName: 'Macchina Adductor Custom',
        maxWeightKg: 40,
        lastUsedWeightKg: 40,
        lastUsedReps: 12,
        lastTrainedDate: '2026-11-10T10:00:00.000Z',
        progressionStreak: 0,
        history: []
      }
    };
    window.localStorage.setItem(STORAGE_KEYS.VARIANT_WEIGHTS, JSON.stringify(preseededWeights));

    let workoutRef!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      workoutRef = useWorkout();
      return null;
    };
    renderWithProviders(<Probe />);

    // 11. Chiamata senza explicitVariantName su ID alias risolto tramite prevEntry.variantName
    act(() => {
      workoutRef.recordExerciseSetWeight('legacy_alias_squat', 110, 5, '2026-11-19T10:00:00.000Z');
    });
    const resolvedAliasStats = workoutRef.variantWeights['legacy_alias_squat'];
    expect(resolvedAliasStats.variantName).toBe('Back squat');
    expect(resolvedAliasStats.history[0].manualSnapshot).toMatchObject({
      variantResolved: true,
      resolvedVariantId: 'back_squat',
      volumeSemantics: 'ponderable',
      recordedVolumeKg: 550
    });

    // 12. explicitVariantName fatto di soli spazi ('   ') non sovrascrive variantName esistente
    act(() => {
      workoutRef.recordExerciseSetWeight('custom_unresolved_only', 45, 10, '2026-11-19T11:00:00.000Z', '   ');
    });
    const customStats = workoutRef.variantWeights['custom_unresolved_only'];
    expect(customStats.variantName).toBe('Macchina Adductor Custom');
    expect(customStats.history[0].manualSnapshot).toEqual({
      formulaVersion: 1,
      variantResolved: false,
      volumeSemantics: 'unresolved',
      is1RmEligible: false,
      isProgressionEligible: false,
      isWeightedVolumeEligible: false,
      isDynamicBodyweightStrength: false,
      recordedVolumeKg: 0
    });

    // 13. explicitVariantName con spazi ai margini viene trimmato in modo pulito
    act(() => {
      workoutRef.recordExerciseSetWeight('new_custom_id', 30, 12, '2026-11-19T12:00:00.000Z', '  Curl Custom  ');
    });
    expect(workoutRef.variantWeights['new_custom_id'].variantName).toBe('Curl Custom');
  });

  it('14, 15, 16 — Backup round-trip v1, compatibilità v0/v1 senza snapshot e rifiuto di snapshot malformati/inventati', () => {
    let workoutRef!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      workoutRef = useWorkout();
      return null;
    };
    renderWithProviders(<Probe />);

    act(() => {
      startActiveSessionWithLogs(workoutRef, [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: [
            { setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true }
          ]
        },
        {
          variantId: 'sconosciuto_1',
          variantName: 'Esercizio Sconosciuto',
          isFondamentale: false,
          sets: [
            { setNumber: 1, targetWeight: 50, actualWeight: 50, targetReps: 10, actualReps: 10, completed: true }
          ]
        }
      ]);
    });
    act(() => {
      workoutRef.finishWorkout();
      workoutRef.recordExerciseSetWeight('trazioni_sbarra', 5, 8, '2026-11-20T12:10:00.000Z');
    });

    // 14. Export v1 + parse + commitBackupImport preserva semanticSnapshot e manualSnapshot
    const exported = workoutRef.createBackupExport();
    if (!exported.ok) {
      throw new Error(`Export fallito: ${exported.error}`);
    }
    expect(exported.backup.schemaVersion).toBe(BACKUP_SCHEMA_VERSION);
    expect(BACKUP_SCHEMA_VERSION).toBe(1);

    const parsed = workoutRef.prepareBackupImport(exported.json);
    if (!parsed.ok) {
      throw new Error(`Parse fallito: ${parsed.error}`);
    }

    act(() => {
      workoutRef.resetAllPRs();
    });
    act(() => {
      const restored = workoutRef.commitBackupImport(parsed.payload);
      expect(restored.ok).toBe(true);
    });

    expect(workoutRef.sessionLogs[0].exerciseLogs[0].semanticSnapshot).toMatchObject({
      variantResolved: true,
      resolvedVariantId: 'back_squat',
      recordedVolumeKg: 500
    });
    expect(workoutRef.sessionLogs[0].exerciseLogs[1].semanticSnapshot).toMatchObject({
      variantResolved: false,
      volumeSemantics: 'unresolved',
      recordedVolumeKg: 0
    });
    expect(workoutRef.variantWeights['trazioni_sbarra'].history[0].manualSnapshot).toMatchObject({
      variantResolved: true,
      isDynamicBodyweightStrength: true,
      bodyweightKgUsed: 75,
      heightCmUsed: 175
    });

    // 15. Compatibilità retroattiva: backup v1 senza snapshot e legacy v0 senza snapshot passano validazione
    const legacyV1NoSnapshots = createBackupExport({
      routines: DEFAULT_WEEKLY_ROUTINES,
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {
        back_squat: {
          variantId: 'back_squat',
          variantName: 'Back squat',
          maxWeightKg: 100,
          lastUsedWeightKg: 100,
          lastUsedReps: 5,
          lastTrainedDate: '2026-11-01T10:00:00.000Z',
          progressionStreak: 1,
          history: [
            {
              date: '2026-11-01T10:00:00.000Z',
              sets: [{ weight: 100, reps: 5, completed: true }],
              maxWeight: 100,
              volumeKg: 500
            }
          ]
        }
      },
      sessionLogs: [
        makeSession({
          exerciseLogs: [
            {
              variantId: 'back_squat',
              variantName: 'Back squat',
              isFondamentale: true,
              sets: [
                { setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true }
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
    if (!legacyV1NoSnapshots.ok) {
      throw new Error(legacyV1NoSnapshots.error);
    }
    const parseNoSnap = validateAndParseBackup(legacyV1NoSnapshots.json, {
      userProfile: DEFAULT_PROFILE,
      uiTheme: 'dark',
      playedVolleyballFriday: false,
      prsResetAt: null
    });
    expect(parseNoSnap.ok).toBe(true);

    const legacyV0Json = JSON.stringify({
      routines: DEFAULT_WEEKLY_ROUTINES,
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: legacyV1NoSnapshots.backup.data.variantWeights,
      sessionLogs: legacyV1NoSnapshots.backup.data.sessionLogs,
      activeProgression: null,
      exportedAt: '2026-11-01T10:00:00.000Z'
    });
    const parseV0 = validateAndParseBackup(legacyV0Json, {
      userProfile: DEFAULT_PROFILE,
      uiTheme: 'dark',
      playedVolleyballFriday: false,
      prsResetAt: null
    });
    expect(parseV0.ok).toBe(true);

    // 16. Rifiuto di snapshot malformati o con metadati inventati
    const exportedJson = exported.json;
    type ExportedBackup = typeof exported.backup;
    const makeTamperedBackup = (
      mutator: (draft: ExportedBackup) => void
    ): string => {
      const clone = JSON.parse(exportedJson) as ExportedBackup;
      mutator(clone);
      return JSON.stringify(clone);
    };

    const parseTampered = (raw: string) =>
      validateAndParseBackup(raw, {
        userProfile: DEFAULT_PROFILE,
        uiTheme: 'dark',
        playedVolleyballFriday: false,
        prsResetAt: null
      });

    // 16a. Unresolved con metricKind/category/bodyweight inventato
    const badUnresolvedWithMeta = makeTamperedBackup(d => {
      (d.data.sessionLogs[0].exerciseLogs[1].semanticSnapshot as unknown as Record<string, unknown>).metricKind =
        'weighted_bilateral';
    });
    expect(parseTampered(badUnresolvedWithMeta).ok).toBe(false);

    // 16b. Unresolved con recordedVolumeKg > 0
    const badUnresolvedVolume = makeTamperedBackup(d => {
      (d.data.sessionLogs[0].exerciseLogs[1].semanticSnapshot as unknown as Record<string, unknown>).recordedVolumeKg =
        250;
    });
    expect(parseTampered(badUnresolvedVolume).ok).toBe(false);

    // 16c. formulaVersion errata
    const badFormulaVersion = makeTamperedBackup(d => {
      (d.data.sessionLogs[0].exerciseLogs[0].semanticSnapshot as unknown as Record<string, unknown>).formulaVersion =
        2;
    });
    expect(parseTampered(badFormulaVersion).ok).toBe(false);

    // 16d. volumeSemantics = 'unknown' dentro snapshot (non ammesso in ExerciseSemanticSnapshot)
    const badUnknownInSnap = makeTamperedBackup(d => {
      (d.data.sessionLogs[0].exerciseLogs[0].semanticSnapshot as unknown as Record<string, unknown>).volumeSemantics =
        'unknown';
    });
    expect(parseTampered(badUnknownInSnap).ok).toBe(false);

    // 16e. Esercizio non dynamic-BW con bodyweightKgUsed presente
    const badBioOnSquat = makeTamperedBackup(d => {
      (d.data.sessionLogs[0].exerciseLogs[0].semanticSnapshot as unknown as Record<string, unknown>).bodyweightKgUsed =
        80;
    });
    expect(parseTampered(badBioOnSquat).ok).toBe(false);

    // 16f. manualSnapshot malformato su history
    const badManualSnap = makeTamperedBackup(d => {
      (d.data.variantWeights['trazioni_sbarra'].history[0].manualSnapshot as unknown as Record<string, unknown>).metricKind =
        'invalid_kind';
    });
    expect(parseTampered(badManualSnap).ok).toBe(false);
  });

  it('17, 18 — Immutabilità storica di snapshot già acquisiti rispetto a modifiche successive di catalogo/profilo e persistenza su localStorage', () => {
    let workoutRef!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      workoutRef = useWorkout();
      return null;
    };
    renderWithProviders(<Probe />);

    act(() => {
      workoutRef.updateUserProfile({
        gender: 'uomo',
        weightKg: 78,
        heightCm: 178,
        age: 30
      });
    });

    act(() => {
      startActiveSessionWithLogs(workoutRef, [
        {
          variantId: 'trazioni_sbarra',
          variantName: 'Trazioni alla sbarra',
          isFondamentale: false,
          sets: [
            { setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 10, actualReps: 10, completed: true }
          ]
        }
      ]);
    });

    act(() => {
      workoutRef.finishWorkout();
      workoutRef.recordExerciseSetWeight('back_squat', 100, 5, '2026-11-20T12:05:00.000Z');
    });

    const initialSessionSnap: ExerciseSemanticSnapshot | undefined =
      workoutRef.sessionLogs[0].exerciseLogs[0].semanticSnapshot;
    const initialManualSnap: ExerciseSemanticSnapshot | undefined =
      workoutRef.variantWeights['back_squat'].history[0].manualSnapshot;

    expect(initialSessionSnap).toBeDefined();
    expect(initialManualSnap).toBeDefined();

    // Modifica successiva profilo utente e catalogo varianti
    const pullupsOriginal = workoutRef.variants.find(v => v.id === 'trazioni_sbarra')!;
    const squatOriginal = workoutRef.variants.find(v => v.id === 'back_squat')!;

    act(() => {
      workoutRef.updateUserProfile({
        gender: 'uomo',
        weightKg: 95,
        heightCm: 192,
        age: 30
      });
      workoutRef.updateVariant({
        ...pullupsOriginal,
        category: 'cardio',
        equipment: 'vogatore',
        defaultUnit: 'metri'
      });
      workoutRef.updateVariant({
        ...squatOriginal,
        defaultUnit: 'kg_lato'
      });
    });

    // 17. Gli snapshot già salvati in sessionLogs e variantWeights NON vengono alterati retroattivamente
    expect(workoutRef.sessionLogs[0].exerciseLogs[0].semanticSnapshot).toEqual(initialSessionSnap);
    expect(workoutRef.variantWeights['back_squat'].history[0].manualSnapshot).toEqual(initialManualSnap);

    // 18. Verifica serializzazione completa in localStorage
    const storedSessions = JSON.parse(
      window.localStorage.getItem(STORAGE_KEYS.SESSION_LOGS) || '[]'
    ) as WorkoutSessionLog[];
    const storedWeights = JSON.parse(
      window.localStorage.getItem(STORAGE_KEYS.VARIANT_WEIGHTS) || '{}'
    ) as Record<string, ExerciseVariantStats>;

    expect(storedSessions[0].exerciseLogs[0].semanticSnapshot).toEqual(initialSessionSnap);
    expect(storedWeights['back_squat'].history[0].manualSnapshot).toEqual(initialManualSnap);
  });

  it('T1 — Blocchi multipli della stessa variante nella stessa seduta producono semanticSnapshot distinti e volumi indipendenti senza aggregazione', () => {
    let workoutRef!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      workoutRef = useWorkout();
      return null;
    };
    renderWithProviders(<Probe />);

    act(() => {
      startActiveSessionWithLogs(workoutRef, [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          isStandalone: false,
          notes: 'Top set pesante',
          sets: [
            { setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true }
          ]
        },
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          isStandalone: true,
          notes: 'Backoff tecnico',
          sets: [
            { setNumber: 1, targetWeight: 80, actualWeight: 80, targetReps: 5, actualReps: 5, completed: true },
            { setNumber: 2, targetWeight: 80, actualWeight: 80, targetReps: 5, actualReps: 5, completed: true }
          ]
        }
      ]);
    });

    act(() => {
      workoutRef.finishWorkout();
    });

    const saved = workoutRef.sessionLogs[0];
    expect(saved.exerciseLogs).toHaveLength(2);

    const block0 = saved.exerciseLogs[0];
    const block1 = saved.exerciseLogs[1];
    expect(block0.semanticSnapshot).toBeDefined();
    expect(block1.semanticSnapshot).toBeDefined();
    expect(block0.semanticSnapshot).not.toBe(block1.semanticSnapshot);

    expect(block0.semanticSnapshot?.recordedVolumeKg).toBe(500);
    expect(block1.semanticSnapshot?.recordedVolumeKg).toBe(800);
    expect(block0.isStandalone).toBe(false);
    expect(block0.notes).toBe('Top set pesante');
    expect(block0.sets).toHaveLength(1);
    expect(block1.isStandalone).toBe(true);
    expect(block1.notes).toBe('Backoff tecnico');
    expect(block1.sets).toHaveLength(2);
  });

  it('T2 — Fallback biometrici (<=30 kg, <=100 cm, NaN/mancanti) su body-weight dinamico in finishWorkout e recordExerciseSetWeight', () => {
    let workoutRef!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      workoutRef = useWorkout();
      return null;
    };
    renderWithProviders(<Probe />);

    const pullupsVar = workoutRef.variants.find(v => v.id === 'trazioni_sbarra')!;
    expect(pullupsVar).toBeDefined();

    // Caso 2a: weightKg === 30 (non > 30) -> fallback 75, heightCm valido 185
    act(() => {
      workoutRef.updateUserProfile({
        gender: 'uomo',
        weightKg: 30,
        heightCm: 185,
        age: 30
      });
    });
    act(() => {
      startActiveSessionWithLogs(
        workoutRef,
        [
          {
            variantId: 'trazioni_sbarra',
            variantName: 'Trazioni alla sbarra',
            isFondamentale: false,
            sets: [
              { setNumber: 1, targetWeight: 10, actualWeight: 10, targetReps: 8, actualReps: 8, completed: true }
            ]
          }
        ],
        Date.parse('2026-11-20T10:00:00.000Z')
      );
    });
    act(() => {
      workoutRef.finishWorkout();
    });
    expect(workoutRef.sessionLogs[0].exerciseLogs[0].semanticSnapshot).toMatchObject({
      variantResolved: true,
      isDynamicBodyweightStrength: true,
      bodyweightKgUsed: 75,
      heightCmUsed: 185,
      recordedVolumeKg: getEffectiveSetVolumeKg(
        pullupsVar,
        10,
        8,
        { gender: 'uomo', weightKg: 75, heightCm: 185, age: 30 },
        pullupsVar
      )
    });

    // Caso 2b: weightKg NaN, heightCm valido 170 -> fallback 75 / 170
    act(() => {
      workoutRef.updateUserProfile({
        weightKg: Number.NaN,
        heightCm: 170
      });
    });
    act(() => {
      startActiveSessionWithLogs(
        workoutRef,
        [
          {
            variantId: 'trazioni_sbarra',
            variantName: 'Trazioni alla sbarra',
            isFondamentale: false,
            sets: [
              { setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 6, actualReps: 6, completed: true }
            ]
          }
        ],
        Date.parse('2026-11-20T10:15:00.000Z')
      );
    });
    act(() => {
      workoutRef.finishWorkout();
    });
    expect(workoutRef.sessionLogs[0].exerciseLogs[0].semanticSnapshot).toMatchObject({
      bodyweightKgUsed: 75,
      heightCmUsed: 170,
      recordedVolumeKg: getEffectiveSetVolumeKg(
        pullupsVar,
        0,
        6,
        { gender: 'uomo', weightKg: 75, heightCm: 170, age: 30 },
        pullupsVar
      )
    });

    // Caso 2c: weightKg valido 82, heightCm === 100 (non > 100) -> 82 / fallback 175
    act(() => {
      workoutRef.updateUserProfile({
        weightKg: 82,
        heightCm: 100
      });
    });
    act(() => {
      startActiveSessionWithLogs(
        workoutRef,
        [
          {
            variantId: 'trazioni_sbarra',
            variantName: 'Trazioni alla sbarra',
            isFondamentale: false,
            sets: [
              { setNumber: 1, targetWeight: 5, actualWeight: 5, targetReps: 8, actualReps: 8, completed: true }
            ]
          }
        ],
        Date.parse('2026-11-20T10:30:00.000Z')
      );
    });
    act(() => {
      workoutRef.finishWorkout();
    });
    expect(workoutRef.sessionLogs[0].exerciseLogs[0].semanticSnapshot).toMatchObject({
      bodyweightKgUsed: 82,
      heightCmUsed: 175,
      recordedVolumeKg: getEffectiveSetVolumeKg(
        pullupsVar,
        5,
        8,
        { gender: 'uomo', weightKg: 82, heightCm: 175, age: 30 },
        pullupsVar
      )
    });

    // Caso 2d: entrambi mancanti/NaN in sessione + entrambi sotto soglia su recordExerciseSetWeight -> fallback 75 / 175
    act(() => {
      workoutRef.updateUserProfile({
        weightKg: undefined as unknown as number,
        heightCm: Number.NaN
      });
    });
    act(() => {
      startActiveSessionWithLogs(
        workoutRef,
        [
          {
            variantId: 'trazioni_sbarra',
            variantName: 'Trazioni alla sbarra',
            isFondamentale: false,
            sets: [
              { setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 10, actualReps: 10, completed: true }
            ]
          }
        ],
        Date.parse('2026-11-20T10:45:00.000Z')
      );
    });
    act(() => {
      workoutRef.finishWorkout();
    });
    expect(workoutRef.sessionLogs[0].exerciseLogs[0].semanticSnapshot).toMatchObject({
      bodyweightKgUsed: 75,
      heightCmUsed: 175,
      recordedVolumeKg: getEffectiveSetVolumeKg(
        pullupsVar,
        0,
        10,
        { gender: 'uomo', weightKg: 75, heightCm: 175, age: 30 },
        pullupsVar
      )
    });

    act(() => {
      workoutRef.updateUserProfile({
        weightKg: 25,
        heightCm: 95
      });
    });
    act(() => {
      workoutRef.recordExerciseSetWeight('trazioni_sbarra', 5, 8, '2026-11-20T11:00:00.000Z');
    });
    const manualBwEntry = workoutRef.variantWeights['trazioni_sbarra'].history.find(
      h => h.source === 'manual'
    );
    expect(manualBwEntry?.manualSnapshot).toMatchObject({
      variantResolved: true,
      isDynamicBodyweightStrength: true,
      bodyweightKgUsed: 75,
      heightCmUsed: 175,
      recordedVolumeKg: getEffectiveSetVolumeKg(
        pullupsVar,
        5,
        8,
        { gender: 'uomo', weightKg: 75, heightCm: 175, age: 30 },
        pullupsVar
      )
    });
  });

  it('T3 — Esercizio ponderabile con 0 serie completate genera semanticSnapshot ponderabile con recordedVolumeKg = 0', () => {
    let workoutRef!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      workoutRef = useWorkout();
      return null;
    };
    renderWithProviders(<Probe />);

    act(() => {
      startActiveSessionWithLogs(workoutRef, [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: [
            { setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: false },
            { setNumber: 2, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: false }
          ]
        }
      ]);
    });

    act(() => {
      workoutRef.finishWorkout();
    });

    const snap = workoutRef.sessionLogs[0].exerciseLogs[0].semanticSnapshot;
    expect(snap).toEqual({
      formulaVersion: 1,
      variantResolved: true,
      resolvedVariantId: 'back_squat',
      volumeSemantics: 'ponderable',
      metricKind: 'weighted_bilateral',
      defaultUnit: 'kg',
      category: 'fondamentale',
      equipment: 'bilanciere',
      parentPattern: 'squat',
      is1RmEligible: true,
      isProgressionEligible: true,
      isWeightedVolumeEligible: true,
      isDynamicBodyweightStrength: false,
      recordedVolumeKg: 0
    });
  });

  it('T4 — Flusso reale startEmptyWorkout -> inserimento esercizi e serie -> finishWorkout genera e persiste semanticSnapshot', () => {
    let workoutRef!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      workoutRef = useWorkout();
      return null;
    };
    renderWithProviders(<Probe />);

    act(() => {
      workoutRef.startEmptyWorkout('Seduta Libera Test');
    });

    expect(workoutRef.activeSession?.routineId).toBe('custom_empty_session');
    expect(workoutRef.activeSession?.routineTitle).toBe('Seduta Libera Test');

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
              { setNumber: 1, targetWeight: 110, actualWeight: 110, targetReps: 5, actualReps: 5, completed: true }
            ]
          },
          {
            variantId: 'plank_isometrico',
            variantName: 'Plank Isometrico',
            isFondamentale: false,
            isStandalone: true,
            sets: [
              { setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 45, actualReps: 45, completed: true }
            ]
          }
        ]
      }));
    });

    expect(
      workoutRef.activeSession?.exerciseLogs.every(l => l.semanticSnapshot === undefined)
    ).toBe(true);

    act(() => {
      workoutRef.finishWorkout();
    });

    const finished = workoutRef.sessionLogs[0];
    expect(finished.routineId).toBe('custom_empty_session');
    expect(finished.exerciseLogs[0].semanticSnapshot).toMatchObject({
      variantResolved: true,
      resolvedVariantId: 'back_squat',
      volumeSemantics: 'ponderable',
      metricKind: 'weighted_bilateral',
      recordedVolumeKg: 550
    });
    expect(finished.exerciseLogs[1].semanticSnapshot).toMatchObject({
      variantResolved: true,
      resolvedVariantId: 'plank_isometrico',
      volumeSemantics: 'non_ponderable',
      metricKind: 'isometric',
      recordedVolumeKg: 0
    });

    const storedSessions = JSON.parse(
      window.localStorage.getItem(STORAGE_KEYS.SESSION_LOGS) || '[]'
    ) as WorkoutSessionLog[];
    expect(storedSessions[0].exerciseLogs[0].semanticSnapshot).toEqual(
      finished.exerciseLogs[0].semanticSnapshot
    );
    expect(storedSessions[0].exerciseLogs[1].semanticSnapshot).toEqual(
      finished.exerciseLogs[1].semanticSnapshot
    );
  });

  it('T5 — validateAndParseBackup rifiuta incongruenze semantiche tra volumeSemantics, metricKind, defaultUnit, flag e biometrici', () => {
    let workoutRef!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      workoutRef = useWorkout();
      return null;
    };
    renderWithProviders(<Probe />);

    act(() => {
      startActiveSessionWithLogs(workoutRef, [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: [
            { setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true }
          ]
        },
        {
          variantId: 'panca_manubri',
          variantName: 'Panca piana con manubri',
          isFondamentale: false,
          sets: [
            { setNumber: 1, targetWeight: 24, actualWeight: 24, targetReps: 8, actualReps: 8, completed: true }
          ]
        },
        {
          variantId: 'trazioni_sbarra',
          variantName: 'Trazioni alla sbarra',
          isFondamentale: false,
          sets: [
            { setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 8, actualReps: 8, completed: true }
          ]
        },
        {
          variantId: 'plank_isometrico',
          variantName: 'Plank Isometrico',
          isFondamentale: false,
          sets: [
            { setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 60, actualReps: 60, completed: true }
          ]
        }
      ]);
    });
    act(() => {
      workoutRef.finishWorkout();
      workoutRef.recordExerciseSetWeight('plank_isometrico', 0, 60, '2026-11-20T12:10:00.000Z');
    });

    const exported = workoutRef.createBackupExport();
    if (!exported.ok) {
      throw new Error(`Export fallito: ${exported.error}`);
    }
    type ExportedBackup = typeof exported.backup;
    const mutateAndValidate = (mutator: (draft: ExportedBackup) => void) => {
      const clone = JSON.parse(exported.json) as ExportedBackup;
      mutator(clone);
      return validateAndParseBackup(JSON.stringify(clone), {
        userProfile: DEFAULT_PROFILE,
        uiTheme: 'dark',
        playedVolleyballFriday: false,
        prsResetAt: null
      });
    };

    // non_ponderable con recordedVolumeKg > 0 (sessione e manualSnapshot)
    expect(
      mutateAndValidate(d => {
        (d.data.sessionLogs[0].exerciseLogs[3].semanticSnapshot as unknown as Record<string, unknown>).recordedVolumeKg =
          120;
      }).ok
    ).toBe(false);
    expect(
      mutateAndValidate(d => {
        (d.data.variantWeights['plank_isometrico'].history[0].manualSnapshot as unknown as Record<string, unknown>).recordedVolumeKg =
          90;
      }).ok
    ).toBe(false);

    // ponderable con metricKind non ponderabile (cardio / isometric)
    expect(
      mutateAndValidate(d => {
        (d.data.sessionLogs[0].exerciseLogs[0].semanticSnapshot as unknown as Record<string, unknown>).metricKind =
          'cardio';
      }).ok
    ).toBe(false);
    expect(
      mutateAndValidate(d => {
        (d.data.sessionLogs[0].exerciseLogs[0].semanticSnapshot as unknown as Record<string, unknown>).metricKind =
          'isometric';
      }).ok
    ).toBe(false);

    // non_ponderable con metricKind ponderabile o flag true
    expect(
      mutateAndValidate(d => {
        (d.data.sessionLogs[0].exerciseLogs[3].semanticSnapshot as unknown as Record<string, unknown>).metricKind =
          'weighted_bilateral';
      }).ok
    ).toBe(false);
    expect(
      mutateAndValidate(d => {
        (d.data.sessionLogs[0].exerciseLogs[3].semanticSnapshot as unknown as Record<string, unknown>).is1RmEligible =
          true;
      }).ok
    ).toBe(false);
    expect(
      mutateAndValidate(d => {
        (d.data.sessionLogs[0].exerciseLogs[3].semanticSnapshot as unknown as Record<string, unknown>).isWeightedVolumeEligible =
          true;
      }).ok
    ).toBe(false);

    // bodyweight_dynamic_strength con isProgressionEligible = true o defaultUnit incompatibile
    expect(
      mutateAndValidate(d => {
        (d.data.sessionLogs[0].exerciseLogs[2].semanticSnapshot as unknown as Record<string, unknown>).isProgressionEligible =
          true;
      }).ok
    ).toBe(false);
    expect(
      mutateAndValidate(d => {
        (d.data.sessionLogs[0].exerciseLogs[2].semanticSnapshot as unknown as Record<string, unknown>).defaultUnit =
          'secondi';
      }).ok
    ).toBe(false);

    // weighted_bilateral con defaultUnit='kg_lato' o isDynamicBodyweightStrength=true o isProgressionEligible=false
    expect(
      mutateAndValidate(d => {
        (d.data.sessionLogs[0].exerciseLogs[0].semanticSnapshot as unknown as Record<string, unknown>).defaultUnit =
          'kg_lato';
      }).ok
    ).toBe(false);
    expect(
      mutateAndValidate(d => {
        (d.data.sessionLogs[0].exerciseLogs[0].semanticSnapshot as unknown as Record<string, unknown>).isDynamicBodyweightStrength =
          true;
      }).ok
    ).toBe(false);
    expect(
      mutateAndValidate(d => {
        (d.data.sessionLogs[0].exerciseLogs[0].semanticSnapshot as unknown as Record<string, unknown>).isProgressionEligible =
          false;
      }).ok
    ).toBe(false);

    // weighted_per_side con defaultUnit='kg'
    expect(
      mutateAndValidate(d => {
        (d.data.sessionLogs[0].exerciseLogs[1].semanticSnapshot as unknown as Record<string, unknown>).defaultUnit =
          'kg';
      }).ok
    ).toBe(false);

    // Biometrici spaiati, sotto soglia (<=30 kg / <=100 cm) o mancanti con volume BW > 0
    expect(
      mutateAndValidate(d => {
        delete (d.data.sessionLogs[0].exerciseLogs[2].semanticSnapshot as unknown as Record<string, unknown>)
          .heightCmUsed;
      }).ok
    ).toBe(false);
    expect(
      mutateAndValidate(d => {
        delete (d.data.sessionLogs[0].exerciseLogs[2].semanticSnapshot as unknown as Record<string, unknown>)
          .bodyweightKgUsed;
      }).ok
    ).toBe(false);
    expect(
      mutateAndValidate(d => {
        (d.data.sessionLogs[0].exerciseLogs[2].semanticSnapshot as unknown as Record<string, unknown>).bodyweightKgUsed =
          30;
      }).ok
    ).toBe(false);
    expect(
      mutateAndValidate(d => {
        (d.data.sessionLogs[0].exerciseLogs[2].semanticSnapshot as unknown as Record<string, unknown>).heightCmUsed =
          100;
      }).ok
    ).toBe(false);
    expect(
      mutateAndValidate(d => {
        const s = d.data.sessionLogs[0].exerciseLogs[2].semanticSnapshot as unknown as Record<string, unknown>;
        delete s.bodyweightKgUsed;
        delete s.heightCmUsed;
      }).ok
    ).toBe(false);
  });

  it('T6 — validateAndParseBackup rifiuta numeri negativi, zero biometrici e valori non finiti (NaN / Infinity serializzati)', () => {
    let workoutRef!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      workoutRef = useWorkout();
      return null;
    };
    renderWithProviders(<Probe />);

    act(() => {
      startActiveSessionWithLogs(workoutRef, [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: [
            { setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true }
          ]
        },
        {
          variantId: 'trazioni_sbarra',
          variantName: 'Trazioni alla sbarra',
          isFondamentale: false,
          sets: [
            { setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 8, actualReps: 8, completed: true }
          ]
        }
      ]);
    });
    act(() => {
      workoutRef.finishWorkout();
    });

    const exported = workoutRef.createBackupExport();
    if (!exported.ok) {
      throw new Error(`Export fallito: ${exported.error}`);
    }
    type ExportedBackup = typeof exported.backup;
    const mutateAndValidate = (mutator: (draft: ExportedBackup) => void) => {
      const clone = JSON.parse(exported.json) as ExportedBackup;
      mutator(clone);
      return validateAndParseBackup(JSON.stringify(clone), {
        userProfile: DEFAULT_PROFILE,
        uiTheme: 'dark',
        playedVolleyballFriday: false,
        prsResetAt: null
      });
    };

    // Negativi e zero su recordedVolumeKg / bodyweightKgUsed / heightCmUsed
    expect(
      mutateAndValidate(d => {
        (d.data.sessionLogs[0].exerciseLogs[0].semanticSnapshot as unknown as Record<string, unknown>).recordedVolumeKg =
          -1;
      }).ok
    ).toBe(false);
    expect(
      mutateAndValidate(d => {
        (d.data.sessionLogs[0].exerciseLogs[1].semanticSnapshot as unknown as Record<string, unknown>).bodyweightKgUsed =
          -75;
      }).ok
    ).toBe(false);
    expect(
      mutateAndValidate(d => {
        (d.data.sessionLogs[0].exerciseLogs[1].semanticSnapshot as unknown as Record<string, unknown>).bodyweightKgUsed =
          0;
      }).ok
    ).toBe(false);
    expect(
      mutateAndValidate(d => {
        (d.data.sessionLogs[0].exerciseLogs[1].semanticSnapshot as unknown as Record<string, unknown>).heightCmUsed =
          -175;
      }).ok
    ).toBe(false);
    expect(
      mutateAndValidate(d => {
        (d.data.sessionLogs[0].exerciseLogs[1].semanticSnapshot as unknown as Record<string, unknown>).heightCmUsed =
          0;
      }).ok
    ).toBe(false);

    // NaN / Infinity passati tramite JSON.stringify (che diventano null) e stringhe malformate ("NaN" / "Infinity")
    for (const nonFinite of [Number.NaN, Number.POSITIVE_INFINITY, 'NaN', 'Infinity']) {
      expect(
        mutateAndValidate(d => {
          (d.data.sessionLogs[0].exerciseLogs[0].semanticSnapshot as unknown as Record<string, unknown>).recordedVolumeKg =
            nonFinite;
        }).ok
      ).toBe(false);
      expect(
        mutateAndValidate(d => {
          (d.data.sessionLogs[0].exerciseLogs[1].semanticSnapshot as unknown as Record<string, unknown>).bodyweightKgUsed =
            nonFinite;
        }).ok
      ).toBe(false);
      expect(
        mutateAndValidate(d => {
          (d.data.sessionLogs[0].exerciseLogs[1].semanticSnapshot as unknown as Record<string, unknown>).heightCmUsed =
            nonFinite;
        }).ok
      ).toBe(false);
    }
  });

  it('T7 — Restore completo (prepareBackupImport + commitBackupImport) di backup v1 e v0 senza snapshot preserva i dati legacy senza inventare snapshot', () => {
    let workoutRef!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      workoutRef = useWorkout();
      return null;
    };
    renderWithProviders(<Probe />);

    const legacyVariantWeights: Record<string, ExerciseVariantStats> = {
      back_squat: {
        variantId: 'back_squat',
        variantName: 'Back squat',
        maxWeightKg: 100,
        lastUsedWeightKg: 100,
        lastUsedReps: 5,
        lastTrainedDate: '2026-11-01T10:00:00.000Z',
        progressionStreak: 1,
        history: [
          {
            date: '2026-11-01T10:00:00.000Z',
            sets: [{ weight: 100, reps: 5, completed: true }],
            maxWeight: 100,
            volumeKg: 500,
            source: 'manual',
            timestampMs: Date.parse('2026-11-01T10:00:00.000Z')
          }
        ]
      }
    };
    const legacySessions: WorkoutSessionLog[] = [
      makeSession({
        id: 'sess_legacy_restore_v1',
        date: '2026-11-02T10:00:00.000Z',
        startTime: Date.parse('2026-11-02T10:00:00.000Z'),
        endTime: Date.parse('2026-11-02T10:40:00.000Z'),
        exerciseLogs: [
          {
            variantId: 'back_squat',
            variantName: 'Back squat',
            isFondamentale: true,
            sets: [
              { setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true }
            ]
          }
        ]
      })
    ];

    // 1. Restore completo backup v1 senza snapshot
    const legacyV1Export = createBackupExport({
      routines: DEFAULT_WEEKLY_ROUTINES,
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: legacyVariantWeights,
      sessionLogs: legacySessions,
      activeSession: null,
      userProfile: DEFAULT_PROFILE,
      preferences: { uiTheme: 'dark', playedVolleyballFriday: false, prsResetAt: null },
      progressions: { activeProgression: null }
    });
    if (!legacyV1Export.ok) {
      throw new Error(legacyV1Export.error);
    }
    const preparedV1 = workoutRef.prepareBackupImport(legacyV1Export.json);
    if (!preparedV1.ok) {
      throw new Error(`prepareBackupImport v1 fallito: ${preparedV1.error}`);
    }
    act(() => {
      const resV1 = workoutRef.commitBackupImport(preparedV1.payload);
      expect(resV1.ok).toBe(true);
    });

    expect(workoutRef.sessionLogs).toHaveLength(1);
    expect(workoutRef.sessionLogs[0].exerciseLogs[0].semanticSnapshot).toBeUndefined();
    const manualLegacyV1 = workoutRef.variantWeights['back_squat'].history.find(h => h.source === 'manual');
    expect(manualLegacyV1?.volumeKg).toBe(500);
    expect(manualLegacyV1?.volumeSemantics).toBe('unknown');
    expect(manualLegacyV1?.manualSnapshot).toBeUndefined();
    const sessionLegacyV1 = workoutRef.variantWeights['back_squat'].history.find(h => h.source === 'session');
    expect(sessionLegacyV1?.volumeKg).toBe(0);
    expect(sessionLegacyV1?.volumeSemantics).toBe('unknown');
    expect(sessionLegacyV1?.manualSnapshot).toBeUndefined();

    const storedSessionsV1 = JSON.parse(
      window.localStorage.getItem(STORAGE_KEYS.SESSION_LOGS) || '[]'
    ) as WorkoutSessionLog[];
    const storedWeightsV1 = JSON.parse(
      window.localStorage.getItem(STORAGE_KEYS.VARIANT_WEIGHTS) || '{}'
    ) as Record<string, ExerciseVariantStats>;
    expect(storedSessionsV1[0].exerciseLogs[0].semanticSnapshot).toBeUndefined();
    expect(storedWeightsV1['back_squat'].history.every(h => h.manualSnapshot === undefined)).toBe(true);

    // 2. Restore completo backup legacy v0 senza snapshot
    act(() => {
      workoutRef.resetAllPRs();
    });
    const legacyV0Json = JSON.stringify({
      routines: DEFAULT_WEEKLY_ROUTINES,
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: legacyVariantWeights,
      sessionLogs: [
        makeSession({
          id: 'sess_legacy_restore_v0',
          date: '2026-10-25T10:00:00.000Z',
          startTime: Date.parse('2026-10-25T10:00:00.000Z'),
          endTime: Date.parse('2026-10-25T10:40:00.000Z'),
          exerciseLogs: legacySessions[0].exerciseLogs
        })
      ],
      activeProgression: null,
      exportedAt: '2026-10-26T10:00:00.000Z'
    });
    const preparedV0 = workoutRef.prepareBackupImport(legacyV0Json);
    if (!preparedV0.ok) {
      throw new Error(`prepareBackupImport v0 fallito: ${preparedV0.error}`);
    }
    expect(preparedV0.payload.summary.sourceKind).toBe('legacy_unversioned');
    act(() => {
      const resV0 = workoutRef.commitBackupImport(preparedV0.payload);
      expect(resV0.ok).toBe(true);
    });

    expect(workoutRef.sessionLogs).toHaveLength(1);
    expect(workoutRef.sessionLogs[0].id).toBe('sess_legacy_restore_v0');
    expect(workoutRef.sessionLogs[0].exerciseLogs[0].semanticSnapshot).toBeUndefined();
    const manualLegacyV0 = workoutRef.variantWeights['back_squat'].history.find(h => h.source === 'manual');
    expect(manualLegacyV0?.volumeKg).toBe(500);
    expect(manualLegacyV0?.volumeSemantics).toBe('unknown');
    expect(manualLegacyV0?.manualSnapshot).toBeUndefined();

    const storedSessionsV0 = JSON.parse(
      window.localStorage.getItem(STORAGE_KEYS.SESSION_LOGS) || '[]'
    ) as WorkoutSessionLog[];
    const storedWeightsV0 = JSON.parse(
      window.localStorage.getItem(STORAGE_KEYS.VARIANT_WEIGHTS) || '{}'
    ) as Record<string, ExerciseVariantStats>;
    expect(storedSessionsV0[0].exerciseLogs[0].semanticSnapshot).toBeUndefined();
    expect(storedWeightsV0['back_squat'].history.every(h => h.manualSnapshot === undefined)).toBe(true);
  });
});
