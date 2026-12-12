// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '../context/ThemeContext';
import { WorkoutProvider } from '../context/WorkoutContext';
import { HeartRateProvider } from '../context/HeartRateContext';
import { WorkoutHistoryView } from '../components/WorkoutHistoryView';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { STORAGE_KEYS } from '../utils/storagePersistence';
import { buildExerciseSemanticSnapshot } from '../utils/semanticSnapshot';
import { buildWorkoutPdfReportData } from '../utils/pdfExport';
import type {
  CardioUserProfile,
  ExerciseLogItem,
  ExerciseVariant,
  ExerciseVariantStats,
  WorkoutSessionLog
} from '../types/workout';

const DEFAULT_PROFILE: CardioUserProfile = {
  gender: 'uomo',
  weightKg: 75,
  heightCm: 175,
  age: 30
};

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

function getVariant(id: string): ExerciseVariant {
  const found = INITIAL_EXERCISE_VARIANTS.find(v => v.id === id);
  if (!found) throw new Error(`Missing variant ${id}`);
  return found;
}

function makeS1Log(params: {
  variantId: string;
  sets: ExerciseLogItem['sets'];
  variantName?: string;
}): ExerciseLogItem {
  const variant = getVariant(params.variantId);
  const item: ExerciseLogItem = {
    variantId: variant.id,
    variantName: params.variantName ?? variant.name,
    isFondamentale: variant.category === 'fondamentale',
    isStandalone: true,
    sets: params.sets
  };
  return {
    ...item,
    semanticSnapshot: buildExerciseSemanticSnapshot({
      item: {
        variantId: item.variantId,
        variantName: item.variantName,
        sets: item.sets
      },
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: DEFAULT_PROFILE
    })
  };
}

