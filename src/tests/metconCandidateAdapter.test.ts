import { describe, expect, it } from 'vitest';
import {
  adaptMetconCandidates,
  formatPrescriptionLabel,
  isCandidateBodyweight,
  scalePrescriptionForDuration,
  DEFAULT_METCON_WEIGHTS,
  DEFAULT_METCON_NOTES
} from '../utils/metconCandidateAdapter';
import {
  generateRandomMetcon,
  toMetconConfig,
  toMetconResultLog
} from '../utils/metconGenerator';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { ExerciseVariant } from '../types/workout';

describe('FASE M.1.1a — MetconCandidateAdapter & Generator Integration', () => {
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
    expect(thruster!.defaultWeightKg).toBe(35);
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
    // power_clean_bilanciere has allowedFormats: ['for_time', 'rounds_cap']
    const poolsForTime = adaptMetconCandidates(INITIAL_EXERCISE_VARIANTS, {
      allowConditional: true,
      format: 'for_time'
    });
    expect(poolsForTime.allEligibleCandidates.some(c => c.variantId === 'power_clean_bilanciere')).toBe(true);

    // format 'tabata' is NOT in allowedFormats for power_clean_bilanciere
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
    expect(pools.powerOverheadCandidates).toEqual([]);
    expect(pools.hipsLegsCandidates).toEqual([]);
    expect(pools.gymnasticsCoreCandidates).toEqual([]);
    expect(pools.allEligibleCandidates).toEqual([]);
    expect(pools.excludedVariantsCount).toBe(0);
  });

  // 9. absence of cardio candidates handled safely
  it('9. handles absence of cardio candidates safely', () => {
    const functionalOnly = INITIAL_EXERCISE_VARIANTS.filter(
      v => v.category !== 'cardio' && v.primaryPattern !== 'cyclic_cardio'
    );
    const pools = adaptMetconCandidates(functionalOnly);

    expect(pools.cardioCandidates).toEqual([]);
    expect(pools.functionalCandidates.length).toBeGreaterThan(0);
    expect(pools.allEligibleCandidates.length).toBe(pools.functionalCandidates.length);
  });

  // 10. absence of functional candidates handled safely
  it('10. handles absence of functional candidates safely', () => {
    const cardioOnly = INITIAL_EXERCISE_VARIANTS.filter(
      v => v.category === 'cardio' || v.primaryPattern === 'cyclic_cardio'
    );
    const pools = adaptMetconCandidates(cardioOnly);

    expect(pools.functionalCandidates).toEqual([]);
    expect(pools.cardioCandidates.length).toBeGreaterThan(0);
    expect(pools.allEligibleCandidates.length).toBe(pools.cardioCandidates.length);
  });

  // 11. bodyweight filter using equipment
  it('11. strictly uses equipment === "corpo libero" for bodyweight filter, excluding bar/box/weights', () => {
    const poolsBw = adaptMetconCandidates(INITIAL_EXERCISE_VARIANTS, { bodyweightOnly: true });

    expect(poolsBw.allEligibleCandidates.length).toBeGreaterThan(0);
    for (const cand of poolsBw.allEligibleCandidates) {
      expect(cand.equipment).toBe('corpo libero');
      expect(cand.isBodyweight).toBe(true);
      expect(isCandidateBodyweight(cand.variant)).toBe(true);
    }

    // Verify variants requiring pullup bar or plyo box or weights are excluded
    const excludedEquipmentIds = [
      'trazioni_sbarra', // equipment: sbarra
      'toes_to_bar',     // equipment: sbarra
      'box_jump',        // equipment: box_plyo
      'thruster_manubri',// equipment: manubrio
      'kb_swing_usa',    // equipment: kettlebell
      'air_bike'         // equipment: air_bike
    ];

    for (const id of excludedEquipmentIds) {
      expect(poolsBw.allEligibleCandidates.some(c => c.variantId === id)).toBe(false);
    }
  });

  // 12. prescriptions for different units
  it('12. scales and formats prescriptions correctly across units (ripetizioni, calorie, metri, secondi)', () => {
    // Reps scaling
    const repsRange = { unit: 'ripetizioni' as const, min: 10, max: 20 };
    expect(scalePrescriptionForDuration(repsRange, 9)).toBe(10);
    expect(scalePrescriptionForDuration(repsRange, 12)).toBe(15);
    expect(scalePrescriptionForDuration(repsRange, 15)).toBe(20);
    expect(formatPrescriptionLabel('ripetizioni', 15)).toBe('15 rip');
    expect(formatPrescriptionLabel('ripetizioni', 15, 20)).toBe('15 rip (20 kg)');

    // Calories scaling
    const calRange = { unit: 'calorie' as const, min: 10, max: 22 };
    expect(scalePrescriptionForDuration(calRange, 9)).toBe(10);
    expect(scalePrescriptionForDuration(calRange, 15)).toBe(22);
    expect(formatPrescriptionLabel('calorie', 16)).toBe('16 calorie');

    // Meters scaling (rounded to 25m)
    const metersRange = { unit: 'metri' as const, min: 200, max: 500 };
    expect(scalePrescriptionForDuration(metersRange, 9)).toBe(200);
    expect(scalePrescriptionForDuration(metersRange, 12)).toBe(350);
    expect(scalePrescriptionForDuration(metersRange, 15)).toBe(500);
    expect(formatPrescriptionLabel('metri', 400)).toBe('400 metri');

    // Seconds scaling
    const secRange = { unit: 'secondi' as const, min: 20, max: 60 };
    expect(scalePrescriptionForDuration(secRange, 9)).toBe(20);
    expect(scalePrescriptionForDuration(secRange, 15)).toBe(60);
    expect(formatPrescriptionLabel('secondi', 30)).toBe('30 sec');
  });

  // 13. previously orphan IDs not present
  it('13. ensures old orphan template IDs (mountain_climbers_cardio, walking_lunges_bw) never appear in adapted candidates', () => {
    const pools = adaptMetconCandidates(INITIAL_EXERCISE_VARIANTS);
    const candidateIds = new Set(pools.allEligibleCandidates.map(c => c.variantId));

    expect(candidateIds.has('mountain_climbers_cardio')).toBe(false);
    expect(candidateIds.has('walking_lunges_bw')).toBe(false);
  });

  // 14. no selection of variants not in catalog
  it('14. ensures generated metcon movements only contain variantIds from the provided catalog', () => {
    const validCatalogIds = new Set(INITIAL_EXERCISE_VARIANTS.map(v => v.id));

    for (let i = 0; i < 20; i++) {
      const generated = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        durationMin: 12
      });

      for (const m of generated.allMovements) {
        if (m.variantId) {
          expect(validCatalogIds.has(m.variantId)).toBe(true);
        }
      }
    }
  });

  // 15. dynamic variants from WorkoutContext used properly
  it('15. supports dynamic custom variants passed through options.variants', () => {
    const customEligible: ExerciseVariant = {
      id: 'custom_db_thruster_heavy',
      name: 'Custom Heavy DB Thruster',
      parentPattern: 'thrust',
      category: 'fondamentale',
      muscleGroup: 'full',
      equipment: 'manubri',
      defaultUnit: 'kg',
      progressionRule: 'linear',
      isDefaultInPdf: false,
      primaryPattern: 'squat',
      secondaryPatterns: ['push_vertical'],
      secondaryMuscles: ['spalle', 'glutei'],
      metconMetadata: {
        jointImpact: 'moderate',
        lumbarLoad: 'moderate',
        axialLoad: 'moderate',
        technicalComplexity: 'intermediate',
        eligibility: 'eligible',
        prescriptions: [
          { unit: 'ripetizioni', min: 8, max: 12 }
        ]
      }
    };

    const combined = [...INITIAL_EXERCISE_VARIANTS, customEligible];
    const pools = adaptMetconCandidates(combined);

    const found = pools.allEligibleCandidates.find(c => c.variantId === 'custom_db_thruster_heavy');
    expect(found).toBeDefined();
    expect(found!.name).toBe('Custom Heavy DB Thruster');
    expect(found!.primaryPattern).toBe('squat');
  });

  // Additional generator resilience and consistency tests
  it('handles completely empty variant list without crashing, returning safe fallback', () => {
    const generated = generateRandomMetcon({ variants: [] });
    expect(generated.id).toBeTruthy();
    expect(generated.title).toContain('Metcon');
    expect(generated.allMovements.length).toBeGreaterThan(0);
    expect(generated.instructions).toContain('Nessun esercizio disponibile');

    const config = toMetconConfig(generated);
    expect(config.title).toBe(generated.title);

    const resultLog = toMetconResultLog(generated);
    expect(resultLog.title).toBe(generated.title);
  });

  it('generates well-structured bodyweight-only Metcons with valid equipment', () => {
    for (let i = 0; i < 10; i++) {
      const generated = generateRandomMetcon({
        bodyweightOnly: true,
        durationMin: 10
      });

      expect(generated.title).toContain('Corpo libero');
      expect(generated.allMovements.length).toBeGreaterThanOrEqual(3);

      for (const m of generated.allMovements) {
        if (m.variantId) {
          const variant = INITIAL_EXERCISE_VARIANTS.find(v => v.id === m.variantId);
          expect(variant).toBeDefined();
          expect(variant!.equipment).toBe('corpo libero');
        }
      }
    }
  });
});
