import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  useCallback,
  useMemo,
  ReactNode,
} from 'react';
import {
  HeartRateSample,
  HeartRateSessionData,
  HeartRateZoneBreakdown,
} from '../types/workout';
import { useOptionalWorkout } from './WorkoutContext';
import {
  computeHeartRateZonesFromSamples,
  isValidHeartRateBpm,
} from '../utils/heartRateZones';
import {
  BLE_OPTIONAL_SERVICES,
  BleConnectionStatus,
  BleDisconnectReason,
  DEFAULT_BATTERY_READ_TIMEOUT_MS,
  DEFAULT_GATT_TEARDOWN_TIMEOUT_MS,
  GattSessionRecord,
  GattTeardownOwner,
  addUnresolvedRecord,
  attemptFinalizeNeutralization,
  classifyBleError,
  createGattSessionRecord,
  deriveIsBleConnected,
  deriveIsBleConnecting,
  detachRecordAppListeners,
  enqueueDeviceHardwareOp,
  hasAnyUnresolvedTransports,
  isDeviceTransportBlocked,
  manuallyDisconnectedDevices,
  runHardwareTeardownSteps,
  subscribeBleCoordinator,
  waitForDeviceHardwareQueue,
  waitForDeviceNeutralization,
  withBoundedTimeout,
} from '../utils/bleLifecycle';

export type { BleConnectionStatus, BleDisconnectReason };

export interface HeartRateContextType {
  isConnected: boolean;
  isConnecting: boolean;
  connectionStatus: BleConnectionStatus;
  canReconnect: boolean;
  hasUnresolvedTransports: boolean;
  isSelectedDeviceBlocked: boolean;
  lastDisconnectReason: BleDisconnectReason;
  deviceName: string | null;
  currentBpm: number | null;
  avgBpm: number;
  maxBpm: number;
  minBpm: number;
  batteryLevel: number | null;
  isSimulated: boolean;
  isSupported: boolean;
  isInsideIframe: boolean;
  isPermissionsPolicyBlocked: boolean;
  errorMessage: string | null;
  samples: HeartRateSample[];
  zoneBreakdown: HeartRateZoneBreakdown;
  connect: (acceptAllDevices?: boolean) => Promise<boolean>;
  reconnect: () => Promise<boolean>;
  disconnect: () => Promise<void>;
  toggleSimulation: () => void;
  resetSessionData: () => void;
  getSessionData: () => HeartRateSessionData | undefined;
}

const HeartRateContext = createContext<HeartRateContextType | undefined>(undefined);

export function parseHeartRateValue(dataView: DataView): { hr: number; contactDetected?: boolean } {
  const flags = dataView.getUint8(0);
  const is16Bit = (flags & 0x01) !== 0;
  const contactSupported = (flags & 0x04) !== 0;
  const contactDetected = contactSupported ? (flags & 0x02) !== 0 : undefined;
  const energyExpended = (flags & 0x08) !== 0;

  let offset = 1;
  const hr = is16Bit ? dataView.getUint16(offset, true) : dataView.getUint8(offset);
  offset += is16Bit ? 2 : 1;

  if (energyExpended) {
    offset += 2;
  }

  return { hr, contactDetected };
}

