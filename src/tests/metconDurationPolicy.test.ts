import { describe, expect, it } from 'vitest';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import {
  buildProtocolTimingContract,
  evaluateProtocolDurationContract,
  getContextualDurationQuickOptions,
  getProtocolDurationPolicyMeta,
  METCON_DEFAULT_RANDOM_DURATION_POOL_MIN,
  METCON_INITIAL_MAX_DURATION_MIN,
  METCON_QUICK_DURATION_CHIPS_MIN,
  parseCustomDurationMinutesInput,
  requiresDurationEqualsTimeCap,
  resolveDefaultRandomDurationMin,
  resolveInitialMaxMetconDurationMin,
  validateRequestedDurationMin,
} from '../utils/metconDurationPolicy';
import {
  generateRandomMetcon,
  METCON_GENERATOR_RULES_VERSION,
  METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS,
} from '../utils/metconGenerator';
import { createMetconInventoryFromPreset } from '../utils/metconInventory';
import { evaluateWorkRestCharacterFormatCoherence } from '../utils/metconTiming';
import type { MetconIntervalSequenceSpec } from '../types/metconDomain';

const fullGymInventory = createMetconInventoryFromPreset('full_gym');

const EXPECTED_TIMING_KEYS = new Set([
  'desiredDurationSec',
  'prescribedDurationSec',
  'estimatedDurationSec',
  'timeCapSec',
  'actualElapsedSec',
  'durationEvaluability',
]);

