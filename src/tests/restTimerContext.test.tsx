// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../context/ThemeContext';
import { HeartRateProvider } from '../context/HeartRateContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { RestTimerOverlay } from '../components/RestTimerOverlay';
import { STORAGE_KEYS } from '../utils/storagePersistence';
import { createBackupExport } from '../utils/backupService';
import { createRestTimerState } from '../utils/restTimerEngine';
import * as audioUtils from '../utils/audio';

const BASE_TIME = new Date('2026-11-28T10:00:00.000Z').getTime();

const TimerProbe: React.FC<{ showWorkoutScreen?: boolean }> = ({ showWorkoutScreen = true }) => {
  const workout = useWorkout();
  const firstSetDone = workout.activeSession?.exerciseLogs[0]?.sets[0]?.completed ?? false;

  return (
    <div>
      <span data-testid="timer-id">{workout.restTimer.timerId || 'none'}</span>
      <span data-testid="timer-running">{String(workout.restTimer.isRunning)}</span>
      <span data-testid="timer-paused">{String(workout.restTimer.isPaused)}</span>
      <span data-testid="timer-remaining">{workout.restTimer.secondsRemaining}</span>
      <span data-testid="timer-elapsed">{workout.restTimer.elapsedSeconds}</span>
      <span data-testid="timer-total">{workout.restTimer.totalSeconds}</span>
      <span data-testid="session-rest-count">{workout.activeSession?.restPeriods.length ?? -1}</span>
      <span data-testid="session-total-rest">{workout.activeSession?.totalActualRestSec ?? 0}</span>
      <span data-testid="session-avg-rest">{workout.activeSession?.averageRestSec ?? 0}</span>
      <span data-testid="logs-count">{workout.sessionLogs.length}</span>
      <span data-testid="last-log-rest-count">{workout.sessionLogs[0]?.restPeriods.length ?? -1}</span>
      <span data-testid="last-log-total-rest">{workout.sessionLogs[0]?.totalActualRestSec ?? -1}</span>
      <span data-testid="last-log-avg-rest">{workout.sessionLogs[0]?.averageRestSec ?? -1}</span>
      <span data-testid="last-log-has-active-timer">
        {String(Boolean(workout.sessionLogs[0]?.activeRestTimer))}
      </span>
      <span data-testid="active-session-present">{String(Boolean(workout.activeSession))}</span>
      <span data-testid="first-set-completed">{String(firstSetDone)}</span>

      {showWorkoutScreen && (
        <div data-testid="workout-screen">
          <button type="button" onClick={() => workout.startWorkout(workout.routines[0].id)}>
            Start Routine
          </button>
          <button
            type="button"
            onClick={() => {
              workout.updateActiveSession(prev => {
                const logs = prev.exerciseLogs.map((ex, idx) =>
                  idx === 0
                    ? {
                        ...ex,
                        sets: ex.sets.map((s, sIdx) =>
                          sIdx === 0 ? { ...s, completed: true, actualWeight: 85 } : s
                        ),
                      }
                    : ex
                );
                return { ...prev, exerciseLogs: logs };
              });
            }}
          >
            Complete Set 1
          </button>
          <button type="button" onClick={() => workout.startRestTimer(90, 'Recupero Serie 1', 'Serie 2')}>
            Start 90s
          </button>
          <button type="button" onClick={() => workout.startRestTimer(60, 'Recupero Serie 2', 'Serie 3')}>
            Start 60s
          </button>
          <button type="button" onClick={() => workout.pauseRestTimer()}>
            Pause Timer
          </button>
          <button type="button" onClick={() => workout.resumeRestTimer()}>
            Resume Timer
          </button>
          <button type="button" onClick={() => workout.addTimeRestTimer(15)}>
            Add 15s
          </button>
          <button type="button" onClick={() => workout.addTimeRestTimer(-15)}>
            Sub 15s
          </button>
          <button type="button" onClick={() => workout.stopRestTimer()}>
            Stop Timer
          </button>
          <button type="button" onClick={() => workout.finishWorkout()}>
            Finish Workout
          </button>
          <button
            type="button"
            onClick={() => {
              const raw = window.localStorage.getItem('__restore_payload__') || '';
              workout.importUserData(raw);
            }}
          >
            Import Test Backup
          </button>
        </div>
      )}
    </div>
  );
};

