// @vitest-environment jsdom
import React from 'react';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MetconWorkspaceModal } from '../components/MetconWorkspaceModal';
import { ToastProvider } from '../context/ToastContext';
import { WorkoutProvider } from '../context/WorkoutContext';
import { createMetconInventoryFromPreset } from '../utils/metconInventory';
import { writePersistedMetconInventory } from '../utils/metconInventoryStorage';
import {
  METCON_INTENSITY_OPTIONS,
  METCON_USER_LEVEL_OPTIONS
} from '../utils/metconUiOptions';
import {
  DEFAULT_METCON_GENERATOR_UI_PREFS,
  loadMetconGeneratorUiPreferences,
  saveMetconGeneratorUiPreferences,
  toPersistedMetconGeneratorUiPreferences
} from '../utils/metconUiPreferences';
import { DEFAULT_WEEKLY_ROUTINES } from '../data/defaultProgram';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { DEFAULT_USER_PROFILE } from '../utils/calorieCalculator';
import {
  BACKUP_SCHEMA_VERSION,
  createBackupExport
} from '../utils/backupService';
import { STORAGE_KEYS, type StorageLike } from '../utils/storagePersistence';

function renderWithProviders(ui: React.ReactElement) {
  return render(
    <ToastProvider>
      <WorkoutProvider>{ui}</WorkoutProvider>
    </ToastProvider>
  );
}

function createSpyStorage(initial?: Record<string, string>) {
  const store = new Map<string, string>(Object.entries(initial ?? {}));
  const setItemSpy = vi.fn((key: string, value: string) => {
    store.set(key, value);
  });
  const removeItemSpy = vi.fn((key: string) => {
    store.delete(key);
  });
  const getItemSpy = vi.fn((key: string) => store.get(key) ?? null);
  const storage: StorageLike = {
    getItem: getItemSpy,
    setItem: setItemSpy,
    removeItem: removeItemSpy
  };
  return { store, storage, getItemSpy, setItemSpy, removeItemSpy };
}

