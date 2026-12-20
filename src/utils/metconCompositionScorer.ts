import type {
  ConditioningProfileRuleSet,
  MetconConstraintSet,
  MetconEngineContext,
} from '../types/metconEngine';
import type {
  JointImpactLevel,
  MovementPattern,
  MuscleGroup,
  StressLoadLevel,
  TechnicalComplexityLevel,
} from '../types/workout';
import type { MetconCandidate } from './metconCandidateAdapter';
import type { CandidateTuple } from './metconSpaceGenerator';

export interface DimensionScoreDetail {
  readonly score: number;
  readonly rationale: readonly string[];
}

export interface ContextSynergyScoreDetail extends DimensionScoreDetail {
  readonly contextEvaluated: boolean;
  readonly contextMode: 'executed' | 'planned' | 'none';
}

export interface CompositionScoreBreakdown {
  readonly motorPattern: DimensionScoreDetail;
  readonly muscleDistribution: DimensionScoreDetail;
  readonly jointSpinalStress: DimensionScoreDetail;
  readonly profileAffinity: DimensionScoreDetail;
  readonly contextSynergy: ContextSynergyScoreDetail;
}

export interface ScoredCompositionResult {
  readonly totalScore: number;
  readonly breakdown: CompositionScoreBreakdown;
  readonly candidateVariantIds: readonly string[];
  readonly hasCardio: boolean;
  readonly summaryRationale: readonly string[];
}

export interface ScoreCompositionParams {
  readonly tuple: CandidateTuple;
  readonly profile?: ConditioningProfileRuleSet | null;
  readonly constraints?: MetconConstraintSet | null;
  readonly context?: MetconEngineContext | null;
}

const JOINT_IMPACT_SCORES: Readonly<Record<JointImpactLevel, number>> = Object.freeze({
  low: 0,
  moderate: 1,
  high: 2,
});

const STRESS_LOAD_SCORES: Readonly<Record<StressLoadLevel, number>> = Object.freeze({
  none: 0,
  low: 0.5,
  moderate: 1.0,
  high: 2.0,
});

const POSTERIOR_CHAIN_MUSCLES: ReadonlySet<MuscleGroup> = new Set<MuscleGroup>([
  'dorso',
  'glutei',
  'catena_posteriore',
]);

const UPPER_BODY_MUSCLES: ReadonlySet<MuscleGroup> = new Set<MuscleGroup>([
  'petto',
  'dorso',
  'spalle',
  'braccia',
]);

const LOWER_BODY_MUSCLES: ReadonlySet<MuscleGroup> = new Set<MuscleGroup>([
  'gambe',
  'glutei',
]);

const CORE_MUSCLES: ReadonlySet<MuscleGroup> = new Set<MuscleGroup>([
  'core',
]);

function clamp(value: number, min = 0.0, max = 1.0): number {
  if (value < min) return min;
  if (value > max) return max;
  return Math.round(value * 10000) / 10000;
}

function compareCandidatesByVariantId(a: MetconCandidate, b: MetconCandidate): number {
  if (a.variantId === b.variantId) return 0;
  return a.variantId < b.variantId ? -1 : 1;
}

/**
 * Extracts and canonically orders all movements in the tuple to guarantee
 * strict order-independence during scoring.
 */
function getCanonicalMovements(tuple: CandidateTuple): readonly MetconCandidate[] {
  const list = [...tuple.functionals];
  if (tuple.cardio) {
    list.push(tuple.cardio);
  }
  list.sort(compareCandidatesByVariantId);
  return Object.freeze(list);
}

/**
 * Dimension A: Motor pattern distribution and complementarity.
 */
