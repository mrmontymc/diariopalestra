import type {
  ConditioningProfileRuleSet,
  MetconConstraintSet,
  MetconIntensityLevel,
  MetconMovementCountValue,
} from '../types/metconEngine';
import type { MetconCandidate } from './metconCandidateAdapter';
import type {
  CompositionScoreBreakdown,
  DimensionScoreDetail,
  ScorableCandidateTuple,
  ScoredCompositionResult,
} from './metconCompositionScorer';
import { METCON_MAX_TOTAL_MOVEMENTS } from './metconProfiles';
import { createMulberry32Prng, hashSeedToUint32 } from './metconSeed';
import {
  resolveCardioPolicy,
  type CandidateTuple,
  type MetconCardioStructuralPolicy,
  type MetconSpaceGenerationDiagnostics,
} from './metconSpaceGenerator';

export type SelectionFallbackLevel =
  | 'none'
  | 'level_1_count_reduction'
  | 'level_2_conditional_admission';

export type SelectionTemporalEvaluability =
  | 'evaluable'
  | 'fully_evaluable'
  | 'partially_evaluable'
  | 'not_applicable'
  | 'not_evaluable';

/**
 * Minimal non-persistent selection provenance metadata for cross-partition discrete tiers (MCP-2-B).
 * Omitted metadata is never promoted to `'none'` or `'evaluable'`.
 */
export interface CandidateSelectionMetadata {
  readonly fallbackLevel?: SelectionFallbackLevel;
  readonly temporalEvaluability?: SelectionTemporalEvaluability;
}

export interface ScoredCandidateEntry<
  TTuple extends ScorableCandidateTuple = CandidateTuple,
> {
  readonly tuple: TTuple;
  readonly scored: ScoredCompositionResult;
  readonly selectionMetadata?: CandidateSelectionMetadata;
}

export interface MetconCompositionSelectorParams<
  TTuple extends ScorableCandidateTuple = CandidateTuple,
> {
  readonly candidates: readonly ScoredCandidateEntry<TTuple>[];
  readonly constraints?: MetconConstraintSet | null;
  readonly profile?: ConditioningProfileRuleSet | null;
  readonly cardioPolicy?: MetconCardioStructuralPolicy;
  readonly intensity?: MetconIntensityLevel | null;
  readonly seed: string;
  readonly allowCardioOnly?: boolean;
  readonly requestedFunctionalCount?: MetconMovementCountValue | null;
  readonly requestedCardioCount?: MetconMovementCountValue | null;
}

export interface PartitionCardinality {
  readonly functionalCount: number;
  readonly cardioCount: number;
}

export type CrossPartitionSelectionTier =
  | 'none'
  | 'single_partition'
  | 'level_1_fallback_provenance'
  | 'level_2_temporal_evaluability'
  | 'level_3_dimension_completeness'
  | 'soft_cardio_preference'
  | 'level_4_seeded_tie_break';

export type PartitionExclusionReason =
  | 'explicit_functional_count_mismatch'
  | 'explicit_cardio_count_mismatch'
  | 'cardio_policy_required_mismatch'
  | 'cardio_policy_prohibited_mismatch'
  | 'invalid_requested_cardinality';

export interface ExcludedPartitionDiagnostic {
  readonly partitionKey: string;
  readonly functionalCount: number;
  readonly cardioCount: number;
  readonly candidateCount: number;
  readonly reason: PartitionExclusionReason;
}

export interface MetconSelectionDiagnostics {
  readonly evaluatedCount: number;
  readonly validCount: number;
  readonly paretoFrontierCount: number;
  readonly candidatePoolCount: number;
  readonly allDimensionsNonEvaluable: boolean;
  readonly effectiveCardioPolicy: MetconCardioStructuralPolicy;
  readonly hadPriorContextCardio: boolean;
  readonly selectedHasCardio: boolean;
  readonly selectedVariantIds: readonly string[];
  readonly selectionReasons: readonly string[];
  readonly examinedPartitionCount?: number;
  readonly validPartitionCount?: number;
  readonly nonEmptyFrontierPartitionCount?: number;
  readonly selectedPartition?: PartitionCardinality | null;
  readonly crossPartitionDecisionLevel?: CrossPartitionSelectionTier;
  readonly tieBreakReason?: string | null;
  readonly excludedPartitions?: readonly ExcludedPartitionDiagnostic[];
  readonly validationAttempts?: number;
  readonly maxValidationAttempts?: number;
  readonly remainingValidationAttempts?: number;
  readonly rejectedByValidationCount?: number;
  readonly validationBudgetExhausted?: boolean;
  readonly validationAttemptsByFormat?: Readonly<Partial<Record<string, number>>>;
  readonly attemptedFormats?: readonly string[];
  readonly skippedFormatsDueToBudget?: readonly string[];
  readonly spaceDiagnostics?: MetconSpaceGenerationDiagnostics;
}

