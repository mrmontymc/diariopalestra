// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MetconCustomizerModal } from '../components/MetconCustomizerModal';
import { MetconGeneratorModal } from '../components/MetconGeneratorModal';
import { RoutineEditorModal } from '../components/RoutineEditorModal';
import { HeartRateProvider } from '../context/HeartRateContext';
import { TabUiStateProvider } from '../context/TabUiStateContext';
import { ThemeProvider } from '../context/ThemeContext';
import { ToastProvider } from '../context/ToastContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { DEFAULT_WEEKLY_ROUTINES } from '../data/defaultProgram';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import type {
  MetconResultLog,
  WorkoutRoutine,
  WorkoutSessionLog
} from '../types/workout';
import * as metconContextAnalyzerModule from '../utils/metconContextAnalyzer';
import * as metconGeneratorModule from '../utils/metconGenerator';
import { normalizeVariantMetconMetadata } from '../utils/metconCatalog';
import { createMetconInventoryFromPreset } from '../utils/metconInventory';
import { writePersistedMetconInventory } from '../utils/metconInventoryStorage';
import { CONDITIONING_PROFILE_REGISTRY } from '../utils/metconProfiles';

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

function makeRoutineFixture(overrides?: Partial<WorkoutRoutine>): WorkoutRoutine {
  const base = DEFAULT_WEEKLY_ROUTINES[0];
  return {
    ...base,
    id: 'routine_m42_test',
    title: 'Scheda Test M.4.2',
    superSets: base.superSets.map(s => ({
      ...s,
      primary: { ...s.primary },
      secondary: { ...s.secondary }
    })),
    standaloneExercises: base.standaloneExercises ? [...base.standaloneExercises] : [],
    ...overrides
  };
}

function makeActiveSessionFixture(overrides?: Partial<WorkoutSessionLog>): WorkoutSessionLog {
  return {
    id: 'session_m42_live',
    routineId: 'custom_free',
    routineTitle: 'Seduta Attiva M.4.2',
    date: '2026-12-22',
    startTime: Date.now() - 900_000,
    durationSec: 900,
    completed: false,
    totalActualRestSec: 90,
    averageRestSec: 90,
    restPeriods: [],
    exerciseLogs: [
      {
        variantId: 'back_squat',
        variantName: 'Back Squat Bilanciere',
        isFondamentale: true,
        isStandalone: true,
        sets: [
          {
            setNumber: 1,
            targetWeight: 100,
            actualWeight: 100,
            targetReps: 5,
            actualReps: 5,
            completed: true
          }
        ]
      }
    ],
    ...overrides
  };
}

