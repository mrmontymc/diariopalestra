// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../context/ThemeContext';
import { HeartRateProvider, useHeartRate } from '../context/HeartRateContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { ActiveCardioWorkoutView } from '../components/ActiveCardioWorkoutView';
import { WorkoutCardioSection } from '../components/WorkoutCardioSection';
import { WorkoutHistoryView } from '../components/WorkoutHistoryView';
import {
  BACKUP_SCHEMA_VERSION,
  createBackupExport,
  validateAndParseBackup,
} from '../utils/backupService';
import { generateWorkoutStatisticsPdf } from '../utils/pdfExport';
import { STORAGE_KEYS } from '../utils/storagePersistence';
import type { WorkoutSessionLog } from '../types/workout';

const jsPdfMocks = vi.hoisted(() => ({
  textCalls: [] as string[],
}));

vi.mock('jspdf', () => {
  class MockJsPdf {
    internal = {
      pageSize: { getWidth: () => 210, getHeight: () => 297 },
      pages: [],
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
        jsPdfMocks.textCalls.push(content.join(' '));
      } else {
        jsPdfMocks.textCalls.push(String(content));
      }
    });
    addPage = vi.fn();
    addImage = vi.fn();
    getNumberOfPages = vi.fn(() => 1);
    setPage = vi.fn();
    save = vi.fn();
  }
  return { jsPDF: MockJsPdf };
});

interface MockCharacteristicControl {
  characteristic: BluetoothRemoteGATTCharacteristic;
  emitHr: (bpm: number) => void;
  getListenerCount: (type: string) => number;
  stopNotificationsMock: ReturnType<typeof vi.fn>;
}

interface MockDeviceControl {
  device: BluetoothDevice;
  charControl: MockCharacteristicControl;
  disconnectFromGatt: () => void;
  getDeviceListenerCount: (type: string) => number;
  gattDisconnectMock: ReturnType<typeof vi.fn>;
}

function createHrDataView(bpm: number): DataView {
  const buffer = new ArrayBuffer(2);
  const view = new DataView(buffer);
  view.setUint8(0, 0x00); // 8-bit HR flag
  view.setUint8(1, bpm);
  return view;
}

function createMockBleDevice(name = 'Polar H10'): MockDeviceControl {
  const charListeners = new Map<string, Set<EventListener>>();
  const deviceListeners = new Map<string, Set<EventListener>>();

  let connected = true;

  const stopNotificationsMock = vi.fn(async () => {});
  const gattDisconnectMock = vi.fn(() => {
    connected = false;
  });

  const characteristic = {
    value: null as DataView | null,
    startNotifications: vi.fn(async () => characteristic),
    stopNotifications: stopNotificationsMock,
    addEventListener: vi.fn((type: string, cb: EventListener) => {
      if (!charListeners.has(type)) charListeners.set(type, new Set());
      charListeners.get(type)!.add(cb);
    }),
    removeEventListener: vi.fn((type: string, cb: EventListener) => {
      charListeners.get(type)?.delete(cb);
    }),
  } as unknown as BluetoothRemoteGATTCharacteristic;

  const hrService = {
    getCharacteristic: vi.fn(async () => characteristic),
  } as unknown as BluetoothRemoteGATTService;

  const gattServer = {
    get connected() {
      return connected;
    },
    connect: vi.fn(async () => {
      connected = true;
      return gattServer;
    }),
    disconnect: gattDisconnectMock,
    getPrimaryService: vi.fn(async (uuid: BluetoothServiceUUID) => {
      if (uuid === 'heart_rate' || uuid === 0x180d) {
        return hrService;
      }
      throw new Error('Service not available');
    }),
  } as unknown as BluetoothRemoteGATTServer;

  const device = {
    name,
    gatt: gattServer,
    addEventListener: vi.fn((type: string, cb: EventListener) => {
      if (!deviceListeners.has(type)) deviceListeners.set(type, new Set());
      deviceListeners.get(type)!.add(cb);
    }),
    removeEventListener: vi.fn((type: string, cb: EventListener) => {
      deviceListeners.get(type)?.delete(cb);
    }),
  } as unknown as BluetoothDevice;

  return {
    device,
    gattDisconnectMock,
    charControl: {
      characteristic,
      stopNotificationsMock,
      emitHr: (bpm: number) => {
        (characteristic as { value: DataView }).value = createHrDataView(bpm);
        const event = { target: characteristic } as unknown as Event;
        for (const cb of Array.from(charListeners.get('characteristicvaluechanged') || [])) {
          cb(event);
        }
      },
      getListenerCount: (type: string) => charListeners.get(type)?.size ?? 0,
    },
    disconnectFromGatt: () => {
      connected = false;
      const event = { target: device } as unknown as Event;
      for (const cb of Array.from(deviceListeners.get('gattserverdisconnected') || [])) {
        cb(event);
      }
    },
    getDeviceListenerCount: (type: string) => deviceListeners.get(type)?.size ?? 0,
  };
}