function scoreMotorPattern(
  movements: readonly MetconCandidate[],
  profile?: ConditioningProfileRuleSet | null
): DimensionScoreDetail {
  if (movements.length === 0) {
    return { score: 1.0, rationale: ['Nessun movimento da valutare.'] };
  }

  const rationale: string[] = [];
  const primaryPatterns = movements.map(m => m.primaryPattern);
  const patternCounts = new Map<MovementPattern, number>();
  for (const p of primaryPatterns) {
    patternCounts.set(p, (patternCounts.get(p) ?? 0) + 1);
  }

  // 1. Variety: penalize repeated primary patterns
  let maxDuplication = 1;
  let duplicatedPatterns: MovementPattern[] = [];
  for (const [p, count] of patternCounts.entries()) {
    if (count > 1) {
      duplicatedPatterns.push(p);
    }
    if (count > maxDuplication) {
      maxDuplication = count;
    }
  }

  const distinctPrimaryCount = patternCounts.size;
  const varietyRatio = distinctPrimaryCount / movements.length;

  let baseScore = varietyRatio;
  if (duplicatedPatterns.length === 0) {
    rationale.push(
      `Pattern primari distinti (${distinctPrimaryCount}/${movements.length}): ${Array.from(
        patternCounts.keys()
      ).join(', ')}.`
    );
  } else {
    rationale.push(
      `Ripetizione di pattern primari rilevata: ${duplicatedPatterns.join(
        ', '
      )} (frequenza massima: ${maxDuplication}).`
    );
  }

  // 2. Complementary pairings (Push/Pull, Upper/Lower)
  const allPatterns = new Set<MovementPattern>();
  for (const m of movements) {
    allPatterns.add(m.primaryPattern);
    for (const sp of m.secondaryPatterns) {
      allPatterns.add(sp);
    }
  }

  const hasUpperPush =
    allPatterns.has('push_horizontal') || allPatterns.has('push_vertical');
  const hasUpperPull =
    allPatterns.has('pull_horizontal') || allPatterns.has('pull_vertical');
  const hasLower =
    allPatterns.has('squat') || allPatterns.has('hinge') || allPatterns.has('lunge');
  const hasCoreOrLocomotion =
    allPatterns.has('core_stability') ||
    allPatterns.has('core_dynamic') ||
    allPatterns.has('locomotion') ||
    allPatterns.has('cyclic_cardio');

  if (hasUpperPush && hasUpperPull) {
    baseScore += 0.10;
    rationale.push('Bilanciamento antagonista spinta/trazione presente.');
  }

  if ((hasUpperPush || hasUpperPull) && hasLower) {
    baseScore += 0.10;
    rationale.push('Bilanciamento parte superiore e inferiore del corpo presente.');
  }

  if (hasCoreOrLocomotion) {
    baseScore += 0.05;
    rationale.push('Inclusione di componente tronco/locomozione.');
  }

  // 3. Profile pattern alignment (if provided)
  if (profile) {
    const preferredSet = new Set(profile.preferredPatterns);
    const secondarySet = new Set(profile.secondaryPatterns);
    let matchedPreferred = 0;
    for (const p of primaryPatterns) {
      if (preferredSet.has(p)) {
        matchedPreferred++;
      } else if (secondarySet.has(p)) {
        matchedPreferred += 0.5;
      }
    }
    const profilePatternRatio = matchedPreferred / movements.length;
    baseScore = baseScore * 0.70 + profilePatternRatio * 0.30;
    rationale.push(
      `Allineamento pattern con profilo "${profile.id}": ${matchedPreferred.toFixed(
        1
      )}/${movements.length} movimenti su pattern target.`
    );
  }

  return {
    score: clamp(baseScore),
    rationale: Object.freeze(rationale),
  };
}

/**
 * Dimension B: Muscle group distribution and anti-overlap.
 */
