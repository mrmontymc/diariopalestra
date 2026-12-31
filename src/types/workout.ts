import type {
  MetconCompletionRecord,
  MetconIntervalExecutionState,
  MetconIntervalSequenceSpec,
} from './metconDomain';

export type MuscleGroup =
  | 'gambe'
  | 'petto'
  | 'dorso'
  | 'glutei'
  | 'spalle'
  | 'braccia'
  | 'core'
  | 'catena_posteriore'
  | 'full';

export type ExerciseCategory = 'fondamentale' | 'metabolico' | 'braccia' | 'cardio' | 'accessorio' | 'funzionale' | 'core';

export type EquipmentType =
  | 'bilanciere'
  | 'manubri'
  | 'kettlebell'
  | 'sbarra'
  | 'corpo libero'
  | 'vogatore'
  | 'air_bike'
  | 'skierg'
  | 'tapis_roulant'
  | 'cavi'
  | 'panca'
  | 'med_ball'
  | 'box_plyo';

export type ExerciseMetricKind =
  | 'weighted_bilateral'
  | 'weighted_per_side'
  | 'bodyweight_dynamic_strength'
  | 'bodyweight_non_ponderable'
  | 'isometric'
  | 'carry'
  | 'cardio'
  | 'med_ball_reps';

export type ExerciseSemanticSnapshotVolumeSemantics =
  | 'ponderable'
  | 'non_ponderable'
  | 'unresolved';

export interface ResolvedExerciseSemanticSnapshot {
  formulaVersion: 1;
  variantResolved: true;
  resolvedVariantId?: string;
  volumeSemantics: 'ponderable' | 'non_ponderable';
  metricKind: ExerciseMetricKind;
  defaultUnit: ExerciseVariant['defaultUnit'];
  category?: ExerciseCategory;
  equipment?: EquipmentType;
  parentPattern?: string;
  is1RmEligible: boolean;
  isProgressionEligible: boolean;
  isWeightedVolumeEligible: boolean;
  isDynamicBodyweightStrength: boolean;
  bodyweightKgUsed?: number;
  heightCmUsed?: number;
  recordedVolumeKg: number | null;
  hasIncompleteVolumeData?: boolean;
}

export interface UnresolvedExerciseSemanticSnapshot {
  formulaVersion: 1;
  variantResolved: false;
  volumeSemantics: 'unresolved';
  is1RmEligible: false;
  isProgressionEligible: false;
  isWeightedVolumeEligible: false;
  isDynamicBodyweightStrength: false;
  recordedVolumeKg: 0;
}

export type ExerciseSemanticSnapshot =
  | ResolvedExerciseSemanticSnapshot
  | UnresolvedExerciseSemanticSnapshot;

export type MovementPattern =
  | 'push_horizontal'
  | 'push_vertical'
  | 'pull_horizontal'
  | 'pull_vertical'
  | 'squat'
  | 'hinge'
  | 'lunge'
  | 'carry'
  | 'locomotion'
  | 'cyclic_cardio'
  | 'core_stability'
  | 'core_dynamic'
  | 'ballistic_power'
  | 'olympic_lift'
  | 'gymnastics'
  | 'mobility'
  | 'isolation';

export type JointImpactLevel = 'low' | 'moderate' | 'high';

export type StressLoadLevel = 'none' | 'low' | 'moderate' | 'high';

export type TechnicalComplexityLevel = 'beginner' | 'intermediate' | 'advanced';

export type MetconEligibilityStatus = 'eligible' | 'conditional' | 'not_eligible';

export type MetconEligibilityRestriction =
  | 'specific_formats_only'
  | 'low_fatigue_context'
  | 'technical_skill_required'
  | 'heavy_barbell_cycling'
  | 'machine_or_rack_setup'
  | 'high_impact_excluded_post_fatigue'
  | 'isolation_non_metcon';

export type MetconPrescriptionUnit = 'ripetizioni' | 'calorie' | 'metri' | 'secondi';

