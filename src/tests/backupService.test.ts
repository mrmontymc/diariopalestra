import { describe, expect, it } from 'vitest';
import { DEFAULT_WEEKLY_ROUTINES } from '../data/defaultProgram';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  BackupDefaultsFallback,
  IronTrackBackupData,
  MAX_BACKUP_BYTES,
  createBackupExport,
  executeBackupRestore,
  formatBackupFilename,
  validateAndParseBackup,
} from '../utils/backupService';
import { STORAGE_KEYS, StorageLike } from '../utils/storagePersistence';
import type { WorkoutSessionLog } from '../types/workout';

const sampleSession: WorkoutSessionLog = {
  id: 'sess_101',
  routineId: DEFAULT_WEEKLY_ROUTINES[0].id,
  routineTitle: DEFAULT_WEEKLY_ROUTINES[0].title,
  dayKey: 'lun',
  date: '2026-11-26T18:00:00.000Z',
  startTime: 1_795_716_000_000,
  endTime: 1_795_719_600_000,
  durationSec: 3600,
  completed: true,
  exerciseLogs: [
    {
      variantId: 'back_squat',
      variantName: 'Back squat',
      isFondamentale: true,
      sets: [
        { setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true },
      ],
    },
  ],
  cardioLog: {
    equipment: 'vogatore',
    durationMin: 15,
    avgPace: '1:58/500m',
    sensations: 'Costante',
  },
  totalActualRestSec: 270,
  averageRestSec: 90,
  restPeriods: [{ timestamp: 1_795_716_120_000, targetSec: 90, durationSec: 90, label: 'Recupero' }],
};

const sampleActiveSession: WorkoutSessionLog = {
  id: 'sess_active_1',
  routineId: 'custom_empty_session',
  routineTitle: 'Seduta in corso',
  dayKey: 'gio',
  date: '2026-11-27T10:00:00.000Z',
  startTime: 1_795_773_600_000,
  durationSec: 0,
  completed: false,
  exerciseLogs: [],
  totalActualRestSec: 0,
  averageRestSec: 0,
  restPeriods: [],
};

const sampleBackupInput: IronTrackBackupData = {
  routines: DEFAULT_WEEKLY_ROUTINES,
  variants: INITIAL_EXERCISE_VARIANTS,
  variantWeights: {
    back_squat: {
      variantId: 'back_squat',
      variantName: 'Back squat',
      maxWeightKg: 120,
      lastUsedWeightKg: 100,
      lastUsedReps: 5,
      lastTrainedDate: '2026-11-26',
      progressionStreak: 2,
      history: [
        {
          date: '2026-11-26T18:00:00.000Z',
          sets: [{ weight: 100, reps: 5, completed: true }],
          maxWeight: 100,
          volumeKg: 500,
        },
      ],
    },
  },
  sessionLogs: [sampleSession],
  activeSession: sampleActiveSession,
  userProfile: {
    gender: 'uomo',
    weightKg: 78,
    heightCm: 179,
    age: 32,
  },
  preferences: {
    uiTheme: 'apple3d',
    playedVolleyballFriday: true,
    prsResetAt: 1_795_000_000_000,
  },
  progressions: {
    activeProgression: {
      id: 'prog_1',
      approachId: 'tidow_distribuito',
      approachName: 'Metodo Distribuito (Tidow)',
      startedAt: '2026-11-01T09:00:00.000Z',
      totalWeeks: 12,
      daysPerWeek: 2,
      currentWeek: 2,
      currentDayInWeek: 1,
      status: 'active',
      lifts: [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          current1RM: 120,
          target1RM: 135,
          stepKg: 2.5,
          roundingMode: 'auto',
        },
      ],
      completedSessions: [],
    },
  },
};

const defaultFallbacks: BackupDefaultsFallback = {
  userProfile: { gender: 'uomo', weightKg: 75, heightCm: 175, age: 30 },
  uiTheme: 'dark',
  playedVolleyballFriday: false,
  prsResetAt: null,
};

function createMemStorage(initial: Record<string, string> = {}): StorageLike & {
  dump: () => Record<string, string>;
} {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: k => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: k => {
      map.delete(k);
    },
    dump: () => Object.fromEntries(map.entries()),
  };
}

