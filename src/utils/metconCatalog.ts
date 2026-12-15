import {
  ExerciseVariant,
  JointImpactLevel,
  MetconConfig,
  MetconEligibilityRestriction,
  MetconEligibilityStatus,
  MetconExerciseMetadata,
  MetconPrescriptionRange,
  MetconPrescriptionUnit,
  MovementPattern,
  MuscleGroup,
  StressLoadLevel,
  TechnicalComplexityLevel,
} from '../types/workout';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';

export const MOVEMENT_PATTERNS: readonly MovementPattern[] = [
  'push_horizontal',
  'push_vertical',
  'pull_horizontal',
  'pull_vertical',
  'squat',
  'hinge',
  'lunge',
  'carry',
  'locomotion',
  'cyclic_cardio',
  'core_stability',
  'core_dynamic',
  'ballistic_power',
  'olympic_lift',
  'gymnastics',
  'mobility',
  'isolation',
] as const;

export const JOINT_IMPACT_LEVELS: readonly JointImpactLevel[] = [
  'low',
  'moderate',
  'high',
] as const;

export const STRESS_LOAD_LEVELS: readonly StressLoadLevel[] = [
  'none',
  'low',
  'moderate',
  'high',
] as const;

export const TECHNICAL_COMPLEXITY_LEVELS: readonly TechnicalComplexityLevel[] = [
  'beginner',
  'intermediate',
  'advanced',
] as const;

export const METCON_ELIGIBILITY_STATUSES: readonly MetconEligibilityStatus[] = [
  'eligible',
  'conditional',
  'not_eligible',
] as const;

export const METCON_ELIGIBILITY_RESTRICTIONS: readonly MetconEligibilityRestriction[] = [
  'specific_formats_only',
  'low_fatigue_context',
  'technical_skill_required',
  'heavy_barbell_cycling',
  'machine_or_rack_setup',
  'high_impact_excluded_post_fatigue',
  'isolation_non_metcon',
] as const;

export const METCON_PRESCRIPTION_UNITS: readonly MetconPrescriptionUnit[] = [
  'ripetizioni',
  'calorie',
  'metri',
  'secondi',
] as const;

export const METCON_FORMAT_TYPES: readonly MetconConfig['type'][] = [
  'amrap',
  'for_time',
  'rounds_cap',
  'emom',
  'tabata',
  'free',
] as const;

export const MUSCLE_GROUP_VALUES: readonly MuscleGroup[] = [
  'gambe',
  'petto',
  'dorso',
  'glutei',
  'spalle',
  'braccia',
  'core',
  'catena_posteriore',
  'full',
] as const;

export const VALID_MOVEMENT_PATTERN_SET = new Set<MovementPattern>(MOVEMENT_PATTERNS);
export const VALID_JOINT_IMPACT_SET = new Set<JointImpactLevel>(JOINT_IMPACT_LEVELS);
export const VALID_STRESS_LOAD_SET = new Set<StressLoadLevel>(STRESS_LOAD_LEVELS);
export const VALID_TECHNICAL_COMPLEXITY_SET = new Set<TechnicalComplexityLevel>(
  TECHNICAL_COMPLEXITY_LEVELS
);
export const VALID_METCON_ELIGIBILITY_SET = new Set<MetconEligibilityStatus>(
  METCON_ELIGIBILITY_STATUSES
);
export const VALID_METCON_RESTRICTION_SET = new Set<MetconEligibilityRestriction>(
  METCON_ELIGIBILITY_RESTRICTIONS
);
export const VALID_METCON_PRESCRIPTION_UNIT_SET = new Set<MetconPrescriptionUnit>(
  METCON_PRESCRIPTION_UNITS
);
export const VALID_METCON_FORMAT_SET = new Set<MetconConfig['type']>(METCON_FORMAT_TYPES);
export const VALID_MUSCLE_GROUP_SET = new Set<MuscleGroup>(MUSCLE_GROUP_VALUES);

const CANONICAL_BUILTIN_VARIANTS_MAP = new Map<string, ExerciseVariant>(
  INITIAL_EXERCISE_VARIANTS.map(variant => [variant.id, variant])
);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isValidMovementPattern(value: unknown): value is MovementPattern {
  return typeof value === 'string' && VALID_MOVEMENT_PATTERN_SET.has(value as MovementPattern);
}

