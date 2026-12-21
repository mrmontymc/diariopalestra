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
  type MetconSpaceGenerationDiagnostics,
} from './metconSpaceGenerator';

export interface ScoredCandidateEntry {
  readonly tuple: CandidateTuple;
  readonly scored: ScoredCompositionResult;
}

export type MetconSoftRelaxationMode = 'strict' | 'relaxed_soft_preferences';

export interface MetconCompositionSelectorParams {
  readonly candidates: readonly ScoredCandidateEntry[];
  readonly constraints?: MetconConstraintSet | null;
  readonly profile?: ConditioningProfileRuleSet | null;
  readonly cardioPolicy?: MetconCardioStructuralPolicy;
  readonly intensity?: MetconIntensityLevel | null;
  readonly softRelaxationMode?: MetconSoftRelaxationMode;
  readonly seed: string;
}

export interface MetconSelectionDiagnostics {
  readonly evaluatedCount: number;
  readonly validCount: number;
  readonly paretoFrontierCount: number;
  readonly candidatePoolCount: number;
  readonly allDimensionsNonEvaluable: boolean;
  readonly softRelaxationMode: MetconSoftRelaxationMode;
  readonly relaxedSoftDimensions: readonly string[];
  readonly effectiveCardioPolicy: MetconCardioStructuralPolicy;
  readonly hadPriorContextCardio: boolean;
  readonly selectedHasCardio: boolean;
  readonly selectedVariantIds: readonly string[];
  readonly selectionReasons: readonly string[];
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

export interface MetconSelectionResult {
  readonly selected: ScoredCandidateEntry | null;
  readonly frontier: readonly ScoredCandidateEntry[];
  readonly pool: readonly ScoredCandidateEntry[];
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

/**
 * D-06 Level 3: dimensions relaxed when attenuating soft penalties strictly for
 * secondary redundancy, non-optimal complementarity, reduced variety, and less exact profile adherence.
 * `jointSpinalStress` and `contextSynergy` remain active.
 */
const RELAXED_LEVEL_3_DIMENSIONS: readonly ScoreDimensionKey[] = [
  'motorPattern',
  'muscleDistribution',
  'profileAffinity',
];

const RELAXED_LEVEL_3_ACTIVE_DIMENSIONS: readonly ScoreDimensionKey[] = [
  'jointSpinalStress',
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

function hasAnyEvaluableNumericScore(
  scored: ScoredCompositionResult,
  activeDimensions: readonly ScoreDimensionKey[] = SCORE_DIMENSIONS
): boolean {
  for (const dim of activeDimensions) {
    if (getFiniteScore(scored.breakdown[dim]) !== null) {
      return true;
    }
  }
  return false;
}

function countPartialOrMissingApplicableDims(
  scored: ScoredCompositionResult,
  activeDimensions: readonly ScoreDimensionKey[] = SCORE_DIMENSIONS
): number {
  let count = 0;
  for (const dim of activeDimensions) {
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

export function getCanonicalScoredCandidateKey(entry: ScoredCandidateEntry): string {
  return entry.scored.candidateVariantIds.join('|');
}

/**
 * Pure Pareto dominance relation on multidimensional `ScoredCompositionResult` objects.
 *
 * Strict invariants:
 * - Never sums or weights dimensions (`totalScore` remains `null`).
 * - Never coerces `null`, `'not_applicable'`, `'partially_evaluable'`, or `'not_evaluable'` to `0`.
 * - Candidate `a` strictly Pareto-dominates `b` iff:
 *   1. On every active dimension where `b` has a finite numeric score, `a` ALSO has a finite numeric score >= `b`.
 *   2. On every active dimension where both have finite scores, `a >= b`.
 *   3. Either `a > b` strictly on at least one shared numeric dimension, OR `a` has a finite numeric score
 *      on an active dimension where `b` is `'partially_evaluable'` / `'not_evaluable'` (`score === null`) while
 *      matching `b` on all other evaluated active dimensions.
 */
export function paretoDominates(
  a: ScoredCompositionResult,
  b: ScoredCompositionResult,
  activeDimensions: readonly ScoreDimensionKey[] = SCORE_DIMENSIONS
): boolean {
  let strictlyBetterOnSharedDim = false;
  let strictlyMoreComplete = false;

  for (const dim of activeDimensions) {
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
>(
  items: readonly T[],
  activeDimensions: readonly ScoreDimensionKey[] = SCORE_DIMENSIONS
): T[] {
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
      if (paretoDominates(sorted[j].scored, cand.scored, activeDimensions)) {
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
 * - Zero arbitrary balanced-floor tolerances or undocumented magic coefficients.
 * - Zero `null -> 0` coercion across missing/not_applicable/partially_evaluable/not_evaluable dimensions.
 * - When ALL dimensions are non-evaluable (`score === null`), does not fail if structurally valid
 *   candidates exist: selects deterministically without inventing scores and marks diagnostic explicitly.
 * - Soft cardio preference (`prefer_if_available`) acts here and respects prior context cardio synergy.
 * - Reproducible tie-breaking using isolated Mulberry32 PRNG keyed by `seed`.
 */
export function selectScoredComposition(
  params: MetconCompositionSelectorParams
): MetconSelectionResult {
  const {
    candidates,
    constraints,
    profile,
    cardioPolicy,
    softRelaxationMode = 'strict',
    seed,
  } = params;
  const effectiveCardioPolicy = resolveCardioPolicy(constraints, { cardioPolicy });
  const isRelaxed = softRelaxationMode === 'relaxed_soft_preferences';
  const activeDimensions: readonly ScoreDimensionKey[] = isRelaxed
    ? RELAXED_LEVEL_3_ACTIVE_DIMENSIONS
    : SCORE_DIMENSIONS;
  const relaxedSoftDimensions: readonly string[] = isRelaxed
    ? Object.freeze([
        ...RELAXED_LEVEL_3_DIMENSIONS,
        ...(effectiveCardioPolicy === 'prefer_if_available'
          ? ['prefer_if_available_cardio']
          : []),
        'completeness_tier',
      ])
    : Object.freeze([]);

  const hadPriorContextCardio =
    constraints?.softPreferences?.some(
      p => p.kind === 'context_cardio_presence_to_consider'
    ) ?? false;

  const structurallyValid = candidates.filter(
    entry =>
      entry &&
      entry.tuple &&
      entry.scored &&
      entry.scored.totalScore === null &&
      Array.isArray(entry.tuple.functionals) &&
      entry.tuple.functionals.length > 0
  );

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
        softRelaxationMode,
        relaxedSoftDimensions,
        effectiveCardioPolicy,
        hadPriorContextCardio,
        selectedHasCardio: false,
        selectedVariantIds: [],
        selectionReasons: [
          'Nessuna composizione strutturalmente valida disponibile per la selezione.',
        ],
      },
    };
  }

  // Canonicalize input for strict order-independence.
  const canonicalValid = [...structurallyValid].sort((a, b) =>
    compareAsciiStrings(
      getCanonicalScoredCandidateKey(a),
      getCanonicalScoredCandidateKey(b)
    )
  );

  const evaluableCandidates = canonicalValid.filter(entry =>
    hasAnyEvaluableNumericScore(entry.scored, activeDimensions)
  );

  // Explicit fallback when ALL active dimensions on ALL valid candidates are non-evaluable (score === null).
  // Never invents synthetic scores; preserves totalScore === null and selects deterministically.
  if (evaluableCandidates.length === 0) {
    let fallbackPool = [...canonicalValid];
    const reasons: string[] = [
      isRelaxed
        ? `Fallback D-06 Livello 3 attivo: dimensioni attive residue non valutabili (score=null su ${canonicalValid.length} composizioni valide); selezione deterministica strutturale senza punteggi inventati.`
        : `Tutte le dimensioni di valutazione risultano non valutabili (score=null su ${canonicalValid.length} composizioni valide): selezione deterministica strutturale senza punteggi inventati.`,
    ];

    if (
      !isRelaxed &&
      effectiveCardioPolicy === 'prefer_if_available' &&
      !hadPriorContextCardio
    ) {
      const cardioEntries = fallbackPool.filter(e => e.scored.hasCardio);
      if (cardioEntries.length > 0 && cardioEntries.length < fallbackPool.length) {
        fallbackPool = cardioEntries;
        reasons.push(
          `Preferenza cardio soft ("prefer_if_available"${profile ? ` per profilo "${profile.id}"` : ''}): privilegiate composizioni con stazione cardio.`
        );
      }
    } else if (isRelaxed) {
      reasons.push(
        `Preferenze soft attenuate (D-06 Livello 3): ${relaxedSoftDimensions.join(', ')}.`
      );
    }

    fallbackPool.sort((a, b) =>
      compareAsciiStrings(
        getCanonicalScoredCandidateKey(a),
        getCanonicalScoredCandidateKey(b)
      )
    );
    const prng = createMulberry32Prng(hashSeedToUint32(`${seed}::pareto_selector`));
    const selectedIndex = Math.min(
      fallbackPool.length - 1,
      Math.floor(prng() * fallbackPool.length)
    );
    const selected = fallbackPool[selectedIndex];

    return {
      selected,
      frontier: [],
      pool: fallbackPool,
      diagnostics: {
        evaluatedCount: candidates.length,
        validCount: canonicalValid.length,
        paretoFrontierCount: 0,
        candidatePoolCount: fallbackPool.length,
        allDimensionsNonEvaluable: true,
        softRelaxationMode,
        relaxedSoftDimensions,
        effectiveCardioPolicy,
        hadPriorContextCardio,
        selectedHasCardio: selected.scored.hasCardio,
        selectedVariantIds: [...selected.scored.candidateVariantIds],
        selectionReasons: Object.freeze(reasons),
      },
    };
  }

  const frontier = computeParetoFrontier(evaluableCandidates, activeDimensions);
  const reasons: string[] = [
    isRelaxed
      ? `Frontiera Pareto multidimensionale con degradazione soft D-06 Livello 3 (${activeDimensions.join(', ')}): ${frontier.length} composizioni non dominate su ${evaluableCandidates.length} valutabili (nessuna somma pesata o soglia arbitraria applicata).`
      : `Frontiera Pareto multidimensionale: ${frontier.length} composizioni non dominate su ${evaluableCandidates.length} valutabili (nessuna somma pesata o soglia arbitraria applicata).`,
  ];

  // 1. Soft evaluability completeness filter (strict mode only; relaxed in D-06 Level 3)
  let pool = frontier;
  if (!isRelaxed) {
    let minMissingDims = Infinity;
    for (const entry of frontier) {
      const missing = countPartialOrMissingApplicableDims(
        entry.scored,
        activeDimensions
      );
      if (missing < minMissingDims) {
        minMissingDims = missing;
      }
    }
    pool = frontier.filter(
      entry =>
        countPartialOrMissingApplicableDims(entry.scored, activeDimensions) ===
        minMissingDims
    );
  } else {
    reasons.push(
      `Preferenze soft attenuate (D-06 Livello 3): ${relaxedSoftDimensions.join(', ')}.`
    );
  }

  // 2. Soft cardio preference resolution on Pareto frontier (strict mode only; relaxed in D-06 Level 3)
  if (!isRelaxed) {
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
  }

  // 3. Deterministic seeded tie-break over canonically sorted Pareto pool
  pool.sort((a, b) =>
    compareAsciiStrings(
      getCanonicalScoredCandidateKey(a),
      getCanonicalScoredCandidateKey(b)
    )
  );
  const prng = createMulberry32Prng(hashSeedToUint32(`${seed}::pareto_selector`));
  const selectedIndex = Math.min(pool.length - 1, Math.floor(prng() * pool.length));
  const selected = pool[selectedIndex];

  if (pool.length > 1) {
    reasons.push(
      `Tie-break deterministico da seed su ${pool.length} composizioni Pareto non dominate.`
    );
  }

  return {
    selected,
    frontier,
    pool,
    diagnostics: {
      evaluatedCount: candidates.length,
      validCount: canonicalValid.length,
      paretoFrontierCount: frontier.length,
      candidatePoolCount: pool.length,
      allDimensionsNonEvaluable: false,
      softRelaxationMode,
      relaxedSoftDimensions,
      effectiveCardioPolicy,
      hadPriorContextCardio,
      selectedHasCardio: selected.scored.hasCardio,
      selectedVariantIds: [...selected.scored.candidateVariantIds],
      selectionReasons: Object.freeze(reasons),
    },
  };
}
