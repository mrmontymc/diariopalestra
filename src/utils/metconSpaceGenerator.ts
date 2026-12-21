import type { MetconConstraintSet } from '../types/metconEngine';
import type {
  ExerciseVariant,
  MetconEquipmentRequirementGroup,
  MetconExerciseMetadata,
  MetconPrescriptionRange,
  TechnicalComplexityLevel,
} from '../types/workout';
import type { MetconCandidate } from './metconCandidateAdapter';

export type MetconCardioStructuralPolicy =
  | 'required'
  | 'prohibited'
  | 'optional'
  | 'prefer_if_available';

export interface CandidateTuple {
  readonly functionals: readonly MetconCandidate[];
  readonly cardio?: MetconCandidate;
}

export interface MetconSpaceGeneratorOptions {
  readonly cardioPolicy?: MetconCardioStructuralPolicy;
  readonly excludedVariantIds?: readonly string[];
  readonly excludedRedundancyGroups?: readonly string[];
}

export interface GenerateMetconSpaceParams {
  readonly functionalCandidates: readonly MetconCandidate[];
  readonly cardioCandidates: readonly MetconCandidate[];
  readonly targetFunctionalCount: number;
  readonly constraints?: MetconConstraintSet | null;
  readonly options?: MetconSpaceGeneratorOptions;
}

const COMPLEXITY_ORDER: Readonly<Record<TechnicalComplexityLevel, number>> = Object.freeze({
  beginner: 1,
  intermediate: 2,
  advanced: 3,
});

