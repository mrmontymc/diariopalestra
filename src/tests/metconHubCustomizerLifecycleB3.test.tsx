// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActiveWorkoutView } from '../components/ActiveWorkoutView';
import { MetconWorkspaceModal } from '../components/MetconWorkspaceModal';
import { HeartRateProvider } from '../context/HeartRateContext';
import { TabUiStateProvider } from '../context/TabUiStateContext';
import { ThemeProvider } from '../context/ThemeContext';
import { ToastProvider } from '../context/ToastContext';
import { WorkoutProvider } from '../context/WorkoutContext';
import type { MetconResultLog, WorkoutSessionLog } from '../types/workout';
import { hasStructuralMetconMovementChange } from '../utils/metconContextLifecycle';
import type { GeneratedMetcon } from '../utils/metconGenerator';
import * as metconGeneratorModule from '../utils/metconGenerator';
import {
  METCON_GENERATOR_ENGINE_ID,
  METCON_GENERATOR_RULES_VERSION
} from '../utils/metconGenerator';
import { createMetconInventoryFromPreset } from '../utils/metconInventory';
import { writePersistedMetconInventory } from '../utils/metconInventoryStorage';
import {
  createMetconGenerationOptionsSnapshot,
  METCON_STALE_OPTIONS_MESSAGE
} from '../utils/metconUiOptions';
import {
  createInitialMetconWorkspaceState,
  metconWorkspaceReducer
} from '../utils/metconWorkspaceState';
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

function makeGeneratedProposal(
  overrides?: Partial<GeneratedMetcon>
): GeneratedMetcon {
  return {
    id: 'b3_gen_1',
    title: 'Proposta B3 Generata',
    type: 'amrap',
    durationMin: 12,
    timeCapSec: 720,
    cardioMovement: {
      variantId: 'air_bike',
      name: 'Air bike (Echo / Assault Bike)',
      repsOrDist: '12 calorie',
      caloriesKcal: 12,
      prescriptionUnit: 'calorie'
    },
    functionalMovements: [
      {
        variantId: 'push_up',
        name: 'Push-up a terra',
        repsOrDist: '10 ripetizioni',
        prescriptionUnit: 'ripetizioni'
      },
      {
        variantId: 'goblet_squat_pausa',
        name: 'Goblet squat con KB',
        repsOrDist: '10 reps (16kg)',
        weightKg: 16,
        prescriptionUnit: 'ripetizioni'
      }
    ],
    allMovements: [
      {
        variantId: 'air_bike',
        name: 'Air bike (Echo / Assault Bike)',
        repsOrDist: '12 calorie',
        caloriesKcal: 12,
        prescriptionUnit: 'calorie'
      },
      {
        variantId: 'push_up',
        name: 'Push-up a terra',
        repsOrDist: '10 ripetizioni',
        prescriptionUnit: 'ripetizioni'
      },
      {
        variantId: 'goblet_squat_pausa',
        name: 'Goblet squat con KB',
        repsOrDist: '10 reps (16kg)',
        weightKg: 16,
        prescriptionUnit: 'ripetizioni'
      }
    ],
    instructions: 'Mantieni ritmo sostenibile.',
    status: 'complete',
    profileId: 'aerobic_endurance',
    profileSource: 'explicit_user',
    reasons: ['Nota diagnostica B3.'],
    generationMetadata: {
      engine: METCON_GENERATOR_ENGINE_ID,
      rulesVersion: METCON_GENERATOR_RULES_VERSION,
      seed: 'b3-seed-1',
      seedOrigin: 'explicit',
      catalogFingerprint: 'fnv1a_1234abcd'
    },
    ...overrides
  };
}

function makeFailedProposal(): GeneratedMetcon {
  return {
    id: 'b3_fail',
    title: 'Fallito',
    type: 'amrap',
    durationMin: 0,
    timeCapSec: 0,
    functionalMovements: [],
    allMovements: [],
    instructions: '',
    status: 'insufficient_candidates',
    error: 'Errore simulato B3.'
  };
}

function makeMetconLogFromGen(gen: GeneratedMetcon): MetconResultLog {
  return metconGeneratorModule.toMetconResultLog(gen);
}

