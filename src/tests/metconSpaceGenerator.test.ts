import { describe, expect, it } from 'vitest';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { adaptMetconCandidates, type MetconCandidate } from '../utils/metconCandidateAdapter';
import {
  METCON_EQUIPMENT_TOKENS,
  METCON_ENVIRONMENT_REQUIREMENTS,
} from '../utils/metconCatalog';
import {
  computeMaxExplorationBudget,
  generateCandidateSpace,
  generateCandidateSpaceWithDiagnostics,
  generatePrunedCandidateTuples,
  METCON_SPACE_MAX_TUPLES,
  type CandidateTuple,
} from '../utils/metconSpaceGenerator';
import type { MetconConstraintSet } from '../types/metconEngine';
import type {
  ExerciseVariant,
  MetconConfig,
  MetconExerciseMetadata,
  MetconUserInventory,
} from '../types/workout';
import {
  evaluateCandidateHardConstraints,
  evaluateMetconCandidateHardPolicy,
  filterMetconCandidatesWithDiagnostics,
  resolveHardFilterPolicyFromConstraints,
} from '../utils/metconHardFilter';
import { buildMetconConstraints } from '../utils/metconConstraintBuilder';
import { analyzeMetconContext } from '../utils/metconContextAnalyzer';
import { bridgeMetconContextAnalysis } from '../utils/metconContextBridge';
import { normalizeMetconGenerationRequest } from '../utils/metconProfiles';

const DEFAULT_TEST_INVENTORY_TOKENS: readonly string[] = [
  ...METCON_EQUIPMENT_TOKENS,
  ...METCON_ENVIRONMENT_REQUIREMENTS.map(e => `env:${e}`),
];

function makeTestConstraints(
  overrides?: Partial<MetconConstraintSet>
): MetconConstraintSet {
  const userLevel = overrides?.userLevel ?? 'intermediate';
  const excludeHighImpactPostFatigue = overrides?.excludeHighImpactPostFatigue ?? false;
  return {
    mode: 'standalone',
    contextStatus: 'ready',
    profileId: null,
    userLevel,
    excludeHighImpactPostFatigue,
    highImpactExclusionSources: excludeHighImpactPostFatigue ? ['request_flag'] : [],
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
    hardConstraints: overrides?.hardConstraints ?? [
      {
        id: 'hard_user_technical_level_cap',
        kind: 'user_technical_level_cap',
        origin: 'request',
        description: `Cap tecnico ${userLevel}.`,
        value: userLevel,
      },
      {
        id: 'hard_conditional_admission_gate',
        kind: 'conditional_admission_gate',
        origin: 'safety_policy',
        description: 'Conditional esclusi di default nei test di composizione.',
        value: false,
      },
      {
        id: 'hard_inventory_required',
        kind: 'inventory_required',
        origin: 'request',
        description: 'Inventario completo full_gym per i test di composizione.',
        value: DEFAULT_TEST_INVENTORY_TOKENS,
      },
    ],
    softPreferences: [],
    unresolvedConstraints: [],
    diagnostics: [],
    ...overrides,
  };
}

const DEFAULT_TEST_CONSTRAINTS = makeTestConstraints();

