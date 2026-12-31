import { describe, expect, it } from 'vitest';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { analyzeMetconContext } from '../utils/metconContextAnalyzer';
import { bridgeMetconContextAnalysis } from '../utils/metconContextBridge';
import {
  buildMetconMovementSemanticSnapshot,
  buildUnresolvedMetconMovementSnapshot,
} from '../utils/metconSemanticSnapshot';
import type { MetconContextAnalysis } from '../types/metconContext';
import type { WorkoutRoutine, WorkoutSessionLog } from '../types/workout';

function makeExecutedSession(
  overrides?: Partial<WorkoutSessionLog>
): WorkoutSessionLog {
  return {
    id: 'session_exec_1',
    routineId: 'routine_1',
    routineTitle: 'Full Body A',
    date: '2026-12-20',
    startTime: 1700000000000,
    durationSec: 2700,
    completed: false,
    exerciseLogs: [
      {
        variantId: 'back_squat',
        variantName: 'Back Squat',
        isFondamentale: true,
        sets: [
          {
            setNumber: 1,
            targetWeight: 100,
            actualWeight: 100,
            targetReps: 5,
            actualReps: 5,
            completed: true,
          },
          {
            setNumber: 2,
            targetWeight: 100,
            actualWeight: 100,
            targetReps: 5,
            actualReps: 5,
            completed: true,
          },
        ],
      },
      {
        variantId: 'panca_manubri',
        variantName: 'Panca piana con manubri',
        isFondamentale: true,
        sets: [
          {
            setNumber: 1,
            targetWeight: 20,
            actualWeight: 20,
            targetReps: 10,
            actualReps: 10,
            completed: true,
          },
        ],
      },
    ],
    totalActualRestSec: 180,
    averageRestSec: 90,
    restPeriods: [],
    ...overrides,
  };
}

function makePlannedRoutine(overrides?: Partial<WorkoutRoutine>): WorkoutRoutine {
  return {
    id: 'routine_plan_1',
    title: 'Scheda Forza',
    dayLabel: 'Lunedì',
    dayKey: 'lun',
    orderCode: 'A - B',
    subtitle: 'Squat e spinte',
    description: 'Seduta pianificata',
    superSets: [
      {
        id: 'ss_1',
        code: 'A',
        title: 'A',
        targetRounds: 3,
        restBetweenRoundsSec: 90,
        primary: {
          variantId: 'back_squat',
          label: 'Back Squat',
          targetSets: 3,
          targetReps: '5',
          targetRepsNum: 5,
          type: 'fondamentale',
        },
        secondary: {
          variantId: 'push_up',
          label: 'Push-up',
          targetSets: 3,
          targetReps: '12',
          targetRepsNum: 12,
          type: 'metabolico',
        },
      },
    ],
    ...overrides,
  };
}

