import { describe, expect, it } from 'vitest';
import type { MetconConstraintSet } from '../types/metconEngine';
import type { MetconCandidate } from '../utils/metconCandidateAdapter';
import type {
  CompositionScoreBreakdown,
  DimensionScoreDetail,
  EvaluabilityStatus,
  ScoredCompositionResult,
} from '../utils/metconCompositionScorer';
import {
  computeParetoFrontier,
  paretoDominates,
  selectScoredComposition,
  type ScoredCandidateEntry,
} from '../utils/metconCompositionSelector';
import { getConditioningProfile } from '../utils/metconProfiles';
import type { CandidateTuple } from '../utils/metconSpaceGenerator';

function makeCandidate(id: string, isCardio = false): MetconCandidate {
  return {
    variantId: id,
    name: `Exercise ${id}`,
    category: isCardio ? 'cardio' : 'fondamentale',
    equipment: 'corpo libero',
    primaryPattern: isCardio ? 'cyclic_cardio' : 'squat',
    secondaryPatterns: [],
    primaryMuscleGroup: 'gambe',
    secondaryMuscles: [],
    prescriptions: [{ unit: 'ripetizioni', min: 10, max: 20 }],
    isBodyweight: true,
    isCardio,
    metadata: {
      jointImpact: 'low',
      lumbarLoad: 'none',
      axialLoad: 'none',
      technicalComplexity: 'beginner',
      eligibility: 'eligible',
    },
    variant: {
      id,
      name: `Exercise ${id}`,
      parentPattern: isCardio ? 'cyclic_cardio' : 'squat',
      category: isCardio ? 'cardio' : 'fondamentale',
      muscleGroup: 'gambe',
      equipment: 'corpo libero',
      defaultUnit: 'ripetizioni',
      progressionRule: 'linear',
      isDefaultInPdf: false,
    },
  };
}

function makeDim(
  score: number | null,
  evaluability: EvaluabilityStatus = score !== null ? 'fully_evaluable' : 'not_applicable'
): DimensionScoreDetail {
  return {
    evaluability,
    score,
    rationale: [],
    missingDataWarnings: [],
  };
}

function makeEntry(params: {
  id: string;
  hasCardio?: boolean;
  motorPattern: number | null;
  muscleDistribution: number | null;
  jointSpinalStress: number | null;
  profileAffinity: number | null;
  contextSynergy: number | null;
  evaluabilities?: Partial<Record<keyof CompositionScoreBreakdown, EvaluabilityStatus>>;
}): ScoredCandidateEntry {
  const fn1 = makeCandidate(`${params.id}_f1`, false);
  const fn2 = makeCandidate(`${params.id}_f2`, false);
  const cr = params.hasCardio ? makeCandidate(`${params.id}_cr`, true) : undefined;
  const tuple: CandidateTuple = cr
    ? { functionals: [fn1, fn2], cardio: cr }
    : { functionals: [fn1, fn2] };

  const variantIds = cr
    ? [cr.variantId, fn1.variantId, fn2.variantId].sort()
    : [fn1.variantId, fn2.variantId].sort();

  const ev = params.evaluabilities ?? {};
  const scored: ScoredCompositionResult = {
    totalScore: null,
    hasCardio: Boolean(params.hasCardio),
    candidateVariantIds: variantIds,
    summaryRationale: [],
    breakdown: {
      motorPattern: makeDim(params.motorPattern, ev.motorPattern),
      muscleDistribution: makeDim(params.muscleDistribution, ev.muscleDistribution),
      jointSpinalStress: makeDim(params.jointSpinalStress, ev.jointSpinalStress),
      profileAffinity: makeDim(params.profileAffinity, ev.profileAffinity),
      contextSynergy: {
        ...makeDim(params.contextSynergy, ev.contextSynergy),
        contextMode: params.contextSynergy !== null ? 'executed' : 'none',
      },
    },
  };

  return { tuple, scored };
}