function scoreMuscleDistribution(
  movements: readonly MetconCandidate[],
  profile?: ConditioningProfileRuleSet | null
): DimensionScoreDetail {
  if (movements.length === 0) {
    return { score: 1.0, rationale: ['Nessun movimento da valutare.'] };
  }

  const rationale: string[] = [];
  const primaryMuscles = movements.map(m => m.primaryMuscleGroup);
  const muscleCounts = new Map<MuscleGroup, number>();
  for (const m of primaryMuscles) {
    muscleCounts.set(m, (muscleCounts.get(m) ?? 0) + 1);
  }

  let maxMuscleConcentration = 1;
  const duplicateMuscles: MuscleGroup[] = [];
  for (const [m, count] of muscleCounts.entries()) {
    if (count > 1) {
      duplicateMuscles.push(m);
    }
    if (count > maxMuscleConcentration) {
      maxMuscleConcentration = count;
    }
  }

  const distinctCount = muscleCounts.size;
  let baseScore = distinctCount / movements.length;

  if (duplicateMuscles.length === 0) {
    rationale.push(
      `Distribuzione muscolare bilanciata: ${distinctCount} distretti primari distinti (${Array.from(
        muscleCounts.keys()
      ).join(', ')}).`
    );
  } else {
    rationale.push(
      `Concentrazione muscolare locale su: ${duplicateMuscles.join(
        ', '
      )} (frequenza massima: ${maxMuscleConcentration}).`
    );
  }

  // Evaluate secondary muscle overlap
  const seenMuscles = new Set<MuscleGroup>();
  let secondaryOverlaps = 0;
  for (const m of movements) {
    for (const sm of m.secondaryMuscles) {
      if (seenMuscles.has(sm)) {
        secondaryOverlaps++;
      }
      seenMuscles.add(sm);
    }
    seenMuscles.add(m.primaryMuscleGroup);
  }

  if (secondaryOverlaps > 0) {
    baseScore -= secondaryOverlaps * 0.04;
    rationale.push(
      `Sovrapposizioni muscolari secondarie riscontrate: ${secondaryOverlaps}.`
    );
  }

  // Profile muscleFocusHint
  if (profile) {
    const hint = profile.muscleFocusHint;
    if (hint === 'posterior_and_conditioning') {
      const hasPosterior = movements.some(
        m =>
          POSTERIOR_CHAIN_MUSCLES.has(m.primaryMuscleGroup) ||
          m.secondaryMuscles.some(sm => POSTERIOR_CHAIN_MUSCLES.has(sm))
      );
      if (hasPosterior) {
        baseScore += 0.08;
        rationale.push('Stimolo catena posteriore coerente con il profilo.');
      }
    } else if (hint === 'distributed' || hint === 'low_impact_distributed') {
      const hasUpper = movements.some(m => UPPER_BODY_MUSCLES.has(m.primaryMuscleGroup));
      const hasLower = movements.some(m => LOWER_BODY_MUSCLES.has(m.primaryMuscleGroup));
      const hasCore = movements.some(
        m =>
          CORE_MUSCLES.has(m.primaryMuscleGroup) ||
          m.secondaryMuscles.some(sm => CORE_MUSCLES.has(sm))
      );
      if (hasUpper && hasLower) {
        baseScore += 0.08;
        rationale.push('Copertura equilibrata superiore/inferiore/core.');
      }
      if (hasCore) {
        baseScore += 0.04;
      }
    }
  }

  return {
    score: clamp(baseScore),
    rationale: Object.freeze(rationale),
  };
}

/**
 * Dimension C: Articular impact, lumbar load and axial load accumulation.
 */
function scoreJointSpinalStress(
  movements: readonly MetconCandidate[],
  profile?: ConditioningProfileRuleSet | null
): DimensionScoreDetail {
  if (movements.length === 0) {
    return { score: 1.0, rationale: ['Nessun movimento da valutare.'] };
  }

  const rationale: string[] = [];
  let totalJointImpact = 0;
  let totalLumbarLoad = 0;
  let totalAxialLoad = 0;

  let highJointCount = 0;
  let highLumbarCount = 0;
  let highAxialCount = 0;

  let prefViolations = 0;

  const prefMaxJoint = profile?.stressPreferences.preferredMaxJointImpact;
  const prefMaxLumbar = profile?.stressPreferences.preferredMaxLumbarLoad;
  const prefMaxAxial = profile?.stressPreferences.preferredMaxAxialLoad;

  for (const m of movements) {
    const ji = m.metadata.jointImpact ?? 'low';
    const ll = m.metadata.lumbarLoad ?? 'none';
    const al = m.metadata.axialLoad ?? 'none';

    const jScore = JOINT_IMPACT_SCORES[ji] ?? 0;
    const lScore = STRESS_LOAD_SCORES[ll] ?? 0;
    const aScore = STRESS_LOAD_SCORES[al] ?? 0;

    totalJointImpact += jScore;
    totalLumbarLoad += lScore;
    totalAxialLoad += aScore;

    if (ji === 'high') highJointCount++;
    if (ll === 'high') highLumbarCount++;
    if (al === 'high') highAxialCount++;

    if (prefMaxJoint && jScore > (JOINT_IMPACT_SCORES[prefMaxJoint] ?? 2)) {
      prefViolations++;
    }
    if (prefMaxLumbar && lScore > (STRESS_LOAD_SCORES[prefMaxLumbar] ?? 2)) {
      prefViolations++;
    }
    if (prefMaxAxial && aScore > (STRESS_LOAD_SCORES[prefMaxAxial] ?? 2)) {
      prefViolations++;
    }
  }

  // Max theoretical stress: 6.0 per movement (2 + 2 + 2)
  const maxPossibleStress = movements.length * 6.0;
  const actualStress = totalJointImpact + totalLumbarLoad + totalAxialLoad;
  const stressRatio = maxPossibleStress > 0 ? actualStress / maxPossibleStress : 0;

  // Base score decreases with higher stress: 0 stress -> 1.0, max stress -> 0.25
  let baseScore = 1.0 - stressRatio * 0.75;

  if (highAxialCount > 1) {
    baseScore -= 0.15;
    rationale.push(
      `Penalità carico assiale: ${highAxialCount} movimenti con carico assiale elevato.`
    );
  } else if (highAxialCount === 1) {
    rationale.push('Carico assiale moderato (1 movimento con carico assiale elevato).');
  } else {
    rationale.push('Carico assiale controllato (nessun movimento con carico assiale elevato).');
  }

  if (highLumbarCount > 1) {
    baseScore -= 0.15;
    rationale.push(
      `Penalità carico lombare: ${highLumbarCount} movimenti con carico lombare elevato.`
    );
  }

  if (highJointCount > 1) {
    baseScore -= 0.10;
    rationale.push(
      `Penalità impatto articolare: ${highJointCount} movimenti ad alto impatto articolare.`
    );
  }

  if (prefViolations > 0 && profile) {
    baseScore -= prefViolations * 0.08;
    rationale.push(
      `${prefViolations} parametri eccedono le preferenze di stress del profilo "${profile.id}".`
    );
  } else if (profile) {
    rationale.push(`Stress allineato con le preferenze del profilo "${profile.id}".`);
  }

  return {
    score: clamp(baseScore),
    rationale: Object.freeze(rationale),
  };
}

