/**
 * Pure Modular Duration Policy for METCON (M.4.3.4-R5.1).
 *
 * Strictly independent of React, DOM, storage, backup, and `metconGenerator.ts`.
 * Replaces the legacy global 9–15 min hardcap with explicit, protocol-aware
 * duration validation and read-only contract evaluation built on top of the
 * existing R4 domain contracts (`MetconTimingContract`, `MetconTemporalFeasibilityResult`),
 * `intervalEngine.ts` (`buildIntervalExecutionPlan`), and `metconTiming.ts`.
 *
 * Explicit R5.1 boundaries:
 * - Does NOT compose or auto-generate `interval` workouts (deferred to R5.2).
 * - Does NOT introduce arbitrary global physiological ranges or W:R ratios.
 * - Keeps `temporalFeasibility` strictly separate from `MetconTimingContract`.
 */

import type {
  MetconDurationEvaluability,
  MetconIntervalSequenceSpec,
  MetconProtocolKind,
  MetconTemporalFeasibilityResult,
  MetconTimingContract,
} from '../types/metconDomain';
import type { MetconEmomMode, MetconMovementItem } from '../types/workout';
import { buildIntervalExecutionPlan } from './intervalEngine';
import { validateTimingContract } from './metconDomainContracts';
import {
  TABATA_CYCLE_SEC,
  TABATA_DEFAULT_ROUNDS,
  evaluateContinuousTemporalFeasibility,
  evaluateEmomTemporalFeasibility,
  tryComputeEmomTiming,
} from './metconTiming';

/**
 * Legacy default pool used EXCLUSIVELY when `options.durationMin === undefined`
 * (automatic random choice). It is NEVER enforced as a hardcap on explicit requests.
 */
export const METCON_DEFAULT_RANDOM_DURATION_POOL_MIN = Object.freeze([
  9, 10, 11, 12, 13, 14, 15,
] as const);

/**
 * Quick-selection UI shortcuts derived strictly from existing baseline options.
 * Presented as rapid shortcuts only — NOT physiological recommendations.
 */
export const METCON_QUICK_DURATION_CHIPS_MIN = Object.freeze([
  9, 10, 12, 14, 15,
] as const);

export type MetconDurationInputKind =
  | 'window_duration'
  | 'total_protocol_duration'
  | 'optional_time_cap'
  | 'fixed_protocol_duration'
  | 'derived_from_sequence'
  | 'none';

export interface MetconProtocolDurationPolicyMeta {
  readonly protocolKind: MetconProtocolKind;
  readonly inputKind: MetconDurationInputKind;
  readonly supportsRequestedDuration: boolean;
  readonly supportsTimeCap: boolean;
  readonly allowsDurationEqualsTimeCapInvariant: boolean;
  readonly label: string;
  readonly hint: string;
}

export const METCON_PROTOCOL_DURATION_POLICY: Readonly<
  Record<MetconProtocolKind, MetconProtocolDurationPolicyMeta>
