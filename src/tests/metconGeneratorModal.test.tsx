// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MetconGeneratorModal } from '../components/MetconGeneratorModal';
import { MetconCustomizerModal } from '../components/MetconCustomizerModal';
import { RoutineEditorModal } from '../components/RoutineEditorModal';
import { HeartRateProvider } from '../context/HeartRateContext';
import { TabUiStateProvider } from '../context/TabUiStateContext';
import { ThemeProvider } from '../context/ThemeContext';
import { ToastProvider } from '../context/ToastContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { DEFAULT_WEEKLY_ROUTINES } from '../data/defaultProgram';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import * as metconGenerator from '../utils/metconGenerator';
import type { GeneratedMetcon } from '../utils/metconGenerator';
import {
  buildMetconMovementSemanticSnapshot,
  classifyMetconMovementSemanticSnapshot
} from '../utils/metconSemanticSnapshot';
import type {
  ExerciseVariant,
  MetconMovementItem,
  MetconResultLog,
  WorkoutRoutine
} from '../types/workout';
import { createMetconInventoryFromPreset } from '../utils/metconInventory';
import { writePersistedMetconInventory } from '../utils/metconInventoryStorage';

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

function makeGeneratedMetcon(cardioMovement: MetconMovementItem): GeneratedMetcon {
  const functionalMovements: MetconMovementItem[] = [
    {
      variantId: 'air_squat',
      name: 'Air squat',
      repsOrDist: '15 rip',
      prescriptionUnit: 'ripetizioni',
      repsNum: 15
    },
    {
      variantId: 'push_up',
      name: 'Push-up a terra',
      repsOrDist: '10 rip',
      prescriptionUnit: 'ripetizioni',
      repsNum: 10
    }
  ];
  return {
    id: 'test_metcon_ui',
    title: "AMRAP 12'",
    type: 'amrap',
    durationMin: 12,
    timeCapSec: 720,
    cardioMovement,
    functionalMovements,
    allMovements: [cardioMovement, ...functionalMovements],
    instructions: 'Test strategia',
    status: 'complete'
  };
}

