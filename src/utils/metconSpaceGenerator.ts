import type { MetconConstraintSet } from '../types/metconEngine';
import type {
  ExerciseVariant,
  MetconEquipmentRequirementGroup,
  MetconExerciseMetadata,
  MetconPrescriptionRange,
} from '../types/workout';
import { normalizeRedundancyGroup } from './metconCatalog';
import type { MetconCandidate } from './metconCandidateAdapter';
import {
  evaluateMetconCandidateHardPolicy,
  resolveHardFilterPolicyFromConstraints,
  type ResolvedMetconHardPolicy,
} from './metconHardFilter';
import { METCON_MAX_TOTAL_MOVEMENTS } from './metconProfiles';
import { createMulberry32Prng, hashSeedToUint32 } from './metconSeed';

export type MetconCardioStructuralPolicy =
  | 'required'
  | 'prohibited'
  | 'optional'
  | 'prefer_if_available';

export interface CandidateTuple {
  readonly functionals: readonly MetconCandidate[];
  readonly cardios: readonly MetconCandidate[];
  /**
   * Read-only compatibility projection derived strictly from `cardios`:
   * returns `cardios[0]` only when `cardios.length === 1`, otherwise `undefined`.
   */
  readonly cardio?: MetconCandidate;
}

export interface MetconSpaceGeneratorOptions {
  readonly cardioPolicy?: MetconCardioStructuralPolicy;
  readonly excludedVariantIds?: readonly string[];
  readonly excludedRedundancyGroups?: readonly string[];
  readonly maxFunctionalPoolSize?: number;
  readonly maxCardioPoolSize?: number;
  readonly maxTuples?: number;
  readonly maxExplorationSteps?: number;
  readonly seed?: string;
  readonly freezeTuples?: boolean;
  readonly allowZeroFunctionals?: boolean;
}

export interface GenerateMetconSpaceParams {
  readonly functionalCandidates: readonly MetconCandidate[];
  readonly cardioCandidates: readonly MetconCandidate[];
  readonly targetFunctionalCount: number;
  readonly targetCardioCount?: number;
  readonly constraints?: MetconConstraintSet | null;
  readonly options?: MetconSpaceGeneratorOptions;
}

export const METCON_SPACE_MAX_TUPLES = 2400 as const;

export type MetconSpaceInfeasibleReason =
  | 'invalid_functional_count'
  | 'invalid_cardio_count'
  | 'zero_functionals_not_allowed'
  | 'zero_total_movements'
  | 'total_movements_exceeds_max'
  | 'cardio_policy_conflict'
  | 'insufficient_functional_candidates'
  | 'insufficient_cardio_candidates'
  | 'no_compatible_combination';

export interface MetconSpaceGenerationDiagnostics {
  readonly initialFunctionalCount: number;
  readonly initialCardioCount: number;
  readonly candidatesRejectedByConstraints: number;
  readonly boundedFunctionalPoolCount: number;
  readonly boundedCardioPoolCount: number;
  readonly maxExplorationBudget: number | null;
  readonly explorationSteps: number;
  readonly dfsNodesVisited: number;
  readonly functionalCombinationsEvaluated: number;
  readonly cardioCompatibilityChecks: number;
  readonly tupleEmissionAttempts: number;
  readonly tuplesDiscardedByConstraintsOrRedundancy: number;
  readonly tuplesEmitted: number;
  readonly maxTuplesBudget: number | null;
  readonly explorationBudgetExhausted: boolean;
  readonly tupleBudgetExhausted: boolean;
  readonly stoppedEarly: boolean;
  readonly requestInfeasible: boolean;
  readonly infeasibleReason: MetconSpaceInfeasibleReason | null;
}

export interface GenerateMetconSpaceResult {
  readonly tuples: readonly CandidateTuple[];
  readonly diagnostics: MetconSpaceGenerationDiagnostics;
}

function compareAsciiStrings(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function compareCandidatesByVariantId(a: MetconCandidate, b: MetconCandidate): number {
  return compareAsciiStrings(a.variantId, b.variantId);
}

function getCandidateRedundancyGroup(candidate: MetconCandidate): string | null {
  return normalizeRedundancyGroup(
    candidate.metadata?.redundancyGroup ??
      candidate.variant?.metconMetadata?.redundancyGroup
  );
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function arePrimitiveValuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a === 'number' && typeof b === 'number' && Number.isNaN(a) && Number.isNaN(b)) {
    return true;
  }
  return false;
}

/**
 * Produces a deterministic, collision-free, type-tagged string representation of an arbitrary value.
 * - Object keys with `undefined` values are omitted and remaining keys are sorted ASCII-wise
 *   when `preserveObjectKeyOrderAndUndefined === false`.
 * - When `preserveObjectKeyOrderAndUndefined === true`, exact own key insertion order and
 *   explicit `undefined` own properties are preserved as a concrete tie-breaker.
 * - Never mutates inputs.
 */
function serializeValueDeterministically(
  value: unknown,
  preserveObjectKeyOrderAndUndefined: boolean,
  seen: WeakSet<object> = new WeakSet()
): string {
  if (value === undefined) return 'u';
  if (value === null) return 'n';
  if (typeof value === 'boolean') return value ? 'b:1' : 'b:0';
  if (typeof value === 'number') {
    if (Number.isNaN(value)) return 'd:NaN';
    if (Object.is(value, -0)) return 'd:-0';
    return `d:${String(value)}`;
  }
  if (typeof value === 'string') return `s:${JSON.stringify(value)}`;
  if (typeof value === 'bigint') return `bi:${value.toString()}`;
  if (typeof value === 'symbol') return `sym:${String(value)}`;
  if (typeof value === 'function') return `fn:${value.name}`;

  if (typeof value === 'object') {
    if (seen.has(value)) return 'ref:cycle';
    seen.add(value);
    try {
      if (Array.isArray(value)) {
        const parts: string[] = [];
        for (let i = 0; i < value.length; i++) {
          const hasIdx = Object.prototype.hasOwnProperty.call(value, i);
          parts.push(
            hasIdx
              ? serializeValueDeterministically(
                  value[i],
                  preserveObjectKeyOrderAndUndefined,
                  seen
                )
              : 'hole'
          );
        }
        return `a:[${parts.join(',')}]`;
      }

      const obj = value as Record<string, unknown>;
      const rawKeys = Object.keys(obj);
      const keys = preserveObjectKeyOrderAndUndefined
        ? rawKeys
        : rawKeys.filter(k => obj[k] !== undefined).sort(compareAsciiStrings);

      const entries = keys.map(
        k =>
          `${JSON.stringify(k)}:${serializeValueDeterministically(
            obj[k],
            preserveObjectKeyOrderAndUndefined,
            seen
          )}`
      );
      return `o:{${entries.join(',')}}`;
    } finally {
      seen.delete(value);
    }
  }

  return `other:${String(value)}`;
}