describe('FASE M.4.3.3.7-B3 — MetconWorkspace Transfer & Structural Invalidation', () => {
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
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  describe('A & B — Trasferimento D2 in MetconWorkspaceModal e isolamento degli ingressi', () => {
    it('trasferisce proposta, diagnostiche, snapshot e opzioni da Genera a Crea / Modifica (allineate: nessun falso D3; switch preserva Genera; altri ingressi isolati)', () => {
      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));

      vi.spyOn(metconGeneratorModule, 'generateRandomMetcon').mockReturnValue(
        makeGeneratedProposal({
          id: 'hub_b3_1',
          title: 'Metcon Hub Transfer',
          profileId: 'aerobic_endurance',
          profileSource: 'standalone_default'
        })
      );

      const { unmount } = renderWithProviders(
        <MetconWorkspaceModal
          isOpen={true}
          contextMode="standalone"
          onClose={vi.fn()}
          onStartStandaloneSession={vi.fn()}
        />
      );

      const dialog = screen.getByRole('dialog', { name: 'Metcon & WOD' });

      // Genera proposta in tab Genera
      fireEvent.click(within(dialog).getByRole('button', { name: /Genera proposta/i }));
      expect(within(dialog).getByText('Metcon Hub Transfer')).toBeInTheDocument();
      expect(within(dialog).getByTestId('workspace-profile-source')).toBeInTheDocument();

      // Passa a Crea / Modifica con opzioni allineate -> nessun falso D3
      fireEvent.click(within(dialog).getByRole('tab', { name: /Crea \/ Modifica/i }));
      expect(within(dialog).getByTestId('workspace-editor-panel')).toBeInTheDocument();
      expect(within(dialog).getByTestId('workspace-editor-title')).toHaveValue(
        'Metcon Hub Transfer'
      );
      expect(within(dialog).getByTestId('workspace-editor-profile-source')).toHaveAttribute(
        'data-profile-source',
        'standalone_default'
      );
      expect(
        within(dialog).queryByTestId('workspace-editor-stale-options-notice')
      ).not.toBeInTheDocument();

      // Torna su Genera senza applicare -> Genera conserva proposta e diagnostiche
      fireEvent.click(within(dialog).getByRole('tab', { name: /^Genera$/i }));
      expect(within(dialog).getByText('Metcon Hub Transfer')).toBeInTheDocument();
      expect(within(dialog).getByTestId('workspace-profile-source')).toBeInTheDocument();

      // Seleziona WOD dal Catalogo WOD -> invalida diagnostiche residue in Crea / Modifica
      fireEvent.click(within(dialog).getByRole('tab', { name: /Catalogo WOD/i }));
      fireEvent.click(within(dialog).getByTestId('catalog-wod-card-cf_fran'));
      fireEvent.click(within(dialog).getByRole('button', { name: /Usa questo WOD/i }));
      fireEvent.click(within(dialog).getByRole('tab', { name: /Crea \/ Modifica/i }));
      expect(
        within(dialog).queryByTestId('workspace-editor-generation-diagnostics')
      ).not.toBeInTheDocument();
      expect(
        within(dialog).queryByTestId('workspace-editor-stale-options-notice')
      ).not.toBeInTheDocument();

      unmount();

      // Nuovo workspace aperto direttamente su Crea / Modifica -> stato vuoto senza diagnostiche residue
      renderWithProviders(
        <MetconWorkspaceModal
          isOpen={true}
          contextMode="standalone"
          initialTab="edit"
          onClose={vi.fn()}
        />
      );
      const emptyDialog = screen.getByRole('dialog', { name: 'Metcon & WOD' });
      expect(within(emptyDialog).getByTestId('workspace-editor-empty')).toBeInTheDocument();
      expect(
        within(emptyDialog).queryByTestId('workspace-editor-generation-diagnostics')
      ).not.toBeInTheDocument();
      expect(
        within(emptyDialog).queryByTestId('workspace-editor-stale-options-notice')
      ).not.toBeInTheDocument();
    });

    it('trasferisce opzioni divergenti mostrando D3 role="note" in Crea / Modifica e si riallinea quando tornano coerenti', () => {
      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));

      vi.spyOn(metconGeneratorModule, 'generateRandomMetcon').mockReturnValue(
        makeGeneratedProposal({
          id: 'hub_b3_div',
          title: 'Metcon Hub Divergente',
          profileId: 'aerobic_endurance',
          profileSource: 'explicit_user'
        })
      );

      renderWithProviders(
        <MetconWorkspaceModal
          isOpen={true}
          contextMode="standalone"
          onClose={vi.fn()}
        />
      );

      const dialog = screen.getByRole('dialog', { name: 'Metcon & WOD' });
      fireEvent.click(within(dialog).getByRole('button', { name: /Genera proposta/i }));
      fireEvent.click(within(dialog).getByRole('button', { name: /Opzioni avanzate/i }));
      fireEvent.change(within(dialog).getByLabelText('Obiettivo di condizionamento'), {
        target: { value: 'power_sprint' }
      });
      fireEvent.change(within(dialog).getByLabelText('Livello di sforzo'), {
        target: { value: 'peak' }
      });
      expect(within(dialog).getByTestId('workspace-stale-options-notice')).toBeInTheDocument();

      // Passa a Crea / Modifica -> D3 e diagnostiche preservati
      fireEvent.click(within(dialog).getByRole('tab', { name: /Crea \/ Modifica/i }));
      const notice = within(dialog).getByTestId('workspace-editor-stale-options-notice');
      expect(notice).toHaveAttribute('role', 'note');
      expect(notice).toHaveTextContent(METCON_STALE_OPTIONS_MESSAGE);
      expect(within(dialog).getByTestId('workspace-editor-profile-source')).toBeInTheDocument();

      // Riallinea le opzioni in Genera -> D3 scompare anche tornando su Crea / Modifica
      fireEvent.click(within(dialog).getByRole('tab', { name: /^Genera$/i }));
      fireEvent.click(within(dialog).getByRole('button', { name: /Opzioni avanzate/i }));
      fireEvent.change(within(dialog).getByLabelText('Obiettivo di condizionamento'), {
        target: { value: '' }
      });
      fireEvent.change(within(dialog).getByLabelText('Livello di sforzo'), {
        target: { value: '' }
      });
      expect(
        within(dialog).queryByTestId('workspace-stale-options-notice')
      ).not.toBeInTheDocument();

      fireEvent.click(within(dialog).getByRole('tab', { name: /Crea \/ Modifica/i }));
      expect(
        within(dialog).queryByTestId('workspace-editor-stale-options-notice')
      ).not.toBeInTheDocument();
      // Le diagnostiche della proposta restano visibili finché la struttura non cambia
      expect(within(dialog).getByTestId('workspace-editor-profile-source')).toBeInTheDocument();
    });

    it('rileva D3 anche con diagnostics === null se le opzioni condivise divergono, e non genera falso D3 se snapshot iniziale omette i filtri', () => {
      const gen = makeGeneratedProposal({
        id: 'b3_nodiag',
        profileId: undefined,
        profileSource: undefined,
        reasons: undefined
      });
      const log = makeMetconLogFromGen(gen);

      const snapshotOnlyOptions = createMetconGenerationOptionsSnapshot({
        profileId: 'aerobic_endurance',
        intensity: 'controlled',
        userLevel: 'intermediate'
      });

      const base = createInitialMetconWorkspaceState({
        contextMode: 'standalone',
        initialOptions: {
          profileId: 'aerobic_endurance',
          intensity: 'controlled',
          userLevel: 'intermediate'
        }
      });

      const committed = metconWorkspaceReducer(base, {
        type: 'COMMIT_GENERATED_PROPOSAL',
        generated: gen,
        draftMetcon: log,
        diagnostics: null,
        optionsSnapshot: snapshotOnlyOptions
      });
      expect(committed.isProposalStale).toBe(false);

      // Diverge solo option condivisa -> D3 attivo anche con diagnostics === null
      const optionDiverged = metconWorkspaceReducer(committed, {
        type: 'UPDATE_GENERATOR_OPTIONS',
        options: {
          profileId: 'power_sprint',
          intensity: 'controlled',
          userLevel: 'intermediate'
        }
      });
      expect(optionDiverged.diagnostics).toBeNull();
      expect(optionDiverged.isProposalStale).toBe(true);

      // Snapshot senza campi filtro: solo cambio durationFilter non genera falso D3
      const filterOnlyDiverged = metconWorkspaceReducer(committed, {
        type: 'UPDATE_GENERATOR_FILTERS',
        patch: { durationFilter: 15, typeFilter: 'emom', bodyweightOnlyFilter: true }
      });
      expect(filterOnlyDiverged.isProposalStale).toBe(false);
    });

    it('ActiveWorkoutView apre MetconWorkspaceModal senza diagnostiche né D3 residui', () => {
      const session: WorkoutSessionLog = {
        id: 'sess_b3_awv',
        routineId: 'r_b3',
        routineTitle: 'Seduta B3',
        dayKey: 'lun',
        date: '2026-12-23T10:00:00.000Z',
        startTime: Date.now() - 60_000,
        durationSec: 60,
        completed: false,
        exerciseLogs: [],
        totalActualRestSec: 0,
        averageRestSec: 0,
        restPeriods: []
      };

      localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION, JSON.stringify(session));

      renderWithProviders(<ActiveWorkoutView />);

      fireEvent.click(screen.getByRole('button', { name: /^Metcon \/ WOD/i }));
      const dialog = screen.getByRole('dialog', { name: /Metcon della Sessione/i });
      expect(dialog).toBeInTheDocument();
      expect(
        within(dialog).queryByTestId('workspace-generation-diagnostics')
      ).not.toBeInTheDocument();
      expect(
        within(dialog).queryByTestId('workspace-editor-generation-diagnostics')
      ).not.toBeInTheDocument();
      expect(
        within(dialog).queryByTestId('workspace-stale-banner')
      ).not.toBeInTheDocument();
    });
  });

  describe('C & D — Invalidazione strutturale D1, no-op e modifiche non strutturali', () => {
    function openWorkspaceWithDivergentProposal(
      overrides?: Partial<GeneratedMetcon>
    ) {
      localStorage.removeItem(STORAGE_KEYS.METCON_GENERATOR_PREFS);
      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));

      const gen = makeGeneratedProposal(overrides);
      vi.spyOn(metconGeneratorModule, 'generateRandomMetcon').mockReturnValue(gen);

      const onApply = vi.fn();
      renderWithProviders(
        <MetconWorkspaceModal
          isOpen={true}
          contextMode="executed"
          onClose={vi.fn()}
          onUpdateActiveSessionMetcon={onApply}
        />
      );

      const dialog = screen.getByRole('dialog', { name: /Metcon della Sessione/i });
      fireEvent.click(within(dialog).getByRole('button', { name: /Genera proposta/i }));
      fireEvent.click(within(dialog).getByRole('button', { name: /Opzioni avanzate/i }));
      fireEvent.change(within(dialog).getByLabelText('Obiettivo di condizionamento'), {
        target: { value: 'power_sprint' }
      });

      fireEvent.click(within(dialog).getByRole('tab', { name: /Crea \/ Modifica/i }));
      expect(within(dialog).getByTestId('workspace-editor-profile-source')).toBeInTheDocument();
      expect(
        within(dialog).getByTestId('workspace-editor-stale-options-notice')
      ).toBeInTheDocument();

      return { dialog, gen, onApply };
    }

    it('preserva diagnostiche, D3 e generationMetadata su modifica titolo e su no-op (valori identici e focus/blur)', () => {
      const { dialog, gen, onApply } = openWorkspaceWithDivergentProposal({
        allMovements: [
          {
            variantId: 'air_bike',
            name: 'Air bike',
            repsOrDist: '12 calorie',
            caloriesKcal: 12
          },
          {
            variantId: 'corsa',
            name: 'Corsa',
            repsOrDist: '400 metri',
            prescriptionUnit: 'metri'
          },
          {
            variantId: 'goblet_squat_pausa',
            name: 'Goblet squat',
            repsOrDist: '10 reps (16kg)',
            weightKg: 16
          }
        ]
      });

      // Titolo (non strutturale)
      const titleInput = within(dialog).getByTestId('workspace-editor-title');
      fireEvent.focus(titleInput);
      fireEvent.change(titleInput, { target: { value: 'Nuovo Titolo B3' } });
      fireEvent.blur(titleInput);

      // Select protocollo stesso valore (no-op)
      fireEvent.change(within(dialog).getByTestId('workspace-editor-protocol-select'), {
        target: { value: 'amrap' }
      });

      // Focus/blur senza cambio su durata, carico, calorie e distanza senza valore numerico
      const durationInput = within(dialog).getByLabelText('Durata in minuti');
      fireEvent.focus(durationInput);
      fireEvent.blur(durationInput);

      const weightInput = within(dialog).getByLabelText('Carico movimento 3');
      fireEvent.focus(weightInput);
      fireEvent.change(weightInput, { target: { value: '16' } });
      fireEvent.blur(weightInput);

      const calInput = within(dialog).getByLabelText('Calorie movimento 1');
      fireEvent.focus(calInput);
      fireEvent.change(calInput, { target: { value: '12' } });
      fireEvent.blur(calInput);

      const distInput = within(dialog).getByLabelText('Distanza movimento 2 in metri');
      fireEvent.focus(distInput);
      fireEvent.blur(distInput);

      // Nome e reps identici (no-op)
      const nameInput = within(dialog).getByTestId('workspace-editor-mov-0-name');
      fireEvent.focus(nameInput);
      fireEvent.change(nameInput, { target: { value: 'Air bike' } });
      fireEvent.blur(nameInput);

      const targetInput = within(dialog).getByTestId('workspace-editor-mov-0-target');
      fireEvent.focus(targetInput);
      fireEvent.change(targetInput, { target: { value: '12 calorie' } });
      fireEvent.blur(targetInput);

      expect(within(dialog).getByTestId('workspace-editor-profile-source')).toBeInTheDocument();
      expect(
        within(dialog).getByTestId('workspace-editor-stale-options-notice')
      ).toBeInTheDocument();

      fireEvent.click(within(dialog).getByRole('button', { name: /Applica alla sessione/i }));
      expect(onApply).toHaveBeenCalledTimes(1);
      const applied = onApply.mock.calls[0][0] as MetconResultLog;
      expect(applied.title).toBe('Nuovo Titolo B3');
      expect(applied.generationMetadata).toEqual(gen.generationMetadata);
    });

    it.each([
      {
        label: 'cambio protocollo (type)',
        actOnUi: (dialog: HTMLElement) =>
          fireEvent.change(within(dialog).getByTestId('workspace-editor-protocol-select'), {
            target: { value: 'for_time' }
          })
      },
      {
        label: 'cambio durata (timeCapMin)',
        actOnUi: (dialog: HTMLElement) => {
          const input = within(dialog).getByLabelText('Durata in minuti');
          fireEvent.change(input, { target: { value: '15' } });
          fireEvent.blur(input);
        }
      },
      {
        label: 'aggiunta movimento',
        actOnUi: (dialog: HTMLElement) => {
          fireEvent.click(within(dialog).getByTestId('workspace-editor-add-movement'));
          const picker = screen.getByRole('dialog', {
            name: /Aggiungi esercizio al Metcon/i
          });
          const exerciseButtons = within(picker)
            .getAllByRole('button')
            .filter(btn => /Push-up|Squat|Burpees|Vogatore/i.test(btn.textContent ?? ''));
          fireEvent.click(exerciseButtons[0]);
        }
      },
      {
        label: 'rimozione movimento',
        actOnUi: (dialog: HTMLElement) =>
          fireEvent.click(
            within(dialog).getByRole('button', { name: 'Rimuovi movimento 1' })
          )
      },
      {
        label: 'modifica nome movimento',
        actOnUi: (dialog: HTMLElement) =>
          fireEvent.change(within(dialog).getByTestId('workspace-editor-mov-1-name'), {
            target: { value: 'Push-up su maniglie' }
          })
      },
      {
        label: 'modifica reps/target',
        actOnUi: (dialog: HTMLElement) =>
          fireEvent.change(within(dialog).getByTestId('workspace-editor-mov-1-target'), {
            target: { value: '15 ripetizioni' }
          })
      },
      {
        label: 'modifica peso movimento',
        actOnUi: (dialog: HTMLElement) => {
          const input = within(dialog).getByLabelText('Carico movimento 3');
          fireEvent.change(input, { target: { value: '24' } });
          fireEvent.blur(input);
        }
      },
      {
        label: 'modifica calorie movimento',
        actOnUi: (dialog: HTMLElement) => {
          const input = within(dialog).getByLabelText('Calorie movimento 1');
          fireEvent.change(input, { target: { value: '18' } });
          fireEvent.blur(input);
        }
      }
    ])('invalida diagnostiche e D3 su: $label', ({ actOnUi }) => {
      const { dialog } = openWorkspaceWithDivergentProposal();
      actOnUi(dialog);
      expect(
        within(dialog).queryByTestId('workspace-editor-generation-diagnostics')
      ).not.toBeInTheDocument();
      expect(
        within(dialog).queryByTestId('workspace-editor-stale-options-notice')
      ).not.toBeInTheDocument();
      expect(
        within(dialog).getByRole('button', { name: /Applica alla sessione/i })
      ).toBeEnabled();
    });

    it('invalida diagnostiche su hasForTimeCap, targetRounds, tabataRounds, roundsCapRefRounds, distanceMeters e parametri EMOM (con no-op su emomMode già attivo)', () => {
      // 1. For Time: hasForTimeCap
      {
        const { dialog } = openWorkspaceWithDivergentProposal({
          type: 'for_time',
          timeCapSec: 0,
          targetRounds: 4
        });
        fireEvent.click(within(dialog).getByTestId('workspace-editor-fortime-cap-toggle'));
        expect(
          within(dialog).queryByTestId('workspace-editor-generation-diagnostics')
        ).not.toBeInTheDocument();
        cleanup();
      }

      // 2. For Time: targetRounds
      {
        const { dialog } = openWorkspaceWithDivergentProposal({
          type: 'for_time',
          timeCapSec: 600,
          targetRounds: 4
        });
        const input = within(dialog).getByLabelText('Giri target For Time');
        fireEvent.change(input, { target: { value: '5' } });
        fireEvent.blur(input);
        expect(
          within(dialog).queryByTestId('workspace-editor-generation-diagnostics')
        ).not.toBeInTheDocument();
        cleanup();
      }

      // 3. Tabata: tabataRounds via protocollo tabata
      {
        const { dialog } = openWorkspaceWithDivergentProposal();
        fireEvent.change(within(dialog).getByTestId('workspace-editor-protocol-select'), {
          target: { value: 'tabata' }
        });
        const input = within(dialog).getByLabelText('Round Tabata');
        fireEvent.change(input, { target: { value: '10' } });
        fireEvent.blur(input);
        expect(
          within(dialog).queryByTestId('workspace-editor-generation-diagnostics')
        ).not.toBeInTheDocument();
        cleanup();
      }

      // 4. Rounds Cap: roundsCapRefRounds
      {
        const { dialog } = openWorkspaceWithDivergentProposal();
        fireEvent.change(within(dialog).getByTestId('workspace-editor-protocol-select'), {
          target: { value: 'rounds_cap' }
        });
        const input = within(dialog).getByLabelText('Giri di riferimento Rounds Cap');
        fireEvent.change(input, { target: { value: '4' } });
        fireEvent.blur(input);
        expect(
          within(dialog).queryByTestId('workspace-editor-generation-diagnostics')
        ).not.toBeInTheDocument();
        cleanup();
      }

      // 5. DistanceMeters
      {
        const { dialog } = openWorkspaceWithDivergentProposal({
          allMovements: [
            {
              variantId: 'rowerg',
              name: 'Vogatore',
              repsOrDist: '250m',
              distanceMeters: 250
            }
          ]
        });
        const input = within(dialog).getByLabelText('Distanza movimento 1 in metri');
        fireEvent.change(input, { target: { value: '500' } });
        fireEvent.blur(input);
        expect(
          within(dialog).queryByTestId('workspace-editor-generation-diagnostics')
        ).not.toBeInTheDocument();
        cleanup();
      }

      // 6. EMOM: no-op su emomMode già attivo e frazione uguale, poi cambio reale su emomMode
      {
        const { dialog } = openWorkspaceWithDivergentProposal({
          type: 'emom',
          emomMode: 'alternating_station',
          emomIntervalSec: 60,
          targetRounds: 4
        });
        fireEvent.click(within(dialog).getByRole('button', { name: /A rotazione/i }));
        expect(within(dialog).getByTestId('workspace-editor-profile-source')).toBeInTheDocument();
        fireEvent.change(within(dialog).getByLabelText('Frazione intervallo EMOM'), {
          target: { value: '60' }
        });
        expect(within(dialog).getByTestId('workspace-editor-profile-source')).toBeInTheDocument();
        fireEvent.click(within(dialog).getByRole('button', { name: /Tutti i movimenti/i }));
        expect(
          within(dialog).queryByTestId('workspace-editor-generation-diagnostics')
        ).not.toBeInTheDocument();
        cleanup();
      }

      // 7. EMOM: cambio emomIntervalSec
      {
        const { dialog } = openWorkspaceWithDivergentProposal({
          type: 'emom',
          emomMode: 'alternating_station',
          emomIntervalSec: 60,
          targetRounds: 4
        });
        fireEvent.change(within(dialog).getByLabelText('Frazione intervallo EMOM'), {
          target: { value: '90' }
        });
        expect(
          within(dialog).queryByTestId('workspace-editor-generation-diagnostics')
        ).not.toBeInTheDocument();
      }
    });
  });

  describe('E & F — Rigenerazione, WOD catalogo, proposalRevision e integrità MetconResultLog', () => {
    it('generazione riuscita aggiorna proposta/diagnostiche/snapshot, riallinea D3 e richiude dettagli L3; generazione fallita conserva stato precedente', () => {
      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));

      const initialGen = makeGeneratedProposal({
        id: 'rev_init',
        title: 'Proposta Iniziale L3',
        profileId: 'aerobic_endurance',
        profileSource: 'explicit_user',
        reasons: ['Dettaglio iniziale.']
      });
      const nextGen = makeGeneratedProposal({
        id: 'rev_next',
        title: 'Proposta Rigenerata L3',
        profileId: 'power_sprint',
        profileSource: 'explicit_user',
        reasons: ['Dettaglio rigenerato.']
      });

      const spy = vi
        .spyOn(metconGeneratorModule, 'generateRandomMetcon')
        .mockReturnValueOnce(initialGen)
        .mockReturnValueOnce(makeFailedProposal())
        .mockReturnValueOnce(nextGen);

      const onApply = vi.fn();
      renderWithProviders(
        <MetconWorkspaceModal
          isOpen={true}
          contextMode="executed"
          onClose={vi.fn()}
          onUpdateActiveSessionMetcon={onApply}
        />
      );

      const dialog = screen.getByRole('dialog', { name: /Metcon della Sessione/i });

      // Prima generazione riuscita + divergenza opzioni + espandi L3
      fireEvent.click(within(dialog).getByRole('button', { name: /Genera proposta/i }));
      fireEvent.click(within(dialog).getByRole('button', { name: /Opzioni avanzate/i }));
      fireEvent.change(within(dialog).getByLabelText('Obiettivo di condizionamento'), {
        target: { value: 'power_sprint' }
      });

      const detailsToggle = within(dialog).getByTestId('workspace-diagnostics-details-toggle');
      fireEvent.click(detailsToggle);
      expect(detailsToggle).toHaveAttribute('aria-expanded', 'true');
      expect(within(dialog).getByTestId('workspace-stale-options-notice')).toBeInTheDocument();

      // 1. Rigenerazione fallita: preserva proposta, diagnostiche, D3 e stato espanso + mostra errore
      fireEvent.click(within(dialog).getByRole('button', { name: /Rigenera proposta/i }));
      expect(spy).toHaveBeenCalledTimes(2);
      expect(within(dialog).getByText('Proposta Iniziale L3')).toBeInTheDocument();
      expect(within(dialog).getByTestId('workspace-profile-source')).toBeInTheDocument();
      expect(within(dialog).getByTestId('workspace-stale-options-notice')).toBeInTheDocument();
      expect(within(dialog).getByTestId('workspace-generation-error')).toBeInTheDocument();
      expect(
        within(dialog).getByTestId('workspace-diagnostics-details-toggle')
      ).toHaveAttribute('aria-expanded', 'true');

      // 2. Rigenerazione riuscita: sostituisce proposta, aggiorna diagnostiche/snapshot, nasconde errore e D3, richiude L3
      fireEvent.click(within(dialog).getByRole('button', { name: /Rigenera proposta/i }));
      expect(spy).toHaveBeenCalledTimes(3);
      expect(within(dialog).getByText('Proposta Rigenerata L3')).toBeInTheDocument();
      expect(
        within(dialog).queryByTestId('workspace-generation-error')
      ).not.toBeInTheDocument();
      expect(
        within(dialog).queryByTestId('workspace-stale-options-notice')
      ).not.toBeInTheDocument();
      expect(
        within(dialog).getByTestId('workspace-diagnostics-details-toggle')
      ).toHaveAttribute('aria-expanded', 'false');

      // Integrità MetconResultLog: nessuna proprietà diagnostica/snapshot UI, metadati preservati
      fireEvent.click(within(dialog).getByRole('button', { name: /Applica alla sessione/i }));
      expect(onApply).toHaveBeenCalledTimes(1);
      const applied = onApply.mock.calls[0][0] as Record<string, unknown>;
      expect('diagnostics' in applied).toBe(false);
      expect('generationOptionsSnapshot' in applied).toBe(false);
      expect('currentGenerationOptions' in applied).toBe(false);
      expect('proposalRevision' in applied).toBe(false);
      expect(applied.generationMetadata).toEqual(nextGen.generationMetadata);
    });

    it('selezione WOD catalogo invalida diagnostiche, D3 e generationMetadata', () => {
      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));

      const gen = makeGeneratedProposal();
      vi.spyOn(metconGeneratorModule, 'generateRandomMetcon').mockReturnValue(gen);

      const onApply = vi.fn();
      renderWithProviders(
        <MetconWorkspaceModal
          isOpen={true}
          contextMode="executed"
          onClose={vi.fn()}
          onUpdateActiveSessionMetcon={onApply}
        />
      );

      const dialog = screen.getByRole('dialog', { name: /Metcon della Sessione/i });
      fireEvent.click(within(dialog).getByRole('button', { name: /Genera proposta/i }));
      fireEvent.click(within(dialog).getByRole('button', { name: /Opzioni avanzate/i }));
      fireEvent.change(within(dialog).getByLabelText('Obiettivo di condizionamento'), {
        target: { value: 'power_sprint' }
      });
      expect(within(dialog).getByTestId('workspace-stale-options-notice')).toBeInTheDocument();

      fireEvent.click(within(dialog).getByRole('tab', { name: /Catalogo WOD/i }));
      fireEvent.click(within(dialog).getByTestId('catalog-wod-card-cf_fran'));
      fireEvent.click(within(dialog).getByRole('button', { name: /Usa questo WOD/i }));

      fireEvent.click(within(dialog).getByRole('tab', { name: /Crea \/ Modifica/i }));
      expect(
        within(dialog).queryByTestId('workspace-editor-generation-diagnostics')
      ).not.toBeInTheDocument();
      expect(
        within(dialog).queryByTestId('workspace-editor-stale-options-notice')
      ).not.toBeInTheDocument();

      fireEvent.click(within(dialog).getByRole('button', { name: /Applica alla sessione/i }));
      const wodLog = onApply.mock.calls[0][0] as Record<string, unknown>;
      expect('generationMetadata' in wodLog).toBe(false);
      expect('diagnostics' in wodLog).toBe(false);
    });
  });

  describe('M.4.3.4-B3-F1 — Coerenza durationSec e invalidazione strutturale', () => {
    it('rileva variazioni del solo durationSec in hasStructuralMetconMovementChange', () => {
      const base = {
        variantId: 'air_bike',
        name: 'Air bike',
        repsOrDist: '30 sec',
        prescriptionUnit: 'secondi' as const,
        durationSec: 30
      };
      expect(hasStructuralMetconMovementChange(base, { ...base })).toBe(false);
      expect(hasStructuralMetconMovementChange(base, { ...base, durationSec: 45 })).toBe(true);
      expect(hasStructuralMetconMovementChange(base, { ...base, durationSec: undefined })).toBe(true);
      expect(hasStructuralMetconMovementChange({ ...base, durationSec: undefined }, base)).toBe(true);
      expect(hasStructuralMetconMovementChange(base, { ...base, durationSec: 0 })).toBe(true);
      expect(hasStructuralMetconMovementChange(base, { ...base, durationSec: Number.NaN })).toBe(true);
    });

    it('riallinea 30 sec -> 45 sec, rimuove durationSec su 30 sec -> 15 rip e preserva i record legacy', () => {
      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));

      const timedGen = makeGeneratedProposal({
        type: 'emom',
        allMovements: [
          {
            variantId: 'air_bike',
            name: 'Air bike',
            repsOrDist: '30 sec',
            prescriptionUnit: 'secondi',
            durationSec: 30
          },
          {
            variantId: 'plank_isometrico',
            name: 'Plank Legacy',
            repsOrDist: '30 sec',
            prescriptionUnit: 'secondi'
          }
        ],
        cardioMovement: {
          variantId: 'air_bike',
          name: 'Air bike',
          repsOrDist: '30 sec',
          prescriptionUnit: 'secondi',
          durationSec: 30
        },
        functionalMovements: [
          {
            variantId: 'plank_isometrico',
            name: 'Plank Legacy',
            repsOrDist: '30 sec',
            prescriptionUnit: 'secondi'
          }
        ]
      });

      vi.spyOn(metconGeneratorModule, 'generateRandomMetcon').mockReturnValue(timedGen);

      const onApply = vi.fn();
      const { unmount } = renderWithProviders(
        <MetconWorkspaceModal
          isOpen={true}
          contextMode="executed"
          onClose={vi.fn()}
          onUpdateActiveSessionMetcon={onApply}
        />
      );

      const dialog1 = screen.getByRole('dialog', { name: /Metcon della Sessione/i });
      fireEvent.click(within(dialog1).getByRole('button', { name: /Genera proposta/i }));
      fireEvent.click(within(dialog1).getByRole('tab', { name: /Crea \/ Modifica/i }));

      expect(
        within(dialog1).getByTestId('workspace-editor-generation-diagnostics')
      ).toBeInTheDocument();

      fireEvent.change(within(dialog1).getByTestId('workspace-editor-mov-0-target'), {
        target: { value: '45 sec' }
      });

      expect(
        within(dialog1).queryByTestId('workspace-editor-generation-diagnostics')
      ).not.toBeInTheDocument();

      fireEvent.click(within(dialog1).getByRole('button', { name: /Applica alla sessione/i }));
      const appliedAligned = onApply.mock.calls[0][0] as MetconResultLog;
      expect(appliedAligned.movements[0].repsOrDist).toBe('45 sec');
      expect(appliedAligned.movements[0].durationSec).toBe(45);
      expect(appliedAligned.movements[1].repsOrDist).toBe('30 sec');
      expect('durationSec' in appliedAligned.movements[1]).toBe(false);

      unmount();
      onApply.mockClear();

      renderWithProviders(
        <MetconWorkspaceModal
          isOpen={true}
          contextMode="executed"
          onClose={vi.fn()}
          onUpdateActiveSessionMetcon={onApply}
        />
      );

      const dialog2 = screen.getByRole('dialog', { name: /Metcon della Sessione/i });
      fireEvent.click(within(dialog2).getByRole('button', { name: /Genera proposta/i }));
      fireEvent.click(within(dialog2).getByRole('tab', { name: /Crea \/ Modifica/i }));

      fireEvent.change(within(dialog2).getByTestId('workspace-editor-mov-0-target'), {
        target: { value: '15 rip' }
      });
      expect(
        within(dialog2).queryByTestId('workspace-editor-generation-diagnostics')
      ).not.toBeInTheDocument();

      fireEvent.click(within(dialog2).getByRole('button', { name: /Applica alla sessione/i }));
      const appliedRemoved = onApply.mock.calls[0][0] as MetconResultLog;
      expect(appliedRemoved.movements[0].repsOrDist).toBe('15 rip');
      expect('durationSec' in appliedRemoved.movements[0]).toBe(false);
    });
  });
});
