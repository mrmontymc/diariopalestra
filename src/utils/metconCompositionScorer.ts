import type {
  ConditioningProfileRuleSet,
  MetconEngineContext,
  MetconIntensityLevel,
} from '../types/metconEngine';
import type {
  JointImpactLevel,
  MovementPattern,
  MuscleGroup,
  StressLoadLevel,
} from '../types/workout';
import {
  VALID_JOINT_IMPACT_SET,
  VALID_MOVEMENT_PATTERN_SET,
  VALID_MUSCLE_GROUP_SET,
  VALID_STRESS_LOAD_SET,
  VALID_TECHNICAL_COMPLEXITY_SET,
} from './metconCatalog';
import type { MetconCandidate } from './metconCandidateAdapter';
import type { CandidateTuple } from './metconSpaceGenerator';

export type EvaluabilityStatus =
  | 'fully_evaluable'
  | 'partially_evaluable'
  | 'not_evaluable'
  | 'not_applicable';

export interface DimensionScoreDetail {
  readonly evaluability: EvaluabilityStatus;
  readonly score: number | null;
  readonly rationale: readonly string[];
  readonly missingDataWarnings: readonly string[];
}

export interface ContextSynergyScoreDetail extends DimensionScoreDetail {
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
  /**
   * Explicitly null in M.3.2.9.3.1-R / R2:
   * Arbitrary weighted composite scores are eliminated.
   * Multi-dimensional evaluation is preserved as distinct dimensions.
   */
  readonly totalScore: null;
  readonly breakdown: CompositionScoreBreakdown;
  readonly candidateVariantIds: readonly string[];
  readonly hasCardio: boolean;
  readonly summaryRationale: readonly string[];
}

