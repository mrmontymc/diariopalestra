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
    expect(res.payload.backup.schemaVersion).toBe(BACKUP_SCHEMA_VERSION);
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

describe('backupService U.4-C.1 — validazione MetconResultLog.instructions e MetconConfig/MetconResultLog.emomIntervalSec', () => {
  function makeBackupWithMetcon(options: {
    routineEmomInterval?: unknown;
    includeRoutineEmomKey?: boolean;
    metconLogOverrides?: Record<string, unknown>;
    omitMetconLogInstructions?: boolean;
    omitMetconLogEmomInterval?: boolean;
  }) {
    const exported = createBackupExport(sampleBackupInput);
    if (!exported.ok) throw new Error('Setup export failed');
    const raw = JSON.parse(exported.json) as Record<string, any>;

    const baseMetconConfig: Record<string, unknown> = {
      id: 'metcon_u4c1_cfg',
      title: 'EMOM Test Config',
      type: 'emom',
      durationSec: 600,
      targetRounds: 5,
      movements: [{ name: 'Kettlebell Swing', repsOrDist: '12 reps', weightKg: 20 }],
      instructions: 'Mantieni ritmo costante',
    };
    if (options.includeRoutineEmomKey) {
      baseMetconConfig.emomIntervalSec = options.routineEmomInterval;
    }
    raw.data.routines[0] = {
      ...raw.data.routines[0],
      metcon: baseMetconConfig,
    };

    const baseMetconLog: Record<string, unknown> = {
      title: 'EMOM Test Log',
      type: 'emom',
      movements: [{ name: 'Kettlebell Swing', repsOrDist: '12 reps', weightKg: 20 }],
      roundsCompleted: 5,
      partialReps: 0,
      elapsedTimeSec: 300,
      targetRounds: 5,
      sensations: 'Buona tenuta',
    };
    if (!options.omitMetconLogInstructions) {
      baseMetconLog.instructions = 'Istruzioni circuito';
    }
    if (!options.omitMetconLogEmomInterval) {
      baseMetconLog.emomIntervalSec = 60;
    }
    Object.assign(baseMetconLog, options.metconLogOverrides || {});

    raw.data.sessionLogs[0] = {
      ...raw.data.sessionLogs[0],
      metconLog: baseMetconLog,
    };

    return raw;
  }

  it('valida MetconResultLog.instructions su tutti i casi (assente, stringa vuota/piena accettati; numero, booleano, array, oggetto, null rifiutati)', () => {
    // 1. Proprietà assente -> accettata senza inventare valori
    const absentRaw = makeBackupWithMetcon({
      omitMetconLogInstructions: true,
      omitMetconLogEmomInterval: true,
    });
    const absentRes = validateAndParseBackup(JSON.stringify(absentRaw), defaultFallbacks);
    expect(absentRes.ok).toBe(true);
    if (absentRes.ok) {
      expect(absentRes.payload.backup.data.sessionLogs[0].metconLog?.instructions).toBeUndefined();
      expect('instructions' in (absentRes.payload.backup.data.sessionLogs[0].metconLog || {})).toBe(false);
    }

    // 2. Stringa vuota e stringa non vuota -> accettate e preservate intatte
    for (const validValue of ['', 'Mantieni cadenza 12 rep/min']) {
      const validRaw = makeBackupWithMetcon({
        metconLogOverrides: { instructions: validValue },
      });
      const res = validateAndParseBackup(JSON.stringify(validRaw), defaultFallbacks);
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.payload.backup.data.sessionLogs[0].metconLog?.instructions).toBe(validValue);
      }
    }

    // 3. Tipi non stringa (numero, booleano, array, oggetto, null) -> rifiutati anche su activeSession
    const invalidInstructionsCases: unknown[] = [123, 0, true, false, ['nota'], [], { text: 'nota' }, null];
    for (const invalidValue of invalidInstructionsCases) {
      const invalidSessionRaw = makeBackupWithMetcon({
        metconLogOverrides: { instructions: invalidValue },
      });
      const res = validateAndParseBackup(JSON.stringify(invalidSessionRaw), defaultFallbacks);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe('VALIDATION_ERROR');
      }

      const invalidActiveRaw = makeBackupWithMetcon({});
      invalidActiveRaw.data.activeSession = {
        ...invalidActiveRaw.data.activeSession,
        metconLog: {
          title: 'Active Metcon',
          type: 'amrap',
          movements: [{ name: 'Burpee', repsOrDist: '10 reps' }],
          roundsCompleted: 1,
          partialReps: 0,
          elapsedTimeSec: 60,
          sensations: '',
          instructions: invalidValue,
        },
      };
      const activeRes = validateAndParseBackup(JSON.stringify(invalidActiveRaw), defaultFallbacks);
      expect(activeRes.ok).toBe(false);
      if (!activeRes.ok) {
        expect(activeRes.code).toBe('VALIDATION_ERROR');
      }
    }
  });

  it('valida emomIntervalSec su MetconConfig e MetconResultLog (assente e positivo finito accettati; 0, negativi, stringhe, NaN, Infinity, null rifiutati)', () => {
    // 1. Proprietà assente su entrambi i modelli (anche in formato legacy v0) -> accettata senza inserire default
    const legacyAbsent = JSON.stringify({
      routines: [
        {
          ...DEFAULT_WEEKLY_ROUTINES[0],
          metcon: {
            id: 'legacy_mc_1',
            title: 'Legacy EMOM',
            type: 'emom',
            durationSec: 600,
            targetRounds: 5,
            movements: [{ name: 'Swing', repsOrDist: '12 reps' }],
            instructions: 'Legacy note',
          },
        },
      ],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      sessionLogs: [
        {
          ...sampleSession,
          metconLog: {
            title: 'Legacy EMOM Log',
            type: 'emom',
            movements: [{ name: 'Swing', repsOrDist: '12 reps' }],
            roundsCompleted: 5,
            partialReps: 0,
            elapsedTimeSec: 300,
            sensations: 'Ok',
          },
        },
      ],
      activeProgression: null,
    });
    const legacyAbsentRes = validateAndParseBackup(legacyAbsent, defaultFallbacks);
    expect(legacyAbsentRes.ok).toBe(true);
    if (legacyAbsentRes.ok) {
      expect(legacyAbsentRes.payload.backup.data.routines[0].metcon?.emomIntervalSec).toBeUndefined();
      expect(legacyAbsentRes.payload.backup.data.sessionLogs[0].metconLog?.emomIntervalSec).toBeUndefined();
      expect(legacyAbsentRes.payload.backup.data.sessionLogs[0].metconLog?.instructions).toBeUndefined();
    }

    // 2. Numero positivo finito -> accettato e preservato fedelmente su entrambi i modelli
    const validRaw = makeBackupWithMetcon({
      includeRoutineEmomKey: true,
      routineEmomInterval: 45,
      metconLogOverrides: { emomIntervalSec: 90, instructions: 'Intervalli lunghi' },
    });
    const validRes = validateAndParseBackup(JSON.stringify(validRaw), defaultFallbacks);
    expect(validRes.ok).toBe(true);
    if (validRes.ok) {
      expect(validRes.payload.backup.data.routines[0].metcon?.emomIntervalSec).toBe(45);
      expect(validRes.payload.backup.data.sessionLogs[0].metconLog?.emomIntervalSec).toBe(90);
      expect(validRes.payload.backup.data.sessionLogs[0].metconLog?.instructions).toBe('Intervalli lunghi');
    }

    // 3. Valori JSON rifiutati su entrambi i modelli: 0, negativo, stringa numerica, null
    const invalidJsonValues: unknown[] = [0, -1, -60, '60', null];
    for (const badVal of invalidJsonValues) {
      const badConfigRaw = makeBackupWithMetcon({
        includeRoutineEmomKey: true,
        routineEmomInterval: badVal,
      });
      const badConfigRes = validateAndParseBackup(JSON.stringify(badConfigRaw), defaultFallbacks);
      expect(badConfigRes.ok).toBe(false);
      if (!badConfigRes.ok) expect(badConfigRes.code).toBe('VALIDATION_ERROR');

      const badLogRaw = makeBackupWithMetcon({
        metconLogOverrides: { emomIntervalSec: badVal },
      });
      const badLogRes = validateAndParseBackup(JSON.stringify(badLogRaw), defaultFallbacks);
      expect(badLogRes.ok).toBe(false);
      if (!badLogRes.ok) expect(badLogRes.code).toBe('VALIDATION_ERROR');
    }

    // 4. Valori non finiti reali via JSON: 1e400 (JSON.parse -> Infinity), -1e400 (-> -Infinity) e token NaN/Infinity
    const sentinel = 987654321;
    const configWithSentinel = JSON.stringify(
      makeBackupWithMetcon({
        includeRoutineEmomKey: true,
        routineEmomInterval: sentinel,
      })
    );
    const logWithSentinel = JSON.stringify(
      makeBackupWithMetcon({
        metconLogOverrides: { emomIntervalSec: sentinel },
      })
    );

    for (const rawToken of ['1e400', '-1e400', 'NaN', 'Infinity']) {
      const badCfgJson = configWithSentinel.replace(String(sentinel), rawToken);
      const badLogJson = logWithSentinel.replace(String(sentinel), rawToken);
      expect(validateAndParseBackup(badCfgJson, defaultFallbacks).ok).toBe(false);
      expect(validateAndParseBackup(badLogJson, defaultFallbacks).ok).toBe(false);
    }
  });
});

