import type {
  ActivityExecutionStatus,
  CardioMode,
  EquipmentType,
  ExerciseVariant,
  MetconConfig,
  MetconEnvironmentRequirement,
  MetconEquipmentToken,
  MetconExerciseMetadata,
  MetconInventoryAvailabilityState,
  MetconInventoryPresetId,
  MetconSnapshotCategory,
  MetconSnapshotClassificationStatus,
  MetconUserInventory,
  MovementPattern,
  MuscleGroup,
  ResolvedMetconMovementSemanticSnapshot,
  WorkoutRoutine,
  WorkoutSessionLog,
} from './workout';

export type MetconContextMode = 'standalone' | 'executed' | 'planned';

export interface MetconObservableContext {
  playedVolleyballFriday?: boolean;
  inventory?: MetconUserInventory;
  availableEquipment?: MetconEquipmentToken[];
  availableEnvironment?: MetconEnvironmentRequirement[];
  declaredLimitations?: string[];
  notes?: string[];
}

export type MetconContextInput =
  | {
      mode: 'standalone';
      context?: MetconObservableContext;
    }
  | {
      mode: 'executed';
      session: WorkoutSessionLog;
      context?: MetconObservableContext;
    }
  | {
      mode: 'planned';
      routine: WorkoutRoutine;
      context?: MetconObservableContext;
    };

export type MetconAnalysisSourceKind =
  | 'none'
  | 'workout_session_log'
  | 'workout_routine'
  | 'invalid_source';

export type MetconAnalysisCompleteness = 'complete' | 'partial' | 'empty' | 'incomplete';

export type VariantClassificationState =
  | 'classified'
  | 'unclassified_custom'
  | 'missing_variant'
  | 'invalid_classification';

export type AnalyzedExerciseUnit = ExerciseVariant['defaultUnit'] | 'unknown';

export interface AnalyzedContextExercise {
  status: 'executed' | 'planned';
  variantId: string | null;
  name: string;
  classificationState: VariantClassificationState;
  isArchivedVariant: boolean;
  isAutoEligibleForMetcon: boolean;
  primaryPattern: MovementPattern | null;
  secondaryPatterns: MovementPattern[];
  primaryMuscleGroup: MuscleGroup | null;
  secondaryMuscles: MuscleGroup[];
  metconMetadata: MetconExerciseMetadata | null;
  equipment: EquipmentType | null;
  unit: AnalyzedExerciseUnit;
  setsCompleted: number | null;
  setsPlanned: number | null;
  totalReps: number | null;
  totalSeconds: number | null;
  totalMeters: number | null;
  totalCalories: number | null;
  maxLoad: number | null;
  tonnage: number | null;
  hasMissingQuantitativeData: boolean;
}

export interface MovementPatternContextSummary {
  pattern: MovementPattern;
  exerciseCount: number;
  primaryExerciseCount: number;
  secondaryExerciseCount: number;
  completedSets: number;
  plannedSets: number;
  primaryCompletedSets: number;
  secondaryCompletedSets: number;
  primaryPlannedSets: number;
  secondaryPlannedSets: number;
}

export interface HomogeneousVolumeBucket {
  setsCompleted: number;
  setsPlanned: number;
  repsExecuted: number | null;
  repsPlanned: number | null;
  loadKgTonnage: number | null;
  loadKgPerSideTonnage: number | null;
  secondsExecuted: number | null;
  secondsPlanned: number | null;
  metersExecuted: number | null;
  caloriesExecuted: number | null;
}

export interface MuscleGroupContextSummary {
  muscleGroup: MuscleGroup;
  exerciseCount: number;
  primaryExerciseCount: number;
  secondaryExerciseCount: number;
  primaryCompletedSets: number;
  secondaryCompletedSets: number;
  primaryPlannedSets: number;
  secondaryPlannedSets: number;
  primaryVolume: HomogeneousVolumeBucket;
  secondaryVolume: HomogeneousVolumeBucket;
}

export interface AnalyzedCardioActivity {
  status: 'started' | 'completed' | 'planned';
  statusSource: 'explicit' | 'legacy_fallback';
  sourceKind: 'session_live_state' | 'session_cardio_log' | 'routine_cardio';
  equipment: string | null;
  title: string | null;
  mode: CardioMode | null;
  actualDurationMin: number | null;
  actualDurationSec: number | null;
  targetDurationMin: number | null;
  actualDistanceMeters: number | null;
  targetDistanceMeters: number | null;
  actualCaloriesKcal: number | null;
  targetCaloriesKcal: number | null;
  intervalsCompleted: number | null;
  totalIntervals: number | null;
  hasIncompleteMetrics: boolean;
}

export interface SessionHeartRateSummary {
  avgBpm: number | null;
  maxBpm: number | null;
  minBpm: number | null;
  samplesCount: number;
}

export interface PlannedMetconMovementRef {
  name: string;
  repsOrDist: string;
  variantId: string | null;
}

