import type {
  ActivityExecutionStatus,
  CardioMode,
  EquipmentType,
  JointImpactLevel,
  LegacyMetconProtocolType,
  MetconConfig,
  MetconEligibilityRestriction,
  MetconEmomMode,
  MetconEnvironmentRequirement,
  MetconEquipmentToken,
  MetconInventoryAvailabilityState,
  MetconInventoryPresetId,
  MetconPrescriptionUnit,
  MetconProtocolType,
  MetconSeedOrigin,
  MetconSnapshotCategory,
  MetconSnapshotClassificationStatus,
  MetconUserInventory,
  MovementPattern,
  MuscleGroup,
  StressLoadLevel,
  TechnicalComplexityLevel,
} from './workout';
import type {
  MetconActivitySemanticStatus,
  MetconAnalysisCompleteness,
  MetconAnalysisSourceKind,
  MetconContextAnalysis,
  MetconContextMode,
  MetconContextWarning,
  SessionHeartRateSummary,
} from './metconContext';
import type {
  MetconIntervalRepeatMode,
  MetconIntervalRestMode,
} from './metconDomain';

export type ConditioningProfileId =
  | 'aerobic_endurance'
  | 'metabolic_threshold'
  | 'strength_endurance'
  | 'power_sprint'
  | 'low_impact_aerobic';

export type MetconIntensityLevel = 'controlled' | 'challenging' | 'peak';

export type LegacyMetconIntensityInput = 'moderate' | 'high' | 'beast';

export type MetconIntensityInput = MetconIntensityLevel | LegacyMetconIntensityInput;

export type MetconEngineFormat = LegacyMetconProtocolType;

export type MetconEngineSupportedProfileFormat =
  | 'amrap'
  | 'for_time'
  | 'emom'
  | 'rounds_cap'
  | 'tabata';

export type MetconProfileSource =
  | 'explicit_user'
  | 'standalone_default'
  | 'unspecified';

export type MetconIntensitySource =
  | 'explicit_canonical'
  | 'legacy_mapped'
  | 'unspecified';

export type MetconUserLevelSource = 'explicit' | 'default_intermediate';

export type MetconDiagnosticSeverity = 'info' | 'warning' | 'error';

export type MetconEngineDiagnosticCode =
  | 'invalid_request_object'
  | 'invalid_mode'
  | 'invalid_profile_id'
  | 'invalid_intensity'
  | 'invalid_user_level'
  | 'invalid_format'
  | 'invalid_duration_min'
  | 'invalid_movement_count'
  | 'invalid_emom_mode'
  | 'invalid_emom_interval_sec'
  | 'invalid_seed'
  | 'invalid_bodyweight_only'
  | 'invalid_allow_conditional'
  | 'invalid_exclude_high_impact'
  | 'invalid_declared_limitations'
  | 'invalid_excluded_redundancy_groups'
  | 'legacy_intensity_mapped'
  | 'profile_unspecified_contextual'
  | 'standalone_default_profile_applied'
  | 'default_user_level_applied'
  | 'intensity_unspecified'
  | 'context_analysis_missing'
  | 'context_analysis_invalid'
  | 'context_mode_mismatch'
  | 'context_incomplete'
  | 'context_unresolved_or_invalid_snapshots'
  | 'context_legacy_missing_snapshots'
  | 'context_unclassified_exercises'
  | 'context_missing_quantitative_data'
  | 'context_legacy_cardio_without_status'
  | 'context_inventory_warning'
  | 'high_impact_exclusion_active'
  | 'inventory_unspecified_in_request'
  | 'inventory_conflicting_with_context'
  | 'inventory_invalid_in_request'
  | 'profile_format_mismatch_soft'
  | 'restriction_unverifiable'
  | 'restriction_requires_composition';

export interface MetconEngineDiagnostic {
  readonly code: MetconEngineDiagnosticCode;
  readonly severity: MetconDiagnosticSeverity;
  readonly message: string;
  readonly field?: string;
}

export type MetconEngineResolution<T> =
  | {
      readonly ok: true;
      readonly value: T;
      readonly diagnostics: readonly MetconEngineDiagnostic[];
    }
  | {
      readonly ok: false;
      readonly value: null;
      readonly diagnostics: readonly MetconEngineDiagnostic[];
    };

export type ConditioningProfileWorkRestCharacter =
  | 'continuous_sustainable'
  | 'high_density_minimal_rest'
  | 'volume_controlled_transitions'
  | 'short_burst_high_rest'
  | 'controlled_low_impact_steady';

