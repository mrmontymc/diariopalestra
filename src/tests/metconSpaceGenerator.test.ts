import { describe, expect, it } from 'vitest';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { adaptMetconCandidates, type MetconCandidate } from '../utils/metconCandidateAdapter';
import {
  generateCandidateSpace,
  generateCandidateSpaceWithDiagnostics,
  generatePrunedCandidateTuples,
  type CandidateTuple,
} from '../utils/metconSpaceGenerator';
import type { MetconConstraintSet } from '../types/metconEngine';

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

describe('M.3.2.9.3.1-R — Metcon Space Generator Unit Tests', () => {
  const pools = adaptMetconCandidates(INITIAL_EXERCISE_VARIANTS);
  const sampleFunctionals = pools.functionalCandidates.slice(0, 10);
  const sampleCardio = pools.cardioCandidates.slice(0, 4);

  // 1. Duplicati con stesso ID e contenuto equivalente
  it('1. deduplicates equivalent candidate objects sharing the same variantId', () => {
    const c1 = makeMockCandidate({ variantId: 'cand_equiv', name: 'Exercise A' });
    const c2 = makeMockCandidate({ variantId: 'cand_equiv', name: 'Exercise A' });
    const c3 = makeMockCandidate({ variantId: 'cand_other', name: 'Exercise B' });

    const tuples = generateCandidateSpace({
      functionalCandidates: [c1, c2, c3],
      cardioCandidates: [],
      targetFunctionalCount: 2,
      options: { cardioPolicy: 'prohibited' },
    });

    expect(tuples.length).toBe(1);
    expect(tuples[0].functionals.map(f => f.variantId)).toEqual(['cand_equiv', 'cand_other']);
  });

  // 2. Duplicati con stesso ID e metadati discordanti
  it('2. excludes ambiguous/conflicting duplicates completely rather than picking arbitrarily', () => {
    const cDiscordant1 = makeMockCandidate({
      variantId: 'cand_conflict',
      primaryPattern: 'squat',
      equipment: 'bilanciere',
    });
    const cDiscordant2 = makeMockCandidate({
      variantId: 'cand_conflict',
      primaryPattern: 'hinge', // conflicting pattern!
      equipment: 'manubri',
    });
    const cNormal1 = makeMockCandidate({ variantId: 'cand_ok_1' });
    const cNormal2 = makeMockCandidate({ variantId: 'cand_ok_2' });

    const tuples = generateCandidateSpace({
      functionalCandidates: [cDiscordant1, cDiscordant2, cNormal1, cNormal2],
      cardioCandidates: [],
      targetFunctionalCount: 2,
      options: { cardioPolicy: 'prohibited' },
    });

    // cand_conflict must be excluded completely due to conflicting metadata
    expect(tuples.length).toBe(1);
    expect(tuples[0].functionals.map(f => f.variantId)).toEqual(['cand_ok_1', 'cand_ok_2']);
  });

  // 3. Indipendenza dall'ordine anche in presenza di duplicati
  it('3. is strictly independent of input order even with duplicates', () => {
    const c1 = makeMockCandidate({ variantId: 'c1' });
    const c1Dup = makeMockCandidate({ variantId: 'c1' });
    const c2 = makeMockCandidate({ variantId: 'c2' });
    const c3 = makeMockCandidate({ variantId: 'c3' });

    const poolA = [c1, c2, c1Dup, c3];
    const poolB = [c3, c1Dup, c2, c1];

    const tuplesA = generateCandidateSpace({
      functionalCandidates: poolA,
      cardioCandidates: [],
      targetFunctionalCount: 2,
      options: { cardioPolicy: 'prohibited' },
    });
    const tuplesB = generateCandidateSpace({
      functionalCandidates: poolB,
      cardioCandidates: [],
      targetFunctionalCount: 2,
      options: { cardioPolicy: 'prohibited' },
    });

    expect(tuplesA.length).toBe(tuplesB.length);
    for (let i = 0; i < tuplesA.length; i++) {
      expect(tuplesA[i].functionals.map(f => f.variantId)).toEqual(
        tuplesB[i].functionals.map(f => f.variantId)
      );
    }
  });

  // 4. Candidato cardio inserito nel pool funzionale
  it('4. filters out cardio candidates inadvertently passed into functionalCandidates', () => {
    const misclassifiedCardio = makeMockCandidate({
      variantId: 'rower_in_functional',
      isCardio: true, // Should not be in functional pool!
    });
    const f1 = makeMockCandidate({ variantId: 'f1', isCardio: false });
    const f2 = makeMockCandidate({ variantId: 'f2', isCardio: false });

    const tuples = generateCandidateSpace({
      functionalCandidates: [f1, misclassifiedCardio, f2],
      cardioCandidates: [],
      targetFunctionalCount: 2,
      options: { cardioPolicy: 'prohibited' },
    });

    expect(tuples.length).toBe(1);
    expect(tuples[0].functionals.some(f => f.variantId === 'rower_in_functional')).toBe(false);
  });

  // 5. Candidato funzionale inserito nel pool cardio
  it('5. filters out non-cardio candidates inadvertently passed into cardioCandidates', () => {
    const misclassifiedFunctional = makeMockCandidate({
      variantId: 'squat_in_cardio',
      isCardio: false, // Should not be in cardio pool!
    });
    const legitimateCardio = makeMockCandidate({
      variantId: 'air_bike_real',
      isCardio: true,
    });
    const f1 = makeMockCandidate({ variantId: 'f1', isCardio: false });
    const f2 = makeMockCandidate({ variantId: 'f2', isCardio: false });

    const tuples = generateCandidateSpace({
      functionalCandidates: [f1, f2],
      cardioCandidates: [misclassifiedFunctional, legitimateCardio],
      targetFunctionalCount: 2,
      options: { cardioPolicy: 'required' },
    });

    expect(tuples.length).toBe(1);
    expect(tuples[0].cardio?.variantId).toBe('air_bike_real');
  });

  // 6. Rispetto delle precondizioni sui vincoli hard
  it('6. strictly enforces userLevel and highImpact constraints', () => {
    const cAdvanced = makeMockCandidate({
      variantId: 'c_adv',
      metadata: { technicalComplexity: 'advanced', jointImpact: 'low', lumbarLoad: 'none', axialLoad: 'none', eligibility: 'eligible' },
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
    const cNormal1 = makeMockCandidate({ variantId: 'c_norm1' });
    const cNormal2 = makeMockCandidate({ variantId: 'c_norm2' });

    const mockConstraints: MetconConstraintSet = {
      mode: 'standalone',
      contextStatus: 'ready',
      profileId: null,
      userLevel: 'intermediate',
      excludeHighImpactPostFatigue: true,
      highImpactExclusionSources: ['request_flag'],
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
      softPreferences: [],
      unresolvedConstraints: [],
      diagnostics: [],
    };

    const tuples = generateCandidateSpace({
      functionalCandidates: [cAdvanced, cHighImpact, cNormal1, cNormal2],
      cardioCandidates: [],
      targetFunctionalCount: 2,
      constraints: mockConstraints,
      options: { cardioPolicy: 'prohibited' },
    });

    expect(tuples.length).toBe(1);
    expect(tuples[0].functionals.map(f => f.variantId)).toEqual(['c_norm1', 'c_norm2']);
  });

  // 7. Esclusione candidati non conformi (redundancyGroup)
  it('7. strictly enforces max one candidate per redundancyGroup', () => {
    const p1 = makeMockCandidate({
      variantId: 'p1',
      metadata: { jointImpact: 'low', lumbarLoad: 'none', axialLoad: 'none', technicalComplexity: 'beginner', eligibility: 'eligible', redundancyGroup: 'push_grp' },
    });
    const p2 = makeMockCandidate({
      variantId: 'p2',
      metadata: { jointImpact: 'low', lumbarLoad: 'none', axialLoad: 'none', technicalComplexity: 'beginner', eligibility: 'eligible', redundancyGroup: 'push_grp' },
    });
    const s1 = makeMockCandidate({
      variantId: 's1',
      metadata: { jointImpact: 'low', lumbarLoad: 'none', axialLoad: 'none', technicalComplexity: 'beginner', eligibility: 'eligible', redundancyGroup: 'squat_grp' },
    });

    const tuples = generateCandidateSpace({
      functionalCandidates: [p1, p2, s1],
      cardioCandidates: [],
      targetFunctionalCount: 2,
      options: { cardioPolicy: 'prohibited' },
    });

    // Valid combinations of 2: {p1, s1} and {p2, s1}. {p1, p2} is pruned!
    expect(tuples.length).toBe(2);
    for (const t of tuples) {
      const ids = t.functionals.map(f => f.variantId);
      expect(ids.includes('p1') && ids.includes('p2')).toBe(false);
    }
  });

  // 8. Mantenimento delle quattro policy cardio
  it('8. correctly handles required, prohibited, optional, and prefer_if_available cardio policies', () => {
    const fnPool = sampleFunctionals.slice(0, 3);
    const crPool = sampleCardio.slice(0, 2);

    // Required
    const req = generateCandidateSpace({
      functionalCandidates: fnPool,
      cardioCandidates: crPool,
      targetFunctionalCount: 2,
      options: { cardioPolicy: 'required' },
    });
    expect(req.every(t => t.cardio !== undefined)).toBe(true);

    // Prohibited
    const proh = generateCandidateSpace({
      functionalCandidates: fnPool,
      cardioCandidates: crPool,
      targetFunctionalCount: 2,
      options: { cardioPolicy: 'prohibited' },
    });
    expect(proh.every(t => t.cardio === undefined)).toBe(true);

    // Optional: produces both tuples with cardio and tuples without cardio
    const opt = generateCandidateSpace({
      functionalCandidates: fnPool,
      cardioCandidates: crPool,
      targetFunctionalCount: 2,
      options: { cardioPolicy: 'optional' },
    });
    expect(opt.some(t => t.cardio !== undefined)).toBe(true);
    expect(opt.some(t => t.cardio === undefined)).toBe(true);

    // Prefer_if_available: emits both cardio and non-cardio tuples when cardio is available
    // so scorer & selector resolve preference softly; falls back cleanly to non-cardio when empty
    const prefWith = generateCandidateSpace({
      functionalCandidates: fnPool,
      cardioCandidates: crPool,
      targetFunctionalCount: 2,
      options: { cardioPolicy: 'prefer_if_available' },
    });
    expect(prefWith.some(t => t.cardio !== undefined)).toBe(true);
    expect(prefWith.some(t => t.cardio === undefined)).toBe(true);

    const prefWithout = generateCandidateSpace({
      functionalCandidates: fnPool,
      cardioCandidates: [],
      targetFunctionalCount: 2,
      options: { cardioPolicy: 'prefer_if_available' },
    });
    expect(prefWithout.every(t => t.cardio === undefined)).toBe(true);
  });

  // 9. Determinismo tra chiamate ripetute
  it('9. produces 100% identical output on repeated calls', () => {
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

  // 10. Assenza di mutazioni degli input
  it('10. does not mutate input candidate arrays or candidate objects', () => {
    const originalSnapshot = JSON.stringify(sampleFunctionals);
    const originalCardioSnapshot = JSON.stringify(sampleCardio);

    generateCandidateSpace({
      functionalCandidates: sampleFunctionals,
      cardioCandidates: sampleCardio,
      targetFunctionalCount: 3,
    });

    expect(JSON.stringify(sampleFunctionals)).toBe(originalSnapshot);
    expect(JSON.stringify(sampleCardio)).toBe(originalCardioSnapshot);
  });

  // 11. Duplicati con secondaryPatterns discordanti
  it('11. excludes variantId completely if duplicates have conflicting secondaryPatterns', () => {
    const c1 = makeMockCandidate({
      variantId: 'cand_sec_pat',
      secondaryPatterns: ['lunge'],
    });
    const c2 = makeMockCandidate({
      variantId: 'cand_sec_pat',
      secondaryPatterns: ['push_horizontal'],
    });
    const normal = makeMockCandidate({ variantId: 'cand_normal' });

    const tuples = generateCandidateSpace({
      functionalCandidates: [c1, c2, normal],
      cardioCandidates: [],
      targetFunctionalCount: 1,
      options: { cardioPolicy: 'prohibited' },
    });

    expect(tuples.length).toBe(1);
    expect(tuples[0].functionals.map(f => f.variantId)).toEqual(['cand_normal']);
  });

  // 12. Duplicati con secondaryMuscles discordanti
  it('12. excludes variantId completely if duplicates have conflicting secondaryMuscles', () => {
    const c1 = makeMockCandidate({
      variantId: 'cand_sec_musc',
      secondaryMuscles: ['glutei'],
    });
    const c2 = makeMockCandidate({
      variantId: 'cand_sec_musc',
      secondaryMuscles: ['dorso'],
    });
    const normal = makeMockCandidate({ variantId: 'cand_normal' });

    const tuples = generateCandidateSpace({
      functionalCandidates: [c1, c2, normal],
      cardioCandidates: [],
      targetFunctionalCount: 1,
      options: { cardioPolicy: 'prohibited' },
    });

    expect(tuples.length).toBe(1);
    expect(tuples[0].functionals.map(f => f.variantId)).toEqual(['cand_normal']);
  });

  // 13. Duplicati con prescriptions discordanti
  it('13. excludes variantId completely if duplicates have conflicting prescriptions', () => {
    const c1 = makeMockCandidate({
      variantId: 'cand_presc',
      prescriptions: [{ unit: 'ripetizioni', min: 10, max: 20 }],
    });
    const c2 = makeMockCandidate({
      variantId: 'cand_presc',
      prescriptions: [{ unit: 'ripetizioni', min: 15, max: 25 }],
    });
    const normal = makeMockCandidate({ variantId: 'cand_normal' });

    const tuples = generateCandidateSpace({
      functionalCandidates: [c1, c2, normal],
      cardioCandidates: [],
      targetFunctionalCount: 1,
      options: { cardioPolicy: 'prohibited' },
    });

    expect(tuples.length).toBe(1);
    expect(tuples[0].functionals.map(f => f.variantId)).toEqual(['cand_normal']);
  });

  // 14. Duplicati con metadata.eligibility discordante
  it('14. excludes variantId completely if duplicates have conflicting eligibility', () => {
    const c1 = makeMockCandidate({
      variantId: 'cand_elig',
      metadata: { jointImpact: 'low', lumbarLoad: 'none', axialLoad: 'none', technicalComplexity: 'beginner', eligibility: 'eligible' },
    });
    const c2 = makeMockCandidate({
      variantId: 'cand_elig',
      metadata: { jointImpact: 'low', lumbarLoad: 'none', axialLoad: 'none', technicalComplexity: 'beginner', eligibility: 'conditional' },
    });
    const normal = makeMockCandidate({ variantId: 'cand_normal' });

    const tuples = generateCandidateSpace({
      functionalCandidates: [c1, c2, normal],
      cardioCandidates: [],
      targetFunctionalCount: 1,
      options: { cardioPolicy: 'prohibited' },
    });

    expect(tuples.length).toBe(1);
    expect(tuples[0].functionals.map(f => f.variantId)).toEqual(['cand_normal']);
  });

  // 15. Duplicati con metadata.eligibilityRestrictions discordanti
  it('15. excludes variantId completely if duplicates have conflicting eligibilityRestrictions', () => {
    const c1 = makeMockCandidate({
      variantId: 'cand_restr',
      metadata: {
        jointImpact: 'low',
        lumbarLoad: 'none',
        axialLoad: 'none',
        technicalComplexity: 'beginner',
        eligibility: 'eligible',
        eligibilityRestrictions: ['specific_formats_only'],
      },
    });
    const c2 = makeMockCandidate({
      variantId: 'cand_restr',
      metadata: {
        jointImpact: 'low',
        lumbarLoad: 'none',
        axialLoad: 'none',
        technicalComplexity: 'beginner',
        eligibility: 'eligible',
        eligibilityRestrictions: [],
      },
    });
    const normal = makeMockCandidate({ variantId: 'cand_normal' });

    const tuples = generateCandidateSpace({
      functionalCandidates: [c1, c2, normal],
      cardioCandidates: [],
      targetFunctionalCount: 1,
      options: { cardioPolicy: 'prohibited' },
    });

    expect(tuples.length).toBe(1);
    expect(tuples[0].functionals.map(f => f.variantId)).toEqual(['cand_normal']);
  });

  // 16. Duplicati con metadata.loadMode discordante
  it('16. excludes variantId completely if duplicates have conflicting loadMode', () => {
    const c1 = makeMockCandidate({
      variantId: 'cand_load',
      metadata: {
        jointImpact: 'low',
        lumbarLoad: 'none',
        axialLoad: 'none',
        technicalComplexity: 'beginner',
        eligibility: 'eligible',
        loadMode: 'none',
      },
    });
    const c2 = makeMockCandidate({
      variantId: 'cand_load',
      metadata: {
        jointImpact: 'low',
        lumbarLoad: 'none',
        axialLoad: 'none',
        technicalComplexity: 'beginner',
        eligibility: 'eligible',
        loadMode: 'required',
      },
    });
    const normal = makeMockCandidate({ variantId: 'cand_normal' });

    const tuples = generateCandidateSpace({
      functionalCandidates: [c1, c2, normal],
      cardioCandidates: [],
      targetFunctionalCount: 1,
      options: { cardioPolicy: 'prohibited' },
    });

    expect(tuples.length).toBe(1);
    expect(tuples[0].functionals.map(f => f.variantId)).toEqual(['cand_normal']);
  });

  // 17. Equivalenza ordine-indipendente per collezioni non ordinate (secondaryPatterns e prescriptions)
  it('17. recognizes equivalence when sets/arrays have identical items in different order', () => {
    const c1 = makeMockCandidate({
      variantId: 'cand_perm',
      secondaryPatterns: ['squat', 'lunge'],
      secondaryMuscles: ['glutei', 'core'],
      prescriptions: [
        { unit: 'ripetizioni', min: 10, max: 20 },
        { unit: 'secondi', min: 30, max: 60 },
      ],
    });
    const c2 = makeMockCandidate({
      variantId: 'cand_perm',
      secondaryPatterns: ['lunge', 'squat'],
      secondaryMuscles: ['core', 'glutei'],
      prescriptions: [
        { unit: 'secondi', min: 30, max: 60 },
        { unit: 'ripetizioni', min: 10, max: 20 },
      ],
    });

    const tuples = generateCandidateSpace({
      functionalCandidates: [c1, c2],
      cardioCandidates: [],
      targetFunctionalCount: 1,
      options: { cardioPolicy: 'prohibited' },
    });

    // Equivalent candidates are retained (one deterministic copy kept)
    expect(tuples.length).toBe(1);
    expect(tuples[0].functionals.map(f => f.variantId)).toEqual(['cand_perm']);
  });

  // 18. Determinismo e indipendenza dall'ordine di inserimento dei duplicati
  it('18. produces strictly identical results when duplicate order is reversed', () => {
    const copyA = makeMockCandidate({
      variantId: 'cand_rev',
      secondaryPatterns: ['squat'],
      note: 'Note A',
    });
    const copyB = makeMockCandidate({
      variantId: 'cand_rev',
      secondaryPatterns: ['lunge'],
      note: 'Note B',
    });
    const other = makeMockCandidate({ variantId: 'cand_other' });

    const tuplesForward = generateCandidateSpace({
      functionalCandidates: [copyA, copyB, other],
      cardioCandidates: [],
      targetFunctionalCount: 1,
      options: { cardioPolicy: 'prohibited' },
    });

    const tuplesReverse = generateCandidateSpace({
      functionalCandidates: [copyB, copyA, other],
      cardioCandidates: [],
      targetFunctionalCount: 1,
      options: { cardioPolicy: 'prohibited' },
    });

    expect(tuplesForward.length).toBe(tuplesReverse.length);
    expect(tuplesForward[0].functionals.map(f => f.variantId)).toEqual(
      tuplesReverse[0].functionals.map(f => f.variantId)
    );
  });

  /**
   * Localized helper solely for simulating malformed runtime values (e.g. `null` or missing
   * required fields) without weakening static TypeScript types elsewhere in tests.
   */
  function withRuntimeProperty<T extends object>(
    obj: T,
    key: string,
    value: unknown
  ): T {
    return { ...obj, [key]: value };
  }

  function cloneOmittingKey<T extends object>(obj: T, key: string): T {
    const copy: Record<string, unknown> = {};
    for (const k of Object.keys(obj)) {
      if (k !== key) {
        copy[k] = (obj as Record<string, unknown>)[k];
      }
    }
    return copy as T;
  }

  // 19. Conflitto su variant.defaultUnit
  it('19. excludes variantId when duplicates differ only in variant.defaultUnit', () => {
    const c1 = makeMockCandidate({
      variantId: 'cand_var_unit',
      variant: {
        id: 'cand_var_unit',
        name: 'Exercise cand_var_unit',
        parentPattern: 'squat',
        category: 'fondamentale',
        muscleGroup: 'gambe',
        equipment: 'corpo libero',
        defaultUnit: 'ripetizioni',
        progressionRule: 'linear',
        isDefaultInPdf: false,
      },
    });
    const c2 = makeMockCandidate({
      variantId: 'cand_var_unit',
      variant: { ...c1.variant, defaultUnit: 'secondi' },
    });
    const normal = makeMockCandidate({ variantId: 'cand_ok' });

    const tuples = generateCandidateSpace({
      functionalCandidates: [c1, c2, normal],
      cardioCandidates: [],
      targetFunctionalCount: 1,
      options: { cardioPolicy: 'prohibited' },
    });

    expect(tuples.length).toBe(1);
    expect(tuples[0].functionals.map(f => f.variantId)).toEqual(['cand_ok']);
  });

  // 20. Conflitto su variant.parentPattern
  it('20. excludes variantId when duplicates differ only in variant.parentPattern', () => {
    const c1 = makeMockCandidate({ variantId: 'cand_var_pp' });
    const c2 = makeMockCandidate({
      variantId: 'cand_var_pp',
      variant: { ...c1.variant, parentPattern: 'lunge' },
    });
    const normal = makeMockCandidate({ variantId: 'cand_ok' });

    const tuples = generateCandidateSpace({
      functionalCandidates: [c1, c2, normal],
      cardioCandidates: [],
      targetFunctionalCount: 1,
      options: { cardioPolicy: 'prohibited' },
    });

    expect(tuples.length).toBe(1);
    expect(tuples[0].functionals.map(f => f.variantId)).toEqual(['cand_ok']);
  });

  // 21. Conflitto su variant.progressionRule
  it('21. excludes variantId when duplicates differ only in variant.progressionRule', () => {
    const c1 = makeMockCandidate({ variantId: 'cand_var_prog' });
    const c2 = makeMockCandidate({
      variantId: 'cand_var_prog',
      variant: { ...c1.variant, progressionRule: 'double_progression' },
    });
    const normal = makeMockCandidate({ variantId: 'cand_ok' });

    const tuples = generateCandidateSpace({
      functionalCandidates: [c1, c2, normal],
      cardioCandidates: [],
      targetFunctionalCount: 1,
      options: { cardioPolicy: 'prohibited' },
    });

    expect(tuples.length).toBe(1);
    expect(tuples[0].functionals.map(f => f.variantId)).toEqual(['cand_ok']);
  });

  // 22. Conflitto su variant.suggestedStepKg
  it('22. excludes variantId when duplicates differ only in variant.suggestedStepKg', () => {
    const c1 = makeMockCandidate({ variantId: 'cand_var_step' });
    const c2 = makeMockCandidate({
      variantId: 'cand_var_step',
      variant: { ...c1.variant, suggestedStepKg: 2.5 },
    });
    const c3 = makeMockCandidate({
      variantId: 'cand_var_step',
      variant: { ...c1.variant, suggestedStepKg: 5 },
    });
    const normal = makeMockCandidate({ variantId: 'cand_ok' });

    const tuplesMissingVsVal = generateCandidateSpace({
      functionalCandidates: [c1, c2, normal],
      cardioCandidates: [],
      targetFunctionalCount: 1,
      options: { cardioPolicy: 'prohibited' },
    });
    expect(tuplesMissingVsVal.length).toBe(1);
    expect(tuplesMissingVsVal[0].functionals.map(f => f.variantId)).toEqual(['cand_ok']);

    const tuplesDiffVal = generateCandidateSpace({
      functionalCandidates: [c2, c3, normal],
      cardioCandidates: [],
      targetFunctionalCount: 1,
      options: { cardioPolicy: 'prohibited' },
    });
    expect(tuplesDiffVal.length).toBe(1);
    expect(tuplesDiffVal[0].functionals.map(f => f.variantId)).toEqual(['cand_ok']);
  });

  // 23. Conflitto su variant.metconMetadata
  it('23. excludes variantId when duplicates differ only in variant.metconMetadata', () => {
    const base = makeMockCandidate({ variantId: 'cand_var_mm' });
    const c1 = makeMockCandidate({
      variantId: 'cand_var_mm',
      variant: {
        ...base.variant,
        metconMetadata: {
          jointImpact: 'low',
          lumbarLoad: 'none',
          axialLoad: 'none',
          technicalComplexity: 'beginner',
          eligibility: 'eligible',
          loadMode: 'none',
          equipmentRequirements: [],
          environmentRequirements: [],
        },
      },
    });
    const c2 = makeMockCandidate({
      variantId: 'cand_var_mm',
      variant: {
        ...base.variant,
        metconMetadata: {
          jointImpact: 'low',
          lumbarLoad: 'none',
          axialLoad: 'none',
          technicalComplexity: 'beginner',
          eligibility: 'eligible',
          loadMode: 'optional',
          equipmentRequirements: [],
          environmentRequirements: [],
        },
      },
    });
    const normal = makeMockCandidate({ variantId: 'cand_ok' });

    const tuples = generateCandidateSpace({
      functionalCandidates: [c1, c2, normal],
      cardioCandidates: [],
      targetFunctionalCount: 1,
      options: { cardioPolicy: 'prohibited' },
    });

    expect(tuples.length).toBe(1);
    expect(tuples[0].functionals.map(f => f.variantId)).toEqual(['cand_ok']);
  });

  // 24. Conflitto su altre proprietà di ExerciseVariant (isDefaultInPdf, notes, isArchived, archivedAt, primaryPattern, secondaryPatterns, secondaryMuscles)
  it('24. excludes variantId when duplicates differ in isDefaultInPdf, notes, isArchived, archivedAt, or variant patterns/muscles', () => {
    const base = makeMockCandidate({ variantId: 'cand_var_other' });
    const normal = makeMockCandidate({ variantId: 'cand_ok' });

    const conflictingPairs: Array<[MetconCandidate, MetconCandidate]> = [
      [
        base,
        makeMockCandidate({
          variantId: 'cand_var_other',
          variant: { ...base.variant, isDefaultInPdf: true },
        }),
      ],
      [
        base,
        makeMockCandidate({
          variantId: 'cand_var_other',
          variant: { ...base.variant, notes: 'Cue tecnica' },
        }),
      ],
      [
        base,
        makeMockCandidate({
          variantId: 'cand_var_other',
          variant: { ...base.variant, isArchived: true, archivedAt: 1700000000000 },
        }),
      ],
      [
        makeMockCandidate({
          variantId: 'cand_var_other',
          variant: { ...base.variant, isArchived: true, archivedAt: 1700000000000 },
        }),
        makeMockCandidate({
          variantId: 'cand_var_other',
          variant: { ...base.variant, isArchived: true, archivedAt: 1700000001000 },
        }),
      ],
      [
        base,
        makeMockCandidate({
          variantId: 'cand_var_other',
          variant: { ...base.variant, primaryPattern: 'squat' },
        }),
      ],
      [
        base,
        makeMockCandidate({
          variantId: 'cand_var_other',
          variant: { ...base.variant, secondaryPatterns: ['lunge'] },
        }),
      ],
      [
        base,
        makeMockCandidate({
          variantId: 'cand_var_other',
          variant: { ...base.variant, secondaryMuscles: ['glutei'] },
        }),
      ],
    ];

    for (const [a, b] of conflictingPairs) {
      const tuplesForward = generateCandidateSpace({
        functionalCandidates: [a, b, normal],
        cardioCandidates: [],
        targetFunctionalCount: 1,
        options: { cardioPolicy: 'prohibited' },
      });
      const tuplesReverse = generateCandidateSpace({
        functionalCandidates: [b, a, normal],
        cardioCandidates: [],
        targetFunctionalCount: 1,
        options: { cardioPolicy: 'prohibited' },
      });

      expect(tuplesForward.length).toBe(1);
      expect(tuplesForward[0].functionals.map(f => f.variantId)).toEqual(['cand_ok']);
      expect(tuplesReverse.length).toBe(1);
      expect(tuplesReverse[0].functionals.map(f => f.variantId)).toEqual(['cand_ok']);
    }
  });

  // 25. Distinzione rigorosa tra proprietà assente, undefined, null, array vuoto [] e array con elementi
  it('25. strictly distinguishes absent/undefined, null, empty array [], and populated array', () => {
    const base = makeMockCandidate({ variantId: 'cand_state' });
    const normal = makeMockCandidate({ variantId: 'cand_ok' });

    const cAbsent = makeMockCandidate({
      variantId: 'cand_state',
      metadata: cloneOmittingKey(base.metadata, 'equipmentRequirements'),
    });
    const cExplicitUndefined = makeMockCandidate({
      variantId: 'cand_state',
      metadata: { ...base.metadata, equipmentRequirements: undefined },
    });
    const cNull = makeMockCandidate({
      variantId: 'cand_state',
      metadata: withRuntimeProperty(base.metadata, 'equipmentRequirements', null),
    });
    const cEmptyArray = makeMockCandidate({
      variantId: 'cand_state',
      metadata: { ...base.metadata, equipmentRequirements: [] },
    });
    const cPopulated = makeMockCandidate({
      variantId: 'cand_state',
      metadata: { ...base.metadata, equipmentRequirements: [['manubri']] },
    });

    // Verify preconditions: cAbsent omits the key while cExplicitUndefined defines it with undefined
    expect(
      Object.prototype.hasOwnProperty.call(cAbsent.metadata, 'equipmentRequirements')
    ).toBe(false);
    expect(
      Object.prototype.hasOwnProperty.call(cExplicitUndefined.metadata, 'equipmentRequirements')
    ).toBe(true);
    expect(cExplicitUndefined.metadata.equipmentRequirements).toBeUndefined();
    expect(cAbsent).not.toStrictEqual(cExplicitUndefined);

    // Absent vs explicit undefined are semantically equivalent ("unspecified")
    const equivTuplesForward = generateCandidateSpace({
      functionalCandidates: [cAbsent, cExplicitUndefined],
      cardioCandidates: [],
      targetFunctionalCount: 1,
      options: { cardioPolicy: 'prohibited' },
    });
    const equivTuplesReverse = generateCandidateSpace({
      functionalCandidates: [cExplicitUndefined, cAbsent],
      cardioCandidates: [],
      targetFunctionalCount: 1,
      options: { cardioPolicy: 'prohibited' },
    });
    expect(equivTuplesForward).toHaveLength(1);
    expect(equivTuplesReverse).toHaveLength(1);

    const repFwd = equivTuplesForward[0].functionals[0];
    const repRev = equivTuplesReverse[0].functionals[0];

    // Deterministic concrete selection regardless of input order (fails if cAbsent vs cExplicitUndefined flips)
    expect(repFwd).toStrictEqual(repRev);
    expect(Object.keys(repFwd)).toEqual(Object.keys(repRev));
    expect(Object.keys(repFwd.metadata)).toEqual(Object.keys(repRev.metadata));
    expect(
      Object.prototype.hasOwnProperty.call(repFwd.metadata, 'equipmentRequirements')
    ).toBe(
      Object.prototype.hasOwnProperty.call(repRev.metadata, 'equipmentRequirements')
    );
    expect(repFwd.metadata.equipmentRequirements).toBeUndefined();
    expect(repRev.metadata.equipmentRequirements).toBeUndefined();

    // Every pair across {absent/undefined, null, [], [['manubri']]} must conflict and exclude
    const distinctStates = [cAbsent, cExplicitUndefined, cNull, cEmptyArray, cPopulated];
    const pairs: Array<[MetconCandidate, MetconCandidate]> = [
      [cAbsent, cNull],
      [cAbsent, cEmptyArray],
      [cAbsent, cPopulated],
      [cExplicitUndefined, cNull],
      [cExplicitUndefined, cEmptyArray],
      [cExplicitUndefined, cPopulated],
      [cNull, cEmptyArray],
      [cNull, cPopulated],
      [cEmptyArray, cPopulated],
    ];
    expect(distinctStates.length).toBe(5);

    for (const [a, b] of pairs) {
      const resFwd = generateCandidateSpace({
        functionalCandidates: [a, b, normal],
        cardioCandidates: [],
        targetFunctionalCount: 1,
        options: { cardioPolicy: 'prohibited' },
      });
      const resRev = generateCandidateSpace({
        functionalCandidates: [b, a, normal],
        cardioCandidates: [],
        targetFunctionalCount: 1,
        options: { cardioPolicy: 'prohibited' },
      });

      expect(resFwd.length).toBe(1);
      expect(resFwd[0].functionals.map(f => f.variantId)).toEqual(['cand_ok']);
      expect(resRev.length).toBe(1);
      expect(resRev[0].functionals.map(f => f.variantId)).toEqual(['cand_ok']);
    }
  });

  // 26. Distinzione tra undefined, null e stringa vuota '' su campi stringa opzionali
  it('26. strictly distinguishes undefined, null, and empty string on optional string fields', () => {
    const normal = makeMockCandidate({ variantId: 'cand_ok' });
    const cUndef = makeMockCandidate({ variantId: 'cand_str' });
    const cEmpty = makeMockCandidate({ variantId: 'cand_str', note: '' });
    const cNull = withRuntimeProperty(
      makeMockCandidate({ variantId: 'cand_str' }),
      'note',
      null
    );

    for (const [a, b] of [
      [cUndef, cEmpty],
      [cUndef, cNull],
      [cEmpty, cNull],
    ]) {
      const tuples = generateCandidateSpace({
        functionalCandidates: [a, b, normal],
        cardioCandidates: [],
        targetFunctionalCount: 1,
        options: { cardioPolicy: 'prohibited' },
      });
      expect(tuples.length).toBe(1);
      expect(tuples[0].functionals.map(f => f.variantId)).toEqual(['cand_ok']);
    }
  });

  // 27. Semantica OR-of-AND di equipmentRequirements (equivalenza gruppi alternativi vs conflitto AND/OR)
  it('27. preserves OR-of-AND semantics for equipmentRequirements', () => {
    const base = makeMockCandidate({ variantId: 'cand_eq_sem' });
    const normal = makeMockCandidate({ variantId: 'cand_ok' });

    // (sbarra AND anelli) OR manubri === manubri OR (anelli AND sbarra)
    const cOrAnd1 = makeMockCandidate({
      variantId: 'cand_eq_sem',
      metadata: {
        ...base.metadata,
        equipmentRequirements: [['sbarra', 'anelli'], ['manubri']],
      },
    });
    const cOrAnd2 = makeMockCandidate({
      variantId: 'cand_eq_sem',
      metadata: {
        ...base.metadata,
        equipmentRequirements: [['manubri'], ['anelli', 'sbarra']],
      },
    });

    const eqFwd = generateCandidateSpace({
      functionalCandidates: [cOrAnd1, cOrAnd2],
      cardioCandidates: [],
      targetFunctionalCount: 1,
      options: { cardioPolicy: 'prohibited' },
    });
    const eqRev = generateCandidateSpace({
      functionalCandidates: [cOrAnd2, cOrAnd1],
      cardioCandidates: [],
      targetFunctionalCount: 1,
      options: { cardioPolicy: 'prohibited' },
    });
    expect(eqFwd.length).toBe(1);
    expect(eqRev.length).toBe(1);
    // Concrete representative selected must be identical regardless of input order
    expect(eqFwd[0].functionals[0].metadata.equipmentRequirements).toEqual(
      eqRev[0].functionals[0].metadata.equipmentRequirements
    );

    // (sbarra AND anelli) !== (sbarra OR anelli)
    const cAndOnly = makeMockCandidate({
      variantId: 'cand_eq_sem',
      metadata: { ...base.metadata, equipmentRequirements: [['sbarra', 'anelli']] },
    });
    const cOrOnly = makeMockCandidate({
      variantId: 'cand_eq_sem',
      metadata: { ...base.metadata, equipmentRequirements: [['sbarra'], ['anelli']] },
    });

    const conflict = generateCandidateSpace({
      functionalCandidates: [cAndOnly, cOrOnly, normal],
      cardioCandidates: [],
      targetFunctionalCount: 1,
      options: { cardioPolicy: 'prohibited' },
    });
    expect(conflict.length).toBe(1);
    expect(conflict[0].functionals.map(f => f.variantId)).toEqual(['cand_ok']);
  });

  // 28. Rappresentante concreto deterministico indipendente dall'ordine di inserimento e ordine chiavi oggetto
  it('28. selects identical concrete representative regardless of input array order or object key insertion order', () => {
    const c1 = makeMockCandidate({
      variantId: 'cand_det',
      secondaryPatterns: ['squat', 'lunge'],
      prescriptions: [
        { unit: 'ripetizioni', min: 10, max: 20 },
        { unit: 'secondi', min: 30, max: 60 },
      ],
    });
    // Semantically equivalent copy with reversed arrays and different object key insertion order
    const c2: MetconCandidate = {
      note: c1.note,
      variant: {
        isDefaultInPdf: c1.variant.isDefaultInPdf,
        progressionRule: c1.variant.progressionRule,
        defaultUnit: c1.variant.defaultUnit,
        equipment: c1.variant.equipment,
        muscleGroup: c1.variant.muscleGroup,
        category: c1.variant.category,
        parentPattern: c1.variant.parentPattern,
        name: c1.variant.name,
        id: c1.variant.id,
      },
      metadata: {
        eligibility: c1.metadata.eligibility,
        technicalComplexity: c1.metadata.technicalComplexity,
        axialLoad: c1.metadata.axialLoad,
        lumbarLoad: c1.metadata.lumbarLoad,
        jointImpact: c1.metadata.jointImpact,
      },
      isCardio: c1.isCardio,
      isBodyweight: c1.isBodyweight,
      prescriptions: [
        { max: 60, min: 30, unit: 'secondi' },
        { max: 20, min: 10, unit: 'ripetizioni' },
      ],
      secondaryMuscles: [],
      primaryMuscleGroup: c1.primaryMuscleGroup,
      secondaryPatterns: ['lunge', 'squat'],
      primaryPattern: c1.primaryPattern,
      equipment: c1.equipment,
      category: c1.category,
      name: c1.name,
      variantId: c1.variantId,
    };

    const snapshotC1 = JSON.stringify(c1);
    const snapshotC2 = JSON.stringify(c2);

    const resForward = generateCandidateSpace({
      functionalCandidates: [c1, c2],
      cardioCandidates: [],
      targetFunctionalCount: 1,
      options: { cardioPolicy: 'prohibited' },
    });
    const resReverse = generateCandidateSpace({
      functionalCandidates: [c2, c1],
      cardioCandidates: [],
      targetFunctionalCount: 1,
      options: { cardioPolicy: 'prohibited' },
    });

    expect(resForward.length).toBe(1);
    expect(resReverse.length).toBe(1);

    // Concrete arrays & key orders of chosen representative must match identically
    const repFwd = resForward[0].functionals[0];
    const repRev = resReverse[0].functionals[0];
    expect(repFwd.secondaryPatterns).toEqual(repRev.secondaryPatterns);
    expect(repFwd.prescriptions).toEqual(repRev.prescriptions);
    expect(Object.keys(repFwd)).toEqual(Object.keys(repRev));
    expect(JSON.stringify(repFwd)).toBe(JSON.stringify(repRev));

    // Zero input mutations
    expect(JSON.stringify(c1)).toBe(snapshotC1);
    expect(JSON.stringify(c2)).toBe(snapshotC2);
  });

  // 29. Tie-breaker deterministico quando varia solo l'ordine delle chiavi JS degli oggetti
  it('29. selects identical concrete key order when duplicates differ only in JS property insertion order', () => {
    const cKeyOrderA: MetconCandidate = {
      variantId: 'cand_keys',
      name: 'Squat',
      category: 'fondamentale',
      equipment: 'corpo libero',
      primaryPattern: 'squat',
      secondaryPatterns: [],
      primaryMuscleGroup: 'gambe',
      secondaryMuscles: [],
      prescriptions: [{ unit: 'ripetizioni', min: 10, max: 20 }],
      isBodyweight: true,
      isCardio: false,
      metadata: {
        jointImpact: 'low',
        lumbarLoad: 'none',
        axialLoad: 'none',
        technicalComplexity: 'beginner',
        eligibility: 'eligible',
      },
      variant: {
        id: 'cand_keys',
        name: 'Squat',
        parentPattern: 'squat',
        category: 'fondamentale',
        muscleGroup: 'gambe',
        equipment: 'corpo libero',
        defaultUnit: 'ripetizioni',
        progressionRule: 'linear',
        isDefaultInPdf: false,
      },
    };
    const cKeyOrderB: MetconCandidate = {
      name: 'Squat',
      variantId: 'cand_keys',
      category: 'fondamentale',
      equipment: 'corpo libero',
      primaryPattern: 'squat',
      secondaryPatterns: [],
      primaryMuscleGroup: 'gambe',
      secondaryMuscles: [],
      prescriptions: [{ max: 20, min: 10, unit: 'ripetizioni' }],
      isBodyweight: true,
      isCardio: false,
      metadata: {
        eligibility: 'eligible',
        technicalComplexity: 'beginner',
        axialLoad: 'none',
        lumbarLoad: 'none',
        jointImpact: 'low',
      },
      variant: {
        isDefaultInPdf: false,
        progressionRule: 'linear',
        defaultUnit: 'ripetizioni',
        equipment: 'corpo libero',
        muscleGroup: 'gambe',
        category: 'fondamentale',
        parentPattern: 'squat',
        name: 'Squat',
        id: 'cand_keys',
      },
    };

    const fwd = generateCandidateSpace({
      functionalCandidates: [cKeyOrderA, cKeyOrderB],
      cardioCandidates: [],
      targetFunctionalCount: 1,
      options: { cardioPolicy: 'prohibited' },
    });
    const rev = generateCandidateSpace({
      functionalCandidates: [cKeyOrderB, cKeyOrderA],
      cardioCandidates: [],
      targetFunctionalCount: 1,
      options: { cardioPolicy: 'prohibited' },
    });

    expect(fwd.length).toBe(1);
    expect(rev.length).toBe(1);
    expect(Object.keys(fwd[0].functionals[0])).toEqual(Object.keys(rev[0].functionals[0]));
    expect(JSON.stringify(fwd[0].functionals[0])).toBe(JSON.stringify(rev[0].functionals[0]));
  });

  // 30. M.3.2.9.3.4: Bounded search incrementale con stop anticipato al raggiungimento del budget maxTuples
  it('30. stops incrementally during backtracking at maxTuples without materializing the full combinatorial space', () => {
    const fns = Array.from({ length: 40 }, (_, i) =>
      makeMockCandidate({
        variantId: `fn_${String(i).padStart(3, '0')}`,
        primaryPattern: (['squat', 'hinge', 'push_horizontal', 'pull_vertical'] as const)[i % 4],
        primaryMuscleGroup: (['gambe', 'catena_posteriore', 'petto', 'dorso'] as const)[i % 4],
      })
    );
    const cr = Array.from({ length: 3 }, (_, i) =>
      makeMockCandidate({
        variantId: `cr_${i}`,
        isCardio: true,
        primaryPattern: 'cyclic_cardio',
      })
    );

    // Theoretical combinations without budget: C(40,3) * 4 = 9880 * 4 = 39,520 tuples
    const budget = 120;
    const res = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: fns,
      cardioCandidates: cr,
      targetFunctionalCount: 3,
      options: {
        cardioPolicy: 'optional',
        maxTuples: budget,
        seed: 'incremental_cutoff_seed',
      },
    });

    expect(res.tuples).toHaveLength(budget);
    expect(res.diagnostics.maxTuplesBudget).toBe(budget);
    expect(res.diagnostics.tuplesEmitted).toBe(budget);
    expect(res.diagnostics.tupleBudgetExhausted).toBe(true);
    expect(res.diagnostics.explorationBudgetExhausted).toBe(false);
    expect(res.diagnostics.stoppedEarly).toBe(true);
    expect(res.diagnostics.maxExplorationBudget).not.toBeNull();
    expect(res.diagnostics.explorationSteps).toBeLessThanOrEqual(
      res.diagnostics.maxExplorationBudget!
    );
    expect(res.diagnostics.dfsNodesVisited).toBeGreaterThan(0);
    expect(res.diagnostics.functionalCombinationsEvaluated).toBeGreaterThan(0);
    expect(res.diagnostics.cardioCompatibilityChecks).toBeGreaterThan(0);
    expect(res.diagnostics.tupleEmissionAttempts).toBeGreaterThanOrEqual(budget);
    // Still preserves both cardio and non-cardio diversity under small cap
    expect(res.tuples.some(t => t.cardio !== undefined)).toBe(true);
    expect(res.tuples.some(t => t.cardio === undefined)).toBe(true);
  });

  // 31. M.3.2.9.3.4: Caso avverso con catalogo enorme (> 200 candidati) dimostra bounded memory/tempo/determinismo
  it('31. handles adverse 200-functional + 12-cardio catalog deterministically within strict bounded time and tuple limits', () => {
    const patterns = [
      'squat',
      'hinge',
      'lunge',
      'push_horizontal',
      'push_vertical',
      'pull_horizontal',
      'pull_vertical',
      'core_stability',
      'locomotion',
    ] as const;
    const muscles = ['gambe', 'catena_posteriore', 'glutei', 'petto', 'spalle', 'dorso', 'core'] as const;

    const largeFunctionals: MetconCandidate[] = Array.from({ length: 200 }, (_, i) =>
      makeMockCandidate({
        variantId: `adv_fn_${String(i).padStart(3, '0')}`,
        primaryPattern: patterns[i % patterns.length],
        primaryMuscleGroup: muscles[i % muscles.length],
        metadata: {
          jointImpact: i % 5 === 0 ? 'high' : 'low',
          lumbarLoad: 'low',
          axialLoad: 'none',
          technicalComplexity: 'beginner',
          eligibility: 'eligible',
          redundancyGroup: `rg_${i % 25}`,
        },
      })
    );
    const largeCardio: MetconCandidate[] = Array.from({ length: 12 }, (_, i) =>
      makeMockCandidate({
        variantId: `adv_cr_${String(i).padStart(2, '0')}`,
        isCardio: true,
        primaryPattern: 'cyclic_cardio',
        metadata: {
          jointImpact: 'low',
          lumbarLoad: 'none',
          axialLoad: 'none',
          technicalComplexity: 'beginner',
          eligibility: 'eligible',
          redundancyGroup: `cr_rg_${i % 4}`,
        },
      })
    );

    const t0 = performance.now();
    const resA = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: largeFunctionals,
      cardioCandidates: largeCardio,
      targetFunctionalCount: 3,
      options: {
        cardioPolicy: 'prefer_if_available',
        maxFunctionalPoolSize: 18,
        maxCardioPoolSize: 4,
        maxTuples: 2400,
        seed: 'adverse_bench_seed',
      },
    });
    const elapsedMs = performance.now() - t0;

    // Input-reversed permutation must produce exact bit-for-bit equivalent tuples & diagnostics
    const resB = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: [...largeFunctionals].reverse(),
      cardioCandidates: [...largeCardio].reverse(),
      targetFunctionalCount: 3,
      options: {
        cardioPolicy: 'prefer_if_available',
        maxFunctionalPoolSize: 18,
        maxCardioPoolSize: 4,
        maxTuples: 2400,
        seed: 'adverse_bench_seed',
      },
    });

    expect(elapsedMs).toBeLessThan(250);
    expect(resA.diagnostics.initialFunctionalCount).toBe(200);
    expect(resA.diagnostics.initialCardioCount).toBe(12);
    expect(resA.diagnostics.boundedFunctionalPoolCount).toBe(18);
    expect(resA.diagnostics.boundedCardioPoolCount).toBe(4);
    expect(resA.diagnostics.tuplesEmitted).toBeLessThanOrEqual(2400);
    expect(resA.diagnostics.maxExplorationBudget).not.toBeNull();
    expect(resA.diagnostics.explorationSteps).toBeLessThanOrEqual(
      resA.diagnostics.maxExplorationBudget!
    );
    expect(resA.tuples.length).toBeGreaterThan(0);

    // Every emitted tuple obeys hard structural invariants (no duplicate ids, no duplicate redundancy groups, canonical sort)
    for (const tuple of resA.tuples) {
      expect(tuple.functionals).toHaveLength(3);
      const ids = tuple.functionals.map(f => f.variantId);
      expect(ids).toEqual([...ids].sort());
      const allIds = tuple.cardio ? [...ids, tuple.cardio.variantId] : ids;
      expect(new Set(allIds).size).toBe(allIds.length);
      const groups = (tuple.cardio ? [...tuple.functionals, tuple.cardio] : tuple.functionals)
        .map(m => m.metadata.redundancyGroup)
        .filter(Boolean);
      expect(new Set(groups).size).toBe(groups.length);
    }

    expect(resA.diagnostics).toEqual(resB.diagnostics);
    expect(
      resA.tuples.map(t => [
        ...t.functionals.map(f => f.variantId),
        t.cardio?.variantId ?? '-',
      ])
    ).toEqual(
      resB.tuples.map(t => [
        ...t.functionals.map(f => f.variantId),
        t.cardio?.variantId ?? '-',
      ])
    );
  });

  // 32. M.3.2.9.3.5: Spazio piccolo completamente esplorato
  it('32. explores small space completely without exhausting tuple or exploration budget', () => {
    const fns = Array.from({ length: 4 }, (_, i) =>
      makeMockCandidate({
        variantId: `small_fn_${i}`,
        primaryPattern: (['squat', 'hinge', 'push_horizontal', 'pull_vertical'] as const)[i],
        primaryMuscleGroup: (['gambe', 'catena_posteriore', 'petto', 'dorso'] as const)[i],
      })
    );
    const cr = [
      makeMockCandidate({
        variantId: 'small_cr_0',
        isCardio: true,
        primaryPattern: 'cyclic_cardio',
      }),
    ];

    const res = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: fns,
      cardioCandidates: cr,
      targetFunctionalCount: 2,
      options: {
        cardioPolicy: 'optional',
        maxTuples: 2400,
        seed: 'small_complete_seed',
      },
    });

    // C(4,2) = 6 functional combinations * 2 (cardio / no-cardio) = 12 tuples
    expect(res.tuples).toHaveLength(12);
    expect(res.diagnostics.tuplesEmitted).toBe(12);
    expect(res.diagnostics.functionalCombinationsEvaluated).toBe(6);
    expect(res.diagnostics.tupleBudgetExhausted).toBe(false);
    expect(res.diagnostics.explorationBudgetExhausted).toBe(false);
    expect(res.diagnostics.stoppedEarly).toBe(false);
    expect(res.diagnostics.explorationSteps).toBeLessThanOrEqual(
      res.diagnostics.maxExplorationBudget!
    );
  });

  // 33. M.3.2.9.3.5: cardioPolicy 'required' senza candidati cardio -> uscita pulita a 0 tuple
  it('33. returns empty space cleanly when cardioPolicy is required and no cardio candidates exist', () => {
    const fns = Array.from({ length: 5 }, (_, i) =>
      makeMockCandidate({
        variantId: `req_nocardio_fn_${i}`,
      })
    );

    const res = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: fns,
      cardioCandidates: [],
      targetFunctionalCount: 3,
      options: {
        cardioPolicy: 'required',
        maxTuples: 2400,
        seed: 'required_empty_cardio',
      },
    });

    expect(res.tuples).toEqual([]);
    expect(res.diagnostics.tuplesEmitted).toBe(0);
    expect(res.diagnostics.dfsNodesVisited).toBe(0);
    expect(res.diagnostics.explorationSteps).toBe(0);
    expect(res.diagnostics.tupleBudgetExhausted).toBe(false);
    expect(res.diagnostics.explorationBudgetExhausted).toBe(false);
    expect(res.diagnostics.stoppedEarly).toBe(false);
  });

  // 34. M.3.2.9.3.5: cardioPolicy 'required' con molte combinazioni incompatibili -> si arresta via explorationBudgetExhausted anche con 0 tuple emesse
  it('34. stops early via explorationBudgetExhausted with 0 emitted tuples when required cardio collides with every functional', () => {
    // 24 functionals partitioned across 3 redundancy groups (8 each) and 4 cardio candidates
    // belonging to those same 3 groups: every valid 3-tuple covers all 3 groups, so every cardio collides.
    const fns = Array.from({ length: 24 }, (_, i) =>
      makeMockCandidate({
        variantId: `col_fn_${String(i).padStart(2, '0')}`,
        primaryPattern: (['squat', 'hinge', 'push_horizontal'] as const)[i % 3],
        primaryMuscleGroup: (['gambe', 'catena_posteriore', 'petto'] as const)[i % 3],
        metadata: {
          jointImpact: 'low',
          lumbarLoad: 'none',
          axialLoad: 'none',
          technicalComplexity: 'beginner',
          eligibility: 'eligible',
          redundancyGroup: `shared_block_${i % 3}`,
        },
      })
    );
    const cr = Array.from({ length: 4 }, (_, i) =>
      makeMockCandidate({
        variantId: `col_cr_${i}`,
        isCardio: true,
        primaryPattern: 'cyclic_cardio',
        metadata: {
          jointImpact: 'low',
          lumbarLoad: 'none',
          axialLoad: 'none',
          technicalComplexity: 'beginner',
          eligibility: 'eligible',
          redundancyGroup: `shared_block_${i % 3}`,
        },
      })
    );

    // Small maxTuples triggers a tiny derived maxExplorationBudget even though 0 tuples can ever be emitted
    const resDerived = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: fns,
      cardioCandidates: cr,
      targetFunctionalCount: 3,
      options: {
        cardioPolicy: 'required',
        maxFunctionalPoolSize: 24,
        maxCardioPoolSize: 4,
        maxTuples: 4,
        seed: 'required_all_collide_derived',
      },
    });
    const resDerivedRev = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: [...fns].reverse(),
      cardioCandidates: [...cr].reverse(),
      targetFunctionalCount: 3,
      options: {
        cardioPolicy: 'required',
        maxFunctionalPoolSize: 24,
        maxCardioPoolSize: 4,
        maxTuples: 4,
        seed: 'required_all_collide_derived',
      },
    });

    expect(resDerived.tuples).toEqual([]);
    expect(resDerived.diagnostics.tuplesEmitted).toBe(0);
    expect(resDerived.diagnostics.tupleBudgetExhausted).toBe(false);
    expect(resDerived.diagnostics.explorationBudgetExhausted).toBe(true);
    expect(resDerived.diagnostics.stoppedEarly).toBe(true);
    expect(resDerived.diagnostics.explorationSteps).toBeLessThanOrEqual(
      resDerived.diagnostics.maxExplorationBudget!
    );
    expect(resDerived.diagnostics.tuplesDiscardedByConstraintsOrRedundancy).toBeGreaterThan(0);
    expect(resDerived.diagnostics).toEqual(resDerivedRev.diagnostics);

    // Explicit maxExplorationSteps also halts immediately and deterministically
    const resExplicit = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: fns,
      cardioCandidates: cr,
      targetFunctionalCount: 3,
      options: {
        cardioPolicy: 'required',
        maxFunctionalPoolSize: 24,
        maxCardioPoolSize: 4,
        maxTuples: 2400,
        maxExplorationSteps: 50,
        seed: 'required_all_collide_explicit',
      },
    });
    expect(resExplicit.tuples).toEqual([]);
    expect(resExplicit.diagnostics.maxExplorationBudget).toBe(50);
    expect(resExplicit.diagnostics.explorationSteps).toBe(50);
    expect(resExplicit.diagnostics.explorationBudgetExhausted).toBe(true);
    expect(resExplicit.diagnostics.tupleBudgetExhausted).toBe(false);
    expect(resExplicit.diagnostics.stoppedEarly).toBe(true);
  });

  // 35. M.3.2.9.3.5: Esaurimento del budget di esplorazione dopo alcune tuple valide le preserva
  it('35. preserves valid tuples already emitted when explicit maxExplorationSteps exhausts mid-search', () => {
    const fns = Array.from({ length: 12 }, (_, i) =>
      makeMockCandidate({
        variantId: `mid_fn_${String(i).padStart(2, '0')}`,
        primaryPattern: (['squat', 'hinge', 'push_horizontal', 'pull_vertical'] as const)[i % 4],
        primaryMuscleGroup: (['gambe', 'catena_posteriore', 'petto', 'dorso'] as const)[i % 4],
      })
    );
    const cr = Array.from({ length: 3 }, (_, i) =>
      makeMockCandidate({
        variantId: `mid_cr_${i}`,
        isCardio: true,
        primaryPattern: 'cyclic_cardio',
      })
    );

    const res = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: fns,
      cardioCandidates: cr,
      targetFunctionalCount: 3,
      options: {
        cardioPolicy: 'optional',
        maxTuples: 2400,
        maxExplorationSteps: 40,
        seed: 'mid_exhaust_seed',
      },
    });

    expect(res.tuples.length).toBeGreaterThan(0);
    expect(res.diagnostics.tuplesEmitted).toBe(res.tuples.length);
    expect(res.diagnostics.maxExplorationBudget).toBe(40);
    expect(res.diagnostics.explorationSteps).toBe(40);
    expect(res.diagnostics.explorationBudgetExhausted).toBe(true);
    expect(res.diagnostics.tupleBudgetExhausted).toBe(false);
    expect(res.diagnostics.stoppedEarly).toBe(true);

    // Every preserved tuple obeys hard uniqueness and canonical sorting invariants
    for (const tuple of res.tuples) {
      expect(tuple.functionals).toHaveLength(3);
      const ids = tuple.functionals.map(f => f.variantId);
      expect(ids).toEqual([...ids].sort());
      const allIds = tuple.cardio ? [...ids, tuple.cardio.variantId] : ids;
      expect(new Set(allIds).size).toBe(allIds.length);
    }
  });
});