/**
 * Dimension D: Affinity with the active Conditioning Profile.
 */
function scoreProfileAffinity(
  tuple: CandidateTuple,
  movements: readonly MetconCandidate[],
  profile?: ConditioningProfileRuleSet | null
): DimensionScoreDetail {
  if (!profile) {
    return {
      score: 1.0,
      rationale: Object.freeze(['Nessun profilo specificato: punteggio di affinità neutro.']),
    };
  }

  if (movements.length === 0) {
    return {
      score: 1.0,
      rationale: Object.freeze(['Nessun movimento da valutare rispetto al profilo.']),
    };
  }

  const rationale: string[] = [];

  // 1. Pattern affinity
  const preferredSet = new Set(profile.preferredPatterns);
  const secondarySet = new Set(profile.secondaryPatterns);
  let patternScoreSum = 0;
  for (const m of movements) {
    if (preferredSet.has(m.primaryPattern)) {
      patternScoreSum += 1.0;
    } else if (secondarySet.has(m.primaryPattern)) {
      patternScoreSum += 0.65;
    } else {
      patternScoreSum += 0.25;
    }
  }
  const patternAffinity = patternScoreSum / movements.length;
  rationale.push(
    `Affinità pattern per "${profile.id}": ${(patternAffinity * 100).toFixed(0)}%.`
  );

  // 2. Cyclic cardio role affinity
  const hasCardio = tuple.cardio !== undefined;
  let cardioAffinity = 1.0;
  if (profile.prefersCyclicCardio) {
    if (profile.cyclicCardioRole === 'core') {
      cardioAffinity = hasCardio ? 1.0 : 0.40;
      rationale.push(
        hasCardio
          ? 'Cardio ciclico presente (richiesto come componente "core").'
          : 'Cardio ciclico assente per profilo che lo richiede come "core".'
      );
    } else if (profile.cyclicCardioRole === 'complementary') {
      cardioAffinity = hasCardio ? 1.0 : 0.75;
      rationale.push(
        hasCardio
          ? 'Cardio ciclico presente come componente complementare.'
          : 'Cardio ciclico omesso (complementare per il profilo).'
      );
    } else {
      // 'optional'
      cardioAffinity = 1.0;
      rationale.push('Cardio ciclico opzionale per il profilo.');
    }
  } else {
    // profile does not prefer cyclic cardio (e.g. strength_endurance)
    cardioAffinity = !hasCardio ? 1.0 : 0.85;
    rationale.push(
      !hasCardio
        ? 'Assenza di cardio ciclico coerente con il profilo.'
        : 'Presenza di cardio ciclico in profilo a focus pesi/forza.'
    );
  }

  // 3. Technical complexity preference
  const pref = profile.complexityPreference;
  let complexitySum = 0;
  for (const m of movements) {
    const level = m.metadata.technicalComplexity ?? 'intermediate';
    if (pref === 'keep_accessible') {
      complexitySum += level === 'beginner' ? 1.0 : level === 'intermediate' ? 0.85 : 0.45;
    } else if (pref === 'balanced') {
      complexitySum += level === 'intermediate' ? 1.0 : level === 'beginner' ? 0.90 : 0.80;
    } else {
      // 'allow_higher_if_permitted'
      complexitySum += level === 'advanced' ? 1.0 : level === 'intermediate' ? 0.90 : 0.75;
    }
  }
  const complexityAffinity = complexitySum / movements.length;

  const totalProfileAffinity =
    patternAffinity * 0.50 + cardioAffinity * 0.30 + complexityAffinity * 0.20;

  return {
    score: clamp(totalProfileAffinity),
    rationale: Object.freeze(rationale),
  };
}