function makeSession(overrides: Partial<WorkoutSessionLog> = {}): WorkoutSessionLog {
  const defaultDate = overrides.date ?? '2026-11-24T10:00:00.000Z';
  const parsedDefault = Date.parse(defaultDate);
  const baseStart =
    overrides.startTime ??
    (Number.isFinite(parsedDefault) ? parsedDefault : Date.parse('2026-11-24T10:00:00.000Z'));
  const baseEnd = 'endTime' in overrides ? overrides.endTime : baseStart + 45 * 60 * 1000;

  return {
    id: 'sess_c81b1',
    routineId: 'r_c81b1',
    routineTitle: 'Seduta C81-B.1',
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

function getStatsRowByName(name: string): HTMLElement {
  return screen.getByText(name).closest('div')!.parentElement!.parentElement!.parentElement!;
}

describe('FASE C.8.1-B.1 — Integrità delle aggregazioni non ponderali incomplete (UI + PDF)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse('2026-11-25T12:00:00.000Z'));
    window.localStorage.clear();
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it('T1: tutti i set completati con valori validi producono totale completo coerente in UI e PDF', () => {
    const session = makeSession({
      id: 'sess_t1',
      exerciseLogs: [
        makeS1Log({
          variantId: 'vogatore_metcon',
          sets: [
            { setNumber: 1, targetWeight: 500, actualWeight: 500, targetReps: 1, actualReps: 1, completed: true },
            { setNumber: 2, targetWeight: 300, actualWeight: 300, targetReps: 2, actualReps: 2, completed: true }
          ]
        })
      ]
    });

    const report = buildWorkoutPdfReportData({
      sessionLogs: [session],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: DEFAULT_PROFILE
    });

    const pdfEx = report.exercises.find(e => e.variantId === 'vogatore_metcon')!;
    expect(pdfEx.totalMetricAmount).toBe(1100);
    expect(pdfEx.totalReps).toBe(3);
    expect(pdfEx.rawMaxWeight).toBe(500);
    expect(pdfEx.rawLastWeight).toBe(300);
    expect(pdfEx.maxValueLabel).toBe('500 m');
    expect(pdfEx.lastValueLabel).toBe('300 m');
    expect(pdfEx.volumeOrMetricLabel).toMatch(/^1[.,]?100 m$/);

    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([session]));
    renderHistoryView();
    fireEvent.click(screen.getByRole('button', { name: /Statistiche/i }));

    const row = getStatsRowByName('Vogatore Concept2 (RowErg)');
    expect(within(row).getByText('500 m')).toBeInTheDocument();
    expect(within(row).getByText(/1[.,]?100 m tot/)).toBeInTheDocument();
    expect(within(row).getByText(/2 serie · 3 serie\/intervalli/)).toBeInTheDocument();
  });

  it('T2: un set con zero esplicito produce totale valido con zero incluso (UI e PDF)', () => {
    const session = makeSession({
      id: 'sess_t2',
      exerciseLogs: [
        makeS1Log({
          variantId: 'air_bike',
          sets: [
            { setNumber: 1, targetWeight: 20, actualWeight: 20, targetReps: 1, actualReps: 1, completed: true },
            { setNumber: 2, targetWeight: 0, actualWeight: 0, targetReps: 1, actualReps: 1, completed: true }
          ]
        }),
        makeS1Log({
          variantId: 'plank_isometrico',
          sets: [
            { setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 45, actualReps: 45, completed: true },
            { setNumber: 2, targetWeight: 0, actualWeight: 0, targetReps: 0, actualReps: 0, completed: true }
          ]
        })
      ]
    });

    const report = buildWorkoutPdfReportData({
      sessionLogs: [session],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: DEFAULT_PROFILE
    });

    const bike = report.exercises.find(e => e.variantId === 'air_bike')!;
    expect(bike.totalMetricAmount).toBe(20);
    expect(bike.totalReps).toBe(2);
    expect(bike.rawMaxWeight).toBe(20);
    expect(bike.rawLastWeight).toBe(0);
    expect(bike.maxValueLabel).toBe('20 cal');
    expect(bike.lastValueLabel).toBe('0 cal');
    expect(bike.volumeOrMetricLabel).toBe('20 cal');

    const plank = report.exercises.find(e => e.variantId === 'plank_isometrico')!;
    expect(plank.totalReps).toBe(45);
    expect(plank.maxDurationOrReps).toBe(45);
    expect(plank.lastDurationOrReps).toBe(0);
    expect(plank.maxValueLabel).toBe('45 s');
    expect(plank.lastValueLabel).toBe('0 s');
    expect(plank.volumeOrMetricLabel).toBe('45 s');

    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([session]));
    renderHistoryView();
    fireEvent.click(screen.getByRole('button', { name: /Statistiche/i }));

    const bikeRow = getStatsRowByName('Air bike (Echo / Assault Bike)');
    expect(within(bikeRow).getByText('20 cal')).toBeInTheDocument();
    expect(within(bikeRow).getByText('20 cal tot')).toBeInTheDocument();

    const plankRow = getStatsRowByName('Plank (a terra o zavorrato)');
    expect(within(plankRow).getByText('45 s')).toBeInTheDocument();
    expect(within(plankRow).getByText('45 s tot')).toBeInTheDocument();
  });

  it('T3: esempio canonico — Set 1 (500 m, 1) + Set 2 (distanza assente, 1) NON mostra 500 m tot né picco parziale (UI e PDF)', () => {
    const session = makeSession({
      id: 'sess_t3',
      exerciseLogs: [
        makeS1Log({
          variantId: 'vogatore_metcon',
          sets: [
            { setNumber: 1, targetWeight: 500, actualWeight: 500, targetReps: 1, actualReps: 1, completed: true },
            {
              setNumber: 2,
              targetWeight: undefined as unknown as number,
              actualWeight: undefined as unknown as number,
              targetReps: 1,
              actualReps: 1,
              completed: true
            }
          ]
        })
      ]
    });

    const report = buildWorkoutPdfReportData({
      sessionLogs: [session],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: DEFAULT_PROFILE
    });

    const pdfRower = report.exercises.find(e => e.variantId === 'vogatore_metcon')!;
    expect(pdfRower.totalMetricAmount).toBeNull();
    expect(pdfRower.rawMaxWeight).toBeNull();
    expect(pdfRower.rawLastWeight).toBeNull();
    expect(pdfRower.totalReps).toBe(2);
    expect(pdfRower.maxValueLabel).toBe('—');
    expect(pdfRower.lastValueLabel).toBe('—');
    expect(pdfRower.volumeOrMetricLabel).toBe('—');

    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([session]));
    renderHistoryView();
    fireEvent.click(screen.getByRole('button', { name: /Statistiche/i }));

    const row = getStatsRowByName('Vogatore Concept2 (RowErg)');
    expect(within(row).getAllByText('—')).toHaveLength(2);
    expect(within(row).queryByText('500 m tot')).not.toBeInTheDocument();
    expect(within(row).queryByText('500 m')).not.toBeInTheDocument();
    expect(within(row).getByText(/2 serie · 2 serie\/intervalli/)).toBeInTheDocument();
  });

  it('T4: valore non finito (NaN / Infinity) invalida il totale completo come dato assente in UI e PDF', () => {
    const session = makeSession({
      id: 'sess_t4',
      exerciseLogs: [
        makeS1Log({
          variantId: 'air_bike',
          sets: [
            { setNumber: 1, targetWeight: 25, actualWeight: 25, targetReps: 2, actualReps: 2, completed: true },
            { setNumber: 2, targetWeight: 25, actualWeight: Number.NaN, targetReps: 1, actualReps: 1, completed: true }
          ]
        }),
        makeS1Log({
          variantId: 'plank_isometrico',
          sets: [
            { setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 40, actualReps: 40, completed: true },
            { setNumber: 2, targetWeight: 0, actualWeight: 0, targetReps: 40, actualReps: Number.POSITIVE_INFINITY, completed: true }
          ]
        })
      ]
    });

    const report = buildWorkoutPdfReportData({
      sessionLogs: [session],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: DEFAULT_PROFILE
    });

    const bike = report.exercises.find(e => e.variantId === 'air_bike')!;
    expect(bike.totalMetricAmount).toBeNull();
    expect(bike.rawMaxWeight).toBeNull();
    expect(bike.volumeOrMetricLabel).toBe('—');
    expect(bike.maxValueLabel).toBe('—');

    const plank = report.exercises.find(e => e.variantId === 'plank_isometrico')!;
    expect(plank.totalReps).toBeNull();
    expect(plank.maxDurationOrReps).toBeNull();
    expect(plank.volumeOrMetricLabel).toBe('—');
    expect(plank.maxValueLabel).toBe('—');

    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([session]));
    renderHistoryView();
    fireEvent.click(screen.getByRole('button', { name: /Statistiche/i }));

    const bikeRow = getStatsRowByName('Air bike (Echo / Assault Bike)');
    expect(within(bikeRow).getAllByText('—')).toHaveLength(2);
    expect(within(bikeRow).queryByText('50 cal tot')).not.toBeInTheDocument();

    const plankRow = getStatsRowByName('Plank (a terra o zavorrato)');
    expect(within(plankRow).getAllByText('—')).toHaveLength(2);
    expect(within(plankRow).queryByText('40 s tot')).not.toBeInTheDocument();
  });

  it('T5: set con intervalli pari a zero esplicito produce risultato valido pari a zero (o somma valida con 0)', () => {
    const singleZeroInterval = makeSession({
      id: 'sess_t5_single',
      exerciseLogs: [
        makeS1Log({
          variantId: 'vogatore_metcon',
          sets: [
            { setNumber: 1, targetWeight: 500, actualWeight: 500, targetReps: 0, actualReps: 0, completed: true }
          ]
        })
      ]
    });

    const mixedWithZeroInterval = makeSession({
      id: 'sess_t5_mixed',
      exerciseLogs: [
        makeS1Log({
          variantId: 'vogatore_metcon',
          sets: [
            { setNumber: 1, targetWeight: 500, actualWeight: 500, targetReps: 1, actualReps: 1, completed: true },
            { setNumber: 2, targetWeight: 300, actualWeight: 300, targetReps: 0, actualReps: 0, completed: true }
          ]
        })
      ]
    });

    const reportSingle = buildWorkoutPdfReportData({
      sessionLogs: [singleZeroInterval],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: DEFAULT_PROFILE
    });
    const exSingle = reportSingle.exercises[0];
    expect(exSingle.totalMetricAmount).toBe(0);
    expect(exSingle.totalReps).toBe(0);
    expect(exSingle.volumeOrMetricLabel).toBe('0 m');

    const reportMixed = buildWorkoutPdfReportData({
      sessionLogs: [mixedWithZeroInterval],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: DEFAULT_PROFILE
    });
    const exMixed = reportMixed.exercises[0];
    expect(exMixed.totalMetricAmount).toBe(500);
    expect(exMixed.totalReps).toBe(1);
    expect(exMixed.volumeOrMetricLabel).toBe('500 m');

    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([singleZeroInterval]));
    renderHistoryView();
    fireEvent.click(screen.getByRole('button', { name: /Statistiche/i }));
    const row = getStatsRowByName('Vogatore Concept2 (RowErg)');
    expect(within(row).getByText('0 m tot')).toBeInTheDocument();
    expect(within(row).getByText(/1 serie · 0 serie\/intervalli/)).toBeInTheDocument();
  });

  it('T6: set con intervalli assenti rende non determinabile il totale metrico e il totale intervalli in UI e PDF', () => {
    const session = makeSession({
      id: 'sess_t6',
      exerciseLogs: [
        makeS1Log({
          variantId: 'vogatore_metcon',
          sets: [
            { setNumber: 1, targetWeight: 500, actualWeight: 500, targetReps: 1, actualReps: 1, completed: true },
            {
              setNumber: 2,
              targetWeight: 300,
              actualWeight: 300,
              targetReps: undefined as unknown as number,
              actualReps: undefined as unknown as number,
              completed: true
            }
          ]
        })
      ]
    });

    const report = buildWorkoutPdfReportData({
      sessionLogs: [session],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: DEFAULT_PROFILE
    });

    const pdfEx = report.exercises[0];
    expect(pdfEx.totalMetricAmount).toBeNull();
    expect(pdfEx.totalReps).toBeNull();
    expect(pdfEx.maxDurationOrReps).toBeNull();
    expect(pdfEx.rawMaxWeight).toBe(500);
    expect(pdfEx.volumeOrMetricLabel).toBe('—');

    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([session]));
    renderHistoryView();
    fireEvent.click(screen.getByRole('button', { name: /Statistiche/i }));

    const row = getStatsRowByName('Vogatore Concept2 (RowErg)');
    expect(within(row).getByText('500 m')).toBeInTheDocument();
    expect(within(row).getByText('—')).toBeInTheDocument();
    expect(within(row).queryByText('500 m tot')).not.toBeInTheDocument();
    expect(within(row).getByText(/2 serie · — serie\/intervalli/)).toBeInTheDocument();
  });

  it('T7: set completati validi + set non eseguiti (completed=false) con dati assenti aggrega i soli set completati', () => {
    const session = makeSession({
      id: 'sess_t7',
      exerciseLogs: [
        makeS1Log({
          variantId: 'vogatore_metcon',
          sets: [
            { setNumber: 1, targetWeight: 500, actualWeight: 500, targetReps: 2, actualReps: 2, completed: true },
            {
              setNumber: 2,
              targetWeight: 400,
              actualWeight: undefined as unknown as number,
              targetReps: 1,
              actualReps: undefined as unknown as number,
              completed: false
            }
          ]
        })
      ]
    });

    const report = buildWorkoutPdfReportData({
      sessionLogs: [session],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: DEFAULT_PROFILE
    });

    const pdfEx = report.exercises[0];
    expect(pdfEx.totalSets).toBe(1);
    expect(pdfEx.totalMetricAmount).toBe(1000);
    expect(pdfEx.totalReps).toBe(2);
    expect(pdfEx.rawMaxWeight).toBe(500);
    expect(pdfEx.volumeOrMetricLabel).toMatch(/^1[.,]?000 m$/);

    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([session]));
    renderHistoryView();
    fireEvent.click(screen.getByRole('button', { name: /Statistiche/i }));

    const row = getStatsRowByName('Vogatore Concept2 (RowErg)');
    expect(within(row).getByText('500 m')).toBeInTheDocument();
    expect(within(row).getByText(/1[.,]?000 m tot/)).toBeInTheDocument();
    expect(within(row).getByText(/1 serie · 2 serie\/intervalli/)).toBeInTheDocument();
  });

  it('T8: tutti i set non eseguiti non generano alcun totale inventato in UI e PDF', () => {
    const session = makeSession({
      id: 'sess_t8',
      exerciseLogs: [
        makeS1Log({
          variantId: 'air_bike',
          sets: [
            { setNumber: 1, targetWeight: 20, actualWeight: 20, targetReps: 2, actualReps: 2, completed: false },
            { setNumber: 2, targetWeight: 20, actualWeight: 0, targetReps: 1, actualReps: 0, completed: false }
          ]
        })
      ]
    });

    const report = buildWorkoutPdfReportData({
      sessionLogs: [session],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: DEFAULT_PROFILE
    });

    expect(report.totalSetsCompleted).toBe(0);
    expect(report.exercises).toHaveLength(0);

    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([session]));
    renderHistoryView();
    fireEvent.click(screen.getByRole('button', { name: /Statistiche/i }));

    expect(screen.queryByText('Air bike (Echo / Assault Bike)')).not.toBeInTheDocument();
    expect(screen.queryByText(/cal tot/i)).not.toBeInTheDocument();
  });

  it('T9: dati legacy S2 parziali (senza snapshot) non vengono reinterpretati né completati parzialmente', () => {
    const legacyPartialSession = makeSession({
      id: 'sess_t9_legacy',
      exerciseLogs: [
        {
          variantId: 'vogatore_metcon',
          variantName: 'Vogatore Legacy Parziale',
          isFondamentale: false,
          sets: [
            { setNumber: 1, targetWeight: 500, actualWeight: 500, targetReps: 1, actualReps: 1, completed: true },
            {
              setNumber: 2,
              targetWeight: undefined as unknown as number,
              actualWeight: undefined as unknown as number,
              targetReps: 1,
              actualReps: 1,
              completed: true
            }
          ]
        }
      ]
    });

    const report = buildWorkoutPdfReportData({
      sessionLogs: [legacyPartialSession],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: DEFAULT_PROFILE
    });

    const pdfLegacy = report.exercises.find(e => e.variantName === 'Vogatore Legacy Parziale')!;
    expect(pdfLegacy.semanticStatus).toBe('s2');
    expect(pdfLegacy.rawMaxWeight).toBeNull();
    expect(pdfLegacy.totalReps).toBe(2);
    expect(pdfLegacy.maxDurationOrReps).toBe(1);
    expect(pdfLegacy.maxValueLabel).toBe('— × 1');
    expect(pdfLegacy.volumeOrMetricLabel).toBe('Non verificabile');
    expect(pdfLegacy.verifiedVolumeKg).toBe(0);

    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([legacyPartialSession]));
    renderHistoryView();
    fireEvent.click(screen.getByRole('button', { name: /Statistiche/i }));

    const row = getStatsRowByName('Vogatore Legacy Parziale');
    expect(within(row).getByText('— × 1')).toBeInTheDocument();
    expect(within(row).getByText('2 serie · Semantica non verificabile')).toBeInTheDocument();
    expect(within(row).queryByText(/500/)).not.toBeInTheDocument();
  });

  it('T10: record orfani in variantWeights applicano le stesse regole di completezza su metri, calorie, secondi e ripetizioni', () => {
    const bikeSnap = buildExerciseSemanticSnapshot({
      item: { variantId: 'air_bike', variantName: 'Air bike Orfana', sets: [] },
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: DEFAULT_PROFILE
    });
    const plankSnap = buildExerciseSemanticSnapshot({
      item: { variantId: 'plank_isometrico', variantName: 'Plank Orfano', sets: [] },
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: DEFAULT_PROFILE
    });

    const variantWeights: Record<string, ExerciseVariantStats> = {
      air_bike: {
        variantId: 'air_bike',
        variantName: 'Air bike Orfana',
        maxWeightKg: 30,
        lastUsedWeightKg: 30,
        lastUsedReps: 1,
        lastTrainedDate: '2026-11-20T10:00:00.000Z',
        progressionStreak: 0,
        history: [
          {
            date: '2026-11-20T10:00:00.000Z',
            source: 'manual',
            maxWeight: 30,
            volumeKg: 0,
            sets: [
              { weight: 30, reps: 1, completed: true },
              { weight: null as unknown as number, reps: 1, completed: true }
            ],
            manualSnapshot: bikeSnap
          }
        ]
      },
      plank_isometrico: {
        variantId: 'plank_isometrico',
        variantName: 'Plank Orfano',
        maxWeightKg: 0,
        lastUsedWeightKg: 0,
        lastUsedReps: 45,
        lastTrainedDate: '2026-11-20T10:00:00.000Z',
        progressionStreak: 0,
        history: [
          {
            date: '2026-11-20T10:00:00.000Z',
            source: 'manual',
            maxWeight: 0,
            volumeKg: 0,
            sets: [
              { weight: 0, reps: 45, completed: true },
              { weight: 0, reps: undefined as unknown as number, completed: true }
            ],
            manualSnapshot: plankSnap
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
      userProfile: DEFAULT_PROFILE
    });

    const bike = report.exercises.find(e => e.variantName === 'Air bike Orfana')!;
    expect(bike.totalMetricAmount).toBeNull();
    expect(bike.rawMaxWeight).toBeNull();
    expect(bike.maxValueLabel).toBe('—');
    expect(bike.volumeOrMetricLabel).toBe('—');

    const plank = report.exercises.find(e => e.variantName === 'Plank Orfano')!;
    expect(plank.totalReps).toBeNull();
    expect(plank.maxDurationOrReps).toBeNull();
    expect(plank.maxValueLabel).toBe('—');
    expect(plank.volumeOrMetricLabel).toBe('—');
  });

  it('Regressione multi-seduta & multi-metrica: combinazione seduta completa + seduta incompleta (e viceversa) su ripetizioni, secondi, metri, calorie e 0 vs null/undefined', () => {
    const completeOlder = makeSession({
      id: 'sess_older_complete',
      date: '2026-11-20T10:00:00.000Z',
      exerciseLogs: [
        makeS1Log({
          variantId: 'wall_ball',
          sets: [{ setNumber: 1, targetWeight: 9, actualWeight: 9, targetReps: 20, actualReps: 20, completed: true }]
        }),
        makeS1Log({
          variantId: 'plank_isometrico',
          sets: [{ setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 60, actualReps: 60, completed: true }]
        }),
        makeS1Log({
          variantId: 'vogatore_metcon',
          sets: [{ setNumber: 1, targetWeight: 500, actualWeight: 500, targetReps: 2, actualReps: 2, completed: true }]
        }),
        makeS1Log({
          variantId: 'air_bike',
          sets: [{ setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 1, actualReps: 1, completed: true }]
        })
      ]
    });

    const incompleteNewer = makeSession({
      id: 'sess_newer_incomplete',
      date: '2026-11-23T10:00:00.000Z',
      exerciseLogs: [
        makeS1Log({
          variantId: 'wall_ball',
          sets: [
            {
              setNumber: 1,
              targetWeight: 9,
              actualWeight: 9,
              targetReps: undefined as unknown as number,
              actualReps: undefined as unknown as number,
              completed: true
            }
          ]
        }),
        makeS1Log({
          variantId: 'plank_isometrico',
          sets: [
            {
              setNumber: 1,
              targetWeight: 0,
              actualWeight: 0,
              targetReps: undefined as unknown as number,
              actualReps: null as unknown as number,
              completed: true
            }
          ]
        }),
        makeS1Log({
          variantId: 'vogatore_metcon',
          sets: [
            {
              setNumber: 1,
              targetWeight: 400,
              actualWeight: null as unknown as number,
              targetReps: 1,
              actualReps: 1,
              completed: true
            }
          ]
        }),
        makeS1Log({
          variantId: 'air_bike',
          sets: [{ setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 0, actualReps: 0, completed: true }]
        })
      ]
    });

    // Verifica in entrambi gli ordini ([newer, older] come WorkoutContext e [older, newer])
    for (const ordered of [
      [incompleteNewer, completeOlder],
      [completeOlder, incompleteNewer]
    ]) {
      const report = buildWorkoutPdfReportData({
        sessionLogs: ordered,
        variants: INITIAL_EXERCISE_VARIANTS,
        variantWeights: {},
        timeFilterLabel: 'Tutto',
        exerciseTypeFilterLabel: 'Tutti',
        userProfile: DEFAULT_PROFILE
      });

      const wb = report.exercises.find(e => e.variantId === 'wall_ball')!;
      expect(wb.totalReps).toBeNull();
      expect(wb.maxDurationOrReps).toBeNull();
      expect(wb.volumeOrMetricLabel).toBe('—');
      expect(wb.maxValueLabel).toBe('9 · —');
      expect(wb.lastValueLabel).toBe('9 · —');

      const plank = report.exercises.find(e => e.variantId === 'plank_isometrico')!;
      expect(plank.totalReps).toBeNull();
      expect(plank.maxDurationOrReps).toBeNull();
      expect(plank.volumeOrMetricLabel).toBe('—');
      expect(plank.maxValueLabel).toBe('—');
      expect(plank.lastValueLabel).toBe('—');

      const rower = report.exercises.find(e => e.variantId === 'vogatore_metcon')!;
      expect(rower.totalMetricAmount).toBeNull();
      expect(rower.rawMaxWeight).toBeNull();
      expect(rower.rawLastWeight).toBeNull();
      expect(rower.totalReps).toBe(3);
      expect(rower.volumeOrMetricLabel).toBe('—');
      expect(rower.maxValueLabel).toBe('—');
      expect(rower.lastValueLabel).toBe('—');

      // Air bike ha SOLO zeri espliciti in entrambe le sedute -> totale valido pari a 0!
      const bike = report.exercises.find(e => e.variantId === 'air_bike')!;
      expect(bike.totalMetricAmount).toBe(0);
      expect(bike.totalReps).toBe(1);
      expect(bike.rawMaxWeight).toBe(0);
      expect(bike.volumeOrMetricLabel).toBe('0 cal');
      expect(bike.maxValueLabel).toBe('0 cal');
    }

    window.localStorage.setItem(
      STORAGE_KEYS.SESSION_LOGS,
      JSON.stringify([incompleteNewer, completeOlder])
    );
    renderHistoryView();
    fireEvent.click(screen.getByRole('button', { name: /Statistiche/i }));

    const wbRow = getStatsRowByName('Wall ball shot (Palla medica 9/6kg)');
    expect(within(wbRow).getByText('9 · —')).toBeInTheDocument();
    expect(within(wbRow).getByText('—')).toBeInTheDocument();
    expect(within(wbRow).queryByText('20 rip tot')).not.toBeInTheDocument();

    const plankRow = getStatsRowByName('Plank (a terra o zavorrato)');
    expect(within(plankRow).getAllByText('—')).toHaveLength(2);
    expect(within(plankRow).queryByText('60 s tot')).not.toBeInTheDocument();

    const rowerRow = getStatsRowByName('Vogatore Concept2 (RowErg)');
    expect(within(rowerRow).getAllByText('—')).toHaveLength(2);
    expect(within(rowerRow).queryByText(/1[.,]?000 m tot/)).not.toBeInTheDocument();

    const bikeRow = getStatsRowByName('Air bike (Echo / Assault Bike)');
    expect(within(bikeRow).getByText('0 cal')).toBeInTheDocument();
    expect(within(bikeRow).getByText('0 cal tot')).toBeInTheDocument();
  });
});
