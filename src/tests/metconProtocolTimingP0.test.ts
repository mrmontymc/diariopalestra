import { describe, expect, it, vi, afterEach } from 'vitest';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { CROSSFIT_BENCHMARK_WODS } from '../data/crossfitBenchmarkWods';
import {
  NAVY_SEAL_WORKOUTS,
  toNavySealMetconConfig,
  toNavySealMetconResultLog
} from '../data/navySealWorkouts';
import { DEFAULT_WEEKLY_ROUTINES } from '../data/defaultProgram';
import { createMetconInventoryFromPreset } from '../utils/metconInventory';
import { scalePrescriptionForDuration } from '../utils/metconCandidateAdapter';
import {
  METCON_GENERATOR_RULES_VERSION,
  generateRandomMetcon,
  toMetconConfig,
  toMetconResultLog,
  validateGeneratedMetcon,
  type GeneratedMetcon
} from '../utils/metconGenerator';
import { getConditioningProfile, CONDITIONING_PROFILE_IDS } from '../utils/metconProfiles';
import {
  evaluateContinuousTemporalFeasibility,
  evaluateEmomTemporalFeasibility,
  evaluateProtocolProfileCoherence,
  evaluateWorkRestCharacterFormatCoherence,
  parsePrescribedSecondsValue
} from '../utils/metconTiming';
import type { ConditioningProfileId } from '../types/metconEngine';
import type { ExerciseVariant, MetconMovementItem } from '../types/workout';

const fullGymInventory = createMetconInventoryFromPreset('full_gym');

afterEach(() => {
  vi.restoreAllMocks();
});