/**
 * Dimension E: Context synergy (executed or planned prior session work).
 *
 * Adheres strictly to:
 * 1. Only resolved S1-R snapshots are evaluated. S1-U, S2, S3 are ignored.
 * 2. Unobserved or missing data is never converted to zero penalty or inferred.
 * 3. In standalone mode or invalid context, returns neutral 1.0 with contextEvaluated: false.
 */
function scoreContextSynergy(
  movements: readonly MetconCandidate[],
  context?: MetconEngineContext | null
): ContextSynergyScoreDetail {
  if (
    !context ||
    context.requestedMode === 'standalone' ||
    context.status === 'missing_analysis' ||
    context.status === 'invalid_analysis' ||
    context.status === 'mode_mismatch'
  ) {
    return {
      score: 1.0,
      contextEvaluated: false,
      contextMode: 'none',
      rationale: Object.freeze([
        'Nessun contesto di sessione applicabile (modalità standalone o contesto non disponibile).',
      ]),
    };
  }

  const rationale: string[] = [];
  const mode = context.requestedMode; // 'executed' | 'planned'
  let baseScore = 1.0;

  // 1. Check prior pattern exposures
  const heavilyExposedPatterns = new Set<MovementPattern>();
  for (const exp of context.patternExposures) {
    const completed = exp.primaryCompletedSets ?? exp.completedSets ?? 0;
    const planned = exp.primaryPlannedSets ?? exp.plannedSets ?? 0;
    const sets = mode === 'executed' ? completed : planned;
    if (sets >= 4 || exp.primaryExerciseCount >= 2) {
      heavilyExposedPatterns.add(exp.pattern);
    }
  }

  let patternOverlapCount = 0;
  for (const m of movements) {
    if (heavilyExposedPatterns.has(m.primaryPattern)) {
      patternOverlapCount++;
    }
  }

  if (patternOverlapCount > 0) {
    baseScore -= patternOverlapCount * 0.15;
    rationale.push(
      `Sovrapposizione di pattern con lavoro ${mode}: ${patternOverlapCount} movimenti sollecitano pattern già affaticati.`
    );
  } else {
    rationale.push(`Nessuna sovrapposizione primaria con i pattern della sessione ${mode}.`);
  }

  // 2. Check prior muscle exposures
  const heavilyExposedMuscles = new Set<MuscleGroup>();
  for (const exp of context.muscleExposures) {
    const completed = exp.primaryCompletedSets ?? 0;
    const planned = exp.primaryPlannedSets ?? 0;
    const sets = mode === 'executed' ? completed : planned;
    if (sets >= 4 || exp.primaryExerciseCount >= 2) {
      heavilyExposedMuscles.add(exp.muscleGroup);
    }
  }

  let muscleOverlapCount = 0;
  for (const m of movements) {
    if (heavilyExposedMuscles.has(m.primaryMuscleGroup)) {
      muscleOverlapCount++;
    }
  }

  if (muscleOverlapCount > 0) {
    baseScore -= muscleOverlapCount * 0.15;
    rationale.push(
      `Sovrapposizione muscolare con lavoro ${mode}: ${muscleOverlapCount} movimenti su distretti già sollecitati.`
    );
  } else {
    rationale.push(`Distretti muscolari complementari rispetto alla sessione ${mode}.`);
  }

  // 3. Check resolved prior METCON movements (Strict S1-R only)
  if (context.metcon && context.metcon.movements.length > 0) {
    const priorResolvedVariantIds = new Set<string>();
    for (const mov of context.metcon.movements) {
      if (
        mov.snapshotStatus === 'resolved' &&
        mov.snapshotCategory === 'S1-R' &&
        typeof mov.variantId === 'string'
      ) {
        priorResolvedVariantIds.add(mov.variantId);
      }
    }

    let repeatedVariantCount = 0;
    for (const m of movements) {
      if (priorResolvedVariantIds.has(m.variantId)) {
        repeatedVariantCount++;
      }
    }

    if (repeatedVariantCount > 0) {
      baseScore -= repeatedVariantCount * 0.25;
      rationale.push(
        `Ripetizione di varianti già presenti nel METCON precedente (S1-R): ${repeatedVariantCount}.`
      );
    }
  }

  return {
    score: clamp(baseScore),
    contextEvaluated: true,
    contextMode: mode,
    rationale: Object.freeze(rationale),
  };
}