export function isValidMuscleGroup(value: unknown): value is MuscleGroup {
  return typeof value === 'string' && VALID_MUSCLE_GROUP_SET.has(value as MuscleGroup);
}

export function isValidMetconPrescriptionRange(
  value: unknown
): value is MetconPrescriptionRange {
  if (!isPlainObject(value)) return false;
  if (
    typeof value.unit !== 'string' ||
    !VALID_METCON_PRESCRIPTION_UNIT_SET.has(value.unit as MetconPrescriptionUnit)
  ) {
    return false;
  }
  if (
    typeof value.min !== 'number' ||
    !Number.isFinite(value.min) ||
    value.min <= 0
  ) {
    return false;
  }
  if (
    typeof value.max !== 'number' ||
    !Number.isFinite(value.max) ||
    value.max < value.min
  ) {
    return false;
  }
  return true;
}

export interface MetconClassificationValidationResult {
  valid: boolean;
  isClassified: boolean;
  errors: string[];
}

export function validateMetconExerciseMetadata(
  value: unknown,
  pathPrefix = 'metconMetadata'
): string[] {
  const errors: string[] = [];
  if (!isPlainObject(value)) {
    errors.push(`${pathPrefix}: atteso oggetto MetconExerciseMetadata`);
    return errors;
  }

  if (
    typeof value.jointImpact !== 'string' ||
    !VALID_JOINT_IMPACT_SET.has(value.jointImpact as JointImpactLevel)
  ) {
    errors.push(`${pathPrefix}.jointImpact: livello impatto non valido`);
  }

  if (
    typeof value.lumbarLoad !== 'string' ||
    !VALID_STRESS_LOAD_SET.has(value.lumbarLoad as StressLoadLevel)
  ) {
    errors.push(`${pathPrefix}.lumbarLoad: livello carico lombare non valido`);
  }

  if (
    typeof value.axialLoad !== 'string' ||
    !VALID_STRESS_LOAD_SET.has(value.axialLoad as StressLoadLevel)
  ) {
    errors.push(`${pathPrefix}.axialLoad: livello carico assiale non valido`);
  }

  if (
    typeof value.technicalComplexity !== 'string' ||
    !VALID_TECHNICAL_COMPLEXITY_SET.has(
      value.technicalComplexity as TechnicalComplexityLevel
    )
  ) {
    errors.push(`${pathPrefix}.technicalComplexity: complessità tecnica non valida`);
  }

  if (
    typeof value.eligibility !== 'string' ||
    !VALID_METCON_ELIGIBILITY_SET.has(value.eligibility as MetconEligibilityStatus)
  ) {
    errors.push(`${pathPrefix}.eligibility: stato eleggibilità non valido`);
  }

  if (value.eligibilityRestrictions !== undefined) {
    if (!Array.isArray(value.eligibilityRestrictions)) {
      errors.push(`${pathPrefix}.eligibilityRestrictions: atteso array`);
    } else {
      const seen = new Set<string>();
      for (let i = 0; i < value.eligibilityRestrictions.length; i++) {
        const item = value.eligibilityRestrictions[i];
        if (
          typeof item !== 'string' ||
          !VALID_METCON_RESTRICTION_SET.has(item as MetconEligibilityRestriction)
        ) {
          errors.push(`${pathPrefix}.eligibilityRestrictions[${i}]: restrizione non valida`);
        } else if (seen.has(item)) {
          errors.push(`${pathPrefix}.eligibilityRestrictions[${i}]: restrizione duplicata`);
        } else {
          seen.add(item);
        }
      }
    }
  }

  if (value.allowedFormats !== undefined) {
    if (!Array.isArray(value.allowedFormats) || value.allowedFormats.length === 0) {
      errors.push(`${pathPrefix}.allowedFormats: atteso array non vuoto`);
    } else {
      if (value.eligibility === 'not_eligible') {
        errors.push(
          `${pathPrefix}.allowedFormats: non coerente con eligibility='not_eligible'`
        );
      }
      const seen = new Set<string>();
      for (let i = 0; i < value.allowedFormats.length; i++) {
        const fmt = value.allowedFormats[i];
        if (
          typeof fmt !== 'string' ||
          !VALID_METCON_FORMAT_SET.has(fmt as MetconConfig['type'])
        ) {
          errors.push(`${pathPrefix}.allowedFormats[${i}]: formato Metcon non valido`);
        } else if (seen.has(fmt)) {
          errors.push(`${pathPrefix}.allowedFormats[${i}]: formato Metcon duplicato`);
        } else {
          seen.add(fmt);
        }
      }
    }
  }

  if (
    value.eligibilityNotes !== undefined &&
    (typeof value.eligibilityNotes !== 'string' || value.eligibilityNotes.trim().length === 0)
  ) {
    errors.push(`${pathPrefix}.eligibilityNotes: attesa stringa non vuota`);
  }

  if (value.prescriptions !== undefined) {
    if (!Array.isArray(value.prescriptions)) {
      errors.push(`${pathPrefix}.prescriptions: atteso array`);
    } else {
      const seenUnits = new Set<string>();
      for (let i = 0; i < value.prescriptions.length; i++) {
        const p = value.prescriptions[i];
        if (!isValidMetconPrescriptionRange(p)) {
          errors.push(`${pathPrefix}.prescriptions[${i}]: range prescrizione non valido`);
        } else if (seenUnits.has(p.unit)) {
          errors.push(`${pathPrefix}.prescriptions[${i}]: unità duplicata (${p.unit})`);
        } else {
          seenUnits.add(p.unit);
        }
      }
    }
  }

  return errors;
}

