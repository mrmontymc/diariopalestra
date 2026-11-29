export type BleConnectionStatus =
  | 'idle'
  | 'requesting-device'
  | 'connecting'
  | 'connected'
  | 'disconnecting'
  | 'disconnected'
  | 'reconnecting'
  | 'error';

export type BleDisconnectReason = 'manual' | 'unexpected' | 'error' | null;

export type GattSessionPhase = 'pending' | 'active' | 'tearing_down' | 'closed';

export type GattTeardownOwner =
  | 'none'
  | 'rollback'
  | 'disconnect'
  | 'switch'
  | 'reconnect'
  | 'unexpected'
  | 'unmount';

export const BLE_OPTIONAL_SERVICES: BluetoothServiceUUID[] = [
  'heart_rate',
  0x180d,
  '0000180d-0000-1000-8000-00805f9b34fb',
  'battery_service',
  0x180f,
  '0000180f-0000-1000-8000-00805f9b34fb',
];

export const DEFAULT_GATT_TEARDOWN_TIMEOUT_MS = 1000;
export const DEFAULT_BATTERY_READ_TIMEOUT_MS = 1500;

export function deriveIsBleConnected(
  status: BleConnectionStatus,
  isSimulated: boolean
): boolean {
  return status === 'connected' || isSimulated;
}

export function deriveIsBleConnecting(status: BleConnectionStatus): boolean {
  return (
    status === 'requesting-device' ||
    status === 'connecting' ||
    status === 'reconnecting'
  );
}

export function isBleBusyStatus(status: BleConnectionStatus): boolean {
  return deriveIsBleConnecting(status) || status === 'disconnecting';
}

export function getBleStatusLabel(
  status: BleConnectionStatus,
  isSimulated: boolean
): string {
  if (isSimulated || status === 'connected') return 'Connessa';
  switch (status) {
    case 'requesting-device':
    case 'connecting':
      return 'Connessione in corso...';
    case 'reconnecting':
      return 'Riconnessione in corso...';
    case 'disconnecting':
      return 'Disconnessione...';
    case 'disconnected':
      return 'Connessione interrotta';
    case 'error':
      return 'Errore BLE';
    case 'idle':
    default:
      return 'Non connessa';
  }
}

export interface ClassifiedBleError {
  message: string;
  isPermissionsPolicyBlocked: boolean;
  isUserCancelled: boolean;
}

export function classifyBleError(err: unknown): ClassifiedBleError {
  const msg = err instanceof Error ? err.message : String(err);
  const name = err instanceof Error ? err.name : '';
  const normalized = msg.toLowerCase();

  if (
    normalized.includes('permissions policy') ||
    normalized.includes('disallowed by permissions policy')
  ) {
    return {
      isPermissionsPolicyBlocked: true,
      isUserCancelled: false,
      message:
        "Il browser blocca il Bluetooth all'interno dell'anteprima (iFrame). Apri l'app direttamente in Google Chrome o dalla schermata Home per connettere la fascia.",
    };
  }

  if (
    normalized.includes('user cancelled') ||
    normalized.includes('user canceled') ||
    (name === 'NotFoundError' &&
      (normalized.includes('cancel') || normalized.includes('chooser') || normalized.includes('no device')))
  ) {
    return {
      isPermissionsPolicyBlocked: false,
      isUserCancelled: true,
      message: 'Ricerca dispositivo annullata.',
    };
  }

  if (
    normalized.includes('gatt') ||
    normalized.includes('connection failed') ||
    normalized.includes('networkerror') ||
    normalized.includes('notconnectederror') ||
    normalized.includes('disconnected')
  ) {
    return {
      isPermissionsPolicyBlocked: false,
      isUserCancelled: false,
      message:
        "Connessione fallita. Se la fascia risulta collegata nelle impostazioni Bluetooth del telefono o a un'altra app, DISSOCIALA dalle impostazioni del telefono per liberarla e riprova!",
    };
  }

  return {
    isPermissionsPolicyBlocked: false,
    isUserCancelled: false,
    message: `Impossibile connettere la fascia: ${msg}`,
  };
}

export function detachCharacteristicListener(
  characteristic: BluetoothRemoteGATTCharacteristic | null | undefined,
  listener: EventListener | null | undefined
): void {
  if (!characteristic || !listener) return;
  try {
    characteristic.removeEventListener('characteristicvaluechanged', listener);
  } catch {
    // ignore listener removal failures on stale objects
  }
}

export function detachDeviceDisconnectedListener(
  device: BluetoothDevice | null | undefined,
  listener: EventListener | null | undefined
): void {
  if (!device || !listener) return;
  try {
    device.removeEventListener('gattserverdisconnected', listener);
  } catch {
    // ignore listener removal failures on stale objects
  }
}

