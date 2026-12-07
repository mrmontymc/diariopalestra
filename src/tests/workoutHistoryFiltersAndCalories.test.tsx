// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '../context/ThemeContext';
import { WorkoutProvider } from '../context/WorkoutContext';
import { HeartRateProvider } from '../context/HeartRateContext';
import { WorkoutHistoryView } from '../components/WorkoutHistoryView';
import { STORAGE_KEYS } from '../utils/storagePersistence';
import { calculateSessionCalories, DEFAULT_USER_PROFILE } from '../utils/calorieCalculator';
import { buildExerciseSemanticSnapshot } from '../utils/semanticSnapshot';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import type { ExerciseLogItem, WorkoutSessionLog } from '../types/workout';

function withS1Snapshot(item: ExerciseLogItem): ExerciseLogItem {
  return {
    ...item,
    semanticSnapshot: buildExerciseSemanticSnapshot({
      item,
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: DEFAULT_USER_PROFILE
    })
  };
}

const BASE_TIME = new Date('2026-11-28T12:00:00.000Z').getTime();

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

describe('WorkoutHistoryView C.2.1 — Filtri, Statistiche e Coerenza Calorie', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(BASE_TIME);
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('Caso A: allinea Diario e Statistiche sul filtro categoria (Cardio) escludendo pesi e metriche non pertinenti', () => {
    const sessions: WorkoutSessionLog[] = [
      {
        id: 'sess-weights',
        routineId: 'routine_lun',
        routineTitle: 'Lunedì Forza',
        date: '2026-11-27T10:00:00.000Z',
        startTime: BASE_TIME - 86_400_000,
        durationSec: 1800,
        completed: true,
        totalActualRestSec: 240,
        averageRestSec: 120,
        restPeriods: [
          { timestamp: BASE_TIME - 86_300_000, targetSec: 120, durationSec: 120, label: 'Recupero' },
          { timestamp: BASE_TIME - 86_200_000, targetSec: 120, durationSec: 120, label: 'Recupero' }
        ],
        estimatedCaloriesKcal: 180,
        exerciseLogs: [
          withS1Snapshot({
            variantId: 'back_squat',
            variantName: 'Back Squat',
            isFondamentale: true,
            sets: [
              { setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true },
              { setNumber: 2, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true }
            ]
          })
        ]
      },
      {
        id: 'sess-cardio',
        routineId: 'cardio_standalone',
        routineTitle: 'Cardio Vogatore',
        date: '2026-11-26T10:00:00.000Z',
        startTime: BASE_TIME - 2 * 86_400_000,
        durationSec: 1500,
        completed: true,
        totalActualRestSec: 0,
        averageRestSec: 0,
        restPeriods: [],
        estimatedCaloriesKcal: 260,
        exerciseLogs: [],
        cardioLog: {
          equipment: 'vogatore',
          durationMin: 25,
          distanceMeters: 5000,
          caloriesKcal: 260,
          sensations: 'Ritmo costante',
          executionStatus: 'completed'
        }
      },
      {
        id: 'sess-metcon',
        routineId: 'metcon_standalone',
        routineTitle: 'Metcon Solo',
        date: '2026-11-25T10:00:00.000Z',
        startTime: BASE_TIME - 3 * 86_400_000,
        durationSec: 600,
        completed: true,
        totalActualRestSec: 0,
        averageRestSec: 0,
        restPeriods: [],
        estimatedCaloriesKcal: 140,
        exerciseLogs: [],
        metconLog: {
          title: 'AMRAP 10',
          type: 'amrap',
          movements: [{ name: 'Kettlebell Swing', repsOrDist: '15' }],
          roundsCompleted: 5,
          partialReps: 0,
          elapsedTimeSec: 600,
          sensations: 'Intenso',
          executionStatus: 'completed'
        }
      }
    ];

    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify(sessions));
    renderHistoryView();

    expect(screen.getByRole('button', { name: 'Diario (3)' })).toBeInTheDocument();

    selectCategoryFilter('Cardio');
    expect(screen.getByRole('button', { name: 'Diario (1)' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Statistiche' }));

    const seduteCard = screen.getByText('Sedute analizzate').closest('div')!.parentElement!;
    expect(within(seduteCard).getByText('1')).toBeInTheDocument();

    const volumeCard = screen.getByText('Volume sollevato').closest('div')!.parentElement!;
    expect(within(volumeCard).getByText('0 kg')).toBeInTheDocument();
    expect(within(volumeCard).getByText('0 kg · 0 serie')).toBeInTheDocument();

    const tempoCard = screen.getByText('Tempo totale').closest('div')!.parentElement!;
    expect(within(tempoCard).getByText('25m')).toBeInTheDocument();

    expect(screen.getByText('260 kcal')).toBeInTheDocument();
    expect(screen.queryByText('580 kcal')).not.toBeInTheDocument();
    expect(screen.getByText('1 seduta')).toBeInTheDocument();
    expect(screen.queryByText('Metcon & Circuiti')).not.toBeInTheDocument();
  });

  it('Caso B: sessione mista (pesi + cardio) mantiene pertinenza di categoria senza attribuire il cardio ai pesi', () => {
    const sessions: WorkoutSessionLog[] = [
      {
        id: 'sess-mixed',
        routineId: 'routine_ven',
        routineTitle: 'Venerdì Mista',
        date: '2026-11-27T10:00:00.000Z',
        startTime: BASE_TIME - 86_400_000,
        durationSec: 2700,
        completed: true,
        totalActualRestSec: 180,
        averageRestSec: 90,
        restPeriods: [
          { timestamp: BASE_TIME - 86_300_000, targetSec: 90, durationSec: 90, label: 'Recupero' },
          { timestamp: BASE_TIME - 86_200_000, targetSec: 90, durationSec: 90, label: 'Recupero' }
        ],
        estimatedCaloriesKcal: 310,
        exerciseLogs: [
          withS1Snapshot({
            variantId: 'back_squat',
            variantName: 'Back Squat',
            isFondamentale: true,
            sets: [
              { setNumber: 1, targetWeight: 80, actualWeight: 80, targetReps: 5, actualReps: 5, completed: true },
              { setNumber: 2, targetWeight: 80, actualWeight: 80, targetReps: 5, actualReps: 5, completed: true }
            ]
          })
        ],
        cardioLog: {
          equipment: 'air_bike',
          durationMin: 15,
          caloriesKcal: 150,
          sensations: 'Buona gamba',
          executionStatus: 'completed'
        }
      },
      {
        id: 'sess-cardio-only',
        routineId: 'cardio_standalone',
        routineTitle: 'Solo Bike',
        date: '2026-11-26T10:00:00.000Z',
        startTime: BASE_TIME - 2 * 86_400_000,
        durationSec: 1200,
        completed: true,
        totalActualRestSec: 0,
        averageRestSec: 0,
        restPeriods: [],
        estimatedCaloriesKcal: 200,
        exerciseLogs: [],
        cardioLog: {
          equipment: 'air_bike',
          durationMin: 20,
          caloriesKcal: 200,
          sensations: 'Costante',
          executionStatus: 'completed'
        }
      }
    ];

    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify(sessions));
    renderHistoryView();

    // 1. Filtro Fondamentali: include la mista, mostra volume pesi, NON attribuisce il blocco Cardio
    selectCategoryFilter('Fondamentali');
    expect(screen.getByRole('button', { name: 'Diario (1)' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Statistiche' }));
    const seduteFond = screen.getByText('Sedute analizzate').closest('div')!.parentElement!;
    expect(within(seduteFond).getByText('1')).toBeInTheDocument();
    expect(screen.getByText('800 kg · 2 serie')).toBeInTheDocument();
    expect(screen.getByText(/intere sedute/i)).toBeInTheDocument();
    expect(screen.getByText(/Totale sedute filtrate/i)).toBeInTheDocument();
    expect(screen.getByText('310 kcal')).toBeInTheDocument();
    expect(screen.queryByText('15 min')).not.toBeInTheDocument();

    // 2. Filtro Cardio: include entrambe le sedute (mista + solo cardio), somma cardio 35 min / 350 kcal
    selectCategoryFilter('Cardio');
    expect(screen.getByRole('button', { name: 'Diario (2)' })).toBeInTheDocument();
    const seduteCardio = screen.getByText('Sedute analizzate').closest('div')!.parentElement!;
    expect(within(seduteCardio).getByText('2')).toBeInTheDocument();
    expect(screen.getByText('2 sedute')).toBeInTheDocument();
    expect(screen.getByText('35 min')).toBeInTheDocument();
    expect(screen.getByText('350 kcal')).toBeInTheDocument();
    expect(screen.getByText('510 kcal')).toBeInTheDocument();
  });

  it('Caso C: filtro METCON (Funzionali) e isolamento dal filtro Cardio', () => {
    const sessions: WorkoutSessionLog[] = [
      {
        id: 'sess-metcon-pure',
        routineId: 'metcon_standalone',
        routineTitle: 'WOD Lun',
        date: '2026-11-27T10:00:00.000Z',
        startTime: BASE_TIME - 86_400_000,
        durationSec: 480,
        completed: true,
        totalActualRestSec: 0,
        averageRestSec: 0,
        restPeriods: [],
        estimatedCaloriesKcal: 160,
        exerciseLogs: [],
        metconLog: {
          title: 'AMRAP 8',
          type: 'amrap',
          movements: [{ name: 'Kettlebell Swing', repsOrDist: '12' }],
          roundsCompleted: 6,
          partialReps: 0,
          elapsedTimeSec: 480,
          sensations: 'Ok',
          executionStatus: 'completed'
        }
      },
      {
        id: 'sess-cardio-pure',
        routineId: 'cardio_standalone',
        routineTitle: 'Row 20m',
        date: '2026-11-26T10:00:00.000Z',
        startTime: BASE_TIME - 2 * 86_400_000,
        durationSec: 1200,
        completed: true,
        totalActualRestSec: 0,
        averageRestSec: 0,
        restPeriods: [],
        estimatedCaloriesKcal: 200,
        exerciseLogs: [],
        cardioLog: {
          equipment: 'vogatore',
          durationMin: 20,
          caloriesKcal: 200,
          sensations: 'Ok',
          executionStatus: 'completed'
        }
      },
      {
        id: 'sess-both',
        routineId: 'routine_sab',
        routineTitle: 'Sabato Conditioning',
        date: '2026-11-25T10:00:00.000Z',
        startTime: BASE_TIME - 3 * 86_400_000,
        durationSec: 1500,
        completed: true,
        totalActualRestSec: 0,
        averageRestSec: 0,
        restPeriods: [],
        estimatedCaloriesKcal: 240,
        exerciseLogs: [],
        cardioLog: {
          equipment: 'skierg',
          durationMin: 10,
          caloriesKcal: 110,
          sensations: 'Ok',
          executionStatus: 'completed'
        },
        metconLog: {
          title: '4 Rounds',
          type: 'rounds_cap',
          movements: [{ name: 'Wall Ball', repsOrDist: '15' }],
          roundsCompleted: 4,
          partialReps: 0,
          elapsedTimeSec: 600,
          sensations: 'Ok',
          executionStatus: 'completed'
        }
      }
    ];

    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify(sessions));
    renderHistoryView();

    // Filtro Funzionali -> 2 sedute Metcon (10 round totali), ZERO cardio stats
    selectCategoryFilter('Funzionali');
    expect(screen.getByRole('button', { name: 'Diario (2)' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Statistiche' }));
    expect(screen.getByText('2 sessioni')).toBeInTheDocument();
    expect(screen.getByText('10 round')).toBeInTheDocument();
    expect(screen.queryByText('30 min')).not.toBeInTheDocument();
    expect(screen.queryByText('310 kcal')).not.toBeInTheDocument();

    // Filtro Cardio -> 2 sedute Cardio (30 min / 310 kcal), ZERO Metcon stats
    selectCategoryFilter('Cardio');
    expect(screen.getByRole('button', { name: 'Diario (2)' })).toBeInTheDocument();
    expect(screen.getByText('2 sedute')).toBeInTheDocument();
    expect(screen.getByText('30 min')).toBeInTheDocument();
    expect(screen.getByText('310 kcal')).toBeInTheDocument();
    expect(screen.queryByText('Metcon & Circuiti')).not.toBeInTheDocument();
    expect(screen.queryByText(/round/i)).not.toBeInTheDocument();
  });

  it('Caso D: combinazione filtri vuota produce Diario (0) e Statistiche coerentemente azzerate', () => {
    const sessions: WorkoutSessionLog[] = [
      {
        id: 'sess-squat-old',
        routineId: 'routine_lun',
        routineTitle: 'Squat Day',
        date: '2026-10-01T10:00:00.000Z',
        startTime: BASE_TIME - 58 * 86_400_000,
        durationSec: 2400,
        completed: true,
        totalActualRestSec: 300,
        averageRestSec: 150,
        restPeriods: [
          { timestamp: BASE_TIME - 58 * 86_400_000, targetSec: 150, durationSec: 150, label: 'Rest' }
        ],
        estimatedCaloriesKcal: 250,
        exerciseLogs: [
          withS1Snapshot({
            variantId: 'back_squat',
            variantName: 'Back Squat',
            isFondamentale: true,
            sets: [
              { setNumber: 1, targetWeight: 120, actualWeight: 120, targetReps: 5, actualReps: 5, completed: true }
            ]
          })
        ]
      }
    ];

    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify(sessions));
    renderHistoryView();

    fireEvent.click(screen.getByRole('button', { name: '7g' }));
    selectCategoryFilter('Braccia');

    expect(screen.getByRole('button', { name: 'Diario (0)' })).toBeInTheDocument();
    expect(screen.getByText('Nessuna seduta trovata')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Statistiche' }));
    const seduteCard = screen.getByText('Sedute analizzate').closest('div')!.parentElement!;
    expect(within(seduteCard).getByText('0')).toBeInTheDocument();
    const volumeCard = screen.getByText('Volume sollevato').closest('div')!.parentElement!;
    expect(within(volumeCard).getByText('0 kg')).toBeInTheDocument();
    expect(within(volumeCard).getByText('0 kg · 0 serie')).toBeInTheDocument();
    const tempoCard = screen.getByText('Tempo totale').closest('div')!.parentElement!;
    expect(within(tempoCard).getByText('0m')).toBeInTheDocument();
    expect(screen.queryByText('Conditioning & Telemetria')).not.toBeInTheDocument();
    expect(screen.getByText('0 esercizi')).toBeInTheDocument();
    expect(screen.getByText('Nessuna seduta corrisponde ai filtri selezionati.')).toBeInTheDocument();
  });

  it('Caso E: categoria accessorio selezionabile e filtrata correttamente su esercizi e statistiche', () => {
    const sessions: WorkoutSessionLog[] = [
      {
        id: 'sess-with-acc',
        routineId: 'routine_gio',
        routineTitle: 'Giovedì Spalle + Squat',
        date: '2026-11-27T10:00:00.000Z',
        startTime: BASE_TIME - 86_400_000,
        durationSec: 2400,
        completed: true,
        totalActualRestSec: 120,
        averageRestSec: 60,
        restPeriods: [],
        estimatedCaloriesKcal: 210,
        exerciseLogs: [
          withS1Snapshot({
            variantId: 'alzate_laterali',
            variantName: 'Alzate Laterali con Manubri',
            isFondamentale: false,
            sets: [
              { setNumber: 1, targetWeight: 10, actualWeight: 10, targetReps: 12, actualReps: 12, completed: true },
              { setNumber: 2, targetWeight: 10, actualWeight: 10, targetReps: 12, actualReps: 12, completed: true },
              { setNumber: 3, targetWeight: 10, actualWeight: 10, targetReps: 12, actualReps: 12, completed: true }
            ]
          }),
          withS1Snapshot({
            variantId: 'back_squat',
            variantName: 'Back Squat',
            isFondamentale: true,
            sets: [
              { setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true }
            ]
          })
        ]
      },
      {
        id: 'sess-no-acc',
        routineId: 'routine_lun',
        routineTitle: 'Solo Squat',
        date: '2026-11-25T10:00:00.000Z',
        startTime: BASE_TIME - 3 * 86_400_000,
        durationSec: 1800,
        completed: true,
        totalActualRestSec: 120,
        averageRestSec: 120,
        restPeriods: [],
        estimatedCaloriesKcal: 150,
        exerciseLogs: [
          withS1Snapshot({
            variantId: 'back_squat',
            variantName: 'Back Squat',
            isFondamentale: true,
            sets: [
              { setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true }
            ]
          })
        ]
      }
    ];

    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify(sessions));
    renderHistoryView();

    selectCategoryFilter('Accessorio');
    expect(screen.getByRole('button', { name: 'Diario (1)' })).toBeInTheDocument();
    expect(screen.getByText('Giovedì Spalle + Squat')).toBeInTheDocument();
    expect(screen.queryByText('Solo Squat')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Statistiche' }));
    const seduteCard = screen.getByText('Sedute analizzate').closest('div')!.parentElement!;
    expect(within(seduteCard).getByText('1')).toBeInTheDocument();
    // alzate_laterali usa defaultUnit 'kg_lato': 360 kg/lato non viene mescolato in kg bilaterali
    const volumeCard = screen.getByText('Volume sollevato').closest('div')!.parentElement!;
    expect(within(volumeCard).getByText('360 kg/lato')).toBeInTheDocument();
    expect(within(volumeCard).getByText('0 kg · 3 serie')).toBeInTheDocument();
    expect(screen.queryByText('360 kg · 3 serie')).not.toBeInTheDocument();
    expect(screen.getByText('360 kg/lato vol')).toBeInTheDocument();
    expect(screen.getByText('1 esercizi')).toBeInTheDocument();
    expect(screen.getByText('Alzate Laterali con Manubri')).toBeInTheDocument();
    expect(screen.queryByText('Back Squat')).not.toBeInTheDocument();
  });

  it('Caso F: garantisce coerenza numerica delle calorie tra Diario e Statistiche (C.1.1, legacy con HR reale, mista, skipped/planned, HR simulata)', () => {
    const legacyCardioWithRealHr: WorkoutSessionLog = {
      id: 'sess-legacy-cardio-hr',
      routineId: 'cardio_standalone',
      routineTitle: 'Legacy Cardio HR',
      date: '2026-11-27T10:00:00.000Z',
      startTime: BASE_TIME - 86_400_000,
      durationSec: 1200,
      completed: true,
      totalActualRestSec: 0,
      averageRestSec: 0,
      restPeriods: [],
      exerciseLogs: [],
      cardioLog: {
        equipment: 'vogatore',
        durationMin: 20,
        caloriesKcal: 120,
        sensations: 'Legacy con fascia reale'
      },
      heartRateData: {
        avgBpm: 162,
        maxBpm: 174,
        minBpm: 145,
        isSimulated: false,
        samples: Array.from({ length: 241 }, (_, idx) => ({
          timestamp: BASE_TIME - 86_400_000 + idx * 5000,
          workoutSecond: idx * 5,
          bpm: 162,
          sessionId: 'sess-legacy-cardio-hr',
          isSimulated: false
        }))
      }
    };
    const expectedLegacyHrKcal = calculateSessionCalories(
      legacyCardioWithRealHr,
      INITIAL_EXERCISE_VARIANTS,
      DEFAULT_USER_PROFILE
    ).totalKcal;
    expect(expectedLegacyHrKcal).not.toBe(120);

    const c11CardioPersisted: WorkoutSessionLog = {
      id: 'sess-c11-cardio',
      routineId: 'cardio_standalone',
      routineTitle: 'C.1.1 Cardio Persistito',
      date: '2026-11-26T10:00:00.000Z',
      startTime: BASE_TIME - 2 * 86_400_000,
      durationSec: 1500,
      completed: true,
      totalActualRestSec: 0,
      averageRestSec: 0,
      restPeriods: [],
      exerciseLogs: [],
      estimatedCaloriesKcal: 245,
      calorieSource: 'heart_rate',
      cardioLog: {
        equipment: 'air_bike',
        durationMin: 25,
        caloriesKcal: 210,
        sensations: 'Post C.1.1',
        executionStatus: 'completed'
      }
    };

    const sessionWithSkippedAndPlanned: WorkoutSessionLog = {
      id: 'sess-skipped-planned',
      routineId: 'routine_sab',
      routineTitle: 'Sabato Saltato',
      date: '2026-11-25T10:00:00.000Z',
      startTime: BASE_TIME - 3 * 86_400_000,
      durationSec: 300,
      completed: true,
      totalActualRestSec: 0,
      averageRestSec: 0,
      restPeriods: [],
      exerciseLogs: [],
      cardioLog: {
        equipment: 'vogatore',
        durationMin: 30,
        caloriesKcal: 300,
        sensations: '',
        executionStatus: 'skipped'
      },
      metconLog: {
        title: 'AMRAP Saltato',
        type: 'amrap',
        movements: [{ name: 'Burpee', repsOrDist: '10' }],
        roundsCompleted: 5,
        partialReps: 0,
        elapsedTimeSec: 480,
        sensations: '',
        executionStatus: 'planned'
      }
    };

    const simulatedHrSession: WorkoutSessionLog = {
      id: 'sess-sim-hr',
      routineId: 'routine_mar',
      routineTitle: 'Martedì Demo HR',
      date: '2026-11-24T10:00:00.000Z',
      startTime: BASE_TIME - 4 * 86_400_000,
      durationSec: 1200,
      completed: true,
      totalActualRestSec: 60,
      averageRestSec: 60,
      restPeriods: [],
      exerciseLogs: [
        {
          variantId: 'panca_piana',
          variantName: 'Panca Piana con Bilanciere',
          isFondamentale: true,
          sets: [
            { setNumber: 1, targetWeight: 70, actualWeight: 70, targetReps: 8, actualReps: 8, completed: true },
            { setNumber: 2, targetWeight: 70, actualWeight: 70, targetReps: 8, actualReps: 8, completed: true }
          ]
        }
      ],
      heartRateData: {
        avgBpm: 175,
        maxBpm: 190,
        minBpm: 140,
        isSimulated: true,
        samples: [
          { timestamp: BASE_TIME - 4 * 86_400_000, workoutSecond: 0, bpm: 175, sessionId: 'sess-sim-hr', isSimulated: true },
          { timestamp: BASE_TIME - 4 * 86_400_000 + 600_000, workoutSecond: 600, bpm: 180, sessionId: 'sess-sim-hr', isSimulated: true }
        ]
      }
    };
    const expectedSimExerciseOnlyKcal = calculateSessionCalories(
      simulatedHrSession,
      INITIAL_EXERCISE_VARIANTS,
      DEFAULT_USER_PROFILE
    ).totalKcal;

    window.localStorage.setItem(
      STORAGE_KEYS.SESSION_LOGS,
      JSON.stringify([
        legacyCardioWithRealHr,
        c11CardioPersisted,
        sessionWithSkippedAndPlanned,
        simulatedHrSession
      ])
    );

    renderHistoryView();

    // Verifica card Diario:
    // 1. Legacy Cardio con HR reale mostra expectedLegacyHrKcal (non 120 kcal)
    const legacyCard = screen.getByText('Legacy Cardio HR').closest('article')!;
    expect(within(legacyCard).getByText(`${expectedLegacyHrKcal} kcal`)).toBeInTheDocument();
    expect(within(legacyCard).queryByText('120 kcal')).not.toBeInTheDocument();

    // 2. C.1.1 Cardio persistito mostra 245 kcal (non 210 kcal)
    const c11Card = screen.getByText('C.1.1 Cardio Persistito').closest('article')!;
    expect(within(c11Card).getByText('245 kcal')).toBeInTheDocument();
    expect(within(c11Card).queryByText('210 kcal')).not.toBeInTheDocument();

    // 3. Sessione con cardio skipped e metcon planned non espone 300 kcal né dettagli eseguiti
    const skippedCard = screen.getByText('Sabato Saltato').closest('article')!;
    expect(within(skippedCard).queryByText(/300 kcal/)).not.toBeInTheDocument();
    expect(within(skippedCard).queryByText(/AMRAP Saltato/)).not.toBeInTheDocument();

    // 4. Sessione con HR simulata mostra solo calorie esercizi (~expectedSimExerciseOnlyKcal kcal)
    const simCard = screen.getByText('Martedì Demo HR').closest('article')!;
    expect(within(simCard).getByText(`~${expectedSimExerciseOnlyKcal} kcal`)).toBeInTheDocument();

    // Passa a Statistiche (Tutti): somma esatta = expectedLegacyHrKcal + 245 + 0 + expectedSimExerciseOnlyKcal
    const expectedTotalKcal = expectedLegacyHrKcal + 245 + expectedSimExerciseOnlyKcal;
    fireEvent.click(screen.getByRole('button', { name: 'Statistiche' }));
    expect(screen.getByText(`${expectedTotalKcal.toLocaleString()} kcal`)).toBeInTheDocument();

    // Cardio stats devono contare SOLO le 2 sedute cardio eseguite (esclusa Sabato Saltato!)
    // e sommare expectedLegacyHrKcal + 245 (coerente col Diario!)
    const expectedCardioTotalKcal = expectedLegacyHrKcal + 245;
    expect(screen.getByText('2 sedute')).toBeInTheDocument();
    expect(screen.getByText('45 min')).toBeInTheDocument();
    expect(screen.getByText(`${expectedCardioTotalKcal} kcal`)).toBeInTheDocument();

    // Metcon planned non deve risultare eseguito
    expect(screen.queryByText('Metcon & Circuiti')).not.toBeInTheDocument();

    // HR stats devono contare SOLO la seduta con HR reale (esclusa Demo)
    expect(screen.getByText('1 seduta monitorate')).toBeInTheDocument();

    // Verifica anche che filtrando per Cardio o Funzionali la seduta Sabato Saltato sia esclusa
    selectCategoryFilter('Cardio');
    expect(screen.getByRole('button', { name: 'Diario (2)' })).toBeInTheDocument();
    selectCategoryFilter('Funzionali');
    expect(screen.getByRole('button', { name: 'Diario (0)' })).toBeInTheDocument();
  });
});
