import { describe, expect, it } from 'vitest';
import type { MetconIntervalSequenceSpec } from '../types/metconDomain';
import type {
  ExerciseVariant,
  MetconMovementSemanticSnapshot,
  WorkoutRoutine,
  WorkoutSessionLog
} from '../types/workout';
import { DEFAULT_WEEKLY_ROUTINES } from '../data/defaultProgram';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import {
  BACKUP_SCHEMA_VERSION,
  createBackupExport,
  executeBackupRestore,
  validateAndParseBackup
} from '../utils/backupService';
import { buildIntervalExecutionPlan } from '../utils/intervalEngine';
import {
  generateRandomMetcon,
  isIntervalGeneratedMetcon,
  toMetconConfig,
  toMetconResultLog,
  type AnyGeneratedMetcon,
  type IntervalGeneratedMetcon
} from '../utils/metconGenerator';
import { createMetconInventoryFromPreset } from '../utils/metconInventory';
import {
  buildUnresolvedMetconMovementSnapshot,
  classifyMetconMovementSemanticSnapshot
} from '../utils/metconSemanticSnapshot';
import { STORAGE_KEYS, type StorageLike } from '../utils/storagePersistence';

function createMemStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: key => (map.has(key) ? map.get(key)! : null),
    setItem: (key, val) => {
      map.set(key, val);
    },
    removeItem: key => {
      map.delete(key);
    }
  };
}

const defaultFallbacks = {
  routines: DEFAULT_WEEKLY_ROUTINES,
  variants: INITIAL_EXERCISE_VARIANTS,
  userProfile: {
    gender: 'uomo' as const,
    weightKg: 75,
    heightCm: 178,
    age: 30
  },
  uiTheme: 'dark' as const,
  playedVolleyballFriday: false,
  prsResetAt: null as number | null,
  metconInventory: createMetconInventoryFromPreset('full_gym')
};

function getVariant(id: string): ExerciseVariant {
  const found = INITIAL_EXERCISE_VARIANTS.find(v => v.id === id);
  if (!found) {
    throw new Error(`Variante non trovata nel catalogo di test: ${id}`);
  }
  return found;
}

function buildTimedIntervalVariants(): ExerciseVariant[] {
  const makeTimed = (baseId: string, id: string, name: string, sec: number): ExerciseVariant => {
    const base = getVariant(baseId);
    return {
      ...base,
      id,
      name,
      metconMetadata: {
        ...base.metconMetadata!,
        eligibility: 'eligible',
        eligibilityRestrictions: [],
        allowedFormats: undefined,
        prescriptions: [
          { unit: 'secondi', min: sec, max: sec },
          { unit: 'ripetizioni', min: 10, max: 10 }
        ]
      }
    };
  };
  return [
    makeTimed('air_squat', 'e1_timed_squat', 'E1 Timed Squat', 30),
    makeTimed('push_up', 'e1_timed_pushup', 'E1 Timed Push Up', 45)
  ];
}

function buildPrescriptionOnlyVariants(): ExerciseVariant[] {
  const makeRx = (baseId: string, id: string, name: string, reps: number): ExerciseVariant => {
    const base = getVariant(baseId);
    return {
      ...base,
      id,
      name,
      metconMetadata: {
        ...base.metconMetadata!,
        eligibility: 'eligible',
        eligibilityRestrictions: [],
        allowedFormats: undefined,
        prescriptions: [{ unit: 'ripetizioni', min: reps, max: reps }]
      }
    };
  };
  return [
    makeRx('air_squat', 'e1_rx_squat', 'E1 Rx Squat', 10),
    makeRx('push_up', 'e1_rx_pushup', 'E1 Rx Push Up', 12)
  ];
}

