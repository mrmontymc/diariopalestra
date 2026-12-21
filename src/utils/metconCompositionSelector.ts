import type {
  ConditioningProfileRuleSet,
  MetconConstraintSet,
  MetconIntensityLevel,
} from '../types/metconEngine';
import type {
  CompositionScoreBreakdown,
  DimensionScoreDetail,
  ScoredCompositionResult,
} from './metconCompositionScorer';
import { createMulberry32Prng, hashSeedToUint32 } from './metconSeed';
import {
  resolveCardioPolicy,
  type CandidateTuple,
  type MetconCardioStructuralPolicy,
} from './metconSpaceGenerator';

export interface ScoredCandidateEntry {
  readonly tuple: CandidateTuple;
  readonly scored: ScoredCompositionResult;
}

export interface MetconCompositionSelectorParams {
  readonly candidates: readonly ScoredCandidateEntry[];
  readonly constraints?: MetconConstraintSet | null;
  readonly profile?: ConditioningProfileRuleSet | null;
  readonly cardioPolicy?: MetconCardioStructuralPolicy;
  readonly intensity?: MetconIntensityLevel | null;
  readonly seed: string;
}

export interface MetconSelectionDiagnostics {
  readonly evaluatedCount: number;
  readonly validCount: number;
  readonly paretoFrontierCount: number;
  readonly candidatePoolCount: number;
  readonly effectiveCardioPolicy: MetconCardioStructuralPolicy;
  readonly hadPriorContextCardio: boolean;
  readonly selectedHasCardio: boolean;
  readonly selectedVariantIds: readonly string[];
  readonly selectionReasons: readonly string[];
}