export interface MetconSelectionResult<
  TTuple extends ScorableCandidateTuple = CandidateTuple,
> {
  readonly selected: ScoredCandidateEntry<TTuple> | null;
  readonly frontier: readonly ScoredCandidateEntry<TTuple>[];
  readonly pool: readonly ScoredCandidateEntry<TTuple>[];
  readonly diagnostics: MetconSelectionDiagnostics;
}

type ScoreDimensionKey = keyof CompositionScoreBreakdown;

const SCORE_DIMENSIONS: readonly ScoreDimensionKey[] = [
  'motorPattern',
  'muscleDistribution',
  'jointSpinalStress',
  'profileAffinity',
  'contextSynergy',
];

const PARETO_EPSILON = 1e-9;

function compareAsciiStrings(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function getFiniteScore(detail: DimensionScoreDetail | undefined): number | null {
  if (!detail) return null;
  return typeof detail.score === 'number' && Number.isFinite(detail.score)
    ? detail.score
    : null;
}

function hasAnyEvaluableNumericScore(scored: ScoredCompositionResult): boolean {
  for (const dim of SCORE_DIMENSIONS) {
    if (getFiniteScore(scored.breakdown[dim]) !== null) {
      return true;
    }
  }
  return false;
}

function countPartialOrMissingApplicableDims(scored: ScoredCompositionResult): number {
  let count = 0;
  for (const dim of SCORE_DIMENSIONS) {
    const detail = scored.breakdown[dim];
    if (
      detail.evaluability === 'partially_evaluable' ||
      detail.evaluability === 'not_evaluable'
    ) {
      count++;
    }
  }
  return count;
}

/**
 * Discrete rank for Level 1 (Fallback provenance):
 * - 0: explicit 'none' (proven non-fallback)
 * - 1: explicit 'level_1_count_reduction'
 * - 2: explicit 'level_2_conditional_admission'
 * - 3: unspecified / missing (never promoted to 'none')
 */
function getFallbackProvenanceRank(
  entry: ScoredCandidateEntry<ScorableCandidateTuple>
): number {
  const level = entry.selectionMetadata?.fallbackLevel;
  if (level === 'none') return 0;
  if (level === 'level_1_count_reduction') return 1;
  if (level === 'level_2_conditional_admission') return 2;
  return 3;
}

/**
 * Discrete rank for Level 2 (Temporal evaluability):
 * - 0: completely evaluable ('evaluable' | 'fully_evaluable')
 * - 1: 'partially_evaluable'
 * - 2: 'not_applicable'
 * - 3: 'not_evaluable'
 * - 4: unspecified / missing (never promoted to 'evaluable')
 */
function getTemporalEvaluabilityRank(
  entry: ScoredCandidateEntry<ScorableCandidateTuple>
): number {
  const ev = entry.selectionMetadata?.temporalEvaluability;
  if (ev === 'evaluable' || ev === 'fully_evaluable') return 0;
  if (ev === 'partially_evaluable') return 1;
  if (ev === 'not_applicable') return 2;
  if (ev === 'not_evaluable') return 3;
  return 4;
}

function isValidRequestedCardinalityCount(
  value: unknown
): value is MetconMovementCountValue {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= METCON_MAX_TOTAL_MOVEMENTS
  );
}

function resolveTupleCardios(
  tuple: ScorableCandidateTuple
): { readonly ok: boolean; readonly cardios: readonly MetconCandidate[] } {
  if (tuple.cardios !== undefined) {
    if (!Array.isArray(tuple.cardios)) {
      return { ok: false, cardios: [] };
    }
    return { ok: true, cardios: tuple.cardios };
  }
  if (tuple.cardio !== undefined) {
    return { ok: true, cardios: [tuple.cardio] };
  }
  return { ok: true, cardios: [] };
}