describe('M.4.3.4-R5.1 — Modular Duration Policy & Removal of Global 9-15 min Hardcap', () => {
  describe('1. Validazione richiesta durata & parser input personalizzato', () => {
    it('accetta qualsiasi numero finito > 0 senza limiti globali 9-15 min', () => {
      for (const value of [0.5, 4, 6, 8, 9, 12, 12.5, 15, 16, 20, 30, 45, 90]) {
        const res = validateRequestedDurationMin(value);
        expect(res).toEqual({ ok: true, value });
      }
    });

    it('rifiuta valori non validi senza coercizioni silenziose a 0', () => {
      for (const bad of [0, -0, -5, NaN, Infinity, -Infinity, '12', null, undefined, {}]) {
        const res = validateRequestedDurationMin(bad);
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.error.length).toBeGreaterThan(0);
        }
      }
    });

    it('esegue il parsing dell’input personalizzato gestendo virgola decimale e stringa vuota', () => {
      expect(parseCustomDurationMinutesInput('')).toEqual({ ok: true, value: 'random' });
      expect(parseCustomDurationMinutesInput('   ')).toEqual({ ok: true, value: 'random' });
      expect(parseCustomDurationMinutesInput('6')).toEqual({ ok: true, value: 6 });
      expect(parseCustomDurationMinutesInput('12,5')).toEqual({ ok: true, value: 12.5 });
      expect(parseCustomDurationMinutesInput('20.25')).toEqual({ ok: true, value: 20.25 });

      for (const bad of ['0', '-5', 'abc', '12min', 'NaN', 'Infinity', '12.3.4']) {
        const res = parseCustomDurationMinutesInput(bad);
        expect(res.ok).toBe(false);
      }
    });

    it('resolveDefaultRandomDurationMin seleziona deterministicamente dal pool di baseline', () => {
      expect(resolveDefaultRandomDurationMin(() => 0)).toBe(
        METCON_DEFAULT_RANDOM_DURATION_POOL_MIN[0]
      );
      expect(resolveDefaultRandomDurationMin(() => 0.9999)).toBe(
        METCON_DEFAULT_RANDOM_DURATION_POOL_MIN[
          METCON_DEFAULT_RANDOM_DURATION_POOL_MIN.length - 1
        ]
      );
    });
  });

  describe('2. Contratti temporali R4 riutilizzati fedelmente (6 campi esatti, assi separati)', () => {
    it('AMRAP fuori 9-15 min (< 9 e > 15) mantiene finestra === timeCapSec e temporalFeasibility separata', () => {
      for (const minutes of [5, 25]) {
        const result = evaluateProtocolDurationContract({
          protocolKind: 'amrap',
          desiredDurationSec: minutes * 60,
          timeCapSec: minutes * 60,
        });
        expect(result.timingErrors).toEqual([]);
        expect(result.temporalFeasibility.status).toBe('feasible');
        expect(result.timing.prescribedDurationSec).toBe(minutes * 60);
        expect(result.timing.timeCapSec).toBe(minutes * 60);
        expect(result.timing.estimatedDurationSec).toBeNull();
        expect(result.timing.durationEvaluability).toBe('not_evaluable');
        expect('temporalFeasibility' in result.timing).toBe(false);
        for (const k of Object.keys(result.timing)) {
          expect(EXPECTED_TIMING_KEYS.has(k)).toBe(true);
        }
      }

      const mismatch = evaluateProtocolDurationContract({
        protocolKind: 'amrap',
        prescribedDurationSec: 600,
        timeCapSec: 900,
      });
      expect(mismatch.temporalFeasibility.status).toBe('not_feasible');
      expect(mismatch.temporalFeasibility.violations.length).toBeGreaterThan(0);
    });

    it('EMOM fuori 9-15 min (6 e 20 min) calcola durata esatta e rileva violazioni di finestra', () => {
      const ok6 = evaluateProtocolDurationContract({
        protocolKind: 'emom',
        emom: {
          movementsCount: 2,
          targetRounds: 3,
          emomIntervalSec: 60,
          emomMode: 'alternating_station',
        },
      });
      expect(ok6.timingErrors).toEqual([]);
      expect(ok6.timing.prescribedDurationSec).toBe(360);
      expect(ok6.timing.timeCapSec).toBe(360);
      expect(ok6.timing.estimatedDurationSec).toBeNull();
      expect(ok6.temporalFeasibility.status).toBe('feasible');

      const overWindow = evaluateProtocolDurationContract({
        protocolKind: 'emom',
        emom: {
          movementsCount: 2,
          targetRounds: 10,
          emomIntervalSec: 60,
          emomMode: 'alternating_station',
          movements: [
            {
              variantId: 'plank',
              name: 'Plank',
              repsOrDist: '75 sec',
              prescriptionUnit: 'secondi',
              durationSec: 75,
            },
            {
              variantId: 'air_squat',
              name: 'Air Squat',
              repsOrDist: '15 rip',
              prescriptionUnit: 'ripetizioni',
              repsNum: 15,
            },
          ],
        },
      });
      expect(overWindow.timing.prescribedDurationSec).toBe(1200);
      expect(overWindow.timing.durationEvaluability).toBe('partially_evaluable');
      expect(overWindow.temporalFeasibility.status).toBe('not_feasible');
      expect(overWindow.temporalFeasibility.violations.length).toBeGreaterThan(0);
    });

    it('For Time e Rounds For Time mantengono identità separate e non derivano prescribedDurationSec da timeCapSec', () => {
      expect(requiresDurationEqualsTimeCap('for_time')).toBe(false);
      expect(requiresDurationEqualsTimeCap('rounds_for_time')).toBe(false);
      expect(getProtocolDurationPolicyMeta('for_time').label).not.toBe(
        getProtocolDurationPolicyMeta('rounds_for_time').label
      );

      for (const protocolKind of ['for_time', 'rounds_for_time'] as const) {
        const noCap = evaluateProtocolDurationContract({ protocolKind });
        expect(noCap.timingErrors).toEqual([]);
        expect(noCap.timing.prescribedDurationSec).toBeUndefined();
        expect(noCap.timing.timeCapSec).toBeUndefined();
        expect(noCap.timing.estimatedDurationSec).toBeNull();
        expect(noCap.timing.durationEvaluability).toBe('not_evaluable');
        expect(noCap.temporalFeasibility.status).toBe('not_applicable');

        const withCap = evaluateProtocolDurationContract({
          protocolKind,
          timeCapSec: 1500,
        });
        expect(withCap.timingErrors).toEqual([]);
        expect(withCap.timing.prescribedDurationSec).toBeUndefined();
        expect(withCap.timing.timeCapSec).toBe(1500);
        expect(withCap.timing.estimatedDurationSec).toBeNull();
      }
    });

    it('Interval (read-only via buildIntervalExecutionPlan): gestisce all-timed, mixed e prescription-only con mapping null -> undefined', () => {
      const allTimedSeq: MetconIntervalSequenceSpec = {
        repeatMode: 'full_sequence',
        rounds: 2,
        restMode: 'after_each_station',
        includeFinalRest: false,
        stations: [
          {
            id: 's1',
            order: 0,
            completionTrigger: 'duration',
            workSec: 240, // Nessun tetto globale arbitrario (es. 180s)
            restAfterSec: 60,
            movements: [
              {
                variantId: 'row',
                name: 'Row',
                repsOrDist: '180 sec',
                prescriptionUnit: 'secondi',
                durationSec: 180,
              },
            ],
          },
        ],
      };

      const timedRes = evaluateProtocolDurationContract({
        protocolKind: 'interval',
        intervalSequence: allTimedSeq,
      });
      expect(timedRes.timingErrors).toEqual([]);
      expect(timedRes.temporalFeasibility.status).toBe('feasible');
      expect(timedRes.timing.prescribedDurationSec).toBe(540); // 240 + 60 + 240
      expect(timedRes.timing.durationEvaluability).toBe('evaluable');
      expect(timedRes.timing.estimatedDurationSec).toBeNull();

      const mixedSeq: MetconIntervalSequenceSpec = {
        repeatMode: 'full_sequence',
        rounds: 2,
        restMode: 'none',
        stations: [
          {
            id: 's1',
            order: 0,
            completionTrigger: 'duration',
            workSec: 40,
            movements: [{ name: 'Run', repsOrDist: '40 sec', prescriptionUnit: 'secondi', durationSec: 40 }],
          },
          {
            id: 's2',
            order: 1,
            completionTrigger: 'prescription',
            movements: [{ name: 'Air Squat', repsOrDist: '15 rip', prescriptionUnit: 'ripetizioni', repsNum: 15 }],
          },
        ],
      };

      const mixedRes = evaluateProtocolDurationContract({
        protocolKind: 'interval',
        intervalSequence: mixedSeq,
      });
      expect(mixedRes.timingErrors).toEqual([]);
      expect(mixedRes.timing.durationEvaluability).toBe('partially_evaluable');
      expect(mixedRes.timing.prescribedDurationSec).toBeUndefined();
      expect('prescribedDurationSec' in mixedRes.timing).toBe(false);
      expect(mixedRes.timing.estimatedDurationSec).toBeNull();

      const rxOnlySeq: MetconIntervalSequenceSpec = {
        repeatMode: 'full_sequence',
        rounds: 3,
        restMode: 'none',
        stations: [
          {
            id: 's1',
            order: 0,
            completionTrigger: 'prescription',
            movements: [{ name: 'Burpee', repsOrDist: '10 rip', prescriptionUnit: 'ripetizioni', repsNum: 10 }],
          },
        ],
      };

      const rxRes = evaluateProtocolDurationContract({
        protocolKind: 'interval',
        intervalSequence: rxOnlySeq,
      });
      expect(rxRes.timingErrors).toEqual([]);
      expect(rxRes.timing.durationEvaluability).toBe('not_evaluable');
      expect(rxRes.timing.prescribedDurationSec).toBeUndefined();
      expect(rxRes.timing.estimatedDurationSec).toBeNull();

      const exceedingSeq: MetconIntervalSequenceSpec = {
        repeatMode: 'full_sequence',
        rounds: 1,
        restMode: 'none',
        stations: [
          {
            id: 's1',
            order: 0,
            completionTrigger: 'duration',
            workSec: 30,
            movements: [{ name: 'Plank', repsOrDist: '45 sec', prescriptionUnit: 'secondi', durationSec: 45 }],
          },
        ],
      };

      const exceedRes = evaluateProtocolDurationContract({
        protocolKind: 'interval',
        intervalSequence: exceedingSeq,
      });
      expect(exceedRes.temporalFeasibility.status).toBe('not_feasible');
    });

    it('preserva Tabata, Navy SEAL, Multi-Event e rifiuta timeCapSec su free', () => {
      const tabataDefault = buildProtocolTimingContract({ protocolKind: 'tabata' });
      expect(tabataDefault.prescribedDurationSec).toBe(240);
      expect(tabataDefault.durationEvaluability).toBe('evaluable');
      expect(tabataDefault.estimatedDurationSec).toBeNull();

      const tabataCustom = evaluateProtocolDurationContract({
        protocolKind: 'tabata',
        tabata: { rounds: 10, workSec: 20, restSec: 10 },
      });
      expect(tabataCustom.timing.prescribedDurationSec).toBe(300);
      expect(tabataCustom.temporalFeasibility.status).toBe('feasible');

      const navy = evaluateProtocolDurationContract({
        protocolKind: 'navy_seal',
        timeCapSec: 2400,
      });
      expect(navy.timingErrors).toEqual([]);
      expect(navy.timing.prescribedDurationSec).toBeUndefined();
      expect(navy.timing.timeCapSec).toBe(2400);

      const multi = evaluateProtocolDurationContract({
        protocolKind: 'multi_event',
        timeCapSec: 3600,
      });
      expect(multi.timingErrors).toEqual([]);
      expect(multi.timing.prescribedDurationSec).toBeUndefined();
      expect(multi.timing.timeCapSec).toBe(3600);

      const freeWithCap = evaluateProtocolDurationContract({
        protocolKind: 'free',
        timeCapSec: 600,
      });
      expect(freeWithCap.timingErrors.length).toBeGreaterThan(0);

      const freeValid = evaluateProtocolDurationContract({ protocolKind: 'free' });
      expect(freeValid.timingErrors).toEqual([]);
      expect(freeValid.timing.timeCapSec).toBeUndefined();
      expect(freeValid.timing.prescribedDurationSec).toBeUndefined();
      expect(freeValid.timing.estimatedDurationSec).toBeNull();
    });
  });

  describe('3. Opzioni contestuali UI (OD-R5-01)', () => {
    it('restituisce etichette contestuali distinte per AMRAP, For Time, EMOM e random senza claim 9-15', () => {
      for (const filter of ['random', 'amrap', 'for_time', 'emom'] as const) {
        const opts = getContextualDurationQuickOptions(filter);
        expect(opts.quickValuesMin).toEqual(METCON_QUICK_DURATION_CHIPS_MIN);
        expect(opts.allowRandom).toBe(true);
        expect(opts.label).not.toMatch(/9\s*-\s*15/i);
      }

      expect(getContextualDurationQuickOptions('amrap').label).toMatch(/AMRAP/i);
      expect(getContextualDurationQuickOptions('for_time').label).toMatch(/cap/i);
      expect(getContextualDurationQuickOptions('emom').label).toMatch(/EMOM/i);
    });
  });

  describe('4. Integrazione generatore reale fuori 9-15 min e non regressione', () => {
    it('mantiene costanti invariate di versione e budget', () => {
      expect(METCON_GENERATOR_RULES_VERSION).toBe('2.3.0');
      expect(METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS).toBe(64);
    });

    it('genera AMRAP e For Time validi sotto 9 min e sopra 15 min', () => {
      for (const format of ['amrap', 'for_time'] as const) {
        for (const durationMin of [6, 8, 16, 20]) {
          const gen = generateRandomMetcon({
            seed: `r51-${format}-${durationMin}`,
            preferredType: format,
            durationMin,
            variants: INITIAL_EXERCISE_VARIANTS,
            inventory: fullGymInventory,
          });
          expect(gen.status).toBe('complete');
          expect(gen.type).toBe(format);
          expect(gen.durationMin).toBe(durationMin);
          expect(gen.timeCapSec).toBe(durationMin * 60);
        }
      }
    });

    it('genera EMOM valido fuori 9-15 min (6, 18 e 24 min) e rifiuta durate EMOM non divisibili senza arrotondare', () => {
      for (const durationMin of [6, 18, 24]) {
        const gen = generateRandomMetcon({
          seed: `r51-emom-${durationMin}`,
          preferredType: 'emom',
          durationMin,
          functionalCount: 3,
          emomMode: 'alternating_station',
          emomIntervalSec: 60,
          cardioPolicy: 'prohibited',
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: fullGymInventory,
        });
        expect(gen.status).toBe('complete');
        expect(gen.type).toBe('emom');
        expect(gen.durationMin).toBe(durationMin);
        expect(gen.timeCapSec).toBe(durationMin * 60);
      }

      const impossibleEmom = generateRandomMetcon({
        seed: 'r51-emom-impossible',
        preferredType: 'emom',
        durationMin: 1,
        functionalCount: 3,
        emomMode: 'alternating_station',
        emomIntervalSec: 60,
        cardioPolicy: 'prohibited',
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory,
      });
      expect(impossibleEmom.status).toBe('invalid_options');
      expect(impossibleEmom.error).toBeTruthy();
    });

    it('rimuove i riferimenti testuali 9-15 dalle diagnostiche power_sprint preservando incompatibilità', () => {
      for (const format of ['amrap', 'for_time'] as const) {
        const coh = evaluateWorkRestCharacterFormatCoherence('short_burst_high_rest', format);
        expect(coh.compatibility).toBe('incompatible');
        expect(coh.engineCapabilityLimit).not.toMatch(/9[–-]15/);
        expect(coh.explanation).not.toMatch(/9[–-]15/);
      }
    });
  });

  describe('5. MCP-1 — Policy durata iniziale METCON (35 minuti, pura, senza clamp)', () => {
    it('resolveInitialMaxMetconDurationMin restituisce costantemente 35 senza contesto, storage o sentinelle', () => {
      expect(METCON_INITIAL_MAX_DURATION_MIN).toBe(35);
      expect(resolveInitialMaxMetconDurationMin()).toBe(35);
      expect(resolveInitialMaxMetconDurationMin()).toBe(resolveInitialMaxMetconDurationMin());
      expect(resolveInitialMaxMetconDurationMin.length).toBe(0);
    });

    it('non altera validateRequestedDurationMin né il pool random di baseline [9..15]', () => {
      expect(METCON_DEFAULT_RANDOM_DURATION_POOL_MIN).toEqual([9, 10, 11, 12, 13, 14, 15]);
      // Nessun clamp silenzioso o nuovo minimo/massimo in MCP-1
      expect(validateRequestedDurationMin(6)).toEqual({ ok: true, value: 6 });
      expect(validateRequestedDurationMin(35)).toEqual({ ok: true, value: 35 });
      expect(validateRequestedDurationMin(45)).toEqual({ ok: true, value: 45 });
      expect(validateRequestedDurationMin(90)).toEqual({ ok: true, value: 90 });
    });
  });
});
