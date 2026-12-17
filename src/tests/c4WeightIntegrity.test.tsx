// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '../context/ThemeContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { HeartRateProvider } from '../context/HeartRateContext';
import { VariantSelectorModal } from '../components/VariantSelectorModal';
import { ActiveWorkoutView } from '../components/ActiveWorkoutView';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { STORAGE_KEYS } from '../utils/storagePersistence';
import * as weightStats from '../utils/weightStats';
import type { BackupRestoreResult } from '../utils/backupService';
import {
  buildVariantPresentation,
  getVariantSummaryMetrics
} from '../utils/weightTrackingPresentation';
import type {
  CardioUserProfile,
  ExerciseVariantStats,
  WorkoutSessionLog
} from '../types/workout';

const DEFAULT_PROFILE: CardioUserProfile = {
  gender: 'uomo',
  weightKg: 75,
  heightCm: 175,
  age: 30
};

function renderWithProviders(ui: React.ReactElement) {
  return render(
    <ThemeProvider>
      <WorkoutProvider>
        <HeartRateProvider>{ui}</HeartRateProvider>
      </WorkoutProvider>
    </ThemeProvider>
  );
}

function makeSession(overrides: Partial<WorkoutSessionLog> = {}): WorkoutSessionLog {
  return {
    id: 'sess_1',
    routineId: 'r_test',
    routineTitle: 'Test Session',
    dayKey: 'lun',
    date: '2026-11-15T10:00:00.000Z',
    startTime: Date.parse('2026-11-15T10:00:00.000Z'),
    endTime: Date.parse('2026-11-15T10:45:00.000Z'),
    durationSec: 2700,
    completed: true,
    exerciseLogs: [],
    totalActualRestSec: 0,
    averageRestSec: 0,
    restPeriods: [],
    ...overrides
  };
}