export function validateVariantMetconClassification(
  variant: Partial<ExerciseVariant> | null | undefined,
  pathPrefix = 'variant'
): MetconClassificationValidationResult {
  const errors: string[] = [];
  if (!variant || !isPlainObject(variant)) {
    return {
      valid: false,
      isClassified: false,
      errors: [`${pathPrefix}: variante mancante o non valida`],
    };
  }

  if (variant.primaryPattern !== undefined && !isValidMovementPattern(variant.primaryPattern)) {
    errors.push(`${pathPrefix}.primaryPattern: pattern motorio non valido`);
  }

  if (variant.secondaryPatterns !== undefined) {
    if (!Array.isArray(variant.secondaryPatterns)) {
      errors.push(`${pathPrefix}.secondaryPatterns: atteso array`);
    } else {
      if (variant.secondaryPatterns.length > 0 && variant.primaryPattern === undefined) {
        errors.push(
          `${pathPrefix}.secondaryPatterns: richiede primaryPattern valorizzato`
        );
      }
      const seen = new Set<MovementPattern>();
      for (let i = 0; i < variant.secondaryPatterns.length; i++) {
        const pattern = variant.secondaryPatterns[i];
        if (!isValidMovementPattern(pattern)) {
          errors.push(`${pathPrefix}.secondaryPatterns[${i}]: pattern non valido`);
        } else if (pattern === variant.primaryPattern) {
          errors.push(
            `${pathPrefix}.secondaryPatterns[${i}]: non può duplicare primaryPattern`
          );
        } else if (seen.has(pattern)) {
          errors.push(`${pathPrefix}.secondaryPatterns[${i}]: pattern duplicato`);
        } else {
          seen.add(pattern);
        }
      }
    }
  }

  if (variant.secondaryMuscles !== undefined) {
    if (!Array.isArray(variant.secondaryMuscles)) {
      errors.push(`${pathPrefix}.secondaryMuscles: atteso array`);
    } else {
      const seen = new Set<MuscleGroup>();
      for (let i = 0; i < variant.secondaryMuscles.length; i++) {
        const mg = variant.secondaryMuscles[i];
        if (!isValidMuscleGroup(mg)) {
          errors.push(`${pathPrefix}.secondaryMuscles[${i}]: gruppo muscolare non valido`);
        } else if (variant.muscleGroup && mg === variant.muscleGroup) {
          errors.push(
            `${pathPrefix}.secondaryMuscles[${i}]: non può duplicare muscleGroup primario`
          );
        } else if (seen.has(mg)) {
          errors.push(
            `${pathPrefix}.secondaryMuscles[${i}]: gruppo muscolare duplicato`
          );
        } else {
          seen.add(mg);
        }
      }
    }
  }

  if (variant.metconMetadata !== undefined) {
    errors.push(
      ...validateMetconExerciseMetadata(
        variant.metconMetadata,
        `${pathPrefix}.metconMetadata`
      )
    );
  }

  const isClassified =
    errors.length === 0 &&
    variant.primaryPattern !== undefined &&
    variant.metconMetadata !== undefined;

  return {
    valid: errors.length === 0,
    isClassified,
    errors,
  };
}

