import { describe, expect, it } from 'vitest';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import {
  buildProtocolTimingContract,
  evaluateIntervalDurationAgainstPolicy,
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
  resolveInitialMaxMetconDurationSec,
  validateDurationMinutesAgainstPolicy,
  validateDurationSecondsAgainstPolicy,
  validateRequestedDurationMin,
} from '../utils/metconDurationPolicy';
import {
  generateRandomMetcon,
  METCON_GENERATOR_RULES_VERSION,
  METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS,
  toMetconConfig,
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

  describe('6. MCP-3-A — Policy temporale iniziale 35 minuti (2100s) applicata ai 4 formati', () => {
    it('resolveInitialMaxMetconDurationSec deriva dalla singola fonte di verità (35 * 60 = 2100)', () => {
      expect(resolveInitialMaxMetconDurationSec()).toBe(resolveInitialMaxMetconDurationMin() * 60);
      expect(resolveInitialMaxMetconDurationSec()).toBe(2100);
    });

    it('accetta esattamente 35 min / 2100s e valori inferiori senza imporre 35 come obiettivo', () => {
      for (const mins of [0.5, 6, 12, 20, 34.999, 35]) {
        const res = validateDurationMinutesAgainstPolicy(mins);
        expect(res).toEqual({
          ok: true,
          value: mins,
          maxDurationMin: 35,
          maxDurationSec: 2100,
        });
      }

      for (const secs of [30, 600, 2099.5, 2100]) {
        const res = validateDurationSecondsAgainstPolicy(secs, 'desiredDurationSec');
        expect(res).toEqual({
          ok: true,
          value: secs,
          maxDurationMin: 35,
          maxDurationSec: 2100,
        });
      }

      for (const format of ['amrap', 'for_time'] as const) {
        const atLimit = generateRandomMetcon({
          seed: `mcp3a-${format}-35`,
          preferredType: format,
          durationMin: 35,
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: fullGymInventory,
        });
        expect(atLimit.status).toBe('complete');
        expect(atLimit.durationMin).toBe(35);
        expect(atLimit.timeCapSec).toBe(2100);

        const shorter = generateRandomMetcon({
          seed: `mcp3a-${format}-12`,
          preferredType: format,
          durationMin: 12,
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: fullGymInventory,
        });
        expect(shorter.status).toBe('complete');
        expect(shorter.durationMin).toBe(12);
        expect(shorter.timeCapSec).toBe(720);
      }

      const emom35 = generateRandomMetcon({
        seed: 'mcp3a-emom-35',
        preferredType: 'emom',
        durationMin: 35,
        functionalCount: 5,
        emomMode: 'alternating_station',
        emomIntervalSec: 60,
        cardioPolicy: 'prohibited',
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory,
      });
      expect(emom35.status).toBe('complete');
      expect(emom35.durationMin).toBe(35);
      expect(emom35.timeCapSec).toBe(2100);
    });

    it('rifiuta esplicitamente valori > 35 min / > 2100s senza clamp silenzioso su tutti i formati', () => {
      for (const overMin of [35.001, 36, 45, 60]) {
        const check = validateDurationMinutesAgainstPolicy(overMin);
        expect(check.ok).toBe(false);
        if (!check.ok) {
          expect(check.code).toBe('duration_exceeds_policy_max');
          expect(check.field).toBe('durationMin');
          expect(check.maxDurationMin).toBe(35);
          expect(check.maxDurationSec).toBe(2100);
          expect(check.error).toMatch(/35 minuti/i);
        }
      }

      for (const bad of [0, -1, -0, NaN, Infinity, -Infinity, '35', null, undefined]) {
        const check = validateDurationMinutesAgainstPolicy(bad);
        expect(check.ok).toBe(false);
        if (!check.ok) {
          expect(check.code).toBe('invalid_duration_value');
        }
      }

      for (const format of ['amrap', 'for_time', 'emom', 'random', 'interval'] as const) {
        const gen = generateRandomMetcon({
          seed: `mcp3a-over-${format}`,
          preferredType: format,
          durationMin: 36,
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: fullGymInventory,
        });
        expect(gen.status).toBe('invalid_options');
        expect(gen.error).toMatch(/35 minuti/i);
        if (format === 'interval') {
          expect(gen.durationMin).toBeNull();
          expect(gen.timeCapSec).toBeNull();
        }
      }
    });

    it('mantiene codici di rifiuto distinti tra desiredDurationSec, timeCapSec, prescribedDurationSec e deterministicKnownDurationSec', () => {
      const desiredOver = validateDurationSecondsAgainstPolicy(2101, 'desiredDurationSec');
      expect(desiredOver.ok).toBe(false);
      if (!desiredOver.ok) expect(desiredOver.code).toBe('duration_exceeds_policy_max');

      const capOver = validateDurationSecondsAgainstPolicy(2101, 'timeCapSec');
      expect(capOver.ok).toBe(false);
      if (!capOver.ok) expect(capOver.code).toBe('time_cap_exceeds_policy_max');

      const prescribedOver = validateDurationSecondsAgainstPolicy(2101, 'prescribedDurationSec');
      expect(prescribedOver.ok).toBe(false);
      if (!prescribedOver.ok) expect(prescribedOver.code).toBe('prescribed_duration_exceeds_policy_max');

      const knownOver = validateDurationSecondsAgainstPolicy(2101, 'deterministicKnownDurationSec');
      expect(knownOver.ok).toBe(false);
      if (!knownOver.ok) expect(knownOver.code).toBe('known_duration_exceeds_policy_max');
    });

    it('INTERVAL: rifiuta desiredDurationSec > 2100s, timeCapSec > 2100s, prescribedDurationSec > 2100s e known > 2100s', () => {
      const desiredOver = generateRandomMetcon({
        seed: 'mcp3a-iv-desired-over',
        preferredType: 'interval',
        intervalOptions: { desiredDurationSec: 2160 },
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory,
      });
      expect(desiredOver.status).toBe('invalid_options');
      expect(desiredOver.durationMin).toBeNull();
      expect(desiredOver.timeCapSec).toBeNull();
      expect(desiredOver.error).toMatch(/2100s/);

      const capOver = generateRandomMetcon({
        seed: 'mcp3a-iv-cap-over',
        preferredType: 'interval',
        intervalOptions: { rounds: 3, timeCapSec: 2101 },
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory,
      });
      expect(capOver.status).toBe('invalid_options');
      expect(capOver.durationMin).toBeNull();
      expect(capOver.timeCapSec).toBeNull();
      expect(capOver.error).toMatch(/timeCapSec/i);
      expect(capOver.error).toMatch(/2100s/);

      const prescribedOver = generateRandomMetcon({
        seed: 'mcp3a-iv-prescribed-over',
        preferredType: 'interval',
        functionalCount: 0,
        cardioCount: 1,
        allowZeroFunctionals: true,
        allowCardioOnly: true,
        intervalOptions: {
          rounds: 100,
          prescriptionUnitMode: 'timed_only',
        },
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory,
      });
      expect(prescribedOver.status).toBe('invalid_options');
      expect(prescribedOver.durationMin).toBeNull();
      expect(prescribedOver.timeCapSec).toBeNull();
      expect(prescribedOver.error).toMatch(/prescribedDurationSec/i);

      const knownOver = generateRandomMetcon({
        seed: 'mcp3a-iv-known-over',
        preferredType: 'interval',
        functionalCount: 1,
        cardioCount: 1,
        intervalOptions: {
          rounds: 20,
          restMode: 'after_sequence',
          restAfterSequenceSec: 120,
          includeFinalRest: true,
        },
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory,
      });
      expect(knownOver.status).toBe('invalid_options');
      expect(knownOver.durationMin).toBeNull();
      expect(knownOver.timeCapSec).toBeNull();
      expect(knownOver.error).toMatch(/quota deterministica nota/i);
    });

    it('INTERVAL non deterministico (B-1): cap opzionale, nessuna promozione a durata prescritta e nessuna falsa garanzia live', () => {
      const noCapEval = evaluateIntervalDurationAgainstPolicy({
        durationEvaluability: 'partially_evaluable',
        prescribedDurationSec: null,
        deterministicKnownDurationSec: 600,
        timeCapSec: null,
      });
      expect(noCapEval).toEqual({
        ok: true,
        maxDurationMin: 35,
        maxDurationSec: 2100,
        runtimeTimeCapEnforced: false,
      });

      const withCapEval = evaluateIntervalDurationAgainstPolicy({
        durationEvaluability: 'not_evaluable',
        prescribedDurationSec: null,
        deterministicKnownDurationSec: 0,
        timeCapSec: 600,
      });
      expect(withCapEval).toEqual({
        ok: true,
        maxDurationMin: 35,
        maxDurationSec: 2100,
        runtimeTimeCapEnforced: false,
      });

      // Rifiuta promozione impropria di prescribedDurationSec non-null su non-deterministico
      const promotedEval = evaluateIntervalDurationAgainstPolicy({
        durationEvaluability: 'partially_evaluable',
        prescribedDurationSec: 600,
        deterministicKnownDurationSec: 600,
        timeCapSec: 600,
      });
      expect(promotedEval.ok).toBe(false);
      if (!promotedEval.ok) {
        expect(promotedEval.code).toBe('invalid_duration_value');
      }

      const rxNoCap = generateRandomMetcon({
        seed: 'mcp3a-iv-rx-nocap',
        preferredType: 'interval',
        functionalCount: 2,
        cardioCount: 0,
        intervalOptions: {
          rounds: 3,
          prescriptionUnitMode: 'prescription_only',
        },
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory,
      });
      expect(rxNoCap.status).toBe('complete');
      if (rxNoCap.type === 'interval' && rxNoCap.status === 'complete') {
        expect(rxNoCap.durationMin).toBeNull();
        expect(rxNoCap.timeCapSec).toBeNull();
        expect(rxNoCap.intervalDurationSummary?.prescribedDurationSec).toBeNull();
        expect(rxNoCap.timingContract?.prescribedDurationSec).toBeUndefined();
        expect(rxNoCap.instructions).not.toMatch(/interromp|garantit|arresto automatico/i);
      }

      const rxWithCap = generateRandomMetcon({
        seed: 'mcp3a-iv-rx-withcap',
        preferredType: 'interval',
        functionalCount: 2,
        cardioCount: 0,
        intervalOptions: {
          rounds: 3,
          prescriptionUnitMode: 'prescription_only',
          timeCapSec: 600,
        },
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory,
      });
      expect(rxWithCap.status).toBe('complete');
      if (rxWithCap.type === 'interval' && rxWithCap.status === 'complete') {
        expect(rxWithCap.durationMin).toBeNull();
        expect(rxWithCap.timeCapSec).toBe(600);
        expect(rxWithCap.intervalDurationSummary?.prescribedDurationSec).toBeNull();
        expect(rxWithCap.intervalDurationSummary?.durationEvaluability).toBe('not_evaluable');
        expect(rxWithCap.timingContract?.prescribedDurationSec).toBeUndefined();
        expect(rxWithCap.timingContract?.timeCapSec).toBe(600);
        expect(rxWithCap.instructions).not.toMatch(/interromp|garantit|arresto automatico/i);
      }
    });

    it('preserva compatibilità legacy FOR TIME verso MetconConfig, determinismo e budget globale 64', () => {
      const ft1 = generateRandomMetcon({
        seed: 'mcp3a-ft-compat',
        preferredType: 'for_time',
        durationMin: 20,
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory,
      });
      const ft2 = generateRandomMetcon({
        seed: 'mcp3a-ft-compat',
        preferredType: 'for_time',
        durationMin: 20,
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory,
      });
      expect(ft1.status).toBe('complete');
      expect(ft1.durationMin).toBe(20);
      expect(ft1.timeCapSec).toBe(1200);
      const cfg = toMetconConfig(ft1, INITIAL_EXERCISE_VARIANTS);
      expect(cfg.durationSec).toBe(1200);
      expect(cfg.timeCapSec).toBe(1200);

      expect(ft1.allMovements.map(m => m.variantId)).toEqual(
        ft2.allMovements.map(m => m.variantId)
      );
      expect(ft1.selectionDiagnostics?.maxValidationAttempts).toBe(64);

      const rej1 = generateRandomMetcon({
        seed: 'mcp3a-det-rej',
        preferredType: 'amrap',
        durationMin: 40,
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory,
      });
      const rej2 = generateRandomMetcon({
        seed: 'mcp3a-det-rej',
        preferredType: 'amrap',
        durationMin: 40,
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory,
      });
      expect(rej1.status).toBe('invalid_options');
      expect(rej2.status).toBe('invalid_options');
      expect(rej1.error).toBe(rej2.error);
      expect(METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS).toBe(64);
      expect(METCON_GENERATOR_RULES_VERSION).toBe('2.3.0');
    });
  });
});
