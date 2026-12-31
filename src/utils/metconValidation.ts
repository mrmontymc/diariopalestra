import {
  ExerciseVariant,
  MetconEmomMode,
  MetconMovementItem,
  MetconMovementLaterality,
  MetconPrescriptionUnit
} from '../types/workout';
import type {
  MetconDurationEvaluability,
  MetconIntervalDurationSummary,
  MetconIntervalSequenceSpec,
  MetconStation
} from '../types/metconDomain';
import type {
  MetconIntervalOptions,
  MetconIntervalPrescriptionUnitMode,
  MetconMovementCountValue
} from '../types/metconEngine';
import {
  buildIntervalExecutionPlan,
  type IntervalExecutionPlan,
  type IntervalRestReason
} from './intervalEngine';
import {
  isPrescriptionParityValid,
  normalizeRedundancyGroup,
  requiresEvenRepCount
} from './metconCatalog';
import {
  resolveEffectiveIncludeFinalRest,
  validateIntervalSequence,
  validateTimingContract
} from './metconDomainContracts';
import {
  evaluateCandidateHardConstraints,
  type MetconHardFilterContext
} from './metconHardFilter';
import { METCON_MAX_TOTAL_MOVEMENTS } from './metconProfiles';
import {
  evaluateEmomTemporalFeasibility,
  parsePrescribedSecondsValue,
  tryComputeEmomTiming,
  VALID_METCON_EMOM_MODES
} from './metconTiming';
import { requiresDurationEqualsTimeCap } from './metconDurationPolicy';
import type {
  AnyGeneratedMetcon,
  IntervalGeneratedMetcon,
  MetconCardioPolicy,
  MetconRuntimeValidationFormat
} from './metconGenerator';

export interface MetconValidationContext {
  requestedDurationMin?: number;
  expectedFormat?: MetconRuntimeValidationFormat;
  expectedEmomMode?: MetconEmomMode;
  expectedEmomIntervalSec?: number;
  cardioPolicy?: MetconCardioPolicy;
  expectedFunctionalCount?: MetconMovementCountValue;
  expectedCardioCount?: MetconMovementCountValue;
  requireCanonicalCardioMovements?: boolean;
  hardFilterContext: MetconHardFilterContext;
  sourceVariants: readonly ExerciseVariant[];
  intervalOptions?: MetconIntervalOptions;
  precomputedIntervalPlan?: IntervalExecutionPlan;
}

export interface MetconValidationResult {
  ok: boolean;
  errors: string[];
}

const FLOAT_EPSILON = 1e-6;

