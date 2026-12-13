import { ExerciseVariant } from '../types/workout';
import {
  classifyExerciseSemantics,
  ExerciseSemanticProfile,
  getDefaultStepForUnit
} from './exerciseSemantics';

export interface NumericFieldConstraint {
  min: number;
  max: number;
  allowDecimal: boolean;
  step: number;
}

export interface ExerciseSetInputConstraints {
  semantics: ExerciseSemanticProfile;
  primary: NumericFieldConstraint;
  secondary: NumericFieldConstraint;
}

export const METRIC_LIMITS = {
  WEIGHT_KG_MAX: 500,
  METCON_WEIGHT_KG_MAX: 400,
  DISTANCE_METERS_MAX: 50000,
  CALORIES_MAX: 3000,
  REPS_OR_INTERVALS_MAX: 200,
  ISOMETRIC_SECONDS_MAX: 3600,
  METCON_TIME_CAP_MIN_MAX: 120,
  METCON_ROUNDS_MAX: 50,
  STEP_WEIGHT_MIN: 0.5,
  STEP_WEIGHT_MAX: 500,
  STEP_METERS_MIN: 1,
  STEP_METERS_MAX: 5000,
  STEP_INTEGER_MIN: 1,
  STEP_INTEGER_MAX: 500
} as const;

export function clampNumericValue(
  value: number,
  constraint: Pick<NumericFieldConstraint, 'min' | 'max' | 'allowDecimal'>
): number {
  let next = Number.isFinite(value) ? value : constraint.min;
  if (next < constraint.min) next = constraint.min;
  if (next > constraint.max) next = constraint.max;
  return constraint.allowDecimal
    ? Math.round(next * 100) / 100
    : Math.round(next);
}

export function stepNumericValue(
  currentValue: number,
  delta: number,
  constraint: Pick<NumericFieldConstraint, 'min' | 'max' | 'allowDecimal'>
): number {
  const base = Number.isFinite(currentValue) ? currentValue : constraint.min;
  return clampNumericValue(base + delta, constraint);
}

export function getExerciseSetInputConstraints(params: {
  variant?: Partial<ExerciseVariant> | null;
  isFondamentale?: boolean;
  stepOverride?: number;
  secondaryMin?: number;
}): ExerciseSetInputConstraints {
  const semantics = classifyExerciseSemantics(params.variant);
  const candidateStep = params.variant?.suggestedStepKg;
  const validVariantStep =
    typeof candidateStep === 'number' && Number.isFinite(candidateStep) && candidateStep > 0
      ? candidateStep
      : undefined;
  const validStepOverride =
    typeof params.stepOverride === 'number' &&
    Number.isFinite(params.stepOverride) &&
    params.stepOverride > 0
      ? params.stepOverride
      : undefined;
  const rawStep =
    validStepOverride ??
    validVariantStep ??
    getDefaultStepForUnit(semantics.defaultUnit, Boolean(params.isFondamentale));

  let primary: NumericFieldConstraint;
  if (semantics.defaultUnit === 'metri') {
    primary = {
      min: 0,
      max: METRIC_LIMITS.DISTANCE_METERS_MAX,
      allowDecimal: false,
      step: Math.max(1, Math.round(rawStep))
    };
  } else if (semantics.defaultUnit === 'calorie') {
    primary = {
      min: 0,
      max: METRIC_LIMITS.CALORIES_MAX,
      allowDecimal: false,
      step: Math.max(1, Math.round(rawStep))
    };
  } else {
    primary = {
      min: 0,
      max: METRIC_LIMITS.WEIGHT_KG_MAX,
      allowDecimal: true,
      step: Math.max(0.5, Math.round(rawStep * 100) / 100)
    };
  }

  const isSecondsMetric =
    semantics.isIsometric || semantics.defaultUnit === 'secondi';

  const secondary: NumericFieldConstraint = {
    min: params.secondaryMin ?? 0,
    max: isSecondsMetric
      ? METRIC_LIMITS.ISOMETRIC_SECONDS_MAX
      : METRIC_LIMITS.REPS_OR_INTERVALS_MAX,
    allowDecimal: false,
    step: 1
  };

  return {
    semantics,
    primary,
    secondary
  };
}

export function getVariantStepInputConstraints(
  defaultUnit: ExerciseVariant['defaultUnit'] = 'kg',
  allowZero = false
): NumericFieldConstraint {
  if (defaultUnit === 'metri') {
    return {
      min: allowZero ? 0 : METRIC_LIMITS.STEP_METERS_MIN,
      max: METRIC_LIMITS.STEP_METERS_MAX,
      allowDecimal: false,
      step: 50
    };
  }
  if (defaultUnit === 'calorie' || defaultUnit === 'secondi') {
    return {
      min: allowZero ? 0 : METRIC_LIMITS.STEP_INTEGER_MIN,
      max: METRIC_LIMITS.STEP_INTEGER_MAX,
      allowDecimal: false,
      step: 5
    };
  }
  return {
    min: allowZero ? 0 : METRIC_LIMITS.STEP_WEIGHT_MIN,
    max: METRIC_LIMITS.STEP_WEIGHT_MAX,
    allowDecimal: true,
    step: 2.5
  };
}

export function getInitialTargetInputConstraints(
  defaultUnit: ExerciseVariant['defaultUnit'] = 'kg'
): NumericFieldConstraint {
  if (defaultUnit === 'metri') {
    return {
      min: 0,
      max: METRIC_LIMITS.DISTANCE_METERS_MAX,
      allowDecimal: false,
      step: 50
    };
  }
  if (defaultUnit === 'calorie') {
    return {
      min: 0,
      max: METRIC_LIMITS.CALORIES_MAX,
      allowDecimal: false,
      step: 5
    };
  }
  return {
    min: 0,
    max: METRIC_LIMITS.WEIGHT_KG_MAX,
    allowDecimal: true,
    step: 2.5
  };
}