describe('UX-2F — D4 Preferenze UI persistenti & D7 Nomenclatura italiana', () => {
  beforeEach(() => {
    localStorage.clear();
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn()
      }))
    });
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('1. usa la chiave canonica dedicata e mappa correttamente auto -> undefined', () => {
    expect(STORAGE_KEYS.METCON_GENERATOR_PREFS).toBe('irontrack_metcon_generator_prefs_v1');
    expect(DEFAULT_METCON_GENERATOR_UI_PREFS).toEqual({
      schemaVersion: 1,
      conditioningGoal: 'auto',
      effortLevel: undefined,
      experienceLevel: 'intermediate'
    });

    const payload = toPersistedMetconGeneratorUiPreferences({
      profileId: undefined,
      intensity: undefined,
      userLevel: 'advanced'
    });
    expect(payload).toEqual({
      schemaVersion: 1,
      conditioningGoal: 'auto',
      experienceLevel: 'advanced'
    });
    expect('effortLevel' in payload).toBe(false);
  });

  it('2. salva e ricarica le 3 preferenze stabili tramite round-trip esplicito', () => {
    const { storage, store } = createSpyStorage();

    const saveRes = saveMetconGeneratorUiPreferences(
      {
        profileId: 'metabolic_threshold',
        intensity: 'challenging',
        userLevel: 'beginner'
      },
      storage
    );
    expect(saveRes.ok).toBe(true);

    const raw = store.get(STORAGE_KEYS.METCON_GENERATOR_PREFS);
    expect(raw).toBeTruthy();
    expect(JSON.parse(raw!)).toEqual({
      schemaVersion: 1,
      conditioningGoal: 'metabolic_threshold',
      effortLevel: 'challenging',
      experienceLevel: 'beginner'
    });

    const loaded = loadMetconGeneratorUiPreferences(storage);
    expect(loaded).toEqual({
      profileId: 'metabolic_threshold',
      intensity: 'challenging',
      userLevel: 'beginner'
    });
  });

  it('3. lettura strettamente non distruttiva su JSON corrotto, schema diverso o enum invalidi', () => {
    const corruptedCases: string[] = [
      '{not valid json',
      '[]',
      '"string"',
      JSON.stringify({ schemaVersion: 99, conditioningGoal: 'aerobic_endurance' }),
      JSON.stringify({
        schemaVersion: 1,
        conditioningGoal: 'unknown_profile',
        effortLevel: 'beast_legacy',
        experienceLevel: 'pro_elite'
      })
    ];

    for (const rawCase of corruptedCases) {
      const { storage, store, setItemSpy, removeItemSpy } = createSpyStorage({
        [STORAGE_KEYS.METCON_GENERATOR_PREFS]: rawCase
      });

      const loaded = loadMetconGeneratorUiPreferences(storage);
      expect(loaded).toEqual({
        profileId: undefined,
        intensity: undefined,
        userLevel: 'intermediate'
      });
      // Non deve MAI sovrascrivere o cancellare dati corrotti in lettura
      expect(setItemSpy).not.toHaveBeenCalled();
      expect(removeItemSpy).not.toHaveBeenCalled();
      expect(store.get(STORAGE_KEYS.METCON_GENERATOR_PREFS)).toBe(rawCase);
    }
  });

  it('4. gestisce storage assente (null) senza errori', () => {
    expect(loadMetconGeneratorUiPreferences(null)).toEqual({
      profileId: undefined,
      intensity: undefined,
      userLevel: 'intermediate'
    });
    const saveRes = saveMetconGeneratorUiPreferences(
      { profileId: undefined, intensity: undefined, userLevel: 'intermediate' },
      null
    );
    expect(saveRes.ok).toBe(false);
  });

  it('5. resta esclusa da Backup V2 e non altera Backup V2', () => {
    localStorage.setItem(
      STORAGE_KEYS.METCON_GENERATOR_PREFS,
      JSON.stringify({
        schemaVersion: 1,
        conditioningGoal: 'power_sprint',
        effortLevel: 'peak',
        experienceLevel: 'advanced'
      })
    );

    const exportRes = createBackupExport({
      routines: DEFAULT_WEEKLY_ROUTINES,
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      sessionLogs: [],
      activeSession: null,
      userProfile: DEFAULT_USER_PROFILE,
      preferences: {
        playedVolleyballFriday: false,
        prsResetAt: null,
        uiTheme: 'dark',
        metconInventory: undefined
      },
      progressions: {
        activeProgression: null
      }
    });

    expect(exportRes.ok).toBe(true);
    if (!exportRes.ok) return;
    expect(exportRes.backup.schemaVersion).toBe(BACKUP_SCHEMA_VERSION);
    expect(JSON.stringify(exportRes.backup)).not.toContain('power_sprint');
    expect(JSON.stringify(exportRes.backup)).not.toContain(STORAGE_KEYS.METCON_GENERATOR_PREFS);
  });

  it('6. espone le etichette italiane D7 mantenendo intatti i value interni degli enum', () => {
    expect(METCON_INTENSITY_OPTIONS).toEqual([
      { value: '', label: 'Non specificato' },
      { value: 'controlled', label: 'Moderata (controllata)' },
      { value: 'challenging', label: 'Impegnativa' },
      { value: 'peak', label: 'Massima (picco)' }
    ]);
    expect(METCON_USER_LEVEL_OPTIONS).toEqual([
      { value: 'beginner', label: 'Principiante' },
      { value: 'intermediate', label: 'Intermedio' },
      { value: 'advanced', label: 'Avanzato' }
    ]);
  });

  it('7. nel Workspace persiste SOLO le 3 preferenze su modifica esplicita e NON filtri temporanei o aperture', () => {
    writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));

    const { unmount } = renderWithProviders(
      <MetconWorkspaceModal isOpen={true} onClose={() => undefined} contextMode="standalone" />
    );

    // L'apertura senza modifiche non scrive la chiave preferenze
    expect(localStorage.getItem(STORAGE_KEYS.METCON_GENERATOR_PREFS)).toBeNull();

    // Cambio filtri temporanei -> NON persiste la chiave
    fireEvent.click(screen.getByRole('button', { name: 'AMRAP' }));
    fireEvent.click(screen.getByRole('button', { name: '12 min' }));
    fireEvent.click(screen.getByRole('switch', { name: /Solo corpo libero/i }));
    expect(localStorage.getItem(STORAGE_KEYS.METCON_GENERATOR_PREFS)).toBeNull();

    // Apertura opzioni avanzate con etichette D7 e modifica esplicita
    fireEvent.click(screen.getByRole('button', { name: /Opzioni avanzate/i }));
    const goalSelect = screen.getByLabelText('Obiettivo di condizionamento');
    const effortSelect = screen.getByLabelText('Livello di sforzo');
    const experienceSelect = screen.getByLabelText('Esperienza');

    fireEvent.change(goalSelect, { target: { value: 'strength_endurance' } });
    fireEvent.change(effortSelect, { target: { value: 'challenging' } });
    fireEvent.change(experienceSelect, { target: { value: 'advanced' } });

    const persisted = JSON.parse(
      localStorage.getItem(STORAGE_KEYS.METCON_GENERATOR_PREFS)!
    );
    expect(persisted).toEqual({
      schemaVersion: 1,
      conditioningGoal: 'strength_endurance',
      effortLevel: 'challenging',
      experienceLevel: 'advanced'
    });
    expect(persisted.durationFilter).toBeUndefined();
    expect(persisted.typeFilter).toBeUndefined();
    expect(persisted.bodyweightOnlyFilter).toBeUndefined();

    unmount();

    // Riapertura workspace: ricarica le 3 preferenze ma i filtri temporanei tornano ai default
    renderWithProviders(
      <MetconWorkspaceModal isOpen={true} onClose={() => undefined} contextMode="standalone" />
    );

    expect(screen.getByRole('button', { name: 'AMRAP' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: 'Casuale' }).getAttribute('aria-pressed')).toBe('true');
    expect(
      screen.getByRole('switch', { name: /Solo corpo libero/i }).getAttribute('aria-checked')
    ).toBe('false');

    fireEvent.click(screen.getByRole('button', { name: /Opzioni avanzate/i }));
    expect((screen.getByLabelText('Obiettivo di condizionamento') as HTMLSelectElement).value).toBe(
      'strength_endurance'
    );
    expect((screen.getByLabelText('Livello di sforzo') as HTMLSelectElement).value).toBe(
      'challenging'
    );
    expect((screen.getByLabelText('Esperienza') as HTMLSelectElement).value).toBe(
      'advanced'
    );

    // Verifica etichette opzioni renderizzate
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('option', { name: 'Moderata (controllata)' })).toBeTruthy();
    expect(within(dialog).getByRole('option', { name: 'Impegnativa' })).toBeTruthy();
    expect(within(dialog).getByRole('option', { name: 'Massima (picco)' })).toBeTruthy();
    expect(within(dialog).getByRole('option', { name: 'Principiante' })).toBeTruthy();
    expect(within(dialog).getByRole('option', { name: 'Intermedio' })).toBeTruthy();
    expect(within(dialog).getByRole('option', { name: 'Avanzato' })).toBeTruthy();
  });
});