export interface MetconPrescriptionRange {
  unit: MetconPrescriptionUnit;
  min: number;
  max: number;
}

export type MetconLoadMode =
  | 'none'
  | 'optional'
  | 'required';

export type MetconEquipmentToken =
  | 'bilanciere'
  | 'manubri'
  | 'kettlebell'
  | 'sbarra'
  | 'corda'
  | 'parallele'
  | 'anelli'
  | 'box_plyo'
  | 'med_ball'
  | 'sandbag_o_dball'
  | 'vogatore'
  | 'air_bike'
  | 'skierg'
  | 'tapis_roulant'
  | 'curved_treadmill';

export type MetconEquipmentRequirementGroup = MetconEquipmentToken[];

export type MetconEnvironmentRequirement =
  | 'wall_support'
  | 'wall_target'
  | 'elevated_surface'
  | 'linear_space';

export type MetconInventoryAvailabilityState =
  | 'unspecified'
  | 'specified';

export type MetconInventoryPresetId =
  | 'bodyweight_only'
  | 'home_gym_essential'
  | 'full_gym'
  | 'custom';

export interface MetconUserInventory {
  availabilityState: MetconInventoryAvailabilityState;
  availableEquipment: MetconEquipmentToken[] | null;
  availableEnvironment: MetconEnvironmentRequirement[] | null;
  presetId: MetconInventoryPresetId | null;
  isCustomized: boolean;
  updatedAt: number | null;
}

export type MetconMovementLaterality =
  | 'bilateral'
  | 'composite_symmetric'
  | 'unilateral'
  | 'alternating';

export interface MetconExerciseMetadata {
  jointImpact: JointImpactLevel;
  lumbarLoad: StressLoadLevel;
  axialLoad: StressLoadLevel;
  technicalComplexity: TechnicalComplexityLevel;
  eligibility: MetconEligibilityStatus;
  eligibilityRestrictions?: MetconEligibilityRestriction[];
  allowedFormats?: MetconCatalogAllowedFormat[];
  eligibilityNotes?: string;
  prescriptions?: MetconPrescriptionRange[];
  loadMode?: MetconLoadMode;
  equipmentRequirements?: MetconEquipmentRequirementGroup[];
  environmentRequirements?: MetconEnvironmentRequirement[];
  redundancyGroup?: string;
  laterality?: MetconMovementLaterality;
}

export interface ExerciseVariant {
  id: string;
  name: string;
  parentPattern: string; // e.g. "squat", "bench", "pullup", "thrust", "row", "swing", "lunge", "pushpress", "biceps", "triceps", "shoulders", "core", "cardio", "thruster", "functional"
  category: ExerciseCategory;
  muscleGroup: MuscleGroup;
  equipment: EquipmentType;
  defaultUnit: 'kg' | 'kg_lato' | 'ripetizioni' | 'secondi' | 'metri' | 'calorie';
  progressionRule: string;
  suggestedStepKg?: number; // e.g. 2.5 for fondamentali, 2.0 for dumbbells
  isDefaultInPdf: boolean;
  notes?: string;
  isArchived?: boolean;
  archivedAt?: number;
  primaryPattern?: MovementPattern;
  secondaryPatterns?: MovementPattern[];
  secondaryMuscles?: MuscleGroup[];
  metconMetadata?: MetconExerciseMetadata;
}

export interface SetEntry {
  setNumber: number;
  targetWeight: number;
  actualWeight?: number | null;
  targetReps: number;
  actualReps?: number | null;
  completed: boolean;
  rpe?: number;
  targetPercent?: number;
  setLabel?: string;
  isExtra?: boolean;
}

export interface SuperSetPair {
  id: string;
  code: string; // 'A' | 'B' | 'C' | 'D' | '1' | '2' | '3'
  title: string;
  targetRounds: number;
  restBetweenRoundsSec: number; // 90 to 120
  primary: {
    variantId: string;
    label: string;
    targetSets: number;
    targetReps: string; // "5" or "10-12"
    targetRepsNum: number;
    type: 'fondamentale' | 'braccia';
  };
  secondary: {
    variantId: string;
    label: string;
    targetSets: number;
    targetReps: string; // "10-12 per lato" or "10-12"
    targetRepsNum: number;
    type: 'metabolico' | 'braccia';
  };
  notes?: string;
}

