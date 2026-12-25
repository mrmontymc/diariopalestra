// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  areRoutineMetconContextSnapshotsEqual,
  createRoutineMetconContextSnapshot,
  hasStructuralMetconMovementChange,
  RoutineEditorModal
} from '../components/RoutineEditorModal';
import { HeartRateProvider } from '../context/HeartRateContext';
import { TabUiStateProvider } from '../context/TabUiStateContext';
import { ThemeProvider } from '../context/ThemeContext';
import { ToastProvider } from '../context/ToastContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { DEFAULT_WEEKLY_ROUTINES } from '../data/defaultProgram';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { STANDARD_PROGRAM_TEMPLATES } from '../data/programTemplates';
import type {
  ExerciseVariant,
  MetconUserInventory,
  WorkoutRoutine
} from '../types/workout';
import * as metconContextAnalyzerModule from '../utils/metconContextAnalyzer';
import * as metconGeneratorModule from '../utils/metconGenerator';
import { createMetconInventoryFromPreset } from '../utils/metconInventory';
import { writePersistedMetconInventory } from '../utils/metconInventoryStorage';
import { CONDITIONING_PROFILE_REGISTRY } from '../utils/metconProfiles';
import {
  createDefaultMetconUiOptions,
  METCON_STALE_OPTIONS_MESSAGE,
  type MetconGenerationUiOptions
} from '../utils/metconUiOptions';
import {
  createBackupExport,
  executeBackupRestore,
  validateAndParseBackup
} from '../utils/backupService';