export type ConditioningProfileCyclicCardioRole =
  | 'core'
  | 'complementary'
  | 'optional';

export type ConditioningProfileComplexityPreference =
  | 'keep_accessible'
  | 'balanced'
  | 'allow_higher_if_permitted';

export type ConditioningProfileMuscleFocusHint =
  | 'distributed'
  | 'posterior_and_conditioning'
  | 'local_muscular_endurance'
  | 'explosive_full_body'
  | 'low_impact_distributed';

export interface ConditioningProfileStressPreferences {
  readonly preferredMaxJointImpact: JointImpactLevel;
  readonly preferredMaxLumbarLoad: StressLoadLevel;
  readonly preferredMaxAxialLoad: StressLoadLevel;
}

/**
 * Declarative, rule-based conditioning profile (ADR 002 D-05).
 * Contains preferences only: no numeric scoring weights, no physiological
 * thresholds, no hard exclusions, and no implicit overrides of explicit user choices.
 */
export interface ConditioningProfileRuleSet {
  readonly id: ConditioningProfileId;
  readonly label: string;
  readonly targetStimulus: string;
  readonly preferredFormats: readonly MetconEngineSupportedProfileFormat[];
  readonly workRestCharacter: ConditioningProfileWorkRestCharacter;
  readonly preferredPatterns: readonly MovementPattern[];
  readonly secondaryPatterns: readonly MovementPattern[];
  readonly prefersCyclicCardio: boolean;
  readonly cyclicCardioRole: ConditioningProfileCyclicCardioRole;
  readonly complexityPreference: ConditioningProfileComplexityPreference;
  readonly stressPreferences: ConditioningProfileStressPreferences;
  readonly muscleFocusHint: ConditioningProfileMuscleFocusHint;
  readonly notes: readonly string[];
}

export interface MetconProfileResolution {
  readonly selectedProfileId: ConditioningProfileId | null;
  readonly profile: ConditioningProfileRuleSet | null;
  readonly source: MetconProfileSource;
  /**
   * Reserved strictly for future suggestion heuristics.
   * Always `null` in M.3.2.9.2 so suggested and selected profiles stay distinct.
   */
  readonly suggestedProfileId: ConditioningProfileId | null;
  readonly diagnostics: readonly MetconEngineDiagnostic[];
}

export interface MetconIntensityResolution {
  readonly intensity: MetconIntensityLevel | null;
  readonly source: MetconIntensitySource;
  readonly legacyInput: LegacyMetconIntensityInput | null;
  readonly diagnostics: readonly MetconEngineDiagnostic[];
}

/**
 * Valid integer movement count for functional or cardio components in a METCON request (MCP-1).
 * Represents a ceiling domain (0..6), never a target, preset, or default.
 */
export type MetconMovementCountValue = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export interface MetconGenerationRequest {
  readonly mode?: MetconContextMode;
  readonly profileId?: ConditioningProfileId | null;
  readonly intensity?: MetconIntensityInput | null;
  readonly userLevel?: TechnicalComplexityLevel;
  readonly preferredFormat?: MetconProtocolType | 'random';
  readonly durationMin?: number;
  readonly functionalCount?: MetconMovementCountValue;
  readonly cardioCount?: MetconMovementCountValue;
  readonly emomMode?: MetconEmomMode;
  readonly emomIntervalSec?: number;
  readonly seed?: string | number;
  readonly inventory?: MetconUserInventory;
  readonly contextAnalysis?: MetconContextAnalysis | null;
  readonly allowConditional?: boolean;
  readonly bodyweightOnly?: boolean;
  readonly excludeHighImpactPostFatigue?: boolean;
  readonly declaredLimitations?: readonly string[];
  readonly excludedRedundancyGroups?: readonly string[];
}

