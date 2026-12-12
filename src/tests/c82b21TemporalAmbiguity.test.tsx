// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '../context/ThemeContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { HeartRateProvider } from '../context/HeartRateContext';
import { WeightTrackingView } from '../components/WeightTrackingView';
import { WorkoutHistoryView } from '../components/WorkoutHistoryView';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { buildExerciseSemanticSnapshot, buildManualSemanticSnapshot } from '../utils/semanticSnapshot';
import { DEFAULT_USER_PROFILE } from '../utils/calorieCalculator';
import { STORAGE_KEYS } from '../utils/storagePersistence';
import { buildWorkoutPdfReportData, generateWorkoutStatisticsPdf } from '../utils/pdfExport';
import {
  buildVariantPresentation,
  getVariantSummaryMetrics
} from '../utils/weightTrackingPresentation';
import {
  getLatestCompletedWeightFromSessions,
  reconcileActiveProgressionAfterSessionDelete
} from '../utils/weightStats';
import {
  compareTemporalIdentityDesc,
  formatLocalDateNumeric,
  formatLocalDateShort,
  getHistoryEntryTimestampMs,
  getLocalDayOrdinal,
  getSessionTimestampMs,
  isTemporalPointInTimeWindow,
  parseTemporalString,
  parseValidTimestampMs,
  resolveHistoryEntryTemporalPoint,
  resolveSessionTemporalPoint,
  resolveTimeWindowStartMs
} from '../utils/temporal';
import type {
  ActiveProgressionPlan,
  CardioUserProfile,
  ExerciseLogItem,
  ExerciseVariantStats,
  SetEntry,
  VariantWeightHistoryEntry,
  WorkoutSessionLog
} from '../types/workout';

const pdfMocks = vi.hoisted(() => ({
  textCalls: [] as string[],
  canvasTextCalls: [] as string[],
  savedFiles: [] as string[]
}));

vi.mock('jspdf', () => {
  class MockJsPdf {
    internal = {
      pageSize: { getWidth: () => 210, getHeight: () => 297 },
      pages: []
    };
    setFillColor = vi.fn();
    setDrawColor = vi.fn();
    roundedRect = vi.fn();
    rect = vi.fn();
    line = vi.fn();
    setFont = vi.fn();
    setFontSize = vi.fn();
    setTextColor = vi.fn();
    text = vi.fn((content: string | string[]) => {
      if (Array.isArray(content)) {
        pdfMocks.textCalls.push(content.join(' '));
      } else {
        pdfMocks.textCalls.push(String(content));
      }
    });
    addPage = vi.fn();
    addImage = vi.fn();
    getNumberOfPages = vi.fn(() => 1);
    setPage = vi.fn();
    save = vi.fn((fileName: string) => {
      pdfMocks.savedFiles.push(fileName);
    });
  }
  return { jsPDF: MockJsPdf };
});

const PROFILE: CardioUserProfile = {
  ...DEFAULT_USER_PROFILE,
  gender: 'uomo',
  weightKg: 75,
  heightCm: 175,
  age: 30
};

const BASE_NOW = new Date(2026, 11, 8, 15, 0, 0, 0).getTime();

function withS1Snapshot(item: ExerciseLogItem): ExerciseLogItem {
  return {
    ...item,
    semanticSnapshot: buildExerciseSemanticSnapshot({
      item,
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: PROFILE
    })
  };
}

function makeCompletedSets(
  count: number,
  weight: number | null,
  reps: number | null
): SetEntry[] {
  return Array.from({ length: count }, (_, idx) => ({
    setNumber: idx + 1,
    targetWeight: weight ?? 0,
    actualWeight: weight,
    targetReps: reps ?? 0,
    actualReps: reps,
    completed: true
  }));
}

function makeSession(overrides: Partial<WorkoutSessionLog> = {}): WorkoutSessionLog {
  const defaultTs = new Date(2026, 11, 1, 10, 0, 0, 0).getTime();
  const defaultDate = overrides.date ?? new Date(defaultTs).toISOString();
  const parsed = Date.parse(defaultDate);
  const baseStart =
    'startTime' in overrides
      ? (overrides.startTime as number)
      : Number.isFinite(parsed) && parsed > 0
      ? parsed
      : defaultTs;
  const baseEnd =
    'endTime' in overrides
      ? overrides.endTime
      : typeof baseStart === 'number' && Number.isFinite(baseStart) && baseStart > 0
      ? baseStart + 45 * 60 * 1000
      : undefined;

  return {
    id: 'sess_b21',
    routineId: 'r_b21',
    routineTitle: 'Seduta B2.1',
    dayKey: 'lun',
    date: defaultDate,
    startTime: baseStart,
    endTime: baseEnd,
    durationSec: 2700,
    completed: true,
    exerciseLogs: [],
    totalActualRestSec: 0,
    averageRestSec: 0,
    restPeriods: [],
    ...overrides
  };
}

function makeManualEntry(params: {
  variantId: string;
  weight: number | null;
  reps: number | null;
  date: string;
  timestampMs?: number;
}): VariantWeightHistoryEntry {
  const variant = INITIAL_EXERCISE_VARIANTS.find(v => v.id === params.variantId);
  const snap = buildManualSemanticSnapshot({
    variantId: params.variantId,
    variantName: variant?.name ?? params.variantId,
    resolvedVariant: variant ?? null,
    weightKg: params.weight,
    reps: params.reps,
    userProfile: PROFILE
  });
  return {
    date: params.date,
    ...(params.timestampMs !== undefined ? { timestampMs: params.timestampMs } : {}),
    source: 'manual',
    manualSnapshot: snap,
    sets: [{ weight: params.weight, reps: params.reps, completed: true }],
    maxWeight: params.weight,
    volumeKg: snap.recordedVolumeKg
  };
}

function renderWithProviders(ui: React.ReactElement) {
  return render(
    <ThemeProvider>
      <WorkoutProvider>
        <HeartRateProvider>{ui}</HeartRateProvider>
      </WorkoutProvider>
    </ThemeProvider>
  );
}

