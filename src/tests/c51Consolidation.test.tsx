// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '../context/ThemeContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { HeartRateProvider } from '../context/HeartRateContext';
import { ActiveWorkoutView } from '../components/ActiveWorkoutView';
import { WorkoutHistoryView } from '../components/WorkoutHistoryView';
import { RoutineEditorModal } from '../components/RoutineEditorModal';
import { MetconCustomizerModal } from '../components/MetconCustomizerModal';
import { ProgressionModal } from '../components/ProgressionModal';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import {
  classifyExerciseSemantics,
  resolveVariantForSemantics
} from '../utils/exerciseSemantics';
import { getEffectiveSetVolumeKg } from '../utils/bodyweight';
import { buildExerciseSemanticSnapshot } from '../utils/semanticSnapshot';
import { evaluateProgression } from '../utils/progression';
import { getLatestCompletedWeightFromSessions } from '../utils/weightStats';
import {
  buildWorkoutPdfReportData,
  generateWorkoutStatisticsPdf
} from '../utils/pdfExport';
import { STORAGE_KEYS } from '../utils/storagePersistence';
import type {
  ActiveProgressionPlan,
  CardioUserProfile,
  ExerciseLogItem,
  ExerciseVariant,
  ExerciseVariantStats,
  SetEntry,
  WorkoutRoutine,
  WorkoutSessionLog
} from '../types/workout';

const pdfMocks = vi.hoisted(() => ({
  textCalls: [] as string[],
  canvasTextCalls: [] as string[],
  savedFiles: [] as string[]
}));

vi.mock('jspdf', () => {
  class MockJsPdf {
    internal = {
      pageSize: { getWidth: () => 210, getHeight: () => 297 },
      pages: []
    };
    setFillColor = vi.fn();
    setDrawColor = vi.fn();
    roundedRect = vi.fn();
    rect = vi.fn();
    line = vi.fn();
    setFont = vi.fn();
    setFontSize = vi.fn();
    setTextColor = vi.fn();
    text = vi.fn((content: string | string[]) => {
      if (Array.isArray(content)) {
        pdfMocks.textCalls.push(content.join(' '));
      } else {
        pdfMocks.textCalls.push(String(content));
      }
    });
    addPage = vi.fn();
    addImage = vi.fn();
    getNumberOfPages = vi.fn(() => 1);
    setPage = vi.fn();
    save = vi.fn((fileName: string) => {
      pdfMocks.savedFiles.push(fileName);
    });
  }
  return { jsPDF: MockJsPdf };
});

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

function makeSession(overrides: Partial<WorkoutSessionLog> = {}): WorkoutSessionLog {
  return {
    id: 'sess_c51',
    routineId: 'r_c51',
    routineTitle: 'Seduta C5.1',
    dayKey: 'lun',
    date: '2026-11-25T10:00:00.000Z',
    startTime: Date.parse('2026-11-25T10:00:00.000Z'),
    endTime: Date.parse('2026-11-25T10:50:00.000Z'),
    durationSec: 3000,
    completed: true,
    exerciseLogs: [],
    totalActualRestSec: 0,
    averageRestSec: 0,
    restPeriods: [],
    ...overrides
  };
}

function makeRoutine(overrides: Partial<WorkoutRoutine> = {}): WorkoutRoutine {
  return {
    id: 'routine_c51',
    title: 'Scheda Test C5.1',
    dayLabel: 'Lunedì',
    dayKey: 'lun',
    orderCode: 'A',
    subtitle: 'Test RoutineEditorModal',
    description: 'Descrizione test',
    superSets: [],
    standaloneExercises: [],
    metcon: {
      id: 'm_test',
      title: 'AMRAP Test',
      type: 'amrap',
      durationSec: 480,
      movements: [],
      instructions: ''
    },
    cardio: {
      title: 'Cardio Test',
      equipment: 'vogatore',
      durationMin: 10,
      description: ''
    },
    ...overrides
  };
}

