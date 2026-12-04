// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '../context/ThemeContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { HeartRateProvider } from '../context/HeartRateContext';
import { WeightTrackingView } from '../components/WeightTrackingView';
import { VariantSelectorModal } from '../components/VariantSelectorModal';
import App from '../App';
import { ProgressionModal } from '../components/ProgressionModal';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { classifyExerciseSemantics } from '../utils/exerciseSemantics';
import {
  buildVariantPresentation,
  isBodyweightStrengthVariant
} from '../utils/weightTrackingPresentation';
import {
  rebuildVariantWeightsFromHistory,
  reconcileActiveProgressionAfterSessionDelete
} from '../utils/weightStats';
import { STORAGE_KEYS } from '../utils/storagePersistence';
import type {
  ActiveProgressionPlan,
  CardioUserProfile,
  ExerciseVariant,
  WorkoutSessionLog
} from '../types/workout';

const DEFAULT_PROFILE: CardioUserProfile = {
  gender: 'uomo',
  weightKg: 75,
  heightCm: 175,
  age: 30
};

function renderWithProviders(ui: React.ReactElement) {
  return render(
    <ThemeProvider>
      <WorkoutProvider>
        <HeartRateProvider>{ui}</HeartRateProvider>
      </WorkoutProvider>
    </ThemeProvider>
  );
}

