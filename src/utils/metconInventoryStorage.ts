import type { MetconUserInventory } from '../types/workout';
import {
  createUnspecifiedMetconInventory,
  normalizeMetconUserInventory,
} from './metconInventory';
import {
  STORAGE_KEYS,
  StorageErrorDetail,
  StorageLike,
  StorageResult,
  safeGetStorageItem,
  safeRemoveStorageItem,
  safeSetJson,
} from './storagePersistence';

export type MetconInventoryReadAnomalyCode =
  | 'STORAGE_READ_ERROR'
  | 'INVALID_JSON'
  | 'INVALID_STRUCTURE'
  | 'INVALID_TOKENS';

export interface MetconInventoryReadResult {
  inventory: MetconUserInventory;
  isDefaulted: boolean;
  hadAnomaly: boolean;
  anomalyCode?: MetconInventoryReadAnomalyCode;
  anomalyMessage?: string;
  storageError?: StorageErrorDetail;
  invalidEquipmentTokens: string[];
  invalidEnvironmentTokens: string[];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Legge l'inventario METCON da localStorage in modo strettamente read-only e difensivo:
 * - non scrive né corregge mai automaticamente la chiave in background;
 * - distingue chiave assente da JSON malformato, struttura non recuperabile o token obsoleti;
 * - restituisce sempre sia l'inventario normalizzato sia le eventuali anomalie rilevate.
 */
export function readPersistedMetconInventory(
  explicitStorage?: StorageLike | null
): MetconInventoryReadResult {
  const readRes = safeGetStorageItem(STORAGE_KEYS.METCON_INVENTORY, explicitStorage);

  if (!readRes.ok) {
    return {
      inventory: createUnspecifiedMetconInventory(),
      isDefaulted: true,
      hadAnomaly: true,
      anomalyCode: 'STORAGE_READ_ERROR',
      anomalyMessage: readRes.error.message,
      storageError: readRes.error,
      invalidEquipmentTokens: [],
      invalidEnvironmentTokens: [],
    };
  }

  if (readRes.value === null) {
    return {
      inventory: createUnspecifiedMetconInventory(),
      isDefaulted: true,
      hadAnomaly: false,
      invalidEquipmentTokens: [],
      invalidEnvironmentTokens: [],
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(readRes.value);
  } catch {
    return {
      inventory: createUnspecifiedMetconInventory(),
      isDefaulted: true,
      hadAnomaly: true,
      anomalyCode: 'INVALID_JSON',
      anomalyMessage:
        'Inventario METCON locale corrotto (JSON non valido): applicato stato non configurato senza sovrascrivere lo storage.',
      invalidEquipmentTokens: [],
      invalidEnvironmentTokens: [],
    };
  }

  if (parsed === null || !isPlainObject(parsed)) {
    return {
      inventory: createUnspecifiedMetconInventory(),
      isDefaulted: true,
      hadAnomaly: true,
      anomalyCode: 'INVALID_STRUCTURE',
      anomalyMessage:
        'Inventario METCON locale non valido (atteso oggetto JSON): applicato stato non configurato senza sovrascrivere lo storage.',
      invalidEquipmentTokens: [],
      invalidEnvironmentTokens: [],
    };
  }

  const normalized = normalizeMetconUserInventory(parsed);
  const hasInvalidTokens =
    normalized.invalidEquipmentTokens.length > 0 ||
    normalized.invalidEnvironmentTokens.length > 0;
  const fellBackToUnspecified =
    parsed.availabilityState !== 'unspecified' &&
    normalized.inventory.availabilityState === 'unspecified';

  if (fellBackToUnspecified) {
    return {
      inventory: normalized.inventory,
      isDefaulted: true,
      hadAnomaly: true,
      anomalyCode: 'INVALID_STRUCTURE',
      anomalyMessage:
        'Inventario METCON locale strutturalmente non valido o incompleto: applicato stato non configurato senza sovrascrivere lo storage.',
      invalidEquipmentTokens: normalized.invalidEquipmentTokens,
      invalidEnvironmentTokens: normalized.invalidEnvironmentTokens,
    };
  }

  if (hasInvalidTokens) {
    const tokensList = [
      ...normalized.invalidEquipmentTokens,
      ...normalized.invalidEnvironmentTokens,
    ].join(', ');
    return {
      inventory: normalized.inventory,
      isDefaulted: false,
      hadAnomaly: true,
      anomalyCode: 'INVALID_TOKENS',
      anomalyMessage: `Token inventario METCON non riconosciuti ignorati in lettura: ${tokensList}.`,
      invalidEquipmentTokens: normalized.invalidEquipmentTokens,
      invalidEnvironmentTokens: normalized.invalidEnvironmentTokens,
    };
  }

  if (normalized.hadInvalidFields) {
    return {
      inventory: normalized.inventory,
      isDefaulted: false,
      hadAnomaly: true,
      anomalyCode: 'INVALID_STRUCTURE',
      anomalyMessage:
        'Alcuni metadati dell’inventario METCON locale erano incoerenti e sono stati normalizzati in memoria.',
      invalidEquipmentTokens: [],
      invalidEnvironmentTokens: [],
    };
  }

  return {
    inventory: normalized.inventory,
    isDefaulted: false,
    hadAnomaly: false,
    invalidEquipmentTokens: [],
    invalidEnvironmentTokens: [],
  };
}

/**
 * Persiste esplicitamente l'inventario METCON su localStorage:
 * - se `specified`, normalizza e salva come JSON verificando la scrittura;
 * - se `unspecified`, rimuove la chiave da localStorage evitando array vuoti sintetici;
 * - propaga fedelmente qualsiasi errore restituito dalle primitive storage.
 */
export function writePersistedMetconInventory(
  inventory: MetconUserInventory,
  explicitStorage?: StorageLike | null
): StorageResult<MetconUserInventory> {
  const normalized = normalizeMetconUserInventory(inventory).inventory;

  if (normalized.availabilityState === 'unspecified') {
    const removeRes = safeRemoveStorageItem(STORAGE_KEYS.METCON_INVENTORY, explicitStorage);
    if (!removeRes.ok) {
      return removeRes;
    }
    return {
      ok: true,
      value: createUnspecifiedMetconInventory(),
    };
  }

  const writeRes = safeSetJson(STORAGE_KEYS.METCON_INVENTORY, normalized, explicitStorage);
  if (!writeRes.ok) {
    return writeRes;
  }

  return {
    ok: true,
    value: normalized,
  };
}