export interface MetconSelectionResult {
  readonly selected: ScoredCandidateEntry | null;
  readonly frontier: readonly ScoredCandidateEntry[];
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
const BALANCED_FLOOR_TOLERANCE = 0.08;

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

function getMinimumEvaluatedScore(scored: ScoredCompositionResult): number | null {
  let minVal: number | null = null;
  for (const dim of SCORE_DIMENSIONS) {
    const val = getFiniteScore(scored.breakdown[dim]);
    if (val !== null) {
      if (minVal === null || val < minVal) {
        minVal = val;
      }
    }
  }
  return minVal;
}

function getCanonicalKey(entry: ScoredCandidateEntry): string {
  return entry.scored.candidateVariantIds.join('|');
}

/**
 * Pure Pareto dominance relation on multidimensional `ScoredCompositionResult` objects.
 *
 * Strict invariants:
 * - Never sums or weights dimensions (`totalScore` remains `null`).
 * - Never coerces `null`, `'not_applicable'`, `'partially_evaluable'`, or `'not_evaluable'` to `0`.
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
      // `a` is evaluable where `b` is not (unless `b` is purely not_applicable while `a` also shouldn't differ on same context)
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
      a.scored.candidateVariantIds.join('|'),
      b.scored.candidateVariantIds.join('|')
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

/**
 * Deterministic, input-order-independent multidimensional selector over Pareto-optimal compositions.
 *
 * Guarantees:
 * - Zero composite weighted sums (`totalScore === null` preserved end-to-end).
 * - Zero `null -> 0` coercion across missing/not_applicable/partially_evaluable dimensions.
 * - Soft cardio preference (`prefer_if_available`) acts here and respects prior context cardio synergy
 *   rather than hard-stripping non-cardio compositions during space generation.
 * - Rejects degenerate unbalanced Pareto outliers via non-weighted balanced floor tolerance.
 * - Reproducible tie-breaking using isolated Mulberry32 PRNG keyed by `seed`.
 */
export function selectScoredComposition(
  params: MetconCompositionSelectorParams
): MetconSelectionResult {
  const { candidates, constraints, profile, cardioPolicy, seed } = params;
  const effectiveCardioPolicy = resolveCardioPolicy(constraints, { cardioPolicy });

  const hadPriorContextCardio =
    constraints?.softPreferences?.some(
      p => p.kind === 'context_cardio_presence_to_consider'
    ) ?? false;

  const validCandidates = candidates.filter(
    entry =>
      entry &&
      entry.tuple &&
      entry.scored &&
      entry.scored.totalScore === null &&
      hasAnyEvaluableNumericScore(entry.scored)
  );

  if (validCandidates.length === 0) {
    return {
      selected: null,
      frontier: [],
      diagnostics: {
        evaluatedCount: candidates.length,
        validCount: 0,
        paretoFrontierCount: 0,
        candidatePoolCount: 0,
        effectiveCardioPolicy,
        hadPriorContextCardio,
        selectedHasCardio: false,
        selectedVariantIds: [],
        selectionReasons: [
          'Nessuna composizione valutabile disponibile per la selezione multidimensionale.',
        ],
      },
    };
  }

  // Canonicalize input before computing Pareto frontier for strict order-independence.
  const canonicalValid = [...validCandidates].sort((a, b) =>
    compareAsciiStrings(getCanonicalKey(a), getCanonicalKey(b))
  );

  const frontier = computeParetoFrontier(canonicalValid);
  const reasons: string[] = [
    `Frontiera Pareto multidimensionale: ${frontier.length} composizioni non dominate su ${canonicalValid.length} valutate (nessuna somma pesata applicata).`,
  ];

  // 1. Soft evaluability completeness filter (never leaves pool empty)
  let minMissingDims = Infinity;
  for (const entry of frontier) {
    const missing = countPartialOrMissingApplicableDims(entry.scored);
    if (missing < minMissingDims) {
      minMissingDims = missing;
    }
  }
  let pool = frontier.filter(
    entry => countPartialOrMissingApplicableDims(entry.scored) === minMissingDims
  );

  // 2. Soft cardio preference resolution on Pareto frontier (D3):
  // If policy is 'prefer_if_available' and there is NO prior context cardio overlap,
  // prefer compositions including cardio when available on the frontier.
  // When prior cardio exists in context, keep both so contextSynergy trade-offs remain selectable.
  if (effectiveCardioPolicy === 'prefer_if_available' && !hadPriorContextCardio) {
    const cardioEntries = pool.filter(e => e.scored.hasCardio);
    if (cardioEntries.length > 0 && cardioEntries.length < pool.length) {
      pool = cardioEntries;
      reasons.push(
        `Preferenza cardio soft ("prefer_if_available"${profile ? ` per profilo "${profile.id}"` : ''}): privilegiate composizioni con stazione cardio.`
      );
    }
  } else if (effectiveCardioPolicy === 'prefer_if_available' && hadPriorContextCardio) {
    reasons.push(
      'Attività cardio già presente nel contesto: mantenuto il trade-off Pareto tra composizioni con e senza cardio aggiuntivo.'
    );
  }

  // 3. Egalitarian balanced-floor filter (no weights): retain Pareto points within tight floor band
  // of the best minimum evaluated dimension score to avoid unbalanced extreme Pareto outliers.
  let bestFloorScore = -Infinity;
  for (const entry of pool) {
    const minDim = getMinimumEvaluatedScore(entry.scored);
    if (minDim !== null && minDim > bestFloorScore) {
      bestFloorScore = minDim;
    }
  }
  if (Number.isFinite(bestFloorScore)) {
    const balancedPool = pool.filter(entry => {
      const minDim = getMinimumEvaluatedScore(entry.scored);
      return minDim !== null && minDim >= bestFloorScore - BALANCED_FLOOR_TOLERANCE;
    });
    if (balancedPool.length > 0) {
      pool = balancedPool;
    }
  }

  // 4. Deterministic seeded tie-break over canonically sorted pool
  pool.sort((a, b) => compareAsciiStrings(getCanonicalKey(a), getCanonicalKey(b)));
  const prng = createMulberry32Prng(hashSeedToUint32(`${seed}::pareto_selector`));
  const selectedIndex = Math.min(pool.length - 1, Math.floor(prng() * pool.length));
  const selected = pool[selectedIndex];

  if (pool.length > 1) {
    reasons.push(
      `Tie-break deterministico da seed su ${pool.length} composizioni Pareto bilanciate.`
    );
  }

  return {
    selected,
    frontier,
    diagnostics: {
      evaluatedCount: candidates.length,
      validCount: canonicalValid.length,
      paretoFrontierCount: frontier.length,
      candidatePoolCount: pool.length,
      effectiveCardioPolicy,
      hadPriorContextCardio,
      selectedHasCardio: selected.scored.hasCardio,
      selectedVariantIds: [...selected.scored.candidateVariantIds],
      selectionReasons: Object.freeze(reasons),
    },
  };
}