describe('FASE C.4 — Integrità dati R-01 e coerenza cross-modulo R-02', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse('2026-11-20T12:00:00.000Z'));
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('D.1.1 — Backup legacy v0 preserva prsResetAt locale, riconcilia variantWeights e non riattiva PR pre-reset', () => {
    const resetTs = Date.parse('2026-11-10T00:00:00.000Z');
    const preTs = Date.parse('2026-11-02T10:00:00.000Z');
    const postTs = Date.parse('2026-11-15T10:00:00.000Z');
    const manualPostTs = Date.parse('2026-11-16T10:00:00.000Z');

    window.localStorage.setItem(STORAGE_KEYS.PRS_RESET_AT, JSON.stringify(resetTs));

    let workoutRef!: ReturnType<typeof useWorkout>;
    const importStatus: { ok?: boolean } = {};
    const Probe = () => {
      workoutRef = useWorkout();
      return (
        <div>
          <span data-testid="prs-reset-at">{String(workoutRef.prsResetAt)}</span>
          <span data-testid="squat-max">{workoutRef.variantWeights.back_squat?.maxWeightKg ?? 'none'}</span>
          <span data-testid="squat-last">{workoutRef.variantWeights.back_squat?.lastUsedWeightKg ?? 'none'}</span>
          <span data-testid="bench-max">{workoutRef.variantWeights.panca_piana?.maxWeightKg ?? 'none'}</span>
          <button
            type="button"
            onClick={() => {
              const raw = window.localStorage.getItem('__legacy_v0_payload__') || '';
              const prep = workoutRef.prepareBackupImport(raw);
              if (prep.ok) {
                const res = workoutRef.commitBackupImport(prep.payload);
                importStatus.ok = res.ok;
              }
            }}
          >
            Import Legacy
          </button>
        </div>
      );
    };

    renderWithProviders(<Probe />);

    const legacyV0Backup = {
      routines: [],
      variants: INITIAL_EXERCISE_VARIANTS,
      sessionLogs: [
        makeSession({
          id: 's_pre',
          date: '2026-11-02T10:00:00.000Z',
          startTime: preTs,
          endTime: preTs + 1800000,
          exerciseLogs: [
            {
              variantId: 'back_squat',
              variantName: 'Back squat',
              isFondamentale: true,
              sets: [{ setNumber: 1, targetWeight: 140, actualWeight: 140, targetReps: 5, actualReps: 5, completed: true }]
            },
            {
              variantId: 'panca_piana',
              variantName: 'Panca piana bilanciere',
              isFondamentale: true,
              sets: [{ setNumber: 1, targetWeight: 120, actualWeight: 120, targetReps: 5, actualReps: 5, completed: true }]
            }
          ]
        }),
        makeSession({
          id: 's_post',
          date: '2026-11-15T10:00:00.000Z',
          startTime: postTs,
          endTime: postTs + 1800000,
          exerciseLogs: [
            {
              variantId: 'back_squat',
              variantName: 'Back squat',
              isFondamentale: true,
              sets: [{ setNumber: 1, targetWeight: 75, actualWeight: 75, targetReps: 5, actualReps: 5, completed: true }]
            }
          ]
        })
      ],
      variantWeights: {
        back_squat: {
          variantId: 'back_squat',
          variantName: 'Back squat',
          maxWeightKg: 140,
          lastUsedWeightKg: 140,
          lastUsedReps: 5,
          lastTrainedDate: '2026-11-02T10:00:00.000Z',
          progressionStreak: 2,
          history: [
            {
              date: '2026-11-16T10:00:00.000Z',
              sets: [{ weight: 85, reps: 5, completed: true }],
              maxWeight: 85,
              volumeKg: 425,
              source: 'manual',
              timestampMs: manualPostTs
            },
            {
              date: '2026-11-02T10:00:00.000Z',
              sets: [{ weight: 140, reps: 5, completed: true }],
              maxWeight: 140,
              volumeKg: 700,
              source: 'legacy',
              timestampMs: preTs
            }
          ]
        },
        panca_piana: {
          variantId: 'panca_piana',
          variantName: 'Panca piana bilanciere',
          maxWeightKg: 120,
          lastUsedWeightKg: 120,
          lastUsedReps: 5,
          lastTrainedDate: '2026-11-02T10:00:00.000Z',
          progressionStreak: 1,
          history: [
            {
              date: '2026-11-02T10:00:00.000Z',
              sets: [{ weight: 120, reps: 5, completed: true }],
              maxWeight: 120,
              volumeKg: 600,
              source: 'legacy',
              timestampMs: preTs
            }
          ]
        }
      },
      activeProgression: null,
      exportedAt: '2026-11-18T10:00:00.000Z'
    };

    window.localStorage.setItem('__legacy_v0_payload__', JSON.stringify(legacyV0Backup));
    fireEvent.click(screen.getByText('Import Legacy'));

    expect(importStatus.ok).toBe(true);
    expect(screen.getByTestId('prs-reset-at')).toHaveTextContent(String(resetTs));
    expect(screen.getByTestId('squat-max')).toHaveTextContent('85');
    expect(screen.getByTestId('squat-last')).toHaveTextContent('85');
    expect(screen.getByTestId('bench-max')).toHaveTextContent('none');

    // Anche in localStorage i dati riconciliati sono salvati correttamente e lo storico pre-reset è conservato
    const persistedWeights = JSON.parse(
      window.localStorage.getItem(STORAGE_KEYS.VARIANT_WEIGHTS) || '{}'
    ) as Record<string, ExerciseVariantStats>;
    expect(persistedWeights.back_squat.maxWeightKg).toBe(85);
    expect(persistedWeights.back_squat.lastUsedWeightKg).toBe(85);
    expect(persistedWeights.back_squat.history.some(h => h.maxWeight === 140)).toBe(true);
    expect(persistedWeights.back_squat.history.some(h => h.maxWeight === 85 && h.source === 'manual')).toBe(true);
    expect(persistedWeights.panca_piana.maxWeightKg).toBeNull();
    expect(persistedWeights.panca_piana.history.some(h => h.maxWeight === 120)).toBe(true);
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEYS.PRS_RESET_AT) || 'null')).toBe(resetTs);
  });

  it('D.1.2 — Backup v1 con prsResetAt riconcilia variantWeights coerenti in React e localStorage', () => {
    const resetTs = Date.parse('2026-11-10T00:00:00.000Z');
    const preTs = Date.parse('2026-11-02T10:00:00.000Z');
    const postTs = Date.parse('2026-11-15T10:00:00.000Z');

    let workoutRef!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      workoutRef = useWorkout();
      return (
        <div>
          <span data-testid="squat-max">{workoutRef.variantWeights.back_squat?.maxWeightKg ?? 'none'}</span>
          <button
            type="button"
            onClick={() => {
              const exported = workoutRef.createBackupExport();
              if (!exported.ok) return;
              const v1 = JSON.parse(exported.json);
              v1.data.preferences.prsResetAt = resetTs;
              v1.data.sessionLogs = [
                makeSession({
                  id: 's_v1_pre',
                  date: '2026-11-02T10:00:00.000Z',
                  startTime: preTs,
                  endTime: preTs + 1800000,
                  exerciseLogs: [
                    {
                      variantId: 'back_squat',
                      variantName: 'Back squat',
                      isFondamentale: true,
                      sets: [{ setNumber: 1, targetWeight: 150, actualWeight: 150, targetReps: 5, actualReps: 5, completed: true }]
                    }
                  ]
                }),
                makeSession({
                  id: 's_v1_post',
                  date: '2026-11-15T10:00:00.000Z',
                  startTime: postTs,
                  endTime: postTs + 1800000,
                  exerciseLogs: [
                    {
                      variantId: 'back_squat',
                      variantName: 'Back squat',
                      isFondamentale: true,
                      sets: [{ setNumber: 1, targetWeight: 90, actualWeight: 90, targetReps: 5, actualReps: 5, completed: true }]
                    }
                  ]
                })
              ];
              // Aggregato volutamente sporco nel backup importato
              v1.data.variantWeights = {
                back_squat: {
                  variantId: 'back_squat',
                  variantName: 'Back squat',
                  maxWeightKg: 150,
                  lastUsedWeightKg: 150,
                  lastUsedReps: 5,
                  lastTrainedDate: '2026-11-02T10:00:00.000Z',
                  progressionStreak: 3,
                  history: []
                }
              };
              const prep = workoutRef.prepareBackupImport(JSON.stringify(v1));
              if (prep.ok) {
                workoutRef.commitBackupImport(prep.payload);
              }
            }}
          >
            Import V1 Dirty
          </button>
        </div>
      );
    };

    renderWithProviders(<Probe />);
    fireEvent.click(screen.getByText('Import V1 Dirty'));

    expect(screen.getByTestId('squat-max')).toHaveTextContent('90');
    const persisted = JSON.parse(window.localStorage.getItem(STORAGE_KEYS.VARIANT_WEIGHTS) || '{}');
    expect(persisted.back_squat.maxWeightKg).toBe(90);
    expect(persisted.back_squat.lastUsedWeightKg).toBe(90);
  });

  it('D.1.3 — Idratazione iniziale da localStorage riconcilia aggregati variantWeights obsoleti rispetto a prsResetAt', () => {
    const resetTs = Date.parse('2026-11-10T00:00:00.000Z');
    const preTs = Date.parse('2026-11-02T10:00:00.000Z');
    const postTs = Date.parse('2026-11-15T10:00:00.000Z');

    window.localStorage.setItem(STORAGE_KEYS.PRS_RESET_AT, JSON.stringify(resetTs));
    window.localStorage.setItem(
      STORAGE_KEYS.SESSION_LOGS,
      JSON.stringify([
        makeSession({
          id: 'hydr_pre',
          date: '2026-11-02T10:00:00.000Z',
          startTime: preTs,
          endTime: preTs + 1800000,
          exerciseLogs: [
            {
              variantId: 'back_squat',
              variantName: 'Back squat',
              isFondamentale: true,
              sets: [{ setNumber: 1, targetWeight: 130, actualWeight: 130, targetReps: 5, actualReps: 5, completed: true }]
            }
          ]
        }),
        makeSession({
          id: 'hydr_post',
          date: '2026-11-15T10:00:00.000Z',
          startTime: postTs,
          endTime: postTs + 1800000,
          exerciseLogs: [
            {
              variantId: 'back_squat',
              variantName: 'Back squat',
              isFondamentale: true,
              sets: [{ setNumber: 1, targetWeight: 80, actualWeight: 80, targetReps: 5, actualReps: 5, completed: true }]
            }
          ]
        })
      ])
    );
    window.localStorage.setItem(
      STORAGE_KEYS.VARIANT_WEIGHTS,
      JSON.stringify({
        back_squat: {
          variantId: 'back_squat',
          variantName: 'Back squat',
          maxWeightKg: 130,
          lastUsedWeightKg: 130,
          lastUsedReps: 5,
          lastTrainedDate: '2026-11-02T10:00:00.000Z',
          progressionStreak: 2,
          history: []
        }
      })
    );

    const Probe = () => {
      const workout = useWorkout();
      return (
        <div>
          <span data-testid="hydr-max">{workout.variantWeights.back_squat?.maxWeightKg ?? 'none'}</span>
          <span data-testid="hydr-last">{workout.variantWeights.back_squat?.lastUsedWeightKg ?? 'none'}</span>
        </div>
      );
    };

    renderWithProviders(<Probe />);
    expect(screen.getByTestId('hydr-max')).toHaveTextContent('80');
    expect(screen.getByTestId('hydr-last')).toHaveTextContent('80');
  });

  it('D.2 — buildVariantPresentation e getVariantSummaryMetrics ignorano aggregati obsoleti ma preservano isLegacyAggregateOnly', () => {
    const squat = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'back_squat')!;
    const resetTs = Date.parse('2026-11-10T00:00:00.000Z');
    const preTs = Date.parse('2026-11-02T10:00:00.000Z');
    const postTs = Date.parse('2026-11-15T10:00:00.000Z');

    const pollutedStats: ExerciseVariantStats = {
      variantId: 'back_squat',
      variantName: 'Back squat',
      maxWeightKg: 100,
      lastUsedWeightKg: 100,
      lastUsedReps: 5,
      lastTrainedDate: '2026-11-02T10:00:00.000Z',
      progressionStreak: 1,
      history: [
        {
          date: '2026-11-02T10:00:00.000Z',
          sets: [{ weight: 100, reps: 5, completed: true }],
          maxWeight: 100,
          volumeKg: 500,
          source: 'session',
          sessionId: 's_pre',
          timestampMs: preTs
        },
        {
          date: '2026-11-15T10:00:00.000Z',
          sets: [{ weight: 70, reps: 6, completed: true }],
          maxWeight: 70,
          volumeKg: 420,
          source: 'session',
          sessionId: 's_post',
          timestampMs: postTs
        }
      ]
    };

    const pres = buildVariantPresentation({
      variant: squat,
      stats: pollutedStats,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: resetTs,
      estimated1RM: 84
    });

    expect(pres.prWeightKg).toBe(70);
    expect(pres.lastWeightKg).toBe(70);
    expect(pres.lastReps).toBe(6);
    expect(pres.kpi1Value).toBe('70 kg');
    expect(pres.kpi2Value).toBe('70 kg');
    expect(pres.kpi2SubLabel).toBe('6 rip');
    expect(pres.kpi1Value).not.toContain('100');
    expect(pres.kpi2Value).not.toContain('100');

    const summary = getVariantSummaryMetrics({
      variant: squat,
      stats: pollutedStats,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: resetTs,
      estimated1RM: 84
    });
    expect(summary.prWeightKg).toBe(70);
    expect(summary.lastWeightKg).toBe(70);
    expect(summary.lastReps).toBe(6);
    expect(summary.prValueText).toBe('70 kg');
    expect(summary.prBadgeText).toBe('PR 70 kg');
    expect(summary.lastBadgeText).toBe('Ultimo 70 kg');

    // Caso separato: aggregato legacy senza history e senza reset
    const legacyAggStats: ExerciseVariantStats = {
      variantId: 'back_squat',
      variantName: 'Back squat',
      maxWeightKg: 65,
      lastUsedWeightKg: 60,
      lastUsedReps: 5,
      lastTrainedDate: '2026-10-01T10:00:00.000Z',
      progressionStreak: 0,
      history: []
    };

    const legacyPres = buildVariantPresentation({
      variant: squat,
      stats: legacyAggStats,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null,
      estimated1RM: 0
    });
    expect(legacyPres.isLegacyAggregateOnly).toBe(true);
    expect(legacyPres.prWeightKg).toBe(65);
    expect(legacyPres.lastWeightKg).toBe(60);
    expect(legacyPres.kpi1Value).toBe('65 kg');
    expect(legacyPres.kpi2Value).toBe('60 kg');

    const legacySummary = getVariantSummaryMetrics({
      variant: squat,
      stats: legacyAggStats,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null
    });
    expect(legacySummary.hasUsablePerformance).toBe(true);
    expect(legacySummary.prValueText).toBe('65 kg');
    expect(legacySummary.lastBadgeText).toBe('Ultimo 60 kg');
  });

  it('D.3 — VariantSelectorModal rispetta 0 kg, unità (kg/lato, cal, m), esclusione cardio dal corpo libero e prsResetAt', () => {
    const resetTs = Date.parse('2026-11-10T00:00:00.000Z');
    const preTs = Date.parse('2026-11-02T10:00:00.000Z');
    const postTs = Date.parse('2026-11-15T10:00:00.000Z');

    window.localStorage.setItem(STORAGE_KEYS.PRS_RESET_AT, JSON.stringify(resetTs));
    window.localStorage.setItem(
      STORAGE_KEYS.SESSION_LOGS,
      JSON.stringify([
        makeSession({
          id: 'sel_pre',
          date: '2026-11-02T10:00:00.000Z',
          startTime: preTs,
          endTime: preTs + 1800000,
          exerciseLogs: [
            {
              variantId: 'military_press',
              variantName: 'Military press',
              isFondamentale: true,
              sets: [{ setNumber: 1, targetWeight: 60, actualWeight: 60, targetReps: 5, actualReps: 5, completed: true }]
            }
          ]
        }),
        makeSession({
          id: 'sel_post',
          date: '2026-11-15T10:00:00.000Z',
          startTime: postTs,
          endTime: postTs + 1800000,
          exerciseLogs: [
            {
              variantId: 'back_squat',
              variantName: 'Back squat',
              isFondamentale: true,
              sets: [{ setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 8, actualReps: 8, completed: true }]
            },
            {
              variantId: 'trazioni_sbarra',
              variantName: 'Trazioni alla sbarra',
              isFondamentale: true,
              sets: [{ setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 8, actualReps: 8, completed: true }]
            },
            {
              variantId: 'panca_manubri',
              variantName: 'Panca piana con manubri',
              isFondamentale: true,
              sets: [{ setNumber: 1, targetWeight: 24, actualWeight: 24, targetReps: 8, actualReps: 8, completed: true }]
            },
            {
              variantId: 'air_bike',
              variantName: 'Air bike (Echo / Assault Bike)',
              isFondamentale: false,
              sets: [{ setNumber: 1, targetWeight: 25, actualWeight: 25, targetReps: 1, actualReps: 1, completed: true }]
            },
            {
              variantId: 'vogatore_metcon',
              variantName: 'Vogatore Concept2 (RowErg)',
              isFondamentale: false,
              sets: [{ setNumber: 1, targetWeight: 500, actualWeight: 500, targetReps: 1, actualReps: 1, completed: true }]
            },
            {
              variantId: 'shuttle_run_metcon',
              variantName: 'Corsa a navetta (Shuttle run 10m sprint)',
              isFondamentale: false,
              sets: [{ setNumber: 1, targetWeight: 18, actualWeight: 18, targetReps: 1, actualReps: 1, completed: true }]
            }
          ]
        })
      ])
    );

    renderWithProviders(
      <VariantSelectorModal
        currentVariantId=""
        pattern=""
        isOpen={true}
        mode="add_standalone"
        onClose={() => {}}
        onSelect={() => {}}
      />
    );

    const findRowButton = (name: string) =>
      screen
        .getAllByRole('button')
        .find(btn => btn.textContent?.includes(name) && !btn.getAttribute('key') && btn.className.includes('w-full text-left'))!;

    const squatRow = findRowButton('Back squat');
    expect(within(squatRow).getByText('Ultimo 0 kg')).toBeInTheDocument();
    expect(within(squatRow).getByText('PR 0 kg')).toBeInTheDocument();

    const pullupRow = findRowButton('Trazioni alla sbarra');
    expect(within(pullupRow).getAllByText('Zavorra 0 kg')).toHaveLength(2);
    expect(within(pullupRow).getByText(/~71\.3kg/)).toBeInTheDocument();

    const dbBenchRow = findRowButton('Panca piana con manubri');
    expect(within(dbBenchRow).getByText('Ultimo 24 kg/lato')).toBeInTheDocument();
    expect(within(dbBenchRow).getByText('PR 24 kg/lato')).toBeInTheDocument();

    const airBikeRow = findRowButton('Air bike (Echo / Assault Bike)');
    expect(within(airBikeRow).getByText('Ultimo 25 cal')).toBeInTheDocument();
    expect(within(airBikeRow).getByText('PR 25 cal')).toBeInTheDocument();

    const rowerRow = findRowButton('Vogatore Concept2 (RowErg)');
    expect(within(rowerRow).getByText('Ultimo 500 m')).toBeInTheDocument();
    expect(within(rowerRow).getByText('PR 500 m')).toBeInTheDocument();

    const shuttleRow = findRowButton('Corsa a navetta (Shuttle run 10m sprint)');
    expect(within(shuttleRow).getByText('Ultimo 18 m')).toBeInTheDocument();
    expect(within(shuttleRow).getByText('PR 18 m')).toBeInTheDocument();
    expect(within(shuttleRow).queryByText(/~75kg/)).not.toBeInTheDocument();
    expect(within(shuttleRow).queryByText(/100%/)).not.toBeInTheDocument();

    const militaryRow = findRowButton('Military press');
    expect(within(militaryRow).queryByText(/PR /i)).not.toBeInTheDocument();
    expect(within(militaryRow).queryByText(/Ultimo /i)).not.toBeInTheDocument();

    // Filtro Corpo libero esclude il cardio a corpo libero (shuttle_run_metcon)
    fireEvent.click(screen.getByRole('button', { name: /Corpo libero \(/i }));
    expect(screen.getByText('Trazioni alla sbarra')).toBeInTheDocument();
    expect(screen.queryByText('Corsa a navetta (Shuttle run 10m sprint)')).not.toBeInTheDocument();
  });

  it('D.4 — ActiveWorkoutView header standalone mostra PR 0 kg, unità corrette, nessun C.L. su cardio e PR -- post-reset', () => {
    const resetTs = Date.parse('2026-11-10T00:00:00.000Z');
    const preTs = Date.parse('2026-11-02T10:00:00.000Z');
    const postTs = Date.parse('2026-11-15T10:00:00.000Z');

    window.localStorage.setItem(STORAGE_KEYS.PRS_RESET_AT, JSON.stringify(resetTs));
    window.localStorage.setItem(
      STORAGE_KEYS.SESSION_LOGS,
      JSON.stringify([
        makeSession({
          id: 'act_pre',
          date: '2026-11-02T10:00:00.000Z',
          startTime: preTs,
          endTime: preTs + 1800000,
          exerciseLogs: [
            {
              variantId: 'military_press',
              variantName: 'Military press',
              isFondamentale: true,
              sets: [{ setNumber: 1, targetWeight: 60, actualWeight: 60, targetReps: 5, actualReps: 5, completed: true }]
            }
          ]
        }),
        makeSession({
          id: 'act_post',
          date: '2026-11-15T10:00:00.000Z',
          startTime: postTs,
          endTime: postTs + 1800000,
          exerciseLogs: [
            {
              variantId: 'back_squat',
              variantName: 'Back squat',
              isFondamentale: true,
              sets: [{ setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 5, actualReps: 5, completed: true }]
            },
            {
              variantId: 'panca_manubri',
              variantName: 'Panca piana con manubri',
              isFondamentale: true,
              sets: [{ setNumber: 1, targetWeight: 24, actualWeight: 24, targetReps: 8, actualReps: 8, completed: true }]
            },
            {
              variantId: 'air_bike',
              variantName: 'Air bike (Echo / Assault Bike)',
              isFondamentale: false,
              sets: [{ setNumber: 1, targetWeight: 25, actualWeight: 25, targetReps: 1, actualReps: 1, completed: true }]
            },
            {
              variantId: 'vogatore_metcon',
              variantName: 'Vogatore Concept2 (RowErg)',
              isFondamentale: false,
              sets: [{ setNumber: 1, targetWeight: 500, actualWeight: 500, targetReps: 1, actualReps: 1, completed: true }]
            },
            {
              variantId: 'shuttle_run_metcon',
              variantName: 'Corsa a navetta (Shuttle run 10m sprint)',
              isFondamentale: false,
              sets: [{ setNumber: 1, targetWeight: 18, actualWeight: 18, targetReps: 1, actualReps: 1, completed: true }]
            }
          ]
        })
      ])
    );

    const activeSession: WorkoutSessionLog = {
      id: 'live_c4_test',
      routineId: 'custom_empty',
      routineTitle: 'Test Header Standalone',
      dayKey: 'lun',
      date: '2026-11-20T12:00:00.000Z',
      startTime: Date.parse('2026-11-20T12:00:00.000Z'),
      durationSec: 0,
      completed: false,
      exerciseLogs: [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          isStandalone: true,
          sets: [{ setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 5, actualReps: 5, completed: false }]
        },
        {
          variantId: 'panca_manubri',
          variantName: 'Panca piana con manubri',
          isFondamentale: true,
          isStandalone: true,
          sets: [{ setNumber: 1, targetWeight: 24, actualWeight: 24, targetReps: 8, actualReps: 8, completed: false }]
        },
        {
          variantId: 'air_bike',
          variantName: 'Air bike (Echo / Assault Bike)',
          isFondamentale: false,
          isStandalone: true,
          sets: [{ setNumber: 1, targetWeight: 25, actualWeight: 25, targetReps: 1, actualReps: 1, completed: false }]
        },
        {
          variantId: 'vogatore_metcon',
          variantName: 'Vogatore Concept2 (RowErg)',
          isFondamentale: false,
          isStandalone: true,
          sets: [{ setNumber: 1, targetWeight: 500, actualWeight: 500, targetReps: 1, actualReps: 1, completed: false }]
        },
        {
          variantId: 'shuttle_run_metcon',
          variantName: 'Corsa a navetta (Shuttle run 10m sprint)',
          isFondamentale: false,
          isStandalone: true,
          sets: [{ setNumber: 1, targetWeight: 18, actualWeight: 18, targetReps: 1, actualReps: 1, completed: false }]
        },
        {
          variantId: 'military_press',
          variantName: 'Military press',
          isFondamentale: true,
          isStandalone: true,
          sets: [{ setNumber: 1, targetWeight: 40, actualWeight: 40, targetReps: 5, actualReps: 5, completed: false }]
        }
      ],
      totalActualRestSec: 0,
      averageRestSec: 0,
      restPeriods: []
    };

    window.localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION, JSON.stringify(activeSession));

    renderWithProviders(<ActiveWorkoutView />);

    // 1. Back squat a 0 kg -> PR 0 kg
    expect(screen.getByText('PR 0 kg')).toBeInTheDocument();

    const clickStandaloneTab = (name: RegExp) => {
      const buttons = screen.getAllByRole('button', { name });
      fireEvent.click(buttons[0]);
    };

    // 2. Panca piana con manubri -> PR 24 kg/lato + label Carico (kg/lato)
    clickStandaloneTab(/Panca piana con manubri/i);
    expect(screen.getByText('PR 24 kg/lato')).toBeInTheDocument();
    expect(screen.getByText('Carico (kg/lato)')).toBeInTheDocument();

    // 3. Air bike -> PR 25 cal + label Calorie (cal)
    clickStandaloneTab(/Air bike/i);
    expect(screen.getByText('PR 25 cal')).toBeInTheDocument();
    expect(screen.getByText('Calorie (cal)')).toBeInTheDocument();

    // 4. Vogatore -> PR 500 m + label Distanza (m)
    clickStandaloneTab(/Vogatore Concept2/i);
    expect(screen.getByText('PR 500 m')).toBeInTheDocument();
    expect(screen.getByText('Distanza (m)')).toBeInTheDocument();

    // 5. Shuttle run cardio -> PR 18 m + label Distanza (m) e NESSUN C.L. ~75 kg
    clickStandaloneTab(/Corsa a navetta/i);
    expect(screen.getByText('PR 18 m')).toBeInTheDocument();
    expect(screen.getByText('Distanza (m)')).toBeInTheDocument();
    expect(screen.queryByText(/C\.L\. ~75/)).not.toBeInTheDocument();

    // 6. Military press solo pre-reset -> PR --
    clickStandaloneTab(/Military press/i);
    expect(screen.getByText('PR --')).toBeInTheDocument();
  });
});

