import type {
  ActiveCardioBlockState,
  ActiveProgressionPlan,
  CardioResultLog,
  CardioSessionConfig,
  CardioUserProfile,
  ExerciseCategory,
  ExerciseLogItem,
  ExerciseMetricKind,
  ExerciseVariant,
  ExerciseVariantStats,
  HeartRateSessionData,
  MetconConfig,
  MetconEmomMode,
  MetconEnvironmentRequirement,
  MetconEquipmentToken,
  MetconInventoryPresetId,
  MetconPrescriptionUnit,
  MetconResultLog,
  MetconSeedOrigin,
  MetconUserInventory,
  MuscleGroup,
  ProgressionApproachId,
  ProgressionLiftGoal,
  RestPeriodLog,
  RoutineStandaloneBlock,
  SetEntry,
  SuperSetPair,
  WorkoutRoutine,
  WorkoutSessionLog,
} from '../types/workout';
import type { UiTheme } from '../context/ThemeContext';
import {
  STORAGE_KEYS,
  StorageErrorDetail,
  StorageLike,
  StorageTransactionEntry,
  applyStorageTransaction,
  resolveDefaultStorage,
  safeGetStorageItem,
} from './storagePersistence';
import {
  isBuiltInVariantId,
  stripArchivedMetadataForBuiltIn,
} from './exerciseSemantics';
import {
  isValidMetconEnvironmentRequirement,
  isValidMetconEquipmentToken,
  validateVariantMetconClassification,
} from './metconCatalog';
import {
  METCON_INVENTORY_PRESETS,
  createUnspecifiedMetconInventory,
} from './metconInventory';
import {
  VALID_METCON_EMOM_MODES,
  parsePrescribedSecondsValue
} from './metconTiming';
import { validateMetconMovementSemanticSnapshot } from './metconSemanticSnapshot';

export const BACKUP_FORMAT = 'irontrack-backup' as const;
export const BACKUP_SCHEMA_VERSION = 1 as const;
export const IRONTRACK_APP_VERSION = '0.0.0' as const;
export const MAX_BACKUP_BYTES = 15 * 1024 * 1024; // 15 MB

export interface IronTrackBackupPreferences {
  uiTheme: UiTheme;
  playedVolleyballFriday: boolean;
  prsResetAt: number | null;
  metconInventory?: MetconUserInventory;
}

export interface IronTrackBackupProgressions {
  activeProgression: ActiveProgressionPlan | null;
}

export interface IronTrackBackupData {
  routines: WorkoutRoutine[];
  variants: ExerciseVariant[];
  variantWeights: Record<string, ExerciseVariantStats>;
  sessionLogs: WorkoutSessionLog[];
  activeSession: WorkoutSessionLog | null;
  userProfile: CardioUserProfile;
  preferences: IronTrackBackupPreferences;
  progressions: IronTrackBackupProgressions;
}

export interface IronTrackBackupFileV1 {
  format: typeof BACKUP_FORMAT;
  schemaVersion: typeof BACKUP_SCHEMA_VERSION;
  appVersion: string;
  exportedAt: string;
  data: IronTrackBackupData;
}

export interface BackupSummary {
  sourceKind: 'v1' | 'legacy_unversioned';
  schemaVersion: number;
  appVersion: string;
  exportedAt: string;
  routinesCount: number;
  variantsCount: number;
  sessionsCount: number;
  prEntriesCount: number;
  hasActiveSession: boolean;
  hasActiveProgression: boolean;
  uiTheme: UiTheme;
  userProfile: CardioUserProfile;
}

export type LegacyPreservedField =
  | 'activeSession'
  | 'userProfile'
  | 'uiTheme'
  | 'playedVolleyballFriday'
  | 'prsResetAt'
  | 'activeProgression'
  | 'metconInventory';

export interface ValidatedBackupPayload {
  backup: IronTrackBackupFileV1;
  summary: BackupSummary;
  warnings: string[];
  /** Campi assenti in un backup legacy v0 che devono restare invariati nei dati locali correnti. */
  legacyPreservedFields?: LegacyPreservedField[];
}

export type BackupExportResult =
  | {
      ok: true;
      json: string;
      filename: string;
      backup: IronTrackBackupFileV1;
      summary: BackupSummary;
    }
  | {
      ok: false;
      error: string;
    };

export type BackupValidationResult =
  | {
      ok: true;
      payload: ValidatedBackupPayload;
    }
  | {
      ok: false;
      code:
        | 'EMPTY_INPUT'
        | 'PAYLOAD_TOO_LARGE'
        | 'INVALID_JSON'
        | 'INVALID_FORMAT'
        | 'MISSING_SCHEMA_VERSION'
        | 'UNSUPPORTED_FUTURE_VERSION'
        | 'UNSUPPORTED_VERSION'
        | 'VALIDATION_ERROR';
      error: string;
    };

export type BackupRestoreResult =
  | {
      ok: true;
      restoredData: IronTrackBackupData;
      summary: BackupSummary;
    }
  | {
      ok: false;
      rolledBack: true;
      failedKey: string;
      error: string;
      detail: StorageErrorDetail;
    }
  | {
      ok: false;
      rolledBack: false;
      criticalInconsistentState: true;
      failedKey: string;
      error: string;
      detail: StorageErrorDetail;
      rollbackErrors: StorageErrorDetail[];
    };

export interface BackupDefaultsFallback {
  userProfile: CardioUserProfile;
  uiTheme: UiTheme;
  playedVolleyballFriday: boolean;
  prsResetAt: number | null;
  metconInventory?: MetconUserInventory;
  activeSession?: WorkoutSessionLog | null;
  activeProgression?: ActiveProgressionPlan | null;
}

const VALID_DAY_KEYS = new Set<WorkoutRoutine['dayKey']>([
  'lun',
  'mar',
  'mer',
  'gio',
  'ven',
  'sab',
  'dom',
]);

const VALID_CATEGORIES = new Set<ExerciseCategory>([
  'fondamentale',
  'metabolico',
  'braccia',
  'cardio',
  'accessorio',
  'funzionale',
  'core',
]);

const VALID_MUSCLE_GROUPS = new Set<MuscleGroup>([
  'gambe',
  'petto',
  'dorso',
  'glutei',
  'spalle',
  'braccia',
  'core',
  'catena_posteriore',
  'full',
]);

const VALID_DEFAULT_UNITS = new Set<ExerciseVariant['defaultUnit']>([
  'kg',
  'kg_lato',
  'ripetizioni',
  'secondi',
  'metri',
  'calorie',
]);

const VALID_METCON_TYPES = new Set<MetconConfig['type']>([
  'amrap',
  'for_time',
  'rounds_cap',
  'emom',
  'tabata',
  'free',
]);

const VALID_METCON_PRESCRIPTION_UNITS = new Set<MetconPrescriptionUnit>([
  'ripetizioni',
  'calorie',
  'metri',
  'secondi',
]);

const VALID_METCON_SEED_ORIGINS = new Set<MetconSeedOrigin>(['auto', 'explicit']);
const METCON_RULES_VERSION_REGEX = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const METCON_CATALOG_FINGERPRINT_REGEX = /^fnv1a_[0-9a-f]{8}$/;

const VALID_APPROACH_IDS = new Set<ProgressionApproachId>([
  'tidow_distribuito',
  'dup_ondulata',
  'lineare_forza',
]);

const VALID_METRIC_KINDS = new Set<ExerciseMetricKind>([
  'weighted_bilateral',
  'weighted_per_side',
  'bodyweight_dynamic_strength',
  'bodyweight_non_ponderable',
  'isometric',
  'carry',
  'cardio',
  'med_ball_reps',
]);

const PONDERABLE_METRIC_KINDS = new Set<ExerciseMetricKind>([
  'weighted_bilateral',
  'weighted_per_side',
  'bodyweight_dynamic_strength',
]);

const NON_PONDERABLE_METRIC_KINDS = new Set<ExerciseMetricKind>([
  'bodyweight_non_ponderable',
  'isometric',
  'carry',
  'cardio',
  'med_ball_reps',
]);