export async function withBoundedTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  fallbackValue: T
): Promise<T> {
  if (timeoutMs <= 0) {
    return Promise.race([promise, Promise.resolve(fallbackValue)]);
  }

  let timerId: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<T>(resolve => {
        timerId = setTimeout(() => resolve(fallbackValue), timeoutMs);
      }),
    ]);
  } finally {
    if (timerId !== null) {
      clearTimeout(timerId);
    }
  }
}

export interface StopNotificationsResult {
  completed: boolean;
  reason: 'no-characteristic' | 'not-supported' | 'stopped' | 'error' | 'timeout';
}

export async function stopCharacteristicNotificationsSafe(
  characteristic: BluetoothRemoteGATTCharacteristic | null | undefined,
  listener: EventListener | null | undefined,
  timeoutMs: number = DEFAULT_GATT_TEARDOWN_TIMEOUT_MS
): Promise<StopNotificationsResult> {
  if (!characteristic) {
    return { completed: true, reason: 'no-characteristic' };
  }

  detachCharacteristicListener(characteristic, listener);

  if (typeof characteristic.stopNotifications !== 'function') {
    return { completed: true, reason: 'not-supported' };
  }

  try {
    const stopPromise = characteristic
      .stopNotifications()
      .then(() => 'stopped' as const)
      .catch(() => 'error' as const);
    const outcome = await withBoundedTimeout<'stopped' | 'error' | 'timeout'>(
      stopPromise,
      timeoutMs,
      'timeout'
    );
    return {
      completed: outcome !== 'timeout',
      reason: outcome,
    };
  } catch {
    return { completed: true, reason: 'error' };
  }
}

export type DisconnectGattConfirmReason =
  | 'no-device'
  | 'no-gatt'
  | 'already-disconnected'
  | 'sync-disconnected'
  | 'event-confirmed'
  | 'timeout-still-connected'
  | 'listener-attach-failed';

export interface DisconnectGattResult {
  confirmed: boolean;
  reason: DisconnectGattConfirmReason;
}

export async function disconnectGattSafe(
  device: BluetoothDevice | null | undefined,
  existingListener: EventListener | null | undefined,
  timeoutMs: number = DEFAULT_GATT_TEARDOWN_TIMEOUT_MS
): Promise<DisconnectGattResult> {
  if (!device) {
    return { confirmed: true, reason: 'no-device' };
  }

  detachDeviceDisconnectedListener(device, existingListener);

  const gatt = device.gatt;
  if (!gatt) {
    return { confirmed: true, reason: 'no-gatt' };
  }

  const wasConnectedBefore = Boolean(gatt.connected);
  let confirmListener: EventListener | null = null;
  let resolvedByEvent = false;
  let resolveConfirm: (() => void) | null = null;

  const confirmPromise = new Promise<void>(resolve => {
    resolveConfirm = resolve;
  });

  confirmListener = (event: Event) => {
    const target = (event?.target as BluetoothDevice | null) ?? device;
    if (target !== device) return;
    resolvedByEvent = true;
    resolveConfirm?.();
  };

  try {
    device.addEventListener('gattserverdisconnected', confirmListener);
  } catch {
    confirmListener = null;
  }

  try {
    // Always invoke disconnect() when gatt exists, even if gatt.connected flickered false
    gatt.disconnect();
  } catch {
    // ignore synchronous disconnect throws
  }

  try {
    if (resolvedByEvent) {
      return { confirmed: true, reason: 'event-confirmed' };
    }
    if (!gatt.connected) {
      return {
        confirmed: true,
        reason: wasConnectedBefore ? 'sync-disconnected' : 'already-disconnected',
      };
    }
    if (!confirmListener) {
      return { confirmed: false, reason: 'listener-attach-failed' };
    }

    await withBoundedTimeout(confirmPromise, timeoutMs, undefined);

    if (resolvedByEvent) {
      return { confirmed: true, reason: 'event-confirmed' };
    }
    if (!gatt.connected) {
      return { confirmed: true, reason: 'sync-disconnected' };
    }

    return { confirmed: false, reason: 'timeout-still-connected' };
  } finally {
    if (confirmListener) {
      detachDeviceDisconnectedListener(device, confirmListener);
    }
  }
}

export interface GattSessionRecord {
  readonly attemptId: number;
  readonly device: BluetoothDevice;

  phase: GattSessionPhase;
  teardownOwner: GattTeardownOwner;

  hasConnectedAtLeastOnce: boolean;
  sawEarlyDisconnectEvent: boolean;
  teardownRequested: boolean;
  handshakeSettled: boolean;
  hardwareTeardownCompleted: boolean;
  physicalDisconnectConfirmed: boolean;
  transportNeutralized: boolean;