export interface NormalizedMetconGenerationRequest {
  readonly mode: MetconContextMode;
  readonly profileId: ConditioningProfileId | null;
  readonly profileSource: MetconProfileSource;
  readonly suggestedProfileId: ConditioningProfileId | null;
  readonly intensity: MetconIntensityLevel | null;
  readonly intensitySource: MetconIntensitySource;
  readonly legacyIntensityInput: LegacyMetconIntensityInput | null;
  readonly userLevel: TechnicalComplexityLevel;
  readonly userLevelSource: MetconUserLevelSource;
  readonly preferredFormat: MetconProtocolType | 'random' | null;
  readonly durationMin: number | null;
  /**
   * Explicitly requested functional movement count (`null` = unspecified/adaptive, `0` = explicit zero).
   */
  readonly functionalCount: MetconMovementCountValue | null;
  /**
   * Explicitly requested cardio movement count (`null` = unspecified/adaptive, `0` = explicit zero).
   * Combined total is always derived (`functionalCount + cardioCount <= 6`), never stored independently.
   */
  readonly cardioCount: MetconMovementCountValue | null;
  readonly emomMode: MetconEmomMode | null;
  readonly emomIntervalSec: number | null;
  readonly seed: string | null;
  readonly seedOrigin: MetconSeedOrigin | 'unspecified';
  readonly inventory: MetconUserInventory | undefined;
  readonly allowConditional: boolean;
  readonly bodyweightOnly: boolean;
  readonly excludeHighImpactPostFatigue: boolean;
  readonly declaredLimitations: readonly string[];
  readonly excludedRedundancyGroups: readonly string[];
  readonly diagnostics: readonly MetconEngineDiagnostic[];
}

export type MetconEngineContextStatus =
  | 'ready'
  | 'missing_analysis'
  | 'incomplete'
  | 'mode_mismatch'
  | 'invalid_analysis';

export interface MetconSnapshotDistribution {
  readonly total: number;
  readonly resolvedCount: number;
  readonly unresolvedCount: number;
  readonly legacyMissingCount: number;
  readonly invalidCount: number;
}

export interface MetconBridgedMovementExposure {
  readonly name: string;
  readonly repsOrDist: string;
  readonly variantId: string | null;
  readonly snapshotStatus: MetconSnapshotClassificationStatus;
  readonly snapshotCategory: MetconSnapshotCategory;
  readonly primaryPattern: MovementPattern | null;
  readonly secondaryPatterns: readonly MovementPattern[];
  readonly primaryMuscleGroup: MuscleGroup | null;
  readonly secondaryMuscles: readonly MuscleGroup[];
  readonly jointImpact: JointImpactLevel | null;
  readonly lumbarLoad: StressLoadLevel | null;
  readonly axialLoad: StressLoadLevel | null;
  readonly technicalComplexity: TechnicalComplexityLevel | null;
  readonly eligibilityRestrictions: readonly MetconEligibilityRestriction[];
  readonly isBodyweight: boolean | null;
  readonly isCardio: boolean | null;
  readonly snapshotError: string | null;
}

export interface MetconBridgedPatternExposure {
  readonly pattern: MovementPattern;
  readonly exerciseCount: number;
  readonly primaryExerciseCount: number;
  readonly secondaryExerciseCount: number;
  readonly completedSets: number | null;
  readonly plannedSets: number | null;
  readonly primaryCompletedSets: number | null;
  readonly secondaryCompletedSets: number | null;
  readonly primaryPlannedSets: number | null;
  readonly secondaryPlannedSets: number | null;
}

export interface MetconBridgedMuscleExposure {
  readonly muscleGroup: MuscleGroup;
  readonly exerciseCount: number;
  readonly primaryExerciseCount: number;
  readonly secondaryExerciseCount: number;
  readonly primaryCompletedSets: number | null;
  readonly secondaryCompletedSets: number | null;
  readonly primaryPlannedSets: number | null;
  readonly secondaryPlannedSets: number | null;
  readonly loadKgTonnage: number | null;
  readonly loadKgPerSideTonnage: number | null;
}

export interface MetconBridgedUnitReps {
  readonly kg: number | null;
  readonly kg_lato: number | null;
  readonly ripetizioni: number | null;
  readonly unknown: number | null;
}

export interface MetconBridgedLoadByUnit {
  readonly kgTonnage: number | null;
  readonly kgMax: number | null;
  readonly kgPerSideTonnage: number | null;
  readonly kgPerSideMax: number | null;
}

export interface MetconBridgedVolumeSummary {
  readonly setsCompleted: number | null;
  readonly setsPlanned: number | null;
  readonly repsByUnitExecuted: MetconBridgedUnitReps;
  readonly repsByUnitPlanned: MetconBridgedUnitReps;
  readonly loadByUnit: MetconBridgedLoadByUnit;
  readonly secondsExecuted: number | null;
  readonly secondsPlanned: number | null;
  readonly metersExecuted: number | null;
  readonly caloriesExecuted: number | null;
}

