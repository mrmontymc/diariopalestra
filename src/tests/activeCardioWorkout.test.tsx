// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '../context/ThemeContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { HeartRateProvider, useHeartRate } from '../context/HeartRateContext';
import { ActiveCardioWorkoutView } from '../components/ActiveCardioWorkoutView';
import {
  DEFAULT_USER_PROFILE,
  calculateCardioCalories,
  calculateSessionCalories,
} from '../utils/calorieCalculator';
import type { WorkoutSessionLog } from '../types/workout';

const BASE_TIME = 1_730_000_000_000;

type HrNotifyHandler = (event: { target: { value: DataView } }) => void;

function makeHrMeasurementDataView(bpm: number): DataView {
  const buf = new ArrayBuffer(2);
  const view = new DataView(buf);
  view.setUint8(0, 0x00);
  view.setUint8(1, bpm);
  return view;
}

function createMockBleDevice(name = 'Polar H10') {
  const hrListeners = new Set<HrNotifyHandler>();
  const disconnectListeners = new Set<() => void>();
  let connected = false;

  const characteristic: {
    value: DataView | null;
    startNotifications: ReturnType<typeof vi.fn>;
    stopNotifications: ReturnType<typeof vi.fn>;
    addEventListener: ReturnType<typeof vi.fn>;
    removeEventListener: ReturnType<typeof vi.fn>;
  } = {
    value: null,
    startNotifications: vi.fn(async () => undefined),
    stopNotifications: vi.fn(async () => undefined),
    addEventListener: vi.fn((type: string, cb: HrNotifyHandler) => {
      if (type === 'characteristicvaluechanged') hrListeners.add(cb);
    }),
    removeEventListener: vi.fn((type: string, cb: HrNotifyHandler) => {
      if (type === 'characteristicvaluechanged') hrListeners.delete(cb);
    }),
  };

  const service = {
    getCharacteristic: vi.fn(async () => characteristic),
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
    getPrimaryService: vi.fn(async () => service),
  };

  const device = {
    id: 'mock-cardio-ble',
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
      const dataView = makeHrMeasurementDataView(bpm);
      characteristic.value = dataView;
      hrListeners.forEach(cb => cb({ target: characteristic as unknown as { value: DataView } }));
    },
  };
}