import {
  createMetconInventoryFromPreset,
  createUnspecifiedMetconInventory,
  customizeMetconInventory,
} from '../utils/metconInventory';

describe('backupService M.3.2.5.1 — inventario METCON (export, validazione rigorosa, compatibilità e rollback)', () => {
  it('17 & 18. export v1 include sempre metconInventory sia specified (incl. bodyweight_only []) sia unspecified (null/null)', () => {
    const specifiedInput: IronTrackBackupData = {
      ...sampleBackupInput,
      preferences: {
        ...sampleBackupInput.preferences,
        metconInventory: createMetconInventoryFromPreset('bodyweight_only', 1_700_000_000_000),
      },
    };
    const specifiedExport = createBackupExport(specifiedInput);
    expect(specifiedExport.ok).toBe(true);
    if (specifiedExport.ok) {
      expect(specifiedExport.backup.data.preferences.metconInventory).toEqual({
        availabilityState: 'specified',
        availableEquipment: [],
        availableEnvironment: [],
        presetId: 'bodyweight_only',
        isCustomized: false,
        updatedAt: 1_700_000_000_000,
      });
    }

    const unspecifiedInput: IronTrackBackupData = {
      ...sampleBackupInput,
      preferences: {
        ...sampleBackupInput.preferences,
        metconInventory: createUnspecifiedMetconInventory(),
      },
    };
    const unspecifiedExport = createBackupExport(unspecifiedInput);
    expect(unspecifiedExport.ok).toBe(true);
    if (unspecifiedExport.ok) {
      expect(unspecifiedExport.backup.data.preferences.metconInventory).toEqual({
        availabilityState: 'unspecified',
        availableEquipment: null,
        availableEnvironment: null,
        presetId: null,
        isCustomized: false,
        updatedAt: null,
      });
    }
  });

  it('19 & 20. valida positivamente sia backup v1 precedenti senza metconInventory sia backup con inventario valido', () => {
    const baseExport = createBackupExport(sampleBackupInput);
    if (!baseExport.ok) throw new Error('Setup export failed');

    // v1 pre-M.3.2.5 (privo di preferences.metconInventory)
    const preM325Raw = JSON.parse(baseExport.json);
    delete preM325Raw.data.preferences.metconInventory;
    const preRes = validateAndParseBackup(JSON.stringify(preM325Raw), defaultFallbacks);
    expect(preRes.ok).toBe(true);
    if (preRes.ok) {
      expect(preRes.payload.legacyPreservedFields).toContain('metconInventory');
      expect(preRes.payload.warnings.some(w => /inventario METCON/i.test(w))).toBe(true);
    }

    // v1 con inventario custom valido
    const customInventory = customizeMetconInventory(
      createMetconInventoryFromPreset('home_gym_essential', 1_700_000_000_000),
      { availableEquipment: ['manubri', 'bilanciere'], availableEnvironment: ['linear_space'] },
      1_700_000_100_000
    );
    const withCustom = createBackupExport({
      ...sampleBackupInput,
      preferences: {
        ...sampleBackupInput.preferences,
        metconInventory: customInventory,
      },
    });
    if (!withCustom.ok) throw new Error('Setup custom export failed');
    const customRes = validateAndParseBackup(withCustom.json, defaultFallbacks);
    expect(customRes.ok).toBe(true);
    if (customRes.ok) {
      expect(customRes.payload.backup.data.preferences.metconInventory).toEqual(customInventory);
      expect(customRes.payload.legacyPreservedFields).toBeUndefined();
    }
  });

  it('21, 22, 23 & 30. rifiuta con VALIDATION_ERROR token sconosciuti, duplicati, strutture incoerenti e timestamp invalidi senza alterare storage', () => {
    const baseExport = createBackupExport(sampleBackupInput);
    if (!baseExport.ok) throw new Error('Setup export failed');
    const baseObj = JSON.parse(baseExport.json);

    const invalidCases: unknown[] = [
      // Token attrezzatura sconosciuto
      {
        availabilityState: 'specified',
        availableEquipment: ['attrezzo_inesistente'],
        availableEnvironment: [],
        presetId: 'custom',
        isCustomized: true,
        updatedAt: null,
      },
      // Token ambiente sconosciuto
      {
        availabilityState: 'specified',
        availableEquipment: [],
        availableEnvironment: ['ambiente_finto'],
        presetId: 'custom',
        isCustomized: true,
        updatedAt: null,
      },
      // Token duplicati
      {
        availabilityState: 'specified',
        availableEquipment: ['manubri', 'manubri'],
        availableEnvironment: [],
        presetId: 'custom',
        isCustomized: true,
        updatedAt: null,
      },
      // Unspecified con array vuoti o preset implicito
      {
        availabilityState: 'unspecified',
        availableEquipment: [],
        availableEnvironment: [],
        presetId: null,
        isCustomized: false,
        updatedAt: null,
      },
      {
        availabilityState: 'unspecified',
        availableEquipment: null,
        availableEnvironment: null,
        presetId: 'bodyweight_only',
        isCustomized: false,
        updatedAt: null,
      },
      // Specified con null invece di array
      {
        availabilityState: 'specified',
        availableEquipment: null,
        availableEnvironment: [],
        presetId: 'custom',
        isCustomized: true,
        updatedAt: null,
      },
      // Incoerenza presetId / isCustomized
      {
        availabilityState: 'specified',
        availableEquipment: ['bilanciere'],
        availableEnvironment: [],
        presetId: 'home_gym_essential',
        isCustomized: false,
        updatedAt: null,
      },
      {
        availabilityState: 'specified',
        availableEquipment: [],
        availableEnvironment: [],
        presetId: 'custom',
        isCustomized: false,
        updatedAt: null,
      },
      // Timestamp invalido (negativo o stringa)
      {
        availabilityState: 'specified',
        availableEquipment: [],
        availableEnvironment: [],
        presetId: 'bodyweight_only',
        isCustomized: false,
        updatedAt: -100,
      },
      {
        availabilityState: 'specified',
        availableEquipment: [],
        availableEnvironment: [],
        presetId: 'bodyweight_only',
        isCustomized: false,
        updatedAt: '2026-01-01',
      },
    ];

    const storage = createMemStorage({
      [STORAGE_KEYS.METCON_INVENTORY]: JSON.stringify(
        createMetconInventoryFromPreset('full_gym', 1_700_000_000_000)
      ),
    });
    const beforeDump = storage.dump();

    for (const badInventory of invalidCases) {
      const candidate = structuredClone(baseObj);
      candidate.data.preferences.metconInventory = badInventory;
      const res = validateAndParseBackup(JSON.stringify(candidate), defaultFallbacks, storage);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe('VALIDATION_ERROR');
      }
      expect(storage.dump()).toEqual(beforeDump);
    }
  });

  it('24, 25 & 34. backup v1 senza inventario preserva quello locale e non introduce entry nella transazione', () => {
    const baseExport = createBackupExport(sampleBackupInput);
    if (!baseExport.ok) throw new Error('Setup export failed');
    const preM325Raw = JSON.parse(baseExport.json);
    delete preM325Raw.data.preferences.metconInventory;
    const preJson = JSON.stringify(preM325Raw);

    // Caso A: inventario locale presente -> preservato e nessuna scrittura sulla chiave
    const localHomeGym = createMetconInventoryFromPreset('home_gym_essential', 1_700_000_000_000);
    const touchedKeysA: string[] = [];
    const backingA = new Map<string, string>([
      [STORAGE_KEYS.METCON_INVENTORY, JSON.stringify(localHomeGym)],
    ]);
    const trackedStorageA: StorageLike = {
      getItem: k => (backingA.has(k) ? backingA.get(k)! : null),
      setItem: (k, v) => {
        touchedKeysA.push(k);
        backingA.set(k, v);
      },
      removeItem: k => {
        touchedKeysA.push(k);
        backingA.delete(k);
      },
    };

    const prepA = validateAndParseBackup(preJson, defaultFallbacks, trackedStorageA);
    expect(prepA.ok).toBe(true);
    if (!prepA.ok) return;
    const restoreA = executeBackupRestore(prepA.payload, trackedStorageA);
    expect(restoreA.ok).toBe(true);
    expect(touchedKeysA).not.toContain(STORAGE_KEYS.METCON_INVENTORY);
    expect(JSON.parse(backingA.get(STORAGE_KEYS.METCON_INVENTORY)!)).toEqual(localHomeGym);

    // Caso B: chiave locale assente -> rimane assente (unspecified), nessuna entry aggiunta
    const touchedKeysB: string[] = [];
    const backingB = new Map<string, string>();
    const trackedStorageB: StorageLike = {
      getItem: k => (backingB.has(k) ? backingB.get(k)! : null),
      setItem: (k, v) => {
        touchedKeysB.push(k);
        backingB.set(k, v);
      },
      removeItem: k => {
        touchedKeysB.push(k);
        backingB.delete(k);
      },
    };

    const prepB = validateAndParseBackup(preJson, defaultFallbacks, trackedStorageB);
    expect(prepB.ok).toBe(true);
    if (!prepB.ok) return;
    const restoreB = executeBackupRestore(prepB.payload, trackedStorageB);
    expect(restoreB.ok).toBe(true);
    expect(touchedKeysB).not.toContain(STORAGE_KEYS.METCON_INVENTORY);
    expect(backingB.has(STORAGE_KEYS.METCON_INVENTORY)).toBe(false);
  });

  it('26, 27 & 34. backup legacy v0 senza inventario preserva quello locale (o resta unspecified se assente) senza entry nella transazione', () => {
    const legacyPayload = JSON.stringify({
      routines: DEFAULT_WEEKLY_ROUTINES,
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: sampleBackupInput.variantWeights,
      sessionLogs: [sampleSession],
      activeProgression: null,
      exportedAt: '2026-11-25T12:00:00.000Z',
    });

    // Con inventario locale presente
    const localFullGym = createMetconInventoryFromPreset('full_gym', 1_700_000_000_000);
    const touchedWithLocal: string[] = [];
    const backingWithLocal = new Map<string, string>([
      [STORAGE_KEYS.METCON_INVENTORY, JSON.stringify(localFullGym)],
    ]);
    const storageWithLocal: StorageLike = {
      getItem: k => (backingWithLocal.has(k) ? backingWithLocal.get(k)! : null),
      setItem: (k, v) => {
        touchedWithLocal.push(k);
        backingWithLocal.set(k, v);
      },
      removeItem: k => {
        touchedWithLocal.push(k);
        backingWithLocal.delete(k);
      },
    };

    const prepLocal = validateAndParseBackup(legacyPayload, defaultFallbacks, storageWithLocal);
    expect(prepLocal.ok).toBe(true);
    if (!prepLocal.ok) return;
    expect(prepLocal.payload.legacyPreservedFields).toContain('metconInventory');
    expect(executeBackupRestore(prepLocal.payload, storageWithLocal).ok).toBe(true);
    expect(touchedWithLocal).not.toContain(STORAGE_KEYS.METCON_INVENTORY);
    expect(JSON.parse(backingWithLocal.get(STORAGE_KEYS.METCON_INVENTORY)!)).toEqual(localFullGym);

    // Senza chiave locale -> rimane assente (unspecified)
    const emptyStorage = createMemStorage();
    const prepEmpty = validateAndParseBackup(legacyPayload, defaultFallbacks, emptyStorage);
    expect(prepEmpty.ok).toBe(true);
    if (!prepEmpty.ok) return;
    expect(executeBackupRestore(prepEmpty.payload, emptyStorage).ok).toBe(true);
    expect(emptyStorage.dump()[STORAGE_KEYS.METCON_INVENTORY]).toBeUndefined();
  });

  it('28, 29 & 31. ripristina fedelmente specified, rimuove la chiave se unspecified e conserva round-trip completo', () => {
    const customInv = customizeMetconInventory(
      createMetconInventoryFromPreset('home_gym_essential', 1_700_000_000_000),
      { availableEquipment: ['manubri', 'kettlebell', 'air_bike'], availableEnvironment: ['wall_target'] },
      1_700_000_999_000
    );

    const specifiedExport = createBackupExport({
      ...sampleBackupInput,
      preferences: { ...sampleBackupInput.preferences, metconInventory: customInv },
    });
    if (!specifiedExport.ok) throw new Error('Export specified failed');
    const parsedSpec = validateAndParseBackup(specifiedExport.json, defaultFallbacks);
    if (!parsedSpec.ok) throw new Error('Validate specified failed');

    const storage = createMemStorage();
    expect(executeBackupRestore(parsedSpec.payload, storage).ok).toBe(true);
    expect(JSON.parse(storage.dump()[STORAGE_KEYS.METCON_INVENTORY])).toEqual(customInv);

    // Ora import di un backup con unspecified esplicito deve rimuovere la chiave esistente
    const unspecifiedExport = createBackupExport({
      ...sampleBackupInput,
      preferences: {
        ...sampleBackupInput.preferences,
        metconInventory: createUnspecifiedMetconInventory(),
      },
    });
    if (!unspecifiedExport.ok) throw new Error('Export unspecified failed');
    const parsedUnspec = validateAndParseBackup(unspecifiedExport.json, defaultFallbacks);
    if (!parsedUnspec.ok) throw new Error('Validate unspecified failed');

    expect(executeBackupRestore(parsedUnspec.payload, storage).ok).toBe(true);
    expect(storage.dump()[STORAGE_KEYS.METCON_INVENTORY]).toBeUndefined();
  });

  it('32 & 33. rollback atomico quando fallisce la scrittura su METCON_INVENTORY o su una chiave precedente/successiva', () => {
    const newInv = createMetconInventoryFromPreset('full_gym', 1_700_000_500_000);
    const exp = createBackupExport({
      ...sampleBackupInput,
      preferences: { ...sampleBackupInput.preferences, metconInventory: newInv },
    });
    if (!exp.ok) throw new Error('Export failed');
    const validated = validateAndParseBackup(exp.json, defaultFallbacks);
    if (!validated.ok) throw new Error('Validation failed');

    const originalInv = createMetconInventoryFromPreset('bodyweight_only', 1_600_000_000_000);

    // Caso 32: errore direttamente su METCON_INVENTORY -> tutte le chiavi scritte prima vengono ripristinate
    const backing32 = new Map<string, string>([
      [STORAGE_KEYS.ROUTINES, '[{"id":"orig-routine"}]'],
      [STORAGE_KEYS.METCON_INVENTORY, JSON.stringify(originalInv)],
    ]);
    const failOnInventoryStorage: StorageLike = {
      getItem: k => (backing32.has(k) ? backing32.get(k)! : null),
      setItem: (k, v) => {
        if (k === STORAGE_KEYS.METCON_INVENTORY && v.includes('full_gym')) {
          const err = new Error('Quota exceeded on METCON_INVENTORY');
          err.name = 'QuotaExceededError';
          throw err;
        }
        backing32.set(k, v);
      },
      removeItem: k => {
        backing32.delete(k);
      },
    };

    const res32 = executeBackupRestore(validated.payload, failOnInventoryStorage);
    expect(res32.ok).toBe(false);
    if (!res32.ok) {
      expect(res32.rolledBack).toBe(true);
      expect(res32.failedKey).toBe(STORAGE_KEYS.METCON_INVENTORY);
    }
    expect(Object.fromEntries(backing32.entries())).toEqual({
      [STORAGE_KEYS.ROUTINES]: '[{"id":"orig-routine"}]',
      [STORAGE_KEYS.METCON_INVENTORY]: JSON.stringify(originalInv),
    });

    // Caso 33: errore su una chiave successiva (UI_THEME) dopo che METCON_INVENTORY è già stata scritta → rollback ripristina anche METCON_INVENTORY
    const backing33 = new Map<string, string>([
      [STORAGE_KEYS.ROUTINES, '[{"id":"orig-routine"}]'],
      [STORAGE_KEYS.UI_THEME, 'dark'],
      [STORAGE_KEYS.METCON_INVENTORY, JSON.stringify(originalInv)],
    ]);
    let metconInvWrittenBeforeFailure = false;
    const failOnSubsequentKeyStorage: StorageLike = {
      getItem: k => (backing33.has(k) ? backing33.get(k)! : null),
      setItem: (k, v) => {
        if (k === STORAGE_KEYS.METCON_INVENTORY && v.includes('full_gym')) {
          metconInvWrittenBeforeFailure = true;
        }
        if (k === STORAGE_KEYS.UI_THEME && v === 'apple3d') {
          const err = new Error('Write failed on subsequent UI_THEME');
          err.name = 'SecurityError';
          throw err;
        }
        backing33.set(k, v);
      },
      removeItem: k => {
        backing33.delete(k);
      },
    };
    const res33 = executeBackupRestore(validated.payload, failOnSubsequentKeyStorage);
    expect(metconInvWrittenBeforeFailure).toBe(true);
    expect(res33.ok).toBe(false);
    if (!res33.ok) {
      expect(res33.rolledBack).toBe(true);
      expect(res33.failedKey).toBe(STORAGE_KEYS.UI_THEME);
    }
    expect(backing33.get(STORAGE_KEYS.ROUTINES)).toBe('[{"id":"orig-routine"}]');
    expect(backing33.get(STORAGE_KEYS.UI_THEME)).toBe('dark');
    expect(backing33.get(STORAGE_KEYS.METCON_INVENTORY)).toBe(JSON.stringify(originalInv));
  });
});