describe('M.3.2.9.2 — ContextBridge', () => {
  it('gestisce contextAnalysis assente in standalone come missing_analysis senza lavoro pregresso', () => {
    const bridged = bridgeMetconContextAnalysis({
      requestedMode: 'standalone',
      contextAnalysis: null,
    });
    expect(bridged.status).toBe('missing_analysis');
    expect(bridged.requestedMode).toBe('standalone');
    expect(bridged.sourceMode).toBeNull();
    expect(bridged.completeness).toBe('missing');
    expect(bridged.hasObservablePriorWork).toBe(false);
    expect(bridged.patternExposures).toEqual([]);
    expect(bridged.muscleExposures).toEqual([]);
    expect(bridged.observableVolume).toBeNull();
    expect(bridged.cardio).toBeNull();
    expect(bridged.metcon).toBeNull();
    expect(bridged.equipmentContext).toBeNull();
    expect(bridged.diagnostics.some(d => d.code === 'context_analysis_missing')).toBe(
      true
    );
  });

  it('gestisce contextAnalysis assente in executed/planned con hasObservablePriorWork null e warning', () => {
    for (const mode of ['executed', 'planned'] as const) {
      const bridged = bridgeMetconContextAnalysis({
        requestedMode: mode,
      });
      expect(bridged.status).toBe('missing_analysis');
      expect(bridged.hasObservablePriorWork).toBeNull();
      expect(
        bridged.diagnostics.some(
          d => d.code === 'context_analysis_missing' && d.severity === 'warning'
        )
      ).toBe(true);
    }
  });

  it('blocca disallineamento di modalità senza esporre alcuna esposizione incompatibile', () => {
    const plannedAnalysis = analyzeMetconContext(
      { mode: 'planned', routine: makePlannedRoutine() },
      INITIAL_EXERCISE_VARIANTS
    );
    const mismatchExec = bridgeMetconContextAnalysis({
      requestedMode: 'executed',
      contextAnalysis: plannedAnalysis,
    });
    expect(mismatchExec.status).toBe('mode_mismatch');
    expect(mismatchExec.requestedMode).toBe('executed');
    expect(mismatchExec.sourceMode).toBe('planned');
    expect(mismatchExec.hasObservablePriorWork).toBeNull();
    expect(mismatchExec.patternExposures).toEqual([]);
    expect(mismatchExec.muscleExposures).toEqual([]);
    expect(mismatchExec.observableVolume).toBeNull();
    expect(mismatchExec.cardio).toBeNull();
    expect(mismatchExec.metcon).toBeNull();
    expect(mismatchExec.equipmentContext).toBeNull();
    expect(mismatchExec.contextualConditions.declaredLimitations).toEqual([]);
    expect(
      mismatchExec.diagnostics.some(d => d.code === 'context_mode_mismatch')
    ).toBe(true);

    const execAnalysis = analyzeMetconContext(
      { mode: 'executed', session: makeExecutedSession() },
      INITIAL_EXERCISE_VARIANTS
    );
    const mismatchStandalone = bridgeMetconContextAnalysis({
      requestedMode: 'standalone',
      contextAnalysis: execAnalysis,
    });
    expect(mismatchStandalone.status).toBe('mode_mismatch');
    expect(mismatchStandalone.patternExposures).toEqual([]);
  });

  it('rifiuta strutture invalide o sourceKind invalid_source senza esporre dati', () => {
    const malformed = bridgeMetconContextAnalysis({
      requestedMode: 'executed',
      contextAnalysis: {} as MetconContextAnalysis,
    });
    expect(malformed.status).toBe('invalid_analysis');
    expect(malformed.hasObservablePriorWork).toBeNull();
    expect(malformed.patternExposures).toEqual([]);

    const invalidSourceAnalysis = analyzeMetconContext(
      { mode: 'executed', session: null as unknown as WorkoutSessionLog },
      INITIAL_EXERCISE_VARIANTS
    );
    const invalidBridged = bridgeMetconContextAnalysis({
      requestedMode: 'executed',
      contextAnalysis: invalidSourceAnalysis,
    });
    expect(invalidBridged.status).toBe('invalid_analysis');
    expect(invalidBridged.patternExposures).toEqual([]);
    expect(invalidBridged.observableVolume).toBeNull();
  });

  it('mantiene separati executed e planned e preserva distinzione kg vs kg_lato', () => {
    const execAnalysis = analyzeMetconContext(
      { mode: 'executed', session: makeExecutedSession() },
      INITIAL_EXERCISE_VARIANTS
    );
    const execBridged = bridgeMetconContextAnalysis({
      requestedMode: 'executed',
      contextAnalysis: execAnalysis,
    });
    expect(execBridged.status).toBe('ready');
    expect(execBridged.hasObservablePriorWork).toBe(true);
    expect(execBridged.observableVolume?.setsCompleted).toBe(3);
    expect(execBridged.observableVolume?.setsPlanned).toBeNull();
    expect(execBridged.observableVolume?.loadByUnit.kgTonnage).toBe(1000);
    expect(execBridged.observableVolume?.loadByUnit.kgPerSideTonnage).toBe(200);
    expect(execBridged.observableVolume?.repsByUnitExecuted.kg).toBe(10);
    expect(execBridged.observableVolume?.repsByUnitExecuted.kg_lato).toBe(10);
    expect(execBridged.observableVolume?.repsByUnitPlanned.kg).toBeNull();
    for (const p of execBridged.patternExposures) {
      expect(p.plannedSets).toBeNull();
      expect(p.primaryPlannedSets).toBeNull();
      expect(p.secondaryPlannedSets).toBeNull();
    }

    const planAnalysis = analyzeMetconContext(
      { mode: 'planned', routine: makePlannedRoutine() },
      INITIAL_EXERCISE_VARIANTS
    );
    const planBridged = bridgeMetconContextAnalysis({
      requestedMode: 'planned',
      contextAnalysis: planAnalysis,
    });
    expect(planBridged.status).toBe('ready');
    expect(planBridged.hasObservablePriorWork).toBe(true);
    expect(planBridged.observableVolume?.setsCompleted).toBeNull();
    expect(planBridged.observableVolume?.setsPlanned).toBe(6);
    expect(planBridged.observableVolume?.loadByUnit.kgTonnage).toBeNull();
    expect(planBridged.observableVolume?.loadByUnit.kgPerSideTonnage).toBeNull();
    for (const p of planBridged.patternExposures) {
      expect(p.completedSets).toBeNull();
      expect(p.primaryCompletedSets).toBeNull();
      expect(p.secondaryCompletedSets).toBeNull();
    }
  });

  it('preserva esplicitamente la differenza tra 0 e null', () => {
    const session = makeExecutedSession({
      exerciseLogs: [
        {
          variantId: 'back_squat',
          variantName: 'Back Squat',
          isFondamentale: true,
          sets: [
            {
              setNumber: 1,
              targetWeight: 0,
              actualWeight: 0,
              targetReps: 5,
              actualReps: 0,
              completed: true,
            },
          ],
        },
      ],
      metconLog: {
        title: 'Test 0',
        type: 'amrap',
        movements: [],
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        sensations: '',
        executionStatus: 'completed',
      },
    });
    const analysis = analyzeMetconContext(
      { mode: 'executed', session },
      INITIAL_EXERCISE_VARIANTS
    );
    const bridged = bridgeMetconContextAnalysis({
      requestedMode: 'executed',
      contextAnalysis: analysis,
    });
    expect(bridged.metcon?.roundsCompleted).toBe(0);
    expect(bridged.metcon?.partialReps).toBe(0);
    expect(bridged.metcon?.elapsedTimeSec).toBe(0);
    expect(bridged.observableVolume?.secondsExecuted).toBeNull();
    expect(bridged.observableVolume?.metersExecuted).toBeNull();
    expect(bridged.observableVolume?.caloriesExecuted).toBeNull();
    expect(bridged.observableVolume?.setsPlanned).toBeNull();
  });

  it('preserva integralmente gli snapshot S1-R, S1-U, S2 e S3 senza consultare il catalogo vivo', () => {
    const s1rSnapshot = buildMetconMovementSemanticSnapshot({
      variantId: 'kb_swing',
      name: 'KB Swing',
      variants: INITIAL_EXERCISE_VARIANTS,
    });
    const s1uSnapshot = buildUnresolvedMetconMovementSnapshot({
      originalVariantId: 'back_squat',
      originalName: 'Back Squat Custom',
    });

    const session = makeExecutedSession({
      exerciseLogs: [],
      metconLog: {
        title: 'Mixed Snapshot WOD',
        type: 'amrap',
        roundsCompleted: 3,
        partialReps: 4,
        elapsedTimeSec: 600,
        sensations: 'intenso',
        executionStatus: 'completed',
        movements: [
          {
            variantId: 'kb_swing',
            name: 'KB Swing',
            repsOrDist: '15 rip',
            semanticSnapshot: s1rSnapshot,
          },
          {
            variantId: 'back_squat',
            name: 'Back Squat Custom',
            repsOrDist: '10 rip',
            semanticSnapshot: s1uSnapshot,
          },
          {
            variantId: 'air_squat',
            name: 'Air Squat Legacy',
            repsOrDist: '20 rip',
            // S2: missing snapshot
          },
          {
            variantId: 'row_cardio',
            name: 'Vogatore Corrotto',
            repsOrDist: '250 m',
            // S3: invalid snapshot
            semanticSnapshot: { formulaVersion: 99 } as never,
          },
        ],
      },
    });

    const analysis = analyzeMetconContext(
      { mode: 'executed', session },
      INITIAL_EXERCISE_VARIANTS
    );
    const bridged = bridgeMetconContextAnalysis({
      requestedMode: 'executed',
      contextAnalysis: analysis,
    });

    expect(bridged.metcon?.snapshotDistribution).toEqual({
      total: 4,
      resolvedCount: 1,
      unresolvedCount: 1,
      legacyMissingCount: 1,
      invalidCount: 1,
    });
    expect(bridged.dataQuality.hasIncompleteOrUnresolvedSnapshots).toBe(true);

    const byName = new Map(bridged.metcon!.movements.map(m => [m.name, m]));

    const s1r = byName.get('KB Swing')!;
    expect(s1r.snapshotCategory).toBe('S1-R');
    expect(s1r.primaryPattern).not.toBeNull();
    expect(s1r.primaryMuscleGroup).not.toBeNull();

    const s1u = byName.get('Back Squat Custom')!;
    expect(s1u.snapshotCategory).toBe('S1-U');
    expect(s1u.primaryPattern).toBeNull();
    expect(s1u.primaryMuscleGroup).toBeNull();
    expect(s1u.jointImpact).toBeNull();

    const s2 = byName.get('Air Squat Legacy')!;
    expect(s2.snapshotCategory).toBe('S2');
    expect(s2.primaryPattern).toBeNull();
    expect(s2.primaryMuscleGroup).toBeNull();

    const s3 = byName.get('Vogatore Corrotto')!;
    expect(s3.snapshotCategory).toBe('S3');
    expect(s3.primaryPattern).toBeNull();
    expect(s3.snapshotError).not.toBeNull();
  });

  it('non legge explanation e non fa parsing delle note libere', () => {
    const analysisA = analyzeMetconContext(
      {
        mode: 'executed',
        session: makeExecutedSession(),
        context: {
          notes: ['no_high_impact playedVolleyballFriday evitare squat'],
          declaredLimitations: [],
        },
      },
      INITIAL_EXERCISE_VARIANTS
    );
    const analysisB: MetconContextAnalysis = {
      ...analysisA,
      explanation: 'TESTO COMPLETAMENTE DIVERSO CON NO_HIGH_IMPACT',
    };

    const bridgedA = bridgeMetconContextAnalysis({
      requestedMode: 'executed',
      contextAnalysis: analysisA,
    });
    const bridgedB = bridgeMetconContextAnalysis({
      requestedMode: 'executed',
      contextAnalysis: analysisB,
    });

    expect(bridgedA).toEqual(bridgedB);
    expect(bridgedA.contextualConditions.declaredLimitations).toEqual([]);
    expect(bridgedA.contextualConditions.hasFreeTextNotes).toBe(true);
    expect(bridgedA.contextualConditions.playedVolleyballFriday).toBeNull();
  });

  it('mantiene ordinamento canonico, congela output e non muta input', () => {
    const analysis = analyzeMetconContext(
      {
        mode: 'executed',
        session: makeExecutedSession(),
        context: {
          declaredLimitations: ['Z_limit', 'a_limit', 'A_limit'],
          availableEquipment: ['vogatore', 'air_bike'],
          availableEnvironment: ['wall_target', 'linear_space'],
        },
      },
      INITIAL_EXERCISE_VARIANTS
    );

    const bridged = bridgeMetconContextAnalysis({
      requestedMode: 'executed',
      contextAnalysis: analysis,
    });

    expect(Object.isFrozen(analysis)).toBe(false);
    expect(Object.isFrozen(bridged)).toBe(true);
    expect(Object.isFrozen(bridged.patternExposures)).toBe(true);
    expect(bridged.contextualConditions.declaredLimitations).toEqual([
      'a_limit',
      'z_limit',
    ]);
    expect(bridged.equipmentContext?.declaredAvailable).toEqual([
      'air_bike',
      'vogatore',
    ]);
    expect(bridged.equipmentContext?.environmentAvailable).toEqual([
      'linear_space',
      'wall_target',
    ]);

    const patternOrder = bridged.patternExposures.map(p => p.pattern);
    expect(patternOrder).toEqual([...patternOrder].sort());
  });

  it('M.3.2.9.2.1 — rifiuta elementi invalidi in exercises, movementPatterns, muscleGroups, cardio e metcon senza eccezioni', () => {
    const baseAnalysis = analyzeMetconContext(
      { mode: 'executed', session: makeExecutedSession() },
      INITIAL_EXERCISE_VARIANTS
    );
    const cloneBase = (): Record<string, unknown> =>
      JSON.parse(JSON.stringify(baseAnalysis)) as Record<string, unknown>;

    // exercises con elemento null
    const badExercise = cloneBase();
    badExercise.exercises = [null];
    expect(() =>
      bridgeMetconContextAnalysis({
        requestedMode: 'executed',
        contextAnalysis: badExercise as unknown as MetconContextAnalysis,
      })
    ).not.toThrow();
    const resBadEx = bridgeMetconContextAnalysis({
      requestedMode: 'executed',
      contextAnalysis: badExercise as unknown as MetconContextAnalysis,
    });
    expect(resBadEx.status).toBe('invalid_analysis');
    expect(resBadEx.patternExposures).toEqual([]);
    expect(resBadEx.observableVolume).toBeNull();

    // movementPatterns.items con elemento invalido
    const badPattern = cloneBase();
    badPattern.movementPatterns = {
      unclassifiedExerciseCount: 0,
      items: [{ pattern: 'pattern_inesistente', exerciseCount: 1 }],
    };
    const resBadPat = bridgeMetconContextAnalysis({
      requestedMode: 'executed',
      contextAnalysis: badPattern as unknown as MetconContextAnalysis,
    });
    expect(resBadPat.status).toBe('invalid_analysis');
    expect(resBadPat.patternExposures).toEqual([]);

    // muscleGroups.items con elemento invalido (primaryVolume null)
    const badMuscle = cloneBase();
    const firstMuscle = (
      badMuscle.muscleGroups as { items: Record<string, unknown>[] }
    ).items[0];
    firstMuscle.primaryVolume = null;
    const resBadMus = bridgeMetconContextAnalysis({
      requestedMode: 'executed',
      contextAnalysis: badMuscle as unknown as MetconContextAnalysis,
    });
    expect(resBadMus.status).toBe('invalid_analysis');
    expect(resBadMus.muscleExposures).toEqual([]);

    // cardio.activities con elemento invalido
    const badCardio = cloneBase();
    badCardio.cardio = {
      excludedPlannedOrSkippedCount: 0,
      sessionHeartRate: null,
      activities: [{ status: 'completed', equipment: 123 }],
    };
    const resBadCardio = bridgeMetconContextAnalysis({
      requestedMode: 'executed',
      contextAnalysis: badCardio as unknown as MetconContextAnalysis,
    });
    expect(resBadCardio.status).toBe('invalid_analysis');
    expect(resBadCardio.cardio).toBeNull();

    // metcon.movements con elemento invalido (struttura mancante)
    const badMetcon = cloneBase();
    (badMetcon.metcon as Record<string, unknown>).movements = [
      { name: 'Movimento Rotto' },
    ];
    const resBadMetcon = bridgeMetconContextAnalysis({
      requestedMode: 'executed',
      contextAnalysis: badMetcon as unknown as MetconContextAnalysis,
    });
    expect(resBadMetcon.status).toBe('invalid_analysis');
    expect(resBadMetcon.metcon).toBeNull();

    // metcon.movements con semantics S1-R invalido (pattern non riconosciuto)
    const badSemantics = cloneBase();
    (badSemantics.metcon as Record<string, unknown>).movements = [
      {
        name: 'Movimento',
        repsOrDist: '10 rip',
        variantId: 'kb_swing',
        snapshotStatus: 'resolved',
        snapshotCategory: 'S1-R',
        semantics: {
          variantResolved: true,
          primaryPattern: 'flying_kick',
        },
      },
    ];
    const resBadSem = bridgeMetconContextAnalysis({
      requestedMode: 'executed',
      contextAnalysis: badSemantics as unknown as MetconContextAnalysis,
    });
    expect(resBadSem.status).toBe('invalid_analysis');
    expect(resBadSem.metcon).toBeNull();
  });

  it('M.3.2.9.2.1 — rifiuta strutture annidate obbligatorie mancanti senza esposizioni parziali', () => {
    const baseAnalysis = analyzeMetconContext(
      { mode: 'executed', session: makeExecutedSession() },
      INITIAL_EXERCISE_VARIANTS
    );
    const cloneBase = (): Record<string, unknown> =>
      JSON.parse(JSON.stringify(baseAnalysis)) as Record<string, unknown>;

    const missingCases: Array<(obj: Record<string, unknown>) => void> = [
      obj => {
        delete (obj.observableVolume as Record<string, unknown>).loadByUnit;
      },
      obj => {
        delete (obj.observableVolume as Record<string, unknown>).repsByUnit;
      },
      obj => {
        delete (obj.metcon as Record<string, unknown>).classificationSummary;
      },
      obj => {
        delete (obj.identity as Record<string, unknown>).limitations;
      },
      obj => {
        (obj.dataQuality as Record<string, unknown>).warnings = [null];
      },
      obj => {
        (obj.contextualConditions as Record<string, unknown>).declaredLimitations = [42];
      },
      obj => {
        (obj.equipment as Record<string, unknown>).usedInContext = [null];
      },
    ];

    for (const mutate of missingCases) {
      const candidate = cloneBase();
      mutate(candidate);
      const bridged = bridgeMetconContextAnalysis({
        requestedMode: 'executed',
        contextAnalysis: candidate as unknown as MetconContextAnalysis,
      });
      expect(bridged.status).toBe('invalid_analysis');
      expect(bridged.hasObservablePriorWork).toBeNull();
      expect(bridged.patternExposures).toEqual([]);
      expect(bridged.muscleExposures).toEqual([]);
      expect(bridged.observableVolume).toBeNull();
      expect(bridged.cardio).toBeNull();
      expect(bridged.metcon).toBeNull();
      expect(bridged.equipmentContext).toBeNull();
      expect(
        bridged.diagnostics.some(d => d.code === 'context_analysis_invalid')
      ).toBe(true);
    }
  });

  it('M.3.2.9.2.1 — accetta una struttura valida con campi opzionali/nullable nulli', () => {
    const analysis = analyzeMetconContext(
      {
        mode: 'executed',
        session: makeExecutedSession({
          exerciseLogs: [],
          cardioLog: undefined,
          metconLog: undefined,
          fatigueAdjustmentsApplied: undefined,
        }),
      },
      INITIAL_EXERCISE_VARIANTS
    );
    expect(analysis.cardio.sessionHeartRate).toBeNull();
    expect(analysis.equipment.declaredAvailable).toBeNull();
    expect(analysis.equipment.environmentAvailable).toBeNull();
    expect(analysis.equipment.presetId).toBeNull();
    expect(analysis.metcon.title).toBeNull();
    expect(analysis.metcon.type).toBeNull();
    expect(analysis.metcon.executionStatus).toBeNull();
    expect(analysis.contextualConditions.playedVolleyballFriday).toBeNull();

    const nullableOverride: MetconContextAnalysis = {
      ...analysis,
      identity: {
        ...analysis.identity,
        sourceId: null,
        sourceTitle: null,
      },
      observableVolume: {
        ...analysis.observableVolume,
        setsCompleted: null,
        setsPlanned: null,
        secondsExecuted: null,
        secondsPlanned: null,
        metersExecuted: null,
        caloriesExecuted: null,
      },
    };

    const bridged = bridgeMetconContextAnalysis({
      requestedMode: 'executed',
      contextAnalysis: nullableOverride,
    });
    expect(bridged.status).not.toBe('invalid_analysis');
    expect(bridged.status).toBe('ready');
    expect(bridged.sourceId).toBeNull();
    expect(bridged.sourceTitle).toBeNull();
    expect(bridged.cardio?.sessionHeartRate).toBeNull();
    expect(bridged.equipmentContext?.declaredAvailable).toBeNull();
  });

  it('M.3.2.9.2.1.1 — valida integralmente i campi obbligatori S1-R e la corrispondenza snapshotCategory/snapshotStatus/semantics', () => {
    const validS1RSnapshot = buildMetconMovementSemanticSnapshot({
      variantId: 'kb_swing',
      name: 'KB Swing',
      variants: INITIAL_EXERCISE_VARIANTS,
    });
    expect(validS1RSnapshot.variantResolved).toBe(true);

    const buildAnalysisWithMovement = (
      movement: Record<string, unknown>
    ): MetconContextAnalysis => {
      const base = analyzeMetconContext(
        {
          mode: 'executed',
          session: makeExecutedSession({
            exerciseLogs: [],
            metconLog: {
              title: 'Snapshot Validation WOD',
              type: 'amrap',
              roundsCompleted: 2,
              partialReps: 0,
              elapsedTimeSec: 300,
              sensations: '',
              executionStatus: 'completed',
              movements: [],
            },
          }),
        },
        INITIAL_EXERCISE_VARIANTS
      );
      const clone = JSON.parse(JSON.stringify(base)) as Record<string, unknown>;
      const metcon = clone.metcon as Record<string, unknown>;
      metcon.movements = [movement];
      metcon.movementsCount = 1;
      metcon.classificationSummary = {
        total: 1,
        resolvedCount: movement.snapshotCategory === 'S1-R' ? 1 : 0,
        unresolvedCount: movement.snapshotCategory === 'S1-U' ? 1 : 0,
        legacyMissingCount: movement.snapshotCategory === 'S2' ? 1 : 0,
        invalidCount: movement.snapshotCategory === 'S3' ? 1 : 0,
      };
      return clone as unknown as MetconContextAnalysis;
    };

    const invalidMovements: Array<{
      label: string;
      movement: Record<string, unknown>;
    }> = [
      {
        label: '1. S1-R con formulaVersion mancante',
        movement: {
          name: 'KB Swing',
          repsOrDist: '15 rip',
          variantId: 'kb_swing',
          snapshotStatus: 'resolved',
          snapshotCategory: 'S1-R',
          semantics: (() => {
            const s = { ...(validS1RSnapshot as unknown as Record<string, unknown>) };
            delete s.formulaVersion;
            return s;
          })(),
        },
      },
      {
        label: '2. S1-R con resolvedVariantId mancante',
        movement: {
          name: 'KB Swing',
          repsOrDist: '15 rip',
          variantId: 'kb_swing',
          snapshotStatus: 'resolved',
          snapshotCategory: 'S1-R',
          semantics: (() => {
            const s = { ...(validS1RSnapshot as unknown as Record<string, unknown>) };
            delete s.resolvedVariantId;
            return s;
          })(),
        },
      },
      {
        label: '3. S1-R con originalName mancante',
        movement: {
          name: 'KB Swing',
          repsOrDist: '15 rip',
          variantId: 'kb_swing',
          snapshotStatus: 'resolved',
          snapshotCategory: 'S1-R',
          semantics: (() => {
            const s = { ...(validS1RSnapshot as unknown as Record<string, unknown>) };
            delete s.originalName;
            return s;
          })(),
        },
      },
      {
        label: '4. S1-R con category non riconosciuta',
        movement: {
          name: 'KB Swing',
          repsOrDist: '15 rip',
          variantId: 'kb_swing',
          snapshotStatus: 'resolved',
          snapshotCategory: 'S1-R',
          semantics: {
            ...(validS1RSnapshot as unknown as Record<string, unknown>),
            category: 'categoria_inesistente',
          },
        },
      },
      {
        label: '4b. S1-R con category mancante',
        movement: {
          name: 'KB Swing',
          repsOrDist: '15 rip',
          variantId: 'kb_swing',
          snapshotStatus: 'resolved',
          snapshotCategory: 'S1-R',
          semantics: (() => {
            const s = { ...(validS1RSnapshot as unknown as Record<string, unknown>) };
            delete s.category;
            return s;
          })(),
        },
      },
      {
        label: '5. S1-R con equipment non riconosciuto',
        movement: {
          name: 'KB Swing',
          repsOrDist: '15 rip',
          variantId: 'kb_swing',
          snapshotStatus: 'resolved',
          snapshotCategory: 'S1-R',
          semantics: {
            ...(validS1RSnapshot as unknown as Record<string, unknown>),
            equipment: 'attrezzo_inesistente',
          },
        },
      },
      {
        label: '5b. S1-R con equipment mancante',
        movement: {
          name: 'KB Swing',
          repsOrDist: '15 rip',
          variantId: 'kb_swing',
          snapshotStatus: 'resolved',
          snapshotCategory: 'S1-R',
          semantics: (() => {
            const s = { ...(validS1RSnapshot as unknown as Record<string, unknown>) };
            delete s.equipment;
            return s;
          })(),
        },
      },
      {
        label: '6. S1-R con primaryMuscleGroup mancante',
        movement: {
          name: 'KB Swing',
          repsOrDist: '15 rip',
          variantId: 'kb_swing',
          snapshotStatus: 'resolved',
          snapshotCategory: 'S1-R',
          semantics: (() => {
            const s = { ...(validS1RSnapshot as unknown as Record<string, unknown>) };
            delete s.primaryMuscleGroup;
            return s;
          })(),
        },
      },
      {
        label: '7. S1-R con semantics null',
        movement: {
          name: 'KB Swing',
          repsOrDist: '15 rip',
          variantId: 'kb_swing',
          snapshotStatus: 'resolved',
          snapshotCategory: 'S1-R',
          semantics: null,
        },
      },
      {
        label: 'S1-R con solo variantResolved: true',
        movement: {
          name: 'KB Swing',
          repsOrDist: '15 rip',
          variantId: 'kb_swing',
          snapshotStatus: 'resolved',
          snapshotCategory: 'S1-R',
          semantics: { variantResolved: true },
        },
      },
      {
        label: '8. S1-U con semantics valorizzato',
        movement: {
          name: 'Custom Move',
          repsOrDist: '10 rip',
          variantId: null,
          snapshotStatus: 'unresolved',
          snapshotCategory: 'S1-U',
          semantics: validS1RSnapshot,
        },
      },
      {
        label: '9. S2 con semantics valorizzato',
        movement: {
          name: 'Legacy Move',
          repsOrDist: '10 rip',
          variantId: 'air_squat',
          snapshotStatus: 'legacy_missing',
          snapshotCategory: 'S2',
          semantics: validS1RSnapshot,
        },
      },
      {
        label: '10. S3 con semantics valorizzato',
        movement: {
          name: 'Corrupt Move',
          repsOrDist: '10 rip',
          variantId: null,
          snapshotStatus: 'invalid',
          snapshotCategory: 'S3',
          semantics: validS1RSnapshot,
          snapshotError: 'Snapshot corrotto.',
        },
      },
      {
        label: 'Combinazione categoria/stato discordante (S1-R + unresolved)',
        movement: {
          name: 'Mismatch Move',
          repsOrDist: '10 rip',
          variantId: 'kb_swing',
          snapshotStatus: 'unresolved',
          snapshotCategory: 'S1-R',
          semantics: validS1RSnapshot,
        },
      },
    ];

    for (const tc of invalidMovements) {
      const candidate = buildAnalysisWithMovement(tc.movement);
      expect(() =>
        bridgeMetconContextAnalysis({
          requestedMode: 'executed',
          contextAnalysis: candidate,
        })
      ).not.toThrow();

      const bridged = bridgeMetconContextAnalysis({
        requestedMode: 'executed',
        contextAnalysis: candidate,
      });
      expect(bridged.status, tc.label).toBe('invalid_analysis');
      expect(bridged.metcon, tc.label).toBeNull();
      expect(bridged.patternExposures, tc.label).toEqual([]);
      expect(bridged.muscleExposures, tc.label).toEqual([]);
      expect(bridged.observableVolume, tc.label).toBeNull();
      expect(bridged.cardio, tc.label).toBeNull();
      expect(bridged.equipmentContext, tc.label).toBeNull();
    }

    // 11. S1-R valido accettato
    const validS1R = bridgeMetconContextAnalysis({
      requestedMode: 'executed',
      contextAnalysis: buildAnalysisWithMovement({
        name: 'KB Swing',
        repsOrDist: '15 rip',
        variantId: 'kb_swing',
        snapshotStatus: 'resolved',
        snapshotCategory: 'S1-R',
        semantics: validS1RSnapshot,
      }),
    });
    expect(validS1R.status).toBe('ready');
    expect(validS1R.metcon?.movements).toHaveLength(1);
    expect(validS1R.metcon?.movements[0].snapshotCategory).toBe('S1-R');
    expect(validS1R.metcon?.movements[0].primaryMuscleGroup).not.toBeNull();

    // 12. Combinazioni canoniche S1-U, S2 e S3 valide accettate
    const validNonResolvedCases: Array<Record<string, unknown>> = [
      {
        name: 'Custom Move',
        repsOrDist: '10 rip',
        variantId: null,
        snapshotStatus: 'unresolved',
        snapshotCategory: 'S1-U',
        semantics: null,
      },
      {
        name: 'Legacy Move',
        repsOrDist: '10 rip',
        variantId: 'air_squat',
        snapshotStatus: 'legacy_missing',
        snapshotCategory: 'S2',
        semantics: null,
      },
      {
        name: 'Corrupt Move',
        repsOrDist: '10 rip',
        variantId: null,
        snapshotStatus: 'invalid',
        snapshotCategory: 'S3',
        semantics: null,
        snapshotError: 'Snapshot non valido.',
      },
    ];

    for (const movement of validNonResolvedCases) {
      const bridged = bridgeMetconContextAnalysis({
        requestedMode: 'executed',
        contextAnalysis: buildAnalysisWithMovement(movement),
      });
      expect(bridged.status).not.toBe('invalid_analysis');
      expect(bridged.metcon?.movements).toHaveLength(1);
      expect(bridged.metcon?.movements[0].primaryPattern).toBeNull();
      expect(bridged.metcon?.movements[0].primaryMuscleGroup).toBeNull();
      if (movement.snapshotCategory === 'S3') {
        expect(bridged.metcon?.movements[0].snapshotError).toBe(
          'Snapshot non valido.'
        );
      }
    }
  });
});

