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

describe('MCP-2-B — Multi-Cardinality Pareto & Discrete Cross-Partition Selector', () => {
  function makePartitionEntry(params: {
    id: string;
    functionalCount: number;
    cardioCount: number;
    motorPattern: number | null;
    muscleDistribution: number | null;
    jointSpinalStress: number | null;
    profileAffinity: number | null;
    contextSynergy: number | null;
    evaluabilities?: Partial<Record<keyof CompositionScoreBreakdown, EvaluabilityStatus>>;
    selectionMetadata?: ScoredCandidateEntry['selectionMetadata'];
  }): ScoredCandidateEntry {
    const functionals = Array.from({ length: params.functionalCount }, (_, idx) =>
      makeCandidate(`${params.id}_f${idx}`, false)
    );
    const cardios = Array.from({ length: params.cardioCount }, (_, idx) =>
      makeCandidate(`${params.id}_c${idx}`, true)
    );
    const candidateVariantIds = [
      ...functionals.map(f => f.variantId),
      ...cardios.map(c => c.variantId),
    ].sort();
    const ev = params.evaluabilities ?? {};

    return {
      tuple: { functionals, cardios },
      scored: {
        totalScore: null,
        hasCardio: cardios.length > 0,
        candidateVariantIds,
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
      },
      selectionMetadata: params.selectionMetadata,
    };
  }

  it('1,2,15. computes Pareto strictly intra-partition so different cardinalities never dominate or eliminate each other', () => {
    // Partition (2,1) has strictly higher numerical scores than partition (5,1),
    // plus partition (5,1) also has a dominated candidate inside (5,1).
    const smallHigh = makePartitionEntry({
      id: 'p21_high',
      functionalCount: 2,
      cardioCount: 1,
      motorPattern: 0.99,
      muscleDistribution: 0.99,
      jointSpinalStress: 0.99,
      profileAffinity: 0.99,
      contextSynergy: 0.99,
    });
    const largeLowNonDominated = makePartitionEntry({
      id: 'p51_low',
      functionalCount: 5,
      cardioCount: 1,
      motorPattern: 0.55,
      muscleDistribution: 0.55,
      jointSpinalStress: 0.55,
      profileAffinity: 0.55,
      contextSynergy: 0.55,
    });
    const largeStrictlyDominatedInSamePartition = makePartitionEntry({
      id: 'p51_dom',
      functionalCount: 5,
      cardioCount: 1,
      motorPattern: 0.4,
      muscleDistribution: 0.4,
      jointSpinalStress: 0.4,
      profileAffinity: 0.4,
      contextSynergy: 0.4,
    });

    const res = selectScoredComposition({
      candidates: [
        smallHigh,
        largeStrictlyDominatedInSamePartition,
        largeLowNonDominated,
      ],
      seed: 'no_cross_pareto_seed',
    });

    // Both (2,1) and (5,1) retain their Pareto frontiers; only p51_dom is eliminated intra-(5,1).
    expect(res.diagnostics.examinedPartitionCount).toBe(2);
    expect(res.diagnostics.validPartitionCount).toBe(2);
    expect(res.diagnostics.nonEmptyFrontierPartitionCount).toBe(2);
    expect(res.diagnostics.paretoFrontierCount).toBe(2);
    expect(res.frontier.map(e => e.scored.candidateVariantIds)).not.toContainEqual(
      largeStrictlyDominatedInSamePartition.scored.candidateVariantIds
    );
    expect(res.frontier.map(e => e.scored.candidateVariantIds)).toContainEqual(
      largeLowNonDominated.scored.candidateVariantIds
    );
    expect(res.diagnostics.crossPartitionDecisionLevel).toBe('level_4_seeded_tie_break');

    // Different seeds can select either (2,1) or (5,1) because (2,1) never Pareto-eliminates (5,1)
    const selectedPartitions = new Set<string>();
    for (let i = 0; i < 25; i++) {
      const r = selectScoredComposition({
        candidates: [smallHigh, largeStrictlyDominatedInSamePartition, largeLowNonDominated],
        seed: `cross_seed_${i}`,
      });
      expect(r.selected?.scored.totalScore).toBeNull();
      selectedPartitions.add(
        `${r.diagnostics.selectedPartition?.functionalCount}:${r.diagnostics.selectedPartition?.cardioCount}`
      );
    }
    expect(selectedPartitions.has('2:1')).toBe(true);
    expect(selectedPartitions.has('5:1')).toBe(true);
  });

  it('3,4,5. cross-partition discrete tiers: Level 1 (non-fallback > L1 > L2 > unspecified), Level 2 (temporal evaluability), Level 3 (5D completeness)', () => {
    // Level 1: non-fallback ('none') beats L1 and L2, and L1 beats L2 even if L1/L2 have higher numeric scores
    const nonFallbackLowerNumeric = makePartitionEntry({
      id: 'l0_p31',
      functionalCount: 3,
      cardioCount: 1,
      motorPattern: 0.5,
      muscleDistribution: 0.5,
      jointSpinalStress: 0.5,
      profileAffinity: 0.5,
      contextSynergy: null,
      selectionMetadata: { fallbackLevel: 'none' },
    });
    const l1FallbackHigherNumeric = makePartitionEntry({
      id: 'l1_p21',
      functionalCount: 2,
      cardioCount: 1,
      motorPattern: 0.98,
      muscleDistribution: 0.98,
      jointSpinalStress: 0.98,
      profileAffinity: 0.98,
      contextSynergy: null,
      selectionMetadata: { fallbackLevel: 'level_1_count_reduction' },
    });
    const l2FallbackHigherNumeric = makePartitionEntry({
      id: 'l2_p42',
      functionalCount: 4,
      cardioCount: 2,
      motorPattern: 0.99,
      muscleDistribution: 0.99,
      jointSpinalStress: 0.99,
      profileAffinity: 0.99,
      contextSynergy: null,
      selectionMetadata: { fallbackLevel: 'level_2_conditional_admission' },
    });
    const unspecifiedFallback = makePartitionEntry({
      id: 'unspec_p20',
      functionalCount: 2,
      cardioCount: 0,
      motorPattern: 0.99,
      muscleDistribution: 0.99,
      jointSpinalStress: 0.99,
      profileAffinity: 0.99,
      contextSynergy: null,
    });

    const l1Res = selectScoredComposition({
      candidates: [
        l2FallbackHigherNumeric,
        unspecifiedFallback,
        l1FallbackHigherNumeric,
        nonFallbackLowerNumeric,
      ],
      seed: 'tier_l1_seed',
    });
    expect(l1Res.selected?.scored.candidateVariantIds).toEqual(
      nonFallbackLowerNumeric.scored.candidateVariantIds
    );
    expect(l1Res.diagnostics.selectedPartition).toEqual({
      functionalCount: 3,
      cardioCount: 1,
    });
    expect(l1Res.diagnostics.crossPartitionDecisionLevel).toBe(
      'level_1_fallback_provenance'
    );

    // L1 beats L2 when no 'none' exists; unspecified never impersonates 'none'
    const l1VsL2 = selectScoredComposition({
      candidates: [l2FallbackHigherNumeric, unspecifiedFallback, l1FallbackHigherNumeric],
      seed: 'tier_l1_vs_l2',
    });
    expect(l1VsL2.selected?.scored.candidateVariantIds).toEqual(
      l1FallbackHigherNumeric.scored.candidateVariantIds
    );
    expect(l1VsL2.diagnostics.crossPartitionDecisionLevel).toBe(
      'level_1_fallback_provenance'
    );

    // Level 2: temporal evaluability (evaluable > partially_evaluable > not_applicable > not_evaluable)
    const tempEval = makePartitionEntry({
      id: 't_eval',
      functionalCount: 3,
      cardioCount: 0,
      motorPattern: 0.6,
      muscleDistribution: 0.6,
      jointSpinalStress: 0.6,
      profileAffinity: 0.6,
      contextSynergy: null,
      selectionMetadata: { fallbackLevel: 'none', temporalEvaluability: 'evaluable' },
    });
    const tempPartial = makePartitionEntry({
      id: 't_partial',
      functionalCount: 2,
      cardioCount: 1,
      motorPattern: 0.95,
      muscleDistribution: 0.95,
      jointSpinalStress: 0.95,
      profileAffinity: 0.95,
      contextSynergy: null,
      selectionMetadata: {
        fallbackLevel: 'none',
        temporalEvaluability: 'partially_evaluable',
      },
    });
    const tempNA = makePartitionEntry({
      id: 't_na',
      functionalCount: 4,
      cardioCount: 1,
      motorPattern: 0.95,
      muscleDistribution: 0.95,
      jointSpinalStress: 0.95,
      profileAffinity: 0.95,
      contextSynergy: null,
      selectionMetadata: {
        fallbackLevel: 'none',
        temporalEvaluability: 'not_applicable',
      },
    });
    const tempNE = makePartitionEntry({
      id: 't_ne',
      functionalCount: 2,
      cardioCount: 2,
      motorPattern: 0.99,
      muscleDistribution: 0.99,
      jointSpinalStress: 0.99,
      profileAffinity: 0.99,
      contextSynergy: null,
      selectionMetadata: {
        fallbackLevel: 'none',
        temporalEvaluability: 'not_evaluable',
      },
    });

    const t1Res = selectScoredComposition({
      candidates: [tempNE, tempNA, tempPartial, tempEval],
      seed: 'tier_l2_eval',
    });
    expect(t1Res.diagnostics.selectedPartition).toEqual({
      functionalCount: 3,
      cardioCount: 0,
    });
    expect(t1Res.diagnostics.crossPartitionDecisionLevel).toBe(
      'level_2_temporal_evaluability'
    );

    const t2Res = selectScoredComposition({
      candidates: [tempNE, tempNA, tempPartial],
      seed: 'tier_l2_partial',
    });
    expect(t2Res.diagnostics.selectedPartition).toEqual({
      functionalCount: 2,
      cardioCount: 1,
    });

    const t3Res = selectScoredComposition({
      candidates: [tempNE, tempNA],
      seed: 'tier_l2_na_vs_ne',
    });
    expect(t3Res.diagnostics.selectedPartition).toEqual({
      functionalCount: 4,
      cardioCount: 1,
    });

    // Level 3: 5D completeness (not_applicable is NOT treated as missing!)
    const completeWithNAContext = makePartitionEntry({
      id: 'c_complete_na',
      functionalCount: 2,
      cardioCount: 1,
      motorPattern: 0.7,
      muscleDistribution: 0.7,
      jointSpinalStress: 0.7,
      profileAffinity: 0.7,
      contextSynergy: null,
      evaluabilities: { contextSynergy: 'not_applicable' },
    });
    const missingOneDim = makePartitionEntry({
      id: 'c_missing_one',
      functionalCount: 4,
      cardioCount: 2,
      motorPattern: 0.95,
      muscleDistribution: 0.95,
      jointSpinalStress: null,
      profileAffinity: 0.95,
      contextSynergy: 0.95,
      evaluabilities: { jointSpinalStress: 'partially_evaluable' },
    });
    const l3Res = selectScoredComposition({
      candidates: [missingOneDim, completeWithNAContext],
      seed: 'tier_l3_completeness',
    });
    expect(l3Res.diagnostics.selectedPartition).toEqual({
      functionalCount: 2,
      cardioCount: 1,
    });
    expect(l3Res.diagnostics.crossPartitionDecisionLevel).toBe(
      'level_3_dimension_completeness'
    );
  });

  it('6,7,10. deterministic by seed, strictly input-order independent, and selects across adaptive partitions without 6-movement or preset bias', () => {
    const p20 = makePartitionEntry({
      id: 'ad_20',
      functionalCount: 2,
      cardioCount: 0,
      motorPattern: 0.8,
      muscleDistribution: 0.8,
      jointSpinalStress: 0.8,
      profileAffinity: 0.8,
      contextSynergy: null,
    });
    const p32 = makePartitionEntry({
      id: 'ad_32',
      functionalCount: 3,
      cardioCount: 2,
      motorPattern: 0.8,
      muscleDistribution: 0.8,
      jointSpinalStress: 0.8,
      profileAffinity: 0.8,
      contextSynergy: null,
    });
    const p42 = makePartitionEntry({
      id: 'ad_42',
      functionalCount: 4,
      cardioCount: 2,
      motorPattern: 0.8,
      muscleDistribution: 0.8,
      jointSpinalStress: 0.8,
      profileAffinity: 0.8,
      contextSynergy: null,
    });

    const fwd = [p20, p32, p42];
    const rev = [p42, p32, p20];

    const resFwd = selectScoredComposition({ candidates: fwd, seed: 'adapt_order_seed' });
    const resRev = selectScoredComposition({ candidates: rev, seed: 'adapt_order_seed' });
    expect(resFwd.selected?.scored.candidateVariantIds).toEqual(
      resRev.selected?.scored.candidateVariantIds
    );
    expect(resFwd.diagnostics).toEqual(resRev.diagnostics);

    // Across different seeds, smaller partitions can win — 6 movements (4+2) is NOT favored automatically
    const seen = new Set<string>();
    for (let i = 0; i < 30; i++) {
      const r = selectScoredComposition({ candidates: fwd, seed: `adapt_seed_${i}` });
      seen.add(
        `${r.diagnostics.selectedPartition?.functionalCount}:${r.diagnostics.selectedPartition?.cardioCount}`
      );
    }
    expect(seen.has('2:0')).toBe(true);
    expect(seen.has('3:2')).toBe(true);
    expect(seen.has('4:2')).toBe(true);
  });

  it('8,9. preserves explicit and partially explicit cardinalities without silent reduction and logs excluded partitions', () => {
    const p20 = makePartitionEntry({
      id: 'ex_20',
      functionalCount: 2,
      cardioCount: 0,
      motorPattern: 0.8,
      muscleDistribution: 0.8,
      jointSpinalStress: 0.8,
      profileAffinity: 0.8,
      contextSynergy: null,
    });
    const p21 = makePartitionEntry({
      id: 'ex_21',
      functionalCount: 2,
      cardioCount: 1,
      motorPattern: 0.8,
      muscleDistribution: 0.8,
      jointSpinalStress: 0.8,
      profileAffinity: 0.8,
      contextSynergy: null,
    });
    const p31 = makePartitionEntry({
      id: 'ex_31',
      functionalCount: 3,
      cardioCount: 1,
      motorPattern: 0.8,
      muscleDistribution: 0.8,
      jointSpinalStress: 0.8,
      profileAffinity: 0.8,
      contextSynergy: null,
    });
    const p32 = makePartitionEntry({
      id: 'ex_32',
      functionalCount: 3,
      cardioCount: 2,
      motorPattern: 0.8,
      muscleDistribution: 0.8,
      jointSpinalStress: 0.8,
      profileAffinity: 0.8,
      contextSynergy: null,
    });

    // Both explicit (3, 2)
    const bothExplicit = selectScoredComposition({
      candidates: [p20, p21, p31, p32],
      requestedFunctionalCount: 3,
      requestedCardioCount: 2,
      seed: 'explicit_both',
    });
    expect(bothExplicit.diagnostics.examinedPartitionCount).toBe(4);
    expect(bothExplicit.diagnostics.validPartitionCount).toBe(1);
    expect(bothExplicit.diagnostics.selectedPartition).toEqual({
      functionalCount: 3,
      cardioCount: 2,
    });
    expect(bothExplicit.diagnostics.crossPartitionDecisionLevel).toBe('single_partition');
    expect(bothExplicit.diagnostics.excludedPartitions).toHaveLength(3);

    // Explicit functionalCount (2), adaptive cardioCount (null)
    const partialFnExplicit = selectScoredComposition({
      candidates: [p20, p21, p31, p32],
      requestedFunctionalCount: 2,
      requestedCardioCount: null,
      seed: 'explicit_fn_2',
    });
    expect(partialFnExplicit.diagnostics.validPartitionCount).toBe(2);
    expect(partialFnExplicit.diagnostics.selectedPartition?.functionalCount).toBe(2);
    expect(
      partialFnExplicit.diagnostics.excludedPartitions?.every(
        ex => ex.reason === 'explicit_functional_count_mismatch'
      )
    ).toBe(true);

    // Adaptive functionalCount (null), explicit cardioCount (1)
    const partialCrExplicit = selectScoredComposition({
      candidates: [p20, p21, p31, p32],
      requestedFunctionalCount: null,
      requestedCardioCount: 1,
      seed: 'explicit_cr_1',
    });
    expect(partialCrExplicit.diagnostics.validPartitionCount).toBe(2);
    expect(partialCrExplicit.diagnostics.selectedPartition?.cardioCount).toBe(1);
    expect(
      partialCrExplicit.diagnostics.excludedPartitions?.some(
        ex => ex.reason === 'explicit_cardio_count_mismatch'
      )
    ).toBe(true);

    // Unmet explicit cardinality MUST NOT silently reduce to another partition -> selected: null
    const unmetExplicit = selectScoredComposition({
      candidates: [p20, p21],
      requestedFunctionalCount: 4,
      requestedCardioCount: 1,
      seed: 'explicit_unmet',
    });
    expect(unmetExplicit.selected).toBeNull();
    expect(unmetExplicit.diagnostics.validPartitionCount).toBe(0);
    expect(unmetExplicit.diagnostics.selectedPartition).toBeNull();
    expect(unmetExplicit.diagnostics.crossPartitionDecisionLevel).toBe('none');
  });

  it('11,12. preserves allowCardioOnly opt-in, required/prohibited cardioPolicy, and strictly binary prefer_if_available (no bonus for c >= 2 over c === 1)', () => {
    const p02 = makePartitionEntry({
      id: 'co_02',
      functionalCount: 0,
      cardioCount: 2,
      motorPattern: null,
      muscleDistribution: null,
      jointSpinalStress: 0.9,
      profileAffinity: null,
      contextSynergy: null,
      evaluabilities: {
        motorPattern: 'not_evaluable',
        muscleDistribution: 'not_evaluable',
        profileAffinity: 'not_evaluable',
        contextSynergy: 'not_applicable',
      },
    });
    const p20 = makePartitionEntry({
      id: 'fn_20',
      functionalCount: 2,
      cardioCount: 0,
      motorPattern: 0.85,
      muscleDistribution: 0.85,
      jointSpinalStress: 0.85,
      profileAffinity: 0.85,
      contextSynergy: null,
    });
    const p21 = makePartitionEntry({
      id: 'cr_21',
      functionalCount: 2,
      cardioCount: 1,
      motorPattern: 0.85,
      muscleDistribution: 0.85,
      jointSpinalStress: 0.85,
      profileAffinity: 0.85,
      contextSynergy: null,
    });
    const p22 = makePartitionEntry({
      id: 'cr_22',
      functionalCount: 2,
      cardioCount: 2,
      motorPattern: 0.85,
      muscleDistribution: 0.85,
      jointSpinalStress: 0.85,
      profileAffinity: 0.85,
      contextSynergy: null,
    });

    // allowCardioOnly: false rejects (0,2)
    const cardioOnlyBlocked = selectScoredComposition({
      candidates: [p02],
      allowCardioOnly: false,
      seed: 'co_blocked',
    });
    expect(cardioOnlyBlocked.selected).toBeNull();

    // allowCardioOnly: true accepts (0,2)
    const cardioOnlyAllowed = selectScoredComposition({
      candidates: [p02],
      allowCardioOnly: true,
      seed: 'co_allowed',
    });
    expect(cardioOnlyAllowed.diagnostics.selectedPartition).toEqual({
      functionalCount: 0,
      cardioCount: 2,
    });

    // prefer_if_available prefers cardio (c > 0) over no-cardio (2,0),
    // WITHOUT preferring (2,2) over (2,1) — both (2,1) and (2,2) can win across seeds
    const seenCardioCounts = new Set<number>();
    for (let i = 0; i < 25; i++) {
      const res = selectScoredComposition({
        candidates: [p20, p21, p22],
        cardioPolicy: 'prefer_if_available',
        seed: `binary_pref_${i}`,
      });
      expect(res.diagnostics.selectedHasCardio).toBe(true);
      expect(res.diagnostics.selectedPartition?.cardioCount).toBeGreaterThanOrEqual(1);
      seenCardioCounts.add(res.diagnostics.selectedPartition!.cardioCount);
    }
    expect(seenCardioCounts.has(1)).toBe(true);
    expect(seenCardioCounts.has(2)).toBe(true);

    // required excludes (2,0); prohibited excludes (2,1) and (2,2)
    const reqRes = selectScoredComposition({
      candidates: [p20, p21],
      cardioPolicy: 'required',
      seed: 'policy_req',
    });
    expect(reqRes.diagnostics.selectedPartition).toEqual({
      functionalCount: 2,
      cardioCount: 1,
    });
    expect(
      reqRes.diagnostics.excludedPartitions?.some(
        e => e.reason === 'cardio_policy_required_mismatch'
      )
    ).toBe(true);

    const prohRes = selectScoredComposition({
      candidates: [p20, p21, p22],
      cardioPolicy: 'prohibited',
      seed: 'policy_proh',
    });
    expect(prohRes.diagnostics.selectedPartition).toEqual({
      functionalCount: 2,
      cardioCount: 0,
    });
    expect(prohRes.diagnostics.excludedPartitions).toHaveLength(2);
  });

  it('13,14 & legacy compatibility: handles all-non-evaluable multi-cardinality candidates without invented scores, keeps totalScore === null, and supports legacy ScorableCandidateTuple', () => {
    const ne21 = makePartitionEntry({
      id: 'ne_21',
      functionalCount: 2,
      cardioCount: 1,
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
    const ne32 = makePartitionEntry({
      id: 'ne_32',
      functionalCount: 3,
      cardioCount: 2,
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

    const nonEvalRes = selectScoredComposition({
      candidates: [ne21, ne32],
      seed: 'all_ne_multi_cardio',
    });
    expect(nonEvalRes.selected).not.toBeNull();
    expect(nonEvalRes.selected?.scored.totalScore).toBeNull();
    expect(nonEvalRes.diagnostics.allDimensionsNonEvaluable).toBe(true);
    expect(nonEvalRes.diagnostics.paretoFrontierCount).toBe(0);
    expect(nonEvalRes.diagnostics.nonEmptyFrontierPartitionCount).toBe(0);
    expect(nonEvalRes.diagnostics.tieBreakReason).not.toBeNull();

    // Legacy ScorableCandidateTuple caller providing singular `cardio` without `cardios`
    const f1 = makeCandidate('leg_f1', false);
    const f2 = makeCandidate('leg_f2', false);
    const cr = makeCandidate('leg_cr1', true);
    const legacySingleCardioEntry: ScoredCandidateEntry<{
      readonly functionals: readonly MetconCandidate[];
      readonly cardio?: MetconCandidate;
    }> = {
      tuple: { functionals: [f1, f2], cardio: cr },
      scored: {
        totalScore: null,
        hasCardio: true,
        candidateVariantIds: ['leg_cr1', 'leg_f1', 'leg_f2'],
        summaryRationale: [],
        breakdown: {
          motorPattern: makeDim(0.8),
          muscleDistribution: makeDim(0.8),
          jointSpinalStress: makeDim(0.8),
          profileAffinity: makeDim(0.8),
          contextSynergy: { ...makeDim(null, 'not_applicable'), contextMode: 'none' },
        },
      },
    };
    const legacyRes = selectScoredComposition({
      candidates: [legacySingleCardioEntry],
      seed: 'legacy_scorable_tuple',
    });
    expect(legacyRes.diagnostics.selectedPartition).toEqual({
      functionalCount: 2,
      cardioCount: 1,
    });
    expect(legacyRes.selected?.scored.totalScore).toBeNull();
  });
});

describe('MCP-2-B-R1 — Candidate Tuple / Scored Result Consistency Validation', () => {
  function makeConsistentScored(params: {
    variantIds: readonly string[];
    hasCardio: boolean;
    scoreValue?: number;
  }): ScoredCompositionResult {
    const v = params.scoreValue ?? 0.8;
    return {
      totalScore: null,
      hasCardio: params.hasCardio,
      candidateVariantIds: [...params.variantIds],
      summaryRationale: [],
      breakdown: {
        motorPattern: makeDim(v, 'fully_evaluable'),
        muscleDistribution: makeDim(v, 'fully_evaluable'),
        jointSpinalStress: makeDim(v, 'fully_evaluable'),
        profileAffinity: makeDim(v, 'fully_evaluable'),
        contextSynergy: { ...makeDim(null, 'not_applicable'), contextMode: 'none' },
      },
    };
  }

  const fnA = makeCandidate('r1_fn_a', false);
  const fnB = makeCandidate('r1_fn_b', false);
  const cr1 = makeCandidate('r1_cr_1', true);
  const cr2 = makeCandidate('r1_cr_2', true);

  it('1. excludes entry when tuple has two cardios but scored.hasCardio is false', () => {
    const badEntry: ScoredCandidateEntry = {
      tuple: { functionals: [fnA, fnB], cardios: [cr1, cr2] },
      scored: makeConsistentScored({
        variantIds: ['r1_cr_1', 'r1_cr_2', 'r1_fn_a', 'r1_fn_b'],
        hasCardio: false,
      }),
    };

    const res = selectScoredComposition({
      candidates: [badEntry],
      seed: 'r1_two_cardio_false',
    });

    expect(res.selected).toBeNull();
    expect(res.diagnostics.validCount).toBe(0);
    expect(res.diagnostics.selectedHasCardio).toBe(false);
  });

  it('2. excludes entry when tuple has no cardio but scored.hasCardio is true', () => {
    const badEntry: ScoredCandidateEntry = {
      tuple: { functionals: [fnA, fnB], cardios: [] },
      scored: makeConsistentScored({
        variantIds: ['r1_fn_a', 'r1_fn_b'],
        hasCardio: true,
      }),
    };

    const res = selectScoredComposition({
      candidates: [badEntry],
      seed: 'r1_no_cardio_true',
    });

    expect(res.selected).toBeNull();
    expect(res.diagnostics.validCount).toBe(0);
    expect(res.diagnostics.selectedHasCardio).toBe(false);
  });

  it('3. excludes entry when a functional movement ID is missing from candidateVariantIds', () => {
    const missingFnEntry: ScoredCandidateEntry = {
      tuple: { functionals: [fnA, fnB], cardios: [cr1] },
      scored: makeConsistentScored({
        variantIds: ['r1_cr_1', 'r1_fn_a'],
        hasCardio: true,
      }),
    };

    const res = selectScoredComposition({
      candidates: [missingFnEntry],
      seed: 'r1_missing_fn',
    });

    expect(res.selected).toBeNull();
    expect(res.diagnostics.validCount).toBe(0);
  });

  it('4. excludes entry when a cardio ID is missing from candidateVariantIds', () => {
    const missingCardioEntry: ScoredCandidateEntry = {
      tuple: { functionals: [fnA, fnB], cardios: [cr1, cr2] },
      scored: makeConsistentScored({
        variantIds: ['r1_cr_1', 'r1_fn_a', 'r1_fn_b'],
        hasCardio: true,
      }),
    };

    const res = selectScoredComposition({
      candidates: [missingCardioEntry],
      seed: 'r1_missing_cardio',
    });

    expect(res.selected).toBeNull();
    expect(res.diagnostics.validCount).toBe(0);
  });

  it('5. excludes entry when candidateVariantIds contains an extra ID', () => {
    const extraIdEntry: ScoredCandidateEntry = {
      tuple: { functionals: [fnA, fnB], cardios: [cr1] },
      scored: makeConsistentScored({
        variantIds: ['r1_cr_1', 'r1_extra_ghost', 'r1_fn_a', 'r1_fn_b'],
        hasCardio: true,
      }),
    };

    const res = selectScoredComposition({
      candidates: [extraIdEntry],
      seed: 'r1_extra_id',
    });

    expect(res.selected).toBeNull();
    expect(res.diagnostics.validCount).toBe(0);
  });

  it('6. excludes entry when candidateVariantIds contains a duplicate ID', () => {
    const duplicateExtraLengthEntry: ScoredCandidateEntry = {
      tuple: { functionals: [fnA, fnB], cardios: [cr1] },
      scored: makeConsistentScored({
        variantIds: ['r1_cr_1', 'r1_fn_a', 'r1_fn_a', 'r1_fn_b'],
        hasCardio: true,
      }),
    };
    const duplicateSameLengthEntry: ScoredCandidateEntry = {
      tuple: { functionals: [fnA, fnB], cardios: [cr1] },
      scored: makeConsistentScored({
        variantIds: ['r1_cr_1', 'r1_fn_a', 'r1_fn_a'],
        hasCardio: true,
      }),
    };

    const res = selectScoredComposition({
      candidates: [duplicateExtraLengthEntry, duplicateSameLengthEntry],
      seed: 'r1_duplicate_id',
    });

    expect(res.selected).toBeNull();
    expect(res.diagnostics.validCount).toBe(0);
  });

  it('7. accepts entry with identical IDs in a different order without mutating scored data', () => {
    const reversedIds = ['r1_fn_b', 'r1_cr_1', 'r1_fn_a'];
    const unorderedIdsEntry: ScoredCandidateEntry = {
      tuple: { functionals: [fnB, fnA], cardios: [cr1] },
      scored: makeConsistentScored({
        variantIds: reversedIds,
        hasCardio: true,
      }),
    };

    const res = selectScoredComposition({
      candidates: [unorderedIdsEntry],
      seed: 'r1_unordered_valid',
    });

    expect(res.selected).not.toBeNull();
    expect(res.diagnostics.validCount).toBe(1);
    expect(res.diagnostics.selectedHasCardio).toBe(true);
    // Scored data is not silently rewritten or mutated
    expect(res.selected?.scored.candidateVariantIds).toEqual(reversedIds);
    expect(res.selected?.scored.totalScore).toBeNull();
  });

  it('8. accepts valid legacy single-cardio tuple and rejects inconsistent legacy single-cardio scoring', () => {
    const validLegacy: ScoredCandidateEntry<{
      readonly functionals: readonly MetconCandidate[];
      readonly cardio?: MetconCandidate;
    }> = {
      tuple: { functionals: [fnA, fnB], cardio: cr1 },
      scored: makeConsistentScored({
        variantIds: ['r1_cr_1', 'r1_fn_a', 'r1_fn_b'],
        hasCardio: true,
      }),
    };
    const inconsistentLegacyFlag: ScoredCandidateEntry<{
      readonly functionals: readonly MetconCandidate[];
      readonly cardio?: MetconCandidate;
    }> = {
      tuple: { functionals: [fnA, fnB], cardio: cr1 },
      scored: makeConsistentScored({
        variantIds: ['r1_cr_1', 'r1_fn_a', 'r1_fn_b'],
        hasCardio: false,
      }),
    };
    const inconsistentLegacyMissingId: ScoredCandidateEntry<{
      readonly functionals: readonly MetconCandidate[];
      readonly cardio?: MetconCandidate;
    }> = {
      tuple: { functionals: [fnA, fnB], cardio: cr1 },
      scored: makeConsistentScored({
        variantIds: ['r1_fn_a', 'r1_fn_b'],
        hasCardio: true,
      }),
    };

    const res = selectScoredComposition({
      candidates: [inconsistentLegacyFlag, inconsistentLegacyMissingId, validLegacy],
      seed: 'r1_legacy_valid',
    });

    expect(res.diagnostics.validCount).toBe(1);
    expect(res.selected).not.toBeNull();
    expect(res.selected?.scored.hasCardio).toBe(true);
    expect(res.diagnostics.selectedHasCardio).toBe(true);
    expect(res.diagnostics.selectedPartition).toEqual({
      functionalCount: 2,
      cardioCount: 1,
    });
  });

  it('9. selects exclusively among consistent entries when mixed with inconsistent higher-scoring entries and keeps selectedHasCardio aligned', () => {
    const inconsistentHigherCardio: ScoredCandidateEntry = {
      tuple: { functionals: [fnA, fnB], cardios: [cr1, cr2] },
      scored: makeConsistentScored({
        variantIds: ['r1_cr_1', 'r1_fn_a', 'r1_fn_b'], // missing cr2!
        hasCardio: true,
        scoreValue: 0.99,
      }),
    };
    const inconsistentHigherNonCardioFlag: ScoredCandidateEntry = {
      tuple: { functionals: [fnA, fnB], cardios: [] },
      scored: makeConsistentScored({
        variantIds: ['r1_fn_a', 'r1_fn_b'],
        hasCardio: true, // mismatch with cardios: []
        scoreValue: 0.99,
      }),
    };
    const validNonCardio: ScoredCandidateEntry = {
      tuple: { functionals: [fnA, fnB], cardios: [] },
      scored: makeConsistentScored({
        variantIds: ['r1_fn_a', 'r1_fn_b'],
        hasCardio: false,
        scoreValue: 0.72,
      }),
    };
    const validWithCardio: ScoredCandidateEntry = {
      tuple: { functionals: [fnA, fnB], cardios: [cr1] },
      scored: makeConsistentScored({
        variantIds: ['r1_cr_1', 'r1_fn_a', 'r1_fn_b'],
        hasCardio: true,
        scoreValue: 0.75,
      }),
    };

    const resCardio = selectScoredComposition({
      candidates: [
        inconsistentHigherCardio,
        inconsistentHigherNonCardioFlag,
        validNonCardio,
        validWithCardio,
      ],
      cardioPolicy: 'prefer_if_available',
      seed: 'r1_mixed_pool',
    });

    expect(resCardio.diagnostics.evaluatedCount).toBe(4);
    expect(resCardio.diagnostics.validCount).toBe(2);
    expect(resCardio.selected?.scored.candidateVariantIds).toEqual([
      'r1_cr_1',
      'r1_fn_a',
      'r1_fn_b',
    ]);
    expect(resCardio.selected?.scored.hasCardio).toBe(true);
    expect(resCardio.diagnostics.selectedHasCardio).toBe(true);

    const resNoCardioOnlyValid = selectScoredComposition({
      candidates: [inconsistentHigherNonCardioFlag, validNonCardio],
      seed: 'r1_mixed_non_cardio',
    });
    expect(resNoCardioOnlyValid.diagnostics.validCount).toBe(1);
    expect(resNoCardioOnlyValid.selected?.scored.hasCardio).toBe(false);
    expect(resNoCardioOnlyValid.diagnostics.selectedHasCardio).toBe(false);
  });

  it('10. remains strictly deterministic across different candidate and variantId input orders', () => {
    const fnC = makeCandidate('r1_fn_c', false);
    const fnD = makeCandidate('r1_fn_d', false);

    const validOneA: ScoredCandidateEntry = {
      tuple: { functionals: [fnA, fnB], cardios: [cr1] },
      scored: makeConsistentScored({
        variantIds: ['r1_cr_1', 'r1_fn_a', 'r1_fn_b'],
        hasCardio: true,
        scoreValue: 0.85,
      }),
    };
    const validOneB: ScoredCandidateEntry = {
      tuple: { functionals: [fnB, fnA], cardios: [cr1] },
      scored: makeConsistentScored({
        variantIds: ['r1_fn_b', 'r1_fn_a', 'r1_cr_1'],
        hasCardio: true,
        scoreValue: 0.85,
      }),
    };

    const validTwoA: ScoredCandidateEntry = {
      tuple: { functionals: [fnC, fnD], cardios: [cr2] },
      scored: makeConsistentScored({
        variantIds: ['r1_cr_2', 'r1_fn_c', 'r1_fn_d'],
        hasCardio: true,
        scoreValue: 0.85,
      }),
    };
    const validTwoB: ScoredCandidateEntry = {
      tuple: { functionals: [fnD, fnC], cardios: [cr2] },
      scored: makeConsistentScored({
        variantIds: ['r1_fn_d', 'r1_cr_2', 'r1_fn_c'],
        hasCardio: true,
        scoreValue: 0.85,
      }),
    };

    const invalidNoise: ScoredCandidateEntry = {
      tuple: { functionals: [fnA, fnC], cardios: [cr1, cr2] },
      scored: makeConsistentScored({
        variantIds: ['r1_cr_1', 'r1_fn_a', 'r1_fn_c'],
        hasCardio: false,
        scoreValue: 0.99,
      }),
    };

    const rFwd = selectScoredComposition({
      candidates: [invalidNoise, validOneA, validTwoA],
      seed: 'r1_det_seed_42',
    });
    const rRev = selectScoredComposition({
      candidates: [validTwoB, validOneB, invalidNoise],
      seed: 'r1_det_seed_42',
    });

    expect(rFwd.diagnostics.validCount).toBe(2);
    expect(rRev.diagnostics.validCount).toBe(2);
    expect([...rFwd.selected!.scored.candidateVariantIds].sort()).toEqual(
      [...rRev.selected!.scored.candidateVariantIds].sort()
    );
    expect(rFwd.diagnostics.selectedHasCardio).toBe(rRev.diagnostics.selectedHasCardio);
    expect(rFwd.diagnostics.selectedPartition).toEqual(rRev.diagnostics.selectedPartition);
  });
});