export function getCanonicalScoredCandidateKey(
  entry: ScoredCandidateEntry<ScorableCandidateTuple>
): string {
  return [...entry.scored.candidateVariantIds]
    .sort(compareAsciiStrings)
    .join('|');
}

/**
 * Pure Pareto dominance relation on multidimensional `ScoredCompositionResult` objects.
 *
 * Strict invariants:
 * - Never sums or weights dimensions (`totalScore` remains `null`).
 * - Never coerces `null`, `'not_applicable'`, `'partially_evaluable'`, or `'not_evaluable'` to `0`.
 * - Evaluates ALL contract dimensions (`SCORE_DIMENSIONS`); no dimension is removed on fallback.
 * - Never compares cardinalities directly; cross-cardinality filtering is handled via partitioning.
 * - Candidate `a` strictly Pareto-dominates `b` iff:
 *   1. On every dimension where `b` has a finite numeric score, `a` ALSO has a finite numeric score >= `b`.
 *   2. On every dimension where both have finite scores, `a >= b`.
 *   3. Either `a > b` strictly on at least one shared numeric dimension, OR `a` has a finite numeric score
 *      on a dimension where `b` is `'partially_evaluable'` / `'not_evaluable'` (`score === null`) while
 *      matching `b` on all other evaluated dimensions.
 */
export function paretoDominates(
  a: ScoredCompositionResult,
  b: ScoredCompositionResult
): boolean {
  let strictlyBetterOnSharedDim = false;
  let strictlyMoreComplete = false;

  for (const dim of SCORE_DIMENSIONS) {
    const detA = a.breakdown[dim];
    const detB = b.breakdown[dim];
    const valA = getFiniteScore(detA);
    const valB = getFiniteScore(detB);

    if (valA !== null && valB !== null) {
      if (valA < valB - PARETO_EPSILON) {
        return false;
      }
      if (valA > valB + PARETO_EPSILON) {
        strictlyBetterOnSharedDim = true;
      }
    } else if (valA === null && valB !== null) {
      // `a` lacks an evaluated score that `b` has -> `a` cannot dominate `b`
      return false;
    } else if (valA !== null && valB === null) {
      // `a` is evaluable where `b` is not
      if (
        detB.evaluability === 'partially_evaluable' ||
        detB.evaluability === 'not_evaluable'
      ) {
        strictlyMoreComplete = true;
      }
    }
  }

  return strictlyBetterOnSharedDim || strictlyMoreComplete;
}

/**
 * Extracts the non-dominated Pareto frontier sorted canonically by variantIds (order-independent).
 */
export function computeParetoFrontier<
  T extends { readonly scored: ScoredCompositionResult },
>(items: readonly T[]): T[] {
  if (items.length === 0) return [];

  // Deduplicate/sort canonically first so dominance computation is deterministic regardless of input order.
  const sorted = [...items].sort((a, b) =>
    compareAsciiStrings(
      [...a.scored.candidateVariantIds].sort(compareAsciiStrings).join('|'),
      [...b.scored.candidateVariantIds].sort(compareAsciiStrings).join('|')
    )
  );

  const frontier: T[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const cand = sorted[i];
    let isDominated = false;
    for (let j = 0; j < sorted.length; j++) {
      if (i === j) continue;
      if (paretoDominates(sorted[j].scored, cand.scored)) {
        isDominated = true;
        break;
      }
    }
    if (!isDominated) {
      frontier.push(cand);
    }
  }

  return frontier;
}

interface PartitionBucket<TTuple extends ScorableCandidateTuple> {
  readonly partitionKey: string;
  readonly functionalCount: number;
  readonly cardioCount: number;
  readonly entries: ScoredCandidateEntry<TTuple>[];
}

interface EvaluatedPartition<TTuple extends ScorableCandidateTuple> {
  readonly partitionKey: string;
  readonly functionalCount: number;
  readonly cardioCount: number;
  readonly hasCardio: boolean;
  readonly frontier: ScoredCandidateEntry<TTuple>[];
  readonly pool: ScoredCandidateEntry<TTuple>[];
  readonly allDimensionsNonEvaluable: boolean;
  readonly fallbackRank: number;
  readonly temporalRank: number;
  readonly minMissingDims: number;
}

