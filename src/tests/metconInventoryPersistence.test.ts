// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../context/ThemeContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import {
  createMetconInventoryFromPreset,
  createUnspecifiedMetconInventory,
  customizeMetconInventory,
} from '../utils/metconInventory';
import {
  readPersistedMetconInventory,
  writePersistedMetconInventory,
} from '../utils/metconInventoryStorage';
import { STORAGE_KEYS, StorageLike } from '../utils/storagePersistence';
import type { MetconUserInventory } from '../types/workout';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike & {
  dump: () => Record<string, string>;
} {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem: key => (store.has(key) ? store.get(key)! : null),
    setItem: (key, value) => {
      store.set(key, String(value));
    },
    removeItem: key => {
      store.delete(key);
    },
    dump: () => Object.fromEntries(store.entries()),
  };
}

function makeNamedError(name: string, message = 'Storage error'): Error {
  const err = new Error(message);
  err.name = name;
  return err;
}

const InventoryProbe: React.FC = () => {
  const workout = useWorkout();
  const [lastWriteOk, setLastWriteOk] = React.useState<string>('idle');

  return React.createElement(
    'div',
    null,
    React.createElement(
      'span',
      { 'data-testid': 'availability' },
      workout.metconInventory.availabilityState
    ),
    React.createElement(
      'span',
      { 'data-testid': 'preset' },
      String(workout.metconInventory.presetId)
    ),
    React.createElement(
      'span',
      { 'data-testid': 'customized' },
      String(workout.metconInventory.isCustomized)
    ),
    React.createElement(
      'span',
      { 'data-testid': 'equipment' },
      workout.metconInventory.availableEquipment === null
        ? 'null'
        : JSON.stringify(workout.metconInventory.availableEquipment)
    ),
    React.createElement(
      'span',
      { 'data-testid': 'environment' },
      workout.metconInventory.availableEnvironment === null
        ? 'null'
        : JSON.stringify(workout.metconInventory.availableEnvironment)
    ),
    React.createElement(
      'span',
      { 'data-testid': 'updated-at' },
      String(workout.metconInventory.updatedAt)
    ),
    React.createElement(
      'span',
      { 'data-testid': 'storage-warning' },
      workout.storageWarning || 'none'
    ),
    React.createElement('span', { 'data-testid': 'last-write-ok' }, lastWriteOk),
    React.createElement(
      'button',
      {
        type: 'button',
        onClick: () => {
          const res = workout.setMetconInventoryPreset('home_gym_essential', 1_700_000_000_000);
          setLastWriteOk(String(res.ok));
        },
      },
      'Set Home Gym'
    ),
    React.createElement(
      'button',
      {
        type: 'button',
        onClick: () => {
          const res = workout.setMetconInventoryPreset('bodyweight_only', 1_700_000_000_100);
          setLastWriteOk(String(res.ok));
        },
      },
      'Set Bodyweight'
    ),
    React.createElement(
      'button',
      {
        type: 'button',
        onClick: () => {
          const res = workout.updateMetconInventoryCustomization(
            {
              availableEquipment: ['manubri', 'kettlebell', 'sbarra'],
              availableEnvironment: ['linear_space'],
            },
            1_700_000_000_200
          );
          setLastWriteOk(String(res.ok));
        },
      },
      'Customize Inventory'
    ),
    React.createElement(
      'button',
      {
        type: 'button',
        onClick: () => {
          const res = workout.resetMetconInventory();
          setLastWriteOk(String(res.ok));
        },
      },
      'Reset Inventory'
    ),
    React.createElement(
      'button',
      {
        type: 'button',
        onClick: () => {
          workout.resetAllPRs();
        },
      },
      'Reset PRs'
    ),
    React.createElement(
      'button',
      {
        type: 'button',
        onClick: () => {
          workout.resetRoutinesToDefault();
        },
      },
      'Reset Routines'
    )
  );
};

function renderWithProviders(child: React.ReactElement) {
  return render(
    React.createElement(
      ThemeProvider,
      null,
      React.createElement(WorkoutProvider, null, child)
    )
  );
}

