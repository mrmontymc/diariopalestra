import type {
  AnalyzedMetconMovement,
  MetconContextAnalysis,
  MetconContextMode,
  MetconContextWarning,
} from '../types/metconContext';
import type {
  MetconBridgedCardioActivity,
  MetconBridgedContextualConditions,
  MetconBridgedDataQuality,
  MetconBridgedEquipmentContext,
  MetconBridgedExercisesSummary,
  MetconBridgedMetconSummary,
  MetconBridgedMovementExposure,
  MetconBridgedMuscleExposure,
  MetconBridgedPatternExposure,
  MetconBridgedVolumeSummary,
  MetconEngineContext,
  MetconEngineDiagnostic,
} from '../types/metconEngine';
import {
  VALID_JOINT_IMPACT_SET,
  VALID_METCON_FORMAT_SET,
  VALID_METCON_RESTRICTION_SET,
  VALID_MOVEMENT_PATTERN_SET,
  VALID_MUSCLE_GROUP_SET,
  VALID_STRESS_LOAD_SET,
  VALID_TECHNICAL_COMPLEXITY_SET,
} from './metconCatalog';

const VALID_MODES = new Set<MetconContextMode>(['standalone', 'executed', 'planned']);
const VALID_SOURCE_KINDS = new Set<string>([
  'none',
  'workout_session_log',
  'workout_routine',
  'invalid_source',
]);
const VALID_COMPLETENESS_STATES = new Set<string>([
  'complete',
  'partial',
  'empty',
  'incomplete',
]);
const VALID_EXERCISE_STATUSES = new Set<string>(['executed', 'planned']);
const VALID_CLASSIFICATION_STATES = new Set<string>([
  'classified',
  'unclassified_custom',
  'missing_variant',
  'invalid_classification',
]);
const VALID_CARDIO_STATUSES = new Set<string>(['started', 'completed', 'planned']);
const VALID_CARDIO_MODES = new Set<string>(['steady', 'intervals']);
const VALID_METCON_EXEC_STATES = new Set<string>(['executed', 'planned', 'none']);
const VALID_ACTIVITY_EXEC_STATUSES = new Set<string>([
  'planned',
  'started',
  'completed',
  'skipped',
]);
const VALID_METCON_SEMANTIC_STATUSES = new Set<string>([
  'classified',
  'partial',
  'unresolved',
  'legacy_missing',
  'invalid',
  'not_applicable',
]);
const VALID_SNAPSHOT_STATUSES = new Set<string>([
  'resolved',
  'unresolved',
  'legacy_missing',
  'invalid',
]);
const VALID_SNAPSHOT_CATEGORIES = new Set<string>(['S1-R', 'S1-U', 'S2', 'S3']);
const VALID_AVAILABILITY_STATES = new Set<string>(['specified', 'unspecified']);
const VALID_PRESET_IDS = new Set<string>([
  'bodyweight_only',
  'home_gym_essential',
  'full_gym',
  'custom',
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function compareAsciiStrings(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (!Object.isFrozen(value)) {
    Object.freeze(value);
  }
  for (const key of Object.keys(value as Record<string, unknown>)) {
    const child = (value as Record<string, unknown>)[key];
    if (child !== null && typeof child === 'object') {
      deepFreeze(child);
    }
  }
  return value;
}

function toNullableNumber(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return null;
  }
  return value;
}

function normalizeLimitations(raw: unknown): readonly string[] {
  if (!Array.isArray(raw)) return [];
  const set = new Set<string>();
  for (const entry of raw) {
    if (typeof entry === 'string' && entry.trim().length > 0) {
      set.add(entry.trim().toLowerCase());
    }
  }
  return Array.from(set).sort(compareAsciiStrings);
}

function cloneWarnings(raw: unknown): readonly MetconContextWarning[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(isPlainObject)
    .filter(w => typeof w.code === 'string' && typeof w.message === 'string')
    .map(w => ({
      code: w.code as MetconContextWarning['code'],
      message: w.message as string,
      ...(typeof w.referenceId === 'string' ? { referenceId: w.referenceId } : {}),
    }));
}

function emptyContextualConditions(): MetconBridgedContextualConditions {
  return {
    playedVolleyballFriday: null,
    fatigueAdjustmentsApplied: null,
    declaredLimitations: [],
    hasFreeTextNotes: false,
  };
}

function emptyDataQuality(isSourceComplete = false): MetconBridgedDataQuality {
  return {
    isSourceComplete,
    warnings: [],
    hasIncompleteOrUnresolvedSnapshots: false,
    hasUnclassifiedExercises: false,
    hasMissingQuantitativeData: false,
    legacyCardioWithoutStatus: false,
  };
}

/**
 * Translates an analyzed METCON movement while strictly preserving S1-R / S1-U / S2 / S3.
 * Semantics are ONLY forwarded for valid resolved snapshots (S1-R).
 * S1-U, S2, and S3 never fall back to catalog lookups, variantId, or free-text names.
 */
function bridgeMetconMovement(
  movement: AnalyzedMetconMovement
): MetconBridgedMovementExposure {
  const isResolvedS1R =
    movement.snapshotCategory === 'S1-R' &&
    movement.snapshotStatus === 'resolved' &&
    movement.semantics !== null &&
    isPlainObject(movement.semantics) &&
    movement.semantics.variantResolved === true;

  if (isResolvedS1R && movement.semantics) {
    const sem = movement.semantics;
    return {
      name: movement.name,
      repsOrDist: movement.repsOrDist,
      variantId: movement.variantId ?? null,
      snapshotStatus: movement.snapshotStatus,
      snapshotCategory: movement.snapshotCategory,
      primaryPattern: sem.primaryPattern ?? null,
      secondaryPatterns: Array.isArray(sem.secondaryPatterns)
        ? Array.from(new Set(sem.secondaryPatterns)).sort(compareAsciiStrings)
        : [],
      primaryMuscleGroup: sem.primaryMuscleGroup ?? null,
      secondaryMuscles: Array.isArray(sem.secondaryMuscles)
        ? Array.from(new Set(sem.secondaryMuscles)).sort(compareAsciiStrings)
        : [],
      jointImpact: sem.jointImpact ?? null,
      lumbarLoad: sem.lumbarLoad ?? null,
      axialLoad: sem.axialLoad ?? null,
      technicalComplexity: sem.technicalComplexity ?? null,
      eligibilityRestrictions: Array.isArray(sem.eligibilityRestrictions)
        ? Array.from(new Set(sem.eligibilityRestrictions)).sort(compareAsciiStrings)
        : [],
      isBodyweight: typeof sem.isBodyweight === 'boolean' ? sem.isBodyweight : null,
      isCardio: typeof sem.isCardio === 'boolean' ? sem.isCardio : null,
      snapshotError: null,
    };
  }

  return {
    name: movement.name,
    repsOrDist: movement.repsOrDist,
    variantId: movement.variantId ?? null,
    snapshotStatus: movement.snapshotStatus,
    snapshotCategory: movement.snapshotCategory,
    primaryPattern: null,
    secondaryPatterns: [],
    primaryMuscleGroup: null,
    secondaryMuscles: [],
    jointImpact: null,
    lumbarLoad: null,
    axialLoad: null,
    technicalComplexity: null,
    eligibilityRestrictions: [],
    isBodyweight: null,
    isCardio: null,
    snapshotError:
      movement.snapshotCategory === 'S3' && typeof movement.snapshotError === 'string'
        ? movement.snapshotError
        : null,
  };
}

function bridgeVolumeSummary(
  mode: MetconContextMode,
  rawVolume: MetconContextAnalysis['observableVolume']
): MetconBridgedVolumeSummary {
  const isExecuted = mode === 'executed';
  const isPlanned = mode === 'planned';

  return {
    setsCompleted: isExecuted ? toNullableNumber(rawVolume.setsCompleted) : null,
    setsPlanned: isPlanned ? toNullableNumber(rawVolume.setsPlanned) : null,
    repsByUnitExecuted: {
      kg: isExecuted ? toNullableNumber(rawVolume.repsByUnit?.kg) : null,
      kg_lato: isExecuted ? toNullableNumber(rawVolume.repsByUnit?.kg_lato) : null,
      ripetizioni: isExecuted
        ? toNullableNumber(rawVolume.repsByUnit?.ripetizioni)
        : null,
      unknown: isExecuted ? toNullableNumber(rawVolume.repsByUnit?.unknown) : null,
    },
    repsByUnitPlanned: {
      kg: isPlanned ? toNullableNumber(rawVolume.plannedRepsByUnit?.kg) : null,
      kg_lato: isPlanned
        ? toNullableNumber(rawVolume.plannedRepsByUnit?.kg_lato)
        : null,
      ripetizioni: isPlanned
        ? toNullableNumber(rawVolume.plannedRepsByUnit?.ripetizioni)
        : null,
      unknown: isPlanned
        ? toNullableNumber(rawVolume.plannedRepsByUnit?.unknown)
        : null,
    },
    loadByUnit: {
      kgTonnage: isExecuted ? toNullableNumber(rawVolume.loadByUnit?.kgTonnage) : null,
      kgMax: isExecuted ? toNullableNumber(rawVolume.loadByUnit?.kgMax) : null,
      kgPerSideTonnage: isExecuted
        ? toNullableNumber(rawVolume.loadByUnit?.kgPerSideTonnage)
        : null,
      kgPerSideMax: isExecuted
        ? toNullableNumber(rawVolume.loadByUnit?.kgPerSideMax)
        : null,
    },
    secondsExecuted: isExecuted ? toNullableNumber(rawVolume.secondsExecuted) : null,
    secondsPlanned: isPlanned ? toNullableNumber(rawVolume.secondsPlanned) : null,
    metersExecuted: isExecuted ? toNullableNumber(rawVolume.metersExecuted) : null,
    caloriesExecuted: isExecuted ? toNullableNumber(rawVolume.caloriesExecuted) : null,
  };
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNullableFiniteNumber(value: unknown): value is number | null {
  return value === null || isFiniteNumber(value);
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function isNullableBoolean(value: unknown): value is boolean | null {
  return value === null || typeof value === 'boolean';
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(entry => typeof entry === 'string');
}

function isOptionalString(value: unknown): value is string | undefined {
  return value === undefined || typeof value === 'string';
}

function isValidUnitRepsBucket(value: unknown): boolean {
  return (
    isPlainObject(value) &&
    isNullableFiniteNumber(value.kg) &&
    isNullableFiniteNumber(value.kg_lato) &&
    isNullableFiniteNumber(value.ripetizioni) &&
    isNullableFiniteNumber(value.unknown)
  );
}

function isValidHomogeneousVolumeBucket(value: unknown): boolean {
  return (
    isPlainObject(value) &&
    isFiniteNumber(value.setsCompleted) &&
    isFiniteNumber(value.setsPlanned) &&
    isNullableFiniteNumber(value.repsExecuted) &&
    isNullableFiniteNumber(value.repsPlanned) &&
    isNullableFiniteNumber(value.loadKgTonnage) &&
    isNullableFiniteNumber(value.loadKgPerSideTonnage) &&
    isNullableFiniteNumber(value.secondsExecuted) &&
    isNullableFiniteNumber(value.secondsPlanned) &&
    isNullableFiniteNumber(value.metersExecuted) &&
    isNullableFiniteNumber(value.caloriesExecuted)
  );
}

function isValidIdentity(value: unknown): boolean {
  return (
    isPlainObject(value) &&
    typeof value.mode === 'string' &&
    VALID_MODES.has(value.mode as MetconContextMode) &&
    typeof value.sourceKind === 'string' &&
    VALID_SOURCE_KINDS.has(value.sourceKind) &&
    isNullableString(value.sourceId) &&
    isNullableString(value.sourceTitle) &&
    typeof value.completeness === 'string' &&
    VALID_COMPLETENESS_STATES.has(value.completeness) &&
    isStringArray(value.limitations)
  );
}

function isValidAnalyzedExercise(value: unknown): boolean {
  return (
    isPlainObject(value) &&
    typeof value.status === 'string' &&
    VALID_EXERCISE_STATUSES.has(value.status) &&
    isNullableString(value.variantId) &&
    typeof value.name === 'string' &&
    typeof value.classificationState === 'string' &&
    VALID_CLASSIFICATION_STATES.has(value.classificationState) &&
    typeof value.isArchivedVariant === 'boolean' &&
    typeof value.isAutoEligibleForMetcon === 'boolean' &&
    typeof value.hasMissingQuantitativeData === 'boolean'
  );
}

function isValidPatternSummary(value: unknown): boolean {
  return (
    isPlainObject(value) &&
    typeof value.pattern === 'string' &&
    VALID_MOVEMENT_PATTERN_SET.has(value.pattern as never) &&
    isFiniteNumber(value.exerciseCount) &&
    isFiniteNumber(value.primaryExerciseCount) &&
    isFiniteNumber(value.secondaryExerciseCount) &&
    isFiniteNumber(value.completedSets) &&
    isFiniteNumber(value.plannedSets) &&
    isFiniteNumber(value.primaryCompletedSets) &&
    isFiniteNumber(value.secondaryCompletedSets) &&
    isFiniteNumber(value.primaryPlannedSets) &&
    isFiniteNumber(value.secondaryPlannedSets)
  );
}

function isValidMuscleSummary(value: unknown): boolean {
  return (
    isPlainObject(value) &&
    typeof value.muscleGroup === 'string' &&
    VALID_MUSCLE_GROUP_SET.has(value.muscleGroup as never) &&
    isFiniteNumber(value.exerciseCount) &&
    isFiniteNumber(value.primaryExerciseCount) &&
    isFiniteNumber(value.secondaryExerciseCount) &&
    isFiniteNumber(value.primaryCompletedSets) &&
    isFiniteNumber(value.secondaryCompletedSets) &&
    isFiniteNumber(value.primaryPlannedSets) &&
    isFiniteNumber(value.secondaryPlannedSets) &&
    isValidHomogeneousVolumeBucket(value.primaryVolume) &&
    isValidHomogeneousVolumeBucket(value.secondaryVolume)
  );
}

function isValidObservableVolume(value: unknown): boolean {
  return (
    isPlainObject(value) &&
    isNullableFiniteNumber(value.setsCompleted) &&
    isNullableFiniteNumber(value.setsPlanned) &&
    isValidUnitRepsBucket(value.repsByUnit) &&
    isValidUnitRepsBucket(value.plannedRepsByUnit) &&
    isPlainObject(value.loadByUnit) &&
    isNullableFiniteNumber(value.loadByUnit.kgTonnage) &&
    isNullableFiniteNumber(value.loadByUnit.kgMax) &&
    isNullableFiniteNumber(value.loadByUnit.kgPerSideTonnage) &&
    isNullableFiniteNumber(value.loadByUnit.kgPerSideMax) &&
    isNullableFiniteNumber(value.secondsExecuted) &&
    isNullableFiniteNumber(value.secondsPlanned) &&
    isNullableFiniteNumber(value.metersExecuted) &&
    isNullableFiniteNumber(value.caloriesExecuted)
  );
}

function isValidCardioActivity(value: unknown): boolean {
  return (
    isPlainObject(value) &&
    typeof value.status === 'string' &&
    VALID_CARDIO_STATUSES.has(value.status) &&
    isNullableString(value.equipment) &&
    (value.mode === null ||
      (typeof value.mode === 'string' && VALID_CARDIO_MODES.has(value.mode))) &&
    isNullableFiniteNumber(value.actualDurationMin) &&
    isNullableFiniteNumber(value.actualDurationSec) &&
    isNullableFiniteNumber(value.targetDurationMin) &&
    isNullableFiniteNumber(value.actualDistanceMeters) &&
    isNullableFiniteNumber(value.targetDistanceMeters) &&
    isNullableFiniteNumber(value.actualCaloriesKcal) &&
    isNullableFiniteNumber(value.targetCaloriesKcal) &&
    typeof value.hasIncompleteMetrics === 'boolean'
  );
}

function isValidSessionHeartRate(value: unknown): boolean {
  if (value === null) return true;
  return (
    isPlainObject(value) &&
    isNullableFiniteNumber(value.avgBpm) &&
    isNullableFiniteNumber(value.maxBpm) &&
    isNullableFiniteNumber(value.minBpm) &&
    isFiniteNumber(value.samplesCount)
  );
}

function isValidMetconSemantics(value: unknown): boolean {
  if (!isPlainObject(value)) return false;
  if (value.variantResolved !== true) return false;
  if (
    value.primaryPattern !== undefined &&
    (typeof value.primaryPattern !== 'string' ||
      !VALID_MOVEMENT_PATTERN_SET.has(value.primaryPattern as never))
  ) {
    return false;
  }
  if (
    value.secondaryPatterns !== undefined &&
    (!Array.isArray(value.secondaryPatterns) ||
      !value.secondaryPatterns.every(
        p => typeof p === 'string' && VALID_MOVEMENT_PATTERN_SET.has(p as never)
      ))
  ) {
    return false;
  }
  if (
    value.primaryMuscleGroup !== undefined &&
    (typeof value.primaryMuscleGroup !== 'string' ||
      !VALID_MUSCLE_GROUP_SET.has(value.primaryMuscleGroup as never))
  ) {
    return false;
  }
  if (
    value.secondaryMuscles !== undefined &&
    (!Array.isArray(value.secondaryMuscles) ||
      !value.secondaryMuscles.every(
        m => typeof m === 'string' && VALID_MUSCLE_GROUP_SET.has(m as never)
      ))
  ) {
    return false;
  }
  if (
    value.jointImpact !== undefined &&
    (typeof value.jointImpact !== 'string' ||
      !VALID_JOINT_IMPACT_SET.has(value.jointImpact as never))
  ) {
    return false;
  }
  if (
    value.lumbarLoad !== undefined &&
    (typeof value.lumbarLoad !== 'string' ||
      !VALID_STRESS_LOAD_SET.has(value.lumbarLoad as never))
  ) {
    return false;
  }
  if (
    value.axialLoad !== undefined &&
    (typeof value.axialLoad !== 'string' ||
      !VALID_STRESS_LOAD_SET.has(value.axialLoad as never))
  ) {
    return false;
  }
  if (
    value.technicalComplexity !== undefined &&
    (typeof value.technicalComplexity !== 'string' ||
      !VALID_TECHNICAL_COMPLEXITY_SET.has(value.technicalComplexity as never))
  ) {
    return false;
  }
  if (
    value.eligibilityRestrictions !== undefined &&
    (!Array.isArray(value.eligibilityRestrictions) ||
      !value.eligibilityRestrictions.every(
        r => typeof r === 'string' && VALID_METCON_RESTRICTION_SET.has(r as never)
      ))
  ) {
    return false;
  }
  if (value.isBodyweight !== undefined && typeof value.isBodyweight !== 'boolean') {
    return false;
  }
  if (value.isCardio !== undefined && typeof value.isCardio !== 'boolean') {
    return false;
  }
  return true;
}

function isValidMetconMovement(value: unknown): boolean {
  if (!isPlainObject(value)) return false;
  if (typeof value.name !== 'string') return false;
  if (typeof value.repsOrDist !== 'string') return false;
  if (!isNullableString(value.variantId)) return false;
  if (
    typeof value.snapshotStatus !== 'string' ||
    !VALID_SNAPSHOT_STATUSES.has(value.snapshotStatus)
  ) {
    return false;
  }
  if (
    typeof value.snapshotCategory !== 'string' ||
    !VALID_SNAPSHOT_CATEGORIES.has(value.snapshotCategory)
  ) {
    return false;
  }
  if (!isOptionalString(value.snapshotError)) return false;
  if (value.semantics === null) {
    return true;
  }
  return isValidMetconSemantics(value.semantics);
}

function isValidMetconSection(value: unknown): boolean {
  return (
    isPlainObject(value) &&
    typeof value.present === 'boolean' &&
    typeof value.executionState === 'string' &&
    VALID_METCON_EXEC_STATES.has(value.executionState) &&
    (value.executionStatus === null ||
      (typeof value.executionStatus === 'string' &&
        VALID_ACTIVITY_EXEC_STATUSES.has(value.executionStatus))) &&
    typeof value.semanticClassificationStatus === 'string' &&
    VALID_METCON_SEMANTIC_STATUSES.has(value.semanticClassificationStatus) &&
    isPlainObject(value.classificationSummary) &&
    isFiniteNumber(value.classificationSummary.total) &&
    isFiniteNumber(value.classificationSummary.resolvedCount) &&
    isFiniteNumber(value.classificationSummary.unresolvedCount) &&
    isFiniteNumber(value.classificationSummary.legacyMissingCount) &&
    isFiniteNumber(value.classificationSummary.invalidCount) &&
    Array.isArray(value.movements) &&
    value.movements.every(isValidMetconMovement) &&
    isNullableString(value.title) &&
    (value.type === null ||
      (typeof value.type === 'string' && VALID_METCON_FORMAT_SET.has(value.type as never))) &&
    isFiniteNumber(value.movementsCount) &&
    isNullableFiniteNumber(value.roundsCompleted) &&
    isNullableFiniteNumber(value.partialReps) &&
    isNullableFiniteNumber(value.elapsedTimeSec) &&
    isNullableFiniteNumber(value.targetRounds) &&
    isNullableFiniteNumber(value.timeCapSec)
  );
}

function isValidEquipmentSection(value: unknown): boolean {
  return (
    isPlainObject(value) &&
    typeof value.availabilityState === 'string' &&
    VALID_AVAILABILITY_STATES.has(value.availabilityState) &&
    (value.declaredAvailable === null || isStringArray(value.declaredAvailable)) &&
    (value.environmentAvailable === null || isStringArray(value.environmentAvailable)) &&
    (value.presetId === null ||
      (typeof value.presetId === 'string' && VALID_PRESET_IDS.has(value.presetId))) &&
    typeof value.isCustomized === 'boolean' &&
    isStringArray(value.usedInContext) &&
    isFiniteNumber(value.unknownEquipmentExerciseCount)
  );
}

function isValidContextualConditionsSection(value: unknown): boolean {
  return (
    isPlainObject(value) &&
    isNullableBoolean(value.playedVolleyballFriday) &&
    isNullableBoolean(value.fatigueAdjustmentsApplied) &&
    isStringArray(value.declaredLimitations) &&
    isStringArray(value.notes)
  );
}

function isValidDataQualityWarning(value: unknown): boolean {
  return (
    isPlainObject(value) &&
    typeof value.code === 'string' &&
    typeof value.message === 'string' &&
    isOptionalString(value.referenceId)
  );
}

function isValidDataQualitySection(value: unknown): boolean {
  return (
    isPlainObject(value) &&
    typeof value.isSourceComplete === 'boolean' &&
    isFiniteNumber(value.missingQuantitativeDataCount) &&
    typeof value.legacyCardioWithoutStatus === 'boolean' &&
    Array.isArray(value.warnings) &&
    value.warnings.every(isValidDataQualityWarning)
  );
}

function isValidContextAnalysisShape(
  value: unknown
): value is MetconContextAnalysis {
  if (!isPlainObject(value)) return false;
  if (!isValidIdentity(value.identity)) return false;
  if (!Array.isArray(value.exercises) || !value.exercises.every(isValidAnalyzedExercise)) {
    return false;
  }
  if (
    !isPlainObject(value.movementPatterns) ||
    !isFiniteNumber(value.movementPatterns.unclassifiedExerciseCount) ||
    !Array.isArray(value.movementPatterns.items) ||
    !value.movementPatterns.items.every(isValidPatternSummary)
  ) {
    return false;
  }
  if (
    !isPlainObject(value.muscleGroups) ||
    !isFiniteNumber(value.muscleGroups.unknownMuscleExerciseCount) ||
    !Array.isArray(value.muscleGroups.items) ||
    !value.muscleGroups.items.every(isValidMuscleSummary)
  ) {
    return false;
  }
  if (!isValidObservableVolume(value.observableVolume)) return false;
  if (
    !isPlainObject(value.cardio) ||
    !isFiniteNumber(value.cardio.excludedPlannedOrSkippedCount) ||
    !isValidSessionHeartRate(value.cardio.sessionHeartRate) ||
    !Array.isArray(value.cardio.activities) ||
    !value.cardio.activities.every(isValidCardioActivity)
  ) {
    return false;
  }
  if (!isValidMetconSection(value.metcon)) return false;
  if (!isValidEquipmentSection(value.equipment)) return false;
  if (!isValidContextualConditionsSection(value.contextualConditions)) return false;
  if (!isValidDataQualitySection(value.dataQuality)) return false;
  return true;
}

/**
 * Pure ContextBridge translating a pre-computed `MetconContextAnalysis` into
 * the canonical `MetconEngineContext`.
 *
 * Guarantees:
 * - Never calls `analyzeMetconContext` or queries the exercise catalog.
 * - Never reconstructs semantic snapshots (preserves S1-R / S1-U / S2 / S3 strictly).
 * - Never reads `explanation` or parses free-text `notes`.
 * - Rejects mode mismatches without falling back to `standalone` or leaking exposures.
 * - Preserves `null` vs explicit `0` and `kg` vs `kg_lato` separation.
 * - Never mutates or freezes caller-owned input objects.
 */
export function bridgeMetconContextAnalysis(params: {
  requestedMode: MetconContextMode;
  contextAnalysis?: MetconContextAnalysis | null;
}): MetconEngineContext {
  const { requestedMode, contextAnalysis } = params;
  const diagnostics: MetconEngineDiagnostic[] = [];

  if (contextAnalysis === undefined || contextAnalysis === null) {
    diagnostics.push({
      code: 'context_analysis_missing',
      severity: requestedMode === 'standalone' ? 'info' : 'warning',
      field: 'contextAnalysis',
      message:
        requestedMode === 'standalone'
          ? 'Nessuna analisi contestuale fornita in modalità standalone: nessun lavoro pregresso attribuito.'
          : `Analisi contestuale assente per la modalità "${requestedMode}": dati di contesto non disponibili.`,
    });

    return deepFreeze({
      status: 'missing_analysis',
      requestedMode,
      sourceMode: null,
      sourceKind: requestedMode === 'standalone' ? 'none' : null,
      sourceId: null,
      sourceTitle: null,
      completeness: 'missing',
      hasObservablePriorWork: requestedMode === 'standalone' ? false : null,
      exercisesSummary: null,
      patternExposures: [],
      muscleExposures: [],
      observableVolume: null,
      cardio: null,
      metcon: null,
      equipmentContext: null,
      contextualConditions: emptyContextualConditions(),
      dataQuality: emptyDataQuality(requestedMode === 'standalone'),
      diagnostics,
    });
  }

  if (!isValidContextAnalysisShape(contextAnalysis)) {
    diagnostics.push({
      code: 'context_analysis_invalid',
      severity: 'error',
      field: 'contextAnalysis',
      message:
        'Struttura di MetconContextAnalysis non valida o incompleta: contesto non utilizzabile.',
    });

    return deepFreeze({
      status: 'invalid_analysis',
      requestedMode,
      sourceMode: null,
      sourceKind: 'invalid_source',
      sourceId: null,
      sourceTitle: null,
      completeness: 'missing',
      hasObservablePriorWork: null,
      exercisesSummary: null,
      patternExposures: [],
      muscleExposures: [],
      observableVolume: null,
      cardio: null,
      metcon: null,
      equipmentContext: null,
      contextualConditions: emptyContextualConditions(),
      dataQuality: emptyDataQuality(false),
      diagnostics,
    });
  }

  const sourceMode = contextAnalysis.identity.mode;
  if (sourceMode !== requestedMode) {
    diagnostics.push({
      code: 'context_mode_mismatch',
      severity: 'error',
      field: 'contextAnalysis.identity.mode',
      message: `Disallineamento modalità contesto: richiesto "${requestedMode}", ricevuto "${sourceMode}". Nessuna esposizione riutilizzata.`,
    });

    return deepFreeze({
      status: 'mode_mismatch',
      requestedMode,
      sourceMode,
      sourceKind: contextAnalysis.identity.sourceKind ?? null,
      sourceId: contextAnalysis.identity.sourceId ?? null,
      sourceTitle: contextAnalysis.identity.sourceTitle ?? null,
      completeness: contextAnalysis.identity.completeness,
      hasObservablePriorWork: null,
      exercisesSummary: null,
      patternExposures: [],
      muscleExposures: [],
      observableVolume: null,
      cardio: null,
      metcon: null,
      equipmentContext: null,
      contextualConditions: emptyContextualConditions(),
      dataQuality: emptyDataQuality(false),
      diagnostics,
    });
  }

  if (contextAnalysis.identity.sourceKind === 'invalid_source') {
    diagnostics.push({
      code: 'context_analysis_invalid',
      severity: 'error',
      field: 'contextAnalysis.identity.sourceKind',
      message:
        'La sorgente dell’analisi contestuale è marcata invalid_source: nessuna esposizione esposta.',
    });

    return deepFreeze({
      status: 'invalid_analysis',
      requestedMode,
      sourceMode,
      sourceKind: 'invalid_source',
      sourceId: contextAnalysis.identity.sourceId ?? null,
      sourceTitle: contextAnalysis.identity.sourceTitle ?? null,
      completeness: contextAnalysis.identity.completeness,
      hasObservablePriorWork: null,
      exercisesSummary: null,
      patternExposures: [],
      muscleExposures: [],
      observableVolume: null,
      cardio: null,
      metcon: null,
      equipmentContext: null,
      contextualConditions: {
        playedVolleyballFriday:
          typeof contextAnalysis.contextualConditions.playedVolleyballFriday === 'boolean'
            ? contextAnalysis.contextualConditions.playedVolleyballFriday
            : null,
        fatigueAdjustmentsApplied:
          typeof contextAnalysis.contextualConditions.fatigueAdjustmentsApplied === 'boolean'
            ? contextAnalysis.contextualConditions.fatigueAdjustmentsApplied
            : null,
        declaredLimitations: normalizeLimitations(
          contextAnalysis.contextualConditions.declaredLimitations
        ),
        hasFreeTextNotes:
          Array.isArray(contextAnalysis.contextualConditions.notes) &&
          contextAnalysis.contextualConditions.notes.some(
            n => typeof n === 'string' && n.trim().length > 0
          ),
      },
      dataQuality: {
        isSourceComplete: false,
        warnings: cloneWarnings(contextAnalysis.dataQuality.warnings),
        hasIncompleteOrUnresolvedSnapshots: false,
        hasUnclassifiedExercises: false,
        hasMissingQuantitativeData: false,
        legacyCardioWithoutStatus: false,
      },
      diagnostics,
    });
  }

  const isExecuted = requestedMode === 'executed';
  const isPlanned = requestedMode === 'planned';

  const exercises = contextAnalysis.exercises;
  const exercisesSummary: MetconBridgedExercisesSummary = {
    total: exercises.length,
    executedCount: exercises.filter(e => e.status === 'executed').length,
    plannedCount: exercises.filter(e => e.status === 'planned').length,
    classifiedCount: exercises.filter(e => e.classificationState === 'classified').length,
    unclassifiedCustomCount: exercises.filter(
      e => e.classificationState === 'unclassified_custom'
    ).length,
    missingVariantCount: exercises.filter(e => e.classificationState === 'missing_variant')
      .length,
    invalidClassificationCount: exercises.filter(
      e => e.classificationState === 'invalid_classification'
    ).length,
    missingQuantitativeDataCount: exercises.filter(e => e.hasMissingQuantitativeData).length,
  };

  const patternExposures: MetconBridgedPatternExposure[] = [
    ...contextAnalysis.movementPatterns.items,
  ]
    .sort((a, b) => compareAsciiStrings(a.pattern, b.pattern))
    .map(item => ({
      pattern: item.pattern,
      exerciseCount: item.exerciseCount,
      primaryExerciseCount: item.primaryExerciseCount,
      secondaryExerciseCount: item.secondaryExerciseCount,
      completedSets: isExecuted ? toNullableNumber(item.completedSets) : null,
      plannedSets: isPlanned ? toNullableNumber(item.plannedSets) : null,
      primaryCompletedSets: isExecuted ? toNullableNumber(item.primaryCompletedSets) : null,
      secondaryCompletedSets: isExecuted
        ? toNullableNumber(item.secondaryCompletedSets)
        : null,
      primaryPlannedSets: isPlanned ? toNullableNumber(item.primaryPlannedSets) : null,
      secondaryPlannedSets: isPlanned ? toNullableNumber(item.secondaryPlannedSets) : null,
    }));

  const muscleExposures: MetconBridgedMuscleExposure[] = [
    ...contextAnalysis.muscleGroups.items,
  ]
    .sort((a, b) => compareAsciiStrings(a.muscleGroup, b.muscleGroup))
    .map(item => ({
      muscleGroup: item.muscleGroup,
      exerciseCount: item.exerciseCount,
      primaryExerciseCount: item.primaryExerciseCount,
      secondaryExerciseCount: item.secondaryExerciseCount,
      primaryCompletedSets: isExecuted ? toNullableNumber(item.primaryCompletedSets) : null,
      secondaryCompletedSets: isExecuted
        ? toNullableNumber(item.secondaryCompletedSets)
        : null,
      primaryPlannedSets: isPlanned ? toNullableNumber(item.primaryPlannedSets) : null,
      secondaryPlannedSets: isPlanned ? toNullableNumber(item.secondaryPlannedSets) : null,
      loadKgTonnage: isExecuted
        ? toNullableNumber(item.primaryVolume?.loadKgTonnage)
        : null,
      loadKgPerSideTonnage: isExecuted
        ? toNullableNumber(item.primaryVolume?.loadKgPerSideTonnage)
        : null,
    }));

  const observableVolume = bridgeVolumeSummary(
    requestedMode,
    contextAnalysis.observableVolume
  );

  const bridgedCardioActivities: MetconBridgedCardioActivity[] =
    contextAnalysis.cardio.activities.map(activity => ({
      status: activity.status,
      equipment: activity.equipment ?? null,
      mode: activity.mode ?? null,
      actualDurationMin: toNullableNumber(activity.actualDurationMin),
      actualDurationSec: toNullableNumber(activity.actualDurationSec),
      targetDurationMin: toNullableNumber(activity.targetDurationMin),
      actualDistanceMeters: toNullableNumber(activity.actualDistanceMeters),
      targetDistanceMeters: toNullableNumber(activity.targetDistanceMeters),
      actualCaloriesKcal: toNullableNumber(activity.actualCaloriesKcal),
      targetCaloriesKcal: toNullableNumber(activity.targetCaloriesKcal),
      hasIncompleteMetrics: activity.hasIncompleteMetrics === true,
    }));

  const rawHr = contextAnalysis.cardio.sessionHeartRate;
  const sessionHeartRate =
    rawHr && isPlainObject(rawHr)
      ? {
          avgBpm: toNullableNumber(rawHr.avgBpm),
          maxBpm: toNullableNumber(rawHr.maxBpm),
          minBpm: toNullableNumber(rawHr.minBpm),
          samplesCount: toNullableNumber(rawHr.samplesCount) ?? 0,
        }
      : null;

  const bridgedMovements = contextAnalysis.metcon.movements.map(bridgeMetconMovement);
  const rawSummary = contextAnalysis.metcon.classificationSummary;
  const snapshotDistribution = {
    total: rawSummary?.total ?? bridgedMovements.length,
    resolvedCount: rawSummary?.resolvedCount ?? 0,
    unresolvedCount: rawSummary?.unresolvedCount ?? 0,
    legacyMissingCount: rawSummary?.legacyMissingCount ?? 0,
    invalidCount: rawSummary?.invalidCount ?? 0,
  };

  const metconSummary: MetconBridgedMetconSummary = {
    present: contextAnalysis.metcon.present === true,
    executionState: contextAnalysis.metcon.executionState,
    executionStatus: contextAnalysis.metcon.executionStatus ?? null,
    semanticClassificationStatus: contextAnalysis.metcon.semanticClassificationStatus,
    snapshotDistribution,
    movements: bridgedMovements,
    title: contextAnalysis.metcon.title ?? null,
    type: contextAnalysis.metcon.type ?? null,
    movementsCount: contextAnalysis.metcon.movementsCount,
    roundsCompleted: isExecuted
      ? toNullableNumber(contextAnalysis.metcon.roundsCompleted)
      : null,
    partialReps: isExecuted
      ? toNullableNumber(contextAnalysis.metcon.partialReps)
      : null,
    elapsedTimeSec: isExecuted
      ? toNullableNumber(contextAnalysis.metcon.elapsedTimeSec)
      : null,
    targetRounds: toNullableNumber(contextAnalysis.metcon.targetRounds),
    timeCapSec: toNullableNumber(contextAnalysis.metcon.timeCapSec),
  };

  const rawEq = contextAnalysis.equipment;
  const equipmentContext: MetconBridgedEquipmentContext = {
    availabilityState: rawEq.availabilityState,
    declaredAvailable: Array.isArray(rawEq.declaredAvailable)
      ? Array.from(new Set(rawEq.declaredAvailable)).sort(compareAsciiStrings)
      : null,
    environmentAvailable: Array.isArray(rawEq.environmentAvailable)
      ? Array.from(new Set(rawEq.environmentAvailable)).sort(compareAsciiStrings)
      : null,
    presetId: rawEq.presetId ?? null,
    isCustomized: rawEq.isCustomized === true,
    usedInContext: Array.isArray(rawEq.usedInContext)
      ? Array.from(new Set(rawEq.usedInContext)).sort(compareAsciiStrings)
      : [],
    unknownEquipmentExerciseCount: toNullableNumber(rawEq.unknownEquipmentExerciseCount) ?? 0,
  };

  const contextualConditions: MetconBridgedContextualConditions = {
    playedVolleyballFriday:
      typeof contextAnalysis.contextualConditions.playedVolleyballFriday === 'boolean'
        ? contextAnalysis.contextualConditions.playedVolleyballFriday
        : null,
    fatigueAdjustmentsApplied:
      typeof contextAnalysis.contextualConditions.fatigueAdjustmentsApplied === 'boolean'
        ? contextAnalysis.contextualConditions.fatigueAdjustmentsApplied
        : null,
    declaredLimitations: normalizeLimitations(
      contextAnalysis.contextualConditions.declaredLimitations
    ),
    hasFreeTextNotes:
      Array.isArray(contextAnalysis.contextualConditions.notes) &&
      contextAnalysis.contextualConditions.notes.some(
        n => typeof n === 'string' && n.trim().length > 0
      ),
  };

  const warnings = cloneWarnings(contextAnalysis.dataQuality.warnings);
  const hasIncompleteOrUnresolvedSnapshots =
    snapshotDistribution.unresolvedCount > 0 ||
    snapshotDistribution.invalidCount > 0 ||
    snapshotDistribution.legacyMissingCount > 0;
  const hasUnclassifiedExercises =
    exercisesSummary.unclassifiedCustomCount > 0 ||
    exercisesSummary.missingVariantCount > 0 ||
    exercisesSummary.invalidClassificationCount > 0;
  const hasMissingQuantitativeData =
    exercisesSummary.missingQuantitativeDataCount > 0 ||
    (contextAnalysis.dataQuality.missingQuantitativeDataCount ?? 0) > 0;
  const legacyCardioWithoutStatus =
    contextAnalysis.dataQuality.legacyCardioWithoutStatus === true;

  const isSourceComplete = contextAnalysis.dataQuality.isSourceComplete === true;
  const completeness = contextAnalysis.identity.completeness;

  if (!isSourceComplete || completeness === 'partial' || completeness === 'incomplete') {
    diagnostics.push({
      code: 'context_incomplete',
      severity: 'warning',
      field: 'contextAnalysis.identity.completeness',
      message: `Contesto "${requestedMode}" parziale o incompleto (${completeness}): nessuna deduzione compensativa sui dati mancanti.`,
    });
  }

  if (snapshotDistribution.unresolvedCount > 0 || snapshotDistribution.invalidCount > 0) {
    diagnostics.push({
      code: 'context_unresolved_or_invalid_snapshots',
      severity: 'warning',
      field: 'contextAnalysis.metcon.movements',
      message: `Presenti snapshot METCON non risolti (${snapshotDistribution.unresolvedCount}) o invalidi (${snapshotDistribution.invalidCount}): semantica lasciata non determinabile.`,
    });
  }

  if (snapshotDistribution.legacyMissingCount > 0) {
    diagnostics.push({
      code: 'context_legacy_missing_snapshots',
      severity: 'info',
      field: 'contextAnalysis.metcon.movements',
      message: `Presenti movimenti METCON legacy senza snapshot (${snapshotDistribution.legacyMissingCount}): nessuna reinterpretazione tramite catalogo corrente.`,
    });
  }

  if (hasUnclassifiedExercises) {
    diagnostics.push({
      code: 'context_unclassified_exercises',
      severity: 'warning',
      field: 'contextAnalysis.exercises',
      message:
        'Presenti esercizi non classificati, senza variante o con classificazione non valida.',
    });
  }

  if (hasMissingQuantitativeData) {
    diagnostics.push({
      code: 'context_missing_quantitative_data',
      severity: 'warning',
      field: 'contextAnalysis.observableVolume',
      message:
        'Presenti dati quantitativi mancanti: i valori assenti restano null e non sono convertiti in 0.',
    });
  }

  if (legacyCardioWithoutStatus) {
    diagnostics.push({
      code: 'context_legacy_cardio_without_status',
      severity: 'info',
      field: 'contextAnalysis.cardio',
      message: 'Presente cardio legacy privo di executionStatus esplicito.',
    });
  }

  if (
    warnings.some(
      w =>
        w.code === 'inventory_direct_input_conflict' ||
        w.code === 'incomplete_direct_inventory_declaration' ||
        w.code === 'invalid_inventory_structure' ||
        w.code === 'invalid_inventory_equipment_token' ||
        w.code === 'invalid_inventory_environment_token'
    )
  ) {
    diagnostics.push({
      code: 'context_inventory_warning',
      severity: 'warning',
      field: 'contextAnalysis.equipment',
      message: 'Avvisi di validazione o conflitto rilevati sull’inventario nel contesto.',
    });
  }

  const hasObservablePriorWork = isExecuted
    ? exercisesSummary.executedCount > 0 ||
      bridgedCardioActivities.some(
        a => a.status === 'started' || a.status === 'completed'
      ) ||
      (metconSummary.present && metconSummary.executionState === 'executed')
    : isPlanned
      ? exercisesSummary.plannedCount > 0 ||
        bridgedCardioActivities.some(a => a.status === 'planned') ||
        (metconSummary.present && metconSummary.executionState === 'planned')
      : exercisesSummary.total > 0 ||
        bridgedCardioActivities.length > 0 ||
        metconSummary.present;

  const status =
    !isSourceComplete || completeness === 'incomplete' || completeness === 'partial'
      ? 'incomplete'
      : 'ready';

  return deepFreeze({
    status,
    requestedMode,
    sourceMode,
    sourceKind: contextAnalysis.identity.sourceKind,
    sourceId: contextAnalysis.identity.sourceId ?? null,
    sourceTitle: contextAnalysis.identity.sourceTitle ?? null,
    completeness,
    hasObservablePriorWork,
    exercisesSummary,
    patternExposures,
    muscleExposures,
    observableVolume,
    cardio: {
      activities: bridgedCardioActivities,
      excludedPlannedOrSkippedCount:
        toNullableNumber(contextAnalysis.cardio.excludedPlannedOrSkippedCount) ?? 0,
      sessionHeartRate,
    },
    metcon: metconSummary,
    equipmentContext,
    contextualConditions,
    dataQuality: {
      isSourceComplete,
      warnings,
      hasIncompleteOrUnresolvedSnapshots,
      hasUnclassifiedExercises,
      hasMissingQuantitativeData,
      legacyCardioWithoutStatus,
    },
    diagnostics,
  });
}