/**
 * Pure multidimensional evaluator for complete candidate compositions.
 *
 * Evaluates:
 * A. Motor pattern distribution & complementarity
 * B. Muscle group distribution & anti-overlap
 * C. Articular impact, lumbar load & axial load accumulation
 * D. Conditioning profile affinity
 * E. Context synergy (executed / planned sessions)
 *
 * Guarantees:
 * - Deterministic, pure function.
 * - Order-independent (evaluates canonical order of variantIds).
 * - Bounded [0.0, 1.0] total score.
 * - Transparent breakdown and rationale.
 * - No proxies for grip, pacing or physiological fatigue.
 */
export function scoreComposition(params: ScoreCompositionParams): ScoredCompositionResult {
  const { tuple, profile, context } = params;
  const canonicalMovements = getCanonicalMovements(tuple);

  const patternDetail = scoreMotorPattern(canonicalMovements, profile);
  const muscleDetail = scoreMuscleDistribution(canonicalMovements, profile);
  const stressDetail = scoreJointSpinalStress(canonicalMovements, profile);
  const profileDetail = scoreProfileAffinity(tuple, canonicalMovements, profile);
  const contextDetail = scoreContextSynergy(canonicalMovements, context);

  // Composite weighting
  let totalScore: number;
  if (contextDetail.contextEvaluated) {
    // 5-way weighting: Pattern 25%, Muscle 25%, Stress 20%, Profile 15%, Context 15%
    totalScore =
      patternDetail.score * 0.25 +
      muscleDetail.score * 0.25 +
      stressDetail.score * 0.20 +
      profileDetail.score * 0.15 +
      contextDetail.score * 0.15;
  } else {
    // 4-way weighting: Pattern 30%, Muscle 30%, Stress 20%, Profile 20%
    totalScore =
      patternDetail.score * 0.30 +
      muscleDetail.score * 0.30 +
      stressDetail.score * 0.20 +
      profileDetail.score * 0.20;
  }

  const clampedTotal = clamp(totalScore);

  const breakdown: CompositionScoreBreakdown = Object.freeze({
    motorPattern: patternDetail,
    muscleDistribution: muscleDetail,
    jointSpinalStress: stressDetail,
    profileAffinity: profileDetail,
    contextSynergy: contextDetail,
  });

  const summaryRationale: string[] = [
    `Punteggio totale: ${(clampedTotal * 100).toFixed(1)}/100`,
    `Pattern: ${(patternDetail.score * 100).toFixed(0)}%`,
    `Muscoli: ${(muscleDetail.score * 100).toFixed(0)}%`,
    `Stress articolare/spinale: ${(stressDetail.score * 100).toFixed(0)}%`,
    `Affinità profilo: ${(profileDetail.score * 100).toFixed(0)}%`,
  ];
  if (contextDetail.contextEvaluated) {
    summaryRationale.push(
      `Sinergia contesto (${contextDetail.contextMode}): ${(
        contextDetail.score * 100
      ).toFixed(0)}%`
    );
  }

  return Object.freeze({
    totalScore: clampedTotal,
    breakdown,
    candidateVariantIds: Object.freeze(canonicalMovements.map(m => m.variantId)),
    hasCardio: tuple.cardio !== undefined,
    summaryRationale: Object.freeze(summaryRationale),
  });
}