describe('backupService — esportazione versionata completa', () => {
  it('esporta tutte le sezioni persistenti, profilo, preferenze e sessione attiva senza mutare l’originale', () => {
    const fixedDate = new Date(2026, 10, 27, 9, 5); // 2026-11-27 09:05
    expect(formatBackupFilename(fixedDate)).toBe('irontrack-backup-2026-11-27-0905.json');

    const frozenInput: IronTrackBackupData = {
      ...sampleBackupInput,
      userProfile: Object.freeze({ ...sampleBackupInput.userProfile }),
      preferences: Object.freeze({ ...sampleBackupInput.preferences }),
    };

    const res = createBackupExport(frozenInput, { exportedAt: fixedDate });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.filename).toBe('irontrack-backup-2026-11-27-0905.json');
    expect(res.backup.format).toBe(BACKUP_FORMAT);
    expect(res.backup.schemaVersion).toBe(BACKUP_SCHEMA_VERSION);
    expect(res.backup.exportedAt).toBe(fixedDate.toISOString());
    expect(res.backup.data.activeSession?.id).toBe('sess_active_1');
    expect(res.backup.data.userProfile.weightKg).toBe(78);
    expect(res.backup.data.preferences.uiTheme).toBe('apple3d');
    expect(res.backup.data.preferences.playedVolleyballFriday).toBe(true);
    expect(res.backup.data.preferences.prsResetAt).toBe(1_795_000_000_000);
    expect(res.backup.data.progressions.activeProgression?.id).toBe('prog_1');

    // Esclusione di stati effimeri
    const rawObj = JSON.parse(res.json);
    expect(rawObj.data.restTimer).toBeUndefined();
    expect(rawObj.data.bleDevice).toBeUndefined();

    // Il file esportato deve superare immediatamente la validazione di re-importazione
    const revalidated = validateAndParseBackup(res.json, defaultFallbacks);
    expect(revalidated.ok).toBe(true);
    if (revalidated.ok) {
      expect(revalidated.payload.summary.sessionsCount).toBe(1);
      expect(revalidated.payload.summary.hasActiveSession).toBe(true);
      expect(revalidated.payload.summary.hasActiveProgression).toBe(true);
      // I campi validi non usati direttamente da tutte le view (es. avgPace) sono preservati
      expect(revalidated.payload.backup.data.sessionLogs[0].cardioLog?.avgPace).toBe('1:58/500m');
    }
  });

  it('rifiuta esportazione con timestamp non valido senza produrre JSON corrotto', () => {
    const res = createBackupExport(sampleBackupInput, { exportedAt: new Date('invalid-date') });
    expect(res.ok).toBe(false);
  });
});

