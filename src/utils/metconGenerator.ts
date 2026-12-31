import {
  MetconMovementItem,
  MetconResultLog,
  MetconConfig,
  ExerciseVariant,
  MetconGenerationMetadata,
  MetconEmomMode,
  MetconPrescriptionUnit,
  MetconUserInventory,
  TechnicalComplexityLevel
} from '../types/workout';
import type {
  MetconContextAnalysis,
  MetconContextMode
} from '../types/metconContext';
import type {
  MetconIntervalDurationSummary,
  MetconIntervalSequenceSpec,
  MetconStation,
  MetconTimingContract
} from '../types/metconDomain';
import type {
  ConditioningProfileId,
  ConditioningProfileRuleSet,
  IntervalProfileCoherenceDiagnostic,
  IntervalTemporalFeasibilityReport,
  MetconConstraintSet,
  MetconEngineContext,
  MetconEngineSupportedProfileFormat,
  MetconIntensityInput,
  MetconIntensityLevel,
  MetconIntervalOptions,
  MetconMovementCountValue,
  MetconProfileSource,
  MetconProtocolProfileCoherenceReport,
  MetconTemporalFeasibilityReport,
  NormalizedMetconGenerationRequest
} from '../types/metconEngine';
import {
  buildIntervalExecutionPlan,
  type IntervalExecutionPlan
} from './intervalEngine';
import {
  composeIntervalSequence,
  type IntervalComposerFailure,
  type IntervalStationOrderingApplied
} from './metconIntervalComposer';
import {
  adaptMetconCandidatePools,
  computeMetconReferenceCatalogFingerprint,
  formatPrescriptionLabel,
  scalePrescriptionForDuration,
  toIntervalComposerCandidate,
  MetconCandidate,
  type PrescriptionScalingContext
} from './metconCandidateAdapter';
import { bridgeMetconContextAnalysis } from './metconContextBridge';
import { buildMetconConstraints } from './metconConstraintBuilder';
import {
  getConditioningProfile,
  METCON_MAX_TOTAL_MOVEMENTS,
  normalizeMetconGenerationRequest
} from './metconProfiles';
import {
  DEFAULT_METCON_USER_LEVEL,
  filterMetconCandidatesWithDiagnostics,
  resolveHardFilterInventory,
  type MetconHardFilterContext,
  type MetconHardFilterReport
} from './metconHardFilter';
import {
  generateCandidateSpaceWithDiagnostics,
  resolveCardioPolicy,
  type CandidateTuple,
  type MetconCardioStructuralPolicy,
  type MetconSpaceGenerationDiagnostics
} from './metconSpaceGenerator';
import * as metconScorer from './metconCompositionScorer';
import type { ScoredCompositionResult } from './metconCompositionScorer';
import {
  getCanonicalScoredCandidateKey,
  selectScoredComposition,
  type MetconSelectionDiagnostics,
  type ScoredCandidateEntry
} from './metconCompositionSelector';
import {
  createMetconEntityId,
  createMulberry32Prng,
  hashSeedToUint32,
  normalizeGeneratorSeed
} from './metconSeed';
import {
  evaluateContinuousTemporalFeasibility,
  evaluateEmomTemporalFeasibility,
  evaluateProtocolProfileCoherence,
  evaluateWorkRestCharacterFormatCoherence,
  formatEmomDurationLabel,
  resolveExactEmomPlansForDuration,
  tryComputeEmomTiming,
  VALID_METCON_EMOM_MODES,
  type EmomExactPlan
} from './metconTiming';
import { buildMetconMovementSemanticSnapshot } from './metconSemanticSnapshot';
import {
  normalizeRedundancyGroup,
  normalizeVariantMetconMetadata
} from './metconCatalog';
import * as metconValidation from './metconValidation';
import type {
  MetconValidationContext,
  MetconValidationResult
} from './metconValidation';
import {
  evaluateIntervalDurationAgainstPolicy,
  resolveDefaultRandomDurationMin,
  validateDurationMinutesAgainstPolicy,
  validateDurationSecondsAgainstPolicy,
  type MetconIntervalDurationPolicyResult
} from './metconDurationPolicy';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';

export { validateGeneratedMetcon } from './metconValidation';

export const METCON_GENERATOR_ENGINE_ID = 'irontrack_metcon_generator' as const;
export const METCON_GENERATOR_RULES_VERSION = '2.3.0' as const;
export const METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS = 64 as const;

export type MetconSupportedGeneratorFormat = 'amrap' | 'for_time' | 'emom';
export type MetconRuntimeValidationFormat = MetconSupportedGeneratorFormat | 'interval';
export type MetconCardioPolicy = MetconCardioStructuralPolicy;

export type MetconFallbackLevelId =
  | 'none'
  | 'level_1_count_reduction'
  | 'level_2_conditional_admission';

export type MetconFallbackStepId = Exclude<MetconFallbackLevelId, 'none'>;

export interface MetconFallbackLevelRecord {
  readonly level: MetconFallbackStepId;
  readonly status: 'applied' | 'attempted_failed' | 'skipped';
  readonly reason: string;
}

export interface MetconFallbackDiagnostics {
  readonly appliedLevel: MetconFallbackLevelId;
  readonly attemptedLevels: readonly MetconFallbackStepId[];
  readonly skippedLevels: readonly MetconFallbackStepId[];
  readonly records: readonly MetconFallbackLevelRecord[];
  readonly countReduced: boolean;
  readonly conditionalAdmittedByFallback: boolean;
  readonly hardConstraintsPreserved: true;
  readonly exhaustedAllPermittedLevels: boolean;
}

export interface MetconRuntimeSelectionDiagnostics extends MetconSelectionDiagnostics {
  readonly validationCacheHits?: number;
  readonly validationCacheMisses?: number;
  readonly validationUniqueInputs?: number;
  readonly validationDuplicateInputsSkipped?: number;
  readonly filteredUnsupportedProfileFormats?: readonly MetconEngineSupportedProfileFormat[];
}

export interface GeneratedMetconBase {
  id: string;
  title: string;
  targetRounds?: number;
  emomIntervalSec?: number;
  emomMode?: MetconEmomMode;
  emomTotalIntervals?: number;
  cardioMovements?: MetconMovementItem[];
  cardioMovement?: MetconMovementItem;
  functionalMovements: MetconMovementItem[];
  allMovements: MetconMovementItem[];
  instructions: string;
  status:
    | 'complete'
    | 'inventory_unspecified'
    | 'inventory_invalid'
    | 'inventory_conflicting'
    | 'insufficient_candidates'
    | 'missing_cardio'
    | 'invalid_options';
  seed?: string;
  isSeedAutoGenerated?: boolean;
  catalogFingerprint?: string;
  generationMetadata?: MetconGenerationMetadata;
  profileId?: ConditioningProfileId | null;
  profileSource?: MetconProfileSource;
  intensity?: MetconIntensityLevel | null;
  temporalFeasibility?: MetconTemporalFeasibilityReport;
  protocolCoherence?: MetconProtocolProfileCoherenceReport;
  selectionDiagnostics?: MetconRuntimeSelectionDiagnostics;
  spaceDiagnostics?: MetconSpaceGenerationDiagnostics;
  fallbackDiagnostics?: MetconFallbackDiagnostics;
  hardFilterReport?: MetconHardFilterReport;
  reasons?: string[];
  error?: string;
}

export interface LegacyGeneratedMetcon extends GeneratedMetconBase {
  type: MetconSupportedGeneratorFormat;
  durationMin: number;
  timeCapSec: number;
}

/**
 * In-memory D2 contract for generated INTERVAL proposals (`R5.2.2-C`).
 * Enforces explicit nullability (`durationMin: number | null`, `timeCapSec: number | null`)
 * without sentinel `0` or premature promotion of partial durations.
 */
export interface IntervalGeneratedMetcon extends GeneratedMetconBase {
  type: 'interval';
  durationMin: number | null;
  timeCapSec: number | null;
  intervalSequence?: MetconIntervalSequenceSpec;
  timingContract?: MetconTimingContract;
  intervalDurationSummary?: MetconIntervalDurationSummary;
  temporalFeasibility?: IntervalTemporalFeasibilityReport;
  stationOrderingApplied?: IntervalStationOrderingApplied;
  intervalProfileCoherenceDiagnostic?: IntervalProfileCoherenceDiagnostic;
  isPersistableToRoutine?: boolean;
  persistenceBlockReason?: string;
}

/**
 * Discriminated union spanning legacy METCON contracts and D2 INTERVAL proposals.
 */
export type AnyGeneratedMetcon = LegacyGeneratedMetcon | IntervalGeneratedMetcon;

/**
 * Public legacy generator output contract preserved during R5.2.2-C to keep
 * existing UI consumers and Phase-E adapters unaffected until synchronized cutover in R5.2.2-E.
 */
export interface GeneratedMetcon extends LegacyGeneratedMetcon {}

export function isIntervalGeneratedMetcon(
  metcon: AnyGeneratedMetcon
): metcon is IntervalGeneratedMetcon {
  return metcon.type === 'interval';
}

export function isLegacyGeneratedMetcon(
  metcon: AnyGeneratedMetcon
): metcon is LegacyGeneratedMetcon {
  return (
    metcon.type === 'amrap' ||
    metcon.type === 'for_time' ||
    metcon.type === 'emom'
  );
}

export interface GeneratorOptions {
  seed?: string | number;
  durationMin?: number; // finite > 0 minutes; omitted uses deterministic baseline selection (legacy) or leaves target unset (interval)
  functionalCount?: MetconMovementCountValue; // 0..6 for 'interval'; legacy formats 2..6 (capped by 6 - cardioCount)
  cardioCount?: MetconMovementCountValue; // 0..6 (capped by 6 - functionalCount; omitted => adaptive)
  preferredType?: MetconRuntimeValidationFormat | 'random';
  emomMode?: MetconEmomMode;
  emomIntervalSec?: number;
  intensity?: MetconIntensityInput | null;
  bodyweightOnly?: boolean;
  variants?: readonly ExerciseVariant[];
  allowConditional?: boolean;
  allowZeroFunctionals?: boolean; // opt-in for mono-cardio INTERVAL only (default false)
  allowCardioOnly?: boolean; // opt-in for mono-cardio INTERVAL only (default false)
  inventory?: MetconUserInventory;
  contextAnalysis?: MetconContextAnalysis;
  mode?: MetconContextMode;
  profileId?: ConditioningProfileId | null;
  declaredLimitations?: readonly string[];
  userLevel?: TechnicalComplexityLevel;
  cardioPolicy?: MetconCardioPolicy;
  excludeHighImpactPostFatigue?: boolean;
  excludedRedundancyGroups?: readonly string[];
  /**
   * Optional isolated contract for INTERVAL composition (DD-R5.2-03).
   * Consumed strictly when `preferredType === 'interval'`.
   */
  intervalOptions?: MetconIntervalOptions;
}

const SUPPORTED_GENERATOR_FORMATS: readonly MetconSupportedGeneratorFormat[] = [
  'amrap',
  'for_time',
  'emom'
];

const VALID_CARDIO_POLICY_SET: ReadonlySet<string> = new Set([
  'required',
  'prohibited',
  'optional',
  'prefer_if_available'
]);

const VALID_MODE_SET: ReadonlySet<string> = new Set([
  'standalone',
  'executed',
  'planned'
]);

const RUNTIME_MAX_FUNCTIONAL_POOL_SIZE = 18;
const RUNTIME_MAX_CARDIO_POOL_SIZE = 9;
const RUNTIME_MAX_TUPLES = 2400;

function deriveLegacySingleCardio(
  cardioMovements: readonly MetconMovementItem[]
): MetconMovementItem | undefined {
  return cardioMovements.length === 1 ? cardioMovements[0] : undefined;
}

function isSupportedGeneratorFormat(
  value: unknown
): value is MetconSupportedGeneratorFormat {
  return value === 'amrap' || value === 'for_time' || value === 'emom';
}

function pickRandomElement<T>(array: readonly T[], prng: () => number): T {
  const index = Math.min(array.length - 1, Math.floor(prng() * array.length));
  return array[index];
}

export interface PrescriptionUnitPriorityInput {
  candidate: Pick<MetconCandidate, 'isCardio' | 'primaryPattern'>;
  format: MetconSupportedGeneratorFormat;
  profileId?: ConditioningProfileId | null;
  preferCalories?: boolean;
}

const EMOM_INTRINSICALLY_TIMED_PATTERNS: ReadonlySet<string> = new Set([
  'core_stability',
  'carry'
]);

const EMOM_POWER_SPRINT_TIMED_PATTERNS: ReadonlySet<string> = new Set([
  'cyclic_cardio',
  'locomotion',
  'ballistic_power',
  'core_stability',
  'carry'
]);

/**
 * Resolves deterministic prescription unit priority based on format, conditioning profile,
 * and movement semantics (M.4.3.4-B3 / G-04).
 */
export function resolvePreferredPrescriptionUnits(
  params: PrescriptionUnitPriorityInput
): readonly MetconPrescriptionUnit[] {
  const baseOrder: readonly MetconPrescriptionUnit[] = params.preferCalories
    ? ['calorie', 'metri', 'secondi', 'ripetizioni']
    : ['ripetizioni', 'metri', 'secondi', 'calorie'];

  if (params.format !== 'emom') {
    return baseOrder;
  }

  const preferSeconds =
    params.profileId === 'power_sprint'
      ? params.candidate.isCardio ||
        EMOM_POWER_SPRINT_TIMED_PATTERNS.has(params.candidate.primaryPattern)
      : EMOM_INTRINSICALLY_TIMED_PATTERNS.has(params.candidate.primaryPattern);

  if (!preferSeconds) {
    return baseOrder;
  }

  return ['secondi', ...baseOrder.filter(unit => unit !== 'secondi')];
}

function buildMovementFromCandidate(
  candidate: MetconCandidate,
  durationMin: number,
  type: MetconSupportedGeneratorFormat,
  preferCalories: boolean = false,
  variants: readonly ExerciseVariant[] = INITIAL_EXERCISE_VARIANTS,
  scalingContext?: PrescriptionScalingContext,
  profileId?: ConditioningProfileId | null
): MetconMovementItem | null {
  const orderedUnits = resolvePreferredPrescriptionUnits({
    candidate,
    format: type,
    profileId,
    preferCalories
  });

  let chosenPrescription: (typeof candidate.prescriptions)[number] | undefined;
  let scaledVal: number | null = null;

  const effectiveScalingContext: PrescriptionScalingContext = {
    ...scalingContext,
    laterality: scalingContext?.laterality ?? candidate.metadata.laterality
  };

  for (const unit of orderedUnits) {
    const match = candidate.prescriptions.find(p => p.unit === unit);
    if (!match) continue;
    const candidateScaled = scalePrescriptionForDuration(
      match,
      durationMin,
      type,
      effectiveScalingContext
    );
    if (candidateScaled !== null) {
      chosenPrescription = match;
      scaledVal = candidateScaled;
      break;
    }
  }

  if (!chosenPrescription || scaledVal === null) {
    return null;
  }

  return {
    variantId: candidate.variantId,
    name: candidate.name,
    repsOrDist: formatPrescriptionLabel(chosenPrescription.unit, scaledVal),
    prescriptionUnit: chosenPrescription.unit,
    repsNum: chosenPrescription.unit === 'ripetizioni' ? scaledVal : undefined,
    caloriesKcal: chosenPrescription.unit === 'calorie' ? scaledVal : undefined,
    distanceMeters: chosenPrescription.unit === 'metri' ? scaledVal : undefined,
    ...(chosenPrescription.unit === 'secondi' ? { durationSec: scaledVal } : {}),
    weightKg: undefined,
    note: candidate.note,
    semanticSnapshot: buildMetconMovementSemanticSnapshot({
      variantId: candidate.variantId,
      name: candidate.name,
      variants
    })
  };
}

function buildIntervalFailureResult(params: {
  title: string;
  status: Exclude<GeneratedMetconBase['status'], 'complete'>;
  error: string;
  instructions?: string;
  seedMeta?: { seed: string; isAutoGenerated: boolean };
  catalogFingerprint?: string;
  profileId?: ConditioningProfileId | null;
  profileSource?: MetconProfileSource;
  intensity?: MetconIntensityLevel | null;
  hardFilterReport?: MetconHardFilterReport;
  selectionDiagnostics?: MetconRuntimeSelectionDiagnostics;
  spaceDiagnostics?: MetconSpaceGenerationDiagnostics;
  fallbackDiagnostics?: MetconFallbackDiagnostics;
  reasons?: string[];
}): IntervalGeneratedMetcon {
  return {
    id: createMetconEntityId(),
    title: params.title,
    type: 'interval',
    durationMin: null,
    timeCapSec: null,
    cardioMovements: [],
    cardioMovement: undefined,
    functionalMovements: [],
    allMovements: [],
    instructions: params.instructions ?? params.error,
    status: params.status,
    isPersistableToRoutine: false,
    persistenceBlockReason: params.error,
    reasons: params.reasons ?? [params.error],
    error: params.error,
    ...(params.catalogFingerprint !== undefined
      ? { catalogFingerprint: params.catalogFingerprint }
      : {}),
    ...(params.profileId !== undefined ? { profileId: params.profileId } : {}),
    ...(params.profileSource !== undefined
      ? { profileSource: params.profileSource }
      : {}),
    ...(params.intensity !== undefined ? { intensity: params.intensity } : {}),
    ...(params.hardFilterReport ? { hardFilterReport: params.hardFilterReport } : {}),
    ...(params.selectionDiagnostics
      ? { selectionDiagnostics: params.selectionDiagnostics }
      : {}),
    ...(params.spaceDiagnostics ? { spaceDiagnostics: params.spaceDiagnostics } : {}),
    ...(params.fallbackDiagnostics
      ? { fallbackDiagnostics: params.fallbackDiagnostics }
      : {}),
    ...(params.seedMeta
      ? {
          seed: params.seedMeta.seed,
          isSeedAutoGenerated: params.seedMeta.isAutoGenerated
        }
      : {})
  };
}

function buildInvalidOptionsResult(
  options: GeneratorOptions,
  error: string,
  seedMeta?: { seed: string; isAutoGenerated: boolean },
  catalogFingerprint?: string,
  hardFilterReport?: MetconHardFilterReport,
  resolvedType?: MetconRuntimeValidationFormat
): AnyGeneratedMetcon {
  if (resolvedType === 'interval' || options.preferredType === 'interval') {
    return buildIntervalFailureResult({
      title: 'Metcon INTERVAL incompleto (parametri non validi)',
      status: 'invalid_options',
      error,
      seedMeta,
      catalogFingerprint,
      hardFilterReport
    });
  }

  const fallbackType: MetconSupportedGeneratorFormat =
    resolvedType ??
    (isSupportedGeneratorFormat(options.preferredType)
      ? options.preferredType
      : 'amrap');

  return {
    id: createMetconEntityId(),
    title: 'Metcon incompleto (parametri non validi)',
    type: fallbackType,
    durationMin: 0,
    timeCapSec: 0,
    cardioMovements: [],
    cardioMovement: undefined,
    functionalMovements: [],
    allMovements: [],
    instructions: error,
    status: 'invalid_options',
    reasons: [error],
    error,
    catalogFingerprint,
    ...(hardFilterReport ? { hardFilterReport } : {}),
    ...(seedMeta
      ? {
          seed: seedMeta.seed,
          isSeedAutoGenerated: seedMeta.isAutoGenerated
        }
      : {})
  };
}

function compareAsciiStrings(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/**
 * Deterministic tagged canonical serializer preserving exact semantic distinctions:
 * - `undefined` ("u") vs `null` ("n") vs `false` ("b:0") vs `0` ("d:0") vs `-0` ("d:-0") vs `""` ('s:""')
 * - explicit own property `{ a: undefined }` vs omitted property `{}`
 * - array element order
 * - sorted object keys (key-order-independent)
 * - safe cycle / non-serializable detection (returns `null` -> fail-open bypasses cache)
 */
function canonicalSerializeValue(
  value: unknown,
  ancestors: Set<object> = new Set()
): string | null {
  if (value === undefined) return 'u';
  if (value === null) return 'n';
  const t = typeof value;
  if (t === 'boolean') return value ? 'b:1' : 'b:0';
  if (t === 'number') {
    const n = value as number;
    if (Number.isNaN(n)) return 'd:NaN';
    if (Object.is(n, -0)) return 'd:-0';
    if (n === Infinity) return 'd:+Inf';
    if (n === -Infinity) return 'd:-Inf';
    return `d:${String(n)}`;
  }
  if (t === 'string') return `s:${JSON.stringify(value)}`;
  if (t === 'bigint') return `bi:${String(value)}`;
  if (t !== 'object') return null;

  const obj = value as object;
  if (ancestors.has(obj)) return null;
  ancestors.add(obj);

  try {
    if (obj instanceof Date) {
      const ms = obj.getTime();
      return Number.isNaN(ms) ? 'dt:NaN' : `dt:${ms}`;
    }
    if (obj instanceof Set) {
      const items: string[] = [];
      for (const item of obj.values()) {
        const s = canonicalSerializeValue(item, ancestors);
        if (s === null) return null;
        items.push(s);
      }
      items.sort(compareAsciiStrings);
      return `set:[${items.join(',')}]`;
    }
    if (obj instanceof Map) {
      const entries: string[] = [];
      for (const [k, v] of obj.entries()) {
        const sk = canonicalSerializeValue(k, ancestors);
        const sv = canonicalSerializeValue(v, ancestors);
        if (sk === null || sv === null) return null;
        entries.push(`${sk}=>${sv}`);
      }
      entries.sort(compareAsciiStrings);
      return `map:{${entries.join(',')}}`;
    }
    if (Array.isArray(obj)) {
      const parts: string[] = new Array(obj.length);
      for (let i = 0; i < obj.length; i++) {
        const s = canonicalSerializeValue(obj[i], ancestors);
        if (s === null) return null;
        parts[i] = s;
      }
      return `a:[${parts.join(',')}]`;
    }
    const record = obj as Record<string, unknown>;
    const keys = Object.keys(record).sort(compareAsciiStrings);
    const parts: string[] = new Array(keys.length);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      const sv = canonicalSerializeValue(record[key], ancestors);
      if (sv === null) return null;
      parts[i] = `${JSON.stringify(key)}:${sv}`;
    }
    return `o:{${parts.join(',')}}`;
  } finally {
    ancestors.delete(obj);
  }
}

function buildVariantByIdMap(
  sourceVariants: readonly ExerciseVariant[]
): Map<string, ExerciseVariant> {
  // Mirrors metconValidation.ts:342-347 (last-write-wins for string ids)
  const map = new Map<string, ExerciseVariant>();
  for (const v of sourceVariants) {
    if (v && typeof v.id === 'string') {
      map.set(v.id, v);
    }
  }
  return map;
}

function serializeMovementForValidation(mov: MetconMovementItem): string | null {
  if (!mov || typeof mov !== 'object') {
    return canonicalSerializeValue(mov);
  }
  return canonicalSerializeValue({
    variantId: mov.variantId,
    name: mov.name,
    repsOrDist: mov.repsOrDist,
    prescriptionUnit: mov.prescriptionUnit,
    repsNum: mov.repsNum,
    caloriesKcal: mov.caloriesKcal,
    distanceMeters: mov.distanceMeters,
    durationSec: mov.durationSec
  });
}

function serializeExcludedRedundancyGroups(
  groups: readonly string[] | undefined
): string | null {
  if (groups === undefined) return 'u';
  if (!Array.isArray(groups)) return canonicalSerializeValue(groups);
  const normalized = Array.from(
    new Set(groups.map(g => normalizeRedundancyGroup(g)))
  ).sort((a, b) => {
    if (a === b) return 0;
    if (a === null) return -1;
    if (b === null) return 1;
    return compareAsciiStrings(a, b);
  });
  return canonicalSerializeValue(normalized);
}

