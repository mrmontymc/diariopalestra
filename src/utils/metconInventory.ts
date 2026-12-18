import type {
  MetconEnvironmentRequirement,
  MetconEquipmentToken,
  MetconInventoryPresetId,
  MetconUserInventory,
} from '../types/workout';
import {
  METCON_ENVIRONMENT_REQUIREMENTS,
  METCON_EQUIPMENT_TOKENS,
  isValidMetconEnvironmentRequirement,
  isValidMetconEquipmentToken,
} from './metconCatalog';

export type OfficialMetconInventoryPresetId = Exclude<MetconInventoryPresetId, 'custom'>;

export interface MetconInventoryPresetDefinition {
  readonly id: OfficialMetconInventoryPresetId;
  readonly labelIt: string;
  readonly descriptionIt: string;
  readonly equipment: readonly MetconEquipmentToken[];
  readonly environment: readonly MetconEnvironmentRequirement[];
}

export const METCON_INVENTORY_PRESETS: readonly MetconInventoryPresetDefinition[] = Object.freeze([
  Object.freeze({
    id: 'bodyweight_only',
    labelIt: 'Solo corpo libero',
    descriptionIt: 'Allenamento senza attrezzi né vincoli ambientali speciali.',
    equipment: Object.freeze([] as MetconEquipmentToken[]),
    environment: Object.freeze([] as MetconEnvironmentRequirement[]),
  }),
  Object.freeze({
    id: 'home_gym_essential',
    labelIt: 'Home gym essenziale',
    descriptionIt: 'Manubri (almeno una coppia) e kettlebell, senza vincoli ambientali speciali.',
    equipment: Object.freeze(['manubri', 'kettlebell'] as MetconEquipmentToken[]),
    environment: Object.freeze([] as MetconEnvironmentRequirement[]),
  }),
  Object.freeze({
    id: 'full_gym',
    labelIt: 'Palestra completa',
    descriptionIt: 'Tutta l’attrezzatura METCON e tutti i requisiti ambientali disponibili.',
    equipment: Object.freeze([...METCON_EQUIPMENT_TOKENS]),
    environment: Object.freeze([...METCON_ENVIRONMENT_REQUIREMENTS]),
  }),
]);

const OFFICIAL_PRESETS_BY_ID = new Map<OfficialMetconInventoryPresetId, MetconInventoryPresetDefinition>(
  METCON_INVENTORY_PRESETS.map(preset => [preset.id, preset])
);

