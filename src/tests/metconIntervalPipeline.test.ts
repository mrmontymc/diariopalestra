import { afterEach, describe, expect, it, vi } from 'vitest';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { ALL_CROSSFIT_WODS, NAVY_SEAL_WORKOUTS } from '../data/navySealWorkouts';
import type { MetconIntervalSequenceSpec } from '../types/metconDomain';
import type { MetconIntervalOptions } from '../types/metconEngine';
import type { ExerciseVariant, MetconMovementItem } from '../types/workout';
import * as intervalEngine from '../utils/intervalEngine';
import {
  adaptMetconCandidatePools,
  toIntervalComposerCandidate
} from '../utils/metconCandidateAdapter';
import {
  METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS,
  buildCanonicalMetconValidationKey,
  createGlobalValidationBudget,
  createMetconValidationCache,
  generateRandomMetcon,
  getGlobalBudgetDiagnosticsFields,
  isIntervalGeneratedMetcon,
  isLegacyGeneratedMetcon,
  validateCandidateWithGlobalBudget,
  type AnyGeneratedMetcon,
  type GeneratorOptions,
  type IntervalGeneratedMetcon
} from '../utils/metconGenerator';
import * as metconScorer from '../utils/metconCompositionScorer';
import {
  composeIntervalSequence,
  type IntervalComposerCandidate,
  type IntervalComposerSuccess
} from '../utils/metconIntervalComposer';
import { createMetconInventoryFromPreset } from '../utils/metconInventory';
import { normalizeMetconGenerationRequest } from '../utils/metconProfiles';
import * as metconValidation from '../utils/metconValidation';
import { validateGeneratedMetcon, type MetconValidationContext } from '../utils/metconValidation';

const fullGym = createMetconInventoryFromPreset('full_gym');

function getVariant(id: string): ExerciseVariant {
  const found = INITIAL_EXERCISE_VARIANTS.find(v => v.id === id);
  if (!found) {
    throw new Error(`Variante non trovata nel catalogo: ${id}`);
  }
  return found;
}

function getTimedFunctionalFixtureVariant(): ExerciseVariant {
  const base = getVariant('air_squat');
  return {
    ...base,
    id: 'timed_functional_interval_fixture',
    name: 'Timed Functional Interval Fixture',
    defaultUnit: 'secondi',
    primaryPattern: 'core_stability',
    metconMetadata: {
      ...base.metconMetadata!,
      allowedFormats: undefined,
      prescriptions: [{ unit: 'secondi', min: 30, max: 30 }]
    }
  };
}

function getVariantWithFixtures(id: string): ExerciseVariant {
  if (id === 'timed_functional_interval_fixture') {
    return getTimedFunctionalFixtureVariant();
  }
  return getVariant(id);
}

function toComposerCandidateFromCatalog(id: string): IntervalComposerCandidate {
  const variant = getVariantWithFixtures(id);
  const pools = adaptMetconCandidatePools([variant], {
    allowConditional: variant.metconMetadata?.eligibility === 'conditional',
    format: 'interval'
  });
  const candidate = pools.allEligibleCandidates[0];
  if (!candidate) {
    throw new Error(`Variante non adattabile a MetconCandidate: ${id}`);
  }
  return toIntervalComposerCandidate(candidate);
}

function buildIntervalCandidateFromComposer(params: {
  functionalIds: readonly string[];
  cardioIds?: readonly string[];
  options: MetconIntervalOptions;
  seed?: string;
  preserveInputOrder?: boolean;
}): {
  composed: IntervalComposerSuccess;
  candidate: IntervalGeneratedMetcon;
  sourceVariants: ExerciseVariant[];
} {
  const functionalCandidates = params.functionalIds.map(toComposerCandidateFromCatalog);
  const cardioCandidates = (params.cardioIds ?? []).map(toComposerCandidateFromCatalog);
  const sourceVariants = [...params.functionalIds, ...(params.cardioIds ?? [])].map(
    getVariantWithFixtures
  );

  const composed = composeIntervalSequence({
    functionalCandidates,
    ...(cardioCandidates.length > 0 ? { cardioCandidates } : {}),
    seed: params.seed ?? 'r5-2-2-c-test',
    options: params.options,
    sourceVariants,
    preserveInputOrder: params.preserveInputOrder
  });
  if (!composed.ok) {
    throw new Error(`composeIntervalSequence fallito: ${composed.code} — ${composed.error}`);
  }

  const orderedStations = [...composed.intervalSequence.stations].sort(
    (a, b) => a.order - b.order
  );
  const allMovements = orderedStations.flatMap(s => [...s.movements]);
  const cardioIdSet = new Set(params.cardioIds ?? []);
  const cardioMovements = allMovements.filter(m => m.variantId && cardioIdSet.has(m.variantId));
  const functionalMovements = allMovements.filter(
    m => !m.variantId || !cardioIdSet.has(m.variantId)
  );

  const candidate: IntervalGeneratedMetcon = {
    id: `iv_cand_${params.seed ?? 'test'}`,
    title: 'Circuito INTERVAL Test',
    type: 'interval',
    durationMin:
      composed.durationSummary.durationEvaluability === 'evaluable' &&
      composed.durationSummary.prescribedDurationSec !== null
        ? composed.durationSummary.prescribedDurationSec / 60
        : null,
    timeCapSec: params.options.timeCapSec ?? null,
    targetRounds: composed.intervalSequence.rounds,
    cardioMovement: cardioMovements.length === 1 ? cardioMovements[0] : undefined,
    functionalMovements,
    allMovements,
    instructions: 'Circuito a stazioni INTERVAL',
    status: 'complete',
    intervalSequence: composed.intervalSequence,
    timingContract: composed.timingContract,
    intervalDurationSummary: composed.durationSummary,
    temporalFeasibility: composed.temporalFeasibility,
    stationOrderingApplied: composed.stationOrderingApplied,
    ...(composed.profileCoherenceDiagnostic
      ? { profileCoherenceDiagnostic: composed.profileCoherenceDiagnostic }
      : {})
  };

  return { composed, candidate, sourceVariants };
}

function makeValidationContext(
  sourceVariants: readonly ExerciseVariant[],
  composed: IntervalComposerSuccess,
  options: MetconIntervalOptions,
  overrides?: Partial<MetconValidationContext>
): MetconValidationContext {
  return {
    expectedFormat: 'interval',
    cardioPolicy: 'optional',
    hardFilterContext: {
      inventory: fullGym,
      format: 'interval',
      allowConditional: false
    },
    sourceVariants,
    intervalOptions: options,
    precomputedIntervalPlan: composed.executionPlan,
    ...overrides
  };
}

