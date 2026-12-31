// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MetconInventoryModal } from '../components/MetconInventoryModal';
import { MetconWorkspaceModal } from '../components/MetconWorkspaceModal';
import { RoutineEditorModal } from '../components/RoutineEditorModal';
import { SettingsModal } from '../components/SettingsModal';
import {
  getActiveModalStack,
  getBodyScrollLockCount,
} from '../components/ui/modalStack';
import { HeartRateProvider } from '../context/HeartRateContext';
import { TabUiStateProvider } from '../context/TabUiStateContext';
import { ThemeProvider } from '../context/ThemeContext';
import { ToastProvider } from '../context/ToastContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { DEFAULT_WEEKLY_ROUTINES } from '../data/defaultProgram';
import type { WorkoutRoutine } from '../types/workout';
import * as metconGeneratorModule from '../utils/metconGenerator';
import {
  METCON_ENVIRONMENT_REQUIREMENTS,
  METCON_EQUIPMENT_TOKENS,
} from '../utils/metconCatalog';
import {
  METCON_INVENTORY_PRESETS,
  createMetconInventoryFromPreset,
  customizeMetconInventory,
} from '../utils/metconInventory';
import {
  METCON_ENVIRONMENT_LABELS,
  METCON_EQUIPMENT_GROUPS,
  METCON_EQUIPMENT_LABELS,
  formatMetconInventorySummary,
  getMetconEnvironmentLabel,
  getMetconEquipmentLabel,
  getMetconInventoryBlockMessage,
} from '../utils/metconInventoryLabels';
import { writePersistedMetconInventory } from '../utils/metconInventoryStorage';
import { STORAGE_KEYS } from '../utils/storagePersistence';