function makeMockCandidate(overrides: Partial<MetconCandidate> & { variantId: string }): MetconCandidate {
  const { variantId: id, variant, metadata, ...rest } = overrides;
  const resolvedPrescriptions = rest.prescriptions ?? [{ unit: 'ripetizioni', min: 10, max: 20 }];
  const resolvedMetadata: MetconExerciseMetadata = 'metadata' in overrides
    ? (metadata === undefined || metadata === null
        ? (metadata as any)
        : Object.assign(
            {
              jointImpact: 'low',
              lumbarLoad: 'none',
              axialLoad: 'none',
              technicalComplexity: 'intermediate',
              eligibility: 'eligible',
              loadMode: 'none',
              equipmentRequirements: [],
              environmentRequirements: [],
              laterality: 'bilateral',
              prescriptions: resolvedPrescriptions,
            },
            metadata
          ))
    : {
        jointImpact: 'low',
        lumbarLoad: 'none',
        axialLoad: 'none',
        technicalComplexity: 'intermediate',
        eligibility: 'eligible',
        loadMode: 'none',
        equipmentRequirements: [],
        environmentRequirements: [],
        laterality: 'bilateral',
        prescriptions: resolvedPrescriptions,
      };
  return {
    variantId: id,
    name: rest.name ?? `Exercise ${id}`,
    category: rest.category ?? 'fondamentale',
    equipment: rest.equipment ?? 'corpo libero',
    primaryPattern: rest.primaryPattern ?? 'squat',
    secondaryPatterns: rest.secondaryPatterns ?? [],
    primaryMuscleGroup: rest.primaryMuscleGroup ?? 'gambe',
    secondaryMuscles: rest.secondaryMuscles ?? [],
    prescriptions: resolvedPrescriptions,
    isBodyweight: rest.isBodyweight ?? true,
    isCardio: rest.isCardio ?? false,
    metadata: resolvedMetadata,
    variant: {
      id,
      name: rest.name ?? `Exercise ${id}`,
      parentPattern: 'squat',
      primaryPattern: rest.primaryPattern ?? 'squat',
      category: 'fondamentale',
      muscleGroup: 'gambe',
      equipment: 'corpo libero',
      defaultUnit: 'ripetizioni',
      progressionRule: 'linear',
      isDefaultInPdf: false,
      metconMetadata: resolvedMetadata,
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
      constraints: DEFAULT_TEST_CONSTRAINTS,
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
      constraints: DEFAULT_TEST_CONSTRAINTS,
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
      constraints: DEFAULT_TEST_CONSTRAINTS,
      options: { cardioPolicy: 'prohibited' },
    });
    const tuplesB = generateCandidateSpace({
      functionalCandidates: poolB,
      cardioCandidates: [],
      targetFunctionalCount: 2,
      constraints: DEFAULT_TEST_CONSTRAINTS,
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
      constraints: DEFAULT_TEST_CONSTRAINTS,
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
      constraints: DEFAULT_TEST_CONSTRAINTS,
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

    const mockConstraints = makeTestConstraints({
      userLevel: 'intermediate',
      excludeHighImpactPostFatigue: true,
    });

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
      constraints: DEFAULT_TEST_CONSTRAINTS,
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
      constraints: DEFAULT_TEST_CONSTRAINTS,
      options: { cardioPolicy: 'required' },
    });
    expect(req.every(t => t.cardio !== undefined)).toBe(true);

    // Prohibited
    const proh = generateCandidateSpace({
      functionalCandidates: fnPool,
      cardioCandidates: crPool,
      targetFunctionalCount: 2,
      constraints: DEFAULT_TEST_CONSTRAINTS,
      options: { cardioPolicy: 'prohibited' },
    });
    expect(proh.every(t => t.cardio === undefined)).toBe(true);

    // Optional: produces both tuples with cardio and tuples without cardio
    const opt = generateCandidateSpace({
      functionalCandidates: fnPool,
      cardioCandidates: crPool,
      targetFunctionalCount: 2,
      constraints: DEFAULT_TEST_CONSTRAINTS,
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
      constraints: DEFAULT_TEST_CONSTRAINTS,
      options: { cardioPolicy: 'prefer_if_available' },
    });
    expect(prefWith.some(t => t.cardio !== undefined)).toBe(true);
    expect(prefWith.some(t => t.cardio === undefined)).toBe(true);

    const prefWithout = generateCandidateSpace({
      functionalCandidates: fnPool,
      cardioCandidates: [],
      targetFunctionalCount: 2,
      constraints: DEFAULT_TEST_CONSTRAINTS,
      options: { cardioPolicy: 'prefer_if_available' },
    });
    expect(prefWithout.every(t => t.cardio === undefined)).toBe(true);
  });

  // 9. Determinismo tra chiamate ripetute
  it('9. produces 100% identical output on repeated calls', () => {
    const run1 = generatePrunedCandidateTuples(sampleFunctionals, sampleCardio, 3, DEFAULT_TEST_CONSTRAINTS);
    const run2 = generatePrunedCandidateTuples(sampleFunctionals, sampleCardio, 3, DEFAULT_TEST_CONSTRAINTS);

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
      constraints: DEFAULT_TEST_CONSTRAINTS,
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
      constraints: DEFAULT_TEST_CONSTRAINTS,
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
      constraints: DEFAULT_TEST_CONSTRAINTS,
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
      constraints: DEFAULT_TEST_CONSTRAINTS,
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
      constraints: DEFAULT_TEST_CONSTRAINTS,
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
      constraints: DEFAULT_TEST_CONSTRAINTS,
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
      constraints: DEFAULT_TEST_CONSTRAINTS,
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
      constraints: DEFAULT_TEST_CONSTRAINTS,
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
      constraints: DEFAULT_TEST_CONSTRAINTS,
      options: { cardioPolicy: 'prohibited' },
    });

    const tuplesReverse = generateCandidateSpace({
      functionalCandidates: [copyB, copyA, other],
      cardioCandidates: [],
      targetFunctionalCount: 1,
      constraints: DEFAULT_TEST_CONSTRAINTS,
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
      constraints: DEFAULT_TEST_CONSTRAINTS,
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
      constraints: DEFAULT_TEST_CONSTRAINTS,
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
      constraints: DEFAULT_TEST_CONSTRAINTS,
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
      constraints: DEFAULT_TEST_CONSTRAINTS,
      options: { cardioPolicy: 'prohibited' },
    });
    expect(tuplesMissingVsVal.length).toBe(1);
    expect(tuplesMissingVsVal[0].functionals.map(f => f.variantId)).toEqual(['cand_ok']);

    const tuplesDiffVal = generateCandidateSpace({
      functionalCandidates: [c2, c3, normal],
      cardioCandidates: [],
      targetFunctionalCount: 1,
      constraints: DEFAULT_TEST_CONSTRAINTS,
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
      constraints: DEFAULT_TEST_CONSTRAINTS,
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
          variant: { ...base.variant, primaryPattern: 'hinge' },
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
        constraints: DEFAULT_TEST_CONSTRAINTS,
        options: { cardioPolicy: 'prohibited' },
      });
      const tuplesReverse = generateCandidateSpace({
        functionalCandidates: [b, a, normal],
        cardioCandidates: [],
        targetFunctionalCount: 1,
        constraints: DEFAULT_TEST_CONSTRAINTS,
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
      metadata: cloneOmittingKey(base.metadata, 'eligibilityRestrictions'),
    });
    const cExplicitUndefined = makeMockCandidate({
      variantId: 'cand_state',
      metadata: { ...base.metadata, eligibilityRestrictions: undefined },
    });
    const cNull = makeMockCandidate({
      variantId: 'cand_state',
      metadata: withRuntimeProperty(base.metadata, 'eligibilityRestrictions', null),
    });
    const cEmptyArray = makeMockCandidate({
      variantId: 'cand_state',
      metadata: { ...base.metadata, eligibilityRestrictions: [] },
    });
    const cPopulated = makeMockCandidate({
      variantId: 'cand_state',
      metadata: { ...base.metadata, eligibilityRestrictions: ['high_impact_excluded_post_fatigue'] },
    });

    // Verify preconditions: cAbsent omits the key while cExplicitUndefined defines it with undefined
    expect(
      Object.prototype.hasOwnProperty.call(cAbsent.metadata, 'eligibilityRestrictions')
    ).toBe(false);
    expect(
      Object.prototype.hasOwnProperty.call(cExplicitUndefined.metadata, 'eligibilityRestrictions')
    ).toBe(true);
    expect(cExplicitUndefined.metadata.eligibilityRestrictions).toBeUndefined();
    expect(cAbsent).not.toStrictEqual(cExplicitUndefined);

    // Absent vs explicit undefined are semantically equivalent ("unspecified")
    const equivTuplesForward = generateCandidateSpace({
      functionalCandidates: [cAbsent, cExplicitUndefined],
      cardioCandidates: [],
      targetFunctionalCount: 1,
      constraints: DEFAULT_TEST_CONSTRAINTS,
      options: { cardioPolicy: 'prohibited' },
    });
    const equivTuplesReverse = generateCandidateSpace({
      functionalCandidates: [cExplicitUndefined, cAbsent],
      cardioCandidates: [],
      targetFunctionalCount: 1,
      constraints: DEFAULT_TEST_CONSTRAINTS,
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
      Object.prototype.hasOwnProperty.call(repFwd.metadata, 'eligibilityRestrictions')
    ).toBe(
      Object.prototype.hasOwnProperty.call(repRev.metadata, 'eligibilityRestrictions')
    );
    expect(repFwd.metadata.eligibilityRestrictions).toBeUndefined();
    expect(repRev.metadata.eligibilityRestrictions).toBeUndefined();

    // Every pair across {absent/undefined, null, [], ['high_impact_excluded_post_fatigue']} must conflict and exclude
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
        constraints: DEFAULT_TEST_CONSTRAINTS,
        options: { cardioPolicy: 'prohibited' },
      });
      const resRev = generateCandidateSpace({
        functionalCandidates: [b, a, normal],
        cardioCandidates: [],
        targetFunctionalCount: 1,
        constraints: DEFAULT_TEST_CONSTRAINTS,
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
        constraints: DEFAULT_TEST_CONSTRAINTS,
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
      constraints: DEFAULT_TEST_CONSTRAINTS,
      options: { cardioPolicy: 'prohibited' },
    });
    const eqRev = generateCandidateSpace({
      functionalCandidates: [cOrAnd2, cOrAnd1],
      cardioCandidates: [],
      targetFunctionalCount: 1,
      constraints: DEFAULT_TEST_CONSTRAINTS,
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
      constraints: DEFAULT_TEST_CONSTRAINTS,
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
        metconMetadata: {
          prescriptions: [
            { max: 60, min: 30, unit: 'secondi' },
            { max: 20, min: 10, unit: 'ripetizioni' },
          ],
          environmentRequirements: [],
          equipmentRequirements: [],
          loadMode: 'none',
          eligibility: c1.metadata.eligibility,
          technicalComplexity: c1.metadata.technicalComplexity,
          axialLoad: c1.metadata.axialLoad,
          lumbarLoad: c1.metadata.lumbarLoad,
          jointImpact: c1.metadata.jointImpact,
          laterality: 'bilateral',
        },
        isDefaultInPdf: c1.variant.isDefaultInPdf,
        progressionRule: c1.variant.progressionRule,
        defaultUnit: c1.variant.defaultUnit,
        equipment: c1.variant.equipment,
        muscleGroup: c1.variant.muscleGroup,
        category: c1.variant.category,
        primaryPattern: c1.variant.primaryPattern,
        parentPattern: c1.variant.parentPattern,
        name: c1.variant.name,
        id: c1.variant.id,
      },
      metadata: {
        prescriptions: [
          { max: 60, min: 30, unit: 'secondi' },
          { max: 20, min: 10, unit: 'ripetizioni' },
        ],
        environmentRequirements: [],
        equipmentRequirements: [],
        loadMode: 'none',
        eligibility: c1.metadata.eligibility,
        technicalComplexity: c1.metadata.technicalComplexity,
        axialLoad: c1.metadata.axialLoad,
        lumbarLoad: c1.metadata.lumbarLoad,
        jointImpact: c1.metadata.jointImpact,
        laterality: 'bilateral',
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
      constraints: DEFAULT_TEST_CONSTRAINTS,
      options: { cardioPolicy: 'prohibited' },
    });
    const resReverse = generateCandidateSpace({
      functionalCandidates: [c2, c1],
      cardioCandidates: [],
      targetFunctionalCount: 1,
      constraints: DEFAULT_TEST_CONSTRAINTS,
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
        loadMode: 'none',
        equipmentRequirements: [],
        environmentRequirements: [],
        laterality: 'bilateral',
        prescriptions: [{ unit: 'ripetizioni', min: 10, max: 20 }],
      },
      variant: {
        id: 'cand_keys',
        name: 'Squat',
        parentPattern: 'squat',
        primaryPattern: 'squat',
        category: 'fondamentale',
        muscleGroup: 'gambe',
        equipment: 'corpo libero',
        defaultUnit: 'ripetizioni',
        progressionRule: 'linear',
        isDefaultInPdf: false,
        metconMetadata: {
          jointImpact: 'low',
          lumbarLoad: 'none',
          axialLoad: 'none',
          technicalComplexity: 'beginner',
          eligibility: 'eligible',
          loadMode: 'none',
          equipmentRequirements: [],
          environmentRequirements: [],
          laterality: 'bilateral',
          prescriptions: [{ unit: 'ripetizioni', min: 10, max: 20 }],
        },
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
        prescriptions: [{ max: 20, min: 10, unit: 'ripetizioni' }],
        laterality: 'bilateral',
        environmentRequirements: [],
        equipmentRequirements: [],
        loadMode: 'none',
        eligibility: 'eligible',
        technicalComplexity: 'beginner',
        axialLoad: 'none',
        lumbarLoad: 'none',
        jointImpact: 'low',
      },
      variant: {
        metconMetadata: {
          prescriptions: [{ max: 20, min: 10, unit: 'ripetizioni' }],
          laterality: 'bilateral',
          environmentRequirements: [],
          equipmentRequirements: [],
          loadMode: 'none',
          eligibility: 'eligible',
          technicalComplexity: 'beginner',
          axialLoad: 'none',
          lumbarLoad: 'none',
          jointImpact: 'low',
        },
        isDefaultInPdf: false,
        progressionRule: 'linear',
        defaultUnit: 'ripetizioni',
        equipment: 'corpo libero',
        muscleGroup: 'gambe',
        category: 'fondamentale',
        primaryPattern: 'squat',
        parentPattern: 'squat',
        name: 'Squat',
        id: 'cand_keys',
      },
    };

    const fwd = generateCandidateSpace({
      functionalCandidates: [cKeyOrderA, cKeyOrderB],
      cardioCandidates: [],
      targetFunctionalCount: 1,
      constraints: DEFAULT_TEST_CONSTRAINTS,
      options: { cardioPolicy: 'prohibited' },
    });
    const rev = generateCandidateSpace({
      functionalCandidates: [cKeyOrderB, cKeyOrderA],
      cardioCandidates: [],
      targetFunctionalCount: 1,
      constraints: DEFAULT_TEST_CONSTRAINTS,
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
      constraints: DEFAULT_TEST_CONSTRAINTS,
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
      constraints: DEFAULT_TEST_CONSTRAINTS,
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
      constraints: DEFAULT_TEST_CONSTRAINTS,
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
      constraints: DEFAULT_TEST_CONSTRAINTS,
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
      constraints: DEFAULT_TEST_CONSTRAINTS,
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
      constraints: DEFAULT_TEST_CONSTRAINTS,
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
      constraints: DEFAULT_TEST_CONSTRAINTS,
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
      constraints: DEFAULT_TEST_CONSTRAINTS,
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
      constraints: DEFAULT_TEST_CONSTRAINTS,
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

describe('M.4.3.4-B1B — Hard Filter Policy Unification & Direct-Caller Integrity', () => {
  const FULL_GYM_INVENTORY: MetconUserInventory = {
    availabilityState: 'specified',
    availableEquipment: [...METCON_EQUIPMENT_TOKENS],
    availableEnvironment: [...METCON_ENVIRONMENT_REQUIREMENTS],
    presetId: 'full_gym',
    isCustomized: false,
    updatedAt: 1000,
  };

  const EMPTY_INVENTORY: MetconUserInventory = {
    availabilityState: 'specified',
    availableEquipment: [],
    availableEnvironment: [],
    presetId: 'custom',
    isCustomized: true,
    updatedAt: 1000,
  };

  const allPools = adaptMetconCandidates(INITIAL_EXERCISE_VARIANTS, { allowConditional: true });
  const allCandidates: MetconCandidate[] = [
    ...allPools.functionalCandidates,
    ...allPools.cardioCandidates,
  ];

  // Anchor functional candidate used strictly when probing cardio candidates
  // through generateCandidateSpaceWithDiagnostics (which requires targetFunctionalCount >= 1).
  const PROBE_ANCHOR_FUNCTIONAL: MetconCandidate = makeMockCandidate({
    variantId: '__probe_anchor__',
    primaryPattern: 'squat',
    primaryMuscleGroup: 'gambe',
    metadata: {
      jointImpact: 'low',
      lumbarLoad: 'none',
      axialLoad: 'none',
      technicalComplexity: 'beginner',
      eligibility: 'eligible',
      loadMode: 'none',
      equipmentRequirements: [],
      environmentRequirements: [],
      redundancyGroup: '__probe_anchor_rg__',
      prescriptions: [{ unit: 'ripetizioni', min: 10, max: 20 }],
    },
  });

  function getAdmittedIdsViaSpaceGenerator(
    candidates: readonly MetconCandidate[],
    constraints: MetconConstraintSet | undefined,
    extraExcludedRedundancyGroups?: readonly string[]
  ): Set<string> {
    const policy = resolveHardFilterPolicyFromConstraints(
      constraints,
      extraExcludedRedundancyGroups
    );
    const admitted = new Set<string>();
    for (const c of candidates) {
      if (evaluateMetconCandidateHardPolicy(c, policy).admitted) {
        admitted.add(c.variantId);
      }
    }
    // Prove direct generateCandidateSpaceWithDiagnostics enforces the exact same gate
    // by passing 1-slot probes into the space generator for every candidate.
    for (const c of candidates) {
      const probe = c.isCardio
        ? generateCandidateSpaceWithDiagnostics({
            functionalCandidates: [PROBE_ANCHOR_FUNCTIONAL],
            cardioCandidates: [c],
            targetFunctionalCount: 1,
            constraints,
            options: {
              cardioPolicy: 'required',
              excludedRedundancyGroups: extraExcludedRedundancyGroups,
            },
          })
        : generateCandidateSpaceWithDiagnostics({
            functionalCandidates: [c],
            cardioCandidates: [],
            targetFunctionalCount: 1,
            constraints,
            options: {
              cardioPolicy: 'prohibited',
              excludedRedundancyGroups: extraExcludedRedundancyGroups,
            },
          });
      const emitted = probe.tuples.length > 0;
      expect(emitted, `probe mismatch for ${c.variantId}`).toBe(admitted.has(c.variantId));
    }
    return admitted;
  }

  function buildFullConstraints(params: {
    format: MetconConfig['type'];
    allowConditional: boolean;
    userLevel: 'beginner' | 'intermediate' | 'advanced';
    inventory?: MetconUserInventory;
    bodyweightOnly?: boolean;
    excludeHighImpactPostFatigue?: boolean;
    declaredLimitations?: string[];
  }): MetconConstraintSet {
    const inventory = params.inventory ?? FULL_GYM_INVENTORY;
    const analysis = analyzeMetconContext({
      mode: 'standalone',
      context: {
        declaredLimitations: params.declaredLimitations,
      },
    });
    const bridged = bridgeMetconContextAnalysis({
      requestedMode: 'standalone',
      contextAnalysis: analysis,
    });
    const reqRes = normalizeMetconGenerationRequest({
      mode: 'standalone',
      preferredFormat: params.format,
      allowConditional: params.allowConditional,
      userLevel: params.userLevel,
      inventory,
      bodyweightOnly: params.bodyweightOnly ?? false,
      excludeHighImpactPostFatigue: params.excludeHighImpactPostFatigue ?? false,
    });
    if (!reqRes.ok) {
      throw new Error(`Invalid test request: ${JSON.stringify(reqRes.diagnostics)}`);
    }
    return buildMetconConstraints({ request: reqRes.value, context: bridged });
  }

  // 6.1 Parity HF vs SG (including tampered candidate wrappers)
  it('6.1 enforces strict parity between Hard Filter and Space Generator, rejecting tampered wrappers', () => {
    const baseVariant: ExerciseVariant = {
      id: 'parity_clean',
      name: 'Parity Clean',
      parentPattern: 'squat',
      primaryPattern: 'squat',
      category: 'fondamentale',
      muscleGroup: 'gambe',
      equipment: 'corpo libero',
      defaultUnit: 'ripetizioni',
      progressionRule: 'linear',
      isDefaultInPdf: false,
      metconMetadata: {
        jointImpact: 'low',
        lumbarLoad: 'none',
        axialLoad: 'none',
        technicalComplexity: 'beginner',
        eligibility: 'eligible',
        loadMode: 'none',
        equipmentRequirements: [],
        environmentRequirements: [],
        laterality: 'bilateral',
        prescriptions: [{ unit: 'ripetizioni', min: 10, max: 20 }],
      },
    };

    const cleanCandidate = adaptMetconCandidates([baseVariant]).functionalCandidates[0];
    const constraints = buildFullConstraints({
      format: 'amrap',
      allowConditional: true,
      userLevel: 'advanced',
    });

    const hfClean = evaluateCandidateHardConstraints(baseVariant, {
      inventory: FULL_GYM_INVENTORY,
      format: 'amrap',
      allowConditional: true,
      userLevel: 'advanced',
    });
    expect(hfClean.admitted).toBe(true);

    const sgClean = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: [cleanCandidate],
      cardioCandidates: [],
      targetFunctionalCount: 1,
      constraints,
      options: { cardioPolicy: 'prohibited' },
    });
    expect(sgClean.tuples).toHaveLength(1);

    // Tamper 1: candidate.metadata hides a restriction present on candidate.variant
    const restrictedVariant: ExerciseVariant = {
      ...baseVariant,
      id: 'parity_tampered_meta',
      metconMetadata: {
        ...baseVariant.metconMetadata!,
        eligibilityRestrictions: ['heavy_barbell_cycling'],
      },
    };
    const tamperedHideInMeta: MetconCandidate = {
      ...cleanCandidate,
      variantId: 'parity_tampered_meta',
      variant: restrictedVariant,
      metadata: { ...cleanCandidate.metadata, eligibilityRestrictions: [] },
    };
    const sgTampered1 = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: [tamperedHideInMeta],
      cardioCandidates: [],
      targetFunctionalCount: 1,
      constraints,
      options: { cardioPolicy: 'prohibited' },
    });
    expect(sgTampered1.tuples).toHaveLength(0);

    // Tamper 2: candidate.variant looks clean, candidate.metadata carries a restriction
    const tamperedInCandidateMeta: MetconCandidate = {
      ...cleanCandidate,
      variantId: 'parity_tampered_var',
      variant: { ...baseVariant, id: 'parity_tampered_var' },
      metadata: {
        ...cleanCandidate.metadata,
        eligibilityRestrictions: ['low_fatigue_context'],
      },
    };
    const sgTampered2 = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: [tamperedInCandidateMeta],
      cardioCandidates: [],
      targetFunctionalCount: 1,
      constraints,
      options: { cardioPolicy: 'prohibited' },
    });
    expect(sgTampered2.tuples).toHaveLength(0);
  });

  // 6.2 Security blocks (heavy_barbell_cycling & low_fatigue_context)
  it('6.2 unconditionally blocks heavy_barbell_cycling and low_fatigue_context even with allowConditional=true and advanced level', () => {
    const heavyIds = ['front_squat', 'clean_and_jerk_bilanciere', 'snatch_bilanciere', 'overhead_squat'];
    const lowFatigueIds = ['stacco_terra_bilanciere', 'handstand_pushup', 'muscle_up', 'stacco_manubri'];
    const targetIds = [...heavyIds, ...lowFatigueIds];

    const constraints = buildFullConstraints({
      format: 'amrap',
      allowConditional: true,
      userLevel: 'advanced',
    });

    for (const id of targetIds) {
      const variant = INITIAL_EXERCISE_VARIANTS.find(v => v.id === id);
      expect(variant).toBeDefined();

      const hf = evaluateCandidateHardConstraints(variant!, {
        inventory: FULL_GYM_INVENTORY,
        format: 'amrap',
        allowConditional: true,
        userLevel: 'advanced',
        excludeHighImpactPostFatigue: false,
      });
      expect(hf.admitted).toBe(false);

      const cand = allCandidates.find(c => c.variantId === id)!;
      const sgWithConstraints = generateCandidateSpaceWithDiagnostics({
        functionalCandidates: [cand],
        cardioCandidates: [],
        targetFunctionalCount: 1,
        constraints,
        options: { cardioPolicy: 'prohibited' },
      });
      expect(sgWithConstraints.tuples).toHaveLength(0);

      // Direct call with constraints omitted (must remain fail-closed)
      const sgNoConstraints = generateCandidateSpaceWithDiagnostics({
        functionalCandidates: [cand],
        cardioCandidates: [],
        targetFunctionalCount: 1,
        options: { cardioPolicy: 'prohibited' },
      });
      expect(sgNoConstraints.tuples).toHaveLength(0);
    }

    const kbSnatch = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'kb_snatch')!;
    expect(
      evaluateCandidateHardConstraints(kbSnatch, {
        inventory: FULL_GYM_INVENTORY,
        format: 'amrap',
        allowConditional: true,
        userLevel: 'advanced',
      }).reasons
    ).not.toContain('heavy_barbell_cycling_unverifiable');
  });

  // 6.3 Conditional admission gate & incomplete metadata
  it('6.3 enforces conditional_admission_gate fail-closed semantics and rejects incomplete/invalid metadata', () => {
    // floor_press_manubri is conditional, allowed in amrap/emom, requires intermediate
    const conditionalCand = allCandidates.find(c => c.variantId === 'floor_press_manubri')!;
    expect(conditionalCand).toBeDefined();

    // allowConditional = false -> excluded
    const cFalse = buildFullConstraints({
      format: 'amrap',
      allowConditional: false,
      userLevel: 'advanced',
    });
    expect(
      generateCandidateSpaceWithDiagnostics({
        functionalCandidates: [conditionalCand],
        cardioCandidates: [],
        targetFunctionalCount: 1,
        constraints: cFalse,
        options: { cardioPolicy: 'prohibited' },
      }).tuples
    ).toHaveLength(0);

    // allowConditional = true -> admitted
    const cTrue = buildFullConstraints({
      format: 'amrap',
      allowConditional: true,
      userLevel: 'advanced',
    });
    expect(
      generateCandidateSpaceWithDiagnostics({
        functionalCandidates: [conditionalCand],
        cardioCandidates: [],
        targetFunctionalCount: 1,
        constraints: cTrue,
        options: { cardioPolicy: 'prohibited' },
      }).tuples
    ).toHaveLength(1);

    // Missing conditional_admission_gate -> fail-closed (excluded)
    const cMissingGate: MetconConstraintSet = {
      ...cTrue,
      hardConstraints: cTrue.hardConstraints.filter(
        hc => hc.kind !== 'conditional_admission_gate'
      ),
    };
    expect(
      generateCandidateSpaceWithDiagnostics({
        functionalCandidates: [conditionalCand],
        cardioCandidates: [],
        targetFunctionalCount: 1,
        constraints: cMissingGate,
        options: { cardioPolicy: 'prohibited' },
      }).tuples
    ).toHaveLength(0);

    // Invalid gate value (non-boolean) -> fail-closed (even for eligible candidates)
    const eligibleCand = makeMockCandidate({ variantId: 'eligible_gate_check' });
    const cInvalidGate: MetconConstraintSet = {
      ...cTrue,
      hardConstraints: cTrue.hardConstraints.map(hc =>
        hc.kind === 'conditional_admission_gate' ? { ...hc, value: 'yes' } : hc
      ),
    };
    const policyInvalidGate = resolveHardFilterPolicyFromConstraints(cInvalidGate);
    expect(policyInvalidGate.hasInvalidConditionalGate).toBe(true);
    expect(policyInvalidGate.allowConditional).toBe(false);
    expect(
      generateCandidateSpaceWithDiagnostics({
        functionalCandidates: [conditionalCand, eligibleCand],
        cardioCandidates: [],
        targetFunctionalCount: 1,
        constraints: cInvalidGate,
        options: { cardioPolicy: 'prohibited' },
      }).tuples
    ).toHaveLength(0);

    // Duplicate conflicting gates -> fail-closed
    const cDupGate: MetconConstraintSet = {
      ...cTrue,
      hardConstraints: [
        ...cTrue.hardConstraints,
        {
          id: 'dup_gate',
          kind: 'conditional_admission_gate',
          origin: 'safety_policy',
          description: 'Duplicate gate',
          value: false,
        },
      ],
    };
    expect(resolveHardFilterPolicyFromConstraints(cDupGate).hasInvalidConditionalGate).toBe(true);
    expect(
      generateCandidateSpaceWithDiagnostics({
        functionalCandidates: [conditionalCand],
        cardioCandidates: [],
        targetFunctionalCount: 1,
        constraints: cDupGate,
        options: { cardioPolicy: 'prohibited' },
      }).tuples
    ).toHaveLength(0);

    // Incomplete metadata / unrecognized restriction token -> fail-closed
    const baseMeta = eligibleCand.metadata;
    const missingTech = makeMockCandidate({
      variantId: 'missing_tech',
      metadata: { ...baseMeta, technicalComplexity: undefined as unknown as 'beginner' },
    });
    const missingLoadMode = makeMockCandidate({
      variantId: 'missing_load_mode',
      metadata: { ...baseMeta, loadMode: undefined as unknown as 'none' },
    });
    const missingVarMeta = makeMockCandidate({
      variantId: 'missing_var_meta',
      variant: {
        ...eligibleCand.variant,
        id: 'missing_var_meta',
        metconMetadata: undefined,
      },
    });
    const unknownRestriction = makeMockCandidate({
      variantId: 'unknown_restriction',
      metadata: {
        ...baseMeta,
        eligibilityRestrictions: ['totally_unknown_restriction' as any],
      },
    });

    for (const bad of [missingTech, missingLoadMode, missingVarMeta, unknownRestriction]) {
      const ev = evaluateMetconCandidateHardPolicy(
        bad,
        resolveHardFilterPolicyFromConstraints(cTrue)
      );
      expect(ev.admitted).toBe(false);
      expect(
        generateCandidateSpaceWithDiagnostics({
          functionalCandidates: [bad],
          cardioCandidates: [],
          targetFunctionalCount: 1,
          constraints: cTrue,
          options: { cardioPolicy: 'prohibited' },
        }).tuples
      ).toHaveLength(0);
    }
  });

  // 6.4 Bodyweight strictly loadMode === 'none'
  it('6.4 evaluates bodyweightOnly strictly via loadMode === none without banning supported zero-load movements', () => {
    const bwFullGym = buildFullConstraints({
      format: 'amrap',
      allowConditional: true,
      userLevel: 'advanced',
      inventory: FULL_GYM_INVENTORY,
      bodyweightOnly: true,
    });
    const bwEmpty = buildFullConstraints({
      format: 'amrap',
      allowConditional: true,
      userLevel: 'advanced',
      inventory: EMPTY_INVENTORY,
      bodyweightOnly: true,
    });

    // Zero-load + no equipment (air_squat) -> admitted in both full_gym and empty
    const airSquat = allCandidates.find(c => c.variantId === 'air_squat')!;
    expect(airSquat.metadata.loadMode).toBe('none');
    expect(
      evaluateMetconCandidateHardPolicy(airSquat, resolveHardFilterPolicyFromConstraints(bwFullGym))
        .admitted
    ).toBe(true);
    expect(
      evaluateMetconCandidateHardPolicy(airSquat, resolveHardFilterPolicyFromConstraints(bwEmpty))
        .admitted
    ).toBe(true);

    // Zero-load requiring equipment (toes_to_bar) or environment (push_up_piedi_rialzati)
    const toesToBar = allCandidates.find(c => c.variantId === 'toes_to_bar')!;
    const elevatedPushUp = allCandidates.find(c => c.variantId === 'push_up_piedi_rialzati')!;
    expect(toesToBar.metadata.loadMode).toBe('none');
    expect(elevatedPushUp.metadata.loadMode).toBe('none');

    // Admitted when inventory satisfies equipment/environment
    expect(
      evaluateMetconCandidateHardPolicy(toesToBar, resolveHardFilterPolicyFromConstraints(bwFullGym))
        .admitted
    ).toBe(true);
    expect(
      evaluateMetconCandidateHardPolicy(
        elevatedPushUp,
        resolveHardFilterPolicyFromConstraints(bwFullGym)
      ).admitted
    ).toBe(true);

    // Excluded when equipment/environment is absent
    expect(
      evaluateMetconCandidateHardPolicy(toesToBar, resolveHardFilterPolicyFromConstraints(bwEmpty))
        .admitted
    ).toBe(false);
    expect(
      evaluateMetconCandidateHardPolicy(
        elevatedPushUp,
        resolveHardFilterPolicyFromConstraints(bwEmpty)
      ).admitted
    ).toBe(false);

    // Loaded movement (loadMode: 'required') -> excluded under bodyweightOnly even in full_gym
    const kbSwing = allCandidates.find(c => c.variantId === 'kb_swing')!;
    expect(kbSwing.metadata.loadMode).toBe('required');
    const loadedRes = evaluateMetconCandidateHardPolicy(
      kbSwing,
      resolveHardFilterPolicyFromConstraints(bwFullGym)
    );
    expect(loadedRes.admitted).toBe(false);
    expect(loadedRes.reasons).toContain('bodyweight_filter_mismatch');

    // Full catalog bodyweightOnly parity with B1A baseline (full_gym, allowConditional=true, advanced)
    const bwCounts: Record<string, number> = {};
    for (const format of ['amrap', 'for_time', 'emom'] as const) {
      const c = buildFullConstraints({
        format,
        allowConditional: true,
        userLevel: 'advanced',
        inventory: FULL_GYM_INVENTORY,
        bodyweightOnly: true,
      });
      const hf = filterMetconCandidatesWithDiagnostics(INITIAL_EXERCISE_VARIANTS, {
        inventory: FULL_GYM_INVENTORY,
        format,
        allowConditional: true,
        userLevel: 'advanced',
        bodyweightOnly: true,
      });
      const sgAdmitted = getAdmittedIdsViaSpaceGenerator(allCandidates, c);
      expect(Array.from(sgAdmitted).sort()).toEqual(
        hf.admittedVariants.map(v => v.id).sort()
      );
      bwCounts[format] = sgAdmitted.size;
    }
    expect(bwCounts).toEqual({
      amrap: 26,
      for_time: 26,
      emom: 27,
    });
  });

  // 6.5 declared_limitation semantics
  it('6.5 keeps generic declared_limitation tokens informative while explicit high-impact tokens still exclude', () => {
    const highImpactCand = allCandidates.find(c => c.variantId === 'box_jump')!;
    expect(highImpactCand.metadata.eligibilityRestrictions).toContain(
      'high_impact_excluded_post_fatigue'
    );

    const genericLimitationConstraints = buildFullConstraints({
      format: 'amrap',
      allowConditional: true,
      userLevel: 'advanced',
      declaredLimitations: ['custom_shoulder_note', 'avoid_boring_moves'],
    });
    const genericContext = analyzeMetconContext({
      mode: 'standalone',
      context: {
        inventory: FULL_GYM_INVENTORY,
        declaredLimitations: ['custom_shoulder_note', 'avoid_boring_moves'],
      },
    });
    expect(
      evaluateCandidateHardConstraints(highImpactCand.variant, {
        inventory: FULL_GYM_INVENTORY,
        contextAnalysis: genericContext,
        format: 'amrap',
        allowConditional: true,
        userLevel: 'advanced',
      }).admitted
    ).toBe(true);
    expect(
      evaluateMetconCandidateHardPolicy(
        highImpactCand,
        resolveHardFilterPolicyFromConstraints(genericLimitationConstraints)
      ).admitted
    ).toBe(true);

    // Explicit high-impact limitation token -> still excluded in both HF and SG
    const explicitHighImpactConstraints = buildFullConstraints({
      format: 'amrap',
      allowConditional: true,
      userLevel: 'advanced',
      declaredLimitations: ['no_high_impact'],
    });
    const explicitContext = analyzeMetconContext({
      mode: 'standalone',
      context: {
        inventory: FULL_GYM_INVENTORY,
        declaredLimitations: ['no_high_impact'],
      },
    });
    const hfHigh = evaluateCandidateHardConstraints(highImpactCand.variant, {
      inventory: FULL_GYM_INVENTORY,
      contextAnalysis: explicitContext,
      format: 'amrap',
      allowConditional: true,
      userLevel: 'advanced',
    });
    expect(hfHigh.admitted).toBe(false);
    expect(hfHigh.reasons).toContain('explicit_context_restriction');
    const sgHigh = evaluateMetconCandidateHardPolicy(
      highImpactCand,
      resolveHardFilterPolicyFromConstraints(explicitHighImpactConstraints)
    );
    expect(sgHigh.admitted).toBe(false);
    expect(sgHigh.reasons).toContain('explicit_context_restriction');
  });

  // 6.6 Inventory, policy validation, and redundancyGroup normalization
  it('6.6 fails closed on invalid/missing/duplicate inventory and invalid policy fields while normalizing redundancyGroup', () => {
    const template = makeMockCandidate({ variantId: 'inv_clean' });
    const clean = makeMockCandidate({
      variantId: 'inv_clean',
      metadata: { ...template.metadata, redundancyGroup: ' Push_Grp ' },
    });

    const base = makeTestConstraints();

    // Invalid equipment token
    const badEq = makeTestConstraints({
      hardConstraints: base.hardConstraints.map(hc =>
        hc.kind === 'inventory_required' ? { ...hc, value: ['magic_wand'] } : hc
      ),
    });
    const badEqPolicy = resolveHardFilterPolicyFromConstraints(badEq);
    expect(badEqPolicy.inventoryResolution.status).toBe('invalid');
    expect(evaluateMetconCandidateHardPolicy(clean, badEqPolicy).admitted).toBe(false);

    // Invalid env: token
    const badEnv = makeTestConstraints({
      hardConstraints: base.hardConstraints.map(hc =>
        hc.kind === 'inventory_required' ? { ...hc, value: ['env:moon_gravity'] } : hc
      ),
    });
    expect(resolveHardFilterPolicyFromConstraints(badEnv).inventoryResolution.status).toBe(
      'invalid'
    );
    expect(
      evaluateMetconCandidateHardPolicy(clean, resolveHardFilterPolicyFromConstraints(badEnv))
        .admitted
    ).toBe(false);

    // Non-string token
    const nonStr = makeTestConstraints({
      hardConstraints: base.hardConstraints.map(hc =>
        hc.kind === 'inventory_required' ? { ...hc, value: [123 as any] } : hc
      ),
    });
    expect(resolveHardFilterPolicyFromConstraints(nonStr).inventoryResolution.status).toBe(
      'invalid'
    );

    // Missing inventory_required / constraints undefined
    const noInv = makeTestConstraints({
      hardConstraints: base.hardConstraints.filter(hc => hc.kind !== 'inventory_required'),
    });
    expect(resolveHardFilterPolicyFromConstraints(noInv).inventoryResolution.status).toBe(
      'unspecified'
    );
    expect(
      evaluateMetconCandidateHardPolicy(clean, resolveHardFilterPolicyFromConstraints(noInv))
        .admitted
    ).toBe(false);
    expect(
      resolveHardFilterPolicyFromConstraints(undefined).inventoryResolution.status
    ).toBe('unspecified');

    // Duplicate inventory_required
    const dupInv = makeTestConstraints({
      hardConstraints: [
        ...base.hardConstraints,
        {
          id: 'dup_inv',
          kind: 'inventory_required',
          origin: 'request',
          description: 'Duplicate inventory',
          value: DEFAULT_TEST_INVENTORY_TOKENS,
        },
      ],
    });
    expect(resolveHardFilterPolicyFromConstraints(dupInv).inventoryResolution.status).toBe(
      'invalid'
    );

    // Missing equipmentRequirements on candidate metadata
    const missingEqReq = makeMockCandidate({
      variantId: 'missing_eq_req',
      metadata: { ...template.metadata, equipmentRequirements: undefined as any },
    });
    expect(
      evaluateMetconCandidateHardPolicy(
        missingEqReq,
        resolveHardFilterPolicyFromConstraints(base)
      ).admitted
    ).toBe(false);

    // Invalid user_technical_level_cap, conflicting allowed_format, non-boolean bodyweight_only
    const badLevel = makeTestConstraints({
      hardConstraints: [
        ...base.hardConstraints,
        {
          id: 'bad_lvl',
          kind: 'user_technical_level_cap',
          origin: 'request',
          description: 'Invalid level',
          value: 'wizard',
        },
      ],
    });
    expect(resolveHardFilterPolicyFromConstraints(badLevel).hasInvalidConstraintPolicy).toBe(true);
    expect(resolveHardFilterPolicyFromConstraints(badLevel).userLevel).toBeNull();

    const conflictingFormats = makeTestConstraints({
      hardConstraints: [
        ...base.hardConstraints,
        {
          id: 'fmt_1',
          kind: 'allowed_format',
          origin: 'request',
          description: 'amrap',
          value: 'amrap',
        },
        {
          id: 'fmt_2',
          kind: 'allowed_format',
          origin: 'request',
          description: 'emom',
          value: 'emom',
        },
      ],
    });
    expect(
      resolveHardFilterPolicyFromConstraints(conflictingFormats).hasInvalidConstraintPolicy
    ).toBe(true);

    const badBw = makeTestConstraints({
      hardConstraints: [
        ...base.hardConstraints,
        {
          id: 'bad_bw',
          kind: 'bodyweight_only',
          origin: 'request',
          description: 'Non-boolean bodyweight flag',
          value: 'true',
        },
      ],
    });
    expect(resolveHardFilterPolicyFromConstraints(badBw).hasInvalidConstraintPolicy).toBe(true);

    // Redundancy group case/whitespace normalization
    const normPolicy = resolveHardFilterPolicyFromConstraints(base, ['  push_grp  ']);
    expect(normPolicy.excludedRedundancyGroups).toContain('push_grp');
    const rgRes = evaluateMetconCandidateHardPolicy(clean, normPolicy);
    expect(rgRes.admitted).toBe(false);
    expect(rgRes.reasons).toContain('redundancy_conflict');
  });

  // 6.8 Full built-in 101-variant catalog parity vs B1A baseline (minus 3 unclassified ambiguous variants)
  it('6.8 matches B1A 101-variant catalog counts and exact HF<->SG parity across formats and levels', () => {
    expect(INITIAL_EXERCISE_VARIANTS).toHaveLength(101);
    expect(allCandidates).toHaveLength(70); // 54 eligible + 16 conditional (3 ambiguous without laterality excluded)
    expect(allPools.excludedVariantsCount).toBe(31); // 28 not_eligible + 3 unclassified ambiguous

    // Verify even manually-wrapped not_eligible variants are blocked by Space Generator
    const notEligibleVariants = INITIAL_EXERCISE_VARIANTS.filter(
      v => v.metconMetadata?.eligibility === 'not_eligible'
    );
    expect(notEligibleVariants).toHaveLength(28);
    const advConstraints = buildFullConstraints({
      format: 'amrap',
      allowConditional: true,
      userLevel: 'advanced',
    });
    for (const nev of notEligibleVariants) {
      const wrapped = makeMockCandidate({
        variantId: nev.id,
        variant: nev,
        metadata: nev.metconMetadata,
      });
      expect(
        generateCandidateSpaceWithDiagnostics({
          functionalCandidates: [wrapped],
          cardioCandidates: [],
          targetFunctionalCount: 1,
          constraints: advConstraints,
          options: { cardioPolicy: 'prohibited' },
        }).tuples
      ).toHaveLength(0);
    }

    const scenarios: Array<{
      label: string;
      allowConditional: boolean;
      userLevel: 'intermediate' | 'advanced';
      excludeHighImpactPostFatigue?: boolean;
      expected: Record<'amrap' | 'for_time' | 'emom', number>;
    }> = [
      {
        label: 'allowConditional=false, intermediate',
        allowConditional: false,
        userLevel: 'intermediate',
        expected: { amrap: 54, for_time: 54, emom: 54 },
      },
      {
        label: 'allowConditional=true, intermediate',
        allowConditional: true,
        userLevel: 'intermediate',
        expected: { amrap: 55, for_time: 54, emom: 58 },
      },
      {
        label: 'allowConditional=true, advanced',
        allowConditional: true,
        userLevel: 'advanced',
        expected: { amrap: 56, for_time: 55, emom: 59 },
      },
      {
        label: 'allowConditional=true, advanced, excludeHighImpactPostFatigue=true',
        allowConditional: true,
        userLevel: 'advanced',
        excludeHighImpactPostFatigue: true,
        expected: { amrap: 47, for_time: 46, emom: 50 },
      },
    ];

    const reachableConditionals = new Set<string>();

    for (const s of scenarios) {
      for (const format of ['amrap', 'for_time', 'emom'] as const) {
        const hf = filterMetconCandidatesWithDiagnostics(INITIAL_EXERCISE_VARIANTS, {
          inventory: FULL_GYM_INVENTORY,
          format,
          allowConditional: s.allowConditional,
          userLevel: s.userLevel,
          excludeHighImpactPostFatigue: s.excludeHighImpactPostFatigue,
        });
        const constraints = buildFullConstraints({
          format,
          allowConditional: s.allowConditional,
          userLevel: s.userLevel,
          excludeHighImpactPostFatigue: s.excludeHighImpactPostFatigue,
        });

        const hfIds = new Set(hf.admittedVariants.map(v => v.id));
        const sgIds = getAdmittedIdsViaSpaceGenerator(allCandidates, constraints);

        const onlyHF = Array.from(hfIds).filter(id => !sgIds.has(id)).sort();
        const onlySG = Array.from(sgIds).filter(id => !hfIds.has(id)).sort();

        expect(onlyHF, `${s.label} [${format}] onlyHF`).toEqual([]);
        expect(onlySG, `${s.label} [${format}] onlySG`).toEqual([]);
        expect(hfIds.size, `${s.label} [${format}] count`).toBe(s.expected[format]);

        if (s.allowConditional && s.userLevel === 'advanced' && !s.excludeHighImpactPostFatigue) {
          for (const v of hf.admittedVariants) {
            if (v.metconMetadata?.eligibility === 'conditional') {
              reachableConditionals.add(v.id);
            }
          }
        }
      }
    }

    // Exact 5 reachable conditionals vs 11 blocked conditionals (B1A baseline)
    expect(Array.from(reachableConditionals).sort()).toEqual([
      'air_squat_fermo',
      'floor_press_manubri',
      'goblet_squat_pausa',
      'kb_snatch',
      'plank_isometrico',
    ]);

    const blockedConditionals = [
      'clean_and_jerk_bilanciere',
      'front_squat',
      'handstand_pushup',
      'muscle_up',
      'overhead_squat',
      'power_clean_bilanciere',
      'push_press_bilanciere',
      'snatch_bilanciere',
      'stacco_manubri',
      'stacco_rumeno_manubri',
      'stacco_terra_bilanciere',
    ];
    for (const id of blockedConditionals) {
      expect(reachableConditionals.has(id)).toBe(false);
    }
  });

  it('R5.2.2-B: allowZeroFunctionals è strettamente opt-in, ammette solo tuple mono-cardio valide con target 0 e non rilassa target non nulli o policy prohibited', () => {
    const pools = adaptMetconCandidates(INITIAL_EXERCISE_VARIANTS);
    const intervalConstraints = makeTestConstraints({
      userLevel: 'advanced',
      hardConstraints: [
        {
          id: 'hard_user_technical_level_cap',
          kind: 'user_technical_level_cap',
          origin: 'request',
          description: 'advanced',
          value: 'advanced',
        },
        {
          id: 'hard_conditional_admission_gate',
          kind: 'conditional_admission_gate',
          origin: 'safety_policy',
          description: 'false',
          value: false,
        },
        {
          id: 'hard_allowed_format',
          kind: 'allowed_format',
          origin: 'request',
          description: 'interval',
          value: 'interval',
        },
        {
          id: 'hard_inventory_required',
          kind: 'inventory_required',
          origin: 'request',
          description: 'full inventory',
          value: DEFAULT_TEST_INVENTORY_TOKENS,
        },
      ],
    });

    // Default (omesso) e false preservano comportamento legacy vuoto
    const omitted = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: pools.functionalCandidates,
      cardioCandidates: pools.cardioCandidates,
      targetFunctionalCount: 0,
      constraints: intervalConstraints,
    });
    expect(omitted.tuples).toEqual([]);

    const explicitFalse = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: pools.functionalCandidates,
      cardioCandidates: pools.cardioCandidates,
      targetFunctionalCount: 0,
      constraints: intervalConstraints,
      options: { allowZeroFunctionals: false },
    });
    expect(explicitFalse.tuples).toEqual([]);

    // Opt-in con target 0 e formato interval: le 7 cardio ammesse da D1-A + METCON-CATALOG-1B, nessuna tupla vuota
    const monoCardioOptional = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: pools.functionalCandidates,
      cardioCandidates: pools.cardioCandidates,
      targetFunctionalCount: 0,
      constraints: intervalConstraints,
      options: {
        allowZeroFunctionals: true,
        cardioPolicy: 'optional',
        seed: 'mono_cardio_opt_in',
      },
    });
    expect(monoCardioOptional.tuples).toHaveLength(7);
    expect(monoCardioOptional.diagnostics.boundedFunctionalPoolCount).toBe(0);
    expect(monoCardioOptional.diagnostics.boundedCardioPoolCount).toBe(7);
    for (const tuple of monoCardioOptional.tuples) {
      expect(tuple.functionals).toEqual([]);
      expect(tuple.cardio?.isCardio).toBe(true);
    }
    expect(monoCardioOptional.tuples.map(t => t.cardio?.variantId).sort()).toEqual([
      'air_bike',
      'curved_treadmill',
      'jump_rope_du',
      'shuttle_run_metcon',
      'skierg',
      'tapis_salita_camminata',
      'vogatore_metcon',
    ]);

    // prohibited blocca sempre mono-cardio
    const prohibited = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: pools.functionalCandidates,
      cardioCandidates: pools.cardioCandidates,
      targetFunctionalCount: 0,
      constraints: intervalConstraints,
      options: {
        allowZeroFunctionals: true,
        cardioPolicy: 'prohibited',
      },
    });
    expect(prohibited.tuples).toEqual([]);

    // Nessun cardio -> nessuna tupla vuota
    const noCardio = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: pools.functionalCandidates,
      cardioCandidates: [],
      targetFunctionalCount: 0,
      constraints: intervalConstraints,
      options: {
        allowZeroFunctionals: true,
        cardioPolicy: 'optional',
      },
    });
    expect(noCardio.tuples).toEqual([]);

    // Target diverso da zero non viene rilassato
    const nonZeroTarget = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: [],
      cardioCandidates: pools.cardioCandidates,
      targetFunctionalCount: 2,
      constraints: intervalConstraints,
      options: {
        allowZeroFunctionals: true,
        cardioPolicy: 'required',
      },
    });
    expect(nonZeroTarget.tuples).toEqual([]);
  });
});