function hasConditionalMovementInCandidate(
  candidate: AnyGeneratedMetcon,
  variantById: ReadonlyMap<string, ExerciseVariant>
): boolean {
  const allMovements = Array.isArray(candidate.allMovements) ? candidate.allMovements : [];
  for (const mov of allMovements) {
    const id = mov?.variantId;
    if (typeof id !== 'string' || id.length === 0) continue;
    const variant = variantById.get(id);
    if (!variant) continue;
    if (normalizeVariantMetconMetadata(variant).eligibility === 'conditional') {
      return true;
    }
  }
  return false;
}

function serializeIntervalStationForValidation(station: MetconStation): string | null {
  if (!station || typeof station !== 'object') {
    return canonicalSerializeValue(station);
  }
  const serializedMovements = Array.isArray(station.movements)
    ? station.movements.map(m => serializeMovementForValidation(m))
    : null;
  if (serializedMovements && serializedMovements.some(s => s === null)) {
    return null;
  }
  return canonicalSerializeValue({
    id: station.id,
    order: station.order,
    rounds: station.rounds,
    completionTrigger: station.completionTrigger,
    workSec:
      station.completionTrigger === 'duration'
        ? station.workSec
        : 'workSec' in station
          ? (station as { workSec?: unknown }).workSec
          : undefined,
    restAfterSec: station.restAfterSec,
    movements: serializedMovements ?? station.movements
  });
}

function serializeIntervalSequenceForValidation(
  seq: MetconIntervalSequenceSpec | undefined
): string | null {
  if (seq === undefined) return 'u';
  if (!seq || typeof seq !== 'object') {
    return canonicalSerializeValue(seq);
  }
  let stationsKey: string | null;
  if (!Array.isArray(seq.stations)) {
    stationsKey = canonicalSerializeValue(seq.stations);
  } else {
    const parts: string[] = new Array(seq.stations.length);
    for (let i = 0; i < seq.stations.length; i++) {
      const s = serializeIntervalStationForValidation(seq.stations[i]);
      if (s === null) return null;
      parts[i] = s;
    }
    stationsKey = `a:[${parts.join(',')}]`;
  }
  if (stationsKey === null) return null;

  return canonicalSerializeValue({
    repeatMode: seq.repeatMode,
    rounds: seq.rounds,
    restMode: seq.restMode,
    restAfterSequenceSec: seq.restAfterSequenceSec,
    restBetweenRoundsSec: seq.restBetweenRoundsSec,
    includeFinalRest: seq.includeFinalRest,
    stationsKey
  });
}

function serializePrecomputedPlanForValidation(
  plan: IntervalExecutionPlan | undefined
): string | null {
  if (plan === undefined) return 'u';
  if (!plan || typeof plan !== 'object') {
    return canonicalSerializeValue(plan);
  }
  const stepsSummary = Array.isArray(plan.steps)
    ? plan.steps.map(step => {
        if (!step || typeof step !== 'object') return canonicalSerializeValue(step);
        if (step.kind === 'rest') {
          return canonicalSerializeValue({
            stepIndex: step.stepIndex,
            kind: step.kind,
            durationSec: step.durationSec,
            restReason: step.restReason,
            isFinalRest: step.isFinalRest,
            roundNumber: step.roundNumber,
            totalRounds: step.totalRounds,
            stationId: step.stationId,
            stationOrder: step.stationOrder
          });
        }
        return canonicalSerializeValue({
          stepIndex: step.stepIndex,
          kind: step.kind,
          stationId: step.stationId,
          stationOrder: step.stationOrder,
          roundNumber: step.roundNumber,
          totalRounds: step.totalRounds,
          stationRepetition: step.stationRepetition,
          totalStationRepetitions: step.totalStationRepetitions,
          durationSec: step.kind === 'work' ? step.durationSec : undefined,
          stationResultIndex: step.stationResultIndex,
          movements: Array.isArray(step.movements)
            ? step.movements.map((m: MetconMovementItem) => serializeMovementForValidation(m))
            : step.movements
        });
      })
    : canonicalSerializeValue(plan.steps);
  if (Array.isArray(stepsSummary) && stepsSummary.some(s => s === null)) {
    return null;
  }
  return canonicalSerializeValue({
    effectiveIncludeFinalRest: plan.effectiveIncludeFinalRest,
    durationSummary: plan.durationSummary,
    stationSlots: plan.stationSlots,
    stepsSummary
  });
}

function buildIntervalSectionForValidationKey(
  candidate: AnyGeneratedMetcon,
  context: MetconValidationContext
): string | null {
  const intervalCandidate = candidate.type === 'interval' ? candidate : undefined;
  const rawCandidateSequence = (candidate as { intervalSequence?: MetconIntervalSequenceSpec })
    .intervalSequence;
  const seqKey = serializeIntervalSequenceForValidation(rawCandidateSequence);
  if (seqKey === null) return null;

  const precomputedPlanKey = serializePrecomputedPlanForValidation(
    context.precomputedIntervalPlan
  );
  if (precomputedPlanKey === null) return null;

  const intervalOptionsKey = canonicalSerializeValue(context.intervalOptions);
  if (intervalOptionsKey === null) return null;

  const intervalMetaKey = canonicalSerializeValue({
    timingContract: intervalCandidate?.timingContract,
    intervalDurationSummary: intervalCandidate?.intervalDurationSummary,
    temporalFeasibility: intervalCandidate?.temporalFeasibility
      ? {
          protocolType: intervalCandidate.temporalFeasibility.protocolType,
          status: intervalCandidate.temporalFeasibility.status,
          prescribedDurationSec: intervalCandidate.temporalFeasibility.prescribedDurationSec,
          deterministicKnownDurationSec:
            intervalCandidate.temporalFeasibility.deterministicKnownDurationSec,
          temporalViolations: intervalCandidate.temporalFeasibility.temporalViolations,
          hasHardViolations: intervalCandidate.temporalFeasibility.hasHardViolations,
          isCertifiedFeasible: intervalCandidate.temporalFeasibility.isCertifiedFeasible
        }
      : undefined
  });
  if (intervalMetaKey === null) return null;

  return `seq:${seqKey}|opts:${intervalOptionsKey}|plan:${precomputedPlanKey}|meta:${intervalMetaKey}`;
}

export interface CanonicalValidationKeyOptions {
  readonly variantById?: ReadonlyMap<string, ExerciseVariant>;
  /**
   * Optional precomputed canonical serialization for fields constant across a single
   * `generateRandomMetcon()` call (`inventory`, `contextAnalysis`, `sourceVariants` fingerprint).
   * When omitted, all context fields and referenced source variant payloads are serialized directly.
   */
  readonly precomputedContextKey?: string;
}

/**
 * Builds the canonical semantic equivalence key for `validateGeneratedMetcon(candidate, context)`.
 *
 * Includes every field read by `metconValidation.ts` and `evaluateCandidateHardConstraints()`
 * while excluding purely descriptive/diagnostic metadata (`id`, `title`, `instructions`, `reasons`,
 * `seed`, `generationMetadata`, `spaceDiagnostics`, `hardFilterReport`, `movement.note`,
 * `movement.weightKg`, `movement.semanticSnapshot`, `station.label`, `stationOrderingApplied`,
 * `intervalProfileCoherenceDiagnostic`, `isPersistableToRoutine`, `persistenceBlockReason`).
 *
 * Legacy formats (`amrap`, `for_time`, `emom`) preserve the exact `v1|...` key untouched.
 * For `candidate.type === 'interval'` or `context.expectedFormat === 'interval'`, emits
 * an isolated `v2|interval|...` namespace including canonical serializations of `intervalSequence`,
 * `intervalOptions`, `timingContract`, `intervalDurationSummary`, `temporalFeasibility`, and
 * `precomputedIntervalPlan`.
 *
 * Sound `allowConditional` invariance:
 * Per `metconHardFilter.ts:638`, `hardFilterContext.allowConditional` is inspected ONLY when
 * `metadata.eligibility === 'conditional'`. When no movement in `candidate.allMovements` resolves
 * to a `conditional` variant, `allowConditional` is mathematically invariant and normalized to
 * `false` so identical eligible-only compositions validated at L0/L1 hit the cache at L2.
 * Whenever any movement IS `conditional`, the exact boolean `allowConditional === true` is kept.
 *
 * Returns `null` if any input contains cycles or non-serializable values (fail-open).
 */
export function buildCanonicalMetconValidationKey(
  candidate: AnyGeneratedMetcon,
  context: MetconValidationContext,
  opts?: CanonicalValidationKeyOptions
): string | null {
  if (!candidate || typeof candidate !== 'object') return null;

  const variantById =
    opts?.variantById ?? buildVariantByIdMap(context.sourceVariants);

  const serializeMovementArray = (
    items: readonly MetconMovementItem[] | undefined
  ): string | null => {
    if (!Array.isArray(items)) return canonicalSerializeValue(items);
    const parts: string[] = new Array(items.length);
    for (let i = 0; i < items.length; i++) {
      const s = serializeMovementForValidation(items[i]);
      if (s === null) return null;
      parts[i] = s;
    }
    return `a:[${parts.join(',')}]`;
  };

  const cardioKey =
    candidate.cardioMovement === undefined
      ? 'u'
      : serializeMovementForValidation(candidate.cardioMovement);
  if (cardioKey === null) return null;

  const cardiosKey =
    candidate.cardioMovements === undefined
      ? 'u'
      : serializeMovementArray(candidate.cardioMovements);
  if (cardiosKey === null) return null;

  const fnKey = serializeMovementArray(candidate.functionalMovements);
  if (fnKey === null) return null;

  const allKey = serializeMovementArray(candidate.allMovements);
  if (allKey === null) return null;

  const hasConditional = hasConditionalMovementInCandidate(candidate, variantById);
  const effectiveAllowConditional = hasConditional
    ? context.hardFilterContext.allowConditional === true
    : false;

  let baseContextKey: string | null;
  if (opts?.precomputedContextKey !== undefined) {
    baseContextKey = opts.precomputedContextKey;
  } else {
    const invKey = canonicalSerializeValue(context.hardFilterContext.inventory);
    const ctxAnaKey = canonicalSerializeValue(context.hardFilterContext.contextAnalysis);
    const exclGroupsKey = serializeExcludedRedundancyGroups(
      context.hardFilterContext.excludedRedundancyGroups
    );
    if (invKey === null || ctxAnaKey === null || exclGroupsKey === null) {
      return null;
    }

    // Serialize exact validation-relevant source variant entries referenced by candidate movements
    const refIds = new Set<string>();
    const collectIds = (items: readonly MetconMovementItem[] | undefined) => {
      if (!Array.isArray(items)) return;
      for (const m of items) {
        if (m && typeof m.variantId === 'string') refIds.add(m.variantId);
      }
    };
    collectIds(candidate.allMovements);
    collectIds(candidate.cardioMovements);
    if (candidate.cardioMovement && typeof candidate.cardioMovement.variantId === 'string') {
      refIds.add(candidate.cardioMovement.variantId);
    }
    collectIds(candidate.functionalMovements);

    const sortedRefIds = Array.from(refIds).sort(compareAsciiStrings);
    const variantParts: string[] = [];
    for (const id of sortedRefIds) {
      const v = variantById.get(id);
      const vs =
        v === undefined
          ? 'missing'
          : canonicalSerializeValue({
              id: v.id,
              name: v.name,
              isArchived: v.isArchived,
              category: v.category,
              primaryPattern: v.primaryPattern,
              secondaryPatterns: v.secondaryPatterns,
              muscleGroup: v.muscleGroup,
              secondaryMuscles: v.secondaryMuscles,
              metconMetadata: v.metconMetadata
            });
      if (vs === null) return null;
      variantParts.push(`${JSON.stringify(id)}:${vs}`);
    }

    baseContextKey = `ctx:{inv:${invKey},ana:${ctxAnaKey},bw:${canonicalSerializeValue(context.hardFilterContext.bodyweightOnly)},lvl:${canonicalSerializeValue(context.hardFilterContext.userLevel)},hi:${canonicalSerializeValue(context.hardFilterContext.excludeHighImpactPostFatigue)},eg:${exclGroupsKey},vars:{${variantParts.join(',')}}}`;
  }

  const headerKey = canonicalSerializeValue({
    status: candidate.status,
    type: candidate.type,
    durationMin: candidate.durationMin,
    timeCapSec: candidate.timeCapSec,
    targetRounds: candidate.targetRounds,
    emomMode: candidate.emomMode,
    emomIntervalSec: candidate.emomIntervalSec,
    emomTotalIntervals: candidate.emomTotalIntervals,
    requestedDurationMin: context.requestedDurationMin,
    expectedFormat: context.expectedFormat,
    expectedEmomMode: context.expectedEmomMode,
    expectedEmomIntervalSec: context.expectedEmomIntervalSec,
    cardioPolicy: context.cardioPolicy,
    expectedFunctionalCount: context.expectedFunctionalCount,
    expectedCardioCount: context.expectedCardioCount,
    requireCanonicalCardioMovements: context.requireCanonicalCardioMovements,
    hardFilterFormat: context.hardFilterContext.format,
    effectiveAllowConditional
  });
  if (headerKey === null) return null;

  const hasStrayLegacyIntervalSeq =
    (candidate as { intervalSequence?: unknown }).intervalSequence !== undefined;
  const isIntervalNamespace =
    candidate.type === 'interval' ||
    context.expectedFormat === 'interval' ||
    hasStrayLegacyIntervalSeq;

  if (isIntervalNamespace) {
    const intervalSectionKey = buildIntervalSectionForValidationKey(candidate, context);
    if (intervalSectionKey === null) return null;
    return `v2|interval|${headerKey}|cr:${cardioKey}|crs:${cardiosKey}|fn:${fnKey}|all:${allKey}|iv:${intervalSectionKey}|${baseContextKey}`;
  }

  return `v1|${headerKey}|cr:${cardioKey}|crs:${cardiosKey}|fn:${fnKey}|all:${allKey}|${baseContextKey}`;
}

export interface MetconValidationCacheStats {
  readonly hits: number;
  readonly misses: number;
  readonly uniqueInputs: number;
  readonly duplicateInputsSkipped: number;
}

export type MetconValidationCacheLookup =
  | {
      readonly cacheHit: true;
      readonly key: string;
      readonly result: MetconValidationResult;
    }
  | {
      readonly cacheHit: false;
      readonly key: string | null;
    };

export interface MetconValidationCache {
  lookupCached(
    candidate: AnyGeneratedMetcon,
    context: MetconValidationContext
  ): MetconValidationCacheLookup;
  storeValidationResult(
    key: string | null,
    result: MetconValidationResult
  ): void;
  validate(
    candidate: AnyGeneratedMetcon,
    context: MetconValidationContext
  ): {
    readonly result: MetconValidationResult;
    readonly cacheHit: boolean;
  };
  getStats(): MetconValidationCacheStats;
}

/**
 * Creates a strictly local, non-persistent validation cache scoped to a single generation.
 * Caches both valid (`ok: true`) and invalid (`ok: false`) validation outcomes keyed by
 * `buildCanonicalMetconValidationKey()`. Never shared across separate generations.
 */
export function createMetconValidationCache(params?: {
  readonly sourceVariants?: readonly ExerciseVariant[];
  readonly catalogFingerprint?: string;
  readonly inventory?: MetconUserInventory;
  readonly contextAnalysis?: MetconContextAnalysis;
  readonly bodyweightOnly?: boolean;
  readonly userLevel?: TechnicalComplexityLevel;
  readonly excludeHighImpactPostFatigue?: boolean;
  readonly excludedRedundancyGroups?: readonly string[];
}): MetconValidationCache {
  const entries = new Map<string, { readonly ok: boolean; readonly errors: readonly string[] }>();
  let hits = 0;
  let misses = 0;
  let uncacheableUniqueCalls = 0;

  const variantById = params?.sourceVariants
    ? buildVariantByIdMap(params.sourceVariants)
    : undefined;

  let precomputedContextKey: string | undefined;
  if (params?.sourceVariants && params.catalogFingerprint !== undefined) {
    const invKey = canonicalSerializeValue(params.inventory);
    const anaKey = canonicalSerializeValue(params.contextAnalysis);
    const exclKey = serializeExcludedRedundancyGroups(params.excludedRedundancyGroups);
    if (invKey !== null && anaKey !== null && exclKey !== null) {
      precomputedContextKey = `ctx:{inv:${invKey},ana:${anaKey},bw:${canonicalSerializeValue(params.bodyweightOnly)},lvl:${canonicalSerializeValue(params.userLevel)},hi:${canonicalSerializeValue(params.excludeHighImpactPostFatigue)},eg:${exclKey},cat:${JSON.stringify(params.catalogFingerprint)}}`;
    }
  }

  const resolveKey = (
    candidate: AnyGeneratedMetcon,
    context: MetconValidationContext
  ): string | null => {
    const canReusePrecomputed =
      precomputedContextKey !== undefined &&
      context.sourceVariants === params?.sourceVariants &&
      context.hardFilterContext.inventory === params?.inventory &&
      context.hardFilterContext.contextAnalysis === params?.contextAnalysis &&
      context.hardFilterContext.bodyweightOnly === params?.bodyweightOnly &&
      context.hardFilterContext.userLevel === params?.userLevel &&
      context.hardFilterContext.excludeHighImpactPostFatigue ===
        params?.excludeHighImpactPostFatigue &&
      context.hardFilterContext.excludedRedundancyGroups ===
        params?.excludedRedundancyGroups;

    return buildCanonicalMetconValidationKey(candidate, context, {
      ...(variantById && context.sourceVariants === params?.sourceVariants
        ? { variantById }
        : {}),
      ...(canReusePrecomputed ? { precomputedContextKey } : {})
    });
  };

  const lookupCached = (
    candidate: AnyGeneratedMetcon,
    context: MetconValidationContext
  ): MetconValidationCacheLookup => {
    const key = resolveKey(candidate, context);
    if (key !== null) {
      const cached = entries.get(key);
      if (cached !== undefined) {
        hits++;
        return {
          cacheHit: true,
          key,
          result: { ok: cached.ok, errors: [...cached.errors] }
        };
      }
    }
    return {
      cacheHit: false,
      key
    };
  };

  const storeValidationResult = (
    key: string | null,
    result: MetconValidationResult
  ): void => {
    misses++;
    if (key !== null) {
      entries.set(key, {
        ok: result.ok,
        errors: Object.freeze([...result.errors])
      });
    } else {
      uncacheableUniqueCalls++;
    }
  };

  return {
    lookupCached,
    storeValidationResult,
    validate(candidate, context) {
      const lookup = lookupCached(candidate, context);
      if (lookup.cacheHit) {
        return {
          result: lookup.result,
          cacheHit: true
        };
      }

      const fresh = metconValidation.validateGeneratedMetcon(candidate, context);
      storeValidationResult(lookup.key, fresh);

      return {
        result: fresh,
        cacheHit: false
      };
    },
    getStats() {
      return {
        hits,
        misses,
        uniqueInputs: entries.size + uncacheableUniqueCalls,
        duplicateInputsSkipped: hits
      };
    }
  };
}

export interface ValidationBudgetState {
  used: number;
  rejected: number;
  readonly maxAttempts: number;
  exhausted: boolean;
  attemptsByFormat: Partial<Record<MetconRuntimeValidationFormat, number>>;
  rejectedByFormat: Partial<Record<MetconRuntimeValidationFormat, number>>;
  attemptedFormats: MetconRuntimeValidationFormat[];
  skippedFormatsDueToBudget: MetconRuntimeValidationFormat[];
}

export function createGlobalValidationBudget(
  maxAttempts: number = METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS
): ValidationBudgetState {
  return {
    used: 0,
    rejected: 0,
    maxAttempts,
    exhausted: false,
    attemptsByFormat: {},
    rejectedByFormat: {},
    attemptedFormats: [],
    skippedFormatsDueToBudget: []
  };
}

export function getGlobalBudgetDiagnosticsFields(
  budget: ValidationBudgetState,
  validationCache: MetconValidationCache
) {
  const cacheStats = validationCache.getStats();
  return {
    validationAttempts: budget.used,
    maxValidationAttempts: budget.maxAttempts,
    remainingValidationAttempts: Math.max(0, budget.maxAttempts - budget.used),
    rejectedByValidationCount: budget.rejected,
    validationBudgetExhausted: budget.exhausted,
    validationAttemptsByFormat: Object.freeze({ ...budget.attemptsByFormat }),
    attemptedFormats: Object.freeze([...budget.attemptedFormats]),
    skippedFormatsDueToBudget: Object.freeze([...budget.skippedFormatsDueToBudget]),
    validationCacheHits: cacheStats.hits,
    validationCacheMisses: cacheStats.misses,
    validationUniqueInputs: cacheStats.uniqueInputs,
    validationDuplicateInputsSkipped: cacheStats.duplicateInputsSkipped
  };
}

/**
 * Runs a single validation through the shared global `64`-attempt budget and
 * `MetconValidationCache`. Executes a pure cache-only lookup first so cache hits
 * are always served without consuming budget (even when `used === maxAttempts`),
 * checks the budget limit exclusively on cache miss, executes validation once,
 * increments the global counter once, and stores the validated result in cache.
 */
export function validateCandidateWithGlobalBudget(params: {
  candidate: AnyGeneratedMetcon;
  validationContext: MetconValidationContext;
  format: MetconRuntimeValidationFormat;
  validationBudget: ValidationBudgetState;
  validationCache: MetconValidationCache;
}): {
  readonly ok: boolean;
  readonly errors: string[];
  readonly consumedValidationAttempt: boolean;
  readonly cacheHit: boolean;
  readonly budgetExhaustedBeforeValidation: boolean;
} {
  const {
    candidate,
    validationContext,
    format,
    validationBudget,
    validationCache
  } = params;

  // 1. Ricerca cache-only del candidato (mai bloccata dal budget)
  const cachedLookup = validationCache.lookupCached(candidate, validationContext);
  if (cachedLookup.cacheHit) {
    const cachedResult = cachedLookup.result;
    if (!cachedResult.ok) {
      return {
        ok: false,
        errors: cachedResult.errors,
        consumedValidationAttempt: false,
        cacheHit: true,
        budgetExhaustedBeforeValidation: false
      };
    }
    return {
      ok: true,
      errors: [],
      consumedValidationAttempt: false,
      cacheHit: true,
      budgetExhaustedBeforeValidation: false
    };
  }

  // 2. Verifica del budget esclusivamente in caso di cache miss
  if (validationBudget.used >= validationBudget.maxAttempts) {
    validationBudget.exhausted = true;
    return {
      ok: false,
      errors: [
        `Budget massimo di validazione (${validationBudget.maxAttempts} tentativi) esaurito prima della validazione finale.`
      ],
      consumedValidationAttempt: false,
      cacheHit: false,
      budgetExhaustedBeforeValidation: true
    };
  }

  // 3. Esecuzione della validazione effettiva
  const validation = metconValidation.validateGeneratedMetcon(
    candidate,
    validationContext
  );

  // 4. Incremento del contatore globale per la validazione effettivamente eseguita
  validationBudget.used++;
  validationBudget.attemptsByFormat[format] =
    (validationBudget.attemptsByFormat[format] ?? 0) + 1;

  // 5. Memorizzazione del risultato nella cache
  validationCache.storeValidationResult(cachedLookup.key, validation);

  if (!validation.ok) {
    return {
      ok: false,
      errors: validation.errors,
      consumedValidationAttempt: true,
      cacheHit: false,
      budgetExhaustedBeforeValidation: false
    };
  }

  return {
    ok: true,
    errors: [],
    consumedValidationAttempt: true,
    cacheHit: false,
    budgetExhaustedBeforeValidation: false
  };
}

