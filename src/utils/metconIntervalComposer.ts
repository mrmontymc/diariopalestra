/**
 * Pure deterministic INTERVAL sequence composer (M.4.3.4-R5.2.1).
 *
 * Strictly independent of React, UI, DOM, timers, storage, backup, network,
 * `Math.random()`, and `metconGenerator.ts` pipeline wiring.
 *
 * Enforces approved decisions DD-R5.2-01 .. DD-R5.2-08:
 * - DD-R5.2-01: Explicit rests only (`restMode: 'none'` default; zero invented rests).
 * - DD-R5.2-02: Explicit `'interval'` format compatibility (`allowedFormats` & `specific_formats_only`).
 * - DD-R5.2-03: Consumes isolated `MetconIntervalOptions` contract.
 * - DD-R5.2-04: Configurable unit selection (`timed_if_available` | `prescription_only` | `timed_only`),
 *               zero arbitrary unit conversions.
 * - DD-R5.2-05: Canonical `desiredDurationSec` (distinct from `timeCapSec`), exact match only
 *               on 100% evaluable sequences, no `Math.round()` forcing, explicit error if missing
 *               both rounds and `desiredDurationSec`.
 * - DD-R5.2-06: No sentinel `0` for unknown/absent temporal values (`null` in summary/report,
 *               omitted/`undefined` on `MetconTimingContract`).
 * - DD-R5.2-07: Minimal `power_sprint` / `short_burst_high_rest` diagnostic without W:R ratios.
 * - DD-R5.2-08: Discriminated `IntervalTemporalFeasibilityReport` without duplicating
 *               `MetconTimingContract` fields; `isCertifiedFeasible` strictly `false` when
 *               `status !== 'evaluable'` or hard violations exist.
 */

import type {
  MetconIntervalDurationSummary,
  MetconIntervalSequenceSpec,
  MetconStation,
  MetconTimingContract,
} from '../types/metconDomain';
import type {
  ConditioningProfileRuleSet,
  IntervalProfileCoherenceDiagnostic,
  IntervalTemporalFeasibilityReport,
  MetconIntensityLevel,
  MetconIntervalOptions,
  MetconIntervalPrescriptionUnitMode,
} from '../types/metconEngine';
import type {
  ExerciseVariant,
  MetconEligibilityRestriction,
  MetconEligibilityStatus,
  MetconGenerationMetadata,
  MetconMovementItem,
  MetconMovementLaterality,
  MetconPrescriptionRange,
  MetconPrescriptionUnit,
  MetconProtocolType,
  MovementPattern,
} from '../types/workout';
import {
  buildIntervalExecutionPlan,
  type IntervalExecutionPlan,
} from './intervalEngine';
import { formatPrescriptionLabel } from './metconCandidateAdapter';
import { getEvenIntegersInRange, requiresEvenRepCount } from './metconCatalog';
import { validateIntervalSequence } from './metconDomainContracts';
import { evaluateProtocolDurationContract } from './metconDurationPolicy';
import {
  createMulberry32Prng,
  hashSeedToUint32,
  normalizeGeneratorSeed,
} from './metconSeed';
import { buildMetconMovementSemanticSnapshot } from './metconSemanticSnapshot';

export type IntervalComposerErrorCode =
  | 'invalid_composer_input'
  | 'candidate_incompatible'
  | 'prescription_unit_unavailable'
  | 'missing_rounds_or_duration'
  | 'station_composition_failed'
  | 'unsupported_temporal_target'
  | 'interval_plan_validation_failed'
  | 'profile_format_incompatibility';

export type IntervalStationOrderingApplied =
  | 'pattern_alternated'
  | 'canonical_fallback'
  | 'explicit_order';

export interface IntervalComposerCandidate {
  readonly variantId: string;
  readonly name: string;
  readonly primaryPattern: MovementPattern;
  readonly prescriptions: readonly MetconPrescriptionRange[];
  readonly isCardio?: boolean;
  readonly allowedFormats?: readonly MetconProtocolType[];
  readonly eligibility?: MetconEligibilityStatus;
  readonly eligibilityRestrictions?: readonly MetconEligibilityRestriction[];
  readonly note?: string;
  readonly laterality?: MetconMovementLaterality;
  readonly movement?: MetconMovementItem;
  readonly variant?: ExerciseVariant;
}

export interface IntervalComposerInput {
  readonly functionalCandidates: readonly IntervalComposerCandidate[];
  readonly cardioCandidates?: readonly IntervalComposerCandidate[];
  readonly seed: string | number;
  readonly options?: MetconIntervalOptions;
  readonly profile?: ConditioningProfileRuleSet | null;
  readonly intensity?: MetconIntensityLevel | null;
  readonly sourceVariants?: readonly ExerciseVariant[];
  readonly generationMetadata?: MetconGenerationMetadata;
  readonly preserveInputOrder?: boolean;
  readonly allowCardioOnly?: boolean;
}

export interface IntervalComposerSuccess {
  readonly ok: true;
  readonly intervalSequence: MetconIntervalSequenceSpec;
  readonly executionPlan: IntervalExecutionPlan;
  readonly durationSummary: MetconIntervalDurationSummary;
  readonly timingContract: MetconTimingContract;
  readonly temporalFeasibility: IntervalTemporalFeasibilityReport;
  readonly stationOrderingApplied: IntervalStationOrderingApplied;
  readonly profileCoherenceDiagnostic?: IntervalProfileCoherenceDiagnostic;
  readonly generationMetadata?: MetconGenerationMetadata;
  readonly diagnostics: readonly string[];
}

export interface IntervalComposerFailure {
  readonly ok: false;
  readonly code: IntervalComposerErrorCode;
  readonly error: string;
  readonly errors: readonly string[];
  readonly diagnostics: readonly string[];
}

