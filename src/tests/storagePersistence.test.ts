import { describe, expect, it } from 'vitest';
import {
  StorageLike,
  applyStorageTransaction,
  classifyStorageError,
  isStorageAvailable,
  safeGetStorageItem,
  safeRemoveStorageItem,
  safeSetJson,
  safeSetStorageItem,
} from '../utils/storagePersistence';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike & {
  dump: () => Record<string, string>;
} {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem: key => (store.has(key) ? store.get(key)! : null),
    setItem: (key, value) => {
      store.set(key, String(value));
    },
    removeItem: key => {
      store.delete(key);
    },
    dump: () => Object.fromEntries(store.entries()),
  };
}

function makeNamedError(name: string, message = 'error', code?: number): Error & { code?: number } {
  const err = new Error(message) as Error & { code?: number };
  err.name = name;
  if (code !== undefined) err.code = code;
  return err;
}

describe('storagePersistence — rilevamento disponibilità ed errori', () => {
  it('gestisce localStorage disponibile e non disponibile senza falsi successi', () => {
    const okStorage = createMemoryStorage();
    expect(isStorageAvailable(okStorage)).toBe(true);
    expect(isStorageAvailable(null)).toBe(false);

    const brokenProbeStorage: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw makeNamedError('SecurityError', 'Blocked');
      },
      removeItem: () => {},
    };
    expect(isStorageAvailable(brokenProbeStorage)).toBe(false);

    const readUnavailable = safeGetStorageItem('k', null);
    expect(readUnavailable.ok).toBe(false);
    if (!readUnavailable.ok) expect(readUnavailable.error.code).toBe('STORAGE_UNAVAILABLE');

    const writeUnavailable = safeSetStorageItem('k', 'v', null);
    expect(writeUnavailable.ok).toBe(false);
    if (!writeUnavailable.ok) expect(writeUnavailable.error.code).toBe('STORAGE_UNAVAILABLE');
  });

  it('classifica correttamente QuotaExceededError, SecurityError ed errori di verifica/serializzazione', () => {
    expect(classifyStorageError(makeNamedError('QuotaExceededError')).code).toBe('QUOTA_EXCEEDED');
    expect(classifyStorageError(makeNamedError('DOMException', 'quota', 22)).code).toBe('QUOTA_EXCEEDED');
    expect(classifyStorageError(makeNamedError('SecurityError')).code).toBe('SECURITY_ERROR');

    const quotaStorage: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw makeNamedError('QuotaExceededError', 'Storage full');
      },
      removeItem: () => {},
    };
    const quotaWrite = safeSetJson('my_key', { a: 1 }, quotaStorage);
    expect(quotaWrite.ok).toBe(false);
    if (!quotaWrite.ok) expect(quotaWrite.error.code).toBe('QUOTA_EXCEEDED');

    const secStorage: StorageLike = {
      getItem: () => {
        throw makeNamedError('SecurityError', 'Access denied');
      },
      setItem: () => {},
      removeItem: () => {},
    };
    const secRead = safeGetStorageItem('my_key', secStorage);
    expect(secRead.ok).toBe(false);
    if (!secRead.ok) expect(secRead.error.code).toBe('SECURITY_ERROR');

    // Serializzazione fallita (riferimento circolare)
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    const mem = createMemoryStorage();
    const serRes = safeSetJson('circ', circular, mem);
    expect(serRes.ok).toBe(false);
    if (!serRes.ok) expect(serRes.error.code).toBe('SERIALIZATION_ERROR');

    // Verifica post-scrittura fallita (storage ignora silenziosamente setItem)
    const silentFailStorage: StorageLike = {
      getItem: () => 'stale-value',
      setItem: () => {},
      removeItem: () => {},
    };
    const verifyFail = safeSetStorageItem('k', 'new-value', silentFailStorage);
    expect(verifyFail.ok).toBe(false);
    if (!verifyFail.ok) expect(verifyFail.error.code).toBe('WRITE_VERIFICATION_FAILED');
  });

  it('safeRemoveStorageItem verifica l’effettiva rimozione della chiave', () => {
    const mem = createMemoryStorage({ k1: 'v1' });
    const ok = safeRemoveStorageItem('k1', mem);
    expect(ok.ok).toBe(true);
    expect(mem.getItem('k1')).toBeNull();
  });
});

