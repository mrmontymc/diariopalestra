/**
 * Pure Domain Contract Validators & Helpers for METCON V1 (M.4.3.4-R1).
 *
 * Strictly independent of React, timers, storage, backup, and `metconGenerator.ts`.
 * Does NOT implement runtime timer behavior, duration estimation formulas,
 * physiological coefficients, or automatic migrations of legacy data.
 */

import type {
  LegacyMetconProtocolType,
  MetconCompletionEvidenceKind,
  MetconCompletionRecord,
  MetconCompletionState,
  MetconDomainValidationReport,
  MetconDomainWorkout,
  MetconDurationEvaluability,
  MetconIntervalSequenceSpec,
  MetconIntervalStationResult,
  MetconProtocolKind,
  MetconRepScheme,
  MetconStructuralValidationResult,
  MetconTemporalFeasibilityResult,
  MetconTimerOutcome,
  MetconTimerStrategy,
  MetconTimingContract,
  MetconWorkoutBlock,
} from '../types/metconDomain';
import type { MetconMovementItem } from '../types/workout';

export const METCON_PROTOCOL_KINDS: readonly MetconProtocolKind[] = Object.freeze([
  'amrap',
  'for_time',
  'rounds_for_time',
  'rounds_cap',
  'emom',
  'tabata',
  'interval',
  'free',
  'navy_seal',
  'multi_event',
]);

const VALID_PROTOCOL_KIND_SET: ReadonlySet<string> = new Set(METCON_PROTOCOL_KINDS);

export const METCON_DURATION_EVALUABILITIES: readonly MetconDurationEvaluability[] =
  Object.freeze(['evaluable', 'partially_evaluable', 'not_evaluable']);

const VALID_DURATION_EVALUABILITY_SET: ReadonlySet<string> = new Set(
  METCON_DURATION_EVALUABILITIES
);

export const METCON_TIMER_OUTCOMES: readonly MetconTimerOutcome[] = Object.freeze([
  'not_started',
  'running',
  'protocol_finished',
  'time_cap_reached',
  'interrupted',
]);

export const METCON_COMPLETION_STATES: readonly MetconCompletionState[] = Object.freeze([
  'completed',
  'partial',
  'unverified',
]);

/**
 * Default timer strategy mapping by protocol identity.
 * Notice that `for_time` and `rounds_for_time` share `stopwatch_up` while keeping
 * separate protocol identities.
 */
export const PROTOCOL_DEFAULT_TIMER_STRATEGY: Readonly<
  Record<MetconProtocolKind, MetconTimerStrategy>
> = Object.freeze({
  amrap: 'countdown_window',
  for_time: 'stopwatch_up',
  rounds_for_time: 'stopwatch_up',
  rounds_cap: 'countdown_window',
  emom: 'emom_intervals',
  tabata: 'tabata_20_10',
  interval: 'structured_intervals',
  free: 'stopwatch_up',
  navy_seal: 'stopwatch_up',
  multi_event: 'multi_stage',
});

export function getDefaultTimerStrategyForProtocol(
  protocolKind: MetconProtocolKind
): MetconTimerStrategy {
  return PROTOCOL_DEFAULT_TIMER_STRATEGY[protocolKind];
}

function isPositiveFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function isNonNegativeFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

/**
 * Validates repetition schemes without flattening descending/pyramid/ladder sequences.
 */
