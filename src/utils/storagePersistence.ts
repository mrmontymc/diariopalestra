export const STORAGE_KEYS = {
  ROUTINES: 'irontrack_routines_v3',
  VARIANTS: 'irontrack_variants_v2',
  VARIANT_WEIGHTS: 'irontrack_variant_weights_v2',
  SESSION_LOGS: 'irontrack_session_logs_v1',
  ACTIVE_SESSION: 'irontrack_active_session_v2',
  VOLLEYBALL_FRIDAY: 'irontrack_volleyball_friday_v1',
  PRS_RESET_AT: 'irontrack_prs_reset_at_v1',
  ACTIVE_PROGRESSION: 'irontrack_active_progression_v1',
  USER_BIOMETRICS: 'irontrack_user_biometrics_v1',
  UI_THEME: 'irontrack_ui_theme_v1',
  METCON_INVENTORY: 'irontrack_metcon_inventory_v1',
  METCON_GENERATOR_PREFS: 'irontrack_metcon_generator_prefs_v1',
} as const;

/**
 * Chiave definita in precedenza in WorkoutContext ma mai letta o scritta a runtime:
 * il timer di recupero vive esclusivamente in memoria React durante la sessione.
 */
export const OBSOLETE_STORAGE_KEYS = {
  REST_TIMER: 'irontrack_rest_timer_v1',
} as const;

export type StorageKeyName = (typeof STORAGE_KEYS)[keyof typeof STORAGE_KEYS];

export type StorageErrorCode =
  | 'QUOTA_EXCEEDED'
  | 'SECURITY_ERROR'
  | 'STORAGE_UNAVAILABLE'
  | 'SERIALIZATION_ERROR'
  | 'WRITE_VERIFICATION_FAILED'
  | 'UNKNOWN_ERROR';

export interface StorageErrorDetail {
  code: StorageErrorCode;
  message: string;
  key?: string;
  causeName?: string;
}

export type StorageResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: StorageErrorDetail };

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

export interface StorageTransactionEntry {
  key: string;
  /** Stringa raw da scrivere oppure null per rimuovere la chiave. */
  value: string | null;
}

export type StorageTransactionResult =
  | {
      ok: true;
      appliedKeys: string[];
    }
  | {
      ok: false;
      rolledBack: true;
      failedKey: string;
      error: StorageErrorDetail;
    }
  | {
      ok: false;
      rolledBack: false;
      criticalInconsistentState: true;
      failedKey: string;
      error: StorageErrorDetail;
      rollbackErrors: StorageErrorDetail[];
    };

export function resolveDefaultStorage(explicitStorage?: StorageLike | null): StorageLike | null {
  if (explicitStorage !== undefined) {
    return explicitStorage;
  }
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return null;
    }
    return window.localStorage;
  } catch {
    return null;
  }
}

export function classifyStorageError(err: unknown, key?: string): StorageErrorDetail {
  const errObj = err as { name?: string; code?: number; message?: string } | null | undefined;
  const name = errObj?.name || '';
  const code = errObj?.code;
  const rawMsg = err instanceof Error ? err.message : String(err ?? '');
  const lowerMsg = rawMsg.toLowerCase();

  if (
    name === 'QuotaExceededError' ||
    name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    code === 22 ||
    code === 1014 ||
    lowerMsg.includes('quota')
  ) {
    return {
      code: 'QUOTA_EXCEEDED',
      key,
      causeName: name || undefined,
      message:
        'Spazio di archiviazione locale esaurito (QuotaExceededError). Esporta un backup JSON e libera spazio nel browser prima di continuare.',
    };
  }

  if (name === 'SecurityError' || lowerMsg.includes('security') || lowerMsg.includes('access is denied')) {
    return {
      code: 'SECURITY_ERROR',
      key,
      causeName: name || undefined,
      message:
        'Accesso allo storage locale negato dal browser (SecurityError, es. navigazione privata o cookie/storage bloccati).',
    };
  }

  return {
    code: 'UNKNOWN_ERROR',
    key,
    causeName: name || undefined,
    message: rawMsg
      ? `Errore di archiviazione locale${key ? ` (${key})` : ''}: ${rawMsg}`
      : `Impossibile accedere allo storage locale${key ? ` (${key})` : ''}.`,
  };
}

export function isStorageAvailable(explicitStorage?: StorageLike | null): boolean {
  const storage = resolveDefaultStorage(explicitStorage);
  if (!storage) return false;
  const probeKey = '__irontrack_storage_probe__';
  try {
    storage.setItem(probeKey, '1');
    const readBack = storage.getItem(probeKey);
    storage.removeItem(probeKey);
    return readBack === '1';
  } catch {
    return false;
  }
}

export function safeGetStorageItem(
  key: string,
  explicitStorage?: StorageLike | null
): StorageResult<string | null> {
  let storage: StorageLike | null;
  try {
    storage = resolveDefaultStorage(explicitStorage);
  } catch (err) {
    return { ok: false, error: classifyStorageError(err, key) };
  }

  if (!storage) {
    return {
      ok: false,
      error: {
        code: 'STORAGE_UNAVAILABLE',
        key,
        message: 'Storage locale (localStorage) non disponibile in questo ambiente.',
      },
    };
  }

  try {
    return { ok: true, value: storage.getItem(key) };
  } catch (err) {
    return { ok: false, error: classifyStorageError(err, key) };
  }
}