interface CandidateAssemblyInput {
  cardioMovements: MetconMovementItem[];
  functionalMovements: MetconMovementItem[];
  emomPlan?: EmomExactPlan;
  hardFilterReport: MetconHardFilterReport;
  effectiveCardioPolicy: MetconCardioPolicy;
  spaceDiagnostics: MetconSpaceGenerationDiagnostics;
  usedFunctionalCount: MetconMovementCountValue;
  usedCardioCount: MetconMovementCountValue;
  usedConditional: boolean;
  countReducedByFallback: boolean;
  reducedFromCount?: number;
  excludeHighImpactPostFatigue: boolean;
}

interface FormatAttemptSuccess {
  ok: true;
  metcon: GeneratedMetcon;
  hardFilterReport: MetconHardFilterReport;
  fallbackDiagnostics: MetconFallbackDiagnostics;
}

interface FormatAttemptFailure {
  ok: false;
  failureKind: 'missing_cardio' | 'insufficient_candidates' | 'invalid_options';
  error?: string;
  hardFilterReport: MetconHardFilterReport;
  spaceDiagnostics?: MetconSpaceGenerationDiagnostics;
  selectionDiagnostics?: MetconRuntimeSelectionDiagnostics;
  fallbackDiagnostics?: MetconFallbackDiagnostics;
}

type FormatAttemptResult = FormatAttemptSuccess | FormatAttemptFailure;

function selectCandidateFormatOrder(params: {
  profile: ConditioningProfileRuleSet | null;
  prng: () => number;
}): {
  order: MetconSupportedGeneratorFormat[];
  excludedUnsupportedFormats: MetconEngineSupportedProfileFormat[];
} {
  const { profile, prng } = params;
  const profilePreferredSupported = profile
    ? profile.preferredFormats.filter((fmt): fmt is MetconSupportedGeneratorFormat =>
        isSupportedGeneratorFormat(fmt)
      )
    : [];
  const excludedUnsupportedFormats: MetconEngineSupportedProfileFormat[] = profile
    ? profile.preferredFormats.filter(
        (fmt): fmt is MetconEngineSupportedProfileFormat => !isSupportedGeneratorFormat(fmt)
      )
    : [];

  if (profile && profile.workRestCharacter === 'short_burst_high_rest') {
    // Prioritize structured interval format (EMOM) ahead of continuous formats (for_time, amrap)
    // which are structurally incompatible with short-burst high-rest conditioning.
    const preferredContinuous = profilePreferredSupported.filter(f => f !== 'emom');
    const remainingContinuous = SUPPORTED_GENERATOR_FORMATS.filter(
      f => f !== 'emom' && !preferredContinuous.includes(f)
    );
    return {
      order: ['emom', ...preferredContinuous, ...remainingContinuous],
      excludedUnsupportedFormats
    };
  }

  const weightedPool: MetconSupportedGeneratorFormat[] = [];
  if (profile) {
    for (const fmt of SUPPORTED_GENERATOR_FORMATS) {
      const coherence = evaluateWorkRestCharacterFormatCoherence(
        profile.workRestCharacter,
        fmt
      );
      const isPreferred = profilePreferredSupported.includes(fmt);
      const weight =
        coherence.compatibility === 'aligned' && isPreferred
          ? 3
          : coherence.compatibility === 'aligned'
            ? 2
            : 1;
      for (let w = 0; w < weight; w++) {
        weightedPool.push(fmt);
      }
    }
  } else {
    weightedPool.push('amrap', 'amrap', 'for_time', 'emom');
  }

  const primary = pickRandomElement(weightedPool, prng);
  const remaining = SUPPORTED_GENERATOR_FORMATS.filter(f => f !== primary);
  let orderedRemaining: MetconSupportedGeneratorFormat[] = remaining;
  if (remaining.length === 2) {
    const scoreRemaining = (fmt: MetconSupportedGeneratorFormat): number => {
      if (!profile) return 1;
      const alignedScore =
        evaluateWorkRestCharacterFormatCoherence(profile.workRestCharacter, fmt)
          .compatibility === 'aligned'
          ? 2
          : 0;
      const prefScore = profilePreferredSupported.includes(fmt) ? 1 : 0;
      return alignedScore + prefScore;
    };
    const s0 = scoreRemaining(remaining[0]);
    const s1 = scoreRemaining(remaining[1]);
    if (s1 > s0 || (s1 === s0 && prng() >= 0.5)) {
      orderedRemaining = [remaining[1], remaining[0]];
    } else {
      orderedRemaining = [remaining[0], remaining[1]];
    }
  }

  return {
    order: [primary, ...orderedRemaining],
    excludedUnsupportedFormats
  };
}

function prefilterBuildableCandidates(params: {
  candidates: readonly MetconCandidate[];
  durationMin: number;
  format: MetconSupportedGeneratorFormat;
  preferCalories: boolean;
  sourceVariants: readonly ExerciseVariant[];
  scalingContext?: PrescriptionScalingContext;
  profileId?: ConditioningProfileId | null;
}): {
  buildable: MetconCandidate[];
  movementById: Map<string, MetconMovementItem>;
} {
  const buildable: MetconCandidate[] = [];
  const movementById = new Map<string, MetconMovementItem>();

  for (const cand of params.candidates) {
    const built = buildMovementFromCandidate(
      cand,
      params.durationMin,
      params.format,
      params.preferCalories,
      params.sourceVariants,
      params.scalingContext,
      params.profileId
    );
    if (built) {
      buildable.push(cand);
      movementById.set(cand.variantId, built);
    }
  }

  return { buildable, movementById };
}

function getCanonicalTupleKey(tuple: CandidateTuple): string {
  const fnKey = tuple.functionals
    .map(f => f.variantId)
    .sort(compareAsciiStrings)
    .join('|');
  const crKey = tuple.cardios
    .map(c => c.variantId)
    .sort(compareAsciiStrings)
    .join('|');
  return `${fnKey}::${crKey}`;
}

function deterministicShuffleTuples(
  tuples: readonly CandidateTuple[],
  seed: string
): CandidateTuple[] {
  const copy = [...tuples];
  const prng = createMulberry32Prng(hashSeedToUint32(seed));
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.floor(prng() * (i + 1)));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Orders candidate tuples deterministically (input-order-independent) for DA-03
 * hard assembly & validation prior to ranking.
 *
 * - If `tuples.length <= maxCount`, returns ALL tuples in canonical order.
 * - If `tuples.length > maxCount`, partitions tuples by `(functionalCount, cardioCount)`
 *   and interleaves seeded subsets round-robin so every partition enters the bounded
 *   validation window fairly without starvation.
 * - When `sliceToMaxCount === false`, preserves the exact interleaved ordering without
 *   dropping the tail so cache hits (which consume 0 budget) do not prematurely shorten
 *   the effective validation window before `validationBudget.used` reaches `maxAttempts`.
 */
function buildValidationWindow(params: {
  tuples: readonly CandidateTuple[];
  maxCount: number;
  cardioPolicy: MetconCardioPolicy;
  seed: string;
  sliceToMaxCount?: boolean;
}): CandidateTuple[] {
  const { tuples, maxCount, cardioPolicy, seed, sliceToMaxCount = true } = params;
  if (maxCount <= 0 || tuples.length === 0) return [];

  const canonical = [...tuples].sort((a, b) => {
    const ka = getCanonicalTupleKey(a);
    const kb = getCanonicalTupleKey(b);
    return compareAsciiStrings(ka, kb);
  });

  if (canonical.length <= maxCount) {
    return canonical;
  }

  const partitionMap = new Map<
    string,
    { readonly f: number; readonly c: number; readonly items: CandidateTuple[] }
  >();
  for (const tuple of canonical) {
    const f = tuple.functionals.length;
    const c = tuple.cardios.length;
    const key = `${f}:${c}`;
    let bucket = partitionMap.get(key);
    if (!bucket) {
      bucket = { f, c, items: [] };
      partitionMap.set(key, bucket);
    }
    bucket.items.push(tuple);
  }

  const preferCardioFirst =
    cardioPolicy === 'optional' || cardioPolicy === 'prefer_if_available';
  const sortedPartitions = Array.from(partitionMap.values()).sort((a, b) => {
    if (preferCardioFirst) {
      const aHas = a.c > 0 ? 0 : 1;
      const bHas = b.c > 0 ? 0 : 1;
      if (aHas !== bHas) return aHas - bHas;
    }
    if (a.f !== b.f) return a.f - b.f;
    return a.c - b.c;
  });

  const shuffledPartitions = sortedPartitions.map(p =>
    deterministicShuffleTuples(p.items, `${seed}::val_window_part_${p.f}_${p.c}`)
  );

  const interleaved: CandidateTuple[] = [];
  const maxLen = shuffledPartitions.reduce((acc, arr) => Math.max(acc, arr.length), 0);
  const limit = sliceToMaxCount ? maxCount : canonical.length;
  for (let i = 0; i < maxLen && interleaved.length < limit; i++) {
    for (let p = 0; p < shuffledPartitions.length && interleaved.length < limit; p++) {
      if (i < shuffledPartitions[p].length) {
        interleaved.push(shuffledPartitions[p][i]);
      }
    }
  }
  return interleaved;
}

function mergeSpaceDiagnostics(
  diagnosticsList: readonly MetconSpaceGenerationDiagnostics[]
): MetconSpaceGenerationDiagnostics {
  if (diagnosticsList.length === 1) {
    return diagnosticsList[0];
  }
  let initialFunctionalCount = 0;
  let initialCardioCount = 0;
  let candidatesRejectedByConstraints = 0;
  let boundedFunctionalPoolCount = 0;
  let boundedCardioPoolCount = 0;
  let tuplesEmitted = 0;
  let tupleEmissionAttempts = 0;
  let explorationSteps = 0;
  let maxExplorationBudgetSum = 0;
  let hasMaxExplorationBudget = false;
  let maxTuplesBudgetSum = 0;
  let hasMaxTuplesBudget = false;
  let explorationBudgetExhausted = false;
  let tupleBudgetExhausted = false;
  let functionalCombinationsEvaluated = 0;
  let cardioCompatibilityChecks = 0;
  let dfsNodesVisited = 0;
  let tuplesDiscardedByConstraintsOrRedundancy = 0;
  let stoppedEarly = false;
  let allInfeasible = true;
  let firstInfeasibleReason: MetconSpaceGenerationDiagnostics['infeasibleReason'] = null;

  for (const d of diagnosticsList) {
    initialFunctionalCount = Math.max(initialFunctionalCount, d.initialFunctionalCount);
    initialCardioCount = Math.max(initialCardioCount, d.initialCardioCount);
    candidatesRejectedByConstraints = Math.max(
      candidatesRejectedByConstraints,
      d.candidatesRejectedByConstraints
    );
    boundedFunctionalPoolCount = Math.max(boundedFunctionalPoolCount, d.boundedFunctionalPoolCount);
    boundedCardioPoolCount = Math.max(boundedCardioPoolCount, d.boundedCardioPoolCount);
    tuplesEmitted += d.tuplesEmitted;
    tupleEmissionAttempts += d.tupleEmissionAttempts;
    explorationSteps += d.explorationSteps;
    if (d.maxExplorationBudget !== null) {
      hasMaxExplorationBudget = true;
      maxExplorationBudgetSum += d.maxExplorationBudget;
    }
    if (d.maxTuplesBudget !== null) {
      hasMaxTuplesBudget = true;
      maxTuplesBudgetSum += d.maxTuplesBudget;
    }
    if (d.explorationBudgetExhausted) explorationBudgetExhausted = true;
    if (d.tupleBudgetExhausted) tupleBudgetExhausted = true;
    functionalCombinationsEvaluated += d.functionalCombinationsEvaluated;
    cardioCompatibilityChecks += d.cardioCompatibilityChecks;
    dfsNodesVisited += d.dfsNodesVisited;
    tuplesDiscardedByConstraintsOrRedundancy += d.tuplesDiscardedByConstraintsOrRedundancy;
    if (d.stoppedEarly) stoppedEarly = true;
    if (!d.requestInfeasible) {
      allInfeasible = false;
    } else if (firstInfeasibleReason === null && d.infeasibleReason !== null) {
      firstInfeasibleReason = d.infeasibleReason;
    }
  }

  return {
    initialFunctionalCount,
    initialCardioCount,
    candidatesRejectedByConstraints,
    boundedFunctionalPoolCount,
    boundedCardioPoolCount,
    maxExplorationBudget: hasMaxExplorationBudget ? maxExplorationBudgetSum : null,
    explorationSteps,
    dfsNodesVisited,
    functionalCombinationsEvaluated,
    cardioCompatibilityChecks,
    tupleEmissionAttempts,
    tuplesDiscardedByConstraintsOrRedundancy,
    tuplesEmitted,
    maxTuplesBudget: hasMaxTuplesBudget
      ? Math.min(RUNTIME_MAX_TUPLES, maxTuplesBudgetSum)
      : null,
    explorationBudgetExhausted,
    tupleBudgetExhausted,
    stoppedEarly,
    requestInfeasible: allInfeasible && diagnosticsList.length > 0,
    infeasibleReason: allInfeasible ? firstInfeasibleReason : null
  };
}

interface PrefilteredPoolResult {
  readonly buildable: MetconCandidate[];
  readonly movementById: Map<string, MetconMovementItem>;
}

interface LegacyFeasiblePartitionPlan {
  readonly f: number;
  readonly c: number;
  readonly emomPlan: EmomExactPlan | undefined;
  readonly fnBuild: PrefilteredPoolResult;
  readonly crBuild: PrefilteredPoolResult;
}

function formatEmomInfeasibilityError(params: {
  durationMin: number;
  evaluatedFunctionalCounts: ReadonlySet<number>;
  evaluatedCardioCounts: ReadonlySet<number>;
  evaluatedTotalCounts: ReadonlySet<number>;
}): string {
  const fnSorted = Array.from(params.evaluatedFunctionalCounts).sort((a, b) => a - b);
  const crSorted = Array.from(params.evaluatedCardioCounts).sort((a, b) => a - b);
  const totalSorted = Array.from(params.evaluatedTotalCounts).sort((a, b) => a - b);

  const breakdownParts: string[] = [];
  if (fnSorted.length > 0) {
    breakdownParts.push(`funzionali: ${fnSorted.join(', ')}`);
  }
  if (crSorted.length > 0) {
    breakdownParts.push(`cardio: ${crSorted.join(', ')}`);
  }
  const breakdownSuffix =
    breakdownParts.length > 0 ? ` (${breakdownParts.join('; ')})` : '';

  const isSingleCardinality =
    totalSorted.length === 1 && fnSorted.length <= 1 && crSorted.length <= 1;

  if (isSingleCardinality) {
    const total = totalSorted[0];
    const unit = total === 1 ? 'movimento totale' : 'movimenti totali';
    return `Impossibile comporre un EMOM esatto di ${params.durationMin} minuti con ${total} ${unit}${breakdownSuffix} e i parametri EMOM richiesti.`;
  }

  return `Impossibile comporre un EMOM esatto di ${params.durationMin} minuti per le cardinalità valutate: ${totalSorted.join(', ')} movimenti totali${breakdownSuffix} con i parametri EMOM richiesti.`;
}

