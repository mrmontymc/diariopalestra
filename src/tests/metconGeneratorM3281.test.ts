import { describe, expect, it, vi } from 'vitest';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { ExerciseVariant } from '../types/workout';
import { createMetconInventoryFromPreset, customizeMetconInventory } from '../utils/metconInventory';
import { scalePrescriptionForDuration } from '../utils/metconCandidateAdapter';
import { evaluateCandidateHardConstraints } from '../utils/metconHardFilter';
import {
  generateRandomMetcon,
  METCON_GENERATOR_RULES_VERSION,
  validateGeneratedMetcon
} from '../utils/metconGenerator';
import { resolveMetconTimeCapSec, tryComputeEmomTiming } from '../utils/metconTiming';
import { analyzeMetconContext } from '../utils/metconContextAnalyzer';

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
          expect(gen.allMovements).toHaveLength(functionalCount + 1);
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
  });

  describe('T3 — Prescrizioni EMOM coerenti con il tempo disponibile e unità preservate', () => {
    it('scala le prescrizioni EMOM sul tempo disponibile per movimento, non sulla durata totale 9..15', () => {
      const repRange = { unit: 'ripetizioni' as const, min: 10, max: 30 };

      // In EMOM 15' con stazione 60s il volume per stazione NON diventa il massimo da AMRAP 15'
      const amrap15 = scalePrescriptionForDuration(repRange, 15, 'amrap');
      const emom15Default = scalePrescriptionForDuration(repRange, 15, 'emom');
      const emom9Default = scalePrescriptionForDuration(repRange, 9, 'emom');
      expect(amrap15).toBe(30);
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
      bwForbidden.allMovements = [bwForbidden.cardioMovement!, ...bwForbidden.functionalMovements];
      expect(
        validateGeneratedMetcon(bwForbidden, {
          ...baseCtx,
          hardFilterContext: { inventory: bwOnly, format: 'emom' }
        }).ok
      ).toBe(false);
    });
  });

  describe('T5 — Gerarchia di fallback e conservazione cardio', () => {
    it('conserva il cardio scalando a Livello 1 (cardio + 2 funzionali) invece di eliminarlo al Livello 0', () => {
      // Catalogo con 1 cardio + 3 funzionali di cui 1 condivide redundancyGroup con il cardio:
      // cardio + 3 funzionali al Livello 0 è impossibile -> DEVE scalare a Livello 1 (cardio + 2 funzionali)!
      const sharedRgCardio: ExerciseVariant = {
        ...getVariant('shuttle_run_metcon'),
        id: 'cardio_rg_shared',
        metconMetadata: {
          ...getVariant('shuttle_run_metcon').metconMetadata!,
          redundancyGroup: 'shared_locomotion_rg'
        }
      };
      const func1 = getVariant('push_up'); // powerOverhead
      const func2 = getVariant('air_squat'); // hipsLegs
      const func3SharedRg: ExerciseVariant = {
        ...getVariant('burpees_classici'),
        id: 'func_rg_shared',
        metconMetadata: {
          ...getVariant('burpees_classici').metconMetadata!,
          redundancyGroup: 'shared_locomotion_rg'
        }
      };

      const gen = generateRandomMetcon({
        variants: [sharedRgCardio, func1, func2, func3SharedRg],
        inventory: fullGym,
        preferredType: 'amrap',
        functionalCount: 3,
        cardioPolicy: 'prefer_if_available',
        seed: 't5-preserve-cardio'
      });

      expect(gen.status).toBe('complete');
      expect(gen.fallbackLevel).toBe(1);
      expect(gen.cardioMovement).toBeDefined();
      expect(gen.cardioMovement?.variantId).toBe('cardio_rg_shared');
      expect(gen.functionalMovements).toHaveLength(2);
    });

    it('ricorre a solo-funzionale solo quando nessuna combinazione con cardio è possibile nei livelli ammessi', () => {
      // Cardio condivide RG con tutti i funzionali -> nessuna coppia cardio + 2 funzionali è valida
      const collidingCardio: ExerciseVariant = {
        ...getVariant('air_bike'),
        id: 'colliding_cardio',
        metconMetadata: {
          ...getVariant('air_bike').metconMetadata!,
          redundancyGroup: 'universal_rg'
        }
      };
      const f1: ExerciseVariant = {
        ...getVariant('push_up'),
        metconMetadata: { ...getVariant('push_up').metconMetadata!, redundancyGroup: 'universal_rg' }
      };
      const f2: ExerciseVariant = {
        ...getVariant('air_squat'),
        metconMetadata: { ...getVariant('air_squat').metconMetadata!, redundancyGroup: 'universal_rg' }
      };
      // Se anche i funzionali condividono lo stesso RG, fallisce del tutto; se solo il cardio collide con uno
      // dei due soli funzionali disponibili:
      const f1Distinct = getVariant('push_up');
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

  describe('T6 — Selezione random del formato (minFallbackLevel)', () => {
    it('preferisce sempre il formato con livello di fallback minimo rispetto a formati che richiedono fallback superiore', () => {
      // for_time: 1 cardio + 2 funzionali eligible in bucket diversi -> Livello 0
      // amrap: 1 cardio + 1 solo funzionale eligible + 1 conditional -> richiede Livello 2
      // emom: escluso da allowedFormats
      const catalogMinLevel: ExerciseVariant[] = [
        {
          ...getVariant('air_bike'),
          metconMetadata: {
            ...getVariant('air_bike').metconMetadata!,
            allowedFormats: ['amrap', 'for_time']
          }
        },
        {
          ...getVariant('air_squat'), // hipsLegs
          metconMetadata: {
            ...getVariant('air_squat').metconMetadata!,
            allowedFormats: ['amrap', 'for_time']
          }
        },
        {
          ...getVariant('push_up'), // powerOverhead, solo for_time
          metconMetadata: {
            ...getVariant('push_up').metconMetadata!,
            allowedFormats: ['for_time']
          }
        },
        {
          ...getVariant('power_clean_bilanciere'), // conditional, ammesso in amrap (Livello 2)
          metconMetadata: {
            ...getVariant('power_clean_bilanciere').metconMetadata!,
            allowedFormats: ['amrap']
          }
        }
      ];

      for (let i = 0; i < 20; i++) {
        const gen = generateRandomMetcon({
          variants: catalogMinLevel,
          inventory: fullGym,
          preferredType: 'random',
          functionalCount: 2,
          seed: `t6-min-level-${i}`
        });
        expect(gen.status).toBe('complete');
        expect(gen.type).toBe('for_time');
        expect(gen.fallbackLevel).toBe(0);
      }
    });

    it('sceglie deterministicamente tra formati a pari livello di fallback minimo (incluso caso singolo e caso parità totale)', () => {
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

      // Caso 2: tutti i formati validi allo stesso livello 0 -> raggiunge amrap, for_time ed emom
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
        expect(gen.fallbackLevel).toBe(0);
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
      expect(forTime.targetRounds).toBe(5);
      expect(forTime.emomMode).toBeUndefined();
      expect(forTime.timeCapSec).toBe(840);

      expect(resolveMetconTimeCapSec({ type: 'for_time', movements: [], targetRounds: 4 })).toBeUndefined();
      expect(resolveMetconTimeCapSec({ type: 'rounds_cap', movements: [], targetRounds: 4 })).toBe(600);
      expect(resolveMetconTimeCapSec({ type: 'tabata', movements: [], targetRounds: 8 })).toBe(240);
      expect(resolveMetconTimeCapSec({ type: 'free', movements: [], timeCapSec: 300 })).toBeUndefined();
    });
  });

  describe('T9 — Vincoli rigidi inviolabili su tutti i livelli di fallback', () => {
    it('non rilassa mai attrezzatura, ambiente, loadMode, allowedFormats, userLevel o restrizioni contestuali nemmeno a Livello 3', () => {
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
              allowConditional: (gen.fallbackLevel ?? 0) >= 2,
              userLevel: 'beginner'
            });
            expect(hfEval.admitted).toBe(true);
          }
        }
      }
    });
  });
});