describe('backupService — validazione rigorosa e compatibilità legacy', () => {
  it('accetta e converte un backup legacy pre-versionamento valido preservando i dati locali assenti nel file', () => {
    const customLocalProfile = { gender: 'donna' as const, weightKg: 61, heightCm: 168, age: 29 };
    const existingStorage = createMemStorage({
      [STORAGE_KEYS.USER_BIOMETRICS]: JSON.stringify(customLocalProfile),
      [STORAGE_KEYS.ACTIVE_SESSION]: JSON.stringify(sampleActiveSession),
      [STORAGE_KEYS.UI_THEME]: 'apple3d',
      [STORAGE_KEYS.VOLLEYBALL_FRIDAY]: 'true',
      [STORAGE_KEYS.PRS_RESET_AT]: '1795000000000',
    });

    const legacyPayload = JSON.stringify({
      routines: DEFAULT_WEEKLY_ROUTINES,
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: sampleBackupInput.variantWeights,
      sessionLogs: [sampleSession],
      activeProgression: null,
      exportedAt: '2026-11-25T12:00:00.000Z',
    });

    // Anche passando defaultFallbacks generici, i valori locali in storage devono prevalere e restare intatti
    const res = validateAndParseBackup(legacyPayload, defaultFallbacks, existingStorage);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.payload.summary.sourceKind).toBe('legacy_unversioned');
    expect(res.payload.backup.schemaVersion).toBe(1);
    expect(res.payload.warnings.length).toBe(1);
    expect(res.payload.backup.data.userProfile).toEqual(customLocalProfile);
    expect(res.payload.backup.data.activeSession?.id).toBe(sampleActiveSession.id);
    expect(res.payload.backup.data.preferences).toEqual({
      uiTheme: 'apple3d',
      playedVolleyballFriday: true,
      prsResetAt: 1_795_000_000_000,
    });
    expect(res.payload.legacyPreservedFields).toEqual(
      expect.arrayContaining([
        'activeSession',
        'userProfile',
        'uiTheme',
        'playedVolleyballFriday',
        'prsResetAt',
      ])
    );

    // Verifica durante il ripristino: le chiavi assenti nel legacy NON devono essere sovrascritte o cancellate
    const restoreRes = executeBackupRestore(res.payload, existingStorage);
    expect(restoreRes.ok).toBe(true);
    if (!restoreRes.ok) return;

    const dump = existingStorage.dump();
    expect(JSON.parse(dump[STORAGE_KEYS.SESSION_LOGS])).toHaveLength(1);
    expect(JSON.parse(dump[STORAGE_KEYS.USER_BIOMETRICS])).toEqual(customLocalProfile);
    expect(JSON.parse(dump[STORAGE_KEYS.ACTIVE_SESSION]).id).toBe(sampleActiveSession.id);
    expect(dump[STORAGE_KEYS.UI_THEME]).toBe('apple3d');
    expect(JSON.parse(dump[STORAGE_KEYS.VOLLEYBALL_FRIDAY])).toBe(true);
    expect(JSON.parse(dump[STORAGE_KEYS.PRS_RESET_AT])).toBe(1_795_000_000_000);
  });

  it('non scrive chiavi sintetiche in localStorage per i campi assenti in un backup legacy v0 su storage parziale', () => {
    const partialStorage = createMemStorage({
      [STORAGE_KEYS.UI_THEME]: 'apple3d',
    });

    const legacyPayload = JSON.stringify({
      routines: DEFAULT_WEEKLY_ROUTINES,
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: sampleBackupInput.variantWeights,
      sessionLogs: [sampleSession],
      activeProgression: null,
    });

    const res = validateAndParseBackup(legacyPayload, defaultFallbacks, partialStorage);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const restoreRes = executeBackupRestore(res.payload, partialStorage);
    expect(restoreRes.ok).toBe(true);

    const dump = partialStorage.dump();
    expect(dump[STORAGE_KEYS.UI_THEME]).toBe('apple3d');
    expect(dump[STORAGE_KEYS.USER_BIOMETRICS]).toBeUndefined();
    expect(dump[STORAGE_KEYS.ACTIVE_SESSION]).toBeUndefined();
    expect(dump[STORAGE_KEYS.VOLLEYBALL_FRIDAY]).toBeUndefined();
    expect(dump[STORAGE_KEYS.PRS_RESET_AT]).toBeUndefined();
  });

  it('rifiuta file vuoto, JSON malformato, dimensione eccessiva e format non IronTrack', () => {
    expect(validateAndParseBackup('', defaultFallbacks)).toMatchObject({ ok: false, code: 'EMPTY_INPUT' });
    expect(validateAndParseBackup('   \n  ', defaultFallbacks)).toMatchObject({ ok: false, code: 'EMPTY_INPUT' });
    expect(validateAndParseBackup('{invalid json', defaultFallbacks)).toMatchObject({ ok: false, code: 'INVALID_JSON' });
    expect(validateAndParseBackup('[]', defaultFallbacks)).toMatchObject({ ok: false, code: 'INVALID_FORMAT' });
    expect(validateAndParseBackup('{"format":"other-app","schemaVersion":1}', defaultFallbacks)).toMatchObject({
      ok: false,
      code: 'INVALID_FORMAT',
    });

    const oversized = 'x'.repeat(MAX_BACKUP_BYTES + 10);
    expect(validateAndParseBackup(oversized, defaultFallbacks)).toMatchObject({
      ok: false,
      code: 'PAYLOAD_TOO_LARGE',
    });
  });

  it('rifiuta schemaVersion mancante, non valida o versione futura', () => {
    const exported = createBackupExport(sampleBackupInput);
    if (!exported.ok) throw new Error('Setup export failed');

    const missingVersion = { ...exported.backup, schemaVersion: undefined };
    expect(validateAndParseBackup(JSON.stringify(missingVersion), defaultFallbacks)).toMatchObject({
      ok: false,
      code: 'MISSING_SCHEMA_VERSION',
    });

    const futureVersion = { ...exported.backup, schemaVersion: 99 };
    expect(validateAndParseBackup(JSON.stringify(futureVersion), defaultFallbacks)).toMatchObject({
      ok: false,
      code: 'UNSUPPORTED_FUTURE_VERSION',
    });

    const zeroVersion = { ...exported.backup, schemaVersion: 0 };
    expect(validateAndParseBackup(JSON.stringify(zeroVersion), defaultFallbacks)).toMatchObject({
      ok: false,
      code: 'UNSUPPORTED_VERSION',
    });
  });

  it('rifiuta proprietà mancanti, tipi errati, date invalide, numeri invalidi e incoerenze', () => {
    const exported = createBackupExport(sampleBackupInput);
    if (!exported.ok) throw new Error('Setup export failed');
    const base = exported.backup;

    // 1. Data mancante
    expect(
      validateAndParseBackup(JSON.stringify({ ...base, data: undefined }), defaultFallbacks).ok
    ).toBe(false);

    // 2. Date invalide
    expect(
      validateAndParseBackup(JSON.stringify({ ...base, exportedAt: 'not-a-date' }), defaultFallbacks).ok
    ).toBe(false);

    const badSessionDate = structuredClone(base);
    badSessionDate.data.sessionLogs[0].date = 'invalid-iso-date';
    expect(validateAndParseBackup(JSON.stringify(badSessionDate), defaultFallbacks).ok).toBe(false);

    // 3. Array corrotto / tipo errato
    const badRoutines = structuredClone(base) as unknown as Record<string, unknown>;
    (badRoutines.data as Record<string, unknown>).routines = [{ id: '', title: 123 }];
    expect(validateAndParseBackup(JSON.stringify(badRoutines), defaultFallbacks).ok).toBe(false);

    // 4. Numero non valido / fuori intervallo
    const badProfile = structuredClone(base);
    badProfile.data.userProfile.weightKg = -10;
    expect(validateAndParseBackup(JSON.stringify(badProfile), defaultFallbacks).ok).toBe(false);

    const badReps = structuredClone(base);
    badReps.data.sessionLogs[0].exerciseLogs[0].sets[0].actualReps = -3;
    expect(validateAndParseBackup(JSON.stringify(badReps), defaultFallbacks).ok).toBe(false);

    // 5. Incoerenza progressione (currentWeek > totalWeeks)
    const badProgression = structuredClone(base);
    if (badProgression.data.progressions.activeProgression) {
      badProgression.data.progressions.activeProgression.currentWeek = 99;
    }
    expect(validateAndParseBackup(JSON.stringify(badProgression), defaultFallbacks).ok).toBe(false);

    // 6. ID duplicati
    const dupSession = structuredClone(base);
    dupSession.data.sessionLogs.push(structuredClone(sampleSession));
    expect(validateAndParseBackup(JSON.stringify(dupSession), defaultFallbacks).ok).toBe(false);
  });
});