function renderWithApp(ui: React.ReactElement) {
  return render(
    <ThemeProvider>
      <HeartRateProvider>
        <WorkoutProvider>
          {ui}
          <RestTimerOverlay />
        </WorkoutProvider>
      </HeartRateProvider>
    </ThemeProvider>
  );
}

describe('Integrazione Rest Timer con WorkoutContext, RestTimerOverlay e localStorage', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(BASE_TIME);
  });

  it('avvia, calcola residuo su clock controllato, scade esattamente e gestisce throttling senza drift', () => {
    const finishSpy = vi.spyOn(audioUtils, 'playTimerFinishBeep').mockImplementation(() => {});
    const warnSpy = vi.spyOn(audioUtils, 'playCountdownWarningBeep').mockImplementation(() => {});
    vi.spyOn(audioUtils, 'playShortBeep').mockImplementation(() => {});

    renderWithApp(<TimerProbe />);
    fireEvent.click(screen.getByText('Start Routine'));
    fireEvent.click(screen.getByText('Start 90s'));

    expect(screen.getByTestId('timer-running')).toHaveTextContent('true');
    expect(screen.getByTestId('timer-remaining')).toHaveTextContent('90');

    // Simula forte throttling / salto temporale di 87 secondi senza tick intermedi
    act(() => {
      vi.setSystemTime(BASE_TIME + 87_000);
      vi.advanceTimersByTime(300);
    });
    expect(screen.getByTestId('timer-remaining')).toHaveTextContent('3');
    expect(screen.getByTestId('timer-elapsed')).toHaveTextContent('87');
    expect(warnSpy).toHaveBeenCalledTimes(1);

    // Avanza fino alla scadenza esatta (90s)
    act(() => {
      vi.advanceTimersByTime(3_250);
    });

    expect(screen.getByTestId('timer-running')).toHaveTextContent('false');
    expect(screen.getByTestId('timer-remaining')).toHaveTextContent('0');
    expect(screen.getByTestId('session-rest-count')).toHaveTextContent('1');
    expect(screen.getByTestId('session-total-rest')).toHaveTextContent('90');
    expect(finishSpy).toHaveBeenCalledTimes(1);
  });

  it('mantiene pausa e ripresa senza conteggiare il tempo in pausa né riattivare su +15/-15', () => {
    vi.spyOn(audioUtils, 'playShortBeep').mockImplementation(() => {});
    vi.spyOn(audioUtils, 'playTimerFinishBeep').mockImplementation(() => {});
    vi.spyOn(audioUtils, 'playCountdownWarningBeep').mockImplementation(() => {});

    renderWithApp(<TimerProbe />);
    fireEvent.click(screen.getByText('Start Routine'));
    fireEvent.click(screen.getByText('Start 90s'));

    act(() => {
      vi.advanceTimersByTime(15_250);
    });
    expect(screen.getByTestId('timer-elapsed')).toHaveTextContent('15');
    expect(screen.getByTestId('timer-remaining')).toHaveTextContent('75');

    fireEvent.click(screen.getByText('Pause Timer'));
    expect(screen.getByTestId('timer-running')).toHaveTextContent('false');
    expect(screen.getByTestId('timer-paused')).toHaveTextContent('true');

    // +15s e -15s durante la pausa non riattivano il timer
    fireEvent.click(screen.getByText('Add 15s'));
    expect(screen.getByTestId('timer-paused')).toHaveTextContent('true');
    expect(screen.getByTestId('timer-running')).toHaveTextContent('false');
    expect(screen.getByTestId('timer-total')).toHaveTextContent('105');

    fireEvent.click(screen.getByText('Sub 15s'));
    expect(screen.getByTestId('timer-paused')).toHaveTextContent('true');
    expect(screen.getByTestId('timer-total')).toHaveTextContent('90');

    // Passano 120s in pausa: elapsed resta 15s
    act(() => {
      vi.advanceTimersByTime(120_000);
    });
    expect(screen.getByTestId('timer-elapsed')).toHaveTextContent('15');
    expect(screen.getByTestId('timer-remaining')).toHaveTextContent('75');

    // Ripresa e scadenza finale
    fireEvent.click(screen.getByText('Resume Timer'));
    expect(screen.getByTestId('timer-running')).toHaveTextContent('true');

    act(() => {
      vi.advanceTimersByTime(75_500);
    });
    expect(screen.getByTestId('session-rest-count')).toHaveTextContent('1');
    expect(screen.getByTestId('session-total-rest')).toHaveTextContent('90');
  });

  it('persiste attraverso cambio schermata e si ricostruisce esattamente alla riapertura dell’app', () => {
    vi.spyOn(audioUtils, 'playShortBeep').mockImplementation(() => {});
    vi.spyOn(audioUtils, 'playTimerFinishBeep').mockImplementation(() => {});

    const view = renderWithApp(<TimerProbe showWorkoutScreen={true} />);
    fireEvent.click(screen.getByText('Start Routine'));
    fireEvent.click(screen.getByText('Start 90s'));

    // Cambio schermata (smonta workout screen lasciando montati Provider + Overlay)
    view.rerender(
      <ThemeProvider>
        <HeartRateProvider>
          <WorkoutProvider>
            <TimerProbe showWorkoutScreen={false} />
            <RestTimerOverlay />
          </WorkoutProvider>
        </HeartRateProvider>
      </ThemeProvider>
    );

    act(() => {
      vi.advanceTimersByTime(20_000);
    });
    expect(screen.getByTestId('timer-remaining')).toHaveTextContent('70');

    // Chiusura completa e riapertura dopo altri 15s con nuovo WorkoutProvider
    view.unmount();
    vi.setSystemTime(BASE_TIME + 35_000);

    renderWithApp(<TimerProbe showWorkoutScreen={true} />);
    expect(screen.getByTestId('timer-running')).toHaveTextContent('true');
    expect(screen.getByTestId('timer-remaining')).toHaveTextContent('55');
    expect(screen.getByTestId('timer-elapsed')).toHaveTextContent('35');
  });

  it('ricostruisce un timer già scaduto a app chiusa una sola volta, senza beep tardivi né apertura overlay', () => {
    const finishSpy = vi.spyOn(audioUtils, 'playTimerFinishBeep').mockImplementation(() => {});
    const warnSpy = vi.spyOn(audioUtils, 'playCountdownWarningBeep').mockImplementation(() => {});
    vi.spyOn(audioUtils, 'playShortBeep').mockImplementation(() => {});

    const firstRender = renderWithApp(<TimerProbe />);
    fireEvent.click(screen.getByText('Start Routine'));
    fireEvent.click(screen.getByText('Start 90s'));
    firstRender.unmount();

    // App chiusa per 5 minuti
    vi.setSystemTime(BASE_TIME + 300_000);

    const secondRender = renderWithApp(<TimerProbe />);
    expect(screen.getByTestId('timer-running')).toHaveTextContent('false');
    expect(screen.getByTestId('timer-remaining')).toHaveTextContent('0');
    expect(screen.getByTestId('session-rest-count')).toHaveTextContent('1');
    expect(screen.getByTestId('session-total-rest')).toHaveTextContent('90');
    expect(finishSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
    expect(screen.queryByText(/Termina Riposo|Vai al Giro Successivo|Via!/i)).not.toBeInTheDocument();

    // Riapertura ripetuta: nessuna duplicazione dei record
    secondRender.unmount();
    vi.setSystemTime(BASE_TIME + 360_000);
    renderWithApp(<TimerProbe />);
    expect(screen.getByTestId('session-rest-count')).toHaveTextContent('1');
    expect(screen.getByTestId('session-total-rest')).toHaveTextContent('90');
  });

  it('annulla il timer registrando il riposo svolto senza alterare SetEntry e gestisce sostituzione coerente', () => {
    vi.spyOn(audioUtils, 'playShortBeep').mockImplementation(() => {});
    vi.spyOn(audioUtils, 'playTimerFinishBeep').mockImplementation(() => {});

    renderWithApp(<TimerProbe />);
    fireEvent.click(screen.getByText('Start Routine'));
    fireEvent.click(screen.getByText('Complete Set 1'));
    expect(screen.getByTestId('first-set-completed')).toHaveTextContent('true');

    fireEvent.click(screen.getByText('Start 90s'));
    const firstId = screen.getByTestId('timer-id').textContent;

    act(() => {
      vi.advanceTimersByTime(14_000);
    });

    // Sostituzione di un timer già attivo: contabilizza il precedente (14s) e assegna nuovo ID
    fireEvent.click(screen.getByText('Start 60s'));
    const secondId = screen.getByTestId('timer-id').textContent;
    expect(secondId).not.toBe(firstId);
    expect(screen.getByTestId('session-rest-count')).toHaveTextContent('1');
    expect(screen.getByTestId('session-total-rest')).toHaveTextContent('14');
    expect(screen.getByTestId('timer-remaining')).toHaveTextContent('60');

    // Avanza 10s poi annulla: registra 10s senza toccare SetEntry
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    fireEvent.click(screen.getByText('Stop Timer'));

    expect(screen.getByTestId('timer-running')).toHaveTextContent('false');
    expect(screen.getByTestId('session-rest-count')).toHaveTextContent('2');
    expect(screen.getByTestId('session-total-rest')).toHaveTextContent('24');
    expect(screen.getByTestId('session-avg-rest')).toHaveTextContent('12');
    expect(screen.getByTestId('first-set-completed')).toHaveTextContent('true');
  });

  it('gestisce -15s a scadenza immediata e finalizza recupero attivo o in pausa in finishWorkout', () => {
    const finishSpy = vi.spyOn(audioUtils, 'playTimerFinishBeep').mockImplementation(() => {});
    vi.spyOn(audioUtils, 'playShortBeep').mockImplementation(() => {});

    renderWithApp(<TimerProbe />);
    fireEvent.click(screen.getByText('Start Routine'));
    fireEvent.click(screen.getByText('Start 60s'));

    act(() => {
      vi.advanceTimersByTime(50_400);
    });
    // -15s con ~9.6s residui -> scadenza immediata con 50s effettivi
    fireEvent.click(screen.getByText('Sub 15s'));
    expect(finishSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('timer-running')).toHaveTextContent('false');
    expect(screen.getByTestId('session-rest-count')).toHaveTextContent('1');
    expect(screen.getByTestId('session-total-rest')).toHaveTextContent('50');

    // Nuovo recupero messo in pausa dopo 20s, poi chiusura seduta
    fireEvent.click(screen.getByText('Start 90s'));
    act(() => {
      vi.advanceTimersByTime(20_000);
    });
    fireEvent.click(screen.getByText('Pause Timer'));
    act(() => {
      vi.advanceTimersByTime(45_000); // pausa esclusa
    });

    fireEvent.click(screen.getByText('Finish Workout'));
    expect(screen.getByTestId('active-session-present')).toHaveTextContent('false');
    expect(screen.getByTestId('logs-count')).toHaveTextContent('1');
    expect(screen.getByTestId('last-log-rest-count')).toHaveTextContent('2');
    expect(screen.getByTestId('last-log-total-rest')).toHaveTextContent('70');
    expect(screen.getByTestId('last-log-avg-rest')).toHaveTextContent('35');
    expect(screen.getByTestId('last-log-has-active-timer')).toHaveTextContent('false');
  });

  it('finalizza recupero ancora attivo alla chiusura seduta in finishWorkout senza aggiornamenti post-chiusura', () => {
    vi.spyOn(audioUtils, 'playShortBeep').mockImplementation(() => {});
    vi.spyOn(audioUtils, 'playTimerFinishBeep').mockImplementation(() => {});

    renderWithApp(<TimerProbe />);
    fireEvent.click(screen.getByText('Start Routine'));
    fireEvent.click(screen.getByText('Start 90s'));

    act(() => {
      vi.advanceTimersByTime(22_300);
    });

    fireEvent.click(screen.getByText('Finish Workout'));
    expect(screen.getByTestId('active-session-present')).toHaveTextContent('false');
    expect(screen.getByTestId('last-log-rest-count')).toHaveTextContent('1');
    expect(screen.getByTestId('last-log-total-rest')).toHaveTextContent('22');
    expect(screen.getByTestId('last-log-has-active-timer')).toHaveTextContent('false');

    // Nessun timer residuo scatta dopo la chiusura
    act(() => {
      vi.advanceTimersByTime(100_000);
    });
    expect(screen.getByTestId('logs-count')).toHaveTextContent('1');
    expect(screen.getByTestId('active-session-present')).toHaveTextContent('false');
  });

  it('recupera da activeRestTimer corrotto in localStorage senza perdere activeSession né exerciseLogs', () => {
    window.localStorage.setItem(
      STORAGE_KEYS.ACTIVE_SESSION,
      JSON.stringify({
        id: 'sess_corrupt_timer',
        routineId: 'r1',
        routineTitle: 'Seduta Recuperata',
        date: '2026-11-28T10:00:00.000Z',
        startTime: BASE_TIME - 60_000,
        durationSec: 0,
        completed: false,
        exerciseLogs: [
          {
            variantId: 'back_squat',
            variantName: 'Back squat',
            isFondamentale: true,
            sets: [
              {
                setNumber: 1,
                targetWeight: 80,
                actualWeight: 80,
                targetReps: 5,
                actualReps: 5,
                completed: true,
              },
            ],
          },
        ],
        totalActualRestSec: 0,
        averageRestSec: 0,
        restPeriods: [],
        activeRestTimer: { id: '', status: 'paused', endsAt: 'invalid' },
      })
    );

    renderWithApp(<TimerProbe />);
    expect(screen.getByTestId('active-session-present')).toHaveTextContent('true');
    expect(screen.getByTestId('first-set-completed')).toHaveTextContent('true');
    expect(screen.getByTestId('timer-running')).toHaveTextContent('false');
    expect(screen.getByTestId('timer-id')).toHaveTextContent('none');
  });

  it('ripristina backup v1 con timer scaduto senza duplicare né suonare in ritardo anche su import ripetuto', () => {
    const finishSpy = vi.spyOn(audioUtils, 'playTimerFinishBeep').mockImplementation(() => {});
    vi.spyOn(audioUtils, 'playShortBeep').mockImplementation(() => {});

    renderWithApp(<TimerProbe />);

    const expiredTimer = createRestTimerState({
      durationSeconds: 75,
      label: 'Recupero Backup',
      now: BASE_TIME - 300_000,
    });
    const exported = createBackupExport({
      routines: JSON.parse(window.localStorage.getItem(STORAGE_KEYS.ROUTINES) || '[]'),
      variants: JSON.parse(window.localStorage.getItem(STORAGE_KEYS.VARIANTS) || '[]'),
      variantWeights: {},
      sessionLogs: [],
      activeSession: {
        id: 'sess_backup_expired',
        routineId: 'r1',
        routineTitle: 'Seduta Backup',
        date: '2026-11-28T09:50:00.000Z',
        startTime: BASE_TIME - 400_000,
        durationSec: 0,
        completed: false,
        exerciseLogs: [],
        totalActualRestSec: 0,
        averageRestSec: 0,
        restPeriods: [],
        activeRestTimer: expiredTimer,
      },
      userProfile: { gender: 'uomo', weightKg: 75, heightCm: 178, age: 30 },
      preferences: { uiTheme: 'dark', playedVolleyballFriday: false, prsResetAt: null },
      progressions: { activeProgression: null },
    });
    expect(exported.ok).toBe(true);
    if (!exported.ok) return;

    window.localStorage.setItem('__restore_payload__', exported.json);
    fireEvent.click(screen.getByText('Import Test Backup'));

    expect(screen.getByTestId('session-rest-count')).toHaveTextContent('1');
    expect(screen.getByTestId('session-total-rest')).toHaveTextContent('75');
    expect(screen.getByTestId('timer-running')).toHaveTextContent('false');
    expect(finishSpy).not.toHaveBeenCalled();

    // Import ripetuto dello stesso backup non genera anomalie né beep
    fireEvent.click(screen.getByText('Import Test Backup'));
    expect(screen.getByTestId('session-rest-count')).toHaveTextContent('1');
    expect(screen.getByTestId('session-total-rest')).toHaveTextContent('75');
    expect(finishSpy).not.toHaveBeenCalled();
  });
});
