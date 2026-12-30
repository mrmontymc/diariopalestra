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

function expectStaleNoticeVisible(ws: HTMLElement, prefix: 'workspace' | 'workspace-editor' = 'workspace') {
  const notice = within(ws).getByTestId(`${prefix}-stale-options-notice`);
  expect(notice).toBeInTheDocument();
  expect(notice).toHaveAttribute('role', 'note');
  expect(notice).toHaveTextContent(METCON_STALE_OPTIONS_MESSAGE);
}

function expectStaleNoticeAbsent(ws: HTMLElement, prefix: 'workspace' | 'workspace-editor' = 'workspace') {
  expect(
    within(ws).queryByTestId(`${prefix}-stale-options-notice`)
  ).not.toBeInTheDocument();
}

function openMetconWorkspaceFromRoutineDialog(dialog: HTMLElement, hasExisting = false): HTMLElement {
  fireEvent.click(within(dialog).getByRole('button', { name: /Metcon \/ SEAL/i }));
  fireEvent.click(
    within(dialog).getByTestId(
      hasExisting ? 'routine-edit-metcon-workspace' : 'routine-open-metcon-workspace'
    )
  );
  return screen.getByRole('dialog', { name: 'Metcon della Scheda' });
}

function ensureAdvancedOptionsOpen(ws: HTMLElement) {
  const toggle = within(ws).queryByRole('button', { name: /Opzioni avanzate/i });
  if (toggle && toggle.getAttribute('aria-expanded') !== 'true') {
    fireEvent.click(toggle);
  }
}

