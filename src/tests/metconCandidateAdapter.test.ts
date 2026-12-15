import { describe, expect, it } from 'vitest';
import {
  adaptMetconCandidates,
  isCandidateBodyweight,
  scalePrescriptionForDuration
} from '../utils/metconCandidateAdapter';
import {
  generateRandomMetcon,
  toMetconConfig,
  toMetconResultLog
} from '../utils/metconGenerator';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { ExerciseVariant } from '../types/workout';

describe('FASE M.1.1a.2 — Metcon Invariants, Strict Scaling & Cardio Presentation', () => {
  // 1. Built-in valid and eligible variant
  it('1. correctly adapts a built-in valid and eligible variant into MetconCandidate', () => {
    const pools = adaptMetconCandidates(INITIAL_EXERCISE_VARIANTS);
    const thruster = pools.allEligibleCandidates.find(c => c.variantId === 'thruster_bilanciere');

    expect(thruster).toBeDefined();
    expect(thruster!.name).toBe('Thruster con bilanciere');
    expect(thruster!.primaryPattern).toBe('squat');
    expect(thruster!.secondaryPatterns).toContain('push_vertical');
    expect(thruster!.prescriptions.length).toBeGreaterThan(0);
    expect(thruster!.metadata.eligibility).toBe('eligible');
    expect(thruster!.isCardio).toBe(false);
    expect(thruster!.defaultWeightKg).toBeUndefined();
    expect(thruster!.note).toBeTruthy();
  });

  // 2. not_eligible variant excluded
  it('2. excludes not_eligible variants from all pools', () => {
    const pools = adaptMetconCandidates(INITIAL_EXERCISE_VARIANTS);
    const notEligibleIds = ['dip_panche', 'curl_manubri_inclinata', 'leg_extension', 'leg_curl'];

    for (const id of notEligibleIds) {
      expect(pools.allEligibleCandidates.some(c => c.variantId === id)).toBe(false);
      expect(pools.cardioCandidates.some(c => c.variantId === id)).toBe(false);
      expect(pools.functionalCandidates.some(c => c.variantId === id)).toBe(false);
    }
  });

  // 3. conditional variant excluded by default
  it('3. excludes conditional variants by default when allowConditional is omitted or false', () => {
    const poolsDefault = adaptMetconCandidates(INITIAL_EXERCISE_VARIANTS);
    const poolsFalse = adaptMetconCandidates(INITIAL_EXERCISE_VARIANTS, { allowConditional: false });
    const conditionalIds = ['power_clean_bilanciere', 'handstand_pushup', 'stacco_terra_bilanciere'];

    for (const id of conditionalIds) {
      expect(poolsDefault.allEligibleCandidates.some(c => c.variantId === id)).toBe(false);
      expect(poolsFalse.allEligibleCandidates.some(c => c.variantId === id)).toBe(false);
    }
  });

  // 4. conditional admitted only with explicit option and allowed format
  it('4. admits conditional variants only when allowConditional is true and format is compatible', () => {
    const poolsForTime = adaptMetconCandidates(INITIAL_EXERCISE_VARIANTS, {
      allowConditional: true,
      format: 'for_time'
    });
    expect(poolsForTime.allEligibleCandidates.some(c => c.variantId === 'power_clean_bilanciere')).toBe(true);

    const poolsTabata = adaptMetconCandidates(INITIAL_EXERCISE_VARIANTS, {
      allowConditional: true,
      format: 'tabata'
    });
    expect(poolsTabata.allEligibleCandidates.some(c => c.variantId === 'power_clean_bilanciere')).toBe(false);
  });

  // 5. custom variant without metadata excluded
  it('5. excludes custom variants without M.1 metadata (incomplete source)', () => {
    const customVariant: ExerciseVariant = {
      id: 'custom_curl_biceps',
      name: 'Custom Biceps Curl',
      parentPattern: 'biceps',
      category: 'braccia',
      muscleGroup: 'braccia',
      equipment: 'manubri',
      defaultUnit: 'kg',
      progressionRule: 'linear',
      isDefaultInPdf: false
    };

    const pools = adaptMetconCandidates([customVariant]);
    expect(pools.allEligibleCandidates).toHaveLength(0);
    expect(pools.excludedVariantsCount).toBe(1);
  });

  // 6. invalid classification excluded
  it('6. excludes variants with invalid classification metadata', () => {
    const invalidVariant: ExerciseVariant = {
      id: 'invalid_variant',
      name: 'Esercizio Invalido',
      parentPattern: 'squat',
      category: 'funzionale',
      muscleGroup: 'gambe',
      equipment: 'bilanciere',
      defaultUnit: 'kg',
      progressionRule: 'linear',
      isDefaultInPdf: false,
      primaryPattern: 'invalid_pattern_name' as any,
      metconMetadata: {
        jointImpact: 'high',
        lumbarLoad: 'high',
        axialLoad: 'high',
        technicalComplexity: 'advanced',
        eligibility: 'eligible'
      }
    };

    const pools = adaptMetconCandidates([invalidVariant]);
    expect(pools.allEligibleCandidates).toHaveLength(0);
    expect(pools.excludedVariantsCount).toBe(1);
  });

  // 7. archived variant excluded
  it('7. excludes archived variants even if classified as eligible', () => {
    const airSquat = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'air_squat')!;
    const archivedAirSquat: ExerciseVariant = {
      ...airSquat,
      isArchived: true,
      archivedAt: Date.now()
    };

    const pools = adaptMetconCandidates([archivedAirSquat]);
    expect(pools.allEligibleCandidates.some(c => c.variantId === 'air_squat')).toBe(false);
    expect(pools.excludedVariantsCount).toBe(1);
  });

  // 8. empty catalog handled safely
  it('8. handles an empty catalog safely without throwing', () => {
    const pools = adaptMetconCandidates([]);
    expect(pools.cardioCandidates).toEqual([]);
    expect(pools.functionalCandidates).toEqual([]);
    expect(pools.allEligibleCandidates).toEqual([]);
    expect(pools.excludedVariantsCount).toBe(0);
  });

  // 9. strict scalePrescriptionForDuration (returns null on invalid ranges or durations)
  it('9. scalePrescriptionForDuration returns null for invalid ranges or durations without fallbacks', () => {
    const validRange = { unit: 'ripetizioni' as const, min: 10, max: 20 };
    expect(scalePrescriptionForDuration(validRange, 9)).toBe(10);
    expect(scalePrescriptionForDuration(validRange, 12)).toBe(15);
    expect(scalePrescriptionForDuration(validRange, 15)).toBe(20);

    // Invalid ranges returning null
    expect(scalePrescriptionForDuration({ unit: 'ripetizioni', min: 20, max: 10 }, 12)).toBeNull();
    expect(scalePrescriptionForDuration({ unit: 'ripetizioni', min: -5, max: 10 }, 12)).toBeNull();
    expect(scalePrescriptionForDuration({ unit: 'ripetizioni', min: 0, max: 10 }, 12)).toBeNull();
    expect(scalePrescriptionForDuration({ unit: 'ripetizioni', min: NaN, max: 20 }, 12)).toBeNull();
    expect(scalePrescriptionForDuration({ unit: 'ripetizioni', min: 10, max: Infinity }, 12)).toBeNull();

    // Invalid durations returning null
    expect(scalePrescriptionForDuration(validRange, 0)).toBeNull();
    expect(scalePrescriptionForDuration(validRange, -5)).toBeNull();
    expect(scalePrescriptionForDuration(validRange, NaN)).toBeNull();
    expect(scalePrescriptionForDuration(validRange, Infinity)).toBeNull();
  });

  // 10. no automatic loads assigned
  it('10. ensures generated movement items have no automatic default weights (weightKg is undefined)', () => {
    const generated = generateRandomMetcon({ variants: INITIAL_EXERCISE_VARIANTS });
    if (generated.status === 'complete') {
      for (const m of generated.allMovements) {
        expect(m.weightKg).toBeUndefined();
      }
    }
  });

  // 11. cardio separation & missing_cardio status
  it('11. returns status "missing_cardio" without functional substitution when cardio pool is empty', () => {
    const functionalOnly = INITIAL_EXERCISE_VARIANTS.filter(
      v => v.category !== 'cardio' && v.primaryPattern !== 'cyclic_cardio'
    );
    const generated = generateRandomMetcon({ variants: functionalOnly });

    expect(generated.status).toBe('missing_cardio');
    expect(generated.cardioMovement).toBeUndefined();
    expect(generated.allMovements).toEqual([]);

    expect(() => toMetconResultLog(generated)).toThrowError(/incompleto/);
    expect(() => toMetconConfig(generated)).toThrowError(/incompleto/);
  });

  // 12. global unicity of variants in allMovements
  it('12. guarantees absolute global unicity (0 duplicate variantIds) in generated metcon allMovements', () => {
    for (let i = 0; i < 30; i++) {
      const generated = generateRandomMetcon({ variants: INITIAL_EXERCISE_VARIANTS });
      if (generated.status === 'complete') {
        const ids = generated.allMovements.map(m => m.variantId).filter(Boolean);
        const uniqueIds = new Set(ids);
        expect(ids.length).toBe(uniqueIds.size);
      }
    }
  });

  // 13. bodyweight-only filter integrity
  it('13. strictly uses equipment === "corpo libero" for bodyweight filter', () => {
    const poolsBw = adaptMetconCandidates(INITIAL_EXERCISE_VARIANTS, { bodyweightOnly: true });
    expect(poolsBw.allEligibleCandidates.length).toBeGreaterThan(0);
    for (const cand of poolsBw.allEligibleCandidates) {
      expect(cand.equipment).toBe('corpo libero');
      expect(cand.isBodyweight).toBe(true);
      expect(isCandidateBodyweight(cand.variant)).toBe(true);
    }
  });
});