export type MetconSeedOrigin = 'auto' | 'explicit';

export interface MetconGenerationMetadata {
  engine: 'irontrack_metcon_generator';
  rulesVersion: string;
  seed: string;
  seedOrigin: MetconSeedOrigin;
  catalogFingerprint: string;
}

export interface ResolvedMetconMovementSemanticSnapshot {
  formulaVersion: 1;
  variantResolved: true;
  resolvedVariantId: string;
  originalName: string;
  category: ExerciseCategory;
  equipment: EquipmentType;
  primaryMuscleGroup: MuscleGroup;
  primaryPattern?: MovementPattern;
  secondaryPatterns?: MovementPattern[];
  secondaryMuscles?: MuscleGroup[];
  jointImpact?: JointImpactLevel;
  lumbarLoad?: StressLoadLevel;
  axialLoad?: StressLoadLevel;
  technicalComplexity?: TechnicalComplexityLevel;
  eligibility?: MetconEligibilityStatus;
  eligibilityRestrictions?: MetconEligibilityRestriction[];
  allowedFormats?: LegacyMetconProtocolType[];
  eligibilityNotes?: string;
  prescriptions?: MetconPrescriptionRange[];
  isBodyweight?: boolean;
  isCardio?: boolean;
}

export interface UnresolvedMetconMovementSemanticSnapshot {
  formulaVersion: 1;
  variantResolved: false;
  originalVariantId?: string;
  originalName?: string;
}

export type MetconMovementSemanticSnapshot =
  | ResolvedMetconMovementSemanticSnapshot
  | UnresolvedMetconMovementSemanticSnapshot;

export type MetconSnapshotClassificationStatus =
  | 'resolved'
  | 'unresolved'
  | 'legacy_missing'
  | 'invalid';

export type MetconSnapshotCategory = 'S1-R' | 'S1-U' | 'S2' | 'S3';

export type MetconMovementSemanticClassification =
  | {
      status: 'resolved';
      category: 'S1-R';
      snapshot: ResolvedMetconMovementSemanticSnapshot;
    }
  | {
      status: 'unresolved';
      category: 'S1-U';
      snapshot: UnresolvedMetconMovementSemanticSnapshot;
    }
  | {
      status: 'legacy_missing';
      category: 'S2';
      snapshot?: undefined;
    }
  | {
      status: 'invalid';
      category: 'S3';
      error: string;
      rawSnapshot: unknown;
    };

export interface MetconMovementItem {
  variantId?: string;
  name: string;
  repsOrDist: string;
  prescriptionUnit?: MetconPrescriptionUnit;
  repsNum?: number;
  weightKg?: number;
  caloriesKcal?: number;
  distanceMeters?: number;
  /** Prescribed duration in seconds (finite and > 0 when present); distinct from executed time. */
  durationSec?: number;
  note?: string;
  semanticSnapshot?: MetconMovementSemanticSnapshot;
}

export type MetconEmomMode = 'alternating_station' | 'all_movements';

/**
 * Legacy 6-value union governing existing catalog metadata, generator engine,
 * and `formulaVersion: 1` S1-R semantic snapshots (D6).
 */
export type LegacyMetconProtocolType =
  | 'amrap'
  | 'for_time'
  | 'rounds_cap'
  | 'emom'
  | 'tabata'
  | 'free';

/**
 * Persisted METCON protocol union extended with generic `'interval'` (D5).
 */
export type MetconProtocolType = LegacyMetconProtocolType | 'interval';

/**
 * Explicit format domain allowed in exercise catalog metadata (`allowedFormats`),
 * including `'interval'` while keeping S1-R snapshot format sets strictly legacy.
 */