describe('backupService M.3.2.5.1.1 — rilevamento esplicito metconInventory nei backup legacy v0', () => {
  const baseLegacyObj = {
    routines: DEFAULT_WEEKLY_ROUTINES,
    variants: INITIAL_EXERCISE_VARIANTS,
    variantWeights: sampleBackupInput.variantWeights,
    sessionLogs: [sampleSession],
    activeProgression: null,
    exportedAt: '2026-11-25T12:00:00.000Z',
  };

  function createTrackedStorageWithLocalInventory(localInvJson: string) {
    const backing = new Map<string, string>([
      [STORAGE_KEYS.ROUTINES, '[{"id":"local-r"}]'],
      [STORAGE_KEYS.METCON_INVENTORY, localInvJson],
    ]);
    let writesCount = 0;
    let removesCount = 0;
    const storage: StorageLike & { dump: () => Record<string, string> } = {
      getItem: k => (backing.has(k) ? backing.get(k)! : null),
      setItem: (k, v) => {
        writesCount++;
        backing.set(k, v);
      },
      removeItem: k => {
        removesCount++;
        backing.delete(k);
      },
      dump: () => Object.fromEntries(backing.entries()),
    };
    return {
      storage,
      getWriteOps: () => writesCount + removesCount,
    };
  }

  it('rifiuta con VALIDATION_ERROR legacy v0 con preferences.metconInventory: null senza alterare lo storage', () => {
    const localInv = createMetconInventoryFromPreset('home_gym_essential', 1_700_000_000_000);
    const { storage, getWriteOps } = createTrackedStorageWithLocalInventory(
      JSON.stringify(localInv)
    );
    const beforeDump = storage.dump();

    const payload = JSON.stringify({
      ...baseLegacyObj,
      preferences: {
        metconInventory: null,
      },
    });

    const res = validateAndParseBackup(payload, defaultFallbacks, storage);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('VALIDATION_ERROR');
    }
    expect(getWriteOps()).toBe(0);
    expect(storage.dump()).toEqual(beforeDump);
    expect(JSON.parse(storage.getItem(STORAGE_KEYS.METCON_INVENTORY)!)).toEqual(localInv);
  });

  it('rifiuta con VALIDATION_ERROR legacy v0 con metconInventory: null top-level senza alterare lo storage', () => {
    const localInv = createMetconInventoryFromPreset('full_gym', 1_700_000_000_000);
    const { storage, getWriteOps } = createTrackedStorageWithLocalInventory(
      JSON.stringify(localInv)
    );
    const beforeDump = storage.dump();

    const payload = JSON.stringify({
      ...baseLegacyObj,
      metconInventory: null,
    });

    const res = validateAndParseBackup(payload, defaultFallbacks, storage);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('VALIDATION_ERROR');
    }
    expect(getWriteOps()).toBe(0);
    expect(storage.dump()).toEqual(beforeDump);
    expect(JSON.parse(storage.getItem(STORAGE_KEYS.METCON_INVENTORY)!)).toEqual(localInv);
  });

  it('rifiuta con VALIDATION_ERROR legacy v0 con preferences.metconInventory: null anche se top-level è valido (nessun fallback)', () => {
    const localInv = createMetconInventoryFromPreset('bodyweight_only', 1_700_000_000_000);
    const validTopLevelInv = createMetconInventoryFromPreset('full_gym', 1_700_000_111_000);
    const { storage, getWriteOps } = createTrackedStorageWithLocalInventory(
      JSON.stringify(localInv)
    );
    const beforeDump = storage.dump();

    const payload = JSON.stringify({
      ...baseLegacyObj,
      preferences: {
        metconInventory: null,
      },
      metconInventory: validTopLevelInv,
    });

    const res = validateAndParseBackup(payload, defaultFallbacks, storage);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('VALIDATION_ERROR');
    }
    expect(getWriteOps()).toBe(0);
    expect(storage.dump()).toEqual(beforeDump);
    expect(JSON.parse(storage.getItem(STORAGE_KEYS.METCON_INVENTORY)!)).toEqual(localInv);
  });

  it('preserva l’inventario locale quando il campo metconInventory è assente in entrambe le posizioni del legacy v0', () => {
    const localInv = createMetconInventoryFromPreset('home_gym_essential', 1_700_000_000_000);
    const { storage } = createTrackedStorageWithLocalInventory(JSON.stringify(localInv));

    const payload = JSON.stringify({
      ...baseLegacyObj,
      preferences: {
        uiTheme: 'dark',
      },
    });

    const parsed = validateAndParseBackup(payload, defaultFallbacks, storage);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.payload.legacyPreservedFields).toContain('metconInventory');
    const restoreRes = executeBackupRestore(parsed.payload, storage);
    expect(restoreRes.ok).toBe(true);
    expect(JSON.parse(storage.getItem(STORAGE_KEYS.METCON_INVENTORY)!)).toEqual(localInv);
  });

  it('importa correttamente un legacy v0 con metconInventory valido (e mantiene precedenza di preferences su top-level)', () => {
    const localInv = createMetconInventoryFromPreset('bodyweight_only', 1_600_000_000_000);
    const prefsInv = createMetconInventoryFromPreset('home_gym_essential', 1_700_000_222_000);
    const topInv = createMetconInventoryFromPreset('full_gym', 1_700_000_333_000);

    // Caso 1: presente in preferences e top-level -> prevale preferences
    const storage1 = createMemStorage({
      [STORAGE_KEYS.METCON_INVENTORY]: JSON.stringify(localInv),
    });
    const payloadBoth = JSON.stringify({
      ...baseLegacyObj,
      preferences: {
        metconInventory: prefsInv,
      },
      metconInventory: topInv,
    });
    const resBoth = validateAndParseBackup(payloadBoth, defaultFallbacks, storage1);
    expect(resBoth.ok).toBe(true);
    if (!resBoth.ok) return;
    expect(resBoth.payload.legacyPreservedFields).not.toContain('metconInventory');
    expect(executeBackupRestore(resBoth.payload, storage1).ok).toBe(true);
    expect(JSON.parse(storage1.dump()[STORAGE_KEYS.METCON_INVENTORY])).toEqual(prefsInv);

    // Caso 2: presente solo top-level -> importato
    const storage2 = createMemStorage({
      [STORAGE_KEYS.METCON_INVENTORY]: JSON.stringify(localInv),
    });
    const payloadTopOnly = JSON.stringify({
      ...baseLegacyObj,
      metconInventory: topInv,
    });
    const resTop = validateAndParseBackup(payloadTopOnly, defaultFallbacks, storage2);
    expect(resTop.ok).toBe(true);
    if (!resTop.ok) return;
    expect(resTop.payload.legacyPreservedFields).not.toContain('metconInventory');
    expect(executeBackupRestore(resTop.payload, storage2).ok).toBe(true);
    expect(JSON.parse(storage2.dump()[STORAGE_KEYS.METCON_INVENTORY])).toEqual(topInv);
  });
});



