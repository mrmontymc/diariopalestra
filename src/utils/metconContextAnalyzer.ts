import type {
  ActiveCardioBlockState,
  CardioResultLog,
  EquipmentType,
  ExerciseLogItem,
  ExerciseVariant,
  MetconEnvironmentRequirement,
  MetconEquipmentToken,
  MetconInventoryAvailabilityState,
  MetconInventoryPresetId,
  MetconResultLog,
  MovementPattern,
  MuscleGroup,
  WorkoutRoutine,
  WorkoutSessionLog,
} from '../types/workout';
import type {
  AnalyzedCardioActivity,
  AnalyzedContextExercise,
  AnalyzedExerciseUnit,
  AnalyzedMetconActivity,
  AnalyzedMetconMovement,
  HomogeneousVolumeBucket,
  MetconActivitySemanticStatus,
  MetconAnalysisCompleteness,
  MetconContextAnalysis,
  MetconContextInput,
  MetconContextWarning,
  MetconObservableContext,
  MetconSemanticClassificationSummary,
  MovementPatternContextSummary,
  MuscleGroupContextSummary,
  SessionHeartRateSummary,
  VariantClassificationState,
} from '../types/metconContext';
import {
  MOVEMENT_PATTERNS,
  isValidMetconEnvironmentRequirement,
  isValidMetconEquipmentToken,
  isVariantMetconAutoEligible,
  normalizeVariantMetconMetadata,
} from './metconCatalog';
import { normalizeMetconUserInventory } from './metconInventory';
import { classifyMetconMovementSemanticSnapshot } from './metconSemanticSnapshot';
import {
  ORDERED_MUSCLE_GROUPS,
  getVariantMuscleInvolvement,
} from './muscleGroups';

const VALID_EQUIPMENT_SET = new Set<EquipmentType>([
  'bilanciere',
  'manubri',
  'kettlebell',
  'sbarra',
  'corpo libero',
  'vogatore',
  'air_bike',
  'skierg',
  'tapis_roulant',
  'cavi',
  'panca',
  'med_ball',
  'box_plyo',
]);

const PATTERN_LABELS_IT: Record<MovementPattern, string> = {
  push_horizontal: 'spinta orizzontale',
  push_vertical: 'spinta verticale',
  pull_horizontal: 'tirata orizzontale',
  pull_vertical: 'tirata verticale',
  squat: 'accosciata (squat)',
  hinge: 'cerniera d’anca (hinge)',
  lunge: 'affondo',
  carry: 'trasporto (carry)',
  locomotion: 'locomozione',
  cyclic_cardio: 'cardio ciclico',
  core_stability: 'stabilità del core',
  core_dynamic: 'core dinamico',
  ballistic_power: 'potenza balistica',
  olympic_lift: 'alzata olimpica',
  gymnastics: 'ginnica',
  mobility: 'mobilità',
  isolation: 'isolamento',
};