export function validateRepScheme(
  repScheme: MetconRepScheme,
  blockRounds: number | undefined,
  movementsCount: number
): readonly string[] {
  const errors: string[] = [];

  if (repScheme.kind === 'constant') {
    if (!isPositiveInteger(repScheme.rounds)) {
      errors.push('repScheme.rounds deve essere un intero >= 1 per schema costante.');
    }
    if (
      repScheme.repsPerRound !== undefined &&
      !isPositiveFinite(repScheme.repsPerRound)
    ) {
      errors.push('repScheme.repsPerRound deve essere un numero finito > 0.');
    }
    if (blockRounds !== undefined && blockRounds !== repScheme.rounds) {
      errors.push(
        `Incoerenza tra rounds del blocco (${blockRounds}) e repScheme.rounds (${repScheme.rounds}).`
      );
    }
    return errors;
  }

  if (repScheme.kind === 'sequence') {
    if (!Array.isArray(repScheme.values) || repScheme.values.length === 0) {
      errors.push('repScheme.values deve contenere almeno un valore.');
      return errors;
    }
    for (let i = 0; i < repScheme.values.length; i++) {
      if (!isPositiveFinite(repScheme.values[i])) {
        errors.push(`repScheme.values[${i}] deve essere un numero finito > 0.`);
      }
    }
    if (blockRounds !== undefined && blockRounds !== repScheme.values.length) {
      errors.push(
        `Incoerenza tra rounds del blocco (${blockRounds}) e lunghezza repScheme.values (${repScheme.values.length}).`
      );
    }
    return errors;
  }

  if (repScheme.kind === 'per_movement') {
    if (!isPositiveInteger(repScheme.rounds)) {
      errors.push('repScheme.rounds deve essere un intero >= 1 per schema per_movement.');
    }
    if (blockRounds !== undefined && blockRounds !== repScheme.rounds) {
      errors.push(
        `Incoerenza tra rounds del blocco (${blockRounds}) e repScheme.rounds (${repScheme.rounds}).`
      );
    }
    const entries = Object.entries(repScheme.byMovementIndex);
    if (entries.length === 0) {
      errors.push('repScheme.byMovementIndex deve definire almeno un movimento.');
      return errors;
    }
    for (const [rawIdx, seq] of entries) {
      const idx = Number(rawIdx);
      if (!isNonNegativeInteger(idx) || idx >= movementsCount) {
        errors.push(`Indice movimento "${rawIdx}" fuori intervallo in repScheme.byMovementIndex.`);
        continue;
      }
      if (!Array.isArray(seq) || seq.length !== repScheme.rounds) {
        errors.push(
          `Sequenza repScheme.byMovementIndex[${rawIdx}] deve avere esattamente ${repScheme.rounds} valori.`
        );
        continue;
      }
      for (let i = 0; i < seq.length; i++) {
        if (!isPositiveFinite(seq[i])) {
          errors.push(`repScheme.byMovementIndex[${rawIdx}][${i}] deve essere > 0.`);
        }
      }
    }
    return errors;
  }

  errors.push('Tipo di repScheme non riconosciuto.');
  return errors;
}

export interface ValidateIntervalSequenceOptions {
  /** When true (runtime/persistence), every station must declare a stable non-empty unique `id`. */
  readonly requireStationIds?: boolean;
  /** When true, every movement must specify a valid `prescriptionUnit` and matching numeric field. */
  readonly requireStrictMovementPrescriptions?: boolean;
}

const VALID_PRESCRIPTION_UNITS: ReadonlySet<string> = new Set([
  'ripetizioni',
  'calorie',
  'metri',
  'secondi',
]);