function tryExecuteSinglePipelineSpec(params: {
  sourceVariants: readonly ExerciseVariant[];
  options: GeneratorOptions;
  normalizedRequest: NormalizedMetconGenerationRequest;
  bridgedContext: MetconEngineContext;
  profile: ConditioningProfileRuleSet | null;
  format: MetconSupportedGeneratorFormat;
  durationMin: number;
  targetCounts: readonly number[];
  allowConditional: boolean;
  countReducedByFallback: boolean;
  reducedFromCount?: number;
  activeFallbackLevel: MetconFallbackLevelId;
  seedResolution: { seed: string; isAutoGenerated: boolean };
  catalogFingerprint: string;
  validationBudget: ValidationBudgetState;
  validationCache: MetconValidationCache;
}): FormatAttemptResult {
  const {
    sourceVariants,
    options,
    normalizedRequest,
    bridgedContext,
    profile,
    format,
    durationMin,
    targetCounts,
    allowConditional,
    countReducedByFallback,
    reducedFromCount,
    activeFallbackLevel,
    seedResolution,
    catalogFingerprint,
    validationBudget,
    validationCache
  } = params;
  const seed = seedResolution.seed;

  if (validationBudget.exhausted) {
    return {
      ok: false,
      failureKind: 'insufficient_candidates',
      error: `Budget massimo di validazione (${validationBudget.maxAttempts} tentativi) esaurito senza composizioni valide.`,
      hardFilterReport: filterMetconCandidatesWithDiagnostics(sourceVariants, {
        inventory: options.inventory,
        contextAnalysis: options.contextAnalysis,
        format,
        allowConditional,
        bodyweightOnly: options.bodyweightOnly,
        userLevel: normalizedRequest.userLevel,
        excludeHighImpactPostFatigue: options.excludeHighImpactPostFatigue,
        excludedRedundancyGroups: normalizedRequest.excludedRedundancyGroups
      }).report
    };
  }

  const effectiveRequest: NormalizedMetconGenerationRequest =
    allowConditional === normalizedRequest.allowConditional &&
    format === normalizedRequest.preferredFormat
      ? normalizedRequest
      : {
          ...normalizedRequest,
          allowConditional,
          preferredFormat: format
        };

  const constraints: MetconConstraintSet = buildMetconConstraints({
    request: effectiveRequest,
    context: bridgedContext,
    profile
  });

  const hardFilterContext: MetconHardFilterContext = {
    inventory: options.inventory,
    contextAnalysis: options.contextAnalysis,
    format,
    allowConditional,
    bodyweightOnly: options.bodyweightOnly,
    userLevel: effectiveRequest.userLevel,
    excludeHighImpactPostFatigue:
      Boolean(options.excludeHighImpactPostFatigue) ||
      constraints.excludeHighImpactPostFatigue,
    excludedRedundancyGroups: effectiveRequest.excludedRedundancyGroups
  };

  const hardFilterRes = filterMetconCandidatesWithDiagnostics(
    sourceVariants,
    hardFilterContext
  );

  const pools = adaptMetconCandidatePools(hardFilterRes.admittedVariants, {
    bodyweightOnly: options.bodyweightOnly,
    format,
    allowConditional,
    intensity: effectiveRequest.intensity ?? undefined
  });

  const rawCardioPolicy = resolveCardioPolicy(constraints, {
    cardioPolicy: options.cardioPolicy
  });
  const explicitCardioCount = normalizedRequest.cardioCount;
  const baseCardioPolicy: MetconCardioPolicy =
    explicitCardioCount === 0
      ? 'prohibited'
      : explicitCardioCount !== null && explicitCardioCount > 0
        ? 'required'
        : rawCardioPolicy;

  if (explicitCardioCount !== null && explicitCardioCount > 0) {
    if (pools.cardioCandidates.length < explicitCardioCount) {
      return {
        ok: false,
        failureKind: 'missing_cardio',
        hardFilterReport: hardFilterRes.report
      };
    }
  } else if (baseCardioPolicy === 'required' && pools.cardioCandidates.length === 0) {
    return {
      ok: false,
      failureKind: 'missing_cardio',
      hardFilterReport: hardFilterRes.report
    };
  }

  const sortedTargetFnCounts = Array.from(
    new Set(targetCounts.filter(f => Number.isInteger(f) && f >= 2 && f <= METCON_MAX_TOTAL_MOVEMENTS))
  ).sort((a, b) => a - b);

  if (
    sortedTargetFnCounts.length === 0 ||
    pools.functionalCandidates.length < sortedTargetFnCounts[0]
  ) {
    return {
      ok: false,
      failureKind: 'insufficient_candidates',
      hardFilterReport: hardFilterRes.report
    };
  }

  const activeProfileId = profile?.id ?? effectiveRequest.profileId ?? null;
  const fnPrefilterMemo = new Map<string, PrefilteredPoolResult>();
  const crPrefilterMemo = new Map<string, PrefilteredPoolResult>();
  const emptyCardioBuild: PrefilteredPoolResult = {
    buildable: [],
    movementById: new Map()
  };

  const getCachedFnBuild = (
    plan: EmomExactPlan | undefined,
    movementsCount: number
  ): PrefilteredPoolResult => {
    const key = plan ? `${plan.emomMode}:${plan.intervalSec}:${movementsCount}` : 'continuous';
    let cached = fnPrefilterMemo.get(key);
    if (!cached) {
      const scalingCtx: PrescriptionScalingContext = {
        ...(plan
          ? {
              emomMode: plan.emomMode,
              emomIntervalSec: plan.intervalSec,
              movementsCount
            }
          : {}),
        intensity: effectiveRequest.intensity
      };
      cached = prefilterBuildableCandidates({
        candidates: pools.functionalCandidates,
        durationMin,
        format,
        preferCalories: false,
        sourceVariants,
        scalingContext: scalingCtx,
        profileId: activeProfileId
      });
      fnPrefilterMemo.set(key, cached);
    }
    return cached;
  };

  const getCachedCrBuild = (
    plan: EmomExactPlan | undefined,
    movementsCount: number
  ): PrefilteredPoolResult => {
    const key = plan ? `${plan.emomMode}:${plan.intervalSec}:${movementsCount}` : 'continuous';
    let cached = crPrefilterMemo.get(key);
    if (!cached) {
      const scalingCtx: PrescriptionScalingContext = {
        ...(plan
          ? {
              emomMode: plan.emomMode,
              emomIntervalSec: plan.intervalSec,
              movementsCount
            }
          : {}),
        intensity: effectiveRequest.intensity
      };
      cached = prefilterBuildableCandidates({
        candidates: pools.cardioCandidates,
        durationMin,
        format,
        preferCalories: true,
        sourceVariants,
        scalingContext: scalingCtx,
        profileId: activeProfileId
      });
      crPrefilterMemo.set(key, cached);
    }
    return cached;
  };

  const feasiblePartitions: LegacyFeasiblePartitionPlan[] = [];
  let anyCandidatePartitionEvaluated = false;
  let anyExactEmomPlanFound = format !== 'emom';
  let cardioPrefilterBlockedRequired = false;
  const evaluatedFunctionalCounts = new Set<number>();
  const evaluatedCardioCounts = new Set<number>();
  const evaluatedTotalCounts = new Set<number>();

  for (const f of sortedTargetFnCounts) {
    const maxCForF = Math.min(METCON_MAX_TOTAL_MOVEMENTS - f, pools.cardioCandidates.length);
    let cValues: number[] = [];
    if (explicitCardioCount !== null) {
      if (f + explicitCardioCount <= METCON_MAX_TOTAL_MOVEMENTS) {
        cValues = [explicitCardioCount];
      }
    } else {
      const cMin = baseCardioPolicy === 'required' ? 1 : 0;
      const cMax = baseCardioPolicy === 'prohibited' ? 0 : maxCForF;
      for (let c = cMin; c <= cMax; c++) {
        cValues.push(c);
      }
    }

    for (const c of cValues) {
      anyCandidatePartitionEvaluated = true;
      const totalMovements = f + c;
      if (format === 'emom') {
        evaluatedFunctionalCounts.add(f);
        evaluatedCardioCounts.add(c);
        evaluatedTotalCounts.add(totalMovements);
      }
      const exactPlans: ReadonlyArray<EmomExactPlan | undefined> =
        format === 'emom'
          ? resolveExactEmomPlansForDuration({
              requestedDurationMin: durationMin,
              movementsCount: totalMovements,
              preferredMode: options.emomMode,
              preferredIntervalSec: options.emomIntervalSec
            })
          : [undefined];

      if (exactPlans.length === 0) {
        continue;
      }
      anyExactEmomPlanFound = true;

      for (const plan of exactPlans) {
        const crBuild = c > 0 ? getCachedCrBuild(plan, totalMovements) : emptyCardioBuild;
        if (crBuild.buildable.length < c) {
          if (c > 0 && (explicitCardioCount !== null || baseCardioPolicy === 'required')) {
            cardioPrefilterBlockedRequired = true;
          }
          continue;
        }
        const fnBuild = getCachedFnBuild(plan, totalMovements);
        if (fnBuild.buildable.length < f) {
          continue;
        }
        feasiblePartitions.push({ f, c, emomPlan: plan, fnBuild, crBuild });
        break;
      }
    }
  }

  if (feasiblePartitions.length === 0) {
    if (format === 'emom' && anyCandidatePartitionEvaluated && !anyExactEmomPlanFound) {
      return {
        ok: false,
        failureKind: 'invalid_options',
        error: formatEmomInfeasibilityError({
          durationMin,
          evaluatedFunctionalCounts,
          evaluatedCardioCounts,
          evaluatedTotalCounts
        }),
        hardFilterReport: hardFilterRes.report
      };
    }

    if (
      cardioPrefilterBlockedRequired &&
      (baseCardioPolicy === 'required' || (explicitCardioCount !== null && explicitCardioCount > 0))
    ) {
      return {
        ok: false,
        failureKind: 'missing_cardio',
        hardFilterReport: hardFilterRes.report
      };
    }

    return {
      ok: false,
      failureKind: 'insufficient_candidates',
      hardFilterReport: hardFilterRes.report
    };
  }

  const hasZeroCardioPart = feasiblePartitions.some(p => p.c === 0);
  const hasPositiveCardioPart = feasiblePartitions.some(p => p.c > 0);
  const effectiveSpaceCardioPolicy: MetconCardioPolicy = !hasPositiveCardioPart
    ? 'prohibited'
    : !hasZeroCardioPart
      ? 'required'
      : baseCardioPolicy;

  const fnDescriptor =
    sortedTargetFnCounts.length === 1
      ? String(sortedTargetFnCounts[0])
      : `${sortedTargetFnCounts[0]}to${sortedTargetFnCounts[sortedTargetFnCounts.length - 1]}`;
  const crDescriptor = explicitCardioCount !== null ? `c${explicitCardioCount}` : 'cad';
  const spaceSeed = `${seed}::${format}::${fnDescriptor}::${crDescriptor}::${allowConditional ? 'cond' : 'elig'}`;

  // DA-03 Stage 7: Bounded incremental space generation partitioned across feasible (f, c) within global 2400 tuple budget
  const partitionByKey = new Map<string, LegacyFeasiblePartitionPlan>();
  const partitionDiagList: MetconSpaceGenerationDiagnostics[] = [];
  const buildableTuples: CandidateTuple[] = [];
  let remainingTupleBudget = RUNTIME_MAX_TUPLES;

  for (let pIdx = 0; pIdx < feasiblePartitions.length; pIdx++) {
    const part = feasiblePartitions[pIdx];
    const partKey = `${part.f}:${part.c}`;
    partitionByKey.set(partKey, part);

    if (remainingTupleBudget <= 0) {
      break;
    }

    const remainingPartitions = feasiblePartitions.length - pIdx;
    const perPartMaxTuples = Math.min(
      remainingTupleBudget,
      Math.max(1, Math.floor(remainingTupleBudget / remainingPartitions))
    );

    const partSpaceResult = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: part.fnBuild.buildable,
      cardioCandidates: part.crBuild.buildable,
      targetFunctionalCount: part.f,
      targetCardioCount: part.c,
      constraints,
      options: {
        cardioPolicy: part.c === 0 ? 'prohibited' : 'required',
        maxFunctionalPoolSize: RUNTIME_MAX_FUNCTIONAL_POOL_SIZE,
        maxCardioPoolSize: RUNTIME_MAX_CARDIO_POOL_SIZE,
        maxTuples: perPartMaxTuples,
        seed: `${spaceSeed}::p_${part.f}_${part.c}`,
        freezeTuples: false
      }
    });

    partitionDiagList.push(partSpaceResult.diagnostics);
    remainingTupleBudget = Math.max(0, remainingTupleBudget - partSpaceResult.tuples.length);

    for (const tuple of partSpaceResult.tuples) {
      if (
        tuple.cardios.every(cr => part.crBuild.movementById.has(cr.variantId)) &&
        tuple.functionals.every(fn => part.fnBuild.movementById.has(fn.variantId))
      ) {
        buildableTuples.push(tuple);
      }
    }
  }

  const aggregatedSpaceDiagnostics = mergeSpaceDiagnostics(partitionDiagList);

  if (buildableTuples.length === 0) {
    return {
      ok: false,
      failureKind:
        baseCardioPolicy === 'required' && !hasPositiveCardioPart
          ? 'missing_cardio'
          : 'insufficient_candidates',
      error: aggregatedSpaceDiagnostics.explorationBudgetExhausted
        ? `Budget massimo di esplorazione (${aggregatedSpaceDiagnostics.maxExplorationBudget}) esaurito senza tuple valide emesse.`
        : undefined,
      hardFilterReport: hardFilterRes.report,
      spaceDiagnostics: aggregatedSpaceDiagnostics
    };
  }

  // DA-03 Stages 8 & 9: Assemble prescriptions & HARD-VALIDATE BEFORE RANKING
  // strictly within the bounded validation budget (never validates unlimited tuples).
  const remainingBudget = Math.max(
    0,
    validationBudget.maxAttempts - validationBudget.used
  );
  const validationWindow = buildValidationWindow({
    tuples: buildableTuples,
    maxCount: remainingBudget,
    cardioPolicy: effectiveSpaceCardioPolicy,
    seed: spaceSeed,
    sliceToMaxCount: false
  });

  // DA-03 Stages 8-9: Assemble and structurally validate bounded window BEFORE any scoring
  const validatedCandidates: Array<{
    tuple: CandidateTuple;
    metcon: GeneratedMetcon;
  }> = [];
  const seenValidatedTupleKeys = new Set<string>();
  let lastValidationError: string | undefined;

  for (const tuple of validationWindow) {
    if (validationBudget.used >= validationBudget.maxAttempts) {
      break;
    }

    const partKey = `${tuple.functionals.length}:${tuple.cardios.length}`;
    const part = partitionByKey.get(partKey);
    if (!part) {
      continue;
    }

    const cardioMovements = tuple.cardios.map(
      c => part.crBuild.movementById.get(c.variantId)!
    );
    const functionalMovements = tuple.functionals.map(
      f => part.fnBuild.movementById.get(f.variantId)!
    );

    const assembled = assembleAndValidateCandidate({
      attempt: {
        cardioMovements,
        functionalMovements,
        emomPlan: format === 'emom' ? part.emomPlan : undefined,
        hardFilterReport: hardFilterRes.report,
        effectiveCardioPolicy: baseCardioPolicy,
        spaceDiagnostics: aggregatedSpaceDiagnostics,
        usedFunctionalCount: part.f as MetconMovementCountValue,
        usedCardioCount: part.c as MetconMovementCountValue,
        usedConditional: allowConditional,
        countReducedByFallback,
        reducedFromCount,
        excludeHighImpactPostFatigue: Boolean(
          hardFilterContext.excludeHighImpactPostFatigue
        )
      },
      type: format,
      requestedDurationMin: durationMin,
      options,
      normalizedRequest,
      seedResolution,
      catalogFingerprint,
      sourceVariants,
      validationBudget,
      validationCache
    });

    if (!assembled.ok) {
      if (assembled.consumedValidationAttempt) {
        validationBudget.rejected++;
        validationBudget.rejectedByFormat[format] =
          (validationBudget.rejectedByFormat[format] ?? 0) + 1;
      }
      lastValidationError = assembled.errors[0];
      continue;
    }

    const tupleKey = getCanonicalTupleKey(tuple);
    if (!seenValidatedTupleKeys.has(tupleKey)) {
      seenValidatedTupleKeys.add(tupleKey);
      validatedCandidates.push({
        tuple,
        metcon: assembled.metcon
      });
    }
  }

  // DA-03 Stage 10: Score strictly validated compositions ONLY (after validation phase finishes)
  const validatedEntries: Array<{
    tuple: CandidateTuple;
    scored: ScoredCompositionResult;
    metcon: GeneratedMetcon;
  }> = validatedCandidates.map(({ tuple, metcon }) => ({
    tuple,
    scored: metconScorer.scoreComposition({
      tuple,
      profile,
      context: bridgedContext,
      intensity: effectiveRequest.intensity,
      freezeResult: false
    }),
    metcon
  }));

  if (validatedEntries.length === 0) {
    const budgetHit = validationBudget.used >= validationBudget.maxAttempts;
    if (budgetHit) {
      validationBudget.exhausted = true;
    }

    const errorDetail = budgetHit
      ? `Budget massimo di validazione (${validationBudget.maxAttempts} tentativi) esaurito dopo ${validationBudget.rejected} composizioni scartate.${lastValidationError ? ` Ultimo errore: ${lastValidationError}` : ''}`
      : lastValidationError
        ? `Tutte le composizioni candidate risultano non valide alla verifica finale (${validationBudget.rejected} scartate). Ultimo errore: ${lastValidationError}`
        : undefined;

    const failedSelectionDiag: MetconRuntimeSelectionDiagnostics = {
      evaluatedCount: 0,
      validCount: 0,
      paretoFrontierCount: 0,
      candidatePoolCount: 0,
      allDimensionsNonEvaluable: false,
      effectiveCardioPolicy: effectiveSpaceCardioPolicy,
      hadPriorContextCardio:
        constraints.softPreferences?.some(
          p => p.kind === 'context_cardio_presence_to_consider'
        ) ?? false,
      selectedHasCardio: false,
      selectedVariantIds: [],
      selectionReasons: errorDetail
        ? [errorDetail]
        : ['Nessuna composizione ha superato la validazione finale.'],
      ...getGlobalBudgetDiagnosticsFields(validationBudget, validationCache),
      spaceDiagnostics: aggregatedSpaceDiagnostics
    };

    return {
      ok: false,
      failureKind: 'insufficient_candidates',
      error: errorDetail,
      hardFilterReport: hardFilterRes.report,
      spaceDiagnostics: aggregatedSpaceDiagnostics,
      selectionDiagnostics: failedSelectionDiag
    };
  }

  // DA-03 Stage 10: Deterministic multidimensional ranking strictly over HARD-VALIDATED compositions
  const scoredEntries: ScoredCandidateEntry[] = validatedEntries.map(e => ({
    tuple: e.tuple,
    scored: e.scored,
    selectionMetadata: {
      fallbackLevel: activeFallbackLevel,
      temporalEvaluability: e.metcon.temporalFeasibility?.status ?? 'not_evaluable'
    }
  }));
  const validatedByKey = new Map<string, GeneratedMetcon>();
  for (const e of validatedEntries) {
    validatedByKey.set(getCanonicalScoredCandidateKey(e), e.metcon);
  }

  const selection = selectScoredComposition({
    candidates: scoredEntries,
    constraints,
    profile,
    cardioPolicy: effectiveSpaceCardioPolicy,
    intensity: effectiveRequest.intensity,
    requestedFunctionalCount: normalizedRequest.functionalCount,
    requestedCardioCount: normalizedRequest.cardioCount,
    seed: spaceSeed
  });

  if (!selection.selected) {
    return {
      ok: false,
      failureKind: 'insufficient_candidates',
      error: 'Nessuna composizione validata selezionabile dal ranking multidimensionale.',
      hardFilterReport: hardFilterRes.report,
      spaceDiagnostics: aggregatedSpaceDiagnostics,
      selectionDiagnostics: {
        ...selection.diagnostics,
        ...getGlobalBudgetDiagnosticsFields(validationBudget, validationCache),
        spaceDiagnostics: aggregatedSpaceDiagnostics
      }
    };
  }

  const winnerKey = getCanonicalScoredCandidateKey(selection.selected);
  const winningMetcon = validatedByKey.get(winnerKey)!;

  // DA-03 Stage 11 / DA-05: Attach structured explainability derived exclusively from real pipeline events.
  // Never mutates movements, timing, or prescriptions validated in Stage 9.
  const finalSelectionDiagnostics: MetconRuntimeSelectionDiagnostics = {
    ...selection.diagnostics,
    ...getGlobalBudgetDiagnosticsFields(validationBudget, validationCache),
    spaceDiagnostics: aggregatedSpaceDiagnostics
  };

  const reasons: string[] = [...selection.diagnostics.selectionReasons];
  const winnerCardioCount = winningMetcon.cardioMovements?.length ?? (winningMetcon.cardioMovement ? 1 : 0);
  if (winnerCardioCount === 0 && baseCardioPolicy !== 'prohibited') {
    reasons.push(
      'Nessun esercizio cardio incluso nella composizione selezionata: generato METCON puramente funzionale.'
    );
  }
  if (countReducedByFallback) {
    const fromCount = reducedFromCount ?? 3;
    const toCount = winningMetcon.functionalMovements.length;
    reasons.push(
      fromCount === 3 && toCount === 2
        ? 'Fallback D-06 Livello 1: ridotto il numero di movimenti funzionali da 3 a 2 mantenendo tutti i vincoli hard.'
        : `Fallback D-06 Livello 1: ridotto il numero di movimenti funzionali da ${fromCount} a ${toCount} mantenendo tutti i vincoli hard.`
    );
  }
  if (allowConditional && options.allowConditional !== true) {
    reasons.push(
      'Fallback D-06 Livello 2: ammessi candidati conditional compatibili con tutti i vincoli hard.'
    );
  }
  if (
    winningMetcon.type === 'emom' &&
    winningMetcon.emomMode === 'all_movements' &&
    winningMetcon.allMovements.length === 6 &&
    winningMetcon.temporalFeasibility?.protocolType === 'emom'
  ) {
    const windowSec = winningMetcon.temporalFeasibility.availableWorkWindowSecPerMovement;
    const roundedWindow = Math.round(windowSec * 10) / 10;
    const formattedWindow = Number.isInteger(roundedWindow)
      ? String(roundedWindow)
      : roundedWindow.toFixed(1).replace('.', ',');
    reasons.push(
      `Nota informativa EMOM (all_movements con 6 movimenti): finestra temporale disponibile per movimento pari a ${formattedWindow} s (dato aritmetico dell'intervallo; nessuna soglia di sicurezza né stima dei tempi di esecuzione per movimenti non in secondi).`
    );
  }

  const finalizedMetcon: GeneratedMetcon = {
    ...winningMetcon,
    selectionDiagnostics: finalSelectionDiagnostics,
    spaceDiagnostics: aggregatedSpaceDiagnostics,
    reasons
  };

  return {
    ok: true,
    metcon: finalizedMetcon,
    hardFilterReport: hardFilterRes.report,
    fallbackDiagnostics: {
      appliedLevel: 'none',
      attemptedLevels: [],
      skippedLevels: [],
      records: [],
      countReduced: countReducedByFallback,
      conditionalAdmittedByFallback: allowConditional && options.allowConditional !== true,
      hardConstraintsPreserved: true,
      exhaustedAllPermittedLevels: false
    }
  };
}

/**
 * Executes the strict 2-level sequential controlled degradation defined by ADR 002 D-06 (M.3.2.9.3.7):
 * - Level 0 (nominal): requested/nominal count, conditional disabled unless explicit, pure Pareto selection.
 * - Level 1 (`level_1_count_reduction`): reduces to 2 functionals ONLY if `options.functionalCount === undefined` and Level 0 started >= 3.
 * - Level 2 (`level_2_conditional_admission`): admit eligible `conditional` variants ONLY if `options.allowConditional === undefined`.
 *
 * Soft preferences are handled exclusively by the pure multidimensional Pareto selector across ALL levels
 * with all contract dimensions active (no Level 3 soft-penalty relaxation, no score floors, no hard relaxation).
 */
function runControlledFallbackForFormat(params: {
  sourceVariants: readonly ExerciseVariant[];
  options: GeneratorOptions;
  normalizedRequest: NormalizedMetconGenerationRequest;
  bridgedContext: MetconEngineContext;
  profile: ConditioningProfileRuleSet | null;
  format: MetconSupportedGeneratorFormat;
  durationMin: number;
  nominalCount: 2 | 3;
  seedResolution: { seed: string; isAutoGenerated: boolean };
  catalogFingerprint: string;
  validationBudget: ValidationBudgetState;
  validationCache: MetconValidationCache;
}): FormatAttemptResult {
  const {
    sourceVariants,
    options,
    normalizedRequest,
    bridgedContext,
    profile,
    format,
    durationMin,
    nominalCount,
    seedResolution,
    catalogFingerprint,
    validationBudget,
    validationCache
  } = params;

  const explicitF = normalizedRequest.functionalCount;
  const explicitC = normalizedRequest.cardioCount;
  const maxAllowedF =
    explicitC !== null
      ? Math.max(2, METCON_MAX_TOTAL_MOVEMENTS - explicitC)
      : METCON_MAX_TOTAL_MOVEMENTS;

  const l0Counts: number[] = [];
  if (explicitF !== null) {
    l0Counts.push(explicitF);
  } else {
    const startF = nominalCount === 3 && maxAllowedF >= 3 ? 3 : 2;
    for (let f = startF; f <= maxAllowedF; f++) {
      l0Counts.push(f);
    }
  }
  const initialMinF = l0Counts[0];

  const baseAllowConditional = options.allowConditional === true;
  const canEscalateToConditional = options.allowConditional === undefined;

  const attemptedLevels: MetconFallbackStepId[] = [];
  const skippedLevels: MetconFallbackStepId[] = [];
  const records: MetconFallbackLevelRecord[] = [];

  const finalizeFallbackDiagnostics = (paramsDiag: {
    appliedLevel: MetconFallbackLevelId;
    countReduced: boolean;
    conditionalAdmittedByFallback: boolean;
    exhaustedAllPermittedLevels: boolean;
  }): MetconFallbackDiagnostics => ({
    appliedLevel: paramsDiag.appliedLevel,
    attemptedLevels: Object.freeze([...attemptedLevels]),
    skippedLevels: Object.freeze([...skippedLevels]),
    records: Object.freeze([...records]),
    countReduced: paramsDiag.countReduced,
    conditionalAdmittedByFallback: paramsDiag.conditionalAdmittedByFallback,
    hardConstraintsPreserved: true,
    exhaustedAllPermittedLevels: paramsDiag.exhaustedAllPermittedLevels
  });

  // Level 0: Nominal attempt (no count reduction, no implicit conditional, pure Pareto selection)
  const nominalAttempt = tryExecuteSinglePipelineSpec({
    sourceVariants,
    options,
    normalizedRequest,
    bridgedContext,
    profile,
    format,
    durationMin,
    targetCounts: l0Counts,
    allowConditional: baseAllowConditional,
    countReducedByFallback: false,
    activeFallbackLevel: 'none',
    seedResolution,
    catalogFingerprint,
    validationBudget,
    validationCache
  });

  if (nominalAttempt.ok) {
    const diag = finalizeFallbackDiagnostics({
      appliedLevel: 'none',
      countReduced: false,
      conditionalAdmittedByFallback: false,
      exhaustedAllPermittedLevels: false
    });
    return {
      ...nominalAttempt,
      fallbackDiagnostics: diag,
      metcon: { ...nominalAttempt.metcon, fallbackDiagnostics: diag }
    };
  }

  let latestFailure: FormatAttemptFailure = nominalAttempt;

  // D-06 Level 1: Composition reduction (to 2) ONLY when options.functionalCount === undefined and L0 started >= 3
  if (validationBudget.exhausted) {
    skippedLevels.push('level_1_count_reduction');
    records.push({
      level: 'level_1_count_reduction',
      status: 'skipped',
      reason: 'validation_budget_exhausted'
    });
  } else if (latestFailure.failureKind === 'invalid_options') {
    skippedLevels.push('level_1_count_reduction');
    records.push({
      level: 'level_1_count_reduction',
      status: 'skipped',
      reason: 'invalid_options'
    });
  } else if (explicitF !== null) {
    skippedLevels.push('level_1_count_reduction');
    records.push({
      level: 'level_1_count_reduction',
      status: 'skipped',
      reason: 'explicit_functional_count'
    });
  } else if (initialMinF <= 2) {
    skippedLevels.push('level_1_count_reduction');
    records.push({
      level: 'level_1_count_reduction',
      status: 'skipped',
      reason: 'already_at_min_functional_count'
    });
  } else {
    attemptedLevels.push('level_1_count_reduction');
    const reducedCountAttempt = tryExecuteSinglePipelineSpec({
      sourceVariants,
      options,
      normalizedRequest,
      bridgedContext,
      profile,
      format,
      durationMin,
      targetCounts: [2],
      allowConditional: baseAllowConditional,
      countReducedByFallback: true,
      reducedFromCount: initialMinF,
      activeFallbackLevel: 'level_1_count_reduction',
      seedResolution,
      catalogFingerprint,
      validationBudget,
      validationCache
    });

    if (reducedCountAttempt.ok) {
      records.push({
        level: 'level_1_count_reduction',
        status: 'applied',
        reason: `Riduzione composizione funzionale da ${initialMinF} a 2 movimenti.`
      });
      const diag = finalizeFallbackDiagnostics({
        appliedLevel: 'level_1_count_reduction',
        countReduced: true,
        conditionalAdmittedByFallback: false,
        exhaustedAllPermittedLevels: false
      });
      return {
        ...reducedCountAttempt,
        fallbackDiagnostics: diag,
        metcon: { ...reducedCountAttempt.metcon, fallbackDiagnostics: diag }
      };
    }

    records.push({
      level: 'level_1_count_reduction',
      status: 'attempted_failed',
      reason: reducedCountAttempt.error || reducedCountAttempt.failureKind
    });
    latestFailure = reducedCountAttempt;
  }

  // D-06 Level 2: Conditional admission ONLY when options.allowConditional === undefined
  if (validationBudget.exhausted) {
    skippedLevels.push('level_2_conditional_admission');
    records.push({
      level: 'level_2_conditional_admission',
      status: 'skipped',
      reason: 'validation_budget_exhausted'
    });
  } else if (latestFailure.failureKind === 'invalid_options') {
    skippedLevels.push('level_2_conditional_admission');
    records.push({
      level: 'level_2_conditional_admission',
      status: 'skipped',
      reason: 'invalid_options'
    });
  } else if (!canEscalateToConditional) {
    skippedLevels.push('level_2_conditional_admission');
    records.push({
      level: 'level_2_conditional_admission',
      status: 'skipped',
      reason:
        options.allowConditional === false
          ? 'explicit_allow_conditional_false'
          : 'explicit_allow_conditional_true'
    });
  } else {
    attemptedLevels.push('level_2_conditional_admission');
    const condGroups: ReadonlyArray<{ counts: number[]; reduced: boolean }> =
      explicitF !== null
        ? [{ counts: [explicitF], reduced: false }]
        : initialMinF >= 3
          ? [
              { counts: l0Counts, reduced: false },
              { counts: [2], reduced: true }
            ]
          : [{ counts: l0Counts, reduced: false }];

    let condSucceeded = false;
    for (const grp of condGroups) {
      if (validationBudget.exhausted) break;
      const condAttempt = tryExecuteSinglePipelineSpec({
        sourceVariants,
        options,
        normalizedRequest,
        bridgedContext,
        profile,
        format,
        durationMin,
        targetCounts: grp.counts,
        allowConditional: true,
        countReducedByFallback: grp.reduced,
        reducedFromCount: grp.reduced ? initialMinF : undefined,
        activeFallbackLevel: 'level_2_conditional_admission',
        seedResolution,
        catalogFingerprint,
        validationBudget,
        validationCache
      });

      if (condAttempt.ok) {
        const chosenFnLen = condAttempt.metcon.functionalMovements.length;
        records.push({
          level: 'level_2_conditional_admission',
          status: 'applied',
          reason: `Ammissione varianti conditional eleggibili con ${chosenFnLen} movimenti funzionali.`
        });
        const diag = finalizeFallbackDiagnostics({
          appliedLevel: 'level_2_conditional_admission',
          countReduced: grp.reduced,
          conditionalAdmittedByFallback: true,
          exhaustedAllPermittedLevels: false
        });
        condSucceeded = true;
        return {
          ...condAttempt,
          fallbackDiagnostics: diag,
          metcon: { ...condAttempt.metcon, fallbackDiagnostics: diag }
        };
      }
      latestFailure = condAttempt;
    }

    if (!condSucceeded) {
      records.push({
        level: 'level_2_conditional_admission',
        status: 'attempted_failed',
        reason: latestFailure.error || latestFailure.failureKind
      });
    }
  }

  const exhaustedDiag = finalizeFallbackDiagnostics({
    appliedLevel: 'none',
    countReduced: false,
    conditionalAdmittedByFallback: false,
    exhaustedAllPermittedLevels:
      !validationBudget.exhausted && latestFailure.failureKind !== 'invalid_options'
  });

  return {
    ...latestFailure,
    fallbackDiagnostics: exhaustedDiag
  };
}