> = Object.freeze({
  amrap: Object.freeze({
    protocolKind: 'amrap',
    inputKind: 'window_duration',
    supportsRequestedDuration: true,
    supportsTimeCap: true,
    allowsDurationEqualsTimeCapInvariant: true,
    label: 'Finestra di lavoro AMRAP (minuti)',
    hint: 'Definisce la durata della finestra continua di lavoro; coincide con il limite temporale del protocollo.',
  }),
  emom: Object.freeze({
    protocolKind: 'emom',
    inputKind: 'total_protocol_duration',
    supportsRequestedDuration: true,
    supportsTimeCap: true,
    allowsDurationEqualsTimeCapInvariant: true,
    label: 'Durata totale EMOM (minuti)',
    hint: 'Richiede una combinazione esatta di intervalli e stazioni senza arrotondamenti silenziosi.',
  }),
  for_time: Object.freeze({
    protocolKind: 'for_time',
    inputKind: 'optional_time_cap',
    supportsRequestedDuration: true,
    supportsTimeCap: true,
    allowsDurationEqualsTimeCapInvariant: false,
    label: 'Time cap For Time (minuti)',
    hint: 'Indica il limite massimo (cap) per completare il lavoro, non una durata prescritta o stimata.',
  }),
  rounds_for_time: Object.freeze({
    protocolKind: 'rounds_for_time',
    inputKind: 'optional_time_cap',
    supportsRequestedDuration: true,
    supportsTimeCap: true,
    allowsDurationEqualsTimeCapInvariant: false,
    label: 'Time cap Rounds For Time (minuti)',
    hint: 'Identità distinta da For Time generico: eventuale limite massimo opzionale per completare i round.',
  }),
  rounds_cap: Object.freeze({
    protocolKind: 'rounds_cap',
    inputKind: 'window_duration',
    supportsRequestedDuration: true,
    supportsTimeCap: true,
    allowsDurationEqualsTimeCapInvariant: true,
    label: 'Finestra Rounds Cap (minuti)',
    hint: 'Finestra temporale massima entro cui registrare i round completati.',
  }),
  tabata: Object.freeze({
    protocolKind: 'tabata',
    inputKind: 'fixed_protocol_duration',
    supportsRequestedDuration: false,
    supportsTimeCap: false,
    allowsDurationEqualsTimeCapInvariant: false,
    label: 'Durata protocollo Tabata',
    hint: 'Determinata da round × (lavoro + recupero), es. 8 × (20s + 10s) = 240s.',
  }),
  interval: Object.freeze({
    protocolKind: 'interval',
    inputKind: 'derived_from_sequence',
    supportsRequestedDuration: false,
    supportsTimeCap: true,
    allowsDurationEqualsTimeCapInvariant: false,
    label: 'Durata derivata dalla sequenza intervallata',
    hint: 'Derivata esclusivamente dalla somma esatta degli step a durata definita; indefinita se sono presenti stazioni a prescrizione.',
  }),
  free: Object.freeze({
    protocolKind: 'free',
    inputKind: 'none',
    supportsRequestedDuration: false,
    supportsTimeCap: false,
    allowsDurationEqualsTimeCapInvariant: false,
    label: 'Modalità libera',
    hint: 'Non prevede time cap obbligatorio né durata imposta dal protocollo.',
  }),
  navy_seal: Object.freeze({
    protocolKind: 'navy_seal',
    inputKind: 'optional_time_cap',
    supportsRequestedDuration: true,
    supportsTimeCap: true,
    allowsDurationEqualsTimeCapInvariant: false,
    label: 'Time cap Navy SEAL (minuti)',
    hint: 'Eventuale limite massimo opzionale; non rappresenta una durata prescritta o stimata.',
  }),
  multi_event: Object.freeze({
    protocolKind: 'multi_event',
    inputKind: 'optional_time_cap',
    supportsRequestedDuration: true,
    supportsTimeCap: true,
    allowsDurationEqualsTimeCapInvariant: false,
    label: 'Time cap Multi-Event (minuti)',
    hint: 'Eventuale limite massimo opzionale per l’evento complessivo; non sostituisce la durata delle singole frazioni.',
  }),
});

export function getProtocolDurationPolicyMeta(
  protocolKind: MetconProtocolKind
): MetconProtocolDurationPolicyMeta {
  return METCON_PROTOCOL_DURATION_POLICY[protocolKind];
}

/**
 * Duration invariant helper for protocol timing checks.
 * Returns `true` when `durationMin * 60` is strictly equal to `timeCapSec` by protocol definition.
 */
export function requiresDurationEqualsTimeCap(
  protocolKind: MetconProtocolKind
): boolean {
  return METCON_PROTOCOL_DURATION_POLICY[protocolKind].allowsDurationEqualsTimeCapInvariant;
}

export type DurationValidationResult =
  | { readonly ok: true; readonly value: number }
  | { readonly ok: false; readonly error: string };

/**
 * Validates an explicit requested duration in minutes.
 * Enforces ONLY mathematical validity (finite number > 0), with NO global min/max hardcap.
 */
export function validateRequestedDurationMin(
  value: unknown
): DurationValidationResult {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return {
      ok: false,
      error: `Durata non valida: è richiesto un numero finito maggiore di 0 minuti (ricevuto: ${String(value)}).`,
    };
  }
  return { ok: true, value };
}

/**
 * Deterministically picks a baseline duration ONLY when the caller omits `durationMin`.
 * Does not restrict explicit requests.
 */
export function resolveDefaultRandomDurationMin(prng: () => number): number {
  const pool = METCON_DEFAULT_RANDOM_DURATION_POOL_MIN;
  const idx = Math.min(pool.length - 1, Math.max(0, Math.floor(prng() * pool.length)));
  return pool[idx];
}

/**
 * Initial maximum duration (minutes) for the METCON block only
 * (excluding warm-up and cool-down) when no reliable METCON history exists (MCP-1 / D2).
 *
 * Ceiling only: NOT a target duration, NOT a minimum, and NOT a global clamp.
 * Historical progression rules (D3) are intentionally NOT implemented in MCP-1.
 */
export const METCON_INITIAL_MAX_DURATION_MIN = 35 as const;

/**
 * Pure helper returning the initial maximum METCON duration cap in minutes (35).
 * Independent of React, storage, user profile, history, and `WorkoutSessionLog.durationSec`.
 */