describe('FASE M.4.2 — UI Integration, Generation Options & Input Integrity', () => {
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
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('1 & 4 & 7 & 8. MetconGeneratorModal: default standalone_default (Aerobic Endurance), selezione profilo esplicita, profileSource e filteredUnsupportedProfileFormats', () => {
    vi.useFakeTimers();
    writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
    const genSpy = vi.spyOn(metconGeneratorModule, 'generateRandomMetcon');

    renderWithProviders(<MetconGeneratorModal isOpen={true} onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: /Cardio & Funzionale/i });

    // Mount iniziale standalone senza profilo esplicito -> profilo undefined al motore -> standalone_default + aerobic_endurance
    expect(genSpy).toHaveBeenCalledTimes(1);
    const mountOpts = genSpy.mock.calls[0]?.[0];
    expect(mountOpts?.mode).toBe('standalone');
    expect(mountOpts?.profileId).toBeUndefined();
    expect(mountOpts?.intensity).toBeUndefined();
    expect(mountOpts?.userLevel).toBe('intermediate');

    const mountRes = genSpy.mock.results[0]?.value as metconGeneratorModule.GeneratedMetcon;
    expect(mountRes.status).toBe('complete');
    expect(mountRes.profileSource).toBe('standalone_default');
    expect(mountRes.profileId).toBe('aerobic_endurance');

    // UI espone chiaramente standalone_default (Aerobic Endurance) e l'avviso per rounds_cap non supportato
    const defaultProfileBanner = within(dialog).getByTestId('generator-profile-source');
    expect(defaultProfileBanner).toHaveAttribute('data-profile-source', 'standalone_default');
    expect(defaultProfileBanner).toHaveTextContent(/Aerobic Endurance/i);
    expect(defaultProfileBanner).toHaveTextContent(
      CONDITIONING_PROFILE_REGISTRY.aerobic_endurance.label
    );

    const unsupportedNotice = within(dialog).getByTestId('generator-unsupported-formats-notice');
    expect(unsupportedNotice).toHaveTextContent(/Giri a tempo/i);
    expect(unsupportedNotice).toHaveTextContent(/non sono state applicate/i);
    expect(unsupportedNotice.textContent).not.toMatch(/rounds_cap|\[|\]/);

    // Apri filtri e seleziona esplicitamente power_sprint
    fireEvent.click(within(dialog).getByRole('button', { name: /Filtri/i }));
    const profileSelect = within(dialog).getByLabelText('Profilo di condizionamento');
    fireEvent.change(profileSelect, { target: { value: 'power_sprint' } });

    fireEvent.click(within(dialog).getByRole('button', { name: /Genera Nuovo Metcon/i }));
    act(() => {
      vi.advanceTimersByTime(150);
    });

    expect(genSpy).toHaveBeenCalledTimes(2);
    expect(genSpy.mock.calls[1]?.[0]?.profileId).toBe('power_sprint');

    const explicitRes = genSpy.mock.results[1]?.value as metconGeneratorModule.GeneratedMetcon;
    expect(explicitRes.status).toBe('complete');
    expect(explicitRes.profileSource).toBe('explicit_user');
    expect(explicitRes.profileId).toBe('power_sprint');

    const explicitBanner = within(dialog).getByTestId('generator-profile-source');
    expect(explicitBanner).toHaveAttribute('data-profile-source', 'explicit_user');
    expect(explicitBanner).toHaveTextContent(
      CONDITIONING_PROFILE_REGISTRY.power_sprint.label
    );

    // power_sprint preferisce tabata (non supportato): deve comparire l'avviso su Tabata, mai presentato come formato generato
    const tabataNotice = within(dialog).getByTestId('generator-unsupported-formats-notice');
    expect(tabataNotice).toHaveTextContent(/Tabata/i);
    expect(tabataNotice).toHaveTextContent(/non sono state applicate/i);
    expect(['amrap', 'for_time', 'emom']).toContain(explicitRes.type);
  });

  it('2 & 3. Selezione intensity (controlled/peak) e userLevel (beginner/advanced) si propagano al motore e producono effetti reali su istruzioni e complessità', () => {
    vi.useFakeTimers();
    writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
    const genSpy = vi.spyOn(metconGeneratorModule, 'generateRandomMetcon');

    renderWithProviders(<MetconGeneratorModal isOpen={true} onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: /Cardio & Funzionale/i });

    fireEvent.click(within(dialog).getByRole('button', { name: /Filtri/i }));

    // 1. Intensity = controlled, userLevel = beginner
    fireEvent.change(within(dialog).getByLabelText('Intensità generatore'), {
      target: { value: 'controlled' }
    });
    fireEvent.change(within(dialog).getByLabelText('Livello utente generatore'), {
      target: { value: 'beginner' }
    });

    fireEvent.click(within(dialog).getByRole('button', { name: /Genera Nuovo Metcon/i }));
    act(() => {
      vi.advanceTimersByTime(150);
    });

    const callBeginner = genSpy.mock.calls[1]?.[0];
    expect(callBeginner?.intensity).toBe('controlled');
    expect(callBeginner?.userLevel).toBe('beginner');

    const resBeginner = genSpy.mock.results[1]?.value as metconGeneratorModule.GeneratedMetcon;
    expect(resBeginner.status).toBe('complete');
    expect(resBeginner.intensity).toBe('controlled');
    expect(resBeginner.instructions).toMatch(/Ritmo controllato/i);
    expect(resBeginner.instructions).not.toContain('RPE 8');

    // Nessun movimento generato con userLevel='beginner' può avere complessità > beginner o technical_skill_required
    for (const mov of resBeginner.allMovements) {
      const variant = INITIAL_EXERCISE_VARIANTS.find(v => v.id === mov.variantId);
      if (variant) {
        const meta = normalizeVariantMetconMetadata(variant);
        expect(meta.metadata?.technicalComplexity).toBe('beginner');
        expect(meta.metadata?.eligibilityRestrictions ?? []).not.toContain(
          'technical_skill_required'
        );
      }
    }

    // 2. Intensity = peak, userLevel = advanced
    fireEvent.change(within(dialog).getByLabelText('Intensità generatore'), {
      target: { value: 'peak' }
    });
    fireEvent.change(within(dialog).getByLabelText('Livello utente generatore'), {
      target: { value: 'advanced' }
    });

    fireEvent.click(within(dialog).getByRole('button', { name: /Genera Nuovo Metcon/i }));
    act(() => {
      vi.advanceTimersByTime(150);
    });

    const callAdvanced = genSpy.mock.calls[2]?.[0];
    expect(callAdvanced?.intensity).toBe('peak');
    expect(callAdvanced?.userLevel).toBe('advanced');

    const resAdvanced = genSpy.mock.results[2]?.value as metconGeneratorModule.GeneratedMetcon;
    expect(resAdvanced.status).toBe('complete');
    expect(resAdvanced.intensity).toBe('peak');
    expect(resAdvanced.instructions).toMatch(/Ritmo di picco/i);
  });

  it('5 & 8 & 13 & 15. RoutineEditorModal: default planned (unspecified), propagazione opzioni, azzeramento su WOD SEAL e preservazione Metcon/diagnostica in caso di errore', () => {
    writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
    const genSpy = vi.spyOn(metconGeneratorModule, 'generateRandomMetcon');

    renderWithProviders(
      <RoutineEditorModal
        routine={makeRoutineFixture({ metcon: undefined })}
        isOpen={true}
        onClose={vi.fn()}
      />
    );
    const dialog = screen.getByRole('dialog', { name: /Scheda Test M\.4\.2/i });
    fireEvent.click(within(dialog).getByRole('button', { name: /Metcon \/ SEAL/i }));
    fireEvent.click(within(dialog).getByTestId('routine-open-metcon-workspace'));
    const workspace = screen.getByRole('dialog', { name: /Metcon della Scheda/i });

    // 1. Default in planned -> profileId: undefined -> profileSource === 'unspecified'
    fireEvent.click(within(workspace).getByRole('button', { name: /Genera proposta/i }));

    expect(genSpy).toHaveBeenCalledTimes(1);
    const plannedOpts = genSpy.mock.calls[0]?.[0];
    expect(plannedOpts?.mode).toBe('planned');
    expect(plannedOpts?.profileId).toBeUndefined();
    expect(plannedOpts?.intensity).toBeUndefined();
    expect(plannedOpts?.userLevel).toBe('intermediate');

    const plannedRes = genSpy.mock.results[0]?.value as metconGeneratorModule.GeneratedMetcon;
    expect(plannedRes.status).toBe('complete');
    expect(plannedRes.profileSource).toBe('unspecified');
    expect(plannedRes.profileId).toBeNull();

    const unspecifiedBanner = within(workspace).getByTestId('workspace-profile-source');
    expect(unspecifiedBanner).toHaveAttribute('data-profile-source', 'unspecified');
    expect(unspecifiedBanner).toHaveTextContent(/Nessun profilo esplicito/i);

    // 2. Selezione profilo strength_endurance + intensity challenging + userLevel advanced
    fireEvent.click(within(workspace).getByRole('button', { name: /Opzioni avanzate/i }));
    fireEvent.change(within(workspace).getByLabelText('Profilo di condizionamento'), {
      target: { value: 'strength_endurance' }
    });
    fireEvent.change(within(workspace).getByLabelText('Intensità generatore'), {
      target: { value: 'challenging' }
    });
    fireEvent.change(within(workspace).getByLabelText('Livello utente generatore'), {
      target: { value: 'advanced' }
    });

    fireEvent.click(within(workspace).getByRole('button', { name: /Rigenera proposta/i }));
    expect(genSpy).toHaveBeenCalledTimes(2);
    expect(genSpy.mock.calls[1]?.[0]).toMatchObject({
      mode: 'planned',
      profileId: 'strength_endurance',
      intensity: 'challenging',
      userLevel: 'advanced'
    });

    const explicitRes = genSpy.mock.results[1]?.value as metconGeneratorModule.GeneratedMetcon;
    expect(explicitRes.status).toBe('complete');
    expect(explicitRes.profileSource).toBe('explicit_user');

    const explicitBanner = within(workspace).getByTestId('workspace-profile-source');
    expect(explicitBanner).toHaveAttribute('data-profile-source', 'explicit_user');
    expect(explicitBanner).toHaveTextContent(
      CONDITIONING_PROFILE_REGISTRY.strength_endurance.label
    );

    // 3. Se la successiva generazione fallisce, sia il Metcon precedente che la sua diagnostica restano coerenti
    genSpy.mockReturnValueOnce({
      id: 'failed_planned',
      title: 'FAILED',
      type: 'amrap',
      durationMin: 10,
      timeCapSec: 600,
      functionalMovements: [],
      allMovements: [],
      instructions: '',
      status: 'insufficient_candidates'
    });
    fireEvent.click(within(workspace).getByRole('button', { name: /Rigenera proposta/i }));

    expect(within(workspace).getByTestId('workspace-generation-error')).toBeInTheDocument();
    expect(within(workspace).getByText(explicitRes.title)).toBeInTheDocument();
    expect(within(workspace).getByTestId('workspace-profile-source')).toHaveTextContent(
      CONDITIONING_PROFILE_REGISTRY.strength_endurance.label
    );

    // 4. Caricamento WOD dal Catalogo azzera la diagnostica transiente
    fireEvent.click(within(workspace).getByRole('tab', { name: /Catalogo WOD/i }));
    fireEvent.click(within(workspace).getByTestId('catalog-wod-card-cf_fran'));
    fireEvent.click(within(workspace).getByRole('button', { name: /Usa questo WOD/i }));
    fireEvent.click(within(workspace).getByRole('tab', { name: /Genera/i }));
    expect(within(workspace).queryByTestId('workspace-generation-diagnostics')).not.toBeInTheDocument();

    // 5. Nuova generazione poi applicazione + rimozione Metcon dalla scheda azzera la bozza
    fireEvent.click(within(workspace).getByRole('button', { name: /Genera proposta/i }));
    expect(within(workspace).getByTestId('workspace-generation-diagnostics')).toBeInTheDocument();
    fireEvent.click(within(workspace).getByRole('button', { name: /Applica alla scheda/i }));
    expect(within(dialog).getByTestId('routine-metcon-summary')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByTestId('routine-remove-metcon'));
    expect(within(dialog).getByTestId('routine-metcon-empty')).toBeInTheDocument();
  });

  it('6 & 9 & 10 & 12 & 15. MetconCustomizerModal: executed unspecified, propagazione opzioni, zero RPE 8 statico (init + applyPreset + gen), reset su preset/SEAL e blocco evidenza esecuzione', () => {
    writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
    const onApply = vi.fn<(metcon: MetconResultLog) => void>();
    const genSpy = vi.spyOn(metconGeneratorModule, 'generateRandomMetcon');

    // A. Apertura senza currentMetcon (in seduta attiva): nessuna istruzione statica con RPE 8
    const session = makeActiveSessionFixture();
    renderWithProviders(
      <MetconCustomizerModal
        isOpen={true}
        onClose={vi.fn()}
        session={session}
        onApply={onApply}
      />
    );

    const dialog = screen.getByRole('dialog', { name: /Crea o Modifica Metcon/i });

    // Verifica tutti i 4 preset: ciascuno aggiorna coerentemente instructions senza lasciare default precedenti o RPE 8
    const presetButtons = [
      /PDF Originale AMRAP 8'/i,
      /Thruster \+ Air Bike/i,
      /Pallof \+ Plank \+ SkiErg/i,
      /EMOM 10 Min/i
    ];
    const observedInstructions: string[] = [];
    for (const labelRegex of presetButtons) {
      fireEvent.click(within(dialog).getByRole('button', { name: labelRegex }));
      fireEvent.click(within(dialog).getByRole('button', { name: 'Applica alla Seduta' }));
      const appliedPreset = onApply.mock.calls[onApply.mock.calls.length - 1]?.[0];
      expect(appliedPreset.instructions).toBeTruthy();
      expect(appliedPreset.instructions).not.toContain('RPE 8');
      expect(appliedPreset.instructions).not.toMatch(/Lavoro metabolico costante/i);
      observedInstructions.push(appliedPreset.instructions!);
    }
    expect(new Set(observedInstructions).size).toBe(4);

    // B. Generazione in executed senza profilo esplicito -> unspecified
    fireEvent.click(within(dialog).getByRole('button', { name: /Genera Casuale/i }));
    expect(genSpy).toHaveBeenCalledTimes(1);
    expect(genSpy.mock.calls[0]?.[0]?.mode).toBe('executed');
    expect(genSpy.mock.calls[0]?.[0]?.profileId).toBeUndefined();

    const execRes = genSpy.mock.results[0]?.value as metconGeneratorModule.GeneratedMetcon;
    expect(execRes.profileSource).toBe('unspecified');
    expect(execRes.instructions).not.toContain('RPE 8');

    const execDiag = within(dialog).getByTestId('customizer-metcon-profile-source');
    expect(execDiag).toHaveAttribute('data-profile-source', 'unspecified');

    // C. Selezione opzioni -> propagazione al motore + cambio diagnostica, poi reset applicando preset
    fireEvent.change(within(dialog).getByLabelText('Profilo di condizionamento'), {
      target: { value: 'low_impact_aerobic' }
    });
    fireEvent.change(within(dialog).getByLabelText('Intensità generatore'), {
      target: { value: 'controlled' }
    });
    fireEvent.change(within(dialog).getByLabelText('Livello utente generatore'), {
      target: { value: 'beginner' }
    });
    fireEvent.click(within(dialog).getByRole('button', { name: /Genera Casuale/i }));

    expect(genSpy).toHaveBeenCalledTimes(2);
    expect(genSpy.mock.calls[1]?.[0]).toMatchObject({
      mode: 'executed',
      profileId: 'low_impact_aerobic',
      intensity: 'controlled',
      userLevel: 'beginner'
    });
    expect(within(dialog).getByTestId('customizer-metcon-profile-source')).toHaveAttribute(
      'data-profile-source',
      'explicit_user'
    );

    // Applicando un preset manuale la diagnostica transiente viene azzerata
    fireEvent.click(within(dialog).getByRole('button', { name: /Thruster \+ Air Bike/i }));
    expect(within(dialog).queryByTestId('customizer-metcon-generation-diagnostics')).not.toBeInTheDocument();

    // Verifica stato iniziale senza currentMetcon e senza click su preset: zero RPE 8 su Applica alla Seduta
    cleanup();
    const freshApply = vi.fn<(metcon: MetconResultLog) => void>();
    renderWithProviders(
      <MetconCustomizerModal isOpen={true} onClose={vi.fn()} onApply={freshApply} />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Applica alla Seduta' }));
    expect(freshApply.mock.calls[0]?.[0]?.instructions).not.toContain('RPE 8');

    // D. Blocco rigenerazione quando esiste evidenza di esecuzione (anche cambiando opzioni UI)
    cleanup();
    genSpy.mockClear();
    const startedMetcon: MetconResultLog = {
      title: 'AMRAP Avviato',
      type: 'amrap',
      roundsCompleted: 2,
      partialReps: 4,
      elapsedTimeSec: 320,
      executionStatus: 'started',
      sensations: '',
      timeCapSec: 600,
      movements: [{ variantId: 'push_up', name: 'Push-up', repsOrDist: '10 rip' }]
    };
    renderWithProviders(
      <MetconCustomizerModal
        isOpen={true}
        onClose={vi.fn()}
        currentMetcon={startedMetcon}
        session={makeActiveSessionFixture({ metconLog: startedMetcon })}
        onApply={vi.fn()}
      />
    );

    const protectedDialog = screen.getByRole('dialog', { name: /Crea o Modifica Metcon/i });
    fireEvent.change(within(protectedDialog).getByLabelText('Profilo di condizionamento'), {
      target: { value: 'power_sprint' }
    });
    fireEvent.click(within(protectedDialog).getByRole('button', { name: /Genera Casuale/i }));

    expect(genSpy).not.toHaveBeenCalled();
    expect(within(protectedDialog).getByTestId('customizer-metcon-execution-protection')).toBeInTheDocument();
  });

  it('11 & 14. Preserva gate R4 senza inventario e propaga playedVolleyballFriday assieme alle nuove opzioni', () => {
    vi.useFakeTimers();
    localStorage.clear();
    const genSpy = vi.spyOn(metconGeneratorModule, 'generateRandomMetcon');
    const analyzeSpy = vi.spyOn(metconContextAnalyzerModule, 'analyzeMetconContext');

    let ctxApi!: ReturnType<typeof useWorkout>;
    const Harness: React.FC = () => {
      ctxApi = useWorkout();
      return <MetconGeneratorModal isOpen={true} onClose={vi.fn()} />;
    };

    renderWithProviders(<Harness />);
    // R4: nessuna generazione automatica all'avvio senza inventario
    expect(genSpy).not.toHaveBeenCalled();

    act(() => {
      ctxApi.setMetconInventoryPreset('full_gym');
      ctxApi.setPlayedVolleyballFriday(true);
    });

    const dialog = screen.getByRole('dialog', { name: /Cardio & Funzionale/i });
    fireEvent.click(within(dialog).getByRole('button', { name: /Filtri/i }));
    fireEvent.change(within(dialog).getByLabelText('Profilo di condizionamento'), {
      target: { value: 'metabolic_threshold' }
    });

    genSpy.mockClear();
    analyzeSpy.mockClear();

    fireEvent.click(within(dialog).getByRole('button', { name: /Genera Nuovo Metcon/i }));
    act(() => {
      vi.advanceTimersByTime(150);
    });

    expect(analyzeSpy).toHaveBeenCalledTimes(1);
    expect(analyzeSpy.mock.calls[0]?.[0]?.context?.playedVolleyballFriday).toBe(true);
    expect(genSpy).toHaveBeenCalledTimes(1);
    expect(genSpy.mock.calls[0]?.[0]?.profileId).toBe('metabolic_threshold');
    expect(
      genSpy.mock.calls[0]?.[0]?.contextAnalysis?.contextualConditions.playedVolleyballFriday
    ).toBe(true);
  });
});