function assembleAndValidateCandidate(params: {
  attempt: CandidateAssemblyInput;
  type: MetconSupportedGeneratorFormat;
  requestedDurationMin: number;
  options: GeneratorOptions;
  normalizedRequest: NormalizedMetconGenerationRequest;
  seedResolution: { seed: string; isAutoGenerated: boolean };
  catalogFingerprint: string;
  sourceVariants: readonly ExerciseVariant[];
  validationBudget: ValidationBudgetState;
  validationCache: MetconValidationCache;
}):
  | { ok: true; metcon: GeneratedMetcon; consumedValidationAttempt: boolean; cacheHit: boolean }
  | {
      ok: false;
      errors: string[];
      hardFilterReport: MetconHardFilterReport;
      consumedValidationAttempt: boolean;
      cacheHit: boolean;
    } {
  const {
    attempt,
    type,
    requestedDurationMin,
    options,
    normalizedRequest,
    seedResolution,
    catalogFingerprint,
    sourceVariants,
    validationBudget,
    validationCache
  } = params;

  const {
    cardioMovements,
    functionalMovements,
    emomPlan,
    hardFilterReport,
    effectiveCardioPolicy,
    spaceDiagnostics,
    usedConditional,
    countReducedByFallback,
    reducedFromCount,
    excludeHighImpactPostFatigue
  } = attempt;

  const cardioMovement = deriveLegacySingleCardio(cardioMovements);
  // DA-5: canonical ordering [ ...cardioMovements, ...functionalMovements ]
  const allMovements = [...cardioMovements, ...functionalMovements];

  let title = '';
  let effectiveDurationMin = requestedDurationMin;
  let targetRounds: number | undefined;
  let emomIntervalSec: number | undefined;
  let emomMode: MetconEmomMode | undefined;
  let emomTotalIntervals: number | undefined;
  let timeCapSec = requestedDurationMin * 60;

  if (type === 'amrap') {
    title = `AMRAP ${effectiveDurationMin}'`;
  } else if (type === 'for_time') {
    const baseRounds = 4;
    const rounds =
      normalizedRequest.intensity === 'controlled'
        ? 3
        : normalizedRequest.intensity === 'peak'
          ? 5
          : baseRounds;
    targetRounds = rounds;
    title = `${rounds} Giri a Tempo (Cap ${effectiveDurationMin}')`;
  } else {
    if (!emomPlan) {
      return {
        ok: false,
        errors: ['Piano temporale EMOM mancante in fase di assemblaggio.'],
        hardFilterReport,
        consumedValidationAttempt: false,
        cacheHit: false
      };
    }

    const emomTimingCheck = tryComputeEmomTiming({
      movementsCount: allMovements.length,
      targetRounds: emomPlan.targetRounds,
      emomIntervalSec: emomPlan.intervalSec,
      emomMode: emomPlan.emomMode
    });
    if (!emomTimingCheck.ok) {
      return {
        ok: false,
        errors: [emomTimingCheck.error],
        hardFilterReport,
        consumedValidationAttempt: false,
        cacheHit: false
      };
    }

    emomMode = emomTimingCheck.value.effectiveMode;
    targetRounds = emomTimingCheck.value.targetRounds;
    emomIntervalSec = emomTimingCheck.value.intervalSec;
    emomTotalIntervals = emomTimingCheck.value.totalIntervals;
    timeCapSec = emomTimingCheck.value.totalDurationSec;
    effectiveDurationMin = emomTimingCheck.value.totalDurationMin;

    const durationDisplay = Number.isInteger(effectiveDurationMin)
      ? `${effectiveDurationMin}'`
      : formatEmomDurationLabel(timeCapSec);

    if (emomMode === 'all_movements') {
      title = `EMOM ${durationDisplay} (All Movements)`;
    } else {
      title = `EMOM ${durationDisplay} (${allMovements.length} Stazioni)`;
    }
  }

  if (options.bodyweightOnly) {
    title += ' · Corpo libero';
  }

  const formatIntensityPacingCue = (intensity: MetconIntensityLevel | null): string => {
    if (intensity === 'controlled') {
      return 'Ritmo controllato e sostenibile: privilegia tecnica pulita, respirazione regolare e transizioni ordinate senza andare fuori giri.';
    }
    if (intensity === 'challenging') {
      return 'Ritmo impegnativo e costante: mantieni continuità tra le serie evitando partenze troppo aggressive nei primi minuti.';
    }
    if (intensity === 'peak') {
      return 'Ritmo di picco ad alta densità: transizioni rapide e pause brevi mantenendo sempre il controllo esecutivo.';
    }
    return 'Gestisci il ritmo in modo progressivo e coerente con la durata prevista, curando la qualità tecnica di ogni movimento.';
  };

  const pacingCue = formatIntensityPacingCue(normalizedRequest.intensity);

  let instructions = '';
  if (type === 'amrap') {
    if (cardioMovements.length === 1) {
      instructions = `Esegui il massimo numero di giri completi in ${effectiveDurationMin} minuti. Gestisci la stazione cardio (${cardioMovements[0].repsOrDist}) senza compromettere la continuità sui movimenti funzionali. ${pacingCue}`;
    } else if (cardioMovements.length >= 2) {
      instructions = `Esegui il massimo numero di giri completi in ${effectiveDurationMin} minuti combinando ${cardioMovements.length} stazioni cardio e ${functionalMovements.length} movimenti funzionali. ${pacingCue}`;
    } else {
      instructions = `Esegui il massimo numero di giri completi in ${effectiveDurationMin} minuti sui ${functionalMovements.length} movimenti funzionali. ${pacingCue}`;
    }
  } else if (type === 'for_time') {
    const roundsForText = targetRounds || 4;
    const capPerRoundExactSec = Math.round(timeCapSec / roundsForText);
    const capPerRoundLabel = formatEmomDurationLabel(capPerRoundExactSec);
    instructions = `Completa i ${roundsForText} giri nel minor tempo possibile entro il time cap massimo di ${effectiveDurationMin} minuti (riferimento puramente aritmetico del cap: ~${capPerRoundLabel} a giro, nessuna stima del tempo reale di completamento). ${pacingCue}`;
  } else if (emomMode === 'all_movements') {
    if (cardioMovements.length === 1) {
      instructions = `EMOM All Movements (${effectiveDurationMin}' effettivi, ${emomTotalIntervals} intervalli da ${emomIntervalSec}s): in ogni intervallo esegui ${cardioMovements[0].repsOrDist} e tutti i ${functionalMovements.length} movimenti funzionali per ${effectiveDurationMin} minuti totali. ${pacingCue}`;
    } else if (cardioMovements.length >= 2) {
      instructions = `EMOM All Movements (${effectiveDurationMin}' effettivi, ${emomTotalIntervals} intervalli da ${emomIntervalSec}s): in ogni intervallo esegui tutte le ${cardioMovements.length} stazioni cardio e i ${functionalMovements.length} movimenti funzionali per ${effectiveDurationMin} minuti totali. ${pacingCue}`;
    } else {
      instructions = `EMOM All Movements (${effectiveDurationMin}' effettivi, ${emomTotalIntervals} intervalli da ${emomIntervalSec}s): in ogni intervallo esegui tutti i ${allMovements.length} movimenti funzionali per ${effectiveDurationMin} minuti totali. ${pacingCue}`;
    }
  } else {
    if (cardioMovements.length === 1) {
      instructions = `EMOM Alternating Station (${effectiveDurationMin}' effettivi, ${emomTotalIntervals} intervalli da ${emomIntervalSec}s · ${targetRounds} rotazioni): intervallo 1 cardio (${cardioMovements[0].repsOrDist}), intervalli successivi un esercizio funzionale a rotazione ciclica per ${effectiveDurationMin} minuti totali. ${pacingCue}`;
    } else if (cardioMovements.length >= 2) {
      instructions = `EMOM Alternating Station (${effectiveDurationMin}' effettivi, ${emomTotalIntervals} intervalli da ${emomIntervalSec}s · ${targetRounds} rotazioni): alterna le ${cardioMovements.length} stazioni cardio e i ${functionalMovements.length} movimenti funzionali (una stazione per intervallo) per ${effectiveDurationMin} minuti totali. ${pacingCue}`;
    } else {
      instructions = `EMOM Alternating Station (${effectiveDurationMin}' effettivi, ${emomTotalIntervals} intervalli da ${emomIntervalSec}s · ${targetRounds} rotazioni): esegui un movimento funzionale per stazione a rotazione ciclica per ${effectiveDurationMin} minuti totali. ${pacingCue}`;
    }
  }

  const reasons: string[] = [];
  if (cardioMovements.length === 0 && effectiveCardioPolicy !== 'prohibited') {
    reasons.push(
      'Nessun esercizio cardio incluso nella composizione selezionata: generato METCON puramente funzionale.'
    );
  }
  if (countReducedByFallback) {
    const fromCount = reducedFromCount ?? 3;
    const toCount = functionalMovements.length;
    reasons.push(
      fromCount === 3 && toCount === 2
        ? 'Fallback D-06 Livello 1: ridotto il numero di movimenti funzionali da 3 a 2 mantenendo tutti i vincoli hard.'
        : `Fallback D-06 Livello 1: ridotto il numero di movimenti funzionali da ${fromCount} a ${toCount} mantenendo tutti i vincoli hard.`
    );
  }
  if (usedConditional && options.allowConditional !== true) {
    reasons.push(
      'Fallback D-06 Livello 2: ammessi candidati conditional compatibili con tutti i vincoli hard.'
    );
  }

  const generationMetadata: MetconGenerationMetadata = {
    engine: METCON_GENERATOR_ENGINE_ID,
    rulesVersion: METCON_GENERATOR_RULES_VERSION,
    seed: seedResolution.seed,
    seedOrigin: seedResolution.isAutoGenerated ? 'auto' : 'explicit',
    catalogFingerprint
  };

  const temporalFeasibility: MetconTemporalFeasibilityReport =
    type === 'emom'
      ? evaluateEmomTemporalFeasibility({
          movements: allMovements,
          targetRounds: targetRounds!,
          emomIntervalSec,
          emomMode
        })
      : evaluateContinuousTemporalFeasibility({
          type,
          durationMin: effectiveDurationMin,
          timeCapSec,
          ...(type === 'for_time' ? { targetRounds } : {}),
          movements: allMovements
        });

  const candidate: GeneratedMetcon = {
    id: createMetconEntityId(),
    title,
    type,
    durationMin: effectiveDurationMin,
    timeCapSec,
    targetRounds,
    emomIntervalSec,
    emomMode,
    emomTotalIntervals,
    cardioMovements,
    cardioMovement,
    functionalMovements,
    allMovements,
    instructions,
    status: 'complete',
    seed: seedResolution.seed,
    isSeedAutoGenerated: seedResolution.isAutoGenerated,
    catalogFingerprint,
    generationMetadata,
    profileId: normalizedRequest.profileId,
    profileSource: normalizedRequest.profileSource,
    intensity: normalizedRequest.intensity,
    temporalFeasibility,
    spaceDiagnostics,
    hardFilterReport,
    reasons
  };

  const validationContext: MetconValidationContext = {
    requestedDurationMin,
    expectedFormat:
      options.preferredType && options.preferredType !== 'random'
        ? options.preferredType
        : undefined,
    expectedEmomMode: options.emomMode,
    expectedEmomIntervalSec: options.emomIntervalSec,
    cardioPolicy: effectiveCardioPolicy,
    ...(normalizedRequest.functionalCount !== null
      ? { expectedFunctionalCount: normalizedRequest.functionalCount }
      : {}),
    ...(normalizedRequest.cardioCount !== null
      ? { expectedCardioCount: normalizedRequest.cardioCount }
      : {}),
    requireCanonicalCardioMovements: true,
    hardFilterContext: {
      inventory: options.inventory,
      contextAnalysis: options.contextAnalysis,
      format: type,
      allowConditional: options.allowConditional === true || usedConditional,
      bodyweightOnly: options.bodyweightOnly,
      userLevel: normalizedRequest.userLevel,
      excludeHighImpactPostFatigue,
      excludedRedundancyGroups: normalizedRequest.excludedRedundancyGroups
    },
    sourceVariants
  };

  const budgeted = validateCandidateWithGlobalBudget({
    candidate,
    validationContext,
    format: type,
    validationBudget,
    validationCache
  });

  if (!budgeted.ok) {
    return {
      ok: false,
      errors: budgeted.errors,
      hardFilterReport,
      consumedValidationAttempt: budgeted.consumedValidationAttempt,
      cacheHit: budgeted.cacheHit
    };
  }

  return {
    ok: true,
    metcon: candidate,
    consumedValidationAttempt: budgeted.consumedValidationAttempt,
    cacheHit: budgeted.cacheHit
  };
}

interface IntervalAttemptSuccess {
  ok: true;
  metcon: IntervalGeneratedMetcon;
  hardFilterReport: MetconHardFilterReport;
  fallbackDiagnostics: MetconFallbackDiagnostics;
}

type IntervalAttemptResult = IntervalAttemptSuccess | FormatAttemptFailure;

const INTERVAL_INVALID_OPTIONS_COMPOSER_CODES: ReadonlySet<
  IntervalComposerFailure['code']
> = new Set([
  'invalid_composer_input',
  'missing_rounds_or_duration',
  'unsupported_temporal_target',
  'profile_format_incompatibility'
]);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function buildEffectiveIntervalOptions(
  options: GeneratorOptions
):
  | { ok: true; value: MetconIntervalOptions }
  | { ok: false; error: string } {
  const raw = options.intervalOptions;
  if (raw !== undefined) {
    if (!isPlainRecord(raw)) {
      return {
        ok: false,
        error: 'options.intervalOptions deve essere un oggetto quando specificato.'
      };
    }
    if ('targetDurationSec' in raw) {
      return {
        ok: false,
        error:
          'Usare il campo canonico "desiredDurationSec" in intervalOptions (alias "targetDurationSec" non ammesso).'
      };
    }
  }

  const base: MetconIntervalOptions = raw ? { ...raw } : {};

  if (base.desiredDurationSec !== undefined) {
    const desiredCheck = validateDurationSecondsAgainstPolicy(
      base.desiredDurationSec,
      'desiredDurationSec'
    );
    if (!desiredCheck.ok) {
      return { ok: false, error: desiredCheck.error };
    }
  }

  // Per B-1: `timeCapSec` remains strictly optional; if provided explicitly, enforce the 2100s ceiling
  // without claiming automatic live enforcement during execution.
  if (base.timeCapSec !== undefined) {
    const capCheck = validateDurationSecondsAgainstPolicy(
      base.timeCapSec,
      'timeCapSec'
    );
    if (!capCheck.ok) {
      return { ok: false, error: capCheck.error };
    }
  }

  if (options.durationMin !== undefined) {
    const requestedDurationSec = options.durationMin * 60;
    const requestedCheck = validateDurationSecondsAgainstPolicy(
      requestedDurationSec,
      'desiredDurationSec'
    );
    if (!requestedCheck.ok) {
      return { ok: false, error: requestedCheck.error };
    }
    if (base.desiredDurationSec !== undefined) {
      if (Math.abs(base.desiredDurationSec - requestedDurationSec) > 1e-6) {
        return {
          ok: false,
          error: `Conflitto tra durationMin (${options.durationMin} min = ${requestedDurationSec}s) e intervalOptions.desiredDurationSec (${base.desiredDurationSec}s).`
        };
      }
      return { ok: true, value: base };
    }
    return {
      ok: true,
      value: {
        ...base,
        desiredDurationSec: requestedDurationSec
      }
    };
  }

  return { ok: true, value: base };
}

function buildIntervalTitleAndInstructions(params: {
  stationsCount: number;
  rounds: number;
  repeatMode: MetconIntervalSequenceSpec['repeatMode'];
  restMode: MetconIntervalSequenceSpec['restMode'];
  prescribedDurationSec: number | null;
  timeCapSec: number | null;
  bodyweightOnly: boolean;
  durationEvaluability: MetconIntervalDurationSummary['durationEvaluability'];
}): { title: string; instructions: string } {
  const stationLabel = params.stationsCount === 1 ? '1 Stazione' : `${params.stationsCount} Stazioni`;
  const durationSuffix =
    params.prescribedDurationSec !== null
      ? ` · ${formatEmomDurationLabel(params.prescribedDurationSec)}`
      : '';
  const bwSuffix = params.bodyweightOnly ? ' · Corpo libero' : '';
  const title = `INTERVAL (${stationLabel})${durationSuffix}${bwSuffix}`;

  const parts: string[] = [
    `Circuito INTERVAL da ${stationLabel}`,
    params.repeatMode === 'full_sequence'
      ? `${params.rounds} ${params.rounds === 1 ? 'giro completo' : 'giri completi'}`
      : 'ripetizioni per stazione',
    `restMode: ${params.restMode}`
  ];
  if (params.prescribedDurationSec !== null) {
    parts.push(`durata prescritta totale: ${params.prescribedDurationSec}s`);
  } else if (params.durationEvaluability === 'partially_evaluable') {
    parts.push(
      'durata totale non deterministica (presenza di stazioni a prescrizione non temporizzata)'
    );
  } else {
    parts.push('durata totale non valutabile (sequenza a sola prescrizione)');
  }
  if (params.timeCapSec !== null) {
    parts.push(`time cap esplicito: ${params.timeCapSec}s`);
  }

  return {
    title,
    instructions: `${parts.join(' · ')}.`
  };
}