describe('backupService — ripristino su storage e protezione con rollback', () => {
  it('ripristina tutte le 10 chiavi e rimuove quelle null (activeSession/activeProgression)', () => {
    const minimalData: IronTrackBackupData = {
      ...sampleBackupInput,
      activeSession: null,
      preferences: { uiTheme: 'dark', playedVolleyballFriday: false, prsResetAt: null },
      progressions: { activeProgression: null },
    };
    const exp = createBackupExport(minimalData);
    if (!exp.ok) throw new Error('export failed');
    const validated = validateAndParseBackup(exp.json, defaultFallbacks);
    if (!validated.ok) throw new Error('validate failed');

    const storage = createMemStorage({
      [STORAGE_KEYS.ACTIVE_SESSION]: '{"old":"session"}',
      [STORAGE_KEYS.ACTIVE_PROGRESSION]: '{"old":"prog"}',
      [STORAGE_KEYS.PRS_RESET_AT]: '12345',
    });

    const restoreRes = executeBackupRestore(validated.payload, storage);
    expect(restoreRes.ok).toBe(true);

    const dump = storage.dump();
    expect(dump[STORAGE_KEYS.UI_THEME]).toBe('dark');
    expect(JSON.parse(dump[STORAGE_KEYS.USER_BIOMETRICS]).weightKg).toBe(78);
    expect(JSON.parse(dump[STORAGE_KEYS.SESSION_LOGS])).toHaveLength(1);
    expect(dump[STORAGE_KEYS.ACTIVE_SESSION]).toBeUndefined();
    expect(dump[STORAGE_KEYS.ACTIVE_PROGRESSION]).toBeUndefined();
    expect(dump[STORAGE_KEYS.PRS_RESET_AT]).toBeUndefined();
  });

  it('non altera localStorage se la validazione fallisce e ripristina lo stato precedente su errore in scrittura', () => {
    const exp = createBackupExport(sampleBackupInput);
    if (!exp.ok) throw new Error('export failed');
    const validated = validateAndParseBackup(exp.json, defaultFallbacks);
    if (!validated.ok) throw new Error('validate failed');

    // Simula storage con dati esistenti (alcune chiavi assenti come ACTIVE_SESSION)
    const backing = new Map<string, string>([
      [STORAGE_KEYS.ROUTINES, '[{"id":"orig"}]'],
      [STORAGE_KEYS.UI_THEME, 'dark'],
    ]);

    const failingOnWeightsStorage: StorageLike = {
      getItem: k => (backing.has(k) ? backing.get(k)! : null),
      setItem: (k, v) => {
        if (k === STORAGE_KEYS.VARIANT_WEIGHTS) {
          const err = new Error('Quota full');
          err.name = 'QuotaExceededError';
          throw err;
        }
        backing.set(k, v);
      },
      removeItem: k => {
        backing.delete(k);
      },
    };

    const res = executeBackupRestore(validated.payload, failingOnWeightsStorage);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.rolledBack).toBe(true);

    // I dati originali devono essere intatti e ACTIVE_SESSION (non ancora toccata o assente) non deve esistere
    expect(Object.fromEntries(backing.entries())).toEqual({
      [STORAGE_KEYS.ROUTINES]: '[{"id":"orig"}]',
      [STORAGE_KEYS.UI_THEME]: 'dark',
    });
  });
});