export function resolveInitialMaxMetconDurationMin(): number {
  return METCON_INITIAL_MAX_DURATION_MIN;
}

/**
 * Pure helper returning the initial maximum METCON duration ceiling in seconds (2100),
 * derived from the single source of truth `resolveInitialMaxMetconDurationMin()`.
 * Applies exclusively to the METCON block (excluding warm-up, cool-down, and accessories).
 */
export function resolveInitialMaxMetconDurationSec(): number {
  return resolveInitialMaxMetconDurationMin() * 60;
}

export type MetconDurationCeilingField =
  | 'durationMin'
  | 'desiredDurationSec'
  | 'timeCapSec'
  | 'prescribedDurationSec'
  | 'deterministicKnownDurationSec';

export type MetconDurationCeilingRejectionCode =
  | 'invalid_duration_value'
  | 'duration_exceeds_policy_max'
  | 'time_cap_exceeds_policy_max'
  | 'prescribed_duration_exceeds_policy_max'
  | 'known_duration_exceeds_policy_max';

export type MetconDurationPolicyEvaluation =
  | {
      readonly ok: true;
      readonly value: number;
      readonly maxDurationMin: number;
      readonly maxDurationSec: number;
    }
  | {
      readonly ok: false;
      readonly code: MetconDurationCeilingRejectionCode;
      readonly field: MetconDurationCeilingField;
      readonly value: unknown;
      readonly maxDurationMin: number;
      readonly maxDurationSec: number;
      readonly error: string;
    };

export type MetconIntervalDurationPolicyResult =
  | {
      readonly ok: true;
      readonly maxDurationMin: number;
      readonly maxDurationSec: number;
      /**
       * Honest B-1 contract: live INTERVAL execution currently does NOT enforce `timeCapSec`.
       * Policy validation checks the numeric ceiling only and never claims automatic live stop.
       */
      readonly runtimeTimeCapEnforced: false;
    }
  | {
      readonly ok: false;
      readonly code: MetconDurationCeilingRejectionCode;
      readonly field: MetconDurationCeilingField;
      readonly value: unknown;
      readonly maxDurationMin: number;
      readonly maxDurationSec: number;
      readonly runtimeTimeCapEnforced: false;
      readonly error: string;
    };

function resolveSecondsFieldRejectionCode(
  field: Exclude<MetconDurationCeilingField, 'durationMin'>
): Exclude<MetconDurationCeilingRejectionCode, 'invalid_duration_value'> {
  switch (field) {
    case 'timeCapSec':
      return 'time_cap_exceeds_policy_max';
    case 'prescribedDurationSec':
      return 'prescribed_duration_exceeds_policy_max';
    case 'deterministicKnownDurationSec':
      return 'known_duration_exceeds_policy_max';
    case 'desiredDurationSec':
    default:
      return 'duration_exceeds_policy_max';
  }
}

function buildSecondsFieldLabel(
  field: Exclude<MetconDurationCeilingField, 'durationMin'>
): string {
  switch (field) {
    case 'timeCapSec':
      return 'Time cap (timeCapSec)';
    case 'prescribedDurationSec':
      return 'Durata prescritta (prescribedDurationSec)';
    case 'deterministicKnownDurationSec':
      return 'Durata deterministica nota (deterministicKnownDurationSec)';
    case 'desiredDurationSec':
    default:
      return 'Durata richiesta (desiredDurationSec)';
  }
}

/**
 * Pure policy check for a duration value in minutes against the METCON ceiling (default: 35 min).
 * Never clamps silently and never conflates the METCON block with warm-up/cool-down/session duration.
 */
export function validateDurationMinutesAgainstPolicy(
  value: unknown,
  maxDurationMin: number = resolveInitialMaxMetconDurationMin()
): MetconDurationPolicyEvaluation {
  const effectiveMaxMin =
    typeof maxDurationMin === 'number' && Number.isFinite(maxDurationMin) && maxDurationMin > 0
      ? maxDurationMin
      : resolveInitialMaxMetconDurationMin();
  const effectiveMaxSec = effectiveMaxMin * 60;

  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return {
      ok: false,
      code: 'invalid_duration_value',
      field: 'durationMin',
      value,
      maxDurationMin: effectiveMaxMin,
      maxDurationSec: effectiveMaxSec,
      error: `Durata non valida: è richiesto un numero finito maggiore di 0 minuti (ricevuto: ${String(value)}).`,
    };
  }

  if (value > effectiveMaxMin) {
    return {
      ok: false,
      code: 'duration_exceeds_policy_max',
      field: 'durationMin',
      value,
      maxDurationMin: effectiveMaxMin,
      maxDurationSec: effectiveMaxSec,
      error: `La durata richiesta per il blocco METCON (${value} min) supera il limite massimo iniziale di ${effectiveMaxMin} minuti (${effectiveMaxSec}s). Nessuna riduzione automatica applicata.`,
    };
  }

  return {
    ok: true,
    value,
    maxDurationMin: effectiveMaxMin,
    maxDurationSec: effectiveMaxSec,
  };
}

