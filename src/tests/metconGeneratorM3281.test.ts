import { describe, expect, it, vi } from 'vitest';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { ExerciseVariant } from '../types/workout';
import { createMetconInventoryFromPreset, customizeMetconInventory } from '../utils/metconInventory';
import {
  computeEffectiveEmomMovementWindowSec,
  scalePrescriptionForDuration
} from '../utils/metconCandidateAdapter';
import { evaluateCandidateHardConstraints } from '../utils/metconHardFilter';
import {
  generateRandomMetcon,
  METCON_GENERATOR_RULES_VERSION,
  toMetconConfig,
  toMetconResultLog,
  validateGeneratedMetcon
} from '../utils/metconGenerator';
import {
  resolveExactEmomPlansForDuration,
  resolveMetconTimeCapSec,
  tryComputeEmomTiming
} from '../utils/metconTiming';
import { analyzeMetconContext } from '../utils/metconContextAnalyzer';
import { normalizeVariantMetconMetadata } from '../utils/metconCatalog';
import { extractMetconUiDiagnostics } from '../utils/metconUiOptions';

const fullGym = createMetconInventoryFromPreset('full_gym');
const bwOnly = createMetconInventoryFromPreset('bodyweight_only');

function getVariant(id: string): ExerciseVariant {
  const found = INITIAL_EXERCISE_VARIANTS.find(v => v.id === id);
  if (!found) throw new Error(`Missing variant fixture: ${id}`);
  return found;
}