describe('metconInventoryStorage — persistenza locale e lettura difensiva', () => {
  it('1. chiave assente → restituisce unspecified senza errori e senza scrivere su storage', () => {
    const storage = createMemoryStorage();
    const res = readPersistedMetconInventory(storage);

    expect(res.inventory).toEqual(createUnspecifiedMetconInventory());
    expect(res.isDefaulted).toBe(true);
    expect(res.hadAnomaly).toBe(false);
    expect(storage.dump()).toEqual({});
  });

  it('2. legge correttamente uno stato specified con array vuoti (bodyweight_only o custom vuoto)', () => {
    const customEmpty: MetconUserInventory = {
      availabilityState: 'specified',
      availableEquipment: [],
      availableEnvironment: [],
      presetId: 'custom',
      isCustomized: true,
      updatedAt: 1_700_000_000_000,
    };
    const storage = createMemoryStorage({
      [STORAGE_KEYS.METCON_INVENTORY]: JSON.stringify(customEmpty),
    });

    const res = readPersistedMetconInventory(storage);
    expect(res.hadAnomaly).toBe(false);
    expect(res.isDefaulted).toBe(false);
    expect(res.inventory).toEqual(customEmpty);
  });

  it('3. scrive e rilegge fedelmente tutti e tre i preset ufficiali', () => {
    for (const presetId of ['bodyweight_only', 'home_gym_essential', 'full_gym'] as const) {
      const storage = createMemoryStorage();
      const created = createMetconInventoryFromPreset(presetId, 1_700_000_123_456);
      const writeRes = writePersistedMetconInventory(created, storage);

      expect(writeRes.ok).toBe(true);
      const readRes = readPersistedMetconInventory(storage);
      expect(readRes.hadAnomaly).toBe(false);
      expect(readRes.inventory).toEqual(created);
    }
  });

  it('4 & 5. round-trip scrittura/lettura inventario custom senza perdita di campi', () => {
    const storage = createMemoryStorage();
    const base = createMetconInventoryFromPreset('home_gym_essential', 1_700_000_000_000);
    const customized = customizeMetconInventory(
      base,
      {
        availableEquipment: ['manubri', 'kettlebell', 'vogatore'],
        availableEnvironment: ['wall_target', 'elevated_surface'],
      },
      1_700_000_555_000
    );

    const writeRes = writePersistedMetconInventory(customized, storage);
    expect(writeRes.ok).toBe(true);
    expect(storage.getItem(STORAGE_KEYS.METCON_INVENTORY)).not.toBeNull();

    const readRes = readPersistedMetconInventory(storage);
    expect(readRes.hadAnomaly).toBe(false);
    expect(readRes.inventory).toEqual(customized);
  });

  it('6. reset a unspecified rimuove la chiave da localStorage invece di salvare array vuoti', () => {
    const storage = createMemoryStorage();
    const preset = createMetconInventoryFromPreset('full_gym', 1_700_000_000_000);
    expect(writePersistedMetconInventory(preset, storage).ok).toBe(true);
    expect(storage.getItem(STORAGE_KEYS.METCON_INVENTORY)).not.toBeNull();

    const resetRes = writePersistedMetconInventory(createUnspecifiedMetconInventory(), storage);
    expect(resetRes.ok).toBe(true);
    expect(storage.getItem(STORAGE_KEYS.METCON_INVENTORY)).toBeNull();

    const readAfterReset = readPersistedMetconInventory(storage);
    expect(readAfterReset.hadAnomaly).toBe(false);
    expect(readAfterReset.inventory).toEqual(createUnspecifiedMetconInventory());
  });

  it('7. JSON malformato → fallback sicuro a unspecified con anomalia segnalata e nessuna sovrascrittura automatica', () => {
    const rawCorrupted = '{invalid-json';
    const storage = createMemoryStorage({
      [STORAGE_KEYS.METCON_INVENTORY]: rawCorrupted,
    });

    const res = readPersistedMetconInventory(storage);
    expect(res.inventory).toEqual(createUnspecifiedMetconInventory());
    expect(res.hadAnomaly).toBe(true);
    expect(res.anomalyCode).toBe('INVALID_JSON');
    expect(res.anomalyMessage).toBeTruthy();
    expect(storage.getItem(STORAGE_KEYS.METCON_INVENTORY)).toBe(rawCorrupted);
  });

  it('8. oggetto malformato / non recuperabile → fallback sicuro a unspecified con anomalia segnalata', () => {
    for (const badPayload of [
      JSON.stringify([1, 2, 3]),
      JSON.stringify({ availabilityState: 'legacy' }),
      JSON.stringify({
        availabilityState: 'specified',
        availableEquipment: null,
        availableEnvironment: [],
      }),
    ]) {
      const storage = createMemoryStorage({
        [STORAGE_KEYS.METCON_INVENTORY]: badPayload,
      });
      const res = readPersistedMetconInventory(storage);
      expect(res.inventory).toEqual(createUnspecifiedMetconInventory());
      expect(res.hadAnomaly).toBe(true);
      expect(res.anomalyCode).toBe('INVALID_STRUCTURE');
      expect(storage.getItem(STORAGE_KEYS.METCON_INVENTORY)).toBe(badPayload);
    }
  });

  it('9. token obsoleti/sconosciuti → normalizzazione secondo regole esistenti con anomalia segnalata e nessuna scrittura automatica', () => {
    const rawWithObsoleteToken = JSON.stringify({
      availabilityState: 'specified',
      availableEquipment: ['manubri', 'attrezzo_obsoleto_v0'],
      availableEnvironment: ['linear_space', 'stanza_sconosciuta'],
      presetId: 'custom',
      isCustomized: true,
      updatedAt: 1_700_000_000_000,
    });
    const storage = createMemoryStorage({
      [STORAGE_KEYS.METCON_INVENTORY]: rawWithObsoleteToken,
    });

    const res = readPersistedMetconInventory(storage);
    expect(res.hadAnomaly).toBe(true);
    expect(res.anomalyCode).toBe('INVALID_TOKENS');
    expect(res.invalidEquipmentTokens).toEqual(['attrezzo_obsoleto_v0']);
    expect(res.invalidEnvironmentTokens).toEqual(['stanza_sconosciuta']);
    expect(res.inventory).toEqual({
      availabilityState: 'specified',
      availableEquipment: ['manubri'],
      availableEnvironment: ['linear_space'],
      presetId: 'custom',
      isCustomized: true,
      updatedAt: 1_700_000_000_000,
    });
    expect(storage.getItem(STORAGE_KEYS.METCON_INVENTORY)).toBe(rawWithObsoleteToken);
  });

  it('10. errori di scrittura / rimozione / lettura propagati correttamente senza falsi successi', () => {
    const quotaStorage: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw makeNamedError('QuotaExceededError', 'Disk full');
      },
      removeItem: () => {},
    };
    const writeErr = writePersistedMetconInventory(
      createMetconInventoryFromPreset('home_gym_essential', 1_700_000_000_000),
      quotaStorage
    );
    expect(writeErr.ok).toBe(false);
    if (!writeErr.ok) {
      expect(writeErr.error.code).toBe('QUOTA_EXCEEDED');
    }

    const secReadStorage: StorageLike = {
      getItem: () => {
        throw makeNamedError('SecurityError', 'Blocked');
      },
      setItem: () => {},
      removeItem: () => {},
    };
    const readErr = readPersistedMetconInventory(secReadStorage);
    expect(readErr.hadAnomaly).toBe(true);
    expect(readErr.anomalyCode).toBe('STORAGE_READ_ERROR');
    expect(readErr.storageError?.code).toBe('SECURITY_ERROR');
    expect(readErr.inventory).toEqual(createUnspecifiedMetconInventory());
  });
});