function pickFirstMovementInWorkspace(ws: HTMLElement): string {
  fireEvent.click(within(ws).getByTestId('workspace-editor-add-movement'));
  const pickerDialog = screen.getByRole('dialog', { name: /Aggiungi esercizio al Metcon/i });
  const firstExerciseBtn = within(pickerDialog)
    .getAllByRole('button')
    .find(b => /Squat|Push|Burpee|Panca|Trazioni|Rematore/i.test(b.textContent || ''));
  expect(firstExerciseBtn).toBeDefined();
  fireEvent.click(firstExerciseBtn!);
  return firstExerciseBtn!.textContent?.trim() || '';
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
      const ws = openMetconWorkspaceFromRoutineDialog(dialog);

      // Genera in tab Genera del workspace
      fireEvent.click(within(ws).getByRole('button', { name: /^Genera proposta$/i }));

      const generated = genSpy.mock.results[0]?.value as metconGeneratorModule.GeneratedMetcon;
      expect(within(ws).getByTestId('workspace-profile-source')).toBeInTheDocument();
      expectStaleNoticeAbsent(ws);

      // Modifiche descrittive su Struttura NON devono attivare D3
      fireEvent.click(within(dialog).getByRole('button', { name: /Struttura/i, hidden: true }));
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
      fireEvent.click(within(dialog).getByRole('button', { name: /Cardio & Info/i, hidden: true }));
      fireEvent.change(within(dialog).getByDisplayValue('Vogatore Base'), {
        target: { value: 'Vogatore Rinominato' }
      });
      fireEvent.change(within(dialog).getByDisplayValue('Fondo aerobico'), {
        target: { value: 'Descrizione cambiata' }
      });
      fireEvent.change(within(dialog).getByDisplayValue('Descrizione iniziale'), {
        target: { value: 'Nuova descrizione seduta' }
      });

      expectStaleNoticeAbsent(ws);

      // Modifica non strutturale del Metcon (titolo) in Crea / Modifica NON è contesto -> niente D3
      fireEvent.click(within(ws).getByRole('tab', { name: /Crea \/ Modifica/i }));
      fireEvent.change(within(ws).getByDisplayValue(generated.title), {
        target: { value: 'Titolo Metcon modificato' }
      });
      expectStaleNoticeAbsent(ws, 'workspace-editor');

      // Torna su Genera per testare opzioni e contesto
      fireEvent.click(within(ws).getByRole('tab', { name: /Genera/i }));
      ensureAdvancedOptionsOpen(ws);

      // 1. Cambio opzione profilo -> D3 appare e diagnostica originale resta visibile
      fireEvent.change(within(ws).getByLabelText('Profilo di condizionamento'), {
        target: { value: 'strength_endurance' }
      });
      expectStaleNoticeVisible(ws);
      expect(within(ws).getByTestId('workspace-profile-source')).toBeInTheDocument();

      // Ripristino profilo -> D3 scompare
      fireEvent.change(within(ws).getByLabelText('Profilo di condizionamento'), {
        target: { value: '' }
      });
      expectStaleNoticeAbsent(ws);

      // 2. Cambio playedVolleyballFriday -> D3 appare; ripristino -> scompare
      act(() => {
        mutator.setPlayedVolleyballFriday(true);
      });
      expectStaleNoticeVisible(ws);
      act(() => {
        mutator.setPlayedVolleyballFriday(false);
      });
      expectStaleNoticeAbsent(ws);

      // 3. Cambio inventario semantico -> D3 appare; ripristino -> scompare
      act(() => {
        mutator.setMetconInventoryPreset('home_gym_essential');
      });
      expectStaleNoticeVisible(ws);
      act(() => {
        mutator.setMetconInventoryPreset('full_gym');
      });
      expectStaleNoticeAbsent(ws);

      // 4. Cambio attrezzatura cardio -> D3 appare; ripristino -> scompare
      fireEvent.change(within(dialog).getByDisplayValue('Vogatore'), {
        target: { value: 'air_bike' }
      });
      expectStaleNoticeVisible(ws);

      fireEvent.change(within(dialog).getByDisplayValue('Air Bike'), {
        target: { value: 'vogatore' }
      });
      expectStaleNoticeAbsent(ws);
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
      const ws = openMetconWorkspaceFromRoutineDialog(dialog);
      fireEvent.click(within(ws).getByRole('button', { name: /^Genera proposta$/i }));

      expect(genSpy).toHaveBeenCalledTimes(1);
      expect(
        within(ws).queryByTestId('workspace-generation-diagnostics')
      ).not.toBeInTheDocument();

      // Cambio intensità -> D3 appare anche senza altre diagnostiche
      ensureAdvancedOptionsOpen(ws);
      fireEvent.change(within(ws).getByLabelText('Intensità generatore'), {
        target: { value: 'challenging' }
      });
      expect(
        within(ws).getByTestId('workspace-generation-diagnostics')
      ).toBeInTheDocument();
      expectStaleNoticeVisible(ws);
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
      const ws = openMetconWorkspaceFromRoutineDialog(dialog);
      fireEvent.click(within(ws).getByRole('button', { name: /^Genera proposta$/i }));
      expectStaleNoticeAbsent(ws);

      // Ripristina la variante custom archiviata direttamente nella tab Struttura
      fireEvent.click(within(dialog).getByRole('button', { name: /Struttura/i, hidden: true }));
      fireEvent.click(within(dialog).getByRole('button', { name: /Ripristina/i, hidden: true }));

      expectStaleNoticeVisible(ws);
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
      const ws = openMetconWorkspaceFromRoutineDialog(dialog);
      ensureAdvancedOptionsOpen(ws);
      fireEvent.change(within(ws).getByLabelText('Profilo di condizionamento'), {
        target: { value: 'strength_endurance' }
      });
      fireEvent.click(within(ws).getByRole('button', { name: /^Genera proposta$/i }));

      const firstRes = genSpy.mock.results[0]?.value as metconGeneratorModule.GeneratedMetcon;
      expect(firstRes.status).toBe('complete');

      // Apri pannello L3
      const l3Toggle = within(ws).getByTestId('workspace-diagnostics-details-toggle');
      fireEvent.click(l3Toggle);
      expect(l3Toggle).toHaveAttribute('aria-expanded', 'true');

      // Modifica opzione -> D3 attivo, L3 ancora aperto
      fireEvent.change(within(ws).getByLabelText('Livello utente generatore'), {
        target: { value: 'advanced' }
      });
      expectStaleNoticeVisible(ws);
      expect(l3Toggle).toHaveAttribute('aria-expanded', 'true');

      // Fallimento generazione -> preserva proposta, diagnostica, D3 e stato L3
      genSpy.mockReturnValueOnce(makeFailedGeneration('insufficient_candidates'));
      fireEvent.click(within(ws).getByRole('button', { name: /^Rigenera proposta$/i }));

      expect(within(ws).getByTestId('workspace-generation-error')).toBeInTheDocument();
      expect(within(ws).getByTestId('workspace-proposal-card')).toHaveTextContent(firstRes.title);
      expect(within(ws).getByTestId('workspace-profile-source')).toHaveTextContent(
        CONDITIONING_PROFILE_REGISTRY.strength_endurance.label
      );
      expectStaleNoticeVisible(ws);
      expect(
        within(ws).getByTestId('workspace-diagnostics-details-toggle')
      ).toHaveAttribute('aria-expanded', 'true');

      // Successo rigenerazione -> chiude L3, rimuove D3 e rimuove errore
      fireEvent.click(within(ws).getByRole('button', { name: /^Rigenera proposta$/i }));
      expect(within(ws).queryByTestId('workspace-generation-error')).not.toBeInTheDocument();
      expectStaleNoticeAbsent(ws);
      expect(
        within(ws).getByTestId('workspace-diagnostics-details-toggle')
      ).toHaveAttribute('aria-expanded', 'false');

      // Caricamento WOD da Catalogo WOD -> azzera diagnostica e snapshot
      fireEvent.change(within(ws).getByLabelText('Intensità generatore'), {
        target: { value: 'peak' }
      });
      expectStaleNoticeVisible(ws);
      fireEvent.click(within(ws).getByRole('tab', { name: /Catalogo WOD/i }));
      const firstCard = within(ws)
        .getByTestId('workspace-catalog-list')
        .querySelector('[data-testid^="catalog-wod-card-"]')!;
      fireEvent.click(firstCard);
      fireEvent.click(within(ws).getByRole('button', { name: /Usa questo WOD/i }));
      expect(
        within(ws).queryByTestId('workspace-generation-diagnostics')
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
      const ws = openMetconWorkspaceFromRoutineDialog(dialog);
      ensureAdvancedOptionsOpen(ws);
      fireEvent.change(within(ws).getByLabelText('Profilo di condizionamento'), {
        target: { value: 'strength_endurance' }
      });
      fireEvent.click(within(ws).getByRole('button', { name: /^Genera proposta$/i }));

      const generated = genSpy.mock.results[0]?.value as metconGeneratorModule.GeneratedMetcon;
      expectStaleNoticeAbsent(ws);

      // Carica template senza metcon -> esercizi cambiano, bozza e diagnostica preservati, D3 attivo sul nuovo contesto
      fireEvent.click(within(dialog).getByRole('button', { name: /Struttura/i, hidden: true }));
      fireEvent.click(
        within(dialog).getByRole('button', { name: /Carica Format Standard/i, hidden: true })
      );
      fireEvent.click(
        within(dialog).getByRole('button', {
          name: new RegExp(escapeRegExp(tplWithoutMetcon!.name)),
          hidden: true
        })
      );

      expect(within(ws).getByTestId('workspace-proposal-card')).toHaveTextContent(generated.title);
      expect(within(ws).getByTestId('workspace-profile-source')).toHaveTextContent(
        CONDITIONING_PROFILE_REGISTRY.strength_endurance.label
      );
      expectStaleNoticeVisible(ws);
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
      const ws = openMetconWorkspaceFromRoutineDialog(dialog);
      fireEvent.click(within(ws).getByRole('button', { name: /^Genera proposta$/i }));
      expect(
        within(ws).queryByTestId('workspace-generation-diagnostics')
      ).not.toBeInTheDocument();

      fireEvent.click(within(dialog).getByRole('button', { name: /Struttura/i, hidden: true }));
      fireEvent.click(
        within(dialog).getByRole('button', { name: /Carica Format Standard/i, hidden: true })
      );
      fireEvent.click(
        within(dialog).getByRole('button', {
          name: new RegExp(escapeRegExp(tplWithoutMetcon!.name)),
          hidden: true
        })
      );

      expect(within(ws).getByTestId('workspace-proposal-card')).toHaveTextContent('AMRAP Zero Diag');
      expectStaleNoticeVisible(ws);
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
      const ws = openMetconWorkspaceFromRoutineDialog(dialog);
      ensureAdvancedOptionsOpen(ws);
      fireEvent.change(within(ws).getByLabelText('Profilo di condizionamento'), {
        target: { value: 'strength_endurance' }
      });
      fireEvent.click(within(ws).getByRole('button', { name: /^Genera proposta$/i }));
      expect(within(ws).getByTestId('workspace-profile-source')).toBeInTheDocument();
      fireEvent.click(within(ws).getByRole('button', { name: 'Applica alla scheda' }));

      // Carica template con metcon
      fireEvent.click(within(dialog).getByRole('button', { name: /Struttura/i }));
      fireEvent.click(within(dialog).getByRole('button', { name: /Carica Format Standard/i }));
      fireEvent.click(
        within(dialog).getByRole('button', {
          name: new RegExp(escapeRegExp(tplWithMetcon!.name))
        })
      );

      fireEvent.click(within(dialog).getByRole('button', { name: /Metcon \/ SEAL/i }));
      expect(within(dialog).getByTestId('routine-metcon-summary')).toHaveTextContent(
        tplWithMetcon!.metcon!.title
      );

      const wsReopened = openMetconWorkspaceFromRoutineDialog(dialog, true);
      expect(within(wsReopened).getByTestId('workspace-editor-title')).toHaveValue(
        tplWithMetcon!.metcon!.title
      );
      expect(
        within(wsReopened).queryByTestId('workspace-editor-generation-diagnostics')
      ).not.toBeInTheDocument();
      expectStaleNoticeAbsent(wsReopened, 'workspace-editor');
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
      const ws = openMetconWorkspaceFromRoutineDialog(dialog, Boolean(routine.metcon));
      fireEvent.click(within(ws).getByRole('tab', { name: /^Genera$/i }));
      fireEvent.click(within(ws).getByRole('button', { name: /^(Genera|Rigenera) proposta$/i }));

      expect(analyzeSpy).toHaveBeenCalledTimes(1);
      const passedInput = analyzeSpy.mock.calls[0]?.[0];
      expect(passedInput?.mode).toBe('planned');
      if (passedInput?.mode === 'planned') {
        expect(passedInput.routine.metcon).toBeUndefined();
      }

      // Attiva D3, applica e salva
      ensureAdvancedOptionsOpen(ws);
      fireEvent.change(within(ws).getByLabelText('Intensità generatore'), {
        target: { value: 'peak' }
      });
      expectStaleNoticeVisible(ws);
      fireEvent.click(within(ws).getByRole('button', { name: 'Applica alla scheda' }));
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
    const ws = openMetconWorkspaceFromRoutineDialog(dialog);
    ensureAdvancedOptionsOpen(ws);
    fireEvent.change(within(ws).getByLabelText('Profilo di condizionamento'), {
      target: { value: 'strength_endurance' }
    });
    fireEvent.click(within(ws).getByRole('button', { name: /^Genera proposta$/i }));

    expect(
      within(ws).getByTestId('workspace-generation-diagnostics')
    ).toBeInTheDocument();

    // Attiva anche D3 prima della modifica manuale per verificare azzeramento snapshot + diagnostica
    fireEvent.change(within(ws).getByLabelText('Intensità generatore'), {
      target: { value: 'peak' }
    });
    expectStaleNoticeVisible(ws);

    fireEvent.click(within(ws).getByRole('tab', { name: /Crea \/ Modifica/i }));
    expect(
      within(ws).getByTestId('workspace-editor-generation-diagnostics')
    ).toBeInTheDocument();
    expectStaleNoticeVisible(ws, 'workspace-editor');

    return { dialog, ws };
  }

  function expectDiagnosticsAndSnapshotInvalidated(ws: HTMLElement) {
    expect(
      within(ws).queryByTestId('workspace-editor-generation-diagnostics')
    ).not.toBeInTheDocument();
    expectStaleNoticeAbsent(ws, 'workspace-editor');

    // Ulteriore cambio opzione di generazione NON deve riattivare D3 (snapshot azzerato)
    fireEvent.click(within(ws).getByRole('tab', { name: /^Genera$/i }));
    ensureAdvancedOptionsOpen(ws);
    fireEvent.change(within(ws).getByLabelText('Livello utente generatore'), {
      target: { value: 'advanced' }
    });
    expectStaleNoticeAbsent(ws);
    expect(
      within(ws).queryByTestId('workspace-generation-diagnostics')
    ).not.toBeInTheDocument();
    fireEvent.click(within(ws).getByRole('tab', { name: /Crea \/ Modifica/i }));
  }

  describe('A. Invalidazione per modifiche strutturali al METCON', () => {
    it('invalida diagnostiche e snapshot quando cambia il protocollo (Tipo Metcon scheda)', () => {
      const { ws } = setupRoutineWithGeneratedMetcon(makeCompleteGeneratedForType('amrap'));

      fireEvent.change(within(ws).getByTestId('workspace-editor-protocol-select'), {
        target: { value: 'for_time' }
      });

      expectDiagnosticsAndSnapshotInvalidated(ws);
      expect(within(ws).getByTestId('workspace-editor-protocol-select')).toHaveValue('for_time');
    });

    it('invalida diagnostiche e snapshot su cambio durata AMRAP e finestra/giri Rounds Cap', () => {
      const { ws: wsAmrap } = setupRoutineWithGeneratedMetcon(makeCompleteGeneratedForType('amrap'));
      const amrapInput = within(wsAmrap).getByLabelText('Durata in minuti');
      fireEvent.change(amrapInput, { target: { value: '14' } });
      fireEvent.blur(amrapInput);
      expectDiagnosticsAndSnapshotInvalidated(wsAmrap);
      expect(within(wsAmrap).getByLabelText('Durata in minuti')).toHaveValue('14');
      cleanup();

      const { ws: wsCap } = setupRoutineWithGeneratedMetcon(makeCompleteGeneratedForType('rounds_cap'));
      const capWindowInput = within(wsCap).getByLabelText('Durata in minuti');
      fireEvent.change(capWindowInput, { target: { value: '12' } });
      fireEvent.blur(capWindowInput);
      expectDiagnosticsAndSnapshotInvalidated(wsCap);
      expect(within(wsCap).getByLabelText('Durata in minuti')).toHaveValue('12');
      cleanup();

      const { ws: wsCapRef } = setupRoutineWithGeneratedMetcon(
        makeCompleteGeneratedForType('rounds_cap')
      );
      const refRoundsInput = within(wsCapRef).getByLabelText(
        'Giri di riferimento Rounds Cap'
      );
      fireEvent.change(refRoundsInput, { target: { value: '4' } });
      fireEvent.blur(refRoundsInput);
      expectDiagnosticsAndSnapshotInvalidated(wsCapRef);
      expect(within(wsCapRef).getByLabelText('Giri di riferimento Rounds Cap')).toHaveValue('4');
    });

    it('invalida diagnostiche e snapshot su attivazione/cambio Cap e giri target For Time', () => {
      const { ws: wsCapToggle } = setupRoutineWithGeneratedMetcon(
        makeCompleteGeneratedForType('for_time', { timeCapSec: undefined, durationMin: 0 })
      );
      fireEvent.click(within(wsCapToggle).getByTestId('workspace-editor-fortime-cap-toggle'));
      expectDiagnosticsAndSnapshotInvalidated(wsCapToggle);
      expect(
        within(wsCapToggle).getByLabelText('Limite di tempo For Time in minuti')
      ).toHaveValue('15');
      cleanup();

      const { ws: wsCapMin } = setupRoutineWithGeneratedMetcon(
        makeCompleteGeneratedForType('for_time', { timeCapSec: 600 })
      );
      const capMinInput = within(wsCapMin).getByLabelText('Limite di tempo For Time in minuti');
      fireEvent.change(capMinInput, { target: { value: '15' } });
      fireEvent.blur(capMinInput);
      expectDiagnosticsAndSnapshotInvalidated(wsCapMin);
      expect(
        within(wsCapMin).getByLabelText('Limite di tempo For Time in minuti')
      ).toHaveValue('15');
      cleanup();

      const { ws: wsRounds } = setupRoutineWithGeneratedMetcon(
        makeCompleteGeneratedForType('for_time', { targetRounds: 3 })
      );
      const ftRoundsInput = within(wsRounds).getByLabelText('Giri target For Time');
      fireEvent.change(ftRoundsInput, { target: { value: '5' } });
      fireEvent.blur(ftRoundsInput);
      expectDiagnosticsAndSnapshotInvalidated(wsRounds);
      expect(within(wsRounds).getByLabelText('Giri target For Time')).toHaveValue('5');
    });

    it('invalida diagnostiche e snapshot su cambio parametri EMOM e Tabata', () => {
      const { ws: wsEmomInt } = setupRoutineWithGeneratedMetcon(makeCompleteGeneratedForType('emom'));
      fireEvent.change(within(wsEmomInt).getByLabelText('Frazione intervallo EMOM'), {
        target: { value: '45' }
      });
      expectDiagnosticsAndSnapshotInvalidated(wsEmomInt);
      expect(within(wsEmomInt).getByLabelText('Frazione intervallo EMOM')).toHaveValue('45');
      cleanup();

      const { ws: wsEmomRounds } = setupRoutineWithGeneratedMetcon(
        makeCompleteGeneratedForType('emom')
      );
      const emomRoundsInput = within(wsEmomRounds).getByLabelText('Rotazioni complete EMOM');
      fireEvent.change(emomRoundsInput, { target: { value: '8' } });
      fireEvent.blur(emomRoundsInput);
      expectDiagnosticsAndSnapshotInvalidated(wsEmomRounds);
      expect(within(wsEmomRounds).getByLabelText('Rotazioni complete EMOM')).toHaveValue('8');
      cleanup();

      const { ws: wsTabata } = setupRoutineWithGeneratedMetcon(makeCompleteGeneratedForType('tabata'));
      const tabataInput = within(wsTabata).getByLabelText('Round Tabata');
      fireEvent.change(tabataInput, { target: { value: '10' } });
      fireEvent.blur(tabataInput);
      expectDiagnosticsAndSnapshotInvalidated(wsTabata);
      expect(within(wsTabata).getByLabelText('Round Tabata')).toHaveValue('10');
      expect(within(wsTabata).getByTestId('workspace-editor-tabata-summary')).toHaveTextContent(
        '5 min'
      );
    });

    it('invalida diagnostiche e snapshot su aggiunta, rimozione e modifica movimenti', () => {
      const { ws: wsAdd } = setupRoutineWithGeneratedMetcon(makeCompleteGeneratedForType('amrap'));
      pickFirstMovementInWorkspace(wsAdd);
      expectDiagnosticsAndSnapshotInvalidated(wsAdd);
      expect(within(wsAdd).getByText('Movimenti (3)')).toBeInTheDocument();
      cleanup();

      const { ws: wsRemove } = setupRoutineWithGeneratedMetcon(makeCompleteGeneratedForType('amrap'));
      fireEvent.click(within(wsRemove).getByLabelText('Rimuovi movimento 1'));
      expectDiagnosticsAndSnapshotInvalidated(wsRemove);
      expect(within(wsRemove).getByText('Movimenti (1)')).toBeInTheDocument();
      cleanup();

      const { ws: wsName } = setupRoutineWithGeneratedMetcon(makeCompleteGeneratedForType('amrap'));
      fireEvent.change(within(wsName).getByDisplayValue('Goblet squat con KB'), {
        target: { value: 'Front Squat' }
      });
      expectDiagnosticsAndSnapshotInvalidated(wsName);
      expect(within(wsName).getByDisplayValue('Front Squat')).toBeInTheDocument();
      cleanup();

      const { ws: wsReps } = setupRoutineWithGeneratedMetcon(makeCompleteGeneratedForType('amrap'));
      fireEvent.change(within(wsReps).getByDisplayValue('10 ripetizioni (16kg)'), {
        target: { value: '15 ripetizioni' }
      });
      expectDiagnosticsAndSnapshotInvalidated(wsReps);
      expect(within(wsReps).getByDisplayValue('15 ripetizioni')).toBeInTheDocument();
      cleanup();

      const { ws: wsWeight } = setupRoutineWithGeneratedMetcon(makeCompleteGeneratedForType('amrap'));
      const weightInput = within(wsWeight).getByLabelText('Carico movimento 1');
      fireEvent.change(weightInput, { target: { value: '24' } });
      fireEvent.blur(weightInput);
      expectDiagnosticsAndSnapshotInvalidated(wsWeight);
      expect(within(wsWeight).getByLabelText('Carico movimento 1')).toHaveValue('24');
      cleanup();

      const { ws: wsCal } = setupRoutineWithGeneratedMetcon(makeCompleteGeneratedForType('amrap'));
      const calInput = within(wsCal).getByLabelText('Calorie movimento 2');
      fireEvent.change(calInput, { target: { value: '18' } });
      fireEvent.blur(calInput);
      expectDiagnosticsAndSnapshotInvalidated(wsCal);
      expect(within(wsCal).getByLabelText('Calorie movimento 2')).toHaveValue('18');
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
      const ws = openMetconWorkspaceFromRoutineDialog(dialog);
      fireEvent.click(within(ws).getByRole('button', { name: /^Genera proposta$/i }));

      ensureAdvancedOptionsOpen(ws);
      fireEvent.change(within(ws).getByLabelText('Intensità generatore'), {
        target: { value: 'peak' }
      });
      expectStaleNoticeVisible(ws);

      fireEvent.click(within(ws).getByRole('tab', { name: /Crea \/ Modifica/i }));
      const amrapInput = within(ws).getByLabelText('Durata in minuti');
      fireEvent.change(amrapInput, { target: { value: '12' } });
      fireEvent.blur(amrapInput);

      expectDiagnosticsAndSnapshotInvalidated(ws);
      expect(within(ws).getByLabelText('Durata in minuti')).toHaveValue('12');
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
      const ws = openMetconWorkspaceFromRoutineDialog(dialog, Boolean(routine.metcon));
      fireEvent.click(within(ws).getByRole('tab', { name: /^Genera$/i }));
      fireEvent.click(within(ws).getByRole('button', { name: /^(Genera|Rigenera) proposta$/i }));
      expect(genSpy).toHaveBeenCalledTimes(1);

      fireEvent.click(within(ws).getByRole('tab', { name: /Crea \/ Modifica/i }));
      fireEvent.change(within(ws).getByTestId('workspace-editor-protocol-select'), {
        target: { value: 'for_time' }
      });
      fireEvent.click(within(ws).getByTestId('workspace-editor-fortime-cap-toggle'));
      const capMin = within(ws).getByLabelText('Limite di tempo For Time in minuti');
      fireEvent.change(capMin, { target: { value: '16' } });
      fireEvent.blur(capMin);
      const ftRounds = within(ws).getByLabelText('Giri target For Time');
      fireEvent.change(ftRounds, { target: { value: '4' } });
      fireEvent.blur(ftRounds);
      pickFirstMovementInWorkspace(ws);

      expect(genSpy).toHaveBeenCalledTimes(1);
      expect(
        within(ws).queryByTestId('workspace-editor-generation-diagnostics')
      ).not.toBeInTheDocument();

      fireEvent.click(within(ws).getByRole('button', { name: 'Applica alla scheda' }));
      fireEvent.click(within(dialog).getByRole('button', { name: /Salva Modifiche/i }));

      const saved = mutator.getRoutineById(routine.id);
      expect(saved?.metcon?.type).toBe('for_time');
      expect(saved?.metcon?.timeCapSec).toBe(960);
      expect(saved?.metcon?.targetRounds).toBe(4);
      expect(saved?.metcon?.movements).toHaveLength(3);
      expect(saved?.metcon?.movements[2]?.name.trim().length).toBeGreaterThan(0);
    });
  });

  describe('C. Preservazione su modifiche non strutturali e no-op', () => {
    it('preserva diagnostiche, snapshot/D3 e L3 aperto quando cambiano solo titolo, istruzioni o si verificano no-op/blur invariati', () => {
      const { ws } = setupRoutineWithGeneratedMetcon(makeCompleteGeneratedForType('amrap'));

      // Apri L3 prima delle operazioni non strutturali / no-op
      const l3Toggle = within(ws).getByTestId('workspace-editor-diagnostics-details-toggle');
      fireEvent.click(l3Toggle);
      expect(l3Toggle).toHaveAttribute('aria-expanded', 'true');

      // 1. Modifiche non strutturali: titolo e istruzioni
      fireEvent.change(within(ws).getByDisplayValue('Proposta AMRAP'), {
        target: { value: 'Titolo Custom Routine' }
      });
      fireEvent.change(
        within(ws).getByDisplayValue('Istruzioni originali della proposta.'),
        { target: { value: 'Note personali ritmo moderato.' } }
      );

      expect(within(ws).getByTestId('workspace-editor-profile-source')).toBeInTheDocument();
      expectStaleNoticeVisible(ws, 'workspace-editor');
      expect(l3Toggle).toHaveAttribute('aria-expanded', 'true');

      // 2. No-op select (stesso tipo)
      fireEvent.change(within(ws).getByTestId('workspace-editor-protocol-select'), {
        target: { value: 'amrap' }
      });
      expect(within(ws).getByTestId('workspace-editor-profile-source')).toBeInTheDocument();
      expectStaleNoticeVisible(ws, 'workspace-editor');
      expect(l3Toggle).toHaveAttribute('aria-expanded', 'true');

      // 3. Focus/blur no-op su durata AMRAP, Kg (anche con reps "(16kg)") e Cal
      const amrapInput = within(ws).getByLabelText('Durata in minuti');
      fireEvent.focus(amrapInput);
      fireEvent.blur(amrapInput);

      const weight1 = within(ws).getByLabelText('Carico movimento 1');
      const reps1 = within(ws).getByLabelText('Ripetizioni movimento 1');
      const weight2 = within(ws).getByLabelText('Carico movimento 2');
      const cal2 = within(ws).getByLabelText('Calorie movimento 2');
      for (const el of [weight1, reps1, weight2, cal2]) {
        fireEvent.focus(el);
        fireEvent.blur(el);
      }

      // Testo repsOrDist "(16kg)" non deve essere alterato dal blur no-op
      expect(within(ws).getByDisplayValue('10 ripetizioni (16kg)')).toBeInTheDocument();

      // 4. No-op su nome e reps movimento identici
      fireEvent.change(within(ws).getByDisplayValue('Goblet squat con KB'), {
        target: { value: 'Goblet squat con KB' }
      });
      fireEvent.change(within(ws).getByDisplayValue('10 ripetizioni (16kg)'), {
        target: { value: '10 ripetizioni (16kg)' }
      });

      expect(within(ws).getByTestId('workspace-editor-profile-source')).toBeInTheDocument();
      expectStaleNoticeVisible(ws, 'workspace-editor');
      expect(
        within(ws).getByTestId('workspace-editor-diagnostics-details-toggle')
      ).toHaveAttribute('aria-expanded', 'true');
    });

    it('non invalida al focus/blur su For Time con targetRounds undefined, Rounds Cap, EMOM e Tabata', () => {
      const { ws: wsFt } = setupRoutineWithGeneratedMetcon(
        makeCompleteGeneratedForType('for_time', { targetRounds: undefined, timeCapSec: 600 })
      );
      const ftCap = within(wsFt).getByLabelText('Limite di tempo For Time in minuti');
      const ftRounds = within(wsFt).getByLabelText('Giri target For Time');
      fireEvent.focus(ftCap);
      fireEvent.blur(ftCap);
      fireEvent.focus(ftRounds);
      fireEvent.blur(ftRounds);
      expect(within(wsFt).getByTestId('workspace-editor-profile-source')).toBeInTheDocument();
      expectStaleNoticeVisible(wsFt, 'workspace-editor');
      cleanup();

      const { ws: wsEmom } = setupRoutineWithGeneratedMetcon(makeCompleteGeneratedForType('emom'));
      fireEvent.change(within(wsEmom).getByLabelText('Frazione intervallo EMOM'), {
        target: { value: '60' }
      });
      const emomRounds = within(wsEmom).getByLabelText('Rotazioni complete EMOM');
      fireEvent.focus(emomRounds);
      fireEvent.blur(emomRounds);
      expect(within(wsEmom).getByTestId('workspace-editor-profile-source')).toBeInTheDocument();
      expectStaleNoticeVisible(wsEmom, 'workspace-editor');
      cleanup();

      const { ws: wsTabata } = setupRoutineWithGeneratedMetcon(makeCompleteGeneratedForType('tabata'));
      const tabataRounds = within(wsTabata).getByLabelText('Round Tabata');
      fireEvent.focus(tabataRounds);
      fireEvent.blur(tabataRounds);
      expect(within(wsTabata).getByTestId('workspace-editor-profile-source')).toBeInTheDocument();
      expectStaleNoticeVisible(wsTabata, 'workspace-editor');
      cleanup();

      const { ws: wsRc } = setupRoutineWithGeneratedMetcon(makeCompleteGeneratedForType('rounds_cap'));
      const rcWindow = within(wsRc).getByLabelText('Durata in minuti');
      const rcRef = within(wsRc).getByLabelText('Giri di riferimento Rounds Cap');
      fireEvent.focus(rcWindow);
      fireEvent.blur(rcWindow);
      fireEvent.focus(rcRef);
      fireEvent.blur(rcRef);
      expect(within(wsRc).getByTestId('workspace-editor-profile-source')).toBeInTheDocument();
      expectStaleNoticeVisible(wsRc, 'workspace-editor');
    });
  });

  describe('D. Coerenza revisione e L3 dopo invalidazione e nuova generazione', () => {
    it('chiude e smonta L3 su invalidazione strutturale e mantiene L3 chiuso alla generazione successiva', () => {
      const { ws } = setupRoutineWithGeneratedMetcon(makeCompleteGeneratedForType('amrap'));

      const l3Toggle = within(ws).getByTestId('workspace-editor-diagnostics-details-toggle');
      fireEvent.click(l3Toggle);
      expect(l3Toggle).toHaveAttribute('aria-expanded', 'true');

      // Modifica strutturale effettiva -> chiude/smonta diagnostica e L3
      pickFirstMovementInWorkspace(ws);
      expect(
        within(ws).queryByTestId('workspace-editor-generation-diagnostics')
      ).not.toBeInTheDocument();
      expect(
        within(ws).queryByTestId('workspace-editor-diagnostics-details-toggle')
      ).not.toBeInTheDocument();
      expectStaleNoticeAbsent(ws, 'workspace-editor');

      // Nuova generazione -> conferma sovrascrittura modifiche manuali, diagnostiche presenti, D3 assente, L3 inizialmente chiuso
      fireEvent.click(within(ws).getByRole('tab', { name: /^Genera$/i }));
      fireEvent.click(within(ws).getByRole('button', { name: /^Rigenera proposta$/i }));
      expect(within(ws).getByTestId('workspace-overwrite-confirm')).toBeInTheDocument();
      fireEvent.click(within(ws).getByRole('button', { name: 'Conferma sostituzione' }));
      expectStaleNoticeAbsent(ws);
      expect(
        within(ws).getByTestId('workspace-diagnostics-details-toggle')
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
      const ws = openMetconWorkspaceFromRoutineDialog(realDialog, Boolean(routine.metcon));
      fireEvent.click(within(ws).getByRole('tab', { name: /^Genera$/i }));
      fireEvent.click(within(ws).getByRole('button', { name: /^(Genera|Rigenera) proposta$/i }));
      fireEvent.click(within(ws).getByRole('tab', { name: /Crea \/ Modifica/i }));
      fireEvent.change(within(ws).getByTestId('workspace-editor-protocol-select'), {
        target: { value: 'emom' }
      });
      fireEvent.click(within(ws).getByRole('button', { name: 'Applica alla scheda' }));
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
      const ws = openMetconWorkspaceFromRoutineDialog(dialog, Boolean(routine.metcon));
      fireEvent.click(within(ws).getByRole('tab', { name: /^Genera$/i }));
      fireEvent.click(within(ws).getByRole('button', { name: /^(Genera|Rigenera) proposta$/i }));
      expect(
        within(ws).getByTestId('workspace-generation-diagnostics')
      ).toBeInTheDocument();

      fireEvent.click(within(ws).getByRole('tab', { name: /Crea \/ Modifica/i }));
      const targetInput = within(ws).getByDisplayValue('30 sec');
      fireEvent.change(targetInput, { target: { value: '45 sec' } });

      expect(
        within(ws).queryByTestId('workspace-editor-generation-diagnostics')
      ).not.toBeInTheDocument();

      fireEvent.click(within(ws).getByRole('button', { name: 'Applica alla scheda' }));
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
      const ws = openMetconWorkspaceFromRoutineDialog(dialog, Boolean(routine.metcon));
      fireEvent.click(within(ws).getByRole('tab', { name: /^Genera$/i }));
      fireEvent.click(within(ws).getByRole('button', { name: /^(Genera|Rigenera) proposta$/i }));
      expect(
        within(ws).getByTestId('workspace-generation-diagnostics')
      ).toBeInTheDocument();

      fireEvent.click(within(ws).getByRole('tab', { name: /Crea \/ Modifica/i }));
      const targetInput = within(ws).getByDisplayValue('30 sec');
      fireEvent.change(targetInput, { target: { value: '15 rip' } });

      expect(
        within(ws).queryByTestId('workspace-editor-generation-diagnostics')
      ).not.toBeInTheDocument();

      fireEvent.click(within(ws).getByRole('button', { name: 'Applica alla scheda' }));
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

    it('sincronizza durationSec su testo secondi valido ed evita durationSec su testo libero legacy privo di durationSec', () => {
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
      const ws = openMetconWorkspaceFromRoutineDialog(dialog, true);
      fireEvent.change(within(ws).getByDisplayValue('30 sec'), {
        target: { value: 'max hold' }
      });
      fireEvent.click(within(ws).getByRole('button', { name: 'Applica alla scheda' }));
      fireEvent.click(within(dialog).getByRole('button', { name: /Salva Modifiche/i }));

      const saved = mutator.getRoutineById(legacyRoutine.id)!;
      expect(saved.metcon!.movements[0].repsOrDist).toBe('max hold');
      expect('durationSec' in saved.metcon!.movements[0]).toBe(false);
    });
  });
});