function renderWithProviders(ui: React.ReactElement) {
  return render(
    <ThemeProvider>
      <ToastProvider>
        <TabUiStateProvider>
          <WorkoutProvider>
            <HeartRateProvider>{ui}</HeartRateProvider>
          </WorkoutProvider>
        </TabUiStateProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}

function getAllBackdrops(): HTMLElement[] {
  return Array.from(
    document.body.querySelectorAll<HTMLElement>('[data-modal-shell-backdrop="true"]')
  );
}

function makeTestRoutine(overrides?: Partial<WorkoutRoutine>): WorkoutRoutine {
  const base = DEFAULT_WEEKLY_ROUTINES[0];
  return {
    ...base,
    id: 'routine_m3271_test',
    title: 'Scheda Test M.3.2.7.1',
    superSets: base.superSets.map(s => ({
      ...s,
      primary: { ...s.primary },
      secondary: { ...s.secondary },
    })),
    standaloneExercises: base.standaloneExercises ? [...base.standaloneExercises] : [],
    ...overrides,
  };
}

describe('M.3.2.7.1 — UI Inventario METCON, Dizionario, Modale e Integrazioni', () => {
  beforeEach(() => {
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
        dispatchEvent: vi.fn(),
      })),
    });
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    localStorage.clear();
    document.body.style.overflow = '';
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  describe('T1 — Dizionario UI canonico', () => {
    it('copre tutti i 15 token attrezzatura e i 4 requisiti ambientali derivati da metconCatalog.ts senza duplicati o snake_case', () => {
      expect(METCON_EQUIPMENT_LABELS).toHaveLength(15);
      expect(METCON_EQUIPMENT_LABELS.map(item => item.token)).toEqual([
        ...METCON_EQUIPMENT_TOKENS,
      ]);
      expect(new Set(METCON_EQUIPMENT_LABELS.map(i => i.labelIt)).size).toBe(15);
      for (const item of METCON_EQUIPMENT_LABELS) {
        expect(item.labelIt.trim().length).toBeGreaterThan(0);
        expect(item.labelIt).not.toContain('_');
      }

      const groupedTokens = METCON_EQUIPMENT_GROUPS.flatMap(g =>
        g.items.map(item => item.token)
      );
      expect(groupedTokens).toHaveLength(15);
      expect(new Set(groupedTokens)).toEqual(new Set(METCON_EQUIPMENT_TOKENS));
      expect(METCON_EQUIPMENT_GROUPS.map(g => g.labelIt)).toEqual([
        'Pesi liberi',
        'Corpo libero e strutture',
        'Cardio ed ergometri',
      ]);

      expect(METCON_ENVIRONMENT_LABELS).toHaveLength(4);
      expect(METCON_ENVIRONMENT_LABELS.map(item => item.token)).toEqual([
        ...METCON_ENVIRONMENT_REQUIREMENTS,
      ]);
      expect(new Set(METCON_ENVIRONMENT_LABELS.map(i => i.labelIt)).size).toBe(4);
      for (const item of METCON_ENVIRONMENT_LABELS) {
        expect(item.labelIt.trim().length).toBeGreaterThan(0);
        expect(item.descriptionIt.trim().length).toBeGreaterThan(10);
        expect(item.labelIt).not.toContain('_');
      }

      expect(getMetconInventoryBlockMessage('inventory_unspecified')).not.toMatch(
        /\(unspecified\)|options\.inventory|availableEquipment/i
      );
      expect(getMetconInventoryBlockMessage('inventory_invalid')).not.toMatch(
        /options\.inventory|availableEquipment/i
      );
      expect(getMetconInventoryBlockMessage('inventory_conflicting')).not.toMatch(
        /options\.inventory|availableEquipment/i
      );

      expect(formatMetconInventorySummary(null).badgeLabel).toBe('Non valido');
    });
  });

  describe('T2–T8 — MetconInventoryModal: bozza, preset, personalizzazione, annullamento, reset ed errori', () => {
    it('T2 — apertura iniziale con inventario unspecified: bozza vuota, nessuna voce selezionata e nessuna scrittura automatica', () => {
      const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
      let ctxApi!: ReturnType<typeof useWorkout>;
      const Harness = () => {
        ctxApi = useWorkout();
        return <MetconInventoryModal isOpen={true} onClose={vi.fn()} />;
      };

      renderWithProviders(<Harness />);

      const dialog = screen.getByRole('dialog', { name: 'Inventario METCON' });
      const checkboxes = within(dialog).getAllByRole('checkbox');
      expect(checkboxes).toHaveLength(19);
      expect(checkboxes.every(cb => cb.getAttribute('aria-checked') === 'false')).toBe(true);

      const presetButtons = within(dialog).queryAllByRole('button', { pressed: true });
      expect(presetButtons).toHaveLength(0);

      expect(ctxApi.metconInventory.availabilityState).toBe('unspecified');
      expect(localStorage.getItem(STORAGE_KEYS.METCON_INVENTORY)).toBeNull();
      expect(
        setItemSpy.mock.calls.some(([key]) => key === STORAGE_KEYS.METCON_INVENTORY)
      ).toBe(false);
    });

    it('T3 — selezione di tutti e tre i preset ufficiali aggiorna la bozza senza persistere fino al salvataggio', () => {
      let ctxApi!: ReturnType<typeof useWorkout>;
      const onClose = vi.fn();
      const Harness = () => {
        ctxApi = useWorkout();
        return <MetconInventoryModal isOpen={true} onClose={onClose} />;
      };

      renderWithProviders(<Harness />);
      const dialog = screen.getByRole('dialog', { name: 'Inventario METCON' });

      for (const preset of METCON_INVENTORY_PRESETS) {
        const presetBtn = within(dialog).getByRole('button', {
          name: new RegExp(preset.labelIt, 'i'),
        });
        fireEvent.click(presetBtn);
        expect(presetBtn).toHaveAttribute('aria-pressed', 'true');

        for (const token of METCON_EQUIPMENT_TOKENS) {
          const cb = within(dialog).getByRole('checkbox', {
            name: getMetconEquipmentLabel(token),
          });
          expect(cb).toHaveAttribute(
            'aria-checked',
            preset.equipment.includes(token) ? 'true' : 'false'
          );
        }
        for (const token of METCON_ENVIRONMENT_REQUIREMENTS) {
          const cb = within(dialog).getByRole('checkbox', {
            name: new RegExp(getMetconEnvironmentLabel(token), 'i'),
          });
          expect(cb).toHaveAttribute(
            'aria-checked',
            preset.environment.includes(token) ? 'true' : 'false'
          );
        }

        // Nessuna persistenza prima del salvataggio
        expect(ctxApi.metconInventory.availabilityState).toBe('unspecified');
        expect(localStorage.getItem(STORAGE_KEYS.METCON_INVENTORY)).toBeNull();
      }

      // Salva l'ultimo preset selezionato (Palestra completa)
      fireEvent.click(within(dialog).getByRole('button', { name: 'Salva inventario' }));
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(ctxApi.metconInventory.availabilityState).toBe('specified');
      expect(ctxApi.metconInventory.presetId).toBe('full_gym');
      expect(ctxApi.metconInventory.isCustomized).toBe(false);
    });

    it('T4 — personalizzazione attrezzatura/ambiente: passaggio da preset a custom, conteggi e salvataggio di entrambi gli array', () => {
      let ctxApi!: ReturnType<typeof useWorkout>;
      const onClose = vi.fn();
      const Harness = () => {
        ctxApi = useWorkout();
        return <MetconInventoryModal isOpen={true} onClose={onClose} />;
      };

      renderWithProviders(<Harness />);
      const dialog = screen.getByRole('dialog', { name: 'Inventario METCON' });

      // Parte dal preset Home gym essenziale (2 attrezzi, 0 ambienti)
      fireEvent.click(within(dialog).getByRole('button', { name: /Home gym essenziale/i }));
      expect(within(dialog).getByText('2/15 attrezzi')).toBeInTheDocument();
      expect(within(dialog).getByText('0/4 ambienti')).toBeInTheDocument();

      // Aggiunge Sbarra e Spazio lineare -> diventa Personalizzato
      fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Sbarra per trazioni' }));
      fireEvent.click(within(dialog).getByRole('checkbox', { name: /Spazio lineare/i }));

      expect(within(dialog).getByTestId('inventory-draft-status')).toHaveTextContent(
        'Personalizzato'
      );
      expect(within(dialog).getByText('3/15 attrezzi')).toBeInTheDocument();
      expect(within(dialog).getByText('1/4 ambienti')).toBeInTheDocument();

      // Togliendo le due aggiunte torna esattamente al preset Home gym essenziale
      fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Sbarra per trazioni' }));
      fireEvent.click(within(dialog).getByRole('checkbox', { name: /Spazio lineare/i }));
      expect(within(dialog).getByTestId('inventory-draft-status')).toHaveTextContent(
        'Home gym essenziale'
      );

      // Ri-personalizza e salva
      fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Sbarra per trazioni' }));
      fireEvent.click(within(dialog).getByRole('checkbox', { name: /Spazio lineare/i }));
      expect(within(dialog).getByTestId('inventory-draft-status')).toHaveTextContent(
        'Personalizzato'
      );

      fireEvent.click(within(dialog).getByRole('button', { name: 'Salva inventario' }));
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(ctxApi.metconInventory.availabilityState).toBe('specified');
      expect(ctxApi.metconInventory.isCustomized).toBe(true);
      expect(ctxApi.metconInventory.availableEquipment).toEqual([
        'manubri',
        'kettlebell',
        'sbarra',
      ]);
      expect(ctxApi.metconInventory.availableEnvironment).toEqual(['linear_space']);
    });

    it('T5 — salvataggio esplicito con entrambi gli array vuoti da unspecified diventa specified custom (non unspecified e non bodyweight_only)', () => {
      let ctxApi!: ReturnType<typeof useWorkout>;
      const onClose = vi.fn();
      const Harness = () => {
        ctxApi = useWorkout();
        return <MetconInventoryModal isOpen={true} onClose={onClose} />;
      };

      renderWithProviders(<Harness />);
      const dialog = screen.getByRole('dialog', { name: 'Inventario METCON' });

      fireEvent.click(within(dialog).getByRole('button', { name: 'Salva inventario' }));
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(ctxApi.metconInventory.availabilityState).toBe('specified');
      expect(ctxApi.metconInventory.availableEquipment).toEqual([]);
      expect(ctxApi.metconInventory.availableEnvironment).toEqual([]);
      expect(ctxApi.metconInventory.presetId).toBe('custom');
      expect(ctxApi.metconInventory.isCustomized).toBe(true);
    });

    it('T6 — annullamento tramite Annulla, Escape e backdrop lascia invariati Context e localStorage', () => {
      let ctxApi!: ReturnType<typeof useWorkout>;
      const ModalHost = () => {
        ctxApi = useWorkout();
        const [open, setOpen] = React.useState(true);
        return (
          <>
            <button type="button" onClick={() => setOpen(true)}>
              Riapri
            </button>
            <MetconInventoryModal isOpen={open} onClose={() => setOpen(false)} />
          </>
        );
      };

      renderWithProviders(<ModalHost />);
      const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');

      // 1. Annulla
      let dialog = screen.getByRole('dialog', { name: 'Inventario METCON' });
      fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Bilanciere' }));
      fireEvent.click(within(dialog).getByRole('button', { name: 'Annulla' }));
      expect(ctxApi.metconInventory.availabilityState).toBe('unspecified');

      // 2. Escape
      fireEvent.click(screen.getByRole('button', { name: 'Riapri' }));
      dialog = screen.getByRole('dialog', { name: 'Inventario METCON' });
      fireEvent.click(within(dialog).getByRole('button', { name: /Palestra completa/i }));
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(ctxApi.metconInventory.availabilityState).toBe('unspecified');

      // 3. Backdrop click
      fireEvent.click(screen.getByRole('button', { name: 'Riapri' }));
      const backdrop = getAllBackdrops()[0];
      fireEvent.click(within(backdrop).getByRole('checkbox', { name: 'Manubri' }));
      fireEvent.mouseDown(backdrop);
      fireEvent.click(backdrop);

      expect(ctxApi.metconInventory.availabilityState).toBe('unspecified');
      expect(localStorage.getItem(STORAGE_KEYS.METCON_INVENTORY)).toBeNull();
      expect(
        setItemSpy.mock.calls.some(([key]) => key === STORAGE_KEYS.METCON_INVENTORY)
      ).toBe(false);
    });

    it('T7 — reset esplicito: richiede conferma, gestisce annullamento della conferma e poi ripristina unspecified rimuovendo la chiave senza toccare altri dati', () => {
      writePersistedMetconInventory(
        createMetconInventoryFromPreset('home_gym_essential', 1_700_000_000_000)
      );
      localStorage.setItem(
        STORAGE_KEYS.USER_BIOMETRICS,
        JSON.stringify({ gender: 'uomo', weightKg: 82, heightCm: 180, age: 31 })
      );

      let ctxApi!: ReturnType<typeof useWorkout>;
      const onClose = vi.fn();
      const Harness = () => {
        ctxApi = useWorkout();
        return <MetconInventoryModal isOpen={true} onClose={onClose} />;
      };

      renderWithProviders(<Harness />);

      // Richiesta di conferma
      fireEvent.click(
        screen.getByRole('button', { name: 'Ripristina inventario non configurato' })
      );
      const confirmDialog = screen.getByRole('alertdialog', {
        name: 'Ripristinare inventario non configurato?',
      });
      expect(getActiveModalStack()).toHaveLength(2);

      // Annullamento della conferma -> nessuna modifica
      fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Annulla' }));
      expect(getActiveModalStack()).toHaveLength(1);
      expect(ctxApi.metconInventory.availabilityState).toBe('specified');
      expect(localStorage.getItem(STORAGE_KEYS.METCON_INVENTORY)).not.toBeNull();

      // Conferma effettiva -> ritorno a unspecified e rimozione chiave
      fireEvent.click(
        screen.getByRole('button', { name: 'Ripristina inventario non configurato' })
      );
      const secondConfirm = screen.getByRole('alertdialog', {
        name: 'Ripristinare inventario non configurato?',
      });
      fireEvent.click(within(secondConfirm).getByRole('button', { name: 'Ripristina' }));

      expect(onClose).toHaveBeenCalledTimes(1);
      expect(ctxApi.metconInventory.availabilityState).toBe('unspecified');
      expect(localStorage.getItem(STORAGE_KEYS.METCON_INVENTORY)).toBeNull();
      expect(ctxApi.userProfile.weightKg).toBe(82);
    });

    it('T8 — errori di persistenza mantengono la modale aperta, preservano la bozza e mostrano un alert senza false conferme', () => {
      writePersistedMetconInventory(
        createMetconInventoryFromPreset('bodyweight_only', 1_700_000_000_000)
      );
      let ctxApi!: ReturnType<typeof useWorkout>;
      const onClose = vi.fn();
      const Harness = () => {
        ctxApi = useWorkout();
        return <MetconInventoryModal isOpen={true} onClose={onClose} />;
      };

      renderWithProviders(<Harness />);
      const dialog = screen.getByRole('dialog', { name: 'Inventario METCON' });
      fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Kettlebell' }));

      const originalSetItem = Storage.prototype.setItem;
      const setItemSpy = vi
        .spyOn(Storage.prototype, 'setItem')
        .mockImplementation(function (this: Storage, key: string, value: string) {
          if (key === STORAGE_KEYS.METCON_INVENTORY) {
            const err = new Error('Disk full');
            err.name = 'QuotaExceededError';
            throw err;
          }
          return originalSetItem.call(this, key, value);
        });

      fireEvent.click(within(dialog).getByRole('button', { name: 'Salva inventario' }));
      setItemSpy.mockRestore();

      expect(onClose).not.toHaveBeenCalled();
      expect(screen.getByRole('dialog', { name: 'Inventario METCON' })).toBeInTheDocument();
      expect(within(dialog).getByRole('alert')).toHaveTextContent(/Salvataggio non riuscito/i);
      // Bozza preservata
      expect(within(dialog).getByRole('checkbox', { name: 'Kettlebell' })).toHaveAttribute(
        'aria-checked',
        'true'
      );
      // Stato globale invariato
      expect(ctxApi.metconInventory.presetId).toBe('bodyweight_only');
      expect(ctxApi.metconInventory.isCustomized).toBe(false);

      // Errore anche durante il reset esplicito
      const originalRemoveItem = Storage.prototype.removeItem;
      const removeItemSpy = vi
        .spyOn(Storage.prototype, 'removeItem')
        .mockImplementation(function (this: Storage, key: string) {
          if (key === STORAGE_KEYS.METCON_INVENTORY) {
            throw new Error('Remove blocked');
          }
          return originalRemoveItem.call(this, key);
        });

      fireEvent.click(
        within(dialog).getByRole('button', { name: 'Ripristina inventario non configurato' })
      );
      const confirmReset = screen.getByRole('alertdialog', {
        name: 'Ripristinare inventario non configurato?',
      });
      fireEvent.click(within(confirmReset).getByRole('button', { name: 'Ripristina' }));
      removeItemSpy.mockRestore();

      expect(onClose).not.toHaveBeenCalled();
      expect(screen.getByRole('dialog', { name: 'Inventario METCON' })).toBeInTheDocument();
      expect(within(dialog).getByRole('alert')).toHaveTextContent(/Remove blocked/i);
      expect(ctxApi.metconInventory.availabilityState).toBe('specified');
    });
  });

  describe('T9–T10 — Integrazione SettingsModal e MetconWorkspaceModal', () => {
    it('T9 — SettingsModal mostra sezione dedicata, apre MetconInventoryModal in stack LIFO, ripristina focus e aggiorna il riepilogo', () => {
      renderWithProviders(
        <SettingsModal
          isOpen={true}
          onClose={vi.fn()}
          onOpenBiometrics={vi.fn()}
        />
      );

      const settingsDialog = screen.getByRole('dialog', { name: 'Impostazioni' });
      expect(
        within(settingsDialog).getByRole('heading', {
          name: /Attrezzatura & Ambiente METCON/i,
        })
      ).toBeInTheDocument();
      expect(within(settingsDialog).getAllByText('Non configurato').length).toBeGreaterThanOrEqual(
        1
      );

      const trigger = within(settingsDialog).getByRole('button', {
        name: 'Configura inventario',
      });
      trigger.focus();
      fireEvent.click(trigger);

      expect(getActiveModalStack()).toHaveLength(2);
      const invDialog = screen.getByRole('dialog', { name: 'Inventario METCON' });
      fireEvent.click(within(invDialog).getByRole('button', { name: /Home gym essenziale/i }));
      fireEvent.click(within(invDialog).getByRole('button', { name: 'Salva inventario' }));

      // Madre ancora aperta, focus tornato al trigger, riepilogo aggiornato
      expect(getActiveModalStack()).toHaveLength(1);
      expect(screen.getByRole('dialog', { name: 'Impostazioni' })).toBeInTheDocument();
      expect(document.activeElement).toBe(trigger);
      expect(
        within(screen.getByRole('dialog', { name: 'Impostazioni' })).getAllByText(
          'Home gym essenziale'
        ).length
      ).toBeGreaterThanOrEqual(1);
    });

    it('T10 — MetconWorkspaceModal visualizza tutti gli stati inventario e si aggiorna dopo configurazione', () => {
      const { unmount } = renderWithProviders(
        <MetconWorkspaceModal isOpen={true} onClose={vi.fn()} contextMode="standalone" />
      );
      let wsDialog = screen.getByRole('dialog', { name: 'Metcon & WOD' });
      expect(within(wsDialog).getByText('Non configurato')).toBeInTheDocument();

      // Configura direttamente dal workspace -> Solo corpo libero
      fireEvent.click(within(wsDialog).getByRole('button', { name: 'Configura' }));
      const invDialog = screen.getByRole('dialog', { name: 'Inventario METCON' });
      fireEvent.click(within(invDialog).getByRole('button', { name: /Solo corpo libero/i }));
      fireEvent.click(within(invDialog).getByRole('button', { name: 'Salva inventario' }));

      wsDialog = screen.getByRole('dialog', { name: 'Metcon & WOD' });
      const invSection = within(wsDialog).getByRole('region', {
        name: 'Attrezzatura disponibile',
      });
      expect(within(invSection).getByText('Solo corpo libero')).toBeInTheDocument();
      unmount();

      for (const [label, inv] of [
        ['Home gym essenziale', createMetconInventoryFromPreset('home_gym_essential')],
        ['Palestra completa', createMetconInventoryFromPreset('full_gym')],
        [
          'Personalizzato',
          customizeMetconInventory(createMetconInventoryFromPreset('home_gym_essential'), {
            availableEquipment: ['manubri', 'sbarra'],
            availableEnvironment: ['linear_space'],
          }),
        ],
      ] as const) {
        writePersistedMetconInventory(inv);
        const view = renderWithProviders(
          <MetconWorkspaceModal isOpen={true} onClose={vi.fn()} contextMode="standalone" />
        );
        expect(
          within(screen.getByRole('dialog', { name: 'Metcon & WOD' })).getByText(label)
        ).toBeInTheDocument();
        view.unmount();
      }
    });
  });

  describe('T11 — CTA nei tre contesti (standalone, RoutineEditorModal planned, executed)', () => {
    it('MetconWorkspaceModal (standalone) mostra CTA quando bloccato da inventario, apre MetconInventoryModal e sblocca al salvataggio; nasconde CTA su missing_cardio', () => {
      renderWithProviders(
        <MetconWorkspaceModal isOpen={true} onClose={vi.fn()} contextMode="standalone" />
      );

      const wsDialog = screen.getByRole('dialog', { name: 'Metcon & WOD' });
      expect(within(wsDialog).queryByText(/\(unspecified\)/i)).not.toBeInTheDocument();

      const cta = within(wsDialog).getByRole('button', { name: 'Configura inventario' });
      fireEvent.click(cta);

      expect(getActiveModalStack()).toHaveLength(2);
      const invDialog = screen.getByRole('dialog', { name: 'Inventario METCON' });
      fireEvent.click(within(invDialog).getByRole('button', { name: /Palestra completa/i }));
      fireEvent.click(within(invDialog).getByRole('button', { name: 'Salva inventario' }));

      expect(getActiveModalStack()).toHaveLength(1);
      expect(within(wsDialog).queryByTestId('workspace-inventory-block')).not.toBeInTheDocument();
      expect(
        within(wsDialog).queryByRole('button', { name: 'Configura inventario' })
      ).not.toBeInTheDocument();

      // Caso non-inventario (missing_cardio) -> nessuna CTA inventario
      cleanup();
      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
      const missingCardioResult: metconGeneratorModule.GeneratedMetcon = {
        id: 'test_missing_cardio',
        title: 'Metcon incompleto',
        type: 'amrap',
        durationMin: 10,
        timeCapSec: 600,
        functionalMovements: [],
        allMovements: [],
        instructions: '',
        status: 'missing_cardio',
        error: 'Nessun esercizio cardio compatibile disponibile.',
      };
      const genSpy = vi
        .spyOn(metconGeneratorModule, 'generateRandomMetcon')
        .mockReturnValue(missingCardioResult);

      renderWithProviders(
        <MetconWorkspaceModal isOpen={true} onClose={vi.fn()} contextMode="standalone" />
      );
      const noCardioDialog = screen.getByRole('dialog', { name: 'Metcon & WOD' });
      fireEvent.click(within(noCardioDialog).getByRole('button', { name: /Genera proposta/i }));
      expect(within(noCardioDialog).getByText('Cardio non disponibile')).toBeInTheDocument();
      expect(
        within(noCardioDialog).queryByRole('button', { name: 'Configura inventario' })
      ).not.toBeInTheDocument();
      genSpy.mockRestore();
    });

    it('RoutineEditorModal mostra CTA su blocco inventario, preserva routine e Metcon esistente, e nasconde CTA su errore non-inventario', () => {
      const existingMetcon = {
        id: 'existing_mc_m3271',
        title: 'AMRAP Protetto Test',
        type: 'amrap' as const,
        durationSec: 600,
        timeCapSec: 600,
        movements: [{ name: 'Air squat', repsOrDist: '15 ripetizioni', repsNum: 15 }],
        instructions: 'Original instructions',
      };
      const routine = makeTestRoutine({ metcon: existingMetcon });

      renderWithProviders(
        <RoutineEditorModal routine={routine} isOpen={true} onClose={vi.fn()} />
      );

      // Modifica il titolo della scheda per verificare che non venga perso
      const titleInput = screen.getByDisplayValue('Scheda Test M.3.2.7.1');
      fireEvent.change(titleInput, { target: { value: 'Scheda Modificata Non Salvata' } });

      fireEvent.click(screen.getByRole('button', { name: /Metcon \/ WOD/i }));
      expect(screen.getByTestId('routine-metcon-summary')).toHaveTextContent('AMRAP Protetto Test');

      fireEvent.click(screen.getByTestId('routine-edit-metcon-workspace'));
      const workspace = screen.getByRole('dialog', { name: /Metcon della Scheda/i });
      fireEvent.click(within(workspace).getByRole('tab', { name: /Genera/i }));

      expect(within(workspace).getByText('AMRAP Protetto Test')).toBeInTheDocument();
      expect(within(workspace).queryByText(/\(unspecified\)/i)).not.toBeInTheDocument();

      const invBlock = within(workspace).getByTestId('workspace-inventory-block');
      const cta = within(invBlock).getByRole('button', { name: 'Configura inventario' });
      fireEvent.click(cta);

      const invDialog = screen.getByRole('dialog', { name: 'Inventario METCON' });
      fireEvent.click(within(invDialog).getByRole('button', { name: /Home gym essenziale/i }));
      fireEvent.click(within(invDialog).getByRole('button', { name: 'Salva inventario' }));

      // Workspace e RoutineEditor ancora aperti con modifiche titolo, Metcon preservati e blocco rimosso
      expect(within(workspace).queryByTestId('workspace-inventory-block')).not.toBeInTheDocument();
      expect(within(workspace).getByText('AMRAP Protetto Test')).toBeInTheDocument();
      fireEvent.click(within(workspace).getByRole('button', { name: 'Chiudi Metcon' }));
      fireEvent.click(screen.getByRole('button', { name: /Struttura/i }));
      expect(screen.getByDisplayValue('Scheda Modificata Non Salvata')).toBeInTheDocument();

      // Caso non-inventario (missing_cardio) -> nessuna CTA inventario
      cleanup();
      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
      const missingCardioResult: metconGeneratorModule.GeneratedMetcon = {
        id: 'test_missing_cardio',
        title: 'Metcon incompleto',
        type: 'amrap',
        durationMin: 10,
        timeCapSec: 600,
        functionalMovements: [],
        allMovements: [],
        instructions: '',
        status: 'missing_cardio',
        error: 'Nessun esercizio cardio compatibile disponibile.',
      };
      const routineGenSpy = vi
        .spyOn(metconGeneratorModule, 'generateRandomMetcon')
        .mockReturnValue(missingCardioResult);

      renderWithProviders(
        <RoutineEditorModal routine={makeTestRoutine({ metcon: undefined })} isOpen={true} onClose={vi.fn()} />
      );
      const routineDialog = screen.getByRole('dialog', { name: /Scheda Test M\.3\.2\.7\.1/i });
      fireEvent.click(within(routineDialog).getByRole('button', { name: /Metcon \/ WOD/i }));
      fireEvent.click(within(routineDialog).getByTestId('routine-open-metcon-workspace'));
      const workspace2 = screen.getByRole('dialog', { name: /Metcon della Scheda/i });
      fireEvent.click(within(workspace2).getByRole('button', { name: /Genera proposta/i }));
      const errBlock = within(workspace2).getByTestId('workspace-generation-error');
      expect(
        within(errBlock).getByText(/Non è stato trovato un movimento cardio compatibile/i)
      ).toBeInTheDocument();
      expect(within(routineDialog).queryByTestId('routine-editor-banner')).not.toBeInTheDocument();
      expect(
        within(workspace2).getAllByText(/Non è stato trovato un movimento cardio compatibile/i)
      ).toHaveLength(1);
      expect(
        within(errBlock).queryByRole('button', { name: 'Configura inventario' })
      ).not.toBeInTheDocument();
      routineGenSpy.mockRestore();
    });

    it('MetconWorkspaceModal (executed) mostra CTA su blocco inventario, preserva il WOD corrente, sblocca dopo configurazione e non mostra CTA su errore non-inventario', () => {
      const existingExecutedMetcon = {
        title: "AMRAP 10' Funzionale",
        type: 'amrap' as const,
        timeCapSec: 600,
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        sensations: '',
        movements: [{ name: 'Push-up', repsOrDist: '10 rip' }],
      };

      renderWithProviders(
        <MetconWorkspaceModal
          isOpen={true}
          contextMode="executed"
          existingMetcon={existingExecutedMetcon}
          onClose={vi.fn()}
          onUpdateActiveSessionMetcon={vi.fn()}
        />
      );

      const wsDialog = screen.getByRole('dialog', { name: /Metcon della Sessione/i });
      fireEvent.click(within(wsDialog).getByRole('tab', { name: /Genera/i }));
      const invBlock = within(wsDialog).getByTestId('workspace-inventory-block');
      expect(within(invBlock).queryByText(/\(unspecified\)/i)).not.toBeInTheDocument();
      expect(within(wsDialog).getByText("AMRAP 10' Funzionale")).toBeInTheDocument();

      const cta = within(invBlock).getByRole('button', { name: 'Configura inventario' });
      fireEvent.click(cta);

      const invDialog = screen.getByRole('dialog', { name: 'Inventario METCON' });
      fireEvent.click(within(invDialog).getByRole('button', { name: /Solo corpo libero/i }));
      fireEvent.click(within(invDialog).getByRole('button', { name: 'Salva inventario' }));

      // Stato sottostante preservato e blocco rimosso
      expect(within(wsDialog).getByText("AMRAP 10' Funzionale")).toBeInTheDocument();
      expect(within(wsDialog).queryByTestId('workspace-inventory-block')).not.toBeInTheDocument();
      expect(
        within(wsDialog).queryByRole('button', { name: 'Configura inventario' })
      ).not.toBeInTheDocument();

      // Caso non-inventario (missing_cardio) -> nessuna CTA inventario
      cleanup();
      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
      const missingCardioResult: metconGeneratorModule.GeneratedMetcon = {
        id: 'test_missing_cardio',
        title: 'Metcon incompleto',
        type: 'amrap',
        durationMin: 10,
        timeCapSec: 600,
        functionalMovements: [],
        allMovements: [],
        instructions: '',
        status: 'missing_cardio',
        error: 'Nessun esercizio cardio compatibile disponibile.',
      };
      const execGenSpy = vi
        .spyOn(metconGeneratorModule, 'generateRandomMetcon')
        .mockReturnValue(missingCardioResult);

      renderWithProviders(
        <MetconWorkspaceModal
          isOpen={true}
          contextMode="executed"
          onClose={vi.fn()}
          onUpdateActiveSessionMetcon={vi.fn()}
        />
      );
      const nonInvDialog = screen.getByRole('dialog', { name: /Metcon della Sessione/i });
      fireEvent.click(within(nonInvDialog).getByRole('button', { name: /Genera proposta/i }));
      const nonInvAlert = within(nonInvDialog).getByTestId('workspace-generation-error');
      expect(
        within(nonInvAlert).getByText(/Non è stato trovato un movimento cardio compatibile/i)
      ).toBeInTheDocument();
      expect(
        within(nonInvAlert).queryByRole('button', { name: 'Configura inventario' })
      ).not.toBeInTheDocument();
      execGenSpy.mockRestore();
    });
  });

  describe('T12 — Accessibilità, focus trap, Escape LIFO e scroll lock', () => {
    it('gestisce focus iniziale, focus trap Tab, Escape LIFO tra madre -> inventario -> conferma e ripristino scroll lock', () => {
      writePersistedMetconInventory(createMetconInventoryFromPreset('home_gym_essential'));

      const Wrapper = () => {
        const [settingsOpen, setSettingsOpen] = React.useState(true);
        return (
          <SettingsModal
            isOpen={settingsOpen}
            onClose={() => setSettingsOpen(false)}
            onOpenBiometrics={vi.fn()}
          />
        );
      };

      renderWithProviders(<Wrapper />);
      expect(getActiveModalStack()).toHaveLength(1);
      expect(getBodyScrollLockCount()).toBe(1);

      const trigger = screen.getByRole('button', { name: 'Configura inventario' });
      trigger.focus();
      fireEvent.click(trigger);

      expect(getActiveModalStack()).toHaveLength(2);
      expect(getBodyScrollLockCount()).toBe(2);

      const invDialog = screen.getByRole('dialog', { name: 'Inventario METCON' });
      expect(invDialog.contains(document.activeElement)).toBe(true);

      // Focus trap Tab dall'ultimo elemento ritorna al primo all'interno della modale
      const invButtons = within(invDialog).getAllByRole('button');
      const lastBtn = invButtons[invButtons.length - 1];
      lastBtn.focus();
      fireEvent.keyDown(document, { key: 'Tab' });
      expect(invDialog.contains(document.activeElement)).toBe(true);

      // Apre conferma reset (3° livello stack)
      fireEvent.click(
        within(invDialog).getByRole('button', { name: 'Ripristina inventario non configurato' })
      );
      expect(getActiveModalStack()).toHaveLength(3);

      // Primo Escape chiude SOLO ConfirmDialog
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(getActiveModalStack()).toHaveLength(2);
      expect(screen.getByRole('dialog', { name: 'Inventario METCON' })).toBeInTheDocument();

      // Secondo Escape chiude SOLO MetconInventoryModal e ripristina focus su Configura inventario
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(getActiveModalStack()).toHaveLength(1);
      expect(document.activeElement).toBe(trigger);

      // Terzo Escape chiude SettingsModal e sblocca lo scroll
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(getActiveModalStack()).toHaveLength(0);
      expect(getBodyScrollLockCount()).toBe(0);
      expect(document.body.style.overflow).toBe('');
    });
  });
});
