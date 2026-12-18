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
import { createMetconInventoryFromPreset } from '../utils/metconInventory';

const fullGymInventory = createMetconInventoryFromPreset('full_gym');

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
    const generated = generateRandomMetcon({
      variants: INITIAL_EXERCISE_VARIANTS,
      inventory: fullGymInventory
    });
    expect(generated.status).toBe('complete');
    for (const m of generated.allMovements) {
      expect(m.weightKg).toBeUndefined();
    }
  });

  // 11. cardio separation & missing_cardio status
  it('11. returns status "missing_cardio" when cardioPolicy is required and cardio pool is empty, and supports functional-only under prefer_if_available', () => {
    const functionalOnly = INITIAL_EXERCISE_VARIANTS.filter(
      v => v.category !== 'cardio' && v.primaryPattern !== 'cyclic_cardio'
    );
    const generatedRequired = generateRandomMetcon({
      variants: functionalOnly,
      inventory: fullGymInventory,
      cardioPolicy: 'required'
    });

    expect(generatedRequired.status).toBe('missing_cardio');
    expect(generatedRequired.cardioMovement).toBeUndefined();
    expect(generatedRequired.allMovements).toEqual([]);

    expect(() => toMetconResultLog(generatedRequired)).toThrowError(/incompleto/);
    expect(() => toMetconConfig(generatedRequired)).toThrowError(/incompleto/);

    const generatedPrefer = generateRandomMetcon({
      variants: functionalOnly,
      inventory: fullGymInventory
    });
    expect(generatedPrefer.status).toBe('complete');
    expect(generatedPrefer.cardioMovement).toBeUndefined();
    expect(generatedPrefer.functionalMovements.length).toBeGreaterThanOrEqual(2);
  });

  // 12. global unicity of variants in allMovements
  it('12. guarantees absolute global unicity (0 duplicate variantIds) in generated metcon allMovements', () => {
    for (let i = 0; i < 30; i++) {
      const generated = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory
      });
      if (generated.status === 'complete') {
        const ids = generated.allMovements.map(m => m.variantId).filter(Boolean);
        const uniqueIds = new Set(ids);
        expect(ids.length).toBe(uniqueIds.size);
      }
    }
  });

  // 13. bodyweight-only filter integrity
  it('13. strictly uses metconMetadata.loadMode === "none" for bodyweight filter instead of equipment string', () => {
    const poolsBw = adaptMetconCandidates(INITIAL_EXERCISE_VARIANTS, { bodyweightOnly: true });
    expect(poolsBw.allEligibleCandidates.length).toBeGreaterThan(0);
    for (const cand of poolsBw.allEligibleCandidates) {
      expect(cand.metadata.loadMode).toBe('none');
      expect(cand.isBodyweight).toBe(true);
      expect(isCandidateBodyweight(cand.variant)).toBe(true);
    }
  });
});

import {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  createBackupExport,
  validateAndParseBackup
} from '../utils/backupService';
import { DEFAULT_WEEKLY_ROUTINES } from '../data/defaultProgram';
import {
  MetconMovementItem,
  MetconPrescriptionUnit,
  WorkoutRoutine,
  WorkoutSessionLog
} from '../types/workout';
import type { GeneratedMetcon } from '../utils/metconGenerator';