/**
 * Pure policy check for a duration or cap value in seconds against the METCON ceiling (default: 2100s).
 * Never clamps silently and keeps each temporal field semantically distinct via its rejection code.
 */
export function validateDurationSecondsAgainstPolicy(
  value: unknown,
  field: Exclude<MetconDurationCeilingField, 'durationMin'> = 'desiredDurationSec',
  maxDurationMin: number = resolveInitialMaxMetconDurationMin()
): MetconDurationPolicyEvaluation {
  const effectiveMaxMin =
    typeof maxDurationMin === 'number' && Number.isFinite(maxDurationMin) && maxDurationMin > 0
      ? maxDurationMin
      : resolveInitialMaxMetconDurationMin();
  const effectiveMaxSec = effectiveMaxMin * 60;

  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return {
      ok: false,
      code: 'invalid_duration_value',
      field,
      value,
      maxDurationMin: effectiveMaxMin,
      maxDurationSec: effectiveMaxSec,
      error: `${buildSecondsFieldLabel(field)} non valido: è richiesto un numero finito maggiore di 0 secondi (ricevuto: ${String(value)}).`,
    };
  }

  if (value > effectiveMaxSec) {
    return {
      ok: false,
      code: resolveSecondsFieldRejectionCode(field),
      field,
      value,
      maxDurationMin: effectiveMaxMin,
      maxDurationSec: effectiveMaxSec,
      error: `${buildSecondsFieldLabel(field)} (${value}s) supera il limite massimo iniziale del blocco METCON di ${effectiveMaxMin} minuti (${effectiveMaxSec}s). Nessuna riduzione automatica applicata.`,
    };
  }

  return {
    ok: true,
    value,
    maxDurationMin: effectiveMaxMin,
    maxDurationSec: effectiveMaxSec,
  };
}

/**
 * Evaluates an INTERVAL composition's temporal fields against the METCON ceiling without
 * promoting `timeCapSec` to `prescribedDurationSec`, converting `null` to `0`, or claiming
 * live `timeCapSec` enforcement (B-1: `runtimeTimeCapEnforced` is always `false`).
 */
export function evaluateIntervalDurationAgainstPolicy(params: {
  readonly durationEvaluability: MetconDurationEvaluability;
  readonly prescribedDurationSec: number | null;
  readonly deterministicKnownDurationSec: number | null;
  readonly desiredDurationSec?: number;
  readonly timeCapSec?: number | null;
  readonly maxDurationMin?: number;
}): MetconIntervalDurationPolicyResult {
  const maxDurationMin =
    typeof params.maxDurationMin === 'number' &&
    Number.isFinite(params.maxDurationMin) &&
    params.maxDurationMin > 0
      ? params.maxDurationMin
      : resolveInitialMaxMetconDurationMin();
  const maxDurationSec = maxDurationMin * 60;

  if (params.desiredDurationSec !== undefined) {
    const desiredCheck = validateDurationSecondsAgainstPolicy(
      params.desiredDurationSec,
      'desiredDurationSec',
      maxDurationMin
    );
    if (!desiredCheck.ok) {
      return { ...desiredCheck, runtimeTimeCapEnforced: false };
    }
  }

  // Per B-1: `timeCapSec` remains strictly optional; if provided explicitly, validate `0 < cap <= maxDurationSec`.
  if (params.timeCapSec !== undefined && params.timeCapSec !== null) {
    const capCheck = validateDurationSecondsAgainstPolicy(
      params.timeCapSec,
      'timeCapSec',
      maxDurationMin
    );
    if (!capCheck.ok) {
      return { ...capCheck, runtimeTimeCapEnforced: false };
    }
  }

  if (params.durationEvaluability === 'evaluable') {
    const prescribedCheck = validateDurationSecondsAgainstPolicy(
      params.prescribedDurationSec,
      'prescribedDurationSec',
      maxDurationMin
    );
    if (!prescribedCheck.ok) {
      return { ...prescribedCheck, runtimeTimeCapEnforced: false };
    }
    return {
      ok: true,
      maxDurationMin,
      maxDurationSec,
      runtimeTimeCapEnforced: false,
    };
  }

  // Non-deterministic INTERVAL (`partially_evaluable` | `not_evaluable`):
  // `prescribedDurationSec` MUST remain `null` (never promoted from `timeCapSec` or `0`).
  if (params.prescribedDurationSec !== null) {
    return {
      ok: false,
      code: 'invalid_duration_value',
      field: 'prescribedDurationSec',
      value: params.prescribedDurationSec,
      maxDurationMin,
      maxDurationSec,
      runtimeTimeCapEnforced: false,
      error: `prescribedDurationSec deve essere null per un INTERVAL non deterministico (durationEvaluability="${params.durationEvaluability}").`,
    };
  }

  const known = params.deterministicKnownDurationSec;
  if (known !== null) {
    if (typeof known !== 'number' || !Number.isFinite(known) || known < 0) {
      return {
        ok: false,
        code: 'invalid_duration_value',
        field: 'deterministicKnownDurationSec',
        value: known,
        maxDurationMin,
        maxDurationSec,
        runtimeTimeCapEnforced: false,
        error: `deterministicKnownDurationSec non valido: atteso numero finito >= 0 o null (ricevuto: ${String(known)}).`,
      };
    }
    if (known > maxDurationSec) {
      return {
        ok: false,
        code: 'known_duration_exceeds_policy_max',
        field: 'deterministicKnownDurationSec',
        value: known,
        maxDurationMin,
        maxDurationSec,
        runtimeTimeCapEnforced: false,
        error: `La quota deterministica nota dell'INTERVAL (${known}s) supera il limite massimo iniziale del blocco METCON di ${maxDurationMin} minuti (${maxDurationSec}s). Nessuna riduzione automatica applicata.`,
      };
    }
  }

  return {
    ok: true,
    maxDurationMin,
    maxDurationSec,
    runtimeTimeCapEnforced: false,
  };
}