function tryExecuteSingleIntervalPipelineSpec(params: {
  sourceVariants: readonly ExerciseVariant[];
  options: GeneratorOptions;
  normalizedRequest: NormalizedMetconGenerationRequest;
  bridgedContext: MetconEngineContext;
  profile: ConditioningProfileRuleSet | null;
  intervalOptions: MetconIntervalOptions;
  targetCounts: readonly number[];
  countReducedByFallback: boolean;
  reducedFromCount?: number;
  activeFallbackLevel: MetconFallbackLevelId;
  seedResolution: { seed: string; isAutoGenerated: boolean };
  catalogFingerprint: string;
  validationBudget: ValidationBudgetState;
  validationCache: MetconValidationCache;
}): IntervalAttemptResult {
  const {
    sourceVariants,
    options,
    normalizedRequest,
    bridgedContext,
    profile,
    intervalOptions,
    targetCounts,
    countReducedByFallback,
    reducedFromCount,
    activeFallbackLevel,
    seedResolution,
    catalogFingerprint,
    validationBudget,
    validationCache
  } = params;
  // D1-A: INTERVAL unconditionally excludes all conditional variants regardless of caller options.
  const allowConditional = false;
  const seed = seedResolution.seed;
  const allowZeroFunctionals = options.allowZeroFunctionals === true;
  const allowCardioOnly = options.allowCardioOnly === true;
  const isMonoCardioOnly = targetCounts.length === 1 && targetCounts[0] === 0;
  const includesZeroFunctional = targetCounts.includes(0);
  const canUseMonoCardio =
    includesZeroFunctional && allowZeroFunctionals && allowCardioOnly;

  if (isMonoCardioOnly && !canUseMonoCardio) {
    return {
      ok: false,
      failureKind: 'invalid_options',
      error:
        'Composizione mono-cardio INTERVAL (functionalCount=0) richiede entrambi gli opt-in allowZeroFunctionals=true e allowCardioOnly=true.',
      hardFilterReport: filterMetconCandidatesWithDiagnostics(sourceVariants, {
        inventory: options.inventory,
        contextAnalysis: options.contextAnalysis,
        format: 'interval',
        allowConditional,
        bodyweightOnly: options.bodyweightOnly,
        userLevel: normalizedRequest.userLevel,
        excludeHighImpactPostFatigue: options.excludeHighImpactPostFatigue,
        excludedRedundancyGroups: normalizedRequest.excludedRedundancyGroups
      }).report
    };
  }

  if (validationBudget.exhausted) {
    return {
      ok: false,
      failureKind: 'insufficient_candidates',
      error: `Budget massimo di validazione (${validationBudget.maxAttempts} tentativi) esaurito senza composizioni valide.`,
      hardFilterReport: filterMetconCandidatesWithDiagnostics(sourceVariants, {
        inventory: options.inventory,
        contextAnalysis: options.contextAnalysis,
        format: 'interval',
        allowConditional,
        bodyweightOnly: options.bodyweightOnly,
        userLevel: normalizedRequest.userLevel,
        excludeHighImpactPostFatigue: options.excludeHighImpactPostFatigue,
        excludedRedundancyGroups: normalizedRequest.excludedRedundancyGroups
      }).report
    };
  }

  const effectiveRequest: NormalizedMetconGenerationRequest =
    allowConditional === normalizedRequest.allowConditional &&
    normalizedRequest.preferredFormat === 'interval'
      ? normalizedRequest
      : {
          ...normalizedRequest,
          allowConditional,
          preferredFormat: 'interval'
        };

  const constraints: MetconConstraintSet = buildMetconConstraints({
    request: effectiveRequest,
    context: bridgedContext,
    profile
  });

  const hardFilterContext: MetconHardFilterContext = {
    inventory: options.inventory,
    contextAnalysis: options.contextAnalysis,
    format: 'interval',
    allowConditional,
    bodyweightOnly: options.bodyweightOnly,
    userLevel: effectiveRequest.userLevel,
    excludeHighImpactPostFatigue:
      Boolean(options.excludeHighImpactPostFatigue) ||
      constraints.excludeHighImpactPostFatigue,
    excludedRedundancyGroups: effectiveRequest.excludedRedundancyGroups
  };

  // Stage 4: Hard Filter D1-A (no legacy allowedFormats promotion, no conditional bypass)
  const hardFilterRes = filterMetconCandidatesWithDiagnostics(
    sourceVariants,
    hardFilterContext
  );

  // Stage 5: Candidate Pool Adaptation
  const pools = adaptMetconCandidatePools(hardFilterRes.admittedVariants, {
    bodyweightOnly: options.bodyweightOnly,
    format: 'interval',
    allowConditional,
    intensity: effectiveRequest.intensity ?? undefined
  });

  const rawCardioPolicy = resolveCardioPolicy(constraints, {
    cardioPolicy: options.cardioPolicy
  });
  const explicitCardioCount = normalizedRequest.cardioCount;

  if (canUseMonoCardio && rawCardioPolicy === 'prohibited' && explicitCardioCount === null) {
    return {
      ok: false,
      failureKind: 'invalid_options',
      error:
        'Composizione mono-cardio INTERVAL incompatibile con cardioPolicy="prohibited".',
      hardFilterReport: hardFilterRes.report
    };
  }

  if (isMonoCardioOnly && explicitCardioCount === 0) {
    return {
      ok: false,
      failureKind: 'invalid_options',
      error:
        'Composizione INTERVAL vuota (functionalCount=0 e cardioCount=0) non ammessa.',
      hardFilterReport: hardFilterRes.report
    };
  }

  const baseCardioPolicy: MetconCardioPolicy =
    explicitCardioCount === 0
      ? 'prohibited'
      : explicitCardioCount !== null && explicitCardioCount > 0
        ? 'required'
        : canUseMonoCardio && isMonoCardioOnly
          ? 'required'
          : rawCardioPolicy;

  if (explicitCardioCount !== null && explicitCardioCount > 0) {
    if (pools.cardioCandidates.length < explicitCardioCount) {
      return {
        ok: false,
        failureKind: 'missing_cardio',
        hardFilterReport: hardFilterRes.report
      };
    }
  } else if (baseCardioPolicy === 'required' && pools.cardioCandidates.length === 0) {
    return {
      ok: false,
      failureKind: 'missing_cardio',
      hardFilterReport: hardFilterRes.report
    };
  }

  const minFnForInterval = canUseMonoCardio ? 0 : 1;
  const sortedTargetFnCounts = Array.from(
    new Set(
      targetCounts.filter(
        f => Number.isInteger(f) && f >= minFnForInterval && f <= METCON_MAX_TOTAL_MOVEMENTS
      )
    )
  ).sort((a, b) => a - b);

  if (
    sortedTargetFnCounts.length === 0 ||
    pools.functionalCandidates.length < sortedTargetFnCounts[0]
  ) {
    return {
      ok: false,
      failureKind: 'insufficient_candidates',
      hardFilterReport: hardFilterRes.report
    };
  }

  const feasiblePartitions: Array<{ readonly f: number; readonly c: number }> = [];
  for (const f of sortedTargetFnCounts) {
    if (pools.functionalCandidates.length < f) {
      continue;
    }
    const maxCForF = Math.min(METCON_MAX_TOTAL_MOVEMENTS - f, pools.cardioCandidates.length);
    if (explicitCardioCount !== null) {
      if (
        f + explicitCardioCount <= METCON_MAX_TOTAL_MOVEMENTS &&
        explicitCardioCount <= pools.cardioCandidates.length &&
        f + explicitCardioCount >= 1
      ) {
        feasiblePartitions.push({ f, c: explicitCardioCount });
      }
    } else {
      const effectiveFCardioPolicy: MetconCardioPolicy = f === 0 ? 'required' : baseCardioPolicy;
      const cMin = effectiveFCardioPolicy === 'required' ? 1 : 0;
      const cMax = effectiveFCardioPolicy === 'prohibited' ? 0 : maxCForF;
      for (let c = cMin; c <= cMax; c++) {
        if (f + c >= 1) {
          feasiblePartitions.push({ f, c });
        }
      }
    }
  }

  if (feasiblePartitions.length === 0) {
    const needsCardio =
      (explicitCardioCount !== null && explicitCardioCount > 0) ||
      baseCardioPolicy === 'required';
    return {
      ok: false,
      failureKind:
        needsCardio && pools.cardioCandidates.length === 0
          ? 'missing_cardio'
          : 'insufficient_candidates',
      hardFilterReport: hardFilterRes.report
    };
  }

  const hasZeroCardioPart = feasiblePartitions.some(p => p.c === 0);
  const hasPositiveCardioPart = feasiblePartitions.some(p => p.c > 0);
  const effectiveSpaceCardioPolicy: MetconCardioPolicy = !hasPositiveCardioPart
    ? 'prohibited'
    : !hasZeroCardioPart
      ? 'required'
      : baseCardioPolicy;

  const fnDescriptor =
    sortedTargetFnCounts.length === 1
      ? String(sortedTargetFnCounts[0])
      : `${sortedTargetFnCounts[0]}to${sortedTargetFnCounts[sortedTargetFnCounts.length - 1]}`;
  const crDescriptor = explicitCardioCount !== null ? `c${explicitCardioCount}` : 'cad';
  const spaceSeed = `${seed}::interval::${fnDescriptor}::${crDescriptor}::elig`;

  // Stage 6: Bounded deterministic space generation partitioned across feasible (f, c) within global 2400 tuple budget
  const partitionDiagList: MetconSpaceGenerationDiagnostics[] = [];
  const allTuples: CandidateTuple[] = [];
  let remainingTupleBudget = RUNTIME_MAX_TUPLES;

  for (let pIdx = 0; pIdx < feasiblePartitions.length; pIdx++) {
    const part = feasiblePartitions[pIdx];
    if (remainingTupleBudget <= 0) {
      break;
    }

    const remainingPartitions = feasiblePartitions.length - pIdx;
    const perPartMaxTuples = Math.min(
      remainingTupleBudget,
      Math.max(1, Math.floor(remainingTupleBudget / remainingPartitions))
    );

    const partSpaceResult = generateCandidateSpaceWithDiagnostics({
      functionalCandidates: pools.functionalCandidates,
      cardioCandidates: pools.cardioCandidates,
      targetFunctionalCount: part.f,
      targetCardioCount: part.c,
      constraints,
      options: {
        cardioPolicy: part.c === 0 ? 'prohibited' : 'required',
        maxFunctionalPoolSize: RUNTIME_MAX_FUNCTIONAL_POOL_SIZE,
        maxCardioPoolSize: RUNTIME_MAX_CARDIO_POOL_SIZE,
        maxTuples: perPartMaxTuples,
        seed: `${spaceSeed}::p_${part.f}_${part.c}`,
        freezeTuples: false,
        ...(part.f === 0 ? { allowZeroFunctionals: true } : {})
      }
    });

    partitionDiagList.push(partSpaceResult.diagnostics);
    remainingTupleBudget = Math.max(0, remainingTupleBudget - partSpaceResult.tuples.length);
    for (const tuple of partSpaceResult.tuples) {
      allTuples.push(tuple);
    }
  }

  const aggregatedSpaceDiagnostics = mergeSpaceDiagnostics(partitionDiagList);

  if (allTuples.length === 0) {
    return {
      ok: false,
      failureKind:
        effectiveSpaceCardioPolicy === 'required' && !hasPositiveCardioPart
          ? 'missing_cardio'
          : 'insufficient_candidates',
      error: aggregatedSpaceDiagnostics.explorationBudgetExhausted
        ? `Budget massimo di esplorazione (${aggregatedSpaceDiagnostics.maxExplorationBudget}) esaurito senza tuple valide emesse.`
        : undefined,
      hardFilterReport: hardFilterRes.report,
      spaceDiagnostics: aggregatedSpaceDiagnostics
    };
  }

  const remainingBudget = Math.max(
    0,
    validationBudget.maxAttempts - validationBudget.used
  );
  const validationWindow = buildValidationWindow({
    tuples: allTuples,
    maxCount: remainingBudget,
    cardioPolicy: effectiveSpaceCardioPolicy,
    seed: spaceSeed,
    sliceToMaxCount: false
  });

  const generationMetadata: MetconGenerationMetadata = {
    engine: METCON_GENERATOR_ENGINE_ID,
    rulesVersion: METCON_GENERATOR_RULES_VERSION,
    seed: seedResolution.seed,
    seedOrigin: seedResolution.isAutoGenerated ? 'auto' : 'explicit',
    catalogFingerprint
  };

  const validatedCandidates: Array<{
    tuple: CandidateTuple;
    metcon: IntervalGeneratedMetcon;
  }> = [];
  const seenValidatedTupleKeys = new Set<string>();
  let lastValidationError: string | undefined;
  let lastComposerFailure: IntervalComposerFailure | null = null;
  let composerFailureCount = 0;
  let lastDurationPolicyFailure: Extract<MetconIntervalDurationPolicyResult, { ok: false }> | null =
    null;
  let durationPolicyFailureCount = 0;

  // Stages 7-8: Single INTERVAL composer + dedicated validator via shared global budget & cache
  for (const tuple of validationWindow) {
    if (validationBudget.exhausted) {
      break;
    }

    const tupleKey = getCanonicalTupleKey(tuple);
    const functionalComposerCandidates = tuple.functionals.map(
      toIntervalComposerCandidate
    );
    const cardioComposerCandidates = tuple.cardios.map(toIntervalComposerCandidate);
    const isZeroFunctionalTuple = tuple.functionals.length === 0;

    const composed = composeIntervalSequence({
      functionalCandidates: functionalComposerCandidates,
      ...(cardioComposerCandidates.length > 0
        ? { cardioCandidates: cardioComposerCandidates }
        : {}),
      seed: `${spaceSeed}::${tupleKey}`,
      options: intervalOptions,
      profile,
      intensity: effectiveRequest.intensity,
      sourceVariants,
      generationMetadata,
      ...(isZeroFunctionalTuple ? { allowCardioOnly: true } : {})
    });

    if (!composed.ok) {
      composerFailureCount++;
      lastComposerFailure = composed;
      lastValidationError = composed.error;
      continue;
    }

    const durationPolicyCheck = evaluateIntervalDurationAgainstPolicy({
      durationEvaluability: composed.durationSummary.durationEvaluability,
      prescribedDurationSec: composed.durationSummary.prescribedDurationSec,
      deterministicKnownDurationSec:
        composed.durationSummary.deterministicKnownDurationSec,
      ...(intervalOptions.desiredDurationSec !== undefined
        ? { desiredDurationSec: intervalOptions.desiredDurationSec }
        : {}),
      timeCapSec:
        intervalOptions.timeCapSec !== undefined
          ? intervalOptions.timeCapSec
          : null
    });
    if (!durationPolicyCheck.ok) {
      durationPolicyFailureCount++;
      lastDurationPolicyFailure = durationPolicyCheck;
      lastValidationError = durationPolicyCheck.error;
      continue;
    }

    const orderedStations = [...composed.intervalSequence.stations].sort(
      (a, b) => a.order - b.order
    );
    const allMovements = orderedStations.flatMap(st =>
      st.movements.map(m => ({ ...m }))
    );
    const cardioVariantIdSet = new Set(tuple.cardios.map(c => c.variantId));
    const cardioMovements = allMovements.filter(
      m => m.variantId !== undefined && cardioVariantIdSet.has(m.variantId)
    );
    const functionalMovements = allMovements.filter(
      m => m.variantId === undefined || !cardioVariantIdSet.has(m.variantId)
    );
    const cardioMovement = deriveLegacySingleCardio(cardioMovements);

    // D2 / MCP-3-C: compute routine persistability strictly via the same canonical contract enforced by toMetconConfig().
    const effectiveTimeCapSec =
      intervalOptions.timeCapSec !== undefined ? intervalOptions.timeCapSec : null;
    const routinePersistence = evaluateIntervalRoutinePersistence({
      status: 'complete',
      intervalSequence: composed.intervalSequence,
      timeCapSec: effectiveTimeCapSec
    });
    const summary = routinePersistence.durationSummary ?? composed.durationSummary;
    const hasDeterministicTotalDuration = routinePersistence.isPersistableToRoutine;
    const effectiveDurationMin = routinePersistence.isPersistableToRoutine
      ? routinePersistence.prescribedDurationSec / 60
      : null;
    const isPersistableToRoutine = routinePersistence.isPersistableToRoutine;
    const persistenceBlockReason = routinePersistence.persistenceBlockReason;

    const { title, instructions } = buildIntervalTitleAndInstructions({
      stationsCount: orderedStations.length,
      rounds: composed.intervalSequence.rounds,
      repeatMode: composed.intervalSequence.repeatMode,
      restMode: composed.intervalSequence.restMode,
      prescribedDurationSec: hasDeterministicTotalDuration
        ? routinePersistence.prescribedDurationSec
        : null,
      timeCapSec: effectiveTimeCapSec,
      bodyweightOnly: Boolean(options.bodyweightOnly),
      durationEvaluability: summary.durationEvaluability
    });

    const candidate: IntervalGeneratedMetcon = {
      id: createMetconEntityId(),
      title,
      type: 'interval',
      durationMin: effectiveDurationMin,
      timeCapSec: effectiveTimeCapSec,
      targetRounds: composed.intervalSequence.rounds,
      cardioMovements,
      cardioMovement,
      functionalMovements,
      allMovements,
      instructions,
      status: 'complete',
      seed: seedResolution.seed,
      isSeedAutoGenerated: seedResolution.isAutoGenerated,
      catalogFingerprint,
      generationMetadata,
      profileId: normalizedRequest.profileId,
      profileSource: normalizedRequest.profileSource,
      intensity: normalizedRequest.intensity,
      intervalSequence: composed.intervalSequence,
      timingContract: composed.timingContract,
      intervalDurationSummary: composed.durationSummary,
      temporalFeasibility: composed.temporalFeasibility,
      stationOrderingApplied: composed.stationOrderingApplied,
      ...(composed.profileCoherenceDiagnostic !== undefined
        ? { intervalProfileCoherenceDiagnostic: composed.profileCoherenceDiagnostic }
        : {}),
      isPersistableToRoutine,
      ...(persistenceBlockReason !== undefined ? { persistenceBlockReason } : {}),
      spaceDiagnostics: aggregatedSpaceDiagnostics,
      hardFilterReport: hardFilterRes.report,
      reasons: [...composed.diagnostics]
    };

    const candidateCardioPolicy: MetconCardioPolicy = isZeroFunctionalTuple
      ? 'required'
      : baseCardioPolicy;

    const validationContext: MetconValidationContext = {
      expectedFormat: 'interval',
      cardioPolicy: candidateCardioPolicy,
      ...(normalizedRequest.functionalCount !== null
        ? { expectedFunctionalCount: normalizedRequest.functionalCount }
        : {}),
      ...(normalizedRequest.cardioCount !== null
        ? { expectedCardioCount: normalizedRequest.cardioCount }
        : {}),
      requireCanonicalCardioMovements: true,
      intervalOptions,
      precomputedIntervalPlan: composed.executionPlan,
      hardFilterContext: {
        inventory: options.inventory,
        contextAnalysis: options.contextAnalysis,
        format: 'interval',
        allowConditional: false,
        bodyweightOnly: options.bodyweightOnly,
        userLevel: normalizedRequest.userLevel,
        excludeHighImpactPostFatigue: Boolean(
          hardFilterContext.excludeHighImpactPostFatigue
        ),
        excludedRedundancyGroups: normalizedRequest.excludedRedundancyGroups
      },
      sourceVariants
    };

    const budgeted = validateCandidateWithGlobalBudget({
      candidate,
      validationContext,
      format: 'interval',
      validationBudget,
      validationCache
    });

    if (!budgeted.ok) {
      if (budgeted.consumedValidationAttempt) {
        validationBudget.rejected++;
        validationBudget.rejectedByFormat.interval =
          (validationBudget.rejectedByFormat.interval ?? 0) + 1;
      }
      lastValidationError = budgeted.errors[0];
      continue;
    }

    if (!seenValidatedTupleKeys.has(tupleKey)) {
      seenValidatedTupleKeys.add(tupleKey);
      validatedCandidates.push({
        tuple,
        metcon: candidate
      });
    }
  }

  // Stage 9: Pure 5D Pareto scoring strictly over validated INTERVAL compositions (totalScore === null)
  const validatedEntries: Array<{
    tuple: CandidateTuple;
    scored: ScoredCompositionResult;
    metcon: IntervalGeneratedMetcon;
  }> = validatedCandidates.map(({ tuple, metcon }) => ({
    tuple,
    scored: metconScorer.scoreComposition({
      tuple,
      profile,
      context: bridgedContext,
      intensity: effectiveRequest.intensity,
      freezeResult: false
    }),
    metcon
  }));

  if (validatedEntries.length === 0) {
    const budgetHit =
      validationBudget.exhausted ||
      validationBudget.used >= validationBudget.maxAttempts;
    if (budgetHit) {
      validationBudget.exhausted = true;
    }

    const allRejectedBeforeValidation =
      validationWindow.length > 0 &&
      composerFailureCount + durationPolicyFailureCount === validationWindow.length;
    const invalidComposerError =
      composerFailureCount === validationWindow.length &&
      lastComposerFailure !== null &&
      INTERVAL_INVALID_OPTIONS_COMPOSER_CODES.has(lastComposerFailure.code)
        ? lastComposerFailure.error
        : null;
    const invalidDurationPolicyError =
      !budgetHit &&
      durationPolicyFailureCount > 0 &&
      allRejectedBeforeValidation &&
      lastDurationPolicyFailure !== null
        ? lastDurationPolicyFailure.error
        : null;

    const errorDetail = budgetHit
      ? `Budget massimo di validazione (${validationBudget.maxAttempts} tentativi) esaurito dopo ${validationBudget.rejected} composizioni scartate.${lastValidationError ? ` Ultimo errore: ${lastValidationError}` : ''}`
      : invalidDurationPolicyError !== null
        ? invalidDurationPolicyError
        : invalidComposerError !== null
          ? invalidComposerError
          : lastValidationError
            ? `Tutte le composizioni INTERVAL candidate risultano non valide (${validationBudget.rejected} scartate). Ultimo errore: ${lastValidationError}`
            : undefined;

    const failedSelectionDiag: MetconRuntimeSelectionDiagnostics = {
      evaluatedCount: 0,
      validCount: 0,
      paretoFrontierCount: 0,
      candidatePoolCount: 0,
      allDimensionsNonEvaluable: false,
      effectiveCardioPolicy: effectiveSpaceCardioPolicy,
      hadPriorContextCardio:
        constraints.softPreferences?.some(
          p => p.kind === 'context_cardio_presence_to_consider'
        ) ?? false,
      selectedHasCardio: false,
      selectedVariantIds: [],
      selectionReasons: errorDetail
        ? [errorDetail]
        : ['Nessuna composizione INTERVAL ha superato composizione o validazione.'],
      ...getGlobalBudgetDiagnosticsFields(validationBudget, validationCache),
      spaceDiagnostics: aggregatedSpaceDiagnostics
    };

    return {
      ok: false,
      failureKind:
        invalidDurationPolicyError !== null || invalidComposerError !== null
          ? 'invalid_options'
          : 'insufficient_candidates',
      error: errorDetail,
      hardFilterReport: hardFilterRes.report,
      spaceDiagnostics: aggregatedSpaceDiagnostics,
      selectionDiagnostics: failedSelectionDiag
    };
  }

  const scoredEntries: ScoredCandidateEntry[] = validatedEntries.map(e => ({
    tuple: e.tuple,
    scored: e.scored,
    selectionMetadata: {
      fallbackLevel: activeFallbackLevel,
      temporalEvaluability: e.metcon.temporalFeasibility?.status ?? 'not_evaluable'
    }
  }));
  const validatedByKey = new Map<string, IntervalGeneratedMetcon>();
  for (const e of validatedEntries) {
    validatedByKey.set(getCanonicalScoredCandidateKey(e), e.metcon);
  }

  const selection = selectScoredComposition({
    candidates: scoredEntries,
    constraints,
    profile,
    cardioPolicy: effectiveSpaceCardioPolicy,
    intensity: effectiveRequest.intensity,
    requestedFunctionalCount: normalizedRequest.functionalCount,
    requestedCardioCount: normalizedRequest.cardioCount,
    seed: spaceSeed,
    ...(canUseMonoCardio ? { allowCardioOnly: true } : {})
  });

  if (!selection.selected) {
    return {
      ok: false,
      failureKind: 'insufficient_candidates',
      error:
        'Nessuna composizione INTERVAL validata selezionabile dal ranking multidimensionale.',
      hardFilterReport: hardFilterRes.report,
      spaceDiagnostics: aggregatedSpaceDiagnostics,
      selectionDiagnostics: {
        ...selection.diagnostics,
        ...getGlobalBudgetDiagnosticsFields(validationBudget, validationCache),
        spaceDiagnostics: aggregatedSpaceDiagnostics
      }
    };
  }

  const winnerKey = getCanonicalScoredCandidateKey(selection.selected);
  const winningMetcon = validatedByKey.get(winnerKey)!;

  const finalSelectionDiagnostics: MetconRuntimeSelectionDiagnostics = {
    ...selection.diagnostics,
    ...getGlobalBudgetDiagnosticsFields(validationBudget, validationCache),
    spaceDiagnostics: aggregatedSpaceDiagnostics
  };

  const reasons: string[] = [
    ...(winningMetcon.reasons ?? []),
    ...selection.diagnostics.selectionReasons
  ];
  if (countReducedByFallback) {
    const fromCount = reducedFromCount ?? 3;
    const toCount = winningMetcon.functionalMovements.length;
    reasons.push(
      fromCount === 3 && toCount === 2
        ? 'Fallback D-06 Livello 1: ridotto il numero di movimenti funzionali da 3 a 2 mantenendo tutti i vincoli hard.'
        : `Fallback D-06 Livello 1: ridotto il numero di movimenti funzionali da ${fromCount} a ${toCount} mantenendo tutti i vincoli hard.`
    );
  }

  const finalizedMetcon: IntervalGeneratedMetcon = {
    ...winningMetcon,
    selectionDiagnostics: finalSelectionDiagnostics,
    spaceDiagnostics: aggregatedSpaceDiagnostics,
    reasons
  };

  return {
    ok: true,
    metcon: finalizedMetcon,
    hardFilterReport: hardFilterRes.report,
    fallbackDiagnostics: {
      appliedLevel: 'none',
      attemptedLevels: [],
      skippedLevels: [],
      records: [],
      countReduced: countReducedByFallback,
      conditionalAdmittedByFallback: false,
      hardConstraintsPreserved: true,
      exhaustedAllPermittedLevels: false
    }
  };
}