const CARDIO_EQUIPMENT_LABELS_IT: Record<string, string> = {
  vogatore: 'vogatore',
  air_bike: 'air bike',
  skierg: 'skierg',
  tapis_roulant: 'tapis roulant',
  corsa: 'corsa',
  cyclette: 'cyclette',
  corda: 'salto con la corda',
  ellittica: 'ellittica',
  cardio_libero: 'cardio libero',
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonNegativeFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isPositiveFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function addNullableNumber(current: number | null, delta: number | null): number | null {
  if (delta === null) return current;
  return (current ?? 0) + delta;
}

function maxNullableNumber(current: number | null, candidate: number | null): number | null {
  if (candidate === null) return current;
  if (current === null) return candidate;
  return Math.max(current, candidate);
}

function createEmptyVolumeBucket(): HomogeneousVolumeBucket {
  return {
    setsCompleted: 0,
    setsPlanned: 0,
    repsExecuted: null,
    repsPlanned: null,
    loadKgTonnage: null,
    loadKgPerSideTonnage: null,
    secondsExecuted: null,
    secondsPlanned: null,
    metersExecuted: null,
    caloriesExecuted: null,
  };
}

function accumulateExerciseIntoBucket(
  bucket: HomogeneousVolumeBucket,
  exercise: AnalyzedContextExercise
): void {
  if (exercise.status === 'executed') {
    bucket.setsCompleted += exercise.setsCompleted ?? 0;
    if (exercise.unit === 'secondi') {
      bucket.secondsExecuted = addNullableNumber(bucket.secondsExecuted, exercise.totalSeconds);
    } else if (exercise.unit === 'metri') {
      bucket.metersExecuted = addNullableNumber(bucket.metersExecuted, exercise.totalMeters);
    } else if (exercise.unit === 'calorie') {
      bucket.caloriesExecuted = addNullableNumber(bucket.caloriesExecuted, exercise.totalCalories);
    } else {
      bucket.repsExecuted = addNullableNumber(bucket.repsExecuted, exercise.totalReps);
    }
    if (exercise.unit === 'kg') {
      bucket.loadKgTonnage = addNullableNumber(bucket.loadKgTonnage, exercise.tonnage);
    } else if (exercise.unit === 'kg_lato') {
      bucket.loadKgPerSideTonnage = addNullableNumber(
        bucket.loadKgPerSideTonnage,
        exercise.tonnage
      );
    }
  } else {
    bucket.setsPlanned += exercise.setsPlanned ?? 0;
    if (exercise.unit === 'secondi') {
      bucket.secondsPlanned = addNullableNumber(bucket.secondsPlanned, exercise.totalSeconds);
    } else if (exercise.unit !== 'metri' && exercise.unit !== 'calorie') {
      bucket.repsPlanned = addNullableNumber(bucket.repsPlanned, exercise.totalReps);
    }
  }
}

interface ResolvedVariantInfo {
  variantId: string | null;
  classificationState: VariantClassificationState;
  isArchivedVariant: boolean;
  isAutoEligibleForMetcon: boolean;
  primaryPattern: MovementPattern | null;
  secondaryPatterns: MovementPattern[];
  primaryMuscleGroup: MuscleGroup | null;
  secondaryMuscles: MuscleGroup[];
  metconMetadata: AnalyzedContextExercise['metconMetadata'];
  equipment: EquipmentType | null;
  unit: AnalyzedExerciseUnit;
}

function resolveVariantInfo(
  rawVariantId: string | undefined | null,
  variantsById: Map<string, ExerciseVariant>,
  fallbackSnapshot?: ExerciseLogItem['semanticSnapshot']
): ResolvedVariantInfo {
  const cleanId =
    typeof rawVariantId === 'string' && rawVariantId.trim().length > 0
      ? rawVariantId.trim()
      : null;

  const variant = cleanId ? variantsById.get(cleanId) : undefined;
  if (!variant) {
    const snapResolved =
      fallbackSnapshot && fallbackSnapshot.variantResolved ? fallbackSnapshot : null;
    const snapEquipment =
      snapResolved?.equipment && VALID_EQUIPMENT_SET.has(snapResolved.equipment)
        ? snapResolved.equipment
        : null;
    return {
      variantId: cleanId,
      classificationState: 'missing_variant',
      isArchivedVariant: false,
      isAutoEligibleForMetcon: false,
      primaryPattern: null,
      secondaryPatterns: [],
      primaryMuscleGroup: null,
      secondaryMuscles: [],
      metconMetadata: null,
      equipment: snapEquipment,
      unit: snapResolved?.defaultUnit ?? 'unknown',
    };
  }

  const normalized = normalizeVariantMetconMetadata(variant);
  const equipment = VALID_EQUIPMENT_SET.has(variant.equipment) ? variant.equipment : null;
  const unit: AnalyzedExerciseUnit = variant.defaultUnit || 'unknown';
  const isArchivedVariant = variant.isArchived === true;
  const isAutoEligibleForMetcon = isVariantMetconAutoEligible(variant);

  if (normalized.source === 'invalid') {
    return {
      variantId: cleanId,
      classificationState: 'invalid_classification',
      isArchivedVariant,
      isAutoEligibleForMetcon: false,
      primaryPattern: null,
      secondaryPatterns: [],
      primaryMuscleGroup: null,
      secondaryMuscles: [],
      metconMetadata: null,
      equipment,
      unit,
    };
  }

  const muscleInvolvement = getVariantMuscleInvolvement(variant);

  if (normalized.source === 'incomplete') {
    return {
      variantId: cleanId,
      classificationState: 'unclassified_custom',
      isArchivedVariant,
      isAutoEligibleForMetcon: false,
      primaryPattern: null,
      secondaryPatterns: [],
      primaryMuscleGroup: muscleInvolvement.primary,
      secondaryMuscles: [],
      metconMetadata: null,
      equipment,
      unit,
    };
  }

  return {
    variantId: cleanId,
    classificationState: 'classified',
    isArchivedVariant,
    isAutoEligibleForMetcon,
    primaryPattern: normalized.primaryPattern,
    secondaryPatterns: normalized.secondaryPatterns,
    primaryMuscleGroup: muscleInvolvement.primary,
    secondaryMuscles: muscleInvolvement.secondary,
    metconMetadata: normalized.metadata,
    equipment,
    unit,
  };
}

function buildExecutedExercises(
  session: WorkoutSessionLog,
  variantsById: Map<string, ExerciseVariant>
): AnalyzedContextExercise[] {
  const result: AnalyzedContextExercise[] = [];

  for (const item of session.exerciseLogs) {
    if (!item || !Array.isArray(item.sets)) continue;
    const completedSets = item.sets.filter(s => s && s.completed === true);
    if (completedSets.length === 0) continue;

    const info = resolveVariantInfo(item.variantId, variantsById, item.semanticSnapshot);
    const setsCompleted = completedSets.length;

    let totalReps: number | null = null;
    let totalSeconds: number | null = null;
    let totalMeters: number | null = null;
    let totalCalories: number | null = null;
    let maxLoad: number | null = null;
    let tonnage: number | null = null;
    let hasMissingQuantitativeData = false;

    for (const set of completedSets) {
      if (info.unit === 'secondi') {
        if (isNonNegativeFinite(set.actualReps)) {
          totalSeconds = addNullableNumber(totalSeconds, set.actualReps);
        } else {
          hasMissingQuantitativeData = true;
        }
      } else if (info.unit === 'metri') {
        if (isNonNegativeFinite(set.actualWeight)) {
          totalMeters = addNullableNumber(totalMeters, set.actualWeight);
        } else {
          hasMissingQuantitativeData = true;
        }
      } else if (info.unit === 'calorie') {
        if (isNonNegativeFinite(set.actualWeight)) {
          totalCalories = addNullableNumber(totalCalories, set.actualWeight);
        } else {
          hasMissingQuantitativeData = true;
        }
      } else if (info.unit === 'kg' || info.unit === 'kg_lato') {
        const repsVal = set.actualReps;
        const weightVal = set.actualWeight;
        const hasReps = isNonNegativeFinite(repsVal);
        const hasWeight = isNonNegativeFinite(weightVal);
        if (hasReps) {
          totalReps = addNullableNumber(totalReps, repsVal);
        } else {
          hasMissingQuantitativeData = true;
        }
        if (hasWeight) {
          maxLoad = maxNullableNumber(maxLoad, weightVal);
        } else {
          hasMissingQuantitativeData = true;
        }
        if (hasReps && hasWeight) {
          tonnage = addNullableNumber(tonnage, weightVal * repsVal);
        }
      } else if (info.unit === 'ripetizioni') {
        if (isNonNegativeFinite(set.actualReps)) {
          totalReps = addNullableNumber(totalReps, set.actualReps);
        } else {
          hasMissingQuantitativeData = true;
        }
        if (isPositiveFinite(set.actualWeight)) {
          maxLoad = maxNullableNumber(maxLoad, set.actualWeight);
        }
      } else {
        // unit === 'unknown'
        hasMissingQuantitativeData = true;
        if (isNonNegativeFinite(set.actualReps)) {
          totalReps = addNullableNumber(totalReps, set.actualReps);
        }
      }
    }

    result.push({
      status: 'executed',
      variantId: info.variantId,
      name:
        typeof item.variantName === 'string' && item.variantName.trim().length > 0
          ? item.variantName.trim()
          : info.variantId || 'Esercizio senza nome',
      classificationState: info.classificationState,
      isArchivedVariant: info.isArchivedVariant,
      isAutoEligibleForMetcon: info.isAutoEligibleForMetcon,
      primaryPattern: info.primaryPattern,
      secondaryPatterns: info.secondaryPatterns,
      primaryMuscleGroup: info.primaryMuscleGroup,
      secondaryMuscles: info.secondaryMuscles,
      metconMetadata: info.metconMetadata,
      equipment: info.equipment,
      unit: info.unit,
      setsCompleted,
      setsPlanned: null,
      totalReps,
      totalSeconds,
      totalMeters,
      totalCalories,
      maxLoad,
      tonnage,
      hasMissingQuantitativeData,
    });
  }

  return result;
}

function buildPlannedExercises(
  routine: WorkoutRoutine,
  variantsById: Map<string, ExerciseVariant>
): AnalyzedContextExercise[] {
  const result: AnalyzedContextExercise[] = [];

  const pushPlannedBlock = (params: {
    variantId: string;
    label: string;
    targetSets: number;
    targetRepsNum: number;
  }) => {
    const info = resolveVariantInfo(params.variantId, variantsById);
    const setsPlanned = isPositiveFinite(params.targetSets)
      ? Math.floor(params.targetSets)
      : 0;
    const repsPerSet = isPositiveFinite(params.targetRepsNum) ? params.targetRepsNum : null;

    let totalReps: number | null = null;
    let totalSeconds: number | null = null;
    let hasMissingQuantitativeData = setsPlanned <= 0;

    if (info.unit === 'secondi') {
      if (setsPlanned > 0 && repsPerSet !== null) {
        totalSeconds = setsPlanned * repsPerSet;
      } else {
        hasMissingQuantitativeData = true;
      }
    } else if (info.unit === 'metri' || info.unit === 'calorie') {
      // Le schede non memorizzano target metrici in metri/calorie nei blocchi SuperSet/Standalone:
      // non costituisce dato mancante imputabile alla scheda (limite strutturale del modello).
      // totalMeters e totalCalories restano null (non rappresentabili).
      // Se setsPlanned <= 0, hasMissingQuantitativeData è già true per assenza di serie valide.
    } else if (setsPlanned > 0 && repsPerSet !== null) {
      totalReps = setsPlanned * repsPerSet;
    } else {
      hasMissingQuantitativeData = true;
    }

    result.push({
      status: 'planned',
      variantId: info.variantId,
      name:
        typeof params.label === 'string' && params.label.trim().length > 0
          ? params.label.trim()
          : info.variantId || 'Esercizio pianificato',
      classificationState: info.classificationState,
      isArchivedVariant: info.isArchivedVariant,
      isAutoEligibleForMetcon: info.isAutoEligibleForMetcon,
      primaryPattern: info.primaryPattern,
      secondaryPatterns: info.secondaryPatterns,
      primaryMuscleGroup: info.primaryMuscleGroup,
      secondaryMuscles: info.secondaryMuscles,
      metconMetadata: info.metconMetadata,
      equipment: info.equipment,
      unit: info.unit,
      setsCompleted: null,
      setsPlanned,
      totalReps,
      totalSeconds,
      totalMeters: null,
      totalCalories: null,
      maxLoad: null,
      tonnage: null,
      hasMissingQuantitativeData,
    });
  };

  for (const pair of routine.superSets) {
    if (!pair) continue;
    const hasValidRounds = isPositiveFinite(pair.targetRounds);
    const resolvedRounds = hasValidRounds ? pair.targetRounds : null;

    if (pair.primary) {
      const primarySets =
        resolvedRounds ??
        (isPositiveFinite(pair.primary.targetSets) ? pair.primary.targetSets : 0);
      pushPlannedBlock({
        variantId: pair.primary.variantId,
        label: pair.primary.label,
        targetSets: primarySets,
        targetRepsNum: pair.primary.targetRepsNum,
      });
    }
    if (pair.secondary) {
      const secondarySets =
        resolvedRounds ??
        (isPositiveFinite(pair.secondary.targetSets) ? pair.secondary.targetSets : 0);
      pushPlannedBlock({
        variantId: pair.secondary.variantId,
        label: pair.secondary.label,
        targetSets: secondarySets,
        targetRepsNum: pair.secondary.targetRepsNum,
      });
    }
  }

  for (const block of routine.standaloneExercises ?? []) {
    if (!block) continue;
    pushPlannedBlock({
      variantId: block.variantId,
      label: block.label,
      targetSets: block.targetSets,
      targetRepsNum: block.targetRepsNum,
    });
  }

  return result;
}

function aggregateMovementPatterns(
  exercises: AnalyzedContextExercise[]
): { items: MovementPatternContextSummary[]; unclassifiedExerciseCount: number } {
  const map = new Map<MovementPattern, MovementPatternContextSummary>();
  let unclassifiedExerciseCount = 0;

  const ensureEntry = (pattern: MovementPattern): MovementPatternContextSummary => {
    let entry = map.get(pattern);
    if (!entry) {
      entry = {
        pattern,
        exerciseCount: 0,
        primaryExerciseCount: 0,
        secondaryExerciseCount: 0,
        completedSets: 0,
        plannedSets: 0,
        primaryCompletedSets: 0,
        secondaryCompletedSets: 0,
        primaryPlannedSets: 0,
        secondaryPlannedSets: 0,
      };
      map.set(pattern, entry);
    }
    return entry;
  };

  for (const ex of exercises) {
    if (!ex.primaryPattern) {
      unclassifiedExerciseCount += 1;
      continue;
    }

    const completed = ex.status === 'executed' ? ex.setsCompleted ?? 0 : 0;
    const planned = ex.status === 'planned' ? ex.setsPlanned ?? 0 : 0;
    const seenInExercise = new Set<MovementPattern>();

    const primaryEntry = ensureEntry(ex.primaryPattern);
    seenInExercise.add(ex.primaryPattern);
    primaryEntry.exerciseCount += 1;
    primaryEntry.primaryExerciseCount += 1;
    primaryEntry.completedSets += completed;
    primaryEntry.plannedSets += planned;
    primaryEntry.primaryCompletedSets += completed;
    primaryEntry.primaryPlannedSets += planned;

    for (const sec of ex.secondaryPatterns) {
      if (seenInExercise.has(sec)) continue;
      seenInExercise.add(sec);
      const secEntry = ensureEntry(sec);
      secEntry.exerciseCount += 1;
      secEntry.secondaryExerciseCount += 1;
      secEntry.completedSets += completed;
      secEntry.plannedSets += planned;
      secEntry.secondaryCompletedSets += completed;
      secEntry.secondaryPlannedSets += planned;
    }
  }

  const items: MovementPatternContextSummary[] = [];
  for (const pattern of MOVEMENT_PATTERNS) {
    const entry = map.get(pattern);
    if (entry) items.push(entry);
  }

  return { items, unclassifiedExerciseCount };
}

function aggregateMuscleGroups(
  exercises: AnalyzedContextExercise[]
): { items: MuscleGroupContextSummary[]; unknownMuscleExerciseCount: number } {
  const map = new Map<MuscleGroup, MuscleGroupContextSummary>();
  let unknownMuscleExerciseCount = 0;

  const ensureEntry = (muscleGroup: MuscleGroup): MuscleGroupContextSummary => {
    let entry = map.get(muscleGroup);
    if (!entry) {
      entry = {
        muscleGroup,
        exerciseCount: 0,
        primaryExerciseCount: 0,
        secondaryExerciseCount: 0,
        primaryCompletedSets: 0,
        secondaryCompletedSets: 0,
        primaryPlannedSets: 0,
        secondaryPlannedSets: 0,
        primaryVolume: createEmptyVolumeBucket(),
        secondaryVolume: createEmptyVolumeBucket(),
      };
      map.set(muscleGroup, entry);
    }
    return entry;
  };

  for (const ex of exercises) {
    if (!ex.primaryMuscleGroup) {
      unknownMuscleExerciseCount += 1;
      continue;
    }

    const completed = ex.status === 'executed' ? ex.setsCompleted ?? 0 : 0;
    const planned = ex.status === 'planned' ? ex.setsPlanned ?? 0 : 0;
    const seenInExercise = new Set<MuscleGroup>();

    const primaryEntry = ensureEntry(ex.primaryMuscleGroup);
    seenInExercise.add(ex.primaryMuscleGroup);
    primaryEntry.exerciseCount += 1;
    primaryEntry.primaryExerciseCount += 1;
    primaryEntry.primaryCompletedSets += completed;
    primaryEntry.primaryPlannedSets += planned;
    accumulateExerciseIntoBucket(primaryEntry.primaryVolume, ex);

    for (const secMuscle of ex.secondaryMuscles) {
      if (seenInExercise.has(secMuscle)) continue;
      seenInExercise.add(secMuscle);
      const secEntry = ensureEntry(secMuscle);
      secEntry.exerciseCount += 1;
      secEntry.secondaryExerciseCount += 1;
      secEntry.secondaryCompletedSets += completed;
      secEntry.secondaryPlannedSets += planned;
      accumulateExerciseIntoBucket(secEntry.secondaryVolume, ex);
    }
  }

  const items: MuscleGroupContextSummary[] = [];
  for (const mg of ORDERED_MUSCLE_GROUPS) {
    const entry = map.get(mg);
    if (entry) items.push(entry);
  }

  return { items, unknownMuscleExerciseCount };
}

function buildObservableVolume(
  mode: MetconContextAnalysis['identity']['mode'],
  exercises: AnalyzedContextExercise[]
): MetconContextAnalysis['observableVolume'] {
  if (mode === 'standalone') {
    return {
      setsCompleted: null,
      setsPlanned: null,
      repsByUnit: { kg: null, kg_lato: null, ripetizioni: null, unknown: null },
      plannedRepsByUnit: { kg: null, kg_lato: null, ripetizioni: null, unknown: null },
      loadByUnit: {
        kgTonnage: null,
        kgMax: null,
        kgPerSideTonnage: null,
        kgPerSideMax: null,
      },
      secondsExecuted: null,
      secondsPlanned: null,
      metersExecuted: null,
      caloriesExecuted: null,
    };
  }

  if (mode === 'planned') {
    let setsPlanned = 0;
    let kgPlannedReps: number | null = null;
    let kgSidePlannedReps: number | null = null;
    let repPlannedReps: number | null = null;
    let unknownPlannedReps: number | null = null;
    let secondsPlanned: number | null = null;

    for (const ex of exercises) {
      setsPlanned += ex.setsPlanned ?? 0;
      if (ex.unit === 'secondi') {
        secondsPlanned = addNullableNumber(secondsPlanned, ex.totalSeconds);
      } else if (ex.unit === 'kg') {
        kgPlannedReps = addNullableNumber(kgPlannedReps, ex.totalReps);
      } else if (ex.unit === 'kg_lato') {
        kgSidePlannedReps = addNullableNumber(kgSidePlannedReps, ex.totalReps);
      } else if (ex.unit === 'ripetizioni') {
        repPlannedReps = addNullableNumber(repPlannedReps, ex.totalReps);
      } else if (ex.unit === 'unknown') {
        unknownPlannedReps = addNullableNumber(unknownPlannedReps, ex.totalReps);
      }
    }

    return {
      setsCompleted: null,
      setsPlanned,
      repsByUnit: { kg: null, kg_lato: null, ripetizioni: null, unknown: null },
      plannedRepsByUnit: {
        kg: kgPlannedReps,
        kg_lato: kgSidePlannedReps,
        ripetizioni: repPlannedReps,
        unknown: unknownPlannedReps,
      },
      loadByUnit: {
        kgTonnage: null,
        kgMax: null,
        kgPerSideTonnage: null,
        kgPerSideMax: null,
      },
      secondsExecuted: null,
      secondsPlanned,
      metersExecuted: null,
      caloriesExecuted: null,
    };
  }

  // mode === 'executed'
  let setsCompleted = 0;
  let kgReps: number | null = null;
  let kgSideReps: number | null = null;
  let repReps: number | null = null;
  let unknownReps: number | null = null;
  let kgTonnage: number | null = null;
  let kgMax: number | null = null;
  let kgPerSideTonnage: number | null = null;
  let kgPerSideMax: number | null = null;
  let secondsExecuted: number | null = null;
  let metersExecuted: number | null = null;
  let caloriesExecuted: number | null = null;

  for (const ex of exercises) {
    setsCompleted += ex.setsCompleted ?? 0;
    if (ex.unit === 'secondi') {
      secondsExecuted = addNullableNumber(secondsExecuted, ex.totalSeconds);
    } else if (ex.unit === 'metri') {
      metersExecuted = addNullableNumber(metersExecuted, ex.totalMeters);
    } else if (ex.unit === 'calorie') {
      caloriesExecuted = addNullableNumber(caloriesExecuted, ex.totalCalories);
    } else if (ex.unit === 'kg') {
      kgReps = addNullableNumber(kgReps, ex.totalReps);
      kgTonnage = addNullableNumber(kgTonnage, ex.tonnage);
      kgMax = maxNullableNumber(kgMax, ex.maxLoad);
    } else if (ex.unit === 'kg_lato') {
      kgSideReps = addNullableNumber(kgSideReps, ex.totalReps);
      kgPerSideTonnage = addNullableNumber(kgPerSideTonnage, ex.tonnage);
      kgPerSideMax = maxNullableNumber(kgPerSideMax, ex.maxLoad);
    } else if (ex.unit === 'ripetizioni') {
      repReps = addNullableNumber(repReps, ex.totalReps);
    } else {
      unknownReps = addNullableNumber(unknownReps, ex.totalReps);
    }
  }

  return {
    setsCompleted,
    setsPlanned: null,
    repsByUnit: {
      kg: kgReps,
      kg_lato: kgSideReps,
      ripetizioni: repReps,
      unknown: unknownReps,
    },
    plannedRepsByUnit: { kg: null, kg_lato: null, ripetizioni: null, unknown: null },
    loadByUnit: {
      kgTonnage,
      kgMax,
      kgPerSideTonnage,
      kgPerSideMax,
    },
    secondsExecuted,
    secondsPlanned: null,
    metersExecuted,
    caloriesExecuted,
  };
}

function extractExecutedCardio(
  session: WorkoutSessionLog
): {
  activities: AnalyzedCardioActivity[];
  excludedPlannedOrSkippedCount: number;
  sessionHeartRate: SessionHeartRateSummary | null;
  legacyCardioWithoutStatus: boolean;
  hasIncompleteCardioMetrics: boolean;
} {
  const activities: AnalyzedCardioActivity[] = [];
  let excludedPlannedOrSkippedCount = 0;
  let legacyCardioWithoutStatus = false;
  let hasIncompleteCardioMetrics = false;

  const live: ActiveCardioBlockState | undefined = session.cardioLiveState;
  const cardioLog: CardioResultLog | undefined = session.cardioLog;
  const cfg = session.cardioSessionConfig;

  const targetDurationMin = isPositiveFinite(cfg?.targetDurationMin)
    ? cfg!.targetDurationMin!
    : live && isPositiveFinite(live.targetDurationSec)
      ? Math.round((live.targetDurationSec / 60) * 10) / 10
      : null;
  const targetCaloriesKcal = isPositiveFinite(cfg?.targetCalories)
    ? cfg!.targetCalories!
    : null;

  const isFinalizedCompletedCardioLog =
    session.completed === true &&
    cardioLog?.executionStatus === 'completed' &&
    live?.status !== 'completed';

  if (cardioLog?.executionStatus === 'skipped') {
    excludedPlannedOrSkippedCount += 1;
  } else if (
    !isFinalizedCompletedCardioLog &&
    live &&
    (live.status === 'completed' || isPositiveFinite(live.elapsedSec))
  ) {
    const status = live.status === 'completed' ? 'completed' : 'started';
    const actualDurationSec = isPositiveFinite(live.elapsedSec) ? live.elapsedSec : null;
    const actualDurationMin =
      actualDurationSec !== null ? Math.round((actualDurationSec / 60) * 10) / 10 : null;
    const actualDistanceMeters = isPositiveFinite(live.distanceMeters) ? live.distanceMeters : null;
    const actualCaloriesKcal = isPositiveFinite(live.caloriesKcal) ? live.caloriesKcal : null;
    const hasIncompleteMetrics = actualDurationSec === null;
    if (hasIncompleteMetrics) hasIncompleteCardioMetrics = true;

    activities.push({
      status,
      statusSource: 'explicit',
      sourceKind: 'session_live_state',
      equipment:
        typeof live.equipment === 'string' && live.equipment.trim().length > 0
          ? live.equipment.trim()
          : null,
      title: cfg?.activityLabel ?? null,
      mode: live.mode ?? null,
      actualDurationMin,
      actualDurationSec,
      targetDurationMin,
      actualDistanceMeters,
      targetDistanceMeters: null,
      actualCaloriesKcal,
      targetCaloriesKcal,
      intervalsCompleted:
        live.mode === 'intervals' && isNonNegativeFinite(live.currentRound)
          ? live.currentRound
          : null,
      totalIntervals:
        live.mode === 'intervals' && isPositiveFinite(live.intervals?.rounds)
          ? live.intervals!.rounds
          : null,
      hasIncompleteMetrics,
    });
  } else if (cardioLog) {
    const execStatus = cardioLog.executionStatus;
    if (execStatus === 'started' || execStatus === 'completed') {
      const actualDurationMin = isPositiveFinite(cardioLog.durationMin)
        ? cardioLog.durationMin
        : null;
      const actualDistanceMeters = isPositiveFinite(cardioLog.distanceMeters)
        ? cardioLog.distanceMeters
        : null;
      const actualCaloriesKcal = isPositiveFinite(cardioLog.caloriesKcal)
        ? cardioLog.caloriesKcal
        : null;
      const hasIncompleteMetrics =
        actualDurationMin === null &&
        actualDistanceMeters === null &&
        actualCaloriesKcal === null;
      if (hasIncompleteMetrics) hasIncompleteCardioMetrics = true;

      activities.push({
        status: execStatus,
        statusSource: 'explicit',
        sourceKind: 'session_cardio_log',
        equipment:
          typeof cardioLog.equipment === 'string' && cardioLog.equipment.trim().length > 0
            ? cardioLog.equipment.trim()
            : null,
        title: cfg?.activityLabel ?? null,
        mode: cardioLog.mode ?? cfg?.mode ?? null,
        actualDurationMin,
        actualDurationSec: actualDurationMin !== null ? Math.round(actualDurationMin * 60) : null,
        targetDurationMin,
        actualDistanceMeters,
        targetDistanceMeters: null,
        actualCaloriesKcal,
        targetCaloriesKcal,
        intervalsCompleted: isNonNegativeFinite(cardioLog.intervalsCompleted)
          ? cardioLog.intervalsCompleted
          : null,
        totalIntervals: isPositiveFinite(cardioLog.totalIntervals)
          ? cardioLog.totalIntervals
          : null,
        hasIncompleteMetrics,
      });
    } else if (execStatus === 'planned' || execStatus === 'skipped') {
      excludedPlannedOrSkippedCount += 1;
    } else {
      // Legacy log senza executionStatus: includi solo se session.completed === true e ha metriche positive
      const hasPositiveLegacyMetric =
        isPositiveFinite(cardioLog.durationMin) ||
        isPositiveFinite(cardioLog.distanceMeters) ||
        isPositiveFinite(cardioLog.caloriesKcal);
      if (session.completed === true && hasPositiveLegacyMetric) {
        legacyCardioWithoutStatus = true;
        const actualDurationMin = isPositiveFinite(cardioLog.durationMin)
          ? cardioLog.durationMin
          : null;
        const actualDistanceMeters = isPositiveFinite(cardioLog.distanceMeters)
          ? cardioLog.distanceMeters
          : null;
        const actualCaloriesKcal = isPositiveFinite(cardioLog.caloriesKcal)
          ? cardioLog.caloriesKcal
          : null;
        const hasIncompleteMetrics = actualDurationMin === null;
        if (hasIncompleteMetrics) hasIncompleteCardioMetrics = true;

        activities.push({
          status: 'completed',
          statusSource: 'legacy_fallback',
          sourceKind: 'session_cardio_log',
          equipment:
            typeof cardioLog.equipment === 'string' && cardioLog.equipment.trim().length > 0
              ? cardioLog.equipment.trim()
              : null,
          title: cfg?.activityLabel ?? null,
          mode: cardioLog.mode ?? cfg?.mode ?? null,
          actualDurationMin,
          actualDurationSec:
            actualDurationMin !== null ? Math.round(actualDurationMin * 60) : null,
          targetDurationMin,
          actualDistanceMeters,
          targetDistanceMeters: null,
          actualCaloriesKcal,
          targetCaloriesKcal,
          intervalsCompleted: isNonNegativeFinite(cardioLog.intervalsCompleted)
            ? cardioLog.intervalsCompleted
            : null,
          totalIntervals: isPositiveFinite(cardioLog.totalIntervals)
            ? cardioLog.totalIntervals
            : null,
          hasIncompleteMetrics,
        });
      } else {
        excludedPlannedOrSkippedCount += 1;
      }
    }
  }

  let sessionHeartRate: SessionHeartRateSummary | null = null;
  if (session.heartRateData && session.heartRateData.isSimulated !== true) {
    const hr = session.heartRateData;
    const samplesCount = Array.isArray(hr.samples)
      ? hr.samples.filter(s => s && s.isSimulated !== true && isPositiveFinite(s.bpm)).length
      : 0;
    const avgBpm = isPositiveFinite(hr.avgBpm) ? hr.avgBpm : null;
    const maxBpm = isPositiveFinite(hr.maxBpm) ? hr.maxBpm : null;
    const minBpm = isPositiveFinite(hr.minBpm) ? hr.minBpm : null;
    if (avgBpm !== null || maxBpm !== null || samplesCount > 0) {
      sessionHeartRate = { avgBpm, maxBpm, minBpm, samplesCount };
    }
  }

  return {
    activities,
    excludedPlannedOrSkippedCount,
    sessionHeartRate,
    legacyCardioWithoutStatus,
    hasIncompleteCardioMetrics,
  };
}

function extractPlannedCardio(routine: WorkoutRoutine): AnalyzedCardioActivity[] {
  if (!routine.cardio) return [];
  const c = routine.cardio;
  const targetDurationMin = isPositiveFinite(c.durationMin) ? c.durationMin : null;
  const targetDistanceMeters = isPositiveFinite(c.distanceMeters) ? c.distanceMeters : null;
  const targetCaloriesKcal = isPositiveFinite(c.caloriesKcal) ? c.caloriesKcal : null;

  return [
    {
      status: 'planned',
      statusSource: 'explicit',
      sourceKind: 'routine_cardio',
      equipment:
        typeof c.equipment === 'string' && c.equipment.trim().length > 0
          ? c.equipment.trim()
          : null,
      title: typeof c.title === 'string' && c.title.trim().length > 0 ? c.title.trim() : null,
      mode: null,
      actualDurationMin: null,
      actualDurationSec: null,
      targetDurationMin,
      actualDistanceMeters: null,
      targetDistanceMeters,
      actualCaloriesKcal: null,
      targetCaloriesKcal,
      intervalsCompleted: null,
      totalIntervals: null,
      hasIncompleteMetrics:
        targetDurationMin === null &&
        targetDistanceMeters === null &&
        targetCaloriesKcal === null,
    },
  ];
}

function createEmptyMetconClassificationSummary(): MetconSemanticClassificationSummary {
  return {
    total: 0,
    resolvedCount: 0,
    unresolvedCount: 0,
    legacyMissingCount: 0,
    invalidCount: 0,
  };
}

function createEmptyMetconActivity(): AnalyzedMetconActivity {
  return {
    present: false,
    executionState: 'none',
    executionStatus: null,
    semanticClassificationStatus: 'not_applicable',
    classificationSummary: createEmptyMetconClassificationSummary(),
    movements: [],
    title: null,
    type: null,
    movementsCount: 0,
    roundsCompleted: null,
    partialReps: null,
    elapsedTimeSec: null,
    targetRounds: null,
    timeCapSec: null,
    plannedMovements: [],
  };
}

function classifyMetconMovements(rawMovements: unknown): {
  movements: AnalyzedMetconMovement[];
  summary: MetconSemanticClassificationSummary;
  status: MetconActivitySemanticStatus;
} {
  if (!Array.isArray(rawMovements) || rawMovements.length === 0) {
    return {
      movements: [],
      summary: createEmptyMetconClassificationSummary(),
      status: 'not_applicable',
    };
  }

  const movements: AnalyzedMetconMovement[] = [];
  let resolvedCount = 0;
  let unresolvedCount = 0;
  let legacyMissingCount = 0;
  let invalidCount = 0;

  for (const rawItem of rawMovements) {
    const item = isPlainObject(rawItem) ? rawItem : null;
    const name = item && typeof item.name === 'string' ? item.name : '';
    const repsOrDist = item && typeof item.repsOrDist === 'string' ? item.repsOrDist : '';
    const variantId =
      item && typeof item.variantId === 'string' && item.variantId.trim().length > 0
        ? item.variantId.trim()
        : null;

    if (!item) {
      invalidCount += 1;
      movements.push({
        name,
        repsOrDist,
        variantId,
        snapshotStatus: 'invalid',
        snapshotCategory: 'S3',
        semantics: null,
        snapshotError: 'Voce movimento METCON non valida.',
      });
      continue;
    }

    const classification = classifyMetconMovementSemanticSnapshot(item.semanticSnapshot);
    if (classification.status === 'resolved') {
      resolvedCount += 1;
      movements.push({
        name,
        repsOrDist,
        variantId,
        snapshotStatus: 'resolved',
        snapshotCategory: 'S1-R',
        semantics: classification.snapshot,
      });
    } else if (classification.status === 'unresolved') {
      unresolvedCount += 1;
      movements.push({
        name,
        repsOrDist,
        variantId,
        snapshotStatus: 'unresolved',
        snapshotCategory: 'S1-U',
        semantics: null,
      });
    } else if (classification.status === 'legacy_missing') {
      legacyMissingCount += 1;
      movements.push({
        name,
        repsOrDist,
        variantId,
        snapshotStatus: 'legacy_missing',
        snapshotCategory: 'S2',
        semantics: null,
      });
    } else {
      invalidCount += 1;
      movements.push({
        name,
        repsOrDist,
        variantId,
        snapshotStatus: 'invalid',
        snapshotCategory: 'S3',
        semantics: null,
        snapshotError: classification.error,
      });
    }
  }

  const total = movements.length;
  let status: MetconActivitySemanticStatus;
  if (resolvedCount === total) {
    status = 'classified';
  } else if (resolvedCount > 0) {
    status = 'partial';
  } else if (invalidCount > 0) {
    status = 'invalid';
  } else if (unresolvedCount > 0) {
    status = 'unresolved';
  } else {
    status = 'legacy_missing';
  }

  return {
    movements,
    summary: {
      total,
      resolvedCount,
      unresolvedCount,
      legacyMissingCount,
      invalidCount,
    },
    status,
  };
}

function extractExecutedMetcon(session: WorkoutSessionLog): AnalyzedMetconActivity {
  const empty = createEmptyMetconActivity();

  const m: MetconResultLog | undefined = session.metconLog;
  if (!m) return empty;
  if (m.executionStatus === 'skipped') return empty;
  if (m.executionStatus === 'planned' && !isPositiveFinite(m.activeTimerStartedAt)) return empty;

  const hasProgress =
    isPositiveFinite(m.elapsedTimeSec) ||
    isPositiveFinite(m.roundsCompleted) ||
    isPositiveFinite(m.partialReps) ||
    Boolean(m.finishedBeforeCap) ||
    isPositiveFinite(m.activeTimerStartedAt);

  if (m.executionStatus !== 'started' && m.executionStatus !== 'completed' && !hasProgress) {
    return empty;
  }

  const executionStatus =
    m.executionStatus === 'completed'
      ? 'completed'
      : m.executionStatus === 'started'
        ? 'started'
        : m.finishedBeforeCap || session.completed === true
          ? 'completed'
          : 'started';

  const classified = classifyMetconMovements(m.movements);

  return {
    present: true,
    executionState: 'executed',
    executionStatus,
    semanticClassificationStatus: classified.status,
    classificationSummary: classified.summary,
    movements: classified.movements,
    title: typeof m.title === 'string' && m.title.trim().length > 0 ? m.title.trim() : null,
    type: m.type ?? null,
    movementsCount: Array.isArray(m.movements) ? m.movements.length : 0,
    roundsCompleted: isNonNegativeFinite(m.roundsCompleted) ? m.roundsCompleted : null,
    partialReps: isNonNegativeFinite(m.partialReps) ? m.partialReps : null,
    elapsedTimeSec: isNonNegativeFinite(m.elapsedTimeSec) ? m.elapsedTimeSec : null,
    targetRounds: isPositiveFinite(m.targetRounds) ? m.targetRounds : null,
    timeCapSec: isPositiveFinite(m.timeCapSec) ? m.timeCapSec : null,
    // WorkoutSessionLog non conserva uno snapshot separato del METCON pianificato in routine
    plannedMovements: [],
  };
}

function extractPlannedMetcon(routine: WorkoutRoutine): AnalyzedMetconActivity {
  if (!routine.metcon) {
    return createEmptyMetconActivity();
  }

  const m = routine.metcon;
  const movements = Array.isArray(m.movements) ? m.movements : [];
  const classified = classifyMetconMovements(movements);

  return {
    present: true,
    executionState: 'planned',
    executionStatus: 'planned',
    semanticClassificationStatus: classified.status,
    classificationSummary: classified.summary,
    movements: classified.movements,
    title: typeof m.title === 'string' && m.title.trim().length > 0 ? m.title.trim() : null,
    type: m.type ?? null,
    movementsCount: movements.length,
    roundsCompleted: null,
    partialReps: null,
    elapsedTimeSec: null,
    targetRounds: isPositiveFinite(m.targetRounds) ? m.targetRounds : null,
    timeCapSec: isPositiveFinite(m.timeCapSec ?? m.durationSec)
      ? (m.timeCapSec ?? m.durationSec)
      : null,
    plannedMovements: movements.map(mv => ({
      name: typeof mv?.name === 'string' ? mv.name : '',
      repsOrDist: typeof mv?.repsOrDist === 'string' ? mv.repsOrDist : '',
      variantId:
        typeof mv?.variantId === 'string' && mv.variantId.trim().length > 0
          ? mv.variantId.trim()
          : null,
    })),
  };
}

function normalizeContextualConditions(
  observable: MetconObservableContext | undefined,
  session?: WorkoutSessionLog
): MetconContextAnalysis['contextualConditions'] {
  const playedVolleyballFriday =
    typeof observable?.playedVolleyballFriday === 'boolean'
      ? observable.playedVolleyballFriday
      : null;

  const fatigueAdjustmentsApplied =
    session && typeof session.fatigueAdjustmentsApplied === 'boolean'
      ? session.fatigueAdjustmentsApplied
      : null;

  const declaredLimitations = Array.isArray(observable?.declaredLimitations)
    ? Array.from(
        new Set(
          observable.declaredLimitations
            .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
            .map(s => s.trim())
        )
      )
    : [];

  const notes = Array.isArray(observable?.notes)
    ? Array.from(
        new Set(
          observable.notes
            .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
            .map(s => s.trim())
        )
      )
    : [];

  return {
    playedVolleyballFriday,
    fatigueAdjustmentsApplied,
    declaredLimitations,
    notes,
  };
}

function formatInvalidInventoryToken(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

function setsEqual<T>(a: readonly T[], b: readonly T[]): boolean {
  const setA = new Set(a);
  const setB = new Set(b);
  if (setA.size !== setB.size) return false;
  for (const item of setA) {
    if (!setB.has(item)) return false;
  }
  return true;
}

function filterDirectEquipmentTokens(raw: readonly unknown[]): {
  valid: MetconEquipmentToken[];
  invalid: string[];
} {
  const validSet = new Set<MetconEquipmentToken>();
  const invalid: string[] = [];
  for (const item of raw) {
    if (isValidMetconEquipmentToken(item)) {
      validSet.add(item);
    } else {
      invalid.push(formatInvalidInventoryToken(item));
    }
  }
  return { valid: Array.from(validSet), invalid };
}

function filterDirectEnvironmentTokens(raw: readonly unknown[]): {
  valid: MetconEnvironmentRequirement[];
  invalid: string[];
} {
  const validSet = new Set<MetconEnvironmentRequirement>();
  const invalid: string[] = [];
  for (const item of raw) {
    if (isValidMetconEnvironmentRequirement(item)) {
      validSet.add(item);
    } else {
      invalid.push(formatInvalidInventoryToken(item));
    }
  }
  return { valid: Array.from(validSet), invalid };
}

function buildEquipmentSummary(
  observable: MetconObservableContext | undefined,
  exercises: AnalyzedContextExercise[],
  cardioActivities: AnalyzedCardioActivity[]
): {
  equipment: MetconContextAnalysis['equipment'];
  inventoryWarnings: MetconContextWarning[];
} {
  const inventoryWarnings: MetconContextWarning[] = [];

  let availabilityState: MetconInventoryAvailabilityState = 'unspecified';
  let declaredAvailable: MetconEquipmentToken[] | null = null;
  let environmentAvailable: MetconEnvironmentRequirement[] | null = null;
  let presetId: MetconInventoryPresetId | null = null;
  let isCustomized = false;

  if (observable?.inventory !== undefined) {
    const norm = normalizeMetconUserInventory(observable.inventory);

    if (norm.invalidEquipmentTokens.length > 0) {
      inventoryWarnings.push({
        code: 'invalid_inventory_equipment_token',
        message: `Token attrezzatura non validi esclusi dall'inventario: ${norm.invalidEquipmentTokens.join(', ')}.`,
      });
    }
    if (norm.invalidEnvironmentTokens.length > 0) {
      inventoryWarnings.push({
        code: 'invalid_inventory_environment_token',
        message: `Token ambiente non validi esclusi dall'inventario: ${norm.invalidEnvironmentTokens.join(', ')}.`,
      });
    }
    if (
      norm.hadInvalidFields &&
      ((norm.invalidEquipmentTokens.length === 0 && norm.invalidEnvironmentTokens.length === 0) ||
        (isPlainObject(observable.inventory) &&
          observable.inventory.availabilityState === 'specified' &&
          norm.inventory.availabilityState === 'unspecified'))
    ) {
      inventoryWarnings.push({
        code: 'invalid_inventory_structure',
        message:
          'Inventario METCON strutturalmente non valido o con metadati incoerenti: applicata normalizzazione difensiva.',
      });
    }

    const hasDirectEquipment = observable.availableEquipment !== undefined;
    const hasDirectEnvironment = observable.availableEnvironment !== undefined;

    if (hasDirectEquipment || hasDirectEnvironment) {
      let conflictsWithInventory = false;

      if (norm.inventory.availabilityState === 'unspecified') {
        conflictsWithInventory = true;
      } else {
        if (hasDirectEquipment) {
          if (!Array.isArray(observable.availableEquipment)) {
            conflictsWithInventory = true;
          } else {
            const directEq = filterDirectEquipmentTokens(observable.availableEquipment);
            if (
              directEq.invalid.length > 0 ||
              !setsEqual(directEq.valid, norm.inventory.availableEquipment ?? [])
            ) {
              conflictsWithInventory = true;
            }
          }
        }
        if (hasDirectEnvironment) {
          if (!Array.isArray(observable.availableEnvironment)) {
            conflictsWithInventory = true;
          } else {
            const directEnv = filterDirectEnvironmentTokens(observable.availableEnvironment);
            if (
              directEnv.invalid.length > 0 ||
              !setsEqual(directEnv.valid, norm.inventory.availableEnvironment ?? [])
            ) {
              conflictsWithInventory = true;
            }
          }
        }
      }

      if (conflictsWithInventory) {
        inventoryWarnings.push({
          code: 'inventory_direct_input_conflict',
          message:
            'Conflitto tra inventory strutturato e campi diretti availableEquipment/availableEnvironment: inventory mantiene precedenza.',
        });
      }
    }

    availabilityState = norm.inventory.availabilityState;
    declaredAvailable = norm.inventory.availableEquipment
      ? [...norm.inventory.availableEquipment]
      : null;
    environmentAvailable = norm.inventory.availableEnvironment
      ? [...norm.inventory.availableEnvironment]
      : null;
    presetId = norm.inventory.presetId;
    isCustomized = norm.inventory.isCustomized;
  } else if (
    observable?.availableEquipment !== undefined ||
    observable?.availableEnvironment !== undefined
  ) {
    const hasBothArrays =
      Array.isArray(observable.availableEquipment) &&
      Array.isArray(observable.availableEnvironment);

    if (hasBothArrays) {
      const eqRes = filterDirectEquipmentTokens(observable.availableEquipment!);
      const envRes = filterDirectEnvironmentTokens(observable.availableEnvironment!);

      if (eqRes.invalid.length > 0) {
        inventoryWarnings.push({
          code: 'invalid_inventory_equipment_token',
          message: `Token attrezzatura non validi esclusi dalla dichiarazione diretta: ${eqRes.invalid.join(', ')}.`,
        });
      }
      if (envRes.invalid.length > 0) {
        inventoryWarnings.push({
          code: 'invalid_inventory_environment_token',
          message: `Token ambiente non validi esclusi dalla dichiarazione diretta: ${envRes.invalid.join(', ')}.`,
        });
      }

      availabilityState = 'specified';
      declaredAvailable = eqRes.valid;
      environmentAvailable = envRes.valid;
      presetId = null;
      isCustomized = false;
    } else {
      inventoryWarnings.push({
        code: 'incomplete_direct_inventory_declaration',
        message:
          'Dichiarazione diretta inventario incompleta: sono richiesti entrambi gli array availableEquipment e availableEnvironment.',
      });

      if (Array.isArray(observable.availableEquipment)) {
        const eqRes = filterDirectEquipmentTokens(observable.availableEquipment);
        if (eqRes.invalid.length > 0) {
          inventoryWarnings.push({
            code: 'invalid_inventory_equipment_token',
            message: `Token attrezzatura non validi nella dichiarazione diretta incompleta: ${eqRes.invalid.join(', ')}.`,
          });
        }
      }
      if (Array.isArray(observable.availableEnvironment)) {
        const envRes = filterDirectEnvironmentTokens(observable.availableEnvironment);
        if (envRes.invalid.length > 0) {
          inventoryWarnings.push({
            code: 'invalid_inventory_environment_token',
            message: `Token ambiente non validi nella dichiarazione diretta incompleta: ${envRes.invalid.join(', ')}.`,
          });
        }
      }
    }
  }

  const usedSet = new Set<EquipmentType>();
  let unknownEquipmentExerciseCount = 0;

  for (const ex of exercises) {
    if (ex.equipment) {
      usedSet.add(ex.equipment);
    } else {
      unknownEquipmentExerciseCount += 1;
    }
  }

  // Nota M.3.2.4: usedInContext mantiene il tipo legacy EquipmentType[];
  // eventuali attrezzature cardio non presenti in EquipmentType (es. 'corda') restano escluse fino a evoluzione dedicata.
  for (const cardio of cardioActivities) {
    if (cardio.equipment && VALID_EQUIPMENT_SET.has(cardio.equipment as EquipmentType)) {
      usedSet.add(cardio.equipment as EquipmentType);
    }
  }

  return {
    equipment: {
      availabilityState,
      declaredAvailable,
      environmentAvailable,
      presetId,
      isCustomized,
      usedInContext: Array.from(usedSet),
      unknownEquipmentExerciseCount,
    },
    inventoryWarnings,
  };
}

function buildDeterministicExplanation(analysis: Omit<MetconContextAnalysis, 'explanation'>): string {
  const {
    identity,
    exercises,
    movementPatterns,
    cardio,
    metcon,
    equipment,
    contextualConditions,
    dataQuality,
  } = analysis;

  if (identity.completeness === 'incomplete' && identity.sourceKind === 'invalid_source') {
    return `Analisi incompleta (${identity.mode}): fonte assente o non valida.`;
  }

  if (identity.mode === 'standalone') {
    const parts: string[] = [
      'Contesto standalone: nessuna seduta o scheda precedente fornita.',
    ];
    if (equipment.availabilityState === 'specified') {
      parts.push(
        equipment.declaredAvailable && equipment.declaredAvailable.length > 0
          ? `Attrezzatura dichiarata disponibile: ${equipment.declaredAvailable.join(', ')}.`
          : 'Attrezzatura dichiarata disponibile: nessun attrezzo selezionato.'
      );
      if (equipment.environmentAvailable === null) {
        parts.push('Ambiente disponibile: non specificato.');
      } else if (equipment.environmentAvailable.length > 0) {
        parts.push(
          `Requisiti ambientali dichiarati disponibili: ${equipment.environmentAvailable.join(', ')}.`
        );
      } else {
        parts.push(
          'Requisiti ambientali dichiarati: nessun requisito speciale dichiarato.'
        );
      }
      if (equipment.presetId === 'custom') {
        parts.push('Profilo inventario: personalizzato (custom).');
      } else if (equipment.presetId !== null) {
        parts.push(
          equipment.isCustomized
            ? `Profilo inventario: preset ${equipment.presetId} personalizzato.`
            : `Profilo inventario: preset ${equipment.presetId}.`
        );
      }
    }
    if (contextualConditions.playedVolleyballFriday === true) {
      parts.push('Condizione esplicita segnalata: pallavolo del venerdì attiva.');
    }
    if (contextualConditions.declaredLimitations.length > 0) {
      parts.push(
        `Limitazioni dichiarate: ${contextualConditions.declaredLimitations.join(', ')}.`
      );
    }
    return parts.join(' ');
  }

  const prefix = identity.mode === 'executed' ? 'Contesto eseguito' : 'Contesto pianificato';
  const parts: string[] = [];

  if (exercises.length === 0) {
    parts.push(
      identity.mode === 'executed'
        ? `${prefix}: nessun set completato registrato.`
        : `${prefix}: nessun esercizio previsto nella scheda.`
    );
  } else {
    const primaryPatternsSummary = movementPatterns.items
      .filter(p => p.primaryExerciseCount > 0)
      .slice(0, 4)
      .map(p => {
        const setsCount =
          identity.mode === 'executed' ? p.primaryCompletedSets : p.primaryPlannedSets;
        const setsLabel = identity.mode === 'executed' ? 'set completati' : 'set previsti';
        return `${p.primaryExerciseCount} esercizi di ${PATTERN_LABELS_IT[p.pattern]} (${setsCount} ${setsLabel})`;
      });

    if (primaryPatternsSummary.length > 0) {
      parts.push(`${prefix}: ${primaryPatternsSummary.join(', ')}.`);
    } else {
      parts.push(`${prefix}: ${exercises.length} esercizi senza pattern classificabili.`);
    }
  }

  if (cardio.activities.length > 0) {
    const cardioDesc = cardio.activities
      .map(c => {
        const eqLabel = c.equipment
          ? CARDIO_EQUIPMENT_LABELS_IT[c.equipment] || c.equipment
          : 'cardio';
        if (identity.mode === 'planned') {
          return c.targetDurationMin !== null
            ? `${eqLabel} pianificato (${c.targetDurationMin} min target)`
            : `${eqLabel} pianificato`;
        }
        const statusLabel = c.status === 'completed' ? 'completato' : 'avviato';
        return c.actualDurationMin !== null
          ? `${eqLabel} ${statusLabel} (${c.actualDurationMin} min)`
          : `${eqLabel} ${statusLabel}`;
      })
      .join(', ');
    parts.push(`Cardio: ${cardioDesc}.`);
  }

  if (metcon.present) {
    const metconLabel = metcon.title || metcon.type || 'METCON';
    const modeLabel = identity.mode === 'executed' ? 'presente' : 'pianificato';
    const summary = metcon.classificationSummary;
    if (metcon.semanticClassificationStatus === 'classified') {
      parts.push(
        `METCON ${modeLabel} (${metconLabel}, ${metcon.movementsCount} movimenti classificati S1-R).`
      );
    } else if (metcon.semanticClassificationStatus === 'partial') {
      parts.push(
        `METCON ${modeLabel} (${metconLabel}, classificazione parziale: ${summary.resolvedCount}/${summary.total} S1-R).`
      );
    } else if (metcon.semanticClassificationStatus === 'invalid') {
      parts.push(
        `METCON ${modeLabel} (${metconLabel}, snapshot semantici non validi S3 non utilizzabili).`
      );
    } else if (metcon.semanticClassificationStatus === 'unresolved') {
      parts.push(
        `METCON ${modeLabel} (${metconLabel}, movimenti con identità non risolta S1-U).`
      );
    } else if (metcon.semanticClassificationStatus === 'legacy_missing') {
      parts.push(
        `METCON ${modeLabel} (${metconLabel}, movimenti legacy privi di snapshot S2).`
      );
    } else {
      parts.push(`METCON ${modeLabel} (${metconLabel}, ${metcon.movementsCount} movimenti).`);
    }
  }

  if (contextualConditions.playedVolleyballFriday === true) {
    parts.push('Condizione dichiarata: pallavolo del venerdì.');
  }

  const qualityNotes: string[] = [];
  if (dataQuality.missingVariantCount > 0) {
    qualityNotes.push(`${dataQuality.missingVariantCount} esercizi non associati a variante`);
  }
  if (dataQuality.unclassifiedVariantCount > 0) {
    qualityNotes.push(
      `${dataQuality.unclassifiedVariantCount} varianti prive di classificazione METCON`
    );
  }
  if (dataQuality.invalidVariantCount > 0) {
    qualityNotes.push(`${dataQuality.invalidVariantCount} varianti con metadati non validi`);
  }
  if (dataQuality.missingQuantitativeDataCount > 0) {
    qualityNotes.push(
      `${dataQuality.missingQuantitativeDataCount} esercizi con dati quantitativi incompleti`
    );
  }
  if (qualityNotes.length > 0) {
    parts.push(`Limiti dati: ${qualityNotes.join('; ')}.`);
  }

  return parts.join(' ');
}

function buildWarningsAndQuality(params: {
  exercises: AnalyzedContextExercise[];
  unclassifiedPatternCount: number;
  unknownMuscleCount: number;
  metcon: AnalyzedMetconActivity;
  legacyCardioWithoutStatus: boolean;
  hasIncompleteCardioMetrics: boolean;
  sourceWarnings: MetconContextWarning[];
  inventoryWarnings: MetconContextWarning[];
}): {
  dataQuality: MetconContextAnalysis['dataQuality'];
  limitations: string[];
} {
  const warnings: MetconContextWarning[] = [
    ...params.sourceWarnings,
    ...params.inventoryWarnings,
  ];
  let missingVariantCount = 0;
  let unclassifiedVariantCount = 0;
  let invalidVariantCount = 0;
  let missingQuantitativeDataCount = 0;

  for (const ex of params.exercises) {
    if (ex.classificationState === 'missing_variant') {
      missingVariantCount += 1;
      warnings.push({
        code: 'missing_variant_association',
        message: `Variante non risolta nel catalogo per "${ex.name}".`,
        referenceId: ex.variantId ?? undefined,
      });
    } else if (ex.classificationState === 'unclassified_custom') {
      unclassifiedVariantCount += 1;
      warnings.push({
        code: 'unclassified_custom_variant',
        message: `Variante custom "${ex.name}" priva di classificazione METCON M.1.`,
        referenceId: ex.variantId ?? undefined,
      });
    } else if (ex.classificationState === 'invalid_classification') {
      invalidVariantCount += 1;
      warnings.push({
        code: 'invalid_variant_classification',
        message: `Metadati METCON non validi sulla variante "${ex.name}".`,
        referenceId: ex.variantId ?? undefined,
      });
    }

    if (ex.isArchivedVariant) {
      warnings.push({
        code: 'archived_variant_referenced',
        message: `La variante "${ex.name}" è archiviata (non idonea a selezione automatica).`,
        referenceId: ex.variantId ?? undefined,
      });
    }

    if (ex.hasMissingQuantitativeData) {
      missingQuantitativeDataCount += 1;
      warnings.push({
        code: 'missing_quantitative_data',
        message: `Dati quantitativi mancanti o parziali per "${ex.name}".`,
        referenceId: ex.variantId ?? undefined,
      });
    }
  }

  const metconSummary = params.metcon.classificationSummary;
  const unclassifiedMetconPresent =
    params.metcon.present &&
    (metconSummary.unresolvedCount > 0 ||
      metconSummary.legacyMissingCount > 0 ||
      metconSummary.invalidCount > 0);

  if (params.metcon.present && metconSummary.unresolvedCount > 0) {
    warnings.push({
      code: 'metcon_unresolved_snapshot',
      message: `${metconSummary.unresolvedCount} movimenti METCON hanno identità non risolta (S1-U).`,
    });
  }

  if (params.metcon.present && metconSummary.legacyMissingCount > 0) {
    warnings.push({
      code: 'metcon_legacy_missing_snapshot',
      message: `${metconSummary.legacyMissingCount} movimenti METCON legacy sono privi di snapshot semantico (S2).`,
    });
  }

  if (params.metcon.present && metconSummary.invalidCount > 0) {
    warnings.push({
      code: 'metcon_invalid_snapshot',
      message: `${metconSummary.invalidCount} movimenti METCON contengono uno snapshot semantico non valido/inaffidabile (S3).`,
    });
  }

  if (params.legacyCardioWithoutStatus) {
    warnings.push({
      code: 'legacy_cardio_without_execution_status',
      message: 'Cardio storico privo di executionStatus esplicito interpretato come completato.',
    });
  }

  if (params.hasIncompleteCardioMetrics) {
    warnings.push({
      code: 'incomplete_cardio_metrics',
      message: 'Attività cardio presente con metriche parziali o non ancora registrate.',
    });
  }

  const isSourceComplete =
    params.sourceWarnings.length === 0 &&
    missingVariantCount === 0 &&
    unclassifiedVariantCount === 0 &&
    invalidVariantCount === 0 &&
    missingQuantitativeDataCount === 0 &&
    !unclassifiedMetconPresent &&
    !params.legacyCardioWithoutStatus &&
    !params.hasIncompleteCardioMetrics;

  const limitations = Array.from(new Set(warnings.map(w => w.message)));

  return {
    dataQuality: {
      isSourceComplete,
      missingVariantCount,
      unclassifiedVariantCount,
      invalidVariantCount,
      unknownPatternExerciseCount: params.unclassifiedPatternCount,
      unknownMuscleExerciseCount: params.unknownMuscleCount,
      missingQuantitativeDataCount,
      unclassifiedMetconPresent,
      legacyCardioWithoutStatus: params.legacyCardioWithoutStatus,
      warnings,
    },
    limitations,
  };
}

/**
 * Analizzatore puro e deterministico del contesto di allenamento per il futuro motore METCON.
 * Non legge localStorage, non utilizza stato globale, non muta gli input e non formula
 * diagnosi fisiologiche o scelte di esercizi.
 */
export function analyzeMetconContext(
  input: MetconContextInput,
  variants: readonly ExerciseVariant[] = []
): MetconContextAnalysis {
  const variantsById = new Map<string, ExerciseVariant>();
  for (const v of variants) {
    if (v && typeof v.id === 'string' && v.id.trim().length > 0) {
      variantsById.set(v.id.trim(), v);
    }
  }

  if (!input || !isPlainObject(input)) {
    const emptyEquipment = buildEquipmentSummary(undefined, [], []).equipment;
    const base: Omit<MetconContextAnalysis, 'explanation'> = {
      identity: {
        mode: 'standalone',
        sourceKind: 'invalid_source',
        sourceId: null,
        sourceTitle: null,
        completeness: 'incomplete',
        limitations: ['Input di contesto assente o non valido.'],
      },
      exercises: [],
      movementPatterns: { items: [], unclassifiedExerciseCount: 0 },
      muscleGroups: { items: [], unknownMuscleExerciseCount: 0 },
      observableVolume: buildObservableVolume('standalone', []),
      cardio: { activities: [], excludedPlannedOrSkippedCount: 0, sessionHeartRate: null },
      metcon: createEmptyMetconActivity(),
      equipment: emptyEquipment,
      contextualConditions: normalizeContextualConditions(undefined),
      dataQuality: {
        isSourceComplete: false,
        missingVariantCount: 0,
        unclassifiedVariantCount: 0,
        invalidVariantCount: 0,
        unknownPatternExerciseCount: 0,
        unknownMuscleExerciseCount: 0,
        missingQuantitativeDataCount: 0,
        unclassifiedMetconPresent: false,
        legacyCardioWithoutStatus: false,
        warnings: [
          {
            code: 'invalid_or_missing_executed_source',
            message: 'Input di contesto assente o non valido.',
          },
        ],
      },
    };
    return { ...base, explanation: buildDeterministicExplanation(base) };
  }

  if (input.mode === 'standalone') {
    const { equipment, inventoryWarnings } = buildEquipmentSummary(input.context, [], []);
    const contextualConditions = normalizeContextualConditions(input.context);
    const base: Omit<MetconContextAnalysis, 'explanation'> = {
      identity: {
        mode: 'standalone',
        sourceKind: 'none',
        sourceId: null,
        sourceTitle: null,
        completeness: 'empty',
        limitations: Array.from(new Set(inventoryWarnings.map(w => w.message))),
      },
      exercises: [],
      movementPatterns: { items: [], unclassifiedExerciseCount: 0 },
      muscleGroups: { items: [], unknownMuscleExerciseCount: 0 },
      observableVolume: buildObservableVolume('standalone', []),
      cardio: { activities: [], excludedPlannedOrSkippedCount: 0, sessionHeartRate: null },
      metcon: createEmptyMetconActivity(),
      equipment,
      contextualConditions,
      dataQuality: {
        isSourceComplete: true,
        missingVariantCount: 0,
        unclassifiedVariantCount: 0,
        invalidVariantCount: 0,
        unknownPatternExerciseCount: 0,
        unknownMuscleExerciseCount: 0,
        missingQuantitativeDataCount: 0,
        unclassifiedMetconPresent: false,
        legacyCardioWithoutStatus: false,
        warnings: inventoryWarnings,
      },
    };
    return { ...base, explanation: buildDeterministicExplanation(base) };
  }

  if (input.mode === 'executed') {
    const rawSession = input.session as unknown;
    const isValidSession =
      isPlainObject(rawSession) &&
      Array.isArray(rawSession.exerciseLogs) &&
      !Array.isArray(rawSession.superSets);

    if (!isValidSession) {
      const sourceWarnings: MetconContextWarning[] = [
        {
          code: 'invalid_or_missing_executed_source',
          message:
            'Fonte executed assente o non valida: atteso WorkoutSessionLog con exerciseLogs.',
        },
      ];
      const { equipment, inventoryWarnings } = buildEquipmentSummary(input.context, [], []);
      const combinedWarnings = [...sourceWarnings, ...inventoryWarnings];
      const base: Omit<MetconContextAnalysis, 'explanation'> = {
        identity: {
          mode: 'executed',
          sourceKind: 'invalid_source',
          sourceId: null,
          sourceTitle: null,
          completeness: 'incomplete',
          limitations: Array.from(new Set(combinedWarnings.map(w => w.message))),
        },
        exercises: [],
        movementPatterns: { items: [], unclassifiedExerciseCount: 0 },
        muscleGroups: { items: [], unknownMuscleExerciseCount: 0 },
        observableVolume: buildObservableVolume('executed', []),
        cardio: { activities: [], excludedPlannedOrSkippedCount: 0, sessionHeartRate: null },
        metcon: createEmptyMetconActivity(),
        equipment,
        contextualConditions: normalizeContextualConditions(input.context),
        dataQuality: {
          isSourceComplete: false,
          missingVariantCount: 0,
          unclassifiedVariantCount: 0,
          invalidVariantCount: 0,
          unknownPatternExerciseCount: 0,
          unknownMuscleExerciseCount: 0,
          missingQuantitativeDataCount: 0,
          unclassifiedMetconPresent: false,
          legacyCardioWithoutStatus: false,
          warnings: combinedWarnings,
        },
      };
      return { ...base, explanation: buildDeterministicExplanation(base) };
    }

    const session = input.session;
    const exercises = buildExecutedExercises(session, variantsById);
    const movementPatterns = aggregateMovementPatterns(exercises);
    const muscleGroups = aggregateMuscleGroups(exercises);
    const observableVolume = buildObservableVolume('executed', exercises);
    const cardioInfo = extractExecutedCardio(session);
    const metcon = extractExecutedMetcon(session);
    const { equipment, inventoryWarnings } = buildEquipmentSummary(
      input.context,
      exercises,
      cardioInfo.activities
    );
    const contextualConditions = normalizeContextualConditions(input.context, session);

    const { dataQuality, limitations } = buildWarningsAndQuality({
      exercises,
      unclassifiedPatternCount: movementPatterns.unclassifiedExerciseCount,
      unknownMuscleCount: muscleGroups.unknownMuscleExerciseCount,
      metcon,
      legacyCardioWithoutStatus: cardioInfo.legacyCardioWithoutStatus,
      hasIncompleteCardioMetrics: cardioInfo.hasIncompleteCardioMetrics,
      sourceWarnings: [],
      inventoryWarnings,
    });

    const hasAnyObservedActivity =
      exercises.length > 0 || cardioInfo.activities.length > 0 || metcon.present;
    const completeness: MetconAnalysisCompleteness = !hasAnyObservedActivity
      ? 'empty'
      : dataQuality.isSourceComplete
        ? 'complete'
        : 'partial';

    const base: Omit<MetconContextAnalysis, 'explanation'> = {
      identity: {
        mode: 'executed',
        sourceKind: 'workout_session_log',
        sourceId:
          typeof session.id === 'string' && session.id.trim().length > 0 ? session.id : null,
        sourceTitle:
          typeof session.routineTitle === 'string' && session.routineTitle.trim().length > 0
            ? session.routineTitle
            : null,
        completeness,
        limitations,
      },
      exercises,
      movementPatterns,
      muscleGroups,
      observableVolume,
      cardio: {
        activities: cardioInfo.activities,
        excludedPlannedOrSkippedCount: cardioInfo.excludedPlannedOrSkippedCount,
        sessionHeartRate: cardioInfo.sessionHeartRate,
      },
      metcon,
      equipment,
      contextualConditions,
      dataQuality,
    };

    return { ...base, explanation: buildDeterministicExplanation(base) };
  }

  // input.mode === 'planned'
  const rawRoutine = input.routine as unknown;
  const isValidRoutine =
    isPlainObject(rawRoutine) &&
    Array.isArray(rawRoutine.superSets) &&
    !Array.isArray(rawRoutine.exerciseLogs);

  if (!isValidRoutine) {
    const sourceWarnings: MetconContextWarning[] = [
      {
        code: 'invalid_or_missing_planned_source',
        message: 'Fonte planned assente o non valida: atteso WorkoutRoutine con superSets.',
      },
    ];
    const { equipment, inventoryWarnings } = buildEquipmentSummary(input.context, [], []);
    const combinedWarnings = [...sourceWarnings, ...inventoryWarnings];
    const base: Omit<MetconContextAnalysis, 'explanation'> = {
      identity: {
        mode: 'planned',
        sourceKind: 'invalid_source',
        sourceId: null,
        sourceTitle: null,
        completeness: 'incomplete',
        limitations: Array.from(new Set(combinedWarnings.map(w => w.message))),
      },
      exercises: [],
      movementPatterns: { items: [], unclassifiedExerciseCount: 0 },
      muscleGroups: { items: [], unknownMuscleExerciseCount: 0 },
      observableVolume: buildObservableVolume('planned', []),
      cardio: { activities: [], excludedPlannedOrSkippedCount: 0, sessionHeartRate: null },
      metcon: createEmptyMetconActivity(),
      equipment,
      contextualConditions: normalizeContextualConditions(input.context),
      dataQuality: {
        isSourceComplete: false,
        missingVariantCount: 0,
        unclassifiedVariantCount: 0,
        invalidVariantCount: 0,
        unknownPatternExerciseCount: 0,
        unknownMuscleExerciseCount: 0,
        missingQuantitativeDataCount: 0,
        unclassifiedMetconPresent: false,
        legacyCardioWithoutStatus: false,
        warnings: combinedWarnings,
      },
    };
    return { ...base, explanation: buildDeterministicExplanation(base) };
  }

  const routine = input.routine;
  const exercises = buildPlannedExercises(routine, variantsById);
  const movementPatterns = aggregateMovementPatterns(exercises);
  const muscleGroups = aggregateMuscleGroups(exercises);
  const observableVolume = buildObservableVolume('planned', exercises);
  const plannedCardio = extractPlannedCardio(routine);
  const metcon = extractPlannedMetcon(routine);
  const { equipment, inventoryWarnings } = buildEquipmentSummary(
    input.context,
    exercises,
    plannedCardio
  );
  const contextualConditions = normalizeContextualConditions(input.context);

  const { dataQuality, limitations } = buildWarningsAndQuality({
    exercises,
    unclassifiedPatternCount: movementPatterns.unclassifiedExerciseCount,
    unknownMuscleCount: muscleGroups.unknownMuscleExerciseCount,
    metcon,
    legacyCardioWithoutStatus: false,
    hasIncompleteCardioMetrics: plannedCardio.some(c => c.hasIncompleteMetrics),
    sourceWarnings: [],
    inventoryWarnings,
  });

  const hasAnyPlannedItem =
    exercises.length > 0 || plannedCardio.length > 0 || metcon.present;
  const completeness: MetconAnalysisCompleteness = !hasAnyPlannedItem
    ? 'empty'
    : dataQuality.isSourceComplete
      ? 'complete'
      : 'partial';

  const base: Omit<MetconContextAnalysis, 'explanation'> = {
    identity: {
      mode: 'planned',
      sourceKind: 'workout_routine',
      sourceId:
        typeof routine.id === 'string' && routine.id.trim().length > 0 ? routine.id : null,
      sourceTitle:
        typeof routine.title === 'string' && routine.title.trim().length > 0
          ? routine.title
          : null,
      completeness,
      limitations,
    },
    exercises,
    movementPatterns,
    muscleGroups,
    observableVolume,
    cardio: {
      activities: plannedCardio,
      excludedPlannedOrSkippedCount: 0,
      sessionHeartRate: null,
    },
    metcon,
    equipment,
    contextualConditions,
    dataQuality,
  };

  return { ...base, explanation: buildDeterministicExplanation(base) };
}
