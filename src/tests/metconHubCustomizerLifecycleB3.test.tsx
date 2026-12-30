// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  hasStructuralMovementChange,
  MetconCustomizerModal
} from '../components/MetconCustomizerModal';
import { MetconHubModal } from '../components/MetconHubModal';
import { HeartRateProvider } from '../context/HeartRateContext';
import { TabUiStateProvider } from '../context/TabUiStateContext';
import { ThemeProvider } from '../context/ThemeContext';
import { ToastProvider } from '../context/ToastContext';
import { WorkoutProvider } from '../context/WorkoutContext';
import { ActiveWorkoutView } from '../components/ActiveWorkoutView';
import type { MetconResultLog, WorkoutSessionLog } from '../types/workout';
import type { GeneratedMetcon } from '../utils/metconGenerator';
import * as metconGeneratorModule from '../utils/metconGenerator';
import {
  METCON_GENERATOR_ENGINE_ID,
  METCON_GENERATOR_RULES_VERSION
} from '../utils/metconGenerator';
import { createMetconInventoryFromPreset } from '../utils/metconInventory';
import { writePersistedMetconInventory } from '../utils/metconInventoryStorage';
import { STORAGE_KEYS } from '../utils/storagePersistence';
import {
  createMetconGenerationOptionsSnapshot,
  extractMetconUiDiagnostics,
  METCON_STALE_OPTIONS_MESSAGE
} from '../utils/metconUiOptions';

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

