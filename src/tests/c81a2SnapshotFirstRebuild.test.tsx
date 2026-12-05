// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { ThemeProvider } from '../context/ThemeContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { HeartRateProvider } from '../context/HeartRateContext';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { getEffectiveSetVolumeKg } from '../utils/bodyweight';
import { buildExerciseSemanticSnapshot } from '../utils/semanticSnapshot';
import { STORAGE_KEYS } from '../utils/storagePersistence';
import {
  evaluateVariantInSession,
  getBestEstimated1RMFromStats,
  rebuildVariantWeightsFromHistory,
  reconcileActiveProgressionAfterSessionDelete
} from '../utils/weightStats';
import type {
  ActiveProgressionPlan,
  CardioUserProfile,
  ExerciseLogItem,
  ExerciseSemanticSnapshot,
  ExerciseVariant,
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
  const start = Date.parse('2026-11-15T10:00:00.000Z');
  const end = Date.parse('2026-11-15T10:45:00.000Z');
  return {
    id: 'sess_a22_base',
    routineId: 'r_a22',
    routineTitle: 'Test Session A22',
    dayKey: 'lun',
    date: '2026-11-15T10:00:00.000Z',
    startTime: start,
    endTime: end,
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
  startTimeMs: number,
  customId?: string
) {
  workout.startWorkout('routine_lun_seduta_a');
  workout.updateActiveSession(prev => ({
    ...prev,
    id: customId || `sess_${startTimeMs}`,
    startTime: startTimeMs,
    date: new Date(startTimeMs).toISOString(),
    exerciseLogs
  }));
}

describe('FASE C.8.1-A2.2 — Ricostruzione Snapshot-First di weightStats', () => {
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

  it('T1 — Modifica variante nel catalogo dopo finishWorkout non altera volume, semantica o nome storico nei rebuild successivi', () => {
    let workoutRef!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      workoutRef = useWorkout();
      return null;
    };
    const rendered = renderWithProviders(<Probe />);

    // Registra seduta S1 (ponderabile kg) e una seconda seduta ausiliaria
    act(() => {
      startActiveSessionWithLogs(
        workoutRef,
        [
          {
            variantId: 'back_squat',
            variantName: 'Back squat',
            isFondamentale: true,
            sets: [
              { setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true },
              { setNumber: 2, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true }
            ]
          }
        ],
        Date.parse('2026-11-18T10:00:00.000Z'),
        'sess_t1_squat'
      );
    });
    act(() => {
      workoutRef.finishWorkout();
    });

    act(() => {
      startActiveSessionWithLogs(
        workoutRef,
        [
          {
            variantId: 'panca_manubri',
            variantName: 'Panca piana con manubri',
            isFondamentale: false,
            sets: [
              { setNumber: 1, targetWeight: 20, actualWeight: 20, targetReps: 10, actualReps: 10, completed: true }
            ]
          }
        ],
        Date.parse('2026-11-19T10:00:00.000Z'),
        'sess_t1_aux'
      );
    });
    act(() => {
      workoutRef.finishWorkout();
    });

    expect(workoutRef.variantWeights['back_squat'].history[0].volumeKg).toBe(1000);
    expect(workoutRef.variantWeights['back_squat'].history[0].volumeSemantics).toBe('ponderable');

    // Modifica radicale di back_squat nel catalogo: cambia nome e defaultUnit a 'secondi' (non ponderabile)
    const originalSquat = workoutRef.variants.find(v => v.id === 'back_squat')!;
    act(() => {
      workoutRef.updateVariant({
        ...originalSquat,
        name: 'Squat Isometrico Secondi',
        category: 'core',
        defaultUnit: 'secondi'
      });
    });

    // Forza rebuild via deleteSessionLog sulla seduta ausiliaria
    act(() => {
      workoutRef.deleteSessionLog('sess_t1_aux');
    });

    const squatAfterRebuild = workoutRef.variantWeights['back_squat'];
    expect(squatAfterRebuild.variantName).toBe('Back squat');
    expect(squatAfterRebuild.history[0].volumeKg).toBe(1000);
    expect(squatAfterRebuild.history[0].volumeSemantics).toBe('ponderable');

    // Forza rebuild via backup export -> import
    const exported = workoutRef.createBackupExport();
    expect(exported.ok).toBe(true);
    if (!exported.ok) return;
    const prepared = workoutRef.prepareBackupImport(exported.json);
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;

    act(() => {
      const committed = workoutRef.commitBackupImport(prepared.payload);
      expect(committed.ok).toBe(true);
    });

    expect(workoutRef.variantWeights['back_squat'].variantName).toBe('Back squat');
    expect(workoutRef.variantWeights['back_squat'].history[0].volumeKg).toBe(1000);
    expect(workoutRef.variantWeights['back_squat'].history[0].volumeSemantics).toBe('ponderable');

    // Verifica persistenza su localStorage e dopo reload completo
    const storedAfterImport = JSON.parse(
      window.localStorage.getItem(STORAGE_KEYS.VARIANT_WEIGHTS) || '{}'
    ) as Record<string, ExerciseVariantStats>;
    expect(storedAfterImport['back_squat'].history[0].volumeKg).toBe(1000);
    expect(storedAfterImport['back_squat'].history[0].volumeSemantics).toBe('ponderable');

    rendered.unmount();
    renderWithProviders(<Probe />);

    expect(workoutRef.variantWeights['back_squat'].variantName).toBe('Back squat');
    expect(workoutRef.variantWeights['back_squat'].history[0].volumeKg).toBe(1000);
    expect(workoutRef.variantWeights['back_squat'].history[0].volumeSemantics).toBe('ponderable');
  });

  it('T2 — Eliminazione e ricreazione variante con stesso nome ma ID diverso non sovrascrive volume, semantica o variantName storico (Q1-D)', () => {
    let workoutRef!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      workoutRef = useWorkout();
      return null;
    };
    renderWithProviders(<Probe />);

    let createdCustom!: ExerciseVariant;
    act(() => {
      createdCustom = workoutRef.addVariant({
        name: 'Pressa Storica',
        parentPattern: 'squat',
        category: 'accessorio',
        muscleGroup: 'gambe',
        equipment: 'cavi',
        defaultUnit: 'kg',
        progressionRule: 'Lineare',
        isDefaultInPdf: false
      });
    });

    act(() => {
      startActiveSessionWithLogs(
        workoutRef,
        [
          {
            variantId: createdCustom.id,
            variantName: 'Pressa Storica',
            isFondamentale: false,
            sets: [
              { setNumber: 1, targetWeight: 160, actualWeight: 160, targetReps: 5, actualReps: 5, completed: true }
            ]
          },
          {
            variantId: 'back_squat',
            variantName: 'Back squat',
            isFondamentale: true,
            sets: [
              { setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true }
            ]
          }
        ],
        Date.parse('2026-11-18T10:00:00.000Z'),
        'sess_t2'
      );
    });
    act(() => {
      workoutRef.finishWorkout();
    });

    expect(workoutRef.variantWeights[createdCustom.id].history[0].volumeKg).toBe(800);
    expect(workoutRef.variantWeights[createdCustom.id].history[0].volumeSemantics).toBe('ponderable');

    // Simula eliminazione della variante originale e ricreazione con lo stesso nome ("Pressa Storica"), ID diverso e unità calorie (non ponderabile)
    const remaining = workoutRef.variants.filter(v => v.id !== createdCustom.id);
    const catalogReplaced: ExerciseVariant[] = [
      ...remaining,
      {
        id: 'custom_recreated_diff_id',
        name: 'Pressa Storica',
        parentPattern: 'cardio',
        category: 'cardio',
        muscleGroup: 'full',
        equipment: 'air_bike',
        defaultUnit: 'calorie',
        progressionRule: 'Cardio',
        isDefaultInPdf: false
      }
    ];

    const rebuilt = rebuildVariantWeightsFromHistory({
      sessionLogs: workoutRef.sessionLogs,
      existingVariantWeights: workoutRef.variantWeights,
      variants: catalogReplaced,
      userProfile: workoutRef.userProfile,
      prsResetAt: null
    });

    expect(rebuilt[createdCustom.id].variantName).toBe('Pressa Storica');
    expect(rebuilt[createdCustom.id].history[0].volumeKg).toBe(800);
    expect(rebuilt[createdCustom.id].history[0].volumeSemantics).toBe('ponderable');

    // Anche attraverso un import backup completo con il catalogo sostituito + rinomina di back_squat
    const exp = workoutRef.createBackupExport();
    expect(exp.ok).toBe(true);
    if (!exp.ok) return;
    const draft = JSON.parse(exp.json);
    draft.data.variants = catalogReplaced.map(v =>
      v.id === 'back_squat' ? { ...v, name: 'Squat Rinominato Nel Catalogo' } : v
    );
    const prep = workoutRef.prepareBackupImport(JSON.stringify(draft));
    expect(prep.ok).toBe(true);
    if (!prep.ok) return;
    act(() => {
      const committed = workoutRef.commitBackupImport(prep.payload);
      expect(committed.ok).toBe(true);
    });

    // Q1-D: record storico mantiene nome, volume e semantica originali anche con variante ricreata o rinominata
    expect(workoutRef.variantWeights[createdCustom.id].variantName).toBe('Pressa Storica');
    expect(workoutRef.variantWeights[createdCustom.id].history[0].volumeKg).toBe(800);
    expect(workoutRef.variantWeights[createdCustom.id].history[0].volumeSemantics).toBe('ponderable');
    expect(workoutRef.variantWeights['back_squat'].variantName).toBe('Back squat');
    expect(workoutRef.variantWeights['back_squat'].history[0].volumeKg).toBe(500);
  });

  it('T3 — Cambio profilo corporeo non altera retroattivamente sedute o manuali BW storici e coesiste con nuove registrazioni', () => {
    let workoutRef!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      workoutRef = useWorkout();
      return null;
    };
    renderWithProviders(<Probe />);

    // Profilo iniziale 75 kg / 175 cm
    const pushUpVar = workoutRef.variants.find(v => v.id === 'push_up')!;
    const expectedVolAt75 = getEffectiveSetVolumeKg(pushUpVar, 0, 10, DEFAULT_PROFILE, pushUpVar);
    expect(expectedVolAt75).toBe(488);

    // Seduta BW a 75 kg
    act(() => {
      startActiveSessionWithLogs(
        workoutRef,
        [
          {
            variantId: 'push_up',
            variantName: 'Push-up (piegamenti a terra)',
            isFondamentale: false,
            sets: [
              { setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 10, actualReps: 10, completed: true }
            ]
          }
        ],
        Date.parse('2026-11-17T10:00:00.000Z'),
        'sess_bw_75'
      );
    });
    act(() => {
      workoutRef.finishWorkout();
    });

    // Record manuale BW a 75 kg
    act(() => {
      workoutRef.recordExerciseSetWeight('push_up', 0, 10, '2026-11-17T18:00:00.000Z');
    });

    // Cambia profilo utente a 95 kg / 190 cm
    const heavyProfile: CardioUserProfile = {
      gender: 'uomo',
      weightKg: 95,
      heightCm: 190,
      age: 30
    };
    act(() => {
      workoutRef.updateUserProfile(heavyProfile);
    });

    const expectedVolAt95 = getEffectiveSetVolumeKg(pushUpVar, 0, 10, heavyProfile, pushUpVar);
    expect(expectedVolAt95).toBeGreaterThan(expectedVolAt75);

    // Nuova seduta BW con profilo 95 kg
    act(() => {
      startActiveSessionWithLogs(
        workoutRef,
        [
          {
            variantId: 'push_up',
            variantName: 'Push-up (piegamenti a terra)',
            isFondamentale: false,
            sets: [
              { setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 10, actualReps: 10, completed: true }
            ]
          }
        ],
        Date.parse('2026-11-19T10:00:00.000Z'),
        'sess_bw_95'
      );
    });
    act(() => {
      workoutRef.finishWorkout();
    });

    const history = workoutRef.variantWeights['push_up'].history;
    const oldSessionEntry = history.find(h => h.source === 'session' && h.sessionId === 'sess_bw_75');
    const oldManualEntry = history.find(h => h.source === 'manual');
    const newSessionEntry = history.find(h => h.source === 'session' && h.sessionId === 'sess_bw_95');

    expect(oldSessionEntry?.volumeKg).toBe(expectedVolAt75);
    expect(oldSessionEntry?.volumeSemantics).toBe('ponderable');
    expect(oldManualEntry?.volumeKg).toBe(expectedVolAt75);
    expect(oldManualEntry?.volumeSemantics).toBe('ponderable');
    expect(oldManualEntry?.manualSnapshot?.variantResolved).toBe(true);
    if (oldManualEntry?.manualSnapshot?.variantResolved) {
      expect(oldManualEntry.manualSnapshot.bodyweightKgUsed).toBe(75);
      expect(oldManualEntry.manualSnapshot.heightCmUsed).toBe(175);
    }
    expect(newSessionEntry?.volumeKg).toBe(expectedVolAt95);
    expect(newSessionEntry?.volumeSemantics).toBe('ponderable');
  });

  it('T4 — Entry manuali con manualSnapshot valido (S1) ignorano catalogo e profilo successivi e preservano manualSnapshot', () => {
    const manualBwSnapshot: ExerciseSemanticSnapshot = {
      formulaVersion: 1,
      variantResolved: true,
      resolvedVariantId: 'push_up',
      metricKind: 'bodyweight_dynamic_strength',
      defaultUnit: 'ripetizioni',
      category: 'funzionale',
      equipment: 'corpo libero',
      parentPattern: 'spinta_orizzontale',
      is1RmEligible: true,
      isProgressionEligible: false,
      isWeightedVolumeEligible: true,
      isDynamicBodyweightStrength: true,
      recordedVolumeKg: 488,
      bodyweightKgUsed: 75,
      heightCmUsed: 175,
      volumeSemantics: 'ponderable'
    };

    const existing: Record<string, ExerciseVariantStats> = {
      push_up: {
        variantId: 'push_up',
        variantName: 'Push-up Storico',
        maxWeightKg: 0,
        lastUsedWeightKg: 0,
        lastUsedReps: 10,
        lastTrainedDate: '2026-11-10T10:00:00.000Z',
        progressionStreak: 0,
        history: [
          {
            date: '2026-11-10T10:00:00.000Z',
            sets: [{ weight: 0, reps: 10, completed: true }],
            maxWeight: 0,
            volumeKg: 9999, // campo esterno sporco ignorato in presenza di manualSnapshot S1
            source: 'manual',
            timestampMs: Date.parse('2026-11-10T10:00:00.000Z'),
            manualSnapshot: manualBwSnapshot
          }
        ]
      }
    };

    // Catalogo vuoto (variante eliminata) e profilo modificato a 105 kg
    const rebuilt = rebuildVariantWeightsFromHistory({
      sessionLogs: [],
      existingVariantWeights: existing,
      variants: [],
      userProfile: { gender: 'uomo', weightKg: 105, heightCm: 195, age: 35 },
      prsResetAt: null
    });

    const rebuiltEntry = rebuilt['push_up'].history[0];
    expect(rebuilt['push_up'].variantName).toBe('Push-up Storico');
    expect(rebuiltEntry.volumeKg).toBe(488);
    expect(rebuiltEntry.volumeSemantics).toBe('ponderable');
    expect(rebuiltEntry.manualSnapshot).toEqual(manualBwSnapshot);
  });

  it('T5 — Sedute senza semanticSnapshot (S2): cold yield 0/unknown, warm preserva solo session history esistente senza consultare catalogo o profilo', () => {
    const legacySession = makeSession({
      id: 'sess_s2_nosnap',
      date: '2026-10-15T10:00:00.000Z',
      startTime: Date.parse('2026-10-15T10:00:00.000Z'),
      endTime: Date.parse('2026-10-15T10:40:00.000Z'),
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
    });

    // T5.1 Cold S2 (nessun snapshot e nessuna entry session esistente) -> volume 0, unknown
    const coldEval = evaluateVariantInSession(
      legacySession,
      'back_squat',
      INITIAL_EXERCISE_VARIANTS,
      DEFAULT_PROFILE
    );
    expect(coldEval.executed).toBe(true);
    expect(coldEval.volumeKg).toBe(0);
    expect(coldEval.volumeSemantics).toBe('unknown');

    const coldRebuild = rebuildVariantWeightsFromHistory({
      sessionLogs: [legacySession],
      existingVariantWeights: {},
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null
    });
    expect(coldRebuild['back_squat'].history[0].volumeKg).toBe(0);
    expect(coldRebuild['back_squat'].history[0].volumeSemantics).toBe('unknown');
    expect(coldRebuild['back_squat'].maxWeightKg).toBe(100);
    expect(coldRebuild['back_squat'].progressionStreak).toBe(1);

    // T5.2 Warm S2 (esiste già entry session corrispondente in existingVariantWeights) -> preserva volume storico
    const warmRebuild = rebuildVariantWeightsFromHistory({
      sessionLogs: [legacySession],
      existingVariantWeights: {
        back_squat: {
          variantId: 'back_squat',
          variantName: 'Back squat',
          maxWeightKg: 100,
          lastUsedWeightKg: 100,
          lastUsedReps: 5,
          lastTrainedDate: '2026-10-15T10:00:00.000Z',
          progressionStreak: 1,
          history: [
            {
              date: '2026-10-15T10:00:00.000Z',
              sets: [{ weight: 100, reps: 5, completed: true }],
              maxWeight: 100,
              volumeKg: 500,
              source: 'session',
              sessionId: 'sess_s2_nosnap',
              timestampMs: Date.parse('2026-10-15T10:00:00.000Z')
            }
          ]
        }
      },
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null
    });
    expect(warmRebuild['back_squat'].history[0].volumeKg).toBe(500);
    expect(warmRebuild['back_squat'].history[0].volumeSemantics).toBe('unknown');
  });

  it('T6 — Entry manuali e legacy senza manualSnapshot (S2) preservano volume e semantica ammissibile senza fallback al catalogo/profilo né creazione snapshot', () => {
    const existing: Record<string, ExerciseVariantStats> = {
      manual_no_snap_no_sem: {
        variantId: 'back_squat',
        variantName: 'Back squat',
        maxWeightKg: 120,
        lastUsedWeightKg: 120,
        lastUsedReps: 5,
        lastTrainedDate: '2026-10-10T10:00:00.000Z',
        progressionStreak: 0,
        history: [
          {
            date: '2026-10-10T10:00:00.000Z',
            sets: [{ weight: 120, reps: 5, completed: true }],
            maxWeight: 120,
            volumeKg: 600,
            source: 'manual',
            timestampMs: Date.parse('2026-10-10T10:00:00.000Z')
          }
        ]
      },
      manual_no_snap_ponderable: {
        variantId: 'manual_no_snap_ponderable',
        variantName: 'Stacco Rumeno Vecchio',
        maxWeightKg: 90,
        lastUsedWeightKg: 90,
        lastUsedReps: 8,
        lastTrainedDate: '2026-10-11T10:00:00.000Z',
        progressionStreak: 0,
        history: [
          {
            date: '2026-10-11T10:00:00.000Z',
            sets: [{ weight: 90, reps: 8, completed: true }],
            maxWeight: 90,
            volumeKg: 720,
            volumeSemantics: 'ponderable',
            source: 'manual',
            timestampMs: Date.parse('2026-10-11T10:00:00.000Z')
          }
        ]
      },
      legacy_untimed_raw: {
        variantId: 'legacy_untimed_raw',
        variantName: 'Leg Curl Untimed',
        maxWeightKg: 45,
        lastUsedWeightKg: 45,
        lastUsedReps: 12,
        lastTrainedDate: 'legacy-unknown',
        progressionStreak: 0,
        history: [
          {
            date: 'legacy-unknown',
            sets: [{ weight: 45, reps: 12, completed: true }],
            maxWeight: 45,
            volumeKg: 540
          }
        ]
      }
    };

    const rebuilt = rebuildVariantWeightsFromHistory({
      sessionLogs: [],
      existingVariantWeights: existing,
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null
    });

    expect(rebuilt['manual_no_snap_no_sem'].history[0].volumeKg).toBe(600);
    expect(rebuilt['manual_no_snap_no_sem'].history[0].volumeSemantics).toBe('unknown');
    expect(rebuilt['manual_no_snap_no_sem'].history[0].manualSnapshot).toBeUndefined();

    expect(rebuilt['manual_no_snap_ponderable'].history[0].volumeKg).toBe(720);
    expect(rebuilt['manual_no_snap_ponderable'].history[0].volumeSemantics).toBe('ponderable');
    expect(rebuilt['manual_no_snap_ponderable'].history[0].manualSnapshot).toBeUndefined();

    expect(rebuilt['legacy_untimed_raw'].history[0].volumeKg).toBe(540);
    expect(rebuilt['legacy_untimed_raw'].history[0].volumeSemantics).toBe('unknown');
    expect(rebuilt['legacy_untimed_raw'].history[0].source).toBeUndefined();
    expect(rebuilt['legacy_untimed_raw'].history[0].timestampMs).toBeUndefined();
    expect(rebuilt['legacy_untimed_raw'].history[0].manualSnapshot).toBeUndefined();
  });

  it('T7 — Snapshot corrotti o invalidi (S3) su sessione o manuale danno 0/unknown senza fallback al catalogo/profilo e senza mutare lo snapshot originale', () => {
    const corruptedNull = null as unknown as ExerciseSemanticSnapshot;
    const corruptedVersion = {
      formulaVersion: 2,
      variantResolved: true,
      volumeSemantics: 'ponderable',
      metricKind: 'weighted_bilateral',
      defaultUnit: 'kg',
      is1RmEligible: true,
      isProgressionEligible: true,
      isWeightedVolumeEligible: true,
      isDynamicBodyweightStrength: false,
      recordedVolumeKg: 500
    } as unknown as ExerciseSemanticSnapshot;
    const corruptedUnknownSemantics = {
      formulaVersion: 1,
      variantResolved: true,
      volumeSemantics: 'unknown',
      metricKind: 'weighted_bilateral',
      defaultUnit: 'kg',
      is1RmEligible: true,
      isProgressionEligible: true,
      isWeightedVolumeEligible: true,
      isDynamicBodyweightStrength: false,
      recordedVolumeKg: 500
    } as unknown as ExerciseSemanticSnapshot;
    const corruptedNegativeVolume = {
      formulaVersion: 1,
      variantResolved: true,
      resolvedVariantId: 'back_squat',
      metricKind: 'weighted_bilateral',
      defaultUnit: 'kg',
      is1RmEligible: true,
      isProgressionEligible: true,
      isWeightedVolumeEligible: true,
      isDynamicBodyweightStrength: false,
      recordedVolumeKg: -50,
      volumeSemantics: 'ponderable'
    } as unknown as ExerciseSemanticSnapshot;
    const corruptedMissingBwBio = {
      formulaVersion: 1,
      variantResolved: true,
      resolvedVariantId: 'push_up',
      metricKind: 'bodyweight_dynamic_strength',
      defaultUnit: 'ripetizioni',
      is1RmEligible: true,
      isProgressionEligible: false,
      isWeightedVolumeEligible: true,
      isDynamicBodyweightStrength: true,
      recordedVolumeKg: 488,
      volumeSemantics: 'ponderable'
    } as unknown as ExerciseSemanticSnapshot;
    const corruptedNonPonderableVolume = {
      formulaVersion: 1,
      variantResolved: true,
      resolvedVariantId: 'plank_isometrico',
      metricKind: 'isometric',
      defaultUnit: 'secondi',
      is1RmEligible: false,
      isProgressionEligible: false,
      isWeightedVolumeEligible: false,
      isDynamicBodyweightStrength: false,
      recordedVolumeKg: 100,
      volumeSemantics: 'non_ponderable'
    } as unknown as ExerciseSemanticSnapshot;

    const s3Session = makeSession({
      id: 'sess_s3_corrupt',
      exerciseLogs: [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true }],
          semanticSnapshot: corruptedNull
        },
        {
          variantId: 'stacco_rumeno',
          variantName: 'Stacco rumeno',
          isFondamentale: false,
          sets: [{ setNumber: 1, targetWeight: 80, actualWeight: 80, targetReps: 8, actualReps: 8, completed: true }],
          semanticSnapshot: corruptedVersion
        },
        {
          variantId: 'panca_piana',
          variantName: 'Panca piana',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 90, actualWeight: 90, targetReps: 5, actualReps: 5, completed: true }],
          semanticSnapshot: corruptedUnknownSemantics
        },
        {
          variantId: 'military_press',
          variantName: 'Military press',
          isFondamentale: false,
          sets: [{ setNumber: 1, targetWeight: 50, actualWeight: 50, targetReps: 5, actualReps: 5, completed: true }],
          semanticSnapshot: corruptedNegativeVolume
        },
        {
          variantId: 'push_up',
          variantName: 'Push-up (piegamenti a terra)',
          isFondamentale: false,
          sets: [{ setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 10, actualReps: 10, completed: true }],
          semanticSnapshot: corruptedMissingBwBio
        },
        {
          variantId: 'plank_isometrico',
          variantName: 'Plank (a terra o zavorrato)',
          isFondamentale: false,
          sets: [{ setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 60, actualReps: 60, completed: true }],
          semanticSnapshot: corruptedNonPonderableVolume
        }
      ]
    });

    // Anche con existing session entry preesistente, S3 non deve usare fallback!
    const existingWithS3ManualAndWarmSession: Record<string, ExerciseVariantStats> = {
      back_squat: {
        variantId: 'back_squat',
        variantName: 'Back squat',
        maxWeightKg: 100,
        lastUsedWeightKg: 100,
        lastUsedReps: 5,
        lastTrainedDate: '2026-11-15T10:00:00.000Z',
        progressionStreak: 0,
        history: [
          {
            date: '2026-11-15T10:00:00.000Z',
            sets: [{ weight: 100, reps: 5, completed: true }],
            maxWeight: 100,
            volumeKg: 500,
            source: 'session',
            sessionId: 'sess_s3_corrupt',
            timestampMs: Date.parse('2026-11-15T10:00:00.000Z')
          },
          {
            date: '2026-11-14T10:00:00.000Z',
            sets: [{ weight: 110, reps: 5, completed: true }],
            maxWeight: 110,
            volumeKg: 550,
            source: 'manual',
            timestampMs: Date.parse('2026-11-14T10:00:00.000Z'),
            manualSnapshot: corruptedNegativeVolume
          }
        ]
      }
    };

    const rebuilt = rebuildVariantWeightsFromHistory({
      sessionLogs: [s3Session],
      existingVariantWeights: existingWithS3ManualAndWarmSession,
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null
    });

    for (const vid of [
      'back_squat',
      'stacco_rumeno',
      'panca_piana',
      'military_press',
      'push_up',
      'plank_isometrico'
    ]) {
      const sessionEntry = rebuilt[vid].history.find(h => h.source === 'session');
      expect(sessionEntry?.volumeKg).toBe(0);
      expect(sessionEntry?.volumeSemantics).toBe('unknown');
    }

    // S3 su manuale: volumeKg 0, volumeSemantics 'unknown', ma manualSnapshot corrotto originale preservato intatto
    const manualS3 = rebuilt['back_squat'].history.find(h => h.source === 'manual')!;
    expect(manualS3.volumeKg).toBe(0);
    expect(manualS3.volumeSemantics).toBe('unknown');
    expect(manualS3.manualSnapshot).toEqual(corruptedNegativeVolume);

    // maxWeightKg / lastUsed / progressionStreak continuano a funzionare regolarmente sui set eseguiti
    expect(rebuilt['back_squat'].maxWeightKg).toBe(110);
    expect(rebuilt['back_squat'].lastUsedWeightKg).toBe(100);
    expect(rebuilt['back_squat'].lastUsedReps).toBe(5);
    expect(rebuilt['back_squat'].progressionStreak).toBe(1);

    // Lo snapshot corrotto su sessionLogs originale non è mutato
    expect(s3Session.exerciseLogs[0].semanticSnapshot).toBeNull();
    expect(s3Session.exerciseLogs[3].semanticSnapshot).toEqual(corruptedNegativeVolume);
  });

  it('T8 — Idempotenza multi-pass su dataset misto S1, S2 e S3', () => {
    const squatVar = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'back_squat')!;
    const dbBenchVar = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'panca_manubri')!;
    const plankVar = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'plank_isometrico')!;

    const s1 = makeSession({
      id: 'sess_mix_1',
      date: '2026-11-18T10:00:00.000Z',
      startTime: Date.parse('2026-11-18T10:00:00.000Z'),
      endTime: Date.parse('2026-11-18T10:45:00.000Z'),
      exerciseLogs: [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true }],
          semanticSnapshot: buildExerciseSemanticSnapshot({
            item: {
              variantId: 'back_squat',
              variantName: 'Back squat',
              sets: [{ setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true }]
            },
            variants: [squatVar],
            userProfile: DEFAULT_PROFILE
          })
        },
        {
          variantId: 'plank_isometrico',
          variantName: 'Plank (a terra o zavorrato)',
          isFondamentale: false,
          sets: [{ setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 60, actualReps: 60, completed: true }],
          semanticSnapshot: buildExerciseSemanticSnapshot({
            item: {
              variantId: 'plank_isometrico',
              variantName: 'Plank (a terra o zavorrato)',
              sets: [{ setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 60, actualReps: 60, completed: true }]
            },
            variants: [plankVar],
            userProfile: DEFAULT_PROFILE
          })
        },
        {
          variantId: 'cold_legacy_var',
          variantName: 'Cold Legacy',
          isFondamentale: false,
          sets: [{ setNumber: 1, targetWeight: 40, actualWeight: 40, targetReps: 10, actualReps: 10, completed: true }]
        }
      ]
    });

    const warmLegacySession = makeSession({
      id: 'sess_mix_warm',
      date: '2026-10-05T10:00:00.000Z',
      startTime: Date.parse('2026-10-05T10:00:00.000Z'),
      endTime: Date.parse('2026-10-05T10:30:00.000Z'),
      exerciseLogs: [
        {
          variantId: 'panca_manubri',
          variantName: 'Panca piana con manubri',
          isFondamentale: false,
          sets: [{ setNumber: 1, targetWeight: 22, actualWeight: 22, targetReps: 8, actualReps: 8, completed: true }]
        }
      ]
    });

    const initialWeights: Record<string, ExerciseVariantStats> = {
      panca_manubri: {
        variantId: 'panca_manubri',
        variantName: 'Panca piana con manubri',
        maxWeightKg: 22,
        lastUsedWeightKg: 22,
        lastUsedReps: 8,
        lastTrainedDate: '2026-10-05T10:00:00.000Z',
        progressionStreak: 1,
        history: [
          {
            date: '2026-10-05T10:00:00.000Z',
            sets: [{ weight: 22, reps: 8, completed: true }],
            maxWeight: 22,
            volumeKg: 176,
            source: 'session',
            sessionId: 'sess_mix_warm',
            timestampMs: Date.parse('2026-10-05T10:00:00.000Z')
          },
          {
            date: '2026-11-17T10:00:00.000Z',
            sets: [{ weight: 24, reps: 8, completed: true }],
            maxWeight: 24,
            volumeKg: 999,
            source: 'manual',
            timestampMs: Date.parse('2026-11-17T10:00:00.000Z'),
            manualSnapshot: null as unknown as ExerciseSemanticSnapshot // S3
          },
          {
            date: 'legacy-unknown',
            sets: [{ weight: 18, reps: 10, completed: true }],
            maxWeight: 18,
            volumeKg: 180
          }
        ]
      }
    };

    const pass1 = rebuildVariantWeightsFromHistory({
      sessionLogs: [s1, warmLegacySession],
      existingVariantWeights: initialWeights,
      variants: [dbBenchVar],
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null
    });
    const pass2 = rebuildVariantWeightsFromHistory({
      sessionLogs: [s1, warmLegacySession],
      existingVariantWeights: pass1,
      variants: [dbBenchVar],
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null
    });
    const pass3 = rebuildVariantWeightsFromHistory({
      sessionLogs: [s1, warmLegacySession],
      existingVariantWeights: pass2,
      variants: [dbBenchVar],
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null
    });

    expect(pass2).toEqual(pass1);
    expect(pass3).toEqual(pass1);
    expect(pass1['panca_manubri'].history[0].volumeKg).toBe(0); // S3 manual
    expect(pass1['panca_manubri'].history[0].volumeSemantics).toBe('unknown');
    expect(pass1['panca_manubri'].history[1].volumeKg).toBe(176); // S2 warm session
    expect(pass1['panca_manubri'].history[1].volumeSemantics).toBe('unknown');
    expect(pass1['panca_manubri'].history[2].volumeKg).toBe(180); // untimed legacy
    expect(pass1['cold_legacy_var'].history[0].volumeKg).toBe(0);
    expect(pass1['cold_legacy_var'].history[0].volumeSemantics).toBe('unknown');
  });

  it('T9 — Semantica kg_lato non moltiplica mai x2 in S1 e in S2 warm', () => {
    const dbBenchVar = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'panca_manubri')!;

    const s1DbBench = makeSession({
      id: 'sess_kglato_s1',
      date: '2026-11-18T10:00:00.000Z',
      startTime: Date.parse('2026-11-18T10:00:00.000Z'),
      endTime: Date.parse('2026-11-18T10:30:00.000Z'),
      exerciseLogs: [
        {
          variantId: 'panca_manubri',
          variantName: 'Panca piana con manubri',
          isFondamentale: false,
          sets: [
            { setNumber: 1, targetWeight: 24, actualWeight: 24, targetReps: 8, actualReps: 8, completed: true }
          ],
          semanticSnapshot: buildExerciseSemanticSnapshot({
            item: {
              variantId: 'panca_manubri',
              variantName: 'Panca piana con manubri',
              sets: [{ setNumber: 1, targetWeight: 24, actualWeight: 24, targetReps: 8, actualReps: 8, completed: true }]
            },
            variants: [dbBenchVar],
            userProfile: DEFAULT_PROFILE
          })
        }
      ]
    });

    const evalDbBench = evaluateVariantInSession(
      s1DbBench,
      'panca_manubri',
      [],
      DEFAULT_PROFILE
    );
    expect(evalDbBench.volumeKg).toBe(192);
    expect(evalDbBench.volumeSemantics).toBe('ponderable');
  });

  it('T10 — Blocchi multipli per la stessa variante in una seduta applicano S1/S2/S3 in modo rigoroso', () => {
    const squatVar = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'back_squat')!;
    const plankVar = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'plank_isometrico')!;

    // 1. Due blocchi S1 validi ponderabili -> somma recordedVolumeKg
    const multiS1Ponderable = makeSession({
      id: 'sess_multi_s1',
      exerciseLogs: [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true }],
          semanticSnapshot: buildExerciseSemanticSnapshot({
            item: {
              variantId: 'back_squat',
              variantName: 'Back squat',
              sets: [{ setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true }]
            },
            variants: [squatVar],
            userProfile: DEFAULT_PROFILE
          })
        },
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 80, actualWeight: 80, targetReps: 5, actualReps: 5, completed: true }],
          semanticSnapshot: buildExerciseSemanticSnapshot({
            item: {
              variantId: 'back_squat',
              variantName: 'Back squat',
              sets: [{ setNumber: 1, targetWeight: 80, actualWeight: 80, targetReps: 5, actualReps: 5, completed: true }]
            },
            variants: [squatVar],
            userProfile: DEFAULT_PROFILE
          })
        }
      ]
    });
    const evalMultiS1 = evaluateVariantInSession(multiS1Ponderable, 'back_squat', [], DEFAULT_PROFILE);
    expect(evalMultiS1.volumeKg).toBe(900);
    expect(evalMultiS1.volumeSemantics).toBe('ponderable');

    // 2. Un blocco S1 valido + un blocco S3 corrotto -> S3 prevale (0, unknown)
    const multiS1PlusS3 = makeSession({
      id: 'sess_multi_s1_s3',
      exerciseLogs: [
        multiS1Ponderable.exerciseLogs[0],
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 80, actualWeight: 80, targetReps: 5, actualReps: 5, completed: true }],
          semanticSnapshot: { formulaVersion: 99 } as unknown as ExerciseSemanticSnapshot
        }
      ]
    });
    const evalMultiS1S3 = evaluateVariantInSession(multiS1PlusS3, 'back_squat', [], DEFAULT_PROFILE);
    expect(evalMultiS1S3.volumeKg).toBe(0);
    expect(evalMultiS1S3.volumeSemantics).toBe('unknown');

    // 3. Un blocco S1 valido + un blocco S2 privo di snapshot -> misto S1+S2 restituisce 0, unknown
    const multiS1PlusS2 = makeSession({
      id: 'sess_multi_s1_s2',
      exerciseLogs: [
        multiS1Ponderable.exerciseLogs[0],
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 80, actualWeight: 80, targetReps: 5, actualReps: 5, completed: true }]
        }
      ]
    });
    const evalMultiS1S2 = evaluateVariantInSession(multiS1PlusS2, 'back_squat', [], DEFAULT_PROFILE);
    expect(evalMultiS1S2.volumeKg).toBe(0);
    expect(evalMultiS1S2.volumeSemantics).toBe('unknown');

    // 4. Blocco 1 eseguito (S1 valid non_ponderable) + Blocco 2 non completato -> non_ponderable, 0
    const nonPonderablePartial = makeSession({
      id: 'sess_multi_np',
      exerciseLogs: [
        {
          variantId: 'plank_isometrico',
          variantName: 'Plank (a terra o zavorrato)',
          isFondamentale: false,
          sets: [{ setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 60, actualReps: 60, completed: true }],
          semanticSnapshot: buildExerciseSemanticSnapshot({
            item: {
              variantId: 'plank_isometrico',
              variantName: 'Plank (a terra o zavorrato)',
              sets: [{ setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 60, actualReps: 60, completed: true }]
            },
            variants: [plankVar],
            userProfile: DEFAULT_PROFILE
          })
        },
        {
          variantId: 'plank_isometrico',
          variantName: 'Plank (a terra o zavorrato)',
          isFondamentale: false,
          sets: [{ setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 60, actualReps: 0, completed: false }]
        }
      ]
    });
    const evalNp = evaluateVariantInSession(nonPonderablePartial, 'plank_isometrico', [], DEFAULT_PROFILE);
    expect(evalNp.executed).toBe(true);
    expect(evalNp.volumeKg).toBe(0);
    expect(evalNp.volumeSemantics).toBe('non_ponderable');
  });

  it('T11 — Nessuna regressione su resetAllPRs, deleteSessionLog, progressionStreak, Estimated 1RM e latestEstimated1RM legacy', () => {
    let workoutRef!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      workoutRef = useWorkout();
      return null;
    };
    renderWithProviders(<Probe />);

    // Registra due sedute in progressione su back_squat
    act(() => {
      startActiveSessionWithLogs(
        workoutRef,
        [
          {
            variantId: 'back_squat',
            variantName: 'Back squat',
            isFondamentale: true,
            sets: [{ setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true }]
          }
        ],
        Date.parse('2026-11-16T10:00:00.000Z'),
        'sess_reg_1'
      );
    });
    act(() => {
      workoutRef.finishWorkout();
    });

    act(() => {
      startActiveSessionWithLogs(
        workoutRef,
        [
          {
            variantId: 'back_squat',
            variantName: 'Back squat',
            isFondamentale: true,
            sets: [{ setNumber: 1, targetWeight: 110, actualWeight: 110, targetReps: 5, actualReps: 5, completed: true }]
          }
        ],
        Date.parse('2026-11-18T10:00:00.000Z'),
        'sess_reg_2'
      );
    });
    act(() => {
      workoutRef.finishWorkout();
    });

    expect(workoutRef.variantWeights['back_squat'].progressionStreak).toBe(2);
    expect(workoutRef.variantWeights['back_squat'].maxWeightKg).toBe(110);

    const squatVar = workoutRef.variants.find(v => v.id === 'back_squat')!;
    expect(getBestEstimated1RMFromStats(workoutRef.variantWeights['back_squat'], squatVar, DEFAULT_PROFILE, null)).toBe(
      128.3
    );

    // Cancella l'ultima seduta: progressionStreak e maxWeight si riallineano alla seduta sopravvissuta
    act(() => {
      workoutRef.deleteSessionLog('sess_reg_2');
    });
    expect(workoutRef.variantWeights['back_squat'].progressionStreak).toBe(1);
    expect(workoutRef.variantWeights['back_squat'].maxWeightKg).toBe(100);
    expect(workoutRef.variantWeights['back_squat'].history).toHaveLength(1);

    // resetAllPRs azzera variantWeights preservando sessionLogs e rispettando prsResetAt
    act(() => {
      workoutRef.resetAllPRs();
    });
    expect(workoutRef.variantWeights).toEqual({});
    expect(workoutRef.sessionLogs).toHaveLength(1);
    expect(workoutRef.prsResetAt).not.toBeNull();
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEYS.VARIANT_WEIGHTS) || '{}')).toEqual({});
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEYS.SESSION_LOGS) || '[]')).toHaveLength(1);

    // Verifica reconcileActiveProgressionAfterSessionDelete su variante legacy non risolta
    const plan: ActiveProgressionPlan = {
      id: 'prog_a22_reg',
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
          variantId: 'missing_legacy_lift',
          variantName: 'Variante Sparita',
          current1RM: 90,
          target1RM: 100,
          stepKg: 2.5,
          latestEstimated1RM: 105
        }
      ],
      completedSessions: [
        {
          sessionId: 'sess_reg_1',
          date: '2026-11-16T10:00:00.000Z',
          weekNumber: 1,
          dayInWeek: 1,
          adherencePct: 100,
          liftsSummary: []
        }
      ]
    };
    const reconciled = reconcileActiveProgressionAfterSessionDelete(
      plan,
      'sess_reg_1',
      INITIAL_EXERCISE_VARIANTS
    )!;
    expect(reconciled.lifts[0].latestEstimated1RM).toBe(105);
  });
});