const VALID_UNITS: ReadonlySet<MetconPrescriptionUnit> = new Set([
  'ripetizioni',
  'calorie',
  'metri',
  'secondi'
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPositiveFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1;
}

function movementsMatchForValidation(
  a: MetconMovementItem | undefined,
  b: MetconMovementItem | undefined
): boolean {
  if (!a || !b) return false;
  return (
    a.variantId === b.variantId &&
    a.name === b.name &&
    a.repsOrDist === b.repsOrDist &&
    a.prescriptionUnit === b.prescriptionUnit &&
    a.repsNum === b.repsNum &&
    a.caloriesKcal === b.caloriesKcal &&
    a.distanceMeters === b.distanceMeters &&
    a.durationSec === b.durationSec
  );
}

function validateMovementItem(
  mov: MetconMovementItem,
  index: number,
  errors: string[],
  laterality?: MetconMovementLaterality
): void {
  const label = `Movimento[${index}]`;
  if (!mov || typeof mov !== 'object') {
    errors.push(`${label}: oggetto movimento non valido.`);
    return;
  }
  if (typeof mov.variantId !== 'string' || mov.variantId.trim().length === 0) {
    errors.push(`${label}: variantId mancante o non valido.`);
  }
  if (typeof mov.name !== 'string' || mov.name.trim().length === 0) {
    errors.push(`${label}: name mancante o non valido.`);
  }
  if (typeof mov.repsOrDist !== 'string' || mov.repsOrDist.trim().length === 0) {
    errors.push(`${label}: repsOrDist mancante o vuoto.`);
  }
  if (!mov.prescriptionUnit || !VALID_UNITS.has(mov.prescriptionUnit)) {
    errors.push(`${label}: prescriptionUnit mancante o non valido (${String(mov.prescriptionUnit)}).`);
    return;
  }

  switch (mov.prescriptionUnit) {
    case 'ripetizioni':
      if (typeof mov.repsNum !== 'number' || !Number.isFinite(mov.repsNum) || mov.repsNum <= 0) {
        errors.push(`${label}: repsNum non valido per unità 'ripetizioni'.`);
      } else if (!Number.isInteger(mov.repsNum)) {
        errors.push(`${label}: repsNum (${mov.repsNum}) deve essere un intero per unità 'ripetizioni'.`);
      } else if (
        requiresEvenRepCount(laterality, 'ripetizioni') &&
        !isPrescriptionParityValid('ripetizioni', mov.repsNum, laterality)
      ) {
        errors.push(
          `${label}: repsNum (${mov.repsNum}) deve essere un numero pari >= 2 per movimento con lateralità "${laterality}".`
        );
      }
      if (
        mov.caloriesKcal !== undefined ||
        mov.distanceMeters !== undefined ||
        mov.durationSec !== undefined
      ) {
        errors.push(`${label}: campi numerici incoerenti con unità 'ripetizioni'.`);
      }
      break;
    case 'calorie':
      if (
        typeof mov.caloriesKcal !== 'number' ||
        !Number.isFinite(mov.caloriesKcal) ||
        mov.caloriesKcal <= 0
      ) {
        errors.push(`${label}: caloriesKcal non valido per unità 'calorie'.`);
      }
      if (
        mov.repsNum !== undefined ||
        mov.distanceMeters !== undefined ||
        mov.durationSec !== undefined
      ) {
        errors.push(`${label}: campi numerici incoerenti con unità 'calorie'.`);
      }
      break;
    case 'metri':
      if (
        typeof mov.distanceMeters !== 'number' ||
        !Number.isFinite(mov.distanceMeters) ||
        mov.distanceMeters <= 0
      ) {
        errors.push(`${label}: distanceMeters non valido per unità 'metri'.`);
      }
      if (
        mov.repsNum !== undefined ||
        mov.caloriesKcal !== undefined ||
        mov.durationSec !== undefined
      ) {
        errors.push(`${label}: campi numerici incoerenti con unità 'metri'.`);
      }
      break;
    case 'secondi': {
      if (
        mov.repsNum !== undefined ||
        mov.caloriesKcal !== undefined ||
        mov.distanceMeters !== undefined
      ) {
        errors.push(`${label}: campi numerici incoerenti con unità 'secondi'.`);
      }
      let validDurationSec: number | null = null;
      if (mov.durationSec !== undefined) {
        if (
          typeof mov.durationSec !== 'number' ||
          !Number.isFinite(mov.durationSec) ||
          mov.durationSec <= 0
        ) {
          errors.push(`${label}: durationSec non valido per unità 'secondi'.`);
        } else {
          validDurationSec = mov.durationSec;
        }
      }
      const parsedSec =
        typeof mov.repsOrDist === 'string' ? parsePrescribedSecondsValue(mov.repsOrDist) : null;
      if (parsedSec === null) {
        errors.push(`${label}: durata in secondi non interpretabile (${String(mov.repsOrDist)}).`);
      } else if (
        validDurationSec !== null &&
        Math.abs(validDurationSec - parsedSec) > FLOAT_EPSILON
      ) {
        errors.push(
          `${label}: durationSec (${validDurationSec}) non coerente con repsOrDist (${parsedSec}s).`
        );
      }
      break;
    }
  }
}

interface ExpectedPlanStepCheck {
  readonly kind: 'work' | 'awaiting_prescription' | 'rest';
  readonly stationId?: string;
  readonly stationOrder?: number;
  readonly roundNumber: number;
  readonly totalRounds: number;
  readonly stationRepetition?: number;
  readonly totalStationRepetitions?: number;
  readonly durationSec?: number;
  readonly movements?: readonly MetconMovementItem[];
  readonly restReason?: IntervalRestReason;
  readonly isFinalRest?: boolean;
}

/**
 * Verifies exact structural and temporal correspondence between a validated
 * `MetconIntervalSequenceSpec` and a caller-provided `precomputedIntervalPlan`
 * WITHOUT invoking `buildIntervalExecutionPlan()`.
 */
function verifyPrecomputedIntervalPlanMatchesSequence(
  seq: MetconIntervalSequenceSpec,
  plan: IntervalExecutionPlan,
  errors: string[]
): boolean {
  if (
    !isPlainObject(plan) ||
    !Array.isArray(plan.steps) ||
    !Array.isArray(plan.stationSlots) ||
    !isPlainObject(plan.durationSummary) ||
    typeof plan.effectiveIncludeFinalRest !== 'boolean'
  ) {
    errors.push('precomputedIntervalPlan non valido nella struttura base.');
    return false;
  }

  const expectedIncludeFinalRest = resolveEffectiveIncludeFinalRest(seq);
  if (plan.effectiveIncludeFinalRest !== expectedIncludeFinalRest) {
    errors.push(
      `precomputedIntervalPlan.effectiveIncludeFinalRest (${String(plan.effectiveIncludeFinalRest)}) incoerente con intervalSequence (${String(expectedIncludeFinalRest)}).`
    );
    return false;
  }

  const sortedStations: readonly MetconStation[] = [...seq.stations].sort(
    (a, b) => a.order - b.order
  );

  const expectedSteps: ExpectedPlanStepCheck[] = [];
  let timedStationsCount = 0;
  let prescriptionStationsCount = 0;
  let totalTimedWorkSec = 0;
  let totalPrescribedRestSec = 0;
  let finalRestSec = 0;
  let expectedSlotsCount = 0;

  const pushWorkExpected = (
    station: MetconStation,
    roundNumber: number,
    totalRounds: number,
    stationRepetition: number,
    totalStationRepetitions: number
  ) => {
    expectedSlotsCount++;
    if (station.completionTrigger === 'duration') {
      timedStationsCount++;
      totalTimedWorkSec += station.workSec;
      expectedSteps.push({
        kind: 'work',
        stationId: station.id!.trim(),
        stationOrder: station.order,
        roundNumber,
        totalRounds,
        stationRepetition,
        totalStationRepetitions,
        durationSec: station.workSec,
        movements: station.movements
      });
    } else {
      prescriptionStationsCount++;
      expectedSteps.push({
        kind: 'awaiting_prescription',
        stationId: station.id!.trim(),
        stationOrder: station.order,
        roundNumber,
        totalRounds,
        stationRepetition,
        totalStationRepetitions,
        movements: station.movements
      });
    }
  };

  const pushRestExpected = (params: {
    durationSec: number;
    restReason: IntervalRestReason;
    isFinalRest: boolean;
    roundNumber: number;
    totalRounds: number;
    stationId?: string;
    stationOrder?: number;
  }) => {
    totalPrescribedRestSec += params.durationSec;
    if (params.isFinalRest) {
      finalRestSec += params.durationSec;
    }
    expectedSteps.push({
      kind: 'rest',
      durationSec: params.durationSec,
      restReason: params.restReason,
      isFinalRest: params.isFinalRest,
      roundNumber: params.roundNumber,
      totalRounds: params.totalRounds,
      stationId: params.stationId,
      stationOrder: params.stationOrder
    });
  };

  if (seq.repeatMode === 'full_sequence') {
    for (let r = 1; r <= seq.rounds; r++) {
      for (let i = 0; i < sortedStations.length; i++) {
        const station = sortedStations[i];
        pushWorkExpected(station, r, seq.rounds, 1, 1);

        const isLastStationInRound = i === sortedStations.length - 1;
        const isVeryLastStation = r === seq.rounds && isLastStationInRound;
        const stationRest = station.restAfterSec ?? 0;

        if (
          seq.restMode === 'after_each_station' &&
          stationRest > 0 &&
          (!isVeryLastStation || expectedIncludeFinalRest)
        ) {
          pushRestExpected({
            durationSec: stationRest,
            restReason: 'after_each_station',
            isFinalRest: isVeryLastStation,
            roundNumber: r,
            totalRounds: seq.rounds,
            stationId: station.id!.trim(),
            stationOrder: station.order
          });
        }
      }

      const isLastRound = r === seq.rounds;
      if (
        seq.restMode === 'after_sequence' &&
        (seq.restAfterSequenceSec ?? 0) > 0 &&
        (!isLastRound || expectedIncludeFinalRest)
      ) {
        pushRestExpected({
          durationSec: seq.restAfterSequenceSec!,
          restReason: 'after_sequence',
          isFinalRest: isLastRound,
          roundNumber: r,
          totalRounds: seq.rounds
        });
      }

      if (
        seq.restMode === 'between_rounds' &&
        (seq.restBetweenRoundsSec ?? 0) > 0 &&
        !isLastRound
      ) {
        pushRestExpected({
          durationSec: seq.restBetweenRoundsSec!,
          restReason: 'between_rounds',
          isFinalRest: false,
          roundNumber: r,
          totalRounds: seq.rounds
        });
      }
    }
  } else {
    for (let i = 0; i < sortedStations.length; i++) {
      const station = sortedStations[i];
      const totalStationReps = station.rounds ?? seq.rounds;
      for (let rep = 1; rep <= totalStationReps; rep++) {
        pushWorkExpected(station, 1, 1, rep, totalStationReps);
      }

      const isLastStation = i === sortedStations.length - 1;
      const stationRest = station.restAfterSec ?? 0;
      if (
        seq.restMode === 'after_each_station' &&
        stationRest > 0 &&
        (!isLastStation || expectedIncludeFinalRest)
      ) {
        pushRestExpected({
          durationSec: stationRest,
          restReason: 'after_each_station',
          isFinalRest: isLastStation,
          roundNumber: 1,
          totalRounds: 1,
          stationId: station.id!.trim(),
          stationOrder: station.order
        });
      }
    }

    if (
      seq.restMode === 'after_sequence' &&
      (seq.restAfterSequenceSec ?? 0) > 0 &&
      expectedIncludeFinalRest
    ) {
      pushRestExpected({
        durationSec: seq.restAfterSequenceSec!,
        restReason: 'after_sequence',
        isFinalRest: true,
        roundNumber: 1,
        totalRounds: 1
      });
    }
  }

  if (plan.steps.length !== expectedSteps.length) {
    errors.push(
      `precomputedIntervalPlan.steps length (${plan.steps.length}) incoerente con intervalSequence (${expectedSteps.length}).`
    );
    return false;
  }

  if (plan.stationSlots.length !== expectedSlotsCount) {
    errors.push(
      `precomputedIntervalPlan.stationSlots length (${plan.stationSlots.length}) incoerente con intervalSequence (${expectedSlotsCount}).`
    );
    return false;
  }

  let slotCursor = 0;
  for (let i = 0; i < expectedSteps.length; i++) {
    const exp = expectedSteps[i];
    const actual = plan.steps[i];
    if (!actual || actual.stepIndex !== i || actual.kind !== exp.kind) {
      errors.push(`precomputedIntervalPlan.steps[${i}] incoerente con intervalSequence.`);
      return false;
    }
    if (actual.roundNumber !== exp.roundNumber || actual.totalRounds !== exp.totalRounds) {
      errors.push(`precomputedIntervalPlan.steps[${i}] round metadata incoerente.`);
      return false;
    }
    if (actual.kind === 'rest') {
      if (
        Math.abs(actual.durationSec - (exp.durationSec ?? 0)) > FLOAT_EPSILON ||
        actual.restReason !== exp.restReason ||
        actual.isFinalRest !== exp.isFinalRest ||
        actual.stationId !== exp.stationId ||
        actual.stationOrder !== exp.stationOrder
      ) {
        errors.push(`precomputedIntervalPlan.steps[${i}] (rest) incoerente con intervalSequence.`);
        return false;
      }
      continue;
    }

    if (
      actual.stationId !== exp.stationId ||
      actual.stationOrder !== exp.stationOrder ||
      actual.stationRepetition !== exp.stationRepetition ||
      actual.totalStationRepetitions !== exp.totalStationRepetitions ||
      actual.stationResultIndex !== slotCursor
    ) {
      errors.push(`precomputedIntervalPlan.steps[${i}] stazione incoerente con intervalSequence.`);
      return false;
    }
    if (actual.kind === 'work') {
      if (Math.abs(actual.durationSec - (exp.durationSec ?? 0)) > FLOAT_EPSILON) {
        errors.push(`precomputedIntervalPlan.steps[${i}].durationSec incoerente con station.workSec.`);
        return false;
      }
    }
    const expMovs = exp.movements ?? [];
    if (!Array.isArray(actual.movements) || actual.movements.length !== expMovs.length) {
      errors.push(`precomputedIntervalPlan.steps[${i}].movements incoerenti con intervalSequence.`);
      return false;
    }
    for (let m = 0; m < expMovs.length; m++) {
      if (!movementsMatchForValidation(actual.movements[m], expMovs[m])) {
        errors.push(`precomputedIntervalPlan.steps[${i}].movements[${m}] incoerente con intervalSequence.`);
        return false;
      }
    }

    const slot = plan.stationSlots[slotCursor];
    const expectedTrigger = exp.kind === 'work' ? 'duration' : 'prescription';
    if (
      !slot ||
      slot.stepIndex !== i ||
      slot.stationId !== exp.stationId ||
      slot.stationOrder !== exp.stationOrder ||
      slot.roundNumber !== exp.roundNumber ||
      slot.stationRepetition !== exp.stationRepetition ||
      slot.totalStationRepetitions !== exp.totalStationRepetitions ||
      slot.completionTrigger !== expectedTrigger
    ) {
      errors.push(`precomputedIntervalPlan.stationSlots[${slotCursor}] incoerente con intervalSequence.`);
      return false;
    }
    slotCursor++;
  }

  const totalWorkStations = timedStationsCount + prescriptionStationsCount;
  const expectedEvaluability: MetconDurationEvaluability =
    totalWorkStations === 0 || timedStationsCount === 0
      ? 'not_evaluable'
      : prescriptionStationsCount === 0
        ? 'evaluable'
        : 'partially_evaluable';
  const expectedKnownDurationSec = totalTimedWorkSec + totalPrescribedRestSec;
  const expectedPrescribedDurationSec =
    expectedEvaluability === 'evaluable' ? expectedKnownDurationSec : null;
  const expectedTotalRounds = seq.repeatMode === 'full_sequence' ? seq.rounds : 1;

  const ds = plan.durationSummary;
  const prescribedMatches =
    expectedPrescribedDurationSec === null
      ? ds.prescribedDurationSec === null
      : ds.prescribedDurationSec !== null &&
        Math.abs(ds.prescribedDurationSec - expectedPrescribedDurationSec) <= FLOAT_EPSILON;

  if (
    ds.totalRounds !== expectedTotalRounds ||
    ds.totalWorkStations !== totalWorkStations ||
    ds.timedStationsCount !== timedStationsCount ||
    ds.prescriptionStationsCount !== prescriptionStationsCount ||
    Math.abs(ds.totalTimedWorkSec - totalTimedWorkSec) > FLOAT_EPSILON ||
    Math.abs(ds.totalPrescribedRestSec - totalPrescribedRestSec) > FLOAT_EPSILON ||
    ds.includesFinalRest !== (finalRestSec > 0) ||
    Math.abs(ds.finalRestSec - finalRestSec) > FLOAT_EPSILON ||
    ds.durationEvaluability !== expectedEvaluability ||
    Math.abs(ds.deterministicKnownDurationSec - expectedKnownDurationSec) > FLOAT_EPSILON ||
    !prescribedMatches
  ) {
    errors.push('precomputedIntervalPlan.durationSummary incoerente con intervalSequence.');
    return false;
  }

  return true;
}

function validateIntervalDurationSummaryMatch(
  actual: MetconIntervalDurationSummary,
  expected: MetconIntervalDurationSummary,
  errors: string[]
): void {
  const prescribedMatches =
    expected.prescribedDurationSec === null
      ? actual.prescribedDurationSec === null
      : actual.prescribedDurationSec !== null &&
        Math.abs(actual.prescribedDurationSec - expected.prescribedDurationSec) <= FLOAT_EPSILON;

  if (
    actual.totalRounds !== expected.totalRounds ||
    actual.totalWorkStations !== expected.totalWorkStations ||
    actual.timedStationsCount !== expected.timedStationsCount ||
    actual.prescriptionStationsCount !== expected.prescriptionStationsCount ||
    Math.abs(actual.totalTimedWorkSec - expected.totalTimedWorkSec) > FLOAT_EPSILON ||
    Math.abs(actual.totalPrescribedRestSec - expected.totalPrescribedRestSec) > FLOAT_EPSILON ||
    actual.includesFinalRest !== expected.includesFinalRest ||
    Math.abs(actual.finalRestSec - expected.finalRestSec) > FLOAT_EPSILON ||
    Math.abs(actual.deterministicKnownDurationSec - expected.deterministicKnownDurationSec) >
      FLOAT_EPSILON ||
    actual.durationEvaluability !== expected.durationEvaluability ||
    !prescribedMatches
  ) {
    errors.push(
      'intervalDurationSummary non corrisponde al piano INTERVAL calcolato dalla sequenza.'
    );
  }
}

function validateIntervalOptionsCoherence(
  candidate: IntervalGeneratedMetcon,
  seq: MetconIntervalSequenceSpec,
  summary: MetconIntervalDurationSummary | null,
  options: MetconIntervalOptions,
  errors: string[]
): void {
  if (typeof options !== 'object' || options === null || Array.isArray(options)) {
    errors.push('context.intervalOptions non valido.');
    return;
  }
  if ('targetDurationSec' in options) {
    errors.push('context.intervalOptions usa alias non ammesso "targetDurationSec".');
  }

  const expectedRepeatMode = options.repeatMode ?? 'full_sequence';
  const expectedRestMode = options.restMode ?? 'none';

  if (seq.repeatMode !== expectedRepeatMode) {
    errors.push(
      `intervalSequence.repeatMode ("${seq.repeatMode}") diverso da options.repeatMode ("${expectedRepeatMode}").`
    );
  }
  if (seq.restMode !== expectedRestMode) {
    errors.push(
      `intervalSequence.restMode ("${seq.restMode}") diverso da options.restMode ("${expectedRestMode}").`
    );
  }

  if (options.rounds !== undefined) {
    if (!isPositiveInteger(options.rounds)) {
      errors.push('context.intervalOptions.rounds deve essere un intero >= 1.');
    } else if (seq.rounds !== options.rounds) {
      errors.push(
        `intervalSequence.rounds (${seq.rounds}) diverso da options.rounds (${options.rounds}).`
      );
    }
  }

  if (options.includeFinalRest !== undefined) {
    if (typeof options.includeFinalRest !== 'boolean') {
      errors.push('context.intervalOptions.includeFinalRest deve essere booleano.');
    } else {
      const expectedFinal = resolveEffectiveIncludeFinalRest({
        restMode: expectedRestMode,
        includeFinalRest: options.includeFinalRest
      });
      if (resolveEffectiveIncludeFinalRest(seq) !== expectedFinal) {
        errors.push(
          `includeFinalRest effettivo (${String(resolveEffectiveIncludeFinalRest(seq))}) incoerente con options.includeFinalRest (${String(options.includeFinalRest)}).`
        );
      }
    }
  }

  if (
    options.restAfterSequenceSec !== undefined &&
    Math.abs((seq.restAfterSequenceSec ?? -1) - options.restAfterSequenceSec) > FLOAT_EPSILON
  ) {
    errors.push(
      `restAfterSequenceSec (${String(seq.restAfterSequenceSec)}) diverso da options.restAfterSequenceSec (${options.restAfterSequenceSec}).`
    );
  }

  if (
    options.restBetweenRoundsSec !== undefined &&
    Math.abs((seq.restBetweenRoundsSec ?? -1) - options.restBetweenRoundsSec) > FLOAT_EPSILON
  ) {
    errors.push(
      `restBetweenRoundsSec (${String(seq.restBetweenRoundsSec)}) diverso da options.restBetweenRoundsSec (${options.restBetweenRoundsSec}).`
    );
  }

  if (
    expectedRestMode === 'after_each_station' &&
    (options.restAfterSec !== undefined || options.restAfterByVariantId !== undefined)
  ) {
    for (let sIdx = 0; sIdx < seq.stations.length; sIdx++) {
      const st = seq.stations[sIdx];
      if (st.movements.length !== 1) continue;
      const vId = st.movements[0]?.variantId;
      const specific = vId ? options.restAfterByVariantId?.[vId] : undefined;
      const expectedRest = specific !== undefined ? specific : options.restAfterSec;
      if (
        expectedRest !== undefined &&
        Math.abs((st.restAfterSec ?? -1) - expectedRest) > FLOAT_EPSILON
      ) {
        errors.push(
          `stations[${sIdx}].restAfterSec (${String(st.restAfterSec)}) diverso da valore richiesto (${expectedRest}).`
        );
      }
    }
  }

  if (options.stationRoundsByVariantId !== undefined && seq.repeatMode === 'per_station') {
    for (let sIdx = 0; sIdx < seq.stations.length; sIdx++) {
      const st = seq.stations[sIdx];
      if (st.movements.length !== 1) continue;
      const vId = st.movements[0]?.variantId;
      const expectedStRounds = vId ? options.stationRoundsByVariantId[vId] : undefined;
      if (expectedStRounds !== undefined && st.rounds !== expectedStRounds) {
        errors.push(
          `stations[${sIdx}].rounds (${String(st.rounds)}) diverso da stationRoundsByVariantId["${vId}"] (${expectedStRounds}).`
        );
      }
    }
  }

  if (options.prescriptionUnitMode !== undefined) {
    const unitMode: MetconIntervalPrescriptionUnitMode = options.prescriptionUnitMode;
    if (unitMode === 'timed_only') {
      for (let sIdx = 0; sIdx < seq.stations.length; sIdx++) {
        const st = seq.stations[sIdx];
        if (
          st.completionTrigger !== 'duration' ||
          st.movements.some(m => m.prescriptionUnit !== 'secondi')
        ) {
          errors.push(
            `stations[${sIdx}] incompatibile con prescriptionUnitMode="timed_only".`
          );
        }
      }
    } else if (unitMode === 'prescription_only') {
      for (let sIdx = 0; sIdx < seq.stations.length; sIdx++) {
        const st = seq.stations[sIdx];
        if (
          st.completionTrigger !== 'prescription' ||
          st.movements.some(m => m.prescriptionUnit === 'secondi')
        ) {
          errors.push(
            `stations[${sIdx}] incompatibile con prescriptionUnitMode="prescription_only".`
          );
        }
      }
    }
  }

  if (options.desiredDurationSec !== undefined) {
    if (!isPositiveFinite(options.desiredDurationSec)) {
      errors.push('context.intervalOptions.desiredDurationSec deve essere un numero finito > 0.');
    } else if (summary) {
      if (summary.durationEvaluability !== 'evaluable' || summary.prescribedDurationSec === null) {
        errors.push(
          `desiredDurationSec (${options.desiredDurationSec}s) non verificabile con durationEvaluability="${summary.durationEvaluability}".`
        );
      } else if (Math.abs(summary.prescribedDurationSec - options.desiredDurationSec) > FLOAT_EPSILON) {
        errors.push(
          `Durata prescritta (${summary.prescribedDurationSec}s) non corrisponde a desiredDurationSec (${options.desiredDurationSec}s).`
        );
      }
    }
  }

  if (options.timeCapSec !== undefined) {
    if (!isPositiveFinite(options.timeCapSec)) {
      errors.push('context.intervalOptions.timeCapSec deve essere un numero finito > 0.');
    } else if (
      candidate.timeCapSec === null ||
      Math.abs(candidate.timeCapSec - options.timeCapSec) > FLOAT_EPSILON
    ) {
      errors.push(
        `timeCapSec INTERVAL (${String(candidate.timeCapSec)}) non corrisponde a options.timeCapSec (${options.timeCapSec}).`
      );
    }
  } else if (candidate.timeCapSec !== null) {
    errors.push(
      `timeCapSec INTERVAL (${String(candidate.timeCapSec)}) presente senza options.timeCapSec esplicito: nessun cap deve essere inventato.`
    );
  }
}

function validateIntervalGeneratedMetcon(
  candidate: IntervalGeneratedMetcon,
  context: MetconValidationContext,
  errors: string[]
): void {
  // D2: strict nullability without sentinel 0
  if (candidate.durationMin !== null && !isPositiveFinite(candidate.durationMin)) {
    errors.push(
      `Durata effettiva INTERVAL non valida (${String(candidate.durationMin)}): ammessi solo null oppure numero finito > 0 (mai 0).`
    );
  }
  if (candidate.timeCapSec !== null && !isPositiveFinite(candidate.timeCapSec)) {
    errors.push(
      `timeCapSec INTERVAL non valido (${String(candidate.timeCapSec)}): ammessi solo null oppure numero finito > 0 (mai 0).`
    );
  }

  if (
    candidate.emomMode !== undefined ||
    candidate.emomIntervalSec !== undefined ||
    candidate.emomTotalIntervals !== undefined
  ) {
    errors.push('Campi EMOM presenti su circuito interval.');
  }

  const seq = candidate.intervalSequence;
  if (!isPlainObject(seq)) {
    errors.push('intervalSequence obbligatoria e valida per circuito interval.');
  }

  let resolvedSummary: MetconIntervalDurationSummary | null = null;

  if (isPlainObject(seq)) {
    const seqErrors = validateIntervalSequence(seq, {
      requireStationIds: true,
      requireStrictMovementPrescriptions: true
    });
    for (const err of seqErrors) {
      errors.push(err);
    }

    // Enforce station workSec >= sum of timed movement durations (parity with metconDomainContracts)
    if (Array.isArray(seq.stations)) {
      for (let sIdx = 0; sIdx < seq.stations.length; sIdx++) {
        const st = seq.stations[sIdx];
        if (st && st.completionTrigger === 'duration' && isPositiveFinite(st.workSec) && Array.isArray(st.movements)) {
          let timedMovSum = 0;
          for (const mov of st.movements) {
            if (mov?.prescriptionUnit === 'secondi' && isPositiveFinite(mov.durationSec)) {
              timedMovSum += mov.durationSec;
            }
          }
          if (timedMovSum > st.workSec + FLOAT_EPSILON) {
            errors.push(
              `stations[${sIdx}]: somma durate movimenti (${timedMovSum}s) supera workSec (${st.workSec}s).`
            );
          }
        }
      }
    }

    if (seqErrors.length === 0) {
      if (context.precomputedIntervalPlan !== undefined) {
        if (
          verifyPrecomputedIntervalPlanMatchesSequence(
            seq,
            context.precomputedIntervalPlan,
            errors
          )
        ) {
          resolvedSummary = context.precomputedIntervalPlan.durationSummary;
        }
      } else {
        const planRes = buildIntervalExecutionPlan(seq);
        if (!planRes.ok) {
          for (const err of planRes.errors) {
            errors.push(err);
          }
        } else {
          resolvedSummary = planRes.value.durationSummary;
        }
      }
    }

    if (candidate.targetRounds !== undefined) {
      if (!isPositiveInteger(candidate.targetRounds)) {
        errors.push(`targetRounds INTERVAL non valido (${String(candidate.targetRounds)}).`);
      } else if (candidate.targetRounds !== seq.rounds) {
        errors.push(
          `targetRounds (${candidate.targetRounds}) incoerente con intervalSequence.rounds (${seq.rounds}).`
        );
      }
    }
  }

  // D2 temporal consistency against resolved durationSummary (zero promotion of partial duration or cap)
  if (resolvedSummary) {
    if (
      resolvedSummary.durationEvaluability === 'evaluable' &&
      resolvedSummary.prescribedDurationSec !== null
    ) {
      const expectedMin = resolvedSummary.prescribedDurationSec / 60;
      if (
        candidate.durationMin === null ||
        !isPositiveFinite(candidate.durationMin) ||
        Math.abs(candidate.durationMin - expectedMin) > FLOAT_EPSILON
      ) {
        errors.push(
          `durationMin (${String(candidate.durationMin)}) incoerente con durata prescritta deterministica (${expectedMin} min).`
        );
      }
    } else if (candidate.durationMin !== null) {
      errors.push(
        `durationMin (${String(candidate.durationMin)}) deve essere null con durationEvaluability="${resolvedSummary.durationEvaluability}" (nessuna promozione di durata parziale o time cap).`
      );
    }

    if (candidate.intervalDurationSummary !== undefined) {
      validateIntervalDurationSummaryMatch(
        candidate.intervalDurationSummary,
        resolvedSummary,
        errors
      );
    }

    if (candidate.temporalFeasibility !== undefined) {
      const tf = candidate.temporalFeasibility;
      if (tf.protocolType !== 'interval') {
        errors.push(`temporalFeasibility.protocolType non valido ("${String(tf.protocolType)}").`);
      }
      const tfPrescribedMatches =
        resolvedSummary.prescribedDurationSec === null
          ? tf.prescribedDurationSec === null
          : tf.prescribedDurationSec !== null &&
            Math.abs(tf.prescribedDurationSec - resolvedSummary.prescribedDurationSec) <=
              FLOAT_EPSILON;
      if (
        tf.status !== resolvedSummary.durationEvaluability ||
        !tfPrescribedMatches ||
        Math.abs(
          tf.deterministicKnownDurationSec - resolvedSummary.deterministicKnownDurationSec
        ) > FLOAT_EPSILON
      ) {
        errors.push('temporalFeasibility incoerente con durationSummary della sequenza INTERVAL.');
      }
      if (tf.hasHardViolations || tf.temporalViolations.length > 0) {
        for (const violation of tf.temporalViolations) {
          errors.push(violation);
        }
        if (tf.temporalViolations.length === 0) {
          errors.push('temporalFeasibility segnala violazioni hard.');
        }
      }
      const expectedCertified =
        tf.status === 'evaluable' && !tf.hasHardViolations && tf.temporalViolations.length === 0;
      if (tf.isCertifiedFeasible !== expectedCertified) {
        errors.push(
          `temporalFeasibility.isCertifiedFeasible (${String(tf.isCertifiedFeasible)}) incoerente con stato e violazioni.`
        );
      }
    }
  }

  if (candidate.timingContract !== undefined) {
    const timingErrors = validateTimingContract(candidate.timingContract, 'interval');
    for (const err of timingErrors) {
      errors.push(err);
    }
    const contractCap = candidate.timingContract.timeCapSec ?? null;
    if (
      (contractCap === null) !== (candidate.timeCapSec === null) ||
      (contractCap !== null &&
        candidate.timeCapSec !== null &&
        Math.abs(contractCap - candidate.timeCapSec) > FLOAT_EPSILON)
    ) {
      errors.push(
        `timingContract.timeCapSec (${String(candidate.timingContract.timeCapSec)}) incoerente con candidate.timeCapSec (${String(candidate.timeCapSec)}).`
      );
    }
    if (resolvedSummary) {
      if (candidate.timingContract.durationEvaluability !== resolvedSummary.durationEvaluability) {
        errors.push(
          `timingContract.durationEvaluability (${candidate.timingContract.durationEvaluability}) incoerente con piano (${resolvedSummary.durationEvaluability}).`
        );
      }
      const expectedContractPrescribed = resolvedSummary.prescribedDurationSec ?? undefined;
      if (
        (candidate.timingContract.prescribedDurationSec === undefined) !==
          (expectedContractPrescribed === undefined) ||
        (candidate.timingContract.prescribedDurationSec !== undefined &&
          expectedContractPrescribed !== undefined &&
          Math.abs(
            candidate.timingContract.prescribedDurationSec - expectedContractPrescribed
          ) > FLOAT_EPSILON)
      ) {
        errors.push(
          `timingContract.prescribedDurationSec (${String(candidate.timingContract.prescribedDurationSec)}) incoerente con piano (${String(expectedContractPrescribed)}).`
        );
      }
    }
    if (context.intervalOptions?.desiredDurationSec !== undefined) {
      if (
        candidate.timingContract.desiredDurationSec === undefined ||
        Math.abs(
          candidate.timingContract.desiredDurationSec -
            context.intervalOptions.desiredDurationSec
        ) > FLOAT_EPSILON
      ) {
        errors.push(
          `timingContract.desiredDurationSec (${String(candidate.timingContract.desiredDurationSec)}) diverso da options.desiredDurationSec (${context.intervalOptions.desiredDurationSec}).`
        );
      }
    }
  }

  if (context.intervalOptions !== undefined && isPlainObject(seq)) {
    validateIntervalOptionsCoherence(
      candidate,
      seq,
      resolvedSummary,
      context.intervalOptions,
      errors
    );
  }

  // D3 (N >= 1, mono-cardio allowed) + D4 (cardio allowed at ANY index in allMovements)
  if (!Array.isArray(candidate.functionalMovements)) {
    errors.push('functionalMovements deve essere un array.');
  }

  if (!Array.isArray(candidate.allMovements) || candidate.allMovements.length < 1) {
    errors.push('allMovements deve contenere almeno 1 stazione/movimento valido per circuito interval.');
  } else {
    if (candidate.allMovements.length > METCON_MAX_TOTAL_MOVEMENTS) {
      errors.push(
        `Numero totale movimenti INTERVAL (${candidate.allMovements.length}) supera il limite massimo consentito (${METCON_MAX_TOTAL_MOVEMENTS}).`
      );
    }
    if (isPlainObject(seq) && Array.isArray(seq.stations)) {
      const sortedStations = [...seq.stations].sort((a, b) => a.order - b.order);
      const stationMovements = sortedStations.flatMap(s =>
        Array.isArray(s.movements) ? s.movements : []
      );
      if (candidate.allMovements.length !== stationMovements.length) {
        errors.push(
          `Incoerenza tra allMovements (${candidate.allMovements.length}) e i movimenti delle stazioni in intervalSequence (${stationMovements.length}).`
        );
      } else {
        for (let i = 0; i < stationMovements.length; i++) {
          if (!movementsMatchForValidation(candidate.allMovements[i], stationMovements[i])) {
            errors.push(
              `allMovements[${i}] non corrisponde all'ordine o alla prescrizione di intervalSequence.stations.`
            );
          }
        }
      }
    }
  }

  const variantById = new Map<string, ExerciseVariant>();
  for (const v of context.sourceVariants) {
    if (v && typeof v.id === 'string') {
      variantById.set(v.id, v);
    }
  }

  const allMovements = Array.isArray(candidate.allMovements) ? candidate.allMovements : [];
  for (let i = 0; i < allMovements.length; i++) {
    const mov = allMovements[i];
    const laterality = mov?.variantId
      ? variantById.get(mov.variantId)?.metconMetadata?.laterality
      : undefined;
    validateMovementItem(mov, i, errors, laterality);
  }

  const seenVariantIds = new Set<string>();
  const seenRedundancyGroups = new Set<string>();
  const allowConditionalForCheck = context.hardFilterContext.allowConditional === true;
  const hardFilterContextForCandidate: MetconHardFilterContext = {
    ...context.hardFilterContext,
    format: 'interval',
    allowConditional: allowConditionalForCheck
  };

  const resolvedCardioMovements: MetconMovementItem[] = [];
  const resolvedFunctionalMovements: MetconMovementItem[] = [];

  for (let i = 0; i < allMovements.length; i++) {
    const mov = allMovements[i];
    const id = mov?.variantId;
    if (!id) continue;

    if (seenVariantIds.has(id)) {
      errors.push(`Movimento duplicato rilevato (variantId="${id}").`);
    } else {
      seenVariantIds.add(id);
    }

    const variant = variantById.get(id);
    if (!variant) {
      errors.push(`Variante "${id}" non presente nel catalogo di riferimento.`);
      continue;
    }

    const evalRes = evaluateCandidateHardConstraints(variant, hardFilterContextForCandidate);
    if (!evalRes.admitted) {
      errors.push(
        `Variante "${id}" violerebbe l'Hard Filter (${evalRes.reasons.join(', ')}).`
      );
    }

    const isVariantCardio =
      variant.category === 'cardio' || variant.primaryPattern === 'cyclic_cardio';
    if (isVariantCardio) {
      resolvedCardioMovements.push(mov);
    } else {
      resolvedFunctionalMovements.push(mov);
    }

    const rg = normalizeRedundancyGroup(variant.metconMetadata?.redundancyGroup);
    if (rg !== null) {
      if (seenRedundancyGroups.has(rg)) {
        errors.push(`Collisione redundancyGroup "${rg}" nella seduta generata.`);
      } else {
        seenRedundancyGroups.add(rg);
      }
    }
  }

  if (seenVariantIds.size > METCON_MAX_TOTAL_MOVEMENTS) {
    errors.push(
      `Numero movimenti distinti INTERVAL (${seenVariantIds.size}) supera il limite massimo consentito (${METCON_MAX_TOTAL_MOVEMENTS}).`
    );
  }

  if (context.requireCanonicalCardioMovements === true && !Array.isArray(candidate.cardioMovements)) {
    errors.push('cardioMovements canonico obbligatorio per circuito interval.');
  } else if (candidate.cardioMovements !== undefined && !Array.isArray(candidate.cardioMovements)) {
    errors.push('cardioMovements deve essere un array.');
  }

  if (
    context.cardioPolicy === 'required' &&
    resolvedCardioMovements.length === 0 &&
    (!Array.isArray(candidate.cardioMovements) || candidate.cardioMovements.length === 0)
  ) {
    errors.push('Movimento cardio mancante con cardioPolicy="required".');
  }
  if (
    context.cardioPolicy === 'prohibited' &&
    (resolvedCardioMovements.length > 0 ||
      candidate.cardioMovement !== undefined ||
      (Array.isArray(candidate.cardioMovements) && candidate.cardioMovements.length > 0))
  ) {
    errors.push('Movimento cardio presente con cardioPolicy="prohibited".');
  }

  const allResolvedCleanly =
    resolvedFunctionalMovements.length + resolvedCardioMovements.length === allMovements.length &&
    allMovements.length > 0 &&
    allMovements.length === seenVariantIds.size;

  if (Array.isArray(candidate.cardioMovements)) {
    if (allResolvedCleanly) {
      if (candidate.cardioMovements.length !== resolvedCardioMovements.length) {
        errors.push(
          `Incoerenza tra cardioMovements (${candidate.cardioMovements.length}) e stazioni cardio in allMovements (${resolvedCardioMovements.length}).`
        );
      } else {
        for (let i = 0; i < resolvedCardioMovements.length; i++) {
          if (!movementsMatchForValidation(candidate.cardioMovements[i], resolvedCardioMovements[i])) {
            errors.push(
              `cardioMovements[${i}] non corrisponde ai movimenti cardio in allMovements.`
            );
          }
        }
      }
    }

    // DA-6 derivation coherence
    if (candidate.cardioMovements.length === 1) {
      if (!candidate.cardioMovement) {
        errors.push(
          'allMovements/cardioMovements contiene 1 movimento cardio ma candidate.cardioMovement risulta assente (DA-6).'
        );
      } else if (!movementsMatchForValidation(candidate.cardioMovement, candidate.cardioMovements[0])) {
        errors.push(
          'cardioMovement non corrisponde al singolo movimento in cardioMovements[0] (DA-6).'
        );
      }
    } else if (candidate.cardioMovement !== undefined) {
      errors.push(
        `cardioMovement deve essere undefined quando cardioMovements contiene ${candidate.cardioMovements.length} movimenti (DA-6).`
      );
    }
  } else {
    // Legacy fixture without cardioMovements field
    if (candidate.cardioMovement !== undefined) {
      const cardioId = candidate.cardioMovement.variantId;
      const cardioVariant = cardioId ? variantById.get(cardioId) : undefined;
      const isDeclaredCardio =
        cardioVariant !== undefined &&
        (cardioVariant.category === 'cardio' || cardioVariant.primaryPattern === 'cyclic_cardio');
      if (!isDeclaredCardio) {
        errors.push(
          `cardioMovement ("${String(cardioId)}") non è una variante cardio valida.`
        );
      } else if (resolvedCardioMovements.length >= 2) {
        errors.push(
          `cardioMovement deve essere undefined con ${resolvedCardioMovements.length} movimenti cardio (DA-6).`
        );
      } else if (!resolvedCardioMovements.some(m => movementsMatchForValidation(m, candidate.cardioMovement))) {
        errors.push(
          `cardioMovement ("${String(cardioId)}") non corrisponde ad alcuna stazione cardio in allMovements.`
        );
      }
    } else if (resolvedCardioMovements.length === 1 && allMovements.length === seenVariantIds.size) {
      // Only flag when variants resolved cleanly without duplicate variantIds blocking resolution
      errors.push(
        'allMovements contiene una stazione cardio ma candidate.cardioMovement risulta assente.'
      );
    }
  }

  if (Array.isArray(candidate.functionalMovements)) {
    // Check non-cardio functionalMovements alignment against resolved non-cardio movements
    if (
      resolvedFunctionalMovements.length + resolvedCardioMovements.length === allMovements.length &&
      allMovements.length > 0
    ) {
      if (candidate.functionalMovements.length !== resolvedFunctionalMovements.length) {
        errors.push(
          `Incoerenza tra functionalMovements (${candidate.functionalMovements.length}) e movimenti funzionali in allMovements (${resolvedFunctionalMovements.length}).`
        );
      } else {
        for (let i = 0; i < resolvedFunctionalMovements.length; i++) {
          if (!movementsMatchForValidation(candidate.functionalMovements[i], resolvedFunctionalMovements[i])) {
            errors.push(
              `functionalMovements[${i}] non corrisponde ai movimenti funzionali in allMovements.`
            );
          }
        }
      }
    }
  }

  if (context.expectedFunctionalCount !== undefined) {
    const actualF = allResolvedCleanly
      ? resolvedFunctionalMovements.length
      : Array.isArray(candidate.functionalMovements)
        ? candidate.functionalMovements.length
        : -1;
    if (actualF !== context.expectedFunctionalCount) {
      errors.push(
        `Numero movimenti funzionali INTERVAL (${actualF}) diverso da quello richiesto (${context.expectedFunctionalCount}).`
      );
    }
  }

  if (context.expectedCardioCount !== undefined) {
    const actualC = allResolvedCleanly
      ? resolvedCardioMovements.length
      : Array.isArray(candidate.cardioMovements)
        ? candidate.cardioMovements.length
        : candidate.cardioMovement !== undefined
          ? 1
          : 0;
    if (actualC !== context.expectedCardioCount) {
      errors.push(
        `Numero movimenti cardio INTERVAL (${actualC}) diverso da quello richiesto (${context.expectedCardioCount}).`
      );
    }
  }
}

/**
 * Pure, non-mutating final validator run on a generated METCON candidate before
 * returning `status: 'complete'`. Verifies format, requested vs effective duration,
 * EMOM timing & mode coherence, dedicated INTERVAL contract validation (`N >= 1`, D2, D3, D4),
 * prescription unit/value integrity, uniqueness, and Hard Filter compliance.
 */
export function validateGeneratedMetcon(
  candidate: AnyGeneratedMetcon,
  context: MetconValidationContext
): MetconValidationResult {
  const errors: string[] = [];

  if (!candidate || typeof candidate !== 'object') {
    return { ok: false, errors: ['Risultato generato assente o non valido.'] };
  }

  if (candidate.status !== 'complete') {
    errors.push(`Stato risultato non completo: ${String(candidate.status)}.`);
  }

  if (
    candidate.type !== 'amrap' &&
    candidate.type !== 'for_time' &&
    candidate.type !== 'emom' &&
    candidate.type !== 'interval'
  ) {
    errors.push(`Formato METCON non supportato: ${String(candidate.type)}.`);
  }

  if (context.expectedFormat !== undefined && candidate.type !== context.expectedFormat) {
    errors.push(
      `Formato generato (${candidate.type}) non coerente con il formato richiesto (${context.expectedFormat}).`
    );
  }

  if (candidate.type === 'interval') {
    validateIntervalGeneratedMetcon(candidate, context, errors);
    return {
      ok: errors.length === 0,
      errors
    };
  }

  if ((candidate as { intervalSequence?: unknown }).intervalSequence !== undefined) {
    errors.push(`intervalSequence non consentita su formato legacy "${candidate.type}".`);
  }

  if (typeof candidate.durationMin !== 'number' || !Number.isFinite(candidate.durationMin) || candidate.durationMin <= 0) {
    errors.push(`Durata effettiva non valida (${String(candidate.durationMin)}).`);
  }

  if (typeof candidate.timeCapSec !== 'number' || !Number.isFinite(candidate.timeCapSec) || candidate.timeCapSec <= 0) {
    errors.push(`timeCapSec non valido (${String(candidate.timeCapSec)}).`);
  }

  if (
    Number.isFinite(candidate.durationMin) &&
    Number.isFinite(candidate.timeCapSec) &&
    Math.abs(candidate.timeCapSec - candidate.durationMin * 60) > FLOAT_EPSILON
  ) {
    // Domain invariant for amrap/emom (window/total duration === timeCapSec).
    // For legacy GeneratedMetcon `for_time`, `durationMin` currently stores the cap in minutes
    // (NOT a prescribed duration); domain-level `MetconTimingContract` keeps them distinct.
    const isLegacyForTimeCap = candidate.type === 'for_time';
    if (
      (candidate.type === 'amrap' || candidate.type === 'emom') &&
      requiresDurationEqualsTimeCap(candidate.type)
    ) {
      errors.push(
        `Incoerenza interna tra durationMin (${candidate.durationMin}) e timeCapSec (${candidate.timeCapSec}).`
      );
    } else if (isLegacyForTimeCap) {
      errors.push(
        `Incoerenza interna nel time cap For Time: durationMin (${candidate.durationMin}) vs timeCapSec (${candidate.timeCapSec}).`
      );
    }
  }

  if (context.requestedDurationMin !== undefined) {
    if (
      !Number.isFinite(context.requestedDurationMin) ||
      Math.abs(candidate.durationMin - context.requestedDurationMin) > FLOAT_EPSILON
    ) {
      errors.push(
        `Durata effettiva (${candidate.durationMin} min) non coerente con durata richiesta (${context.requestedDurationMin} min).`
      );
    }
  }

  if (!Array.isArray(candidate.functionalMovements) || candidate.functionalMovements.length < 2) {
    errors.push('Sono richiesti almeno 2 movimenti funzionali validi.');
  } else if (
    context.expectedFunctionalCount !== undefined &&
    candidate.functionalMovements.length !== context.expectedFunctionalCount
  ) {
    errors.push(
      `Numero movimenti funzionali (${candidate.functionalMovements.length}) diverso da quello richiesto (${context.expectedFunctionalCount}).`
    );
  }

  if (context.requireCanonicalCardioMovements === true && !Array.isArray(candidate.cardioMovements)) {
    errors.push('cardioMovements canonico obbligatorio ma assente o non valido.');
  } else if (candidate.cardioMovements !== undefined && !Array.isArray(candidate.cardioMovements)) {
    errors.push('cardioMovements deve essere un array.');
  }

  if (Array.isArray(candidate.cardioMovements)) {
    if (candidate.cardioMovements.length === 1) {
      if (!candidate.cardioMovement) {
        errors.push('cardioMovement mancante con esattamente 1 movimento in cardioMovements (DA-6).');
      } else if (!movementsMatchForValidation(candidate.cardioMovement, candidate.cardioMovements[0])) {
        errors.push('cardioMovement non corrisponde al singolo movimento in cardioMovements[0] (DA-6).');
      }
    } else if (candidate.cardioMovement !== undefined) {
      errors.push(
        `cardioMovement deve essere undefined quando cardioMovements contiene ${candidate.cardioMovements.length} movimenti (DA-6).`
      );
    }
  }

  const resolvedExpectedCardios: MetconMovementItem[] = Array.isArray(candidate.cardioMovements)
    ? candidate.cardioMovements
    : candidate.cardioMovement
      ? [candidate.cardioMovement]
      : [];

  if (
    context.expectedCardioCount !== undefined &&
    resolvedExpectedCardios.length !== context.expectedCardioCount
  ) {
    errors.push(
      `Numero movimenti cardio (${resolvedExpectedCardios.length}) diverso da quello richiesto (${context.expectedCardioCount}).`
    );
  }

  if (!Array.isArray(candidate.allMovements) || candidate.allMovements.length < 2) {
    errors.push('Lista allMovements assente o insufficiente (< 2 movimenti).');
  } else {
    if (candidate.allMovements.length > METCON_MAX_TOTAL_MOVEMENTS) {
      errors.push(
        `Numero totale movimenti (${candidate.allMovements.length}) supera il limite massimo consentito (${METCON_MAX_TOTAL_MOVEMENTS}).`
      );
    }
    if (Array.isArray(candidate.functionalMovements)) {
      // DA-5: canonical ordering [ ...cardioMovements, ...functionalMovements ]
      const expectedAll = [...resolvedExpectedCardios, ...candidate.functionalMovements];

      if (candidate.allMovements.length !== expectedAll.length) {
        errors.push('Incoerenza tra allMovements e cardioMovements + functionalMovements.');
      } else {
        for (let i = 0; i < expectedAll.length; i++) {
          if (!movementsMatchForValidation(candidate.allMovements[i], expectedAll[i])) {
            errors.push(`allMovements[${i}] non corrisponde a cardio/functionalMovements.`);
          }
        }
      }
    }
  }

  if (context.cardioPolicy === 'required' && resolvedExpectedCardios.length === 0) {
    errors.push('Movimento cardio mancante con cardioPolicy="required".');
  }
  if (
    context.cardioPolicy === 'prohibited' &&
    (resolvedExpectedCardios.length > 0 ||
      candidate.cardioMovement !== undefined ||
      (Array.isArray(candidate.cardioMovements) && candidate.cardioMovements.length > 0))
  ) {
    errors.push('Movimento cardio presente con cardioPolicy="prohibited".');
  }

  const variantById = new Map<string, ExerciseVariant>();
  for (const v of context.sourceVariants) {
    if (v && typeof v.id === 'string') {
      variantById.set(v.id, v);
    }
  }

  const allMovements = Array.isArray(candidate.allMovements) ? candidate.allMovements : [];
  for (let i = 0; i < allMovements.length; i++) {
    const mov = allMovements[i];
    const laterality = mov?.variantId
      ? variantById.get(mov.variantId)?.metconMetadata?.laterality
      : undefined;
    validateMovementItem(mov, i, errors, laterality);
  }

  // Format-specific structural & timing checks
  if (candidate.type === 'emom') {
    if (!candidate.emomMode || !VALID_METCON_EMOM_MODES.has(candidate.emomMode)) {
      errors.push(`emomMode mancante o non valido (${String(candidate.emomMode)}).`);
    }
    if (
      context.expectedEmomMode !== undefined &&
      candidate.emomMode !== context.expectedEmomMode
    ) {
      errors.push(
        `emomMode generato (${String(candidate.emomMode)}) diverso da quello richiesto (${context.expectedEmomMode}).`
      );
    }
    if (
      typeof candidate.emomIntervalSec !== 'number' ||
      !Number.isInteger(candidate.emomIntervalSec) ||
      candidate.emomIntervalSec <= 0
    ) {
      errors.push(`emomIntervalSec non valido (${String(candidate.emomIntervalSec)}).`);
    }
    if (
      context.expectedEmomIntervalSec !== undefined &&
      candidate.emomIntervalSec !== context.expectedEmomIntervalSec
    ) {
      errors.push(
        `emomIntervalSec generato (${String(candidate.emomIntervalSec)}) diverso da quello richiesto (${context.expectedEmomIntervalSec}).`
      );
    }
    if (
      typeof candidate.targetRounds !== 'number' ||
      !Number.isInteger(candidate.targetRounds) ||
      candidate.targetRounds < 1
    ) {
      errors.push(`targetRounds EMOM non valido (${String(candidate.targetRounds)}).`);
    }
    if (
      typeof candidate.emomTotalIntervals !== 'number' ||
      !Number.isInteger(candidate.emomTotalIntervals) ||
      candidate.emomTotalIntervals < 1
    ) {
      errors.push(`emomTotalIntervals EMOM non valido (${String(candidate.emomTotalIntervals)}).`);
    }

    if (
      allMovements.length >= 1 &&
      typeof candidate.targetRounds === 'number' &&
      candidate.emomMode &&
      VALID_METCON_EMOM_MODES.has(candidate.emomMode) &&
      typeof candidate.emomIntervalSec === 'number'
    ) {
      const emomTiming = tryComputeEmomTiming({
        movementsCount: allMovements.length,
        targetRounds: candidate.targetRounds,
        emomIntervalSec: candidate.emomIntervalSec,
        emomMode: candidate.emomMode
      });
      if (!emomTiming.ok) {
        errors.push(`Timing EMOM non valido: ${emomTiming.error}`);
      } else {
        if (emomTiming.value.totalIntervals !== candidate.emomTotalIntervals) {
          errors.push(
            `emomTotalIntervals (${String(candidate.emomTotalIntervals)}) diverso da valore atteso (${emomTiming.value.totalIntervals}).`
          );
        }
        if (Math.abs(emomTiming.value.totalDurationSec - candidate.timeCapSec) > FLOAT_EPSILON) {
          errors.push(
            `timeCapSec (${candidate.timeCapSec}s) incoerente con timing EMOM (${emomTiming.value.totalDurationSec}s).`
          );
        }
        if (Math.abs(emomTiming.value.totalDurationMin - candidate.durationMin) > FLOAT_EPSILON) {
          errors.push(
            `durationMin (${candidate.durationMin}') incoerente con timing EMOM (${emomTiming.value.totalDurationMin}').`
          );
        }

        if (allMovements.every(m => Boolean(m && typeof m === 'object'))) {
          const temporalEval = evaluateEmomTemporalFeasibility({
            movements: allMovements,
            targetRounds: candidate.targetRounds,
            emomIntervalSec: candidate.emomIntervalSec,
            emomMode: candidate.emomMode
          });
          for (const violation of temporalEval.temporalViolations) {
            errors.push(violation);
          }
        }
      }
    }
  } else if (candidate.type === 'for_time') {
    if (
      typeof candidate.targetRounds !== 'number' ||
      !Number.isInteger(candidate.targetRounds) ||
      candidate.targetRounds < 1
    ) {
      errors.push(`targetRounds non valido per for_time (${String(candidate.targetRounds)}).`);
    }
    if (
      candidate.emomMode !== undefined ||
      candidate.emomIntervalSec !== undefined ||
      candidate.emomTotalIntervals !== undefined
    ) {
      errors.push('Campi EMOM presenti su circuito for_time.');
    }
  } else if (candidate.type === 'amrap') {
    if (candidate.targetRounds !== undefined) {
      errors.push('targetRounds presente su circuito amrap.');
    }
    if (
      candidate.emomMode !== undefined ||
      candidate.emomIntervalSec !== undefined ||
      candidate.emomTotalIntervals !== undefined
    ) {
      errors.push('Campi EMOM presenti su circuito amrap.');
    }
  }

  // Uniqueness & Hard Filter validation
  const seenVariantIds = new Set<string>();
  const seenRedundancyGroups = new Set<string>();
  const allowConditionalForCheck = context.hardFilterContext.allowConditional === true;
  const hardFilterContextForCandidate: MetconHardFilterContext = {
    ...context.hardFilterContext,
    format: candidate.type,
    allowConditional: allowConditionalForCheck
  };

  const expectedCardioPrefixLen = resolvedExpectedCardios.length;

  for (let i = 0; i < allMovements.length; i++) {
    const mov = allMovements[i];
    const id = mov?.variantId;
    if (!id) continue;

    if (seenVariantIds.has(id)) {
      errors.push(`Movimento duplicato rilevato (variantId="${id}").`);
    } else {
      seenVariantIds.add(id);
    }

    const variant = variantById.get(id);
    if (!variant) {
      errors.push(`Variante "${id}" non presente nel catalogo di riferimento.`);
      continue;
    }

    const evalRes = evaluateCandidateHardConstraints(variant, hardFilterContextForCandidate);
    if (!evalRes.admitted) {
      errors.push(
        `Variante "${id}" violerebbe l'Hard Filter (${evalRes.reasons.join(', ')}).`
      );
    }

    const isVariantCardio =
      variant.category === 'cardio' || variant.primaryPattern === 'cyclic_cardio';
    if (i < expectedCardioPrefixLen && !isVariantCardio) {
      errors.push(`cardioMovements[${i}] ("${id}") non è un movimento cardio valido.`);
    }
    if (i >= expectedCardioPrefixLen && isVariantCardio) {
      errors.push(`Movimento funzionale "${id}" è in realtà una variante cardio.`);
    }

    const rg = normalizeRedundancyGroup(variant.metconMetadata?.redundancyGroup);
    if (rg !== null) {
      if (seenRedundancyGroups.has(rg)) {
        errors.push(`Collisione redundancyGroup "${rg}" nella seduta generata.`);
      } else {
        seenRedundancyGroups.add(rg);
      }
    }
  }

  if (seenVariantIds.size > METCON_MAX_TOTAL_MOVEMENTS) {
    errors.push(
      `Numero movimenti distinti (${seenVariantIds.size}) supera il limite massimo consentito (${METCON_MAX_TOTAL_MOVEMENTS}).`
    );
  }

  return {
    ok: errors.length === 0,
    errors
  };
}
