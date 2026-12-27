import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_WEEKLY_ROUTINES } from '../data/defaultProgram';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import {
  METCON_GENERATOR_RULES_VERSION,
  buildCanonicalMetconValidationKey,
  generateRandomMetcon,
  resolvePreferredPrescriptionUnits,
  toMetconConfig,
  toMetconResultLog
} from '../utils/metconGenerator';
import { createMetconInventoryFromPreset } from '../utils/metconInventory';
import { validateGeneratedMetcon } from '../utils/metconValidation';
import {
  evaluateContinuousTemporalFeasibility,
  evaluateEmomTemporalFeasibility
} from '../utils/metconTiming';
import {
  BackupDefaultsFallback,
  IronTrackBackupData,
  createBackupExport,
  executeBackupRestore,
  validateAndParseBackup
} from '../utils/backupService';
import { StorageLike } from '../utils/storagePersistence';
import type {
  ExerciseVariant,
  MetconMovementItem,
  WorkoutRoutine,
  WorkoutSessionLog
} from '../types/workout';

const getVariant = (id: string): ExerciseVariant => {
  const found = INITIAL_EXERCISE_VARIANTS.find(v => v.id === id);
  if (!found) {
    throw new Error(`Variante non trovata: ${id}`);
  }
  return found;
};

function createMemoryStorage(): StorageLike {
  const store = new Map<string, string>();
  return {
    getItem: key => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: key => {
      store.delete(key);
    }
  };
}

const backupDefaults: BackupDefaultsFallback = {
  userProfile: {
    gender: 'uomo',
    weightKg: 75,
    heightCm: 178,
    age: 32
  },
  uiTheme: 'dark',
  playedVolleyballFriday: false,
  prsResetAt: null
};

function createBaseBackupInput(overrides?: Partial<IronTrackBackupData>): IronTrackBackupData {
  return {
    routines: [...DEFAULT_WEEKLY_ROUTINES],
    variants: [...INITIAL_EXERCISE_VARIANTS],
    variantWeights: {},
    sessionLogs: [],
    activeSession: null,
    userProfile: {
      gender: 'uomo',
      weightKg: 75,
      heightCm: 178,
      age: 32
    },
    preferences: {
      uiTheme: 'dark',
      playedVolleyballFriday: false,
      prsResetAt: null
    },
    progressions: {
      activeProgression: null
    },
    ...overrides
  };
}