const VALID_PRESET_IDS = new Set<MetconInventoryPresetId>([
  'bodyweight_only',
  'home_gym_essential',
  'full_gym',
  'custom',
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidTimestampMs(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function formatInvalidToken(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

function setsHaveSameElements<T>(a: readonly T[], b: readonly T[]): boolean {
  const setA = new Set(a);
  const setB = new Set(b);
  if (setA.size !== setB.size) return false;
  for (const item of setA) {
    if (!setB.has(item)) return false;
  }
  return true;
}

function matchesOfficialPreset(
  presetId: OfficialMetconInventoryPresetId,
  equipment: readonly MetconEquipmentToken[],
  environment: readonly MetconEnvironmentRequirement[]
): boolean {
  const preset = OFFICIAL_PRESETS_BY_ID.get(presetId);
  if (!preset) return false;
  return (
    setsHaveSameElements(preset.equipment, equipment) &&
    setsHaveSameElements(preset.environment, environment)
  );
}

function filterAndDeduplicateEquipment(rawItems: readonly unknown[]): {
  valid: MetconEquipmentToken[];
  invalid: string[];
} {
  const validSet = new Set<MetconEquipmentToken>();
  const invalid: string[] = [];

  for (const item of rawItems) {
    if (isValidMetconEquipmentToken(item)) {
      validSet.add(item);
    } else {
      invalid.push(formatInvalidToken(item));
    }
  }

  return { valid: Array.from(validSet), invalid };
}

function filterAndDeduplicateEnvironment(rawItems: readonly unknown[]): {
  valid: MetconEnvironmentRequirement[];
  invalid: string[];
} {
  const validSet = new Set<MetconEnvironmentRequirement>();
  const invalid: string[] = [];

  for (const item of rawItems) {
    if (isValidMetconEnvironmentRequirement(item)) {
      validSet.add(item);
    } else {
      invalid.push(formatInvalidToken(item));
    }
  }

  return { valid: Array.from(validSet), invalid };
}

export function createUnspecifiedMetconInventory(): MetconUserInventory {
  return {
    availabilityState: 'unspecified',
    availableEquipment: null,
    availableEnvironment: null,
    presetId: null,
    isCustomized: false,
    updatedAt: null,
  };
}

export function createMetconInventoryFromPreset(
  presetId: OfficialMetconInventoryPresetId,
  nowMs?: number
): MetconUserInventory {
  const preset = OFFICIAL_PRESETS_BY_ID.get(presetId);
  if (!preset) {
    throw new Error(`Preset inventario METCON non valido: ${String(presetId)}`);
  }

  return {
    availabilityState: 'specified',
    availableEquipment: [...preset.equipment],
    availableEnvironment: [...preset.environment],
    presetId: preset.id,
    isCustomized: false,
    updatedAt: isValidTimestampMs(nowMs) ? nowMs : null,
  };
}

export interface MetconInventoryNormalizationResult {
  inventory: MetconUserInventory;
  invalidEquipmentTokens: string[];
  invalidEnvironmentTokens: string[];
  hadInvalidFields: boolean;
}

export function normalizeMetconUserInventory(
  raw: unknown
): MetconInventoryNormalizationResult {
  if (raw === null || raw === undefined) {
    return {
      inventory: createUnspecifiedMetconInventory(),
      invalidEquipmentTokens: [],
      invalidEnvironmentTokens: [],
      hadInvalidFields: false,
    };
  }

  if (!isPlainObject(raw)) {
    return {
      inventory: createUnspecifiedMetconInventory(),
      invalidEquipmentTokens: [],
      invalidEnvironmentTokens: [],
      hadInvalidFields: true,
    };
  }

  if (raw.availabilityState === 'unspecified') {
    const invalidEquipmentTokens = Array.isArray(raw.availableEquipment)
      ? filterAndDeduplicateEquipment(raw.availableEquipment).invalid
      : [];
    const invalidEnvironmentTokens = Array.isArray(raw.availableEnvironment)
      ? filterAndDeduplicateEnvironment(raw.availableEnvironment).invalid
      : [];

    const hasInconsistentUnspecifiedField =
      (raw.availableEquipment !== undefined && raw.availableEquipment !== null) ||
      (raw.availableEnvironment !== undefined && raw.availableEnvironment !== null) ||
      (raw.presetId !== undefined && raw.presetId !== null) ||
      (raw.isCustomized !== undefined && raw.isCustomized !== false) ||
      (raw.updatedAt !== undefined && raw.updatedAt !== null);

    return {
      inventory: createUnspecifiedMetconInventory(),
      invalidEquipmentTokens,
      invalidEnvironmentTokens,
      hadInvalidFields: hasInconsistentUnspecifiedField,
    };
  }

  if (raw.availabilityState !== 'specified') {
    return {
      inventory: createUnspecifiedMetconInventory(),
      invalidEquipmentTokens: [],
      invalidEnvironmentTokens: [],
      hadInvalidFields: true,
    };
  }

  const hasEquipmentArray = Array.isArray(raw.availableEquipment);
  const hasEnvironmentArray = Array.isArray(raw.availableEnvironment);

  if (!hasEquipmentArray || !hasEnvironmentArray) {
    const invalidEquipmentTokens = hasEquipmentArray
      ? filterAndDeduplicateEquipment(raw.availableEquipment as unknown[]).invalid
      : [];
    const invalidEnvironmentTokens = hasEnvironmentArray
      ? filterAndDeduplicateEnvironment(raw.availableEnvironment as unknown[]).invalid
      : [];

    return {
      inventory: createUnspecifiedMetconInventory(),
      invalidEquipmentTokens,
      invalidEnvironmentTokens,
      hadInvalidFields: true,
    };
  }

  const equipmentRes = filterAndDeduplicateEquipment(raw.availableEquipment as unknown[]);
  const environmentRes = filterAndDeduplicateEnvironment(raw.availableEnvironment as unknown[]);

  let hadInvalidFields =
    equipmentRes.invalid.length > 0 || environmentRes.invalid.length > 0;

  let presetId: MetconInventoryPresetId;
  if (
    typeof raw.presetId === 'string' &&
    VALID_PRESET_IDS.has(raw.presetId as MetconInventoryPresetId)
  ) {
    presetId = raw.presetId as MetconInventoryPresetId;
  } else {
    presetId = 'custom';
    hadInvalidFields = true;
  }

  const computedIsCustomized =
    presetId === 'custom'
      ? true
      : !matchesOfficialPreset(presetId, equipmentRes.valid, environmentRes.valid);

  if (typeof raw.isCustomized !== 'boolean') {
    hadInvalidFields = true;
  } else if (raw.isCustomized !== computedIsCustomized) {
    hadInvalidFields = true;
  }

  let updatedAt: number | null = null;
  if (raw.updatedAt === null || raw.updatedAt === undefined) {
    updatedAt = null;
    if (raw.updatedAt === undefined) {
      hadInvalidFields = true;
    }
  } else if (isValidTimestampMs(raw.updatedAt)) {
    updatedAt = raw.updatedAt;
  } else {
    updatedAt = null;
    hadInvalidFields = true;
  }

  return {
    inventory: {
      availabilityState: 'specified',
      availableEquipment: equipmentRes.valid,
      availableEnvironment: environmentRes.valid,
      presetId,
      isCustomized: computedIsCustomized,
      updatedAt,
    },
    invalidEquipmentTokens: equipmentRes.invalid,
    invalidEnvironmentTokens: environmentRes.invalid,
    hadInvalidFields,
  };
}

export function customizeMetconInventory(
  inventory: MetconUserInventory,
  next: {
    availableEquipment?: MetconEquipmentToken[];
    availableEnvironment?: MetconEnvironmentRequirement[];
  },
  nowMs?: number
): MetconUserInventory {
  const normalizedBase = normalizeMetconUserInventory(inventory).inventory;

  if (normalizedBase.availabilityState === 'unspecified') {
    const hasBothExplicitArrays =
      Array.isArray(next.availableEquipment) &&
      Array.isArray(next.availableEnvironment);

    if (!hasBothExplicitArrays) {
      return createUnspecifiedMetconInventory();
    }

    const nextEquipment = filterAndDeduplicateEquipment(next.availableEquipment!).valid;
    const nextEnvironment = filterAndDeduplicateEnvironment(next.availableEnvironment!).valid;

    return {
      availabilityState: 'specified',
      availableEquipment: nextEquipment,
      availableEnvironment: nextEnvironment,
      presetId: 'custom',
      isCustomized: true,
      updatedAt: isValidTimestampMs(nowMs) ? nowMs : null,
    };
  }

  const baseEquipment: MetconEquipmentToken[] = normalizedBase.availableEquipment ?? [];
  const baseEnvironment: MetconEnvironmentRequirement[] = normalizedBase.availableEnvironment ?? [];

  const nextEquipment = Array.isArray(next.availableEquipment)
    ? filterAndDeduplicateEquipment(next.availableEquipment).valid
    : [...baseEquipment];

  const nextEnvironment = Array.isArray(next.availableEnvironment)
    ? filterAndDeduplicateEnvironment(next.availableEnvironment).valid
    : [...baseEnvironment];

  const presetId: MetconInventoryPresetId =
    normalizedBase.presetId !== null ? normalizedBase.presetId : 'custom';

  const isCustomized =
    presetId === 'custom'
      ? true
      : !matchesOfficialPreset(presetId, nextEquipment, nextEnvironment);

  const updatedAt = isValidTimestampMs(nowMs) ? nowMs : normalizedBase.updatedAt;

  return {
    availabilityState: 'specified',
    availableEquipment: nextEquipment,
    availableEnvironment: nextEnvironment,
    presetId,
    isCustomized,
    updatedAt,
  };
}