describe('MCP-2-A — Canonical Multi-Cardio Candidate Model & Single-Partition Search Space', () => {
  const buildCardioPool = (count: number, sharedGroup?: string): MetconCandidate[] =>
    Array.from({ length: count }, (_, i) =>
      makeMockCandidate({
        variantId: `mc_cr_${String(i).padStart(2, '0')}`,
        isCardio: true,
        primaryPattern: 'cyclic_cardio',
        primaryMuscleGroup: 'full',
        metadata: {
          jointImpact: 'low',
          lumbarLoad: 'none',
          axialLoad: 'none',
          technicalComplexity: 'beginner',
          eligibility: 'eligible',
          loadMode: 'none',
          equipmentRequirements: [],
          environmentRequirements: [],
          redundancyGroup: sharedGroup ?? `mc_cr_rg_${i}`,
          prescriptions: [{ unit: 'calorie', min: 10, max: 20 }],
        },
      })
    );

  const buildFunctionalPool = (count: number): MetconCandidate[] => {
    const patterns = [
      'squat',
      'hinge',
      'push_horizontal',
      'pull_vertical',
      'lunge',
      'core_stability',
    ] as const;
    const muscles = ['gambe', 'catena_posteriore', 'petto', 'dorso', 'glutei', 'core'] as const;
    return Array.from({ length: count }, (_, i) =>
      makeMockCandidate({
        variantId: `mc_fn_${String(i).padStart(2, '0')}`,
        primaryPattern: patterns[i % patterns.length],
        primaryMuscleGroup: muscles[i % muscles.length],
        metadata: {
          jointImpact: 'low',
          lumbarLoad: 'none',
          axialLoad: 'none',
          technicalComplexity: 'beginner',
          eligibility: 'eligible',
          loadMode: 'none',
          equipmentRequirements: [],
          environmentRequirements: [],
          redundancyGroup: `mc_fn_rg_${i}`,
          prescriptions: [{ unit: 'ripetizioni', min: 10, max: 20 }],
        },
      })
    );
  };

  it('1. canonical tuple model: cardios[] always defined, cardio projection strictly read-only for length===1 only', () => {
    const fns = buildFunctionalPool(2);
    const crs = buildCardioPool(3);

    // 0 cardio -> cardios: [], cardio: undefined
    const zeroCardio = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: fns,
      cardioCandidates: crs,
      targetFunctionalCount: 2,
      targetCardioCount: 0,
      constraints: DEFAULT_TEST_CONSTRAINTS,
    });
    expect(zeroCardio.tuples).toHaveLength(1);
    expect(zeroCardio.tuples[0].cardios).toEqual([]);
    expect(zeroCardio.tuples[0].cardio).toBeUndefined();
    expect(Object.isFrozen(zeroCardio.tuples[0])).toBe(true);
    expect(Object.isFrozen(zeroCardio.tuples[0].cardios)).toBe(true);

    // 1 cardio -> cardios: [c], cardio === cardios[0], cannot assign cardio independently
    const oneCardio = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: fns,
      cardioCandidates: crs.slice(0, 1),
      targetFunctionalCount: 2,
      targetCardioCount: 1,
      constraints: DEFAULT_TEST_CONSTRAINTS,
    });
    expect(oneCardio.tuples).toHaveLength(1);
    expect(oneCardio.tuples[0].cardios).toHaveLength(1);
    expect(oneCardio.tuples[0].cardio).toBe(oneCardio.tuples[0].cardios[0]);
    expect(() => {
      (oneCardio.tuples[0] as unknown as Record<string, unknown>).cardio = crs[1];
    }).toThrow(TypeError);
    expect(oneCardio.tuples[0].cardio).toBe(oneCardio.tuples[0].cardios[0]);

    // >= 2 cardio -> cardios sorted canonically, cardio strictly undefined
    const twoCardio = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: fns,
      cardioCandidates: [...crs].reverse(),
      targetFunctionalCount: 2,
      targetCardioCount: 2,
      constraints: DEFAULT_TEST_CONSTRAINTS,
    });
    expect(twoCardio.tuples).toHaveLength(3); // C(3,2)
    for (const tuple of twoCardio.tuples) {
      expect(tuple.functionals).toHaveLength(2);
      expect(tuple.cardios).toHaveLength(2);
      expect(tuple.cardio).toBeUndefined();
      const cardioIds = tuple.cardios.map(c => c.variantId);
      expect(cardioIds).toEqual([...cardioIds].sort());
    }
  });

  it('2. supports valid partitions up to 6 total movements (6+0, 5+1, 4+2, 3+3, 0+2, 0+3) and rejects >6 without silent reduction', () => {
    const fns = buildFunctionalPool(7);
    const crs = buildCardioPool(7);

    const partitions: Array<{ f: number; c: number; allowZero?: boolean; expectedCount: number }> = [
      { f: 6, c: 0, expectedCount: 7 }, // C(7,6) * C(7,0) = 7
      { f: 5, c: 1, expectedCount: 21 * 7 }, // C(7,5) * C(7,1) = 147
      { f: 4, c: 2, expectedCount: 35 * 21 }, // C(7,4) * C(7,2) = 735
      { f: 3, c: 3, expectedCount: 35 * 35 }, // C(7,3) * C(7,3) = 1225
      { f: 0, c: 2, allowZero: true, expectedCount: 21 }, // C(7,2)
      { f: 0, c: 3, allowZero: true, expectedCount: 35 }, // C(7,3)
    ];

    for (const p of partitions) {
      const res = generateCandidateSpaceWithDiagnostics({
        functionalCandidates: fns,
        cardioCandidates: crs,
        targetFunctionalCount: p.f,
        targetCardioCount: p.c,
        constraints: DEFAULT_TEST_CONSTRAINTS,
        options: {
          allowZeroFunctionals: p.allowZero,
          maxTuples: 2400,
          seed: `partition_${p.f}_${p.c}`,
        },
      });
      expect(res.diagnostics.requestInfeasible).toBe(false);
      expect(res.diagnostics.infeasibleReason).toBeNull();
      expect(res.tuples).toHaveLength(p.expectedCount);
      for (const tuple of res.tuples) {
        expect(tuple.functionals).toHaveLength(p.f);
        expect(tuple.cardios).toHaveLength(p.c);
        expect(tuple.functionals.length + tuple.cardios.length).toBeLessThanOrEqual(6);
        expect(tuple.cardio).toBe(p.c === 1 ? tuple.cardios[0] : undefined);
      }
    }

    // Total > 6 strictly rejected as infeasible
    for (const [f, c, allowZero] of [
      [4, 3, false],
      [6, 1, false],
      [0, 7, true],
    ] as const) {
      const over = generateCandidateSpaceWithDiagnostics({
        functionalCandidates: fns,
        cardioCandidates: crs,
        targetFunctionalCount: f,
        targetCardioCount: c,
        constraints: DEFAULT_TEST_CONSTRAINTS,
        options: { allowZeroFunctionals: allowZero },
      });
      expect(over.tuples).toEqual([]);
      expect(over.diagnostics.requestInfeasible).toBe(true);
      expect(over.diagnostics.infeasibleReason).toBe('total_movements_exceeds_max');
      expect(over.diagnostics.explorationBudgetExhausted).toBe(false);
    }

    // 0+0 is always infeasible even with allowZeroFunctionals: true
    const zeroBoth = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: fns,
      cardioCandidates: crs,
      targetFunctionalCount: 0,
      targetCardioCount: 0,
      constraints: DEFAULT_TEST_CONSTRAINTS,
      options: { allowZeroFunctionals: true },
    });
    expect(zeroBoth.tuples).toEqual([]);
    expect(zeroBoth.diagnostics.requestInfeasible).toBe(true);
    expect(zeroBoth.diagnostics.infeasibleReason).toBe('zero_total_movements');
  });

  it('3. enforces variantId uniqueness and redundancyGroup exclusion across functional-cardio and cardio-cardio', () => {
    const fns = [
      makeMockCandidate({
        variantId: 'fn_erg_conflict',
        primaryPattern: 'hinge',
        primaryMuscleGroup: 'catena_posteriore',
        metadata: {
          jointImpact: 'low',
          lumbarLoad: 'low',
          axialLoad: 'none',
          technicalComplexity: 'beginner',
          eligibility: 'eligible',
          redundancyGroup: 'shared_erg_group',
        },
      }),
      makeMockCandidate({
        variantId: 'fn_clean',
        primaryPattern: 'squat',
        primaryMuscleGroup: 'gambe',
        metadata: {
          jointImpact: 'low',
          lumbarLoad: 'none',
          axialLoad: 'none',
          technicalComplexity: 'beginner',
          eligibility: 'eligible',
          redundancyGroup: 'fn_clean_group',
        },
      }),
    ];
    const crs = [
      makeMockCandidate({
        variantId: 'cr_erg_a',
        isCardio: true,
        primaryPattern: 'cyclic_cardio',
        metadata: {
          jointImpact: 'low',
          lumbarLoad: 'none',
          axialLoad: 'none',
          technicalComplexity: 'beginner',
          eligibility: 'eligible',
          redundancyGroup: 'shared_erg_group',
        },
      }),
      makeMockCandidate({
        variantId: 'cr_erg_b',
        isCardio: true,
        primaryPattern: 'cyclic_cardio',
        metadata: {
          jointImpact: 'low',
          lumbarLoad: 'none',
          axialLoad: 'none',
          technicalComplexity: 'beginner',
          eligibility: 'eligible',
          redundancyGroup: 'shared_erg_group',
        },
      }),
      makeMockCandidate({
        variantId: 'cr_run_clean',
        isCardio: true,
        primaryPattern: 'cyclic_cardio',
        metadata: {
          jointImpact: 'low',
          lumbarLoad: 'none',
          axialLoad: 'none',
          technicalComplexity: 'beginner',
          eligibility: 'eligible',
          redundancyGroup: 'run_group',
        },
      }),
    ];

    // 1F + 2C:
    // - If fn_erg_conflict is picked, both cr_erg_a and cr_erg_b collide with functional redundancyGroup -> only cr_run_clean survives (< 2) -> 0 tuples
    // - If fn_clean is picked, cr_erg_a and cr_erg_b share shared_erg_group with each other -> cannot pick both; valid pairs are {cr_erg_a, cr_run_clean} and {cr_erg_b, cr_run_clean}
    const res = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: fns,
      cardioCandidates: crs,
      targetFunctionalCount: 1,
      targetCardioCount: 2,
      constraints: DEFAULT_TEST_CONSTRAINTS,
    });

    expect(res.tuples).toHaveLength(2);
    for (const tuple of res.tuples) {
      expect(tuple.functionals.map(f => f.variantId)).toEqual(['fn_clean']);
      const all = [...tuple.functionals, ...tuple.cardios];
      expect(new Set(all.map(m => m.variantId)).size).toBe(3);
      const groups = all.map(m => m.metadata.redundancyGroup).filter(Boolean);
      expect(new Set(groups).size).toBe(groups.length);
    }
    expect(res.tuples.map(t => t.cardios.map(c => c.variantId)).sort()).toEqual([
      ['cr_erg_a', 'cr_run_clean'],
      ['cr_erg_b', 'cr_run_clean'],
    ]);
  });

  it('4. distinguishes infeasible request from exploration budget exhaustion and never silently reduces explicit counts', () => {
    const fns = buildFunctionalPool(4);
    const twoCardios = buildCardioPool(2);

    // Requesting 3 cardio with only 2 available -> strictly infeasible (not silently reduced to 2!)
    const insufficient = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: fns,
      cardioCandidates: twoCardios,
      targetFunctionalCount: 2,
      targetCardioCount: 3,
      constraints: DEFAULT_TEST_CONSTRAINTS,
    });
    expect(insufficient.tuples).toEqual([]);
    expect(insufficient.diagnostics.requestInfeasible).toBe(true);
    expect(insufficient.diagnostics.infeasibleReason).toBe('insufficient_cardio_candidates');
    expect(insufficient.diagnostics.explorationBudgetExhausted).toBe(false);

    // Policy conflicts
    const policyProhibited = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: fns,
      cardioCandidates: twoCardios,
      targetFunctionalCount: 2,
      targetCardioCount: 1,
      constraints: DEFAULT_TEST_CONSTRAINTS,
      options: { cardioPolicy: 'prohibited' },
    });
    expect(policyProhibited.tuples).toEqual([]);
    expect(policyProhibited.diagnostics.requestInfeasible).toBe(true);
    expect(policyProhibited.diagnostics.infeasibleReason).toBe('cardio_policy_conflict');

    const policyRequired = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: fns,
      cardioCandidates: twoCardios,
      targetFunctionalCount: 2,
      targetCardioCount: 0,
      constraints: DEFAULT_TEST_CONSTRAINTS,
      options: { cardioPolicy: 'required' },
    });
    expect(policyRequired.tuples).toEqual([]);
    expect(policyRequired.diagnostics.requestInfeasible).toBe(true);
    expect(policyRequired.diagnostics.infeasibleReason).toBe('cardio_policy_conflict');

    // Contrast with exploration budget exhaustion (sufficient pools, all combinations collide on redundancyGroup)
    const collidingFns = Array.from({ length: 12 }, (_, i) =>
      makeMockCandidate({
        variantId: `ex_fn_${String(i).padStart(2, '0')}`,
        primaryPattern: (['squat', 'hinge'] as const)[i % 2],
        primaryMuscleGroup: (['gambe', 'catena_posteriore'] as const)[i % 2],
        metadata: {
          jointImpact: 'low',
          lumbarLoad: 'none',
          axialLoad: 'none',
          technicalComplexity: 'beginner',
          eligibility: 'eligible',
          redundancyGroup: `shared_block_${i % 2}`,
        },
      })
    );
    const collidingCardios = Array.from({ length: 6 }, (_, i) =>
      makeMockCandidate({
        variantId: `ex_cr_${i}`,
        isCardio: true,
        primaryPattern: 'cyclic_cardio',
        metadata: {
          jointImpact: 'low',
          lumbarLoad: 'none',
          axialLoad: 'none',
          technicalComplexity: 'beginner',
          eligibility: 'eligible',
          redundancyGroup: 'shared_cardio_only_one_group',
        },
      })
    );

    const exhausted = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: collidingFns,
      cardioCandidates: collidingCardios,
      targetFunctionalCount: 2,
      targetCardioCount: 2,
      constraints: DEFAULT_TEST_CONSTRAINTS,
      options: {
        maxTuples: 4,
        maxExplorationSteps: 40,
        seed: 'infeasible_vs_budget_seed',
      },
    });
    expect(exhausted.tuples).toEqual([]);
    expect(exhausted.diagnostics.requestInfeasible).toBe(false);
    expect(exhausted.diagnostics.infeasibleReason).toBeNull();
    expect(exhausted.diagnostics.explorationBudgetExhausted).toBe(true);
    expect(exhausted.diagnostics.stoppedEarly).toBe(true);
  });

  it('5. multi-cardio search is deterministic, input-order independent, respects maxTuples<=2400 and preserves mono-cardio when targetCardioCount is omitted', () => {
    const fns = buildFunctionalPool(12);
    const crs = buildCardioPool(6);

    const resA = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: fns,
      cardioCandidates: crs,
      targetFunctionalCount: 3,
      targetCardioCount: 2,
      constraints: DEFAULT_TEST_CONSTRAINTS,
      options: {
        maxTuples: 150,
        seed: 'mc_determinism_seed',
      },
    });
    const resB = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: [...fns].reverse(),
      cardioCandidates: [...crs].reverse(),
      targetFunctionalCount: 3,
      targetCardioCount: 2,
      constraints: DEFAULT_TEST_CONSTRAINTS,
      options: {
        maxTuples: 150,
        seed: 'mc_determinism_seed',
      },
    });

    expect(resA.tuples).toHaveLength(150);
    expect(resA.diagnostics.tupleBudgetExhausted).toBe(true);
    expect(resA.diagnostics.explorationBudgetExhausted).toBe(false);
    expect(resA.diagnostics).toEqual(resB.diagnostics);
    expect(
      resA.tuples.map(t => [
        ...t.functionals.map(f => f.variantId),
        ...t.cardios.map(c => c.variantId),
      ])
    ).toEqual(
      resB.tuples.map(t => [
        ...t.functionals.map(f => f.variantId),
        ...t.cardios.map(c => c.variantId),
      ])
    );

    // Omitting targetCardioCount strictly preserves legacy mono-cardio (0 or 1) space
    const legacyRes = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: fns.slice(0, 4),
      cardioCandidates: crs.slice(0, 3),
      targetFunctionalCount: 2,
      constraints: DEFAULT_TEST_CONSTRAINTS,
      options: { cardioPolicy: 'optional', seed: 'legacy_mono_check' },
    });
    for (const tuple of legacyRes.tuples) {
      expect(tuple.cardios.length).toBeLessThanOrEqual(1);
      expect(tuple.cardio).toBe(tuple.cardios.length === 1 ? tuple.cardios[0] : undefined);
    }
    expect(legacyRes.tuples.some(t => t.cardios.length >= 2)).toBe(false);
  });
});