function installBluetoothMock(devices: ReturnType<typeof createMockBleDevice>[]) {
  const bluetooth = {
    requestDevice: vi.fn(async () => devices[0].device),
    getDevices: vi.fn(async () => devices.map(d => d.device)),
  };
  Object.defineProperty(navigator, 'bluetooth', {
    configurable: true,
    value: bluetooth,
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

describe('ActiveCardioWorkoutView — coerenza motore calorico e sorgenti HR/MET', () => {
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

  it('usa fallback MET (source: exercises) con 0 o 1 solo campione BLE e coincide con calculateSessionCalories', async () => {
    const dev = createMockBleDevice();
    installBluetoothMock([dev]);

    let latestLogs: WorkoutSessionLog[] = [];
    const Harness: React.FC = () => {
      const workout = useWorkout();
      const hr = useHeartRate();
      latestLogs = workout.sessionLogs;
      return (
        <div>
          <button
            type="button"
            onClick={() =>
              workout.startCardioWorkout({
                activity: 'vogatore',
                activityLabel: 'Vogatore',
                mode: 'steady',
                targetDurationMin: 20,
              })
            }
          >
            Start Cardio
          </button>
          <button type="button" onClick={() => void hr.connect(false)}>
            Connect BLE
          </button>
          <ActiveCardioWorkoutView />
        </div>
      );
    };

    renderWithProviders(<Harness />);
    fireEvent.click(screen.getByText('Start Cardio'));

    await act(async () => {
      fireEvent.click(screen.getByText('Connect BLE'));
    });

    // Un solo campione HR a 165 BPM non deve imputare 120s di Keytel
    act(() => {
      dev.emitHr(165);
      vi.advanceTimersByTime(120_000);
    });

    const expectedMetKcal = calculateCardioCalories(120, undefined, 'vogatore', DEFAULT_USER_PROFILE);
    expect(screen.getByText(`${expectedMetKcal} kcal`)).toBeInTheDocument();

    fireEvent.click(screen.getByText('Termina'));
    fireEvent.click(screen.getByText('Salva & Chiudi'));

    expect(latestLogs).toHaveLength(1);
    expect(latestLogs[0].calorieSource).toBe('exercises');
    expect(latestLogs[0].estimatedCaloriesKcal).toBe(expectedMetKcal);
    expect(latestLogs[0].cardioLog?.caloriesKcal).toBe(expectedMetKcal);
    expect(latestLogs[0].cardioLog?.executionStatus).toBe('started');
  });

  it('marca "completed" steady al target e intervalli all\'ultimo giro rest 0 (via timer e Salta fase)', async () => {
    let latestLogs: WorkoutSessionLog[] = [];
    const Harness: React.FC = () => {
      const workout = useWorkout();
      latestLogs = workout.sessionLogs;
      return (
        <div>
          <button
            type="button"
            onClick={() =>
              workout.startCardioWorkout({
                activity: 'vogatore',
                activityLabel: 'Vogatore',
                mode: 'steady',
                targetDurationMin: 1,
              })
            }
          >
            Start Steady 1m
          </button>
          <button
            type="button"
            onClick={() =>
              workout.startCardioWorkout({
                activity: 'air_bike',
                activityLabel: 'Air Bike',
                mode: 'intervals',
                targetDurationMin: 1,
                intervals: { rounds: 2, workSec: 10, restSec: 5 },
              })
            }
          >
            Start Intervals 2x10/5
          </button>
          <ActiveCardioWorkoutView />
        </div>
      );
    };

    renderWithProviders(<Harness />);

    // 1. Steady che raggiunge il target di 60s -> completed
    fireEvent.click(screen.getByText('Start Steady 1m'));
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    fireEvent.click(screen.getByText('Termina'));
    fireEvent.click(screen.getByText('Salva & Chiudi'));
    expect(latestLogs[0].cardioLog?.executionStatus).toBe('completed');

    // 2. Intervalli interrotti a metà (solo 10s su 2 giri 10/5) -> started
    fireEvent.click(screen.getByText('Start Intervals 2x10/5'));
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    fireEvent.click(screen.getByText('Termina'));
    fireEvent.click(screen.getByText('Salva & Chiudi'));
    expect(latestLogs[0].cardioLog?.executionStatus).toBe('started');

    // 3. Intervalli completati fino all'ultimo giro rest 0 con Salta fase -> completed
    fireEvent.click(screen.getByText('Start Intervals 2x10/5'));
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    // Salta G1 work -> G1 rest -> G2 work -> G2 rest -> rest 0 (fine)
    fireEvent.click(screen.getByText('Salta'));
    fireEvent.click(screen.getByText('Salta'));
    fireEvent.click(screen.getByText('Salta'));
    fireEvent.click(screen.getByText('Salta'));
    fireEvent.click(screen.getByText('Termina'));
    fireEvent.click(screen.getByText('Salva & Chiudi'));
    expect(latestLogs[0].cardioLog?.executionStatus).toBe('completed');
  });

  it('azzera le calorie su cardio standalone saltato (elapsed 0) anche con fascia BLE connessa', async () => {
    const dev = createMockBleDevice();
    installBluetoothMock([dev]);

    let latestLogs: WorkoutSessionLog[] = [];
    const Harness: React.FC = () => {
      const workout = useWorkout();
      const hr = useHeartRate();
      latestLogs = workout.sessionLogs;
      return (
        <div>
          <button
            type="button"
            onClick={() =>
              workout.startCardioWorkout({
                activity: 'vogatore',
                activityLabel: 'Vogatore',
                mode: 'steady',
                targetDurationMin: 20,
              })
            }
          >
            Start Cardio
          </button>
          <button type="button" onClick={() => void hr.connect(false)}>
            Connect BLE
          </button>
          <ActiveCardioWorkoutView />
        </div>
      );
    };

    renderWithProviders(<Harness />);
    fireEvent.click(screen.getByText('Start Cardio'));
    await act(async () => {
      fireEvent.click(screen.getByText('Connect BLE'));
    });

    // Metti in pausa subito a t=0 mentre arrivano campioni BLE
    fireEvent.click(screen.getByTitle('Metti in pausa'));
    act(() => {
      dev.emitHr(155);
      vi.advanceTimersByTime(5_000);
      dev.emitHr(155);
      vi.advanceTimersByTime(5_000);
      dev.emitHr(155);
    });

    fireEvent.click(screen.getByText('Termina'));
    fireEvent.click(screen.getByText('Salva & Chiudi'));

    expect(latestLogs).toHaveLength(1);
    expect(latestLogs[0].cardioLog).toBeUndefined();
    expect(latestLogs[0].estimatedCaloriesKcal).toBe(0);
    expect(latestLogs[0].calorieSource).toBe('exercises');
    expect(latestLogs[0].heartRateData?.samples.length).toBeGreaterThanOrEqual(3);
  });

  it('esclude i campioni BLE emessi durante la pausa dal calcolo calorie della seduta cardio standalone', async () => {
    const dev = createMockBleDevice();
    installBluetoothMock([dev]);

    let latestLogs: WorkoutSessionLog[] = [];
    const Harness: React.FC = () => {
      const workout = useWorkout();
      const hr = useHeartRate();
      latestLogs = workout.sessionLogs;
      return (
        <div>
          <button
            type="button"
            onClick={() =>
              workout.startCardioWorkout({
                activity: 'vogatore',
                activityLabel: 'Vogatore',
                mode: 'steady',
                targetDurationMin: 20,
              })
            }
          >
            Start Cardio
          </button>
          <button type="button" onClick={() => void hr.connect(false)}>
            Connect BLE
          </button>
          <ActiveCardioWorkoutView />
        </div>
      );
    };

    renderWithProviders(<Harness />);
    fireEvent.click(screen.getByText('Start Cardio'));
    await act(async () => {
      fireEvent.click(screen.getByText('Connect BLE'));
    });

    // 30s attivi @ 165 BPM
    act(() => {
      dev.emitHr(165);
      for (let i = 0; i < 6; i++) {
        vi.advanceTimersByTime(5_000);
        dev.emitHr(165);
      }
    });

    // Pausa 40s con campioni lenti @ 80 BPM (devono essere esclusi!)
    fireEvent.click(screen.getByTitle('Metti in pausa'));
    act(() => {
      for (let i = 0; i < 7; i++) {
        vi.advanceTimersByTime(5_000);
        dev.emitHr(80);
      }
      vi.advanceTimersByTime(5_000);
    });

    // Ripresa e altri 30s attivi @ 165 BPM
    fireEvent.click(screen.getByTitle('Riprendi'));
    act(() => {
      dev.emitHr(165);
      for (let i = 0; i < 6; i++) {
        vi.advanceTimersByTime(5_000);
        dev.emitHr(165);
      }
    });

    fireEvent.click(screen.getByText('Termina'));
    fireEvent.click(screen.getByText('Salva & Chiudi'));

    // Totale lavoro attivo: 60s @ 165 BPM -> 0 campioni da 80 BPM inclusi
    const pure60sAt165 = calculateCardioCalories(60, 165, 'vogatore', DEFAULT_USER_PROFILE);
    expect(latestLogs[0].cardioLog?.caloriesKcal).toBe(pure60sAt165);
    expect(latestLogs[0].estimatedCaloriesKcal).toBe(pure60sAt165);
  });

  it('classifica source "hybrid" con copertura HR parziale e "heart_rate" con copertura >= 80%', async () => {
    const dev = createMockBleDevice();
    installBluetoothMock([dev]);

    let latestLogs: WorkoutSessionLog[] = [];
    const Harness: React.FC = () => {
      const workout = useWorkout();
      const hr = useHeartRate();
      latestLogs = workout.sessionLogs;
      return (
        <div>
          <button
            type="button"
            onClick={() =>
              workout.startCardioWorkout({
                activity: 'vogatore',
                activityLabel: 'Vogatore',
                mode: 'steady',
                targetDurationMin: 20,
              })
            }
          >
            Start Cardio
          </button>
          <button type="button" onClick={() => void hr.connect(false)}>
            Connect BLE
          </button>
          <ActiveCardioWorkoutView />
        </div>
      );
    };

    renderWithProviders(<Harness />);

    // Scenario A: 120s totali con soli 20s coperti da BLE (5 campioni ogni 5s) -> hybrid
    fireEvent.click(screen.getByText('Start Cardio'));
    await act(async () => {
      fireEvent.click(screen.getByText('Connect BLE'));
    });

    act(() => {
      dev.emitHr(150);
      for (let i = 0; i < 4; i++) {
        vi.advanceTimersByTime(5_000);
        dev.emitHr(150);
      }
      vi.advanceTimersByTime(100_000);
    });

    fireEvent.click(screen.getByText('Termina'));
    fireEvent.click(screen.getByText('Salva & Chiudi'));

    const partialSaved = latestLogs[0];
    expect(partialSaved.calorieSource).toBe('hybrid');
    const sharedPartial = calculateSessionCalories(partialSaved, [], DEFAULT_USER_PROFILE);
    expect(partialSaved.estimatedCaloriesKcal).toBe(sharedPartial.totalKcal);

    // Scenario B: 60s con campioni ogni 5s dall'inizio alla fine (copertura 100%) -> heart_rate
    fireEvent.click(screen.getByText('Start Cardio'));
    act(() => {
      dev.emitHr(148);
      for (let i = 0; i < 12; i++) {
        vi.advanceTimersByTime(5_000);
        dev.emitHr(148);
      }
    });

    fireEvent.click(screen.getByText('Termina'));
    fireEvent.click(screen.getByText('Salva & Chiudi'));

    const fullSaved = latestLogs[0];
    expect(fullSaved.calorieSource).toBe('heart_rate');
    const sharedFull = calculateSessionCalories(fullSaved, [], DEFAULT_USER_PROFILE);
    expect(fullSaved.estimatedCaloriesKcal).toBe(sharedFull.totalKcal);
  });
});