export type IntervalComposerResult =
  | IntervalComposerSuccess
  | IntervalComposerFailure;

const FLOAT_EPSILON = 1e-6;
const MAX_EXACT_PERMUTATION_STATIONS = 6;
const MAX_ROUNDS_SEARCH = 10_000;

const VALID_REPEAT_MODES = new Set(['full_sequence', 'per_station']);
const VALID_REST_MODES = new Set([
  'none',
  'after_each_station',
  'after_sequence',
  'between_rounds',
]);
const VALID_UNIT_MODES = new Set<MetconIntervalPrescriptionUnitMode>([
  'timed_if_available',
  'prescription_only',
  'timed_only',
]);

const UNIT_PRIORITY_BY_MODE: Readonly<
  Record<MetconIntervalPrescriptionUnitMode, readonly MetconPrescriptionUnit[]>
> = Object.freeze({
  timed_if_available: Object.freeze<MetconPrescriptionUnit[]>([
    'secondi',
    'ripetizioni',
    'metri',
    'calorie',
  ]),
  prescription_only: Object.freeze<MetconPrescriptionUnit[]>([
    'ripetizioni',
    'metri',
    'calorie',
  ]),
  timed_only: Object.freeze<MetconPrescriptionUnit[]>(['secondi']),
});

const REQUIRED_GENERATION_METADATA_KEYS = new Set([
  'engine',
  'rulesVersion',
  'seed',
  'seedOrigin',
  'catalogFingerprint',
]);

function compareAscii(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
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

function fail(
  code: IntervalComposerErrorCode,
  errors: readonly string[],
  diagnostics: readonly string[] = []
): IntervalComposerFailure {
  const cleanErrors = errors.length > 0 ? errors : [code];
  return Object.freeze({
    ok: false,
    code,
    error: cleanErrors[0],
    errors: Object.freeze([...cleanErrors]),
    diagnostics: Object.freeze([...diagnostics]),
  });
}

function freezeDeep<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Object.isFrozen(value)) {
    return value;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      freezeDeep(item);
    }
    return Object.freeze(value);
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    freezeDeep(record[key]);
  }
  return Object.freeze(value);
}

function validateGenerationMetadata(
  metadata: unknown
): readonly string[] {
  if (!isPlainObject(metadata)) {
    return ['generationMetadata deve essere un oggetto valido.'];
  }
  const errors: string[] = [];
  const keys = Object.keys(metadata);
  for (const key of keys) {
    if (!REQUIRED_GENERATION_METADATA_KEYS.has(key)) {
      errors.push(`generationMetadata contiene campo non ammesso "${key}".`);
    }
  }
  for (const reqKey of REQUIRED_GENERATION_METADATA_KEYS) {
    if (!(reqKey in metadata)) {
      errors.push(`generationMetadata.${reqKey} mancante.`);
    }
  }
  if (metadata.engine !== 'irontrack_metcon_generator') {
    errors.push(
      'generationMetadata.engine deve essere "irontrack_metcon_generator".'
    );
  }
  if (
    typeof metadata.rulesVersion !== 'string' ||
    metadata.rulesVersion.trim().length === 0
  ) {
    errors.push('generationMetadata.rulesVersion deve essere una stringa non vuota.');
  }
  if (typeof metadata.seed !== 'string' || metadata.seed.trim().length === 0) {
    errors.push('generationMetadata.seed deve essere una stringa non vuota.');
  }
  if (metadata.seedOrigin !== 'auto' && metadata.seedOrigin !== 'explicit') {
    errors.push('generationMetadata.seedOrigin deve essere "auto" o "explicit".');
  }
  if (
    typeof metadata.catalogFingerprint !== 'string' ||
    metadata.catalogFingerprint.trim().length === 0
  ) {
    errors.push(
      'generationMetadata.catalogFingerprint deve essere una stringa non vuota.'
    );
  }
  return errors;
}

function validateCandidateCompatibility(
  candidate: IntervalComposerCandidate
): readonly string[] {
  const errors: string[] = [];
  const label = `Candidato "${candidate.variantId}"`;

  if (candidate.eligibility === 'not_eligible') {
    errors.push(
      `${label}: non eleggibile per la composizione INTERVAL (eligibility="not_eligible").`
    );
  }

  const hasSpecificFormatsOnly =
    Array.isArray(candidate.eligibilityRestrictions) &&
    candidate.eligibilityRestrictions.includes('specific_formats_only');

  if (hasSpecificFormatsOnly) {
    if (
      !Array.isArray(candidate.allowedFormats) ||
      !candidate.allowedFormats.includes('interval')
    ) {
      errors.push(
        `${label}: restrizione "specific_formats_only" richiede "interval" esplicitamente in allowedFormats.`
      );
    }
  } else if (Array.isArray(candidate.allowedFormats)) {
    if (!candidate.allowedFormats.includes('interval')) {
      errors.push(
        `${label}: allowedFormats non include esplicitamente "interval" (nessuna conversione legacy ammessa).`
      );
    }
  }

  return errors;
}

function selectPrescriptionRange(
  candidate: IntervalComposerCandidate,
  mode: MetconIntervalPrescriptionUnitMode
): MetconPrescriptionRange | null {
  const priorities = UNIT_PRIORITY_BY_MODE[mode];
  for (const unit of priorities) {
    const match = candidate.prescriptions.find(p => p.unit === unit);
    if (match) {
      return match;
    }
  }
  return null;
}

