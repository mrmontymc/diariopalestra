import type {
  ExerciseCategory,
  EquipmentType,
  MovementPattern,
  MuscleGroup,
  JointImpactLevel,
  StressLoadLevel,
  TechnicalComplexityLevel,
  MetconEligibilityStatus,
  ExerciseVariant,
  MetconMovementSemanticSnapshot,
  ResolvedMetconMovementSemanticSnapshot,
  UnresolvedMetconMovementSemanticSnapshot
} from '../types/workout';
import { normalizeVariantMetconMetadata } from './metconCatalog';
import { getVariantMuscleInvolvement } from './muscleGroups';
import { isCandidateBodyweight } from './metconCandidateAdapter';

const VALID_CATEGORIES = new Set<ExerciseCategory>([
  'fondamentale',
  'metabolico',
  'braccia',
  'cardio',
  'accessorio',
  'funzionale',
  'core'
]);

const VALID_JOINT_IMPACT = new Set<JointImpactLevel>(['low', 'moderate', 'high']);
const VALID_STRESS_LOAD = new Set<StressLoadLevel>(['none', 'low', 'moderate', 'high']);
const VALID_TECHNICAL_COMPLEXITY = new Set<TechnicalComplexityLevel>(['beginner', 'intermediate', 'advanced']);
const VALID_ELIGIBILITY = new Set<MetconEligibilityStatus>(['eligible', 'conditional', 'not_eligible']);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function failValidation(path: string, reason: string): string {
  return `Dati non validi in "${path}": ${reason}.`;
}

export function buildUnresolvedMetconMovementSnapshot(): UnresolvedMetconMovementSemanticSnapshot {
  return {
    formulaVersion: 1,
    variantResolved: false
  };
}

export function buildMetconMovementSemanticSnapshot(params: {
  variantId?: string;
  name: string;
  variants: readonly ExerciseVariant[];
}): MetconMovementSemanticSnapshot {
  const { variantId, name, variants } = params;
  const cleanId = variantId ? variantId.trim() : '';
  const cleanName = name.trim().toLowerCase();

  const variant = variants.find(
    v => (cleanId && v.id === cleanId) || v.name.toLowerCase().trim() === cleanName
  );
  if (!variant) {
    return buildUnresolvedMetconMovementSnapshot();
  }

  const normalized = normalizeVariantMetconMetadata(variant);
  const muscleInvolvement = getVariantMuscleInvolvement(variant);
  const isBw = isCandidateBodyweight(variant);
  const isCardio = variant.category === 'cardio' || normalized.primaryPattern === 'cyclic_cardio';

  const snapshot: ResolvedMetconMovementSemanticSnapshot = {
    formulaVersion: 1,
    variantResolved: true,
    resolvedVariantId: variant.id,
    category: variant.category,
    equipment: variant.equipment,
    primaryPattern: normalized.primaryPattern || undefined,
    secondaryPatterns: normalized.secondaryPatterns,
    primaryMuscleGroup: muscleInvolvement.primary || variant.muscleGroup,
    secondaryMuscles: muscleInvolvement.secondary,
    jointImpact: normalized.metadata?.jointImpact,
    lumbarLoad: normalized.metadata?.lumbarLoad,
    axialLoad: normalized.metadata?.axialLoad,
    technicalComplexity: normalized.metadata?.technicalComplexity,
    eligibility: normalized.metadata?.eligibility,
    isBodyweight: isBw,
    isCardio
  };

  return snapshot;
}

export function validateMetconMovementSemanticSnapshot(
  value: unknown,
  path: string
): string | null {
  if (!isPlainObject(value)) {
    return failValidation(path, 'atteso oggetto MetconMovementSemanticSnapshot');
  }
  if (value.formulaVersion !== 1) {
    return failValidation(`${path}.formulaVersion`, 'formulaVersion non supportata (atteso 1)');
  }
  if (typeof value.variantResolved !== 'boolean') {
    return failValidation(`${path}.variantResolved`, 'atteso booleano');
  }

  if (value.variantResolved === false) {
    const forbiddenKeys = [
      'resolvedVariantId',
      'category',
      'equipment',
      'primaryPattern',
      'secondaryPatterns',
      'primaryMuscleGroup',
      'secondaryMuscles',
      'jointImpact',
      'lumbarLoad',
      'axialLoad',
      'technicalComplexity',
      'eligibility',
      'isBodyweight',
      'isCardio'
    ] as const;
    for (const key of forbiddenKeys) {
      if (value[key] !== undefined) {
        return failValidation(`${path}.${key}`, 'metadato non ammesso quando variantResolved è false');
      }
    }
    return null;
  }

  if (value.resolvedVariantId !== undefined && !isNonEmptyString(value.resolvedVariantId)) {
    return failValidation(`${path}.resolvedVariantId`, 'resolvedVariantId non valido');
  }
  if (value.category !== undefined && !VALID_CATEGORIES.has(value.category as ExerciseCategory)) {
    return failValidation(`${path}.category`, 'categoria non valida');
  }
  if (value.equipment !== undefined && !isNonEmptyString(value.equipment)) {
    return failValidation(`${path}.equipment`, 'equipment non valido');
  }
  if (value.primaryPattern !== undefined && !isNonEmptyString(value.primaryPattern)) {
    return failValidation(`${path}.primaryPattern`, 'primaryPattern non valido');
  }
  if (value.secondaryPatterns !== undefined) {
    if (!Array.isArray(value.secondaryPatterns) || !value.secondaryPatterns.every(p => isNonEmptyString(p))) {
      return failValidation(`${path}.secondaryPatterns`, 'atteso array di stringhe');
    }
  }
  if (value.primaryMuscleGroup !== undefined && !isNonEmptyString(value.primaryMuscleGroup)) {
    return failValidation(`${path}.primaryMuscleGroup`, 'primaryMuscleGroup non valido');
  }
  if (value.secondaryMuscles !== undefined) {
    if (!Array.isArray(value.secondaryMuscles) || !value.secondaryMuscles.every(m => isNonEmptyString(m))) {
      return failValidation(`${path}.secondaryMuscles`, 'atteso array di stringhe');
    }
  }
  if (value.jointImpact !== undefined && !VALID_JOINT_IMPACT.has(value.jointImpact as JointImpactLevel)) {
    return failValidation(`${path}.jointImpact`, 'jointImpact non valido');
  }
  if (value.lumbarLoad !== undefined && !VALID_STRESS_LOAD.has(value.lumbarLoad as StressLoadLevel)) {
    return failValidation(`${path}.lumbarLoad`, 'lumbarLoad non valido');
  }
  if (value.axialLoad !== undefined && !VALID_STRESS_LOAD.has(value.axialLoad as StressLoadLevel)) {
    return failValidation(`${path}.axialLoad`, 'axialLoad non valido');
  }
  if (
    value.technicalComplexity !== undefined &&
    !VALID_TECHNICAL_COMPLEXITY.has(value.technicalComplexity as TechnicalComplexityLevel)
  ) {
    return failValidation(`${path}.technicalComplexity`, 'technicalComplexity non valido');
  }
  if (value.eligibility !== undefined && !VALID_ELIGIBILITY.has(value.eligibility as MetconEligibilityStatus)) {
    return failValidation(`${path}.eligibility`, 'eligibility non valido');
  }
  if (value.isBodyweight !== undefined && typeof value.isBodyweight !== 'boolean') {
    return failValidation(`${path}.isBodyweight`, 'atteso booleano');
  }
  if (value.isCardio !== undefined && typeof value.isCardio !== 'boolean') {
    return failValidation(`${path}.isCardio`, 'atteso booleano');
  }

  return null;
}