  readonly neutralizedPromise: Promise<void>;
  readonly resolveNeutralized: () => void;

  characteristic: BluetoothRemoteGATTCharacteristic | null;
  charListener: EventListener | null;
  disconnectedListener: EventListener | null;
  neutralizationListener: EventListener | null;
  batteryAborted: boolean;
}

export function createGattSessionRecord(
  device: BluetoothDevice,
  attemptId: number
): GattSessionRecord {
  let resolved = false;
  let resolveFn!: () => void;
  const neutralizedPromise = new Promise<void>(resolve => {
    resolveFn = () => {
      if (!resolved) {
        resolved = true;
        resolve();
      }
    };
  });

  return {
    attemptId,
    device,
    phase: 'pending',
    teardownOwner: 'none',
    hasConnectedAtLeastOnce: false,
    sawEarlyDisconnectEvent: false,
    teardownRequested: false,
    handshakeSettled: false,
    hardwareTeardownCompleted: false,
    physicalDisconnectConfirmed: false,
    transportNeutralized: false,
    neutralizedPromise,
    resolveNeutralized: resolveFn,
    characteristic: null,
    charListener: null,
    disconnectedListener: null,
    neutralizationListener: null,
    batteryAborted: false,
  };
}

/**
 * Module-level hardware transport coordinator (scoped strictly to device locks,
 * per-device hardware teardown queues, and session-level manual disconnect markers).
 * Holds zero UI state.
 */
export const unresolvedRecordsByDevice = new Map<BluetoothDevice, Set<GattSessionRecord>>();
export const deviceHardwareQueueMap = new WeakMap<BluetoothDevice, Promise<void>>();
export const manuallyDisconnectedDevices = new WeakSet<BluetoothDevice>();

const coordinatorObservers = new Set<(device: BluetoothDevice, finalizedRecord?: GattSessionRecord) => void>();

export function subscribeBleCoordinator(
  listener: (device: BluetoothDevice, finalizedRecord?: GattSessionRecord) => void
): () => void {
  coordinatorObservers.add(listener);
  return () => {
    coordinatorObservers.delete(listener);
  };
}

function notifyBleCoordinator(device: BluetoothDevice, finalizedRecord?: GattSessionRecord): void {
  for (const observer of Array.from(coordinatorObservers)) {
    try {
      observer(device, finalizedRecord);
    } catch {
      // ignore observer errors
    }
  }
}

export function addUnresolvedRecord(record: GattSessionRecord): void {
  let set = unresolvedRecordsByDevice.get(record.device);
  if (!set) {
    set = new Set<GattSessionRecord>();
    unresolvedRecordsByDevice.set(record.device, set);
  }
  set.add(record);
  notifyBleCoordinator(record.device);
}

function removeUnresolvedRecord(record: GattSessionRecord): void {
  const set = unresolvedRecordsByDevice.get(record.device);
  if (!set) return;
  set.delete(record);
  if (set.size === 0) {
    unresolvedRecordsByDevice.delete(record.device);
  }
  notifyBleCoordinator(record.device, record);
}

export function getUnresolvedRecordsForDevice(
  device: BluetoothDevice | null | undefined
): GattSessionRecord[] {
  if (!device) return [];
  const set = unresolvedRecordsByDevice.get(device);
  return set ? Array.from(set) : [];
}

export function isDeviceTransportBlocked(
  device: BluetoothDevice | null | undefined
): boolean {
  if (!device) return false;
  const set = unresolvedRecordsByDevice.get(device);
  return Boolean(set && set.size > 0);
}

export function hasAnyUnresolvedTransports(): boolean {
  return unresolvedRecordsByDevice.size > 0;
}

export function enqueueDeviceHardwareOp<T>(
  device: BluetoothDevice,
  op: () => Promise<T>
): Promise<T> {
  const prev = deviceHardwareQueueMap.get(device) ?? Promise.resolve();
  const next = prev.then(
    () => op(),
    () => op()
  );
  deviceHardwareQueueMap.set(
    device,
    next.then(
      () => undefined,
      () => undefined
    )
  );
  return next;
}

export function waitForDeviceHardwareQueue(
  device: BluetoothDevice | null | undefined
): Promise<void> {
  if (!device) return Promise.resolve();
  return deviceHardwareQueueMap.get(device) ?? Promise.resolve();
}

export function detachRecordAppListeners(record: GattSessionRecord): void {
  if (record.characteristic && record.charListener) {
    detachCharacteristicListener(record.characteristic, record.charListener);
  }
  record.charListener = null;

  if (record.disconnectedListener) {
    detachDeviceDisconnectedListener(record.device, record.disconnectedListener);
  }
  record.disconnectedListener = null;
}