function runControlledFallbackForInterval(params: {
  sourceVariants: readonly ExerciseVariant[];
  options: GeneratorOptions;
  normalizedRequest: NormalizedMetconGenerationRequest;
  bridgedContext: MetconEngineContext;
  profile: ConditioningProfileRuleSet | null;
  intervalOptions: MetconIntervalOptions;
  nominalCount: 2 | 3;
  seedResolution: { seed: string; isAutoGenerated: boolean };
  catalogFingerprint: string;
  validationBudget: ValidationBudgetState;
  validationCache: MetconValidationCache;
}): IntervalAttemptResult {
  const {
    sourceVariants,
    options,
    normalizedRequest,
    bridgedContext,
    profile,
    intervalOptions,
    nominalCount,
    seedResolution,
    catalogFingerprint,
    validationBudget,
    validationCache
  } = params;

  const explicitF = normalizedRequest.functionalCount;
  const explicitC = normalizedRequest.cardioCount;
  const maxAllowedF =
    explicitC !== null
      ? Math.max(0, METCON_MAX_TOTAL_MOVEMENTS - explicitC)
      : METCON_MAX_TOTAL_MOVEMENTS;

  const l0Counts: number[] = [];
  if (explicitF !== null) {
    l0Counts.push(explicitF);
  } else if (maxAllowedF === 0) {
    // Only 0 functionals possible (e.g. cardioCount=6): requires mono-cardio opt-in inside Level 0
    l0Counts.push(0);
  } else {
    const startF =
      nominalCount === 3 && maxAllowedF >= 3 ? 3 : Math.min(2, maxAllowedF);
    for (let f = startF; f <= maxAllowedF; f++) {
      l0Counts.push(f);
    }
  }
  const initialMinF = l0Counts[0];

  const attemptedLevels: MetconFallbackStepId[] = [];
  const skippedLevels: MetconFallbackStepId[] = [];
  const records: MetconFallbackLevelRecord[] = [];

  const finalizeFallbackDiagnostics = (paramsDiag: {
    appliedLevel: MetconFallbackLevelId;
    countReduced: boolean;
    conditionalAdmittedByFallback: boolean;
    exhaustedAllPermittedLevels: boolean;
  }): MetconFallbackDiagnostics => ({
    appliedLevel: paramsDiag.appliedLevel,
    attemptedLevels: Object.freeze([...attemptedLevels]),
    skippedLevels: Object.freeze([...skippedLevels]),
    records: Object.freeze([...records]),
    countReduced: paramsDiag.countReduced,
    conditionalAdmittedByFallback: paramsDiag.conditionalAdmittedByFallback,
    hardConstraintsPreserved: true,
    exhaustedAllPermittedLevels: paramsDiag.exhaustedAllPermittedLevels
  });

  // Level 0: Nominal attempt (D1-A: always excludes conditional; never falls back to 0 functionals)
  const nominalAttempt = tryExecuteSingleIntervalPipelineSpec({
    sourceVariants,
    options,
    normalizedRequest,
    bridgedContext,
    profile,
    intervalOptions,
    targetCounts: l0Counts,
    countReducedByFallback: false,
    activeFallbackLevel: 'none',
    seedResolution,
    catalogFingerprint,
    validationBudget,
    validationCache
  });

  if (nominalAttempt.ok) {
    const diag = finalizeFallbackDiagnostics({
      appliedLevel: 'none',
      countReduced: false,
      conditionalAdmittedByFallback: false,
      exhaustedAllPermittedLevels: false
    });
    return {
      ...nominalAttempt,
      fallbackDiagnostics: diag,
      metcon: { ...nominalAttempt.metcon, fallbackDiagnostics: diag }
    };
  }

  let latestFailure: FormatAttemptFailure = nominalAttempt;

  // D-06 Level 1: Count reduction ONLY to 2 when functionalCount was omitted and L0 started >= 3 (D3: NEVER drops to 0)
  if (validationBudget.exhausted) {
    skippedLevels.push('level_1_count_reduction');
    records.push({
      level: 'level_1_count_reduction',
      status: 'skipped',
      reason: 'validation_budget_exhausted'
    });
  } else if (latestFailure.failureKind === 'invalid_options') {
    skippedLevels.push('level_1_count_reduction');
    records.push({
      level: 'level_1_count_reduction',
      status: 'skipped',
      reason: 'invalid_options'
    });
  } else if (explicitF !== null) {
    skippedLevels.push('level_1_count_reduction');
    records.push({
      level: 'level_1_count_reduction',
      status: 'skipped',
      reason: 'explicit_functional_count'
    });
  } else if (initialMinF <= 2) {
    skippedLevels.push('level_1_count_reduction');
    records.push({
      level: 'level_1_count_reduction',
      status: 'skipped',
      reason: 'already_at_min_functional_count'
    });
  } else {
    attemptedLevels.push('level_1_count_reduction');
    const reducedCountAttempt = tryExecuteSingleIntervalPipelineSpec({
      sourceVariants,
      options,
      normalizedRequest,
      bridgedContext,
      profile,
      intervalOptions,
      targetCounts: [2],
      countReducedByFallback: true,
      reducedFromCount: initialMinF,
      activeFallbackLevel: 'level_1_count_reduction',
      seedResolution,
      catalogFingerprint,
      validationBudget,
      validationCache
    });

    if (reducedCountAttempt.ok) {
      records.push({
        level: 'level_1_count_reduction',
        status: 'applied',
        reason: `Riduzione composizione funzionale da ${initialMinF} a 2 movimenti.`
      });
      const diag = finalizeFallbackDiagnostics({
        appliedLevel: 'level_1_count_reduction',
        countReduced: true,
        conditionalAdmittedByFallback: false,
        exhaustedAllPermittedLevels: false
      });
      return {
        ...reducedCountAttempt,
        fallbackDiagnostics: diag,
        metcon: { ...reducedCountAttempt.metcon, fallbackDiagnostics: diag }
      };
    }

    records.push({
      level: 'level_1_count_reduction',
      status: 'attempted_failed',
      reason: reducedCountAttempt.error || reducedCountAttempt.failureKind
    });
    latestFailure = reducedCountAttempt;
  }

  // D1-A: Level 2 conditional admission is unconditionally forbidden for INTERVAL
  // (regardless of options.allowConditional, profile, inventory, context, or candidate scarcity).
  skippedLevels.push('level_2_conditional_admission');
  records.push({
    level: 'level_2_conditional_admission',
    status: 'skipped',
    reason: 'd1a_interval_excludes_conditional'
  });

  const exhaustedDiag = finalizeFallbackDiagnostics({
    appliedLevel: 'none',
    countReduced: false,
    conditionalAdmittedByFallback: false,
    exhaustedAllPermittedLevels:
      !validationBudget.exhausted && latestFailure.failureKind !== 'invalid_options'
  });

  return {
    ...latestFailure,
    fallbackDiagnostics: exhaustedDiag
  };
}

/**
 * Generates a deterministic/reproducible Metcon using the unified rule-based composition pipeline:
 * 1. Request normalization (`normalizeMetconGenerationRequest`) & seed normalization
 * 2. Context bridging (`bridgeMetconContextAnalysis` - never re-runs `analyzeMetconContext`)
 * 3. Constraint synthesis (`buildMetconConstraints`)
 * 4. Hard Filtering (`filterMetconCandidatesWithDiagnostics`) & Inventory authority gate
 * 5. Adaptation (`adaptMetconCandidatePools`) & Prescriptive feasibility pre-filtering (D5)
 * 6. Bounded, deterministic combinatorial space generation (`generateCandidateSpaceWithDiagnostics`)
 * 7. Prescription assembly & structural validation BEFORE scoring (`validateGeneratedMetcon`, ADR 002 DA-03)
 * 8. Multidimensional scoring (`scoreComposition` with `totalScore: null`) ONLY over validated compositions
 * 9. Deterministic Pareto frontier selection (`selectScoredComposition`)
 * 10. Structured DA-05 explainability attachment & controlled 2-level fallback (ADR 002 D-06: L1, L2)
 */
export function generateRandomMetcon(
  options: GeneratorOptions & { preferredType: 'interval' }
): IntervalGeneratedMetcon;
export function generateRandomMetcon(
  options?: GeneratorOptions & { preferredType?: MetconSupportedGeneratorFormat | 'random' }
): GeneratedMetcon;
export function generateRandomMetcon(
  options?: GeneratorOptions
): AnyGeneratedMetcon;
export function generateRandomMetcon(
  options: GeneratorOptions = {}
): AnyGeneratedMetcon {
  const sourceVariants = options.variants ?? INITIAL_EXERCISE_VARIANTS;

  // Reference catalog fingerprint is computed once over sourceVariants
  const catalogFingerprint = computeMetconReferenceCatalogFingerprint(sourceVariants);

  // 0a. Normalize and validate seed (no silent fallback on explicitly invalid seed)
  const seedResolution = normalizeGeneratorSeed(options.seed);
  if (!seedResolution.ok) {
    return buildInvalidOptionsResult(
      options,
      seedResolution.error,
      undefined,
      catalogFingerprint
    );
  }

  // 0b. Validate explicit generator-domain constraints
  if (options.mode !== undefined && !VALID_MODE_SET.has(options.mode)) {
    return buildInvalidOptionsResult(
      options,
      `Modalità generazione non valida: ${String(options.mode)}.`,
      { seed: seedResolution.seed, isAutoGenerated: seedResolution.isAutoGenerated },
      catalogFingerprint
    );
  }

  if (options.durationMin !== undefined) {
    const durationCheck = validateDurationMinutesAgainstPolicy(options.durationMin);
    if (!durationCheck.ok) {
      return buildInvalidOptionsResult(
        options,
        durationCheck.error,
        { seed: seedResolution.seed, isAutoGenerated: seedResolution.isAutoGenerated },
        catalogFingerprint
      );
    }
  }

  const isIntervalRequested = options.preferredType === 'interval';

  if (
    options.preferredType !== undefined &&
    options.preferredType !== 'random' &&
    options.preferredType !== 'interval' &&
    !isSupportedGeneratorFormat(options.preferredType)
  ) {
    return buildInvalidOptionsResult(
      options,
      `Formato METCON non supportato dal generatore: ${String(options.preferredType)}.`,
      { seed: seedResolution.seed, isAutoGenerated: seedResolution.isAutoGenerated },
      catalogFingerprint
    );
  }

  if (
    options.allowZeroFunctionals !== undefined &&
    typeof options.allowZeroFunctionals !== 'boolean'
  ) {
    return buildInvalidOptionsResult(
      options,
      'Campo "allowZeroFunctionals" non valido: atteso booleano.',
      { seed: seedResolution.seed, isAutoGenerated: seedResolution.isAutoGenerated },
      catalogFingerprint
    );
  }

  if (
    options.allowCardioOnly !== undefined &&
    typeof options.allowCardioOnly !== 'boolean'
  ) {
    return buildInvalidOptionsResult(
      options,
      'Campo "allowCardioOnly" non valido: atteso booleano.',
      { seed: seedResolution.seed, isAutoGenerated: seedResolution.isAutoGenerated },
      catalogFingerprint
    );
  }

  if (
    !isIntervalRequested &&
    (options.allowZeroFunctionals === true || options.allowCardioOnly === true)
  ) {
    return buildInvalidOptionsResult(
      options,
      'I flag opt-in mono-cardio (allowZeroFunctionals / allowCardioOnly) sono consentiti esclusivamente con preferredType="interval".',
      { seed: seedResolution.seed, isAutoGenerated: seedResolution.isAutoGenerated },
      catalogFingerprint
    );
  }

  if (
    isIntervalRequested &&
    options.functionalCount === 0 &&
    (options.allowZeroFunctionals !== true || options.allowCardioOnly !== true)
  ) {
    return buildInvalidOptionsResult(
      options,
      'functionalCount=0 (mono-cardio INTERVAL) richiede entrambi gli opt-in espliciti allowZeroFunctionals=true e allowCardioOnly=true.',
      { seed: seedResolution.seed, isAutoGenerated: seedResolution.isAutoGenerated },
      catalogFingerprint,
      undefined,
      'interval'
    );
  }

  let effectiveIntervalOptions: MetconIntervalOptions | undefined;
  if (isIntervalRequested) {
    const ivOptsRes = buildEffectiveIntervalOptions(options);
    if (!ivOptsRes.ok) {
      return buildInvalidOptionsResult(
        options,
        ivOptsRes.error,
        { seed: seedResolution.seed, isAutoGenerated: seedResolution.isAutoGenerated },
        catalogFingerprint,
        undefined,
        'interval'
      );
    }
    effectiveIntervalOptions = ivOptsRes.value;
  }

  if (options.emomMode !== undefined && !VALID_METCON_EMOM_MODES.has(options.emomMode)) {
    return buildInvalidOptionsResult(
      options,
      `Modalità EMOM non valida: ${String(options.emomMode)}.`,
      { seed: seedResolution.seed, isAutoGenerated: seedResolution.isAutoGenerated },
      catalogFingerprint
    );
  }

  if (
    options.emomIntervalSec !== undefined &&
    (typeof options.emomIntervalSec !== 'number' ||
      !Number.isInteger(options.emomIntervalSec) ||
      options.emomIntervalSec <= 0)
  ) {
    return buildInvalidOptionsResult(
      options,
      `Intervallo EMOM non valido: ${String(options.emomIntervalSec)} (richiesto intero positivo in secondi).`,
      { seed: seedResolution.seed, isAutoGenerated: seedResolution.isAutoGenerated },
      catalogFingerprint
    );
  }

  if (
    options.cardioPolicy !== undefined &&
    !VALID_CARDIO_POLICY_SET.has(options.cardioPolicy)
  ) {
    return buildInvalidOptionsResult(
      options,
      `Policy cardio non valida: ${String(options.cardioPolicy)}.`,
      { seed: seedResolution.seed, isAutoGenerated: seedResolution.isAutoGenerated },
      catalogFingerprint
    );
  }

  if (
    isIntervalRequested &&
    options.functionalCount === 0 &&
    options.cardioPolicy === 'prohibited'
  ) {
    return buildInvalidOptionsResult(
      options,
      'Composizione mono-cardio INTERVAL (functionalCount=0) incompatibile con cardioPolicy="prohibited".',
      { seed: seedResolution.seed, isAutoGenerated: seedResolution.isAutoGenerated },
      catalogFingerprint,
      undefined,
      'interval'
    );
  }

  // 0c. Resolve effective context mode and normalize full engine request
  const inferredMode =
    options.contextAnalysis?.identity &&
    VALID_MODE_SET.has(options.contextAnalysis.identity.mode)
      ? options.contextAnalysis.identity.mode
      : 'standalone';
  const effectiveMode: MetconContextMode = options.mode ?? inferredMode;

  const normalizedReqRes = normalizeMetconGenerationRequest({
    mode: effectiveMode,
    profileId: options.profileId,
    intensity: options.intensity,
    userLevel: options.userLevel,
    preferredFormat: options.preferredType,
    durationMin: options.durationMin,
    functionalCount: options.functionalCount,
    cardioCount: options.cardioCount,
    emomMode: options.emomMode,
    emomIntervalSec: options.emomIntervalSec,
    seed: seedResolution.seed,
    inventory: options.inventory,
    contextAnalysis: options.contextAnalysis,
    allowConditional: isIntervalRequested ? false : options.allowConditional,
    bodyweightOnly: options.bodyweightOnly,
    excludeHighImpactPostFatigue: options.excludeHighImpactPostFatigue,
    declaredLimitations: options.declaredLimitations,
    excludedRedundancyGroups: options.excludedRedundancyGroups
  });

  if (!normalizedReqRes.ok || !normalizedReqRes.value) {
    const firstError =
      normalizedReqRes.diagnostics.find(d => d.severity === 'error')?.message ??
      'Parametri di generazione METCON non validi.';
    return buildInvalidOptionsResult(
      options,
      firstError,
      { seed: seedResolution.seed, isAutoGenerated: seedResolution.isAutoGenerated },
      catalogFingerprint,
      undefined,
      isIntervalRequested ? 'interval' : undefined
    );
  }

  const normalizedRequest = normalizedReqRes.value;
  if (
    normalizedRequest.functionalCount === 0 &&
    normalizedRequest.cardioCount === 0
  ) {
    return buildInvalidOptionsResult(
      options,
      'Composizione vuota non ammessa: functionalCount=0 e cardioCount=0.',
      { seed: seedResolution.seed, isAutoGenerated: seedResolution.isAutoGenerated },
      catalogFingerprint,
      undefined,
      isIntervalRequested ? 'interval' : undefined
    );
  }
  if (
    normalizedRequest.cardioCount !== null &&
    normalizedRequest.cardioCount > 0 &&
    options.cardioPolicy === 'prohibited'
  ) {
    return buildInvalidOptionsResult(
      options,
      `cardioCount=${normalizedRequest.cardioCount} incompatibile con cardioPolicy="prohibited".`,
      { seed: seedResolution.seed, isAutoGenerated: seedResolution.isAutoGenerated },
      catalogFingerprint,
      undefined,
      isIntervalRequested ? 'interval' : undefined
    );
  }
  if (
    normalizedRequest.cardioCount === 0 &&
    options.cardioPolicy === 'required'
  ) {
    return buildInvalidOptionsResult(
      options,
      'cardioCount=0 incompatibile con cardioPolicy="required".',
      { seed: seedResolution.seed, isAutoGenerated: seedResolution.isAutoGenerated },
      catalogFingerprint,
      undefined,
      isIntervalRequested ? 'interval' : undefined
    );
  }
  if (
    isIntervalRequested &&
    normalizedRequest.functionalCount === null &&
    normalizedRequest.cardioCount === METCON_MAX_TOTAL_MOVEMENTS &&
    options.cardioPolicy === 'prohibited'
  ) {
    return buildInvalidOptionsResult(
      options,
      `cardioCount=${METCON_MAX_TOTAL_MOVEMENTS} incompatibile con cardioPolicy="prohibited".`,
      { seed: seedResolution.seed, isAutoGenerated: seedResolution.isAutoGenerated },
      catalogFingerprint,
      undefined,
      'interval'
    );
  }

  const profile =
    normalizedRequest.profileId !== null
      ? getConditioningProfile(normalizedRequest.profileId)
      : null;

  // 0d. Bridge already-computed context analysis (never calls analyzeMetconContext here)
  const bridgedContext = bridgeMetconContextAnalysis({
    requestedMode: effectiveMode,
    contextAnalysis: options.contextAnalysis
  });

  // 0e. Mandatory explicit inventory check BEFORE any generation/selection
  const inventoryResolution = resolveHardFilterInventory(
    options.inventory,
    options.contextAnalysis
  );
  if (inventoryResolution.status !== 'specified') {
    const blockedConstraints = buildMetconConstraints({
      request: normalizedRequest,
      context: bridgedContext,
      profile
    });
    const blockedFilterRes = filterMetconCandidatesWithDiagnostics(sourceVariants, {
      inventory: options.inventory,
      contextAnalysis: options.contextAnalysis,
      format:
        options.preferredType === 'interval' ||
        isSupportedGeneratorFormat(options.preferredType)
          ? options.preferredType
          : undefined,
      allowConditional: isIntervalRequested ? false : options.allowConditional,
      bodyweightOnly: options.bodyweightOnly,
      userLevel: normalizedRequest.userLevel,
      excludeHighImpactPostFatigue:
        Boolean(options.excludeHighImpactPostFatigue) ||
        blockedConstraints.excludeHighImpactPostFatigue,
      excludedRedundancyGroups: normalizedRequest.excludedRedundancyGroups
    });

    const fallbackType: MetconSupportedGeneratorFormat = isSupportedGeneratorFormat(
      options.preferredType
    )
      ? options.preferredType
      : 'amrap';

    let status: 'inventory_unspecified' | 'inventory_invalid' | 'inventory_conflicting';
    let title: string;
    let defaultMsg: string;

    if (inventoryResolution.status === 'invalid') {
      status = 'inventory_invalid';
      title = 'Metcon non generabile (inventario non valido)';
      defaultMsg =
        'I dati dell’inventario METCON risultano non validi o corrotti: verifica la configurazione dell’attrezzatura.';
    } else if (inventoryResolution.status === 'conflicting') {
      status = 'inventory_conflicting';
      title = 'Metcon non generabile (conflitto inventario / contesto)';
      defaultMsg =
        'Le disponibilità dichiarate nell’inventario sono in conflitto con il contesto della seduta.';
    } else {
      status = 'inventory_unspecified';
      title = 'Metcon non generabile (inventario non configurato)';
      defaultMsg =
        'Inventario attrezzatura e ambiente non configurato: configura prima la tua disponibilità.';
    }

    const reasonText = inventoryResolution.reasons[0] || defaultMsg;

    if (isIntervalRequested) {
      return buildIntervalFailureResult({
        title,
        status,
        error: reasonText,
        instructions: reasonText,
        seedMeta: {
          seed: seedResolution.seed,
          isAutoGenerated: seedResolution.isAutoGenerated
        },
        catalogFingerprint,
        profileId: normalizedRequest.profileId,
        profileSource: normalizedRequest.profileSource,
        intensity: normalizedRequest.intensity,
        hardFilterReport: blockedFilterRes.report,
        reasons: [...inventoryResolution.reasons]
      });
    }

    return {
      id: createMetconEntityId(),
      title,
      type: fallbackType,
      durationMin: 0,
      timeCapSec: 0,
      cardioMovements: [],
      cardioMovement: undefined,
      functionalMovements: [],
      allMovements: [],
      instructions: reasonText,
      status,
      seed: seedResolution.seed,
      isSeedAutoGenerated: seedResolution.isAutoGenerated,
      catalogFingerprint,
      profileId: normalizedRequest.profileId,
      profileSource: normalizedRequest.profileSource,
      intensity: normalizedRequest.intensity,
      hardFilterReport: blockedFilterRes.report,
      reasons: [...inventoryResolution.reasons]
    };
  }

  // Dedicated per-generation PRNG instance (never shared across calls)
  const prng = createMulberry32Prng(hashSeedToUint32(seedResolution.seed));

  // 1. Requested duration (any finite > 0 min) or deterministic baseline default (legacy only; never invented for INTERVAL)
  const durationMin =
    options.durationMin !== undefined
      ? options.durationMin
      : resolveDefaultRandomDurationMin(prng);

  // 2. Nominal functional movement count (2 or 3 by default; never automatically drops to 0)
  const nominalCount: 2 | 3 =
    options.functionalCount === 2 || options.functionalCount === 3
      ? options.functionalCount
      : prng() > 0.45
        ? 3
        : 2;

  // 3. Determine format order (explicit 'interval' bypasses selectCandidateFormatOrder; D5: never auto-selected)
  const formatSelection =
    isIntervalRequested
      ? {
          order: ['interval'] as MetconRuntimeValidationFormat[],
          excludedUnsupportedFormats: [] as MetconEngineSupportedProfileFormat[]
        }
      : options.preferredType && options.preferredType !== 'random'
        ? {
            order: [options.preferredType] as MetconRuntimeValidationFormat[],
            excludedUnsupportedFormats: [] as MetconEngineSupportedProfileFormat[]
          }
        : selectCandidateFormatOrder({ profile, prng });
  const candidateFormats = formatSelection.order;
  const filteredUnsupportedProfileFormats = formatSelection.excludedUnsupportedFormats;

  let chosenType: MetconRuntimeValidationFormat = candidateFormats[0];
  let firstFailure: {
    type: MetconRuntimeValidationFormat;
    attempt: FormatAttemptFailure;
  } | null = null;
  let validatedMetcon: AnyGeneratedMetcon | null = null;

  // Single global validation budget & local semantic validation cache shared across ALL
  // candidate formats and D-06 fallback levels within this generation call only.
  const globalValidationBudget = createGlobalValidationBudget(
    METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS
  );
  const baseConstraintsForCache = buildMetconConstraints({
    request: normalizedRequest,
    context: bridgedContext,
    profile
  });
  const globalValidationCache = createMetconValidationCache({
    sourceVariants,
    catalogFingerprint,
    inventory: options.inventory,
    contextAnalysis: options.contextAnalysis,
    bodyweightOnly: options.bodyweightOnly,
    userLevel: normalizedRequest.userLevel,
    excludeHighImpactPostFatigue:
      Boolean(options.excludeHighImpactPostFatigue) ||
      baseConstraintsForCache.excludeHighImpactPostFatigue,
    excludedRedundancyGroups: normalizedRequest.excludedRedundancyGroups
  });

  for (const fmt of candidateFormats) {
    if (
      globalValidationBudget.exhausted ||
      globalValidationBudget.used >= globalValidationBudget.maxAttempts
    ) {
      globalValidationBudget.exhausted = true;
      globalValidationBudget.skippedFormatsDueToBudget.push(fmt);
      continue;
    }

    globalValidationBudget.attemptedFormats.push(fmt);
    const attempt: FormatAttemptResult | IntervalAttemptResult =
      fmt === 'interval'
        ? runControlledFallbackForInterval({
            sourceVariants,
            options,
            normalizedRequest,
            bridgedContext,
            profile,
            intervalOptions: effectiveIntervalOptions ?? {},
            nominalCount,
            seedResolution: {
              seed: seedResolution.seed,
              isAutoGenerated: seedResolution.isAutoGenerated
            },
            catalogFingerprint,
            validationBudget: globalValidationBudget,
            validationCache: globalValidationCache
          })
        : runControlledFallbackForFormat({
            sourceVariants,
            options,
            normalizedRequest,
            bridgedContext,
            profile,
            format: fmt,
            durationMin,
            nominalCount,
            seedResolution: {
              seed: seedResolution.seed,
              isAutoGenerated: seedResolution.isAutoGenerated
            },
            catalogFingerprint,
            validationBudget: globalValidationBudget,
            validationCache: globalValidationCache
          });

    if (attempt.ok) {
      chosenType = fmt;
      validatedMetcon = attempt.metcon;
      break;
    } else if (!firstFailure) {
      firstFailure = { type: fmt, attempt };
    }
  }

  const globalBudgetFields = getGlobalBudgetDiagnosticsFields(
    globalValidationBudget,
    globalValidationCache
  );

  if (validatedMetcon) {
    const protocolCoherence = evaluateProtocolProfileCoherence({
      profile,
      format: validatedMetcon.type,
      temporalFeasibility: validatedMetcon.temporalFeasibility,
      preferredUnsupportedFormats: filteredUnsupportedProfileFormats
    });

    const transparencyReasons: string[] = [...(validatedMetcon.reasons ?? [])];
    if (
      normalizedRequest.profileSource === 'standalone_default' &&
      normalizedRequest.profileId !== null
    ) {
      transparencyReasons.push(
        `Profilo applicato di default in modalità standalone (${normalizedRequest.profileId}): nessun profilo esplicito specificato dall'utente.`
      );
    }
    if (filteredUnsupportedProfileFormats.length > 0 && normalizedRequest.profileId !== null) {
      transparencyReasons.push(
        `Coerenza formati profilo "${normalizedRequest.profileId}": formati preferiti non supportati dal generatore corrente (${filteredUnsupportedProfileFormats.join(', ')}) esclusi dalla selezione; utilizzati solo formati supportati (${SUPPORTED_GENERATOR_FORMATS.join(', ')}).`
      );
    }
    if (
      protocolCoherence &&
      protocolCoherence.compatibility !== 'aligned'
    ) {
      transparencyReasons.push(protocolCoherence.summary);
      if (protocolCoherence.engineCapabilityLimit) {
        transparencyReasons.push(protocolCoherence.engineCapabilityLimit);
      }
    }

    const updatedSelectionDiag: MetconRuntimeSelectionDiagnostics | undefined =
      validatedMetcon.selectionDiagnostics
        ? {
            ...validatedMetcon.selectionDiagnostics,
            ...globalBudgetFields,
            ...(filteredUnsupportedProfileFormats.length > 0
              ? {
                  filteredUnsupportedProfileFormats: Object.freeze([
                    ...filteredUnsupportedProfileFormats
                  ])
                }
              : {})
          }
        : undefined;

    return {
      ...validatedMetcon,
      profileSource: normalizedRequest.profileSource,
      ...(protocolCoherence ? { protocolCoherence } : {}),
      reasons: transparencyReasons,
      ...(updatedSelectionDiag ? { selectionDiagnostics: updatedSelectionDiag } : {})
    };
  }

  const failureType = firstFailure?.type ?? chosenType;
  const failureAttempt = firstFailure?.attempt;

  if (
    failureAttempt?.failureKind === 'invalid_options' &&
    !globalValidationBudget.exhausted
  ) {
    return buildInvalidOptionsResult(
      options,
      failureAttempt.error || 'Parametri incompatibili per il formato METCON richiesto.',
      { seed: seedResolution.seed, isAutoGenerated: seedResolution.isAutoGenerated },
      catalogFingerprint,
      failureAttempt.hardFilterReport,
      failureType
    );
  }

  const buildFailureSelectionDiagnostics = (
    base: MetconRuntimeSelectionDiagnostics | undefined,
    errorMsg: string
  ): MetconRuntimeSelectionDiagnostics | undefined => {
    const formatFilterField =
      filteredUnsupportedProfileFormats.length > 0
        ? {
            filteredUnsupportedProfileFormats: Object.freeze([
              ...filteredUnsupportedProfileFormats
            ])
          }
        : {};
    if (base) {
      return {
        ...base,
        ...globalBudgetFields,
        ...formatFilterField
      };
    }
    const cacheStats = globalValidationCache.getStats();
    if (
      globalValidationBudget.used > 0 ||
      cacheStats.hits > 0 ||
      globalValidationBudget.exhausted ||
      globalValidationBudget.skippedFormatsDueToBudget.length > 0 ||
      filteredUnsupportedProfileFormats.length > 0
    ) {
      return {
        evaluatedCount: 0,
        validCount: 0,
        paretoFrontierCount: 0,
        candidatePoolCount: 0,
        allDimensionsNonEvaluable: false,
        effectiveCardioPolicy: resolveCardioPolicy(
          buildMetconConstraints({
            request: normalizedRequest,
            context: bridgedContext,
            profile
          }),
          { cardioPolicy: options.cardioPolicy }
        ),
        hadPriorContextCardio: bridgedContext.cardio !== null && bridgedContext.cardio.activities.length > 0,
        selectedHasCardio: false,
        selectedVariantIds: [],
        selectionReasons: [errorMsg],
        ...globalBudgetFields,
        ...formatFilterField,
        ...(failureAttempt?.spaceDiagnostics
          ? { spaceDiagnostics: failureAttempt.spaceDiagnostics }
          : {})
      };
    }
    return undefined;
  };

  if (
    failureAttempt?.failureKind === 'missing_cardio' &&
    !globalValidationBudget.exhausted
  ) {
    const msg =
      'Nessun esercizio cardio compatibile con inventario, ambiente e filtri selezionati.';
    const finalSelDiag = buildFailureSelectionDiagnostics(
      failureAttempt.selectionDiagnostics,
      msg
    );
    if (failureType === 'interval') {
      return buildIntervalFailureResult({
        title: 'Metcon INTERVAL incompleto (cardio assente)',
        status: 'missing_cardio',
        error: msg,
        seedMeta: {
          seed: seedResolution.seed,
          isAutoGenerated: seedResolution.isAutoGenerated
        },
        catalogFingerprint,
        profileId: normalizedRequest.profileId,
        profileSource: normalizedRequest.profileSource,
        intensity: normalizedRequest.intensity,
        hardFilterReport: failureAttempt.hardFilterReport,
        selectionDiagnostics: finalSelDiag,
        spaceDiagnostics: failureAttempt.spaceDiagnostics,
        fallbackDiagnostics: failureAttempt.fallbackDiagnostics,
        reasons: [msg]
      });
    }
    return {
      id: createMetconEntityId(),
      title: 'Metcon incompleto (cardio assente)',
      type: failureType,
      durationMin,
      timeCapSec: durationMin * 60,
      cardioMovements: [],
      cardioMovement: undefined,
      functionalMovements: [],
      allMovements: [],
      instructions: msg,
      status: 'missing_cardio',
      seed: seedResolution.seed,
      isSeedAutoGenerated: seedResolution.isAutoGenerated,
      catalogFingerprint,
      profileId: normalizedRequest.profileId,
      profileSource: normalizedRequest.profileSource,
      intensity: normalizedRequest.intensity,
      hardFilterReport: failureAttempt.hardFilterReport,
      ...(finalSelDiag ? { selectionDiagnostics: finalSelDiag } : {}),
      ...(failureAttempt.spaceDiagnostics
        ? { spaceDiagnostics: failureAttempt.spaceDiagnostics }
        : {}),
      ...(failureAttempt.fallbackDiagnostics
        ? { fallbackDiagnostics: failureAttempt.fallbackDiagnostics }
        : {}),
      reasons: [msg],
      error: msg
    };
  }

  const fallbackReport =
    failureAttempt?.hardFilterReport ??
    filterMetconCandidatesWithDiagnostics(sourceVariants, {
      inventory: options.inventory,
      contextAnalysis: options.contextAnalysis,
      format: failureType,
      allowConditional: failureType === 'interval' ? false : options.allowConditional,
      bodyweightOnly: options.bodyweightOnly,
      userLevel: normalizedRequest.userLevel ?? DEFAULT_METCON_USER_LEVEL,
      excludeHighImpactPostFatigue: options.excludeHighImpactPostFatigue,
      excludedRedundancyGroups: normalizedRequest.excludedRedundancyGroups
    }).report;

  const msg = globalValidationBudget.exhausted
    ? failureAttempt?.error &&
      failureAttempt.error.includes(String(globalValidationBudget.maxAttempts))
      ? failureAttempt.error
      : `Budget massimo di validazione globale (${globalValidationBudget.maxAttempts} tentativi) esaurito dopo ${globalValidationBudget.rejected} composizioni scartate.`
    : failureAttempt?.error ||
      'Candidati funzionali insufficienti nel catalogo dopo Hard Filter e fallback controllato per generare un WOD valido senza duplicati o ridondanze.';
  const finalSelDiag = buildFailureSelectionDiagnostics(
    failureAttempt?.selectionDiagnostics,
    msg
  );

  if (failureType === 'interval') {
    return buildIntervalFailureResult({
      title: 'Metcon INTERVAL incompleto (candidati insufficienti)',
      status: 'insufficient_candidates',
      error: msg,
      seedMeta: {
        seed: seedResolution.seed,
        isAutoGenerated: seedResolution.isAutoGenerated
      },
      catalogFingerprint,
      profileId: normalizedRequest.profileId,
      profileSource: normalizedRequest.profileSource,
      intensity: normalizedRequest.intensity,
      hardFilterReport: fallbackReport,
      selectionDiagnostics: finalSelDiag,
      spaceDiagnostics: failureAttempt?.spaceDiagnostics,
      fallbackDiagnostics: failureAttempt?.fallbackDiagnostics,
      reasons: [msg]
    });
  }

  return {
    id: createMetconEntityId(),
    title: 'Metcon incompleto (candidati insufficienti)',
    type: failureType,
    durationMin,
    timeCapSec: durationMin * 60,
    cardioMovements: [],
    cardioMovement: undefined,
    functionalMovements: [],
    allMovements: [],
    instructions: msg,
    status: 'insufficient_candidates',
    seed: seedResolution.seed,
    isSeedAutoGenerated: seedResolution.isAutoGenerated,
    catalogFingerprint,
    profileId: normalizedRequest.profileId,
    profileSource: normalizedRequest.profileSource,
    intensity: normalizedRequest.intensity,
    ...(finalSelDiag ? { selectionDiagnostics: finalSelDiag } : {}),
    ...(failureAttempt?.spaceDiagnostics
      ? { spaceDiagnostics: failureAttempt.spaceDiagnostics }
      : {}),
    ...(failureAttempt?.fallbackDiagnostics
      ? { fallbackDiagnostics: failureAttempt.fallbackDiagnostics }
      : {}),
    hardFilterReport: fallbackReport,
    reasons: [msg],
    error: msg
  };
}