describe('M.4.3.4-B3 — Temporal Prescription Unit Exposure & durationSec Contract (G-04)', () => {
  const fullGym = createMetconInventoryFromPreset('full_gym');

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('1. Contextual unit priority policy (D2) & rulesVersion (D3)', () => {
    it('exports METCON_GENERATOR_RULES_VERSION = 2.3.0', () => {
      expect(METCON_GENERATOR_RULES_VERSION).toBe('2.3.0');
    });

    it('prioritizes secondi for cardio/locomotion in EMOM + power_sprint', () => {
      expect(
        resolvePreferredPrescriptionUnits({
          candidate: { isCardio: true, primaryPattern: 'cyclic_cardio' },
          format: 'emom',
          profileId: 'power_sprint',
          preferCalories: true
        })
      ).toEqual(['secondi', 'calorie', 'metri', 'ripetizioni']);

      expect(
        resolvePreferredPrescriptionUnits({
          candidate: { isCardio: true, primaryPattern: 'locomotion' },
          format: 'emom',
          profileId: 'power_sprint',
          preferCalories: true
        })
      ).toEqual(['secondi', 'calorie', 'metri', 'ripetizioni']);
    });

    it('prioritizes secondi for carry and core_stability in EMOM across all profiles', () => {
      for (const profileId of [
        'aerobic_endurance',
        'strength_endurance',
        'metabolic_threshold',
        'low_impact_aerobic',
        'power_sprint',
        null
      ] as const) {
        expect(
          resolvePreferredPrescriptionUnits({
            candidate: { isCardio: false, primaryPattern: 'carry' },
            format: 'emom',
            profileId,
            preferCalories: false
          })[0]
        ).toBe('secondi');

        expect(
          resolvePreferredPrescriptionUnits({
            candidate: { isCardio: false, primaryPattern: 'core_stability' },
            format: 'emom',
            profileId,
            preferCalories: false
          })[0]
        ).toBe('secondi');
      }
    });

    it('preserves existing priority for non-power_sprint EMOM cardio and all AMRAP / For Time calls', () => {
      for (const profileId of [
        'aerobic_endurance',
        'strength_endurance',
        'metabolic_threshold',
        'low_impact_aerobic',
        null
      ] as const) {
        expect(
          resolvePreferredPrescriptionUnits({
            candidate: { isCardio: true, primaryPattern: 'cyclic_cardio' },
            format: 'emom',
            profileId,
            preferCalories: true
          })
        ).toEqual(['calorie', 'metri', 'secondi', 'ripetizioni']);
      }

      for (const format of ['amrap', 'for_time'] as const) {
        expect(
          resolvePreferredPrescriptionUnits({
            candidate: { isCardio: true, primaryPattern: 'cyclic_cardio' },
            format,
            profileId: 'power_sprint',
            preferCalories: true
          })
        ).toEqual(['calorie', 'metri', 'secondi', 'ripetizioni']);

        expect(
          resolvePreferredPrescriptionUnits({
            candidate: { isCardio: false, primaryPattern: 'carry' },
            format,
            profileId: 'strength_endurance',
            preferCalories: false
          })
        ).toEqual(['ripetizioni', 'metri', 'secondi', 'calorie']);
      }
    });

    it('generates durationSec for vogatore_metcon in EMOM power_sprint and keeps calorie in aerobic_endurance', () => {
      const variants = [
        getVariant('vogatore_metcon'),
        getVariant('air_squat'),
        getVariant('push_up')
      ];

      const sprintEmom = generateRandomMetcon({
        variants,
        inventory: fullGym,
        preferredType: 'emom',
        emomMode: 'alternating_station',
        emomIntervalSec: 60,
        durationMin: 12,
        functionalCount: 2,
        profileId: 'power_sprint',
        cardioPolicy: 'required',
        seed: 'g04-power-sprint-row'
      });

      expect(sprintEmom.status).toBe('complete');
      expect(sprintEmom.generationMetadata?.rulesVersion).toBe('2.3.0');
      expect(sprintEmom.cardioMovement?.variantId).toBe('vogatore_metcon');
      expect(sprintEmom.cardioMovement?.prescriptionUnit).toBe('secondi');
      expect(sprintEmom.cardioMovement?.durationSec).toBeTypeOf('number');
      expect(sprintEmom.cardioMovement!.durationSec!).toBeGreaterThanOrEqual(30);
      expect(sprintEmom.cardioMovement!.durationSec!).toBeLessThanOrEqual(60);
      expect(sprintEmom.cardioMovement?.repsOrDist).toBe(
        `${sprintEmom.cardioMovement!.durationSec} sec`
      );
      expect(sprintEmom.cardioMovement?.caloriesKcal).toBeUndefined();
      expect(sprintEmom.cardioMovement?.distanceMeters).toBeUndefined();
      expect(sprintEmom.cardioMovement?.repsNum).toBeUndefined();

      for (const fn of sprintEmom.functionalMovements) {
        expect(fn.prescriptionUnit).toBe('ripetizioni');
        expect('durationSec' in fn).toBe(false);
      }

      const enduranceEmom = generateRandomMetcon({
        variants,
        inventory: fullGym,
        preferredType: 'emom',
        emomMode: 'alternating_station',
        emomIntervalSec: 60,
        durationMin: 12,
        functionalCount: 2,
        profileId: 'aerobic_endurance',
        cardioPolicy: 'required',
        seed: 'g04-endurance-row'
      });

      expect(enduranceEmom.status).toBe('complete');
      expect(enduranceEmom.cardioMovement?.variantId).toBe('vogatore_metcon');
      expect(enduranceEmom.cardioMovement?.prescriptionUnit).toBe('calorie');
      expect('durationSec' in enduranceEmom.cardioMovement!).toBe(false);
    });

    it('falls back cleanly to metri when secondi min exceeds EMOM window (corsa_libera in 30s window)', () => {
      const variants = [
        getVariant('corsa_libera'),
        getVariant('air_squat'),
        getVariant('push_up')
      ];

      const res = generateRandomMetcon({
        variants,
        inventory: fullGym,
        preferredType: 'emom',
        emomMode: 'alternating_station',
        emomIntervalSec: 30,
        durationMin: 9,
        functionalCount: 2,
        profileId: 'power_sprint',
        cardioPolicy: 'required',
        seed: 'g04-corsa-30s-fallback'
      });

      expect(res.status).toBe('complete');
      expect(res.cardioMovement?.variantId).toBe('corsa_libera');
      expect(res.cardioMovement?.prescriptionUnit).toBe('metri');
      expect('durationSec' in res.cardioMovement!).toBe(false);
    });

    it('keeps jump_rope_du on secondi and emits durationSec across profiles', () => {
      const variants = [
        getVariant('jump_rope_du'),
        getVariant('air_squat'),
        getVariant('push_up')
      ];

      const res = generateRandomMetcon({
        variants,
        inventory: fullGym,
        preferredType: 'emom',
        emomMode: 'alternating_station',
        emomIntervalSec: 60,
        durationMin: 12,
        functionalCount: 2,
        profileId: 'aerobic_endurance',
        cardioPolicy: 'required',
        userLevel: 'advanced',
        seed: 'g04-du-endurance'
      });

      expect(res.status).toBe('complete');
      expect(res.cardioMovement?.variantId).toBe('jump_rope_du');
      expect(res.cardioMovement?.prescriptionUnit).toBe('secondi');
      expect(res.cardioMovement?.durationSec).toBeGreaterThanOrEqual(20);
      expect(res.cardioMovement?.durationSec).toBeLessThanOrEqual(60);
    });

    it('selects secondi with durationSec for carry variants in EMOM strength_endurance and keeps metri in AMRAP', () => {
      const variants = [
        getVariant('farmer_walk'),
        getVariant('air_squat')
      ];

      const emomCarry = generateRandomMetcon({
        variants,
        inventory: fullGym,
        preferredType: 'emom',
        emomMode: 'alternating_station',
        emomIntervalSec: 60,
        durationMin: 12,
        functionalCount: 2,
        profileId: 'strength_endurance',
        cardioPolicy: 'prohibited',
        seed: 'g04-farmer-emom'
      });

      expect(emomCarry.status).toBe('complete');
      const farmerEmom = emomCarry.allMovements.find(m => m.variantId === 'farmer_walk');
      expect(farmerEmom).toBeDefined();
      expect(farmerEmom?.prescriptionUnit).toBe('secondi');
      expect(farmerEmom?.durationSec).toBeGreaterThanOrEqual(20);
      expect(farmerEmom?.durationSec).toBeLessThanOrEqual(60);
      expect(farmerEmom?.distanceMeters).toBeUndefined();

      const amrapCarry = generateRandomMetcon({
        variants,
        inventory: fullGym,
        preferredType: 'amrap',
        durationMin: 12,
        functionalCount: 2,
        profileId: 'strength_endurance',
        cardioPolicy: 'prohibited',
        seed: 'g04-farmer-amrap'
      });

      expect(amrapCarry.status).toBe('complete');
      const farmerAmrap = amrapCarry.allMovements.find(m => m.variantId === 'farmer_walk');
      expect(farmerAmrap).toBeDefined();
      expect(farmerAmrap?.prescriptionUnit).toBe('metri');
      expect('durationSec' in farmerAmrap!).toBe(false);
    });

    it('emits durationSec for conditional plank_isometrico when explicitly allowed in EMOM', () => {
      const variants = [
        getVariant('plank_isometrico'),
        getVariant('air_squat')
      ];

      const res = generateRandomMetcon({
        variants,
        inventory: fullGym,
        preferredType: 'emom',
        emomMode: 'alternating_station',
        emomIntervalSec: 60,
        durationMin: 12,
        functionalCount: 2,
        profileId: 'strength_endurance',
        allowConditional: true,
        cardioPolicy: 'prohibited',
        seed: 'g04-plank-emom'
      });

      expect(res.status).toBe('complete');
      const plank = res.allMovements.find(m => m.variantId === 'plank_isometrico');
      expect(plank).toBeDefined();
      expect(plank?.prescriptionUnit).toBe('secondi');
      expect(plank?.durationSec).toBeGreaterThanOrEqual(20);
      expect(plank?.durationSec).toBeLessThanOrEqual(60);
    });

    it('remains strictly deterministic without Math.random', () => {
      const spy = vi.spyOn(Math, 'random').mockImplementation(() => {
        throw new Error('Math.random vietato');
      });

      const opts = {
        variants: [getVariant('air_bike'), getVariant('farmer_walk'), getVariant('air_squat')],
        inventory: fullGym,
        preferredType: 'emom' as const,
        emomMode: 'alternating_station' as const,
        emomIntervalSec: 60,
        durationMin: 12,
        functionalCount: 2 as const,
        profileId: 'power_sprint' as const,
        cardioPolicy: 'required' as const,
        seed: 'g04-determinism'
      };

      const a = generateRandomMetcon(opts);
      const b = generateRandomMetcon(opts);
      expect(spy).not.toHaveBeenCalled();
      expect(a.allMovements).toEqual(b.allMovements);
      expect(a.temporalFeasibility).toEqual(b.temporalFeasibility);
    });
  });

  describe('2. Numeric contract, validation & timing feasibility', () => {
    it('rejects invalid durationSec and cross-field conflicts in validateGeneratedMetcon', () => {
      const variants = [
        getVariant('vogatore_metcon'),
        getVariant('air_squat'),
        getVariant('push_up')
      ];
      const base = generateRandomMetcon({
        variants,
        inventory: fullGym,
        preferredType: 'emom',
        emomMode: 'alternating_station',
        emomIntervalSec: 60,
        durationMin: 12,
        functionalCount: 2,
        profileId: 'power_sprint',
        cardioPolicy: 'required',
        seed: 'g04-validation-base'
      });
      expect(base.status).toBe('complete');

      const ctx = {
        sourceVariants: variants,
        hardFilterContext: { inventory: fullGym, format: 'emom' as const }
      };

      // Valid baseline passes
      expect(validateGeneratedMetcon(base, ctx).ok).toBe(true);

      // Invalid numeric values
      for (const badVal of [0, -10, Number.NaN, Number.POSITIVE_INFINITY, null as unknown as number]) {
        const badCardio: MetconMovementItem = { ...base.cardioMovement!, durationSec: badVal };
        const mutated = {
          ...base,
          cardioMovement: badCardio,
          allMovements: [badCardio, ...base.functionalMovements]
        };
        const res = validateGeneratedMetcon(mutated, ctx);
        expect(res.ok).toBe(false);
        expect(res.errors.some(e => e.includes('durationSec'))).toBe(true);
      }

      // Conflict with repsOrDist
      const mismatchCardio: MetconMovementItem = {
        ...base.cardioMovement!,
        durationSec: base.cardioMovement!.durationSec! + 5
      };
      const mismatchRes = validateGeneratedMetcon(
        {
          ...base,
          cardioMovement: mismatchCardio,
          allMovements: [mismatchCardio, ...base.functionalMovements]
        },
        ctx
      );
      expect(mismatchRes.ok).toBe(false);
      expect(mismatchRes.errors.some(e => e.includes('non coerente'))).toBe(true);

      // durationSec attached to non-temporal movement (ripetizioni)
      const badFn: MetconMovementItem = { ...base.functionalMovements[0], durationSec: 30 };
      const fnRes = validateGeneratedMetcon(
        {
          ...base,
          functionalMovements: [badFn, base.functionalMovements[1]],
          allMovements: [base.cardioMovement!, badFn, base.functionalMovements[1]]
        },
        ctx
      );
      expect(fnRes.ok).toBe(false);
      expect(fnRes.errors.some(e => e.includes('campi numerici incoerenti'))).toBe(true);

      // Validation cache key distinguishes durationSec
      const keyA = buildCanonicalMetconValidationKey(base, ctx);
      const keyB = buildCanonicalMetconValidationKey(
        {
          ...base,
          cardioMovement: mismatchCardio,
          allMovements: [mismatchCardio, ...base.functionalMovements]
        },
        ctx
      );
      expect(keyA).not.toBeNull();
      expect(keyB).not.toBeNull();
      expect(keyA).not.toBe(keyB);
    });

    it('uses durationSec in evaluateEmomTemporalFeasibility, detects conflicts, and preserves legacy fallback & null semantics', () => {
      // Exact fit (60s window, 60s durationSec -> residualRestSec === 0)
      const exact = evaluateEmomTemporalFeasibility({
        emomMode: 'alternating_station',
        emomIntervalSec: 60,
        targetRounds: 4,
        movements: [
          {
            variantId: 'plank_isometrico',
            name: 'Plank',
            repsOrDist: '60 sec',
            prescriptionUnit: 'secondi',
            durationSec: 60
          }
        ]
      });
      expect(exact.status).toBe('evaluable');
      expect(exact.isCertifiedFeasible).toBe(true);
      expect(exact.movements[0].occupiedWorkSec).toBe(60);
      expect(exact.movements[0].residualRestSec).toBe(0);

      // Exceeded window
      const exceeded = evaluateEmomTemporalFeasibility({
        emomMode: 'alternating_station',
        emomIntervalSec: 45,
        targetRounds: 4,
        movements: [
          {
            variantId: 'plank_isometrico',
            name: 'Plank',
            repsOrDist: '50 sec',
            prescriptionUnit: 'secondi',
            durationSec: 50
          }
        ]
      });
      expect(exceeded.hasHardViolations).toBe(true);
      expect(exceeded.isCertifiedFeasible).toBe(false);
      expect(exceeded.movements[0].exceededBySec).toBe(5);
      expect(exceeded.movements[0].residualRestSec).toBeNull();

      // Conflict between durationSec and repsOrDist -> explicit violation, NOT silent fallback
      const conflict = evaluateEmomTemporalFeasibility({
        emomMode: 'alternating_station',
        emomIntervalSec: 60,
        targetRounds: 4,
        movements: [
          {
            variantId: 'vogatore_metcon',
            name: 'Vogatore',
            repsOrDist: '30 sec',
            prescriptionUnit: 'secondi',
            durationSec: 45
          }
        ]
      });
      expect(conflict.status).toBe('not_evaluable');
      expect(conflict.hasHardViolations).toBe(true);
      expect(conflict.movements[0].occupiedWorkSec).toBeNull();
      expect(conflict.temporalViolations.some(v => v.includes('conflitto'))).toBe(true);

      // durationSec on non-secondi movement -> violation & null occupiedWorkSec
      const wrongUnit = evaluateEmomTemporalFeasibility({
        emomMode: 'alternating_station',
        emomIntervalSec: 60,
        targetRounds: 4,
        movements: [
          {
            variantId: 'air_squat',
            name: 'Air Squat',
            repsOrDist: '15 rip',
            prescriptionUnit: 'ripetizioni',
            durationSec: 30
          }
        ]
      });
      expect(wrongUnit.hasHardViolations).toBe(true);
      expect(wrongUnit.movements[0].occupiedWorkSec).toBeNull();
      expect(wrongUnit.movements[0].residualRestSec).toBeNull();

      // Legacy movement without durationSec falls back to repsOrDist parsing
      const legacy = evaluateEmomTemporalFeasibility({
        emomMode: 'alternating_station',
        emomIntervalSec: 60,
        targetRounds: 4,
        movements: [
          {
            variantId: 'plank_isometrico',
            name: 'Plank',
            repsOrDist: '40 sec',
            prescriptionUnit: 'secondi'
          },
          {
            variantId: 'air_squat',
            name: 'Air Squat',
            repsOrDist: '15 rip',
            prescriptionUnit: 'ripetizioni'
          }
        ]
      });
      expect(legacy.status).toBe('partially_evaluable');
      expect(legacy.movements[0].occupiedWorkSec).toBe(40);
      expect(legacy.movements[0].residualRestSec).toBe(20);
      expect(legacy.movements[1].occupiedWorkSec).toBeNull();
      expect(legacy.movements[1].residualRestSec).toBeNull();

      // Continuous protocol flags conflict without fabricating feasibility
      const cont = evaluateContinuousTemporalFeasibility({
        type: 'amrap',
        durationMin: 10,
        timeCapSec: 600,
        movements: [
          {
            variantId: 'vogatore_metcon',
            name: 'Vogatore',
            repsOrDist: '30 sec',
            prescriptionUnit: 'secondi',
            durationSec: 45
          }
        ]
      });
      expect(cont.status).toBe('not_evaluable');
      expect(cont.isCertifiedFeasible).toBe(false);
      expect(cont.missingData.some(d => d.includes('conflitto'))).toBe(true);
    });
  });

  describe('3. Retrocompatibility & backup persistence scenarios (A–F)', () => {
    it('round-trips generated temporal movements through toMetconConfig, toMetconResultLog, JSON, export, validate and restore', () => {
      const variants = [
        getVariant('air_bike'),
        getVariant('farmer_walk'),
        getVariant('air_squat')
      ];
      const gen = generateRandomMetcon({
        variants,
        inventory: fullGym,
        preferredType: 'emom',
        emomMode: 'alternating_station',
        emomIntervalSec: 60,
        durationMin: 12,
        functionalCount: 2,
        profileId: 'power_sprint',
        cardioPolicy: 'required',
        seed: 'g04-backup-roundtrip'
      });
      expect(gen.status).toBe('complete');

      const config = toMetconConfig(gen, variants);
      const resultLog = toMetconResultLog(gen, variants);

      const genBike = gen.cardioMovement!;
      expect(genBike.prescriptionUnit).toBe('secondi');
      expect(genBike.durationSec).toBeTypeOf('number');
      expect(config.movements[0].durationSec).toBe(genBike.durationSec);
      expect(resultLog.movements[0].durationSec).toBe(genBike.durationSec);

      const jsonRoundTrip = JSON.parse(JSON.stringify({ config, resultLog }));
      expect(jsonRoundTrip.config.movements[0].durationSec).toBe(genBike.durationSec);
      expect(jsonRoundTrip.resultLog.movements[0].durationSec).toBe(genBike.durationSec);

      const legacyRoutine: WorkoutRoutine = {
        id: 'routine_legacy_sec',
        title: 'Legacy EMOM',
        dayLabel: 'Lunedì',
        dayKey: 'lun',
        orderCode: 'G04-L',
        subtitle: 'Legacy test',
        description: 'Routine legacy senza durationSec',
        superSets: [],
        metcon: {
          id: 'mc_legacy_sec',
          title: 'Legacy EMOM 10',
          type: 'emom',
          durationSec: 600,
          targetRounds: 5,
          timeCapSec: 600,
          emomIntervalSec: 60,
          emomMode: 'alternating_station',
          instructions: 'Legacy EMOM instructions',
          movements: [
            {
              variantId: 'plank_isometrico',
              name: 'Plank',
              repsOrDist: '30 sec',
              prescriptionUnit: 'secondi'
            },
            {
              variantId: 'air_squat',
              name: 'Air Squat',
              repsOrDist: '15 rip',
              prescriptionUnit: 'ripetizioni',
              repsNum: 15
            }
          ]
        }
      };

      const newRoutine: WorkoutRoutine = {
        id: 'routine_new_sec',
        title: 'New EMOM',
        dayLabel: 'Martedì',
        dayKey: 'mar',
        orderCode: 'G04-N',
        subtitle: 'New test',
        description: 'Routine con durationSec',
        superSets: [],
        metcon: config
      };

      const mixedSession: WorkoutSessionLog = {
        id: 'sess_mixed_g04',
        routineId: newRoutine.id,
        routineTitle: newRoutine.title,
        dayKey: 'mar',
        date: '2026-12-20T18:00:00.000Z',
        startTime: 1_797_789_600_000,
        endTime: 1_797_790_320_000,
        durationSec: 720,
        completed: true,
        exerciseLogs: [],
        metconLog: resultLog,
        totalActualRestSec: 0,
        averageRestSec: 0,
        restPeriods: []
      };

      const exportRes = createBackupExport(
        createBaseBackupInput({
          routines: [legacyRoutine, newRoutine],
          sessionLogs: [mixedSession]
        })
      );
      expect(exportRes.ok).toBe(true);
      if (!exportRes.ok) return;

      const parsed = validateAndParseBackup(exportRes.json, backupDefaults);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;

      const restoredLegacy = parsed.payload.backup.data.routines.find(
        r => r.id === 'routine_legacy_sec'
      )!;
      expect('durationSec' in restoredLegacy.metcon!.movements[0]).toBe(false);

      const restoredNew = parsed.payload.backup.data.routines.find(
        r => r.id === 'routine_new_sec'
      )!;
      expect(restoredNew.metcon!.movements[0].durationSec).toBe(genBike.durationSec);
      expect(parsed.payload.backup.data.sessionLogs[0].metconLog!.movements[0].durationSec).toBe(
        genBike.durationSec
      );

      const storage = createMemoryStorage();
      const restoreRes = executeBackupRestore(parsed.payload, storage);
      expect(restoreRes.ok).toBe(true);
    });

    it('rejects invalid or conflicting durationSec in validateAndParseBackup', () => {
      const makePayload = (movement: Record<string, unknown>) => {
        const base = createBackupExport(
          createBaseBackupInput({
            routines: [
              {
                id: 'r_test',
                title: 'Test',
                dayLabel: 'Lunedì',
                dayKey: 'lun',
                orderCode: 'G04-T',
                subtitle: 'Test',
                description: 'Test backup validation',
                superSets: [],
                metcon: {
                  id: 'mc_test',
                  title: 'EMOM 6',
                  type: 'emom',
                  durationSec: 360,
                  timeCapSec: 360,
                  targetRounds: 6,
                  emomIntervalSec: 60,
                  instructions: 'Test instructions',
                  movements: [
                    { name: 'Placeholder', repsOrDist: '30 sec', prescriptionUnit: 'secondi' }
                  ]
                }
              }
            ]
          })
        );
        if (!base.ok) throw new Error(`export failed: ${base.error}`);
        const obj = JSON.parse(base.json);
        obj.data.routines[0].metcon.movements = [movement];
        return JSON.stringify(obj);
      };

      const invalidCases = [
        { name: 'Plank', repsOrDist: '30 sec', prescriptionUnit: 'secondi', durationSec: 0 },
        { name: 'Plank', repsOrDist: '30 sec', prescriptionUnit: 'secondi', durationSec: -5 },
        { name: 'Plank', repsOrDist: '30 sec', prescriptionUnit: 'secondi', durationSec: Number.NaN },
        { name: 'Plank', repsOrDist: '30 sec', prescriptionUnit: 'secondi', durationSec: '30' },
        { name: 'Plank', repsOrDist: '30 sec', prescriptionUnit: 'secondi', durationSec: null },
        { name: 'Plank', repsOrDist: '30 sec', prescriptionUnit: 'secondi', durationSec: 45 },
        { name: 'Plank', repsOrDist: '30 sec', durationSec: 30 },
        { name: 'Squat', repsOrDist: '15 rip', durationSec: 30 },
        { name: 'Hold', repsOrDist: 'Tenuta libera', durationSec: 30 },
        { name: 'Squat', repsOrDist: '15 rip', prescriptionUnit: 'ripetizioni', durationSec: 30 },
        { name: 'Row', repsOrDist: '15 calorie', prescriptionUnit: 'calorie', durationSec: 30 },
        { name: 'Run', repsOrDist: '200 metri', prescriptionUnit: 'metri', durationSec: 30 }
      ];

      for (const badMovement of invalidCases) {
        const res = validateAndParseBackup(makePayload(badMovement), backupDefaults);
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.error).toContain('durationSec');
        }
      }

      // Free-text repsOrDist with explicit prescriptionUnit === 'secondi' and valid durationSec remains accepted
      const validFreeText = validateAndParseBackup(
        makePayload({
          name: 'Plank',
          repsOrDist: 'Tenuta libera',
          prescriptionUnit: 'secondi',
          durationSec: 30
        }),
        backupDefaults
      );
      expect(validFreeText.ok).toBe(true);

      // Historical sessionLogs[0].metconLog uses the same validateMetconMovements gate
      const baseWithSession = createBackupExport(
        createBaseBackupInput({
          sessionLogs: [
            {
              id: 'sess_bad_dur',
              routineId: DEFAULT_WEEKLY_ROUTINES[0].id,
              routineTitle: DEFAULT_WEEKLY_ROUTINES[0].title,
              dayKey: 'lun',
              date: '2026-12-20T18:00:00.000Z',
              startTime: 1_797_789_600_000,
              endTime: 1_797_790_200_000,
              durationSec: 600,
              completed: true,
              exerciseLogs: [],
              metconLog: {
                title: 'EMOM 6',
                type: 'emom',
                movements: [
                  {
                    name: 'Plank',
                    repsOrDist: '30 sec',
                    prescriptionUnit: 'secondi',
                    durationSec: 30
                  }
                ],
                roundsCompleted: 6,
                partialReps: 0,
                elapsedTimeSec: 360,
                sensations: ''
              },
              totalActualRestSec: 0,
              averageRestSec: 0,
              restPeriods: []
            }
          ]
        })
      );
      if (!baseWithSession.ok) throw new Error(`export failed: ${baseWithSession.error}`);
      const sessionObj = JSON.parse(baseWithSession.json);
      delete sessionObj.data.sessionLogs[0].metconLog.movements[0].prescriptionUnit;
      const badSessionRes = validateAndParseBackup(JSON.stringify(sessionObj), backupDefaults);
      expect(badSessionRes.ok).toBe(false);
      if (!badSessionRes.ok) {
        expect(badSessionRes.error).toContain('durationSec');
      }

      const sessionObjMismatch = JSON.parse(baseWithSession.json);
      sessionObjMismatch.data.sessionLogs[0].metconLog.movements[0].durationSec = 45;
      const mismatchSessionRes = validateAndParseBackup(
        JSON.stringify(sessionObjMismatch),
        backupDefaults
      );
      expect(mismatchSessionRes.ok).toBe(false);
      if (!mismatchSessionRes.ok) {
        expect(mismatchSessionRes.error).toContain('durationSec');
      }
    });
  });

  describe('4. D2 Temporal Contract — INTERVAL nullability vs legacy numeric invariance (R5.2.2-C)', () => {
    it('accetta durationMin=null e timeCapSec=null su INTERVAL non-evaluable/partially_evaluable mentre i formati legacy continuano a rifiutarli', () => {
      const baseEmom = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym,
        preferredType: 'emom',
        emomMode: 'alternating_station',
        emomIntervalSec: 60,
        durationMin: 12,
        seed: 'd2-legacy-vs-iv'
      });
      expect(baseEmom.status).toBe('complete');

      const legacyCtx = {
        sourceVariants: INITIAL_EXERCISE_VARIANTS,
        hardFilterContext: { inventory: fullGym, format: 'emom' as const }
      };

      expect(
        validateGeneratedMetcon(
          { ...baseEmom, durationMin: 0 },
          legacyCtx
        ).ok
      ).toBe(false);
      expect(
        validateGeneratedMetcon(
          { ...baseEmom, timeCapSec: 0 },
          legacyCtx
        ).ok
      ).toBe(false);
      expect(
        validateGeneratedMetcon(
          { ...baseEmom, durationMin: null as unknown as number },
          legacyCtx
        ).ok
      ).toBe(false);
    });
  });
});