describe('M.4.3.4-R5.2.2-C — Interval Validation, Cache Key, Global Budget 64 & D2 Contract', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('C.1 — Dedicated type === "interval" branch in validateGeneratedMetcon()', () => {
    it('accetta circuito INTERVAL N=1 mono-cardio temporizzato con timeCapSec=null (D1-A, D2, D3)', () => {
      const airBike = getVariant('air_bike');
      const bikeMov: MetconMovementItem = {
        variantId: 'air_bike',
        name: airBike.name,
        repsOrDist: '30 sec',
        prescriptionUnit: 'secondi',
        durationSec: 30
      };
      const options: MetconIntervalOptions = {
        repeatMode: 'full_sequence',
        restMode: 'after_each_station',
        restAfterSec: 15,
        rounds: 3,
        includeFinalRest: false,
        prescriptionUnitMode: 'timed_only'
      };
      const seq: MetconIntervalSequenceSpec = {
        repeatMode: 'full_sequence',
        rounds: 3,
        restMode: 'after_each_station',
        includeFinalRest: false,
        stations: [
          {
            id: 'st_bike_mono',
            order: 0,
            completionTrigger: 'duration',
            workSec: 30,
            restAfterSec: 15,
            movements: [bikeMov]
          }
        ]
      };
      const planRes = intervalEngine.buildIntervalExecutionPlan(seq);
      expect(planRes.ok).toBe(true);
      if (!planRes.ok) return;

      const candidate: IntervalGeneratedMetcon = {
        id: 'iv_mono_cardio_1',
        title: 'Mono-Cardio INTERVAL',
        type: 'interval',
        durationMin: planRes.value.durationSummary.prescribedDurationSec! / 60,
        timeCapSec: null,
        targetRounds: 3,
        cardioMovement: bikeMov,
        functionalMovements: [],
        allMovements: [bikeMov],
        instructions: '30s lavoro / 15s recupero x 3 round',
        status: 'complete',
        intervalSequence: seq,
        intervalDurationSummary: planRes.value.durationSummary,
        timingContract: {
          durationEvaluability: planRes.value.durationSummary.durationEvaluability,
          prescribedDurationSec: planRes.value.durationSummary.prescribedDurationSec!,
          estimatedDurationSec: null
        },
        temporalFeasibility: {
          protocolType: 'interval',
          status: 'evaluable',
          prescribedDurationSec: planRes.value.durationSummary.prescribedDurationSec!,
          deterministicKnownDurationSec: planRes.value.durationSummary.deterministicKnownDurationSec,
          temporalViolations: [],
          missingData: [],
          hasHardViolations: false,
          isCertifiedFeasible: true,
          rationale: ['Mono-cardio N=1 D3 test']
        }
      };

      expect(candidate.functionalMovements).toEqual([]);
      expect(candidate.allMovements).toHaveLength(1);
      expect(candidate.cardioMovement?.variantId).toBe('air_bike');
      expect(candidate.durationMin).toBeGreaterThan(0);
      expect(candidate.timeCapSec).toBeNull();

      const ctx: MetconValidationContext = {
        expectedFormat: 'interval',
        cardioPolicy: 'required',
        hardFilterContext: { inventory: fullGym, format: 'interval', allowConditional: false },
        sourceVariants: [airBike],
        intervalOptions: options,
        precomputedIntervalPlan: planRes.value
      };
      const res = validateGeneratedMetcon(candidate, ctx);
      expect(res.ok).toBe(true);
      expect(res.errors).toEqual([]);
    });

    it('accetta sequenze multi-stazione evaluable, partially_evaluable (durationMin=null) e not_evaluable (durationMin=null)', () => {
      // 1) Evaluable (timed_only: air_bike + timed_functional_interval_fixture)
      const evalOptions: MetconIntervalOptions = {
        repeatMode: 'full_sequence',
        restMode: 'between_rounds',
        restBetweenRoundsSec: 30,
        rounds: 3,
        prescriptionUnitMode: 'timed_only'
      };
      const evalBuilt = buildIntervalCandidateFromComposer({
        functionalIds: ['timed_functional_interval_fixture'],
        cardioIds: ['air_bike'],
        options: evalOptions,
        seed: 'multi-eval'
      });
      expect(evalBuilt.composed.durationSummary.durationEvaluability).toBe('evaluable');
      expect(evalBuilt.candidate.durationMin).toBe(
        evalBuilt.composed.durationSummary.prescribedDurationSec! / 60
      );
      expect(
        validateGeneratedMetcon(
          evalBuilt.candidate,
          makeValidationContext(evalBuilt.sourceVariants, evalBuilt.composed, evalOptions)
        ).ok
      ).toBe(true);

      // 2) Partially evaluable (air_bike timed + air_squat reps + explicit timeCapSec: 600)
      const partialOptions: MetconIntervalOptions = {
        repeatMode: 'full_sequence',
        restMode: 'after_each_station',
        restAfterSec: 15,
        rounds: 3,
        prescriptionUnitMode: 'timed_if_available',
        timeCapSec: 600
      };
      const partialBuilt = buildIntervalCandidateFromComposer({
        functionalIds: ['air_squat'],
        cardioIds: ['air_bike'],
        options: partialOptions,
        seed: 'multi-partial'
      });
      expect(partialBuilt.composed.durationSummary.durationEvaluability).toBe('partially_evaluable');
      expect(partialBuilt.composed.durationSummary.deterministicKnownDurationSec).toBeGreaterThan(0);
      expect(partialBuilt.candidate.durationMin).toBeNull();
      expect(partialBuilt.candidate.timeCapSec).toBe(600);
      expect(
        validateGeneratedMetcon(
          partialBuilt.candidate,
          makeValidationContext(partialBuilt.sourceVariants, partialBuilt.composed, partialOptions)
        ).ok
      ).toBe(true);

      // 3) Not evaluable (prescription_only: air_squat + push_up)
      const nonEvalOptions: MetconIntervalOptions = {
        repeatMode: 'full_sequence',
        restMode: 'none',
        rounds: 4,
        prescriptionUnitMode: 'prescription_only'
      };
      const nonEvalBuilt = buildIntervalCandidateFromComposer({
        functionalIds: ['air_squat', 'push_up'],
        options: nonEvalOptions,
        seed: 'multi-noteval'
      });
      expect(nonEvalBuilt.composed.durationSummary.durationEvaluability).toBe('not_evaluable');
      expect(nonEvalBuilt.candidate.durationMin).toBeNull();
      expect(nonEvalBuilt.candidate.timeCapSec).toBeNull();
      expect(
        validateGeneratedMetcon(
          nonEvalBuilt.candidate,
          makeValidationContext(nonEvalBuilt.sourceVariants, nonEvalBuilt.composed, nonEvalOptions, {
            cardioPolicy: 'prohibited'
          })
        ).ok
      ).toBe(true);
    });

    it('supporta D4: cardio accettato in indice 0, intermedio (1) o finale (N-1) purché coerente con stations', () => {
      const options: MetconIntervalOptions = {
        repeatMode: 'full_sequence',
        restMode: 'none',
        rounds: 2,
        prescriptionUnitMode: 'timed_if_available'
      };
      const base = buildIntervalCandidateFromComposer({
        functionalIds: ['air_squat', 'push_up'],
        cardioIds: ['air_bike'],
        options,
        seed: 'd4-positions'
      });

      const cardioMov = base.candidate.cardioMovement!;
      const fnMovA = base.candidate.functionalMovements[0];
      const fnMovB = base.candidate.functionalMovements[1];
      const placements: Array<readonly MetconMovementItem[]> = [
        [cardioMov, fnMovA, fnMovB], // index 0
        [fnMovA, cardioMov, fnMovB], // middle index 1
        [fnMovA, fnMovB, cardioMov] // last index 2
      ];

      for (const orderedMovs of placements) {
        const seq: MetconIntervalSequenceSpec = {
          repeatMode: 'full_sequence',
          rounds: 2,
          restMode: 'none',
          includeFinalRest: false,
          stations: orderedMovs.map((mov, idx): import('../types/metconDomain').MetconStation =>
            mov.prescriptionUnit === 'secondi' && mov.durationSec
              ? {
                  id: `st_${idx}`,
                  order: idx,
                  completionTrigger: 'duration',
                  workSec: mov.durationSec,
                  movements: [mov]
                }
              : {
                  id: `st_${idx}`,
                  order: idx,
                  completionTrigger: 'prescription',
                  movements: [mov]
                }
          )
        };
        const plan = intervalEngine.buildIntervalExecutionPlan(seq);
        expect(plan.ok).toBe(true);
        if (!plan.ok) return;

        const candidate: IntervalGeneratedMetcon = {
          ...base.candidate,
          allMovements: [...orderedMovs],
          functionalMovements: [fnMovA, fnMovB],
          cardioMovement: cardioMov,
          intervalSequence: seq,
          intervalDurationSummary: plan.value.durationSummary,
          temporalFeasibility: {
            protocolType: 'interval',
            status: plan.value.durationSummary.durationEvaluability,
            prescribedDurationSec: plan.value.durationSummary.prescribedDurationSec,
            deterministicKnownDurationSec: plan.value.durationSummary.deterministicKnownDurationSec,
            temporalViolations: [],
            missingData: [],
            hasHardViolations: false,
            isCertifiedFeasible: false,
            rationale: ['D4 placement test']
          },
          timingContract: {
            durationEvaluability: plan.value.durationSummary.durationEvaluability,
            estimatedDurationSec: null,
            ...(plan.value.durationSummary.prescribedDurationSec !== null
              ? { prescribedDurationSec: plan.value.durationSummary.prescribedDurationSec }
              : {})
          }
        };

        const ctx: MetconValidationContext = {
          expectedFormat: 'interval',
          cardioPolicy: 'required',
          hardFilterContext: { inventory: fullGym, format: 'interval', allowConditional: false },
          sourceVariants: base.sourceVariants,
          intervalOptions: options,
          precomputedIntervalPlan: plan.value
        };

        const res = validateGeneratedMetcon(candidate, ctx);
        expect(res.ok).toBe(true);
      }

      // Misclassified cardio inside functionalMovements must fail
      const misclassified = validateGeneratedMetcon(
        {
          ...base.candidate,
          functionalMovements: [cardioMov, fnMovA, fnMovB],
          cardioMovement: undefined
        },
        makeValidationContext(base.sourceVariants, base.composed, options)
      );
      expect(misclassified.ok).toBe(false);
    });

    it('riusa context.precomputedIntervalPlan senza chiamare buildIntervalExecutionPlan() e rifiuta piani manomessi', () => {
      const options: MetconIntervalOptions = {
        repeatMode: 'full_sequence',
        restMode: 'after_each_station',
        restAfterSec: 15,
        rounds: 2,
        prescriptionUnitMode: 'timed_only'
      };
      const { composed, candidate, sourceVariants } = buildIntervalCandidateFromComposer({
        functionalIds: ['timed_functional_interval_fixture'],
        cardioIds: ['air_bike'],
        options,
        seed: 'reuse-plan'
      });

      const planSpy = vi.spyOn(intervalEngine, 'buildIntervalExecutionPlan');

      const withPrecomputed = validateGeneratedMetcon(
        candidate,
        makeValidationContext(sourceVariants, composed, options)
      );
      expect(withPrecomputed.ok).toBe(true);
      expect(planSpy).not.toHaveBeenCalled();

      // Without precomputed plan -> invokes buildIntervalExecutionPlan once
      const withoutPrecomputed = validateGeneratedMetcon(
        candidate,
        makeValidationContext(sourceVariants, composed, options, {
          precomputedIntervalPlan: undefined
        })
      );
      expect(withoutPrecomputed.ok).toBe(true);
      expect(planSpy).toHaveBeenCalledTimes(1);

      // Tampered precomputed plan (wrong step duration) -> rejected without trusting stale plan
      const tamperedPlan: intervalEngine.IntervalExecutionPlan = {
        ...composed.executionPlan,
        steps: composed.executionPlan.steps.map((s, idx) =>
          idx === 0 && s.kind === 'work' ? { ...s, durationSec: s.durationSec + 10 } : s
        )
      };
      const tamperedRes = validateGeneratedMetcon(
        candidate,
        makeValidationContext(sourceVariants, composed, options, {
          precomputedIntervalPlan: tamperedPlan
        })
      );
      expect(tamperedRes.ok).toBe(false);
      expect(tamperedRes.errors.some(e => e.includes('precomputedIntervalPlan'))).toBe(true);
    });

    it('rifiuta sentinelle 0, promozione di durata parziale/cap, invenzione di timeCapSec e campi EMOM spuri (D2)', () => {
      const partialOptions: MetconIntervalOptions = {
        repeatMode: 'full_sequence',
        restMode: 'none',
        rounds: 3,
        prescriptionUnitMode: 'timed_if_available'
      };
      const partialBuilt = buildIntervalCandidateFromComposer({
        functionalIds: ['air_squat'],
        cardioIds: ['air_bike'],
        options: partialOptions,
        seed: 'd2-rejects'
      });
      const baseCtx = makeValidationContext(
        partialBuilt.sourceVariants,
        partialBuilt.composed,
        partialOptions
      );

      // Sentinel durationMin: 0
      const zeroDuration = validateGeneratedMetcon(
        { ...partialBuilt.candidate, durationMin: 0 },
        baseCtx
      );
      expect(zeroDuration.ok).toBe(false);

      // Sentinel timeCapSec: 0
      const zeroCap = validateGeneratedMetcon(
        { ...partialBuilt.candidate, timeCapSec: 0 },
        baseCtx
      );
      expect(zeroCap.ok).toBe(false);

      // Partial duration promoted into durationMin
      const promotedPartial = validateGeneratedMetcon(
        {
          ...partialBuilt.candidate,
          durationMin: partialBuilt.composed.durationSummary.deterministicKnownDurationSec / 60
        },
        baseCtx
      );
      expect(promotedPartial.ok).toBe(false);

      // Invented timeCapSec when options.timeCapSec is undefined
      const inventedCap = validateGeneratedMetcon(
        { ...partialBuilt.candidate, timeCapSec: 600 },
        baseCtx
      );
      expect(inventedCap.ok).toBe(false);

      // targetDurationSec alias in intervalOptions
      const aliasRes = validateGeneratedMetcon(partialBuilt.candidate, {
        ...baseCtx,
        intervalOptions: {
          ...partialOptions,
          targetDurationSec: 300
        } as unknown as MetconIntervalOptions
      });
      expect(aliasRes.ok).toBe(false);

      // Stray EMOM fields on interval candidate
      const strayEmom = validateGeneratedMetcon(
        { ...partialBuilt.candidate, emomMode: 'alternating_station', emomIntervalSec: 60 },
        baseCtx
      );
      expect(strayEmom.ok).toBe(false);
    });

    it('rispetta D1-A hard filter (rifiuta varianti legacy-only e conditional non autorizzate) e unicità varianti', () => {
      const options: MetconIntervalOptions = {
        repeatMode: 'full_sequence',
        restMode: 'none',
        rounds: 3,
        prescriptionUnitMode: 'timed_if_available'
      };
      const base = buildIntervalCandidateFromComposer({
        functionalIds: ['air_squat'],
        cardioIds: ['air_bike'],
        options,
        seed: 'd1a-check'
      });

      // Inject legacy-only tapis_roulant (Gruppo B: allowedFormats excludes 'interval')
      const legacyTreadmillVariant = getVariant('tapis_roulant');
      const legacyTreadmillMov: MetconMovementItem = {
        variantId: 'tapis_roulant',
        name: legacyTreadmillVariant.name,
        repsOrDist: '30 sec',
        prescriptionUnit: 'secondi',
        durationSec: 30
      };
      const badSeq: MetconIntervalSequenceSpec = {
        ...base.composed.intervalSequence,
        stations: [
          {
            id: 'st_bad_treadmill',
            order: 0,
            completionTrigger: 'duration',
            workSec: 30,
            movements: [legacyTreadmillMov]
          },
          {
            ...base.composed.intervalSequence.stations[1],
            order: 1
          }
        ]
      };
      const badPlan = intervalEngine.buildIntervalExecutionPlan(badSeq);
      expect(badPlan.ok).toBe(true);
      if (!badPlan.ok) return;

      const injectedLegacyRow = validateGeneratedMetcon(
        {
          ...base.candidate,
          cardioMovement: legacyTreadmillMov,
          allMovements: [legacyTreadmillMov, ...base.candidate.functionalMovements],
          intervalSequence: badSeq,
          intervalDurationSummary: badPlan.value.durationSummary
        },
        {
          expectedFormat: 'interval',
          hardFilterContext: { inventory: fullGym, format: 'interval', allowConditional: false },
          sourceVariants: [legacyTreadmillVariant, getVariant('air_squat')],
          intervalOptions: options,
          precomputedIntervalPlan: badPlan.value
        }
      );
      expect(injectedLegacyRow.ok).toBe(false);
      expect(injectedLegacyRow.errors.some(e => e.includes('Hard Filter'))).toBe(true);

      // Inject conditional front_squat with allowConditional: false -> must fail
      const frontSquatVariant = getVariant('front_squat');
      const condMov: MetconMovementItem = {
        variantId: 'front_squat',
        name: frontSquatVariant.name,
        repsOrDist: '8 rip',
        prescriptionUnit: 'ripetizioni',
        repsNum: 8
      };
      const condSeq: MetconIntervalSequenceSpec = {
        ...base.composed.intervalSequence,
        stations: [
          base.composed.intervalSequence.stations[0],
          {
            id: 'st_cond',
            order: 1,
            completionTrigger: 'prescription',
            movements: [condMov]
          }
        ]
      };
      const condPlan = intervalEngine.buildIntervalExecutionPlan(condSeq);
      expect(condPlan.ok).toBe(true);
      if (!condPlan.ok) return;

      const condRejected = validateGeneratedMetcon(
        {
          ...base.candidate,
          functionalMovements: [condMov],
          allMovements: [base.candidate.cardioMovement!, condMov],
          intervalSequence: condSeq,
          intervalDurationSummary: condPlan.value.durationSummary
        },
        {
          expectedFormat: 'interval',
          hardFilterContext: { inventory: fullGym, format: 'interval', allowConditional: false },
          sourceVariants: [getVariant('air_bike'), frontSquatVariant],
          intervalOptions: options,
          precomputedIntervalPlan: condPlan.value
        }
      );
      expect(condRejected.ok).toBe(false);
      expect(condRejected.errors.some(e => e.includes('Hard Filter'))).toBe(true);

      // Duplicate variantId across two stations
      const dupSeq: MetconIntervalSequenceSpec = {
        ...base.composed.intervalSequence,
        stations: [
          { ...base.composed.intervalSequence.stations[1], order: 0 },
          { ...base.composed.intervalSequence.stations[1], id: 'st_dup', order: 1 }
        ]
      };
      const dupPlan = intervalEngine.buildIntervalExecutionPlan(dupSeq);
      expect(dupPlan.ok).toBe(true);
      if (dupPlan.ok) {
        const dupRes = validateGeneratedMetcon(
          {
            ...base.candidate,
            cardioMovement: undefined,
            functionalMovements: [base.candidate.functionalMovements[0], base.candidate.functionalMovements[0]],
            allMovements: [base.candidate.functionalMovements[0], base.candidate.functionalMovements[0]],
            intervalSequence: dupSeq,
            intervalDurationSummary: dupPlan.value.durationSummary
          },
          {
            expectedFormat: 'interval',
            hardFilterContext: { inventory: fullGym, format: 'interval', allowConditional: false },
            sourceVariants: [getVariant('air_squat')],
            intervalOptions: options,
            precomputedIntervalPlan: dupPlan.value
          }
        );
        expect(dupRes.ok).toBe(false);
        expect(dupRes.errors.some(e => e.includes('Movimento duplicato'))).toBe(true);
      }

      // RedundancyGroup collision
      const vA: ExerciseVariant = {
        ...getVariant('air_squat'),
        id: 'rg_var_a',
        metconMetadata: {
          ...getVariant('air_squat').metconMetadata!,
          redundancyGroup: 'squat_chain'
        }
      };
      const vB: ExerciseVariant = {
        ...getVariant('push_up'),
        id: 'rg_var_b',
        metconMetadata: {
          ...getVariant('push_up').metconMetadata!,
          redundancyGroup: 'squat_chain'
        }
      };
      const rgMovA: MetconMovementItem = {
        variantId: 'rg_var_a',
        name: vA.name,
        repsOrDist: '10 rip',
        prescriptionUnit: 'ripetizioni',
        repsNum: 10
      };
      const rgMovB: MetconMovementItem = {
        variantId: 'rg_var_b',
        name: vB.name,
        repsOrDist: '10 rip',
        prescriptionUnit: 'ripetizioni',
        repsNum: 10
      };
      const rgSeq: MetconIntervalSequenceSpec = {
        repeatMode: 'full_sequence',
        rounds: 3,
        restMode: 'none',
        includeFinalRest: false,
        stations: [
          { id: 'st_rga', order: 0, completionTrigger: 'prescription', movements: [rgMovA] },
          { id: 'st_rgb', order: 1, completionTrigger: 'prescription', movements: [rgMovB] }
        ]
      };
      const rgRes = validateGeneratedMetcon(
        {
          ...base.candidate,
          durationMin: null,
          timeCapSec: null,
          cardioMovement: undefined,
          functionalMovements: [rgMovA, rgMovB],
          allMovements: [rgMovA, rgMovB],
          intervalSequence: rgSeq
        },
        {
          expectedFormat: 'interval',
          hardFilterContext: { inventory: fullGym, format: 'interval', allowConditional: false },
          sourceVariants: [vA, vB],
          intervalOptions: { rounds: 3, prescriptionUnitMode: 'prescription_only' }
        }
      );
      expect(rgRes.ok).toBe(false);
      expect(rgRes.errors.some(e => e.includes('redundancyGroup'))).toBe(true);
    });

    it('rifiuta mismatch desiredDurationSec, prescriptionUnitMode incompatibile e intervalSequence su formati legacy', () => {
      const timedBuilt = buildIntervalCandidateFromComposer({
        functionalIds: ['timed_functional_interval_fixture'],
        cardioIds: ['air_bike'],
        options: {
          repeatMode: 'full_sequence',
          restMode: 'none',
          rounds: 2,
          prescriptionUnitMode: 'timed_only'
        },
        seed: 'mismatch-opts'
      });

      const badDesired = validateGeneratedMetcon(timedBuilt.candidate, {
        expectedFormat: 'interval',
        hardFilterContext: { inventory: fullGym, format: 'interval', allowConditional: false },
        sourceVariants: timedBuilt.sourceVariants,
        intervalOptions: {
          repeatMode: 'full_sequence',
          restMode: 'none',
          rounds: 2,
          prescriptionUnitMode: 'timed_only',
          desiredDurationSec: timedBuilt.composed.durationSummary.prescribedDurationSec! + 60
        },
        precomputedIntervalPlan: timedBuilt.composed.executionPlan
      });
      expect(badDesired.ok).toBe(false);
      expect(badDesired.errors.some(e => e.includes('desiredDurationSec'))).toBe(true);

      const badUnitMode = validateGeneratedMetcon(timedBuilt.candidate, {
        expectedFormat: 'interval',
        hardFilterContext: { inventory: fullGym, format: 'interval', allowConditional: false },
        sourceVariants: timedBuilt.sourceVariants,
        intervalOptions: {
          repeatMode: 'full_sequence',
          restMode: 'none',
          rounds: 2,
          prescriptionUnitMode: 'prescription_only'
        },
        precomputedIntervalPlan: timedBuilt.composed.executionPlan
      });
      expect(badUnitMode.ok).toBe(false);
      expect(badUnitMode.errors.some(e => e.includes('prescriptionUnitMode'))).toBe(true);

      const legacyAmrap = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym,
        preferredType: 'amrap',
        durationMin: 12,
        seed: 'stray-iv-on-legacy'
      });
      const strayOnLegacy = validateGeneratedMetcon(
        {
          ...legacyAmrap,
          intervalSequence: timedBuilt.composed.intervalSequence
        } as unknown as AnyGeneratedMetcon,
        {
          requestedDurationMin: 12,
          expectedFormat: 'amrap',
          sourceVariants: INITIAL_EXERCISE_VARIANTS,
          hardFilterContext: { inventory: fullGym, format: 'amrap' }
        }
      );
      expect(strayOnLegacy.ok).toBe(false);
      expect(strayOnLegacy.errors.some(e => e.includes('intervalSequence'))).toBe(true);
    });
  });

  describe('C.2 & C.4 — D2 AnyGeneratedMetcon discrimination & Single Global Budget 64', () => {
    it('discrimina LegacyGeneratedMetcon e IntervalGeneratedMetcon tramite type guard puri', () => {
      const legacy = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym,
        preferredType: 'amrap',
        durationMin: 12,
        seed: 'legacy-type-guard'
      });
      const intervalBuilt = buildIntervalCandidateFromComposer({
        functionalIds: ['air_squat'],
        cardioIds: ['air_bike'],
        options: { rounds: 3 },
        seed: 'iv-type-guard'
      });

      const items: AnyGeneratedMetcon[] = [legacy, intervalBuilt.candidate];
      expect(isLegacyGeneratedMetcon(items[0])).toBe(true);
      expect(isIntervalGeneratedMetcon(items[0])).toBe(false);
      expect(isIntervalGeneratedMetcon(items[1])).toBe(true);
      expect(isLegacyGeneratedMetcon(items[1])).toBe(false);
    });

    it('impone un unico budget globale da 64 tentativi condiviso su amrap/for_time/emom/interval senza reset né superamento', () => {
      expect(METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS).toBe(64);
      const budget = createGlobalValidationBudget();
      expect(budget.maxAttempts).toBe(64);
      expect(budget.used).toBe(0);
      expect(budget.exhausted).toBe(false);

      const cache = createMetconValidationCache({
        sourceVariants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym
      });

      const amrap = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym,
        preferredType: 'amrap',
        durationMin: 12,
        seed: 'budget-amrap'
      });
      const forTime = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym,
        preferredType: 'for_time',
        durationMin: 12,
        seed: 'budget-ft'
      });
      const emom = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym,
        preferredType: 'emom',
        emomMode: 'alternating_station',
        emomIntervalSec: 60,
        durationMin: 12,
        seed: 'budget-emom'
      });
      const ivOptions: MetconIntervalOptions = {
        repeatMode: 'full_sequence',
        restMode: 'none',
        rounds: 3,
        prescriptionUnitMode: 'timed_if_available'
      };
      const ivBuilt = buildIntervalCandidateFromComposer({
        functionalIds: ['air_squat'],
        cardioIds: ['air_bike'],
        options: ivOptions,
        seed: 'budget-iv'
      });

      // Consume 4 unique attempts across all 4 formats in the same shared budget
      const r1 = validateCandidateWithGlobalBudget({
        candidate: amrap,
        validationContext: {
          requestedDurationMin: 12,
          expectedFormat: 'amrap',
          sourceVariants: INITIAL_EXERCISE_VARIANTS,
          hardFilterContext: { inventory: fullGym, format: 'amrap' }
        },
        format: 'amrap',
        validationBudget: budget,
        validationCache: cache
      });
      const r2 = validateCandidateWithGlobalBudget({
        candidate: forTime,
        validationContext: {
          requestedDurationMin: 12,
          expectedFormat: 'for_time',
          sourceVariants: INITIAL_EXERCISE_VARIANTS,
          hardFilterContext: { inventory: fullGym, format: 'for_time' }
        },
        format: 'for_time',
        validationBudget: budget,
        validationCache: cache
      });
      const r3 = validateCandidateWithGlobalBudget({
        candidate: emom,
        validationContext: {
          requestedDurationMin: 12,
          expectedFormat: 'emom',
          expectedEmomMode: 'alternating_station',
          expectedEmomIntervalSec: 60,
          sourceVariants: INITIAL_EXERCISE_VARIANTS,
          hardFilterContext: { inventory: fullGym, format: 'emom' }
        },
        format: 'emom',
        validationBudget: budget,
        validationCache: cache
      });
      const r4 = validateCandidateWithGlobalBudget({
        candidate: ivBuilt.candidate,
        validationContext: makeValidationContext(
          ivBuilt.sourceVariants,
          ivBuilt.composed,
          ivOptions
        ),
        format: 'interval',
        validationBudget: budget,
        validationCache: cache
      });

      expect([r1.ok, r2.ok, r3.ok, r4.ok]).toEqual([true, true, true, true]);
      expect(budget.used).toBe(4);
      expect(budget.attemptsByFormat).toEqual({
        amrap: 1,
        for_time: 1,
        emom: 1,
        interval: 1
      });

      // Duplicate interval check hits cache and does NOT consume budget
      const dupIv = validateCandidateWithGlobalBudget({
        candidate: ivBuilt.candidate,
        validationContext: makeValidationContext(
          ivBuilt.sourceVariants,
          ivBuilt.composed,
          ivOptions
        ),
        format: 'interval',
        validationBudget: budget,
        validationCache: cache
      });
      expect(dupIv.ok).toBe(true);
      expect(dupIv.cacheHit).toBe(true);
      expect(dupIv.consumedValidationAttempt).toBe(false);
      expect(budget.used).toBe(4);

      // Consume remaining 60 attempts with distinct rounds values (100..159) -> total used = 64
      for (let i = 0; i < 60; i++) {
        const distinctSeq: MetconIntervalSequenceSpec = {
          ...ivBuilt.composed.intervalSequence,
          rounds: 100 + i
        };
        const res = validateCandidateWithGlobalBudget({
          candidate: {
            ...ivBuilt.candidate,
            targetRounds: 100 + i,
            intervalSequence: distinctSeq
          },
          validationContext: makeValidationContext(
            ivBuilt.sourceVariants,
            ivBuilt.composed,
            { ...ivOptions, rounds: 100 + i },
            { precomputedIntervalPlan: undefined }
          ),
          format: 'interval',
          validationBudget: budget,
          validationCache: cache
        });
        expect(res.consumedValidationAttempt).toBe(true);
      }

      expect(budget.used).toBe(64);
      expect(budget.exhausted).toBe(false);

      // 65th distinct validation hits pre-check WITHOUT calling validateGeneratedMetcon
      const validatorSpy = vi.spyOn(metconValidation, 'validateGeneratedMetcon');
      const blocked = validateCandidateWithGlobalBudget({
        candidate: {
          ...ivBuilt.candidate,
          targetRounds: 999,
          intervalSequence: { ...ivBuilt.composed.intervalSequence, rounds: 999 }
        },
        validationContext: makeValidationContext(
          ivBuilt.sourceVariants,
          ivBuilt.composed,
          { ...ivOptions, rounds: 999 },
          { precomputedIntervalPlan: undefined }
        ),
        format: 'interval',
        validationBudget: budget,
        validationCache: cache
      });

      expect(validatorSpy).not.toHaveBeenCalled();
      expect(blocked.ok).toBe(false);
      expect(blocked.budgetExhaustedBeforeValidation).toBe(true);
      expect(blocked.consumedValidationAttempt).toBe(false);
      expect(budget.used).toBe(64);
      expect(budget.exhausted).toBe(true);

      const diag = getGlobalBudgetDiagnosticsFields(budget, cache);
      expect(diag.validationAttempts).toBe(64);
      expect(diag.maxValidationAttempts).toBe(64);
      expect(diag.remainingValidationAttempts).toBe(0);
      expect(diag.validationBudgetExhausted).toBe(true);
      expect(diag.validationCacheHits).toBe(1);
    });
  });

  describe('R1 — Cache Lookup Before Budget Enforcement (Tests A–E)', () => {
    it('Test A: restituisce cache hit (anche per esito invalido) con budget globale a 64 senza validare né incrementare', () => {
      const budget = createGlobalValidationBudget();
      const cache = createMetconValidationCache({
        sourceVariants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym
      });

      const ivOptions: MetconIntervalOptions = {
        repeatMode: 'full_sequence',
        restMode: 'none',
        rounds: 3,
        prescriptionUnitMode: 'timed_if_available'
      };
      const built = buildIntervalCandidateFromComposer({
        functionalIds: ['air_squat'],
        cardioIds: ['air_bike'],
        options: ivOptions,
        seed: 'r1-test-a-valid'
      });
      const validCtx = makeValidationContext(
        built.sourceVariants,
        built.composed,
        ivOptions
      );

      // Candidate 1 (valid) -> 1st attempt, cached
      const initialValid = validateCandidateWithGlobalBudget({
        candidate: built.candidate,
        validationContext: validCtx,
        format: 'interval',
        validationBudget: budget,
        validationCache: cache
      });
      expect(initialValid.ok).toBe(true);
      expect(initialValid.cacheHit).toBe(false);
      expect(initialValid.consumedValidationAttempt).toBe(true);
      expect(cache.lookupCached(built.candidate, validCtx).cacheHit).toBe(true);

      // Candidate 2 (invalid sentinel durationMin: 0) -> 2nd attempt, cached invalid outcome
      const invalidCandidate: IntervalGeneratedMetcon = {
        ...built.candidate,
        durationMin: 0
      };
      const initialInvalid = validateCandidateWithGlobalBudget({
        candidate: invalidCandidate,
        validationContext: validCtx,
        format: 'interval',
        validationBudget: budget,
        validationCache: cache
      });
      expect(initialInvalid.ok).toBe(false);
      expect(initialInvalid.cacheHit).toBe(false);
      expect(initialInvalid.consumedValidationAttempt).toBe(true);
      expect(cache.lookupCached(invalidCandidate, validCtx).cacheHit).toBe(true);

      // Fill remaining 62 attempts cleanly up to 64
      for (let i = 0; i < 62; i++) {
        const distinctSeq: MetconIntervalSequenceSpec = {
          ...built.composed.intervalSequence,
          rounds: 200 + i
        };
        const stepRes = validateCandidateWithGlobalBudget({
          candidate: {
            ...built.candidate,
            targetRounds: 200 + i,
            intervalSequence: distinctSeq
          },
          validationContext: makeValidationContext(
            built.sourceVariants,
            built.composed,
            { ...ivOptions, rounds: 200 + i },
            { precomputedIntervalPlan: undefined }
          ),
          format: 'interval',
          validationBudget: budget,
          validationCache: cache
        });
        expect(stepRes.consumedValidationAttempt).toBe(true);
      }

      expect(budget.used).toBe(64);
      const statsAt64 = cache.getStats();
      expect(statsAt64.misses).toBe(64);
      expect(statsAt64.uniqueInputs).toBe(64);

      const validatorSpy = vi.spyOn(metconValidation, 'validateGeneratedMetcon');

      // Re-request previously cached VALID candidate at budget === 64
      const hitValidAt64 = validateCandidateWithGlobalBudget({
        candidate: built.candidate,
        validationContext: validCtx,
        format: 'interval',
        validationBudget: budget,
        validationCache: cache
      });
      expect(hitValidAt64.ok).toBe(true);
      expect(hitValidAt64.cacheHit).toBe(true);
      expect(hitValidAt64.consumedValidationAttempt).toBe(false);
      expect(hitValidAt64.budgetExhaustedBeforeValidation).toBe(false);

      // Trigger exhausted=true via an uncached miss, then confirm cached HIT still succeeds cleanly
      const missBlocked = validateCandidateWithGlobalBudget({
        candidate: {
          ...built.candidate,
          targetRounds: 888,
          intervalSequence: { ...built.composed.intervalSequence, rounds: 888 }
        },
        validationContext: makeValidationContext(
          built.sourceVariants,
          built.composed,
          { ...ivOptions, rounds: 888 },
          { precomputedIntervalPlan: undefined }
        ),
        format: 'interval',
        validationBudget: budget,
        validationCache: cache
      });
      expect(missBlocked.budgetExhaustedBeforeValidation).toBe(true);
      expect(budget.exhausted).toBe(true);

      // Re-request cached INVALID candidate even with budget.exhausted === true
      const hitInvalidAt64 = validateCandidateWithGlobalBudget({
        candidate: invalidCandidate,
        validationContext: validCtx,
        format: 'interval',
        validationBudget: budget,
        validationCache: cache
      });
      expect(hitInvalidAt64.ok).toBe(false);
      expect(hitInvalidAt64.errors.length).toBeGreaterThan(0);
      expect(hitInvalidAt64.cacheHit).toBe(true);
      expect(hitInvalidAt64.consumedValidationAttempt).toBe(false);
      expect(hitInvalidAt64.budgetExhaustedBeforeValidation).toBe(false);

      expect(validatorSpy).not.toHaveBeenCalled();
      expect(budget.used).toBe(64);
      expect(budget.attemptsByFormat.interval).toBe(64);
    });

    it('Test B: blocca cache miss con budget a 64 senza invocare validateGeneratedMetcon né creare entry in cache', () => {
      const budget = createGlobalValidationBudget();
      const cache = createMetconValidationCache({
        sourceVariants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym
      });
      const ivOptions: MetconIntervalOptions = {
        repeatMode: 'full_sequence',
        restMode: 'none',
        rounds: 3,
        prescriptionUnitMode: 'timed_if_available'
      };
      const built = buildIntervalCandidateFromComposer({
        functionalIds: ['air_squat'],
        cardioIds: ['air_bike'],
        options: ivOptions,
        seed: 'r1-test-b'
      });

      for (let i = 0; i < 64; i++) {
        validateCandidateWithGlobalBudget({
          candidate: {
            ...built.candidate,
            targetRounds: 300 + i,
            intervalSequence: { ...built.composed.intervalSequence, rounds: 300 + i }
          },
          validationContext: makeValidationContext(
            built.sourceVariants,
            built.composed,
            { ...ivOptions, rounds: 300 + i },
            { precomputedIntervalPlan: undefined }
          ),
          format: 'interval',
          validationBudget: budget,
          validationCache: cache
        });
      }

      expect(budget.used).toBe(64);
      const beforeMissStats = cache.getStats();

      const uncachedCandidate: IntervalGeneratedMetcon = {
        ...built.candidate,
        targetRounds: 777,
        intervalSequence: { ...built.composed.intervalSequence, rounds: 777 }
      };
      const uncachedCtx = makeValidationContext(
        built.sourceVariants,
        built.composed,
        { ...ivOptions, rounds: 777 },
        { precomputedIntervalPlan: undefined }
      );

      expect(cache.lookupCached(uncachedCandidate, uncachedCtx).cacheHit).toBe(false);

      const validatorSpy = vi.spyOn(metconValidation, 'validateGeneratedMetcon');
      const blocked = validateCandidateWithGlobalBudget({
        candidate: uncachedCandidate,
        validationContext: uncachedCtx,
        format: 'interval',
        validationBudget: budget,
        validationCache: cache
      });

      expect(blocked.ok).toBe(false);
      expect(blocked.cacheHit).toBe(false);
      expect(blocked.consumedValidationAttempt).toBe(false);
      expect(blocked.budgetExhaustedBeforeValidation).toBe(true);
      expect(blocked.errors[0]).toContain('Budget massimo di validazione');
      expect(budget.used).toBe(64);
      expect(budget.exhausted).toBe(true);
      expect(validatorSpy).not.toHaveBeenCalled();

      // No cache entry created and stats not polluted
      expect(cache.lookupCached(uncachedCandidate, uncachedCtx).cacheHit).toBe(false);
      expect(cache.getStats()).toEqual(beforeMissStats);
    });

    it('Test C: più cache hit successive non incrementano mai validationBudget.used', () => {
      const budget = createGlobalValidationBudget();
      const cache = createMetconValidationCache({
        sourceVariants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym
      });
      const amrap = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym,
        preferredType: 'amrap',
        durationMin: 12,
        seed: 'r1-test-c'
      });
      const ctx: MetconValidationContext = {
        requestedDurationMin: 12,
        expectedFormat: 'amrap',
        sourceVariants: INITIAL_EXERCISE_VARIANTS,
        hardFilterContext: { inventory: fullGym, format: 'amrap' }
      };

      const first = validateCandidateWithGlobalBudget({
        candidate: amrap,
        validationContext: ctx,
        format: 'amrap',
        validationBudget: budget,
        validationCache: cache
      });
      expect(first.consumedValidationAttempt).toBe(true);
      expect(budget.used).toBe(1);

      const validatorSpy = vi.spyOn(metconValidation, 'validateGeneratedMetcon');
      for (let i = 0; i < 5; i++) {
        const hit = validateCandidateWithGlobalBudget({
          candidate: amrap,
          validationContext: ctx,
          format: 'amrap',
          validationBudget: budget,
          validationCache: cache
        });
        expect(hit.ok).toBe(true);
        expect(hit.cacheHit).toBe(true);
        expect(hit.consumedValidationAttempt).toBe(false);
        expect(hit.budgetExhaustedBeforeValidation).toBe(false);
      }

      expect(validatorSpy).not.toHaveBeenCalled();
      expect(budget.used).toBe(1);
      expect(budget.attemptsByFormat).toEqual({ amrap: 1 });
      expect(cache.getStats().hits).toBe(5);
      expect(cache.getStats().misses).toBe(1);
    });

    it('Test D: cache miss con budget < 64 esegue esattamente una validazione e consuma un solo tentativo', () => {
      const budget = createGlobalValidationBudget();
      const cache = createMetconValidationCache({
        sourceVariants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym
      });
      const built = buildIntervalCandidateFromComposer({
        functionalIds: ['air_squat'],
        cardioIds: ['air_bike'],
        options: { rounds: 3 },
        seed: 'r1-test-d'
      });
      const ctx = makeValidationContext(built.sourceVariants, built.composed, { rounds: 3 });

      const validatorSpy = vi.spyOn(metconValidation, 'validateGeneratedMetcon');
      const res = validateCandidateWithGlobalBudget({
        candidate: built.candidate,
        validationContext: ctx,
        format: 'interval',
        validationBudget: budget,
        validationCache: cache
      });

      expect(validatorSpy).toHaveBeenCalledTimes(1);
      expect(res.ok).toBe(true);
      expect(res.cacheHit).toBe(false);
      expect(res.consumedValidationAttempt).toBe(true);
      expect(res.budgetExhaustedBeforeValidation).toBe(false);
      expect(budget.used).toBe(1);
      expect(budget.attemptsByFormat.interval).toBe(1);
      expect(cache.getStats().misses).toBe(1);
      expect(cache.getStats().uniqueInputs).toBe(1);
      expect(cache.lookupCached(built.candidate, ctx).cacheHit).toBe(true);
    });

    it('Test E: preserva chiavi v1| legacy, v2|interval|, isolamento contesti e riutilizzo/invalidazione precomputedIntervalPlan', () => {
      const budget = createGlobalValidationBudget();
      const cache = createMetconValidationCache({
        sourceVariants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym
      });

      const amrap = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym,
        preferredType: 'amrap',
        durationMin: 12,
        seed: 'r1-test-e-amrap'
      });
      const amrapCtx: MetconValidationContext = {
        requestedDurationMin: 12,
        expectedFormat: 'amrap',
        sourceVariants: INITIAL_EXERCISE_VARIANTS,
        hardFilterContext: { inventory: fullGym, format: 'amrap' }
      };
      const legacyKey = buildCanonicalMetconValidationKey(amrap, amrapCtx);
      expect(legacyKey).not.toBeNull();
      expect(legacyKey!.startsWith('v1|')).toBe(true);

      const ivOptions: MetconIntervalOptions = {
        repeatMode: 'full_sequence',
        restMode: 'none',
        rounds: 2,
        prescriptionUnitMode: 'timed_only'
      };
      const built = buildIntervalCandidateFromComposer({
        functionalIds: ['timed_functional_interval_fixture'],
        cardioIds: ['air_bike'],
        options: ivOptions,
        seed: 'r1-test-e-iv'
      });
      const ctxBase = makeValidationContext(
        built.sourceVariants,
        built.composed,
        ivOptions,
        { cardioPolicy: 'required' }
      );
      const ivKeyBase = buildCanonicalMetconValidationKey(built.candidate, ctxBase);
      expect(ivKeyBase).not.toBeNull();
      expect(ivKeyBase!.startsWith('v2|interval|')).toBe(true);

      // Context isolation: cardioPolicy change alters canonical key and prevents false cache hit
      const ctxProhibited = makeValidationContext(
        built.sourceVariants,
        built.composed,
        ivOptions,
        { cardioPolicy: 'prohibited' }
      );
      const ivKeyProhibited = buildCanonicalMetconValidationKey(built.candidate, ctxProhibited);
      expect(ivKeyProhibited).not.toBe(ivKeyBase);

      // Tampered precomputedIntervalPlan alters key and invalidates cached validity
      const tamperedPlan: intervalEngine.IntervalExecutionPlan = {
        ...built.composed.executionPlan,
        steps: built.composed.executionPlan.steps.map((s, idx) =>
          idx === 0 && s.kind === 'work' ? { ...s, durationSec: s.durationSec + 10 } : s
        )
      };
      const ctxTampered = makeValidationContext(
        built.sourceVariants,
        built.composed,
        ivOptions,
        { cardioPolicy: 'required', precomputedIntervalPlan: tamperedPlan }
      );
      expect(buildCanonicalMetconValidationKey(built.candidate, ctxTampered)).not.toBe(ivKeyBase);

      const planSpy = vi.spyOn(intervalEngine, 'buildIntervalExecutionPlan');

      const rBase = validateCandidateWithGlobalBudget({
        candidate: built.candidate,
        validationContext: ctxBase,
        format: 'interval',
        validationBudget: budget,
        validationCache: cache
      });
      expect(rBase.ok).toBe(true);
      expect(rBase.cacheHit).toBe(false);
      // Precomputed plan reused without recomputing buildIntervalExecutionPlan
      expect(planSpy).not.toHaveBeenCalled();

      const rProhibited = validateCandidateWithGlobalBudget({
        candidate: built.candidate,
        validationContext: ctxProhibited,
        format: 'interval',
        validationBudget: budget,
        validationCache: cache
      });
      expect(rProhibited.ok).toBe(false);
      expect(rProhibited.cacheHit).toBe(false);

      const rTampered = validateCandidateWithGlobalBudget({
        candidate: built.candidate,
        validationContext: ctxTampered,
        format: 'interval',
        validationBudget: budget,
        validationCache: cache
      });
      expect(rTampered.ok).toBe(false);
      expect(rTampered.cacheHit).toBe(false);

      // Original valid context hits cache directly
      const rBaseRepeat = validateCandidateWithGlobalBudget({
        candidate: built.candidate,
        validationContext: ctxBase,
        format: 'interval',
        validationBudget: budget,
        validationCache: cache
      });
      expect(rBaseRepeat.ok).toBe(true);
      expect(rBaseRepeat.cacheHit).toBe(true);
      expect(budget.used).toBe(3);
    });
  });

  describe('8. R5.2.2-D-R1 — Integrazione pipeline generateRandomMetcon() con preferredType="interval"', () => {
    function buildCatalogWithTimedFunctionalFixture(): ExerciseVariant[] {
      const timed = getTimedFunctionalFixtureVariant();
      return [...INITIAL_EXERCISE_VARIANTS, timed];
    }

    function buildTimedCardioFixture(): ExerciseVariant {
      const base = getVariant('farmer_walk');
      return {
        ...base,
        id: 'timed_cardio_interval_fixture',
        name: 'Timed Cardio Interval Fixture',
        category: 'cardio',
        primaryPattern: 'cyclic_cardio',
        defaultUnit: 'secondi',
        metconMetadata: {
          ...base.metconMetadata!,
          eligibility: 'eligible',
          eligibilityRestrictions: [],
          allowedFormats: undefined,
          prescriptions: [{ unit: 'secondi', min: 30, max: 30 }]
        }
      };
    }

    function buildStrictD1ALegacyOnlyVariant(): ExerciseVariant {
      const base = getVariant('air_squat');
      return {
        ...base,
        id: 'legacy_only_d1a_fixture',
        name: 'Legacy Only D1-A Fixture',
        metconMetadata: {
          ...base.metconMetadata!,
          eligibility: 'eligible',
          eligibilityRestrictions: ['specific_formats_only'],
          allowedFormats: ['amrap', 'for_time'],
          prescriptions: [{ unit: 'secondi', min: 30, max: 30 }]
        }
      };
    }

    function buildConditionalFixture(): ExerciseVariant {
      const base = getVariant('air_squat');
      return {
        ...base,
        id: 'conditional_interval_fixture',
        name: 'Conditional Interval Fixture',
        metconMetadata: {
          ...base.metconMetadata!,
          eligibility: 'conditional',
          eligibilityRestrictions: ['low_fatigue_context'],
          allowedFormats: undefined,
          prescriptions: [{ unit: 'secondi', min: 30, max: 30 }]
        }
      };
    }

    it('D-R1-01/02/03/14: INTERVAL generato solo esplicitamente; legacy, omitted e random non selezionano mai interval', () => {
      const explicitInterval = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'interval',
        seed: 'dr1-explicit-iv',
        inventory: fullGym,
        variants: INITIAL_EXERCISE_VARIANTS,
        functionalCount: 2,
        intervalOptions: { rounds: 2 }
      });
      expect(isIntervalGeneratedMetcon(explicitInterval)).toBe(true);
      expect(isLegacyGeneratedMetcon(explicitInterval)).toBe(false);
      expect(explicitInterval.status).toBe('complete');
      expect(explicitInterval.type).toBe('interval');
      expect(explicitInterval.intervalSequence?.stations.length).toBeGreaterThanOrEqual(2);
      expect(explicitInterval.generationMetadata?.rulesVersion).toBe('2.3.0');
      expect(explicitInterval.selectionDiagnostics?.validationAttempts).toBeLessThanOrEqual(
        METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS
      );
      expect((explicitInterval as { intervalState?: unknown }).intervalState).toBeUndefined();

      for (const fmt of ['amrap', 'for_time', 'emom'] as const) {
        const legacy = generateRandomMetcon({
          mode: 'standalone',
          preferredType: fmt,
          seed: `dr1-legacy-${fmt}`,
          inventory: fullGym,
          variants: INITIAL_EXERCISE_VARIANTS,
          durationMin: 12,
          functionalCount: 2
        });
        expect(isLegacyGeneratedMetcon(legacy)).toBe(true);
        expect(legacy.type).toBe(fmt);
        expect(legacy.status).toBe('complete');
      }

      for (let i = 0; i < 20; i++) {
        const omitted = generateRandomMetcon({
          mode: 'standalone',
          seed: `dr1-omitted-${i}`,
          inventory: fullGym,
          variants: INITIAL_EXERCISE_VARIANTS
        });
        const random = generateRandomMetcon({
          mode: 'standalone',
          preferredType: 'random',
          seed: `dr1-random-${i}`,
          inventory: fullGym,
          variants: INITIAL_EXERCISE_VARIANTS
        });
        expect(omitted.type).not.toBe('interval');
        expect(random.type).not.toBe('interval');
        expect(isLegacyGeneratedMetcon(omitted)).toBe(true);
        expect(isLegacyGeneratedMetcon(random)).toBe(true);
      }
    });

    it('D-R1-04/05/06/11: normalizzazione e validazione functionalCount 0/1/2/3 e doppio opt-in mono-cardio', () => {
      // normalizeMetconGenerationRequest: 0 e 1 ammessi solo per interval
      expect(
        normalizeMetconGenerationRequest({
          mode: 'standalone',
          preferredFormat: 'interval',
          functionalCount: 0
        }).ok
      ).toBe(true);
      expect(
        normalizeMetconGenerationRequest({
          mode: 'standalone',
          preferredFormat: 'interval',
          functionalCount: 1
        }).ok
      ).toBe(true);
      expect(
        normalizeMetconGenerationRequest({
          mode: 'standalone',
          preferredFormat: 'amrap',
          functionalCount: 0
        }).ok
      ).toBe(false);
      expect(
        normalizeMetconGenerationRequest({
          mode: 'standalone',
          preferredFormat: 'emom',
          functionalCount: 1
        }).ok
      ).toBe(false);
      expect(
        normalizeMetconGenerationRequest({
          mode: 'standalone',
          preferredFormat: 'random',
          functionalCount: 1
        }).ok
      ).toBe(false);

      // Generator: functionalCount 0 senza doppio opt-in rifiutato esplicitamente (zero fallback a 2/3)
      const missingBoth = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'interval',
        functionalCount: 0,
        seed: 'dr1-mono-missing-both',
        inventory: fullGym,
        variants: INITIAL_EXERCISE_VARIANTS,
        intervalOptions: { rounds: 2 }
      });
      expect(missingBoth.status).toBe('invalid_options');
      expect(missingBoth.durationMin).toBeNull();
      expect(missingBoth.timeCapSec).toBeNull();

      const onlyZero = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'interval',
        functionalCount: 0,
        allowZeroFunctionals: true,
        seed: 'dr1-mono-only-zero',
        inventory: fullGym,
        variants: INITIAL_EXERCISE_VARIANTS,
        intervalOptions: { rounds: 2 }
      });
      expect(onlyZero.status).toBe('invalid_options');

      const onlyCardio = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'interval',
        functionalCount: 0,
        allowCardioOnly: true,
        seed: 'dr1-mono-only-cardio',
        inventory: fullGym,
        variants: INITIAL_EXERCISE_VARIANTS,
        intervalOptions: { rounds: 2 }
      });
      expect(onlyCardio.status).toBe('invalid_options');

      // Opt-in mono-cardio rifiutati sui formati legacy
      const legacyOptIn = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'amrap',
        allowZeroFunctionals: true,
        allowCardioOnly: true,
        seed: 'dr1-legacy-optin',
        inventory: fullGym,
        variants: INITIAL_EXERCISE_VARIANTS
      });
      expect(legacyOptIn.status).toBe('invalid_options');

      // functionalCount: 1 su interval ammesso
      const oneFunc = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'interval',
        functionalCount: 1,
        cardioPolicy: 'prohibited',
        seed: 'dr1-one-func',
        inventory: fullGym,
        variants: [getTimedFunctionalFixtureVariant()],
        intervalOptions: { rounds: 3 }
      });
      expect(oneFunc.status).toBe('complete');
      expect(oneFunc.functionalMovements).toHaveLength(1);
      expect(oneFunc.cardioMovement).toBeUndefined();
      expect(oneFunc.intervalSequence?.stations).toHaveLength(1);
      expect(oneFunc.durationMin).toBe(1.5);

      // functionalCount: 2 e 3 su interval ammessi
      const twoFunc = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'interval',
        functionalCount: 2,
        cardioPolicy: 'prohibited',
        seed: 'dr1-two-func',
        inventory: fullGym,
        variants: INITIAL_EXERCISE_VARIANTS,
        intervalOptions: { rounds: 2 }
      });
      expect(twoFunc.status).toBe('complete');
      expect(twoFunc.functionalMovements).toHaveLength(2);

      const threeFunc = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'interval',
        functionalCount: 3,
        cardioPolicy: 'prohibited',
        seed: 'dr1-three-func',
        inventory: fullGym,
        variants: INITIAL_EXERCISE_VARIANTS,
        intervalOptions: { rounds: 2 }
      });
      expect(threeFunc.status).toBe('complete');
      expect(threeFunc.functionalMovements).toHaveLength(3);
    });

    it('D-R1-07/23: mono-cardio E2E attraverso generateRandomMetcon() preserva Pareto 5D e totalScore=null', () => {
      const scoreSpy = vi.spyOn(metconScorer, 'scoreComposition');
      const cardioOnlyCatalog = [buildTimedCardioFixture()];

      const mono = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'interval',
        functionalCount: 0,
        allowZeroFunctionals: true,
        allowCardioOnly: true,
        seed: 'dr1-mono-e2e',
        inventory: fullGym,
        variants: cardioOnlyCatalog,
        intervalOptions: {
          rounds: 3,
          restMode: 'after_each_station',
          restAfterSec: 15,
          includeFinalRest: false
        }
      });

      expect(mono.status).toBe('complete');
      expect(mono.type).toBe('interval');
      expect(mono.functionalMovements).toHaveLength(0);
      expect(mono.cardioMovement?.variantId).toBe('timed_cardio_interval_fixture');
      expect(mono.allMovements).toHaveLength(1);
      expect(mono.intervalSequence?.stations).toHaveLength(1);
      expect(mono.intervalDurationSummary?.durationEvaluability).toBe('evaluable');
      expect(mono.intervalDurationSummary?.prescribedDurationSec).toBe(120);
      expect(mono.durationMin).toBe(2);
      expect(mono.timeCapSec).toBeNull();
      expect(mono.isPersistableToRoutine).toBe(true);
      expect(mono.selectionDiagnostics?.validationAttempts).toBeLessThanOrEqual(
        METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS
      );
      expect(scoreSpy).toHaveBeenCalled();
      for (const ret of scoreSpy.mock.results) {
        if (ret.type === 'return') {
          expect(ret.value.totalScore).toBeNull();
        }
      }
    });

    it('D-R1-10: accetta cardio in qualsiasi posizione determinata da composeIntervalSequence (non vincolato a indice 0)', () => {
      const funcA = { ...getTimedFunctionalFixtureVariant(), id: 'aaa_func_interval', name: 'AAA Func' };
      const cardioZ = { ...buildTimedCardioFixture(), id: 'zzz_cardio_interval', name: 'ZZZ Cardio' };

      const res = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'interval',
        functionalCount: 1,
        cardioPolicy: 'required',
        seed: 'dr1-cardio-pos',
        inventory: fullGym,
        variants: [funcA, cardioZ],
        intervalOptions: { rounds: 2 }
      });
      expect(res.status).toBe('complete');
      expect(res.allMovements).toHaveLength(2);
      expect(res.allMovements[1].variantId).toBe('zzz_cardio_interval');
      expect(res.cardioMovement?.variantId).toBe('zzz_cardio_interval');
    });

    it('D-R1-12/13: applica D1-A (esclude allowedFormats legacy) ed esclude varianti conditional', () => {
      const legacyOnly = buildStrictD1ALegacyOnlyVariant();
      const conditionalVar = buildConditionalFixture();
      const validFunc = getTimedFunctionalFixtureVariant();

      const res = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'interval',
        functionalCount: 1,
        cardioPolicy: 'prohibited',
        allowConditional: false,
        seed: 'dr1-d1a-cond',
        inventory: fullGym,
        variants: [legacyOnly, conditionalVar, validFunc],
        intervalOptions: { rounds: 2 }
      });

      expect(res.status).toBe('complete');
      expect(res.allMovements.map(m => m.variantId)).toEqual(['timed_functional_interval_fixture']);

      // Solo conditional bloccata + legacyOnly -> insufficient_candidates senza bypass
      const blocked = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'interval',
        functionalCount: 1,
        cardioPolicy: 'prohibited',
        allowConditional: true,
        seed: 'dr1-only-blocked',
        inventory: fullGym,
        variants: [legacyOnly, conditionalVar],
        intervalOptions: { rounds: 2 }
      });
      expect(blocked.status).toBe('insufficient_candidates');
      expect(blocked.durationMin).toBeNull();
      expect(blocked.timeCapSec).toBeNull();
    });

    it('D-R1-16/17: contratto temporale D2 (nessuna durata totale inventata da parziale/non valutabile, zero sentinel 0, inventario assente senza sentinel 0)', () => {
      const mixedVariants = buildCatalogWithTimedFunctionalFixture();
      const partialOrNotEval = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'interval',
        functionalCount: 2,
        cardioPolicy: 'prohibited',
        seed: 'dr1-d2-not-eval',
        inventory: fullGym,
        variants: mixedVariants,
        intervalOptions: {
          rounds: 2,
          prescriptionUnitMode: 'prescription_only'
        }
      });
      expect(partialOrNotEval.status).toBe('complete');
      expect(partialOrNotEval.intervalDurationSummary?.durationEvaluability).toBe('not_evaluable');
      expect(partialOrNotEval.intervalDurationSummary?.prescribedDurationSec).toBeNull();
      expect(partialOrNotEval.durationMin).toBeNull();
      expect(partialOrNotEval.timeCapSec).toBeNull();
      expect(partialOrNotEval.isPersistableToRoutine).toBe(false);
      expect(partialOrNotEval.persistenceBlockReason).toBeTruthy();

      // Con timeCapSec esplicito resta distinto da durationMin (ancora null!) e NON è persistibile (MCP-3-C: nessuna promozione a durationSec)
      const withCapOnly = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'interval',
        functionalCount: 2,
        cardioPolicy: 'prohibited',
        seed: 'dr1-d2-cap-only',
        inventory: fullGym,
        variants: mixedVariants,
        intervalOptions: {
          rounds: 2,
          prescriptionUnitMode: 'prescription_only',
          timeCapSec: 600
        }
      });
      expect(withCapOnly.status).toBe('complete');
      expect(withCapOnly.durationMin).toBeNull();
      expect(withCapOnly.timeCapSec).toBe(600);
      expect(withCapOnly.isPersistableToRoutine).toBe(false);
      expect(withCapOnly.persistenceBlockReason).toMatch(
        /time cap esplicito.*600s.*durata prescritta deterministica/i
      );

      // Conflitto durationMin vs desiredDurationSec -> invalid_options senza fallback silenzioso
      const conflict = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'interval',
        durationMin: 10,
        seed: 'dr1-d2-conflict',
        inventory: fullGym,
        variants: INITIAL_EXERCISE_VARIANTS,
        intervalOptions: { desiredDurationSec: 300 }
      });
      expect(conflict.status).toBe('invalid_options');
      expect(conflict.durationMin).toBeNull();
      expect(conflict.timeCapSec).toBeNull();

      // Inventario non configurato su INTERVAL -> durationMin=null, timeCapSec=null (no sentinel 0)
      const unconfigured = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'interval',
        seed: 'dr1-unconfigured',
        variants: INITIAL_EXERCISE_VARIANTS,
        intervalOptions: { rounds: 2 }
      });
      expect(unconfigured.status).toBe('inventory_unspecified');
      expect(unconfigured.type).toBe('interval');
      expect(unconfigured.durationMin).toBeNull();
      expect(unconfigured.timeCapSec).toBeNull();
      expect(unconfigured.isPersistableToRoutine).toBe(false);
    });

    it('D-R1-21/24: determinismo da seed e tipizzazione pubblica AnyGeneratedMetcon coerente', () => {
      const opts: GeneratorOptions = {
        mode: 'standalone',
        preferredType: 'interval',
        functionalCount: 2,
        seed: 'dr1-determinism-seed',
        inventory: fullGym,
        variants: INITIAL_EXERCISE_VARIANTS,
        intervalOptions: { rounds: 3, restMode: 'after_sequence', restAfterSequenceSec: 30 }
      };

      const a: AnyGeneratedMetcon = generateRandomMetcon(opts);
      const b: AnyGeneratedMetcon = generateRandomMetcon(opts);
      expect(isIntervalGeneratedMetcon(a)).toBe(true);
      expect(isIntervalGeneratedMetcon(b)).toBe(true);
      if (!isIntervalGeneratedMetcon(a) || !isIntervalGeneratedMetcon(b)) return;

      expect(a.status).toBe('complete');
      expect(b.status).toBe('complete');
      expect(a.allMovements).toEqual(b.allMovements);
      expect(a.intervalSequence).toEqual(b.intervalSequence);
      expect(a.timingContract).toEqual(b.timingContract);
      expect(a.intervalDurationSummary).toEqual(b.intervalDurationSummary);
      expect(a.stationOrderingApplied).toBe(b.stationOrderingApplied);
      expect(a.selectionDiagnostics?.validationAttempts).toBeLessThanOrEqual(
        METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS
      );
    });

    it('D-R1-18/19/20: integrazione pipeline rispetta budget globale unico 64 e non crea budget paralleli', () => {
      const res = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'interval',
        functionalCount: 2,
        seed: 'dr1-budget-check',
        inventory: fullGym,
        variants: INITIAL_EXERCISE_VARIANTS,
        intervalOptions: { rounds: 2 }
      });
      expect(res.status).toBe('complete');
      expect(res.selectionDiagnostics?.maxValidationAttempts).toBe(
        METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS
      );
      expect(res.selectionDiagnostics?.validationAttempts).toBeLessThanOrEqual(
        METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS
      );
      expect(res.selectionDiagnostics?.attemptedFormats).toEqual(['interval']);
    });
  });

  describe('9. R5.2.2-D-R1-R2 — Enforcement D1-A esclusione conditional nel percorso INTERVAL', () => {
    const fullGym = createMetconInventoryFromPreset('full_gym');

    function buildUnrestrictedFixture(params: {
      baseId: string;
      id: string;
      name: string;
      eligibility: 'eligible' | 'conditional';
    }): ExerciseVariant {
      const base = getVariant(params.baseId);
      return {
        ...base,
        id: params.id,
        name: params.name,
        metconMetadata: {
          ...base.metconMetadata!,
          eligibility: params.eligibility,
          eligibilityRestrictions: [],
          allowedFormats: undefined,
          prescriptions: [
            { unit: 'secondi', min: 30, max: 30 },
            { unit: 'ripetizioni', min: 10, max: 10 }
          ]
        }
      };
    }

    it('Test 1 — Conditional con allowConditional omesso resta esclusa in INTERVAL', () => {
      const conditionalOnly = buildUnrestrictedFixture({
        baseId: 'air_squat',
        id: 'd1a_r2_conditional_squat',
        name: 'D1A R2 Conditional Squat',
        eligibility: 'conditional'
      });

      const res = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'interval',
        functionalCount: 1,
        cardioPolicy: 'prohibited',
        seed: 'd1a-r2-omitted',
        inventory: fullGym,
        variants: [conditionalOnly],
        intervalOptions: { rounds: 2 }
      });

      expect(res.status).toBe('insufficient_candidates');
      expect(res.type).toBe('interval');
      expect(res.durationMin).toBeNull();
      expect(res.timeCapSec).toBeNull();
      expect(res.hardFilterReport?.admittedCount).toBe(0);
      expect(res.fallbackDiagnostics?.appliedLevel).toBe('none');
      expect(res.fallbackDiagnostics?.conditionalAdmittedByFallback).toBe(false);
      expect(res.fallbackDiagnostics?.attemptedLevels).not.toContain(
        'level_2_conditional_admission'
      );
      expect(res.fallbackDiagnostics?.skippedLevels).toContain(
        'level_2_conditional_admission'
      );
    });

    it('Test 2 — Conditional con allowConditional=false resta esclusa in INTERVAL', () => {
      const conditionalOnly = buildUnrestrictedFixture({
        baseId: 'air_squat',
        id: 'd1a_r2_conditional_squat',
        name: 'D1A R2 Conditional Squat',
        eligibility: 'conditional'
      });

      const res = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'interval',
        functionalCount: 1,
        cardioPolicy: 'prohibited',
        allowConditional: false,
        seed: 'd1a-r2-false',
        inventory: fullGym,
        variants: [conditionalOnly],
        intervalOptions: { rounds: 2 }
      });

      expect(res.status).toBe('insufficient_candidates');
      expect(res.type).toBe('interval');
      expect(res.durationMin).toBeNull();
      expect(res.timeCapSec).toBeNull();
      expect(res.hardFilterReport?.admittedCount).toBe(0);
      expect(res.fallbackDiagnostics?.appliedLevel).toBe('none');
      expect(res.fallbackDiagnostics?.conditionalAdmittedByFallback).toBe(false);
    });

    it('Test 3 — Conditional con allowConditional=true resta esclusa in INTERVAL (nessun bypass D1-A)', () => {
      const conditionalOnly = buildUnrestrictedFixture({
        baseId: 'air_squat',
        id: 'd1a_r2_conditional_squat',
        name: 'D1A R2 Conditional Squat',
        eligibility: 'conditional'
      });
      const eligibleControl = buildUnrestrictedFixture({
        baseId: 'push_up',
        id: 'd1a_r2_eligible_pushup',
        name: 'D1A R2 Eligible Push Up',
        eligibility: 'eligible'
      });

      const onlyConditional = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'interval',
        functionalCount: 1,
        cardioPolicy: 'prohibited',
        allowConditional: true,
        seed: 'd1a-r2-true-only-cond',
        inventory: fullGym,
        variants: [conditionalOnly],
        intervalOptions: { rounds: 2 }
      });

      expect(onlyConditional.status).toBe('insufficient_candidates');
      expect(onlyConditional.type).toBe('interval');
      expect(onlyConditional.durationMin).toBeNull();
      expect(onlyConditional.timeCapSec).toBeNull();
      expect(onlyConditional.hardFilterReport?.admittedCount).toBe(0);
      expect(onlyConditional.fallbackDiagnostics?.appliedLevel).toBe('none');
      expect(onlyConditional.fallbackDiagnostics?.conditionalAdmittedByFallback).toBe(false);

      // Anche affiancando una variante eligible con functionalCount=2, la conditional resta esclusa
      const mixedInsufficient = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'interval',
        functionalCount: 2,
        cardioPolicy: 'prohibited',
        allowConditional: true,
        seed: 'd1a-r2-true-mixed',
        inventory: fullGym,
        variants: [eligibleControl, conditionalOnly],
        intervalOptions: { rounds: 2 }
      });

      expect(mixedInsufficient.status).toBe('insufficient_candidates');
      expect(mixedInsufficient.hardFilterReport?.admittedCount).toBe(1);
      expect(mixedInsufficient.fallbackDiagnostics?.conditionalAdmittedByFallback).toBe(false);

      // Anche nel ramo inventory_unspecified con allowConditional=true, la report hard filter rispetta D1-A
      const unconfigured = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'interval',
        allowConditional: true,
        seed: 'd1a-r2-true-no-inv',
        variants: [conditionalOnly],
        intervalOptions: { rounds: 2 }
      });

      expect(unconfigured.status).toBe('inventory_unspecified');
      expect(unconfigured.type).toBe('interval');
      expect(unconfigured.hardFilterReport?.admittedCount).toBe(0);
    });

    it('Test 4 — Nessun fallback level_2_conditional_admission applicato su INTERVAL', () => {
      const condA = buildUnrestrictedFixture({
        baseId: 'air_squat',
        id: 'd1a_r2_cond_a',
        name: 'D1A R2 Cond A',
        eligibility: 'conditional'
      });
      const condB = buildUnrestrictedFixture({
        baseId: 'push_up',
        id: 'd1a_r2_cond_b',
        name: 'D1A R2 Cond B',
        eligibility: 'conditional'
      });

      // functionalCount omesso: permette tentativo L1 (3 -> 2) ma MAI escalation L2 conditional
      const res = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'interval',
        cardioPolicy: 'prohibited',
        seed: 'd1a-r2-no-l2-fallback',
        inventory: fullGym,
        variants: [condA, condB],
        intervalOptions: { rounds: 2 }
      });

      expect(res.status).toBe('insufficient_candidates');
      expect(res.fallbackDiagnostics?.appliedLevel).toBe('none');
      expect(res.fallbackDiagnostics?.conditionalAdmittedByFallback).toBe(false);
      expect(res.fallbackDiagnostics?.attemptedLevels).not.toContain(
        'level_2_conditional_admission'
      );
      expect(res.fallbackDiagnostics?.skippedLevels).toContain(
        'level_2_conditional_admission'
      );
      expect(res.fallbackDiagnostics?.records).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            level: 'level_2_conditional_admission',
            status: 'skipped',
            reason: 'd1a_interval_excludes_conditional'
          })
        ])
      );
    });

    it('Test 5 — Variante eligible di controllo equivalente viene ammessa in INTERVAL', () => {
      const eligibleControl = buildUnrestrictedFixture({
        baseId: 'air_squat',
        id: 'd1a_r2_eligible_control',
        name: 'D1A R2 Eligible Control',
        eligibility: 'eligible'
      });

      const res = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'interval',
        functionalCount: 1,
        cardioPolicy: 'prohibited',
        allowConditional: false,
        seed: 'd1a-r2-eligible-control',
        inventory: fullGym,
        variants: [eligibleControl],
        intervalOptions: { rounds: 2 }
      });

      expect(res.status).toBe('complete');
      expect(res.type).toBe('interval');
      expect(res.allMovements.map(m => m.variantId)).toEqual(['d1a_r2_eligible_control']);
      expect(res.fallbackDiagnostics?.conditionalAdmittedByFallback).toBe(false);
    });

    it('Test 6 — Regressione legacy: allowConditional conserva il comportamento precedente su AMRAP', () => {
      const condA = buildUnrestrictedFixture({
        baseId: 'air_squat',
        id: 'd1a_r2_legacy_cond_a',
        name: 'D1A R2 Legacy Cond A',
        eligibility: 'conditional'
      });
      const condB = buildUnrestrictedFixture({
        baseId: 'push_up',
        id: 'd1a_r2_legacy_cond_b',
        name: 'D1A R2 Legacy Cond B',
        eligibility: 'conditional'
      });

      const denied = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'amrap',
        functionalCount: 2,
        cardioPolicy: 'prohibited',
        allowConditional: false,
        seed: 'd1a-r2-legacy-false',
        inventory: fullGym,
        variants: [condA, condB]
      });
      expect(denied.status).toBe('insufficient_candidates');
      expect(denied.hardFilterReport?.admittedCount).toBe(0);

      const allowed = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'amrap',
        functionalCount: 2,
        cardioPolicy: 'prohibited',
        allowConditional: true,
        seed: 'd1a-r2-legacy-true',
        inventory: fullGym,
        variants: [condA, condB]
      });
      expect(allowed.status).toBe('complete');
      expect(allowed.type).toBe('amrap');
      expect(allowed.fallbackDiagnostics?.conditionalAdmittedByFallback).toBe(false);

      const escalated = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'amrap',
        functionalCount: 2,
        cardioPolicy: 'prohibited',
        seed: 'd1a-r2-legacy-l2',
        inventory: fullGym,
        variants: [condA, condB]
      });
      expect(escalated.status).toBe('complete');
      expect(escalated.type).toBe('amrap');
      expect(escalated.fallbackDiagnostics?.appliedLevel).toBe(
        'level_2_conditional_admission'
      );
      expect(escalated.fallbackDiagnostics?.conditionalAdmittedByFallback).toBe(true);
    });
  });
});