export const HeartRateProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const workoutContext = useOptionalWorkout();
  const activeSession = workoutContext?.activeSession ?? null;
  const activeSessionId = activeSession?.id ?? null;
  const activeSessionStartTime = activeSession?.startTime ?? null;

  const [connectionStatus, setConnectionStatus] = useState<BleConnectionStatus>('idle');
  const [hasAuthorizedDevice, setHasAuthorizedDevice] = useState(false);
  const [hasUnresolvedTransports, setHasUnresolvedTransports] = useState<boolean>(() =>
    hasAnyUnresolvedTransports()
  );
  const [isSelectedDeviceBlocked, setIsSelectedDeviceBlocked] = useState<boolean>(false);
  const [lastDisconnectReason, setLastDisconnectReason] = useState<BleDisconnectReason>(null);
  const [deviceName, setDeviceName] = useState<string | null>(null);
  const [currentBpm, setCurrentBpm] = useState<number | null>(null);
  const [batteryLevel, setBatteryLevel] = useState<number | null>(null);
  const [isSimulated, setIsSimulated] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isPermissionsPolicyBlocked, setIsPermissionsPolicyBlocked] = useState(false);

  const isInsideIframe = typeof window !== 'undefined' && window.self !== window.top;

  const [realSamples, setRealSamples] = useState<HeartRateSample[]>([]);
  const [simulatedSamples, setSimulatedSamples] = useState<HeartRateSample[]>([]);

  const isMountedRef = useRef<boolean>(true);
  const statusRef = useRef<BleConnectionStatus>('idle');
  const isSimulatedRef = useRef<boolean>(false);

  // Selected device (retained across involuntary drops) and exclusively-owned active/pending session record
  const selectedDeviceRef = useRef<BluetoothDevice | null>(null);
  const currentSessionRef = useRef<GattSessionRecord | null>(null);
  const pendingUnresolvedErrorDeviceRef = useRef<BluetoothDevice | null>(null);

  const sessionStartTimeRef = useRef<number>(activeSessionStartTime ?? Date.now());
  const simulationIntervalRef = useRef<number | null>(null);

  // Attempt & concurrency tracking scoped by attemptId
  const connectionAttemptRef = useRef<number>(0);
  const activeConnectAttemptIdRef = useRef<number | null>(null);
  const activeReconnectAttemptIdRef = useRef<number | null>(null);
  const isDisconnectingIntentionallyRef = useRef<boolean>(false);
  const manualDisconnectRef = useRef<boolean>(false);
  const foregroundReconnectAttemptedRef = useRef<boolean>(false);

  // Tracks the latest bounded hardware leaf operation started by this provider
  const lastHardwareOpRef = useRef<Promise<void>>(Promise.resolve());

  const activeSessionIdRef = useRef<string | null>(activeSessionId);
  activeSessionIdRef.current = activeSessionId;
  const prevSessionIdRef = useRef<string | null>(activeSessionId);

  const isSupported =
    typeof window !== 'undefined' && typeof navigator !== 'undefined' && 'bluetooth' in navigator;

  const syncBlockedUiState = useCallback(() => {
    if (!isMountedRef.current) return;
    setHasUnresolvedTransports(hasAnyUnresolvedTransports());
    setIsSelectedDeviceBlocked(isDeviceTransportBlocked(selectedDeviceRef.current));
  }, []);

  const setBleStatus = useCallback((nextStatus: BleConnectionStatus) => {
    statusRef.current = nextStatus;
    if (isMountedRef.current) {
      setConnectionStatus(nextStatus);
    }
  }, []);

  const setAuthorizedDevice = useCallback((device: BluetoothDevice | null) => {
    selectedDeviceRef.current = device;
    if (isMountedRef.current) {
      setHasAuthorizedDevice(device !== null);
      setIsSelectedDeviceBlocked(isDeviceTransportBlocked(device));
    }
  }, []);

  const stopSimulationTimer = useCallback(() => {
    if (simulationIntervalRef.current !== null) {
      window.clearInterval(simulationIntervalRef.current);
      simulationIntervalRef.current = null;
    }
  }, []);

  const trackHardwareOp = useCallback(<T,>(opPromise: Promise<T>): Promise<T> => {
    const wrapped = opPromise.then(
      () => undefined,
      () => undefined
    );
    lastHardwareOpRef.current = lastHardwareOpRef.current.then(
      () => wrapped,
      () => wrapped
    );
    return opPromise;
  }, []);

  const recordSample = useCallback((bpm: number, simulatedSample: boolean) => {
    if (!isValidHeartRateBpm(bpm)) return;

    const sessionId = activeSessionIdRef.current;
    if (!sessionId) {
      return;
    }

    const now = Date.now();
    const workoutSec = Math.max(0, Math.floor((now - sessionStartTimeRef.current) / 1000));
    const setter = simulatedSample ? setSimulatedSamples : setRealSamples;

    setter(prev => {
      const currentTargetId = activeSessionIdRef.current;
      if (!currentTargetId || currentTargetId !== sessionId) {
        return [];
      }

      const scopedPrev = prev.filter(s => s.sessionId === currentTargetId);
      if (scopedPrev.length > 0) {
        const last = scopedPrev[scopedPrev.length - 1];
        if (now - last.timestamp < 900) {
          return scopedPrev;
        }
      }

      return [
        ...scopedPrev,
        {
          timestamp: now,
          workoutSecond: workoutSec,
          bpm,
          sessionId: currentTargetId,
          isSimulated: simulatedSample,
        },
      ];
    });
  }, []);

  // Subscribe to module-level coordinator notifications while mounted
  useEffect(() => {
    syncBlockedUiState();
    return subscribeBleCoordinator((_device, finalizedRecord) => {
      if (!isMountedRef.current) return;
      syncBlockedUiState();

      if (
        finalizedRecord &&
        pendingUnresolvedErrorDeviceRef.current === finalizedRecord.device &&
        !isDeviceTransportBlocked(finalizedRecord.device) &&
        statusRef.current === 'error' &&
        currentSessionRef.current === null &&
        activeConnectAttemptIdRef.current === null &&
        activeReconnectAttemptIdRef.current === null
      ) {
        pendingUnresolvedErrorDeviceRef.current = null;
        if (!isSimulatedRef.current) {
          setErrorMessage(null);
          if (selectedDeviceRef.current) {
            setLastDisconnectReason('unexpected');
            setBleStatus('disconnected');
          } else {
            setLastDisconnectReason('manual');
            setBleStatus('idle');
          }
        }
      }
    });
  }, [setBleStatus, syncBlockedUiState]);

  /**
   * Synchronously claims teardown ownership on a record and locks its device in
   * unresolvedRecordsByDevice BEFORE any await or hardware queue enqueue.
   */
  const claimTeardownAndLock = useCallback(
    (record: GattSessionRecord | null | undefined, owner: GattTeardownOwner): boolean => {
      if (!record || record.teardownOwner !== 'none') {
        return false;
      }

      record.teardownOwner = owner;
      record.teardownRequested = true;
      record.batteryAborted = true;
      if (record.phase !== 'closed') {
        record.phase = 'tearing_down';
      }

      addUnresolvedRecord(record);

      if (currentSessionRef.current === record) {
        currentSessionRef.current = null;
      }
      detachRecordAppListeners(record);

      return true;
    },
    []
  );

  const handleRecordDisconnected = useCallback(
    (event: Event, record: GattSessionRecord) => {
      const targetDevice = (event.target as BluetoothDevice | null) ?? record.device;

      if (targetDevice !== record.device) {
        return;
      }
      if (record.teardownOwner !== 'none' || record.phase === 'closed') {
        return;
      }
      if (isDisconnectingIntentionallyRef.current) {
        return;
      }
      if (targetDevice.gatt?.connected) {
        return;
      }

      // Early event arriving before gatt.connect() has established a link: do not invalidate handshake
      if (record.phase === 'pending' && !record.hasConnectedAtLeastOnce) {
        record.sawEarlyDisconnectEvent = true;
        return;
      }

      // Case A: Real physical drop during pending handshake AFTER gatt.connect() succeeded
      if (record.phase === 'pending' && record.hasConnectedAtLeastOnce) {
        claimTeardownAndLock(record, 'unexpected');

        if (activeConnectAttemptIdRef.current === record.attemptId) {
          activeConnectAttemptIdRef.current = null;
        }
        if (activeReconnectAttemptIdRef.current === record.attemptId) {
          activeReconnectAttemptIdRef.current = null;
        }
        if (record.attemptId === connectionAttemptRef.current) {
          connectionAttemptRef.current += 1;
        }

        setAuthorizedDevice(targetDevice);
        foregroundReconnectAttemptedRef.current = false;

        if (!isMountedRef.current) return;
        if (currentSessionRef.current && currentSessionRef.current !== record) {
          return;
        }

        isSimulatedRef.current = false;
        setIsSimulated(false);
        setDeviceName(targetDevice.name || 'Fascia Cardio BLE');
        setCurrentBpm(null);
        setBatteryLevel(null);
        setLastDisconnectReason('unexpected');
        setBleStatus('disconnected');
        return;
      }

      // Case B: Real physical drop during an active session
      if (record.phase === 'active' && currentSessionRef.current === record) {
        claimTeardownAndLock(record, 'unexpected');

        if (record.characteristic !== null || record.device.gatt?.connected) {
          void trackHardwareOp(
            enqueueDeviceHardwareOp(record.device, () =>
              runHardwareTeardownSteps(record)
            )
          );
        } else {
          record.hardwareTeardownCompleted = true;
          record.physicalDisconnectConfirmed = true;
          attemptFinalizeNeutralization(record);
        }

        setAuthorizedDevice(targetDevice);
        foregroundReconnectAttemptedRef.current = false;

        if (!isMountedRef.current) return;

        isSimulatedRef.current = false;
        setIsSimulated(false);
        setDeviceName(targetDevice.name || 'Fascia Cardio BLE');
        setCurrentBpm(null);
        setBatteryLevel(null);
        setLastDisconnectReason('unexpected');
        setBleStatus('disconnected');
      }
    },
    [claimTeardownAndLock, setAuthorizedDevice, setBleStatus, trackHardwareOp]
  );

  const readOptionalBatteryLevel = useCallback(
    async (server: BluetoothRemoteGATTServer, record: GattSessionRecord): Promise<void> => {
      const isBatteryStillValid = () =>
        isMountedRef.current &&
        !record.batteryAborted &&
        !record.teardownRequested &&
        record.phase === 'active' &&
        currentSessionRef.current === record &&
        record.attemptId === connectionAttemptRef.current;

      if (!isBatteryStillValid()) return;

      try {
        const level = await withBoundedTimeout<number | null>(
          (async () => {
            let batteryService: BluetoothRemoteGATTService;
            try {
              batteryService = await server.getPrimaryService('battery_service');
            } catch {
              batteryService = await server.getPrimaryService(0x180f);
            }
            if (!isBatteryStillValid()) return null;

            let batteryChar: BluetoothRemoteGATTCharacteristic;
            try {
              batteryChar = await batteryService.getCharacteristic('battery_level');
            } catch {
              batteryChar = await batteryService.getCharacteristic(0x2a19);
            }
            if (!isBatteryStillValid()) return null;

            const batteryData = await batteryChar.readValue();
            if (!isBatteryStillValid()) return null;

            return batteryData.getUint8(0);
          })(),
          DEFAULT_BATTERY_READ_TIMEOUT_MS,
          null
        );

        if (level !== null && isBatteryStillValid()) {
          setBatteryLevel(level);
        }
      } catch {
        // Battery service optional
      }
    },
    []
  );

  const establishGattSession = useCallback(
    async (device: BluetoothDevice, attemptId: number): Promise<boolean> => {
      const record = createGattSessionRecord(device, attemptId);
      currentSessionRef.current = record;

      const isRecordInvalidated = () =>
        !isMountedRef.current ||
        record.teardownRequested ||
        record.teardownOwner !== 'none' ||
        attemptId !== connectionAttemptRef.current;

      const disconnectedListener: EventListener = (event: Event) => {
        handleRecordDisconnected(event, record);
      };
      record.disconnectedListener = disconnectedListener;

      try {
        if (!device.gatt) {
          throw new Error('GATT server non disponibile su questo dispositivo.');
        }

        device.addEventListener('gattserverdisconnected', disconnectedListener);

        const server = await device.gatt.connect();

        if (isRecordInvalidated()) {
          claimTeardownAndLock(record, 'rollback');
          return false;
        }

        if (!device.gatt.connected) {
          throw new Error('GATT disconnected immediately after connect');
        }
        record.hasConnectedAtLeastOnce = true;

        let hrService: BluetoothRemoteGATTService;
        try {
          hrService = await server.getPrimaryService('heart_rate');
        } catch {
          hrService = await server.getPrimaryService(0x180d);
        }

        if (isRecordInvalidated()) {
          claimTeardownAndLock(record, 'rollback');
          return false;
        }

        let hrChar: BluetoothRemoteGATTCharacteristic;
        try {
          hrChar = await hrService.getCharacteristic('heart_rate_measurement');
        } catch {
          hrChar = await hrService.getCharacteristic(0x2a37);
        }

        if (isRecordInvalidated()) {
          claimTeardownAndLock(record, 'rollback');
          return false;
        }

        if (!device.gatt.connected) {
          throw new Error('GATT disconnected during setup');
        }

        record.characteristic = hrChar;
        await hrChar.startNotifications();

        if (isRecordInvalidated()) {
          claimTeardownAndLock(record, 'rollback');
          return false;
        }

        if (!device.gatt.connected) {
          throw new Error('GATT disconnected after startNotifications');
        }

        const charListener: EventListener = (event: Event) => {
          if (
            !isMountedRef.current ||
            record.phase !== 'active' ||
            currentSessionRef.current !== record ||
            record.teardownRequested
          ) {
            return;
          }
          const target = event.target as BluetoothRemoteGATTCharacteristic | null;
          if (!target || target !== record.characteristic || !target.value) {
            return;
          }
          try {
            const { hr } = parseHeartRateValue(target.value);
            if (isValidHeartRateBpm(hr)) {
              setCurrentBpm(hr);
              recordSample(hr, false);
            }
          } catch (err) {
            console.warn('Error parsing BLE heart rate value:', err);
          }
        };

        record.charListener = charListener;
        hrChar.addEventListener('characteristicvaluechanged', charListener);

        if (isRecordInvalidated() || !device.gatt.connected) {
          claimTeardownAndLock(record, 'rollback');
          return false;
        }

        // Promote atomically to active (transportNeutralized MUST remain false)
        record.phase = 'active';
        record.handshakeSettled = true;
        currentSessionRef.current = record;
        setAuthorizedDevice(device);

        isSimulatedRef.current = false;
        setIsSimulated(false);
        setDeviceName(device.name || 'Fascia Cardio BLE');
        setErrorMessage(null);
        setLastDisconnectReason(null);
        setBleStatus('connected');

        void readOptionalBatteryLevel(server, record);

        return true;
      } catch (err) {
        if (!record.teardownRequested) {
          claimTeardownAndLock(record, 'rollback');
        }
        throw err;
      } finally {
        record.handshakeSettled = true;

        if (record.teardownRequested) {
          if (record.characteristic !== null || record.device.gatt?.connected) {
            record.physicalDisconnectConfirmed = false;
            await trackHardwareOp(
              enqueueDeviceHardwareOp(record.device, () =>
                runHardwareTeardownSteps(record)
              )
            );
          } else {
            record.hardwareTeardownCompleted = true;
            record.physicalDisconnectConfirmed = true;
            attemptFinalizeNeutralization(record);
          }
        }
      }
    },
    [
      claimTeardownAndLock,
      handleRecordDisconnected,
      readOptionalBatteryLevel,
      recordSample,
      setAuthorizedDevice,
      setBleStatus,
      trackHardwareOp,
    ]
  );

  // Connect via Web Bluetooth (explicit user-initiated device picker)
  const connect = useCallback(
    async (acceptAllDevices: boolean = false): Promise<boolean> => {
      if (!isSupported) {
        if (isMountedRef.current) {
          setErrorMessage(
            'Web Bluetooth non supportato su questo browser. Usa Google Chrome su Android, PC o Mac.'
          );
          setIsPermissionsPolicyBlocked(false);
          setBleStatus('error');
        }
        return false;
      }

      if (activeConnectAttemptIdRef.current !== null || activeReconnectAttemptIdRef.current !== null) {
        return false;
      }

      const attemptId = ++connectionAttemptRef.current;
      activeConnectAttemptIdRef.current = attemptId;
      manualDisconnectRef.current = false;
      foregroundReconnectAttemptedRef.current = false;
      pendingUnresolvedErrorDeviceRef.current = null;

      if (isMountedRef.current) {
        setErrorMessage(null);
        setIsPermissionsPolicyBlocked(false);
      }

      try {
        // Teardown active/pending record from previous attempt on switch before opening picker
        const prevRecord = currentSessionRef.current;
        if (prevRecord) {
          claimTeardownAndLock(prevRecord, 'switch');
          isDisconnectingIntentionallyRef.current = true;
          try {
            await trackHardwareOp(
              enqueueDeviceHardwareOp(prevRecord.device, () =>
                runHardwareTeardownSteps(prevRecord)
              )
            );
          } finally {
            isDisconnectingIntentionallyRef.current = false;
          }
        } else {
          // Wait for any bounded hardware teardown already in flight (e.g. 0ms disconnect + connect)
          await lastHardwareOpRef.current;
        }

        if (!isMountedRef.current || attemptId !== connectionAttemptRef.current) {
          return false;
        }

        stopSimulationTimer();
        isSimulatedRef.current = false;
        if (isMountedRef.current) {
          setIsSimulated(false);
          setCurrentBpm(null);
          setBatteryLevel(null);
        }

        setBleStatus('requesting-device');

        const device = acceptAllDevices
          ? await navigator.bluetooth!.requestDevice({
              acceptAllDevices: true,
              optionalServices: BLE_OPTIONAL_SERVICES,
            })
          : await navigator.bluetooth!.requestDevice({
              filters: [{ services: ['heart_rate'] }],
              optionalServices: BLE_OPTIONAL_SERVICES,
            });

        if (!isMountedRef.current || attemptId !== connectionAttemptRef.current || manualDisconnectRef.current) {
          return false;
        }

        manuallyDisconnectedDevices.delete(device);

        const isConnectAttemptStillValid = () =>
          isMountedRef.current &&
          attemptId === connectionAttemptRef.current &&
          !manualDisconnectRef.current &&
          !manuallyDisconnectedDevices.has(device);

        // 1. Wait outside hardware queue for any unresolved records on this device
        if (isDeviceTransportBlocked(device)) {
          const neutralized = await waitForDeviceNeutralization(
            device,
            DEFAULT_GATT_TEARDOWN_TIMEOUT_MS
          );
          if (!isConnectAttemptStillValid()) {
            return false;
          }
          if (!neutralized) {
            pendingUnresolvedErrorDeviceRef.current = device;
            setErrorMessage(
              'Il dispositivo selezionato sta ancora completando la disconnessione precedente. Riprova tra un attimo o scegli un altra fascia.'
            );
            setLastDisconnectReason('error');
            setBleStatus('error');
            return false;
          }
        }

        // 2. Wait for shared module-level hardware queue on this device (cross-mount guarantee)
        await waitForDeviceHardwareQueue(device);
        if (!isConnectAttemptStillValid()) {
          return false;
        }

        // 3. Re-verify device state and unresolved records after queue completion
        if (isDeviceTransportBlocked(device)) {
          const neutralizedAfterQueue = await waitForDeviceNeutralization(
            device,
            DEFAULT_GATT_TEARDOWN_TIMEOUT_MS
          );
          if (!isConnectAttemptStillValid()) {
            return false;
          }
          if (!neutralizedAfterQueue || isDeviceTransportBlocked(device)) {
            pendingUnresolvedErrorDeviceRef.current = device;
            setErrorMessage(
              'Il dispositivo selezionato sta ancora completando la disconnessione precedente. Riprova tra un attimo o scegli un altra fascia.'
            );
            setLastDisconnectReason('error');
            setBleStatus('error');
            return false;
          }
        }

        // 4. Final validity check on current attempt before establishing GATT session
        if (!isConnectAttemptStillValid()) {
          return false;
        }

        setBleStatus('connecting');
        if (isMountedRef.current) {
          setDeviceName(device.name || 'Fascia Cardio BLE');
        }

        return await establishGattSession(device, attemptId);
      } catch (err: unknown) {
        if (!isMountedRef.current || attemptId !== connectionAttemptRef.current) {
          return false;
        }

        console.warn('BLE connection error:', err);
        const classified = classifyBleError(err);

        setIsPermissionsPolicyBlocked(classified.isPermissionsPolicyBlocked);
        setErrorMessage(classified.message);
        setCurrentBpm(null);
        setBatteryLevel(null);

        if (classified.isUserCancelled) {
          const retainedDevice = selectedDeviceRef.current;
          if (retainedDevice) {
            setDeviceName(retainedDevice.name || 'Fascia Cardio BLE');
            setBleStatus('disconnected');
          } else {
            setDeviceName(null);
            setBleStatus('idle');
          }
        } else {
          setAuthorizedDevice(null);
          setDeviceName(null);
          setLastDisconnectReason('error');
          setBleStatus('error');
        }

        return false;
      } finally {
        if (activeConnectAttemptIdRef.current === attemptId) {
          activeConnectAttemptIdRef.current = null;
        }
      }
    },
    [
      claimTeardownAndLock,
      establishGattSession,
      isSupported,
      setAuthorizedDevice,
      setBleStatus,
      stopSimulationTimer,
      trackHardwareOp,
    ]
  );

  // Fast reconnect to previously selected device without opening requestDevice()
  const reconnect = useCallback(async (): Promise<boolean> => {
    if (!isSupported) {
      return false;
    }

    if (activeConnectAttemptIdRef.current !== null || activeReconnectAttemptIdRef.current !== null) {
      return false;
    }

    if (manualDisconnectRef.current || !selectedDeviceRef.current) {
      return false;
    }

    const attemptId = ++connectionAttemptRef.current;
    activeReconnectAttemptIdRef.current = attemptId;
    manualDisconnectRef.current = false;

    if (isMountedRef.current) {
      setErrorMessage(null);
      setIsPermissionsPolicyBlocked(false);
    }

    try {
      await lastHardwareOpRef.current;

      // Read selectedDeviceRef AFTER hardware queue completion
      const targetDevice = selectedDeviceRef.current;
      if (
        !targetDevice ||
        manualDisconnectRef.current ||
        manuallyDisconnectedDevices.has(targetDevice) ||
        !isMountedRef.current ||
        attemptId !== connectionAttemptRef.current
      ) {
        return false;
      }

      if (
        statusRef.current === 'connected' &&
        currentSessionRef.current?.device === targetDevice &&
        currentSessionRef.current.phase === 'active' &&
        targetDevice.gatt?.connected
      ) {
        return true;
      }

      const isReconnectAttemptStillValid = () =>
        isMountedRef.current &&
        attemptId === connectionAttemptRef.current &&
        !manualDisconnectRef.current &&
        selectedDeviceRef.current === targetDevice &&
        !manuallyDisconnectedDevices.has(targetDevice);

      // 1. Wait outside hardware queue for any unresolved records on targetDevice
      if (isDeviceTransportBlocked(targetDevice)) {
        const neutralized = await waitForDeviceNeutralization(
          targetDevice,
          DEFAULT_GATT_TEARDOWN_TIMEOUT_MS
        );
        if (!isReconnectAttemptStillValid()) {
          return false;
        }
        if (!neutralized) {
          pendingUnresolvedErrorDeviceRef.current = targetDevice;
          setErrorMessage(
            'Disconnessione precedente ancora in corso sul dispositivo. Attendi il completamento prima di riconnettere.'
          );
          setLastDisconnectReason('error');
          setBleStatus('error');
          return false;
        }
      }

      const prevRecord = currentSessionRef.current;
      if (prevRecord) {
        claimTeardownAndLock(prevRecord, 'reconnect');
        isDisconnectingIntentionallyRef.current = true;
        try {
          await trackHardwareOp(
            enqueueDeviceHardwareOp(prevRecord.device, () =>
              runHardwareTeardownSteps(prevRecord)
            )
          );
        } finally {
          isDisconnectingIntentionallyRef.current = false;
        }
        if (!isReconnectAttemptStillValid()) {
          return false;
        }
      }

      // 2. Wait for shared module-level hardware queue on targetDevice (cross-mount guarantee)
      await waitForDeviceHardwareQueue(targetDevice);
      if (!isReconnectAttemptStillValid()) {
        return false;
      }

      // 3. Re-verify device state and unresolved records after queue completion
      if (isDeviceTransportBlocked(targetDevice)) {
        const neutralizedAfterQueue = await waitForDeviceNeutralization(
          targetDevice,
          DEFAULT_GATT_TEARDOWN_TIMEOUT_MS
        );
        if (!isReconnectAttemptStillValid()) {
          return false;
        }
        if (!neutralizedAfterQueue || isDeviceTransportBlocked(targetDevice)) {
          pendingUnresolvedErrorDeviceRef.current = targetDevice;
          setErrorMessage(
            'Disconnessione precedente ancora in corso sul dispositivo. Attendi il completamento prima di riconnettere.'
          );
          setLastDisconnectReason('error');
          setBleStatus('error');
          return false;
        }
      }

      // 4. Final validity check before establishing GATT session
      if (!isReconnectAttemptStillValid()) {
        return false;
      }

      stopSimulationTimer();
      isSimulatedRef.current = false;
      if (isMountedRef.current) {
        setIsSimulated(false);
        setCurrentBpm(null);
      }

      setBleStatus('reconnecting');
      if (isMountedRef.current) {
        setDeviceName(targetDevice.name || 'Fascia Cardio BLE');
      }

      const ok = await establishGattSession(targetDevice, attemptId);
      if (ok) {
        foregroundReconnectAttemptedRef.current = false;
      }
      return ok;
    } catch (err: unknown) {
      if (!isMountedRef.current || attemptId !== connectionAttemptRef.current) {
        return false;
      }

      console.warn('BLE reconnection error:', err);
      const classified = classifyBleError(err);

      setIsPermissionsPolicyBlocked(classified.isPermissionsPolicyBlocked);
      setErrorMessage(classified.message);
      setCurrentBpm(null);
      setBatteryLevel(null);
      setLastDisconnectReason('error');
      setBleStatus('error');
      return false;
    } finally {
      if (activeReconnectAttemptIdRef.current === attemptId) {
        activeReconnectAttemptIdRef.current = null;
      }
    }
  }, [
    claimTeardownAndLock,
    establishGattSession,
    isSupported,
    setBleStatus,
    stopSimulationTimer,
    trackHardwareOp,
  ]);

  const reconnectRef = useRef(reconnect);
  reconnectRef.current = reconnect;

  // Explicit user disconnect: synchronously forgets selected device BEFORE any await
  const disconnect = useCallback(async (): Promise<void> => {
    manualDisconnectRef.current = true;
    foregroundReconnectAttemptedRef.current = false;
    connectionAttemptRef.current += 1;
    activeConnectAttemptIdRef.current = null;
    activeReconnectAttemptIdRef.current = null;

    const prevSelected = selectedDeviceRef.current;
    setAuthorizedDevice(null);
    if (prevSelected) {
      manuallyDisconnectedDevices.add(prevSelected);
    }

    stopSimulationTimer();
    isSimulatedRef.current = false;

    const activeRec = currentSessionRef.current;
    if (activeRec) {
      claimTeardownAndLock(activeRec, 'disconnect');
    }

    if (isMountedRef.current) {
      setIsSimulated(false);
      setCurrentBpm(null);
      setErrorMessage(null);
      setLastDisconnectReason('manual');
      setBleStatus('disconnecting');
    }

    let timeoutUnconfirmedRecord: GattSessionRecord | null = null;

    if (activeRec) {
      isDisconnectingIntentionallyRef.current = true;
      try {
        const result = await trackHardwareOp(
          enqueueDeviceHardwareOp(activeRec.device, () =>
            runHardwareTeardownSteps(activeRec)
          )
        );
        if (!result.confirmed && activeRec.device.gatt?.connected) {
          timeoutUnconfirmedRecord = activeRec;
        }
      } finally {
        isDisconnectingIntentionallyRef.current = false;
      }
    } else {
      await lastHardwareOpRef.current;
    }

    if (!isMountedRef.current) return;

    if (!isSimulatedRef.current) {
      setBatteryLevel(null);
      setDeviceName(null);
      setCurrentBpm(null);

      if (
        activeConnectAttemptIdRef.current === null &&
        activeReconnectAttemptIdRef.current === null
      ) {
        if (timeoutUnconfirmedRecord) {
          pendingUnresolvedErrorDeviceRef.current = timeoutUnconfirmedRecord.device;
          setErrorMessage(
            'Disconnessione Bluetooth ancora in corso sul dispositivo. Attendi il completamento prima di ricollegarlo.'
          );
          setLastDisconnectReason('error');
          setBleStatus('error');
        } else {
          pendingUnresolvedErrorDeviceRef.current = null;
          setBleStatus('idle');
        }
      }
    }
  }, [
    claimTeardownAndLock,
    setAuthorizedDevice,
    setBleStatus,
    stopSimulationTimer,
    trackHardwareOp,
  ]);

  const toggleSimulation = useCallback(() => {
    if (isSimulatedRef.current) {
      stopSimulationTimer();
      isSimulatedRef.current = false;
      setIsSimulated(false);
      setCurrentBpm(null);
      setBatteryLevel(null);
      if (selectedDeviceRef.current) {
        setDeviceName(selectedDeviceRef.current.name || 'Fascia Cardio BLE');
        setBleStatus('disconnected');
      } else {
        setDeviceName(null);
        setBleStatus('idle');
      }
    } else {
      void disconnect();

      isSimulatedRef.current = true;
      setIsSimulated(true);
      setDeviceName('Fascia Cardio (Simulazione)');
      setBatteryLevel(92);
      setErrorMessage(null);

      let currentSimBpm = 132;
      setCurrentBpm(currentSimBpm);
      recordSample(currentSimBpm, true);

      simulationIntervalRef.current = window.setInterval(() => {
        const delta = Math.floor(Math.random() * 5) - 2;
        currentSimBpm = Math.min(178, Math.max(115, currentSimBpm + delta));
        if (isMountedRef.current) {
          setCurrentBpm(currentSimBpm);
          recordSample(currentSimBpm, true);
        }
      }, 1000);
    }
  }, [stopSimulationTimer, disconnect, recordSample, setBleStatus]);

  const resetSessionData = useCallback(() => {
    setRealSamples([]);
    setSimulatedSamples([]);
    sessionStartTimeRef.current = Date.now();
    setCurrentBpm(null);
  }, []);

  // Automatically reset session HR samples whenever activeSessionId changes (keep BLE connected — Policy BLE A)
  useEffect(() => {
    if (prevSessionIdRef.current !== activeSessionId) {
      prevSessionIdRef.current = activeSessionId;
      setRealSamples([]);
      setSimulatedSamples([]);
      sessionStartTimeRef.current = activeSessionStartTime ?? Date.now();
    }
  }, [activeSessionId, activeSessionStartTime]);

  // Passive optional lookup of previously authorized BLE devices on mount
  useEffect(() => {
    if (
      !isSupported ||
      typeof navigator === 'undefined' ||
      !navigator.bluetooth ||
      typeof navigator.bluetooth.getDevices !== 'function'
    ) {
      return;
    }

    let cancelled = false;
    navigator.bluetooth
      .getDevices()
      .then(devices => {
        if (cancelled || !isMountedRef.current) return;
        if (
          !Array.isArray(devices) ||
          devices.length === 0 ||
          selectedDeviceRef.current ||
          currentSessionRef.current ||
          statusRef.current !== 'idle' ||
          manualDisconnectRef.current ||
          isSimulatedRef.current ||
          activeConnectAttemptIdRef.current !== null ||
          activeReconnectAttemptIdRef.current !== null
        ) {
          return;
        }
        const authorized = devices[0];
        if (!authorized || manuallyDisconnectedDevices.has(authorized)) {
          return;
        }
        setAuthorizedDevice(authorized);
        setDeviceName(authorized.name || 'Fascia Cardio BLE');
        setBleStatus('disconnected');
      })
      .catch(err => {
        console.warn('navigator.bluetooth.getDevices() failed:', err);
      });

    return () => {
      cancelled = true;
    };
  }, [isSupported, setAuthorizedDevice, setBleStatus]);

  // Foreground recovery: detect silent background drops & perform at most 1 controlled reconnect
  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') {
      return;
    }

    const handleForegroundResume = () => {
      if (!isMountedRef.current || !isSupported || isSimulatedRef.current) return;
      if (document.visibilityState === 'hidden') return;

      const currentStatus = statusRef.current;
      const activeRec = currentSessionRef.current;
      const activeDev = activeRec?.device ?? selectedDeviceRef.current;

      // Case 1: UI believes it is connected, but GATT dropped silently in background
      if (
        currentStatus === 'connected' &&
        activeRec &&
        activeRec.phase === 'active' &&
        activeDev &&
        activeDev.gatt &&
        !activeDev.gatt.connected
      ) {
        const hadPriorBlockedTransport = isDeviceTransportBlocked(activeDev);
        claimTeardownAndLock(activeRec, 'unexpected');

        if (activeRec.characteristic !== null || activeRec.device.gatt?.connected) {
          void trackHardwareOp(
            enqueueDeviceHardwareOp(activeRec.device, () =>
              runHardwareTeardownSteps(activeRec)
            )
          );
        } else {
          activeRec.hardwareTeardownCompleted = true;
          activeRec.physicalDisconnectConfirmed = true;
          attemptFinalizeNeutralization(activeRec);
        }

        setAuthorizedDevice(activeDev);
        setDeviceName(activeDev.name || 'Fascia Cardio BLE');
        setCurrentBpm(null);
        setBatteryLevel(null);
        setLastDisconnectReason('unexpected');
        setBleStatus('disconnected');

        if (
          activeSessionIdRef.current &&
          !manualDisconnectRef.current &&
          !foregroundReconnectAttemptedRef.current &&
          !hadPriorBlockedTransport
        ) {
          foregroundReconnectAttemptedRef.current = true;
          void reconnectRef.current();
        }
        return;
      }

      // Case 2: Already marked disconnected after an involuntary drop during active session
      if (
        currentStatus === 'disconnected' &&
        selectedDeviceRef.current &&
        activeSessionIdRef.current &&
        !manualDisconnectRef.current &&
        !foregroundReconnectAttemptedRef.current &&
        activeConnectAttemptIdRef.current === null &&
        activeReconnectAttemptIdRef.current === null &&
        !isDeviceTransportBlocked(selectedDeviceRef.current)
      ) {
        foregroundReconnectAttemptedRef.current = true;
        void reconnectRef.current();
      }
    };

    document.addEventListener('visibilitychange', handleForegroundResume);
    window.addEventListener('pageshow', handleForegroundResume);

    return () => {
      document.removeEventListener('visibilitychange', handleForegroundResume);
      window.removeEventListener('pageshow', handleForegroundResume);
    };
  }, [claimTeardownAndLock, isSupported, setAuthorizedDevice, setBleStatus, trackHardwareOp]);

  // Unmount cleanup: detaches app listeners synchronously, delegates all GATT hardware ops to shared queue
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      connectionAttemptRef.current += 1;
      activeConnectAttemptIdRef.current = null;
      activeReconnectAttemptIdRef.current = null;
      isDisconnectingIntentionallyRef.current = true;

      stopSimulationTimer();

      const activeRec = currentSessionRef.current;
      selectedDeviceRef.current = null;

      if (activeRec) {
        claimTeardownAndLock(activeRec, 'unmount');

        if (activeRec.handshakeSettled) {
          void trackHardwareOp(
            enqueueDeviceHardwareOp(activeRec.device, () =>
              runHardwareTeardownSteps(activeRec)
            )
          );
        }
      }
    };
  }, [claimTeardownAndLock, stopSimulationTimer, trackHardwareOp]);

  const isConnected = deriveIsBleConnected(connectionStatus, isSimulated);
  const isConnecting = deriveIsBleConnecting(connectionStatus);
  const canReconnect =
    hasAuthorizedDevice &&
    !isSimulated &&
    (connectionStatus === 'disconnected' || connectionStatus === 'error');

  const sessionRealSamples = useMemo(
    () =>
      activeSessionId
        ? realSamples.filter(
            s =>
              s.sessionId === activeSessionId &&
              s.isSimulated !== true &&
              isValidHeartRateBpm(s.bpm)
          )
        : [],
    [activeSessionId, realSamples]
  );

  const sessionSimulatedSamples = useMemo(
    () =>
      activeSessionId
        ? simulatedSamples.filter(
            s =>
              s.sessionId === activeSessionId &&
              s.isSimulated === true &&
              isValidHeartRateBpm(s.bpm)
          )
        : [],
    [activeSessionId, simulatedSamples]
  );

  const hasRealSamples = sessionRealSamples.length > 0;
  const hasSimulatedOnlySamples = !hasRealSamples && sessionSimulatedSamples.length > 0;

  const samples = hasRealSamples ? sessionRealSamples : sessionSimulatedSamples;

  const avgBpm =
    samples.length > 0
      ? Math.round(samples.reduce((sum, s) => sum + s.bpm, 0) / samples.length)
      : 0;

  const maxBpm = samples.length > 0 ? Math.max(...samples.map(s => s.bpm)) : 0;
  const minBpm = samples.length > 0 ? Math.min(...samples.map(s => s.bpm)) : 0;

  const realZoneBreakdown = useMemo(
    () => computeHeartRateZonesFromSamples(sessionRealSamples),
    [sessionRealSamples]
  );

  const demoZoneBreakdown = useMemo(
    () =>
      computeHeartRateZonesFromSamples(sessionSimulatedSamples, {
        includeSimulated: true,
      }),
    [sessionSimulatedSamples]
  );

  const zoneBreakdown = hasRealSamples ? realZoneBreakdown : demoZoneBreakdown;

  const getSessionData = useCallback((): HeartRateSessionData | undefined => {
    if (!activeSessionId || (!hasRealSamples && !hasSimulatedOnlySamples)) {
      return undefined;
    }

    if (hasRealSamples) {
      return {
        sessionId: activeSessionId,
        connectedDeviceName: !isSimulated ? deviceName || undefined : undefined,
        currentBpm:
          !isSimulated && isValidHeartRateBpm(currentBpm) ? currentBpm : undefined,
        avgBpm,
        maxBpm,
        minBpm,
        samples: sessionRealSamples,
        zones: realZoneBreakdown,
        batteryLevel: !isSimulated && batteryLevel !== null ? batteryLevel : undefined,
        isSimulated: false,
      };
    }

    return {
      sessionId: activeSessionId,
      connectedDeviceName: deviceName || 'Fascia Cardio (Simulazione)',
      currentBpm: isValidHeartRateBpm(currentBpm) ? currentBpm : undefined,
      avgBpm,
      maxBpm,
      minBpm,
      samples: sessionSimulatedSamples,
      zones: demoZoneBreakdown,
      batteryLevel: batteryLevel !== null ? batteryLevel : undefined,
      isSimulated: true,
    };
  }, [
    activeSessionId,
    hasRealSamples,
    hasSimulatedOnlySamples,
    isSimulated,
    deviceName,
    currentBpm,
    avgBpm,
    maxBpm,
    minBpm,
    sessionRealSamples,
    realZoneBreakdown,
    sessionSimulatedSamples,
    demoZoneBreakdown,
    batteryLevel,
  ]);

  return (
    <HeartRateContext.Provider
      value={{
        isConnected,
        isConnecting,
        connectionStatus,
        canReconnect,
        hasUnresolvedTransports,
        isSelectedDeviceBlocked,
        lastDisconnectReason,
        deviceName,
        currentBpm,
        avgBpm,
        maxBpm,
        minBpm,
        batteryLevel,
        isSimulated,
        isSupported,
        isInsideIframe,
        isPermissionsPolicyBlocked,
        errorMessage,
        samples,
        zoneBreakdown,
        connect,
        reconnect,
        disconnect,
        toggleSimulation,
        resetSessionData,
        getSessionData,
      }}
    >
      {children}
    </HeartRateContext.Provider>
  );
};

export const useHeartRate = (): HeartRateContextType => {
  const context = useContext(HeartRateContext);
  if (!context) {
    throw new Error('useHeartRate must be used within a HeartRateProvider');
  }
  return context;
};