function installBluetoothMock(devicesQueue: MockDeviceControl[], failNextConnect?: Error) {
  let idx = 0;
  const requestDevice = vi.fn(async () => {
    if (failNextConnect) {
      const err = failNextConnect;
      failNextConnect = undefined;
      throw err;
    }
    const next = devicesQueue[idx] || devicesQueue[devicesQueue.length - 1];
    idx++;
    return next.device;
  });

  Object.defineProperty(navigator, 'bluetooth', {
    configurable: true,
    writable: true,
    value: { requestDevice },
  });

  return requestDevice;
}

const BASE_TIME = new Date('2026-11-28T10:00:00.000Z').getTime();

const HrLifecycleProbe: React.FC = () => {
  const workout = useWorkout();
  const hr = useHeartRate();
  const snapshot = hr.getSessionData();

  return (
    <div>
      <span data-testid="active-session-id">{workout.activeSession?.id ?? 'none'}</span>
      <span data-testid="logs-count">{workout.sessionLogs.length}</span>
      <span data-testid="hr-connected">{String(hr.isConnected)}</span>
      <span data-testid="hr-simulated">{String(hr.isSimulated)}</span>
      <span data-testid="hr-current-bpm">{hr.currentBpm ?? 'null'}</span>
      <span data-testid="hr-avg-bpm">{hr.avgBpm}</span>
      <span data-testid="hr-max-bpm">{hr.maxBpm}</span>
      <span data-testid="hr-samples-count">{hr.samples.length}</span>
      <span data-testid="hr-samples-json">{JSON.stringify(hr.samples)}</span>
      <span data-testid="hr-zones-json">{JSON.stringify(hr.zoneBreakdown)}</span>
      <span data-testid="hr-snapshot-json">{snapshot ? JSON.stringify(snapshot) : 'undefined'}</span>
      <span data-testid="last-log-hr-json">
        {workout.sessionLogs[0]?.heartRateData
          ? JSON.stringify(workout.sessionLogs[0].heartRateData)
          : 'none'}
      </span>
      <span data-testid="last-log-kcal">{workout.sessionLogs[0]?.estimatedCaloriesKcal ?? 0}</span>
      <span data-testid="last-log-source">{workout.sessionLogs[0]?.calorieSource ?? 'none'}</span>

      <button type="button" onClick={() => workout.startWorkout(workout.routines[0].id)}>
        Start Routine
      </button>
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
      <button type="button" onClick={() => hr.disconnect()}>
        Disconnect BLE
      </button>
      <button type="button" onClick={() => hr.toggleSimulation()}>
        Toggle Demo
      </button>
      <button type="button" onClick={() => hr.resetSessionData()}>
        Reset HR
      </button>
      <button
        type="button"
        onClick={() => {
          workout.finishWorkout(hr.getSessionData());
          hr.resetSessionData();
        }}
      >
        Finish With HR
      </button>
      <button
        type="button"
        onClick={() => {
          workout.discardActiveWorkout();
          hr.resetSessionData();
        }}
      >
        Discard With HR
      </button>
    </div>
  );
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

describe('HeartRateContext — Lifecycle, sessionId, BLE cleanup e isolamento Demo', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(BASE_TIME);
    jsPdfMocks.textCalls = [];
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    delete (navigator as { bluetooth?: unknown }).bluetooth;
  });

  it('aggiorna currentBpm senza accumulare campioni quando non esiste sessione attiva', async () => {
    const dev = createMockBleDevice();
    installBluetoothMock([dev]);

    renderWithProviders(<HrLifecycleProbe />);

    await act(async () => {
      fireEvent.click(screen.getByText('Connect BLE'));
    });

    expect(screen.getByTestId('hr-connected')).toHaveTextContent('true');
    expect(screen.getByTestId('active-session-id')).toHaveTextContent('none');

    act(() => {
      dev.charControl.emitHr(128);
    });

    expect(screen.getByTestId('hr-current-bpm')).toHaveTextContent('128');
    expect(screen.getByTestId('hr-samples-count')).toHaveTextContent('0');
    expect(screen.getByTestId('hr-avg-bpm')).toHaveTextContent('0');
    expect(screen.getByTestId('hr-snapshot-json')).toHaveTextContent('undefined');

    // Avvio sessione successiva: non deve ereditare campioni né BPM residuo negli snapshot vuoti
    fireEvent.click(screen.getByText('Start Routine'));
    expect(screen.getByTestId('hr-samples-count')).toHaveTextContent('0');
    expect(screen.getByTestId('hr-snapshot-json')).toHaveTextContent('undefined');
  });

  it('isola due sessioni consecutive per sessionId e azzera su conclusione e scarto', async () => {
    const dev = createMockBleDevice();
    installBluetoothMock([dev]);

    renderWithProviders(<HrLifecycleProbe />);

    await act(async () => {
      fireEvent.click(screen.getByText('Connect BLE'));
    });

    // Sessione 1
    fireEvent.click(screen.getByText('Start Routine'));
    const session1Id = screen.getByTestId('active-session-id').textContent!;
    expect(session1Id).not.toBe('none');

    act(() => {
      dev.charControl.emitHr(120);
      vi.advanceTimersByTime(2000);
      dev.charControl.emitHr(122);
      vi.advanceTimersByTime(2000);
      dev.charControl.emitHr(124);
    });

    expect(screen.getByTestId('hr-samples-count')).toHaveTextContent('3');
    const s1Samples = JSON.parse(screen.getByTestId('hr-samples-json').textContent!);
    expect(s1Samples.every((s: { sessionId: string }) => s.sessionId === session1Id)).toBe(true);

    // Conclusione sessione 1
    fireEvent.click(screen.getByText('Finish With HR'));
    expect(screen.getByTestId('active-session-id')).toHaveTextContent('none');
    expect(screen.getByTestId('hr-samples-count')).toHaveTextContent('0');
    expect(screen.getByTestId('hr-avg-bpm')).toHaveTextContent('0');
    expect(screen.getByTestId('logs-count')).toHaveTextContent('1');

    // Callback BLE dopo chiusura della sessione 1 non devono contaminare né i log né la sessione successiva
    act(() => {
      vi.advanceTimersByTime(1500);
      dev.charControl.emitHr(195);
    });
    expect(screen.getByTestId('hr-samples-count')).toHaveTextContent('0');
    const savedLog1 = JSON.parse(screen.getByTestId('last-log-hr-json').textContent!);
    expect(savedLog1.samples).toHaveLength(3);
    expect(savedLog1.zones.zone2AerobicSec).toBe(4);

    // Sessione 2: verifica nessuna contaminazione e reset allo scarto
    vi.advanceTimersByTime(2000);
    fireEvent.click(screen.getByText('Start Routine'));
    const session2Id = screen.getByTestId('active-session-id').textContent!;
    expect(session2Id).not.toBe(session1Id);
    expect(screen.getByTestId('hr-samples-count')).toHaveTextContent('0');

    act(() => {
      vi.advanceTimersByTime(1500);
      dev.charControl.emitHr(160);
      vi.advanceTimersByTime(2000);
      dev.charControl.emitHr(165);
    });
    expect(screen.getByTestId('hr-samples-count')).toHaveTextContent('2');
    const s2Samples = JSON.parse(screen.getByTestId('hr-samples-json').textContent!);
    expect(s2Samples.every((s: { sessionId: string }) => s.sessionId === session2Id)).toBe(true);

    // Scarto sessione 2
    fireEvent.click(screen.getByText('Discard With HR'));
    expect(screen.getByTestId('active-session-id')).toHaveTextContent('none');
    expect(screen.getByTestId('hr-samples-count')).toHaveTextContent('0');
    expect(screen.getByTestId('hr-avg-bpm')).toHaveTextContent('0');
  });

  it('esegue cleanup completo dei listener BLE su connessioni successive, disconnect, onDisconnected, errore e unmount', async () => {
    const dev1 = createMockBleDevice('Strap 1');
    const dev2 = createMockBleDevice('Strap 2');
    installBluetoothMock([dev1, dev2]);

    const view = renderWithProviders(<HrLifecycleProbe />);

    // 1. Connessione device 1
    await act(async () => {
      fireEvent.click(screen.getByText('Connect BLE'));
    });
    expect(dev1.charControl.getListenerCount('characteristicvaluechanged')).toBe(1);
    expect(dev1.getDeviceListenerCount('gattserverdisconnected')).toBe(1);

    // 2. Connessione device 2: deve rimuovere i listener dal device 1
    await act(async () => {
      fireEvent.click(screen.getByText('Connect BLE'));
    });
    expect(dev1.charControl.getListenerCount('characteristicvaluechanged')).toBe(0);
    expect(dev1.getDeviceListenerCount('gattserverdisconnected')).toBe(0);
    expect(dev1.charControl.stopNotificationsMock).toHaveBeenCalledTimes(1);
    expect(dev1.gattDisconnectMock).toHaveBeenCalledTimes(1);

    expect(dev2.charControl.getListenerCount('characteristicvaluechanged')).toBe(1);
    expect(dev2.getDeviceListenerCount('gattserverdisconnected')).toBe(1);

    // 3. Disconnessione spontanea (gattserverdisconnected)
    act(() => {
      dev2.disconnectFromGatt();
    });
    expect(screen.getByTestId('hr-connected')).toHaveTextContent('false');
    expect(dev2.charControl.getListenerCount('characteristicvaluechanged')).toBe(0);
    expect(dev2.getDeviceListenerCount('gattserverdisconnected')).toBe(0);

    // 4. Rollback dei listener su errore durante connect() (startNotifications fallisce)
    const devErr = createMockBleDevice('Faulty Strap');
    (devErr.charControl.characteristic.startNotifications as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new Error('GATT Error')
    );
    installBluetoothMock([devErr]);

    await act(async () => {
      fireEvent.click(screen.getByText('Connect BLE'));
    });
    expect(screen.getByTestId('hr-connected')).toHaveTextContent('false');
    expect(devErr.getDeviceListenerCount('gattserverdisconnected')).toBe(0);
    expect(devErr.charControl.getListenerCount('characteristicvaluechanged')).toBe(0);

    // 5. Cleanup su unmount
    const devUnmount = createMockBleDevice('Unmount Strap');
    installBluetoothMock([devUnmount]);
    await act(async () => {
      fireEvent.click(screen.getByText('Connect BLE'));
    });
    expect(devUnmount.charControl.getListenerCount('characteristicvaluechanged')).toBe(1);
    view.unmount();
    expect(devUnmount.charControl.getListenerCount('characteristicvaluechanged')).toBe(0);
    expect(devUnmount.getDeviceListenerCount('gattserverdisconnected')).toBe(0);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(devUnmount.charControl.stopNotificationsMock).toHaveBeenCalled();
    expect(devUnmount.gattDisconnectMock).toHaveBeenCalled();
  });

  it('gestisce disconnessione BLE a metà seduta e ripresa senza perdere i campioni né contare il buco nelle zone', async () => {
    const dev1 = createMockBleDevice('Strap Before Drop');
    const dev2 = createMockBleDevice('Strap Reconnected');
    installBluetoothMock([dev1, dev2]);

    renderWithProviders(<HrLifecycleProbe />);
    fireEvent.click(screen.getByText('Start Cardio'));

    await act(async () => {
      fireEvent.click(screen.getByText('Connect BLE'));
    });

    act(() => {
      dev1.charControl.emitHr(125); // Z2
      vi.advanceTimersByTime(3000);
      dev1.charControl.emitHr(127); // +3s Z2
    });

    // Caduta connessione + 20 secondi di assenza segnale (> 10s)
    act(() => {
      dev1.disconnectFromGatt();
      vi.advanceTimersByTime(20_000);
    });
    expect(screen.getByTestId('hr-connected')).toHaveTextContent('false');
    expect(screen.getByTestId('hr-samples-count')).toHaveTextContent('2');

    // Riconnessione fascia nella stessa seduta
    await act(async () => {
      fireEvent.click(screen.getByText('Connect BLE'));
    });
    act(() => {
      dev2.charControl.emitHr(160); // Z4, nuovo riferimento
      vi.advanceTimersByTime(4000);
      dev2.charControl.emitHr(162); // +4s Z4
    });

    expect(screen.getByTestId('hr-samples-count')).toHaveTextContent('4');
    const zones = JSON.parse(screen.getByTestId('hr-zones-json').textContent!);
    expect(zones).toEqual({
      zone1RecoverySec: 0,
      zone2AerobicSec: 3,
      zone3TempoSec: 0,
      zone4ThresholdSec: 4,
      zone5AnaerobicSec: 0,
    });
  });

  it('impedisce di trasformare sessioni Demo in reali spegnendo la simulazione e isola campioni simulati in sessioni miste Demo/BLE', async () => {
    const dev = createMockBleDevice('Real Polar');
    installBluetoothMock([dev]);

    renderWithProviders(<HrLifecycleProbe />);
    fireEvent.click(screen.getByText('Start Cardio'));

    // Parte A: Attiva Demo, poi spegne Demo senza mai connettere BLE
    act(() => {
      fireEvent.click(screen.getByText('Toggle Demo'));
      vi.advanceTimersByTime(2000);
    });
    expect(screen.getByTestId('hr-simulated')).toHaveTextContent('true');
    expect(screen.getByTestId('hr-samples-count')).toHaveTextContent('3');

    // Spegne la simulazione prima di chiudere
    act(() => {
      fireEvent.click(screen.getByText('Toggle Demo'));
    });
    expect(screen.getByTestId('hr-simulated')).toHaveTextContent('false');

    const snapshotAfterStopDemo = JSON.parse(screen.getByTestId('hr-snapshot-json').textContent!);
    // NON deve essere possibile ottenere isSimulated: false spegnendo la simulazione!
    expect(snapshotAfterStopDemo.isSimulated).toBe(true);

    // Chiusura sessione solo Demo: calorie source deve essere 'exercises' (no heart_rate/hybrid)
    fireEvent.click(screen.getByText('Finish With HR'));
    const savedDemo = JSON.parse(screen.getByTestId('last-log-hr-json').textContent!);
    expect(savedDemo.isSimulated).toBe(true);
    expect(screen.getByTestId('last-log-source')).toHaveTextContent('exercises');

    // Parte B: Sessione mista Demo -> BLE reale
    fireEvent.click(screen.getByText('Start Cardio'));
    act(() => {
      fireEvent.click(screen.getByText('Toggle Demo'));
      vi.advanceTimersByTime(2000);
    });
    expect(screen.getByTestId('hr-simulated')).toHaveTextContent('true');

    // Connette BLE durante simulazione: la simulazione deve arrestarsi subito
    await act(async () => {
      fireEvent.click(screen.getByText('Connect BLE'));
    });
    expect(screen.getByTestId('hr-simulated')).toHaveTextContent('false');

    // Emette pacchetti BLE reali
    act(() => {
      vi.advanceTimersByTime(1000);
      dev.charControl.emitHr(142);
      vi.advanceTimersByTime(2000);
      dev.charControl.emitHr(146);
    });

    const mixedSnapshot = JSON.parse(screen.getByTestId('hr-snapshot-json').textContent!);
    expect(mixedSnapshot.isSimulated).toBe(false);
    // Nessun campione simulato deve essere esportato come reale
    expect(mixedSnapshot.samples).toHaveLength(2);
    expect(mixedSnapshot.samples.every((s: { isSimulated: boolean }) => s.isSimulated === false)).toBe(true);
    expect(mixedSnapshot.avgBpm).toBe(144);
    expect(mixedSnapshot.zones.zone3TempoSec).toBe(2);
  });

  it('rispetta Rules of Hooks in ActiveCardioWorkoutView, usa zoneBreakdown di contesto, isola Demo dalle calorie e azzera su finish/discard', async () => {
    const dev = createMockBleDevice('Cardio Strap');
    installBluetoothMock([dev]);

    const CardioHarness: React.FC = () => {
      const workout = useWorkout();
      const hr = useHeartRate();
      return (
        <div>
          <span data-testid="cardio-active">{String(Boolean(workout.activeSession))}</span>
          <span data-testid="cardio-logs">{workout.sessionLogs.length}</span>
          <span data-testid="cardio-last-source">
            {workout.sessionLogs[0]?.calorieSource ?? 'none'}
          </span>
          <span data-testid="cardio-last-hr-sim">
            {String(Boolean(workout.sessionLogs[0]?.heartRateData?.isSimulated))}
          </span>
          <span data-testid="cardio-hr-samples">{hr.samples.length}</span>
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
            Launch Cardio
          </button>
          <button type="button" onClick={() => hr.toggleSimulation()}>
            Demo Cardio
          </button>
          <button type="button" onClick={() => void hr.connect(false)}>
            BLE Cardio
          </button>
          <ActiveCardioWorkoutView />
        </div>
      );
    };

    // Monta con activeSession === null e poi passa a sessione attiva (test Rules of Hooks!)
    renderWithProviders(<CardioHarness />);
    expect(screen.getByTestId('cardio-active')).toHaveTextContent('false');

    fireEvent.click(screen.getByText('Launch Cardio'));
    expect(screen.getByTestId('cardio-active')).toHaveTextContent('true');

    // Attiva Demo in sessione cardio autonoma e chiude
    act(() => {
      fireEvent.click(screen.getByText('Demo Cardio'));
      vi.advanceTimersByTime(60_000);
    });

    fireEvent.click(screen.getByText('Termina'));
    fireEvent.click(screen.getByText('Salva & Chiudi'));

    expect(screen.getByTestId('cardio-logs')).toHaveTextContent('1');
    expect(screen.getByTestId('cardio-last-source')).toHaveTextContent('exercises');
    expect(screen.getByTestId('cardio-last-hr-sim')).toHaveTextContent('true');
    expect(screen.getByTestId('cardio-hr-samples')).toHaveTextContent('0');

    // Seconda sessione cardio autonoma con BLE reale e scarto
    fireEvent.click(screen.getByText('Launch Cardio'));
    await act(async () => {
      fireEvent.click(screen.getByText('BLE Cardio'));
    });
    act(() => {
      dev.charControl.emitHr(158);
      vi.advanceTimersByTime(3000);
      dev.charControl.emitHr(162);
    });
    expect(screen.getByTestId('cardio-hr-samples')).toHaveTextContent('2');
    // Verifica che la UI mostri il tempo reale di HeartRateContext (3" in Z4)
    expect(screen.getByText('3"')).toBeInTheDocument();

    fireEvent.click(screen.getByTitle('Annulla sessione'));
    fireEvent.click(screen.getByText('Elimina Sessione'));
    expect(screen.getByTestId('cardio-active')).toHaveTextContent('false');
    expect(screen.getByTestId('cardio-hr-samples')).toHaveTextContent('0');
  });

  it('non passa BPM simulato in WorkoutCardioSection nelle stime automatiche', () => {
    const SectionHarness: React.FC = () => {
      const hr = useHeartRate();
      return (
        <div>
          <button type="button" onClick={() => hr.toggleSimulation()}>
            Sim On
          </button>
          <WorkoutCardioSection
            cardioLog={{ equipment: 'vogatore', durationMin: 20, sensations: '' }}
            onSaveManualCardio={vi.fn()}
            onUpdateCardioLog={vi.fn()}
            onRemoveCardio={vi.fn()}
            onStartLiveCardio={vi.fn()}
            onUpdateLiveCardio={vi.fn()}
            onCancelLiveCardio={vi.fn()}
            onCompleteLiveCardio={vi.fn()}
            onOpenHeartRateModal={vi.fn()}
          />
        </div>
      );
    };

    renderWithProviders(<SectionHarness />);
    act(() => {
      fireEvent.click(screen.getByText('Sim On'));
    });

    // Con simulazione attiva, lo hint di stima automatica non deve citare BPM simulati
    expect(screen.queryByText(/132 BPM/)).not.toBeInTheDocument();
  });

  it('esclude le sessioni Demo dalle statistiche HR aggregate dello storico e dai KPI HR del PDF ma mantiene il badge Demo sulla card', async () => {
    const seededSessions: WorkoutSessionLog[] = [
      {
        id: 'demo-sess',
        routineId: 'cardio_standalone',
        routineTitle: 'Vogatore Demo',
        date: '2026-11-28T09:00:00.000Z',
        startTime: BASE_TIME - 3600_000,
        durationSec: 1200,
        completed: true,
        exerciseLogs: [],
        cardioLog: { equipment: 'vogatore', durationMin: 20, caloriesKcal: 180, sensations: '' },
        totalActualRestSec: 0,
        averageRestSec: 0,
        restPeriods: [],
        estimatedCaloriesKcal: 180,
        calorieSource: 'exercises',
        heartRateData: {
          avgBpm: 170,
          maxBpm: 190,
          minBpm: 150,
          samples: [
            { timestamp: BASE_TIME, workoutSecond: 0, bpm: 170, sessionId: 'demo-sess', isSimulated: true },
          ],
          isSimulated: true,
        },
      },
      {
        id: 'real-sess',
        routineId: 'cardio_standalone',
        routineTitle: 'Vogatore Reale',
        date: '2026-11-27T09:00:00.000Z',
        startTime: BASE_TIME - 86_400_000,
        durationSec: 1200,
        completed: true,
        exerciseLogs: [],
        cardioLog: { equipment: 'vogatore', durationMin: 20, caloriesKcal: 210, sensations: '' },
        totalActualRestSec: 0,
        averageRestSec: 0,
        restPeriods: [],
        estimatedCaloriesKcal: 210,
        calorieSource: 'heart_rate',
        heartRateData: {
          avgBpm: 130,
          maxBpm: 145,
          minBpm: 112,
          samples: [
            { timestamp: BASE_TIME - 86_400_000, workoutSecond: 0, bpm: 130, sessionId: 'real-sess', isSimulated: false },
          ],
          isSimulated: false,
        },
      },
    ];

    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify(seededSessions));

    renderWithProviders(<WorkoutHistoryView />);

    // Nella card individuale della sessione Demo resta visibile "Demo" e "170 BPM"
    expect(screen.getByText('Demo')).toBeInTheDocument();
    expect(screen.getByText('170 BPM')).toBeInTheDocument();

    // Passa alla vista Statistiche: i KPI HR devono escludere la sessione Demo (solo 1 seduta reale, media 130, picco 145)
    fireEvent.click(screen.getByText('Statistiche'));
    expect(screen.getByText('1 seduta monitorate')).toBeInTheDocument();
    expect(screen.getByText('Ø 130 BPM')).toBeInTheDocument();
    expect(screen.getByText('Picco 145 BPM')).toBeInTheDocument();
    expect(screen.queryByText('Ø 150 BPM')).not.toBeInTheDocument();
    expect(screen.queryByText('Picco 190 BPM')).not.toBeInTheDocument();

    // Verifica PDF KPI: solo 1 seduta HR reale e Media 130 BPM
    await generateWorkoutStatisticsPdf({
      sessionLogs: seededSessions,
      variants: [],
      variantWeights: {},
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
    });
    expect(jsPdfMocks.textCalls.some(t => t.includes('Media 130 BPM'))).toBe(true);
    expect(jsPdfMocks.textCalls.some(t => t.includes('1 sedute HR'))).toBe(true);
  });

  it('mantiene compatibilità backup v0/v1 con nuovi campi opzionali sessionId e isSimulated', () => {
    const v1Export = createBackupExport({
      routines: [],
      variants: [],
      variantWeights: {},
      sessionLogs: [
        {
          id: 'sess-hr-v1',
          routineId: 'cardio_standalone',
          routineTitle: 'Cardio BLE',
          date: '2026-11-28T10:00:00.000Z',
          startTime: BASE_TIME,
          durationSec: 600,
          completed: true,
          exerciseLogs: [],
          totalActualRestSec: 0,
          averageRestSec: 0,
          restPeriods: [],
          heartRateData: {
            sessionId: 'sess-hr-v1',
            avgBpm: 140,
            maxBpm: 150,
            minBpm: 130,
            isSimulated: false,
            samples: [
              {
                timestamp: BASE_TIME,
                workoutSecond: 0,
                bpm: 140,
                sessionId: 'sess-hr-v1',
                isSimulated: false,
              },
            ],
          },
        },
      ],
      activeSession: null,
      userProfile: { gender: 'uomo', weightKg: 75, heightCm: 175, age: 30 },
      preferences: { uiTheme: 'dark', playedVolleyballFriday: false, prsResetAt: null },
      progressions: { activeProgression: null },
    });

    const fallbackDefaults = {
      activeSession: null,
      userProfile: { gender: 'uomo' as const, weightKg: 75, heightCm: 175, age: 30 },
      uiTheme: 'dark' as const,
      playedVolleyballFriday: false,
      prsResetAt: null,
      activeProgression: null,
    };

    expect(v1Export.ok).toBe(true);
    if (v1Export.ok) {
      expect(v1Export.backup.schemaVersion).toBe(BACKUP_SCHEMA_VERSION);
      const parsedV1 = validateAndParseBackup(v1Export.json, fallbackDefaults);
      expect(parsedV1.ok).toBe(true);
    }

    // Legacy v0 privo di sessionId e isSimulated
    const legacyV0Json = JSON.stringify({
      routines: [],
      variants: [],
      variantWeights: {},
      sessionLogs: [
        {
          id: 'sess-v0',
          routineId: 'cardio_standalone',
          routineTitle: 'Legacy Cardio',
          date: '2026-10-01T10:00:00.000Z',
          startTime: BASE_TIME - 100000,
          durationSec: 600,
          completed: true,
          exerciseLogs: [],
          totalActualRestSec: 0,
          averageRestSec: 0,
          restPeriods: [],
          heartRateData: {
            avgBpm: 138,
            maxBpm: 148,
            minBpm: 120,
            samples: [{ timestamp: BASE_TIME - 100000, workoutSecond: 0, bpm: 138 }],
          },
        },
      ],
      activeProgression: null,
    });

    const parsedV0 = validateAndParseBackup(legacyV0Json, fallbackDefaults);
    expect(parsedV0.ok).toBe(true);
    if (parsedV0.ok) {
      expect(parsedV0.payload.backup.data.sessionLogs[0].heartRateData?.avgBpm).toBe(138);
    }
  });
});
