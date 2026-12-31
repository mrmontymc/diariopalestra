// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../context/ThemeContext';
import { ToastProvider } from '../context/ToastContext';
import { TabUiStateProvider } from '../context/TabUiStateContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { HeartRateProvider } from '../context/HeartRateContext';
import { MetconWorkspaceModal } from '../components/MetconWorkspaceModal';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { DEFAULT_WEEKLY_ROUTINES } from '../data/defaultProgram';
import {
  NAVY_SEAL_WORKOUTS,
  toNavySealMetconConfig,
  toNavySealMetconResultLog
} from '../data/navySealWorkouts';
import {
  GeneratedMetcon,
  METCON_GENERATOR_ENGINE_ID,
  METCON_GENERATOR_RULES_VERSION,
  generateRandomMetcon,
  toMetconConfig,
  toMetconResultLog
} from '../utils/metconGenerator';
import { adaptMetconCandidates } from '../utils/metconCandidateAdapter';
import {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  BackupDefaultsFallback,
  IronTrackBackupData,
  createBackupExport,
  validateAndParseBackup
} from '../utils/backupService';
import type {
  MetconConfig,
  MetconGenerationMetadata,
  MetconResultLog,
  WorkoutSessionLog
} from '../types/workout';
import { createMetconInventoryFromPreset } from '../utils/metconInventory';
import { writePersistedMetconInventory } from '../utils/metconInventoryStorage';

const fullGymInventory = createMetconInventoryFromPreset('full_gym');