export type MetconCatalogAllowedFormat = MetconProtocolType;

export interface MetconConfig {
  id: string;
  title: string; // e.g. "AMRAP 8'", "3 giri a tempo (cap 10')", "4 giri (cap 10')", "EMOM 10'"
  type: MetconProtocolType;
  durationSec: number; // 480 for 8', 600 for 10'
  targetRounds?: number;
  timeCapSec?: number;
  emomIntervalSec?: number;
  emomMode?: MetconEmomMode;
  intervalSequence?: MetconIntervalSequenceSpec;
  movements: MetconMovementItem[];
  instructions: string;
  generationMetadata?: MetconGenerationMetadata;
}

export type CardioMode = 'steady' | 'intervals';

export interface CardioUserProfile {
  gender: 'uomo' | 'donna';
  weightKg: number;
  heightCm: number;
  age: number;
}

export interface CardioIntervalConfig {
  rounds: number;
  workSec: number;
  restSec: number;
  warmupSec?: number;
  cooldownSec?: number;
}

export interface CardioSessionConfig {
  activity: string; // 'vogatore' | 'air_bike' | 'skierg' | 'tapis_roulant' | 'corsa' | 'cyclette' | 'corda' | 'ellittica' | 'cardio_libero'
  activityLabel: string;
  mode: CardioMode;
  targetDurationMin?: number; // for steady state
  targetCalories?: number;
  intervals?: CardioIntervalConfig; // for interval mode
  userProfile?: CardioUserProfile; // for accurate caloric calculation
  notes?: string;
}

export interface CardioConfig {
  title: string;
  equipment: 'vogatore' | 'air_bike' | 'skierg' | 'tapis_roulant' | string;
  durationMin: number;
  distanceMeters?: number;
  caloriesKcal?: number;
  description: string;
}

export interface RoutineStandaloneBlock {
  id: string;
  variantId: string;
  label: string;
  targetSets: number;
  targetReps: string; // e.g. "5", "8-12", "10"
  targetRepsNum: number;
  restBetweenSetsSec: number;
  category: ExerciseCategory;
  notes?: string;
}

export interface WorkoutRoutine {
  id: string;
  title: string; // "Full body 1", "Braccia + cardio", etc.
  dayLabel: string; // "Lunedì", "Martedì", etc.
  dayKey: 'lun' | 'mar' | 'mer' | 'gio' | 'ven' | 'sab' | 'dom';
  orderCode: string; // "A - B - C - D", "B - C - D - A", etc.
  subtitle: string; // "Apertura con lo squat"
  description: string;
  isRestDay?: boolean;
  superSets: SuperSetPair[];
  standaloneExercises?: RoutineStandaloneBlock[];
  metcon?: MetconConfig;
  cardio?: CardioConfig;
  rulesNotes?: string[];
}

export interface ExerciseLogItem {
  variantId: string;
  variantName: string;
  isFondamentale: boolean;
  isStandalone?: boolean;
  sets: SetEntry[];
  notes?: string;
  semanticSnapshot?: ExerciseSemanticSnapshot;
}

export type ActivityExecutionStatus = 'planned' | 'started' | 'completed' | 'skipped';

export interface MetconResultLog {
  title: string;
  type: MetconProtocolType;
  movements: MetconMovementItem[];
  roundsCompleted: number;
  partialReps: number;
  elapsedTimeSec: number;
  sensations: string;
  instructions?: string;
  rpe?: number;
  finishedBeforeCap?: boolean;
  targetRounds?: number;
  timeCapSec?: number;
  emomIntervalSec?: number; // default 60s per exercise minute
  emomMode?: MetconEmomMode;
  intervalSequence?: MetconIntervalSequenceSpec;
  intervalState?: MetconIntervalExecutionState;
  executionStatus?: ActivityExecutionStatus;
  completionRecord?: MetconCompletionRecord;
  activeTimerStartedAt?: number; // transient timestamp when timer is running; cleared on pause/finish
  generationMetadata?: MetconGenerationMetadata;
}