describe('FASE C.5.1 — Consolidamento semantico e integrità delle metriche', () => {
  beforeEach(() => {
    window.localStorage.clear();
    pdfMocks.textCalls = [];
    pdfMocks.canvasTextCalls = [];
    pdfMocks.savedFiles = [];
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
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
      return {
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        font: '',
        textAlign: 'left',
        fillRect: vi.fn(),
        beginPath: vi.fn(),
        roundRect: vi.fn(),
        fill: vi.fn(),
        stroke: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        arc: vi.fn(),
        save: vi.fn(),
        restore: vi.fn(),
        setLineDash: vi.fn(),
        translate: vi.fn(),
        rotate: vi.fn(),
        fillText: vi.fn((text: string) => {
          pdfMocks.canvasTextCalls.push(String(text));
        })
      } as unknown as CanvasRenderingContext2D;
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,MOCK');
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it('C5-01 — startProgressionSession non espande % 1RM su variante mancante/eliminata e preserva piani misti', () => {
    const legacyMixedPlan: ActiveProgressionPlan = {
      id: 'prog_legacy_missing',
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
        adherencePct: 85,
        tone: 'on_track',
        message: 'Mantieni i riferimenti',
        suggestion: 'Puoi regolare i carichi.'
      },
      lifts: [
        {
          variantId: 'variante_eliminata_999',
          variantName: 'Esercizio Custom Eliminato',
          current1RM: 80,
          target1RM: 90,
          stepKg: 2.5,
          roundingMode: 'auto'
        },
        {
          variantId: 'back_squat',
          variantName: 'Back Squat con Bilanciere',
          current1RM: 120,
          target1RM: 130,
          stepKg: 2.5,
          roundingMode: 'auto'
        }
      ]
    };

    window.localStorage.setItem(STORAGE_KEYS.ACTIVE_PROGRESSION, JSON.stringify(legacyMixedPlan));

    let ctxRef: ReturnType<typeof useWorkout> | null = null;
    const ProbeWithModal = () => {
      ctxRef = useWorkout();
      return (
        <ProgressionModal isOpen={true} mode="overview" onClose={vi.fn()} />
      );
    };

    renderWithProviders(<ProbeWithModal />);

    act(() => {
      ctxRef!.startProgressionSession(1, 1);
    });

    const activeSess = ctxRef!.activeSession;
    expect(activeSess).not.toBeNull();
    expect(activeSess!.exerciseLogs).toHaveLength(2);

    const missingLog = activeSess!.exerciseLogs.find(l => l.variantId === 'variante_eliminata_999')!;
    const squatLog = activeSess!.exerciseLogs.find(l => l.variantId === 'back_squat')!;

    // La variante mancante NON riceve serie espanse con % 1RM
    expect(missingLog.sets.every(s => s.targetPercent === undefined)).toBe(true);
    expect(missingLog.notes).toContain('Variante non risolta');

    // Il Back Squat risolto mantiene invece l'espansione % 1RM normale
    expect(squatLog.sets.some(s => typeof s.targetPercent === 'number' && s.targetPercent > 0)).toBe(true);

    // Verifica in ProgressionModal che handleAdjustAllReferenceLoads salti la variante mancante
    const plusBtn = screen.getByRole('button', { name: /Incrementa \(\+2,5\)/i });
    fireEvent.click(plusBtn);

    const updatedMissing = ctxRef!.activeProgression!.lifts.find(
      l => l.variantId === 'variante_eliminata_999'
    )!;
    const updatedSquat = ctxRef!.activeProgression!.lifts.find(l => l.variantId === 'back_squat')!;
    expect(updatedMissing.current1RM).toBe(80);
    expect(updatedSquat.current1RM).toBe(122.5);
  });

  it('C5-02 — RoutineEditorModal crea varianti custom per tutte le unità (kg, kg_lato, calorie, metri, secondi, rip) ed evita "kg" impropri', () => {
    let ctxRef: ReturnType<typeof useWorkout> | null = null;
    const RoutineProbe = () => {
      ctxRef = useWorkout();
      return (
        <RoutineEditorModal
          routine={makeRoutine()}
          isOpen={true}
          onClose={vi.fn()}
        />
      );
    };

    renderWithProviders(<RoutineProbe />);

    const createVariantViaModal = (params: {
      name: string;
      categoryLabel?: string;
      equipment?: string;
      manualUnit?: ExerciseVariant['defaultUnit'];
      expectStepUnitText: string;
    }) => {
      fireEvent.click(screen.getByRole('button', { name: /Crea Nuovo/i }));

      const nameInput = screen.getByPlaceholderText(/Es\. Leg Press 45°/i);
      fireEvent.change(nameInput, { target: { value: params.name } });

      if (params.categoryLabel) {
        const catBtns = screen.getAllByRole('button', {
          name: new RegExp(`^${params.categoryLabel}`, 'i')
        });
        fireEvent.click(catBtns[catBtns.length - 1]);
      }

      if (params.equipment) {
        fireEvent.change(screen.getByLabelText('Attrezzatura'), {
          target: { value: params.equipment }
        });
      }

      if (params.manualUnit) {
        fireEvent.change(screen.getByLabelText('Unità di misura'), {
          target: { value: params.manualUnit }
        });
      }

      expect(screen.getByText(new RegExp(`Incremento \\(${params.expectStepUnitText}\\):`))).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /Crea & Inserisci/i }));
      const created = ctxRef!.variants.find(v => v.name === params.name);
      expect(created).toBeDefined();
      return created!;
    };

    // 1. Air bike -> calorie, nessun 'kg' nella rule
    const airBikeVar = createVariantViaModal({
      name: 'Assault Sprint Custom',
      categoryLabel: 'Cardio',
      equipment: 'air_bike',
      expectStepUnitText: 'cal'
    });
    expect(airBikeVar.defaultUnit).toBe('calorie');
    expect(airBikeVar.progressionRule.toLowerCase()).not.toContain('kg');

    // 2. Vogatore -> metri, nessun 'kg' nella rule
    const rowerVar = createVariantViaModal({
      name: 'Vogatore 1000m Custom',
      categoryLabel: 'Cardio',
      equipment: 'vogatore',
      expectStepUnitText: 'm'
    });
    expect(rowerVar.defaultUnit).toBe('metri');
    expect(rowerVar.progressionRule.toLowerCase()).not.toContain('kg');

    // 3. Isometrico -> secondi, rule coerente
    const plankVar = createVariantViaModal({
      name: 'Side Plank Custom',
      categoryLabel: 'Core',
      equipment: 'corpo libero',
      expectStepUnitText: 's'
    });
    expect(plankVar.defaultUnit).toBe('secondi');
    expect(plankVar.progressionRule.toLowerCase()).not.toContain('kg');

    // 4. Manubri -> kg_lato
    const dbVar = createVariantViaModal({
      name: 'Spinte Manubri Custom',
      categoryLabel: 'Metabolico',
      equipment: 'manubri',
      expectStepUnitText: 'kg/lato'
    });
    expect(dbVar.defaultUnit).toBe('kg_lato');
    expect(dbVar.progressionRule.toLowerCase()).toContain('kg/lato');

    // 5. Override manuale su corpo libero -> ripetizioni anche se cambio categoria dopo
    fireEvent.click(screen.getByRole('button', { name: /Crea Nuovo/i }));
    fireEvent.change(screen.getByPlaceholderText(/Es\. Leg Press 45°/i), {
      target: { value: 'Trazioni Override Custom' }
    });
    fireEvent.change(screen.getByLabelText('Unità di misura'), {
      target: { value: 'ripetizioni' }
    });
    fireEvent.change(screen.getByLabelText('Attrezzatura'), {
      target: { value: 'bilanciere' }
    });
    expect((screen.getByLabelText('Unità di misura') as HTMLSelectElement).value).toBe('ripetizioni');
    fireEvent.click(screen.getByRole('button', { name: /Crea & Inserisci/i }));
    const overrideVar = ctxRef!.variants.find(v => v.name === 'Trazioni Override Custom')!;
    expect(overrideVar.defaultUnit).toBe('ripetizioni');
  });

  it('C5-03 — getEffectiveSetVolumeKg, WorkoutHistoryView e pdfExport escludono non ponderabili (s/cal/m/carry/wall_ball/unresolved) e mostrano unità corrette', async () => {
    const plankVar = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'plank_isometrico')!;
    const airBikeVar = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'air_bike')!;
    const rowerVar = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'vogatore_metcon')!;
    const carryVar = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'farmer_walk')!;
    const wallBallVar = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'wall_ball')!;
    const squatVar = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'back_squat')!;
    const dbPressVar = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'panca_manubri')!;
    const pushUpVar = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'push_up')!;

    expect(
      getEffectiveSetVolumeKg(
        { variantId: plankVar.id, variantName: plankVar.name },
        0,
        60,
        DEFAULT_PROFILE,
        plankVar
      )
    ).toBe(0);
    expect(
      getEffectiveSetVolumeKg(
        { variantId: airBikeVar.id, variantName: airBikeVar.name },
        25,
        1,
        DEFAULT_PROFILE,
        airBikeVar
      )
    ).toBe(0);
    expect(
      getEffectiveSetVolumeKg(
        { variantId: rowerVar.id, variantName: rowerVar.name },
        500,
        1,
        DEFAULT_PROFILE,
        rowerVar
      )
    ).toBe(0);
    expect(
      getEffectiveSetVolumeKg(
        { variantId: carryVar.id, variantName: carryVar.name },
        24,
        1,
        DEFAULT_PROFILE,
        carryVar
      )
    ).toBe(0);
    expect(
      getEffectiveSetVolumeKg(
        { variantId: wallBallVar.id, variantName: wallBallVar.name },
        9,
        15,
        DEFAULT_PROFILE,
        wallBallVar
      )
    ).toBe(0);
    // Unresolved ExerciseLogItem senza variante risolta deve dare 0
    expect(
      getEffectiveSetVolumeKg(
        { variantId: 'eliminata_999', variantName: 'Esercizio Eliminato' },
        80,
        10,
        DEFAULT_PROFILE,
        undefined
      )
    ).toBe(0);
    // Ponderabili mantengono calcolo volume
    expect(
      getEffectiveSetVolumeKg(
        { variantId: squatVar.id, variantName: squatVar.name },
        100,
        5,
        DEFAULT_PROFILE,
        squatVar
      )
    ).toBe(500);
    expect(
      getEffectiveSetVolumeKg(
        { variantId: dbPressVar.id, variantName: dbPressVar.name },
        20,
        10,
        DEFAULT_PROFILE,
        dbPressVar
      )
    ).toBe(200);
    expect(
      getEffectiveSetVolumeKg(
        { variantId: pushUpVar.id, variantName: pushUpVar.name },
        0,
        10,
        DEFAULT_PROFILE,
        pushUpVar
      )
    ).toBe(488);

    const withC51S1 = (item: ExerciseLogItem): ExerciseLogItem => ({
      ...item,
      semanticSnapshot: buildExerciseSemanticSnapshot({
        item,
        variants: INITIAL_EXERCISE_VARIANTS,
        userProfile: DEFAULT_PROFILE
      })
    });

    const mixedSession = makeSession({
      id: 'sess_mixed_c51',
      routineTitle: 'Seduta Mista C5.1',
      exerciseLogs: [
        withC51S1({
          variantId: 'back_squat',
          variantName: 'Back Squat con Bilanciere',
          isFondamentale: true,
          sets: makeCompletedSets(1, 100, 5) // 500 kg vol
        }),
        withC51S1({
          variantId: 'panca_manubri',
          variantName: 'Panca piana con manubri',
          isFondamentale: true,
          sets: makeCompletedSets(1, 20, 10) // 200 kg/lato vol
        }),
        withC51S1({
          variantId: 'plank_isometrico',
          variantName: 'Plank isometrico / Pallof Hold',
          isFondamentale: false,
          sets: makeCompletedSets(1, 0, 60) // 0 vol
        }),
        withC51S1({
          variantId: 'air_bike',
          variantName: 'Air bike (Echo / Assault)',
          isFondamentale: false,
          sets: makeCompletedSets(1, 20, 1) // 0 vol
        }),
        withC51S1({
          variantId: 'vogatore_metcon',
          variantName: 'Vogatore Concept2 (RowErg)',
          isFondamentale: false,
          sets: makeCompletedSets(1, 500, 1) // 0 vol
        }),
        withC51S1({
          variantId: 'wall_ball',
          variantName: 'Wall ball (9/6 kg)',
          isFondamentale: false,
          sets: makeCompletedSets(1, 9, 15) // 0 vol
        })
      ]
    });

    const legacyVariantWeights: Record<string, ExerciseVariantStats> = {
      legacy_rower_orphan: {
        variantId: 'vogatore_metcon',
        variantName: 'Vogatore Solo Storico',
        maxWeightKg: 1000,
        lastUsedWeightKg: 1000,
        lastUsedReps: 1,
        lastTrainedDate: '2026-11-10T10:00:00.000Z',
        progressionStreak: 0,
        history: [
          {
            date: '2026-11-10T10:00:00.000Z',
            timestampMs: Date.parse('2026-11-10T10:00:00.000Z'),
            sessionId: 'old_sess',
            source: 'session',
            sets: [{ weight: 1000, reps: 1, completed: true }],
            maxWeight: 1000,
            volumeKg: 1000 // vecchio volume sporco in m
          }
        ]
      }
    };

    const pdfData = buildWorkoutPdfReportData({
      sessionLogs: [mixedSession],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: legacyVariantWeights,
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: DEFAULT_PROFILE
    });

    // Solo squat (500) + panca manubri (200) contribuiscono al tonnellaggio totale PDF
    expect(pdfData.totalVolumeKg).toBe(700);
    const pdfPlank = pdfData.exercises.find(e => e.variantName === 'Plank isometrico / Pallof Hold')!;
    const pdfAirBike = pdfData.exercises.find(e => e.variantName === 'Air bike (Echo / Assault)')!;
    const pdfRower = pdfData.exercises.find(e => e.variantName === 'Vogatore Concept2 (RowErg)')!;
    const pdfDb = pdfData.exercises.find(e => e.variantName === 'Panca piana con manubri')!;
    const pdfWallBall = pdfData.exercises.find(e => e.variantName === 'Wall ball (9/6 kg)')!;
    const pdfLegacyRower = pdfData.exercises.find(e => e.variantName === 'Vogatore Solo Storico')!;

    expect(pdfPlank.maxValueLabel).toBe('60 s');
    expect(pdfPlank.volumeOrMetricLabel).toBe('60 s');
    expect(pdfAirBike.maxValueLabel).toBe('20 cal');
    expect(pdfRower.maxValueLabel).toBe('500 m');
    expect(pdfDb.maxValueLabel).toBe('20 kg/lato');
    expect(pdfDb.volumeOrMetricLabel).toBe('200 kg/lato');
    expect(pdfWallBall.volumeOrMetricLabel).toBe('15 rip');
    expect(pdfLegacyRower.totalVolumeKg).toBe(0);

    await generateWorkoutStatisticsPdf({
      sessionLogs: [mixedSession],
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      timeFilterLabel: 'Tutto',
      exerciseTypeFilterLabel: 'Tutti',
      userProfile: DEFAULT_PROFILE
    });

    expect(pdfMocks.savedFiles).toHaveLength(1);
    expect(pdfMocks.textCalls.some(t => t.includes('VOLUME / METRICA'))).toBe(true);
    expect(pdfMocks.textCalls.some(t => t.includes('60 s'))).toBe(true);
    expect(pdfMocks.textCalls.some(t => t.includes('200 kg/lato'))).toBe(true);
    expect(pdfMocks.canvasTextCalls.some(t => t.includes('m') || t.includes('cal'))).toBe(true);

    // Seduta S2 senza snapshot per verificare assenza di reinterpretazione catalogo e separazione totali
    const s2LegacySession = makeSession({
      id: 'sess_s2_c51',
      routineTitle: 'Seduta S2 Legacy C5.1',
      date: '2026-11-18T10:00:00.000Z',
      exerciseLogs: [
        {
          variantId: 'panca_piana',
          variantName: 'Panca piana S2 Legacy',
          isFondamentale: true,
          sets: makeCompletedSets(1, 50, 7)
        }
      ]
    });
    const s2VariantWeights: Record<string, ExerciseVariantStats> = {
      panca_piana: {
        variantId: 'panca_piana',
        variantName: 'Panca piana S2 Legacy',
        maxWeightKg: 50,
        lastUsedWeightKg: 50,
        lastUsedReps: 7,
        lastTrainedDate: '2026-11-18T10:00:00.000Z',
        progressionStreak: 0,
        history: [
          {
            date: '2026-11-18T10:00:00.000Z',
            timestampMs: Date.parse('2026-11-18T10:00:00.000Z'),
            sessionId: 'sess_s2_c51',
            source: 'session',
            sets: [{ weight: 50, reps: 7, completed: true }],
            maxWeight: 50,
            volumeKg: 350
          }
        ]
      }
    };

    window.localStorage.setItem(
      STORAGE_KEYS.SESSION_LOGS,
      JSON.stringify([mixedSession, s2LegacySession])
    );
    window.localStorage.setItem(
      STORAGE_KEYS.VARIANT_WEIGHTS,
      JSON.stringify(s2VariantWeights)
    );
    renderWithProviders(<WorkoutHistoryView />);

    // Espandi seduta S1 nel Diario: plank mostra '60s' (non '~39kg×60s')
    fireEvent.click(screen.getByText('Seduta Mista C5.1'));
    expect(screen.getByText('60s')).toBeInTheDocument();
    expect(screen.queryByText(/~39kg/)).not.toBeInTheDocument();

    // Espandi seduta S2: nessuna unità dedotta dal catalogo, solo valore grezzo '50 × 7'
    fireEvent.click(screen.getByText('Seduta S2 Legacy C5.1'));
    expect(screen.getByText('50 × 7')).toBeInTheDocument();
    expect(screen.queryByText('50kg×7')).not.toBeInTheDocument();
    expect(screen.getByText(/Volume storico non verificato — unità sconosciuta: ~350/)).toBeInTheDocument();

    // Statistiche -> Volume verificato in kg resta 500 kg (NO 700 kg, NO 850 kg), kg/lato e S2 separati
    fireEvent.click(screen.getByRole('button', { name: /Statistiche/i }));
    const volumeCard = screen.getByText('Volume sollevato').closest('div')!.parentElement!;
    expect(within(volumeCard).getByText('500 kg')).toBeInTheDocument();
    expect(within(volumeCard).getByText('200 kg/lato (separato)')).toBeInTheDocument();
    expect(within(volumeCard).getByText(/Storico non verificato \(unità sconosciuta\): ~350/)).toBeInTheDocument();
    expect(screen.queryByText('700 kg')).not.toBeInTheDocument();
    expect(screen.queryByText('850 kg')).not.toBeInTheDocument();
    expect(screen.getByText('200 kg/lato vol')).toBeInTheDocument();
    expect(screen.getByText('500 m tot')).toBeInTheDocument();
    expect(screen.getByText('20 cal tot')).toBeInTheDocument();
    expect(screen.getByText('60 s tot')).toBeInTheDocument();
    expect(screen.getByText('~350 non verif.')).toBeInTheDocument();
  });

  it('C5-04 — evaluateProgression per dinamici BW: trazioni 4x5/4x7 -> maintain, trazioni 4x8 -> increase (+2.5kg), dip_panche & push_up -> null + UI ActiveWorkoutView', () => {
    const trazioni = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'trazioni_sbarra')!;
    const chinup = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'trazioni_chinup')!;
    const dipPanche = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'dip_panche')!;
    const pushUp = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'push_up')!;
    const australian = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'australian_row')!;

    // 4x5 -> maintain (NO +2.5 kg!)
    const prog4x5 = evaluateProgression(trazioni, makeCompletedSets(4, 0, 5), 0);
    expect(prog4x5?.type).toBe('maintain');
    expect(prog4x5?.suggestedWeightChangeKg).toBe(0);
    expect(prog4x5?.newSuggestedWeightKg).toBe(0);

    // 4x7 -> maintain
    const prog4x7 = evaluateProgression(chinup, makeCompletedSets(4, 5, 7), 5);
    expect(prog4x7?.type).toBe('maintain');
    expect(prog4x7?.suggestedWeightChangeKg).toBe(0);
    expect(prog4x7?.newSuggestedWeightKg).toBe(5);

    // Solo 3x8 (manca la 4ª serie) -> maintain
    const prog3x8 = evaluateProgression(trazioni, makeCompletedSets(3, 0, 8), 0);
    expect(prog3x8?.type).toBe('maintain');

    // 4x8 a 0 kg -> increase +2.5 kg zavorra
    const prog4x8Zero = evaluateProgression(trazioni, makeCompletedSets(4, 0, 8), 0);
    expect(prog4x8Zero?.type).toBe('increase');
    expect(prog4x8Zero?.suggestedWeightChangeKg).toBe(2.5);
    expect(prog4x8Zero?.newSuggestedWeightKg).toBe(2.5);

    // 4x8 già zavorrate a 10 kg -> increase +2.5 kg (12.5 kg)
    const prog4x8Loaded = evaluateProgression(chinup, makeCompletedSets(4, 10, 8), 10);
    expect(prog4x8Loaded?.type).toBe('increase');
    expect(prog4x8Loaded?.newSuggestedWeightKg).toBe(12.5);

    // dip_panche (category: 'braccia', defaultUnit: 'kg') NON deve mai entrare nel ramo braccia (+5 kg)
    expect(evaluateProgression(dipPanche, makeCompletedSets(3, 0, 12), 0)).toBeNull();
    expect(evaluateProgression(dipPanche, makeCompletedSets(4, 10, 12), 10)).toBeNull();
    expect(evaluateProgression(pushUp, makeCompletedSets(4, 0, 15), 0)).toBeNull();
    expect(evaluateProgression(australian, makeCompletedSets(4, 0, 12), 0)).toBeNull();

    // Verifica UI ActiveWorkoutView: 4x5 su trazioni_sbarra NON mostra +2,5 kg; 4x8 SÌ
    const activeSess: WorkoutSessionLog = makeSession({
      id: 'active_bw_prog',
      completed: false,
      exerciseLogs: [
        {
          variantId: trazioni.id,
          variantName: trazioni.name,
          isFondamentale: false,
          sets: makeCompletedSets(4, 0, 5)
        },
        {
          variantId: dipPanche.id,
          variantName: dipPanche.name,
          isFondamentale: false,
          sets: makeCompletedSets(3, 0, 12)
        }
      ]
    });

    window.localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION, JSON.stringify(activeSess));
    renderWithProviders(<ActiveWorkoutView />);

    expect(screen.queryByText(/Zavorra Consigliata/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/\+5 kg/i)).not.toBeInTheDocument();

    // Aggiorna a 4x8 completato su trazioni -> mostra banner aumento zavorra
    cleanup();
    const activeSess4x8: WorkoutSessionLog = {
      ...activeSess,
      exerciseLogs: [
        {
          variantId: trazioni.id,
          variantName: trazioni.name,
          isFondamentale: false,
          sets: makeCompletedSets(4, 0, 8)
        }
      ]
    };
    window.localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION, JSON.stringify(activeSess4x8));
    renderWithProviders(<ActiveWorkoutView />);
    expect(screen.getByText(/Zavorra Consigliata \(\+2,5 kg\)/i)).toBeInTheDocument();
  });

  it('C5-05 — Core con carico esterno esplicito (Crunch ai cavi + defaultUnit: kg) è ponderabile; Crunch BW / Plank / Sit-up / metadati incompleti restano esclusi', () => {
    const crunchCavi = classifyExerciseSemantics({
      id: 'crunch_cavi_custom',
      name: 'Crunch ai cavi',
      category: 'core',
      equipment: 'cavi',
      defaultUnit: 'kg'
    });
    expect(crunchCavi.is1RmEligible).toBe(true);
    expect(crunchCavi.isProgressionEligible).toBe(true);
    expect(crunchCavi.isWeightedVolumeEligible).toBe(true);
    expect(crunchCavi.metricKind).toBe('weighted_bilateral');

    const crunchCaviIncomplete = classifyExerciseSemantics({
      id: 'crunch_cavi_incompleto',
      name: 'Crunch ai cavi',
      category: 'core',
      equipment: 'cavi'
    });
    expect(crunchCaviIncomplete.is1RmEligible).toBe(false);
    expect(crunchCaviIncomplete.isProgressionEligible).toBe(false);
    expect(crunchCaviIncomplete.isWeightedVolumeEligible).toBe(false);

    const crunchBw = classifyExerciseSemantics({
      id: 'crunch_bw',
      name: 'Crunch a corpo libero',
      category: 'core',
      equipment: 'corpo libero',
      defaultUnit: 'ripetizioni'
    });
    expect(crunchBw.is1RmEligible).toBe(false);
    expect(crunchBw.isProgressionEligible).toBe(false);
    expect(crunchBw.isWeightedVolumeEligible).toBe(false);

    const plank = classifyExerciseSemantics(
      INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'plank_isometrico')
    );
    expect(plank.is1RmEligible).toBe(false);
    expect(plank.isWeightedVolumeEligible).toBe(false);

    const sitUp = classifyExerciseSemantics(
      INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'sit_up')
    );
    expect(sitUp.is1RmEligible).toBe(false);
    expect(sitUp.isWeightedVolumeEligible).toBe(false);
  });

  it('C5-06 — Nessun fallback sintetico a kg o rip in ActiveWorkoutView e WorkoutHistoryView su varianti eliminate o S2', () => {
    // Caso S2 legacy senza snapshot (mantiene record intatto senza inventare snapshot o unità)
    const unresolvedS2Session: WorkoutSessionLog = makeSession({
      id: 'sess_unresolved_c56',
      routineTitle: 'Seduta Variante Eliminata S2',
      date: '2026-11-22T10:00:00.000Z',
      exerciseLogs: [
        {
          variantId: 'missing_custom_v1',
          variantName: 'Esercizio Eliminato Legacy',
          isFondamentale: false,
          sets: makeCompletedSets(2, 50, 8)
        }
      ]
    });

    // Caso S1 unresolved canonico (variantResolved: false) -> nessuna unità dedotta
    const unresolvedS1Item: ExerciseLogItem = {
      variantId: 'missing_custom_s1',
      variantName: 'Esercizio Eliminato S1',
      isFondamentale: false,
      sets: makeCompletedSets(1, 50, 8)
    };
    const unresolvedS1Session: WorkoutSessionLog = makeSession({
      id: 'sess_unresolved_s1_c56',
      routineTitle: 'Seduta Variante Non Risolta S1',
      date: '2026-11-21T10:00:00.000Z',
      exerciseLogs: [
        {
          ...unresolvedS1Item,
          semanticSnapshot: buildExerciseSemanticSnapshot({
            item: unresolvedS1Item,
            variants: INITIAL_EXERCISE_VARIANTS,
            userProfile: DEFAULT_PROFILE
          })
        }
      ]
    });

    // Caso S1 resolved con defaultUnit 'ripetizioni' (med_ball) -> dimostra '50 · 8 rip' solo quando lo snapshot lo prova
    const wallBallItem: ExerciseLogItem = {
      variantId: 'wall_ball',
      variantName: 'Wall ball (9/6 kg)',
      isFondamentale: false,
      sets: makeCompletedSets(1, 50, 8)
    };
    const resolvedRepsSession: WorkoutSessionLog = makeSession({
      id: 'sess_resolved_reps_c56',
      routineTitle: 'Seduta Ripetizioni S1 Verificata',
      date: '2026-11-20T10:00:00.000Z',
      exerciseLogs: [
        {
          ...wallBallItem,
          semanticSnapshot: buildExerciseSemanticSnapshot({
            item: wallBallItem,
            variants: INITIAL_EXERCISE_VARIANTS,
            userProfile: DEFAULT_PROFILE
          })
        }
      ]
    });

    window.localStorage.setItem(
      STORAGE_KEYS.SESSION_LOGS,
      JSON.stringify([unresolvedS2Session, unresolvedS1Session, resolvedRepsSession])
    );
    renderWithProviders(<WorkoutHistoryView />);

    // In Diario S2 non mostra finto 'kg' né finto 'rip', mostra valore grezzo unitless '50 × 8'
    fireEvent.click(screen.getByText('Seduta Variante Eliminata S2'));
    expect(screen.getAllByText('50 × 8')).toHaveLength(2);
    expect(screen.queryByText(/50 kg/)).not.toBeInTheDocument();
    expect(screen.queryByText('50 · 8 rip')).not.toBeInTheDocument();

    // S1 unresolved mostra 'Variante non risolta' e valore grezzo senza unità
    fireEvent.click(screen.getByText('Seduta Variante Non Risolta S1'));
    expect(screen.getByText('50 × 8')).toBeInTheDocument();
    expect(screen.getByText('Variante non risolta')).toBeInTheDocument();

    // S1 resolved con defaultUnit 'ripetizioni' mostra '50 · 8 rip'
    fireEvent.click(screen.getByText('Seduta Ripetizioni S1 Verificata'));
    expect(screen.getByText('50 · 8 rip')).toBeInTheDocument();

    // In Statistiche il volume totale ponderabile resta 0
    fireEvent.click(screen.getByRole('button', { name: /Statistiche/i }));
    expect(screen.queryByText('800 kg vol')).not.toBeInTheDocument();
    expect(screen.getByText('0 kg')).toBeInTheDocument();

    // Verifica in ActiveWorkoutView: nessuna stima 1RM o % su variante non risolta
    cleanup();
    const activeUnresolved: WorkoutSessionLog = {
      ...unresolvedS2Session,
      id: 'active_unresolved_c56',
      completed: false,
      exerciseLogs: [
        {
          variantId: 'missing_custom_v1',
          variantName: 'Esercizio Eliminato Legacy',
          isFondamentale: false,
          sets: [
            {
              setNumber: 1,
              targetWeight: 50,
              actualWeight: 50,
              targetReps: 8,
              actualReps: 8,
              completed: true
            }
          ]
        }
      ]
    };
    window.localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION, JSON.stringify(activeUnresolved));
    renderWithProviders(<ActiveWorkoutView />);

    expect(screen.queryByText(/Est\. 1RM/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Progressione/i)).not.toBeInTheDocument();
  });

  it('C5-07 — Isolamento tra unità diverse con lo stesso nome e coerenza filtri Corpo libero in WorkoutHistoryView & MetconCustomizerModal', () => {
    // 1. Isolamento getLatestCompletedWeightFromSessions tra kg e kg_lato con lo stesso nome
    const pressBarbell: ExerciseVariant = {
      id: 'press_barbell_same',
      name: 'Chest Press Custom',
      parentPattern: 'bench',
      category: 'fondamentale',
      muscleGroup: 'petto',
      equipment: 'bilanciere',
      defaultUnit: 'kg',
      progressionRule: 'Lineare',
      isDefaultInPdf: false
    };
    const pressDumbbell: ExerciseVariant = {
      id: 'press_dumbbell_same',
      name: 'Chest Press Custom',
      parentPattern: 'bench',
      category: 'metabolico',
      muscleGroup: 'petto',
      equipment: 'manubri',
      defaultUnit: 'kg_lato',
      progressionRule: 'Doppia',
      isDefaultInPdf: false
    };
    const variantsList = [...INITIAL_EXERCISE_VARIANTS, pressBarbell, pressDumbbell];

    const prevSession = makeSession({
      id: 'sess_unit_iso',
      exerciseLogs: [
        {
          variantId: 'press_barbell_same',
          variantName: 'Chest Press Custom',
          isFondamentale: true,
          sets: makeCompletedSets(3, 80, 6)
        }
      ]
    });

    // Chiedere lo storico di press_barbell_same restituisce 80 kg
    expect(
      getLatestCompletedWeightFromSessions(
        [prevSession],
        'press_barbell_same',
        'Chest Press Custom',
        null,
        variantsList
      )
    ).toEqual({ found: true, weight: 80 });

    // Chiedere lo storico di press_dumbbell_same (kg_lato) NON deve leggere gli 80 kg del bilanciere
    expect(
      getLatestCompletedWeightFromSessions(
        [prevSession],
        'press_dumbbell_same',
        'Chest Press Custom',
        null,
        variantsList
      )
    ).toEqual({ found: false, weight: 0 });

    // Verifica resolveVariantForSemantics priorità ID
    expect(
      resolveVariantForSemantics('press_dumbbell_same', 'Chest Press Custom', variantsList)?.id
    ).toBe('press_dumbbell_same');

    // 2. Filtri Corpo libero in WorkoutHistoryView (S1 da snapshot + S2 escluso dal filtro semantico ma preservato in Tutti)
    const withBwS1 = (item: ExerciseLogItem): ExerciseLogItem => ({
      ...item,
      semanticSnapshot: buildExerciseSemanticSnapshot({
        item,
        variants: INITIAL_EXERCISE_VARIANTS,
        userProfile: DEFAULT_PROFILE
      })
    });

    const sessPlankOnly = makeSession({
      id: 'sess_plank_only',
      routineTitle: 'Solo Plank Isometrico',
      date: '2026-11-24T10:00:00.000Z',
      exerciseLogs: [
        withBwS1({
          variantId: 'plank_isometrico',
          variantName: 'Plank isometrico / Pallof Hold',
          isFondamentale: false,
          sets: makeCompletedSets(3, 0, 60)
        })
      ]
    });
    const sessBurpeeOnly = makeSession({
      id: 'sess_burpee_only',
      routineTitle: 'Solo Burpees Condizionamento',
      date: '2026-11-23T10:00:00.000Z',
      exerciseLogs: [
        withBwS1({
          variantId: 'burpees_over_bar',
          variantName: 'Burpees over the bar',
          isFondamentale: false,
          sets: makeCompletedSets(3, 0, 12)
        })
      ]
    });
    const sessTrazioni = makeSession({
      id: 'sess_trazioni_bw',
      routineTitle: 'Seduta Trazioni Forza',
      date: '2026-11-22T10:00:00.000Z',
      exerciseLogs: [
        withBwS1({
          variantId: 'trazioni_sbarra',
          variantName: 'Trazioni alla sbarra (Pull-up)',
          isFondamentale: false,
          sets: makeCompletedSets(4, 0, 6)
        })
      ]
    });
    const sessTrazioniS2Legacy = makeSession({
      id: 'sess_trazioni_s2_legacy',
      routineTitle: 'Seduta Trazioni Legacy S2',
      date: '2026-11-21T10:00:00.000Z',
      exerciseLogs: [
        {
          variantId: 'trazioni_sbarra',
          variantName: 'Trazioni alla sbarra (Pull-up)',
          isFondamentale: false,
          sets: makeCompletedSets(4, 0, 6)
        }
      ]
    });

    window.localStorage.setItem(
      STORAGE_KEYS.SESSION_LOGS,
      JSON.stringify([sessPlankOnly, sessBurpeeOnly, sessTrazioni, sessTrazioniS2Legacy])
    );

    renderWithProviders(<WorkoutHistoryView />);
    expect(screen.getByText('Seduta Trazioni Legacy S2')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Tipo$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Corpo libero$/i }));

    expect(screen.getByText('Seduta Trazioni Forza')).toBeInTheDocument();
    expect(screen.queryByText('Seduta Trazioni Legacy S2')).not.toBeInTheDocument();
    expect(screen.queryByText('Solo Plank Isometrico')).not.toBeInTheDocument();
    expect(screen.queryByText('Solo Burpees Condizionamento')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Tutti$/i }));
    expect(screen.getByText('Seduta Trazioni Legacy S2')).toBeInTheDocument();

    // 3. MetconCustomizerModal tab 'Corpo libero'
    cleanup();
    renderWithProviders(
      <MetconCustomizerModal isOpen={true} onClose={vi.fn()} onApply={vi.fn()} />
    );
    const bodyWeightTabs = screen.getAllByRole('button', { name: 'Corpo libero' });
    fireEvent.click(bodyWeightTabs[bodyWeightTabs.length - 1]);

    const addSection = screen.getByText(/Aggiungi Esercizio dal Database/i).closest('div')!;
    const selectEl = within(addSection).getByRole('combobox') as HTMLSelectElement;
    const optionTexts = Array.from(selectEl.options).map(o => o.textContent || '');

    expect(optionTexts.some(t => t.includes('Trazioni alla sbarra'))).toBe(true);
    expect(optionTexts.some(t => t.includes('Push-up'))).toBe(true);
    expect(optionTexts.some(t => t.includes('Plank isometrico'))).toBe(false);
    expect(optionTexts.some(t => t.includes('Burpees over the bar'))).toBe(false);
    expect(optionTexts.some(t => t.includes('Box jump'))).toBe(false);
    expect(optionTexts.some(t => t.includes('Sit-up'))).toBe(false);
    expect(optionTexts.some(t => t.includes('Farmer walk'))).toBe(false);
  });
});