export type MetconMetadataResolutionSource =
  | 'explicit'
  | 'builtin_canonical'
  | 'incomplete'
  | 'invalid';

export interface NormalizedVariantMetconProfile {
  variantId: string | null;
  source: MetconMetadataResolutionSource;
  primaryPattern: MovementPattern | null;
  secondaryPatterns: MovementPattern[];
  primaryMuscleGroup: MuscleGroup | null;
  secondaryMuscles: MuscleGroup[];
  allMusclesInvolved: MuscleGroup[];
  metadata: MetconExerciseMetadata | null;
  isComplete: boolean;
  isAutoEligible: boolean;
  eligibility: MetconEligibilityStatus | 'unknown';
  errors: string[];
}

function hasAnyExplicitM1Field(variant: Partial<ExerciseVariant>): boolean {
  return (
    variant.primaryPattern !== undefined ||
    variant.secondaryPatterns !== undefined ||
    variant.secondaryMuscles !== undefined ||
    variant.metconMetadata !== undefined
  );
}

function buildMuscleList(
  primary: MuscleGroup | null,
  secondary: MuscleGroup[]
): MuscleGroup[] {
  const result: MuscleGroup[] = [];
  if (primary) result.push(primary);
  for (const mg of secondary) {
    if (!result.includes(mg)) result.push(mg);
  }
  return result;
}

/**
 * Normalizza in modo deterministico e privo di inferenze arbitrarie i metadati
 * biomeccanici e METCON di una variante.
 *
 * - Per varianti built-in prive di campi M.1 (es. snapshot localStorage pre-M.1),
 *   risolve i metadati canonici da INITIAL_EXERCISE_VARIANTS.
 * - Per varianti custom prive di metadati espliciti: NON deduce e NON forza
 *   default silenziosi; restituisce `source: 'incomplete'`, `isComplete: false`,
 *   `isAutoEligible: false`.
 */
export function normalizeVariantMetconMetadata(
  variant: Partial<ExerciseVariant> | null | undefined
): NormalizedVariantMetconProfile {
  if (!variant || !isPlainObject(variant)) {
    return {
      variantId: null,
      source: 'invalid',
      primaryPattern: null,
      secondaryPatterns: [],
      primaryMuscleGroup: null,
      secondaryMuscles: [],
      allMusclesInvolved: [],
      metadata: null,
      isComplete: false,
      isAutoEligible: false,
      eligibility: 'unknown',
      errors: ['Variante assente o non valida'],
    };
  }

  const variantId =
    typeof variant.id === 'string' && variant.id.trim().length > 0
      ? variant.id.trim()
      : null;

  const primaryMuscleGroup = isValidMuscleGroup(variant.muscleGroup)
    ? variant.muscleGroup
    : null;

  const explicitFieldsPresent = hasAnyExplicitM1Field(variant);
  const canonical =
    !explicitFieldsPresent && variantId
      ? CANONICAL_BUILTIN_VARIANTS_MAP.get(variantId)
      : undefined;

  const effectiveCandidate: Partial<ExerciseVariant> = canonical
    ? {
        ...variant,
        primaryPattern: canonical.primaryPattern,
        secondaryPatterns: canonical.secondaryPatterns,
        secondaryMuscles: canonical.secondaryMuscles,
        metconMetadata: canonical.metconMetadata,
      }
    : variant;

  const validation = validateVariantMetconClassification(effectiveCandidate);
  if (!validation.valid) {
    return {
      variantId,
      source: 'invalid',
      primaryPattern: null,
      secondaryPatterns: [],
      primaryMuscleGroup,
      secondaryMuscles: [],
      allMusclesInvolved: primaryMuscleGroup ? [primaryMuscleGroup] : [],
      metadata: null,
      isComplete: false,
      isAutoEligible: false,
      eligibility: 'unknown',
      errors: validation.errors,
    };
  }

  const secondaryPatterns = Array.isArray(effectiveCandidate.secondaryPatterns)
    ? [...effectiveCandidate.secondaryPatterns]
    : [];
  const secondaryMuscles = Array.isArray(effectiveCandidate.secondaryMuscles)
    ? [...effectiveCandidate.secondaryMuscles]
    : [];

  if (!validation.isClassified) {
    return {
      variantId,
      source: 'incomplete',
      primaryPattern: effectiveCandidate.primaryPattern ?? null,
      secondaryPatterns,
      primaryMuscleGroup,
      secondaryMuscles,
      allMusclesInvolved: buildMuscleList(primaryMuscleGroup, secondaryMuscles),
      metadata: null,
      isComplete: false,
      isAutoEligible: false,
      eligibility: 'unknown',
      errors: [],
    };
  }

  const metadata = effectiveCandidate.metconMetadata!;
  const isArchived = variant.isArchived === true;
  const isStandardEligible = !isArchived && metadata.eligibility === 'eligible';

  return {
    variantId,
    source: canonical ? 'builtin_canonical' : 'explicit',
    primaryPattern: effectiveCandidate.primaryPattern!,
    secondaryPatterns,
    primaryMuscleGroup,
    secondaryMuscles,
    allMusclesInvolved: buildMuscleList(primaryMuscleGroup, secondaryMuscles),
    metadata,
    isComplete: true,
    isAutoEligible: isStandardEligible,
    eligibility: metadata.eligibility,
    errors: [],
  };
}