export interface MetconBridgedCardioActivity {
  readonly status: 'started' | 'completed' | 'planned';
  readonly equipment: string | null;
  readonly mode: CardioMode | null;
  readonly actualDurationMin: number | null;
  readonly actualDurationSec: number | null;
  readonly targetDurationMin: number | null;
  readonly actualDistanceMeters: number | null;
  readonly targetDistanceMeters: number | null;
  readonly actualCaloriesKcal: number | null;
  readonly targetCaloriesKcal: number | null;
  readonly hasIncompleteMetrics: boolean;
}

export interface MetconBridgedCardioSummary {
  readonly activities: readonly MetconBridgedCardioActivity[];
  readonly excludedPlannedOrSkippedCount: number;
  readonly sessionHeartRate: SessionHeartRateSummary | null;
}

export interface MetconBridgedMetconSummary {
  readonly present: boolean;
  readonly executionState: 'executed' | 'planned' | 'none';
  readonly executionStatus: ActivityExecutionStatus | null;
  readonly semanticClassificationStatus: MetconActivitySemanticStatus;
  readonly snapshotDistribution: MetconSnapshotDistribution;
  readonly movements: readonly MetconBridgedMovementExposure[];
  readonly title: string | null;
  readonly type: MetconConfig['type'] | null;
  readonly movementsCount: number;
  readonly roundsCompleted: number | null;
  readonly partialReps: number | null;
  readonly elapsedTimeSec: number | null;
  readonly targetRounds: number | null;
  readonly timeCapSec: number | null;
}

export interface MetconBridgedEquipmentContext {
  readonly availabilityState: MetconInventoryAvailabilityState;
  readonly declaredAvailable: readonly MetconEquipmentToken[] | null;
  readonly environmentAvailable: readonly MetconEnvironmentRequirement[] | null;
  readonly presetId: MetconInventoryPresetId | null;
  readonly isCustomized: boolean;
  readonly usedInContext: readonly EquipmentType[];
  readonly unknownEquipmentExerciseCount: number;
}

export interface MetconBridgedExercisesSummary {
  readonly total: number;
  readonly executedCount: number;
  readonly plannedCount: number;
  readonly classifiedCount: number;
  readonly unclassifiedCustomCount: number;
  readonly missingVariantCount: number;
  readonly invalidClassificationCount: number;
  readonly missingQuantitativeDataCount: number;
}

export interface MetconBridgedContextualConditions {
  readonly playedVolleyballFriday: boolean | null;
  readonly fatigueAdjustmentsApplied: boolean | null;
  readonly declaredLimitations: readonly string[];
  /**
   * Free-text notes are intentionally never parsed into constraints.
   */
  readonly hasFreeTextNotes: boolean;
}

export interface MetconBridgedDataQuality {
  readonly isSourceComplete: boolean;
  readonly warnings: readonly MetconContextWarning[];
  readonly hasIncompleteOrUnresolvedSnapshots: boolean;
  readonly hasUnclassifiedExercises: boolean;
  readonly hasMissingQuantitativeData: boolean;
  readonly legacyCardioWithoutStatus: boolean;
}

export interface MetconEngineContext {
  readonly status: MetconEngineContextStatus;
  readonly requestedMode: MetconContextMode;
  readonly sourceMode: MetconContextMode | null;
  readonly sourceKind: MetconAnalysisSourceKind | null;
  readonly sourceId: string | null;
  readonly sourceTitle: string | null;
  readonly completeness: MetconAnalysisCompleteness | 'missing';
  readonly hasObservablePriorWork: boolean | null;
  readonly exercisesSummary: MetconBridgedExercisesSummary | null;
  readonly patternExposures: readonly MetconBridgedPatternExposure[];
  readonly muscleExposures: readonly MetconBridgedMuscleExposure[];
  readonly observableVolume: MetconBridgedVolumeSummary | null;
  readonly cardio: MetconBridgedCardioSummary | null;
  readonly metcon: MetconBridgedMetconSummary | null;
  readonly equipmentContext: MetconBridgedEquipmentContext | null;
  readonly contextualConditions: MetconBridgedContextualConditions;
  readonly dataQuality: MetconBridgedDataQuality;
  readonly diagnostics: readonly MetconEngineDiagnostic[];
}

export type MetconConstraintOrigin =
  | 'request'
  | 'context'
  | 'profile'
  | 'safety_policy'
  | 'catalog_restriction';

export type MetconHardConstraintKind =
  | 'inventory_required'
  | 'user_technical_level_cap'
  | 'allowed_format'
  | 'bodyweight_only'
  | 'exclude_high_impact_post_fatigue'
  | 'declared_limitation'
  | 'excluded_redundancy_group'
  | 'conditional_admission_gate'
  | 'restriction_evaluation_policy';

