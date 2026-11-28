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

export interface HeartRateContextType {
  isConnected: boolean;
  isConnecting: boolean;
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
  disconnect: () => void;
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

  const [isConnected, setIsConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [deviceName, setDeviceName] = useState<string | null>(null);
  const [currentBpm, setCurrentBpm] = useState<number | null>(null);
  const [batteryLevel, setBatteryLevel] = useState<number | null>(null);
  const [isSimulated, setIsSimulated] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isPermissionsPolicyBlocked, setIsPermissionsPolicyBlocked] = useState(false);

  // Detect whether we are running embedded inside an iframe (like AI Studio preview)
  const isInsideIframe = typeof window !== 'undefined' && window.self !== window.top;

  // Separate real BLE samples and simulated (Demo) samples, permanently scoped by sessionId & provenance
  const [realSamples, setRealSamples] = useState<HeartRateSample[]>([]);
  const [simulatedSamples, setSimulatedSamples] = useState<HeartRateSample[]>([]);

  // BLE device and characteristic references
  const deviceRef = useRef<BluetoothDevice | null>(null);
  const characteristicRef = useRef<BluetoothRemoteGATTCharacteristic | null>(null);
  const sessionStartTimeRef = useRef<number>(activeSessionStartTime ?? Date.now());
  const simulationIntervalRef = useRef<number | null>(null);
  const connectionAttemptRef = useRef<number>(0);

  // Synchronously track active session ID so BLE / interval callbacks see immediate session transitions
  const activeSessionIdRef = useRef<string | null>(activeSessionId);
  activeSessionIdRef.current = activeSessionId;
  const prevSessionIdRef = useRef<string | null>(activeSessionId);

  // Check Web Bluetooth support
  const isSupported =
    typeof window !== 'undefined' && typeof navigator !== 'undefined' && 'bluetooth' in navigator;

  const stopSimulationTimer = useCallback(() => {
    if (simulationIntervalRef.current !== null) {
      window.clearInterval(simulationIntervalRef.current);
      simulationIntervalRef.current = null;
    }
  }, []);

