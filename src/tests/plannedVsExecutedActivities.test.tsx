// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '../context/ThemeContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { HeartRateProvider } from '../context/HeartRateContext';
import { ActiveWorkoutView } from '../components/ActiveWorkoutView';
import { WorkoutHistoryView } from '../components/WorkoutHistoryView';
import { STORAGE_KEYS } from '../utils/storagePersistence';

const BASE_TIME = 1_730_100_000_000;

function renderWithProviders(ui: React.ReactElement) {
  return render(
    <ThemeProvider>
      <WorkoutProvider>
        <HeartRateProvider>{ui}</HeartRateProvider>
      </WorkoutProvider>
    </ThemeProvider>
  );
}

describe('Attività pianificate vs eseguite (Cardio & Metcon)', () => {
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

  it('non archivia né conta calorie/statistiche per Cardio pianificato del Venerdì e Metcon del Lunedì se saltati, preservando le routine', () => {
    let workoutRef: ReturnType<typeof useWorkout> | null = null;

    const Harness: React.FC = () => {
      const workout = useWorkout();
      workoutRef = workout;
      return (
        <div>
          <button
            type="button"
            onClick={() => {
              const friday = workout.routines.find(r => r.dayKey === 'ven')!;
              workout.startWorkout(friday.id);
            }}
          >
            Start Venerdì
          </button>
          <button
            type="button"
            onClick={() => {
              const monday = workout.routines.find(r => r.dayKey === 'lun')!;
              workout.startWorkout(monday.id);
            }}
          >
            Start Lunedì
          </button>
          <button type="button" onClick={() => workout.finishWorkout()}>
            Chiudi Seduta
          </button>
        </div>
      );
    };

    renderWithProviders(<Harness />);

    // 1. Avvia Venerdì (ha cardio programmato da 30') e termina senza fare il cardio
    fireEvent.click(screen.getByText('Start Venerdì'));
    expect(workoutRef!.activeSession?.cardioLog?.executionStatus).toBe('planned');
    expect(workoutRef!.activeSession?.cardioLog?.durationMin).toBe(30);

    fireEvent.click(screen.getByText('Chiudi Seduta'));

    const fridaySession = workoutRef!.sessionLogs[0];
    expect(fridaySession.cardioLog).toBeUndefined();
    expect(fridaySession.estimatedCaloriesKcal).toBe(0);
    // La programmazione settimanale resta intatta
    expect(workoutRef!.routines.find(r => r.dayKey === 'ven')?.cardio?.durationMin).toBe(30);

    // 2. Avvia Lunedì (ha Metcon AMRAP 8' programmato) e termina senza avviarlo/completarlo
    fireEvent.click(screen.getByText('Start Lunedì'));
    expect(workoutRef!.activeSession?.metconLog?.executionStatus).toBe('planned');

    fireEvent.click(screen.getByText('Chiudi Seduta'));

    const mondaySession = workoutRef!.sessionLogs[0];
    expect(mondaySession.metconLog).toBeUndefined();
    expect(mondaySession.estimatedCaloriesKcal).toBe(0);
    expect(workoutRef!.routines.find(r => r.dayKey === 'lun')?.metcon?.title).toBeTruthy();
  });

  it('archivia solo l’attività effettivamente avviata/interrotta o completata e non il target pianificato', () => {
    let workoutRef: ReturnType<typeof useWorkout> | null = null;

    const Harness: React.FC = () => {
      const workout = useWorkout();
      workoutRef = workout;
      return (
        <div>
          <button
            type="button"
            onClick={() => {
              const monday = workout.routines.find(r => r.dayKey === 'lun')!;
              workout.startWorkout(monday.id);
            }}
          >
            Start Lunedì
          </button>
          <button
            type="button"
            onClick={() => {
              const friday = workout.routines.find(r => r.dayKey === 'ven')!;
              workout.startWorkout(friday.id);
            }}
          >
            Start Venerdì
          </button>
          {workout.activeSession && <ActiveWorkoutView />}
        </div>
      );
    };

    renderWithProviders(<Harness />);

    // Avvia Lunedì, entra nel tab Metcon, avvia timer per 45s poi mette in pausa e salva
    fireEvent.click(screen.getByText('Start Lunedì'));
    fireEvent.click(screen.getAllByText('Metcon')[0]);
    fireEvent.click(screen.getByText(/Avvia (?:AMRAP|Cronometro|Rounds Cap)/));
    act(() => {
      vi.advanceTimersByTime(45_000);
    });
    fireEvent.click(screen.getByText('Pausa'));

    expect(workoutRef!.activeSession?.metconLog?.elapsedTimeSec).toBe(45);
    expect(workoutRef!.activeSession?.metconLog?.executionStatus).toBe('started');

    fireEvent.click(screen.getByTitle('Termina e salva allenamento'));
    fireEvent.click(screen.getByText('Conferma e Salva'));

    const savedMonday = workoutRef!.sessionLogs[0];
    expect(savedMonday.metconLog).toBeDefined();
    expect(savedMonday.metconLog?.elapsedTimeSec).toBe(45);
    expect(savedMonday.metconLog?.executionStatus).toBe('started');
    expect(savedMonday.estimatedCaloriesKcal).toBeGreaterThan(0);

    // Avvia Venerdì, apre tab Cardio, avvia rilevazione live da 30' ma chiude dopo 90s senza finirlo
    fireEvent.click(screen.getByText('Start Venerdì'));
    fireEvent.click(screen.getByText('Cardio'));
    fireEvent.click(screen.getByText(/Avvia rilevazione live/));
    act(() => {
      vi.advanceTimersByTime(90_000);
    });

    fireEvent.click(screen.getByTitle('Termina e salva allenamento'));
    fireEvent.click(screen.getByText('Conferma e Salva'));

    const savedFriday = workoutRef!.sessionLogs[0];
    expect(savedFriday.cardioLog).toBeDefined();
    expect(savedFriday.cardioLog?.durationMin).toBe(2); // 90s -> ~2 min, NON i 30' pianificati
    expect(savedFriday.cardioLog?.executionStatus).toBe('started');

    // Avvia Lunedì e completa tutti i 3 giri Metcon raggiungendo il cap -> executionStatus === 'completed'
    fireEvent.click(screen.getByText('Start Lunedì'));
    fireEvent.click(screen.getAllByText('Metcon')[0]);
    fireEvent.click(screen.getByText('Avvia Rounds Cap'));
    fireEvent.click(screen.getByText('+1 Giro Completo'));
    fireEvent.click(screen.getByText('+1 Giro Completo'));
    fireEvent.click(screen.getByText('+1 Giro Completo'));
    act(() => {
      vi.advanceTimersByTime(600_000);
    });
    expect(workoutRef!.activeSession?.metconLog?.executionStatus).toBe('completed');
    fireEvent.click(screen.getByTitle('Termina e salva allenamento'));
    fireEvent.click(screen.getByText('Conferma e Salva'));
    expect(workoutRef!.sessionLogs[0].metconLog?.executionStatus).toBe('completed');
    expect(workoutRef!.sessionLogs[0].metconLog?.roundsCompleted).toBe(3);
  });

  it('mantiene piena compatibilità con record storici legacy privi di executionStatus', () => {
    window.localStorage.setItem(
      STORAGE_KEYS.SESSION_LOGS,
      JSON.stringify([
        {
          id: 'legacy-1',
          routineId: 'routine_ven',
          routineTitle: 'Venerdì - Legacy',
          date: '2026-10-10T10:00:00.000Z',
          startTime: BASE_TIME - 1_000_000,
          durationSec: 2400,
          completed: true,
          exerciseLogs: [],
          totalActualRestSec: 0,
          averageRestSec: 0,
          restPeriods: [],
          cardioLog: {
            equipment: 'vogatore',
            durationMin: 25,
            caloriesKcal: 260,
            sensations: 'Storico legacy',
          },
          metconLog: {
            title: 'AMRAP Legacy',
            type: 'amrap',
            movements: [{ name: 'Burpee', repsOrDist: '10' }],
            roundsCompleted: 6,
            partialReps: 0,
            elapsedTimeSec: 480,
            sensations: 'Storico legacy',
          },
        },
      ])
    );

    renderWithProviders(<WorkoutHistoryView />);
    const cardTitle = screen.getByText(/Venerdì - Legacy/);
    expect(cardTitle).toBeInTheDocument();
    fireEvent.click(cardTitle);
    expect(screen.getByText(/AMRAP Legacy/)).toBeInTheDocument();
    expect(screen.getByText(/25 min/)).toBeInTheDocument();
    expect(screen.getByText(/260 kcal/)).toBeInTheDocument();
  });
});