export interface MetconHardConstraintItem {
  readonly id: string;
  readonly kind: MetconHardConstraintKind;
  readonly origin: MetconConstraintOrigin;
  readonly description: string;
  readonly value: string | boolean | readonly string[] | null;
}

export type MetconSoftPreferenceKind =
  | 'profile_preferred_formats'
  | 'profile_work_rest_character'
  | 'profile_preferred_patterns'
  | 'profile_secondary_patterns'
  | 'profile_cyclic_cardio'
  | 'profile_complexity_preference'
  | 'profile_stress_preferences'
  | 'profile_muscle_focus'
  | 'target_intensity'
  | 'context_pattern_exposure_to_consider'
  | 'context_muscle_exposure_to_consider'
  | 'context_cardio_presence_to_consider'
  | 'context_metcon_presence_to_consider';

export interface MetconSoftPreferenceItem {
  readonly id: string;
  readonly kind: MetconSoftPreferenceKind;
  readonly origin: 'profile' | 'request' | 'context';
  readonly description: string;
  readonly target:
    | string
    | boolean
    | readonly string[]
    | Readonly<Record<string, string | boolean | null>>;
}

export type MetconUnresolvedConstraintStatus =
  | 'unverifiable'
  | 'requires_composition_evaluation'
  | 'missing_data'
  | 'mode_mismatch'
  | 'invalid_context'
  | 'unspecified_input';

export interface MetconUnresolvedConstraintItem {
  readonly id: string;
  readonly key: string;
  readonly status: MetconUnresolvedConstraintStatus;
  readonly origin: MetconConstraintOrigin;
  readonly reason: string;
  readonly restriction?: MetconEligibilityRestriction;
}

export type MetconHighImpactExclusionSource =
  | 'request_flag'
  | 'played_volleyball_friday'
  | 'declared_limitation_request'
  | 'declared_limitation_context';

export interface MetconRestrictionPolicies {
  readonly low_fatigue_context: 'unverifiable';
  readonly heavy_barbell_cycling: 'requires_composition_evaluation';
  readonly machine_or_rack_setup: 'unsupported_inventory_token';
  readonly isolation_non_metcon: 'excluded';
  readonly technical_skill_required: 'requires_advanced_level';
  readonly high_impact_excluded_post_fatigue: 'active_if_flagged';
  readonly specific_formats_only: 'requires_explicit_allowed_formats';
}

export interface MetconConstraintSet {
  readonly mode: MetconContextMode;
  readonly contextStatus: MetconEngineContextStatus;
  readonly profileId: ConditioningProfileId | null;
  readonly userLevel: TechnicalComplexityLevel;
  readonly excludeHighImpactPostFatigue: boolean;
  readonly highImpactExclusionSources: readonly MetconHighImpactExclusionSource[];
  readonly declaredLimitations: readonly string[];
  readonly excludedRedundancyGroups: readonly string[];
  readonly restrictionPolicies: MetconRestrictionPolicies;
  readonly hardConstraints: readonly MetconHardConstraintItem[];
  readonly softPreferences: readonly MetconSoftPreferenceItem[];
  readonly unresolvedConstraints: readonly MetconUnresolvedConstraintItem[];
  readonly diagnostics: readonly MetconEngineDiagnostic[];
}

export type MetconTemporalFeasibilityStatus =
  | 'evaluable'
  | 'partially_evaluable'
  | 'not_evaluable';

export interface EmomMovementTemporalEvaluation {
  readonly index: number;
  readonly variantId: string;
  readonly name: string;
  readonly prescriptionUnit: MetconPrescriptionUnit | null;
  readonly intervalSec: number;
  readonly availableWorkWindowSec: number;
  readonly occupiedWorkSec: number | null;
  readonly residualRestSec: number | null;
  readonly isWithinWindow: boolean | null;
  readonly exceededBySec: number | null;
  readonly evaluability: 'evaluable' | 'not_evaluable';
  readonly note: string;
}

