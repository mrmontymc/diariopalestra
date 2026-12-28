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
    ? { functionals: [fn1, fn2], cardios: [cr] }
    : { functionals: [fn1, fn2], cardios: [] };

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

  it('7. M.3.2.9.3.7: keeps pure multidimensional Pareto with all 5 dimensions active, completeness tier narrowing, prefer_if_available, totalScore null, and determinism', () => {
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

    // All 5 dimensions remain unconditionally active: neither candidate dominates the other.
    const fwdRes = selectScoredComposition({
      candidates: [softWinnerStressLoser, stressWinnerSoftLoser],
      cardioPolicy: 'prefer_if_available',
      seed: 'pure_pareto_selector_seed',
    });
    const revRes = selectScoredComposition({
      candidates: [stressWinnerSoftLoser, softWinnerStressLoser],
      cardioPolicy: 'prefer_if_available',
      seed: 'pure_pareto_selector_seed',
    });

    expect(fwdRes.diagnostics.paretoFrontierCount).toBe(2);
    expect(revRes.diagnostics.paretoFrontierCount).toBe(2);
    expect(fwdRes.selected?.scored.hasCardio).toBe(true);
    expect(fwdRes.selected?.scored.candidateVariantIds).toEqual(
      softWinnerStressLoser.scored.candidateVariantIds
    );
    expect(fwdRes.selected?.scored.candidateVariantIds).toEqual(
      revRes.selected?.scored.candidateVariantIds
    );
    expect(fwdRes.selected?.scored.totalScore).toBeNull();
    expect('softRelaxationMode' in fwdRes.diagnostics).toBe(false);
    expect('relaxedSoftDimensions' in fwdRes.diagnostics).toBe(false);

    // Without cardio preference, tie-break over the 2-element Pareto frontier is strictly deterministic.
    const noCardioPrefFwd = selectScoredComposition({
      candidates: [softWinnerStressLoser, stressWinnerSoftLoser],
      cardioPolicy: 'optional',
      seed: 'pure_pareto_optional_seed',
    });
    const noCardioPrefRev = selectScoredComposition({
      candidates: [stressWinnerSoftLoser, softWinnerStressLoser],
      cardioPolicy: 'optional',
      seed: 'pure_pareto_optional_seed',
    });
    expect(noCardioPrefFwd.diagnostics.paretoFrontierCount).toBe(2);
    expect(noCardioPrefFwd.selected?.scored.candidateVariantIds).toEqual(
      noCardioPrefRev.selected?.scored.candidateVariantIds
    );
    expect(noCardioPrefFwd.selected?.scored.totalScore).toBeNull();

    // Completeness tier narrowing always remains active when a complete candidate exists.
    const withPartial = selectScoredComposition({
      candidates: [partialStressWinner, stressWinnerSoftLoser],
      cardioPolicy: 'prefer_if_available',
      seed: 'pure_pareto_partial_seed',
    });
    expect(withPartial.diagnostics.candidatePoolCount).toBe(1);
    expect(withPartial.diagnostics.paretoFrontierCount).toBe(1);
    expect(withPartial.selected?.scored.candidateVariantIds).toEqual(
      stressWinnerSoftLoser.scored.candidateVariantIds
    );
    expect(withPartial.selected?.scored.totalScore).toBeNull();
  });

  it('R5.2.2-B: allowCardioOnly è strettamente opt-in, esclude tuple vuote o non cardio e preserva le 5 dimensioni Pareto e totalScore=null', () => {
    const cardioCand = makeCandidate('air_bike', true);
    const fakeCardioCand = makeCandidate('not_really_cardio', false);

    const cardioOnlyEntry: ScoredCandidateEntry = {
      tuple: { functionals: [], cardios: [cardioCand], cardio: cardioCand },
      scored: {
        totalScore: null,
        hasCardio: true,
        candidateVariantIds: ['air_bike'],
        summaryRationale: [],
        breakdown: {
          motorPattern: makeDim(0.8, 'fully_evaluable'),
          muscleDistribution: makeDim(0.6, 'fully_evaluable'),
          jointSpinalStress: makeDim(0.9, 'fully_evaluable'),
          profileAffinity: makeDim(0.7, 'fully_evaluable'),
          contextSynergy: {
            ...makeDim(null, 'not_applicable'),
            contextMode: 'none',
          },
        },
      },
    };

    const completelyEmptyEntry: ScoredCandidateEntry = {
      tuple: { functionals: [], cardios: [] },
      scored: {
        ...cardioOnlyEntry.scored,
        hasCardio: false,
        candidateVariantIds: [],
      },
    };

    const invalidCardioEntry: ScoredCandidateEntry = {
      tuple: { functionals: [], cardios: [fakeCardioCand], cardio: fakeCardioCand },
      scored: {
        ...cardioOnlyEntry.scored,
        hasCardio: false,
        candidateVariantIds: ['not_really_cardio'],
      },
    };

    // Default (omesso) e false mantengono il filtro legacy
    const omitted = selectScoredComposition({
      candidates: [cardioOnlyEntry, completelyEmptyEntry, invalidCardioEntry],
      seed: 'cardio_only_omitted',
    });
    expect(omitted.selected).toBeNull();
    expect(omitted.diagnostics.validCount).toBe(0);

    const explicitFalse = selectScoredComposition({
      candidates: [cardioOnlyEntry, completelyEmptyEntry, invalidCardioEntry],
      allowCardioOnly: false,
      seed: 'cardio_only_false',
    });
    expect(explicitFalse.selected).toBeNull();
    expect(explicitFalse.diagnostics.validCount).toBe(0);

    // Opt-in accetta solo la tupla cardio-only valida, esclude vuote e non-cardio
    const optIn = selectScoredComposition({
      candidates: [completelyEmptyEntry, invalidCardioEntry, cardioOnlyEntry],
      allowCardioOnly: true,
      seed: 'cardio_only_true',
    });
    expect(optIn.diagnostics.validCount).toBe(1);
    expect(optIn.diagnostics.paretoFrontierCount).toBe(1);
    expect(optIn.selected?.scored.candidateVariantIds).toEqual(['air_bike']);
    expect(optIn.selected?.scored.hasCardio).toBe(true);
    expect(optIn.diagnostics.selectedHasCardio).toBe(true);
    expect(optIn.selected?.scored.totalScore).toBeNull();
    expect(optIn.selected?.scored.breakdown.contextSynergy.score).toBeNull();
    expect(optIn.selected?.scored.breakdown.contextSynergy.evaluability).toBe('not_applicable');
    expect(Object.keys(optIn.selected!.scored.breakdown).sort()).toEqual([
      'contextSynergy',
      'jointSpinalStress',
      'motorPattern',
      'muscleDistribution',
      'profileAffinity',
    ]);

    // Con tutte le dimensioni non valutabili non converte mai null in 0
    const nonEvaluableCardioOnly: ScoredCandidateEntry = {
      tuple: { functionals: [], cardios: [cardioCand], cardio: cardioCand },
      scored: {
        totalScore: null,
        hasCardio: true,
        candidateVariantIds: ['air_bike'],
        summaryRationale: [],
        breakdown: {
          motorPattern: makeDim(null, 'not_evaluable'),
          muscleDistribution: makeDim(null, 'not_evaluable'),
          jointSpinalStress: makeDim(null, 'partially_evaluable'),
          profileAffinity: makeDim(null, 'not_applicable'),
          contextSynergy: { ...makeDim(null, 'not_applicable'), contextMode: 'none' },
        },
      },
    };
    const nonEvalRes = selectScoredComposition({
      candidates: [nonEvaluableCardioOnly],
      allowCardioOnly: true,
      seed: 'cardio_only_non_eval',
    });
    expect(nonEvalRes.selected?.scored.candidateVariantIds).toEqual(['air_bike']);
    expect(nonEvalRes.selected?.scored.totalScore).toBeNull();
    expect(nonEvalRes.diagnostics.allDimensionsNonEvaluable).toBe(true);
    expect(nonEvalRes.selected?.scored.breakdown.motorPattern.score).toBeNull();
    expect(nonEvalRes.selected?.scored.breakdown.jointSpinalStress.score).toBeNull();
  });

  it('MCP-2-A: structural validation supports multi-cardio cardios[] (with or without functionals) and rejects invalid/duplicate/over-6 tuples', () => {
    const fn1 = makeCandidate('sel_fn_1', false);
    const fn2 = makeCandidate('sel_fn_2', false);
    const fn3 = makeCandidate('sel_fn_3', false);
    const fn4 = makeCandidate('sel_fn_4', false);
    const fn5 = makeCandidate('sel_fn_5', false);
    const cr1 = makeCandidate('sel_cr_1', true);
    const cr2 = makeCandidate('sel_cr_2', true);
    const fakeCr = makeCandidate('sel_not_cr', false);

    const makeValidScored = (ids: string[], hasCardio: boolean): ScoredCompositionResult => ({
      totalScore: null,
      hasCardio,
      candidateVariantIds: [...ids].sort(),
      summaryRationale: [],
      breakdown: {
        motorPattern: makeDim(0.8, 'fully_evaluable'),
        muscleDistribution: makeDim(0.7, 'fully_evaluable'),
        jointSpinalStress: makeDim(0.9, 'fully_evaluable'),
        profileAffinity: makeDim(0.8, 'fully_evaluable'),
        contextSynergy: { ...makeDim(null, 'not_applicable'), contextMode: 'none' },
      },
    });

    const multiCardioWithFn: ScoredCandidateEntry = {
      tuple: { functionals: [fn1, fn2], cardios: [cr1, cr2] },
      scored: makeValidScored(['sel_fn_1', 'sel_fn_2', 'sel_cr_1', 'sel_cr_2'], true),
    };
    const multiCardioOnly: ScoredCandidateEntry = {
      tuple: { functionals: [], cardios: [cr1, cr2] },
      scored: makeValidScored(['sel_cr_1', 'sel_cr_2'], true),
    };
    const mixedInvalidCardio: ScoredCandidateEntry = {
      tuple: { functionals: [fn1], cardios: [cr1, fakeCr] },
      scored: makeValidScored(['sel_fn_1', 'sel_cr_1', 'sel_not_cr'], true),
    };
    const duplicateCardio: ScoredCandidateEntry = {
      tuple: { functionals: [fn1], cardios: [cr1, cr1] },
      scored: makeValidScored(['sel_fn_1', 'sel_cr_1'], true),
    };
    const overSixEntry: ScoredCandidateEntry = {
      tuple: { functionals: [fn1, fn2, fn3, fn4, fn5], cardios: [cr1, cr2] },
      scored: makeValidScored(
        ['sel_fn_1', 'sel_fn_2', 'sel_fn_3', 'sel_fn_4', 'sel_fn_5', 'sel_cr_1', 'sel_cr_2'],
        true
      ),
    };

    // Without allowCardioOnly: only multiCardioWithFn is structurally valid
    const resDefault = selectScoredComposition({
      candidates: [
        multiCardioWithFn,
        multiCardioOnly,
        mixedInvalidCardio,
        duplicateCardio,
        overSixEntry,
      ],
      seed: 'mcp2a_sel_default',
    });
    expect(resDefault.diagnostics.validCount).toBe(1);
    expect(resDefault.selected?.scored.candidateVariantIds).toEqual([
      'sel_cr_1',
      'sel_cr_2',
      'sel_fn_1',
      'sel_fn_2',
    ]);
    expect(resDefault.selected?.scored.totalScore).toBeNull();
    expect(Object.keys(resDefault.selected!.scored.breakdown).sort()).toEqual([
      'contextSynergy',
      'jointSpinalStress',
      'motorPattern',
      'muscleDistribution',
      'profileAffinity',
    ]);

    // With allowCardioOnly: true -> multiCardioOnly is also accepted
    const resCardioOnly = selectScoredComposition({
      candidates: [multiCardioOnly, mixedInvalidCardio, duplicateCardio, overSixEntry],
      allowCardioOnly: true,
      seed: 'mcp2a_sel_cardio_only',
    });
    expect(resCardioOnly.diagnostics.validCount).toBe(1);
    expect(resCardioOnly.selected?.scored.candidateVariantIds).toEqual(['sel_cr_1', 'sel_cr_2']);
    expect(resCardioOnly.selected?.scored.totalScore).toBeNull();
  });
});


