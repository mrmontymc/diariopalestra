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
      cardios: [],
    };
    const withCardio: CandidateTuple = {
      functionals: [squatCandidate, pushupCandidate],
      cardios: [rowerCardio],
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
      cardios: [],
    };
    const withCardio: CandidateTuple = {
      functionals: [squatCandidate, pushupCandidate],
      cardios: [rowerCardio],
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
      cardios: [],
    };
    const tupleWith: CandidateTuple = {
      functionals: [squatCandidate, pushupCandidate, pullupCandidate],
      cardios: [rowerCardio],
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
      cardios: [rowerCardio],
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
      cardios: [],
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
      cardios: [],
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
      cardios: [],
    };

    const res = scoreComposition({ tuple, context: ctx });

    // air_squat (S1-R) is penalized
    expect(res.breakdown.contextSynergy.rationale.some(r => r.includes('S1-R'))).toBe(true);
    // push_up is S1-U and must not be semantically evaluated or penalized
    expect(res.breakdown.contextSynergy.rationale.some(r => r.includes('S1-U'))).toBe(false);
  });

  // 12. Contesto mancante o non valutabile
  it('12. missing or standalone context is explicitly marked not_applicable with score null', () => {
    const tuple: CandidateTuple = { functionals: [squatCandidate, pushupCandidate], cardios: [] };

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
      cardios: [rowerCardio],
    };
    const tupleB: CandidateTuple = {
      functionals: [pullupCandidate, squatCandidate, pushupCandidate],
      cardios: [rowerCardio],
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
      cardios: [rowerCardio],
    };
    const snapshotJson = JSON.stringify(tuple);

    scoreComposition({ tuple, profile: getConditioningProfile('aerobic_endurance') });

    expect(JSON.stringify(tuple)).toBe(snapshotJson);
  });

  // 15. Assenza di ranking ponderato arbitrario (totalScore === null)
  it('15. totalScore is explicitly null: no premature weighted ranking or arbitrary multipliers', () => {
    const tuple: CandidateTuple = {
      functionals: [squatCandidate, pushupCandidate, pullupCandidate],
      cardios: [rowerCardio],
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
      cardios: [rowerCardio],
    };
    const tupleNoCardio: CandidateTuple = {
      functionals: [squatCandidate, pushupCandidate],
      cardios: [],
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
      cardios: [rowerCardio],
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
    const tuple: CandidateTuple = {
      functionals: [squatCandidate, pushupCandidate],
      cardios: [],
    };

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

describe('M.4.1 — Semantic Integrity, Context Synergy & Scoring Consistency Unit Tests', () => {
  const airSquat = makeMockCandidate({
    variantId: 'm41_air_squat',
    primaryPattern: 'squat',
    secondaryPatterns: [],
    primaryMuscleGroup: 'gambe',
    secondaryMuscles: ['glutei'],
  });
  const strictPress = makeMockCandidate({
    variantId: 'm41_strict_press',
    primaryPattern: 'push_vertical',
    secondaryPatterns: [],
    primaryMuscleGroup: 'spalle',
    secondaryMuscles: ['braccia'],
  });
  const thrusterFull = makeMockCandidate({
    variantId: 'm41_thruster',
    primaryPattern: 'squat',
    secondaryPatterns: ['push_vertical'],
    primaryMuscleGroup: 'full',
    secondaryMuscles: [],
  });
  const compositeManMaker = makeMockCandidate({
    variantId: 'm41_man_maker',
    primaryPattern: 'hinge',
    secondaryPatterns: ['push_horizontal', 'pull_horizontal', 'squat'],
    primaryMuscleGroup: 'full',
    secondaryMuscles: [],
  });
  const cleanCore = makeMockCandidate({
    variantId: 'm41_plank',
    primaryPattern: 'core_stability',
    secondaryPatterns: [],
    primaryMuscleGroup: 'core',
    secondaryMuscles: [],
  });
  const cleanPullup = makeMockCandidate({
    variantId: 'm41_pull_up',
    primaryPattern: 'pull_vertical',
    secondaryPatterns: [],
    primaryMuscleGroup: 'dorso',
    secondaryMuscles: ['braccia'],
  });
  const rowUpper = makeMockCandidate({
    variantId: 'm41_row',
    primaryPattern: 'pull_horizontal',
    secondaryPatterns: [],
    primaryMuscleGroup: 'dorso',
    secondaryMuscles: ['braccia'],
  });
  const swingPosterior = makeMockCandidate({
    variantId: 'm41_kb_swing',
    primaryPattern: 'hinge',
    secondaryPatterns: ['ballistic_power'],
    primaryMuscleGroup: 'catena_posteriore',
    secondaryMuscles: ['glutei', 'dorso'],
  });
  const tricepsFocus = makeMockCandidate({
    variantId: 'm41_dips',
    primaryPattern: 'push_vertical',
    secondaryPatterns: ['push_horizontal'],
    primaryMuscleGroup: 'braccia',
    secondaryMuscles: ['petto', 'spalle'],
  });

  // G1a. Context synergy: secondary pattern & muscle exposures + candidate secondaryPatterns/secondaryMuscles
  it('G1a. detects secondary pattern and secondary muscle overlaps in both context exposures and candidate movements', () => {
    // Session had Military Press (push_vertical 3x8) + Bench Press (push_horizontal 4x8) -> heavy push_vertical + secondary braccia (7 sets)
    const ctxUpperPush = makeMockContext({
      requestedMode: 'executed',
      patternExposures: [
        {
          pattern: 'push_vertical',
          exerciseCount: 1,
          primaryExerciseCount: 1,
          secondaryExerciseCount: 0,
          completedSets: 3,
          plannedSets: null,
          primaryCompletedSets: 3,
          secondaryCompletedSets: null,
          primaryPlannedSets: null,
          secondaryPlannedSets: null,
        },
        {
          pattern: 'push_horizontal',
          exerciseCount: 1,
          primaryExerciseCount: 1,
          secondaryExerciseCount: 0,
          completedSets: 4,
          plannedSets: null,
          primaryCompletedSets: 4,
          secondaryCompletedSets: null,
          primaryPlannedSets: null,
          secondaryPlannedSets: null,
        },
      ],
      muscleExposures: [
        {
          muscleGroup: 'braccia',
          exerciseCount: 2,
          primaryExerciseCount: 0,
          secondaryExerciseCount: 2,
          primaryCompletedSets: 0,
          secondaryCompletedSets: 7,
          primaryPlannedSets: null,
          secondaryPlannedSets: null,
          loadKgTonnage: null,
          loadKgPerSideTonnage: null,
        },
      ],
    });

    // Thruster hits push_vertical via secondaryPatterns; Strict Press hits push_vertical via primaryPattern; Swing+Core hits neither
    const resClean = scoreComposition({
      tuple: { functionals: [swingPosterior, cleanCore] },
      context: ctxUpperPush,
    });
    const resSecPat = scoreComposition({
      tuple: { functionals: [thrusterFull, swingPosterior] },
      context: ctxUpperPush,
    });
    const resPrimPat = scoreComposition({
      tuple: { functionals: [strictPress, swingPosterior] },
      context: ctxUpperPush,
    });
    const resSecMuscle = scoreComposition({
      tuple: { functionals: [tricepsFocus, swingPosterior] },
      context: ctxUpperPush,
    });

    // Secondary pattern hit on thruster is penalized vs clean hinge+core, and primary pattern hit on strictPress is penalized even more
    expect(resSecPat.breakdown.contextSynergy.score!).toBeLessThan(
      resClean.breakdown.contextSynergy.score!
    );
    expect(resPrimPat.breakdown.contextSynergy.score!).toBeLessThan(
      resSecPat.breakdown.contextSynergy.score!
    );
    // Secondary muscle exposure on braccia penalizes tricepsFocus (primary braccia + push_vertical)
    expect(resSecMuscle.breakdown.contextSynergy.score!).toBeLessThan(
      resClean.breakdown.contextSynergy.score!
    );
  });

  // G1b. Composite bounding & no synthetic muscle expansion for 'full'
  it('G1b. bounds composite penalties and never synthesizes fake muscles for primaryMuscleGroup "full"', () => {
    const ctxBroad = makeMockContext({
      requestedMode: 'executed',
      patternExposures: [
        {
          pattern: 'push_horizontal',
          exerciseCount: 2,
          primaryExerciseCount: 2,
          secondaryExerciseCount: 0,
          completedSets: 6,
          plannedSets: null,
          primaryCompletedSets: 6,
          secondaryCompletedSets: null,
          primaryPlannedSets: null,
          secondaryPlannedSets: null,
        },
        {
          pattern: 'pull_horizontal',
          exerciseCount: 2,
          primaryExerciseCount: 2,
          secondaryExerciseCount: 0,
          completedSets: 6,
          plannedSets: null,
          primaryCompletedSets: 6,
          secondaryCompletedSets: null,
          primaryPlannedSets: null,
          secondaryPlannedSets: null,
        },
        {
          pattern: 'squat',
          exerciseCount: 2,
          primaryExerciseCount: 2,
          secondaryExerciseCount: 0,
          completedSets: 6,
          plannedSets: null,
          primaryCompletedSets: 6,
          secondaryCompletedSets: null,
          primaryPlannedSets: null,
          secondaryPlannedSets: null,
        },
      ],
      muscleExposures: [
        {
          muscleGroup: 'gambe',
          exerciseCount: 2,
          primaryExerciseCount: 2,
          secondaryExerciseCount: 0,
          primaryCompletedSets: 6,
          secondaryCompletedSets: 0,
          primaryPlannedSets: null,
          secondaryPlannedSets: null,
          loadKgTonnage: null,
          loadKgPerSideTonnage: null,
        },
      ],
    });

    const resComposite = scoreComposition({
      tuple: { functionals: [compositeManMaker, swingPosterior] },
      context: ctxBroad,
    });

    // Pattern penalty is bounded per movement (<= 0.20, so >= 0.80) and no synthetic muscle penalty is added for 'full'
    expect(resComposite.breakdown.contextSynergy.score).toBeGreaterThanOrEqual(0.8);
    expect(resComposite.breakdown.contextSynergy.score).toBeLessThan(1.0);
    expect(
      resComposite.breakdown.contextSynergy.rationale.some(r =>
        r.includes('senza espansione muscolare sintetica')
      )
    ).toBe(true);
    expect(
      resComposite.breakdown.contextSynergy.rationale.some(r =>
        r.includes('Distretti muscolari complementari')
      )
    ).toBe(true);

    // Also verify muscleDistribution handles 'full' in muscleFocusHint cleanly
    const powerSprint = getConditioningProfile('power_sprint')!;
    const resFullFocus = scoreComposition({
      tuple: { functionals: [thrusterFull, cleanPullup] },
      profile: powerSprint,
    });
    expect(
      resFullFocus.breakdown.muscleDistribution.rationale.some(r => r.includes('power_sprint'))
    ).toBe(true);
  });

  // G1c. Prior METCON S1-R semantic overlap (patterns + muscles) vs exact repeat vs S1-U/S2/S3
  it('G1c. evaluates prior METCON S1-R semantic overlaps without double-penalizing exact repeats and strictly ignoring S1-U/S2/S3', () => {
    const s1rPull: MetconBridgedMovementExposure = {
      name: 'Pull-up Precedente',
      repsOrDist: '10',
      variantId: 'prior_pullup_id',
      snapshotStatus: 'resolved',
      snapshotCategory: 'S1-R',
      primaryPattern: 'pull_vertical',
      secondaryPatterns: ['pull_horizontal'],
      primaryMuscleGroup: 'dorso',
      secondaryMuscles: ['braccia'],
      jointImpact: 'low',
      lumbarLoad: 'none',
      axialLoad: 'none',
      technicalComplexity: 'intermediate',
      eligibilityRestrictions: [],
      isBodyweight: true,
      isCardio: false,
      snapshotError: null,
    };
    const s2LegacySquat: MetconBridgedMovementExposure = {
      name: 'Legacy Squat',
      repsOrDist: '15',
      variantId: null,
      snapshotStatus: 'legacy_missing',
      snapshotCategory: 'S2',
      primaryPattern: 'squat',
      secondaryPatterns: [],
      primaryMuscleGroup: 'gambe',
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
    const s3InvalidPress: MetconBridgedMovementExposure = {
      name: 'Invalid Press',
      repsOrDist: '12',
      variantId: 'bad_id',
      snapshotStatus: 'invalid',
      snapshotCategory: 'S3',
      primaryPattern: 'push_vertical',
      secondaryPatterns: [],
      primaryMuscleGroup: 'spalle',
      secondaryMuscles: [],
      jointImpact: null,
      lumbarLoad: null,
      axialLoad: null,
      technicalComplexity: null,
      eligibilityRestrictions: [],
      isBodyweight: null,
      isCardio: null,
      snapshotError: 'corrupt',
    };

    const ctxMetcon = makeMockContext({
      requestedMode: 'executed',
      metcon: {
        present: true,
        executionState: 'executed',
        executionStatus: 'completed',
        semanticClassificationStatus: 'partial',
        snapshotDistribution: {
          total: 3,
          resolvedCount: 1,
          unresolvedCount: 0,
          legacyMissingCount: 1,
          invalidCount: 1,
        },
        movements: [s1rPull, s2LegacySquat, s3InvalidPress],
        title: 'Prior WOD',
        type: 'amrap',
        movementsCount: 3,
        roundsCompleted: 4,
        partialReps: 0,
        elapsedTimeSec: 600,
        targetRounds: null,
        timeCapSec: 600,
      },
      dataQuality: {
        isSourceComplete: false,
        warnings: [],
        hasIncompleteOrUnresolvedSnapshots: true,
        hasUnclassifiedExercises: false,
        hasMissingQuantitativeData: false,
        legacyCardioWithoutStatus: false,
      },
    });

    const exactRepeatCand = makeMockCandidate({
      variantId: 'prior_pullup_id',
      primaryPattern: 'pull_vertical',
      secondaryPatterns: ['pull_horizontal'],
      primaryMuscleGroup: 'dorso',
      secondaryMuscles: ['braccia'],
    });

    const resUnrelated = scoreComposition({
      tuple: { functionals: [airSquat, cleanCore] },
      context: ctxMetcon,
    });
    const resSemanticMatch = scoreComposition({
      tuple: { functionals: [cleanPullup, airSquat] },
      context: ctxMetcon,
    });
    const resExactRepeat = scoreComposition({
      tuple: { functionals: [exactRepeatCand, airSquat] },
      context: ctxMetcon,
    });

    // S2 (squat/gambe) and S3 (push_vertical/spalle) are NOT evaluated -> clean unrelated tuple keeps 1.0
    expect(resUnrelated.breakdown.contextSynergy.score).toBe(1.0);
    // Semantic match against S1-R (different variantId, same pull_vertical/dorso) is penalized
    expect(resSemanticMatch.breakdown.contextSynergy.score!).toBeLessThan(1.0);
    // Exact repeat is penalized strictly more (-0.25) than semantic substitute, without stacking extra semantic penalty on top
    expect(resExactRepeat.breakdown.contextSynergy.score!).toBe(0.75);
    expect(resExactRepeat.breakdown.contextSynergy.score!).toBeLessThan(
      resSemanticMatch.breakdown.contextSynergy.score!
    );
  });

  // G2. Data integrity: no null -> 0 coercion and distinction between explicit 0 vs null
  it('G2. never coerces null sets into 0 and distinguishes explicit 0 sets from missing quantitative data', () => {
    const ctxNullSets = makeMockContext({
      requestedMode: 'executed',
      patternExposures: [
        {
          pattern: 'squat',
          exerciseCount: 1,
          primaryExerciseCount: 1,
          secondaryExerciseCount: 0,
          completedSets: null,
          plannedSets: null,
          primaryCompletedSets: null,
          secondaryCompletedSets: null,
          primaryPlannedSets: null,
          secondaryPlannedSets: null,
        },
      ],
    });

    const ctxExplicitZeroSets = makeMockContext({
      requestedMode: 'executed',
      patternExposures: [
        {
          pattern: 'squat',
          exerciseCount: 1,
          primaryExerciseCount: 1,
          secondaryExerciseCount: 0,
          completedSets: 0,
          plannedSets: null,
          primaryCompletedSets: 0,
          secondaryCompletedSets: null,
          primaryPlannedSets: null,
          secondaryPlannedSets: null,
        },
      ],
    });

    const resNull = scoreComposition({
      tuple: { functionals: [airSquat, cleanPullup] },
      context: ctxNullSets,
    });
    const resZero = scoreComposition({
      tuple: { functionals: [airSquat, cleanPullup] },
      context: ctxExplicitZeroSets,
    });

    expect(resNull.breakdown.contextSynergy.evaluability).toBe('partially_evaluable');
    expect(resNull.breakdown.contextSynergy.missingDataWarnings.length).toBeGreaterThan(0);

    expect(resZero.breakdown.contextSynergy.evaluability).toBe('fully_evaluable');
    expect(resZero.breakdown.contextSynergy.missingDataWarnings).toHaveLength(0);
    expect(resZero.breakdown.contextSynergy.score).toBe(1.0);
  });

  // G3. Scoring consistency: motorPattern decoupled from profile + primary-secondary pattern overlap + profileAffinity secondaryPatterns
  it('G3. decouples motorPattern from profile, detects primary-secondary pattern overlap, and recognizes secondaryPatterns in profileAffinity', () => {
    const profiles = [
      null,
      getConditioningProfile('aerobic_endurance')!,
      getConditioningProfile('metabolic_threshold')!,
      getConditioningProfile('strength_endurance')!,
      getConditioningProfile('power_sprint')!,
      getConditioningProfile('low_impact_aerobic')!,
    ];

    const baselineScores = profiles.map(profile =>
      scoreComposition({
        tuple: { functionals: [airSquat, strictPress, cleanPullup] },
        profile,
      }).breakdown.motorPattern
    );

    for (let i = 1; i < baselineScores.length; i++) {
      expect(baselineScores[i].score).toBe(baselineScores[0].score);
      expect(baselineScores[i].rationale).toEqual(baselineScores[0].rationale);
    }

    // DA-02: Thruster (primary squat, secondary push_vertical) + Strict Press (primary push_vertical) overlaps more than Air Squat + Strict Press
    const cleanPair = scoreComposition({
      tuple: { functionals: [airSquat, strictPress] },
    });
    const overlappingPairAB = scoreComposition({
      tuple: { functionals: [thrusterFull, strictPress] },
    });
    const overlappingPairBA = scoreComposition({
      tuple: { functionals: [strictPress, thrusterFull] },
    });

    expect(overlappingPairAB.breakdown.motorPattern.score).toBe(
      overlappingPairBA.breakdown.motorPattern.score
    );
    expect(overlappingPairAB.breakdown.motorPattern.score!).toBeLessThan(
      cleanPair.breakdown.motorPattern.score!
    );

    // profileAffinity recognizes secondaryPatterns (swingPosterior has primary hinge, secondary ballistic_power -> favored by power_sprint over rowUpper pull_horizontal)
    const powerSprint = getConditioningProfile('power_sprint')!;
    const withSecPreferred = scoreComposition({
      tuple: { functionals: [swingPosterior, airSquat] },
      profile: powerSprint,
    });
    const withoutSecPreferred = scoreComposition({
      tuple: { functionals: [rowUpper, airSquat] },
      profile: powerSprint,
    });
    expect(withSecPreferred.breakdown.profileAffinity.score!).toBeGreaterThan(
      withoutSecPreferred.breakdown.profileAffinity.score!
    );
  });
});

describe('MCP-2-A — Multi-Cardio Composition Scoring Compatibility', () => {
  const fnSquat = makeMockCandidate({
    variantId: 'mc_score_squat',
    primaryPattern: 'squat',
    primaryMuscleGroup: 'gambe',
    metadata: {
      jointImpact: 'low',
      lumbarLoad: 'none',
      axialLoad: 'none',
      technicalComplexity: 'beginner',
      eligibility: 'eligible',
    },
  });
  const fnPush = makeMockCandidate({
    variantId: 'mc_score_push',
    primaryPattern: 'push_horizontal',
    primaryMuscleGroup: 'petto',
    metadata: {
      jointImpact: 'low',
      lumbarLoad: 'none',
      axialLoad: 'none',
      technicalComplexity: 'beginner',
      eligibility: 'eligible',
    },
  });
  const crBikeLow = makeMockCandidate({
    variantId: 'mc_score_bike',
    isCardio: true,
    primaryPattern: 'cyclic_cardio',
    primaryMuscleGroup: 'gambe',
    metadata: {
      jointImpact: 'low',
      lumbarLoad: 'none',
      axialLoad: 'none',
      technicalComplexity: 'beginner',
      eligibility: 'eligible',
    },
  });
  const crRunHigh = makeMockCandidate({
    variantId: 'mc_score_run',
    isCardio: true,
    primaryPattern: 'cyclic_cardio',
    primaryMuscleGroup: 'gambe',
    metadata: {
      jointImpact: 'high',
      lumbarLoad: 'low',
      axialLoad: 'none',
      technicalComplexity: 'beginner',
      eligibility: 'eligible',
    },
  });
  const crJumpHigh = makeMockCandidate({
    variantId: 'mc_score_jump',
    isCardio: true,
    primaryPattern: 'cyclic_cardio',
    primaryMuscleGroup: 'gambe',
    metadata: {
      jointImpact: 'high',
      lumbarLoad: 'none',
      axialLoad: 'none',
      technicalComplexity: 'intermediate',
      eligibility: 'eligible',
    },
  });

  it('1. evaluates all cardios[] in candidateVariantIds, jointSpinalStress and contextSynergy without inflating functional motorPattern or muscleDistribution', () => {
    const tZero: CandidateTuple = { functionals: [fnSquat, fnPush], cardios: [] };
    const tOne: CandidateTuple = { functionals: [fnSquat, fnPush], cardios: [crBikeLow] };
    const tTwoFwd: CandidateTuple = {
      functionals: [fnSquat, fnPush],
      cardios: [crBikeLow, crRunHigh],
    };
    const tTwoRev: CandidateTuple = {
      functionals: [fnSquat, fnPush],
      cardios: [crRunHigh, crBikeLow],
    };
    const tThreeHigh: CandidateTuple = {
      functionals: [fnSquat, fnPush],
      cardios: [crBikeLow, crRunHigh, crJumpHigh],
    };

    const resZero = scoreComposition({ tuple: tZero });
    const resOne = scoreComposition({ tuple: tOne });
    const resTwoFwd = scoreComposition({ tuple: tTwoFwd });
    const resTwoRev = scoreComposition({ tuple: tTwoRev });
    const resThreeHigh = scoreComposition({ tuple: tThreeHigh });

    expect(resZero.hasCardio).toBe(false);
    expect(resOne.hasCardio).toBe(true);
    expect(resTwoFwd.hasCardio).toBe(true);
    expect(resThreeHigh.hasCardio).toBe(true);

    // Order independence across cardios[]
    expect(resTwoFwd.candidateVariantIds).toEqual([
      'mc_score_bike',
      'mc_score_push',
      'mc_score_run',
      'mc_score_squat',
    ]);
    expect(resTwoFwd.candidateVariantIds).toEqual(resTwoRev.candidateVariantIds);
    expect(resTwoFwd.breakdown).toEqual(resTwoRev.breakdown);

    // motorPattern & muscleDistribution stay isolated strictly on functionals
    expect(resTwoFwd.breakdown.motorPattern.score).toBe(resZero.breakdown.motorPattern.score);
    expect(resThreeHigh.breakdown.motorPattern.score).toBe(resZero.breakdown.motorPattern.score);
    expect(resTwoFwd.breakdown.muscleDistribution.score).toBe(
      resZero.breakdown.muscleDistribution.score
    );

    // jointSpinalStress reflects ALL cardios (2 high-impact cardios trigger joint impact penalty)
    expect(resThreeHigh.breakdown.jointSpinalStress.score!).toBeLessThan(
      resOne.breakdown.jointSpinalStress.score!
    );

    // All 5 dimensions present & totalScore strictly null
    expect(resThreeHigh.totalScore).toBeNull();
    expect(Object.keys(resThreeHigh.breakdown).sort()).toEqual([
      'contextSynergy',
      'jointSpinalStress',
      'motorPattern',
      'muscleDistribution',
      'profileAffinity',
    ]);
  });

  it('2. DA-2 binary cardio affinity: multi-cardio receives identical profileAffinity score to single cardio', () => {
    const profileCore = getConditioningProfile('aerobic_endurance')!;
    const profileStrength = getConditioningProfile('strength_endurance')!;

    const oneCardio: CandidateTuple = { functionals: [fnSquat, fnPush], cardios: [crBikeLow] };
    const twoCardios: CandidateTuple = {
      functionals: [fnSquat, fnPush],
      cardios: [crBikeLow, crRunHigh],
    };
    const threeCardios: CandidateTuple = {
      functionals: [fnSquat, fnPush],
      cardios: [crBikeLow, crRunHigh, crJumpHigh],
    };

    for (const profile of [profileCore, profileStrength]) {
      const s1 = scoreComposition({ tuple: oneCardio, profile });
      const s2 = scoreComposition({ tuple: twoCardios, profile });
      const s3 = scoreComposition({ tuple: threeCardios, profile });

      expect(s2.breakdown.profileAffinity.score).toBe(s1.breakdown.profileAffinity.score);
      expect(s3.breakdown.profileAffinity.score).toBe(s1.breakdown.profileAffinity.score);
    }
  });

  it('3. contextSynergy checks S1-R variant repetition across all cardios[] and flags missing stress metadata on extra cardio without null->0 coercion', () => {
    const ctxPriorRun = makeMockContext({
      requestedMode: 'executed',
      metcon: {
        present: true,
        executionState: 'executed',
        executionStatus: 'completed',
        semanticClassificationStatus: 'classified',
        snapshotDistribution: {
          total: 1,
          resolvedCount: 1,
          unresolvedCount: 0,
          legacyMissingCount: 0,
          invalidCount: 0,
        },
        movements: [
          {
            name: 'Run',
            repsOrDist: '400m',
            variantId: 'mc_score_run',
            snapshotStatus: 'resolved',
            snapshotCategory: 'S1-R',
            primaryPattern: 'cyclic_cardio',
            secondaryPatterns: [],
            primaryMuscleGroup: 'gambe',
            secondaryMuscles: [],
            jointImpact: 'high',
            lumbarLoad: 'low',
            axialLoad: 'none',
            technicalComplexity: 'beginner',
            eligibilityRestrictions: [],
            isBodyweight: true,
            isCardio: true,
            snapshotError: null,
          },
        ],
        title: 'Prior Run WOD',
        type: 'for_time',
        movementsCount: 1,
        roundsCompleted: 1,
        partialReps: 0,
        elapsedTimeSec: 600,
        targetRounds: 1,
        timeCapSec: 900,
      },
    });

    const withoutRun: CandidateTuple = {
      functionals: [fnSquat, fnPush],
      cardios: [crBikeLow],
    };
    const withRunAsSecondCardio: CandidateTuple = {
      functionals: [fnSquat, fnPush],
      cardios: [crBikeLow, crRunHigh],
    };

    const resWithout = scoreComposition({ tuple: withoutRun, context: ctxPriorRun });
    const resWith = scoreComposition({ tuple: withRunAsSecondCardio, context: ctxPriorRun });

    expect(resWith.breakdown.contextSynergy.score!).toBeLessThan(
      resWithout.breakdown.contextSynergy.score!
    );

    // Missing metadata on second cardio triggers partially_evaluable and score: null
    const crMissingStress = makeMockCandidate({
      variantId: 'mc_score_missing_cr',
      isCardio: true,
      primaryPattern: 'cyclic_cardio',
      metadata: {
        jointImpact: undefined as unknown as any,
        lumbarLoad: 'none',
        axialLoad: 'none',
        technicalComplexity: 'beginner',
        eligibility: 'eligible',
      },
    });
    const resMissing = scoreComposition({
      tuple: { functionals: [fnSquat, fnPush], cardios: [crBikeLow, crMissingStress] },
    });
    expect(resMissing.breakdown.jointSpinalStress.evaluability).toBe('partially_evaluable');
    expect(resMissing.breakdown.jointSpinalStress.score).toBeNull();
    expect(resMissing.totalScore).toBeNull();

    // Multi-cardio cardio-only keeps functional dimensions not_evaluable (null) while scoring stress
    const resCardioOnly = scoreComposition({
      tuple: { functionals: [], cardios: [crBikeLow, crRunHigh] },
      profile: getConditioningProfile('aerobic_endurance'),
    });
    expect(resCardioOnly.hasCardio).toBe(true);
    expect(resCardioOnly.breakdown.motorPattern.evaluability).toBe('not_evaluable');
    expect(resCardioOnly.breakdown.motorPattern.score).toBeNull();
    expect(resCardioOnly.breakdown.muscleDistribution.score).toBeNull();
    expect(resCardioOnly.breakdown.profileAffinity.score).toBeNull();
    expect(resCardioOnly.breakdown.jointSpinalStress.evaluability).toBe('fully_evaluable');
    expect(typeof resCardioOnly.breakdown.jointSpinalStress.score).toBe('number');
    expect(resCardioOnly.totalScore).toBeNull();
  });
});

describe('MCP-2-B — Multi-Cardio Scoring & DA-2 Invariants', () => {
  const fnSquat = makeMockCandidate({
    variantId: 'b_fn_squat',
    primaryPattern: 'squat',
    primaryMuscleGroup: 'gambe',
    metadata: {
      jointImpact: 'low',
      lumbarLoad: 'low',
      axialLoad: 'none',
      technicalComplexity: 'beginner',
      eligibility: 'eligible',
    },
  });
  const fnPull = makeMockCandidate({
    variantId: 'b_fn_pull',
    primaryPattern: 'pull_vertical',
    primaryMuscleGroup: 'dorso',
    metadata: {
      jointImpact: 'low',
      lumbarLoad: 'none',
      axialLoad: 'none',
      technicalComplexity: 'intermediate',
      eligibility: 'eligible',
    },
  });
  const crBike = makeMockCandidate({
    variantId: 'b_cr_bike',
    isCardio: true,
    primaryPattern: 'cyclic_cardio',
    primaryMuscleGroup: 'gambe',
    metadata: {
      jointImpact: 'low',
      lumbarLoad: 'none',
      axialLoad: 'none',
      technicalComplexity: 'beginner',
      eligibility: 'eligible',
    },
  });
  const crRow = makeMockCandidate({
    variantId: 'b_cr_row',
    isCardio: true,
    primaryPattern: 'cyclic_cardio',
    primaryMuscleGroup: 'full',
    metadata: {
      jointImpact: 'low',
      lumbarLoad: 'low',
      axialLoad: 'none',
      technicalComplexity: 'beginner',
      eligibility: 'eligible',
    },
  });
  const crRun = makeMockCandidate({
    variantId: 'b_cr_run',
    isCardio: true,
    primaryPattern: 'cyclic_cardio',
    primaryMuscleGroup: 'gambe',
    metadata: {
      jointImpact: 'high',
      lumbarLoad: 'low',
      axialLoad: 'none',
      technicalComplexity: 'beginner',
      eligibility: 'eligible',
    },
  });
  const crJump = makeMockCandidate({
    variantId: 'b_cr_jump',
    isCardio: true,
    primaryPattern: 'cyclic_cardio',
    primaryMuscleGroup: 'gambe',
    metadata: {
      jointImpact: 'high',
      lumbarLoad: 'none',
      axialLoad: 'none',
      technicalComplexity: 'intermediate',
      eligibility: 'eligible',
    },
  });

  it('1-5,8-9. handles 0, 1, 2, and 3+ cardios accurately, includes all distinct IDs in candidateVariantIds, isolates motorPattern/muscleDistribution to functionals, and keeps totalScore === null', () => {
    const profile = getConditioningProfile('aerobic_endurance')!;
    const t0: CandidateTuple = { functionals: [fnSquat, fnPull], cardios: [] };
    const t1: CandidateTuple = { functionals: [fnSquat, fnPull], cardios: [crBike] };
    const t2: CandidateTuple = { functionals: [fnSquat, fnPull], cardios: [crBike, crRow] };
    const t3: CandidateTuple = {
      functionals: [fnSquat, fnPull],
      cardios: [crBike, crRow, crRun],
    };
    const t4: CandidateTuple = {
      functionals: [fnSquat, fnPull],
      cardios: [crBike, crRow, crRun, crJump],
    };

    const r0 = scoreComposition({ tuple: t0, profile });
    const r1 = scoreComposition({ tuple: t1, profile });
    const r2 = scoreComposition({ tuple: t2, profile });
    const r3 = scoreComposition({ tuple: t3, profile });
    const r4 = scoreComposition({ tuple: t4, profile });

    expect(r0.hasCardio).toBe(false);
    expect(r1.hasCardio).toBe(true);
    expect(r2.hasCardio).toBe(true);
    expect(r3.hasCardio).toBe(true);
    expect(r4.hasCardio).toBe(true);

    expect(r0.candidateVariantIds).toEqual(['b_fn_pull', 'b_fn_squat']);
    expect(r1.candidateVariantIds).toEqual(['b_cr_bike', 'b_fn_pull', 'b_fn_squat']);
    expect(r2.candidateVariantIds).toEqual(['b_cr_bike', 'b_cr_row', 'b_fn_pull', 'b_fn_squat']);
    expect(r3.candidateVariantIds).toEqual([
      'b_cr_bike',
      'b_cr_row',
      'b_cr_run',
      'b_fn_pull',
      'b_fn_squat',
    ]);
    expect(r4.candidateVariantIds).toEqual([
      'b_cr_bike',
      'b_cr_jump',
      'b_cr_row',
      'b_cr_run',
      'b_fn_pull',
      'b_fn_squat',
    ]);

    for (const res of [r0, r1, r2, r3, r4]) {
      expect(res.totalScore).toBeNull();
      expect(res.breakdown.motorPattern.score).toBe(r0.breakdown.motorPattern.score);
      expect(res.breakdown.muscleDistribution.score).toBe(
        r0.breakdown.muscleDistribution.score
      );
      expect(Object.keys(res.breakdown).sort()).toEqual([
        'contextSynergy',
        'jointSpinalStress',
        'motorPattern',
        'muscleDistribution',
        'profileAffinity',
      ]);
    }

    // Joint/spinal stress reflects high-impact cardio stations when 2 high-impact cardios are present
    expect(r4.breakdown.jointSpinalStress.score!).toBeLessThan(
      r2.breakdown.jointSpinalStress.score!
    );
  });

  it('6. produces identical scores, variant IDs, and breakdown regardless of functionals or cardios input ordering', () => {
    const profile = getConditioningProfile('metabolic_threshold')!;
    const ctx = makeMockContext({ requestedMode: 'planned' });

    const fwd = scoreComposition({
      tuple: {
        functionals: [fnSquat, fnPull],
        cardios: [crBike, crRow, crRun],
      },
      profile,
      context: ctx,
    });
    const rev = scoreComposition({
      tuple: {
        functionals: [fnPull, fnSquat],
        cardios: [crRun, crBike, crRow],
      },
      profile,
      context: ctx,
    });

    expect(fwd.candidateVariantIds).toEqual(rev.candidateVariantIds);
    expect(fwd.hasCardio).toBe(rev.hasCardio);
    expect(fwd.totalScore).toBeNull();
    expect(rev.totalScore).toBeNull();
    expect(fwd.breakdown).toEqual(rev.breakdown);
  });

  it('7. DA-2: never awards a bonus for c >= 2 compared to c === 1 across all 5 canonical conditioning profiles', () => {
    const profileIds = [
      'aerobic_endurance',
      'metabolic_threshold',
      'strength_endurance',
      'power_sprint',
      'low_impact_aerobic',
    ] as const;

    const c1: CandidateTuple = { functionals: [fnSquat, fnPull], cardios: [crBike] };
    const c2: CandidateTuple = { functionals: [fnSquat, fnPull], cardios: [crBike, crRow] };
    const c3: CandidateTuple = {
      functionals: [fnSquat, fnPull],
      cardios: [crBike, crRow, crRun],
    };

    for (const id of profileIds) {
      const profile = getConditioningProfile(id)!;
      const s1 = scoreComposition({ tuple: c1, profile });
      const s2 = scoreComposition({ tuple: c2, profile });
      const s3 = scoreComposition({ tuple: c3, profile });

      expect(s2.breakdown.profileAffinity.score).toBe(s1.breakdown.profileAffinity.score);
      expect(s3.breakdown.profileAffinity.score).toBe(s1.breakdown.profileAffinity.score);
      expect(s1.totalScore).toBeNull();
      expect(s2.totalScore).toBeNull();
      expect(s3.totalScore).toBeNull();
    }
  });

  it('10. strictly preserves evaluability states (fully_evaluable, partially_evaluable, not_evaluable, not_applicable) without null->0 coercion in multi-cardio tuples', () => {
    const fnMissingPattern = makeMockCandidate({
      variantId: 'b_fn_no_pat',
      primaryPattern: undefined as unknown as any,
      primaryMuscleGroup: 'petto',
      metadata: {
        jointImpact: 'low',
        lumbarLoad: 'none',
        axialLoad: 'none',
        technicalComplexity: 'beginner',
        eligibility: 'eligible',
      },
    });
    const crMissingAllStress = makeMockCandidate({
      variantId: 'b_cr_no_meta',
      isCardio: true,
      primaryPattern: 'cyclic_cardio',
      metadata: null as unknown as any,
    });

    // Partially evaluable motorPattern + profileAffinity + jointSpinalStress; not_applicable contextSynergy
    const partialRes = scoreComposition({
      tuple: {
        functionals: [fnSquat, fnMissingPattern],
        cardios: [crBike, crMissingAllStress],
      },
      profile: getConditioningProfile('aerobic_endurance')!,
      context: null,
    });
    expect(partialRes.totalScore).toBeNull();
    expect(partialRes.breakdown.motorPattern.evaluability).toBe('partially_evaluable');
    expect(typeof partialRes.breakdown.motorPattern.score).toBe('number');
    expect(partialRes.breakdown.jointSpinalStress.evaluability).toBe('partially_evaluable');
    expect(partialRes.breakdown.jointSpinalStress.score).toBeNull();
    expect(partialRes.breakdown.profileAffinity.evaluability).toBe('partially_evaluable');
    expect(partialRes.breakdown.profileAffinity.score).toBeNull();
    expect(partialRes.breakdown.contextSynergy.evaluability).toBe('not_applicable');
    expect(partialRes.breakdown.contextSynergy.score).toBeNull();

    // All stress missing -> not_evaluable (null), never 0
    const nonEvalStressRes = scoreComposition({
      tuple: {
        functionals: [
          makeMockCandidate({
            variantId: 'b_fn_no_meta',
            metadata: null as unknown as any,
          }),
        ],
        cardios: [crMissingAllStress],
      },
      profile: null,
    });
    expect(nonEvalStressRes.totalScore).toBeNull();
    expect(nonEvalStressRes.breakdown.jointSpinalStress.evaluability).toBe('not_evaluable');
    expect(nonEvalStressRes.breakdown.jointSpinalStress.score).toBeNull();
    expect(nonEvalStressRes.breakdown.profileAffinity.evaluability).toBe('not_applicable');
    expect(nonEvalStressRes.breakdown.profileAffinity.score).toBeNull();
  });
});