describe('FASE M.4.3.3.3 — P0: Prescrizione, semantica temporale e coerenza dei protocolli METCON', () => {
  describe('Blocco A — Separazione prescrizione AMRAP/For Time da durata/timeCap e fix nota pacing', () => {
    it('A1. scalePrescriptionForDuration disaccoppia amrap, for_time e default dalla durationMin 9..15, mantiene for_time indipendente da intensity e conserva la modulazione amrap', () => {
      const units = [
        { unit: 'ripetizioni' as const, min: 10, max: 30 },
        { unit: 'calorie' as const, min: 8, max: 20 },
        { unit: 'metri' as const, min: 100, max: 400 },
        { unit: 'secondi' as const, min: 20, max: 60 }
      ];

      for (const range of units) {
        const amrap9 = scalePrescriptionForDuration(range, 9, 'amrap');
        const amrap12 = scalePrescriptionForDuration(range, 12, 'amrap');
        const amrap15 = scalePrescriptionForDuration(range, 15, 'amrap');
        expect(amrap9).toBe(amrap12);
        expect(amrap12).toBe(amrap15);

        const ft9 = scalePrescriptionForDuration(range, 9, 'for_time');
        const ft15 = scalePrescriptionForDuration(range, 15, 'for_time');
        expect(ft9).toBe(ft15);
        expect(ft9).toBe(amrap9);

        const undef9 = scalePrescriptionForDuration(range, 9);
        const undef15 = scalePrescriptionForDuration(range, 15);
        expect(undef9).toBe(undef15);

        // Modulazione intensity su AMRAP rispettata ed entro [min, max], sempre invariante rispetto a durationMin
        const controlled9 = scalePrescriptionForDuration(range, 9, 'amrap', {
          intensity: 'controlled'
        });
        const controlled15 = scalePrescriptionForDuration(range, 15, 'amrap', {
          intensity: 'controlled'
        });
        const peak9 = scalePrescriptionForDuration(range, 9, 'amrap', {
          intensity: 'peak'
        });
        const peak15 = scalePrescriptionForDuration(range, 15, 'amrap', {
          intensity: 'peak'
        });
        expect(controlled9).toBe(controlled15);
        expect(peak9).toBe(peak15);
        expect(controlled9!).toBeLessThan(amrap9!);
        expect(amrap9!).toBeLessThan(peak9!);
        expect(controlled9!).toBeGreaterThanOrEqual(range.min);
        expect(peak9!).toBeLessThanOrEqual(range.max);

        // For Time: prescrizione per movimento strettamente indipendente sia da durationMin sia da intensity
        for (const intensity of ['controlled', 'challenging', 'peak'] as const) {
          const ftInt9 = scalePrescriptionForDuration(range, 9, 'for_time', { intensity });
          const ftInt12 = scalePrescriptionForDuration(range, 12, 'for_time', { intensity });
          const ftInt15 = scalePrescriptionForDuration(range, 15, 'for_time', { intensity });
          expect(ftInt9).toBe(ft9);
          expect(ftInt12).toBe(ft9);
          expect(ftInt15).toBe(ft9);
        }
      }
    });

    it('A2. AMRAP generati con stesso seed e durationMin diverse (9 vs 15) mantengono invariate le prescrizioni per movimento mentre aggiornano durationMin e timeCapSec', () => {
      const amrap9 = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory,
        preferredType: 'amrap',
        durationMin: 9,
        functionalCount: 3,
        seed: 'm4333-amrap-invariance'
      });
      const amrap15 = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory,
        preferredType: 'amrap',
        durationMin: 15,
        functionalCount: 3,
        seed: 'm4333-amrap-invariance'
      });

      expect(amrap9.status).toBe('complete');
      expect(amrap15.status).toBe('complete');
      expect(amrap9.durationMin).toBe(9);
      expect(amrap9.timeCapSec).toBe(540);
      expect(amrap15.durationMin).toBe(15);
      expect(amrap15.timeCapSec).toBe(900);
      expect(amrap9.allMovements.map(m => m.variantId)).toEqual(
        amrap15.allMovements.map(m => m.variantId)
      );
      expect(amrap9.allMovements.map(m => m.repsOrDist)).toEqual(
        amrap15.allMovements.map(m => m.repsOrDist)
      );
      expect(amrap9.temporalFeasibility?.protocolType).toBe('amrap');
      expect(amrap9.temporalFeasibility?.status).toBe('not_evaluable');
      expect(amrap9.temporalFeasibility?.isCertifiedFeasible).toBe(false);
    });

    it('A3. For Time separa targetRounds e volume dal timeCapSec e rimuove ogni falsa promessa di ritmo / troncamento Math.floor', () => {
      const caps = [9, 10, 12, 14, 15] as const;
      const results = caps.map(durationMin =>
        generateRandomMetcon({
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: fullGymInventory,
          preferredType: 'for_time',
          durationMin,
          functionalCount: 3,
          seed: 'm4333-fortime-cap-sep'
        })
      );

      for (let i = 0; i < caps.length; i++) {
        const res = results[i];
        expect(res.status).toBe('complete');
        expect(res.type).toBe('for_time');
        expect(res.durationMin).toBe(caps[i]);
        expect(res.timeCapSec).toBe(caps[i] * 60);
        // targetRounds e volume NON crescono con l'aumento del cap
        expect(res.targetRounds).toBe(4);
        expect(res.allMovements.map(m => m.repsOrDist)).toEqual(
          results[0].allMovements.map(m => m.repsOrDist)
        );
        // Nessuna espressione predittiva fuorviante né troncamento Math.floor (es. cap 10' / 4 giri = 2m 30s)
        expect(res.instructions).not.toContain('riferimento indicativo sotto i');
        expect(res.instructions).toContain('riferimento puramente aritmetico del cap');
        expect(res.instructions).toContain('nessuna stima del tempo reale di completamento');
        expect(res.temporalFeasibility?.protocolType).toBe('for_time');
        expect(res.temporalFeasibility?.status).toBe('not_evaluable');
        expect(res.temporalFeasibility?.isCertifiedFeasible).toBe(false);
      }

      // Verifica aritmetica esatta con resto in secondi (10' / 4 giri = 2m 30s, non "2 minuti")
      expect(results[1].instructions).toContain('2m 30s a giro');

      // Intensity controlla ancora i round For Time indipendentemente dal cap 15'
      const ftControlled = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory,
        preferredType: 'for_time',
        durationMin: 15,
        intensity: 'controlled',
        seed: 'm4333-fortime-int'
      });
      const ftPeak = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory,
        preferredType: 'for_time',
        durationMin: 9,
        intensity: 'peak',
        seed: 'm4333-fortime-int'
      });
      expect(ftControlled.targetRounds).toBe(3);
      expect(ftPeak.targetRounds).toBe(5);
    });

    it('A4. For Time elimina la doppia leva: intensity modula solo i round 3/4/5 e il volume totale scala esclusivamente con i round', () => {
      const levels = [
        { intensity: 'controlled' as const, expectedRounds: 3 },
        { intensity: 'challenging' as const, expectedRounds: 4 },
        { intensity: 'peak' as const, expectedRounds: 5 }
      ];

      const generatedByLevel = levels.map(spec =>
        generateRandomMetcon({
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: fullGymInventory,
          preferredType: 'for_time',
          durationMin: 12,
          functionalCount: 3,
          intensity: spec.intensity,
          seed: 'm4333-r2-fortime-single-lever'
        })
      );

      const getNumericQty = (m: MetconMovementItem): number => {
        if (m.repsNum !== undefined) return m.repsNum;
        if (m.caloriesKcal !== undefined) return m.caloriesKcal;
        if (m.distanceMeters !== undefined) return m.distanceMeters;
        const parsedSec = parsePrescribedSecondsValue(m.repsOrDist);
        if (parsedSec !== null) return parsedSec;
        throw new Error(`Quantità numerica assente su ${m.name} (${m.repsOrDist})`);
      };

      const baselineMovements = generatedByLevel[1].allMovements;
      const baselinePerRoundByIndex = baselineMovements.map(getNumericQty);

      for (let i = 0; i < levels.length; i++) {
        const gen = generatedByLevel[i];
        expect(gen.status).toBe('complete');
        expect(gen.type).toBe('for_time');
        expect(gen.targetRounds).toBe(levels[i].expectedRounds);
        expect(gen.timeCapSec).toBe(720);

        // Prescrizione per movimento IDENTICA tra controlled / challenging / peak
        expect(gen.allMovements.map(m => m.variantId)).toEqual(
          baselineMovements.map(m => m.variantId)
        );
        expect(gen.allMovements.map(m => m.prescriptionUnit)).toEqual(
          baselineMovements.map(m => m.prescriptionUnit)
        );
        expect(gen.allMovements.map(m => m.repsOrDist)).toEqual(
          baselineMovements.map(m => m.repsOrDist)
        );

        // Volume totale per movimento = quantità singola * targetRounds (nessun fattore nascosto)
        gen.allMovements.forEach((m, idx) => {
          const perRound = getNumericQty(m);
          const totalVolume = perRound * gen.targetRounds!;
          expect(perRound).toBe(baselinePerRoundByIndex[idx]);
          expect(totalVolume).toBe(baselinePerRoundByIndex[idx] * levels[i].expectedRounds);
        });
      }

      // Verifica che cambiare durationMin (9 vs 15) non alteri né round né prescrizioni For Time
      const ftControlled9 = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory,
        preferredType: 'for_time',
        durationMin: 9,
        functionalCount: 3,
        intensity: 'controlled',
        seed: 'm4333-r2-fortime-single-lever'
      });
      const ftControlled15 = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory,
        preferredType: 'for_time',
        durationMin: 15,
        functionalCount: 3,
        intensity: 'controlled',
        seed: 'm4333-r2-fortime-single-lever'
      });
      expect(ftControlled9.targetRounds).toBe(3);
      expect(ftControlled15.targetRounds).toBe(3);
      expect(ftControlled9.timeCapSec).toBe(540);
      expect(ftControlled15.timeCapSec).toBe(900);
      expect(ftControlled9.allMovements.map(m => m.repsOrDist)).toEqual(
        ftControlled15.allMovements.map(m => m.repsOrDist)
      );

      // Verifica che AMRAP conservi la modulazione di intensità sulle prescrizioni
      const amrapControlled = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory,
        preferredType: 'amrap',
        durationMin: 12,
        functionalCount: 3,
        intensity: 'controlled',
        seed: 'm4333-r2-amrap-preserved'
      });
      const amrapPeak = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory,
        preferredType: 'amrap',
        durationMin: 12,
        functionalCount: 3,
        intensity: 'peak',
        seed: 'm4333-r2-amrap-preserved'
      });
      expect(amrapControlled.status).toBe('complete');
      expect(amrapPeak.status).toBe('complete');
      expect(amrapControlled.allMovements.map(m => m.variantId)).toEqual(
        amrapPeak.allMovements.map(m => m.variantId)
      );
      expect(amrapControlled.allMovements.map(m => m.repsOrDist)).not.toEqual(
        amrapPeak.allMovements.map(m => m.repsOrDist)
      );
    });
  });

  describe('Blocco B — Valutazione temporale EMOM, 4 grandezze, recupero residuo e stati di fattibilità', () => {
    it('B1. alternating_station e all_movements con tutti movimenti in secondi calcolano le 4 grandezze esatte (incluso recupero positivo e zero esatto)', () => {
      // alternating_station multi-movimento: 1 recupero positivo (40s su 60s -> rest 20s) + 1 recupero esattamente 0s (60s su 60s -> rest 0s)
      const altPositiveAndZero = evaluateEmomTemporalFeasibility({
        movements: [
          {
            variantId: 'plank_1',
            name: 'Plank',
            repsOrDist: '40 sec',
            prescriptionUnit: 'secondi'
          },
          {
            variantId: 'hold_2',
            name: 'Wall Sit',
            repsOrDist: '60 sec',
            prescriptionUnit: 'secondi'
          }
        ],
        targetRounds: 4,
        emomIntervalSec: 60,
        emomMode: 'alternating_station'
      });

      expect(altPositiveAndZero.status).toBe('evaluable');
      expect(altPositiveAndZero.hasHardViolations).toBe(false);
      expect(altPositiveAndZero.isCertifiedFeasible).toBe(true);
      expect(altPositiveAndZero.intervalSec).toBe(60);
      expect(altPositiveAndZero.totalIntervals).toBe(8);
      expect(altPositiveAndZero.totalDurationSec).toBe(480);
      expect(altPositiveAndZero.availableWorkWindowSecPerMovement).toBe(60);
      expect(altPositiveAndZero.intervalAvailableWorkWindowSec).toBe(60);
      expect(altPositiveAndZero.movements[0].occupiedWorkSec).toBe(40);
      expect(altPositiveAndZero.movements[0].residualRestSec).toBe(20);
      expect(altPositiveAndZero.movements[1].occupiedWorkSec).toBe(60);
      expect(altPositiveAndZero.movements[1].residualRestSec).toBe(0); // 0 esatto, MAI null

      // all_movements multi-movimento: 2 movimenti in 60s -> 30s disponibili ciascuno
      const allMovPositive = evaluateEmomTemporalFeasibility({
        movements: [
          {
            variantId: 'plank_1',
            name: 'Plank',
            repsOrDist: '20 sec',
            prescriptionUnit: 'secondi'
          },
          {
            variantId: 'hold_2',
            name: 'Hollow Hold',
            repsOrDist: '25 sec',
            prescriptionUnit: 'secondi'
          }
        ],
        targetRounds: 6,
        emomIntervalSec: 60,
        emomMode: 'all_movements'
      });

      expect(allMovPositive.status).toBe('evaluable');
      expect(allMovPositive.isCertifiedFeasible).toBe(true);
      expect(allMovPositive.availableWorkWindowSecPerMovement).toBe(30);
      expect(allMovPositive.movements[0].residualRestSec).toBe(10);
      expect(allMovPositive.movements[1].residualRestSec).toBe(5);
      expect(allMovPositive.intervalOccupiedWorkSec).toBe(45);
      expect(allMovPositive.intervalResidualRestSec).toBe(15);

      // Singolo movimento in EMOM all_movements con fit esatto 0 rest
      const singleExactZero = evaluateEmomTemporalFeasibility({
        movements: [
          {
            variantId: 'plank_1',
            name: 'Plank',
            repsOrDist: '45 sec',
            prescriptionUnit: 'secondi'
          }
        ],
        targetRounds: 5,
        emomIntervalSec: 45,
        emomMode: 'all_movements'
      });
      expect(singleExactZero.status).toBe('evaluable');
      expect(singleExactZero.isCertifiedFeasible).toBe(true);
      expect(singleExactZero.intervalOccupiedWorkSec).toBe(45);
      expect(singleExactZero.intervalResidualRestSec).toBe(0);
    });

    it('B2. preserva null per unità senza tempo (ripetizioni, calorie, metri) senza mai convertire null in 0 e distingue partially_evaluable da not_evaluable', () => {
      const mixedMovements: MetconMovementItem[] = [
        {
          variantId: 'plank_isometrico',
          name: 'Plank Isometrico',
          repsOrDist: '40 sec',
          prescriptionUnit: 'secondi'
        },
        {
          variantId: 'air_squat',
          name: 'Air Squat',
          repsOrDist: '15 rip',
          prescriptionUnit: 'ripetizioni',
          repsNum: 15
        },
        {
          variantId: 'air_bike',
          name: 'Air Bike',
          repsOrDist: '12 calorie',
          prescriptionUnit: 'calorie',
          caloriesKcal: 12
        },
        {
          variantId: 'shuttle_run_metcon',
          name: 'Shuttle Run',
          repsOrDist: '100 metri',
          prescriptionUnit: 'metri',
          distanceMeters: 100
        }
      ];

      const partial = evaluateEmomTemporalFeasibility({
        movements: mixedMovements,
        targetRounds: 3,
        emomIntervalSec: 60,
        emomMode: 'alternating_station'
      });

      expect(partial.status).toBe('partially_evaluable');
      expect(partial.hasHardViolations).toBe(false);
      expect(partial.isCertifiedFeasible).toBe(false);
      expect(partial.verifiedMovements).toEqual(['plank_isometrico']);
      expect(partial.missingTimeMovements).toEqual(['air_squat', 'air_bike', 'shuttle_run_metcon']);
      expect(partial.movements[0].occupiedWorkSec).toBe(40);
      expect(partial.movements[0].residualRestSec).toBe(20);
      for (const idx of [1, 2, 3]) {
        expect(partial.movements[idx].occupiedWorkSec).toBeNull();
        expect(partial.movements[idx].residualRestSec).toBeNull();
        expect(partial.movements[idx].residualRestSec).not.toBe(0);
      }

      // Nessun movimento in secondi -> not_evaluable, nessuna violazione hard, NON certificato fattibile
      const allNonSeconds = evaluateEmomTemporalFeasibility({
        movements: mixedMovements.slice(1),
        targetRounds: 3,
        emomIntervalSec: 60,
        emomMode: 'alternating_station'
      });

      expect(allNonSeconds.status).toBe('not_evaluable');
      expect(allNonSeconds.hasHardViolations).toBe(false);
      expect(allNonSeconds.isCertifiedFeasible).toBe(false);
      expect(allNonSeconds.knownOccupiedWorkSecSum).toBeNull();
      expect(allNonSeconds.intervalOccupiedWorkSec).toBeNull();
      expect(allNonSeconds.intervalResidualRestSec).toBeNull();
      for (const m of allNonSeconds.movements) {
        expect(m.occupiedWorkSec).toBeNull();
        expect(m.residualRestSec).toBeNull();
      }
    });

    it('B3. rifiuta il recupero residuo impossibile/negativo in evaluateEmomTemporalFeasibility e validateGeneratedMetcon, mantenendo ammissibile l assenza di tempi su rip/cal/metri', () => {
      // Caso 1: alternating_station con secondi > intervalSec (70s > 60s)
      const exceededAlt = evaluateEmomTemporalFeasibility({
        movements: [
          {
            variantId: 'plank_isometrico',
            name: 'Plank Isometrico',
            repsOrDist: '70 sec',
            prescriptionUnit: 'secondi'
          },
          {
            variantId: 'air_squat',
            name: 'Air Squat',
            repsOrDist: '15 rip',
            prescriptionUnit: 'ripetizioni'
          }
        ],
        targetRounds: 3,
        emomIntervalSec: 60,
        emomMode: 'alternating_station'
      });
      expect(exceededAlt.status).toBe('partially_evaluable');
      expect(exceededAlt.hasHardViolations).toBe(true);
      expect(exceededAlt.isCertifiedFeasible).toBe(false);
      expect(exceededAlt.movements[0].occupiedWorkSec).toBe(70);
      expect(exceededAlt.movements[0].residualRestSec).toBeNull(); // mai negativo, mai 0
      expect(exceededAlt.movements[0].isWithinWindow).toBe(false);
      expect(exceededAlt.movements[0].exceededBySec).toBe(10);
      expect(exceededAlt.temporalViolations.length).toBeGreaterThan(0);

      // Caso 2: all_movements 2 movimenti in 60s (30s/mov) dove uno è 35s -> viola finestra disponibile
      const exceededAll = evaluateEmomTemporalFeasibility({
        movements: [
          {
            variantId: 'plank_isometrico',
            name: 'Plank Isometrico',
            repsOrDist: '35 sec',
            prescriptionUnit: 'secondi'
          },
          {
            variantId: 'air_squat_fermo',
            name: 'Air Squat Isom',
            repsOrDist: '20 sec',
            prescriptionUnit: 'secondi'
          }
        ],
        targetRounds: 5,
        emomIntervalSec: 60,
        emomMode: 'all_movements'
      });
      expect(exceededAll.hasHardViolations).toBe(true);
      expect(exceededAll.isCertifiedFeasible).toBe(false);
      expect(exceededAll.movements[0].residualRestSec).toBeNull();
      expect(exceededAll.movements[0].exceededBySec).toBe(5);
      expect(exceededAll.movements[1].residualRestSec).toBe(10);

      // Verifica integrazione con validateGeneratedMetcon (mantiene esatto contratto { ok, errors })
      const plankVariant = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'plank_isometrico')!;
      const airSquatVariant = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'air_squat')!;
      const testVariants: ExerciseVariant[] = [
        {
          ...plankVariant,
          metconMetadata: {
            ...plankVariant.metconMetadata!,
            eligibility: 'eligible'
          }
        },
        airSquatVariant
      ];

      const invalidEmomCandidate: GeneratedMetcon = {
        id: 'test_invalid_emom_rest',
        title: "EMOM 10' (All Movements)",
        type: 'emom',
        durationMin: 10,
        timeCapSec: 600,
        targetRounds: 10,
        emomIntervalSec: 60,
        emomMode: 'all_movements',
        emomTotalIntervals: 10,
        functionalMovements: [
          {
            variantId: 'plank_isometrico',
            name: plankVariant.name,
            repsOrDist: '35 sec',
            prescriptionUnit: 'secondi'
          },
          {
            variantId: 'air_squat',
            name: airSquatVariant.name,
            repsOrDist: '12 rip',
            prescriptionUnit: 'ripetizioni',
            repsNum: 12
          }
        ],
        allMovements: [
          {
            variantId: 'plank_isometrico',
            name: plankVariant.name,
            repsOrDist: '35 sec',
            prescriptionUnit: 'secondi'
          },
          {
            variantId: 'air_squat',
            name: airSquatVariant.name,
            repsOrDist: '12 rip',
            prescriptionUnit: 'ripetizioni',
            repsNum: 12
          }
        ],
        instructions: 'Test',
        status: 'complete'
      };

      const invalidValidation = validateGeneratedMetcon(invalidEmomCandidate, {
        requestedDurationMin: 10,
        expectedFormat: 'emom',
        sourceVariants: testVariants,
        hardFilterContext: { inventory: fullGymInventory, format: 'emom', allowConditional: true }
      });
      expect(invalidValidation.ok).toBe(false);
      expect(invalidValidation.errors.some(e => e.includes('35s') && e.includes('30s'))).toBe(true);

      // Riconduzione entro finestra (25s <= 30s): validazione strutturale ok anche se air_squat non ha durata
      const validPartialCandidate: GeneratedMetcon = {
        ...invalidEmomCandidate,
        functionalMovements: [
          {
            variantId: 'plank_isometrico',
            name: plankVariant.name,
            repsOrDist: '25 sec',
            prescriptionUnit: 'secondi'
          },
          invalidEmomCandidate.functionalMovements[1]
        ],
        allMovements: [
          {
            variantId: 'plank_isometrico',
            name: plankVariant.name,
            repsOrDist: '25 sec',
            prescriptionUnit: 'secondi'
          },
          invalidEmomCandidate.allMovements[1]
        ]
      };
      const validValidation = validateGeneratedMetcon(validPartialCandidate, {
        requestedDurationMin: 10,
        expectedFormat: 'emom',
        sourceVariants: testVariants,
        hardFilterContext: { inventory: fullGymInventory, format: 'emom', allowConditional: true }
      });
      expect(validValidation).toEqual({ ok: true, errors: [] });
    });

    it('B4. parsePrescribedSecondsValue gestisce suffissi e reject sicuri e toMetconConfig/toMetconResultLog non corrompono gli schemi persistiti', () => {
      expect(parsePrescribedSecondsValue('30 sec')).toBe(30);
      expect(parsePrescribedSecondsValue('45s')).toBe(45);
      expect(parsePrescribedSecondsValue('25 secondi')).toBe(25);
      expect(parsePrescribedSecondsValue('0 sec')).toBeNull();
      expect(parsePrescribedSecondsValue('12 rip')).toBeNull();
      expect(parsePrescribedSecondsValue(undefined)).toBeNull();

      const emomGen = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory,
        preferredType: 'emom',
        durationMin: 12,
        seed: 'm4333-emom-schema-check'
      });
      expect(emomGen.status).toBe('complete');
      expect(emomGen.temporalFeasibility?.protocolType).toBe('emom');
      const cfg = toMetconConfig(emomGen);
      const log = toMetconResultLog(emomGen);
      expect('temporalFeasibility' in cfg).toBe(false);
      expect('temporalFeasibility' in log).toBe(false);
      expect('protocolCoherence' in cfg).toBe(false);
      expect('protocolCoherence' in log).toBe(false);
    });

    it('B5. EMOM all_movements 60s con 3 movimenti (finestra 20s/mov): scenari 3×15s, 3×20s, 3×21s e 2/3 parsabili in secondi', () => {
      const makeThreeSecondMovements = (labels: [string, string, string]): MetconMovementItem[] => [
        { variantId: 'plank_isometrico', name: 'Plank Isometrico', repsOrDist: labels[0], prescriptionUnit: 'secondi' },
        { variantId: 'air_squat_fermo', name: 'Air Squat Isom', repsOrDist: labels[1], prescriptionUnit: 'secondi' },
        { variantId: 'wall_sit_r2', name: 'Wall Sit', repsOrDist: labels[2], prescriptionUnit: 'secondi' }
      ];

      // Scenario A — 3 × 15s (occupati 15s/mov, residuo 5s/mov; totale 45s/15s)
      const scenarioA = evaluateEmomTemporalFeasibility({
        movements: makeThreeSecondMovements(['15 sec', '15 sec', '15 sec']),
        targetRounds: 10,
        emomIntervalSec: 60,
        emomMode: 'all_movements'
      });
      expect(scenarioA.status).toBe('evaluable');
      expect(scenarioA.hasHardViolations).toBe(false);
      expect(scenarioA.isCertifiedFeasible).toBe(true);
      expect(scenarioA.availableWorkWindowSecPerMovement).toBe(20);
      expect(scenarioA.intervalOccupiedWorkSec).toBe(45);
      expect(scenarioA.intervalResidualRestSec).toBe(15);
      expect(scenarioA.knownOccupiedWorkSecSum).toBe(45);
      expect(scenarioA.temporalViolations).toEqual([]);
      for (const m of scenarioA.movements) {
        expect(m.occupiedWorkSec).toBe(15);
        expect(m.residualRestSec).toBe(5);
        expect(m.isWithinWindow).toBe(true);
        expect(m.exceededBySec).toBeNull();
      }

      // Scenario B — 3 × 20s (fit esatto: residuo 0s per movimento e 0s complessivo)
      const scenarioB = evaluateEmomTemporalFeasibility({
        movements: makeThreeSecondMovements(['20 sec', '20 sec', '20 sec']),
        targetRounds: 10,
        emomIntervalSec: 60,
        emomMode: 'all_movements'
      });
      expect(scenarioB.status).toBe('evaluable');
      expect(scenarioB.hasHardViolations).toBe(false);
      expect(scenarioB.isCertifiedFeasible).toBe(true);
      expect(scenarioB.availableWorkWindowSecPerMovement).toBe(20);
      expect(scenarioB.intervalOccupiedWorkSec).toBe(60);
      expect(scenarioB.intervalResidualRestSec).toBe(0);
      expect(scenarioB.knownOccupiedWorkSecSum).toBe(60);
      expect(scenarioB.temporalViolations).toEqual([]);
      for (const m of scenarioB.movements) {
        expect(m.occupiedWorkSec).toBe(20);
        expect(m.residualRestSec).toBe(0);
        expect(m.isWithinWindow).toBe(true);
        expect(m.exceededBySec).toBeNull();
      }

      // Scenario C — 3 × 21s (3 violazioni individuali + 1 violazione cumulativa 63s > 60s)
      const exceededMovements = makeThreeSecondMovements(['21 sec', '21 sec', '21 sec']);
      const scenarioC = evaluateEmomTemporalFeasibility({
        movements: exceededMovements,
        targetRounds: 10,
        emomIntervalSec: 60,
        emomMode: 'all_movements'
      });
      expect(scenarioC.status).toBe('evaluable');
      expect(scenarioC.hasHardViolations).toBe(true);
      expect(scenarioC.isCertifiedFeasible).toBe(false);
      expect(scenarioC.availableWorkWindowSecPerMovement).toBe(20);
      expect(scenarioC.knownOccupiedWorkSecSum).toBe(63);
      expect(scenarioC.intervalOccupiedWorkSec).toBeNull();
      expect(scenarioC.intervalResidualRestSec).toBeNull();
      for (const m of scenarioC.movements) {
        expect(m.occupiedWorkSec).toBe(21);
        expect(m.residualRestSec).toBeNull();
        expect(m.isWithinWindow).toBe(false);
        expect(m.exceededBySec).toBe(1);
      }
      // 3 violazioni individuali distinte + 1 violazione cumulativa esplicita (nessuna duplicazione)
      expect(scenarioC.temporalViolations).toHaveLength(4);
      expect(scenarioC.temporalViolations.slice(0, 3).every(v => v.includes('eccedenza 1s'))).toBe(true);
      expect(scenarioC.temporalViolations[3]).toContain('63s');
      expect(scenarioC.temporalViolations[3]).toContain('eccedenza 3s');

      // Propagazione attraverso validateGeneratedMetcon()
      const plankVariant = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'plank_isometrico')!;
      const squatHoldVariant = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'air_squat_fermo')!;
      const testVariants: ExerciseVariant[] = [
        {
          ...plankVariant,
          metconMetadata: { ...plankVariant.metconMetadata!, eligibility: 'eligible' }
        },
        {
          ...squatHoldVariant,
          metconMetadata: { ...squatHoldVariant.metconMetadata!, eligibility: 'eligible' }
        },
        {
          ...plankVariant,
          id: 'wall_sit_r2',
          name: 'Wall Sit',
          metconMetadata: { ...plankVariant.metconMetadata!, eligibility: 'eligible' }
        }
      ];

      const invalidThreeMovEmom: GeneratedMetcon = {
        id: 'test_r2_emom_3x21',
        title: "EMOM 10' (All Movements)",
        type: 'emom',
        durationMin: 10,
        timeCapSec: 600,
        targetRounds: 10,
        emomIntervalSec: 60,
        emomMode: 'all_movements',
        emomTotalIntervals: 10,
        functionalMovements: exceededMovements,
        allMovements: exceededMovements,
        instructions: 'Test 3x21',
        status: 'complete'
      };
      const valC = validateGeneratedMetcon(invalidThreeMovEmom, {
        requestedDurationMin: 10,
        expectedFormat: 'emom',
        sourceVariants: testVariants,
        hardFilterContext: { inventory: fullGymInventory, format: 'emom', allowConditional: true }
      });
      expect(valC.ok).toBe(false);
      expect(valC.errors).toEqual([...scenarioC.temporalViolations]);

      // Scenario D — 3 movimenti in unità secondi: 2 parsabili, 1 non parsabile ("max" e "")
      for (const unparseable of ['max', '']) {
        const scenarioD = evaluateEmomTemporalFeasibility({
          movements: makeThreeSecondMovements(['15 sec', '18 sec', unparseable]),
          targetRounds: 10,
          emomIntervalSec: 60,
          emomMode: 'all_movements'
        });
        expect(scenarioD.status).toBe('partially_evaluable');
        expect(scenarioD.hasHardViolations).toBe(false);
        expect(scenarioD.isCertifiedFeasible).toBe(false);
        expect(scenarioD.verifiedMovements).toEqual(['plank_isometrico', 'air_squat_fermo']);
        expect(scenarioD.missingTimeMovements).toEqual(['wall_sit_r2']);
        expect(scenarioD.movements[0].occupiedWorkSec).toBe(15);
        expect(scenarioD.movements[0].residualRestSec).toBe(5);
        expect(scenarioD.movements[1].occupiedWorkSec).toBe(18);
        expect(scenarioD.movements[1].residualRestSec).toBe(2);
        expect(scenarioD.movements[2].occupiedWorkSec).toBeNull();
        expect(scenarioD.movements[2].residualRestSec).toBeNull();
        expect(scenarioD.movements[2].residualRestSec).not.toBe(0);
        expect(scenarioD.movements[2].evaluability).toBe('not_evaluable');
        expect(scenarioD.intervalOccupiedWorkSec).toBeNull();
        expect(scenarioD.intervalResidualRestSec).toBeNull();
        expect(scenarioD.knownOccupiedWorkSecSum).toBe(33);
      }
    });
  });

  describe('Blocco C — Coerenza Profilo / Protocollo, workRestCharacter e trasparenza power_sprint', () => {
    it('C1. mantiene i 5 profili canonici, non genera mai tabata/rounds_cap e valuta workRestCharacter su tutti i formati supportati', () => {
      expect(CONDITIONING_PROFILE_IDS).toEqual([
        'aerobic_endurance',
        'metabolic_threshold',
        'strength_endurance',
        'power_sprint',
        'low_impact_aerobic'
      ]);

      const expectedMatrix: Array<{
        profileId: ConditioningProfileId;
        format: 'amrap' | 'for_time' | 'emom';
        compatibility: 'aligned' | 'soft_mismatch' | 'partial_approximation' | 'incompatible';
        satisfies: boolean;
      }> = [
        { profileId: 'aerobic_endurance', format: 'amrap', compatibility: 'aligned', satisfies: true },
        { profileId: 'aerobic_endurance', format: 'emom', compatibility: 'aligned', satisfies: true },
        { profileId: 'aerobic_endurance', format: 'for_time', compatibility: 'soft_mismatch', satisfies: false },
        { profileId: 'metabolic_threshold', format: 'for_time', compatibility: 'aligned', satisfies: true },
        { profileId: 'metabolic_threshold', format: 'amrap', compatibility: 'aligned', satisfies: true },
        { profileId: 'metabolic_threshold', format: 'emom', compatibility: 'soft_mismatch', satisfies: false },
        { profileId: 'strength_endurance', format: 'emom', compatibility: 'aligned', satisfies: true },
        { profileId: 'strength_endurance', format: 'for_time', compatibility: 'soft_mismatch', satisfies: false },
        { profileId: 'strength_endurance', format: 'amrap', compatibility: 'soft_mismatch', satisfies: false },
        { profileId: 'low_impact_aerobic', format: 'emom', compatibility: 'aligned', satisfies: true },
        { profileId: 'low_impact_aerobic', format: 'amrap', compatibility: 'aligned', satisfies: true },
        { profileId: 'low_impact_aerobic', format: 'for_time', compatibility: 'soft_mismatch', satisfies: false },
        { profileId: 'power_sprint', format: 'emom', compatibility: 'partial_approximation', satisfies: false },
        { profileId: 'power_sprint', format: 'for_time', compatibility: 'incompatible', satisfies: false },
        { profileId: 'power_sprint', format: 'amrap', compatibility: 'incompatible', satisfies: false }
      ];

      for (const row of expectedMatrix) {
        const profile = getConditioningProfile(row.profileId)!;
        const coherence = evaluateWorkRestCharacterFormatCoherence(
          profile.workRestCharacter,
          row.format
        );
        expect(coherence.compatibility).toBe(row.compatibility);
        expect(coherence.satisfiesWorkRestCharacter).toBe(row.satisfies);

        const report = evaluateProtocolProfileCoherence({
          profile,
          format: row.format
        })!;
        expect(report.profileId).toBe(row.profileId);
        expect(report.workRestCharacter).toBe(profile.workRestCharacter);
        expect(report.compatibility).toBe(row.compatibility);
        expect(report.satisfiesWorkRestCharacter).toBe(row.satisfies);
      }
    });

    it('C2. power_sprint in random dà priorità a EMOM rispetto ai formati continui incompatibili e segnala i limiti reali del motore senza mai rivendicare recuperi alattacidi', () => {
      for (let i = 0; i < 6; i++) {
        const gen = generateRandomMetcon({
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: fullGymInventory,
          profileId: 'power_sprint',
          preferredType: 'random',
          durationMin: 12,
          seed: `m4333-ps-random-${i}`
        });

        expect(gen.status).toBe('complete');
        expect(gen.type).toBe('emom');
        expect(gen.selectionDiagnostics?.filteredUnsupportedProfileFormats).toEqual(['tabata']);
        expect(gen.protocolCoherence?.profileId).toBe('power_sprint');
        expect(gen.protocolCoherence?.workRestCharacter).toBe('short_burst_high_rest');
        expect(gen.protocolCoherence?.compatibility).toBe('partial_approximation');
        expect(gen.protocolCoherence?.satisfiesWorkRestCharacter).toBe(false);
        expect(gen.protocolCoherence?.engineCapabilityLimit).toContain('workSec/restSec');
        expect(gen.reasons?.some(r => r.includes('short_burst_high_rest'))).toBe(true);
      }
    });

    it('C3. power_sprint con preferredType esplicito amrap o for_time preserva la scelta utente e dichiara esplicitamente incompatibilità e limiti', () => {
      for (const continuousFmt of ['amrap', 'for_time'] as const) {
        const gen = generateRandomMetcon({
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: fullGymInventory,
          profileId: 'power_sprint',
          preferredType: continuousFmt,
          durationMin: 10,
          seed: `m4333-ps-explicit-${continuousFmt}`
        });

        expect(gen.status).toBe('complete');
        expect(gen.type).toBe(continuousFmt);
        expect(gen.protocolCoherence?.compatibility).toBe('incompatible');
        expect(gen.protocolCoherence?.satisfiesWorkRestCharacter).toBe(false);
        expect(gen.protocolCoherence?.protocolFamily).toBe('continuous');
        expect(gen.protocolCoherence?.engineCapabilityLimit).toContain('short_burst_high_rest');
        expect(
          gen.reasons?.some(r => r.includes('Incompatibilità strutturale') && r.includes('short_burst_high_rest'))
        ).toBe(true);
      }
    });

    it('C4. power_sprint ripiega deterministicamente su formato continuo quando EMOM non è pianificabile e segnala incompatibilità senza certificare lo stimolo', () => {
      // 11 minuti = 660s non divisibili per intervallo EMOM 45s -> EMOM impossibile, fallback reale a for_time
      const runA = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory,
        profileId: 'power_sprint',
        preferredType: 'random',
        durationMin: 11,
        emomIntervalSec: 45,
        seed: 'm4333-r2-ps-fallback'
      });
      const runB = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory,
        profileId: 'power_sprint',
        preferredType: 'random',
        durationMin: 11,
        emomIntervalSec: 45,
        seed: 'm4333-r2-ps-fallback'
      });

      expect(runA.status).toBe('complete');
      expect(runA.type).toBe('for_time');
      expect(runA.type).toBe(runB.type);
      expect(runA.allMovements).toEqual(runB.allMovements);
      expect(runA.protocolCoherence).toEqual(runB.protocolCoherence);
      expect(runA.reasons).toEqual(runB.reasons);

      // Anche se status === 'complete', il fallback NON è compatibile con lo stimolo power_sprint
      expect(runA.protocolCoherence?.profileId).toBe('power_sprint');
      expect(runA.protocolCoherence?.workRestCharacter).toBe('short_burst_high_rest');
      expect(runA.protocolCoherence?.compatibility).toBe('incompatible');
      expect(runA.protocolCoherence?.satisfiesWorkRestCharacter).toBe(false);
      expect(runA.protocolCoherence?.engineCapabilityLimit).toContain('short_burst_high_rest');
      expect(runA.temporalFeasibility?.isCertifiedFeasible).toBe(false);
      expect(
        runA.reasons?.some(r => r.includes('Incompatibilità strutturale') && r.includes('short_burst_high_rest'))
      ).toBe(true);
      expect(
        runA.reasons?.some(r => r.includes('non dispone di un protocollo intervallato workSec/restSec'))
      ).toBe(true);
    });

    it('C5. evaluateProtocolProfileCoherence segnala esplicitamente violazioni temporali EMOM hard anche quando status === evaluable senza alterare compatibility/satisfiesWorkRestCharacter', () => {
      const violatedEmomReport = evaluateEmomTemporalFeasibility({
        movements: [
          { variantId: 'plank_1', name: 'Plank', repsOrDist: '21 sec', prescriptionUnit: 'secondi' },
          { variantId: 'hold_2', name: 'Hollow Hold', repsOrDist: '21 sec', prescriptionUnit: 'secondi' },
          { variantId: 'sit_3', name: 'Wall Sit', repsOrDist: '21 sec', prescriptionUnit: 'secondi' }
        ],
        targetRounds: 10,
        emomIntervalSec: 60,
        emomMode: 'all_movements'
      });
      expect(violatedEmomReport.status).toBe('evaluable');
      expect(violatedEmomReport.hasHardViolations).toBe(true);
      expect(violatedEmomReport.isCertifiedFeasible).toBe(false);

      const powerSprint = getConditioningProfile('power_sprint')!;
      const psCoherence = evaluateProtocolProfileCoherence({
        profile: powerSprint,
        format: 'emom',
        temporalFeasibility: violatedEmomReport
      })!;
      expect(psCoherence.compatibility).toBe('partial_approximation');
      expect(psCoherence.satisfiesWorkRestCharacter).toBe(false);
      const psHardViolationLines = psCoherence.rationale.filter(r =>
        r.includes('Violazioni temporali EMOM hard rilevate (4)')
      );
      expect(psHardViolationLines).toHaveLength(1);
      expect(psHardViolationLines[0]).toContain('isCertifiedFeasible = false');
      expect(psCoherence.rationale.some(r => r.includes('non è noto per tutti i movimenti'))).toBe(false);

      const strengthEndurance = getConditioningProfile('strength_endurance')!;
      const seCoherence = evaluateProtocolProfileCoherence({
        profile: strengthEndurance,
        format: 'emom',
        temporalFeasibility: violatedEmomReport
      })!;
      expect(seCoherence.compatibility).toBe('aligned');
      expect(seCoherence.satisfiesWorkRestCharacter).toBe(true);
      expect(
        seCoherence.rationale.filter(r => r.includes('Violazioni temporali EMOM hard rilevate (4)'))
      ).toHaveLength(1);
    });
  });

  describe('Determinismo, versioning regole e integrità preset storici', () => {
    it('D1. mantiene stretto determinismo senza Math.random e preserva RULES_VERSION 2.3.0 e preset/WOD legacy invariati', () => {
      const spy = vi.spyOn(Math, 'random').mockImplementation(() => {
        throw new Error('Math.random vietato');
      });

      const a = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory,
        profileId: 'strength_endurance',
        preferredType: 'random',
        durationMin: 12,
        seed: 'm4333-det-seed'
      });
      const b = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory,
        profileId: 'strength_endurance',
        preferredType: 'random',
        durationMin: 12,
        seed: 'm4333-det-seed'
      });

      expect(spy).not.toHaveBeenCalled();
      expect(METCON_GENERATOR_RULES_VERSION).toBe('2.3.0');
      expect(a.generationMetadata?.rulesVersion).toBe('2.3.0');
      expect(a.type).toBe(b.type);
      expect(a.allMovements).toEqual(b.allMovements);
      expect(a.temporalFeasibility).toEqual(b.temporalFeasibility);
      expect(a.protocolCoherence).toEqual(b.protocolCoherence);
      expect(a.reasons).toEqual(b.reasons);

      // Preset legacy e WOD storici immutati
      const roundsCapPresets = DEFAULT_WEEKLY_ROUTINES.filter(
        r => r.metcon?.type === 'rounds_cap'
      );
      expect(roundsCapPresets.length).toBeGreaterThan(0);
      for (const r of roundsCapPresets) {
        expect(r.metcon?.durationSec).toBe(540);
        expect(r.metcon?.timeCapSec).toBe(600);
      }
      expect(toNavySealMetconConfig(NAVY_SEAL_WORKOUTS[0]).type).toBe(
        NAVY_SEAL_WORKOUTS[0].type
      );
      const crossfitLog = toNavySealMetconResultLog(CROSSFIT_BENCHMARK_WODS[0]);
      expect(crossfitLog.type).toBe(CROSSFIT_BENCHMARK_WODS[0].type);
      expect(crossfitLog.title).toContain(CROSSFIT_BENCHMARK_WODS[0].name);
    });
  });
});
