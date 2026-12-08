// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '../context/ThemeContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { HeartRateProvider } from '../context/HeartRateContext';
import { WeightTrackingView } from '../components/WeightTrackingView';
import { WorkoutHistoryView } from '../components/WorkoutHistoryView';
import { ActiveWorkoutView } from '../components/ActiveWorkoutView';
import { VariantSelectorModal } from '../components/VariantSelectorModal';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { STORAGE_KEYS } from '../utils/storagePersistence';
import { buildExerciseSemanticSnapshot } from '../utils/semanticSnapshot';
import { buildVariantPresentation } from '../utils/weightTrackingPresentation';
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

function renderWithProviders(ui: React.ReactElement) {
  return render(
    <ThemeProvider>
      <WorkoutProvider>
        <HeartRateProvider>{ui}</HeartRateProvider>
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
  isFondamentale?: boolean;
  isStandalone?: boolean;
}): ExerciseLogItem {
  const variant = getVariant(params.variantId);
  const item: ExerciseLogItem = {
    variantId: variant.id,
    variantName: variant.name,
    isFondamentale: params.isFondamentale ?? variant.category === 'fondamentale',
    isStandalone: params.isStandalone ?? true,
    sets: params.sets
  };
  return {
    ...item,
    semanticSnapshot: buildExerciseSemanticSnapshot({
      item,
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: DEFAULT_PROFILE
    })
  };
}

function makeSession(overrides: Partial<WorkoutSessionLog> = {}): WorkoutSessionLog {
  return {
    id: 'sess_c81b_1',
    routineId: 'r_c81b',
    routineTitle: 'Seduta C81-B Test',
    dayKey: 'lun',
    date: '2026-11-22T10:00:00.000Z',
    startTime: Date.parse('2026-11-22T10:00:00.000Z'),
    endTime: Date.parse('2026-11-22T10:45:00.000Z'),
    durationSec: 2700,
    completed: true,
    exerciseLogs: [],
    totalActualRestSec: 0,
    averageRestSec: 0,
    restPeriods: [],
    ...overrides
  };
}

