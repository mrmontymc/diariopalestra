import type { MetconConstraintSet } from '../types/metconEngine';
import type {
  ExerciseVariant,
  MetconConfig,
  MetconEnvironmentRequirement,
  MetconEquipmentRequirementGroup,
  MetconEquipmentToken,
  MetconExerciseMetadata,
  MetconPrescriptionRange,
  TechnicalComplexityLevel,
} from '../types/workout';
import {
  isValidMetconEnvironmentRequirement,
  isValidMetconEquipmentToken,
  normalizeRedundancyGroup,
} from './metconCatalog';
import type { MetconCandidate } from './metconCandidateAdapter';
import {
  isEquipmentRequirementSatisfied,
  isEnvironmentRequirementSatisfied,
  isLoadModeCompatible,
} from './metconHardFilter';
import { createMulberry32Prng, hashSeedToUint32 } from './metconSeed';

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
  readonly maxFunctionalPoolSize?: number;
  readonly maxCardioPoolSize?: number;
  readonly maxTuples?: number;
  readonly seed?: string;
  readonly freezeTuples?: boolean;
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

function parseInventoryHardConstraintValue(rawValue: unknown): {
  availableEquipment: MetconEquipmentToken[];
  availableEnvironment: MetconEnvironmentRequirement[];
} | null {
  if (!Array.isArray(rawValue)) return null;
  const availableEquipment: MetconEquipmentToken[] = [];
  const availableEnvironment: MetconEnvironmentRequirement[] = [];
  for (const item of rawValue) {
    if (typeof item !== 'string') continue;
    if (item.startsWith('env:')) {
      const envToken = item.slice(4);
      if (isValidMetconEnvironmentRequirement(envToken)) {
        availableEnvironment.push(envToken);
      }
    } else if (isValidMetconEquipmentToken(item)) {
      availableEquipment.push(item);
    }
  }
  return { availableEquipment, availableEnvironment };
}