function selectDeterministicPrescriptionValue(
  range: MetconPrescriptionRange,
  rng: () => number,
  laterality?: MetconMovementLaterality
): number | null {
  if (!isPositiveFinite(range.min) || !isPositiveFinite(range.max)) {
    return null;
  }
  if (range.min > range.max) {
    return null;
  }
  if (requiresEvenRepCount(laterality, range.unit)) {
    const evens = getEvenIntegersInRange(range.min, range.max);
    if (evens.length === 0) {
      return null;
    }
    const offset = Math.min(evens.length - 1, Math.floor(rng() * evens.length));
    return evens[offset];
  }
  if (Math.abs(range.max - range.min) <= FLOAT_EPSILON) {
    return range.min;
  }
  const intMin = Math.ceil(range.min - FLOAT_EPSILON);
  const intMax = Math.floor(range.max + FLOAT_EPSILON);
  if (intMin <= intMax && intMin >= 1) {
    const span = intMax - intMin + 1;
    const offset = Math.floor(rng() * span);
    return Math.min(intMax, intMin + offset);
  }
  // Fallback when min < max lies strictly between consecutive integers.
  return range.min;
}

function buildMovementItem(params: {
  candidate: IntervalComposerCandidate;
  unit: MetconPrescriptionUnit;
  value: number;
  sourceVariants?: readonly ExerciseVariant[];
}): MetconMovementItem {
  const { candidate, unit, value, sourceVariants } = params;
  const label = formatPrescriptionLabel(unit, value);
  const baseMovement = candidate.movement;

  const note =
    baseMovement?.note !== undefined
      ? baseMovement.note
      : candidate.note !== undefined
        ? candidate.note
        : undefined;

  const existingSnapshot = baseMovement?.semanticSnapshot;
  const resolvedSnapshot =
    existingSnapshot !== undefined
      ? existingSnapshot
      : sourceVariants !== undefined
        ? buildMetconMovementSemanticSnapshot({
            variantId: candidate.variantId,
            name: candidate.name,
            variants: sourceVariants,
          })
        : undefined;

  const item: MetconMovementItem = {
    variantId: candidate.variantId,
    name: baseMovement?.name ?? candidate.name,
    repsOrDist: label,
    prescriptionUnit: unit,
    ...(unit === 'ripetizioni' ? { repsNum: value } : {}),
    ...(unit === 'calorie' ? { caloriesKcal: value } : {}),
    ...(unit === 'metri' ? { distanceMeters: value } : {}),
    ...(unit === 'secondi' ? { durationSec: value } : {}),
    ...(baseMovement?.weightKg !== undefined
      ? { weightKg: baseMovement.weightKg }
      : {}),
    ...(note !== undefined ? { note } : {}),
    ...(resolvedSnapshot !== undefined
      ? { semanticSnapshot: resolvedSnapshot }
      : {}),
  };

  return item;
}

function countAdjacentPatternCollisions(
  order: readonly IntervalComposerCandidate[],
  checkWrapAround: boolean
): number {
  if (order.length <= 1) return 0;
  let collisions = 0;
  for (let i = 0; i < order.length - 1; i++) {
    if (order[i].primaryPattern === order[i + 1].primaryPattern) {
      collisions += 1;
    }
  }
  if (checkWrapAround && order[order.length - 1].primaryPattern === order[0].primaryPattern) {
    collisions += 1;
  }
  return collisions;
}

function compareCandidateOrdersLex(
  a: readonly IntervalComposerCandidate[],
  b: readonly IntervalComposerCandidate[]
): number {
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const cmp = compareAscii(a[i].variantId, b[i].variantId);
    if (cmp !== 0) return cmp;
  }
  return a.length - b.length;
}

function orderCandidatesDeterministically(params: {
  inputOrder: readonly IntervalComposerCandidate[];
  canonicalOrder: readonly IntervalComposerCandidate[];
  preserveInputOrder: boolean;
  checkWrapAround: boolean;
}): {
  readonly ordered: readonly IntervalComposerCandidate[];
  readonly applied: IntervalStationOrderingApplied;
} {
  const { inputOrder, canonicalOrder, preserveInputOrder, checkWrapAround } =
    params;

  if (preserveInputOrder) {
    return {
      ordered: [...inputOrder],
      applied: 'explicit_order',
    };
  }

  if (canonicalOrder.length <= 1) {
    return {
      ordered: [...canonicalOrder],
      applied: 'canonical_fallback',
    };
  }

  const distinctPatterns = new Set(canonicalOrder.map(c => c.primaryPattern));
  if (distinctPatterns.size <= 1) {
    return {
      ordered: [...canonicalOrder],
      applied: 'canonical_fallback',
    };
  }

  let bestOrder: IntervalComposerCandidate[] = [...canonicalOrder];
  let bestCollisions = countAdjacentPatternCollisions(bestOrder, checkWrapAround);

  if (canonicalOrder.length <= MAX_EXACT_PERMUTATION_STATIONS) {
    const working: IntervalComposerCandidate[] = [];
    const used = new Array<boolean>(canonicalOrder.length).fill(false);

    const search = (depth: number, runningCollisions: number) => {
      if (runningCollisions > bestCollisions) {
        return;
      }
      if (depth === canonicalOrder.length) {
        const finalCollisions =
          checkWrapAround &&
          working[working.length - 1].primaryPattern === working[0].primaryPattern
            ? runningCollisions + 1
            : runningCollisions;
        if (
          finalCollisions < bestCollisions ||
          (finalCollisions === bestCollisions &&
            compareCandidateOrdersLex(working, bestOrder) < 0)
        ) {
          bestCollisions = finalCollisions;
          bestOrder = [...working];
        }
        return;
      }

      for (let i = 0; i < canonicalOrder.length; i++) {
        if (used[i]) continue;
        const next = canonicalOrder[i];
        const addCollision =
          depth > 0 && working[depth - 1].primaryPattern === next.primaryPattern
            ? 1
            : 0;
        used[i] = true;
        working.push(next);
        search(depth + 1, runningCollisions + addCollision);
        working.pop();
        used[i] = false;
      }
    };

    search(0, 0);
  } else {
    // Deterministic greedy alternation with strict ASCII variantId tie-breaking.
    const remaining = [...canonicalOrder];
    const greedy: IntervalComposerCandidate[] = [remaining.shift()!];

    while (remaining.length > 0) {
      const prevPattern = greedy[greedy.length - 1].primaryPattern;
      const isLast = remaining.length === 1;

      let chosenIdx = 0;
      let chosenPenalty = Number.POSITIVE_INFINITY;

      for (let i = 0; i < remaining.length; i++) {
        const cand = remaining[i];
        let penalty = cand.primaryPattern === prevPattern ? 1 : 0;
        if (
          isLast &&
          checkWrapAround &&
          cand.primaryPattern === greedy[0].primaryPattern
        ) {
          penalty += 1;
        }
        if (penalty < chosenPenalty) {
          chosenPenalty = penalty;
          chosenIdx = i;
        }
      }

      greedy.push(remaining.splice(chosenIdx, 1)[0]);
    }

    const greedyCollisions = countAdjacentPatternCollisions(
      greedy,
      checkWrapAround
    );
    if (
      greedyCollisions < bestCollisions ||
      (greedyCollisions === bestCollisions &&
        compareCandidateOrdersLex(greedy, bestOrder) < 0)
    ) {
      bestCollisions = greedyCollisions;
      bestOrder = greedy;
    }
  }

  const canonicalCollisions = countAdjacentPatternCollisions(
    canonicalOrder,
    checkWrapAround
  );

  const applied: IntervalStationOrderingApplied =
    bestCollisions === 0 || bestCollisions < canonicalCollisions
      ? 'pattern_alternated'
      : 'canonical_fallback';

  return {
    ordered: bestOrder,
    applied,
  };
}

