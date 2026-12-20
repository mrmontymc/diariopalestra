import { describe, expect, it } from 'vitest';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { adaptMetconCandidates, type MetconCandidate } from '../utils/metconCandidateAdapter';
import {
  scoreComposition,
  type ScoredCompositionResult,
} from '../utils/metconCompositionScorer';
import { getConditioningProfile } from '../utils/metconProfiles';
import type { CandidateTuple } from '../utils/metconSpaceGenerator';
import type {
  MetconBridgedMovementExposure,
  MetconEngineContext,
} from '../types/metconEngine';

function makeMockCandidate(
  overrides: Partial<MetconCandidate> & { variantId: string }
): MetconCandidate {
  const { variantId: id, variant, metadata, ...rest } = overrides;
  return {
    variantId: id,
    name: rest.name ?? `Exercise ${id}`,
    category: rest.category ?? 'fondamentale',
    equipment: rest.equipment ?? 'corpo libero',
    primaryPattern: rest.primaryPattern ?? 'squat',
    secondaryPatterns: rest.secondaryPatterns ?? [],
    primaryMuscleGroup: rest.primaryMuscleGroup ?? 'gambe',
    secondaryMuscles: rest.secondaryMuscles ?? [],
    prescriptions: rest.prescriptions ?? [{ unit: 'ripetizioni', min: 10, max: 20 }],
    isBodyweight: rest.isBodyweight ?? true,
    isCardio: rest.isCardio ?? false,
    metadata: {
      jointImpact: 'low',
      lumbarLoad: 'none',
      axialLoad: 'none',
      technicalComplexity: 'intermediate',
      eligibility: 'eligible',
      ...metadata,
    },
    variant: {
      id,
      name: rest.name ?? `Exercise ${id}`,
      parentPattern: 'squat',
      category: 'fondamentale',
      muscleGroup: 'gambe',
      equipment: 'corpo libero',
      defaultUnit: 'ripetizioni',
      progressionRule: 'linear',
      isDefaultInPdf: false,
      ...variant,
    },
    ...rest,
  };
}

function makeMockContext(overrides?: Partial<MetconEngineContext>): MetconEngineContext {
  return {
    status: 'ready',
    requestedMode: 'executed',
    sourceMode: 'executed',
    sourceKind: 'workout_session_log',
    sourceId: 'sess_1',
    sourceTitle: 'Morning Session',
    completeness: 'complete',
    hasObservablePriorWork: true,
    exercisesSummary: null,
    patternExposures: [],
    muscleExposures: [],
    observableVolume: null,
    cardio: null,
    metcon: null,
    equipmentContext: null,
    contextualConditions: {
      playedVolleyballFriday: null,
      fatigueAdjustmentsApplied: null,
      declaredLimitations: [],
      hasFreeTextNotes: false,
    },
    dataQuality: {
      isSourceComplete: true,
      warnings: [],
      hasIncompleteOrUnresolvedSnapshots: false,
      hasUnclassifiedExercises: false,
      hasMissingQuantitativeData: false,
      legacyCardioWithoutStatus: false,
    },
    diagnostics: [],
    ...overrides,
  };
}