describe('FASE M.1.1a.3 — prescriptionUnit in MetconMovementItem, Generator, Conversions & Backup', () => {
  const baseFunctionalA = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'air_squat')!;
  const baseFunctionalB = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'push_up')!;
  const baseCardio = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'air_bike')!;

  function makeCardioWithSinglePrescription(
    unit: MetconPrescriptionUnit,
    min: number,
    max: number,
    customName = 'Cardio Test Station'
  ): ExerciseVariant {
    return {
      ...baseCardio,
      id: `test_cardio_${unit}`,
      name: customName,
      metconMetadata: {
        ...baseCardio.metconMetadata!,
        prescriptions: [{ unit, min, max }]
      }
    };
  }

  it('1. populates prescriptionUnit for generated cardio movements across all four M.1 units', () => {
    const units: Array<{ unit: MetconPrescriptionUnit; min: number; max: number }> = [
      { unit: 'calorie', min: 10, max: 20 },
      { unit: 'metri', min: 200, max: 400 },
      { unit: 'secondi', min: 30, max: 60 },
      { unit: 'ripetizioni', min: 20, max: 40 }
    ];

    for (const spec of units) {
      // Name intentionally misleading to prove prescriptionUnit comes from M.1 range, not text
      const cardioVariant = makeCardioWithSinglePrescription(
        spec.unit,
        spec.min,
        spec.max,
        'Station X (calorie/metri)'
      );
      const generated = generateRandomMetcon({
        durationMin: 12,
        functionalCount: 2,
        variants: [cardioVariant, baseFunctionalA, baseFunctionalB],
        inventory: fullGymInventory
      });

      expect(generated.status).toBe('complete');
      expect(generated.cardioMovement).toBeDefined();
      expect(generated.cardioMovement!.prescriptionUnit).toBe(spec.unit);

      if (spec.unit === 'calorie') {
        expect(generated.cardioMovement!.caloriesKcal).toBeGreaterThan(0);
        expect(generated.cardioMovement!.distanceMeters).toBeUndefined();
        expect(generated.cardioMovement!.repsNum).toBeUndefined();
      } else if (spec.unit === 'metri') {
        expect(generated.cardioMovement!.distanceMeters).toBeGreaterThan(0);
        expect(generated.cardioMovement!.caloriesKcal).toBeUndefined();
        expect(generated.cardioMovement!.repsNum).toBeUndefined();
      } else if (spec.unit === 'ripetizioni') {
        expect(generated.cardioMovement!.repsNum).toBeGreaterThan(0);
        expect(generated.cardioMovement!.caloriesKcal).toBeUndefined();
        expect(generated.cardioMovement!.distanceMeters).toBeUndefined();
      } else {
        expect(generated.cardioMovement!.repsNum).toBeUndefined();
        expect(generated.cardioMovement!.caloriesKcal).toBeUndefined();
        expect(generated.cardioMovement!.distanceMeters).toBeUndefined();
      }

      for (const fnMov of generated.functionalMovements) {
        expect(fnMov.prescriptionUnit).toBeDefined();
      }
    }
  });

  it('2. preserves prescriptionUnit in toMetconConfig and toMetconResultLog without mutating source', () => {
    const cardioVariant = makeCardioWithSinglePrescription('secondi', 40, 60);
    const generated = generateRandomMetcon({
      durationMin: 12,
      functionalCount: 2,
      variants: [cardioVariant, baseFunctionalA, baseFunctionalB],
      inventory: fullGymInventory
    });

    expect(generated.status).toBe('complete');
    const config = toMetconConfig(generated);
    const resultLog = toMetconResultLog(generated);

    expect(config.movements).toHaveLength(generated.allMovements.length);
    expect(resultLog.movements).toHaveLength(generated.allMovements.length);
    expect(config.movements[0].prescriptionUnit).toBe('secondi');
    expect(resultLog.movements[0].prescriptionUnit).toBe('secondi');
    expect(config.movements.map(m => m.prescriptionUnit)).toEqual(
      generated.allMovements.map(m => m.prescriptionUnit)
    );
    expect(resultLog.movements.map(m => m.prescriptionUnit)).toEqual(
      generated.allMovements.map(m => m.prescriptionUnit)
    );
  });

  it('3. preserves legacy movements without prescriptionUnit and never infers it retroactively', () => {
    const legacyCardio: MetconMovementItem = {
      variantId: 'air_bike',
      name: 'Air bike',
      repsOrDist: '15 calorie',
      caloriesKcal: 15
    };
    const legacyFunctional: MetconMovementItem = {
      variantId: 'air_squat',
      name: 'Air squat',
      repsOrDist: '20 ripetizioni',
      repsNum: 20
    };
    const legacyPlank: MetconMovementItem = {
      variantId: 'plank_isometrico',
      name: 'Plank',
      repsOrDist: '45 sec'
    };

    const legacyGen: GeneratedMetcon = {
      id: 'legacy_gen_1',
      title: "AMRAP 10'",
      type: 'amrap',
      durationMin: 10,
      timeCapSec: 600,
      cardioMovement: legacyCardio,
      functionalMovements: [legacyFunctional, legacyPlank],
      allMovements: [legacyCardio, legacyFunctional, legacyPlank],
      instructions: 'Legacy test',
      status: 'complete'
    };

    const config = toMetconConfig(legacyGen);
    const log = toMetconResultLog(legacyGen);

    for (const m of [...config.movements, ...log.movements]) {
      expect(m.prescriptionUnit).toBeUndefined();
      expect('prescriptionUnit' in m).toBe(false);
    }
    expect(config.movements[0].caloriesKcal).toBe(15);
    expect(log.movements[1].repsNum).toBe(20);
  });

  it('4. roundtrips both structured and legacy MetconMovementItem objects cleanly through backupService', () => {
    const routineWithBoth: WorkoutRoutine = {
      ...DEFAULT_WEEKLY_ROUTINES[0],
      id: 'routine_metcon_unit_test',
      metcon: {
        id: 'mc_unit_test',
        title: 'Metcon Backup Roundtrip',
        type: 'amrap',
        durationSec: 600,
        timeCapSec: 600,
        instructions: 'Test backup',
        movements: [
          {
            variantId: 'skierg',
            name: 'SkiErg Concept2',
            repsOrDist: '250 metri',
            prescriptionUnit: 'metri',
            distanceMeters: 250
          },
          {
            name: 'Movimento Legacy',
            repsOrDist: '12 calorie',
            caloriesKcal: 12
          }
        ]
      }
    };

    const sessionWithBoth: WorkoutSessionLog = {
      id: 'sess_metcon_unit_test',
      routineId: routineWithBoth.id,
      routineTitle: routineWithBoth.title,
      date: '2026-12-16T10:00:00.000Z',
      startTime: 1_797_415_200_000,
      endTime: 1_797_416_000_000,
      durationSec: 800,
      completed: true,
      exerciseLogs: [],
      totalActualRestSec: 0,
      averageRestSec: 0,
      restPeriods: [],
      metconLog: {
        title: 'Metcon Log Roundtrip',
        type: 'for_time',
        roundsCompleted: 3,
        partialReps: 0,
        elapsedTimeSec: 540,
        sensations: 'Ok',
        movements: [
          {
            variantId: 'plank_isometrico',
            name: 'Plank',
            repsOrDist: '45 sec',
            prescriptionUnit: 'secondi'
          },
          {
            name: 'Legacy Squat',
            repsOrDist: '15 rip',
            repsNum: 15
          }
        ]
      }
    };

    const exportRes = createBackupExport({
      routines: [routineWithBoth],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      sessionLogs: [sessionWithBoth],
      activeSession: null,
      userProfile: { gender: 'uomo', weightKg: 75, heightCm: 178, age: 30 },
      preferences: { uiTheme: 'dark', playedVolleyballFriday: false, prsResetAt: null },
      progressions: { activeProgression: null }
    });

    expect(exportRes.ok).toBe(true);
    if (!exportRes.ok) return;

    const backupDefaults = {
      userProfile: { gender: 'uomo' as const, weightKg: 75, heightCm: 178, age: 30 },
      uiTheme: 'dark' as const,
      playedVolleyballFriday: false,
      prsResetAt: null
    };

    const parsedRes = validateAndParseBackup(exportRes.json, backupDefaults);
    expect(parsedRes.ok).toBe(true);
    if (!parsedRes.ok) return;

    const restoredRoutineMovs = parsedRes.payload.backup.data.routines[0].metcon!.movements;
    expect(restoredRoutineMovs[0].prescriptionUnit).toBe('metri');
    expect(restoredRoutineMovs[1].prescriptionUnit).toBeUndefined();
    expect(restoredRoutineMovs[1].caloriesKcal).toBe(12);

    const restoredSessionMovs = parsedRes.payload.backup.data.sessionLogs[0].metconLog!.movements;
    expect(restoredSessionMovs[0].prescriptionUnit).toBe('secondi');
    expect(restoredSessionMovs[1].prescriptionUnit).toBeUndefined();
    expect(restoredSessionMovs[1].repsNum).toBe(15);

    // Invalid prescriptionUnit in backup should be rejected cleanly
    const invalidBackupObj = {
      format: BACKUP_FORMAT,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      appVersion: '0.0.0',
      exportedAt: '2026-12-16T10:00:00.000Z',
      data: {
        ...exportRes.backup.data,
        routines: [
          {
            ...routineWithBoth,
            metcon: {
              ...routineWithBoth.metcon!,
              movements: [{ name: 'Bad', repsOrDist: '10', prescriptionUnit: 'litri' }]
            }
          }
        ]
      }
    };
    const invalidRes = validateAndParseBackup(JSON.stringify(invalidBackupObj), backupDefaults);
    expect(invalidRes.ok).toBe(false);
    if (!invalidRes.ok) {
      expect(invalidRes.code).toBe('VALIDATION_ERROR');
    }
  });
});