export function detachNeutralizationListener(record: GattSessionRecord): void {
  if (record.neutralizationListener) {
    detachDeviceDisconnectedListener(record.device, record.neutralizationListener);
    record.neutralizationListener = null;
  }
}

/**
 * Single authorized finalizer for record neutralization.
 * Sets transportNeutralized = true, phase = 'closed', removes the record from
 * unresolvedRecordsByDevice, and resolves the one-shot neutralizedPromise.
 */
export function attemptFinalizeNeutralization(record: GattSessionRecord): boolean {
  if (record.transportNeutralized) {
    return true;
  }

  if (
    !record.teardownRequested ||
    !record.handshakeSettled ||
    !record.hardwareTeardownCompleted
  ) {
    return false;
  }

  if (record.device.gatt?.connected) {
    return false;
  }

  if (!record.physicalDisconnectConfirmed) {
    return false;
  }

  detachRecordAppListeners(record);
  detachNeutralizationListener(record);

  record.characteristic = null;
  record.transportNeutralized = true;
  record.phase = 'closed';

  removeUnresolvedRecord(record);
  record.resolveNeutralized();
  return true;
}

export function attachNeutralizationListener(record: GattSessionRecord): void {
  if (
    record.transportNeutralized ||
    !record.teardownRequested ||
    record.neutralizationListener !== null
  ) {
    return;
  }

  const gatt = record.device.gatt;
  if (!gatt || !gatt.connected) {
    if (record.handshakeSettled && record.hardwareTeardownCompleted) {
      record.physicalDisconnectConfirmed = true;
      attemptFinalizeNeutralization(record);
    }
    return;
  }

  const listener: EventListener = (event: Event) => {
    const target = (event?.target as BluetoothDevice | null) ?? record.device;
    if (target !== record.device) return;
    if (record.device.gatt?.connected) return;

    detachNeutralizationListener(record);
    record.physicalDisconnectConfirmed = true;
    attemptFinalizeNeutralization(record);
  };

  record.neutralizationListener = listener;
  try {
    record.device.addEventListener('gattserverdisconnected', listener);
  } catch {
    record.neutralizationListener = null;
  }

  // Mandatory race guard: re-check immediately after registering the listener
  if (!record.device.gatt?.connected) {
    detachNeutralizationListener(record);
    record.physicalDisconnectConfirmed = true;
    if (record.handshakeSettled && record.hardwareTeardownCompleted) {
      attemptFinalizeNeutralization(record);
    }
  }
}

/**
 * Leaf hardware teardown operation safe to execute inside deviceHardwareQueueMap.
 * Never awaits neutralizedPromise, handshakeSettled, or another queued operation.
 */
export async function runHardwareTeardownSteps(
  record: GattSessionRecord,
  timeoutMs: number = DEFAULT_GATT_TEARDOWN_TIMEOUT_MS
): Promise<DisconnectGattResult> {
  detachRecordAppListeners(record);

  const charToStop = record.characteristic;
  record.characteristic = null;
  if (charToStop) {
    await stopCharacteristicNotificationsSafe(charToStop, null, timeoutMs);
  }

  const result = await disconnectGattSafe(record.device, null, timeoutMs);

  record.hardwareTeardownCompleted = true;

  if (result.confirmed || !record.device.gatt?.connected) {
    record.physicalDisconnectConfirmed = true;
    attemptFinalizeNeutralization(record);
  } else {
    record.physicalDisconnectConfirmed = false;
    attachNeutralizationListener(record);
  }

  return result;
}

/**
 * Waits (outside any hardware queue) up to timeoutMs for all unresolved records
 * belonging to `device` to neutralize. Re-sweeps only settled records whose
 * hardware teardown steps have completed before declaring the device unblocked.
 */
export async function waitForDeviceNeutralization(
  device: BluetoothDevice,
  timeoutMs: number = DEFAULT_GATT_TEARDOWN_TIMEOUT_MS
): Promise<boolean> {
  const trySweep = () => {
    const records = getUnresolvedRecordsForDevice(device);
    for (const rec of records) {
      if (
        rec.handshakeSettled &&
        rec.hardwareTeardownCompleted &&
        !rec.device.gatt?.connected
      ) {
        rec.physicalDisconnectConfirmed = true;
        attemptFinalizeNeutralization(rec);
      }
    }
    return !isDeviceTransportBlocked(device);
  };

  if (trySweep()) {
    return true;
  }

  const pendingPromises = getUnresolvedRecordsForDevice(device).map(
    r => r.neutralizedPromise
  );
  if (pendingPromises.length > 0) {
    await withBoundedTimeout(
      Promise.allSettled(pendingPromises).then(() => undefined),
      timeoutMs,
      undefined
    );
  }

  return trySweep();
}
