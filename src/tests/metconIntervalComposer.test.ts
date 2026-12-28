import { describe, expect, it } from 'vitest';
import {
  composeIntervalSequence,
  type IntervalComposerCandidate,
} from '../utils/metconIntervalComposer';
import { buildIntervalExecutionPlan } from '../utils/intervalEngine';
import { validateIntervalSequence } from '../utils/metconDomainContracts';
import { evaluateProtocolDurationContract } from '../utils/metconDurationPolicy';
import { getConditioningProfile } from '../utils/metconProfiles';
import { mapTemporalFeasibilityToUi } from '../utils/metconUiOptions';
import type { MetconGenerationMetadata } from '../types/workout';
import type { MetconIntervalSequenceSpec } from '../types/metconDomain';

function makeCandidate(
  overrides: Partial<IntervalComposerCandidate> & {
    variantId: string;
    name: string;
    primaryPattern: IntervalComposerCandidate['primaryPattern'];
  }
): IntervalComposerCandidate {
  return {
    prescriptions: [{ unit: 'secondi', min: 30, max: 30 }],
    allowedFormats: ['interval'],
    eligibility: 'eligible',
    ...overrides,
  };
}

const VALID_META: MetconGenerationMetadata = {
  engine: 'irontrack_metcon_generator',
  rulesVersion: '2.3.0',
  seed: 'seed_meta_1',
  seedOrigin: 'explicit',
  catalogFingerprint: 'cat_fp_test_v1',
};

