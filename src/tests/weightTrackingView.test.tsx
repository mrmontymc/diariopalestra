// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '../context/ThemeContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { HeartRateProvider } from '../context/HeartRateContext';
import { WeightTrackingView } from '../components/WeightTrackingView';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { STORAGE_KEYS } from '../utils/storagePersistence';
import { rebuildVariantWeightsFromHistory } from '../utils/weightStats';
import { buildManualSemanticSnapshot } from '../utils/semanticSnapshot';
import { resolveHistoryEntryVolumePresentation } from '../utils/volumePresentation';
import {
  buildVariantPresentation,
  formatExpandedHistoryPrimaryValue,
  formatHistoryDateLabel,
  getVariantUnitLabel,
  isBodyweightStrengthVariant,
  isCardioWeightVariant,
  resolveExpandedHistoryPrimaryMetric
} from '../utils/weightTrackingPresentation';
import type {
  CardioUserProfile,
  ExerciseVariantStats,
  VariantWeightHistoryEntry,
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

function getCard(variantName: string): HTMLElement {
  return screen.getByRole('article', { name: variantName });
}

function makeSession(overrides: Partial<WorkoutSessionLog> = {}): WorkoutSessionLog {
  return {
    id: 'sess_1',
    routineId: 'r_test',
    routineTitle: 'Test Session',
    dayKey: 'lun',
    date: '2026-11-10T10:00:00.000Z',
    startTime: Date.parse('2026-11-10T10:00:00.000Z'),
    endTime: Date.parse('2026-11-10T10:45:00.000Z'),
    durationSec: 2700,
    completed: true,
    exerciseLogs: [],
    totalActualRestSec: 0,
    averageRestSec: 0,
    restPeriods: [],
    ...overrides
  };
}

describe('C.2.3 — WeightTrackingView UI, classificazione prestazioni e coerenza unità', () => {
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

  it('Unit helpers: formatHistoryDateLabel, isCardioWeightVariant, isBodyweightStrengthVariant, getVariantUnitLabel', () => {
    expect(formatHistoryDateLabel('legacy-unknown')).toBe('Data non disponibile');
    expect(formatHistoryDateLabel('')).toBe('Data non disponibile');
    expect(formatHistoryDateLabel('invalid-date', undefined)).toBe('Data non disponibile');
    expect(formatHistoryDateLabel('2026-11-15T10:00:00.000Z')).not.toContain('Invalid');

    const shuttle = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'shuttle_run_metcon')!;
    const jumpRope = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'jump_rope_du')!;
    const pullup = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'trazioni_sbarra')!;
    const pushUp = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'push_up')!;
    const plank = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'plank_isometrico')!;
    const burpees = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'burpees_over_bar')!;

    expect(isCardioWeightVariant(shuttle)).toBe(true);
    expect(isBodyweightStrengthVariant(shuttle)).toBe(false);
    expect(isBodyweightStrengthVariant(jumpRope)).toBe(false);
    expect(isBodyweightStrengthVariant(pullup)).toBe(true);
    expect(isBodyweightStrengthVariant(pushUp)).toBe(true);
    expect(isBodyweightStrengthVariant(plank)).toBe(false);
    expect(isBodyweightStrengthVariant(burpees)).toBe(false);

    expect(getVariantUnitLabel('kg')).toBe('kg');
    expect(getVariantUnitLabel('kg_lato')).toBe('kg/lato');
    expect(getVariantUnitLabel('secondi')).toBe('s');
    expect(getVariantUnitLabel('calorie')).toBe('cal');
    expect(getVariantUnitLabel('metri')).toBe('m');
    expect(getVariantUnitLabel('ripetizioni')).toBe('rip');
  });

  it('A.1 & A.2: installazione pulita ed esercizi corpo libero mai eseguiti mostrano -- senza pesi sintetici', () => {
    renderWithProviders(<WeightTrackingView />);

    const squatCard = getCard('Back squat');
    expect(within(squatCard).getByText('Nessuna prestazione registrata')).toBeInTheDocument();
    expect(within(squatCard).getAllByText('--')).toHaveLength(3);

    const pullupCard = getCard('Trazioni alla sbarra');
    expect(within(pullupCard).getByText('Nessuna prestazione registrata')).toBeInTheDocument();
    expect(within(pullupCard).getAllByText('--')).toHaveLength(3);
    expect(within(pullupCard).getByText(/Corpo libero \(profilo 75 kg\)/)).toBeInTheDocument();
    expect(within(pullupCard).queryByText(/71\.3 kg/)).not.toBeInTheDocument();

    const dipCard = getCard('Dip tra panche (o push-up stretti)');
    expect(within(dipCard).getByText('Nessuna prestazione registrata')).toBeInTheDocument();
    expect(within(dipCard).queryByText(/71\.3 kg/)).not.toBeInTheDocument();

    fireEvent.click(within(pullupCard).getByRole('button', { name: /Dettagli & storico/i }));
    expect(within(pullupCard).getByText('Nessuna prestazione registrata.')).toBeInTheDocument();
  });

  it('A.3 & A.4: resetAllPRs() e deleteSessionLog() riportano il corpo libero a stato vuoto (--)', () => {
    let workoutRef!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      workoutRef = useWorkout();
      return <WeightTrackingView />;
    };
    renderWithProviders(<Probe />);

    // Registra una seduta con Trazioni a 0 kg
    act(() => {
      workoutRef.startEmptyWorkout('Pullup Day');
    });
    act(() => {
      workoutRef.updateActiveSession(prev => ({
        ...prev,
        exerciseLogs: [
          {
            variantId: 'trazioni_sbarra',
            variantName: 'Trazioni alla sbarra',
            isFondamentale: true,
            sets: [{ setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 8, actualReps: 8, completed: true }]
          }
        ]
      }));
    });
    act(() => {
      workoutRef.finishWorkout();
    });

    const pullupCard = getCard('Trazioni alla sbarra');
    expect(within(pullupCard).getByText('0 kg zavorra')).toBeInTheDocument();
    expect(within(pullupCard).queryByText('Nessuna prestazione registrata')).not.toBeInTheDocument();

    // A.4: Cancella l'unica seduta -> torna a stato vuoto senza falsi valori
    const onlySessionId = workoutRef.sessionLogs[0].id;
    act(() => {
      workoutRef.deleteSessionLog(onlySessionId);
    });
    expect(within(pullupCard).getByText('Nessuna prestazione registrata')).toBeInTheDocument();
    expect(within(pullupCard).getAllByText('--')).toHaveLength(3);
    expect(within(pullupCard).queryByText(/71\.3 kg/)).not.toBeInTheDocument();

    // A.3: Registra manuale + poi esegui Azzera PR via UI modal -> torna a --
    act(() => {
      workoutRef.recordExerciseSetWeight('trazioni_sbarra', 10, 6);
    });
    expect(within(pullupCard).getByText('+10 kg zav.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Azzera PR/i }));
    fireEvent.click(screen.getByRole('button', { name: /Sì, Azzera PR/i }));

    expect(within(pullupCard).getByText('Nessuna prestazione registrata')).toBeInTheDocument();
    expect(within(pullupCard).getAllByText('--')).toHaveLength(3);
    expect(within(pullupCard).queryByText(/71\.3 kg/)).not.toBeInTheDocument();
  });

  it('B.5, B.6, B.7, B.8: prestazioni valide a 0 kg (BW manuale/seduta, non-BW 0 kg, modale precompilata a 0)', () => {
    let workoutRef!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      workoutRef = useWorkout();
      return <WeightTrackingView />;
    };
    renderWithProviders(<Probe />);

    // B.5: Registra Trazioni manualmente a 0 kg dalla UI modale
    const pullupCard = getCard('Trazioni alla sbarra');
    fireEvent.click(within(pullupCard).getByRole('button', { name: /Modifica/i }));
    const zavorraInput = screen.getByLabelText(/Zavorra aggiuntiva/i) as HTMLInputElement;
    expect(zavorraInput.value).toBe('0');
    const repsInput = screen.getByLabelText(/Ripetizioni eseguite/i) as HTMLInputElement;
    fireEvent.change(repsInput, { target: { value: '8' } });
    fireEvent.blur(repsInput);
    fireEvent.click(screen.getByRole('button', { name: /Salva nel Tracker/i }));

    expect(within(pullupCard).getByText('0 kg zavorra')).toBeInTheDocument();
    expect(within(pullupCard).getByText('0 kg (71.3 kg)')).toBeInTheDocument();
    expect(within(pullupCard).getByText(/Ultima: 0 kg zavorra × 8 rip/)).toBeInTheDocument();
    expect(within(pullupCard).queryByText('Nessuna prestazione registrata')).not.toBeInTheDocument();

    // B.8: Riaprendo Modifica su Trazioni a 0 kg, il campo resta 0 (mai 20)
    fireEvent.click(within(pullupCard).getByRole('button', { name: /Modifica/i }));
    expect((screen.getByLabelText(/Zavorra aggiuntiva/i) as HTMLInputElement).value).toBe('0');
    fireEvent.click(screen.getByRole('button', { name: /Annulla/i }));

    // B.6: Seduta con Dip tra panche a 0 kg
    act(() => {
      workoutRef.startEmptyWorkout('Dip BW Session');
    });
    act(() => {
      workoutRef.updateActiveSession(prev => ({
        ...prev,
        exerciseLogs: [
          {
            variantId: 'dip_panche',
            variantName: 'Dip tra panche (o push-up stretti)',
            isFondamentale: false,
            sets: [{ setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 12, actualReps: 12, completed: true }]
          }
        ]
      }));
    });
    act(() => {
      workoutRef.finishWorkout();
    });

    const dipCard = getCard('Dip tra panche (o push-up stretti)');
    expect(within(dipCard).getByText('0 kg zavorra')).toBeInTheDocument();
    expect(within(dipCard).getByText(/Ultima: 0 kg zavorra × 12 rip/)).toBeInTheDocument();

    // B.7 & B.8: Esercizio non-BW (Back squat) registrato a 0 kg -> mostra 0 kg (non --), 1RM non calcolabile, modale precompilata a 0
    act(() => {
      workoutRef.recordExerciseSetWeight('back_squat', 0, 10);
    });
    const squatCard = getCard('Back squat');
    expect(within(squatCard).getAllByText('0 kg')).toHaveLength(2);
    expect(within(squatCard).getByText('Prestazioni registrate · 1RM non calcolabile')).toBeInTheDocument();
    expect(within(squatCard).getByText(/Ultima: 0 kg × 10 rip/)).toBeInTheDocument();

    fireEvent.click(within(squatCard).getByRole('button', { name: /Modifica/i }));
    expect((screen.getByLabelText(/Carico sollevato/i) as HTMLInputElement).value).toBe('0');
  });

  it('C.9, C.10, C.11: miglior 1RM storico distinto da ultima seduta e stato recorded_no_1rm esplicito', () => {
    const sBest1RM = makeSession({
      id: 's_best',
      date: '2026-11-01T10:00:00.000Z',
      startTime: Date.parse('2026-11-01T10:00:00.000Z'),
      endTime: Date.parse('2026-11-01T10:45:00.000Z'),
      exerciseLogs: [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 10, actualReps: 10, completed: true }]
        }
      ]
    });
    const sLatestLight = makeSession({
      id: 's_latest',
      date: '2026-11-12T10:00:00.000Z',
      startTime: Date.parse('2026-11-12T10:00:00.000Z'),
      endTime: Date.parse('2026-11-12T10:45:00.000Z'),
      exerciseLogs: [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 90, actualWeight: 90, targetReps: 5, actualReps: 5, completed: true }]
        }
      ]
    });
    const initialWeights = rebuildVariantWeightsFromHistory({
      sessionLogs: [sLatestLight, sBest1RM],
      existingVariantWeights: {},
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null
    });
    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([sLatestLight, sBest1RM]));
    window.localStorage.setItem(STORAGE_KEYS.VARIANT_WEIGHTS, JSON.stringify(initialWeights));

    let workoutRef!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      workoutRef = useWorkout();
      return <WeightTrackingView />;
    };
    renderWithProviders(<Probe />);

    // C.9: 100 kg x 10 = 133.3 kg distinto dall'ultimo 90 kg x 5
    const squatCard = getCard('Back squat');
    expect(within(squatCard).getByText('100 kg')).toBeInTheDocument();
    expect(within(squatCard).getByText('90 kg')).toBeInTheDocument();
    expect(within(squatCard).getByText('133.3 kg')).toBeInTheDocument();
    expect(within(squatCard).getByText(/Ultima: 90 kg × 5 rip/)).toBeInTheDocument();
    expect(within(squatCard).queryByText(/non calcolabile/i)).not.toBeInTheDocument();

    // C.10/C.11: Wall ball (med_ball_reps -> metrica primaria in rip, attrezzo 9 kg separato, 1RM non calcolabile)
    act(() => {
      workoutRef.recordExerciseSetWeight('wall_ball', 9, 15);
    });
    const wallBallCard = getCard('Wall ball shot (Palla medica 9/6kg)');
    expect(within(wallBallCard).getByText('Prestazioni registrate · 1RM non calcolabile')).toBeInTheDocument();
    expect(within(wallBallCard).getAllByText('15 rip')).toHaveLength(2);
    expect(within(wallBallCard).getByText('Attrezzo')).toBeInTheDocument();
    expect(within(wallBallCard).getAllByText('9 kg')).toHaveLength(1);
    expect(within(wallBallCard).getAllByText('Attrezzo 9 kg')).toHaveLength(2);
    expect(within(wallBallCard).getByText(/Ultima: 15 rip · attrezzo 9 kg/)).toBeInTheDocument();
  });

  it('D.12, D.13, D.14, D.15, D.16: date legacy, pre-reset conservato, legacy untimed post-reset, aggregato senza history e post-reset misto', () => {
    const resetTs = Date.parse('2026-11-10T00:00:00.000Z');
    const preResetTs = Date.parse('2026-11-02T10:00:00.000Z');
    const postResetTs = Date.parse('2026-11-15T10:00:00.000Z');

    // D.12 + D.13 + D.14: back_squat ha solo voci pre-reset + legacy-unknown -> preserved_only
    // D.16: panca_piana ha una voce pre-reset + una post-reset -> active KPIs + badge escluse
    // D.15: military_press ha solo aggregato legacy senza history (senza reset, testato prima e dopo via buildVariantPresentation)
    const preseededWeights: Record<string, ExerciseVariantStats> = {
      back_squat: {
        variantId: 'back_squat',
        variantName: 'Back squat',
        maxWeightKg: 0,
        lastUsedWeightKg: 0,
        lastUsedReps: 0,
        lastTrainedDate: '',
        progressionStreak: 0,
        history: [
          {
            date: '2026-11-02T10:00:00.000Z',
            sets: [{ weight: 140, reps: 5, completed: true }],
            maxWeight: 140,
            volumeKg: 700,
            source: 'session',
            sessionId: 's_pre',
            timestampMs: preResetTs
          },
          {
            date: 'legacy-unknown',
            sets: [{ weight: 150, reps: 5, completed: true }],
            maxWeight: 150,
            volumeKg: 750
          }
        ]
      },
      panca_piana: {
        variantId: 'panca_piana',
        variantName: 'Panca piana bilanciere',
        maxWeightKg: 80,
        lastUsedWeightKg: 80,
        lastUsedReps: 5,
        lastTrainedDate: '2026-11-15T10:00:00.000Z',
        progressionStreak: 1,
        history: [
          {
            date: '2026-11-15T10:00:00.000Z',
            sets: [{ weight: 80, reps: 5, completed: true }],
            maxWeight: 80,
            volumeKg: 400,
            source: 'session',
            sessionId: 's_post_bench',
            timestampMs: postResetTs
          },
          {
            date: '2026-11-02T10:00:00.000Z',
            sets: [{ weight: 110, reps: 5, completed: true }],
            maxWeight: 110,
            volumeKg: 550,
            source: 'session',
            sessionId: 's_pre_bench',
            timestampMs: preResetTs
          }
        ]
      }
    };

    window.localStorage.setItem(STORAGE_KEYS.PRS_RESET_AT, JSON.stringify(resetTs));
    window.localStorage.setItem(STORAGE_KEYS.VARIANT_WEIGHTS, JSON.stringify(preseededWeights));

    renderWithProviders(<WeightTrackingView />);

    // D.12, D.13, D.14 su Back squat
    const squatCard = getCard('Back squat');
    expect(within(squatCard).getByText('Storico conservato · non conteggiato nei PR correnti')).toBeInTheDocument();
    expect(within(squatCard).getAllByText('--')).toHaveLength(3);
    expect(within(squatCard).queryByText('Invalid Date')).not.toBeInTheDocument();

    fireEvent.click(within(squatCard).getByRole('button', { name: /Dettagli & storico/i }));
    expect(within(squatCard).getByText('Data non disponibile')).toBeInTheDocument();
    expect(within(squatCard).getByText(/Storico precedente al reset/)).toBeInTheDocument();
    expect(within(squatCard).getByText(/Record legacy senza data verificabile/)).toBeInTheDocument();
    expect(within(squatCard).queryByText('Nessuna seduta ancora registrata.')).not.toBeInTheDocument();
    expect(within(squatCard).queryByText('Invalid Date')).not.toBeInTheDocument();

    // D.16 su Panca piana: KPIs solo post-reset (80 kg, non 110 kg), dettaglio mostra 1 esclusa dai PR
    // Il record pre-reset s_pre_bench resta S2 (senza SESSION_LOGS né snapshot) e non viene reinterpretato come "110 kg"
    const benchCard = getCard('Panca piana bilanciere');
    expect(within(benchCard).getAllByText('80 kg')).toHaveLength(2);
    expect(within(benchCard).queryByText('110 kg')).not.toBeInTheDocument();
    expect(within(benchCard).getByText(/2 · 1 escluse dai PR/)).toBeInTheDocument();
    fireEvent.click(within(benchCard).getByRole('button', { name: /Dettagli & storico/i }));
    expect(within(benchCard).queryByText('110 kg')).not.toBeInTheDocument();
    expect(within(benchCard).getByText('110 × 5')).toBeInTheDocument();
    expect(within(benchCard).getAllByText('Valore storico — unità non verificabile')).toHaveLength(2);
    expect(within(benchCard).getByText('Vol ~550')).toBeInTheDocument();
    expect(within(benchCard).getAllByText('Volume storico non verificato — unità sconosciuta')).toHaveLength(2);
    expect(within(benchCard).getByText(/Storico precedente al reset/)).toBeInTheDocument();

    // D.15: aggregato legacy senza array history (con prsResetAt null)
    const legacyAggOnly: ExerciseVariantStats = {
      variantId: 'military_press',
      variantName: 'Military press',
      maxWeightKg: 65,
      lastUsedWeightKg: 60,
      lastUsedReps: 5,
      lastTrainedDate: '2026-10-01',
      progressionStreak: 0,
      history: []
    };
    const militaryVariant = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'military_press')!;
    const legacyModel = buildVariantPresentation({
      variant: militaryVariant,
      stats: legacyAggOnly,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null,
      estimated1RM: 70
    });
    expect(legacyModel.isLegacyAggregateOnly).toBe(true);
    expect(legacyModel.state).toBe('recorded_with_1rm');
    expect(legacyModel.kpi1Value).toBe('65 kg');

    // Renderizzato in DOM senza prsResetAt
    cleanup();
    window.localStorage.clear();
    window.localStorage.setItem(
      STORAGE_KEYS.VARIANT_WEIGHTS,
      JSON.stringify({ military_press: legacyAggOnly })
    );
    renderWithProviders(<WeightTrackingView />);
    const milCard = getCard('Military press');
    expect(within(milCard).getByText('65 kg')).toBeInTheDocument();
    fireEvent.click(within(milCard).getByRole('button', { name: /Dettagli & storico/i }));
    expect(within(milCard).getByText(/Storico aggregato legacy/)).toBeInTheDocument();
    expect(within(milCard).queryByText('Nessuna seduta ancora registrata.')).not.toBeInTheDocument();
  });

  it('E.17, E.18, E.19, E.20: coerenza unità kg/lato, secondi (isometrici), calorie, metri e cardio corpo libero', () => {
    let workoutRef!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      workoutRef = useWorkout();
      return <WeightTrackingView />;
    };
    renderWithProviders(<Probe />);

    // E.17: panca_manubri (kg_lato, step 2)
    act(() => {
      workoutRef.recordExerciseSetWeight('panca_manubri', 24, 8);
    });
    const dbBenchCard = getCard('Panca piana con manubri');
    expect(within(dbBenchCard).getAllByText('24 kg/lato')).toHaveLength(2);
    expect(within(dbBenchCard).getByText('30.4 kg/lato')).toBeInTheDocument();
    expect(within(dbBenchCard).getByText(/Ultima: 24 kg\/lato × 8 rip/)).toBeInTheDocument();

    fireEvent.click(within(dbBenchCard).getByRole('button', { name: /Modifica/i }));
    expect(screen.getByText('Carico per lato (kg/lato)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Aumenta valore/i }));
    expect((screen.getByLabelText('Carico per lato (kg/lato)') as HTMLInputElement).value).toBe('26');
    fireEvent.click(screen.getByRole('button', { name: /Annulla/i }));

    // E.18: plank_isometrico (secondi)
    act(() => {
      workoutRef.recordExerciseSetWeight('plank_isometrico', 10, 60);
    });
    const plankCard = getCard('Plank (a terra o zavorrato)');
    expect(within(plankCard).getByText('Durata')).toBeInTheDocument();
    expect(within(plankCard).getAllByText('60 s')).toHaveLength(2);
    expect(within(plankCard).getByText('Prestazioni registrate · 1RM non calcolabile')).toBeInTheDocument();
    fireEvent.click(within(plankCard).getByRole('button', { name: /Modifica/i }));
    expect(screen.getByText('Durata (secondi)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Annulla/i }));

    // E.19: air_bike (calorie) e vogatore_metcon (metri)
    act(() => {
      workoutRef.recordExerciseSetWeight('air_bike', 25, 1);
      workoutRef.recordExerciseSetWeight('vogatore_metcon', 500, 1);
    });
    const airBikeCard = getCard('Air bike (Echo / Assault Bike)');
    expect(within(airBikeCard).getAllByText('25 cal')).toHaveLength(2);
    expect(within(airBikeCard).getByText('Calorie (cal)')).toBeInTheDocument();
    fireEvent.click(within(airBikeCard).getByRole('button', { name: /Modifica/i }));
    expect(screen.getByText('Calorie registrate (cal)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Annulla/i }));

    const rowCard = getCard('Vogatore Concept2 (RowErg)');
    expect(within(rowCard).getAllByText('500 m')).toHaveLength(2);
    expect(within(rowCard).getByText('Distanza (m)')).toBeInTheDocument();
    fireEvent.click(within(rowCard).getByRole('button', { name: /Modifica/i }));
    expect(screen.getByText('Distanza registrata (m)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Annulla/i }));

    // E.20: shuttle_run_metcon e jump_rope_du NON sono trattati come forza a corpo libero
    act(() => {
      workoutRef.recordExerciseSetWeight('shuttle_run_metcon', 18, 1);
    });
    const shuttleCard = getCard('Corsa a navetta (Shuttle run 10m sprint)');
    expect(within(shuttleCard).getByText('PR')).toBeInTheDocument();
    expect(within(shuttleCard).getByText('Ultimo')).toBeInTheDocument();
    expect(within(shuttleCard).getByText('Metrica')).toBeInTheDocument();
    expect(within(shuttleCard).getAllByText('18 cal')).toHaveLength(2);
    expect(within(shuttleCard).queryByText('Max Tot.')).not.toBeInTheDocument();
    expect(within(shuttleCard).queryByText(/71\.3 kg/)).not.toBeInTheDocument();

    const jumpCard = getCard('Salto con la corda veloce / Double unders');
    expect(within(jumpCard).getByText('PR')).toBeInTheDocument();
    expect(within(jumpCard).queryByText('Max Tot.')).not.toBeInTheDocument();
    fireEvent.click(within(jumpCard).getByRole('button', { name: /Modifica/i }));
    expect(screen.getByText('Calorie registrate (cal)')).toBeInTheDocument();
  });

  it('F.21: profilo peso non valido o <= 30 kg usa peso di riferimento 75 kg in modo prudente', () => {
    let workoutRef!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      workoutRef = useWorkout();
      return <WeightTrackingView />;
    };
    renderWithProviders(<Probe />);

    act(() => {
      workoutRef.updateUserProfile({ weightKg: 20 });
      workoutRef.recordExerciseSetWeight('trazioni_sbarra', 0, 6);
    });

    const pullupCard = getCard('Trazioni alla sbarra');
    expect(within(pullupCard).getByText(/su peso di riferimento 75 kg/)).toBeInTheDocument();
    expect(within(pullupCard).queryByText(/su profilo 20 kg/)).not.toBeInTheDocument();
    expect(within(pullupCard).queryByText(/su profilo 0 kg/)).not.toBeInTheDocument();

    fireEvent.click(within(pullupCard).getByRole('button', { name: /Modifica/i }));
    expect(screen.getByText(/Stima su peso di riferimento 75 kg/)).toBeInTheDocument();
  });

  it('G.22, G.23, G.24: empty state ricerca/filtri e filtro "Corpo libero" esclude le varianti cardio', () => {
    renderWithProviders(<WeightTrackingView />);

    // G.24 (aggiornato C5.2-01): Filtro "Corpo libero" include solo forza dinamica BW
    // ed esclude isometrici (plank), cardio BW, core/conditioning non ponderabili e carry
    fireEvent.click(screen.getByRole('button', { name: 'Corpo libero' }));
    expect(screen.getByRole('article', { name: 'Trazioni alla sbarra' })).toBeInTheDocument();
    expect(screen.getByRole('article', { name: 'Push-up (piegamenti a terra)' })).toBeInTheDocument();
    expect(screen.queryByRole('article', { name: 'Plank (a terra o zavorrato)' })).not.toBeInTheDocument();
    expect(screen.queryByRole('article', { name: 'Corsa a navetta (Shuttle run 10m sprint)' })).not.toBeInTheDocument();
    expect(screen.queryByRole('article', { name: 'Salto con la corda veloce / Double unders' })).not.toBeInTheDocument();
    expect(screen.queryByRole('article', { name: 'Burpees over the bar / manubrio' })).not.toBeInTheDocument();

    // G.23: Ricerca + filtro senza risultati -> mostra messaggio + pulsanti reset ricerca e reset filtri
    const searchInput = screen.getByPlaceholderText(/Cerca esercizio/i);
    fireEvent.change(searchInput, { target: { value: 'esercizio_inesistente_xyz' } });
    expect(
      screen.getByText(/Nessun esercizio trovato per "esercizio_inesistente_xyz" nel filtro selezionato\./)
    ).toBeInTheDocument();

    // Reset filtri ma ricerca ancora attiva -> G.22 empty state sola ricerca
    fireEvent.click(screen.getByRole('button', { name: 'Mostra tutti i filtri' }));
    expect(
      screen.getByText(/Nessun esercizio corrispondente alla ricerca "esercizio_inesistente_xyz"\./)
    ).toBeInTheDocument();

    // Reset ricerca -> tornano gli esercizi
    const clearButtons = screen.getAllByRole('button', { name: 'Cancella ricerca' });
    fireEvent.click(clearButtons[clearButtons.length - 1]);
    expect(screen.getByRole('article', { name: 'Back squat' })).toBeInTheDocument();

    // Verifica formatExpandedHistoryPrimaryValue / resolveExpandedHistoryPrimaryMetric su cardio & isometrici:
    // 1) S1 valido (con manualSnapshot costruito tramite helper canonico)
    // 2) S2 (senza manualSnapshot -> nessuna attribuzione di unità dal catalogo corrente)
    const plank = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'plank_isometrico')!;
    const airBike = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'air_bike')!;

    const plankS1Snapshot = buildManualSemanticSnapshot({
      variantId: plank.id,
      variantName: plank.name,
      resolvedVariant: plank,
      weightKg: 0,
      reps: 60,
      userProfile: DEFAULT_PROFILE
    });
    const plankS1Entry: VariantWeightHistoryEntry = {
      date: '2026-11-15',
      sets: [{ weight: 0, reps: 60, completed: true }],
      maxWeight: 0,
      volumeKg: 0,
      volumeSemantics: 'non_ponderable',
      source: 'manual',
      manualSnapshot: plankS1Snapshot
    };
    const plankS1Presentation = resolveHistoryEntryVolumePresentation({
      entry: plankS1Entry,
      variantId: plank.id
    });
    expect(
      formatExpandedHistoryPrimaryValue(plankS1Entry, plankS1Presentation.primaryMetricContext)
    ).toBe('0 kg zavorra · 60 s');

    const plankS2Entry: VariantWeightHistoryEntry = {
      date: '2026-11-15',
      sets: [{ weight: 0, reps: 60, completed: true }],
      maxWeight: 0,
      volumeKg: 0,
      source: 'manual'
    };
    const plankS2Presentation = resolveHistoryEntryVolumePresentation({
      entry: plankS2Entry,
      variantId: plank.id
    });
    const plankS2Metric = resolveExpandedHistoryPrimaryMetric(
      plankS2Entry,
      plankS2Presentation.primaryMetricContext
    );
    expect(plankS2Metric.text).toBe('0 × 60');
    expect(plankS2Metric.text).not.toContain('kg');
    expect(plankS2Metric.text).not.toContain('s');
    expect(plankS2Metric.statusLabel).toBe('Valore storico — unità non verificabile');

    const airBikeS1Snapshot = buildManualSemanticSnapshot({
      variantId: airBike.id,
      variantName: airBike.name,
      resolvedVariant: airBike,
      weightKg: 30,
      reps: 1,
      userProfile: DEFAULT_PROFILE
    });
    const airBikeS1Entry: VariantWeightHistoryEntry = {
      date: '2026-11-15',
      sets: [{ weight: 30, reps: 1, completed: true }],
      maxWeight: 30,
      volumeKg: 0,
      volumeSemantics: 'non_ponderable',
      source: 'manual',
      manualSnapshot: airBikeS1Snapshot
    };
    const airBikeS1Presentation = resolveHistoryEntryVolumePresentation({
      entry: airBikeS1Entry,
      variantId: airBike.id
    });
    expect(
      formatExpandedHistoryPrimaryValue(airBikeS1Entry, airBikeS1Presentation.primaryMetricContext)
    ).toBe('30 cal');

    const airBikeS2Entry: VariantWeightHistoryEntry = {
      date: '2026-11-15',
      sets: [{ weight: 30, reps: 1, completed: true }],
      maxWeight: 30,
      volumeKg: 0,
      source: 'manual'
    };
    const airBikeS2Presentation = resolveHistoryEntryVolumePresentation({
      entry: airBikeS2Entry,
      variantId: airBike.id
    });
    const airBikeS2Metric = resolveExpandedHistoryPrimaryMetric(
      airBikeS2Entry,
      airBikeS2Presentation.primaryMetricContext
    );
    expect(airBikeS2Metric.text).toBe('30 × 1');
    expect(airBikeS2Metric.text).not.toContain('cal');
    expect(airBikeS2Metric.statusLabel).toBe('Valore storico — unità non verificabile');
  });

  it('H.25: ordinamento cronologico indipendente dall’array, coerenza timestampMs/data, isometrici non-BW, decimali e metri non-cardio', () => {
    // Coerenza timestampMs -> data italiana prioritaria rispetto a rawDate discordante
    const tsNov18 = Date.parse('2026-11-18T12:00:00.000Z');
    const tsNov05 = Date.parse('2026-11-05T12:00:00.000Z');
    expect(formatHistoryDateLabel('2026-11-01T12:00:00.000Z', tsNov18)).toBe(
      new Date(tsNov18).toLocaleDateString('it-IT')
    );

    // Cronologia passata in ordine invertito (untimed + vecchio + nuovo) -> classifiedHistory ordinata per timestamp desc
    const backSquat = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'back_squat')!;
    const unsortedStats: ExerciseVariantStats = {
      variantId: 'back_squat',
      variantName: 'Back squat',
      maxWeightKg: 110,
      lastUsedWeightKg: 110,
      lastUsedReps: 5,
      lastTrainedDate: 'legacy-unknown',
      progressionStreak: 0,
      history: [
        {
          date: 'legacy-unknown',
          sets: [{ weight: 90, reps: 5, completed: true }],
          maxWeight: 90,
          volumeKg: 450
        },
        {
          date: '2026-11-05T12:00:00.000Z',
          sets: [{ weight: 100, reps: 5, completed: true }],
          maxWeight: 100,
          volumeKg: 500,
          source: 'session',
          timestampMs: tsNov05
        },
        {
          date: '2026-11-18T12:00:00.000Z',
          sets: [{ weight: 110, reps: 5, completed: true }],
          maxWeight: 110,
          volumeKg: 550,
          source: 'session',
          timestampMs: tsNov18
        }
      ]
    };

    const sortedModel = buildVariantPresentation({
      variant: backSquat,
      stats: unsortedStats,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null,
      estimated1RM: 128.3
    });
    expect(sortedModel.classifiedHistory.map(c => c.entry.maxWeight)).toEqual([110, 100, 90]);
    expect(sortedModel.classifiedHistory[2].dateLabel).toBe('Data non disponibile');
    expect(sortedModel.lastTrainedDateLabel).toBe(new Date(tsNov18).toLocaleDateString('it-IT'));

    // Isometrico NON a corpo libero (defaultUnit: 'secondi') usa kg per carico e s per durata
    const customIsoVariant = {
      ...backSquat,
      id: 'custom_iso_hold',
      name: 'Iso Squat Hold Bilanciere',
      defaultUnit: 'secondi' as const
    };
    const isoModel = buildVariantPresentation({
      variant: customIsoVariant,
      stats: {
        variantId: 'custom_iso_hold',
        variantName: 'Iso Squat Hold Bilanciere',
        maxWeightKg: 40,
        lastUsedWeightKg: 40,
        lastUsedReps: 30,
        lastTrainedDate: '2026-11-18T12:00:00.000Z',
        progressionStreak: 0,
        history: [
          {
            date: '2026-11-18T12:00:00.000Z',
            sets: [{ weight: 40, reps: 30, completed: true }],
            maxWeight: 40,
            volumeKg: 40,
            source: 'manual',
            timestampMs: tsNov18
          }
        ]
      },
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null,
      estimated1RM: 0
    });
    expect(isoModel.state).toBe('recorded_no_1rm');
    expect(isoModel.kpi1Value).toBe('40 kg');
    expect(isoModel.kpi2Value).toBe('40 kg');
    expect(isoModel.kpi3Value).toBe('30 s');
    expect(isoModel.lastPerformanceLine).toContain('40 kg × 30 s');
    expect(isoModel.manualModalConfig.weightLabel).toBe('Carico sollevato (kg)');
    expect(isoModel.manualModalConfig.repsLabel).toBe('Durata (secondi)');

    // Registrazione manuale con decimali (11.25 kg su curl_inverso) e metri > 500 su dball_carry
    renderWithProviders(<WeightTrackingView />);
    const curlCard = getCard('Curl inverso con bilanciere sagomato EZ');
    fireEvent.click(within(curlCard).getByRole('button', { name: /Modifica/i }));
    const curlInput = screen.getByLabelText('Carico sollevato (kg)') as HTMLInputElement;
    fireEvent.change(curlInput, { target: { value: '11.25' } });
    fireEvent.blur(curlInput);
    fireEvent.click(screen.getByRole('button', { name: /Salva nel Tracker/i }));
    expect(within(curlCard).getAllByText('11.25 kg')).toHaveLength(2);

    const carryCard = getCard('D-Ball / Sandbag carry al petto (Bear hug carry)');
    fireEvent.click(within(carryCard).getByRole('button', { name: /Modifica/i }));
    const carryInput = screen.getByLabelText('Distanza registrata (m)') as HTMLInputElement;
    fireEvent.change(carryInput, { target: { value: '800' } });
    fireEvent.blur(carryInput);
    fireEvent.click(screen.getByRole('button', { name: /Salva nel Tracker/i }));
    expect(within(carryCard).getAllByText('800 m')).toHaveLength(2);
  });
});