export function safeSetStorageItem(
  key: string,
  rawValue: string,
  explicitStorage?: StorageLike | null
): StorageResult<void> {
  const storage = resolveDefaultStorage(explicitStorage);
  if (!storage) {
    return {
      ok: false,
      error: {
        code: 'STORAGE_UNAVAILABLE',
        key,
        message: 'Storage locale (localStorage) non disponibile: impossibile salvare i dati.',
      },
    };
  }

  try {
    storage.setItem(key, rawValue);
    const verified = storage.getItem(key);
    if (verified !== rawValue) {
      return {
        ok: false,
        error: {
          code: 'WRITE_VERIFICATION_FAILED',
          key,
          message: `Verifica della scrittura fallita per la chiave "${key}". I dati potrebbero non essere stati salvati.`,
        },
      };
    }
    return { ok: true, value: undefined };
  } catch (err) {
    return { ok: false, error: classifyStorageError(err, key) };
  }
}

export function safeSetJson(
  key: string,
  data: unknown,
  explicitStorage?: StorageLike | null
): StorageResult<string> {
  let serialized: string;
  try {
    serialized = JSON.stringify(data);
    if (typeof serialized !== 'string') {
      return {
        ok: false,
        error: {
          code: 'SERIALIZATION_ERROR',
          key,
          message: `Impossibile serializzare il valore per "${key}" in JSON.`,
        },
      };
    }
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      error: {
        code: 'SERIALIZATION_ERROR',
        key,
        causeName: err instanceof Error ? err.name : undefined,
        message: `Errore di serializzazione JSON (${key}): ${rawMsg}`,
      },
    };
  }

  const writeRes = safeSetStorageItem(key, serialized, explicitStorage);
  if (!writeRes.ok) {
    return writeRes;
  }
  return { ok: true, value: serialized };
}

export function safeRemoveStorageItem(
  key: string,
  explicitStorage?: StorageLike | null
): StorageResult<void> {
  const storage = resolveDefaultStorage(explicitStorage);
  if (!storage) {
    return {
      ok: false,
      error: {
        code: 'STORAGE_UNAVAILABLE',
        key,
        message: 'Storage locale (localStorage) non disponibile: impossibile rimuovere la chiave.',
      },
    };
  }

  try {
    storage.removeItem(key);
    const remaining = storage.getItem(key);
    if (remaining !== null) {
      return {
        ok: false,
        error: {
          code: 'WRITE_VERIFICATION_FAILED',
          key,
          message: `Verifica rimozione fallita per la chiave "${key}".`,
        },
      };
    }
    return { ok: true, value: undefined };
  } catch (err) {
    return { ok: false, error: classifyStorageError(err, key) };
  }
}

/**
 * Esegue una transazione multi-chiave su localStorage con snapshot preventivo e rollback verificato.
 * - Non altera alcuna chiave finché tutti gli snapshot non sono stati acquisiti.
 * - In caso di errore su una scrittura o verifica, ripristina il valore raw precedente
 *   (rimuovendo le chiavi che prima erano assenti).
 */
export function applyStorageTransaction(
  entries: StorageTransactionEntry[],
  explicitStorage?: StorageLike | null
): StorageTransactionResult {
  const storage = resolveDefaultStorage(explicitStorage);
  if (!storage) {
    return {
      ok: false,
      rolledBack: true,
      failedKey: entries[0]?.key || '',
      error: {
        code: 'STORAGE_UNAVAILABLE',
        message: 'Storage locale non disponibile: nessuna modifica è stata applicata.',
      },
    };
  }

  // 1. Snapshot preventivo di tutte le chiavi coinvolte
  const snapshot = new Map<string, string | null>();
  for (const entry of entries) {
    if (snapshot.has(entry.key)) continue;
    const readRes = safeGetStorageItem(entry.key, storage);
    if (!readRes.ok) {
      return {
        ok: false,
        rolledBack: true,
        failedKey: entry.key,
        error: readRes.error,
      };
    }
    snapshot.set(entry.key, readRes.value);
  }

  // 2. Scrittura sequenziale con verifica post-scrittura
  const touchedKeys: string[] = [];
  for (const entry of entries) {
    const stepRes =
      entry.value === null
        ? safeRemoveStorageItem(entry.key, storage)
        : safeSetStorageItem(entry.key, entry.value, storage);

    if (!stepRes.ok) {
      // 3. Rollback immediato di tutte le chiavi toccate finora (inclusa quella fallita se parzialmente scritta)
      const keysToRestore = [...new Set([...touchedKeys, entry.key])].reverse();
      const rollbackErrors: StorageErrorDetail[] = [];

      for (const keyToRestore of keysToRestore) {
        const previousRaw = snapshot.get(keyToRestore) ?? null;
        const restoreRes =
          previousRaw === null
            ? safeRemoveStorageItem(keyToRestore, storage)
            : safeSetStorageItem(keyToRestore, previousRaw, storage);

        if (!restoreRes.ok) {
          rollbackErrors.push(restoreRes.error);
        }
      }

      if (rollbackErrors.length > 0) {
        return {
          ok: false,
          rolledBack: false,
          criticalInconsistentState: true,
          failedKey: entry.key,
          error: stepRes.error,
          rollbackErrors,
        };
      }

      return {
        ok: false,
        rolledBack: true,
        failedKey: entry.key,
        error: stepRes.error,
      };
    }

    touchedKeys.push(entry.key);
  }

  return {
    ok: true,
    appliedKeys: entries.map(e => e.key),
  };
}