function areUnknownValuesStructurallyEqual(a: unknown, b: unknown): boolean {
  if (arePrimitiveValuesEqual(a, b)) return true;
  if (a === undefined || b === undefined || a === null || b === null) return false;
  if (typeof a !== typeof b) return false;

  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b)) return false;
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!areUnknownValuesStructurallyEqual(a[i], b[i])) return false;
    }
    return true;
  }

  if (isPlainObject(a) && isPlainObject(b)) {
    const keysA = Object.keys(a).filter(k => a[k] !== undefined).sort(compareAsciiStrings);
    const keysB = Object.keys(b).filter(k => b[k] !== undefined).sort(compareAsciiStrings);
    if (keysA.length !== keysB.length) return false;
    for (let i = 0; i < keysA.length; i++) {
      const key = keysA[i];
      if (key !== keysB[i]) return false;
      if (!areUnknownValuesStructurallyEqual(a[key], b[key])) return false;
    }
    return true;
  }

  return false;
}

/**
 * Compares unordered collections (e.g. secondaryPatterns, secondaryMuscles,
 * eligibilityRestrictions, allowedFormats, environmentRequirements).
 * Strictly distinguishes `undefined`, `null`, `[]`, and non-empty arrays.
 * Preserves element multiplicity (no silent deduplication of malformed duplicates).
 */
function areUnorderedArraysEquivalent(a: unknown, b: unknown): boolean {
  if (a === undefined && b === undefined) return true;
  if (a === undefined || b === undefined) return false;
  if (a === null && b === null) return true;
  if (a === null || b === null) return false;
  if (!Array.isArray(a) || !Array.isArray(b)) {
    return areUnknownValuesStructurallyEqual(a, b);
  }
  if (a.length !== b.length) return false;

  const normA = a
    .map(item => serializeValueDeterministically(item, false))
    .sort(compareAsciiStrings);
  const normB = b
    .map(item => serializeValueDeterministically(item, false))
    .sort(compareAsciiStrings);

  for (let i = 0; i < normA.length; i++) {
    if (normA[i] !== normB[i]) return false;
  }
  return true;
}

/**
 * Compares `prescriptions` collections as unordered sets of prescription range objects.
 * Strictly distinguishes `undefined`, `null`, `[]`, and compares all fields of each entry
 * (`unit`, `min`, `max`, plus any unexpected runtime fields) without key-order sensitivity.
 */
function arePrescriptionsEquivalent(
  a: readonly MetconPrescriptionRange[] | undefined | null,
  b: readonly MetconPrescriptionRange[] | undefined | null
): boolean {
  return areUnorderedArraysEquivalent(a, b);
}

/**
 * Compares `equipmentRequirements` with true OR-of-AND semantics:
 * - Outer array is an unordered collection of alternative groups (OR).
 * - Each inner group is an unordered collection of required equipment tokens (AND).
 * - Strictly distinguishes `undefined`, `null`, `[]`, `[[]]`, and non-array runtime entries.
 */
function areEquipmentReqsEquivalent(
  a: readonly MetconEquipmentRequirementGroup[] | undefined | null,
  b: readonly MetconEquipmentRequirementGroup[] | undefined | null
): boolean {
  if (a === undefined && b === undefined) return true;
  if (a === undefined || b === undefined) return false;
  if (a === null && b === null) return true;
  if (a === null || b === null) return false;
  if (!Array.isArray(a) || !Array.isArray(b)) {
    return areUnknownValuesStructurallyEqual(a, b);
  }
  if (a.length !== b.length) return false;

  const serializeGroup = (group: unknown): string => {
    if (!Array.isArray(group)) {
      return `raw:${serializeValueDeterministically(group, false)}`;
    }
    const sortedTokens = group
      .map(token => serializeValueDeterministically(token, false))
      .sort(compareAsciiStrings);
    return `group:[${sortedTokens.join(',')}]`;
  };

  const normA = a.map(serializeGroup).sort(compareAsciiStrings);
  const normB = b.map(serializeGroup).sort(compareAsciiStrings);

  for (let i = 0; i < normA.length; i++) {
    if (normA[i] !== normB[i]) return false;
  }
  return true;
}

const KNOWN_METADATA_KEYS: ReadonlySet<string> = new Set([
  'jointImpact',
  'lumbarLoad',
  'axialLoad',
  'technicalComplexity',
  'eligibility',
  'eligibilityRestrictions',
  'allowedFormats',
  'eligibilityNotes',
  'prescriptions',
  'loadMode',
  'equipmentRequirements',
  'environmentRequirements',
  'redundancyGroup',
  'laterality',
]);

function haveExtraKeysConflict(
  a: Record<string, unknown>,
  b: Record<string, unknown>,
  knownKeys: ReadonlySet<string>
): boolean {
  const extraA = Object.keys(a)
    .filter(k => !knownKeys.has(k) && a[k] !== undefined)
    .sort(compareAsciiStrings);
  const extraB = Object.keys(b)
    .filter(k => !knownKeys.has(k) && b[k] !== undefined)
    .sort(compareAsciiStrings);

  if (extraA.length !== extraB.length) return true;
  for (let i = 0; i < extraA.length; i++) {
    const key = extraA[i];
    if (key !== extraB[i]) return true;
    if (!areUnknownValuesStructurallyEqual(a[key], b[key])) return true;
  }
  return false;
}

/**
 * Compares all 13 properties of `MetconExerciseMetadata`, strictly distinguishing
 * `undefined`, `null`, `''`, and `[]`.
 */
function areMetadataEquivalent(
  metaA: MetconExerciseMetadata | undefined | null,
  metaB: MetconExerciseMetadata | undefined | null
): boolean {
  if (metaA === undefined && metaB === undefined) return true;
  if (metaA === undefined || metaB === undefined) return false;
  if (metaA === null && metaB === null) return true;
  if (metaA === null || metaB === null) return false;
  if (!isPlainObject(metaA) || !isPlainObject(metaB)) {
    return areUnknownValuesStructurallyEqual(metaA, metaB);
  }

  if (!arePrimitiveValuesEqual(metaA.jointImpact, metaB.jointImpact)) return false;
  if (!arePrimitiveValuesEqual(metaA.lumbarLoad, metaB.lumbarLoad)) return false;
  if (!arePrimitiveValuesEqual(metaA.axialLoad, metaB.axialLoad)) return false;
  if (!arePrimitiveValuesEqual(metaA.technicalComplexity, metaB.technicalComplexity)) return false;
  if (!arePrimitiveValuesEqual(metaA.eligibility, metaB.eligibility)) return false;
  if (!arePrimitiveValuesEqual(metaA.loadMode, metaB.loadMode)) return false;
  if (!arePrimitiveValuesEqual(metaA.eligibilityNotes, metaB.eligibilityNotes)) return false;
  if (!arePrimitiveValuesEqual(metaA.redundancyGroup, metaB.redundancyGroup)) return false;
  if (!arePrimitiveValuesEqual(metaA.laterality, metaB.laterality)) return false;

  if (!areUnorderedArraysEquivalent(metaA.eligibilityRestrictions, metaB.eligibilityRestrictions)) {
    return false;
  }
  if (!areUnorderedArraysEquivalent(metaA.allowedFormats, metaB.allowedFormats)) return false;
  if (!areUnorderedArraysEquivalent(metaA.environmentRequirements, metaB.environmentRequirements)) {
    return false;
  }
  if (!arePrescriptionsEquivalent(metaA.prescriptions, metaB.prescriptions)) return false;
  if (!areEquipmentReqsEquivalent(metaA.equipmentRequirements, metaB.equipmentRequirements)) {
    return false;
  }

  if (
    haveExtraKeysConflict(
      metaA as unknown as Record<string, unknown>,
      metaB as unknown as Record<string, unknown>,
      KNOWN_METADATA_KEYS
    )
  ) {
    return false;
  }

  return true;
}