describe('FASE C.8.2-B2.1 — Ambiguità temporali, tie-breaker e selezione affidabile delle ultime metriche', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(BASE_NOW);
    window.localStorage.clear();
    pdfMocks.textCalls = [];
    pdfMocks.canvasTextCalls = [];
    pdfMocks.savedFiles = [];
    if (!window.matchMedia) {
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        configurable: true,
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
    }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
      return {
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        font: '',
        textAlign: 'left',
        fillRect: vi.fn(),
        beginPath: vi.fn(),
        roundRect: vi.fn(),
        fill: vi.fn(),
        stroke: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        arc: vi.fn(),
        save: vi.fn(),
        restore: vi.fn(),
        setLineDash: vi.fn(),
        translate: vi.fn(),
        rotate: vi.fn(),
        fillText: vi.fn((text: string) => {
          pdfMocks.canvasTextCalls.push(String(text));
        })
      } as unknown as CanvasRenderingContext2D;
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,MOCK');
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('T-B21-01 — PDF R-B2-01: distingue ordine reale (verified / tie_broken su stesso sessionId+blockIndex), valori concordanti (shared_value) e ambiguità discordanti (Pari data / Non determinabile)', async () => {
    const tTie = new Date(2026, 11, 5, 18, 0, 0, 0).getTime();

    // 1. Due sessioni distinte allo stesso timestamp con pesi discordanti -> ambiguous / 'Pari data'
    const sA = makeSession({
      id: 'sess_z',
      date: new Date(tTie).toISOString(),
      startTime: tTie - 1800000,
      endTime: tTie,
      exerciseLogs: [
        withS1Snapshot({
          variantId: 'panca_piana',
          variantName: 'Panca Piana',
          isFondamentale: true,
          sets: makeCompletedSets(1, 80, 5)
        })
      ]
    });
    const sB = makeSession({
      id: 'sess_a',
      date: new Date(tTie).toISOString(),
      startTime: tTie - 1800000,
      endTime: tTie,
      exerciseLogs: [
        withS1Snapshot({
          variantId: 'panca_piana',
          variantName: 'Panca Piana',
          isFondamentale: true,
          sets: makeCompletedSets(1, 95, 4)
        })
      ]
    });

    const repSessions = buildWorkoutPdfReportData({
      sessionLogs: [sA, sB],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });
    const bench = repSessions.exercises[0];
    expect(bench.latestMetricRecency).toBe('ambiguous');
    expect(bench.rawLastWeight).toBeNull();
    expect(bench.lastDurationOrReps).toBeNull();
    expect(bench.lastValueLabel).toBe('Pari data');

    // 2. Manual + Session allo stesso timestamp con pesi discordanti -> sourceKind NON può decidere la recenza -> ambiguous
    const repManualVsSession = buildWorkoutPdfReportData({
      sessionLogs: [
        makeSession({
          id: 'sess_ms',
          date: new Date(tTie).toISOString(),
          startTime: tTie - 1000,
          endTime: tTie,
          exerciseLogs: [
            withS1Snapshot({
              variantId: 'back_squat',
              variantName: 'Back Squat',
              isFondamentale: true,
              sets: makeCompletedSets(1, 110, 5)
            })
          ]
        })
      ],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {
        back_squat: {
          variantId: 'back_squat',
          variantName: 'Back Squat',
          maxWeightKg: 130,
          lastUsedWeightKg: 130,
          lastUsedReps: 3,
          lastTrainedDate: new Date(tTie).toISOString(),
          progressionStreak: 0,
          history: [
            makeManualEntry({
              variantId: 'back_squat',
              weight: 130,
              reps: 3,
              date: new Date(tTie).toISOString(),
              timestampMs: tTie
            })
          ]
        }
      },
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });
    expect(repManualVsSession.exercises[0].latestMetricRecency).toBe('ambiguous');
    expect(repManualVsSession.exercises[0].rawLastWeight).toBeNull();
    expect(repManualVsSession.exercises[0].lastValueLabel).toBe('Pari data');

    // 3. Legacy + Session S2 allo stesso timestamp con pesi discordanti -> ambiguous (legacy < session non prova recenza)
    const repLegacyVsSession = buildWorkoutPdfReportData({
      sessionLogs: [
        makeSession({
          id: 'sess_ls',
          date: new Date(tTie).toISOString(),
          startTime: tTie - 1000,
          endTime: tTie,
          exerciseLogs: [
            {
              variantId: 'front_squat',
              variantName: 'Front Squat',
              isFondamentale: true,
              sets: makeCompletedSets(1, 140, 5)
            }
          ]
        })
      ],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {
        front_squat: {
          variantId: 'front_squat',
          variantName: 'Front Squat',
          maxWeightKg: 160,
          lastUsedWeightKg: 160,
          lastUsedReps: 3,
          lastTrainedDate: new Date(tTie).toISOString(),
          progressionStreak: 0,
          history: [
            {
              date: new Date(tTie).toISOString(),
              timestampMs: tTie,
              sets: [{ weight: 160, reps: 3, completed: true }],
              maxWeight: 160,
              volumeKg: 480
            }
          ]
        }
      },
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });
    expect(repLegacyVsSession.exercises[0].latestMetricRecency).toBe('ambiguous');
    expect(repLegacyVsSession.exercises[0].rawLastWeight).toBeNull();
    expect(repLegacyVsSession.exercises[0].lastValueLabel).toBe('Pari data');

    // 4. Due record concordanti allo stesso timestamp -> shared_value (valore comune mostrato, senza tie_broken)
    const repShared = buildWorkoutPdfReportData({
      sessionLogs: [
        makeSession({
          id: 'sess_conc_1',
          date: new Date(tTie).toISOString(),
          startTime: tTie - 1000,
          endTime: tTie,
          exerciseLogs: [
            withS1Snapshot({
              variantId: 'panca_piana',
              variantName: 'Panca Piana',
              isFondamentale: true,
              sets: makeCompletedSets(1, 85, 5)
            })
          ]
        })
      ],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {
        panca_piana: {
          variantId: 'panca_piana',
          variantName: 'Panca Piana',
          maxWeightKg: 85,
          lastUsedWeightKg: 85,
          lastUsedReps: 5,
          lastTrainedDate: new Date(tTie).toISOString(),
          progressionStreak: 0,
          history: [
            makeManualEntry({
              variantId: 'panca_piana',
              weight: 85,
              reps: 5,
              date: new Date(tTie).toISOString(),
              timestampMs: tTie
            })
          ]
        }
      },
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });
    expect(repShared.exercises[0].latestMetricRecency).toBe('shared_value');
    expect(repShared.exercises[0].rawLastWeight).toBe(85);
    expect(repShared.exercises[0].lastDurationOrReps).toBe(5);
    expect(repShared.exercises[0].lastValueLabel).toBe('85 kg');

    // 5. Due blocchi nella STESSA sessione con blockIndex crescente -> tie_broken legittimo (vince blockIndex 1)
    const sSameSessionBlocks = makeSession({
      id: 'sess_blocks',
      date: new Date(tTie).toISOString(),
      startTime: tTie - 1000,
      endTime: tTie,
      exerciseLogs: [
        withS1Snapshot({
          variantId: 'curl_bilanciere',
          variantName: 'Curl Bilanciere',
          isFondamentale: false,
          sets: makeCompletedSets(1, 30, 10)
        }),
        withS1Snapshot({
          variantId: 'curl_bilanciere',
          variantName: 'Curl Bilanciere',
          isFondamentale: false,
          sets: makeCompletedSets(1, 42.5, 6)
        })
      ]
    });
    const repBlocks = buildWorkoutPdfReportData({
      sessionLogs: [sSameSessionBlocks],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });
    expect(repBlocks.exercises[0].latestMetricRecency).toBe('tie_broken');
    expect(repBlocks.exercises[0].rawLastWeight).toBe(42.5);
    expect(repBlocks.exercises[0].lastDurationOrReps).toBe(6);
    expect(repBlocks.exercises[0].lastValueLabel).toBe('42.5 kg');

    // 6. Untimed multipli discordanti -> ambiguous + 'Non determinabile' (mai coercizione a 0) e verifica testo PDF reso
    const untimedDiscordantStats: Record<string, ExerciseVariantStats> = {
      panca_piana: {
        variantId: 'panca_piana',
        variantName: 'Panca Piana',
        maxWeightKg: 110,
        lastUsedWeightKg: 110,
        lastUsedReps: 5,
        lastTrainedDate: '',
        progressionStreak: 0,
        history: [
          makeManualEntry({
            variantId: 'panca_piana',
            weight: 70,
            reps: 8,
            date: 'data-corrotta-1'
          }),
          makeManualEntry({
            variantId: 'panca_piana',
            weight: 110,
            reps: 5,
            date: ''
          })
        ]
      }
    };
    const repUntimed = buildWorkoutPdfReportData({
      sessionLogs: [],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: untimedDiscordantStats,
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });
    expect(repUntimed.exercises[0].latestMetricRecency).toBe('ambiguous');
    expect(repUntimed.exercises[0].rawLastWeight).toBeNull();
    expect(repUntimed.exercises[0].lastDurationOrReps).toBeNull();
    expect(repUntimed.exercises[0].lastValueLabel).toBe('Non determinabile');

    pdfMocks.textCalls = [];
    await generateWorkoutStatisticsPdf({
      sessionLogs: [],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: untimedDiscordantStats,
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });
    expect(pdfMocks.textCalls).toContain('Non determinabile');
    expect(pdfMocks.textCalls).not.toContain('0 kg');

    pdfMocks.textCalls = [];
    await generateWorkoutStatisticsPdf({
      sessionLogs: [sA, sB],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });
    expect(pdfMocks.textCalls).toContain('Pari data');
  });

  it('T-B21-02 — Invarianza alle permutazioni su PDF, WorkoutContext, WeightTrackingPresentation e weightStats', () => {
    const tTie = new Date(2026, 11, 5, 18, 0, 0, 0).getTime();
    const squatVar = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'back_squat')!;

    const s1 = makeSession({
      id: 'perm_s1',
      date: new Date(tTie).toISOString(),
      startTime: tTie - 1800000,
      endTime: tTie,
      exerciseLogs: [
        withS1Snapshot({
          variantId: 'back_squat',
          variantName: 'Back Squat',
          isFondamentale: true,
          sets: makeCompletedSets(1, 100, 5)
        })
      ]
    });
    const s2 = makeSession({
      id: 'perm_s2',
      date: new Date(tTie).toISOString(),
      startTime: tTie - 1800000,
      endTime: tTie,
      exerciseLogs: [
        withS1Snapshot({
          variantId: 'back_squat',
          variantName: 'Back Squat',
          isFondamentale: true,
          sets: makeCompletedSets(1, 120, 3)
        })
      ]
    });
    const sOld = makeSession({
      id: 'perm_old',
      date: '2026-12-02',
      startTime: undefined as unknown as number,
      endTime: undefined,
      exerciseLogs: [
        withS1Snapshot({
          variantId: 'back_squat',
          variantName: 'Back Squat',
          isFondamentale: true,
          sets: makeCompletedSets(1, 90, 8)
        })
      ]
    });

    const mDateOnly = makeManualEntry({
      variantId: 'back_squat',
      weight: 135,
      reps: 2,
      date: '2026-12-05' // stesso giorno di tTie (instant) -> non ordinabile intra-giorno!
    });
    const mUntimed = makeManualEntry({
      variantId: 'back_squat',
      weight: 150,
      reps: 1,
      date: ''
    });
    const mTie = makeManualEntry({
      variantId: 'back_squat',
      weight: 125,
      reps: 4,
      date: new Date(tTie).toISOString(),
      timestampMs: tTie
    });

    const sessionPermutations = [
      [s1, s2, sOld],
      [sOld, s2, s1],
      [s2, sOld, s1]
    ];
    const historyEntries: VariantWeightHistoryEntry[] = [
      mDateOnly,
      mUntimed,
      mTie,
      {
        date: new Date(tTie).toISOString(),
        timestampMs: tTie,
        source: 'session',
        sessionId: 'perm_s1',
        sets: [{ weight: 100, reps: 5, completed: true }],
        maxWeight: 100,
        volumeKg: 500
      }
    ];
    const historyPermutations = [
      historyEntries,
      [...historyEntries].reverse(),
      [historyEntries[2], historyEntries[0], historyEntries[3], historyEntries[1]]
    ];

    const pdfSnapshots = sessionPermutations.map((sessPerm, i) => {
      const stats: Record<string, ExerciseVariantStats> = {
        back_squat: {
          variantId: 'back_squat',
          variantName: 'Back Squat',
          maxWeightKg: 150,
          lastUsedWeightKg: 100,
          lastUsedReps: 5,
          lastTrainedDate: new Date(tTie).toISOString(),
          progressionStreak: 0,
          history: historyPermutations[i]
        }
      };
      const r = buildWorkoutPdfReportData({
        sessionLogs: sessPerm,
        variants: INITIAL_EXERCISE_VARIANTS,
        variantWeights: stats,
        timeFilterLabel: 'Tutto',
        exerciseTypeFilterLabel: 'Tutti',
        userProfile: PROFILE
      });
      const ex = r.exercises[0];
      return {
        rawLastWeight: ex.rawLastWeight,
        lastDurationOrReps: ex.lastDurationOrReps,
        lastValueLabel: ex.lastValueLabel,
        latestMetricRecency: ex.latestMetricRecency,
        historyWeights: ex.history.map(p => p.rawMaxWeight)
      };
    });

    expect(pdfSnapshots[0]).toEqual(pdfSnapshots[1]);
    expect(pdfSnapshots[0]).toEqual(pdfSnapshots[2]);
    expect(pdfSnapshots[0].latestMetricRecency).toBe('ambiguous');
    expect(pdfSnapshots[0].rawLastWeight).toBeNull();

    const presentationSnapshots = historyPermutations.map(histPerm => {
      const stats: ExerciseVariantStats = {
        variantId: 'back_squat',
        variantName: 'Back Squat',
        maxWeightKg: 150,
        lastUsedWeightKg: 100,
        lastUsedReps: 5,
        lastTrainedDate: new Date(tTie).toISOString(),
        progressionStreak: 0,
        history: histPerm
      };
      const pres = buildVariantPresentation({
        variant: squatVar,
        stats,
        userProfile: PROFILE,
        prsResetAt: null,
        estimated1RM: 0
      });
      const summary = getVariantSummaryMetrics({
        variant: squatVar,
        stats,
        userProfile: PROFILE,
        prsResetAt: null
      });
      return {
        lastWeightKg: pres.lastWeightKg,
        lastReps: pres.lastReps,
        kpi2Value: pres.kpi2Value,
        lastPerformanceLine: pres.lastPerformanceLine,
        lastTrainedDateLabel: pres.lastTrainedDateLabel,
        lastRecencyStatus: pres.lastRecencyStatus,
        summaryLastBadge: summary.lastBadgeText,
        classifiedWeights: pres.classifiedHistory.map(c => c.entry.maxWeight)
      };
    });

    expect(presentationSnapshots[0]).toEqual(presentationSnapshots[1]);
    expect(presentationSnapshots[0]).toEqual(presentationSnapshots[2]);
    expect(presentationSnapshots[0].lastRecencyStatus).toBe('ambiguous');
    expect(presentationSnapshots[0].kpi2Value).toBe('Pari data');

    const latestFromSessions = sessionPermutations.map(sessPerm =>
      getLatestCompletedWeightFromSessions(
        sessPerm,
        'back_squat',
        'Back Squat',
        null,
        INITIAL_EXERCISE_VARIANTS
      )
    );
    expect(latestFromSessions).toEqual([
      { found: false, weight: 0 },
      { found: false, weight: 0 },
      { found: false, weight: 0 }
    ]);

    // Anche WorkoutContext.getLastRecordedWeightForVariant è invariante su permutazioni
    const ctxResults = historyPermutations.map(histPerm => {
      window.localStorage.clear();
      window.localStorage.setItem(
        STORAGE_KEYS.VARIANT_WEIGHTS,
        JSON.stringify({
          back_squat: {
            variantId: 'back_squat',
            variantName: 'Back Squat',
            maxWeightKg: 150,
            lastUsedWeightKg: 999,
            lastUsedReps: 5,
            lastTrainedDate: new Date(tTie).toISOString(),
            progressionStreak: 0,
            history: histPerm
          }
        })
      );
      const Probe: React.FC = () => {
        const { getLastRecordedWeightForVariant } = useWorkout();
        return <span data-testid="ctx-perm">{getLastRecordedWeightForVariant('back_squat')}</span>;
      };
      const { unmount } = renderWithProviders(<Probe />);
      const val = screen.getByTestId('ctx-perm').textContent;
      unmount();
      return val;
    });
    expect(ctxResults).toEqual(['0', '0', '0']);
  });

  it('T-B21-03 — WorkoutContext non-PDF: getLastRecordedWeightForVariant & getActiveLastWeightFromStats senza bias d’ordine né fallback stantii', () => {
    const tOld = new Date(2026, 11, 1, 10, 0, 0, 0).getTime();
    const tNew = new Date(2026, 11, 4, 10, 0, 0, 0).getTime();

    const probeWeight = (
      variantWeights: Record<string, ExerciseVariantStats>,
      sessionLogs: WorkoutSessionLog[] = [],
      variantId = 'back_squat'
    ) => {
      window.localStorage.clear();
      window.localStorage.setItem(STORAGE_KEYS.VARIANT_WEIGHTS, JSON.stringify(variantWeights));
      window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify(sessionLogs));
      const Probe: React.FC = () => {
        const { getLastRecordedWeightForVariant } = useWorkout();
        return <span data-testid="ctx-w">{getLastRecordedWeightForVariant(variantId)}</span>;
      };
      const { unmount } = renderWithProviders(<Probe />);
      const text = screen.getByTestId('ctx-w').textContent;
      unmount();
      return Number(text);
    };

    // 1. Timestamp diversi con array oldest-first -> seleziona il più recente (115), non history[0] (140)
    expect(
      probeWeight({
        back_squat: {
          variantId: 'back_squat',
          variantName: 'Back Squat',
          maxWeightKg: 140,
          lastUsedWeightKg: 140,
          lastUsedReps: 3,
          lastTrainedDate: new Date(tNew).toISOString(),
          progressionStreak: 0,
          history: [
            makeManualEntry({
              variantId: 'back_squat',
              weight: 140,
              reps: 3,
              date: new Date(tOld).toISOString(),
              timestampMs: tOld
            }),
            makeManualEntry({
              variantId: 'back_squat',
              weight: 115,
              reps: 5,
              date: new Date(tNew).toISOString(),
              timestampMs: tNew
            })
          ]
        }
      })
    ).toBe(115);

    // 2. Pari timestamp discordanti + sessionLogs vuoto con source:'session' -> ritorna 0 e non legge stale lastUsedWeightKg (999)
    expect(
      probeWeight({
        back_squat: {
          variantId: 'back_squat',
          variantName: 'Back Squat',
          maxWeightKg: 130,
          lastUsedWeightKg: 999,
          lastUsedReps: 5,
          lastTrainedDate: new Date(tNew).toISOString(),
          progressionStreak: 0,
          history: [
            {
              date: new Date(tNew).toISOString(),
              timestampMs: tNew,
              source: 'session',
              sessionId: 'hydrated_1',
              sets: [{ weight: 105, reps: 5, completed: true }],
              maxWeight: 105,
              volumeKg: 525
            },
            makeManualEntry({
              variantId: 'back_squat',
              weight: 130,
              reps: 3,
              date: new Date(tNew).toISOString(),
              timestampMs: tNew
            })
          ]
        }
      })
    ).toBe(0);

    // 3. Pari timestamp concordanti -> ritorna il peso concordante (87.5)
    expect(
      probeWeight({
        back_squat: {
          variantId: 'back_squat',
          variantName: 'Back Squat',
          maxWeightKg: 87.5,
          lastUsedWeightKg: 87.5,
          lastUsedReps: 5,
          lastTrainedDate: new Date(tNew).toISOString(),
          progressionStreak: 0,
          history: [
            {
              date: new Date(tNew).toISOString(),
              timestampMs: tNew,
              sets: [{ weight: 87.5, reps: 5, completed: true }],
              maxWeight: 87.5,
              volumeKg: 437.5
            },
            makeManualEntry({
              variantId: 'back_squat',
              weight: 87.5,
              reps: 5,
              date: new Date(tNew).toISOString(),
              timestampMs: tNew
            })
          ]
        }
      })
    ).toBe(87.5);

    // 4. Untimed multipli discordanti -> 0 invariante; untimed concordanti -> 75
    expect(
      probeWeight({
        back_squat: {
          variantId: 'back_squat',
          variantName: 'Back Squat',
          maxWeightKg: 90,
          lastUsedWeightKg: 90,
          lastUsedReps: 5,
          lastTrainedDate: '',
          progressionStreak: 0,
          history: [
            { date: '', sets: [{ weight: 60, reps: 5, completed: true }], maxWeight: 60, volumeKg: 300 },
            { date: 'bad', sets: [{ weight: 90, reps: 5, completed: true }], maxWeight: 90, volumeKg: 450 }
          ]
        }
      })
    ).toBe(0);

    expect(
      probeWeight({
        back_squat: {
          variantId: 'back_squat',
          variantName: 'Back Squat',
          maxWeightKg: 75,
          lastUsedWeightKg: 75,
          lastUsedReps: 5,
          lastTrainedDate: '',
          progressionStreak: 0,
          history: [
            { date: '', sets: [{ weight: 75, reps: 8, completed: true }], maxWeight: 75, volumeKg: 600 },
            { date: 'bad', sets: [{ weight: 75, reps: 5, completed: true }], maxWeight: 75, volumeKg: 375 }
          ]
        }
      })
    ).toBe(75);

    // 5. Peso esplicito 0 kg preservato come ultimo peso valido quando è il più recente
    expect(
      probeWeight(
        {
          trazioni_sbarra: {
            variantId: 'trazioni_sbarra',
            variantName: 'Trazioni alla sbarra',
            maxWeightKg: 10,
            lastUsedWeightKg: 0,
            lastUsedReps: 8,
            lastTrainedDate: new Date(tNew).toISOString(),
            progressionStreak: 0,
            history: [
              makeManualEntry({
                variantId: 'trazioni_sbarra',
                weight: 10,
                reps: 6,
                date: new Date(tOld).toISOString(),
                timestampMs: tOld
              }),
              makeManualEntry({
                variantId: 'trazioni_sbarra',
                weight: 0,
                reps: 8,
                date: new Date(tNew).toISOString(),
                timestampMs: tNew
              })
            ]
          }
        },
        [],
        'trazioni_sbarra'
      )
    ).toBe(0);
  });

  it('T-B21-04 — WeightTrackingPresentation & WeightTrackingView: UI, presentation e summary coerenti su Pari data / Non determ. / shared_value', () => {
    const pancaVar = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'panca_piana')!;
    const squatVar = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'back_squat')!;
    const frontSquatVar = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'front_squat')!;
    const tSame = new Date(2026, 11, 5, 18, 0, 0, 0).getTime();

    // 1. Discordant same-day (date-only vs instant) -> 'ambiguous' / 'Pari data'
    const ambiguousSameDayStats: ExerciseVariantStats = {
      variantId: 'panca_piana',
      variantName: 'Panca Piana',
      maxWeightKg: 110,
      lastUsedWeightKg: 110,
      lastUsedReps: 4,
      lastTrainedDate: '2026-12-05',
      progressionStreak: 0,
      history: [
        makeManualEntry({
          variantId: 'panca_piana',
          weight: 90,
          reps: 6,
          date: new Date(tSame).toISOString(),
          timestampMs: tSame
        }),
        makeManualEntry({
          variantId: 'panca_piana',
          weight: 110,
          reps: 4,
          date: '2026-12-05'
        })
      ]
    };

    const presAmb = buildVariantPresentation({
      variant: pancaVar,
      stats: ambiguousSameDayStats,
      userProfile: PROFILE,
      prsResetAt: null,
      estimated1RM: 0
    });
    expect(presAmb.lastRecencyStatus).toBe('ambiguous');
    expect(presAmb.lastWeightKg).toBeNull();
    expect(presAmb.lastReps).toBeNull();
    expect(presAmb.kpi2Value).toBe('Pari data');
    expect(presAmb.kpi2SubLabel).toBeNull();
    expect(presAmb.lastPerformanceLine).toContain('Pari data');
    expect(presAmb.prWeightKg).toBe(110);

    // 2. Concordant same-day (date-only vs instant) -> 'shared_value'
    const concordantSameDayStats: ExerciseVariantStats = {
      variantId: 'back_squat',
      variantName: 'Back Squat',
      maxWeightKg: 120,
      lastUsedWeightKg: 120,
      lastUsedReps: 5,
      lastTrainedDate: '2026-12-05',
      progressionStreak: 0,
      history: [
        makeManualEntry({
          variantId: 'back_squat',
          weight: 120,
          reps: 5,
          date: new Date(tSame).toISOString(),
          timestampMs: tSame
        }),
        makeManualEntry({
          variantId: 'back_squat',
          weight: 120,
          reps: 5,
          date: '2026-12-05'
        })
      ]
    };
    const presConc = buildVariantPresentation({
      variant: squatVar,
      stats: concordantSameDayStats,
      userProfile: PROFILE,
      prsResetAt: null,
      estimated1RM: 0
    });
    expect(presConc.lastRecencyStatus).toBe('shared_value');
    expect(presConc.lastWeightKg).toBe(120);
    expect(presConc.lastReps).toBe(5);
    expect(presConc.kpi2Value).toBe('120 kg');

    // 3. Untimed discordanti -> 'ambiguous' / 'Non determ.'
    const untimedDiscStats: ExerciseVariantStats = {
      variantId: 'front_squat',
      variantName: 'Front squat',
      maxWeightKg: 170,
      lastUsedWeightKg: 170,
      lastUsedReps: 3,
      lastTrainedDate: '',
      progressionStreak: 0,
      history: [
        { date: '', sets: [{ weight: 140, reps: 5, completed: true }], maxWeight: 140, volumeKg: 700 },
        { date: 'bad', sets: [{ weight: 170, reps: 3, completed: true }], maxWeight: 170, volumeKg: 510 }
      ]
    };
    const presUntimed = buildVariantPresentation({
      variant: frontSquatVar,
      stats: untimedDiscStats,
      userProfile: PROFILE,
      prsResetAt: null,
      estimated1RM: 0
    });
    expect(presUntimed.lastRecencyStatus).toBe('ambiguous');
    expect(presUntimed.kpi2Value).toBe('Non determ.');
    expect(presUntimed.lastPerformanceLine).toBe('Ultima: Non determinabile (storico senza data)');

    // 4. Verifica rendering UI reale su WeightTrackingView
    window.localStorage.setItem(
      STORAGE_KEYS.VARIANT_WEIGHTS,
      JSON.stringify({
        panca_piana: ambiguousSameDayStats,
        front_squat: untimedDiscStats
      })
    );
    renderWithProviders(<WeightTrackingView />);

    const benchCard = screen.getByRole('article', { name: pancaVar.name });
    expect(within(benchCard).getByText('Pari data')).toBeInTheDocument();
    expect(within(benchCard).getByText(/Ultima: Pari data/)).toBeInTheDocument();

    const frontSquatCard = screen.getByRole('article', { name: frontSquatVar.name });
    expect(within(frontSquatCard).getByText('Non determ.')).toBeInTheDocument();
    expect(
      within(frontSquatCard).getByText('Ultima: Non determinabile (storico senza data)')
    ).toBeInTheDocument();
  });

  it('T-B21-05 — Date-only (YYYY-MM-DD), fine mese/anno, date calendario invalide, stessa giornata vs giorni diversi e finestra Diario/PDF', () => {
    const dDec01 = parseTemporalString('2026-12-01');
    const dJan01 = parseTemporalString('2026-01-01');
    const dNov30 = parseTemporalString('2026-11-30');
    const dDec31 = parseTemporalString('2025-12-31');

    expect(dDec01.precision).toBe('date-only');
    expect(dDec01.localDayOrdinal).toBe(20261201);
    expect(formatLocalDateShort(dDec01.timestampMs)).toBe('01/12');
    expect(formatLocalDateNumeric(dDec01.timestampMs)).toBe(
      new Date(2026, 11, 1).toLocaleDateString('it-IT')
    );

    expect(dJan01.localDayOrdinal).toBe(20260101);
    expect(formatLocalDateShort(dJan01.timestampMs)).toBe('01/01');
    expect(dNov30.localDayOrdinal).toBe(20261130);
    expect(formatLocalDateShort(dNov30.timestampMs)).toBe('30/11');
    expect(dDec31.localDayOrdinal).toBe(20251231);
    expect(formatLocalDateShort(dDec31.timestampMs)).toBe('31/12');

    // Date calendario impossibili -> rifiutate (untimed, null)
    expect(parseTemporalString('2026-02-30')).toEqual({
      timestampMs: null,
      precision: 'untimed',
      localDayOrdinal: null
    });
    expect(parseTemporalString('2026-13-01')).toEqual({
      timestampMs: null,
      precision: 'untimed',
      localDayOrdinal: null
    });
    expect(parseTemporalString('2025-02-29')).toEqual({
      timestampMs: null,
      precision: 'untimed',
      localDayOrdinal: null
    });

    // UTC instant & offset esplicito -> instant con giorno locale corretto
    const utcInstant = parseTemporalString('2026-12-01T02:30:00.000Z');
    const offsetInstant = parseTemporalString('2026-12-01T00:30:00+01:00');
    expect(utcInstant.precision).toBe('instant');
    expect(utcInstant.localDayOrdinal).toBe(getLocalDayOrdinal(Date.parse('2026-12-01T02:30:00.000Z')));
    expect(offsetInstant.precision).toBe('instant');
    expect(offsetInstant.localDayOrdinal).toBe(
      getLocalDayOrdinal(Date.parse('2026-12-01T00:30:00+01:00'))
    );

    // Date-only vs instant nello STESSO giorno locale -> nessun ordine artificiale (0)
    const localMidDay = new Date(2026, 11, 1, 14, 0, 0, 0).getTime();
    expect(
      compareTemporalIdentityDesc(
        {
          timestampMs: dDec01.timestampMs,
          precision: 'date-only',
          localDayOrdinal: 20261201,
          sourceKind: 'manual'
        },
        {
          timestampMs: localMidDay,
          precision: 'instant',
          localDayOrdinal: 20261201,
          sourceKind: 'session'
        }
      )
    ).toBe(0);

    // Date-only vs instant su giorni diversi -> ordinamento reale rispettato in ogni timezone
    const dec02DateOnly = parseTemporalString('2026-12-02');
    const dec01LateLocal = new Date(2026, 11, 1, 23, 59, 59, 999).getTime();
    expect(
      compareTemporalIdentityDesc(
        {
          timestampMs: dec02DateOnly.timestampMs,
          precision: 'date-only',
          localDayOrdinal: 20261202,
          sourceKind: 'manual'
        },
        {
          timestampMs: dec01LateLocal,
          precision: 'instant',
          localDayOrdinal: 20261201,
          sourceKind: 'session'
        }
      )
    ).toBeLessThan(0);

    // Finestra temporale 7d con cutoff a metà giornata (BASE_NOW = 2026-12-08 15:00 -> cutoff = 2026-12-01 15:00)
    const cutoffMidday = resolveTimeWindowStartMs('7d', BASE_NOW)!;
    expect(isTemporalPointInTimeWindow(parseTemporalString('2026-12-02'), cutoffMidday)).toBe(true);
    expect(isTemporalPointInTimeWindow(parseTemporalString('2026-11-30'), cutoffMidday)).toBe(false);
    // Giorno di cutoff con orario > mezzanotte: date-only esclusa prudentemente sia da isTemporalPointInTimeWindow sia da Diario
    expect(isTemporalPointInTimeWindow(parseTemporalString('2026-12-01'), cutoffMidday)).toBe(false);

    // Cutoff esattamente a mezzanotte locale -> date-only dello stesso giorno inclusa
    const midnightNow = new Date(2026, 11, 8, 0, 0, 0, 0).getTime();
    const cutoffMidnight = resolveTimeWindowStartMs('7d', midnightNow)!;
    expect(isTemporalPointInTimeWindow(parseTemporalString('2026-12-01'), cutoffMidnight)).toBe(true);

    // Coerenza concreta Diario <-> PDF per una seduta legacy date-only '2026-12-01' con BASE_NOW 15:00 e '2026-12-02'
    const sDec01DateOnly = makeSession({
      id: 'sess_date_only_out',
      routineTitle: 'Seduta 01 Dic Solo Data',
      date: '2026-12-01',
      startTime: undefined as unknown as number,
      endTime: undefined,
      exerciseLogs: [
        withS1Snapshot({
          variantId: 'back_squat',
          variantName: 'Back Squat',
          isFondamentale: true,
          sets: makeCompletedSets(1, 100, 5)
        })
      ]
    });
    const sDec02DateOnly = makeSession({
      id: 'sess_date_only_in',
      routineTitle: 'Seduta 02 Dic Solo Data',
      date: '2026-12-02',
      startTime: undefined as unknown as number,
      endTime: undefined,
      exerciseLogs: [
        withS1Snapshot({
          variantId: 'panca_piana',
          variantName: 'Panca Piana',
          isFondamentale: true,
          sets: makeCompletedSets(1, 80, 5)
        })
      ]
    });

    const rep7d = buildWorkoutPdfReportData({
      sessionLogs: [sDec01DateOnly, sDec02DateOnly],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      timeFilter: '7d',
      referenceNowMs: BASE_NOW,
      timeFilterLabel: '7g',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });
    expect(rep7d.totalSessions).toBe(1);
    expect(rep7d.exercises.map(e => e.variantId)).toEqual(['panca_piana']);

    window.localStorage.setItem(
      STORAGE_KEYS.SESSION_LOGS,
      JSON.stringify([sDec01DateOnly, sDec02DateOnly])
    );
    const { unmount } = renderWithProviders(<WorkoutHistoryView />);
    const btn7d = screen.getByRole('button', { name: '7g' });
    act(() => {
      btn7d.click();
    });
    expect(screen.getByRole('button', { name: 'Diario (1)' })).toBeInTheDocument();
    expect(screen.getByText('Seduta 02 Dic Solo Data')).toBeInTheDocument();
    expect(screen.queryByText('Seduta 01 Dic Solo Data')).not.toBeInTheDocument();
    unmount();
  });

  it('T-B21-06 — Validazione timestamp e recordExerciseSetWeight: rigetta 0/negativi/NaN/Infinity/1970 e preserva date-only senza shift UTC', () => {
    expect(parseValidTimestampMs(0)).toBeNull();
    expect(parseValidTimestampMs(-5000)).toBeNull();
    expect(parseValidTimestampMs(Number.NaN)).toBeNull();
    expect(parseValidTimestampMs(Number.POSITIVE_INFINITY)).toBeNull();
    expect(parseValidTimestampMs('')).toBeNull();
    expect(parseValidTimestampMs('not-a-date')).toBeNull();
    expect(parseValidTimestampMs('1970-01-01')).toBeNull();
    expect(parseValidTimestampMs('1970-01-01T00:00:00.000Z')).toBeNull();

    expect(
      getSessionTimestampMs({ endTime: 0, startTime: -1, date: '1970-01-01' })
    ).toBeNull();
    expect(
      getHistoryEntryTimestampMs({ timestampMs: Number.NaN, date: '1970-01-01T00:00:00.000Z' })
    ).toBeNull();

    let ctxApi: ReturnType<typeof useWorkout> | null = null;
    const Probe: React.FC = () => {
      ctxApi = useWorkout();
      return null;
    };
    renderWithProviders(<Probe />);

    // 1. Input date-only: mantiene '2026-12-01' senza shift -1 giorno e senza fabbricare timestampMs: 0 o orario
    act(() => {
      ctxApi!.recordExerciseSetWeight('back_squat', 100, 5, '2026-12-01');
    });
    const squatEntryDateOnly = ctxApi!.variantWeights.back_squat.history[0];
    expect(squatEntryDateOnly.date).toBe('2026-12-01');
    expect(squatEntryDateOnly.timestampMs).toBeUndefined();
    expect(resolveHistoryEntryTemporalPoint(squatEntryDateOnly).precision).toBe('date-only');
    expect(resolveHistoryEntryTemporalPoint(squatEntryDateOnly).localDayOrdinal).toBe(20261201);

    // 2. Input invalido o epoch 1970: mai timestampMs <= 0 o 1970, fallback sicuro su clockNow (> 0)
    act(() => {
      ctxApi!.recordExerciseSetWeight('panca_piana', 80, 5, 'not-a-date');
      ctxApi!.recordExerciseSetWeight('stacco_terra', 140, 3, '1970-01-01');
    });
    const benchEntry = ctxApi!.variantWeights.panca_piana.history[0];
    const deadliftEntry = ctxApi!.variantWeights.stacco_terra.history[0];
    expect(typeof benchEntry.timestampMs).toBe('number');
    expect(benchEntry.timestampMs!).toBeGreaterThan(0);
    expect(new Date(benchEntry.timestampMs!).getFullYear()).toBe(2026);
    expect(typeof deadliftEntry.timestampMs).toBe('number');
    expect(deadliftEntry.timestampMs!).toBeGreaterThan(0);
    expect(new Date(deadliftEntry.timestampMs!).getFullYear()).toBe(2026);

    // 3. Due registrazioni rapide nello stesso millisecondo preservano micro-incremento +1ms
    act(() => {
      ctxApi!.recordExerciseSetWeight('curl_bilanciere', 30, 10);
    });
    act(() => {
      ctxApi!.recordExerciseSetWeight('curl_bilanciere', 35, 8);
    });
    const curlHistory = ctxApi!.variantWeights.curl_bilanciere.history;
    expect(curlHistory).toHaveLength(2);
    expect(curlHistory[0].maxWeight).toBe(35);
    expect(curlHistory[0].timestampMs).toBe((curlHistory[1].timestampMs ?? 0) + 1);
    expect(ctxApi!.getLastRecordedWeightForVariant('curl_bilanciere')).toBe(35);
  });

  it('T-B21-07 — Non regressione completa: prsResetAt, S1/S2/S3, kg vs kg_lato, 0 vs null, progressioni e backup export/restore', () => {
    const resetAt = new Date(2026, 11, 3, 12, 0, 0, 0).getTime();
    const postTs = new Date(2026, 11, 6, 10, 0, 0, 0).getTime();
    const preTs = new Date(2026, 11, 1, 10, 0, 0, 0).getTime();

    const sPre = makeSession({
      id: 'sess_pre_b21',
      date: new Date(preTs).toISOString(),
      startTime: preTs - 1800000,
      endTime: preTs,
      exerciseLogs: [
        withS1Snapshot({
          variantId: 'back_squat',
          variantName: 'Back Squat',
          isFondamentale: true,
          sets: makeCompletedSets(1, 180, 5)
        })
      ]
    });
    const sPost = makeSession({
      id: 'sess_post_b21',
      date: new Date(postTs).toISOString(),
      startTime: postTs - 1800000,
      endTime: postTs,
      exerciseLogs: [
        withS1Snapshot({
          variantId: 'panca_manubri',
          variantName: 'Panca Manubri',
          isFondamentale: true,
          sets: makeCompletedSets(2, 20, 10) // kg_lato: 20 * 10 * 2 = 400 kg/lato (mai *2)
        }),
        withS1Snapshot({
          variantId: 'curl_bilanciere',
          variantName: 'Curl Bilanciere',
          isFondamentale: false,
          sets: [
            { setNumber: 1, targetWeight: 20, actualWeight: 0, targetReps: 10, actualReps: 10, completed: true },
            { setNumber: 2, targetWeight: 20, actualWeight: null, targetReps: 10, actualReps: 10, completed: true }
          ]
        }),
        // S2 legacy senza snapshot
        {
          variantId: 'rematore_bilanciere',
          variantName: 'Rematore Legacy S2',
          isFondamentale: false,
          sets: makeCompletedSets(1, 60, 8)
        }
      ]
    });

    const report = buildWorkoutPdfReportData({
      sessionLogs: [sPre, sPost],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {
        front_squat: {
          variantId: 'front_squat',
          variantName: 'Front squat Pre-Reset',
          maxWeightKg: 150,
          lastUsedWeightKg: 150,
          lastUsedReps: 3,
          lastTrainedDate: '2026-12-01',
          progressionStreak: 0,
          history: [
            makeManualEntry({
              variantId: 'front_squat',
              weight: 150,
              reps: 3,
              date: '2026-12-01'
            })
          ]
        }
      },
      prsResetAt: resetAt,
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });

    expect(report.totalSessions).toBe(2);
    // S1 kg_lato rigorosamente separato da kg e mai raddoppiato; pre-reset manual '2026-12-01' escluso da prsResetAt
    expect(report.verifiedVolumeKgPerSide).toBe(400);
    expect(report.verifiedVolumeKg).toBe(900);
    expect(report.exercises.some(e => e.variantId === 'front_squat')).toBe(false);
    // Curl con actualWeight null sul 2° set marca aggregato incompleto
    const curlPdf = report.exercises.find(e => e.variantId === 'curl_bilanciere')!;
    expect(curlPdf.hasIncompleteVolumeData).toBe(true);
    expect(report.hasIncompletePonderableData).toBe(true);
    // S2 non riceve unità kg dal catalogo corrente
    const s2Pdf = report.exercises.find(e => e.variantId === 'rematore_bilanciere')!;
    expect(s2Pdf.semanticStatus).toBe('s2');
    expect(s2Pdf.isVerified).toBe(false);

    // Verifica reconcileActiveProgressionAfterSessionDelete con compareAscii deterministico su date uguali
    const plan: ActiveProgressionPlan = {
      id: 'prog_b21',
      approachId: 'lineare_forza',
      approachName: 'Progressione Lineare',
      startedAt: new Date(preTs).toISOString(),
      totalWeeks: 4,
      daysPerWeek: 2,
      currentWeek: 2,
      currentDayInWeek: 1,
      status: 'active',
      lifts: [
        {
          variantId: 'back_squat',
          variantName: 'Back Squat',
          current1RM: 140,
          target1RM: 160,
          stepKg: 2.5,
          roundingMode: 'auto'
        }
      ],
      completedSessions: [
        {
          sessionId: 'sess_b',
          date: '2026-12-05',
          weekNumber: 1,
          dayInWeek: 1,
          adherencePct: 100,
          liftsSummary: [
            {
              variantId: 'back_squat',
              variantName: 'Back Squat',
              targetVolumeKg: 1000,
              actualVolumeKg: 1000,
              completedSets: 3,
              totalSets: 3,
              adherencePct: 100,
              bestEstimated1RM: 142.5
            }
          ]
        },
        {
          sessionId: 'sess_a',
          date: '2026-12-05',
          weekNumber: 1,
          dayInWeek: 1,
          adherencePct: 105,
          liftsSummary: [
            {
              variantId: 'back_squat',
              variantName: 'Back Squat',
              targetVolumeKg: 1000,
              actualVolumeKg: 1050,
              completedSets: 3,
              totalSets: 3,
              adherencePct: 105,
              bestEstimated1RM: 145
            }
          ]
        },
        {
          sessionId: 'sess_del',
          date: '2026-12-06',
          weekNumber: 1,
          dayInWeek: 2,
          adherencePct: 95,
          liftsSummary: [
            {
              variantId: 'back_squat',
              variantName: 'Back Squat',
              targetVolumeKg: 1000,
              actualVolumeKg: 950,
              completedSets: 3,
              totalSets: 3,
              adherencePct: 95,
              bestEstimated1RM: 150
            }
          ]
        }
      ]
    };
    const reconciled = reconcileActiveProgressionAfterSessionDelete(
      plan,
      'sess_del',
      INITIAL_EXERCISE_VARIANTS
    )!;
    expect(reconciled.lifts[0].latestEstimated1RM).toBe(145);
    expect(reconciled.lastFeedback?.adherencePct).toBe(100); // 'sess_b' > 'sess_a' ASCII deterministico

    // Backup export + import round-trip preserva entry date-only senza timestampMs sintetico
    let ctxApi: ReturnType<typeof useWorkout> | null = null;
    const Probe: React.FC = () => {
      ctxApi = useWorkout();
      return null;
    };
    renderWithProviders(<Probe />);

    act(() => {
      ctxApi!.recordExerciseSetWeight('back_squat', 100, 5, '2026-12-01');
    });
    const backupJson = ctxApi!.exportUserData();
    expect(backupJson.length).toBeGreaterThan(10);

    window.localStorage.clear();
    let imported = false;
    act(() => {
      imported = ctxApi!.importUserData(backupJson);
    });
    expect(imported).toBe(true);
    const restoredSquat = ctxApi!.variantWeights.back_squat.history[0];
    expect(restoredSquat.date).toBe('2026-12-01');
    expect(restoredSquat.timestampMs).toBeUndefined();
    expect(ctxApi!.getLastRecordedWeightForVariant('back_squat')).toBe(100);
  });
});
