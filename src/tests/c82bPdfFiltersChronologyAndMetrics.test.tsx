// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '../context/ThemeContext';
import { WorkoutProvider } from '../context/WorkoutContext';
import { HeartRateProvider } from '../context/HeartRateContext';
import { WorkoutHistoryView } from '../components/WorkoutHistoryView';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { buildExerciseSemanticSnapshot } from '../utils/semanticSnapshot';
import { calculateSessionCalories, DEFAULT_USER_PROFILE } from '../utils/calorieCalculator';
import {
  buildWorkoutPdfReportData,
  generateWorkoutStatisticsPdf
} from '../utils/pdfExport';
import { STORAGE_KEYS } from '../utils/storagePersistence';
import type {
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

const BASE_TIME = Date.parse('2026-11-28T12:00:00.000Z');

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

function makeCompletedSets(count: number, weight: number | null, reps: number | null): SetEntry[] {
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
  const defaultDate = overrides.date ?? '2026-11-27T10:00:00.000Z';
  const parsedDefault = Date.parse(defaultDate);
  const baseStart =
    overrides.startTime ??
    (Number.isFinite(parsedDefault) ? parsedDefault : Date.parse('2026-11-27T10:00:00.000Z'));
  const baseEnd = 'endTime' in overrides ? overrides.endTime : baseStart + 45 * 60 * 1000;

  return {
    id: 'sess_b1',
    routineId: 'r_b1',
    routineTitle: 'Seduta B1',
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

function renderHistoryView() {
  return render(
    <ThemeProvider>
      <WorkoutProvider>
        <HeartRateProvider>
          <WorkoutHistoryView />
        </HeartRateProvider>
      </WorkoutProvider>
    </ThemeProvider>
  );
}

function selectCategoryFilter(label: string) {
  if (!screen.queryByText('Filtra per categoria')) {
    const triggerBtn = screen
      .getAllByRole('button')
      .find(btn => Boolean(btn.querySelector('svg.lucide-sliders-horizontal')));
    if (!triggerBtn) {
      throw new Error('Trigger filtro categoria non trovato');
    }
    fireEvent.click(triggerBtn);
  }
  const drawer = screen.getByText('Filtra per categoria').closest('div')!.parentElement!;
  fireEvent.click(within(drawer).getByRole('button', { name: label }));
}

describe('FASE C.8.2-B1 — Coerenza filtri, reset PR e integrità metriche nel PDF', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(BASE_TIME);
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

  it('T-B1-01 — Filtro con 0 risultati: pulsante PDF disabilitato e nessun fallback su sessionLogs non filtrato', async () => {
    const oldSession = makeSession({
      id: 'sess_old_b1',
      date: '2026-10-01T10:00:00.000Z',
      startTime: Date.parse('2026-10-01T10:00:00.000Z'),
      exerciseLogs: [
        withS1Snapshot({
          variantId: 'back_squat',
          variantName: 'Back Squat',
          isFondamentale: true,
          sets: makeCompletedSets(2, 100, 5)
        })
      ]
    });

    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([oldSession]));
    renderHistoryView();

    const pdfBtn = screen.getByRole('button', { name: 'PDF' });
    expect(pdfBtn).not.toBeDisabled();

    // Attiva filtro 7g -> 0 sedute visualizzate
    fireEvent.click(screen.getByRole('button', { name: '7g' }));
    expect(screen.getByRole('button', { name: 'Diario (0)' })).toBeInTheDocument();

    expect(pdfBtn).toBeDisabled();
    fireEvent.click(pdfBtn);
    await Promise.resolve();
    expect(pdfMocks.savedFiles).toHaveLength(0);
    expect(pdfMocks.textCalls).toHaveLength(0);
  });

  it('T-B1-02 — Filtro categoria su seduta mista esclude cardio/metcon e blocchi di altre categorie nel PDF', async () => {
    const mixedSession = makeSession({
      id: 'sess_mixed_b1',
      date: '2026-11-27T10:00:00.000Z',
      exerciseLogs: [
        withS1Snapshot({
          variantId: 'back_squat',
          variantName: 'Back Squat',
          isFondamentale: true,
          sets: makeCompletedSets(2, 100, 5) // 1000 kg (fondamentale)
        }),
        withS1Snapshot({
          variantId: 'curl_bilanciere',
          variantName: 'Curl bilanciere',
          isFondamentale: false,
          sets: makeCompletedSets(1, 30, 10) // 300 kg (braccia)
        }),
        withS1Snapshot({
          variantId: 'vogatore_metcon',
          variantName: 'Vogatore Concept2 (RowErg)',
          isFondamentale: false,
          sets: makeCompletedSets(1, 500, 1) // categoria cardio
        }),
        // Blocco S2 privo di snapshot: escluso sotto filtro categoria attivo
        {
          variantId: 'panca_piana',
          variantName: 'Panca Legacy S2',
          isFondamentale: true,
          sets: makeCompletedSets(1, 80, 5)
        }
      ],
      cardioLog: {
        equipment: 'air_bike',
        durationMin: 20,
        distanceMeters: 4000,
        caloriesKcal: 220,
        sensations: 'Regolare',
        executionStatus: 'completed'
      },
      metconLog: {
        title: 'AMRAP Test',
        type: 'amrap',
        movements: [{ name: 'Kettlebell Swing', repsOrDist: '15' }],
        roundsCompleted: 6,
        partialReps: 0,
        elapsedTimeSec: 600,
        sensations: 'Intenso',
        executionStatus: 'completed'
      }
    });

    const fondReport = buildWorkoutPdfReportData({
      sessionLogs: [mixedSession],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'FONDAMENTALI',
      exerciseTypeFilter: 'fondamentale',
      userProfile: PROFILE
    });

    expect(fondReport.verifiedVolumeKg).toBe(1000);
    expect(fondReport.totalSetsCompleted).toBe(2);
    expect(fondReport.totalCardioMinutes).toBe(0);
    expect(fondReport.totalCardioCalories).toBe(0);
    expect(fondReport.totalCardioMeters).toBe(0);
    expect(fondReport.totalMetconRounds).toBe(0);
    expect(fondReport.totalMetconSessions).toBe(0);
    expect(fondReport.exercises.map(e => e.variantName)).toEqual(['Back Squat']);

    const cardioReport = buildWorkoutPdfReportData({
      sessionLogs: [mixedSession],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'CARDIO',
      exerciseTypeFilter: 'cardio',
      userProfile: PROFILE
    });

    expect(cardioReport.verifiedVolumeKg).toBe(0);
    expect(cardioReport.totalCardioMinutes).toBe(20);
    expect(cardioReport.totalCardioCalories).toBe(220);
    expect(cardioReport.totalCardioMeters).toBe(4000);
    expect(cardioReport.totalMetconRounds).toBe(0);
    expect(cardioReport.totalMetconSessions).toBe(0);
    expect(cardioReport.exercises.map(e => e.variantName)).toEqual([
      'Vogatore Concept2 (RowErg)'
    ]);

    const bwSession = makeSession({
      id: 'sess_bw_b1',
      exerciseLogs: [
        withS1Snapshot({
          variantId: 'trazioni_sbarra',
          variantName: 'Trazioni alla sbarra',
          isFondamentale: true,
          sets: makeCompletedSets(1, 0, 10)
        }),
        withS1Snapshot({
          variantId: 'back_squat',
          variantName: 'Back Squat',
          isFondamentale: true,
          sets: makeCompletedSets(1, 100, 5)
        })
      ]
    });
    const bwReport = buildWorkoutPdfReportData({
      sessionLogs: [bwSession],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'CORPO LIBERO',
      exerciseTypeFilter: 'corpo_libero',
      userProfile: PROFILE
    });
    expect(bwReport.exercises.map(e => e.variantName)).toEqual(['Trazioni alla sbarra']);

    // Verifica integrazione end-to-end dal pulsante PDF di WorkoutHistoryView
    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([mixedSession]));
    renderHistoryView();
    selectCategoryFilter('Fondamentali');

    fireEvent.click(screen.getByRole('button', { name: 'PDF' }));
    await waitFor(() => expect(pdfMocks.savedFiles).toHaveLength(1));

    expect(pdfMocks.textCalls.some(t => t.includes('1,000 kg') || t.includes('1.000 kg'))).toBe(true);
    expect(pdfMocks.textCalls.some(t => t.includes('220 kcal'))).toBe(false);
    expect(pdfMocks.textCalls.some(t => t.includes('6 round'))).toBe(false);
  });

  it('T-B1-03 — Sedute escluse dal filtro temporale non rientrano tramite variantWeights come orfani S2', async () => {
    const recentSession = makeSession({
      id: 'sess_recent_b1',
      date: '2026-11-27T10:00:00.000Z',
      startTime: Date.parse('2026-11-27T10:00:00.000Z'),
      exerciseLogs: [
        withS1Snapshot({
          variantId: 'back_squat',
          variantName: 'Back Squat',
          isFondamentale: true,
          sets: makeCompletedSets(1, 100, 5) // 500 kg
        })
      ]
    });

    const excludedOldSession = makeSession({
      id: 'sess_old_excluded_b1',
      date: '2026-10-15T10:00:00.000Z',
      startTime: Date.parse('2026-10-15T10:00:00.000Z'),
      exerciseLogs: [
        withS1Snapshot({
          variantId: 'panca_piana',
          variantName: 'Panca Piana Antica',
          isFondamentale: true,
          sets: makeCompletedSets(1, 90, 5) // 450 kg
        })
      ]
    });

    const variantWeights: Record<string, ExerciseVariantStats> = {
      panca_piana: {
        variantId: 'panca_piana',
        variantName: 'Panca Piana Antica',
        maxWeightKg: 90,
        lastUsedWeightKg: 90,
        lastUsedReps: 5,
        lastTrainedDate: '2026-10-15T10:00:00.000Z',
        progressionStreak: 0,
        history: [
          {
            date: '2026-10-15T10:00:00.000Z',
            timestampMs: Date.parse('2026-10-15T10:00:00.000Z'),
            sessionId: 'sess_old_excluded_b1',
            source: 'session',
            sets: [{ weight: 90, reps: 5, completed: true }],
            maxWeight: 90,
            volumeKg: 450
          }
        ]
      }
    };

    const report = buildWorkoutPdfReportData({
      sessionLogs: [recentSession],
      allSessionIds: [recentSession.id, excludedOldSession.id],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights,
      timeFilterLabel: 'Ultimi 7 giorni',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });

    expect(report.verifiedVolumeKg).toBe(500);
    expect(report.unverifiedHistoricalVolumeUnknownUnit).toBe(0);
    expect(report.exercises.some(e => e.variantId === 'panca_piana')).toBe(false);

    window.localStorage.setItem(
      STORAGE_KEYS.SESSION_LOGS,
      JSON.stringify([recentSession, excludedOldSession])
    );
    window.localStorage.setItem(STORAGE_KEYS.VARIANT_WEIGHTS, JSON.stringify(variantWeights));
    renderHistoryView();
    fireEvent.click(screen.getByRole('button', { name: '7g' }));
    fireEvent.click(screen.getByRole('button', { name: 'PDF' }));
    await waitFor(() => expect(pdfMocks.savedFiles).toHaveLength(1));

    expect(pdfMocks.textCalls.some(t => t.includes('Panca Piana Antica'))).toBe(false);
    expect(pdfMocks.textCalls.some(t => t.includes('450'))).toBe(false);
  });

  it('T-B1-04 — prsResetAt esclude record orfani/manuali pre-reset e untimed, mantenendo i post-reset', async () => {
    const resetAt = Date.parse('2026-11-20T12:00:00.000Z');
    const preResetSession = makeSession({
      id: 'sess_pre_reset_preserved',
      date: '2026-11-18T10:00:00.000Z',
      startTime: Date.parse('2026-11-18T10:00:00.000Z'),
      exerciseLogs: [
        withS1Snapshot({
          variantId: 'back_squat',
          variantName: 'Back Squat',
          isFondamentale: true,
          sets: makeCompletedSets(1, 100, 5) // 500 kg: sessione storica preservata
        })
      ]
    });

    const manualPreSnap = buildExerciseSemanticSnapshot({
      item: {
        variantId: 'panca_piana',
        variantName: 'Panca Manuale',
        sets: makeCompletedSets(1, 150, 5)
      },
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: PROFILE
    });
    const manualUntimedSnap = buildExerciseSemanticSnapshot({
      item: {
        variantId: 'panca_piana',
        variantName: 'Panca Manuale',
        sets: makeCompletedSets(1, 140, 5)
      },
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: PROFILE
    });
    const manualPostSnap = buildExerciseSemanticSnapshot({
      item: {
        variantId: 'panca_piana',
        variantName: 'Panca Manuale',
        sets: makeCompletedSets(1, 110, 4)
      },
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: PROFILE
    });

    const variantWeights: Record<string, ExerciseVariantStats> = {
      panca_piana: {
        variantId: 'panca_piana',
        variantName: 'Panca Manuale',
        maxWeightKg: 110,
        lastUsedWeightKg: 110,
        lastUsedReps: 4,
        lastTrainedDate: '2026-11-22T10:00:00.000Z',
        progressionStreak: 0,
        history: [
          {
            date: '2026-11-10T10:00:00.000Z',
            timestampMs: Date.parse('2026-11-10T10:00:00.000Z'), // pre-reset -> escluso
            source: 'manual',
            manualSnapshot: manualPreSnap,
            sets: [{ weight: 150, reps: 5, completed: true }],
            maxWeight: 150,
            volumeKg: 750
          },
          {
            date: '',
            source: 'manual',
            manualSnapshot: manualUntimedSnap, // untimed -> escluso con prsResetAt attivo
            sets: [{ weight: 140, reps: 5, completed: true }],
            maxWeight: 140,
            volumeKg: 700
          },
          {
            date: '2026-11-22T10:00:00.000Z',
            timestampMs: Date.parse('2026-11-22T10:00:00.000Z'), // post-reset -> incluso
            source: 'manual',
            manualSnapshot: manualPostSnap,
            sets: [{ weight: 110, reps: 4, completed: true }],
            maxWeight: 110,
            volumeKg: 440
          }
        ]
      }
    };

    const report = buildWorkoutPdfReportData({
      sessionLogs: [preResetSession],
      allSessionIds: [preResetSession.id],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights,
      prsResetAt: resetAt,
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });

    // Sessione pre-reset preservata (500 kg) + sola voce manuale post-reset (440 kg) = 940 kg
    expect(report.verifiedVolumeKg).toBe(940);
    const pancaBucket = report.exercises.find(e => e.variantId === 'panca_piana')!;
    expect(pancaBucket.verifiedVolumeKg).toBe(440);
    expect(pancaBucket.maxValueLabel).toBe('110 kg');
    expect(pancaBucket.totalSets).toBe(1);

    // Verifica propagazione prsResetAt da WorkoutHistoryView -> generateWorkoutStatisticsPdf
    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([preResetSession]));
    window.localStorage.setItem(STORAGE_KEYS.VARIANT_WEIGHTS, JSON.stringify(variantWeights));
    window.localStorage.setItem(STORAGE_KEYS.PRS_RESET_AT, JSON.stringify(resetAt));
    renderHistoryView();
    fireEvent.click(screen.getByRole('button', { name: 'PDF' }));
    await waitFor(() => expect(pdfMocks.savedFiles).toHaveLength(1));

    expect(pdfMocks.textCalls.some(t => t.includes('150 kg'))).toBe(false);
    expect(pdfMocks.textCalls.some(t => t.includes('140 kg'))).toBe(false);
    expect(pdfMocks.textCalls.some(t => t.includes('110 kg'))).toBe(true);
    expect(pdfMocks.textCalls.some(t => t.includes('940 kg'))).toBe(true);
  });

  it('T-B1-05 — Cardio e METCON pianificati o saltati vengono esclusi dalle metriche PDF', () => {
    const plannedSkippedSession = makeSession({
      id: 'sess_planned_skipped',
      cardioLog: {
        equipment: 'vogatore',
        durationMin: 30,
        distanceMeters: 6000,
        caloriesKcal: 350,
        sensations: '',
        executionStatus: 'planned'
      },
      metconLog: {
        title: 'EMOM 10',
        type: 'emom',
        movements: [{ name: 'Burpees', repsOrDist: '10' }],
        roundsCompleted: 10,
        partialReps: 0,
        elapsedTimeSec: 600,
        sensations: '',
        executionStatus: 'skipped'
      }
    });

    const plannedMetconSession = makeSession({
      id: 'sess_planned_metcon',
      metconLog: {
        title: 'AMRAP Planned',
        type: 'amrap',
        movements: [{ name: 'Air Squat', repsOrDist: '20' }],
        roundsCompleted: 5,
        partialReps: 0,
        elapsedTimeSec: 0,
        sensations: '',
        executionStatus: 'planned'
      }
    });

    const report = buildWorkoutPdfReportData({
      sessionLogs: [plannedSkippedSession, plannedMetconSession],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });

    expect(report.totalCardioMinutes).toBe(0);
    expect(report.totalCardioCalories).toBe(0);
    expect(report.totalCardioMeters).toBe(0);
    expect(report.totalMetconRounds).toBe(0);
    expect(report.totalMetconSessions).toBe(0);
  });

  it('T-B1-06 — Calorie cardio puro allineate a WorkoutHistoryView e HR simulata ignorata', () => {
    const pureCardioNoStoredKcal = makeSession({
      id: 'sess_pure_cardio_calc',
      durationSec: 1200,
      exerciseLogs: [],
      cardioLog: {
        equipment: 'vogatore',
        durationMin: 20,
        distanceMeters: 4500,
        caloriesKcal: 0,
        sensations: 'Forte',
        executionStatus: 'completed'
      },
      heartRateData: {
        isSimulated: true,
        avgBpm: 162,
        maxBpm: 178,
        minBpm: 120,
        samples: [{ timestamp: BASE_TIME - 1000, workoutSecond: 10, bpm: 162, isSimulated: true }]
      }
    });

    const pureCardioEstimated = makeSession({
      id: 'sess_pure_cardio_est',
      durationSec: 900,
      exerciseLogs: [],
      estimatedCaloriesKcal: 245,
      cardioLog: {
        equipment: 'air_bike',
        durationMin: 15,
        distanceMeters: 0,
        caloriesKcal: 180,
        sensations: 'Intenso',
        executionStatus: 'completed'
      }
    });

    const mixedCardioAndWeights = makeSession({
      id: 'sess_mixed_kcal',
      estimatedCaloriesKcal: 420,
      exerciseLogs: [
        withS1Snapshot({
          variantId: 'back_squat',
          variantName: 'Back Squat',
          isFondamentale: true,
          sets: makeCompletedSets(1, 100, 5)
        })
      ],
      cardioLog: {
        equipment: 'tapis_roulant',
        durationMin: 10,
        distanceMeters: 1500,
        caloriesKcal: 115,
        sensations: 'Defaticamento',
        executionStatus: 'completed'
      }
    });

    const expectedCalculatedPure = calculateSessionCalories(
      pureCardioNoStoredKcal,
      INITIAL_EXERCISE_VARIANTS,
      PROFILE
    ).totalKcal;
    expect(expectedCalculatedPure).toBeGreaterThan(0);

    const report = buildWorkoutPdfReportData({
      sessionLogs: [pureCardioNoStoredKcal, pureCardioEstimated, mixedCardioAndWeights],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });

    expect(report.totalCardioMinutes).toBe(45);
    expect(report.totalCardioCalories).toBe(expectedCalculatedPure + 245 + 115);
    expect(report.hrSessionsCount).toBe(0);
    expect(report.avgBpmOverall).toBe(0);
  });

  it('T-B1-07 — Orfani variantWeights richiedono completed===true e sets:[] + volumeKg>0 non contamina set validi', () => {
    const manualSnap = buildExerciseSemanticSnapshot({
      item: { variantId: 'panca_piana', variantName: 'Panca Piana', sets: [] },
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: PROFILE
    });

    const variantWeights: Record<string, ExerciseVariantStats> = {
      // Bucket S1 manuale con 1 voce valida (80kg x 10) + 1 voce sets:[] con volumeKg>0 (non deve azzerare totalReps!)
      panca_piana: {
        variantId: 'panca_piana',
        variantName: 'Panca Piana',
        maxWeightKg: 80,
        lastUsedWeightKg: 80,
        lastUsedReps: 10,
        lastTrainedDate: '2026-11-26T10:00:00.000Z',
        progressionStreak: 0,
        history: [
          {
            date: '2026-11-25T10:00:00.000Z',
            timestampMs: Date.parse('2026-11-25T10:00:00.000Z'),
            source: 'manual',
            manualSnapshot: manualSnap,
            sets: [{ weight: 80, reps: 10, completed: true }],
            maxWeight: 80,
            volumeKg: 800
          },
          {
            date: '2026-11-26T10:00:00.000Z',
            timestampMs: Date.parse('2026-11-26T10:00:00.000Z'),
            source: 'manual',
            manualSnapshot: manualSnap,
            sets: [],
            maxWeight: 80,
            volumeKg: 400
          }
        ]
      },
      // Set non completato (completed: false) e set privo di completed===true: ignorati!
      stacco_non_completato: {
        variantId: 'stacco_terra',
        variantName: 'Stacco da Terra',
        maxWeightKg: 200,
        lastUsedWeightKg: 200,
        lastUsedReps: 5,
        lastTrainedDate: '2026-11-26T10:00:00.000Z',
        progressionStreak: 0,
        history: [
          {
            date: '2026-11-26T10:00:00.000Z',
            timestampMs: Date.parse('2026-11-26T10:00:00.000Z'),
            source: 'manual',
            sets: [
              { weight: 200, reps: 5, completed: false },
              { weight: 180, reps: 5 } as unknown as VariantWeightHistoryEntry['sets'][number]
            ],
            maxWeight: 200,
            volumeKg: 0
          }
        ]
      },
      // S2 legacy orfano con solo volumeKg > 0 e sets: [] -> conserva volume S2 e maxWeight, totalReps resta null e totalSets 0
      rematore_legacy_setless: {
        variantId: 'rematore_bilanciere',
        variantName: 'Rematore Legacy',
        maxWeightKg: 70,
        lastUsedWeightKg: 70,
        lastUsedReps: 0,
        lastTrainedDate: '2026-11-24T10:00:00.000Z',
        progressionStreak: 0,
        history: [
          {
            date: '2026-11-24T10:00:00.000Z',
            timestampMs: Date.parse('2026-11-24T10:00:00.000Z'),
            sessionId: 'deleted_legacy_sess',
            source: 'session',
            sets: [],
            maxWeight: 70,
            volumeKg: 560
          }
        ]
      }
    };

    const report = buildWorkoutPdfReportData({
      sessionLogs: [],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights,
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });

    // Stacco non completato escluso del tutto
    expect(report.exercises.some(e => e.variantId === 'stacco_terra')).toBe(false);

    // Panca Piana mantiene totalReps = 10, maxDurationOrReps = 10, totalSets = 1 (non azzerati né falsati da sets:[])
    const panca = report.exercises.find(e => e.variantId === 'panca_piana')!;
    expect(panca.totalSets).toBe(1);
    expect(panca.totalReps).toBe(10);
    expect(panca.maxDurationOrReps).toBe(10);
    expect(panca.rawMaxWeight).toBe(80);
    expect(panca.lastDurationOrReps).toBe(10);

    // Rematore legacy S2 preserva ~560 non verificato senza inventare set/reps
    const rematore = report.exercises.find(e => e.variantId === 'rematore_bilanciere')!;
    expect(rematore.totalSets).toBe(0);
    expect(rematore.totalReps).toBeNull();
    expect(rematore.unverifiedHistoricalVolumeUnknownUnit).toBe(560);
    expect(rematore.maxValueLabel).toBe('70');
  });

  it('T-C82C-PDF — Banner pagina 1 non stampa "Volume verificato: 0 kg" quando ponderabile incompleto; preserva 0 kg esplicito', async () => {
    const incompleteSquat: ExerciseLogItem = withS1Snapshot({
      variantId: 'back_squat',
      variantName: 'Back Squat Incompleto',
      isFondamentale: true,
      sets: makeCompletedSets(1, 100, null)
    });
    const s2Item: ExerciseLogItem = {
      variantId: 'rematore_bilanciere',
      variantName: 'Rematore S2',
      isFondamentale: false,
      sets: makeCompletedSets(1, 60, 5)
    };
    const s2Stats: Record<string, ExerciseVariantStats> = {
      rematore_bilanciere: {
        variantId: 'rematore_bilanciere',
        variantName: 'Rematore S2',
        maxWeightKg: 60,
        lastUsedWeightKg: 60,
        lastUsedReps: 5,
        lastTrainedDate: '2026-11-27T10:00:00.000Z',
        progressionStreak: 0,
        history: [
          {
            date: '2026-11-27T10:00:00.000Z',
            timestampMs: Date.parse('2026-11-27T10:00:00.000Z'),
            sessionId: 'sess_inc_banner',
            source: 'session',
            sets: [{ weight: 60, reps: 5, completed: true }],
            maxWeight: 60,
            volumeKg: 300
          }
        ]
      }
    };

    // Caso 1: ponderabile kg incompleto + S2 (attiva banner secondario)
    await generateWorkoutStatisticsPdf({
      sessionLogs: [makeSession({ id: 'sess_inc_banner', exerciseLogs: [incompleteSquat, s2Item] })],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: s2Stats,
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });

    expect(pdfMocks.textCalls.some(t => t.includes('Volume verificato: — (dati set incompleti)'))).toBe(true);
    expect(pdfMocks.textCalls.some(t => t.includes('Volume verificato: 0 kg'))).toBe(false);

    // Caso 2: kg/lato completo (200) + ponderabile kg bilaterale incompleto (0 incompleto)
    pdfMocks.textCalls = [];
    const completeDumbbell: ExerciseLogItem = withS1Snapshot({
      variantId: 'panca_manubri',
      variantName: 'Panca Manubri',
      isFondamentale: true,
      sets: makeCompletedSets(1, 20, 10)
    });
    await generateWorkoutStatisticsPdf({
      sessionLogs: [
        makeSession({
          id: 'sess_inc_plus_perside',
          exerciseLogs: [incompleteSquat, completeDumbbell]
        })
      ],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });

    expect(pdfMocks.textCalls.some(t => t.includes('Volume verificato: — (dati set incompleti)'))).toBe(true);
    expect(pdfMocks.textCalls.some(t => t.includes('Volume verificato per lato: 200 kg/lato'))).toBe(true);
    expect(pdfMocks.textCalls.some(t => t.includes('Volume verificato: 0 kg'))).toBe(false);
    expect(pdfMocks.textCalls.some(t => t.trim() === '0 kg')).toBe(false);
    expect(pdfMocks.textCalls.some(t => t.trim() === '—')).toBe(true);

    // Caso 3: 0 kg esplicito completo + S2 -> deve mantenere "Volume verificato: 0 kg"
    pdfMocks.textCalls = [];
    const explicitZeroSquat: ExerciseLogItem = withS1Snapshot({
      variantId: 'back_squat',
      variantName: 'Back Squat Zero Esplicito',
      isFondamentale: true,
      sets: makeCompletedSets(1, 0, 5)
    });
    await generateWorkoutStatisticsPdf({
      sessionLogs: [
        makeSession({
          id: 'sess_inc_banner',
          exerciseLogs: [explicitZeroSquat, s2Item]
        })
      ],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: s2Stats,
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });

    expect(pdfMocks.textCalls.some(t => t.includes('Volume verificato: 0 kg'))).toBe(true);
    expect(pdfMocks.textCalls.some(t => t.includes('dati set incompleti'))).toBe(false);
  });

  it('T-B1.1-F2 — KPI e banner mantengono stati indipendenti per kg e kg/lato in tutti gli scenari (inclusi S2/S3)', async () => {
    const incompleteKg = withS1Snapshot({
      variantId: 'back_squat',
      variantName: 'Back Squat',
      isFondamentale: true,
      sets: makeCompletedSets(1, 100, null)
    });
    const positiveKg = withS1Snapshot({
      variantId: 'back_squat',
      variantName: 'Back Squat',
      isFondamentale: true,
      sets: makeCompletedSets(1, 100, 5) // 500 kg
    });
    const zeroKg = withS1Snapshot({
      variantId: 'back_squat',
      variantName: 'Back Squat',
      isFondamentale: true,
      sets: makeCompletedSets(1, 0, 5) // 0 kg completo
    });

    const incompletePerSide = withS1Snapshot({
      variantId: 'panca_manubri',
      variantName: 'Panca Manubri',
      isFondamentale: true,
      sets: makeCompletedSets(1, 20, null)
    });
    const positivePerSide = withS1Snapshot({
      variantId: 'panca_manubri',
      variantName: 'Panca Manubri',
      isFondamentale: true,
      sets: makeCompletedSets(1, 20, 10) // 200 kg/lato
    });
    const zeroPerSide = withS1Snapshot({
      variantId: 'panca_manubri',
      variantName: 'Panca Manubri',
      isFondamentale: true,
      sets: makeCompletedSets(1, 0, 10) // 0 kg/lato completo
    });

    const s2Unknown: ExerciseLogItem = {
      variantId: 'rematore_bilanciere',
      variantName: 'Rematore S2',
      isFondamentale: false,
      sets: makeCompletedSets(1, 60, 5)
    };
    const s3Corrupted: ExerciseLogItem = {
      variantId: 'curl_bilanciere',
      variantName: 'Curl S3',
      isFondamentale: false,
      sets: makeCompletedSets(1, 20, 10),
      semanticSnapshot: { corrupted: true } as unknown as ExerciseLogItem['semanticSnapshot']
    };
    const s2Stats: Record<string, ExerciseVariantStats> = {
      rematore_bilanciere: {
        variantId: 'rematore_bilanciere',
        variantName: 'Rematore S2',
        maxWeightKg: 60,
        lastUsedWeightKg: 60,
        lastUsedReps: 5,
        lastTrainedDate: '2026-11-27T10:00:00.000Z',
        progressionStreak: 0,
        history: [
          {
            date: '2026-11-27T10:00:00.000Z',
            timestampMs: Date.parse('2026-11-27T10:00:00.000Z'),
            sessionId: 'sess_f2_s2s3',
            source: 'session',
            sets: [{ weight: 60, reps: 5, completed: true }],
            maxWeight: 60,
            volumeKg: 300
          }
        ]
      }
    };

    // 1. kg incompleto + kg/lato positivo (+ S2/S3)
    pdfMocks.textCalls = [];
    await generateWorkoutStatisticsPdf({
      sessionLogs: [
        makeSession({
          id: 'sess_f2_s2s3',
          exerciseLogs: [incompleteKg, positivePerSide, s2Unknown, s3Corrupted]
        })
      ],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: s2Stats,
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });
    expect(pdfMocks.textCalls.some(t => t.trim() === '—')).toBe(true);
    expect(pdfMocks.textCalls.some(t => t.trim() === '0 kg')).toBe(false);
    expect(pdfMocks.textCalls.some(t => t.includes('Volume verificato: — (dati set incompleti)'))).toBe(true);
    expect(pdfMocks.textCalls.some(t => t.includes('Volume verificato per lato: 200 kg/lato'))).toBe(true);
    expect(pdfMocks.textCalls.some(t => t.includes('Volume verificato: 0 kg'))).toBe(false);
    expect(pdfMocks.textCalls.some(t => t.includes('~300'))).toBe(true);
    expect(pdfMocks.textCalls.some(t => t.includes('Snapshot non validi (S3): 1'))).toBe(true);

    // 2. kg zero verificato + kg/lato incompleto (anche senza S2/S3)
    pdfMocks.textCalls = [];
    await generateWorkoutStatisticsPdf({
      sessionLogs: [
        makeSession({
          id: 'sess_f2_2',
          exerciseLogs: [zeroKg, incompletePerSide]
        })
      ],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });
    expect(pdfMocks.textCalls.some(t => t.trim() === '0 kg')).toBe(true);
    expect(pdfMocks.textCalls.some(t => t.includes('Per lato: dati set incompleti'))).toBe(true);
    expect(pdfMocks.textCalls.some(t => t.includes('Volume verificato: 0 kg'))).toBe(true);
    expect(
      pdfMocks.textCalls.some(t => t.includes('Volume verificato per lato: — (dati set incompleti)'))
    ).toBe(true);
    expect(pdfMocks.textCalls.some(t => t.includes('Volume verificato: — (dati set incompleti)'))).toBe(
      false
    );

    // 3. entrambi incompleti (+ S2/S3)
    pdfMocks.textCalls = [];
    await generateWorkoutStatisticsPdf({
      sessionLogs: [
        makeSession({
          id: 'sess_f2_s2s3',
          exerciseLogs: [incompleteKg, incompletePerSide, s2Unknown, s3Corrupted]
        })
      ],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: s2Stats,
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });
    expect(pdfMocks.textCalls.some(t => t.trim() === '—')).toBe(true);
    expect(pdfMocks.textCalls.some(t => t.trim() === '0 kg')).toBe(false);
    expect(pdfMocks.textCalls.some(t => t.includes('Volume verificato: — (dati set incompleti)'))).toBe(
      true
    );
    expect(
      pdfMocks.textCalls.some(t => t.includes('Volume verificato per lato: — (dati set incompleti)'))
    ).toBe(true);

    // 4. entrambi completi e positivi
    pdfMocks.textCalls = [];
    await generateWorkoutStatisticsPdf({
      sessionLogs: [
        makeSession({
          id: 'sess_f2_4',
          exerciseLogs: [positiveKg, positivePerSide]
        })
      ],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });
    expect(pdfMocks.textCalls.some(t => t.trim() === '500 kg')).toBe(true);
    expect(pdfMocks.textCalls.some(t => t.includes('Per lato: 200 kg/lato'))).toBe(true);
    expect(pdfMocks.textCalls.some(t => t.includes('Volume verificato: 500 kg'))).toBe(true);
    expect(pdfMocks.textCalls.some(t => t.includes('Volume verificato per lato: 200 kg/lato'))).toBe(true);
    expect(pdfMocks.textCalls.some(t => t.includes('dati set incompleti'))).toBe(false);

    // 5. entrambi completi e pari a zero
    pdfMocks.textCalls = [];
    await generateWorkoutStatisticsPdf({
      sessionLogs: [
        makeSession({
          id: 'sess_f2_5',
          exerciseLogs: [zeroKg, zeroPerSide]
        })
      ],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });
    expect(pdfMocks.textCalls.some(t => t.trim() === '0 kg')).toBe(true);
    expect(pdfMocks.textCalls.some(t => t.includes('Per lato: 0 kg/lato'))).toBe(true);
    expect(pdfMocks.textCalls.some(t => t.includes('Volume verificato: 0 kg'))).toBe(true);
    expect(pdfMocks.textCalls.some(t => t.includes('Volume verificato per lato: 0 kg/lato'))).toBe(true);
    expect(pdfMocks.textCalls.some(t => t.includes('dati set incompleti'))).toBe(false);
  });

  it('T-B1.1-F3 — Record con set presenti tutti non completati e volume/maxWeight residui vengono esclusi, preservando i legacy setless', () => {
    const manualSquatSnap = buildExerciseSemanticSnapshot({
      item: { variantId: 'back_squat', variantName: 'Back Squat', sets: [] },
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: PROFILE
    });

    const variantWeights: Record<string, ExerciseVariantStats> = {
      // Caso A1: tutti completed: false con volumeKg residuo > 0 e maxWeight > 0 (S2)
      stacco_uncompleted_with_vol: {
        variantId: 'stacco_terra',
        variantName: 'Stacco Non Eseguito',
        maxWeightKg: 200,
        lastUsedWeightKg: 200,
        lastUsedReps: 5,
        lastTrainedDate: '2026-11-27T10:00:00.000Z',
        progressionStreak: 0,
        history: [
          {
            date: '2026-11-27T10:00:00.000Z',
            timestampMs: Date.parse('2026-11-27T10:00:00.000Z'),
            source: 'manual',
            sets: [{ weight: 200, reps: 5, completed: false }],
            maxWeight: 200,
            volumeKg: 1000
          }
        ]
      },
      // Caso A2: set privo di completed === true con maxWeight e volumeKg residui su S1 manuale
      squat_missing_completed_flag: {
        variantId: 'back_squat',
        variantName: 'Back Squat Non Confermato',
        maxWeightKg: 180,
        lastUsedWeightKg: 180,
        lastUsedReps: 3,
        lastTrainedDate: '2026-11-27T10:00:00.000Z',
        progressionStreak: 0,
        history: [
          {
            date: '2026-11-27T10:00:00.000Z',
            timestampMs: Date.parse('2026-11-27T10:00:00.000Z'),
            source: 'manual',
            manualSnapshot: manualSquatSnap,
            sets: [
              { weight: 180, reps: 3 } as unknown as VariantWeightHistoryEntry['sets'][number]
            ],
            maxWeight: 180,
            volumeKg: 540
          }
        ]
      },
      // Caso B: record autenticamente setless (sets: [] e undefined) con volume storico legacy > 0
      rematore_setless_legacy: {
        variantId: 'rematore_bilanciere',
        variantName: 'Rematore Legacy Setless',
        maxWeightKg: 75,
        lastUsedWeightKg: 75,
        lastUsedReps: 0,
        lastTrainedDate: '2026-11-25T10:00:00.000Z',
        progressionStreak: 0,
        history: [
          {
            date: '2026-11-25T10:00:00.000Z',
            timestampMs: Date.parse('2026-11-25T10:00:00.000Z'),
            sessionId: 'legacy_deleted_1',
            source: 'session',
            sets: [],
            maxWeight: 75,
            volumeKg: 600
          },
          {
            date: '2026-11-24T10:00:00.000Z',
            timestampMs: Date.parse('2026-11-24T10:00:00.000Z'),
            sessionId: 'legacy_deleted_2',
            source: 'session',
            maxWeight: 65,
            volumeKg: 325
          } as unknown as VariantWeightHistoryEntry
        ]
      }
    };

    const report = buildWorkoutPdfReportData({
      sessionLogs: [],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights,
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });

    expect(report.totalSetsCompleted).toBe(0);
    expect(report.verifiedVolumeKg).toBe(0);
    expect(report.exercises.some(e => e.variantId === 'stacco_terra')).toBe(false);
    expect(report.exercises.some(e => e.variantId === 'back_squat')).toBe(false);
    expect(report.unverifiedHistoricalVolumeUnknownUnit).toBe(925);

    const legacyRematore = report.exercises.find(e => e.variantId === 'rematore_bilanciere')!;
    expect(legacyRematore).toBeDefined();
    expect(legacyRematore.totalSets).toBe(0);
    expect(legacyRematore.totalReps).toBeNull();
    expect(legacyRematore.rawMaxWeight).toBe(75);
    expect(legacyRematore.unverifiedHistoricalVolumeUnknownUnit).toBe(925);
    expect(legacyRematore.volumeOrMetricLabel).toBe('~925 non verif.');
  });

  it('T-B1.1-F4a — Record setless con maxWeight superiore non contamina rawMaxWeight nei bucket con set verificati', () => {
    const manualBenchSnap = buildExerciseSemanticSnapshot({
      item: { variantId: 'panca_piana', variantName: 'Panca Piana', sets: [] },
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: PROFILE
    });

    // Ordine 1: record verificato prima, setless con maxWeight superiore (150 > 80) dopo
    const orderVerifiedFirst: Record<string, ExerciseVariantStats> = {
      panca_piana: {
        variantId: 'panca_piana',
        variantName: 'Panca Piana',
        maxWeightKg: 150,
        lastUsedWeightKg: 80,
        lastUsedReps: 10,
        lastTrainedDate: '2026-11-27T10:00:00.000Z',
        progressionStreak: 0,
        history: [
          {
            date: '2026-11-26T10:00:00.000Z',
            timestampMs: Date.parse('2026-11-26T10:00:00.000Z'),
            source: 'manual',
            manualSnapshot: manualBenchSnap,
            sets: [{ weight: 80, reps: 10, completed: true }],
            maxWeight: 80,
            volumeKg: 800
          },
          {
            date: '2026-11-27T10:00:00.000Z',
            timestampMs: Date.parse('2026-11-27T10:00:00.000Z'),
            source: 'manual',
            manualSnapshot: manualBenchSnap,
            sets: [],
            maxWeight: 150,
            volumeKg: 450
          }
        ]
      }
    };

    const reportOrder1 = buildWorkoutPdfReportData({
      sessionLogs: [],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: orderVerifiedFirst,
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });
    const benchOrder1 = reportOrder1.exercises.find(e => e.variantId === 'panca_piana')!;
    expect(benchOrder1.rawMaxWeight).toBe(80);
    expect(benchOrder1.maxValueLabel).toBe('80 kg');
    expect(benchOrder1.totalSets).toBe(1);
    expect(benchOrder1.totalReps).toBe(10);

    // Ordine 2: setless con maxWeight superiore (150) prima, record verificato (80) dopo
    const orderSetlessFirst: Record<string, ExerciseVariantStats> = {
      panca_piana: {
        ...orderVerifiedFirst.panca_piana,
        history: [
          orderVerifiedFirst.panca_piana.history[1],
          orderVerifiedFirst.panca_piana.history[0]
        ]
      }
    };

    const reportOrder2 = buildWorkoutPdfReportData({
      sessionLogs: [],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: orderSetlessFirst,
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });
    const benchOrder2 = reportOrder2.exercises.find(e => e.variantId === 'panca_piana')!;
    expect(benchOrder2.rawMaxWeight).toBe(80);
    expect(benchOrder2.maxValueLabel).toBe('80 kg');
    expect(benchOrder2.totalSets).toBe(1);
    expect(benchOrder2.totalReps).toBe(10);
  });
});