function parseExplicitSecondsFromText(repsOrDist?: string): number | null {
  if (typeof repsOrDist !== 'string') return null;
  const match = /^\s*(\d+(?:[.,]\d+)?)\s*(?:s|sec|secondi)\s*$/i.exec(repsOrDist);
  if (!match) return null;
  const parsed = Number(match[1].replace(',', '.'));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Canonical `includeFinalRest` defaults (D3):
 * - `none`: always `false`
 * - `after_each_station`: `false` (overridable to `true`)
 * - `after_sequence`: `true` (overridable to `false`)
 * - `between_rounds`: always `false` (rests strictly between rounds, never after the last)
 */
export function resolveEffectiveIncludeFinalRest(
  seq: Pick<MetconIntervalSequenceSpec, 'restMode' | 'includeFinalRest'>
): boolean {
  switch (seq.restMode) {
    case 'none':
      return false;
    case 'after_each_station':
      return seq.includeFinalRest === true;
    case 'after_sequence':
      return seq.includeFinalRest !== false;
    case 'between_rounds':
      return false;
  }
}

function validateStationMovementPrescription(
  mov: MetconMovementItem,
  stationLabel: string,
  movIndex: number,
  completionTrigger: 'duration' | 'prescription',
  requireStrict: boolean,
  errors: string[]
): void {
  const label = `${stationLabel}.movements[${movIndex}]`;
  if (!mov || typeof mov !== 'object') {
    errors.push(`${label}: oggetto movimento non valido.`);
    return;
  }
  if (typeof mov.name !== 'string' || mov.name.trim().length === 0) {
    errors.push(`${label}.name deve essere una stringa non vuota.`);
  }
  if (typeof mov.repsOrDist !== 'string' || mov.repsOrDist.trim().length === 0) {
    errors.push(`${label}.repsOrDist deve essere una stringa non vuota.`);
  }

  const unit = mov.prescriptionUnit;
  if (unit === undefined) {
    if (requireStrict) {
      errors.push(`${label}.prescriptionUnit obbligatoria.`);
    }
    if (
      completionTrigger === 'prescription' &&
      mov.durationSec !== undefined
    ) {
      errors.push(
        `${label}: una stazione a prescrizione non deve dichiarare durationSec implicito.`
      );
    }
    return;
  }

  if (!VALID_PRESCRIPTION_UNITS.has(unit)) {
    errors.push(`${label}.prescriptionUnit non valido (${String(unit)}).`);
    return;
  }

  switch (unit) {
    case 'ripetizioni':
      if (mov.repsNum !== undefined && !isPositiveFinite(mov.repsNum)) {
        errors.push(`${label}.repsNum deve essere un numero finito > 0.`);
      } else if (requireStrict && !isPositiveFinite(mov.repsNum)) {
        errors.push(`${label}.repsNum obbligatorio e > 0 per unità "ripetizioni".`);
      }
      if (
        mov.caloriesKcal !== undefined ||
        mov.distanceMeters !== undefined ||
        mov.durationSec !== undefined
      ) {
        errors.push(`${label}: campi numerici incoerenti con unità "ripetizioni".`);
      }
      break;
    case 'calorie':
      if (mov.caloriesKcal !== undefined && !isPositiveFinite(mov.caloriesKcal)) {
        errors.push(`${label}.caloriesKcal deve essere un numero finito > 0.`);
      } else if (requireStrict && !isPositiveFinite(mov.caloriesKcal)) {
        errors.push(`${label}.caloriesKcal obbligatorio e > 0 per unità "calorie".`);
      }
      if (
        mov.repsNum !== undefined ||
        mov.distanceMeters !== undefined ||
        mov.durationSec !== undefined
      ) {
        errors.push(`${label}: campi numerici incoerenti con unità "calorie".`);
      }
      break;
    case 'metri':
      if (mov.distanceMeters !== undefined && !isPositiveFinite(mov.distanceMeters)) {
        errors.push(`${label}.distanceMeters deve essere un numero finito > 0.`);
      } else if (requireStrict && !isPositiveFinite(mov.distanceMeters)) {
        errors.push(`${label}.distanceMeters obbligatorio e > 0 per unità "metri".`);
      }
      if (
        mov.repsNum !== undefined ||
        mov.caloriesKcal !== undefined ||
        mov.durationSec !== undefined
      ) {
        errors.push(`${label}: campi numerici incoerenti con unità "metri".`);
      }
      break;
    case 'secondi': {
      if (
        mov.repsNum !== undefined ||
        mov.caloriesKcal !== undefined ||
        mov.distanceMeters !== undefined
      ) {
        errors.push(`${label}: campi numerici incoerenti con unità "secondi".`);
      }
      if (completionTrigger === 'prescription') {
        errors.push(
          `${label}: unità "secondi" non coerente con stazione a prescrizione manuale (usare completionTrigger="duration").`
        );
      }
      if (mov.durationSec !== undefined && !isPositiveFinite(mov.durationSec)) {
        errors.push(`${label}.durationSec deve essere un numero finito > 0.`);
      } else if (mov.durationSec !== undefined) {
        const parsedSec = parseExplicitSecondsFromText(mov.repsOrDist);
        if (parsedSec !== null && Math.abs(mov.durationSec - parsedSec) > 1e-6) {
          errors.push(
            `${label}: durationSec (${mov.durationSec}s) non coerente con repsOrDist (${parsedSec}s).`
          );
        }
      } else if (requireStrict && parseExplicitSecondsFromText(mov.repsOrDist) === null) {
        errors.push(
          `${label}: durata in secondi mancante o non interpretabile ("${String(mov.repsOrDist)}").`
        );
      }
      break;
    }
  }
}

/**
 * Validates interval sequence specs according to approved R4 decisions (D1, D2, D3)
 * and rejects contradictory repeat/rest/station configurations.
 */
export function validateIntervalSequence(
  seq: MetconIntervalSequenceSpec,
  options?: ValidateIntervalSequenceOptions
): readonly string[] {
  const errors: string[] = [];
  const requireStationIds = options?.requireStationIds === true;
  const requireStrictMovements = options?.requireStrictMovementPrescriptions === true;

  if (seq.repeatMode !== 'full_sequence' && seq.repeatMode !== 'per_station') {
    errors.push(`intervalSequence.repeatMode non valido: "${String(seq.repeatMode)}".`);
  }
  if (
    seq.restMode !== 'none' &&
    seq.restMode !== 'after_each_station' &&
    seq.restMode !== 'after_sequence' &&
    seq.restMode !== 'between_rounds'
  ) {
    errors.push(`intervalSequence.restMode non valido: "${String(seq.restMode)}".`);
  }

  // D2: per_station + between_rounds is semantically ambiguous and must be rejected.
  if (seq.repeatMode === 'per_station' && seq.restMode === 'between_rounds') {
    errors.push(
      'Combinazione non ammessa: repeatMode="per_station" con restMode="between_rounds" è semanticamente ambigua.'
    );
  }

  if (!isPositiveInteger(seq.rounds)) {
    errors.push('intervalSequence.rounds deve essere un intero >= 1.');
  }
  if (!Array.isArray(seq.stations) || seq.stations.length === 0) {
    errors.push('intervalSequence.stations deve contenere almeno una stazione.');
    return errors;
  }

  const seenOrders = new Set<number>();
  const seenIds = new Set<string>();
  for (let i = 0; i < seq.stations.length; i++) {
    const station = seq.stations[i];
    const stationLabel = `stations[${i}]`;

    if (station.id !== undefined) {
      if (typeof station.id !== 'string' || station.id.trim().length === 0) {
        errors.push(`${stationLabel}.id deve essere una stringa non vuota.`);
      } else if (seenIds.has(station.id.trim())) {
        errors.push(`${stationLabel}.id duplicato ("${station.id.trim()}").`);
      } else {
        seenIds.add(station.id.trim());
      }
    } else if (requireStationIds) {
      errors.push(`${stationLabel}.id obbligatorio e univoco per l'esecuzione runtime.`);
    }

    if (!isNonNegativeInteger(station.order)) {
      errors.push(`${stationLabel}.order deve essere un intero >= 0.`);
    } else if (seenOrders.has(station.order)) {
      errors.push(`${stationLabel}.order duplicato (${station.order}).`);
    } else {
      seenOrders.add(station.order);
    }

    // D1: station.rounds override applies strictly to per_station.
    if (station.rounds !== undefined) {
      if (!isPositiveInteger(station.rounds)) {
        errors.push(`${stationLabel}.rounds deve essere un intero >= 1.`);
      } else if (seq.repeatMode === 'full_sequence') {
        errors.push(
          `${stationLabel}.rounds è consentito solo con repeatMode="per_station".`
        );
      }
    }

    if (!Array.isArray(station.movements) || station.movements.length === 0) {
      errors.push(`${stationLabel}.movements deve contenere almeno un movimento.`);
    }

    if (station.completionTrigger === 'duration') {
      if (!isPositiveFinite(station.workSec)) {
        errors.push(`${stationLabel}.workSec deve essere > 0 per stazione temporizzata.`);
      }
    } else if (station.completionTrigger === 'prescription') {
      if ('workSec' in station && station.workSec !== undefined) {
        errors.push(
          `${stationLabel} a prescrizione non deve dichiarare workSec implicito.`
        );
      }
    } else {
      errors.push(`${stationLabel}.completionTrigger non valido.`);
    }

    if (
      Array.isArray(station.movements) &&
      (station.completionTrigger === 'duration' || station.completionTrigger === 'prescription')
    ) {
      for (let mIdx = 0; mIdx < station.movements.length; mIdx++) {
        validateStationMovementPrescription(
          station.movements[mIdx],
          stationLabel,
          mIdx,
          station.completionTrigger,
          requireStrictMovements,
          errors
        );
      }
    }

    if (station.restAfterSec !== undefined) {
      if (!isNonNegativeFinite(station.restAfterSec)) {
        errors.push(`${stationLabel}.restAfterSec deve essere >= 0.`);
      } else if (seq.restMode !== 'after_each_station' && station.restAfterSec > 0) {
        errors.push(
          `${stationLabel}.restAfterSec > 0 contraddice restMode="${seq.restMode}".`
        );
      }
    }
  }

  if (seq.restAfterSequenceSec !== undefined) {
    if (!isNonNegativeFinite(seq.restAfterSequenceSec)) {
      errors.push('intervalSequence.restAfterSequenceSec deve essere >= 0.');
    } else if (seq.restMode !== 'after_sequence' && seq.restAfterSequenceSec > 0) {
      errors.push(
        `restAfterSequenceSec > 0 contraddice restMode="${seq.restMode}".`
      );
    }
  }

  if (seq.restBetweenRoundsSec !== undefined) {
    if (!isNonNegativeFinite(seq.restBetweenRoundsSec)) {
      errors.push('intervalSequence.restBetweenRoundsSec deve essere >= 0.');
    } else if (seq.restMode !== 'between_rounds' && seq.restBetweenRoundsSec > 0) {
      errors.push(
        `restBetweenRoundsSec > 0 contraddice restMode="${seq.restMode}".`
      );
    }
  }

  if (seq.restMode === 'after_sequence' && !isPositiveFinite(seq.restAfterSequenceSec)) {
    errors.push('restMode="after_sequence" richiede restAfterSequenceSec > 0.');
  }
  if (seq.restMode === 'between_rounds' && !isPositiveFinite(seq.restBetweenRoundsSec)) {
    errors.push('restMode="between_rounds" richiede restBetweenRoundsSec > 0.');
  }
  if (
    seq.restMode === 'after_each_station' &&
    !seq.stations.some(s => isPositiveFinite(s.restAfterSec))
  ) {
    errors.push(
      'restMode="after_each_station" richiede almeno una stazione con restAfterSec > 0.'
    );
  }

  // D3: includeFinalRest rules.
  if (seq.includeFinalRest === true) {
    if (seq.restMode === 'none') {
      errors.push(
        'includeFinalRest=true non è consentito con restMode="none".'
      );
    } else if (seq.restMode === 'between_rounds') {
      errors.push(
        'includeFinalRest=true non è consentito con restMode="between_rounds" (pause solo tra i round, mai dopo l\'ultimo).'
      );
    }
  }

  return errors;
}

/**
 * Validates formal distinction and consistency of the 6 temporal dimensions (D3 / N1).
 * Does NOT invent estimates or physiological coefficients.
 */
export function validateTimingContract(
  timing: MetconTimingContract,
  protocolKind: MetconProtocolKind
): readonly string[] {
  const errors: string[] = [];

  if (!VALID_DURATION_EVALUABILITY_SET.has(timing.durationEvaluability)) {
    errors.push(
      `durationEvaluability non valido: "${String(timing.durationEvaluability)}".`
    );
  }
  if (timing.desiredDurationSec !== undefined && !isPositiveFinite(timing.desiredDurationSec)) {
    errors.push('desiredDurationSec deve essere un numero finito > 0.');
  }
  if (
    timing.prescribedDurationSec !== undefined &&
    !isPositiveFinite(timing.prescribedDurationSec)
  ) {
    errors.push('prescribedDurationSec deve essere un numero finito > 0.');
  }
  if (timing.timeCapSec !== undefined) {
    if (!isPositiveFinite(timing.timeCapSec)) {
      errors.push('timeCapSec deve essere un numero finito > 0.');
    } else if (protocolKind === 'free') {
      errors.push('Un protocollo "free" non deve avere timeCapSec.');
    }
  }
  if (timing.actualElapsedSec !== undefined && !isNonNegativeFinite(timing.actualElapsedSec)) {
    errors.push('actualElapsedSec deve essere un numero finito >= 0.');
  }
  if (timing.estimatedDurationSec !== null) {
    if (!isPositiveFinite(timing.estimatedDurationSec)) {
      errors.push('estimatedDurationSec deve essere null oppure un numero finito > 0.');
    } else if (timing.durationEvaluability === 'not_evaluable') {
      errors.push(
        'estimatedDurationSec non deve contenere un valore numerico quando durationEvaluability="not_evaluable".'
      );
    }
  }

  return errors;
}

/**
 * Pure classifier returning the canonical `durationEvaluability` solely from
 * explicit temporal fields already present in blocks/stations/movements.
 * Never invents rep-speed estimates or confidence percentages.
 */
export function evaluateDurationEvaluability(
  workout: Pick<MetconDomainWorkout, 'protocolKind' | 'blocks' | 'timing'>
): MetconDurationEvaluability {
  if (workout.protocolKind === 'tabata') {
    return isPositiveFinite(workout.timing.prescribedDurationSec) ||
      workout.blocks.some(b => isPositiveFinite(b.prescribedDurationSec) || isPositiveInteger(b.rounds))
      ? 'evaluable'
      : 'not_evaluable';
  }

  if (workout.blocks.length === 0) {
    return 'not_evaluable';
  }

  let totalUnits = 0;
  let timedUnits = 0;

  for (const block of workout.blocks) {
    if (block.intervalSequence) {
      for (const station of block.intervalSequence.stations) {
        totalUnits++;
        if (station.completionTrigger === 'duration' && isPositiveFinite(station.workSec)) {
          timedUnits++;
        }
      }
      continue;
    }

    if (block.movements.length > 0) {
      for (const mov of block.movements) {
        totalUnits++;
        if (mov.prescriptionUnit === 'secondi' && isPositiveFinite(mov.durationSec)) {
          timedUnits++;
        }
      }
    } else if (isPositiveFinite(block.prescribedDurationSec)) {
      totalUnits++;
      timedUnits++;
    }
  }

  if (totalUnits === 0 || timedUnits === 0) {
    return isPositiveFinite(workout.timing.prescribedDurationSec) &&
      (workout.protocolKind === 'amrap' || workout.protocolKind === 'rounds_cap')
      ? 'not_evaluable'
      : 'not_evaluable';
  }

  return timedUnits === totalUnits ? 'evaluable' : 'partially_evaluable';
}

function validateBlockStructurally(block: MetconWorkoutBlock, index: number): string[] {
  const errors: string[] = [];
  const prefix = `blocks[${index}]`;

  if (!isNonNegativeInteger(block.order)) {
    errors.push(`${prefix}.order deve essere un intero >= 0.`);
  }
  if (!VALID_PROTOCOL_KIND_SET.has(block.protocolKind)) {
    errors.push(`${prefix}.protocolKind non valido: "${String(block.protocolKind)}".`);
  }

  if (block.rounds !== undefined && !isPositiveInteger(block.rounds)) {
    errors.push(`${prefix}.rounds deve essere un intero >= 1.`);
  }
  if (block.restAfterBlockSec !== undefined && !isNonNegativeFinite(block.restAfterBlockSec)) {
    errors.push(`${prefix}.restAfterBlockSec deve essere >= 0.`);
  }
  if (block.emomMode !== undefined && block.protocolKind !== 'emom') {
    errors.push(`${prefix}.emomMode è consentito solo per blocchi "emom".`);
  }
  if (block.emomIntervalSec !== undefined) {
    if (block.protocolKind !== 'emom') {
      errors.push(`${prefix}.emomIntervalSec è consentito solo per blocchi "emom".`);
    } else if (!isPositiveFinite(block.emomIntervalSec)) {
      errors.push(`${prefix}.emomIntervalSec deve essere > 0.`);
    }
  }

  if (block.protocolKind === 'rounds_for_time') {
    const hasValidRftRounds = isPositiveInteger(block.rounds) && block.rounds >= 2;
    const hasValidScheme =
      block.repScheme !== undefined &&
      ((block.repScheme.kind === 'constant' && block.repScheme.rounds >= 2) ||
        (block.repScheme.kind === 'sequence' && block.repScheme.values.length >= 2) ||
        (block.repScheme.kind === 'per_movement' && block.repScheme.rounds >= 2));
    if (!hasValidRftRounds && !hasValidScheme) {
      errors.push(
        `${prefix}: protocollo "rounds_for_time" richiede almeno 2 round espliciti o uno repScheme con >= 2 livelli.`
      );
    }
  }

  if (block.intervalSequence) {
    const seqErrors = validateIntervalSequence(block.intervalSequence);
    for (const err of seqErrors) {
      errors.push(`${prefix}.${err}`);
    }
  } else if (!Array.isArray(block.movements) || block.movements.length === 0) {
    errors.push(`${prefix} deve avere movements non vuoti oppure intervalSequence.`);
  }

  if (block.repScheme) {
    const schemeMovCount = block.intervalSequence
      ? block.intervalSequence.stations.reduce((acc, s) => acc + s.movements.length, 0)
      : block.movements.length;
    const schemeErrors = validateRepScheme(block.repScheme, block.rounds, schemeMovCount);
    for (const err of schemeErrors) {
      errors.push(`${prefix}.${err}`);
    }
  }

  return errors;
}

/**
 * Evaluates the 3 independent validation axes (X1) for a domain workout contract.
 * `durationEvaluability === 'not_evaluable'` never causes `canAccept = false`.
 */
export function validateDomainWorkoutContracts(
  workout: MetconDomainWorkout
): MetconDomainValidationReport {
  const structuralErrors: string[] = [];
  const temporalViolations: string[] = [];

  if (typeof workout.title !== 'string' || workout.title.trim().length === 0) {
    structuralErrors.push('title mancante o vuoto.');
  }
  if (!VALID_PROTOCOL_KIND_SET.has(workout.protocolKind)) {
    structuralErrors.push(`protocolKind non riconosciuto: "${String(workout.protocolKind)}".`);
  }
  if (!Array.isArray(workout.blocks) || workout.blocks.length === 0) {
    structuralErrors.push('blocks deve contenere almeno un blocco.');
  } else {
    const seenOrders = new Set<number>();
    for (let i = 0; i < workout.blocks.length; i++) {
      const b = workout.blocks[i];
      if (isNonNegativeInteger(b.order)) {
        if (seenOrders.has(b.order)) {
          structuralErrors.push(`blocks[${i}].order duplicato (${b.order}).`);
        } else {
          seenOrders.add(b.order);
        }
      }
      structuralErrors.push(...validateBlockStructurally(b, i));
    }
  }

  if (workout.protocolKind === 'rounds_for_time' && Array.isArray(workout.blocks)) {
    const hasRftBlock = workout.blocks.some(
      b => b.protocolKind === 'rounds_for_time'
    );
    if (!hasRftBlock) {
      structuralErrors.push(
        'Workout "rounds_for_time" deve preservare almeno un blocco con protocolKind="rounds_for_time".'
      );
    }
  }

  const timingErrors = validateTimingContract(workout.timing, workout.protocolKind);
  structuralErrors.push(...timingErrors);

  // Temporal feasibility (Axis 2): checks protocol timing invariants only.
  let hasApplicableTemporalRule = false;
  if (
    workout.protocolKind === 'amrap' ||
    workout.protocolKind === 'rounds_cap' ||
    workout.protocolKind === 'emom' ||
    workout.protocolKind === 'tabata' ||
    workout.protocolKind === 'interval'
  ) {
    hasApplicableTemporalRule = true;
  }

  for (let i = 0; i < workout.blocks.length; i++) {
    const block = workout.blocks[i];
    if (block.protocolKind === 'emom' && isPositiveFinite(block.emomIntervalSec)) {
      hasApplicableTemporalRule = true;
      const mode = block.emomMode ?? 'alternating_station';
      const availableSec =
        mode === 'all_movements' && block.movements.length > 0
          ? block.emomIntervalSec
          : block.emomIntervalSec;
      let allMovsSum = 0;
      for (const mov of block.movements) {
        if (mov.prescriptionUnit === 'secondi' && isPositiveFinite(mov.durationSec)) {
          if (mode === 'alternating_station' && mov.durationSec > availableSec) {
            temporalViolations.push(
              `blocks[${i}]: movimento "${mov.name}" (${mov.durationSec}s) supera intervallo EMOM (${availableSec}s).`
            );
          }
          allMovsSum += mov.durationSec;
        }
      }
      if (mode === 'all_movements' && allMovsSum > availableSec) {
        temporalViolations.push(
          `blocks[${i}]: somma durate in EMOM all_movements (${allMovsSum}s) supera intervallo (${availableSec}s).`
        );
      }
    }
    if (block.intervalSequence) {
      hasApplicableTemporalRule = true;
      for (let sIdx = 0; sIdx < block.intervalSequence.stations.length; sIdx++) {
        const station = block.intervalSequence.stations[sIdx];
        if (station.completionTrigger === 'duration' && isPositiveFinite(station.workSec)) {
          let timedMovSum = 0;
          for (const mov of station.movements) {
            if (mov.prescriptionUnit === 'secondi' && isPositiveFinite(mov.durationSec)) {
              if (mov.durationSec > station.workSec) {
                temporalViolations.push(
                  `blocks[${i}].stations[${sIdx}]: movimento "${mov.name}" (${mov.durationSec}s) supera workSec della stazione (${station.workSec}s).`
                );
              }
              timedMovSum += mov.durationSec;
            }
          }
          if (timedMovSum > station.workSec) {
            temporalViolations.push(
              `blocks[${i}].stations[${sIdx}]: somma durate movimenti (${timedMovSum}s) supera workSec della stazione (${station.workSec}s).`
            );
          }
        }
      }
    }
    if (block.timeCapSec !== undefined && !isPositiveFinite(block.timeCapSec)) {
      hasApplicableTemporalRule = true;
      temporalViolations.push(`blocks[${i}]: timeCapSec deve essere > 0.`);
    }
    if (block.prescribedDurationSec !== undefined && !isPositiveFinite(block.prescribedDurationSec)) {
      hasApplicableTemporalRule = true;
      temporalViolations.push(`blocks[${i}]: prescribedDurationSec deve essere > 0.`);
    }
  }

  const structuralValidity: MetconStructuralValidationResult = Object.freeze({
    ok: structuralErrors.length === 0,
    errors: Object.freeze(structuralErrors),
  });

  const temporalFeasibility: MetconTemporalFeasibilityResult = Object.freeze({
    status:
      temporalViolations.length > 0
        ? 'not_feasible'
        : hasApplicableTemporalRule
          ? 'feasible'
          : 'not_applicable',
    violations: Object.freeze(temporalViolations),
  });

  const durationEvaluability = evaluateDurationEvaluability(workout);

  return Object.freeze({
    structuralValidity,
    temporalFeasibility,
    durationEvaluability,
    canAccept: structuralValidity.ok && temporalFeasibility.status !== 'not_feasible',
  });
}

export interface CompletionResolutionInput {
  readonly protocolKind: MetconProtocolKind;
  readonly timerOutcome: MetconTimerOutcome;
  readonly roundsCompleted?: number;
  readonly targetRounds?: number;
  readonly partialReps?: number;
  readonly missingVolumeKnown?: boolean;
  readonly userConfirmedComplete?: boolean;
  readonly stationResults?: readonly MetconIntervalStationResult[];
}

/**
 * Pure completion contract resolver enforcing D2 & N2 (plus R4 interval D4):
 * - Timer expiry alone NEVER produces `completed`.
 * - Objective completion yields `completed` (`objective_complete`).
 * - Objective incompleteness yields `partial` (`objective_incomplete`), and CANNOT
 *   be overridden to `completed` by manual user confirmation.
 * - For `interval`, completion derives strictly from `stationResults` (never cursor alone);
 *   any skipped station or pending station after stopping/finishing yields `partial`.
 * - Insufficient evidence yields `unverified` unless explicitly confirmed by the user
 *   (`user_confirmed`, keeping manual confirmation distinct from objective evidence).
 */
export function resolveCompletionOutcome(
  input: CompletionResolutionInput
): MetconCompletionRecord {
  const {
    protocolKind,
    timerOutcome,
    roundsCompleted,
    targetRounds,
    partialReps,
    missingVolumeKnown = false,
    userConfirmedComplete = false,
    stationResults,
  } = input;

  if (protocolKind === 'interval' && Array.isArray(stationResults) && stationResults.length > 0) {
    const anySkipped = stationResults.some(s => s.status === 'skipped');
    const anyPending = stationResults.some(s => s.status === 'pending');
    const allCompleted = stationResults.every(
      s => s.status === 'completed_by_timer' || s.status === 'confirmed_manual'
    );
    const anyCompleted = stationResults.some(
      s => s.status === 'completed_by_timer' || s.status === 'confirmed_manual'
    );

    const intervalObjectiveIncomplete =
      missingVolumeKnown ||
      anySkipped ||
      (anyPending &&
        (anyCompleted ||
          timerOutcome === 'interrupted' ||
          timerOutcome === 'protocol_finished' ||
          timerOutcome === 'time_cap_reached'));

    const intervalObjectiveComplete = allCompleted && !missingVolumeKnown;

    let completionState: MetconCompletionState;
    let evidenceKind: MetconCompletionEvidenceKind;
    let manualConfirmationApplied = false;
    let confirmationRejectedReason: string | undefined;

    if (intervalObjectiveIncomplete) {
      completionState = 'partial';
      evidenceKind = 'objective_incomplete';
      if (userConfirmedComplete) {
        confirmationRejectedReason = anySkipped
          ? 'Conferma manuale rifiutata: una o più stazioni risultano saltate.'
          : 'Conferma manuale rifiutata: una o più stazioni risultano ancora pendenti.';
      }
    } else if (intervalObjectiveComplete) {
      completionState = 'completed';
      evidenceKind = 'objective_complete';
    } else if (userConfirmedComplete) {
      completionState = 'completed';
      evidenceKind = 'user_confirmed';
      manualConfirmationApplied = true;
    } else {
      completionState = 'unverified';
      evidenceKind = 'insufficient_evidence';
    }

    return Object.freeze({
      timerOutcome,
      completionState,
      evidenceKind,
      manualConfirmationApplied,
      ...(confirmationRejectedReason ? { confirmationRejectedReason } : {}),
      stationResults: Object.freeze(stationResults.map(s => Object.freeze({ ...s }))),
    });
  }

  const hasRoundsTarget = isPositiveInteger(targetRounds);
  const hasRoundsCompleted = isNonNegativeFinite(roundsCompleted);
  const hasPositiveWork =
    (hasRoundsCompleted && roundsCompleted > 0) ||
    (isNonNegativeFinite(partialReps) && partialReps > 0);

  const isTaskBased =
    protocolKind === 'for_time' ||
    protocolKind === 'rounds_for_time' ||
    protocolKind === 'navy_seal' ||
    protocolKind === 'multi_event';

  const hasObjectiveRoundTarget =
    (isTaskBased || protocolKind === 'rounds_cap') &&
    hasRoundsTarget &&
    hasRoundsCompleted;

  const objectiveIncomplete =
    missingVolumeKnown ||
    (hasObjectiveRoundTarget && roundsCompleted < targetRounds);

  const objectiveComplete =
    hasObjectiveRoundTarget && roundsCompleted >= targetRounds && !missingVolumeKnown;

  let completionState: MetconCompletionState;
  let evidenceKind: MetconCompletionEvidenceKind;
  let manualConfirmationApplied = false;
  let confirmationRejectedReason: string | undefined;
  let finishedBeforeCap: boolean | undefined;

  if (objectiveIncomplete) {
    completionState = 'partial';
    evidenceKind = 'objective_incomplete';
    if ((isTaskBased || protocolKind === 'rounds_cap') && timerOutcome === 'time_cap_reached') {
      finishedBeforeCap = false;
    }
    if (userConfirmedComplete) {
      confirmationRejectedReason =
        'Conferma manuale rifiutata: il volume obiettivo risulta oggettivamente incompleto.';
    }
  } else if (objectiveComplete) {
    completionState = 'completed';
    evidenceKind = 'objective_complete';
    if (isTaskBased) {
      finishedBeforeCap = timerOutcome !== 'time_cap_reached';
    }
  } else if (
    protocolKind === 'amrap' &&
    timerOutcome === 'protocol_finished' &&
    hasPositiveWork
  ) {
    completionState = 'completed';
    evidenceKind = 'objective_complete';
  } else if (userConfirmedComplete) {
    completionState = 'completed';
    evidenceKind = 'user_confirmed';
    manualConfirmationApplied = true;
  } else {
    completionState = 'unverified';
    evidenceKind = 'insufficient_evidence';
  }

  return Object.freeze({
    timerOutcome,
    completionState,
    evidenceKind,
    manualConfirmationApplied,
    ...(confirmationRejectedReason ? { confirmationRejectedReason } : {}),
    ...(roundsCompleted !== undefined ? { roundsCompleted } : {}),
    ...(targetRounds !== undefined ? { targetRounds } : {}),
    ...(partialReps !== undefined ? { partialReps } : {}),
    ...(finishedBeforeCap !== undefined ? { finishedBeforeCap } : {}),
  });
}

/**
 * Strictly read-only compatibility mapper from the legacy 6-value type union
 * to the new `MetconProtocolKind`.
 * Never mutates persisted records and never infers `rounds_for_time` silently
 * from a legacy `for_time` record unless explicitly flagged.
 */
export function mapLegacyMetconTypeReadOnly(
  legacyType: LegacyMetconProtocolType,
  options?: { readonly isExplicitRoundBasedTemplate?: boolean }
): MetconProtocolKind {
  if (legacyType === 'for_time' && options?.isExplicitRoundBasedTemplate === true) {
    return 'rounds_for_time';
  }
  return legacyType;
}