/**
 * Checks candidate against constraints supplied to the generator.
 * Enforces every hard constraint in `MetconConstraintSet` consistently with `metconHardFilter`.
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

  const restrictions = candidate.metadata?.eligibilityRestrictions ?? [];
  const allowedFormats = candidate.allowedFormats ?? candidate.metadata?.allowedFormats;

  // 1. Technical level cap + technical_skill_required
  let effectiveUserLevel: TechnicalComplexityLevel = constraints.userLevel ?? 'intermediate';
  const levelCapHc = constraints.hardConstraints?.find(
    hc => hc.kind === 'user_technical_level_cap' && typeof hc.value === 'string'
  );
  if (levelCapHc && typeof levelCapHc.value === 'string' && levelCapHc.value in COMPLEXITY_ORDER) {
    effectiveUserLevel = levelCapHc.value as TechnicalComplexityLevel;
  }

  const candidateLevel = candidate.metadata?.technicalComplexity ?? 'intermediate';
  const userLevelCap = COMPLEXITY_ORDER[effectiveUserLevel] ?? 2;
  const candidateRank = COMPLEXITY_ORDER[candidateLevel] ?? 2;
  if (candidateRank > userLevelCap) {
    return false;
  }
  if (
    restrictions.includes('technical_skill_required') &&
    effectiveUserLevel !== 'advanced'
  ) {
    return false;
  }

  // 2. High-impact post-fatigue exclusion (strictly restriction-driven, matching metconHardFilter)
  const hasHighImpactHc = constraints.hardConstraints?.some(
    hc => hc.kind === 'exclude_high_impact_post_fatigue'
  );
  if (constraints.excludeHighImpactPostFatigue || hasHighImpactHc) {
    if (restrictions.includes('high_impact_excluded_post_fatigue')) {
      return false;
    }
  }

  // 3. Excluded redundancy groups from constraints (normalized)
  if (
    constraints.excludedRedundancyGroups &&
    constraints.excludedRedundancyGroups.length > 0 &&
    group !== null
  ) {
    if (
      constraints.excludedRedundancyGroups.some(
        g => normalizeRedundancyGroup(g) === group
      )
    ) {
      return false;
    }
  }

  // 4. Restriction policies (isolation, machine/rack, low_fatigue_context, heavy_barbell_cycling, specific_formats_only)
  if (restrictions.includes('isolation_non_metcon')) {
    return false;
  }
  if (restrictions.includes('machine_or_rack_setup')) {
    return false;
  }
  if (restrictions.includes('low_fatigue_context')) {
    return false;
  }
  if (restrictions.includes('heavy_barbell_cycling')) {
    return false;
  }
  if (
    restrictions.includes('specific_formats_only') &&
    (!Array.isArray(allowedFormats) || allowedFormats.length === 0)
  ) {
    return false;
  }

  // 5. Hard constraints items
  if (constraints.hardConstraints) {
    for (const hc of constraints.hardConstraints) {
      if (hc.kind === 'bodyweight_only' && hc.value === true) {
        if (!candidate.isBodyweight || candidate.metadata?.loadMode !== 'none') {
          return false;
        }
      }
      if (hc.kind === 'conditional_admission_gate') {
        const el = candidate.metadata?.eligibility;
        if (el === 'not_eligible') {
          return false;
        }
        if (el === 'conditional' && hc.value === false) {
          return false;
        }
      }
      if (hc.kind === 'allowed_format' && typeof hc.value === 'string') {
        const targetFmt = hc.value as MetconConfig['type'];
        if (
          Array.isArray(allowedFormats) &&
          allowedFormats.length > 0 &&
          !allowedFormats.includes(targetFmt)
        ) {
          return false;
        }
        if (
          restrictions.includes('specific_formats_only') &&
          (!Array.isArray(allowedFormats) || !allowedFormats.includes(targetFmt))
        ) {
          return false;
        }
      }
      if (hc.kind === 'excluded_redundancy_group' && group !== null && Array.isArray(hc.value)) {
        if (hc.value.some(g => normalizeRedundancyGroup(g) === group)) {
          return false;
        }
      }
      if (hc.kind === 'inventory_required') {
        const parsedInv = parseInventoryHardConstraintValue(hc.value);
        if (!parsedInv) {
          return false;
        }
        const eqOk = isEquipmentRequirementSatisfied(
          candidate.metadata?.equipmentRequirements,
          parsedInv.availableEquipment
        );
        if (!eqOk) {
          return false;
        }
        const envOk = isEnvironmentRequirementSatisfied(
          candidate.metadata?.environmentRequirements,
          parsedInv.availableEnvironment
        );
        if (!envOk) {
          return false;
        }
        const loadOk = isLoadModeCompatible(
          candidate.metadata?.loadMode,
          candidate.metadata?.equipmentRequirements,
          parsedInv.availableEquipment
        );
        if (!loadOk) {
          return false;
        }
      }
    }
  }

  return true;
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
 * Deterministic, input-order-independent stratified bounding for large candidate pools.
 * Operates strictly AFTER canonical ASCII sorting by variantId so output is invariant to
 * caller array permutation while preserving movement pattern diversity across seeds.
 */
function selectDeterministicStratifiedPool(
  sortedCandidates: readonly MetconCandidate[],
  maxSize: number | undefined,
  seed: string,
  poolTag: string
): MetconCandidate[] {
  if (
    maxSize === undefined ||
    !Number.isInteger(maxSize) ||
    maxSize <= 0 ||
    sortedCandidates.length <= maxSize
  ) {
    return [...sortedCandidates];
  }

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
  let round = 0;

  while (selected.length < maxSize) {
    let pickedInRound = false;
    for (const key of orderedKeys) {
      const bucket = shuffledByPattern.get(key)!;
      if (round < bucket.length) {
        selected.push(bucket[round]);
        pickedInRound = true;
        if (selected.length >= maxSize) break;
      }
    }
    if (!pickedInRound) break;
    round++;
  }

  selected.sort(compareCandidatesByVariantId);
  return selected;
}