describe('FASE C.4.1 — Atomicità riconciliazione variantWeights durante Backup Restore', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse('2026-11-20T12:00:00.000Z'));
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('A & D & E — Backup v0 con reset locale: persiste variantWeights già riconciliati e record manuali nella prima transazione senza seconda scrittura', () => {
    const resetTs = Date.parse('2026-11-10T00:00:00.000Z');
    const preTs = Date.parse('2026-11-02T10:00:00.000Z');
    const postTs = Date.parse('2026-11-15T10:00:00.000Z');
    const manualPreTs = Date.parse('2026-11-04T10:00:00.000Z');
    const manualPostTs = Date.parse('2026-11-16T10:00:00.000Z');

    window.localStorage.setItem(STORAGE_KEYS.PRS_RESET_AT, JSON.stringify(resetTs));

    let workoutRef!: ReturnType<typeof useWorkout>;
    let lastRestore!: BackupRestoreResult;
    const Probe = () => {
      workoutRef = useWorkout();
      return <span data-testid="prs-reset">{String(workoutRef.prsResetAt)}</span>;
    };

    renderWithProviders(<Probe />);

    const legacyV0Payload = JSON.stringify({
      routines: [],
      variants: INITIAL_EXERCISE_VARIANTS,
      sessionLogs: [
        makeSession({
          id: 'v0_pre',
          date: '2026-11-02T10:00:00.000Z',
          startTime: preTs,
          endTime: preTs + 1800000,
          exerciseLogs: [
            {
              variantId: 'back_squat',
              variantName: 'Back squat',
              isFondamentale: true,
              sets: [{ setNumber: 1, targetWeight: 160, actualWeight: 160, targetReps: 5, actualReps: 5, completed: true }]
            }
          ]
        }),
        makeSession({
          id: 'v0_post',
          date: '2026-11-15T10:00:00.000Z',
          startTime: postTs,
          endTime: postTs + 1800000,
          exerciseLogs: [
            {
              variantId: 'back_squat',
              variantName: 'Back squat',
              isFondamentale: true,
              sets: [{ setNumber: 1, targetWeight: 82.5, actualWeight: 82.5, targetReps: 5, actualReps: 5, completed: true }]
            }
          ]
        })
      ],
      variantWeights: {
        back_squat: {
          variantId: 'back_squat',
          variantName: 'Back squat',
          maxWeightKg: 160,
          lastUsedWeightKg: 160,
          lastUsedReps: 5,
          lastTrainedDate: '2026-11-02T10:00:00.000Z',
          progressionStreak: 3,
          history: [
            {
              date: '2026-11-16T10:00:00.000Z',
              sets: [{ weight: 92.5, reps: 4, completed: true }],
              maxWeight: 92.5,
              volumeKg: 370,
              source: 'manual',
              timestampMs: manualPostTs
            },
            {
              date: '2026-11-04T10:00:00.000Z',
              sets: [{ weight: 155, reps: 3, completed: true }],
              maxWeight: 155,
              volumeKg: 465,
              source: 'manual',
              timestampMs: manualPreTs
            }
          ]
        }
      },
      activeProgression: null,
      exportedAt: '2026-11-18T10:00:00.000Z'
    });

    const prep = workoutRef.prepareBackupImport(legacyV0Payload);
    expect(prep.ok).toBe(true);
    if (!prep.ok) return;

    const variantWeightsWrites: string[] = [];
    const prsResetWrites: string[] = [];
    const origSetItem = Storage.prototype.setItem;
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string
    ) {
      if (key === STORAGE_KEYS.VARIANT_WEIGHTS) {
        variantWeightsWrites.push(value);
      }
      if (key === STORAGE_KEYS.PRS_RESET_AT) {
        prsResetWrites.push(value);
      }
      return origSetItem.call(this, key, value);
    });

    act(() => {
      lastRestore = workoutRef.commitBackupImport(prep.payload);
    });
    expect(lastRestore.ok).toBe(true);
    expect(setItemSpy).toHaveBeenCalled();

    // Una sola scrittura di VARIANT_WEIGHTS (dentro la transazione) — nessuna seconda scrittura autonoma né da useEffect
    expect(variantWeightsWrites).toHaveLength(1);
    const writtenInTx = JSON.parse(variantWeightsWrites[0]) as Record<string, ExerciseVariantStats>;
    expect(writtenInTx.back_squat.maxWeightKg).toBe(92.5);
    expect(writtenInTx.back_squat.lastUsedWeightKg).toBe(92.5);
    expect(writtenInTx.back_squat.lastUsedReps).toBe(4);
    expect(writtenInTx.back_squat.progressionStreak).toBe(1);
    // Record manuali validi (post e pre-reset conservati nello storico) preservati già nella scrittura transazionale
    expect(writtenInTx.back_squat.history.some(h => h.source === 'manual' && h.maxWeight === 92.5)).toBe(true);
    expect(writtenInTx.back_squat.history.some(h => h.source === 'manual' && h.maxWeight === 155)).toBe(true);

    // Reset locale preservato e mai sovrascritto
    expect(prsResetWrites).toHaveLength(0);
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEYS.PRS_RESET_AT) || 'null')).toBe(resetTs);
    expect(screen.getByTestId('prs-reset')).toHaveTextContent(String(resetTs));

    // Coerenza esatta tra localStorage e stato React
    expect(workoutRef.variantWeights.back_squat.maxWeightKg).toBe(92.5);
    expect(
      JSON.parse(window.localStorage.getItem(STORAGE_KEYS.VARIANT_WEIGHTS) || '{}').back_squat.maxWeightKg
    ).toBe(92.5);
  });

  it('B & D — Backup v1: usa prsResetAt del backup, riconcilia prima della transazione ed esegue una sola scrittura VARIANT_WEIGHTS', () => {
    const resetTs = Date.parse('2026-11-10T00:00:00.000Z');
    const preTs = Date.parse('2026-11-02T10:00:00.000Z');
    const postTs = Date.parse('2026-11-15T10:00:00.000Z');

    let workoutRef!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      workoutRef = useWorkout();
      return <span data-testid="v1-reset">{String(workoutRef.prsResetAt)}</span>;
    };

    renderWithProviders(<Probe />);

    const exp = workoutRef.createBackupExport();
    expect(exp.ok).toBe(true);
    if (!exp.ok) return;

    const v1 = JSON.parse(exp.json);
    v1.data.preferences.prsResetAt = resetTs;
    v1.data.sessionLogs = [
      makeSession({
        id: 'v1_pre',
        date: '2026-11-02T10:00:00.000Z',
        startTime: preTs,
        endTime: preTs + 1800000,
        exerciseLogs: [
          {
            variantId: 'back_squat',
            variantName: 'Back squat',
            isFondamentale: true,
            sets: [{ setNumber: 1, targetWeight: 170, actualWeight: 170, targetReps: 5, actualReps: 5, completed: true }]
          }
        ]
      }),
      makeSession({
        id: 'v1_post',
        date: '2026-11-15T10:00:00.000Z',
        startTime: postTs,
        endTime: postTs + 1800000,
        exerciseLogs: [
          {
            variantId: 'back_squat',
            variantName: 'Back squat',
            isFondamentale: true,
            sets: [{ setNumber: 1, targetWeight: 95, actualWeight: 95, targetReps: 5, actualReps: 5, completed: true }]
          }
        ]
      })
    ];
    v1.data.variantWeights = {
      back_squat: {
        variantId: 'back_squat',
        variantName: 'Back squat',
        maxWeightKg: 170,
        lastUsedWeightKg: 170,
        lastUsedReps: 5,
        lastTrainedDate: '2026-11-02T10:00:00.000Z',
        progressionStreak: 4,
        history: []
      }
    };

    const prep = workoutRef.prepareBackupImport(JSON.stringify(v1));
    expect(prep.ok).toBe(true);
    if (!prep.ok) return;

    const variantWeightsWrites: string[] = [];
    const origSetItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string
    ) {
      if (key === STORAGE_KEYS.VARIANT_WEIGHTS) {
        variantWeightsWrites.push(value);
      }
      return origSetItem.call(this, key, value);
    });

    let commitRes!: BackupRestoreResult;
    act(() => {
      commitRes = workoutRef.commitBackupImport(prep.payload);
    });
    expect(commitRes.ok).toBe(true);

    // Una sola scrittura: contiene già 95 kg (riconciliato), mai 170 kg (sporco dal backup)
    expect(variantWeightsWrites).toHaveLength(1);
    const writtenInTx = JSON.parse(variantWeightsWrites[0]) as Record<string, ExerciseVariantStats>;
    expect(writtenInTx.back_squat.maxWeightKg).toBe(95);
    expect(writtenInTx.back_squat.lastUsedWeightKg).toBe(95);
    expect(writtenInTx.back_squat.progressionStreak).toBe(1);
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEYS.PRS_RESET_AT) || 'null')).toBe(resetTs);
    expect(screen.getByTestId('v1-reset')).toHaveTextContent(String(resetTs));
    expect(workoutRef.variantWeights.back_squat.maxWeightKg).toBe(95);
  });

  it('C — Fallimento di applyStorageTransaction: rollback localStorage, nessuna modifica React e nessuna scrittura successiva di variantWeights', () => {
    const initialStats: Record<string, ExerciseVariantStats> = {
      panca_piana: {
        variantId: 'panca_piana',
        variantName: 'Panca piana bilanciere',
        maxWeightKg: 100,
        lastUsedWeightKg: 100,
        lastUsedReps: 5,
        lastTrainedDate: '2026-11-12T10:00:00.000Z',
        progressionStreak: 1,
        history: [
          {
            date: '2026-11-12T10:00:00.000Z',
            sets: [{ weight: 100, reps: 5, completed: true }],
            maxWeight: 100,
            volumeKg: 500,
            source: 'manual',
            timestampMs: Date.parse('2026-11-12T10:00:00.000Z')
          }
        ]
      }
    };
    window.localStorage.setItem(STORAGE_KEYS.VARIANT_WEIGHTS, JSON.stringify(initialStats));

    let workoutRef!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      workoutRef = useWorkout();
      return (
        <div>
          <span data-testid="bench-kg">{workoutRef.variantWeights.panca_piana?.maxWeightKg ?? 'none'}</span>
          <span data-testid="squat-kg">{workoutRef.variantWeights.back_squat?.maxWeightKg ?? 'none'}</span>
          <span data-testid="sess-count">{workoutRef.sessionLogs.length}</span>
          <span data-testid="warn">{workoutRef.storageWarning || 'none'}</span>
        </div>
      );
    };

    renderWithProviders(<Probe />);
    expect(screen.getByTestId('bench-kg')).toHaveTextContent('100');

    const exp = workoutRef.createBackupExport();
    expect(exp.ok).toBe(true);
    if (!exp.ok) return;

    const incoming = JSON.parse(exp.json);
    incoming.data.userProfile.weightKg = 88;
    incoming.data.sessionLogs = [
      makeSession({
        id: 'fail_tx_sess',
        date: '2026-11-18T10:00:00.000Z',
        startTime: Date.parse('2026-11-18T10:00:00.000Z'),
        endTime: Date.parse('2026-11-18T10:30:00.000Z'),
        exerciseLogs: [
          {
            variantId: 'back_squat',
            variantName: 'Back squat',
            isFondamentale: true,
            sets: [{ setNumber: 1, targetWeight: 115, actualWeight: 115, targetReps: 5, actualReps: 5, completed: true }]
          }
        ]
      })
    ];
    incoming.data.variantWeights = {
      back_squat: {
        variantId: 'back_squat',
        variantName: 'Back squat',
        maxWeightKg: 140,
        lastUsedWeightKg: 140,
        lastUsedReps: 5,
        lastTrainedDate: '2026-11-18T10:00:00.000Z',
        progressionStreak: 1,
        history: [
          {
            date: '2026-11-17T10:00:00.000Z',
            sets: [{ weight: 140, reps: 5, completed: true }],
            maxWeight: 140,
            volumeKg: 700,
            source: 'session',
            sessionId: 'orphan_deleted_sess',
            timestampMs: Date.parse('2026-11-17T10:00:00.000Z')
          }
        ]
      }
    };

    const prep = workoutRef.prepareBackupImport(JSON.stringify(incoming));
    expect(prep.ok).toBe(true);
    if (!prep.ok) return;

    // Simula fallimento su SESSION_LOGS (dopo VARIANT_WEIGHTS nella transazione) per verificare rollback e assenza scritture successive
    const weightsWritesDuringAndAfter: string[] = [];
    const origSetItem = Storage.prototype.setItem;
    let shouldFailSessionLogs = true;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string
    ) {
      if (key === STORAGE_KEYS.SESSION_LOGS && shouldFailSessionLogs) {
        shouldFailSessionLogs = false;
        const err = new Error('Quota exceeded');
        err.name = 'QuotaExceededError';
        throw err;
      }
      if (key === STORAGE_KEYS.VARIANT_WEIGHTS) {
        weightsWritesDuringAndAfter.push(value);
      }
      return origSetItem.call(this, key, value);
    });

    let commitRes!: BackupRestoreResult;
    act(() => {
      commitRes = workoutRef.commitBackupImport(prep.payload);
    });
    expect(commitRes.ok).toBe(false);
    if (!commitRes.ok) {
      expect(commitRes.rolledBack).toBe(true);
    }

    // 1 scrittura forward nella transazione (già riconciliata a 115 kg) + 1 scrittura di rollback ai 100 kg iniziali; nessuna 3ª scrittura di recupero
    expect(weightsWritesDuringAndAfter).toHaveLength(2);
    expect(JSON.parse(weightsWritesDuringAndAfter[0]).back_squat.maxWeightKg).toBe(115);
    expect(JSON.parse(weightsWritesDuringAndAfter[1]).panca_piana.maxWeightKg).toBe(100);

    // localStorage e React invariati rispetto allo stato precedente
    const persisted = JSON.parse(window.localStorage.getItem(STORAGE_KEYS.VARIANT_WEIGHTS) || '{}');
    expect(persisted.panca_piana?.maxWeightKg).toBe(100);
    expect(persisted.back_squat).toBeUndefined();
    expect(screen.getByTestId('bench-kg')).toHaveTextContent('100');
    expect(screen.getByTestId('squat-kg')).toHaveTextContent('none');
    expect(screen.getByTestId('sess-count')).toHaveTextContent('0');
    expect(workoutRef.userProfile.weightKg).toBe(75);
    expect(screen.getByTestId('warn')).not.toHaveTextContent('none');
  });

  it('C.2 — Errore durante la riconciliazione preventiva: la transazione non viene applicata', () => {
    let workoutRef!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      workoutRef = useWorkout();
      return <span data-testid="sess-count-pre">{workoutRef.sessionLogs.length}</span>;
    };

    renderWithProviders(<Probe />);

    const exp = workoutRef.createBackupExport();
    expect(exp.ok).toBe(true);
    if (!exp.ok) return;
    const prep = workoutRef.prepareBackupImport(exp.json);
    expect(prep.ok).toBe(true);
    if (!prep.ok) return;

    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
    vi.spyOn(weightStats, 'rebuildVariantWeightsFromHistory').mockImplementationOnce(() => {
      throw new Error('Synthetic rebuild failure');
    });

    let commitRes!: BackupRestoreResult;
    act(() => {
      commitRes = workoutRef.commitBackupImport(prep.payload);
    });
    expect(commitRes.ok).toBe(false);
    expect(setItemSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId('sess-count-pre')).toHaveTextContent('0');
  });
});