export interface CardioResultLog {
  equipment: 'vogatore' | 'air_bike' | 'skierg' | 'tapis_roulant' | string;
  durationMin: number;
  distanceMeters?: number;
  caloriesKcal?: number;
  sensations: string;
  avgPace?: string;
  mode?: CardioMode;
  intervalsCompleted?: number;
  totalIntervals?: number;
  executionStatus?: ActivityExecutionStatus;
}

export interface RestPeriodLog {
  restId?: string;
  timestamp: number;
  targetSec: number;
  durationSec: number;
  label: string;
}

export type PersistedRestTimerStatus = 'running' | 'paused';

export interface PersistedRestTimerState {
  id: string;
  status: PersistedRestTimerStatus;
  startedAt: number;
  targetDurationSeconds: number;
  endsAt: number;
  pausedAt: number | null;
  pausedRemainingMs: number | null;
  totalPausedMs: number;
  label: string;
  nextUp?: string;
}

export interface HeartRateSample {
  timestamp: number;
  workoutSecond: number;
  bpm: number;
  sessionId?: string;
  isSimulated?: boolean;
}

export interface HeartRateZoneBreakdown {
  zone1RecoverySec: number; // < 115 bpm
  zone2AerobicSec: number;  // 115-134 bpm
  zone3TempoSec: number;    // 135-154 bpm
  zone4ThresholdSec: number;// 155-174 bpm
  zone5AnaerobicSec: number;// >= 175 bpm
}

export interface HeartRateSessionData {
  sessionId?: string;
  connectedDeviceName?: string;
  currentBpm?: number;
  avgBpm: number;
  maxBpm: number;
  minBpm: number;
  samples: HeartRateSample[];
  zones?: HeartRateZoneBreakdown;
  batteryLevel?: number;
  isSimulated?: boolean;
}

export interface ActiveTimeInterval {
  startMs: number;
  endMs?: number;
}

export interface ActiveCardioBlockState {
  status: 'running' | 'paused' | 'completed';
  equipment: string;
  mode: CardioMode;
  targetDurationSec: number;
  elapsedSec: number;
  lastResumedAt?: number;
  startedAtMs?: number;
  activeIntervals?: ActiveTimeInterval[];
  intervals?: CardioIntervalConfig;
  currentRound?: number;
  phase?: 'work' | 'rest';
  phaseSecondsLeft?: number;
  caloriesKcal: number;
  distanceMeters?: number;
}

export interface WorkoutSessionLog {
  id: string;
  routineId: string;
  routineTitle: string;
  dayKey?: 'lun' | 'mar' | 'mer' | 'gio' | 'ven' | 'sab' | 'dom';
  date: string; // ISO date string
  startTime: number; // timestamp
  endTime?: number; // timestamp
  durationSec: number;
  completed: boolean;
  exerciseLogs: ExerciseLogItem[];
  metconLog?: MetconResultLog;
  cardioLog?: CardioResultLog;
  cardioSessionConfig?: CardioSessionConfig;
  cardioLiveState?: ActiveCardioBlockState;
  generalNotes?: string;
  fatigueAdjustmentsApplied?: boolean; // e.g. post-pallavolo adjustment
  
  // Real tracked rest time
  totalActualRestSec: number;
  averageRestSec: number;
  restPeriods: RestPeriodLog[];
  activeRestTimer?: PersistedRestTimerState | null;

  // Heart rate monitor & cardio telemetry
  heartRateData?: HeartRateSessionData;

  // Estimated caloric expenditure (kcal)
  estimatedCaloriesKcal?: number;
  calorieSource?: 'heart_rate' | 'hybrid' | 'exercises';

  // Guided Progression session metadata (optional)
  progressionMeta?: ActiveSessionProgressionMeta;
}

export type ProgressionApproachId = 'tidow_distribuito' | 'dup_ondulata' | 'lineare_forza';