export function isVariantMetconClassified(
  variant: Partial<ExerciseVariant> | null | undefined
): boolean {
  return normalizeVariantMetconMetadata(variant).isComplete;
}

export interface MetconAutoEligibilityOptions {
  format?: MetconConfig['type'];
  allowConditional?: boolean;
}

/**
 * Verifica esplicita di eleggibilità automatica per futuri generatori METCON.
 * Richiede classificazione completa valida, variante non archiviata ed
 * eleggibilità esplicita (di default esclude 'conditional' senza consenso opt-in).
 */
export function isVariantMetconAutoEligible(
  variant: Partial<ExerciseVariant> | null | undefined,
  options: MetconAutoEligibilityOptions = {}
): boolean {
  if (!variant || variant.isArchived === true) return false;
  const normalized = normalizeVariantMetconMetadata(variant);
  if (!normalized.isComplete || !normalized.metadata) return false;

  const { eligibility, allowedFormats } = normalized.metadata;
  if (eligibility === 'not_eligible') return false;
  if (eligibility === 'conditional' && options.allowConditional !== true) {
    return false;
  }

  if (options.format && allowedFormats && allowedFormats.length > 0) {
    return allowedFormats.includes(options.format);
  }

  return true;
}

export function getVariantMovementPatterns(
  variant: Partial<ExerciseVariant> | null | undefined
): {
  primary: MovementPattern | null;
  secondary: MovementPattern[];
  all: MovementPattern[];
} {
  const normalized = normalizeVariantMetconMetadata(variant);
  const all: MovementPattern[] = [];
  if (normalized.primaryPattern) {
    all.push(normalized.primaryPattern);
  }
  for (const p of normalized.secondaryPatterns) {
    if (!all.includes(p)) all.push(p);
  }
  return {
    primary: normalized.primaryPattern,
    secondary: normalized.secondaryPatterns,
    all,
  };
}

export function getVariantInvolvedMuscleGroups(
  variant: Partial<ExerciseVariant> | null | undefined
): {
  primary: MuscleGroup | null;
  secondary: MuscleGroup[];
  all: MuscleGroup[];
} {
  const normalized = normalizeVariantMetconMetadata(variant);
  return {
    primary: normalized.primaryMuscleGroup,
    secondary: normalized.secondaryMuscles,
    all: normalized.allMusclesInvolved,
  };
}

export function getVariantPrescriptionForUnit(
  variant: Partial<ExerciseVariant> | null | undefined,
  unit?: MetconPrescriptionUnit
): MetconPrescriptionRange | null {
  const normalized = normalizeVariantMetconMetadata(variant);
  const list = normalized.metadata?.prescriptions;
  if (!list || list.length === 0) return null;
  if (unit) {
    return list.find(p => p.unit === unit) ?? null;
  }
  if (
    variant?.defaultUnit &&
    VALID_METCON_PRESCRIPTION_UNIT_SET.has(variant.defaultUnit as MetconPrescriptionUnit)
  ) {
    return list.find(p => p.unit === variant.defaultUnit) ?? list[0];
  }
  return list[0];
}