describe('FASE C.8.1-B — Metriche non ponderali, aggregazioni, default input e label Serie / Intervalli', () => {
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

  // =========================================================================
  // C81-01 — Aggregazioni non ponderali, zero esplicito vs assente, isolamento
  // =========================================================================

  it('1. C81-01: aggregazione metri multipli (valore × serie/intervalli) in WorkoutHistoryView e pdfExport', () => {
    const rowerLog = makeS1Log({
      variantId: 'vogatore_metcon',
      sets: [
        { setNumber: 1, targetWeight: 500, actualWeight: 500, targetReps: 2, actualReps: 2, completed: true },
        { setNumber: 2, targetWeight: 250, actualWeight: 250, targetReps: 3, actualReps: 3, completed: true }
      ]
    });

    const session = makeSession({
      id: 'sess_meters_multi',
      routineTitle: 'Sessione Vogatore Multi',
      exerciseLogs: [rowerLog]
    });

    const report = buildWorkoutPdfReportData({
      sessionLogs: [session],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: DEFAULT_PROFILE
    });

    expect(report.verifiedVolumeKg).toBe(0);
    expect(report.verifiedVolumeKgPerSide).toBe(0);
    const pdfRower = report.exercises.find(e => e.variantId === 'vogatore_metcon')!;
    expect(pdfRower.totalMetricAmount).toBe(1750);
    expect(pdfRower.maxValueLabel).toBe('500 m');
    expect(pdfRower.volumeOrMetricLabel).toMatch(/^1[.,]?750 m$/);

    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([session]));
    renderWithProviders(<WorkoutHistoryView />);

    fireEvent.click(screen.getByText('Sessione Vogatore Multi'));
    expect(screen.getByText('500 m ×2')).toBeInTheDocument();
    expect(screen.getByText('250 m ×3')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Statistiche/i }));
    expect(screen.getByText('500 m')).toBeInTheDocument();
    expect(screen.getByText(/1[.,]?750 m tot/)).toBeInTheDocument();
  });

  it('2. C81-01: aggregazione calorie multipli (valore × serie/intervalli) in WorkoutHistoryView e pdfExport', () => {
    const bikeLog = makeS1Log({
      variantId: 'air_bike',
      sets: [
        { setNumber: 1, targetWeight: 20, actualWeight: 20, targetReps: 2, actualReps: 2, completed: true },
        { setNumber: 2, targetWeight: 15, actualWeight: 15, targetReps: 1, actualReps: 1, completed: true }
      ]
    });

    const session = makeSession({
      id: 'sess_cal_multi',
      routineTitle: 'Sessione Air Bike Multi',
      exerciseLogs: [bikeLog]
    });

    const report = buildWorkoutPdfReportData({
      sessionLogs: [session],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: DEFAULT_PROFILE
    });

    expect(report.verifiedVolumeKg).toBe(0);
    const pdfBike = report.exercises.find(e => e.variantId === 'air_bike')!;
    expect(pdfBike.totalMetricAmount).toBe(55);
    expect(pdfBike.volumeOrMetricLabel).toBe('55 cal');

    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([session]));
    renderWithProviders(<WorkoutHistoryView />);

    fireEvent.click(screen.getByRole('button', { name: /Statistiche/i }));
    expect(screen.getByText('20 cal')).toBeInTheDocument();
    expect(screen.getByText('55 cal tot')).toBeInTheDocument();
  });

  it('3. C81-01: aggregazione secondi isometrici e ripetizioni non ponderabili senza contaminare kg', () => {
    const plankLog = makeS1Log({
      variantId: 'plank_isometrico',
      sets: [
        { setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 45, actualReps: 45, completed: true },
        { setNumber: 2, targetWeight: 0, actualWeight: 0, targetReps: 30, actualReps: 30, completed: true }
      ]
    });
    const wallBallLog = makeS1Log({
      variantId: 'wall_ball',
      sets: [
        { setNumber: 1, targetWeight: 9, actualWeight: 9, targetReps: 15, actualReps: 15, completed: true },
        { setNumber: 2, targetWeight: 9, actualWeight: 9, targetReps: 10, actualReps: 10, completed: true }
      ]
    });

    const session = makeSession({
      id: 'sess_iso_rep',
      routineTitle: 'Sessione Iso e Rip',
      exerciseLogs: [plankLog, wallBallLog]
    });

    const report = buildWorkoutPdfReportData({
      sessionLogs: [session],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: DEFAULT_PROFILE
    });

    expect(report.verifiedVolumeKg).toBe(0);
    const pdfPlank = report.exercises.find(e => e.variantId === 'plank_isometrico')!;
    const pdfWallBall = report.exercises.find(e => e.variantId === 'wall_ball')!;
    expect(pdfPlank.totalReps).toBe(75);
    expect(pdfPlank.volumeOrMetricLabel).toBe('75 s');
    expect(pdfWallBall.totalReps).toBe(25);
    expect(pdfWallBall.volumeOrMetricLabel).toBe('25 rip');

    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([session]));
    renderWithProviders(<WorkoutHistoryView />);

    fireEvent.click(screen.getByRole('button', { name: /Statistiche/i }));
    expect(screen.getByText('45 s')).toBeInTheDocument();
    expect(screen.getByText('75 s tot')).toBeInTheDocument();
    expect(screen.getByText('9 · 15 rip')).toBeInTheDocument();
    expect(screen.getByText('25 rip tot')).toBeInTheDocument();
  });

  it('4. C81-01: reps = 0 esplicito su metri e calorie NON viene gonfiato a 1 da Math.max(1, ...)', () => {
    const rowerZeroReps = makeS1Log({
      variantId: 'vogatore_metcon',
      sets: [{ setNumber: 1, targetWeight: 500, actualWeight: 500, targetReps: 0, actualReps: 0, completed: true }]
    });
    const bikeZeroReps = makeS1Log({
      variantId: 'air_bike',
      sets: [{ setNumber: 1, targetWeight: 30, actualWeight: 30, targetReps: 0, actualReps: 0, completed: true }]
    });

    const session = makeSession({
      id: 'sess_zero_reps_no_inflate',
      routineTitle: 'Sessione Zero Intervalli',
      exerciseLogs: [rowerZeroReps, bikeZeroReps]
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
    const pdfBike = report.exercises.find(e => e.variantId === 'air_bike')!;
    expect(pdfRower.totalMetricAmount).toBe(0);
    expect(pdfRower.totalReps).toBe(0);
    expect(pdfRower.volumeOrMetricLabel).toBe('0 m');
    expect(pdfBike.totalMetricAmount).toBe(0);
    expect(pdfBike.totalReps).toBe(0);
    expect(pdfBike.volumeOrMetricLabel).toBe('0 cal');

    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([session]));
    renderWithProviders(<WorkoutHistoryView />);

    fireEvent.click(screen.getByText('Sessione Zero Intervalli'));
    expect(screen.getByText('500 m ×0')).toBeInTheDocument();
    expect(screen.getByText('30 cal ×0')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Statistiche/i }));
    expect(screen.getByText('0 m tot')).toBeInTheDocument();
    expect(screen.getByText('0 cal tot')).toBeInTheDocument();
    expect(screen.queryByText('500 m tot')).not.toBeInTheDocument();
    expect(screen.queryByText('30 cal tot')).not.toBeInTheDocument();
  });

  it('5. C81-01: WorkoutHistoryView distingue esplicito 0 (mostra 0) da campo assente/undefined/null (mostra —)', () => {
    const explicitZeroSession = makeSession({
      id: 'sess_explicit_zero_ui',
      routineTitle: 'Sessione Zero Esplicito',
      exerciseLogs: [
        makeS1Log({
          variantId: 'air_bike',
          sets: [{ setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 1, actualReps: 1, completed: true }]
        }),
        makeS1Log({
          variantId: 'plank_isometrico',
          sets: [{ setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 0, actualReps: 0, completed: true }]
        })
      ]
    });

    const missingFieldsSession = makeSession({
      id: 'sess_missing_fields_ui',
      routineTitle: 'Sessione Campi Assenti',
      date: '2026-11-21T10:00:00.000Z',
      startTime: Date.parse('2026-11-21T10:00:00.000Z'),
      endTime: Date.parse('2026-11-21T10:45:00.000Z'),
      exerciseLogs: [
        {
          variantId: 'vogatore_metcon',
          variantName: 'Vogatore Assente',
          isFondamentale: false,
          sets: [
            {
              setNumber: 1,
              targetWeight: undefined as unknown as number,
              actualWeight: undefined as unknown as number,
              targetReps: undefined as unknown as number,
              actualReps: undefined as unknown as number,
              completed: true
            }
          ],
          semanticSnapshot: buildExerciseSemanticSnapshot({
            item: {
              variantId: 'vogatore_metcon',
              variantName: 'Vogatore Assente',
              sets: []
            },
            variants: INITIAL_EXERCISE_VARIANTS,
            userProfile: DEFAULT_PROFILE
          })
        }
      ]
    });

    window.localStorage.setItem(
      STORAGE_KEYS.SESSION_LOGS,
      JSON.stringify([explicitZeroSession, missingFieldsSession])
    );

    renderWithProviders(<WorkoutHistoryView />);

    fireEvent.click(screen.getByText('Sessione Zero Esplicito'));
    expect(screen.getByText('0 cal')).toBeInTheDocument();
    expect(screen.getByText('0s')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Statistiche/i }));
    expect(screen.getByText('0 cal tot')).toBeInTheDocument();
    expect(screen.getByText('0 s tot')).toBeInTheDocument();

    const rowerMissingRow =
      screen.getByText('Vogatore Assente').closest('div')!.parentElement!.parentElement!.parentElement!;
    expect(within(rowerMissingRow).getAllByText('—').length).toBeGreaterThanOrEqual(2);
    expect(within(rowerMissingRow).queryByText('0 m')).not.toBeInTheDocument();
    expect(within(rowerMissingRow).queryByText('0 m tot')).not.toBeInTheDocument();
    expect(within(rowerMissingRow).queryByText(/null|undefined/i)).not.toBeInTheDocument();
  });

  it('6. C81-01: pdfExport distingue 0 esplicito da null/undefined sia in sessionLogs sia in variantWeights orfani', () => {
    const airBikeExplicitZero = makeS1Log({
      variantId: 'air_bike',
      sets: [{ setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 1, actualReps: 1, completed: true }]
    });
    const rowerAbsent: ExerciseLogItem = {
      variantId: 'vogatore_metcon',
      variantName: 'Vogatore Campi Mancanti',
      isFondamentale: false,
      sets: [
        {
          setNumber: 1,
          targetWeight: undefined as unknown as number,
          actualWeight: null as unknown as number,
          targetReps: undefined as unknown as number,
          actualReps: undefined as unknown as number,
          completed: true
        }
      ],
      semanticSnapshot: buildExerciseSemanticSnapshot({
        item: {
          variantId: 'vogatore_metcon',
          variantName: 'Vogatore Campi Mancanti',
          sets: []
        },
        variants: INITIAL_EXERCISE_VARIANTS,
        userProfile: DEFAULT_PROFILE
      })
    };

    const orphanMissingStats: Record<string, ExerciseVariantStats> = {
      plank_isometrico: {
        variantId: 'plank_isometrico',
        variantName: 'Plank Orfano Assente',
        maxWeightKg: 0,
        lastUsedWeightKg: 0,
        lastUsedReps: 0,
        lastTrainedDate: '2026-11-18T10:00:00.000Z',
        progressionStreak: 0,
        history: [
          {
            date: '2026-11-18T10:00:00.000Z',
            source: 'manual',
            maxWeight: undefined as unknown as number,
            volumeKg: 0,
            sets: [
              {
                weight: undefined as unknown as number,
                reps: undefined as unknown as number,
                completed: true
              }
            ],
            manualSnapshot: buildExerciseSemanticSnapshot({
              item: {
                variantId: 'plank_isometrico',
                variantName: 'Plank Orfano Assente',
                sets: []
              },
              variants: INITIAL_EXERCISE_VARIANTS,
              userProfile: DEFAULT_PROFILE
            })
          }
        ]
      }
    };

    const session = makeSession({
      id: 'sess_pdf_zero_vs_null',
      exerciseLogs: [airBikeExplicitZero, rowerAbsent]
    });

    const report = buildWorkoutPdfReportData({
      sessionLogs: [session],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: orphanMissingStats,
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: DEFAULT_PROFILE
    });

    const pdfBikeZero = report.exercises.find(e => e.variantId === 'air_bike')!;
    const pdfRowerAbsent = report.exercises.find(e => e.variantName === 'Vogatore Campi Mancanti')!;
    const pdfPlankAbsent = report.exercises.find(e => e.variantName === 'Plank Orfano Assente')!;

    expect(pdfBikeZero.rawMaxWeight).toBe(0);
    expect(pdfBikeZero.totalMetricAmount).toBe(0);
    expect(pdfBikeZero.maxValueLabel).toBe('0 cal');
    expect(pdfBikeZero.volumeOrMetricLabel).toBe('0 cal');

    expect(pdfRowerAbsent.rawMaxWeight).toBeNull();
    expect(pdfRowerAbsent.totalMetricAmount).toBeNull();
    expect(pdfRowerAbsent.maxValueLabel).toBe('—');
    expect(pdfRowerAbsent.volumeOrMetricLabel).toBe('—');

    expect(pdfPlankAbsent.maxDurationOrReps).toBeNull();
    expect(pdfPlankAbsent.totalReps).toBeNull();
    expect(pdfPlankAbsent.maxValueLabel).toBe('—');
    expect(pdfPlankAbsent.volumeOrMetricLabel).toBe('—');
  });

  it('7. C81-01: isolamento rigoroso — nessuna contaminazione di metri/calorie/secondi/ripetizioni in kg o kg/lato', () => {
    const mixedSession = makeSession({
      id: 'sess_strict_isolation',
      exerciseLogs: [
        makeS1Log({
          variantId: 'back_squat',
          sets: [{ setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true }]
        }),
        makeS1Log({
          variantId: 'panca_manubri',
          sets: [{ setNumber: 1, targetWeight: 20, actualWeight: 20, targetReps: 10, actualReps: 10, completed: true }]
        }),
        makeS1Log({
          variantId: 'vogatore_metcon',
          sets: [{ setNumber: 1, targetWeight: 2000, actualWeight: 2000, targetReps: 2, actualReps: 2, completed: true }]
        }),
        makeS1Log({
          variantId: 'air_bike',
          sets: [{ setNumber: 1, targetWeight: 40, actualWeight: 40, targetReps: 3, actualReps: 3, completed: true }]
        }),
        makeS1Log({
          variantId: 'plank_isometrico',
          sets: [{ setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 60, actualReps: 60, completed: true }]
        }),
        makeS1Log({
          variantId: 'wall_ball',
          sets: [{ setNumber: 1, targetWeight: 9, actualWeight: 9, targetReps: 25, actualReps: 25, completed: true }]
        })
      ]
    });

    const report = buildWorkoutPdfReportData({
      sessionLogs: [mixedSession],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: DEFAULT_PROFILE
    });

    expect(report.verifiedVolumeKg).toBe(500);
    expect(report.verifiedVolumeKgPerSide).toBe(200);

    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([mixedSession]));
    renderWithProviders(<WorkoutHistoryView />);
    fireEvent.click(screen.getByRole('button', { name: /Statistiche/i }));
    const volumeCard = screen.getByText('Volume sollevato').closest('div')!.parentElement!;
    expect(within(volumeCard).getByText('500 kg')).toBeInTheDocument();
    expect(within(volumeCard).getByText('200 kg/lato (separato)')).toBeInTheDocument();
  });

  // =========================================================================
  // C81-04 — Default input nuovi record (Metri=1, Calorie=1, Secondi=45, Ripetizioni=1)
  // =========================================================================

  it('8. C81-04: buildVariantPresentation applica default metri=1, calorie=1, secondi=45, ripetizioni=1 per nuovi record senza storico', () => {
    const rowerPres = buildVariantPresentation({
      variant: getVariant('vogatore_metcon'),
      stats: undefined,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null,
      estimated1RM: 0
    });
    expect(rowerPres.manualModalConfig.initialWeight).toBe(1);
    expect(rowerPres.manualModalConfig.initialReps).toBe(1);

    const dballCarryPres = buildVariantPresentation({
      variant: getVariant('dball_carry'),
      stats: undefined,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null,
      estimated1RM: 0
    });
    expect(dballCarryPres.manualModalConfig.initialWeight).toBe(1);
    expect(dballCarryPres.manualModalConfig.initialReps).toBe(1);

    const airBikePres = buildVariantPresentation({
      variant: getVariant('air_bike'),
      stats: undefined,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null,
      estimated1RM: 0
    });
    expect(airBikePres.manualModalConfig.initialWeight).toBe(1);
    expect(airBikePres.manualModalConfig.initialReps).toBe(1);

    const plankPres = buildVariantPresentation({
      variant: getVariant('plank_isometrico'),
      stats: undefined,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null,
      estimated1RM: 0
    });
    expect(plankPres.manualModalConfig.initialReps).toBe(45);

    const wallBallPres = buildVariantPresentation({
      variant: getVariant('wall_ball'),
      stats: undefined,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null,
      estimated1RM: 0
    });
    expect(wallBallPres.manualModalConfig.initialReps).toBe(1);

    const pushUpPres = buildVariantPresentation({
      variant: getVariant('push_up'),
      stats: undefined,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null,
      estimated1RM: 0
    });
    expect(pushUpPres.manualModalConfig.initialReps).toBe(1);

    // Le varianti pesate mantengono i default consolidati
    const squatPres = buildVariantPresentation({
      variant: getVariant('back_squat'),
      stats: undefined,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null,
      estimated1RM: 0
    });
    expect(squatPres.manualModalConfig.initialWeight).toBe(20);
    expect(squatPres.manualModalConfig.initialReps).toBe(5);
  });

  it('9. C81-04: WeightTrackingView precompila modal Modifica nuovo record con metri=1, calorie=1, secondi=45, ripetizioni=1', () => {
    renderWithProviders(<WeightTrackingView />);

    const openAndReadModal = (cardName: string, primaryLabel: string, secondaryLabel: string) => {
      const card = screen.getByRole('article', { name: cardName });
      fireEvent.click(within(card).getByRole('button', { name: /Modifica/i }));
      const primary = (screen.getByLabelText(primaryLabel) as HTMLInputElement).value;
      const secondary = (screen.getByLabelText(secondaryLabel) as HTMLInputElement).value;
      fireEvent.click(screen.getByRole('button', { name: /Annulla/i }));
      return { primary, secondary };
    };

    expect(
      openAndReadModal('Vogatore Concept2 (RowErg)', 'Distanza registrata (m)', 'Serie / Intervalli')
    ).toEqual({ primary: '1', secondary: '1' });

    expect(
      openAndReadModal('Air bike (Echo / Assault Bike)', 'Calorie registrate (cal)', 'Serie / Intervalli')
    ).toEqual({ primary: '1', secondary: '1' });

    expect(
      openAndReadModal('Plank (a terra o zavorrato)', 'Zavorra aggiuntiva (kg · 0 = solo corpo libero)', 'Durata (secondi)')
    ).toEqual({ primary: '0', secondary: '45' });

    expect(
      openAndReadModal('Wall ball shot (Palla medica 9/6kg)', 'Carico attrezzo (kg · 0 = senza carico)', 'Ripetizioni eseguite')
    ).toEqual({ primary: '0', secondary: '1' });
  });

  it('10. C81-04: ActiveWorkoutView usa default metri=1, calorie=1, secondi=45, ripetizioni=1 su nuove aggiunte live senza storico', () => {
    const initialActive: WorkoutSessionLog = makeSession({
      id: 'active_live_c81b',
      routineId: 'r_live_c81b',
      routineTitle: 'Live C81-B',
      dayKey: 'lun',
      startTime: Date.parse('2026-11-25T10:00:00.000Z'),
      completed: false,
      exerciseLogs: [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          isStandalone: true,
          sets: [{ setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: false }]
        }
      ]
    });
    window.localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION, JSON.stringify(initialActive));

    let ctx!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      ctx = useWorkout();
      return <ActiveWorkoutView />;
    };
    renderWithProviders(<Probe />);

    const addLiveVariant = (searchValue: string, nameRegex: RegExp) => {
      fireEvent.click(screen.getByRole('button', { name: /Aggiungi Esercizio Singolo/i }));
      const search = screen.getByPlaceholderText(/Cerca nome, muscolo/i);
      fireEvent.change(search, { target: { value: searchValue } });
      const btns = screen.getAllByRole('button', { name: nameRegex });
      fireEvent.click(btns[btns.length - 1]);
    };

    addLiveVariant('Vogatore Concept2', /Vogatore Concept2/i);
    addLiveVariant('Air bike', /Air bike/i);
    addLiveVariant('Plank (a terra', /Plank \(a terra/i);
    addLiveVariant('Wall ball', /Wall ball/i);

    const addedRower = ctx.activeSession!.exerciseLogs.find(l => l.variantId === 'vogatore_metcon')!;
    const addedBike = ctx.activeSession!.exerciseLogs.find(l => l.variantId === 'air_bike')!;
    const addedPlank = ctx.activeSession!.exerciseLogs.find(l => l.variantId === 'plank_isometrico')!;
    const addedWallBall = ctx.activeSession!.exerciseLogs.find(l => l.variantId === 'wall_ball')!;

    expect(addedRower.sets[0]).toMatchObject({ actualWeight: 1, actualReps: 1 });
    expect(addedBike.sets[0]).toMatchObject({ actualWeight: 1, actualReps: 1 });
    expect(addedPlank.sets[0]).toMatchObject({ actualWeight: 0, actualReps: 45 });
    expect(addedWallBall.sets[0]).toMatchObject({ actualWeight: 0, actualReps: 1 });
  });

  it('11. C81-04: NON sovrascrive valori già presenti o modificati dall’utente (storico salvato preservato)', () => {
    const savedStats: Record<string, ExerciseVariantStats> = {
      vogatore_metcon: {
        variantId: 'vogatore_metcon',
        variantName: 'Vogatore Concept2 (RowErg)',
        maxWeightKg: 1200,
        lastUsedWeightKg: 1200,
        lastUsedReps: 3,
        lastTrainedDate: '2026-11-20T10:00:00.000Z',
        progressionStreak: 0,
        history: [
          {
            date: '2026-11-20T10:00:00.000Z',
            timestampMs: Date.parse('2026-11-20T10:00:00.000Z'),
            source: 'manual',
            sets: [{ weight: 1200, reps: 3, completed: true }],
            maxWeight: 1200,
            volumeKg: 0
          }
        ]
      },
      plank_isometrico: {
        variantId: 'plank_isometrico',
        variantName: 'Plank (a terra o zavorrato)',
        maxWeightKg: 10,
        lastUsedWeightKg: 10,
        lastUsedReps: 90,
        lastTrainedDate: '2026-11-20T10:00:00.000Z',
        progressionStreak: 0,
        history: [
          {
            date: '2026-11-20T10:00:00.000Z',
            timestampMs: Date.parse('2026-11-20T10:00:00.000Z'),
            source: 'manual',
            sets: [{ weight: 10, reps: 90, completed: true }],
            maxWeight: 10,
            volumeKg: 0
          }
        ]
      }
    };

    const rowerPres = buildVariantPresentation({
      variant: getVariant('vogatore_metcon'),
      stats: savedStats.vogatore_metcon,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null,
      estimated1RM: 0
    });
    expect(rowerPres.manualModalConfig.initialWeight).toBe(1200);
    expect(rowerPres.manualModalConfig.initialReps).toBe(3);

    const plankPres = buildVariantPresentation({
      variant: getVariant('plank_isometrico'),
      stats: savedStats.plank_isometrico,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null,
      estimated1RM: 0
    });
    expect(plankPres.manualModalConfig.initialWeight).toBe(10);
    expect(plankPres.manualModalConfig.initialReps).toBe(90);

    window.localStorage.setItem(STORAGE_KEYS.VARIANT_WEIGHTS, JSON.stringify(savedStats));
    renderWithProviders(<WeightTrackingView />);
    const rowerCard = screen.getByRole('article', { name: 'Vogatore Concept2 (RowErg)' });
    fireEvent.click(within(rowerCard).getByRole('button', { name: /Modifica/i }));
    expect((screen.getByLabelText('Distanza registrata (m)') as HTMLInputElement).value).toBe('1200');
    expect((screen.getByLabelText('Serie / Intervalli') as HTMLInputElement).value).toBe('3');
  });

  it('12. C81-04: NON sovrascrive valori 0 espliciti storici con 1 o 45 (né in WeightTrackingView né in ActiveWorkoutView)', () => {
    const zeroStats: Record<string, ExerciseVariantStats> = {
      vogatore_metcon: {
        variantId: 'vogatore_metcon',
        variantName: 'Vogatore Concept2 (RowErg)',
        maxWeightKg: 0,
        lastUsedWeightKg: 0,
        lastUsedReps: 0,
        lastTrainedDate: '2026-11-20T10:00:00.000Z',
        progressionStreak: 0,
        history: [
          {
            date: '2026-11-20T10:00:00.000Z',
            timestampMs: Date.parse('2026-11-20T10:00:00.000Z'),
            source: 'manual',
            sets: [{ weight: 0, reps: 0, completed: true }],
            maxWeight: 0,
            volumeKg: 0
          }
        ]
      },
      plank_isometrico: {
        variantId: 'plank_isometrico',
        variantName: 'Plank (a terra o zavorrato)',
        maxWeightKg: 0,
        lastUsedWeightKg: 0,
        lastUsedReps: 0,
        lastTrainedDate: '2026-11-20T10:00:00.000Z',
        progressionStreak: 0,
        history: [
          {
            date: '2026-11-20T10:00:00.000Z',
            timestampMs: Date.parse('2026-11-20T10:00:00.000Z'),
            source: 'manual',
            sets: [{ weight: 0, reps: 0, completed: true }],
            maxWeight: 0,
            volumeKg: 0
          }
        ]
      }
    };

    const rowerZeroPres = buildVariantPresentation({
      variant: getVariant('vogatore_metcon'),
      stats: zeroStats.vogatore_metcon,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null,
      estimated1RM: 0
    });
    expect(rowerZeroPres.manualModalConfig.initialWeight).toBe(0);
    expect(rowerZeroPres.manualModalConfig.initialReps).toBe(0);

    const plankZeroPres = buildVariantPresentation({
      variant: getVariant('plank_isometrico'),
      stats: zeroStats.plank_isometrico,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null,
      estimated1RM: 0
    });
    expect(plankZeroPres.manualModalConfig.initialWeight).toBe(0);
    expect(plankZeroPres.manualModalConfig.initialReps).toBe(0);

    // ActiveWorkoutView non sovrascrive lo 0 storico con 1 quando esiste uno storico registrato a 0
    const activeSession: WorkoutSessionLog = makeSession({
      id: 'active_zero_keep',
      routineId: 'r_zero_keep',
      routineTitle: 'Live Zero Keep',
      dayKey: 'lun',
      startTime: Date.parse('2026-11-25T10:00:00.000Z'),
      completed: false,
      exerciseLogs: []
    });
    window.localStorage.setItem(STORAGE_KEYS.VARIANT_WEIGHTS, JSON.stringify(zeroStats));
    window.localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION, JSON.stringify(activeSession));

    let ctx!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      ctx = useWorkout();
      return <ActiveWorkoutView />;
    };
    renderWithProviders(<Probe />);

    fireEvent.click(screen.getByRole('button', { name: /Aggiungi Esercizio Singolo/i }));
    const search = screen.getByPlaceholderText(/Cerca nome, muscolo/i);
    fireEvent.change(search, { target: { value: 'Vogatore Concept2' } });
    const btns = screen.getAllByRole('button', { name: /Vogatore Concept2/i });
    fireEvent.click(btns[btns.length - 1]);

    const added = ctx.activeSession!.exerciseLogs.find(l => l.variantId === 'vogatore_metcon')!;
    expect(added.sets[0].actualWeight).toBe(0);
  });

  it('13. C81-04: record legacy con campi mancanti NON riceve scrittura retroattiva di default nello storage o nei report', () => {
    const legacySessions: WorkoutSessionLog[] = [
      makeSession({
        id: 'sess_legacy_missing',
        routineTitle: 'Seduta Legacy Incompleta',
        exerciseLogs: [
          {
            variantId: 'air_bike',
            variantName: 'Air bike Legacy',
            isFondamentale: false,
            sets: [
              {
                setNumber: 1,
                targetWeight: undefined as unknown as number,
                actualWeight: undefined as unknown as number,
                targetReps: undefined as unknown as number,
                actualReps: undefined as unknown as number,
                completed: true
              }
            ]
          }
        ]
      })
    ];

    const serializedBefore = JSON.stringify(legacySessions);
    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, serializedBefore);

    const report = buildWorkoutPdfReportData({
      sessionLogs: legacySessions,
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: DEFAULT_PROFILE
    });

    const pdfEx = report.exercises[0];
    expect(pdfEx.rawMaxWeight).toBeNull();
    expect(pdfEx.maxDurationOrReps).toBeNull();
    expect(pdfEx.maxValueLabel).toBe('—');
    expect(pdfEx.volumeOrMetricLabel).toBe('Non verificabile');

    renderWithProviders(<WorkoutHistoryView />);
    fireEvent.click(screen.getByText('Seduta Legacy Incompleta'));
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(1);
    expect(window.localStorage.getItem(STORAGE_KEYS.SESSION_LOGS)).toBe(serializedBefore);
  });

  it('14. C81-04: VariantSelectorModal applica 45/1 per preset 1 Serie Live ma preserva preset espliciti come 3×10', () => {
    const onSelect = vi.fn();
    renderWithProviders(
      <VariantSelectorModal
        currentVariantId=""
        pattern=""
        isOpen={true}
        mode="add_standalone"
        onClose={vi.fn()}
        onSelect={onSelect}
      />
    );

    // Preset default: 1 Serie Live -> Plank 45, Wall ball 1
    fireEvent.change(screen.getByPlaceholderText(/Cerca nome, muscolo/i), {
      target: { value: 'Plank (a terra' }
    });
    const plankButtons = screen.getAllByRole('button', { name: /Plank \(a terra/i });
    fireEvent.click(plankButtons[plankButtons.length - 1]);
    expect(onSelect).toHaveBeenLastCalledWith('plank_isometrico', false, { sets: 1, reps: 45 });

    // Se l'utente sceglie esplicitamente preset 3 × 10 -> rispetta sets=3, reps=10
    fireEvent.click(screen.getByRole('button', { name: '3 × 10' }));
    fireEvent.change(screen.getByPlaceholderText(/Cerca nome, muscolo/i), {
      target: { value: 'Wall ball' }
    });
    const wbButtons = screen.getAllByRole('button', { name: /Wall ball/i });
    fireEvent.click(wbButtons[wbButtons.length - 1]);
    expect(onSelect).toHaveBeenLastCalledWith('wall_ball', false, { sets: 3, reps: 10 });
  });

  // =========================================================================
  // C81-05 — Sostituzione etichetta "Ripetizioni" con "Serie / Intervalli"
  // =========================================================================

  it('15. C81-05: presentation adapter e WeightTrackingView mostrano "Serie / Intervalli" per cardio/metri/calorie e mai "Ripetizioni"', () => {
    const airBikePres = buildVariantPresentation({
      variant: getVariant('air_bike'),
      stats: undefined,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null,
      estimated1RM: 0
    });
    const rowerPres = buildVariantPresentation({
      variant: getVariant('vogatore_metcon'),
      stats: undefined,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null,
      estimated1RM: 0
    });
    const dballCarryPres = buildVariantPresentation({
      variant: getVariant('dball_carry'),
      stats: undefined,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null,
      estimated1RM: 0
    });

    expect(airBikePres.manualModalConfig.repsLabel).toBe('Serie / Intervalli');
    expect(rowerPres.manualModalConfig.repsLabel).toBe('Serie / Intervalli');
    expect(dballCarryPres.manualModalConfig.repsLabel).toBe('Serie / Intervalli');
    expect(dballCarryPres.kpi3Label).toBe('Serie / Intervalli');

    renderWithProviders(<WeightTrackingView />);
    const carryCard = screen.getByRole('article', {
      name: 'D-Ball / Sandbag carry al petto (Bear hug carry)'
    });
    expect(within(carryCard).getByText('Serie / Intervalli')).toBeInTheDocument();
    expect(within(carryCard).queryByText('Ripetizioni')).not.toBeInTheDocument();

    fireEvent.click(within(carryCard).getByRole('button', { name: /Modifica/i }));
    expect(screen.getByLabelText('Serie / Intervalli')).toBeInTheDocument();
    expect(screen.queryByLabelText(/Ripetizioni/i)).not.toBeInTheDocument();
  });

  it('16. C81-05: ActiveWorkoutView mostra "Serie / Intervalli" per cardio/metri/calorie preservando le etichette di altre metriche', () => {
    const activeSession: WorkoutSessionLog = makeSession({
      id: 'active_labels_c81b',
      routineId: 'r_labels_c81b',
      routineTitle: 'Labels Check',
      dayKey: 'lun',
      startTime: Date.parse('2026-11-25T10:00:00.000Z'),
      completed: false,
      exerciseLogs: [
        {
          variantId: 'air_bike',
          variantName: 'Air bike (Echo / Assault Bike)',
          isFondamentale: false,
          isStandalone: true,
          sets: [{ setNumber: 1, targetWeight: 20, actualWeight: 20, targetReps: 1, actualReps: 1, completed: false }]
        },
        {
          variantId: 'vogatore_metcon',
          variantName: 'Vogatore Concept2 (RowErg)',
          isFondamentale: false,
          isStandalone: true,
          sets: [{ setNumber: 1, targetWeight: 500, actualWeight: 500, targetReps: 1, actualReps: 1, completed: false }]
        },
        {
          variantId: 'plank_isometrico',
          variantName: 'Plank (a terra o zavorrato)',
          isFondamentale: false,
          isStandalone: true,
          sets: [{ setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 45, actualReps: 45, completed: false }]
        },
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          isStandalone: true,
          sets: [{ setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: false }]
        }
      ]
    });

    window.localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION, JSON.stringify(activeSession));
    renderWithProviders(<ActiveWorkoutView />);

    // 1. Air bike -> Calorie (cal) + Serie / Intervalli
    expect(screen.getByText('Calorie (cal)')).toBeInTheDocument();
    expect(screen.getByText('Serie / Intervalli')).toBeInTheDocument();
    expect(screen.queryByText('Ripetizioni')).not.toBeInTheDocument();

    // 2. Vogatore -> Distanza (m) + Serie / Intervalli
    fireEvent.click(screen.getAllByRole('button', { name: /Vogatore Concept2/i })[0]);
    expect(screen.getByText('Distanza (m)')).toBeInTheDocument();
    expect(screen.getByText('Serie / Intervalli')).toBeInTheDocument();
    expect(screen.queryByText('Ripetizioni')).not.toBeInTheDocument();

    // 3. Plank -> Durata (sec) preservata
    fireEvent.click(screen.getAllByRole('button', { name: /Plank/i })[0]);
    expect(screen.getByText('Durata (sec)')).toBeInTheDocument();
    expect(screen.queryByText('Serie / Intervalli')).not.toBeInTheDocument();

    // 4. Back squat -> Carico (kg) + Ripetizioni preservate
    fireEvent.click(screen.getAllByRole('button', { name: /Back squat/i })[0]);
    expect(screen.getByText('Carico (kg)')).toBeInTheDocument();
    expect(screen.getByText('Ripetizioni')).toBeInTheDocument();
  });
});