export type CustomDurationParseResult =
  | { readonly ok: true; readonly value: number | 'random' }
  | { readonly ok: false; readonly error: string };

/**
 * Parses a free-form custom duration input (in minutes) without silent coercion or rounding.
 * Empty string resets to `'random'`. Accepts decimal comma or dot (e.g. `12,5` or `12.5`).
 */
export function parseCustomDurationMinutesInput(
  raw: string
): CustomDurationParseResult {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: true, value: 'random' };
  }

  const normalized = trimmed.replace(',', '.');
  if (!/^[+-]?\d+(?:\.\d+)?$/.test(normalized)) {
    return {
      ok: false,
      error: 'Inserisci un numero valido di minuti (es. 6, 12, 12.5, 20).',
    };
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return {
      ok: false,
      error: 'La durata deve essere un numero finito maggiore di 0 minuti.',
    };
  }

  return { ok: true, value: parsed };
}

export type MetconGeneratorDurationUiFilter = 'amrap' | 'for_time' | 'emom' | 'random';

export interface ContextualDurationQuickOptions {
  readonly protocolFilter: MetconGeneratorDurationUiFilter;
  readonly label: string;
  readonly helperText: string;
  readonly quickValuesMin: readonly number[];
  readonly allowRandom: boolean;
  readonly customPlaceholder: string;
}

/**
 * Returns contextual duration labels and baseline quick-selection shortcuts for the
 * generator UI (OD-R5-01). Quick values are shortcuts only, never hardcaps or
 * physiological recommendations.
 */
export function getContextualDurationQuickOptions(
  typeFilter: MetconGeneratorDurationUiFilter
): ContextualDurationQuickOptions {
  if (typeFilter === 'amrap') {
    return {
      protocolFilter: 'amrap',
      label: 'Finestra di lavoro AMRAP (minuti):',
      helperText:
        'Scorciatoie rapide o valore personalizzato positivo. Nessun limite globale 9–15 min.',
      quickValuesMin: METCON_QUICK_DURATION_CHIPS_MIN,
      allowRandom: true,
      customPlaceholder: 'es. 6, 12, 20',
    };
  }
  if (typeFilter === 'for_time') {
    return {
      protocolFilter: 'for_time',
      label: 'Time cap For Time (minuti, opzionale):',
      helperText:
        'Imposta un limite massimo opzionale (non è una durata prescritta). "Qualsiasi" assegna un cap automatico.',
      quickValuesMin: METCON_QUICK_DURATION_CHIPS_MIN,
      allowRandom: true,
      customPlaceholder: 'es. 8, 12, 25',
    };
  }
  if (typeFilter === 'emom') {
    return {
      protocolFilter: 'emom',
      label: 'Durata totale EMOM (minuti):',
      helperText:
        'Scorciatoie rapide o durata personalizzata divisibile esattamente per stazioni e intervalli.',
      quickValuesMin: METCON_QUICK_DURATION_CHIPS_MIN,
      allowRandom: true,
      customPlaceholder: 'es. 6, 12, 18',
    };
  }
  return {
    protocolFilter: 'random',
    label: 'Durata target / cap (minuti):',
    helperText:
      'Finestra per AMRAP, durata totale per EMOM o time cap opzionale per For Time. Qualsiasi valore > 0 è ammesso.',
    quickValuesMin: METCON_QUICK_DURATION_CHIPS_MIN,
    allowRandom: true,
    customPlaceholder: 'es. 6, 12, 20',
  };
}