export type TidowWeeklyDistribution = 'uniform' | 'two_same_third_light';

export interface ProgressionSetPrescription {
  percent: number; // % of reference 1RM (e.g., 63, 75, 87)
  reps: number;
  sets: number;
  label?: string;
}

export interface ProgressionDayPrescription {
  dayNumber: number; // 1, 2, 3
  label: string; // e.g. "Seduta Principale", "Richiamo Tecnico"
  focus: string;
  restSec: number;
  blocks: ProgressionSetPrescription[];
}

export interface ProgressionWeekPrescription {
  weekNumber: number;
  title: string;
  phase: string;
  methodTag: string; // e.g. "Carico Fisso", "Piramidale", "Falso Piramidale"
  coachingNote: string;
  days: ProgressionDayPrescription[];
}

export interface ProgressionProgramDefinition {
  id: ProgressionApproachId;
  name: string;
  shortName: string;
  authorTag: string;
  recommended?: boolean;
  totalWeeks: number;
  defaultDaysPerWeek: number;
  summary: string;
  methodologyNote: string;
  weeks: ProgressionWeekPrescription[];
}

export interface ProgressionLiftGoal {
  variantId: string;
  variantName: string;
  current1RM: number;
  target1RM: number;
  stepKg: number;
  roundingMode?: 'auto' | 'manual';
  latestEstimated1RM?: number;
}

export interface ProgressionLiftSessionSummary {
  variantId: string;
  variantName: string;
  targetVolumeKg: number;
  actualVolumeKg: number;
  completedSets: number;
  totalSets: number;
  adherencePct: number;
  bestEstimated1RM: number;
}

export interface ProgressionCompletedEntry {
  sessionId: string;
  date: string;
  weekNumber: number;
  dayInWeek: number;
  adherencePct: number;
  liftsSummary: ProgressionLiftSessionSummary[];
}

export interface ActiveProgressionPlan {
  id: string;
  approachId: ProgressionApproachId;
  approachName: string;
  startedAt: string;
  totalWeeks: number;
  daysPerWeek: number;
  weeklyDistribution?: TidowWeeklyDistribution;
  currentWeek: number; // 1-based
  currentDayInWeek: number; // 1-based
  status: 'active' | 'completed';
  lifts: ProgressionLiftGoal[];
  completedSessions: ProgressionCompletedEntry[];
  lastFeedback?: {
    date: string;
    adherencePct: number;
    tone: 'positive' | 'on_track' | 'caution';
    message: string;
    suggestion: string;
  };
}

export interface ActiveSessionProgressionMeta {
  planId: string;
  approachId: ProgressionApproachId;
  programName: string;
  weekNumber: number;
  totalWeeks: number;
  dayInWeek: number;
  daysPerWeek: number;
  weeklyDistribution?: TidowWeeklyDistribution;
  weekTitle: string;
  phase: string;
  methodTag: string;
  dayLabel: string;
  coachingNote: string;
  restSec: number;
}

export type VariantWeightHistorySource = 'session' | 'manual' | 'legacy';

export type VolumeSemanticsState =
  | 'ponderable'
  | 'non_ponderable'
  | 'unresolved'
  | 'unknown';

export interface VariantWeightHistoryEntry {
  date: string;
  sets: { weight?: number | null; reps?: number | null; completed: boolean }[];
  maxWeight: number | null;
  volumeKg: number | null;
  hasIncompleteVolumeData?: boolean;
  volumeSemantics?: VolumeSemanticsState;
  source?: VariantWeightHistorySource;
  sessionId?: string;
  timestampMs?: number;
  targetHit?: boolean;
  manualSnapshot?: ExerciseSemanticSnapshot;
}

export interface ExerciseVariantStats {
  variantId: string;
  variantName: string;
  maxWeightKg: number | null;
  lastUsedWeightKg: number | null;
  lastUsedReps: number | null;
  lastTrainedDate: string;
  history: VariantWeightHistoryEntry[];
  progressionStreak: number; // sessions closed with target reps
}