describe('FASE M.1.1a.3 — UI MetconGeneratorModal & Customizer prescriptionUnit', () => {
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
    writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('renders calorie badge with Flame icon strictly when prescriptionUnit === "calorie"', () => {
    vi.spyOn(metconGenerator, 'generateRandomMetcon').mockReturnValue(
      makeGeneratedMetcon({
        variantId: 'air_bike',
        name: 'Air bike',
        repsOrDist: '14 calorie',
        prescriptionUnit: 'calorie',
        caloriesKcal: 14
      })
    );

    renderWithProviders(<MetconGeneratorModal isOpen={true} onClose={vi.fn()} />);

    const badge = screen.getByText('14 calorie').closest('span');
    expect(badge).not.toBeNull();
    expect(badge).toHaveAttribute('data-prescription-unit', 'calorie');
    expect(badge!.className).toContain('from-orange-500');
    expect(badge!.querySelector('svg.lucide-flame')).not.toBeNull();
  });

  it('renders metri badge with Activity icon and NO Flame even if text mentions calorie', () => {
    vi.spyOn(metconGenerator, 'generateRandomMetcon').mockReturnValue(
      makeGeneratedMetcon({
        variantId: 'skierg',
        name: 'SkiErg Concept2',
        // Deliberately misleading string to verify zero string-matching heuristics
        repsOrDist: '250 calorie-equivalent',
        prescriptionUnit: 'metri',
        distanceMeters: 250
      })
    );

    renderWithProviders(<MetconGeneratorModal isOpen={true} onClose={vi.fn()} />);

    const badge = screen.getByText('250 calorie-equivalent').closest('span');
    expect(badge).not.toBeNull();
    expect(badge).toHaveAttribute('data-prescription-unit', 'metri');
    expect(badge!.className).not.toContain('from-orange-500');
    expect(badge!.querySelector('svg.lucide-flame')).toBeNull();
    expect(badge!.querySelector('svg.lucide-activity')).not.toBeNull();
  });

  it('renders secondi badge with Clock icon and NO Flame', () => {
    vi.spyOn(metconGenerator, 'generateRandomMetcon').mockReturnValue(
      makeGeneratedMetcon({
        variantId: 'jump_rope_du',
        name: 'Corda / Double Under',
        repsOrDist: '45 sec',
        prescriptionUnit: 'secondi'
      })
    );

    renderWithProviders(<MetconGeneratorModal isOpen={true} onClose={vi.fn()} />);

    const badge = screen.getByText('45 sec').closest('span');
    expect(badge).not.toBeNull();
    expect(badge).toHaveAttribute('data-prescription-unit', 'secondi');
    expect(badge!.className).not.toContain('from-orange-500');
    expect(badge!.querySelector('svg.lucide-flame')).toBeNull();
    expect(badge!.querySelector('svg.lucide-clock')).not.toBeNull();
  });

  it('renders ripetizioni badge with Repeat icon and NO Flame', () => {
    vi.spyOn(metconGenerator, 'generateRandomMetcon').mockReturnValue(
      makeGeneratedMetcon({
        variantId: 'jump_rope_du',
        name: 'Double Under',
        repsOrDist: '40 rip',
        prescriptionUnit: 'ripetizioni',
        repsNum: 40
      })
    );

    renderWithProviders(<MetconGeneratorModal isOpen={true} onClose={vi.fn()} />);

    const badge = screen.getByText('40 rip').closest('span');
    expect(badge).not.toBeNull();
    expect(badge).toHaveAttribute('data-prescription-unit', 'ripetizioni');
    expect(badge!.className).not.toContain('from-orange-500');
    expect(badge!.querySelector('svg.lucide-flame')).toBeNull();
    expect(badge!.querySelector('svg.lucide-repeat')).not.toBeNull();
  });

  it('renders legacy cardio movement without prescriptionUnit neutrally (NO Flame/calorie assumption)', () => {
    vi.spyOn(metconGenerator, 'generateRandomMetcon').mockReturnValue(
      makeGeneratedMetcon({
        variantId: 'air_bike',
        name: 'Air bike Legacy',
        repsOrDist: '15 calorie',
        caloriesKcal: 15
      })
    );

    renderWithProviders(<MetconGeneratorModal isOpen={true} onClose={vi.fn()} />);

    const badge = screen.getByText('15 calorie').closest('span');
    expect(badge).not.toBeNull();
    expect(badge).toHaveAttribute('data-prescription-unit', 'legacy');
    expect(badge!.className).toContain('text-zinc-300');
    expect(badge!.className).not.toContain('from-orange-500');
    expect(badge!.querySelector('svg.lucide-flame')).toBeNull();
    expect(badge!.querySelector('svg.lucide-activity')).not.toBeNull();
  });

  it('preserves prescriptionUnit through MetconCustomizerModal edits and apply', () => {
    const onApply = vi.fn<(metcon: MetconResultLog) => void>();
    const initialMetcon: MetconResultLog = {
      title: "AMRAP 12'",
      type: 'amrap',
      roundsCompleted: 0,
      partialReps: 0,
      elapsedTimeSec: 0,
      sensations: '',
      timeCapSec: 720,
      movements: [
        {
          variantId: 'skierg',
          name: 'SkiErg Concept2',
          repsOrDist: '250 metri',
          prescriptionUnit: 'metri',
          distanceMeters: 250
        },
        {
          name: 'Legacy Movement',
          repsOrDist: '12 calorie',
          caloriesKcal: 12
        }
      ]
    };

    renderWithProviders(
      <MetconCustomizerModal
        isOpen={true}
        onClose={vi.fn()}
        currentMetcon={initialMetcon}
        onApply={onApply}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Applica alla Seduta' }));

    expect(onApply).toHaveBeenCalledTimes(1);
    const applied = onApply.mock.calls[0][0];
    expect(applied.movements[0].prescriptionUnit).toBe('metri');
    expect(applied.movements[1].prescriptionUnit).toBeUndefined();
    expect('prescriptionUnit' in applied.movements[1]).toBe(false);
  });
});

describe('FASE M.3.1 — Intervento B & D: integrità snapshot su modifica e propagazione variants', () => {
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
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('B1 — MetconCustomizerModal converte S1-R in S1-U su rinomina manuale (anche verso altro nome catalogo) senza toccare i fratelli e preservando S1-R su edit numerici', () => {
    const onApply = vi.fn<(metcon: MetconResultLog) => void>();
    const thrusterSnap = buildMetconMovementSemanticSnapshot({
      variantId: 'thruster_bilanciere',
      name: 'Thruster con bilanciere',
      variants: INITIAL_EXERCISE_VARIANTS
    });
    const bikeSnap = buildMetconMovementSemanticSnapshot({
      variantId: 'air_bike',
      name: 'Air bike (Echo / Assault Bike)',
      variants: INITIAL_EXERCISE_VARIANTS
    });

    const initialMetcon: MetconResultLog = {
      title: "AMRAP 10'",
      type: 'amrap',
      roundsCompleted: 0,
      partialReps: 0,
      elapsedTimeSec: 0,
      sensations: '',
      timeCapSec: 600,
      movements: [
        {
          variantId: 'thruster_bilanciere',
          name: 'Thruster con bilanciere',
          repsOrDist: '10 ripetizioni (30kg)',
          weightKg: 30,
          semanticSnapshot: thrusterSnap
        },
        {
          variantId: 'air_bike',
          name: 'Air bike (Echo / Assault Bike)',
          repsOrDist: '12 calorie',
          caloriesKcal: 12,
          semanticSnapshot: bikeSnap
        }
      ]
    };

    renderWithProviders(
      <MetconCustomizerModal
        isOpen={true}
        onClose={vi.fn()}
        currentMetcon={initialMetcon}
        onApply={onApply}
      />
    );

    // 1. Modifica solo carico/target sul secondo movimento -> deve restare S1-R intatto
    fireEvent.change(screen.getByLabelText('Calorie o metri movimento 2'), {
      target: { value: '18' }
    });

    // 2. Rinomina primo movimento con il nome di un altro esercizio del catalogo ("Air squat"):
    // NON deve auto-risolversi a S1-R, ma diventare S1-U con provenienza originalVariantId
    const nameInput1 = screen.getByDisplayValue('Thruster con bilanciere');
    fireEvent.change(nameInput1, { target: { value: 'Air squat' } });

    fireEvent.click(screen.getByRole('button', { name: 'Applica alla Seduta' }));
    expect(onApply).toHaveBeenCalledTimes(1);

    const applied = onApply.mock.calls[0][0];
    const mov0 = applied.movements[0];
    const mov1 = applied.movements[1];

    expect(mov0.name).toBe('Air squat');
    expect(mov0.variantId).toBeUndefined();
    const cls0 = classifyMetconMovementSemanticSnapshot(mov0.semanticSnapshot);
    expect(cls0.status).toBe('unresolved');
    expect(cls0.category).toBe('S1-U');
    if (cls0.status === 'unresolved') {
      expect(cls0.snapshot.originalVariantId).toBe('thruster_bilanciere');
      expect(cls0.snapshot.originalName).toBe('Air squat');
    }

    expect(mov1.variantId).toBe('air_bike');
    expect(mov1.caloriesKcal).toBe(18);
    const cls1 = classifyMetconMovementSemanticSnapshot(mov1.semanticSnapshot);
    expect(cls1.status).toBe('resolved');
    expect(cls1.category).toBe('S1-R');
    if (cls1.status === 'resolved') {
      expect(cls1.snapshot.resolvedVariantId).toBe('air_bike');
      expect(cls1.snapshot.equipment).toBe('air_bike');
    }
  });

  it('B2 — MetconCustomizerModal preserva S1-U e S2 legacy senza sintetizzare snapshot su rinomina o applicazione', () => {
    const onApply = vi.fn<(metcon: MetconResultLog) => void>();
    const initialMetcon: MetconResultLog = {
      title: 'Metcon S1-U e S2',
      type: 'amrap',
      roundsCompleted: 0,
      partialReps: 0,
      elapsedTimeSec: 0,
      sensations: '',
      timeCapSec: 600,
      movements: [
        {
          name: 'Movimento Custom S1-U',
          repsOrDist: '10 rip',
          semanticSnapshot: {
            formulaVersion: 1,
            variantResolved: false,
            originalVariantId: 'old_custom_v1',
            originalName: 'Movimento Custom S1-U'
          }
        },
        {
          variantId: 'push_up',
          name: 'Push-up legacy S2',
          repsOrDist: '15 rip'
        }
      ]
    };

    renderWithProviders(
      <MetconCustomizerModal
        isOpen={true}
        onClose={vi.fn()}
        currentMetcon={initialMetcon}
        onApply={onApply}
      />
    );

    fireEvent.change(screen.getByDisplayValue('Movimento Custom S1-U'), {
      target: { value: 'Push-up a terra' }
    });
    fireEvent.change(screen.getByDisplayValue('Push-up legacy S2'), {
      target: { value: 'Air squat' }
    });

    fireEvent.click(screen.getByRole('button', { name: 'Applica alla Seduta' }));
    expect(onApply).toHaveBeenCalledTimes(1);

    const applied = onApply.mock.calls[0][0];
    // S1-U resta S1-U preservando originalVariantId e aggiornando originalName
    expect(applied.movements[0].variantId).toBeUndefined();
    const cls0 = classifyMetconMovementSemanticSnapshot(applied.movements[0].semanticSnapshot);
    expect(cls0.category).toBe('S1-U');
    if (cls0.status === 'unresolved') {
      expect(cls0.snapshot.originalVariantId).toBe('old_custom_v1');
      expect(cls0.snapshot.originalName).toBe('Push-up a terra');
    }

    // S2 resta S2 (semanticSnapshot undefined) e azzera variantId stantio
    expect(applied.movements[1].variantId).toBeUndefined();
    expect(applied.movements[1].semanticSnapshot).toBeUndefined();
    expect(classifyMetconMovementSemanticSnapshot(applied.movements[1].semanticSnapshot).category).toBe('S2');
  });

  it('B3 — RoutineEditorModal aggiorna semanticSnapshot a S1-U su rinomina, preserva S1-R su edit quantitativi e preserva S2 legacy', () => {
    let ctxApi!: ReturnType<typeof useWorkout>;
    const airSquatSnap = buildMetconMovementSemanticSnapshot({
      variantId: 'air_squat',
      name: 'Air squat',
      variants: INITIAL_EXERCISE_VARIANTS
    });
    const pushUpSnap = buildMetconMovementSemanticSnapshot({
      variantId: 'push_up',
      name: 'Push-up a terra',
      variants: INITIAL_EXERCISE_VARIANTS
    });

    const routineUnderTest: WorkoutRoutine = {
      ...DEFAULT_WEEKLY_ROUTINES[0],
      metcon: {
        id: 'mc_b3',
        title: 'Metcon Routine B3',
        type: 'amrap',
        durationSec: 480,
        timeCapSec: 480,
        instructions: 'Test B3',
        movements: [
          {
            variantId: 'air_squat',
            name: 'Air squat',
            repsOrDist: '15 rip',
            semanticSnapshot: airSquatSnap
          },
          {
            variantId: 'push_up',
            name: 'Push-up a terra',
            repsOrDist: '10 rip',
            semanticSnapshot: pushUpSnap
          },
          {
            variantId: 'sit_up',
            name: 'Sit-up S2 legacy',
            repsOrDist: '20 rip'
          }
        ]
      }
    };

    const Harness = () => {
      ctxApi = useWorkout();
      return (
        <RoutineEditorModal
          routine={ctxApi.routines.find(r => r.id === routineUnderTest.id) || routineUnderTest}
          isOpen={true}
          onClose={vi.fn()}
        />
      );
    };

    renderWithProviders(<Harness />);
    act(() => {
      ctxApi.updateRoutine(routineUnderTest);
    });

    fireEvent.click(screen.getByRole('button', { name: /Metcon \/ SEAL/i }));
    fireEvent.click(screen.getByTestId('routine-edit-metcon-workspace'));
    const workspace = screen.getByRole('dialog', { name: /Metcon della Scheda/i });

    // Modifica solo target del movimento 2 (Push-up) -> deve restare S1-R
    fireEvent.change(within(workspace).getByDisplayValue('10 rip'), {
      target: { value: '14 rip' }
    });

    // Rinomina movimento 1 (Air squat -> Sit-up a terra) -> deve diventare S1-U
    fireEvent.change(within(workspace).getByDisplayValue('Air squat'), {
      target: { value: 'Sit-up a terra' }
    });

    // Rinomina movimento 3 (S2 legacy) -> deve restare S2 senza snapshot sintetico
    fireEvent.change(within(workspace).getByDisplayValue('Sit-up S2 legacy'), {
      target: { value: 'V-up libero' }
    });

    fireEvent.click(within(workspace).getByRole('button', { name: /Applica alla scheda/i }));
    fireEvent.click(screen.getByRole('button', { name: /Salva Modifiche/i }));

    const saved = ctxApi.routines.find(r => r.id === routineUnderTest.id);
    expect(saved?.metcon?.movements).toHaveLength(3);

    const savedMov0 = saved!.metcon!.movements[0];
    expect(savedMov0.variantId).toBeUndefined();
    const cls0 = classifyMetconMovementSemanticSnapshot(savedMov0.semanticSnapshot);
    expect(cls0.category).toBe('S1-U');
    if (cls0.status === 'unresolved') {
      expect(cls0.snapshot.originalVariantId).toBe('air_squat');
      expect(cls0.snapshot.originalName).toBe('Sit-up a terra');
    }

    const savedMov1 = saved!.metcon!.movements[1];
    expect(savedMov1.variantId).toBe('push_up');
    expect(savedMov1.repsOrDist).toBe('14 rip');
    expect(classifyMetconMovementSemanticSnapshot(savedMov1.semanticSnapshot).category).toBe('S1-R');

    const savedMov2 = saved!.metcon!.movements[2];
    expect(savedMov2.variantId).toBeUndefined();
    expect(savedMov2.semanticSnapshot).toBeUndefined();
    expect(classifyMetconMovementSemanticSnapshot(savedMov2.semanticSnapshot).category).toBe('S2');
  });

  it('D1 — MetconGeneratorModal passa le variants vive a toMetconConfig e toMetconResultLog preservando generationMetadata e snapshot custom', () => {
    vi.useFakeTimers();
    try {
      let ctxApi!: ReturnType<typeof useWorkout>;
      const onCustomize = vi.fn<(metcon: MetconResultLog) => void>();

      const Harness = () => {
        ctxApi = useWorkout();
        return (
          <MetconGeneratorModal
            isOpen={true}
            onClose={vi.fn()}
            onCustomize={onCustomize}
          />
        );
      };

      renderWithProviders(<Harness />);

      let createdVariant!: ExerciseVariant;
      act(() => {
        createdVariant = ctxApi.addVariant({
          name: 'Sandbag Bearhug Carry M31',
          parentPattern: 'carry',
          category: 'funzionale',
          muscleGroup: 'full',
          equipment: 'kettlebell',
          defaultUnit: 'metri',
          progressionRule: 'Libera',
          isDefaultInPdf: false,
          primaryPattern: 'carry',
          metconMetadata: {
            jointImpact: 'low',
            lumbarLoad: 'moderate',
            axialLoad: 'moderate',
            technicalComplexity: 'beginner',
            eligibility: 'eligible'
          }
        });
      });

      const customGen: GeneratedMetcon = {
        id: 'gen_d1_test',
        title: "AMRAP 10' Custom",
        type: 'amrap',
        durationMin: 10,
        timeCapSec: 600,
        cardioMovement: {
          variantId: 'air_bike',
          name: 'Air bike (Echo / Assault Bike)',
          repsOrDist: '12 calorie',
          prescriptionUnit: 'calorie',
          caloriesKcal: 12
        },
        functionalMovements: [
          {
            variantId: createdVariant.id,
            name: createdVariant.name,
            repsOrDist: '40 m',
            prescriptionUnit: 'metri',
            distanceMeters: 40
          }
        ],
        allMovements: [
          {
            variantId: 'air_bike',
            name: 'Air bike (Echo / Assault Bike)',
            repsOrDist: '12 calorie',
            prescriptionUnit: 'calorie',
            caloriesKcal: 12
          },
          {
            variantId: createdVariant.id,
            name: createdVariant.name,
            repsOrDist: '40 m',
            prescriptionUnit: 'metri',
            distanceMeters: 40
          }
        ],
        instructions: 'Ritmo costante',
        status: 'complete',
        generationMetadata: {
          engine: metconGenerator.METCON_GENERATOR_ENGINE_ID,
          rulesVersion: metconGenerator.METCON_GENERATOR_RULES_VERSION,
          seed: 'd1-custom-seed',
          seedOrigin: 'explicit',
          catalogFingerprint: 'fnv1a_abcdef12'
        }
      };

      vi.spyOn(metconGenerator, 'generateRandomMetcon').mockReturnValue(customGen);
      const toConfigSpy = vi.spyOn(metconGenerator, 'toMetconConfig');
      const toLogSpy = vi.spyOn(metconGenerator, 'toMetconResultLog');

      // Rigenera nel modale per caricare customGen con createdVariant.id
      fireEvent.click(screen.getByRole('button', { name: 'Rigenera Metcon' }));
      act(() => {
        vi.advanceTimersByTime(150);
      });

      // 1. Assegna alla scheda -> toMetconConfig(gen, variants) risolve createdVariant in S1-R
      fireEvent.click(screen.getByRole('button', { name: 'Salva' }));
      expect(toConfigSpy).toHaveBeenCalledTimes(1);
      expect(toConfigSpy.mock.calls[0][1]).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: createdVariant.id })])
      );
      const assignedRoutine = ctxApi.routines.find(r => !r.isRestDay);
      const savedCfgMov = assignedRoutine?.metcon?.movements.find(
        m => m.variantId === createdVariant.id
      );
      expect(savedCfgMov?.semanticSnapshot).toMatchObject({
        variantResolved: true,
        resolvedVariantId: createdVariant.id,
        primaryPattern: 'carry',
        equipment: 'kettlebell'
      });
      expect(assignedRoutine?.metcon?.generationMetadata).toEqual(customGen.generationMetadata);

      // 2. Personalizza -> toMetconResultLog(gen, variants) risolve createdVariant in S1-R
      fireEvent.click(screen.getByRole('button', { name: 'Personalizza' }));
      expect(toLogSpy).toHaveBeenCalledTimes(1);
      expect(toLogSpy.mock.calls[0][1]).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: createdVariant.id })])
      );
      const customizedLog = onCustomize.mock.calls[0][0];
      const customLogMov = customizedLog.movements.find(
        m => m.variantId === createdVariant.id
      );
      expect(customLogMov?.semanticSnapshot).toMatchObject({
        variantResolved: true,
        resolvedVariantId: createdVariant.id,
        primaryPattern: 'carry'
      });
      expect(customizedLog.generationMetadata).toEqual(customGen.generationMetadata);
    } finally {
      vi.useRealTimers();
    }
  });

  it('D2 — RoutineEditorModal passa le variants vive a toMetconConfig su generazione Metcon', () => {
    let ctxApi!: ReturnType<typeof useWorkout>;
    const baseRoutine: WorkoutRoutine = {
      ...DEFAULT_WEEKLY_ROUTINES[0],
      metcon: {
        id: 'mc_initial',
        title: 'Metcon Iniziale',
        type: 'amrap',
        durationSec: 480,
        movements: [{ name: 'Push-up', repsOrDist: '10 rip' }],
        instructions: 'Init'
      }
    };

    const Harness = () => {
      ctxApi = useWorkout();
      return (
        <RoutineEditorModal
          routine={ctxApi.routines.find(r => r.id === baseRoutine.id) || baseRoutine}
          isOpen={true}
          onClose={vi.fn()}
        />
      );
    };

    writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
    renderWithProviders(<Harness />);
    let createdVariant!: ExerciseVariant;
    act(() => {
      createdVariant = ctxApi.addVariant({
        name: 'Kettlebell Clean Custom M31',
        parentPattern: 'hinge',
        category: 'funzionale',
        muscleGroup: 'catena_posteriore',
        equipment: 'kettlebell',
        defaultUnit: 'ripetizioni',
        progressionRule: 'Libera',
        isDefaultInPdf: false,
        primaryPattern: 'hinge'
      });
      ctxApi.updateRoutine(baseRoutine);
    });

    const customGen: GeneratedMetcon = {
      id: 'gen_d2_test',
      title: "For Time 12' Custom",
      type: 'for_time',
      durationMin: 12,
      timeCapSec: 720,
      targetRounds: 3,
      functionalMovements: [
        {
          variantId: createdVariant.id,
          name: createdVariant.name,
          repsOrDist: '12 rip',
          prescriptionUnit: 'ripetizioni',
          repsNum: 12
        }
      ],
      allMovements: [
        {
          variantId: createdVariant.id,
          name: createdVariant.name,
          repsOrDist: '12 rip',
          prescriptionUnit: 'ripetizioni',
          repsNum: 12
        }
      ],
      instructions: 'Controllo',
      status: 'complete',
      generationMetadata: {
        engine: metconGenerator.METCON_GENERATOR_ENGINE_ID,
        rulesVersion: metconGenerator.METCON_GENERATOR_RULES_VERSION,
        seed: 'd2-custom-seed',
        seedOrigin: 'explicit',
        catalogFingerprint: 'fnv1a_12345678'
      }
    };

    vi.spyOn(metconGenerator, 'generateRandomMetcon').mockReturnValue(customGen);
    const toConfigSpy = vi.spyOn(metconGenerator, 'toMetconConfig');

    fireEvent.click(screen.getByRole('button', { name: /Metcon \/ SEAL/i }));
    fireEvent.click(screen.getByTestId('routine-edit-metcon-workspace'));
    const workspace = screen.getByRole('dialog', { name: /Metcon della Scheda/i });
    fireEvent.click(within(workspace).getByRole('tab', { name: /Genera/i }));
    fireEvent.click(within(workspace).getByRole('button', { name: /Genera proposta/i }));
    fireEvent.click(within(workspace).getByRole('button', { name: /Applica alla scheda/i }));

    expect(toConfigSpy).toHaveBeenCalledTimes(1);
    expect(toConfigSpy.mock.calls[0][1]).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: createdVariant.id })])
    );

    fireEvent.click(screen.getByRole('button', { name: /Salva Modifiche/i }));
    const saved = ctxApi.routines.find(r => r.id === baseRoutine.id);
    expect(saved?.metcon?.movements[0].semanticSnapshot).toMatchObject({
      variantResolved: true,
      resolvedVariantId: createdVariant.id,
      primaryPattern: 'hinge',
      equipment: 'kettlebell'
    });
    expect(saved?.metcon?.generationMetadata).toEqual(customGen.generationMetadata);
  });

  describe('R4 — Nessuna generazione automatica con inventory non configurato', () => {
    it('1. Mount senza inventory: nessuna generazione automatica', () => {
      localStorage.clear();
      const generateSpy = vi.spyOn(metconGenerator, 'generateRandomMetcon');

      renderWithProviders(
        <MetconGeneratorModal isOpen={true} onClose={vi.fn()} onCustomize={vi.fn()} />
      );

      expect(generateSpy).not.toHaveBeenCalled();
      expect(screen.getByText('Inventario non configurato')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Salva' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Personalizza' })).toBeDisabled();
      expect(screen.getByRole('button', { name: /Generazione Non Disponibile/i })).toBeDisabled();
    });

    it('2. Mount con inventory valido: genera automaticamente all avvio', () => {
      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
      const generateSpy = vi.spyOn(metconGenerator, 'generateRandomMetcon');

      renderWithProviders(<MetconGeneratorModal isOpen={true} onClose={vi.fn()} />);

      expect(generateSpy).toHaveBeenCalledTimes(1);
    });

    it('3. Configurazione successiva dell inventory: generazione scattata senza duplicazioni', () => {
      localStorage.clear();
      let ctxApi!: ReturnType<typeof useWorkout>;
      const Harness = () => {
        ctxApi = useWorkout();
        return <MetconGeneratorModal isOpen={true} onClose={vi.fn()} />;
      };

      const generateSpy = vi.spyOn(metconGenerator, 'generateRandomMetcon');
      renderWithProviders(<Harness />);

      expect(generateSpy).not.toHaveBeenCalled();

      act(() => {
        ctxApi.setMetconInventoryPreset('full_gym');
      });

      expect(generateSpy).toHaveBeenCalledTimes(1);
    });

    it('4. Rigenerazione manuale: chiama il generatore e aggiorna lo stato', () => {
      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
      vi.useFakeTimers();

      renderWithProviders(<MetconGeneratorModal isOpen={true} onClose={vi.fn()} />);
      const generateSpy = vi.spyOn(metconGenerator, 'generateRandomMetcon');

      fireEvent.click(screen.getByRole('button', { name: /Genera Nuovo Metcon/i }));
      act(() => {
        vi.advanceTimersByTime(200);
      });

      expect(generateSpy).toHaveBeenCalled();
      vi.useRealTimers();
    });
  });

  describe('M.4.3.4-R5.1 — UI Durata contestuale e input personalizzato (OD-R5-01)', () => {
    it('rimuove il badge e le etichette 9-15 MIN e adatta la label al protocollo selezionato', () => {
      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
      renderWithProviders(<MetconGeneratorModal isOpen={true} onClose={vi.fn()} />);

      expect(screen.queryByText(/9-15 MIN/i)).not.toBeInTheDocument();
      expect(screen.getByText(/DURATA LIBERA/i)).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /Filtri/i }));
      expect(screen.queryByText(/range 9 - 15 minuti/i)).not.toBeInTheDocument();
      expect(screen.getByText(/Durata target \/ cap/i)).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'AMRAP' }));
      expect(screen.getByText(/Finestra di lavoro AMRAP/i)).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'For Time' }));
      expect(screen.getByText(/Time cap For Time/i)).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'EMOM' }));
      expect(screen.getByText(/Durata totale EMOM/i)).toBeInTheDocument();
    });

    it('invia durate personalizzate fuori 9-15 (es. 20 e 12,5) e preserva la selezione cambiando protocollo', () => {
      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
      vi.useFakeTimers();

      renderWithProviders(<MetconGeneratorModal isOpen={true} onClose={vi.fn()} />);
      const generateSpy = vi.spyOn(metconGenerator, 'generateRandomMetcon');

      fireEvent.click(screen.getByRole('button', { name: /Filtri/i }));
      const customInput = screen.getByLabelText(/Durata target \/ cap/i) as HTMLInputElement;
      fireEvent.change(customInput, { target: { value: '20' } });
      expect(customInput.value).toBe('20');

      fireEvent.click(screen.getByRole('button', { name: 'AMRAP' }));
      expect(customInput.value).toBe('20');

      fireEvent.click(screen.getByRole('button', { name: /Genera Nuovo Metcon/i }));
      act(() => {
        vi.advanceTimersByTime(200);
      });

      expect(generateSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          preferredType: 'amrap',
          durationMin: 20
        })
      );

      fireEvent.change(customInput, { target: { value: '12,5' } });
      fireEvent.click(screen.getByRole('button', { name: /Genera Nuovo Metcon/i }));
      act(() => {
        vi.advanceTimersByTime(200);
      });

      expect(generateSpy).toHaveBeenLastCalledWith(
        expect.objectContaining({
          preferredType: 'amrap',
          durationMin: 12.5
        })
      );

      vi.useRealTimers();
    });

    it('mostra errore esplicito e blocca la generazione su input invalido senza coercizioni silenziose', () => {
      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
      vi.useFakeTimers();

      renderWithProviders(<MetconGeneratorModal isOpen={true} onClose={vi.fn()} />);
      const generateSpy = vi.spyOn(metconGenerator, 'generateRandomMetcon');
      const generateBtn = screen.getByRole('button', { name: /Genera Nuovo Metcon/i });

      fireEvent.click(screen.getByRole('button', { name: /Filtri/i }));
      const customInput = screen.getByLabelText(/Durata target \/ cap/i) as HTMLInputElement;

      for (const bad of ['0', '-5', 'abc']) {
        fireEvent.change(customInput, { target: { value: bad } });
        expect(customInput.value).toBe(bad);
        expect(screen.getByRole('alert')).toBeInTheDocument();
        expect(generateBtn).toBeDisabled();
      }

      fireEvent.click(generateBtn);
      act(() => {
        vi.advanceTimersByTime(200);
      });
      expect(generateSpy).not.toHaveBeenCalled();

      // Ripristino valido riabilita il pulsante
      fireEvent.change(customInput, { target: { value: '6' } });
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(generateBtn).not.toBeDisabled();

      vi.useRealTimers();
    });
  });
});