export interface EmomTemporalFeasibilityReport {
  readonly protocolType: 'emom';
  readonly status: MetconTemporalFeasibilityStatus;
  readonly emomMode: MetconEmomMode;
  readonly isModeLegacyFallback: boolean;
  readonly intervalSec: number;
  readonly movementsCount: number;
  readonly targetRounds: number;
  readonly totalIntervals: number;
  readonly totalDurationSec: number;
  readonly availableWorkWindowSecPerMovement: number;
  readonly intervalAvailableWorkWindowSec: number;
  readonly intervalOccupiedWorkSec: number | null;
  readonly intervalResidualRestSec: number | null;
  readonly knownOccupiedWorkSecSum: number | null;
  readonly movements: readonly EmomMovementTemporalEvaluation[];
  readonly verifiedMovements: readonly string[];
  readonly missingTimeMovements: readonly string[];
  readonly temporalViolations: readonly string[];
  readonly missingData: readonly string[];
  readonly hasHardViolations: boolean;
  readonly isCertifiedFeasible: boolean;
  readonly rationale: readonly string[];
}

export interface ContinuousTemporalFeasibilityReport {
  readonly protocolType: 'amrap' | 'for_time';
  readonly status: MetconTemporalFeasibilityStatus;
  readonly durationMin: number;
  readonly timeCapSec: number;
  readonly targetRounds?: number;
  readonly temporalViolations: readonly string[];
  readonly missingData: readonly string[];
  readonly hasHardViolations: boolean;
  readonly isCertifiedFeasible: boolean;
  readonly rationale: readonly string[];
}

export interface IntervalTemporalFeasibilityReport {
  readonly protocolType: 'interval';
  readonly status: MetconTemporalFeasibilityStatus;
  readonly prescribedDurationSec: number | null;
  readonly deterministicKnownDurationSec: number;
  readonly temporalViolations: readonly string[];
  readonly missingData: readonly string[];
  readonly hasHardViolations: boolean;
  readonly isCertifiedFeasible: boolean;
  readonly rationale: readonly string[];
}

export type MetconTemporalFeasibilityReport =
  | EmomTemporalFeasibilityReport
  | ContinuousTemporalFeasibilityReport
  | IntervalTemporalFeasibilityReport;

export type MetconIntervalPrescriptionUnitMode =
  | 'timed_if_available'
  | 'prescription_only'
  | 'timed_only';

/**
 * Optional, isolated configuration contract for INTERVAL composition (DD-R5.2-03).
 * Uses canonical `desiredDurationSec` (no `targetDurationSec` alias) and keeps
 * `timeCapSec` strictly distinct from `desiredDurationSec`.
 * Not consumed by `metconGenerator.ts` pipeline during R5.2.1.
 */
export interface MetconIntervalOptions {
  readonly repeatMode?: MetconIntervalRepeatMode;
  readonly restMode?: MetconIntervalRestMode;
  readonly rounds?: number;
  readonly stationRoundsByVariantId?: Readonly<Record<string, number>>;
  readonly restAfterSec?: number;
  readonly restAfterByVariantId?: Readonly<Record<string, number>>;
  readonly restAfterSequenceSec?: number;
  readonly restBetweenRoundsSec?: number;
  readonly includeFinalRest?: boolean;
  readonly desiredDurationSec?: number;
  readonly timeCapSec?: number;
  readonly prescriptionUnitMode?: MetconIntervalPrescriptionUnitMode;
}

export type MetconProtocolWorkRestCompatibility =
  | 'aligned'
  | 'soft_mismatch'
  | 'partial_approximation'
  | 'incompatible';

/**
 * Minimal profile/INTERVAL coherence diagnostic used by R5.2.1 (DD-R5.2-07).
 * Never enforces mandatory W:R ratios or invents rest durations.
 */
export interface IntervalProfileCoherenceDiagnostic {
  readonly profileId: ConditioningProfileId;
  readonly workRestCharacter: ConditioningProfileWorkRestCharacter;
  readonly compatibility: MetconProtocolWorkRestCompatibility;
  readonly satisfiesWorkRestCharacter: boolean;
  readonly summary: string;
  readonly rationale: readonly string[];
}

export type MetconProtocolFamily = 'continuous' | 'structured_interval';

export interface MetconProtocolProfileCoherenceReport {
  readonly profileId: ConditioningProfileId;
  readonly workRestCharacter: ConditioningProfileWorkRestCharacter;
  readonly selectedFormat: MetconProtocolType;
  readonly protocolFamily: MetconProtocolFamily;
  readonly compatibility: MetconProtocolWorkRestCompatibility;
  readonly satisfiesWorkRestCharacter: boolean;
  readonly isPreferredSupportedFormat: boolean;
  readonly excludedUnsupportedPreferredFormats: readonly MetconEngineSupportedProfileFormat[];
  readonly engineCapabilityLimit: string | null;
  readonly summary: string;
  readonly rationale: readonly string[];
}