describe('storagePersistence — transazioni atomiche applicative e rollback', () => {
  it('applica tutte le chiavi e rimuove quelle con valore null in caso di successo', () => {
    const mem = createMemoryStorage({
      k_existing: 'old',
      k_to_remove: 'bye',
    });

    const res = applyStorageTransaction(
      [
        { key: 'k_existing', value: 'new' },
        { key: 'k_new', value: 'created' },
        { key: 'k_to_remove', value: null },
      ],
      mem
    );

    expect(res.ok).toBe(true);
    expect(mem.dump()).toEqual({
      k_existing: 'new',
      k_new: 'created',
    });
  });

  it('esegue rollback completo su errore di scrittura e rimuove le chiavi prima assenti', () => {
    const backing = new Map<string, string>([
      ['k1', 'orig-1'],
      ['k2', 'orig-2'],
    ]);
    let writeCount = 0;

    const flakyStorage: StorageLike = {
      getItem: key => (backing.has(key) ? backing.get(key)! : null),
      setItem: (key, val) => {
        writeCount++;
        if (key === 'k_fail') {
          throw makeNamedError('QuotaExceededError', 'Full on k_fail');
        }
        backing.set(key, val);
      },
      removeItem: key => {
        backing.delete(key);
      },
    };

    const res = applyStorageTransaction(
      [
        { key: 'k1', value: 'updated-1' },
        { key: 'k_previously_absent', value: 'temp-val' },
        { key: 'k_fail', value: 'never-stored' },
        { key: 'k2', value: 'never-reached' },
      ],
      flakyStorage
    );

    expect(writeCount).toBeGreaterThan(2);
    expect(res.ok).toBe(false);
    if (!res.ok && res.rolledBack) {
      expect(res.failedKey).toBe('k_fail');
      expect(res.error.code).toBe('QUOTA_EXCEEDED');
    } else {
      throw new Error('Atteso rollback riuscito');
    }

    // Stato identico a quello precedente alla transazione; k_previously_absent deve essere stata rimossa
    expect(Object.fromEntries(backing.entries())).toEqual({
      k1: 'orig-1',
      k2: 'orig-2',
    });
    expect(backing.has('k_previously_absent')).toBe(false);
  });

  it('segnala stato critico incoerente se anche il rollback fallisce', () => {
    const backing = new Map<string, string>([['k1', 'orig-1']]);
    let k1WriteAttempts = 0;

    const brokenRollbackStorage: StorageLike = {
      getItem: key => (backing.has(key) ? backing.get(key)! : null),
      setItem: (key, val) => {
        if (key === 'k1') {
          k1WriteAttempts++;
          if (k1WriteAttempts >= 2) {
            throw makeNamedError('SecurityError', 'Rollback blocked');
          }
        }
        if (key === 'k2') {
          throw makeNamedError('QuotaExceededError', 'Disk full');
        }
        backing.set(key, val);
      },
      removeItem: key => {
        backing.delete(key);
      },
    };

    const res = applyStorageTransaction(
      [
        { key: 'k1', value: 'new-1' },
        { key: 'k2', value: 'fail-2' },
      ],
      brokenRollbackStorage
    );

    expect(res.ok).toBe(false);
    if (!res.ok && !res.rolledBack) {
      expect(res.criticalInconsistentState).toBe(true);
      expect(res.rollbackErrors.length).toBeGreaterThan(0);
    } else {
      throw new Error('Atteso fallimento esplicito del rollback');
    }
  });
});