const DYNAMIC_BW_DEFAULT_UNITS = new Set<ExerciseVariant['defaultUnit']>([
  'kg',
  'kg_lato',
  'ripetizioni',
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNonNegativeFinite(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0;
}

function isPositiveFinite(value: unknown): value is number {
  return isFiniteNumber(value) && value > 0;
}

function isValidDateString(value: unknown): value is string {
  if (!isNonEmptyString(value)) return false;
  return !Number.isNaN(Date.parse(value));
}

function cloneData<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function failValidation(path: string, reason: string): string {
  return `Dati non validi in "${path}": ${reason}.`;
}

function validateSetEntry(value: unknown, path: string): string | null {
  if (!isPlainObject(value)) return failValidation(path, 'atteso oggetto SetEntry');
  if (!isNonNegativeFinite(value.setNumber)) return failValidation(`${path}.setNumber`, 'numero non valido');
  if (!isNonNegativeFinite(value.targetWeight)) return failValidation(`${path}.targetWeight`, 'peso target non valido');
  if (
    value.actualWeight !== undefined &&
    value.actualWeight !== null &&
    !isNonNegativeFinite(value.actualWeight)
  ) {
    return failValidation(`${path}.actualWeight`, 'peso reale non valido');
  }
  if (!isNonNegativeFinite(value.targetReps)) return failValidation(`${path}.targetReps`, 'ripetizioni target non valide');
  if (
    value.actualReps !== undefined &&
    value.actualReps !== null &&
    !isNonNegativeFinite(value.actualReps)
  ) {
    return failValidation(`${path}.actualReps`, 'ripetizioni reali non valide');
  }
  if (typeof value.completed !== 'boolean') return failValidation(`${path}.completed`, 'atteso booleano');
  if (value.rpe !== undefined && !isFiniteNumber(value.rpe)) return failValidation(`${path}.rpe`, 'RPE non valido');
  if (value.targetPercent !== undefined && !isNonNegativeFinite(value.targetPercent)) {
    return failValidation(`${path}.targetPercent`, 'percentuale non valida');
  }
  if (value.setLabel !== undefined && typeof value.setLabel !== 'string') {
    return failValidation(`${path}.setLabel`, 'attesa stringa');
  }
  if (value.isExtra !== undefined && typeof value.isExtra !== 'boolean') {
    return failValidation(`${path}.isExtra`, 'atteso booleano');
  }
  return null;
}

function validateExerciseSemanticSnapshot(value: unknown, path: string): string | null {
  if (!isPlainObject(value)) return failValidation(path, 'atteso oggetto ExerciseSemanticSnapshot');
  if (value.formulaVersion !== 1) {
    return failValidation(`${path}.formulaVersion`, 'formulaVersion non supportata (atteso 1)');
  }
  if (typeof value.variantResolved !== 'boolean') {
    return failValidation(`${path}.variantResolved`, 'atteso booleano');
  }
  if (typeof value.is1RmEligible !== 'boolean') {
    return failValidation(`${path}.is1RmEligible`, 'atteso booleano');
  }
  if (typeof value.isProgressionEligible !== 'boolean') {
    return failValidation(`${path}.isProgressionEligible`, 'atteso booleano');
  }
  if (typeof value.isWeightedVolumeEligible !== 'boolean') {
    return failValidation(`${path}.isWeightedVolumeEligible`, 'atteso booleano');
  }
  if (typeof value.isDynamicBodyweightStrength !== 'boolean') {
    return failValidation(`${path}.isDynamicBodyweightStrength`, 'atteso booleano');
  }
  if (
    value.hasIncompleteVolumeData !== undefined &&
    typeof value.hasIncompleteVolumeData !== 'boolean'
  ) {
    return failValidation(`${path}.hasIncompleteVolumeData`, 'atteso booleano');
  }
  if (value.recordedVolumeKg !== null && !isNonNegativeFinite(value.recordedVolumeKg)) {
    return failValidation(`${path}.recordedVolumeKg`, 'volume registrato non valido');
  }

  if (value.variantResolved === false) {
    if (value.volumeSemantics !== 'unresolved') {
      return failValidation(
        `${path}.volumeSemantics`,
        'atteso "unresolved" quando variantResolved è false'
      );
    }
    if (
      value.is1RmEligible !== false ||
      value.isProgressionEligible !== false ||
      value.isWeightedVolumeEligible !== false ||
      value.isDynamicBodyweightStrength !== false
    ) {
      return failValidation(path, 'flag di idoneità devono essere false quando variantResolved è false');
    }
    if (value.recordedVolumeKg !== 0) {
      return failValidation(
        `${path}.recordedVolumeKg`,
        'atteso 0 quando variantResolved è false'
      );
    }
    const forbiddenKeys = [
      'resolvedVariantId',
      'metricKind',
      'defaultUnit',
      'category',
      'equipment',
      'parentPattern',
      'bodyweightKgUsed',
      'heightCmUsed',
      'hasIncompleteVolumeData',
    ] as const;
    for (const key of forbiddenKeys) {
      if (value[key] !== undefined) {
        return failValidation(
          `${path}.${key}`,
          'metadato non ammesso quando variantResolved è false'
        );
      }
    }
    return null;
  }

  if (value.volumeSemantics !== 'ponderable' && value.volumeSemantics !== 'non_ponderable') {
    return failValidation(
      `${path}.volumeSemantics`,
      'atteso "ponderable" o "non_ponderable" quando variantResolved è true'
    );
  }

  if (value.resolvedVariantId !== undefined && !isNonEmptyString(value.resolvedVariantId)) {
    return failValidation(`${path}.resolvedVariantId`, 'resolvedVariantId non valido');
  }
  if (!VALID_METRIC_KINDS.has(value.metricKind as ExerciseMetricKind)) {
    return failValidation(`${path}.metricKind`, 'metricKind non valido');
  }
  if (!VALID_DEFAULT_UNITS.has(value.defaultUnit as ExerciseVariant['defaultUnit'])) {
    return failValidation(`${path}.defaultUnit`, 'defaultUnit non valida');
  }
  if (value.category !== undefined && !VALID_CATEGORIES.has(value.category as ExerciseCategory)) {
    return failValidation(`${path}.category`, 'categoria non valida');
  }
  if (value.equipment !== undefined && !isNonEmptyString(value.equipment)) {
    return failValidation(`${path}.equipment`, 'equipment non valido');
  }
  if (value.parentPattern !== undefined && typeof value.parentPattern !== 'string') {
    return failValidation(`${path}.parentPattern`, 'attesa stringa');
  }

  const metricKind = value.metricKind as ExerciseMetricKind;
  const defaultUnit = value.defaultUnit as ExerciseVariant['defaultUnit'];

  if (value.volumeSemantics === 'non_ponderable') {
    if (!NON_PONDERABLE_METRIC_KINDS.has(metricKind)) {
      return failValidation(
        `${path}.metricKind`,
        `metricKind "${metricKind}" incompatibile con volumeSemantics "non_ponderable"`
      );
    }
    if (
      value.isWeightedVolumeEligible !== false ||
      value.isDynamicBodyweightStrength !== false ||
      value.is1RmEligible !== false ||
      value.isProgressionEligible !== false ||
      value.recordedVolumeKg !== 0 ||
      value.hasIncompleteVolumeData === true
    ) {
      return failValidation(
        path,
        'valori o flag incoerenti per snapshot resolved non ponderabile'
      );
    }
  } else {
    if (!PONDERABLE_METRIC_KINDS.has(metricKind)) {
      return failValidation(
        `${path}.metricKind`,
        `metricKind "${metricKind}" incompatibile con volumeSemantics "ponderable"`
      );
    }
    if (value.hasIncompleteVolumeData === true) {
      if (value.recordedVolumeKg !== null) {
        return failValidation(
          `${path}.recordedVolumeKg`,
          'atteso null quando hasIncompleteVolumeData è true'
        );
      }
    } else if (!isNonNegativeFinite(value.recordedVolumeKg)) {
      return failValidation(
        `${path}.recordedVolumeKg`,
        'atteso numero non negativo per snapshot ponderable completo'
      );
    }
    if (value.isWeightedVolumeEligible !== true) {
      return failValidation(
        `${path}.isWeightedVolumeEligible`,
        'atteso true per snapshot ponderable'
      );
    }
    if (value.is1RmEligible !== true) {
      return failValidation(
        `${path}.is1RmEligible`,
        'atteso true per snapshot ponderable'
      );
    }

    if (metricKind === 'weighted_bilateral') {
      if (defaultUnit !== 'kg') {
        return failValidation(
          `${path}.defaultUnit`,
          'atteso "kg" per metricKind "weighted_bilateral"'
        );
      }
      if (value.isDynamicBodyweightStrength !== false) {
        return failValidation(
          `${path}.isDynamicBodyweightStrength`,
          'atteso false per metricKind "weighted_bilateral"'
        );
      }
      if (value.isProgressionEligible !== true) {
        return failValidation(
          `${path}.isProgressionEligible`,
          'atteso true per metricKind "weighted_bilateral"'
        );
      }
    } else if (metricKind === 'weighted_per_side') {
      if (defaultUnit !== 'kg_lato') {
        return failValidation(
          `${path}.defaultUnit`,
          'atteso "kg_lato" per metricKind "weighted_per_side"'
        );
      }
      if (value.isDynamicBodyweightStrength !== false) {
        return failValidation(
          `${path}.isDynamicBodyweightStrength`,
          'atteso false per metricKind "weighted_per_side"'
        );
      }
      if (value.isProgressionEligible !== true) {
        return failValidation(
          `${path}.isProgressionEligible`,
          'atteso true per metricKind "weighted_per_side"'
        );
      }
    } else {
      // bodyweight_dynamic_strength
      if (!DYNAMIC_BW_DEFAULT_UNITS.has(defaultUnit)) {
        return failValidation(
          `${path}.defaultUnit`,
          `defaultUnit "${defaultUnit}" incompatibile con metricKind "bodyweight_dynamic_strength"`
        );
      }
      if (value.isDynamicBodyweightStrength !== true) {
        return failValidation(
          `${path}.isDynamicBodyweightStrength`,
          'atteso true per metricKind "bodyweight_dynamic_strength"'
        );
      }
      if (value.isProgressionEligible !== false) {
        return failValidation(
          `${path}.isProgressionEligible`,
          'atteso false per metricKind "bodyweight_dynamic_strength"'
        );
      }
    }
  }

  if (!value.isDynamicBodyweightStrength) {
    if (value.bodyweightKgUsed !== undefined) {
      return failValidation(
        `${path}.bodyweightKgUsed`,
        'bodyweightKgUsed non ammesso per esercizio non body-weight dinamico'
      );
    }
    if (value.heightCmUsed !== undefined) {
      return failValidation(
        `${path}.heightCmUsed`,
        'heightCmUsed non ammesso per esercizio non body-weight dinamico'
      );
    }
  } else {
    const hasBw = value.bodyweightKgUsed !== undefined;
    const hasHeight = value.heightCmUsed !== undefined;
    if (hasBw !== hasHeight) {
      return failValidation(
        path,
        'bodyweightKgUsed e heightCmUsed devono essere entrambi presenti o entrambi assenti'
      );
    }
    if (typeof value.recordedVolumeKg === 'number' && value.recordedVolumeKg > 0 && !hasBw) {
      return failValidation(
        path,
        'parametri biometrici richiesti per snapshot body-weight dinamico con volume positivo'
      );
    }
    if (
      hasBw &&
      (!isFiniteNumber(value.bodyweightKgUsed) || value.bodyweightKgUsed <= 30)
    ) {
      return failValidation(
        `${path}.bodyweightKgUsed`,
        'peso corporeo snapshot non valido (atteso numero finito > 30 kg)'
      );
    }
    if (
      hasHeight &&
      (!isFiniteNumber(value.heightCmUsed) || value.heightCmUsed <= 100)
    ) {
      return failValidation(
        `${path}.heightCmUsed`,
        'altezza snapshot non valida (atteso numero finito > 100 cm)'
      );
    }
  }

  return null;
}

function validateSuperSetPair(value: unknown, path: string): string | null {
  if (!isPlainObject(value)) return failValidation(path, 'atteso oggetto SuperSetPair');
  if (!isNonEmptyString(value.id)) return failValidation(`${path}.id`, 'id mancante');
  if (typeof value.code !== 'string') return failValidation(`${path}.code`, 'attesa stringa');
  if (typeof value.title !== 'string') return failValidation(`${path}.title`, 'attesa stringa');
  if (!isNonNegativeFinite(value.targetRounds)) return failValidation(`${path}.targetRounds`, 'numero non valido');
  if (!isNonNegativeFinite(value.restBetweenRoundsSec)) {
    return failValidation(`${path}.restBetweenRoundsSec`, 'recupero non valido');
  }

  for (const role of ['primary', 'secondary'] as const) {
    const slot = value[role];
    const slotPath = `${path}.${role}`;
    if (!isPlainObject(slot)) return failValidation(slotPath, 'atteso oggetto esercizio');
    if (!isNonEmptyString(slot.variantId)) return failValidation(`${slotPath}.variantId`, 'variantId mancante');
    if (typeof slot.label !== 'string') return failValidation(`${slotPath}.label`, 'label non valida');
    if (!isNonNegativeFinite(slot.targetSets)) return failValidation(`${slotPath}.targetSets`, 'targetSets non valido');
    if (typeof slot.targetReps !== 'string') return failValidation(`${slotPath}.targetReps`, 'targetReps non valido');
    if (!isNonNegativeFinite(slot.targetRepsNum)) {
      return failValidation(`${slotPath}.targetRepsNum`, 'targetRepsNum non valido');
    }
    if (typeof slot.type !== 'string') return failValidation(`${slotPath}.type`, 'type non valido');
  }

  return null;
}

function validateStandaloneBlock(value: unknown, path: string): string | null {
  if (!isPlainObject(value)) return failValidation(path, 'atteso oggetto RoutineStandaloneBlock');
  if (!isNonEmptyString(value.id)) return failValidation(`${path}.id`, 'id mancante');
  if (!isNonEmptyString(value.variantId)) return failValidation(`${path}.variantId`, 'variantId mancante');
  if (typeof value.label !== 'string') return failValidation(`${path}.label`, 'attesa stringa');
  if (!isNonNegativeFinite(value.targetSets)) return failValidation(`${path}.targetSets`, 'targetSets non valido');
  if (typeof value.targetReps !== 'string') return failValidation(`${path}.targetReps`, 'targetReps non valido');
  if (!isNonNegativeFinite(value.targetRepsNum)) {
    return failValidation(`${path}.targetRepsNum`, 'targetRepsNum non valido');
  }
  if (!isNonNegativeFinite(value.restBetweenSetsSec)) {
    return failValidation(`${path}.restBetweenSetsSec`, 'restBetweenSetsSec non valido');
  }
  if (!VALID_CATEGORIES.has(value.category as ExerciseCategory)) {
    return failValidation(`${path}.category`, 'categoria esercizio non valida');
  }
  return null;
}

function validateMetconMovements(value: unknown, path: string): string | null {
  if (!Array.isArray(value)) return failValidation(path, 'atteso array di movimenti');
  for (let i = 0; i < value.length; i++) {
    const m = value[i];
    const mPath = `${path}[${i}]`;
    if (!isPlainObject(m)) return failValidation(mPath, 'atteso oggetto movimento');
    if (!isNonEmptyString(m.name)) return failValidation(`${mPath}.name`, 'nome movimento mancante');
    if (typeof m.repsOrDist !== 'string') return failValidation(`${mPath}.repsOrDist`, 'attesa stringa');
    if (
      m.prescriptionUnit !== undefined &&
      (typeof m.prescriptionUnit !== 'string' ||
        !VALID_METCON_PRESCRIPTION_UNITS.has(m.prescriptionUnit as MetconPrescriptionUnit))
    ) {
      return failValidation(`${mPath}.prescriptionUnit`, 'unità prescrizione non valida');
    }
    if (m.weightKg !== undefined && !isNonNegativeFinite(m.weightKg)) {
      return failValidation(`${mPath}.weightKg`, 'peso non valido');
    }
    if (m.caloriesKcal !== undefined && !isNonNegativeFinite(m.caloriesKcal)) {
      return failValidation(`${mPath}.caloriesKcal`, 'calorie non valide');
    }
    if (m.distanceMeters !== undefined && !isNonNegativeFinite(m.distanceMeters)) {
      return failValidation(`${mPath}.distanceMeters`, 'distanza non valida');
    }
    if (m.durationSec !== undefined) {
      if (!isPositiveFinite(m.durationSec)) {
        return failValidation(`${mPath}.durationSec`, 'durata prescritta non valida');
      }
      if (m.prescriptionUnit !== 'secondi') {
        return failValidation(
          `${mPath}.durationSec`,
          'durationSec non coerente con unità prescrizione'
        );
      }
      const parsedSec = parsePrescribedSecondsValue(m.repsOrDist);
      if (parsedSec !== null && Math.abs(m.durationSec - parsedSec) > 1e-6) {
        return failValidation(
          `${mPath}.durationSec`,
          'durationSec non coerente con repsOrDist'
        );
      }
    }
    if (m.semanticSnapshot !== undefined) {
      const snapErr = validateMetconMovementSemanticSnapshot(
        m.semanticSnapshot,
        `${mPath}.semanticSnapshot`
      );
      if (snapErr) return snapErr;
    }
  }
  return null;
}

function validateMetconGenerationMetadata(value: unknown, path: string): string | null {
  if (!isPlainObject(value)) {
    return failValidation(path, 'atteso oggetto MetconGenerationMetadata');
  }
  if (value.engine !== 'irontrack_metcon_generator') {
    return failValidation(`${path}.engine`, 'engine di generazione metcon non valido');
  }
  if (
    typeof value.rulesVersion !== 'string' ||
    !METCON_RULES_VERSION_REGEX.test(value.rulesVersion)
  ) {
    return failValidation(`${path}.rulesVersion`, 'rulesVersion non valida');
  }
  if (!isNonEmptyString(value.seed)) {
    return failValidation(`${path}.seed`, 'seed mancante o non valido');
  }
  if (!VALID_METCON_SEED_ORIGINS.has(value.seedOrigin as MetconSeedOrigin)) {
    return failValidation(`${path}.seedOrigin`, 'seedOrigin non valido');
  }
  if (
    typeof value.catalogFingerprint !== 'string' ||
    !METCON_CATALOG_FINGERPRINT_REGEX.test(value.catalogFingerprint)
  ) {
    return failValidation(`${path}.catalogFingerprint`, 'catalogFingerprint non valido');
  }
  return null;
}

function validateMetconConfig(value: unknown, path: string): string | null {
  if (!isPlainObject(value)) return failValidation(path, 'atteso oggetto MetconConfig');
  if (!isNonEmptyString(value.id)) return failValidation(`${path}.id`, 'id mancante');
  if (typeof value.title !== 'string') return failValidation(`${path}.title`, 'attesa stringa');
  if (!VALID_METCON_TYPES.has(value.type as MetconConfig['type'])) {
    return failValidation(`${path}.type`, 'tipo metcon non valido');
  }
  if (!isNonNegativeFinite(value.durationSec)) return failValidation(`${path}.durationSec`, 'durationSec non valido');
  if (value.emomIntervalSec !== undefined && !isPositiveFinite(value.emomIntervalSec)) {
    return failValidation(`${path}.emomIntervalSec`, 'emomIntervalSec non valido');
  }
  if (value.emomMode !== undefined) {
    if (value.type !== 'emom') {
      return failValidation(`${path}.emomMode`, 'emomMode consentito solo per circuiti di tipo "emom"');
    }
    if (!VALID_METCON_EMOM_MODES.has(value.emomMode as MetconEmomMode)) {
      return failValidation(`${path}.emomMode`, 'emomMode non valido');
    }
  }
  const movErr = validateMetconMovements(value.movements, `${path}.movements`);
  if (movErr) return movErr;
  if (typeof value.instructions !== 'string') return failValidation(`${path}.instructions`, 'attesa stringa');
  if (value.generationMetadata !== undefined) {
    const metaErr = validateMetconGenerationMetadata(
      value.generationMetadata,
      `${path}.generationMetadata`
    );
    if (metaErr) return metaErr;
  }
  return null;
}

function validateRoutine(value: unknown, path: string): string | null {
  if (!isPlainObject(value)) return failValidation(path, 'atteso oggetto WorkoutRoutine');
  if (!isNonEmptyString(value.id)) return failValidation(`${path}.id`, 'id mancante');
  if (typeof value.title !== 'string') return failValidation(`${path}.title`, 'titolo non valido');
  if (typeof value.dayLabel !== 'string') return failValidation(`${path}.dayLabel`, 'dayLabel non valido');
  if (!VALID_DAY_KEYS.has(value.dayKey as WorkoutRoutine['dayKey'])) {
    return failValidation(`${path}.dayKey`, 'dayKey non valido');
  }
  if (typeof value.orderCode !== 'string') return failValidation(`${path}.orderCode`, 'orderCode non valido');
  if (typeof value.subtitle !== 'string') return failValidation(`${path}.subtitle`, 'subtitle non valido');
  if (typeof value.description !== 'string') return failValidation(`${path}.description`, 'description non valido');
  if (value.isRestDay !== undefined && typeof value.isRestDay !== 'boolean') {
    return failValidation(`${path}.isRestDay`, 'atteso booleano');
  }
  if (!Array.isArray(value.superSets)) return failValidation(`${path}.superSets`, 'atteso array');
  for (let i = 0; i < value.superSets.length; i++) {
    const err = validateSuperSetPair(value.superSets[i], `${path}.superSets[${i}]`);
    if (err) return err;
  }
  if (value.standaloneExercises !== undefined) {
    if (!Array.isArray(value.standaloneExercises)) {
      return failValidation(`${path}.standaloneExercises`, 'atteso array');
    }
    for (let i = 0; i < value.standaloneExercises.length; i++) {
      const err = validateStandaloneBlock(
        value.standaloneExercises[i],
        `${path}.standaloneExercises[${i}]`
      );
      if (err) return err;
    }
  }
  if (value.metcon !== undefined) {
    const err = validateMetconConfig(value.metcon, `${path}.metcon`);
    if (err) return err;
  }
  if (value.cardio !== undefined) {
    if (!isPlainObject(value.cardio)) return failValidation(`${path}.cardio`, 'atteso oggetto');
    if (typeof value.cardio.title !== 'string') return failValidation(`${path}.cardio.title`, 'attesa stringa');
    if (typeof value.cardio.equipment !== 'string') return failValidation(`${path}.cardio.equipment`, 'attesa stringa');
    if (!isNonNegativeFinite(value.cardio.durationMin)) {
      return failValidation(`${path}.cardio.durationMin`, 'durationMin non valido');
    }
  }
  if (value.rulesNotes !== undefined && (!Array.isArray(value.rulesNotes) || !value.rulesNotes.every(n => typeof n === 'string'))) {
    return failValidation(`${path}.rulesNotes`, 'atteso array di stringhe');
  }
  return null;
}

function validateVariant(value: unknown, path: string): string | null {
  if (!isPlainObject(value)) return failValidation(path, 'atteso oggetto ExerciseVariant');
  if (!isNonEmptyString(value.id)) return failValidation(`${path}.id`, 'id mancante');
  if (!isNonEmptyString(value.name)) return failValidation(`${path}.name`, 'name mancante');
  if (typeof value.parentPattern !== 'string') return failValidation(`${path}.parentPattern`, 'attesa stringa');
  if (!VALID_CATEGORIES.has(value.category as ExerciseCategory)) {
    return failValidation(`${path}.category`, 'categoria non valida');
  }
  if (!VALID_MUSCLE_GROUPS.has(value.muscleGroup as MuscleGroup)) {
    return failValidation(`${path}.muscleGroup`, 'gruppo muscolare non valido');
  }
  if (!isNonEmptyString(value.equipment)) return failValidation(`${path}.equipment`, 'equipment mancante');
  if (!VALID_DEFAULT_UNITS.has(value.defaultUnit as ExerciseVariant['defaultUnit'])) {
    return failValidation(`${path}.defaultUnit`, 'defaultUnit non valida');
  }
  if (typeof value.progressionRule !== 'string') {
    return failValidation(`${path}.progressionRule`, 'attesa stringa');
  }
  if (typeof value.isDefaultInPdf !== 'boolean') {
    return failValidation(`${path}.isDefaultInPdf`, 'atteso booleano');
  }
  if (value.suggestedStepKg !== undefined && !isNonNegativeFinite(value.suggestedStepKg)) {
    return failValidation(`${path}.suggestedStepKg`, 'step non valido');
  }
  if (value.isArchived !== undefined && typeof value.isArchived !== 'boolean') {
    return failValidation(`${path}.isArchived`, 'atteso booleano');
  }
  if (value.archivedAt !== undefined && !isNonNegativeFinite(value.archivedAt)) {
    return failValidation(`${path}.archivedAt`, 'timestamp non valido');
  }
  const m1Validation = validateVariantMetconClassification(
    value as Partial<ExerciseVariant>,
    path
  );
  if (!m1Validation.valid) {
    return failValidation(path, m1Validation.errors[0]);
  }
  return null;
}

function sanitizeBackupVariantsBuiltIns(variants: ExerciseVariant[]): {
  variants: ExerciseVariant[];
  strippedBuiltInCount: number;
} {
  let strippedBuiltInCount = 0;
  const sanitized = variants.map(variant => {
    if (
      isBuiltInVariantId(variant.id) &&
      (variant.isArchived !== undefined || variant.archivedAt !== undefined)
    ) {
      strippedBuiltInCount += 1;
      return stripArchivedMetadataForBuiltIn(variant);
    }
    return variant;
  });
  return { variants: sanitized, strippedBuiltInCount };
}

function validateVariantWeightsMap(value: unknown, path: string): string | null {
  if (!isPlainObject(value)) return failValidation(path, 'atteso oggetto mappa pesi');
  for (const [key, entry] of Object.entries(value)) {
    const ePath = `${path}.${key}`;
    if (!isPlainObject(entry)) return failValidation(ePath, 'atteso oggetto ExerciseVariantStats');
    if (!isNonEmptyString(entry.variantId)) return failValidation(`${ePath}.variantId`, 'variantId mancante');
    if (typeof entry.variantName !== 'string') return failValidation(`${ePath}.variantName`, 'variantName non valido');
    if (entry.maxWeightKg !== null && !isNonNegativeFinite(entry.maxWeightKg)) {
      return failValidation(`${ePath}.maxWeightKg`, 'numero non valido');
    }
    if (entry.lastUsedWeightKg !== null && !isNonNegativeFinite(entry.lastUsedWeightKg)) {
      return failValidation(`${ePath}.lastUsedWeightKg`, 'numero non valido');
    }
    if (entry.lastUsedReps !== null && !isNonNegativeFinite(entry.lastUsedReps)) {
      return failValidation(`${ePath}.lastUsedReps`, 'numero non valido');
    }
    if (typeof entry.lastTrainedDate !== 'string') {
      return failValidation(`${ePath}.lastTrainedDate`, 'data non valida');
    }
    if (!isNonNegativeFinite(entry.progressionStreak)) {
      return failValidation(`${ePath}.progressionStreak`, 'numero non valido');
    }
    if (!Array.isArray(entry.history)) return failValidation(`${ePath}.history`, 'atteso array');
    for (let i = 0; i < entry.history.length; i++) {
      const h = entry.history[i];
      const hPath = `${ePath}.history[${i}]`;
      if (!isPlainObject(h)) return failValidation(hPath, 'atteso oggetto history');
      if (!isValidDateString(h.date)) return failValidation(`${hPath}.date`, 'data non valida');
      if (h.maxWeight !== null && !isNonNegativeFinite(h.maxWeight)) {
        return failValidation(`${hPath}.maxWeight`, 'numero non valido');
      }
      if (
        h.hasIncompleteVolumeData !== undefined &&
        typeof h.hasIncompleteVolumeData !== 'boolean'
      ) {
        return failValidation(`${hPath}.hasIncompleteVolumeData`, 'atteso booleano');
      }
      if (h.hasIncompleteVolumeData === true) {
        if (h.volumeSemantics !== 'ponderable') {
          return failValidation(
            `${hPath}.hasIncompleteVolumeData`,
            'ammesso solo quando volumeSemantics è "ponderable"'
          );
        }
        if (h.volumeKg !== null) {
          return failValidation(`${hPath}.volumeKg`, 'atteso null quando hasIncompleteVolumeData è true');
        }
      } else if (h.volumeKg !== null && !isNonNegativeFinite(h.volumeKg)) {
        return failValidation(`${hPath}.volumeKg`, 'numero non valido');
      }
      if (!Array.isArray(h.sets)) return failValidation(`${hPath}.sets`, 'atteso array');
      if (
        h.volumeSemantics !== undefined &&
        h.volumeSemantics !== 'ponderable' &&
        h.volumeSemantics !== 'non_ponderable' &&
        h.volumeSemantics !== 'unresolved' &&
        h.volumeSemantics !== 'unknown'
      ) {
        return failValidation(`${hPath}.volumeSemantics`, 'semantica volume non valida');
      }
      if (
        h.source !== undefined &&
        h.source !== 'session' &&
        h.source !== 'manual' &&
        h.source !== 'legacy'
      ) {
        return failValidation(`${hPath}.source`, 'sorgente history non valida');
      }
      if (h.sessionId !== undefined && !isNonEmptyString(h.sessionId)) {
        return failValidation(`${hPath}.sessionId`, 'sessionId non valido');
      }
      if (h.timestampMs !== undefined && !isNonNegativeFinite(h.timestampMs)) {
        return failValidation(`${hPath}.timestampMs`, 'timestampMs non valido');
      }
      if (h.targetHit !== undefined && typeof h.targetHit !== 'boolean') {
        return failValidation(`${hPath}.targetHit`, 'atteso booleano');
      }
      for (let j = 0; j < h.sets.length; j++) {
        const s = h.sets[j];
        if (!isPlainObject(s)) return failValidation(`${hPath}.sets[${j}]`, 'atteso oggetto');
        const validWeight =
          s.weight === undefined || s.weight === null || isNonNegativeFinite(s.weight);
        const validReps =
          s.reps === undefined || s.reps === null || isNonNegativeFinite(s.reps);
        if (!validWeight || !validReps || typeof s.completed !== 'boolean') {
          return failValidation(`${hPath}.sets[${j}]`, 'valori serie non validi');
        }
      }
      if (h.manualSnapshot !== undefined) {
        const snapErr = validateExerciseSemanticSnapshot(
          h.manualSnapshot,
          `${hPath}.manualSnapshot`
        );
        if (snapErr) return snapErr;
      }
    }
  }
  return null;
}

function validateHeartRateSessionData(value: unknown, path: string): string | null {
  if (!isPlainObject(value)) return failValidation(path, 'atteso oggetto HeartRateSessionData');
  if (value.sessionId !== undefined && typeof value.sessionId !== 'string') {
    return failValidation(`${path}.sessionId`, 'attesa stringa sessionId');
  }
  if (value.isSimulated !== undefined && typeof value.isSimulated !== 'boolean') {
    return failValidation(`${path}.isSimulated`, 'atteso booleano isSimulated');
  }
  if (!isNonNegativeFinite(value.avgBpm)) return failValidation(`${path}.avgBpm`, 'numero non valido');
  if (!isNonNegativeFinite(value.maxBpm)) return failValidation(`${path}.maxBpm`, 'numero non valido');
  if (!isNonNegativeFinite(value.minBpm)) return failValidation(`${path}.minBpm`, 'numero non valido');
  if (!Array.isArray(value.samples)) return failValidation(`${path}.samples`, 'atteso array');
  for (let i = 0; i < value.samples.length; i++) {
    const s = value.samples[i];
    if (!isPlainObject(s)) return failValidation(`${path}.samples[${i}]`, 'atteso campione FC');
    if (
      !isFiniteNumber(s.timestamp) ||
      !isNonNegativeFinite(s.workoutSecond) ||
      !isNonNegativeFinite(s.bpm)
    ) {
      return failValidation(`${path}.samples[${i}]`, 'valori campione FC non validi');
    }
    if (s.sessionId !== undefined && typeof s.sessionId !== 'string') {
      return failValidation(`${path}.samples[${i}].sessionId`, 'attesa stringa sessionId');
    }
    if (s.isSimulated !== undefined && typeof s.isSimulated !== 'boolean') {
      return failValidation(`${path}.samples[${i}].isSimulated`, 'atteso booleano isSimulated');
    }
  }
  if (value.zones !== undefined) {
    if (!isPlainObject(value.zones)) return failValidation(`${path}.zones`, 'atteso oggetto zone');
    const zoneKeys = [
      'zone1RecoverySec',
      'zone2AerobicSec',
      'zone3TempoSec',
      'zone4ThresholdSec',
      'zone5AnaerobicSec',
    ] as const;
    for (const k of zoneKeys) {
      if (!isNonNegativeFinite(value.zones[k])) return failValidation(`${path}.zones.${k}`, 'numero non valido');
    }
  }
  return null;
}

function validateSessionLog(value: unknown, path: string): string | null {
  if (!isPlainObject(value)) return failValidation(path, 'atteso oggetto WorkoutSessionLog');
  if (!isNonEmptyString(value.id)) return failValidation(`${path}.id`, 'id mancante');
  if (!isNonEmptyString(value.routineId)) return failValidation(`${path}.routineId`, 'routineId mancante');
  if (typeof value.routineTitle !== 'string') return failValidation(`${path}.routineTitle`, 'routineTitle non valido');
  if (value.dayKey !== undefined && !VALID_DAY_KEYS.has(value.dayKey as WorkoutRoutine['dayKey'])) {
    return failValidation(`${path}.dayKey`, 'dayKey non valido');
  }
  if (!isValidDateString(value.date)) return failValidation(`${path}.date`, 'data sessione non valida');
  if (!isNonNegativeFinite(value.startTime)) return failValidation(`${path}.startTime`, 'startTime non valido');
  if (value.endTime !== undefined && !isNonNegativeFinite(value.endTime)) {
    return failValidation(`${path}.endTime`, 'endTime non valido');
  }
  if (!isNonNegativeFinite(value.durationSec)) return failValidation(`${path}.durationSec`, 'durationSec non valido');
  if (typeof value.completed !== 'boolean') return failValidation(`${path}.completed`, 'atteso booleano');

  if (!Array.isArray(value.exerciseLogs)) return failValidation(`${path}.exerciseLogs`, 'atteso array');
  for (let i = 0; i < value.exerciseLogs.length; i++) {
    const ex = value.exerciseLogs[i];
    const exPath = `${path}.exerciseLogs[${i}]`;
    if (!isPlainObject(ex)) return failValidation(exPath, 'atteso oggetto ExerciseLogItem');
    if (!isNonEmptyString(ex.variantId)) return failValidation(`${exPath}.variantId`, 'variantId mancante');
    if (typeof ex.variantName !== 'string') return failValidation(`${exPath}.variantName`, 'attesa stringa');
    if (typeof ex.isFondamentale !== 'boolean') return failValidation(`${exPath}.isFondamentale`, 'atteso booleano');
    if (!Array.isArray(ex.sets)) return failValidation(`${exPath}.sets`, 'atteso array serie');
    for (let j = 0; j < ex.sets.length; j++) {
      const sErr = validateSetEntry(ex.sets[j], `${exPath}.sets[${j}]`);
      if (sErr) return sErr;
    }
    if (ex.semanticSnapshot !== undefined) {
      const snapErr = validateExerciseSemanticSnapshot(
        ex.semanticSnapshot,
        `${exPath}.semanticSnapshot`
      );
      if (snapErr) return snapErr;
    }
  }

  if (!isNonNegativeFinite(value.totalActualRestSec)) {
    return failValidation(`${path}.totalActualRestSec`, 'numero non valido');
  }
  if (!isNonNegativeFinite(value.averageRestSec)) {
    return failValidation(`${path}.averageRestSec`, 'numero non valido');
  }
  if (!Array.isArray(value.restPeriods)) return failValidation(`${path}.restPeriods`, 'atteso array');
  for (let i = 0; i < value.restPeriods.length; i++) {
    const rp = value.restPeriods[i];
    if (!isPlainObject(rp)) return failValidation(`${path}.restPeriods[${i}]`, 'atteso oggetto RestPeriodLog');
    if (
      !isFiniteNumber(rp.timestamp) ||
      !isNonNegativeFinite(rp.targetSec) ||
      !isNonNegativeFinite(rp.durationSec) ||
      typeof rp.label !== 'string' ||
      (rp.restId !== undefined && !isNonEmptyString(rp.restId))
    ) {
      return failValidation(`${path}.restPeriods[${i}]`, 'valori recupero non validi');
    }
  }

  if (value.metconLog !== undefined) {
    const m = value.metconLog;
    const mPath = `${path}.metconLog`;
    if (!isPlainObject(m)) return failValidation(mPath, 'atteso oggetto MetconResultLog');
    if (typeof m.title !== 'string') return failValidation(`${mPath}.title`, 'attesa stringa');
    if (!VALID_METCON_TYPES.has(m.type as MetconResultLog['type'])) {
      return failValidation(`${mPath}.type`, 'tipo metcon non valido');
    }
    const movErr = validateMetconMovements(m.movements, `${mPath}.movements`);
    if (movErr) return movErr;
    if (!isNonNegativeFinite(m.roundsCompleted)) return failValidation(`${mPath}.roundsCompleted`, 'numero non valido');
    if (!isNonNegativeFinite(m.partialReps)) return failValidation(`${mPath}.partialReps`, 'numero non valido');
    if (!isNonNegativeFinite(m.elapsedTimeSec)) return failValidation(`${mPath}.elapsedTimeSec`, 'numero non valido');
    if (m.emomIntervalSec !== undefined && !isPositiveFinite(m.emomIntervalSec)) {
      return failValidation(`${mPath}.emomIntervalSec`, 'emomIntervalSec non valido');
    }
    if (m.emomMode !== undefined) {
      if (m.type !== 'emom') {
        return failValidation(`${mPath}.emomMode`, 'emomMode consentito solo per circuiti di tipo "emom"');
      }
      if (!VALID_METCON_EMOM_MODES.has(m.emomMode as MetconEmomMode)) {
        return failValidation(`${mPath}.emomMode`, 'emomMode non valido');
      }
    }
    if (m.instructions !== undefined && typeof m.instructions !== 'string') {
      return failValidation(`${mPath}.instructions`, 'attesa stringa');
    }
    if (typeof m.sensations !== 'string') return failValidation(`${mPath}.sensations`, 'attesa stringa');
    if (m.generationMetadata !== undefined) {
      const metaErr = validateMetconGenerationMetadata(
        m.generationMetadata,
        `${mPath}.generationMetadata`
      );
      if (metaErr) return metaErr;
    }
  }

  if (value.cardioLog !== undefined) {
    const c = value.cardioLog;
    const cPath = `${path}.cardioLog`;
    if (!isPlainObject(c)) return failValidation(cPath, 'atteso oggetto CardioResultLog');
    if (!isNonEmptyString(c.equipment)) return failValidation(`${cPath}.equipment`, 'equipment mancante');
    if (!isNonNegativeFinite(c.durationMin)) return failValidation(`${cPath}.durationMin`, 'durata non valida');
    if (typeof c.sensations !== 'string') return failValidation(`${cPath}.sensations`, 'attesa stringa');
    if (c.distanceMeters !== undefined && !isNonNegativeFinite(c.distanceMeters)) {
      return failValidation(`${cPath}.distanceMeters`, 'distanza non valida');
    }
    if (c.caloriesKcal !== undefined && !isNonNegativeFinite(c.caloriesKcal)) {
      return failValidation(`${cPath}.caloriesKcal`, 'calorie non valide');
    }
  }

  if (value.cardioSessionConfig !== undefined) {
    const cfg = value.cardioSessionConfig;
    const cfgPath = `${path}.cardioSessionConfig`;
    if (!isPlainObject(cfg)) return failValidation(cfgPath, 'atteso oggetto CardioSessionConfig');
    if (!isNonEmptyString(cfg.activity)) return failValidation(`${cfgPath}.activity`, 'activity mancante');
    if (typeof cfg.activityLabel !== 'string') return failValidation(`${cfgPath}.activityLabel`, 'attesa stringa');
    if (cfg.mode !== 'steady' && cfg.mode !== 'intervals') {
      return failValidation(`${cfgPath}.mode`, 'mode cardio non valido');
    }
  }

  if (value.cardioLiveState !== undefined) {
    const ls = value.cardioLiveState;
    const lsPath = `${path}.cardioLiveState`;
    if (!isPlainObject(ls)) return failValidation(lsPath, 'atteso oggetto ActiveCardioBlockState');
    if (ls.status !== 'running' && ls.status !== 'paused' && ls.status !== 'completed') {
      return failValidation(`${lsPath}.status`, 'stato cardio non valido');
    }
    if (!isNonNegativeFinite(ls.targetDurationSec) || !isNonNegativeFinite(ls.elapsedSec) || !isNonNegativeFinite(ls.caloriesKcal)) {
      return failValidation(lsPath, 'metriche cardioLiveState non valide');
    }
  }

  if (value.heartRateData !== undefined) {
    const hrErr = validateHeartRateSessionData(value.heartRateData, `${path}.heartRateData`);
    if (hrErr) return hrErr;
  }

  if (value.estimatedCaloriesKcal !== undefined && !isNonNegativeFinite(value.estimatedCaloriesKcal)) {
    return failValidation(`${path}.estimatedCaloriesKcal`, 'calorie stimate non valide');
  }

  if (value.activeRestTimer !== undefined && value.activeRestTimer !== null) {
    const rt = value.activeRestTimer;
    const rtPath = `${path}.activeRestTimer`;
    if (!isPlainObject(rt)) return failValidation(rtPath, 'atteso oggetto PersistedRestTimerState');
    if (!isNonEmptyString(rt.id)) return failValidation(`${rtPath}.id`, 'id timer mancante');
    if (rt.status !== 'running' && rt.status !== 'paused') {
      return failValidation(`${rtPath}.status`, 'stato timer non valido');
    }
    if (!isNonNegativeFinite(rt.startedAt) || rt.startedAt <= 0) {
      return failValidation(`${rtPath}.startedAt`, 'startedAt non valido');
    }
    if (!isNonNegativeFinite(rt.targetDurationSeconds)) {
      return failValidation(`${rtPath}.targetDurationSeconds`, 'targetDurationSeconds non valido');
    }
    if (!isNonNegativeFinite(rt.endsAt)) {
      return failValidation(`${rtPath}.endsAt`, 'endsAt non valido');
    }
    if (!isNonNegativeFinite(rt.totalPausedMs)) {
      return failValidation(`${rtPath}.totalPausedMs`, 'totalPausedMs non valido');
    }
    if (typeof rt.label !== 'string') {
      return failValidation(`${rtPath}.label`, 'label non valida');
    }
    if (rt.nextUp !== undefined && typeof rt.nextUp !== 'string') {
      return failValidation(`${rtPath}.nextUp`, 'nextUp non valido');
    }
    if (rt.status === 'paused') {
      if (!isNonNegativeFinite(rt.pausedAt) || rt.pausedAt <= 0) {
        return failValidation(`${rtPath}.pausedAt`, 'pausedAt non valido');
      }
      if (!isNonNegativeFinite(rt.pausedRemainingMs)) {
        return failValidation(`${rtPath}.pausedRemainingMs`, 'pausedRemainingMs non valido');
      }
    } else {
      if (rt.pausedAt !== undefined && rt.pausedAt !== null) {
        return failValidation(`${rtPath}.pausedAt`, 'atteso null su timer in esecuzione');
      }
      if (rt.pausedRemainingMs !== undefined && rt.pausedRemainingMs !== null) {
        return failValidation(`${rtPath}.pausedRemainingMs`, 'atteso null su timer in esecuzione');
      }
    }
  }

  return null;
}

function validateUserProfile(value: unknown, path: string): string | null {
  if (!isPlainObject(value)) return failValidation(path, 'atteso oggetto profilo biometrico');
  if (value.gender !== 'uomo' && value.gender !== 'donna') {
    return failValidation(`${path}.gender`, 'valore atteso "uomo" o "donna"');
  }
  if (!isFiniteNumber(value.weightKg) || value.weightKg < 25 || value.weightKg > 350) {
    return failValidation(`${path}.weightKg`, 'peso corporeo fuori intervallo valido (25-350 kg)');
  }
  if (!isFiniteNumber(value.heightCm) || value.heightCm < 90 || value.heightCm > 260) {
    return failValidation(`${path}.heightCm`, 'altezza fuori intervallo valido (90-260 cm)');
  }
  if (!isFiniteNumber(value.age) || value.age < 10 || value.age > 120) {
    return failValidation(`${path}.age`, 'età fuori intervallo valido (10-120 anni)');
  }
  return null;
}

function validateActiveProgression(value: unknown, path: string): string | null {
  if (value === null) return null;
  if (!isPlainObject(value)) return failValidation(path, 'atteso null o oggetto ActiveProgressionPlan');
  if (!isNonEmptyString(value.id)) return failValidation(`${path}.id`, 'id mancante');
  if (!VALID_APPROACH_IDS.has(value.approachId as ProgressionApproachId)) {
    return failValidation(`${path}.approachId`, 'approccio progressione non valido');
  }
  if (typeof value.approachName !== 'string') return failValidation(`${path}.approachName`, 'attesa stringa');
  if (!isValidDateString(value.startedAt)) return failValidation(`${path}.startedAt`, 'data inizio non valida');
  if (!isFiniteNumber(value.totalWeeks) || value.totalWeeks < 1) {
    return failValidation(`${path}.totalWeeks`, 'totalWeeks non valido');
  }
  if (!isFiniteNumber(value.daysPerWeek) || value.daysPerWeek < 1) {
    return failValidation(`${path}.daysPerWeek`, 'daysPerWeek non valido');
  }
  if (!isFiniteNumber(value.currentWeek) || value.currentWeek < 1 || value.currentWeek > value.totalWeeks) {
    return failValidation(`${path}.currentWeek`, 'currentWeek incoerente rispetto a totalWeeks');
  }
  if (
    !isFiniteNumber(value.currentDayInWeek) ||
    value.currentDayInWeek < 1 ||
    value.currentDayInWeek > value.daysPerWeek
  ) {
    return failValidation(`${path}.currentDayInWeek`, 'currentDayInWeek incoerente rispetto a daysPerWeek');
  }
  if (value.status !== 'active' && value.status !== 'completed') {
    return failValidation(`${path}.status`, 'stato progressione non valido');
  }
  if (!Array.isArray(value.lifts)) return failValidation(`${path}.lifts`, 'atteso array lifts');
  for (let i = 0; i < value.lifts.length; i++) {
    const l = value.lifts[i];
    const lPath = `${path}.lifts[${i}]`;
    if (!isPlainObject(l)) return failValidation(lPath, 'atteso oggetto ProgressionLiftGoal');
    if (!isNonEmptyString(l.variantId) || typeof l.variantName !== 'string') {
      return failValidation(lPath, 'identificativo alzata mancante');
    }
    if (!isNonNegativeFinite(l.current1RM) || !isNonNegativeFinite(l.target1RM) || !isNonNegativeFinite(l.stepKg)) {
      return failValidation(lPath, 'valori 1RM/step non validi');
    }
  }
  if (!Array.isArray(value.completedSessions)) {
    return failValidation(`${path}.completedSessions`, 'atteso array completedSessions');
  }
  return null;
}

function validateUniqueIds(items: Array<{ id: string }>, path: string): string | null {
  const seen = new Set<string>();
  for (let i = 0; i < items.length; i++) {
    const id = items[i].id;
    if (seen.has(id)) {
      return failValidation(`${path}[${i}].id`, `ID duplicato "${id}"`);
    }
    seen.add(id);
  }
  return null;
}

const VALID_INVENTORY_PRESET_IDS = new Set<MetconInventoryPresetId>([
  'bodyweight_only',
  'home_gym_essential',
  'full_gym',
  'custom',
]);

const OFFICIAL_INVENTORY_PRESETS_BY_ID = new Map(
  METCON_INVENTORY_PRESETS.map(preset => [preset.id, preset])
);

function setsHaveSameTokens<T>(a: readonly T[], b: readonly T[]): boolean {
  const setA = new Set(a);
  const setB = new Set(b);
  if (setA.size !== setB.size) return false;
  for (const item of setA) {
    if (!setB.has(item)) return false;
  }
  return true;
}

function validateMetconUserInventoryStrict(value: unknown, path: string): string | null {
  if (!isPlainObject(value)) {
    return failValidation(path, 'atteso oggetto MetconUserInventory');
  }

  if (value.availabilityState !== 'unspecified' && value.availabilityState !== 'specified') {
    return failValidation(
      `${path}.availabilityState`,
      'valore atteso "unspecified" o "specified"'
    );
  }

  if (value.availabilityState === 'unspecified') {
    if (value.availableEquipment !== null) {
      return failValidation(
        `${path}.availableEquipment`,
        'atteso null quando availabilityState è "unspecified"'
      );
    }
    if (value.availableEnvironment !== null) {
      return failValidation(
        `${path}.availableEnvironment`,
        'atteso null quando availabilityState è "unspecified"'
      );
    }
    if (value.presetId !== null) {
      return failValidation(
        `${path}.presetId`,
        'atteso null quando availabilityState è "unspecified"'
      );
    }
    if (value.isCustomized !== false) {
      return failValidation(
        `${path}.isCustomized`,
        'atteso false quando availabilityState è "unspecified"'
      );
    }
    if (value.updatedAt !== null) {
      return failValidation(
        `${path}.updatedAt`,
        'atteso null quando availabilityState è "unspecified"'
      );
    }
    return null;
  }

  if (!Array.isArray(value.availableEquipment)) {
    return failValidation(
      `${path}.availableEquipment`,
      'atteso array di token attrezzatura quando availabilityState è "specified"'
    );
  }
  const seenEquipment = new Set<MetconEquipmentToken>();
  for (let i = 0; i < value.availableEquipment.length; i++) {
    const token = value.availableEquipment[i];
    if (!isValidMetconEquipmentToken(token)) {
      return failValidation(
        `${path}.availableEquipment[${i}]`,
        `token attrezzatura non riconosciuto (${String(token)})`
      );
    }
    if (seenEquipment.has(token)) {
      return failValidation(
        `${path}.availableEquipment[${i}]`,
        `token attrezzatura duplicato "${token}"`
      );
    }
    seenEquipment.add(token);
  }

  if (!Array.isArray(value.availableEnvironment)) {
    return failValidation(
      `${path}.availableEnvironment`,
      'atteso array di requisiti ambientali quando availabilityState è "specified"'
    );
  }
  const seenEnvironment = new Set<MetconEnvironmentRequirement>();
  for (let i = 0; i < value.availableEnvironment.length; i++) {
    const token = value.availableEnvironment[i];
    if (!isValidMetconEnvironmentRequirement(token)) {
      return failValidation(
        `${path}.availableEnvironment[${i}]`,
        `token requisito ambientale non riconosciuto (${String(token)})`
      );
    }
    if (seenEnvironment.has(token)) {
      return failValidation(
        `${path}.availableEnvironment[${i}]`,
        `token requisito ambientale duplicato "${token}"`
      );
    }
    seenEnvironment.add(token);
  }

  if (
    typeof value.presetId !== 'string' ||
    !VALID_INVENTORY_PRESET_IDS.has(value.presetId as MetconInventoryPresetId)
  ) {
    return failValidation(
      `${path}.presetId`,
      'presetId non valido per inventario "specified"'
    );
  }

  if (typeof value.isCustomized !== 'boolean') {
    return failValidation(`${path}.isCustomized`, 'atteso booleano');
  }

  const presetId = value.presetId as MetconInventoryPresetId;
  if (presetId === 'custom') {
    if (value.isCustomized !== true) {
      return failValidation(
        `${path}.isCustomized`,
        'atteso true quando presetId è "custom"'
      );
    }
  } else {
    const officialPreset = OFFICIAL_INVENTORY_PRESETS_BY_ID.get(presetId);
    if (!officialPreset) {
      return failValidation(`${path}.presetId`, 'preset ufficiale non riconosciuto');
    }
    const matchesOfficial =
      setsHaveSameTokens(officialPreset.equipment, Array.from(seenEquipment)) &&
      setsHaveSameTokens(officialPreset.environment, Array.from(seenEnvironment));
    const expectedIsCustomized = !matchesOfficial;
    if (value.isCustomized !== expectedIsCustomized) {
      return failValidation(
        `${path}.isCustomized`,
        `isCustomized (${String(value.isCustomized)}) incoerente rispetto al preset "${presetId}"`
      );
    }
  }

  if (value.updatedAt !== null && !isNonNegativeFinite(value.updatedAt)) {
    return failValidation(
      `${path}.updatedAt`,
      'atteso null o timestamp numerico non negativo finito'
    );
  }

  return null;
}

function validateBackupDataObject(data: unknown): string | null {
  if (!isPlainObject(data)) {
    return 'La sezione "data" del backup è mancante o non è un oggetto valido.';
  }

  if (!Array.isArray(data.routines)) return failValidation('data.routines', 'atteso array');
  for (let i = 0; i < data.routines.length; i++) {
    const err = validateRoutine(data.routines[i], `data.routines[${i}]`);
    if (err) return err;
  }
  const dupRoutines = validateUniqueIds(data.routines as WorkoutRoutine[], 'data.routines');
  if (dupRoutines) return dupRoutines;

  if (!Array.isArray(data.variants)) return failValidation('data.variants', 'atteso array');
  for (let i = 0; i < data.variants.length; i++) {
    const err = validateVariant(data.variants[i], `data.variants[${i}]`);
    if (err) return err;
  }
  const dupVariants = validateUniqueIds(data.variants as ExerciseVariant[], 'data.variants');
  if (dupVariants) return dupVariants;

  const weightsErr = validateVariantWeightsMap(data.variantWeights, 'data.variantWeights');
  if (weightsErr) return weightsErr;

  if (!Array.isArray(data.sessionLogs)) return failValidation('data.sessionLogs', 'atteso array');
  for (let i = 0; i < data.sessionLogs.length; i++) {
    const err = validateSessionLog(data.sessionLogs[i], `data.sessionLogs[${i}]`);
    if (err) return err;
  }
  const dupSessions = validateUniqueIds(data.sessionLogs as WorkoutSessionLog[], 'data.sessionLogs');
  if (dupSessions) return dupSessions;

  if (data.activeSession !== null) {
    const activeErr = validateSessionLog(data.activeSession, 'data.activeSession');
    if (activeErr) return activeErr;
  }

  const profileErr = validateUserProfile(data.userProfile, 'data.userProfile');
  if (profileErr) return profileErr;

  if (!isPlainObject(data.preferences)) {
    return failValidation('data.preferences', 'atteso oggetto preferenze');
  }
  if (data.preferences.uiTheme !== 'dark' && data.preferences.uiTheme !== 'apple3d') {
    return failValidation('data.preferences.uiTheme', 'valore atteso "dark" o "apple3d"');
  }
  if (typeof data.preferences.playedVolleyballFriday !== 'boolean') {
    return failValidation('data.preferences.playedVolleyballFriday', 'atteso booleano');
  }
  if (data.preferences.prsResetAt !== null && !isNonNegativeFinite(data.preferences.prsResetAt)) {
    return failValidation('data.preferences.prsResetAt', 'atteso null o timestamp numerico valido');
  }
  if (data.preferences.metconInventory !== undefined) {
    const invErr = validateMetconUserInventoryStrict(
      data.preferences.metconInventory,
      'data.preferences.metconInventory'
    );
    if (invErr) return invErr;
  }

  if (!isPlainObject(data.progressions)) {
    return failValidation('data.progressions', 'atteso oggetto progressions');
  }
  const progErr = validateActiveProgression(
    data.progressions.activeProgression,
    'data.progressions.activeProgression'
  );
  if (progErr) return progErr;

  return null;
}

/**
 * Converte il formato di export legacy non versionato (generato dalla versione pre-Prompt 03:
 * `{ routines, variants, variantWeights, sessionLogs, activeProgression, exportedAt }`)
 * nello schema v1, validando rigorosamente ogni sezione.
 */
export function isLegacyUnversionedBackup(raw: Record<string, unknown>): boolean {
  return (
    raw.format === undefined &&
    raw.schemaVersion === undefined &&
    Array.isArray(raw.routines) &&
    Array.isArray(raw.variants) &&
    isPlainObject(raw.variantWeights) &&
    Array.isArray(raw.sessionLogs)
  );
}

export function buildBackupSummary(
  backup: IronTrackBackupFileV1,
  sourceKind: BackupSummary['sourceKind'] = 'v1'
): BackupSummary {
  const { data } = backup;
  return {
    sourceKind,
    schemaVersion: backup.schemaVersion,
    appVersion: backup.appVersion,
    exportedAt: backup.exportedAt,
    routinesCount: data.routines.length,
    variantsCount: data.variants.length,
    sessionsCount: data.sessionLogs.length,
    prEntriesCount: Object.keys(data.variantWeights).length,
    hasActiveSession: data.activeSession !== null,
    hasActiveProgression: data.progressions.activeProgression !== null,
    uiTheme: data.preferences.uiTheme,
    userProfile: cloneData(data.userProfile),
  };
}

export function formatBackupFilename(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const y = date.getFullYear();
  const m = pad(date.getMonth() + 1);
  const d = pad(date.getDate());
  const hh = pad(date.getHours());
  const mm = pad(date.getMinutes());
  return `irontrack-backup-${y}-${m}-${d}-${hh}${mm}.json`;
}

/**
 * Costruisce, valida e serializza un backup completo v1 senza mutare gli oggetti originali.
 */
export function createBackupExport(
  state: IronTrackBackupData,
  options?: { exportedAt?: Date; appVersion?: string }
): BackupExportResult {
  try {
    const exportedDate = options?.exportedAt ?? new Date();
    if (Number.isNaN(exportedDate.getTime())) {
      return { ok: false, error: 'Timestamp di esportazione non valido.' };
    }

    const clonedPreferences = cloneData(state.preferences);
    if (clonedPreferences.metconInventory === undefined) {
      clonedPreferences.metconInventory = createUnspecifiedMetconInventory();
    }

    const clonedData: IronTrackBackupData = {
      routines: cloneData(state.routines),
      variants: sanitizeBackupVariantsBuiltIns(cloneData(state.variants)).variants,
      variantWeights: cloneData(state.variantWeights),
      sessionLogs: cloneData(state.sessionLogs),
      activeSession: state.activeSession ? cloneData(state.activeSession) : null,
      userProfile: cloneData(state.userProfile),
      preferences: clonedPreferences,
      progressions: cloneData(state.progressions),
    };

    const backup: IronTrackBackupFileV1 = {
      format: BACKUP_FORMAT,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      appVersion: options?.appVersion || IRONTRACK_APP_VERSION,
      exportedAt: exportedDate.toISOString(),
      data: clonedData,
    };

    const validationError = validateBackupDataObject(backup.data);
    if (validationError) {
      return {
        ok: false,
        error: `Impossibile esportare il backup: ${validationError}`,
      };
    }

    const json = JSON.stringify(backup, null, 2);
    return {
      ok: true,
      json,
      filename: formatBackupFilename(exportedDate),
      backup,
      summary: buildBackupSummary(backup, 'v1'),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      error: `Errore durante la preparazione del backup: ${msg}`,
    };
  }
}

interface ResolvedLocalState {
  activeSession: WorkoutSessionLog | null;
  userProfile: CardioUserProfile;
  uiTheme: UiTheme;
  playedVolleyballFriday: boolean;
  prsResetAt: number | null;
  metconInventory?: MetconUserInventory;
  activeProgression: ActiveProgressionPlan | null;
}

function readLocalStateForLegacyPreservation(
  defaults: BackupDefaultsFallback,
  explicitStorage?: StorageLike | null
): ResolvedLocalState {
  const storage = resolveDefaultStorage(explicitStorage);

  let activeSession: WorkoutSessionLog | null = defaults.activeSession
    ? cloneData(defaults.activeSession)
    : null;
  let userProfile: CardioUserProfile = cloneData(defaults.userProfile);
  let uiTheme: UiTheme = defaults.uiTheme;
  let playedVolleyballFriday = Boolean(defaults.playedVolleyballFriday);
  let prsResetAt: number | null =
    defaults.prsResetAt !== null && isNonNegativeFinite(defaults.prsResetAt)
      ? defaults.prsResetAt
      : null;
  let metconInventory: MetconUserInventory | undefined = defaults.metconInventory
    ? cloneData(defaults.metconInventory)
    : undefined;
  let activeProgression: ActiveProgressionPlan | null = defaults.activeProgression
    ? cloneData(defaults.activeProgression)
    : null;

  if (!storage) {
    return {
      activeSession,
      userProfile,
      uiTheme,
      playedVolleyballFriday,
      prsResetAt,
      metconInventory,
      activeProgression,
    };
  }

  const activeSessionRes = safeGetStorageItem(STORAGE_KEYS.ACTIVE_SESSION, storage);
  if (activeSessionRes.ok && activeSessionRes.value !== null) {
    try {
      const parsedActive = JSON.parse(activeSessionRes.value);
      if (parsedActive === null) {
        activeSession = null;
      } else if (validateSessionLog(parsedActive, 'local.activeSession') === null) {
        activeSession = cloneData(parsedActive as WorkoutSessionLog);
      }
    } catch {
      // Mantiene fallback corrente se il valore locale salvato non è interpretabile
    }
  }

  const profileRes = safeGetStorageItem(STORAGE_KEYS.USER_BIOMETRICS, storage);
  if (profileRes.ok && profileRes.value !== null) {
    try {
      const parsedProfile = JSON.parse(profileRes.value);
      if (validateUserProfile(parsedProfile, 'local.userProfile') === null) {
        userProfile = cloneData(parsedProfile as CardioUserProfile);
      }
    } catch {
      // Mantiene fallback corrente
    }
  }

  const themeRes = safeGetStorageItem(STORAGE_KEYS.UI_THEME, storage);
  if (themeRes.ok && (themeRes.value === 'dark' || themeRes.value === 'apple3d')) {
    uiTheme = themeRes.value;
  }

  const volleyballRes = safeGetStorageItem(STORAGE_KEYS.VOLLEYBALL_FRIDAY, storage);
  if (volleyballRes.ok && volleyballRes.value !== null) {
    try {
      const parsedVolleyball = JSON.parse(volleyballRes.value);
      if (typeof parsedVolleyball === 'boolean') {
        playedVolleyballFriday = parsedVolleyball;
      }
    } catch {
      // Mantiene fallback corrente
    }
  }

  const prsResetRes = safeGetStorageItem(STORAGE_KEYS.PRS_RESET_AT, storage);
  if (prsResetRes.ok && prsResetRes.value !== null) {
    try {
      const parsedPrsReset = JSON.parse(prsResetRes.value);
      if (parsedPrsReset === null || isNonNegativeFinite(parsedPrsReset)) {
        prsResetAt = parsedPrsReset;
      }
    } catch {
      // Mantiene fallback corrente
    }
  }

  const metconInvRes = safeGetStorageItem(STORAGE_KEYS.METCON_INVENTORY, storage);
  if (metconInvRes.ok && metconInvRes.value !== null) {
    try {
      const parsedInv = JSON.parse(metconInvRes.value);
      if (validateMetconUserInventoryStrict(parsedInv, 'local.metconInventory') === null) {
        metconInventory = cloneData(parsedInv as MetconUserInventory);
      }
    } catch {
      // Mantiene fallback corrente
    }
  }

  const activeProgRes = safeGetStorageItem(STORAGE_KEYS.ACTIVE_PROGRESSION, storage);
  if (activeProgRes.ok && activeProgRes.value !== null) {
    try {
      const parsedProg = JSON.parse(activeProgRes.value);
      if (validateActiveProgression(parsedProg, 'local.activeProgression') === null) {
        activeProgression = cloneData(parsedProg as ActiveProgressionPlan | null);
      }
    } catch {
      // Mantiene fallback corrente
    }
  }

  return {
    activeSession,
    userProfile,
    uiTheme,
    playedVolleyballFriday,
    prsResetAt,
    metconInventory,
    activeProgression,
  };
}

/**
 * Valida un file JSON importato (v1 o legacy pre-versionamento) in modo completamente
 * indipendente dalla UI e senza modificare lo stato applicativo o localStorage.
 */
export function validateAndParseBackup(
  rawJsonText: string,
  defaults: BackupDefaultsFallback,
  explicitStorage?: StorageLike | null
): BackupValidationResult {
  if (typeof rawJsonText !== 'string' || rawJsonText.trim().length === 0) {
    return {
      ok: false,
      code: 'EMPTY_INPUT',
      error: 'Il file o il testo del backup è vuoto.',
    };
  }

  const byteLength =
    typeof TextEncoder !== 'undefined'
      ? new TextEncoder().encode(rawJsonText).length
      : rawJsonText.length * 2;
  if (byteLength > MAX_BACKUP_BYTES) {
    return {
      ok: false,
      code: 'PAYLOAD_TOO_LARGE',
      error: `Il file supera il limite massimo consentito (${Math.round(MAX_BACKUP_BYTES / (1024 * 1024))} MB).`,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJsonText);
  } catch {
    return {
      ok: false,
      code: 'INVALID_JSON',
      error: 'Sintassi JSON non valida: il file è malformato o troncato.',
    };
  }

  if (!isPlainObject(parsed)) {
    return {
      ok: false,
      code: 'INVALID_FORMAT',
      error: 'Il file JSON non contiene un oggetto di backup IronTrack valido.',
    };
  }

  // Percorso 1: formato legacy non versionato (pre-Prompt 03)
  if (isLegacyUnversionedBackup(parsed)) {
    if (parsed.exportedAt !== undefined && !isValidDateString(parsed.exportedAt)) {
      return {
        ok: false,
        code: 'VALIDATION_ERROR',
        error: failValidation('exportedAt', 'data di esportazione legacy non valida'),
      };
    }

    const localState = readLocalStateForLegacyPreservation(defaults, explicitStorage);
    const preservedFields: LegacyPreservedField[] = [];
    const legacyPrefs = isPlainObject(parsed.preferences) ? parsed.preferences : undefined;

    const hasActiveSession = parsed.activeSession !== undefined;
    if (!hasActiveSession) preservedFields.push('activeSession');

    const hasUserProfile = parsed.userProfile !== undefined;
    if (!hasUserProfile) preservedFields.push('userProfile');

    const rawUiTheme = legacyPrefs?.uiTheme ?? parsed.uiTheme;
    const hasUiTheme = rawUiTheme !== undefined;
    if (!hasUiTheme) preservedFields.push('uiTheme');

    const rawVolleyball = legacyPrefs?.playedVolleyballFriday ?? parsed.playedVolleyballFriday;
    const hasVolleyball = rawVolleyball !== undefined;
    if (!hasVolleyball) preservedFields.push('playedVolleyballFriday');

    const rawPrsResetAt = legacyPrefs?.prsResetAt ?? parsed.prsResetAt;
    const hasPrsResetAt = rawPrsResetAt !== undefined;
    if (!hasPrsResetAt) preservedFields.push('prsResetAt');

    const hasPrefsMetconInventory =
      legacyPrefs !== undefined &&
      Object.prototype.hasOwnProperty.call(legacyPrefs, 'metconInventory');
    const hasTopLevelMetconInventory = Object.prototype.hasOwnProperty.call(
      parsed,
      'metconInventory'
    );
    const hasMetconInventory = hasPrefsMetconInventory || hasTopLevelMetconInventory;
    const rawMetconInventory = hasPrefsMetconInventory
      ? legacyPrefs.metconInventory
      : hasTopLevelMetconInventory
        ? parsed.metconInventory
        : undefined;
    if (!hasMetconInventory) preservedFields.push('metconInventory');

    const hasActiveProgression = parsed.activeProgression !== undefined;
    if (!hasActiveProgression) preservedFields.push('activeProgression');

    const normalizedData: IronTrackBackupData = {
      routines: cloneData(parsed.routines as WorkoutRoutine[]),
      variants: cloneData(parsed.variants as ExerciseVariant[]),
      variantWeights: cloneData(parsed.variantWeights as Record<string, ExerciseVariantStats>),
      sessionLogs: cloneData(parsed.sessionLogs as WorkoutSessionLog[]),
      activeSession: hasActiveSession
        ? cloneData(parsed.activeSession as WorkoutSessionLog | null)
        : localState.activeSession,
      userProfile: hasUserProfile
        ? cloneData(parsed.userProfile as CardioUserProfile)
        : localState.userProfile,
      preferences: {
        uiTheme: hasUiTheme ? (rawUiTheme as UiTheme) : localState.uiTheme,
        playedVolleyballFriday: hasVolleyball
          ? (rawVolleyball as boolean)
          : localState.playedVolleyballFriday,
        prsResetAt: hasPrsResetAt ? (rawPrsResetAt as number | null) : localState.prsResetAt,
        ...(hasMetconInventory
          ? { metconInventory: cloneData(rawMetconInventory as MetconUserInventory) }
          : localState.metconInventory !== undefined
            ? { metconInventory: localState.metconInventory }
            : {}),
      },
      progressions: {
        activeProgression: hasActiveProgression
          ? cloneData(parsed.activeProgression as ActiveProgressionPlan | null)
          : localState.activeProgression,
      },
    };

    const validationErr = validateBackupDataObject(normalizedData);
    if (validationErr) {
      return {
        ok: false,
        code: 'VALIDATION_ERROR',
        error: validationErr,
      };
    }

    const sanitizedBuiltIns = sanitizeBackupVariantsBuiltIns(normalizedData.variants);
    normalizedData.variants = sanitizedBuiltIns.variants;

    const legacyWarnings = [
      'Backup legacy non versionato rilevato: sessione attiva, profilo biometrico, tema UI e preferenze assenti nel file verranno preservati dai dati locali correnti.',
    ];
    if (sanitizedBuiltIns.strippedBuiltInCount > 0) {
      legacyWarnings.push(
        'Le varianti predefinite di sistema marcate come archiviate nel backup sono state ripristinate come attive.'
      );
    }

    const legacyExportedAt =
      typeof parsed.exportedAt === 'string' ? parsed.exportedAt : new Date(0).toISOString();
    const convertedBackup: IronTrackBackupFileV1 = {
      format: BACKUP_FORMAT,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      appVersion: 'legacy-v0',
      exportedAt: legacyExportedAt,
      data: normalizedData,
    };

    return {
      ok: true,
      payload: {
        backup: convertedBackup,
        summary: buildBackupSummary(convertedBackup, 'legacy_unversioned'),
        legacyPreservedFields: preservedFields,
        warnings: legacyWarnings,
      },
    };
  }

  // Percorso 2: formato versionato IronTrack
  if (parsed.format !== BACKUP_FORMAT) {
    return {
      ok: false,
      code: 'INVALID_FORMAT',
      error:
        'File non riconosciuto come backup IronTrack (campo "format" mancante o non corrispondente a "irontrack-backup").',
    };
  }

  if (parsed.schemaVersion === undefined || parsed.schemaVersion === null) {
    return {
      ok: false,
      code: 'MISSING_SCHEMA_VERSION',
      error: 'Campo "schemaVersion" mancante nel backup.',
    };
  }

  if (typeof parsed.schemaVersion !== 'number' || !Number.isInteger(parsed.schemaVersion)) {
    return {
      ok: false,
      code: 'UNSUPPORTED_VERSION',
      error: 'Campo "schemaVersion" non valido: atteso numero intero.',
    };
  }

  if (parsed.schemaVersion > BACKUP_SCHEMA_VERSION) {
    return {
      ok: false,
      code: 'UNSUPPORTED_FUTURE_VERSION',
      error: `Versione backup v${parsed.schemaVersion} non supportata da questa versione di IronTrack (supporto massimo: v${BACKUP_SCHEMA_VERSION}). Aggiorna l'app prima di importare.`,
    };
  }

  if (parsed.schemaVersion !== BACKUP_SCHEMA_VERSION) {
    return {
      ok: false,
      code: 'UNSUPPORTED_VERSION',
      error: `Versione schema v${parsed.schemaVersion} non supportata.`,
    };
  }

  if (!isValidDateString(parsed.exportedAt)) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      error: failValidation('exportedAt', 'timestamp ISO 8601 mancante o non valido'),
    };
  }

  if (parsed.appVersion !== undefined && typeof parsed.appVersion !== 'string') {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      error: failValidation('appVersion', 'attesa stringa'),
    };
  }

  const dataErr = validateBackupDataObject(parsed.data);
  if (dataErr) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      error: dataErr,
    };
  }

  const clonedData = cloneData(parsed.data as IronTrackBackupData);
  const sanitizedBuiltIns = sanitizeBackupVariantsBuiltIns(clonedData.variants);
  clonedData.variants = sanitizedBuiltIns.variants;

  const validatedBackup: IronTrackBackupFileV1 = {
    format: BACKUP_FORMAT,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    appVersion: typeof parsed.appVersion === 'string' ? parsed.appVersion : IRONTRACK_APP_VERSION,
    exportedAt: parsed.exportedAt,
    data: clonedData,
  };

  const warnings: string[] = [];
  if (sanitizedBuiltIns.strippedBuiltInCount > 0) {
    warnings.push(
      'Le varianti predefinite di sistema marcate come archiviate nel backup sono state ripristinate come attive.'
    );
  }

  const preservedFields: LegacyPreservedField[] = [];
  if (clonedData.preferences.metconInventory === undefined) {
    preservedFields.push('metconInventory');
    const localState = readLocalStateForLegacyPreservation(defaults, explicitStorage);
    if (localState.metconInventory !== undefined) {
      clonedData.preferences.metconInventory = localState.metconInventory;
    }
    warnings.push(
      'Backup v1 precedente privo di inventario METCON: l’inventario locale corrente verrà preservato.'
    );
  }

  return {
    ok: true,
    payload: {
      backup: validatedBackup,
      summary: buildBackupSummary(validatedBackup, 'v1'),
      warnings,
      ...(preservedFields.length > 0 ? { legacyPreservedFields: preservedFields } : {}),
    },
  };
}