function makeTuple(
  functionals: readonly MetconCandidate[],
  cardio: MetconCandidate | undefined,
  freezeTuples: boolean
): CandidateTuple {
  if (!freezeTuples) {
    return { functionals: [...functionals], cardio };
  }
  return Object.freeze({
    functionals: Object.freeze([...functionals]),
    cardio,
  });
}

function boundResultTuples(
  tuples: CandidateTuple[],
  maxTuples: number | undefined,
  seed: string,
  freezeTuples: boolean
): readonly CandidateTuple[] {
  if (
    maxTuples === undefined ||
    !Number.isInteger(maxTuples) ||
    maxTuples <= 0 ||
    tuples.length <= maxTuples
  ) {
    return freezeTuples ? Object.freeze(tuples) : tuples;
  }

  // Keep proportional representation between with-cardio and without-cardio tuples
  const withCardio: CandidateTuple[] = [];
  const withoutCardio: CandidateTuple[] = [];
  for (const t of tuples) {
    if (t.cardio !== undefined) {
      withCardio.push(t);
    } else {
      withoutCardio.push(t);
    }
  }

  const selectEvenStride = (list: readonly CandidateTuple[], cap: number): CandidateTuple[] => {
    if (cap <= 0 || list.length === 0) return [];
    if (list.length <= cap) return [...list];
    const prng = createMulberry32Prng(hashSeedToUint32(`${seed}::tuple_cap::${list.length}`));
    const indices = list.map((_, idx) => idx);
    for (let i = indices.length - 1; i > 0; i--) {
      const j = Math.min(i, Math.floor(prng() * (i + 1)));
      [indices[i], indices[j]] = [indices[j], indices[i]];
    }
    const chosenIndices = indices.slice(0, cap).sort((a, b) => a - b);
    return chosenIndices.map(idx => list[idx]);
  };

  let bounded: CandidateTuple[];
  if (withCardio.length > 0 && withoutCardio.length > 0) {
    const cardioQuota = Math.max(
      1,
      Math.min(withCardio.length, Math.round((withCardio.length / tuples.length) * maxTuples))
    );
    const noCardioQuota = Math.max(1, maxTuples - cardioQuota);
    bounded = [
      ...selectEvenStride(withCardio, cardioQuota),
      ...selectEvenStride(withoutCardio, noCardioQuota),
    ].slice(0, maxTuples);
  } else {
    bounded = selectEvenStride(tuples, maxTuples);
  }

  return freezeTuples ? Object.freeze(bounded) : bounded;
}

