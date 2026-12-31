// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../context/ThemeContext';
import { ToastProvider } from '../context/ToastContext';
import { TabUiStateProvider } from '../context/TabUiStateContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { HeartRateProvider } from '../context/HeartRateContext';
import { MetconWorkspaceModal } from '../components/MetconWorkspaceModal';
import { MetconSection } from '../components/MetconSection';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { DEFAULT_WEEKLY_ROUTINES } from '../data/defaultProgram';
import { CROSSFIT_BENCHMARK_WODS } from '../data/crossfitBenchmarkWods';
import {
  NAVY_SEAL_WORKOUTS,
  toNavySealMetconConfig,
  toNavySealMetconResultLog
} from '../data/navySealWorkouts';
import {
  METCON_GENERATOR_ENGINE_ID,
  METCON_GENERATOR_RULES_VERSION,
  generateRandomMetcon,
  toMetconConfig,
  toMetconResultLog
} from '../utils/metconGenerator';
import {
  EMOM_DEFAULT_INTERVAL_SEC,
  EMOM_SUPPORTED_INTERVALS_SEC,
  computeEmomTiming,
  computeTabataSnapshot,
  formatEmomDurationLabel,
  getEmomIntervalSnapshot,
  getTabataTotalDurationSec,
  resolveEffectiveEmomMode,
  resolveEmomRotationsForRequestedDuration,
  resolveEmomTimingForRuntime,
  tryComputeEmomTiming
} from '../utils/metconTiming';
import { createMetconInventoryFromPreset } from '../utils/metconInventory';
import {
  calculateSessionCalories,
  getEffectiveMetconTimeCapSec,
  getMetconEmomTotalDurationSec,
  resolveMetconElapsedSec
} from '../utils/calorieCalculator';
import {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  BackupDefaultsFallback,
  IronTrackBackupData,
  createBackupExport,
  validateAndParseBackup
} from '../utils/backupService';
import type {
  ExerciseVariant,
  MetconConfig,
  MetconEmomMode,
  MetconResultLog,
  WorkoutSessionLog
} from '../types/workout';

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