/**
 * Risolve il payload definitivo di ripristino integrando eventuali campi legacy v0
 * preservati dallo storage locale corrente, senza modificare lo storage.
 */
export function resolveBackupDataForRestore(
  payload: ValidatedBackupPayload,
  explicitStorage?: StorageLike | null
): IronTrackBackupData {
  const { data } = payload.backup;
  const preserved = new Set<LegacyPreservedField>(payload.legacyPreservedFields ?? []);
  const resolvedData = cloneData(data);
  resolvedData.variants = sanitizeBackupVariantsBuiltIns(resolvedData.variants).variants;

  if (preserved.size > 0) {
    const currentFromTarget = readLocalStateForLegacyPreservation(
      {
        userProfile: data.userProfile,
        uiTheme: data.preferences.uiTheme,
        playedVolleyballFriday: data.preferences.playedVolleyballFriday,
        prsResetAt: data.preferences.prsResetAt,
        metconInventory: data.preferences.metconInventory,
        activeSession: data.activeSession,
        activeProgression: data.progressions.activeProgression,
      },
      explicitStorage
    );
    if (preserved.has('activeSession')) {
      resolvedData.activeSession = currentFromTarget.activeSession;
    }
    if (preserved.has('userProfile')) {
      resolvedData.userProfile = currentFromTarget.userProfile;
    }
    if (preserved.has('uiTheme')) {
      resolvedData.preferences.uiTheme = currentFromTarget.uiTheme;
    }
    if (preserved.has('playedVolleyballFriday')) {
      resolvedData.preferences.playedVolleyballFriday = currentFromTarget.playedVolleyballFriday;
    }
    if (preserved.has('prsResetAt')) {
      resolvedData.preferences.prsResetAt = currentFromTarget.prsResetAt;
    }
    if (preserved.has('metconInventory') && currentFromTarget.metconInventory !== undefined) {
      resolvedData.preferences.metconInventory = currentFromTarget.metconInventory;
    }
    if (preserved.has('activeProgression')) {
      resolvedData.progressions.activeProgression = currentFromTarget.activeProgression;
    }
  }

  return resolvedData;
}