describe('FASE M.4.3.3.7-B3 — Generator-to-Customizer Transfer & Structural Invalidation', () => {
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

  describe('A & B — Trasferimento D2 via MetconHubModal e isolamento degli ingressi', () => {
    it('trasferisce proposta, diagnostiche, snapshot e opzioni correnti dal Generatore al Customizer (allineate: nessun falso D3; chiusura preserva il Generatore; altri ingressi isolati)', () => {
      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));

      vi.spyOn(metconGeneratorModule, 'generateRandomMetcon').mockReturnValue(
        makeGeneratedProposal({
          id: 'hub_b3_1',
          title: 'Metcon Hub Transfer',
          profileId: 'aerobic_endurance',
          profileSource: 'standalone_default'
        })
      );

      renderWithProviders(
        <MetconHubModal
          isOpen={true}
          onClose={vi.fn()}
          onStartSession={vi.fn()}
        />
      );

      // Apri Generatore
      fireEvent.click(screen.getByRole('button', { name: /Generatore Metcon/i }));
      expect(screen.getByText('Metcon Hub Transfer')).toBeInTheDocument();
      expect(screen.getByTestId('generator-profile-source')).toBeInTheDocument();

      // Trasferisci al Customizer con opzioni allineate -> nessun falso D3
      fireEvent.click(screen.getByRole('button', { name: /Personalizza/i }));
      expect(screen.getByText('Crea o Modifica Metcon')).toBeInTheDocument();
      expect(screen.getByDisplayValue('Metcon Hub Transfer')).toBeInTheDocument();
      expect(screen.getByTestId('customizer-metcon-profile-source')).toHaveAttribute(
        'data-profile-source',
        'standalone_default'
      );
      expect(
        screen.queryByTestId('customizer-metcon-stale-options-notice')
      ).not.toBeInTheDocument();

      // Chiudi Customizer senza applicare -> il Generatore conserva proposta e diagnostiche
      fireEvent.click(
        screen.getByRole('button', { name: /Chiudi personalizzazione Metcon/i })
      );
      expect(screen.queryByText('Crea o Modifica Metcon')).not.toBeInTheDocument();
      expect(screen.getByText('Metcon Hub Transfer')).toBeInTheDocument();
      expect(screen.getByTestId('generator-profile-source')).toBeInTheDocument();

      // Chiudi Generatore e apri Editor personalizzato -> nessuna diagnostica residua
      fireEvent.click(screen.getByRole('button', { name: /Chiudi finestra/i }));
      fireEvent.click(screen.getByRole('button', { name: /Editor personalizzato/i }));
      expect(
        screen.queryByTestId('customizer-metcon-generation-diagnostics')
      ).not.toBeInTheDocument();
      expect(
        screen.queryByTestId('customizer-metcon-stale-options-notice')
      ).not.toBeInTheDocument();
      fireEvent.click(
        screen.getByRole('button', { name: /Chiudi personalizzazione Metcon/i })
      );

      // Apri Catalogo WOD (NavySealWodsModal) -> Modifica -> nessuna diagnostica residua
      fireEvent.click(screen.getByRole('button', { name: /Catalogo WOD/i }));
      const customizeButtons = screen.getAllByRole('button', { name: /^Modifica$/i });
      fireEvent.click(customizeButtons[0]);
      expect(screen.getByText('Crea o Modifica Metcon')).toBeInTheDocument();
      expect(
        screen.queryByTestId('customizer-metcon-generation-diagnostics')
      ).not.toBeInTheDocument();
      expect(
        screen.queryByTestId('customizer-metcon-stale-options-notice')
      ).not.toBeInTheDocument();
    });

    it('trasferisce opzioni condivise divergenti mostrando D3 role="note" in Customizer e aggiorna le select', () => {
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
        <MetconHubModal
          isOpen={true}
          onClose={vi.fn()}
          onStartSession={vi.fn()}
        />
      );

      fireEvent.click(screen.getByRole('button', { name: /Generatore Metcon/i }));
      fireEvent.click(screen.getByRole('button', { name: /Filtri/i }));
      fireEvent.change(screen.getByLabelText('Profilo di condizionamento'), {
        target: { value: 'power_sprint' }
      });
      fireEvent.change(screen.getByLabelText('Intensità generatore'), {
        target: { value: 'peak' }
      });
      expect(screen.getByTestId('generator-stale-options-notice')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /Personalizza/i }));

      const customizerDialog = screen
        .getByText('Crea o Modifica Metcon')
        .closest('[role="dialog"]') as HTMLElement;
      expect(within(customizerDialog).getByLabelText('Profilo di condizionamento')).toHaveValue(
        'power_sprint'
      );
      expect(within(customizerDialog).getByLabelText('Intensità generatore')).toHaveValue(
        'peak'
      );
      const notice = within(customizerDialog).getByTestId(
        'customizer-metcon-stale-options-notice'
      );
      expect(notice).toHaveAttribute('role', 'note');
      expect(notice).toHaveTextContent(METCON_STALE_OPTIONS_MESSAGE);
      expect(
        within(customizerDialog).getByTestId('customizer-metcon-profile-source')
      ).toBeInTheDocument();

      // Riallineando le opzioni condivise allo snapshot originale ('undefined', 'undefined'), D3 scompare
      fireEvent.change(
        within(customizerDialog).getByLabelText('Profilo di condizionamento'),
        { target: { value: '' } }
      );
      fireEvent.change(
        within(customizerDialog).getByLabelText('Intensità generatore'),
        { target: { value: '' } }
      );
      expect(
        within(customizerDialog).queryByTestId('customizer-metcon-stale-options-notice')
      ).not.toBeInTheDocument();
      // Le diagnostiche della proposta restano visibili finché la struttura non cambia
      expect(
        within(customizerDialog).getByTestId('customizer-metcon-profile-source')
      ).toBeInTheDocument();
    });

    it('mostra D3 anche con diagnostics === null se le opzioni condivise divergono, e non genera falso D3 se diverge solo durationFilter (campo non gestito dal Customizer)', () => {
      const gen = makeGeneratedProposal({
        id: 'b3_nodiag',
        profileId: undefined,
        profileSource: undefined,
        reasons: undefined
      });
      const log = makeMetconLogFromGen(gen);

      const snapshotA = createMetconGenerationOptionsSnapshot({
        profileId: 'aerobic_endurance',
        intensity: 'controlled',
        userLevel: 'intermediate',
        durationFilter: 'random',
        functionalCountFilter: 'random',
        typeFilter: 'random',
        bodyweightOnlyFilter: false
      });
      const currentSharedDiff = createMetconGenerationOptionsSnapshot({
        profileId: 'power_sprint',
        intensity: 'controlled',
        userLevel: 'intermediate',
        durationFilter: 'random',
        functionalCountFilter: 'random',
        typeFilter: 'random',
        bodyweightOnlyFilter: false
      });

      const { rerender } = renderWithProviders(
        <MetconCustomizerModal
          isOpen={true}
          onClose={vi.fn()}
          onApply={vi.fn()}
          currentMetcon={log}
          initialDiagnostics={null}
          initialGenerationOptionsSnapshot={snapshotA}
          initialCurrentGenerationOptions={currentSharedDiff}
        />
      );

      const notice = screen.getByTestId('customizer-metcon-stale-options-notice');
      expect(notice).toHaveAttribute('role', 'note');
      expect(notice).toHaveTextContent(METCON_STALE_OPTIONS_MESSAGE);

      // Chiudi e riapri con SOLO durationFilter divergente: campi condivisi uguali -> nessun falso D3
      const currentNonSharedOnlyDiff = createMetconGenerationOptionsSnapshot({
        profileId: 'aerobic_endurance',
        intensity: 'controlled',
        userLevel: 'intermediate',
        durationFilter: 15,
        functionalCountFilter: 3,
        typeFilter: 'emom',
        bodyweightOnlyFilter: true
      });
      rerender(
        <ThemeProvider>
          <ToastProvider>
            <TabUiStateProvider>
              <WorkoutProvider>
                <HeartRateProvider>
                  <MetconCustomizerModal
                    isOpen={false}
                    onClose={vi.fn()}
                    onApply={vi.fn()}
                    currentMetcon={log}
                    initialDiagnostics={null}
                    initialGenerationOptionsSnapshot={snapshotA}
                    initialCurrentGenerationOptions={currentNonSharedOnlyDiff}
                  />
                </HeartRateProvider>
              </WorkoutProvider>
            </TabUiStateProvider>
          </ToastProvider>
        </ThemeProvider>
      );
      rerender(
        <ThemeProvider>
          <ToastProvider>
            <TabUiStateProvider>
              <WorkoutProvider>
                <HeartRateProvider>
                  <MetconCustomizerModal
                    isOpen={true}
                    onClose={vi.fn()}
                    onApply={vi.fn()}
                    currentMetcon={log}
                    initialDiagnostics={null}
                    initialGenerationOptionsSnapshot={snapshotA}
                    initialCurrentGenerationOptions={currentNonSharedOnlyDiff}
                  />
                </HeartRateProvider>
              </WorkoutProvider>
            </TabUiStateProvider>
          </ToastProvider>
        </ThemeProvider>
      );

      expect(
        screen.queryByTestId('customizer-metcon-stale-options-notice')
      ).not.toBeInTheDocument();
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
    function openWithDivergentDiagnostics(
      overrides?: Partial<GeneratedMetcon>,
      logOverrides?: Partial<MetconResultLog>
    ) {
      const gen = makeGeneratedProposal(overrides);
      const log: MetconResultLog = {
        ...makeMetconLogFromGen(gen),
        ...logOverrides
      };
      const diagnostics = extractMetconUiDiagnostics(gen)!;
      const snapshot = createMetconGenerationOptionsSnapshot({
        profileId: 'aerobic_endurance',
        intensity: 'controlled',
        userLevel: 'intermediate',
        durationFilter: 12,
        functionalCountFilter: 2,
        typeFilter: 'amrap',
        bodyweightOnlyFilter: false
      });
      const currentOptions = createMetconGenerationOptionsSnapshot({
        profileId: 'power_sprint',
        intensity: 'controlled',
        userLevel: 'intermediate',
        durationFilter: 12,
        functionalCountFilter: 2,
        typeFilter: 'amrap',
        bodyweightOnlyFilter: false
      });
      const onApply = vi.fn();
      renderWithProviders(
        <MetconCustomizerModal
          isOpen={true}
          onClose={vi.fn()}
          onApply={onApply}
          currentMetcon={log}
          initialDiagnostics={diagnostics}
          initialGenerationOptionsSnapshot={snapshot}
          initialCurrentGenerationOptions={currentOptions}
        />
      );
      expect(screen.getByTestId('customizer-metcon-profile-source')).toBeInTheDocument();
      expect(
        screen.getByTestId('customizer-metcon-stale-options-notice')
      ).toBeInTheDocument();
      return { gen, log, diagnostics, onApply };
    }

    it('preserva diagnostiche, D3 e generationMetadata su modifica titolo e su no-op (valori identici e focus/blur)', () => {
      const { gen, onApply } = openWithDivergentDiagnostics({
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
            repsOrDist: '400 metri'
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
      const titleInput = screen.getByDisplayValue('Proposta B3 Generata');
      fireEvent.focus(titleInput);
      fireEvent.change(titleInput, { target: { value: 'Nuovo Titolo B3' } });
      fireEvent.blur(titleInput);

      // Select protocollo stesso valore (no-op)
      fireEvent.change(screen.getByLabelText('Tipo di Circuito'), {
        target: { value: 'amrap' }
      });

      // Focus/blur senza cambio su durata, carico, calorie e distanza undefined (emette 0)
      const durationInput = screen.getByLabelText('Durata o Time Cap in minuti');
      fireEvent.focus(durationInput);
      fireEvent.blur(durationInput);

      const weightInput = screen.getByLabelText('Carico movimento 3');
      fireEvent.focus(weightInput);
      fireEvent.change(weightInput, { target: { value: '16' } });
      fireEvent.blur(weightInput);

      const calInput = screen.getByLabelText('Calorie o metri movimento 1');
      fireEvent.focus(calInput);
      fireEvent.change(calInput, { target: { value: '12' } });
      fireEvent.blur(calInput);

      const distInput = screen.getByLabelText('Calorie o metri movimento 2');
      fireEvent.focus(distInput);
      fireEvent.blur(distInput);

      // Nome e reps identici (no-op)
      const nameInput = screen.getByDisplayValue('Air bike');
      fireEvent.focus(nameInput);
      fireEvent.change(nameInput, { target: { value: 'Air bike' } });
      fireEvent.blur(nameInput);

      const repsInput = screen.getByDisplayValue('12 calorie');
      fireEvent.focus(repsInput);
      fireEvent.change(repsInput, { target: { value: '12 calorie' } });
      fireEvent.blur(repsInput);

      expect(screen.getByTestId('customizer-metcon-profile-source')).toBeInTheDocument();
      expect(
        screen.getByTestId('customizer-metcon-stale-options-notice')
      ).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /Applica alla Seduta/i }));
      expect(onApply).toHaveBeenCalledTimes(1);
      const applied = onApply.mock.calls[0][0] as MetconResultLog;
      expect(applied.title).toBe('Nuovo Titolo B3');
      expect(applied.generationMetadata).toEqual(gen.generationMetadata);
    });

    it.each([
      {
        label: 'cambio protocollo (type)',
        actOnUi: () =>
          fireEvent.change(screen.getByLabelText('Tipo di Circuito'), {
            target: { value: 'for_time' }
          })
      },
      {
        label: 'cambio durata (timeCapMin)',
        actOnUi: () => {
          const input = screen.getByLabelText('Durata o Time Cap in minuti');
          fireEvent.change(input, { target: { value: '15' } });
          fireEvent.blur(input);
        }
      },
      {
        label: 'aggiunta movimento',
        actOnUi: () =>
          fireEvent.click(
            screen.getByRole('button', { name: /Aggiungi Movimento al Metcon/i })
          )
      },
      {
        label: 'rimozione movimento',
        actOnUi: () =>
          fireEvent.click(
            screen.getByRole('button', { name: 'Rimuovi movimento 1' })
          )
      },
      {
        label: 'modifica nome movimento',
        actOnUi: () =>
          fireEvent.change(screen.getByDisplayValue('Push-up a terra'), {
            target: { value: 'Push-up su maniglie' }
          })
      },
      {
        label: 'modifica reps/target',
        actOnUi: () =>
          fireEvent.change(screen.getAllByDisplayValue('10 ripetizioni')[0], {
            target: { value: '15 ripetizioni' }
          })
      },
      {
        label: 'modifica peso movimento',
        actOnUi: () => {
          const input = screen.getByLabelText('Carico movimento 3');
          fireEvent.change(input, { target: { value: '24' } });
          fireEvent.blur(input);
        }
      },
      {
        label: 'modifica calorie movimento',
        actOnUi: () => {
          const input = screen.getByLabelText('Calorie o metri movimento 1');
          fireEvent.change(input, { target: { value: '18' } });
          fireEvent.blur(input);
        }
      }
    ])('invalida diagnostiche e D3 su: $label', ({ actOnUi }) => {
      openWithDivergentDiagnostics();
      actOnUi();
      expect(
        screen.queryByTestId('customizer-metcon-generation-diagnostics')
      ).not.toBeInTheDocument();
      expect(
        screen.queryByTestId('customizer-metcon-stale-options-notice')
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /Applica alla Seduta/i })
      ).toBeEnabled();
    });

    it('invalida diagnostiche su hasForTimeCap, targetRounds, tabataRounds, roundsCapRefRounds, distanceMeters e parametri EMOM (con no-op su emomMode già attivo)', () => {
      // 1. For Time: hasForTimeCap
      openWithDivergentDiagnostics({ type: 'for_time', timeCapSec: 0, targetRounds: 4 });
      fireEvent.click(screen.getByLabelText('Attiva Time Cap For Time'));
      expect(
        screen.queryByTestId('customizer-metcon-generation-diagnostics')
      ).not.toBeInTheDocument();
      cleanup();

      // 2. For Time: targetRounds
      openWithDivergentDiagnostics({ type: 'for_time', timeCapSec: 600, targetRounds: 4 });
      fireEvent.change(screen.getByLabelText('Numero giri target'), {
        target: { value: '5' }
      });
      expect(
        screen.queryByTestId('customizer-metcon-generation-diagnostics')
      ).not.toBeInTheDocument();
      cleanup();

      // 3. Tabata: tabataRounds
      openWithDivergentDiagnostics(undefined, {
        type: 'tabata',
        targetRounds: 8,
        timeCapSec: 240
      });
      fireEvent.change(screen.getByLabelText('Round Tabata'), {
        target: { value: '10' }
      });
      expect(
        screen.queryByTestId('customizer-metcon-generation-diagnostics')
      ).not.toBeInTheDocument();
      cleanup();

      // 4. Rounds Cap: roundsCapRefRounds
      openWithDivergentDiagnostics(undefined, {
        type: 'rounds_cap',
        targetRounds: 3,
        timeCapSec: 600
      });
      fireEvent.change(screen.getByLabelText('Giri riferimento Rounds Cap'), {
        target: { value: '4' }
      });
      expect(
        screen.queryByTestId('customizer-metcon-generation-diagnostics')
      ).not.toBeInTheDocument();
      cleanup();

      // 5. DistanceMeters
      openWithDivergentDiagnostics({
        allMovements: [
          {
            variantId: 'rowerg',
            name: 'Vogatore',
            repsOrDist: '250m',
            distanceMeters: 250
          }
        ]
      });
      fireEvent.change(screen.getByLabelText('Calorie o metri movimento 1'), {
        target: { value: '500' }
      });
      expect(
        screen.queryByTestId('customizer-metcon-generation-diagnostics')
      ).not.toBeInTheDocument();
      cleanup();

      // 6. EMOM: no-op su emomMode già attivo, poi cambio reale su emomMode
      openWithDivergentDiagnostics({
        type: 'emom',
        emomMode: 'alternating_station',
        emomIntervalSec: 60,
        targetRounds: 4
      });
      fireEvent.click(screen.getByRole('button', { name: /Alternating Station/i }));
      expect(screen.getByTestId('customizer-metcon-profile-source')).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText('Frazione Intervallo EMOM'), {
        target: { value: '60' }
      });
      expect(screen.getByTestId('customizer-metcon-profile-source')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /All Movements/i }));
      expect(
        screen.queryByTestId('customizer-metcon-generation-diagnostics')
      ).not.toBeInTheDocument();
      cleanup();

      // 7. EMOM: cambio emomIntervalSec
      openWithDivergentDiagnostics({
        type: 'emom',
        emomMode: 'alternating_station',
        emomIntervalSec: 60,
        targetRounds: 4
      });
      fireEvent.change(screen.getByLabelText('Frazione Intervallo EMOM'), {
        target: { value: '90' }
      });
      expect(
        screen.queryByTestId('customizer-metcon-generation-diagnostics')
      ).not.toBeInTheDocument();
    });
  });

  describe('E & F — Generazione, preset, WOD storico, proposalRevision e integrità MetconResultLog', () => {
    it('generazione riuscita aggiorna proposta/diagnostiche/snapshot, riallinea D3 e richiude i dettagli L3; generazione fallita conserva lo stato precedente', () => {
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

      const snapshot = createMetconGenerationOptionsSnapshot({
        profileId: 'aerobic_endurance',
        intensity: undefined,
        userLevel: 'intermediate',
        durationFilter: 12,
        functionalCountFilter: 2,
        typeFilter: 'amrap',
        bodyweightOnlyFilter: false
      });
      const currentDivergent = createMetconGenerationOptionsSnapshot({
        profileId: 'power_sprint',
        intensity: undefined,
        userLevel: 'intermediate',
        durationFilter: 12,
        functionalCountFilter: 2,
        typeFilter: 'amrap',
        bodyweightOnlyFilter: false
      });

      const spy = vi
        .spyOn(metconGeneratorModule, 'generateRandomMetcon')
        .mockReturnValueOnce(makeFailedProposal())
        .mockReturnValueOnce(nextGen);

      const onApply = vi.fn();
      renderWithProviders(
        <MetconCustomizerModal
          isOpen={true}
          onClose={vi.fn()}
          onApply={onApply}
          currentMetcon={makeMetconLogFromGen(initialGen)}
          initialDiagnostics={extractMetconUiDiagnostics(initialGen)}
          initialGenerationOptionsSnapshot={snapshot}
          initialCurrentGenerationOptions={currentDivergent}
        />
      );

      // Espandi dettagli L3 sulla proposta iniziale
      const detailsToggle = screen.getByTestId(
        'customizer-metcon-diagnostics-details-toggle'
      );
      fireEvent.click(detailsToggle);
      expect(detailsToggle).toHaveAttribute('aria-expanded', 'true');
      expect(
        screen.getByTestId('customizer-metcon-stale-options-notice')
      ).toBeInTheDocument();

      // 1. Generazione fallita: preserva proposta, diagnostiche, snapshot e D3 + mostra feedback errore
      fireEvent.click(screen.getByRole('button', { name: /Genera Casuale/i }));
      expect(spy).toHaveBeenCalledTimes(1);
      expect(screen.getByDisplayValue('Proposta Iniziale L3')).toBeInTheDocument();
      expect(screen.getByTestId('customizer-metcon-profile-source')).toBeInTheDocument();
      expect(
        screen.getByTestId('customizer-metcon-stale-options-notice')
      ).toBeInTheDocument();
      expect(screen.getByTestId('customizer-metcon-feedback')).toBeInTheDocument();
      expect(
        screen.getByTestId('customizer-metcon-diagnostics-details-toggle')
      ).toHaveAttribute('aria-expanded', 'true');

      // 2. Generazione riuscita: sostituisce proposta, aggiorna diagnostiche/snapshot, nasconde D3 e richiude L3
      fireEvent.click(screen.getByRole('button', { name: /Genera Casuale/i }));
      expect(spy).toHaveBeenCalledTimes(2);
      expect(screen.getByDisplayValue('Proposta Rigenerata L3')).toBeInTheDocument();
      expect(
        screen.queryByTestId('customizer-metcon-feedback')
      ).not.toBeInTheDocument();
      expect(
        screen.queryByTestId('customizer-metcon-stale-options-notice')
      ).not.toBeInTheDocument();
      expect(
        screen.getByTestId('customizer-metcon-diagnostics-details-toggle')
      ).toHaveAttribute('aria-expanded', 'false');

      // Integrità MetconResultLog: nessuna proprietà diagnostica/snapshot, metadati preservati
      fireEvent.click(screen.getByRole('button', { name: /Applica alla Seduta/i }));
      expect(onApply).toHaveBeenCalledTimes(1);
      const applied = onApply.mock.calls[0][0] as Record<string, unknown>;
      expect('diagnostics' in applied).toBe(false);
      expect('generationOptionsSnapshot' in applied).toBe(false);
      expect('currentGenerationOptions' in applied).toBe(false);
      expect('proposalRevision' in applied).toBe(false);
      expect(applied.generationMetadata).toEqual(nextGen.generationMetadata);
    });

    it('preset e WOD storico invalidano diagnostiche, D3 e generationMetadata', () => {
      const gen = makeGeneratedProposal();
      const snapshot = createMetconGenerationOptionsSnapshot({
        profileId: 'aerobic_endurance',
        intensity: undefined,
        userLevel: 'intermediate'
      });
      const divergent = createMetconGenerationOptionsSnapshot({
        profileId: 'power_sprint',
        intensity: undefined,
        userLevel: 'intermediate'
      });

      const onApply = vi.fn();
      const { unmount } = renderWithProviders(
        <MetconCustomizerModal
          isOpen={true}
          onClose={vi.fn()}
          onApply={onApply}
          currentMetcon={makeMetconLogFromGen(gen)}
          initialDiagnostics={extractMetconUiDiagnostics(gen)}
          initialGenerationOptionsSnapshot={snapshot}
          initialCurrentGenerationOptions={divergent}
        />
      );

      fireEvent.click(screen.getByRole('button', { name: /PDF Originale AMRAP 8'/i }));
      expect(
        screen.queryByTestId('customizer-metcon-generation-diagnostics')
      ).not.toBeInTheDocument();
      expect(
        screen.queryByTestId('customizer-metcon-stale-options-notice')
      ).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /Applica alla Seduta/i }));
      const presetLog = onApply.mock.calls[0][0] as Record<string, unknown>;
      expect('generationMetadata' in presetLog).toBe(false);
      expect('diagnostics' in presetLog).toBe(false);

      unmount();
      onApply.mockClear();

      renderWithProviders(
        <MetconCustomizerModal
          isOpen={true}
          onClose={vi.fn()}
          onApply={onApply}
          currentMetcon={makeMetconLogFromGen(gen)}
          initialDiagnostics={extractMetconUiDiagnostics(gen)}
          initialGenerationOptionsSnapshot={snapshot}
          initialCurrentGenerationOptions={divergent}
        />
      );

      fireEvent.click(screen.getByRole('button', { name: /^Carica WOD$/i }));
      expect(
        screen.queryByTestId('customizer-metcon-generation-diagnostics')
      ).not.toBeInTheDocument();
      expect(
        screen.queryByTestId('customizer-metcon-stale-options-notice')
      ).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /Applica alla Seduta/i }));
      const wodLog = onApply.mock.calls[0][0] as Record<string, unknown>;
      expect('generationMetadata' in wodLog).toBe(false);
      expect('diagnostics' in wodLog).toBe(false);
    });
  });

  describe('M.4.3.4-B3-F1 — Coerenza durationSec e invalidazione strutturale', () => {
    it('rileva variazioni del solo durationSec in hasStructuralMovementChange', () => {
      const base = {
        variantId: 'air_bike',
        name: 'Air bike',
        repsOrDist: '30 sec',
        prescriptionUnit: 'secondi' as const,
        durationSec: 30
      };
      expect(hasStructuralMovementChange(base, { ...base })).toBe(false);
      expect(hasStructuralMovementChange(base, { ...base, durationSec: 45 })).toBe(true);
      expect(hasStructuralMovementChange(base, { ...base, durationSec: undefined })).toBe(true);
      expect(hasStructuralMovementChange({ ...base, durationSec: undefined }, base)).toBe(true);
      expect(hasStructuralMovementChange(base, { ...base, durationSec: 0 })).toBe(true);
      expect(hasStructuralMovementChange(base, { ...base, durationSec: Number.NaN })).toBe(true);
    });

    it('riallinea 30 sec -> 45 sec, rimuove durationSec su 30 sec -> 15 rip e preserva i record legacy', () => {
      const gen = makeGeneratedProposal({ type: 'emom' });
      const timedLog: MetconResultLog = {
        ...makeMetconLogFromGen(gen),
        movements: [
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
        ]
      };

      const onApply = vi.fn();
      const { unmount } = renderWithProviders(
        <MetconCustomizerModal
          isOpen={true}
          onClose={vi.fn()}
          onApply={onApply}
          currentMetcon={timedLog}
          initialDiagnostics={extractMetconUiDiagnostics(gen)}
        />
      );

      expect(
        screen.getByTestId('customizer-metcon-generation-diagnostics')
      ).toBeInTheDocument();

      const targetInputs = screen.getAllByDisplayValue('30 sec');
      fireEvent.change(targetInputs[0], { target: { value: '45 sec' } });
      fireEvent.change(targetInputs[1], { target: { value: '45 sec' } });

      expect(
        screen.queryByTestId('customizer-metcon-generation-diagnostics')
      ).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /Applica alla Seduta/i }));
      const appliedAligned = onApply.mock.calls[0][0] as MetconResultLog;
      expect(appliedAligned.movements[0].repsOrDist).toBe('45 sec');
      expect(appliedAligned.movements[0].durationSec).toBe(45);
      expect(appliedAligned.movements[1].repsOrDist).toBe('45 sec');
      expect('durationSec' in appliedAligned.movements[1]).toBe(false);

      unmount();
      onApply.mockClear();

      renderWithProviders(
        <MetconCustomizerModal
          isOpen={true}
          onClose={vi.fn()}
          onApply={onApply}
          currentMetcon={timedLog}
          initialDiagnostics={extractMetconUiDiagnostics(gen)}
        />
      );

      const secondInputs = screen.getAllByDisplayValue('30 sec');
      fireEvent.change(secondInputs[0], { target: { value: '15 rip' } });
      expect(
        screen.queryByTestId('customizer-metcon-generation-diagnostics')
      ).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /Applica alla Seduta/i }));
      const appliedRemoved = onApply.mock.calls[0][0] as MetconResultLog;
      expect(appliedRemoved.movements[0].repsOrDist).toBe('15 rip');
      expect('durationSec' in appliedRemoved.movements[0]).toBe(false);
    });
  });
});