describe('MCP-2-A-R1 — Bounded Multi-Cardio Search, True Infeasibility Diagnostics & Cardio Pool Cap Fix', () => {
  const buildCardios = (count: number, groupFn: (i: number) => string): MetconCandidate[] =>
    Array.from({ length: count }, (_, i) =>
      makeMockCandidate({
        variantId: `r1_cr_${String(i).padStart(2, '0')}`,
        isCardio: true,
        primaryPattern: 'cyclic_cardio',
        primaryMuscleGroup: 'full',
        metadata: {
          jointImpact: 'low',
          lumbarLoad: 'none',
          axialLoad: 'none',
          technicalComplexity: 'beginner',
          eligibility: 'eligible',
          loadMode: 'none',
          equipmentRequirements: [],
          environmentRequirements: [],
          redundancyGroup: groupFn(i),
          prescriptions: [{ unit: 'calorie', min: 10, max: 20 }],
        },
      })
    );

  const buildFunctionals = (count: number, groupFn?: (i: number) => string): MetconCandidate[] => {
    const patterns = ['squat', 'hinge', 'push_horizontal', 'pull_vertical'] as const;
    const muscles = ['gambe', 'catena_posteriore', 'petto', 'dorso'] as const;
    return Array.from({ length: count }, (_, i) =>
      makeMockCandidate({
        variantId: `r1_fn_${String(i).padStart(2, '0')}`,
        primaryPattern: patterns[i % patterns.length],
        primaryMuscleGroup: muscles[i % muscles.length],
        metadata: {
          jointImpact: 'low',
          lumbarLoad: 'none',
          axialLoad: 'none',
          technicalComplexity: 'beginner',
          eligibility: 'eligible',
          loadMode: 'none',
          equipmentRequirements: [],
          environmentRequirements: [],
          redundancyGroup: groupFn ? groupFn(i) : `r1_fn_rg_${i}`,
          prescriptions: [{ unit: 'ripetizioni', min: 10, max: 20 }],
        },
      })
    );
  };

  it('A1. bounds multi-cardio search automatically to METCON_SPACE_MAX_TUPLES (2400) when maxTuples & maxExplorationSteps are omitted', () => {
    // C(16, 3) * C(8, 2) = 560 * 28 = 15,680 potential tuples -> must stop cleanly at 2400
    const fns = buildFunctionals(16);
    const crs = buildCardios(8, i => `cr_rg_${i}`);

    const res = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: fns,
      cardioCandidates: crs,
      targetFunctionalCount: 3,
      targetCardioCount: 2,
      constraints: DEFAULT_TEST_CONSTRAINTS,
      options: { seed: 'r1_default_bound' },
    });

    expect(METCON_SPACE_MAX_TUPLES).toBe(2400);
    expect(res.tuples).toHaveLength(2400);
    expect(res.diagnostics.maxTuplesBudget).toBe(2400);
    expect(res.diagnostics.maxExplorationBudget).not.toBeNull();
    expect(res.diagnostics.tupleBudgetExhausted).toBe(true);
    expect(res.diagnostics.stoppedEarly).toBe(true);
    expect(res.diagnostics.requestInfeasible).toBe(false);
    expect(res.diagnostics.infeasibleReason).toBeNull();

    // Direct computeMaxExplorationBudget with targetCardioCount also stays finite even with maxTuplesBudget: null
    const directBudgetNull = computeMaxExplorationBudget({
      boundedFunctionalPoolSize: 16,
      targetFunctionalCount: 3,
      boundedCardioPoolSize: 8,
      targetCardioCount: 2,
      cardioPolicy: 'optional',
      maxTuplesBudget: null,
    });
    const directBudget2400 = computeMaxExplorationBudget({
      boundedFunctionalPoolSize: 16,
      targetFunctionalCount: 3,
      boundedCardioPoolSize: 8,
      targetCardioCount: 2,
      cardioPolicy: 'optional',
      maxTuplesBudget: 2400,
    });
    expect(directBudgetNull).not.toBeNull();
    expect(directBudgetNull).toBe(directBudget2400);
  });

  it('A2. clamps caller maxTuples > 2400 to 2400, honors explicit maxExplorationSteps, and preserves legacy unbounded mono-cardio when targetCardioCount is omitted', () => {
    const fns = buildFunctionals(14);
    const crs = buildCardios(8, i => `cr_rg_${i}`);

    const capped = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: fns,
      cardioCandidates: crs,
      targetFunctionalCount: 3,
      targetCardioCount: 2,
      constraints: DEFAULT_TEST_CONSTRAINTS,
      options: { maxTuples: 5000, seed: 'r1_clamp_5000' },
    });
    expect(capped.tuples).toHaveLength(2400);
    expect(capped.diagnostics.maxTuplesBudget).toBe(2400);
    expect(capped.diagnostics.tupleBudgetExhausted).toBe(true);

    const directCapped = computeMaxExplorationBudget({
      boundedFunctionalPoolSize: 14,
      targetFunctionalCount: 3,
      boundedCardioPoolSize: 8,
      targetCardioCount: 2,
      cardioPolicy: 'optional',
      maxTuplesBudget: 5000,
    });
    const directAt2400 = computeMaxExplorationBudget({
      boundedFunctionalPoolSize: 14,
      targetFunctionalCount: 3,
      boundedCardioPoolSize: 8,
      targetCardioCount: 2,
      cardioPolicy: 'optional',
      maxTuplesBudget: 2400,
    });
    expect(directCapped).toBe(directAt2400);

    // Explicit maxExplorationSteps respected directly without parallel budget inflation
    const explicitExp = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: fns,
      cardioCandidates: crs,
      targetFunctionalCount: 3,
      targetCardioCount: 2,
      constraints: DEFAULT_TEST_CONSTRAINTS,
      options: { maxExplorationSteps: 35, seed: 'r1_explicit_steps' },
    });
    expect(explicitExp.diagnostics.maxExplorationBudget).toBe(35);
    expect(explicitExp.diagnostics.explorationSteps).toBe(35);
    expect(explicitExp.diagnostics.explorationBudgetExhausted).toBe(true);
    expect(explicitExp.diagnostics.maxTuplesBudget).toBe(2400);
    expect(explicitExp.diagnostics.requestInfeasible).toBe(false);

    // Omitting targetCardioCount preserves legacy behavior (null budgets when omitted)
    const legacyMono = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: fns.slice(0, 4),
      cardioCandidates: crs.slice(0, 2),
      targetFunctionalCount: 2,
      constraints: DEFAULT_TEST_CONSTRAINTS,
    });
    expect(legacyMono.diagnostics.maxTuplesBudget).toBeNull();
    expect(legacyMono.diagnostics.maxExplorationBudget).toBeNull();
    expect(legacyMono.tuples.every(t => t.cardios.length <= 1)).toBe(true);
  });

  it('B1. Caso 1: declares true infeasibility (no_compatible_combination) when full search completes with 0 tuples due to functional-cardio or cardio-cardio redundancy conflicts', () => {
    // Subcase 1: Functional-cardio redundancy conflict across ALL candidates
    const sharedFns = buildFunctionals(3, () => 'shared_erg');
    const sharedCrs = buildCardios(3, () => 'shared_erg');

    const fnCrCollision = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: sharedFns,
      cardioCandidates: sharedCrs,
      targetFunctionalCount: 1,
      targetCardioCount: 2,
      constraints: DEFAULT_TEST_CONSTRAINTS,
      options: { seed: 'r1_fn_cr_collision' },
    });
    expect(fnCrCollision.tuples).toEqual([]);
    expect(fnCrCollision.diagnostics.explorationBudgetExhausted).toBe(false);
    expect(fnCrCollision.diagnostics.stoppedEarly).toBe(false);
    expect(fnCrCollision.diagnostics.requestInfeasible).toBe(true);
    expect(fnCrCollision.diagnostics.infeasibleReason).toBe('no_compatible_combination');

    // Subcase 2: Distinct functional group, but ALL 4 cardios share the same redundancyGroup while requesting 2 cardios
    const cleanFns = buildFunctionals(3);
    const sameGroupCardios = buildCardios(4, () => 'single_cardio_rg');

    const crCrCollision = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: cleanFns,
      cardioCandidates: sameGroupCardios,
      targetFunctionalCount: 2,
      targetCardioCount: 2,
      constraints: DEFAULT_TEST_CONSTRAINTS,
      options: { seed: 'r1_cr_cr_collision' },
    });
    expect(crCrCollision.tuples).toEqual([]);
    expect(crCrCollision.diagnostics.explorationBudgetExhausted).toBe(false);
    expect(crCrCollision.diagnostics.stoppedEarly).toBe(false);
    expect(crCrCollision.diagnostics.requestInfeasible).toBe(true);
    expect(crCrCollision.diagnostics.infeasibleReason).toBe('no_compatible_combination');
  });

  it('B2. Caso 2 & Caso 3: never misclassifies budget-interrupted search or valid-result search as infeasible', () => {
    const fns = buildFunctionals(12);
    const sameGroupCardios = buildCardios(5, () => 'single_cardio_rg');

    // Caso 2: Interrupted by explicit maxExplorationSteps before exhaustive proof -> requestInfeasible: false
    const interrupted = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: fns,
      cardioCandidates: sameGroupCardios,
      targetFunctionalCount: 3,
      targetCardioCount: 2,
      constraints: DEFAULT_TEST_CONSTRAINTS,
      options: { maxExplorationSteps: 25, seed: 'r1_interrupted_steps' },
    });
    expect(interrupted.tuples).toEqual([]);
    expect(interrupted.diagnostics.explorationBudgetExhausted).toBe(true);
    expect(interrupted.diagnostics.stoppedEarly).toBe(true);
    expect(interrupted.diagnostics.requestInfeasible).toBe(false);
    expect(interrupted.diagnostics.infeasibleReason).toBeNull();

    // Caso 3: Valid tuples emitted (even if stopped early by maxTuples) -> requestInfeasible: false
    const validCardios = buildCardios(5, i => `distinct_cr_${i}`);
    const withResults = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: fns,
      cardioCandidates: validCardios,
      targetFunctionalCount: 2,
      targetCardioCount: 2,
      constraints: DEFAULT_TEST_CONSTRAINTS,
      options: { maxTuples: 10, seed: 'r1_valid_results' },
    });
    expect(withResults.tuples).toHaveLength(10);
    expect(withResults.diagnostics.tupleBudgetExhausted).toBe(true);
    expect(withResults.diagnostics.requestInfeasible).toBe(false);
    expect(withResults.diagnostics.infeasibleReason).toBeNull();
  });

  it('C. aligns maxCardioPoolSize with targetCardioCount without false insufficiency, hard-filter relaxation, or silent cardinality reduction', () => {
    const fns = buildFunctionals(4);
    const fiveValidCardios = buildCardios(5, i => `pool_cr_rg_${i}`);

    // 1. maxCardioPoolSize (2) < targetCardioCount (3), original valid pool sufficient (5 >= 3)
    const expandedPool = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: fns,
      cardioCandidates: fiveValidCardios,
      targetFunctionalCount: 2,
      targetCardioCount: 3,
      constraints: DEFAULT_TEST_CONSTRAINTS,
      options: {
        maxCardioPoolSize: 2,
        seed: 'r1_cardio_pool_expand',
      },
    });
    expect(expandedPool.diagnostics.requestInfeasible).toBe(false);
    expect(expandedPool.diagnostics.infeasibleReason).toBeNull();
    expect(expandedPool.diagnostics.boundedCardioPoolCount).toBe(3);
    expect(expandedPool.tuples.length).toBeGreaterThan(0);
    for (const tuple of expandedPool.tuples) {
      expect(tuple.functionals).toHaveLength(2);
      expect(tuple.cardios).toHaveLength(3);
      const ids = [...tuple.functionals, ...tuple.cardios].map(m => m.variantId);
      expect(new Set(ids).size).toBe(5);
    }

    // 2. Real insufficiency after hard filters (3 out of 5 excluded by equipment -> only 2 survive < 3 requested)
    const equipmentRestrictedCardios: MetconCandidate[] = fiveValidCardios.map((c, idx) =>
      idx < 3
        ? {
            ...c,
            metadata: {
              ...c.metadata,
              equipmentRequirements: [['skierg']],
            },
          }
        : c
    );
    const noSkiergConstraints = makeTestConstraints({
      hardConstraints: DEFAULT_TEST_CONSTRAINTS.hardConstraints.map(hc =>
        hc.kind === 'inventory_required'
          ? {
              ...hc,
              value: DEFAULT_TEST_INVENTORY_TOKENS.filter(t => t !== 'skierg'),
            }
          : hc
      ),
    });
    const realInsufficient = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: fns,
      cardioCandidates: equipmentRestrictedCardios,
      targetFunctionalCount: 2,
      targetCardioCount: 3,
      constraints: noSkiergConstraints,
      options: {
        maxCardioPoolSize: 2,
        seed: 'r1_real_insufficient',
      },
    });
    expect(realInsufficient.tuples).toEqual([]);
    expect(realInsufficient.diagnostics.requestInfeasible).toBe(true);
    expect(realInsufficient.diagnostics.infeasibleReason).toBe('insufficient_cardio_candidates');
    expect(realInsufficient.diagnostics.candidatesRejectedByConstraints).toBe(3);

    // 3. Pool cap restricting a potentially feasible original pool must NOT falsely claim requestInfeasible
    // Here 4 cardios share group 'rg_A' and 1 is 'rg_B' (maxCardioPoolSize=2 -> expanded to 2 for targetCardioCount=2).
    // Even if a cap omits candidates from validCardioAll (hasCrPoolCap=true) and finds 0 tuples,
    // it must not declare the entire original pool impossible.
    const cappedZeroTuple = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: fns.slice(0, 2),
      cardioCandidates: buildCardios(5, () => 'rg_only_one_in_subset'),
      targetFunctionalCount: 1,
      targetCardioCount: 2,
      constraints: DEFAULT_TEST_CONSTRAINTS,
      options: {
        maxCardioPoolSize: 3,
        seed: 'r1_capped_not_proven_infeasible',
      },
    });
    expect(cappedZeroTuple.tuples).toEqual([]);
    expect(cappedZeroTuple.diagnostics.boundedCardioPoolCount).toBe(3);
    expect(cappedZeroTuple.diagnostics.requestInfeasible).toBe(false);
    expect(cappedZeroTuple.diagnostics.infeasibleReason).toBeNull();
  });
});