/**
 * Converte il payload validato in transazione multi-chiave su localStorage
 * con snapshot preventivo, verifica di scrittura e rollback garantito.
 */
export function executeBackupRestore(
  payload: ValidatedBackupPayload,
  explicitStorage?: StorageLike | null
): BackupRestoreResult {
  const resolvedData = resolveBackupDataForRestore(payload, explicitStorage);
  const preserved = new Set<LegacyPreservedField>(payload.legacyPreservedFields ?? []);

  let entries: StorageTransactionEntry[];
  try {
    entries = [
      { key: STORAGE_KEYS.ROUTINES, value: JSON.stringify(resolvedData.routines) },
      { key: STORAGE_KEYS.VARIANTS, value: JSON.stringify(resolvedData.variants) },
      { key: STORAGE_KEYS.VARIANT_WEIGHTS, value: JSON.stringify(resolvedData.variantWeights) },
      { key: STORAGE_KEYS.SESSION_LOGS, value: JSON.stringify(resolvedData.sessionLogs) },
    ];

    if (!preserved.has('activeSession')) {
      entries.push({
        key: STORAGE_KEYS.ACTIVE_SESSION,
        value: resolvedData.activeSession ? JSON.stringify(resolvedData.activeSession) : null,
      });
    }

    if (!preserved.has('activeProgression')) {
      entries.push({
        key: STORAGE_KEYS.ACTIVE_PROGRESSION,
        value: resolvedData.progressions.activeProgression
          ? JSON.stringify(resolvedData.progressions.activeProgression)
          : null,
      });
    }

    if (!preserved.has('playedVolleyballFriday')) {
      entries.push({
        key: STORAGE_KEYS.VOLLEYBALL_FRIDAY,
        value: JSON.stringify(resolvedData.preferences.playedVolleyballFriday),
      });
    }

    if (!preserved.has('prsResetAt')) {
      entries.push({
        key: STORAGE_KEYS.PRS_RESET_AT,
        value:
          resolvedData.preferences.prsResetAt !== null
            ? JSON.stringify(resolvedData.preferences.prsResetAt)
            : null,
      });
    }

    if (!preserved.has('userProfile')) {
      entries.push({
        key: STORAGE_KEYS.USER_BIOMETRICS,
        value: JSON.stringify(resolvedData.userProfile),
      });
    }

    if (!preserved.has('metconInventory')) {
      const inv = resolvedData.preferences.metconInventory;
      entries.push({
        key: STORAGE_KEYS.METCON_INVENTORY,
        value:
          inv && inv.availabilityState === 'specified'
            ? JSON.stringify(inv)
            : null,
      });
    }

    if (!preserved.has('uiTheme')) {
      entries.push({
        key: STORAGE_KEYS.UI_THEME,
        value: resolvedData.preferences.uiTheme,
      });
    }
  } catch (err) {
    const detail: StorageErrorDetail = {
      code: 'SERIALIZATION_ERROR',
      message: `Errore durante la serializzazione dei dati di ripristino: ${
        err instanceof Error ? err.message : String(err)
      }`,
    };
    return {
      ok: false,
      rolledBack: true,
      failedKey: '',
      error: detail.message,
      detail,
    };
  }

  const txResult = applyStorageTransaction(entries, explicitStorage);
  if (txResult.ok) {
    return {
      ok: true,
      restoredData: resolvedData,
      summary: payload.summary,
    };
  }

  if (txResult.rolledBack) {
    return {
      ok: false,
      rolledBack: true,
      failedKey: txResult.failedKey,
      error: `Ripristino interrotto (${txResult.error.message}). I dati precedenti sono stati ripristinati integralmente tramite rollback.`,
      detail: txResult.error,
    };
  }

  return {
    ok: false,
    rolledBack: false,
    criticalInconsistentState: true,
    failedKey: txResult.failedKey,
    error:
      'ATTENZIONE: Il ripristino è fallito e anche il rollback automatico ha riscontrato errori. Lo stato locale potrebbe risultare parzialmente incoerente: NON chiudere e NON aggiornare l’applicazione finché non esporti i dati disponibili o liberi spazio nel browser.',
    detail: txResult.error,
    rollbackErrors: txResult.rollbackErrors,
  };
}