const KNOWN_VARIANT_KEYS: ReadonlySet<string> = new Set([
  'id',
  'name',
  'parentPattern',
  'category',
  'muscleGroup',
  'equipment',
  'defaultUnit',
  'progressionRule',
  'suggestedStepKg',
  'isDefaultInPdf',
  'notes',
  'isArchived',
  'archivedAt',
  'primaryPattern',
  'secondaryPatterns',
  'secondaryMuscles',
  'metconMetadata',
]);

/**
 * Compares all 17 properties of `ExerciseVariant`, strictly distinguishing
 * `undefined`, `null`, `''`, and `[]`.
 */
function areVariantsEquivalent(
  varA: ExerciseVariant | undefined | null,
  varB: ExerciseVariant | undefined | null
): boolean {
  if (varA === undefined && varB === undefined) return true;
  if (varA === undefined || varB === undefined) return false;
  if (varA === null && varB === null) return true;
  if (varA === null || varB === null) return false;
  if (!isPlainObject(varA) || !isPlainObject(varB)) {
    return areUnknownValuesStructurallyEqual(varA, varB);
  }

  if (!arePrimitiveValuesEqual(varA.id, varB.id)) return false;
  if (!arePrimitiveValuesEqual(varA.name, varB.name)) return false;
  if (!arePrimitiveValuesEqual(varA.parentPattern, varB.parentPattern)) return false;
  if (!arePrimitiveValuesEqual(varA.category, varB.category)) return false;
  if (!arePrimitiveValuesEqual(varA.muscleGroup, varB.muscleGroup)) return false;
  if (!arePrimitiveValuesEqual(varA.equipment, varB.equipment)) return false;
  if (!arePrimitiveValuesEqual(varA.defaultUnit, varB.defaultUnit)) return false;
  if (!arePrimitiveValuesEqual(varA.progressionRule, varB.progressionRule)) return false;
  if (!arePrimitiveValuesEqual(varA.suggestedStepKg, varB.suggestedStepKg)) return false;
  if (!arePrimitiveValuesEqual(varA.isDefaultInPdf, varB.isDefaultInPdf)) return false;
  if (!arePrimitiveValuesEqual(varA.notes, varB.notes)) return false;
  if (!arePrimitiveValuesEqual(varA.isArchived, varB.isArchived)) return false;
  if (!arePrimitiveValuesEqual(varA.archivedAt, varB.archivedAt)) return false;
  if (!arePrimitiveValuesEqual(varA.primaryPattern, varB.primaryPattern)) return false;

  if (!areUnorderedArraysEquivalent(varA.secondaryPatterns, varB.secondaryPatterns)) return false;
  if (!areUnorderedArraysEquivalent(varA.secondaryMuscles, varB.secondaryMuscles)) return false;
  if (!areMetadataEquivalent(varA.metconMetadata, varB.metconMetadata)) return false;

  if (
    haveExtraKeysConflict(
      varA as unknown as Record<string, unknown>,
      varB as unknown as Record<string, unknown>,
      KNOWN_VARIANT_KEYS
    )
  ) {
    return false;
  }

  return true;
}

const KNOWN_CANDIDATE_KEYS: ReadonlySet<string> = new Set([
  'variantId',
  'name',
  'category',
  'equipment',
  'primaryPattern',
  'secondaryPatterns',
  'primaryMuscleGroup',
  'secondaryMuscles',
  'prescriptions',
  'isBodyweight',
  'isCardio',
  'allowedFormats',
  'metadata',
  'variant',
  'defaultWeightKg',
  'note',
]);

/**
 * Checks whether two candidates with the same variantId have strictly equivalent domain representations.
 * Examines every attribute of `MetconCandidate`, `MetconExerciseMetadata`, and `ExerciseVariant`
 * that can influence selection, prescriptions, scoring, eligibility, execution, or downstream behavior.
 * Unordered collections (e.g. secondaryPatterns, secondaryMuscles, prescriptions, equipmentRequirements)
 * are compared independently of element order while strictly distinguishing `undefined`, `null`, and `[]`.
 */
function areCandidatesEquivalent(a: MetconCandidate, b: MetconCandidate): boolean {
  if (!arePrimitiveValuesEqual(a.variantId, b.variantId)) return false;
  if (!arePrimitiveValuesEqual(a.name, b.name)) return false;
  if (!arePrimitiveValuesEqual(a.category, b.category)) return false;
  if (!arePrimitiveValuesEqual(a.equipment, b.equipment)) return false;
  if (!arePrimitiveValuesEqual(a.isBodyweight, b.isBodyweight)) return false;
  if (!arePrimitiveValuesEqual(a.isCardio, b.isCardio)) return false;
  if (!arePrimitiveValuesEqual(a.primaryPattern, b.primaryPattern)) return false;
  if (!arePrimitiveValuesEqual(a.primaryMuscleGroup, b.primaryMuscleGroup)) return false;
  if (!arePrimitiveValuesEqual(a.defaultWeightKg, b.defaultWeightKg)) return false;
  if (!arePrimitiveValuesEqual(a.note, b.note)) return false;

  if (!areUnorderedArraysEquivalent(a.secondaryPatterns, b.secondaryPatterns)) return false;
  if (!areUnorderedArraysEquivalent(a.secondaryMuscles, b.secondaryMuscles)) return false;
  if (!arePrescriptionsEquivalent(a.prescriptions, b.prescriptions)) return false;
  if (!areUnorderedArraysEquivalent(a.allowedFormats, b.allowedFormats)) return false;

  if (!areMetadataEquivalent(a.metadata, b.metadata)) return false;
  if (!areVariantsEquivalent(a.variant, b.variant)) return false;

  if (
    haveExtraKeysConflict(
      a as unknown as Record<string, unknown>,
      b as unknown as Record<string, unknown>,
      KNOWN_CANDIDATE_KEYS
    )
  ) {
    return false;
  }

  return true;
}

/**
 * Selects a single concrete representative from a group of semantically equivalent candidates
 * in a way that is 100% independent of input array order and never mutates any candidate or array.
 */