  const recordSample = useCallback((bpm: number, simulatedSample: boolean) => {
    if (!isValidHeartRateBpm(bpm)) return;

    const sessionId = activeSessionIdRef.current;
    if (!sessionId) {
      // Packets outside an active session may still update live currentBpm,
      // but must never accumulate into session history.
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

  // Forward-declared listener refs so addEventListener/removeEventListener always share exact identities
  const characteristicHandlerRef = useRef<(event: Event) => void>(() => {});
  const disconnectedHandlerRef = useRef<(event: Event) => void>(() => {});

  const characteristicListenerRef = useRef<EventListener>((event: Event) => {
    characteristicHandlerRef.current(event);
  });
  const disconnectedListenerRef = useRef<EventListener>((event: Event) => {
    disconnectedHandlerRef.current(event);
  });

  const cleanupBleResources = useCallback((invalidatePendingAttempt = true) => {
    if (invalidatePendingAttempt) {
      connectionAttemptRef.current += 1;
    }

    const currentChar = characteristicRef.current;
    if (currentChar) {
      try {
        currentChar.removeEventListener(
          'characteristicvaluechanged',
          characteristicListenerRef.current
        );
        currentChar.stopNotifications().catch(() => {});
      } catch (e) {
        console.warn('Error stopping notifications:', e);
      }
      characteristicRef.current = null;
    }

    const currentDevice = deviceRef.current;
    if (currentDevice) {
      try {
        currentDevice.removeEventListener(
          'gattserverdisconnected',
          disconnectedListenerRef.current
        );
        if (currentDevice.gatt && currentDevice.gatt.connected) {
          currentDevice.gatt.disconnect();
        }
      } catch (e) {
        console.warn('Error disconnecting BLE device:', e);
      }
      deviceRef.current = null;
    }
  }, []);

  characteristicHandlerRef.current = (event: Event) => {
    const target = event.target as BluetoothRemoteGATTCharacteristic | null;
    if (!target || target !== characteristicRef.current || !target.value) {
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

  disconnectedHandlerRef.current = (event: Event) => {
    const targetDevice = event.target as BluetoothDevice | null;
    if (targetDevice && deviceRef.current && targetDevice !== deviceRef.current) {
      return;
    }
    console.log('Fascia cardio BLE disconnessa');
    cleanupBleResources(true);
    setIsConnected(false);
    setIsConnecting(false);
    setIsSimulated(false);
    setCurrentBpm(null);
    setDeviceName(null);
    setBatteryLevel(null);
  };

  // Automatically reset session HR samples whenever activeSessionId changes
  useEffect(() => {
    if (prevSessionIdRef.current !== activeSessionId) {
      prevSessionIdRef.current = activeSessionId;
      setRealSamples([]);
      setSimulatedSamples([]);
      sessionStartTimeRef.current = activeSessionStartTime ?? Date.now();
    }
  }, [activeSessionId, activeSessionStartTime]);

  // Cleanup all BLE listeners, GATT connection & simulation interval on unmount
  useEffect(() => {
    return () => {
      stopSimulationTimer();
      cleanupBleResources(true);
    };
  }, [stopSimulationTimer, cleanupBleResources]);

  // Derive strictly session-isolated sample sets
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

  // In mixed sessions, real BLE samples always take exclusive precedence and simulated samples are excluded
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

  // Connect via Web Bluetooth (with optional broad filter)
  const connect = useCallback(
    async (acceptAllDevices: boolean = false): Promise<boolean> => {
      setErrorMessage(null);
      setIsPermissionsPolicyBlocked(false);

      if (!isSupported) {
        setErrorMessage(
          'Web Bluetooth non supportato su questo browser. Usa Google Chrome su Android, PC o Mac.'
        );
        return false;
      }

      // Stop simulation and clean up any previous BLE connection before attempting a new one
      stopSimulationTimer();
      cleanupBleResources(true);
      setIsSimulated(false);
      setIsConnected(false);
      setCurrentBpm(null);
      setDeviceName(null);
      setBatteryLevel(null);

      const attemptId = ++connectionAttemptRef.current;
      let localDevice: BluetoothDevice | null = null;
      let localChar: BluetoothRemoteGATTCharacteristic | null = null;

      const rollbackLocalConnection = () => {
        if (localChar) {
          try {
            localChar.removeEventListener(
              'characteristicvaluechanged',
              characteristicListenerRef.current
            );
            localChar.stopNotifications().catch(() => {});
          } catch {
            // ignore rollback cleanup errors
          }
          if (characteristicRef.current === localChar) {
            characteristicRef.current = null;
          }
          localChar = null;
        }
        if (localDevice) {
          try {
            localDevice.removeEventListener(
              'gattserverdisconnected',
              disconnectedListenerRef.current
            );
            if (localDevice.gatt && localDevice.gatt.connected) {
              localDevice.gatt.disconnect();
            }
          } catch {
            // ignore rollback cleanup errors
          }
          if (deviceRef.current === localDevice) {
            deviceRef.current = null;
          }
          localDevice = null;
        }
      };

      try {
        setIsConnecting(true);

        const optionalServices: BluetoothServiceUUID[] = [
          'heart_rate',
          0x180d,
          '0000180d-0000-1000-8000-00805f9b34fb',
          'battery_service',
          0x180f,
          '0000180f-0000-1000-8000-00805f9b34fb',
        ];

        const device = acceptAllDevices
          ? await navigator.bluetooth!.requestDevice({
              acceptAllDevices: true,
              optionalServices,
            })
          : await navigator.bluetooth!.requestDevice({
              filters: [{ services: ['heart_rate'] }],
              optionalServices,
            });

        if (attemptId !== connectionAttemptRef.current) {
          return false;
        }

        localDevice = device;
        deviceRef.current = device;
        device.addEventListener('gattserverdisconnected', disconnectedListenerRef.current);

        // Connect GATT server
        const server = await device.gatt!.connect();

        if (attemptId !== connectionAttemptRef.current) {
          rollbackLocalConnection();
          return false;
        }

        // Get Heart Rate Service with dual fallback
        let hrService: BluetoothRemoteGATTService;
        try {
          hrService = await server.getPrimaryService('heart_rate');
        } catch {
          hrService = await server.getPrimaryService(0x180d);
        }

        // Get Heart Rate Measurement Characteristic with dual fallback
        let hrChar: BluetoothRemoteGATTCharacteristic;
        try {
          hrChar = await hrService.getCharacteristic('heart_rate_measurement');
        } catch {
          hrChar = await hrService.getCharacteristic(0x2a37);
        }

        if (attemptId !== connectionAttemptRef.current) {
          rollbackLocalConnection();
          return false;
        }

        localChar = hrChar;
        characteristicRef.current = hrChar;

        // Start notifications
        await hrChar.startNotifications();

        if (attemptId !== connectionAttemptRef.current) {
          rollbackLocalConnection();
          return false;
        }

        hrChar.addEventListener('characteristicvaluechanged', characteristicListenerRef.current);

        // Optional: try to read battery level
        try {
          let batteryService: BluetoothRemoteGATTService | undefined;
          try {
            batteryService = await server.getPrimaryService('battery_service');
          } catch {
            batteryService = await server.getPrimaryService(0x180f);
          }
          if (batteryService && attemptId === connectionAttemptRef.current) {
            const batteryChar = await batteryService.getCharacteristic('battery_level');
            const batteryData = await batteryChar.readValue();
            const level = batteryData.getUint8(0);
            if (attemptId === connectionAttemptRef.current) {
              setBatteryLevel(level);
            }
          }
        } catch {
          // Battery service optional
        }

        if (attemptId !== connectionAttemptRef.current) {
          rollbackLocalConnection();
          return false;
        }

        setDeviceName(device.name || 'Fascia Cardio BLE');
        setIsConnected(true);
        setIsConnecting(false);
        setIsSimulated(false);
        return true;
      } catch (err: unknown) {
        rollbackLocalConnection();
        console.warn('BLE connection error:', err);
        setIsConnected(false);
        setIsConnecting(false);
        setCurrentBpm(null);
        setDeviceName(null);
        setBatteryLevel(null);
        const msg = err instanceof Error ? err.message : String(err);

        // Inspect for common mobile Chrome issues:
        if (msg.includes('permissions policy') || msg.includes('disallowed by permissions policy')) {
          setIsPermissionsPolicyBlocked(true);
          setErrorMessage(
            "Il browser blocca il Bluetooth all'interno dell'anteprima (iFrame). Apri l'app direttamente in Google Chrome o dalla schermata Home per connettere la fascia."
          );
        } else if (
          msg.includes('User cancelled') ||
          msg.includes('User cancelled the requestDevice() chooser')
        ) {
          setErrorMessage('Ricerca dispositivo annullata.');
        } else if (
          msg.includes('GATT') ||
          msg.includes('Connection failed') ||
          msg.includes('NetworkError')
        ) {
          setErrorMessage(
            "Connessione fallita. Se la fascia risulta collegata nelle impostazioni Bluetooth del telefono o a un'altra app, DISSOCIALA dalle impostazioni del telefono per liberarla e riprova!"
          );
        } else {
          setErrorMessage(`Impossibile connettere la fascia: ${msg}`);
        }
        return false;
      }
    },
    [isSupported, stopSimulationTimer, cleanupBleResources]
  );

  // Disconnect device or simulation cleanly
  const disconnect = useCallback(() => {
    stopSimulationTimer();
    cleanupBleResources(true);

    setIsConnected(false);
    setIsConnecting(false);
    setIsSimulated(false);
    setCurrentBpm(null);
    setDeviceName(null);
    setBatteryLevel(null);
  }, [stopSimulationTimer, cleanupBleResources]);

  // Simulation mode (for testing without physical chest strap)
  const toggleSimulation = useCallback(() => {
    if (isSimulated) {
      stopSimulationTimer();
      setIsSimulated(false);
      setIsConnected(false);
      setCurrentBpm(null);
      setDeviceName(null);
      setBatteryLevel(null);
    } else {
      // Stop real device if connected
      disconnect();

      setIsSimulated(true);
      setIsConnected(true);
      setDeviceName('Fascia Cardio (Simulazione)');
      setBatteryLevel(92);
      setErrorMessage(null);

      let currentSimBpm = 132;
      setCurrentBpm(currentSimBpm);
      recordSample(currentSimBpm, true);

      simulationIntervalRef.current = window.setInterval(() => {
        // Natural heart rate drift simulation between 115 and 178
        const delta = Math.floor(Math.random() * 5) - 2;
        currentSimBpm = Math.min(178, Math.max(115, currentSimBpm + delta));
        setCurrentBpm(currentSimBpm);
        recordSample(currentSimBpm, true);
      }, 1000);
    }
  }, [isSimulated, stopSimulationTimer, disconnect, recordSample]);

  const resetSessionData = useCallback(() => {
    setRealSamples([]);
    setSimulatedSamples([]);
    sessionStartTimeRef.current = Date.now();
    setCurrentBpm(null);
  }, []);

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