function narrowPoolByDiscreteTiers<TTuple extends ScorableCandidateTuple>(
  entries: readonly ScoredCandidateEntry<TTuple>[],
  includeCompleteness: boolean
): {
  readonly pool: ScoredCandidateEntry<TTuple>[];
  readonly fallbackRank: number;
  readonly temporalRank: number;
  readonly minMissingDims: number;
} {
  let minFallback = Infinity;
  for (const e of entries) {
    const rank = getFallbackProvenanceRank(e);
    if (rank < minFallback) minFallback = rank;
  }
  const afterFallback = entries.filter(e => getFallbackProvenanceRank(e) === minFallback);

  let minTemporal = Infinity;
  for (const e of afterFallback) {
    const rank = getTemporalEvaluabilityRank(e);
    if (rank < minTemporal) minTemporal = rank;
  }
  const afterTemporal = afterFallback.filter(
    e => getTemporalEvaluabilityRank(e) === minTemporal
  );

  let minMissing = SCORE_DIMENSIONS.length;
  let finalPool = [...afterTemporal];
  if (includeCompleteness) {
    minMissing = Infinity;
    for (const e of afterTemporal) {
      const missing = countPartialOrMissingApplicableDims(e.scored);
      if (missing < minMissing) minMissing = missing;
    }
    finalPool = afterTemporal.filter(
      e => countPartialOrMissingApplicableDims(e.scored) === minMissing
    );
  }

  finalPool.sort((a, b) =>
    compareAsciiStrings(
      getCanonicalScoredCandidateKey(a),
      getCanonicalScoredCandidateKey(b)
    )
  );

  return {
    pool: finalPool,
    fallbackRank: minFallback,
    temporalRank: minTemporal,
    minMissingDims: minMissing,
  };
}

/**
 * Deterministic, input-order-independent multidimensional selector over intra-partition Pareto frontiers.
 *
 * Guarantees (MCP-2-B / DA-1 / DA-2):
 * - Zero composite weighted sums (`totalScore === null` preserved end-to-end).
 * - Zero cross-cardinality Pareto dominance comparisons (`computeParetoFrontier` strictly per `(f, c)`).
 * - Zero arbitrary balanced-floor tolerances or undocumented magic coefficients.
 * - Zero `null -> 0` coercion across missing/not_applicable/partially_evaluable/not_evaluable dimensions.
 * - Discrete cross-partition hierarchy:
 *   1. Fallback provenance (`none` > `L1` > `L2` > unspecified)
 *   2. Temporal evaluability (`evaluable` > `partially_evaluable` > `not_applicable` > `not_evaluable` > unspecified)
 *   3. 5D evaluability completeness (`evaluable` > `allDimensionsNonEvaluable`, fewer partial/missing applicable dims)
 *   4. Binary soft cardio resolution (`prefer_if_available` when `!hadPriorContextCardio`: `c > 0` vs `c === 0`, never `c >= 2` over `c === 1`)
 *   5. Deterministic seeded tie-break over canonically ordered surviving partitions and Pareto pool.
 */
export function selectScoredComposition<
  TTuple extends ScorableCandidateTuple = CandidateTuple,
