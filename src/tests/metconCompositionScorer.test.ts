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
    metadata: 'metadata' in overrides
      ? (metadata === undefined || metadata === null
          ? (metadata as any)
          : Object.assign(
              {
                jointImpact: 'low',
                lumbarLoad: 'none',
                axialLoad: 'none',
                technicalComplexity: 'intermediate',
                eligibility: 'eligible',
              },
              metadata
            ))
      : {
          jointImpact: 'low',
          lumbarLoad: 'none',
          axialLoad: 'none',
          technicalComplexity: 'intermediate',
          eligibility: 'eligible',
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

describe('M.3.2.9.3.1-R — Metcon Composition Scorer Unit Tests', () => {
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

  // 1. Metadati di stress mancanti
  it('1. missing stress metadata results in partially_evaluable status and explicit warnings', () => {
    const candidateMissingStress = makeMockCandidate({
      variantId: 'cand_no_stress',
      metadata: {
        jointImpact: undefined as unknown as any,
        lumbarLoad: undefined as unknown as any,
        axialLoad: undefined as unknown as any,
        technicalComplexity: 'intermediate',
        eligibility: 'eligible',
      },
    });

    const res = scoreComposition({
      tuple: { functionals: [squatCandidate, candidateMissingStress] },
    });

    expect(res.breakdown.jointSpinalStress.evaluability).toBe('partially_evaluable');
    expect(res.breakdown.jointSpinalStress.score).toBeNull();
    expect(res.breakdown.jointSpinalStress.missingDataWarnings.length).toBeGreaterThan(0);
    expect(
      res.breakdown.jointSpinalStress.missingDataWarnings.some(w => w.includes('jointImpact mancante'))
    ).toBe(true);
  });

  // 2. Differenza tra valori minimi noti e valori mancanti
  it('2. distinguishes between known minimum stress and unobserved/missing stress', () => {
    const candidateKnownMin = makeMockCandidate({
      variantId: 'cand_min',
      metadata: { jointImpact: 'low', lumbarLoad: 'none', axialLoad: 'none', technicalComplexity: 'beginner', eligibility: 'eligible' },
    });
    const candidateMissing = makeMockCandidate({
      variantId: 'cand_missing',
      metadata: {
        jointImpact: undefined as unknown as any,
        lumbarLoad: undefined as unknown as any,
        axialLoad: undefined as unknown as any,
        technicalComplexity: 'beginner',
        eligibility: 'eligible',
      },
    });

    const resKnown = scoreComposition({ tuple: { functionals: [candidateKnownMin] } });
    const resMissing = scoreComposition({ tuple: { functionals: [candidateMissing] } });

    expect(resKnown.breakdown.jointSpinalStress.evaluability).toBe('fully_evaluable');
    expect(resKnown.breakdown.jointSpinalStress.score).toBe(1.0);
    expect(resKnown.breakdown.jointSpinalStress.missingDataWarnings.length).toBe(0);

    // Missing stress cannot be certified as safe (not_evaluable or partially_evaluable with warnings)
    expect(resMissing.breakdown.jointSpinalStress.evaluability).toBe('not_evaluable');
    expect(resMissing.breakdown.jointSpinalStress.score).toBeNull();
    expect(resMissing.breakdown.jointSpinalStress.missingDataWarnings.length).toBeGreaterThan(0);
  });

  // 3. Dati muscolari primari e secondari
  it('3. weighs primary and secondary muscle overlaps appropriately without double-penalizing', () => {
    const primOver = makeMockCandidate({
      variantId: 'p_over',
      primaryMuscleGroup: 'petto',
    });
    const secOver = makeMockCandidate({
      variantId: 's_over',
      primaryMuscleGroup: 'spalle',
      secondaryMuscles: ['petto'], // secondary overlaps with pushup's primary
    });

    const resPrim = scoreComposition({ tuple: { functionals: [pushupCandidate, primOver] } });
    const resSec = scoreComposition({ tuple: { functionals: [pushupCandidate, secOver] } });

    // Primary-primary overlap is more concentrated than primary-secondary overlap
    expect(resSec.breakdown.muscleDistribution.score).toBeGreaterThan(
      resPrim.breakdown.muscleDistribution.score!
    );
  });

  // 4. Sovrapposizioni rilevate in entrambi gli ordini
  it('4. detects muscle overlaps identically regardless of candidate ordering in tuple', () => {
    const cA = pushupCandidate; // primary petto, secondary braccia, spalle
    const cB = pullupCandidate; // primary dorso, secondary braccia

    const resAB = scoreComposition({ tuple: { functionals: [cA, cB] } });
    const resBA = scoreComposition({ tuple: { functionals: [cB, cA] } });

    expect(resAB.breakdown.muscleDistribution.score).toBe(resBA.breakdown.muscleDistribution.score);
    expect(resAB.breakdown.muscleDistribution.rationale).toEqual(
      resBA.breakdown.muscleDistribution.rationale
    );
  });

  // 5. Cardio separato dalla varietà dei pattern funzionali
  it('5. does not inflate functional pattern variety with cardio movement', () => {
    const functionalsOnly: CandidateTuple = {
      functionals: [squatCandidate, pushupCandidate],
    };
    const withCardio: CandidateTuple = {
      functionals: [squatCandidate, pushupCandidate],
      cardio: rowerCardio,
    };

    const resFn = scoreComposition({ tuple: functionalsOnly });
    const resCardio = scoreComposition({ tuple: withCardio });

    // Functional pattern variety score must be strictly identical
    expect(resCardio.breakdown.motorPattern.score).toBe(resFn.breakdown.motorPattern.score);
  });

  // 6. Cardio separato dalla distribuzione muscolare funzionale
  it('6. does not alter functional muscle distribution score when cardio is added', () => {
    const functionalsOnly: CandidateTuple = {
      functionals: [squatCandidate, pushupCandidate],
    };
    const withCardio: CandidateTuple = {
      functionals: [squatCandidate, pushupCandidate],
      cardio: rowerCardio,
    };

    const resFn = scoreComposition({ tuple: functionalsOnly });
    const resCardio = scoreComposition({ tuple: withCardio });

    // Functional muscle distribution score must be strictly identical
    expect(resCardio.breakdown.muscleDistribution.score).toBe(
      resFn.breakdown.muscleDistribution.score
    );
  });

  // 7. Profilo con cardio optional
  it('7. treats cyclic cardio in optional role neutrally without penalty or unfair advantage', () => {
    const profileStrength = getConditioningProfile('strength_endurance');
    expect(profileStrength?.cyclicCardioRole).toBe('optional');

    const tupleWithout: CandidateTuple = {
      functionals: [squatCandidate, pushupCandidate, pullupCandidate],
    };
    const tupleWith: CandidateTuple = {
      functionals: [squatCandidate, pushupCandidate, pullupCandidate],
      cardio: rowerCardio,
    };

    const resWithout = scoreComposition({ tuple: tupleWithout, profile: profileStrength });
    const resWith = scoreComposition({ tuple: tupleWith, profile: profileStrength });

    // For optional role, both have optimal 1.0 cardio component affinity
    expect(resWithout.breakdown.profileAffinity.score).toBe(
      resWith.breakdown.profileAffinity.score
    );
    expect(
      resWith.breakdown.profileAffinity.rationale.some(r => r.includes('ruolo opzionale'))
    ).toBe(true);
  });

  // 8. Gestione dei cinque profili canonici
  it('8. supports all 5 canonical profiles correctly', () => {
    const profiles = [
      'aerobic_endurance',
      'metabolic_threshold',
      'strength_endurance',
      'power_sprint',
      'low_impact_aerobic',
    ] as const;

    const tuple: CandidateTuple = {
      functionals: [squatCandidate, pushupCandidate, pullupCandidate],
      cardio: rowerCardio,
    };

    for (const pId of profiles) {
      const prof = getConditioningProfile(pId);
      expect(prof).toBeDefined();
      const res = scoreComposition({ tuple, profile: prof });
      expect(res.breakdown.profileAffinity.evaluability).toBe('fully_evaluable');
      expect(typeof res.breakdown.profileAffinity.score).toBe('number');
    }
  });

  // 9. Gestione dei valori effettivi di muscleFocusHint
  it('9. explicitly evaluates all canonical muscleFocusHint values', () => {
    const hints = [
      'distributed',
      'posterior_and_conditioning',
      'local_muscular_endurance',
      'explosive_full_body',
      'low_impact_distributed',
    ] as const;

    const tuple: CandidateTuple = {
      functionals: [squatCandidate, pushupCandidate, pullupCandidate],
    };

    for (const hint of hints) {
      const mockProfile = {
        ...getConditioningProfile('aerobic_endurance')!,
        muscleFocusHint: hint,
      };
      const res = scoreComposition({ tuple, profile: mockProfile });
      expect(res.breakdown.muscleDistribution.evaluability).toBe('fully_evaluable');
      expect(res.breakdown.muscleDistribution.score).toBeGreaterThan(0);
    }
  });

  // 10. Distinzione tra contesto executed e planned
  it('10. distinguishes executed (completed work) from planned (scheduled work) without deducing fatigue', () => {
    const ctxExecuted = makeMockContext({
      requestedMode: 'executed',
      patternExposures: [
        {
          pattern: 'squat',
          exerciseCount: 1,
          primaryExerciseCount: 1,
          secondaryExerciseCount: 0,
          completedSets: 5,
          plannedSets: null,
          primaryCompletedSets: 5,
          secondaryCompletedSets: null,
          primaryPlannedSets: null,
          secondaryPlannedSets: null,
        },
      ],
    });

    const ctxPlanned = makeMockContext({
      requestedMode: 'planned',
      patternExposures: [
        {
          pattern: 'squat',
          exerciseCount: 1,
          primaryExerciseCount: 1,
          secondaryExerciseCount: 0,
          completedSets: null,
          plannedSets: 5,
          primaryCompletedSets: null,
          secondaryCompletedSets: null,
          primaryPlannedSets: 5,
          secondaryPlannedSets: null,
        },
      ],
    });

    const tupleWithSquat: CandidateTuple = {
      functionals: [squatCandidate, pushupCandidate],
    };

    const resExec = scoreComposition({ tuple: tupleWithSquat, context: ctxExecuted });
    const resPlan = scoreComposition({ tuple: tupleWithSquat, context: ctxPlanned });

    expect(resExec.breakdown.contextSynergy.contextMode).toBe('executed');
    expect(resPlan.breakdown.contextSynergy.contextMode).toBe('planned');

    expect(
      resExec.breakdown.contextSynergy.rationale.some(r => r.includes('lavoro completato'))
    ).toBe(true);
    expect(
      resPlan.breakdown.contextSynergy.rationale.some(r => r.includes('lavoro programmato'))
    ).toBe(true);
  });

  // 11. S1-R rispetto a S1-U, S2 e S3
  it('11. only considers resolved S1-R movements from prior metcon, ignoring S1-U, S2, and S3', () => {
    const s1r: MetconBridgedMovementExposure = {
      name: 'Air Squat',
      repsOrDist: '20',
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

    const s1u: MetconBridgedMovementExposure = {
      name: 'Unresolved',
      repsOrDist: '10',
      variantId: 'push_up',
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

    const ctx = makeMockContext({
      metcon: {
        present: true,
        executionState: 'executed',
        executionStatus: 'completed',
        semanticClassificationStatus: 'partial',
        snapshotDistribution: { total: 2, resolvedCount: 1, unresolvedCount: 1, legacyMissingCount: 0, invalidCount: 0 },
        movements: [s1r, s1u],
        title: 'Prior WOD',
        type: 'amrap',
        movementsCount: 2,
        roundsCompleted: 3,
        partialReps: 0,
        elapsedTimeSec: 600,
        targetRounds: null,
        timeCapSec: 600,
      },
    });

    const tuple: CandidateTuple = {
      functionals: [squatCandidate, pushupCandidate],
    };

    const res = scoreComposition({ tuple, context: ctx });

    // air_squat (S1-R) is penalized
    expect(res.breakdown.contextSynergy.rationale.some(r => r.includes('S1-R'))).toBe(true);
    // push_up is S1-U and must not be semantically evaluated or penalized
    expect(res.breakdown.contextSynergy.rationale.some(r => r.includes('S1-U'))).toBe(false);
  });

  // 12. Contesto mancante o non valutabile
  it('12. missing or standalone context is explicitly marked not_applicable with score null', () => {
    const tuple: CandidateTuple = { functionals: [squatCandidate, pushupCandidate] };

    const resStandalone = scoreComposition({ tuple, context: null });
    expect(resStandalone.breakdown.contextSynergy.evaluability).toBe('not_applicable');
    expect(resStandalone.breakdown.contextSynergy.score).toBeNull();
    expect(resStandalone.breakdown.contextSynergy.contextMode).toBe('none');

    const resMissing = scoreComposition({
      tuple,
      context: makeMockContext({ status: 'missing_analysis' }),
    });
    expect(resMissing.breakdown.contextSynergy.evaluability).toBe('not_applicable');
    expect(resMissing.breakdown.contextSynergy.score).toBeNull();
  });

  // 13. Indipendenza dall'ordine dei candidati
  it('13. produces identical dimension scores regardless of candidate ordering in tuple', () => {
    const tupleA: CandidateTuple = {
      functionals: [squatCandidate, pushupCandidate, pullupCandidate],
      cardio: rowerCardio,
    };
    const tupleB: CandidateTuple = {
      functionals: [pullupCandidate, squatCandidate, pushupCandidate],
      cardio: rowerCardio,
    };

    const resA = scoreComposition({ tuple: tupleA });
    const resB = scoreComposition({ tuple: tupleB });

    expect(resA.candidateVariantIds).toEqual(resB.candidateVariantIds);
    expect(resA.breakdown.motorPattern.score).toBe(resB.breakdown.motorPattern.score);
    expect(resA.breakdown.muscleDistribution.score).toBe(resB.breakdown.muscleDistribution.score);
    expect(resA.breakdown.jointSpinalStress.score).toBe(resB.breakdown.jointSpinalStress.score);
  });

  // 14. Assenza di mutazioni
  it('14. does not mutate input tuple or candidates', () => {
    const tuple: CandidateTuple = {
      functionals: [squatCandidate, pushupCandidate],
      cardio: rowerCardio,
    };
    const snapshotJson = JSON.stringify(tuple);

    scoreComposition({ tuple, profile: getConditioningProfile('aerobic_endurance') });

    expect(JSON.stringify(tuple)).toBe(snapshotJson);
  });

  // 15. Assenza di ranking ponderato arbitrario (totalScore === null)
  it('15. totalScore is explicitly null: no premature weighted ranking or arbitrary multipliers', () => {
    const tuple: CandidateTuple = {
      functionals: [squatCandidate, pushupCandidate, pullupCandidate],
      cardio: rowerCardio,
    };
    const profile = getConditioningProfile('aerobic_endurance');

    const res = scoreComposition({ tuple, profile });

    expect(res.totalScore).toBeNull();
    expect(res.summaryRationale[0]).toContain('ranking ponderato non applicato');
  });

  // 16. Tutti i candidati senza metadati (bug fix: !meta non aggira più il controllo not_evaluable)
  it('16. completely missing metadata on all movements results in not_evaluable and score null', () => {
    const c1 = makeMockCandidate({ variantId: 'cand_no_meta_1', metadata: undefined as any });
    const c2 = makeMockCandidate({ variantId: 'cand_no_meta_2', metadata: undefined as any });

    const res = scoreComposition({
      tuple: { functionals: [c1, c2] },
    });

    expect(res.breakdown.jointSpinalStress.evaluability).toBe('not_evaluable');
    expect(res.breakdown.jointSpinalStress.score).toBeNull();
    expect(res.breakdown.jointSpinalStress.missingDataWarnings.length).toBe(2);
    expect(
      res.breakdown.jointSpinalStress.rationale.some(r => r.includes('totalmente assenti'))
    ).toBe(true);
  });

  // 17. Singolo campo di stress mancante in un candidato
  it('17. single missing stress field results in partially_evaluable and score null', () => {
    const cMissingLumbar = makeMockCandidate({
      variantId: 'c_miss_lumbar',
      metadata: {
        jointImpact: 'low',
        lumbarLoad: undefined as any,
        axialLoad: 'none',
        technicalComplexity: 'beginner',
        eligibility: 'eligible',
      },
    });

    const res = scoreComposition({
      tuple: { functionals: [squatCandidate, cMissingLumbar] },
    });

    expect(res.breakdown.jointSpinalStress.evaluability).toBe('partially_evaluable');
    expect(res.breakdown.jointSpinalStress.score).toBeNull();
    expect(
      res.breakdown.jointSpinalStress.missingDataWarnings.some(w => w.includes('lumbarLoad mancante'))
    ).toBe(true);
  });

  // 18. Valore di stress non riconosciuto / non valido
  it('18. invalid stress value results in partially_evaluable, score null and informative warning', () => {
    const cInvalidStress = makeMockCandidate({
      variantId: 'c_inv_stress',
      metadata: {
        jointImpact: 'extreme' as any,
        lumbarLoad: 'none',
        axialLoad: 'none',
        technicalComplexity: 'beginner',
        eligibility: 'eligible',
      },
    });

    const res = scoreComposition({
      tuple: { functionals: [squatCandidate, cInvalidStress] },
    });

    expect(res.breakdown.jointSpinalStress.evaluability).toBe('partially_evaluable');
    expect(res.breakdown.jointSpinalStress.score).toBeNull();
    expect(
      res.breakdown.jointSpinalStress.missingDataWarnings.some(w =>
        w.includes('jointImpact non valido ("extreme")')
      )
    ).toBe(true);
  });

  // 19. Assenza di fallback ad 'intermediate' in profileAffinity (technicalComplexity mancante)
  it('19. missing technicalComplexity results in profileAffinity partially_evaluable and score null without fallback', () => {
    const cNoComplexity = makeMockCandidate({
      variantId: 'c_no_comp',
      metadata: {
        jointImpact: 'low',
        lumbarLoad: 'none',
        axialLoad: 'none',
        technicalComplexity: undefined as any,
        eligibility: 'eligible',
      },
    });
    const profile = getConditioningProfile('aerobic_endurance');

    const res = scoreComposition({
      tuple: { functionals: [squatCandidate, cNoComplexity] },
      profile,
    });

    expect(res.breakdown.profileAffinity.evaluability).toBe('partially_evaluable');
    expect(res.breakdown.profileAffinity.score).toBeNull();
    expect(
      res.breakdown.profileAffinity.missingDataWarnings.some(w =>
        w.includes('technicalComplexity mancante')
      )
    ).toBe(true);
  });

  // 20. primaryPattern mancante in profileAffinity
  it('20. missing primaryPattern results in profileAffinity partially_evaluable and score null', () => {
    const cNoPattern = makeMockCandidate({
      variantId: 'c_no_pat',
      primaryPattern: undefined as any,
    });
    const profile = getConditioningProfile('aerobic_endurance');

    const res = scoreComposition({
      tuple: { functionals: [squatCandidate, cNoPattern] },
      profile,
    });

    expect(res.breakdown.profileAffinity.evaluability).toBe('partially_evaluable');
    expect(res.breakdown.profileAffinity.score).toBeNull();
    expect(
      res.breakdown.profileAffinity.missingDataWarnings.some(w =>
        w.includes('primaryPattern mancante')
      )
    ).toBe(true);
  });

  // 21. Tutti i movimenti privi di pattern e complessità in profileAffinity
  it('21. totally missing pattern and complexity on all functionals results in profileAffinity not_evaluable and score null', () => {
    const c1 = makeMockCandidate({
      variantId: 'c1_empty',
      primaryPattern: undefined as any,
      metadata: undefined as any,
    });
    const c2 = makeMockCandidate({
      variantId: 'c2_empty',
      primaryPattern: undefined as any,
      metadata: undefined as any,
    });
    const profile = getConditioningProfile('aerobic_endurance');

    const res = scoreComposition({
      tuple: { functionals: [c1, c2] },
      profile,
    });

    expect(res.breakdown.profileAffinity.evaluability).toBe('not_evaluable');
    expect(res.breakdown.profileAffinity.score).toBeNull();
    expect(
      res.breakdown.profileAffinity.rationale.some(r => r.includes('totalmente assenti o non validi'))
    ).toBe(true);
  });

  // 22. technicalComplexity non valida
  it('22. invalid technicalComplexity string results in profileAffinity partially_evaluable and score null', () => {
    const cInvalidComplexity = makeMockCandidate({
      variantId: 'c_inv_comp',
      metadata: {
        jointImpact: 'low',
        lumbarLoad: 'none',
        axialLoad: 'none',
        technicalComplexity: 'super_master' as any,
        eligibility: 'eligible',
      },
    });
    const profile = getConditioningProfile('aerobic_endurance');

    const res = scoreComposition({
      tuple: { functionals: [squatCandidate, cInvalidComplexity] },
      profile,
    });

    expect(res.breakdown.profileAffinity.evaluability).toBe('partially_evaluable');
    expect(res.breakdown.profileAffinity.score).toBeNull();
    expect(
      res.breakdown.profileAffinity.missingDataWarnings.some(w =>
        w.includes('technicalComplexity non valida ("super_master")')
      )
    ).toBe(true);
  });

  // 23. Oggetto metadata presente con tutti e tre i campi di stress assenti (R3 Correzione D)
  it('23. metadata object present with all three stress fields absent results in not_evaluable, score null, and warnings', () => {
    const c1 = makeMockCandidate({
      variantId: 'c_meta_present_no_stress_1',
      metadata: {
        jointImpact: undefined as unknown as any,
        lumbarLoad: undefined as unknown as any,
        axialLoad: undefined as unknown as any,
        technicalComplexity: 'intermediate',
        eligibility: 'eligible',
      },
    });
    const c2 = makeMockCandidate({
      variantId: 'c_meta_present_no_stress_2',
      metadata: {
        jointImpact: undefined as unknown as any,
        lumbarLoad: undefined as unknown as any,
        axialLoad: undefined as unknown as any,
        technicalComplexity: 'beginner',
        eligibility: 'eligible',
      },
    });

    const res = scoreComposition({
      tuple: { functionals: [c1, c2] },
    });

    expect(res.breakdown.jointSpinalStress.evaluability).toBe('not_evaluable');
    expect(res.breakdown.jointSpinalStress.score).toBeNull();
    expect(res.breakdown.jointSpinalStress.missingDataWarnings).toHaveLength(6);
    expect(
      res.breakdown.jointSpinalStress.missingDataWarnings.some(w =>
        w.includes('jointImpact mancante per c_meta_present_no_stress_1')
      )
    ).toBe(true);
    expect(
      res.breakdown.jointSpinalStress.missingDataWarnings.some(w =>
        w.includes('lumbarLoad mancante per c_meta_present_no_stress_1')
      )
    ).toBe(true);
    expect(
      res.breakdown.jointSpinalStress.missingDataWarnings.some(w =>
        w.includes('axialLoad mancante per c_meta_present_no_stress_1')
      )
    ).toBe(true);
    expect(
      res.breakdown.jointSpinalStress.rationale.some(r =>
        r.includes('totalmente assenti o non validi')
      )
    ).toBe(true);
  });

  // 24. Oggetto metadata presente con tutti e tre i campi di stress non validi (R3 Correzione D)
  it('24. metadata object present with all three stress fields invalid results in not_evaluable, score null, and warnings', () => {
    const cInvalidAll = makeMockCandidate({
      variantId: 'c_meta_invalid_all_stress',
      metadata: {
        jointImpact: 'ultra' as unknown as any,
        lumbarLoad: 'critical' as unknown as any,
        axialLoad: null as unknown as any,
        technicalComplexity: 'intermediate',
        eligibility: 'eligible',
      },
    });

    const res = scoreComposition({
      tuple: { functionals: [cInvalidAll] },
    });

    expect(res.breakdown.jointSpinalStress.evaluability).toBe('not_evaluable');
    expect(res.breakdown.jointSpinalStress.score).toBeNull();
    expect(res.breakdown.jointSpinalStress.missingDataWarnings).toHaveLength(3);
    expect(
      res.breakdown.jointSpinalStress.missingDataWarnings.some(w =>
        w.includes('jointImpact non valido ("ultra")')
      )
    ).toBe(true);
    expect(
      res.breakdown.jointSpinalStress.missingDataWarnings.some(w =>
        w.includes('lumbarLoad non valido ("critical")')
      )
    ).toBe(true);
    expect(
      res.breakdown.jointSpinalStress.missingDataWarnings.some(w =>
        w.includes('axialLoad mancante')
      )
    ).toBe(true);
  });

  // 25. M.3.2.9.3.4: Assenza di soglie arbitrarie 20 min / 200 kcal e bonus +0.05 sul cardio contestuale
  it('25. does not apply arbitrary 20min/200kcal thresholds or +0.05 bonus on prior context cardio', () => {
    const makeCardioCtx = (durationMin: number | null, caloriesKcal: number | null, status: 'completed' | 'started' | 'planned') =>
      makeMockContext({
        requestedMode: status === 'planned' ? 'planned' : 'executed',
        cardio: {
          activities: [
            {
              status,
              equipment: 'vogatore',
              mode: 'steady',
              targetDurationMin: status === 'planned' ? durationMin : null,
              actualDurationMin: status === 'planned' ? null : durationMin,
              actualDurationSec: status === 'planned' || durationMin === null ? null : durationMin * 60,
              targetDistanceMeters: null,
              actualDistanceMeters: null,
              targetCaloriesKcal: status === 'planned' ? caloriesKcal : null,
              actualCaloriesKcal: status === 'planned' ? null : caloriesKcal,
              hasIncompleteMetrics: durationMin === null,
            },
          ],
          excludedPlannedOrSkippedCount: 0,
          sessionHeartRate: null,
        },
      });

    const tupleWithCardio: CandidateTuple = {
      functionals: [squatCandidate, pushupCandidate],
      cardio: rowerCardio,
    };
    const tupleNoCardio: CandidateTuple = {
      functionals: [squatCandidate, pushupCandidate],
    };

    const shortCtx = makeCardioCtx(10, 100, 'completed');
    const longCtx = makeCardioCtx(35, 400, 'completed');
    const startedCtx = makeCardioCtx(15, null, 'started');
    const missingDurCtx = makeCardioCtx(null, null, 'completed');

    const resShortWith = scoreComposition({ tuple: tupleWithCardio, context: shortCtx });
    const resLongWith = scoreComposition({ tuple: tupleWithCardio, context: longCtx });
    // No 20 min / 200 kcal cliff
    expect(resShortWith.breakdown.contextSynergy.score).toBe(
      resLongWith.breakdown.contextSynergy.score
    );
    expect(resShortWith.breakdown.contextSynergy.score).toBe(1.0);
    expect(
      resShortWith.breakdown.contextSynergy.rationale.some(r =>
        r.includes('nessuna penalizzazione numerica automatica né divieto implicito')
      )
    ).toBe(true);

    // No +0.05 inflation above 1.0 or artificial reward for skipping cardio
    const resLongWithout = scoreComposition({ tuple: tupleNoCardio, context: longCtx });
    expect(resLongWithout.breakdown.contextSynergy.score).toBe(1.0);
    expect(resLongWith.breakdown.contextSynergy.score).toBe(
      resLongWithout.breakdown.contextSynergy.score
    );

    // 'started' cardio is labeled in corso, not completed
    const resStarted = scoreComposition({ tuple: tupleWithCardio, context: startedCtx });
    expect(
      resStarted.breakdown.contextSynergy.rationale.some(r => r.includes('avviata (in corso)'))
    ).toBe(true);

    // Missing cardio duration triggers warning & partially_evaluable without null->0 coercion
    const resMissingDur = scoreComposition({ tuple: tupleWithCardio, context: missingDurCtx });
    expect(resMissingDur.breakdown.contextSynergy.evaluability).toBe('partially_evaluable');
    expect(resMissingDur.breakdown.contextSynergy.missingDataWarnings.length).toBeGreaterThan(0);
  });

  // 26. M.3.2.9.3.4: Assenza di bonus numerici arbitrari da intensity su stress e profileAffinity
  it('26. keeps jointSpinalStress and profileAffinity scores strictly invariant across intensity levels', () => {
    const tuple: CandidateTuple = {
      functionals: [squatCandidate, pushupCandidate, pullupCandidate],
      cardio: rowerCardio,
    };
    const profile = getConditioningProfile('aerobic_endurance');

    const resControlled = scoreComposition({ tuple, profile, intensity: 'controlled' });
    const resChallenging = scoreComposition({ tuple, profile, intensity: 'challenging' });
    const resPeak = scoreComposition({ tuple, profile, intensity: 'peak' });

    expect(resControlled.breakdown.jointSpinalStress.score).toBe(
      resChallenging.breakdown.jointSpinalStress.score
    );
    expect(resPeak.breakdown.jointSpinalStress.score).toBe(
      resChallenging.breakdown.jointSpinalStress.score
    );
    expect(resControlled.breakdown.profileAffinity.score).toBe(
      resChallenging.breakdown.profileAffinity.score
    );
    expect(resPeak.breakdown.profileAffinity.score).toBe(
      resChallenging.breakdown.profileAffinity.score
    );
  });

  // 27. M.3.2.9.3.4: Contesto privo di esposizioni risolvibili con gap qualitativi -> not_evaluable; vuoto pulito -> not_applicable
  it('27. classifies empty context with data-quality gaps as not_evaluable (score null) and clean empty context as not_applicable', () => {
    const tuple: CandidateTuple = { functionals: [squatCandidate, pushupCandidate] };

    const cleanEmptyCtx = makeMockContext({
      requestedMode: 'executed',
      status: 'ready',
      completeness: 'complete',
      hasObservablePriorWork: false,
      patternExposures: [],
      muscleExposures: [],
      cardio: null,
      metcon: null,
    });
    const resClean = scoreComposition({ tuple, context: cleanEmptyCtx });
    expect(resClean.breakdown.contextSynergy.evaluability).toBe('not_applicable');
    expect(resClean.breakdown.contextSynergy.score).toBeNull();

    const gappedEmptyCtx = makeMockContext({
      requestedMode: 'executed',
      status: 'incomplete',
      completeness: 'partial',
      hasObservablePriorWork: false,
      patternExposures: [],
      muscleExposures: [],
      dataQuality: {
        isSourceComplete: false,
        warnings: [
          { code: 'metcon_unresolved_snapshot', message: 'Snapshot S1-U non risolto' },
        ],
        hasIncompleteOrUnresolvedSnapshots: true,
        hasUnclassifiedExercises: false,
        hasMissingQuantitativeData: false,
        legacyCardioWithoutStatus: true,
      },
    });
    const resGapped = scoreComposition({ tuple, context: gappedEmptyCtx });
    expect(resGapped.breakdown.contextSynergy.evaluability).toBe('not_evaluable');
    expect(resGapped.breakdown.contextSynergy.score).toBeNull();
    expect(resGapped.breakdown.contextSynergy.missingDataWarnings.length).toBeGreaterThan(0);
  });
});