describe('M.3.2.9.3.1 — Metcon Composition Scorer Unit Tests', () => {
  const pools = adaptMetconCandidates(INITIAL_EXERCISE_VARIANTS);

  const squatCandidate = makeMockCandidate({
    variantId: 'air_squat',
    primaryPattern: 'squat',
    primaryMuscleGroup: 'gambe',
    metadata: { jointImpact: 'low', lumbarLoad: 'none', axialLoad: 'none', technicalComplexity: 'beginner', eligibility: 'eligible' },
  });

  const pushupCandidate = makeMockCandidate({
    variantId: 'push_up',
    primaryPattern: 'push_horizontal',
    primaryMuscleGroup: 'petto',
    secondaryPatterns: ['push_vertical'],
    secondaryMuscles: ['braccia', 'spalle'],
    metadata: { jointImpact: 'low', lumbarLoad: 'none', axialLoad: 'none', technicalComplexity: 'beginner', eligibility: 'eligible' },
  });

  const pullupCandidate = makeMockCandidate({
    variantId: 'pull_up',
    primaryPattern: 'pull_vertical',
    primaryMuscleGroup: 'dorso',
    secondaryPatterns: ['pull_horizontal'],
    secondaryMuscles: ['braccia'],
    metadata: { jointImpact: 'low', lumbarLoad: 'none', axialLoad: 'none', technicalComplexity: 'intermediate', eligibility: 'eligible' },
  });

  const heavyDeadliftCandidate = makeMockCandidate({
    variantId: 'deadlift_heavy',
    primaryPattern: 'hinge',
    primaryMuscleGroup: 'catena_posteriore',
    secondaryMuscles: ['glutei'],
    metadata: { jointImpact: 'high', lumbarLoad: 'high', axialLoad: 'high', technicalComplexity: 'advanced', eligibility: 'eligible' },
  });

  const heavyBackSquatCandidate = makeMockCandidate({
    variantId: 'back_squat_heavy',
    primaryPattern: 'squat',
    primaryMuscleGroup: 'gambe',
    secondaryMuscles: ['glutei'],
    metadata: { jointImpact: 'high', lumbarLoad: 'high', axialLoad: 'high', technicalComplexity: 'advanced', eligibility: 'eligible' },
  });

  const rowerCardio = makeMockCandidate({
    variantId: 'rower_cardio',
    isCardio: true,
    primaryPattern: 'cyclic_cardio',
    primaryMuscleGroup: 'dorso',
    metadata: { jointImpact: 'low', lumbarLoad: 'low', axialLoad: 'none', technicalComplexity: 'beginner', eligibility: 'eligible' },
  });

  // 1. Punteggio identico per input identici
  it('1. produces identical score and breakdown for identical inputs', () => {
    const tuple: CandidateTuple = {
      functionals: [squatCandidate, pushupCandidate, pullupCandidate],
    };
    const profile = getConditioningProfile('aerobic_endurance');

    const result1 = scoreComposition({ tuple, profile });
    const result2 = scoreComposition({ tuple, profile });

    expect(result1.totalScore).toBe(result2.totalScore);
    expect(result1.breakdown.motorPattern.score).toBe(result2.breakdown.motorPattern.score);
    expect(result1.breakdown.muscleDistribution.score).toBe(result2.breakdown.muscleDistribution.score);
    expect(result1.breakdown.jointSpinalStress.score).toBe(result2.breakdown.jointSpinalStress.score);
    expect(result1.breakdown.profileAffinity.score).toBe(result2.breakdown.profileAffinity.score);
  });

  // 2. Indipendenza dall'ordine dei movimenti
  it('2. is strictly order-independent when tuple functionals are reordered', () => {
    const tupleA: CandidateTuple = {
      functionals: [squatCandidate, pushupCandidate, pullupCandidate],
      cardio: rowerCardio,
    };
    const tupleB: CandidateTuple = {
      functionals: [pullupCandidate, squatCandidate, pushupCandidate],
      cardio: rowerCardio,
    };
    const profile = getConditioningProfile('metabolic_threshold');

    const scoreA = scoreComposition({ tuple: tupleA, profile });
    const scoreB = scoreComposition({ tuple: tupleB, profile });

    expect(scoreA.totalScore).toBe(scoreB.totalScore);
    expect(scoreA.candidateVariantIds).toEqual(scoreB.candidateVariantIds);
    expect(scoreA.breakdown.motorPattern.score).toBe(scoreB.breakdown.motorPattern.score);
    expect(scoreA.breakdown.muscleDistribution.score).toBe(scoreB.breakdown.muscleDistribution.score);
  });

  // 3. Riconoscimento delle ripetizioni di pattern
  it('3. penalizes compositions with repeated primary patterns compared to varied ones', () => {
    const repeatedSquat1 = makeMockCandidate({
      variantId: 'sq1',
      primaryPattern: 'squat',
      primaryMuscleGroup: 'gambe',
    });
    const repeatedSquat2 = makeMockCandidate({
      variantId: 'sq2',
      primaryPattern: 'squat',
      primaryMuscleGroup: 'gambe',
    });
    const repeatedSquat3 = makeMockCandidate({
      variantId: 'sq3',
      primaryPattern: 'squat',
      primaryMuscleGroup: 'gambe',
    });

    const tupleRepeated: CandidateTuple = {
      functionals: [repeatedSquat1, repeatedSquat2, repeatedSquat3],
    };
    const tupleVaried: CandidateTuple = {
      functionals: [squatCandidate, pushupCandidate, pullupCandidate],
    };

    const scoreRepeated = scoreComposition({ tuple: tupleRepeated });
    const scoreVaried = scoreComposition({ tuple: tupleVaried });

    expect(scoreVaried.breakdown.motorPattern.score).toBeGreaterThan(
      scoreRepeated.breakdown.motorPattern.score
    );
    expect(
      scoreRepeated.breakdown.motorPattern.rationale.some(r =>
        r.includes('Ripetizione di pattern primari')
      )
    ).toBe(true);
  });

  // 4. Differenza tra composizioni con distribuzione muscolare differente
  it('4. rewards balanced muscle distribution and penalizes high concentration on single muscle', () => {
    const chest1 = makeMockCandidate({
      variantId: 'ch1',
      primaryPattern: 'push_horizontal',
      primaryMuscleGroup: 'petto',
    });
    const chest2 = makeMockCandidate({
      variantId: 'ch2',
      primaryPattern: 'push_vertical',
      primaryMuscleGroup: 'petto',
    });
    const chest3 = makeMockCandidate({
      variantId: 'ch3',
      primaryPattern: 'push_horizontal',
      primaryMuscleGroup: 'petto',
    });

    const tupleConcentrated: CandidateTuple = {
      functionals: [chest1, chest2, chest3],
    };
    const tupleDistributed: CandidateTuple = {
      functionals: [squatCandidate, pushupCandidate, pullupCandidate],
    };

    const resConcentrated = scoreComposition({ tuple: tupleConcentrated });
    const resDistributed = scoreComposition({ tuple: tupleDistributed });

    expect(resDistributed.breakdown.muscleDistribution.score).toBeGreaterThan(
      resConcentrated.breakdown.muscleDistribution.score
    );
    expect(
      resConcentrated.breakdown.muscleDistribution.rationale.some(r =>
        r.includes('Concentrazione muscolare locale')
      )
    ).toBe(true);
  });

  // 5. Penalizzazione coerente dello stress cumulativo
  it('5. penalizes cumulative axial and lumbar stress in high-stress compositions', () => {
    const tupleHighStress: CandidateTuple = {
      functionals: [heavyDeadliftCandidate, heavyBackSquatCandidate],
    };
    const tupleLowStress: CandidateTuple = {
      functionals: [squatCandidate, pushupCandidate],
    };

    const resHigh = scoreComposition({ tuple: tupleHighStress });
    const resLow = scoreComposition({ tuple: tupleLowStress });

    expect(resLow.breakdown.jointSpinalStress.score).toBeGreaterThan(
      resHigh.breakdown.jointSpinalStress.score
    );
    expect(
      resHigh.breakdown.jointSpinalStress.rationale.some(r =>
        r.includes('Penalità carico assiale')
      )
    ).toBe(true);
  });

  // 6. Affinità differente tra profili canonici
  it('6. produces different affinity scores across the canonical conditioning profiles', () => {
    const explosiveTuple: CandidateTuple = {
      functionals: [
        makeMockCandidate({
          variantId: 'kb_snatch',
          primaryPattern: 'ballistic_power',
          metadata: { jointImpact: 'high', lumbarLoad: 'moderate', axialLoad: 'moderate', technicalComplexity: 'advanced', eligibility: 'eligible' },
        }),
        makeMockCandidate({
          variantId: 'box_jump',
          primaryPattern: 'locomotion',
          metadata: { jointImpact: 'high', lumbarLoad: 'low', axialLoad: 'none', technicalComplexity: 'intermediate', eligibility: 'eligible' },
        }),
      ],
      cardio: rowerCardio,
    };

    const profilePowerSprint = getConditioningProfile('power_sprint');
    const profileLowImpact = getConditioningProfile('low_impact_aerobic');

    const scorePower = scoreComposition({ tuple: explosiveTuple, profile: profilePowerSprint });
    const scoreLowImpact = scoreComposition({ tuple: explosiveTuple, profile: profileLowImpact });

    // Power sprint should find ballistic_power and locomotion highly aligned
    expect(scorePower.breakdown.profileAffinity.score).toBeGreaterThan(
      scoreLowImpact.breakdown.profileAffinity.score
    );
  });

  // 7. Rispetto delle preferenze di basso impatto
  it('7. low_impact_aerobic penalizes high-joint-impact movements in stress scoring', () => {
    const profileLowImpact = getConditioningProfile('low_impact_aerobic');
    const tupleLowImpact: CandidateTuple = {
      functionals: [squatCandidate, pushupCandidate],
    };
    const tupleHighImpact: CandidateTuple = {
      functionals: [heavyDeadliftCandidate, heavyBackSquatCandidate],
    };

    const resLow = scoreComposition({ tuple: tupleLowImpact, profile: profileLowImpact });
    const resHigh = scoreComposition({ tuple: tupleHighImpact, profile: profileLowImpact });

    expect(resLow.breakdown.jointSpinalStress.score).toBeGreaterThan(
      resHigh.breakdown.jointSpinalStress.score
    );
    expect(
      resHigh.breakdown.jointSpinalStress.rationale.some(r =>
        r.includes('eccedono le preferenze di stress')
      )
    ).toBe(true);
  });

  // 8. Corretta gestione di S1-R, S1-U, S2 e S3 quando il contesto è coinvolto
  it('8. only evaluates resolved S1-R movements from context, ignoring S1-U, S2, and S3 without throwing', () => {
    const s1rMovement: MetconBridgedMovementExposure = {
      name: 'Air Squat',
      repsOrDist: '20 reps',
      variantId: 'air_squat',
      snapshotStatus: 'resolved',
      snapshotCategory: 'S1-R',
      primaryPattern: 'squat',
      secondaryPatterns: [],
      primaryMuscleGroup: 'gambe',
      secondaryMuscles: [],
      jointImpact: 'low',
      lumbarLoad: 'none',
      axialLoad: 'none',
      technicalComplexity: 'beginner',
      eligibilityRestrictions: [],
      isBodyweight: true,
      isCardio: false,
      snapshotError: null,
    };

    const s1uMovement: MetconBridgedMovementExposure = {
      name: 'Custom Unresolved',
      repsOrDist: '10',
      variantId: 'push_up', // shares push_up ID but is S1-U unresolved
      snapshotStatus: 'unresolved',
      snapshotCategory: 'S1-U',
      primaryPattern: null,
      secondaryPatterns: [],
      primaryMuscleGroup: null,
      secondaryMuscles: [],
      jointImpact: null,
      lumbarLoad: null,
      axialLoad: null,
      technicalComplexity: null,
      eligibilityRestrictions: [],
      isBodyweight: null,
      isCardio: null,
      snapshotError: null,
    };

    const s2Movement: MetconBridgedMovementExposure = {
      name: 'Legacy Exercise',
      repsOrDist: '15',
      variantId: 'pull_up', // shares pull_up ID but is S2
      snapshotStatus: 'legacy_missing',
      snapshotCategory: 'S2',
      primaryPattern: null,
      secondaryPatterns: [],
      primaryMuscleGroup: null,
      secondaryMuscles: [],
      jointImpact: null,
      lumbarLoad: null,
      axialLoad: null,
      technicalComplexity: null,
      eligibilityRestrictions: [],
      isBodyweight: null,
      isCardio: null,
      snapshotError: null,
    };

    const s3Movement: MetconBridgedMovementExposure = {
      name: 'Invalid Snapshot',
      repsOrDist: '5',
      variantId: 'push_up',
      snapshotStatus: 'invalid',
      snapshotCategory: 'S3',
      primaryPattern: null,
      secondaryPatterns: [],
      primaryMuscleGroup: null,
      secondaryMuscles: [],
      jointImpact: null,
      lumbarLoad: null,
      axialLoad: null,
      technicalComplexity: null,
      eligibilityRestrictions: [],
      isBodyweight: null,
      isCardio: null,
      snapshotError: 'Formula mismatch',
    };

    const contextWithS1R = makeMockContext({
      metcon: {
        present: true,
        executionState: 'executed',
        executionStatus: 'completed',
        semanticClassificationStatus: 'classified',
        snapshotDistribution: { total: 1, resolvedCount: 1, unresolvedCount: 0, legacyMissingCount: 0, invalidCount: 0 },
        movements: [s1rMovement],
        title: 'Prior WOD',
        type: 'amrap',
        movementsCount: 1,
        roundsCompleted: 5,
        partialReps: 0,
        elapsedTimeSec: 600,
        targetRounds: null,
        timeCapSec: 600,
      },
    });

    const contextWithUnresolved = makeMockContext({
      metcon: {
        present: true,
        executionState: 'executed',
        executionStatus: 'completed',
        semanticClassificationStatus: 'unresolved',
        snapshotDistribution: { total: 3, resolvedCount: 0, unresolvedCount: 1, legacyMissingCount: 1, invalidCount: 1 },
        movements: [s1uMovement, s2Movement, s3Movement],
        title: 'Prior WOD',
        type: 'amrap',
        movementsCount: 3,
        roundsCompleted: 5,
        partialReps: 0,
        elapsedTimeSec: 600,
        targetRounds: null,
        timeCapSec: 600,
      },
    });

    const tupleWithSquat: CandidateTuple = {
      functionals: [squatCandidate, pushupCandidate],
    };

    // S1-R movement 'air_squat' matches candidate 'air_squat' -> penalized for repetition
    const resS1R = scoreComposition({ tuple: tupleWithSquat, context: contextWithS1R });
    expect(resS1R.breakdown.contextSynergy.rationale.some(r => r.includes('S1-R'))).toBe(true);

    // S1-U, S2, S3 must NOT penalize push_up or pull_up because their semantics are unresolved
    const resUnresolved = scoreComposition({ tuple: tupleWithSquat, context: contextWithUnresolved });
    expect(resUnresolved.breakdown.contextSynergy.rationale.some(r => r.includes('S1-R'))).toBe(false);
  });

  // 9. Dati mancanti non interpretati come valori zero
  it('9. missing context data is treated as neutral rather than zero or false penalties', () => {
    const tuple: CandidateTuple = {
      functionals: [squatCandidate, pushupCandidate],
    };

    const resStandalone = scoreComposition({ tuple, context: null });
    expect(resStandalone.breakdown.contextSynergy.contextEvaluated).toBe(false);
    expect(resStandalone.breakdown.contextSynergy.score).toBe(1.0);
    expect(
      resStandalone.breakdown.contextSynergy.rationale[0]
    ).toContain('Nessun contesto di sessione applicabile');

    const resMissingAnalysis = scoreComposition({
      tuple,
      context: makeMockContext({ status: 'missing_analysis' }),
    });
    expect(resMissingAnalysis.breakdown.contextSynergy.contextEvaluated).toBe(false);
    expect(resMissingAnalysis.breakdown.contextSynergy.score).toBe(1.0);
  });

  // 10. Nessuna mutazione degli input
  it('10. does not mutate input tuple or candidates', () => {
    const tuple: CandidateTuple = {
      functionals: [squatCandidate, pushupCandidate, pullupCandidate],
      cardio: rowerCardio,
    };
    const snapshotJson = JSON.stringify(tuple);

    scoreComposition({ tuple, profile: getConditioningProfile('aerobic_endurance') });

    expect(JSON.stringify(tuple)).toBe(snapshotJson);
  });

  // 11. Nessuna dipendenza da Math.random o timestamp
  it('11. is strictly deterministic and free from random or temporal variability', () => {
    const tuple: CandidateTuple = {
      functionals: [squatCandidate, pushupCandidate, pullupCandidate],
    };
    const profile = getConditioningProfile('aerobic_endurance');

    const runs: number[] = [];
    for (let i = 0; i < 20; i++) {
      runs.push(scoreComposition({ tuple, profile }).totalScore);
    }

    const first = runs[0];
    for (const val of runs) {
      expect(val).toBe(first);
    }
  });
});