describe('FASE C.5.2 — Microcorrezioni semantiche e protezione dei dati legacy', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  describe('C5.2-01 — Filtro "Corpo libero" nel Weight Tracking e VariantSelectorModal', () => {
    it('classifica isBodyweightStrengthVariant solo per forza dinamica a corpo libero escludendo isometrici, conditioning/core, cardio BW, carry e metadati insufficienti', () => {
      const byId = (id: string) => INITIAL_EXERCISE_VARIANTS.find(v => v.id === id)!;

      // Inclusi: forza dinamica a corpo libero
      const dynamicIds = [
        'trazioni_sbarra',
        'trazioni_chinup',
        'push_up',
        'push_up_piedi_rialzati',
        'hand_release_pushup',
        'australian_row',
        'air_squat_fermo',
        'dip_panche'
      ];
      for (const id of dynamicIds) {
        const variant = byId(id);
        expect(isBodyweightStrengthVariant(variant)).toBe(true);
        expect(classifyExerciseSemantics(variant).isDynamicBodyweightStrength).toBe(true);
      }

      // Esclusi: isometrici (plank, side plank), conditioning/plyo/core, cardio BW, carry
      const excludedIds = [
        'plank_isometrico',
        'burpees_over_bar',
        'burpee_box_jump',
        'box_jump',
        'sit_up',
        'v_up',
        'toes_to_bar',
        'knee_raise_sbarra',
        'knee_to_elbows',
        'shuttle_run_metcon',
        'jump_rope_du',
        'farmer_walk',
        'farmer_walk_suitcase',
        'farmer_walk_rack',
        'dball_carry'
      ];
      for (const id of excludedIds) {
        const variant = byId(id);
        expect(isBodyweightStrengthVariant(variant)).toBe(false);
        expect(classifyExerciseSemantics(variant).isDynamicBodyweightStrength).toBe(false);
      }

      // Custom Side plank (sia con secondi sia con metadata funzionale/ripetizioni)
      const sidePlankSec: Partial<ExerciseVariant> = {
        id: 'custom_side_plank',
        name: 'Side plank',
        equipment: 'corpo libero',
        category: 'core',
        defaultUnit: 'secondi'
      };
      const sidePlankNoSec: Partial<ExerciseVariant> = {
        id: 'custom_side_plank_2',
        name: 'Side plank',
        equipment: 'corpo libero',
        category: 'funzionale',
        defaultUnit: 'ripetizioni'
      };
      expect(isBodyweightStrengthVariant(sidePlankSec)).toBe(false);
      expect(isBodyweightStrengthVariant(sidePlankNoSec)).toBe(false);

      // supportsBodyweightBiomechanicsInUi resta attivo per gli isometrici BW (nessuna regressione presentazione carico)
      expect(classifyExerciseSemantics(byId('plank_isometrico')).supportsBodyweightBiomechanicsInUi).toBe(true);
      expect(classifyExerciseSemantics(sidePlankSec).supportsBodyweightBiomechanicsInUi).toBe(true);

      // Metadati insufficienti/ambigui: mai promossi a forza dinamica BW
      expect(isBodyweightStrengthVariant({})).toBe(false);
      expect(isBodyweightStrengthVariant({ id: 'x', name: 'Esercizio custom' })).toBe(false);
      expect(
        isBodyweightStrengthVariant({
          id: 'custom_bw_amb',
          name: 'Skill sconosciuta',
          equipment: 'corpo libero'
        })
      ).toBe(false);
      expect(
        isBodyweightStrengthVariant({
          id: 'custom_trazioni_no_meta',
          name: 'Trazioni custom'
        })
      ).toBe(false);
    });

    it('WeightTrackingView esclude Plank/Burpees/Box jump/Sit-up/Cardio BW/Carry dal filtro "Corpo libero" preservando storico e presentazione di Plank in Tutti/Core', () => {
      let workoutRef!: ReturnType<typeof useWorkout>;
      const Probe = () => {
        workoutRef = useWorkout();
        return <WeightTrackingView />;
      };

      renderWithProviders(<Probe />);

      // Registra una prestazione storica reale su Plank prima di filtrare
      act(() => {
        workoutRef.recordExerciseSetWeight('plank_isometrico', 10, 60);
      });

      // Filtro "Corpo libero": include solo forza dinamica BW
      fireEvent.click(screen.getByRole('button', { name: 'Corpo libero' }));

      expect(screen.getByRole('article', { name: 'Trazioni alla sbarra' })).toBeInTheDocument();
      expect(screen.getByRole('article', { name: 'Push-up (piegamenti a terra)' })).toBeInTheDocument();
      expect(
        screen.getByRole('article', { name: 'Australian row (Rematore inverso alla sbarra bassa)' })
      ).toBeInTheDocument();
      expect(screen.getByRole('article', { name: 'Dip tra panche (o push-up stretti)' })).toBeInTheDocument();

      expect(screen.queryByRole('article', { name: 'Plank (a terra o zavorrato)' })).not.toBeInTheDocument();
      expect(screen.queryByRole('article', { name: 'Burpees over the bar / manubrio' })).not.toBeInTheDocument();
      expect(
        screen.queryByRole('article', { name: 'Box jump (Salto su box pliometrico 60/50cm)' })
      ).not.toBeInTheDocument();
      expect(screen.queryByRole('article', { name: 'Sit-up a terra' })).not.toBeInTheDocument();
      expect(
        screen.queryByRole('article', { name: 'Corsa a navetta (Shuttle run 10m sprint)' })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('article', { name: 'Salto con la corda veloce / Double unders' })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('article', { name: 'Farmer walk (manubri o kettlebell)' })
      ).not.toBeInTheDocument();

      // Lo storico di Plank NON viene cancellato né nascosto nelle viste pertinenti ("Core" e "Tutti")
      fireEvent.click(screen.getByRole('button', { name: 'Core' }));
      const plankCoreCard = screen.getByRole('article', { name: 'Plank (a terra o zavorrato)' });
      expect(plankCoreCard).toBeInTheDocument();
      expect(within(plankCoreCard).getAllByText(/\+10 kg/i).length).toBeGreaterThanOrEqual(1);
      expect(within(plankCoreCard).getAllByText('60 s')).toHaveLength(2);

      const plankStats = workoutRef.variantWeights['plank_isometrico'];
      expect(plankStats).toBeDefined();
      expect(plankStats.history).toHaveLength(1);
      const plankVariant = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'plank_isometrico')!;
      const presentation = buildVariantPresentation({
        variant: plankVariant,
        stats: plankStats,
        userProfile: DEFAULT_PROFILE,
        prsResetAt: null,
        estimated1RM: 0
      });
      expect(presentation.state).toBe('recorded_no_1rm');
      expect(presentation.kpi1SubLabel).toBe('+10 kg zav.');
      expect(presentation.kpi2Value).toContain('+10 kg');
      expect(presentation.kpi3Value).toBe('60 s');
    });

    it('VariantSelectorModal applica la stessa semantica nel filtro "Corpo libero"', () => {
      renderWithProviders(
        <VariantSelectorModal
          currentVariantId="trazioni_sbarra"
          pattern="pullup"
          isOpen={true}
          onClose={vi.fn()}
          onSelect={vi.fn()}
        />
      );

      fireEvent.click(screen.getByRole('button', { name: /^Corpo libero \(/i }));

      expect(screen.getByText('Trazioni alla sbarra')).toBeInTheDocument();
      expect(screen.getByText('Push-up (piegamenti a terra)')).toBeInTheDocument();
      expect(screen.queryByText('Plank (a terra o zavorrato)')).not.toBeInTheDocument();
      expect(screen.queryByText('Burpees over the bar / manubrio')).not.toBeInTheDocument();
      expect(screen.queryByText('Box jump (Salto su box pliometrico 60/50cm)')).not.toBeInTheDocument();
      expect(screen.queryByText('Sit-up a terra')).not.toBeInTheDocument();
      expect(screen.queryByText('Corsa a navetta (Shuttle run 10m sprint)')).not.toBeInTheDocument();
      expect(screen.queryByText('Farmer walk (manubri o kettlebell)')).not.toBeInTheDocument();
    });
  });

  describe('C5.2-02 — Conservazione prudenziale di latestEstimated1RM per varianti non risolte', () => {
    function buildPlan(lifts: ActiveProgressionPlan['lifts']): ActiveProgressionPlan {
      return {
        id: 'prog_c52_test',
        approachId: 'tidow_distribuito',
        approachName: 'TiDow',
        startedAt: '2026-11-01T10:00:00.000Z',
        totalWeeks: 6,
        daysPerWeek: 2,
        currentWeek: 1,
        currentDayInWeek: 1,
        status: 'active',
        completedSessions: [],
        lastFeedback: {
          date: '2026-11-05T10:00:00.000Z',
          adherencePct: 100,
          tone: 'on_track',
          message: 'OK',
          suggestion: 'Continua così.'
        },
        lifts
      };
    }

    it('Scenario 1 — Variante risolta e idonea (back_squat): calcola e aggiorna latestEstimated1RM', () => {
      const plan = buildPlan([
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          current1RM: 100,
          target1RM: 115,
          stepKg: 2.5,
          roundingMode: 'auto'
        }
      ]);
      window.localStorage.setItem(STORAGE_KEYS.ACTIVE_PROGRESSION, JSON.stringify(plan));

      let ctx!: ReturnType<typeof useWorkout>;
      const Probe = () => {
        ctx = useWorkout();
        return null;
      };
      renderWithProviders(<Probe />);

      act(() => {
        ctx.startProgressionSession(1, 1);
      });

      act(() => {
        ctx.updateActiveSession(prev => ({
          ...prev,
          exerciseLogs: prev.exerciseLogs.map(log => ({
            ...log,
            sets: log.sets.map(s => ({
              ...s,
              actualWeight: 100,
              actualReps: 5,
              completed: true
            }))
          }))
        }));
      });

      act(() => {
        ctx.finishWorkout();
      });

      const updatedLift = ctx.activeProgression!.lifts.find(l => l.variantId === 'back_squat')!;
      expect(updatedLift.latestEstimated1RM).toBeGreaterThan(110);
      const summary = ctx.activeProgression!.completedSessions[0].liftsSummary.find(
        s => s.variantId === 'back_squat'
      )!;
      expect(summary.bestEstimated1RM).toBe(updatedLift.latestEstimated1RM);
    });

    it('Scenario 2 — Variante risolta e non idonea (plank_isometrico) con latestEstimated1RM residuo: rimuove il residuo, nessuna nuova stima e nessuna % 1RM', () => {
      const plan = buildPlan([
        {
          variantId: 'plank_isometrico',
          variantName: 'Plank (a terra o zavorrato)',
          current1RM: 50,
          target1RM: 60,
          stepKg: 2.5,
          roundingMode: 'auto',
          latestEstimated1RM: 99
        }
      ]);
      window.localStorage.setItem(STORAGE_KEYS.ACTIVE_PROGRESSION, JSON.stringify(plan));

      let ctx!: ReturnType<typeof useWorkout>;
      const Probe = () => {
        ctx = useWorkout();
        return null;
      };
      renderWithProviders(<Probe />);

      act(() => {
        ctx.startProgressionSession(1, 1);
      });

      const plankLog = ctx.activeSession!.exerciseLogs.find(l => l.variantId === 'plank_isometrico')!;
      expect(plankLog.sets.every(s => s.targetPercent === undefined)).toBe(true);

      act(() => {
        ctx.updateActiveSession(prev => ({
          ...prev,
          exerciseLogs: prev.exerciseLogs.map(log => ({
            ...log,
            sets: log.sets.map(s => ({
              ...s,
              actualWeight: 10,
              actualReps: 60,
              completed: true
            }))
          }))
        }));
      });

      act(() => {
        ctx.finishWorkout();
      });

      const updatedPlank = ctx.activeProgression!.lifts.find(
        l => l.variantId === 'plank_isometrico'
      )!;
      expect(updatedPlank.latestEstimated1RM).toBeUndefined();
      expect('latestEstimated1RM' in updatedPlank).toBe(false);
      const summary = ctx.activeProgression!.completedSessions[0].liftsSummary.find(
        s => s.variantId === 'plank_isometrico'
      )!;
      expect(summary.bestEstimated1RM).toBe(0);
    });

    it('Scenario 3 — Variante non risolta con latestEstimated1RM esistente: lo preserva intatto, non genera nuove stime, non applica % 1RM e non lo usa in ProgressionModal', () => {
      const plan = buildPlan([
        {
          variantId: 'variante_legacy_rimossa',
          variantName: 'Esercizio Legacy Rimosso',
          current1RM: 100,
          target1RM: 110,
          stepKg: 2.5,
          roundingMode: 'auto',
          latestEstimated1RM: 112.5
        },
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          current1RM: 120,
          target1RM: 130,
          stepKg: 2.5,
          roundingMode: 'auto'
        }
      ]);
      window.localStorage.setItem(STORAGE_KEYS.ACTIVE_PROGRESSION, JSON.stringify(plan));

      let ctx!: ReturnType<typeof useWorkout>;
      const Probe = () => {
        ctx = useWorkout();
        return <ProgressionModal isOpen={true} mode="overview" onClose={vi.fn()} />;
      };
      renderWithProviders(<Probe />);

      // Overview segnala esplicitamente incompatibilità % 1RM e NON mostra 112.5 come 1RM stimato verificato
      expect(screen.getByText('Non compatibile % 1RM')).toBeInTheDocument();
      expect(screen.queryByText(/112\.5/)).not.toBeInTheDocument();

      act(() => {
        ctx.startProgressionSession(1, 1);
      });

      const unresolvedLog = ctx.activeSession!.exerciseLogs.find(
        l => l.variantId === 'variante_legacy_rimossa'
      )!;
      expect(unresolvedLog.sets.every(s => s.targetPercent === undefined)).toBe(true);
      expect(unresolvedLog.notes).toContain('Variante non risolta');

      act(() => {
        ctx.updateActiveSession(prev => ({
          ...prev,
          exerciseLogs: prev.exerciseLogs.map(log => ({
            ...log,
            sets: log.sets.map(s => ({
              ...s,
              actualWeight: 95,
              actualReps: 5,
              completed: true
            }))
          }))
        }));
      });

      act(() => {
        ctx.finishWorkout();
      });

      const updatedUnresolved = ctx.activeProgression!.lifts.find(
        l => l.variantId === 'variante_legacy_rimossa'
      )!;
      expect(updatedUnresolved.latestEstimated1RM).toBe(112.5);
      const summary = ctx.activeProgression!.completedSessions[0].liftsSummary.find(
        s => s.variantId === 'variante_legacy_rimossa'
      )!;
      expect(summary.bestEstimated1RM).toBe(0);

      // Restart esclude la variante non risolta dai calcoli di ripartenza
      cleanup();
      renderWithProviders(<ProgressionModal isOpen={true} mode="restart" onClose={vi.fn()} />);
      expect(screen.getAllByText('Back squat').length).toBeGreaterThanOrEqual(1);
      expect(screen.queryByText('Esercizio Legacy Rimosso')).not.toBeInTheDocument();
      expect(screen.queryByText(/112\.5/)).not.toBeInTheDocument();
    });

    it('Scenario 4 — Variante non risolta senza latestEstimated1RM: resta undefined e la seduta si chiude regolarmente', () => {
      const plan = buildPlan([
        {
          variantId: 'variante_legacy_senza_stima',
          variantName: 'Altra Variante Eliminata',
          current1RM: 70,
          target1RM: 80,
          stepKg: 2.5,
          roundingMode: 'auto'
        }
      ]);
      window.localStorage.setItem(STORAGE_KEYS.ACTIVE_PROGRESSION, JSON.stringify(plan));

      let ctx!: ReturnType<typeof useWorkout>;
      const Probe = () => {
        ctx = useWorkout();
        return null;
      };
      renderWithProviders(<Probe />);

      act(() => {
        ctx.startProgressionSession(1, 1);
      });

      act(() => {
        ctx.updateActiveSession(prev => ({
          ...prev,
          exerciseLogs: prev.exerciseLogs.map(log => ({
            ...log,
            sets: log.sets.map(s => ({
              ...s,
              actualWeight: 60,
              actualReps: 6,
              completed: true
            }))
          }))
        }));
      });

      act(() => {
        ctx.finishWorkout();
      });

      expect(ctx.activeSession).toBeNull();
      expect(ctx.sessionLogs).toHaveLength(1);
      expect(ctx.activeProgression!.currentDayInWeek).toBe(2);
      expect(ctx.activeProgression!.completedSessions).toHaveLength(1);
      const updatedLift = ctx.activeProgression!.lifts[0];
      expect(updatedLift.latestEstimated1RM).toBeUndefined();
      expect('latestEstimated1RM' in updatedLift).toBe(false);
      expect(ctx.activeProgression!.completedSessions[0].liftsSummary[0].bestEstimated1RM).toBe(0);
    });

    it('Scenario 5 — Piano misto e integrità storico variantWeights: ogni categoria applica la propria regola senza corrompere il tracker', () => {
      const plan = buildPlan([
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          current1RM: 110,
          target1RM: 125,
          stepKg: 2.5,
          roundingMode: 'auto',
          latestEstimated1RM: 110
        },
        {
          variantId: 'plank_isometrico',
          variantName: 'Plank (a terra o zavorrato)',
          current1RM: 50,
          target1RM: 60,
          stepKg: 2.5,
          roundingMode: 'auto',
          latestEstimated1RM: 88
        },
        {
          variantId: 'variante_legacy_rimossa',
          variantName: 'Legacy Sparita',
          current1RM: 90,
          target1RM: 100,
          stepKg: 2.5,
          roundingMode: 'auto',
          latestEstimated1RM: 107.5
        },
        {
          variantId: 'panca_manubri',
          variantName: 'Panca piana con manubri',
          current1RM: 32,
          target1RM: 38,
          stepKg: 2,
          roundingMode: 'auto'
        }
      ]);
      window.localStorage.setItem(STORAGE_KEYS.ACTIVE_PROGRESSION, JSON.stringify(plan));

      let ctx!: ReturnType<typeof useWorkout>;
      const Probe = () => {
        ctx = useWorkout();
        return null;
      };
      renderWithProviders(<Probe />);

      act(() => {
        ctx.startProgressionSession(1, 1);
      });

      act(() => {
        ctx.updateActiveSession(prev => ({
          ...prev,
          exerciseLogs: prev.exerciseLogs.map(log => {
            if (log.variantId === 'back_squat') {
              return {
                ...log,
                sets: log.sets.map(s => ({
                  ...s,
                  actualWeight: 115,
                  actualReps: 5,
                  completed: true
                }))
              };
            }
            if (log.variantId === 'plank_isometrico') {
              return {
                ...log,
                sets: log.sets.map(s => ({
                  ...s,
                  actualWeight: 15,
                  actualReps: 45,
                  completed: true
                }))
              };
            }
            if (log.variantId === 'variante_legacy_rimossa') {
              return {
                ...log,
                sets: log.sets.map(s => ({
                  ...s,
                  actualWeight: 130,
                  actualReps: 5,
                  completed: true
                }))
              };
            }
            return {
              ...log,
              sets: log.sets.map(s => ({
                ...s,
                actualWeight: 30,
                actualReps: 8,
                completed: true
              }))
            };
          })
        }));
      });

      act(() => {
        ctx.finishWorkout();
      });

      const lifts = ctx.activeProgression!.lifts;
      const squat = lifts.find(l => l.variantId === 'back_squat')!;
      const plank = lifts.find(l => l.variantId === 'plank_isometrico')!;
      const unresolved = lifts.find(l => l.variantId === 'variante_legacy_rimossa')!;
      const dbPress = lifts.find(l => l.variantId === 'panca_manubri')!;

      expect(squat.latestEstimated1RM).toBeGreaterThan(110);
      expect(plank.latestEstimated1RM).toBeUndefined();
      expect('latestEstimated1RM' in plank).toBe(false);
      expect(unresolved.latestEstimated1RM).toBe(107.5);
      expect(dbPress.latestEstimated1RM).toBeGreaterThan(30);

      // Verifica ricostruzione deterministica di variantWeights coerente con lo storico
      expect(ctx.variantWeights['back_squat']?.maxWeightKg).toBe(115);
      expect(ctx.variantWeights['panca_manubri']?.maxWeightKg).toBe(30);
      expect(ctx.variantWeights['plank_isometrico']?.maxWeightKg).toBe(15);

      const rebuilt = rebuildVariantWeightsFromHistory({
        sessionLogs: ctx.sessionLogs,
        existingVariantWeights: ctx.variantWeights,
        variants: ctx.variants,
        userProfile: ctx.userProfile,
        prsResetAt: ctx.prsResetAt
      });
      expect(rebuilt['back_squat']?.maxWeightKg).toBe(115);
      expect(rebuilt['panca_manubri']?.maxWeightKg).toBe(30);
      expect(rebuilt['plank_isometrico']?.maxWeightKg).toBe(15);
    });
  });

  describe('FASE C.5.2.1 — Consolidamento protezione Estimated 1RM legacy e risoluzione coerente', () => {
    function buildC521Plan(lifts: ActiveProgressionPlan['lifts']): ActiveProgressionPlan {
      return {
        id: 'prog_c521_test',
        approachId: 'tidow_distribuito',
        approachName: 'TiDow',
        startedAt: '2026-11-01T10:00:00.000Z',
        totalWeeks: 6,
        daysPerWeek: 2,
        currentWeek: 1,
        currentDayInWeek: 1,
        status: 'active',
        completedSessions: [],
        lastFeedback: {
          date: '2026-11-05T10:00:00.000Z',
          adherencePct: 100,
          tone: 'on_track',
          message: 'OK',
          suggestion: 'Continua così.'
        },
        lifts
      };
    }

    beforeEach(() => {
      vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        configurable: true,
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

    it('Scenario 1 — deleteSessionLog su variante non risolta con latestEstimated1RM legacy lo conserva (sia su cancellazione parziale sia su ultima seduta), senza % 1RM né volume sintetico', () => {
      const plan = buildC521Plan([
        {
          variantId: 'variante_legacy_rimossa',
          variantName: 'Esercizio Legacy Rimosso',
          current1RM: 100,
          target1RM: 110,
          stepKg: 2.5,
          roundingMode: 'auto',
          latestEstimated1RM: 112.5
        }
      ]);
      window.localStorage.setItem(STORAGE_KEYS.ACTIVE_PROGRESSION, JSON.stringify(plan));

      let ctx!: ReturnType<typeof useWorkout>;
      const Probe = () => {
        ctx = useWorkout();
        return <ProgressionModal isOpen={true} mode="overview" onClose={vi.fn()} />;
      };
      renderWithProviders(<Probe />);

      // Completa seduta 1
      act(() => {
        ctx.startProgressionSession(1, 1);
      });
      expect(
        ctx.activeSession!.exerciseLogs[0].sets.every(s => s.targetPercent === undefined)
      ).toBe(true);
      act(() => {
        ctx.updateActiveSession(prev => ({
          ...prev,
          exerciseLogs: prev.exerciseLogs.map(log => ({
            ...log,
            sets: log.sets.map(s => ({ ...s, actualWeight: 95, actualReps: 5, completed: true }))
          }))
        }));
      });
      act(() => {
        ctx.finishWorkout();
      });
      const session1Id = ctx.sessionLogs[0].id;

      // Completa seduta 2
      act(() => {
        ctx.startProgressionSession(1, 2);
      });
      act(() => {
        ctx.updateActiveSession(prev => ({
          ...prev,
          exerciseLogs: prev.exerciseLogs.map(log => ({
            ...log,
            sets: log.sets.map(s => ({ ...s, actualWeight: 100, actualReps: 5, completed: true }))
          }))
        }));
      });
      act(() => {
        ctx.finishWorkout();
      });
      const session2Id = ctx.sessionLogs[0].id;
      expect(ctx.activeProgression!.completedSessions).toHaveLength(2);
      expect(ctx.variantWeights['variante_legacy_rimossa']?.history[0]?.volumeKg).toBe(0);

      // Cancella 1 di 2 sedute: latestEstimated1RM resta intatto a 112.5
      act(() => {
        ctx.deleteSessionLog(session2Id);
      });
      expect(ctx.activeProgression!.completedSessions).toHaveLength(1);
      expect(ctx.activeProgression!.lifts[0].latestEstimated1RM).toBe(112.5);
      expect(ctx.variantWeights['variante_legacy_rimossa']?.history[0]?.volumeKg).toBe(0);
      const persistedAfterFirstDelete = JSON.parse(
        window.localStorage.getItem(STORAGE_KEYS.ACTIVE_PROGRESSION)!
      ) as ActiveProgressionPlan;
      expect(persistedAfterFirstDelete.lifts[0].latestEstimated1RM).toBe(112.5);
      expect(screen.queryByText(/112\.5/)).not.toBeInTheDocument();

      // Cancella l'ultima seduta rimanente (remaining.length === 0): latestEstimated1RM resta ancora 112.5
      act(() => {
        ctx.deleteSessionLog(session1Id);
      });
      expect(ctx.activeProgression!.completedSessions).toHaveLength(0);
      expect(ctx.activeProgression!.lifts[0].latestEstimated1RM).toBe(112.5);
      expect(ctx.variantWeights['variante_legacy_rimossa']).toBeUndefined();
      const persistedAfterLastDelete = JSON.parse(
        window.localStorage.getItem(STORAGE_KEYS.ACTIVE_PROGRESSION)!
      ) as ActiveProgressionPlan;
      expect(persistedAfterLastDelete.lifts[0].latestEstimated1RM).toBe(112.5);
      expect(screen.queryByText(/112\.5/)).not.toBeInTheDocument();
    });

    it('Scenario 2 — deleteSessionLog su variante risolta e idonea ricalcola latestEstimated1RM dalle sole sedute superstiti', () => {
      const plan = buildC521Plan([
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          current1RM: 100,
          target1RM: 120,
          stepKg: 2.5,
          roundingMode: 'auto'
        }
      ]);
      window.localStorage.setItem(STORAGE_KEYS.ACTIVE_PROGRESSION, JSON.stringify(plan));

      let ctx!: ReturnType<typeof useWorkout>;
      const Probe = () => {
        ctx = useWorkout();
        return null;
      };
      renderWithProviders(<Probe />);

      // Seduta 1: 100 kg x 5 reps -> Epley ~ 116.7
      act(() => {
        ctx.startProgressionSession(1, 1);
      });
      act(() => {
        ctx.updateActiveSession(prev => ({
          ...prev,
          exerciseLogs: prev.exerciseLogs.map(log => ({
            ...log,
            sets: log.sets.map(s => ({ ...s, actualWeight: 100, actualReps: 5, completed: true }))
          }))
        }));
      });
      act(() => {
        ctx.finishWorkout();
      });
      const session1Id = ctx.sessionLogs[0].id;
      const session1Est = ctx.activeProgression!.lifts[0].latestEstimated1RM!;
      expect(session1Est).toBeGreaterThan(110);

      // Seduta 2: 130 kg x 5 reps -> Epley più alto (~ 151.7)
      act(() => {
        ctx.startProgressionSession(1, 2);
      });
      act(() => {
        ctx.updateActiveSession(prev => ({
          ...prev,
          exerciseLogs: prev.exerciseLogs.map(log => ({
            ...log,
            sets: log.sets.map(s => ({ ...s, actualWeight: 130, actualReps: 5, completed: true }))
          }))
        }));
      });
      act(() => {
        ctx.finishWorkout();
      });
      const session2Id = ctx.sessionLogs[0].id;
      const session2Est = ctx.activeProgression!.lifts[0].latestEstimated1RM!;
      expect(session2Est).toBeGreaterThan(session1Est);

      // Cancella la seduta più pesante: latestEstimated1RM torna al valore della seduta superstite
      act(() => {
        ctx.deleteSessionLog(session2Id);
      });
      expect(ctx.activeProgression!.lifts[0].latestEstimated1RM).toBe(session1Est);

      // Cancella anche l'ultima seduta: latestEstimated1RM viene rimosso
      act(() => {
        ctx.deleteSessionLog(session1Id);
      });
      expect(ctx.activeProgression!.lifts[0].latestEstimated1RM).toBeUndefined();
      expect('latestEstimated1RM' in ctx.activeProgression!.lifts[0]).toBe(false);
    });

    it('Scenario 3 — deleteSessionLog su variante risolta e non idonea (plank_isometrico) rimuove eventuali residui obsoleti di latestEstimated1RM', () => {
      const stalePlan: ActiveProgressionPlan = {
        ...buildC521Plan([
          {
            variantId: 'plank_isometrico',
            variantName: 'Plank (a terra o zavorrato)',
            current1RM: 40,
            target1RM: 50,
            stepKg: 2.5,
            roundingMode: 'auto',
            latestEstimated1RM: 99
          }
        ]),
        currentWeek: 1,
        currentDayInWeek: 2,
        completedSessions: [
          {
            sessionId: 'sess_plank_stale',
            date: '2026-11-05T10:00:00.000Z',
            weekNumber: 1,
            dayInWeek: 1,
            adherencePct: 100,
            liftsSummary: [
              {
                variantId: 'plank_isometrico',
                variantName: 'Plank (a terra o zavorrato)',
                targetVolumeKg: 0,
                actualVolumeKg: 0,
                completedSets: 3,
                totalSets: 3,
                adherencePct: 100,
                bestEstimated1RM: 99
              }
            ]
          }
        ]
      };
      const staleSession: WorkoutSessionLog = {
        id: 'sess_plank_stale',
        routineId: 'progression_session',
        routineTitle: 'TiDow · Sett. 1 G1',
        date: '2026-11-05T10:00:00.000Z',
        startTime: Date.parse('2026-11-05T09:30:00.000Z'),
        endTime: Date.parse('2026-11-05T10:00:00.000Z'),
        durationSec: 1800,
        completed: true,
        totalActualRestSec: 0,
        averageRestSec: 0,
        restPeriods: [],
        exerciseLogs: [
          {
            variantId: 'plank_isometrico',
            variantName: 'Plank (a terra o zavorrato)',
            isFondamentale: false,
            isStandalone: true,
            sets: [
              {
                setNumber: 1,
                targetWeight: 10,
                actualWeight: 10,
                targetReps: 60,
                actualReps: 60,
                completed: true
              }
            ]
          }
        ]
      };

      // Verifica diretta del reconciler anche con un'ulteriore seduta superstite recante bestEstimated1RM obsoleto
      const unitReconciled = reconcileActiveProgressionAfterSessionDelete(
        {
          ...stalePlan,
          completedSessions: [
            ...stalePlan.completedSessions,
            {
              ...stalePlan.completedSessions[0],
              sessionId: 'sess_plank_other',
              dayInWeek: 2
            }
          ]
        },
        'sess_plank_stale',
        INITIAL_EXERCISE_VARIANTS
      )!;
      expect(unitReconciled.lifts[0].latestEstimated1RM).toBeUndefined();
      expect('latestEstimated1RM' in unitReconciled.lifts[0]).toBe(false);

      // Verifica end-to-end tramite WorkoutContext.deleteSessionLog
      window.localStorage.setItem(STORAGE_KEYS.ACTIVE_PROGRESSION, JSON.stringify(stalePlan));
      window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([staleSession]));

      let ctx!: ReturnType<typeof useWorkout>;
      const Probe = () => {
        ctx = useWorkout();
        return null;
      };
      renderWithProviders(<Probe />);

      act(() => {
        ctx.deleteSessionLog('sess_plank_stale');
      });

      const updatedPlank = ctx.activeProgression!.lifts[0];
      expect(updatedPlank.latestEstimated1RM).toBeUndefined();
      expect('latestEstimated1RM' in updatedPlank).toBe(false);
    });

    it('Scenario 4 — Piano misto con 4 categorie: integrità in finishWorkout, rebuildVariantWeightsFromHistory e deleteSessionLog', () => {
      const plan = buildC521Plan([
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          current1RM: 110,
          target1RM: 125,
          stepKg: 2.5,
          roundingMode: 'auto',
          latestEstimated1RM: 110
        },
        {
          variantId: 'plank_isometrico',
          variantName: 'Plank (a terra o zavorrato)',
          current1RM: 50,
          target1RM: 60,
          stepKg: 2.5,
          roundingMode: 'auto',
          latestEstimated1RM: 88
        },
        {
          variantId: 'variante_legacy_rimossa',
          variantName: 'Legacy Sparita Con Stima',
          current1RM: 90,
          target1RM: 100,
          stepKg: 2.5,
          roundingMode: 'auto',
          latestEstimated1RM: 107.5
        },
        {
          variantId: 'variante_legacy_senza_stima',
          variantName: 'Legacy Sparita Senza Stima',
          current1RM: 70,
          target1RM: 80,
          stepKg: 2.5,
          roundingMode: 'auto'
        }
      ]);
      window.localStorage.setItem(STORAGE_KEYS.ACTIVE_PROGRESSION, JSON.stringify(plan));

      let ctx!: ReturnType<typeof useWorkout>;
      const Probe = () => {
        ctx = useWorkout();
        return null;
      };
      renderWithProviders(<Probe />);

      // Seduta 1
      act(() => {
        ctx.startProgressionSession(1, 1);
      });
      act(() => {
        ctx.updateActiveSession(prev => ({
          ...prev,
          exerciseLogs: prev.exerciseLogs.map(log => {
            if (log.variantId === 'back_squat') {
              return {
                ...log,
                sets: log.sets.map(s => ({ ...s, actualWeight: 115, actualReps: 5, completed: true }))
              };
            }
            if (log.variantId === 'plank_isometrico') {
              return {
                ...log,
                sets: log.sets.map(s => ({ ...s, actualWeight: 15, actualReps: 45, completed: true }))
              };
            }
            if (log.variantId === 'variante_legacy_rimossa') {
              return {
                ...log,
                sets: log.sets.map(s => ({ ...s, actualWeight: 130, actualReps: 5, completed: true }))
              };
            }
            return {
              ...log,
              sets: log.sets.map(s => ({ ...s, actualWeight: 60, actualReps: 6, completed: true }))
            };
          })
        }));
      });
      act(() => {
        ctx.finishWorkout();
      });
      const sess1Id = ctx.sessionLogs[0].id;

      // Seduta 2 (con carico maggiore su back_squat così la cancellazione verifica la ricostruzione corretta)
      act(() => {
        ctx.startProgressionSession(1, 2);
      });
      act(() => {
        ctx.updateActiveSession(prev => ({
          ...prev,
          exerciseLogs: prev.exerciseLogs.map(log => {
            if (log.variantId === 'back_squat') {
              return {
                ...log,
                sets: log.sets.map(s => ({ ...s, actualWeight: 135, actualReps: 5, completed: true }))
              };
            }
            return {
              ...log,
              sets: log.sets.map(s => ({ ...s, actualWeight: 50, actualReps: 5, completed: true }))
            };
          })
        }));
      });
      act(() => {
        ctx.finishWorkout();
      });
      const sess2Id = ctx.sessionLogs[0].id;

      const rebuilt = rebuildVariantWeightsFromHistory({
        sessionLogs: ctx.sessionLogs,
        existingVariantWeights: ctx.variantWeights,
        variants: ctx.variants,
        userProfile: ctx.userProfile,
        prsResetAt: ctx.prsResetAt
      });
      expect(rebuilt['variante_legacy_rimossa']?.history[0]?.volumeKg).toBe(0);
      expect(rebuilt['variante_legacy_senza_stima']?.history[0]?.volumeKg).toBe(0);

      // Cancella la seduta 2 e verifica tutti e 4 gli stati su activeProgression
      act(() => {
        ctx.deleteSessionLog(sess2Id);
      });

      const lifts = ctx.activeProgression!.lifts;
      const squat = lifts.find(l => l.variantId === 'back_squat')!;
      const plank = lifts.find(l => l.variantId === 'plank_isometrico')!;
      const unresolvedWithEst = lifts.find(l => l.variantId === 'variante_legacy_rimossa')!;
      const unresolvedWithoutEst = lifts.find(l => l.variantId === 'variante_legacy_senza_stima')!;

      expect(squat.latestEstimated1RM).toBe(Math.round(115 * (1 + 5 / 30) * 10) / 10);
      expect(plank.latestEstimated1RM).toBeUndefined();
      expect('latestEstimated1RM' in plank).toBe(false);
      expect(unresolvedWithEst.latestEstimated1RM).toBe(107.5);
      expect(unresolvedWithoutEst.latestEstimated1RM).toBeUndefined();
      expect('latestEstimated1RM' in unresolvedWithoutEst).toBe(false);
      expect(ctx.activeProgression!.completedSessions).toHaveLength(1);
      expect(ctx.activeProgression!.completedSessions[0].sessionId).toBe(sess1Id);
    });

    it('Scenario 5 — Persistenza serializzata in localStorage di activeProgression preserva latestEstimated1RM legacy senza introdurre % 1RM', () => {
      const plan = buildC521Plan([
        {
          variantId: 'variante_legacy_rimossa',
          variantName: 'Legacy Serializzata',
          current1RM: 100,
          target1RM: 110,
          stepKg: 2.5,
          roundingMode: 'auto',
          latestEstimated1RM: 112.5
        }
      ]);
      window.localStorage.setItem(STORAGE_KEYS.ACTIVE_PROGRESSION, JSON.stringify(plan));

      let ctx!: ReturnType<typeof useWorkout>;
      const Probe = () => {
        ctx = useWorkout();
        return null;
      };
      renderWithProviders(<Probe />);

      act(() => {
        ctx.startProgressionSession(1, 1);
      });
      act(() => {
        ctx.updateActiveSession(prev => ({
          ...prev,
          exerciseLogs: prev.exerciseLogs.map(log => ({
            ...log,
            sets: log.sets.map(s => ({ ...s, actualWeight: 90, actualReps: 5, completed: true }))
          }))
        }));
      });
      act(() => {
        ctx.finishWorkout();
      });

      const persistedRaw = window.localStorage.getItem(STORAGE_KEYS.ACTIVE_PROGRESSION);
      expect(persistedRaw).not.toBeNull();
      const persisted = JSON.parse(persistedRaw!) as ActiveProgressionPlan;
      expect(persisted.lifts[0].latestEstimated1RM).toBe(112.5);

      act(() => {
        ctx.startProgressionSession(1, 2);
      });
      expect(
        ctx.activeSession!.exerciseLogs[0].sets.every(s => s.targetPercent === undefined)
      ).toBe(true);
    });

    it('Scenario 6 — ProgressionModal pulsanti Incrementa (+2,5) e Alleggerisci (-2,5) non toccano varianti non risolte e non usano 112.5', () => {
      const plan = buildC521Plan([
        {
          variantId: 'variante_legacy_rimossa',
          variantName: 'Esercizio Legacy Rimosso',
          current1RM: 100,
          target1RM: 110,
          stepKg: 2.5,
          roundingMode: 'auto',
          latestEstimated1RM: 112.5
        },
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          current1RM: 120,
          target1RM: 130,
          stepKg: 2.5,
          roundingMode: 'auto'
        }
      ]);
      window.localStorage.setItem(STORAGE_KEYS.ACTIVE_PROGRESSION, JSON.stringify(plan));

      let ctx!: ReturnType<typeof useWorkout>;
      const Probe = () => {
        ctx = useWorkout();
        return <ProgressionModal isOpen={true} mode="overview" onClose={vi.fn()} />;
      };
      renderWithProviders(<Probe />);

      fireEvent.click(screen.getByRole('button', { name: 'Incrementa (+2,5)' }));
      expect(ctx.activeProgression!.lifts.find(l => l.variantId === 'back_squat')!.current1RM).toBe(122.5);
      const afterInc = ctx.activeProgression!.lifts.find(
        l => l.variantId === 'variante_legacy_rimossa'
      )!;
      expect(afterInc.current1RM).toBe(100);
      expect(afterInc.target1RM).toBe(110);
      expect(afterInc.latestEstimated1RM).toBe(112.5);
      expect(screen.queryByText(/112\.5/)).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Alleggerisci (-2,5)' }));
      expect(ctx.activeProgression!.lifts.find(l => l.variantId === 'back_squat')!.current1RM).toBe(120);
      const afterDec = ctx.activeProgression!.lifts.find(
        l => l.variantId === 'variante_legacy_rimossa'
      )!;
      expect(afterDec.current1RM).toBe(100);
      expect(afterDec.target1RM).toBe(110);
      expect(afterDec.latestEstimated1RM).toBe(112.5);

      // Anche nel tab Calendario la variante non risolta non mostra percentuali % 1RM
      fireEvent.click(screen.getByRole('button', { name: /Piano Sett\. 1–6/i }));
      expect(
        screen.getAllByText('Percentuali % 1RM non applicabili a questo esercizio legacy').length
      ).toBeGreaterThanOrEqual(1);
    });

    it('Scenario 7a (positivo) — ID obsoleto con variantName esattamente corrispondente ("Back squat") viene risolto coerentemente tra App, ProgressionModal e WorkoutContext', () => {
      const legacyIdExactNamePlan = buildC521Plan([
        {
          variantId: 'legacy_squat_id_obsoleto',
          variantName: 'Back squat',
          current1RM: 100,
          target1RM: 110,
          stepKg: 2.5,
          roundingMode: 'auto'
        }
      ]);
      window.localStorage.setItem(
        STORAGE_KEYS.ACTIVE_PROGRESSION,
        JSON.stringify(legacyIdExactNamePlan)
      );

      // 1. Verifica App card e ProgressionModal (Overview + Calendario)
      render(<App />);
      expect(screen.queryByText(/Non idoneo a % 1RM/i)).not.toBeInTheDocument();
      expect(screen.getByText('Back squat')).toBeInTheDocument();
      expect(screen.getByText(/100 →/)).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /Piano & Obiettivi/i }));
      expect(screen.queryByText('Non compatibile % 1RM')).not.toBeInTheDocument();
      expect(screen.getByText('1RM base (kg)')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /Piano Sett\. 1–6/i }));
      expect(
        screen.queryByText('Percentuali % 1RM non applicabili a questo esercizio legacy')
      ).not.toBeInTheDocument();

      // 2. Verifica esecuzione sessione e chiusura in WorkoutContext
      cleanup();
      let ctx!: ReturnType<typeof useWorkout>;
      const Probe = () => {
        ctx = useWorkout();
        return null;
      };
      renderWithProviders(<Probe />);

      act(() => {
        ctx.startProgressionSession(1, 1);
      });
      const squatLog = ctx.activeSession!.exerciseLogs[0];
      expect(squatLog.sets.some(s => typeof s.targetPercent === 'number' && s.targetPercent > 0)).toBe(
        true
      );

      act(() => {
        ctx.updateActiveSession(prev => ({
          ...prev,
          exerciseLogs: prev.exerciseLogs.map(log => ({
            ...log,
            sets: log.sets.map(s => ({ ...s, actualWeight: 105, actualReps: 5, completed: true }))
          }))
        }));
      });
      act(() => {
        ctx.finishWorkout();
      });

      const updatedLift = ctx.activeProgression!.lifts[0];
      expect(updatedLift.latestEstimated1RM).toBe(Math.round(105 * (1 + 5 / 30) * 10) / 10);
    });

    it('Scenario 7b (negativo) — ID obsoleto con variantName solo simile ("Back squat pausa lunga legacy") NON fa fallback fuzzy', () => {
      const fuzzyCandidatePlan = buildC521Plan([
        {
          variantId: 'legacy_squat_id_simile',
          variantName: 'Back squat pausa lunga legacy',
          current1RM: 100,
          target1RM: 110,
          stepKg: 2.5,
          roundingMode: 'auto',
          latestEstimated1RM: 105
        }
      ]);
      window.localStorage.setItem(
        STORAGE_KEYS.ACTIVE_PROGRESSION,
        JSON.stringify(fuzzyCandidatePlan)
      );

      render(<App />);
      expect(screen.getByText(/Non idoneo a % 1RM \(piano legacy\)/i)).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /Piano & Obiettivi/i }));
      expect(screen.getByText('Non compatibile % 1RM')).toBeInTheDocument();
      expect(screen.queryByText(/105/)).not.toBeInTheDocument();

      cleanup();
      let ctx!: ReturnType<typeof useWorkout>;
      const Probe = () => {
        ctx = useWorkout();
        return null;
      };
      renderWithProviders(<Probe />);

      act(() => {
        ctx.startProgressionSession(1, 1);
      });
      const unresolvedLog = ctx.activeSession!.exerciseLogs[0];
      expect(unresolvedLog.sets.every(s => s.targetPercent === undefined)).toBe(true);
      expect(unresolvedLog.notes).toContain('Variante non risolta');

      act(() => {
        ctx.updateActiveSession(prev => ({
          ...prev,
          exerciseLogs: prev.exerciseLogs.map(log => ({
            ...log,
            sets: log.sets.map(s => ({ ...s, actualWeight: 120, actualReps: 5, completed: true }))
          }))
        }));
      });
      act(() => {
        ctx.finishWorkout();
      });

      expect(ctx.activeProgression!.lifts[0].latestEstimated1RM).toBe(105);
      expect(ctx.activeProgression!.completedSessions[0].liftsSummary[0].bestEstimated1RM).toBe(0);
    });

    it('Scenario 8 — Regressione C.5.2: filtro Corpo libero continua a escludere Plank/Burpees/Box jump/Sit-up/Shuttle run/Farmer walk preservando Core e Tutti', () => {
      renderWithProviders(<WeightTrackingView />);

      fireEvent.click(screen.getByRole('button', { name: 'Corpo libero' }));
      expect(screen.getByRole('article', { name: 'Trazioni alla sbarra' })).toBeInTheDocument();
      expect(screen.queryByRole('article', { name: 'Plank (a terra o zavorrato)' })).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Tutti' }));
      expect(screen.getByRole('article', { name: 'Plank (a terra o zavorrato)' })).toBeInTheDocument();
      expect(screen.getByRole('article', { name: 'Farmer walk (manubri o kettlebell)' })).toBeInTheDocument();
    });
  });
});
