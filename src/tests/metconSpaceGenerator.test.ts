import { describe, expect, it } from 'vitest';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { adaptMetconCandidates, type MetconCandidate } from '../utils/metconCandidateAdapter';
import {
  generateCandidateSpace,
  generatePrunedCandidateTuples,
  type CandidateTuple,
} from '../utils/metconSpaceGenerator';
import type { MetconConstraintSet } from '../types/metconEngine';
import type { TechnicalComplexityLevel } from '../types/workout';

function makeMockCandidate(overrides: Partial<MetconCandidate> & { variantId: string }): MetconCandidate {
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

describe('M.3.2.9.3.1 — Metcon Space Generator Unit Tests', () => {
  const pools = adaptMetconCandidates(INITIAL_EXERCISE_VARIANTS);
  const sampleFunctionals = pools.functionalCandidates.slice(0, 10);
  const sampleCardio = pools.cardioCandidates.slice(0, 4);

  // 1. Unicità dei variantId
  it('1. guarantees zero duplicate variantId within every generated tuple', () => {
    const tuples = generateCandidateSpace({
      functionalCandidates: sampleFunctionals,
      cardioCandidates: sampleCardio,
      targetFunctionalCount: 3,
      options: { cardioPolicy: 'optional' },
    });

    expect(tuples.length).toBeGreaterThan(0);
    for (const tuple of tuples) {
      const allIds = tuple.functionals.map(f => f.variantId);
      if (tuple.cardio) {
        allIds.push(tuple.cardio.variantId);
      }
      const uniqueIds = new Set(allIds);
      expect(uniqueIds.size).toBe(allIds.length);
    }
  });

  // 2. Unicità dei redundancyGroup
  it('2. guarantees at most one candidate per redundancyGroup in each tuple', () => {
    const pushup1 = makeMockCandidate({
      variantId: 'pu_standard',
      metadata: { jointImpact: 'low', lumbarLoad: 'none', axialLoad: 'none', technicalComplexity: 'beginner', eligibility: 'eligible', redundancyGroup: 'pushup_grp' },
    });
    const pushup2 = makeMockCandidate({
      variantId: 'pu_diamond',
      metadata: { jointImpact: 'low', lumbarLoad: 'none', axialLoad: 'none', technicalComplexity: 'intermediate', eligibility: 'eligible', redundancyGroup: 'pushup_grp' },
    });
    const squat = makeMockCandidate({
      variantId: 'sq_air',
      metadata: { jointImpact: 'low', lumbarLoad: 'none', axialLoad: 'none', technicalComplexity: 'beginner', eligibility: 'eligible', redundancyGroup: 'squat_grp' },
    });
    const pullup = makeMockCandidate({
      variantId: 'pu_bar',
      metadata: { jointImpact: 'low', lumbarLoad: 'none', axialLoad: 'none', technicalComplexity: 'intermediate', eligibility: 'eligible', redundancyGroup: 'pullup_grp' },
    });

    const tuples = generateCandidateSpace({
      functionalCandidates: [pushup1, pushup2, squat, pullup],
      cardioCandidates: [],
      targetFunctionalCount: 2,
      options: { cardioPolicy: 'prohibited' },
    });

    expect(tuples.length).toBeGreaterThan(0);
    for (const tuple of tuples) {
      const groups = tuple.functionals
        .map(f => f.metadata.redundancyGroup)
        .filter(Boolean);
      const uniqueGroups = new Set(groups);
      expect(uniqueGroups.size).toBe(groups.length);
      // pushup1 and pushup2 must never appear together in the same tuple
      const ids = tuple.functionals.map(f => f.variantId);
      expect(ids.includes('pu_standard') && ids.includes('pu_diamond')).toBe(false);
    }
  });

  // 3. Numero corretto di movimenti funzionali
  it('3. strictly enforces targetFunctionalCount on every tuple', () => {
    const tuples2 = generateCandidateSpace({
      functionalCandidates: sampleFunctionals,
      cardioCandidates: sampleCardio,
      targetFunctionalCount: 2,
    });
    for (const t of tuples2) {
      expect(t.functionals.length).toBe(2);
    }

    const tuples3 = generateCandidateSpace({
      functionalCandidates: sampleFunctionals,
      cardioCandidates: sampleCardio,
      targetFunctionalCount: 3,
    });
    for (const t of tuples3) {
      expect(t.functionals.length).toBe(3);
    }
  });

  // 4. Cardio obbligatorio
  it('4. cardioPolicy="required" includes exactly one cardio candidate and fails cleanly if empty', () => {
    const tuplesWithCardio = generateCandidateSpace({
      functionalCandidates: sampleFunctionals,
      cardioCandidates: sampleCardio,
      targetFunctionalCount: 2,
      options: { cardioPolicy: 'required' },
    });

    expect(tuplesWithCardio.length).toBeGreaterThan(0);
    for (const t of tuplesWithCardio) {
      expect(t.cardio).toBeDefined();
    }

    const tuplesEmptyCardio = generateCandidateSpace({
      functionalCandidates: sampleFunctionals,
      cardioCandidates: [],
      targetFunctionalCount: 2,
      options: { cardioPolicy: 'required' },
    });
    expect(tuplesEmptyCardio.length).toBe(0);
  });

  // 5. Cardio vietato
  it('5. cardioPolicy="prohibited" produces zero cardio in all tuples', () => {
    const tuples = generateCandidateSpace({
      functionalCandidates: sampleFunctionals,
      cardioCandidates: sampleCardio,
      targetFunctionalCount: 2,
      options: { cardioPolicy: 'prohibited' },
    });

    expect(tuples.length).toBeGreaterThan(0);
    for (const t of tuples) {
      expect(t.cardio).toBeUndefined();
    }
  });

  // 6. Cardio opzionale
  it('6. cardioPolicy="optional" generates both tuples with cardio and tuples without cardio', () => {
    const tuples = generateCandidateSpace({
      functionalCandidates: sampleFunctionals.slice(0, 4),
      cardioCandidates: sampleCardio.slice(0, 2),
      targetFunctionalCount: 2,
      options: { cardioPolicy: 'optional' },
    });

    expect(tuples.length).toBeGreaterThan(0);
    const withCardio = tuples.filter(t => t.cardio !== undefined);
    const withoutCardio = tuples.filter(t => t.cardio === undefined);

    expect(withCardio.length).toBeGreaterThan(0);
    expect(withoutCardio.length).toBeGreaterThan(0);
  });

  // 7. Pool vuoti
  it('7. handles empty pools gracefully by returning an empty array', () => {
    expect(
      generateCandidateSpace({
        functionalCandidates: [],
        cardioCandidates: sampleCardio,
        targetFunctionalCount: 2,
      })
    ).toEqual([]);

    expect(
      generateCandidateSpace({
        functionalCandidates: sampleFunctionals.slice(0, 1),
        cardioCandidates: sampleCardio,
        targetFunctionalCount: 2,
      })
    ).toEqual([]);

    expect(
      generateCandidateSpace({
        functionalCandidates: sampleFunctionals,
        cardioCandidates: sampleCardio,
        targetFunctionalCount: 0,
      })
    ).toEqual([]);
  });

  // 8. Inventario ridotto (pochi candidati)
  it('8. generates exact combinations for small pools without out-of-bounds error', () => {
    const smallPool = sampleFunctionals.slice(0, 3);
    const tuples = generateCandidateSpace({
      functionalCandidates: smallPool,
      cardioCandidates: [],
      targetFunctionalCount: 3,
      options: { cardioPolicy: 'prohibited' },
    });

    // C(3, 3) = 1 tuple
    expect(tuples.length).toBe(1);
    expect(tuples[0].functionals.length).toBe(3);
  });

  // 9. Candidati incompatibili esclusi
  it('9. strictly excludes incompatible candidates based on constraints and options', () => {
    const cAdvanced = makeMockCandidate({
      variantId: 'c_adv',
      metadata: { jointImpact: 'low', lumbarLoad: 'none', axialLoad: 'none', technicalComplexity: 'advanced', eligibility: 'eligible' },
    });
    const cHighImpact = makeMockCandidate({
      variantId: 'c_hi',
      metadata: {
        jointImpact: 'high',
        lumbarLoad: 'none',
        axialLoad: 'none',
        technicalComplexity: 'intermediate',
        eligibility: 'eligible',
        eligibilityRestrictions: ['high_impact_excluded_post_fatigue'],
      },
    });
    const cExcludedGroup = makeMockCandidate({
      variantId: 'c_ex_grp',
      metadata: { jointImpact: 'low', lumbarLoad: 'none', axialLoad: 'none', technicalComplexity: 'intermediate', eligibility: 'eligible', redundancyGroup: 'banned_grp' },
    });
    const cNormal1 = makeMockCandidate({
      variantId: 'c_norm1',
      metadata: { jointImpact: 'low', lumbarLoad: 'none', axialLoad: 'none', technicalComplexity: 'intermediate', eligibility: 'eligible' },
    });
    const cNormal2 = makeMockCandidate({
      variantId: 'c_norm2',
      metadata: { jointImpact: 'low', lumbarLoad: 'none', axialLoad: 'none', technicalComplexity: 'intermediate', eligibility: 'eligible' },
    });

    const mockConstraints: MetconConstraintSet = {
      mode: 'standalone',
      contextStatus: 'ready',
      profileId: null,
      userLevel: 'intermediate',
      excludeHighImpactPostFatigue: true,
      highImpactExclusionSources: ['request_flag'],
      declaredLimitations: [],
      excludedRedundancyGroups: ['banned_grp'],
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
      softPreferences: [],
      unresolvedConstraints: [],
      diagnostics: [],
    };

    const tuples = generateCandidateSpace({
      functionalCandidates: [cAdvanced, cHighImpact, cExcludedGroup, cNormal1, cNormal2],
      cardioCandidates: [],
      targetFunctionalCount: 2,
      constraints: mockConstraints,
      options: {
        cardioPolicy: 'prohibited',
        excludedVariantIds: ['c_norm2'],
      },
    });

    // c_adv is excluded by userLevel: 'intermediate'
    // c_hi is excluded by excludeHighImpactPostFatigue: true
    // c_ex_grp is excluded by excludedRedundancyGroups: ['banned_grp']
    // c_norm2 is excluded by excludedVariantIds: ['c_norm2']
    // Only c_norm1 remains, which is < targetFunctionalCount (2) -> 0 tuples
    expect(tuples.length).toBe(0);
  });

  // 10. Indipendenza dall'ordine originario dei pool
  it('10. produces identical tuples regardless of input pool ordering', () => {
    const listA = [...sampleFunctionals.slice(0, 5)];
    const listB = [...listA].reverse();
    const cardioA = [...sampleCardio.slice(0, 3)];
    const cardioB = [...cardioA].reverse();

    const tuplesA = generatePrunedCandidateTuples(listA, cardioA, 2, null, {
      cardioPolicy: 'required',
    });
    const tuplesB = generatePrunedCandidateTuples(listB, cardioB, 2, null, {
      cardioPolicy: 'required',
    });

    expect(tuplesA.length).toBe(tuplesB.length);
    for (let i = 0; i < tuplesA.length; i++) {
      expect(tuplesA[i].functionals.map(f => f.variantId)).toEqual(
        tuplesB[i].functionals.map(f => f.variantId)
      );
      expect(tuplesA[i].cardio?.variantId).toBe(tuplesB[i].cardio?.variantId);
    }
  });

  // 11. Determinismo tra chiamate identiche
  it('11. is 100% deterministic across multiple executions', () => {
    const run1 = generatePrunedCandidateTuples(sampleFunctionals, sampleCardio, 3);
    const run2 = generatePrunedCandidateTuples(sampleFunctionals, sampleCardio, 3);

    expect(run1.length).toBe(run2.length);
    for (let i = 0; i < run1.length; i++) {
      expect(run1[i].functionals.map(f => f.variantId)).toEqual(
        run2[i].functionals.map(f => f.variantId)
      );
      expect(run1[i].cardio?.variantId).toBe(run2[i].cardio?.variantId);
    }
  });

  // 12. Assenza di mutazioni degli input
  it('12. does not mutate input candidate arrays or objects', () => {
    const originalOrder = sampleFunctionals.map(f => f.variantId);
    const snapshotJson = JSON.stringify(sampleFunctionals);

    generateCandidateSpace({
      functionalCandidates: sampleFunctionals,
      cardioCandidates: sampleCardio,
      targetFunctionalCount: 3,
    });

    expect(sampleFunctionals.map(f => f.variantId)).toEqual(originalOrder);
    expect(JSON.stringify(sampleFunctionals)).toBe(snapshotJson);
  });
});