function makeConstraints(
  softPreferences: MetconConstraintSet['softPreferences'] = []
): MetconConstraintSet {
  return {
    mode: 'standalone',
    contextStatus: 'ready',
    profileId: 'aerobic_endurance',
    userLevel: 'intermediate',
    excludeHighImpactPostFatigue: false,
    highImpactExclusionSources: [],
    declaredLimitations: [],
    excludedRedundancyGroups: [],
    restrictionPolicies: {
      low_fatigue_context: 'unverifiable',
      heavy_barbell_cycling: 'requires_composition_evaluation',
      machine_or_rack_setup: 'unsupported_inventory_token',
      isolation_non_metcon: 'excluded',
      technical_skill_required: 'requires_advanced_level',
      high_impact_excluded_post_fatigue: 'active_if_flagged',
      specific_formats_only: 'requires_explicit_allowed_formats',
    },
    hardConstraints: [],
    softPreferences,
    unresolvedConstraints: [],
    diagnostics: [],
  };
}

describe('M.3.2.9.3.3 — Pareto Composition Selector Unit Tests', () => {
  it('1. paretoDominates preserves totalScore === null and never coerces null / not_applicable / partially_evaluable to 0', () => {
    const completeHigh = makeEntry({
      id: 'a',
      motorPattern: 0.85,
      muscleDistribution: 0.8,
      jointSpinalStress: 0.9,
      profileAffinity: 0.75,
      contextSynergy: null,
      evaluabilities: { contextSynergy: 'not_applicable' },
    });

    const partialLower = makeEntry({
      id: 'b',
      motorPattern: 0.8,
      muscleDistribution: 0.75,
      jointSpinalStress: null,
      profileAffinity: 0.7,
      contextSynergy: null,
      evaluabilities: {
        jointSpinalStress: 'partially_evaluable',
        contextSynergy: 'not_applicable',
      },
    });

    expect(paretoDominates(completeHigh.scored, partialLower.scored)).toBe(true);
    expect(paretoDominates(partialLower.scored, completeHigh.scored)).toBe(false);

    // Partial candidate with higher score on one dimension than complete candidate:
    // Because completeHigh has a finite score on jointSpinalStress where partialSpike is null,
    // partialSpike CANNOT dominate completeHigh!
    const partialSpike = makeEntry({
      id: 'c',
      motorPattern: 0.95,
      muscleDistribution: 0.8,
      jointSpinalStress: null,
      profileAffinity: 0.75,
      contextSynergy: null,
      evaluabilities: {
        jointSpinalStress: 'partially_evaluable',
        contextSynergy: 'not_applicable',
      },
    });
    expect(paretoDominates(partialSpike.scored, completeHigh.scored)).toBe(false);
    expect(paretoDominates(completeHigh.scored, partialSpike.scored)).toBe(false);

    // Selecting between partialSpike and completeHigh keeps completeness preference without null->0
    const res = selectScoredComposition({
      candidates: [partialSpike, completeHigh],
      seed: 'pareto_completeness_seed',
    });
    expect(res.selected?.scored.candidateVariantIds).toEqual(
      completeHigh.scored.candidateVariantIds
    );
    expect(res.selected?.scored.totalScore).toBeNull();
  });

  it('2. computeParetoFrontier retains true non-dominated trade-offs and eliminates dominated entries', () => {
    const tradeOffMotor = makeEntry({
      id: 't_motor',
      motorPattern: 0.95,
      muscleDistribution: 0.7,
      jointSpinalStress: 0.8,
      profileAffinity: 0.75,
      contextSynergy: null,
    });
    const tradeOffMuscle = makeEntry({
      id: 't_muscle',
      motorPattern: 0.72,
      muscleDistribution: 0.96,
      jointSpinalStress: 0.82,
      profileAffinity: 0.75,
      contextSynergy: null,
    });
    const strictlyDominated = makeEntry({
      id: 'dominated',
      motorPattern: 0.7,
      muscleDistribution: 0.68,
      jointSpinalStress: 0.75,
      profileAffinity: 0.7,
      contextSynergy: null,
    });

    const frontier = computeParetoFrontier([
      strictlyDominated,
      tradeOffMuscle,
      tradeOffMotor,
    ]);
    const frontierIds = frontier.map(f => f.scored.candidateVariantIds.join('|'));
    expect(frontierIds).toHaveLength(2);
    expect(frontierIds).toContain(tradeOffMotor.scored.candidateVariantIds.join('|'));
    expect(frontierIds).toContain(tradeOffMuscle.scored.candidateVariantIds.join('|'));
    expect(frontierIds).not.toContain(strictlyDominated.scored.candidateVariantIds.join('|'));
  });

  it('3. prefer_if_available resolves softly on frontier: chooses cardio when no prior context cardio, keeps trade-off when context cardio exists', () => {
    const cardioTradeOff = makeEntry({
      id: 'with_cardio',
      hasCardio: true,
      motorPattern: 0.82,
      muscleDistribution: 0.82,
      jointSpinalStress: 0.82,
      profileAffinity: 0.88,
      contextSynergy: 0.8,
    });
    const nonCardioTradeOff = makeEntry({
      id: 'without_cardio',
      hasCardio: false,
      motorPattern: 0.9,
      muscleDistribution: 0.85,
      jointSpinalStress: 0.8,
      profileAffinity: 0.8,
      contextSynergy: 0.9,
    });

    const noPriorConstraints = makeConstraints([
      {
        id: 'pref_cardio',
        kind: 'profile_cyclic_cardio',
        origin: 'profile',
        description: 'prefer',
        target: 'complementary',
      },
    ]);

    const resWithoutPrior = selectScoredComposition({
      candidates: [nonCardioTradeOff, cardioTradeOff],
      constraints: noPriorConstraints,
      profile: getConditioningProfile('aerobic_endurance'),
      cardioPolicy: 'prefer_if_available',
      seed: 'cardio_soft_test',
    });
    expect(resWithoutPrior.diagnostics.hadPriorContextCardio).toBe(false);
    expect(resWithoutPrior.diagnostics.paretoFrontierCount).toBe(2);
    expect(resWithoutPrior.selected?.scored.hasCardio).toBe(true);

    const priorCardioConstraints = makeConstraints([
      {
        id: 'pref_cardio',
        kind: 'profile_cyclic_cardio',
        origin: 'profile',
        description: 'prefer',
        target: 'complementary',
      },
      {
        id: 'ctx_cardio',
        kind: 'context_cardio_presence_to_consider',
        origin: 'context',
        description: 'prior cardio observed',
        target: true,
      },
    ]);

    const resWithPrior = selectScoredComposition({
      candidates: [nonCardioTradeOff, cardioTradeOff],
      constraints: priorCardioConstraints,
      profile: getConditioningProfile('aerobic_endurance'),
      cardioPolicy: 'prefer_if_available',
      seed: 'cardio_soft_test',
    });
    expect(resWithPrior.diagnostics.hadPriorContextCardio).toBe(true);
    expect(resWithPrior.diagnostics.candidatePoolCount).toBe(2);
  });

  it('4. retains non-dominated Pareto trade-offs without arbitrary balanced-floor exclusion', () => {
    const unbalancedSpike = makeEntry({
      id: 'spike',
      motorPattern: 1.0,
      muscleDistribution: 1.0,
      jointSpinalStress: 0.2,
      profileAffinity: 0.95,
      contextSynergy: null,
    });
    const balancedChoice = makeEntry({
      id: 'balanced',
      motorPattern: 0.85,
      muscleDistribution: 0.85,
      jointSpinalStress: 0.85,
      profileAffinity: 0.85,
      contextSynergy: null,
    });

    // Neither dominates the other on Pareto; both remain selectable on the frontier without arbitrary floor tolerance
    expect(paretoDominates(unbalancedSpike.scored, balancedChoice.scored)).toBe(false);
    expect(paretoDominates(balancedChoice.scored, unbalancedSpike.scored)).toBe(false);

    const res = selectScoredComposition({
      candidates: [unbalancedSpike, balancedChoice],
      seed: 'pareto_tradeoff_seed',
    });
    expect(res.frontier).toHaveLength(2);
    expect(res.diagnostics.candidatePoolCount).toBe(2);
    expect(res.diagnostics.allDimensionsNonEvaluable).toBe(false);
    expect(res.selected).not.toBeNull();
    expect(res.selected?.scored.totalScore).toBeNull();

    // Reversed input order produces identical selection
    const resRev = selectScoredComposition({
      candidates: [balancedChoice, unbalancedSpike],
      seed: 'pareto_tradeoff_seed',
    });
    expect(resRev.selected?.scored.candidateVariantIds).toEqual(
      res.selected?.scored.candidateVariantIds
    );
  });

  it('5. strictly independent of input order and deterministic by seed', () => {
    const entries = ['k1', 'k2', 'k3', 'k4'].map((id, idx) =>
      makeEntry({
        id,
        motorPattern: 0.8 + idx * 0.02,
        muscleDistribution: 0.86 - idx * 0.02,
        jointSpinalStress: 0.84,
        profileAffinity: 0.82,
        contextSynergy: null,
      })
    );
    const reversed = [...entries].reverse();

    const r1 = selectScoredComposition({ candidates: entries, seed: 'seed_alpha' });
    const r2 = selectScoredComposition({ candidates: reversed, seed: 'seed_alpha' });
    expect(r1.selected?.scored.candidateVariantIds).toEqual(
      r2.selected?.scored.candidateVariantIds
    );
    expect(r1.frontier.map(f => f.scored.candidateVariantIds)).toEqual(
      r2.frontier.map(f => f.scored.candidateVariantIds)
    );

    const distinctSelected = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const r = selectScoredComposition({ candidates: entries, seed: `tie_${i}` });
      if (r.selected) {
        distinctSelected.add(r.selected.scored.candidateVariantIds.join('|'));
      }
    }
    expect(distinctSelected.size).toBeGreaterThan(1);
  });

  it('6. handles empty candidate pool safely and selects deterministically without inventing scores when all dimensions are non-evaluable', () => {
    const emptyRes = selectScoredComposition({
      candidates: [],
      seed: 'empty_seed',
    });
    expect(emptyRes.selected).toBeNull();
    expect(emptyRes.frontier).toEqual([]);
    expect(emptyRes.diagnostics.validCount).toBe(0);
    expect(emptyRes.diagnostics.allDimensionsNonEvaluable).toBe(false);

    const makeNonEvaluable = (id: string, hasCardio = false) =>
      makeEntry({
        id,
        hasCardio,
        motorPattern: null,
        muscleDistribution: null,
        jointSpinalStress: null,
        profileAffinity: null,
        contextSynergy: null,
        evaluabilities: {
          motorPattern: 'not_evaluable',
          muscleDistribution: 'not_evaluable',
          jointSpinalStress: 'not_evaluable',
          profileAffinity: 'not_evaluable',
          contextSynergy: 'not_applicable',
        },
      });

    const neA = makeNonEvaluable('ne_a', false);
    const neB = makeNonEvaluable('ne_b', false);
    const neCardio = makeNonEvaluable('ne_c', true);

    const neRes = selectScoredComposition({
      candidates: [neA, neB],
      seed: 'ne_seed_1',
    });
    const neResRev = selectScoredComposition({
      candidates: [neB, neA],
      seed: 'ne_seed_1',
    });

    expect(neRes.selected).not.toBeNull();
    expect(neRes.selected?.scored.totalScore).toBeNull();
    expect(neRes.selected?.scored.candidateVariantIds).toEqual(
      neResRev.selected?.scored.candidateVariantIds
    );
    expect(neRes.frontier).toEqual([]);
    expect(neRes.diagnostics.evaluatedCount).toBe(2);
    expect(neRes.diagnostics.validCount).toBe(2);
    expect(neRes.diagnostics.paretoFrontierCount).toBe(0);
    expect(neRes.diagnostics.allDimensionsNonEvaluable).toBe(true);
    expect(
      neRes.diagnostics.selectionReasons.some(r => r.includes('non valutabili'))
    ).toBe(true);

    // Structural soft cardio preference still applies when all dimensions are non-evaluable
    const neCardioPrefRes = selectScoredComposition({
      candidates: [neA, neCardio],
      cardioPolicy: 'prefer_if_available',
      seed: 'ne_seed_cardio',
    });
    expect(neCardioPrefRes.diagnostics.allDimensionsNonEvaluable).toBe(true);
    expect(neCardioPrefRes.selected?.scored.hasCardio).toBe(true);
  });

  it('7. M.3.2.9.3.5: softRelaxationMode relaxed_soft_preferences relaxes soft dimensions, completeness tier, and prefer_if_available while keeping jointSpinalStress, contextSynergy, totalScore null, and determinism', () => {
    const softWinnerStressLoser = makeEntry({
      id: 'soft_high_stress_low',
      hasCardio: true,
      motorPattern: 1.0,
      muscleDistribution: 1.0,
      jointSpinalStress: 0.4,
      profileAffinity: 1.0,
      contextSynergy: 0.5,
    });
    const stressWinnerSoftLoser = makeEntry({
      id: 'stress_high_soft_low',
      hasCardio: false,
      motorPattern: 0.2,
      muscleDistribution: 0.2,
      jointSpinalStress: 0.95,
      profileAffinity: 0.2,
      contextSynergy: 0.95,
    });
    const partialStressWinner = makeEntry({
      id: 'partial_stress_high',
      hasCardio: false,
      motorPattern: null,
      muscleDistribution: null,
      jointSpinalStress: 0.95,
      profileAffinity: null,
      contextSynergy: 0.95,
      evaluabilities: {
        motorPattern: 'not_evaluable',
        muscleDistribution: 'not_evaluable',
        profileAffinity: 'not_evaluable',
      },
    });

    const strictRes = selectScoredComposition({
      candidates: [softWinnerStressLoser, stressWinnerSoftLoser],
      cardioPolicy: 'prefer_if_available',
      softRelaxationMode: 'strict',
      seed: 'd06_l3_selector_seed',
    });
    expect(strictRes.diagnostics.softRelaxationMode).toBe('strict');
    expect(strictRes.diagnostics.relaxedSoftDimensions).toEqual([]);
    // Both on frontier in strict mode; prefer_if_available narrows to cardio entry
    expect(strictRes.diagnostics.paretoFrontierCount).toBe(2);
    expect(strictRes.selected?.scored.hasCardio).toBe(true);
    expect(strictRes.selected?.scored.totalScore).toBeNull();

    const relaxedRes = selectScoredComposition({
      candidates: [softWinnerStressLoser, stressWinnerSoftLoser],
      cardioPolicy: 'prefer_if_available',
      softRelaxationMode: 'relaxed_soft_preferences',
      seed: 'd06_l3_selector_seed',
    });
    const relaxedResRev = selectScoredComposition({
      candidates: [stressWinnerSoftLoser, softWinnerStressLoser],
      cardioPolicy: 'prefer_if_available',
      softRelaxationMode: 'relaxed_soft_preferences',
      seed: 'd06_l3_selector_seed',
    });
    expect(relaxedRes.diagnostics.softRelaxationMode).toBe('relaxed_soft_preferences');
    expect(relaxedRes.diagnostics.relaxedSoftDimensions).toEqual([
      'motorPattern',
      'muscleDistribution',
      'profileAffinity',
      'prefer_if_available_cardio',
      'completeness_tier',
    ]);
    // With soft dimensions relaxed, stressWinnerSoftLoser strictly dominates on jointSpinalStress + contextSynergy
    expect(relaxedRes.diagnostics.paretoFrontierCount).toBe(1);
    expect(relaxedRes.selected?.scored.candidateVariantIds).toEqual(
      stressWinnerSoftLoser.scored.candidateVariantIds
    );
    expect(relaxedRes.selected?.scored.candidateVariantIds).toEqual(
      relaxedResRev.selected?.scored.candidateVariantIds
    );
    expect(relaxedRes.selected?.scored.totalScore).toBeNull();

    // Completeness tier narrowing is skipped when soft preferences are relaxed
    const relaxedWithPartial = selectScoredComposition({
      candidates: [partialStressWinner, stressWinnerSoftLoser],
      cardioPolicy: 'prefer_if_available',
      softRelaxationMode: 'relaxed_soft_preferences',
      seed: 'd06_l3_partial_seed',
    });
    expect(relaxedWithPartial.diagnostics.candidatePoolCount).toBe(2);
    expect(relaxedWithPartial.diagnostics.paretoFrontierCount).toBe(2);
    expect(relaxedWithPartial.selected?.scored.totalScore).toBeNull();
  });
});