describe('FASE M.1.1b.3 — EMOM: doppia modalità, coerenza temporale e compatibilità legacy', () => {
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

  describe('A. Calcoli e validazioni temporali EMOM (src/utils/metconTiming.ts)', () => {
    it('calcola correttamente alternating_station e all_movements per 3 movimenti × 3 round × 60s', () => {
      const alternating = computeEmomTiming({
        movementsCount: 3,
        targetRounds: 3,
        emomIntervalSec: 60,
        emomMode: 'alternating_station'
      });
      expect(alternating).toEqual({
        effectiveMode: 'alternating_station',
        isModeLegacyFallback: false,
        movementsCount: 3,
        targetRounds: 3,
        intervalSec: 60,
        totalIntervals: 9,
        totalDurationSec: 540,
        totalDurationMin: 9
      });
      expect(formatEmomDurationLabel(alternating.totalDurationSec)).toBe('9 min');

      const allMovements = computeEmomTiming({
        movementsCount: 3,
        targetRounds: 3,
        emomIntervalSec: 60,
        emomMode: 'all_movements'
      });
      expect(allMovements).toEqual({
        effectiveMode: 'all_movements',
        isModeLegacyFallback: false,
        movementsCount: 3,
        targetRounds: 3,
        intervalSec: 60,
        totalIntervals: 3,
        totalDurationSec: 180,
        totalDurationMin: 3
      });
      expect(formatEmomDurationLabel(allMovements.totalDurationSec)).toBe('3 min');
    });

    it('supporta tutti gli intervalli standard (30, 45, 60, 90, 120s) e frazioni di minuto', () => {
      expect([...EMOM_SUPPORTED_INTERVALS_SEC]).toEqual([30, 45, 60, 90, 120]);

      for (const intervalSec of EMOM_SUPPORTED_INTERVALS_SEC) {
        const alt = computeEmomTiming({
          movementsCount: 3,
          targetRounds: 2,
          emomIntervalSec: intervalSec,
          emomMode: 'alternating_station'
        });
        expect(alt.totalIntervals).toBe(6);
        expect(alt.totalDurationSec).toBe(6 * intervalSec);

        const all = computeEmomTiming({
          movementsCount: 3,
          targetRounds: 3,
          emomIntervalSec: intervalSec,
          emomMode: 'all_movements'
        });
        expect(all.totalIntervals).toBe(3);
        expect(all.totalDurationSec).toBe(3 * intervalSec);
      }

      expect(formatEmomDurationLabel(135)).toBe('2m 15s');
      expect(formatEmomDurationLabel(45)).toBe('45s');
      expect(formatEmomDurationLabel(270)).toBe('4m 30s');
    });

    it('gestisce 1 solo movimento in entrambe le modalità senza distorsioni', () => {
      const altSingle = computeEmomTiming({
        movementsCount: 1,
        targetRounds: 5,
        emomIntervalSec: 60,
        emomMode: 'alternating_station'
      });
      const allSingle = computeEmomTiming({
        movementsCount: 1,
        targetRounds: 5,
        emomIntervalSec: 60,
        emomMode: 'all_movements'
      });

      expect(altSingle.totalIntervals).toBe(5);
      expect(altSingle.totalDurationSec).toBe(300);
      expect(allSingle.totalIntervals).toBe(5);
      expect(allSingle.totalDurationSec).toBe(300);

      const snap = getEmomIntervalSnapshot(allSingle, 125);
      expect(snap.currentInterval).toBe(3);
      expect(snap.currentRotation).toBe(3);
      expect(snap.secondsLeftInCurrentInterval).toBe(55);
      expect(snap.isFinished).toBe(false);
    });

    it('rifiuta parametri invalidi (movimenti=0, round<=0/non interi, intervallo<=0/NaN/Infinity, mode sconosciuto, overflow) senza fallback silenziosi', () => {
      const invalidCases = [
        { movementsCount: 0, targetRounds: 3, emomIntervalSec: 60, emomMode: 'alternating_station' as const },
        { movementsCount: -2, targetRounds: 3, emomIntervalSec: 60 },
        { movementsCount: 2.5, targetRounds: 3, emomIntervalSec: 60 },
        { movementsCount: 3, targetRounds: 0, emomIntervalSec: 60 },
        { movementsCount: 3, targetRounds: -1, emomIntervalSec: 60 },
        { movementsCount: 3, targetRounds: 1.5, emomIntervalSec: 60 },
        { movementsCount: 3, targetRounds: Number.NaN, emomIntervalSec: 60 },
        { movementsCount: 3, targetRounds: Number.POSITIVE_INFINITY, emomIntervalSec: 60 },
        { movementsCount: 3, targetRounds: 3, emomIntervalSec: 0 },
        { movementsCount: 3, targetRounds: 3, emomIntervalSec: -30 },
        { movementsCount: 3, targetRounds: 3, emomIntervalSec: Number.NaN },
        { movementsCount: 3, targetRounds: 3, emomIntervalSec: Number.POSITIVE_INFINITY },
        { movementsCount: 3, targetRounds: 3, emomIntervalSec: 60, emomMode: 'invalid_mode' as MetconEmomMode },
        { movementsCount: 1000, targetRounds: 1_000_000_000_000_000, emomIntervalSec: 60 },
        { movementsCount: 3, targetRounds: 3, emomIntervalSec: Number.MAX_VALUE }
      ];

      for (const input of invalidCases) {
        const res = tryComputeEmomTiming(input);
        expect(res.ok).toBe(false);
        expect(() => computeEmomTiming(input)).toThrow();
      }
    });

    it('sceglie le rotazioni più vicine alla durata richiesta senza forzare un minimo arbitrario di 2', () => {
      // 4 stazioni da 60s = 240s/rotazione. Su 180s richiesti, 1 rotazione (240s, diff 60s) vs 2 rotazioni (480s, diff 300s) -> 1
      expect(resolveEmomRotationsForRequestedDuration(180, 4, 60)).toBe(1);
      // 4 stazioni × 60s su 9' (540s): 2 rotazioni = 480s (diff 60) vs 3 = 720s (diff 180) -> 2
      expect(resolveEmomRotationsForRequestedDuration(540, 4, 60)).toBe(2);
      // 4 stazioni × 60s su 10' (600s): 2 rotazioni = 480s (diff 120) vs 3 = 720s (diff 120) -> pareggio conservativo verso il basso (2)
      expect(resolveEmomRotationsForRequestedDuration(600, 4, 60)).toBe(2);
      // 4 stazioni × 60s su 11' (660s): 2 rotazioni = 480s (diff 180) vs 3 = 720s (diff 60) -> 3
      expect(resolveEmomRotationsForRequestedDuration(660, 4, 60)).toBe(3);
      // 3 stazioni × 60s su 12' (720s): esattamente 4 rotazioni
      expect(resolveEmomRotationsForRequestedDuration(720, 3, 60)).toBe(4);
    });
  });

  describe('B. Compatibilità legacy e validazione backup', () => {
    it('interpreta i record EMOM legacy privi di emomMode come alternating_station senza mutarli e senza inferenza testuale', () => {
      const legacyLog: MetconResultLog = {
        title: 'All Movements Legacy Title',
        type: 'emom',
        movements: [
          { name: 'Air bike', repsOrDist: '12 cal', caloriesKcal: 12 },
          { name: 'Kettlebell swing', repsOrDist: '15 rip', weightKg: 24 },
          { name: 'Box jump', repsOrDist: '10 salti' }
        ],
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        targetRounds: 3,
        emomIntervalSec: 60,
        instructions: 'Esegui tutti i movimenti in modalità All Movements',
        sensations: ''
      };

      expect(resolveEffectiveEmomMode(legacyLog.emomMode)).toBe('alternating_station');
      const resolved = resolveEmomTimingForRuntime(legacyLog);
      expect(resolved.ok).toBe(true);
      if (resolved.ok) {
        expect(resolved.value.effectiveMode).toBe('alternating_station');
        expect(resolved.value.isModeLegacyFallback).toBe(true);
        expect(resolved.value.totalIntervals).toBe(9);
        expect(resolved.value.totalDurationSec).toBe(540);
      }
      expect(getMetconEmomTotalDurationSec(legacyLog)).toBe(540);
      expect(getEffectiveMetconTimeCapSec(legacyLog)).toBe(540);
      // Record sorgente mai mutato retroattivamente
      expect('emomMode' in legacyLog).toBe(false);
    });

    it('esporta e reimporta backup v1 con emomMode mantenendo schemaVersion=1 e accetta backup legacy v1/v0 privi di emomMode senza aggiungerlo', () => {
      const emomAllCfg: MetconConfig = {
        id: 'emom_all_cfg',
        title: "EMOM 3' All Movements",
        type: 'emom',
        durationSec: 180,
        targetRounds: 3,
        emomIntervalSec: 60,
        emomMode: 'all_movements',
        movements: [
          { name: 'Thruster', repsOrDist: '8 rip', weightKg: 30 },
          { name: 'Pull-up', repsOrDist: '8 rip' },
          { name: 'Burpee', repsOrDist: '6 rip' }
        ],
        instructions: 'Tutti e 3 dentro il minuto'
      };
      const emomAllSession: WorkoutSessionLog = {
        id: 'sess_emom_all',
        routineId: 'r_emom',
        routineTitle: 'EMOM Test',
        dayKey: 'lun',
        date: '2026-12-16T10:00:00.000Z',
        startTime: 1_797_415_200_000,
        endTime: 1_797_415_500_000,
        durationSec: 300,
        completed: true,
        exerciseLogs: [],
        totalActualRestSec: 0,
        averageRestSec: 0,
        restPeriods: [],
        metconLog: {
          title: "EMOM 3' All Movements",
          type: 'emom',
          movements: emomAllCfg.movements,
          roundsCompleted: 3,
          partialReps: 0,
          elapsedTimeSec: 180,
          timeCapSec: 180,
          targetRounds: 3,
          emomIntervalSec: 60,
          emomMode: 'all_movements',
          sensations: 'Intenso'
        }
      };

      const exported = createBackupExport(
        buildValidBackupData({
          routines: [{ ...DEFAULT_WEEKLY_ROUTINES[0], metcon: emomAllCfg }, ...DEFAULT_WEEKLY_ROUTINES.slice(1)],
          sessionLogs: [emomAllSession]
        })
      );
      expect(exported.ok).toBe(true);
      if (!exported.ok) return;
      expect(exported.backup.schemaVersion).toBe(BACKUP_SCHEMA_VERSION);

      const parsed = validateAndParseBackup(exported.json, defaultFallbacks);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;
      expect(parsed.payload.backup.data.routines[0].metcon?.emomMode).toBe('all_movements');
      expect(parsed.payload.backup.data.sessionLogs[0].metconLog?.emomMode).toBe('all_movements');

      const legacyEmomSession: WorkoutSessionLog = {
        ...emomAllSession,
        id: 'sess_emom_legacy',
        metconLog: {
          title: 'EMOM Legacy',
          type: 'emom',
          movements: emomAllCfg.movements,
          roundsCompleted: 0,
          partialReps: 0,
          elapsedTimeSec: 540,
          targetRounds: 3,
          emomIntervalSec: 60,
          sensations: 'Legacy'
        }
      };
      const v1Legacy = {
        format: BACKUP_FORMAT,
        schemaVersion: BACKUP_SCHEMA_VERSION,
        appVersion: '0.0.0',
        exportedAt: '2026-12-16T10:00:00.000Z',
        data: buildValidBackupData({ sessionLogs: [legacyEmomSession] })
      };
      const v1Parsed = validateAndParseBackup(JSON.stringify(v1Legacy), defaultFallbacks);
      expect(v1Parsed.ok).toBe(true);
      if (v1Parsed.ok) {
        expect('emomMode' in v1Parsed.payload.backup.data.sessionLogs[0].metconLog!).toBe(false);
      }

      const v0Legacy = {
        routines: DEFAULT_WEEKLY_ROUTINES,
        variants: INITIAL_EXERCISE_VARIANTS,
        variantWeights: {},
        sessionLogs: [legacyEmomSession]
      };
      const v0Parsed = validateAndParseBackup(JSON.stringify(v0Legacy), defaultFallbacks);
      expect(v0Parsed.ok).toBe(true);
      if (v0Parsed.ok) {
        expect('emomMode' in v0Parsed.payload.backup.data.sessionLogs[0].metconLog!).toBe(false);
      }
    });

    it('rifiuta emomMode non validi o applicati a circuiti non-EMOM in backupService', () => {
      const invalidConfigCases: Array<{ label: string; metcon: Record<string, unknown> }> = [
        {
          label: 'emomMode sconosciuto su emom',
          metcon: {
            id: 'm1',
            title: 'EMOM Bad',
            type: 'emom',
            durationSec: 360,
            emomMode: 'super_emom',
            movements: [{ name: 'Push-up', repsOrDist: '10 rip' }],
            instructions: 'Test'
          }
        },
        {
          label: 'emomMode su amrap',
          metcon: {
            id: 'm2',
            title: 'AMRAP Bad',
            type: 'amrap',
            durationSec: 600,
            emomMode: 'all_movements',
            movements: [{ name: 'Push-up', repsOrDist: '10 rip' }],
            instructions: 'Test'
          }
        }
      ];

      for (const tc of invalidConfigCases) {
        const res = validateAndParseBackup(
          JSON.stringify({
            format: BACKUP_FORMAT,
            schemaVersion: BACKUP_SCHEMA_VERSION,
            appVersion: '0.0.0',
            exportedAt: '2026-12-16T10:00:00.000Z',
            data: buildValidBackupData({
              routines: [
                {
                  ...DEFAULT_WEEKLY_ROUTINES[0],
                  metcon: tc.metcon as unknown as MetconConfig
                }
              ]
            })
          }),
          defaultFallbacks
        );
        expect(res.ok, tc.label).toBe(false);
        if (!res.ok) expect(res.code).toBe('VALIDATION_ERROR');
      }

      const invalidSessionCases: Array<{ label: string; metconLog: Record<string, unknown> }> = [
        {
          label: 'sessionLog emom con mode invalido',
          metconLog: {
            title: 'EMOM',
            type: 'emom',
            movements: [{ name: 'Push-up', repsOrDist: '10 rip' }],
            roundsCompleted: 0,
            partialReps: 0,
            elapsedTimeSec: 180,
            emomMode: 'round_robin',
            sensations: ''
          }
        },
        {
          label: 'sessionLog for_time con emomMode',
          metconLog: {
            title: 'For Time',
            type: 'for_time',
            movements: [{ name: 'Push-up', repsOrDist: '10 rip' }],
            roundsCompleted: 3,
            partialReps: 0,
            elapsedTimeSec: 300,
            emomMode: 'alternating_station',
            sensations: ''
          }
        }
      ];

      for (const tc of invalidSessionCases) {
        const res = validateAndParseBackup(
          JSON.stringify({
            format: BACKUP_FORMAT,
            schemaVersion: BACKUP_SCHEMA_VERSION,
            appVersion: '0.0.0',
            exportedAt: '2026-12-16T10:00:00.000Z',
            data: buildValidBackupData({
              sessionLogs: [
                {
                  id: 's_bad',
                  routineId: 'r1',
                  routineTitle: 'Test',
                  dayKey: 'lun',
                  date: '2026-12-16T10:00:00.000Z',
                  startTime: 1_797_415_200_000,
                  durationSec: 300,
                  completed: true,
                  exerciseLogs: [],
                  totalActualRestSec: 0,
                  averageRestSec: 0,
                  restPeriods: [],
                  metconLog: tc.metconLog as unknown as MetconResultLog
                }
              ]
            })
          }),
          defaultFallbacks
        );
        expect(res.ok, tc.label).toBe(false);
        if (!res.ok) expect(res.code).toBe('VALIDATION_ERROR');
      }
    });
  });

  describe('C. Generatore METCON EMOM coerente e deterministico', () => {
    it('genera EMOM con durata/titolo/istruzioni esattamente coerenti con la durata richiesta su tutte le durate 9..15 e entrambi i conteggi funzionali', () => {
      for (const requestedDurationMin of [9, 10, 11, 12, 14, 15]) {
        for (const functionalCount of [2, 3] as const) {
          const gen = generateRandomMetcon({
            variants: INITIAL_EXERCISE_VARIANTS,
            inventory: createMetconInventoryFromPreset('full_gym'),
            preferredType: 'emom',
            durationMin: requestedDurationMin,
            functionalCount,
            seed: `emom-coh-${requestedDurationMin}-${functionalCount}`
          });

          expect(gen.status).toBe('complete');
          expect(gen.type).toBe('emom');
          expect(gen.durationMin).toBe(requestedDurationMin);
          expect(gen.timeCapSec).toBe(requestedDurationMin * 60);
          expect(gen.emomIntervalSec).toBeGreaterThan(0);
          expect(gen.targetRounds).toBeGreaterThanOrEqual(1);
          expect(gen.timeCapSec).toBe((gen.emomTotalIntervals || 0) * (gen.emomIntervalSec || 60));
          expect(gen.title).toContain(`EMOM ${gen.durationMin}'`);
          expect(gen.instructions).toContain(`${gen.durationMin}' effettivi`);
          expect(gen.instructions).toContain(`${gen.emomTotalIntervals} intervalli`);

          if (gen.emomMode === 'alternating_station') {
            expect(gen.emomTotalIntervals).toBe(gen.allMovements.length * (gen.targetRounds || 0));
            expect(gen.title).toContain(`(${gen.allMovements.length} Stazioni)`);
            expect(gen.instructions).toContain(`${gen.targetRounds} rotazioni`);
          } else {
            expect(gen.emomMode).toBe('all_movements');
            expect(gen.emomTotalIntervals).toBe(gen.targetRounds);
            expect(gen.title).toContain('(All Movements)');
          }

          expect(gen.generationMetadata).toEqual({
            engine: METCON_GENERATOR_ENGINE_ID,
            rulesVersion: METCON_GENERATOR_RULES_VERSION,
            seed: `emom-coh-${requestedDurationMin}-${functionalCount}`,
            seedOrigin: 'explicit',
            catalogFingerprint: expect.stringMatching(/^fnv1a_[0-9a-f]{8}$/)
          });

          const cfg = toMetconConfig(gen);
          const log = toMetconResultLog(gen);
          expect(cfg.emomMode).toBe(gen.emomMode);
          expect(cfg.durationSec).toBe(gen.timeCapSec);
          expect(log.emomMode).toBe(gen.emomMode);
          expect(log.timeCapSec).toBe(gen.timeCapSec);
        }
      }
    });

    it('mantiene pieno determinismo EMOM con 4 stazioni e rispetta esattamente la durata richiesta', () => {
      const variants = INITIAL_EXERCISE_VARIANTS;
      const fullGym = createMetconInventoryFromPreset('full_gym');
      const g1 = generateRandomMetcon({
        variants,
        inventory: fullGym,
        preferredType: 'emom',
        durationMin: 10,
        functionalCount: 3,
        seed: 'det-emom-10-3'
      });
      const g2 = generateRandomMetcon({
        variants,
        inventory: fullGym,
        preferredType: 'emom',
        durationMin: 10,
        functionalCount: 3,
        seed: 'det-emom-10-3'
      });

      expect(g1.status).toBe('complete');
      expect(g1.allMovements).toEqual(g2.allMovements);
      expect(g1.targetRounds).toBe(g2.targetRounds);
      expect(g1.emomTotalIntervals).toBe(g2.emomTotalIntervals);
      expect(g1.timeCapSec).toBe(g2.timeCapSec);
      expect(g1.durationMin).toBe(g2.durationMin);
      expect(g1.emomMode).toBe(g2.emomMode);
      expect(g1.generationMetadata).toEqual(g2.generationMetadata);
      expect(g1.allMovements.length).toBe(4);
      expect(g1.durationMin).toBe(10);
      expect(g1.timeCapSec).toBe(600);
      expect(g1.emomMode).toBe('alternating_station');
      expect(g1.emomIntervalSec).toBe(30);
      expect(g1.targetRounds).toBe(5);

      const customMinCatalog: ExerciseVariant[] = INITIAL_EXERCISE_VARIANTS.slice(0, 20);
      expect(customMinCatalog.length).toBeGreaterThan(0);
    });
  });

  describe('D. Customizer, esecuzione UI e propagazione context (WorkoutContext)', () => {
    it('aggiorna durata in tempo reale al cambio modalità, movimenti, round e intervallo, blocca 0 movimenti e preserva legacy non salvato', () => {
      const legacyEmom: MetconResultLog = {
        title: 'EMOM Legacy 3×3',
        type: 'emom',
        movements: [
          { name: 'Air bike', repsOrDist: '12 cal', caloriesKcal: 12 },
          { name: 'Thruster', repsOrDist: '10 rip', weightKg: 30 },
          { name: 'Burpee', repsOrDist: '8 rip' }
        ],
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        targetRounds: 3,
        emomIntervalSec: 60,
        sensations: ''
      };

      const onApply = vi.fn();
      const onClose = vi.fn();
      renderWithProviders(
        <MetconWorkspaceModal
          isOpen={true}
          contextMode="executed"
          onClose={onClose}
          existingMetcon={legacyEmom}
          onUpdateActiveSessionMetcon={onApply}
        />
      );

      // All'apertura di un EMOM legacy privo di emomMode: fallback effettivo alternating_station e NON muta legacyEmom
      expect('emomMode' in legacyEmom).toBe(false);
      expect(screen.getByTestId('workspace-editor-emom-summary').textContent).toContain(
        '9 intervalli · 9 min totali'
      );

      // Cambio a Tutti i movimenti -> 3 intervalli, 3 min totali
      fireEvent.click(screen.getByRole('button', { name: /Tutti i movimenti/i }));
      expect(screen.getByTestId('workspace-editor-emom-summary').textContent).toContain(
        '3 intervalli · 3 min totali'
      );

      // Cambio intervallo a 45s -> 3 × 45s = 2 min 15 s (135s)
      fireEvent.change(screen.getByLabelText(/Frazione intervallo EMOM/i), {
        target: { value: '45' }
      });
      expect(screen.getByTestId('workspace-editor-emom-summary').textContent).toContain(
        '3 intervalli · 2 min 15 s totali'
      );

      // Cambio a A rotazione con 45s -> 3 × 3 × 45s = 6 min 45 s
      fireEvent.click(screen.getByRole('button', { name: /A rotazione/i }));
      expect(screen.getByTestId('workspace-editor-emom-summary').textContent).toContain(
        '9 intervalli · 6 min 45 s totali'
      );

      // Cambio numero rotazioni a 4 -> 3 × 4 × 45s = 9 min totali
      fireEvent.change(screen.getByLabelText(/Rotazioni complete EMOM/i), {
        target: { value: '4' }
      });
      expect(screen.getByTestId('workspace-editor-emom-summary').textContent).toContain(
        '12 intervalli · 9 min totali'
      );

      // Rimozione di un movimento -> 2 mov × 4 rotazioni = 8 intervalli · 6 min totali
      const removeButtons = screen.getAllByTitle('Rimuovi');
      fireEvent.click(removeButtons[0]);
      expect(screen.getByTestId('workspace-editor-emom-summary').textContent).toContain(
        '8 intervalli · 6 min totali'
      );

      // Rimozione di tutti i movimenti rimanenti -> pulsante Applica disabilitato
      while (screen.queryAllByTitle('Rimuovi').length > 0) {
        fireEvent.click(screen.getAllByTitle('Rimuovi')[0]);
      }
      const applyBtn = screen.getByRole('button', {
        name: /Applica alla sessione/i
      }) as HTMLButtonElement;
      expect(applyBtn.disabled).toBe(true);

      // Aggiunge 1 movimento dal database -> torna valido
      fireEvent.click(screen.getByTestId('workspace-editor-add-movement'));
      const picker = screen.getByRole('dialog', { name: /Aggiungi esercizio al Metcon/i });
      fireEvent.change(within(picker).getByPlaceholderText(/Cerca/i), {
        target: { value: 'Air bike' }
      });
      fireEvent.click(within(picker).getAllByRole('button', { name: /Air bike/i })[0]);
      expect(applyBtn.disabled).toBe(false);

      // Cambia a Tutti i movimenti e salva -> persiste emomMode='all_movements' e timeCapSec coerente (4 × 45 = 180s)
      fireEvent.click(screen.getByRole('button', { name: /Tutti i movimenti/i }));
      fireEvent.click(applyBtn);
      expect(onApply).toHaveBeenCalledTimes(1);
      const saved = onApply.mock.calls[0][0] as MetconResultLog;
      expect(saved.type).toBe('emom');
      expect(saved.emomMode).toBe('all_movements');
      expect(saved.emomIntervalSec).toBe(45);
      expect(saved.targetRounds).toBe(4);
      expect(saved.timeCapSec).toBe(180);
    });

    it('rimuove emomMode quando si converte un EMOM in AMRAP nel workspace', () => {
      const emomLog: MetconResultLog = {
        title: 'EMOM Da Convertire',
        type: 'emom',
        movements: [
          { name: 'Push-up', repsOrDist: '10 rip' },
          { name: 'Sit-up', repsOrDist: '12 rip' }
        ],
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        targetRounds: 3,
        emomIntervalSec: 60,
        emomMode: 'all_movements',
        sensations: ''
      };

      const onApply = vi.fn();
      renderWithProviders(
        <MetconWorkspaceModal
          isOpen={true}
          contextMode="executed"
          onClose={vi.fn()}
          existingMetcon={emomLog}
          onUpdateActiveSessionMetcon={onApply}
        />
      );

      fireEvent.change(screen.getByTestId('workspace-editor-protocol-select'), {
        target: { value: 'amrap' }
      });
      fireEvent.click(screen.getByRole('button', { name: /Applica alla sessione/i }));

      const applied = onApply.mock.calls[0][0] as MetconResultLog;
      expect(applied.type).toBe('amrap');
      expect('emomMode' in applied).toBe(false);
    });

    it('mostra in MetconSection la vista corretta per all_movements vs alternating_station', () => {
      const baseMovements = [
        { name: 'Air bike', repsOrDist: '12 cal', caloriesKcal: 12 },
        { name: 'Kettlebell swing', repsOrDist: '15 rip', weightKg: 24 },
        { name: 'Box jump', repsOrDist: '10 salti' }
      ];

      const allMovementsLog: MetconResultLog = {
        title: 'EMOM All Movements Test',
        type: 'emom',
        movements: baseMovements,
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        targetRounds: 3,
        emomIntervalSec: 60,
        emomMode: 'all_movements',
        sensations: ''
      };

      const { rerender } = render(
        <MetconSection
          metconLog={allMovementsLog}
          onUpdate={vi.fn()}
          onOpenCustomizer={vi.fn()}
        />
      );

      expect(screen.getByText(/Intervallo 1 di 3/i)).toBeTruthy();
      expect(screen.getByText(/TUTTI I MOVIMENTI \(INTERVALLO 1\/3\)/i)).toBeTruthy();
      expect(screen.queryByText(/Prossimo \(Intervallo/i)).toBeNull();

      const alternatingLog: MetconResultLog = {
        ...allMovementsLog,
        title: 'EMOM Alternating Test',
        emomMode: 'alternating_station'
      };
      rerender(
        <MetconSection
          metconLog={alternatingLog}
          onUpdate={vi.fn()}
          onOpenCustomizer={vi.fn()}
        />
      );

      expect(screen.getByText(/Intervallo 1 di 9/i)).toBeTruthy();
      expect(screen.getByText(/ESERCIZIO ATTIVO \(INTERVALLO 1\/9\)/i)).toBeTruthy();
      expect(screen.getByText(/Prossimo \(Intervallo 2\):/i)).toBeTruthy();
    });

    it('propaga emomMode attraverso WorkoutContext (applyMetconToRoutine -> startWorkout -> finishWorkout -> saveSessionAsRoutine -> duplicateRoutine)', () => {
      let ctxApi!: ReturnType<typeof useWorkout>;
      const Harness = () => {
        ctxApi = useWorkout();
        return null;
      };
      renderWithProviders(<Harness />);

      const targetRoutine = ctxApi.routines.find(r => !r.isRestDay)!;
      const allMovCfg: MetconConfig = {
        id: 'cfg_all_mov_e2e',
        title: "EMOM 3' All Movements",
        type: 'emom',
        durationSec: 180,
        targetRounds: 3,
        emomIntervalSec: 60,
        emomMode: 'all_movements',
        movements: [
          { name: 'Push-up', repsOrDist: '10 rip' },
          { name: 'Air Squat', repsOrDist: '15 rip' },
          { name: 'Sit-up', repsOrDist: '12 rip' }
        ],
        instructions: 'Tutti i movimenti in ogni minuto'
      };

      act(() => {
        ctxApi.applyMetconToRoutine(targetRoutine.id, allMovCfg);
      });
      expect(ctxApi.routines.find(r => r.id === targetRoutine.id)?.metcon?.emomMode).toBe(
        'all_movements'
      );

      act(() => {
        ctxApi.startWorkout(targetRoutine.id);
      });
      expect(ctxApi.activeSession?.metconLog?.emomMode).toBe('all_movements');
      expect(getEffectiveMetconTimeCapSec(ctxApi.activeSession!.metconLog!)).toBe(180);

      act(() => {
        ctxApi.updateActiveSession(prev => ({
          ...prev,
          metconLog: prev.metconLog
            ? {
                ...prev.metconLog,
                elapsedTimeSec: 180,
                executionStatus: 'completed',
                sensations: 'EMOM completato'
              }
            : undefined
        }));
      });

      act(() => {
        ctxApi.finishWorkout();
      });
      const savedSession = ctxApi.sessionLogs[0];
      expect(savedSession.metconLog?.emomMode).toBe('all_movements');

      let savedRoutine!: ReturnType<typeof ctxApi.saveSessionAsRoutine>;
      act(() => {
        savedRoutine = ctxApi.saveSessionAsRoutine(savedSession, {
          title: 'EMOM Salvato',
          dayKey: 'ven'
        });
      });
      expect(savedRoutine.metcon?.emomMode).toBe('all_movements');
      expect(savedRoutine.metcon?.durationSec).toBe(180);

      let duplicated!: ReturnType<typeof ctxApi.duplicateRoutine>;
      act(() => {
        duplicated = ctxApi.duplicateRoutine(savedRoutine.id);
      });
      expect(duplicated?.metcon?.emomMode).toBe('all_movements');
    });
  });

  describe('E. Compatibilità generale (AMRAP, For Time, Rounds Cap, Tabata, Preset/WOD storici)', () => {
    it('lascia invariati Tabata, AMRAP, For Time, Rounds Cap e i preset WOD storici (incluso Chelsea)', () => {
      expect(getTabataTotalDurationSec({ targetRounds: 8, timeCapSec: 240 })).toBe(240);
      const tabataWork = computeTabataSnapshot({ targetRounds: 8, timeCapSec: 240 }, 5);
      expect(tabataWork.phase).toBe('work');
      expect(tabataWork.phaseRemainingSec).toBe(15);

      const tabataRest = computeTabataSnapshot({ targetRounds: 8, timeCapSec: 240 }, 22);
      expect(tabataRest.phase).toBe('rest');
      expect(tabataRest.phaseRemainingSec).toBe(8);

      const amrapLog: MetconResultLog = {
        title: "AMRAP 10'",
        type: 'amrap',
        movements: [{ name: 'Push-up', repsOrDist: '10 rip' }],
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        timeCapSec: 600,
        sensations: ''
      };
      expect(getEffectiveMetconTimeCapSec(amrapLog)).toBe(600);

      const forTimeLog: MetconResultLog = {
        ...amrapLog,
        title: 'For Time',
        type: 'for_time',
        timeCapSec: 900,
        targetRounds: 5
      };
      expect(getEffectiveMetconTimeCapSec(forTimeLog)).toBe(900);

      const roundsCapLog: MetconResultLog = {
        ...amrapLog,
        title: 'Rounds Cap',
        type: 'rounds_cap',
        timeCapSec: 720,
        targetRounds: 4
      };
      expect(getEffectiveMetconTimeCapSec(roundsCapLog)).toBe(720);

      // CrossFit Chelsea (EMOM) dichiara esplicitamente emomMode='all_movements' e lo propaga nei mapper
      const chelsea = CROSSFIT_BENCHMARK_WODS.find(w => w.id === 'cf_chelsea');
      expect(chelsea).toBeDefined();
      expect(chelsea!.emomMode).toBe('all_movements');
      const chelseaCfg = toNavySealMetconConfig(chelsea!);
      const chelseaLog = toNavySealMetconResultLog(chelsea!);
      expect(chelseaCfg.emomMode).toBe('all_movements');
      expect(chelseaLog.emomMode).toBe('all_movements');

      // I WOD non-EMOM (es. Murph) restano invariati senza aggiungere emomMode
      const sealCfg = toNavySealMetconConfig(NAVY_SEAL_WORKOUTS[0]);
      const sealLog = toNavySealMetconResultLog(NAVY_SEAL_WORKOUTS[0]);
      expect('emomMode' in sealCfg).toBe(false);
      expect('emomMode' in sealLog).toBe(false);
    });
  });

  describe('F. M.1.1b.3.1 — Validità strutturale runtime e fallback legacy EMOM', () => {
    it('1 & 8. risolve un EMOM legacy valido senza emomMode come alternating_station senza mutare la sorgente né usare titolo/istruzioni', () => {
      const legacySnapshot: MetconResultLog = {
        title: 'All Movements Ignorato',
        type: 'emom',
        movements: [
          { name: 'Swing', repsOrDist: '12 rip' },
          { name: 'Push-up', repsOrDist: '10 rip' }
        ],
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        targetRounds: 4,
        emomIntervalSec: 60,
        instructions: 'All Movements nelle note',
        sensations: ''
      };
      const before = structuredClone(legacySnapshot);

      const res = resolveEmomTimingForRuntime(legacySnapshot);
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.value.effectiveMode).toBe('alternating_station');
        expect(res.value.isModeLegacyFallback).toBe(true);
        expect(res.value.totalIntervals).toBe(8);
        expect(res.value.totalDurationSec).toBe(480);
      }
      expect(legacySnapshot).toEqual(before);
      expect('emomMode' in legacySnapshot).toBe(false);
    });

    it('2 & 3. rifiuta EMOM con movements assente o lista vuota [] senza inventare 1 movimento', () => {
      const missingMovements = {
        title: 'EMOM senza movements',
        type: 'emom' as const,
        movements: undefined as unknown as MetconResultLog['movements'],
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        targetRounds: 3,
        emomIntervalSec: 60,
        sensations: ''
      };
      const resMissing = resolveEmomTimingForRuntime(missingMovements);
      expect(resMissing.ok).toBe(false);

      const emptyMovements: MetconResultLog = {
        ...missingMovements,
        title: 'EMOM lista vuota',
        movements: []
      };
      const resEmpty = resolveEmomTimingForRuntime(emptyMovements);
      expect(resEmpty.ok).toBe(false);
      expect(getMetconEmomTotalDurationSec(missingMovements)).toBeUndefined();
      expect(getMetconEmomTotalDurationSec(emptyMovements)).toBeUndefined();
    });

    it('4, 5 & 6. distingue targetRounds assente (legacy default 3) da targetRounds presente ma invalido (0, negativo, non intero)', () => {
      const legacyOmittedRounds: MetconResultLog = {
        title: 'EMOM Legacy senza targetRounds',
        type: 'emom',
        movements: [
          { name: 'Kettlebell Swing', repsOrDist: '12 rip' },
          { name: 'Burpee', repsOrDist: '10 rip' }
        ],
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        sensations: ''
      };
      const resLegacy = resolveEmomTimingForRuntime(legacyOmittedRounds);
      expect(resLegacy.ok).toBe(true);
      if (resLegacy.ok) {
        expect(resLegacy.value.targetRounds).toBe(3);
        expect(resLegacy.value.intervalSec).toBe(60);
        expect(resLegacy.value.effectiveMode).toBe('alternating_station');
        expect(resLegacy.value.totalIntervals).toBe(6);
        expect(resLegacy.value.totalDurationSec).toBe(360);
      }

      for (const badRounds of [0, -1, -3, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
        const invalidRoundsLog: MetconResultLog = {
          ...legacyOmittedRounds,
          targetRounds: badRounds
        };
        const resInvalid = resolveEmomTimingForRuntime(invalidRoundsLog);
        expect(resInvalid.ok, `targetRounds=${String(badRounds)} doveva fallire`).toBe(false);
        expect(getMetconEmomTotalDurationSec(invalidRoundsLog)).toBeUndefined();
      }
    });

    it('7. rifiuta emomMode sconosciuto invece di ricadere su alternating_station', () => {
      const unknownModeLog: MetconResultLog = {
        title: 'EMOM Mode Sconosciuto',
        type: 'emom',
        movements: [{ name: 'Swing', repsOrDist: '12 rip' }],
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        targetRounds: 3,
        emomIntervalSec: 60,
        emomMode: 'mystery_mode' as MetconEmomMode,
        sensations: ''
      };
      const res = resolveEmomTimingForRuntime(unknownModeLog);
      expect(res.ok).toBe(false);
      expect(getMetconEmomTotalDurationSec(unknownModeLog)).toBeUndefined();
    });

    it('9. renderizza MetconSection senza crash su configurazione EMOM non valida, blocca avvio timer e mostra recovery action', () => {
      const invalidEmom: MetconResultLog = {
        title: 'EMOM Corrotto',
        type: 'emom',
        movements: [],
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        targetRounds: 0,
        emomIntervalSec: 60,
        sensations: ''
      };
      const onUpdate = vi.fn();
      const onOpenCustomizer = vi.fn();

      render(
        <MetconSection
          metconLog={invalidEmom}
          onUpdate={onUpdate}
          onOpenCustomizer={onOpenCustomizer}
        />
      );

      expect(screen.getByTestId('emom-invalid-config-banner')).toBeTruthy();
      expect(screen.getAllByText(/Configurazione EMOM non valida/i).length).toBeGreaterThanOrEqual(1);
      expect(screen.queryByRole('button', { name: /Avvia Timer EMOM/i })).toBeNull();
      expect(screen.queryByText(/Intervallo 1 di/i)).toBeNull();

      fireEvent.click(screen.getByRole('button', { name: /Correggi configurazione/i }));
      expect(onOpenCustomizer).toHaveBeenCalledTimes(1);
      expect(onUpdate).not.toHaveBeenCalled();

      // Anche con movimenti presenti ma modalità sconosciuta
      cleanup();
      render(
        <MetconSection
          metconLog={{
            ...invalidEmom,
            movements: [{ name: 'Push-up', repsOrDist: '10 rip' }],
            targetRounds: 3,
            emomMode: 'unknown_mode' as MetconEmomMode
          }}
          onUpdate={onUpdate}
          onOpenCustomizer={onOpenCustomizer}
        />
      );
      expect(screen.getByTestId('emom-invalid-config-banner')).toBeTruthy();
      expect(screen.queryByRole('button', { name: /Avvia Timer EMOM/i })).toBeNull();
    });

    it('10. non inventa durata, cap o calorie per EMOM non valido e impedisce avvio timer persistente in WorkoutContext', () => {
      const nowMs = 1_797_415_200_000;
      const invalidEmomWithTimer: MetconResultLog = {
        title: 'EMOM Invalido con Timer',
        type: 'emom',
        movements: [],
        roundsCompleted: 2,
        partialReps: 0,
        elapsedTimeSec: 0,
        activeTimerStartedAt: nowMs - 60_000,
        targetRounds: 0,
        emomIntervalSec: 60,
        executionStatus: 'started',
        sensations: ''
      };

      expect(getMetconEmomTotalDurationSec(invalidEmomWithTimer)).toBeUndefined();
      expect(getEffectiveMetconTimeCapSec(invalidEmomWithTimer)).toBeUndefined();
      expect(resolveMetconElapsedSec(invalidEmomWithTimer, nowMs)).toBe(0);

      const sessionInvalidEmom: WorkoutSessionLog = {
        id: 'sess_invalid_emom',
        routineId: 'metcon_standalone',
        routineTitle: 'EMOM Invalido',
        date: '2026-12-16T10:00:00.000Z',
        startTime: nowMs,
        durationSec: 0,
        completed: false,
        exerciseLogs: [],
        totalActualRestSec: 0,
        averageRestSec: 0,
        restPeriods: [],
        metconLog: invalidEmomWithTimer
      };

      const kcalInvalid = calculateSessionCalories(
        sessionInvalidEmom,
        INITIAL_EXERCISE_VARIANTS,
        defaultFallbacks.userProfile
      );
      expect(kcalInvalid.metconKcal).toBe(0);
      expect(kcalInvalid.totalKcal).toBe(0);

      // Verifica che un EMOM legacy valido continui invece a calcolare durata e calorie correttamente
      const validLegacySession: WorkoutSessionLog = {
        ...sessionInvalidEmom,
        id: 'sess_valid_legacy_emom',
        metconLog: {
          title: 'EMOM Legacy Valido',
          type: 'emom',
          movements: [
            { name: 'Swing', repsOrDist: '12 rip', weightKg: 20 },
            { name: 'Push-up', repsOrDist: '10 rip' }
          ],
          roundsCompleted: 0,
          partialReps: 0,
          elapsedTimeSec: 360,
          executionStatus: 'completed',
          sensations: 'Ok'
        }
      };
      expect(getMetconEmomTotalDurationSec(validLegacySession.metconLog!)).toBe(360);
      const kcalValid = calculateSessionCalories(
        validLegacySession,
        INITIAL_EXERCISE_VARIANTS,
        defaultFallbacks.userProfile
      );
      expect(kcalValid.metconKcal).toBeGreaterThan(0);

      // Verifica che WorkoutContext.startMetconWorkout non avvii activeTimerStartedAt per EMOM non valido
      let ctxApi!: ReturnType<typeof useWorkout>;
      const Harness = () => {
        ctxApi = useWorkout();
        return null;
      };
      renderWithProviders(<Harness />);
      act(() => {
        ctxApi.startMetconWorkout(invalidEmomWithTimer);
      });
      expect(ctxApi.activeSession?.metconLog?.activeTimerStartedAt).toBeUndefined();
    });
  });
});