export interface BuildProtocolTimingContractInput {
  readonly protocolKind: MetconProtocolKind;
  readonly desiredDurationSec?: number;
  readonly timeCapSec?: number;
  readonly actualElapsedSec?: number;
  /** Exact prescribed duration for protocols whose duration is defined directly (e.g. tabata/rounds_cap). */
  readonly prescribedDurationSec?: number;
  /** Used when `protocolKind === 'emom'`. */
  readonly emom?: {
    readonly movementsCount: number;
    readonly targetRounds: number;
    readonly emomIntervalSec?: number;
    readonly emomMode?: MetconEmomMode;
    readonly movements?: readonly MetconMovementItem[];
  };
  /** Used when `protocolKind === 'interval'` (read-only evaluation via `buildIntervalExecutionPlan`). */
  readonly intervalSequence?: MetconIntervalSequenceSpec;
  /** Used when `protocolKind === 'tabata'`. */
  readonly tabata?: {
    readonly rounds?: number;
    readonly workSec?: number;
    readonly restSec?: number;
  };
  /** Optional movement list for continuous protocol reporting. */
  readonly movements?: readonly MetconMovementItem[];
  /** Optional round count for continuous/task-based protocols. */
  readonly targetRounds?: number;
}

export interface EvaluateProtocolDurationResult {
  readonly timing: MetconTimingContract;
  readonly temporalFeasibility: MetconTemporalFeasibilityResult;
  readonly timingErrors: readonly string[];
}

function isPositiveFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function isNonNegativeFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function assembleExactTimingContract(params: {
  desiredDurationSec?: number;
  prescribedDurationSec?: number | null;
  estimatedDurationSec: number | null;
  timeCapSec?: number;
  actualElapsedSec?: number;
  durationEvaluability: MetconDurationEvaluability;
}): MetconTimingContract {
  const {
    desiredDurationSec,
    prescribedDurationSec,
    estimatedDurationSec,
    timeCapSec,
    actualElapsedSec,
    durationEvaluability,
  } = params;

  return Object.freeze({
    ...(desiredDurationSec !== undefined ? { desiredDurationSec } : {}),
    // Domain invariant: `null` in IntervalDurationSummary maps to omitted `undefined` here.
    ...(prescribedDurationSec !== undefined && prescribedDurationSec !== null
      ? { prescribedDurationSec }
      : {}),
    estimatedDurationSec,
    ...(timeCapSec !== undefined ? { timeCapSec } : {}),
    ...(actualElapsedSec !== undefined ? { actualElapsedSec } : {}),
    durationEvaluability,
  });
}

/**
 * Evaluates a protocol's timing contract (exact 6 fields from `metconDomain.ts`),
 * formal contract errors (`validateTimingContract`), and separate Axis-2
 * `temporalFeasibility` WITHOUT inventing physiological estimates or global hardcaps.
 */