>(
  params: MetconCompositionSelectorParams<TTuple>
): MetconSelectionResult<TTuple> {
  const {
    candidates,
    constraints,
    profile,
    cardioPolicy,
    seed,
    allowCardioOnly = false,
    requestedFunctionalCount,
    requestedCardioCount,
  } = params;
  const effectiveCardioPolicy = resolveCardioPolicy(constraints, { cardioPolicy });

  const hadPriorContextCardio =
    constraints?.softPreferences?.some(
      p => p.kind === 'context_cardio_presence_to_consider'
    ) ?? false;

  const hasExplicitFnCount =
    requestedFunctionalCount !== undefined && requestedFunctionalCount !== null;
  const hasExplicitCrCount =
    requestedCardioCount !== undefined && requestedCardioCount !== null;
  const validExplicitFn =
    !hasExplicitFnCount || isValidRequestedCardinalityCount(requestedFunctionalCount);
  const validExplicitCr =
    !hasExplicitCrCount || isValidRequestedCardinalityCount(requestedCardioCount);
  const combinedExceedsOrZero =
    hasExplicitFnCount &&
    hasExplicitCrCount &&
    validExplicitFn &&
    validExplicitCr &&
    (requestedFunctionalCount + requestedCardioCount === 0 ||
      requestedFunctionalCount + requestedCardioCount > METCON_MAX_TOTAL_MOVEMENTS);
  const hasInvalidRequestedCardinality =
    !validExplicitFn || !validExplicitCr || combinedExceedsOrZero;

  const isAllowCardioOnly = allowCardioOnly === true;
  const structurallyValid: Array<{
    readonly entry: ScoredCandidateEntry<TTuple>;
    readonly functionalCount: number;
    readonly cardioCount: number;
  }> = [];

  for (const entry of candidates) {
    if (
      !entry ||
      !entry.tuple ||
      !entry.scored ||
      entry.scored.totalScore !== null ||
      typeof entry.scored.hasCardio !== 'boolean' ||
      !Array.isArray(entry.scored.candidateVariantIds) ||
      !Array.isArray(entry.tuple.functionals)
    ) {
      continue;
    }

    const cardioResolution = resolveTupleCardios(entry.tuple);
    if (!cardioResolution.ok) {
      continue;
    }

    const functionals = entry.tuple.functionals;
    const cardios = cardioResolution.cardios;
    const totalMovements = functionals.length + cardios.length;
    if (totalMovements === 0 || totalMovements > METCON_MAX_TOTAL_MOVEMENTS) {
      continue;
    }
    if (functionals.length === 0 && !isAllowCardioOnly) {
      continue;
    }

    const tupleHasCardio = cardios.length > 0;
    if (entry.scored.hasCardio !== tupleHasCardio) {
      continue;
    }

    const seenIds = new Set<string>();
    let validMovements = true;
    for (const f of functionals) {
      if (
        !f ||
        typeof f !== 'object' ||
        f.isCardio !== false ||
        typeof f.variantId !== 'string' ||
        f.variantId.length === 0 ||
        seenIds.has(f.variantId)
      ) {
        validMovements = false;
        break;
      }
      seenIds.add(f.variantId);
    }
    if (!validMovements) continue;

    for (const c of cardios) {
      if (
        !c ||
        typeof c !== 'object' ||
        c.isCardio !== true ||
        typeof c.variantId !== 'string' ||
        c.variantId.length === 0 ||
        seenIds.has(c.variantId)
      ) {
        validMovements = false;
        break;
      }
      seenIds.add(c.variantId);
    }
    if (!validMovements) continue;

    // Validate exact set equality (order-independent, zero duplicates, zero missing/extra IDs)
    // between tuple movement variantIds and scored.candidateVariantIds without mutating scored.
    const scoredIds = entry.scored.candidateVariantIds;
    if (scoredIds.length !== seenIds.size) {
      continue;
    }
    const scoredIdSet = new Set<string>();
    let consistentScoredIds = true;
    for (const id of scoredIds) {
      if (
        typeof id !== 'string' ||
        id.length === 0 ||
        scoredIdSet.has(id) ||
        !seenIds.has(id)
      ) {
        consistentScoredIds = false;
        break;
      }
      scoredIdSet.add(id);
    }
    if (!consistentScoredIds || scoredIdSet.size !== seenIds.size) {
      continue;
    }

    structurallyValid.push({
      entry,
      functionalCount: functionals.length,
      cardioCount: cardios.length,
    });
  }

  if (structurallyValid.length === 0) {
    return {
      selected: null,
      frontier: [],
      pool: [],
      diagnostics: {
        evaluatedCount: candidates.length,
        validCount: 0,
        paretoFrontierCount: 0,
        candidatePoolCount: 0,
        allDimensionsNonEvaluable: false,
        effectiveCardioPolicy,
        hadPriorContextCardio,
        selectedHasCardio: false,
        selectedVariantIds: [],
        selectionReasons: [
          'Nessuna composizione strutturalmente valida disponibile per la selezione.',
        ],
        examinedPartitionCount: 0,
        validPartitionCount: 0,
        nonEmptyFrontierPartitionCount: 0,
        selectedPartition: null,
        crossPartitionDecisionLevel: 'none',
        tieBreakReason: null,
        excludedPartitions: [],
      },
    };
  }

  // Group structurally valid entries strictly by cardinality partition `(f, c)`.
  const bucketMap = new Map<string, PartitionBucket<TTuple>>();
  for (const item of structurallyValid) {
    const key = `${item.functionalCount}:${item.cardioCount}`;
    const existing = bucketMap.get(key);
    if (existing) {
      existing.entries.push(item.entry);
    } else {
      bucketMap.set(key, {
        partitionKey: key,
        functionalCount: item.functionalCount,
        cardioCount: item.cardioCount,
        entries: [item.entry],
      });
    }
  }

  const orderedBuckets = Array.from(bucketMap.values()).sort((a, b) =>
    a.functionalCount !== b.functionalCount
      ? a.functionalCount - b.functionalCount
      : a.cardioCount - b.cardioCount
  );

  const admissibleBuckets: PartitionBucket<TTuple>[] = [];
  const excludedPartitions: ExcludedPartitionDiagnostic[] = [];

  for (const bucket of orderedBuckets) {
    let exclusionReason: PartitionExclusionReason | null = null;
    if (hasInvalidRequestedCardinality) {
      exclusionReason = 'invalid_requested_cardinality';
    } else if (hasExplicitFnCount && bucket.functionalCount !== requestedFunctionalCount) {
      exclusionReason = 'explicit_functional_count_mismatch';
    } else if (hasExplicitCrCount && bucket.cardioCount !== requestedCardioCount) {
      exclusionReason = 'explicit_cardio_count_mismatch';
    } else if (effectiveCardioPolicy === 'prohibited' && bucket.cardioCount > 0) {
      exclusionReason = 'cardio_policy_prohibited_mismatch';
    } else if (effectiveCardioPolicy === 'required' && bucket.cardioCount === 0) {
      exclusionReason = 'cardio_policy_required_mismatch';
    }

    if (exclusionReason !== null) {
      excludedPartitions.push({
        partitionKey: bucket.partitionKey,
        functionalCount: bucket.functionalCount,
        cardioCount: bucket.cardioCount,
        candidateCount: bucket.entries.length,
        reason: exclusionReason,
      });
    } else {
      admissibleBuckets.push(bucket);
    }
  }

  if (admissibleBuckets.length === 0) {
    return {
      selected: null,
      frontier: [],
      pool: [],
      diagnostics: {
        evaluatedCount: candidates.length,
        validCount: 0,
        paretoFrontierCount: 0,
        candidatePoolCount: 0,
        allDimensionsNonEvaluable: false,
        effectiveCardioPolicy,
        hadPriorContextCardio,
        selectedHasCardio: false,
        selectedVariantIds: [],
        selectionReasons: [
          'Nessuna partizione compatibile con i vincoli espliciti di cardinalità o con la policy cardio.',
        ],
        examinedPartitionCount: orderedBuckets.length,
        validPartitionCount: 0,
        nonEmptyFrontierPartitionCount: 0,
        selectedPartition: null,
        crossPartitionDecisionLevel: 'none',
        tieBreakReason: null,
        excludedPartitions: Object.freeze(excludedPartitions),
      },
    };
  }

  let totalAdmissibleValidCount = 0;
  const evaluatedPartitions: EvaluatedPartition<TTuple>[] = [];
  const allPartitionFrontiers: ScoredCandidateEntry<TTuple>[] = [];
  let nonEmptyFrontierPartitionCount = 0;

  for (const bucket of admissibleBuckets) {
    totalAdmissibleValidCount += bucket.entries.length;
    const canonicalEntries = [...bucket.entries].sort((a, b) =>
      compareAsciiStrings(
        getCanonicalScoredCandidateKey(a),
        getCanonicalScoredCandidateKey(b)
      )
    );

    const evaluable = canonicalEntries.filter(e => hasAnyEvaluableNumericScore(e.scored));

    if (evaluable.length > 0) {
      // Strictly intra-partition 5D Pareto frontier (zero cross-cardinality dominance).
      const partitionFrontier = computeParetoFrontier(evaluable);
      if (partitionFrontier.length > 0) {
        nonEmptyFrontierPartitionCount++;
        allPartitionFrontiers.push(...partitionFrontier);
      }
      const narrowed = narrowPoolByDiscreteTiers(partitionFrontier, true);
      evaluatedPartitions.push({
        partitionKey: bucket.partitionKey,
        functionalCount: bucket.functionalCount,
        cardioCount: bucket.cardioCount,
        hasCardio: bucket.cardioCount > 0,
        frontier: partitionFrontier,
        pool: narrowed.pool,
        allDimensionsNonEvaluable: false,
        fallbackRank: narrowed.fallbackRank,
        temporalRank: narrowed.temporalRank,
        minMissingDims: narrowed.minMissingDims,
      });
    } else {
      const narrowed = narrowPoolByDiscreteTiers(canonicalEntries, false);
      evaluatedPartitions.push({
        partitionKey: bucket.partitionKey,
        functionalCount: bucket.functionalCount,
        cardioCount: bucket.cardioCount,
        hasCardio: bucket.cardioCount > 0,
        frontier: [],
        pool: narrowed.pool,
        allDimensionsNonEvaluable: true,
        fallbackRank: narrowed.fallbackRank,
        temporalRank: narrowed.temporalRank,
        minMissingDims: SCORE_DIMENSIONS.length,
      });
    }
  }

  allPartitionFrontiers.sort((a, b) =>
    compareAsciiStrings(
      getCanonicalScoredCandidateKey(a),
      getCanonicalScoredCandidateKey(b)
    )
  );

  // Discrete cross-partition selection (DA-1 / DA-2) — never compares 5D numeric scores across partitions.
  let surviving = [...evaluatedPartitions];
  let crossPartitionDecisionLevel: CrossPartitionSelectionTier =
    surviving.length === 1 ? 'single_partition' : 'level_4_seeded_tie_break';

  const reasons: string[] = [
    `Partizioni valutate: ${evaluatedPartitions.length} su ${orderedBuckets.length} esaminate (Pareto 5D calcolato esclusivamente intra-partizione, nessuna somma pesata).`,
  ];

  if (surviving.length > 1) {
    // Level 1: Fallback provenance
    const bestFallback = Math.min(...surviving.map(p => p.fallbackRank));
    const afterL1 = surviving.filter(p => p.fallbackRank === bestFallback);
    if (afterL1.length < surviving.length) {
      surviving = afterL1;
      reasons.push(
        `Livello 1 (provenienza fallback): mantenute ${surviving.length} partizioni con migliore stato di fallback.`
      );
      if (surviving.length === 1) {
        crossPartitionDecisionLevel = 'level_1_fallback_provenance';
      }
    }
  }

  if (surviving.length > 1) {
    // Level 2: Temporal evaluability
    const bestTemporal = Math.min(...surviving.map(p => p.temporalRank));
    const afterL2 = surviving.filter(p => p.temporalRank === bestTemporal);
    if (afterL2.length < surviving.length) {
      surviving = afterL2;
      reasons.push(
        `Livello 2 (valutabilità temporale): mantenute ${surviving.length} partizioni con migliore valutabilità temporale.`
      );
      if (surviving.length === 1) {
        crossPartitionDecisionLevel = 'level_2_temporal_evaluability';
      }
    }
  }

  if (surviving.length > 1) {
    // Level 3: Completeness across the 5 dimensions
    const hasEvaluablePartition = surviving.some(p => !p.allDimensionsNonEvaluable);
    let afterL3 = hasEvaluablePartition
      ? surviving.filter(p => !p.allDimensionsNonEvaluable)
      : [...surviving];

    if (hasEvaluablePartition) {
      const bestMissing = Math.min(...afterL3.map(p => p.minMissingDims));
      afterL3 = afterL3.filter(p => p.minMissingDims === bestMissing);
    }

    if (afterL3.length < surviving.length) {
      surviving = afterL3;
      reasons.push(
        `Livello 3 (completezza valutativa 5D): mantenute ${surviving.length} partizioni con migliore completezza dimensionale.`
      );
      if (surviving.length === 1) {
        crossPartitionDecisionLevel = 'level_3_dimension_completeness';
      }
    }
  }

  // Binary soft cardio preference (DA-2: c > 0 vs c === 0; never rewards c >= 2 over c === 1)
  if (effectiveCardioPolicy === 'prefer_if_available' && !hadPriorContextCardio) {
    const cardioPartitions = surviving.filter(p => p.hasCardio);
    if (cardioPartitions.length > 0 && cardioPartitions.length < surviving.length) {
      surviving = cardioPartitions;
      reasons.push(
        `Preferenza cardio soft binaria ("prefer_if_available"${profile ? ` per profilo "${profile.id}"` : ''}): privilegiate partizioni con almeno una stazione cardio.`
      );
      if (surviving.length === 1) {
        crossPartitionDecisionLevel = 'soft_cardio_preference';
      }
    }
  } else if (effectiveCardioPolicy === 'prefer_if_available' && hadPriorContextCardio) {
    reasons.push(
      'Attività cardio già presente nel contesto: mantenuto il confronto discreto tra partizioni con e senza cardio aggiuntivo.'
    );
  }

  // Level 4: Deterministic seeded tie-break across surviving partitions, then intra-partition Pareto pool.
  surviving.sort((a, b) =>
    a.functionalCount !== b.functionalCount
      ? a.functionalCount - b.functionalCount
      : a.cardioCount - b.cardioCount
  );

  let winningPartition: EvaluatedPartition<TTuple>;
  if (surviving.length === 1) {
    winningPartition = surviving[0];
  } else {
    crossPartitionDecisionLevel = 'level_4_seeded_tie_break';
    const partitionPrng = createMulberry32Prng(
      hashSeedToUint32(`${seed}::pareto_partition`)
    );
    const partitionIdx = Math.min(
      surviving.length - 1,
      Math.floor(partitionPrng() * surviving.length)
    );
    winningPartition = surviving[partitionIdx];
  }

  const winningPool = winningPartition.pool;
  const selPrng = createMulberry32Prng(hashSeedToUint32(`${seed}::pareto_selector`));
  const selectedIdx = Math.min(
    winningPool.length - 1,
    Math.floor(selPrng() * winningPool.length)
  );
  const selected = winningPool[selectedIdx];

  const combinedSurvivingPool = surviving
    .flatMap(p => p.pool)
    .sort((a, b) =>
      compareAsciiStrings(
        getCanonicalScoredCandidateKey(a),
        getCanonicalScoredCandidateKey(b)
      )
    );

  if (winningPartition.allDimensionsNonEvaluable) {
    reasons.push(
      `Tutte le dimensioni di valutazione risultano non valutabili (score=null su ${winningPool.length} composizioni nella partizione (${winningPartition.functionalCount},${winningPartition.cardioCount})): selezione deterministica strutturale senza punteggi inventati.`
    );
  } else {
    reasons.push(
      `Frontiera Pareto intra-partizione (${winningPartition.functionalCount},${winningPartition.cardioCount}): ${winningPartition.frontier.length} composizioni non dominate su ${totalAdmissibleValidCount} valide complessive.`
    );
  }

  let tieBreakReason: string | null = null;
  if (surviving.length > 1 && winningPool.length > 1) {
    tieBreakReason = `Tie-break deterministico da seed tra ${surviving.length} partizioni equivalenti (selezionata (${winningPartition.functionalCount},${winningPartition.cardioCount})) e ${winningPool.length} composizioni Pareto nella partizione.`;
  } else if (surviving.length > 1) {
    tieBreakReason = `Tie-break deterministico da seed tra ${surviving.length} partizioni equivalenti (selezionata (${winningPartition.functionalCount},${winningPartition.cardioCount})).`;
  } else if (winningPool.length > 1) {
    tieBreakReason = `Tie-break deterministico da seed su ${winningPool.length} composizioni Pareto non dominate nella partizione (${winningPartition.functionalCount},${winningPartition.cardioCount}).`;
  }

  if (tieBreakReason !== null) {
    reasons.push(tieBreakReason);
  }

  return {
    selected,
    frontier: allPartitionFrontiers,
    pool: combinedSurvivingPool,
    diagnostics: {
      evaluatedCount: candidates.length,
      validCount: totalAdmissibleValidCount,
      paretoFrontierCount: allPartitionFrontiers.length,
      candidatePoolCount: combinedSurvivingPool.length,
      allDimensionsNonEvaluable: winningPartition.allDimensionsNonEvaluable,
      effectiveCardioPolicy,
      hadPriorContextCardio,
      selectedHasCardio: selected.scored.hasCardio,
      selectedVariantIds: [...selected.scored.candidateVariantIds],
      selectionReasons: Object.freeze(reasons),
      examinedPartitionCount: orderedBuckets.length,
      validPartitionCount: evaluatedPartitions.length,
      nonEmptyFrontierPartitionCount,
      selectedPartition: {
        functionalCount: winningPartition.functionalCount,
        cardioCount: winningPartition.cardioCount,
      },
      crossPartitionDecisionLevel,
      tieBreakReason,
      excludedPartitions: Object.freeze(excludedPartitions),
    },
  };
}