function selectDeterministicRepresentative(
  equivalentCandidates: readonly MetconCandidate[]
): MetconCandidate {
  let best = equivalentCandidates[0];
  let bestPrimaryKey = serializeValueDeterministically(best, false);
  let bestSecondaryKey: string | null = null;

  for (let i = 1; i < equivalentCandidates.length; i++) {
    const current = equivalentCandidates[i];
    const currentPrimaryKey = serializeValueDeterministically(current, false);
    const primaryCmp = compareAsciiStrings(currentPrimaryKey, bestPrimaryKey);

    if (primaryCmp < 0) {
      best = current;
      bestPrimaryKey = currentPrimaryKey;
      bestSecondaryKey = null;
    } else if (primaryCmp === 0) {
      if (bestSecondaryKey === null) {
        bestSecondaryKey = serializeValueDeterministically(best, true);
      }
      const currentSecondaryKey = serializeValueDeterministically(current, true);
      if (compareAsciiStrings(currentSecondaryKey, bestSecondaryKey) < 0) {
        best = current;
        bestSecondaryKey = currentSecondaryKey;
      }
    }
  }

  return best;
}

/**
 * Deterministically deduplicates candidate objects sharing the same variantId.
 * - If all duplicates are semantically equivalent, selects one concrete representative
 *   deterministically (independent of input order, without mutating inputs).
 * - If duplicates have even a single semantically relevant difference, excludes the variantId completely.
 * The operation is 100% independent of input array ordering.
 */
function deduplicateCandidatePool(
  candidates: readonly MetconCandidate[]
): readonly MetconCandidate[] {
  const groups = new Map<string, MetconCandidate[]>();
  for (const c of candidates) {
    if (!c || typeof c.variantId !== 'string') continue;
    const list = groups.get(c.variantId);
    if (!list) {
      groups.set(c.variantId, [c]);
    } else {
      list.push(c);
    }
  }

  const result: MetconCandidate[] = [];
  const sortedIds = Array.from(groups.keys()).sort(compareAsciiStrings);

  for (const id of sortedIds) {
    const list = groups.get(id)!;
    if (list.length === 1) {
      result.push(list[0]);
    } else {
      const first = list[0];
      const allEquivalent = list.slice(1).every(item => areCandidatesEquivalent(first, item));
      if (allEquivalent) {
        result.push(selectDeterministicRepresentative(list));
      }
      // If conflicting, the variantId is excluded completely (avoids arbitrary selection based on array order)
    }
  }

  return Object.freeze(result);
}

/**
 * Checks candidate against the unified fail-closed hard policy from `metconHardFilter.ts`.
 * Direct callers cannot bypass eligibility, restrictions, inventory, format, or metadata
 * integrity checks even when invoking `metconSpaceGenerator` without prior Hard Filter runs.
 */
function isCandidateCompatibleWithConstraints(
  candidate: MetconCandidate,
  hardPolicy: ResolvedMetconHardPolicy,
  excludedVariantIdsSet: ReadonlySet<string>
): boolean {
  if (!candidate || excludedVariantIdsSet.has(candidate.variantId)) {
    return false;
  }

  return evaluateMetconCandidateHardPolicy(candidate, hardPolicy).admitted;
}

/**
 * Resolves effective cardio structural policy from explicit options or `MetconConstraintSet`.
 * - Explicit `options.cardioPolicy` always wins.
 * - Profile `profile_cyclic_cardio` soft preference maps:
 *   - `role === 'optional' || prefersCyclicCardio === false` -> `'optional'`
 *   - `role === 'core' || role === 'complementary' || prefersCyclicCardio === true` -> `'prefer_if_available'`
 * - Otherwise (no profile preference): `'optional'`.
 */
export function resolveCardioPolicy(
  constraints: MetconConstraintSet | null | undefined,
  options?: Pick<MetconSpaceGeneratorOptions, 'cardioPolicy'>
): MetconCardioStructuralPolicy {
  if (options?.cardioPolicy) {
    return options.cardioPolicy;
  }

  const cyclicPref = constraints?.softPreferences?.find(
    p => p.kind === 'profile_cyclic_cardio'
  );
  if (
    cyclicPref &&
    typeof cyclicPref.target === 'object' &&
    cyclicPref.target !== null &&
    !Array.isArray(cyclicPref.target)
  ) {
    const target = cyclicPref.target as Readonly<Record<string, string | boolean | null>>;
    if (target.role === 'optional' || target.prefersCyclicCardio === false) {
      return 'optional';
    }
    if (
      target.role === 'core' ||
      target.role === 'complementary' ||
      target.prefersCyclicCardio === true
    ) {
      return 'prefer_if_available';
    }
  }

  return 'optional';
}

function shuffleDeterministicWithSeed<T>(items: readonly T[], seed: string): T[] {
  const copy = [...items];
  const prng = createMulberry32Prng(hashSeedToUint32(seed));
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.floor(prng() * (i + 1)));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Orders candidates in deterministic, seeded, pattern-stratified round-robin order
 * prioritizing distinct redundancyGroups first. Used both for bounded pool reduction
 * and incremental DFS exploration ordering under finite `maxTuples` budgets.
 * Always expects `sortedCandidates` already canonically sorted by `variantId`.
 */
function buildStratifiedSearchOrder(
  sortedCandidates: readonly MetconCandidate[],
  maxSize: number | undefined,
  seed: string,
  poolTag: string
): MetconCandidate[] {
  if (sortedCandidates.length === 0) return [];

  const effectiveLimit =
    maxSize !== undefined && Number.isInteger(maxSize) && maxSize > 0
      ? Math.min(sortedCandidates.length, maxSize)
      : sortedCandidates.length;

  const byPattern = new Map<string, MetconCandidate[]>();
  for (const cand of sortedCandidates) {
    const key = cand.primaryPattern || 'unknown';
    const list = byPattern.get(key);
    if (!list) {
      byPattern.set(key, [cand]);
    } else {
      list.push(cand);
    }
  }

  const patternKeys = Array.from(byPattern.keys()).sort(compareAsciiStrings);
  const shuffledByPattern = new Map<string, MetconCandidate[]>();
  for (const key of patternKeys) {
    shuffledByPattern.set(
      key,
      shuffleDeterministicWithSeed(byPattern.get(key)!, `${seed}::${poolTag}::${key}`)
    );
  }

  const orderedKeys = shuffleDeterministicWithSeed(
    patternKeys,
    `${seed}::${poolTag}::patterns`
  );

  const selected: MetconCandidate[] = [];
  const pickedIds = new Set<string>();
  const seenGroups = new Set<string>();

  // Pass 1: diversify across BOTH primaryPattern AND distinct redundancyGroups
  // so bounded pools maximize combinatorially valid combinations without unbounded retry.
  let pass1Progress = true;
  while (selected.length < effectiveLimit && pass1Progress) {
    pass1Progress = false;
    for (const key of orderedKeys) {
      if (selected.length >= effectiveLimit) break;
      const bucket = shuffledByPattern.get(key)!;
      const candidate = bucket.find(c => {
        if (pickedIds.has(c.variantId)) return false;
        const rg = getCandidateRedundancyGroup(c);
        return rg === null || !seenGroups.has(rg);
      });
      if (candidate) {
        selected.push(candidate);
        pickedIds.add(candidate.variantId);
        const rg = getCandidateRedundancyGroup(candidate);
        if (rg !== null) {
          seenGroups.add(rg);
        }
        pass1Progress = true;
      }
    }
  }

  // Pass 2: fill remaining capacity up to effectiveLimit in pattern round-robin order
  let round = 0;
  let pass2Progress = true;
  while (selected.length < effectiveLimit && pass2Progress) {
    pass2Progress = false;
    for (const key of orderedKeys) {
      if (selected.length >= effectiveLimit) break;
      const bucket = shuffledByPattern.get(key)!;
      while (round < bucket.length && pickedIds.has(bucket[round].variantId)) {
        round++;
      }
      if (round < bucket.length) {
        selected.push(bucket[round]);
        pickedIds.add(bucket[round].variantId);
        pass2Progress = true;
      }
    }
    round++;
  }

  return selected;
}