function cloneUnknownPreservingShape<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(item => cloneUnknownPreservingShape(item)) as unknown as T;
  }
  const cloned: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value)) {
    if (val !== undefined) {
      cloned[key] = cloneUnknownPreservingShape(val);
    }
  }
  return cloned as T;
}

function resolveIntervalMovementForPersistence(
  mov: MetconMovementItem,
  targetVariants: readonly ExerciseVariant[]
): MetconMovementItem {
  // Snapshot-First: preserve any existing snapshot verbatim (S1-R, S1-U, or S3 — including falsy malformed S3).
  if (mov.semanticSnapshot !== undefined && mov.semanticSnapshot !== null) {
    return {
      ...mov,
      semanticSnapshot: cloneUnknownPreservingShape(mov.semanticSnapshot)
    };
  }
  // Missing snapshot (S2 on freshly generated movement): delegate to canonical ID-only builder.
  return {
    ...mov,
    semanticSnapshot: buildMetconMovementSemanticSnapshot({
      variantId: mov.variantId,
      name: mov.name,
      variants: targetVariants
    })
  };
}

function resolveValidPositiveTimeCapSec(timeCapSec: number | null): number | undefined {
  return typeof timeCapSec === 'number' &&
    Number.isFinite(timeCapSec) &&
    timeCapSec > 0
    ? timeCapSec
    : undefined;
}

function hasDeterministicIntervalDuration(
  summary: MetconIntervalDurationSummary | null | undefined
): summary is MetconIntervalDurationSummary & { prescribedDurationSec: number } {
  return (
    summary != null &&
    summary.durationEvaluability === 'evaluable' &&
    typeof summary.prescribedDurationSec === 'number' &&
    Number.isFinite(summary.prescribedDurationSec) &&
    summary.prescribedDurationSec > 0
  );
}

/**
 * Single canonical predicate aligned with `toMetconConfig()` for INTERVAL routine persistability (MCP-3-C).
 * Never promotes `timeCapSec` to `prescribedDurationSec`, never uses sentinel `0`, and always reads
 * duration from `buildIntervalExecutionPlan()`. Does NOT express live activation capability.
 */
function evaluateIntervalRoutinePersistence(params: {
  status: AnyGeneratedMetcon['status'];
  intervalSequence: MetconIntervalSequenceSpec | undefined;
  timeCapSec: number | null;
}):
  | {
      readonly isPersistableToRoutine: true;
      readonly prescribedDurationSec: number;
      readonly durationSummary: MetconIntervalDurationSummary;
      readonly validTimeCapSec: number | undefined;
      readonly persistenceBlockReason: undefined;
    }
  | {
      readonly isPersistableToRoutine: false;
      readonly prescribedDurationSec: null;
      readonly durationSummary: MetconIntervalDurationSummary | null;
      readonly validTimeCapSec: number | undefined;
      readonly persistenceBlockReason: string;
    } {
  const validTimeCapSec = resolveValidPositiveTimeCapSec(params.timeCapSec);
  if (params.status !== 'complete') {
    return {
      isPersistableToRoutine: false,
      prescribedDurationSec: null,
      durationSummary: null,
      validTimeCapSec,
      persistenceBlockReason: `Sequenza INTERVAL incompleta (stato: ${params.status}): non convertibile in MetconConfig.`
    };
  }
  if (!params.intervalSequence) {
    return {
      isPersistableToRoutine: false,
      prescribedDurationSec: null,
      durationSummary: null,
      validTimeCapSec,
      persistenceBlockReason:
        'Sequenza INTERVAL priva di intervalSequence: non convertibile in MetconConfig.'
    };
  }
  const planRes = buildIntervalExecutionPlan(params.intervalSequence);
  if (!planRes.ok) {
    const detail = planRes.errors[0] || 'sequenza INTERVAL non valida';
    return {
      isPersistableToRoutine: false,
      prescribedDurationSec: null,
      durationSummary: null,
      validTimeCapSec,
      persistenceBlockReason: `Sequenza INTERVAL non valida (${detail}): non convertibile in MetconConfig.`
    };
  }
  const summary = planRes.value.durationSummary;
  if (!hasDeterministicIntervalDuration(summary)) {
    return {
      isPersistableToRoutine: false,
      prescribedDurationSec: null,
      durationSummary: summary,
      validTimeCapSec,
      persistenceBlockReason:
        validTimeCapSec !== undefined
          ? `Sequenza INTERVAL con time cap esplicito (${validTimeCapSec}s) ma priva di durata prescritta deterministica (durationEvaluability="${summary.durationEvaluability}"): non convertibile in MetconConfig senza promuovere timeCapSec a durationSec o usare sentinel 0.`
          : `Sequenza INTERVAL priva di durata prescritta deterministica (durationEvaluability="${summary.durationEvaluability}"): non convertibile in configurazione persistibile.`
    };
  }
  return {
    isPersistableToRoutine: true,
    prescribedDurationSec: summary.prescribedDurationSec,
    durationSummary: summary,
    validTimeCapSec,
    persistenceBlockReason: undefined
  };
}

function prepareIntervalPersistencePayload(
  gen: IntervalGeneratedMetcon,
  targetVariants: readonly ExerciseVariant[],
  adapterName: 'MetconConfig' | 'MetconResultLog'
): {
  plan: IntervalExecutionPlan;
  clonedSequence: MetconIntervalSequenceSpec;
  orderedMovements: MetconMovementItem[];
  validTimeCapSec: number | undefined;
} {
  if (!gen.intervalSequence) {
    throw new Error(
      `Impossibile convertire in ${adapterName} un Metcon INTERVAL privo di intervalSequence.`
    );
  }
  const planRes = buildIntervalExecutionPlan(gen.intervalSequence);
  if (!planRes.ok) {
    const detail = planRes.errors[0] || 'sequenza INTERVAL non valida';
    throw new Error(
      `Impossibile convertire in ${adapterName} un Metcon INTERVAL con sequenza non valida: ${detail}`
    );
  }

  const orderedStations = [...gen.intervalSequence.stations].sort(
    (a, b) => a.order - b.order
  );
  const clonedStations: MetconStation[] = orderedStations.map(st => ({
    ...st,
    movements: st.movements.map(m =>
      resolveIntervalMovementForPersistence(m, targetVariants)
    )
  }));
  const clonedSequence: MetconIntervalSequenceSpec = {
    ...gen.intervalSequence,
    stations: clonedStations
  };
  // Separate movement clones so mutating top-level `movements` never mutates `intervalSequence.stations`.
  const orderedMovements: MetconMovementItem[] = clonedStations.flatMap(st =>
    st.movements.map(m =>
      m.semanticSnapshot !== undefined && m.semanticSnapshot !== null
        ? {
            ...m,
            semanticSnapshot: cloneUnknownPreservingShape(m.semanticSnapshot)
          }
        : { ...m }
    )
  );

  return {
    plan: planRes.value,
    clonedSequence,
    orderedMovements,
    validTimeCapSec: resolveValidPositiveTimeCapSec(gen.timeCapSec)
  };
}

/**
 * Converts a GeneratedMetcon (legacy or INTERVAL) to MetconResultLog for direct workout activation.
 * Does not create `intervalState`, `completionRecord`, or `activeTimerStartedAt` (runtime lifecycle only).
 */
export function toMetconResultLog(
  gen: AnyGeneratedMetcon,
  variants?: readonly ExerciseVariant[]
): MetconResultLog {
  if (gen.status !== 'complete') {
    throw new Error(
      `Impossibile convertire in MetconResultLog un Metcon incompleto (stato: ${gen.status})`
    );
  }
  const targetVariants = variants || INITIAL_EXERCISE_VARIANTS;
  if (isIntervalGeneratedMetcon(gen)) {
    const { clonedSequence, orderedMovements, validTimeCapSec } =
      prepareIntervalPersistencePayload(gen, targetVariants, 'MetconResultLog');
    return {
      title: gen.title,
      type: 'interval',
      movements: orderedMovements,
      roundsCompleted: 0,
      partialReps: 0,
      elapsedTimeSec: 0,
      sensations: '',
      instructions: gen.instructions,
      ...(validTimeCapSec !== undefined ? { timeCapSec: validTimeCapSec } : {}),
      targetRounds: clonedSequence.rounds,
      intervalSequence: clonedSequence,
      ...(gen.generationMetadata
        ? { generationMetadata: { ...gen.generationMetadata } }
        : {})
    };
  }
  return {
    title: gen.title,
    type: gen.type,
    movements: gen.allMovements.map(m => ({
      ...m,
      semanticSnapshot:
        m.semanticSnapshot ||
        buildMetconMovementSemanticSnapshot({
          variantId: m.variantId,
          name: m.name,
          variants: targetVariants
        })
    })),
    roundsCompleted: 0,
    partialReps: 0,
    elapsedTimeSec: 0,
    sensations: '',
    instructions: gen.instructions,
    timeCapSec: gen.timeCapSec,
    targetRounds: gen.targetRounds,
    emomIntervalSec: gen.emomIntervalSec,
    ...(gen.emomMode !== undefined ? { emomMode: gen.emomMode } : {}),
    ...(gen.generationMetadata
      ? { generationMetadata: { ...gen.generationMetadata } }
      : {})
  };
}

/**
 * Converts a GeneratedMetcon (legacy or INTERVAL) to MetconConfig for routine saving.
 * For INTERVAL (Strategy 1 — Strict D2 + Backup V2 unchanged): requires `isPersistableToRoutine === true`
 * AND a deterministic finite `prescribedDurationSec > 0` from `buildIntervalExecutionPlan()`; never uses
 * sentinel `0` and never conflates `timeCapSec` with `durationSec`.
 */
export function toMetconConfig(
  gen: AnyGeneratedMetcon,
  variants?: readonly ExerciseVariant[]
): MetconConfig {
  if (gen.status !== 'complete') {
    throw new Error(
      `Impossibile convertire in MetconConfig un Metcon incompleto (stato: ${gen.status})`
    );
  }
  const targetVariants = variants || INITIAL_EXERCISE_VARIANTS;
  if (isIntervalGeneratedMetcon(gen)) {
    const { plan, clonedSequence, orderedMovements, validTimeCapSec } =
      prepareIntervalPersistencePayload(gen, targetVariants, 'MetconConfig');

    if (gen.isPersistableToRoutine !== true) {
      const reason =
        gen.persistenceBlockReason ||
        'sequenza INTERVAL contrassegnata come non persistibile in routine.';
      throw new Error(
        `Impossibile convertire in MetconConfig il Metcon INTERVAL: ${reason}`
      );
    }

    const summary = plan.durationSummary;
    if (!hasDeterministicIntervalDuration(summary)) {
      if (validTimeCapSec !== undefined) {
        throw new Error(
          `Impossibile convertire in MetconConfig il Metcon INTERVAL: la sequenza possiede un time cap esplicito (${validTimeCapSec}s) ma nessuna durata prescritta deterministica (durationEvaluability="${summary.durationEvaluability}"). Il contratto corrente vieta sentinel 0 e conflazione tra timeCapSec e durationSec.`
        );
      }
      throw new Error(
        `Impossibile convertire in MetconConfig il Metcon INTERVAL: durata prescritta non deterministica (durationEvaluability="${summary.durationEvaluability}").`
      );
    }

    const prescribedDurationSec = summary.prescribedDurationSec;

    return {
      id: gen.id,
      title: gen.title,
      type: 'interval',
      durationSec: prescribedDurationSec,
      targetRounds: clonedSequence.rounds,
      ...(validTimeCapSec !== undefined ? { timeCapSec: validTimeCapSec } : {}),
      intervalSequence: clonedSequence,
      movements: orderedMovements,
      instructions: gen.instructions,
      ...(gen.generationMetadata
        ? { generationMetadata: { ...gen.generationMetadata } }
        : {})
    };
  }
  return {
    id: gen.id,
    title: gen.title,
    type: gen.type,
    durationSec: gen.timeCapSec,
    targetRounds: gen.targetRounds,
    timeCapSec: gen.timeCapSec,
    emomIntervalSec: gen.emomIntervalSec,
    ...(gen.emomMode !== undefined ? { emomMode: gen.emomMode } : {}),
    movements: gen.allMovements.map(m => ({
      ...m,
      semanticSnapshot:
        m.semanticSnapshot ||
        buildMetconMovementSemanticSnapshot({
          variantId: m.variantId,
          name: m.name,
          variants: targetVariants
        })
    })),
    instructions: gen.instructions,
    ...(gen.generationMetadata
      ? { generationMetadata: { ...gen.generationMetadata } }
      : {})
  };
}
