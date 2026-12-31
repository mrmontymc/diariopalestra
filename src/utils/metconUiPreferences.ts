import type {
  ConditioningProfileId,
  MetconIntensityLevel
} from '../types/metconEngine';
import type { TechnicalComplexityLevel } from '../types/workout';
import { TECHNICAL_COMPLEXITY_LEVELS } from './metconCatalog';
import { DEFAULT_METCON_USER_LEVEL } from './metconHardFilter';
import {
  CONDITIONING_PROFILE_IDS,
  METCON_INTENSITY_LEVELS
} from './metconProfiles';
import type { MetconGenerationUiOptions } from './metconUiOptions';
import {
  safeGetStorageItem,
  safeSetJson,
  STORAGE_KEYS,
  type StorageLike,
  type StorageResult
} from './storagePersistence';

export type PersistedConditioningProfilePreference =
  | 'auto'
  | ConditioningProfileId;

export interface MetconGeneratorUiPreferencesV1 {
  readonly schemaVersion: 1;
  readonly conditioningGoal: PersistedConditioningProfilePreference;
  readonly effortLevel?: MetconIntensityLevel;
  readonly experienceLevel: TechnicalComplexityLevel;
}

export const DEFAULT_METCON_GENERATOR_UI_PREFS: MetconGeneratorUiPreferencesV1 =
  Object.freeze({
    schemaVersion: 1,
    conditioningGoal: 'auto',
    effortLevel: undefined,
    experienceLevel: DEFAULT_METCON_USER_LEVEL
  });

const VALID_CONDITIONING_PROFILE_SET = new Set<string>(CONDITIONING_PROFILE_IDS);
const VALID_INTENSITY_SET = new Set<string>(METCON_INTENSITY_LEVELS);
const VALID_EXPERIENCE_SET = new Set<string>(TECHNICAL_COMPLEXITY_LEVELS);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getDefaultUiOptions(): MetconGenerationUiOptions {
  return {
    profileId: undefined,
    intensity: undefined,
    userLevel: DEFAULT_METCON_USER_LEVEL
  };
}

function parseConditioningProfile(value: unknown): ConditioningProfileId | undefined {
  if (value === 'auto' || value === undefined || value === null || value === '') {
    return undefined;
  }
  if (typeof value === 'string' && VALID_CONDITIONING_PROFILE_SET.has(value)) {
    return value as ConditioningProfileId;
  }
  return undefined;
}

function parseEffortLevel(value: unknown): MetconIntensityLevel | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  if (typeof value === 'string' && VALID_INTENSITY_SET.has(value)) {
    return value as MetconIntensityLevel;
  }
  return undefined;
}

function parseExperienceLevel(value: unknown): TechnicalComplexityLevel {
  if (typeof value === 'string' && VALID_EXPERIENCE_SET.has(value)) {
    return value as TechnicalComplexityLevel;
  }
  return DEFAULT_METCON_USER_LEVEL;
}

/**
 * Converte le opzioni UI del generatore nello schema v1 persistibile (solo le 3 preferenze stabili).
 */
export function toPersistedMetconGeneratorUiPreferences(
  options: MetconGenerationUiOptions
): MetconGeneratorUiPreferencesV1 {
  const conditioningGoal: PersistedConditioningProfilePreference =
    typeof options.profileId === 'string' &&
    VALID_CONDITIONING_PROFILE_SET.has(options.profileId)
      ? options.profileId
      : 'auto';

  const effortLevel =
    typeof options.intensity === 'string' && VALID_INTENSITY_SET.has(options.intensity)
      ? options.intensity
      : undefined;

  const experienceLevel = parseExperienceLevel(options.userLevel);

  return effortLevel !== undefined
    ? {
        schemaVersion: 1,
        conditioningGoal,
        effortLevel,
        experienceLevel
      }
    : {
        schemaVersion: 1,
        conditioningGoal,
        experienceLevel
      };
}

/**
 * Carica in modo strettamente non distruttivo le 3 preferenze UI stabili del generatore Metcon.
 * In caso di storage assente, JSON malformato, schemaVersion != 1 o valori non validi:
 * restituisce i default sicuri in memoria e NON chiama mai setItem / removeItem.
 */
export function loadMetconGeneratorUiPreferences(
  explicitStorage?: StorageLike | null
): MetconGenerationUiOptions {
  const readRes = safeGetStorageItem(STORAGE_KEYS.METCON_GENERATOR_PREFS, explicitStorage);
  if (!readRes.ok || readRes.value === null) {
    return getDefaultUiOptions();
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(readRes.value);
  } catch {
    return getDefaultUiOptions();
  }

  if (!isPlainRecord(parsed) || parsed.schemaVersion !== 1) {
    return getDefaultUiOptions();
  }

  return {
    profileId: parseConditioningProfile(parsed.conditioningGoal),
    intensity: parseEffortLevel(parsed.effortLevel),
    userLevel: parseExperienceLevel(parsed.experienceLevel)
  };
}

/**
 * Persiste esclusivamente le 3 preferenze UI stabili (obiettivo, livello di sforzo, esperienza).
 * Non scrive filtri temporanei, inventario, bozze, diagnostiche né risultati.
 */
export function saveMetconGeneratorUiPreferences(
  options: MetconGenerationUiOptions,
  explicitStorage?: StorageLike | null
): StorageResult<string> {
  const payload = toPersistedMetconGeneratorUiPreferences(options);
  return safeSetJson(STORAGE_KEYS.METCON_GENERATOR_PREFS, payload, explicitStorage);
}