function makeTuple(
  functionals: readonly MetconCandidate[],
  cardios: readonly MetconCandidate[],
  freezeTuples: boolean
): CandidateTuple {
  const canonicalFunctionals = [...functionals].sort(compareCandidatesByVariantId);
  const canonicalCardios = [...cardios].sort(compareCandidatesByVariantId);

  const tupleObj = {
    functionals: freezeTuples ? Object.freeze(canonicalFunctionals) : canonicalFunctionals,
    cardios: freezeTuples ? Object.freeze(canonicalCardios) : canonicalCardios,
  } as {
    readonly functionals: readonly MetconCandidate[];
    readonly cardios: readonly MetconCandidate[];
    readonly cardio?: MetconCandidate;
  };

  // Single source of truth: `cardio` is a read-only projection strictly derived from `cardios`.
  Object.defineProperty(tupleObj, 'cardio', {
    enumerable: true,
    configurable: false,
    get() {
      return tupleObj.cardios.length === 1 ? tupleObj.cardios[0] : undefined;
    },
  });

  return freezeTuples ? Object.freeze(tupleObj) : tupleObj;
}

function computeBinomialCoefficient(n: number, r: number): number {
  if (r < 0 || r > n) return 0;
  if (r === 0 || r === n) return 1;
  const k = Math.min(r, n - r);
  let result = 1;
  for (let i = 1; i <= k; i++) {
    result = Math.floor((result * (n - i + 1)) / i);
  }
  return result;
}

/**
 * Computes a deterministic, machine-independent exploration step budget derived
 * strictly from explicit pool sizes, arity `k`, optional `targetCardioCount`,
 * cardio policy, and tuple cap `T`.
 *
 * When `targetCardioCount === undefined`, preserves the exact legacy mono-cardio formula:
 * - Let `F = boundedFunctionalPoolSize`, `k = targetFunctionalCount`, `C = boundedCardioPoolSize`.
 * - Nominal cardio checks per leaf: `0` if `prohibited`, else `C`.
 * - Nominal tuple emission attempts per leaf: `1` if `prohibited`, `max(1, C)` if `required`, else `C + 1`.
 * - Minimum leaves required to fill tuple budget `T`: `L = ceil(T / emitAttemptsPerLeaf)`.
 * - Exact upper bound on internal DFS prefix nodes: `sum_{d=0}^{k-1} C(F, d)`.
 * - Total step budget: `(min(maxInternalNodes, L * k) + L) + L * (1 + cardioChecksPerLeaf + emitAttemptsPerLeaf)`.
 *
 * When `targetCardioCount` is explicitly provided (`c >= 0`), extends the exact combinatorial
 * derivation to `c`-ary cardio selection (`C(C, c)` combinations and `sum_{d=0}^{c} C(C, d)` cardio DFS nodes).
 */
export function computeMaxExplorationBudget(params: {
  readonly boundedFunctionalPoolSize: number;
  readonly targetFunctionalCount: number;
  readonly boundedCardioPoolSize: number;
  readonly targetCardioCount?: number;
  readonly cardioPolicy: MetconCardioStructuralPolicy;
  readonly maxTuplesBudget: number | null;
  readonly explicitMaxExplorationSteps?: number;
}): number | null {
  const {
    boundedFunctionalPoolSize: F,
    targetFunctionalCount: k,
    boundedCardioPoolSize: C,
    targetCardioCount,
    cardioPolicy,
    maxTuplesBudget: T,
    explicitMaxExplorationSteps,
  } = params;

  if (
    explicitMaxExplorationSteps !== undefined &&
    Number.isInteger(explicitMaxExplorationSteps) &&
    explicitMaxExplorationSteps > 0
  ) {
    return explicitMaxExplorationSteps;
  }

  if (targetCardioCount !== undefined) {
    const effectiveT =
      T !== null && Number.isInteger(T) && T > 0
        ? Math.min(T, METCON_SPACE_MAX_TUPLES)
        : METCON_SPACE_MAX_TUPLES;
    const c = targetCardioCount;
    const cardioChecksPerLeaf = c === 0 ? 0 : C;
    const cardioCombos = c === 0 ? 1 : computeBinomialCoefficient(C, c);
    const emitAttemptsPerLeaf = Math.max(1, cardioCombos);

    let cardioNodesPerLeaf = 0;
    if (c > 0) {
      for (let d = 0; d <= c && d <= C; d++) {
        cardioNodesPerLeaf += computeBinomialCoefficient(C, d);
      }
    }

    const minLeavesForT = k === 0 ? 1 : Math.ceil(effectiveT / emitAttemptsPerLeaf);

    let maxFnDfsNodes = 1;
    if (k > 0) {
      let maxInternalFnNodes = 1; // root backtrack(0)
      let binom = 1;
      for (let d = 1; d < k && d <= F; d++) {
        binom = Math.floor((binom * (F - d + 1)) / d);
        maxInternalFnNodes += binom;
      }
      maxFnDfsNodes = Math.min(maxInternalFnNodes, minLeavesForT * k) + minLeavesForT;
    }

    const opsPerLeaf =
      1 + cardioChecksPerLeaf + cardioNodesPerLeaf + emitAttemptsPerLeaf;

    return maxFnDfsNodes + minLeavesForT * opsPerLeaf;
  }

  if (T === null) {
    return null;
  }

  const cardioChecksPerLeaf = cardioPolicy === 'prohibited' ? 0 : C;
  const emitAttemptsPerLeaf =
    cardioPolicy === 'prohibited'
      ? 1
      : cardioPolicy === 'required'
        ? Math.max(1, C)
        : C + 1;

  const minLeavesForT = Math.ceil(T / emitAttemptsPerLeaf);

  let maxInternalNodes = 1; // root backtrack(0)
  let binom = 1;
  for (let d = 1; d < k && d <= F; d++) {
    binom = Math.floor((binom * (F - d + 1)) / d);
    maxInternalNodes += binom;
  }

  const maxDfsNodes = Math.min(maxInternalNodes, minLeavesForT * k) + minLeavesForT;
  const opsPerLeaf = 1 + cardioChecksPerLeaf + emitAttemptsPerLeaf;

  return maxDfsNodes + minLeavesForT * opsPerLeaf;
}

