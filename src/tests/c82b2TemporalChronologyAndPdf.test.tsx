// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '../context/ThemeContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { HeartRateProvider } from '../context/HeartRateContext';
import { WorkoutHistoryView } from '../components/WorkoutHistoryView';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { buildExerciseSemanticSnapshot } from '../utils/semanticSnapshot';
import { DEFAULT_USER_PROFILE } from '../utils/calorieCalculator';
import {
  buildWorkoutPdfReportData,
  generateWorkoutStatisticsPdf,
  getSortedChartHistoryPoints,
  selectRecentPdfHistory
} from '../utils/pdfExport';
import {
  formatLocalDateNumeric,
  formatLocalDateShort,
  formatLocalIsoDateStamp,
  formatLocalMonthYearGroup,
  formatLocalSessionCardDate,
  getHistoryEntryTimestampMs,
  getSessionTimestampMs,
  isTimestampInTimeWindow,
  resolveTimeWindowStartMs
} from '../utils/temporal';
import { STORAGE_KEYS } from '../utils/storagePersistence';
import type {
  CardioUserProfile,
  ExerciseLogItem,
  ExerciseVariantStats,
  SetEntry,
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

const BASE_NOW = new Date(2026, 10, 28, 12, 0, 0, 0).getTime();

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
  const defaultDate = overrides.date ?? new Date(2026, 10, 27, 10, 0, 0, 0).toISOString();
  const parsed = Date.parse(defaultDate);
  const baseStart =
    overrides.startTime ??
    (Number.isFinite(parsed) && parsed > 0 ? parsed : new Date(2026, 10, 27, 10, 0, 0, 0).getTime());
  const baseEnd = 'endTime' in overrides ? overrides.endTime : baseStart + 45 * 60 * 1000;

  return {
    id: 'sess_b2',
    routineId: 'r_b2',
    routineTitle: 'Seduta B2',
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

describe('FASE C.8.2-B2 — Timestamp canonici, ordinamento cronologico deterministico e coerenza temporale Diario/PDF', () => {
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

  it('T-B2-01 — Risoluzione timestamp canonico (D1: endTime > startTime > date > null)', () => {
    const endMs = Date.parse('2026-11-28T00:30:00.000Z');
    const startMs = Date.parse('2026-11-27T23:45:00.000Z');
    const dateMs = Date.parse('2026-11-27T23:00:00.000Z');

    // Priorità completa: endTime vince su startTime e date
    expect(
      getSessionTimestampMs({
        endTime: endMs,
        startTime: startMs,
        date: '2026-11-27T23:00:00.000Z'
      })
    ).toBe(endMs);

    // Fallback endTime assente o non valido -> startTime
    expect(
      getSessionTimestampMs({
        endTime: 0,
        startTime: startMs,
        date: '2026-11-27T23:00:00.000Z'
      })
    ).toBe(startMs);
    expect(
      getSessionTimestampMs({
        endTime: Number.NaN,
        startTime: startMs,
        date: '2026-11-27T23:00:00.000Z'
      })
    ).toBe(startMs);

    // Fallback endTime e startTime non validi -> date
    expect(
      getSessionTimestampMs({
        endTime: -10,
        startTime: Number.POSITIVE_INFINITY,
        date: '2026-11-27T23:00:00.000Z'
      })
    ).toBe(dateMs);

    // Nessun campo valido (0, negativi, NaN, Infinity, stringa invalida, 1970 epoch 0) -> null
    expect(getSessionTimestampMs({ endTime: 0, startTime: 0, date: '' })).toBeNull();
    expect(getSessionTimestampMs({ endTime: -1, startTime: Number.NaN, date: 'non-valida' })).toBeNull();
    expect(
      getSessionTimestampMs({
        endTime: undefined,
        startTime: undefined as unknown as number,
        date: '1970-01-01T00:00:00.000Z'
      })
    ).toBeNull();

    // History entry: timestampMs > Date.parse(date) > null
    const histTs = Date.parse('2026-11-25T18:10:00.000Z');
    expect(
      getHistoryEntryTimestampMs({
        timestampMs: histTs,
        date: '2026-11-24T10:00:00.000Z'
      })
    ).toBe(histTs);
    expect(
      getHistoryEntryTimestampMs({
        timestampMs: 0,
        date: '2026-11-24T10:00:00.000Z'
      })
    ).toBe(Date.parse('2026-11-24T10:00:00.000Z'));
    expect(getHistoryEntryTimestampMs({ timestampMs: Number.NaN, date: 'invalid' })).toBeNull();
  });

  it('T-B2-02 — Ordinamento Diario deterministico (ordine cronologico inverso, mezzanotte, invalid/untimed)', () => {
    const tOld = new Date(2026, 10, 10, 18, 0, 0).getTime();
    const tMid = new Date(2026, 10, 25, 19, 0, 0).getTime();
    const tMidnightEnd = new Date(2026, 10, 28, 0, 25, 0).getTime();
    const tMidnightStart = new Date(2026, 10, 27, 23, 35, 0).getTime();

    const sOld = makeSession({
      id: 's_old',
      routineTitle: 'Seduta Vecchia 10 Nov',
      date: new Date(tOld).toISOString(),
      startTime: tOld,
      endTime: tOld + 3600000
    });
    const sMid = makeSession({
      id: 's_mid',
      routineTitle: 'Seduta Media 25 Nov',
      date: new Date(tMid).toISOString(),
      startTime: tMid,
      endTime: tMid + 3600000
    });
    const sMidnight = makeSession({
      id: 's_midnight',
      routineTitle: 'Seduta Mezzanotte 28 Nov',
      date: new Date(tMidnightStart).toISOString(),
      startTime: tMidnightStart,
      endTime: tMidnightEnd
    });
    const sUntimedInvalid = makeSession({
      id: 's_invalid',
      routineTitle: 'Seduta Senza Timestamp',
      date: 'data-corrotta',
      startTime: undefined,
      endTime: undefined
    });

    // Inserite dal più vecchio al più recente + invalido al centro
    window.localStorage.setItem(
      STORAGE_KEYS.SESSION_LOGS,
      JSON.stringify([sOld, sUntimedInvalid, sMid, sMidnight])
    );

    const { container } = renderHistoryView();

    const cardsBefore = Array.from(container.querySelectorAll('h3')).map(el => el.textContent);
    expect(cardsBefore).toEqual([
      'Seduta Mezzanotte 28 Nov',
      'Seduta Media 25 Nov',
      'Seduta Vecchia 10 Nov',
      'Seduta Senza Timestamp'
    ]);
    expect(screen.getByText('Altre sedute')).toBeInTheDocument();
    expect(screen.getByText('Data non disponibile')).toBeInTheDocument();

    // Attiva filtro 7g: la seduta invalida/untimed e quella vecchia (10 Nov) vengono escluse
    fireEvent.click(screen.getByRole('button', { name: '7g' }));
    expect(screen.getByRole('button', { name: 'Diario (2)' })).toBeInTheDocument();

    const cards7d = Array.from(container.querySelectorAll('h3')).map(el => el.textContent);
    expect(cards7d).toEqual(['Seduta Mezzanotte 28 Nov', 'Seduta Media 25 Nov']);
    expect(screen.queryByText('Seduta Senza Timestamp')).not.toBeInTheDocument();
    expect(screen.queryByText('Seduta Vecchia 10 Nov')).not.toBeInTheDocument();
  });

  it('T-B2-03 — Ultime 4 sedute PDF ("CRONOLOGIA ULTIME SEDUTE") sono sempre le 4 più recenti, mai slice su ordine input', async () => {
    const mkSquatSession = (id: string, tsMs: number, weight: number) =>
      makeSession({
        id,
        date: new Date(tsMs).toISOString(),
        startTime: tsMs - 1800000,
        endTime: tsMs,
        exerciseLogs: [
          withS1Snapshot({
            variantId: 'back_squat',
            variantName: 'Back Squat',
            isFondamentale: true,
            sets: makeCompletedSets(1, weight, 5)
          })
        ]
      });

    const d1 = new Date(2026, 9, 5, 10, 0).getTime(); // 05/10 -> 50 kg (esclusa dalle 4)
    const d2 = new Date(2026, 9, 12, 10, 0).getTime(); // 12/10 -> 60 kg (esclusa dalle 4)
    const d3 = new Date(2026, 10, 2, 10, 0).getTime(); // 02/11 -> 70 kg (#4 recente)
    const d4 = new Date(2026, 10, 10, 10, 0).getTime(); // 10/11 -> 80 kg (#3 recente)
    const d5 = new Date(2026, 10, 20, 9, 0).getTime(); // 20/11 mattina -> 90 kg (#2 recente)
    const d6 = new Date(2026, 10, 20, 20, 0).getTime(); // 20/11 sera (stesso giorno) -> 100 kg (#1 più recente)

    const sessionsOldestFirst = [
      mkSquatSession('s1', d1, 50),
      mkSquatSession('s2', d2, 60),
      mkSquatSession('s3', d3, 70),
      mkSquatSession('s4', d4, 80),
      mkSquatSession('s5', d5, 90),
      mkSquatSession('s6', d6, 100)
    ];

    const sessionsShuffled = [
      sessionsOldestFirst[3],
      sessionsOldestFirst[0],
      sessionsOldestFirst[5],
      sessionsOldestFirst[2],
      sessionsOldestFirst[4],
      sessionsOldestFirst[1]
    ];

    const vwUntimed: Record<string, ExerciseVariantStats> = {
      back_squat: {
        variantId: 'back_squat',
        variantName: 'Back Squat',
        maxWeightKg: 120,
        lastUsedWeightKg: 120,
        lastUsedReps: 5,
        lastTrainedDate: '',
        progressionStreak: 0,
        history: [
          {
            date: '',
            source: 'manual',
            manualSnapshot: buildExerciseSemanticSnapshot({
              item: {
                variantId: 'back_squat',
                variantName: 'Back Squat',
                sets: makeCompletedSets(1, 120, 5)
              },
              variants: INITIAL_EXERCISE_VARIANTS,
              userProfile: PROFILE
            }),
            sets: [{ weight: 120, reps: 5, completed: true }],
            maxWeight: 120,
            volumeKg: 600
          }
        ]
      }
    };

    const r1 = buildWorkoutPdfReportData({
      sessionLogs: sessionsOldestFirst,
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: vwUntimed,
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });
    const r2 = buildWorkoutPdfReportData({
      sessionLogs: sessionsShuffled,
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: vwUntimed,
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });

    const recent1 = selectRecentPdfHistory(r1.exercises[0].history, 4);
    const recent2 = selectRecentPdfHistory(r2.exercises[0].history, 4);

    // Le 4 più recenti in ordine decrescente: s6 (100), s5 (90), s4 (80), s3 (70); untimed escluso!
    expect(recent1.map(p => p.rawMaxWeight)).toEqual([100, 90, 80, 70]);
    expect(recent2.map(p => p.rawMaxWeight)).toEqual([100, 90, 80, 70]);
    expect(recent1[0].dateLabel).toBe(formatLocalDateShort(d6));
    expect(recent1[3].dateLabel).toBe(formatLocalDateShort(d3));

    // Genera il PDF reale (mocked jsPDF) con input oldest-first e verifica le card stampate
    await generateWorkoutStatisticsPdf({
      sessionLogs: sessionsOldestFirst,
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: vwUntimed,
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });

    const recentSectionIdx = pdfMocks.textCalls.indexOf('CRONOLOGIA ULTIME SEDUTE:');
    expect(recentSectionIdx).toBeGreaterThan(-1);
    const afterRecent = pdfMocks.textCalls.slice(recentSectionIdx + 1, recentSectionIdx + 14);
    expect(afterRecent).toContain('100 kg');
    expect(afterRecent).toContain('90 kg');
    expect(afterRecent).toContain('80 kg');
    expect(afterRecent).toContain('70 kg');
    expect(afterRecent).not.toContain('50 kg');
    expect(afterRecent).not.toContain('60 kg');
    expect(afterRecent).not.toContain('120 kg');

    // Solo record untimed -> selectRecentPdfHistory ritorna [] e stampa messaggio onesto
    pdfMocks.textCalls = [];
    await generateWorkoutStatisticsPdf({
      sessionLogs: [],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: vwUntimed,
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });
    expect(
      pdfMocks.textCalls.some(t =>
        t.includes('Nessuna seduta con data verificabile nella cronologia recente.')
      )
    ).toBe(true);
  });

  it('T-B2-04 — Punti grafici PDF ordinati dal più vecchio al più recente (incluso intra-giorno) ed esclusi untimed', async () => {
    const tMorning = new Date(2026, 10, 27, 10, 0, 0).getTime();
    const tEvening = new Date(2026, 10, 27, 19, 0, 0).getTime();

    const sEvening = makeSession({
      id: 'sess_even',
      date: new Date(tEvening).toISOString(),
      startTime: tEvening - 1800000,
      endTime: tEvening,
      exerciseLogs: [
        withS1Snapshot({
          variantId: 'panca_piana',
          variantName: 'Panca Piana',
          isFondamentale: true,
          sets: makeCompletedSets(1, 80, 5)
        })
      ]
    });
    const sMorning = makeSession({
      id: 'sess_morn',
      date: new Date(tMorning).toISOString(),
      startTime: tMorning - 1800000,
      endTime: tMorning,
      exerciseLogs: [
        withS1Snapshot({
          variantId: 'panca_piana',
          variantName: 'Panca Piana',
          isFondamentale: true,
          sets: makeCompletedSets(1, 60, 5)
        })
      ]
    });

    const vwUntimed: Record<string, ExerciseVariantStats> = {
      panca_piana: {
        variantId: 'panca_piana',
        variantName: 'Panca Piana',
        maxWeightKg: 113,
        lastUsedWeightKg: 113,
        lastUsedReps: 5,
        lastTrainedDate: '',
        progressionStreak: 0,
        history: [
          {
            date: 'data-invalida',
            source: 'manual',
            manualSnapshot: buildExerciseSemanticSnapshot({
              item: {
                variantId: 'panca_piana',
                variantName: 'Panca Piana',
                sets: makeCompletedSets(1, 113, 5)
              },
              variants: INITIAL_EXERCISE_VARIANTS,
              userProfile: PROFILE
            }),
            sets: [{ weight: 113, reps: 5, completed: true }],
            maxWeight: 113,
            volumeKg: 565
          }
        ]
      }
    };

    const report = buildWorkoutPdfReportData({
      sessionLogs: [sEvening, sMorning], // ordine inverso in input
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: vwUntimed,
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });

    const bench = report.exercises.find(e => e.variantId === 'panca_piana')!;
    const chartPoints = getSortedChartHistoryPoints(bench.history);
    expect(chartPoints.map(p => p.rawMaxWeight)).toEqual([60, 80]);
    expect(chartPoints.every(p => p.dateLabel !== '01/01')).toBe(true);
    expect(chartPoints.every(p => p.dateLabel === formatLocalDateShort(tMorning))).toBe(true);

    await generateWorkoutStatisticsPdf({
      sessionLogs: [sEvening, sMorning],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: vwUntimed,
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });

    // Nel canvas i punti devono comparire in ordine cronologico crescente: 60 kg poi 80 kg; 113 kg untimed non plottato!
    const idx60 = pdfMocks.canvasTextCalls.indexOf('60 kg');
    const idx80 = pdfMocks.canvasTextCalls.indexOf('80 kg');
    expect(idx60).toBeGreaterThan(-1);
    expect(idx80).toBeGreaterThan(idx60);
    expect(pdfMocks.canvasTextCalls).not.toContain('113 kg');
    expect(pdfMocks.canvasTextCalls).toContain('2 sedute registrate');
    expect(pdfMocks.canvasTextCalls).not.toContain('01/01');

    // Solo untimed: nessuna curva plottabile su canvas
    pdfMocks.canvasTextCalls = [];
    await generateWorkoutStatisticsPdf({
      sessionLogs: [],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: vwUntimed,
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });
    expect(
      pdfMocks.canvasTextCalls.some(t =>
        t.includes('Nessuna seduta datata disponibile per la curva temporale')
      )
    ).toBe(true);
  });

  it('T-B2-05 — Propagazione filtro temporale F1 su variantWeights manual/legacy/orfani e soglia inclusiva', async () => {
    const cutoff7d = resolveTimeWindowStartMs('7d', BASE_NOW)!;
    const recentManualTs = BASE_NOW - 2 * 24 * 3600 * 1000;
    const oldManualTs = BASE_NOW - 20 * 24 * 3600 * 1000;
    const exactCutoffTs = cutoff7d; // confine esatto -> INCLUSO (>=)
    const oldSessionTs = BASE_NOW - 35 * 24 * 3600 * 1000;

    const recentSession = makeSession({
      id: 'sess_recent_f1',
      date: new Date(BASE_NOW - 24 * 3600 * 1000).toISOString(),
      startTime: BASE_NOW - 24 * 3600 * 1000 - 1800000,
      endTime: BASE_NOW - 24 * 3600 * 1000,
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
      id: 'sess_old_excluded_f1',
      date: new Date(oldSessionTs).toISOString(),
      startTime: oldSessionTs - 1800000,
      endTime: oldSessionTs,
      exerciseLogs: [
        withS1Snapshot({
          variantId: 'stacco_terra',
          variantName: 'Stacco Escluso F1',
          isFondamentale: true,
          sets: makeCompletedSets(1, 160, 3)
        })
      ]
    });

    const snapManual = (variantId: string, variantName: string, w: number, r: number) =>
      buildExerciseSemanticSnapshot({
        item: { variantId, variantName, sets: makeCompletedSets(1, w, r) },
        variants: INITIAL_EXERCISE_VARIANTS,
        userProfile: PROFILE
      });

    const variantWeights: Record<string, ExerciseVariantStats> = {
      panca_piana: {
        variantId: 'panca_piana',
        variantName: 'Panca Manuale',
        maxWeightKg: 130,
        lastUsedWeightKg: 90,
        lastUsedReps: 5,
        lastTrainedDate: new Date(recentManualTs).toISOString(),
        progressionStreak: 0,
        history: [
          {
            date: new Date(recentManualTs).toISOString(),
            timestampMs: recentManualTs,
            source: 'manual',
            manualSnapshot: snapManual('panca_piana', 'Panca Manuale', 90, 5), // 450 kg (IN)
            sets: [{ weight: 90, reps: 5, completed: true }],
            maxWeight: 90,
            volumeKg: 450
          },
          {
            date: new Date(oldManualTs).toISOString(),
            timestampMs: oldManualTs,
            source: 'manual',
            manualSnapshot: snapManual('panca_piana', 'Panca Manuale', 130, 5), // 650 kg (OUT)
            sets: [{ weight: 130, reps: 5, completed: true }],
            maxWeight: 130,
            volumeKg: 650
          },
          {
            date: '',
            source: 'manual',
            manualSnapshot: snapManual('panca_piana', 'Panca Manuale', 140, 5), // untimed (OUT in 7d, IN in all)
            sets: [{ weight: 140, reps: 5, completed: true }],
            maxWeight: 140,
            volumeKg: 700
          }
        ]
      },
      curl_bilanciere: {
        variantId: 'curl_bilanciere',
        variantName: 'Curl Legacy S2',
        maxWeightKg: 50,
        lastUsedWeightKg: 40,
        lastUsedReps: 8,
        lastTrainedDate: new Date(exactCutoffTs).toISOString(),
        progressionStreak: 0,
        history: [
          {
            date: new Date(exactCutoffTs).toISOString(), // legacy al cutoff esatto -> IN
            sets: [{ weight: 40, reps: 8, completed: true }],
            maxWeight: 40,
            volumeKg: 320
          },
          {
            date: new Date(exactCutoffTs - 1).toISOString(), // 1ms prima del cutoff -> OUT
            sets: [{ weight: 50, reps: 8, completed: true }],
            maxWeight: 50,
            volumeKg: 400
          },
          {
            date: 'invalida', // legacy untimed -> OUT in 7d
            sets: [{ weight: 55, reps: 8, completed: true }],
            maxWeight: 55,
            volumeKg: 440
          }
        ]
      },
      // Sessione esclusa dal filtro ma presente in variantWeights + sessione attiva non duplicata
      stacco_terra: {
        variantId: 'stacco_terra',
        variantName: 'Stacco Escluso F1',
        maxWeightKg: 160,
        lastUsedWeightKg: 160,
        lastUsedReps: 3,
        lastTrainedDate: new Date(oldSessionTs).toISOString(),
        progressionStreak: 0,
        history: [
          {
            date: new Date(oldSessionTs).toISOString(),
            timestampMs: oldSessionTs,
            sessionId: 'sess_old_excluded_f1',
            source: 'session',
            sets: [{ weight: 160, reps: 3, completed: true }],
            maxWeight: 160,
            volumeKg: 480
          }
        ]
      },
      back_squat: {
        variantId: 'back_squat',
        variantName: 'Back Squat',
        maxWeightKg: 100,
        lastUsedWeightKg: 100,
        lastUsedReps: 5,
        lastTrainedDate: new Date(BASE_NOW - 24 * 3600 * 1000).toISOString(),
        progressionStreak: 0,
        history: [
          {
            date: new Date(BASE_NOW - 24 * 3600 * 1000).toISOString(),
            timestampMs: BASE_NOW - 24 * 3600 * 1000,
            sessionId: 'sess_recent_f1',
            source: 'session',
            sets: [{ weight: 100, reps: 5, completed: true }],
            maxWeight: 100,
            volumeKg: 500
          }
        ]
      }
    };

    // Verifica diretta buildWorkoutPdfReportData con 7d
    const report7d = buildWorkoutPdfReportData({
      sessionLogs: [recentSession, excludedOldSession],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights,
      prsResetAt: null,
      timeFilter: '7d',
      referenceNowMs: BASE_NOW,
      timeFilterLabel: 'Ultimi 7 giorni',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });

    // Volume verificato = Back Squat (500, no double counting) + Panca Manuale recente (450) = 950 kg
    expect(report7d.verifiedVolumeKg).toBe(950);
    // Curl Legacy S2: solo il punto al cutoff esatto (320) incluso!
    expect(report7d.unverifiedHistoricalVolumeUnknownUnit).toBe(320);
    expect(report7d.exercises.some(e => e.variantId === 'stacco_terra')).toBe(false);

    const panca7d = report7d.exercises.find(e => e.variantId === 'panca_piana')!;
    expect(panca7d.verifiedVolumeKg).toBe(450);
    expect(panca7d.rawMaxWeight).toBe(90);

    // Con 'all' e prsResetAt=null, gli untimed restano inclusi
    const reportAll = buildWorkoutPdfReportData({
      sessionLogs: [recentSession, excludedOldSession],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights,
      prsResetAt: null,
      timeFilter: 'all',
      referenceNowMs: BASE_NOW,
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });
    const pancaAll = reportAll.exercises.find(e => e.variantId === 'panca_piana')!;
    expect(pancaAll.verifiedVolumeKg).toBe(450 + 650 + 700);
    const curlAll = reportAll.exercises.find(e => e.variantId === 'curl_bilanciere')!;
    expect(curlAll.unverifiedHistoricalVolumeUnknownUnit).toBe(320 + 400 + 440);

    // Verifica E2E dalla UI WorkoutHistoryView con filtro '7g'
    window.localStorage.setItem(
      STORAGE_KEYS.SESSION_LOGS,
      JSON.stringify([recentSession, excludedOldSession])
    );
    window.localStorage.setItem(STORAGE_KEYS.VARIANT_WEIGHTS, JSON.stringify(variantWeights));
    renderHistoryView();
    fireEvent.click(screen.getByRole('button', { name: '7g' }));
    fireEvent.click(screen.getByRole('button', { name: 'PDF' }));
    await waitFor(() => expect(pdfMocks.savedFiles).toHaveLength(1));

    expect(pdfMocks.textCalls.some(t => t.includes('Stacco Escluso F1'))).toBe(false);
    expect(pdfMocks.textCalls.some(t => t.includes('130 kg'))).toBe(false);
    expect(pdfMocks.textCalls.some(t => t.includes('140 kg'))).toBe(false);
    expect(pdfMocks.textCalls.some(t => t.includes('950 kg'))).toBe(true);
  });

  it('T-B2-06 — Ultimo peso/metrica deterministico, invariante alle permutazioni e guard-rail Section 6 sui pareggi', () => {
    const tEarly = new Date(2026, 10, 20, 10, 0).getTime();
    const tLateEnd = new Date(2026, 10, 27, 19, 30).getTime();

    const sEarly = makeSession({
      id: 'sess_a',
      date: new Date(tEarly).toISOString(),
      startTime: tEarly - 1800000,
      endTime: tEarly,
      exerciseLogs: [
        withS1Snapshot({
          variantId: 'back_squat',
          variantName: 'Back Squat',
          isFondamentale: true,
          sets: makeCompletedSets(1, 140, 3)
        })
      ]
    });
    // date precedente ma endTime più recente -> endTime vince!
    const sLateByEndTime = makeSession({
      id: 'sess_b',
      date: new Date(tEarly - 86400000).toISOString(),
      startTime: tEarly - 86400000,
      endTime: tLateEnd,
      exerciseLogs: [
        withS1Snapshot({
          variantId: 'back_squat',
          variantName: 'Back Squat',
          isFondamentale: true,
          sets: makeCompletedSets(1, 115, 6)
        })
      ]
    });

    const vwUntimedSquat: Record<string, ExerciseVariantStats> = {
      back_squat: {
        variantId: 'back_squat',
        variantName: 'Back Squat',
        maxWeightKg: 200,
        lastUsedWeightKg: 200,
        lastUsedReps: 1,
        lastTrainedDate: '',
        progressionStreak: 0,
        history: [
          {
            date: '',
            source: 'manual',
            manualSnapshot: buildExerciseSemanticSnapshot({
              item: {
                variantId: 'back_squat',
                variantName: 'Back Squat',
                sets: makeCompletedSets(1, 200, 1)
              },
              variants: INITIAL_EXERCISE_VARIANTS,
              userProfile: PROFILE
            }),
            sets: [{ weight: 200, reps: 1, completed: true }],
            maxWeight: 200,
            volumeKg: 200
          }
        ]
      }
    };

    const rOrderA = buildWorkoutPdfReportData({
      sessionLogs: [sEarly, sLateByEndTime],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: vwUntimedSquat,
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });
    const rOrderB = buildWorkoutPdfReportData({
      sessionLogs: [sLateByEndTime, sEarly],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: vwUntimedSquat,
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });

    const exA = rOrderA.exercises[0];
    const exB = rOrderB.exercises[0];
    expect(exA.rawLastWeight).toBe(115);
    expect(exA.lastDurationOrReps).toBe(6);
    expect(exA.latestMetricRecency).toBe('verified');
    expect(exB.rawLastWeight).toBe(115);
    expect(exB.lastDurationOrReps).toBe(6);
    expect(exA.history.map(p => p.rawMaxWeight)).toEqual([200, 140, 115]);
    expect(exB.history.map(p => p.rawMaxWeight)).toEqual([200, 140, 115]);

    // Section 6.1: Pari timestamp su sessioni diverse (nessuna prova di recenza reale) -> ambiguous invariante
    const tSame = new Date(2026, 10, 26, 18, 0).getTime();
    const sTie1 = makeSession({
      id: 'sess_tie_1',
      date: new Date(tSame).toISOString(),
      startTime: tSame - 1000,
      endTime: tSame,
      exerciseLogs: [
        withS1Snapshot({
          variantId: 'panca_piana',
          variantName: 'Panca Piana',
          isFondamentale: true,
          sets: makeCompletedSets(1, 80, 5)
        })
      ]
    });
    const sTie2 = makeSession({
      id: 'sess_tie_2',
      date: new Date(tSame).toISOString(),
      startTime: tSame - 1000,
      endTime: tSame,
      exerciseLogs: [
        withS1Snapshot({
          variantId: 'panca_piana',
          variantName: 'Panca Piana',
          isFondamentale: true,
          sets: makeCompletedSets(1, 92.5, 4)
        })
      ]
    });
    const rTie12 = buildWorkoutPdfReportData({
      sessionLogs: [sTie1, sTie2],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });
    const rTie21 = buildWorkoutPdfReportData({
      sessionLogs: [sTie2, sTie1],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });
    expect(rTie12.exercises[0].rawLastWeight).toBeNull();
    expect(rTie21.exercises[0].rawLastWeight).toBeNull();
    expect(rTie12.exercises[0].lastDurationOrReps).toBeNull();
    expect(rTie21.exercises[0].lastDurationOrReps).toBeNull();
    expect(rTie12.exercises[0].lastValueLabel).toBe('Pari data');
    expect(rTie21.exercises[0].lastValueLabel).toBe('Pari data');
    expect(rTie12.exercises[0].latestMetricRecency).toBe('ambiguous');
    expect(rTie21.exercises[0].latestMetricRecency).toBe('ambiguous');

    // Section 6.2 & 6.3: Pari timestamp e chiavi identità coincidenti con valori CONCORDANTI ('shared_value') vs DISCORDANTI ('ambiguous')
    const manualSnap = (w: number, r: number) =>
      buildExerciseSemanticSnapshot({
        item: {
          variantId: 'curl_bilanciere',
          variantName: 'Curl Bilanciere',
          sets: makeCompletedSets(1, w, r)
        },
        variants: INITIAL_EXERCISE_VARIANTS,
        userProfile: PROFILE
      });

    const entryA = {
      date: '2026-11-28T10:00:00.000Z',
      timestampMs: tSame,
      source: 'manual' as const,
      manualSnapshot: manualSnap(35, 8),
      sets: [{ weight: 35, reps: 8, completed: true }],
      maxWeight: 35,
      volumeKg: 280
    };
    const entryBConcordant = {
      date: '2026-11-28T10:00:00.000Z',
      timestampMs: tSame,
      source: 'manual' as const,
      manualSnapshot: manualSnap(35, 8),
      sets: [{ weight: 35, reps: 8, completed: true }],
      maxWeight: 35,
      volumeKg: 280
    };
    const entryCDiscordant = {
      date: '2026-11-28T11:00:00.000+01:00', // stesso istante UTC espresso con offset diverso
      timestampMs: tSame,
      source: 'manual' as const,
      manualSnapshot: manualSnap(45, 6),
      sets: [{ weight: 45, reps: 6, completed: true }],
      maxWeight: 45,
      volumeKg: 270
    };

    const rConc = buildWorkoutPdfReportData({
      sessionLogs: [],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {
        curl_bilanciere: {
          variantId: 'curl_bilanciere',
          variantName: 'Curl Bilanciere',
          maxWeightKg: 35,
          lastUsedWeightKg: 35,
          lastUsedReps: 8,
          lastTrainedDate: entryA.date,
          progressionStreak: 0,
          history: [entryA, entryBConcordant]
        }
      },
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });
    expect(rConc.exercises[0].rawLastWeight).toBe(35);
    expect(rConc.exercises[0].lastDurationOrReps).toBe(8);
    expect(rConc.exercises[0].lastValueLabel).toBe('35 kg');
    expect(rConc.exercises[0].latestMetricRecency).toBe('shared_value');

    const rDisc1 = buildWorkoutPdfReportData({
      sessionLogs: [],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {
        curl_bilanciere: {
          variantId: 'curl_bilanciere',
          variantName: 'Curl Bilanciere',
          maxWeightKg: 45,
          lastUsedWeightKg: 45,
          lastUsedReps: 6,
          lastTrainedDate: entryCDiscordant.date,
          progressionStreak: 0,
          history: [entryA, entryCDiscordant]
        }
      },
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });
    const rDisc2 = buildWorkoutPdfReportData({
      sessionLogs: [],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {
        curl_bilanciere: {
          variantId: 'curl_bilanciere',
          variantName: 'Curl Bilanciere',
          maxWeightKg: 45,
          lastUsedWeightKg: 45,
          lastUsedReps: 6,
          lastTrainedDate: entryCDiscordant.date,
          progressionStreak: 0,
          history: [entryCDiscordant, entryA]
        }
      },
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });

    // Gruppo discordante indistinguibile: NON dichiara arbitrariamente né 35 né 45 ed è invariante alle permutazioni
    expect(rDisc1.exercises[0].latestMetricRecency).toBe('ambiguous');
    expect(rDisc2.exercises[0].latestMetricRecency).toBe('ambiguous');
    expect(rDisc1.exercises[0].rawLastWeight).toBeNull();
    expect(rDisc2.exercises[0].rawLastWeight).toBeNull();
    expect(rDisc1.exercises[0].lastValueLabel).toBe('Pari data');
    expect(rDisc2.exercises[0].lastValueLabel).toBe('Pari data');
  });

  it('T-B2-07 — Coerenza fuso orario locale (D3) tra Diario UI e PDF su fine mese, fine anno e cambio ora', () => {
    const boundaryTimestamps = [
      // Fine giorno / fine mese locale
      new Date(2026, 10, 30, 23, 55, 0).getTime(),
      // Fine anno locale
      new Date(2025, 11, 31, 23, 50, 0).getTime(),
      // Passaggio ora legale / solare
      new Date(2026, 2, 29, 2, 30, 0).getTime(),
      new Date(2026, 9, 25, 2, 30, 0).getTime()
    ];

    boundaryTimestamps.forEach(ts => {
      const localDate = new Date(ts);
      const expectedShort = `${String(localDate.getDate()).padStart(2, '0')}/${String(
        localDate.getMonth() + 1
      ).padStart(2, '0')}`;
      const expectedGroupKey = `${localDate.getFullYear()}-${String(
        localDate.getMonth() + 1
      ).padStart(2, '0')}`;
      const expectedGroupLabel = localDate.toLocaleDateString('it-IT', {
        month: 'long',
        year: 'numeric'
      });

      expect(formatLocalDateShort(ts)).toBe(expectedShort);
      expect(formatLocalMonthYearGroup(ts)).toEqual({
        key: expectedGroupKey,
        label: expectedGroupLabel
      });
      expect(formatLocalDateNumeric(ts)).toBe(localDate.toLocaleDateString('it-IT'));
      expect(formatLocalSessionCardDate(ts)).toBe(
        localDate.toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' })
      );
      expect(formatLocalIsoDateStamp(localDate)).toBe(
        `${localDate.getFullYear()}-${String(localDate.getMonth() + 1).padStart(2, '0')}-${String(
          localDate.getDate()
        ).padStart(2, '0')}`
      );
    });

    // Verifica coerenza concreta UI <-> PDF per una seduta a cavallo di mezzanotte di fine mese
    const nov30Start = new Date(2026, 10, 30, 23, 30, 0).getTime();
    const dec01End = new Date(2026, 11, 1, 0, 20, 0).getTime();
    const crossMonthSession = makeSession({
      id: 'sess_cross_month',
      routineTitle: 'Seduta Fine Mese',
      date: new Date(nov30Start).toISOString(),
      startTime: nov30Start,
      endTime: dec01End,
      exerciseLogs: [
        withS1Snapshot({
          variantId: 'back_squat',
          variantName: 'Back Squat',
          isFondamentale: true,
          sets: makeCompletedSets(1, 100, 5)
        })
      ]
    });

    const report = buildWorkoutPdfReportData({
      sessionLogs: [crossMonthSession],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });

    const pdfPoint = report.exercises[0].history[0];
    expect(pdfPoint.dateLabel).toBe(formatLocalDateShort(dec01End));

    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([crossMonthSession]));
    renderHistoryView();
    const expectedUiGroup = formatLocalMonthYearGroup(dec01End).label;
    const expectedUiCard = formatLocalSessionCardDate(dec01End);
    expect(screen.getByText(expectedUiGroup)).toBeInTheDocument();
    expect(screen.getByText(expectedUiCard)).toBeInTheDocument();

    // Verifica esplicita shift UTC vs fuso locale (es. 23:30Z o 02:30Z)
    ['2026-11-30T23:30:00.000Z', '2026-12-01T02:30:00.000Z'].forEach((iso, idx) => {
      const ts = Date.parse(iso);
      const local = new Date(ts);
      const sUtcEdge = makeSession({
        id: `sess_utc_edge_${idx}`,
        routineTitle: `UTC Edge ${idx}`,
        date: iso,
        startTime: ts - 1800000,
        endTime: ts,
        exerciseLogs: [
          withS1Snapshot({
            variantId: 'back_squat',
            variantName: 'Back Squat',
            isFondamentale: true,
            sets: makeCompletedSets(1, 100, 5)
          })
        ]
      });
      const rEdge = buildWorkoutPdfReportData({
        sessionLogs: [sUtcEdge],
        variants: INITIAL_EXERCISE_VARIANTS,
        variantWeights: {},
        timeFilterLabel: 'Tutto',
        exerciseTypeFilterLabel: 'Tutti',
        userProfile: PROFILE
      });
      const expectedLocalShort = `${String(local.getDate()).padStart(2, '0')}/${String(
        local.getMonth() + 1
      ).padStart(2, '0')}`;
      expect(rEdge.exercises[0].history[0].dateLabel).toBe(expectedLocalShort);
      expect(formatLocalMonthYearGroup(ts).key).toBe(
        `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, '0')}`
      );
    });

    // Verifica isTimestampInTimeWindow con windowStartMs null vs numerico
    expect(isTimestampInTimeWindow(null, null)).toBe(true);
    expect(isTimestampInTimeWindow(null, nov30Start)).toBe(false);
  });

  it('T-B2-08 — Non regressione: prsResetAt, S1/S2/S3, kg vs kg_lato, 0 vs null, PDF 0 sedute e compatibilità firma legacy', async () => {
    const resetAt = Date.parse('2026-11-20T12:00:00.000Z');
    const preResetSession = makeSession({
      id: 'sess_pre_reset_b2',
      date: '2026-11-15T10:00:00.000Z',
      startTime: Date.parse('2026-11-15T10:00:00.000Z'),
      endTime: Date.parse('2026-11-15T10:45:00.000Z'),
      exerciseLogs: [
        withS1Snapshot({
          variantId: 'back_squat',
          variantName: 'Back Squat',
          isFondamentale: true,
          sets: makeCompletedSets(1, 100, 5) // 500 kg
        }),
        withS1Snapshot({
          variantId: 'curl_bilanciere',
          variantName: 'Curl Bilanciere',
          isFondamentale: false,
          sets: makeCompletedSets(1, 0, 8) // 0 kg esplicito valido (non ponderale bodyweight)
        })
      ]
    });

    const reportWithReset = buildWorkoutPdfReportData({
      sessionLogs: [preResetSession],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {
        panca_piana: {
          variantId: 'panca_piana',
          variantName: 'Panca Pre-Reset',
          maxWeightKg: 140,
          lastUsedWeightKg: 140,
          lastUsedReps: 5,
          lastTrainedDate: '2026-11-10T10:00:00.000Z',
          progressionStreak: 0,
          history: [
            {
              date: '2026-11-10T10:00:00.000Z',
              timestampMs: Date.parse('2026-11-10T10:00:00.000Z'),
              source: 'manual',
              sets: [{ weight: 140, reps: 5, completed: true }],
              maxWeight: 140,
              volumeKg: 700
            }
          ]
        }
      },
      prsResetAt: resetAt,
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });

    expect(reportWithReset.verifiedVolumeKg).toBe(500);
    expect(reportWithReset.exercises.some(e => e.variantId === 'panca_piana')).toBe(false);
    const curlZero = reportWithReset.exercises.find(e => e.variantId === 'curl_bilanciere')!;
    expect(curlZero.lastValueLabel).toBe('0 kg');
    expect(curlZero.volumeOrMetricLabel).toBe('0 kg');

    // Esportazione PDF con 0 sedute (chiamata diretta retrocompatibile senza nuovi campi opzionali)
    const emptyReport = buildWorkoutPdfReportData({
      sessionLogs: [],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });
    expect(emptyReport.totalSessions).toBe(0);
    expect(emptyReport.exercises).toHaveLength(0);

    await generateWorkoutStatisticsPdf({
      sessionLogs: [],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: PROFILE
    });
    expect(pdfMocks.savedFiles).toHaveLength(1);
    expect(pdfMocks.savedFiles[0]).toMatch(/^irontrack_report_statistiche_\d{4}-\d{2}-\d{2}\.pdf$/);

    // UI con 0 sedute: pulsante PDF disabilitato
    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([]));
    renderHistoryView();
    expect(screen.getByRole('button', { name: 'PDF' })).toBeDisabled();
    cleanup();

    // Verifica WorkoutContext.getLastRecordedWeightForVariant: timed precede sempre untimed senza coercizione a 0
    const ctxStats: Record<string, ExerciseVariantStats> = {
      back_squat: {
        variantId: 'back_squat',
        variantName: 'Back Squat',
        maxWeightKg: 220,
        lastUsedWeightKg: 220,
        lastUsedReps: 3,
        lastTrainedDate: '2026-11-20T10:00:00.000Z',
        progressionStreak: 0,
        history: [
          {
            date: 'data-mancante',
            source: 'manual',
            sets: [{ weight: 220, reps: 3, completed: true }],
            maxWeight: 220,
            volumeKg: 660
          },
          {
            date: '2026-11-20T10:00:00.000Z',
            timestampMs: Date.parse('2026-11-20T10:00:00.000Z'),
            source: 'manual',
            sets: [{ weight: 105, reps: 5, completed: true }],
            maxWeight: 105,
            volumeKg: 525
          }
        ]
      }
    };
    window.localStorage.setItem(STORAGE_KEYS.VARIANT_WEIGHTS, JSON.stringify(ctxStats));
    const CtxProbe: React.FC = () => {
      const { getLastRecordedWeightForVariant } = useWorkout();
      return <span data-testid="ctx-last-w">{getLastRecordedWeightForVariant('back_squat')}</span>;
    };
    render(
      <ThemeProvider>
        <WorkoutProvider>
          <HeartRateProvider>
            <CtxProbe />
          </HeartRateProvider>
        </WorkoutProvider>
      </ThemeProvider>
    );
    expect(screen.getByTestId('ctx-last-w').textContent).toBe('105');
  });
});