export function evaluateProtocolDurationContract(
  input: BuildProtocolTimingContractInput
): EvaluateProtocolDurationResult {
  const {
    protocolKind,
    desiredDurationSec,
    timeCapSec,
    actualElapsedSec,
    prescribedDurationSec,
    emom,
    intervalSequence,
    tabata,
    movements,
    targetRounds,
  } = input;

  let effectivePrescribedDurationSec: number | undefined = prescribedDurationSec;
  let effectiveEstimatedDurationSec: number | null = null;
  let effectiveTimeCapSec: number | undefined = timeCapSec;
  let durationEvaluability: MetconDurationEvaluability = 'not_evaluable';
  let temporalFeasibility: MetconTemporalFeasibilityResult = Object.freeze({
    status: 'not_applicable',
    violations: Object.freeze([]),
  });

  if (protocolKind === 'amrap' || protocolKind === 'rounds_cap') {
    const windowSec = isPositiveFinite(prescribedDurationSec)
      ? prescribedDurationSec
      : isPositiveFinite(timeCapSec)
        ? timeCapSec
        : isPositiveFinite(desiredDurationSec)
          ? desiredDurationSec
          : undefined;

    effectivePrescribedDurationSec = windowSec;
    effectiveTimeCapSec = timeCapSec !== undefined ? timeCapSec : windowSec;
    effectiveEstimatedDurationSec = null;
    durationEvaluability = 'not_evaluable';

    if (isPositiveFinite(windowSec) && isPositiveFinite(effectiveTimeCapSec)) {
      const violations: string[] = [];
      if (Math.abs(effectiveTimeCapSec - windowSec) > 1e-6) {
        violations.push(
          `Incoerenza ${protocolKind}: timeCapSec (${effectiveTimeCapSec}s) diverso dalla finestra prescritta (${windowSec}s).`
        );
      }
      if (protocolKind === 'amrap' && movements && movements.length > 0) {
        const contReport = evaluateContinuousTemporalFeasibility({
          type: 'amrap',
          durationMin: windowSec / 60,
          timeCapSec: effectiveTimeCapSec,
          movements: [...movements],
        });
        violations.push(...contReport.temporalViolations);
      }
      temporalFeasibility = Object.freeze({
        status: violations.length > 0 ? 'not_feasible' : 'feasible',
        violations: Object.freeze(violations),
      });
    } else {
      temporalFeasibility = Object.freeze({
        status: 'not_feasible',
        violations: Object.freeze([
          `Il protocollo ${protocolKind} richiede una finestra temporale finita > 0 secondi.`,
        ]),
      });
    }
  } else if (
    protocolKind === 'for_time' ||
    protocolKind === 'rounds_for_time' ||
    protocolKind === 'navy_seal' ||
    protocolKind === 'multi_event'
  ) {
    // Task-based protocols: `timeCapSec` is strictly an optional cap, NEVER a prescribed duration.
    effectivePrescribedDurationSec =
      prescribedDurationSec !== undefined ? prescribedDurationSec : undefined;
    effectiveEstimatedDurationSec = null;
    durationEvaluability = 'not_evaluable';

    if (protocolKind === 'for_time' && isPositiveFinite(effectiveTimeCapSec) && movements) {
      const contReport = evaluateContinuousTemporalFeasibility({
        type: 'for_time',
        durationMin: effectiveTimeCapSec / 60,
        timeCapSec: effectiveTimeCapSec,
        ...(targetRounds !== undefined ? { targetRounds } : {}),
        movements: [...movements],
      });
      temporalFeasibility = Object.freeze({
        status: contReport.hasHardViolations ? 'not_feasible' : 'not_applicable',
        violations: Object.freeze([...contReport.temporalViolations]),
      });
    } else {
      temporalFeasibility = Object.freeze({
        status: 'not_applicable',
        violations: Object.freeze([]),
      });
    }
  } else if (protocolKind === 'emom') {
    if (emom) {
      const emomTiming = tryComputeEmomTiming({
        movementsCount: emom.movementsCount,
        targetRounds: emom.targetRounds,
        emomIntervalSec: emom.emomIntervalSec,
        emomMode: emom.emomMode,
      });
      if (!emomTiming.ok) {
        effectivePrescribedDurationSec = undefined;
        effectiveEstimatedDurationSec = null;
        durationEvaluability = 'not_evaluable';
        temporalFeasibility = Object.freeze({
          status: 'not_feasible',
          violations: Object.freeze([emomTiming.error]),
        });
      } else {
        effectivePrescribedDurationSec = emomTiming.value.totalDurationSec;
        effectiveTimeCapSec =
          timeCapSec !== undefined ? timeCapSec : emomTiming.value.totalDurationSec;
        effectiveEstimatedDurationSec = null;

        const violations: string[] = [];
        if (Math.abs(effectiveTimeCapSec - emomTiming.value.totalDurationSec) > 1e-6) {
          violations.push(
            `timeCapSec (${effectiveTimeCapSec}s) incoerente con durata totale EMOM (${emomTiming.value.totalDurationSec}s).`
          );
        }

        if (emom.movements && emom.movements.length > 0) {
          const emomReport = evaluateEmomTemporalFeasibility({
            movements: [...emom.movements],
            targetRounds: emom.targetRounds,
            emomIntervalSec: emom.emomIntervalSec,
            emomMode: emom.emomMode,
          });
          durationEvaluability = emomReport.status;
          violations.push(...emomReport.temporalViolations);
        } else {
          durationEvaluability = 'evaluable';
        }

        temporalFeasibility = Object.freeze({
          status: violations.length > 0 ? 'not_feasible' : 'feasible',
          violations: Object.freeze(violations),
        });
      }
    } else {
      effectiveEstimatedDurationSec = null;
      durationEvaluability = 'not_evaluable';
      temporalFeasibility = Object.freeze({
        status: 'not_feasible',
        violations: Object.freeze([
          'Parametri EMOM mancanti per la valutazione della policy temporale.',
        ]),
      });
    }
  } else if (protocolKind === 'interval') {
    if (intervalSequence) {
      const planRes = buildIntervalExecutionPlan(intervalSequence);
      if (!planRes.ok) {
        effectivePrescribedDurationSec = undefined;
        effectiveEstimatedDurationSec = null;
        durationEvaluability = 'not_evaluable';
        temporalFeasibility = Object.freeze({
          status: 'not_feasible',
          violations: Object.freeze([...planRes.errors]),
        });
      } else {
        const summary = planRes.value.durationSummary;
        // Strict contract mapping: `null` -> omitted (`undefined`) on `MetconTimingContract`.
        effectivePrescribedDurationSec =
          summary.prescribedDurationSec === null
            ? undefined
            : summary.prescribedDurationSec;
        effectiveEstimatedDurationSec = null;
        durationEvaluability = summary.durationEvaluability;

        const violations: string[] = [];
        for (const station of intervalSequence.stations) {
          if (station.completionTrigger === 'duration' && isPositiveFinite(station.workSec)) {
            let timedMovSum = 0;
            for (const mov of station.movements) {
              if (mov.prescriptionUnit === 'secondi' && isPositiveFinite(mov.durationSec)) {
                if (mov.durationSec > station.workSec) {
                  violations.push(
                    `Stazione "${station.id ?? station.order}": movimento "${mov.name}" (${mov.durationSec}s) supera workSec (${station.workSec}s).`
                  );
                }
                timedMovSum += mov.durationSec;
              }
            }
            if (timedMovSum > station.workSec) {
              violations.push(
                `Stazione "${station.id ?? station.order}": somma durate movimenti (${timedMovSum}s) supera workSec (${station.workSec}s).`
              );
            }
          }
        }

        temporalFeasibility = Object.freeze({
          status: violations.length > 0 ? 'not_feasible' : 'feasible',
          violations: Object.freeze(violations),
        });
      }
    } else {
      effectiveEstimatedDurationSec = null;
      durationEvaluability = 'not_evaluable';
      temporalFeasibility = Object.freeze({
        status: 'not_feasible',
        violations: Object.freeze([
          'intervalSequence mancante per valutare il protocollo interval.',
        ]),
      });
    }
  } else if (protocolKind === 'tabata') {
    const rounds = tabata?.rounds ?? TABATA_DEFAULT_ROUNDS;
    const workSec = tabata?.workSec;
    const restSec = tabata?.restSec;
    const hasCustomWorkOrRest = workSec !== undefined || restSec !== undefined;
    const cycleSec = hasCustomWorkOrRest
      ? isPositiveFinite(workSec) && isNonNegativeFinite(restSec)
        ? workSec + restSec
        : NaN
      : TABATA_CYCLE_SEC;

    if (
      typeof rounds === 'number' &&
      Number.isInteger(rounds) &&
      rounds >= 1 &&
      isPositiveFinite(cycleSec)
    ) {
      effectivePrescribedDurationSec =
        prescribedDurationSec !== undefined ? prescribedDurationSec : rounds * cycleSec;
      effectiveEstimatedDurationSec = null;
      durationEvaluability = 'evaluable';
      temporalFeasibility = Object.freeze({
        status: 'feasible',
        violations: Object.freeze([]),
      });
    } else {
      effectivePrescribedDurationSec = undefined;
      effectiveEstimatedDurationSec = null;
      durationEvaluability = 'not_evaluable';
      temporalFeasibility = Object.freeze({
        status: 'not_feasible',
        violations: Object.freeze([
          'Parametri Tabata non validi (richiesti round interi >= 1 e durate lavoro/recupero valide).',
        ]),
      });
    }
  } else if (protocolKind === 'free') {
    effectivePrescribedDurationSec = undefined;
    effectiveEstimatedDurationSec = null;
    durationEvaluability = 'not_evaluable';
    temporalFeasibility = Object.freeze({
      status: 'not_applicable',
      violations: Object.freeze([]),
    });
  }

  const timing = assembleExactTimingContract({
    desiredDurationSec,
    prescribedDurationSec: effectivePrescribedDurationSec,
    estimatedDurationSec: effectiveEstimatedDurationSec,
    timeCapSec: effectiveTimeCapSec,
    actualElapsedSec,
    durationEvaluability,
  });

  const timingErrors = validateTimingContract(timing, protocolKind);

  return Object.freeze({
    timing,
    temporalFeasibility,
    timingErrors: Object.freeze([...timingErrors]),
  });
}

/**
 * Convenience builder returning only the exact 6-field `MetconTimingContract`.
 */
export function buildProtocolTimingContract(
  input: BuildProtocolTimingContractInput
): MetconTimingContract {
  return evaluateProtocolDurationContract(input).timing;
}