/**
 * Pure incremental generator of pruned candidate tuples with explicit space diagnostics.
 *
 * Guarantees:
 * - Zero intermediate full-space materialization (`functionalCombinations` and post-hoc truncation eliminated).
 * - True incremental tuple budget (`maxTuples`) AND exploration budget (`maxExplorationBudget`)
 *   enforced across DFS nodes visited, leaf combinations evaluated, cardio compatibility checks,
 *   and tuple emission attempts. Stops immediately even when 0 tuples have been emitted.
 * - Structural tuple invariants:
 *   1. Zero duplicate variantIds within any tuple (across functionals and cardios).
 *   2. At most 1 candidate per redundancyGroup within any tuple (across functionals and cardios).
 *   3. Exact functional count matches targetFunctionalCount (never relaxed).
 *   4. When targetCardioCount is specified, exact cardio count matches targetCardioCount (never relaxed)
 *      and total movements <= METCON_MAX_TOTAL_MOVEMENTS (6).
 *   5. Each emitted `tuple.functionals` and `tuple.cardios` is canonically sorted by `variantId`.
 *   6. `tuple.cardio` is a strict read-only compatibility projection when `cardios.length === 1`.
 *   7. Cardio structural policy respected (`required`, `prohibited`, `optional`, `prefer_if_available`).
 * - Deterministic, input-order-independent deduplication & redundancy-aware stratified pool bounding.
 * - Zero input mutations, zero Math.random(), zero timestamps, zero global state.
 */