export interface AnalyzedMetconMovement {
  name: string;
  repsOrDist: string;
  variantId: string | null;
  snapshotStatus: MetconSnapshotClassificationStatus;
  snapshotCategory: MetconSnapshotCategory;
  semantics: ResolvedMetconMovementSemanticSnapshot | null;
  snapshotError?: string;
}

export interface MetconSemanticClassificationSummary {
  total: number;
  resolvedCount: number;
  unresolvedCount: number;
  legacyMissingCount: number;
  invalidCount: number;
}

export type MetconActivitySemanticStatus =
  | 'classified'
  | 'partial'
  | 'unresolved'
  | 'legacy_missing'
  | 'invalid'
  | 'not_applicable';

export interface AnalyzedMetconActivity {
  present: boolean;
  executionState: 'executed' | 'planned' | 'none';
  executionStatus: ActivityExecutionStatus | null;
  semanticClassificationStatus: MetconActivitySemanticStatus;
  classificationSummary: MetconSemanticClassificationSummary;
  movements: AnalyzedMetconMovement[];
  title: string | null;
  type: MetconConfig['type'] | null;
  movementsCount: number;
  roundsCompleted: number | null;
  partialReps: number | null;
  elapsedTimeSec: number | null;
  targetRounds: number | null;
  timeCapSec: number | null;
  plannedMovements: PlannedMetconMovementRef[];
}

export type MetconContextWarningCode =
  | 'invalid_or_missing_executed_source'
  | 'invalid_or_missing_planned_source'
  | 'missing_variant_association'
  | 'unclassified_custom_variant'
  | 'invalid_variant_classification'
  | 'archived_variant_referenced'
  | 'missing_quantitative_data'
  | 'metcon_unresolved_snapshot'
  | 'metcon_legacy_missing_snapshot'
  | 'metcon_invalid_snapshot'
  | 'legacy_cardio_without_execution_status'
  | 'incomplete_cardio_metrics'
  | 'invalid_inventory_equipment_token'
  | 'invalid_inventory_environment_token'
  | 'incomplete_direct_inventory_declaration'
  | 'inventory_direct_input_conflict'
  | 'invalid_inventory_structure';

export interface MetconContextWarning {
  code: MetconContextWarningCode;
  message: string;
  referenceId?: string;
}

export interface MetconContextAnalysis {
  identity: {
    mode: MetconContextMode;
    sourceKind: MetconAnalysisSourceKind;
    sourceId: string | null;
    sourceTitle: string | null;
    completeness: MetconAnalysisCompleteness;
    limitations: string[];
  };
  exercises: AnalyzedContextExercise[];
  movementPatterns: {
    items: MovementPatternContextSummary[];
    unclassifiedExerciseCount: number;
  };
  muscleGroups: {
    items: MuscleGroupContextSummary[];
    unknownMuscleExerciseCount: number;
  };
  observableVolume: {
    setsCompleted: number | null;
    setsPlanned: number | null;
    repsByUnit: {
      kg: number | null;
      kg_lato: number | null;
      ripetizioni: number | null;
      unknown: number | null;
    };
    plannedRepsByUnit: {
      kg: number | null;
      kg_lato: number | null;
      ripetizioni: number | null;
      unknown: number | null;
    };
    loadByUnit: {
      kgTonnage: number | null;
      kgMax: number | null;
      kgPerSideTonnage: number | null;
      kgPerSideMax: number | null;
    };
    secondsExecuted: number | null;
    secondsPlanned: number | null;
    metersExecuted: number | null;
    caloriesExecuted: number | null;
  };
  cardio: {
    activities: AnalyzedCardioActivity[];
    excludedPlannedOrSkippedCount: number;
    sessionHeartRate: SessionHeartRateSummary | null;
  };
  metcon: AnalyzedMetconActivity;
  equipment: {
    availabilityState: MetconInventoryAvailabilityState;
    declaredAvailable: MetconEquipmentToken[] | null;
    environmentAvailable: MetconEnvironmentRequirement[] | null;
    presetId: MetconInventoryPresetId | null;
    isCustomized: boolean;
    usedInContext: EquipmentType[];
    unknownEquipmentExerciseCount: number;
  };
  contextualConditions: {
    playedVolleyballFriday: boolean | null;
    fatigueAdjustmentsApplied: boolean | null;
    declaredLimitations: string[];
    notes: string[];
  };
  dataQuality: {
    isSourceComplete: boolean;
    missingVariantCount: number;
    unclassifiedVariantCount: number;
    invalidVariantCount: number;
    unknownPatternExerciseCount: number;
    unknownMuscleExerciseCount: number;
    missingQuantitativeDataCount: number;
    unclassifiedMetconPresent: boolean;
    legacyCardioWithoutStatus: boolean;
    warnings: MetconContextWarning[];
  };
  explanation: string;
}