interface ContextMutator {
  setPlayedVolleyballFriday: (played: boolean) => void;
  setMetconInventoryPreset: ReturnType<typeof useWorkout>['setMetconInventoryPreset'];
  resetMetconInventory: ReturnType<typeof useWorkout>['resetMetconInventory'];
  addVariant: ReturnType<typeof useWorkout>['addVariant'];
  archiveVariant: (id: string) => boolean;
  restoreVariant: (id: string) => boolean;
  getRoutineById: (id: string) => WorkoutRoutine | undefined;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function renderWithProviders(
  ui: React.ReactElement,
  onMutator?: (mutator: ContextMutator) => void
) {
  const Harness: React.FC = () => {
    const workout = useWorkout();
    if (onMutator) {
      onMutator({
        setPlayedVolleyballFriday: workout.setPlayedVolleyballFriday,
        setMetconInventoryPreset: workout.setMetconInventoryPreset,
        resetMetconInventory: workout.resetMetconInventory,
        addVariant: workout.addVariant,
        archiveVariant: workout.archiveVariant,
        restoreVariant: workout.restoreVariant,
        getRoutineById: id => workout.routines.find(r => r.id === id)
      });
    }
    return ui;
  };

  return render(
    <ThemeProvider>
      <ToastProvider>
        <TabUiStateProvider>
          <WorkoutProvider>
            <HeartRateProvider>
              <Harness />
            </HeartRateProvider>
          </WorkoutProvider>
        </TabUiStateProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}

function makeRoutineFixture(overrides?: Partial<WorkoutRoutine>): WorkoutRoutine {
  const base = DEFAULT_WEEKLY_ROUTINES[0];
  return {
    ...base,
    id: 'routine_b4_test',
    title: 'Scheda Test B4',
    subtitle: 'Focus Forza',
    orderCode: 'G1',
    description: 'Descrizione iniziale',
    rulesNotes: ['Nota iniziale'],
    isRestDay: false,
    superSets: base.superSets.map(s => ({
      ...s,
      primary: { ...s.primary },
      secondary: { ...s.secondary }
    })),
    standaloneExercises: [
      {
        id: 'standalone_b4_1',
        variantId: 'back_squat',
        label: 'Back Squat Bilanciere',
        targetSets: 4,
        targetReps: '5',
        targetRepsNum: 5,
        restBetweenSetsSec: 120,
        category: 'fondamentale'
      }
    ],
    cardio: {
      title: 'Vogatore Base',
      equipment: 'vogatore',
      durationMin: 15,
      distanceMeters: 3000,
      caloriesKcal: 150,
      description: 'Fondo aerobico'
    },
    metcon: undefined,
    ...overrides
  };
}

function makeCompleteGeneratedWithNullDiagnostics(
  overrides?: Partial<metconGeneratorModule.GeneratedMetcon>
): metconGeneratorModule.GeneratedMetcon {
  return {
    id: 'gen_null_diag',
    title: 'AMRAP Zero Diag',
    type: 'amrap',
    durationMin: 10,
    timeCapSec: 600,
    functionalMovements: [],
    allMovements: [
      {
        variantId: 'air_squat',
        name: 'Air Squat',
        repsOrDist: '15 ripetizioni',
        repsNum: 15
      }
    ],
    instructions: 'Esegui il maggior numero di giri in 10 minuti.',
    status: 'complete',
    ...overrides
  };
}

function makeFailedGeneration(
  status: metconGeneratorModule.GeneratedMetcon['status'] = 'insufficient_candidates'
): metconGeneratorModule.GeneratedMetcon {
  return {
    id: 'gen_failed',
    title: 'FAILED',
    type: 'amrap',
    durationMin: 10,
    timeCapSec: 600,
    functionalMovements: [],
    allMovements: [],
    instructions: '',
    status
  };
}

function expectStaleNoticeVisible(dialog: HTMLElement) {
  const notice = within(dialog).getByTestId('routine-metcon-stale-options-notice');
  expect(notice).toBeInTheDocument();
  expect(notice).toHaveAttribute('role', 'note');
  expect(notice).toHaveTextContent(METCON_STALE_OPTIONS_MESSAGE);
}

function expectStaleNoticeAbsent(dialog: HTMLElement) {
  expect(
    within(dialog).queryByTestId('routine-metcon-stale-options-notice')
  ).not.toBeInTheDocument();
}

describe('FASE M.4.3.3.7-B4 — RoutineEditor Context Snapshot & Lifecycle', () => {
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
        dispatchEvent: vi.fn()
      }))
    });
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    localStorage.clear();
    document.body.style.overflow = '';
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  describe('A. Contratto puro di snapshot e uguaglianza del contesto pianificato', () => {
    const baseVariants: ExerciseVariant[] = INITIAL_EXERCISE_VARIANTS.slice(0, 6);
    const baseInventory: MetconUserInventory = createMetconInventoryFromPreset('full_gym', 1000);
    const baseOptions: MetconGenerationUiOptions = createDefaultMetconUiOptions();

    it('esclude campi descrittivi/UI/timestamp ed è indipendente dai riferimenti e dall’ordine delle chiavi', () => {
      const r1 = makeRoutineFixture();
      const r2: WorkoutRoutine = {
        ...makeRoutineFixture(),
        id: 'other_id',
        title: 'Altro titolo',
        subtitle: 'Altro focus',
        dayKey: 'ven',
        dayLabel: 'Venerdì',
        orderCode: 'Z9',
        description: 'Descrizione diversa',
        rulesNotes: ['Nota diversa'],
        isRestDay: true,
        metcon: {
          id: 'mc_ignored',
          title: 'Metcon ignorato',
          type: 'amrap',
          durationSec: 600,
          timeCapSec: 600,
          instructions: 'Istruzioni diverse',
          movements: [{ name: 'Air Squat', repsOrDist: '15 ripetizioni' }]
        },
        superSets: r1.superSets.map(pair => ({
          secondary: {
            type: 'braccia',
            targetReps: '99-100',
            label: 'Etichetta diversa 2',
            targetRepsNum: pair.secondary.targetRepsNum,
            targetSets: pair.secondary.targetSets,
            variantId: pair.secondary.variantId
          },
          primary: {
            type: 'braccia',
            targetReps: '50',
            label: 'Etichetta diversa 1',
            targetSets: pair.primary.targetSets,
            targetRepsNum: pair.primary.targetRepsNum,
            variantId: pair.primary.variantId
          },
          restBetweenRoundsSec: 300,
          title: 'Titolo coppia diverso',
          code: 'Z',
          id: 'different_pair_id',
          targetRounds: pair.targetRounds
        })),
        standaloneExercises: r1.standaloneExercises!.map(b => ({
          category: 'braccia',
          restBetweenSetsSec: 240,
          targetReps: 'text only',
          label: 'Etichetta standalone diversa',
          id: 'different_standalone_id',
          targetRepsNum: b.targetRepsNum,
          targetSets: b.targetSets,
          variantId: b.variantId
        })),
        cardio: {
          description: 'Descrizione cardio diversa',
          title: 'Titolo cardio diverso',
          caloriesKcal: r1.cardio!.caloriesKcal,
          distanceMeters: r1.cardio!.distanceMeters,
          durationMin: r1.cardio!.durationMin,
          equipment: r1.cardio!.equipment
        }
      };

      const invWithOtherUpdatedAt: MetconUserInventory = {
        ...baseInventory,
        updatedAt: 999999,
        availableEquipment: baseInventory.availableEquipment
          ? [...baseInventory.availableEquipment].reverse()
          : null,
        availableEnvironment: baseInventory.availableEnvironment
          ? [...baseInventory.availableEnvironment].reverse()
          : null
      };

      const variantsReorderedAndRenamed = [...baseVariants]
        .reverse()
        .map(v => ({
          ...v,
          name: `${v.name} (Rinominato)`,
          notes: 'Nota diversa',
          progressionRule: 'Altra progressione',
          suggestedStepKg: 99,
          isDefaultInPdf: !v.isDefaultInPdf,
          archivedAt: 123456,
          metconMetadata: v.metconMetadata
            ? {
                ...v.metconMetadata,
                eligibilityNotes: 'Nota interna diversa',
                eligibilityRestrictions: v.metconMetadata.eligibilityRestrictions
                  ? [...v.metconMetadata.eligibilityRestrictions].reverse()
                  : undefined,
                allowedFormats: v.metconMetadata.allowedFormats
                  ? [...v.metconMetadata.allowedFormats].reverse()
                  : undefined,
                environmentRequirements: v.metconMetadata.environmentRequirements
                  ? [...v.metconMetadata.environmentRequirements].reverse()
                  : undefined
              }
            : undefined
        }));

      const s1 = createRoutineMetconContextSnapshot({
        routine: r1,
        genOptions: baseOptions,
        inventory: baseInventory,
        playedVolleyballFriday: false,
        variants: baseVariants
      });
      const s2 = createRoutineMetconContextSnapshot({
        routine: r2,
        genOptions: { ...baseOptions },
        inventory: invWithOtherUpdatedAt,
        playedVolleyballFriday: false,
        variants: variantsReorderedAndRenamed
      });

      expect(areRoutineMetconContextSnapshotsEqual(s1, s2)).toBe(true);
    });

    it('rileva divergenze semantiche su opzioni, inventario, pallavolo, blocchi, cardio e varianti', () => {
      const baseRoutine = makeRoutineFixture();
      const baseSnap = createRoutineMetconContextSnapshot({
        routine: baseRoutine,
        genOptions: baseOptions,
        inventory: baseInventory,
        playedVolleyballFriday: false,
        variants: baseVariants
      });

      const withOtherProfile = createRoutineMetconContextSnapshot({
        routine: baseRoutine,
        genOptions: { ...baseOptions, profileId: 'strength_endurance' },
        inventory: baseInventory,
        playedVolleyballFriday: false,
        variants: baseVariants
      });
      expect(areRoutineMetconContextSnapshotsEqual(baseSnap, withOtherProfile)).toBe(false);

      const withVolleyball = createRoutineMetconContextSnapshot({
        routine: baseRoutine,
        genOptions: baseOptions,
        inventory: baseInventory,
        playedVolleyballFriday: true,
        variants: baseVariants
      });
      expect(areRoutineMetconContextSnapshotsEqual(baseSnap, withVolleyball)).toBe(false);

      const withOtherInventory = createRoutineMetconContextSnapshot({
        routine: baseRoutine,
        genOptions: baseOptions,
        inventory: createMetconInventoryFromPreset('home_gym_essential', 1000),
        playedVolleyballFriday: false,
        variants: baseVariants
      });
      expect(areRoutineMetconContextSnapshotsEqual(baseSnap, withOtherInventory)).toBe(false);

      const withOtherRounds = createRoutineMetconContextSnapshot({
        routine: {
          ...baseRoutine,
          superSets: baseRoutine.superSets.map((p, idx) =>
            idx === 0 ? { ...p, targetRounds: p.targetRounds + 1 } : p
          )
        },
        genOptions: baseOptions,
        inventory: baseInventory,
        playedVolleyballFriday: false,
        variants: baseVariants
      });
      expect(areRoutineMetconContextSnapshotsEqual(baseSnap, withOtherRounds)).toBe(false);

      const withOtherStandalone = createRoutineMetconContextSnapshot({
        routine: {
          ...baseRoutine,
          standaloneExercises: [
            { ...baseRoutine.standaloneExercises![0], targetRepsNum: 8 }
          ]
        },
        genOptions: baseOptions,
        inventory: baseInventory,
        playedVolleyballFriday: false,
        variants: baseVariants
      });
      expect(areRoutineMetconContextSnapshotsEqual(baseSnap, withOtherStandalone)).toBe(false);

      const withOtherCardio = createRoutineMetconContextSnapshot({
        routine: {
          ...baseRoutine,
          cardio: { ...baseRoutine.cardio!, durationMin: 25 }
        },
        genOptions: baseOptions,
        inventory: baseInventory,
        playedVolleyballFriday: false,
        variants: baseVariants
      });
      expect(areRoutineMetconContextSnapshotsEqual(baseSnap, withOtherCardio)).toBe(false);

      const withArchivedVariant = createRoutineMetconContextSnapshot({
        routine: baseRoutine,
        genOptions: baseOptions,
        inventory: baseInventory,
        playedVolleyballFriday: false,
        variants: baseVariants.map((v, i) => (i === 0 ? { ...v, isArchived: true } : v))
      });
      expect(areRoutineMetconContextSnapshotsEqual(baseSnap, withArchivedVariant)).toBe(false);
    });

    it('distingue rigorosamente undefined, null, 0 e valori positivi e rispetta l’ordine dei blocchi', () => {
      const rUndefined = makeRoutineFixture({
        cardio: {
          title: 'Cardio',
          equipment: 'vogatore',
          durationMin: 15,
          distanceMeters: undefined,
          description: ''
        }
      });
      const rNull = makeRoutineFixture({
        cardio: {
          title: 'Cardio',
          equipment: 'vogatore',
          durationMin: 15,
          distanceMeters: null as unknown as number,
          description: ''
        }
      });
      const rZero = makeRoutineFixture({
        cardio: {
          title: 'Cardio',
          equipment: 'vogatore',
          durationMin: 15,
          distanceMeters: 0,
          description: ''
        }
      });
      const rNegZero = makeRoutineFixture({
        cardio: {
          title: 'Cardio',
          equipment: 'vogatore',
          durationMin: 15,
          distanceMeters: -0,
          description: ''
        }
      });

      const sUndef = createRoutineMetconContextSnapshot({
        routine: rUndefined,
        genOptions: baseOptions,
        inventory: baseInventory,
        playedVolleyballFriday: false,
        variants: baseVariants
      });
      const sNull = createRoutineMetconContextSnapshot({
        routine: rNull,
        genOptions: baseOptions,
        inventory: baseInventory,
        playedVolleyballFriday: false,
        variants: baseVariants
      });
      const sZero = createRoutineMetconContextSnapshot({
        routine: rZero,
        genOptions: baseOptions,
        inventory: baseInventory,
        playedVolleyballFriday: false,
        variants: baseVariants
      });
      const sNegZero = createRoutineMetconContextSnapshot({
        routine: rNegZero,
        genOptions: baseOptions,
        inventory: baseInventory,
        playedVolleyballFriday: false,
        variants: baseVariants
      });

      expect(areRoutineMetconContextSnapshotsEqual(sUndef, sNull)).toBe(false);
      expect(areRoutineMetconContextSnapshotsEqual(sUndef, sZero)).toBe(false);
      expect(areRoutineMetconContextSnapshotsEqual(sNull, sZero)).toBe(false);
      expect(areRoutineMetconContextSnapshotsEqual(sZero, sNegZero)).toBe(true);

      // Ordine array superSets significativo (rispecchia ordine di buildPlannedExercises)
      if (rUndefined.superSets.length >= 2) {
        const swapped = createRoutineMetconContextSnapshot({
          routine: {
            ...rUndefined,
            superSets: [rUndefined.superSets[1], rUndefined.superSets[0], ...rUndefined.superSets.slice(2)]
          },
          genOptions: baseOptions,
          inventory: baseInventory,
          playedVolleyballFriday: false,
          variants: baseVariants
        });
        expect(areRoutineMetconContextSnapshotsEqual(sUndef, swapped)).toBe(false);
      }
    });
  });

  describe('B. Ciclo di vita D3 nel RoutineEditorModal', () => {
    it('non mostra D3 su campi descrittivi o edit del Metcon, lo mostra con role="note" su cambi di contesto e lo rimuove al ripristino', () => {
      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
      const genSpy = vi.spyOn(metconGeneratorModule, 'generateRandomMetcon');
      let mutator!: ContextMutator;

      renderWithProviders(
        <RoutineEditorModal
          routine={makeRoutineFixture()}
          isOpen={true}
          onClose={vi.fn()}
        />,
        m => {
          mutator = m;
        }
      );

      const dialog = screen.getByRole('dialog', { name: /Scheda Test B4/i });

      // Genera in tab Metcon
      fireEvent.click(within(dialog).getByRole('button', { name: /Metcon \/ SEAL/i }));
      fireEvent.click(within(dialog).getByRole('button', { name: /Genera Metcon \(9-15'\)/i }));

      const generated = genSpy.mock.results[0]?.value as metconGeneratorModule.GeneratedMetcon;
      expect(within(dialog).getByTestId('routine-metcon-profile-source')).toBeInTheDocument();
      expectStaleNoticeAbsent(dialog);

      // Modifiche descrittive su Struttura NON devono attivare D3
      fireEvent.click(within(dialog).getByRole('button', { name: /Struttura/i }));
      fireEvent.change(within(dialog).getByDisplayValue('Scheda Test B4'), {
        target: { value: 'Scheda Rinominata' }
      });
      fireEvent.change(within(dialog).getByDisplayValue('Focus Forza'), {
        target: { value: 'Focus Altro' }
      });
      fireEvent.change(within(dialog).getByDisplayValue('G1'), {
        target: { value: 'G9' }
      });

      // Modifiche descrittive su Cardio NON devono attivare D3
      fireEvent.click(within(dialog).getByRole('button', { name: /Cardio & Info/i }));
      fireEvent.change(within(dialog).getByDisplayValue('Vogatore Base'), {
        target: { value: 'Vogatore Rinominato' }
      });
      fireEvent.change(within(dialog).getByDisplayValue('Fondo aerobico'), {
        target: { value: 'Descrizione cambiata' }
      });
      fireEvent.change(within(dialog).getByDisplayValue('Descrizione iniziale'), {
        target: { value: 'Nuova descrizione seduta' }
      });

      fireEvent.click(within(dialog).getByRole('button', { name: /Metcon \/ SEAL/i }));
      expectStaleNoticeAbsent(dialog);

      // Modifica del Metcon stesso NON è contesto -> niente D3
      fireEvent.change(within(dialog).getByDisplayValue(generated.title), {
        target: { value: 'Titolo Metcon modificato' }
      });
      expectStaleNoticeAbsent(dialog);

      // 1. Cambio opzione profilo -> D3 appare e diagnostica originale resta visibile
      fireEvent.change(within(dialog).getByLabelText('Profilo di condizionamento'), {
        target: { value: 'strength_endurance' }
      });
      expectStaleNoticeVisible(dialog);
      expect(within(dialog).getByTestId('routine-metcon-profile-source')).toBeInTheDocument();

      // Ripristino profilo -> D3 scompare
      fireEvent.change(within(dialog).getByLabelText('Profilo di condizionamento'), {
        target: { value: '' }
      });
      expectStaleNoticeAbsent(dialog);

      // 2. Cambio playedVolleyballFriday -> D3 appare; ripristino -> scompare
      act(() => {
        mutator.setPlayedVolleyballFriday(true);
      });
      expectStaleNoticeVisible(dialog);
      act(() => {
        mutator.setPlayedVolleyballFriday(false);
      });
      expectStaleNoticeAbsent(dialog);

      // 3. Cambio inventario semantico -> D3 appare; ripristino -> scompare
      act(() => {
        mutator.setMetconInventoryPreset('home_gym_essential');
      });
      expectStaleNoticeVisible(dialog);
      act(() => {
        mutator.setMetconInventoryPreset('full_gym');
      });
      expectStaleNoticeAbsent(dialog);

      // 4. Cambio attrezzatura cardio -> D3 appare; ripristino -> scompare
      fireEvent.click(within(dialog).getByRole('button', { name: /Cardio & Info/i }));
      const cardioSelect = within(dialog).getByDisplayValue('Vogatore') as HTMLSelectElement;
      fireEvent.change(cardioSelect, { target: { value: 'air_bike' } });
      fireEvent.click(within(dialog).getByRole('button', { name: /Metcon \/ SEAL/i }));
      expectStaleNoticeVisible(dialog);

      fireEvent.click(within(dialog).getByRole('button', { name: /Cardio & Info/i }));
      fireEvent.change(within(dialog).getByDisplayValue('Air Bike'), {
        target: { value: 'vogatore' }
      });
      fireEvent.click(within(dialog).getByRole('button', { name: /Metcon \/ SEAL/i }));
      expectStaleNoticeAbsent(dialog);
    });

    it('mostra D3 anche quando diagnostics === null se il contesto diverge dallo snapshot', () => {
      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
      const genSpy = vi
        .spyOn(metconGeneratorModule, 'generateRandomMetcon')
        .mockReturnValue(makeCompleteGeneratedWithNullDiagnostics());

      renderWithProviders(
        <RoutineEditorModal
          routine={makeRoutineFixture()}
          isOpen={true}
          onClose={vi.fn()}
        />
      );

      const dialog = screen.getByRole('dialog', { name: /Scheda Test B4/i });
      fireEvent.click(within(dialog).getByRole('button', { name: /Metcon \/ SEAL/i }));
      fireEvent.click(within(dialog).getByRole('button', { name: /Genera Metcon \(9-15'\)/i }));

      expect(genSpy).toHaveBeenCalledTimes(1);
      expect(
        within(dialog).queryByTestId('routine-metcon-generation-diagnostics')
      ).not.toBeInTheDocument();

      // Cambio intensità -> D3 appare anche senza altre diagnostiche
      fireEvent.change(within(dialog).getByLabelText('Intensità generatore'), {
        target: { value: 'challenging' }
      });
      expect(
        within(dialog).getByTestId('routine-metcon-generation-diagnostics')
      ).toBeInTheDocument();
      expectStaleNoticeVisible(dialog);
    });

    it('attiva D3 quando una variante referenziata archiviata viene ripristinata dalla scheda', () => {
      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
      let mutator!: ContextMutator;

      const Harness: React.FC = () => {
        const workout = useWorkout();
        const [customRoutine, setCustomRoutine] = React.useState<WorkoutRoutine | null>(null);
        mutator = {
          setPlayedVolleyballFriday: workout.setPlayedVolleyballFriday,
          setMetconInventoryPreset: workout.setMetconInventoryPreset,
          resetMetconInventory: workout.resetMetconInventory,
          addVariant: workout.addVariant,
          archiveVariant: workout.archiveVariant,
          restoreVariant: workout.restoreVariant,
          getRoutineById: id => workout.routines.find(r => r.id === id)
        };
        if (!customRoutine) {
          return (
            <button
              type="button"
              onClick={() => {
                const created = workout.addVariant({
                  name: 'Squat Custom B4',
                  parentPattern: 'squat',
                  category: 'fondamentale',
                  muscleGroup: 'gambe',
                  equipment: 'bilanciere',
                  defaultUnit: 'kg',
                  progressionRule: 'Lineare',
                  isDefaultInPdf: false
                });
                const archived = workout.archiveVariant(created.id);
                expect(archived).toBe(true);
                setCustomRoutine(
                  makeRoutineFixture({
                    standaloneExercises: [
                      {
                        id: 'standalone_custom_b4',
                        variantId: created.id,
                        label: created.name,
                        targetSets: 4,
                        targetReps: '5',
                        targetRepsNum: 5,
                        restBetweenSetsSec: 120,
                        category: 'fondamentale'
                      }
                    ]
                  })
                );
              }}
            >
              Prepara routine con variante archiviata
            </button>
          );
        }
        return (
          <RoutineEditorModal
            routine={customRoutine}
            isOpen={true}
            onClose={vi.fn()}
          />
        );
      };

      render(
        <ThemeProvider>
          <ToastProvider>
            <TabUiStateProvider>
              <WorkoutProvider>
                <HeartRateProvider>
                  <Harness />
                </HeartRateProvider>
              </WorkoutProvider>
            </TabUiStateProvider>
          </ToastProvider>
        </ThemeProvider>
      );

      fireEvent.click(
        screen.getByRole('button', { name: 'Prepara routine con variante archiviata' })
      );
      expect(mutator).toBeDefined();

      const dialog = screen.getByRole('dialog', { name: /Scheda Test B4/i });
      fireEvent.click(within(dialog).getByRole('button', { name: /Metcon \/ SEAL/i }));
      fireEvent.click(within(dialog).getByRole('button', { name: /Genera Metcon \(9-15'\)/i }));
      expectStaleNoticeAbsent(dialog);

      // Ripristina la variante custom archiviata direttamente nella tab Struttura
      fireEvent.click(within(dialog).getByRole('button', { name: /Struttura/i }));
      fireEvent.click(within(dialog).getByRole('button', { name: /Ripristina/i }));

      fireEvent.click(within(dialog).getByRole('button', { name: /Metcon \/ SEAL/i }));
      expectStaleNoticeVisible(dialog);
    });
  });

  describe('C. Generazione riuscita, fallimento e azzeramento manuale', () => {
    it('su successo aggiorna snapshot/revision (chiude L3) e rimuove D3; su errore preserva proposta, diagnostica, L3 e D3', () => {
      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
      const genSpy = vi.spyOn(metconGeneratorModule, 'generateRandomMetcon');

      renderWithProviders(
        <RoutineEditorModal
          routine={makeRoutineFixture()}
          isOpen={true}
          onClose={vi.fn()}
        />
      );

      const dialog = screen.getByRole('dialog', { name: /Scheda Test B4/i });
      fireEvent.click(within(dialog).getByRole('button', { name: /Metcon \/ SEAL/i }));
      fireEvent.change(within(dialog).getByLabelText('Profilo di condizionamento'), {
        target: { value: 'strength_endurance' }
      });
      fireEvent.click(within(dialog).getByRole('button', { name: /Genera Metcon \(9-15'\)/i }));

      const firstRes = genSpy.mock.results[0]?.value as metconGeneratorModule.GeneratedMetcon;
      expect(firstRes.status).toBe('complete');

      // Apri pannello L3
      const l3Toggle = within(dialog).getByTestId('routine-metcon-diagnostics-details-toggle');
      fireEvent.click(l3Toggle);
      expect(l3Toggle).toHaveAttribute('aria-expanded', 'true');

      // Modifica opzione -> D3 attivo, L3 ancora aperto
      fireEvent.change(within(dialog).getByLabelText('Livello utente generatore'), {
        target: { value: 'advanced' }
      });
      expectStaleNoticeVisible(dialog);
      expect(l3Toggle).toHaveAttribute('aria-expanded', 'true');

      // Fallimento generazione -> preserva proposta, diagnostica, D3 e stato L3
      genSpy.mockReturnValueOnce(makeFailedGeneration('insufficient_candidates'));
      fireEvent.click(within(dialog).getByRole('button', { name: /Genera Metcon \(9-15'\)/i }));

      expect(within(dialog).getByTestId('routine-metcon-feedback')).toBeInTheDocument();
      expect(within(dialog).getByDisplayValue(firstRes.title)).toBeInTheDocument();
      expect(within(dialog).getByTestId('routine-metcon-profile-source')).toHaveTextContent(
        CONDITIONING_PROFILE_REGISTRY.strength_endurance.label
      );
      expectStaleNoticeVisible(dialog);
      expect(
        within(dialog).getByTestId('routine-metcon-diagnostics-details-toggle')
      ).toHaveAttribute('aria-expanded', 'true');

      // Successo rigenerazione -> chiude L3, rimuove D3 e rimuove errore
      fireEvent.click(within(dialog).getByRole('button', { name: /Genera Metcon \(9-15'\)/i }));
      expect(within(dialog).queryByTestId('routine-metcon-feedback')).not.toBeInTheDocument();
      expectStaleNoticeAbsent(dialog);
      expect(
        within(dialog).getByTestId('routine-metcon-diagnostics-details-toggle')
      ).toHaveAttribute('aria-expanded', 'false');

      // Caricamento WOD SEAL -> azzera diagnostica e snapshot
      fireEvent.change(within(dialog).getByLabelText('Intensità generatore'), {
        target: { value: 'peak' }
      });
      expectStaleNoticeVisible(dialog);
      fireEvent.click(within(dialog).getByRole('button', { name: 'Carica' }));
      expect(
        within(dialog).queryByTestId('routine-metcon-generation-diagnostics')
      ).not.toBeInTheDocument();
    });
  });

  describe('D. Caricamento Format Standard (tpl.metcon assente vs presente)', () => {
    it('senza tpl.metcon preserva prev.metcon e diagnostica, ricalcolando D3 sul nuovo contesto', () => {
      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
      const tplWithoutMetcon = STANDARD_PROGRAM_TEMPLATES.find(t => !t.metcon);
      expect(tplWithoutMetcon).toBeDefined();

      const genSpy = vi.spyOn(metconGeneratorModule, 'generateRandomMetcon');

      renderWithProviders(
        <RoutineEditorModal
          routine={makeRoutineFixture()}
          isOpen={true}
          onClose={vi.fn()}
        />
      );

      const dialog = screen.getByRole('dialog', { name: /Scheda Test B4/i });
      fireEvent.click(within(dialog).getByRole('button', { name: /Metcon \/ SEAL/i }));
      fireEvent.change(within(dialog).getByLabelText('Profilo di condizionamento'), {
        target: { value: 'strength_endurance' }
      });
      fireEvent.click(within(dialog).getByRole('button', { name: /Genera Metcon \(9-15'\)/i }));

      const generated = genSpy.mock.results[0]?.value as metconGeneratorModule.GeneratedMetcon;
      expectStaleNoticeAbsent(dialog);

      // Carica template senza metcon -> esercizi cambiano, prev.metcon e diagnostica preservati
      fireEvent.click(within(dialog).getByRole('button', { name: /Struttura/i }));
      fireEvent.click(within(dialog).getByRole('button', { name: /Carica Format Standard/i }));
      fireEvent.click(within(dialog).getByRole('button', { name: new RegExp(escapeRegExp(tplWithoutMetcon!.name)) }));

      fireEvent.click(within(dialog).getByRole('button', { name: /Metcon \/ SEAL/i }));
      expect(within(dialog).getByDisplayValue(generated.title)).toBeInTheDocument();
      expect(within(dialog).getByTestId('routine-metcon-profile-source')).toHaveTextContent(
        CONDITIONING_PROFILE_REGISTRY.strength_endurance.label
      );
      expectStaleNoticeVisible(dialog);
    });

    it('senza tpl.metcon e con diagnostics === null preserva prev.metcon e mostra D3 sul nuovo contesto', () => {
      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
      const tplWithoutMetcon = STANDARD_PROGRAM_TEMPLATES.find(t => !t.metcon);
      expect(tplWithoutMetcon).toBeDefined();

      vi.spyOn(metconGeneratorModule, 'generateRandomMetcon').mockReturnValue(
        makeCompleteGeneratedWithNullDiagnostics()
      );

      renderWithProviders(
        <RoutineEditorModal
          routine={makeRoutineFixture()}
          isOpen={true}
          onClose={vi.fn()}
        />
      );

      const dialog = screen.getByRole('dialog', { name: /Scheda Test B4/i });
      fireEvent.click(within(dialog).getByRole('button', { name: /Metcon \/ SEAL/i }));
      fireEvent.click(within(dialog).getByRole('button', { name: /Genera Metcon \(9-15'\)/i }));
      expect(
        within(dialog).queryByTestId('routine-metcon-generation-diagnostics')
      ).not.toBeInTheDocument();

      fireEvent.click(within(dialog).getByRole('button', { name: /Struttura/i }));
      fireEvent.click(within(dialog).getByRole('button', { name: /Carica Format Standard/i }));
      fireEvent.click(within(dialog).getByRole('button', { name: new RegExp(escapeRegExp(tplWithoutMetcon!.name)) }));

      fireEvent.click(within(dialog).getByRole('button', { name: /Metcon \/ SEAL/i }));
      expect(within(dialog).getByDisplayValue('AMRAP Zero Diag')).toBeInTheDocument();
      expectStaleNoticeVisible(dialog);
    });

    it('con tpl.metcon sostituisce la proposta, azzera diagnostica e snapshot e non mostra D3 né diagnostiche inventate', () => {
      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
      const tplWithMetcon = STANDARD_PROGRAM_TEMPLATES.find(t => Boolean(t.metcon));
      expect(tplWithMetcon).toBeDefined();

      renderWithProviders(
        <RoutineEditorModal
          routine={makeRoutineFixture()}
          isOpen={true}
          onClose={vi.fn()}
        />
      );

      const dialog = screen.getByRole('dialog', { name: /Scheda Test B4/i });
      fireEvent.click(within(dialog).getByRole('button', { name: /Metcon \/ SEAL/i }));
      fireEvent.change(within(dialog).getByLabelText('Profilo di condizionamento'), {
        target: { value: 'strength_endurance' }
      });
      fireEvent.click(within(dialog).getByRole('button', { name: /Genera Metcon \(9-15'\)/i }));
      expect(within(dialog).getByTestId('routine-metcon-profile-source')).toBeInTheDocument();

      // Carica template con metcon
      fireEvent.click(within(dialog).getByRole('button', { name: /Struttura/i }));
      fireEvent.click(within(dialog).getByRole('button', { name: /Carica Format Standard/i }));
      fireEvent.click(within(dialog).getByRole('button', { name: new RegExp(tplWithMetcon!.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }));

      fireEvent.click(within(dialog).getByRole('button', { name: /Metcon \/ SEAL/i }));
      expect(within(dialog).getByDisplayValue(tplWithMetcon!.metcon!.title)).toBeInTheDocument();
      expect(
        within(dialog).queryByTestId('routine-metcon-generation-diagnostics')
      ).not.toBeInTheDocument();
      expectStaleNoticeAbsent(dialog);
    });
  });

  describe('E. Integrità della persistenza e separazione pianificato/eseguito', () => {
    it('non persiste diagnostica/snapshot/revision in WorkoutRoutine.metcon e mantiene mode="planned"', () => {
      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
      const analyzeSpy = vi.spyOn(metconContextAnalyzerModule, 'analyzeMetconContext');
      const routine = DEFAULT_WEEKLY_ROUTINES[0];
      let mutator!: ContextMutator;

      renderWithProviders(
        <RoutineEditorModal
          routine={routine}
          isOpen={true}
          onClose={vi.fn()}
        />,
        m => {
          mutator = m;
        }
      );

      const dialog = screen.getByRole('dialog', { name: new RegExp(escapeRegExp(routine.title), 'i') });
      fireEvent.click(within(dialog).getByRole('button', { name: /Metcon \/ SEAL/i }));
      fireEvent.click(within(dialog).getByRole('button', { name: /Genera Metcon \(9-15'\)/i }));

      expect(analyzeSpy).toHaveBeenCalledTimes(1);
      const passedInput = analyzeSpy.mock.calls[0]?.[0];
      expect(passedInput?.mode).toBe('planned');
      if (passedInput?.mode === 'planned') {
        expect(passedInput.routine.metcon).toBeUndefined();
      }

      // Attiva D3 e salva
      fireEvent.change(within(dialog).getByLabelText('Intensità generatore'), {
        target: { value: 'peak' }
      });
      expectStaleNoticeVisible(dialog);

      fireEvent.click(within(dialog).getByRole('button', { name: /Salva Modifiche/i }));

      const saved = mutator.getRoutineById(routine.id);
      expect(saved).toBeDefined();
      expect(saved?.metcon).toBeDefined();

      const routineKeys = Object.keys(saved as unknown as Record<string, unknown>);
      const metconKeys = Object.keys(saved!.metcon as unknown as Record<string, unknown>);
      for (const forbidden of [
        'diagnostics',
        'metconUiDiagnostics',
        'contextSnapshot',
        'metconContextSnapshot',
        'proposalRevision',
        'hasStaleGenerationOptions'
      ]) {
        expect(routineKeys).not.toContain(forbidden);
        expect(metconKeys).not.toContain(forbidden);
      }
    });
  });
});

describe('FASE M.4.3.3.7-B6 — RoutineEditor Structural Invalidation (D1)', () => {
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
        dispatchEvent: vi.fn()
      }))
    });
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    localStorage.clear();
    document.body.style.overflow = '';
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  function makeCompleteGeneratedForType(
    type: 'amrap' | 'for_time' | 'rounds_cap' | 'emom' | 'tabata',
    overrides?: Partial<metconGeneratorModule.GeneratedMetcon>
  ): metconGeneratorModule.GeneratedMetcon {
    return {
      id: `gen_b6_${type}`,
      title: `Proposta ${type.toUpperCase()}`,
      type: type as metconGeneratorModule.MetconSupportedGeneratorFormat,
      durationMin: type === 'tabata' ? 4 : 10,
      timeCapSec: type === 'tabata' ? 240 : 600,
      targetRounds:
        type === 'tabata' ? 8 : type === 'emom' ? 5 : undefined,
      emomIntervalSec: type === 'emom' ? 60 : undefined,
      emomMode: type === 'emom' ? 'alternating_station' : undefined,
      functionalMovements: [],
      allMovements: [
        {
          variantId: 'goblet_squat_pausa',
          name: 'Goblet squat con KB',
          repsOrDist: '10 ripetizioni (16kg)',
          repsNum: 10,
          weightKg: 16
        },
        {
          variantId: 'air_bike',
          name: 'Air bike (Echo / Assault Bike)',
          repsOrDist: '12 calorie',
          caloriesKcal: 12
        }
      ],
      instructions: 'Istruzioni originali della proposta.',
      status: 'complete',
      profileId: 'strength_endurance',
      profileSource: 'explicit_user',
      reasons: ['Dettaglio L3 di test per verifica revisione'],
      ...overrides
    };
  }

  function setupRoutineWithGeneratedMetcon(
    generated: metconGeneratorModule.GeneratedMetcon,
    onMutator?: (mutator: ContextMutator) => void
  ) {
    writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
    vi.spyOn(metconGeneratorModule, 'generateRandomMetcon').mockReturnValue(generated);

    renderWithProviders(
      <RoutineEditorModal
        routine={makeRoutineFixture()}
        isOpen={true}
        onClose={vi.fn()}
      />,
      onMutator
    );

    const dialog = screen.getByRole('dialog', { name: /Scheda Test B4/i });
    fireEvent.click(within(dialog).getByRole('button', { name: /Metcon \/ SEAL/i }));
    fireEvent.change(within(dialog).getByLabelText('Profilo di condizionamento'), {
      target: { value: 'strength_endurance' }
    });
    fireEvent.click(within(dialog).getByRole('button', { name: /Genera Metcon \(9-15'\)/i }));

    expect(
      within(dialog).getByTestId('routine-metcon-generation-diagnostics')
    ).toBeInTheDocument();

    // Attiva anche D3 prima della modifica manuale per verificare azzeramento snapshot + diagnostica
    fireEvent.change(within(dialog).getByLabelText('Intensità generatore'), {
      target: { value: 'peak' }
    });
    expectStaleNoticeVisible(dialog);

    return dialog;
  }

  function expectDiagnosticsAndSnapshotInvalidated(dialog: HTMLElement) {
    expect(
      within(dialog).queryByTestId('routine-metcon-generation-diagnostics')
    ).not.toBeInTheDocument();
    expectStaleNoticeAbsent(dialog);

    // Ulteriore cambio opzione di generazione NON deve riattivare D3 (snapshot azzerato)
    fireEvent.change(within(dialog).getByLabelText('Livello utente generatore'), {
      target: { value: 'advanced' }
    });
    expectStaleNoticeAbsent(dialog);
    expect(
      within(dialog).queryByTestId('routine-metcon-generation-diagnostics')
    ).not.toBeInTheDocument();
  }

  describe('A. Invalidazione per modifiche strutturali al METCON', () => {
    it('invalida diagnostiche e snapshot quando cambia il protocollo (Tipo Metcon scheda)', () => {
      const dialog = setupRoutineWithGeneratedMetcon(makeCompleteGeneratedForType('amrap'));

      fireEvent.change(within(dialog).getByLabelText('Tipo Metcon scheda'), {
        target: { value: 'for_time' }
      });

      expectDiagnosticsAndSnapshotInvalidated(dialog);
      expect(within(dialog).getByLabelText('Tipo Metcon scheda')).toHaveValue('for_time');
    });

    it('invalida diagnostiche e snapshot su cambio durata AMRAP e finestra/giri Rounds Cap', () => {
      const dialogAmrap = setupRoutineWithGeneratedMetcon(makeCompleteGeneratedForType('amrap'));
      const amrapInput = within(dialogAmrap).getByLabelText('Durata AMRAP minuti scheda');
      fireEvent.change(amrapInput, { target: { value: '14' } });
      fireEvent.blur(amrapInput);
      expectDiagnosticsAndSnapshotInvalidated(dialogAmrap);
      expect(amrapInput).toHaveValue('14');
      cleanup();

      const dialogCap = setupRoutineWithGeneratedMetcon(makeCompleteGeneratedForType('rounds_cap'));
      const capWindowInput = within(dialogCap).getByLabelText('Finestra Rounds Cap minuti scheda');
      fireEvent.change(capWindowInput, { target: { value: '12' } });
      fireEvent.blur(capWindowInput);
      expectDiagnosticsAndSnapshotInvalidated(dialogCap);
      expect(capWindowInput).toHaveValue('12');
      cleanup();

      const dialogCapRef = setupRoutineWithGeneratedMetcon(
        makeCompleteGeneratedForType('rounds_cap')
      );
      const refRoundsInput = within(dialogCapRef).getByLabelText(
        'Giri riferimento Rounds Cap scheda'
      );
      fireEvent.change(refRoundsInput, { target: { value: '4' } });
      fireEvent.blur(refRoundsInput);
      expectDiagnosticsAndSnapshotInvalidated(dialogCapRef);
      expect(refRoundsInput).toHaveValue('4');
    });

    it('invalida diagnostiche e snapshot su attivazione/cambio Cap e giri target For Time', () => {
      const dialogCapToggle = setupRoutineWithGeneratedMetcon(
        makeCompleteGeneratedForType('for_time', { timeCapSec: undefined, durationMin: 0 })
      );
      fireEvent.click(within(dialogCapToggle).getByLabelText('Attiva Cap For Time scheda'));
      expectDiagnosticsAndSnapshotInvalidated(dialogCapToggle);
      expect(within(dialogCapToggle).getByLabelText('Cap For Time minuti scheda')).toHaveValue('10');
      cleanup();

      const dialogCapMin = setupRoutineWithGeneratedMetcon(
        makeCompleteGeneratedForType('for_time', { timeCapSec: 600 })
      );
      const capMinInput = within(dialogCapMin).getByLabelText('Cap For Time minuti scheda');
      fireEvent.change(capMinInput, { target: { value: '15' } });
      fireEvent.blur(capMinInput);
      expectDiagnosticsAndSnapshotInvalidated(dialogCapMin);
      expect(capMinInput).toHaveValue('15');
      cleanup();

      const dialogRounds = setupRoutineWithGeneratedMetcon(
        makeCompleteGeneratedForType('for_time', { targetRounds: 3 })
      );
      const ftRoundsInput = within(dialogRounds).getByLabelText('Giri Target For Time scheda');
      fireEvent.change(ftRoundsInput, { target: { value: '5' } });
      fireEvent.blur(ftRoundsInput);
      expectDiagnosticsAndSnapshotInvalidated(dialogRounds);
      expect(ftRoundsInput).toHaveValue('5');
    });

    it('invalida diagnostiche e snapshot su cambio parametri EMOM e Tabata', () => {
      const dialogEmomInt = setupRoutineWithGeneratedMetcon(makeCompleteGeneratedForType('emom'));
      fireEvent.change(within(dialogEmomInt).getByLabelText('Intervallo EMOM scheda'), {
        target: { value: '45' }
      });
      expectDiagnosticsAndSnapshotInvalidated(dialogEmomInt);
      expect(within(dialogEmomInt).getByLabelText('Intervallo EMOM scheda')).toHaveValue('45');
      cleanup();

      const dialogEmomRounds = setupRoutineWithGeneratedMetcon(
        makeCompleteGeneratedForType('emom')
      );
      const emomRoundsInput = within(dialogEmomRounds).getByLabelText('Giri Target EMOM scheda');
      fireEvent.change(emomRoundsInput, { target: { value: '8' } });
      fireEvent.blur(emomRoundsInput);
      expectDiagnosticsAndSnapshotInvalidated(dialogEmomRounds);
      expect(emomRoundsInput).toHaveValue('8');
      cleanup();

      const dialogTabata = setupRoutineWithGeneratedMetcon(makeCompleteGeneratedForType('tabata'));
      const tabataInput = within(dialogTabata).getByLabelText('Round Tabata scheda');
      fireEvent.change(tabataInput, { target: { value: '10' } });
      fireEvent.blur(tabataInput);
      expectDiagnosticsAndSnapshotInvalidated(dialogTabata);
      expect(tabataInput).toHaveValue('10');
      expect(within(dialogTabata).getByText('5 min')).toBeInTheDocument();
    });

    it('invalida diagnostiche e snapshot su aggiunta, rimozione e modifica movimenti', () => {
      const dialogAdd = setupRoutineWithGeneratedMetcon(makeCompleteGeneratedForType('amrap'));
      fireEvent.click(within(dialogAdd).getByRole('button', { name: /Aggiungi/i }));
      expectDiagnosticsAndSnapshotInvalidated(dialogAdd);
      expect(within(dialogAdd).getByText('Movimenti (3)')).toBeInTheDocument();
      cleanup();

      const dialogRemove = setupRoutineWithGeneratedMetcon(makeCompleteGeneratedForType('amrap'));
      fireEvent.click(within(dialogRemove).getByLabelText('Rimuovi movimento 1'));
      expectDiagnosticsAndSnapshotInvalidated(dialogRemove);
      expect(within(dialogRemove).getByText('Movimenti (1)')).toBeInTheDocument();
      cleanup();

      const dialogName = setupRoutineWithGeneratedMetcon(makeCompleteGeneratedForType('amrap'));
      fireEvent.change(within(dialogName).getByDisplayValue('Goblet squat con KB'), {
        target: { value: 'Front Squat' }
      });
      expectDiagnosticsAndSnapshotInvalidated(dialogName);
      expect(within(dialogName).getByDisplayValue('Front Squat')).toBeInTheDocument();
      cleanup();

      const dialogReps = setupRoutineWithGeneratedMetcon(makeCompleteGeneratedForType('amrap'));
      fireEvent.change(within(dialogReps).getByDisplayValue('10 ripetizioni (16kg)'), {
        target: { value: '15 ripetizioni' }
      });
      expectDiagnosticsAndSnapshotInvalidated(dialogReps);
      expect(within(dialogReps).getByDisplayValue('15 ripetizioni')).toBeInTheDocument();
      cleanup();

      const dialogWeight = setupRoutineWithGeneratedMetcon(makeCompleteGeneratedForType('amrap'));
      const zeroInputsWeight = within(dialogWeight).getAllByPlaceholderText('0');
      fireEvent.change(zeroInputsWeight[0], { target: { value: '24' } });
      fireEvent.blur(zeroInputsWeight[0]);
      expectDiagnosticsAndSnapshotInvalidated(dialogWeight);
      expect(zeroInputsWeight[0]).toHaveValue('24');
      cleanup();

      const dialogCal = setupRoutineWithGeneratedMetcon(makeCompleteGeneratedForType('amrap'));
      const zeroInputsCal = within(dialogCal).getAllByPlaceholderText('0');
      fireEvent.change(zeroInputsCal[3], { target: { value: '18' } });
      fireEvent.blur(zeroInputsCal[3]);
      expectDiagnosticsAndSnapshotInvalidated(dialogCal);
      expect(zeroInputsCal[3]).toHaveValue('18');
    });

    it('azzera lo snapshot anche quando diagnostics era null ma D3 era attivo', () => {
      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
      vi.spyOn(metconGeneratorModule, 'generateRandomMetcon').mockReturnValue(
        makeCompleteGeneratedWithNullDiagnostics()
      );

      renderWithProviders(
        <RoutineEditorModal
          routine={makeRoutineFixture()}
          isOpen={true}
          onClose={vi.fn()}
        />
      );

      const dialog = screen.getByRole('dialog', { name: /Scheda Test B4/i });
      fireEvent.click(within(dialog).getByRole('button', { name: /Metcon \/ SEAL/i }));
      fireEvent.click(within(dialog).getByRole('button', { name: /Genera Metcon \(9-15'\)/i }));

      fireEvent.change(within(dialog).getByLabelText('Intensità generatore'), {
        target: { value: 'peak' }
      });
      expectStaleNoticeVisible(dialog);

      const amrapInput = within(dialog).getByLabelText('Durata AMRAP minuti scheda');
      fireEvent.change(amrapInput, { target: { value: '12' } });
      fireEvent.blur(amrapInput);

      expectDiagnosticsAndSnapshotInvalidated(dialog);
      expect(amrapInput).toHaveValue('12');
    });
  });

  describe('B. Preservazione delle modifiche manuali', () => {
    it('mantiene le modifiche manuali al METCON senza rigenerazione né rollback e le salva correttamente', () => {
      const routine = DEFAULT_WEEKLY_ROUTINES[0];
      let mutator!: ContextMutator;

      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
      const genSpy = vi
        .spyOn(metconGeneratorModule, 'generateRandomMetcon')
        .mockReturnValue(makeCompleteGeneratedForType('amrap'));

      renderWithProviders(
        <RoutineEditorModal
          routine={routine}
          isOpen={true}
          onClose={vi.fn()}
        />,
        m => {
          mutator = m;
        }
      );

      const dialog = screen.getByRole('dialog', {
        name: new RegExp(escapeRegExp(routine.title), 'i')
      });
      fireEvent.click(within(dialog).getByRole('button', { name: /Metcon \/ SEAL/i }));
      fireEvent.click(within(dialog).getByRole('button', { name: /Genera Metcon \(9-15'\)/i }));
      expect(genSpy).toHaveBeenCalledTimes(1);

      fireEvent.change(within(dialog).getByLabelText('Tipo Metcon scheda'), {
        target: { value: 'for_time' }
      });
      fireEvent.click(within(dialog).getByLabelText('Attiva Cap For Time scheda'));
      const capMin = within(dialog).getByLabelText('Cap For Time minuti scheda');
      fireEvent.change(capMin, { target: { value: '16' } });
      fireEvent.blur(capMin);
      const ftRounds = within(dialog).getByLabelText('Giri Target For Time scheda');
      fireEvent.change(ftRounds, { target: { value: '4' } });
      fireEvent.blur(ftRounds);
      fireEvent.click(within(dialog).getByRole('button', { name: /Aggiungi/i }));

      expect(genSpy).toHaveBeenCalledTimes(1);
      expect(
        within(dialog).queryByTestId('routine-metcon-generation-diagnostics')
      ).not.toBeInTheDocument();

      fireEvent.click(within(dialog).getByRole('button', { name: /Salva Modifiche/i }));

      const saved = mutator.getRoutineById(routine.id);
      expect(saved?.metcon?.type).toBe('for_time');
      expect(saved?.metcon?.timeCapSec).toBe(960);
      expect(saved?.metcon?.targetRounds).toBe(4);
      expect(saved?.metcon?.movements).toHaveLength(3);
      expect(saved?.metcon?.movements[2]?.name).toBe('Nuovo esercizio circuito');
    });
  });

  describe('C. Preservazione su modifiche non strutturali e no-op', () => {
    it('preserva diagnostiche, snapshot/D3 e L3 aperto quando cambiano solo titolo, istruzioni o si verificano no-op/blur invariati', () => {
      const dialog = setupRoutineWithGeneratedMetcon(makeCompleteGeneratedForType('amrap'));

      // Apri L3 prima delle operazioni non strutturali / no-op
      const l3Toggle = within(dialog).getByTestId('routine-metcon-diagnostics-details-toggle');
      fireEvent.click(l3Toggle);
      expect(l3Toggle).toHaveAttribute('aria-expanded', 'true');

      // 1. Modifiche non strutturali: titolo e istruzioni
      fireEvent.change(within(dialog).getByDisplayValue('Proposta AMRAP'), {
        target: { value: 'Titolo Custom Routine' }
      });
      fireEvent.change(
        within(dialog).getByDisplayValue('Istruzioni originali della proposta.'),
        { target: { value: 'Note personali ritmo moderato.' } }
      );

      expect(within(dialog).getByTestId('routine-metcon-profile-source')).toBeInTheDocument();
      expectStaleNoticeVisible(dialog);
      expect(l3Toggle).toHaveAttribute('aria-expanded', 'true');

      // 2. No-op select (stesso tipo)
      fireEvent.change(within(dialog).getByLabelText('Tipo Metcon scheda'), {
        target: { value: 'amrap' }
      });
      expect(within(dialog).getByTestId('routine-metcon-profile-source')).toBeInTheDocument();
      expectStaleNoticeVisible(dialog);
      expect(l3Toggle).toHaveAttribute('aria-expanded', 'true');

      // 3. Focus/blur no-op su durata AMRAP, Kg (anche con reps "(16kg)") e Cal
      const amrapInput = within(dialog).getByLabelText('Durata AMRAP minuti scheda');
      fireEvent.focus(amrapInput);
      fireEvent.blur(amrapInput);

      const zeroInputs = within(dialog).getAllByPlaceholderText('0');
      fireEvent.focus(zeroInputs[0]); // 16kg su Goblet squat
      fireEvent.blur(zeroInputs[0]);
      fireEvent.focus(zeroInputs[1]); // cal vuoto su Goblet squat
      fireEvent.blur(zeroInputs[1]);
      fireEvent.focus(zeroInputs[2]); // kg vuoto su Air bike
      fireEvent.blur(zeroInputs[2]);
      fireEvent.focus(zeroInputs[3]); // 12 cal su Air bike
      fireEvent.blur(zeroInputs[3]);

      // Testo repsOrDist "(16kg)" non deve essere alterato dal blur no-op
      expect(within(dialog).getByDisplayValue('10 ripetizioni (16kg)')).toBeInTheDocument();

      // 4. No-op su nome e reps movimento identici
      fireEvent.change(within(dialog).getByDisplayValue('Goblet squat con KB'), {
        target: { value: 'Goblet squat con KB' }
      });
      fireEvent.change(within(dialog).getByDisplayValue('10 ripetizioni (16kg)'), {
        target: { value: '10 ripetizioni (16kg)' }
      });

      expect(within(dialog).getByTestId('routine-metcon-profile-source')).toBeInTheDocument();
      expectStaleNoticeVisible(dialog);
      expect(
        within(dialog).getByTestId('routine-metcon-diagnostics-details-toggle')
      ).toHaveAttribute('aria-expanded', 'true');
    });

    it('non invalida al focus/blur su For Time con targetRounds undefined, Rounds Cap, EMOM e Tabata', () => {
      const dialogFt = setupRoutineWithGeneratedMetcon(
        makeCompleteGeneratedForType('for_time', { targetRounds: undefined, timeCapSec: 600 })
      );
      const ftCap = within(dialogFt).getByLabelText('Cap For Time minuti scheda');
      const ftRounds = within(dialogFt).getByLabelText('Giri Target For Time scheda');
      fireEvent.focus(ftCap);
      fireEvent.blur(ftCap);
      fireEvent.focus(ftRounds);
      fireEvent.blur(ftRounds);
      expect(within(dialogFt).getByTestId('routine-metcon-profile-source')).toBeInTheDocument();
      expectStaleNoticeVisible(dialogFt);
      cleanup();

      const dialogEmom = setupRoutineWithGeneratedMetcon(makeCompleteGeneratedForType('emom'));
      fireEvent.change(within(dialogEmom).getByLabelText('Intervallo EMOM scheda'), {
        target: { value: '60' }
      });
      const emomRounds = within(dialogEmom).getByLabelText('Giri Target EMOM scheda');
      fireEvent.focus(emomRounds);
      fireEvent.blur(emomRounds);
      expect(within(dialogEmom).getByTestId('routine-metcon-profile-source')).toBeInTheDocument();
      expectStaleNoticeVisible(dialogEmom);
      cleanup();

      const dialogTabata = setupRoutineWithGeneratedMetcon(makeCompleteGeneratedForType('tabata'));
      const tabataRounds = within(dialogTabata).getByLabelText('Round Tabata scheda');
      fireEvent.focus(tabataRounds);
      fireEvent.blur(tabataRounds);
      expect(within(dialogTabata).getByTestId('routine-metcon-profile-source')).toBeInTheDocument();
      expectStaleNoticeVisible(dialogTabata);
      cleanup();

      const dialogRc = setupRoutineWithGeneratedMetcon(makeCompleteGeneratedForType('rounds_cap'));
      const rcWindow = within(dialogRc).getByLabelText('Finestra Rounds Cap minuti scheda');
      const rcRef = within(dialogRc).getByLabelText('Giri riferimento Rounds Cap scheda');
      fireEvent.focus(rcWindow);
      fireEvent.blur(rcWindow);
      fireEvent.focus(rcRef);
      fireEvent.blur(rcRef);
      expect(within(dialogRc).getByTestId('routine-metcon-profile-source')).toBeInTheDocument();
      expectStaleNoticeVisible(dialogRc);
    });
  });

  describe('D. Coerenza revisione e L3 dopo invalidazione e nuova generazione', () => {
    it('chiude e smonta L3 su invalidazione strutturale e mantiene L3 chiuso alla generazione successiva', () => {
      const dialog = setupRoutineWithGeneratedMetcon(makeCompleteGeneratedForType('amrap'));

      const l3Toggle = within(dialog).getByTestId('routine-metcon-diagnostics-details-toggle');
      fireEvent.click(l3Toggle);
      expect(l3Toggle).toHaveAttribute('aria-expanded', 'true');

      // Modifica strutturale effettiva -> chiude/smonta diagnostica e L3
      fireEvent.click(within(dialog).getByRole('button', { name: /Aggiungi/i }));
      expect(
        within(dialog).queryByTestId('routine-metcon-generation-diagnostics')
      ).not.toBeInTheDocument();
      expect(
        within(dialog).queryByTestId('routine-metcon-diagnostics-details-toggle')
      ).not.toBeInTheDocument();
      expectStaleNoticeAbsent(dialog);

      // Nuova generazione -> diagnostiche presenti, D3 assente, L3 inizialmente chiuso
      fireEvent.click(within(dialog).getByRole('button', { name: /Genera Metcon \(9-15'\)/i }));
      expectStaleNoticeAbsent(dialog);
      expect(
        within(dialog).getByTestId('routine-metcon-diagnostics-details-toggle')
      ).toHaveAttribute('aria-expanded', 'false');
    });
  });

  describe('E. Integrità persistente dopo invalidazione D1', () => {
    it('non scrive metadati UI/diagnostiche/snapshot nella routine salvata dopo modifica manuale', () => {
      const routine = DEFAULT_WEEKLY_ROUTINES[0];
      let mutator!: ContextMutator;

      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
      vi.spyOn(metconGeneratorModule, 'generateRandomMetcon').mockReturnValue(
        makeCompleteGeneratedForType('amrap')
      );
      renderWithProviders(
        <RoutineEditorModal
          routine={routine}
          isOpen={true}
          onClose={vi.fn()}
        />,
        m => {
          mutator = m;
        }
      );
      const realDialog = screen.getByRole('dialog', {
        name: new RegExp(escapeRegExp(routine.title), 'i')
      });
      fireEvent.click(within(realDialog).getByRole('button', { name: /Metcon \/ SEAL/i }));
      fireEvent.click(within(realDialog).getByRole('button', { name: /Genera Metcon \(9-15'\)/i }));
      fireEvent.change(within(realDialog).getByLabelText('Tipo Metcon scheda'), {
        target: { value: 'emom' }
      });
      fireEvent.click(within(realDialog).getByRole('button', { name: /Salva Modifiche/i }));

      const saved = mutator.getRoutineById(routine.id);
      expect(saved?.metcon?.type).toBe('emom');
      const routineKeys = Object.keys(saved as unknown as Record<string, unknown>);
      const metconKeys = Object.keys(saved!.metcon as unknown as Record<string, unknown>);
      for (const forbidden of [
        'diagnostics',
        'metconUiDiagnostics',
        'contextSnapshot',
        'metconContextSnapshot',
        'proposalRevision',
        'hasStaleGenerationOptions'
      ]) {
        expect(routineKeys).not.toContain(forbidden);
        expect(metconKeys).not.toContain(forbidden);
      }
    });
  });

  describe('F. M.4.3.4-B3-F1 — Coerenza durationSec e invalidazione D1', () => {
    const makeTimedGeneratedEmom = (): metconGeneratorModule.GeneratedMetcon => ({
      ...makeCompleteGeneratedForType('emom'),
      cardioMovement: {
        variantId: 'vogatore_metcon',
        name: 'Vogatore Concept2 (RowErg)',
        repsOrDist: '30 sec',
        prescriptionUnit: 'secondi',
        durationSec: 30
      },
      functionalMovements: [
        {
          variantId: 'air_squat',
          name: 'Air squat',
          repsOrDist: '15 ripetizioni',
          prescriptionUnit: 'ripetizioni',
          repsNum: 15
        }
      ],
      allMovements: [
        {
          variantId: 'vogatore_metcon',
          name: 'Vogatore Concept2 (RowErg)',
          repsOrDist: '30 sec',
          prescriptionUnit: 'secondi',
          durationSec: 30
        },
        {
          variantId: 'air_squat',
          name: 'Air squat',
          repsOrDist: '15 ripetizioni',
          prescriptionUnit: 'ripetizioni',
          repsNum: 15
        }
      ]
    });

    it('rileva modifiche del solo durationSec in hasStructuralMetconMovementChange senza normalizzare valori invalidi', () => {
      const base = {
        variantId: 'vogatore_metcon',
        name: 'Vogatore Concept2 (RowErg)',
        repsOrDist: '30 sec',
        prescriptionUnit: 'secondi' as const,
        durationSec: 30
      };
      expect(hasStructuralMetconMovementChange(base, { ...base })).toBe(false);
      expect(hasStructuralMetconMovementChange(base, { ...base, durationSec: 45 })).toBe(true);
      expect(hasStructuralMetconMovementChange(base, { ...base, durationSec: undefined })).toBe(
        true
      );
      expect(
        hasStructuralMetconMovementChange({ ...base, durationSec: undefined }, base)
      ).toBe(true);
      expect(hasStructuralMetconMovementChange(base, { ...base, durationSec: 0 })).toBe(true);
      expect(hasStructuralMetconMovementChange(base, { ...base, durationSec: Number.NaN })).toBe(
        true
      );
    });

    it('riallinea durationSec su 30 sec -> 45 sec, invalida D1, salva e supera export/validate/restore backup', () => {
      const routine = DEFAULT_WEEKLY_ROUTINES[0];
      let mutator!: ContextMutator;

      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
      vi.spyOn(metconGeneratorModule, 'generateRandomMetcon').mockReturnValue(
        makeTimedGeneratedEmom()
      );
      renderWithProviders(
        <RoutineEditorModal routine={routine} isOpen={true} onClose={vi.fn()} />,
        m => {
          mutator = m;
        }
      );

      const dialog = screen.getByRole('dialog', {
        name: new RegExp(escapeRegExp(routine.title), 'i')
      });
      fireEvent.click(within(dialog).getByRole('button', { name: /Metcon \/ SEAL/i }));
      fireEvent.click(within(dialog).getByRole('button', { name: /Genera Metcon \(9-15'\)/i }));
      expect(
        within(dialog).getByTestId('routine-metcon-generation-diagnostics')
      ).toBeInTheDocument();

      const targetInput = within(dialog).getByDisplayValue('30 sec');
      fireEvent.change(targetInput, { target: { value: '45 sec' } });

      expect(
        within(dialog).queryByTestId('routine-metcon-generation-diagnostics')
      ).not.toBeInTheDocument();

      fireEvent.click(within(dialog).getByRole('button', { name: /Salva Modifiche/i }));
      const saved = mutator.getRoutineById(routine.id)!;
      expect(saved.metcon!.movements[0].repsOrDist).toBe('45 sec');
      expect(saved.metcon!.movements[0].durationSec).toBe(45);
      expect('durationSec' in saved.metcon!.movements[1]).toBe(false);

      const exported = createBackupExport({
        routines: [saved],
        variants: INITIAL_EXERCISE_VARIANTS,
        variantWeights: {},
        sessionLogs: [],
        activeSession: null,
        userProfile: { gender: 'uomo', weightKg: 75, heightCm: 178, age: 32 },
        preferences: { uiTheme: 'dark', playedVolleyballFriday: false, prsResetAt: null },
        progressions: { activeProgression: null }
      });
      expect(exported.ok).toBe(true);
      if (!exported.ok) return;

      const parsed = validateAndParseBackup(exported.json, {
        userProfile: { gender: 'uomo', weightKg: 75, heightCm: 178, age: 32 },
        uiTheme: 'dark',
        playedVolleyballFriday: false,
        prsResetAt: null
      });
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;
      expect(parsed.payload.backup.data.routines[0].metcon!.movements[0].durationSec).toBe(45);

      const mem = new Map<string, string>();
      const restored = executeBackupRestore(parsed.payload, {
        getItem: k => mem.get(k) ?? null,
        setItem: (k, v) => {
          mem.set(k, v);
        },
        removeItem: k => {
          mem.delete(k);
        }
      });
      expect(restored.ok).toBe(true);
    });

    it('rimuove durationSec su 30 sec -> 15 rip, invalida D1, salva e supera export/validate/restore backup', () => {
      const routine = DEFAULT_WEEKLY_ROUTINES[0];
      let mutator!: ContextMutator;

      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
      vi.spyOn(metconGeneratorModule, 'generateRandomMetcon').mockReturnValue(
        makeTimedGeneratedEmom()
      );
      renderWithProviders(
        <RoutineEditorModal routine={routine} isOpen={true} onClose={vi.fn()} />,
        m => {
          mutator = m;
        }
      );

      const dialog = screen.getByRole('dialog', {
        name: new RegExp(escapeRegExp(routine.title), 'i')
      });
      fireEvent.click(within(dialog).getByRole('button', { name: /Metcon \/ SEAL/i }));
      fireEvent.click(within(dialog).getByRole('button', { name: /Genera Metcon \(9-15'\)/i }));
      expect(
        within(dialog).getByTestId('routine-metcon-generation-diagnostics')
      ).toBeInTheDocument();

      const targetInput = within(dialog).getByDisplayValue('30 sec');
      fireEvent.change(targetInput, { target: { value: '15 rip' } });

      expect(
        within(dialog).queryByTestId('routine-metcon-generation-diagnostics')
      ).not.toBeInTheDocument();

      fireEvent.click(within(dialog).getByRole('button', { name: /Salva Modifiche/i }));
      const saved = mutator.getRoutineById(routine.id)!;
      expect(saved.metcon!.movements[0].repsOrDist).toBe('15 rip');
      expect('durationSec' in saved.metcon!.movements[0]).toBe(false);

      const exported = createBackupExport({
        routines: [saved],
        variants: INITIAL_EXERCISE_VARIANTS,
        variantWeights: {},
        sessionLogs: [],
        activeSession: null,
        userProfile: { gender: 'uomo', weightKg: 75, heightCm: 178, age: 32 },
        preferences: { uiTheme: 'dark', playedVolleyballFriday: false, prsResetAt: null },
        progressions: { activeProgression: null }
      });
      expect(exported.ok).toBe(true);
      if (!exported.ok) return;

      const parsed = validateAndParseBackup(exported.json, {
        userProfile: { gender: 'uomo', weightKg: 75, heightCm: 178, age: 32 },
        uiTheme: 'dark',
        playedVolleyballFriday: false,
        prsResetAt: null
      });
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;
      expect('durationSec' in parsed.payload.backup.data.routines[0].metcon!.movements[0]).toBe(
        false
      );
    });

    it('non aggiunge durationSec modificando un movimento legacy privo di durationSec', () => {
      const legacyRoutine: WorkoutRoutine = {
        ...DEFAULT_WEEKLY_ROUTINES[0],
        metcon: {
          id: 'mc_legacy_edit',
          title: 'EMOM Legacy',
          type: 'emom',
          durationSec: 360,
          timeCapSec: 360,
          targetRounds: 6,
          emomIntervalSec: 60,
          instructions: 'Legacy',
          movements: [
            {
              variantId: 'plank_isometrico',
              name: 'Plank',
              repsOrDist: '30 sec',
              prescriptionUnit: 'secondi'
            }
          ]
        }
      };
      let mutator!: ContextMutator;
      renderWithProviders(
        <RoutineEditorModal routine={legacyRoutine} isOpen={true} onClose={vi.fn()} />,
        m => {
          mutator = m;
        }
      );

      const dialog = screen.getByRole('dialog', {
        name: new RegExp(escapeRegExp(legacyRoutine.title), 'i')
      });
      fireEvent.click(within(dialog).getByRole('button', { name: /Metcon \/ SEAL/i }));
      fireEvent.change(within(dialog).getByDisplayValue('30 sec'), {
        target: { value: '45 sec' }
      });
      fireEvent.click(within(dialog).getByRole('button', { name: /Salva Modifiche/i }));

      const saved = mutator.getRoutineById(legacyRoutine.id)!;
      expect(saved.metcon!.movements[0].repsOrDist).toBe('45 sec');
      expect('durationSec' in saved.metcon!.movements[0]).toBe(false);
    });
  });
});

