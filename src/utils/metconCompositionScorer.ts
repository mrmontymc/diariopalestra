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

export type ScorableCandidateTuple =
  | CandidateTuple
  | {
      readonly functionals: readonly MetconCandidate[];
      readonly cardios?: readonly MetconCandidate[];
      readonly cardio?: MetconCandidate;
    };

export interface ScoreCompositionParams {
  readonly tuple: ScorableCandidateTuple;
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

function getCanonicalCardios(tuple: ScorableCandidateTuple): readonly MetconCandidate[] {
  const raw = Array.isArray(tuple.cardios)
    ? tuple.cardios
    : tuple.cardio
      ? [tuple.cardio]
      : [];
  if (raw.length === 0) return Object.freeze([]);
  const list = raw.filter((c): c is MetconCandidate => Boolean(c));
  list.sort(compareCandidatesByVariantId);
  return Object.freeze(list);
}

/**
 * Canonically sorts all movements in the tuple to guarantee
 * strict order-independence across all evaluation dimensions.
 */
function getCanonicalMovements(tuple: ScorableCandidateTuple): readonly MetconCandidate[] {
  const functionals = Array.isArray(tuple.functionals)
    ? tuple.functionals.filter((c): c is MetconCandidate => Boolean(c))
    : [];
  const list = [...functionals, ...getCanonicalCardios(tuple)];
  list.sort(compareCandidatesByVariantId);
  return Object.freeze(list);
}

function getCanonicalFunctionals(tuple: ScorableCandidateTuple): readonly MetconCandidate[] {
  const list = Array.isArray(tuple.functionals)
    ? tuple.functionals.filter((c): c is MetconCandidate => Boolean(c))
    : [];
  list.sort(compareCandidatesByVariantId);
  return Object.freeze(list);
}

/**
 * Dimension A: Motor pattern distribution and complementarity.
 *
 * Evaluates functional movements strictly on biomechanical patterns (DA-02):
 * - Cardio movements are NOT conflated into functional pattern variety.
 * - Profile pattern matching is delegated exclusively to `scoreProfileAffinity()` to avoid double weighting.
 * - Evaluates both primary pattern duplication and primary-secondary / secondary-secondary overlaps.
 * - Missing pattern data is explicitly warned and impacts evaluability.
 */
function scoreMotorPattern(
  functionals: readonly MetconCandidate[]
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
  let baseScore = distinctPrimaryCount / validFunctionals.length;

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

  // 2. Functional complementary pairings (Push/Pull, Upper/Lower, Core/Locomotion)
  const allPatterns = new Set<MovementPattern>();
  const normalizedSecondaryByCandidate = validFunctionals.map(m => {
    allPatterns.add(m.primaryPattern);
    const secSet = new Set<MovementPattern>();
    for (const sp of m.secondaryPatterns) {
      if (VALID_MOVEMENT_PATTERN_SET.has(sp) && sp !== m.primaryPattern) {
        secSet.add(sp);
        allPatterns.add(sp);
      }
    }
    return secSet;
  });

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

  // 3. Pair-wise secondary pattern overlap detection (checks each pair {i, j} once, order-independent)
  let primarySecondaryPatternOverlaps = 0;
  let secondarySecondaryPatternOverlaps = 0;

  for (let i = 0; i < validFunctionals.length; i++) {
    for (let j = i + 1; j < validFunctionals.length; j++) {
      const a = validFunctionals[i];
      const b = validFunctionals[j];
      const secA = normalizedSecondaryByCandidate[i];
      const secB = normalizedSecondaryByCandidate[j];

      if (a.primaryPattern !== b.primaryPattern) {
        if (secB.has(a.primaryPattern)) {
          primarySecondaryPatternOverlaps++;
        }
        if (secA.has(b.primaryPattern)) {
          primarySecondaryPatternOverlaps++;
        }
      }

      for (const spA of secA) {
        if (spA !== b.primaryPattern && secB.has(spA)) {
          secondarySecondaryPatternOverlaps++;
        }
      }
    }
  }

  // Cap complementarity headroom before subtracting secondary overlaps so primary-secondary redundancies remain observable
  let finalScore = clamp(baseScore);
  if (primarySecondaryPatternOverlaps > 0) {
    finalScore -= Math.min(0.24, primarySecondaryPatternOverlaps * 0.08);
    rationale.push(
      `Sovrapposizioni pattern primario/secondario tra movimenti: ${primarySecondaryPatternOverlaps}.`
    );
  }
  if (secondarySecondaryPatternOverlaps > 0) {
    finalScore -= Math.min(0.12, secondarySecondaryPatternOverlaps * 0.03);
    rationale.push(
      `Sovrapposizioni pattern secondario/secondario tra movimenti: ${secondarySecondaryPatternOverlaps}.`
    );
  }

  const evaluability: EvaluabilityStatus =
    missingPatternCount > 0 ? 'partially_evaluable' : 'fully_evaluable';

  return {
    evaluability,
    score: clamp(finalScore),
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
  const normalizedSecondaryMuscles = validFunctionals.map(m => {
    const set = new Set<MuscleGroup>();
    for (const sm of m.secondaryMuscles) {
      if (VALID_MUSCLE_GROUP_SET.has(sm) && sm !== m.primaryMuscleGroup) {
        set.add(sm);
      }
    }
    return set;
  });

  let primarySecondaryOverlaps = 0;
  let secondarySecondaryOverlaps = 0;

  for (let i = 0; i < validFunctionals.length; i++) {
    for (let j = i + 1; j < validFunctionals.length; j++) {
      const a = validFunctionals[i];
      const b = validFunctionals[j];
      const secA = normalizedSecondaryMuscles[i];
      const secB = normalizedSecondaryMuscles[j];

      if (a.primaryMuscleGroup !== b.primaryMuscleGroup) {
        if (secB.has(a.primaryMuscleGroup)) {
          primarySecondaryOverlaps++;
        }
        if (secA.has(b.primaryMuscleGroup)) {
          primarySecondaryOverlaps++;
        }
      }

      // Secondary-secondary (excluding primary matches and deduplicated per candidate)
      for (const smA of secA) {
        if (smA !== b.primaryMuscleGroup && secB.has(smA)) {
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

  // Profile muscleFocusHint: handle all 5 canonical hint values (recognizing 'full' and secondary muscle involvement without synthetic expansion)
  if (profile) {
    const hint = profile.muscleFocusHint;
    const fullCount = validFunctionals.filter(m => m.primaryMuscleGroup === 'full').length;
    const hasFullBody = fullCount > 0;
    const upperCount = validFunctionals.filter(
      m =>
        UPPER_BODY_MUSCLES.has(m.primaryMuscleGroup) ||
        m.secondaryMuscles.some(sm => UPPER_BODY_MUSCLES.has(sm))
    ).length;
    const lowerCount = validFunctionals.filter(
      m =>
        LOWER_BODY_MUSCLES.has(m.primaryMuscleGroup) ||
        m.secondaryMuscles.some(sm => LOWER_BODY_MUSCLES.has(sm))
    ).length;
    const hasUpper = upperCount > 0;
    const hasLower = lowerCount > 0;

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
        const hasCore = validFunctionals.some(
          m =>
            CORE_MUSCLES.has(m.primaryMuscleGroup) ||
            m.secondaryMuscles.some(sm => CORE_MUSCLES.has(sm))
        );
        if ((hasUpper && hasLower) || (hasFullBody && validFunctionals.length >= 2)) {
          baseScore += 0.08;
          rationale.push('Distribuzione equilibrata superiore/inferiore coerente con profilo "aerobic_endurance".');
        }
        if (hasCore) {
          baseScore += 0.04;
        }
        break;
      }
      case 'low_impact_distributed': {
        if ((hasUpper && hasLower) || (hasFullBody && validFunctionals.length >= 2)) {
          baseScore += 0.08;
          rationale.push('Distribuzione equilibrata a basso impatto coerente con "low_impact_aerobic".');
        }
        break;
      }
      case 'local_muscular_endurance': {
        // Strength endurance: rewards presence of upper/lower resistance movements or complementary full-body stimulus
        if (
          (upperCount >= 1 && lowerCount >= 1) ||
          (hasFullBody && (upperCount >= 1 || lowerCount >= 1 || fullCount >= 2))
        ) {
          baseScore += 0.08;
          rationale.push('Distribuzione mirata a resistenza muscolare locale ("strength_endurance").');
        }
        break;
      }
      case 'explosive_full_body': {
        // Power sprint: rewards explicit 'full' body movements as well as upper + lower combinations
        if (hasFullBody || (hasUpper && hasLower)) {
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
  hasCardio: boolean,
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
      const validSecondary = m.secondaryPatterns.filter(
        sp => VALID_MOVEMENT_PATTERN_SET.has(sp) && sp !== m.primaryPattern
      );
      const secMatchesPreferred = validSecondary.some(sp => preferredSet.has(sp));
      const secMatchesSecondary = validSecondary.some(sp => secondarySet.has(sp));

      if (preferredSet.has(m.primaryPattern)) {
        patternScoreSum += 1.0;
      } else if (secondarySet.has(m.primaryPattern)) {
        patternScoreSum += secMatchesPreferred ? 0.70 : 0.65;
      } else if (secMatchesPreferred) {
        patternScoreSum += 0.45;
      } else if (secMatchesSecondary) {
        patternScoreSum += 0.35;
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

  // 2. Cyclic cardio role affinity (strictly binary presence/absence per DA-2)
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

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Computes a bounded exposure severity in [0, 1] from primary (1.0x) and secondary (0.5x)
 * set counts without coercing null/missing counts into zero.
 */
function resolveExposureSeverity(params: {
  primaryExerciseCount: number;
  secondaryExerciseCount: number;
  primarySets: number | null;
  secondarySets: number | null;
}): { severity: number; hasMissingQuantData: boolean } {
  const { primaryExerciseCount, secondaryExerciseCount, primarySets, secondarySets } = params;
  const hasPrimaryNumeric = isFiniteNumber(primarySets);
  const hasSecondaryNumeric = isFiniteNumber(secondarySets);

  const missingPrimary = primaryExerciseCount > 0 && !hasPrimaryNumeric;
  const missingSecondary = secondaryExerciseCount > 0 && !hasSecondaryNumeric;
  const hasMissingQuantData =
    missingPrimary ||
    missingSecondary ||
    (primaryExerciseCount === 0 && secondaryExerciseCount === 0 && !hasPrimaryNumeric && !hasSecondaryNumeric);

  if (!hasPrimaryNumeric && !hasSecondaryNumeric) {
    // Structural count fallback strictly when counts are known without synthesizing set numbers
    if (primaryExerciseCount >= 2) {
      return { severity: 0.75, hasMissingQuantData };
    }
    if (primaryExerciseCount === 1 && secondaryExerciseCount >= 2) {
      return { severity: 0.45, hasMissingQuantData };
    }
    return { severity: 0, hasMissingQuantData };
  }

  const weightedSets =
    (hasPrimaryNumeric ? Math.max(0, primarySets) : 0) * 1.0 +
    (hasSecondaryNumeric ? Math.max(0, secondarySets) : 0) * 0.5;

  let severity = 0;
  if (weightedSets >= 6 || primaryExerciseCount >= 2) {
    severity = 1.0;
  } else if (weightedSets >= 3) {
    severity = 0.75;
  } else if (weightedSets > 1) {
    severity = 0.50;
  }

  return { severity, hasMissingQuantData };
}

/**
 * Dimension E: Context synergy (executed or planned prior session work).
 *
 * Rules:
 * - Only resolved S1-R snapshots are evaluated. S1-U, S2, S3 are ignored.
 * - Evaluates both primary and secondary patterns/muscles on context exposures and candidate movements.
 * - Bounded per-movement penalties prevent composite movements from suffering disproportionate multi-hit stacks.
 * - Never invents synthetic muscle mappings for muscleGroup: 'full'.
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

  // 1. Check prior pattern exposures (primary + secondary, never coerce null -> 0)
  const patternSeverityMap = new Map<MovementPattern, number>();
  for (const exp of context.patternExposures) {
    const primarySets = isExecuted
      ? exp.primaryCompletedSets ?? (exp.secondaryExerciseCount === 0 ? exp.completedSets : null)
      : exp.primaryPlannedSets ?? (exp.secondaryExerciseCount === 0 ? exp.plannedSets : null);
    const secondarySets = isExecuted ? exp.secondaryCompletedSets : exp.secondaryPlannedSets;

    const { severity, hasMissingQuantData } = resolveExposureSeverity({
      primaryExerciseCount: exp.primaryExerciseCount,
      secondaryExerciseCount: exp.secondaryExerciseCount,
      primarySets,
      secondarySets,
    });

    if (hasMissingQuantData) {
      hasMissingExposureQuantData = true;
      missingDataWarnings.push(
        `Dati quantitativi incompleti nel contesto per pattern "${exp.pattern}": valori mancanti non convertiti in zero.`
      );
    }
    if (severity > 0) {
      const prev = patternSeverityMap.get(exp.pattern) ?? 0;
      if (severity > prev) {
        patternSeverityMap.set(exp.pattern, severity);
      }
    }
  }

  let primaryPatternOverlapCount = 0;
  let secondaryPatternOverlapCount = 0;
  let totalPatternPenalty = 0;

  for (const m of movements) {
    const primarySeverity = VALID_MOVEMENT_PATTERN_SET.has(m.primaryPattern)
      ? (patternSeverityMap.get(m.primaryPattern) ?? 0)
      : 0;
    if (primarySeverity > 0) {
      primaryPatternOverlapCount++;
    }

    const uniqueSecondary = new Set<MovementPattern>();
    for (const sp of m.secondaryPatterns) {
      if (VALID_MOVEMENT_PATTERN_SET.has(sp) && sp !== m.primaryPattern) {
        uniqueSecondary.add(sp);
      }
    }

    let secondaryContribution = 0;
    let matchedSecondaryForMovement = false;
    for (const sp of uniqueSecondary) {
      const secSeverity = patternSeverityMap.get(sp) ?? 0;
      if (secSeverity > 0) {
        matchedSecondaryForMovement = true;
        secondaryContribution += secSeverity * 0.06;
      }
    }
    if (matchedSecondaryForMovement) {
      secondaryPatternOverlapCount++;
    }

    const movementPatternPenalty = Math.min(
      0.20,
      primarySeverity * 0.15 + Math.min(0.09, secondaryContribution)
    );
    totalPatternPenalty += movementPatternPenalty;
  }

  if (context.patternExposures.length > 0) {
    if (totalPatternPenalty > 0) {
      baseScore -= totalPatternPenalty;
      const details: string[] = [];
      if (primaryPatternOverlapCount > 0) {
        details.push(`${primaryPatternOverlapCount} su pattern primario`);
      }
      if (secondaryPatternOverlapCount > 0) {
        details.push(`${secondaryPatternOverlapCount} su pattern secondario`);
      }
      rationale.push(
        isExecuted
          ? `Sovrapposizione di pattern con lavoro completato (${details.join(', ')}).`
          : `Sovrapposizione di pattern con lavoro programmato (${details.join(', ')}).`
      );
    } else {
      rationale.push(
        isExecuted
          ? 'Nessuna sovrapposizione di pattern (primari o secondari) con il lavoro completato.'
          : 'Nessuna sovrapposizione di pattern (primari o secondari) con il lavoro pianificato.'
      );
    }
  }

  // 2. Check prior muscle exposures (primary + secondary, never coerce null -> 0, never expand 'full')
  const muscleSeverityMap = new Map<MuscleGroup, number>();
  for (const exp of context.muscleExposures) {
    const primarySets = isExecuted ? exp.primaryCompletedSets : exp.primaryPlannedSets;
    const secondarySets = isExecuted ? exp.secondaryCompletedSets : exp.secondaryPlannedSets;

    const { severity, hasMissingQuantData } = resolveExposureSeverity({
      primaryExerciseCount: exp.primaryExerciseCount,
      secondaryExerciseCount: exp.secondaryExerciseCount,
      primarySets,
      secondarySets,
    });

    if (hasMissingQuantData) {
      hasMissingExposureQuantData = true;
      missingDataWarnings.push(
        `Dati quantitativi incompleti nel contesto per distretto "${exp.muscleGroup}": valori mancanti non convertiti in zero.`
      );
    }
    if (severity > 0) {
      const prev = muscleSeverityMap.get(exp.muscleGroup) ?? 0;
      if (severity > prev) {
        muscleSeverityMap.set(exp.muscleGroup, severity);
      }
    }
  }

  let primaryMuscleOverlapCount = 0;
  let secondaryMuscleOverlapCount = 0;
  let hasFullBodyMovementWithMuscleContext = false;
  let totalMusclePenalty = 0;

  for (const m of movements) {
    if (m.primaryMuscleGroup === 'full') {
      if (context.muscleExposures.length > 0) {
        hasFullBodyMovementWithMuscleContext = true;
      }
      // Do NOT synthesize muscle groups for 'full'; only check explicit 'full' exposure if present
      const explicitFullSeverity = muscleSeverityMap.get('full') ?? 0;
      if (explicitFullSeverity > 0) {
        primaryMuscleOverlapCount++;
        totalMusclePenalty += Math.min(0.20, explicitFullSeverity * 0.15);
      }
      continue;
    }

    const primarySeverity = VALID_MUSCLE_GROUP_SET.has(m.primaryMuscleGroup)
      ? (muscleSeverityMap.get(m.primaryMuscleGroup) ?? 0)
      : 0;
    if (primarySeverity > 0) {
      primaryMuscleOverlapCount++;
    }

    const uniqueSecondary = new Set<MuscleGroup>();
    for (const sm of m.secondaryMuscles) {
      if (
        VALID_MUSCLE_GROUP_SET.has(sm) &&
        sm !== 'full' &&
        sm !== m.primaryMuscleGroup
      ) {
        uniqueSecondary.add(sm);
      }
    }

    let secondaryContribution = 0;
    let matchedSecondaryForMovement = false;
    for (const sm of uniqueSecondary) {
      const secSeverity = muscleSeverityMap.get(sm) ?? 0;
      if (secSeverity > 0) {
        matchedSecondaryForMovement = true;
        secondaryContribution += secSeverity * 0.06;
      }
    }
    if (matchedSecondaryForMovement) {
      secondaryMuscleOverlapCount++;
    }

    const movementMusclePenalty = Math.min(
      0.20,
      primarySeverity * 0.15 + Math.min(0.09, secondaryContribution)
    );
    totalMusclePenalty += movementMusclePenalty;
  }

  if (context.muscleExposures.length > 0) {
    if (totalMusclePenalty > 0) {
      baseScore -= totalMusclePenalty;
      const details: string[] = [];
      if (primaryMuscleOverlapCount > 0) {
        details.push(`${primaryMuscleOverlapCount} su distretto primario`);
      }
      if (secondaryMuscleOverlapCount > 0) {
        details.push(`${secondaryMuscleOverlapCount} su distretto secondario`);
      }
      rationale.push(
        isExecuted
          ? `Sovrapposizione muscolare con lavoro completato (${details.join(', ')}).`
          : `Sovrapposizione muscolare con lavoro programmato (${details.join(', ')}).`
      );
    } else {
      rationale.push(
        isExecuted
          ? 'Distretti muscolari complementari rispetto al lavoro completato.'
          : 'Distretti muscolari complementari rispetto al lavoro pianificato.'
      );
    }
    if (hasFullBodyMovementWithMuscleContext) {
      rationale.push(
        'Movimento classificato "full": valutato sui pattern motori reali senza espansione muscolare sintetica.'
      );
    }
  }

  // 3. Check resolved prior METCON movements (Strict S1-R only: variant repeat + semantic pattern/muscle overlap)
  let resolvedMetconCount = 0;
  if (context.metcon && context.metcon.movements.length > 0) {
    const priorResolvedVariantIds = new Set<string>();
    const priorS1RPrimaryPatterns = new Set<MovementPattern>();
    const priorS1RSecondaryPatterns = new Set<MovementPattern>();
    const priorS1RPrimaryMuscles = new Set<MuscleGroup>();
    const priorS1RSecondaryMuscles = new Set<MuscleGroup>();

    for (const mov of context.metcon.movements) {
      if (mov.snapshotStatus === 'resolved' && mov.snapshotCategory === 'S1-R') {
        resolvedMetconCount++;
        if (typeof mov.variantId === 'string') {
          priorResolvedVariantIds.add(mov.variantId);
        }
        if (mov.primaryPattern && VALID_MOVEMENT_PATTERN_SET.has(mov.primaryPattern)) {
          priorS1RPrimaryPatterns.add(mov.primaryPattern);
        }
        for (const sp of mov.secondaryPatterns) {
          if (VALID_MOVEMENT_PATTERN_SET.has(sp)) {
            priorS1RSecondaryPatterns.add(sp);
          }
        }
        if (
          mov.primaryMuscleGroup &&
          VALID_MUSCLE_GROUP_SET.has(mov.primaryMuscleGroup) &&
          mov.primaryMuscleGroup !== 'full'
        ) {
          priorS1RPrimaryMuscles.add(mov.primaryMuscleGroup);
        }
        for (const sm of mov.secondaryMuscles) {
          if (VALID_MUSCLE_GROUP_SET.has(sm) && sm !== 'full') {
            priorS1RSecondaryMuscles.add(sm);
          }
        }
      }
    }

    let repeatedVariantCount = 0;
    let semanticOverlapCount = 0;
    let metconS1RPenalty = 0;

    for (const m of movements) {
      // Exact variant match takes precedence without stacking extra S1-R semantic penalties on the same item
      if (priorResolvedVariantIds.has(m.variantId)) {
        repeatedVariantCount++;
        metconS1RPenalty += 0.25;
        continue;
      }

      let patPenalty = 0;
      if (VALID_MOVEMENT_PATTERN_SET.has(m.primaryPattern)) {
        if (priorS1RPrimaryPatterns.has(m.primaryPattern)) {
          patPenalty += 0.08;
        } else if (priorS1RSecondaryPatterns.has(m.primaryPattern)) {
          patPenalty += 0.04;
        }
      }
      let secPatAcc = 0;
      for (const sp of new Set(m.secondaryPatterns)) {
        if (!VALID_MOVEMENT_PATTERN_SET.has(sp) || sp === m.primaryPattern) continue;
        if (priorS1RPrimaryPatterns.has(sp)) {
          secPatAcc += 0.04;
        } else if (priorS1RSecondaryPatterns.has(sp)) {
          secPatAcc += 0.02;
        }
      }
      patPenalty = Math.min(0.10, patPenalty + Math.min(0.06, secPatAcc));

      let musPenalty = 0;
      if (m.primaryMuscleGroup !== 'full' && VALID_MUSCLE_GROUP_SET.has(m.primaryMuscleGroup)) {
        if (priorS1RPrimaryMuscles.has(m.primaryMuscleGroup)) {
          musPenalty += 0.08;
        } else if (priorS1RSecondaryMuscles.has(m.primaryMuscleGroup)) {
          musPenalty += 0.04;
        }
        let secMusAcc = 0;
        for (const sm of new Set(m.secondaryMuscles)) {
          if (!VALID_MUSCLE_GROUP_SET.has(sm) || sm === 'full' || sm === m.primaryMuscleGroup) continue;
          if (priorS1RPrimaryMuscles.has(sm)) {
            secMusAcc += 0.04;
          } else if (priorS1RSecondaryMuscles.has(sm)) {
            secMusAcc += 0.02;
          }
        }
        musPenalty = Math.min(0.10, musPenalty + Math.min(0.06, secMusAcc));
      }

      const combinedSemanticPenalty = Math.min(0.18, patPenalty + musPenalty);
      if (combinedSemanticPenalty > 0) {
        semanticOverlapCount++;
        metconS1RPenalty += combinedSemanticPenalty;
      }
    }

    if (repeatedVariantCount > 0) {
      baseScore -= metconS1RPenalty;
      rationale.push(
        isExecuted
          ? `Ripetizione di varianti già presenti nel METCON precedente (S1-R): ${repeatedVariantCount}${
              semanticOverlapCount > 0
                ? `, più ${semanticOverlapCount} sovrapposizioni semantiche di pattern/distretto`
                : ''
            }.`
          : `Ripetizione di varianti già presenti nel METCON programmato (S1-R): ${repeatedVariantCount}${
              semanticOverlapCount > 0
                ? `, più ${semanticOverlapCount} sovrapposizioni semantiche di pattern/distretto`
                : ''
            }.`
      );
    } else if (semanticOverlapCount > 0) {
      baseScore -= metconS1RPenalty;
      rationale.push(
        isExecuted
          ? `Sovrapposizione di pattern/distretti con movimenti risolti (S1-R) del METCON precedente: ${semanticOverlapCount}.`
          : `Sovrapposizione di pattern/distretti con movimenti risolti (S1-R) del METCON programmato: ${semanticOverlapCount}.`
      );
    } else if (resolvedMetconCount > 0) {
      rationale.push(
        isExecuted
          ? 'Nessuna sovrapposizione con i movimenti risolti (S1-R) del METCON precedente.'
          : 'Nessuna sovrapposizione con i movimenti risolti (S1-R) del METCON programmato.'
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

      const cardioStationCount = movements.filter(m => m.isCardio).length;
      const addsCyclicCardio = cardioStationCount > 0;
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
        const stationLabel =
          cardioStationCount > 1
            ? `${cardioStationCount} stazioni cardio aggiuntive`
            : 'una stazione cardio aggiuntiva';
        rationale.push(
          isExecuted
            ? `Attività cardio ${stateDescriptor} già rilevata nella seduta: la composizione include ${stationLabel} (nessuna penalizzazione numerica automatica né divieto implicito).`
            : `Attività cardio ${stateDescriptor} nella scheda: la composizione include ${stationLabel} programmata (nessuna penalizzazione numerica automatica né divieto implicito).`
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
 * Guarantees in M.3.2.9.3.1-R / M.3.2.9.3.3 / M.3.2.9.3.4 / M.4.1:
 * - NO premature ranking or arbitrary composite weighting (totalScore is explicitly null).
 * - 5 distinct, transparent dimensions without double-counting profile pattern matching inside motorPattern.
 * - Missing/invalid metadata explicitly warned and not treated as zero/favorable.
 * - Cardio evaluated according to actual profile role, not inflating functional pattern variety.
 * - Executed vs Planned context strictly separated (including completed/started/planned cardio).
 * - Zero arbitrary cardio duration/calorie thresholds and zero undocumented intensity score bonuses.
 * - S1-R strictly respected (S1-U/S2/S3 ignored without semantic guessing; primary+secondary overlaps evaluated).
 * - Deterministic, order-independent.
 * - Zero input mutations, zero random, zero timestamp.
 */
export function scoreComposition(params: ScoreCompositionParams): ScoredCompositionResult {
  const { tuple, profile, context, freezeResult = true } = params;
  const canonicalCardios = getCanonicalCardios(tuple);
  const hasCardio = canonicalCardios.length > 0;
  const canonicalAllMovements = getCanonicalMovements(tuple);
  const canonicalFunctionals = getCanonicalFunctionals(tuple);

  const patternDetail = scoreMotorPattern(canonicalFunctionals);
  const muscleDetail = scoreMuscleDistribution(canonicalFunctionals, profile);
  const stressDetail = scoreJointSpinalStress(canonicalAllMovements, profile);
  const profileDetail = scoreProfileAffinity(hasCardio, canonicalFunctionals, profile);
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

  const distinctVariantIds = Array.from(
    new Set(canonicalAllMovements.map(m => m.variantId))
  );

  const result: ScoredCompositionResult = {
    totalScore: null,
    breakdown,
    candidateVariantIds: freezeResult
      ? Object.freeze(distinctVariantIds)
      : distinctVariantIds,
    hasCardio,
    summaryRationale: freezeResult ? Object.freeze(summaryRationale) : summaryRationale,
  };

  return freezeResult ? Object.freeze(result) : result;
}