describe('M.4.3.4-R5.2.2-E1 — INTERVAL Persistence Adapters & Backup V2 Round-Trip', () => {
  const fullGym = createMetconInventoryFromPreset('full_gym');

  it('E-T01 & E-T14: preserva integralmente il mapping legacy per AMRAP, For Time ed EMOM', () => {
    const formats = ['amrap', 'for_time', 'emom'] as const;
    for (const fmt of formats) {
      const gen = generateRandomMetcon({
        mode: 'standalone',
        preferredType: fmt,
        durationMin: 10,
        functionalCount: 2,
        seed: `e1-legacy-${fmt}`,
        inventory: fullGym,
        variants: INITIAL_EXERCISE_VARIANTS
      });
      expect(gen.status).toBe('complete');

      const cfg = toMetconConfig(gen, INITIAL_EXERCISE_VARIANTS);
      const log = toMetconResultLog(gen, INITIAL_EXERCISE_VARIANTS);

      expect(cfg.id).toBe(gen.id);
      expect(cfg.title).toBe(gen.title);
      expect(cfg.type).toBe(fmt);
      expect(cfg.durationSec).toBe(gen.timeCapSec);
      expect(cfg.timeCapSec).toBe(gen.timeCapSec);
      expect(cfg.targetRounds).toBe(gen.targetRounds);
      expect(cfg.emomIntervalSec).toBe(gen.emomIntervalSec);
      expect(cfg.emomMode).toBe(gen.emomMode);
      expect(cfg.intervalSequence).toBeUndefined();
      expect(cfg.generationMetadata).toEqual(gen.generationMetadata);

      expect(log.type).toBe(fmt);
      expect(log.timeCapSec).toBe(gen.timeCapSec);
      expect(log.targetRounds).toBe(gen.targetRounds);
      expect(log.emomIntervalSec).toBe(gen.emomIntervalSec);
      expect(log.emomMode).toBe(gen.emomMode);
      expect(log.roundsCompleted).toBe(0);
      expect(log.partialReps).toBe(0);
      expect(log.elapsedTimeSec).toBe(0);
      expect(log.sensations).toBe('');
      expect(log.intervalSequence).toBeUndefined();
      expect(log.intervalState).toBeUndefined();
      expect(log.completionRecord).toBeUndefined();
    }
  });

  it('E-T02: INTERVAL valutabile senza time cap mappa durationSec prescritta e omette timeCapSec/emom*', () => {
    const variants = buildTimedIntervalVariants();
    const gen = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'interval',
      functionalCount: 2,
      cardioPolicy: 'prohibited',
      seed: 'e1-case-a-no-cap',
      inventory: fullGym,
      variants,
      intervalOptions: {
        rounds: 2,
        repeatMode: 'full_sequence',
        restMode: 'after_sequence',
        restAfterSequenceSec: 15,
        includeFinalRest: true,
        prescriptionUnitMode: 'timed_only'
      }
    });
    expect(gen.status).toBe('complete');
    expect(gen.timeCapSec).toBeNull();
    expect(gen.isPersistableToRoutine).toBe(true);

    const planRes = buildIntervalExecutionPlan(gen.intervalSequence!);
    expect(planRes.ok).toBe(true);
    if (!planRes.ok) return;
    const expectedSec = planRes.value.durationSummary.prescribedDurationSec;
    expect(expectedSec).not.toBeNull();
    expect(expectedSec!).toBeGreaterThan(0);

    const cfg = toMetconConfig(gen, variants);
    expect(cfg.type).toBe('interval');
    expect(cfg.durationSec).toBe(expectedSec);
    expect('timeCapSec' in cfg).toBe(false);
    expect(cfg.timeCapSec).toBeUndefined();
    expect(cfg.targetRounds).toBe(gen.intervalSequence!.rounds);
    expect('emomIntervalSec' in cfg).toBe(false);
    expect('emomMode' in cfg).toBe(false);
    expect(cfg.intervalSequence).toEqual(gen.intervalSequence);

    const log = toMetconResultLog(gen, variants);
    expect(log.type).toBe('interval');
    expect('timeCapSec' in log).toBe(false);
    expect(log.timeCapSec).toBeUndefined();
    expect(log.targetRounds).toBe(gen.intervalSequence!.rounds);
    expect('emomIntervalSec' in log).toBe(false);
    expect('emomMode' in log).toBe(false);
    expect(log.roundsCompleted).toBe(0);
    expect(log.partialReps).toBe(0);
    expect(log.elapsedTimeSec).toBe(0);
    expect(log.sensations).toBe('');
    expect('intervalState' in log).toBe(false);
    expect('completionRecord' in log).toBe(false);
    expect('activeTimerStartedAt' in log).toBe(false);
  });

  it('E-T03: INTERVAL valutabile con time cap mantiene durationSec prescritta e timeCapSec rigorosamente distinti', () => {
    const variants = buildTimedIntervalVariants();
    const gen = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'interval',
      functionalCount: 2,
      cardioPolicy: 'prohibited',
      seed: 'e1-case-a-with-cap',
      inventory: fullGym,
      variants,
      intervalOptions: {
        rounds: 2,
        repeatMode: 'full_sequence',
        restMode: 'none',
        timeCapSec: 600,
        prescriptionUnitMode: 'timed_only'
      }
    });
    expect(gen.status).toBe('complete');
    expect(gen.timeCapSec).toBe(600);
    const planRes = buildIntervalExecutionPlan(gen.intervalSequence!);
    expect(planRes.ok).toBe(true);
    if (!planRes.ok) return;
    const expectedSec = planRes.value.durationSummary.prescribedDurationSec!;
    expect(expectedSec).toBe(150);
    expect(expectedSec).not.toBe(600);

    const cfg = toMetconConfig(gen, variants);
    expect(cfg.durationSec).toBe(150);
    expect(cfg.timeCapSec).toBe(600);

    const log = toMetconResultLog(gen, variants);
    expect(log.timeCapSec).toBe(600);
    expect(log.intervalState).toBeUndefined();
    expect(log.completionRecord).toBeUndefined();
  });

  it('E-T04: Caso C (time cap esplicito, durata prescritta non valutabile) viene rifiutato da toMetconConfig e accettato da toMetconResultLog', () => {
    const variants = buildPrescriptionOnlyVariants();
    const gen = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'interval',
      functionalCount: 2,
      cardioPolicy: 'prohibited',
      seed: 'e1-case-c',
      inventory: fullGym,
      variants,
      intervalOptions: {
        rounds: 2,
        prescriptionUnitMode: 'prescription_only',
        timeCapSec: 600
      }
    });
    expect(gen.status).toBe('complete');
    expect(gen.durationMin).toBeNull();
    expect(gen.timeCapSec).toBe(600);
    // MCP-3-C: timeCapSec non costituisce durata prescritta -> non persistibile in routine
    expect(gen.isPersistableToRoutine).toBe(false);
    expect(gen.persistenceBlockReason).toMatch(
      /time cap esplicito.*600s.*durata prescritta deterministica/i
    );
    expect(gen.intervalDurationSummary?.durationEvaluability).toBe('not_evaluable');

    expect(() => toMetconConfig(gen, variants)).toThrowError(
      /time cap esplicito.*600s.*durata prescritta deterministica/i
    );

    // L'adapter non è stato reso più permissivo: anche forzando il flag a true, toMetconConfig() rifiuta comunque
    expect(() => toMetconConfig({ ...gen, isPersistableToRoutine: true }, variants)).toThrowError(
      /time cap esplicito.*600s.*durata prescritta deterministica/i
    );

    const log = toMetconResultLog(gen, variants);
    expect(log.type).toBe('interval');
    expect(log.timeCapSec).toBe(600);
    expect(log.intervalSequence).toEqual(gen.intervalSequence);
    expect(log.intervalState).toBeUndefined();
    expect(log.completionRecord).toBeUndefined();
    expect(log.activeTimerStartedAt).toBeUndefined();
  });

  it('E-T05: Caso B (nessuna durata prescritta, nessun time cap) viene rifiutato da toMetconConfig e accettato da toMetconResultLog', () => {
    const variants = buildPrescriptionOnlyVariants();
    const gen = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'interval',
      functionalCount: 2,
      cardioPolicy: 'prohibited',
      seed: 'e1-case-b',
      inventory: fullGym,
      variants,
      intervalOptions: {
        rounds: 2,
        prescriptionUnitMode: 'prescription_only'
      }
    });
    expect(gen.status).toBe('complete');
    expect(gen.durationMin).toBeNull();
    expect(gen.timeCapSec).toBeNull();
    expect(gen.isPersistableToRoutine).toBe(false);
    expect(gen.persistenceBlockReason).toBeTruthy();

    expect(() => toMetconConfig(gen, variants)).toThrowError(
      /non convertibile in configurazione persistibile/i
    );

    const log = toMetconResultLog(gen, variants);
    expect(log.type).toBe('interval');
    expect('timeCapSec' in log).toBe(false);
    expect(log.intervalSequence).toEqual(gen.intervalSequence);
    expect(log.intervalState).toBeUndefined();
    expect(log.completionRecord).toBeUndefined();
  });

  it('E-T06: entrambi gli adapter rifiutano generazioni incomplete (legacy e INTERVAL)', () => {
    const incompleteInterval: AnyGeneratedMetcon = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'interval',
      seed: 'e1-incomplete-iv',
      variants: INITIAL_EXERCISE_VARIANTS,
      intervalOptions: { rounds: 2 }
    });
    expect(incompleteInterval.status).toBe('inventory_unspecified');
    expect(() => toMetconConfig(incompleteInterval)).toThrowError(/incompleto/i);
    expect(() => toMetconResultLog(incompleteInterval)).toThrowError(/incompleto/i);

    const incompleteLegacy: AnyGeneratedMetcon = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'amrap',
      seed: 'e1-incomplete-amrap',
      variants: INITIAL_EXERCISE_VARIANTS
    });
    expect(incompleteLegacy.status).toBe('inventory_unspecified');
    expect(() => toMetconConfig(incompleteLegacy)).toThrowError(/incompleto/i);
    expect(() => toMetconResultLog(incompleteLegacy)).toThrowError(/incompleto/i);
  });

  it('E-T07: entrambi gli adapter rifiutano INTERVAL con intervalSequence assente o non valida', () => {
    const variants = buildTimedIntervalVariants();
    const base = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'interval',
      functionalCount: 2,
      cardioPolicy: 'prohibited',
      seed: 'e1-invalid-seq',
      inventory: fullGym,
      variants,
      intervalOptions: { rounds: 2, prescriptionUnitMode: 'timed_only' }
    });
    expect(base.status).toBe('complete');

    const missingSeq: IntervalGeneratedMetcon = {
      ...base,
      intervalSequence: undefined
    };
    expect(() => toMetconConfig(missingSeq, variants)).toThrowError(/intervalSequence/i);
    expect(() => toMetconResultLog(missingSeq, variants)).toThrowError(/intervalSequence/i);

    const invalidSeq: MetconIntervalSequenceSpec = {
      ...base.intervalSequence!,
      rounds: 0
    };
    const withInvalidSeq: IntervalGeneratedMetcon = {
      ...base,
      intervalSequence: invalidSeq
    };
    expect(() => toMetconConfig(withInvalidSeq, variants)).toThrowError(/sequenza non valida/i);
    expect(() => toMetconResultLog(withInvalidSeq, variants)).toThrowError(/sequenza non valida/i);
  });

  it('E-T08 & E-T09: clonazione profonda della sequenza, movimenti e generationMetadata indipendenti', () => {
    const variants = buildTimedIntervalVariants();
    const gen = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'interval',
      functionalCount: 2,
      cardioPolicy: 'prohibited',
      seed: 'e1-clone-meta',
      inventory: fullGym,
      variants,
      intervalOptions: { rounds: 2, prescriptionUnitMode: 'timed_only' }
    });
    expect(gen.status).toBe('complete');
    expect(gen.generationMetadata).toBeDefined();

    const cfg = toMetconConfig(gen, variants);
    const log = toMetconResultLog(gen, variants);

    expect(cfg.intervalSequence).toEqual(gen.intervalSequence);
    expect(log.intervalSequence).toEqual(gen.intervalSequence);
    expect(cfg.intervalSequence).not.toBe(gen.intervalSequence);
    expect(cfg.intervalSequence!.stations).not.toBe(gen.intervalSequence!.stations);
    expect(cfg.intervalSequence!.stations[0]).not.toBe(gen.intervalSequence!.stations[0]);
    expect(cfg.intervalSequence!.stations[0].movements).not.toBe(
      gen.intervalSequence!.stations[0].movements
    );
    expect(cfg.intervalSequence!.stations[0].movements[0]).not.toBe(
      gen.intervalSequence!.stations[0].movements[0]
    );
    expect(cfg.movements[0]).not.toBe(cfg.intervalSequence!.stations[0].movements[0]);
    expect(cfg.generationMetadata).toEqual(gen.generationMetadata);
    expect(cfg.generationMetadata).not.toBe(gen.generationMetadata);
    expect(log.generationMetadata).toEqual(gen.generationMetadata);
    expect(log.generationMetadata).not.toBe(gen.generationMetadata);

    const originalStationName = gen.intervalSequence!.stations[0].movements[0].name;
    cfg.movements[0].name = 'MUTATED_MOV';
    cfg.intervalSequence!.stations[0].movements[0].name = 'MUTATED_STATION';
    if (cfg.generationMetadata) {
      cfg.generationMetadata.seed = 'MUTATED_SEED';
    }
    expect(gen.intervalSequence!.stations[0].movements[0].name).toBe(originalStationName);
    expect(log.intervalSequence!.stations[0].movements[0].name).toBe(originalStationName);
    expect(log.generationMetadata?.seed).toBe(gen.generationMetadata?.seed);
  });

  it('E-T10: preserva snapshot S1-R (formulaVersion=1) su movements e stazioni', () => {
    const variants = buildTimedIntervalVariants();
    const gen = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'interval',
      functionalCount: 2,
      cardioPolicy: 'prohibited',
      seed: 'e1-s1r',
      inventory: fullGym,
      variants,
      intervalOptions: { rounds: 2, prescriptionUnitMode: 'timed_only' }
    });
    expect(gen.status).toBe('complete');

    const cfg = toMetconConfig(gen, variants);
    const log = toMetconResultLog(gen, variants);

    for (const m of [...cfg.movements, ...cfg.intervalSequence!.stations.flatMap(s => s.movements)]) {
      const cls = classifyMetconMovementSemanticSnapshot(m.semanticSnapshot);
      expect(cls.category).toBe('S1-R');
      expect(m.semanticSnapshot?.formulaVersion).toBe(1);
    }
    for (const m of [...log.movements, ...log.intervalSequence!.stations.flatMap(s => s.movements)]) {
      const cls = classifyMetconMovementSemanticSnapshot(m.semanticSnapshot);
      expect(cls.category).toBe('S1-R');
      expect(m.semanticSnapshot?.formulaVersion).toBe(1);
    }
  });

  it('E-T11: costruisce snapshot mancanti tramite il builder canonico ID-only (S1-R se ID noto, S1-U se ID sconosciuto)', () => {
    const variants = buildTimedIntervalVariants();
    const base = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'interval',
      functionalCount: 2,
      cardioPolicy: 'prohibited',
      seed: 'e1-missing-snap',
      inventory: fullGym,
      variants,
      intervalOptions: { rounds: 2, prescriptionUnitMode: 'timed_only' }
    });
    expect(base.status).toBe('complete');

    const strippedStations = base.intervalSequence!.stations.map((st, idx) => ({
      ...st,
      movements: st.movements.map(m => ({
        ...m,
        // Secondo movimento usa nome esistente ma variantId sconosciuto -> deve restare S1-U (no fallback nome)
        ...(idx === 1 ? { variantId: 'unknown_variant_id_xyz' } : {}),
        semanticSnapshot: undefined
      }))
    }));
    const genWithoutSnapshots: IntervalGeneratedMetcon = {
      ...base,
      intervalSequence: {
        ...base.intervalSequence!,
        stations: strippedStations
      },
      allMovements: strippedStations.flatMap(st => st.movements.map(m => ({ ...m })))
    };

    const cfg = toMetconConfig(genWithoutSnapshots, variants);
    expect(classifyMetconMovementSemanticSnapshot(cfg.movements[0].semanticSnapshot).category).toBe(
      'S1-R'
    );
    expect(classifyMetconMovementSemanticSnapshot(cfg.movements[1].semanticSnapshot).category).toBe(
      'S1-U'
    );
    expect(cfg.intervalSequence!.stations[0].movements[0].semanticSnapshot).toEqual(
      cfg.movements[0].semanticSnapshot
    );
    expect(cfg.intervalSequence!.stations[1].movements[0].semanticSnapshot).toEqual(
      cfg.movements[1].semanticSnapshot
    );
  });

  it('E-T12: non promuove né riscrive snapshot S1-U o S3 già presenti', () => {
    const variants = buildTimedIntervalVariants();
    const base = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'interval',
      functionalCount: 2,
      cardioPolicy: 'prohibited',
      seed: 'e1-s1u-s3',
      inventory: fullGym,
      variants,
      intervalOptions: { rounds: 2, prescriptionUnitMode: 'timed_only' }
    });
    expect(base.status).toBe('complete');

    const s1uSnap = buildUnresolvedMetconMovementSnapshot({
      originalVariantId: 'e1_timed_squat',
      originalName: 'E1 Timed Squat'
    });
    const s3Snap = {
      formulaVersion: 99,
      corrupted: true
    } as unknown as MetconMovementSemanticSnapshot;

    const stations = base.intervalSequence!.stations.map((st, idx) => ({
      ...st,
      movements: st.movements.map(m => ({
        ...m,
        semanticSnapshot: idx === 0 ? s1uSnap : s3Snap
      }))
    }));
    const genWithS1uAndS3: IntervalGeneratedMetcon = {
      ...base,
      intervalSequence: {
        ...base.intervalSequence!,
        stations
      },
      allMovements: stations.flatMap(st => st.movements.map(m => ({ ...m })))
    };

    const cfg = toMetconConfig(genWithS1uAndS3, variants);
    const log = toMetconResultLog(genWithS1uAndS3, variants);

    expect(classifyMetconMovementSemanticSnapshot(cfg.movements[0].semanticSnapshot).category).toBe(
      'S1-U'
    );
    expect(cfg.movements[0].semanticSnapshot).toEqual(s1uSnap);
    expect(classifyMetconMovementSemanticSnapshot(cfg.movements[1].semanticSnapshot).category).toBe(
      'S3'
    );
    expect(cfg.movements[1].semanticSnapshot).toEqual(s3Snap);
    expect(cfg.movements[1].semanticSnapshot).not.toBe(s3Snap);

    expect(classifyMetconMovementSemanticSnapshot(log.movements[0].semanticSnapshot).category).toBe(
      'S1-U'
    );
    expect(classifyMetconMovementSemanticSnapshot(log.movements[1].semanticSnapshot).category).toBe(
      'S3'
    );
    expect(log.intervalSequence!.stations[1].movements[0].semanticSnapshot).toEqual(s3Snap);
  });

  it('E-T13: Backup V2 round-trip completo di MetconConfig e MetconResultLog appena convertiti (non avviati)', () => {
    const variants = buildTimedIntervalVariants();
    const gen = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'interval',
      functionalCount: 2,
      cardioPolicy: 'prohibited',
      seed: 'e1-backup-v2-roundtrip',
      inventory: fullGym,
      variants,
      intervalOptions: {
        rounds: 2,
        repeatMode: 'full_sequence',
        restMode: 'after_sequence',
        restAfterSequenceSec: 20,
        timeCapSec: 600,
        prescriptionUnitMode: 'timed_only'
      }
    });
    expect(gen.status).toBe('complete');

    const cfg = toMetconConfig(gen, variants);
    const log = toMetconResultLog(gen, variants);
    expect(log.intervalState).toBeUndefined();
    expect(log.completionRecord).toBeUndefined();

    const routine: WorkoutRoutine = {
      ...DEFAULT_WEEKLY_ROUTINES[0],
      metcon: cfg
    };
    const session: WorkoutSessionLog = {
      id: 'sess_e1_unstarted_interval',
      routineId: routine.id,
      routineTitle: routine.title,
      dayKey: 'lun',
      date: '2026-12-28T09:00:00.000Z',
      startTime: 1_800_000_000_000,
      durationSec: 0,
      completed: false,
      exerciseLogs: [],
      totalActualRestSec: 0,
      averageRestSec: 0,
      restPeriods: [],
      metconLog: log
    };

    const exported = createBackupExport({
      routines: [routine, ...DEFAULT_WEEKLY_ROUTINES.slice(1)],
      variants: [...INITIAL_EXERCISE_VARIANTS, ...variants],
      variantWeights: {},
      sessionLogs: [session],
      activeSession: null,
      userProfile: defaultFallbacks.userProfile,
      preferences: {
        uiTheme: 'dark',
        playedVolleyballFriday: false,
        prsResetAt: null,
        metconInventory: fullGym
      },
      progressions: { activeProgression: null }
    });

    expect(BACKUP_SCHEMA_VERSION).toBe(2);
    expect(exported.ok).toBe(true);
    if (!exported.ok) return;
    expect(exported.backup.schemaVersion).toBe(2);

    const parsed = validateAndParseBackup(exported.json, defaultFallbacks);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const parsedCfg = parsed.payload.backup.data.routines[0].metcon!;
    const parsedLog = parsed.payload.backup.data.sessionLogs[0].metconLog!;
    expect(parsedCfg.type).toBe('interval');
    expect(parsedCfg.durationSec).toBe(cfg.durationSec);
    expect(parsedCfg.timeCapSec).toBe(600);
    expect(parsedCfg.intervalSequence).toEqual(cfg.intervalSequence);
    expect(parsedCfg.generationMetadata).toEqual(cfg.generationMetadata);
    expect(parsedCfg.movements[0].semanticSnapshot).toEqual(cfg.movements[0].semanticSnapshot);

    expect(parsedLog.type).toBe('interval');
    expect(parsedLog.timeCapSec).toBe(600);
    expect(parsedLog.intervalSequence).toEqual(log.intervalSequence);
    expect(parsedLog.generationMetadata).toEqual(log.generationMetadata);
    expect(parsedLog.intervalState).toBeUndefined();
    expect(parsedLog.completionRecord).toBeUndefined();

    const mem = createMemStorage();
    const restored = executeBackupRestore(parsed.payload, mem);
    expect(restored.ok).toBe(true);

    const restoredRoutines = JSON.parse(mem.getItem(STORAGE_KEYS.ROUTINES)!) as WorkoutRoutine[];
    const restoredLogs = JSON.parse(mem.getItem(STORAGE_KEYS.SESSION_LOGS)!) as WorkoutSessionLog[];
    expect(restoredRoutines[0].metcon?.durationSec).toBe(cfg.durationSec);
    expect(restoredRoutines[0].metcon?.timeCapSec).toBe(600);
    expect(restoredRoutines[0].metcon?.intervalSequence).toEqual(cfg.intervalSequence);
    expect(restoredLogs[0].metconLog?.intervalState).toBeUndefined();
    expect(restoredLogs[0].metconLog?.completionRecord).toBeUndefined();
    expect(restoredLogs[0].metconLog?.generationMetadata).toEqual(log.generationMetadata);
  });

  it('MCP-3-C: verifica implicazione isPersistableToRoutine === true => toMetconConfig() valida su casi A, B, C, parziali e valori temporali invalidi', () => {
    const timedVariants = buildTimedIntervalVariants();
    const rxVariants = buildPrescriptionOnlyVariants();
    const mixedVariants = [timedVariants[0], rxVariants[0]];

    // Caso A (deterministico senza cap) e Caso A con cap
    const caseANoCap = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'interval',
      functionalCount: 2,
      cardioPolicy: 'prohibited',
      seed: 'mcp3c-case-a-nocap',
      inventory: fullGym,
      variants: timedVariants,
      intervalOptions: { rounds: 2, prescriptionUnitMode: 'timed_only' }
    });
    const caseAWithCap = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'interval',
      functionalCount: 2,
      cardioPolicy: 'prohibited',
      seed: 'mcp3c-case-a-withcap',
      inventory: fullGym,
      variants: timedVariants,
      intervalOptions: { rounds: 2, prescriptionUnitMode: 'timed_only', timeCapSec: 600 }
    });

    // Caso B (non deterministico senza cap) e Caso C (non deterministico con solo timeCapSec)
    const caseB = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'interval',
      functionalCount: 2,
      cardioPolicy: 'prohibited',
      seed: 'mcp3c-case-b',
      inventory: fullGym,
      variants: rxVariants,
      intervalOptions: { rounds: 2, prescriptionUnitMode: 'prescription_only' }
    });
    const caseC = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'interval',
      functionalCount: 2,
      cardioPolicy: 'prohibited',
      seed: 'mcp3c-case-c',
      inventory: fullGym,
      variants: rxVariants,
      intervalOptions: { rounds: 2, prescriptionUnitMode: 'prescription_only', timeCapSec: 600 }
    });

    // Caso parzialmente valutabile (mixed timed + prescription) con e senza timeCapSec
    const partialNoCap = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'interval',
      functionalCount: 2,
      cardioPolicy: 'prohibited',
      seed: 'mcp3c-partial-nocap',
      inventory: fullGym,
      variants: mixedVariants,
      intervalOptions: { rounds: 2 }
    });
    const partialWithCap = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'interval',
      functionalCount: 2,
      cardioPolicy: 'prohibited',
      seed: 'mcp3c-partial-withcap',
      inventory: fullGym,
      variants: mixedVariants,
      intervalOptions: { rounds: 2, timeCapSec: 600 }
    });

    const cases: Array<{ gen: IntervalGeneratedMetcon; variants: ExerciseVariant[]; expectedPersistable: boolean }> = [
      { gen: caseANoCap, variants: timedVariants, expectedPersistable: true },
      { gen: caseAWithCap, variants: timedVariants, expectedPersistable: true },
      { gen: caseB, variants: rxVariants, expectedPersistable: false },
      { gen: caseC, variants: rxVariants, expectedPersistable: false },
      { gen: partialNoCap, variants: mixedVariants, expectedPersistable: false },
      { gen: partialWithCap, variants: mixedVariants, expectedPersistable: false }
    ];

    for (const { gen, variants, expectedPersistable } of cases) {
      expect(gen.status).toBe('complete');
      expect(gen.isPersistableToRoutine).toBe(expectedPersistable);

      if (gen.isPersistableToRoutine === true) {
        const planRes = buildIntervalExecutionPlan(gen.intervalSequence!);
        expect(planRes.ok).toBe(true);
        if (!planRes.ok) continue;
        expect(planRes.value.durationSummary.durationEvaluability).toBe('evaluable');
        expect(planRes.value.durationSummary.prescribedDurationSec).toBeGreaterThan(0);

        const cfg = toMetconConfig(gen, variants);
        expect(cfg.durationSec).toBe(planRes.value.durationSummary.prescribedDurationSec);
        if (gen.timeCapSec !== null) {
          expect(cfg.timeCapSec).toBe(gen.timeCapSec);
          expect(cfg.durationSec).not.toBe(gen.timeCapSec);
        } else {
          expect(cfg.timeCapSec).toBeUndefined();
        }
      } else {
        expect(gen.durationMin).toBeNull();
        expect(gen.intervalDurationSummary?.prescribedDurationSec).toBeNull();
        expect(gen.persistenceBlockReason).toBeTruthy();
        expect(() => toMetconConfig(gen, variants)).toThrow();
        // Anche forzando manualmente il flag, l'adapter rifiuta comunque (nessuna promozione di timeCapSec)
        expect(() => toMetconConfig({ ...gen, isPersistableToRoutine: true }, variants)).toThrow();
      }
    }

    // Valori temporali invalidi o mancanti: 0, NaN, negativi su timeCapSec e sequenze invalide
    for (const invalidCap of [0, -10, Number.NaN, Number.POSITIVE_INFINITY]) {
      const rejected = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'interval',
        functionalCount: 2,
        cardioPolicy: 'prohibited',
        seed: `mcp3c-bad-cap-${String(invalidCap)}`,
        inventory: fullGym,
        variants: rxVariants,
        intervalOptions: { rounds: 2, prescriptionUnitMode: 'prescription_only', timeCapSec: invalidCap }
      });
      expect(rejected.status).toBe('invalid_options');
      expect(rejected.isPersistableToRoutine).toBe(false);
      expect(rejected.persistenceBlockReason).toBeTruthy();
      expect(() => toMetconConfig(rejected, rxVariants)).toThrow();
    }

    // Tampering su durationSummary/sequenza mancante o non valida: toMetconConfig() resta rigoroso
    expect(() => toMetconConfig({ ...caseANoCap, intervalSequence: undefined }, timedVariants)).toThrow();
    expect(() =>
      toMetconConfig(
        { ...caseANoCap, intervalSequence: { ...caseANoCap.intervalSequence!, rounds: 0 } },
        timedVariants
      )
    ).toThrow();
    // Legacy formats preservano compatibilità (FOR TIME proietta durationSec === timeCapSec)
    for (const legacyFormat of ['amrap', 'for_time', 'emom'] as const) {
      const legacy = generateRandomMetcon({
        mode: 'standalone',
        preferredType: legacyFormat,
        durationMin: 12,
        seed: `mcp3c-legacy-${legacyFormat}`,
        inventory: fullGym,
        variants: INITIAL_EXERCISE_VARIANTS
      });
      expect(legacy.status).toBe('complete');
      const cfg = toMetconConfig(legacy, INITIAL_EXERCISE_VARIANTS);
      expect(cfg.type).toBe(legacyFormat);
      expect(cfg.durationSec).toBe(720);
      expect(cfg.timeCapSec).toBe(720);
    }
  });
});