describe('MCP-2-A-R2 — Preserve Legacy Diagnostics & Zero-Cardio Infeasibility Detection', () => {
  const buildCardios = (count: number, groupFn: (i: number) => string): MetconCandidate[] =>
    Array.from({ length: count }, (_, i) =>
      makeMockCandidate({
        variantId: `r2_cr_${String(i).padStart(2, '0')}`,
        isCardio: true,
        primaryPattern: 'cyclic_cardio',
        primaryMuscleGroup: 'full',
        metadata: {
          jointImpact: 'low',
          lumbarLoad: 'none',
          axialLoad: 'none',
          technicalComplexity: 'beginner',
          eligibility: 'eligible',
          loadMode: 'none',
          equipmentRequirements: [],
          environmentRequirements: [],
          redundancyGroup: groupFn(i),
          prescriptions: [{ unit: 'calorie', min: 10, max: 20 }],
        },
      })
    );

  const buildFunctionals = (count: number, groupFn?: (i: number) => string): MetconCandidate[] => {
    const patterns = ['squat', 'hinge', 'push_horizontal', 'pull_vertical'] as const;
    const muscles = ['gambe', 'catena_posteriore', 'petto', 'dorso'] as const;
    return Array.from({ length: count }, (_, i) =>
      makeMockCandidate({
        variantId: `r2_fn_${String(i).padStart(2, '0')}`,
        primaryPattern: patterns[i % patterns.length],
        primaryMuscleGroup: muscles[i % muscles.length],
        metadata: {
          jointImpact: 'low',
          lumbarLoad: 'none',
          axialLoad: 'none',
          technicalComplexity: 'beginner',
          eligibility: 'eligible',
          loadMode: 'none',
          equipmentRequirements: [],
          environmentRequirements: [],
          redundancyGroup: groupFn ? groupFn(i) : `r2_fn_rg_${i}`,
          prescriptions: [{ unit: 'ripetizioni', min: 10, max: 20 }],
        },
      })
    );
  };

  it('A. preserves legacy mono-cardio diagnostics (no no_compatible_combination) when redundancy conflicts yield 0 tuples', () => {
    // Case 1: Sufficient functionals all sharing the same redundancyGroup -> 0 tuples in legacy mono-cardio
    const conflictingFns = buildFunctionals(4, () => 'shared_fn_group');
    const validCardios = buildCardios(2, i => `cr_group_${i}`);

    const legacyFnConflict = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: conflictingFns,
      cardioCandidates: validCardios,
      targetFunctionalCount: 2,
      constraints: DEFAULT_TEST_CONSTRAINTS,
      options: { seed: 'r2_legacy_fn_conflict' },
    });

    expect(legacyFnConflict.tuples).toEqual([]);
    expect(legacyFnConflict.diagnostics.stoppedEarly).toBe(false);
    expect(legacyFnConflict.diagnostics.explorationBudgetExhausted).toBe(false);
    expect(legacyFnConflict.diagnostics.requestInfeasible).toBe(false);
    expect(legacyFnConflict.diagnostics.infeasibleReason).toBeNull();

    // Case 2: Distinct functionals + required cardio sharing same redundancyGroup -> 0 tuples in legacy mono-cardio
    const distinctFns = buildFunctionals(2, () => 'shared_with_cardio');
    const singleDistinctFn = [distinctFns[0]];
    const matchingCardios = buildCardios(2, () => 'shared_with_cardio');

    const legacyRequiredCardioConflict = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: singleDistinctFn,
      cardioCandidates: matchingCardios,
      targetFunctionalCount: 1,
      constraints: DEFAULT_TEST_CONSTRAINTS,
      options: {
        cardioPolicy: 'required',
        seed: 'r2_legacy_required_cr_conflict',
      },
    });

    expect(legacyRequiredCardioConflict.tuples).toEqual([]);
    expect(legacyRequiredCardioConflict.diagnostics.stoppedEarly).toBe(false);
    expect(legacyRequiredCardioConflict.diagnostics.explorationBudgetExhausted).toBe(false);
    expect(legacyRequiredCardioConflict.diagnostics.requestInfeasible).toBe(false);
    expect(legacyRequiredCardioConflict.diagnostics.infeasibleReason).toBeNull();

    // Case 3: Legacy mono-cardio generation on compatible pools remains unchanged
    const compatibleFns = buildFunctionals(3);
    const legacyCompatible = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: compatibleFns,
      cardioCandidates: validCardios,
      targetFunctionalCount: 2,
      constraints: DEFAULT_TEST_CONSTRAINTS,
      options: { seed: 'r2_legacy_compatible' },
    });
    // C(3, 2) = 3 functional pairs * (2 cardio + 1 no-cardio) = 9 tuples
    expect(legacyCompatible.tuples).toHaveLength(9);
    expect(legacyCompatible.diagnostics.requestInfeasible).toBe(false);
    expect(legacyCompatible.diagnostics.infeasibleReason).toBeNull();
  });

  it('B. detects no_compatible_combination when targetCardioCount === 0 even if maxCardioPoolSize truncates a larger cardio pool', () => {
    const conflictingFns = buildFunctionals(4, () => 'same_fn_rg');
    const largeCardioPool = buildCardios(5, i => `cr_rg_${i}`);

    const res = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: conflictingFns,
      cardioCandidates: largeCardioPool,
      targetFunctionalCount: 2,
      targetCardioCount: 0,
      constraints: DEFAULT_TEST_CONSTRAINTS,
      options: {
        maxCardioPoolSize: 2,
        seed: 'r2_zero_cardio_infeasible',
      },
    });

    expect(res.tuples).toEqual([]);
    expect(res.diagnostics.boundedCardioPoolCount).toBe(2);
    expect(res.diagnostics.explorationBudgetExhausted).toBe(false);
    expect(res.diagnostics.stoppedEarly).toBe(false);
    expect(res.diagnostics.requestInfeasible).toBe(true);
    expect(res.diagnostics.infeasibleReason).toBe('no_compatible_combination');

    // Control 1: With compatible functionals, targetCardioCount === 0 succeeds regardless of maxCardioPoolSize
    const compatibleFns = buildFunctionals(3);
    const validZeroCardio = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: compatibleFns,
      cardioCandidates: largeCardioPool,
      targetFunctionalCount: 2,
      targetCardioCount: 0,
      constraints: DEFAULT_TEST_CONSTRAINTS,
      options: {
        maxCardioPoolSize: 2,
        seed: 'r2_zero_cardio_valid',
      },
    });
    expect(validZeroCardio.tuples).toHaveLength(3);
    expect(validZeroCardio.tuples.every(t => t.cardios.length === 0 && t.cardio === undefined)).toBe(true);
    expect(validZeroCardio.diagnostics.requestInfeasible).toBe(false);
    expect(validZeroCardio.diagnostics.infeasibleReason).toBeNull();

    // Control 2: Functional pool cap (hasFnPoolCap) with targetCardioCount === 0 still prevents false global infeasibility
    const cappedFnZeroCardio = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: conflictingFns,
      cardioCandidates: largeCardioPool,
      targetFunctionalCount: 2,
      targetCardioCount: 0,
      constraints: DEFAULT_TEST_CONSTRAINTS,
      options: {
        maxFunctionalPoolSize: 3,
        maxCardioPoolSize: 2,
        seed: 'r2_zero_cardio_fn_capped',
      },
    });
    expect(cappedFnZeroCardio.tuples).toEqual([]);
    expect(cappedFnZeroCardio.diagnostics.requestInfeasible).toBe(false);
    expect(cappedFnZeroCardio.diagnostics.infeasibleReason).toBeNull();

    // Control 3: When targetCardioCount > 0, cardio pool cap behavior remains unchanged (does not assert global infeasibility)
    const positiveCardioWithCap = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: buildFunctionals(2),
      cardioCandidates: buildCardios(5, () => 'single_cr_rg'),
      targetFunctionalCount: 1,
      targetCardioCount: 2,
      constraints: DEFAULT_TEST_CONSTRAINTS,
      options: {
        maxCardioPoolSize: 3,
        seed: 'r2_positive_cardio_capped',
      },
    });
    expect(positiveCardioWithCap.tuples).toEqual([]);
    expect(positiveCardioWithCap.diagnostics.requestInfeasible).toBe(false);
    expect(positiveCardioWithCap.diagnostics.infeasibleReason).toBeNull();
  });
});