export function generateCandidateSpaceWithDiagnostics(
  params: GenerateMetconSpaceParams
): GenerateMetconSpaceResult {
  const {
    functionalCandidates,
    cardioCandidates,
    targetFunctionalCount,
    targetCardioCount,
    constraints,
    options,
  } = params;

  const freezeTuples = options?.freezeTuples ?? true;
  const initialFunctionalCount = functionalCandidates.length;
  const initialCardioCount = cardioCandidates.length;
  const isMultiCardioMode = targetCardioCount !== undefined;
  const rawMaxTuples = options?.maxTuples;
  const parsedPositiveMaxTuples: number | null =
    rawMaxTuples !== undefined && Number.isInteger(rawMaxTuples) && rawMaxTuples > 0
      ? rawMaxTuples
      : null;
  const maxTuplesBudget: number | null = isMultiCardioMode
    ? Math.min(parsedPositiveMaxTuples ?? METCON_SPACE_MAX_TUPLES, METCON_SPACE_MAX_TUPLES)
    : parsedPositiveMaxTuples;

  const rawMaxExploration = options?.maxExplorationSteps;
  const explicitMaxExplorationSteps: number | undefined =
    rawMaxExploration !== undefined &&
    Number.isInteger(rawMaxExploration) &&
    rawMaxExploration > 0
      ? rawMaxExploration
      : undefined;

  const buildEmptyResult = (
    rejectedCount: number,
    boundedFnCount = 0,
    boundedCrCount = 0,
    maxExpBudget: number | null = explicitMaxExplorationSteps ?? null,
    infeasibleReason: MetconSpaceInfeasibleReason | null = null
  ): GenerateMetconSpaceResult => ({
    tuples: freezeTuples ? Object.freeze([]) : [],
    diagnostics: {
      initialFunctionalCount,
      initialCardioCount,
      candidatesRejectedByConstraints: rejectedCount,
      boundedFunctionalPoolCount: boundedFnCount,
      boundedCardioPoolCount: boundedCrCount,
      maxExplorationBudget: maxExpBudget,
      explorationSteps: 0,
      dfsNodesVisited: 0,
      functionalCombinationsEvaluated: 0,
      cardioCompatibilityChecks: 0,
      tupleEmissionAttempts: 0,
      tuplesDiscardedByConstraintsOrRedundancy: 0,
      tuplesEmitted: 0,
      maxTuplesBudget,
      explorationBudgetExhausted: false,
      tupleBudgetExhausted: false,
      stoppedEarly: false,
      requestInfeasible: infeasibleReason !== null,
      infeasibleReason,
    },
  });

  const allowZeroFunctionals = options?.allowZeroFunctionals === true;

  if (!Number.isInteger(targetFunctionalCount) || targetFunctionalCount < 0) {
    return buildEmptyResult(0, 0, 0, explicitMaxExplorationSteps ?? null, 'invalid_functional_count');
  }
  if (
    targetCardioCount !== undefined &&
    (!Number.isInteger(targetCardioCount) || targetCardioCount < 0)
  ) {
    return buildEmptyResult(0, 0, 0, explicitMaxExplorationSteps ?? null, 'invalid_cardio_count');
  }
  if (targetFunctionalCount === 0 && !allowZeroFunctionals) {
    return buildEmptyResult(
      0,
      0,
      0,
      explicitMaxExplorationSteps ?? null,
      'zero_functionals_not_allowed'
    );
  }
  if (targetCardioCount !== undefined) {
    const totalRequested = targetFunctionalCount + targetCardioCount;
    if (totalRequested === 0) {
      return buildEmptyResult(
        0,
        0,
        0,
        explicitMaxExplorationSteps ?? null,
        'zero_total_movements'
      );
    }
    if (totalRequested > METCON_MAX_TOTAL_MOVEMENTS) {
      return buildEmptyResult(
        0,
        0,
        0,
        explicitMaxExplorationSteps ?? null,
        'total_movements_exceeds_max'
      );
    }
  }

  const effectiveCardioPolicy = resolveCardioPolicy(constraints, options);
  if (targetCardioCount !== undefined) {
    if (effectiveCardioPolicy === 'prohibited' && targetCardioCount > 0) {
      return buildEmptyResult(0, 0, 0, explicitMaxExplorationSteps ?? null, 'cardio_policy_conflict');
    }
    if (effectiveCardioPolicy === 'required' && targetCardioCount === 0) {
      return buildEmptyResult(0, 0, 0, explicitMaxExplorationSteps ?? null, 'cardio_policy_conflict');
    }
  }

  const excludedVariantIdsSet = new Set<string>(
    options?.excludedVariantIds ?? []
  );
  const hardPolicy = resolveHardFilterPolicyFromConstraints(
    constraints,
    options?.excludedRedundancyGroups
  );
  const boundingSeed = options?.seed ?? 'canonical_default_bound';

  // 1. Pool coherence check + deterministic deduplication for functional candidates
  const isZeroFunctionalMode = targetFunctionalCount === 0;
  const validFunctionalsAll: MetconCandidate[] = [];
  if (!isZeroFunctionalMode) {
    const conformantFunctionals = functionalCandidates.filter(c => c && c.isCardio === false);
    const deduplicatedFunctionals = deduplicateCandidatePool(conformantFunctionals);

    for (const candidate of deduplicatedFunctionals) {
      if (
        isCandidateCompatibleWithConstraints(
          candidate,
          hardPolicy,
          excludedVariantIdsSet
        )
      ) {
        validFunctionalsAll.push(candidate);
      }
    }
    validFunctionalsAll.sort(compareCandidatesByVariantId);
  }

  // 2. Pool coherence check + deterministic deduplication for cardio candidates
  const conformantCardio = cardioCandidates.filter(c => c && c.isCardio === true);
  const deduplicatedCardio = deduplicateCandidatePool(conformantCardio);

  const validCardioAll: MetconCandidate[] = [];
  for (const candidate of deduplicatedCardio) {
    if (
      isCandidateCompatibleWithConstraints(
        candidate,
        hardPolicy,
        excludedVariantIdsSet
      )
    ) {
      validCardioAll.push(candidate);
    }
  }
  validCardioAll.sort(compareCandidatesByVariantId);

  const candidatesRejectedByConstraints = isZeroFunctionalMode
    ? Math.max(0, initialCardioCount - validCardioAll.length)
    : Math.max(0, initialFunctionalCount - validFunctionalsAll.length) +
      Math.max(0, initialCardioCount - validCardioAll.length);

  if (!isZeroFunctionalMode && validFunctionalsAll.length < targetFunctionalCount) {
    return buildEmptyResult(
      candidatesRejectedByConstraints,
      0,
      0,
      explicitMaxExplorationSteps ?? null,
      'insufficient_functional_candidates'
    );
  }

  if (
    targetCardioCount !== undefined &&
    targetCardioCount > 0 &&
    validCardioAll.length < targetCardioCount
  ) {
    return buildEmptyResult(
      candidatesRejectedByConstraints,
      0,
      0,
      explicitMaxExplorationSteps ?? null,
      'insufficient_cardio_candidates'
    );
  }

  const maxFnPool =
    options?.maxFunctionalPoolSize !== undefined &&
    Number.isInteger(options.maxFunctionalPoolSize) &&
    options.maxFunctionalPoolSize > 0
      ? Math.max(targetFunctionalCount, options.maxFunctionalPoolSize)
      : undefined;

  const hasFnPoolCap =
    maxFnPool !== undefined && validFunctionalsAll.length > maxFnPool;
  const searchOrderFunctionals = isZeroFunctionalMode
    ? []
    : hasFnPoolCap || maxTuplesBudget !== null || explicitMaxExplorationSteps !== undefined
      ? buildStratifiedSearchOrder(validFunctionalsAll, maxFnPool, boundingSeed, 'functional')
      : [...validFunctionalsAll];

  const maxCrPool =
    options?.maxCardioPoolSize !== undefined &&
    Number.isInteger(options.maxCardioPoolSize) &&
    options.maxCardioPoolSize > 0
      ? targetCardioCount !== undefined
        ? Math.max(targetCardioCount, options.maxCardioPoolSize)
        : options.maxCardioPoolSize
      : undefined;
  const hasCrPoolCap =
    maxCrPool !== undefined && validCardioAll.length > maxCrPool;
  const searchOrderCardio =
    hasCrPoolCap || maxTuplesBudget !== null || explicitMaxExplorationSteps !== undefined
      ? buildStratifiedSearchOrder(validCardioAll, maxCrPool, boundingSeed, 'cardio')
      : [...validCardioAll];

  const maxExplorationBudget = computeMaxExplorationBudget({
    boundedFunctionalPoolSize: searchOrderFunctionals.length,
    targetFunctionalCount,
    boundedCardioPoolSize: searchOrderCardio.length,
    targetCardioCount,
    cardioPolicy: effectiveCardioPolicy,
    maxTuplesBudget,
    explicitMaxExplorationSteps,
  });

  if (targetCardioCount !== undefined) {
    if (targetCardioCount > 0 && searchOrderCardio.length < targetCardioCount) {
      return buildEmptyResult(
        candidatesRejectedByConstraints,
        searchOrderFunctionals.length,
        searchOrderCardio.length,
        maxExplorationBudget,
        'insufficient_cardio_candidates'
      );
    }
  } else {
    if (
      isZeroFunctionalMode &&
      (effectiveCardioPolicy === 'prohibited' || searchOrderCardio.length === 0)
    ) {
      return buildEmptyResult(
        candidatesRejectedByConstraints,
        0,
        searchOrderCardio.length,
        maxExplorationBudget,
        effectiveCardioPolicy === 'prohibited'
          ? 'cardio_policy_conflict'
          : 'insufficient_cardio_candidates'
      );
    }

    if (effectiveCardioPolicy === 'required' && searchOrderCardio.length === 0) {
      return buildEmptyResult(
        candidatesRejectedByConstraints,
        searchOrderFunctionals.length,
        0,
        maxExplorationBudget,
        'insufficient_cardio_candidates'
      );
    }
  }

  // 3. Incremental DFS backtracking with immediate redundancy pruning & dual budget cutoff
  const resultTuples: CandidateTuple[] = [];
  const currentSelection: MetconCandidate[] = [];
  const activeRedundancyGroups = new Set<string>();
  const totalFunctionals = searchOrderFunctionals.length;

  let explorationSteps = 0;
  let dfsNodesVisited = 0;
  let functionalCombinationsEvaluated = 0;
  let cardioCompatibilityChecks = 0;
  let tupleEmissionAttempts = 0;
  let tuplesDiscardedByConstraintsOrRedundancy = 0;
  let explorationBudgetExhausted = false;
  let tupleBudgetExhausted = false;
  let stoppedEarly = false;
  let combinationOrdinal = 0;

  const consumeExplorationStep = (): boolean => {
    if (stoppedEarly) return false;
    if (maxExplorationBudget !== null && explorationSteps >= maxExplorationBudget) {
      explorationBudgetExhausted = true;
      stoppedEarly = true;
      return false;
    }
    explorationSteps++;
    return true;
  };

  const tryEmitTuple = (
    canonicalFunctionals: readonly MetconCandidate[],
    cardioSelection: readonly MetconCandidate[]
  ): boolean => {
    if (stoppedEarly) return false;
    if (maxTuplesBudget !== null && resultTuples.length >= maxTuplesBudget) {
      tupleBudgetExhausted = true;
      stoppedEarly = true;
      return false;
    }
    if (!consumeExplorationStep()) {
      return false;
    }
    tupleEmissionAttempts++;
    resultTuples.push(makeTuple(canonicalFunctionals, cardioSelection, freezeTuples));
    if (maxTuplesBudget !== null && resultTuples.length >= maxTuplesBudget) {
      tupleBudgetExhausted = true;
      stoppedEarly = true;
      return false;
    }
    return true;
  };

  function collectCompatibleCardios(
    canonicalFunctionals: readonly MetconCandidate[],
    ordinal: number
  ): MetconCandidate[] | null {
    const functionalVariantIds = new Set<string>();
    const functionalGroups = new Set<string>();
    for (const f of canonicalFunctionals) {
      functionalVariantIds.add(f.variantId);
      const fg = getCandidateRedundancyGroup(f);
      if (fg !== null) {
        functionalGroups.add(fg);
      }
    }

    const compatibleCardio: MetconCandidate[] = [];
    const cardioCount = searchOrderCardio.length;
    if (cardioCount > 0) {
      // Rotate cardio starting offset deterministically across combinations when bounded
      // so all available cardio stations are represented even under tight budgets.
      const isBounded = maxTuplesBudget !== null || maxExplorationBudget !== null;
      const offset = isBounded ? ordinal % cardioCount : 0;
      for (let idx = 0; idx < cardioCount; idx++) {
        if (!consumeExplorationStep()) return null;
        cardioCompatibilityChecks++;

        const cardio = searchOrderCardio[(idx + offset) % cardioCount];
        if (functionalVariantIds.has(cardio.variantId)) {
          tuplesDiscardedByConstraintsOrRedundancy++;
          continue;
        }
        const cardioGroup = getCandidateRedundancyGroup(cardio);
        if (cardioGroup !== null && functionalGroups.has(cardioGroup)) {
          tuplesDiscardedByConstraintsOrRedundancy++;
          continue;
        }
        compatibleCardio.push(cardio);
      }
    }

    return compatibleCardio;
  }

  function emitTuplesAtLeaf(): void {
    if (!consumeExplorationStep()) return;
    functionalCombinationsEvaluated++;

    const canonicalFunctionals = [...currentSelection].sort(compareCandidatesByVariantId);
    const ordinal = combinationOrdinal++;

    if (targetCardioCount !== undefined) {
      if (targetCardioCount === 0) {
        tryEmitTuple(canonicalFunctionals, []);
        return;
      }

      const compatibleCardio = collectCompatibleCardios(canonicalFunctionals, ordinal);
      if (!compatibleCardio || compatibleCardio.length < targetCardioCount) {
        return;
      }

      const cardioSelection: MetconCandidate[] = [];
      const activeCardioIds = new Set<string>();
      const activeCardioGroups = new Set<string>();

      const backtrackCardio = (startIdx: number): void => {
        if (!consumeExplorationStep()) return;
        dfsNodesVisited++;

        if (cardioSelection.length === targetCardioCount) {
          tryEmitTuple(canonicalFunctionals, cardioSelection);
          return;
        }

        const needed = targetCardioCount! - cardioSelection.length;
        for (let i = startIdx; i <= compatibleCardio.length - needed; i++) {
          if (stoppedEarly) return;

          const cardioCand = compatibleCardio[i];
          if (activeCardioIds.has(cardioCand.variantId)) {
            tuplesDiscardedByConstraintsOrRedundancy++;
            continue;
          }
          const cGroup = getCandidateRedundancyGroup(cardioCand);
          if (cGroup !== null && activeCardioGroups.has(cGroup)) {
            tuplesDiscardedByConstraintsOrRedundancy++;
            continue;
          }

          activeCardioIds.add(cardioCand.variantId);
          if (cGroup !== null) {
            activeCardioGroups.add(cGroup);
          }
          cardioSelection.push(cardioCand);

          backtrackCardio(i + 1);

          cardioSelection.pop();
          if (cGroup !== null) {
            activeCardioGroups.delete(cGroup);
          }
          activeCardioIds.delete(cardioCand.variantId);

          if (stoppedEarly) return;
        }
      };

      backtrackCardio(0);
      return;
    }

    if (effectiveCardioPolicy === 'prohibited') {
      tryEmitTuple(canonicalFunctionals, []);
      return;
    }

    const compatibleCardio = collectCompatibleCardios(canonicalFunctionals, ordinal);
    if (!compatibleCardio) {
      return;
    }

    if (isZeroFunctionalMode) {
      for (const cardio of compatibleCardio) {
        if (!tryEmitTuple(canonicalFunctionals, [cardio])) return;
      }
      return;
    }

    if (effectiveCardioPolicy === 'required') {
      for (const cardio of compatibleCardio) {
        if (!tryEmitTuple(canonicalFunctionals, [cardio])) return;
      }
      return;
    }

    // 'optional' and 'prefer_if_available': emit primary cardio alternative + non-cardio alternative first
    // so both with-cardio and without-cardio remain represented even under small caps.
    if (compatibleCardio.length > 0) {
      if (!tryEmitTuple(canonicalFunctionals, [compatibleCardio[0]])) return;
      if (!tryEmitTuple(canonicalFunctionals, [])) return;
      for (let idx = 1; idx < compatibleCardio.length; idx++) {
        if (!tryEmitTuple(canonicalFunctionals, [compatibleCardio[idx]])) return;
      }
    } else {
      tryEmitTuple(canonicalFunctionals, []);
    }
  }

  function backtrack(startIndex: number): void {
    if (!consumeExplorationStep()) return;
    dfsNodesVisited++;

    if (currentSelection.length === targetFunctionalCount) {
      emitTuplesAtLeaf();
      return;
    }

    const needed = targetFunctionalCount - currentSelection.length;
    for (let i = startIndex; i <= totalFunctionals - needed; i++) {
      if (stoppedEarly) return;

      const candidate = searchOrderFunctionals[i];
      const group = getCandidateRedundancyGroup(candidate);

      if (group !== null && activeRedundancyGroups.has(group)) {
        tuplesDiscardedByConstraintsOrRedundancy++;
        continue;
      }

      if (group !== null) {
        activeRedundancyGroups.add(group);
      }
      currentSelection.push(candidate);

      backtrack(i + 1);

      currentSelection.pop();
      if (group !== null) {
        activeRedundancyGroups.delete(group);
      }

      if (stoppedEarly) return;
    }
  }

  backtrack(0);

  const isTrueInfeasibleCombination =
    targetCardioCount !== undefined &&
    resultTuples.length === 0 &&
    !stoppedEarly &&
    !hasFnPoolCap &&
    !(targetCardioCount > 0 && hasCrPoolCap);

  return {
    tuples: freezeTuples ? Object.freeze(resultTuples) : resultTuples,
    diagnostics: {
      initialFunctionalCount,
      initialCardioCount,
      candidatesRejectedByConstraints,
      boundedFunctionalPoolCount: searchOrderFunctionals.length,
      boundedCardioPoolCount: searchOrderCardio.length,
      maxExplorationBudget,
      explorationSteps,
      dfsNodesVisited,
      functionalCombinationsEvaluated,
      cardioCompatibilityChecks,
      tupleEmissionAttempts,
      tuplesDiscardedByConstraintsOrRedundancy,
      tuplesEmitted: resultTuples.length,
      maxTuplesBudget,
      explorationBudgetExhausted,
      tupleBudgetExhausted,
      stoppedEarly,
      requestInfeasible: isTrueInfeasibleCombination,
      infeasibleReason: isTrueInfeasibleCombination ? 'no_compatible_combination' : null,
    },
  };
}

/**
 * Pure incremental generator of pruned candidate tuples for METCON composition.
 */
export function generateCandidateSpace(
  params: GenerateMetconSpaceParams
): readonly CandidateTuple[] {
  return generateCandidateSpaceWithDiagnostics(params).tuples;
}

/**
 * Convenience positional export for pruned candidate tuples.
 */
export function generatePrunedCandidateTuples(
  functionalCandidates: readonly MetconCandidate[],
  cardioCandidates: readonly MetconCandidate[],
  targetFunctionalCount: number,
  constraints?: MetconConstraintSet | null,
  options?: MetconSpaceGeneratorOptions
): readonly CandidateTuple[] {
  return generateCandidateSpace({
    functionalCandidates,
    cardioCandidates,
    targetFunctionalCount,
    constraints,
    options,
  });
}
