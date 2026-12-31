// @vitest-environment jsdom
import React, { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '../context/ThemeContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { HeartRateProvider, useHeartRate } from '../context/HeartRateContext';
import { ActiveWorkoutView } from '../components/ActiveWorkoutView';
import { MetconWorkspaceModal } from '../components/MetconWorkspaceModal';
import { STORAGE_KEYS } from '../utils/storagePersistence';
import type { MetconResultLog, WorkoutSessionLog } from '../types/workout';

const BASE_TIME = 1_730_200_000_000;

type HrNotifyHandler = (event: { target: { value: DataView } }) => void;

function makeHrMeasurementDataView(bpm: number): DataView {
  const buf = new ArrayBuffer(2);
  const view = new DataView(buf);
  view.setUint8(0, 0x00);
  view.setUint8(1, bpm);
  return view;
}

function createMockBleDevice(name = 'Garmin HRM') {
  const hrListeners = new Set<HrNotifyHandler>();
  const disconnectListeners = new Set<() => void>();
  let connected = false;

  const characteristic = {
    value: null as DataView | null,
    startNotifications: vi.fn(async () => undefined),
    stopNotifications: vi.fn(async () => undefined),
    addEventListener: vi.fn((type: string, cb: HrNotifyHandler) => {
      if (type === 'characteristicvaluechanged') hrListeners.add(cb);
    }),
    removeEventListener: vi.fn((type: string, cb: HrNotifyHandler) => {
      if (type === 'characteristicvaluechanged') hrListeners.delete(cb);
    }),
  };

  const gatt = {
    get connected() {
      return connected;
    },
    connect: vi.fn(async () => {
      connected = true;
      return gatt;
    }),
    disconnect: vi.fn(() => {
      connected = false;
      disconnectListeners.forEach(cb => cb());
    }),
    getPrimaryService: vi.fn(async () => ({
      getCharacteristic: vi.fn(async () => characteristic),
    })),
  };

  const device = {
    id: 'mock-c11-ble',
    name,
    gatt,
    addEventListener: vi.fn((type: string, cb: () => void) => {
      if (type === 'gattserverdisconnected') disconnectListeners.add(cb);
    }),
    removeEventListener: vi.fn((type: string, cb: () => void) => {
      if (type === 'gattserverdisconnected') disconnectListeners.delete(cb);
    }),
  };

  return {
    device,
    emitHr(bpm: number) {
      characteristic.value = makeHrMeasurementDataView(bpm);
      hrListeners.forEach(cb => cb({ target: characteristic as unknown as { value: DataView } }));
    },
  };
}

function installBluetoothMock(devices: ReturnType<typeof createMockBleDevice>[]) {
  Object.defineProperty(navigator, 'bluetooth', {
    configurable: true,
    value: {
      requestDevice: vi.fn(async () => devices[0].device),
      getDevices: vi.fn(async () => devices.map(d => d.device)),
    },
  });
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

function makeMetconTemplate(overrides: Partial<MetconResultLog> = {}): MetconResultLog {
  return {
    title: 'Test Metcon',
    type: 'emom',
    movements: [
      { name: 'Kettlebell Swing', repsOrDist: '12 reps', weightKg: 20 },
      { name: 'Burpee', repsOrDist: '10 reps' },
    ],
    roundsCompleted: 0,
    partialReps: 0,
    elapsedTimeSec: 0,
    targetRounds: 3,
    emomIntervalSec: 60,
    sensations: '',
    executionStatus: 'planned',
    ...overrides,
  };
}

describe('C.1.1 — Lifecycle Cardio/METCON, executionStatus e isolamento HR', () => {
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

  it('sincronizza EMOM senza cliccare Pausa, preserva save immediato dopo Start e gestisce completamento automatico al cap', () => {
    let workoutRef: ReturnType<typeof useWorkout> | null = null;

    const Harness: React.FC = () => {
      const workout = useWorkout();
      workoutRef = workout;
      return (
        <div>
          <button
            type="button"
            onClick={() =>
              workout.startMetconWorkout(makeMetconTemplate(), 'EMOM Session')
            }
          >
            Start EMOM
          </button>
          <button
            type="button"
            onClick={() =>
              workout.startMetconWorkout(
                makeMetconTemplate({
                  title: 'AMRAP 1m',
                  type: 'amrap',
                  timeCapSec: 60,
                  targetRounds: undefined,
                  emomIntervalSec: undefined,
                }),
                'AMRAP Zero Rounds'
              )
            }
          >
            Start AMRAP
          </button>
          <button
            type="button"
            onClick={() =>
              workout.startMetconWorkout(
                makeMetconTemplate({
                  title: 'Tabata 15s',
                  type: 'tabata',
                  timeCapSec: 15,
                  targetRounds: undefined,
                  emomIntervalSec: undefined,
                }),
                'Tabata Cap'
              )
            }
          >
            Start Tabata
          </button>
          <button
            type="button"
            onClick={() =>
              workout.startMetconWorkout(
                makeMetconTemplate({
                  title: 'Free 1',
                  type: 'free',
                  timeCapSec: 10, // residuo ignorato per free
                  targetRounds: undefined,
                  emomIntervalSec: undefined,
                }),
                'Free Circuit'
              )
            }
          >
            Start Free
          </button>
          {workout.activeSession && <ActiveWorkoutView />}
        </div>
      );
    };

    renderWithProviders(<Harness />);

    // 1. EMOM: Start, avanza 70s, salva SUBITO senza premere Pausa
    fireEvent.click(screen.getByText('Start EMOM'));
    fireEvent.click(screen.getByText('Avvia Timer EMOM'));
    expect(workoutRef!.activeSession?.metconLog?.executionStatus).toBe('started');
    expect(workoutRef!.activeSession?.metconLog?.activeTimerStartedAt).toBeDefined();

    act(() => {
      vi.advanceTimersByTime(70_000);
    });
    fireEvent.click(screen.getByTitle('Termina e salva allenamento'));
    fireEvent.click(screen.getByText('Conferma e Salva'));

    const savedEmom = workoutRef!.sessionLogs[0];
    expect(savedEmom.metconLog).toBeDefined();
    expect(savedEmom.metconLog?.elapsedTimeSec).toBe(70);
    expect(savedEmom.metconLog?.executionStatus).toBe('started');
    expect(savedEmom.metconLog?.activeTimerStartedAt).toBeUndefined();
    expect(savedEmom.estimatedCaloriesKcal).toBeGreaterThan(0);

    // 2. Save immediato subito dopo Start (< 1s, 0 rounds, elapsed 0) -> resta 'started' e non va perso
    fireEvent.click(screen.getByText('Start AMRAP'));
    fireEvent.click(screen.getByText('Avvia AMRAP'));
    expect(workoutRef!.activeSession?.metconLog?.executionStatus).toBe('started');
    fireEvent.click(screen.getByTitle('Termina e salva allenamento'));
    fireEvent.click(screen.getByText('Conferma e Salva'));
    expect(workoutRef!.sessionLogs[0].metconLog?.executionStatus).toBe('started');

    // 3. AMRAP con 0 round ma elapsed > 0 e raggiungimento automatico del cap -> auto-completed
    fireEvent.click(screen.getByText('Start AMRAP'));
    fireEvent.click(screen.getByText('Avvia AMRAP'));
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(workoutRef!.activeSession?.metconLog?.elapsedTimeSec).toBe(60);
    expect(workoutRef!.activeSession?.metconLog?.executionStatus).toBe('completed');
    expect(workoutRef!.activeSession?.metconLog?.activeTimerStartedAt).toBeUndefined();
    fireEvent.click(screen.getByTitle('Termina e salva allenamento'));
    fireEvent.click(screen.getByText('Conferma e Salva'));
    expect(workoutRef!.sessionLogs[0].metconLog?.executionStatus).toBe('completed');

    // 4. Tabata con timeCapSec 15s -> auto-stop e completed
    fireEvent.click(screen.getByText('Start Tabata'));
    fireEvent.click(screen.getByText('Avvia'));
    act(() => {
      vi.advanceTimersByTime(15_000);
    });
    expect(workoutRef!.activeSession?.metconLog?.executionStatus).toBe('completed');
    expect(workoutRef!.activeSession?.metconLog?.activeTimerStartedAt).toBeUndefined();
    fireEvent.click(screen.getByTitle('Termina e salva allenamento'));
    fireEvent.click(screen.getByText('Conferma e Salva'));
    expect(workoutRef!.sessionLogs[0].metconLog?.executionStatus).toBe('completed');

    // 5. Free mode: supera un eventuale timeCapSec residuo di 10s ma resta 'started'
    fireEvent.click(screen.getByText('Start Free'));
    fireEvent.click(screen.getByText('Avvia'));
    act(() => {
      vi.advanceTimersByTime(25_000);
    });
    fireEvent.click(screen.getByText('Pausa'));
    expect(workoutRef!.activeSession?.metconLog?.elapsedTimeSec).toBe(25);
    expect(workoutRef!.activeSession?.metconLog?.executionStatus).toBe('started');
  });

  it('mantiene attivo il timer Metcon al cambio tab (unmount) e richiede conferma al Reset solo dopo progresso reale', () => {
    let workoutRef: ReturnType<typeof useWorkout> | null = null;

    const Harness: React.FC = () => {
      const workout = useWorkout();
      workoutRef = workout;
      return (
        <div>
          <button
            type="button"
            onClick={() =>
              workout.startMetconWorkout(
                makeMetconTemplate({
                  title: 'AMRAP Tab Test',
                  type: 'amrap',
                  timeCapSec: 300,
                  targetRounds: undefined,
                  emomIntervalSec: undefined,
                }),
                'Tab Switch & Reset'
              )
            }
          >
            Start Test
          </button>
          {workout.activeSession && <ActiveWorkoutView />}
        </div>
      );
    };

    renderWithProviders(<Harness />);
    fireEvent.click(screen.getByText('Start Test'));

    // Reset prima di qualsiasi lavoro: immediato e resta planned
    fireEvent.click(screen.getByTitle('Azzera timer'));
    expect(screen.queryByText('Conferma azzeramento')).not.toBeInTheDocument();
    expect(workoutRef!.activeSession?.metconLog?.executionStatus).toBe('planned');

    // Avvia timer, fai passare 30s poi cambia tab su Cardio (smonta MetconSection)
    fireEvent.click(screen.getByText('Avvia AMRAP'));
    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    fireEvent.click(screen.getAllByText('Cardio')[0]);

    // U.4-C Area B: al cambio tab il timer NON viene messo in pausa e continua a girare in background
    expect(workoutRef!.activeSession?.metconLog?.activeTimerStartedAt).toBeDefined();
    expect(workoutRef!.activeSession?.metconLog?.executionStatus).toBe('started');

    // Mentre siamo su Cardio trascorrono altri 15s: al ritorno su Metcon il timer mostra 00:45 (o 04:15 remaining su 05:00)
    act(() => {
      vi.advanceTimersByTime(15_000);
    });

    // Torna su Metcon: il timer è avanzato in modo continuo e il Reset chiede conferma esplicita
    fireEvent.click(screen.getByText('Metcon'));
    expect(screen.getByText('Pausa')).toBeInTheDocument();
    expect(screen.getByText('4:15')).toBeInTheDocument();

    fireEvent.click(screen.getByTitle('Azzera timer'));
    expect(screen.getByText('Conferma azzeramento')).toBeInTheDocument();

    // Annulla preserva il progresso e lo stato started
    fireEvent.click(screen.getByText('Annulla'));
    expect(workoutRef!.activeSession?.metconLog?.executionStatus).toBe('started');
    expect(workoutRef!.activeSession?.metconLog?.activeTimerStartedAt).toBeDefined();

    // Conferma azzeramento riporta a planned con elapsed 0 e ferma il timer
    fireEvent.click(screen.getByTitle('Azzera timer'));
    fireEvent.click(screen.getByText('Conferma azzeramento'));
    expect(workoutRef!.activeSession?.metconLog?.elapsedTimeSec).toBe(0);
    expect(workoutRef!.activeSession?.metconLog?.activeTimerStartedAt).toBeUndefined();
    expect(workoutRef!.activeSession?.metconLog?.executionStatus).toBe('planned');
  });

  it('mantiene planned il Cardio del Venerdì al cambio attrezzatura/note e lo completa solo con "Segna svolta"; aggiorna badge tab', () => {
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
          {workout.activeSession && <ActiveWorkoutView />}
        </div>
      );
    };

    renderWithProviders(<Harness />);
    fireEvent.click(screen.getByText('Start Venerdì'));

    fireEvent.click(screen.getByText('Cardio'));
    // Cambia attrezzo e sensazioni sul cardio pianificato -> deve restare 'planned'
    const select = screen.getByRole('combobox');
    fireEvent.change(select, { target: { value: 'air_bike' } });
    fireEvent.change(screen.getByPlaceholderText('Passo medio / sensazioni cardio...'), {
      target: { value: 'Nota test' },
    });

    expect(workoutRef!.activeSession?.cardioLog?.executionStatus).toBe('planned');
    expect(screen.getByText('Pianificato')).toBeInTheDocument();

    // Salva senza segnarlo svolto -> cardioLog omesso da sessionLogs e routine invariata
    fireEvent.click(screen.getByTitle('Termina e salva allenamento'));
    fireEvent.click(screen.getByText('Conferma e Salva'));
    expect(workoutRef!.sessionLogs[0].cardioLog).toBeUndefined();
    expect(workoutRef!.routines.find(r => r.dayKey === 'ven')?.cardio?.equipment).toBe('vogatore');

    // Riapri Venerdì, clicca esplicitamente "Segna svolta" -> diventa 'completed' con icona check
    fireEvent.click(screen.getByText('Start Venerdì'));
    fireEvent.click(screen.getByText('Cardio'));
    fireEvent.click(screen.getByText('Segna svolta'));
    expect(workoutRef!.activeSession?.cardioLog?.executionStatus).toBe('completed');
    expect(screen.getByText('Completato')).toBeInTheDocument();

    fireEvent.click(screen.getByTitle('Termina e salva allenamento'));
    fireEvent.click(screen.getByText('Conferma e Salva'));
    expect(workoutRef!.sessionLogs[0].cardioLog?.executionStatus).toBe('completed');
  });

  it('isola i campioni HR per blocco Cardio live in ActiveWorkoutView escludendo pre-cardio, pausa, post-cardio e blocchi precedenti', async () => {
    const dev = createMockBleDevice();
    installBluetoothMock([dev]);
    let workoutRef: ReturnType<typeof useWorkout> | null = null;
    let latestLogs: WorkoutSessionLog[] = [];

    const Harness: React.FC = () => {
      const workout = useWorkout();
      const hr = useHeartRate();
      workoutRef = workout;
      latestLogs = workout.sessionLogs;
      return (
        <div>
          <button
            type="button"
            onClick={() => workout.startEmptyWorkout('Hybrid Cardio Isolation')}
          >
            Start Custom
          </button>
          <button type="button" onClick={() => void hr.connect(false)}>
            Connect BLE
          </button>
          {workout.activeSession && <ActiveWorkoutView />}
        </div>
      );
    };

    renderWithProviders(<Harness />);
    fireEvent.click(screen.getByText('Start Custom'));
    await act(async () => {
      fireEvent.click(screen.getByText('Connect BLE'));
    });

    // Fase pre-cardio (es. attesa o riscaldamento @ 95 BPM)
    act(() => {
      dev.emitHr(95);
      for (let i = 0; i < 6; i++) {
        vi.advanceTimersByTime(5_000);
        dev.emitHr(95);
      }
    });

    // Entra in Cardio e avvia blocco live #1 (tutti i campioni a 135 BPM)
    fireEvent.click(screen.getAllByText('Cardio')[0]);
    fireEvent.click(screen.getByText('Inizia nuova rilevazione'));
    fireEvent.click(screen.getByText(/Avvia Rilevazione \(/));
    expect(screen.getByText('Cardio · Live')).toBeInTheDocument();

    act(() => {
      dev.emitHr(135);
      for (let i = 0; i < 6; i++) {
        vi.advanceTimersByTime(5_000);
        dev.emitHr(135);
      }
    });

    // Salva parziale blocco #1 -> Cardio · In corso
    fireEvent.click(screen.getByText('Salva Parziale & Chiudi'));
    expect(screen.getByText('Cardio · In corso')).toBeInTheDocument();
    const block1Kcal = workoutRef!.activeSession?.cardioLog?.caloriesKcal || 0;
    expect(block1Kcal).toBeGreaterThan(0);

    // Pausa fuori cardio con FC bassa @ 90 BPM
    act(() => {
      for (let i = 0; i < 6; i++) {
        vi.advanceTimersByTime(5_000);
        dev.emitHr(90);
      }
    });

    // Avvia blocco live #2 sullo stesso Cardio con target 5 min (30s attivi @ 170 BPM + 30s pausa @ 85 BPM + 30s attivi @ 170 BPM)
    fireEvent.change(screen.getByLabelText('Tempo cardio in minuti'), {
      target: { value: '5' },
    });
    fireEvent.click(screen.getByText(/Avvia rilevazione live/));
    act(() => {
      dev.emitHr(170);
      for (let i = 0; i < 6; i++) {
        vi.advanceTimersByTime(5_000);
        dev.emitHr(170);
      }
    });

    fireEvent.click(screen.getByText('Pausa'));
    act(() => {
      for (let i = 0; i < 6; i++) {
        vi.advanceTimersByTime(5_000);
        dev.emitHr(85);
      }
    });

    fireEvent.click(screen.getByText('Riprendi'));
    act(() => {
      dev.emitHr(170);
      for (let i = 0; i < 6; i++) {
        vi.advanceTimersByTime(5_000);
        dev.emitHr(170);
      }
    });

    // Finalizza blocco #2 con Salva Parziale & Chiudi, poi campioni post-cardio @ 90 BPM prima del Termina finale
    fireEvent.click(screen.getByText('Salva Parziale & Chiudi'));
    const block2Kcal = workoutRef!.activeSession?.cardioLog?.caloriesKcal || 0;
    expect(block2Kcal).toBeGreaterThan(block1Kcal * 1.5);

    act(() => {
      for (let i = 0; i < 6; i++) {
        vi.advanceTimersByTime(5_000);
        dev.emitHr(90);
      }
    });

    fireEvent.click(screen.getByTitle('Termina e salva allenamento'));
    fireEvent.click(screen.getByText('Conferma e Salva'));

    expect(latestLogs[0].cardioLog?.caloriesKcal).toBe(block2Kcal);
    expect(latestLogs[0].estimatedCaloriesKcal).toBe(block2Kcal);
    expect(latestLogs[0].calorieSource).toBe('heart_rate');
  });

  it('preserva lo stato di MetconWorkspaceModal su un For Time completato e gestisce startMetconWorkout parziale/non avviato', () => {
    let workoutRef: ReturnType<typeof useWorkout> | null = null;

    const ModalHarness: React.FC = () => {
      const workout = useWorkout();
      workoutRef = workout;
      const [isOpen, setIsOpen] = useState(true);
      const [current, setCurrent] = useState<MetconResultLog>(
        makeMetconTemplate({
          title: 'For Time Originale',
          type: 'for_time',
          roundsCompleted: 3,
          targetRounds: 3,
          elapsedTimeSec: 180,
          finishedBeforeCap: true,
          executionStatus: 'completed',
        })
      );
      const activeSessionFixture: WorkoutSessionLog = {
        id: 'sess_c11_ft',
        routineId: 'routine_c11',
        routineTitle: 'Seduta C11',
        date: '2026-10-30',
        startTime: BASE_TIME,
        durationSec: 0,
        completed: false,
        exerciseLogs: [],
        metconLog: current,
        totalActualRestSec: 0,
        averageRestSec: 0,
        restPeriods: []
      };

      return (
        <div>
          <MetconWorkspaceModal
            isOpen={isOpen}
            contextMode="executed"
            session={activeSessionFixture}
            existingMetcon={current}
            initialTab="edit"
            onClose={() => setIsOpen(false)}
            onUpdateActiveSessionMetcon={updated => {
              setCurrent(updated);
              setIsOpen(false);
            }}
          />
          <div data-testid="status">{current.executionStatus}</div>
          <div data-testid="finished">{String(current.finishedBeforeCap)}</div>
          <div data-testid="elapsed">{current.elapsedTimeSec}</div>
          <button
            type="button"
            onClick={() =>
              workout.startMetconWorkout({
                title: 'For Time Parziale',
                type: 'for_time',
                movements: [{ name: 'Thruster', repsOrDist: '10' }],
                roundsCompleted: 1,
                partialReps: 0,
                elapsedTimeSec: 90,
                targetRounds: 5,
                sensations: '',
              })
            }
          >
            Launch Partial Metcon
          </button>
          <button
            type="button"
            onClick={() =>
              workout.startMetconWorkout({
                title: 'AMRAP Planned',
                type: 'amrap',
                movements: [{ name: 'Burpee', repsOrDist: '10' }],
                roundsCompleted: 0,
                partialReps: 0,
                elapsedTimeSec: 0,
                timeCapSec: 480,
                sensations: '',
              })
            }
          >
            Launch Unstarted Metcon
          </button>
          <button type="button" onClick={() => setIsOpen(true)}>
            Reopen Modal
          </button>
        </div>
      );
    };

    renderWithProviders(<ModalHarness />);

    // 1. Cambia solo titolo su For Time completato -> finishedBeforeCap & completed preservati
    const titleInput = screen.getByTestId('workspace-editor-title');
    fireEvent.change(titleInput, { target: { value: 'For Time Rinominato' } });
    fireEvent.click(screen.getByRole('button', { name: 'Applica alla sessione' }));

    expect(screen.getByTestId('status').textContent).toBe('completed');
    expect(screen.getByTestId('finished').textContent).toBe('true');
    expect(screen.getByTestId('elapsed').textContent).toBe('180');

    // 2. Riapri modale e alza targetRounds da 3 a 5 (roundsCompleted è 3) -> passa a 'started'
    fireEvent.click(screen.getByText('Reopen Modal'));
    const roundsInput = screen.getByLabelText('Giri target For Time');
    fireEvent.change(roundsInput, { target: { value: '5' } });
    fireEvent.blur(roundsInput);
    fireEvent.click(screen.getByRole('button', { name: 'Applica alla sessione' }));
    expect(screen.getByTestId('status').textContent).toBe('started');
    expect(screen.getByTestId('finished').textContent).toBe('false');

    // 3. startMetconWorkout parziale -> 'started' (non 'completed')
    fireEvent.click(screen.getByText('Launch Partial Metcon'));
    expect(workoutRef!.activeSession?.metconLog?.executionStatus).toBe('started');

    // 4. startMetconWorkout non avviato -> 'planned'
    fireEvent.click(screen.getByText('Launch Unstarted Metcon'));
    expect(workoutRef!.activeSession?.metconLog?.executionStatus).toBe('planned');
  });

  it('mantiene coerenti cardioLog.caloriesKcal, estimatedCaloriesKcal e calorieSource dopo Salva Parziale & Chiudi + reload completo pagina + Termina', async () => {
    const devBeforeReload = createMockBleDevice('Garmin HRM');
    installBluetoothMock([devBeforeReload]);
    let workoutRef: ReturnType<typeof useWorkout> | null = null;
    let latestLogs: WorkoutSessionLog[] = [];

    const Harness: React.FC = () => {
      const workout = useWorkout();
      const hr = useHeartRate();
      workoutRef = workout;
      latestLogs = workout.sessionLogs;
      return (
        <div>
          <button
            type="button"
            onClick={() => workout.startEmptyWorkout('Cardio Reload Persistence')}
          >
            Start Custom
          </button>
          <button type="button" onClick={() => void hr.connect(false)}>
            Connect BLE
          </button>
          <button
            type="button"
            onClick={() =>
              workout.finishWorkout({
                connectedDeviceName: 'Garmin HRM',
                avgBpm: 80,
                maxBpm: 95,
                minBpm: 76,
                samples: [
                  { timestamp: BASE_TIME + 1_000, bpm: 80, workoutSecond: 1 },
                  { timestamp: BASE_TIME + 120_000, bpm: 80, workoutSecond: 120 },
                ],
                isSimulated: false,
              })
            }
          >
            Direct Finish With Low HR
          </button>
          {workout.activeSession && <ActiveWorkoutView />}
        </div>
      );
    };

    renderWithProviders(<Harness />);
    fireEvent.click(screen.getByText('Start Custom'));
    await act(async () => {
      fireEvent.click(screen.getByText('Connect BLE'));
    });

    // Campioni pre-cardio a FC bassa (88 BPM)
    act(() => {
      devBeforeReload.emitHr(88);
      for (let i = 0; i < 6; i++) {
        vi.advanceTimersByTime(5_000);
        devBeforeReload.emitHr(88);
      }
    });

    // Avvia cardio live, emetti FC alta (168 BPM), pausa con FC 82 BPM, riprendi con FC 168 BPM
    fireEvent.click(screen.getAllByText('Cardio')[0]);
    fireEvent.click(screen.getByText('Inizia nuova rilevazione'));
    fireEvent.click(screen.getByText(/Avvia Rilevazione \(/));

    act(() => {
      devBeforeReload.emitHr(168);
      for (let i = 0; i < 12; i++) {
        vi.advanceTimersByTime(5_000);
        devBeforeReload.emitHr(168);
      }
    });

    fireEvent.click(screen.getByText('Pausa'));
    act(() => {
      for (let i = 0; i < 12; i++) {
        vi.advanceTimersByTime(5_000);
        devBeforeReload.emitHr(82);
      }
    });

    fireEvent.click(screen.getByText('Riprendi'));
    act(() => {
      devBeforeReload.emitHr(168);
      for (let i = 0; i < 12; i++) {
        vi.advanceTimersByTime(5_000);
        devBeforeReload.emitHr(168);
      }
    });

    // Salva Parziale & Chiudi -> blocca il risultato isolato
    fireEvent.click(screen.getByText('Salva Parziale & Chiudi'));
    const isolatedCardioKcal = workoutRef!.activeSession?.cardioLog?.caloriesKcal || 0;
    expect(isolatedCardioKcal).toBeGreaterThan(0);
    expect(screen.getByText(`~${isolatedCardioKcal} kcal`)).toBeInTheDocument();

    // Verifica persistenza in localStorage prima del reload
    const rawSavedActive = window.localStorage.getItem(STORAGE_KEYS.ACTIVE_SESSION);
    expect(rawSavedActive).toBeTruthy();
    const persistedBeforeReload = JSON.parse(rawSavedActive!) as WorkoutSessionLog;
    expect(persistedBeforeReload.cardioLog?.caloriesKcal).toBe(isolatedCardioKcal);
    expect(persistedBeforeReload.estimatedCaloriesKcal).toBe(isolatedCardioKcal);
    expect(persistedBeforeReload.calorieSource).toBe('heart_rate');
    expect(persistedBeforeReload.cardioLiveState).toBeUndefined();

    // Simula reload completo della pagina (unmount totale dei provider, perdita stato locale React)
    cleanup();
    const devAfterReload = createMockBleDevice('Garmin HRM');
    installBluetoothMock([devAfterReload]);

    renderWithProviders(<Harness />);
    expect(workoutRef!.activeSession).not.toBeNull();
    expect(screen.getByText(`~${isolatedCardioKcal} kcal`)).toBeInTheDocument();

    // Riconnette BLE dopo reload ed emette campioni FC esterni bassi (80 BPM) per 60s
    await act(async () => {
      fireEvent.click(screen.getByText('Connect BLE'));
    });
    act(() => {
      devAfterReload.emitHr(80);
      for (let i = 0; i < 12; i++) {
        vi.advanceTimersByTime(5_000);
        devAfterReload.emitHr(80);
      }
    });

    // Anche con nuovi campioni HR post-reload, la stima visualizzata resta quella isolata del cardio
    expect(screen.getByText(`~${isolatedCardioKcal} kcal`)).toBeInTheDocument();

    // Finalizza tramite UI Termina -> Conferma e Salva
    fireEvent.click(screen.getByTitle('Termina e salva allenamento'));
    expect(screen.getByText(`~${isolatedCardioKcal} kcal stimate`)).toBeInTheDocument();
    fireEvent.click(screen.getByText('Conferma e Salva'));

    expect(latestLogs).toHaveLength(1);
    expect(latestLogs[0].cardioLog?.caloriesKcal).toBe(isolatedCardioKcal);
    expect(latestLogs[0].estimatedCaloriesKcal).toBe(isolatedCardioKcal);
    expect(latestLogs[0].calorieSource).toBe('heart_rate');
    expect((latestLogs[0].heartRateData?.samples.length || 0) > 0).toBe(true);

    // Verifica anche percorso programmatico finishWorkout dopo reload (senza sessionOverrides UI)
    window.localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION, rawSavedActive!);
    cleanup();
    renderWithProviders(<Harness />);
    fireEvent.click(screen.getByText('Direct Finish With Low HR'));
    expect(latestLogs[0].cardioLog?.caloriesKcal).toBe(isolatedCardioKcal);
    expect(latestLogs[0].estimatedCaloriesKcal).toBe(isolatedCardioKcal);
    expect(latestLogs[0].calorieSource).toBe('heart_rate');

    // Se dopo il reload viene anche svolta forza (serie completata), il totale include forza + cardio isolato
    window.localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION, rawSavedActive!);
    cleanup();
    renderWithProviders(<Harness />);
    act(() => {
      workoutRef!.updateActiveSession(prev => ({
        ...prev,
        exerciseLogs: [
          {
            variantId: 'var-bench',
            variantName: 'Panca Piana',
            isFondamentale: true,
            isStandalone: true,
            sets: [
              {
                setNumber: 1,
                targetWeight: 80,
                targetReps: 8,
                actualWeight: 80,
                actualReps: 8,
                completed: true,
              },
              {
                setNumber: 2,
                targetWeight: 80,
                targetReps: 8,
                actualWeight: 80,
                actualReps: 8,
                completed: true,
              },
            ],
          },
        ],
      }));
    });
    fireEvent.click(screen.getByTitle('Termina e salva allenamento'));
    fireEvent.click(screen.getByText('Conferma e Salva'));
    expect(latestLogs[0].cardioLog?.caloriesKcal).toBe(isolatedCardioKcal);
    expect(latestLogs[0].estimatedCaloriesKcal).toBeGreaterThan(isolatedCardioKcal);
  });

  it('preserva compatibilità con sessioni attive e storico legacy privi di executionStatus/estimatedCaloriesKcal/calorieSource', () => {
    const legacyHistory: WorkoutSessionLog[] = [
      {
        id: 'legacy-hist-1',
        routineId: 'ven',
        routineTitle: 'Venerdì Legacy',
        date: '2026-10-01',
        startTime: BASE_TIME - 86_400_000,
        endTime: BASE_TIME - 84_600_000,
        durationSec: 1800,
        completed: true,
        exerciseLogs: [],
        cardioLog: {
          equipment: 'tapis_roulant',
          durationMin: 20,
          caloriesKcal: 180,
          sensations: 'Legacy session',
        },
        totalActualRestSec: 0,
        averageRestSec: 0,
        restPeriods: [],
      },
    ];
    const legacyActiveSession: WorkoutSessionLog = {
      id: 'legacy-active-1',
      routineId: 'custom_empty_session',
      routineTitle: 'Cardio Legacy Attivo',
      date: '2026-10-02',
      startTime: BASE_TIME - 600_000,
      durationSec: 0,
      completed: false,
      exerciseLogs: [],
      cardioLog: {
        equipment: 'vogatore',
        durationMin: 15,
        caloriesKcal: 120,
        sensations: 'Senza executionStatus',
      },
      totalActualRestSec: 0,
      averageRestSec: 0,
      restPeriods: [],
    };
    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify(legacyHistory));
    window.localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION, JSON.stringify(legacyActiveSession));

    let latestLogs: WorkoutSessionLog[] = [];
    const LegacyHarness: React.FC = () => {
      const workout = useWorkout();
      latestLogs = workout.sessionLogs;
      return <div>{workout.activeSession && <ActiveWorkoutView />}</div>;
    };

    renderWithProviders(<LegacyHarness />);
    expect(screen.getByText('~120 kcal')).toBeInTheDocument();

    fireEvent.click(screen.getByTitle('Termina e salva allenamento'));
    fireEvent.click(screen.getByText('Conferma e Salva'));

    expect(latestLogs).toHaveLength(2);
    expect(latestLogs[0].cardioLog?.caloriesKcal).toBe(120);
    expect(latestLogs[0].estimatedCaloriesKcal).toBe(120);
    expect(latestLogs[0].calorieSource).toBe('exercises');
    expect(latestLogs[1].id).toBe('legacy-hist-1');
    expect(latestLogs[1].cardioLog?.caloriesKcal).toBe(180);
  });
});
