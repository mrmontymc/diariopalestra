import type {
  ConditioningProfileRuleSet,
  MetconConstraintSet,
} from '../types/metconEngine';
import type { TechnicalComplexityLevel } from '../types/workout';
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
  readonly profile?: ConditioningProfileRuleSet | null;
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
    candidate.metadata.redundancyGroup ??
    candidate.variant.metconMetadata?.redundancyGroup;
  if (typeof group === 'string' && group.trim().length > 0) {
    return group.trim().toLowerCase();
  }
  return null;
}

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
    const candidateLevel = candidate.metadata.technicalComplexity ?? 'intermediate';
    const userLevelCap = COMPLEXITY_ORDER[constraints.userLevel] ?? 2;
    const candidateRank = COMPLEXITY_ORDER[candidateLevel] ?? 2;
    if (candidateRank > userLevelCap) {
      return false;
    }
  }

  // 2. High-impact post-fatigue exclusion
  if (constraints.excludeHighImpactPostFatigue) {
    const restrictions = candidate.metadata.eligibilityRestrictions;
    if (restrictions && restrictions.includes('high_impact_excluded_post_fatigue')) {
      return false;
    }
    if (candidate.metadata.jointImpact === 'high') {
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
        if (!candidate.isBodyweight || candidate.metadata.loadMode === 'required') {
          return false;
        }
      }
      if (hc.kind === 'restriction_evaluation_policy') {
        const restrictions = candidate.metadata.eligibilityRestrictions;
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

  // Check if constraints have explicit structural rules on cardio
  if (constraints?.hardConstraints) {
    for (const hc of constraints.hardConstraints) {
      if (hc.kind === 'bodyweight_only') {
        // Bodyweight only does not prohibit cardio, but restricts equipment
      }
    }
  }

  // Default to prefer_if_available: include cardio if candidates are available and valid
  return 'prefer_if_available';
}

/**
 * Pure generator of pruned candidate tuples for METCON composition.
 *
 * Guaranteed invariants:
 * 1. Zero duplicate variantIds within any tuple.
 * 2. At most 1 candidate per redundancyGroup within any tuple.
 * 3. Exact functional count matches targetFunctionalCount (never relaxed).
 * 4. Cardio structural policy respected (required, prohibited, optional, prefer_if_available).
 * 5. Deterministic output independent of input pool ordering (pre-sorted canonically by variantId).
 * 6. Early pruning during combination search before full tuple materialization.
 * 7. Zero input mutations.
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

  // 1. Deduplicate by variantId and filter functional candidates against constraints
  const seenFunctionalIds = new Set<string>();
  const validFunctionals: MetconCandidate[] = [];

  for (const candidate of functionalCandidates) {
    if (!candidate || typeof candidate.variantId !== 'string') continue;
    if (seenFunctionalIds.has(candidate.variantId)) continue;
    seenFunctionalIds.add(candidate.variantId);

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

  // 2. Deduplicate and filter cardio candidates
  const seenCardioIds = new Set<string>();
  const validCardio: MetconCandidate[] = [];

  for (const candidate of cardioCandidates) {
    if (!candidate || typeof candidate.variantId !== 'string') continue;
    if (seenCardioIds.has(candidate.variantId)) continue;
    seenCardioIds.add(candidate.variantId);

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