export interface ScoreCompositionParams {
  readonly tuple: CandidateTuple;
  readonly profile?: ConditioningProfileRuleSet | null;
  readonly context?: MetconEngineContext | null;
  readonly intensity?: MetconIntensityLevel | null;
  readonly freezeResult?: boolean;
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
 * Canonically sorts all movements in the tuple to guarantee
 * strict order-independence across all evaluation dimensions.
 */
function getCanonicalMovements(tuple: CandidateTuple): readonly MetconCandidate[] {
  const list = [...tuple.functionals];
  if (tuple.cardio) {
    list.push(tuple.cardio);
  }
  list.sort(compareCandidatesByVariantId);
  return Object.freeze(list);
}

function getCanonicalFunctionals(tuple: CandidateTuple): readonly MetconCandidate[] {
  const list = [...tuple.functionals];
  list.sort(compareCandidatesByVariantId);
  return Object.freeze(list);
}

/**
 * Dimension A: Motor pattern distribution and complementarity.
 *
 * Evaluates functional movements strictly:
 * - Cardio movements are NOT conflated into functional pattern variety.
 * - Missing pattern data is explicitly warned and impacts evaluability.
 */
function scoreMotorPattern(
  functionals: readonly MetconCandidate[],
  profile?: ConditioningProfileRuleSet | null
): DimensionScoreDetail {
  if (functionals.length === 0) {
    return {
      evaluability: 'not_evaluable',
      score: null,
      rationale: Object.freeze(['Nessun movimento funzionale da valutare per i pattern motori.']),
      missingDataWarnings: Object.freeze([]),
    };
  }

  const rationale: string[] = [];
  const missingDataWarnings: string[] = [];

  let missingPatternCount = 0;
  for (const f of functionals) {
    if (!f.primaryPattern || !VALID_MOVEMENT_PATTERN_SET.has(f.primaryPattern)) {
      missingPatternCount++;
      missingDataWarnings.push(
        !f.primaryPattern
          ? `Pattern primario mancante per ${f.variantId}.`
          : `Pattern primario non valido ("${String(f.primaryPattern)}") per ${f.variantId}.`
      );
    }
  }

  if (missingPatternCount === functionals.length) {
    return {
      evaluability: 'not_evaluable',
      score: null,
      rationale: Object.freeze(['Tutti i movimenti funzionali sono privi di pattern primario noto.']),
      missingDataWarnings: Object.freeze(missingDataWarnings),
    };
  }

  const validFunctionals = functionals.filter(
    f => Boolean(f.primaryPattern) && VALID_MOVEMENT_PATTERN_SET.has(f.primaryPattern)
  );
  const primaryPatterns = validFunctionals.map(m => m.primaryPattern);
  const patternCounts = new Map<MovementPattern, number>();
  for (const p of primaryPatterns) {
    patternCounts.set(p, (patternCounts.get(p) ?? 0) + 1);
  }

  // 1. Functional pattern variety: penalize duplicate primary patterns among functional exercises
  let maxDuplication = 1;
  const duplicatedPatterns: MovementPattern[] = [];
  for (const [p, count] of patternCounts.entries()) {
    if (count > 1) {
      duplicatedPatterns.push(p);
    }
    if (count > maxDuplication) {
      maxDuplication = count;
    }
  }

  const distinctPrimaryCount = patternCounts.size;
  const varietyRatio = distinctPrimaryCount / validFunctionals.length;
  let baseScore = varietyRatio;

  if (duplicatedPatterns.length === 0) {
    rationale.push(
      `Pattern primari funzionali distinti (${distinctPrimaryCount}/${validFunctionals.length}): ${Array.from(
        patternCounts.keys()
      ).join(', ')}.`
    );
  } else {
    rationale.push(
      `Ripetizione di pattern funzionali primari: ${duplicatedPatterns.join(
        ', '
      )} (frequenza: ${maxDuplication}).`
    );
  }

  // 2. Functional complementary pairings (Push/Pull, Upper/Lower)
  const allPatterns = new Set<MovementPattern>();
  for (const m of validFunctionals) {
    allPatterns.add(m.primaryPattern);
    for (const sp of m.secondaryPatterns) {
      if (VALID_MOVEMENT_PATTERN_SET.has(sp)) {
        allPatterns.add(sp);
      }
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
    allPatterns.has('locomotion');

  if (hasUpperPush && hasUpperPull) {
    baseScore += 0.10;
    rationale.push('Bilanciamento antagonista funzionale spinta/trazione presente.');
  }

  if ((hasUpperPush || hasUpperPull) && hasLower) {
    baseScore += 0.10;
    rationale.push('Bilanciamento funzionale parte superiore e inferiore del corpo presente.');
  }

  if (hasCoreOrLocomotion) {
    baseScore += 0.05;
    rationale.push('Inclusione di componente funzionale tronco/locomozione.');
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
    const profilePatternRatio = matchedPreferred / validFunctionals.length;
    baseScore = baseScore * 0.70 + profilePatternRatio * 0.30;
    rationale.push(
      `Allineamento pattern funzionali con profilo "${profile.id}": ${matchedPreferred.toFixed(
        1
      )}/${validFunctionals.length} movimenti su pattern target.`
    );
  }

  const evaluability: EvaluabilityStatus =
    missingPatternCount > 0 ? 'partially_evaluable' : 'fully_evaluable';

  return {
    evaluability,
    score: clamp(baseScore),
    rationale: Object.freeze(rationale),
    missingDataWarnings: Object.freeze(missingDataWarnings),
  };
}

/**
 * Dimension B: Muscle group distribution and anti-overlap.
 *
 * Evaluates functional movements strictly:
 * - Differentiates primary vs secondary muscle engagement.
 * - Detects pair-wise overlaps order-independently without double-penalizing.
 * - Explicitly handles all 5 canonical values of muscleFocusHint.
 * - Marks missing muscle data as warnings rather than assuming zero overlap.
 */
function scoreMuscleDistribution(
  functionals: readonly MetconCandidate[],
  profile?: ConditioningProfileRuleSet | null
): DimensionScoreDetail {
  if (functionals.length === 0) {
    return {
      evaluability: 'not_evaluable',
      score: null,
      rationale: Object.freeze(['Nessun movimento funzionale da valutare per la distribuzione muscolare.']),
      missingDataWarnings: Object.freeze([]),
    };
  }

  const rationale: string[] = [];
  const missingDataWarnings: string[] = [];

  let missingMuscleCount = 0;
  for (const f of functionals) {
    if (!f.primaryMuscleGroup || !VALID_MUSCLE_GROUP_SET.has(f.primaryMuscleGroup)) {
      missingMuscleCount++;
      missingDataWarnings.push(
        !f.primaryMuscleGroup
          ? `Gruppo muscolare primario mancante per ${f.variantId}.`
          : `Gruppo muscolare primario non valido ("${String(f.primaryMuscleGroup)}") per ${f.variantId}.`
      );
    }
  }

  if (missingMuscleCount === functionals.length) {
    return {
      evaluability: 'not_evaluable',
      score: null,
      rationale: Object.freeze(['Tutti i movimenti funzionali sono privi di gruppo muscolare noto.']),
      missingDataWarnings: Object.freeze(missingDataWarnings),
    };
  }

  const validFunctionals = functionals.filter(
    f => Boolean(f.primaryMuscleGroup) && VALID_MUSCLE_GROUP_SET.has(f.primaryMuscleGroup)
  );
  const primaryMuscles = validFunctionals.map(m => m.primaryMuscleGroup);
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
  let baseScore = distinctCount / validFunctionals.length;

  if (duplicateMuscles.length === 0) {
    rationale.push(
      `Distribuzione muscolare funzionale bilanciata: ${distinctCount} distretti primari distinti (${Array.from(
        muscleCounts.keys()
      ).join(', ')}).`
    );
  } else {
    rationale.push(
      `Concentrazione muscolare su distretto primario: ${duplicateMuscles.join(
        ', '
      )} (frequenza: ${maxMuscleConcentration}).`
    );
  }

  // Canonical pair-wise overlap evaluation (checks each pair {i, j} once, order-independent)
  let primaryPrimaryOverlaps = 0;
  let primarySecondaryOverlaps = 0;
  let secondarySecondaryOverlaps = 0;

  for (let i = 0; i < validFunctionals.length; i++) {
    for (let j = i + 1; j < validFunctionals.length; j++) {
      const a = validFunctionals[i];
      const b = validFunctionals[j];

      // Primary-primary
      if (a.primaryMuscleGroup === b.primaryMuscleGroup) {
        primaryPrimaryOverlaps++;
      } else {
        // Primary-secondary
        if (b.secondaryMuscles.includes(a.primaryMuscleGroup)) {
          primarySecondaryOverlaps++;
        }
        if (a.secondaryMuscles.includes(b.primaryMuscleGroup)) {
          primarySecondaryOverlaps++;
        }
      }

      // Secondary-secondary (excluding already counted primary matches)
      for (const smA of a.secondaryMuscles) {
        if (
          VALID_MUSCLE_GROUP_SET.has(smA) &&
          smA !== a.primaryMuscleGroup &&
          smA !== b.primaryMuscleGroup &&
          b.secondaryMuscles.includes(smA)
        ) {
          secondarySecondaryOverlaps++;
        }
      }
    }
  }

  if (primarySecondaryOverlaps > 0) {
    baseScore -= primarySecondaryOverlaps * 0.04;
    rationale.push(
      `Sovrapposizioni muscolari primario/secondario: ${primarySecondaryOverlaps}.`
    );
  }
  if (secondarySecondaryOverlaps > 0) {
    baseScore -= secondarySecondaryOverlaps * 0.02;
    rationale.push(
      `Sovrapposizioni muscolari secondario/secondario: ${secondarySecondaryOverlaps}.`
    );
  }

  // Profile muscleFocusHint: handle all 5 canonical hint values
  if (profile) {
    const hint = profile.muscleFocusHint;
    switch (hint) {
      case 'posterior_and_conditioning': {
        const hasPosterior = validFunctionals.some(
          m =>
            POSTERIOR_CHAIN_MUSCLES.has(m.primaryMuscleGroup) ||
            m.secondaryMuscles.some(sm => POSTERIOR_CHAIN_MUSCLES.has(sm))
        );
        if (hasPosterior) {
          baseScore += 0.08;
          rationale.push('Stimolo catena posteriore coerente con profilo "metabolic_threshold".');
        }
        break;
      }
      case 'distributed': {
        const hasUpper = validFunctionals.some(m => UPPER_BODY_MUSCLES.has(m.primaryMuscleGroup));
        const hasLower = validFunctionals.some(m => LOWER_BODY_MUSCLES.has(m.primaryMuscleGroup));
        const hasCore = validFunctionals.some(
          m =>
            CORE_MUSCLES.has(m.primaryMuscleGroup) ||
            m.secondaryMuscles.some(sm => CORE_MUSCLES.has(sm))
        );
        if (hasUpper && hasLower) {
          baseScore += 0.08;
          rationale.push('Distribuzione equilibrata superiore/inferiore coerente con profilo "aerobic_endurance".');
        }
        if (hasCore) {
          baseScore += 0.04;
        }
        break;
      }
      case 'low_impact_distributed': {
        const hasUpper = validFunctionals.some(m => UPPER_BODY_MUSCLES.has(m.primaryMuscleGroup));
        const hasLower = validFunctionals.some(m => LOWER_BODY_MUSCLES.has(m.primaryMuscleGroup));
        if (hasUpper && hasLower) {
          baseScore += 0.08;
          rationale.push('Distribuzione equilibrata a basso impatto coerente con "low_impact_aerobic".');
        }
        break;
      }
      case 'local_muscular_endurance': {
        // Strength endurance: rewards presence of both pushing/pulling or upper/lower resistance movements
        const upperCount = validFunctionals.filter(m => UPPER_BODY_MUSCLES.has(m.primaryMuscleGroup)).length;
        const lowerCount = validFunctionals.filter(m => LOWER_BODY_MUSCLES.has(m.primaryMuscleGroup)).length;
        if (upperCount >= 1 && lowerCount >= 1) {
          baseScore += 0.08;
          rationale.push('Distribuzione mirata a resistenza muscolare locale ("strength_endurance").');
        }
        break;
      }
      case 'explosive_full_body': {
        // Power sprint: rewards full-body involvement
        const hasUpper = validFunctionals.some(m => UPPER_BODY_MUSCLES.has(m.primaryMuscleGroup));
        const hasLower = validFunctionals.some(m => LOWER_BODY_MUSCLES.has(m.primaryMuscleGroup));
        if (hasUpper && hasLower) {
          baseScore += 0.08;
          rationale.push('Coinvolgimento full-body coerente con "power_sprint".');
        }
        break;
      }
    }
  }

  const evaluability: EvaluabilityStatus =
    missingMuscleCount > 0 ? 'partially_evaluable' : 'fully_evaluable';

  return {
    evaluability,
    score: clamp(baseScore),
    rationale: Object.freeze(rationale),
    missingDataWarnings: Object.freeze(missingDataWarnings),
  };
}

/**
 * Dimension C: Articular impact, lumbar load and axial load accumulation.
 *
 * Rules:
 * - Evaluates all movements in composition (functionals + cardio).
 * - Distinguishes known low stress from missing metadata.
 * - Missing metadata is flagged as warning and prevents certifying full safety.
 * - Profile stress preferences are soft, not hard.
 */
function scoreJointSpinalStress(
  movements: readonly MetconCandidate[],
  profile?: ConditioningProfileRuleSet | null
): DimensionScoreDetail {
  if (movements.length === 0) {
    return {
      evaluability: 'not_evaluable',
      score: null,
      rationale: Object.freeze(['Nessun movimento da valutare per lo stress articolare/spinale.']),
      missingDataWarnings: Object.freeze([]),
    };
  }

  const rationale: string[] = [];
  const missingDataWarnings: string[] = [];

  let totalJointImpact = 0;
  let totalLumbarLoad = 0;
  let totalAxialLoad = 0;

  let highJointCount = 0;
  let highLumbarCount = 0;
  let highAxialCount = 0;

  let prefViolations = 0;
  let validFieldsCount = 0;
  let missingOrInvalidFieldsCount = 0;

  const prefMaxJoint = profile?.stressPreferences.preferredMaxJointImpact;
  const prefMaxLumbar = profile?.stressPreferences.preferredMaxLumbarLoad;
  const prefMaxAxial = profile?.stressPreferences.preferredMaxAxialLoad;

  for (const m of movements) {
    const meta = m.metadata;
    if (!meta) {
      missingOrInvalidFieldsCount += 3;
      missingDataWarnings.push(`Metadati assenti per ${m.variantId}.`);
      continue;
    }

    if (
      meta.jointImpact === undefined ||
      meta.jointImpact === null ||
      !VALID_JOINT_IMPACT_SET.has(meta.jointImpact)
    ) {
      missingOrInvalidFieldsCount++;
      missingDataWarnings.push(
        meta.jointImpact === undefined || meta.jointImpact === null
          ? `jointImpact mancante per ${m.variantId}.`
          : `jointImpact non valido ("${meta.jointImpact}") per ${m.variantId}.`
      );
    } else {
      validFieldsCount++;
      const jScore = JOINT_IMPACT_SCORES[meta.jointImpact] ?? 0;
      totalJointImpact += jScore;
      if (meta.jointImpact === 'high') highJointCount++;
      if (prefMaxJoint && jScore > (JOINT_IMPACT_SCORES[prefMaxJoint] ?? 2)) {
        prefViolations++;
      }
    }

    if (
      meta.lumbarLoad === undefined ||
      meta.lumbarLoad === null ||
      !VALID_STRESS_LOAD_SET.has(meta.lumbarLoad)
    ) {
      missingOrInvalidFieldsCount++;
      missingDataWarnings.push(
        meta.lumbarLoad === undefined || meta.lumbarLoad === null
          ? `lumbarLoad mancante per ${m.variantId}.`
          : `lumbarLoad non valido ("${meta.lumbarLoad}") per ${m.variantId}.`
      );
    } else {
      validFieldsCount++;
      const lScore = STRESS_LOAD_SCORES[meta.lumbarLoad] ?? 0;
      totalLumbarLoad += lScore;
      if (meta.lumbarLoad === 'high') highLumbarCount++;
      if (prefMaxLumbar && lScore > (STRESS_LOAD_SCORES[prefMaxLumbar] ?? 2)) {
        prefViolations++;
      }
    }

    if (
      meta.axialLoad === undefined ||
      meta.axialLoad === null ||
      !VALID_STRESS_LOAD_SET.has(meta.axialLoad)
    ) {
      missingOrInvalidFieldsCount++;
      missingDataWarnings.push(
        meta.axialLoad === undefined || meta.axialLoad === null
          ? `axialLoad mancante per ${m.variantId}.`
          : `axialLoad non valido ("${meta.axialLoad}") per ${m.variantId}.`
      );
    } else {
      validFieldsCount++;
      const aScore = STRESS_LOAD_SCORES[meta.axialLoad] ?? 0;
      totalAxialLoad += aScore;
      if (meta.axialLoad === 'high') highAxialCount++;
      if (prefMaxAxial && aScore > (STRESS_LOAD_SCORES[prefMaxAxial] ?? 2)) {
        prefViolations++;
      }
    }
  }

  // Strict evaluability logic:
  // If no fields are valid: totally not evaluable
  if (validFieldsCount === 0) {
    return {
      evaluability: 'not_evaluable',
      score: null,
      rationale: Object.freeze([
        'Metadati di impatto articolare e carico spinale totalmente assenti o non validi.',
      ]),
      missingDataWarnings: Object.freeze(missingDataWarnings),
    };
  }

  // If any field is missing or invalid: partially evaluable, score is STRICTLY null
  if (missingOrInvalidFieldsCount > 0) {
    return {
      evaluability: 'partially_evaluable',
      score: null,
      rationale: Object.freeze([
        `Metadati di stress parziali (${validFieldsCount}/${movements.length * 3} campi validi): valutazione quantitativa non determinabile senza dati completi.`,
      ]),
      missingDataWarnings: Object.freeze(missingDataWarnings),
    };
  }

  // All stress fields present and valid: fully evaluable
  const maxPossibleStress = movements.length * 6.0;
  const actualStress = totalJointImpact + totalLumbarLoad + totalAxialLoad;
  const stressRatio = maxPossibleStress > 0 ? actualStress / maxPossibleStress : 0;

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
    evaluability: 'fully_evaluable',
    score: clamp(baseScore),
    rationale: Object.freeze(rationale),
    missingDataWarnings: Object.freeze(missingDataWarnings),
  };
}

/**
 * Dimension D: Affinity with the active Conditioning Profile.
 *
 * Rules:
 * - Uses exclusively the 5 canonical profiles.
 * - cyclicCardioRole 'optional': presence or absence of cardio is neutral (score 1.0, no penalties).
 * - complexityPreference respected without guessing missing data (no fallback to 'intermediate').
 * - Missing technical complexity or pattern results in score: null and partially_evaluable/not_evaluable.
 */
function scoreProfileAffinity(
  tuple: CandidateTuple,
  functionals: readonly MetconCandidate[],
  profile?: ConditioningProfileRuleSet | null
): DimensionScoreDetail {
  if (!profile) {
    return {
      evaluability: 'not_applicable',
      score: null,
      rationale: Object.freeze(['Nessun profilo specificato: affinità profilo non applicabile.']),
      missingDataWarnings: Object.freeze([]),
    };
  }

  if (functionals.length === 0) {
    return {
      evaluability: 'not_evaluable',
      score: null,
      rationale: Object.freeze(['Nessun movimento funzionale da valutare rispetto al profilo.']),
      missingDataWarnings: Object.freeze([]),
    };
  }

  const rationale: string[] = [];
  const missingDataWarnings: string[] = [];

  let validPatternCount = 0;
  let missingPatternCount = 0;
  let validComplexityCount = 0;
  let missingComplexityCount = 0;

  // 1. Pattern affinity on functional movements
  const preferredSet = new Set(profile.preferredPatterns);
  const secondarySet = new Set(profile.secondaryPatterns);
  let patternScoreSum = 0;

  for (const m of functionals) {
    if (!m.primaryPattern || !VALID_MOVEMENT_PATTERN_SET.has(m.primaryPattern)) {
      missingPatternCount++;
      missingDataWarnings.push(
        !m.primaryPattern
          ? `primaryPattern mancante per ${m.variantId}.`
          : `primaryPattern non valido ("${m.primaryPattern}") per ${m.variantId}.`
      );
    } else {
      validPatternCount++;
      if (preferredSet.has(m.primaryPattern)) {
        patternScoreSum += 1.0;
      } else if (secondarySet.has(m.primaryPattern)) {
        patternScoreSum += 0.65;
      } else {
        patternScoreSum += 0.25;
      }
    }

    const complexity = m.metadata?.technicalComplexity;
    if (!complexity || !VALID_TECHNICAL_COMPLEXITY_SET.has(complexity)) {
      missingComplexityCount++;
      missingDataWarnings.push(
        !complexity
          ? `technicalComplexity mancante per ${m.variantId}.`
          : `technicalComplexity non valida ("${complexity}") per ${m.variantId}.`
      );
    } else {
      validComplexityCount++;
    }
  }

  const totalChecks = functionals.length * 2;
  const totalValid = validPatternCount + validComplexityCount;

  if (totalValid === 0) {
    return {
      evaluability: 'not_evaluable',
      score: null,
      rationale: Object.freeze([
        'Dati del profilo (pattern e complessità tecnica) totalmente assenti o non validi per i movimenti funzionali.',
      ]),
      missingDataWarnings: Object.freeze(missingDataWarnings),
    };
  }

  if (missingPatternCount > 0 || missingComplexityCount > 0) {
    return {
      evaluability: 'partially_evaluable',
      score: null,
      rationale: Object.freeze([
        `Dati di affinità profilo incompleti (${totalValid}/${totalChecks} attributi validi): valutazione quantitativa non determinabile senza dati completi.`,
      ]),
      missingDataWarnings: Object.freeze(missingDataWarnings),
    };
  }

  // All patterns and complexities are valid for all functional movements!
  const patternAffinity = patternScoreSum / functionals.length;
  rationale.push(
    `Affinità pattern funzionali per "${profile.id}": ${(patternAffinity * 100).toFixed(0)}%.`
  );

  // 2. Cyclic cardio role affinity
  const hasCardio = tuple.cardio !== undefined;
  let cardioAffinity = 1.0;

  if (profile.cyclicCardioRole === 'optional') {
    // Optional role: neither presence nor absence generates penalties or unfair advantage
    cardioAffinity = 1.0;
    rationale.push(
      hasCardio
        ? 'Cardio ciclico presente (ruolo opzionale: neutro rispetto al profilo).'
        : 'Cardio ciclico omesso (ruolo opzionale: neutro rispetto al profilo).'
    );
  } else if (profile.prefersCyclicCardio) {
    if (profile.cyclicCardioRole === 'core') {
      cardioAffinity = hasCardio ? 1.0 : 0.40;
      rationale.push(
        hasCardio
          ? 'Cardio ciclico presente (richiesto come componente "core").'
          : 'Cardio ciclico assente per profilo con ruolo "core".'
      );
    } else if (profile.cyclicCardioRole === 'complementary') {
      cardioAffinity = hasCardio ? 1.0 : 0.75;
      rationale.push(
        hasCardio
          ? 'Cardio ciclico presente come componente complementare.'
          : 'Cardio ciclico omesso (complementare per il profilo).'
      );
    }
  } else {
    // prefersCyclicCardio === false (e.g. strength_endurance)
    cardioAffinity = !hasCardio ? 1.0 : 0.85;
    rationale.push(
      !hasCardio
        ? 'Assenza di cardio ciclico coerente con il profilo pesi/forza.'
        : 'Presenza di cardio ciclico in profilo a focus pesi/forza.'
    );
  }

  // 3. Technical complexity preference
  const pref = profile.complexityPreference;
  let complexitySum = 0;
  for (const m of functionals) {
    const level = m.metadata!.technicalComplexity!;
    if (pref === 'keep_accessible') {
      complexitySum += level === 'beginner' ? 1.0 : level === 'intermediate' ? 0.85 : 0.45;
    } else if (pref === 'balanced') {
      complexitySum += level === 'intermediate' ? 1.0 : level === 'beginner' ? 0.90 : 0.80;
    } else {
      // 'allow_higher_if_permitted'
      complexitySum += level === 'advanced' ? 1.0 : level === 'intermediate' ? 0.90 : 0.75;
    }
  }
  const complexityAffinity = complexitySum / functionals.length;

  const totalProfileAffinity =
    patternAffinity * 0.50 + cardioAffinity * 0.30 + complexityAffinity * 0.20;

  return {
    evaluability: 'fully_evaluable',
    score: clamp(totalProfileAffinity),
    rationale: Object.freeze(rationale),
    missingDataWarnings: Object.freeze(missingDataWarnings),
  };
}

/**
 * Dimension E: Context synergy (executed or planned prior session work).
 *
 * Rules:
 * - Only resolved S1-R snapshots are evaluated. S1-U, S2, S3 are ignored.
 * - Missing/standalone context is explicitly 'not_applicable' with score: null.
 * - Empty context without observable exposures is 'not_applicable' (or 'not_evaluable' when data quality gaps exist).
 * - Distinguishes executed (completed / started work) from planned (scheduled work).
 * - Planned work does NOT claim physiological fatigue or completed volume.
 * - Zero null -> 0 coercion and zero arbitrary cardio duration/calorie thresholds.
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
      evaluability: 'not_applicable',
      score: null,
      contextMode: 'none',
      rationale: Object.freeze([
        'Nessun contesto di sessione applicabile (modalità standalone o contesto non disponibile).',
      ]),
      missingDataWarnings: Object.freeze([]),
    };
  }

  const rationale: string[] = [];
  const missingDataWarnings: string[] = [];
  const mode = context.requestedMode; // 'executed' | 'planned'
  let baseScore = 1.0;

  const isExecuted = mode === 'executed';
  let hasMissingExposureQuantData = false;

  // 1. Check prior pattern exposures (never coerce null -> 0)
  const heavilyExposedPatterns = new Set<MovementPattern>();
  for (const exp of context.patternExposures) {
    const rawCount = isExecuted
      ? exp.primaryCompletedSets ?? exp.completedSets
      : exp.primaryPlannedSets ?? exp.plannedSets;
    const hasNumericCount = typeof rawCount === 'number' && Number.isFinite(rawCount);
    if (!hasNumericCount) {
      hasMissingExposureQuantData = true;
    }
    if ((hasNumericCount && rawCount >= 4) || exp.primaryExerciseCount >= 2) {
      heavilyExposedPatterns.add(exp.pattern);
    }
  }

  let patternOverlapCount = 0;
  for (const m of movements) {
    if (heavilyExposedPatterns.has(m.primaryPattern)) {
      patternOverlapCount++;
    }
  }

  if (context.patternExposures.length > 0) {
    if (patternOverlapCount > 0) {
      baseScore -= patternOverlapCount * 0.15;
      if (isExecuted) {
        rationale.push(
          `Sovrapposizione di pattern con lavoro completato: ${patternOverlapCount} movimenti sollecitano pattern già eseguiti nella seduta.`
        );
      } else {
        rationale.push(
          `Sovrapposizione di pattern con lavoro programmato: ${patternOverlapCount} movimenti coincidono con pattern pianificati nella scheda.`
        );
      }
    } else {
      if (isExecuted) {
        rationale.push('Nessuna sovrapposizione primaria con i pattern del lavoro completato.');
      } else {
        rationale.push('Nessuna sovrapposizione primaria con i pattern del lavoro pianificato.');
      }
    }
  }

  // 2. Check prior muscle exposures (never coerce null -> 0)
  const heavilyExposedMuscles = new Set<MuscleGroup>();
  for (const exp of context.muscleExposures) {
    const rawCount = isExecuted ? exp.primaryCompletedSets : exp.primaryPlannedSets;
    const hasNumericCount = typeof rawCount === 'number' && Number.isFinite(rawCount);
    if (!hasNumericCount) {
      hasMissingExposureQuantData = true;
    }
    if ((hasNumericCount && rawCount >= 4) || exp.primaryExerciseCount >= 2) {
      heavilyExposedMuscles.add(exp.muscleGroup);
    }
  }

  let muscleOverlapCount = 0;
  for (const m of movements) {
    if (heavilyExposedMuscles.has(m.primaryMuscleGroup)) {
      muscleOverlapCount++;
    }
  }

  if (context.muscleExposures.length > 0) {
    if (muscleOverlapCount > 0) {
      baseScore -= muscleOverlapCount * 0.15;
      if (isExecuted) {
        rationale.push(
          `Sovrapposizione muscolare con lavoro completato: ${muscleOverlapCount} movimenti su distretti già stimolati.`
        );
      } else {
        rationale.push(
          `Sovrapposizione muscolare con lavoro programmato: ${muscleOverlapCount} movimenti su distretti pianificati.`
        );
      }
    } else {
      if (isExecuted) {
        rationale.push('Distretti muscolari complementari rispetto al lavoro completato.');
      } else {
        rationale.push('Distretti muscolari complementari rispetto al lavoro pianificato.');
      }
    }
  }

  // 3. Check resolved prior METCON movements (Strict S1-R only)
  let resolvedMetconCount = 0;
  if (context.metcon && context.metcon.movements.length > 0) {
    const priorResolvedVariantIds = new Set<string>();
    for (const mov of context.metcon.movements) {
      if (
        mov.snapshotStatus === 'resolved' &&
        mov.snapshotCategory === 'S1-R' &&
        typeof mov.variantId === 'string'
      ) {
        priorResolvedVariantIds.add(mov.variantId);
        resolvedMetconCount++;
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

  // 4. Check prior cardio activities in context (strict executed/started vs planned separation, no null -> 0 coercion, no arbitrary duration/calorie thresholds)
  let relevantCardioCount = 0;
  let hasIncompleteCardioMetrics = Boolean(context.dataQuality.legacyCardioWithoutStatus);

  if (context.cardio && Array.isArray(context.cardio.activities) && context.cardio.activities.length > 0) {
    const relevantActivities = context.cardio.activities.filter(act =>
      isExecuted
        ? act.status === 'completed' || act.status === 'started'
        : act.status === 'planned'
    );
    relevantCardioCount = relevantActivities.length;

    if (relevantActivities.length > 0) {
      let completedCount = 0;
      let startedCount = 0;
      let plannedCount = 0;

      for (const act of relevantActivities) {
        if (act.status === 'completed') completedCount++;
        else if (act.status === 'started') startedCount++;
        else if (act.status === 'planned') plannedCount++;

        if (act.hasIncompleteMetrics) {
          hasIncompleteCardioMetrics = true;
        }
        const hasDuration = isExecuted
          ? (act.actualDurationMin !== null &&
              Number.isFinite(act.actualDurationMin) &&
              act.actualDurationMin > 0) ||
            (act.actualDurationSec !== null &&
              Number.isFinite(act.actualDurationSec) &&
              act.actualDurationSec > 0)
          : act.targetDurationMin !== null &&
            Number.isFinite(act.targetDurationMin) &&
            act.targetDurationMin > 0;

        if (!hasDuration) {
          hasIncompleteCardioMetrics = true;
        }
      }

      if (hasIncompleteCardioMetrics) {
        missingDataWarnings.push(
          'Metriche cardio del contesto incomplete: dati mancanti non vengono convertiti in zero né stimati.'
        );
      }

      const addsCyclicCardio = movements.some(m => m.isCardio);
      let stateDescriptor: string;
      if (isExecuted) {
        if (completedCount > 0 && startedCount > 0) {
          stateDescriptor = 'completata e avviata (in corso)';
        } else if (startedCount > 0) {
          stateDescriptor = 'avviata (in corso)';
        } else {
          stateDescriptor = 'completata';
        }
      } else {
        stateDescriptor = `pianificata (${plannedCount})`;
      }

      if (addsCyclicCardio) {
        rationale.push(
          isExecuted
            ? `Attività cardio ${stateDescriptor} già rilevata nella seduta: la composizione include una stazione cardio aggiuntiva (nessuna penalizzazione numerica automatica né divieto implicito).`
            : `Attività cardio ${stateDescriptor} nella scheda: la composizione include una stazione cardio aggiuntiva programmata (nessuna penalizzazione numerica automatica né divieto implicito).`
        );
      } else {
        rationale.push(
          isExecuted
            ? `Composizione funzionale senza stazione cardio aggiuntiva accanto all'attività cardio ${stateDescriptor} nella seduta.`
            : `Composizione funzionale senza stazione cardio aggiuntiva accanto all'attività cardio ${stateDescriptor} nella scheda.`
        );
      }
    }
  } else if (hasIncompleteCardioMetrics) {
    missingDataWarnings.push(
      'Attività cardio legacy senza stato esplicito: presenza cardio non determinabile.'
    );
  }

  const hasObservableExposures =
    context.patternExposures.length > 0 ||
    context.muscleExposures.length > 0 ||
    resolvedMetconCount > 0 ||
    relevantCardioCount > 0;

  const hasContextQualityGaps =
    context.status === 'incomplete' ||
    context.completeness !== 'complete' ||
    context.dataQuality.hasIncompleteOrUnresolvedSnapshots ||
    context.dataQuality.hasUnclassifiedExercises ||
    context.dataQuality.hasMissingQuantitativeData ||
    hasMissingExposureQuantData ||
    hasIncompleteCardioMetrics;

  if (!hasObservableExposures) {
    if (hasContextQualityGaps) {
      return {
        evaluability: 'not_evaluable',
        score: null,
        contextMode: mode,
        rationale: Object.freeze([
          'Contesto presente ma privo di esposizioni risolvibili con dati completi (nessuna stima o coercizione applicata).',
        ]),
        missingDataWarnings: Object.freeze(missingDataWarnings),
      };
    }

    return {
      evaluability: 'not_applicable',
      score: null,
      contextMode: mode,
      rationale: Object.freeze([
        isExecuted
          ? 'Nessuna esposizione precedente osservata nella seduta: sinergia contesto non applicabile.'
          : 'Nessun lavoro precedente pianificato nella scheda: sinergia contesto non applicabile.',
      ]),
      missingDataWarnings: Object.freeze([]),
    };
  }

  const evaluability: EvaluabilityStatus = hasContextQualityGaps
    ? 'partially_evaluable'
    : 'fully_evaluable';

  return {
    evaluability,
    score: clamp(baseScore),
    contextMode: mode,
    rationale: Object.freeze(rationale),
    missingDataWarnings: Object.freeze(missingDataWarnings),
  };
}

/**
 * Pure multidimensional evaluator for complete candidate compositions.
 *
 * Guarantees in M.3.2.9.3.1-R / M.3.2.9.3.3 / M.3.2.9.3.4:
 * - NO premature ranking or arbitrary composite weighting (totalScore is explicitly null).
 * - 5 distinct, transparent dimensions with evaluability status.
 * - Missing/invalid metadata explicitly warned and not treated as zero/favorable.
 * - Cardio evaluated according to actual profile role, not inflating functional pattern variety.
 * - Executed vs Planned context strictly separated (including completed/started/planned cardio).
 * - Zero arbitrary cardio duration/calorie thresholds and zero undocumented intensity score bonuses.
 * - S1-R strictly respected (S1-U/S2/S3 ignored without semantic guessing).
 * - Deterministic, order-independent.
 * - Zero input mutations, zero random, zero timestamp.
 */
export function scoreComposition(params: ScoreCompositionParams): ScoredCompositionResult {
  const { tuple, profile, context, freezeResult = true } = params;
  const canonicalAllMovements = getCanonicalMovements(tuple);
  const canonicalFunctionals = getCanonicalFunctionals(tuple);

  const patternDetail = scoreMotorPattern(canonicalFunctionals, profile);
  const muscleDetail = scoreMuscleDistribution(canonicalFunctionals, profile);
  const stressDetail = scoreJointSpinalStress(canonicalAllMovements, profile);
  const profileDetail = scoreProfileAffinity(tuple, canonicalFunctionals, profile);
  const contextDetail = scoreContextSynergy(canonicalAllMovements, context);

  const breakdown: CompositionScoreBreakdown = freezeResult
    ? Object.freeze({
        motorPattern: patternDetail,
        muscleDistribution: muscleDetail,
        jointSpinalStress: stressDetail,
        profileAffinity: profileDetail,
        contextSynergy: contextDetail,
      })
    : {
        motorPattern: patternDetail,
        muscleDistribution: muscleDetail,
        jointSpinalStress: stressDetail,
        profileAffinity: profileDetail,
        contextSynergy: contextDetail,
      };

  const summaryRationale: string[] = [
    `Valutazione multidimensionale (ranking ponderato non applicato)`,
    `Pattern funzionali: ${patternDetail.score !== null ? `${(patternDetail.score * 100).toFixed(0)}%` : 'N.D.'} (${patternDetail.evaluability})`,
    `Distribuzione muscolare: ${muscleDetail.score !== null ? `${(muscleDetail.score * 100).toFixed(0)}%` : 'N.D.'} (${muscleDetail.evaluability})`,
    `Stress articolare/spinale: ${stressDetail.score !== null ? `${(stressDetail.score * 100).toFixed(0)}%` : 'N.D.'} (${stressDetail.evaluability})`,
    `Affinità profilo: ${profileDetail.score !== null ? `${(profileDetail.score * 100).toFixed(0)}%` : 'N.D.'} (${profileDetail.evaluability})`,
  ];

  if (contextDetail.contextMode !== 'none') {
    summaryRationale.push(
      `Sinergia contesto (${contextDetail.contextMode}): ${
        contextDetail.score !== null ? `${(contextDetail.score * 100).toFixed(0)}%` : 'N.D.'
      } (${contextDetail.evaluability})`
    );
  } else {
    summaryRationale.push(`Sinergia contesto: N.A. (nessun contesto applicabile)`);
  }

  const result: ScoredCompositionResult = {
    totalScore: null,
    breakdown,
    candidateVariantIds: freezeResult
      ? Object.freeze(canonicalAllMovements.map(m => m.variantId))
      : canonicalAllMovements.map(m => m.variantId),
    hasCardio: tuple.cardio !== undefined,
    summaryRationale: freezeResult ? Object.freeze(summaryRationale) : summaryRationale,
  };

  return freezeResult ? Object.freeze(result) : result;
}