function buildProfileCoherenceDiagnostic(
  profile: ConditioningProfileRuleSet | null | undefined,
  restMode: MetconIntervalSequenceSpec['restMode']
): IntervalProfileCoherenceDiagnostic | undefined {
  if (!profile) return undefined;

  if (
    profile.id !== 'power_sprint' &&
    profile.workRestCharacter !== 'short_burst_high_rest'
  ) {
    return undefined;
  }

  if (restMode === 'none') {
    return Object.freeze({
      profileId: profile.id,
      workRestCharacter: profile.workRestCharacter,
      compatibility: 'partial_approximation',
      satisfiesWorkRestCharacter: false,
      summary:
        'Profilo ad alta intensità con recupero elevato applicato a sequenza INTERVAL senza recuperi espliciti.',
      rationale: Object.freeze([
        'DD-R5.2-01/07: il composer non inventa recuperi automatici né impone rapporti W:R obbligatori.',
        'Per soddisfare il carattere del profilo occorre fornire recuperi espliciti.',
      ]),
    });
  }

  return Object.freeze({
    profileId: profile.id,
    workRestCharacter: profile.workRestCharacter,
    compatibility: 'partial_approximation',
    satisfiesWorkRestCharacter: false,
    summary:
      'Sequenza INTERVAL con recuperi espliciti: adeguatezza rispetto al profilo non certificata senza soglie W:R approvate.',
    rationale: Object.freeze([
      'DD-R5.2-07: la validazione avanzata della compatibilità profilo/INTERVAL è rinviata a R5.3.',
      'Nessun rapporto W:R numerico arbitrario viene applicato in R5.2.1.',
    ]),
  });
}

function buildIntervalSequenceSpec(params: {
  stations: readonly MetconStation[];
  repeatMode: MetconIntervalSequenceSpec['repeatMode'];
  restMode: MetconIntervalSequenceSpec['restMode'];
  rounds: number;
  restAfterSequenceSec?: number;
  restBetweenRoundsSec?: number;
  includeFinalRest?: boolean;
}): MetconIntervalSequenceSpec {
  const {
    stations,
    repeatMode,
    restMode,
    rounds,
    restAfterSequenceSec,
    restBetweenRoundsSec,
    includeFinalRest,
  } = params;

  return {
    repeatMode,
    rounds,
    stations,
    restMode,
    ...(restAfterSequenceSec !== undefined ? { restAfterSequenceSec } : {}),
    ...(restBetweenRoundsSec !== undefined ? { restBetweenRoundsSec } : {}),
    ...(includeFinalRest !== undefined ? { includeFinalRest } : {}),
  };
}

/**
 * Pure, deterministic composer transforming validated candidates + explicit options
 * into a runtime-compatible `MetconIntervalSequenceSpec`, execution plan, duration summary,
 * 6-field `MetconTimingContract`, and `IntervalTemporalFeasibilityReport`.
 */
