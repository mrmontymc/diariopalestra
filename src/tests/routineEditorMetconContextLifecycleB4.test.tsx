// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  areRoutineMetconContextSnapshotsEqual,
  createRoutineMetconContextSnapshot,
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