function renderWithProviders(ui: React.ReactElement) {
  return render(
    <ThemeProvider>
      <ToastProvider>
        <TabUiStateProvider>
          <WorkoutProvider>
            <HeartRateProvider>{ui}</HeartRateProvider>
          </WorkoutProvider>
        </TabUiStateProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}

const defaultFallbacks: BackupDefaultsFallback = {
  userProfile: {
    gender: 'uomo',
    weightKg: 78,
    heightCm: 178,
    age: 30
  },
  uiTheme: 'dark',
  playedVolleyballFriday: false,
  prsResetAt: null
};

function buildValidBackupData(overrides: Partial<IronTrackBackupData> = {}): IronTrackBackupData {
  return {
    routines: DEFAULT_WEEKLY_ROUTINES,
    variants: INITIAL_EXERCISE_VARIANTS,
    variantWeights: {},
    sessionLogs: [],
    activeSession: null,
    userProfile: {
      gender: 'uomo',
      weightKg: 78,
      heightCm: 178,
      age: 30
    },
    preferences: {
      uiTheme: 'dark',
      playedVolleyballFriday: false,
      prsResetAt: null
    },
    progressions: {
      activeProgression: null
    },
    ...overrides
  };
}

describe('FASE M.1.1b.2 — rulesVersion e propagazione metadati generazione METCON', () => {
  beforeEach(() => {
    localStorage.clear();
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn()
      }))
    });
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  describe('A. Generazione e Metadati in GeneratedMetcon', () => {
    it('popola generationMetadata su generazione valida con seed esplicito e seedOrigin="explicit"', () => {
      const gen = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory,
        seed: 'm11b2-explicit-seed',
        durationMin: 12,
        preferredType: 'amrap'
      });

      const expectedFingerprint = adaptMetconCandidates(INITIAL_EXERCISE_VARIANTS).catalogFingerprint;

      expect(gen.status).toBe('complete');
      expect(gen.generationMetadata).toEqual({
        engine: METCON_GENERATOR_ENGINE_ID,
        rulesVersion: METCON_GENERATOR_RULES_VERSION,
        seed: 'm11b2-explicit-seed',
        seedOrigin: 'explicit',
        catalogFingerprint: expectedFingerprint
      });
    });

    it('imposta seedOrigin="auto" quando il seed non è fornito', () => {
      const gen = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory,
        durationMin: 10,
        preferredType: 'for_time'
      });

      expect(gen.status).toBe('complete');
      expect(gen.generationMetadata).toBeDefined();
      expect(gen.generationMetadata?.engine).toBe(METCON_GENERATOR_ENGINE_ID);
      expect(gen.generationMetadata?.rulesVersion).toBe(METCON_GENERATOR_RULES_VERSION);
      expect(gen.generationMetadata?.seed).toBe(gen.seed);
      expect(gen.generationMetadata?.seedOrigin).toBe('auto');
      expect(gen.generationMetadata?.catalogFingerprint).toMatch(/^fnv1a_[0-9a-f]{8}$/);
    });

    it('non inventa generationMetadata su generazioni incomplete (invalid_options, missing_cardio, insufficient_candidates)', () => {
      const invalidOpts = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory,
        durationMin: 0
      });
      expect(invalidOpts.status).toBe('invalid_options');
      expect(invalidOpts.generationMetadata).toBeUndefined();

      const functionalOnly = INITIAL_EXERCISE_VARIANTS.filter(v => v.category !== 'cardio');
      const missingCardio = generateRandomMetcon({
        variants: functionalOnly,
        inventory: fullGymInventory,
        cardioPolicy: 'required',
        seed: 'no-cardio'
      });
      expect(missingCardio.status).toBe('missing_cardio');
      expect(missingCardio.generationMetadata).toBeUndefined();

      const cardioOnly = INITIAL_EXERCISE_VARIANTS.filter(v => v.category === 'cardio');
      const insufficient = generateRandomMetcon({
        variants: cardioOnly,
        inventory: fullGymInventory,
        seed: 'no-func'
      });
      expect(insufficient.status).toBe('insufficient_candidates');
      expect(insufficient.generationMetadata).toBeUndefined();
    });

    it('aggiorna METCON_GENERATOR_RULES_VERSION secondo SemVer e lo propaga coerentemente su tutti i formati e conversioni senza duplicazioni', () => {
      expect(METCON_GENERATOR_RULES_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
      expect(METCON_GENERATOR_RULES_VERSION).not.toBe('1.0.0');

      for (const fmt of ['amrap', 'for_time', 'emom', 'random'] as const) {
        const gen = generateRandomMetcon({
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: fullGymInventory,
          preferredType: fmt,
          durationMin: 11,
          seed: `m32811-rules-ver-${fmt}`
        });

        expect(gen.status).toBe('complete');
        expect(gen.generationMetadata?.engine).toBe(METCON_GENERATOR_ENGINE_ID);
        expect(gen.generationMetadata?.rulesVersion).toBe(METCON_GENERATOR_RULES_VERSION);

        const cfg = toMetconConfig(gen);
        const log = toMetconResultLog(gen);
        expect(cfg.generationMetadata?.rulesVersion).toBe(METCON_GENERATOR_RULES_VERSION);
        expect(log.generationMetadata?.rulesVersion).toBe(METCON_GENERATOR_RULES_VERSION);
      }
    });
  });

  describe('B. Conversioni toMetconConfig e toMetconResultLog', () => {
    it('propaga generationMetadata clonato senza mutare la sorgente GeneratedMetcon', () => {
      const gen = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory,
        seed: 'conv-seed-1',
        durationMin: 11,
        preferredType: 'emom'
      });

      const cfg = toMetconConfig(gen);
      const log = toMetconResultLog(gen);

      expect(cfg.generationMetadata).toEqual(gen.generationMetadata);
      expect(log.generationMetadata).toEqual(gen.generationMetadata);
      expect(cfg.generationMetadata).not.toBe(gen.generationMetadata);
      expect(log.generationMetadata).not.toBe(gen.generationMetadata);

      cfg.generationMetadata!.seed = 'mutated-cfg-seed';
      log.generationMetadata!.rulesVersion = '9.9.9';
      expect(gen.generationMetadata?.seed).toBe('conv-seed-1');
      expect(gen.generationMetadata?.rulesVersion).toBe(METCON_GENERATOR_RULES_VERSION);
    });

    it('preserva retrocompatibilità per fixture GeneratedMetcon complete prive di generationMetadata e lancia su incomplete', () => {
      const legacyGen: GeneratedMetcon = {
        id: 'legacy_gen_1',
        title: "AMRAP 10'",
        type: 'amrap',
        durationMin: 10,
        timeCapSec: 600,
        functionalMovements: [],
        allMovements: [
          { variantId: 'air_bike', name: 'Air bike', repsOrDist: '12 calorie', caloriesKcal: 12 }
        ],
        instructions: 'Test legacy',
        status: 'complete'
      };

      const cfg = toMetconConfig(legacyGen);
      const log = toMetconResultLog(legacyGen);

      expect('generationMetadata' in cfg).toBe(false);
      expect('generationMetadata' in log).toBe(false);

      const incomplete = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory,
        durationMin: -5
      });
      expect(() => toMetconConfig(incomplete)).toThrow();
      expect(() => toMetconResultLog(incomplete)).toThrow();
    });
  });

  describe('C. Flussi applicativi (WorkoutContext + MetconWorkspaceModal)', () => {
    it('mantiene generationMetadata attraverso applyMetconToRoutine -> startWorkout -> finishWorkout -> saveSessionAsRoutine -> duplicateRoutine', () => {
      let ctxApi!: ReturnType<typeof useWorkout>;
      const Harness = () => {
        ctxApi = useWorkout();
        return null;
      };

      renderWithProviders(<Harness />);

      const gen = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory,
        seed: 'flow-e2e-seed',
        durationMin: 12,
        preferredType: 'amrap'
      });
      const expectedMeta = { ...gen.generationMetadata! };
      const targetRoutine = ctxApi.routines.find(r => !r.isRestDay)!;

      act(() => {
        ctxApi.applyMetconToRoutine(targetRoutine.id, toMetconConfig(gen));
      });

      const updatedRoutine = ctxApi.routines.find(r => r.id === targetRoutine.id)!;
      expect(updatedRoutine.metcon?.generationMetadata).toEqual(expectedMeta);

      act(() => {
        ctxApi.startWorkout(targetRoutine.id);
      });
      expect(ctxApi.activeSession?.metconLog?.generationMetadata).toEqual(expectedMeta);

      act(() => {
        ctxApi.updateActiveSession(prev => ({
          ...prev,
          metconLog: prev.metconLog
            ? {
                ...prev.metconLog,
                roundsCompleted: 5,
                elapsedTimeSec: 720,
                executionStatus: 'completed',
                sensations: 'Ottimo ritmo'
              }
            : undefined
        }));
      });

      act(() => {
        ctxApi.finishWorkout();
      });

      const savedSession = ctxApi.sessionLogs[0];
      expect(savedSession.metconLog?.generationMetadata).toEqual(expectedMeta);
      expect(savedSession.metconLog?.roundsCompleted).toBe(5);

      let savedRoutineFromSession!: ReturnType<typeof ctxApi.saveSessionAsRoutine>;
      act(() => {
        savedRoutineFromSession = ctxApi.saveSessionAsRoutine(savedSession, {
          title: 'Scheda da Metcon',
          dayKey: 'sab'
        });
      });
      expect(savedRoutineFromSession.metcon?.generationMetadata).toEqual(expectedMeta);
      expect(savedRoutineFromSession.metcon?.generationMetadata).not.toBe(
        savedSession.metconLog?.generationMetadata
      );

      let duplicated!: ReturnType<typeof ctxApi.duplicateRoutine>;
      act(() => {
        duplicated = ctxApi.duplicateRoutine(savedRoutineFromSession.id);
      });
      expect(duplicated?.metcon?.generationMetadata).toEqual(expectedMeta);
      expect(duplicated?.metcon?.generationMetadata).not.toBe(
        savedRoutineFromSession.metcon?.generationMetadata
      );
    });

    it('preserva generationMetadata in startMetconWorkout', () => {
      let ctxApi!: ReturnType<typeof useWorkout>;
      const Harness = () => {
        ctxApi = useWorkout();
        return null;
      };
      renderWithProviders(<Harness />);

      const gen = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory,
        seed: 'standalone-start-seed',
        durationMin: 10
      });
      const log = toMetconResultLog(gen);

      act(() => {
        ctxApi.startMetconWorkout(log);
      });

      expect(ctxApi.activeSession?.metconLog?.generationMetadata).toEqual(gen.generationMetadata);
      expect(ctxApi.activeSession?.metconLog?.generationMetadata).not.toBe(log.generationMetadata);
    });

    it('in MetconWorkspaceModal mantiene generationMetadata modificando titolo/note, lo aggiorna su Genera proposta e lo azzera su WOD da catalogo', () => {
      writePersistedMetconInventory(fullGymInventory);
      const gen = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory,
        seed: 'customizer-flow-seed',
        durationMin: 12,
        preferredType: 'amrap'
      });
      const initialLog = toMetconResultLog(gen);
      const makeExecSession = (log?: MetconResultLog) => ({
        id: 'sess_meta_test',
        routineId: 'r_meta',
        routineTitle: 'Seduta Meta',
        date: '2026-10-30',
        startTime: 1_730_200_000_000,
        durationSec: 0,
        completed: false,
        exerciseLogs: [],
        metconLog: log,
        totalActualRestSec: 0,
        averageRestSec: 0,
        restPeriods: []
      });
      const onApply = vi.fn();
      const onClose = vi.fn();

      renderWithProviders(
        <MetconWorkspaceModal
          isOpen={true}
          contextMode="executed"
          session={makeExecSession(initialLog)}
          existingMetcon={initialLog}
          initialTab="edit"
          onClose={onClose}
          onUpdateActiveSessionMetcon={onApply}
        />
      );

      // Modifica manuale del titolo mantenendo la provenienza generata
      fireEvent.change(screen.getByTestId('workspace-editor-title'), {
        target: { value: 'AMRAP 12 Personalizzato' }
      });
      fireEvent.click(screen.getByRole('button', { name: /Applica alla sessione/i }));

      expect(onApply).toHaveBeenCalledTimes(1);
      const firstApplied = onApply.mock.calls[0][0] as MetconResultLog;
      expect(firstApplied.title).toBe('AMRAP 12 Personalizzato');
      expect(firstApplied.generationMetadata).toEqual(gen.generationMetadata);

      // Riapri da zero e genera dentro il workspace
      cleanup();
      onApply.mockClear();
      renderWithProviders(
        <MetconWorkspaceModal
          isOpen={true}
          contextMode="standalone"
          initialTab="generate"
          onClose={onClose}
          onStartStandaloneSession={onApply}
        />
      );

      fireEvent.click(screen.getByRole('button', { name: /^Genera proposta$/i }));
      fireEvent.click(screen.getByRole('button', { name: /Avvia sessione/i }));

      expect(onApply).toHaveBeenCalledTimes(1);
      const randomApplied = onApply.mock.calls[0][0] as MetconResultLog;
      expect(randomApplied.generationMetadata).toBeDefined();
      expect(randomApplied.generationMetadata?.engine).toBe(METCON_GENERATOR_ENGINE_ID);
      expect(randomApplied.generationMetadata?.rulesVersion).toBe(METCON_GENERATOR_RULES_VERSION);
      expect(randomApplied.generationMetadata?.seedOrigin).toBe('auto');

      // Riapri con metadati generati, poi carica WOD dal catalogo: deve rimuovere generationMetadata
      cleanup();
      onApply.mockClear();
      renderWithProviders(
        <MetconWorkspaceModal
          isOpen={true}
          contextMode="executed"
          session={makeExecSession(initialLog)}
          existingMetcon={initialLog}
          initialTab="catalog"
          onClose={onClose}
          onUpdateActiveSessionMetcon={onApply}
        />
      );

      const firstCard = screen
        .getByTestId('workspace-catalog-list')
        .querySelector('[data-testid^="catalog-wod-card-"]')!;
      fireEvent.click(firstCard);
      fireEvent.click(screen.getByRole('button', { name: /Usa questo WOD/i }));
      const confirmReplace = screen.queryByRole('button', { name: /Conferma sostituzione/i });
      if (confirmReplace) {
        fireEvent.click(confirmReplace);
      }
      fireEvent.click(screen.getByRole('button', { name: /Applica alla sessione/i }));
      const wodApplied = onApply.mock.calls[0][0] as MetconResultLog;
      expect('generationMetadata' in wodApplied).toBe(false);
    });
  });

  describe('D. Backup export/import e validazione schema', () => {
    it('mantiene schemaVersion=1 e fa roundtrip di generationMetadata su routine, sessionLogs e activeSession', () => {
      const gen = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory,
        seed: 'backup-roundtrip-seed',
        durationMin: 11,
        preferredType: 'amrap'
      });
      const metconCfg = toMetconConfig(gen);
      const metconLog = toMetconResultLog(gen);

      const routineWithGen = {
        ...DEFAULT_WEEKLY_ROUTINES[0],
        metcon: metconCfg
      };
      const sessionWithGen: WorkoutSessionLog = {
        id: 'sess_gen_1',
        routineId: routineWithGen.id,
        routineTitle: routineWithGen.title,
        dayKey: 'lun',
        date: '2026-12-16T10:00:00.000Z',
        startTime: 1_797_415_200_000,
        endTime: 1_797_418_800_000,
        durationSec: 3600,
        completed: true,
        exerciseLogs: [],
        totalActualRestSec: 0,
        averageRestSec: 0,
        restPeriods: [],
        metconLog: {
          ...metconLog,
          roundsCompleted: 4,
          elapsedTimeSec: 660,
          executionStatus: 'completed'
        }
      };
      const activeWithGen: WorkoutSessionLog = {
        ...sessionWithGen,
        id: 'sess_gen_active',
        completed: false,
        endTime: undefined
      };

      const exported = createBackupExport(
        buildValidBackupData({
          routines: [routineWithGen, ...DEFAULT_WEEKLY_ROUTINES.slice(1)],
          sessionLogs: [sessionWithGen],
          activeSession: activeWithGen
        })
      );

      expect(exported.ok).toBe(true);
      if (!exported.ok) return;
      expect(exported.backup.schemaVersion).toBe(BACKUP_SCHEMA_VERSION);

      const parsed = validateAndParseBackup(exported.json, defaultFallbacks);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;

      expect(parsed.payload.backup.data.routines[0].metcon?.generationMetadata).toEqual(
        gen.generationMetadata
      );
      expect(parsed.payload.backup.data.sessionLogs[0].metconLog?.generationMetadata).toEqual(
        gen.generationMetadata
      );
      expect(parsed.payload.backup.data.activeSession?.metconLog?.generationMetadata).toEqual(
        gen.generationMetadata
      );
    });

    it('accetta backup v1 e legacy v0 privi di generationMetadata senza inferirlo retroattivamente', () => {
      const legacySession: WorkoutSessionLog = {
        id: 'sess_legacy_metcon',
        routineId: 'r1',
        routineTitle: 'Seduta Legacy',
        dayKey: 'lun',
        date: '2026-01-10T10:00:00.000Z',
        startTime: 1_768_039_200_000,
        endTime: 1_768_042_800_000,
        durationSec: 3600,
        completed: true,
        exerciseLogs: [],
        totalActualRestSec: 0,
        averageRestSec: 0,
        restPeriods: [],
        metconLog: {
          title: 'AMRAP Legacy',
          type: 'amrap',
          movements: [{ name: 'Push-up', repsOrDist: '10 ripetizioni', repsNum: 10 }],
          roundsCompleted: 3,
          partialReps: 2,
          elapsedTimeSec: 480,
          sensations: 'Buona'
        }
      };

      const v1NoMeta = {
        format: BACKUP_FORMAT,
        schemaVersion: BACKUP_SCHEMA_VERSION,
        appVersion: '0.0.0',
        exportedAt: '2026-12-16T10:00:00.000Z',
        data: buildValidBackupData({
          sessionLogs: [legacySession]
        })
      };

      const v1Res = validateAndParseBackup(JSON.stringify(v1NoMeta), defaultFallbacks);
      expect(v1Res.ok).toBe(true);
      if (v1Res.ok) {
        const parsedLog = v1Res.payload.backup.data.sessionLogs[0].metconLog!;
        expect('generationMetadata' in parsedLog).toBe(false);
      }

      const v0Legacy = {
        routines: DEFAULT_WEEKLY_ROUTINES,
        variants: INITIAL_EXERCISE_VARIANTS,
        variantWeights: {},
        sessionLogs: [legacySession]
      };
      const v0Res = validateAndParseBackup(JSON.stringify(v0Legacy), defaultFallbacks);
      expect(v0Res.ok).toBe(true);
      if (v0Res.ok) {
        const parsedLog = v0Res.payload.backup.data.sessionLogs[0].metconLog!;
        expect('generationMetadata' in parsedLog).toBe(false);
      }
    });

    it('rifiuta generationMetadata malformati sia su MetconConfig sia su MetconResultLog', () => {
      const validMeta: MetconGenerationMetadata = {
        engine: METCON_GENERATOR_ENGINE_ID,
        rulesVersion: METCON_GENERATOR_RULES_VERSION,
        seed: 'valid-seed',
        seedOrigin: 'explicit',
        catalogFingerprint: 'fnv1a_1234abcd'
      };

      const invalidMetaCases: Array<{ label: string; value: unknown }> = [
        { label: 'non oggetto (stringa)', value: 'invalid' },
        { label: 'non oggetto (array)', value: [] },
        { label: 'engine errato', value: { ...validMeta, engine: 'other_engine' } },
        { label: 'rulesVersion vuota', value: { ...validMeta, rulesVersion: '' } },
        { label: 'rulesVersion non valida', value: { ...validMeta, rulesVersion: 'v1 beta' } },
        { label: 'seed vuoto', value: { ...validMeta, seed: '   ' } },
        { label: 'seedOrigin non valido', value: { ...validMeta, seedOrigin: 'manual' } },
        { label: 'catalogFingerprint formato errato', value: { ...validMeta, catalogFingerprint: 'sha256_abc' } },
        { label: 'catalogFingerprint hex non valido', value: { ...validMeta, catalogFingerprint: 'fnv1a_ZZZZ1234' } }
      ];

      for (const testCase of invalidMetaCases) {
        const badConfig: MetconConfig = {
          id: 'm_bad',
          title: 'AMRAP Test',
          type: 'amrap',
          durationSec: 600,
          movements: [{ name: 'Push-up', repsOrDist: '10 reps' }],
          instructions: 'Test',
          generationMetadata: testCase.value as MetconGenerationMetadata
        };

        const badRoutineBackup = {
          format: BACKUP_FORMAT,
          schemaVersion: BACKUP_SCHEMA_VERSION,
          appVersion: '0.0.0',
          exportedAt: '2026-12-16T10:00:00.000Z',
          data: buildValidBackupData({
            routines: [{ ...DEFAULT_WEEKLY_ROUTINES[0], metcon: badConfig }]
          })
        };

        const resRoutine = validateAndParseBackup(
          JSON.stringify(badRoutineBackup),
          defaultFallbacks
        );
        expect(resRoutine.ok, `Atteso fallimento routine per: ${testCase.label}`).toBe(false);
        if (!resRoutine.ok) {
          expect(resRoutine.code).toBe('VALIDATION_ERROR');
        }

        const badSessionBackup = {
          format: BACKUP_FORMAT,
          schemaVersion: BACKUP_SCHEMA_VERSION,
          appVersion: '0.0.0',
          exportedAt: '2026-12-16T10:00:00.000Z',
          data: buildValidBackupData({
            sessionLogs: [
              {
                id: 'sess_bad_meta',
                routineId: 'r1',
                routineTitle: 'Test',
                dayKey: 'lun',
                date: '2026-12-16T10:00:00.000Z',
                startTime: 1_797_415_200_000,
                durationSec: 600,
                completed: true,
                exerciseLogs: [],
                totalActualRestSec: 0,
                averageRestSec: 0,
                restPeriods: [],
                metconLog: {
                  title: 'AMRAP Test',
                  type: 'amrap',
                  movements: [{ name: 'Push-up', repsOrDist: '10 reps' }],
                  roundsCompleted: 2,
                  partialReps: 0,
                  elapsedTimeSec: 600,
                  sensations: '',
                  generationMetadata: testCase.value as MetconGenerationMetadata
                }
              }
            ]
          })
        };

        const resSession = validateAndParseBackup(
          JSON.stringify(badSessionBackup),
          defaultFallbacks
        );
        expect(resSession.ok, `Atteso fallimento sessionLog per: ${testCase.label}`).toBe(false);
        if (!resSession.ok) {
          expect(resSession.code).toBe('VALIDATION_ERROR');
        }
      }
    });
  });

  describe('E. Compatibilità preset benchmark, Navy SEAL e METCON manuali', () => {
    it('non aggiunge generationMetadata a WOD Navy SEAL / CrossFit o flussi manuali in MetconWorkspaceModal', () => {
      const sealCfg = toNavySealMetconConfig(NAVY_SEAL_WORKOUTS[0]);
      const sealLog = toNavySealMetconResultLog(NAVY_SEAL_WORKOUTS[0]);
      expect('generationMetadata' in sealCfg).toBe(false);
      expect('generationMetadata' in sealLog).toBe(false);

      const onApply = vi.fn();
      const onClose = vi.fn();
      renderWithProviders(
        <MetconWorkspaceModal
          isOpen={true}
          contextMode="standalone"
          initialTab="edit"
          onClose={onClose}
          onStartStandaloneSession={onApply}
        />
      );

      fireEvent.click(screen.getByTestId('workspace-editor-create-draft'));
      fireEvent.click(screen.getByTestId('workspace-editor-add-movement'));
      const pickerDialog = screen.getByRole('dialog', { name: /Aggiungi Esercizio/i });
      const firstMovementBtn = pickerDialog.querySelector('button[data-variant-id]') as HTMLButtonElement | null;
      if (firstMovementBtn) {
        fireEvent.click(firstMovementBtn);
      } else {
        fireEvent.click(screen.getAllByRole('button', { name: /Push-up/i })[0]);
      }
      fireEvent.click(screen.getByRole('button', { name: /Avvia sessione/i }));
      expect(onApply).toHaveBeenCalledTimes(1);
      const manualApplied = onApply.mock.calls[0][0] as MetconResultLog;
      expect('generationMetadata' in manualApplied).toBe(false);
    });
  });
});