describe('METCON-CATALOG-1B — §5.6 Generatore e Composer INTERVAL con le 6 nuove varianti Gruppo A', () => {
  const GROUP_A_IDS = [
    'vogatore_metcon',
    'skierg',
    'tapis_salita_camminata',
    'curved_treadmill',
    'dball_carry',
    'farmer_walk'
  ] as const;

  const FORBIDDEN_IDS = new Set([
    'air_runner',
    'tapis_roulant',
    'corsa_libera',
    'farmer_walk_suitcase',
    'farmer_walk_rack',
    'thruster_bilanciere',
    'devil_press',
    'man_makers_db',
    'thruster_kettlebell',
    'kettlebell_clean_jerk',
    'sandbag_clean',
    ...INITIAL_EXERCISE_VARIANTS.filter(v => v.metconMetadata?.eligibility === 'conditional').map(v => v.id)
  ]);

  it('generateRandomMetcon(preferredType: "interval") su catalogo completo seleziona anche le nuove varianti Gruppo A, rispetta determinismo, limiti, D2 e zero kg prescritti', () => {
    const selectedGroupAIds = new Set<string>();

    for (let i = 1; i <= 10; i++) {
      const seed = `cat1b-gen-full-${i}`;
      const resA = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'interval',
        cardioPolicy: 'optional',
        seed,
        inventory: fullGym,
        variants: INITIAL_EXERCISE_VARIANTS,
        intervalOptions: {
          rounds: 3,
          repeatMode: 'full_sequence',
          restMode: 'after_sequence',
          restAfterSequenceSec: 15,
          prescriptionUnitMode: 'timed_if_available'
        }
      });
      expect(resA.status).toBe('complete');
      if (resA.status !== 'complete' || !isIntervalGeneratedMetcon(resA)) continue;

      if (i <= 3) {
        const resB = generateRandomMetcon({
          mode: 'standalone',
          preferredType: 'interval',
          cardioPolicy: 'optional',
          seed,
          inventory: fullGym,
          variants: INITIAL_EXERCISE_VARIANTS,
          intervalOptions: {
            rounds: 3,
            repeatMode: 'full_sequence',
            restMode: 'after_sequence',
            restAfterSequenceSec: 15,
            prescriptionUnitMode: 'timed_if_available'
          }
        });
        expect(resB.status).toBe('complete');
        if (resB.status === 'complete' && isIntervalGeneratedMetcon(resB)) {
          expect({ ...resA, id: 'deterministic' }).toEqual({ ...resB, id: 'deterministic' });
        }
      }

      expect(resA.allMovements.length).toBeLessThanOrEqual(6);
      if (resA.durationMin !== null) {
        expect(resA.durationMin).toBeLessThanOrEqual(35);
      }
      if (resA.intervalDurationSummary?.durationEvaluability === 'evaluable') {
        expect(resA.isPersistableToRoutine).toBe(true);
      }

      for (const mov of resA.allMovements) {
        expect(mov.weightKg).toBeUndefined();
        if (mov.variantId) {
          expect(FORBIDDEN_IDS.has(mov.variantId)).toBe(false);
          if ((GROUP_A_IDS as readonly string[]).includes(mov.variantId)) {
            selectedGroupAIds.add(mov.variantId);
          }
        }
      }
    }

    // Almeno due varianti del Gruppo A vengono effettivamente selezionate nel pool completo
    expect(selectedGroupAIds.size).toBeGreaterThanOrEqual(2);

    // Verifica generazione timed_only valutabile & persistibile D2 sulle 6 varianti Gruppo A
    const groupAVariants = GROUP_A_IDS.map(id => getVariant(id));
    const timedGen = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'interval',
      functionalCount: 2,
      cardioPolicy: 'required',
      seed: 'cat1b-timed-group-a-d2',
      inventory: fullGym,
      variants: groupAVariants,
      intervalOptions: {
        rounds: 3,
        repeatMode: 'full_sequence',
        restMode: 'after_sequence',
        restAfterSequenceSec: 15,
        prescriptionUnitMode: 'timed_only'
      }
    });
    expect(timedGen.status).toBe('complete');
    if (timedGen.status === 'complete' && isIntervalGeneratedMetcon(timedGen)) {
      expect(timedGen.intervalDurationSummary?.durationEvaluability).toBe('evaluable');
      expect(timedGen.isPersistableToRoutine).toBe(true);
      expect(timedGen.durationMin ?? 0).toBeLessThanOrEqual(35);
      expect(timedGen.allMovements.length).toBeLessThanOrEqual(6);
      for (const mov of timedGen.allMovements) {
        expect(mov.weightKg).toBeUndefined();
      }
    }

    // Verifica benchmark WODs intatti
    for (const wod of [...NAVY_SEAL_WORKOUTS, ...ALL_CROSSFIT_WODS]) {
      expect(wod.type).not.toBe('interval');
    }
  });

  it('metconIntervalComposer accetta direttamente gli IntervalComposerCandidate adattati delle 6 varianti Gruppo A senza bypass', () => {
    const pools = adaptMetconCandidatePools(INITIAL_EXERCISE_VARIANTS, {
      format: 'interval'
    });

    const carries = ['dball_carry', 'farmer_walk'].map(id => {
      const c = pools.functionalCandidates.find(cand => cand.variantId === id)!;
      expect(c).toBeDefined();
      return toIntervalComposerCandidate(c);
    });
    const cardios = ['vogatore_metcon', 'skierg', 'tapis_salita_camminata', 'curved_treadmill'].map(id => {
      const c = pools.cardioCandidates.find(cand => cand.variantId === id)!;
      expect(c).toBeDefined();
      return toIntervalComposerCandidate(c);
    });

    const composed = composeIntervalSequence({
      functionalCandidates: carries,
      cardioCandidates: cardios,
      seed: 'cat1b-composer-direct',
      options: {
        rounds: 3,
        repeatMode: 'full_sequence',
        restMode: 'after_sequence',
        restAfterSequenceSec: 15,
        prescriptionUnitMode: 'timed_only'
      },
      sourceVariants: INITIAL_EXERCISE_VARIANTS
    });

    expect(composed.ok).toBe(true);
    if (!composed.ok) return;
    expect(composed.durationSummary.durationEvaluability).toBe('evaluable');
    expect(composed.intervalSequence.stations.length).toBeGreaterThanOrEqual(2);
    for (const st of composed.intervalSequence.stations) {
      for (const mov of st.movements) {
        expect(mov.weightKg).toBeUndefined();
      }
    }
  });
});

