// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import React, { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../context/ThemeContext';
import { HeartRateProvider, useHeartRate } from '../context/HeartRateContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { ActiveCardioWorkoutView } from '../components/ActiveCardioWorkoutView';
import { HeartRateModal } from '../components/HeartRateModal';
import { CardioSetupModal } from '../components/CardioSetupModal';
import {
  addUnresolvedRecord,
  attemptFinalizeNeutralization,
  attachNeutralizationListener,
  classifyBleError,
  createGattSessionRecord,
  deriveIsBleConnected,
  deriveIsBleConnecting,
  disconnectGattSafe,
  enqueueDeviceHardwareOp,
  getBleStatusLabel,
  getUnresolvedRecordsForDevice,
  isBleBusyStatus,
  isDeviceTransportBlocked,
  manuallyDisconnectedDevices,
  runHardwareTeardownSteps,
  unresolvedRecordsByDevice,
  waitForDeviceHardwareQueue,
  withBoundedTimeout,
} from '../utils/bleLifecycle';

async function flushMicrotasks(steps = 10) {
  for (let i = 0; i < steps; i++) {
    await Promise.resolve();
  }
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createHrDataView(bpm: number): DataView {
  const buffer = new ArrayBuffer(2);
  const view = new DataView(buffer);
  view.setUint8(0, 0x00);
  view.setUint8(1, bpm);
  return view;
}

interface MockBleControl {
  device: BluetoothDevice;
  characteristic: BluetoothRemoteGATTCharacteristic;
  emitHr: (bpm: number) => void;
  setGattConnected: (val: boolean) => void;
  dispatchDisconnected: () => void;
  getCharListenerCount: (type: string) => number;
  getDeviceListenerCount: (type: string) => number;
  getDeviceListeners: (type: string) => EventListener[];
  stopNotificationsMock: ReturnType<typeof vi.fn>;
  startNotificationsMock: ReturnType<typeof vi.fn>;
  gattConnectMock: ReturnType<typeof vi.fn>;
  gattDisconnectMock: ReturnType<typeof vi.fn>;
  getPrimaryServiceMock: ReturnType<typeof vi.fn>;
  getCharacteristicMock: ReturnType<typeof vi.fn>;
  batteryReadValueMock: ReturnType<typeof vi.fn>;
}

function createAdvancedMockBleDevice(options?: {
  id?: string;
  name?: string;
  batteryPct?: number;
  numericUuidsOnly?: boolean;
  asyncDisconnectEvent?: boolean;
  orderLog?: string[];
  tag?: string;
}): MockBleControl {
  const tag = options?.tag ?? options?.name ?? 'dev';
  const orderLog = options?.orderLog ?? [];
  const charListeners = new Map<string, Set<EventListener>>();
  const deviceListeners = new Map<string, Set<EventListener>>();

  let connected = false;

  const batteryReadValueMock = vi.fn(async () => {
    const buf = new ArrayBuffer(1);
    new DataView(buf).setUint8(0, options?.batteryPct ?? 88);
    return new DataView(buf);
  });

  const batteryChar = {
    readValue: batteryReadValueMock,
  } as unknown as BluetoothRemoteGATTCharacteristic;

  const stopNotificationsMock = vi.fn(async () => {
    orderLog.push(`${tag}:stopNotifications`);
  });

  const startNotificationsMock = vi.fn(async () => {
    orderLog.push(`${tag}:startNotifications`);
    return characteristic;
  });

  const characteristic = {
    value: null as DataView | null,
    startNotifications: startNotificationsMock,
    stopNotifications: stopNotificationsMock,
    addEventListener: vi.fn((type: string, cb: EventListener) => {
      if (!charListeners.has(type)) charListeners.set(type, new Set());
      charListeners.get(type)!.add(cb);
    }),
    removeEventListener: vi.fn((type: string, cb: EventListener) => {
      charListeners.get(type)?.delete(cb);
    }),
  } as unknown as BluetoothRemoteGATTCharacteristic;

  const getCharacteristicMock = vi.fn(async (uuid: BluetoothCharacteristicUUID) => {
    if (options?.numericUuidsOnly && typeof uuid === 'string') {
      throw new Error(`String characteristic UUID ${uuid} unsupported`);
    }
    return characteristic;
  });

  const hrService = {
    getCharacteristic: getCharacteristicMock,
  } as unknown as BluetoothRemoteGATTService;

  const batteryService = {
    getCharacteristic: vi.fn(async (uuid: BluetoothCharacteristicUUID) => {
      if (options?.numericUuidsOnly && typeof uuid === 'string') {
        throw new Error(`String battery characteristic UUID ${uuid} unsupported`);
      }
      return batteryChar;
    }),
  } as unknown as BluetoothRemoteGATTService;

  const getPrimaryServiceMock = vi.fn(async (uuid: BluetoothServiceUUID) => {
    if (options?.numericUuidsOnly && typeof uuid === 'string') {
      throw new Error(`String service UUID ${uuid} unsupported`);
    }
    if (uuid === 'heart_rate' || uuid === 0x180d) {
      return hrService;
    }
    if (uuid === 'battery_service' || uuid === 0x180f) {
      return batteryService;
    }
    throw new Error('Service not available');
  });

  const gattDisconnectMock = vi.fn(() => {
    orderLog.push(`${tag}:gatt.disconnect`);
    if (!options?.asyncDisconnectEvent) {
      connected = false;
    }
  });

  const gattConnectMock = vi.fn(async () => {
    orderLog.push(`${tag}:gatt.connect`);
    connected = true;
    return gattServer;
  });

  const gattServer = {
    get connected() {
      return connected;
    },
    connect: gattConnectMock,
    disconnect: gattDisconnectMock,
    getPrimaryService: getPrimaryServiceMock,
  } as unknown as BluetoothRemoteGATTServer;

  const device = {
    id: options?.id ?? `id-${tag}`,
    name: options?.name ?? 'Polar H10',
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
    characteristic,
    stopNotificationsMock,
    startNotificationsMock,
    gattConnectMock,
    gattDisconnectMock,
    getPrimaryServiceMock,
    getCharacteristicMock,
    batteryReadValueMock,
    emitHr: (bpm: number) => {
      (characteristic as { value: DataView }).value = createHrDataView(bpm);
      const event = { target: characteristic } as unknown as Event;
      for (const cb of Array.from(charListeners.get('characteristicvaluechanged') || [])) {
        cb(event);
      }
    },
    setGattConnected: (val: boolean) => {
      connected = val;
    },
    dispatchDisconnected: () => {
      connected = false;
      const event = { target: device } as unknown as Event;
      for (const cb of Array.from(deviceListeners.get('gattserverdisconnected') || [])) {
        cb(event);
      }
    },
    getCharListenerCount: (type: string) => charListeners.get(type)?.size ?? 0,
    getDeviceListenerCount: (type: string) => deviceListeners.get(type)?.size ?? 0,
    getDeviceListeners: (type: string) => Array.from(deviceListeners.get(type) || []),
  };
}

const BASE_TIME = new Date('2026-11-28T10:00:00.000Z').getTime();

let latestHr!: ReturnType<typeof useHeartRate>;
let latestWorkout!: ReturnType<typeof useWorkout>;

const StabilityProbe: React.FC<{ withModal?: boolean }> = ({ withModal = false }) => {
  const hr = useHeartRate();
  const workout = useWorkout();
  const [modalOpen, setModalOpen] = useState(withModal);
  const [setupOpen, setSetupOpen] = useState(false);

  latestHr = hr;
  latestWorkout = workout;

  return (
    <div>
      <span data-testid="status">{hr.connectionStatus}</span>
      <span data-testid="connected">{String(hr.isConnected)}</span>
      <span data-testid="connecting">{String(hr.isConnecting)}</span>
      <span data-testid="can-reconnect">{String(hr.canReconnect)}</span>
      <span data-testid="has-unresolved">{String(hr.hasUnresolvedTransports)}</span>
      <span data-testid="selected-blocked">{String(hr.isSelectedDeviceBlocked)}</span>
      <span data-testid="disconnect-reason">{hr.lastDisconnectReason ?? 'none'}</span>
      <span data-testid="device-name">{hr.deviceName ?? 'null'}</span>
      <span data-testid="battery">{hr.batteryLevel ?? 'null'}</span>
      <span data-testid="current-bpm">{hr.currentBpm ?? 'null'}</span>
      <span data-testid="samples-count">{hr.samples.length}</span>
      <span data-testid="error-msg">{hr.errorMessage ?? 'null'}</span>
      <span data-testid="policy-blocked">{String(hr.isPermissionsPolicyBlocked)}</span>
      <span data-testid="active-session-id">{workout.activeSession?.id ?? 'none'}</span>
      <span data-testid="logs-count">{workout.sessionLogs.length}</span>

      <button type="button" onClick={() => setModalOpen(o => !o)}>
        Toggle Modal
      </button>
      <button type="button" onClick={() => setSetupOpen(o => !o)}>
        Toggle Setup
      </button>

      <HeartRateModal isOpen={modalOpen} onClose={() => setModalOpen(false)} />
      <CardioSetupModal isOpen={setupOpen} onClose={() => setSetupOpen(false)} />
    </div>
  );
};

function renderProbe(withModal = false) {
  return render(
    <ThemeProvider>
      <WorkoutProvider>
        <HeartRateProvider>
          <StabilityProbe withModal={withModal} />
        </HeartRateProvider>
      </WorkoutProvider>
    </ThemeProvider>
  );
}

function setDocumentVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    value: state,
  });
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('BLE Stability, GATT Lifecycle & Foreground Recovery (Prompt 06)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(BASE_TIME);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });
  });

  afterEach(() => {
    delete (navigator as { bluetooth?: unknown }).bluetooth;
  });

  describe('Pure bleLifecycle helpers', () => {
    it('derives connected/connecting/busy states and user-friendly labels cleanly', () => {
      expect(deriveIsBleConnected('connected', false)).toBe(true);
      expect(deriveIsBleConnected('idle', true)).toBe(true);
      expect(deriveIsBleConnected('disconnected', false)).toBe(false);

      expect(deriveIsBleConnecting('requesting-device')).toBe(true);
      expect(deriveIsBleConnecting('connecting')).toBe(true);
      expect(deriveIsBleConnecting('reconnecting')).toBe(true);
      expect(deriveIsBleConnecting('disconnecting')).toBe(false);

      expect(isBleBusyStatus('disconnecting')).toBe(true);
      expect(isBleBusyStatus('idle')).toBe(false);

      expect(getBleStatusLabel('disconnected', false)).toBe('Connessione interrotta');
      expect(getBleStatusLabel('reconnecting', false)).toBe('Riconnessione in corso...');
      expect(getBleStatusLabel('error', false)).toBe('Errore BLE');

      expect(classifyBleError(new Error('NetworkError: GATT failed')).isUserCancelled).toBe(false);
      expect(classifyBleError(new Error('Unexpected failure')).message).toContain(
        'Unexpected failure'
      );
    });

    it('resolves bounded timeout fallback if promise stalls', async () => {
      const never = new Promise<string>(() => {});
      const p = withBoundedTimeout(never, 200, 'fallback');
      await act(async () => {
        await vi.advanceTimersByTimeAsync(200);
      });
      await expect(p).resolves.toBe('fallback');
    });
  });

  describe('Sezione Connessione (Scenari 1–6)', () => {
    it('1. Connessione BLE con successo imposta stato connected, isConnected/isConnecting coerenti e listener singoli', async () => {
      const dev = createAdvancedMockBleDevice({ name: 'Polar H10', batteryPct: 87 });
      const requestDevice = vi.fn(async () => dev.device);
      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice },
      });

      renderProbe();

      let result = false;
      await act(async () => {
        result = await latestHr.connect(false);
      });

      expect(result).toBe(true);
      expect(requestDevice).toHaveBeenCalledWith(
        expect.objectContaining({
          filters: [{ services: ['heart_rate'] }],
        })
      );
      expect(screen.getByTestId('status')).toHaveTextContent('connected');
      expect(screen.getByTestId('connected')).toHaveTextContent('true');
      expect(screen.getByTestId('connecting')).toHaveTextContent('false');
      expect(screen.getByTestId('device-name')).toHaveTextContent('Polar H10');
      expect(screen.getByTestId('battery')).toHaveTextContent('87');
      expect(dev.getCharListenerCount('characteristicvaluechanged')).toBe(1);
      expect(dev.getDeviceListenerCount('gattserverdisconnected')).toBe(1);
    });

    it('2. Connessione fallback acceptAllDevices = true usa filtro ampio', async () => {
      const dev = createAdvancedMockBleDevice({ name: 'Generic Strap' });
      const requestDevice = vi.fn(async () => dev.device);
      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice },
      });

      renderProbe();

      await act(async () => {
        await latestHr.connect(true);
      });

      expect(requestDevice).toHaveBeenCalledWith(
        expect.objectContaining({ acceptAllDevices: true })
      );
      expect(screen.getByTestId('status')).toHaveTextContent('connected');
    });

    it('3. Annullamento scelta utente (NotFoundError / User cancelled) non lascia stato incastrato', async () => {
      const cancelErr = new Error('User cancelled the requestDevice() chooser.');
      cancelErr.name = 'NotFoundError';
      const requestDevice = vi.fn(async () => {
        throw cancelErr;
      });
      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice },
      });

      renderProbe();

      let result = true;
      await act(async () => {
        result = await latestHr.connect(false);
      });

      expect(result).toBe(false);
      expect(screen.getByTestId('status')).toHaveTextContent('idle');
      expect(screen.getByTestId('connected')).toHaveTextContent('false');
      expect(screen.getByTestId('connecting')).toHaveTextContent('false');
      expect(screen.getByTestId('error-msg')).toHaveTextContent('Ricerca dispositivo annullata.');
    });

    it('4. Errore permissions policy imposta flag dedicato e stato error coerente', async () => {
      const requestDevice = vi.fn(async () => {
        throw new Error('Access to the feature "bluetooth" is disallowed by permissions policy.');
      });
      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice },
      });

      renderProbe();

      await act(async () => {
        await latestHr.connect(false);
      });

      expect(screen.getByTestId('status')).toHaveTextContent('error');
      expect(screen.getByTestId('policy-blocked')).toHaveTextContent('true');
      expect(screen.getByTestId('connected')).toHaveTextContent('false');
      expect(screen.getByTestId('connecting')).toHaveTextContent('false');
    });

    it('5. Fallimento startNotifications() esegue rollback completo, zero listener residui e non blocca la coda GATT', async () => {
      const faulty = createAdvancedMockBleDevice({ name: 'Faulty' });
      faulty.startNotificationsMock.mockRejectedValueOnce(new Error('GATT Error'));
      const healthy = createAdvancedMockBleDevice({ name: 'Healthy' });

      const requestDevice = vi
        .fn()
        .mockResolvedValueOnce(faulty.device)
        .mockResolvedValueOnce(healthy.device);
      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice },
      });

      renderProbe();

      let firstOk = true;
      await act(async () => {
        firstOk = await latestHr.connect(false);
      });

      expect(firstOk).toBe(false);
      expect(screen.getByTestId('status')).toHaveTextContent('error');
      expect(screen.getByTestId('connecting')).toHaveTextContent('false');
      expect(faulty.getCharListenerCount('characteristicvaluechanged')).toBe(0);
      expect(faulty.getDeviceListenerCount('gattserverdisconnected')).toBe(0);
      expect(faulty.gattDisconnectMock).toHaveBeenCalledTimes(1);

      let secondOk = false;
      await act(async () => {
        secondOk = await latestHr.connect(false);
      });

      expect(secondOk).toBe(true);
      expect(screen.getByTestId('status')).toHaveTextContent('connected');
      expect(screen.getByTestId('device-name')).toHaveTextContent('Healthy');
    });

    it('6. Fallback UUID numerici (0x180d, 0x2a37, 0x180f, 0x2a19) funziona quando gli UUID stringa falliscono', async () => {
      const dev = createAdvancedMockBleDevice({
        name: 'Numeric Strap',
        numericUuidsOnly: true,
        batteryPct: 64,
      });
      const requestDevice = vi.fn(async () => dev.device);
      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice },
      });

      renderProbe();

      let ok = false;
      await act(async () => {
        ok = await latestHr.connect(false);
      });

      expect(ok).toBe(true);
      expect(dev.getPrimaryServiceMock).toHaveBeenCalledWith('heart_rate');
      expect(dev.getPrimaryServiceMock).toHaveBeenCalledWith(0x180d);
      expect(dev.getCharacteristicMock).toHaveBeenCalledWith('heart_rate_measurement');
      expect(dev.getCharacteristicMock).toHaveBeenCalledWith(0x2a37);
      expect(screen.getByTestId('battery')).toHaveTextContent('64');
    });
  });

  describe('Sezione Disconnessione e cleanup (Scenari 7–10)', () => {
    it('7. disconnect() esplicito attende stopNotifications() e conferma gatt.disconnect() prima di completare', async () => {
      const orderLog: string[] = [];
      const dev = createAdvancedMockBleDevice({
        name: 'Polar Wait',
        asyncDisconnectEvent: true,
        orderLog,
        tag: 'wait',
      });
      const stopDeferred = createDeferred<BluetoothRemoteGATTCharacteristic>();
      dev.stopNotificationsMock.mockImplementationOnce(async () => {
        orderLog.push('wait:stopNotifications:start');
        const res = await stopDeferred.promise;
        orderLog.push('wait:stopNotifications:done');
        return res;
      });

      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice: vi.fn(async () => dev.device) },
      });

      renderProbe();
      await act(async () => {
        await latestHr.connect(false);
      });

      let disconnectResolved = false;
      let disconnectPromise!: Promise<void>;
      act(() => {
        disconnectPromise = latestHr.disconnect().then(() => {
          disconnectResolved = true;
        });
      });

      // Mentre stopNotifications è pendente, gatt.disconnect NON deve ancora essere chiamato
      await act(async () => {
        await Promise.resolve();
      });
      expect(dev.gattDisconnectMock).not.toHaveBeenCalled();
      expect(disconnectResolved).toBe(false);
      expect(screen.getByTestId('status')).toHaveTextContent('disconnecting');

      // Completa stopNotifications -> ora chiama gatt.disconnect e attende gattserverdisconnected
      await act(async () => {
        stopDeferred.resolve(dev.characteristic);
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(dev.gattDisconnectMock).toHaveBeenCalledTimes(1);
      expect(disconnectResolved).toBe(false);

      // Conferma OS gattserverdisconnected
      await act(async () => {
        dev.dispatchDisconnected();
        await disconnectPromise;
      });

      expect(disconnectResolved).toBe(true);
      expect(screen.getByTestId('status')).toHaveTextContent('idle');
      expect(screen.getByTestId('can-reconnect')).toHaveTextContent('false');
      expect(dev.getDeviceListenerCount('gattserverdisconnected')).toBe(0);
      expect(orderLog).toEqual([
        'wait:gatt.connect',
        'wait:startNotifications',
        'wait:stopNotifications:start',
        'wait:stopNotifications:done',
        'wait:gatt.disconnect',
      ]);
    });

    it('8. Disconnessione fisica involontaria conserva selectedDevice, deviceName, campioni HR e permette reconnect() senza requestDevice', async () => {
      const dev = createAdvancedMockBleDevice({ name: 'Polar Drop' });
      const requestDevice = vi.fn(async () => dev.device);
      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice },
      });

      renderProbe();
      act(() => {
        latestWorkout.startCardioWorkout({
          activity: 'vogatore',
          activityLabel: 'Vogatore',
          mode: 'steady',
          targetDurationMin: 20,
        });
      });

      await act(async () => {
        await latestHr.connect(false);
      });
      expect(requestDevice).toHaveBeenCalledTimes(1);

      act(() => {
        dev.emitHr(138);
        vi.advanceTimersByTime(2000);
        dev.emitHr(142);
      });
      expect(screen.getByTestId('samples-count')).toHaveTextContent('2');

      // Disconnessione fisica involontaria
      act(() => {
        dev.dispatchDisconnected();
      });

      expect(screen.getByTestId('status')).toHaveTextContent('disconnected');
      expect(screen.getByTestId('connected')).toHaveTextContent('false');
      expect(screen.getByTestId('can-reconnect')).toHaveTextContent('true');
      expect(screen.getByTestId('disconnect-reason')).toHaveTextContent('unexpected');
      expect(screen.getByTestId('device-name')).toHaveTextContent('Polar Drop');
      expect(screen.getByTestId('samples-count')).toHaveTextContent('2');

      // Riconnessione rapida senza requestDevice()
      let reconnected = false;
      await act(async () => {
        reconnected = await latestHr.reconnect();
      });

      expect(reconnected).toBe(true);
      expect(requestDevice).toHaveBeenCalledTimes(1);
      expect(dev.gattConnectMock).toHaveBeenCalledTimes(2);
      expect(screen.getByTestId('status')).toHaveTextContent('connected');
      expect(screen.getByTestId('samples-count')).toHaveTextContent('2');
    });

    it('9. Unmount del Provider durante connessione pendente rimuove risorse ed evita setState post-unmount', async () => {
      const dev = createAdvancedMockBleDevice({ name: 'Unmount Pending' });
      const gattDeferred = createDeferred<BluetoothRemoteGATTServer>();
      dev.gattConnectMock.mockImplementationOnce(() => gattDeferred.promise);

      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice: vi.fn(async () => dev.device) },
      });

      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const view = renderProbe();

      let connectPromise!: Promise<boolean>;
      act(() => {
        connectPromise = latestHr.connect(false);
      });
      await act(async () => {
        await Promise.resolve();
      });

      view.unmount();

      await act(async () => {
        dev.setGattConnected(true);
        gattDeferred.resolve(dev.device.gatt!);
        const res = await connectPromise;
        expect(res).toBe(false);
      });

      expect(dev.getCharListenerCount('characteristicvaluechanged')).toBe(0);
      expect(dev.getDeviceListenerCount('gattserverdisconnected')).toBe(0);
      expect(dev.gattDisconnectMock).toHaveBeenCalled();
      expect(consoleErrorSpy).not.toHaveBeenCalled();
      consoleErrorSpy.mockRestore();
    });

    it('10. Cambio dispositivo A -> B esegue cleanup completo di A prima di collegare B', async () => {
      const orderLog: string[] = [];
      const devA = createAdvancedMockBleDevice({ name: 'Strap A', tag: 'A', orderLog });
      const devB = createAdvancedMockBleDevice({ name: 'Strap B', tag: 'B', orderLog });
      const requestDevice = vi
        .fn()
        .mockResolvedValueOnce(devA.device)
        .mockResolvedValueOnce(devB.device);
      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice },
      });

      renderProbe();

      await act(async () => {
        await latestHr.connect(false);
      });
      await act(async () => {
        await latestHr.connect(false);
      });

      expect(devA.getCharListenerCount('characteristicvaluechanged')).toBe(0);
      expect(devA.getDeviceListenerCount('gattserverdisconnected')).toBe(0);
      expect(devB.getCharListenerCount('characteristicvaluechanged')).toBe(1);
      expect(devB.getDeviceListenerCount('gattserverdisconnected')).toBe(1);

      const idxDisconnectA = orderLog.indexOf('A:gatt.disconnect');
      const idxConnectB = orderLog.indexOf('B:gatt.connect');
      expect(idxDisconnectA).toBeGreaterThan(-1);
      expect(idxConnectB).toBeGreaterThan(idxDisconnectA);
    });
  });

  describe('Sezione Race condition e concorrenza (Scenari 11–15)', () => {
    it('11. Doppio click / chiamate simultanee a connect() vengono gestite deterministicamente senza doppie connessioni', async () => {
      const dev = createAdvancedMockBleDevice({ name: 'Single Strap' });
      const pickerDeferred = createDeferred<BluetoothDevice>();
      const requestDevice = vi.fn(() => pickerDeferred.promise);
      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice },
      });

      renderProbe();

      let p1!: Promise<boolean>;
      let p2!: Promise<boolean>;
      act(() => {
        p1 = latestHr.connect(false);
        p2 = latestHr.connect(false);
      });

      await act(async () => {
        await Promise.resolve();
      });

      expect(requestDevice).toHaveBeenCalledTimes(1);
      await expect(p2).resolves.toBe(false);

      await act(async () => {
        pickerDeferred.resolve(dev.device);
      });
      await expect(p1).resolves.toBe(true);
      expect(screen.getByTestId('status')).toHaveTextContent('connected');
      expect(dev.getCharListenerCount('characteristicvaluechanged')).toBe(1);
      expect(dev.getDeviceListenerCount('gattserverdisconnected')).toBe(1);
    });

    it('12. disconnect() seguito immediatamente da connect() (0ms) serializza teardown prima di iniziare connect()', async () => {
      const orderLog: string[] = [];
      const dev1 = createAdvancedMockBleDevice({ name: 'Strap 1', tag: 'D1', orderLog });
      const dev2 = createAdvancedMockBleDevice({ name: 'Strap 2', tag: 'D2', orderLog });
      const stopDeferred = createDeferred<BluetoothRemoteGATTCharacteristic>();
      dev1.stopNotificationsMock.mockImplementationOnce(async () => {
        orderLog.push('D1:stopNotifications:start');
        const c = await stopDeferred.promise;
        orderLog.push('D1:stopNotifications:done');
        return c;
      });

      const requestDevice = vi
        .fn()
        .mockResolvedValueOnce(dev1.device)
        .mockResolvedValueOnce(dev2.device);
      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice },
      });

      renderProbe();
      await act(async () => {
        await latestHr.connect(false);
      });

      let pDisc!: Promise<void>;
      let pConn!: Promise<boolean>;
      act(() => {
        pDisc = latestHr.disconnect();
        pConn = latestHr.connect(false);
      });

      await act(async () => {
        await Promise.resolve();
      });
      // Finché stopNotifications di D1 non completa, requestDevice per D2 NON è partito
      expect(requestDevice).toHaveBeenCalledTimes(1);

      await act(async () => {
        stopDeferred.resolve(dev1.characteristic);
        await pDisc;
        await pConn;
      });

      expect(screen.getByTestId('status')).toHaveTextContent('connected');
      expect(screen.getByTestId('device-name')).toHaveTextContent('Strap 2');
      expect(orderLog.indexOf('D1:gatt.disconnect')).toBeLessThan(orderLog.indexOf('D2:gatt.connect'));
    });

    it('13. Catch tardivo di tentativo lento A interrotto NON sovrascrive stato/device/errore di tentativo B', async () => {
      const devA = createAdvancedMockBleDevice({ name: 'Slow A' });
      const slowGatt = createDeferred<BluetoothRemoteGATTServer>();
      devA.gattConnectMock.mockImplementationOnce(() => slowGatt.promise);

      const devB = createAdvancedMockBleDevice({ name: 'Fast B' });
      const requestDevice = vi
        .fn()
        .mockResolvedValueOnce(devA.device)
        .mockResolvedValueOnce(devB.device);

      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice },
      });

      renderProbe();

      let promiseA!: Promise<boolean>;
      act(() => {
        promiseA = latestHr.connect(false);
      });
      await act(async () => {
        await Promise.resolve();
      });

      // Interrompi A con disconnect() e avvia subito B
      await act(async () => {
        await latestHr.disconnect();
        await latestHr.connect(false);
      });

      expect(screen.getByTestId('status')).toHaveTextContent('connected');
      expect(screen.getByTestId('device-name')).toHaveTextContent('Fast B');
      expect(screen.getByTestId('error-msg')).toHaveTextContent('null');

      // Ora A rigetta tardivamente
      await act(async () => {
        slowGatt.reject(new Error('Late GATT timeout from A'));
        await expect(promiseA).resolves.toBe(false);
      });

      expect(screen.getByTestId('status')).toHaveTextContent('connected');
      expect(screen.getByTestId('connected')).toHaveTextContent('true');
      expect(screen.getByTestId('device-name')).toHaveTextContent('Fast B');
      expect(screen.getByTestId('error-msg')).toHaveTextContent('null');
    });

    it('14. Evento gattserverdisconnected ritardato da tentativo precedente sullo stesso BluetoothDevice cached non abbatte nuova connessione', async () => {
      const cachedDev = createAdvancedMockBleDevice({ name: 'Cached Polar H10' });
      const requestDevice = vi.fn(async () => cachedDev.device);
      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice },
      });

      renderProbe();

      // Tentativo 1
      await act(async () => {
        await latestHr.connect(false);
      });
      const oldListeners = cachedDev.getDeviceListeners('gattserverdisconnected');
      expect(oldListeners).toHaveLength(1);
      const staleListenerFromAttempt1 = oldListeners[0];

      // Simula cambio / riconnessione sullo stesso oggetto BluetoothDevice cached
      await act(async () => {
        await latestHr.connect(false);
      });
      expect(screen.getByTestId('status')).toHaveTextContent('connected');
      expect(cachedDev.device.gatt!.connected).toBe(true);

      // Emette in ritardo il vecchio listener (e anche un evento mentre gatt.connected è true)
      act(() => {
        staleListenerFromAttempt1({ target: cachedDev.device } as unknown as Event);
        const currentListeners = cachedDev.getDeviceListeners('gattserverdisconnected');
        currentListeners.forEach(fn => fn({ target: cachedDev.device } as unknown as Event));
      });

      expect(screen.getByTestId('status')).toHaveTextContent('connected');
      expect(screen.getByTestId('connected')).toHaveTextContent('true');
      expect(screen.getByTestId('device-name')).toHaveTextContent('Cached Polar H10');
    });

    it('15. Errore in operazione GATT (stopNotifications/gatt.disconnect) non blocca la coda successiva', async () => {
      const dev1 = createAdvancedMockBleDevice({ name: 'Broken Teardown' });
      dev1.stopNotificationsMock.mockRejectedValueOnce(new Error('stopNotifications failed'));
      dev1.gattDisconnectMock.mockImplementationOnce(() => {
        dev1.setGattConnected(false);
        throw new Error('gatt.disconnect sync failure');
      });

      const dev2 = createAdvancedMockBleDevice({ name: 'Next Clean Strap' });
      const requestDevice = vi
        .fn()
        .mockResolvedValueOnce(dev1.device)
        .mockResolvedValueOnce(dev2.device);
      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice },
      });

      renderProbe();
      await act(async () => {
        await latestHr.connect(false);
      });

      await act(async () => {
        await latestHr.disconnect();
      });
      expect(screen.getByTestId('status')).toHaveTextContent('idle');

      let ok = false;
      await act(async () => {
        ok = await latestHr.connect(false);
      });
      expect(ok).toBe(true);
      expect(screen.getByTestId('status')).toHaveTextContent('connected');
      expect(screen.getByTestId('device-name')).toHaveTextContent('Next Clean Strap');
    });
  });

  describe('Sezione Sessioni e policy app-level (Scenari 16–20)', () => {
    it('16–20. Policy BLE A: finishWorkout, discardActiveWorkout, cambio cardio->pesi, modali e pacchetti fuori sessione mantengono BLE attiva e isolano campioni', async () => {
      const dev = createAdvancedMockBleDevice({ name: 'Persistent H10' });
      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice: vi.fn(async () => dev.device) },
      });

      renderProbe();
      await act(async () => {
        await latestHr.connect(false);
      });

      // Scenario 20: pacchetto senza sessione attiva aggiorna currentBpm ma NON crea campioni orfani
      act(() => {
        dev.emitHr(72);
      });
      expect(screen.getByTestId('current-bpm')).toHaveTextContent('72');
      expect(screen.getByTestId('samples-count')).toHaveTextContent('0');
      expect(latestHr.getSessionData()).toBeUndefined();

      // Scenario 19: apertura/chiusura modali mantiene connessione invariata
      fireEvent.click(screen.getByText('Toggle Modal'));
      expect(screen.getByText('Disconnetti Fascia Cardio')).toBeInTheDocument();
      fireEvent.click(screen.getByText('Toggle Modal'));
      fireEvent.click(screen.getByText('Toggle Setup'));
      expect(screen.getByText('Dettagli Fascia')).toBeInTheDocument();
      fireEvent.click(screen.getByText('Toggle Setup'));
      expect(screen.getByTestId('connected')).toHaveTextContent('true');

      // Scenario 16: sessione cardio -> finishWorkout conserva BLE connessa
      act(() => {
        latestWorkout.startCardioWorkout({
          activity: 'vogatore',
          activityLabel: 'Vogatore',
          mode: 'steady',
          targetDurationMin: 15,
        });
      });
      const cardioSessionId = screen.getByTestId('active-session-id').textContent!;

      act(() => {
        vi.advanceTimersByTime(1000);
        dev.emitHr(150);
      });
      expect(screen.getByTestId('samples-count')).toHaveTextContent('1');

      act(() => {
        latestWorkout.finishWorkout(latestHr.getSessionData());
        latestHr.resetSessionData();
      });
      expect(screen.getByTestId('logs-count')).toHaveTextContent('1');
      expect(screen.getByTestId('connected')).toHaveTextContent('true');
      expect(dev.gattDisconnectMock).not.toHaveBeenCalled();
      expect(screen.getByTestId('samples-count')).toHaveTextContent('0');

      // Scenario 18: avvio immediato scheda pesi usa nuovo sessionId senza riconnettere BLE
      act(() => {
        vi.advanceTimersByTime(1000);
        latestWorkout.startWorkout(latestWorkout.routines[0].id);
      });
      const weightsSessionId = screen.getByTestId('active-session-id').textContent!;
      expect(weightsSessionId).not.toBe(cardioSessionId);
      expect(screen.getByTestId('connected')).toHaveTextContent('true');

      act(() => {
        vi.advanceTimersByTime(1000);
        dev.emitHr(135);
      });
      expect(latestHr.samples).toHaveLength(1);
      expect(latestHr.samples[0].sessionId).toBe(weightsSessionId);

      // Scenario 17: discardActiveWorkout mantiene BLE connessa
      act(() => {
        latestWorkout.discardActiveWorkout();
        latestHr.resetSessionData();
      });
      expect(screen.getByTestId('active-session-id')).toHaveTextContent('none');
      expect(screen.getByTestId('connected')).toHaveTextContent('true');
      expect(dev.gattDisconnectMock).not.toHaveBeenCalled();
    });

    it('ActiveCardioWorkoutView espone stato interrotto e pulsante Riconnetti a 1 tocco', async () => {
      const dev = createAdvancedMockBleDevice({ name: 'Cardio Drop H10' });
      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice: vi.fn(async () => dev.device) },
      });

      const CardioUiWrapper: React.FC = () => {
        const workout = useWorkout();
        const hr = useHeartRate();
        latestWorkout = workout;
        latestHr = hr;
        return <ActiveCardioWorkoutView />;
      };

      render(
        <ThemeProvider>
          <WorkoutProvider>
            <HeartRateProvider>
              <CardioUiWrapper />
            </HeartRateProvider>
          </WorkoutProvider>
        </ThemeProvider>
      );

      act(() => {
        latestWorkout.startCardioWorkout({
          activity: 'corsa',
          activityLabel: 'Corsa',
          mode: 'steady',
          targetDurationMin: 20,
        });
      });

      await act(async () => {
        await latestHr.connect(false);
      });

      act(() => {
        dev.dispatchDisconnected();
      });

      expect(screen.getByText('Cardio Drop H10 · Interrotta')).toBeInTheDocument();
      const reconnectBtn = screen.getByRole('button', { name: 'Riconnetti' });
      await act(async () => {
        fireEvent.click(reconnectBtn);
      });
      expect(latestHr.connectionStatus).toBe('connected');
    });
  });

  describe('Sezione Ripresa foreground e riconnessione (Scenari 21–24)', () => {
    it('21. Ritorno in foreground con gatt.connected === false aggiorna stato a disconnected senza perdere campioni', async () => {
      const dev = createAdvancedMockBleDevice({ name: 'Silent Drop Strap' });
      const requestDevice = vi.fn(async () => dev.device);
      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice },
      });

      renderProbe();
      await act(async () => {
        await latestHr.connect(false);
      });

      // Senza sessione attiva: simuliamo perdita silenziosa in background
      act(() => {
        setDocumentVisibility('hidden');
        dev.setGattConnected(false);
        setDocumentVisibility('visible');
      });

      expect(screen.getByTestId('status')).toHaveTextContent('disconnected');
      expect(screen.getByTestId('connected')).toHaveTextContent('false');
      expect(screen.getByTestId('can-reconnect')).toHaveTextContent('true');
      expect(screen.getByTestId('device-name')).toHaveTextContent('Silent Drop Strap');
      expect(requestDevice).toHaveBeenCalledTimes(1);
    });

    it('22–23. Ritorno in foreground con sessione attiva e disconnessione precedente esegue al massimo 1 reconnect controllato senza loop né requestDevice', async () => {
      const dev = createAdvancedMockBleDevice({ name: 'FG Recover Strap' });
      const requestDevice = vi.fn(async () => dev.device);
      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice },
      });

      renderProbe();
      act(() => {
        latestWorkout.startCardioWorkout({
          activity: 'vogatore',
          activityLabel: 'Vogatore',
          mode: 'steady',
          targetDurationMin: 20,
        });
      });

      await act(async () => {
        await latestHr.connect(false);
      });

      act(() => {
        dev.emitHr(144);
      });
      expect(screen.getByTestId('samples-count')).toHaveTextContent('1');

      // La prossima reconnect fallirà per verificare che non ci siano loop infiniti
      dev.gattConnectMock.mockRejectedValueOnce(new Error('NetworkError: out of range'));

      // Drop silenzioso in background
      act(() => {
        setDocumentVisibility('hidden');
        dev.setGattConnected(false);
      });

      await act(async () => {
        setDocumentVisibility('visible');
        window.dispatchEvent(new Event('pageshow'));
        setDocumentVisibility('hidden');
        setDocumentVisibility('visible');
        window.dispatchEvent(new Event('pageshow'));
      });

      // 1 connect iniziale + esattamente 1 tentativo controllato al rientro in foreground
      expect(dev.gattConnectMock).toHaveBeenCalledTimes(2);
      expect(requestDevice).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('samples-count')).toHaveTextContent('1');
      expect(screen.getByTestId('can-reconnect')).toHaveTextContent('true');
    });

    it('24a. Supporta navigator.bluetooth.getDevices() popolando dispositivo autorizzato per riconnessione rapida', async () => {
      const authorizedDev = createAdvancedMockBleDevice({ name: 'Pre-authorized H10' });
      const requestDevice = vi.fn();
      const getDevices = vi.fn(async () => [authorizedDev.device]);
      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice, getDevices },
      });

      renderProbe();

      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(getDevices).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('status')).toHaveTextContent('disconnected');
      expect(screen.getByTestId('connected')).toHaveTextContent('false');
      expect(screen.getByTestId('can-reconnect')).toHaveTextContent('true');
      expect(screen.getByTestId('device-name')).toHaveTextContent('Pre-authorized H10');

      let ok = false;
      await act(async () => {
        ok = await latestHr.reconnect();
      });
      expect(ok).toBe(true);
      expect(requestDevice).not.toHaveBeenCalled();
      expect(screen.getByTestId('status')).toHaveTextContent('connected');
    });

    it('24b. Gestisce senza crash getDevices() assente o in errore', async () => {
      const getDevices = vi.fn(async () => {
        throw new Error('Permissions disabled');
      });
      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice: vi.fn(), getDevices },
      });

      renderProbe();

      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(getDevices).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('status')).toHaveTextContent('idle');
      expect(screen.getByTestId('error-msg')).toHaveTextContent('null');
    });
  });

  describe('Matrice B.1.5 — GattSessionRecord, Neutralizzazione, Race & Remount (M1–M21)', () => {
    it('M1. Connect e reconnect concorrenti in entrambe le direzioni (I1, I6, I7)', async () => {
      const dev = createAdvancedMockBleDevice({ name: 'Dual Concurrency' });
      const pickerDeferred = createDeferred<BluetoothDevice>();
      const slowGatt = createDeferred<BluetoothRemoteGATTServer>();
      const requestDevice = vi.fn(() => pickerDeferred.promise);
      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice },
      });

      renderProbe();

      // Direzione 1: connessione riuscita -> drop -> reconnect in flight -> connect() concorrente ignorato
      await act(async () => {
        pickerDeferred.resolve(dev.device);
      });

      const picker2 = createDeferred<BluetoothDevice>();
      requestDevice.mockImplementationOnce(() => picker2.promise);

      let pConn!: Promise<boolean>;
      let pRecWhileConn!: Promise<boolean>;
      act(() => {
        pConn = latestHr.connect(false);
        pRecWhileConn = latestHr.reconnect();
      });

      await expect(pRecWhileConn).resolves.toBe(false);
      await act(async () => {
        picker2.resolve(dev.device);
        await expect(pConn).resolves.toBe(true);
      });

      // Drop involontario -> attendi teardown accodato -> ora avvia reconnect lento, poi connect() concorrente deve essere ignorato
      await act(async () => {
        dev.dispatchDisconnected();
        await flushMicrotasks();
      });
      dev.gattConnectMock.mockImplementationOnce(() => slowGatt.promise);

      let pRec!: Promise<boolean>;
      let pConnWhileRec!: Promise<boolean>;
      act(() => {
        pRec = latestHr.reconnect();
        pConnWhileRec = latestHr.connect(false);
      });

      await expect(pConnWhileRec).resolves.toBe(false);
      expect(requestDevice).toHaveBeenCalledTimes(1);

      await act(async () => {
        dev.setGattConnected(true);
        slowGatt.resolve(dev.device.gatt!);
        await expect(pRec).resolves.toBe(true);
      });

      expect(dev.gattConnectMock).toHaveBeenCalledTimes(2);
      expect(dev.getCharListenerCount('characteristicvaluechanged')).toBe(1);
      expect(dev.getDeviceListenerCount('gattserverdisconnected')).toBe(1);
      expect(unresolvedRecordsByDevice.size).toBe(0);
    });

    it('M2. Disconnect durante gatt.connect() blocca device finché Promise non risolve e poi neutralizza (I3, I5, I9, I10)', async () => {
      const dev = createAdvancedMockBleDevice({ name: 'Pending Connect' });
      const slowGatt = createDeferred<BluetoothRemoteGATTServer>();
      dev.gattConnectMock.mockImplementationOnce(() => slowGatt.promise);

      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice: vi.fn(async () => dev.device) },
      });

      renderProbe();

      let pConn!: Promise<boolean>;
      act(() => {
        pConn = latestHr.connect(false);
      });
      await act(async () => {
        await Promise.resolve();
      });

      await act(async () => {
        await latestHr.disconnect();
      });

      expect(screen.getByTestId('status')).toHaveTextContent('idle');
      expect(screen.getByTestId('connected')).toHaveTextContent('false');
      expect(screen.getByTestId('has-unresolved')).toHaveTextContent('true');
      expect(isDeviceTransportBlocked(dev.device)).toBe(true);

      const [pendingRecord] = getUnresolvedRecordsForDevice(dev.device);
      expect(pendingRecord.handshakeSettled).toBe(false);
      expect(pendingRecord.transportNeutralized).toBe(false);

      let neutralizedDone = false;
      void pendingRecord.neutralizedPromise.then(() => {
        neutralizedDone = true;
      });

      await act(async () => {
        dev.setGattConnected(true);
        slowGatt.resolve(dev.device.gatt!);
        await expect(pConn).resolves.toBe(false);
      });

      expect(neutralizedDone).toBe(true);
      expect(pendingRecord.handshakeSettled).toBe(true);
      expect(pendingRecord.transportNeutralized).toBe(true);
      expect(dev.gattDisconnectMock).toHaveBeenCalled();
      expect(dev.getDeviceListenerCount('gattserverdisconnected')).toBe(0);
      expect(unresolvedRecordsByDevice.size).toBe(0);
      expect(screen.getByTestId('has-unresolved')).toHaveTextContent('false');
    });

    it('M3. Disconnect durante discovery del servizio impedisce promozione e neutralizza via attemptFinalizeNeutralization (I1, I3, I6, I8)', async () => {
      const dev = createAdvancedMockBleDevice({ name: 'Discovery Abort' });
      const serviceDeferred = createDeferred<BluetoothRemoteGATTService>();
      dev.getPrimaryServiceMock.mockImplementationOnce(() => serviceDeferred.promise);

      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice: vi.fn(async () => dev.device) },
      });

      renderProbe();

      let pConn!: Promise<boolean>;
      act(() => {
        pConn = latestHr.connect(false);
      });
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });

      await act(async () => {
        await latestHr.disconnect();
      });
      expect(isDeviceTransportBlocked(dev.device)).toBe(true);
      const [rec] = getUnresolvedRecordsForDevice(dev.device);

      await act(async () => {
        serviceDeferred.resolve({
          getCharacteristic: dev.getCharacteristicMock,
        } as unknown as BluetoothRemoteGATTService);
        await expect(pConn).resolves.toBe(false);
      });

      expect(rec.phase).toBe('closed');
      expect(rec.transportNeutralized).toBe(true);
      expect(dev.startNotificationsMock).not.toHaveBeenCalled();
      expect(dev.gattDisconnectMock).toHaveBeenCalled();
      expect(dev.getCharListenerCount('characteristicvaluechanged')).toBe(0);
      expect(dev.getDeviceListenerCount('gattserverdisconnected')).toBe(0);
      expect(screen.getByTestId('status')).toHaveTextContent('idle');
      expect(unresolvedRecordsByDevice.size).toBe(0);
    });

    it('M4. Disconnect durante startNotifications() attende risoluzione tardiva, chiama stopNotifications e disconnectGattSafe (I3, I6, I7, I8)', async () => {
      const orderLog: string[] = [];
      const dev = createAdvancedMockBleDevice({
        name: 'StartNotif Abort',
        tag: 'SN',
        orderLog,
      });
      const startNotifDeferred = createDeferred<BluetoothRemoteGATTCharacteristic>();
      dev.startNotificationsMock.mockImplementationOnce(() => {
        orderLog.push('SN:startNotifications:begin');
        return startNotifDeferred.promise;
      });

      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice: vi.fn(async () => dev.device) },
      });

      renderProbe();

      let pConn!: Promise<boolean>;
      act(() => {
        pConn = latestHr.connect(false);
      });
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
      });

      await act(async () => {
        await latestHr.disconnect();
      });
      expect(isDeviceTransportBlocked(dev.device)).toBe(true);
      const [rec] = getUnresolvedRecordsForDevice(dev.device);
      let neutralizedResolved = false;
      void rec.neutralizedPromise.then(() => {
        neutralizedResolved = true;
      });

      await act(async () => {
        startNotifDeferred.resolve(dev.characteristic);
        await expect(pConn).resolves.toBe(false);
      });

      expect(neutralizedResolved).toBe(true);
      expect(rec.transportNeutralized).toBe(true);
      expect(dev.stopNotificationsMock).toHaveBeenCalledTimes(1);
      expect(dev.gattDisconnectMock).toHaveBeenCalled();
      expect(dev.getCharListenerCount('characteristicvaluechanged')).toBe(0);
      expect(dev.getDeviceListenerCount('gattserverdisconnected')).toBe(0);
      expect(orderLog.indexOf('SN:stopNotifications')).toBeGreaterThan(-1);
      expect(orderLog.lastIndexOf('SN:gatt.disconnect')).toBeGreaterThan(
        orderLog.indexOf('SN:stopNotifications')
      );
      expect(unresolvedRecordsByDevice.size).toBe(0);
    });

    it('M5. Disconnect durante lettura batteria non blocca promozione né sovrascrive stato post-disconnect (I2, I9, I10)', async () => {
      const dev = createAdvancedMockBleDevice({ name: 'Slow Battery' });
      const batteryDeferred = createDeferred<DataView>();
      dev.batteryReadValueMock.mockImplementationOnce(() => batteryDeferred.promise);

      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice: vi.fn(async () => dev.device) },
      });

      renderProbe();

      await act(async () => {
        await expect(latestHr.connect(false)).resolves.toBe(true);
      });
      expect(screen.getByTestId('status')).toHaveTextContent('connected');
      expect(screen.getByTestId('battery')).toHaveTextContent('null');

      await act(async () => {
        await latestHr.disconnect();
      });
      expect(screen.getByTestId('status')).toHaveTextContent('idle');

      await act(async () => {
        const buf = new ArrayBuffer(1);
        new DataView(buf).setUint8(0, 17);
        batteryDeferred.resolve(new DataView(buf));
        await Promise.resolve();
      });

      expect(screen.getByTestId('status')).toHaveTextContent('idle');
      expect(screen.getByTestId('battery')).toHaveTextContent('null');
      expect(unresolvedRecordsByDevice.size).toBe(0);
    });

    it('M6 & M18. Disconnect manuale seguito immediatamente (0ms) da reconnect() impedisce riuso dispositivo dimenticato (I5, I6, I9)', async () => {
      const dev = createAdvancedMockBleDevice({ name: 'Forget Me' });
      const stopDeferred = createDeferred<BluetoothRemoteGATTCharacteristic>();
      dev.stopNotificationsMock.mockImplementationOnce(() => stopDeferred.promise);

      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice: vi.fn(async () => dev.device) },
      });

      renderProbe();
      await act(async () => {
        await latestHr.connect(false);
      });
      expect(dev.gattConnectMock).toHaveBeenCalledTimes(1);

      let pDisc!: Promise<void>;
      let pRec!: Promise<boolean>;
      act(() => {
        pDisc = latestHr.disconnect();
        pRec = latestHr.reconnect();
      });

      await expect(pRec).resolves.toBe(false);
      expect(manuallyDisconnectedDevices.has(dev.device)).toBe(true);
      expect(screen.getByTestId('can-reconnect')).toHaveTextContent('false');

      await act(async () => {
        stopDeferred.resolve(dev.characteristic);
        await pDisc;
      });

      expect(dev.gattConnectMock).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('status')).toHaveTextContent('idle');
      expect(screen.getByTestId('can-reconnect')).toHaveTextContent('false');
      expect(unresolvedRecordsByDevice.size).toBe(0);
    });

    it('M7. Connect lento, disconnect e nuovo connect sullo stesso dispositivo attende neutralizzazione prima di chiamare gatt.connect() (I3, I5, I6, I8)', async () => {
      const dev = createAdvancedMockBleDevice({ name: 'Cached Slow Strap' });
      const slowGatt1 = createDeferred<BluetoothRemoteGATTServer>();
      dev.gattConnectMock.mockImplementationOnce(() => slowGatt1.promise);

      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice: vi.fn(async () => dev.device) },
      });

      renderProbe();

      let pConn1!: Promise<boolean>;
      act(() => {
        pConn1 = latestHr.connect(false);
      });
      await act(async () => {
        await Promise.resolve();
      });
      expect(dev.gattConnectMock).toHaveBeenCalledTimes(1);

      await act(async () => {
        await latestHr.disconnect();
      });
      expect(isDeviceTransportBlocked(dev.device)).toBe(true);

      // Secondo connect sceglie esattamente lo stesso dispositivo mentre slowGatt1 è ancora pendente
      let pConn2!: Promise<boolean>;
      act(() => {
        pConn2 = latestHr.connect(false);
      });
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });

      // Non può aver chiamato una seconda gatt.connect() finché slowGatt1 non è neutralizzato
      expect(dev.gattConnectMock).toHaveBeenCalledTimes(1);

      // Ora slowGatt1 risolve tardivamente -> cleanup orfano -> sblocco -> pConn2 procede e riesce
      await act(async () => {
        dev.setGattConnected(true);
        slowGatt1.resolve(dev.device.gatt!);
        await expect(pConn1).resolves.toBe(false);
        await expect(pConn2).resolves.toBe(true);
      });

      expect(dev.gattConnectMock).toHaveBeenCalledTimes(2);
      expect(screen.getByTestId('status')).toHaveTextContent('connected');
      expect(unresolvedRecordsByDevice.size).toBe(0);
    });

    it('M8. Risoluzione e rigetto tardivo della Promise del vecchio tentativo puliscono solo orfano senza toccare il nuovo (I2, I7, I8, I10)', async () => {
      const devA = createAdvancedMockBleDevice({ name: 'Orphan Resolve A' });
      const slowGattA = createDeferred<BluetoothRemoteGATTServer>();
      devA.gattConnectMock.mockImplementationOnce(() => slowGattA.promise);

      const devB = createAdvancedMockBleDevice({ name: 'Active B' });
      const requestDevice = vi
        .fn()
        .mockResolvedValueOnce(devA.device)
        .mockResolvedValueOnce(devB.device);
      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice },
      });

      renderProbe();

      let pA!: Promise<boolean>;
      act(() => {
        pA = latestHr.connect(false);
      });
      await act(async () => {
        await Promise.resolve();
      });

      await act(async () => {
        await latestHr.disconnect();
        await expect(latestHr.connect(false)).resolves.toBe(true);
      });

      expect(screen.getByTestId('device-name')).toHaveTextContent('Active B');
      expect(isDeviceTransportBlocked(devA.device)).toBe(true);

      // Risoluzione tardiva di A con connessione fisica materializzata
      await act(async () => {
        devA.setGattConnected(true);
        slowGattA.resolve(devA.device.gatt!);
        await expect(pA).resolves.toBe(false);
      });

      expect(devA.gattDisconnectMock).toHaveBeenCalled();
      expect(devA.device.gatt!.connected).toBe(false);
      expect(devA.getDeviceListenerCount('gattserverdisconnected')).toBe(0);
      expect(isDeviceTransportBlocked(devA.device)).toBe(false);
      expect(screen.getByTestId('status')).toHaveTextContent('connected');
      expect(screen.getByTestId('device-name')).toHaveTextContent('Active B');
    });

    it('M9. Evento gattserverdisconnected anticipato pre-connect non invalida connessione valida successiva (I1, I7)', async () => {
      const dev = createAdvancedMockBleDevice({ name: 'Early Event Strap' });
      const gattDeferred = createDeferred<BluetoothRemoteGATTServer>();
      dev.gattConnectMock.mockImplementationOnce(() => gattDeferred.promise);

      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice: vi.fn(async () => dev.device) },
      });

      renderProbe();

      let pConn!: Promise<boolean>;
      act(() => {
        pConn = latestHr.connect(false);
      });
      await act(async () => {
        await Promise.resolve();
      });

      // Evento anticipato con gatt.connected ancora false prima che gatt.connect() completi
      act(() => {
        dev.dispatchDisconnected();
      });
      expect(isDeviceTransportBlocked(dev.device)).toBe(false);

      // Poi gatt.connect() completa con connected = true
      await act(async () => {
        dev.setGattConnected(true);
        gattDeferred.resolve(dev.device.gatt!);
        await expect(pConn).resolves.toBe(true);
      });

      expect(screen.getByTestId('status')).toHaveTextContent('connected');
      act(() => {
        dev.emitHr(148);
      });
      expect(screen.getByTestId('current-bpm')).toHaveTextContent('148');
      expect(unresolvedRecordsByDevice.size).toBe(0);
    });

    it('M10. Disconnessione reale durante handshake seguita da risoluzione tardiva non promuove mai ad active (I1, I3, I7, I8, I10)', async () => {
      const dev = createAdvancedMockBleDevice({ name: 'Drop Mid-Handshake' });
      const serviceDeferred = createDeferred<BluetoothRemoteGATTService>();
      dev.getPrimaryServiceMock.mockImplementationOnce(() => serviceDeferred.promise);

      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice: vi.fn(async () => dev.device) },
      });

      renderProbe();

      let pConn!: Promise<boolean>;
      act(() => {
        pConn = latestHr.connect(false);
      });
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });

      // gatt.connect() è già riuscito, ora arriva disconnessione fisica reale durante discovery
      act(() => {
        dev.dispatchDisconnected();
      });

      expect(screen.getByTestId('status')).toHaveTextContent('disconnected');
      expect(screen.getByTestId('can-reconnect')).toHaveTextContent('true');
      expect(isDeviceTransportBlocked(dev.device)).toBe(true);
      const [rec] = getUnresolvedRecordsForDevice(dev.device);

      // Risoluzione tardiva di getPrimaryService dopo il drop
      await act(async () => {
        serviceDeferred.resolve({
          getCharacteristic: dev.getCharacteristicMock,
        } as unknown as BluetoothRemoteGATTService);
        await expect(pConn).resolves.toBe(false);
      });

      expect(rec.phase).toBe('closed');
      expect(rec.transportNeutralized).toBe(true);
      expect(screen.getByTestId('status')).toHaveTextContent('disconnected');
      expect(screen.getByTestId('connected')).toHaveTextContent('false');
      expect(screen.getByTestId('can-reconnect')).toHaveTextContent('true');
      expect(unresolvedRecordsByDevice.size).toBe(0);
    });

    it('M11. Seconda caduta silenziosa dopo riconnessione foreground riuscita esegue nuovo reconnect controllato (I1, I6)', async () => {
      const dev = createAdvancedMockBleDevice({ name: 'Two Drops Strap' });
      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice: vi.fn(async () => dev.device) },
      });

      renderProbe();
      act(() => {
        latestWorkout.startCardioWorkout({
          activity: 'corsa',
          activityLabel: 'Corsa',
          mode: 'steady',
          targetDurationMin: 20,
        });
      });

      await act(async () => {
        await latestHr.connect(false);
      });
      expect(dev.gattConnectMock).toHaveBeenCalledTimes(1);

      // 1a caduta silenziosa -> foreground recovery riesce
      await act(async () => {
        setDocumentVisibility('hidden');
        dev.setGattConnected(false);
        setDocumentVisibility('visible');
      });
      expect(dev.gattConnectMock).toHaveBeenCalledTimes(2);
      expect(screen.getByTestId('status')).toHaveTextContent('connected');

      // 2a caduta silenziosa -> foreground recovery esegue 1 nuovo reconnect
      await act(async () => {
        setDocumentVisibility('hidden');
        dev.setGattConnected(false);
        setDocumentVisibility('visible');
      });
      expect(dev.gattConnectMock).toHaveBeenCalledTimes(3);
      expect(screen.getByTestId('status')).toHaveTextContent('connected');
      expect(unresolvedRecordsByDevice.size).toBe(0);
    });

    it('M12 & M13. Tentativo A irrisolto non blocca Device B; completamento tardivo A + batteria non alterano B (I1, I2, I4, I5, I6, I7, I8)', async () => {
      const devA = createAdvancedMockBleDevice({
        name: 'Stuck A',
        asyncDisconnectEvent: true,
      });
      const devB = createAdvancedMockBleDevice({
        name: 'Clean B',
        batteryPct: 93,
      });
      const slowGattA = createDeferred<BluetoothRemoteGATTServer>();

      const requestDevice = vi
        .fn()
        .mockResolvedValueOnce(devA.device)
        .mockResolvedValueOnce(devB.device);
      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice },
      });

      renderProbe();

      // Parte A con handshake lento + batteria tardiva su un precedente test di timeout
      devA.gattConnectMock.mockImplementationOnce(() => slowGattA.promise);
      let pA!: Promise<boolean>;
      act(() => {
        pA = latestHr.connect(false);
      });
      await act(async () => {
        await Promise.resolve();
      });

      await act(async () => {
        await latestHr.disconnect();
      });
      expect(isDeviceTransportBlocked(devA.device)).toBe(true);
      expect(screen.getByTestId('has-unresolved')).toHaveTextContent('true');

      // B (diverso da A) si connette subito senza blocchi e riceve BPM
      await act(async () => {
        await expect(latestHr.connect(false)).resolves.toBe(true);
      });
      expect(screen.getByTestId('status')).toHaveTextContent('connected');
      expect(screen.getByTestId('device-name')).toHaveTextContent('Clean B');
      expect(screen.getByTestId('battery')).toHaveTextContent('93');

      act(() => {
        devB.emitHr(152);
      });
      expect(screen.getByTestId('current-bpm')).toHaveTextContent('152');

      // Ora A si risolve tardivamente -> orphan cleanup su A entra in timeout perché asyncDisconnectEvent = true
      act(() => {
        devA.setGattConnected(true);
        slowGattA.resolve(devA.device.gatt!);
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1100);
        await expect(pA).resolves.toBe(false);
      });

      // B è ancora pienamente connesso e riceve BPM mentre A attende conferma fisica
      expect(screen.getByTestId('status')).toHaveTextContent('connected');
      expect(screen.getByTestId('device-name')).toHaveTextContent('Clean B');
      expect(screen.getByTestId('current-bpm')).toHaveTextContent('152');
      expect(isDeviceTransportBlocked(devA.device)).toBe(true);

      // Conferma fisica tardiva su A libera A senza toccare B
      act(() => {
        devA.dispatchDisconnected();
      });
      expect(isDeviceTransportBlocked(devA.device)).toBe(false);
      expect(screen.getByTestId('has-unresolved')).toHaveTextContent('false');
      expect(screen.getByTestId('status')).toHaveTextContent('connected');
      expect(devA.getDeviceListenerCount('gattserverdisconnected')).toBe(0);
    });

    it('M14. Unmount durante startNotifications() evita setState post-unmount e completa teardown orfano (I2, I7, I8)', async () => {
      const dev = createAdvancedMockBleDevice({ name: 'Unmount StartNotif' });
      const startNotifEntered = createDeferred<void>();
      const startNotifDeferred = createDeferred<BluetoothRemoteGATTCharacteristic>();
      dev.startNotificationsMock.mockImplementationOnce(() => {
        startNotifEntered.resolve();
        return startNotifDeferred.promise;
      });

      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice: vi.fn(async () => dev.device) },
      });

      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const view = renderProbe();

      let pConn!: Promise<boolean>;
      act(() => {
        pConn = latestHr.connect(false);
      });
      await act(async () => {
        await startNotifEntered.promise;
      });

      view.unmount();
      expect(isDeviceTransportBlocked(dev.device)).toBe(true);

      await act(async () => {
        startNotifDeferred.resolve(dev.characteristic);
        await expect(pConn).resolves.toBe(false);
      });

      expect(consoleErrorSpy).not.toHaveBeenCalled();
      expect(dev.stopNotificationsMock).toHaveBeenCalled();
      expect(dev.gattDisconnectMock).toHaveBeenCalled();
      expect(dev.getCharListenerCount('characteristicvaluechanged')).toBe(0);
      expect(dev.getDeviceListenerCount('gattserverdisconnected')).toBe(0);
      expect(unresolvedRecordsByDevice.size).toBe(0);
      consoleErrorSpy.mockRestore();
    });

    it('M15. Remount mentre precedente handshake è ancora irrisolto impedisce doppia gatt.connect() sullo stesso device (I1, I3, I5, I8)', async () => {
      const dev = createAdvancedMockBleDevice({ name: 'Remount Protected' });
      const gattConnectEntered = createDeferred<void>();
      const slowGatt1 = createDeferred<BluetoothRemoteGATTServer>();
      dev.gattConnectMock.mockImplementationOnce(() => {
        gattConnectEntered.resolve();
        return slowGatt1.promise;
      });

      const getDevices = vi.fn(async () => [dev.device]);
      const requestDevice = vi.fn(async () => dev.device);
      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice, getDevices },
      });

      const view1 = renderProbe();
      let p1!: Promise<boolean>;
      act(() => {
        p1 = latestHr.connect(false);
      });
      await act(async () => {
        await gattConnectEntered.promise;
      });
      expect(dev.gattConnectMock).toHaveBeenCalledTimes(1);

      // Unmount #1 mentre slowGatt1 è ancora irrisolto
      view1.unmount();
      expect(isDeviceTransportBlocked(dev.device)).toBe(true);

      // Remount immediato #2 con getDevices() che restituisce lo stesso BluetoothDevice
      const view2 = renderProbe();
      await act(async () => {
        await flushMicrotasks();
      });

      expect(screen.getByTestId('selected-blocked')).toHaveTextContent('true');

      // #2 tenta reconnect mentre #1 è ancora irrisolto -> attende e poi rifiuta dopo timeout senza chiamare gatt.connect()
      let pRec2!: Promise<boolean>;
      act(() => {
        pRec2 = latestHr.reconnect();
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1100);
        await expect(pRec2).resolves.toBe(false);
      });
      expect(dev.gattConnectMock).toHaveBeenCalledTimes(1);

      // Ora #1 si risolve tardivamente e neutralizza il trasporto
      await act(async () => {
        dev.setGattConnected(true);
        slowGatt1.resolve(dev.device.gatt!);
        await expect(p1).resolves.toBe(false);
      });
      expect(isDeviceTransportBlocked(dev.device)).toBe(false);
      expect(screen.getByTestId('selected-blocked')).toHaveTextContent('false');

      // Ora #2 può riconnettersi regolarmente
      await act(async () => {
        await expect(latestHr.reconnect()).resolves.toBe(true);
      });
      expect(dev.gattConnectMock).toHaveBeenCalledTimes(2);
      expect(screen.getByTestId('status')).toHaveTextContent('connected');
      view2.unmount();
      await act(async () => {
        await flushMicrotasks();
      });
      expect(unresolvedRecordsByDevice.size).toBe(0);
    });

    it('M16 & M17. Timeout teardown con gatt.connected === true mantiene blocco e neutralizzazione tardiva sblocca + aggiorna UI (I4, I5, I6, I7, I8, I10)', async () => {
      const dev = createAdvancedMockBleDevice({
        name: 'Timeout Strap',
        asyncDisconnectEvent: true,
      });
      const requestDevice = vi.fn(async () => dev.device);
      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice },
      });

      const view = renderProbe();
      await act(async () => {
        await expect(latestHr.connect(false)).resolves.toBe(true);
      });
      expect(dev.gattConnectMock).toHaveBeenCalledTimes(1);

      // Avvia disconnect() ma non emettere gattserverdisconnected nei 1000ms
      let pDisc!: Promise<void>;
      act(() => {
        pDisc = latestHr.disconnect();
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1100);
        await pDisc;
      });

      // Il timeout NON è prova di neutralizzazione; UI non deve mostrare 'connected'
      expect(screen.getByTestId('connected')).toHaveTextContent('false');
      expect(screen.getByTestId('status')).toHaveTextContent('error');
      expect(screen.getByTestId('has-unresolved')).toHaveTextContent('true');
      expect(isDeviceTransportBlocked(dev.device)).toBe(true);
      const [rec] = getUnresolvedRecordsForDevice(dev.device);
      expect(rec.transportNeutralized).toBe(false);
      expect(rec.physicalDisconnectConfirmed).toBe(false);
      expect(dev.getDeviceListenerCount('gattserverdisconnected')).toBe(1);

      let neutralizedFired = false;
      void rec.neutralizedPromise.then(() => {
        neutralizedFired = true;
      });

      // Nuovo tentativo sullo stesso device mentre è ancora connesso dopo timeout deve fallire senza gatt.connect()
      let pRetryBlocked!: Promise<boolean>;
      act(() => {
        pRetryBlocked = latestHr.connect(false);
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1100);
        await expect(pRetryBlocked).resolves.toBe(false);
      });
      expect(dev.gattConnectMock).toHaveBeenCalledTimes(1);
      expect(neutralizedFired).toBe(false);

      // M17: Neutralizzazione tardiva quando OS emette finalmente gattserverdisconnected
      await act(async () => {
        dev.dispatchDisconnected();
        await Promise.resolve();
      });

      expect(neutralizedFired).toBe(true);
      expect(rec.transportNeutralized).toBe(true);
      expect(rec.phase).toBe('closed');
      expect(dev.getDeviceListenerCount('gattserverdisconnected')).toBe(0);
      expect(isDeviceTransportBlocked(dev.device)).toBe(false);
      expect(screen.getByTestId('has-unresolved')).toHaveTextContent('false');
      expect(screen.getByTestId('status')).toHaveTextContent('idle');

      // Ora una nuova connessione sullo stesso dispositivo riesce regolarmente
      await act(async () => {
        await expect(latestHr.connect(false)).resolves.toBe(true);
      });
      expect(dev.gattConnectMock).toHaveBeenCalledTimes(2);
      expect(screen.getByTestId('status')).toHaveTextContent('connected');
      expect(unresolvedRecordsByDevice.size).toBe(0);

      // Cleanup esplicito su mock con asyncDisconnectEvent: true per non lasciare record pendenti ai test successivi
      view.unmount();
      await act(async () => {
        dev.dispatchDisconnected();
        await Promise.resolve();
      });
      expect(unresolvedRecordsByDevice.size).toBe(0);
    });

    it('M19. Annullamento del picker con dispositivo precedentemente autorizzato preserva selezione e stato disconnected (I2, I9, I10)', async () => {
      const devA = createAdvancedMockBleDevice({ name: 'Retained A' });
      const cancelErr = new Error('User cancelled the requestDevice() chooser.');
      cancelErr.name = 'NotFoundError';

      const requestDevice = vi
        .fn()
        .mockResolvedValueOnce(devA.device)
        .mockRejectedValueOnce(cancelErr);
      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice },
      });

      renderProbe();
      await act(async () => {
        await latestHr.connect(false);
      });
      act(() => {
        devA.dispatchDisconnected();
      });
      expect(screen.getByTestId('status')).toHaveTextContent('disconnected');
      expect(screen.getByTestId('can-reconnect')).toHaveTextContent('true');

      // Utente apre picker ma annulla -> devA deve restare selezionato per reconnect
      await act(async () => {
        await expect(latestHr.connect(false)).resolves.toBe(false);
      });

      expect(screen.getByTestId('status')).toHaveTextContent('disconnected');
      expect(screen.getByTestId('can-reconnect')).toHaveTextContent('true');
      expect(screen.getByTestId('device-name')).toHaveTextContent('Retained A');

      await act(async () => {
        await expect(latestHr.reconnect()).resolves.toBe(true);
      });
      expect(screen.getByTestId('status')).toHaveTextContent('connected');
      expect(unresolvedRecordsByDevice.size).toBe(0);
    });

    it('M20. Race tra disconnessione fisica e registrazione neutralizationListener non lascia record bloccato (I4, I7, I8)', async () => {
      const dev = createAdvancedMockBleDevice({ name: 'Race Listener Strap' });
      dev.setGattConnected(true);
      const rec = createGattSessionRecord(dev.device, 1);
      rec.teardownRequested = true;
      rec.teardownOwner = 'disconnect';
      rec.handshakeSettled = true;
      rec.hardwareTeardownCompleted = true;
      rec.phase = 'tearing_down';
      unresolvedRecordsByDevice.set(dev.device, new Set([rec]));

      // Simula disconnessione avvenuta nell'istante esatto della registrazione del listener
      const originalAdd = dev.device.addEventListener;
      (dev.device.addEventListener as ReturnType<typeof vi.fn>).mockImplementationOnce(
        (type: string, cb: EventListener) => {
          originalAdd.call(dev.device, type, cb);
          dev.setGattConnected(false);
        }
      );

      let finalizedPromiseDone = false;
      void rec.neutralizedPromise.then(() => {
        finalizedPromiseDone = true;
      });

      attachNeutralizationListener(rec);
      await Promise.resolve();

      expect(finalizedPromiseDone).toBe(true);
      expect(rec.transportNeutralized).toBe(true);
      expect(rec.phase).toBe('closed');
      expect(rec.neutralizationListener).toBeNull();
      expect(dev.getDeviceListenerCount('gattserverdisconnected')).toBe(0);
      expect(isDeviceTransportBlocked(dev.device)).toBe(false);
    });

    it('M21. disconnectGattSafe riporta reason esplicito e HeartRateModal/CardioSetupModal mostrano blocco selettivo (I4, I5, I10)', async () => {
      const devSync = createAdvancedMockBleDevice({ name: 'Sync Dev' });
      devSync.setGattConnected(true);
      const syncRes = await disconnectGattSafe(devSync.device, null, 200);
      expect(syncRes).toEqual({ confirmed: true, reason: 'sync-disconnected' });

      const devTimeout = createAdvancedMockBleDevice({
        name: 'Timeout Dev',
        asyncDisconnectEvent: true,
      });
      devTimeout.setGattConnected(true);
      const timeoutPromise = disconnectGattSafe(devTimeout.device, null, 200);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(200);
      });
      await expect(timeoutPromise).resolves.toEqual({
        confirmed: false,
        reason: 'timeout-still-connected',
      });
      expect(devTimeout.getDeviceListenerCount('gattserverdisconnected')).toBe(0);

      // Verifica UI modali con dispositivo bloccato da record pendente in attemptFinalizeNeutralization
      const devModal = createAdvancedMockBleDevice({ name: 'Modal Blocked H10' });
      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice: vi.fn(async () => devModal.device) },
      });

      renderProbe(true);
      await act(async () => {
        await latestHr.connect(false);
      });
      await act(async () => {
        devModal.dispatchDisconnected();
        await flushMicrotasks();
      });

      const pendingRec = createGattSessionRecord(devModal.device, 99);
      pendingRec.teardownRequested = true;
      pendingRec.teardownOwner = 'disconnect';
      expect(attemptFinalizeNeutralization(pendingRec)).toBe(false);

      // Inserisci record irrisolto tramite addUnresolvedRecord così i listener UI si aggiornano
      act(() => {
        addUnresolvedRecord(pendingRec);
      });

      // HeartRateModal deve mostrare il blocco e disabilitare Riconnetti
      expect(
        screen.getByText('Dispositivo temporaneamente bloccato in attesa di chiusura GATT.')
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /Riconnetti Modal Blocked H10/i })
      ).toBeDisabled();

      // Apri CardioSetupModal: Riconnetti è disabilitato ma "Altro BLE" resta utilizzabile per altro device
      fireEvent.click(screen.getByText('Toggle Setup'));
      expect(screen.getByRole('button', { name: /^Riconnetti$/i })).toBeDisabled();
      expect(screen.getByRole('button', { name: /Altro BLE/i })).toBeEnabled();

      // Finché hardwareTeardownCompleted è false, non può finalizzare neppure se physicalDisconnectConfirmed è true
      act(() => {
        pendingRec.handshakeSettled = true;
        pendingRec.physicalDisconnectConfirmed = true;
        expect(attemptFinalizeNeutralization(pendingRec)).toBe(false);
      });
      expect(isDeviceTransportBlocked(devModal.device)).toBe(true);

      // Completa hardwareTeardownCompleted -> blocco sparisce e Riconnetti torna attivo
      act(() => {
        pendingRec.hardwareTeardownCompleted = true;
        expect(attemptFinalizeNeutralization(pendingRec)).toBe(true);
      });

      expect(screen.getByRole('button', { name: /^Riconnetti$/i })).toBeEnabled();
      expect(unresolvedRecordsByDevice.size).toBe(0);
    });
  });

  describe('Regressione B.2.1 — Unmount serializzato, coda cross-mount e neutralizzazione (Test 1–8)', () => {
    it('Test 1 – Unmount serializzato: distacco listener immediato, stopNotifications -> disconnect via coda, nessuna chiamata fuori coda', async () => {
      const orderLog: string[] = [];
      const dev = createAdvancedMockBleDevice({
        name: 'Serialized Unmount',
        tag: 'U1',
        orderLog,
      });
      const stopDeferred = createDeferred<BluetoothRemoteGATTCharacteristic>();
      dev.stopNotificationsMock.mockImplementationOnce(async () => {
        orderLog.push('U1:stopNotifications:start');
        const res = await stopDeferred.promise;
        orderLog.push('U1:stopNotifications:done');
        return res;
      });

      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice: vi.fn(async () => dev.device) },
      });

      const view = renderProbe();
      await act(async () => {
        await expect(latestHr.connect(false)).resolves.toBe(true);
      });

      // Unmount sincrono: listener rimossi subito, MA nessuna chiamata hardware diretta fuori coda
      view.unmount();
      expect(dev.getCharListenerCount('characteristicvaluechanged')).toBe(0);
      expect(dev.getDeviceListenerCount('gattserverdisconnected')).toBe(0);
      expect(dev.stopNotificationsMock).not.toHaveBeenCalled();
      expect(dev.gattDisconnectMock).not.toHaveBeenCalled();
      expect(isDeviceTransportBlocked(dev.device)).toBe(true);

      // Al primo giro di microtask entra il task accodato: parte stopNotifications, ma NON gatt.disconnect
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(dev.stopNotificationsMock).toHaveBeenCalledTimes(1);
      expect(dev.gattDisconnectMock).not.toHaveBeenCalled();

      // Risolvi stopNotifications -> ora viene invocato gatt.disconnect esattamente 1 volta e il record si chiude
      await act(async () => {
        stopDeferred.resolve(dev.characteristic);
        await flushMicrotasks();
      });
      expect(dev.gattDisconnectMock).toHaveBeenCalledTimes(1);
      expect(unresolvedRecordsByDevice.size).toBe(0);
      expect(orderLog).toEqual([
        'U1:gatt.connect',
        'U1:startNotifications',
        'U1:stopNotifications:start',
        'U1:stopNotifications:done',
        'U1:gatt.disconnect',
      ]);
    });

    it('Test 2 – Unmount con teardown già in coda: rispetta ordine coda senza operazioni concorrenti sul device', async () => {
      const orderLog: string[] = [];
      const dev = createAdvancedMockBleDevice({
        name: 'Queued Unmount',
        tag: 'Q2',
        orderLog,
      });
      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice: vi.fn(async () => dev.device) },
      });

      const view = renderProbe();
      await act(async () => {
        await expect(latestHr.connect(false)).resolves.toBe(true);
      });

      // Accoda un task hardware precedente pendente sullo stesso dispositivo
      const prevTaskDeferred = createDeferred<void>();
      const prevOpPromise = enqueueDeviceHardwareOp(dev.device, async () => {
        orderLog.push('Q2:prevTask:start');
        await prevTaskDeferred.promise;
        orderLog.push('Q2:prevTask:done');
      });

      // Unmount mentre prevTask è ancora in esecuzione: non deve eseguire stopNotifications né gatt.disconnect finché prevTask non termina
      view.unmount();
      expect(dev.getCharListenerCount('characteristicvaluechanged')).toBe(0);
      expect(dev.getDeviceListenerCount('gattserverdisconnected')).toBe(0);

      await act(async () => {
        await flushMicrotasks();
      });
      expect(dev.stopNotificationsMock).not.toHaveBeenCalled();
      expect(dev.gattDisconnectMock).not.toHaveBeenCalled();

      // Completa il task precedente -> ora parte in sequenza stopNotifications -> gatt.disconnect dell'unmount
      await act(async () => {
        prevTaskDeferred.resolve();
        await prevOpPromise;
        await flushMicrotasks();
      });

      expect(dev.stopNotificationsMock).toHaveBeenCalledTimes(1);
      expect(dev.gattDisconnectMock).toHaveBeenCalledTimes(1);
      expect(unresolvedRecordsByDevice.size).toBe(0);
      expect(orderLog).toEqual([
        'Q2:gatt.connect',
        'Q2:startNotifications',
        'Q2:prevTask:start',
        'Q2:prevTask:done',
        'Q2:stopNotifications',
        'Q2:gatt.disconnect',
      ]);
    });

    it('Test 3 – Remount immediato: Provider B attende completamento operazioni hardware del Provider A prima di connettersi', async () => {
      const orderLog: string[] = [];
      const dev = createAdvancedMockBleDevice({
        name: 'CrossMount Strap',
        tag: 'CM',
        orderLog,
      });
      const stopDeferred = createDeferred<BluetoothRemoteGATTCharacteristic>();
      dev.stopNotificationsMock.mockImplementationOnce(async () => {
        orderLog.push('CM:stopNotifications:start');
        const res = await stopDeferred.promise;
        orderLog.push('CM:stopNotifications:done');
        return res;
      });

      const getDevices = vi.fn(async () => [dev.device]);
      const requestDevice = vi.fn(async () => dev.device);
      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice, getDevices },
      });

      // Provider A si connette
      const viewA = renderProbe();
      await act(async () => {
        await expect(latestHr.connect(false)).resolves.toBe(true);
      });

      // Provider A smonta -> avvia stopNotifications ritardata in coda
      viewA.unmount();

      // Provider B monta immediatamente sullo stesso BluetoothDevice e tenta reconnect()
      const viewB = renderProbe();
      await act(async () => {
        await flushMicrotasks();
      });
      expect(screen.getByTestId('selected-blocked')).toHaveTextContent('true');

      let pRecB!: Promise<boolean>;
      act(() => {
        pRecB = latestHr.reconnect();
      });
      await act(async () => {
        await flushMicrotasks();
      });

      // Finché Provider A non ha terminato stopNotifications -> gatt.disconnect, Provider B NON deve chiamare gatt.connect()
      expect(dev.gattConnectMock).toHaveBeenCalledTimes(1);
      expect(dev.gattDisconnectMock).not.toHaveBeenCalled();

      // Completa stopNotifications di A -> finisce coda A -> B procede regolarmente
      await act(async () => {
        stopDeferred.resolve(dev.characteristic);
        await expect(pRecB).resolves.toBe(true);
      });

      expect(dev.gattConnectMock).toHaveBeenCalledTimes(2);
      expect(screen.getByTestId('status')).toHaveTextContent('connected');
      expect(orderLog).toEqual([
        'CM:gatt.connect',
        'CM:startNotifications',
        'CM:stopNotifications:start',
        'CM:stopNotifications:done',
        'CM:gatt.disconnect',
        'CM:gatt.connect',
        'CM:startNotifications',
      ]);

      viewB.unmount();
      await act(async () => {
        await flushMicrotasks();
      });
      expect(unresolvedRecordsByDevice.size).toBe(0);
    });

    it('Test 4 – stopNotifications ancora pendente con gatt.connected === false: nessuna finalizzazione anticipata e nuovo connect bloccato fino a fine coda', async () => {
      const orderLog: string[] = [];
      const dev = createAdvancedMockBleDevice({
        name: 'Pending StopNotif',
        tag: 'PS',
        orderLog,
      });
      const stopDeferred = createDeferred<BluetoothRemoteGATTCharacteristic>();
      dev.stopNotificationsMock.mockImplementationOnce(async () => {
        orderLog.push('PS:stopNotifications:start');
        const res = await stopDeferred.promise;
        orderLog.push('PS:stopNotifications:done');
        return res;
      });

      const requestDevice = vi.fn(async () => dev.device);
      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice },
      });

      const viewA = renderProbe();
      await act(async () => {
        await expect(latestHr.connect(false)).resolves.toBe(true);
      });

      viewA.unmount();
      await act(async () => {
        await flushMicrotasks();
      });

      // Caduta fisica immediata (gatt.connected diventa false) mentre stopNotifications è ancora pendente!
      dev.setGattConnected(false);

      const [rec] = getUnresolvedRecordsForDevice(dev.device);
      expect(rec).toBeDefined();
      expect(rec.hardwareTeardownCompleted).toBe(false);
      // trySweep / attemptFinalizeNeutralization NON devono finalizzare anticipatamente
      expect(attemptFinalizeNeutralization(rec)).toBe(false);
      expect(isDeviceTransportBlocked(dev.device)).toBe(true);

      // Provider B monta e chiama connect(false): waitForDeviceNeutralization esegue trySweep(), ma deve restare bloccato!
      const viewB = renderProbe();
      let pConnB!: Promise<boolean>;
      act(() => {
        pConnB = latestHr.connect(false);
      });
      await act(async () => {
        await flushMicrotasks();
      });

      // gatt.connect non può essere chiamato mentre stopNotifications è ancora pendente
      expect(dev.gattConnectMock).toHaveBeenCalledTimes(1);
      expect(rec.transportNeutralized).toBe(false);

      // Ora stopNotifications si risolve -> runHardwareTeardownSteps completa -> B procede e connette
      await act(async () => {
        stopDeferred.resolve(dev.characteristic);
        await expect(pConnB).resolves.toBe(true);
      });

      expect(rec.hardwareTeardownCompleted).toBe(true);
      expect(rec.transportNeutralized).toBe(true);
      expect(dev.gattConnectMock).toHaveBeenCalledTimes(2);
      expect(screen.getByTestId('status')).toHaveTextContent('connected');

      viewB.unmount();
      await act(async () => {
        await flushMicrotasks();
      });
      expect(unresolvedRecordsByDevice.size).toBe(0);
    });

    it('Test 5 – Disconnect manuale durante attesa della coda: invalida il tentativo e non avvia alcun nuovo handshake', async () => {
      const dev = createAdvancedMockBleDevice({ name: 'Cancel Wait Strap' });
      const stopDeferred = createDeferred<BluetoothRemoteGATTCharacteristic>();
      dev.stopNotificationsMock.mockImplementationOnce(() => stopDeferred.promise);

      const getDevices = vi.fn(async () => [dev.device]);
      const requestDevice = vi.fn(async () => dev.device);
      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice, getDevices },
      });

      const viewA = renderProbe();
      await act(async () => {
        await expect(latestHr.connect(false)).resolves.toBe(true);
      });
      viewA.unmount();

      // Provider B monta e inizia reconnect() che resta in attesa di Provider A
      const viewB = renderProbe();
      await act(async () => {
        await flushMicrotasks();
      });

      let pRecB!: Promise<boolean>;
      act(() => {
        pRecB = latestHr.reconnect();
      });
      await act(async () => {
        await flushMicrotasks();
      });
      expect(dev.gattConnectMock).toHaveBeenCalledTimes(1);

      // Utente preme disconnect() mentre reconnect() è ancora in attesa della coda
      let pDiscB!: Promise<void>;
      act(() => {
        pDiscB = latestHr.disconnect();
      });
      expect(manuallyDisconnectedDevices.has(dev.device)).toBe(true);

      // Ora la coda di A si libera: pRecB deve abortire (false) senza chiamare gatt.connect()!
      await act(async () => {
        stopDeferred.resolve(dev.characteristic);
        await expect(pRecB).resolves.toBe(false);
        await pDiscB;
      });

      expect(dev.gattConnectMock).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('status')).toHaveTextContent('idle');
      expect(screen.getByTestId('can-reconnect')).toHaveTextContent('false');
      expect(unresolvedRecordsByDevice.size).toBe(0);

      viewB.unmount();
    });

    it('Test 6 – Handshake ancora in corso durante unmount: nessuna chiamata concorrente, finally accoda cleanup e nessuna promozione tardiva', async () => {
      const orderLog: string[] = [];
      const dev = createAdvancedMockBleDevice({
        name: 'InFlight Unmount',
        tag: 'IF',
        orderLog,
      });
      const startNotifEntered = createDeferred<void>();
      const startNotifDeferred = createDeferred<BluetoothRemoteGATTCharacteristic>();
      dev.startNotificationsMock.mockImplementationOnce(() => {
        startNotifEntered.resolve();
        orderLog.push('IF:startNotifications:begin');
        return startNotifDeferred.promise;
      });

      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice: vi.fn(async () => dev.device) },
      });

      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const view = renderProbe();

      let pConn!: Promise<boolean>;
      act(() => {
        pConn = latestHr.connect(false);
      });
      await act(async () => {
        await startNotifEntered.promise;
      });

      // Unmount mentre handshakeSettled === false: nessuna chiamata diretta hardware in unmount
      view.unmount();
      expect(dev.stopNotificationsMock).not.toHaveBeenCalled();
      expect(dev.gattDisconnectMock).not.toHaveBeenCalled();
      expect(isDeviceTransportBlocked(dev.device)).toBe(true);
      const [rec] = getUnresolvedRecordsForDevice(dev.device);
      expect(rec.handshakeSettled).toBe(false);

      // Ora startNotifications risolve tardivamente -> finally di establishGattSession accoda cleanup in coda
      await act(async () => {
        startNotifDeferred.resolve(dev.characteristic);
        await expect(pConn).resolves.toBe(false);
      });

      expect(rec.handshakeSettled).toBe(true);
      expect(rec.hardwareTeardownCompleted).toBe(true);
      expect(rec.transportNeutralized).toBe(true);
      expect(rec.phase).toBe('closed');
      expect(dev.getCharListenerCount('characteristicvaluechanged')).toBe(0);
      expect(dev.getDeviceListenerCount('gattserverdisconnected')).toBe(0);
      expect(unresolvedRecordsByDevice.size).toBe(0);
      expect(consoleErrorSpy).not.toHaveBeenCalled();
      expect(orderLog).toEqual([
        'IF:gatt.connect',
        'IF:startNotifications:begin',
        'IF:stopNotifications',
        'IF:gatt.disconnect',
      ]);
      consoleErrorSpy.mockRestore();
    });

    it('Test 7 – Idempotenza: ripetute richieste di teardown sullo stesso record eseguono una sola sequenza hardware e nessuna doppia finalizzazione', async () => {
      const dev = createAdvancedMockBleDevice({ name: 'Idempotent Strap' });
      const stopDeferred = createDeferred<BluetoothRemoteGATTCharacteristic>();
      dev.stopNotificationsMock.mockImplementationOnce(() => stopDeferred.promise);

      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice: vi.fn(async () => dev.device) },
      });

      const view = renderProbe();
      await act(async () => {
        await expect(latestHr.connect(false)).resolves.toBe(true);
      });

      // Prima richiesta: disconnect(), poi immediatamente unmount()
      let pDisc!: Promise<void>;
      act(() => {
        pDisc = latestHr.disconnect();
      });
      view.unmount();

      const [rec] = getUnresolvedRecordsForDevice(dev.device);
      expect(rec).toBeDefined();
      let neutralizedCount = 0;
      void rec.neutralizedPromise.then(() => {
        neutralizedCount += 1;
      });

      await act(async () => {
        stopDeferred.resolve(dev.characteristic);
        await pDisc;
        await flushMicrotasks();
      });

      // Chiamate ripetute su attemptFinalizeNeutralization e runHardwareTeardownSteps dopo chiusura non rilanciano stopNotifications
      expect(attemptFinalizeNeutralization(rec)).toBe(true);
      await waitForDeviceHardwareQueue(dev.device);

      expect(dev.stopNotificationsMock).toHaveBeenCalledTimes(1);
      expect(dev.gattDisconnectMock).toHaveBeenCalledTimes(1);
      expect(neutralizedCount).toBe(1);
      expect(unresolvedRecordsByDevice.size).toBe(0);
    });

    it('Test 8 – Errore stopNotifications: la coda non si blocca, il teardown prosegue e la neutralizzazione rispetta lo stato fisico', async () => {
      const devAsync = createAdvancedMockBleDevice({
        name: 'Reject Stop Async',
        asyncDisconnectEvent: true,
      });
      devAsync.stopNotificationsMock.mockRejectedValueOnce(
        new Error('GATT stopNotifications failure')
      );

      Object.defineProperty(navigator, 'bluetooth', {
        configurable: true,
        writable: true,
        value: { requestDevice: vi.fn(async () => devAsync.device) },
      });

      const view = renderProbe();
      await act(async () => {
        await expect(latestHr.connect(false)).resolves.toBe(true);
      });

      // Unmount mentre stopNotifications rigetterà e gatt.disconnect avrà conferma asincrona (timeout)
      view.unmount();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1100);
        await waitForDeviceHardwareQueue(devAsync.device);
      });

      // stopNotifications rigettato NON ha bloccato gatt.disconnect né la coda hardware
      expect(devAsync.stopNotificationsMock).toHaveBeenCalledTimes(1);
      expect(devAsync.gattDisconnectMock).toHaveBeenCalledTimes(1);

      // Poiché gatt.connected è ancora true (asyncDisconnectEvent), il record NON deve risultare neutralizzato
      const [rec] = getUnresolvedRecordsForDevice(devAsync.device);
      expect(rec).toBeDefined();
      expect(rec.hardwareTeardownCompleted).toBe(true);
      expect(rec.physicalDisconnectConfirmed).toBe(false);
      expect(rec.transportNeutralized).toBe(false);
      expect(isDeviceTransportBlocked(devAsync.device)).toBe(true);

      // Conferma fisica tardiva -> ora neutralizza correttamente e la coda resta usabile per il prossimo record
      act(() => {
        devAsync.dispatchDisconnected();
      });
      expect(rec.transportNeutralized).toBe(true);
      expect(unresolvedRecordsByDevice.size).toBe(0);

      // Verifica che un secondo task accodato sullo stesso device esegua regolarmente dopo il reject
      const followUp = vi.fn(async () => 'ok');
      await expect(enqueueDeviceHardwareOp(devAsync.device, followUp)).resolves.toBe('ok');
      expect(followUp).toHaveBeenCalledTimes(1);
    });
  });
});