describe('metconIntervalComposer (M.4.3.4-R5.2.1)', () => {
  describe('A. Contratti R4 e policy DD-R5.2-01/02', () => {
    const squatTimed = makeCandidate({
      variantId: 'squat_bw',
      name: 'Air Squat',
      primaryPattern: 'squat',
      prescriptions: [{ unit: 'secondi', min: 30, max: 30 }],
    });
    const rowTimed = makeCandidate({
      variantId: 'row_erg',
      name: 'Vogatore',
      primaryPattern: 'cyclic_cardio',
      isCardio: true,
      prescriptions: [{ unit: 'secondi', min: 45, max: 45 }],
    });

    it('supporta full_sequence con restMode="none" di default senza inventare recuperi', () => {
      const res = composeIntervalSequence({
        functionalCandidates: [squatTimed],
        cardioCandidates: [rowTimed],
        seed: 'a_none',
        options: { rounds: 3 },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;

      expect(res.intervalSequence.repeatMode).toBe('full_sequence');
      expect(res.intervalSequence.restMode).toBe('none');
      expect(res.intervalSequence.rounds).toBe(3);
      expect(res.durationSummary.totalPrescribedRestSec).toBe(0);
      expect(res.durationSummary.totalTimedWorkSec).toBe((30 + 45) * 3);
      expect(res.durationSummary.prescribedDurationSec).toBe(225);
      expect(res.executionPlan.steps.every(s => s.kind !== 'rest')).toBe(true);
    });

    it('supporta per_station con override station.rounds e dopo-stazione', () => {
      const res = composeIntervalSequence({
        functionalCandidates: [squatTimed],
        cardioCandidates: [rowTimed],
        seed: 'a_per_station',
        options: {
          repeatMode: 'per_station',
          restMode: 'after_each_station',
          restAfterByVariantId: { squat_bw: 20, row_erg: 30 },
          stationRoundsByVariantId: { squat_bw: 2, row_erg: 4 },
          includeFinalRest: false,
        },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;

      expect(res.intervalSequence.repeatMode).toBe('per_station');
      // 2*30 (row_erg comes first or squat_bw comes first depending on canonical tie-break: row_erg < squat_bw)
      expect(res.durationSummary.totalTimedWorkSec).toBe(2 * 30 + 4 * 45);
      // includeFinalRest: false -> only rest after the first station block (row_erg: 30s)
      expect(res.durationSummary.totalPrescribedRestSec).toBe(30);
      expect(res.durationSummary.includesFinalRest).toBe(false);
    });

    it('rifiuta per_station + between_rounds senza correzioni automatiche', () => {
      const res = composeIntervalSequence({
        functionalCandidates: [squatTimed],
        cardioCandidates: [rowTimed],
        seed: 'a_invalid_combo',
        options: {
          repeatMode: 'per_station',
          restMode: 'between_rounds',
          restBetweenRoundsSec: 30,
          rounds: 2,
        },
      });
      expect(res.ok).toBe(false);
      if (res.ok) return;
      expect(res.code).toBe('invalid_composer_input');
    });

    it('supporta after_sequence rispettando includeFinalRest default true e override false', () => {
      const withDefaultFinal = composeIntervalSequence({
        functionalCandidates: [squatTimed],
        seed: 'a_after_seq_default',
        options: {
          repeatMode: 'full_sequence',
          restMode: 'after_sequence',
          restAfterSequenceSec: 30,
          rounds: 2,
        },
      });
      expect(withDefaultFinal.ok).toBe(true);
      if (!withDefaultFinal.ok) return;
      expect(withDefaultFinal.durationSummary.includesFinalRest).toBe(true);
      expect(withDefaultFinal.durationSummary.finalRestSec).toBe(30);
      expect(withDefaultFinal.durationSummary.totalPrescribedRestSec).toBe(60);

      const withoutFinal = composeIntervalSequence({
        functionalCandidates: [squatTimed],
        seed: 'a_after_seq_no_final',
        options: {
          repeatMode: 'full_sequence',
          restMode: 'after_sequence',
          restAfterSequenceSec: 30,
          rounds: 2,
          includeFinalRest: false,
        },
      });
      expect(withoutFinal.ok).toBe(true);
      if (!withoutFinal.ok) return;
      expect(withoutFinal.durationSummary.includesFinalRest).toBe(false);
      expect(withoutFinal.durationSummary.finalRestSec).toBe(0);
      expect(withoutFinal.durationSummary.totalPrescribedRestSec).toBe(30);
    });

    it('supporta between_rounds e rifiuta includeFinalRest=true su none e between_rounds', () => {
      const validBetween = composeIntervalSequence({
        functionalCandidates: [squatTimed],
        cardioCandidates: [rowTimed],
        seed: 'a_between_ok',
        options: {
          repeatMode: 'full_sequence',
          restMode: 'between_rounds',
          restBetweenRoundsSec: 60,
          rounds: 3,
        },
      });
      expect(validBetween.ok).toBe(true);
      if (!validBetween.ok) return;
      expect(validBetween.durationSummary.totalPrescribedRestSec).toBe(120);
      expect(validBetween.durationSummary.includesFinalRest).toBe(false);

      const badNone = composeIntervalSequence({
        functionalCandidates: [squatTimed],
        seed: 'a_none_final_bad',
        options: {
          restMode: 'none',
          includeFinalRest: true,
          rounds: 2,
        },
      });
      expect(badNone.ok).toBe(false);
      if (!badNone.ok) expect(badNone.code).toBe('invalid_composer_input');

      const badBetween = composeIntervalSequence({
        functionalCandidates: [squatTimed],
        seed: 'a_between_final_bad',
        options: {
          restMode: 'between_rounds',
          restBetweenRoundsSec: 30,
          includeFinalRest: true,
          rounds: 2,
        },
      });
      expect(badBetween.ok).toBe(false);
      if (!badBetween.ok) expect(badBetween.code).toBe('invalid_composer_input');
    });

    it('applica DD-R5.2-01 rifiutando recuperi positivi contraddittori con restMode', () => {
      const restOnNone = composeIntervalSequence({
        functionalCandidates: [squatTimed],
        seed: 'a_rest_on_none',
        options: {
          restMode: 'none',
          restAfterSec: 15,
          rounds: 2,
        },
      });
      expect(restOnNone.ok).toBe(false);
      if (!restOnNone.ok) expect(restOnNone.code).toBe('invalid_composer_input');

      const missingAfterEach = composeIntervalSequence({
        functionalCandidates: [squatTimed],
        seed: 'a_after_each_zero',
        options: {
          restMode: 'after_each_station',
          restAfterSec: 0,
          rounds: 2,
        },
      });
      expect(missingAfterEach.ok).toBe(false);
      if (!missingAfterEach.ok) expect(missingAfterEach.code).toBe('invalid_composer_input');

      const unknownVariantRest = composeIntervalSequence({
        functionalCandidates: [squatTimed],
        seed: 'a_unknown_rest_key',
        options: {
          restMode: 'after_each_station',
          restAfterByVariantId: { non_existent: 20 },
          rounds: 2,
        },
      });
      expect(unknownVariantRest.ok).toBe(false);
      if (!unknownVariantRest.ok) expect(unknownVariantRest.code).toBe('invalid_composer_input');
    });

    it('applica DD-R5.2-02 rifiutando not_eligible, formati legacy privi di interval e specific_formats_only senza interval', () => {
      const notEligible = makeCandidate({
        variantId: 'bad_el',
        name: 'Ineligible',
        primaryPattern: 'squat',
        eligibility: 'not_eligible',
      });
      expect(
        composeIntervalSequence({
          functionalCandidates: [notEligible],
          seed: 'a_el',
          options: { rounds: 2 },
        })
      ).toMatchObject({ ok: false, code: 'candidate_incompatible' });

      const legacyOnly = makeCandidate({
        variantId: 'legacy_fmt',
        name: 'Legacy Only',
        primaryPattern: 'squat',
        allowedFormats: ['emom', 'amrap', 'for_time'],
      });
      expect(
        composeIntervalSequence({
          functionalCandidates: [legacyOnly],
          seed: 'a_legacy_fmt',
          options: { rounds: 2 },
        })
      ).toMatchObject({ ok: false, code: 'candidate_incompatible' });

      const emptyAllowed = makeCandidate({
        variantId: 'empty_fmt',
        name: 'Empty Formats',
        primaryPattern: 'squat',
        allowedFormats: [],
      });
      expect(
        composeIntervalSequence({
          functionalCandidates: [emptyAllowed],
          seed: 'a_empty_fmt',
          options: { rounds: 2 },
        })
      ).toMatchObject({ ok: false, code: 'candidate_incompatible' });

      const restrictedNoInterval = makeCandidate({
        variantId: 'sfo_bad',
        name: 'Restricted Bad',
        primaryPattern: 'squat',
        eligibilityRestrictions: ['specific_formats_only'],
        allowedFormats: ['tabata'],
      });
      expect(
        composeIntervalSequence({
          functionalCandidates: [restrictedNoInterval],
          seed: 'a_sfo_bad',
          options: { rounds: 2 },
        })
      ).toMatchObject({ ok: false, code: 'candidate_incompatible' });

      const restrictedOk = makeCandidate({
        variantId: 'sfo_ok',
        name: 'Restricted Ok',
        primaryPattern: 'squat',
        eligibilityRestrictions: ['specific_formats_only'],
        allowedFormats: ['tabata', 'interval'],
      });
      expect(
        composeIntervalSequence({
          functionalCandidates: [restrictedOk],
          seed: 'a_sfo_ok',
          options: { rounds: 2 },
        }).ok
      ).toBe(true);

      const undefinedAllowedNoRestriction = makeCandidate({
        variantId: 'undef_ok',
        name: 'Prevalidated Candidate',
        primaryPattern: 'squat',
        allowedFormats: undefined,
      });
      expect(
        composeIntervalSequence({
          functionalCandidates: [undefinedAllowedNoRestriction],
          seed: 'a_undef_ok',
          options: { rounds: 2 },
        }).ok
      ).toBe(true);
    });
  });

  describe('B. Prescrizioni e modalità unità (DD-R5.2-04)', () => {
    const dual = makeCandidate({
      variantId: 'dual_mv',
      name: 'Dual Move',
      primaryPattern: 'hinge',
      prescriptions: [
        { unit: 'ripetizioni', min: 15, max: 15 },
        { unit: 'secondi', min: 40, max: 40 },
      ],
    });
    const metersOnly = makeCandidate({
      variantId: 'run_m',
      name: 'Corsa',
      primaryPattern: 'locomotion',
      prescriptions: [{ unit: 'metri', min: 200, max: 200 }],
    });
    const calOnly = makeCandidate({
      variantId: 'bike_cal',
      name: 'Air Bike',
      primaryPattern: 'cyclic_cardio',
      isCardio: true,
      prescriptions: [{ unit: 'calorie', min: 12, max: 12 }],
    });

    it('rispetta timed_if_available (default), prescription_only e timed_only', () => {
      const defRes = composeIntervalSequence({
        functionalCandidates: [dual],
        seed: 'b_def',
        options: { rounds: 2 },
      });
      expect(defRes.ok).toBe(true);
      if (defRes.ok) {
        const s = defRes.intervalSequence.stations[0];
        expect(s.completionTrigger).toBe('duration');
        if (s.completionTrigger === 'duration') {
          expect(s.workSec).toBe(40);
          expect(s.movements[0].prescriptionUnit).toBe('secondi');
          expect(s.movements[0].durationSec).toBe(40);
        }
      }

      const rxOnly = composeIntervalSequence({
        functionalCandidates: [dual],
        seed: 'b_rx',
        options: { rounds: 2, prescriptionUnitMode: 'prescription_only' },
      });
      expect(rxOnly.ok).toBe(true);
      if (rxOnly.ok) {
        const s = rxOnly.intervalSequence.stations[0];
        expect(s.completionTrigger).toBe('prescription');
        expect('workSec' in s).toBe(false);
        expect(s.movements[0].prescriptionUnit).toBe('ripetizioni');
        expect(s.movements[0].repsNum).toBe(15);
        expect(s.movements[0].durationSec).toBeUndefined();
      }

      const timedOk = composeIntervalSequence({
        functionalCandidates: [dual],
        seed: 'b_timed_ok',
        options: { rounds: 2, prescriptionUnitMode: 'timed_only' },
      });
      expect(timedOk.ok).toBe(true);

      const timedFail = composeIntervalSequence({
        functionalCandidates: [metersOnly],
        seed: 'b_timed_fail',
        options: { rounds: 2, prescriptionUnitMode: 'timed_only' },
      });
      expect(timedFail).toMatchObject({
        ok: false,
        code: 'prescription_unit_unavailable',
      });
    });

    it('non converte arbitrariamente metri o calorie in secondi', () => {
      const res = composeIntervalSequence({
        functionalCandidates: [metersOnly],
        cardioCandidates: [calOnly],
        seed: 'b_no_conv',
        options: { rounds: 2, prescriptionUnitMode: 'timed_if_available' },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;

      expect(res.durationSummary.durationEvaluability).toBe('not_evaluable');
      expect(res.durationSummary.prescribedDurationSec).toBeNull();
      expect(res.durationSummary.totalTimedWorkSec).toBe(0);
      expect(res.timingContract.prescribedDurationSec).toBeUndefined();
      expect(res.timingContract.estimatedDurationSec).toBeNull();
    });
  });

  describe('C. Durata canonica desiredDurationSec e timeCapSec (DD-R5.2-05/06)', () => {
    const s1 = makeCandidate({
      variantId: 's_a',
      name: 'Station A',
      primaryPattern: 'squat',
      prescriptions: [{ unit: 'secondi', min: 30, max: 30 }],
    });
    const s2 = makeCandidate({
      variantId: 's_b',
      name: 'Station B',
      primaryPattern: 'push_horizontal',
      prescriptions: [{ unit: 'secondi', min: 30, max: 30 }],
    });
    const rxOnly = makeCandidate({
      variantId: 's_rx',
      name: 'Station Rx',
      primaryPattern: 'pull_vertical',
      prescriptions: [{ unit: 'ripetizioni', min: 10, max: 10 }],
    });

    it('risolve esattamente desiredDurationSec su sequenza 100% temporizzata senza Math.round', () => {
      const res = composeIntervalSequence({
        functionalCandidates: [s1, s2],
        seed: 'c_exact',
        options: {
          restMode: 'after_each_station',
          restAfterSec: 15,
          includeFinalRest: true,
          desiredDurationSec: 270, // 3 * (30 + 15 + 30 + 15) = 270
          timeCapSec: 600,
        },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.intervalSequence.rounds).toBe(3);
      expect(res.durationSummary.prescribedDurationSec).toBe(270);
      expect(res.timingContract.desiredDurationSec).toBe(270);
      expect(res.timingContract.prescribedDurationSec).toBe(270);
      expect(res.timingContract.timeCapSec).toBe(600);
      expect(res.timingContract.estimatedDurationSec).toBeNull();
    });

    it('rifiuta desiredDurationSec irraggiungibile senza alterare round o recuperi', () => {
      const res = composeIntervalSequence({
        functionalCandidates: [s1, s2],
        seed: 'c_unreach',
        options: {
          restMode: 'none',
          desiredDurationSec: 100, // multiples of 60 only
        },
      });
      expect(res).toMatchObject({ ok: false, code: 'unsupported_temporal_target' });
    });

    it('rifiuta desiredDurationSec su sequenze miste o a sola prescrizione', () => {
      const mixed = composeIntervalSequence({
        functionalCandidates: [s1, rxOnly],
        seed: 'c_mixed_target',
        options: { desiredDurationSec: 180 },
      });
      expect(mixed).toMatchObject({ ok: false, code: 'unsupported_temporal_target' });

      const onlyRx = composeIntervalSequence({
        functionalCandidates: [rxOnly],
        seed: 'c_rx_target',
        options: { desiredDurationSec: 180 },
      });
      expect(onlyRx).toMatchObject({ ok: false, code: 'unsupported_temporal_target' });
    });

    it('rifiuta assenza sia di rounds deterministici sia di desiredDurationSec', () => {
      const res = composeIntervalSequence({
        functionalCandidates: [s1, s2],
        seed: 'c_missing_both',
        options: { restMode: 'none' },
      });
      expect(res).toMatchObject({ ok: false, code: 'missing_rounds_or_duration' });

      const partialOverrides = composeIntervalSequence({
        functionalCandidates: [s1, s2],
        seed: 'c_partial_override',
        options: {
          repeatMode: 'per_station',
          stationRoundsByVariantId: { s_a: 2 },
        },
      });
      expect(partialOverrides).toMatchObject({
        ok: false,
        code: 'missing_rounds_or_duration',
      });
    });

    it('rifiuta alias legacy targetDurationSec', () => {
      const res = composeIntervalSequence({
        functionalCandidates: [s1],
        seed: 'c_alias_bad',
        options: {
          rounds: 2,
          ...({ targetDurationSec: 120 } as Record<string, unknown>),
        },
      });
      expect(res).toMatchObject({ ok: false, code: 'invalid_composer_input' });
    });
  });

  describe('D. Composizione stazioni e ordinamento senza bias cardio-first', () => {
    it('supporta N=1,2,3,4 stazioni (solo funzionali e funzionali+cardio)', () => {
      const patterns: IntervalComposerCandidate['primaryPattern'][] = [
        'squat',
        'push_horizontal',
        'hinge',
        'pull_vertical',
      ];
      for (let n = 1; n <= 4; n++) {
        const list = patterns.slice(0, n).map((p, i) =>
          makeCandidate({
            variantId: `mv_${i}`,
            name: `Move ${i}`,
            primaryPattern: p,
          })
        );
        const res = composeIntervalSequence({
          functionalCandidates: list,
          seed: `d_n_${n}`,
          options: { rounds: 2 },
        });
        expect(res.ok).toBe(true);
        if (res.ok) {
          expect(res.intervalSequence.stations).toHaveLength(n);
          expect(res.intervalSequence.stations.map(s => s.order)).toEqual(
            Array.from({ length: n }, (_, i) => i)
          );
        }
      }
    });

    it('alterna primaryPattern quando possibile e usa fallback canonico se tutti i pattern coincidono', () => {
      const sq1 = makeCandidate({ variantId: 'a_sq1', name: 'Sq1', primaryPattern: 'squat' });
      const sq2 = makeCandidate({ variantId: 'b_sq2', name: 'Sq2', primaryPattern: 'squat' });
      const pu1 = makeCandidate({ variantId: 'c_pu1', name: 'Pu1', primaryPattern: 'push_horizontal' });

      const alt = composeIntervalSequence({
        functionalCandidates: [sq1, sq2, pu1],
        seed: 'd_alt',
        options: { rounds: 1 },
      });
      expect(alt.ok).toBe(true);
      if (alt.ok) {
        expect(alt.stationOrderingApplied).toBe('pattern_alternated');
        // Best lexicographical order with 0 adjacent collisions (rounds=1, no wrap): a_sq1, c_pu1, b_sq2
        expect(alt.intervalSequence.stations.map(s => s.id)).toEqual([
          'station_0_a_sq1',
          'station_1_c_pu1',
          'station_2_b_sq2',
        ]);
      }

      const samePattern = composeIntervalSequence({
        functionalCandidates: [
          sq2,
          sq1,
          makeCandidate({ variantId: 'c_sq3', name: 'Sq3', primaryPattern: 'squat' }),
        ],
        seed: 'd_same',
        options: { rounds: 2 },
      });
      expect(samePattern.ok).toBe(true);
      if (samePattern.ok) {
        expect(samePattern.stationOrderingApplied).toBe('canonical_fallback');
        expect(samePattern.intervalSequence.stations.map(s => s.id)).toEqual([
          'station_0_a_sq1',
          'station_1_b_sq2',
          'station_2_c_sq3',
        ]);
      }
    });

    it('non applica alcun ordinamento cardio-first: decide per alternanza e tie-break ASCII variantId', () => {
      const funcA = makeCandidate({
        variantId: 'a_squat',
        name: 'Squat',
        primaryPattern: 'squat',
        isCardio: false,
      });
      const cardioZ = makeCandidate({
        variantId: 'z_bike',
        name: 'Bike',
        primaryPattern: 'cyclic_cardio',
        isCardio: true,
      });

      const res = composeIntervalSequence({
        functionalCandidates: [funcA],
        cardioCandidates: [cardioZ],
        seed: 'd_no_cardio_first',
        options: { rounds: 2 },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      // Both orders have 0 collisions; ASCII tie-break puts a_squat before z_bike!
      expect(res.intervalSequence.stations[0].id).toBe('station_0_a_squat');
      expect(res.intervalSequence.stations[1].id).toBe('station_1_z_bike');
    });

    it('rispetta preserveInputOrder quando richiesto esplicitamente', () => {
      const funcB = makeCandidate({ variantId: 'b_func', name: 'Func', primaryPattern: 'squat' });
      const funcA = makeCandidate({ variantId: 'a_func', name: 'FuncA', primaryPattern: 'hinge' });
      const res = composeIntervalSequence({
        functionalCandidates: [funcB, funcA],
        seed: 'd_explicit',
        options: { rounds: 1 },
        preserveInputOrder: true,
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.stationOrderingApplied).toBe('explicit_order');
      expect(res.intervalSequence.stations.map(s => s.id)).toEqual([
        'station_0_b_func',
        'station_1_a_func',
      ]);
    });
  });

  describe('E. Fattibilità temporale e contratto DD-R5.2-08', () => {
    const timed = makeCandidate({
      variantId: 't1',
      name: 'Plank',
      primaryPattern: 'core_stability',
      prescriptions: [{ unit: 'secondi', min: 40, max: 40 }],
    });
    const rx = makeCandidate({
      variantId: 'r1',
      name: 'Burpee',
      primaryPattern: 'locomotion',
      prescriptions: [{ unit: 'ripetizioni', min: 10, max: 10 }],
    });

    it('certifica isCertifiedFeasible=true solo su sequenze 100% evaluable senza violazioni e senza duplicare MetconTimingContract', () => {
      const evalRes = composeIntervalSequence({
        functionalCandidates: [timed],
        seed: 'e_eval',
        options: { rounds: 3 },
      });
      expect(evalRes.ok).toBe(true);
      if (evalRes.ok) {
        const rep = evalRes.temporalFeasibility;
        expect(rep.protocolType).toBe('interval');
        expect(rep.status).toBe('evaluable');
        expect(rep.isCertifiedFeasible).toBe(true);
        expect(rep.hasHardViolations).toBe(false);
        expect(rep.prescribedDurationSec).toBe(120);
        // Must NOT mirror the other 5 fields of MetconTimingContract.
        expect('desiredDurationSec' in rep).toBe(false);
        expect('estimatedDurationSec' in rep).toBe(false);
        expect('timeCapSec' in rep).toBe(false);
        expect('actualElapsedSec' in rep).toBe(false);
        expect('durationEvaluability' in rep).toBe(false);
      }

      const partialRes = composeIntervalSequence({
        functionalCandidates: [timed, rx],
        seed: 'e_partial',
        options: { rounds: 2 },
      });
      expect(partialRes.ok).toBe(true);
      if (partialRes.ok) {
        expect(partialRes.temporalFeasibility.status).toBe('partially_evaluable');
        expect(partialRes.temporalFeasibility.isCertifiedFeasible).toBe(false);
        expect(partialRes.temporalFeasibility.prescribedDurationSec).toBeNull();
        expect(partialRes.temporalFeasibility.deterministicKnownDurationSec).toBe(80);
        expect(partialRes.timingContract.prescribedDurationSec).toBeUndefined();
      }

      const notEvalRes = composeIntervalSequence({
        functionalCandidates: [rx],
        seed: 'e_not_eval',
        options: { rounds: 2 },
      });
      expect(notEvalRes.ok).toBe(true);
      if (notEvalRes.ok) {
        expect(notEvalRes.temporalFeasibility.status).toBe('not_evaluable');
        expect(notEvalRes.temporalFeasibility.isCertifiedFeasible).toBe(false);
        expect(notEvalRes.temporalFeasibility.prescribedDurationSec).toBeNull();
      }
    });

    it('rileva violazioni hard durationSec > workSec tramite evaluateProtocolDurationContract', () => {
      const invalidSeq: MetconIntervalSequenceSpec = {
        repeatMode: 'full_sequence',
        rounds: 2,
        restMode: 'none',
        stations: [
          {
            id: 'st_bad',
            order: 0,
            completionTrigger: 'duration',
            workSec: 30,
            movements: [
              {
                name: 'Plank',
                repsOrDist: '45 sec',
                prescriptionUnit: 'secondi',
                durationSec: 45,
              },
            ],
          },
        ],
      };
      const evalOut = evaluateProtocolDurationContract({
        protocolKind: 'interval',
        intervalSequence: invalidSeq,
      });
      expect(evalOut.temporalFeasibility.status).toBe('not_feasible');
      expect(evalOut.temporalFeasibility.violations.length).toBeGreaterThan(0);
    });
  });

  describe('F. Profili: diagnostica minima power_sprint (DD-R5.2-07)', () => {
    const sprint = makeCandidate({
      variantId: 'sprint_1',
      name: 'Sprint',
      primaryPattern: 'locomotion',
      prescriptions: [{ unit: 'secondi', min: 20, max: 20 }],
    });

    it('emette satisfiesWorkRestCharacter=false e partial_approximation per power_sprint senza recuperi espliciti', () => {
      const profile = getConditioningProfile('power_sprint');
      expect(profile).not.toBeNull();

      const res = composeIntervalSequence({
        functionalCandidates: [sprint],
        seed: 'f_ps_none',
        profile,
        options: { rounds: 4, restMode: 'none' },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;

      expect(res.durationSummary.totalPrescribedRestSec).toBe(0);
      expect(res.profileCoherenceDiagnostic).toBeDefined();
      expect(res.profileCoherenceDiagnostic?.satisfiesWorkRestCharacter).toBe(false);
      expect(res.profileCoherenceDiagnostic?.compatibility).toBe('partial_approximation');
      expect(res.profileCoherenceDiagnostic?.rationale.join(' ')).not.toMatch(/\b1:\d+\b/);
    });

    it('non emette diagnostica forzata per aerobic_endurance', () => {
      const profile = getConditioningProfile('aerobic_endurance');
      const res = composeIntervalSequence({
        functionalCandidates: [sprint],
        seed: 'f_aero',
        profile,
        options: { rounds: 4, restMode: 'none' },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.profileCoherenceDiagnostic).toBeUndefined();
    });
  });

  describe('G. Determinismo, seed e MetconGenerationMetadata', () => {
    const c1 = makeCandidate({
      variantId: 'cand_1',
      name: 'One',
      primaryPattern: 'squat',
      prescriptions: [{ unit: 'secondi', min: 20, max: 60 }],
    });
    const c2 = makeCandidate({
      variantId: 'cand_2',
      name: 'Two',
      primaryPattern: 'hinge',
      prescriptions: [{ unit: 'secondi', min: 20, max: 60 }],
    });
    const c3 = makeCandidate({
      variantId: 'cand_3',
      name: 'Three',
      primaryPattern: 'push_horizontal',
      prescriptions: [{ unit: 'secondi', min: 20, max: 60 }],
    });

    it('garantisce output deepEqual a parità di input/seed e indipendenza dall’ordine del catalogo', () => {
      const a = composeIntervalSequence({
        functionalCandidates: [c1, c2, c3],
        seed: 'det_seed_42',
        options: { rounds: 3 },
        generationMetadata: VALID_META,
      });
      const b = composeIntervalSequence({
        functionalCandidates: [c3, c1, c2],
        seed: 'det_seed_42',
        options: { rounds: 3 },
        generationMetadata: VALID_META,
      });

      expect(a.ok).toBe(true);
      expect(b.ok).toBe(true);
      expect(a).toEqual(b);
      if (a.ok) {
        expect(a.generationMetadata).toEqual(VALID_META);
      }
    });

    it('supporta seed diversi in modo deterministico e rifiuta seed invalidi', () => {
      const r1 = composeIntervalSequence({
        functionalCandidates: [c1, c2],
        seed: 'seed_alpha',
        options: { rounds: 2 },
      });
      const r2 = composeIntervalSequence({
        functionalCandidates: [c1, c2],
        seed: 'seed_beta',
        options: { rounds: 2 },
      });
      expect(r1.ok).toBe(true);
      expect(r2.ok).toBe(true);

      const blank = composeIntervalSequence({
        functionalCandidates: [c1],
        seed: '   ',
        options: { rounds: 2 },
      });
      expect(blank).toMatchObject({ ok: false, code: 'invalid_composer_input' });

      const nanSeed = composeIntervalSequence({
        functionalCandidates: [c1],
        seed: Number.NaN,
        options: { rounds: 2 },
      });
      expect(nanSeed).toMatchObject({ ok: false, code: 'invalid_composer_input' });
    });

    it('rifiuta campi extra (es. engineId) in MetconGenerationMetadata', () => {
      const badMeta = {
        ...VALID_META,
        engineId: 'forbidden_field',
      } as unknown as MetconGenerationMetadata;
      const res = composeIntervalSequence({
        functionalCandidates: [c1],
        seed: 'meta_bad',
        options: { rounds: 2 },
        generationMetadata: badMeta,
      });
      expect(res).toMatchObject({ ok: false, code: 'invalid_composer_input' });
    });
  });

  describe('H. Compatibilità runtime R4, UI guard e snapshot S1-R', () => {
    it('produce sequenze accettate da validateIntervalSequence (strict), buildIntervalExecutionPlan e mapTemporalFeasibilityToUi', () => {
      const snapshot = {
        formulaVersion: 1 as const,
        variantResolved: true as const,
        resolvedVariantId: 'snap_sq',
        originalName: 'Air Squat',
        category: 'funzionale' as const,
        equipment: 'corpo libero' as const,
        primaryMuscleGroup: 'gambe' as const,
      };
      const cand = makeCandidate({
        variantId: 'snap_sq',
        name: 'Air Squat',
        primaryPattern: 'squat',
        prescriptions: [{ unit: 'secondi', min: 30, max: 30 }],
        movement: {
          variantId: 'snap_sq',
          name: 'Air Squat',
          repsOrDist: '30 sec',
          semanticSnapshot: snapshot,
        },
      });

      const res = composeIntervalSequence({
        functionalCandidates: [cand],
        seed: 'h_compat',
        options: {
          rounds: 2,
          restMode: 'after_sequence',
          restAfterSequenceSec: 20,
        },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;

      expect(
        validateIntervalSequence(res.intervalSequence, {
          requireStationIds: true,
          requireStrictMovementPrescriptions: true,
        })
      ).toEqual([]);
      expect(buildIntervalExecutionPlan(res.intervalSequence).ok).toBe(true);
      expect(res.intervalSequence.stations[0].movements[0].semanticSnapshot).toEqual(
        snapshot
      );
      expect(mapTemporalFeasibilityToUi(res.temporalFeasibility)).toBeNull();
    });
  });

  describe('I. Mono-cardio opt-in e validazioni (M.4.3.4-R5.2.2-D-R1)', () => {
    const bikeTimed = makeCandidate({
      variantId: 'bike_erg_mono',
      name: 'Assault Bike',
      primaryPattern: 'cyclic_cardio',
      isCardio: true,
      prescriptions: [{ unit: 'secondi', min: 40, max: 40 }],
    });
    const squatTimed = makeCandidate({
      variantId: 'squat_mono_reg',
      name: 'Air Squat',
      primaryPattern: 'squat',
      isCardio: false,
      prescriptions: [{ unit: 'secondi', min: 30, max: 30 }],
    });

    it('D-R1-07: compone una sequenza mono-cardio valida con functionalCandidates: [] e allowCardioOnly=true', () => {
      const res = composeIntervalSequence({
        functionalCandidates: [],
        cardioCandidates: [bikeTimed],
        seed: 'mono_cardio_ok',
        allowCardioOnly: true,
        options: {
          rounds: 3,
          restMode: 'after_each_station',
          restAfterSec: 20,
          includeFinalRest: false,
        },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;

      expect(res.intervalSequence.stations).toHaveLength(1);
      expect(res.intervalSequence.stations[0].movements[0].variantId).toBe('bike_erg_mono');
      expect(res.durationSummary.durationEvaluability).toBe('evaluable');
      expect(res.durationSummary.prescribedDurationSec).toBe(160);
      expect(buildIntervalExecutionPlan(res.intervalSequence).ok).toBe(true);
      expect(
        validateIntervalSequence(res.intervalSequence, {
          requireStationIds: true,
          requireStrictMovementPrescriptions: true,
        })
      ).toEqual([]);
    });

    it('D-R1-11: rifiuta functionalCandidates: [] senza opt-in esplicito allowCardioOnly=true', () => {
      const resDefault = composeIntervalSequence({
        functionalCandidates: [],
        cardioCandidates: [bikeTimed],
        seed: 'mono_cardio_no_optin',
        options: { rounds: 2 },
      });
      expect(resDefault.ok).toBe(false);
      if (resDefault.ok) return;
      expect(resDefault.code).toBe('station_composition_failed');

      const resFalse = composeIntervalSequence({
        functionalCandidates: [],
        cardioCandidates: [bikeTimed],
        seed: 'mono_cardio_false_optin',
        allowCardioOnly: false,
        options: { rounds: 2 },
      });
      expect(resFalse.ok).toBe(false);
      if (resFalse.ok) return;
      expect(resFalse.code).toBe('station_composition_failed');
    });

    it('D-R1-08: rifiuta input completamente vuoti (né funzionali né cardio) anche con allowCardioOnly=true', () => {
      const res = composeIntervalSequence({
        functionalCandidates: [],
        cardioCandidates: [],
        seed: 'mono_cardio_empty',
        allowCardioOnly: true,
        options: { rounds: 2 },
      });
      expect(res.ok).toBe(false);
      if (res.ok) return;
      expect(res.code).toBe('station_composition_failed');

      const resOmitted = composeIntervalSequence({
        functionalCandidates: [],
        seed: 'mono_cardio_omitted',
        allowCardioOnly: true,
        options: { rounds: 2 },
      });
      expect(resOmitted.ok).toBe(false);
      if (resOmitted.ok) return;
      expect(resOmitted.code).toBe('station_composition_failed');
    });

    it('D-R1-09: rifiuta candidati cardio non validi o non-cardio in modalità mono-cardio', () => {
      const nonCardioInCardioSlot = makeCandidate({
        variantId: 'not_cardio_in_slot',
        name: 'Air Squat Non Cardio',
        primaryPattern: 'squat',
        isCardio: false,
        prescriptions: [{ unit: 'secondi', min: 30, max: 30 }],
      });
      const resNonCardio = composeIntervalSequence({
        functionalCandidates: [],
        cardioCandidates: [nonCardioInCardioSlot],
        seed: 'mono_bad_flag',
        allowCardioOnly: true,
        options: { rounds: 2 },
      });
      expect(resNonCardio.ok).toBe(false);
      if (resNonCardio.ok) return;
      expect(resNonCardio.code).toBe('invalid_composer_input');

      const incompatibleCardio = makeCandidate({
        variantId: 'legacy_cardio_bad',
        name: 'Legacy Cardio',
        primaryPattern: 'cyclic_cardio',
        isCardio: true,
        allowedFormats: ['amrap'],
        prescriptions: [{ unit: 'secondi', min: 30, max: 30 }],
      });
      const resIncompat = composeIntervalSequence({
        functionalCandidates: [],
        cardioCandidates: [incompatibleCardio],
        seed: 'mono_bad_format',
        allowCardioOnly: true,
        options: { rounds: 2 },
      });
      expect(resIncompat.ok).toBe(false);
      if (resIncompat.ok) return;
      expect(resIncompat.code).toBe('candidate_incompatible');

      const emptyRxCardio = makeCandidate({
        variantId: 'empty_rx_cardio',
        name: 'Empty Rx Cardio',
        primaryPattern: 'cyclic_cardio',
        isCardio: true,
        prescriptions: [],
      });
      const resEmptyRx = composeIntervalSequence({
        functionalCandidates: [],
        cardioCandidates: [emptyRxCardio],
        seed: 'mono_empty_rx',
        allowCardioOnly: true,
        options: { rounds: 2 },
      });
      expect(resEmptyRx.ok).toBe(false);
      if (resEmptyRx.ok) return;
      expect(resEmptyRx.code).toBe('invalid_composer_input');
    });

    it('preserva il comportamento precedente su composizione funzionale + cardio e rifiuta allowCardioOnly non booleano', () => {
      const reg = composeIntervalSequence({
        functionalCandidates: [squatTimed],
        cardioCandidates: [bikeTimed],
        seed: 'mono_regression_mixed',
        options: { rounds: 2 },
      });
      expect(reg.ok).toBe(true);
      if (!reg.ok) return;
      expect(reg.intervalSequence.stations).toHaveLength(2);
      expect(reg.durationSummary.prescribedDurationSec).toBe(140);

      const badFlag = composeIntervalSequence({
        functionalCandidates: [],
        cardioCandidates: [bikeTimed],
        seed: 'mono_bad_optin_type',
        allowCardioOnly: 'yes' as unknown as boolean,
        options: { rounds: 2 },
      });
      expect(badFlag.ok).toBe(false);
      if (badFlag.ok) return;
      expect(badFlag.code).toBe('invalid_composer_input');
    });
  });
});