describe('WorkoutContext — persistenza e invarianti MetconUserInventory', () => {
  it('11. primo mount senza chiave → stato unspecified e nessuna scrittura automatica su localStorage', () => {
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');

    renderWithProviders(React.createElement(InventoryProbe));

    expect(screen.getByTestId('availability')).toHaveTextContent(/^unspecified$/);
    expect(screen.getByTestId('preset')).toHaveTextContent(/^null$/);
    expect(screen.getByTestId('equipment')).toHaveTextContent(/^null$/);
    expect(screen.getByTestId('environment')).toHaveTextContent(/^null$/);
    expect(window.localStorage.getItem(STORAGE_KEYS.METCON_INVENTORY)).toBeNull();
    expect(
      setItemSpy.mock.calls.some(([key]) => key === STORAGE_KEYS.METCON_INVENTORY)
    ).toBe(false);
  });

  it('12, 13 & 14. preset, personalizzazione e reset mantengono coerenti React state e localStorage (anche tra reload)', () => {
    const firstRender = renderWithProviders(React.createElement(InventoryProbe));

    fireEvent.click(screen.getByText('Set Home Gym'));
    expect(screen.getByTestId('last-write-ok')).toHaveTextContent('true');
    expect(screen.getByTestId('availability')).toHaveTextContent(/^specified$/);
    expect(screen.getByTestId('preset')).toHaveTextContent('home_gym_essential');
    expect(screen.getByTestId('customized')).toHaveTextContent('false');
    expect(screen.getByTestId('equipment')).toHaveTextContent('["manubri","kettlebell"]');

    const storedAfterPreset = JSON.parse(
      window.localStorage.getItem(STORAGE_KEYS.METCON_INVENTORY)!
    );
    expect(storedAfterPreset.presetId).toBe('home_gym_essential');

    fireEvent.click(screen.getByText('Customize Inventory'));
    expect(screen.getByTestId('last-write-ok')).toHaveTextContent('true');
    expect(screen.getByTestId('preset')).toHaveTextContent('home_gym_essential');
    expect(screen.getByTestId('customized')).toHaveTextContent('true');
    expect(screen.getByTestId('equipment')).toHaveTextContent('["manubri","kettlebell","sbarra"]');
    expect(screen.getByTestId('environment')).toHaveTextContent('["linear_space"]');

    firstRender.unmount();

    renderWithProviders(React.createElement(InventoryProbe));

    expect(screen.getByTestId('availability')).toHaveTextContent(/^specified$/);
    expect(screen.getByTestId('preset')).toHaveTextContent('home_gym_essential');
    expect(screen.getByTestId('customized')).toHaveTextContent('true');
    expect(screen.getByTestId('equipment')).toHaveTextContent('["manubri","kettlebell","sbarra"]');
    expect(screen.getByTestId('environment')).toHaveTextContent('["linear_space"]');

    fireEvent.click(screen.getByText('Reset Inventory'));
    expect(screen.getByTestId('last-write-ok')).toHaveTextContent('true');
    expect(screen.getByTestId('availability')).toHaveTextContent(/^unspecified$/);
    expect(screen.getByTestId('equipment')).toHaveTextContent(/^null$/);
    expect(screen.getByTestId('environment')).toHaveTextContent(/^null$/);
    expect(window.localStorage.getItem(STORAGE_KEYS.METCON_INVENTORY)).toBeNull();
  });

  it('15. errore storage in scrittura → nessuna falsa conferma né aggiornamento dello stato React', () => {
    renderWithProviders(React.createElement(InventoryProbe));

    fireEvent.click(screen.getByText('Set Bodyweight'));
    expect(screen.getByTestId('preset')).toHaveTextContent('bodyweight_only');

    const originalSetItem = Storage.prototype.setItem;
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string
    ) {
      if (key === STORAGE_KEYS.METCON_INVENTORY) {
        throw makeNamedError('QuotaExceededError', 'Storage full');
      }
      return originalSetItem.call(this, key, value);
    });

    try {
      fireEvent.click(screen.getByText('Set Home Gym'));
      expect(screen.getByTestId('last-write-ok')).toHaveTextContent('false');
      expect(screen.getByTestId('storage-warning')).not.toHaveTextContent('none');
      expect(screen.getByTestId('preset')).toHaveTextContent('bodyweight_only');
      expect(
        JSON.parse(window.localStorage.getItem(STORAGE_KEYS.METCON_INVENTORY)!).presetId
      ).toBe('bodyweight_only');
    } finally {
      spy.mockRestore();
    }
  });

  it('16. resetAllPRs e resetRoutinesToDefault non modificano né rimuovono l’inventario METCON', () => {
    renderWithProviders(React.createElement(InventoryProbe));

    fireEvent.click(screen.getByText('Set Home Gym'));
    fireEvent.click(screen.getByText('Customize Inventory'));

    const beforeReset = window.localStorage.getItem(STORAGE_KEYS.METCON_INVENTORY);
    expect(beforeReset).not.toBeNull();

    fireEvent.click(screen.getByText('Reset PRs'));
    fireEvent.click(screen.getByText('Reset Routines'));

    expect(screen.getByTestId('availability')).toHaveTextContent(/^specified$/);
    expect(screen.getByTestId('preset')).toHaveTextContent('home_gym_essential');
    expect(screen.getByTestId('customized')).toHaveTextContent('true');
    expect(window.localStorage.getItem(STORAGE_KEYS.METCON_INVENTORY)).toBe(beforeReset);
  });
});