/**
 * Pure generator of pruned candidate tuples for METCON composition.
 *
 * Responsibilities:
 * - Structural tuple invariants:
 *   1. Zero duplicate variantIds within any tuple.
 *   2. At most 1 candidate per redundancyGroup within any tuple.
 *   3. Exact functional count matches targetFunctionalCount (never relaxed).
 *   4. Cardio structural policy respected (`required` strictly drops non-cardio, `prohibited` drops cardio,
 *      `optional` and `prefer_if_available` preserve both cardio and non-cardio alternatives for scoring/selection).
 * - Pool coherence guardrails:
 *   - functionalCandidates must only contain non-cardio movements (isCardio === false).
 *   - cardioCandidates must only contain cardio movements (isCardio === true).
 * - Deterministic, order-independent deduplication & optional stratified pool bounding.
 * - Early backtracking pruning on redundancy groups.
 * - Zero input mutations, zero Math.random(), zero timestamps, zero global state.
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

  const freezeTuples = options?.freezeTuples ?? true;

  if (targetFunctionalCount <= 0 || !Number.isInteger(targetFunctionalCount)) {
    return freezeTuples ? Object.freeze([]) : [];
  }

  const excludedVariantIdsSet = new Set<string>(
    options?.excludedVariantIds ?? []
  );
  const excludedGroupsSet = new Set<string>(
    (options?.excludedRedundancyGroups ?? [])
      .map(g => normalizeRedundancyGroup(g))
      .filter((g): g is string => g !== null)
  );
  const boundingSeed = options?.seed ?? 'canonical_default_bound';

  // 1. Pool coherence check + deterministic deduplication for functional candidates
  const conformantFunctionals = functionalCandidates.filter(c => c && c.isCardio === false);
  const deduplicatedFunctionals = deduplicateCandidatePool(conformantFunctionals);

  const validFunctionalsAll: MetconCandidate[] = [];
  for (const candidate of deduplicatedFunctionals) {
    if (
      isCandidateCompatibleWithConstraints(
        candidate,
        constraints,
        excludedVariantIdsSet,
        excludedGroupsSet
      )
    ) {
      validFunctionalsAll.push(candidate);
    }
  }

  // Canonical ordering by variantId ensures determinism regardless of input order
  validFunctionalsAll.sort(compareCandidatesByVariantId);

  if (validFunctionalsAll.length < targetFunctionalCount) {
    return freezeTuples ? Object.freeze([]) : [];
  }

  const validFunctionals = selectDeterministicStratifiedPool(
    validFunctionalsAll,
    options?.maxFunctionalPoolSize !== undefined
      ? Math.max(targetFunctionalCount, options.maxFunctionalPoolSize)
      : undefined,
    boundingSeed,
    'functional'
  );

  // 2. Pool coherence check + deterministic deduplication for cardio candidates
  const conformantCardio = cardioCandidates.filter(c => c && c.isCardio === true);
  const deduplicatedCardio = deduplicateCandidatePool(conformantCardio);

  const validCardioAll: MetconCandidate[] = [];
  for (const candidate of deduplicatedCardio) {
    if (
      isCandidateCompatibleWithConstraints(
        candidate,
        constraints,
        excludedVariantIdsSet,
        excludedGroupsSet
      )
    ) {
      validCardioAll.push(candidate);
    }
  }

  validCardioAll.sort(compareCandidatesByVariantId);

  const validCardio = selectDeterministicStratifiedPool(
    validCardioAll,
    options?.maxCardioPoolSize,
    boundingSeed,
    'cardio'
  );

  // 3. Resolve cardio policy
  const effectiveCardioPolicy = resolveCardioPolicy(constraints, options);

  // If cardio is strictly required but cardio pool is empty, space is empty
  if (effectiveCardioPolicy === 'required' && validCardio.length === 0) {
    return freezeTuples ? Object.freeze([]) : [];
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
    return freezeTuples ? Object.freeze([]) : [];
  }

  // 5. Combine functional combinations with cardio candidates according to policy
  const resultTuples: CandidateTuple[] = [];

  for (const functionals of functionalCombinations) {
    const functionalVariantIds = new Set<string>();
    const functionalGroups = new Set<string>();
    for (const f of functionals) {
      functionalVariantIds.add(f.variantId);
      const fg = getCandidateRedundancyGroup(f);
      if (fg !== null) {
        functionalGroups.add(fg);
      }
    }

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
      for (const cardio of compatibleCardioForTuple) {
        resultTuples.push(makeTuple(functionals, cardio, freezeTuples));
      }
    } else if (effectiveCardioPolicy === 'prohibited') {
      resultTuples.push(makeTuple(functionals, undefined, freezeTuples));
    } else {
      // 'optional' and 'prefer_if_available': emit both with-cardio and without-cardio alternatives
      // so scoring (profileAffinity + contextSynergy) and the selector decide without premature exclusion.
      for (const cardio of compatibleCardioForTuple) {
        resultTuples.push(makeTuple(functionals, cardio, freezeTuples));
      }
      resultTuples.push(makeTuple(functionals, undefined, freezeTuples));
    }
  }

  return boundResultTuples(resultTuples, options?.maxTuples, boundingSeed, freezeTuples);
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