describe('FASE M.3.2.8.1 — Fattibilità EMOM, durata esatta, gerarchia fallback, random format e validatore finale', () => {
  describe('T1 — Durata EMOM esatta (9, 11, 15, 4 stazioni, vari conteggi)', () => {
    it('rispetta esattamente la durata richiesta per 9, 11, 15 min e con 4 stazioni / vari numeri di movimenti', () => {
      for (const durationMin of [9, 11, 15]) {
        for (const functionalCount of [2, 3] as const) {
          const gen = generateRandomMetcon({
            variants: INITIAL_EXERCISE_VARIANTS,
            inventory: fullGym,
            preferredType: 'emom',
            durationMin,
            functionalCount,
            seed: `t1-full-${durationMin}-${functionalCount}`
          });
          expect(gen.status).toBe('complete');
          expect(gen.type).toBe('emom');
          expect(gen.durationMin).toBe(durationMin);
          expect(gen.timeCapSec).toBe(durationMin * 60);
          expect(gen.functionalMovements).toHaveLength(functionalCount);
          expect(gen.allMovements.length).toBeLessThanOrEqual(6);
          expect(gen.allMovements).toHaveLength(
            gen.functionalMovements.length + (gen.cardioMovements?.length ?? 0)
          );
        }

        const genBw = generateRandomMetcon({
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: bwOnly,
          preferredType: 'emom',
          durationMin,
          functionalCount: 2,
          seed: `t1-bw-${durationMin}`
        });
        expect(genBw.status).toBe('complete');
        expect(genBw.durationMin).toBe(durationMin);
        expect(genBw.timeCapSec).toBe(durationMin * 60);
        expect(genBw.allMovements).toHaveLength(2);
      }

      // 4 stazioni su 9, 12, 15 min in alternating_station esatto (senza scivolare a 8 o 16)
      for (const durationMin of [9, 12, 15]) {
        const gen4 = generateRandomMetcon({
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: fullGym,
          preferredType: 'emom',
          emomMode: 'alternating_station',
          durationMin,
          functionalCount: 3,
          cardioCount: 1,
          seed: `t1-4st-${durationMin}`
        });
        expect(gen4.status).toBe('complete');
        expect(gen4.emomMode).toBe('alternating_station');
        expect(gen4.allMovements).toHaveLength(4);
        expect(gen4.durationMin).toBe(durationMin);
        expect(gen4.timeCapSec).toBe(durationMin * 60);
      }

      // Combinazione esplicita matematicamente incompatibile (11' + alternating_station + 60s) -> invalid_options, mai 8' o 12'
      const impossible = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym,
        preferredType: 'emom',
        emomMode: 'alternating_station',
        emomIntervalSec: 60,
        durationMin: 11,
        seed: 't1-impossible'
      });
      expect(impossible.status).toBe('invalid_options');
      expect(impossible.allMovements).toEqual([]);
    });
  });

  describe('T2 — Modalità EMOM (alternating_station e all_movements)', () => {
    it('produce intervalli, rotazioni e durata totale esatti in entrambe le modalità', () => {
      const alt = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym,
        preferredType: 'emom',
        emomMode: 'alternating_station',
        emomIntervalSec: 60,
        durationMin: 12,
        functionalCount: 3,
        cardioCount: 1,
        seed: 't2-alt-12'
      });
      expect(alt.status).toBe('complete');
      expect(alt.emomMode).toBe('alternating_station');
      expect(alt.emomIntervalSec).toBe(60);
      expect(alt.allMovements).toHaveLength(4);
      expect(alt.targetRounds).toBe(3);
      expect(alt.emomTotalIntervals).toBe(12);
      expect(alt.timeCapSec).toBe(720);
      expect(alt.durationMin).toBe(12);

      const allMov = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym,
        preferredType: 'emom',
        emomMode: 'all_movements',
        emomIntervalSec: 60,
        durationMin: 11,
        functionalCount: 2,
        seed: 't2-all-11'
      });
      expect(allMov.status).toBe('complete');
      expect(allMov.emomMode).toBe('all_movements');
      expect(allMov.emomIntervalSec).toBe(60);
      expect(allMov.allMovements).toHaveLength(3);
      expect(allMov.targetRounds).toBe(11);
      expect(allMov.emomTotalIntervals).toBe(11);
      expect(allMov.timeCapSec).toBe(660);
      expect(allMov.durationMin).toBe(11);

      const timingCheck = tryComputeEmomTiming({
        movementsCount: allMov.allMovements.length,
        targetRounds: allMov.targetRounds!,
        emomIntervalSec: allMov.emomIntervalSec,
        emomMode: allMov.emomMode
      });
      expect(timingCheck.ok).toBe(true);
      if (timingCheck.ok) {
        expect(timingCheck.value.totalDurationSec).toBe(allMov.timeCapSec);
        expect(timingCheck.value.totalIntervals).toBe(allMov.emomTotalIntervals);
      }
    });

    it('seleziona automaticamente all_movements su durata incompatibile con alternating_station e non sostituisce mai una modalità esplicita', () => {
      // 11 min (660s) con 3 movimenti non è divisibile da nessun intervallo supportato in alternating_station (30,45,60,90,120 * 3)
      const autoPlans = resolveExactEmomPlansForDuration({
        requestedDurationMin: 11,
        movementsCount: 3
      });
      expect(autoPlans.length).toBeGreaterThan(0);
      expect(autoPlans.every(p => p.emomMode === 'all_movements')).toBe(true);
      expect(autoPlans[0].emomMode).toBe('all_movements');
      expect(autoPlans[0].intervalSec).toBe(60);
      expect(autoPlans[0].targetRounds).toBe(11);
      expect(autoPlans[0].totalIntervals).toBe(11);
      expect(autoPlans[0].totalDurationMin).toBe(11);
      expect(autoPlans[0].totalDurationSec).toBe(660);

      // Generatore senza emomMode esplicito su 11' con 3 movimenti (1 cardio + 2 funzionali):
      // deve selezionare all_movements mantenendo durata 11' esatta
      const autoGen = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym,
        preferredType: 'emom',
        durationMin: 11,
        functionalCount: 2,
        seed: 'm32811-auto-all-movements-11'
      });
      expect(autoGen.status).toBe('complete');
      expect(autoGen.type).toBe('emom');
      expect(autoGen.emomMode).toBe('all_movements');
      expect(autoGen.durationMin).toBe(11);
      expect(autoGen.timeCapSec).toBe(660);
      expect(autoGen.emomIntervalSec).toBe(60);
      expect(autoGen.targetRounds).toBe(11);
      expect(autoGen.emomTotalIntervals).toBe(11);
      expect(autoGen.allMovements).toHaveLength(3);
      expect(autoGen.generationMetadata?.rulesVersion).toBe(METCON_GENERATOR_RULES_VERSION);

      // Vincolo fondamentale: se il chiamante impone emomMode: 'alternating_station' su 11' e 3 movimenti
      // (anche senza fissare emomIntervalSec, con cardioPolicy: 'required'), NON deve ripiegare su all_movements
      const explicitAltPlans = resolveExactEmomPlansForDuration({
        requestedDurationMin: 11,
        movementsCount: 3,
        preferredMode: 'alternating_station'
      });
      expect(explicitAltPlans).toEqual([]);

      const explicitAltReqCardio = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym,
        preferredType: 'emom',
        emomMode: 'alternating_station',
        cardioPolicy: 'required',
        durationMin: 11,
        functionalCount: 2,
        seed: 'm32811-explicit-alt-11-invalid-req'
      });
      expect(explicitAltReqCardio.status).toBe('invalid_options');
      expect(explicitAltReqCardio.allMovements).toEqual([]);

      // E con intervallo esplicito incompatibile (60s su 11'), neppure prefer_if_available può sostituire alternating_station con all_movements
      const explicitAlt60 = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym,
        preferredType: 'emom',
        emomMode: 'alternating_station',
        emomIntervalSec: 60,
        durationMin: 11,
        functionalCount: 2,
        seed: 'm32811-explicit-alt-11-60s'
      });
      expect(explicitAlt60.status).toBe('invalid_options');
      expect(explicitAlt60.allMovements).toEqual([]);
    });
  });

  describe('T3 — Prescrizioni EMOM coerenti con il tempo disponibile e unità preservate', () => {
    it('scala le prescrizioni EMOM sul tempo disponibile per movimento, non sulla durata totale 9..15', () => {
      const repRange = { unit: 'ripetizioni' as const, min: 10, max: 30 };

      // In EMOM 15' con stazione 60s il volume per stazione NON diventa il massimo da AMRAP 15'
      const amrap15 = scalePrescriptionForDuration(repRange, 15, 'amrap');
      const emom15Default = scalePrescriptionForDuration(repRange, 15, 'emom');
      const emom9Default = scalePrescriptionForDuration(repRange, 9, 'emom');
      expect(amrap15).toBe(20);
      expect(emom15Default).toBe(emom9Default);
      expect(emom15Default!).toBeLessThan(amrap15!);

      // all_movements con 3 movimenti in 60s (20s/mov) <= alternating_station 60s (60s/mov)
      const emomAlt60 = scalePrescriptionForDuration(repRange, 12, 'emom', {
        emomMode: 'alternating_station',
        emomIntervalSec: 60,
        movementsCount: 3
      });
      const emomAll60x3 = scalePrescriptionForDuration(repRange, 12, 'emom', {
        emomMode: 'all_movements',
        emomIntervalSec: 60,
        movementsCount: 3
      });
      expect(emomAll60x3!).toBeLessThan(emomAlt60!);

      // secondi: rifiuta prescrizioni la cui durata minima supera il tempo disponibile nella finestra
      const secRange = { unit: 'secondi' as const, min: 20, max: 60 };
      expect(
        scalePrescriptionForDuration(secRange, 12, 'emom', {
          emomMode: 'all_movements',
          emomIntervalSec: 60,
          movementsCount: 4 // 15s/mov < min 20s
        })
      ).toBeNull();

      const secAlt45 = scalePrescriptionForDuration(secRange, 9, 'emom', {
        emomMode: 'alternating_station',
        emomIntervalSec: 45,
        movementsCount: 4
      });
      expect(secAlt45).not.toBeNull();
      expect(secAlt45!).toBeGreaterThanOrEqual(20);
      expect(secAlt45!).toBeLessThanOrEqual(45);

      // End-to-end: su EMOM 15' alternating_station 60s, air_bike resta in calorie e sotto il max 15'
      const genEmom15 = generateRandomMetcon({
        variants: [
          getVariant('air_bike'), // 8..25 cal
          getVariant('air_squat'),
          getVariant('push_up')
        ],
        inventory: fullGym,
        preferredType: 'emom',
        emomMode: 'alternating_station',
        emomIntervalSec: 60,
        durationMin: 15,
        functionalCount: 2,
        seed: 't3-e2e-15'
      });
      expect(genEmom15.status).toBe('complete');
      expect(genEmom15.cardioMovement?.prescriptionUnit).toBe('calorie');
      expect(genEmom15.cardioMovement?.caloriesKcal).toBeLessThan(25);
      expect(genEmom15.cardioMovement?.distanceMeters).toBeUndefined();
      expect(genEmom15.allMovements.every(m => m.weightKg === undefined)).toBe(true);
    });

    it('Caso C1 — finestre EMOM < 15s (unità diverse dai secondi): usa la finestra reale e non supera il minimo di catalogo', () => {
      // 30s / 3 movimenti = 10s effettivi; 30s / 4 movimenti = 7.5s effettivi (nessun clamp artificiale a 15s)
      const win10 = computeEffectiveEmomMovementWindowSec(11, {
        emomMode: 'all_movements',
        emomIntervalSec: 30,
        movementsCount: 3
      });
      const win75 = computeEffectiveEmomMovementWindowSec(10, {
        emomMode: 'all_movements',
        emomIntervalSec: 30,
        movementsCount: 4
      });
      expect(win10).toBe(10);
      expect(win75).toBe(7.5);

      const repRange = { unit: 'ripetizioni' as const, min: 10, max: 30 };
      const calRange = { unit: 'calorie' as const, min: 8, max: 25 };
      const meterRange = { unit: 'metri' as const, min: 150, max: 600 };
      const shuttleVariant = getVariant('shuttle_run_metcon');
      const shuttleMeterRange = shuttleVariant.metconMetadata!.prescriptions!.find(
        p => p.unit === 'metri'
      )!;
      expect(shuttleMeterRange).toEqual({ unit: 'metri', min: 40, max: 200 });

      expect(
        scalePrescriptionForDuration(repRange, 11, 'emom', {
          emomMode: 'all_movements',
          emomIntervalSec: 30,
          movementsCount: 3
        })
      ).toBe(10);
      expect(
        scalePrescriptionForDuration(calRange, 10, 'emom', {
          emomMode: 'all_movements',
          emomIntervalSec: 30,
          movementsCount: 4
        })
      ).toBe(8);
      expect(
        scalePrescriptionForDuration(meterRange, 11, 'emom', {
          emomMode: 'all_movements',
          emomIntervalSec: 30,
          movementsCount: 3
        })
      ).toBe(150);

      // M.3.2.8.1.2.1: prescrizioni a valore fisso (min === max) con decimale conservano Math.round(range.min)
      // sia in finestre <= 15s che > 15s, coerentemente con lo scaling non-EMOM
      const fixedDecimalReps = { unit: 'ripetizioni' as const, min: 10.6, max: 10.6 };
      const fixedDecimalMeters = { unit: 'metri' as const, min: 40.4, max: 40.4 };
      expect(
        scalePrescriptionForDuration(fixedDecimalReps, 11, 'emom', {
          emomMode: 'all_movements',
          emomIntervalSec: 30,
          movementsCount: 3 // 10s/mov
        })
      ).toBe(11);
      expect(
        scalePrescriptionForDuration(fixedDecimalReps, 12, 'emom', {
          emomMode: 'alternating_station',
          emomIntervalSec: 60,
          movementsCount: 3 // 60s/mov
        })
      ).toBe(11);
      expect(scalePrescriptionForDuration(fixedDecimalReps, 12, 'amrap')).toBe(11);
      expect(
        scalePrescriptionForDuration(fixedDecimalMeters, 11, 'emom', {
          emomMode: 'all_movements',
          emomIntervalSec: 30,
          movementsCount: 3 // 10s/mov
        })
      ).toBe(40);

      // M.3.2.8.1.2: metri non fissi con minimo non multiplo di 25 (42..200 e shuttle_run_metcon 40..200)
      // con ratio === 0 (finestra 10s e 15s) devono restituire esattamente il minimo (42 e 40, non 50)
      expect(
        scalePrescriptionForDuration({ unit: 'metri', min: 42, max: 200 }, 11, 'emom', {
          emomMode: 'all_movements',
          emomIntervalSec: 30,
          movementsCount: 3 // 10s/mov
        })
      ).toBe(42);
      expect(
        scalePrescriptionForDuration(shuttleMeterRange, 11, 'emom', {
          emomMode: 'all_movements',
          emomIntervalSec: 30,
          movementsCount: 3 // 10s/mov
        })
      ).toBe(40);
      expect(
        scalePrescriptionForDuration(shuttleMeterRange, 11, 'emom', {
          emomMode: 'all_movements',
          emomIntervalSec: 30,
          movementsCount: 2 // 15s/mov
        })
      ).toBe(40);

      // Con finestre > 15s continua l'arrotondamento esistente a multipli di 25 (es. 45s -> 75m, 60s -> 100m)
      expect(
        scalePrescriptionForDuration(shuttleMeterRange, 12, 'emom', {
          emomMode: 'alternating_station',
          emomIntervalSec: 45,
          movementsCount: 4
        })
      ).toBe(75);
      expect(
        scalePrescriptionForDuration(shuttleMeterRange, 12, 'emom', {
          emomMode: 'alternating_station',
          emomIntervalSec: 60,
          movementsCount: 3
        })
      ).toBe(100);

      // End-to-end con EMOM all_movements 30s x 3 movimenti (10s/mov < 15s) incluso shuttle_run_metcon
      const sub15ShuttleGen = generateRandomMetcon({
        variants: [
          shuttleVariant, // metri: min 40, max 200
          getVariant('air_squat'), // ripetizioni: min 10
          getVariant('push_up') // ripetizioni: min 8
        ],
        inventory: fullGym,
        preferredType: 'emom',
        emomMode: 'all_movements',
        emomIntervalSec: 30,
        durationMin: 11,
        functionalCount: 2,
        seed: 'm32812-shuttle-10s'
      });

      expect(sub15ShuttleGen.status).toBe('complete');
      expect(sub15ShuttleGen.cardioMovement?.variantId).toBe('shuttle_run_metcon');
      expect(sub15ShuttleGen.cardioMovement?.prescriptionUnit).toBe('metri');
      expect(sub15ShuttleGen.cardioMovement?.distanceMeters).toBe(40);
      expect(sub15ShuttleGen.cardioMovement?.repsOrDist).toBe('40 metri');

      // End-to-end con air_bike (calorie) + air_squat + push_up su 10s/mov
      const sub15Gen = generateRandomMetcon({
        variants: [
          getVariant('air_bike'), // calorie: min 8
          getVariant('air_squat'), // ripetizioni: min 10
          getVariant('push_up') // ripetizioni: min 8
        ],
        inventory: fullGym,
        preferredType: 'emom',
        emomMode: 'all_movements',
        emomIntervalSec: 30,
        durationMin: 11,
        functionalCount: 2,
        seed: 'm32811-c1-sub15'
      });

      expect(sub15Gen.status).toBe('complete');
      expect(sub15Gen.emomMode).toBe('all_movements');
      expect(sub15Gen.emomIntervalSec).toBe(30);
      expect(sub15Gen.durationMin).toBe(11);
      expect(sub15Gen.cardioMovement?.prescriptionUnit).toBe('calorie');
      expect(sub15Gen.cardioMovement?.caloriesKcal).toBe(8);
      const funcById = new Map(sub15Gen.functionalMovements.map(m => [m.variantId, m]));
      expect(funcById.get('air_squat')?.repsNum).toBe(10);
      expect(funcById.get('push_up')?.repsNum).toBe(8);
      expect(sub15Gen.generationMetadata?.rulesVersion).toBe(METCON_GENERATOR_RULES_VERSION);
    });

    it('Caso C2 — finestre EMOM < 15s (unità secondi): rifiuta prescrizioni > finestra reale e il validatore finale blocca anomalie', () => {
      // min = 12s <= 15s, ma finestra reale = 10s (30s / 3 movimenti): DEVE essere rifiutata (prova assenza finestra fittizia 15s)
      const secMin12 = { unit: 'secondi' as const, min: 12, max: 40 };
      expect(
        scalePrescriptionForDuration(secMin12, 11, 'emom', {
          emomMode: 'all_movements',
          emomIntervalSec: 30,
          movementsCount: 3
        })
      ).toBeNull();

      // min = 8s <= 10s è invece ammissibile e resta <= 10s
      const secMin8 = { unit: 'secondi' as const, min: 8, max: 30 };
      const scaled8 = scalePrescriptionForDuration(secMin8, 11, 'emom', {
        emomMode: 'all_movements',
        emomIntervalSec: 30,
        movementsCount: 3
      });
      expect(scaled8).toBe(8);

      // End-to-end: movimento con soli secondi (min 12s) in EMOM 30s / 3 movimenti (10s/mov) viene rifiutato
      const holdMin12Variant: ExerciseVariant = {
        ...getVariant('plank_isometrico'),
        id: 'hold_min_12_test',
        name: 'Hold 12s Test',
        metconMetadata: {
          ...getVariant('plank_isometrico').metconMetadata!,
          prescriptions: [{ unit: 'secondi', min: 12, max: 40 }]
        }
      };

      const rejectedWithCardio = generateRandomMetcon({
        variants: [getVariant('air_bike'), getVariant('air_squat'), holdMin12Variant],
        inventory: fullGym,
        preferredType: 'emom',
        emomMode: 'all_movements',
        emomIntervalSec: 30,
        cardioPolicy: 'required',
        durationMin: 11,
        functionalCount: 2,
        seed: 'm32811-c2-reject-sec-cardio'
      });
      expect(rejectedWithCardio.status).not.toBe('complete');
      expect(rejectedWithCardio.allMovements).toEqual([]);

      // Anche con prefer_if_available, plank_isometrico (min 20s) supera sia 10s (3 mov) sia 15s (2 mov) e non entra mai in un EMOM complete
      const rejectedPlank = generateRandomMetcon({
        variants: [getVariant('air_bike'), getVariant('air_squat'), getVariant('plank_isometrico')],
        inventory: fullGym,
        preferredType: 'emom',
        emomMode: 'all_movements',
        emomIntervalSec: 30,
        durationMin: 11,
        functionalCount: 2,
        seed: 'm32811-c2-reject-plank20'
      });
      expect(rejectedPlank.status).not.toBe('complete');
      expect(rejectedPlank.allMovements).toEqual([]);

      // Coerenza del validatore finale: se si tenta di far passare un movimento in secondi > 10s in EMOM all_movements 30s x 3, rifiuta
      const baseValid = generateRandomMetcon({
        variants: [getVariant('air_bike'), getVariant('air_squat'), getVariant('push_up')],
        inventory: fullGym,
        preferredType: 'emom',
        emomMode: 'all_movements',
        emomIntervalSec: 30,
        durationMin: 11,
        functionalCount: 2,
        seed: 'm32811-c2-validator'
      });
      expect(baseValid.status).toBe('complete');

      const invalidSecCandidate = {
        ...baseValid,
        functionalMovements: [
          baseValid.functionalMovements[0],
          {
            variantId: holdMin12Variant.id,
            name: holdMin12Variant.name,
            repsOrDist: '12 sec',
            prescriptionUnit: 'secondi' as const
          }
        ]
      };
      invalidSecCandidate.allMovements = [
        invalidSecCandidate.cardioMovement!,
        ...invalidSecCandidate.functionalMovements
      ];

      const validationRes = validateGeneratedMetcon(invalidSecCandidate, {
        requestedDurationMin: 11,
        expectedFormat: 'emom',
        expectedEmomMode: 'all_movements',
        expectedEmomIntervalSec: 30,
        hardFilterContext: { inventory: fullGym, format: 'emom' },
        sourceVariants: [getVariant('air_bike'), getVariant('air_squat'), holdMin12Variant]
      });
      expect(validationRes.ok).toBe(false);
      expect(validationRes.errors.some(e => e.includes('superiore al tempo disponibile'))).toBe(true);
    });
  });

  describe('T4 — Validatore finale puro e non mutante', () => {
    it('accetta output validi e rigetta durate incoerenti, prescrizioni invalide e violazioni Hard Filter senza mutare', () => {
      const valid = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym,
        preferredType: 'emom',
        durationMin: 12,
        functionalCount: 3,
        seed: 't4-valid'
      });
      expect(valid.status).toBe('complete');

      const baseCtx = {
        requestedDurationMin: 12,
        expectedFormat: 'emom' as const,
        hardFilterContext: { inventory: fullGym, format: 'emom' as const },
        sourceVariants: INITIAL_EXERCISE_VARIANTS
      };

      const snapshotBefore = structuredClone(valid);
      expect(validateGeneratedMetcon(valid, baseCtx)).toEqual({ ok: true, errors: [] });
      expect(valid).toEqual(snapshotBefore);

      // Durata incoerente
      const badDuration = { ...valid, durationMin: 10 };
      const badDurationRes = validateGeneratedMetcon(badDuration, baseCtx);
      expect(badDurationRes.ok).toBe(false);
      expect(badDurationRes.errors.length).toBeGreaterThan(0);

      // Prescrizione non valida (caloriesKcal <= 0 o campo sbagliato)
      const badPrescription = {
        ...valid,
        allMovements: valid.allMovements.map((m, i) =>
          i === 0 ? { ...m, caloriesKcal: 0 } : m
        ),
        cardioMovement: valid.cardioMovement ? { ...valid.cardioMovement, caloriesKcal: 0 } : undefined
      };
      expect(validateGeneratedMetcon(badPrescription, baseCtx).ok).toBe(false);

      // Candidato escluso dall'Hard Filter (es. movimento con sbarra su inventario bodyweight_only)
      const pullup = getVariant('trazioni_sbarra');
      const bwForbidden = {
        ...valid,
        functionalMovements: [
          {
            variantId: pullup.id,
            name: pullup.name,
            repsOrDist: '10 rip',
            prescriptionUnit: 'ripetizioni' as const,
            repsNum: 10
          },
          ...valid.functionalMovements.slice(1)
        ]
      };
      const validCardios = valid.cardioMovements ?? (valid.cardioMovement ? [valid.cardioMovement] : []);
      bwForbidden.allMovements = [...validCardios, ...bwForbidden.functionalMovements];
      expect(
        validateGeneratedMetcon(bwForbidden, {
          ...baseCtx,
          hardFilterContext: { inventory: bwOnly, format: 'emom' }
        }).ok
      ).toBe(false);
    });
  });

  describe('T5 — Fallback controllato e politica cardio (ADR 002 D-06)', () => {
    it('conserva il cardio riducendo da 3 a 2 solo quando functionalCount è omesso, e ricorre a solo-funzionale sotto prefer_if_available', () => {
      const sharedRgCardio: ExerciseVariant = {
        ...getVariant('shuttle_run_metcon'),
        id: 'cardio_rg_shared',
        metconMetadata: {
          ...getVariant('shuttle_run_metcon').metconMetadata!,
          redundancyGroup: 'shared_locomotion_rg'
        }
      };
      const func1 = getVariant('push_up');
      const func2 = getVariant('air_squat');
      const func3SharedRg: ExerciseVariant = {
        ...getVariant('burpees_classici'),
        id: 'func_rg_shared',
        metconMetadata: {
          ...getVariant('burpees_classici').metconMetadata!,
          redundancyGroup: 'shared_locomotion_rg'
        }
      };

      // Con cardioPolicy: 'required' e functionalCount omesso, scala da 3 a 2 conservando il cardio
      const genRequired = generateRandomMetcon({
        variants: [sharedRgCardio, func1, func2, func3SharedRg],
        inventory: fullGym,
        preferredType: 'amrap',
        cardioPolicy: 'required',
        seed: 't5-preserve-cardio'
      });

      expect(genRequired.status).toBe('complete');
      expect(genRequired.cardioMovement).toBeDefined();
      expect(genRequired.cardioMovement?.variantId).toBe('cardio_rg_shared');
      expect(genRequired.functionalMovements).toHaveLength(2);

      // Con functionalCount: 3 esplicito e cardioPolicy: 'required', NON viola la scelta esplicita
      const blockedExplicit = generateRandomMetcon({
        variants: [sharedRgCardio, func1, func2, func3SharedRg],
        inventory: fullGym,
        preferredType: 'amrap',
        functionalCount: 3,
        cardioPolicy: 'required',
        seed: 't5-preserve-cardio'
      });
      expect(blockedExplicit.status).toBe('insufficient_candidates');
    });

    it('ricorre a solo-funzionale quando nessuna combinazione con cardio è possibile', () => {
      const collidingCardio: ExerciseVariant = {
        ...getVariant('air_bike'),
        id: 'colliding_cardio',
        metconMetadata: {
          ...getVariant('air_bike').metconMetadata!,
          redundancyGroup: 'universal_rg'
        }
      };
      const f1Distinct = getVariant('push_up');
      const f2: ExerciseVariant = {
        ...getVariant('air_squat'),
        metconMetadata: { ...getVariant('air_squat').metconMetadata!, redundancyGroup: 'universal_rg' }
      };
      const gen = generateRandomMetcon({
        variants: [collidingCardio, f1Distinct, f2],
        inventory: fullGym,
        preferredType: 'amrap',
        functionalCount: 2,
        cardioPolicy: 'prefer_if_available',
        seed: 't5-fallback-func-only'
      });

      expect(gen.status).toBe('complete');
      expect(gen.cardioMovement).toBeUndefined();
      expect(gen.functionalMovements).toHaveLength(2);
    });
  });

  describe('T6 — Selezione random del formato (formati supportati)', () => {
    it('seleziona un formato valido quando preferredType è random, rispettando single-format e copertura formati supportati', () => {
      // Caso 1: singolo formato valido
      const singleFmtCatalog: ExerciseVariant[] = [
        getVariant('air_bike'),
        getVariant('air_squat'),
        getVariant('push_up')
      ].map(v => ({
        ...v,
        metconMetadata: { ...v.metconMetadata!, allowedFormats: ['emom'] }
      }));
      const singleGen = generateRandomMetcon({
        variants: singleFmtCatalog,
        inventory: fullGym,
        preferredType: 'random',
        durationMin: 12,
        functionalCount: 2,
        seed: 't6-single'
      });
      expect(singleGen.status).toBe('complete');
      expect(singleGen.type).toBe('emom');

      // Caso 2: tutti i formati supportati validi -> raggiunge amrap, for_time ed emom senza fallbackLevel legacy
      const seenTypes = new Set<string>();
      for (let i = 0; i < 40; i++) {
        const gen = generateRandomMetcon({
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: fullGym,
          preferredType: 'random',
          durationMin: 12,
          functionalCount: 2,
          seed: `t6-tie-${i}`
        });
        expect(gen.status).toBe('complete');
        expect(['amrap', 'for_time', 'emom']).toContain(gen.type);
        seenTypes.add(gen.type);
      }
      expect(seenTypes.has('amrap')).toBe(true);
      expect(seenTypes.has('for_time')).toBe(true);
      expect(seenTypes.has('emom')).toBe(true);
    });
  });

  describe('T7 — Determinismo end-to-end e indipendenza dall ordine varianti', () => {
    it('produce risultati identici per stesso seed/stato e resta immune a riordini del catalogo e Math.random', () => {
      const mathRandomSpy = vi.spyOn(Math, 'random').mockImplementation(() => {
        throw new Error('Math.random non consentito');
      });

      const ctx = analyzeMetconContext(
        { mode: 'standalone', context: { inventory: fullGym } },
        INITIAL_EXERCISE_VARIANTS
      );
      const reversed = [...INITIAL_EXERCISE_VARIANTS].reverse();

      for (const fmt of ['random', 'amrap', 'for_time', 'emom'] as const) {
        const g1 = generateRandomMetcon({
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: fullGym,
          contextAnalysis: ctx,
          preferredType: fmt,
          durationMin: 11,
          seed: `t7-${fmt}`
        });
        const g2 = generateRandomMetcon({
          variants: reversed,
          inventory: fullGym,
          contextAnalysis: ctx,
          preferredType: fmt,
          durationMin: 11,
          seed: `t7-${fmt}`
        });

        expect(g1.status).toBe('complete');
        expect(g1.generationMetadata?.rulesVersion).toBe(METCON_GENERATOR_RULES_VERSION);
        expect(g2.type).toBe(g1.type);
        expect(g2.durationMin).toBe(g1.durationMin);
        expect(g2.timeCapSec).toBe(g1.timeCapSec);
        expect(g2.emomMode).toBe(g1.emomMode);
        expect(g2.emomIntervalSec).toBe(g1.emomIntervalSec);
        expect(g2.targetRounds).toBe(g1.targetRounds);
        expect(g2.allMovements).toEqual(g1.allMovements);
      }

      expect(mathRandomSpy).not.toHaveBeenCalled();
      mathRandomSpy.mockRestore();
    });
  });

  describe('T8 — Regressione formati (for_time, rounds_cap, amrap, tabata, free, emom)', () => {
    it('mantiene inalterata la semantica di for_time, rounds_cap, amrap, tabata e free', () => {
      const amrap = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym,
        preferredType: 'amrap',
        durationMin: 13,
        seed: 't8-amrap'
      });
      expect(amrap.status).toBe('complete');
      expect(amrap.type).toBe('amrap');
      expect(amrap.targetRounds).toBeUndefined();
      expect(amrap.emomMode).toBeUndefined();
      expect(amrap.timeCapSec).toBe(780);

      const forTime = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym,
        preferredType: 'for_time',
        durationMin: 14,
        seed: 't8-fortime'
      });
      expect(forTime.status).toBe('complete');
      expect(forTime.type).toBe('for_time');
      expect(forTime.targetRounds).toBe(4);
      expect(forTime.emomMode).toBeUndefined();
      expect(forTime.timeCapSec).toBe(840);

      expect(resolveMetconTimeCapSec({ type: 'for_time', movements: [], targetRounds: 4 })).toBeUndefined();
      expect(resolveMetconTimeCapSec({ type: 'rounds_cap', movements: [], targetRounds: 4 })).toBe(600);
      expect(resolveMetconTimeCapSec({ type: 'tabata', movements: [], targetRounds: 8 })).toBe(240);
      expect(resolveMetconTimeCapSec({ type: 'free', movements: [], timeCapSec: 300 })).toBeUndefined();
    });
  });

  describe('T9 — Vincoli rigidi inviolabili su tutti i livelli di fallback', () => {
    it('non rilassa mai attrezzatura, ambiente, loadMode, allowedFormats, userLevel o restrizioni contestuali su tutti i livelli di fallback (L0, L1, L2)', () => {
      const limitedInv = customizeMetconInventory(bwOnly, {
        availableEquipment: ['kettlebell'],
        availableEnvironment: []
      });
      const fridayCtx = analyzeMetconContext(
        {
          mode: 'standalone',
          context: { inventory: limitedInv, playedVolleyballFriday: true }
        },
        INITIAL_EXERCISE_VARIANTS
      );

      for (const fmt of ['amrap', 'for_time', 'emom'] as const) {
        const gen = generateRandomMetcon({
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: limitedInv,
          contextAnalysis: fridayCtx,
          preferredType: fmt,
          userLevel: 'beginner',
          bodyweightOnly: false,
          functionalCount: 3,
          seed: `t9-${fmt}`
        });

        if (gen.status === 'complete') {
          for (const mov of gen.allMovements) {
            const variant = getVariant(mov.variantId!);
            const hfEval = evaluateCandidateHardConstraints(variant, {
              inventory: limitedInv,
              contextAnalysis: fridayCtx,
              format: fmt,
              allowConditional: gen.allMovements.some(
                m => getVariant(m.variantId!).metconMetadata?.eligibility === 'conditional'
              ),
              userLevel: 'beginner'
            });
            expect(hfEval.admitted).toBe(true);
          }
        }
      }
    });
  });

  describe('T10 — MCP-3-B: Diagnostica EMOM adattiva, distinzione errori e matrice 24 min', () => {
    it('riporta tutte le cardinalità effettivamente valutate in modalità adattiva (non solo sortedTargetFnCounts[0])', () => {
      // Cardio proibito + functionalCount omesso + 11' alternating_station 60s:
      // nessun n in [2..6] divide 660s con rotazione n*60s
      const resProhibited = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym,
        preferredType: 'emom',
        emomMode: 'alternating_station',
        emomIntervalSec: 60,
        cardioPolicy: 'prohibited',
        durationMin: 11,
        seed: 'mcp3b-adaptive-prohibited-11'
      });
      expect(resProhibited.status).toBe('invalid_options');
      expect(resProhibited.error).toBeDefined();
      expect(resProhibited.error).toMatch(/11 minuti/);
      expect(resProhibited.error).toMatch(/per le cardinalità valutate:/);
      expect(resProhibited.error).toMatch(/movimenti totali/);
      expect(resProhibited.error).toMatch(/funzionali:\s*(2,\s*)?3,\s*4,\s*5,\s*6/);
      expect(resProhibited.error).toMatch(/cardio:\s*0\)/);
      // Non deve riportare il vecchio messaggio ingannevole basato sulla sola prima cardinalità
      expect(resProhibited.error).not.toMatch(/con (2|3) movimenti e i parametri EMOM richiesti/);

      // Verifica almeno un seed che parte da f=2 e uno che parte da f=3
      const observedStarts = new Set<string>();
      for (let i = 0; i < 30 && observedStarts.size < 2; i++) {
        const probe = generateRandomMetcon({
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: fullGym,
          preferredType: 'emom',
          emomMode: 'alternating_station',
          emomIntervalSec: 60,
          cardioPolicy: 'prohibited',
          durationMin: 11,
          seed: `mcp3b-start-probe-${i}`
        });
        expect(probe.status).toBe('invalid_options');
        if (probe.error?.includes('funzionali: 2, 3, 4, 5, 6')) observedStarts.add('2');
        if (probe.error?.includes('funzionali: 3, 4, 5, 6')) observedStarts.add('3');
      }
      expect(observedStarts.has('2')).toBe(true);
      expect(observedStarts.has('3')).toBe(true);
    });

    it('esclude cardinalità non valutate e distingue movimenti totali, funzionali e cardio', () => {
      // Pool con 1 solo cardio + cardioPolicy='required' + functionalCount omesso:
      // f=6 non può avere c>=1 con totale <=6, quindi NON viene valutato e NON deve comparire.
      const singleCardioCatalog = [
        getVariant('air_bike'),
        ...INITIAL_EXERCISE_VARIANTS.filter(
          v =>
            v.category !== 'cardio' &&
            normalizeVariantMetconMetadata(v).primaryPattern !== 'cyclic_cardio'
        )
      ];
      const resReqSingleCardio = generateRandomMetcon({
        variants: singleCardioCatalog,
        inventory: fullGym,
        preferredType: 'emom',
        emomMode: 'alternating_station',
        cardioPolicy: 'required',
        durationMin: 11,
        seed: 'mcp3b-req-single-cardio-11'
      });
      expect(resReqSingleCardio.status).toBe('invalid_options');
      expect(resReqSingleCardio.error).toMatch(/per le cardinalità valutate:/);
      expect(resReqSingleCardio.error).toMatch(/cardio:\s*1\)/);
      // I totali valutati includono 6, ma i funzionali arrivano al massimo a 5
      expect(resReqSingleCardio.error).toMatch(/movimenti totali/);
      expect(resReqSingleCardio.error).toMatch(/funzionali:\s*(2,\s*)?3,\s*4,\s*5;/);
      expect(resReqSingleCardio.error).not.toMatch(/funzionali:[^;]*6/);

      // Caso cardioCount esplicito + functionalCount esplicito (singola partizione valutata: 2F + 1C = 3 totali)
      const resExplicitSingle = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym,
        preferredType: 'emom',
        emomMode: 'alternating_station',
        emomIntervalSec: 60,
        functionalCount: 2,
        cardioCount: 1,
        durationMin: 11,
        seed: 'mcp3b-explicit-2f-1c-11'
      });
      expect(resExplicitSingle.status).toBe('invalid_options');
      expect(resExplicitSingle.error).toBe(
        'Impossibile comporre un EMOM esatto di 11 minuti con 3 movimenti totali (funzionali: 2; cardio: 1) e i parametri EMOM richiesti.'
      );

      // Caso functionalCount=2 esplicito + prefer_if_available + 1 cardio: valuta (2,0)=2 e (2,1)=3
      const resExplicitFnAdaptiveCardio = generateRandomMetcon({
        variants: [
          getVariant('air_bike'),
          getVariant('air_squat'),
          getVariant('push_up')
        ],
        inventory: fullGym,
        preferredType: 'emom',
        emomMode: 'alternating_station',
        emomIntervalSec: 60,
        functionalCount: 2,
        cardioPolicy: 'prefer_if_available',
        durationMin: 11,
        seed: 'mcp3b-2f-adaptive-cardio-11'
      });
      expect(resExplicitFnAdaptiveCardio.status).toBe('invalid_options');
      expect(resExplicitFnAdaptiveCardio.error).toBe(
        'Impossibile comporre un EMOM esatto di 11 minuti per le cardinalità valutate: 2, 3 movimenti totali (funzionali: 2; cardio: 0, 1) con i parametri EMOM richiesti.'
      );

      // Caso adaptive functional + explicit cardioCount=2 (f max = 4, totali 4..6)
      const resAdaptiveFnExplicit2C = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym,
        preferredType: 'emom',
        emomMode: 'alternating_station',
        emomIntervalSec: 60,
        cardioCount: 2,
        durationMin: 11,
        seed: 'mcp3b-adaptive-fn-2c-11'
      });
      expect(resAdaptiveFnExplicit2C.status).toBe('invalid_options');
      expect(resAdaptiveFnExplicit2C.error).toMatch(/cardio:\s*2\)/);
      expect(resAdaptiveFnExplicit2C.error).toMatch(/funzionali:\s*(2,\s*)?3,\s*4;/);
      expect(resAdaptiveFnExplicit2C.error).not.toMatch(/funzionali:[^;]*(5|6)/);
      expect(resAdaptiveFnExplicit2C.error).toMatch(/4,\s*5,\s*6 movimenti totali|5,\s*6 movimenti totali/);
    });

    it('preserva la distinzione tra invalid_options, missing_cardio e insufficient_candidates (nessuna falsa diagnosi temporale)', () => {
      // 1) Piano temporale esatto ESISTE (12' alternating_station 60s, 3 movimenti), ma mancano candidati funzionali validi -> insufficient_candidates
      const onlyTwoFn = [getVariant('air_squat'), getVariant('push_up')];
      const insRes = generateRandomMetcon({
        variants: onlyTwoFn,
        inventory: fullGym,
        preferredType: 'emom',
        emomMode: 'alternating_station',
        emomIntervalSec: 60,
        functionalCount: 3,
        cardioPolicy: 'prohibited',
        durationMin: 12,
        seed: 'mcp3b-insufficient-not-timing'
      });
      expect(insRes.status).toBe('insufficient_candidates');
      expect(insRes.error ?? '').not.toMatch(/Impossibile comporre un EMOM esatto/);

      // 2) Piano temporale esatto ESISTE (12' alternating_station 60s, 3 movimenti), ma manca cardio richiesto -> missing_cardio
      const missingCardioRes = generateRandomMetcon({
        variants: [getVariant('air_squat'), getVariant('push_up'), getVariant('burpees_classici')],
        inventory: fullGym,
        preferredType: 'emom',
        emomMode: 'alternating_station',
        emomIntervalSec: 60,
        functionalCount: 2,
        cardioPolicy: 'required',
        durationMin: 12,
        seed: 'mcp3b-missing-cardio-not-timing'
      });
      expect(missingCardioRes.status).toBe('missing_cardio');
      expect(missingCardioRes.error ?? '').not.toMatch(/Impossibile comporre un EMOM esatto/);

      // 3) Nessun piano esatto ESISTE -> invalid_options
      const invRes = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym,
        preferredType: 'emom',
        emomMode: 'alternating_station',
        emomIntervalSec: 60,
        functionalCount: 3,
        cardioPolicy: 'prohibited',
        durationMin: 11,
        seed: 'mcp3b-invalid-timing'
      });
      expect(invRes.status).toBe('invalid_options');
      expect(invRes.error).toMatch(/Impossibile comporre un EMOM esatto di 11 minuti/);

      // 4) Piano esatto esiste per la partizione valutata ma fallisce il prefilter unità secondi (plank min 20s su 10s/mov) -> NON invalid_options
      const prefilterFail = generateRandomMetcon({
        variants: [getVariant('air_bike'), getVariant('air_squat'), getVariant('plank_isometrico')],
        inventory: fullGym,
        preferredType: 'emom',
        emomMode: 'all_movements',
        emomIntervalSec: 30,
        functionalCount: 2,
        cardioPolicy: 'required',
        durationMin: 11,
        seed: 'mcp3b-prefilter-not-invalid-options'
      });
      expect(prefilterFail.status).toBe('insufficient_candidates');
      expect(prefilterFail.error ?? '').not.toMatch(/Impossibile comporre un EMOM esatto/);
    });

    it('conferma la fattibilità esatta per alternating_station 24 minuti con 3 e 6 movimenti (intervalli 60s, 30s, 120s)', () => {
      const plans3 = resolveExactEmomPlansForDuration({
        requestedDurationMin: 24,
        movementsCount: 3,
        preferredMode: 'alternating_station'
      });
      expect(plans3.map(p => ({ intervalSec: p.intervalSec, targetRounds: p.targetRounds, totalIntervals: p.totalIntervals, totalDurationSec: p.totalDurationSec }))).toEqual([
        { intervalSec: 60, targetRounds: 8, totalIntervals: 24, totalDurationSec: 1440 },
        { intervalSec: 30, targetRounds: 16, totalIntervals: 48, totalDurationSec: 1440 },
        { intervalSec: 120, targetRounds: 4, totalIntervals: 12, totalDurationSec: 1440 }
      ]);

      const plans6 = resolveExactEmomPlansForDuration({
        requestedDurationMin: 24,
        movementsCount: 6,
        preferredMode: 'alternating_station'
      });
      expect(plans6.map(p => ({ intervalSec: p.intervalSec, targetRounds: p.targetRounds, totalIntervals: p.totalIntervals, totalDurationSec: p.totalDurationSec }))).toEqual([
        { intervalSec: 60, targetRounds: 4, totalIntervals: 24, totalDurationSec: 1440 },
        { intervalSec: 30, targetRounds: 8, totalIntervals: 48, totalDurationSec: 1440 },
        { intervalSec: 120, targetRounds: 2, totalIntervals: 12, totalDurationSec: 1440 }
      ]);

      // Generazione end-to-end per ciascun intervallo esatto (60s, 30s, 120s) su 24' con 3 e 6 movimenti
      for (const intervalSec of [60, 30, 120] as const) {
        const gen3 = generateRandomMetcon({
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: fullGym,
          preferredType: 'emom',
          emomMode: 'alternating_station',
          emomIntervalSec: intervalSec,
          functionalCount: 3,
          cardioPolicy: 'prohibited',
          durationMin: 24,
          seed: `mcp3b-24-3m-${intervalSec}`
        });
        expect(gen3.status).toBe('complete');
        expect(gen3.emomMode).toBe('alternating_station');
        expect(gen3.emomIntervalSec).toBe(intervalSec);
        expect(gen3.durationMin).toBe(24);
        expect(gen3.timeCapSec).toBe(1440);
        expect(gen3.allMovements).toHaveLength(3);

        const gen6 = generateRandomMetcon({
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: fullGym,
          preferredType: 'emom',
          emomMode: 'alternating_station',
          emomIntervalSec: intervalSec,
          functionalCount: 6,
          cardioPolicy: 'prohibited',
          durationMin: 24,
          seed: `mcp3b-24-6m-${intervalSec}`
        });
        expect(gen6.status).toBe('complete');
        expect(gen6.emomMode).toBe('alternating_station');
        expect(gen6.emomIntervalSec).toBe(intervalSec);
        expect(gen6.durationMin).toBe(24);
        expect(gen6.timeCapSec).toBe(1440);
        expect(gen6.allMovements).toHaveLength(6);
      }
    });

    it('resta compatibile con il ceiling MCP-3-A di 35 minuti senza limitare il resolver matematico generale', () => {
      const emom35 = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym,
        preferredType: 'emom',
        emomMode: 'alternating_station',
        emomIntervalSec: 60,
        functionalCount: 5,
        cardioPolicy: 'prohibited',
        durationMin: 35,
        seed: 'mcp3b-ceiling-35-ok'
      });
      expect(emom35.status).toBe('complete');
      expect(emom35.durationMin).toBe(35);
      expect(emom35.timeCapSec).toBe(2100);

      const emom36 = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym,
        preferredType: 'emom',
        emomMode: 'alternating_station',
        emomIntervalSec: 60,
        functionalCount: 6,
        cardioPolicy: 'prohibited',
        durationMin: 36,
        seed: 'mcp3b-ceiling-36-reject'
      });
      expect(emom36.status).toBe('invalid_options');
      expect(emom36.error).toMatch(/35 minuti/);

      // Il resolver matematico rimane generale e valuta anche durate storiche > 35' (es. 40')
      const historicalPlans = resolveExactEmomPlansForDuration({
        requestedDurationMin: 40,
        movementsCount: 4,
        preferredMode: 'alternating_station',
        preferredIntervalSec: 60
      });
      expect(historicalPlans).toHaveLength(1);
      expect(historicalPlans[0].totalDurationSec).toBe(2400);
    });

    it('produce messaggi diagnostici deterministici e indipendenti dall ordine varianti e da Math.random', () => {
      const mathRandomSpy = vi.spyOn(Math, 'random').mockImplementation(() => {
        throw new Error('Math.random non consentito');
      });

      const reversed = [...INITIAL_EXERCISE_VARIANTS].reverse();
      const first = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym,
        preferredType: 'emom',
        emomMode: 'alternating_station',
        emomIntervalSec: 60,
        cardioPolicy: 'prohibited',
        durationMin: 11,
        seed: 'mcp3b-determinism-diag'
      });
      const second = generateRandomMetcon({
        variants: reversed,
        inventory: fullGym,
        preferredType: 'emom',
        emomMode: 'alternating_station',
        emomIntervalSec: 60,
        cardioPolicy: 'prohibited',
        durationMin: 11,
        seed: 'mcp3b-determinism-diag'
      });

      expect(first.status).toBe('invalid_options');
      expect(second.status).toBe('invalid_options');
      expect(second.error).toBe(first.error);
      expect(mathRandomSpy).not.toHaveBeenCalled();
      mathRandomSpy.mockRestore();
    });
  });

  describe('T11 — MCP-3-D: Nota informativa D3-3 EMOM all_movements con 6 movimenti e non regressione', () => {
    it('emette la nota informativa non bloccante solo per all_movements con 6 movimenti, usando availableWorkWindowSecPerMovement', () => {
      const emomAll6 = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym,
        preferredType: 'emom',
        emomMode: 'all_movements',
        emomIntervalSec: 60,
        functionalCount: 6,
        cardioPolicy: 'prohibited',
        durationMin: 12,
        seed: 'mcp3d-all-6-60s'
      });
      expect(emomAll6.status).toBe('complete');
      expect(emomAll6.emomMode).toBe('all_movements');
      expect(emomAll6.allMovements).toHaveLength(6);
      expect(emomAll6.temporalFeasibility?.protocolType).toBe('emom');
      if (emomAll6.temporalFeasibility?.protocolType !== 'emom') return;

      expect(emomAll6.temporalFeasibility.availableWorkWindowSecPerMovement).toBe(10);
      const matchingNotes = (emomAll6.reasons ?? []).filter(r =>
        r.includes('Nota informativa EMOM (all_movements con 6 movimenti)')
      );
      expect(matchingNotes).toHaveLength(1);
      expect(matchingNotes[0]).toContain('10 s');
      expect(matchingNotes[0]).not.toMatch(/pericolos|non sicur|sotto \d+ s/i);

      // Movimenti non in secondi restano not_evaluable con occupiedWorkSec/residualRestSec === null
      for (const m of emomAll6.temporalFeasibility.movements) {
        if (m.prescriptionUnit !== 'secondi') {
          expect(m.evaluability).toBe('not_evaluable');
          expect(m.occupiedWorkSec).toBeNull();
          expect(m.residualRestSec).toBeNull();
        }
      }

      // Non bloccante: conversioni config/log riuscite
      expect(() => toMetconConfig(emomAll6, INITIAL_EXERCISE_VARIANTS)).not.toThrow();
      expect(() => toMetconResultLog(emomAll6, INITIAL_EXERCISE_VARIANTS)).not.toThrow();

      // Estratta esattamente una volta dal mapper UI
      const diag = extractMetconUiDiagnostics(emomAll6);
      expect(diag).not.toBeNull();
      const mappedMatches = (diag?.additionalNotes ?? []).filter(n =>
        n.includes('Nota informativa EMOM (all_movements con 6 movimenti)')
      );
      expect(mappedMatches).toHaveLength(1);
      expect(mappedMatches[0]).toBe(matchingNotes[0]);

      // Caso decimale (90s / 6 = 15s, 45s / 6 = 7,5s quando generabile)
      const emomAll6_45 = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym,
        preferredType: 'emom',
        emomMode: 'all_movements',
        emomIntervalSec: 45,
        functionalCount: 6,
        cardioPolicy: 'prohibited',
        durationMin: 9,
        seed: 'mcp3d-all-6-45s'
      });
      if (emomAll6_45.status === 'complete' && emomAll6_45.temporalFeasibility?.protocolType === 'emom') {
        expect(emomAll6_45.temporalFeasibility.availableWorkWindowSecPerMovement).toBe(7.5);
        const notes45 = (emomAll6_45.reasons ?? []).filter(r =>
          r.includes('Nota informativa EMOM (all_movements con 6 movimenti)')
        );
        expect(notes45).toHaveLength(1);
        expect(notes45[0]).toContain('7,5 s');
      }
    });

    it('NON emette la nota informativa per alternating_station (6 mov) né per all_movements con meno di 6 movimenti', () => {
      const alt6 = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym,
        preferredType: 'emom',
        emomMode: 'alternating_station',
        emomIntervalSec: 60,
        functionalCount: 6,
        cardioPolicy: 'prohibited',
        durationMin: 24,
        seed: 'mcp3d-alt-6-no-note'
      });
      expect(alt6.status).toBe('complete');
      expect(alt6.emomMode).toBe('alternating_station');
      expect(alt6.allMovements).toHaveLength(6);
      expect(
        (alt6.reasons ?? []).some(r =>
          r.includes('Nota informativa EMOM (all_movements con 6 movimenti)')
        )
      ).toBe(false);

      const all5 = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym,
        preferredType: 'emom',
        emomMode: 'all_movements',
        emomIntervalSec: 60,
        functionalCount: 5,
        cardioPolicy: 'prohibited',
        durationMin: 10,
        seed: 'mcp3d-all-5-no-note'
      });
      expect(all5.status).toBe('complete');
      expect(all5.emomMode).toBe('all_movements');
      expect(all5.allMovements).toHaveLength(5);
      expect(
        (all5.reasons ?? []).some(r =>
          r.includes('Nota informativa EMOM (all_movements con 6 movimenti)')
        )
      ).toBe(false);
    });
  });
});