describe('METCON-CATALOG-1B — §5.4 Backup V2 roundtrip con varianti INTERVAL e snapshot S1-R Strategy S-A', () => {
  it('esporta e re-importa in BACKUP_SCHEMA_VERSION = 2 varianti con interval + routine/sessione INTERVAL con snapshot S1-R proiettati e record legacy invariati', () => {
    expect(BACKUP_SCHEMA_VERSION).toBe(2);

    const fullGym = createMetconInventoryFromPreset('full_gym');
    const vogatore = getVariant('vogatore_metcon');
    const farmerWalk = getVariant('farmer_walk');
    const airSquat = getVariant('air_squat');

    // Costruzione configurazione e log INTERVAL deterministico sulle nuove varianti Gruppo A
    const gen = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'interval',
      functionalCount: 1,
      cardioPolicy: 'required',
      seed: 'cat1b-backup-v2-roundtrip',
      inventory: fullGym,
      variants: [vogatore, farmerWalk, airSquat],
      intervalOptions: {
        rounds: 3,
        repeatMode: 'full_sequence',
        restMode: 'after_sequence',
        restAfterSequenceSec: 15,
        prescriptionUnitMode: 'timed_only'
      }
    });
    expect(gen.status).toBe('complete');
    if (gen.status !== 'complete' || !isIntervalGeneratedMetcon(gen)) return;

    const cfg = toMetconConfig(gen, [vogatore, farmerWalk, airSquat]);
    expect(cfg.type).toBe('interval');
    for (const mov of cfg.movements) {
      expect(mov.semanticSnapshot?.variantResolved).toBe(true);
      if (mov.semanticSnapshot?.variantResolved && mov.semanticSnapshot.allowedFormats) {
        expect(mov.semanticSnapshot.allowedFormats).not.toContain('interval');
      }
    }

    const resultLog = toMetconResultLog(gen, [vogatore, farmerWalk, airSquat]);
    resultLog.roundsCompleted = 3;
    resultLog.elapsedTimeSec = cfg.durationSec;
    resultLog.executionStatus = 'completed';

    const intervalRoutine: WorkoutRoutine = {
      ...DEFAULT_WEEKLY_ROUTINES[0],
      id: 'routine_cat1b_interval',
      title: 'Routine CAT-1B Interval',
      metcon: cfg
    };

    const sessionWithIntervalAndLegacy: WorkoutSessionLog[] = [
      {
        id: 'session_cat1b_interval',
        routineId: intervalRoutine.id,
        routineTitle: intervalRoutine.title,
        dayKey: 'lun',
        date: '2026-12-31T10:00:00.000Z',
        startTime: 1_800_000_000_000,
        endTime: 1_800_001_000_000,
        durationSec: 1000,
        completed: true,
        exerciseLogs: [],
        totalActualRestSec: 0,
        averageRestSec: 0,
        restPeriods: [],
        metconLog: resultLog
      },
      {
        id: 'session_cat1b_legacy_s2',
        routineId: DEFAULT_WEEKLY_ROUTINES[0].id,
        routineTitle: DEFAULT_WEEKLY_ROUTINES[0].title,
        dayKey: 'mar',
        date: '2026-11-15T10:00:00.000Z',
        startTime: 1_795_000_000_000,
        endTime: 1_795_000_900_000,
        durationSec: 900,
        completed: true,
        exerciseLogs: [],
        totalActualRestSec: 0,
        averageRestSec: 0,
        restPeriods: [],
        metconLog: {
          title: 'Legacy AMRAP S2',
          type: 'amrap',
          roundsCompleted: 4,
          partialReps: 0,
          elapsedTimeSec: 600,
          sensations: '',
          executionStatus: 'completed',
          movements: [
            {
              variantId: 'vogatore_metcon',
              name: 'Vogatore Storico',
              repsOrDist: '250 m'
            }
          ]
        }
      }
    ];

    const exported = createBackupExport({
      routines: [intervalRoutine, ...DEFAULT_WEEKLY_ROUTINES.slice(1)],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      sessionLogs: sessionWithIntervalAndLegacy,
      activeSession: null,
      userProfile: defaultFallbacks.userProfile,
      preferences: {
        uiTheme: 'dark',
        playedVolleyballFriday: false,
        prsResetAt: null,
        metconInventory: fullGym
      },
      progressions: { activeProgression: null }
    });
    expect(exported.ok).toBe(true);
    if (!exported.ok) return;

    const parsed = validateAndParseBackup(exported.json, defaultFallbacks);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    // Varianti esportate/re-importate mantengono allowedFormats con 'interval' e tutti gli altri metadati intatti
    const restoredVogatore = parsed.payload.backup.data.variants.find(v => v.id === 'vogatore_metcon')!;
    expect(restoredVogatore.metconMetadata?.allowedFormats).toEqual([
      'amrap',
      'for_time',
      'rounds_cap',
      'emom',
      'interval'
    ]);
    expect(restoredVogatore.metconMetadata?.laterality).toBe('bilateral');
    expect(restoredVogatore.metconMetadata?.equipmentRequirements).toEqual([['vogatore']]);

    const restoredFarmer = parsed.payload.backup.data.variants.find(v => v.id === 'farmer_walk')!;
    expect(restoredFarmer.metconMetadata?.allowedFormats).toContain('interval');
    expect(restoredFarmer.metconMetadata?.environmentRequirements).toEqual(['linear_space']);

    // Snapshot S1-R della routine e della sessione restano S1-R validi con allowedFormats proiettati
    const restoredMovs = parsed.payload.backup.data.routines[0].metcon?.movements ?? [];
    expect(restoredMovs.length).toBeGreaterThan(0);
    for (const mov of restoredMovs) {
      const cls = classifyMetconMovementSemanticSnapshot(mov.semanticSnapshot);
      expect(cls.category).toBe('S1-R');
    }

    // Record legacy S2 non viene alterato
    const restoredLegacySession = parsed.payload.backup.data.sessionLogs.find(
      s => s.id === 'session_cat1b_legacy_s2'
    )!;
    expect(restoredLegacySession.metconLog?.movements[0].semanticSnapshot).toBeUndefined();
    expect(
      classifyMetconMovementSemanticSnapshot(restoredLegacySession.metconLog?.movements[0].semanticSnapshot)
        .category
    ).toBe('S2');

    // Esecuzione restore su storage in memoria
    const memStorage = createMemStorage();
    const restoreRes = executeBackupRestore(parsed.payload, memStorage);
    expect(restoreRes.ok).toBe(true);
    expect(memStorage.getItem(STORAGE_KEYS.VARIANTS)).toBeTruthy();
  });
});

