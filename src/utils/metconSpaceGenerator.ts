import type { MetconConstraintSet } from '../types/metconEngine';
import type {
  MetconEquipmentRequirementGroup,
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

function compareCandidatesByVariantId(a: MetconCandidate, b: MetconCandidate): number {
  if (a.variantId === b.variantId) return 0;
  return a.variantId < b.variantId ? -1 : 1;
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

function areStringSetsEquivalent(
  a: readonly string[] | undefined | null,
  b: readonly string[] | undefined | null
): boolean {
  const arrA = a ? Array.from(new Set(a)).sort() : [];
  const arrB = b ? Array.from(new Set(b)).sort() : [];
  if (arrA.length !== arrB.length) return false;
  for (let i = 0; i < arrA.length; i++) {
    if (arrA[i] !== arrB[i]) return false;
  }
  return true;
}

function arePrescriptionsEquivalent(
  a: readonly MetconPrescriptionRange[] | undefined | null,
  b: readonly MetconPrescriptionRange[] | undefined | null
): boolean {
  const normA = (a ?? []).map(r => `${r.unit}:${r.min}:${r.max}`).sort();
  const normB = (b ?? []).map(r => `${r.unit}:${r.min}:${r.max}`).sort();
  if (normA.length !== normB.length) return false;
  for (let i = 0; i < normA.length; i++) {
    if (normA[i] !== normB[i]) return false;
  }
  return true;
}

function areEquipmentReqsEquivalent(
  a: readonly MetconEquipmentRequirementGroup[] | undefined | null,
  b: readonly MetconEquipmentRequirementGroup[] | undefined | null
): boolean {
  const normA = (a ?? [])
    .map(g => (Array.isArray(g) ? [...g].sort().join('+') : ''))
    .sort();
  const normB = (b ?? [])
    .map(g => (Array.isArray(g) ? [...g].sort().join('+') : ''))
    .sort();
  if (normA.length !== normB.length) return false;
  for (let i = 0; i < normA.length; i++) {
    if (normA[i] !== normB[i]) return false;
  }
  return true;
}

/**
 * Checks whether two candidates with the same variantId have strictly equivalent domain representations.
 * Examines all attributes that can influence selection, prescriptions, scoring, eligibility, or execution.
 * Unordered collections (e.g. secondary patterns/muscles, restrictions) are compared set-wise.
 */
function areCandidatesEquivalent(a: MetconCandidate, b: MetconCandidate): boolean {
  if (a.variantId !== b.variantId) return false;
  if (a.name !== b.name) return false;
  if (a.category !== b.category) return false;
  if (a.equipment !== b.equipment) return false;
  if (a.isBodyweight !== b.isBodyweight) return false;
  if (a.isCardio !== b.isCardio) return false;
  if (a.primaryPattern !== b.primaryPattern) return false;
  if (a.primaryMuscleGroup !== b.primaryMuscleGroup) return false;
  if (a.defaultWeightKg !== b.defaultWeightKg) return false;
  if ((a.note ?? '') !== (b.note ?? '')) return false;

  if (!areStringSetsEquivalent(a.secondaryPatterns, b.secondaryPatterns)) return false;
  if (!areStringSetsEquivalent(a.secondaryMuscles, b.secondaryMuscles)) return false;
  if (!arePrescriptionsEquivalent(a.prescriptions, b.prescriptions)) return false;
  if (!areStringSetsEquivalent(a.allowedFormats, b.allowedFormats)) return false;
  if (getCandidateRedundancyGroup(a) !== getCandidateRedundancyGroup(b)) return false;

  // Metadata domain equivalence
  const metaA = a.metadata;
  const metaB = b.metadata;
  if (!metaA && !metaB) return true;
  if (!metaA || !metaB) return false;

  if (metaA.jointImpact !== metaB.jointImpact) return false;
  if (metaA.lumbarLoad !== metaB.lumbarLoad) return false;
  if (metaA.axialLoad !== metaB.axialLoad) return false;
  if (metaA.technicalComplexity !== metaB.technicalComplexity) return false;
  if (metaA.eligibility !== metaB.eligibility) return false;
  if (metaA.loadMode !== metaB.loadMode) return false;
  if ((metaA.eligibilityNotes ?? '') !== (metaB.eligibilityNotes ?? '')) return false;
  if (
    (metaA.redundancyGroup ?? '').trim().toLowerCase() !==
    (metaB.redundancyGroup ?? '').trim().toLowerCase()
  ) {
    return false;
  }

  if (!areStringSetsEquivalent(metaA.eligibilityRestrictions, metaB.eligibilityRestrictions)) return false;
  if (!areStringSetsEquivalent(metaA.allowedFormats, metaB.allowedFormats)) return false;
  if (!areStringSetsEquivalent(metaA.environmentRequirements, metaB.environmentRequirements)) return false;
  if (!arePrescriptionsEquivalent(metaA.prescriptions, metaB.prescriptions)) return false;
  if (!areEquipmentReqsEquivalent(metaA.equipmentRequirements, metaB.equipmentRequirements)) return false;

  return true;
}

/**
 * Deterministically deduplicates candidate objects sharing the same variantId.
 * - If duplicates have equivalent metadata, keeps one representative copy deterministically.
 * - If duplicates have conflicting metadata, excludes the variantId completely (never picks arbitrarily).
 * The operation is 100% independent of array ordering.
 */
function deduplicateCandidatePool(
  candidates: readonly MetconCandidate[]
): readonly MetconCandidate[] {
  // Group by variantId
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

  // Sort keys alphabetically for canonical deterministic processing
  const sortedIds = Array.from(groups.keys()).sort();

  for (const id of sortedIds) {
    const list = groups.get(id)!;
    if (list.length === 1) {
      result.push(list[0]);
    } else {
      // Check if all entries in the group are equivalent
      const first = list[0];
      const allEquivalent = list.slice(1).every(item => areCandidatesEquivalent(first, item));
      if (allEquivalent) {
        result.push(first);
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