describe('METCON-CATALOG-1B — Context Bridge metcon.type === "interval" e compatibilità formati', () => {
  it('accetta analyzedMetcon.type === "interval" e tutti i 6 tipi legacy, rifiuta tipi sconosciuti e rileva comunque altri campi invalidi', () => {
    const baseAnalysis = analyzeMetconContext(
      {
        mode: 'executed',
        session: makeExecutedSession({
          exerciseLogs: [],
          metconLog: {
            title: 'Interval Bridge Test',
            type: 'interval',
            roundsCompleted: 4,
            partialReps: 0,
            elapsedTimeSec: 480,
            sensations: '',
            executionStatus: 'completed',
            movements: [
              {
                variantId: 'vogatore_metcon',
                name: 'Vogatore Concept2 (RowErg)',
                repsOrDist: '30 sec',
                prescriptionUnit: 'secondi',
                durationSec: 30,
                semanticSnapshot: buildMetconMovementSemanticSnapshot({
                  variantId: 'vogatore_metcon',
                  name: 'Vogatore Concept2 (RowErg)',
                  variants: INITIAL_EXERCISE_VARIANTS,
                }),
              },
            ],
          },
        }),
      },
      INITIAL_EXERCISE_VARIANTS
    );

    const bridgedInterval = bridgeMetconContextAnalysis({
      requestedMode: 'executed',
      contextAnalysis: baseAnalysis,
    });
    expect(bridgedInterval.status).toBe('ready');
    expect(bridgedInterval.metcon?.type).toBe('interval');

    for (const legacyType of ['amrap', 'for_time', 'rounds_cap', 'emom', 'tabata', 'free'] as const) {
      const clone = JSON.parse(JSON.stringify(baseAnalysis)) as Record<string, unknown>;
      (clone.metcon as Record<string, unknown>).type = legacyType;
      const bridgedLegacy = bridgeMetconContextAnalysis({
        requestedMode: 'executed',
        contextAnalysis: clone as unknown as MetconContextAnalysis,
      });
      expect(bridgedLegacy.status, `type=${legacyType}`).toBe('ready');
      expect(bridgedLegacy.metcon?.type).toBe(legacyType);
    }

    // Tipo sconosciuto deve restare rifiutato
    const unknownTypeClone = JSON.parse(JSON.stringify(baseAnalysis)) as Record<string, unknown>;
    (unknownTypeClone.metcon as Record<string, unknown>).type = 'tabata_custom';
    const bridgedUnknown = bridgeMetconContextAnalysis({
      requestedMode: 'executed',
      contextAnalysis: unknownTypeClone as unknown as MetconContextAnalysis,
    });
    expect(bridgedUnknown.status).toBe('invalid_analysis');
    expect(bridgedUnknown.metcon).toBeNull();

    // Altri campi invalidi con type === 'interval' vengono comunque rifiutati
    const invalidOtherFieldClone = JSON.parse(JSON.stringify(baseAnalysis)) as Record<string, unknown>;
    delete (invalidOtherFieldClone.metcon as Record<string, unknown>).classificationSummary;
    const bridgedBadCount = bridgeMetconContextAnalysis({
      requestedMode: 'executed',
      contextAnalysis: invalidOtherFieldClone as unknown as MetconContextAnalysis,
    });
    expect(bridgedBadCount.status).toBe('invalid_analysis');
    expect(bridgedBadCount.metcon).toBeNull();
  });
});