export function composeIntervalSequence(
  input: IntervalComposerInput
): IntervalComposerResult {
  const diagnostics: string[] = [];

  if (!isPlainObject(input)) {
    return fail('invalid_composer_input', [
      'Input del composer INTERVAL non valido.',
    ]);
  }

  // Validate seed strictly without invoking `generateAutoSeed()`.
  if (input.seed === undefined) {
    return fail('invalid_composer_input', [
      'Seed esplicito obbligatorio nel composer puro INTERVAL (nessuna generazione casuale).',
    ]);
  }
  const normalizedSeedRes = normalizeGeneratorSeed(input.seed);
  if (!normalizedSeedRes.ok) {
    return fail('invalid_composer_input', [normalizedSeedRes.error]);
  }
  const normalizedSeed = normalizedSeedRes.seed;

  // Validate optional generationMetadata against exact 5-field contract.
  if (input.generationMetadata !== undefined) {
    const metaErrors = validateGenerationMetadata(input.generationMetadata);
    if (metaErrors.length > 0) {
      return fail('invalid_composer_input', metaErrors);
    }
  }

  // Validate optional allowCardioOnly flag (strictly opt-in, default false).
  if (
    input.allowCardioOnly !== undefined &&
    typeof input.allowCardioOnly !== 'boolean'
  ) {
    return fail('invalid_composer_input', [
      'allowCardioOnly deve essere un booleano quando specificato.',
    ]);
  }
  const allowCardioOnly = input.allowCardioOnly === true;

  // Validate functional / cardio candidate lists.
  if (!Array.isArray(input.functionalCandidates)) {
    return fail('station_composition_failed', [
      'functionalCandidates deve essere un array.',
    ]);
  }
  const cardioCandidates =
    input.cardioCandidates === undefined ? [] : input.cardioCandidates;
  if (!Array.isArray(cardioCandidates)) {
    return fail('invalid_composer_input', [
      'cardioCandidates deve essere un array quando specificato.',
    ]);
  }

  const isMonoCardio = input.functionalCandidates.length === 0;
  if (isMonoCardio) {
    if (cardioCandidates.length === 0) {
      return fail('station_composition_failed', [
        'Specificare almeno un candidato funzionale o cardio valido.',
      ]);
    }
    if (!allowCardioOnly) {
      return fail('station_composition_failed', [
        'functionalCandidates deve contenere almeno un candidato (mono-cardio consentito solo con allowCardioOnly=true).',
      ]);
    }
  }

  const allInputCandidates: IntervalComposerCandidate[] = [
    ...input.functionalCandidates,
    ...cardioCandidates,
  ];
  const seenVariantIds = new Set<string>();
  const validationErrors: string[] = [];

  for (let i = 0; i < allInputCandidates.length; i++) {
    const cand = allInputCandidates[i];
    if (!isPlainObject(cand)) {
      validationErrors.push(`Candidato[${i}]: oggetto non valido.`);
      continue;
    }
    if (
      typeof cand.variantId !== 'string' ||
      cand.variantId.trim().length === 0
    ) {
      validationErrors.push(
        `Candidato[${i}].variantId deve essere una stringa non vuota.`
      );
      continue;
    }
    if (typeof cand.name !== 'string' || cand.name.trim().length === 0) {
      validationErrors.push(
        `Candidato "${cand.variantId}".name deve essere una stringa non vuota.`
      );
    }
    if (
      typeof cand.primaryPattern !== 'string' ||
      cand.primaryPattern.trim().length === 0
    ) {
      validationErrors.push(
        `Candidato "${cand.variantId}".primaryPattern mancante.`
      );
    }
    if (!Array.isArray(cand.prescriptions) || cand.prescriptions.length === 0) {
      validationErrors.push(
        `Candidato "${cand.variantId}".prescriptions deve contenere almeno una prescrizione.`
      );
    }
    if (seenVariantIds.has(cand.variantId)) {
      validationErrors.push(
        `Candidato duplicato con variantId "${cand.variantId}".`
      );
    } else {
      seenVariantIds.add(cand.variantId);
    }
    if (isMonoCardio && cand.isCardio !== true) {
      validationErrors.push(
        `Candidato "${cand.variantId}": la composizione mono-cardio richiede candidati cardio validi (isCardio=true).`
      );
    }
  }

  if (validationErrors.length > 0) {
    return fail('invalid_composer_input', validationErrors);
  }

  // DD-R5.2-02: Strict explicit compatibility check for every candidate.
  const compatibilityErrors: string[] = [];
  for (const cand of allInputCandidates) {
    compatibilityErrors.push(...validateCandidateCompatibility(cand));
  }
  if (compatibilityErrors.length > 0) {
    return fail('candidate_incompatible', compatibilityErrors);
  }

  // Validate options object strictly (DD-R5.2-01, DD-R5.2-04, DD-R5.2-05).
  const rawOptions: unknown = input.options ?? {};
  if (!isPlainObject(rawOptions)) {
    return fail('invalid_composer_input', [
      'options deve essere un oggetto quando specificato.',
    ]);
  }
  if ('targetDurationSec' in rawOptions) {
    return fail('invalid_composer_input', [
      'Usare il campo canonico "desiredDurationSec" (alias "targetDurationSec" non ammesso).',
    ]);
  }
  const options: MetconIntervalOptions = input.options ?? {};

  const repeatMode = options.repeatMode ?? 'full_sequence';
  const restMode = options.restMode ?? 'none';
  const unitMode: MetconIntervalPrescriptionUnitMode =
    options.prescriptionUnitMode ?? 'timed_if_available';

  const optionErrors: string[] = [];
  if (!VALID_REPEAT_MODES.has(repeatMode)) {
    optionErrors.push(`repeatMode non valido: "${String(repeatMode)}".`);
  }
  if (!VALID_REST_MODES.has(restMode)) {
    optionErrors.push(`restMode non valido: "${String(restMode)}".`);
  }
  if (!VALID_UNIT_MODES.has(unitMode)) {
    optionErrors.push(
      `prescriptionUnitMode non valido: "${String(unitMode)}".`
    );
  }
  if (repeatMode === 'per_station' && restMode === 'between_rounds') {
    optionErrors.push(
      'Combinazione non ammessa: repeatMode="per_station" con restMode="between_rounds".'
    );
  }
  if (
    options.includeFinalRest !== undefined &&
    typeof options.includeFinalRest !== 'boolean'
  ) {
    optionErrors.push('includeFinalRest deve essere un booleano.');
  }
  if (options.includeFinalRest === true) {
    if (restMode === 'none') {
      optionErrors.push(
        'includeFinalRest=true non è consentito con restMode="none".'
      );
    } else if (restMode === 'between_rounds') {
      optionErrors.push(
        'includeFinalRest=true non è consentito con restMode="between_rounds".'
      );
    }
  }

  if (options.rounds !== undefined && !isPositiveInteger(options.rounds)) {
    optionErrors.push('options.rounds deve essere un intero >= 1.');
  }
  if (
    options.desiredDurationSec !== undefined &&
    !isPositiveFinite(options.desiredDurationSec)
  ) {
    optionErrors.push(
      'options.desiredDurationSec deve essere un numero finito > 0.'
    );
  }
  if (
    options.timeCapSec !== undefined &&
    !isPositiveFinite(options.timeCapSec)
  ) {
    optionErrors.push('options.timeCapSec deve essere un numero finito > 0.');
  }

  // Validate stationRoundsByVariantId.
  const stationRoundsMap = options.stationRoundsByVariantId;
  if (stationRoundsMap !== undefined) {
    if (!isPlainObject(stationRoundsMap)) {
      optionErrors.push(
        'options.stationRoundsByVariantId deve essere un oggetto.'
      );
    } else {
      const entries = Object.entries(stationRoundsMap);
      if (repeatMode === 'full_sequence' && entries.length > 0) {
        optionErrors.push(
          'stationRoundsByVariantId è consentito solo con repeatMode="per_station".'
        );
      }
      for (const [variantId, count] of entries) {
        if (!seenVariantIds.has(variantId)) {
          optionErrors.push(
            `stationRoundsByVariantId contiene variantId sconosciuto "${variantId}".`
          );
        }
        if (!isPositiveInteger(count)) {
          optionErrors.push(
            `stationRoundsByVariantId["${variantId}"] deve essere un intero >= 1.`
          );
        }
      }
    }
  }

  // Validate rest fields (DD-R5.2-01: zero silent fixes).
  if (
    options.restAfterSec !== undefined &&
    !isNonNegativeFinite(options.restAfterSec)
  ) {
    optionErrors.push('options.restAfterSec deve essere un numero finito >= 0.');
  } else if (
    restMode !== 'after_each_station' &&
    options.restAfterSec !== undefined &&
    options.restAfterSec > 0
  ) {
    optionErrors.push(
      `restAfterSec > 0 contraddice restMode="${restMode}".`
    );
  }

  const restAfterMap = options.restAfterByVariantId;
  if (restAfterMap !== undefined) {
    if (!isPlainObject(restAfterMap)) {
      optionErrors.push('options.restAfterByVariantId deve essere un oggetto.');
    } else {
      for (const [variantId, sec] of Object.entries(restAfterMap)) {
        if (!seenVariantIds.has(variantId)) {
          optionErrors.push(
            `restAfterByVariantId contiene variantId sconosciuto "${variantId}".`
          );
        }
        if (!isNonNegativeFinite(sec)) {
          optionErrors.push(
            `restAfterByVariantId["${variantId}"] deve essere un numero finito >= 0.`
          );
        } else if (restMode !== 'after_each_station' && sec > 0) {
          optionErrors.push(
            `restAfterByVariantId["${variantId}"] > 0 contraddice restMode="${restMode}".`
          );
        }
      }
    }
  }

  if (
    options.restAfterSequenceSec !== undefined &&
    !isNonNegativeFinite(options.restAfterSequenceSec)
  ) {
    optionErrors.push(
      'options.restAfterSequenceSec deve essere un numero finito >= 0.'
    );
  } else if (
    restMode !== 'after_sequence' &&
    options.restAfterSequenceSec !== undefined &&
    options.restAfterSequenceSec > 0
  ) {
    optionErrors.push(
      `restAfterSequenceSec > 0 contraddice restMode="${restMode}".`
    );
  }

  if (
    options.restBetweenRoundsSec !== undefined &&
    !isNonNegativeFinite(options.restBetweenRoundsSec)
  ) {
    optionErrors.push(
      'options.restBetweenRoundsSec deve essere un numero finito >= 0.'
    );
  } else if (
    restMode !== 'between_rounds' &&
    options.restBetweenRoundsSec !== undefined &&
    options.restBetweenRoundsSec > 0
  ) {
    optionErrors.push(
      `restBetweenRoundsSec > 0 contraddice restMode="${restMode}".`
    );
  }

  if (
    restMode === 'after_sequence' &&
    !isPositiveFinite(options.restAfterSequenceSec)
  ) {
    optionErrors.push(
      'restMode="after_sequence" richiede restAfterSequenceSec > 0.'
    );
  }
  if (
    restMode === 'between_rounds' &&
    !isPositiveFinite(options.restBetweenRoundsSec)
  ) {
    optionErrors.push(
      'restMode="between_rounds" richiede restBetweenRoundsSec > 0.'
    );
  }

  if (optionErrors.length > 0) {
    return fail('invalid_composer_input', optionErrors);
  }

  // Check per-station rest requirement when restMode === 'after_each_station'.
  const effectiveRestByVariantId = new Map<string, number | undefined>();
  for (const cand of allInputCandidates) {
    const specific = restAfterMap?.[cand.variantId];
    const resolved = specific !== undefined ? specific : options.restAfterSec;
    effectiveRestByVariantId.set(cand.variantId, resolved);
  }
  if (restMode === 'after_each_station') {
    const hasPositiveStationRest = allInputCandidates.some(
      cand => (effectiveRestByVariantId.get(cand.variantId) ?? 0) > 0
    );
    if (!hasPositiveStationRest) {
      return fail('invalid_composer_input', [
        'restMode="after_each_station" richiede almeno una stazione con restAfterSec > 0.',
      ]);
    }
  }

  // DD-R5.2-05: Require either explicit desiredDurationSec OR deterministic rounds.
  const allStationsHaveOverride =
    repeatMode === 'per_station' &&
    stationRoundsMap !== undefined &&
    allInputCandidates.every(
      cand => stationRoundsMap[cand.variantId] !== undefined
    );
  const hasDeterministicRounds =
    options.rounds !== undefined || allStationsHaveOverride;

  if (options.desiredDurationSec === undefined && !hasDeterministicRounds) {
    return fail('missing_rounds_or_duration', [
      'Specificare options.desiredDurationSec oppure round deterministici (options.rounds o stationRoundsByVariantId completo per tutte le stazioni in per_station).',
    ]);
  }

  // Canonicalize candidates before PRNG draws so output is strictly independent of catalog input order.
  const canonicalOrder = [...allInputCandidates].sort((a, b) =>
    compareAscii(a.variantId, b.variantId)
  );
  const rng = createMulberry32Prng(hashSeedToUint32(normalizedSeed));

  const selectedPrescriptionByVariantId = new Map<
    string,
    { readonly unit: MetconPrescriptionUnit; readonly value: number }
  >();
  const unitErrors: string[] = [];

  const sourceVariantById = new Map<string, ExerciseVariant>();
  if (Array.isArray(input.sourceVariants)) {
    for (const v of input.sourceVariants) {
      if (v && typeof v.id === 'string') {
        sourceVariantById.set(v.id, v);
      }
    }
  }

  for (const cand of canonicalOrder) {
    const range = selectPrescriptionRange(cand, unitMode);
    if (!range) {
      unitErrors.push(
        `Candidato "${cand.variantId}": nessuna prescrizione compatibile con prescriptionUnitMode="${unitMode}".`
      );
      continue;
    }
    const effectiveLaterality =
      cand.laterality ??
      cand.variant?.metconMetadata?.laterality ??
      sourceVariantById.get(cand.variantId)?.metconMetadata?.laterality;
    const value = selectDeterministicPrescriptionValue(range, rng, effectiveLaterality);
    if (value === null) {
      unitErrors.push(
        `Candidato "${cand.variantId}": range di prescrizione non valido per unità "${range.unit}".`
      );
      continue;
    }
    selectedPrescriptionByVariantId.set(cand.variantId, {
      unit: range.unit,
      value,
    });
  }

  if (unitErrors.length > 0) {
    return fail('prescription_unit_unavailable', unitErrors);
  }

  // Order stations deterministically (NO general cardio-first bias).
  const checkWrapAround =
    repeatMode === 'full_sequence' && options.rounds !== 1;
  const ordering = orderCandidatesDeterministically({
    inputOrder: allInputCandidates,
    canonicalOrder,
    preserveInputOrder: input.preserveInputOrder === true,
    checkWrapAround,
  });

  // Construct immutable ordered stations with stable deterministic IDs.
  const stations: MetconStation[] = ordering.ordered.map((cand, index) => {
    const chosen = selectedPrescriptionByVariantId.get(cand.variantId)!;
    const movement = buildMovementItem({
      candidate: cand,
      unit: chosen.unit,
      value: chosen.value,
      sourceVariants: input.sourceVariants,
    });
    const stationId = `station_${index}_${cand.variantId}`;
    const restAfterSec = effectiveRestByVariantId.get(cand.variantId);
    const stationRounds =
      repeatMode === 'per_station'
        ? stationRoundsMap?.[cand.variantId]
        : undefined;

    if (chosen.unit === 'secondi') {
      return {
        id: stationId,
        order: index,
        label: cand.name,
        ...(stationRounds !== undefined ? { rounds: stationRounds } : {}),
        completionTrigger: 'duration' as const,
        workSec: chosen.value,
        ...(restAfterSec !== undefined ? { restAfterSec } : {}),
        movements: [movement],
      };
    }

    return {
      id: stationId,
      order: index,
      label: cand.name,
      ...(stationRounds !== undefined ? { rounds: stationRounds } : {}),
      completionTrigger: 'prescription' as const,
      ...(restAfterSec !== undefined ? { restAfterSec } : {}),
      movements: [movement],
    };
  });

  // Resolve rounds and validate desiredDurationSec strictly (DD-R5.2-05).
  let resolvedRounds: number;
  let intervalSequence: MetconIntervalSequenceSpec;
  let executionPlan: IntervalExecutionPlan;

  const tryBuild = (candidateRounds: number) => {
    const seq = buildIntervalSequenceSpec({
      stations,
      repeatMode,
      restMode,
      rounds: candidateRounds,
      restAfterSequenceSec: options.restAfterSequenceSec,
      restBetweenRoundsSec: options.restBetweenRoundsSec,
      includeFinalRest: options.includeFinalRest,
    });
    const contractErrors = validateIntervalSequence(seq, {
      requireStationIds: true,
      requireStrictMovementPrescriptions: true,
    });
    if (contractErrors.length > 0) {
      return {
        ok: false as const,
        code: 'interval_plan_validation_failed' as const,
        errors: contractErrors,
      };
    }
    const planRes = buildIntervalExecutionPlan(seq);
    if (!planRes.ok) {
      return {
        ok: false as const,
        code: 'interval_plan_validation_failed' as const,
        errors: planRes.errors,
      };
    }
    return {
      ok: true as const,
      seq,
      plan: planRes.value,
    };
  };

  if (options.desiredDurationSec === undefined) {
    resolvedRounds = options.rounds ?? 1;
    const built = tryBuild(resolvedRounds);
    if (!built.ok) {
      return fail(built.code, built.errors, diagnostics);
    }
    intervalSequence = built.seq;
    executionPlan = built.plan;
  } else {
    const target = options.desiredDurationSec;
    if (options.rounds !== undefined || allStationsHaveOverride) {
      resolvedRounds = options.rounds ?? 1;
      const built = tryBuild(resolvedRounds);
      if (!built.ok) {
        return fail(built.code, built.errors, diagnostics);
      }
      const summary = built.plan.durationSummary;
      if (summary.durationEvaluability !== 'evaluable') {
        return fail(
          'unsupported_temporal_target',
          [
            `desiredDurationSec (${target}s) non verificabile su sequenza con durationEvaluability="${summary.durationEvaluability}".`,
          ],
          diagnostics
        );
      }
      if (
        summary.prescribedDurationSec === null ||
        Math.abs(summary.prescribedDurationSec - target) > FLOAT_EPSILON
      ) {
        return fail(
          'unsupported_temporal_target',
          [
            `Durata prescritta deterministica (${summary.prescribedDurationSec}s) non corrisponde esattamente a desiredDurationSec (${target}s).`,
          ],
          diagnostics
        );
      }
      intervalSequence = built.seq;
      executionPlan = built.plan;
    } else {
      // Check evaluability at r=1 first; reject mixed/not_evaluable without searching.
      const baseBuilt = tryBuild(1);
      if (!baseBuilt.ok) {
        return fail(baseBuilt.code, baseBuilt.errors, diagnostics);
      }
      const baseSummary = baseBuilt.plan.durationSummary;
      if (baseSummary.durationEvaluability !== 'evaluable') {
        return fail(
          'unsupported_temporal_target',
          [
            `desiredDurationSec (${target}s) non risolvibile su sequenza con durationEvaluability="${baseSummary.durationEvaluability}".`,
          ],
          diagnostics
        );
      }

      if (
        baseSummary.prescribedDurationSec !== null &&
        Math.abs(baseSummary.prescribedDurationSec - target) <= FLOAT_EPSILON
      ) {
        resolvedRounds = 1;
        intervalSequence = baseBuilt.seq;
        executionPlan = baseBuilt.plan;
      } else {
        // Monotonic integer search for an exact duration match (zero Math.round forcing).
        let matched: {
          seq: MetconIntervalSequenceSpec;
          plan: IntervalExecutionPlan;
          rounds: number;
        } | null = null;
        let prevTotal = baseSummary.prescribedDurationSec ?? 0;
        let stagnantCount = 0;

        for (let r = 2; r <= MAX_ROUNDS_SEARCH; r++) {
          const built = tryBuild(r);
          if (!built.ok) {
            return fail(built.code, built.errors, diagnostics);
          }
          const total = built.plan.durationSummary.prescribedDurationSec;
          if (total === null) {
            break;
          }
          if (Math.abs(total - target) <= FLOAT_EPSILON) {
            matched = { seq: built.seq, plan: built.plan, rounds: r };
            break;
          }
          if (total > target + FLOAT_EPSILON) {
            break;
          }
          if (total <= prevTotal + FLOAT_EPSILON) {
            stagnantCount += 1;
            if (stagnantCount >= 2) {
              break;
            }
          } else {
            stagnantCount = 0;
          }
          prevTotal = total;
        }

        if (!matched) {
          return fail(
            'unsupported_temporal_target',
            [
              `Impossibile raggiungere esattamente desiredDurationSec (${target}s) con un numero intero di round e i recuperi espliciti forniti.`,
            ],
            diagnostics
          );
        }

        resolvedRounds = matched.rounds;
        intervalSequence = matched.seq;
        executionPlan = matched.plan;
        diagnostics.push(
          `Risolti ${resolvedRounds} round per corrispondenza esatta a desiredDurationSec (${target}s).`
        );
      }
    }
  }

  // Evaluate canonical 6-field MetconTimingContract via R5.1 duration policy.
  const policyResult = evaluateProtocolDurationContract({
    protocolKind: 'interval',
    intervalSequence,
    desiredDurationSec: options.desiredDurationSec,
    timeCapSec: options.timeCapSec,
  });

  const temporalViolations = [...policyResult.temporalFeasibility.violations];
  const durationSummary = executionPlan.durationSummary;
  const status = durationSummary.durationEvaluability;
  const missingData: string[] = [];
  if (status === 'partially_evaluable') {
    missingData.push(
      `${durationSummary.prescriptionStationsCount} stazioni a prescrizione non dispongono di durata deterministica.`
    );
  } else if (status === 'not_evaluable') {
    missingData.push(
      'Nessuna stazione temporizzata: impossibile certificare una durata totale prescritta.'
    );
  }
  const hasHardViolations =
    temporalViolations.length > 0 ||
    policyResult.temporalFeasibility.status === 'not_feasible';
  const isCertifiedFeasible = status === 'evaluable' && !hasHardViolations;

  const feasibilityRationale: string[] = [];
  if (status === 'evaluable') {
    feasibilityRationale.push(
      'Tutte le stazioni sono temporizzate: durata prescritta deterministica verificata tramite R4.'
    );
  } else if (status === 'partially_evaluable') {
    feasibilityRationale.push(
      'Sequenza mista: la durata nota comprende soltanto stazioni temporizzate e recuperi prescritti.'
    );
  } else {
    feasibilityRationale.push(
      'Sequenza a sola prescrizione: nessuna conversione arbitraria di unità non temporali in secondi.'
    );
  }
  if (options.timeCapSec !== undefined) {
    feasibilityRationale.push(
      `timeCapSec (${options.timeCapSec}s) mantenuto distinto da desiredDurationSec.`
    );
  }

  const temporalFeasibility: IntervalTemporalFeasibilityReport = {
    protocolType: 'interval',
    status,
    prescribedDurationSec: durationSummary.prescribedDurationSec,
    deterministicKnownDurationSec: durationSummary.deterministicKnownDurationSec,
    temporalViolations,
    missingData,
    hasHardViolations,
    isCertifiedFeasible,
    rationale: feasibilityRationale,
  };

  const profileCoherenceDiagnostic = buildProfileCoherenceDiagnostic(
    input.profile,
    intervalSequence.restMode
  );

  const result: IntervalComposerSuccess = {
    ok: true,
    intervalSequence,
    executionPlan,
    durationSummary,
    timingContract: policyResult.timing,
    temporalFeasibility,
    stationOrderingApplied: ordering.applied,
    ...(profileCoherenceDiagnostic !== undefined
      ? { profileCoherenceDiagnostic }
      : {}),
    ...(input.generationMetadata !== undefined
      ? { generationMetadata: { ...input.generationMetadata } }
      : {}),
    diagnostics,
  };

  return freezeDeep(result);
}
