// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '../context/ThemeContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { HeartRateProvider } from '../context/HeartRateContext';
import { ProgressionModal } from '../components/ProgressionModal';
import { ActiveWorkoutView } from '../components/ActiveWorkoutView';
import { WorkoutHistoryView } from '../components/WorkoutHistoryView';
import { VariantSelectorModal } from '../components/VariantSelectorModal';
import App from '../App';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { formatBlocksWithKg } from '../data/progressionPrograms';
import { classifyExerciseSemantics } from '../utils/exerciseSemantics';
import { buildExerciseSemanticSnapshot } from '../utils/semanticSnapshot';
import { getBestEstimated1RMFromStats } from '../utils/weightStats';
import { evaluateProgression } from '../utils/progression';
import { buildVariantPresentation } from '../utils/weightTrackingPresentation';
import {
  isBodyweightExerciseName,
  isBodyweightLog,
  isBodyweightVariant
} from '../utils/bodyweight';
import { STORAGE_KEYS } from '../utils/storagePersistence';
import type {
  ActiveProgressionPlan,
  CardioUserProfile,
  ExerciseLogItem,
  ExerciseVariant,
  ExerciseVariantStats,
  SetEntry,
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

function makeSession(overrides: Partial<WorkoutSessionLog> = {}): WorkoutSessionLog {
  return {
    id: 'sess_c5',
    routineId: 'r_c5',
    routineTitle: 'Seduta C5',
    dayKey: 'lun',
    date: '2026-11-20T10:00:00.000Z',
    startTime: Date.parse('2026-11-20T10:00:00.000Z'),
    endTime: Date.parse('2026-11-20T10:45:00.000Z'),
    durationSec: 2700,
    completed: true,
    exerciseLogs: [],
    totalActualRestSec: 0,
    averageRestSec: 0,
    restPeriods: [],
    ...overrides
  };
}

function makeStats(
  variantId: string,
  variantName: string,
  weight: number,
  reps: number
): ExerciseVariantStats {
  const ts = Date.parse('2026-11-18T10:00:00.000Z');
  return {
    variantId,
    variantName,
    maxWeightKg: weight,
    lastUsedWeightKg: weight,
    lastUsedReps: reps,
    lastTrainedDate: '2026-11-18T10:00:00.000Z',
    progressionStreak: 0,
    history: [
      {
        date: '2026-11-18T10:00:00.000Z',
        timestampMs: ts,
        sessionId: 'hist_1',
        source: 'session',
        sets: [{ weight, reps, completed: true }],
        maxWeight: weight,
        volumeKg: weight * reps
      }
    ]
  };
}

function makeCompletedSets(count: number, weight: number, reps: number): SetEntry[] {
  return Array.from({ length: count }, (_, idx) => ({
    setNumber: idx + 1,
    targetWeight: weight,
    actualWeight: weight,
    targetReps: reps,
    actualReps: reps,
    completed: true
  }));
}

describe('FASE C.5 — Semantica Estimated 1RM, progressione e metriche non ponderabili', () => {
  beforeEach(() => {
    window.localStorage.clear();
    if (!window.matchMedia) {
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
    }
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('A & B — classifica correttamente tutte le categorie del catalogo e blocca Estimated 1RM su non ponderabili / ambigui', () => {
    const byId = (id: string) => INITIAL_EXERCISE_VARIANTS.find(v => v.id === id)!;

    // 1. Ponderabili bilaterali e per lato
    const squat = classifyExerciseSemantics(byId('back_squat'));
    expect(squat.is1RmEligible).toBe(true);
    expect(squat.isProgressionEligible).toBe(true);
    expect(squat.displayExternalUnit).toBe('kg');
    expect(getBestEstimated1RMFromStats(makeStats('back_squat', 'Back squat', 100, 5), byId('back_squat'), DEFAULT_PROFILE, null)).toBe(116.7);

    const dbBench = classifyExerciseSemantics(byId('panca_manubri'));
    expect(dbBench.is1RmEligible).toBe(true);
    expect(dbBench.isProgressionEligible).toBe(true);
    expect(dbBench.displayExternalUnit).toBe('kg/lato');
    expect(getBestEstimated1RMFromStats(makeStats('panca_manubri', 'Panca piana con manubri', 24, 5), byId('panca_manubri'), DEFAULT_PROFILE, null)).toBe(28);

    // 2. Corpo libero forza dinamica: 1RM BW-aware consentito, progressione % NO
    for (const id of [
      'trazioni_sbarra',
      'trazioni_chinup',
      'dip_panche',
      'push_up',
      'push_up_piedi_rialzati',
      'hand_release_pushup',
      'australian_row',
      'air_squat_fermo'
    ]) {
      const sem = classifyExerciseSemantics(byId(id));
      expect(sem.isDynamicBodyweightStrength, id).toBe(true);
      expect(sem.is1RmEligible, id).toBe(true);
      expect(sem.isProgressionEligible, id).toBe(false);
    }

    // 3. Isometrici, carry, cardio, med-ball, plyo, core non ponderabile -> NO 1RM, NO progressione
    const forbiddenBoth = [
      'plank_isometrico',
      'farmer_walk',
      'farmer_walk_suitcase',
      'farmer_walk_rack',
      'dball_carry',
      'air_bike',
      'vogatore_metcon',
      'skierg',
      'tapis_roulant',
      'shuttle_run_metcon',
      'jump_rope_du',
      'wall_ball',
      'slam_ball',
      'burpees_over_bar',
      'burpee_box_jump',
      'box_jump',
      'sit_up',
      'v_up',
      'toes_to_bar',
      'knee_raise_sbarra',
      'knee_to_elbows'
    ];

    for (const id of forbiddenBoth) {
      const variant = byId(id);
      const sem = classifyExerciseSemantics(variant);
      expect(sem.is1RmEligible, `${id} is1RmEligible`).toBe(false);
      expect(sem.isProgressionEligible, `${id} isProgressionEligible`).toBe(false);
      expect(
        getBestEstimated1RMFromStats(makeStats(id, variant.name, 40, 10), variant, DEFAULT_PROFILE, null),
        `${id} getBestEstimated1RMFromStats`
      ).toBe(0);
    }

    // Carry & Wall ball in WeightTracking presentation -> recorded_no_1rm, zero 1RM stimato
    const farmerPres = buildVariantPresentation({
      variant: byId('farmer_walk'),
      stats: makeStats('farmer_walk', 'Farmer walk (pesante)', 32, 1),
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null,
      estimated1RM: 0
    });
    expect(farmerPres.state).toBe('recorded_no_1rm');
    expect(farmerPres.is1RmEligible).toBe(false);
    expect(farmerPres.kpi3Label).toBe('Ripetizioni');
    expect(farmerPres.statusMessage).toBe('Prestazioni registrate · 1RM non calcolabile');

    // 4. Varianti mancanti o ambigue -> fallback prudenziale 0
    expect(getBestEstimated1RMFromStats(makeStats('x', 'X', 80, 5), null, DEFAULT_PROFILE, null)).toBe(0);
    expect(getBestEstimated1RMFromStats(makeStats('x', 'X', 80, 5), undefined, DEFAULT_PROFILE, null)).toBe(0);
    expect(
      getBestEstimated1RMFromStats(
        makeStats('custom_bw', 'Skill Sconosciuta', 0, 12),
        { id: 'custom_bw', name: 'Skill Sconosciuta', equipment: 'corpo libero' },
        DEFAULT_PROFILE,
        null
      )
    ).toBe(0);

    // 5. Cardio body-weight tokens esclusi da isBodyweightVariant / isBodyweightExerciseName / isBodyweightLog
    expect(isBodyweightExerciseName('Corsa a navetta (Shuttle run 10m sprint)')).toBe(false);
    expect(isBodyweightExerciseName('Double under (Jump rope)')).toBe(false);
    expect(isBodyweightVariant(byId('shuttle_run_metcon'))).toBe(false);
    expect(isBodyweightVariant(byId('jump_rope_du'))).toBe(false);
    expect(isBodyweightLog({ variantId: 'shuttle_run_metcon', variantName: 'Shuttle run' }, byId('shuttle_run_metcon'))).toBe(false);
  });

  it('C — WorkoutContext.finishWorkout non salva latestEstimated1RM per esercizi non idonei e getLastRecordedWeightForVariant non mischia unità', () => {
    const legacyPlan: ActiveProgressionPlan = {
      id: 'plan_legacy_c5',
      approachId: 'tidow_distribuito',
      approachName: 'Ciclo Tidow',
      startedAt: '2026-11-01T10:00:00.000Z',
      currentWeek: 1,
      currentDayInWeek: 1,
      daysPerWeek: 2,
      totalWeeks: 4,
      status: 'active',
      lifts: [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          current1RM: 100,
          target1RM: 110,
          stepKg: 2.5
        },
        {
          variantId: 'plank_isometrico',
          variantName: 'Plank isometrico',
          current1RM: 60,
          target1RM: 75,
          stepKg: 2.5,
          latestEstimated1RM: 99
        }
      ],
      completedSessions: []
    };

    const activeProgressionSession: WorkoutSessionLog = makeSession({
      id: 'prog_sess_c5',
      routineId: 'progression_tidow',
      completed: false,
      progressionMeta: {
        planId: 'plan_legacy_c5',
        approachId: 'tidow_distribuito',
        programName: 'Ciclo Tidow',
        weekNumber: 1,
        dayInWeek: 1,
        daysPerWeek: 2,
        totalWeeks: 4,
        weekTitle: 'Sett. 1',
        phase: 'Accumulo',
        methodTag: 'Forza',
        dayLabel: 'G1',
        coachingNote: 'Nota test',
        restSec: 120
      },
      exerciseLogs: [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          isStandalone: true,
          sets: [{ setNumber: 1, targetWeight: 90, actualWeight: 90, targetReps: 5, actualReps: 5, targetPercent: 80, completed: true }]
        },
        {
          variantId: 'plank_isometrico',
          variantName: 'Plank isometrico',
          isFondamentale: false,
          isStandalone: true,
          sets: [{ setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 60, actualReps: 60, completed: true }]
        }
      ]
    });

    window.localStorage.setItem(STORAGE_KEYS.ACTIVE_PROGRESSION, JSON.stringify(legacyPlan));
    window.localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION, JSON.stringify(activeProgressionSession));
    window.localStorage.setItem(
      STORAGE_KEYS.VARIANTS,
      JSON.stringify([
        ...INITIAL_EXERCISE_VARIANTS,
        {
          id: 'custom_press_lat',
          name: 'Spinte custom',
          parentPattern: 'press',
          category: 'fondamentale',
          muscleGroup: 'spalle',
          equipment: 'manubri',
          defaultUnit: 'kg_lato',
          progressionRule: '',
          isDefaultInPdf: false
        }
      ])
    );
    window.localStorage.setItem(
      STORAGE_KEYS.VARIANT_WEIGHTS,
      JSON.stringify({
        legacy_press_kg: {
          variantId: 'legacy_press_kg',
          variantName: 'Spinte custom',
          maxWeightKg: 50,
          lastUsedWeightKg: 50,
          lastUsedReps: 8,
          lastTrainedDate: '2026-11-10T10:00:00.000Z',
          progressionStreak: 0,
          history: []
        }
      })
    );

    let workoutRef!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      workoutRef = useWorkout();
      return null;
    };
    renderWithProviders(<Probe />);

    // Cross-unit name fallback guard: Spinte custom (kg_lato) NON eredita 50 kg dal record 'kg'
    expect(workoutRef.getLastRecordedWeightForVariant('custom_press_lat', 'Spinte custom')).toBe(0);

    // Chiusura sessione: Back squat aggiorna latestEstimated1RM (90*1.1667 = 105), Plank rimuove stale latestEstimated1RM
    act(() => {
      workoutRef.finishWorkout();
    });

    const squatGoal = workoutRef.activeProgression?.lifts.find(l => l.variantId === 'back_squat');
    const plankGoal = workoutRef.activeProgression?.lifts.find(l => l.variantId === 'plank_isometrico');
    expect(squatGoal?.latestEstimated1RM).toBe(105);
    expect(plankGoal?.latestEstimated1RM).toBeUndefined();
  });

  it('D — ProgressionModal esclude non idonei/corpo libero, propaga kg/lato e gestisce piani legacy in App e Overview senza distruggerli', () => {
    renderWithProviders(<ProgressionModal isOpen={true} mode="setup" onClose={() => {}} />);

    // Tab 'Corpo libero' rimosso dal picker
    fireEvent.click(screen.getByRole('button', { name: /Altro esercizio/i }));
    expect(screen.queryByRole('button', { name: /^Corpo libero$/i })).not.toBeInTheDocument();

    // Trazioni, Plank, Farmer, Air bike, Wall ball, Burpees non selezionabili in Setup
    expect(screen.queryByText('Trazioni alla sbarra')).not.toBeInTheDocument();
    expect(screen.queryByText('Plank isometrico')).not.toBeInTheDocument();
    expect(screen.queryByText(/Farmer walk/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Air bike/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Wall ball/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Burpees over bar/i)).not.toBeInTheDocument();

    // Seleziona Panca piana con manubri -> unit label esplicita kg/lato
    fireEvent.click(screen.getByRole('button', { name: 'Panca piana con manubri' }));
    expect(screen.getByText('1RM attuale stimato (kg/lato)')).toBeInTheDocument();
    expect(screen.getByText('Obiettivo target (kg/lato)')).toBeInTheDocument();
    expect(screen.getAllByText(/kg\/lato/).length).toBeGreaterThanOrEqual(4);

    // Verifica formatBlocksWithKg con kg/lato
    const formattedPerSide = formatBlocksWithKg(
      [{ sets: 4, reps: 5, percent: 80 }],
      { variantId: 'panca_manubri', variantName: 'Panca piana con manubri', current1RM: 40, target1RM: 45, stepKg: 2 },
      1,
      4,
      'kg/lato'
    );
    expect(formattedPerSide).toContain('kg/lato');

    cleanup();

    // Legacy activeProgression con Panca manubri (kg/lato) + Plank isometrico (non idoneo)
    const legacyPlan: ActiveProgressionPlan = {
      id: 'plan_legacy_mixed_c5',
      approachId: 'tidow_distribuito',
      approachName: 'Ciclo Misto Legacy',
      startedAt: '2026-11-01T10:00:00.000Z',
      currentWeek: 1,
      currentDayInWeek: 1,
      daysPerWeek: 2,
      totalWeeks: 4,
      status: 'active',
      lifts: [
        {
          variantId: 'panca_manubri',
          variantName: 'Panca piana con manubri',
          current1RM: 30,
          target1RM: 36,
          stepKg: 2,
          latestEstimated1RM: 34
        },
        {
          variantId: 'plank_isometrico',
          variantName: 'Plank isometrico',
          current1RM: 60,
          target1RM: 75,
          stepKg: 2.5
        }
      ],
      completedSessions: []
    };
    window.localStorage.setItem(STORAGE_KEYS.ACTIVE_PROGRESSION, JSON.stringify(legacyPlan));

    // App dashboard: kg/lato esplicito e avviso non distruttivo su Plank
    render(<App />);
    expect(screen.getByText(/36 kg\/lato/)).toBeInTheDocument();
    expect(screen.getByText(/Non idoneo a % 1RM \(piano legacy\)/i)).toBeInTheDocument();
    cleanup();

    // ProgressionModal Overview: banner warning legacy, unit kg/lato e restart pulito
    renderWithProviders(<ProgressionModal isOpen={true} mode="overview" onClose={() => {}} />);
    expect(screen.getByText(/Piano legacy rilevato|Piano legacy con esercizi non compatibili/i)).toBeInTheDocument();
    expect(screen.getByText('1RM base (kg/lato)')).toBeInTheDocument();
    expect(screen.getByText('34 kg/lato')).toBeInTheDocument();
  });

  it('E — evaluateProgression blocca non ponderabili & BW ripetizioni; ActiveWorkoutView rimuove % 1RM allo swap verso non idoneo e mostra unità coerenti', () => {
    const byId = (id: string) => INITIAL_EXERCISE_VARIANTS.find(v => v.id === id)!;

    // evaluateProgression restituisce null per non idonei e per BW reps puri, e 'kg/lato' per manubri
    expect(evaluateProgression(byId('air_bike'), makeCompletedSets(4, 20, 1), 20)).toBeNull();
    expect(evaluateProgression(byId('plank_isometrico'), makeCompletedSets(4, 0, 60), 0)).toBeNull();
    expect(evaluateProgression(byId('farmer_walk'), makeCompletedSets(4, 32, 1), 32)).toBeNull();
    expect(evaluateProgression(byId('wall_ball'), makeCompletedSets(4, 9, 15), 9)).toBeNull();
    expect(evaluateProgression(byId('burpees_over_bar'), makeCompletedSets(4, 0, 15), 0)).toBeNull();
    expect(evaluateProgression(byId('sit_up'), makeCompletedSets(4, 0, 20), 0)).toBeNull();

    const dbEval = evaluateProgression(byId('panca_manubri'), makeCompletedSets(4, 24, 8), 24);
    expect(dbEval?.type).toBe('increase');
    expect(dbEval?.message).toContain('kg/lato');

    // ActiveWorkoutView: sessione con progressione (% target) + plank isometrico con PR 60 s
    const plankStats = makeStats('plank_isometrico', 'Plank isometrico', 0, 60);
    window.localStorage.setItem(
      STORAGE_KEYS.VARIANT_WEIGHTS,
      JSON.stringify({ plank_isometrico: plankStats })
    );
    window.localStorage.setItem(
      STORAGE_KEYS.ACTIVE_SESSION,
      JSON.stringify(
        makeSession({
          id: 'active_swap_c5',
          routineId: 'progression_tidow',
          completed: false,
          progressionMeta: {
            planId: 'plan_active_swap_c5',
            approachId: 'tidow_distribuito',
            programName: 'Ciclo Tidow',
            weekNumber: 1,
            dayInWeek: 1,
            daysPerWeek: 2,
            totalWeeks: 4,
            weekTitle: 'Sett. 1',
            phase: 'Accumulo',
            methodTag: 'Forza',
            dayLabel: 'G1',
            coachingNote: 'Nota test',
            restSec: 120
          },
          exerciseLogs: [
            {
              variantId: 'back_squat',
              variantName: 'Back squat',
              isFondamentale: true,
              isStandalone: true,
              sets: [
                {
                  setNumber: 1,
                  targetWeight: 90,
                  actualWeight: 90,
                  targetReps: 5,
                  actualReps: 5,
                  targetPercent: 80,
                  completed: false
                }
              ]
            },
            {
              variantId: 'plank_isometrico',
              variantName: 'Plank isometrico',
              isFondamentale: false,
              isStandalone: true,
              sets: [
                {
                  setNumber: 1,
                  targetWeight: 0,
                  actualWeight: 0,
                  targetReps: 60,
                  actualReps: 60,
                  completed: false
                }
              ]
            }
          ]
        })
      )
    );

    let workoutRef!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      workoutRef = useWorkout();
      return <ActiveWorkoutView />;
    };
    renderWithProviders(<Probe />);

    // Passa a tab Plank -> verifica durata Tenuta 60 s visibile e unità Durata (sec)
    fireEvent.click(screen.getAllByRole('button', { name: /Plank isometrico/i })[0]);
    expect(screen.getByText('Tenuta 60 s')).toBeInTheDocument();
    expect(screen.getByText('Durata (sec)')).toBeInTheDocument();

    // Torna su Back squat, apri swap e cambia con Plank isometrico -> targetPercent viene rimosso
    fireEvent.click(screen.getAllByRole('button', { name: /Back squat/i })[0]);
    expect(screen.getAllByText(/80%/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: /Cambia esercizio/i }));
    const searchInput = screen.getByPlaceholderText(/Cerca nome, muscolo o attrezzo/i);
    fireEvent.change(searchInput, { target: { value: 'Plank (a terra o zavorrato)' } });
    fireEvent.click(screen.getByRole('button', { name: /Plank \(a terra o zavorrato\).*corpo libero/i }));

    expect(workoutRef.activeSession?.exerciseLogs[0].variantId).toBe('plank_isometrico');
    expect(workoutRef.activeSession?.exerciseLogs[0].sets[0].targetPercent).toBeUndefined();
    expect(screen.queryByText(/80%/)).not.toBeInTheDocument();
  });

  it('F — WorkoutHistoryView esclude il cardio dal filtro Corpo libero, usa unità S1 da snapshot e non deduce unità da catalogo per S2', () => {
    const withS1 = (item: ExerciseLogItem): ExerciseLogItem => ({
      ...item,
      semanticSnapshot: buildExerciseSemanticSnapshot({
        item,
        variants: INITIAL_EXERCISE_VARIANTS,
        userProfile: DEFAULT_PROFILE
      })
    });

    const sess = makeSession({
      id: 'hist_c5_units',
      routineTitle: 'Seduta C5',
      exerciseLogs: [
        withS1({
          variantId: 'vogatore_metcon',
          variantName: 'Vogatore Concept2 (RowErg)',
          isFondamentale: false,
          sets: [{ setNumber: 1, targetWeight: 500, actualWeight: 500, targetReps: 1, actualReps: 1, completed: true }]
        }),
        withS1({
          variantId: 'panca_manubri',
          variantName: 'Panca piana con manubri',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 26, actualWeight: 26, targetReps: 8, actualReps: 8, completed: true }]
        }),
        withS1({
          variantId: 'shuttle_run_metcon',
          variantName: 'Corsa a navetta (Shuttle run 10m sprint)',
          isFondamentale: false,
          sets: [{ setNumber: 1, targetWeight: 20, actualWeight: 20, targetReps: 1, actualReps: 1, completed: true }]
        })
      ]
    });

    const sessS2 = makeSession({
      id: 'hist_c5_s2_legacy',
      routineTitle: 'Seduta C5 Legacy S2',
      date: '2026-11-19T10:00:00.000Z',
      exerciseLogs: [
        {
          variantId: 'panca_manubri',
          variantName: 'Panca piana con manubri',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 22, actualWeight: 22, targetReps: 10, actualReps: 10, completed: true }]
        }
      ]
    });

    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([sess, sessS2]));

    renderWithProviders(<WorkoutHistoryView />);

    // Espandi seduta S1 nel Diario per verificare unità corrette nelle pillole
    fireEvent.click(screen.getByText('Seduta C5'));
    expect(screen.getByText('500 m')).toBeInTheDocument();
    expect(screen.getByText(/26 kg\/lato×8/)).toBeInTheDocument();
    expect(screen.getByText('20 cal')).toBeInTheDocument();

    // Espandi seduta S2: nessuna unità dedotta dal catalogo (nessun '22 kg/lato')
    fireEvent.click(screen.getByText('Seduta C5 Legacy S2'));
    expect(screen.getByText('22 × 10')).toBeInTheDocument();
    expect(screen.queryByText(/22 kg\/lato/)).not.toBeInTheDocument();
    expect(screen.queryByText(/22 kg×10/)).not.toBeInTheDocument();

    // Passa a Statistiche -> verifica unità in classifica esercizi
    fireEvent.click(screen.getByRole('button', { name: /Statistiche/i }));
    expect(screen.getByText('500 m')).toBeInTheDocument();
    expect(screen.getByText('26 kg/lato')).toBeInTheDocument();
    expect(screen.getByText('20 cal')).toBeInTheDocument();

    // Filtra Corpo libero in Diario: sessione con solo cardio/pesi NON compare sotto Corpo libero
    fireEvent.click(screen.getByRole('button', { name: /^Diario \(/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Tipo$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Corpo libero$/i }));
    expect(screen.queryByText('Seduta C5')).not.toBeInTheDocument();
    expect(screen.queryByText('Seduta C5 Legacy S2')).not.toBeInTheDocument();
  });

  it('G — VariantSelectorModal crea varianti custom con unità coerente (metri/calorie/kg_lato/secondi), override manuale e rule priva di "kg" impropri', () => {
    let addedVariants: ExerciseVariant[] = [];
    const Probe = () => {
      const ctx = useWorkout();
      addedVariants = ctx.variants;
      return (
        <VariantSelectorModal
          currentVariantId=""
          pattern=""
          isOpen={true}
          mode="add_standalone"
          onClose={() => {}}
          onSelect={() => {}}
        />
      );
    };

    renderWithProviders(<Probe />);

    fireEvent.click(screen.getByRole('button', { name: /^Nuovo$/i }));

    // 1. Nome + attrezzatura Vogatore -> defaultUnit inferita 'metri' e progressionRule con 'm'
    fireEvent.change(screen.getByPlaceholderText(/Hack squat/i), {
      target: { value: 'Vogatore sprint 500m' }
    });
    const selects = screen.getAllByRole('combobox');
    // selects: 0=Gruppo Muscolare, 1=Attrezzatura, 2=Categoria, 3=Unità di misura
    fireEvent.change(selects[1], { target: { value: 'vogatore' } });
    expect((selects[3] as HTMLSelectElement).value).toBe('metri');
    expect(screen.getByText(/Step incremento \(\+ m\)/i)).toBeInTheDocument();

    // Override manuale a 'calorie'
    fireEvent.change(selects[3], { target: { value: 'calorie' } });
    expect((selects[3] as HTMLSelectElement).value).toBe('calorie');
    expect(screen.getByText(/Step incremento \(\+ cal\)/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Crea e Aggiungi/i }));

    const created = addedVariants.find(v => v.name === 'Vogatore sprint 500m');
    expect(created).toBeDefined();
    expect(created?.defaultUnit).toBe('calorie');
    expect(created?.progressionRule).toContain('cal');
    expect(created?.progressionRule).not.toContain('kg');
  });
});