function compareAsciiStrings(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function compareCandidatesByVariantId(a: MetconCandidate, b: MetconCandidate): number {
  return compareAsciiStrings(a.variantId, b.variantId);
}

function getCandidateRedundancyGroup(candidate: MetconCandidate): string | null {
  const group =
    candidate.metadata?.redundancyGroup ??
    candidate.variant?.metconMetadata?.redundancyGroup;
  if (typeof group === 'string' && group.trim().length > 0) {
    return group.trim().toLowerCase();
  }
  return null;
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
 * Checks candidate against constraints supplied to the generator.
 *
 * NOTE: The generator assumes input pools were already filtered by `filterMetconCandidatesWithDiagnostics`
 * for authoritative catalog eligibility, equipment availability, environment and format compatibility.
 * Local checks here act as strict structural guardrails.
 */
function isCandidateCompatibleWithConstraints(
  candidate: MetconCandidate,
  constraints: MetconConstraintSet | null | undefined,
  excludedVariantIdsSet: ReadonlySet<string>,
  excludedGroupsSet: ReadonlySet<string>
): boolean {
  if (excludedVariantIdsSet.has(candidate.variantId)) {
    return false;
  }

  const group = getCandidateRedundancyGroup(candidate);
  if (group !== null && excludedGroupsSet.has(group)) {
    return false;
  }

  if (!constraints) {
    return true;
  }

  // 1. Technical level cap
  if (constraints.userLevel) {
    const candidateLevel = candidate.metadata?.technicalComplexity ?? 'intermediate';
    const userLevelCap = COMPLEXITY_ORDER[constraints.userLevel] ?? 2;
    const candidateRank = COMPLEXITY_ORDER[candidateLevel] ?? 2;
    if (candidateRank > userLevelCap) {
      return false;
    }
  }

  // 2. High-impact post-fatigue exclusion
  if (constraints.excludeHighImpactPostFatigue) {
    const restrictions = candidate.metadata?.eligibilityRestrictions;
    if (restrictions && restrictions.includes('high_impact_excluded_post_fatigue')) {
      return false;
    }
    if (candidate.metadata?.jointImpact === 'high') {
      return false;
    }
  }

  // 3. Excluded redundancy groups from constraints
  if (
    constraints.excludedRedundancyGroups &&
    constraints.excludedRedundancyGroups.length > 0 &&
    group !== null
  ) {
    if (constraints.excludedRedundancyGroups.some(g => g.toLowerCase() === group)) {
      return false;
    }
  }

  // 4. Hard constraints checks (e.g. bodyweight_only)
  if (constraints.hardConstraints) {
    for (const hc of constraints.hardConstraints) {
      if (hc.kind === 'bodyweight_only' && hc.value === true) {
        if (!candidate.isBodyweight || candidate.metadata?.loadMode === 'required') {
          return false;
        }
      }
      if (hc.kind === 'restriction_evaluation_policy') {
        const restrictions = candidate.metadata?.eligibilityRestrictions;
        if (restrictions && restrictions.includes('isolation_non_metcon')) {
          return false;
        }
      }
    }
  }

  return true;
}

function resolveCardioPolicy(
  constraints: MetconConstraintSet | null | undefined,
  options?: MetconSpaceGeneratorOptions
): MetconCardioStructuralPolicy {
  if (options?.cardioPolicy) {
    return options.cardioPolicy;
  }

  return 'prefer_if_available';
}

/**
 * Pure generator of pruned candidate tuples for METCON composition.
 *
 * Responsibilities:
 * - Structural tuple invariants:
 *   1. Zero duplicate variantIds within any tuple.
 *   2. At most 1 candidate per redundancyGroup within any tuple.
 *   3. Exact functional count matches targetFunctionalCount (never relaxed).
 *   4. Cardio structural policy respected (required, prohibited, optional, prefer_if_available).
 * - Pool coherence guardrails:
 *   - functionalCandidates must only contain non-cardio movements (isCardio === false).
 *   - cardioCandidates must only contain cardio movements (isCardio === true).
 * - Deterministic, order-independent deduplication:
 *   - Equivalent duplicates are collapsed to one copy.
 *   - Conflicting duplicates are excluded completely (no arbitrary order-dependent selection).
 * - Early backtracking pruning:
 *   - Redundancy groups pruned before full tuple recursion.
 * - Zero input mutations.
 * - Zero Math.random(), zero timestamp, zero global state.
 */
export function generateCandidateSpace(
  params: GenerateMetconSpaceParams
): readonly CandidateTuple[] {
  const {
    functionalCandidates,
    cardioCandidates,
    targetFunctionalCount,
    constraints,
    options,
  } = params;

  if (targetFunctionalCount <= 0 || !Number.isInteger(targetFunctionalCount)) {
    return Object.freeze([]);
  }

  const excludedVariantIdsSet = new Set<string>(
    options?.excludedVariantIds ?? []
  );
  const excludedGroupsSet = new Set<string>(
    (options?.excludedRedundancyGroups ?? []).map(g => g.toLowerCase())
  );

  // 1. Pool coherence check + deterministic deduplication for functional candidates
  // Precondition: functional pool must only contain non-cardio candidates
  const conformantFunctionals = functionalCandidates.filter(c => c && c.isCardio === false);
  const deduplicatedFunctionals = deduplicateCandidatePool(conformantFunctionals);

  const validFunctionals: MetconCandidate[] = [];
  for (const candidate of deduplicatedFunctionals) {
    if (
      isCandidateCompatibleWithConstraints(
        candidate,
        constraints,
        excludedVariantIdsSet,
        excludedGroupsSet
      )
    ) {
      validFunctionals.push(candidate);
    }
  }

  // Canonical ordering by variantId ensures determinism regardless of input order
  validFunctionals.sort(compareCandidatesByVariantId);

  // If filtered functional candidate pool is smaller than target count, space is empty
  if (validFunctionals.length < targetFunctionalCount) {
    return Object.freeze([]);
  }

  // 2. Pool coherence check + deterministic deduplication for cardio candidates
  // Precondition: cardio pool must only contain cardio candidates
  const conformantCardio = cardioCandidates.filter(c => c && c.isCardio === true);
  const deduplicatedCardio = deduplicateCandidatePool(conformantCardio);

  const validCardio: MetconCandidate[] = [];
  for (const candidate of deduplicatedCardio) {
    if (
      isCandidateCompatibleWithConstraints(
        candidate,
        constraints,
        excludedVariantIdsSet,
        excludedGroupsSet
      )
    ) {
      validCardio.push(candidate);
    }
  }

  validCardio.sort(compareCandidatesByVariantId);

  // 3. Resolve cardio policy
  const effectiveCardioPolicy = resolveCardioPolicy(constraints, options);

  // If cardio is strictly required but cardio pool is empty, space is empty
  if (effectiveCardioPolicy === 'required' && validCardio.length === 0) {
    return Object.freeze([]);
  }

  // 4. Backtracking combination generation with early redundancy group pruning
  const functionalCombinations: MetconCandidate[][] = [];
  const currentSelection: MetconCandidate[] = [];
  const activeRedundancyGroups = new Set<string>();

  const totalFunctionals = validFunctionals.length;

  function backtrack(startIndex: number) {
    if (currentSelection.length === targetFunctionalCount) {
      functionalCombinations.push([...currentSelection]);
      return;
    }

    const needed = targetFunctionalCount - currentSelection.length;
    for (let i = startIndex; i <= totalFunctionals - needed; i++) {
      const candidate = validFunctionals[i];
      const group = getCandidateRedundancyGroup(candidate);

      // Prune immediately if redundancy group conflicts with an already chosen candidate
      if (group !== null && activeRedundancyGroups.has(group)) {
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
    }
  }

  backtrack(0);

  if (functionalCombinations.length === 0) {
    return Object.freeze([]);
  }

  // 5. Combine functional combinations with cardio candidates according to policy
  const resultTuples: CandidateTuple[] = [];

  for (const functionals of functionalCombinations) {
    const functionalVariantIds = new Set(functionals.map(f => f.variantId));
    const functionalGroups = new Set(
      functionals
        .map(getCandidateRedundancyGroup)
        .filter((g): g is string => g !== null)
    );

    const compatibleCardioForTuple: MetconCandidate[] = [];

    if (effectiveCardioPolicy !== 'prohibited') {
      for (const cardio of validCardio) {
        if (functionalVariantIds.has(cardio.variantId)) {
          continue;
        }
        const cardioGroup = getCandidateRedundancyGroup(cardio);
        if (cardioGroup !== null && functionalGroups.has(cardioGroup)) {
          continue;
        }
        compatibleCardioForTuple.push(cardio);
      }
    }

    if (effectiveCardioPolicy === 'required') {
      // Exactly 1 cardio candidate required
      for (const cardio of compatibleCardioForTuple) {
        resultTuples.push(
          Object.freeze({
            functionals: Object.freeze([...functionals]),
            cardio,
          })
        );
      }
    } else if (effectiveCardioPolicy === 'prohibited') {
      // No cardio
      resultTuples.push(
        Object.freeze({
          functionals: Object.freeze([...functionals]),
          cardio: undefined,
        })
      );
    } else if (effectiveCardioPolicy === 'optional') {
      // Both with cardio and without cardio are valid alternatives
      for (const cardio of compatibleCardioForTuple) {
        resultTuples.push(
          Object.freeze({
            functionals: Object.freeze([...functionals]),
            cardio,
          })
        );
      }
      resultTuples.push(
        Object.freeze({
          functionals: Object.freeze([...functionals]),
          cardio: undefined,
        })
      );
    } else {
      // 'prefer_if_available'
      if (compatibleCardioForTuple.length > 0) {
        for (const cardio of compatibleCardioForTuple) {
          resultTuples.push(
            Object.freeze({
              functionals: Object.freeze([...functionals]),
              cardio,
            })
          );
        }
      } else {
        // Fallback to tuple without cardio if no compatible cardio is available
        resultTuples.push(
          Object.freeze({
            functionals: Object.freeze([...functionals]),
            cardio: undefined,
          })
        );
      }
    }
  }

  return Object.freeze(resultTuples);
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
